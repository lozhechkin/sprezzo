import type { CritiqueVerdict, Locale, LookRecord, StyleOverlayRules, WardrobeItem } from '@sprezzo/domain';
import { LAYER_0_IMMUTABLE_KERNEL } from './kernel.js';

export const LAYER_1_CRITIQUE_2_0 = [
  'BASE PROTOCOL: CRITIQUE 2.0 (STRICT LANGUAGE RULE: Follow the "REQUIRED OUTPUT LANGUAGE" directive at the top of the user message for ALL JSON text values — comparison, whatWorks, mainConstraint.text, actionableProbe; supports Russian, English, and German):',
  'Provide a concise, objective, high-signal 4-part outfit critique:',
  '1. status + score (integer 1..10 ONLY when status="complete"; MUST be null for status="insufficient-evidence" or "mixed-variants") + confidence (high|medium|low) + comparison: ONLY compare against past looks explicitly listed in "Recent past looks". If "Recent past looks" is empty or says "(no past looks yet)", NEVER invent or mention any previous looks or past scores — state explicitly that this is the first cold-start baseline.',
  '2. whatWorks: the main strength (proportions, color harmony, texture balance, or silhouette character) in 1-2 sharp sentences.',
  '3. mainConstraint: { kind: "fact"|"hypothesis"|"taste"|"missing-data", text: "..." } — explain concretely WHY one element weakens the outfit, or state clearly if no meaningful constraint is found.',
  '4. actionableProbe: ONE concrete, low-friction try/swap using items from "AVAILABLE CLOSET ITEMS FOR SWAPS ONLY" (describe items naturally by name and color; NEVER output internal codes like SHOE-001, JCKT-001, PANT-001; NEVER suggest swapping an already-worn garment for the same or visually identical garment of the same color/category), preserving weather/comfort — or "Подтверждённого улучшения не требуется" (Russian) / "No verified improvement needed" (English) / "Keine bestätigte Verbesserung erforderlich" (German).',
  '',
  'REQUIRED JSON SCHEMA:',
  '{"status":"complete|insufficient-evidence|mixed-variants","score":8,"confidence":"high|medium|low","comparison":"...","whatWorks":"...","mainConstraint":{"kind":"fact|hypothesis|taste|missing-data","text":"..."},"actionableProbe":"...","anchorLookIds":["look_..."]}',
].join('\n');

export const LAYER_1_GARMENT_EXTRACTION = [
  'TASK: Detect worn garments visible on the person in this outfit photo (ignore background clutter or hanging items).',
  'Match each visible item against the user\'s existing wardrobe list ONLY when BOTH category AND exact garment type/silhouette clearly match (set matchedItemId), otherwise set matchedItemId=null.',
  'STRICT ANTI-HALLUCINATION: NEVER match knitwear (zip sweater, cardigan, pullover, hoodie) to a structured jacket or blazer; NEVER invent a blazer/jacket that is not visibly worn.',
  'Categories allowed: outerwear | jacket | knit | top | bottom | dress | shoes | accessory.',
  'Return strictly valid JSON:',
  '{"garments":[{"category":"jacket","title":"...","color":"...","fabric":"...","matchedItemId":null,"confidence":0.85,"bbox":[0.1,0.15,0.9,0.6]}]}',
].join('\n');

export const LAYER_1_FOLLOWUP_QA = [
  'TASK: ANSWER A FOLLOW-UP OUTFIT QUESTION directly and practically.',
  'Follow the "REQUIRED OUTPUT LANGUAGE" directive strictly (Russian, English, or German).',
  'Rules:',
  '- Answer the EXACT question the user asked (e.g. shoes, outerwear, color, occasion) in 2–4 crisp, human sentences.',
  '- Reference garments naturally by color/name (NEVER output internal codes like SHOE-001, JCKT-001, PANT-001, raw enums like [fact]/[taste], or meta labels).',
  '- Ground swaps in the user\'s closet when relevant; otherwise give a practical general tip without pushing shopping links.',
  '- Zero body/face remarks, zero markdown fences, plain text only.',
].join('\n');

