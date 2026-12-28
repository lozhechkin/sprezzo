import { describe, expect, it } from 'vitest';
import { sha256Hex, TenantScopedRepo } from '@sprezzo/domain';
import { MockModelProvider, ProductAIGateway } from '@sprezzo/ai-gateway';
import { createApp } from '../apps/api/src/miniapp-api.js';
import { handleTelegramUpdate, type TelegramClient } from '../apps/api/src/telegram-bot.js';
import {
  resetAppleJwksCacheForTests,
  signMobileSessionToken,
  verifyAppleIdentityToken,
  verifyMobileSessionToken,
} from '../apps/api/src/mobile-auth.js';
import type { WorkerEnv } from '../apps/api/src/env.js';
import { createInMemoryR2, createSqliteD1 } from './helpers/sqlite-d1.js';

function makeEnv(
  db: ReturnType<typeof createSqliteD1>,
  media: ReturnType<typeof createInMemoryR2>,
  overrides: Partial<WorkerEnv> = {}
): WorkerEnv {
  return {
    DB: db,
    MEDIA: media,
    TELEGRAM_BOT_TOKEN: 'test-token',
    TELEGRAM_WEBHOOK_SECRET: 'test-secret',
    OPENAI_API_KEY: 'test-key',
    MEDIA_SIGNING_SECRET: 'media-secret',
    MOBILE_SESSION_SECRET: 'mobile-session-secret',
    APPLE_BUNDLE_ID: 'app.sprezzo.ios',
    ADMIN_SECRET: 'admin-secret',
    WORKING_MONTHLY_API_CAP_USD: '300',
    MINIAPP_URL: 'https://example.workers.dev',
    ...overrides,
  };
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

function base64UrlEncodeBytes(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function makeJpegWithExif(bodyBytes: number[]): Uint8Array {
  const exifPayload = new TextEncoder().encode('Exif\0\0GPS_TEST_LAT_48_2082');
  const segLen = exifPayload.length + 2;
  const app1 = new Uint8Array([0xff, 0xe1, (segLen >> 8) & 0xff, segLen & 0xff, ...exifPayload]);
  return new Uint8Array([0xff, 0xd8, ...app1, 0xff, 0xda, 0x00, 0x02, ...bodyBytes, 0xff, 0xd9]);
}

async function createSignedTestAppleJwt(params: {
  sub: string;
  aud?: string;
  expOffsetSec?: number;
  kid?: string;
}) {
  const keyPair = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify']
  );
  const publicJwk = (await crypto.subtle.exportKey('jwk', keyPair.publicKey)) as Record<string, unknown>;
  const kid = params.kid ?? 'apple-key-1';
  const jwks = {
    keys: [
      {
        ...publicJwk,
        kid,
        use: 'sig',
        alg: 'RS256',
      },
    ],
  };

  const now = Math.floor(Date.now() / 1000);
  const headerB64 = base64UrlEncodeBytes(new TextEncoder().encode(JSON.stringify({ alg: 'RS256', kid })));
  const payloadB64 = base64UrlEncodeBytes(
    new TextEncoder().encode(
      JSON.stringify({
        iss: 'https://appleid.apple.com',
        sub: params.sub,
        aud: params.aud ?? 'app.sprezzo.ios',
        iat: now,
        exp: now + (params.expOffsetSec ?? 600),
      })
    )
  );
  const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const sigBuf = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keyPair.privateKey, signingInput);
  const sigB64 = base64UrlEncodeBytes(new Uint8Array(sigBuf));

  const mockFetch: typeof fetch = async () =>
    new Response(JSON.stringify(jwks), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });

  return { token: `${headerB64}.${payloadB64}.${sigB64}`, mockFetch };
}

