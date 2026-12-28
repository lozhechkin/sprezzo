import { BudgetKillSwitchError, UserQuotaExceededError, type ProductAIGateway } from '@sprezzo/ai-gateway';
import {
  buildDeterministicTravelCapsule,
  buildHourlyPhotoBucket,
  buildWeeklyWardrobeDigest,
  getLegalDocument,
  LEGAL_VERSION,
  normalizeLocale,
  sha256Hex,
  stripJpegExif,
  suggestDailyOutfits,
  type LegalDocumentKind,
  type Locale,
  type TenantScopedRepo,
} from '@sprezzo/domain';
import {
  assignStylistFormatVariant,
  doesCritiqueMatchLocale,
  formatCritiqueForTelegram,
  isCritiqueFormatVariant,
  type CritiqueFormatVariant,
} from '@sprezzo/prompts';
import type { MediaBucket, WorkerEnv } from './env.js';
import { getBotMessages } from './i18n.js';

export interface TelegramUpdate {
  update_id: number;
  message?: {
    message_id: number;
    from?: { id: number; first_name?: string; language_code?: string };
    chat: { id: number };
    text?: string;
    caption?: string;
    photo?: Array<{ file_id: string; width: number; height: number; file_size?: number }>;
  };
  callback_query?: {
    id: string;
    from: { id: number; language_code?: string };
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

export function isAdminTelegramUser(userId: number, env: WorkerEnv): boolean {
  const raw = env.ADMIN_TELEGRAM_USER_IDS?.trim();
  if (!raw) return false;
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .includes(String(userId));
}

export async function resolveTargetHash(identifier: string): Promise<string> {
  const trimmed = identifier.trim();
  if (/^\d+$/.test(trimmed)) {
    return sha256Hex(`tg:${trimmed}`);
  }
  return trimmed.toLowerCase();
}

function buildLanguageKeyboard() {
  return {
    inline_keyboard: [
      [
        { text: '🇷🇺 Русский', callback_data: 'lang:ru' },
        { text: '🇬🇧 English', callback_data: 'lang:en' },
        { text: '🇩🇪 Deutsch', callback_data: 'lang:de' },
      ],
    ],
  };
}

function buildLegalKeyboard(locale: Locale, accepted: boolean) {
  const m = getBotMessages(locale);
  const rows: Array<Array<{ text: string; callback_data: string }>> = [
    [
      { text: 'EULA', callback_data: 'legal:eula' },
      { text: 'Terms', callback_data: 'legal:terms' },
    ],
    [
      { text: 'Privacy', callback_data: 'legal:privacy' },
      { text: 'AI Disclaimer', callback_data: 'legal:disclaimer' },
    ],
  ];
  if (!accepted) {
    rows.push([{ text: m.acceptLegalBtn, callback_data: 'consent:accept' }]);
  }
  return { inline_keyboard: rows };
}

function buildInviteDeepLink(botUsername: string | undefined, code: string): string | null {
  const clean = botUsername?.trim().replace(/^@/, '');
  if (!clean) return null;
  return `https://t.me/${clean}?start=${encodeURIComponent(code)}`;
}

export function detectNaturalLanguageSwitch(text: string): Locale | null {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 80 || trimmed.startsWith('/')) return null;
  if (
    /^(?:(?:переключи(?:сь)?|перейди|говори|отвечай|пиши|смени(?:\s+язык)?|поменяй(?:\s+язык)?|давай|можно|пожалуйста)\s+)*(?:по-?русски|на\s+русск(?:ий|ом)(?:\s+язык(?:е)?)?|русский(?:\s+язык)?)(?:\s+пожалуйста)?\s*[.!?]*$/i.test(
      trimmed
    ) ||
    /(?:switch|change|speak|reply|write|talk)\s+(?:to\s+|in\s+)?russian\b/i.test(trimmed) ||
    /(?:auf\s+russisch|sprich\s+russisch)/i.test(trimmed)
  ) {
    return 'ru';
  }
  if (
    /^(?:(?:switch|change(?:\s+language)?|speak|reply|write|talk|use|please)\s+)*(?:to\s+|in\s+)?english(?:\s+please)?\s*[.!?]*$/i.test(
      trimmed
    ) ||
    /(?:переключи(?:сь)?|перейди|говори|отвечай|пиши|смени(?:\s+язык)?|поменяй(?:\s+язык)?)\s+(?:на\s+английск(?:ий|ом)|по-?английски)/i.test(
      trimmed
    ) ||
    /(?:auf\s+englisch|sprich\s+englisch)/i.test(trimmed)
  ) {
    return 'en';
  }
  if (
    /^(?:(?:wechsel(?:e)?|sprich|antworte|schreib(?:e)?|bitte)\s+)*(?:auf\s+)?deutsch(?:\s+bitte)?\s*[.!?]*$/i.test(trimmed) ||
    /(?:switch|change|speak|reply|write)\s+(?:to\s+|in\s+)?german\b/i.test(trimmed) ||
    /(?:переключи(?:сь)?|перейди|говори|отвечай|пиши|смени(?:\s+язык)?|поменяй(?:\s+язык)?)\s+(?:на\s+немецк(?:ий|ом)|по-?немецки)/i.test(
      trimmed
    )
  ) {
    return 'de';
  }
  return null;
}

export type FreeTextIntent = 'outfit_request' | 'greeting' | 'question' | 'style_instruction' | 'unknown';

/**
 * Classifies free-form user messages so greetings, questions, and outfit requests
 * NEVER accidentally overwrite long-term style preferences (Cold-Start UX Gate).
 */
export function classifyFreeTextIntent(text: string): FreeTextIntent {
  const trimmed = text.trim();
  if (!trimmed) return 'unknown';

  // Explicit outfit / what-to-wear request
  if (
    /(?:что\s+(?:мне\s+)?надеть|подбери\s+образ|собери\s+образ|образ\s+на\s+сегодня|образ\s+на\s+завтра|what\s+(?:should|can)\s+i\s+wear|pick\s+an?\s+outfit|suggest\s+an?\s+outfit|outfit\s+for\s+today|was\s+soll\s+ich\s+anziehen|outfit\s+für\s+heute)/i.test(
      trimmed
    )
  ) {
    return 'outfit_request';
  }

  // Pure greeting
  if (
    /^(?:привет|здравствуй(?:те)?|добрый\s+(?:день|утро|вечер)|доброе\s+утро|хай|салют|hi|hello|hey|good\s+(?:morning|afternoon|evening)|hallo|moin|guten\s+(?:tag|morgen|abend))[!.,\s]*$/i.test(
      trimmed
    )
  ) {
    return 'greeting';
  }

  // Explicit tone / style preference update (ONLY these touch user_style_overlay)
  if (
    /(?:смягч|мягче|бережне|жёстч|жестч|строж|критичн|пожестче|помягче|ориентир|эстетик|минимализм|sprezzatura|олд\s*мани|old\s*money|90-?[ехx]|стиль\s+(?:более|чуть|менее|—|-)|тон\s+(?:более|чуть|менее|—|-)|(?:всегда|пожалуйста)\s+(?:будь|пиши|отвечай)|soften|gentler|stricter|harsher|softer|target\s+aesthetic|more\s+critical|less\s+strict|be\s+(?:more|less)\s+(?:direct|gentle|strict|honest)|always\s+(?:be|focus)|sanfter|freundlicher|strenger|kritischer|stilziel|minimalismus)/i.test(
      trimmed
    )
  ) {
    return 'style_instruction';
  }

  // Questions about the outfit or styling
  if (
    trimmed.includes('?') ||
    /^(?:а\s+)?(?:как|какие|какой|какую|почему|зачем|что|где|можно|стоит\s+ли|лучше|what|which|how|why|can\s+i|should\s+i|would|could|wie|welche|welcher|warum|was|soll\s+ich|kann\s+ich)\b/i.test(
      trimmed
    )
  ) {
    return 'question';
  }

  return 'unknown';
}

function buildNextStepKeyboard(
  locale: Locale,
  miniAppUrl: string | undefined,
  lastLookId?: string | null
) {
  const m = getBotMessages(locale);
  const rows: Array<Array<{ text: string; callback_data?: string; web_app?: { url: string } }>> = [];
  if (lastLookId) {
    rows.push([{ text: m.afterCheckBtn, callback_data: `followup:${lastLookId}` }]);
  }
  rows.push([
    { text: m.quickOutfitBtn, callback_data: 'action:outfit' },
    { text: m.quickDigestBtn, callback_data: 'action:digest' },
  ]);
  if (miniAppUrl) {
    rows.push([{ text: m.openWardrobeBtn, web_app: { url: miniAppUrl } }]);
  }
  return { inline_keyboard: rows };
}

const MAX_PHOTO_BYTES = 10 * 1024 * 1024; // 10 MiB

function resolveH15FormatVariant(env: WorkerEnv, tenantHash: string): CritiqueFormatVariant {
  const raw = String(env.H15_FORMAT_EXPERIMENT ?? '').trim().toLowerCase();
  if (isCritiqueFormatVariant(raw)) return raw;
  return raw === 'true' ? assignStylistFormatVariant(tenantHash) : 'structured';
}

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