export function composeFollowUpSystemPrompt(overlay: StyleOverlayRules | null): string {
  const parts = [LAYER_0_IMMUTABLE_KERNEL, '', LAYER_1_FOLLOWUP_QA];
  if (overlay && (overlay.targetAesthetic || overlay.tone !== 'direct' || overlay.customRules.length > 0 || overlay.hardPreferences.length > 0)) {
    parts.push(
      '',
      'USER TONE & AESTHETIC PREFERENCES (NEVER OVERRIDES LAYER 0):',
      JSON.stringify(overlay)
    );
  }
  return parts.join('\n');
}

export function buildFollowUpUserContext(params: {
  question: string;
  lastLook: LookRecord | null;
  wardrobe: WardrobeItem[];
  locale?: Locale;
}): string {
  const lang = detectCritiqueLanguage(params.question, params.locale);
  const langDirective =
    lang === 'en'
      ? 'REQUIRED OUTPUT LANGUAGE: ENGLISH ONLY (ZERO Cyrillic).'
      : lang === 'de'
        ? 'REQUIRED OUTPUT LANGUAGE: GERMAN ONLY (kein Kyrillisch).'
        : 'REQUIRED OUTPUT LANGUAGE: RUSSIAN ONLY.';

  const lookLines = params.lastLook
    ? [
        `Last outfit look (${params.lastLook.occasion || 'general'}):`,
        `- Score: ${params.lastLook.score !== null ? `${params.lastLook.score}/10` : params.lastLook.status}`,
        `- What works: ${params.lastLook.review.whatWorks}`,
        `- What to improve: ${params.lastLook.review.mainConstraint.text}`,
        `- Previous suggestion: ${params.lastLook.review.actionableProbe}`,
      ]
    : ['Last outfit look: (none yet)'];

  const closetLines =
    params.wardrobe.length > 0
      ? params.wardrobe
          .slice(0, 30)
          .map((w) => `- ${w.title} (${w.category}) | ${w.color} | ${w.fabric}`)
          .join('\n')
      : '(empty closet)';

  return [
    langDirective,
    `USER QUESTION: ${params.question.trim().slice(0, 500)}`,
    '',
    ...lookLines,
    '',
    'User closet items:',
    closetLines,
  ].join('\n');
}

export function composeCritiqueSystemPrompt(overlay: StyleOverlayRules | null): string {
  const parts = [LAYER_0_IMMUTABLE_KERNEL, '', LAYER_1_CRITIQUE_2_0];
  if (overlay && (overlay.targetAesthetic || overlay.tone !== 'direct' || overlay.customRules.length > 0 || overlay.hardPreferences.length > 0)) {
    parts.push(
      '',
      'LAYER 2 — USER CONTEXTUAL STYLE OVERLAY (OVERRIDES TONE & AESTHETIC PREFERENCES ONLY; NEVER OVERRIDES LAYER 0):',
      JSON.stringify(overlay)
    );
  }
  return parts.join('\n');
}

export function detectCritiqueLanguage(occasion: string, preferredLocale?: Locale): Locale {
  if (preferredLocale) return preferredLocale;
  const trimmed = occasion.trim();
  if (!trimmed) return 'ru';
  if (/[А-Яа-яЁё]/.test(trimmed)) return 'ru';
  if (/[ÄÖÜäöüß]|\b(büro|treffen|reise|regen|kalt|abendessen|spaziergang)\b/i.test(trimmed)) return 'de';
  if (/[A-Za-z]/.test(trimmed)) return 'en';
  return 'ru';
}

