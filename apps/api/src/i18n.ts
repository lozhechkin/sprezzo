import type { Locale } from '@sprezzo/domain';

export interface BotMessages {
  languageName: string;
  openMiniAppBtn: string;
  openWardrobeBtn: string;
  confirmItemBtn: (code: string, title: string) => string;
  usefulBtn: string;
  wrongFactBtn: string;
  afterCheckBtn: string;
  afterCheckArmedAck: string;
  afterCheckPrompt: string;
  afterCheckLookMissingAck: string;
  improvedBtn: string;
  sameBtn: string;
  improvedAck: string;
  sameAck: string;
  acceptLegalBtn: string;
  legalOverviewBtn: string;
  createInviteBtn: string;
  itemConfirmedAck: string;
  itemNotFoundAck: string;
  usefulAck: string;
  wrongFactAck: string;
  okAck: string;
  bannedNotice: string;
  inviteRequired: string;
  inviteRedeemed: (code: string) => string;
  inviteError: (reason: string) => string;
  invitesFrozen: string;
  inviteCreated: (code: string, deepLink: string | null, remaining: number) => string;
  inviteQuotaExhausted: string;
  inviteSummary: (params: {
    quota: number;
    remaining: number;
    referredCount: number;
    activeCodes: string[];
  }) => string;
  consentRequired: string;
  consentAccepted: string;
  consentAcceptedAnalyzing: string;
  legalSummary: (version: string, accepted: boolean) => string;
  langPrompt: (current: Locale) => string;
  langUpdated: string;
  startWelcome: string;
  exportReady: (looks: number, items: number) => string;
  hardDeleted: string;
  outfitHeader: (occasion: string) => string;
  capsuleEmpty: string;
  capsuleHeader: (days: number, occasion: string, count: number, list: string) => string;
  capsuleDay: (day: number, text: string) => string;
  capsuleGapsHeader: string;
  styleReset: string;
  styleDefault: string;
  styleCustomHeader: (version: number) => string;
  styleToneLine: (tone: string, strictness: string) => string;
  styleAestheticLine: (aesthetic: string) => string;
  styleHardPrefsLine: (prefs: string) => string;
  styleCustomRulesLine: (rules: string) => string;
  styleCustomFooter: string;
  styleUpdatedHeader: (version: number) => string;
  styleUpdatedFooter: string;
  helpText: string;
  feedbackPrompt: string;
  feedbackRateLimited: string;
  feedbackSubmitted: string;
  photoTooLarge: string;
  monthlyLimitReached: (limit: number) => string;
  dedupNotice: string;
  hourlyRateLimited: (limit: number) => string;
  privacyReceipt: string;
  budgetKillSwitch: string;
  userQuotaExceeded: (metric: string) => string;
  photoError: (safeMsg: string) => string;
  quickOutfitBtn: string;
  quickDigestBtn: string;
  questionFallback: (hasLastLook: boolean, lastTip: string | null) => string;
  greetingReply: (hasWardrobe: boolean) => string;
  unrecognizedTextHint: string;
  styleToneLabel: (tone: string, strictness: string) => string;
  defaultTripOccasion: string;
  linkCodeCreated: (code: string) => string;
}

