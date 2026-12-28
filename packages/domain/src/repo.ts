import { sha256Hex } from './exif.js';
import { LEGAL_VERSION } from './legal.js';
import {
  normalizeLocale,
  type AnonymizedUserUsageSummary,
  type BannedUserRecord,
  type CritiqueVerdict,
  type DetectedGarment,
  type GarmentCategory,
  type InviteRecord,
  type Locale,
  type LookRecord,
  type ReferralGraphSummary,
  type SqlDatabase,
  type SqlStatement,
  type StyleOverlay,
  type StyleOverlayRules,
  type Tenant,
  type UsageLedgerEntry,
  type UserQuotaOverrides,
  type UserUsageWindow,
  type WardrobeItem,
} from './types.js';

const CATEGORY_PREFIX: Record<GarmentCategory, string> = {
  outerwear: 'COAT',
  jacket: 'JCKT',
  knit: 'KNIT',
  top: 'TOPS',
  bottom: 'PANT',
  dress: 'DRSS',
  shoes: 'SHOE',
  accessory: 'ACCS',
};

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateInviteCode(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let out = 'SPZ-';
  for (let i = 0; i < bytes.length; i++) {
    out += INVITE_ALPHABET[bytes[i]! % INVITE_ALPHABET.length];
  }
  return out;
}