describe('iOS MVP Phase 2: Independent Auth + Direct Analyze + Q&A REST API', () => {
  it('signs and verifies stateless spz1 mobile session tokens and rejects tampered or expired tokens', async () => {
    const hash = await sha256Hex('apple:user-sub-001');
    const signed = await signMobileSessionToken({
      tenantHash: hash,
      secret: 'secret-1',
      ttlSeconds: 3600,
      nowUnixSec: 1_700_000_000,
    });
    expect(signed.token.startsWith('spz1.')).toBe(true);

    const valid = await verifyMobileSessionToken(signed.token, 'secret-1', 1_700_000_100);
    expect(valid).not.toBeNull();
    expect(valid!.tenantHash).toBe(hash);
    expect(valid!.provider).toBe('apple');

    expect(await verifyMobileSessionToken(signed.token, 'wrong-secret', 1_700_000_100)).toBeNull();
    expect(await verifyMobileSessionToken(signed.token, 'secret-1', 1_700_005_000)).toBeNull();
    expect(await verifyMobileSessionToken(`${signed.token}0`, 'secret-1', 1_700_000_100)).toBeNull();
  });

  it('verifies real RS256 Apple identity tokens against JWKS and enforces audience and expiry', async () => {
    resetAppleJwksCacheForTests();
    const { token, mockFetch } = await createSignedTestAppleJwt({
      sub: '001234.abcdef987654.0001',
      aud: 'app.sprezzo.ios',
    });

    const verified = await verifyAppleIdentityToken(token, {
      expectedAudience: 'app.sprezzo.ios',
      fetchImpl: mockFetch,
    });
    expect(verified).toEqual({ sub: '001234.abcdef987654.0001' });

    const wrongAud = await verifyAppleIdentityToken(token, {
      expectedAudience: 'app.other.ios',
      fetchImpl: mockFetch,
    });
    expect(wrongAud).toBeNull();

    const expired = await createSignedTestAppleJwt({
      sub: '001234.expired.0002',
      expOffsetSec: -60,
      kid: 'apple-key-exp',
    });
    expect(
      await verifyAppleIdentityToken(expired.token, {
        expectedAudience: 'app.sprezzo.ios',
        fetchImpl: expired.mockFetch,
      })
    ).toBeNull();
  });

  it('runs the full non-Telegram iOS flow: Apple auth -> consent -> EXIF-stripped analyze -> dedup -> ask -> Step 6 Before->After', async () => {
    const db = createSqliteD1();
    const repo = new TenantScopedRepo(db);
    const gateway = new ProductAIGateway(new MockModelProvider(), repo);
    const media = createInMemoryR2();
    const env = makeEnv(db, media);

    const app = createApp(() => ({
      repo,
      gateway,
      appleVerifier: async (token) => {
        if (token === 'valid-apple-a') return { sub: 'apple-user-a' };
        if (token === 'valid-apple-b') return { sub: 'apple-user-b' };
        return null;
      },
    }));

    // Invalid Apple token -> 401
    const badAuth = await app.request(
      'http://localhost/api/auth/apple',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identityToken: 'bad-token' }),
      },
      env
    );
    expect(badAuth.status).toBe(401);

    // Valid Apple token for User A -> Bearer spz1.* token
    const authRes = await app.request(
      'http://localhost/api/auth/apple',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identityToken: 'valid-apple-a', locale: 'ru' }),
      },
      env
    );
    expect(authRes.status).toBe(200);
    const authBody = (await authRes.json()) as {
      token: string;
      locale: string;
      legalAccepted: boolean;
    };
    expect(authBody.token.startsWith('spz1.')).toBe(true);
    expect(authBody.locale).toBe('ru');
    expect(authBody.legalAccepted).toBe(false);

    const headersA = {
      Authorization: `Bearer ${authBody.token}`,
      'Content-Type': 'application/json',
    };

    // Analyze before legal consent -> 403 consent_required
    const jpegWithExif = makeJpegWithExif([0x11, 0x22, 0x33, 0x44]);
    const preConsent = await app.request(
      'http://localhost/api/me/looks/analyze',
      {
        method: 'POST',
        headers: headersA,
        body: JSON.stringify({
          imageBase64Jpeg: bytesToBase64(jpegWithExif),
          occasion: 'ужин в городе',
        }),
      },
      env
    );
    expect(preConsent.status).toBe(403);
    expect(((await preConsent.json()) as { error: string }).error).toBe('consent_required');

    // Accept legal consent via Bearer auth
    const consentRes = await app.request(
      'http://localhost/api/me/consent',
      { method: 'POST', headers: headersA, body: JSON.stringify({ accept: true }) },
      env
    );
    expect(consentRes.status).toBe(200);

    // Reject non-JPEG upload
    const nonJpegRes = await app.request(
      'http://localhost/api/me/looks/analyze',
      {
        method: 'POST',
        headers: headersA,
        body: JSON.stringify({ imageBase64Jpeg: btoa('hello-not-a-jpeg') }),
      },
      env
    );
    expect(nonJpegRes.status).toBe(400);
    expect(((await nonJpegRes.json()) as { error: string }).error).toBe('invalid_jpeg');

    // Step 1-5: Analyze outfit photo with EXIF -> 201, EXIF stripped in R2, signed photoUrl works
    const analyzeRes = await app.request(
      'http://localhost/api/me/looks/analyze',
      {
        method: 'POST',
        headers: headersA,
        body: JSON.stringify({
          imageBase64Jpeg: `data:image/jpeg;base64,${bytesToBase64(jpegWithExif)}`,
          occasion: 'деловой ужин',
          width: 1080,
          height: 1440,
        }),
      },
      env
    );
    expect(analyzeRes.status).toBe(201);
    const analyzed = (await analyzeRes.json()) as {
      look: { lookId: string; occasion: string; score: number | null; photoUrls: string[]; anchorLookIds: string[] };
      items: Array<{ itemId: string }>;
      dedupHit: boolean;
      beforeLookId: string | null;
    };
    expect(analyzed.dedupHit).toBe(false);
    expect(analyzed.beforeLookId).toBeNull();
    expect(analyzed.look.occasion).toBe('деловой ужин');
    expect(analyzed.look.photoUrls.length).toBe(1);

    // Fetch signed R2 media URL and confirm EXIF/GPS bytes are completely stripped
    const mediaRes = await app.request(`http://localhost${analyzed.look.photoUrls[0]}`, {}, env);
    expect(mediaRes.status).toBe(200);
    const storedBytes = new Uint8Array(await mediaRes.arrayBuffer());
    const storedText = new TextDecoder('latin1').decode(storedBytes);
    expect(storedText).not.toContain('GPS_TEST_LAT');
    expect(storedText).not.toContain('Exif');

    const usageAfterFirst = await db
      .prepare('SELECT COUNT(*) as cnt FROM llm_usage_ledger')
      .first<{ cnt: number }>();

    // Repeat identical JPEG -> SHA-256 dedup hit ($0, no new LLM calls)
    const dedupRes = await app.request(
      'http://localhost/api/me/looks/analyze',
      {
        method: 'POST',
        headers: headersA,
        body: JSON.stringify({ imageBase64Jpeg: bytesToBase64(jpegWithExif) }),
      },
      env
    );
    expect(dedupRes.status).toBe(200);
    const dedupBody = (await dedupRes.json()) as { dedupHit: boolean; look: { lookId: string } };
    expect(dedupBody.dedupHit).toBe(true);
    expect(dedupBody.look.lookId).toBe(analyzed.look.lookId);

    const usageAfterDedup = await db
      .prepare('SELECT COUNT(*) as cnt FROM llm_usage_ledger')
      .first<{ cnt: number }>();
    expect(usageAfterDedup?.cnt).toBe(usageAfterFirst?.cnt);

    // Follow-up contextual Q&A on this look -> records followup_qa in ledger
    const askRes = await app.request(
      `http://localhost/api/me/looks/${analyzed.look.lookId}/ask`,
      {
        method: 'POST',
        headers: headersA,
        body: JSON.stringify({ question: 'А замшевые лоферы подойдут сюда?' }),
      },
      env
    );
    expect(askRes.status).toBe(200);
    const askBody = (await askRes.json()) as { lookId: string; answer: string };
    expect(askBody.lookId).toBe(analyzed.look.lookId);
    expect(askBody.answer.length).toBeGreaterThan(10);

    const qaLedger = await db
      .prepare("SELECT COUNT(*) as cnt FROM llm_usage_ledger WHERE operation = 'followup_qa'")
      .first<{ cnt: number }>();
    expect(qaLedger?.cnt).toBe(1);

    // Step 6: Before -> After analysis with beforeLookId and empty occasion (inherits original occasion)
    const afterJpeg = makeJpegWithExif([0x55, 0x66, 0x77, 0x88]);
    const afterRes = await app.request(
      'http://localhost/api/me/looks/analyze',
      {
        method: 'POST',
        headers: headersA,
        body: JSON.stringify({
          imageBase64Jpeg: bytesToBase64(afterJpeg),
          beforeLookId: analyzed.look.lookId,
        }),
      },
      env
    );
    expect(afterRes.status).toBe(201);
    const afterBody = (await afterRes.json()) as {
      look: { lookId: string; occasion: string; anchorLookIds: string[] };
      beforeLookId: string | null;
    };
    expect(afterBody.beforeLookId).toBe(analyzed.look.lookId);
    expect(afterBody.look.occasion).toBe('деловой ужин');
    expect(afterBody.look.anchorLookIds[0]).toBe(analyzed.look.lookId);

    // Feedback on after-look -> reflected in /api/admin/pulse
    const fbRes = await app.request(
      `http://localhost/api/me/looks/${afterBody.look.lookId}/feedback`,
      {
        method: 'POST',
        headers: headersA,
        body: JSON.stringify({ kind: 'improved' }),
      },
      env
    );
    expect(fbRes.status).toBe(200);

    const pulseRes = await app.request(
      'http://localhost/api/admin/pulse',
      { headers: { Authorization: 'Bearer admin-secret' } },
      env
    );
    const pulse = (await pulseRes.json()) as {
      cohorts: { afterCheckCompletedCount: number; afterCheckImprovedCount: number };
    };
    expect(pulse.cohorts.afterCheckCompletedCount).toBe(1);
    expect(pulse.cohorts.afterCheckImprovedCount).toBe(1);

    // Strict cross-tenant isolation: User B cannot reference User A's lookId
    const authB = await app.request(
      'http://localhost/api/auth/apple',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identityToken: 'valid-apple-b', locale: 'en' }),
      },
      env
    );
    const tokenB = ((await authB.json()) as { token: string }).token;
    const headersB = { Authorization: `Bearer ${tokenB}`, 'Content-Type': 'application/json' };
    await app.request(
      'http://localhost/api/me/consent',
      { method: 'POST', headers: headersB, body: JSON.stringify({ accept: true }) },
      env
    );

    const crossAnalyze = await app.request(
      'http://localhost/api/me/looks/analyze',
      {
        method: 'POST',
        headers: headersB,
        body: JSON.stringify({
          imageBase64Jpeg: bytesToBase64(makeJpegWithExif([0xaa, 0xbb])),
          beforeLookId: analyzed.look.lookId,
        }),
      },
      env
    );
    expect(crossAnalyze.status).toBe(404);

    const crossAsk = await app.request(
      `http://localhost/api/me/looks/${analyzed.look.lookId}/ask`,
      {
        method: 'POST',
        headers: headersB,
        body: JSON.stringify({ question: 'Can I see tenant A?' }),
      },
      env
    );
    expect(crossAsk.status).toBe(404);

    const crossFb = await app.request(
      `http://localhost/api/me/looks/${analyzed.look.lookId}/feedback`,
      {
        method: 'POST',
        headers: headersB,
        body: JSON.stringify({ kind: 'useful' }),
      },
      env
    );
    expect(crossFb.status).toBe(404);
  });

  it('enforces admin bans and invite-only redemption for native iOS users', async () => {
    const db = createSqliteD1();
    const repo = new TenantScopedRepo(db);
    const gateway = new ProductAIGateway(new MockModelProvider(), repo);
    const media = createInMemoryR2();
    const env = makeEnv(db, media, { INVITE_ONLY_MODE: 'true' });

    const app = createApp(() => ({
      repo,
      gateway,
      appleVerifier: async (token) => {
        if (token === 'apple-invited') return { sub: 'sub-invited-user' };
        if (token === 'apple-banned') return { sub: 'sub-banned-user' };
        return null;
      },
    }));

    // Ban sub-banned-user before sign-in
    const bannedHash = await sha256Hex('apple:sub-banned-user');
    await repo.banUser({ tgUserIdHash: bannedHash, reason: 'abuse', bannedBy: 'test' });

    const bannedAuth = await app.request(
      'http://localhost/api/auth/apple',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identityToken: 'apple-banned' }),
      },
      env
    );
    expect(bannedAuth.status).toBe(403);

    // Seed an admin invite
    const inv = await repo.createAdminInvite({ customCode: 'SPZ-IOS-BETA', maxUses: 5 });

    const authRes = await app.request(
      'http://localhost/api/auth/apple',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identityToken: 'apple-invited', locale: 'en' }),
      },
      env
    );
    const authBody = (await authRes.json()) as { token: string; inviteRequired: boolean };
    expect(authBody.inviteRequired).toBe(true);

    const headers = { Authorization: `Bearer ${authBody.token}`, 'Content-Type': 'application/json' };
    await app.request(
      'http://localhost/api/me/consent',
      { method: 'POST', headers, body: JSON.stringify({ accept: true }) },
      env
    );

    // Blocked before redeeming invite
    const blocked = await app.request(
      'http://localhost/api/me/looks/analyze',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ imageBase64Jpeg: bytesToBase64(makeJpegWithExif([0x01, 0x02])) }),
      },
      env
    );
    expect(blocked.status).toBe(403);
    expect(((await blocked.json()) as { error: string }).error).toBe('invite_required');

    // Redeem invite and retry -> 201
    const redeemRes = await app.request(
      'http://localhost/api/me/invites/redeem',
      { method: 'POST', headers, body: JSON.stringify({ code: inv.code }) },
      env
    );
    expect(redeemRes.status).toBe(200);

    const allowed = await app.request(
      'http://localhost/api/me/looks/analyze',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ imageBase64Jpeg: bytesToBase64(makeJpegWithExif([0x01, 0x02])) }),
      },
      env
    );
    expect(allowed.status).toBe(201);
  });

  it('supports photo archive importMode with date-only capturedDate, telemetry, remainingHourlyQuota, and quota-bypass protection', async () => {
    const db = createSqliteD1();
    const repo = new TenantScopedRepo(db);
    const gateway = new ProductAIGateway(new MockModelProvider(), repo);
    const media = createInMemoryR2();
    const env = makeEnv(db, media, { HOURLY_PHOTO_LIMIT: '2' });

    const app = createApp(() => ({
      repo,
      gateway,
      appleVerifier: async (token) => (token === 'apple-archive' ? { sub: 'sub-archive-user' } : null),
    }));

    const authRes = await app.request(
      'http://localhost/api/auth/apple',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identityToken: 'apple-archive', locale: 'ru' }),
      },
      env
    );
    const { token } = (await authRes.json()) as { token: string };
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    await app.request(
      'http://localhost/api/me/consent',
      { method: 'POST', headers, body: JSON.stringify({ accept: true }) },
      env
    );

    // Invalid capturedDate formats / future dates rejected with 400
    const badDateRes = await app.request(
      'http://localhost/api/me/looks/analyze',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          imageBase64Jpeg: bytesToBase64(makeJpegWithExif([0x10, 0x20])),
          importMode: 'archive',
          capturedDate: '2099-01-01',
        }),
      },
      env
    );
    expect(badDateRes.status).toBe(400);
    expect(((await badDateRes.json()) as { error: string }).error).toBe('invalid_captured_date');

    const badFormatRes = await app.request(
      'http://localhost/api/me/looks/analyze',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          imageBase64Jpeg: bytesToBase64(makeJpegWithExif([0x10, 0x20])),
          importMode: 'archive',
          capturedDate: '2026-10-14T12:34:56Z',
        }),
      },
      env
    );
    expect(badFormatRes.status).toBe(400);

    // Valid archive import populates localized default occasion, remainingHourlyQuota, and archive_look_imported event
    const archiveDate = new Date(Date.now() - 45 * 24 * 3600_000).toISOString().slice(0, 10);
    const firstArchive = await app.request(
      'http://localhost/api/me/looks/analyze',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          imageBase64Jpeg: bytesToBase64(makeJpegWithExif([0x21, 0x22, 0x23])),
          importMode: 'archive',
          capturedDate: archiveDate,
        }),
      },
      env
    );
    expect(firstArchive.status).toBe(201);
    const firstBody = (await firstArchive.json()) as {
      look: { lookId: string; occasion: string; createdAt: string };
      importMode: string;
      capturedDate: string | null;
      remainingHourlyQuota: number;
    };
    expect(firstBody.importMode).toBe('archive');
    expect(firstBody.capturedDate).toBe(archiveDate);
    expect(firstBody.look.occasion).toBe(`архив · ${archiveDate}`);
    expect(firstBody.remainingHourlyQuota).toBe(1);
    // createdAt stays server current month so old capturedDate can never bypass monthlyLookLimit
    expect(firstBody.look.createdAt.slice(0, 7)).toBe(new Date().toISOString().slice(0, 7));

    const archiveEvent = await db
      .prepare("SELECT COUNT(*) as cnt FROM product_events WHERE event_name = 'archive_look_imported'")
      .first<{ cnt: number }>();
    expect(archiveEvent?.cnt).toBe(1);

    // Second archive import consumes remaining hourly quota -> remainingHourlyQuota = 0
    const secondArchive = await app.request(
      'http://localhost/api/me/looks/analyze',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          imageBase64Jpeg: bytesToBase64(makeJpegWithExif([0x31, 0x32, 0x33])),
          importMode: 'archive',
          capturedDate: archiveDate,
          occasion: 'выставка',
        }),
      },
      env
    );
    expect(secondArchive.status).toBe(201);
    const secondBody = (await secondArchive.json()) as {
      look: { occasion: string };
      remainingHourlyQuota: number;
    };
    expect(secondBody.look.occasion).toBe('выставка');
    expect(secondBody.remainingHourlyQuota).toBe(0);

    // Third archive import within the same hour is cleanly blocked by hourly rate limit (429)
    const thirdArchive = await app.request(
      'http://localhost/api/me/looks/analyze',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          imageBase64Jpeg: bytesToBase64(makeJpegWithExif([0x41, 0x42, 0x43])),
          importMode: 'archive',
          capturedDate: archiveDate,
        }),
      },
      env
    );
    expect(thirdArchive.status).toBe(429);
    expect(((await thirdArchive.json()) as { error: string }).error).toBe('hourly_rate_limit_reached');
  });

  it('links @SprezzoBot and iOS Sign in with Apple accounts via one-time /link code, merges looks/wardrobe without collisions, and enforces primary bans', async () => {
    const db = createSqliteD1();
    const repo = new TenantScopedRepo(db);
    const gateway = new ProductAIGateway(new MockModelProvider(), repo);
    const media = createInMemoryR2();
    const env = makeEnv(db, media);

    const botReplies: string[] = [];
    const tg: TelegramClient = {
      async sendMessage(_chatId, text) {
        botReplies.push(text);
      },
      async answerCallbackQuery() {},
      async downloadPhotoBytes() {
        return makeJpegWithExif([0x71, 0x72, 0x73, 0x74]);
      },
    };

    const todayIso = new Date().toISOString();
    // 1. Telegram user accepts consent and analyzes an outfit in @SprezzoBot
    await handleTelegramUpdate({
      update: { update_id: 1, callback_query: { id: 'c1', from: { id: 7771 }, data: 'consent:accept' } },
      env,
      repo,
      gateway,
      media,
      tg,
      nowIso: todayIso,
    });
    const tgPhotoRes = await handleTelegramUpdate({
      update: {
        update_id: 2,
        message: {
          message_id: 2,
          from: { id: 7771 },
          chat: { id: 7771 },
          photo: [{ file_id: 'tg_f1', width: 800, height: 1200, file_size: 1000 }],
          caption: 'telegram look',
        },
      },
      env,
      repo,
      gateway,
      media,
      tg,
      nowIso: todayIso,
    });
    expect(tgPhotoRes.action).toBe('look_analyzed');

    // 2. Telegram user runs /link -> receives LNK-XXXX-XXXX code
    const linkCmdRes = await handleTelegramUpdate({
      update: { update_id: 3, message: { message_id: 3, from: { id: 7771 }, chat: { id: 7771 }, text: '/link' } },
      env,
      repo,
      gateway,
      media,
      tg,
      nowIso: todayIso,
    });
    expect(linkCmdRes.action).toBe('account_link_code_created');
    const codeMatch = botReplies[botReplies.length - 1]!.match(/LNK-[A-Z0-9]{4}-[A-Z0-9]{4}/);
    expect(codeMatch).not.toBeNull();
    const linkCode = codeMatch![0]!;

    // 3. iOS user signs in with Apple and analyzes 1 look before linking (creating colliding wardrobe codes)
    const app = createApp(() => ({
      repo,
      gateway,
      telegramClient: tg,
      appleVerifier: async (t) => (t === 'apple-link-user' ? { sub: 'sub-link-ios-1' } : null),
    }));

    const authRes = await app.request(
      'http://localhost/api/auth/apple',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identityToken: 'apple-link-user', locale: 'ru' }),
      },
      env
    );
    const { token } = (await authRes.json()) as { token: string };
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    await app.request(
      'http://localhost/api/me/consent',
      { method: 'POST', headers, body: JSON.stringify({ accept: true }) },
      env
    );
    const iosLookRes = await app.request(
      'http://localhost/api/me/looks/analyze',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          imageBase64Jpeg: bytesToBase64(makeJpegWithExif([0x81, 0x82, 0x83, 0x84])),
          occasion: 'ios look',
        }),
      },
      env
    );
    expect(iosLookRes.status).toBe(201);

    // 4. iOS user redeems /link code -> merges cleanly into Telegram tenant
    const redeemRes = await app.request(
      'http://localhost/api/me/link-account',
      { method: 'POST', headers, body: JSON.stringify({ code: linkCode }) },
      env
    );
    expect(redeemRes.status).toBe(200);
    const redeemBody = (await redeemRes.json()) as {
      ok: boolean;
      alreadyLinked: boolean;
      mergedLooks: number;
      mergedItems: number;
    };
    expect(redeemBody.ok).toBe(true);
    expect(redeemBody.alreadyLinked).toBe(false);
    expect(redeemBody.mergedLooks).toBe(1);
    expect(redeemBody.mergedItems).toBeGreaterThanOrEqual(1);

    // Code is strictly one-time
    const replayRes = await app.request(
      'http://localhost/api/me/link-account',
      { method: 'POST', headers, body: JSON.stringify({ code: linkCode }) },
      env
    );
    expect(replayRes.status).toBe(400);

    // 5. iOS now sees BOTH Telegram & iOS looks and can fetch the Telegram R2 photo via signed URL
    const looksRes = await app.request('http://localhost/api/me/looks', { headers }, env);
    expect(looksRes.status).toBe(200);
    const looksBody = (await looksRes.json()) as { looks: Array<{ occasion: string; photoUrls: string[] }> };
    expect(looksBody.looks.length).toBe(2);
    const tgLook = looksBody.looks.find((l) => l.occasion === 'telegram look');
    expect(tgLook).toBeDefined();
    const tgMediaRes = await app.request(`http://localhost${tgLook!.photoUrls[0]}`, {}, env);
    expect(tgMediaRes.status).toBe(200);

    // 6. Future Sign in with Apple resolves into the linked Telegram tenant
    const reAuthRes = await app.request(
      'http://localhost/api/auth/apple',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identityToken: 'apple-link-user', locale: 'ru' }),
      },
      env
    );
    expect(reAuthRes.status).toBe(200);
    const reAuthBody = (await reAuthRes.json()) as { legalAccepted: boolean };
    expect(reAuthBody.legalAccepted).toBe(true);

    // 6b. Secondary linked iOS device cannot hijack the primary Telegram tenant into a third tenant (409)
    const thirdTenant = await repo.getOrCreateTenantByHash(await sha256Hex('tg:9999'));
    const thirdLink = await repo.createAccountLinkCode(thirdTenant.tenant.tenantId);
    const hijackRes = await app.request(
      'http://localhost/api/me/link-account',
      { method: 'POST', headers, body: JSON.stringify({ code: thirdLink.code }) },
      env
    );
    expect(hijackRes.status).toBe(409);
    expect(((await hijackRes.json()) as { error: string }).error).toBe('already_linked_elsewhere');

    // 6c. Admin per-user hard quota override on primary Telegram tenant is enforced on linked iOS requests (canonical hash)
    const tgHash = await sha256Hex('tg:7771');
    await repo.updateTenantLimitsByHash(tgHash, { dailyRequestLimit: 1 });
    const quotaBlocked = await app.request(
      'http://localhost/api/me/looks/analyze',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          imageBase64Jpeg: bytesToBase64(makeJpegWithExif([0x91, 0x92, 0x93, 0x94])),
        }),
      },
      env
    );
    expect(quotaBlocked.status).toBe(429);
    expect(((await quotaBlocked.json()) as { error: string }).error).toBe('user_quota_exceeded');

    // 6d. Brute-force rate limit on /api/me/link-account (10 attempts/hour -> 429)
    let hitLinkRateLimit = false;
    for (let i = 0; i < 12; i++) {
      const r = await app.request(
        'http://localhost/api/me/link-account',
        { method: 'POST', headers, body: JSON.stringify({ code: `LNK-0000-00${String(i).padStart(2, '0')}` }) },
        env
      );
      if (r.status === 429) {
        hitLinkRateLimit = true;
        break;
      }
    }
    expect(hitLinkRateLimit).toBe(true);

    // 7. Banning the primary Telegram user also blocks the linked iOS Apple account
    await repo.banUser({ tgUserIdHash: tgHash, reason: 'policy', bannedBy: 'test' });
    const bannedIosRes = await app.request('http://localhost/api/me/looks', { headers }, env);
    expect(bannedIosRes.status).toBe(403);
  });
});
