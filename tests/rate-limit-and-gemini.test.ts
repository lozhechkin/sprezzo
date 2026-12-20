import { describe, expect, it } from 'vitest';
import {
  computeRealCashCostUsd,
  FailoverModelProvider,
  GeminiModelProvider,
  MockModelProvider,
  OpenAIModelProvider,
  ProductAIGateway,
  type ModelInvocationRequest,
  type ModelInvocationResult,
  type ModelProvider,
} from '@sprezzo/ai-gateway';
import { TenantScopedRepo } from '@sprezzo/domain';
import { buildGatewayFromEnv, createApp } from '../apps/api/src/index.js';
import { handleTelegramUpdate, type TelegramClient } from '../apps/api/src/telegram-bot.js';
import type { WorkerEnv } from '../apps/api/src/env.js';
import { createInMemoryR2, createSqliteD1 } from './helpers/sqlite-d1.js';

function makeEnv(db: ReturnType<typeof createSqliteD1>, media: ReturnType<typeof createInMemoryR2>, extra?: Partial<WorkerEnv>): WorkerEnv {
  return {
    DB: db,
    MEDIA: media,
    TELEGRAM_BOT_TOKEN: 'test-token',
    TELEGRAM_WEBHOOK_SECRET: 'test-secret',
    OPENAI_API_KEY: 'test-openai-key',
    MEDIA_SIGNING_SECRET: 'media-secret',
    ADMIN_SECRET: 'admin-secret',
    WORKING_MONTHLY_API_CAP_USD: '300',
    MAX_SESSION_COST_USD: '0.05',
    HOURLY_PHOTO_LIMIT: '5',
    REQUIRE_LEGAL_CONSENT: 'false',
    MINIAPP_URL: 'https://example.workers.dev',
    ...extra,
  };
}

