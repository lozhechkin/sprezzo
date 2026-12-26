import { describe, expect, it } from 'vitest';
import {
  MockModelProvider,
  ProductAIGateway,
  UserQuotaExceededError,
  type ModelInvocationRequest,
  type ModelInvocationResult,
  type ModelProvider,
} from '@sprezzo/ai-gateway';
import { getLegalBundle, LEGAL_VERSION, sha256Hex, TenantScopedRepo } from '@sprezzo/domain';
import { buildCritiqueUserContext, formatCritiqueForTelegram, validateCritiqueVerdict } from '@sprezzo/prompts';
import { createApp } from '../apps/api/src/miniapp-api.js';
import { handleTelegramUpdate, type TelegramClient } from '../apps/api/src/telegram-bot.js';
import type { WorkerEnv } from '../apps/api/src/env.js';
import { createInMemoryR2, createSqliteD1 } from './helpers/sqlite-d1.js';

async function buildSignedInitData(
  botToken: string,
  userId: number,
  languageCode = 'en',
  authDate = Math.floor(Date.now() / 1000)
): Promise<string> {
  const userJson = JSON.stringify({ id: userId, first_name: 'Tester', language_code: languageCode });
  const entries: Array<[string, string]> = [
    ['auth_date', String(authDate)],
    ['query_id', 'AAHdF6IQAAAAAN0XohDhrOrc'],
    ['user', userJson],
  ];
  entries.sort((a, b) => a[0].localeCompare(b[0]));
  const dataCheckString = entries.map(([k, v]) => `${k}=${v}`).join('\n');

  const enc = new TextEncoder();
  const webAppKey = await crypto.subtle.importKey('raw', enc.encode('WebAppData'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const secretBytes = new Uint8Array(await crypto.subtle.sign('HMAC', webAppKey, enc.encode(botToken)));
  const finalKey = await crypto.subtle.importKey('raw', secretBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const hashBytes = new Uint8Array(await crypto.subtle.sign('HMAC', finalKey, enc.encode(dataCheckString)));
  const hashHex = Array.from(hashBytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  const params = new URLSearchParams(entries);
  params.set('hash', hashHex);
  return params.toString();
}

function makeEnv(
  db: ReturnType<typeof createSqliteD1>,
  media: ReturnType<typeof createInMemoryR2>,
  extra?: Partial<WorkerEnv>
): WorkerEnv {
  return {
    DB: db,
    MEDIA: media,
    TELEGRAM_BOT_TOKEN: '123456:SYNTHETIC_BOT_TOKEN',
    TELEGRAM_WEBHOOK_SECRET: 'hook-secret',
    MEDIA_SIGNING_SECRET: 'media-secret',
    ADMIN_SECRET: 'admin-secret',
    ADMIN_TELEGRAM_USER_IDS: '9999',
    TELEGRAM_BOT_USERNAME: 'sprezzo_test_bot',
    MINIAPP_URL: 'https://example.workers.dev',
    USE_MOCK_AI: 'true',
    ...extra,
  };
}

describe('RU/EN/DE i18n, Referral Invite Graph, Legal Consent Gate, Admin Bans & Hard Anti-Abuse Limits', () => {
  it('auto-detects RU/EN/DE from language_code, persists manual /lang switch, and localizes bot + prompts + Mini App', async () => {
    const db = createSqliteD1();
    const media = createInMemoryR2();
    const repo = new TenantScopedRepo(db);
    const gateway = new ProductAIGateway(new MockModelProvider(), repo);
    const env = makeEnv(db, media);
    const sent: Array<{ chatId: number; text: string }> = [];

    const tg: TelegramClient = {
      async sendMessage(chatId, text) {
        sent.push({ chatId, text });
      },
      async answerCallbackQuery() {},
      async downloadPhotoBytes() {
        return new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02, 0x01, 0x02, 0xff, 0xd9]);
      },
    };

    // 1) Auto-detect German from language_code: "de-AT"
    await handleTelegramUpdate({
      update: {
        update_id: 1,
        message: { message_id: 1, from: { id: 101, language_code: 'de-AT' }, chat: { id: 101 }, text: '/start' },
      },
      env,
      repo,
      gateway,
      media,
      tg,
    });
    expect(sent[0]!.text).toContain('Hallo! Ich bin Sprezzo');

    // 2) Manual switch to English persists even if future Telegram update has language_code: 'de'
    const langRes = await handleTelegramUpdate({
      update: {
        update_id: 2,
        message: { message_id: 2, from: { id: 101, language_code: 'de' }, chat: { id: 101 }, text: '/lang en' },
      },
      env,
      repo,
      gateway,
      media,
      tg,
    });
    expect(langRes.action).toBe('locale_updated');
    expect(sent[1]!.text).toContain('Language switched to English');

    await handleTelegramUpdate({
      update: {
        update_id: 3,
        message: { message_id: 3, from: { id: 101, language_code: 'de' }, chat: { id: 101 }, text: '/help' },
      },
      env,
      repo,
      gateway,
      media,
      tg,
    });
    expect(sent[2]!.text).toContain('Command Reference');

    // 3) Prompts support RU, EN, and DE directives & Telegram verdict labels
    const ctxDe = buildCritiqueUserContext({ occasion: 'Büro', wardrobe: [], recentLooks: [], locale: 'de' });
    expect(ctxDe).toContain('REQUIRED OUTPUT LANGUAGE: GERMAN ONLY');

    const verdict = validateCritiqueVerdict({
      status: 'complete',
      score: 8,
      confidence: 'high',
      comparison: 'Erster Referenz-Look.',
      whatWorks: 'Saubere Proportionen.',
      mainConstraint: { kind: 'taste', text: 'Ruhige Farbwahl.' },
      actionableProbe: 'Strukturstrick testen.',
      anchorLookIds: [],
    });
    expect(formatCritiqueForTelegram(verdict, { newlyAdded: ['JCKT-001: Blazer'] }, 'de')).toContain('Bewertung: 8/10');
    expect(formatCritiqueForTelegram(verdict, { newlyAdded: ['JCKT-001: Blazer'] }, 'en')).toContain('Score: 8/10');

    // 4) Mini App profile + locale endpoint persistence
    const app = createApp(() => ({ repo, gateway, telegramClient: tg }));
    const initData = await buildSignedInitData(env.TELEGRAM_BOT_TOKEN, 101, 'de');
    const profRes = await app.request('http://localhost/api/me/profile', { headers: { 'X-Telegram-Init-Data': initData } }, env);
    expect(profRes.status).toBe(200);
    const prof = (await profRes.json()) as { locale: string; localeExplicit: boolean };
    expect(prof.locale).toBe('en');
    expect(prof.localeExplicit).toBe(true);

    const setDeRes = await app.request(
      'http://localhost/api/me/locale',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Telegram-Init-Data': initData },
        body: JSON.stringify({ locale: 'de' }),
      },
      env
    );
    expect(setDeRes.status).toBe(200);
    expect(((await setDeRes.json()) as { locale: string }).locale).toBe('de');
  });

  it('enforces Legal Consent Gate before first AI analysis and serves RU/EN/DE legal docs via bot & API', async () => {
    const db = createSqliteD1();
    const media = createInMemoryR2();
    const repo = new TenantScopedRepo(db);
    const gateway = new ProductAIGateway(new MockModelProvider(), repo);
    const env = makeEnv(db, media);
    let downloadCalled = 0;
    const sent: string[] = [];

    const tg: TelegramClient = {
      async sendMessage(_chatId, text) {
        sent.push(text);
      },
      async answerCallbackQuery() {},
      async downloadPhotoBytes() {
        downloadCalled += 1;
        return new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02, 0x07, 0x08, 0xff, 0xd9]);
      },
    };

    // 1) All 3 locales have complete EULA, Terms, Privacy, Disclaimer
    for (const loc of ['ru', 'en', 'de'] as const) {
      const bundle = getLegalBundle(loc);
      expect(bundle.version).toBe(LEGAL_VERSION);
      expect(bundle.documents.eula.body.length).toBeGreaterThan(80);
      expect(bundle.documents.terms.body.length).toBeGreaterThan(80);
      expect(bundle.documents.privacy.body.length).toBeGreaterThan(80);
      expect(bundle.documents.disclaimer.body.length).toBeGreaterThan(80);
    }

    // 2) Public GET /api/legal?lang=de works without auth
    const app = createApp(() => ({ repo, gateway, telegramClient: tg }));
    const legalRes = await app.request('http://localhost/api/legal?lang=de', {}, env);
    expect(legalRes.status).toBe(200);
    const legalJson = (await legalRes.json()) as { locale: string; documents: { privacy: { title: string } } };
    expect(legalJson.locale).toBe('de');
    expect(legalJson.documents.privacy.title).toContain('Datenschutz');

    // 3) Photo sent BEFORE consent fails closed: 0 photo downloads, 0 R2 writes, $0 spend
    const blocked = await handleTelegramUpdate({
      update: {
        update_id: 1,
        message: {
          message_id: 1,
          from: { id: 202, language_code: 'en' },
          chat: { id: 202 },
          photo: [{ file_id: 'f1', width: 800, height: 1200, file_size: 1000 }],
        },
      },
      env,
      repo,
      gateway,
      media,
      tg,
    });
    expect(blocked.action).toBe('consent_required');
    expect(downloadCalled).toBe(0);
    expect(media.store.size).toBe(0);
    expect(sent[0]).toContain('EULA');

    // 4) Accept consent via /accept -> pending blocked photo is immediately analyzed!
    const acc = await handleTelegramUpdate({
      update: {
        update_id: 2,
        message: { message_id: 2, from: { id: 202, language_code: 'en' }, chat: { id: 202 }, text: '/accept' },
      },
      env,
      repo,
      gateway,
      media,
      tg,
    });
    expect(acc.action).toBe('legal_consent_accepted_and_analyzed');
    expect(downloadCalled).toBe(1);
    expect(media.store.size).toBe(1);

    // Resending the same photo hits SHA-256 dedup at $0 cost
    const dupPhoto = await handleTelegramUpdate({
      update: {
        update_id: 3,
        message: {
          message_id: 3,
          from: { id: 202, language_code: 'en' },
          chat: { id: 202 },
          photo: [{ file_id: 'f1', width: 800, height: 1200, file_size: 1000 }],
        },
      },
      env,
      repo,
      gateway,
      media,
      tg,
    });
    expect(dupPhoto.action).toBe('photo_dedup_hit');
    expect(media.store.size).toBe(1);
  });

  it('manages referral invite codes, builds parent->child graph, enforces invite-only gate, and isolates user privacy in admin endpoints', async () => {
    const db = createSqliteD1();
    const media = createInMemoryR2();
    const repo = new TenantScopedRepo(db);
    const gateway = new ProductAIGateway(new MockModelProvider(), repo);
    const env = makeEnv(db, media, { INVITE_ONLY_MODE: 'true' });
    const sent: string[] = [];

    const tg: TelegramClient = {
      async sendMessage(_chatId, text) {
        sent.push(text);
      },
      async answerCallbackQuery() {},
      async downloadPhotoBytes() {
        return new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02, 0x44, 0x55, 0xff, 0xd9]);
      },
    };
    const app = createApp(() => ({ repo, gateway, telegramClient: tg }));

    // 1) Uninvited Alice cannot analyze photos when INVITE_ONLY_MODE=true
    const uninvited = await handleTelegramUpdate({
      update: {
        update_id: 1,
        message: {
          message_id: 1,
          from: { id: 301, language_code: 'en' },
          chat: { id: 301 },
          photo: [{ file_id: 'f1', width: 800, height: 1200, file_size: 1000 }],
        },
      },
      env,
      repo,
      gateway,
      media,
      tg,
    });
    expect(uninvited.action).toBe('invite_required');

    // 2) Admin creates root seed invite
    const seedRes = await app.request(
      'http://localhost/api/admin/invites',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-secret' },
        body: JSON.stringify({ maxUses: 2, customCode: 'SPZ-SEED01', note: 'cohort-1' }),
      },
      env
    );
    expect(seedRes.status).toBe(201);

    // 3) Alice redeems root invite via /start SPZ-SEED01, accepts legal, and analyzes a photo with private caption
    await handleTelegramUpdate({
      update: {
        update_id: 2,
        message: { message_id: 2, from: { id: 301, language_code: 'en' }, chat: { id: 301 }, text: '/start SPZ-SEED01' },
      },
      env,
      repo,
      gateway,
      media,
      tg,
    });
    await handleTelegramUpdate({
      update: { update_id: 3, message: { message_id: 3, from: { id: 301 }, chat: { id: 301 }, text: '/accept' } },
      env,
      repo,
      gateway,
      media,
      tg,
    });
    const alicePhoto = await handleTelegramUpdate({
      update: {
        update_id: 4,
        message: {
          message_id: 4,
          from: { id: 301 },
          chat: { id: 301 },
          caption: 'SECRET_PRIVATE_DINNER_CAPTION_XYZ',
          photo: [{ file_id: 'f_alice', width: 800, height: 1200, file_size: 1000 }],
        },
      },
      env,
      repo,
      gateway,
      media,
      tg,
    });
    expect(alicePhoto.action).toBe('look_analyzed');

    // 4) Alice creates a referral invite for Bob via /invite new
    const invCreate = await handleTelegramUpdate({
      update: { update_id: 5, message: { message_id: 5, from: { id: 301 }, chat: { id: 301 }, text: '/invite new' } },
      env,
      repo,
      gateway,
      media,
      tg,
    });
    expect(invCreate.action).toBe('invite_created');
    const codeMatch = sent[sent.length - 1]!.match(/SPZ-[A-Z0-9]{8}/);
    expect(codeMatch).not.toBeNull();
    const aliceCode = codeMatch![0]!;

    // Self-referral rejected
    const selfRef = await handleTelegramUpdate({
      update: { update_id: 6, message: { message_id: 6, from: { id: 301 }, chat: { id: 301 }, text: `/redeem ${aliceCode}` } },
      env,
      repo,
      gateway,
      media,
      tg,
    });
    expect(selfRef.action).toBe('invite_redeem_failed');

    // 5) Bob redeems Alice's invite code
    const bobJoin = await handleTelegramUpdate({
      update: {
        update_id: 7,
        message: { message_id: 7, from: { id: 302, language_code: 'ru' }, chat: { id: 302 }, text: `/redeem ${aliceCode}` },
      },
      env,
      repo,
      gateway,
      media,
      tg,
    });
    expect(bobJoin.action).toBe('invite_redeemed');

    // Exhausted 1-use code rejected for Carol
    const carolJoin = await handleTelegramUpdate({
      update: {
        update_id: 8,
        message: { message_id: 8, from: { id: 303 }, chat: { id: 303 }, text: `/redeem ${aliceCode}` },
      },
      env,
      repo,
      gateway,
      media,
      tg,
    });
    expect(carolJoin.action).toBe('invite_redeem_failed');

    // 6) Admin endpoints expose referral graph & usage aggregates with STRICT PRIVACY ISOLATION
    const [refRes, usageRes, pulseRes] = await Promise.all([
      app.request('http://localhost/api/admin/referrals', { headers: { Authorization: 'Bearer admin-secret' } }, env),
      app.request('http://localhost/api/admin/usage', { headers: { Authorization: 'Bearer admin-secret' } }, env),
      app.request('http://localhost/api/admin/pulse', { headers: { Authorization: 'Bearer admin-secret' } }, env),
    ]);
    expect(refRes.status).toBe(200);
    expect(usageRes.status).toBe(200);
    expect(pulseRes.status).toBe(200);

    const refJson = (await refRes.json()) as {
      totalRedemptions: number;
      rootSeedRedemptions: number;
      uniqueReferrers: number;
      recentEdges: Array<{ parentHashPrefix: string; childHashPrefix: string; inviteCode: string }>;
    };
    expect(refJson.totalRedemptions).toBe(2);
    expect(refJson.rootSeedRedemptions).toBe(1);
    expect(refJson.uniqueReferrers).toBe(1);
    expect(refJson.recentEdges.some((e) => e.inviteCode === aliceCode)).toBe(true);

    const usageJson = (await usageRes.json()) as {
      totals: { totalTenants: number; tokensMonth: number; spendMonthUsd: number };
      users: Array<{ looksCount: number; invitedCount: number; tokensMonth: number }>;
    };
    expect(usageJson.totals.totalTenants).toBe(3);
    expect(usageJson.totals.tokensMonth).toBeGreaterThan(0);
    expect(usageJson.totals.spendMonthUsd).toBeGreaterThan(0);
    expect(usageJson.users.some((u) => u.looksCount === 1 && u.invitedCount === 1)).toBe(true);

    // Privacy Firewall Assertion: ZERO photo R2 keys, ZERO garment titles, ZERO private captions, ZERO raw Telegram IDs
    const serializedAllAdmin = JSON.stringify({ refJson, usageJson, pulse: await pulseRes.json() });
    expect(serializedAllAdmin).not.toContain('SECRET_PRIVATE_DINNER_CAPTION_XYZ');
    expect(serializedAllAdmin).not.toContain('tenants/');
    expect(serializedAllAdmin).not.toContain('.jpg');
    expect(serializedAllAdmin).not.toContain('блейзер');
    expect(serializedAllAdmin).not.toContain('JCKT-001');
  });

  it('enforces admin ban/unban across Bot + Mini App API (surviving /delete_me) and fails closed on hard per-user token/spend limits BEFORE calling LLM', async () => {
    const db = createSqliteD1();
    const media = createInMemoryR2();
    const repo = new TenantScopedRepo(db);
    let providerInvokeCount = 0;

    const spyProvider: ModelProvider = {
      name: 'mock',
      async invoke(req: ModelInvocationRequest): Promise<ModelInvocationResult> {
        providerInvokeCount += 1;
        return new MockModelProvider().invoke(req);
      },
    };

    // Tight per-user hard cap: max 2 LLM requests/day (~1 full photo analysis = 2 calls), max 10000 tokens/day, max $0.05/day
    const gateway = new ProductAIGateway(
      spyProvider,
      repo,
      undefined,
      { workingMonthlyApiCapUsd: 300, maxSessionRealCostUsd: 0.05 },
      {
        dailyRequestLimit: 2,
        monthlyRequestLimit: 20,
        dailyTokenLimit: 10_000,
        monthlyTokenLimit: 100_000,
        dailySpendCapUsd: 0.05,
        monthlySpendCapUsd: 1.0,
      }
    );

    const env = makeEnv(db, media);
    const sent: string[] = [];
    const tg: TelegramClient = {
      async sendMessage(_chatId, text) {
        sent.push(text);
      },
      async answerCallbackQuery() {},
      async downloadPhotoBytes(fileId) {
        const marker = fileId.charCodeAt(fileId.length - 1);
        return new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02, marker, 0x99, 0xff, 0xd9]);
      },
    };
    const app = createApp(() => ({ repo, gateway, telegramClient: tg }));

    // User 401 accepts legal consent & runs 1 photo analysis (consumes 2 LLM requests)
    await handleTelegramUpdate({
      update: { update_id: 1, message: { message_id: 1, from: { id: 401, language_code: 'en' }, chat: { id: 401 }, text: '/accept' } },
      env,
      repo,
      gateway,
      media,
      tg,
      nowIso: '2026-12-20T09:00:00Z',
    });

    const first = await handleTelegramUpdate({
      update: {
        update_id: 2,
        message: {
          message_id: 2,
          from: { id: 401, language_code: 'en' },
          chat: { id: 401 },
          photo: [{ file_id: 'f_1', width: 800, height: 1200, file_size: 1000 }],
        },
      },
      env,
      repo,
      gateway,
      media,
      tg,
      nowIso: '2026-12-20T09:01:00Z',
    });
    expect(first.action).toBe('look_analyzed');
    expect(providerInvokeCount).toBe(2);

    // 2nd unique photo on same day MUST fail closed BEFORE calling provider.invoke!
    const second = await handleTelegramUpdate({
      update: {
        update_id: 3,
        message: {
          message_id: 3,
          from: { id: 401, language_code: 'en' },
          chat: { id: 401 },
          photo: [{ file_id: 'f_2', width: 800, height: 1200, file_size: 1000 }],
        },
      },
      env,
      repo,
      gateway,
      media,
      tg,
      nowIso: '2026-12-20T09:02:00Z',
    });
    expect(second.action).toBe('user_quota_exceeded');
    expect(providerInvokeCount).toBe(2); // ZERO extra LLM calls!

    // Direct gateway call also throws UserQuotaExceededError on token/spend cap
    const user402Hash = await sha256Hex('tg:402');
    await repo.getOrCreateTenantByHash(user402Hash, '2026-12-20T09:00:00Z');
    await repo.recordUsage({
      eventId: 'use_big_tokens',
      tenantHash: user402Hash,
      sessionId: 's_tok',
      operation: 'critique_2_0',
      tier: 'tier2',
      provider: 'openai',
      model: 'gpt-4.1',
      promptTokens: 8000,
      cachedTokens: 0,
      completionTokens: 2500, // 10500 >= 10000 dailyTokenLimit
      realCashCostUsd: 0.01,
      latencyMs: 50,
      createdAt: '2026-12-20T09:05:00Z',
    });
    await expect(
      gateway.analyzeMorningSelfie({
        tenantHash: user402Hash,
        sessionId: 's_tok_2',
        imageBase64Jpeg: 'AAAA',
        occasion: 'office',
        wardrobe: [],
        recentLooks: [],
        overlay: null,
        nowIso: '2026-12-20T09:06:00Z',
      })
    ).rejects.toBeInstanceOf(UserQuotaExceededError);
    expect(providerInvokeCount).toBe(2);

    // Admin bans user 401 via REST API -> blocks BOTH Bot and Mini App API
    const banRes = await app.request(
      'http://localhost/api/admin/bans',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-secret' },
        body: JSON.stringify({ telegramUserId: 401, reason: 'abuse_test' }),
      },
      env
    );
    expect(banRes.status).toBe(201);

    const botBlocked = await handleTelegramUpdate({
      update: {
        update_id: 4,
        message: { message_id: 4, from: { id: 401, language_code: 'en' }, chat: { id: 401 }, text: '/start' },
      },
      env,
      repo,
      gateway,
      media,
      tg,
    });
    expect(botBlocked.action).toBe('user_banned');

    const initData401 = await buildSignedInitData(env.TELEGRAM_BOT_TOKEN, 401, 'en');
    const miniAppBlocked = await app.request(
      'http://localhost/api/me/looks',
      { headers: { 'X-Telegram-Init-Data': initData401 } },
      env
    );
    expect(miniAppBlocked.status).toBe(403);
    expect(((await miniAppBlocked.json()) as { error: string }).error).toBe('user_banned');

    // Ban survives tenant deletion!
    const { tenant: t401 } = await repo.getOrCreateTenantByHash(await sha256Hex('tg:401'));
    await repo.hardDeleteTenant(t401.tenantId);
    expect((await repo.isUserBanned(await sha256Hex('tg:401'))).banned).toBe(true);

    // Admin unbans user 401 -> Mini App API works again!
    const unbanRes = await app.request(
      'http://localhost/api/admin/bans/401',
      { method: 'DELETE', headers: { Authorization: 'Bearer admin-secret' } },
      env
    );
    expect(unbanRes.status).toBe(200);

    const miniAppOk = await app.request(
      'http://localhost/api/me/looks',
      { headers: { 'X-Telegram-Init-Data': initData401 } },
      env
    );
    expect(miniAppOk.status).toBe(200);
  });

  it('closes INVITE_ONLY_MODE authorization bypass on /invite new, invite:create, POST /api/me/invites & POST /api/me/style and validates admin params', async () => {
    const db = createSqliteD1();
    const media = createInMemoryR2();
    const repo = new TenantScopedRepo(db);
    const gateway = new ProductAIGateway(new MockModelProvider(), repo);
    const env = makeEnv(db, media, { INVITE_ONLY_MODE: 'true' });

    const tg: TelegramClient = {
      async sendMessage() {},
      async answerCallbackQuery() {},
      async downloadPhotoBytes() {
        return new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
      },
    };
    const app = createApp(() => ({ repo, gateway, telegramClient: tg }));

    // Uninvited user 501 cannot create invites via /invite new or inline callback
    const botInviteNew = await handleTelegramUpdate({
      update: { update_id: 1, message: { message_id: 1, from: { id: 501, language_code: 'en' }, chat: { id: 501 }, text: '/invite new' } },
      env,
      repo,
      gateway,
      media,
      tg,
    });
    expect(botInviteNew.action).toBe('invite_required');

    const cbInviteCreate = await handleTelegramUpdate({
      update: { update_id: 2, callback_query: { id: 'cb_inv_501', from: { id: 501, language_code: 'en' }, data: 'invite:create' } },
      env,
      repo,
      gateway,
      media,
      tg,
    });
    expect(cbInviteCreate.action).toBe('invite_required');

    // Uninvited user 501 receives 403 invite_required on Mini App POST /api/me/invites AND POST /api/me/style
    const initData501 = await buildSignedInitData(env.TELEGRAM_BOT_TOKEN, 501, 'en');
    const apiInviteRes = await app.request(
      'http://localhost/api/me/invites',
      { method: 'POST', headers: { 'X-Telegram-Init-Data': initData501 } },
      env
    );
    expect(apiInviteRes.status).toBe(403);
    expect(((await apiInviteRes.json()) as { error: string }).error).toBe('invite_required');

    const apiStyleRes = await app.request(
      'http://localhost/api/me/style',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Telegram-Init-Data': initData501 },
        body: JSON.stringify({ instruction: 'softer tone' }),
      },
      env
    );
    expect(apiStyleRes.status).toBe(403);
    expect(((await apiStyleRes.json()) as { error: string }).error).toBe('invite_required');

    // Telegram admin (9999 in ADMIN_TELEGRAM_USER_IDS) is NOT blocked by INVITE_ONLY_MODE
    const initDataAdmin = await buildSignedInitData(env.TELEGRAM_BOT_TOKEN, 9999, 'en');
    const adminInviteRes = await app.request(
      'http://localhost/api/me/invites',
      { method: 'POST', headers: { 'X-Telegram-Init-Data': initDataAdmin } },
      env
    );
    expect(adminInviteRes.status).toBe(201);

    // Non-numeric limit query params on /api/admin/referrals and /api/admin/usage fall back safely (never LIMIT NULL)
    const refBadLimit = await app.request(
      'http://localhost/api/admin/referrals?limit=notanumber',
      { headers: { Authorization: 'Bearer admin-secret' } },
      env
    );
    expect(refBadLimit.status).toBe(200);

    const usageBadLimit = await app.request(
      'http://localhost/api/admin/usage?limit=NaN',
      { headers: { Authorization: 'Bearer admin-secret' } },
      env
    );
    expect(usageBadLimit.status).toBe(200);

    // PATCH /api/admin/users/:id/limits rejects negative, non-finite, or non-integer values and accepts positive numbers or null
    const badLimRes = await app.request(
      'http://localhost/api/admin/users/501/limits',
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-secret' },
        body: JSON.stringify({ dailyRequestLimit: -5 }),
      },
      env
    );
    expect(badLimRes.status).toBe(400);

    const badLimFloat = await app.request(
      'http://localhost/api/admin/users/501/limits',
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-secret' },
        body: JSON.stringify({ dailyTokenLimit: 12.5 }),
      },
      env
    );
    expect(badLimFloat.status).toBe(400);

    const okLimRes = await app.request(
      'http://localhost/api/admin/users/501/limits',
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer admin-secret' },
        body: JSON.stringify({ dailyRequestLimit: 15, dailySpendLimitUsd: 0.75, monthlyTokenLimit: null }),
      },
      env
    );
    expect(okLimRes.status).toBe(200);
    const okLimJson = (await okLimRes.json()) as { limits: { dailyRequestLimit: number; dailySpendLimitUsd: number; monthlyTokenLimit: number | null } };
    expect(okLimJson.limits.dailyRequestLimit).toBe(15);
    expect(okLimJson.limits.dailySpendLimitUsd).toBe(0.75);
    expect(okLimJson.limits.monthlyTokenLimit).toBeNull();
  });

  it('allows ADMIN_TELEGRAM_USER_IDS to mint multi-use invites via /admin_invite inside Telegram (and blocks non-admins)', async () => {
    const db = createSqliteD1();
    const media = createInMemoryR2();
    const repo = new TenantScopedRepo(db);
    const gateway = new ProductAIGateway(new MockModelProvider(), repo);
    const env = makeEnv(db, media, {
      INVITE_ONLY_MODE: 'true',
      ADMIN_TELEGRAM_USER_IDS: '9001',
      TELEGRAM_BOT_USERNAME: 'SprezzoBot',
    });
    const sent: string[] = [];
    const tg: TelegramClient = {
      async sendMessage(_chatId, text) {
        sent.push(text);
      },
      async answerCallbackQuery() {},
      async downloadPhotoBytes() {
        return new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
      },
    };

    // Non-admin attempting /admin_invite must NOT mint an invite
    const nonAdmin = await handleTelegramUpdate({
      update: { update_id: 1, message: { message_id: 1, from: { id: 9002 }, chat: { id: 9002 }, text: '/admin_invite 20 HACK' } },
      env,
      repo,
      gateway,
      media,
      tg,
    });
    expect(nonAdmin.action).not.toBe('admin_invite_created');

    // Admin mints 15-use custom code FRIENDS-1 and gets clickable deep-link
    const adminRes = await handleTelegramUpdate({
      update: { update_id: 2, message: { message_id: 2, from: { id: 9001 }, chat: { id: 9001 }, text: '/admin_invite 15 FRIENDS-1' } },
      env,
      repo,
      gateway,
      media,
      tg,
    });
    expect(adminRes.action).toBe('admin_invite_created');
    expect(sent[sent.length - 1]).toContain('FRIENDS-1');
    expect(sent[sent.length - 1]).toContain('0/15');
    expect(sent[sent.length - 1]).toContain('https://t.me/SprezzoBot?start=FRIENDS-1');

    // Duplicate custom code returns friendly error instead of throwing
    const dupRes = await handleTelegramUpdate({
      update: { update_id: 3, message: { message_id: 3, from: { id: 9001 }, chat: { id: 9001 }, text: '/admin_invite 5 FRIENDS-1' } },
      env,
      repo,
      gateway,
      media,
      tg,
    });
    expect(dupRes.action).toBe('admin_invite_error');

    // Friend redeems the admin-minted invite via /start FRIENDS-1
    const friendStart = await handleTelegramUpdate({
      update: { update_id: 4, message: { message_id: 4, from: { id: 9003, language_code: 'ru' }, chat: { id: 9003 }, text: '/start FRIENDS-1' } },
      env,
      repo,
      gateway,
      media,
      tg,
    });
    expect(friendStart.action).toBe('start');
    const friendTenant = await repo.getOrCreateTenantByHash(await sha256Hex('tg:9003'));
    expect(friendTenant.tenant.inviteCodeUsed).toBe('FRIENDS-1');
  });
});
