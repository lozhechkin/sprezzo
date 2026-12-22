export type Locale = 'ru' | 'en' | 'de';

export function normalizeLocale(raw?: string | null, fallback: Locale = 'ru'): Locale {
  if (!raw) return fallback;
  const code = raw.trim().toLowerCase().split(/[-_]/)[0] ?? '';
  if (code === 'ru' || code === 'uk' || code === 'be') return 'ru';
  if (code === 'de') return 'de';
  if (code === 'en') return 'en';
  return fallback;
}

export function detectInitialLocale(): Locale {
  if (typeof navigator !== 'undefined' && navigator.language) {
    return normalizeLocale(navigator.language, 'en');
  }
  return 'ru';
}

export interface MiniAppStrings {
  eyebrow: string;
  previewPill: string;
  navAria: string;
  tabLooks: (n: number) => string;
  tabWardrobe: (n: number) => string;
  tabStyle: string;
  tabData: string;
  loadError: string;
  bannedTitle: string;
  bannedBody: string;
  consentTitle: string;
  consentBody: string;
  consentAcceptBtn: string;
  consentAcceptedMsg: string;
  looksEmptyTitle: string;
  looksEmptyBody: string;
  lookAlt: string;
  whatWorks: string;
  constraint: (kind: string) => string;
  probe: string;
  afterCheckBadge: (beforeScore: number | null, afterScore: number | null) => string;
  digestBadge: string;
  digestLooks: (n: number, avg: number | null) => string;
  underwornLabel: string;
  capsuleDaysAria: string;
  capsuleOccasionPlaceholder: string;
  capsuleOccasionAria: string;
  capsuleBuildBtn: string;
  capsuleResultTitle: (days: number, occasion: string) => string;
  capsuleFewItems: string;
  capsuleGapsLabel: string;
  mergeBannerPrefix: string;
  mergeCancel: string;
  mergedMsg: string;
  wardrobeEmptyTitle: string;
  wardrobeEmptyBody: string;
  wearCount: (n: number) => string;
  confirmedTag: string;
  pendingTag: string;
  confirmBtn: string;
  mergeHereBtn: string;
  mergeBtn: string;
  deleteBtn: string;
  styleTitle: string;
  styleSubtitle: string;
  toneLabel: string;
  strictnessLabel: string;
  aestheticLabel: string;
  resetStyleBtn: string;
  defaultStyleNote: string;
  stylePlaceholder: string;
  saveStyleBtn: string;
  styleSavedMsg: string;
  styleResetMsg: string;
  quotaExceededMsg: string;
  invitesTitle: string;
  invitesStats: (remaining: number, quota: number, referred: number) => string;
  createInviteBtn: string;
  noInvitesYet: string;
  inviteCreatedMsg: (code: string) => string;
  inviteFrozenMsg: string;
  legalTitle: string;
  legalReadBtn: string;
  legalHideBtn: string;
  privacyTitle: string;
  privacyBody: string;
  exportBtn: string;
  deleteAccountBtn: string;
  deleteAccountConfirm: string;
  accountDeletedMsg: string;
  defaultCapsuleOccasion: string;
}