export function buildCritiqueUserContext(params: {
  occasion: string;
  wardrobe: WardrobeItem[];
  recentLooks: LookRecord[];
  locale?: Locale;
  beforeLook?: LookRecord | null;
  excludeWornItemIds?: string[];
}): string {
  const lang = detectCritiqueLanguage(params.occasion, params.locale);
  const langDirective =
    lang === 'en'
      ? 'REQUIRED OUTPUT LANGUAGE: ENGLISH ONLY (write all JSON string fields strictly in English, ZERO Cyrillic).'
      : lang === 'de'
        ? 'REQUIRED OUTPUT LANGUAGE: GERMAN ONLY (schreibe alle JSON-Textfelder strikt auf Deutsch, kein Kyrillisch).'
        : 'REQUIRED OUTPUT LANGUAGE: RUSSIAN ONLY (пиши все текстовые поля JSON строго на русском языке).';

  const excluded = new Set((params.excludeWornItemIds ?? []).filter(Boolean));
  const swapCandidates = params.wardrobe.filter((w) => !excluded.has(w.itemId));
  const wardrobeLines =
    swapCandidates.length > 0
      ? swapCandidates
          .slice(0, 60)
          .map((w) => `- ${w.title} (${w.category}) | ${w.color} | ${w.fabric} [worn ${w.wearCount}x]`)
          .join('\n')
      : '(no other swap items in closet yet — suggest general styling adjustment)';

  const anchorLines =
    params.recentLooks.length > 0
      ? params.recentLooks
          .slice(0, 5)
          .map((l) => `- ${l.lookId} (${l.createdAt.slice(0, 10)}): score=${l.score ?? l.status}; ${l.review.whatWorks}`)
          .join('\n')
      : '(no past looks yet)';

  const notSpecified = lang === 'en' ? 'not specified' : lang === 'de' ? 'nicht angegeben' : 'не указан';

  const beforeBlock = params.beforeLook
    ? [
        '',
        'BEFORE -> AFTER VERIFICATION MODE (STEP 6):',
        `The user just tried adjusting an earlier outfit (${params.beforeLook.lookId}) and sent this updated photo to check whether it improved.`,
        `- Previous lookId: ${params.beforeLook.lookId}`,
        `- Previous occasion: ${params.beforeLook.occasion || notSpecified}`,
        `- Previous result: ${params.beforeLook.score !== null ? `${params.beforeLook.score}/10` : params.beforeLook.status}`,
        `- Previous whatWorks: ${params.beforeLook.review.whatWorks}`,
        `- Previous mainConstraint [${params.beforeLook.review.mainConstraint.kind}]: ${params.beforeLook.review.mainConstraint.text}`,
        `- Previous suggested adjustment (actionableProbe): ${params.beforeLook.review.actionableProbe}`,
        `REQUIRED: In "comparison", explicitly compare this updated outfit against ${params.beforeLook.lookId} (did the change resolve the prior constraint and improve the outfit?). Include "${params.beforeLook.lookId}" in "anchorLookIds". Evaluate ONLY garments visibly worn in the new photo.`,
      ]
    : [];

  return [
    langDirective,
    `CURRENTLY WORN OUTFIT IN PHOTO (evaluate ONLY what is visibly worn here) — Occasion / user note: ${params.occasion || notSpecified}`,
    ...beforeBlock,
    '',
    'AVAILABLE CLOSET ITEMS FOR SWAPS ONLY (DO NOT assume these are worn in the photo; use only for actionableProbe swaps):',
    wardrobeLines,
    '',
    'Recent past looks (for comparative anchoring):',
    anchorLines,
  ].join('\n');
}

export function validateCritiqueVerdict(raw: unknown): CritiqueVerdict {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Invalid critique JSON: expected object');
  }
  const obj = raw as Record<string, unknown>;
  const status = obj.status;
  if (status !== 'complete' && status !== 'insufficient-evidence' && status !== 'mixed-variants') {
    throw new Error(`Invalid status: ${String(status)}`);
  }

  let score: number | null = null;
  if (status === 'complete') {
    if (typeof obj.score !== 'number' || !Number.isInteger(obj.score) || obj.score < 1 || obj.score > 10) {
      throw new Error(`Invalid score for complete verdict: ${String(obj.score)}`);
    }
    score = obj.score;
  }

  const confidence = obj.confidence === 'high' || obj.confidence === 'medium' || obj.confidence === 'low' ? obj.confidence : 'medium';
  const mc = (obj.mainConstraint ?? {}) as Record<string, unknown>;
  const kind =
    mc.kind === 'fact' || mc.kind === 'hypothesis' || mc.kind === 'taste' || mc.kind === 'missing-data'
      ? mc.kind
      : 'hypothesis';

  return {
    status,
    score,
    confidence,
    comparison: String(obj.comparison ?? '').trim() || 'Первая опорная точка в истории.',
    whatWorks: String(obj.whatWorks ?? '').trim() || 'Базовая согласованность комплекта.',
    mainConstraint: {
      kind,
      text: String(mc.text ?? '').trim() || 'Существенных ограничений по кадру не выявлено.',
    },
    actionableProbe: String(obj.actionableProbe ?? '').trim() || 'Подтверждённого улучшения не требуется.',
    anchorLookIds: Array.isArray(obj.anchorLookIds) ? obj.anchorLookIds.map(String) : [],
  };
}

