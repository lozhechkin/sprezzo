export type Locale = 'ru' | 'en' | 'de';
export const SUPPORTED_LOCALES: readonly Locale[] = ['ru', 'en', 'de'] as const;

export function normalizeLocale(raw?: string | null, fallback: Locale = 'ru'): Locale {
  if (!raw) return fallback;
  const code = raw.trim().toLowerCase().split(/[-_]/)[0] ?? '';
  if (code === 'ru' || code === 'uk' || code === 'be') return 'ru';
  if (code === 'de') return 'de';
  if (code === 'en') return 'en';
  return fallback;
}

export type LookStatus = 'complete' | 'insufficient-evidence' | 'mixed-variants';
export type ConstraintKind = 'fact' | 'hypothesis' | 'taste' | 'missing-data';
export type ToneLevel = 'gentle' | 'direct' | 'strict' | 'custom';
export type GarmentCategory =
  | 'outerwear'
  | 'jacket'
  | 'knit'
  | 'top'
  | 'bottom'
  | 'dress'
  | 'shoes'
  | 'accessory';

export interface UserQuotaOverrides {
  dailyRequestLimit: number | null;
  monthlyRequestLimit: number | null;
  dailyTokenLimit: number | null;
  monthlyTokenLimit: number | null;
  dailySpendLimitUsd: number | null;
  monthlySpendLimitUsd: number | null;
}

export interface Tenant {
  tenantId: string;
  tgUserIdHash: string;
  plan: 'guest' | 'tester' | 'power-tester';
  monthlyLookLimit: number;
  monthlyCapsuleLimit: number;
  locale: Locale;
  localeExplicit: boolean;
  invitedByTenantId: string | null;
  inviteCodeUsed: string | null;
  inviteQuota: number;
  legalVersionAccepted: string | null;
  legalAcceptedAt: string | null;
  quotaOverrides: UserQuotaOverrides;
  createdAt: string;
  deletedAt: string | null;
}

export interface InviteRecord {
  code: string;
  issuerTenantId: string | null;
  issuerTenantHash: string;
  maxUses: number;
  usedCount: number;
  revokedAt: string | null;
  expiresAt: string | null;
  note: string;
  createdAt: string;
}

export interface ReferralEdgeSummary {
  parentHashPrefix: string;
  childHashPrefix: string;
  inviteCode: string;
  createdAt: string;
}

export interface ReferralGraphSummary {
  totalInvites: number;
  activeInvites: number;
  totalRedemptions: number;
  uniqueReferrers: number;
  rootSeedRedemptions: number;
  topReferrers: Array<{ tenantHashPrefix: string; invitedCount: number }>;
  recentEdges: ReferralEdgeSummary[];
}

export interface BannedUserRecord {
  tenantHashPrefix: string;
  tgUserIdHash: string;
  reason: string;
  bannedBy: string;
  bannedAt: string;
}

export interface UserUsageWindow {
  requestsToday: number;
  requestsMonth: number;
  tokensToday: number;
  tokensMonth: number;
  spendTodayUsd: number;
  spendMonthUsd: number;
}

/**
 * Strictly privacy-preserving admin monitoring row.
 * Exposes counts & token/USD aggregates ONLY — zero photos, zero wardrobe text, zero private messages.
 */
export interface AnonymizedUserUsageSummary {
  tenantHashPrefix: string;
  tenantHash: string;
  locale: Locale;
  plan: string;
  legalAccepted: boolean;
  isBanned: boolean;
  looksCount: number;
  invitedCount: number;
  requestsToday: number;
  requestsMonth: number;
  tokensToday: number;
  tokensMonth: number;
  spendTodayUsd: number;
  spendMonthUsd: number;
  createdAt: string;
}

export interface StyleOverlayRules {
  tone: ToneLevel;
  strictness: 'low' | 'medium' | 'high';
  targetAesthetic: string;
  hardPreferences: string[];
  customRules: string[];
}

export interface StyleOverlay {
  tenantId: string;
  version: number;
  rawUserInstruction: string;
  compiledRules: StyleOverlayRules;
  toneLevel: ToneLevel;
  updatedAt: string;
}

export interface DetectedGarment {
  category: GarmentCategory;
  title: string;
  color: string;
  fabric: string;
  matchedItemId: string | null;
  confidence: number;
  bbox?: [number, number, number, number];
}

export interface CritiqueVerdict {
  status: LookStatus;
  score: number | null;
  confidence: 'high' | 'medium' | 'low';
  comparison: string;
  whatWorks: string;
  mainConstraint: {
    kind: ConstraintKind;
    text: string;
  };
  actionableProbe: string;
  anchorLookIds: string[];
}

export interface LookRecord {
  lookId: string;
  tenantId: string;
  createdAt: string;
  occasion: string;
  status: LookStatus;
  score: number | null;
  review: CritiqueVerdict;
  anchorLookIds: string[];
  promptVersion: string;
  overlayVersion: number;
  photoIds: string[];
  itemIds: string[];
}

export interface WardrobeItem {
  itemId: string;
  tenantId: string;
  code: string;
  category: GarmentCategory;
  title: string;
  color: string;
  fabric: string;
  cropR2Key: string | null;
  confirmedByUser: boolean;
  wearCount: number;
  mergedIntoItemId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UsageLedgerEntry {
  eventId: string;
  tenantHash: string;
  sessionId: string;
  operation: string;
  tier: 'tier0' | 'tier1' | 'tier2' | 'tier3';
  provider: string;
  model: string;
  promptTokens: number;
  cachedTokens: number;
  completionTokens: number;
  realCashCostUsd: number;
  latencyMs: number;
  createdAt: string;
}

export interface GuardrailSnapshot {
  onboardingConversionPct: number;
  retentionD7Pct: number;
  retentionD3CurrentPct: number;
  retentionD3BaselinePct: number;
  retentionD3RelativeDropPct: number;
  sampleSize: number;
  avgRealCostPerSessionUsd: number;
  mtdRealApiCostUsd: number;
  alerts: string[];
  autoRollbackRecommended: boolean;
}

/** Minimal D1-compatible SQL interface so domain stays 100% testable without Cloudflare runtime. */
export interface SqlStatement {
  bind(...values: unknown[]): SqlStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ success: boolean; meta?: { changes?: number } }>;
}

export interface SqlDatabase {
  prepare(query: string): SqlStatement;
  batch?(statements: SqlStatement[]): Promise<unknown[]>;
}
