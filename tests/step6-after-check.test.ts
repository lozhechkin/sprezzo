import { describe, expect, it } from 'vitest';
import { TenantScopedRepo } from '@sprezzo/domain';
import { MockModelProvider, ProductAIGateway } from '@sprezzo/ai-gateway';
import { createApp } from '../apps/api/src/miniapp-api.js';
import { handleTelegramUpdate, type TelegramClient } from '../apps/api/src/telegram-bot.js';
import type { WorkerEnv } from '../apps/api/src/env.js';
import { createInMemoryR2, createSqliteD1 } from './helpers/sqlite-d1.js';

interface InlineKeyboardMarkup {
  inline_keyboard: Array<Array<{ text: string; callback_data?: string; web_app?: { url: string } }>>;
}

function makeEnv(db: ReturnType<typeof createSqliteD1>, media: ReturnType<typeof createInMemoryR2>): WorkerEnv {
  return {
    DB: db,
    MEDIA: media,
    TELEGRAM_BOT_TOKEN: 'test-token',
    TELEGRAM_WEBHOOK_SECRET: 'test-secret',
    OPENAI_API_KEY: 'test-key',
    MEDIA_SIGNING_SECRET: 'media-secret',
    ADMIN_SECRET: 'admin-secret',
    MONTHLY_WORKING_CAP_USD: '300',
    MINIAPP_URL: 'https://example.workers.dev',
  };
}

