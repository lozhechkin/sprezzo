import { BudgetKillSwitchError, UserQuotaExceededError, type ProductAIGateway } from '@sprezzo/ai-gateway';
import {
  buildDeterministicTravelCapsule,
  buildHourlyPhotoBucket,
  buildWeeklyWardrobeDigest,
  evaluateGuardrails,
  getLegalBundle,
  isJpeg,
  LEGAL_VERSION,
  normalizeLocale,
  sha256Hex,
  stripJpegExif,
  type LookRecord,
  type TenantScopedRepo,
  type UserQuotaOverrides,
} from '@sprezzo/domain';
import { doesCritiqueMatchLocale } from '@sprezzo/prompts';
import { Hono } from 'hono';
import type { WorkerEnv } from './env.js';
import {
  signMobileSessionToken,
  verifyAppleIdentityToken,
  verifyMobileSessionToken,
  type AppleIdentityVerifier,
} from './mobile-auth.js';
import { constantTimeEqual, signMediaToken, verifyMediaToken, verifyTelegramInitData } from './telegram-auth.js';
import {
  createLiveTelegramClient,
  handleTelegramUpdate,
  isAdminTelegramUser,
  resolveTargetHash,
  type TelegramClient,
  type TelegramUpdate,
} from './telegram-bot.js';

function parseBoundedLimit(raw: string | undefined, fallback = 100, max = 500): number {
  if (raw == null || raw.trim() === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(1, Math.min(max, Math.floor(n)));
}

function parseValidatedQuotaOverrides(
  raw: unknown
): { ok: true; overrides: Partial<UserQuotaOverrides> } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'invalid_json_object' };
  }
  const obj = raw as Record<string, unknown>;
  const intKeys = ['dailyRequestLimit', 'monthlyRequestLimit', 'dailyTokenLimit', 'monthlyTokenLimit'] as const;
  const floatKeys = ['dailySpendLimitUsd', 'monthlySpendLimitUsd'] as const;
  const overrides: Partial<UserQuotaOverrides> = {};

  for (const key of intKeys) {
    if (key in obj) {
      const v = obj[key];
      if (v === null) {
        overrides[key] = null;
      } else if (typeof v === 'number' && Number.isFinite(v) && Number.isInteger(v) && v > 0) {
        overrides[key] = v;
      } else {
        return { ok: false, error: `invalid_${key}` };
      }
    }
  }

  for (const key of floatKeys) {
    if (key in obj) {
      const v = obj[key];
      if (v === null) {
        overrides[key] = null;
      } else if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
        overrides[key] = v;
      } else {
        return { ok: false, error: `invalid_${key}` };
      }
    }
  }

  return { ok: true, overrides };
}

const MAX_MOBILE_PHOTO_BYTES = 10 * 1024 * 1024; // 10 MiB

function decodeBase64Jpeg(raw: string): Uint8Array | null {
  const cleaned = raw
    .trim()
    .replace(/^data:image\/jpe?g;base64,/i, '')
    .replace(/\s+/g, '');
  if (!cleaned) return null;
  try {
    const binary = atob(cleaned);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x4000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function getMobileSessionSecret(env: WorkerEnv): string {
  return (env.MOBILE_SESSION_SECRET ?? env.MEDIA_SIGNING_SECRET ?? '').trim();
}

function parseCapturedDate(
  raw: unknown,
  nowIso: string
): { ok: true; value: string | null } | { ok: false } {
  if (raw === undefined || raw === null || raw === '') return { ok: true, value: null };
  if (typeof raw !== 'string') return { ok: false };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: null };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return { ok: false };
  const ms = Date.parse(`${trimmed}T00:00:00Z`);
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== trimmed) {
    return { ok: false };
  }
  const nowMs = Date.parse(nowIso);
  const maxFutureMs = nowMs + 24 * 3600_000;
  const maxPastMs = nowMs - 10 * 366 * 24 * 3600_000;
  if (ms > maxFutureMs || ms < maxPastMs) return { ok: false };
  return { ok: true, value: trimmed };
}

function formatArchiveDefaultOccasion(locale: string, capturedDate: string | null): string {
  if (locale === 'ru') return capturedDate ? `архив · ${capturedDate}` : 'архив фото';
  if (locale === 'de') return capturedDate ? `Archiv · ${capturedDate}` : 'Fotoarchiv';
  return capturedDate ? `archive · ${capturedDate}` : 'photo archive';
}

export interface AppDependencies {
  repo: TenantScopedRepo;
  gateway: ProductAIGateway;
  telegramClient?: TelegramClient;
  appleVerifier?: AppleIdentityVerifier;
}