export interface CritiqueItemsDisplay {
  newlyAdded?: string[];
  matchedExisting?: string[];
}

const TELEGRAM_LABELS: Record<
  Locale,
  {
    score: string;
    status: string;
    whatWorks: string;
    constraint: string;
    probe: string;
    matched: string;
    added: string;
    afterCheckHeader: (beforeScore: number | null, afterScore: number | null) => string;
  }
> = {
  ru: {
    score: 'Оценка',
    status: 'Статус',
    whatWorks: 'Что работает',
    constraint: 'Что улучшить',
    probe: 'Что попробовать',
    matched: 'Узнано из твоего шкафа:',
    added: 'Добавлено в гардероб с фото (подтверди в 1 тап ниже):',
    afterCheckHeader: (before, after) => {
      if (before !== null && after !== null) {
        const diff = after - before;
        const sign = diff > 0 ? `+${diff}` : `${diff}`;
        return `🔄 До → После: ${before}/10 → ${after}/10 (${sign})`;
      }
      return '🔄 Проверка после правки';
    },
  },
  en: {
    score: 'Score',
    status: 'Status',
    whatWorks: 'What works',
    constraint: 'What to improve',
    probe: 'Try next',
    matched: 'Matched from your closet:',
    added: 'Added to your closet from this photo (confirm in 1 tap below):',
    afterCheckHeader: (before, after) => {
      if (before !== null && after !== null) {
        const diff = after - before;
        const sign = diff > 0 ? `+${diff}` : `${diff}`;
        return `🔄 Before → After: ${before}/10 → ${after}/10 (${sign})`;
      }
      return '🔄 After-change verification';
    },
  },
  de: {
    score: 'Bewertung',
    status: 'Status',
    whatWorks: 'Was funktioniert',
    constraint: 'Was verbessern',
    probe: 'Nächster Versuch',
    matched: 'Aus deinem Kleiderschrank erkannt:',
    added: 'Neu zur Garderobe hinzugefügt (mit 1 Tipp unten bestätigen):',
    afterCheckHeader: (before, after) => {
      if (before !== null && after !== null) {
        const diff = after - before;
        const sign = diff > 0 ? `+${diff}` : `${diff}`;
        return `🔄 Vorher → Nachher: ${before}/10 → ${after}/10 (${sign})`;
      }
      return '🔄 Prüfung nach Anpassung';
    },
  },
};

/**
 * Checks whether a cached CritiqueVerdict matches the user's current locale so SHA-256 dedup
 * never serves a mixed-language reply (e.g. Russian labels wrapping an English critique).
 */
export function doesCritiqueMatchLocale(verdict: CritiqueVerdict, locale: Locale): boolean {
  const sample = `${verdict.whatWorks} ${verdict.mainConstraint.text} ${verdict.actionableProbe}`.trim();
  if (!sample) return true;
  const hasCyrillic = /[А-Яа-яЁё]/.test(sample);
  if (locale === 'ru') return hasCyrillic;
  if (hasCyrillic) return false;
  if (locale === 'de') {
    const looksGerman = /[ÄÖÜäöüß]|\b(und|der|die|das|mit|für|ein|eine|nicht|oder|sehr|noch|etwas|wirkt|passt|Schuhe|Hose|Jacke|Hemd|Farbe)\b/i.test(sample);
    const looksEnglish = /\b(the|with|and|your|this|that|looks|outfit|swap|boots|shirt|jacket|trousers|blazer|closet|slightly|more)\b/i.test(sample);
    if (looksEnglish && !looksGerman) return false;
  }
  return true;
}

function stripInternalItemCodePrefix(label: string): string {
  return label.replace(/^[A-Z]{3,5}-\d{3,4}:\s*/, '').trim();
}

function stripInternalCodesFromText(text: string): string {
  return text.replace(/\s*\([A-Z]{3,5}-\d{3,4}\)/g, '').trim();
}

export type CritiqueFormatVariant = 'structured' | 'concise' | 'visual_cue';

export const STYLIST_FORMAT_VARIANTS: readonly CritiqueFormatVariant[] = ['structured', 'concise', 'visual_cue'] as const;