describe('Discovery Cycle #4: Hourly Rate Limit, Gemini Provider, Failover, /style & /help', () => {
  it('enforces 5 photos/hour anti-abuse limit, exempts SHA-256 duplicates, and resets next hour', async () => {
    const db = createSqliteD1();
    const repo = new TenantScopedRepo(db);
    const gateway = new ProductAIGateway(new MockModelProvider(), repo);
    const media = createInMemoryR2();
    const env = makeEnv(db, media);
    const sent: string[] = [];

    const photoMap = new Map<string, Uint8Array>();
    for (let i = 1; i <= 7; i++) {
      photoMap.set(`file_${i}`, new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02, i, i * 3, 0xff, 0xd9]));
    }

    const tg: TelegramClient = {
      async sendMessage(_chatId, text) {
        sent.push(text);
      },
      async answerCallbackQuery() {},
      async downloadPhotoBytes(fileId) {
        return photoMap.get(fileId)!;
      },
    };

    // Accept legal consent before first photo
    await handleTelegramUpdate({
      update: { update_id: 900, callback_query: { id: 'cb_legal_901', from: { id: 901 }, data: 'consent:accept' } },
      env,
      repo,
      gateway,
      media,
      tg,
      nowIso: '2026-12-18T08:00:00Z',
    });

    // First 5 unique photos within 08:00..08:59 succeed
    for (let i = 1; i <= 5; i++) {
      const res = await handleTelegramUpdate({
        update: {
          update_id: i,
          message: {
            message_id: i,
            from: { id: 901 },
            chat: { id: 901 },
            photo: [{ file_id: `file_${i}`, width: 800, height: 1200, file_size: 1000 }],
          },
        },
        env,
        repo,
        gateway,
        media,
        tg,
        nowIso: `2026-12-18T08:0${i}:00Z`,
      });
      expect(res.action).toBe('look_analyzed');
    }

    // Re-uploading photo #1 (SHA-256 duplicate) hits $0 dedup and is NOT blocked by hourly limit
    const dupRes = await handleTelegramUpdate({
      update: {
        update_id: 10,
        message: {
          message_id: 10,
          from: { id: 901 },
          chat: { id: 901 },
          photo: [{ file_id: 'file_1', width: 800, height: 1200, file_size: 1000 }],
        },
      },
      env,
      repo,
      gateway,
      media,
      tg,
      nowIso: '2026-12-18T08:10:00Z',
    });
    expect(dupRes.action).toBe('photo_dedup_hit');

    // 6th unique photo within the same hour is blocked with hourly_rate_limit_reached
    const blockedRes = await handleTelegramUpdate({
      update: {
        update_id: 11,
        message: {
          message_id: 11,
          from: { id: 901 },
          chat: { id: 901 },
          photo: [{ file_id: 'file_6', width: 800, height: 1200, file_size: 1000 }],
        },
      },
      env,
      repo,
      gateway,
      media,
      tg,
      nowIso: '2026-12-18T08:11:00Z',
    });
    expect(blockedRes.action).toBe('hourly_rate_limit_reached');
    expect(sent[sent.length - 1]).toContain('не более 5 новых фото в час');

    // Next hour (09:00 UTC) opens a fresh hourly bucket and allows photo #6
    const nextHourRes = await handleTelegramUpdate({
      update: {
        update_id: 12,
        message: {
          message_id: 12,
          from: { id: 901 },
          chat: { id: 901 },
          photo: [{ file_id: 'file_6', width: 800, height: 1200, file_size: 1000 }],
        },
      },
      env,
      repo,
      gateway,
      media,
      tg,
      nowIso: '2026-12-18T09:01:00Z',
    });
    expect(nextHourRes.action).toBe('look_analyzed');
  });

  it('invokes GeminiModelProvider with x-goog-api-key header, inlineData, and parses usageMetadata + cash pricing', async () => {
    let capturedUrl = '';
    let capturedHeaders: Record<string, string> = {};
    let capturedBody: Record<string, unknown> = {};

    const fakeFetch: typeof fetch = async (input, init) => {
      capturedUrl = String(input);
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
      capturedBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      garments: [
                        { category: 'jacket', title: 'Тёмно-синий блейзер', color: 'синий', fabric: 'шерсть', matchedItemId: null, confidence: 0.9 },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
          usageMetadata: {
            promptTokenCount: 1500,
            cachedContentTokenCount: 500,
            candidatesTokenCount: 200,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    };

    const provider = new GeminiModelProvider({ apiKey: '  AIzaTestKey123  ', fetchImpl: fakeFetch });
    const res = await provider.invoke({
      tier: 'tier1',
      model: 'gemini-2.5-flash',
      systemPrompt: 'SYSTEM',
      userText: 'USER',
      imageBase64Jpeg: 'AAAA',
      maxOutputTokens: 400,
    });

    expect(capturedUrl).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent');
    expect(capturedUrl).not.toContain('AIzaTestKey123');
    expect(capturedHeaders['x-goog-api-key']).toBe('AIzaTestKey123');
    expect((capturedBody.generationConfig as Record<string, unknown>).responseMimeType).toBe('application/json');
    expect(res.provider).toBe('gemini');
    expect(res.model).toBe('gemini-2.5-flash');
    expect(res.promptTokens).toBe(1500);
    expect(res.cachedTokens).toBe(500);
    expect(res.completionTokens).toBe(200);

    // Commercial cash pricing check: 1000 uncached * 0.30/1M + 500 cached * 0.075/1M + 200 output * 2.50/1M = 0.0008375
    const cost = computeRealCashCostUsd({
      model: res.model,
      promptTokens: res.promptTokens,
      cachedTokens: res.cachedTokens,
      completionTokens: res.completionTokens,
    });
    expect(cost).toBeCloseTo(0.0008375, 5);
  });

  it('automatically fails over from primary provider error to secondary provider and logs actual provider & cost', async () => {
    const db = createSqliteD1();
    const repo = new TenantScopedRepo(db);

    const failingOpenAI: ModelProvider = {
      name: 'openai',
      async invoke() {
        throw new Error('OpenAI API HTTP 429 (gpt-4o-mini): insufficient_quota');
      },
    };

    const recordedFallbackModels: string[] = [];
    const fallbackGemini: ModelProvider = {
      name: 'gemini',
      async invoke(req: ModelInvocationRequest): Promise<ModelInvocationResult> {
        recordedFallbackModels.push(req.model);
        if (req.tier === 'tier1') {
          return {
            provider: 'gemini',
            model: req.model,
            text: JSON.stringify({
              garments: [{ category: 'top', title: 'Белая рубашка', color: 'белый', fabric: 'хлопок', matchedItemId: null, confidence: 0.9 }],
            }),
            promptTokens: 1200,
            cachedTokens: 0,
            completionTokens: 120,
            latencyMs: 90,
          };
        }
        return {
          provider: 'gemini',
          model: req.model,
          text: JSON.stringify({
            status: 'complete',
            score: 8,
            confidence: 'high',
            comparison: 'Первая опорная точка в истории.',
            whatWorks: 'Чистый баланс верха и низа.',
            mainConstraint: { kind: 'taste', text: 'Можно варьировать фактуру обуви.' },
            actionableProbe: 'Попробовать замшевые лоферы.',
            anchorLookIds: [],
          }),
          promptTokens: 1800,
          cachedTokens: 0,
          completionTokens: 220,
          latencyMs: 140,
        };
      },
    };

    const failover = new FailoverModelProvider(failingOpenAI, fallbackGemini, {
      tier1Model: 'gemini-2.5-flash',
      tier2Model: 'gemini-2.5-pro',
    });
    const gateway = new ProductAIGateway(failover, repo, {
      tier1Model: 'gpt-4o-mini',
      tier2Model: 'gpt-4.1',
    });

    const analysis = await gateway.analyzeMorningSelfie({
      tenantHash: 'hash_failover',
      sessionId: 'ses_failover_1',
      imageBase64Jpeg: 'AAAA',
      occasion: 'офис',
      wardrobe: [],
      recentLooks: [],
      overlay: null,
      nowIso: '2026-12-18T10:00:00Z',
    });

    expect(analysis.verdict.score).toBe(8);
    expect(recordedFallbackModels).toEqual(['gemini-2.5-flash', 'gemini-2.5-pro']);

    // Verify llm_usage_ledger recorded provider='gemini' and actual Gemini models
    const ledger = await db
      .prepare('SELECT provider, model, real_cash_cost_usd FROM llm_usage_ledger WHERE session_id = ? ORDER BY created_at ASC')
      .bind('ses_failover_1')
      .all<Record<string, unknown>>();
    expect(ledger.results.length).toBe(2);
    expect(ledger.results.map((r) => String(r.provider))).toEqual(['gemini', 'gemini']);
    expect(ledger.results.map((r) => String(r.model))).toEqual(['gemini-2.5-flash', 'gemini-2.5-pro']);
    expect(analysis.sessionRealCostUsd).toBeGreaterThan(0);
    expect(analysis.sessionRealCostUsd).toBeLessThan(0.05);
  });

  it('wires buildGatewayFromEnv for AI_PROVIDER=gemini with OpenAI failover and supports /style and /help commands', async () => {
    const db = createSqliteD1();
    const repo = new TenantScopedRepo(db);
    const media = createInMemoryR2();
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

    const env = makeEnv(db, media, {
      AI_PROVIDER: 'gemini',
      GEMINI_API_KEY: 'AIzaDummyKey',
      USE_MOCK_AI: 'true',
    });
    const gateway = buildGatewayFromEnv(env, repo);

    // /help
    const helpRes = await handleTelegramUpdate({
      update: { update_id: 1, message: { message_id: 1, from: { id: 505 }, chat: { id: 505 }, text: '/help' } },
      env,
      repo,
      gateway,
      media,
      tg,
    });
    expect(helpRes.action).toBe('help_sent');
    expect(sent[0]).toContain('/style');
    expect(sent[0]).toContain('/capsule');

    // /style (default)
    const styleDef = await handleTelegramUpdate({
      update: { update_id: 2, message: { message_id: 2, from: { id: 505 }, chat: { id: 505 }, text: '/style' } },
      env,
      repo,
      gateway,
      media,
      tg,
    });
    expect(styleDef.action).toBe('style_shown_default');
    expect(sent[1]).toContain('Критика 2.0');

    // Accept legal consent before updating style via LLM
    await handleTelegramUpdate({
      update: { update_id: 25, callback_query: { id: 'cb_legal_505', from: { id: 505 }, data: 'consent:accept' } },
      env,
      repo,
      gateway,
      media,
      tg,
    });

    // Update style via free text
    await handleTelegramUpdate({
      update: { update_id: 3, message: { message_id: 3, from: { id: 505 }, chat: { id: 505 }, text: 'мой ориентир — sprezzatura' } },
      env,
      repo,
      gateway,
      media,
      tg,
    });

    // /style (custom)
    const styleCustom = await handleTelegramUpdate({
      update: { update_id: 4, message: { message_id: 4, from: { id: 505 }, chat: { id: 505 }, text: '/style' } },
      env,
      repo,
      gateway,
      media,
      tg,
    });
    expect(styleCustom.action).toBe('style_shown_custom');
    expect(sent[3]).toContain('sprezzatura');

    // /style reset ($0)
    const styleReset = await handleTelegramUpdate({
      update: { update_id: 5, message: { message_id: 5, from: { id: 505 }, chat: { id: 505 }, text: '/style reset' } },
      env,
      repo,
      gateway,
      media,
      tg,
    });
    expect(styleReset.action).toBe('style_reset');
    expect(sent[4]).toContain('сброшен');
  });

  it('never binds fetch to provider instance (prevents Cloudflare Workers Illegal invocation)', async () => {
    const strictOpenAiFetch = async function (this: unknown) {
      if (this !== undefined && this !== globalThis) {
        throw new TypeError("Illegal invocation: function called with incorrect `this` reference.");
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"garments":[]}' } }],
          usage: { prompt_tokens: 10, completion_tokens: 5 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    } as unknown as typeof fetch;

    const strictGeminiFetch = async function (this: unknown) {
      if (this !== undefined && this !== globalThis) {
        throw new TypeError("Illegal invocation: function called with incorrect `this` reference.");
      }
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: '{"garments":[]}' }] } }],
          usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    } as unknown as typeof fetch;

    const openai = new OpenAIModelProvider({ apiKey: 'sk-test', fetchImpl: strictOpenAiFetch });
    const oRes = await openai.invoke({ tier: 'tier1', model: 'gpt-4o-mini', systemPrompt: 's', userText: 'u' });
    expect(oRes.provider).toBe('openai');

    const gemini = new GeminiModelProvider({ apiKey: 'AIzaTest', fetchImpl: strictGeminiFetch });
    const gRes = await gemini.invoke({ tier: 'tier1', model: 'gemini-2.5-flash', systemPrompt: 's', userText: 'u' });
    expect(gRes.provider).toBe('gemini');
  });

  it('handles /feedback direct-to-PO flow at $0, redacts secrets, exposes anonymized pulse, and wipes on /delete_me', async () => {
    const db = createSqliteD1();
    const repo = new TenantScopedRepo(db);
    const gateway = new ProductAIGateway(new MockModelProvider(), repo);
    const media = createInMemoryR2();
    const env = makeEnv(db, media);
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

    // 1. Bare /feedback prompts for message
    const promptRes = await handleTelegramUpdate({
      update: { update_id: 1, message: { message_id: 1, from: { id: 601 }, chat: { id: 601 }, text: '/feedback' } },
      env,
      repo,
      gateway,
      media,
      tg,
      nowIso: '2026-12-18T13:20:00Z',
    });
    expect(promptRes.action).toBe('feedback_prompted');
    expect(sent[0]).toContain('/feedback');

    // 2. Submitting feedback saves sanitized message at $0 API cost
    const subRes = await handleTelegramUpdate({
      update: {
        update_id: 2,
        message: {
          message_id: 2,
          from: { id: 601 },
          chat: { id: 601 },
          text: '/feedback Не узнал мою куртку, вот случайный ключ sk-secret123456',
        },
      },
      env,
      repo,
      gateway,
      media,
      tg,
      nowIso: '2026-12-18T13:21:00Z',
    });
    expect(subRes.action).toBe('feedback_submitted');
    expect(sent[1]).toContain('продуктовому агенту');
    expect(await repo.getMtdRealApiSpendUsd('2026-12')).toBe(0);

    // 3. /api/admin/pulse surfaces anonymized recentFeedback with redacted key and zero tenantId
    const app = createApp(() => ({ repo, gateway, telegramClient: tg }));
    const pulseRes = await app.request(
      'http://localhost/api/admin/pulse',
      { headers: { Authorization: 'Bearer admin-secret' } },
      env
    );
    expect(pulseRes.status).toBe(200);
    const pulse = (await pulseRes.json()) as {
      recentFeedback: Array<{ feedbackId: string; tenantHashPrefix: string; message: string; tenantId?: string }>;
    };
    expect(pulse.recentFeedback.length).toBe(1);
    expect(pulse.recentFeedback[0]!.message).toContain('Не узнал мою куртку');
    expect(pulse.recentFeedback[0]!.message).not.toContain('sk-secret123456');
    expect(pulse.recentFeedback[0]!.message).toContain('[REDACTED]');
    expect(pulse.recentFeedback[0]!.tenantId).toBeUndefined();

    // 4. /delete_me wipes user_feedback as part of Right-to-Exit
    await handleTelegramUpdate({
      update: { update_id: 3, message: { message_id: 3, from: { id: 601 }, chat: { id: 601 }, text: '/delete_me' } },
      env,
      repo,
      gateway,
      media,
      tg,
      nowIso: '2026-12-18T13:22:00Z',
    });
    expect((await repo.listRecentFeedback(20)).length).toBe(0);
  });

  it('normalizes deep-link /start and @bot commands, and logs Mini App confirm + feedback telemetry to pulse', async () => {
    const db = createSqliteD1();
    const repo = new TenantScopedRepo(db);
    const gateway = new ProductAIGateway(new MockModelProvider(), repo);
    const media = createInMemoryR2();
    const env = makeEnv(db, media);
    const sent: string[] = [];
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02, 0x44, 0x55, 0xff, 0xd9]);

    const tg: TelegramClient = {
      async sendMessage(_chatId, text) {
        sent.push(text);
      },
      async answerCallbackQuery() {},
      async downloadPhotoBytes() {
        return jpeg;
      },
    };

    // 1. Deep-link /start friend_wave1 and /help@sprezzo_bot work cleanly
    const startRes = await handleTelegramUpdate({
      update: { update_id: 1, message: { message_id: 1, from: { id: 812 }, chat: { id: 812 }, text: '/start friend_wave1' } },
      env,
      repo,
      gateway,
      media,
      tg,
      nowIso: '2026-12-20T10:00:00Z',
    });
    expect(startRes.action).toBe('start');

    const helpRes = await handleTelegramUpdate({
      update: { update_id: 2, message: { message_id: 2, from: { id: 812 }, chat: { id: 812 }, text: '/help@sprezzo_bot' } },
      env,
      repo,
      gateway,
      media,
      tg,
      nowIso: '2026-12-20T10:01:00Z',
    });
    expect(helpRes.action).toBe('help_sent');

    // 2. Send a photo so wardrobe gets items
    await handleTelegramUpdate({
      update: {
        update_id: 3,
        message: {
          message_id: 3,
          from: { id: 812 },
          chat: { id: 812 },
          photo: [{ file_id: 'f1', width: 800, height: 1200, file_size: 900 }],
        },
      },
      env,
      repo,
      gateway,
      media,
      tg,
      nowIso: '2026-12-20T10:02:00Z',
    });

    // 3. Authenticate Mini App user with signed Telegram initData
    const authDate = Math.floor(Date.now() / 1000) - 30;
    const entries: Array<[string, string]> = [
      ['auth_date', String(authDate)],
      ['query_id', 'AAHdF6IQAAAAAN0XohDhrOrc'],
      ['user', JSON.stringify({ id: 812, first_name: 'Friend', language_code: 'ru' })],
    ];
    entries.sort((a, b) => a[0].localeCompare(b[0]));
    const enc = new TextEncoder();
    const webAppKey = await crypto.subtle.importKey('raw', enc.encode('WebAppData'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const secretBytes = new Uint8Array(await crypto.subtle.sign('HMAC', webAppKey, enc.encode(env.TELEGRAM_BOT_TOKEN)));
    const finalKey = await crypto.subtle.importKey('raw', secretBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const hashBytes = new Uint8Array(
      await crypto.subtle.sign('HMAC', finalKey, enc.encode(entries.map(([k, v]) => `${k}=${v}`).join('\n')))
    );
    const params = new URLSearchParams(entries);
    params.set('hash', Array.from(hashBytes).map((b) => b.toString(16).padStart(2, '0')).join(''));
    const initData = params.toString();

    const app = createApp(() => ({ repo, gateway, telegramClient: tg }));
    const wRes = await app.request('http://localhost/api/me/wardrobe', { headers: { 'X-Telegram-Init-Data': initData } }, env);
    const { items } = (await wRes.json()) as { items: Array<{ itemId: string }> };
    expect(items.length).toBeGreaterThan(0);

    // 4. Confirm item & submit feedback via Mini App REST routes
    const confRes = await app.request(
      `http://localhost/api/me/wardrobe/${items[0]!.itemId}/confirm`,
      { method: 'POST', headers: { 'X-Telegram-Init-Data': initData } },
      env
    );
    expect(confRes.status).toBe(200);

    const fbRes = await app.request(
      'http://localhost/api/me/feedback',
      {
        method: 'POST',
        headers: { 'X-Telegram-Init-Data': initData, 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'Классный Mini App, удобно подтверждать вещи!' }),
      },
      env
    );
    expect(fbRes.status).toBe(200);

    // 5. Verify pulse reports 100% firstItemConfirmPct and feedbackSubmittedCount=1
    const pulseRes = await app.request(
      'http://localhost/api/admin/pulse',
      { headers: { Authorization: 'Bearer admin-secret' } },
      env
    );
    expect(pulseRes.status).toBe(200);
    const pulse = (await pulseRes.json()) as {
      cohorts: { firstItemConfirmPct: number; feedbackSubmittedCount: number };
      recentFeedback: Array<{ message: string }>;
    };
    expect(pulse.cohorts.firstItemConfirmPct).toBe(100);
    expect(pulse.cohorts.feedbackSubmittedCount).toBe(1);
    expect(pulse.recentFeedback[0]!.message).toContain('Классный Mini App');
  });
});
