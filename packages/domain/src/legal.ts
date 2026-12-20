import type { Locale } from './types.js';

export const LEGAL_VERSION = '2026-12-v1';

export type LegalDocumentKind = 'eula' | 'terms' | 'privacy' | 'disclaimer';

export interface LegalDocument {
  kind: LegalDocumentKind;
  version: string;
  locale: Locale;
  title: string;
  summary: string;
  body: string;
}

export interface LegalBundle {
  version: string;
  locale: Locale;
  consentPrompt: string;
  documents: Record<LegalDocumentKind, LegalDocument>;
}

const LEGAL_BUNDLES: Record<Locale, LegalBundle> = {
  ru: {
    version: LEGAL_VERSION,
    locale: 'ru',
    consentPrompt:
      'Перед первым разбором фото ознакомься и подтверди согласие с Лицензионным соглашением (EULA), Условиями использования, Политикой конфиденциальности и Дисклеймером AI-стилиста.',
    documents: {
      eula: {
        kind: 'eula',
        version: LEGAL_VERSION,
        locale: 'ru',
        title: 'Лицензионное соглашение конечного пользователя (EULA)',
        summary: 'Персональная неисключительная лицензия на использование бота и Mini App Sprezzo «как есть».',
        body: [
          '1. Предмет соглашения: Sprezzo предоставляет тебе личную, неисключительную, отзывную лицензию на использование Telegram-бота и Mini App Sprezzo для личного подбора гардероба и разбора образов.',
          '2. Исходный код: открытый исходный код Sprezzo распространяется под лицензией MIT; настоящий EULA регулирует использование размещённого экземпляра сервиса.',
          '3. Ограничения: запрещено использовать сервис для автоматизированного массового скрапинга, обхода лимитов запросов/токенов, загрузки чужих фотографий без согласия, материалов с нарушением закона или попыток извлечения системных инструкций.',
          '4. Отказ от гарантий: сервис предоставляется «как есть» (AS IS) в режиме раннего доступа без гарантий бесперебойной работы или пригодности для конкретной цели.',
          '5. Прекращение доступа: оператор вправе ограничить или заблокировать доступ при нарушении условий или злоупотреблении лимитами.',
        ].join('\n'),
      },
      terms: {
        kind: 'terms',
        version: LEGAL_VERSION,
        locale: 'ru',
        title: 'Условия использования (Terms of Service)',
        summary: 'Правила доступа по приглашениям, честные лимиты запросов и ответственность пользователя за загружаемый контент.',
        body: [
          '1. Возраст и правоспособность: использование сервиса разрешено лицам от 16 лет (или с согласия законного представителя, если требуется местным правом).',
          '2. Пользовательский контент: ты сохраняешь все права на свои фотографии и тексты. Загружая фото, ты подтверждаешь, что имеешь право на его обработку и не загружаешь изображения третьих лиц без их согласия.',
          '3. Инвайты и квоты: доступ в период закрытого превью может ограничиваться персональными приглашениями. На аккаунт действуют жёсткие дневные и месячные лимиты запросов, токенов и стоимости API для защиты от злоупотреблений.',
          '4. Право на выход: в любой момент можно выгрузить данные командой /export и полностью удалить аккаунт и фотографии командой /delete_me.',
        ].join('\n'),
      },
      privacy: {
        kind: 'privacy',
        version: LEGAL_VERSION,
        locale: 'ru',
        title: 'Политика конфиденциальности (Privacy Policy)',
        summary: 'Zero-EXIF/GPS, без распознавания лиц, изоляция по tenant_id, без обучения моделей на фото, /delete_me в 1 клик.',
        body: [
          '1. Какие данные обрабатываются: хэш твоего Telegram ID (SHA-256), выбранный язык, очищенные от EXIF/GPS фотографии образов, автоматически извлечённый список вещей и твои текстовые настройки стиля.',
          '2. Защита медиафайлов: метаданные EXIF и GPS-координаты удаляются бинарно на лету до записи в хранилище. Фотографии хранятся в изолированном пространстве по tenant_id и отдаются только по краткоживущим подписанным ссылкам (≤15 мин).',
          '3. Анти-биометрия: Sprezzo не выполняет распознавание лиц, не строит биометрические шаблоны и не оценивает параметры тела.',
          '4. Внешние AI-провайдеры: очищенное фото и контекст шкафа передаются по API провайдерам инференса (OpenAI / Google Gemini) исключительно для формирования разбора; Sprezzo не использует твои фото для дообучения собственных моделей.',
          '5. Мониторинг без доступа к контенту: административный мониторинг видит только обезличенные агрегаты (количество запросов, токенов, стоимость, граф приглашений по префиксу хэша) — без доступа к твоим фото, названиям вещей и личным сообщениям.',
          '6. Права пользователя: ты можешь скачать полный JSON-экспорт (/export) или безвозвратно удалить все записи и фото (/delete_me) в 1 клик.',
        ].join('\n'),
      },
      disclaimer: {
        kind: 'disclaimer',
        version: LEGAL_VERSION,
        locale: 'ru',
        title: 'Дисклеймер AI-стилиста (AI Styling Disclaimer)',
        summary: 'Автоматические оценки носят субъективный рекомендательный характер; возможны ошибки восприятия цвета и фактуры.',
        body: [
          '1. Информационный характер: разборы, оценки (1–10), капсулы и рекомендации по сочетанию вещей генерируются алгоритмами и языковыми моделями (AI) исключительно в информационных и развлекательных целях.',
          '2. Ограничения компьютерного зрения: освещение, ракурс и сжатие изображения могут искажать оттенки и ткани. AI может ошибаться — проверяй рекомендации здравым смыслом и ориентируйся на собственный комфорт и погоду.',
          '3. Не является профессиональной консультацией: сервис не даёт медицинских, дерматологических, юридических, финансовых или связанных с безопасностью труда рекомендаций.',
        ].join('\n'),
      },
    },
  },
  en: {
    version: LEGAL_VERSION,
    locale: 'en',
    consentPrompt:
      'Before your first outfit analysis, please review and accept our End-User License Agreement (EULA), Terms of Service, Privacy Policy, and AI Styling Disclaimer.',
    documents: {
      eula: {
        kind: 'eula',
        version: LEGAL_VERSION,
        locale: 'en',
        title: 'End-User License Agreement (EULA)',
        summary: 'Personal, non-exclusive license to use the hosted Sprezzo Bot and Mini App on an AS IS basis.',
        body: [
          '1. License Grant: Sprezzo grants you a personal, non-exclusive, revocable license to use the Sprezzo Telegram Bot and Mini App for personal wardrobe management and outfit critique.',
          '2. Open Source: The Sprezzo source code is licensed under MIT; this EULA governs access to the hosted service instance.',
          '3. Restrictions: You may not scrape or automate bulk requests, circumvent request/token/spend caps, upload photos of third parties without consent, upload unlawful content, or attempt to extract system prompts.',
          '4. Disclaimer of Warranty: The service is provided AS IS during private preview without warranties of uninterrupted availability or fitness for a particular purpose.',
          '5. Termination: The operator may suspend or ban access upon violation of these terms or quota abuse.',
        ].join('\n'),
      },
      terms: {
        kind: 'terms',
        version: LEGAL_VERSION,
        locale: 'en',
        title: 'Terms of Service',
        summary: 'Invite-based preview access, hard anti-abuse quotas, and user responsibility for uploaded content.',
        body: [
          '1. Eligibility: You must be at least 16 years old (or have legal guardian consent where required by applicable law).',
          '2. User Content: You retain all ownership rights to your photos and text. By uploading a photo, you confirm you have the right to process it and will not upload others without consent.',
          '3. Invites & Fair Usage Limits: Private preview access may require an invite code. Hard daily and monthly per-user request, token, and API spend limits apply and fail closed to prevent abuse.',
          '4. Right to Exit: You may export all your data at any time via /export or permanently delete your account and photos via /delete_me.',
        ].join('\n'),
      },
      privacy: {
        kind: 'privacy',
        version: LEGAL_VERSION,
        locale: 'en',
        title: 'Privacy Policy',
        summary: 'Zero-EXIF/GPS stripping, no facial recognition, tenant_id isolation, no training on photos, 1-click /delete_me.',
        body: [
          '1. Data Processed: SHA-256 hash of your Telegram user ID, chosen language, EXIF/GPS-stripped outfit photos, extracted wardrobe items, and your style preferences.',
          '2. Media Protection: Binary EXIF and GPS metadata are stripped on the fly before storage. Photos are isolated per tenant_id and served solely through short-TTL (≤15 min) HMAC-signed URLs.',
          '3. Anti-Biometrics: Sprezzo performs zero facial recognition, stores zero biometric templates, and evaluates garments only — never body features.',
          '4. External AI Inference: Stripped photos and wardrobe context are sent via commercial APIs (OpenAI / Google Gemini) strictly to generate your critique; Sprezzo does not train its own models on your photos.',
          '5. Privacy-Preserving Monitoring: Admin usage monitoring exposes only anonymized counts, token/USD totals, and hash-prefix referral edges — never your photos, wardrobe text, or private messages.',
          '6. Your Controls: Download full JSON data via /export or permanently erase all records and photos via /delete_me in one click.',
        ].join('\n'),
      },
      disclaimer: {
        kind: 'disclaimer',
        version: LEGAL_VERSION,
        locale: 'en',
        title: 'AI Styling Disclaimer',
        summary: 'Automated style feedback is subjective and informational only; lighting and vision errors may occur.',
        body: [
          '1. Informational Purpose: Outfit critiques, numeric scores (1–10), capsules, and styling suggestions are generated by AI models for informational and personal styling purposes only.',
          '2. Computer Vision Limits: Lighting, camera angle, and compression can alter colors or fabrics. AI outputs may contain mistakes — always prioritize your comfort, weather, and judgment.',
          '3. Not Professional Advice: Sprezzo does not provide medical, dermatological, legal, financial, or workplace safety advice.',
        ].join('\n'),
      },
    },
  },
  de: {
    version: LEGAL_VERSION,
    locale: 'de',
    consentPrompt:
      'Bitte lies und akzeptiere vor deiner ersten Outfit-Analyse die Endbenutzer-Lizenzvereinbarung (EULA), die Nutzungsbedingungen, die Datenschutzerklärung und den KI-Styling-Hinweis.',
    documents: {
      eula: {
        kind: 'eula',
        version: LEGAL_VERSION,
        locale: 'de',
        title: 'Endbenutzer-Lizenzvereinbarung (EULA)',
        summary: 'Persönliche, nicht-exklusive Lizenz zur Nutzung des gehosteten Sprezzo-Bots und der Mini App „wie besehen“.',
        body: [
          '1. Lizenzumfang: Sprezzo gewährt dir eine persönliche, nicht-exklusive, widerrufliche Lizenz zur Nutzung des Sprezzo-Telegram-Bots und der Mini App für persönliche Garderoben- und Outfit-Analysen.',
          '2. Open Source: Der Quellcode von Sprezzo steht unter der MIT-Lizenz; diese EULA regelt die Nutzung der betriebenen Service-Instanz.',
          '3. Einschränkungen: Automatisiertes Massen-Scraping, Umgehung von Anfrage-/Token-/Kostenlimits, das Hochladen von Fotos Dritter ohne Einwilligung, rechtswidrige Inhalte sowie Versuche zum Auslesen von System-Prompts sind untersagt.',
          '4. Gewährleistungsausschluss: Der Dienst wird im Private-Preview-Betrieb „wie besehen“ (AS IS) ohne Garantie auf ununterbrochene Verfügbarkeit bereitgestellt.',
          '5. Sperrung: Bei Verstößen gegen diese Bedingungen oder Missbrauch von Kontingenten kann der Zugang gesperrt werden.',
        ].join('\n'),
      },
      terms: {
        kind: 'terms',
        version: LEGAL_VERSION,
        locale: 'de',
        title: 'Nutzungsbedingungen (Terms of Service)',
        summary: 'Einladungsbasierter Zugang, harte Anti-Missbrauchs-Limits und Verantwortung für hochgeladene Inhalte.',
        body: [
          '1. Mindestalter: Die Nutzung ist ab 16 Jahren zulässig (bzw. mit Zustimmung der Erziehungsberechtigten gemäß geltendem Recht).',
          '2. Nutzerinhalte: Alle Rechte an deinen Fotos und Texten bleiben bei dir. Mit dem Upload bestätigst du, dass du zur Verarbeitung berechtigt bist und keine Dritten ohne Einwilligung abbildest.',
          '3. Einladungen & Limits: Während des Private Previews kann ein Einladungscode erforderlich sein. Pro Nutzer gelten harte Tages- und Monatslimits für Anfragen, Tokens und API-Kosten (Fail-Closed).',
          '4. Recht auf Ausstieg: Du kannst jederzeit alle Daten per /export herunterladen oder dein Konto samt Fotos per /delete_me vollständig löschen.',
        ].join('\n'),
      },
      privacy: {
        kind: 'privacy',
        version: LEGAL_VERSION,
        locale: 'de',
        title: 'Datenschutzerklärung (Privacy Policy)',
        summary: 'Zero-EXIF/GPS, keine Gesichtserkennung, tenant_id-Isolation, kein Modell-Training, 1-Klick-/delete_me.',
        body: [
          '1. Verarbeitete Daten: SHA-256-Hash deiner Telegram-ID, gewählte Sprache, von EXIF/GPS bereinigte Outfit-Fotos, automatisch erkannte Kleidungsstücke sowie deine Stilpräferenzen.',
          '2. Medienschutz: EXIF- und GPS-Metadaten werden vor dem Speichern binär entfernt. Fotos sind streng nach tenant_id isoliert und nur über kurzlebige (≤15 Min.) HMAC-signierte URLs abrufbar.',
          '3. Anti-Biometrie: Sprezzo nutzt keine Gesichtserkennung, erstellt keine biometrischen Profile und bewertet ausschließlich Kleidung — niemals Körpermerkmale.',
          '4. Externe KI-Inferenz: Bereinigte Fotos und Garderobenkontext werden ausschließlich zur Analyse über kommerzielle APIs (OpenAI / Google Gemini) verarbeitet; Sprezzo trainiert keine eigenen Modelle auf deinen Fotos.',
          '5. Datenschutzfreundliches Monitoring: Die Admin-Ansicht zeigt ausschließlich anonymisierte Zähler, Token-/USD-Summen und Hash-Präfix-Einladungskanten — niemals Fotos, Kleidungsnamen oder private Nachrichten.',
          '6. Deine Rechte: Vollständiger JSON-Export via /export und unwiderrufliche Löschung aller Daten und Fotos via /delete_me mit einem Klick.',
        ].join('\n'),
      },
      disclaimer: {
        kind: 'disclaimer',
        version: LEGAL_VERSION,
        locale: 'de',
        title: 'KI-Styling-Hinweis (AI Styling Disclaimer)',
        summary: 'Automatisierte Stil-Bewertungen sind subjektiv und dienen nur zur Orientierung; Licht- und KI-Fehler sind möglich.',
        body: [
          '1. Informationszweck: Outfit-Kritiken, Bewertungen (1–10), Reisekapseln und Kombinationstipps werden durch KI-Modelle ausschließlich zu Informations- und persönlichen Styling-Zwecken erzeugt.',
          '2. Grenzen der Bildanalyse: Lichtverhältnisse, Kamerawinkel und Kompression können Farben und Stoffe verfälschen. KI-Antworten können Fehler enthalten — Komfort, Wetter und dein eigenes Urteil gehen immer vor.',
          '3. Keine Fachberatung: Der Dienst ersetzt keine medizinische, dermatologische, rechtliche, finanzielle oder arbeitsschutzbezogene Beratung.',
        ].join('\n'),
      },
    },
  },
};

export function getLegalBundle(locale: Locale): LegalBundle {
  return LEGAL_BUNDLES[locale] ?? LEGAL_BUNDLES.en;
}

export function getLegalDocument(locale: Locale, kind: LegalDocumentKind): LegalDocument {
  return getLegalBundle(locale).documents[kind];
}