  async function processOutfitPhoto(photoParams: {
    chatId: number;
    tgHash: string;
    tenant: Awaited<ReturnType<TenantScopedRepo['getOrCreateTenantByHash']>>['tenant'];
    fileId: string;
    width: number;
    height: number;
    fileSize?: number;
    caption: string;
  }): Promise<{ ok: true; action: string }> {
    const { chatId, tgHash, tenant, fileId, width, height, fileSize, caption } = photoParams;
    const m = getBotMessages(tenant.locale);

    if (fileSize && fileSize > MAX_PHOTO_BYTES) {
      await tg.sendMessage(chatId, m.photoTooLarge);
      return { ok: true, action: 'photo_too_large' };
    }

    const monthlyCount = await repo.countMonthlyLooks(tenant.tenantId, nowIso.slice(0, 7));
    if (monthlyCount >= tenant.monthlyLookLimit) {
      await tg.sendMessage(chatId, m.monthlyLimitReached(tenant.monthlyLookLimit));
      return { ok: true, action: 'monthly_limit_reached' };
    }

    const rawBytes = await tg.downloadPhotoBytes(fileId);
    const cleanBytes = stripJpegExif(rawBytes);
    const sha = await sha256Hex(cleanBytes);

    // SHA-256 Idempotency dedup ($0 on repeat upload), ONLY when cached critique matches user's current locale!
    const duplicate = await repo.findPhotoBySha256(tenant.tenantId, sha);
    if (duplicate) {
      const existingLook = await repo.getLook(tenant.tenantId, duplicate.lookId);
      if (existingLook && doesCritiqueMatchLocale(existingLook.review, tenant.locale)) {
        const dedupVariant = resolveH15FormatVariant(env, tgHash);
        await tg.sendMessage(
          chatId,
          `${m.dedupNotice}\n\n${formatCritiqueForTelegram(existingLook.review, [], tenant.locale, null, dedupVariant)}`
        );
        return { ok: true, action: 'photo_dedup_hit' };
      }
    }

    // Hard per-user anti-abuse check BEFORE consuming hourly bucket or uploading to R2
    try {
      await gateway.assertUserWithinHardLimits(tgHash, nowIso);
    } catch (err) {
      if (err instanceof UserQuotaExceededError) {
        await repo.recordProductEvent({
          tenantHash: tgHash,
          eventName: 'user_quota_exceeded',
          featureFlags: { metric: err.metric, current: err.current, limit: err.limit },
          nowIso,
        });
        await tg.sendMessage(chatId, m.userQuotaExceeded(err.metric));
        return { ok: true, action: 'user_quota_exceeded' };
      }
      throw err;
    }

    // Hourly anti-abuse rate limit (default 5 photos/hour)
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
      await tg.sendMessage(chatId, m.hourlyRateLimited(rate.limit));
      return { ok: true, action: 'hourly_rate_limit_reached' };
    }

    const r2Key = `tenants/${tenant.tenantId}/photos/${sha.slice(0, 24)}.jpg`;
    await media.put(r2Key, cleanBytes, { httpMetadata: { contentType: 'image/jpeg' } });

    const [wardrobe, recentLooks, overlay, beforeLook] = await Promise.all([
      repo.listWardrobe(tenant.tenantId),
      repo.listLooks(tenant.tenantId, 5),
      repo.getStyleOverlay(tenant.tenantId),
      repo.consumePendingFollowUpLook(tenant.tenantId, nowIso),
    ]);
    const effectiveOccasion = caption.trim() || beforeLook?.occasion || '';

