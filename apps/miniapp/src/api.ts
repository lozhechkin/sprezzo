import type { Locale } from './i18n.js';

export interface MiniAppLook {
  lookId: string;
  createdAt: string;
  occasion: string;
  status: 'complete' | 'insufficient-evidence' | 'mixed-variants';
  score: number | null;
  anchorLookIds?: string[];
  photoUrls: string[];
  review: {
    confidence: string;
    comparison: string;
    whatWorks: string;
    mainConstraint: { kind: string; text: string };
    actionableProbe: string;
  };
}

export interface MiniAppItem {
  itemId: string;
  code: string;
  category: string;
  title: string;
  color: string;
  fabric: string;
  confirmedByUser: boolean;
  wearCount: number;
}

export interface MiniAppDigest {
  generatedAt: string;
  totalActiveItems: number;
  confirmedItems: number;
  looksLast7Days: number;
  avgScoreLast7Days: number | null;
  topCombos: Array<{ title: string; score: number | null; source: string; detail: string }>;
  workhorses: MiniAppItem[];
  underwornGems: MiniAppItem[];
  summaryText: string;
}

export interface MiniAppCapsule {
  days: number;
  occasion: string;
  selectedItems: MiniAppItem[];
  dayPlans: Array<{ day: number; items: MiniAppItem[]; note: string }>;
  gaps: string[];
}

export interface MiniAppOverlay {
  version: number;
  rawUserInstruction: string;
  toneLevel: string;
  compiledRules: {
    tone: string;
    strictness: string;
    targetAesthetic: string;
    customRules: string[];
  };
}

export interface MiniAppProfile {
  locale: Locale;
  localeExplicit: boolean;
  plan: string;
  inviteQuota: number;
  inviteCodeUsed: string | null;
  legalVersionRequired: string;
  legalAccepted: boolean;
  legalAcceptedAt: string | null;
}

export interface MiniAppInvite {
  code: string;
  maxUses: number;
  usedCount: number;
  revokedAt: string | null;
  createdAt: string;
}

export interface MiniAppInvitesResponse {
  quota: number;
  remainingQuota: number;
  referredCount: number;
  invites: MiniAppInvite[];
  botUsername: string | null;
}

export interface LegalDocView {
  kind: 'eula' | 'terms' | 'privacy' | 'disclaimer';
  version: string;
  title: string;
  summary: string;
  body: string;
}

export interface LegalBundleResponse {
  version: string;
  locale: Locale;
  consentPrompt: string;
  documents: Record<'eula' | 'terms' | 'privacy' | 'disclaimer', LegalDocView>;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string
  ) {
    super(`API ${status}: ${code}`);
  }
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: {
        initData?: string;
        ready?: () => void;
        expand?: () => void;
      };
    };
  }
}

export function getTelegramInitData(): string {
  return window.Telegram?.WebApp?.initData ?? '';
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const initData = getTelegramInitData();
  const res = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(initData ? { 'X-Telegram-Init-Data': initData } : {}),
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(res.status, body.error ?? `http_${res.status}`);
  }
  return (await res.json()) as T;
}

export const miniAppApi = {
  getProfile: () => apiFetch<MiniAppProfile>('/api/me/profile'),
  setLocale: (locale: Locale) =>
    apiFetch<{ ok: true; locale: Locale }>('/api/me/locale', {
      method: 'POST',
      body: JSON.stringify({ locale }),
    }),
  acceptConsent: () =>
    apiFetch<{ ok: true; version: string; acceptedAt: string }>('/api/me/consent', {
      method: 'POST',
      body: JSON.stringify({ accept: true }),
    }),
  getLegal: (locale: Locale) => apiFetch<LegalBundleResponse>(`/api/legal?lang=${encodeURIComponent(locale)}`),
  getInvites: () => apiFetch<MiniAppInvitesResponse>('/api/me/invites'),
  createInvite: () =>
    apiFetch<{ invite: MiniAppInvite; remainingQuota: number }>('/api/me/invites', {
      method: 'POST',
    }),
  listLooks: () => apiFetch<{ looks: MiniAppLook[] }>('/api/me/looks'),
  listWardrobe: () => apiFetch<{ items: MiniAppItem[] }>('/api/me/wardrobe'),
  getDigest: () => apiFetch<MiniAppDigest>('/api/me/digest'),
  getCapsule: (days: number, occasion: string, rainy: boolean) =>
    apiFetch<MiniAppCapsule>(
      `/api/me/capsule?days=${encodeURIComponent(days)}&occasion=${encodeURIComponent(occasion)}&rainy=${rainy ? '1' : '0'}`
    ),
  confirmItem: (itemId: string) => apiFetch<{ ok: true }>(`/api/me/wardrobe/${encodeURIComponent(itemId)}/confirm`, { method: 'POST' }),
  mergeItems: (sourceItemId: string, targetItemId: string) =>
    apiFetch<{ ok: true }>('/api/me/wardrobe/merge', {
      method: 'POST',
      body: JSON.stringify({ sourceItemId, targetItemId }),
    }),
  deleteItem: (itemId: string) => apiFetch<{ ok: true }>(`/api/me/wardrobe/${encodeURIComponent(itemId)}`, { method: 'DELETE' }),
  getStyle: () => apiFetch<{ overlay: MiniAppOverlay | null }>('/api/me/style'),
  updateStyle: (instruction: string) =>
    apiFetch<{ overlay: MiniAppOverlay }>('/api/me/style', {
      method: 'POST',
      body: JSON.stringify({ instruction }),
    }),
  resetStyle: () => apiFetch<{ ok: true }>('/api/me/style', { method: 'DELETE' }),
  submitFeedback: (message: string) =>
    apiFetch<{ ok: true; feedbackId: string }>('/api/me/feedback', {
      method: 'POST',
      body: JSON.stringify({ message }),
    }),
  exportData: () => apiFetch<Record<string, unknown>>('/api/me/export'),
  deleteAccount: () => apiFetch<{ ok: true }>('/api/me/account', { method: 'DELETE' }),
};