function generateAccountLinkCode(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let raw = '';
  for (let i = 0; i < bytes.length; i++) {
    raw += INVITE_ALPHABET[bytes[i]! % INVITE_ALPHABET.length];
  }
  return `LNK-${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
}

function normalizeAccountLinkCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

export const DEFAULT_OVERLAY_RULES: StyleOverlayRules = {
  tone: 'direct',
  strictness: 'medium',
  targetAesthetic: '',
  hardPreferences: [],
  customRules: [],
};

export function buildHourlyPhotoBucket(nowIso: string): { bucketKey: string; expiresAtIso: string } {
  const hourPrefix = nowIso.slice(0, 13); // YYYY-MM-DDTHH
  const hourStartMs = Date.parse(`${hourPrefix}:00:00Z`);
  const expiresAtIso = Number.isNaN(hourStartMs)
    ? new Date(Date.now() + 3600_000).toISOString()
    : new Date(hourStartMs + 3600_000).toISOString();
  return {
    bucketKey: `photo_hour:${hourPrefix}`,
    expiresAtIso,
  };
}

/**
 * Enforces strict row-level multi-tenant isolation by requiring an explicit tenantId
 * on every user-facing data read/write operation.
 */
export class TenantScopedRepo {
  constructor(private readonly db: SqlDatabase) {}

  async getOrCreateTenantByHash(
    tgUserIdHash: string,
    nowIso = new Date().toISOString(),
    detectedLanguageCode?: string
  ): Promise<{ tenant: Tenant; isNew: boolean }> {
    const existing = await this.db
      .prepare(
        `SELECT tenant_id, tg_user_id_hash, plan, monthly_look_limit, monthly_capsule_limit,
                locale, locale_explicit, invited_by_tenant_id, invite_code_used, invite_quota,
                legal_version_accepted, legal_accepted_at,
                daily_request_limit, monthly_request_limit, daily_token_limit, monthly_token_limit,
                daily_spend_limit_usd, monthly_spend_limit_usd,
                created_at, deleted_at
         FROM tenants WHERE tg_user_id_hash = ? AND deleted_at IS NULL`
      )
      .bind(tgUserIdHash)
      .first<Record<string, unknown>>();

    const resolvedRow =
      existing ??
      (await this.db
        .prepare(
          `SELECT t.tenant_id, t.tg_user_id_hash, t.plan, t.monthly_look_limit, t.monthly_capsule_limit,
                  t.locale, t.locale_explicit, t.invited_by_tenant_id, t.invite_code_used, t.invite_quota,
                  t.legal_version_accepted, t.legal_accepted_at,
                  t.daily_request_limit, t.monthly_request_limit, t.daily_token_limit, t.monthly_token_limit,
                  t.daily_spend_limit_usd, t.monthly_spend_limit_usd,
                  t.created_at, t.deleted_at
           FROM rate_limits rl
           JOIN tenants t ON t.tenant_id = rl.tenant_id
           WHERE rl.bucket_key = ? AND t.deleted_at IS NULL
           LIMIT 1`
        )
        .bind(`alias_hash:${tgUserIdHash}`)
        .first<Record<string, unknown>>());

    if (resolvedRow) {
      const tenant = this.mapTenantRow(resolvedRow);
      if (!tenant.localeExplicit && detectedLanguageCode) {
        const detected = normalizeLocale(detectedLanguageCode, tenant.locale);
        if (detected !== tenant.locale) {
          await this.db
            .prepare('UPDATE tenants SET locale = ? WHERE tenant_id = ?')
            .bind(detected, tenant.tenantId)
            .run();
          tenant.locale = detected;
        }
      }
      return { isNew: false, tenant };
    }

    const tenantId = `tnt_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const initialLocale = normalizeLocale(detectedLanguageCode, 'ru');
    await this.db
      .prepare(
        `INSERT INTO tenants (tenant_id, tg_user_id_hash, plan, monthly_look_limit, monthly_capsule_limit, locale, locale_explicit, invite_quota, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, 3, ?)`
      )
      .bind(tenantId, tgUserIdHash, 'tester', 40, 3, initialLocale, nowIso)
      .run();

    return {
      isNew: true,
      tenant: {
        tenantId,
        tgUserIdHash,
        plan: 'tester',
        monthlyLookLimit: 40,
        monthlyCapsuleLimit: 3,
        locale: initialLocale,
        localeExplicit: false,
        invitedByTenantId: null,
        inviteCodeUsed: null,
        inviteQuota: 3,
        legalVersionAccepted: null,
        legalAcceptedAt: null,
        quotaOverrides: {
          dailyRequestLimit: null,
          monthlyRequestLimit: null,
          dailyTokenLimit: null,
          monthlyTokenLimit: null,
          dailySpendLimitUsd: null,
          monthlySpendLimitUsd: null,
        },
        createdAt: nowIso,
        deletedAt: null,
      },
    };
  }

  async setTenantLocale(tenantId: string, locale: Locale, explicit = true): Promise<Locale> {
    const normalized = normalizeLocale(locale, 'ru');
    await this.db
      .prepare('UPDATE tenants SET locale = ?, locale_explicit = ? WHERE tenant_id = ?')
      .bind(normalized, explicit ? 1 : 0, tenantId)
      .run();
    return normalized;
  }

  async acceptLegalConsent(
    tenantId: string,
    version: string = LEGAL_VERSION,
    nowIso = new Date().toISOString()
  ): Promise<{ version: string; acceptedAt: string }> {
    await this.db
      .prepare('UPDATE tenants SET legal_version_accepted = ?, legal_accepted_at = ? WHERE tenant_id = ?')
      .bind(version, nowIso, tenantId)
      .run();
    return { version, acceptedAt: nowIso };
  }

  hasAcceptedLegal(tenant: Tenant, requiredVersion: string = LEGAL_VERSION): boolean {
    return tenant.legalVersionAccepted === requiredVersion && Boolean(tenant.legalAcceptedAt);
  }

  // ==================== Referral Invites & Invitation Graph ====================

  async createUserInvite(params: {
    issuerTenantId: string;
    issuerTenantHash: string;
    maxUses?: number;
    note?: string;
    expiresAt?: string | null;
    nowIso?: string;
  }): Promise<{ ok: true; invite: InviteRecord; remainingQuota: number } | { ok: false; reason: 'quota_exhausted' | 'tenant_not_found' }> {
    const nowIso = params.nowIso ?? new Date().toISOString();
    const tenantRow = await this.db
      .prepare('SELECT invite_quota FROM tenants WHERE tenant_id = ? AND deleted_at IS NULL')
      .bind(params.issuerTenantId)
      .first<Record<string, unknown>>();
    if (!tenantRow) return { ok: false, reason: 'tenant_not_found' };

    const quota = Math.max(0, Number(tenantRow.invite_quota ?? 3));
    const issuedRow = await this.db
      .prepare('SELECT COUNT(*) as cnt FROM invites WHERE issuer_tenant_id = ? AND revoked_at IS NULL')
      .bind(params.issuerTenantId)
      .first<Record<string, unknown>>();
    const issuedCount = Number(issuedRow?.cnt ?? 0);
    if (issuedCount >= quota) {
      return { ok: false, reason: 'quota_exhausted' };
    }

    const code = generateInviteCode();
    const maxUses = Math.max(1, Math.min(5, Math.floor(params.maxUses ?? 1)));
    const note = (params.note ?? '').trim().slice(0, 120);
    await this.db
      .prepare(
        `INSERT INTO invites (code, issuer_tenant_id, issuer_tenant_hash, max_uses, used_count, expires_at, note, created_at)
         VALUES (?, ?, ?, ?, 0, ?, ?, ?)`
      )
      .bind(code, params.issuerTenantId, params.issuerTenantHash, maxUses, params.expiresAt ?? null, note, nowIso)
      .run();

    return {
      ok: true,
      invite: {
        code,
        issuerTenantId: params.issuerTenantId,
        issuerTenantHash: params.issuerTenantHash,
        maxUses,
        usedCount: 0,
        revokedAt: null,
        expiresAt: params.expiresAt ?? null,
        note,
        createdAt: nowIso,
      },
      remainingQuota: Math.max(0, quota - issuedCount - 1),
    };
  }

  async createAdminInvite(params: {
    maxUses?: number;
    note?: string;
    expiresAt?: string | null;
    customCode?: string;
    nowIso?: string;
  }): Promise<InviteRecord> {
    const nowIso = params.nowIso ?? new Date().toISOString();
    const code = params.customCode
      ? params.customCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24)
      : generateInviteCode();
    const maxUses = Math.max(1, Math.min(1000, Math.floor(params.maxUses ?? 10)));
    const note = (params.note ?? 'admin_seed').trim().slice(0, 120);

    await this.db
      .prepare(
        `INSERT INTO invites (code, issuer_tenant_id, issuer_tenant_hash, max_uses, used_count, expires_at, note, created_at)
         VALUES (?, NULL, 'admin:root', ?, 0, ?, ?, ?)`
      )
      .bind(code, maxUses, params.expiresAt ?? null, note, nowIso)
      .run();

    return {
      code,
      issuerTenantId: null,
      issuerTenantHash: 'admin:root',
      maxUses,
      usedCount: 0,
      revokedAt: null,
      expiresAt: params.expiresAt ?? null,
      note,
      createdAt: nowIso,
    };
  }

  async listUserInvites(tenantId: string, tenantHash: string): Promise<{
    quota: number;
    remainingQuota: number;
    referredCount: number;
    invites: InviteRecord[];
  }> {
    const tenantRow = await this.db
      .prepare('SELECT invite_quota FROM tenants WHERE tenant_id = ?')
      .bind(tenantId)
      .first<Record<string, unknown>>();
    const quota = Math.max(0, Number(tenantRow?.invite_quota ?? 3));

    const inviteRows = await this.db
      .prepare('SELECT * FROM invites WHERE issuer_tenant_id = ? ORDER BY created_at DESC LIMIT 50')
      .bind(tenantId)
      .all<Record<string, unknown>>();
    const invites = inviteRows.results.map((r) => this.mapInviteRow(r));
    const activeIssued = invites.filter((i) => !i.revokedAt).length;

    const refRow = await this.db
      .prepare('SELECT COUNT(*) as cnt FROM referral_edges WHERE parent_tenant_hash = ?')
      .bind(tenantHash)
      .first<Record<string, unknown>>();

    return {
      quota,
      remainingQuota: Math.max(0, quota - activeIssued),
      referredCount: Number(refRow?.cnt ?? 0),
      invites,
    };
  }

  async redeemInvite(params: {
    code: string;
    childTenantId: string;
    childTenantHash: string;
    nowIso?: string;
  }): Promise<
    | { ok: true; inviteCode: string; parentTenantHash: string }
    | { ok: false; reason: 'invalid' | 'revoked' | 'expired' | 'exhausted' | 'self_referral' | 'already_redeemed' }
  > {
    const nowIso = params.nowIso ?? new Date().toISOString();
    const normalizedCode = params.code.trim().toUpperCase();
    if (!normalizedCode) return { ok: false, reason: 'invalid' };

    const childRow = await this.db
      .prepare('SELECT invite_code_used FROM tenants WHERE tenant_id = ? AND deleted_at IS NULL')
      .bind(params.childTenantId)
      .first<Record<string, unknown>>();
    if (childRow?.invite_code_used) {
      return { ok: false, reason: 'already_redeemed' };
    }

    const existingEdge = await this.db
      .prepare('SELECT edge_id FROM referral_edges WHERE child_tenant_hash = ?')
      .bind(params.childTenantHash)
      .first<Record<string, unknown>>();
    if (existingEdge) {
      return { ok: false, reason: 'already_redeemed' };
    }

    const invRow = await this.db
      .prepare('SELECT * FROM invites WHERE code = ?')
      .bind(normalizedCode)
      .first<Record<string, unknown>>();
    if (!invRow) return { ok: false, reason: 'invalid' };

    const invite = this.mapInviteRow(invRow);
    if (invite.revokedAt) return { ok: false, reason: 'revoked' };
    if (invite.expiresAt && Date.parse(invite.expiresAt) < Date.parse(nowIso)) {
      return { ok: false, reason: 'expired' };
    }
    if (invite.usedCount >= invite.maxUses) return { ok: false, reason: 'exhausted' };
    if (invite.issuerTenantHash === params.childTenantHash) {
      return { ok: false, reason: 'self_referral' };
    }

    const upd = await this.db
      .prepare('UPDATE invites SET used_count = used_count + 1 WHERE code = ? AND used_count < max_uses AND revoked_at IS NULL')
      .bind(invite.code)
      .run();
    if (upd.meta?.changes !== undefined && upd.meta.changes === 0) {
      return { ok: false, reason: 'exhausted' };
    }

    await this.db
      .prepare('UPDATE tenants SET invited_by_tenant_id = ?, invite_code_used = ? WHERE tenant_id = ?')
      .bind(invite.issuerTenantId, invite.code, params.childTenantId)
      .run();

    const edgeId = `ref_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
    await this.db
      .prepare(
        `INSERT INTO referral_edges (edge_id, parent_tenant_hash, child_tenant_hash, invite_code, created_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .bind(edgeId, invite.issuerTenantHash, params.childTenantHash, invite.code, nowIso)
      .run();

    return { ok: true, inviteCode: invite.code, parentTenantHash: invite.issuerTenantHash };
  }

  /**
   * Privacy-preserving referral graph summary for admin pulse & analytics.
   * Exposes ONLY anonymized hash prefixes, codes, timestamps, and counts.
   */
  async getReferralGraphSummary(limitEdges = 100): Promise<ReferralGraphSummary> {
    const inviteStats = await this.db
      .prepare(
        `SELECT COUNT(*) as total,
                SUM(CASE WHEN revoked_at IS NULL AND used_count < max_uses THEN 1 ELSE 0 END) as active
         FROM invites`
      )
      .first<Record<string, unknown>>();

    const edgeRows = await this.db
      .prepare(
        'SELECT parent_tenant_hash, child_tenant_hash, invite_code, created_at FROM referral_edges ORDER BY created_at DESC LIMIT ?'
      )
      .bind(limitEdges)
      .all<Record<string, unknown>>();

    const totalEdgeRow = await this.db
      .prepare(
        `SELECT COUNT(*) as total,
                COUNT(DISTINCT CASE WHEN parent_tenant_hash != 'admin:root' THEN parent_tenant_hash END) as unique_referrers,
                SUM(CASE WHEN parent_tenant_hash = 'admin:root' THEN 1 ELSE 0 END) as root_seed_redemptions
         FROM referral_edges`
      )
      .first<Record<string, unknown>>();

    const topRows = await this.db
      .prepare(
        `SELECT parent_tenant_hash, COUNT(*) as cnt
         FROM referral_edges
         WHERE parent_tenant_hash != 'admin:root'
         GROUP BY parent_tenant_hash
         ORDER BY cnt DESC
         LIMIT 20`
      )
      .all<Record<string, unknown>>();

    const fmtPrefix = (h: string) => (h === 'admin:root' ? 'admin:root' : h.slice(0, 10));

    return {
      totalInvites: Number(inviteStats?.total ?? 0),
      activeInvites: Number(inviteStats?.active ?? 0),
      totalRedemptions: Number(totalEdgeRow?.total ?? 0),
      uniqueReferrers: Number(totalEdgeRow?.unique_referrers ?? 0),
      rootSeedRedemptions: Number(totalEdgeRow?.root_seed_redemptions ?? 0),
      topReferrers: topRows.results.map((r) => ({
        tenantHashPrefix: fmtPrefix(String(r.parent_tenant_hash)),
        invitedCount: Number(r.cnt ?? 0),
      })),
      recentEdges: edgeRows.results.map((r) => ({
        parentHashPrefix: fmtPrefix(String(r.parent_tenant_hash)),
        childHashPrefix: fmtPrefix(String(r.child_tenant_hash)),
        inviteCode: String(r.invite_code),
        createdAt: String(r.created_at),
      })),
    };
  }

  // ==================== Admin Ban Tool (Survives /delete_me) ====================

  async banUser(params: {
    tgUserIdHash: string;
    reason?: string;
    bannedBy?: string;
    nowIso?: string;
  }): Promise<BannedUserRecord> {
    const nowIso = params.nowIso ?? new Date().toISOString();
    const reason = (params.reason ?? 'policy_violation').trim().slice(0, 240);
    const bannedBy = (params.bannedBy ?? 'admin').trim().slice(0, 60);
    await this.db
      .prepare(
        `INSERT INTO banned_users (tg_user_id_hash, reason, banned_by, banned_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(tg_user_id_hash) DO UPDATE SET
           reason = excluded.reason,
           banned_by = excluded.banned_by,
           banned_at = excluded.banned_at`
      )
      .bind(params.tgUserIdHash, reason, bannedBy, nowIso)
      .run();

    return {
      tenantHashPrefix: params.tgUserIdHash.slice(0, 10),
      tgUserIdHash: params.tgUserIdHash,
      reason,
      bannedBy,
      bannedAt: nowIso,
    };
  }

  async unbanUser(tgUserIdHash: string): Promise<boolean> {
    const existing = await this.db
      .prepare('SELECT tg_user_id_hash FROM banned_users WHERE tg_user_id_hash = ?')
      .bind(tgUserIdHash)
      .first<Record<string, unknown>>();
    if (!existing) return false;
    await this.db.prepare('DELETE FROM banned_users WHERE tg_user_id_hash = ?').bind(tgUserIdHash).run();
    return true;
  }

  async isUserBanned(tgUserIdHash: string): Promise<{ banned: boolean; reason: string; bannedAt: string | null }> {
    const row = await this.db
      .prepare('SELECT reason, banned_at FROM banned_users WHERE tg_user_id_hash = ?')
      .bind(tgUserIdHash)
      .first<Record<string, unknown>>();
    if (!row) return { banned: false, reason: '', bannedAt: null };
    return {
      banned: true,
      reason: String(row.reason ?? ''),
      bannedAt: String(row.banned_at ?? ''),
    };
  }

  async listBannedUsers(limit = 100): Promise<BannedUserRecord[]> {
    const rows = await this.db
      .prepare('SELECT tg_user_id_hash, reason, banned_by, banned_at FROM banned_users ORDER BY banned_at DESC LIMIT ?')
      .bind(limit)
      .all<Record<string, unknown>>();
    return rows.results.map((r) => ({
      tenantHashPrefix: String(r.tg_user_id_hash).slice(0, 10),
      tgUserIdHash: String(r.tg_user_id_hash),
      reason: String(r.reason ?? ''),
      bannedBy: String(r.banned_by ?? 'admin'),
      bannedAt: String(r.banned_at ?? ''),
    }));
  }

  // ==================== Per-User Hard Quota & Privacy-Preserving Usage Monitoring ====================

  async getUserUsageWindow(tenantHash: string, nowIso = new Date().toISOString()): Promise<UserUsageWindow> {
    const dayPrefix = nowIso.slice(0, 10);
    const monthPrefix = nowIso.slice(0, 7);

    const [dayRow, monthRow] = await Promise.all([
      this.db
        .prepare(
          `SELECT COUNT(*) as reqs,
                  COALESCE(SUM(prompt_tokens + completion_tokens), 0) as tokens,
                  COALESCE(SUM(real_cash_cost_usd), 0) as spend
           FROM llm_usage_ledger
           WHERE tenant_hash = ? AND created_at LIKE ?`
        )
        .bind(tenantHash, `${dayPrefix}%`)
        .first<Record<string, unknown>>(),
      this.db
        .prepare(
          `SELECT COUNT(*) as reqs,
                  COALESCE(SUM(prompt_tokens + completion_tokens), 0) as tokens,
                  COALESCE(SUM(real_cash_cost_usd), 0) as spend
           FROM llm_usage_ledger
           WHERE tenant_hash = ? AND created_at LIKE ?`
        )
        .bind(tenantHash, `${monthPrefix}%`)
        .first<Record<string, unknown>>(),
    ]);

    return {
      requestsToday: Number(dayRow?.reqs ?? 0),
      requestsMonth: Number(monthRow?.reqs ?? 0),
      tokensToday: Number(dayRow?.tokens ?? 0),
      tokensMonth: Number(monthRow?.tokens ?? 0),
      spendTodayUsd: Number(Number(dayRow?.spend ?? 0).toFixed(6)),
      spendMonthUsd: Number(Number(monthRow?.spend ?? 0).toFixed(6)),
    };
  }

  async getTenantQuotaOverridesByHash(tgUserIdHash: string): Promise<UserQuotaOverrides> {
    const row = await this.db
      .prepare(
        `SELECT daily_request_limit, monthly_request_limit, daily_token_limit, monthly_token_limit,
                daily_spend_limit_usd, monthly_spend_limit_usd
         FROM tenants WHERE tg_user_id_hash = ? AND deleted_at IS NULL`
      )
      .bind(tgUserIdHash)
      .first<Record<string, unknown>>();
    if (!row) {
      return {
        dailyRequestLimit: null,
        monthlyRequestLimit: null,
        dailyTokenLimit: null,
        monthlyTokenLimit: null,
        dailySpendLimitUsd: null,
        monthlySpendLimitUsd: null,
      };
    }
    return {
      dailyRequestLimit: row.daily_request_limit == null ? null : Number(row.daily_request_limit),
      monthlyRequestLimit: row.monthly_request_limit == null ? null : Number(row.monthly_request_limit),
      dailyTokenLimit: row.daily_token_limit == null ? null : Number(row.daily_token_limit),
      monthlyTokenLimit: row.monthly_token_limit == null ? null : Number(row.monthly_token_limit),
      dailySpendLimitUsd: row.daily_spend_limit_usd == null ? null : Number(row.daily_spend_limit_usd),
      monthlySpendLimitUsd: row.monthly_spend_limit_usd == null ? null : Number(row.monthly_spend_limit_usd),
    };
  }

  async updateTenantLimitsByHash(tgUserIdHash: string, overrides: Partial<UserQuotaOverrides>): Promise<boolean> {
    const existing = await this.db
      .prepare('SELECT tenant_id FROM tenants WHERE tg_user_id_hash = ? AND deleted_at IS NULL')
      .bind(tgUserIdHash)
      .first<Record<string, unknown>>();
    if (!existing) return false;

    const current = await this.getTenantQuotaOverridesByHash(tgUserIdHash);
    const merged: UserQuotaOverrides = {
      dailyRequestLimit: overrides.dailyRequestLimit !== undefined ? overrides.dailyRequestLimit : current.dailyRequestLimit,
      monthlyRequestLimit:
        overrides.monthlyRequestLimit !== undefined ? overrides.monthlyRequestLimit : current.monthlyRequestLimit,
      dailyTokenLimit: overrides.dailyTokenLimit !== undefined ? overrides.dailyTokenLimit : current.dailyTokenLimit,
      monthlyTokenLimit:
        overrides.monthlyTokenLimit !== undefined ? overrides.monthlyTokenLimit : current.monthlyTokenLimit,
      dailySpendLimitUsd:
        overrides.dailySpendLimitUsd !== undefined ? overrides.dailySpendLimitUsd : current.dailySpendLimitUsd,
      monthlySpendLimitUsd:
        overrides.monthlySpendLimitUsd !== undefined ? overrides.monthlySpendLimitUsd : current.monthlySpendLimitUsd,
    };

    await this.db
      .prepare(
        `UPDATE tenants SET
           daily_request_limit = ?,
           monthly_request_limit = ?,
           daily_token_limit = ?,
           monthly_token_limit = ?,
           daily_spend_limit_usd = ?,
           monthly_spend_limit_usd = ?
         WHERE tg_user_id_hash = ?`
      )
      .bind(
        merged.dailyRequestLimit,
        merged.monthlyRequestLimit,
        merged.dailyTokenLimit,
        merged.monthlyTokenLimit,
        merged.dailySpendLimitUsd,
        merged.monthlySpendLimitUsd,
        tgUserIdHash
      )
      .run();
    return true;
  }

  /**
   * Privacy-preserving admin usage monitoring:
   * Strictly returns counts and token/USD aggregates ONLY.
   * Never reads look_photos, wardrobe_items, style_overlays, or looks.review_json/occasion.
   */
  async getAnonymizedUsageMonitoring(
    nowIso = new Date().toISOString(),
    limit = 100
  ): Promise<{
    totals: {
      totalTenants: number;
      bannedUsers: number;
      requestsToday: number;
      requestsMonth: number;
      tokensToday: number;
      tokensMonth: number;
      spendTodayUsd: number;
      spendMonthUsd: number;
    };
    users: AnonymizedUserUsageSummary[];
  }> {
    const dayPrefix = nowIso.slice(0, 10);
    const monthPrefix = nowIso.slice(0, 7);

    const [tenantRows, bannedRows, dayTotals, monthTotals] = await Promise.all([
      this.db
        .prepare(
          `SELECT t.tenant_id, t.tg_user_id_hash, t.locale, t.plan, t.legal_version_accepted, t.created_at,
                  (SELECT COUNT(*) FROM looks l WHERE l.tenant_id = t.tenant_id) as looks_count,
                  (SELECT COUNT(*) FROM referral_edges re WHERE re.parent_tenant_hash = t.tg_user_id_hash) as invited_count,
                  (SELECT COUNT(*) FROM llm_usage_ledger u WHERE u.tenant_hash = t.tg_user_id_hash AND u.created_at LIKE ?) as reqs_today,
                  (SELECT COUNT(*) FROM llm_usage_ledger u WHERE u.tenant_hash = t.tg_user_id_hash AND u.created_at LIKE ?) as reqs_month,
                  (SELECT COALESCE(SUM(u.prompt_tokens + u.completion_tokens), 0) FROM llm_usage_ledger u WHERE u.tenant_hash = t.tg_user_id_hash AND u.created_at LIKE ?) as tokens_today,
                  (SELECT COALESCE(SUM(u.prompt_tokens + u.completion_tokens), 0) FROM llm_usage_ledger u WHERE u.tenant_hash = t.tg_user_id_hash AND u.created_at LIKE ?) as tokens_month,
                  (SELECT COALESCE(SUM(u.real_cash_cost_usd), 0) FROM llm_usage_ledger u WHERE u.tenant_hash = t.tg_user_id_hash AND u.created_at LIKE ?) as spend_today,
                  (SELECT COALESCE(SUM(u.real_cash_cost_usd), 0) FROM llm_usage_ledger u WHERE u.tenant_hash = t.tg_user_id_hash AND u.created_at LIKE ?) as spend_month,
                  EXISTS(SELECT 1 FROM banned_users b WHERE b.tg_user_id_hash = t.tg_user_id_hash) as is_banned
           FROM tenants t
           WHERE t.deleted_at IS NULL
           ORDER BY spend_month DESC, t.created_at DESC
           LIMIT ?`
        )
        .bind(
          `${dayPrefix}%`,
          `${monthPrefix}%`,
          `${dayPrefix}%`,
          `${monthPrefix}%`,
          `${dayPrefix}%`,
          `${monthPrefix}%`,
          limit
        )
        .all<Record<string, unknown>>(),
      this.db.prepare('SELECT COUNT(*) as cnt FROM banned_users').first<Record<string, unknown>>(),
      this.db
        .prepare(
          `SELECT COUNT(*) as reqs, COALESCE(SUM(prompt_tokens + completion_tokens), 0) as tokens, COALESCE(SUM(real_cash_cost_usd), 0) as spend
           FROM llm_usage_ledger WHERE created_at LIKE ?`
        )
        .bind(`${dayPrefix}%`)
        .first<Record<string, unknown>>(),
      this.db
        .prepare(
          `SELECT COUNT(*) as reqs, COALESCE(SUM(prompt_tokens + completion_tokens), 0) as tokens, COALESCE(SUM(real_cash_cost_usd), 0) as spend
           FROM llm_usage_ledger WHERE created_at LIKE ?`
        )
        .bind(`${monthPrefix}%`)
        .first<Record<string, unknown>>(),
    ]);

    const totalTenantsRow = await this.db
      .prepare('SELECT COUNT(*) as cnt FROM tenants WHERE deleted_at IS NULL')
      .first<Record<string, unknown>>();

    const users: AnonymizedUserUsageSummary[] = tenantRows.results.map((r) => {
      const hash = String(r.tg_user_id_hash);
      return {
        tenantHashPrefix: hash.slice(0, 10),
        tenantHash: hash,
        locale: normalizeLocale(String(r.locale ?? 'ru'), 'ru'),
        plan: String(r.plan ?? 'tester'),
        legalAccepted: Boolean(r.legal_version_accepted),
        isBanned: Boolean(r.is_banned),
        looksCount: Number(r.looks_count ?? 0),
        invitedCount: Number(r.invited_count ?? 0),
        requestsToday: Number(r.reqs_today ?? 0),
        requestsMonth: Number(r.reqs_month ?? 0),
        tokensToday: Number(r.tokens_today ?? 0),
        tokensMonth: Number(r.tokens_month ?? 0),
        spendTodayUsd: Number(Number(r.spend_today ?? 0).toFixed(6)),
        spendMonthUsd: Number(Number(r.spend_month ?? 0).toFixed(6)),
        createdAt: String(r.created_at ?? ''),
      };
    });

    return {
      totals: {
        totalTenants: Number(totalTenantsRow?.cnt ?? 0),
        bannedUsers: Number(bannedRows?.cnt ?? 0),
        requestsToday: Number(dayTotals?.reqs ?? 0),
        requestsMonth: Number(monthTotals?.reqs ?? 0),
        tokensToday: Number(dayTotals?.tokens ?? 0),
        tokensMonth: Number(monthTotals?.tokens ?? 0),
        spendTodayUsd: Number(Number(dayTotals?.spend ?? 0).toFixed(6)),
        spendMonthUsd: Number(Number(monthTotals?.spend ?? 0).toFixed(6)),
      },
      users,
    };
  }

  // ==================== Style Overlays, Looks, Wardrobe, Rate Limits ====================

  async getStyleOverlay(tenantId: string): Promise<StyleOverlay | null> {
    const row = await this.db
      .prepare('SELECT tenant_id, version, raw_user_instruction, compiled_rules_json, tone_level, updated_at FROM style_overlays WHERE tenant_id = ?')
      .bind(tenantId)
      .first<Record<string, unknown>>();
    if (!row) return null;
    return {
      tenantId: String(row.tenant_id),
      version: Number(row.version),
      rawUserInstruction: String(row.raw_user_instruction ?? ''),
      compiledRules: JSON.parse(String(row.compiled_rules_json || '{}')) as StyleOverlayRules,
      toneLevel: String(row.tone_level || 'direct') as StyleOverlay['toneLevel'],
      updatedAt: String(row.updated_at),
    };
  }

  async upsertStyleOverlay(
    tenantId: string,
    rawUserInstruction: string,
    compiledRules: StyleOverlayRules,
    nowIso = new Date().toISOString()
  ): Promise<StyleOverlay> {
    const current = await this.getStyleOverlay(tenantId);
    const nextVersion = current ? current.version + 1 : 1;
    await this.db
      .prepare(
        `INSERT INTO style_overlays (tenant_id, version, raw_user_instruction, compiled_rules_json, tone_level, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(tenant_id) DO UPDATE SET
           version = excluded.version,
           raw_user_instruction = excluded.raw_user_instruction,
           compiled_rules_json = excluded.compiled_rules_json,
           tone_level = excluded.tone_level,
           updated_at = excluded.updated_at`
      )
      .bind(tenantId, nextVersion, rawUserInstruction, JSON.stringify(compiledRules), compiledRules.tone, nowIso)
      .run();

    return {
      tenantId,
      version: nextVersion,
      rawUserInstruction,
      compiledRules,
      toneLevel: compiledRules.tone,
      updatedAt: nowIso,
    };
  }

  async resetStyleOverlay(tenantId: string): Promise<void> {
    await this.db.prepare('DELETE FROM style_overlays WHERE tenant_id = ?').bind(tenantId).run();
  }

  async findPhotoBySha256(tenantId: string, sha256: string): Promise<{ photoId: string; lookId: string; r2Key: string } | null> {
    const row = await this.db
      .prepare('SELECT photo_id, look_id, r2_key FROM look_photos WHERE tenant_id = ? AND sha256 = ? LIMIT 1')
      .bind(tenantId, sha256)
      .first<Record<string, unknown>>();
    if (!row) return null;
    return {
      photoId: String(row.photo_id),
      lookId: String(row.look_id),
      r2Key: String(row.r2_key),
    };
  }

  async getLook(tenantId: string, lookId: string): Promise<LookRecord | null> {
    const row = await this.db
      .prepare('SELECT * FROM looks WHERE tenant_id = ? AND look_id = ?')
      .bind(tenantId, lookId)
      .first<Record<string, unknown>>();
    if (!row) return null;
    const photos = await this.db
      .prepare('SELECT photo_id FROM look_photos WHERE tenant_id = ? AND look_id = ?')
      .bind(tenantId, lookId)
      .all<Record<string, unknown>>();
    const items = await this.db
      .prepare('SELECT item_id FROM look_items WHERE tenant_id = ? AND look_id = ?')
      .bind(tenantId, lookId)
      .all<Record<string, unknown>>();

    return {
      lookId: String(row.look_id),
      tenantId: String(row.tenant_id),
      createdAt: String(row.created_at),
      occasion: String(row.occasion ?? ''),
      status: String(row.status) as LookRecord['status'],
      score: row.score == null ? null : Number(row.score),
      review: JSON.parse(String(row.review_json)) as CritiqueVerdict,
      anchorLookIds: JSON.parse(String(row.anchor_look_ids_json || '[]')) as string[],
      promptVersion: String(row.prompt_version),
      overlayVersion: Number(row.overlay_version ?? 0),
      photoIds: photos.results.map((p) => String(p.photo_id)),
      itemIds: items.results.map((i) => String(i.item_id)),
    };
  }

  async listLooks(tenantId: string, limit = 50): Promise<LookRecord[]> {
    const rows = await this.db
      .prepare('SELECT look_id FROM looks WHERE tenant_id = ? ORDER BY created_at DESC LIMIT ?')
      .bind(tenantId, limit)
      .all<Record<string, unknown>>();
    const out: LookRecord[] = [];
    for (const r of rows.results) {
      const look = await this.getLook(tenantId, String(r.look_id));
      if (look) out.push(look);
    }
    return out;
  }

  async countMonthlyLooks(tenantId: string, monthPrefix: string): Promise<number> {
    const row = await this.db
      .prepare('SELECT COUNT(*) as cnt FROM looks WHERE tenant_id = ? AND created_at LIKE ?')
      .bind(tenantId, `${monthPrefix}%`)
      .first<Record<string, unknown>>();
    return Number(row?.cnt ?? 0);
  }

  /**
   * Checks and increments a tenant-scoped rate-limit bucket (e.g. 5 photos/hour anti-abuse).
   * Does not increment once the limit is reached so blocked retries never inflate counts.
   */
  async checkAndConsumeRateLimit(params: {
    tenantId: string;
    bucketKey: string;
    limit: number;
    expiresAtIso: string;
  }): Promise<{ allowed: boolean; currentCount: number; limit: number }> {
    const limit = Math.max(1, Math.floor(params.limit));
    const existing = await this.db
      .prepare('SELECT count FROM rate_limits WHERE tenant_id = ? AND bucket_key = ?')
      .bind(params.tenantId, params.bucketKey)
      .first<Record<string, unknown>>();
    const currentCount = Number(existing?.count ?? 0);
    if (currentCount >= limit) {
      return { allowed: false, currentCount, limit };
    }

    await this.db
      .prepare(
        `INSERT INTO rate_limits (tenant_id, bucket_key, count, expires_at)
         VALUES (?, ?, 1, ?)
         ON CONFLICT(tenant_id, bucket_key) DO UPDATE SET
           count = count + 1,
           expires_at = excluded.expires_at`
      )
      .bind(params.tenantId, params.bucketKey, params.expiresAtIso)
      .run();

    return { allowed: true, currentCount: currentCount + 1, limit };
  }

  /**
   * Arms Step 6 ("Verify after-state") for a specific look owned by this tenant.
   * Stored in existing tenant-scoped rate_limits with a 60-minute TTL (zero DB migration, wiped on /delete_me).
   */
  async setPendingFollowUpLook(
    tenantId: string,
    lookId: string,
    nowIso = new Date().toISOString(),
    ttlMinutes = 60
  ): Promise<{ lookId: string; expiresAtIso: string } | null> {
    const owned = await this.getLook(tenantId, lookId);
    if (!owned) return null;
    const expiresAtIso = new Date(Date.parse(nowIso) + Math.max(1, ttlMinutes) * 60_000).toISOString();
    await this.db
      .prepare("DELETE FROM rate_limits WHERE tenant_id = ? AND bucket_key LIKE 'followup:%'")
      .bind(tenantId)
      .run();
    await this.db
      .prepare(
        `INSERT INTO rate_limits (tenant_id, bucket_key, count, expires_at)
         VALUES (?, ?, 1, ?)
         ON CONFLICT(tenant_id, bucket_key) DO UPDATE SET
           count = 1,
           expires_at = excluded.expires_at`
      )
      .bind(tenantId, `followup:${lookId}`, expiresAtIso)
      .run();
    return { lookId, expiresAtIso };
  }

  /**
   * Consumes and returns the tenant's active Step 6 before-look if still within its TTL window.
   */
  async consumePendingFollowUpLook(
    tenantId: string,
    nowIso = new Date().toISOString()
  ): Promise<LookRecord | null> {
    const row = await this.db
      .prepare(
        "SELECT bucket_key, expires_at FROM rate_limits WHERE tenant_id = ? AND bucket_key LIKE 'followup:%' ORDER BY expires_at DESC LIMIT 1"
      )
      .bind(tenantId)
      .first<Record<string, unknown>>();
    if (!row) return null;

    await this.db
      .prepare("DELETE FROM rate_limits WHERE tenant_id = ? AND bucket_key LIKE 'followup:%'")
      .bind(tenantId)
      .run();

    const expiresMs = Date.parse(String(row.expires_at ?? ''));
    const nowMs = Date.parse(nowIso);
    if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
      return null;
    }

    const bucketKey = String(row.bucket_key ?? '');
    if (!bucketKey.startsWith('followup:')) return null;
    const lookId = bucketKey.slice('followup:'.length);
    if (!lookId) return null;
    return this.getLook(tenantId, lookId);
  }

  /**
   * Stores a pending outfit photo when a new user uploads a photo before accepting legal consent.
   * Automatically consumed & analyzed right after tapping "Accept EULA & Privacy" (zero DB migration).
   */
  async setPendingConsentPhoto(
    tenantId: string,
    payload: { fileId: string; width: number; height: number; fileSize?: number; caption: string },
    nowIso = new Date().toISOString(),
    ttlMinutes = 60
  ): Promise<void> {
    const expiresAtIso = new Date(Date.parse(nowIso) + Math.max(1, ttlMinutes) * 60_000).toISOString();
    const compact = JSON.stringify({
      f: payload.fileId,
      w: payload.width,
      h: payload.height,
      ...(payload.fileSize ? { s: payload.fileSize } : {}),
      c: payload.caption.slice(0, 200),
    });
    await this.db
      .prepare("DELETE FROM rate_limits WHERE tenant_id = ? AND bucket_key LIKE 'pending_photo:%'")
      .bind(tenantId)
      .run();
    await this.db
      .prepare(
        `INSERT INTO rate_limits (tenant_id, bucket_key, count, expires_at)
         VALUES (?, ?, 1, ?)
         ON CONFLICT(tenant_id, bucket_key) DO UPDATE SET
           count = 1,
           expires_at = excluded.expires_at`
      )
      .bind(tenantId, `pending_photo:${compact}`, expiresAtIso)
      .run();
  }

  async consumePendingConsentPhoto(
    tenantId: string,
    nowIso = new Date().toISOString()
  ): Promise<{ fileId: string; width: number; height: number; fileSize?: number; caption: string } | null> {
    const row = await this.db
      .prepare(
        "SELECT bucket_key, expires_at FROM rate_limits WHERE tenant_id = ? AND bucket_key LIKE 'pending_photo:%' ORDER BY expires_at DESC LIMIT 1"
      )
      .bind(tenantId)
      .first<Record<string, unknown>>();
    if (!row) return null;

    await this.db
      .prepare("DELETE FROM rate_limits WHERE tenant_id = ? AND bucket_key LIKE 'pending_photo:%'")
      .bind(tenantId)
      .run();

    const expiresMs = Date.parse(String(row.expires_at ?? ''));
    const nowMs = Date.parse(nowIso);
    if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) return null;

    const key = String(row.bucket_key ?? '');
    if (!key.startsWith('pending_photo:')) return null;
    try {
      const parsed = JSON.parse(key.slice('pending_photo:'.length)) as {
        f?: string;
        w?: number;
        h?: number;
        s?: number;
        c?: string;
      };
      if (!parsed.f) return null;
      return {
        fileId: parsed.f,
        width: Number(parsed.w ?? 0),
        height: Number(parsed.h ?? 0),
        ...(parsed.s ? { fileSize: Number(parsed.s) } : {}),
        caption: String(parsed.c ?? ''),
      };
    } catch {
      return null;
    }
  }

  async saveLookWithPhotoAndItems(params: {
    tenantId: string;
    occasion: string;
    verdict: CritiqueVerdict;
    promptVersion: string;
    overlayVersion: number;
    photo: { r2Key: string; sha256: string; width: number; height: number };
    detectedGarments: DetectedGarment[];
    nowIso?: string;
  }): Promise<{ look: LookRecord; photoId: string; items: WardrobeItem[] }> {
    const nowIso = params.nowIso ?? new Date().toISOString();
    const lookId = `look_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
    const photoId = `pho_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;

    await this.db
      .prepare(
        `INSERT INTO looks (look_id, tenant_id, created_at, occasion, weather_json, status, score, review_json, anchor_look_ids_json, prompt_version, overlay_version)
         VALUES (?, ?, ?, ?, '{}', ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        lookId,
        params.tenantId,
        nowIso,
        params.occasion,
        params.verdict.status,
        params.verdict.score,
        JSON.stringify(params.verdict),
        JSON.stringify(params.verdict.anchorLookIds),
        params.promptVersion,
        params.overlayVersion
      )
      .run();

    await this.db
      .prepare(
        `INSERT INTO look_photos (photo_id, look_id, tenant_id, r2_key, sha256, width, height, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(photoId, lookId, params.tenantId, params.photo.r2Key, params.photo.sha256, params.photo.width, params.photo.height, nowIso)
      .run();

    const savedItems: WardrobeItem[] = [];
    for (const g of params.detectedGarments) {
      let item: WardrobeItem | null = null;
      if (g.matchedItemId) {
        item = await this.getWardrobeItem(params.tenantId, g.matchedItemId);
        if (item) {
          await this.db
            .prepare('UPDATE wardrobe_items SET wear_count = wear_count + 1, updated_at = ? WHERE tenant_id = ? AND item_id = ?')
            .bind(nowIso, params.tenantId, item.itemId)
            .run();
          item = { ...item, wearCount: item.wearCount + 1, updatedAt: nowIso };
        }
      }

      if (!item) {
        const prefix = CATEGORY_PREFIX[g.category] ?? 'ITEM';
        const cntRow = await this.db
          .prepare('SELECT COUNT(*) as cnt FROM wardrobe_items WHERE tenant_id = ? AND code LIKE ?')
          .bind(params.tenantId, `${prefix}-%`)
          .first<Record<string, unknown>>();
        const nextNum = Number(cntRow?.cnt ?? 0) + 1;
        const code = `${prefix}-${String(nextNum).padStart(3, '0')}`;
        const itemId = `itm_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;

        await this.db
          .prepare(
            `INSERT INTO wardrobe_items (item_id, tenant_id, code, category, title, color, fabric, crop_r2_key, confirmed_by_user, wear_count, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?)`
          )
          .bind(itemId, params.tenantId, code, g.category, g.title, g.color, g.fabric, params.photo.r2Key, nowIso, nowIso)
          .run();

        item = {
          itemId,
          tenantId: params.tenantId,
          code,
          category: g.category,
          title: g.title,
          color: g.color,
          fabric: g.fabric,
          cropR2Key: params.photo.r2Key,
          confirmedByUser: false,
          wearCount: 1,
          mergedIntoItemId: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
      }

      await this.db
        .prepare(
          `INSERT OR IGNORE INTO look_items (look_id, item_id, tenant_id, confidence, match_source)
           VALUES (?, ?, ?, ?, 'auto')`
        )
        .bind(lookId, item.itemId, params.tenantId, g.confidence)
        .run();

      savedItems.push(item);
    }

    const look = (await this.getLook(params.tenantId, lookId))!;
    return { look, photoId, items: savedItems };
  }

  async getWardrobeItem(tenantId: string, itemId: string): Promise<WardrobeItem | null> {
    const row = await this.db
      .prepare('SELECT * FROM wardrobe_items WHERE tenant_id = ? AND item_id = ? AND merged_into_item_id IS NULL')
      .bind(tenantId, itemId)
      .first<Record<string, unknown>>();
    if (!row) return null;
    return this.mapWardrobeRow(row);
  }

  async listWardrobe(tenantId: string): Promise<WardrobeItem[]> {
    const rows = await this.db
      .prepare('SELECT * FROM wardrobe_items WHERE tenant_id = ? AND merged_into_item_id IS NULL ORDER BY wear_count DESC, created_at DESC')
      .bind(tenantId)
      .all<Record<string, unknown>>();
    return rows.results.map((r) => this.mapWardrobeRow(r));
  }

  async confirmWardrobeItem(tenantId: string, itemId: string, nowIso = new Date().toISOString()): Promise<boolean> {
    const existing = await this.getWardrobeItem(tenantId, itemId);
    if (!existing) return false;
    await this.db
      .prepare('UPDATE wardrobe_items SET confirmed_by_user = 1, updated_at = ? WHERE tenant_id = ? AND item_id = ?')
      .bind(nowIso, tenantId, itemId)
      .run();
    await this.db
      .prepare("UPDATE look_items SET match_source = 'user_confirmed', confidence = 1.0 WHERE tenant_id = ? AND item_id = ?")
      .bind(tenantId, itemId)
      .run();
    return true;
  }

  async mergeWardrobeItems(tenantId: string, sourceItemId: string, targetItemId: string, nowIso = new Date().toISOString()): Promise<boolean> {
    if (sourceItemId === targetItemId) return false;
    const source = await this.getWardrobeItem(tenantId, sourceItemId);
    const target = await this.getWardrobeItem(tenantId, targetItemId);
    if (!source || !target) return false;

    const links = await this.db
      .prepare('SELECT look_id, confidence, match_source FROM look_items WHERE tenant_id = ? AND item_id = ?')
      .bind(tenantId, sourceItemId)
      .all<Record<string, unknown>>();

    for (const link of links.results) {
      await this.db
        .prepare('INSERT OR IGNORE INTO look_items (look_id, item_id, tenant_id, confidence, match_source) VALUES (?, ?, ?, ?, ?)')
        .bind(String(link.look_id), targetItemId, tenantId, Number(link.confidence), String(link.match_source))
        .run();
    }

    await this.db
      .prepare('DELETE FROM look_items WHERE tenant_id = ? AND item_id = ?')
      .bind(tenantId, sourceItemId)
      .run();

    await this.db
      .prepare('UPDATE wardrobe_items SET wear_count = wear_count + ?, confirmed_by_user = 1, updated_at = ? WHERE tenant_id = ? AND item_id = ?')
      .bind(source.wearCount, nowIso, tenantId, targetItemId)
      .run();

    await this.db
      .prepare('UPDATE wardrobe_items SET merged_into_item_id = ?, updated_at = ? WHERE tenant_id = ? AND item_id = ?')
      .bind(targetItemId, nowIso, tenantId, sourceItemId)
      .run();

    return true;
  }

  async deleteWardrobeItem(tenantId: string, itemId: string): Promise<boolean> {
    const existing = await this.getWardrobeItem(tenantId, itemId);
    if (!existing) return false;
    await this.db.prepare('DELETE FROM look_items WHERE tenant_id = ? AND item_id = ?').bind(tenantId, itemId).run();
    await this.db.prepare('DELETE FROM wardrobe_items WHERE tenant_id = ? AND item_id = ?').bind(tenantId, itemId).run();
    return true;
  }

  async getPhotoR2Key(tenantId: string, photoId: string): Promise<string | null> {
    const row = await this.db
      .prepare('SELECT r2_key FROM look_photos WHERE tenant_id = ? AND photo_id = ?')
      .bind(tenantId, photoId)
      .first<Record<string, unknown>>();
    return row ? String(row.r2_key) : null;
  }

  async exportTenantData(tenantId: string): Promise<{
    exportedAt: string;
    overlay: StyleOverlay | null;
    looks: LookRecord[];
    wardrobe: WardrobeItem[];
  }> {
    const [overlay, looks, wardrobe] = await Promise.all([
      this.getStyleOverlay(tenantId),
      this.listLooks(tenantId, 1000),
      this.listWardrobe(tenantId),
    ]);
    return {
      exportedAt: new Date().toISOString(),
      overlay,
      looks,
      wardrobe,
    };
  }

  async hardDeleteTenant(tenantId: string, nowIso = new Date().toISOString()): Promise<{ deletedR2Keys: string[] }> {
    const photos = await this.db
      .prepare('SELECT r2_key FROM look_photos WHERE tenant_id = ?')
      .bind(tenantId)
      .all<Record<string, unknown>>();
    const keys = Array.from(new Set(photos.results.map((r) => String(r.r2_key))));

    await this.db
      .prepare('UPDATE invites SET revoked_at = COALESCE(revoked_at, ?), issuer_tenant_id = NULL WHERE issuer_tenant_id = ?')
      .bind(nowIso, tenantId)
      .run();
    await this.db.prepare('DELETE FROM look_items WHERE tenant_id = ?').bind(tenantId).run();
    await this.db.prepare('DELETE FROM look_photos WHERE tenant_id = ?').bind(tenantId).run();
    await this.db.prepare('DELETE FROM looks WHERE tenant_id = ?').bind(tenantId).run();
    await this.db.prepare('DELETE FROM wardrobe_items WHERE tenant_id = ?').bind(tenantId).run();
    await this.db.prepare('DELETE FROM style_overlays WHERE tenant_id = ?').bind(tenantId).run();
    await this.db.prepare('DELETE FROM rate_limits WHERE tenant_id = ?').bind(tenantId).run();
    await this.db.prepare('DELETE FROM user_feedback WHERE tenant_id = ?').bind(tenantId).run();
    await this.db.prepare('DELETE FROM tenants WHERE tenant_id = ?').bind(tenantId).run();

    return { deletedR2Keys: keys };
  }

  /**
   * Issues a short-lived one-time link code (LNK-XXXX-XXXX, 15m TTL) stored as a SHA-256 hash
   * in existing `rate_limits` (zero DB migration) so a Telegram Bot user can link their
   * native iOS Sign in with Apple account to the same tenant & wardrobe.
   */
  async createAccountLinkCode(
    tenantId: string,
    nowIso = new Date().toISOString(),
    ttlMinutes = 15
  ): Promise<{ code: string; expiresAt: string }> {
    const code = generateAccountLinkCode();
    const codeHash = await sha256Hex(`link:${code}`);
    const expiresAt = new Date(Date.parse(nowIso) + Math.max(1, ttlMinutes) * 60_000).toISOString();

    await this.db
      .prepare("DELETE FROM rate_limits WHERE tenant_id = ? AND bucket_key LIKE 'link_code:%'")
      .bind(tenantId)
      .run();

    await this.db
      .prepare(
        `INSERT INTO rate_limits (tenant_id, bucket_key, count, expires_at)
         VALUES (?, ?, 1, ?)
         ON CONFLICT(tenant_id, bucket_key) DO UPDATE SET
           count = 1,
           expires_at = excluded.expires_at`
      )
      .bind(tenantId, `link_code:${codeHash}`, expiresAt)
      .run();

    return { code, expiresAt };
  }

  /**
   * Consumes a one-time link code, merges any existing looks/wardrobe/consent from `currentTenantId`
   * into the source tenant without losing data or copying R2 objects, and binds `aliasTenantHash`
   * permanently to the source tenant via `rate_limits` (`alias_hash:<hash>`, zero DB migration).
   */
  async redeemAccountLinkCode(params: {
    code: string;
    currentTenantId: string;
    aliasTenantHash: string;
    nowIso?: string;
  }): Promise<
    | { ok: true; tenant: Tenant; alreadyLinked: boolean; mergedLooks: number; mergedItems: number }
    | { ok: false; reason: 'invalid' | 'expired' | 'banned' | 'already_linked_elsewhere' }
  > {
    const nowIso = params.nowIso ?? new Date().toISOString();
    const aliasBan = await this.isUserBanned(params.aliasTenantHash);
    if (aliasBan.banned) {
      return { ok: false, reason: 'banned' };
    }

    const normalized = normalizeAccountLinkCode(params.code);
    if (!normalized) return { ok: false, reason: 'invalid' };

    const codeHash = await sha256Hex(`link:${normalized}`);
    const bucketKey = `link_code:${codeHash}`;
    const row = await this.db
      .prepare('SELECT tenant_id, expires_at FROM rate_limits WHERE bucket_key = ? LIMIT 1')
      .bind(bucketKey)
      .first<Record<string, unknown>>();
    if (!row) return { ok: false, reason: 'invalid' };

    const sourceTenantId = String(row.tenant_id);
    // Strict atomic one-time consumption (prevents concurrent replay TOCTOU)
    const del = await this.db
      .prepare('DELETE FROM rate_limits WHERE tenant_id = ? AND bucket_key = ?')
      .bind(sourceTenantId, bucketKey)
      .run();
    if (del.meta?.changes !== undefined && del.meta.changes === 0) {
      return { ok: false, reason: 'invalid' };
    }

    const expiresMs = Date.parse(String(row.expires_at ?? ''));
    if (!Number.isFinite(expiresMs) || expiresMs <= Date.parse(nowIso)) {
      return { ok: false, reason: 'expired' };
    }

    const sourceRow = await this.db
      .prepare(
        `SELECT tenant_id, tg_user_id_hash, plan, monthly_look_limit, monthly_capsule_limit,
                locale, locale_explicit, invited_by_tenant_id, invite_code_used, invite_quota,
                legal_version_accepted, legal_accepted_at,
                daily_request_limit, monthly_request_limit, daily_token_limit, monthly_token_limit,
                daily_spend_limit_usd, monthly_spend_limit_usd,
                created_at, deleted_at
         FROM tenants WHERE tenant_id = ? AND deleted_at IS NULL`
      )
      .bind(sourceTenantId)
      .first<Record<string, unknown>>();
    if (!sourceRow) return { ok: false, reason: 'invalid' };

    const sourceTenant = this.mapTenantRow(sourceRow);
    const sourceBan = await this.isUserBanned(sourceTenant.tgUserIdHash);
    if (sourceBan.banned) {
      return { ok: false, reason: 'banned' };
    }

    if (sourceTenant.tenantId === params.currentTenantId) {
      return { ok: true, tenant: sourceTenant, alreadyLinked: true, mergedLooks: 0, mergedItems: 0 };
    }

    const oldTenantId = params.currentTenantId;
    const oldRow = await this.db
      .prepare(
        `SELECT tg_user_id_hash, legal_version_accepted, legal_accepted_at, invite_code_used, invited_by_tenant_id
         FROM tenants WHERE tenant_id = ? AND deleted_at IS NULL`
      )
      .bind(oldTenantId)
      .first<Record<string, unknown>>();

    // Prevent a secondary aliased device from hijacking or orphaning its primary tenant into a third account
    if (oldRow && String(oldRow.tg_user_id_hash) !== params.aliasTenantHash) {
      return { ok: false, reason: 'already_linked_elsewhere' };
    }

    const [oldLooksCountRow, oldItemsRows, sourceCodesRows, priorAliases] = await Promise.all([
      this.db
        .prepare('SELECT COUNT(*) as cnt FROM looks WHERE tenant_id = ?')
        .bind(oldTenantId)
        .first<Record<string, unknown>>(),
      this.db
        .prepare('SELECT item_id, code FROM wardrobe_items WHERE tenant_id = ?')
        .bind(oldTenantId)
        .all<Record<string, unknown>>(),
      this.db
        .prepare('SELECT code FROM wardrobe_items WHERE tenant_id = ?')
        .bind(sourceTenantId)
        .all<Record<string, unknown>>(),
      this.db
        .prepare("SELECT bucket_key FROM rate_limits WHERE tenant_id = ? AND bucket_key LIKE 'alias_hash:%'")
        .bind(oldTenantId)
        .all<Record<string, unknown>>(),
    ]);

    const mergedLooks = Number(oldLooksCountRow?.cnt ?? 0);
    const mergedItems = oldItemsRows.results.length;

    const stmts: SqlStatement[] = [];

    // Preserve legal consent & invite redemption if the secondary tenant already completed them
    if (oldRow?.legal_version_accepted && !sourceTenant.legalVersionAccepted) {
      stmts.push(
        this.db
          .prepare('UPDATE tenants SET legal_version_accepted = ?, legal_accepted_at = ? WHERE tenant_id = ?')
          .bind(
            String(oldRow.legal_version_accepted),
            oldRow.legal_accepted_at ? String(oldRow.legal_accepted_at) : nowIso,
            sourceTenantId
          )
      );
    }
    if (oldRow?.invite_code_used && !sourceTenant.inviteCodeUsed) {
      const parentId =
        oldRow.invited_by_tenant_id && String(oldRow.invited_by_tenant_id) !== sourceTenantId
          ? String(oldRow.invited_by_tenant_id)
          : null;
      stmts.push(
        this.db
          .prepare('UPDATE tenants SET invite_code_used = ?, invited_by_tenant_id = ? WHERE tenant_id = ?')
          .bind(String(oldRow.invite_code_used), parentId, sourceTenantId)
      );
    }

    // Re-point any tenants referred by oldTenantId before removing oldTenantId
    stmts.push(
      this.db
        .prepare('UPDATE tenants SET invited_by_tenant_id = ? WHERE invited_by_tenant_id = ? AND tenant_id != ?')
        .bind(sourceTenantId, oldTenantId, sourceTenantId)
    );

    // Move looks, photos, feedback, and issued invites without touching R2 blobs
    stmts.push(
      this.db.prepare('UPDATE looks SET tenant_id = ? WHERE tenant_id = ?').bind(sourceTenantId, oldTenantId),
      this.db.prepare('UPDATE look_photos SET tenant_id = ? WHERE tenant_id = ?').bind(sourceTenantId, oldTenantId),
      this.db.prepare('UPDATE user_feedback SET tenant_id = ? WHERE tenant_id = ?').bind(sourceTenantId, oldTenantId),
      this.db.prepare('UPDATE invites SET issuer_tenant_id = ? WHERE issuer_tenant_id = ?').bind(sourceTenantId, oldTenantId)
    );

    // Move wardrobe items resolving any UNIQUE(tenant_id, code) collisions deterministically
    const existingCodes = new Set(sourceCodesRows.results.map((r) => String(r.code)));
    for (const item of oldItemsRows.results) {
      const itemId = String(item.item_id);
      const baseCode = String(item.code);
      let finalCode = baseCode;
      let suffix = 1;
      while (existingCodes.has(finalCode)) {
        finalCode = `${baseCode}-L${suffix}`;
        suffix++;
      }
      existingCodes.add(finalCode);
      stmts.push(
        this.db
          .prepare('UPDATE wardrobe_items SET tenant_id = ?, code = ? WHERE item_id = ?')
          .bind(sourceTenantId, finalCode, itemId)
      );
    }
    stmts.push(
      this.db.prepare('UPDATE look_items SET tenant_id = ? WHERE tenant_id = ?').bind(sourceTenantId, oldTenantId)
    );

    // Race-safe style_overlays transfer (preserves sourceTenant's overlay if one already exists)
    stmts.push(
      this.db
        .prepare(
          `INSERT OR IGNORE INTO style_overlays (tenant_id, version, raw_user_instruction, compiled_rules_json, tone_level, updated_at)
           SELECT ?, version, raw_user_instruction, compiled_rules_json, tone_level, updated_at
           FROM style_overlays WHERE tenant_id = ?`
        )
        .bind(sourceTenantId, oldTenantId),
      this.db.prepare('DELETE FROM style_overlays WHERE tenant_id = ?').bind(oldTenantId)
    );

    // Re-point any prior alias_hash pointers cleanly without leaving duplicate bucket_key rows
    for (const alias of priorAliases.results) {
      const key = String(alias.bucket_key);
      stmts.push(
        this.db.prepare('DELETE FROM rate_limits WHERE bucket_key = ?').bind(key),
        this.db
          .prepare(
            `INSERT INTO rate_limits (tenant_id, bucket_key, count, expires_at)
             VALUES (?, ?, 1, '9999-12-31T23:59:59.000Z')`
          )
          .bind(sourceTenantId, key)
      );
    }

    const aliasBucketKey = `alias_hash:${params.aliasTenantHash}`;
    stmts.push(
      this.db.prepare('DELETE FROM rate_limits WHERE tenant_id = ?').bind(oldTenantId),
      this.db.prepare('DELETE FROM tenants WHERE tenant_id = ?').bind(oldTenantId),
      this.db.prepare('DELETE FROM rate_limits WHERE bucket_key = ?').bind(aliasBucketKey),
      this.db
        .prepare(
          `INSERT INTO rate_limits (tenant_id, bucket_key, count, expires_at)
           VALUES (?, ?, 1, '9999-12-31T23:59:59.000Z')`
        )
        .bind(sourceTenantId, aliasBucketKey)
    );

    if (this.db.batch) {
      await this.db.batch(stmts);
    } else {
      for (const s of stmts) {
        await s.run();
      }
    }

    const refreshed = await this.db
      .prepare(
        `SELECT tenant_id, tg_user_id_hash, plan, monthly_look_limit, monthly_capsule_limit,
                locale, locale_explicit, invited_by_tenant_id, invite_code_used, invite_quota,
                legal_version_accepted, legal_accepted_at,
                daily_request_limit, monthly_request_limit, daily_token_limit, monthly_token_limit,
                daily_spend_limit_usd, monthly_spend_limit_usd,
                created_at, deleted_at
         FROM tenants WHERE tenant_id = ? AND deleted_at IS NULL`
      )
      .bind(sourceTenantId)
      .first<Record<string, unknown>>();

    return {
      ok: true,
      tenant: refreshed ? this.mapTenantRow(refreshed) : sourceTenant,
      alreadyLinked: false,
      mergedLooks,
      mergedItems,
    };
  }

  async recordUsage(entry: UsageLedgerEntry): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO llm_usage_ledger (event_id, tenant_hash, session_id, operation, tier, provider, model, prompt_tokens, cached_tokens, completion_tokens, real_cash_cost_usd, latency_ms, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        entry.eventId,
        entry.tenantHash,
        entry.sessionId,
        entry.operation,
        entry.tier,
        entry.provider,
        entry.model,
        entry.promptTokens,
        entry.cachedTokens,
        entry.completionTokens,
        entry.realCashCostUsd,
        entry.latencyMs,
        entry.createdAt
      )
      .run();
  }

  async getMtdRealApiSpendUsd(monthPrefix: string): Promise<number> {
    const row = await this.db
      .prepare('SELECT COALESCE(SUM(real_cash_cost_usd), 0) as total FROM llm_usage_ledger WHERE created_at LIKE ?')
      .bind(`${monthPrefix}%`)
      .first<Record<string, unknown>>();
    return Number(row?.total ?? 0);
  }

  async getAvgSessionCostUsd(sinceIso: string): Promise<number> {
    const row = await this.db
      .prepare(
        `SELECT COALESCE(AVG(session_cost), 0) as avg_cost FROM (
           SELECT session_id, SUM(real_cash_cost_usd) as session_cost
           FROM llm_usage_ledger
           WHERE created_at >= ?
           GROUP BY session_id
         )`
      )
      .bind(sinceIso)
      .first<Record<string, unknown>>();
    return Number(row?.avg_cost ?? 0);
  }

  async recordUserFeedback(params: {
    tenantId: string;
    tenantHash: string;
    message: string;
    category?: 'general' | 'bug' | 'idea' | 'fact_error';
    nowIso?: string;
  }): Promise<{ feedbackId: string }> {
    const feedbackId = `fb_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
    const sanitized = params.message
      .replace(/sk-[A-Za-z0-9_-]+/g, '[REDACTED]')
      .replace(/AIza[A-Za-z0-9_-]+/g, '[REDACTED]')
      .replace(/ghp_[A-Za-z0-9]+/g, '[REDACTED]')
      .trim()
      .slice(0, 1000);
    await this.db
      .prepare(
        `INSERT INTO user_feedback (feedback_id, tenant_id, tenant_hash, category, message, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .bind(
        feedbackId,
        params.tenantId,
        params.tenantHash,
        params.category ?? 'general',
        sanitized,
        params.nowIso ?? new Date().toISOString()
      )
      .run();
    return { feedbackId };
  }

  async listRecentFeedback(limit = 20): Promise<
    Array<{
      feedbackId: string;
      tenantHashPrefix: string;
      category: string;
      message: string;
      createdAt: string;
    }>
  > {
    const rows = await this.db
      .prepare(
        'SELECT feedback_id, tenant_hash, category, message, created_at FROM user_feedback ORDER BY created_at DESC LIMIT ?'
      )
      .bind(limit)
      .all<Record<string, unknown>>();
    return rows.results.map((r) => ({
      feedbackId: String(r.feedback_id),
      tenantHashPrefix: String(r.tenant_hash).slice(0, 8),
      category: String(r.category ?? 'general'),
      message: String(r.message ?? ''),
      createdAt: String(r.created_at),
    }));
  }

  async recordProductEvent(params: {
    tenantHash: string;
    eventName: string;
    promptVersion?: string;
    featureFlags?: Record<string, unknown>;
    nowIso?: string;
  }): Promise<void> {
    const eventId = `evt_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
    await this.db
      .prepare(
        `INSERT INTO product_events (event_id, tenant_hash, event_name, prompt_version, feature_flags_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .bind(
        eventId,
        params.tenantHash,
        params.eventName,
        params.promptVersion ?? '',
        JSON.stringify(params.featureFlags ?? {}),
        params.nowIso ?? new Date().toISOString()
      )
      .run();
  }

  /**
   * Computes live anonymized cohort & quality metrics directly from product_events
   * for /api/admin/pulse and Guardrails v1.0 evaluation (zero PII, zero raw photos).
   */
  async getGuardrailsCohortMetrics(nowIso: string = new Date().toISOString()): Promise<{
    startedUsers: number;
    usersWithFirstFeedback: number;
    d7EligibleUsers: number;
    d7RetainedUsers: number;
    d3SampleSize: number;
    d3CurrentRetentionPct: number;
    probeUsefulCount: number;
    hallucinationFlagCount: number;
    totalLooksCompleted: number;
    probeUsefulRatePct: number;
    hallucinationRatePct: number;
    overlayAdoptionPct: number;
    firstItemConfirmPct: number;
    feedbackSubmittedCount: number;
    afterCheckStartedCount: number;
    afterCheckCompletedCount: number;
    afterCheckImprovedCount: number;
    afterCheckFollowThroughPct: number;
    afterCheckImprovedRatePct: number;
  }> {
    const rowsRes = await this.db
      .prepare('SELECT tenant_hash, event_name, created_at FROM product_events ORDER BY created_at ASC')
      .all<Record<string, unknown>>();
    const events = rowsRes.results.map((r) => ({
      tenantHash: String(r.tenant_hash),
      eventName: String(r.event_name),
      ts: Date.parse(String(r.created_at)),
    }));

    const nowMs = Date.parse(nowIso);
    const dayMs = 24 * 60 * 60 * 1000;
    const firstStartByUser = new Map<string, number>();
    const feedbackUsers = new Set<string>();
    const overlayUsers = new Set<string>();
    const confirmUsers = new Set<string>();
    const returningEvents = new Set([
      'first_feedback_or_look_completed',
      'outfit_requested',
      'capsule_requested',
      'weekly_digest_viewed',
      'item_confirmed',
      'item_merged',
      'style_overlay_updated',
      'feedback_submitted',
      'after_check_completed',
      'after_check_improved',
    ]);

    let probeUsefulCount = 0;
    let hallucinationFlagCount = 0;
    let totalLooksCompleted = 0;
    let feedbackSubmittedCount = 0;
    let afterCheckStartedCount = 0;
    let afterCheckCompletedCount = 0;
    let afterCheckImprovedCount = 0;

    for (const ev of events) {
      if (ev.eventName === 'onboarding_started') {
        const prev = firstStartByUser.get(ev.tenantHash);
        if (prev === undefined || ev.ts < prev) firstStartByUser.set(ev.tenantHash, ev.ts);
      } else if (ev.eventName === 'first_feedback_or_look_completed') {
        feedbackUsers.add(ev.tenantHash);
        totalLooksCompleted += 1;
      } else if (ev.eventName === 'style_overlay_updated') {
        overlayUsers.add(ev.tenantHash);
      } else if (ev.eventName === 'item_confirmed') {
        confirmUsers.add(ev.tenantHash);
      } else if (ev.eventName === 'probe_useful') {
        probeUsefulCount += 1;
      } else if (ev.eventName === 'hallucination_flag') {
        hallucinationFlagCount += 1;
      } else if (ev.eventName === 'feedback_submitted') {
        feedbackSubmittedCount += 1;
      } else if (ev.eventName === 'after_check_started') {
        afterCheckStartedCount += 1;
      } else if (ev.eventName === 'after_check_completed') {
        afterCheckCompletedCount += 1;
      } else if (ev.eventName === 'after_check_improved') {
        afterCheckImprovedCount += 1;
      }
    }

    const startedUsers = firstStartByUser.size;
    let usersWithFirstFeedback = 0;
    let d7EligibleUsers = 0;
    let d7RetainedUsers = 0;
    let d3SampleSize = 0;
    let d3RetainedUsers = 0;

    for (const [user, startTs] of firstStartByUser.entries()) {
      if (feedbackUsers.has(user)) usersWithFirstFeedback += 1;
      const ageDays = (nowMs - startTs) / dayMs;
      if (ageDays >= 3) {
        d3SampleSize += 1;
        const retainedD3 = events.some(
          (e) => e.tenantHash === user && returningEvents.has(e.eventName) && e.ts - startTs >= 2.5 * dayMs
        );
        if (retainedD3) d3RetainedUsers += 1;
      }
      if (ageDays >= 7) {
        d7EligibleUsers += 1;
        const retainedD7 = events.some(
          (e) => e.tenantHash === user && returningEvents.has(e.eventName) && e.ts - startTs >= 6 * dayMs
        );
        if (retainedD7) d7RetainedUsers += 1;
      }
    }

    const pct = (n: number, d: number) => (d > 0 ? Number(((n / d) * 100).toFixed(1)) : 0);
    return {
      startedUsers,
      usersWithFirstFeedback,
      d7EligibleUsers,
      d7RetainedUsers,
      d3SampleSize,
      d3CurrentRetentionPct: pct(d3RetainedUsers, d3SampleSize),
      probeUsefulCount,
      hallucinationFlagCount,
      totalLooksCompleted,
      probeUsefulRatePct: pct(probeUsefulCount, totalLooksCompleted),
      hallucinationRatePct: pct(hallucinationFlagCount, totalLooksCompleted),
      overlayAdoptionPct: pct(overlayUsers.size, startedUsers),
      firstItemConfirmPct: pct(confirmUsers.size, usersWithFirstFeedback),
      feedbackSubmittedCount,
      afterCheckStartedCount,
      afterCheckCompletedCount,
      afterCheckImprovedCount,
      afterCheckFollowThroughPct: pct(afterCheckCompletedCount, afterCheckStartedCount),
      afterCheckImprovedRatePct: pct(afterCheckImprovedCount, afterCheckCompletedCount),
    };
  }

  private mapTenantRow(row: Record<string, unknown>): Tenant {
    return {
      tenantId: String(row.tenant_id),
      tgUserIdHash: String(row.tg_user_id_hash),
      plan: String(row.plan) as Tenant['plan'],
      monthlyLookLimit: Number(row.monthly_look_limit),
      monthlyCapsuleLimit: Number(row.monthly_capsule_limit),
      locale: normalizeLocale(row.locale ? String(row.locale) : 'ru', 'ru'),
      localeExplicit: Boolean(row.locale_explicit),
      invitedByTenantId: row.invited_by_tenant_id ? String(row.invited_by_tenant_id) : null,
      inviteCodeUsed: row.invite_code_used ? String(row.invite_code_used) : null,
      inviteQuota: Number(row.invite_quota ?? 3),
      legalVersionAccepted: row.legal_version_accepted ? String(row.legal_version_accepted) : null,
      legalAcceptedAt: row.legal_accepted_at ? String(row.legal_accepted_at) : null,
      quotaOverrides: {
        dailyRequestLimit: row.daily_request_limit == null ? null : Number(row.daily_request_limit),
        monthlyRequestLimit: row.monthly_request_limit == null ? null : Number(row.monthly_request_limit),
        dailyTokenLimit: row.daily_token_limit == null ? null : Number(row.daily_token_limit),
        monthlyTokenLimit: row.monthly_token_limit == null ? null : Number(row.monthly_token_limit),
        dailySpendLimitUsd: row.daily_spend_limit_usd == null ? null : Number(row.daily_spend_limit_usd),
        monthlySpendLimitUsd: row.monthly_spend_limit_usd == null ? null : Number(row.monthly_spend_limit_usd),
      },
      createdAt: String(row.created_at),
      deletedAt: row.deleted_at ? String(row.deleted_at) : null,
    };
  }

  private mapInviteRow(row: Record<string, unknown>): InviteRecord {
    return {
      code: String(row.code),
      issuerTenantId: row.issuer_tenant_id ? String(row.issuer_tenant_id) : null,
      issuerTenantHash: String(row.issuer_tenant_hash),
      maxUses: Number(row.max_uses ?? 1),
      usedCount: Number(row.used_count ?? 0),
      revokedAt: row.revoked_at ? String(row.revoked_at) : null,
      expiresAt: row.expires_at ? String(row.expires_at) : null,
      note: String(row.note ?? ''),
      createdAt: String(row.created_at),
    };
  }

  private mapWardrobeRow(row: Record<string, unknown>): WardrobeItem {
    return {
      itemId: String(row.item_id),
      tenantId: String(row.tenant_id),
      code: String(row.code),
      category: String(row.category) as GarmentCategory,
      title: String(row.title),
      color: String(row.color ?? ''),
      fabric: String(row.fabric ?? ''),
      cropR2Key: row.crop_r2_key ? String(row.crop_r2_key) : null,
      confirmedByUser: Boolean(row.confirmed_by_user),
      wearCount: Number(row.wear_count ?? 1),
      mergedIntoItemId: row.merged_into_item_id ? String(row.merged_into_item_id) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }
}