export function isCritiqueFormatVariant(value: unknown): value is CritiqueFormatVariant {
  return value === 'structured' || value === 'concise' || value === 'visual_cue';
}

/**
 * Deterministic, sticky tenant-to-variant assignment for H-15 Stylist Response Format Exploration ($0 cost).
 */
export function assignStylistFormatVariant(tenantKey: string, override?: string): CritiqueFormatVariant {
  const cleanOverride = String(override ?? '').trim().toLowerCase();
  if (isCritiqueFormatVariant(cleanOverride)) {
    return cleanOverride;
  }
  const key = String(tenantKey || 'default');
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const idx = (hash >>> 0) % STYLIST_FORMAT_VARIANTS.length;
  return STYLIST_FORMAT_VARIANTS[idx] ?? 'structured';
}

export function formatCritiqueForTelegram(
  verdict: CritiqueVerdict,
  itemsSummary: string[] | CritiqueItemsDisplay,
  locale: Locale = 'ru',
  beforeLook?: LookRecord | null,
  variant: CritiqueFormatVariant = 'structured'
): string {
  const lbl = TELEGRAM_LABELS[locale] ?? TELEGRAM_LABELS.ru;
  const statusHuman =
    verdict.status === 'insufficient-evidence'
      ? locale === 'en'
        ? 'Need a clearer photo'
        : locale === 'de'
          ? 'Klareres Foto nötig'
          : 'Нужен более чёткий кадр'
      : verdict.status === 'mixed-variants'
        ? locale === 'en'
          ? 'Multiple options in frame'
          : locale === 'de'
            ? 'Mehrere Varianten im Bild'
            : 'Несколько вариантов на фото'
        : verdict.status;

  const cleanComparison = stripInternalCodesFromText(verdict.comparison);
  const cleanWhatWorks = stripInternalCodesFromText(verdict.whatWorks);
  const cleanConstraint = stripInternalCodesFromText(verdict.mainConstraint.text);
  const cleanProbe = stripInternalCodesFromText(verdict.actionableProbe);

  const headline =
    verdict.status === 'complete'
      ? `${lbl.score}: ${verdict.score}/10 — ${cleanComparison}`
      : `${lbl.status}: ${statusHuman} — ${cleanComparison}`;

  const beforeHeader = beforeLook ? [lbl.afterCheckHeader(beforeLook.score, verdict.score)] : [];
  let bodyLines: string[];

  if (variant === 'concise') {
    const scoreBit =
      verdict.status === 'complete' ? `${lbl.score}: ${verdict.score}/10` : `${lbl.status}: ${statusHuman}`;
    const showComparison = Boolean(beforeLook) || verdict.status !== 'complete';
    bodyLines = [
      ...beforeHeader,
      `${scoreBit} · ${lbl.probe}: ${cleanProbe}`,
      ...(showComparison ? [cleanComparison] : []),
      `${lbl.whatWorks}: ${cleanWhatWorks}`,
      `${lbl.constraint}: ${cleanConstraint}`,
    ];
  } else if (variant === 'visual_cue') {
    bodyLines = [
      ...beforeHeader,
      `📊 ${headline}`,
      `✅ ${lbl.whatWorks}: ${cleanWhatWorks}`,
      `🎯 ${lbl.constraint}: ${cleanConstraint}`,
      `✨ ${lbl.probe}: ${cleanProbe}`,
    ];
  } else {
    bodyLines = [
      ...beforeHeader,
      headline,
      `${lbl.whatWorks}: ${cleanWhatWorks}`,
      `${lbl.constraint}: ${cleanConstraint}`,
      `${lbl.probe}: ${cleanProbe}`,
    ];
  }

  const lines = [...bodyLines];
  const newlyAdded = (Array.isArray(itemsSummary) ? itemsSummary : (itemsSummary.newlyAdded ?? [])).map(
    stripInternalItemCodePrefix
  );
  const matchedExisting = (Array.isArray(itemsSummary) ? [] : (itemsSummary.matchedExisting ?? [])).map(
    stripInternalItemCodePrefix
  );

  if (matchedExisting.length > 0) {
    lines.push('', lbl.matched, ...matchedExisting.map((s) => `• ${s}`));
  }

  if (newlyAdded.length > 0) {
    lines.push('', lbl.added, ...newlyAdded.map((s) => `• ${s}`));
  }

  return lines.join('\n');
}
