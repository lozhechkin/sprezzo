import type { ProductAIGateway } from '@sprezzo/ai-gateway';
import {
  buildDeterministicTravelCapsule,
  buildWeeklyWardrobeDigest,
  evaluateGuardrails,
  sha256Hex,
  type TenantScopedRepo,
} from '@sprezzo/domain';
import { Hono } from 'hono';
import type { WorkerEnv } from './env.js';
import { constantTimeEqual, signMediaToken, verifyMediaToken, verifyTelegramInitData } from './telegram-auth.js';
import { createLiveTelegramClient, handleTelegramUpdate, type TelegramClient, type TelegramUpdate } from './telegram-bot.js';

export interface AppDependencies {
  repo: TenantScopedRepo;
  gateway: ProductAIGateway;
  telegramClient?: TelegramClient;
}

export function createApp(depsFactory: (env: WorkerEnv) => AppDependencies) {
  const app = new Hono<{ Bindings: WorkerEnv }>();

  app.get('/health', (c) => c.json({ ok: true, service: 'sprezzo-api' }));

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

  // 3) Anonymized FinOps & Guardrails pulse endpoint for Autonomous PO / Daily Sync Brief
  app.get('/api/admin/pulse', async (c) => {
    const adminSecret = c.env.ADMIN_SECRET;
    const auth = c.req.header('Authorization') ?? '';
    if (!adminSecret || !constantTimeEqual(`Bearer ${adminSecret}`, auth)) {
      return c.json({ error: 'unauthorized' }, 401);
    }

    const { repo, gateway } = depsFactory(c.env);
    const nowIso = new Date().toISOString();
    const monthPrefix = nowIso.slice(0, 7);
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const [mtdRealApiCostUsd, avgSessionCostUsd, circuit, cohorts, recentFeedback] = await Promise.all([
      repo.getMtdRealApiSpendUsd(monthPrefix),
      repo.getAvgSessionCostUsd(since24h),
      gateway.getCircuitState(nowIso),
      repo.getGuardrailsCohortMetrics(nowIso),
      repo.listRecentFeedback(20),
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
      recentFeedback,
    });
  });

  // Helper: authenticate Telegram WebApp Mini App user via HMAC initData
  async function requireMiniAppTenant(c: { env: WorkerEnv; req: { header(name: string): string | undefined } }) {
    const initData = c.req.header('X-Telegram-Init-Data') ?? '';
    const tgUser = await verifyTelegramInitData(initData, c.env.TELEGRAM_BOT_TOKEN);
    if (!tgUser) return null;
    const tgHash = await sha256Hex(`tg:${tgUser.id}`);
    const deps = depsFactory(c.env);
    const { tenant, isNew } = await deps.repo.getOrCreateTenantByHash(tgHash);
    if (isNew) {
      await deps.repo.recordProductEvent({
        tenantHash: tgHash,
        eventName: 'onboarding_started',
        featureFlags: { source: 'miniapp' },
      });
    }
    return { tenant, tgHash, deps };
  }

  // 4) Authenticated Mini App REST API
  app.get('/api/me/looks', async (c) => {
    const ctx = await requireMiniAppTenant(c);
    if (!ctx) return c.json({ error: 'unauthorized' }, 401);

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
    if (!ctx) return c.json({ error: 'unauthorized' }, 401);
    const items = await ctx.deps.repo.listWardrobe(ctx.tenant.tenantId);
    return c.json({ items });
  });

  app.get('/api/me/digest', async (c) => {
    const ctx = await requireMiniAppTenant(c);
    if (!ctx) return c.json({ error: 'unauthorized' }, 401);
    const [wardrobe, looks] = await Promise.all([
      ctx.deps.repo.listWardrobe(ctx.tenant.tenantId),
      ctx.deps.repo.listLooks(ctx.tenant.tenantId, 30),
    ]);
    await ctx.deps.repo.recordProductEvent({
      tenantHash: ctx.tgHash,
      eventName: 'weekly_digest_viewed',
      featureFlags: { source: 'miniapp' },
    });
    return c.json(buildWeeklyWardrobeDigest(wardrobe, looks));
  });

  app.get('/api/me/capsule', async (c) => {
    const ctx = await requireMiniAppTenant(c);
    if (!ctx) return c.json({ error: 'unauthorized' }, 401);
    const days = Number(c.req.query('days') ?? 3);
    const occasion = (c.req.query('occasion') ?? 'поездка').trim() || 'поездка';
    const rainyOrCold = c.req.query('rainy') === '1' || c.req.query('rainy') === 'true';
    const wardrobe = await ctx.deps.repo.listWardrobe(ctx.tenant.tenantId);
    await ctx.deps.repo.recordProductEvent({
      tenantHash: ctx.tgHash,
      eventName: 'capsule_requested',
      featureFlags: { source: 'miniapp', days },
    });
    return c.json(buildDeterministicTravelCapsule(wardrobe, { days, occasion, rainyOrCold }));
  });

  app.post('/api/me/wardrobe/:itemId/confirm', async (c) => {
    const ctx = await requireMiniAppTenant(c);
    if (!ctx) return c.json({ error: 'unauthorized' }, 401);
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
    if (!ctx) return c.json({ error: 'unauthorized' }, 401);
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
    if (!ctx) return c.json({ error: 'unauthorized' }, 401);
    const ok = await ctx.deps.repo.deleteWardrobeItem(ctx.tenant.tenantId, c.req.param('itemId'));
    if (!ok) return c.json({ error: 'not_found' }, 404);
    return c.json({ ok: true });
  });

  app.get('/api/me/style', async (c) => {
    const ctx = await requireMiniAppTenant(c);
    if (!ctx) return c.json({ error: 'unauthorized' }, 401);
    const overlay = await ctx.deps.repo.getStyleOverlay(ctx.tenant.tenantId);
    return c.json({ overlay });
  });

  app.post('/api/me/style', async (c) => {
    const ctx = await requireMiniAppTenant(c);
    if (!ctx) return c.json({ error: 'unauthorized' }, 401);
    const body = (await c.req.json()) as { instruction?: string };
    const instruction = (body.instruction ?? '').trim();
    if (!instruction) return c.json({ error: 'instruction required' }, 400);
    const existing = await ctx.deps.repo.getStyleOverlay(ctx.tenant.tenantId);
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
  });

  app.delete('/api/me/style', async (c) => {
    const ctx = await requireMiniAppTenant(c);
    if (!ctx) return c.json({ error: 'unauthorized' }, 401);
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
    if (!ctx) return c.json({ error: 'unauthorized' }, 401);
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
    if (!ctx) return c.json({ error: 'unauthorized' }, 401);
    const payload = await ctx.deps.repo.exportTenantData(ctx.tenant.tenantId);
    return c.json(payload);
  });

  app.delete('/api/me/account', async (c) => {
    const ctx = await requireMiniAppTenant(c);
    if (!ctx) return c.json({ error: 'unauthorized' }, 401);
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
