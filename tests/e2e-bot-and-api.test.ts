import { describe, expect, it } from 'vitest';
import { MockModelProvider, ProductAIGateway } from '@sprezzo/ai-gateway';
import { TenantScopedRepo } from '@sprezzo/domain';
import { createApp } from '../apps/api/src/miniapp-api.js';
import type { TelegramClient } from '../apps/api/src/telegram-bot.js';
import type { WorkerEnv } from '../apps/api/src/env.js';
import { createInMemoryR2, createSqliteD1 } from './helpers/sqlite-d1.js';

describe('E2E Telegram Bot + Mini App Worker Flow', () => {
  it('runs /start -> morning selfie -> 1-tap confirm -> style overlay -> SHA-256 dedup ($0) -> /delete_me', async () => {
    const db = createSqliteD1();
    const media = createInMemoryR2();
    const repo = new TenantScopedRepo(db);
    const gateway = new ProductAIGateway(new MockModelProvider(), repo);

    const sentMessages: Array<{ chatId: number; text: string; replyMarkup?: unknown }> = [];
    const callbackAcks: string[] = [];
    const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x06, 0x45, 0x78, 0x69, 0x66, 0xff, 0xda, 0x01, 0x02, 0xff, 0xd9]);

    const fakeTg: TelegramClient = {
      async sendMessage(chatId, text, replyMarkup) {
        sentMessages.push({ chatId, text, replyMarkup });
      },
      async answerCallbackQuery(_id, text) {
        callbackAcks.push(text);
      },
      async downloadPhotoBytes() {
        return fakeJpeg;
      },
    };

    const env: WorkerEnv = {
      DB: db,
      MEDIA: media,
      TELEGRAM_BOT_TOKEN: '123456:SYNTHETIC',
      TELEGRAM_WEBHOOK_SECRET: 'hook-secret-test',
      MEDIA_SIGNING_SECRET: 'media-secret-test',
      ADMIN_SECRET: 'admin-secret-test',
      MINIAPP_URL: 'https://example.workers.dev',
      USE_MOCK_AI: 'true',
    };

    const app = createApp(() => ({ repo, gateway, telegramClient: fakeTg }));

    // Unauthorized webhook rejected
    const badRes = await app.fetch(
      new Request('https://example.workers.dev/webhook/telegram', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': 'wrong' },
        body: JSON.stringify({ update_id: 1 }),
      }),
      env
    );
    expect(badRes.status).toBe(401);

    const postWebhook = (update: unknown) =>
      app.fetch(
        new Request('https://example.workers.dev/webhook/telegram', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': env.TELEGRAM_WEBHOOK_SECRET },
          body: JSON.stringify(update),
        }),
        env
      );

    // 1) /start -> explicit legal consent acceptance
    const rStart = await postWebhook({
      update_id: 10,
      message: { message_id: 1, from: { id: 42 }, chat: { id: 42 }, text: '/start' },
    });
    expect((await rStart.json()).action).toBe('start');
    expect(sentMessages[0]!.text).toContain('EXIF/GPS вырезаются');

    const rConsent = await postWebhook({
      update_id: 1001,
      callback_query: { id: 'cb_consent_42', from: { id: 42 }, data: 'consent:accept' },
    });
    expect((await rConsent.json()).action).toBe('legal_consent_accepted');

    // 2) Morning selfie -> Critique 2.0 + passive wardrobe extraction
    const rPhoto = await postWebhook({
      update_id: 11,
      message: {
        message_id: 2,
        from: { id: 42 },
        chat: { id: 42 },
        caption: 'офис, +10',
        photo: [{ file_id: 'f1', width: 900, height: 1200, file_size: 1024 }],
      },
    });
    expect((await rPhoto.json()).action).toBe('look_analyzed');
    expect(media.store.size).toBe(1);
    const savedBytes = Array.from(media.store.values())[0]!.bytes;
    expect(new TextDecoder().decode(savedBytes)).not.toContain('Exif');

    // 3) Repeat exact same selfie -> SHA-256 dedup hit ($0 extra API cost!)
    const spendBeforeDedup = await repo.getMtdRealApiSpendUsd(new Date().toISOString().slice(0, 7));
    const rDup = await postWebhook({
      update_id: 12,
      message: {
        message_id: 3,
        from: { id: 42 },
        chat: { id: 42 },
        photo: [{ file_id: 'f1', width: 900, height: 1200, file_size: 1024 }],
      },
    });
    expect((await rDup.json()).action).toBe('photo_dedup_hit');
    const spendAfterDedup = await repo.getMtdRealApiSpendUsd(new Date().toISOString().slice(0, 7));
    expect(spendAfterDedup).toBe(spendBeforeDedup);

    // 4) Free-form chat style customization
    const rStyle = await postWebhook({
      update_id: 13,
      message: { message_id: 4, from: { id: 42 }, chat: { id: 42 }, text: 'Смягчи тон, ориентир sprezzatura' },
    });
    expect((await rStyle.json()).action).toBe('overlay_updated');

    // 5) Admin pulse check
    const rPulse = await app.fetch(
      new Request('https://example.workers.dev/api/admin/pulse', {
        headers: { Authorization: `Bearer ${env.ADMIN_SECRET}` },
      }),
      env
    );
    expect(rPulse.status).toBe(200);
    const pulseJson = (await rPulse.json()) as { circuit: { stage: string }; guardrails: { mtdRealApiCostUsd: number } };
    expect(pulseJson.circuit.stage).toBe('normal');
    expect(pulseJson.guardrails.mtdRealApiCostUsd).toBeGreaterThan(0);

    // 6) /delete_me removes all D1 rows + R2 photo objects
    const rDel = await postWebhook({
      update_id: 14,
      message: { message_id: 5, from: { id: 42 }, chat: { id: 42 }, text: '/delete_me' },
    });
    expect((await rDel.json()).action).toBe('hard_deleted');
    expect(media.store.size).toBe(0);
  });
});
