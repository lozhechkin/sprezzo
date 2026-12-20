import type { GarmentCategory, Locale, WardrobeItem } from './types.js';

export interface CapsuleRequest {
  days: number;
  occasion: string;
  rainyOrCold?: boolean;
  locale?: Locale;
}

export interface CapsuleDayPlan {
  day: number;
  items: WardrobeItem[];
  note: string;
}

export interface CapsulePlan {
  days: number;
  occasion: string;
  selectedItems: WardrobeItem[];
  dayPlans: CapsuleDayPlan[];
  gaps: string[];
}

const CAPSULE_STRINGS: Record<
  Locale,
  {
    defaultOccasion: string;
    gapShoes: string;
    gapBottoms: string;
    gapTops: (days: number, count: number) => string;
    gapOuterwear: string;
    dayNote: (occasion: string) => string;
    dayInsufficient: string;
    outfitNeedMore: string;
    outfitTitle: (idx: number, occasion: string) => string;
    outfitDefaultOccasion: string;
    outfitNote: string;
  }
> = {
  ru: {
    defaultOccasion: 'поездка',
    gapShoes: 'В гардеробе пока не зафиксирована обувь (пришли кадр в полный рост).',
    gapBottoms: 'Нет зафиксированного низа/платьев для базовой ротации.',
    gapTops: (days, count) => `Для ${days} дн. в пассивном шкафу найдено только ${count} верха/трикотажа.`,
    gapOuterwear: 'Указана прохладная/дождливая погода, но верхняя одежда в шкафу пока не размечена.',
    dayNote: (occasion) => `Собрано из реальных вещей шкафа (${occasion})`,
    dayInsufficient: 'Недостаточно вещей в шкафу',
    outfitNeedMore:
      'В пассивном гардеробе пока меньше 2 вещей. Пришли 1–2 утренних селфи, и я соберу варианты из твоих реальных вещей.',
    outfitTitle: (idx, occasion) => `Вариант ${idx} (${occasion})`,
    outfitDefaultOccasion: 'на день',
    outfitNote: 'Подобрано детерминированно (Tier 0, $0) строго из твоего пассивного гардероба.',
  },
  en: {
    defaultOccasion: 'trip',
    gapShoes: 'No shoes detected in your wardrobe yet (send a full-length mirror selfie).',
    gapBottoms: 'No bottoms or dresses recorded yet for a base rotation.',
    gapTops: (days, count) => `Only ${count} top/knit item(s) found in your closet for ${days} days.`,
    gapOuterwear: 'Cool or rainy weather specified, but no outerwear is logged in your closet yet.',
    dayNote: (occasion) => `Built strictly from your real closet (${occasion})`,
    dayInsufficient: 'Not enough items in closet yet',
    outfitNeedMore:
      'Your passive closet has fewer than 2 items so far. Send 1–2 morning selfies and I will suggest outfits from your real wardrobe.',
    outfitTitle: (idx, occasion) => `Option ${idx} (${occasion})`,
    outfitDefaultOccasion: 'daily',
    outfitNote: 'Built deterministically (Tier 0, $0) strictly from your passive wardrobe.',
  },
  de: {
    defaultOccasion: 'Reise',
    gapShoes: 'In deiner Garderobe sind noch keine Schuhe erfasst (sende ein Ganzkörper-Selfie).',
    gapBottoms: 'Noch keine Hosen/Röcke oder Kleider für die Grundrotation erfasst.',
    gapTops: (days, count) => `Für ${days} Tage wurden nur ${count} Oberteil(e)/Strickteile im Schrank gefunden.`,
    gapOuterwear: 'Kühles/regnerisches Wetter angegeben, aber noch keine Oberbekleidung im Schrank erfasst.',
    dayNote: (occasion) => `Aus deinen echten Kleidungsstücken zusammengestellt (${occasion})`,
    dayInsufficient: 'Noch zu wenige Teile im Kleiderschrank',
    outfitNeedMore:
      'Dein passiver Kleiderschrank enthält erst weniger als 2 Teile. Sende 1–2 Morgen-Selfies, dann schlage ich Outfits aus deiner echten Garderobe vor.',
    outfitTitle: (idx, occasion) => `Variante ${idx} (${occasion})`,
    outfitDefaultOccasion: 'für heute',
    outfitNote: 'Deterministisch (Tier 0, $0) ausschließlich aus deiner passiven Garderobe erstellt.',
  },
};

/**
 * Deterministic Tier 0 ($0) Travel Capsule & Daily Outfit planner grounded strictly
 * in the user's real passive wardrobe (Constitution v1.0: Unit-Cost Discipline + zero purchase pushing).
 */