export const BOT_MESSAGES: Record<Locale, BotMessages> = {
  ru: {
    languageName: 'Русский',
    openMiniAppBtn: 'Открыть мой гардероб',
    openWardrobeBtn: 'Открыть гардероб',
    confirmItemBtn: (_code, title) => `✓ Подтвердить: ${title.slice(0, 32)}`,
    usefulBtn: '👍 Полезно',
    wrongFactBtn: '⚠️ Ошибка факта',
    afterCheckBtn: '🔄 Проверить после правки',
    afterCheckArmedAck: 'Жду обновлённое фото образа (60 мин)',
    afterCheckPrompt:
      '🔄 Режим «До → После» включён на 60 минут. Пришли обновлённое фото этого образа после правки — сравню напрямую с предыдущим вариантом.',
    afterCheckLookMissingAck: 'Исходный образ не найден',
    improvedBtn: '✨ Стало лучше',
    sameBtn: '➖ Без изменений',
    improvedAck: 'Отлично! Зафиксировал, что правка улучшила образ.',
    sameAck: 'Принял! Зафиксировал — учту, чтобы делать рекомендации точнее.',
    acceptLegalBtn: '✅ Принять EULA и Политику',
    legalOverviewBtn: '📜 EULA / Конфиденциальность',
    createInviteBtn: '🎟 Создать приглашение',
    itemConfirmedAck: 'Вещь подтверждена в гардеробе',
    itemNotFoundAck: 'Вещь не найдена',
    usefulAck: 'Спасибо! Зафиксировал полезную пробу.',
    wrongFactAck: 'Зафиксировал ошибку факта! Детали можно уточнить через /feedback <текст>',
    okAck: 'Ок',
    bannedNotice: 'Доступ к этому аккаунту ограничен администратором сервиса.',
    inviteRequired:
      'Sprezzo сейчас работает в режиме закрытого превью по приглашениям. Перейди по реферальной ссылке друга или введи код командой /redeem <КОД>.',
    inviteRedeemed: (code) => `🎟 Приглашение ${code} активировано! Добро пожаловать в закрытое превью Sprezzo.`,
    inviteError: (reason) => {
      switch (reason) {
        case 'already_redeemed':
          return 'Приглашение уже было активировано для этого аккаунта.';
        case 'self_referral':
          return 'Нельзя активировать собственное приглашение.';
        case 'exhausted':
          return 'Этот код приглашения уже использован максимальное число раз.';
        case 'expired':
          return 'Срок действия этого кода приглашения истёк.';
        case 'revoked':
          return 'Этот код приглашения отозван.';
        default:
          return 'Код приглашения не найден. Проверь написание и попробуй снова.';
      }
    },
    invitesFrozen: 'Выдача новых приглашений временно на паузе из-за защитного бюджетного лимита.',
    inviteCreated: (code, deepLink, remaining) =>
      [
        `🎟 Новое приглашение создано: ${code}`,
        deepLink ? `Ссылка для друга: ${deepLink}` : `Друг может активировать код командой: /redeem ${code}`,
        `Осталось приглашений по твоей квоте: ${remaining}`,
      ].join('\n'),
    inviteQuotaExhausted: 'Твоя квота приглашений исчерпана.',
    inviteSummary: ({ quota, remaining, referredCount, activeCodes }) =>
      [
        `🎟 Твои приглашения в Sprezzo:`,
        `• Доступно новых кодов: ${remaining} из ${quota}`,
        `• Присоединилось по твоим кодам: ${referredCount}`,
        activeCodes.length > 0 ? `• Активные коды: ${activeCodes.join(', ')}` : '• Активных неиспользованных кодов пока нет.',
        '',
        'Нажми кнопку ниже или отправь /invite new, чтобы создать одноразовый код для друга.',
      ].join('\n'),
    consentRequired:
      'Перед первым AI-разбором нужно принять Лицензионное соглашение (EULA), Условия использования, Политику конфиденциальности и Дисклеймер AI-стилиста. Ознакомься кнопками ниже и нажми «Принять».',
    consentAccepted: '✅ Согласие сохранено! Пришли фото образа в полный рост — разберу его за 15–30 секунд.',
    consentAcceptedAnalyzing: '✅ Согласие сохранено! Разбираю фото, которое ты только что прислал…',
    legalSummary: (version, accepted) =>
      [
        `📜 Правовые документы Sprezzo (версия ${version}):`,
        `Статус согласия: ${accepted ? '✅ принято' : '⏳ ожидает подтверждения'}`,
        '',
        '• EULA — персональная лицензия «как есть» (MIT open-source код).',
        '• Условия использования — инвайт-доступ и анти-абьюз квоты.',
        '• Политика конфиденциальности — Zero-EXIF/GPS, без распознавания лиц, без обучения моделей, /delete_me в 1 клик.',
        '• Дисклеймер AI — субъективные рекомендации по стилю, не профессиональная консультация.',
        '',
        'Выбери документ ниже для чтения полного текста или нажми «Принять».',
      ].join('\n'),
    langPrompt: (current) => `Выбери язык интерфейса и разборов (текущий: ${current.toUpperCase()}):`,
    langUpdated: 'Готово — теперь отвечаю и разбираю образы на русском 🇷🇺.',
    startWelcome: [
      'Привет! Я Sprezzo — честный разбор образа без анкет и лести.',
      '',
      'Пришли фото в полный рост (можно с поводом или погодой) — через 15–30 секунд получишь конкретную правку. Вещи сами попадут в твой шкаф.',
      '',
      '🔒 EXIF/GPS удаляются до сохранения, без распознавания лиц. Полный список команд — /help.',
    ].join('\n'),
    exportReady: (looks, items) =>
      `Экспорт готов: образов — ${looks}, вещей — ${items}. Полный JSON доступен во вкладке «Данные» в Mini App.`,
    hardDeleted: 'Все твои образы, гардероб, настройки стиля и фотографии полностью удалены.',
    outfitHeader: (occasion) => `Подборка из твоего реального шкафа${occasion ? ` (${occasion})` : ''}:`,
    capsuleEmpty:
      'В пассивном шкафу пока нет вещей для капсулы. Пришли 1–2 утренних селфи, и я соберу капсулу из твоих реальных вещей.',
    capsuleHeader: (days, occasion, count, list) =>
      `Капсула на ${days} дн. (${occasion}):\nВещей в чемодан: ${count} — ${list}`,
    capsuleDay: (day, text) => `День ${day}: ${text}`,
    capsuleGapsHeader: 'Пробелы шкафа:',
    styleReset: 'Настройки стиля сброшены к базовому режиму (прямой честный тон, средняя строгость).',
    styleDefault: [
      'Активный режим: базовый (прямой честный тон, средняя строгость, без лести).',
      '',
      'Чтобы настроить под себя, просто напиши обычным сообщением в чат:',
      '• «смягчи тон, говори бережнее»',
      '• «будь ещё критичнее»',
      '• «мой ориентир — sprezzatura» или «хочу эстетику 90-х»',
      '• «сбрось стиль» (или /style reset) — вернуть базовый режим.',
    ].join('\n'),
    styleCustomHeader: () => 'Твои настройки стиля:',
    styleToneLine: (tone, strictness) => `• Тон: ${tone} (строгость: ${strictness})`,
    styleAestheticLine: (aesthetic) => `• Ориентир: ${aesthetic}`,
    styleHardPrefsLine: (prefs) => `• Жёсткие предпочтения: ${prefs}`,
    styleCustomRulesLine: (rules) => `• Свои правила: ${rules}`,
    styleCustomFooter: 'Напиши, как скорректировать тон, или нажми /style reset для сброса.',
    styleUpdatedHeader: () => 'Обновил настройки стиля:',
    styleUpdatedFooter: 'Следующий разбор учтёт это пожелание. Сбросить можно фразой «сбрось стиль».',
    helpText: [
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
      '• /invite — твои реферальные приглашения (/invite new — создать код)',
      '• /lang — переключить язык (RU / EN / DE)',
      '• /legal — EULA, Условия, Политика конфиденциальности, Дисклеймер AI',
      '• /feedback <текст> — отправить идею, баг или отзыв напрямую продуктовому агенту (анонимно)',
      '',
      'Приватность и данные:',
      '• /export — выгрузка данных (JSON в Mini App)',
      '• /delete_me — полное удаление фото, образов и гардероба (D1 + R2)',
    ].join('\n'),
    feedbackPrompt: [
      'Напиши отзыв, идею или описание бага одним сообщением после команды, например:',
      '/feedback не узнал мою куртку из прошлого фото',
      '',
      'Сообщение уйдёт напрямую продуктовому агенту Sprezzo — анонимно, без привязки к твоим фото и контактам ($0).',
    ].join('\n'),
    feedbackRateLimited: 'Дневной лимит сообщений в /feedback (10/день) исчерпан. Попробуй снова завтра.',
    feedbackSubmitted:
      'Спасибо! Передал напрямую продуктовому агенту Sprezzo (анонимно, без привязки к твоим фото и контактам).',
    photoTooLarge: 'Фото слишком большое (>10 МБ). Пришли, пожалуйста, обычный кадр.',
    monthlyLimitReached: (limit) =>
      `Месячный бета-лимит разборов (${limit}) исчерпан. Гардероб и история в Mini App полностью доступны.`,
    dedupNotice: 'Этот кадр уже разобран ранее (повторный вызов AI не тратил лимит):',
    hourlyRateLimited: (limit) =>
      `Сработал защитный лимит: не более ${limit} новых фото в час. Попробуй снова в следующем часе — гардероб, /outfit, /capsule и /digest доступны без ограничений ($0).`,
    privacyReceipt: '\n\n🔒 Фото очищено от EXIF/GPS, без распознавания лиц.',
    budgetKillSwitch:
      'Месячный бюджет AI-разборов бета-стенда временно на паузе (сработал защитный лимит). Твой гардероб и история в Mini App полностью доступны.',
    userQuotaExceeded: (metric) =>
      `Сработал персональный защитный лимит (${metric}). Запросы к AI временно заблокированы до обновления окна. Бесплатные команды /outfit, /capsule и /digest ($0) работают без ограничений.`,
    photoError: (safeMsg) =>
      `Не удалось разобрать фото (${safeMsg}). Попробуй ещё раз чуть позже — ошибка зафиксирована в диагностике.`,
    defaultTripOccasion: 'поездка',
    linkCodeCreated: (code) =>
      [
        `🔗 Одноразовый код для iPhone-приложения Sprezzo (действует 15 минут):`,
        '',
        `${code}`,
        '',
        'Открой Sprezzo на iPhone → «Шкаф» → «Связать с @SprezzoBot» и введи этот код — вся история образов и шкаф объединятся автоматически.',
      ].join('\n'),
    quickOutfitBtn: '👔 Что надеть сегодня',
    quickDigestBtn: '📊 Итоги недели',
    questionFallback: (hasLastLook, lastTip) =>
      hasLastLook && lastTip
        ? `По твоему последнему образу я бы начал с этого шага:\n«${lastTip}»\n\nЕсли хочешь проверить замену (например, другую обувь), просто пришли новое фото — сравню «До → После». Настройки стиля я не менял.`
        : 'Чтобы ответить точно, пришли фото образа в полный рост — разберу его и подскажу конкретную замену. Настройки стиля я не менял.',
    greetingReply: (hasWardrobe) =>
      hasWardrobe
        ? 'Привет! Пришли новое фото образа для разбора или выбери готовый вариант из твоего шкафа кнопкой ниже.'
        : 'Привет! Пришли фото образа в полный рост — разберу его за 15–30 секунд и начну собирать твой шкаф.',
    unrecognizedTextHint:
      'Я сохранил твои настройки стиля без изменений. Пришли фото образа для разбора, нажми кнопку ниже или напиши пожелание к тону (например, «смягчи тон» или «строже»).',
    styleToneLabel: (tone, strictness) => {
      const toneMap: Record<string, string> = {
        gentle: 'бережный',
        direct: 'прямой',
        strict: 'строгий',
        custom: 'персональный',
      };
      const strictMap: Record<string, string> = {
        low: 'мягкая',
        medium: 'средняя',
        high: 'высокая',
      };
      return `• Тон: ${toneMap[tone] ?? tone} (строгость: ${strictMap[strictness] ?? strictness})`;
    },
  },
  en: {
    languageName: 'English',
    openMiniAppBtn: 'Open my wardrobe',
    openWardrobeBtn: 'Open wardrobe',
    confirmItemBtn: (_code, title) => `✓ Confirm: ${title.slice(0, 32)}`,
    usefulBtn: '👍 Useful',
    wrongFactBtn: '⚠️ Fact error',
    afterCheckBtn: '🔄 Check updated outfit',
    afterCheckArmedAck: 'Ready for your updated photo (60 min)',
    afterCheckPrompt:
      '🔄 Before → After mode is active for 60 minutes. Send a photo of your adjusted outfit and I’ll compare it directly against the previous version.',
    afterCheckLookMissingAck: 'Original look not found',
    improvedBtn: '✨ Looks better',
    sameBtn: '➖ No better',
    improvedAck: 'Great! Logged that the adjustment improved your outfit.',
    sameAck: 'Got it! Logged — we’ll use this to improve styling advice.',
    acceptLegalBtn: '✅ Accept EULA & Privacy',
    legalOverviewBtn: '📜 EULA / Privacy Policy',
    createInviteBtn: '🎟 Create invite code',
    itemConfirmedAck: 'Garment confirmed in your wardrobe',
    itemNotFoundAck: 'Garment not found',
    usefulAck: 'Thanks! Logged useful styling probe.',
    wrongFactAck: 'Logged fact error! You can share details via /feedback <text>',
    okAck: 'OK',
    bannedNotice: 'Access to this account has been suspended by the service administrator.',
    inviteRequired:
      'Sprezzo is currently in private invite-only preview. Use a friend’s invite link or redeem a code via /redeem <CODE>.',
    inviteRedeemed: (code) => `🎟 Invite ${code} redeemed! Welcome to the Sprezzo private preview.`,
    inviteError: (reason) => {
      switch (reason) {
        case 'already_redeemed':
          return 'An invite code has already been redeemed for this account.';
        case 'self_referral':
          return 'You cannot redeem your own invite code.';
        case 'exhausted':
          return 'This invite code has reached its maximum number of uses.';
        case 'expired':
          return 'This invite code has expired.';
        case 'revoked':
          return 'This invite code has been revoked.';
        default:
          return 'Invite code not found. Please check the spelling and try again.';
      }
    },
    invitesFrozen: 'Issuing new invite codes is temporarily paused due to budget protection.',
    inviteCreated: (code, deepLink, remaining) =>
      [
        `🎟 New invite code created: ${code}`,
        deepLink ? `Share link: ${deepLink}` : `Your friend can activate it with: /redeem ${code}`,
        `Remaining invite quota: ${remaining}`,
      ].join('\n'),
    inviteQuotaExhausted: 'You have used your entire invite quota.',
    inviteSummary: ({ quota, remaining, referredCount, activeCodes }) =>
      [
        '🎟 Your Sprezzo Invites:',
        `• Remaining invite quota: ${remaining} of ${quota}`,
        `• Friends joined via your codes: ${referredCount}`,
        activeCodes.length > 0 ? `• Active codes: ${activeCodes.join(', ')}` : '• No active unused codes yet.',
        '',
        'Tap the button below or send /invite new to generate a one-time invite code.',
      ].join('\n'),
    consentRequired:
      'Before your first AI outfit critique, please review and accept our EULA, Terms of Service, Privacy Policy, and AI Styling Disclaimer using the buttons below.',
    consentAccepted: '✅ Consent saved! Send a full-length outfit photo and I’ll review it in 15–30 seconds.',
    consentAcceptedAnalyzing: '✅ Consent saved! Reviewing the photo you just sent…',
    legalSummary: (version, accepted) =>
      [
        `📜 Sprezzo Legal Documents (version ${version}):`,
        `Consent status: ${accepted ? '✅ accepted' : '⏳ pending confirmation'}`,
        '',
        '• EULA — personal AS-IS service license (MIT open-source codebase).',
        '• Terms of Service — invite preview rules & fair usage anti-abuse limits.',
        '• Privacy Policy — Zero-EXIF/GPS, no facial recognition, no model training, 1-click /delete_me.',
        '• AI Disclaimer — subjective styling guidance only, not professional advice.',
        '',
        'Select a document below to read the full text, or tap Accept.',
      ].join('\n'),
    langPrompt: (current) => `Choose your language for bot messages and outfit critiques (current: ${current.toUpperCase()}):`,
    langUpdated: 'All set — I’ll reply and review your outfits in English 🇬🇧.',
    startWelcome: [
      'Hi! I’m Sprezzo — honest outfit feedback with zero questionnaires.',
      '',
      'Send a full-length photo (optionally with occasion/weather) and get one concrete fix in 15–30 seconds. Your closet builds itself.',
      '',
      '🔒 EXIF/GPS stripped before saving, no face recognition. Full command list — /help.',
    ].join('\n'),
    exportReady: (looks, items) =>
      `Export ready: ${looks} looks, ${items} garments. Download the full JSON in the "Data" tab of the Mini App.`,
    hardDeleted: 'All your looks, wardrobe items, style rules, and photos have been permanently deleted.',
    outfitHeader: (occasion) => `Outfit suggestions from your real closet${occasion ? ` (${occasion})` : ''}:`,
    capsuleEmpty:
      'Your passive closet has no items for a capsule yet. Send 1–2 morning selfies and I will pack a capsule from your real wardrobe.',
    capsuleHeader: (days, occasion, count, list) =>
      `${days}-day capsule (${occasion}):\nItems to pack: ${count} — ${list}`,
    capsuleDay: (day, text) => `Day ${day}: ${text}`,
    capsuleGapsHeader: 'Wardrobe gaps:',
    styleReset: 'Style preferences reset to default (direct honest tone, medium strictness).',
    styleDefault: [
      'Active mode: default (direct honest tone, medium strictness, zero flattery).',
      '',
      'To customize your voice, just write a normal message in chat:',
      '• "softer tone, be gentler"',
      '• "be stricter and more critical"',
      '• "target aesthetic: sprezzatura" or "90s minimalism"',
      '• /style reset — return to default mode.',
    ].join('\n'),
    styleCustomHeader: () => 'Your style preferences:',
    styleToneLine: (tone, strictness) => `• Tone: ${tone} (strictness: ${strictness})`,
    styleAestheticLine: (aesthetic) => `• Target aesthetic: ${aesthetic}`,
    styleHardPrefsLine: (prefs) => `• Hard preferences: ${prefs}`,
    styleCustomRulesLine: (rules) => `• Custom rules: ${rules}`,
    styleCustomFooter: 'Write how to adjust the tone, or send /style reset to go back to defaults.',
    styleUpdatedHeader: () => 'Updated your style preferences:',
    styleUpdatedFooter: 'Your next review will follow this. Say "reset style" anytime to undo.',
    helpText: [
      'Sprezzo — Command Reference:',
      '',
      '📸 Send a full-length mirror selfie (add occasion/weather caption) — get an honest critique and auto-build your closet.',
      '💬 Send any text styling instruction — customize tone or aesthetic (e.g. "softer tone" or "target aesthetic: minimal").',
      '',
      'Free closet commands ($0 API):',
      '• /outfit [occasion] — 2–3 ready outfits from items you own',
      '• /capsule [days occasion] — travel capsule (e.g. /capsule 3 business trip rain)',
      '• /digest — 7-day wardrobe digest & underworn gems',
      '• /style — inspect style overlay (/style reset to reset)',
      '• /invite — referral invites (/invite new to create a code)',
      '• /lang — switch language (RU / EN / DE)',
      '• /legal — EULA, Terms, Privacy Policy & AI Disclaimer',
      '• /feedback <text> — send anonymized feedback directly to the product agent',
      '',
      'Privacy & Data:',
      '• /export — export your data (JSON in Mini App)',
      '• /delete_me — permanently wipe all photos, looks, and closet data (D1 + R2)',
    ].join('\n'),
    feedbackPrompt: [
      'Send your feedback, idea, or bug report in one message after the command, e.g.:',
      '/feedback missed my navy blazer from last week',
      '',
      'Delivered anonymously to the Sprezzo product agent with zero link to your photos or identity ($0).',
    ].join('\n'),
    feedbackRateLimited: 'Daily /feedback limit (10/day) reached. Please try again tomorrow.',
    feedbackSubmitted:
      'Thank you! Sent anonymously to the Sprezzo product agent (zero link to your photos or identity).',
    photoTooLarge: 'Photo is too large (>10 MB). Please send a standard compressed image.',
    monthlyLimitReached: (limit) =>
      `Monthly beta critique limit (${limit}) reached. Your closet and history remain fully available in the Mini App.`,
    dedupNotice: 'This exact photo was already analyzed earlier (repeat check cost $0 and used no quota):',
    hourlyRateLimited: (limit) =>
      `Anti-abuse guard active: max ${limit} new photos per hour. Try again next hour — /outfit, /capsule, and /digest remain unlimited ($0).`,
    privacyReceipt: '\n\n🔒 EXIF/GPS stripped, no facial recognition.',
    budgetKillSwitch:
      'Beta monthly AI budget is temporarily paused (safety cap reached). Your wardrobe and history stay available in the Mini App.',
    userQuotaExceeded: (metric) =>
      `Your hard anti-abuse quota (${metric}) has been reached. Paid AI calls are paused until the window resets. Free $0 commands (/outfit, /capsule, /digest) remain available.`,
    photoError: (safeMsg) =>
      `Could not analyze this photo (${safeMsg}). Please try again later — the error has been logged.`,
    defaultTripOccasion: 'trip',
    linkCodeCreated: (code) =>
      [
        `🔗 One-time link code for the Sprezzo iPhone app (valid for 15 minutes):`,
        '',
        `${code}`,
        '',
        'Open Sprezzo on iPhone → Closet → “Link with @SprezzoBot” and enter this code to sync your looks and wardrobe.',
      ].join('\n'),
    quickOutfitBtn: '👔 What to wear today',
    quickDigestBtn: '📊 Weekly digest',
    questionFallback: (hasLastLook, lastTip) =>
      hasLastLook && lastTip
        ? `Based on your latest look, I’d start with this swap:\n“${lastTip}”\n\nSend a photo after trying it (e.g. different shoes) and I’ll compare Before → After. I didn’t change your style preferences.`
        : 'Send a full-length outfit photo so I can give a concrete answer and swap idea. I didn’t change your style preferences.',
    greetingReply: (hasWardrobe) =>
      hasWardrobe
        ? 'Hey! Send a new outfit photo for a review, or pick a ready option from your closet below.'
        : 'Hey! Send a full-length outfit photo — I’ll review it in 15–30 seconds and start building your closet.',
    unrecognizedTextHint:
      'I left your style preferences untouched. Send an outfit photo for feedback, tap a button below, or describe a tone preference (e.g. "softer tone").',
    styleToneLabel: (tone, strictness) => `• Tone: ${tone} (strictness: ${strictness})`,
  },
  de: {
    languageName: 'Deutsch',
    openMiniAppBtn: 'Meine Garderobe öffnen',
    openWardrobeBtn: 'Garderobe öffnen',
    confirmItemBtn: (_code, title) => `✓ Bestätigen: ${title.slice(0, 32)}`,
    usefulBtn: '👍 Hilfreich',
    wrongFactBtn: '⚠️ Faktenfehler',
    afterCheckBtn: '🔄 Geändertes Outfit prüfen',
    afterCheckArmedAck: 'Bereit für dein neues Foto (60 Min.)',
    afterCheckPrompt:
      '🔄 Vorher → Nachher-Modus ist 60 Minuten aktiv. Sende das Foto nach deiner Anpassung — ich vergleiche es direkt mit dem vorherigen Look.',
    afterCheckLookMissingAck: 'Ursprünglicher Look nicht gefunden',
    improvedBtn: '✨ Sieht besser aus',
    sameBtn: '➖ Nicht besser',
    improvedAck: 'Super! Vermerkt, dass die Anpassung dein Outfit verbessert hat.',
    sameAck: 'Verstanden! Vermerkt — hilft uns, die Empfehlungen zu schärfen.',
    acceptLegalBtn: '✅ EULA & Datenschutz akzeptieren',
    legalOverviewBtn: '📜 EULA / Datenschutz',
    createInviteBtn: '🎟 Einladung erstellen',
    itemConfirmedAck: 'Kleidungsstück in deiner Garderobe bestätigt',
    itemNotFoundAck: 'Kleidungsstück nicht gefunden',
    usefulAck: 'Danke! Hilfreicher Tipp vermerkt.',
    wrongFactAck: 'Faktenfehler vermerkt! Details kannst du per /feedback <Text> senden',
    okAck: 'OK',
    bannedNotice: 'Der Zugang zu diesem Konto wurde vom Administrator gesperrt.',
    inviteRequired:
      'Sprezzo befindet sich im geschlossenen Private Preview (nur auf Einladung). Nutze einen Einladungslink oder löse deinen Code mit /redeem <CODE> ein.',
    inviteRedeemed: (code) => `🎟 Einladung ${code} aktiviert! Willkommen im Sprezzo Private Preview.`,
    inviteError: (reason) => {
      switch (reason) {
        case 'already_redeemed':
          return 'Für dieses Konto wurde bereits ein Einladungscode eingelöst.';
        case 'self_referral':
          return 'Du kannst deinen eigenen Einladungscode nicht einlösen.';
        case 'exhausted':
          return 'Dieser Einladungscode wurde bereits vollständig verwendet.';
        case 'expired':
          return 'Dieser Einladungscode ist abgelaufen.';
        case 'revoked':
          return 'Dieser Einladungscode wurde widerrufen.';
        default:
          return 'Einladungscode nicht gefunden. Bitte prüfe die Eingabe.';
      }
    },
    invitesFrozen: 'Neue Einladungen sind wegen des Budget-Schutzlimits vorübergehend pausiert.',
    inviteCreated: (code, deepLink, remaining) =>
      [
        `🎟 Neuer Einladungscode erstellt: ${code}`,
        deepLink ? `Link zum Teilen: ${deepLink}` : `Aktivierung im Bot mit: /redeem ${code}`,
        `Verbleibendes Kontingent: ${remaining}`,
      ].join('\n'),
    inviteQuotaExhausted: 'Dein Einladungskontingent ist aufgebraucht.',
    inviteSummary: ({ quota, remaining, referredCount, activeCodes }) =>
      [
        '🎟 Deine Sprezzo-Einladungen:',
        `• Verfügbare Codes: ${remaining} von ${quota}`,
        `• Eingeladene Freunde: ${referredCount}`,
        activeCodes.length > 0 ? `• Aktive Codes: ${activeCodes.join(', ')}` : '• Noch keine aktiven ungenutzten Codes.',
        '',
        'Tippe unten oder sende /invite new für einen neuen Einmal-Code.',
      ].join('\n'),
    consentRequired:
      'Bitte lies und akzeptiere vor deiner ersten KI-Outfit-Analyse die EULA, Nutzungsbedingungen, Datenschutzerklärung und den KI-Styling-Hinweis über die Buttons unten.',
    consentAccepted: '✅ Zustimmung gespeichert! Sende jetzt einfach ein Ganzkörper-Foto deines Outfits.',
    consentAcceptedAnalyzing: '✅ Zustimmung gespeichert! Ich analysiere jetzt dein Foto…',
    legalSummary: (version, accepted) =>
      [
        `📜 Rechtliche Dokumente von Sprezzo (Version ${version}):`,
        `Zustimmungsstatus: ${accepted ? '✅ akzeptiert' : '⏳ noch nicht bestätigt'}`,
        '',
        '• EULA — persönliche Nutzungslizenz „wie besehen“ (MIT Open-Source-Code).',
        '• Nutzungsbedingungen — Einladungszugang & harte Anti-Missbrauchs-Limits.',
        '• Datenschutz — Zero-EXIF/GPS, keine Gesichtserkennung, kein Modell-Training, 1-Klick-/delete_me.',
        '• KI-Hinweis — subjektive Stil-Empfehlungen, keine professionelle Beratung.',
        '',
        'Wähle unten ein Dokument zum Lesen oder tippe auf Akzeptieren.',
      ].join('\n'),
    langPrompt: (current) => `Wähle deine Sprache für Bot und Outfit-Kritiken (aktuell: ${current.toUpperCase()}):`,
    langUpdated: 'Alles klar — ich antworte und bewerte deine Outfits jetzt auf Deutsch 🇩🇪.',
    startWelcome: [
      'Hallo! Ich bin Sprezzo — ehrliches Outfit-Feedback ohne Fragebögen.',
      '',
      'Sende ein Ganzkörper-Foto (optional mit Anlass/Wetter) und du bekommst in 15–30 Sekunden einen konkreten Tipp. Dein Schrank füllt sich nebenbei.',
      '',
      '🔒 EXIF/GPS werden vor dem Speichern entfernt, keine Gesichtserkennung. Alle Befehle — /help.',
    ].join('\n'),
    exportReady: (looks, items) =>
      `Export bereit: ${looks} Looks, ${items} Kleidungsstücke. Vollständiger JSON-Download im Tab „Daten“ der Mini App.`,
    hardDeleted: 'Alle deine Looks, Kleidungsstücke, Stilregeln und Fotos wurden endgültig gelöscht.',
    outfitHeader: (occasion) => `Outfit-Vorschläge aus deinem echten Kleiderschrank${occasion ? ` (${occasion})` : ''}:`,
    capsuleEmpty:
      'Dein passiver Kleiderschrank enthält noch keine Teile für eine Reisekapsel. Sende 1–2 Morgen-Selfies, dann erstelle ich eine Kapsel aus deiner echten Garderobe.',
    capsuleHeader: (days, occasion, count, list) =>
      `Reisekapsel für ${days} Tage (${occasion}):\nTeile für den Koffer: ${count} — ${list}`,
    capsuleDay: (day, text) => `Tag ${day}: ${text}`,
    capsuleGapsHeader: 'Lücken im Schrank:',
    styleReset: 'Stil-Einstellungen auf Standard zurückgesetzt (direkter ehrlicher Ton, mittlere Strenge).',
    styleDefault: [
      'Aktiver Modus: Standard (direkter ehrlicher Ton, mittlere Strenge, ohne Schmeichelei).',
      '',
      'Zum Anpassen schreib einfach eine normale Nachricht in den Chat:',
      '• „sanfterer Ton, bitte freundlicher“',
      '• „sei strenger und kritischer“',
      '• „mein Stilziel ist sprezzatura“ oder „90er Minimalismus“',
      '• /style reset — zurück zum Standard.',
    ].join('\n'),
    styleCustomHeader: () => 'Deine Stil-Einstellungen:',
    styleToneLine: (tone, strictness) => `• Ton: ${tone} (Strenge: ${strictness})`,
    styleAestheticLine: (aesthetic) => `• Stilziel: ${aesthetic}`,
    styleHardPrefsLine: (prefs) => `• Feste Vorlieben: ${prefs}`,
    styleCustomRulesLine: (rules) => `• Eigene Regeln: ${rules}`,
    styleCustomFooter: 'Schreib, wie ich den Ton anpassen soll, oder /style reset für Standard.',
    styleUpdatedHeader: () => 'Stil-Einstellungen aktualisiert:',
    styleUpdatedFooter: 'Dein nächstes Feedback nutzt diese Regel. Zurücksetzen per /style reset.',
    helpText: [
      'Sprezzo — Befehlsübersicht:',
      '',
      '📸 Sende ein Ganzkörper-Selfie (mit Anlass/Wetter) — erhalte eine ehrliche Kritik und baue deinen Schrank passiv auf.',
      '💬 Schreibe eine beliebige Stil-Anweisung — passe Ton oder Ästhetik an (z. B. „sanfterer Ton“ oder „Minimalismus“).',
      '',
      'Kostenlose Schrank-Befehle ($0 API):',
      '• /outfit [Anlass] — 2–3 Outfits aus deinen eigenen Teilen',
      '• /capsule [Tage Anlass] — Reisekapsel (z. B. /capsule 3 Geschäftsreise Regen)',
      '• /digest — 7-Tage-Garderoben-Digest & selten getragene Teile',
      '• /style — Stil-Overlay ansehen (/style reset zum Zurücksetzen)',
      '• /invite — Empfehlungs-Einladungen (/invite new für neuen Code)',
      '• /lang — Sprache wechseln (RU / EN / DE)',
      '• /legal — EULA, Nutzungsbedingungen, Datenschutz & KI-Hinweis',
      '• /feedback <Text> — anonymes Feedback direkt an den Produkt-Agenten',
      '',
      'Datenschutz & Daten:',
      '• /export — Datenexport (JSON in der Mini App)',
      '• /delete_me — alle Fotos, Looks und Garderobendaten endgültig löschen (D1 + R2)',
    ].join('\n'),
    feedbackPrompt: [
      'Sende dein Feedback, eine Idee oder einen Bug-Report direkt nach dem Befehl, z. B.:',
      '/feedback hat meinen marineblauen Blazer nicht wiedererkannt',
      '',
      'Wird anonym an den Sprezzo-Produkt-Agenten übermittelt — ohne Verknüpfung zu Fotos oder Identität ($0).',
    ].join('\n'),
    feedbackRateLimited: 'Tageslimit für /feedback (10/Tag) erreicht. Bitte versuche es morgen erneut.',
    feedbackSubmitted:
      'Danke! Anonym an den Sprezzo-Produkt-Agenten gesendet (ohne Verknüpfung zu Fotos oder Identität).',
    photoTooLarge: 'Foto ist zu groß (>10 MB). Bitte sende ein normales Foto.',
    monthlyLimitReached: (limit) =>
      `Monatliches Beta-Limit (${limit} Analysen) erreicht. Garderobe und Verlauf bleiben in der Mini App verfügbar.`,
    dedupNotice: 'Dieses Foto wurde bereits analysiert (keine KI-Kosten, kein Kontingent verbraucht):',
    hourlyRateLimited: (limit) =>
      `Schutzlimit aktiv: max. ${limit} neue Fotos pro Stunde. Versuch es nächste Stunde wieder — /outfit, /capsule und /digest bleiben unbegrenzt ($0).`,
    privacyReceipt: '\n\n🔒 EXIF/GPS entfernt, keine Gesichtserkennung.',
    budgetKillSwitch:
      'Das monatliche KI-Budget der Beta ist vorübergehend pausiert (Schutzlimit). Deine Garderobe bleibt in der Mini App verfügbar.',
    userQuotaExceeded: (metric) =>
      `Dein persönliches Anti-Missbrauchs-Limit (${metric}) wurde erreicht. Kostenpflichtige KI-Aufrufe sind bis zum Reset pausiert. Kostenlose $0-Befehle (/outfit, /capsule, /digest) bleiben aktiv.`,
    photoError: (safeMsg) =>
      `Foto konnte nicht analysiert werden (${safeMsg}). Bitte versuche es später erneut — der Fehler wurde protokolliert.`,
    defaultTripOccasion: 'Reise',
    linkCodeCreated: (code) =>
      [
        `🔗 Einmal-Code für die Sprezzo iPhone-App (15 Minuten gültig):`,
        '',
        `${code}`,
        '',
        'Öffne Sprezzo auf dem iPhone → Schrank → „Mit @SprezzoBot verbinden“ und gib diesen Code ein — alle Looks und Teile werden synchronisiert.',
      ].join('\n'),
    quickOutfitBtn: '👔 Was heute anziehen',
    quickDigestBtn: '📊 Wochenüberblick',
    questionFallback: (hasLastLook, lastTip) =>
      hasLastLook && lastTip
        ? `Zu deinem letzten Look würde ich hier starten:\n„${lastTip}“\n\nSende ein neues Foto nach der Anpassung — ich vergleiche Vorher → Nachher. Deine Stil-Einstellungen blieben unverändert.`
        : 'Sende ein Ganzkörper-Foto, damit ich dir konkret helfen kann. Deine Stil-Einstellungen blieben unverändert.',
    greetingReply: (hasWardrobe) =>
      hasWardrobe
        ? 'Hallo! Sende ein neues Outfit-Foto oder wähle unten einen Vorschlag aus deinem Schrank.'
        : 'Hallo! Sende ein Ganzkörper-Foto — ich bewerte es in 15–30 Sekunden und baue deinen Schrank auf.',
    unrecognizedTextHint:
      'Deine Stil-Einstellungen blieben unverändert. Sende ein Foto, nutze die Buttons unten oder beschreibe den gewünschten Ton (z. B. „sanfterer Ton“).',
    styleToneLabel: (tone, strictness) => {
      const toneMap: Record<string, string> = {
        gentle: 'sanft',
        direct: 'direkt',
        strict: 'streng',
        custom: 'individuell',
      };
      const strictMap: Record<string, string> = {
        low: 'niedrig',
        medium: 'mittel',
        high: 'hoch',
      };
      return `• Ton: ${toneMap[tone] ?? tone} (Strenge: ${strictMap[strictness] ?? strictness})`;
    },
  },
};

export function getBotMessages(locale: Locale): BotMessages {
  return BOT_MESSAGES[locale] ?? BOT_MESSAGES.ru;
}
