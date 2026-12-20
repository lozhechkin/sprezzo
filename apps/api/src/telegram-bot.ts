import { BudgetKillSwitchError, type ProductAIGateway } from '@sprezzo/ai-gateway';
import {
  buildDeterministicTravelCapsule,
  buildHourlyPhotoBucket,
  buildWeeklyWardrobeDigest,
  sha256Hex,
  stripJpegExif,
  suggestDailyOutfits,
  type TenantScopedRepo,
} from '@sprezzo/domain';
import { formatCritiqueForTelegram } from '@sprezzo/prompts';
import type { MediaBucket, WorkerEnv } from './env.js';

export interface TelegramUpdate {
  update_id: number;
  message?: {
    message_id: number;
    from?: { id: number; first_name?: string };
    chat: { id: number };
    text?: string;
    caption?: string;
    photo?: Array<{ file_id: string; width: number; height: number; file_size?: number }>;
  };
  callback_query?: {
    id: string;
    from: { id: number };
    message?: { chat: { id: number }; message_id: number };
    data?: string;
  };
}

export interface TelegramClient {
  sendMessage(chatId: number, text: string, replyMarkup?: unknown): Promise<void>;
  answerCallbackQuery(callbackQueryId: string, text: string): Promise<void>;
  downloadPhotoBytes(fileId: string): Promise<Uint8Array>;
}