export function createApp(depsFactory: (env: WorkerEnv) => AppDependencies) {
  const app = new Hono<{ Bindings: WorkerEnv }>();

  function isAdminAuthorized(c: { env: WorkerEnv; req: { header(name: string): string | undefined } }): boolean {
    const adminSecret = c.env.ADMIN_SECRET;
    const auth = c.req.header('Authorization') ?? '';
    return Boolean(adminSecret && constantTimeEqual(`Bearer ${adminSecret}`, auth));
  }

  app.get('/health', (c) => c.json({ ok: true, service: 'sprezzo-api' }));

  // Public Legal Bundle endpoint (RU / EN / DE) for Mini App, iOS & landing transparency
  app.get('/api/legal', (c) => {
    const locale = normalizeLocale(c.req.query('lang'), 'en');
    return c.json(getLegalBundle(locale));
  });

  // Independent Sign in with Apple authentication for native iOS app (zero DB migration)
  app.post('/api/auth/apple', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      identityToken?: string;
      locale?: string;
    };
    const identityToken = typeof body.identityToken === 'string' ? body.identityToken.trim() : '';
    if (!identityToken) {
      return c.json({ error: 'identityToken required' }, 400);
    }
    const secret = getMobileSessionSecret(c.env);
    if (!secret) {
      return c.json({ error: 'auth_not_configured' }, 503);
    }

    const deps = depsFactory(c.env);
    const verifier = deps.appleVerifier ?? verifyAppleIdentityToken;
    const verified = await verifier(identityToken, {
      expectedAudience: c.env.APPLE_BUNDLE_ID,
    });
    if (!verified) {
      return c.json({ error: 'invalid_apple_token' }, 401);
    }

    const tenantHash = await sha256Hex(`apple:${verified.sub}`);
    const ban = await deps.repo.isUserBanned(tenantHash);
    if (ban.banned) {
      return c.json({ error: 'user_banned' }, 403);
    }

    const nowIso = new Date().toISOString();
    const { tenant, isNew } = await deps.repo.getOrCreateTenantByHash(tenantHash, nowIso, body.locale);
    if (tenant.tgUserIdHash !== tenantHash) {
      const primaryBan = await deps.repo.isUserBanned(tenant.tgUserIdHash);
      if (primaryBan.banned) {
        return c.json({ error: 'user_banned' }, 403);
      }
    }
    if (isNew) {
      await deps.repo.recordProductEvent({
        tenantHash,
        eventName: 'onboarding_started',
        featureFlags: { source: 'ios', locale: tenant.locale },
        nowIso,
      });
    }

    const session = await signMobileSessionToken({
      tenantHash,
      provider: 'apple',
      secret,
    });
    return c.json({
      token: session.token,
      expiresAt: session.expiresAt,
      locale: tenant.locale,
      legalAccepted: deps.repo.hasAcceptedLegal(tenant),
      legalVersionRequired: LEGAL_VERSION,
      inviteRequired: c.env.INVITE_ONLY_MODE === 'true' && !tenant.inviteCodeUsed,
    });
  });

  // 1) Telegram Bot Webhook (secret-token verified)
  app.post('/webhook/telegram', async (c) => {
    const expectedSecret = c.env.TELEGRAM_WEBHOOK_SECRET;
    const providedSecret = c.req.header('X-Telegram-Bot-Api-Secret-Token') ?? '';
    if (!expectedSecret || !constantTimeEqual(expectedSecret, providedSecret)) {
      return c.json({ error: 'unauthorized' }, 401);
    }

    const update = (await c.req.json()) as TelegramUpdate;
    const deps = depsFactory(c.env);
    const tg = deps.telegramClient ?? createLiveTelegramClient(c.env.TELEGRAM_BOT_TOKEN);
    const result = await handleTelegramUpdate({
      update,
      env: c.env,
      repo: deps.repo,
      gateway: deps.gateway,
      media: c.env.MEDIA,
      tg,
    });
    return c.json(result);
  });

  // 2) Short-TTL signed R2 media endpoint (<= 15 min TTL, bound to tenantId + photoId)
  app.get('/media/:tenantId/:photoId', async (c) => {
    const { tenantId, photoId } = c.req.param();
    const exp = Number(c.req.query('exp') ?? 0);
    const sig = c.req.query('sig') ?? '';

    const valid = await verifyMediaToken({
      tenantId,
      photoId,
      exp,
      sig,
      secret: c.env.MEDIA_SIGNING_SECRET,
    });
    if (!valid) return c.json({ error: 'forbidden' }, 403);

    const { repo } = depsFactory(c.env);
    const r2Key = await repo.getPhotoR2Key(tenantId, photoId);
    if (!r2Key) return c.json({ error: 'not_found' }, 404);

    const obj = await c.env.MEDIA.get(r2Key);
    if (!obj) return c.json({ error: 'not_found' }, 404);

    return new Response(obj.body as BodyInit, {
      headers: {
        'Content-Type': obj.httpMetadata?.contentType ?? 'image/jpeg',
        'Cache-Control': 'private, max-age=300',
      },
    });
  });

  // 3) Privacy-Preserving Admin Endpoints (strict zero-PII, zero photos, zero wardrobe text, zero private messages)
  app.get('/api/admin/pulse', async (c) => {
    if (!isAdminAuthorized(c)) return c.json({ error: 'unauthorized' }, 401);

    const { repo, gateway } = depsFactory(c.env);
    const nowIso = new Date().toISOString();
    const monthPrefix = nowIso.slice(0, 7);
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const [mtdRealApiCostUsd, avgSessionCostUsd, circuit, cohorts, recentFeedback, referrals, usage] = await Promise.all([
      repo.getMtdRealApiSpendUsd(monthPrefix),
      repo.getAvgSessionCostUsd(since24h),
      gateway.getCircuitState(nowIso),
      repo.getGuardrailsCohortMetrics(nowIso),
      repo.listRecentFeedback(20),
      repo.getReferralGraphSummary(50),
      repo.getAnonymizedUsageMonitoring(nowIso, 50),
    ]);

    const guardrails = evaluateGuardrails({
      startedUsers: cohorts.startedUsers,
      usersWithFirstFeedback: cohorts.usersWithFirstFeedback,
      d7EligibleUsers: cohorts.d7EligibleUsers,
      d7RetainedUsers: cohorts.d7RetainedUsers,
      d3CurrentRetentionPct: cohorts.d3CurrentRetentionPct,
      d3BaselineRetentionPct: cohorts.d3CurrentRetentionPct,
      d3SampleSize: cohorts.d3SampleSize,
      avgRealCostPerSessionUsd: avgSessionCostUsd,
      mtdRealApiCostUsd,
      workingMonthlyApiCapUsd: Number(c.env.WORKING_MONTHLY_API_CAP_USD ?? 300),
    });

    return c.json({
      generatedAt: nowIso,
      circuit,
      cohorts,
      guardrails,
      referrals,
      usageTotals: usage.totals,
      recentFeedback,
    });
  });

  app.get('/api/admin/referrals', async (c) => {
    if (!isAdminAuthorized(c)) return c.json({ error: 'unauthorized' }, 401);
    const { repo } = depsFactory(c.env);
    const limit = parseBoundedLimit(c.req.query('limit'), 100, 500);
    return c.json(await repo.getReferralGraphSummary(limit));
  });

  app.get('/api/admin/usage', async (c) => {
    if (!isAdminAuthorized(c)) return c.json({ error: 'unauthorized' }, 401);
    const { repo } = depsFactory(c.env);
    const limit = parseBoundedLimit(c.req.query('limit'), 100, 500);
    return c.json(await repo.getAnonymizedUsageMonitoring(new Date().toISOString(), limit));
  });

  app.post('/api/admin/invites', async (c) => {
    if (!isAdminAuthorized(c)) return c.json({ error: 'unauthorized' }, 401);
    const { repo } = depsFactory(c.env);
    const body = (await c.req.json().catch(() => ({}))) as {
      maxUses?: number;
      note?: string;
      expiresAt?: string | null;
      customCode?: string;
    };
    const invite = await repo.createAdminInvite({
      maxUses: body.maxUses,
      note: body.note,
      expiresAt: body.expiresAt,
      customCode: body.customCode,
    });
    return c.json({ invite }, 201);
  });

  app.get('/api/admin/bans', async (c) => {
    if (!isAdminAuthorized(c)) return c.json({ error: 'unauthorized' }, 401);
    const { repo } = depsFactory(c.env);
    return c.json({ bans: await repo.listBannedUsers(100) });
  });

  app.post('/api/admin/bans', async (c) => {
    if (!isAdminAuthorized(c)) return c.json({ error: 'unauthorized' }, 401);
    const { repo } = depsFactory(c.env);
    const body = (await c.req.json().catch(() => ({}))) as {
      telegramUserId?: number | string;
      tenantHash?: string;
      reason?: string;
    };
    const rawIdentifier =
      body.telegramUserId != null ? String(body.telegramUserId) : (body.tenantHash ?? '').trim();
    if (!rawIdentifier) {
      return c.json({ error: 'telegramUserId or tenantHash required' }, 400);
    }
    const targetHash = await resolveTargetHash(rawIdentifier);
    const ban = await repo.banUser({
      tgUserIdHash: targetHash,
      reason: body.reason ?? 'admin_ban',
      bannedBy: 'admin_api',
    });
    return c.json({ ban }, 201);
  });

  app.delete('/api/admin/bans/:identifier', async (c) => {
    if (!isAdminAuthorized(c)) return c.json({ error: 'unauthorized' }, 401);
    const { repo } = depsFactory(c.env);
    const targetHash = await resolveTargetHash(c.req.param('identifier'));
    const removed = await repo.unbanUser(targetHash);
    if (!removed) return c.json({ error: 'not_found' }, 404);
    return c.json({ ok: true });
  });

  app.patch('/api/admin/users/:identifier/limits', async (c) => {
    if (!isAdminAuthorized(c)) return c.json({ error: 'unauthorized' }, 401);
    const { repo } = depsFactory(c.env);
    const targetHash = await resolveTargetHash(c.req.param('identifier'));
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: 'invalid_json' }, 400);
    }
    const parsed = parseValidatedQuotaOverrides(rawBody);
    if (!parsed.ok) return c.json({ error: parsed.error }, 400);
    const updated = await repo.updateTenantLimitsByHash(targetHash, parsed.overrides);
    if (!updated) return c.json({ error: 'not_found' }, 404);
    return c.json({ ok: true, limits: await repo.getTenantQuotaOverridesByHash(targetHash) });
  });

  // Helper: authenticate Telegram WebApp Mini App (X-Telegram-Init-Data) OR native iOS app (Bearer spz1.*)
  async function requireMiniAppTenant(c: { env: WorkerEnv; req: { header(name: string): string | undefined } }) {
    const initData = (c.req.header('X-Telegram-Init-Data') ?? '').trim();
    if (initData) {
      const tgUser = await verifyTelegramInitData(initData, c.env.TELEGRAM_BOT_TOKEN);
      if (!tgUser) return { error: 'unauthorized' as const, status: 401 as const };
      const tgHash = await sha256Hex(`tg:${tgUser.id}`);
      const deps = depsFactory(c.env);
      const ban = await deps.repo.isUserBanned(tgHash);
      if (ban.banned) {
        return { error: 'user_banned' as const, status: 403 as const };
      }
      const { tenant, isNew } = await deps.repo.getOrCreateTenantByHash(tgHash, undefined, tgUser.languageCode);
      if (tenant.tgUserIdHash !== tgHash) {
        const primaryBan = await deps.repo.isUserBanned(tenant.tgUserIdHash);
        if (primaryBan.banned) {
          return { error: 'user_banned' as const, status: 403 as const };
        }
      }
      if (isNew) {
        await deps.repo.recordProductEvent({
          tenantHash: tenant.tgUserIdHash,
          eventName: 'onboarding_started',
          featureFlags: { source: 'miniapp', locale: tenant.locale },
        });
      }
      return {
        tenant,
        tgHash: tenant.tgUserIdHash,
        authHash: tgHash,
        tgUserId: tgUser.id as number | null,
        authSource: 'miniapp' as const,
        deps,
      };
    }

    const authHeader = (c.req.header('Authorization') ?? '').trim();
    if (authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice('Bearer '.length).trim();
      const verified = await verifyMobileSessionToken(token, getMobileSessionSecret(c.env));
      if (!verified) return { error: 'unauthorized' as const, status: 401 as const };
      const deps = depsFactory(c.env);
      const ban = await deps.repo.isUserBanned(verified.tenantHash);
      if (ban.banned) {
        return { error: 'user_banned' as const, status: 403 as const };
      }
      const { tenant } = await deps.repo.getOrCreateTenantByHash(verified.tenantHash);
      if (tenant.tgUserIdHash !== verified.tenantHash) {
        const primaryBan = await deps.repo.isUserBanned(tenant.tgUserIdHash);
        if (primaryBan.banned) {
          return { error: 'user_banned' as const, status: 403 as const };
        }
      }
      return {
        tenant,
        tgHash: tenant.tgUserIdHash,
        authHash: verified.tenantHash,
        tgUserId: null as number | null,
        authSource: 'ios' as const,
        deps,
      };
    }

    return { error: 'unauthorized' as const, status: 401 as const };
  }

  async function signLookPhotoUrls(
    tenantId: string,
    photoIds: string[],
    secret: string
  ): Promise<string[]> {
    return Promise.all(
      photoIds.map(async (photoId) => {
        const { exp, sig } = await signMediaToken({
          tenantId,
          photoId,
          secret,
        });
        return `/media/${tenantId}/${photoId}?exp=${exp}&sig=${sig}`;
      })
    );
  }

  // 4) Authenticated Mini App REST API
  app.get('/api/me/profile', async (c) => {
    const ctx = await requireMiniAppTenant(c);
    if ('error' in ctx) return c.json({ error: ctx.error }, ctx.status);
    return c.json({
      locale: ctx.tenant.locale,
      localeExplicit: ctx.tenant.localeExplicit,
      plan: ctx.tenant.plan,
      inviteQuota: ctx.tenant.inviteQuota,
      inviteCodeUsed: ctx.tenant.inviteCodeUsed,
      legalVersionRequired: LEGAL_VERSION,
      legalAccepted: ctx.deps.repo.hasAcceptedLegal(ctx.tenant),
      legalAcceptedAt: ctx.tenant.legalAcceptedAt,
    });
  });

  app.post('/api/me/locale', async (c) => {
    const ctx = await requireMiniAppTenant(c);
    if ('error' in ctx) return c.json({ error: ctx.error }, ctx.status);
    const body = (await c.req.json().catch(() => ({}))) as { locale?: string };
    const locale = normalizeLocale(body.locale, ctx.tenant.locale);
    await ctx.deps.repo.setTenantLocale(ctx.tenant.tenantId, locale, true);
    return c.json({ ok: true, locale });
  });

  app.post('/api/me/consent', async (c) => {
    const ctx = await requireMiniAppTenant(c);
    if ('error' in ctx) return c.json({ error: ctx.error }, ctx.status);
    const body = (await c.req.json().catch(() => ({}))) as { accept?: boolean };
    if (body.accept !== true) return c.json({ error: 'accept=true required' }, 400);
    const res = await ctx.deps.repo.acceptLegalConsent(ctx.tenant.tenantId, LEGAL_VERSION);
    await ctx.deps.repo.recordProductEvent({
      tenantHash: ctx.tgHash,
      eventName: 'legal_consent_accepted',
      featureFlags: { version: LEGAL_VERSION, source: ctx.authSource },
    });
    return c.json({ ok: true, ...res });
  });

  app.get('/api/me/invites', async (c) => {
    const ctx = await requireMiniAppTenant(c);
    if ('error' in ctx) return c.json({ error: ctx.error }, ctx.status);
    const summary = await ctx.deps.repo.listUserInvites(ctx.tenant.tenantId, ctx.tgHash);
    return c.json({
      ...summary,
      botUsername: c.env.TELEGRAM_BOT_USERNAME ?? null,
    });
  });

  app.post('/api/me/invites', async (c) => {
    const ctx = await requireMiniAppTenant(c);
    if ('error' in ctx) return c.json({ error: ctx.error }, ctx.status);
    const isAdmin = ctx.tgUserId !== null && isAdminTelegramUser(ctx.tgUserId, c.env);
    if (c.env.INVITE_ONLY_MODE === 'true' && !ctx.tenant.inviteCodeUsed && !isAdmin) {
      return c.json({ error: 'invite_required' }, 403);
    }
    const circuit = await ctx.deps.gateway.getCircuitState();
    if (circuit.freezeInvites) {
      return c.json({ error: 'invites_frozen' }, 429);
    }
    const created = await ctx.deps.repo.createUserInvite({
      issuerTenantId: ctx.tenant.tenantId,
      issuerTenantHash: ctx.tgHash,
      maxUses: 1,
    });
    if (!created.ok) {
      return c.json({ error: created.reason }, 403);
    }
    await ctx.deps.repo.recordProductEvent({ tenantHash: ctx.tgHash, eventName: 'invite_created' });
    return c.json({ invite: created.invite, remainingQuota: created.remainingQuota }, 201);
  });

  app.post('/api/me/invites/redeem', async (c) => {
    const ctx = await requireMiniAppTenant(c);
    if ('error' in ctx) return c.json({ error: ctx.error }, ctx.status);
    const body = (await c.req.json().catch(() => ({}))) as { code?: string };
    const code = (body.code ?? '').trim();
    if (!code) return c.json({ error: 'code required' }, 400);
    const redeemed = await ctx.deps.repo.redeemInvite({
      code,
      childTenantId: ctx.tenant.tenantId,
      childTenantHash: ctx.tgHash,
    });
    if (!redeemed.ok) {
      return c.json({ error: redeemed.reason }, 400);
    }
    await ctx.deps.repo.recordProductEvent({
      tenantHash: ctx.tgHash,
      eventName: 'invite_redeemed',
      featureFlags: { source: ctx.authSource },
    });
    return c.json({ ok: true, inviteCode: redeemed.inviteCode });
  });

  app.post('/api/me/link-code', async (c) => {
    const ctx = await requireMiniAppTenant(c);
    if ('error' in ctx) return c.json({ error: ctx.error }, ctx.status);
    const nowIso = new Date().toISOString();
    const hourPrefix = nowIso.slice(0, 13);
    const expiresAtIso = new Date(Date.parse(`${hourPrefix}:00:00Z`) + 3600_000).toISOString();
    const rate = await ctx.deps.repo.checkAndConsumeRateLimit({
      tenantId: ctx.tenant.tenantId,
      bucketKey: `link_code_hour:${hourPrefix}`,
      limit: 10,
      expiresAtIso,
    });
    if (!rate.allowed) {
      return c.json({ error: 'link_rate_limit_reached' }, 429);
    }
    const link = await ctx.deps.repo.createAccountLinkCode(ctx.tenant.tenantId, nowIso);
    await ctx.deps.repo.recordProductEvent({
      tenantHash: ctx.tgHash,
      eventName: 'account_link_code_created',
      featureFlags: { source: ctx.authSource },
      nowIso,
    });
    return c.json(link, 201);
  });

  app.post('/api/me/link-account', async (c) => {
    const ctx = await requireMiniAppTenant(c);
    if ('error' in ctx) return c.json({ error: ctx.error }, ctx.status);
    const nowIso = new Date().toISOString();
    const hourPrefix = nowIso.slice(0, 13);
    const expiresAtIso = new Date(Date.parse(`${hourPrefix}:00:00Z`) + 3600_000).toISOString();
    const rate = await ctx.deps.repo.checkAndConsumeRateLimit({
      tenantId: ctx.tenant.tenantId,
      bucketKey: `link_redeem_hour:${hourPrefix}`,
      limit: 10,
      expiresAtIso,
    });
    if (!rate.allowed) {
      return c.json({ error: 'link_rate_limit_reached' }, 429);
    }

    const body = (await c.req.json().catch(() => ({}))) as { code?: string };
    const code = typeof body.code === 'string' ? body.code.trim() : '';
    if (!code) return c.json({ error: 'code required' }, 400);

    const res = await ctx.deps.repo.redeemAccountLinkCode({
      code,
      currentTenantId: ctx.tenant.tenantId,
      aliasTenantHash: ctx.authHash,
      nowIso,
    });
    if (!res.ok) {
      const status = res.reason === 'banned' ? 403 : res.reason === 'already_linked_elsewhere' ? 409 : 400;
      return c.json({ error: res.reason }, status);
    }
    await ctx.deps.repo.recordProductEvent({
      tenantHash: res.tenant.tgUserIdHash,
      eventName: 'account_linked',
      featureFlags: {
        source: ctx.authSource,
        alreadyLinked: res.alreadyLinked,
        mergedLooks: res.mergedLooks,
        mergedItems: res.mergedItems,
      },
      nowIso,
    });
    return c.json({
      ok: true,
      alreadyLinked: res.alreadyLinked,
      mergedLooks: res.mergedLooks,
      mergedItems: res.mergedItems,
      locale: res.tenant.locale,
      legalAccepted: ctx.deps.repo.hasAcceptedLegal(res.tenant),
    });
  });

  app.get('/api/me/looks', async (c) => {
    const ctx = await requireMiniAppTenant(c);
    if ('error' in ctx) return c.json({ error: ctx.error }, ctx.status);

    const looks = await ctx.deps.repo.listLooks(ctx.tenant.tenantId, 50);
    const signedLooks = await Promise.all(
      looks.map(async (look) => {
        const photoUrls = await signLookPhotoUrls(ctx.tenant.tenantId, look.photoIds, c.env.MEDIA_SIGNING_SECRET);
        return { ...look, photoUrls };
      })
    );
    return c.json({ looks: signedLooks });
  });

  app.post('/api/me/looks/analyze', async (c) => {
    const ctx = await requireMiniAppTenant(c);
    if ('error' in ctx) return c.json({ error: ctx.error }, ctx.status);
    const isAdmin = ctx.tgUserId !== null && isAdminTelegramUser(ctx.tgUserId, c.env);
    if (c.env.INVITE_ONLY_MODE === 'true' && !ctx.tenant.inviteCodeUsed && !isAdmin) {
      return c.json({ error: 'invite_required' }, 403);
    }
    if (c.env.REQUIRE_LEGAL_CONSENT !== 'false' && !ctx.deps.repo.hasAcceptedLegal(ctx.tenant)) {
      return c.json({ error: 'consent_required', legalVersionRequired: LEGAL_VERSION }, 403);
    }

    let body: {
      imageBase64Jpeg?: string;
      occasion?: string;
      beforeLookId?: string | null;
      importMode?: 'live' | 'archive';
      capturedDate?: string | null;
      width?: number;
      height?: number;
    };
    try {
      body = (await c.req.json()) as typeof body;
    } catch {
      return c.json({ error: 'invalid_json' }, 400);
    }

    const importMode = body.importMode === 'archive' ? 'archive' : 'live';
    const nowIso = new Date().toISOString();
    const parsedCapturedDate = parseCapturedDate(body.capturedDate, nowIso);
    if (!parsedCapturedDate.ok) {
      return c.json({ error: 'invalid_captured_date' }, 400);
    }
    const capturedDate = parsedCapturedDate.value;

    const rawBase64 = typeof body.imageBase64Jpeg === 'string' ? body.imageBase64Jpeg : '';
    const rawBytes = decodeBase64Jpeg(rawBase64);
    if (!rawBytes || rawBytes.byteLength === 0) {
      return c.json({ error: 'imageBase64Jpeg required' }, 400);
    }
    if (rawBytes.byteLength > MAX_MOBILE_PHOTO_BYTES) {
      return c.json({ error: 'photo_too_large' }, 413);
    }
    if (!isJpeg(rawBytes)) {
      return c.json({ error: 'invalid_jpeg' }, 400);
    }

    const beforeLookIdRaw = typeof body.beforeLookId === 'string' ? body.beforeLookId.trim() : '';
    let beforeLook: LookRecord | null = null;
    if (beforeLookIdRaw) {
      beforeLook = await ctx.deps.repo.getLook(ctx.tenant.tenantId, beforeLookIdRaw);
      if (!beforeLook) {
        return c.json({ error: 'before_look_not_found' }, 404);
      }
    }

    const monthlyCount = await ctx.deps.repo.countMonthlyLooks(ctx.tenant.tenantId, nowIso.slice(0, 7));
    if (monthlyCount >= ctx.tenant.monthlyLookLimit) {
      return c.json({ error: 'monthly_limit_reached', limit: ctx.tenant.monthlyLookLimit }, 429);
    }

    const cleanBytes = stripJpegExif(rawBytes);
    const sha = await sha256Hex(cleanBytes);

    // Locale-aware SHA-256 idempotency dedup ($0 on repeat upload)
    const duplicate = await ctx.deps.repo.findPhotoBySha256(ctx.tenant.tenantId, sha);
    if (duplicate && !beforeLook) {
      const existingLook = await ctx.deps.repo.getLook(ctx.tenant.tenantId, duplicate.lookId);
      if (existingLook && doesCritiqueMatchLocale(existingLook.review, ctx.tenant.locale)) {
        const photoUrls = await signLookPhotoUrls(
          ctx.tenant.tenantId,
          existingLook.photoIds,
          c.env.MEDIA_SIGNING_SECRET
        );
        return c.json({
          look: { ...existingLook, photoUrls },
          items: [],
          dedupHit: true,
          beforeLookId: null,
          importMode,
          capturedDate,
          remainingHourlyQuota: null,
        });
      }
    }

    // Hard per-user anti-abuse gate BEFORE consuming hourly rate limit or writing R2
    try {
      await ctx.deps.gateway.assertUserWithinHardLimits(ctx.tgHash, nowIso);
    } catch (err) {
      if (err instanceof UserQuotaExceededError) {
        await ctx.deps.repo.recordProductEvent({
          tenantHash: ctx.tgHash,
          eventName: 'user_quota_exceeded',
          featureFlags: { metric: err.metric, current: err.current, limit: err.limit, source: ctx.authSource },
          nowIso,
        });
        return c.json(
          { error: 'user_quota_exceeded', metric: err.metric, current: err.current, limit: err.limit },
          429
        );
      }
      throw err;
    }

    const hourlyLimit = Math.max(1, Number(c.env.HOURLY_PHOTO_LIMIT ?? 5));
    const { bucketKey, expiresAtIso } = buildHourlyPhotoBucket(nowIso);
    const rate = await ctx.deps.repo.checkAndConsumeRateLimit({
      tenantId: ctx.tenant.tenantId,
      bucketKey,
      limit: hourlyLimit,
      expiresAtIso,
    });
    if (!rate.allowed) {
      await ctx.deps.repo.recordProductEvent({
        tenantHash: ctx.tgHash,
        eventName: 'rate_limit_hit',
        featureFlags: { bucket: 'hourly_photo', limit: rate.limit, currentCount: rate.currentCount, source: ctx.authSource },
        nowIso,
      });
      return c.json({ error: 'hourly_rate_limit_reached', limit: rate.limit }, 429);
    }

    const r2Key = `tenants/${ctx.tenant.tenantId}/photos/${sha.slice(0, 24)}.jpg`;
    await c.env.MEDIA.put(r2Key, cleanBytes, { httpMetadata: { contentType: 'image/jpeg' } });

    const [wardrobe, recentLooks, overlay] = await Promise.all([
      ctx.deps.repo.listWardrobe(ctx.tenant.tenantId),
      ctx.deps.repo.listLooks(ctx.tenant.tenantId, 5),
      ctx.deps.repo.getStyleOverlay(ctx.tenant.tenantId),
    ]);
    const rawOccasion = typeof body.occasion === 'string' ? body.occasion.trim().slice(0, 200) : '';
    const effectiveOccasion =
      rawOccasion ||
      beforeLook?.occasion ||
      (importMode === 'archive' ? formatArchiveDefaultOccasion(ctx.tenant.locale, capturedDate) : '');
    const width =
      typeof body.width === 'number' && Number.isFinite(body.width) && body.width > 0
        ? Math.min(10000, Math.floor(body.width))
        : 0;
    const height =
      typeof body.height === 'number' && Number.isFinite(body.height) && body.height > 0
        ? Math.min(10000, Math.floor(body.height))
        : 0;

    const sessionId = `ses_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    try {
      const analysis = await ctx.deps.gateway.analyzeMorningSelfie({
        tenantHash: ctx.tgHash,
        sessionId,
        imageBase64Jpeg: bytesToBase64(cleanBytes),
        occasion: effectiveOccasion,
        wardrobe,
        recentLooks,
        overlay: overlay?.compiledRules ?? null,
        locale: ctx.tenant.locale,
        beforeLook,
        nowIso,
      });

      const saved = await ctx.deps.repo.saveLookWithPhotoAndItems({
        tenantId: ctx.tenant.tenantId,
        occasion: effectiveOccasion,
        verdict: analysis.verdict,
        promptVersion: analysis.promptVersion,
        overlayVersion: overlay?.version ?? 0,
        photo: { r2Key, sha256: sha, width, height },
        detectedGarments: analysis.detectedGarments,
        nowIso,
      });

      await ctx.deps.repo.recordProductEvent({
        tenantHash: ctx.tgHash,
        eventName: 'first_feedback_or_look_completed',
        promptVersion: analysis.promptVersion,
        featureFlags: {
          source: ctx.authSource,
          importMode,
          ...(capturedDate ? { capturedDate } : {}),
          locale: ctx.tenant.locale,
          lookId: saved.look.lookId,
          ...(beforeLook ? { afterCheckOf: beforeLook.lookId } : {}),
        },
        nowIso,
      });

      if (importMode === 'archive') {
        await ctx.deps.repo.recordProductEvent({
          tenantHash: ctx.tgHash,
          eventName: 'archive_look_imported',
          promptVersion: analysis.promptVersion,
          featureFlags: {
            source: ctx.authSource,
            locale: ctx.tenant.locale,
            lookId: saved.look.lookId,
            capturedDate,
            detectedItemCount: saved.items.length,
          },
          nowIso,
        });
      }

      if (beforeLook) {
        const scoreDelta =
          beforeLook.score !== null && analysis.verdict.score !== null
            ? analysis.verdict.score - beforeLook.score
            : null;
        await ctx.deps.repo.recordProductEvent({
          tenantHash: ctx.tgHash,
          eventName: 'after_check_completed',
          promptVersion: analysis.promptVersion,
          featureFlags: {
            source: ctx.authSource,
            beforeLookId: beforeLook.lookId,
            afterLookId: saved.look.lookId,
            beforeScore: beforeLook.score,
            afterScore: analysis.verdict.score,
            scoreDelta,
            locale: ctx.tenant.locale,
          },
          nowIso,
        });
      }

      const photoUrls = await signLookPhotoUrls(ctx.tenant.tenantId, saved.look.photoIds, c.env.MEDIA_SIGNING_SECRET);
      return c.json(
        {
          look: { ...saved.look, photoUrls },
          items: saved.items,
          dedupHit: false,
          beforeLookId: beforeLook?.lookId ?? null,
          importMode,
          capturedDate,
          remainingHourlyQuota: Math.max(0, rate.limit - rate.currentCount),
        },
        201
      );
    } catch (err) {
      if (err instanceof BudgetKillSwitchError) {
        return c.json({ error: 'budget_kill_switch' }, 503);
      }
      if (err instanceof UserQuotaExceededError) {
        await ctx.deps.repo.recordProductEvent({
          tenantHash: ctx.tgHash,
          eventName: 'user_quota_exceeded',
          featureFlags: { metric: err.metric, current: err.current, limit: err.limit, source: ctx.authSource },
          nowIso,
        });
        return c.json(
          { error: 'user_quota_exceeded', metric: err.metric, current: err.current, limit: err.limit },
          429
        );
      }
      throw err;
    }
  });

  app.post('/api/me/looks/:lookId/ask', async (c) => {
    const ctx = await requireMiniAppTenant(c);
    if ('error' in ctx) return c.json({ error: ctx.error }, ctx.status);
    const isAdmin = ctx.tgUserId !== null && isAdminTelegramUser(ctx.tgUserId, c.env);
    if (c.env.INVITE_ONLY_MODE === 'true' && !ctx.tenant.inviteCodeUsed && !isAdmin) {
      return c.json({ error: 'invite_required' }, 403);
    }
    if (c.env.REQUIRE_LEGAL_CONSENT !== 'false' && !ctx.deps.repo.hasAcceptedLegal(ctx.tenant)) {
      return c.json({ error: 'consent_required', legalVersionRequired: LEGAL_VERSION }, 403);
    }

    const body = (await c.req.json().catch(() => ({}))) as { question?: string };
    const question = typeof body.question === 'string' ? body.question.trim() : '';
    if (!question || question.length > 500) {
      return c.json({ error: 'question required (1..500 chars)' }, 400);
    }

    const lookId = c.req.param('lookId');
    const look = await ctx.deps.repo.getLook(ctx.tenant.tenantId, lookId);
    if (!look) {
      return c.json({ error: 'not_found' }, 404);
    }

    const nowIso = new Date().toISOString();
    const [wardrobe, overlay] = await Promise.all([
      ctx.deps.repo.listWardrobe(ctx.tenant.tenantId),
      ctx.deps.repo.getStyleOverlay(ctx.tenant.tenantId),
    ]);
    const sessionId = `qa_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    try {
      const qa = await ctx.deps.gateway.answerOutfitQuestion({
        tenantHash: ctx.tgHash,
        sessionId,
        question,
        lastLook: look,
        wardrobe,
        overlay: overlay?.compiledRules ?? null,
        locale: ctx.tenant.locale,
        nowIso,
      });
      if (!qa) {
        return c.json({ error: 'assistant_unavailable' }, 503);
      }
      await ctx.deps.repo.recordProductEvent({
        tenantHash: ctx.tgHash,
        eventName: 'followup_question_answered',
        featureFlags: { locale: ctx.tenant.locale, hasLastLook: true, source: ctx.authSource },
        nowIso,
      });
      return c.json({ lookId: look.lookId, answer: qa.answer });
    } catch (err) {
      if (err instanceof UserQuotaExceededError) {
        return c.json(
          { error: 'user_quota_exceeded', metric: err.metric, current: err.current, limit: err.limit },
          429
        );
      }
      if (err instanceof BudgetKillSwitchError) {
        return c.json({ error: 'budget_kill_switch' }, 503);
      }
      throw err;
    }
  });

  app.post('/api/me/looks/:lookId/feedback', async (c) => {
    const ctx = await requireMiniAppTenant(c);
    if ('error' in ctx) return c.json({ error: ctx.error }, ctx.status);
    const lookId = c.req.param('lookId');
    const look = await ctx.deps.repo.getLook(ctx.tenant.tenantId, lookId);
    if (!look) return c.json({ error: 'not_found' }, 404);

    const body = (await c.req.json().catch(() => ({}))) as { kind?: string };
    const eventByKind: Record<string, string> = {
      useful: 'probe_useful',
      wrong_fact: 'hallucination_flag',
      improved: 'after_check_improved',
      same: 'after_check_not_improved',
    };
    const eventName = typeof body.kind === 'string' ? eventByKind[body.kind] : undefined;
    if (!eventName) {
      return c.json({ error: 'invalid_feedback_kind' }, 400);
    }

    await ctx.deps.repo.recordProductEvent({
      tenantHash: ctx.tgHash,
      eventName,
      featureFlags: { lookId: look.lookId, source: ctx.authSource },
    });
    return c.json({ ok: true, lookId: look.lookId, kind: body.kind });
  });

  app.get('/api/me/wardrobe', async (c) => {
    const ctx = await requireMiniAppTenant(c);
    if ('error' in ctx) return c.json({ error: ctx.error }, ctx.status);
    const items = await ctx.deps.repo.listWardrobe(ctx.tenant.tenantId);
    return c.json({ items });
  });

  app.get('/api/me/digest', async (c) => {
    const ctx = await requireMiniAppTenant(c);
    if ('error' in ctx) return c.json({ error: ctx.error }, ctx.status);
    const [wardrobe, looks] = await Promise.all([
      ctx.deps.repo.listWardrobe(ctx.tenant.tenantId),
      ctx.deps.repo.listLooks(ctx.tenant.tenantId, 30),
    ]);
    await ctx.deps.repo.recordProductEvent({
      tenantHash: ctx.tgHash,
      eventName: 'weekly_digest_viewed',
      featureFlags: { source: 'miniapp' },
    });
    return c.json(buildWeeklyWardrobeDigest(wardrobe, looks, new Date().toISOString(), ctx.tenant.locale));
  });

  app.get('/api/me/capsule', async (c) => {
    const ctx = await requireMiniAppTenant(c);
    if ('error' in ctx) return c.json({ error: ctx.error }, ctx.status);
    const days = Number(c.req.query('days') ?? 3);
    const defaultOcc = ctx.tenant.locale === 'en' ? 'trip' : ctx.tenant.locale === 'de' ? 'Reise' : 'поездка';
    const occasion = (c.req.query('occasion') ?? defaultOcc).trim() || defaultOcc;
    const rainyOrCold = c.req.query('rainy') === '1' || c.req.query('rainy') === 'true';
    const wardrobe = await ctx.deps.repo.listWardrobe(ctx.tenant.tenantId);
    await ctx.deps.repo.recordProductEvent({
      tenantHash: ctx.tgHash,
      eventName: 'capsule_requested',
      featureFlags: { source: 'miniapp', days },
    });
    return c.json(buildDeterministicTravelCapsule(wardrobe, { days, occasion, rainyOrCold, locale: ctx.tenant.locale }));
  });

  app.post('/api/me/wardrobe/:itemId/confirm', async (c) => {
    const ctx = await requireMiniAppTenant(c);
    if ('error' in ctx) return c.json({ error: ctx.error }, ctx.status);
    const ok = await ctx.deps.repo.confirmWardrobeItem(ctx.tenant.tenantId, c.req.param('itemId'));
    if (!ok) return c.json({ error: 'not_found' }, 404);
    await ctx.deps.repo.recordProductEvent({
      tenantHash: ctx.tgHash,
      eventName: 'item_confirmed',
      featureFlags: { source: 'miniapp' },
    });
    return c.json({ ok: true });
  });

  app.post('/api/me/wardrobe/merge', async (c) => {
    const ctx = await requireMiniAppTenant(c);
    if ('error' in ctx) return c.json({ error: ctx.error }, ctx.status);
    const body = (await c.req.json()) as { sourceItemId?: string; targetItemId?: string };
    if (!body.sourceItemId || !body.targetItemId) {
      return c.json({ error: 'sourceItemId and targetItemId required' }, 400);
    }
    const ok = await ctx.deps.repo.mergeWardrobeItems(ctx.tenant.tenantId, body.sourceItemId, body.targetItemId);
    if (!ok) return c.json({ error: 'not_found_or_invalid' }, 404);
    await ctx.deps.repo.recordProductEvent({
      tenantHash: ctx.tgHash,
      eventName: 'item_merged',
      featureFlags: { source: 'miniapp' },
    });
    return c.json({ ok: true });
  });

  app.delete('/api/me/wardrobe/:itemId', async (c) => {
    const ctx = await requireMiniAppTenant(c);
    if ('error' in ctx) return c.json({ error: ctx.error }, ctx.status);
    const ok = await ctx.deps.repo.deleteWardrobeItem(ctx.tenant.tenantId, c.req.param('itemId'));
    if (!ok) return c.json({ error: 'not_found' }, 404);
    return c.json({ ok: true });
  });

  app.get('/api/me/style', async (c) => {
    const ctx = await requireMiniAppTenant(c);
    if ('error' in ctx) return c.json({ error: ctx.error }, ctx.status);
    const overlay = await ctx.deps.repo.getStyleOverlay(ctx.tenant.tenantId);
    return c.json({ overlay });
  });

  app.post('/api/me/style', async (c) => {
    const ctx = await requireMiniAppTenant(c);
    if ('error' in ctx) return c.json({ error: ctx.error }, ctx.status);
    const isAdmin = ctx.tgUserId !== null && isAdminTelegramUser(ctx.tgUserId, c.env);
    if (c.env.INVITE_ONLY_MODE === 'true' && !ctx.tenant.inviteCodeUsed && !isAdmin) {
      return c.json({ error: 'invite_required' }, 403);
    }
    if (c.env.REQUIRE_LEGAL_CONSENT !== 'false' && !ctx.deps.repo.hasAcceptedLegal(ctx.tenant)) {
      return c.json({ error: 'consent_required', legalVersionRequired: LEGAL_VERSION }, 403);
    }
    const body = (await c.req.json()) as { instruction?: string };
    const instruction = (body.instruction ?? '').trim();
    if (!instruction) return c.json({ error: 'instruction required' }, 400);
    const existing = await ctx.deps.repo.getStyleOverlay(ctx.tenant.tenantId);
    try {
      const compiled = await ctx.deps.gateway.compileUserStyleOverlay({
        tenantHash: ctx.tgHash,
        sessionId: `ovr_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`,
        currentRules: existing?.compiledRules ?? null,
        instruction,
      });
      const overlay = await ctx.deps.repo.upsertStyleOverlay(ctx.tenant.tenantId, instruction, compiled.rules);
      await ctx.deps.repo.recordProductEvent({
        tenantHash: ctx.tgHash,
        eventName: 'style_overlay_updated',
        featureFlags: { source: 'miniapp' },
      });
      return c.json({ overlay });
    } catch (err) {
      if (err instanceof UserQuotaExceededError) {
        return c.json(
          { error: 'user_quota_exceeded', metric: err.metric, current: err.current, limit: err.limit },
          429
        );
      }
      if (err instanceof BudgetKillSwitchError) {
        return c.json({ error: 'budget_kill_switch' }, 429);
      }
      throw err;
    }
  });

  app.delete('/api/me/style', async (c) => {
    const ctx = await requireMiniAppTenant(c);
    if ('error' in ctx) return c.json({ error: ctx.error }, ctx.status);
    await ctx.deps.repo.resetStyleOverlay(ctx.tenant.tenantId);
    await ctx.deps.repo.recordProductEvent({
      tenantHash: ctx.tgHash,
      eventName: 'style_overlay_reset',
      featureFlags: { source: 'miniapp' },
    });
    return c.json({ ok: true });
  });

  app.post('/api/me/feedback', async (c) => {
    const ctx = await requireMiniAppTenant(c);
    if ('error' in ctx) return c.json({ error: ctx.error }, ctx.status);
    const body = (await c.req.json()) as { message?: string };
    const message = (body.message ?? '').trim();
    if (!message) return c.json({ error: 'message required' }, 400);

    const nowIso = new Date().toISOString();
    const dayPrefix = nowIso.slice(0, 10);
    const dayExpiresIso = new Date(Date.parse(`${dayPrefix}T00:00:00Z`) + 24 * 3600_000).toISOString();
    const fbRate = await ctx.deps.repo.checkAndConsumeRateLimit({
      tenantId: ctx.tenant.tenantId,
      bucketKey: `feedback_day:${dayPrefix}`,
      limit: 10,
      expiresAtIso: dayExpiresIso,
    });
    if (!fbRate.allowed) {
      return c.json({ error: 'daily_feedback_limit_reached' }, 429);
    }

    const { feedbackId } = await ctx.deps.repo.recordUserFeedback({
      tenantId: ctx.tenant.tenantId,
      tenantHash: ctx.tgHash,
      message,
      category: 'general',
      nowIso,
    });
    await ctx.deps.repo.recordProductEvent({
      tenantHash: ctx.tgHash,
      eventName: 'feedback_submitted',
      featureFlags: { source: 'miniapp' },
      nowIso,
    });
    return c.json({ ok: true, feedbackId });
  });

  app.get('/api/me/export', async (c) => {
    const ctx = await requireMiniAppTenant(c);
    if ('error' in ctx) return c.json({ error: ctx.error }, ctx.status);
    const payload = await ctx.deps.repo.exportTenantData(ctx.tenant.tenantId);
    return c.json(payload);
  });

  app.delete('/api/me/account', async (c) => {
    const ctx = await requireMiniAppTenant(c);
    if ('error' in ctx) return c.json({ error: ctx.error }, ctx.status);
    const { deletedR2Keys } = await ctx.deps.repo.hardDeleteTenant(ctx.tenant.tenantId);
    if (deletedR2Keys.length > 0) {
      await c.env.MEDIA.delete(deletedR2Keys);
    }
    return c.json({ ok: true, deletedPhotos: deletedR2Keys.length });
  });

  // Fallback to Cloudflare Workers Static Assets (React + Vite Mini App SPA)
  app.all('*', async (c) => {
    if (c.env.ASSETS) {
      return c.env.ASSETS.fetch(c.req.raw);
    }
    return c.json({ error: 'not_found' }, 404);
  });

  return app;
}
