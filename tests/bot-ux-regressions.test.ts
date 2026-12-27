import { describe, expect, it } from 'vitest';
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { TenantScopedRepo, type WardrobeItem } from '@sprezzo/domain';
import { buildCritiqueUserContext, doesCritiqueMatchLocale } from '@sprezzo/prompts';
import { MockModelProvider, ProductAIGateway } from '@sprezzo/ai-gateway';
import {
  classifyFreeTextIntent,
  detectNaturalLanguageSwitch,
  handleTelegramUpdate,
  type TelegramClient,
} from '../apps/api/src/telegram-bot.js';
import type { WorkerEnv } from '../apps/api/src/env.js';
import { createInMemoryR2, createSqliteD1 } from './helpers/sqlite-d1.js';

interface TranscriptTurn {
  role: 'user' | 'bot';
  kind: 'text' | 'photo' | 'callback';
  text: string;
  time: string;
  buttons?: Array<Array<{ text: string; callback_data?: string; web_app?: { url: string } }>>;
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

describe('Owner Screenshot Regressions (2026-12-26) + Telegram Emulator Transcript', () => {
  it('excludes already-worn matched items from swap candidates and strips internal item codes from prompt context', () => {
    const wardrobe: WardrobeItem[] = [
      {
        itemId: 'itm_boots',
        tenantId: 't1',
        code: 'SHOE-001',
        category: 'shoes',
        title: 'Black leather boots',
        color: 'black',
        fabric: 'leather',
        cropR2Key: null,
        confirmedByUser: true,
        wearCount: 3,
        mergedIntoItemId: null,
        createdAt: '2026-12-20',
        updatedAt: '2026-12-20',
      },
      {
        itemId: 'itm_loafers',
        tenantId: 't1',
        code: 'SHOE-002',
        category: 'shoes',
        title: 'Brown suede loafers',
        color: 'brown',
        fabric: 'suede',
        cropR2Key: null,
        confirmedByUser: true,
        wearCount: 2,
        mergedIntoItemId: null,
        createdAt: '2026-12-20',
        updatedAt: '2026-12-20',
      },
    ];

    const ctx = buildCritiqueUserContext({
      occasion: 'smart casual',
      wardrobe,
      recentLooks: [],
      locale: 'en',
      excludeWornItemIds: ['itm_boots'],
    });
    expect(ctx).not.toContain('Black leather boots');
    expect(ctx).toContain('Brown suede loafers');
    expect(ctx).not.toContain('SHOE-001');
    expect(ctx).not.toContain('SHOE-002');
  });

  it('recognizes natural-language locale switches in RU, EN, and DE without touching style preferences', () => {
    expect(detectNaturalLanguageSwitch('Переключи на русский')).toBe('ru');
    expect(detectNaturalLanguageSwitch('Говори по-русски')).toBe('ru');
    expect(detectNaturalLanguageSwitch('switch to english')).toBe('en');
    expect(detectNaturalLanguageSwitch('Auf Deutsch bitte')).toBe('de');
    expect(detectNaturalLanguageSwitch('смягчи тон, говори бережнее')).toBeNull();
    expect(detectNaturalLanguageSwitch('мой ориентир — sprezzatura')).toBeNull();

    expect(classifyFreeTextIntent('What shoes would work better here?')).toBe('question');
    expect(classifyFreeTextIntent('Привет! Что надеть сегодня?')).toBe('outfit_request');
    expect(classifyFreeTextIntent('Привет')).toBe('greeting');
    expect(classifyFreeTextIntent('смягчи тон, говори бережнее')).toBe('style_instruction');
    expect(classifyFreeTextIntent('мой ориентир — sprezzatura')).toBe('style_instruction');
  });

  it('guides free-form questions and outfit requests without corrupting style preferences', async () => {
    const db = createSqliteD1();
    const repo = new TenantScopedRepo(db);
    const gateway = new ProductAIGateway(new MockModelProvider(), repo);
    const media = createInMemoryR2();
    const env = makeEnv(db, media);
    const replies: Array<{ text: string; replyMarkup?: unknown }> = [];
    const tg: TelegramClient = {
      async sendMessage(_chatId, text, replyMarkup) {
        replies.push({ text, replyMarkup });
      },
      async answerCallbackQuery() {},
      async downloadPhotoBytes() {
        return new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02, 0x22, 0x33, 0xff, 0xd9]);
      },
    };

    await handleTelegramUpdate({
      update: { update_id: 1, message: { message_id: 1, from: { id: 8001, language_code: 'en' }, chat: { id: 8001 }, text: '/start' } },
      env, repo, gateway, media, tg, nowIso: '2026-12-27T04:00:00Z',
    });
    const startReply = replies[replies.length - 1]!;
    expect(startReply.text).not.toContain('($0)');
    expect(startReply.text).not.toContain('/capsule');

    await handleTelegramUpdate({
      update: { update_id: 2, callback_query: { id: 'c1', from: { id: 8001, language_code: 'en' }, message: { chat: { id: 8001 }, message_id: 2 }, data: 'consent:accept' } },
      env, repo, gateway, media, tg, nowIso: '2026-12-27T04:00:10Z',
    });
    await handleTelegramUpdate({
      update: { update_id: 3, message: { message_id: 3, from: { id: 8001, language_code: 'en' }, chat: { id: 8001 }, photo: [{ file_id: 'p1', width: 900, height: 1200, file_size: 1200 }], caption: 'office' } },
      env, repo, gateway, media, tg, nowIso: '2026-12-27T04:00:20Z',
    });

    const qRes = await handleTelegramUpdate({
      update: { update_id: 4, message: { message_id: 4, from: { id: 8001, language_code: 'en' }, chat: { id: 8001 }, text: 'What shoes would work better here?' } },
      env, repo, gateway, media, tg, nowIso: '2026-12-27T04:01:00Z',
    });
    expect(qRes.action).toBe('question_answered');
    expect(replies[replies.length - 1]!.text.toLowerCase()).toContain('loafers');
    expect(replies[replies.length - 1]!.text).not.toContain('SHOE-001');
    expect(replies[replies.length - 1]!.replyMarkup).toBeDefined();

    const qaUsage = await db
      .prepare("SELECT operation FROM llm_usage_ledger WHERE operation = 'followup_qa'")
      .all<{ operation: string }>();
    expect(qaUsage.results.length).toBe(1);

    const lRes = await handleTelegramUpdate({
      update: { update_id: 5, message: { message_id: 5, from: { id: 8001, language_code: 'en' }, chat: { id: 8001 }, text: 'Переключи на русский' } },
      env, repo, gateway, media, tg, nowIso: '2026-12-27T04:02:00Z',
    });
    expect(lRes.action).toBe('locale_updated');
    expect(replies[replies.length - 1]!.replyMarkup).toBeDefined();

    const oRes = await handleTelegramUpdate({
      update: { update_id: 6, message: { message_id: 6, from: { id: 8001, language_code: 'ru' }, chat: { id: 8001 }, text: 'Привет! Что надеть сегодня?' } },
      env, repo, gateway, media, tg, nowIso: '2026-12-28T08:00:00Z',
    });
    expect(oRes.action).toBe('outfit_suggested');
    expect(replies[replies.length - 1]!.replyMarkup).toBeDefined();

    const tenantRow = await db.prepare('SELECT tenant_id FROM tenants LIMIT 1').first<{ tenant_id: string }>();
    expect(await repo.getStyleOverlay(tenantRow!.tenant_id)).toBeNull();
  });