export function createLiveTelegramClient(botToken: string, fetchImpl: typeof fetch = fetch): TelegramClient {
  const api = `https://api.telegram.org/bot${botToken}`;
  return {
    async sendMessage(chatId, text, replyMarkup) {
      await fetchImpl(`${api}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text,
          reply_markup: replyMarkup,
        }),
      });
    },
    async answerCallbackQuery(callbackQueryId, text) {
      await fetchImpl(`${api}/answerCallbackQuery`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ callback_query_id: callbackQueryId, text }),
      });
    },
    async downloadPhotoBytes(fileId) {
      const fileRes = await fetchImpl(`${api}/getFile?file_id=${encodeURIComponent(fileId)}`);
      if (!fileRes.ok) throw new Error(`Telegram getFile failed: ${fileRes.status}`);
      const meta = (await fileRes.json()) as { result?: { file_path?: string } };
      const path = meta.result?.file_path;
      if (!path) throw new Error('Telegram file_path missing');
      const binRes = await fetchImpl(`https://api.telegram.org/file/bot${botToken}/${path}`);
      if (!binRes.ok) throw new Error(`Telegram file download failed: ${binRes.status}`);
      return new Uint8Array(await binRes.arrayBuffer());
    },
  };
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x4000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

const MAX_PHOTO_BYTES = 10 * 1024 * 1024; // 10 MiB

export async function handleTelegramUpdate(params: {
  update: TelegramUpdate;
  env: WorkerEnv;
  repo: TenantScopedRepo;
  gateway: ProductAIGateway;
  media: MediaBucket;
  tg: TelegramClient;
  nowIso?: string;
}): Promise<{ ok: true; action: string }> {
  const { update, env, repo, gateway, media, tg } = params;
  const nowIso = params.nowIso ?? new Date().toISOString();

  // 1) Handle 1-tap inline item confirmations
  if (update.callback_query?.data) {
    const tgUserId = update.callback_query.from.id;
    const tgHash = await sha256Hex(`tg:${tgUserId}`);
    const { tenant } = await repo.getOrCreateTenantByHash(tgHash, nowIso);
    const data = update.callback_query.data;

    if (data.startsWith('confirm:')) {
      const itemId = data.slice('confirm:'.length);
      const confirmed = await repo.confirmWardrobeItem(tenant.tenantId, itemId, nowIso);
      if (confirmed) {
        await repo.recordProductEvent({ tenantHash: tgHash, eventName: 'item_confirmed', nowIso });
        await tg.answerCallbackQuery(update.callback_query.id, 'Вещь подтверждена в гардеробе');
        return { ok: true, action: 'item_confirmed' };
      }
      await tg.answerCallbackQuery(update.callback_query.id, 'Вещь не найдена');
      return { ok: true, action: 'item_not_found' };
    }

    if (data.startsWith('fb:useful:')) {
      const lookId = data.slice('fb:useful:'.length);
      await repo.recordProductEvent({
        tenantHash: tgHash,
        eventName: 'probe_useful',
        featureFlags: { lookId },
        nowIso,
      });
      await tg.answerCallbackQuery(update.callback_query.id, 'Спасибо! Зафиксировал полезную пробу.');
      return { ok: true, action: 'feedback_probe_useful' };
    }

    if (data.startsWith('fb:wrong:')) {
      const lookId = data.slice('fb:wrong:'.length);
      await repo.recordProductEvent({
        tenantHash: tgHash,
        eventName: 'hallucination_flag',
        featureFlags: { lookId },
        nowIso,
      });
      await tg.answerCallbackQuery(
        update.callback_query.id,
        'Зафиксировал ошибку факта! Детали можно уточнить через /feedback <текст>'
      );
      return { ok: true, action: 'feedback_hallucination_flag' };
    }

    await tg.answerCallbackQuery(update.callback_query.id, 'Ок');
    return { ok: true, action: 'callback_noop' };
  }

  const msg = update.message;
  if (!msg || !msg.from) return { ok: true, action: 'ignored' };

  const chatId = msg.chat.id;
  const tgHash = await sha256Hex(`tg:${msg.from.id}`);
  const { tenant, isNew } = await repo.getOrCreateTenantByHash(tgHash, nowIso);
  const text = (msg.text ?? '').trim();
  const rawCmd = text.startsWith('/') ? (text.split(/\s+/)[0] ?? '') : '';
  const cmd = rawCmd ? rawCmd.toLowerCase().replace(/@[a-z0-9_]+$/i, '') : '';
  const cmdArgs = rawCmd ? text.slice(rawCmd.length).trim() : '';

  if (isNew && cmd !== '/start') {
    await repo.recordProductEvent({ tenantHash: tgHash, eventName: 'onboarding_started', nowIso });
  }

  // 2) Zero-chore /start onboarding (supports deep-links `/start <ref>` and `/start@bot`)
  if (cmd === '/start') {
    await repo.recordProductEvent({
      tenantHash: tgHash,
      eventName: 'onboarding_started',
      featureFlags: cmdArgs ? { ref: cmdArgs.slice(0, 48) } : undefined,
      nowIso,
    });
    const miniAppMarkup = env.MINIAPP_URL
      ? {
          inline_keyboard: [[{ text: 'Открыть мой гардероб', web_app: { url: env.MINIAPP_URL } }]],
        }
      : undefined;
    await tg.sendMessage(
      chatId,
      [
        'Привет! Я Sprezzo — честный AI-стилист и пассивный гардероб без анкет.',
        '',
        'Просто пришли утреннее селфи в полный рост (можно с подписью повода/погоды).',
        '• Через 15–30 секунд получишь честный разбор по протоколу «Критика 2.0» без лести.',
        '• Вещи сами добавятся в твой шкаф — подтвердишь в 1 тап.',
        '• Хочешь мягче, жёстче или конкретную эстетику («90-е», «sprezzatura»)? Просто напиши мне об этом в чат.',
        '',
        '🔒 Приватность по умолчанию: EXIF/GPS вырезаются до сохранения, без распознавания лиц, /delete_me удаляет всё в 1 клик.',
        'Команды: /outfit [повод] — образы из шкафа ($0), /capsule [дни повод] — капсула ($0), /digest — дайджест ($0), /style — твой стиль, /feedback — написать PO, /help — справка, /export — выгрузка, /delete_me — удаление.',
      ].join('\n'),
      miniAppMarkup
    );
    return { ok: true, action: 'start' };
  }

  // 3) 1-click export
  if (cmd === '/export') {
    const exported = await repo.exportTenantData(tenant.tenantId);
    await tg.sendMessage(
      chatId,
      `Экспорт готов: образов — ${exported.looks.length}, вещей — ${exported.wardrobe.length}. Полный JSON доступен во вкладке «Данные» в Mini App.`
    );
    return { ok: true, action: 'export' };
  }

  // 4) 1-click hard delete (D1 + R2)
  if (cmd === '/delete_me') {
    const { deletedR2Keys } = await repo.hardDeleteTenant(tenant.tenantId);
    if (deletedR2Keys.length > 0) {
      await media.delete(deletedR2Keys);
    }
    await tg.sendMessage(chatId, 'Все твои образы, гардероб, настройки стиля и фотографии полностью удалены.');
    return { ok: true, action: 'hard_deleted' };
  }

  // 4b) Tier 0 ($0) Daily Outfit suggestion from real passive wardrobe (Discovery H-01 / H-05)
  if (cmd === '/outfit') {
    const occasion = cmdArgs;
    const wardrobe = await repo.listWardrobe(tenant.tenantId);
    const plan = suggestDailyOutfits(wardrobe, occasion);
    await repo.recordProductEvent({ tenantHash: tgHash, eventName: 'outfit_requested', nowIso });
    if (plan.options.length === 0) {
      await tg.sendMessage(chatId, plan.note);
      return { ok: true, action: 'outfit_insufficient' };
    }
    const lines = [
      `Подборка из твоего реального шкафа${occasion ? ` (${occasion})` : ''}:`,
      '',
      ...plan.options.map(
        (opt) => `• ${opt.title}: ${opt.items.map((i) => `${i.code} ${i.title}`).join(' + ')}`
      ),
      '',
      plan.note,
    ];
    await tg.sendMessage(chatId, lines.join('\n'));
    return { ok: true, action: 'outfit_suggested' };
  }

  // 4c) Tier 0 ($0) Travel Capsule planner (Discovery H-05)
  if (cmd === '/capsule') {
    const rawArgs = cmdArgs;
    const daysMatch = rawArgs.match(/\b(\d{1,2})\b/);
    const days = daysMatch ? Number(daysMatch[1]) : 3;
    const occasion = rawArgs.replace(/\b\d{1,2}\b/, '').trim() || 'поездка';
    const rainyOrCold = /(дожд|холод|прохлад|осень|зим|ветер|rain|cold)/i.test(rawArgs);
    const wardrobe = await repo.listWardrobe(tenant.tenantId);
    const capsule = buildDeterministicTravelCapsule(wardrobe, { days, occasion, rainyOrCold });
    await repo.recordProductEvent({ tenantHash: tgHash, eventName: 'capsule_requested', nowIso });

    if (capsule.selectedItems.length === 0) {
      await tg.sendMessage(
        chatId,
        'В пассивном шкафу пока нет вещей для капсулы. Пришли 1–2 утренних селфи, и я соберу капсулу из твоих реальных вещей.'
      );
      return { ok: true, action: 'capsule_insufficient' };
    }

    const lines = [
      `Капсула на ${capsule.days} дн. (${capsule.occasion}, Tier 0 · $0):`,
      `Вещей в чемодан: ${capsule.selectedItems.length} — ${capsule.selectedItems.map((i) => `${i.code} ${i.title}`).join(', ')}`,
      '',
      ...capsule.dayPlans.map(
        (dp) => `День ${dp.day}: ${dp.items.map((i) => i.title).join(' + ') || dp.note}`
      ),
      ...(capsule.gaps.length > 0 ? ['', 'Пробелы шкафа:', ...capsule.gaps.map((g) => `• ${g}`)] : []),
    ];
    await tg.sendMessage(chatId, lines.join('\n'));
    return { ok: true, action: 'capsule_built' };
  }

  // 4d) Tier 0 ($0) Weekly Wardrobe Digest (Discovery H-07 — D7 Retention driver)
  if (cmd === '/digest') {
    const [wardrobe, looks] = await Promise.all([
      repo.listWardrobe(tenant.tenantId),
      repo.listLooks(tenant.tenantId, 30),
    ]);
    const digest = buildWeeklyWardrobeDigest(wardrobe, looks, nowIso);
    await repo.recordProductEvent({ tenantHash: tgHash, eventName: 'weekly_digest_viewed', nowIso });
    await tg.sendMessage(chatId, digest.summaryText);
    return { ok: true, action: 'digest_sent' };
  }

  // 4e) Tier 0 ($0) Active Style Overlay inspection & instant reset (/style, /style reset)
  if (cmd === '/style' || /^сброс(ь|ить)\s+стиль$/i.test(text)) {
    if ((cmd === '/style' && cmdArgs.toLowerCase() === 'reset') || /^сброс(ь|ить)\s+стиль$/i.test(text)) {
      await repo.resetStyleOverlay(tenant.tenantId);
      await repo.recordProductEvent({ tenantHash: tgHash, eventName: 'style_overlay_reset', nowIso });
      await tg.sendMessage(
        chatId,
        'Стилевой слой сброшен к базовому протоколу «Критика 2.0» (прямой честный тон, средняя строгость).'
      );
      return { ok: true, action: 'style_reset' };
    }

    const overlay = await repo.getStyleOverlay(tenant.tenantId);
    if (!overlay) {
      await tg.sendMessage(
        chatId,
        [
          'Активный режим: базовая «Критика 2.0» (прямой честный тон, средняя строгость, без лести).',
          '',
          'Чтобы настроить под себя, просто напиши обычным сообщением в чат:',
          '• «смягчи тон, говори бережнее»',
          '• «будь ещё критичнее»',
          '• «мой ориентир — sprezzatura» или «хочу эстетику 90-х»',
          '• «сбрось стиль» (или /style reset) — вернуть базовый режим.',
        ].join('\n')
      );
      return { ok: true, action: 'style_shown_default' };
    }

    const r = overlay.compiledRules;
    const lines = [
      `Активный стилевой слой (v${overlay.version}):`,
      `• Тон: ${r.tone} (строгость: ${r.strictness})`,
      r.targetAesthetic ? `• Ориентир: ${r.targetAesthetic}` : null,
      r.hardPreferences.length > 0 ? `• Жёсткие предпочтения: ${r.hardPreferences.join('; ')}` : null,
      r.customRules.length > 0 ? `• Свои правила: ${r.customRules.slice(-4).join('; ')}` : null,
      '',
      'Напиши новое пожелание текстом в чат, чтобы дополнить слой, или /style reset для сброса к «Критике 2.0».',
    ].filter(Boolean);
    await tg.sendMessage(chatId, lines.join('\n'));
    return { ok: true, action: 'style_shown_custom' };
  }

  // 4f) Tier 0 ($0) Quick Help (/help)
  if (cmd === '/help') {
    await tg.sendMessage(
      chatId,
      [
        'Sprezzo — справка по командам:',
        '',
        '📸 Отправь фото в полный рост (с подписью повода/погоды) — получишь честный разбор и пополнение пассивного шкафа.',
        '💬 Напиши любое текстовое пожелание — обновишь тон или эстетику разборов (например, «смягчи тон» или «ориентир — minimal»).',
        '',
        'Бесплатные команды из твоего шкафа ($0 API):',
        '• /outfit [повод] — 2–3 готовых образа из твоих вещей',
        '• /capsule [дни повод] — капсула в поездку (например, /capsule 3 командировка дождь)',
        '• /digest — дайджест гардероба за 7 дней и «забытые» вещи',
        '• /style — посмотреть текущие настройки стиля (/style reset — сброс)',
        '• /feedback <текст> — отправить идею, баг или отзыв напрямую продуктовому агенту (анонимно)',
        '',
        'Приватность и данные:',
        '• /export — выгрузка данных (JSON в Mini App)',
        '• /delete_me — полное удаление фото, образов и гардероба (D1 + R2)',
      ].join('\n')
    );
    return { ok: true, action: 'help_sent' };
  }

  // 4g) Tier 0 ($0) Direct-to-PO anonymized feedback (/feedback <text>)
  if (cmd === '/feedback') {
    const feedbackBody = cmdArgs;
    if (!feedbackBody) {
      await tg.sendMessage(
        chatId,
        [
          'Напиши отзыв, идею или описание бага одним сообщением после команды, например:',
          '/feedback не узнал мою куртку из прошлого фото',
          '',
          'Сообщение уйдёт напрямую продуктовому агенту Sprezzo — анонимно, без привязки к твоим фото и контактам ($0).',
        ].join('\n')
      );
      return { ok: true, action: 'feedback_prompted' };
    }

    const dayPrefix = nowIso.slice(0, 10);
    const dayExpiresIso = new Date(Date.parse(`${dayPrefix}T00:00:00Z`) + 24 * 3600_000).toISOString();
    const fbRate = await repo.checkAndConsumeRateLimit({
      tenantId: tenant.tenantId,
      bucketKey: `feedback_day:${dayPrefix}`,
      limit: 10,
      expiresAtIso: dayExpiresIso,
    });
    if (!fbRate.allowed) {
      await tg.sendMessage(chatId, 'Дневной лимит сообщений в /feedback (10/день) исчерпан. Попробуй снова завтра.');
      return { ok: true, action: 'feedback_rate_limit_reached' };
    }

    await repo.recordUserFeedback({
      tenantId: tenant.tenantId,
      tenantHash: tgHash,
      message: feedbackBody,
      category: 'general',
      nowIso,
    });
    await repo.recordProductEvent({ tenantHash: tgHash, eventName: 'feedback_submitted', nowIso });
    await tg.sendMessage(
      chatId,
      'Спасибо! Передал напрямую продуктовому агенту Sprezzo (анонимно, без привязки к твоим фото и контактам).'
    );
    return { ok: true, action: 'feedback_submitted' };
  }

  // 5) Morning selfie photo flow (Zero-EXIF + SHA-256 dedup + 3-Tier Gateway)
  if (msg.photo && msg.photo.length > 0) {
    const bestPhoto = msg.photo[msg.photo.length - 1]!;
    if (bestPhoto.file_size && bestPhoto.file_size > MAX_PHOTO_BYTES) {
      await tg.sendMessage(chatId, 'Фото слишком большое (>10 МБ). Пришли, пожалуйста, обычный кадр.');
      return { ok: true, action: 'photo_too_large' };
    }

    const monthlyCount = await repo.countMonthlyLooks(tenant.tenantId, nowIso.slice(0, 7));
    if (monthlyCount >= tenant.monthlyLookLimit) {
      await tg.sendMessage(
        chatId,
        `Месячный бета-лимит разборов (${tenant.monthlyLookLimit}) исчерпан. Гардероб и история в Mini App полностью доступны.`
      );
      return { ok: true, action: 'monthly_limit_reached' };
    }

    const rawBytes = await tg.downloadPhotoBytes(bestPhoto.file_id);
    const cleanBytes = stripJpegExif(rawBytes);
    const sha = await sha256Hex(cleanBytes);

    // SHA-256 Idempotency dedup ($0 on repeat upload, never burns hourly/monthly quota!)
    const duplicate = await repo.findPhotoBySha256(tenant.tenantId, sha);
    if (duplicate) {
      const existingLook = await repo.getLook(tenant.tenantId, duplicate.lookId);
      if (existingLook) {
        await tg.sendMessage(
          chatId,
          `Этот кадр уже разобран ранее (повторный вызов AI не тратил лимит):\n\n${formatCritiqueForTelegram(existingLook.review, [])}`
        );
        return { ok: true, action: 'photo_dedup_hit' };
      }
    }

    // Hourly anti-abuse rate limit (Constitution §2.3: default 5 photos/hour)
    const hourlyLimit = Math.max(1, Number(env.HOURLY_PHOTO_LIMIT ?? 5));
    const { bucketKey, expiresAtIso } = buildHourlyPhotoBucket(nowIso);
    const rate = await repo.checkAndConsumeRateLimit({
      tenantId: tenant.tenantId,
      bucketKey,
      limit: hourlyLimit,
      expiresAtIso,
    });
    if (!rate.allowed) {
      await repo.recordProductEvent({
        tenantHash: tgHash,
        eventName: 'rate_limit_hit',
        featureFlags: { bucket: 'hourly_photo', limit: rate.limit, currentCount: rate.currentCount },
        nowIso,
      });
      await tg.sendMessage(
        chatId,
        `Сработал защитный лимит: не более ${rate.limit} новых фото в час. Попробуй снова в следующем часе — гардероб, /outfit, /capsule и /digest доступны без ограничений ($0).`
      );
      return { ok: true, action: 'hourly_rate_limit_reached' };
    }

    const r2Key = `tenants/${tenant.tenantId}/photos/${sha.slice(0, 24)}.jpg`;
    await media.put(r2Key, cleanBytes, { httpMetadata: { contentType: 'image/jpeg' } });

    const [wardrobe, recentLooks, overlay] = await Promise.all([
      repo.listWardrobe(tenant.tenantId),
      repo.listLooks(tenant.tenantId, 5),
      repo.getStyleOverlay(tenant.tenantId),
    ]);

    const sessionId = `ses_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    try {
      const analysis = await gateway.analyzeMorningSelfie({
        tenantHash: tgHash,
        sessionId,
        imageBase64Jpeg: bytesToBase64(cleanBytes),
        occasion: (msg.caption ?? '').trim(),
        wardrobe,
        recentLooks,
        overlay: overlay?.compiledRules ?? null,
        nowIso,
      });

      const saved = await repo.saveLookWithPhotoAndItems({
        tenantId: tenant.tenantId,
        occasion: (msg.caption ?? '').trim(),
        verdict: analysis.verdict,
        promptVersion: analysis.promptVersion,
        overlayVersion: overlay?.version ?? 0,
        photo: { r2Key, sha256: sha, width: bestPhoto.width, height: bestPhoto.height },
        detectedGarments: analysis.detectedGarments,
        nowIso,
      });

      await repo.recordProductEvent({
        tenantHash: tgHash,
        eventName: 'first_feedback_or_look_completed',
        promptVersion: analysis.promptVersion,
        nowIso,
      });

      const unconfirmed = saved.items.filter((i) => !i.confirmedByUser);
      const inlineKeyboard: Array<Array<{ text: string; callback_data?: string; web_app?: { url: string } }>> = unconfirmed
        .slice(0, 4)
        .map((item) => [
          { text: `✓ Подтвердить: ${item.code} ${item.title.slice(0, 28)}`, callback_data: `confirm:${item.itemId}` },
        ]);
      inlineKeyboard.push([
        { text: '👍 Полезно', callback_data: `fb:useful:${saved.look.lookId}` },
        { text: '⚠️ Ошибка факта', callback_data: `fb:wrong:${saved.look.lookId}` },
      ]);
      if (env.MINIAPP_URL) {
        inlineKeyboard.push([{ text: 'Открыть гардероб', web_app: { url: env.MINIAPP_URL } }]);
      }

      const privacyReceipt =
        recentLooks.length === 0
          ? '\n\n🔒 Privacy receipt: EXIF/GPS вырезан на лету до сохранения • без распознавания лиц • /delete_me удаляет всё в 1 клик.'
          : '';
      const newlyAdded = saved.items
        .filter((i) => !i.confirmedByUser && i.wearCount <= 1)
        .map((i) => `${i.code}: ${i.title}`);
      const matchedExisting = saved.items
        .filter((i) => i.confirmedByUser || i.wearCount > 1)
        .map((i) => `${i.code}: ${i.title}`);
      const replyText =
        formatCritiqueForTelegram(analysis.verdict, { newlyAdded, matchedExisting }) + privacyReceipt;
      await tg.sendMessage(chatId, replyText, inlineKeyboard.length > 0 ? { inline_keyboard: inlineKeyboard } : undefined);
      return { ok: true, action: 'look_analyzed' };
    } catch (err) {
      if (err instanceof BudgetKillSwitchError) {
        await tg.sendMessage(
          chatId,
          'Месячный бюджет AI-разборов бета-стенда временно на паузе (сработал защитный лимит). Твой гардероб и история в Mini App полностью доступны.'
        );
        return { ok: true, action: 'budget_kill_switch' };
      }
      const rawMsg = err instanceof Error ? err.message : String(err);
      const safeMsg = rawMsg
        .replace(/sk-[A-Za-z0-9_-]+/g, '[REDACTED]')
        .replace(/AIza[A-Za-z0-9_-]+/g, '[REDACTED]')
        .slice(0, 220);
      console.error('PHOTO_FLOW_ERROR', safeMsg);
      await repo.recordProductEvent({
        tenantHash: tgHash,
        eventName: 'photo_error',
        featureFlags: { error: safeMsg },
        nowIso,
      });
      await tg.sendMessage(
        chatId,
        `Не удалось разобрать фото (${safeMsg.slice(0, 140)}). Попробуй ещё раз чуть позже — ошибка зафиксирована в диагностике.`
      );
      return { ok: true, action: 'photo_error' };
    }
  }

  // 6) Natural-language style & tone customization (Layer 2 user_style_overlay)
  if (text.length > 0 && !text.startsWith('/')) {
    const existing = await repo.getStyleOverlay(tenant.tenantId);
    const sessionId = `ovr_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    const compiled = await gateway.compileUserStyleOverlay({
      tenantHash: tgHash,
      sessionId,
      currentRules: existing?.compiledRules ?? null,
      instruction: text,
      nowIso,
    });
    const savedOverlay = await repo.upsertStyleOverlay(tenant.tenantId, text, compiled.rules, nowIso);
    await repo.recordProductEvent({ tenantHash: tgHash, eventName: 'style_overlay_updated', nowIso });

    await tg.sendMessage(
      chatId,
      [
        `Стилевой слой обновлён (v${savedOverlay.version}):`,
        `• Тон: ${savedOverlay.compiledRules.tone} (строгость: ${savedOverlay.compiledRules.strictness})`,
        savedOverlay.compiledRules.targetAesthetic ? `• Ориентир: ${savedOverlay.compiledRules.targetAesthetic}` : null,
        '',
        'Следующий разбор автоматически учтёт это правило. Сбросить к базовой «Критике 2.0» можно в Mini App или фразой «сбрось стиль».',
      ]
        .filter(Boolean)
        .join('\n')
    );
    return { ok: true, action: 'overlay_updated' };
  }

  return { ok: true, action: 'noop' };
}
