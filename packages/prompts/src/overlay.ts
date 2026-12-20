import type { StyleOverlayRules } from '@sprezzo/domain';
import { DEFAULT_OVERLAY_RULES } from '@sprezzo/domain';

export const OVERLAY_COMPILER_PROMPT = [
  'Convert the user\'s free-form styling instruction into a JSON StyleOverlayRules object.',
  'Never disable honesty, safety, or anti-biometric rules.',
  'Schema: {"tone":"gentle|direct|strict|custom","strictness":"low|medium|high","targetAesthetic":"string","hardPreferences":["..."],"customRules":["..."]}',
  'Return strictly valid JSON only.',
].join('\n');

/**
 * Deterministic fast-path fallback / local sanitizer for free-form Telegram style updates
 * (RU / EN / DE: e.g. "смягчи тон", "softer tone", "sanfterer Ton", "ориентир sprezzatura").
 */
export function mergeOverlayRules(base: StyleOverlayRules | null, patch: Partial<StyleOverlayRules>): StyleOverlayRules {
  const prev = base ?? DEFAULT_OVERLAY_RULES;
  const tone =
    patch.tone === 'gentle' || patch.tone === 'direct' || patch.tone === 'strict' || patch.tone === 'custom'
      ? patch.tone
      : prev.tone;
  const strictness =
    patch.strictness === 'low' || patch.strictness === 'medium' || patch.strictness === 'high'
      ? patch.strictness
      : prev.strictness;

  const targetAesthetic =
    typeof patch.targetAesthetic === 'string' && patch.targetAesthetic.trim()
      ? patch.targetAesthetic.trim()
      : prev.targetAesthetic;

  const hardPreferences = Array.from(
    new Set([...prev.hardPreferences, ...(Array.isArray(patch.hardPreferences) ? patch.hardPreferences.map(String) : [])])
  ).slice(0, 12);

  const customRules = Array.from(
    new Set([...prev.customRules, ...(Array.isArray(patch.customRules) ? patch.customRules.map(String) : [])])
  ).slice(0, 12);

  return { tone, strictness, targetAesthetic, hardPreferences, customRules };
}

export function heuristicParseOverlayInstruction(
  base: StyleOverlayRules | null,
  instruction: string
): StyleOverlayRules {
  const text = instruction.trim();
  const lower = text.toLowerCase();
  const patch: Partial<StyleOverlayRules> = { customRules: [text] };

  if (
    lower.includes('смягч') ||
    lower.includes('мягч') ||
    lower.includes('бережно') ||
    lower.includes('gentle') ||
    lower.includes('softer') ||
    lower.includes('sanft') ||
    lower.includes('freundlich')
  ) {
    patch.tone = 'gentle';
    patch.strictness = 'low';
  } else if (
    lower.includes('жёстч') ||
    lower.includes('жестч') ||
    lower.includes('критич') ||
    lower.includes('strict') ||
    lower.includes('harsher') ||
    lower.includes('streng') ||
    lower.includes('kritisch')
  ) {
    patch.tone = 'strict';
    patch.strictness = 'high';
  } else if (lower.includes('сброс') || lower.includes('дефолт') || lower.includes('reset') || lower.includes('zurücksetz')) {
    return { ...DEFAULT_OVERLAY_RULES };
  }

  if (
    lower.includes('90') ||
    lower.includes('sprezzatura') ||
    lower.includes('олд мани') ||
    lower.includes('old money') ||
    lower.includes('streetwear') ||
    lower.includes('минимал') ||
    lower.includes('minimal')
  ) {
    patch.targetAesthetic = text;
    patch.tone = patch.tone ?? 'custom';
  }

  return mergeOverlayRules(base, patch);
}