  it('detects mixed-language cached critiques so SHA-256 dedup re-evaluates after a locale switch', () => {
    const enVerdict = {
      status: 'complete' as const,
      score: 6,
      confidence: 'high' as const,
      comparison: 'Slightly less polished than the earlier outfit.',
      whatWorks: 'The neutral color palette creates a grounded appearance.',
      mainConstraint: { kind: 'fact' as const, text: 'The pants bunching at the ankles interrupts the line.' },
      actionableProbe: 'Try swapping the boots for sleeker suede loafers.',
      anchorLookIds: [],
    };
    expect(doesCritiqueMatchLocale(enVerdict, 'en')).toBe(true);
    expect(doesCritiqueMatchLocale(enVerdict, 'ru')).toBe(false);
    expect(doesCritiqueMatchLocale(enVerdict, 'de')).toBe(false);
  });

  it('replays the exact owner Telegram journey end-to-end with zero UX regressions and emits an emulator transcript', async () => {
    const db = createSqliteD1();
    const repo = new TenantScopedRepo(db);
    const gateway = new ProductAIGateway(new MockModelProvider(), repo);
    const media = createInMemoryR2();
    const env = makeEnv(db, media);

    const jpeg1 = new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02, 0x11, 0x22, 0xff, 0xd9]);
    const jpeg2 = new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02, 0x55, 0x66, 0xff, 0xd9]);
    const transcript: TranscriptTurn[] = [];
    const botReplies: Array<{ text: string; replyMarkup?: unknown }> = [];

    const tg: TelegramClient = {
      async sendMessage(_chatId, text, replyMarkup) {
        botReplies.push({ text, replyMarkup });
        const kb = replyMarkup as { inline_keyboard?: TranscriptTurn['buttons'] } | undefined;
        transcript.push({
          role: 'bot',
          kind: 'text',
          text,
          time: '10:28',
          ...(kb?.inline_keyboard ? { buttons: kb.inline_keyboard } : {}),
        });
      },
      async answerCallbackQuery() {},
      async downloadPhotoBytes(fileId) {
        return fileId === 'photo_after' ? jpeg2 : jpeg1;
      },
    };

    // Turn 1: New EN user sends an outfit photo BEFORE accepting legal consent
    transcript.push({ role: 'user', kind: 'photo', text: '📸 [Outfit photo — cardigan, corduroy trousers, boots]', time: '09:56' });
    const r1 = await handleTelegramUpdate({
      update: {
        update_id: 1,
        message: {
          message_id: 1,
          from: { id: 7001, language_code: 'en' },
          chat: { id: 7001 },
          photo: [{ file_id: 'photo_1', width: 900, height: 1200, file_size: 1400 }],
          caption: 'smart casual',
        },
      },
      env,
      repo,
      gateway,
      media,
      tg,
      nowIso: '2026-12-26T09:56:00Z',
    });
    expect(r1.action).toBe('consent_required');

    // Turn 2: User clicks "Accept EULA & Privacy" -> pending photo is AUTOMATICALLY analyzed!
    transcript.push({ role: 'user', kind: 'callback', text: 'Tapped: ✅ Accept EULA & Privacy', time: '09:56' });
    const r2 = await handleTelegramUpdate({
      update: {
        update_id: 2,
        callback_query: {
          id: 'cb_accept',
          from: { id: 7001, language_code: 'en' },
          message: { chat: { id: 7001 }, message_id: 2 },
          data: 'consent:accept',
        },
      },
      env,
      repo,
      gateway,
      media,
      tg,
      nowIso: '2026-12-26T09:56:15Z',
    });
    expect(r2.action).toBe('legal_consent_accepted_and_analyzed');
    const enCritique = botReplies[botReplies.length - 1]!.text;
    expect(enCritique).toContain('Score: 8/10');
    expect(enCritique).not.toContain('(high)');
    expect(enCritique).not.toContain('[fact]');
    expect(enCritique).not.toContain('[taste]');
    expect(enCritique).not.toMatch(/\b(?:JCKT|PANT|SHOE|TOPS|KNIT)-\d{3,4}\b/);
    expect(enCritique).not.toContain('Critique 2.0');

    // Turn 3: User writes "Переключи на русский" -> switches locale, NEVER corrupts style overlay!
    transcript.push({ role: 'user', kind: 'text', text: 'Переключи на русский', time: '10:29' });
    const r3 = await handleTelegramUpdate({
      update: {
        update_id: 3,
        message: {
          message_id: 3,
          from: { id: 7001, language_code: 'en' },
          chat: { id: 7001 },
          text: 'Переключи на русский',
        },
      },
      env,
      repo,
      gateway,
      media,
      tg,
      nowIso: '2026-12-26T10:29:00Z',
    });
    expect(r3.action).toBe('locale_updated');
    const langReply = botReplies[botReplies.length - 1]!.text;
    expect(langReply).toContain('на русском');
    expect(langReply).not.toContain('Style overlay');

    const tenantRow = await db.prepare('SELECT tenant_id FROM tenants LIMIT 1').first<{ tenant_id: string }>();
    expect(await repo.getStyleOverlay(tenantRow!.tenant_id)).toBeNull();

    // Turn 4: User resends the EXACT SAME photo -> SHA-256 matches, but cached review is EN, so bot re-analyzes in RU!
    transcript.push({ role: 'user', kind: 'photo', text: '📸 [Same outfit photo resent in Russian]', time: '10:29' });
    const r4 = await handleTelegramUpdate({
      update: {
        update_id: 4,
        message: {
          message_id: 4,
          from: { id: 7001, language_code: 'en' },
          chat: { id: 7001 },
          photo: [{ file_id: 'photo_1_again', width: 900, height: 1200, file_size: 1400 }],
        },
      },
      env,
      repo,
      gateway,
      media,
      tg,
      nowIso: '2026-12-26T10:29:20Z',
    });
    expect(r4.action).toBe('look_analyzed');
    const ruCritique = botReplies[botReplies.length - 1]!.text;
    expect(ruCritique).toContain('Оценка: 8/10');
    expect(ruCritique).toContain('Что работает:');
    expect(ruCritique).toContain('Что улучшить:');
    expect(ruCritique).not.toContain('This look');
    expect(ruCritique).not.toContain('(high)');
    expect(ruCritique).not.toContain('[fact]');
    expect(ruCritique).not.toContain('[taste]');
    expect(ruCritique).not.toMatch(/\b(?:JCKT|PANT|SHOE|TOPS|KNIT)-\d{3,4}\b/);

    // Turn 5: Step 6 Before -> After check
    const kb = botReplies[botReplies.length - 1]!.replyMarkup as {
      inline_keyboard: Array<Array<{ text: string; callback_data?: string }>>;
    };
    const followUp = kb.inline_keyboard.flat().find((b) => b.callback_data?.startsWith('followup:'))!;
    expect(followUp).toBeDefined();
    // Ensure confirm buttons do NOT leak codes like JCKT-001
    for (const btn of kb.inline_keyboard.flat()) {
      expect(btn.text).not.toMatch(/\b(?:JCKT|PANT|SHOE|TOPS|KNIT)-\d{3,4}\b/);
    }

    transcript.push({ role: 'user', kind: 'callback', text: `Tapped: ${followUp.text}`, time: '10:35' });
    await handleTelegramUpdate({
      update: {
        update_id: 5,
        callback_query: {
          id: 'cb_fup',
          from: { id: 7001, language_code: 'ru' },
          message: { chat: { id: 7001 }, message_id: 5 },
          data: followUp.callback_data,
        },
      },
      env,
      repo,
      gateway,
      media,
      tg,
      nowIso: '2026-12-26T10:35:00Z',
    });

    transcript.push({ role: 'user', kind: 'photo', text: '📸 [Updated outfit photo after adjustment]', time: '10:38' });
    const r6 = await handleTelegramUpdate({
      update: {
        update_id: 6,
        message: {
          message_id: 6,
          from: { id: 7001, language_code: 'ru' },
          chat: { id: 7001 },
          photo: [{ file_id: 'photo_after', width: 900, height: 1200, file_size: 1400 }],
        },
      },
      env,
      repo,
      gateway,
      media,
      tg,
      nowIso: '2026-12-26T10:38:00Z',
    });
    expect(r6.action).toBe('look_after_check_analyzed');
    expect(botReplies[botReplies.length - 1]!.text).toContain('🔄 До → После: 8/10 → 9/10 (+1)');

    // Persist transcript so Playwright Telegram Emulator can visually render & verify the chat
    const outDir = resolve(process.cwd(), 'tests/e2e/artifacts');
    mkdirSync(outDir, { recursive: true });
    writeFileSync(
      resolve(outDir, 'bot-transcript.json'),
      JSON.stringify({ botName: 'Sprezzo', generatedAt: '2026-12-26T10:38:00Z', turns: transcript }, null, 2),
      'utf-8'
    );
  });
});