export const MINIAPP_STRINGS: Record<Locale, MiniAppStrings> = {
  ru: {
    eyebrow: "Tailor's Ledger",
    previewPill: 'Preview',
    navAria: 'Разделы',
    tabLooks: (n) => `Образы (${n})`,
    tabWardrobe: (n) => `Гардероб (${n})`,
    tabStyle: 'Стиль',
    tabData: 'Данные',
    loadError: 'Не удалось загрузить данные. Откройте Mini App из Telegram-бота.',
    bannedTitle: 'Доступ ограничен',
    bannedBody: 'Доступ к этому аккаунту ограничен администратором сервиса.',
    consentTitle: 'Правовое согласие (EULA и Приватность)',
    consentBody:
      'Перед первым AI-разбором подтверди согласие с Лицензионным соглашением (EULA), Условиями использования, Политикой конфиденциальности (Zero-EXIF/GPS, без распознавания лиц) и Дисклеймером AI-стилиста.',
    consentAcceptBtn: 'Принять EULA и Политику',
    consentAcceptedMsg: 'Согласие сохранено.',
    looksEmptyTitle: 'Пока нет образов',
    looksEmptyBody: 'Пришли утреннее селфи в Telegram-бот — здесь автоматически появятся разбор и вещи.',
    lookAlt: 'Образ',
    whatWorks: 'Что работает',
    constraint: (kind) => `Ограничение (${kind})`,
    probe: 'Проба',
    afterCheckBadge: (before, after) =>
      before !== null && after !== null ? `До → После · ${before}/10 → ${after}/10` : 'Проверка после правки',
    digestBadge: 'Дайджест · 7 дней · $0',
    digestLooks: (n, avg) => `Образов: ${n}${avg !== null ? ` · ср. ${avg}/10` : ''}`,
    underwornLabel: 'Залежались в шкафу:',
    capsuleDaysAria: 'Дней в поездке',
    capsuleOccasionPlaceholder: 'Повод поездки',
    capsuleOccasionAria: 'Повод поездки',
    capsuleBuildBtn: 'Собрать капсулу ($0)',
    capsuleResultTitle: (days, occasion) => `Капсула на ${days} дн. (${occasion}):`,
    capsuleFewItems: 'пока мало вещей',
    capsuleGapsLabel: 'Пробелы:',
    mergeBannerPrefix: 'Выбери целевую вещь для склейки дубля или ',
    mergeCancel: 'отмени',
    mergedMsg: 'Вещи объединены.',
    wardrobeEmptyTitle: 'Гардероб соберётся сам',
    wardrobeEmptyBody: 'Не нужно фотографировать шкаф — просто присылай образы в чат.',
    wearCount: (n) => `Выходов: ${n}`,
    confirmedTag: '· ✓ подтверждено',
    pendingTag: '· ждёт 1-tap',
    confirmBtn: '✓ Подтвердить',
    mergeHereBtn: 'Склеить сюда',
    mergeBtn: 'Склеить дубль',
    deleteBtn: 'Удалить',
    styleTitle: 'Критика 2.0 + твой слой',
    styleSubtitle:
      'По умолчанию — прямой объективный разбор без лести. Можно менять тон и эстетику прямо в Telegram или здесь.',
    toneLabel: 'Тон:',
    strictnessLabel: 'Строгость:',
    aestheticLabel: 'Ориентир:',
    resetStyleBtn: 'Сбросить к базовой «Критике 2.0»',
    defaultStyleNote: 'Активен базовый протокол «Критика 2.0».',
    stylePlaceholder: 'Например: смягчи тон, ориентир — sprezzatura / эстетика 90-х',
    saveStyleBtn: 'Сохранить слой стиля',
    styleSavedMsg: 'Стилевой слой обновлён.',
    styleResetMsg: 'Сброшено к базовой «Критике 2.0».',
    quotaExceededMsg: 'Сработал защитный лимит запросов/токенов. Попробуй позже.',
    invitesTitle: 'Приглашения в превью',
    invitesStats: (rem, quota, ref) => `Доступно: ${rem} из ${quota} · Присоединилось по твоим кодам: ${ref}`,
    createInviteBtn: 'Создать код приглашения',
    noInvitesYet: 'Коды приглашений ещё не созданы.',
    inviteCreatedMsg: (code) => `Код приглашения создан: ${code}`,
    inviteFrozenMsg: 'Выдача новых приглашений временно на паузе.',
    legalTitle: 'EULA, Условия, Конфиденциальность и Дисклеймер',
    legalReadBtn: 'Показать документы',
    legalHideBtn: 'Скрыть документы',
    privacyTitle: 'Приватность и контроль',
    privacyBody: 'EXIF и GPS удаляются до сохранения. Распознавания лиц и обучения моделей на твоих фото нет.',
    exportBtn: 'Скачать JSON-экспорт',
    deleteAccountBtn: 'Удалить аккаунт и фото',
    deleteAccountConfirm: 'Удалить все образы, вещи и фотографии безвозвратно?',
    accountDeletedMsg: 'Аккаунт и все медиафайлы полностью удалены.',
    defaultCapsuleOccasion: 'командировка',
  },
  en: {
    eyebrow: "Tailor's Ledger",
    previewPill: 'Preview',
    navAria: 'Sections',
    tabLooks: (n) => `Looks (${n})`,
    tabWardrobe: (n) => `Closet (${n})`,
    tabStyle: 'Style',
    tabData: 'Data',
    loadError: 'Could not load your data. Please open the Mini App from the Telegram bot.',
    bannedTitle: 'Access Restricted',
    bannedBody: 'Access to this account has been suspended by the service administrator.',
    consentTitle: 'Legal Consent (EULA & Privacy)',
    consentBody:
      'Before your first AI critique, please accept the EULA, Terms of Service, Privacy Policy (Zero-EXIF/GPS, no facial recognition), and AI Styling Disclaimer.',
    consentAcceptBtn: 'Accept EULA & Privacy',
    consentAcceptedMsg: 'Consent saved.',
    looksEmptyTitle: 'No looks yet',
    looksEmptyBody: 'Send a morning mirror selfie in Telegram — your critique and passive closet will appear here.',
    lookAlt: 'Outfit look',
    whatWorks: 'What works',
    constraint: (kind) => `Constraint (${kind})`,
    probe: 'Try next',
    afterCheckBadge: (before, after) =>
      before !== null && after !== null ? `Before → After · ${before}/10 → ${after}/10` : 'After-change check',
    digestBadge: 'Digest · 7 days · $0',
    digestLooks: (n, avg) => `Looks: ${n}${avg !== null ? ` · avg ${avg}/10` : ''}`,
    underwornLabel: 'Underworn gems:',
    capsuleDaysAria: 'Trip days',
    capsuleOccasionPlaceholder: 'Trip occasion',
    capsuleOccasionAria: 'Trip occasion',
    capsuleBuildBtn: 'Build capsule ($0)',
    capsuleResultTitle: (days, occasion) => `${days}-day capsule (${occasion}):`,
    capsuleFewItems: 'too few items yet',
    capsuleGapsLabel: 'Gaps:',
    mergeBannerPrefix: 'Pick the target garment to merge into, or ',
    mergeCancel: 'cancel',
    mergedMsg: 'Garments merged.',
    wardrobeEmptyTitle: 'Your closet builds itself',
    wardrobeEmptyBody: 'No manual cataloguing required — just send outfit selfies in chat.',
    wearCount: (n) => `Worn: ${n}x`,
    confirmedTag: '· ✓ confirmed',
    pendingTag: '· awaiting 1-tap',
    confirmBtn: '✓ Confirm',
    mergeHereBtn: 'Merge here',
    mergeBtn: 'Merge duplicate',
    deleteBtn: 'Delete',
    styleTitle: 'Critique 2.0 + your layer',
    styleSubtitle:
      'Default is direct, objective critique with zero flattery. Customize tone and aesthetic in Telegram or right here.',
    toneLabel: 'Tone:',
    strictnessLabel: 'Strictness:',
    aestheticLabel: 'Target aesthetic:',
    resetStyleBtn: 'Reset to default Critique 2.0',
    defaultStyleNote: 'Default Critique 2.0 protocol is active.',
    stylePlaceholder: 'e.g. softer tone, target aesthetic: sprezzatura / 90s minimalism',
    saveStyleBtn: 'Save style overlay',
    styleSavedMsg: 'Style overlay updated.',
    styleResetMsg: 'Reset to default Critique 2.0.',
    quotaExceededMsg: 'Anti-abuse quota reached. Please try again later.',
    invitesTitle: 'Private Preview Invites',
    invitesStats: (rem, quota, ref) => `Remaining: ${rem} of ${quota} · Friends joined: ${ref}`,
    createInviteBtn: 'Create invite code',
    noInvitesYet: 'No invite codes generated yet.',
    inviteCreatedMsg: (code) => `Invite code created: ${code}`,
    inviteFrozenMsg: 'Issuing new invites is temporarily paused.',
    legalTitle: 'EULA, Terms, Privacy Policy & AI Disclaimer',
    legalReadBtn: 'Read legal documents',
    legalHideBtn: 'Hide legal documents',
    privacyTitle: 'Privacy & Control',
    privacyBody: 'EXIF and GPS are stripped before storage. Zero facial recognition and zero model training on your photos.',
    exportBtn: 'Download JSON export',
    deleteAccountBtn: 'Delete account & photos',
    deleteAccountConfirm: 'Permanently delete all looks, wardrobe items, and photos?',
    accountDeletedMsg: 'Account and all media permanently deleted.',
    defaultCapsuleOccasion: 'business trip',
  },
  de: {
    eyebrow: "Tailor's Ledger",
    previewPill: 'Preview',
    navAria: 'Bereiche',
    tabLooks: (n) => `Looks (${n})`,
    tabWardrobe: (n) => `Schrank (${n})`,
    tabStyle: 'Stil',
    tabData: 'Daten',
    loadError: 'Daten konnten nicht geladen werden. Bitte öffne die Mini App über den Telegram-Bot.',
    bannedTitle: 'Zugang gesperrt',
    bannedBody: 'Der Zugang zu diesem Konto wurde vom Administrator gesperrt.',
    consentTitle: 'Rechtliche Zustimmung (EULA & Datenschutz)',
    consentBody:
      'Bitte akzeptiere vor deiner ersten KI-Analyse die EULA, Nutzungsbedingungen, Datenschutzerklärung (Zero-EXIF/GPS, keine Gesichtserkennung) und den KI-Styling-Hinweis.',
    consentAcceptBtn: 'EULA & Datenschutz akzeptieren',
    consentAcceptedMsg: 'Zustimmung gespeichert.',
    looksEmptyTitle: 'Noch keine Looks',
    looksEmptyBody: 'Sende ein Morgen-Selfie im Telegram-Bot — hier erscheinen Analyse und Kleiderschrank automatisch.',
    lookAlt: 'Outfit-Look',
    whatWorks: 'Was funktioniert',
    constraint: (kind) => `Einschränkung (${kind})`,
    probe: 'Nächster Versuch',
    afterCheckBadge: (before, after) =>
      before !== null && after !== null ? `Vorher → Nachher · ${before}/10 → ${after}/10` : 'Prüfung nach Anpassung',
    digestBadge: 'Digest · 7 Tage · $0',
    digestLooks: (n, avg) => `Looks: ${n}${avg !== null ? ` · Ø ${avg}/10` : ''}`,
    underwornLabel: 'Selten getragen:',
    capsuleDaysAria: 'Reisetage',
    capsuleOccasionPlaceholder: 'Reiseanlass',
    capsuleOccasionAria: 'Reiseanlass',
    capsuleBuildBtn: 'Kapsel erstellen ($0)',
    capsuleResultTitle: (days, occasion) => `Kapsel für ${days} Tage (${occasion}):`,
    capsuleFewItems: 'noch zu wenige Teile',
    capsuleGapsLabel: 'Lücken:',
    mergeBannerPrefix: 'Wähle das Ziel-Kleidungsstück zum Zusammenführen oder ',
    mergeCancel: 'abbrechen',
    mergedMsg: 'Kleidungsstücke zusammengeführt.',
    wardrobeEmptyTitle: 'Dein Schrank baut sich selbst auf',
    wardrobeEmptyBody: 'Kein manuelles Katalogisieren nötig — sende einfach Outfit-Selfies im Chat.',
    wearCount: (n) => `Getragen: ${n}x`,
    confirmedTag: '· ✓ bestätigt',
    pendingTag: '· wartet auf 1-Tipp',
    confirmBtn: '✓ Bestätigen',
    mergeHereBtn: 'Hier zusammenführen',
    mergeBtn: 'Duplikat zusammenführen',
    deleteBtn: 'Löschen',
    styleTitle: 'Kritik 2.0 + dein Stil-Overlay',
    styleSubtitle:
      'Standard ist direkte, objektive Kritik ohne Schmeichelei. Passe Ton und Ästhetik im Chat oder hier an.',
    toneLabel: 'Ton:',
    strictnessLabel: 'Strenge:',
    aestheticLabel: 'Stilziel:',
    resetStyleBtn: 'Auf Standard „Kritik 2.0“ zurücksetzen',
    defaultStyleNote: 'Standard-Protokoll „Kritik 2.0“ ist aktiv.',
    stylePlaceholder: 'z. B. sanfterer Ton, Stilziel: sprezzatura / 90er Minimalismus',
    saveStyleBtn: 'Stil-Overlay speichern',
    styleSavedMsg: 'Stil-Overlay aktualisiert.',
    styleResetMsg: 'Auf Standard „Kritik 2.0“ zurückgesetzt.',
    quotaExceededMsg: 'Anti-Missbrauchs-Kontingent erreicht. Bitte später erneut versuchen.',
    invitesTitle: 'Private-Preview-Einladungen',
    invitesStats: (rem, quota, ref) => `Verfügbar: ${rem} von ${quota} · Eingeladene Freunde: ${ref}`,
    createInviteBtn: 'Einladungscode erstellen',
    noInvitesYet: 'Noch keine Einladungscodes erstellt.',
    inviteCreatedMsg: (code) => `Einladungscode erstellt: ${code}`,
    inviteFrozenMsg: 'Neue Einladungen sind vorübergehend pausiert.',
    legalTitle: 'EULA, Nutzungsbedingungen, Datenschutz & KI-Hinweis',
    legalReadBtn: 'Dokumente anzeigen',
    legalHideBtn: 'Dokumente ausblenden',
    privacyTitle: 'Datenschutz & Kontrolle',
    privacyBody: 'EXIF und GPS werden vor dem Speichern entfernt. Keine Gesichtserkennung und kein Modell-Training auf deinen Fotos.',
    exportBtn: 'JSON-Export herunterladen',
    deleteAccountBtn: 'Konto & Fotos löschen',
    deleteAccountConfirm: 'Alle Looks, Kleidungsstücke und Fotos unwiderruflich löschen?',
    accountDeletedMsg: 'Konto und alle Medien vollständig gelöscht.',
    defaultCapsuleOccasion: 'Geschäftsreise',
  },
};
