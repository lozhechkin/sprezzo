import { BudgetKillSwitchError, UserQuotaExceededError, type ProductAIGateway } from '@sprezzo/ai-gateway';
import {
  buildDeterministicTravelCapsule,
  buildWeeklyWardrobeDigest,
  evaluateGuardrails,
  getLegalBundle,
  LEGAL_VERSION,
  normalizeLocale,
  sha256Hex,
  type TenantScopedRepo,
  type UserQuotaOverrides,
} from '@sprezzo/domain';
import { Hono } from 'hono';
import type { WorkerEnv } from './env.js';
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

export interface AppDependencies {
  repo: TenantScopedRepo;
  gateway: ProductAIGateway;
  telegramClient?: TelegramClient;
}

export function createApp(depsFactory: (env: WorkerEnv) => AppDependencies) {
  const app = new Hono<{ Bindings: WorkerEnv }>();

  function isAdminAuthorized(c: { env: WorkerEnv; req: { header(name: string): string | undefined } }): boolean {
    const adminSecret = c.env.ADMIN_SECRET;
    const auth = c.req.header('Authorization') ?? '';
    return Boolean(adminSecret && constantTimeEqual(`Bearer ${adminSecret}`, auth));
  }

  app.get('/health', (c) => c.json({ ok: true, service: 'sprezzo-api' }));

  // Public Legal Bundle endpoint (RU / EN / DE) for Mini App & landing transparency
  app.get('/api/legal', (c) => {
    const locale = normalizeLocale(c.req.query('lang'), 'en');
    return c.json(getLegalBundle(locale));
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

  // Helper: authenticate Telegram WebApp Mini App user via HMAC initData + enforce admin bans
  async function requireMiniAppTenant(c: { env: WorkerEnv; req: { header(name: string): string | undefined } }) {
    const initData = c.req.header('X-Telegram-Init-Data') ?? '';
    const tgUser = await verifyTelegramInitData(initData, c.env.TELEGRAM_BOT_TOKEN);
    if (!tgUser) return { error: 'unauthorized' as const, status: 401 as const };
    const tgHash = await sha256Hex(`tg:${tgUser.id}`);
    const deps = depsFactory(c.env);
    const ban = await deps.repo.isUserBanned(tgHash);
    if (ban.banned) {
      return { error: 'user_banned' as const, status: 403 as const };
    }
    const { tenant, isNew } = await deps.repo.getOrCreateTenantByHash(tgHash, undefined, tgUser.languageCode);
    if (isNew) {
      await deps.repo.recordProductEvent({
        tenantHash: tgHash,
        eventName: 'onboarding_started',
        featureFlags: { source: 'miniapp', locale: tenant.locale },
      });
    }
    return { tenant, tgHash, tgUserId: tgUser.id, deps };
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
      featureFlags: { version: LEGAL_VERSION, source: 'miniapp' },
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
    if (c.env.INVITE_ONLY_MODE === 'true' && !ctx.tenant.inviteCodeUsed && !isAdminTelegramUser(ctx.tgUserId, c.env)) {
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

  app.get('/api/me/looks', async (c) => {
    const ctx = await requireMiniAppTenant(c);
    if ('error' in ctx) return c.json({ error: ctx.error }, ctx.status);

    const looks = await ctx.deps.repo.listLooks(ctx.tenant.tenantId, 50);
    const signedLooks = await Promise.all(
      looks.map(async (look) => {
        const photoUrls = await Promise.all(
          look.photoIds.map(async (photoId) => {
            const { exp, sig } = await signMediaToken({
              tenantId: ctx.tenant.tenantId,
              photoId,
              secret: c.env.MEDIA_SIGNING_SECRET,
            });
            return `/media/${ctx.tenant.tenantId}/${photoId}?exp=${exp}&sig=${sig}`;
          })
        );
        return { ...look, photoUrls };
      })
    );
    return c.json({ looks: signedLooks });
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
    if (c.env.INVITE_ONLY_MODE === 'true' && !ctx.tenant.inviteCodeUsed && !isAdminTelegramUser(ctx.tgUserId, c.env)) {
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