describe('Step 6 (H-14): Before -> After Outfit Verification Loop', () => {
  it('links before/after looks, inherits occasion, surfaces delta badge, and records H-14 telemetry in pulse', async () => {
    const db = createSqliteD1();
    const repo = new TenantScopedRepo(db);
    const gateway = new ProductAIGateway(new MockModelProvider(), repo);
    const media = createInMemoryR2();
    const env = makeEnv(db, media);

    const sent: Array<{ text: string; replyMarkup?: unknown }> = [];
    const acks: string[] = [];
    const jpegBefore = new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02, 0x11, 0x22, 0xff, 0xd9]);
    const jpegAfter = new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02, 0x33, 0x44, 0xff, 0xd9]);

    const tg: TelegramClient = {
      async sendMessage(_chatId, text, replyMarkup) {
        sent.push({ text, replyMarkup });
      },
      async answerCallbackQuery(_id, text) {
        acks.push(text);
      },
      async downloadPhotoBytes(fileId) {
        return fileId === 'f_after' ? jpegAfter : jpegBefore;
      },
    };

    // Onboard & accept consent
    await handleTelegramUpdate({
      update: { update_id: 1, message: { message_id: 1, from: { id: 901 }, chat: { id: 901 }, text: '/start' } },
      env,
      repo,
      gateway,
      media,
      tg,
      nowIso: '2026-12-22T09:00:00Z',
    });
    await handleTelegramUpdate({
      update: { update_id: 2, callback_query: { id: 'cb_c', from: { id: 901 }, data: 'consent:accept' } },
      env,
      repo,
      gateway,
      media,
      tg,
      nowIso: '2026-12-22T09:00:10Z',
    });

    // Step 1-5: Initial outfit photo with occasion
    const firstRes = await handleTelegramUpdate({
      update: {
        update_id: 3,
        message: {
          message_id: 3,
          from: { id: 901 },
          chat: { id: 901 },
          photo: [{ file_id: 'f_before', width: 800, height: 1200, file_size: 1200 }],
          caption: 'ужин в городе, +10°C',
        },
      },
      env,
      repo,
      gateway,
      media,
      tg,
      nowIso: '2026-12-22T09:01:00Z',
    });
    expect(firstRes.action).toBe('look_analyzed');

    const firstReply = sent[sent.length - 1]!;
    const firstKeyboard = firstReply.replyMarkup as InlineKeyboardMarkup;
    const followUpBtn = firstKeyboard.inline_keyboard
      .flat()
      .find((b) => b.callback_data?.startsWith('followup:'));
    expect(followUpBtn).toBeDefined();
    const beforeLookId = followUpBtn!.callback_data!.slice('followup:'.length);

    // Tenant B cannot arm Step 6 using Tenant A's lookId (strict tenant isolation)
    const crossTenantArm = await handleTelegramUpdate({
      update: {
        update_id: 4,
        callback_query: {
          id: 'cb_cross',
          from: { id: 902 },
          message: { chat: { id: 902 }, message_id: 10 },
          data: `followup:${beforeLookId}`,
        },
      },
      env,
      repo,
      gateway,
      media,
      tg,
      nowIso: '2026-12-22T09:02:00Z',
    });
    expect(crossTenantArm.action).toBe('after_check_look_not_found');

    // Tenant A taps "Check updated outfit"
    const armRes = await handleTelegramUpdate({
      update: {
        update_id: 5,
        callback_query: {
          id: 'cb_arm',
          from: { id: 901 },
          message: { chat: { id: 901 }, message_id: 11 },
          data: `followup:${beforeLookId}`,
        },
      },
      env,
      repo,
      gateway,
      media,
      tg,
      nowIso: '2026-12-22T09:05:00Z',
    });
    expect(armRes.action).toBe('after_check_armed');
    expect(sent[sent.length - 1]!.text).toContain('До → После');

    // Step 6: Updated outfit photo WITHOUT caption inherits original occasion
    const afterRes = await handleTelegramUpdate({
      update: {
        update_id: 6,
        message: {
          message_id: 6,
          from: { id: 901 },
          chat: { id: 901 },
          photo: [{ file_id: 'f_after', width: 800, height: 1200, file_size: 1300 }],
        },
      },
      env,
      repo,
      gateway,
      media,
      tg,
      nowIso: '2026-12-22T09:12:00Z',
    });
    expect(afterRes.action).toBe('look_after_check_analyzed');

    const afterReply = sent[sent.length - 1]!;
    expect(afterReply.text).toContain('🔄 До → После: 8/10 → 9/10 (+1)');
    const afterKeyboard = afterReply.replyMarkup as InlineKeyboardMarkup;
    const improvedBtn = afterKeyboard.inline_keyboard
      .flat()
      .find((b) => b.callback_data?.startsWith('fb:improved:'));
    const sameBtn = afterKeyboard.inline_keyboard
      .flat()
      .find((b) => b.callback_data?.startsWith('fb:same:'));
    expect(improvedBtn).toBeDefined();
    expect(sameBtn).toBeDefined();

    // Verify stored after-look links back to beforeLookId and inherited occasion
    const afterLookId = improvedBtn!.callback_data!.slice('fb:improved:'.length);
    const tenantRows = await db.prepare('SELECT tenant_id FROM tenants ORDER BY created_at ASC').all<{ tenant_id: string }>();
    const tenantAId = tenantRows.results[0]!.tenant_id;
    const storedAfter = await repo.getLook(tenantAId, afterLookId);
    expect(storedAfter).not.toBeNull();
    expect(storedAfter!.anchorLookIds[0]).toBe(beforeLookId);
    expect(storedAfter!.occasion).toBe('ужин в городе, +10°C');

    // User confirms outfit looks better (H-14 perceived improvement signal)
    const impRes = await handleTelegramUpdate({
      update: {
        update_id: 7,
        callback_query: {
          id: 'cb_imp',
          from: { id: 901 },
          message: { chat: { id: 901 }, message_id: 12 },
          data: `fb:improved:${afterLookId}`,
        },
      },
      env,
      repo,
      gateway,
      media,
      tg,
      nowIso: '2026-12-22T09:13:00Z',
    });
    expect(impRes.action).toBe('feedback_after_check_improved');
    expect(acks[acks.length - 1]).toContain('улучшила');

    // Verify /api/admin/pulse surfaces live H-14 Step 6 metrics
    const app = createApp(() => ({ repo, gateway, telegramClient: tg }));
    const pulseRes = await app.request(
      'http://localhost/api/admin/pulse',
      { headers: { Authorization: 'Bearer admin-secret' } },
      env
    );
    expect(pulseRes.status).toBe(200);
    const pulse = (await pulseRes.json()) as {
      cohorts: {
        afterCheckStartedCount: number;
        afterCheckCompletedCount: number;
        afterCheckImprovedCount: number;
        afterCheckFollowThroughPct: number;
        afterCheckImprovedRatePct: number;
      };
    };
    expect(pulse.cohorts.afterCheckStartedCount).toBe(1);
    expect(pulse.cohorts.afterCheckCompletedCount).toBe(1);
    expect(pulse.cohorts.afterCheckImprovedCount).toBe(1);
    expect(pulse.cohorts.afterCheckFollowThroughPct).toBe(100);
    expect(pulse.cohorts.afterCheckImprovedRatePct).toBe(100);
  });

  it('ignores expired Step 6 follow-up windows after 60 minutes', async () => {
    const db = createSqliteD1();
    const repo = new TenantScopedRepo(db);
    const gateway = new ProductAIGateway(new MockModelProvider(), repo);
    const media = createInMemoryR2();
    const env = makeEnv(db, media);
    const sent: Array<{ text: string; replyMarkup?: unknown }> = [];

    const tg: TelegramClient = {
      async sendMessage(_chatId, text, replyMarkup) {
        sent.push({ text, replyMarkup });
      },
      async answerCallbackQuery() {},
      async downloadPhotoBytes(fileId) {
        return fileId === 'f2'
          ? new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02, 0x55, 0x66, 0xff, 0xd9])
          : new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02, 0x77, 0x88, 0xff, 0xd9]);
      },
    };

    await handleTelegramUpdate({
      update: { update_id: 1, message: { message_id: 1, from: { id: 905 }, chat: { id: 905 }, text: '/start' } },
      env,
      repo,
      gateway,
      media,
      tg,
      nowIso: '2026-12-22T10:00:00Z',
    });
    await handleTelegramUpdate({
      update: { update_id: 2, callback_query: { id: 'c1', from: { id: 905 }, data: 'consent:accept' } },
      env,
      repo,
      gateway,
      media,
      tg,
      nowIso: '2026-12-22T10:00:10Z',
    });
    await handleTelegramUpdate({
      update: {
        update_id: 3,
        message: {
          message_id: 3,
          from: { id: 905 },
          chat: { id: 905 },
          photo: [{ file_id: 'f1', width: 800, height: 1200, file_size: 1000 }],
          caption: 'офис',
        },
      },
      env,
      repo,
      gateway,
      media,
      tg,
      nowIso: '2026-12-22T10:01:00Z',
    });
    const kb = sent[sent.length - 1]!.replyMarkup as InlineKeyboardMarkup;
    const followUp = kb.inline_keyboard.flat().find((b) => b.callback_data?.startsWith('followup:'))!;

    await handleTelegramUpdate({
      update: {
        update_id: 4,
        callback_query: { id: 'c2', from: { id: 905 }, message: { chat: { id: 905 }, message_id: 4 }, data: followUp.callback_data },
      },
      env,
      repo,
      gateway,
      media,
      tg,
      nowIso: '2026-12-22T10:02:00Z',
    });

    // 65 minutes later -> TTL expired, treated as a regular fresh look
    const lateRes = await handleTelegramUpdate({
      update: {
        update_id: 5,
        message: {
          message_id: 5,
          from: { id: 905 },
          chat: { id: 905 },
          photo: [{ file_id: 'f2', width: 800, height: 1200, file_size: 1000 }],
          caption: 'прогулка',
        },
      },
      env,
      repo,
      gateway,
      media,
      tg,
      nowIso: '2026-12-22T11:07:00Z',
    });
    expect(lateRes.action).toBe('look_analyzed');
    expect(sent[sent.length - 1]!.text).not.toContain('🔄 До → После');
  });
});