export function buildDeterministicTravelCapsule(
  wardrobe: WardrobeItem[],
  req: CapsuleRequest
): CapsulePlan {
  const locale = req.locale ?? 'ru';
  const s = CAPSULE_STRINGS[locale];
  const days = Math.max(1, Math.min(14, Math.round(req.days || 3)));
  const active = wardrobe.filter((w) => !w.mergedIntoItemId);
  const byCat = (cats: GarmentCategory[]) =>
    active
      .filter((w) => cats.includes(w.category))
      .sort((a, b) => Number(b.confirmedByUser) - Number(a.confirmedByUser) || b.wearCount - a.wearCount);

  const shoes = byCat(['shoes']).slice(0, 2);
  const bottoms = byCat(['bottom']).slice(0, Math.min(3, Math.max(1, Math.ceil(days / 2))));
  const jackets = byCat(['jacket']).slice(0, 2);
  const outerwear = req.rainyOrCold ? byCat(['outerwear']).slice(0, 1) : byCat(['outerwear']).slice(0, 1);
  const topsNeeded = Math.min(days, Math.max(2, days));
  const tops = byCat(['top', 'knit']).slice(0, topsNeeded);
  const dresses = byCat(['dress']).slice(0, Math.ceil(days / 2));
  const accessories = byCat(['accessory']).slice(0, 2);

  const selectedItems: WardrobeItem[] = [
    ...shoes,
    ...outerwear,
    ...jackets,
    ...bottoms,
    ...tops,
    ...dresses,
    ...accessories,
  ];

  const gaps: string[] = [];
  if (shoes.length === 0) gaps.push(s.gapShoes);
  if (bottoms.length === 0 && dresses.length === 0) gaps.push(s.gapBottoms);
  if (tops.length < Math.min(days, 3) && dresses.length === 0) {
    gaps.push(s.gapTops(days, tops.length));
  }
  if (req.rainyOrCold && outerwear.length === 0) {
    gaps.push(s.gapOuterwear);
  }

  const dayPlans: CapsuleDayPlan[] = [];
  for (let d = 1; d <= days; d++) {
    const dayItems: WardrobeItem[] = [];
    const top = tops[(d - 1) % Math.max(1, tops.length)];
    const bottom = bottoms[(d - 1) % Math.max(1, bottoms.length)];
    const dress = !bottom && dresses.length > 0 ? dresses[(d - 1) % dresses.length] : undefined;
    const jacket = jackets.length > 0 ? jackets[(d - 1) % jackets.length] : undefined;
    const shoe = shoes.length > 0 ? shoes[(d - 1) % shoes.length] : undefined;
    const acc = accessories[0];

    if (dress) dayItems.push(dress);
    else {
      if (top) dayItems.push(top);
      if (bottom) dayItems.push(bottom);
    }
    if (jacket) dayItems.push(jacket);
    if (req.rainyOrCold && outerwear[0]) dayItems.push(outerwear[0]);
    if (shoe) dayItems.push(shoe);
    if (acc) dayItems.push(acc);

    dayPlans.push({
      day: d,
      items: dayItems,
      note: dayItems.length > 0 ? s.dayNote(req.occasion || s.defaultOccasion) : s.dayInsufficient,
    });
  }

  return { days, occasion: req.occasion, selectedItems, dayPlans, gaps };
}

export function suggestDailyOutfits(
  wardrobe: WardrobeItem[],
  occasion: string,
  locale: Locale = 'ru'
): { options: Array<{ title: string; items: WardrobeItem[] }>; note: string } {
  const s = CAPSULE_STRINGS[locale];
  const active = wardrobe.filter((w) => !w.mergedIntoItemId);
  const tops = active.filter((w) => w.category === 'top' || w.category === 'knit');
  const bottoms = active.filter((w) => w.category === 'bottom');
  const jackets = active.filter((w) => w.category === 'jacket' || w.category === 'outerwear');
  const shoes = active.filter((w) => w.category === 'shoes');

  if (active.length < 2) {
    return {
      options: [],
      note: s.outfitNeedMore,
    };
  }

  const options: Array<{ title: string; items: WardrobeItem[] }> = [];
  const count = Math.min(3, Math.max(1, tops.length, bottoms.length));
  for (let i = 0; i < count; i++) {
    const combo: WardrobeItem[] = [];
    if (jackets[i % Math.max(1, jackets.length)]) combo.push(jackets[i % jackets.length]!);
    if (tops[i % Math.max(1, tops.length)]) combo.push(tops[i % tops.length]!);
    if (bottoms[i % Math.max(1, bottoms.length)]) combo.push(bottoms[i % bottoms.length]!);
    if (shoes[i % Math.max(1, shoes.length)]) combo.push(shoes[i % shoes.length]!);
    if (combo.length > 0) {
      options.push({ title: s.outfitTitle(i + 1, occasion || s.outfitDefaultOccasion), items: combo });
    }
  }

  return {
    options,
    note: s.outfitNote,
  };
}
