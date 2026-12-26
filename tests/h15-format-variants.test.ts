import { describe, expect, it } from 'vitest';
import {
  assignStylistFormatVariant,
  formatCritiqueForTelegram,
  STYLIST_FORMAT_VARIANTS,
} from '@sprezzo/prompts';
import { TenantScopedRepo, type CritiqueVerdict, type LookRecord } from '@sprezzo/domain';
import { MockModelProvider, ProductAIGateway } from '@sprezzo/ai-gateway';
import { handleTelegramUpdate, type TelegramClient } from '../apps/api/src/telegram-bot.js';
import type { WorkerEnv } from '../apps/api/src/env.js';
import { createInMemoryR2, createSqliteD1 } from './helpers/sqlite-d1.js';

const SAMPLE_VERDICT: CritiqueVerdict = {
  status: 'complete',
  score: 8,
  confidence: 'high',
  comparison: 'Лучше предыдущего комплекта по посадке плеч.',
  whatWorks: 'Чистый силуэт пиджака и гармоничный контраст с белой рубашкой.',
  mainConstraint: { kind: 'hypothesis', text: 'Обувь смотрится чуть тяжеловато для лёгкой ткани брюк.' },
  actionableProbe: 'Попробуй заменить дерби на коричневые лоферы (SHOE-001).',
  anchorLookIds: ['look_prev'],
};

const BEFORE_LOOK: LookRecord = {
  lookId: 'look_prev',
  tenantId: 't1',
  createdAt: '2026-12-22T08:00:00Z',
  occasion: 'офис',
  status: 'complete',
  score: 7,
  review: SAMPLE_VERDICT,
  anchorLookIds: [],
  promptVersion: 'critique-2.0',
  overlayVersion: 0,
  photoIds: ['photo_prev'],
  itemIds: [],
};

describe('H-15 Iterative Stylist Response Format Exploration', () => {
  it('assigns sticky deterministic variants and respects explicit overrides', () => {
    const first = assignStylistFormatVariant('tenant-123');
    expect(assignStylistFormatVariant('tenant-123')).toBe(first);
    expect(assignStylistFormatVariant('tenant-123', 'concise')).toBe('concise');
    expect(assignStylistFormatVariant('tenant-123', 'visual_cue')).toBe('visual_cue');
    expect(assignStylistFormatVariant('tenant-123', 'invalid')).toBe(first);

    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) {
      seen.add(assignStylistFormatVariant(`cohort-user-${i}`));
    }
    expect(seen.size).toBe(STYLIST_FORMAT_VARIANTS.length);
  });

  it('renders structured, concise (action-first), and visual_cue formats across RU/EN/DE with Step 6 delta', () => {
    const structuredDe = formatCritiqueForTelegram(SAMPLE_VERDICT, { newlyAdded: ['JCKT-001: Sakko'] }, 'de', BEFORE_LOOK, 'structured');
    expect(structuredDe).toContain('7/10 → 8/10 (+1)');
    expect(structuredDe).toContain('Bewertung: 8/10');
    expect(structuredDe).toContain('Nächster Versuch:');

    const conciseRu = formatCritiqueForTelegram(SAMPLE_VERDICT, { newlyAdded: ['JCKT-001: Пиджак'] }, 'ru', BEFORE_LOOK, 'concise');
    const lines = conciseRu.split('\n');
    expect(lines[0]).toContain('7/10 → 8/10 (+1)');
    expect(lines[1]).toContain('Что попробовать: Попробуй заменить дерби');
    expect(conciseRu).toContain(SAMPLE_VERDICT.comparison);
    expect(conciseRu).not.toContain('(high)');
    expect(conciseRu).not.toContain('[hypothesis]');
    expect(conciseRu).not.toContain('JCKT-001');
    expect(conciseRu).not.toContain('SHOE-001');

    const visualEn = formatCritiqueForTelegram(SAMPLE_VERDICT, { matchedExisting: ['SHOE-001: Loafers'] }, 'en', BEFORE_LOOK, 'visual_cue');
    expect(visualEn).toContain('📊 Score: 8/10');
    expect(visualEn).toContain('✅ What works:');
    expect(visualEn).toContain('🎯 What to improve:');
    expect(visualEn).toContain('✨ Try next:');
    expect(visualEn).toContain('Loafers');
    expect(visualEn).not.toContain('SHOE-001');
  });

  it('wires H15_FORMAT_EXPERIMENT in Telegram bot and logs formatVariant telemetry', async () => {
    const db = createSqliteD1();
    const repo = new TenantScopedRepo(db);
    const gateway = new ProductAIGateway(new MockModelProvider(), repo);
    const media = createInMemoryR2();
    const sent: string[] = [];
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02, 0x11, 0x22, 0xff, 0xd9]);
    const tg: TelegramClient = {
      async sendMessage(_chatId, text) {
        sent.push(text);
      },
      async answerCallbackQuery() {},
      async downloadPhotoBytes() {
        return jpeg;
      },
    };
    const env: WorkerEnv = {
      DB: db,
      MEDIA: media,
      TELEGRAM_BOT_TOKEN: 'test-token',
      TELEGRAM_WEBHOOK_SECRET: 'test-secret',
      OPENAI_API_KEY: 'test-key',
      MEDIA_SIGNING_SECRET: 'media-secret',
      H15_FORMAT_EXPERIMENT: 'visual_cue',
    };

    await handleTelegramUpdate({
      update: { update_id: 1, callback_query: { id: 'cb1', from: { id: 901 }, data: 'consent:accept' } },
      env,
      repo,
      gateway,
      media,
      tg,
      nowIso: '2026-12-23T03:00:00Z',
    });
    await handleTelegramUpdate({
      update: {
        update_id: 2,
        message: {
          message_id: 2,
          from: { id: 901 },
          chat: { id: 901 },
          photo: [{ file_id: 'f_h15', width: 800, height: 1200, file_size: 1000 }],
          caption: 'office',
        },
      },
      env,
      repo,
      gateway,
      media,
      tg,
      nowIso: '2026-12-23T03:01:00Z',
    });

    expect(sent.some((t) => t.includes('📊') && t.includes('✅') && t.includes('✨'))).toBe(true);
    const events = await db
      .prepare("SELECT feature_flags_json FROM product_events WHERE event_name = 'first_feedback_or_look_completed'")
      .all<{ feature_flags_json: string }>();
    expect(events.results.some((r) => r.feature_flags_json.includes('"formatVariant":"visual_cue"'))).toBe(true);
  });
});
