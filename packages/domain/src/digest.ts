import type { Locale, LookRecord, WardrobeItem } from './types.js';
import { suggestDailyOutfits } from './capsule.js';

export interface WeeklyDigestCombo {
  title: string;
  score: number | null;
  source: 'history' | 'closet';
  detail: string;
}

export interface WeeklyWardrobeDigest {
  generatedAt: string;
  totalActiveItems: number;
  confirmedItems: number;
  looksLast7Days: number;
  avgScoreLast7Days: number | null;
  topCombos: WeeklyDigestCombo[];
  workhorses: WardrobeItem[];
  underwornGems: WardrobeItem[];
  summaryText: string;
}

const DIGEST_STRINGS: Record<
  Locale,
  {
    header: string;
    itemsLine: (active: number, confirmed: number) => string;
    looksLine: (count: number, avg: number | null) => string;
    topLabel: (idx: number, occ: string) => string;
    weekOccasion: string;
    topHeader: string;
    emptyPrompt: string;
    workhorses: (list: string) => string;
    underworn: (list: string) => string;
  }
> = {
  ru: {
    header: 'Еженедельный дайджест гардероба (Tier 0 · $0):',
    itemsLine: (active, confirmed) => `• Вещей в шкафу: ${active} (подтверждено: ${confirmed})`,
    looksLine: (count, avg) =>
      `• Разборов за 7 дней: ${count}${avg !== null ? ` · средняя оценка ${avg}/10` : ''}`,
    topLabel: (idx, occ) => `Топ-${idx} образ (${occ})`,
    weekOccasion: 'на неделю',
    topHeader: 'Топ-комбо недели:',
    emptyPrompt: 'Пришли 1–2 утренних селфи, и здесь появятся лучшие реальные комбо недели.',
    workhorses: (list) => `Основа недели: ${list}`,
    underworn: (list) => `Залежались в шкафу (пора вернуть в ротацию): ${list}`,
  },
  en: {
    header: 'Weekly Wardrobe Digest (Tier 0 · $0):',
    itemsLine: (active, confirmed) => `• Closet items: ${active} (confirmed: ${confirmed})`,
    looksLine: (count, avg) =>
      `• Looks in last 7 days: ${count}${avg !== null ? ` · avg score ${avg}/10` : ''}`,
    topLabel: (idx, occ) => `Top-${idx} look (${occ})`,
    weekOccasion: 'weekly',
    topHeader: 'Top combos of the week:',
    emptyPrompt: 'Send 1–2 morning selfies and your best real combos of the week will appear here.',
    workhorses: (list) => `Weekly workhorses: ${list}`,
    underworn: (list) => `Underworn gems (bring back into rotation): ${list}`,
  },
  de: {
    header: 'Wöchentlicher Garderoben-Digest (Tier 0 · $0):',
    itemsLine: (active, confirmed) => `• Teile im Schrank: ${active} (bestätigt: ${confirmed})`,
    looksLine: (count, avg) =>
      `• Analysen in 7 Tagen: ${count}${avg !== null ? ` · Ø Bewertung ${avg}/10` : ''}`,
    topLabel: (idx, occ) => `Top-${idx} Look (${occ})`,
    weekOccasion: 'Woche',
    topHeader: 'Top-Kombinationen der Woche:',
    emptyPrompt: 'Sende 1–2 Morgen-Selfies, dann erscheinen hier deine besten Kombinationen der Woche.',
    workhorses: (list) => `Meistgetragen diese Woche: ${list}`,
    underworn: (list) => `Selten getragen (wieder in Rotation bringen): ${list}`,
  },
};

/**
 * Deterministic Tier 0 ($0) Weekly Wardrobe Digest (Discovery H-07 — D7 Retention driver).
 * Surfaces top real combos, most-worn workhorses, and underworn items strictly from user's own closet.
 */
export function buildWeeklyWardrobeDigest(
  wardrobe: WardrobeItem[],
  looks: LookRecord[],
  nowIso: string = new Date().toISOString(),
  locale: Locale = 'ru'
): WeeklyWardrobeDigest {
  const s = DIGEST_STRINGS[locale];
  const active = wardrobe.filter((w) => !w.mergedIntoItemId);
  const confirmed = active.filter((w) => w.confirmedByUser);
  const nowMs = Date.parse(nowIso);
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

  const recent7d = looks.filter((l) => {
    const t = Date.parse(l.createdAt);
    return Number.isFinite(t) && nowMs - t <= sevenDaysMs && nowMs - t >= -86400000;
  });

  const scored7d = recent7d.filter((l) => typeof l.score === 'number');
  const avgScoreLast7Days =
    scored7d.length > 0
      ? Number((scored7d.reduce((acc, l) => acc + (l.score ?? 0), 0) / scored7d.length).toFixed(1))
      : null;

  const topFromHistory: WeeklyDigestCombo[] = [...looks]
    .filter((l) => l.status === 'complete' && typeof l.score === 'number')
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
    .slice(0, 3)
    .map((l, idx) => ({
      title: s.topLabel(idx + 1, l.occasion || l.createdAt.slice(0, 10)),
      score: l.score,
      source: 'history',
      detail: l.review.whatWorks,
    }));

  const topCombos: WeeklyDigestCombo[] = [...topFromHistory];
  if (topCombos.length < 3 && active.length >= 2) {
    const suggested = suggestDailyOutfits(active, s.weekOccasion, locale);
    for (const opt of suggested.options) {
      if (topCombos.length >= 3) break;
      topCombos.push({
        title: opt.title,
        score: null,
        source: 'closet',
        detail: opt.items.map((i) => `${i.code} ${i.title}`).join(' + '),
      });
    }
  }

  const workhorses = [...active]
    .filter((w) => w.wearCount > 0)
    .sort((a, b) => b.wearCount - a.wearCount || Number(b.confirmedByUser) - Number(a.confirmedByUser))
    .slice(0, 3);

  const underwornGems = [...active]
    .filter((w) => w.wearCount <= 1)
    .sort((a, b) => Number(b.confirmedByUser) - Number(a.confirmedByUser) || a.wearCount - b.wearCount)
    .slice(0, 3);

  const lines: string[] = [
    s.header,
    s.itemsLine(active.length, confirmed.length),
    s.looksLine(recent7d.length, avgScoreLast7Days),
  ];

  if (topCombos.length > 0) {
    lines.push('', s.topHeader);
    for (const combo of topCombos) {
      const badge = combo.score !== null ? ` [${combo.score}/10]` : '';
      lines.push(`• ${combo.title}${badge}: ${combo.detail}`);
    }
  } else {
    lines.push('', s.emptyPrompt);
  }

  if (workhorses.length > 0) {
    lines.push('', s.workhorses(workhorses.map((w) => `${w.code} ${w.title} (${w.wearCount}x)`).join(', ')));
  }

  if (underwornGems.length > 0) {
    lines.push(s.underworn(underwornGems.map((w) => `${w.code} ${w.title}`).join(', ')));
  }

  return {
    generatedAt: nowIso,
    totalActiveItems: active.length,
    confirmedItems: confirmed.length,
    looksLast7Days: recent7d.length,
    avgScoreLast7Days,
    topCombos,
    workhorses,
    underwornGems,
    summaryText: lines.join('\n'),
  };
}