    const sessionId = `ses_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    try {
      const analysis = await gateway.analyzeMorningSelfie({
        tenantHash: tgHash,
        sessionId,
        imageBase64Jpeg: bytesToBase64(cleanBytes),
        occasion: effectiveOccasion,
        wardrobe,
        recentLooks,
        overlay: overlay?.compiledRules ?? null,
        locale: tenant.locale,
        beforeLook,
        nowIso,
      });

      const saved = await repo.saveLookWithPhotoAndItems({
        tenantId: tenant.tenantId,
        occasion: effectiveOccasion,
        verdict: analysis.verdict,
        promptVersion: analysis.promptVersion,
        overlayVersion: overlay?.version ?? 0,
        photo: { r2Key, sha256: sha, width, height },
        detectedGarments: analysis.detectedGarments,
        nowIso,
      });

      const formatVariant = resolveH15FormatVariant(env, tgHash);

      await repo.recordProductEvent({
        tenantHash: tgHash,
        eventName: 'first_feedback_or_look_completed',
        promptVersion: analysis.promptVersion,
        featureFlags: {
          locale: tenant.locale,
          formatVariant,
          lookId: saved.look.lookId,
          ...(beforeLook ? { afterCheckOf: beforeLook.lookId } : {}),
        },
        nowIso,
      });

      if (beforeLook) {
        const scoreDelta =
          beforeLook.score !== null && analysis.verdict.score !== null
            ? analysis.verdict.score - beforeLook.score
            : null;
        await repo.recordProductEvent({
          tenantHash: tgHash,
          eventName: 'after_check_completed',
          promptVersion: analysis.promptVersion,
          featureFlags: {
            beforeLookId: beforeLook.lookId,
            afterLookId: saved.look.lookId,
            beforeScore: beforeLook.score,
            afterScore: analysis.verdict.score,
            scoreDelta,
            locale: tenant.locale,
            formatVariant,
          },
          nowIso,
        });
      }

      const unconfirmed = saved.items.filter((i) => !i.confirmedByUser);
      const inlineKeyboard: Array<Array<{ text: string; callback_data?: string; web_app?: { url: string } }>> = unconfirmed
        .slice(0, 4)
        .map((item) => [
          { text: m.confirmItemBtn(item.code, item.title), callback_data: `confirm:${item.itemId}` },
        ]);
      if (beforeLook) {
        inlineKeyboard.push([
          { text: m.improvedBtn, callback_data: `fb:improved:${saved.look.lookId}` },
          { text: m.sameBtn, callback_data: `fb:same:${saved.look.lookId}` },
        ]);
      }
      inlineKeyboard.push([{ text: m.afterCheckBtn, callback_data: `followup:${saved.look.lookId}` }]);
      inlineKeyboard.push([
        { text: m.usefulBtn, callback_data: `fb:useful:${saved.look.lookId}` },
        { text: m.wrongFactBtn, callback_data: `fb:wrong:${saved.look.lookId}` },
      ]);
      if (env.MINIAPP_URL) {
        inlineKeyboard.push([{ text: m.openWardrobeBtn, web_app: { url: env.MINIAPP_URL } }]);
      }

      const privacyReceipt = recentLooks.length === 0 ? m.privacyReceipt : '';
      const newlyAdded = saved.items
        .filter((i) => !i.confirmedByUser && i.wearCount <= 1)
        .map((i) => i.title);
      const matchedExisting = saved.items
        .filter((i) => i.confirmedByUser || i.wearCount > 1)
        .map((i) => i.title);
      const replyText =
        formatCritiqueForTelegram(analysis.verdict, { newlyAdded, matchedExisting }, tenant.locale, beforeLook, formatVariant) +
        privacyReceipt;
      await tg.sendMessage(chatId, replyText, inlineKeyboard.length > 0 ? { inline_keyboard: inlineKeyboard } : undefined);
      return { ok: true, action: beforeLook ? 'look_after_check_analyzed' : 'look_analyzed' };
    } catch (err) {
      if (err instanceof BudgetKillSwitchError) {
        await tg.sendMessage(chatId, m.budgetKillSwitch);
        return { ok: true, action: 'budget_kill_switch' };
      }
      if (err instanceof UserQuotaExceededError) {
        await repo.recordProductEvent({
          tenantHash: tgHash,
          eventName: 'user_quota_exceeded',
          featureFlags: { metric: err.metric, current: err.current, limit: err.limit },
          nowIso,
        });
        await tg.sendMessage(chatId, m.userQuotaExceeded(err.metric));
        return { ok: true, action: 'user_quota_exceeded' };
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
      await tg.sendMessage(chatId, m.photoError(safeMsg.slice(0, 140)));
      return { ok: true, action: 'photo_error' };
    }
  }

  // 1) Handle inline button callbacks (confirmations, feedback, language, legal consent, invites)
  if (update.callback_query?.data) {
    const tgUserId = update.callback_query.from.id;
    const tgHash = await sha256Hex(`tg:${tgUserId}`);
    const ban = await repo.isUserBanned(tgHash);
    if (ban.banned) {
      const m = getBotMessages(normalizeLocale(update.callback_query.from.language_code, 'ru'));
      await tg.answerCallbackQuery(update.callback_query.id, m.bannedNotice);
      return { ok: true, action: 'user_banned' };
    }

    const { tenant } = await repo.getOrCreateTenantByHash(tgHash, nowIso, update.callback_query.from.language_code);
    if (tenant.tgUserIdHash !== tgHash) {
      const primaryBan = await repo.isUserBanned(tenant.tgUserIdHash);
      if (primaryBan.banned) {
        const mBanned = getBotMessages(tenant.locale);
        await tg.answerCallbackQuery(update.callback_query.id, mBanned.bannedNotice);
        return { ok: true, action: 'user_banned' };
      }
    }
    const m = getBotMessages(tenant.locale);
    const data = update.callback_query.data;
    const cbChatId = update.callback_query.message?.chat.id;

    if (data.startsWith('lang:')) {
      const targetLocale = normalizeLocale(data.slice('lang:'.length), tenant.locale);
      await repo.setTenantLocale(tenant.tenantId, targetLocale, true);
      const nextMsg = getBotMessages(targetLocale);
      await tg.answerCallbackQuery(update.callback_query.id, nextMsg.languageName);
      if (cbChatId) {
        const recent = await repo.listLooks(tenant.tenantId, 1);
        await tg.sendMessage(
          cbChatId,
          nextMsg.langUpdated,
          buildNextStepKeyboard(targetLocale, env.MINIAPP_URL, recent[0]?.lookId)
        );
      }
      return { ok: true, action: 'locale_updated' };
    }

    if (data === 'action:outfit') {
      const wardrobe = await repo.listWardrobe(tenant.tenantId);
      const plan = suggestDailyOutfits(wardrobe, '', tenant.locale);
      await repo.recordProductEvent({ tenantHash: tgHash, eventName: 'outfit_requested', nowIso });
      await tg.answerCallbackQuery(update.callback_query.id, m.okAck);
      if (cbChatId) {
        const textOut =
          plan.options.length === 0
            ? plan.note
            : [
                m.outfitHeader(''),
                '',
                ...plan.options.map((opt) => `• ${opt.title}: ${opt.items.map((i) => i.title).join(' + ')}`),
                '',
                plan.note,
              ].join('\n');
        await tg.sendMessage(cbChatId, textOut, buildNextStepKeyboard(tenant.locale, env.MINIAPP_URL));
      }
      return { ok: true, action: 'outfit_suggested' };
    }

    if (data === 'action:digest') {
      const [wardrobe, looks] = await Promise.all([
        repo.listWardrobe(tenant.tenantId),
        repo.listLooks(tenant.tenantId, 30),
      ]);
      const digest = buildWeeklyWardrobeDigest(wardrobe, looks, nowIso, tenant.locale);
      await repo.recordProductEvent({ tenantHash: tgHash, eventName: 'weekly_digest_viewed', nowIso });
      await tg.answerCallbackQuery(update.callback_query.id, m.okAck);
      if (cbChatId) {
        await tg.sendMessage(cbChatId, digest.summaryText, buildNextStepKeyboard(tenant.locale, env.MINIAPP_URL));
      }
      return { ok: true, action: 'digest_sent' };
    }

    if (data === 'consent:accept') {
      await repo.acceptLegalConsent(tenant.tenantId, LEGAL_VERSION, nowIso);
      await repo.recordProductEvent({
        tenantHash: tgHash,
        eventName: 'legal_consent_accepted',
        featureFlags: { version: LEGAL_VERSION, locale: tenant.locale },
        nowIso,
      });
      await tg.answerCallbackQuery(update.callback_query.id, m.okAck);
      const pendingPhoto = cbChatId ? await repo.consumePendingConsentPhoto(tenant.tenantId, nowIso) : null;
      if (cbChatId && pendingPhoto) {
        await tg.sendMessage(cbChatId, m.consentAcceptedAnalyzing);
        await processOutfitPhoto({
          chatId: cbChatId,
          tgHash,
          tenant,
          fileId: pendingPhoto.fileId,
          width: pendingPhoto.width,
          height: pendingPhoto.height,
          fileSize: pendingPhoto.fileSize,
          caption: pendingPhoto.caption,
        });
        return { ok: true, action: 'legal_consent_accepted_and_analyzed' };
      }
      if (cbChatId) {
        await tg.sendMessage(cbChatId, m.consentAccepted);
      }
      return { ok: true, action: 'legal_consent_accepted' };
    }

    if (data.startsWith('legal:')) {
      const kind = data.slice('legal:'.length) as LegalDocumentKind;
      if (kind === 'eula' || kind === 'terms' || kind === 'privacy' || kind === 'disclaimer') {
        const doc = getLegalDocument(tenant.locale, kind);
        await tg.answerCallbackQuery(update.callback_query.id, doc.title.slice(0, 60));
        if (cbChatId) {
          const accepted = repo.hasAcceptedLegal(tenant);
          await tg.sendMessage(
            cbChatId,
            `${doc.title} (${doc.version})\n\n${doc.body}`,
            !accepted ? { inline_keyboard: [[{ text: m.acceptLegalBtn, callback_data: 'consent:accept' }]] } : undefined
          );
        }
        return { ok: true, action: `legal_doc_${kind}` };
      }
    }

    if (data === 'invite:create') {
      if (env.INVITE_ONLY_MODE === 'true' && !tenant.inviteCodeUsed && !isAdminTelegramUser(tgUserId, env)) {
        await tg.answerCallbackQuery(update.callback_query.id, m.inviteRequired.slice(0, 180));
        if (cbChatId) await tg.sendMessage(cbChatId, m.inviteRequired);
        return { ok: true, action: 'invite_required' };
      }
      const circuit = await gateway.getCircuitState(nowIso);
      if (circuit.freezeInvites) {
        await tg.answerCallbackQuery(update.callback_query.id, m.invitesFrozen.slice(0, 180));
        if (cbChatId) await tg.sendMessage(cbChatId, m.invitesFrozen);
        return { ok: true, action: 'invites_frozen' };
      }
      const created = await repo.createUserInvite({
        issuerTenantId: tenant.tenantId,
        issuerTenantHash: tgHash,
        maxUses: 1,
        nowIso,
      });
      if (!created.ok) {
        await tg.answerCallbackQuery(update.callback_query.id, m.inviteQuotaExhausted);
        if (cbChatId) await tg.sendMessage(cbChatId, m.inviteQuotaExhausted);
        return { ok: true, action: 'invite_quota_exhausted' };
      }
      await repo.recordProductEvent({ tenantHash: tgHash, eventName: 'invite_created', nowIso });
      const deepLink = buildInviteDeepLink(env.TELEGRAM_BOT_USERNAME, created.invite.code);
      await tg.answerCallbackQuery(update.callback_query.id, created.invite.code);
      if (cbChatId) {
        await tg.sendMessage(cbChatId, m.inviteCreated(created.invite.code, deepLink, created.remainingQuota));
      }
      return { ok: true, action: 'invite_created' };
    }

    if (data.startsWith('confirm:')) {
      const itemId = data.slice('confirm:'.length);
      const confirmed = await repo.confirmWardrobeItem(tenant.tenantId, itemId, nowIso);
      if (confirmed) {
        await repo.recordProductEvent({ tenantHash: tgHash, eventName: 'item_confirmed', nowIso });
        await tg.answerCallbackQuery(update.callback_query.id, m.itemConfirmedAck);
        return { ok: true, action: 'item_confirmed' };
      }
      await tg.answerCallbackQuery(update.callback_query.id, m.itemNotFoundAck);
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
      await tg.answerCallbackQuery(update.callback_query.id, m.usefulAck);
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
      await tg.answerCallbackQuery(update.callback_query.id, m.wrongFactAck);
      return { ok: true, action: 'feedback_hallucination_flag' };
    }

    if (data.startsWith('followup:')) {
      const lookId = data.slice('followup:'.length);
      const armed = await repo.setPendingFollowUpLook(tenant.tenantId, lookId, nowIso, 60);
      if (!armed) {
        await tg.answerCallbackQuery(update.callback_query.id, m.afterCheckLookMissingAck);
        return { ok: true, action: 'after_check_look_not_found' };
      }
      await repo.recordProductEvent({
        tenantHash: tgHash,
        eventName: 'after_check_started',
        featureFlags: { beforeLookId: lookId, locale: tenant.locale },
        nowIso,
      });
      await tg.answerCallbackQuery(update.callback_query.id, m.afterCheckArmedAck);
      if (cbChatId) {
        await tg.sendMessage(cbChatId, m.afterCheckPrompt);
      }
      return { ok: true, action: 'after_check_armed' };
    }

    if (data.startsWith('fb:improved:')) {
      const lookId = data.slice('fb:improved:'.length);
      await repo.recordProductEvent({
        tenantHash: tgHash,
        eventName: 'after_check_improved',
        featureFlags: { lookId },
        nowIso,
      });
      await tg.answerCallbackQuery(update.callback_query.id, m.improvedAck);
      return { ok: true, action: 'feedback_after_check_improved' };
    }

    if (data.startsWith('fb:same:')) {
      const lookId = data.slice('fb:same:'.length);
      await repo.recordProductEvent({
        tenantHash: tgHash,
        eventName: 'after_check_not_improved',
        featureFlags: { lookId },
        nowIso,
      });
      await tg.answerCallbackQuery(update.callback_query.id, m.sameAck);
      return { ok: true, action: 'feedback_after_check_same' };
    }

    await tg.answerCallbackQuery(update.callback_query.id, m.okAck);
    return { ok: true, action: 'callback_noop' };
  }

  const msg = update.message;
  if (!msg || !msg.from) return { ok: true, action: 'ignored' };

  const chatId = msg.chat.id;
  const tgHash = await sha256Hex(`tg:${msg.from.id}`);
  const text = (msg.text ?? '').trim();
  const rawCmd = text.startsWith('/') ? (text.split(/\s+/)[0] ?? '') : '';
  const cmd = rawCmd ? rawCmd.toLowerCase().replace(/@[a-z0-9_]+$/i, '') : '';
  const cmdArgs = rawCmd ? text.slice(rawCmd.length).trim() : '';

  // Admin bot commands (/admin_ban, /admin_unban) — restricted strictly to ADMIN_TELEGRAM_USER_IDS
  if (isAdminTelegramUser(msg.from.id, env)) {
    if (cmd === '/admin_ban') {
      const parts = cmdArgs.split(/\s+/).filter(Boolean);
      const targetId = parts[0] ?? '';
      const reason = parts.slice(1).join(' ') || 'admin_ban';
      if (!targetId) {
        await tg.sendMessage(chatId, 'Usage: /admin_ban <telegram_user_id_or_hash> [reason]');
        return { ok: true, action: 'admin_ban_usage' };
      }
      const targetHash = await resolveTargetHash(targetId);
      const record = await repo.banUser({
        tgUserIdHash: targetHash,
        reason,
        bannedBy: `tg_admin:${tgHash.slice(0, 8)}`,
        nowIso,
      });
      await tg.sendMessage(chatId, `Banned user ${record.tenantHashPrefix}… (reason: ${record.reason}).`);
      return { ok: true, action: 'admin_user_banned' };
    }

    if (cmd === '/admin_unban') {
      const targetId = cmdArgs.split(/\s+/)[0] ?? '';
      if (!targetId) {
        await tg.sendMessage(chatId, 'Usage: /admin_unban <telegram_user_id_or_hash>');
        return { ok: true, action: 'admin_unban_usage' };
      }
      const targetHash = await resolveTargetHash(targetId);
      const removed = await repo.unbanUser(targetHash);
      await tg.sendMessage(chatId, removed ? `Unbanned user ${targetHash.slice(0, 10)}….` : 'User was not banned.');
      return { ok: true, action: 'admin_user_unbanned' };
    }

    if (cmd === '/admin_invite') {
      const parts = cmdArgs.split(/\s+/).filter(Boolean);
      let maxUses = 10;
      let customCode: string | undefined;
      if (parts.length >= 1) {
        if (/^\d+$/.test(parts[0]!)) {
          maxUses = Math.max(1, Math.min(1000, Number(parts[0])));
          customCode = parts[1];
        } else {
          customCode = parts[0];
          if (parts[1] && /^\d+$/.test(parts[1])) {
            maxUses = Math.max(1, Math.min(1000, Number(parts[1])));
          }
        }
      }
      try {
        const invite = await repo.createAdminInvite({
          maxUses,
          customCode,
          note: `tg_admin:${tgHash.slice(0, 8)}`,
          nowIso,
        });
        const deepLink = buildInviteDeepLink(env.TELEGRAM_BOT_USERNAME, invite.code);
        const lines = [
          `Admin invite created: ${invite.code} (uses: 0/${invite.maxUses})`,
          ...(deepLink ? [`Link: ${deepLink}`] : []),
        ];
        await tg.sendMessage(chatId, lines.join('\n'));
        return { ok: true, action: 'admin_invite_created' };
      } catch {
        await tg.sendMessage(
          chatId,
          'Could not create invite (code may already exist). Try another code or run /admin_invite <maxUses>.'
        );
        return { ok: true, action: 'admin_invite_error' };
      }
    }
  }

  // Enforce admin ban BEFORE any bot command or AI call
  const ban = await repo.isUserBanned(tgHash);
  if (ban.banned) {
    const m = getBotMessages(normalizeLocale(msg.from.language_code, 'ru'));
    await tg.sendMessage(chatId, m.bannedNotice);
    return { ok: true, action: 'user_banned' };
  }

  const { tenant, isNew } = await repo.getOrCreateTenantByHash(tgHash, nowIso, msg.from.language_code);
  if (tenant.tgUserIdHash !== tgHash) {
    const primaryBan = await repo.isUserBanned(tenant.tgUserIdHash);
    if (primaryBan.banned) {
      const mBanned = getBotMessages(tenant.locale);
      await tg.sendMessage(chatId, mBanned.bannedNotice);
      return { ok: true, action: 'user_banned' };
    }
  }
  const m = getBotMessages(tenant.locale);

  if (isNew && cmd !== '/start') {
    await repo.recordProductEvent({
      tenantHash: tgHash,
      eventName: 'onboarding_started',
      featureFlags: { locale: tenant.locale },
      nowIso,
    });
  }

  // 2) Zero-chore /start onboarding (with optional referral deep-link /start <INVITE_CODE> and /start@bot)
  if (cmd === '/start') {
    const startArg = cmdArgs;
    let inviteBanner = '';
    if (startArg) {
      const redeem = await repo.redeemInvite({
        code: startArg,
        childTenantId: tenant.tenantId,
        childTenantHash: tgHash,
        nowIso,
      });
      if (redeem.ok) {
        await repo.recordProductEvent({
          tenantHash: tgHash,
          eventName: 'invite_redeemed',
          featureFlags: { inviteCode: redeem.inviteCode },
          nowIso,
        });
        inviteBanner = `${m.inviteRedeemed(redeem.inviteCode)}\n\n`;
      } else {
        inviteBanner = `${m.inviteError(redeem.reason)}\n\n`;
      }
    }

    await repo.recordProductEvent({
      tenantHash: tgHash,
      eventName: 'onboarding_started',
      featureFlags: { locale: tenant.locale, ...(startArg ? { ref: startArg.slice(0, 48) } : {}) },
      nowIso,
    });

    const accepted = repo.hasAcceptedLegal(tenant);
    const keyboard: Array<Array<{ text: string; callback_data?: string; web_app?: { url: string } }>> = [];
    if (!accepted && env.REQUIRE_LEGAL_CONSENT !== 'false') {
      keyboard.push([
        { text: m.acceptLegalBtn, callback_data: 'consent:accept' },
        { text: m.legalOverviewBtn, callback_data: 'legal:privacy' },
      ]);
    } else if (env.MINIAPP_URL) {
      keyboard.push([{ text: m.openMiniAppBtn, web_app: { url: env.MINIAPP_URL } }]);
    }
    keyboard.push([
      { text: '🇷🇺 RU', callback_data: 'lang:ru' },
      { text: '🇬🇧 EN', callback_data: 'lang:en' },
      { text: '🇩🇪 DE', callback_data: 'lang:de' },
    ]);

    await tg.sendMessage(chatId, `${inviteBanner}${m.startWelcome}`, { inline_keyboard: keyboard });
    return { ok: true, action: 'start' };
  }

  // 2b) Language switching (/lang, /language, /lang ru|en|de)
  if (text === '/lang' || text === '/language' || text.startsWith('/lang ') || text.startsWith('/language ')) {
    const arg = text.replace(/^\/lang(?:uage)?\s*/i, '').trim().toLowerCase();
    if (arg === 'ru' || arg === 'en' || arg === 'de') {
      await repo.setTenantLocale(tenant.tenantId, arg, true);
      const nextMsg = getBotMessages(arg);
      await tg.sendMessage(chatId, nextMsg.langUpdated);
      return { ok: true, action: 'locale_updated' };
    }
    await tg.sendMessage(chatId, m.langPrompt(tenant.locale), buildLanguageKeyboard());
    return { ok: true, action: 'locale_prompted' };
  }

  // 2c) Legal documents & explicit consent (/legal, /eula, /terms, /privacy, /disclaimer, /accept)
  if (cmd === '/accept') {
    await repo.acceptLegalConsent(tenant.tenantId, LEGAL_VERSION, nowIso);
    await repo.recordProductEvent({
      tenantHash: tgHash,
      eventName: 'legal_consent_accepted',
      featureFlags: { version: LEGAL_VERSION, locale: tenant.locale },
      nowIso,
    });
    const pendingPhoto = await repo.consumePendingConsentPhoto(tenant.tenantId, nowIso);
    if (pendingPhoto) {
      await tg.sendMessage(chatId, m.consentAcceptedAnalyzing);
      await processOutfitPhoto({
        chatId,
        tgHash,
        tenant,
        fileId: pendingPhoto.fileId,
        width: pendingPhoto.width,
        height: pendingPhoto.height,
        fileSize: pendingPhoto.fileSize,
        caption: pendingPhoto.caption,
      });
      return { ok: true, action: 'legal_consent_accepted_and_analyzed' };
    }
    await tg.sendMessage(chatId, m.consentAccepted);
    return { ok: true, action: 'legal_consent_accepted' };
  }

  if (cmd === '/legal') {
    const accepted = repo.hasAcceptedLegal(tenant);
    await tg.sendMessage(chatId, m.legalSummary(LEGAL_VERSION, accepted), buildLegalKeyboard(tenant.locale, accepted));
    return { ok: true, action: 'legal_shown' };
  }

  if (cmd === '/eula' || cmd === '/terms' || cmd === '/privacy' || cmd === '/disclaimer') {
    const kind = cmd.slice(1) as LegalDocumentKind;
    const doc = getLegalDocument(tenant.locale, kind);
    const accepted = repo.hasAcceptedLegal(tenant);
    await tg.sendMessage(
      chatId,
      `${doc.title} (${doc.version})\n\n${doc.body}`,
      !accepted ? { inline_keyboard: [[{ text: m.acceptLegalBtn, callback_data: 'consent:accept' }]] } : undefined
    );
    return { ok: true, action: `legal_doc_${kind}` };
  }

  // 2d) Referral invites (/invite, /invite new, /redeem <CODE>)
  if (cmd === '/redeem') {
    const code = cmdArgs;
    const redeem = await repo.redeemInvite({
      code,
      childTenantId: tenant.tenantId,
      childTenantHash: tgHash,
      nowIso,
    });
    if (redeem.ok) {
      await repo.recordProductEvent({
        tenantHash: tgHash,
        eventName: 'invite_redeemed',
        featureFlags: { inviteCode: redeem.inviteCode },
        nowIso,
      });
      await tg.sendMessage(chatId, m.inviteRedeemed(redeem.inviteCode));
      return { ok: true, action: 'invite_redeemed' };
    }
    await tg.sendMessage(chatId, m.inviteError(redeem.reason));
    return { ok: true, action: 'invite_redeem_failed' };
  }

  if (cmd === '/invite' && (cmdArgs === '' || cmdArgs.toLowerCase() === 'new')) {
    const inviteBlocked =
      env.INVITE_ONLY_MODE === 'true' && !tenant.inviteCodeUsed && !isAdminTelegramUser(msg.from.id, env);
    if (cmdArgs.toLowerCase() === 'new') {
      if (inviteBlocked) {
        await tg.sendMessage(chatId, m.inviteRequired);
        return { ok: true, action: 'invite_required' };
      }
      const circuit = await gateway.getCircuitState(nowIso);
      if (circuit.freezeInvites) {
        await tg.sendMessage(chatId, m.invitesFrozen);
        return { ok: true, action: 'invites_frozen' };
      }
      const created = await repo.createUserInvite({
        issuerTenantId: tenant.tenantId,
        issuerTenantHash: tgHash,
        maxUses: 1,
        nowIso,
      });
      if (!created.ok) {
        await tg.sendMessage(chatId, m.inviteQuotaExhausted);
        return { ok: true, action: 'invite_quota_exhausted' };
      }
      await repo.recordProductEvent({ tenantHash: tgHash, eventName: 'invite_created', nowIso });
      const deepLink = buildInviteDeepLink(env.TELEGRAM_BOT_USERNAME, created.invite.code);
      await tg.sendMessage(chatId, m.inviteCreated(created.invite.code, deepLink, created.remainingQuota));
      return { ok: true, action: 'invite_created' };
    }

    const summary = await repo.listUserInvites(tenant.tenantId, tgHash);
    const activeCodes = summary.invites
      .filter((i) => !i.revokedAt && i.usedCount < i.maxUses)
      .map((i) => i.code);
    await tg.sendMessage(
      chatId,
      m.inviteSummary({
        quota: summary.quota,
        remaining: summary.remainingQuota,
        referredCount: summary.referredCount,
        activeCodes,
      }),
      !inviteBlocked && summary.remainingQuota > 0
        ? { inline_keyboard: [[{ text: m.createInviteBtn, callback_data: 'invite:create' }]] }
        : undefined
    );
    return { ok: true, action: 'invite_summary' };
  }

  // 3) 1-click export
  if (cmd === '/export') {
    const exported = await repo.exportTenantData(tenant.tenantId);
    await tg.sendMessage(chatId, m.exportReady(exported.looks.length, exported.wardrobe.length));
    return { ok: true, action: 'export' };
  }

  // 4) 1-click hard delete (D1 + R2)
  if (cmd === '/delete_me') {
    const { deletedR2Keys } = await repo.hardDeleteTenant(tenant.tenantId, nowIso);
    if (deletedR2Keys.length > 0) {
      await media.delete(deletedR2Keys);
    }
    await tg.sendMessage(chatId, m.hardDeleted);
    return { ok: true, action: 'hard_deleted' };
  }

  // 4b) Tier 0 ($0) Daily Outfit suggestion from real passive wardrobe (Discovery H-01 / H-05)
  if (cmd === '/outfit') {
    const occasion = cmdArgs;
    const wardrobe = await repo.listWardrobe(tenant.tenantId);
    const plan = suggestDailyOutfits(wardrobe, occasion, tenant.locale);
    await repo.recordProductEvent({ tenantHash: tgHash, eventName: 'outfit_requested', nowIso });
    if (plan.options.length === 0) {
      await tg.sendMessage(chatId, plan.note);
      return { ok: true, action: 'outfit_insufficient' };
    }
    const lines = [
      m.outfitHeader(occasion),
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
    const occasion = rawArgs.replace(/\b\d{1,2}\b/, '').trim() || m.defaultTripOccasion;
    const rainyOrCold = /(дожд|холод|прохлад|осень|зим|ветер|rain|cold|regen|kalt|winter|herbst)/i.test(rawArgs);
    const wardrobe = await repo.listWardrobe(tenant.tenantId);
    const capsule = buildDeterministicTravelCapsule(wardrobe, {
      days,
      occasion,
      rainyOrCold,
      locale: tenant.locale,
    });
    await repo.recordProductEvent({ tenantHash: tgHash, eventName: 'capsule_requested', nowIso });

    if (capsule.selectedItems.length === 0) {
      await tg.sendMessage(chatId, m.capsuleEmpty);
      return { ok: true, action: 'capsule_insufficient' };
    }

    const lines = [
      m.capsuleHeader(
        capsule.days,
        capsule.occasion,
        capsule.selectedItems.length,
        capsule.selectedItems.map((i) => `${i.code} ${i.title}`).join(', ')
      ),
      '',
      ...capsule.dayPlans.map((dp) => m.capsuleDay(dp.day, dp.items.map((i) => i.title).join(' + ') || dp.note)),
      ...(capsule.gaps.length > 0 ? ['', m.capsuleGapsHeader, ...capsule.gaps.map((g) => `• ${g}`)] : []),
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
    const digest = buildWeeklyWardrobeDigest(wardrobe, looks, nowIso, tenant.locale);
    await repo.recordProductEvent({ tenantHash: tgHash, eventName: 'weekly_digest_viewed', nowIso });
    await tg.sendMessage(chatId, digest.summaryText);
    return { ok: true, action: 'digest_sent' };
  }

  // 4e) Tier 0 ($0) Active Style Overlay inspection & instant reset (/style, /style reset)
  if (
    cmd === '/style' ||
    /^(сброс(ь|ить)\s+стиль|reset\s+style|stil\s+zurücksetzen)$/i.test(text)
  ) {
    if (
      (cmd === '/style' && cmdArgs.toLowerCase() === 'reset') ||
      /^(сброс(ь|ить)\s+стиль|reset\s+style|stil\s+zurücksetzen)$/i.test(text)
    ) {
      await repo.resetStyleOverlay(tenant.tenantId);
      await repo.recordProductEvent({ tenantHash: tgHash, eventName: 'style_overlay_reset', nowIso });
      await tg.sendMessage(chatId, m.styleReset);
      return { ok: true, action: 'style_reset' };
    }

    const overlay = await repo.getStyleOverlay(tenant.tenantId);
    if (!overlay) {
      await tg.sendMessage(chatId, m.styleDefault);
      return { ok: true, action: 'style_shown_default' };
    }

    const r = overlay.compiledRules;
    const lines = [
      m.styleCustomHeader(overlay.version),
      m.styleToneLabel(r.tone, r.strictness),
      r.targetAesthetic ? m.styleAestheticLine(r.targetAesthetic) : null,
      r.hardPreferences.length > 0 ? m.styleHardPrefsLine(r.hardPreferences.join('; ')) : null,
      r.customRules.length > 0 ? m.styleCustomRulesLine(r.customRules.slice(-4).join('; ')) : null,
      '',
      m.styleCustomFooter,
    ].filter(Boolean);
    await tg.sendMessage(chatId, lines.join('\n'));
    return { ok: true, action: 'style_shown_custom' };
  }

  // 4f) Tier 0 ($0) Quick Help (/help) & Account Linking (/link)
  if (cmd === '/link') {
    const hourPrefix = nowIso.slice(0, 13);
    const expiresAtIso = new Date(Date.parse(`${hourPrefix}:00:00Z`) + 3600_000).toISOString();
    const rate = await repo.checkAndConsumeRateLimit({
      tenantId: tenant.tenantId,
      bucketKey: `link_code_hour:${hourPrefix}`,
      limit: 10,
      expiresAtIso,
    });
    if (!rate.allowed) {
      await tg.sendMessage(chatId, m.hourlyRateLimited(rate.limit));
      return { ok: true, action: 'link_rate_limit_reached' };
    }
    const link = await repo.createAccountLinkCode(tenant.tenantId, nowIso, 15);
    await repo.recordProductEvent({
      tenantHash: tenant.tgUserIdHash,
      eventName: 'account_link_code_created',
      featureFlags: { source: 'bot', locale: tenant.locale },
      nowIso,
    });
    await tg.sendMessage(chatId, m.linkCodeCreated(link.code));
    return { ok: true, action: 'account_link_code_created' };
  }

  if (cmd === '/help') {
    await tg.sendMessage(chatId, m.helpText);
    return { ok: true, action: 'help_sent' };
  }

  // 4g) Tier 0 ($0) Direct-to-PO anonymized feedback (/feedback <text>)
  if (cmd === '/feedback') {
    const feedbackBody = cmdArgs;
    if (!feedbackBody) {
      await tg.sendMessage(chatId, m.feedbackPrompt);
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
      await tg.sendMessage(chatId, m.feedbackRateLimited);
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
    await tg.sendMessage(chatId, m.feedbackSubmitted);
    return { ok: true, action: 'feedback_submitted' };
  }

  // 5) Morning selfie photo flow (Invite Gate + Consent Gate + Zero-EXIF + SHA-256 dedup + Hard Limits + 3-Tier Gateway)
  if (msg.photo && msg.photo.length > 0) {
    if (env.INVITE_ONLY_MODE === 'true' && !tenant.inviteCodeUsed && !isAdminTelegramUser(msg.from.id, env)) {
      await tg.sendMessage(chatId, m.inviteRequired);
      return { ok: true, action: 'invite_required' };
    }

    const bestPhoto = msg.photo[msg.photo.length - 1]!;
    if (env.REQUIRE_LEGAL_CONSENT !== 'false' && !repo.hasAcceptedLegal(tenant)) {
      await repo.setPendingConsentPhoto(
        tenant.tenantId,
        {
          fileId: bestPhoto.file_id,
          width: bestPhoto.width,
          height: bestPhoto.height,
          fileSize: bestPhoto.file_size,
          caption: (msg.caption ?? '').trim(),
        },
        nowIso
      );
      await tg.sendMessage(chatId, m.consentRequired, buildLegalKeyboard(tenant.locale, false));
      return { ok: true, action: 'consent_required' };
    }

    return processOutfitPhoto({
      chatId,
      tgHash,
      tenant,
      fileId: bestPhoto.file_id,
      width: bestPhoto.width,
      height: bestPhoto.height,
      fileSize: bestPhoto.file_size,
      caption: (msg.caption ?? '').trim(),
    });
  }

  // 6) Natural-language language switch (BEFORE free-text intent routing so "Переключи на русский" never corrupts style!)
  if (text.length > 0 && !text.startsWith('/')) {
    const requestedLocale = detectNaturalLanguageSwitch(text);
    if (requestedLocale) {
      await repo.setTenantLocale(tenant.tenantId, requestedLocale, true);
      const nextMsg = getBotMessages(requestedLocale);
      const recent = await repo.listLooks(tenant.tenantId, 1);
      await tg.sendMessage(
        chatId,
        nextMsg.langUpdated,
        buildNextStepKeyboard(requestedLocale, env.MINIAPP_URL, recent[0]?.lookId)
      );
      return { ok: true, action: 'locale_updated' };
    }
  }

  // 7) Intent-aware free-text handling (NEVER corrupt style preferences on questions, greetings, or outfit requests!)
  if (text.length > 0 && !text.startsWith('/')) {
    if (env.INVITE_ONLY_MODE === 'true' && !tenant.inviteCodeUsed && !isAdminTelegramUser(msg.from.id, env)) {
      await tg.sendMessage(chatId, m.inviteRequired);
      return { ok: true, action: 'invite_required' };
    }
    if (env.REQUIRE_LEGAL_CONSENT !== 'false' && !repo.hasAcceptedLegal(tenant)) {
      await tg.sendMessage(chatId, m.consentRequired, buildLegalKeyboard(tenant.locale, false));
      return { ok: true, action: 'consent_required' };
    }

    const intent = classifyFreeTextIntent(text);

    if (intent === 'outfit_request') {
      const wardrobe = await repo.listWardrobe(tenant.tenantId);
      const plan = suggestDailyOutfits(wardrobe, '', tenant.locale);
      await repo.recordProductEvent({ tenantHash: tgHash, eventName: 'outfit_requested', nowIso });
      const recent = await repo.listLooks(tenant.tenantId, 1);
      const reply =
        plan.options.length === 0
          ? plan.note
          : [
              m.outfitHeader(''),
              '',
              ...plan.options.map((opt) => `• ${opt.title}: ${opt.items.map((i) => i.title).join(' + ')}`),
              '',
              plan.note,
            ].join('\n');
      await tg.sendMessage(chatId, reply, buildNextStepKeyboard(tenant.locale, env.MINIAPP_URL, recent[0]?.lookId));
      return { ok: true, action: 'outfit_suggested' };
    }

    if (intent === 'greeting') {
      const [wardrobe, recent] = await Promise.all([
        repo.listWardrobe(tenant.tenantId),
        repo.listLooks(tenant.tenantId, 1),
      ]);
      await tg.sendMessage(
        chatId,
        m.greetingReply(wardrobe.length > 0),
        buildNextStepKeyboard(tenant.locale, env.MINIAPP_URL, recent[0]?.lookId)
      );
      return { ok: true, action: 'greeting_sent' };
    }

    if (intent === 'question') {
      const [wardrobe, recent, overlay] = await Promise.all([
        repo.listWardrobe(tenant.tenantId),
        repo.listLooks(tenant.tenantId, 1),
        repo.getStyleOverlay(tenant.tenantId),
      ]);
      const lastLook = recent[0] ?? null;
      if (lastLook || wardrobe.length > 0) {
        const sessionId = `qa_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
        try {
          const qa = await gateway.answerOutfitQuestion({
            tenantHash: tgHash,
            sessionId,
            question: text,
            lastLook,
            wardrobe,
            overlay: overlay?.compiledRules ?? null,
            locale: tenant.locale,
            nowIso,
          });
          if (qa) {
            await repo.recordProductEvent({
              tenantHash: tgHash,
              eventName: 'followup_question_answered',
              featureFlags: { locale: tenant.locale, hasLastLook: Boolean(lastLook) },
              nowIso,
            });
            await tg.sendMessage(
              chatId,
              qa.answer,
              buildNextStepKeyboard(tenant.locale, env.MINIAPP_URL, lastLook?.lookId)
            );
            return { ok: true, action: 'question_answered' };
          }
        } catch (err) {
          if (err instanceof UserQuotaExceededError) {
            await repo.recordProductEvent({
              tenantHash: tgHash,
              eventName: 'user_quota_exceeded',
              featureFlags: { metric: err.metric, current: err.current, limit: err.limit },
              nowIso,
            });
            await tg.sendMessage(chatId, m.userQuotaExceeded(err.metric));
            return { ok: true, action: 'user_quota_exceeded' };
          }
          // Fall through cleanly to deterministic fallback
        }
      }
      await tg.sendMessage(
        chatId,
        m.questionFallback(Boolean(lastLook), lastLook?.review.actionableProbe ?? null),
        buildNextStepKeyboard(tenant.locale, env.MINIAPP_URL, lastLook?.lookId)
      );
      return { ok: true, action: 'question_guided' };
    }

    if (intent !== 'style_instruction') {
      const recent = await repo.listLooks(tenant.tenantId, 1);
      await tg.sendMessage(
        chatId,
        m.unrecognizedTextHint,
        buildNextStepKeyboard(tenant.locale, env.MINIAPP_URL, recent[0]?.lookId)
      );
      return { ok: true, action: 'free_text_guided' };
    }

    const existing = await repo.getStyleOverlay(tenant.tenantId);
    const sessionId = `ovr_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    try {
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
          m.styleUpdatedHeader(savedOverlay.version),
          m.styleToneLabel(savedOverlay.compiledRules.tone, savedOverlay.compiledRules.strictness),
          savedOverlay.compiledRules.targetAesthetic
            ? m.styleAestheticLine(savedOverlay.compiledRules.targetAesthetic)
            : null,
          '',
          m.styleUpdatedFooter,
        ]
          .filter(Boolean)
          .join('\n'),
        buildNextStepKeyboard(tenant.locale, env.MINIAPP_URL)
      );
      return { ok: true, action: 'overlay_updated' };
    } catch (err) {
      if (err instanceof UserQuotaExceededError) {
        await repo.recordProductEvent({
          tenantHash: tgHash,
          eventName: 'user_quota_exceeded',
          featureFlags: { metric: err.metric, current: err.current, limit: err.limit },
          nowIso,
        });
        await tg.sendMessage(chatId, m.userQuotaExceeded(err.metric));
        return { ok: true, action: 'user_quota_exceeded' };
      }
      throw err;
    }
  }

  return { ok: true, action: 'noop' };
}
