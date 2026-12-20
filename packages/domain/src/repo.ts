import type {
  CritiqueVerdict,
  DetectedGarment,
  GarmentCategory,
  LookRecord,
  SqlDatabase,
  StyleOverlay,
  StyleOverlayRules,
  Tenant,
  UsageLedgerEntry,
  WardrobeItem,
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

  async getOrCreateTenantByHash(tgUserIdHash: string, nowIso = new Date().toISOString()): Promise<{ tenant: Tenant; isNew: boolean }> {
    const existing = await this.db
      .prepare('SELECT tenant_id, tg_user_id_hash, plan, monthly_look_limit, monthly_capsule_limit, created_at, deleted_at FROM tenants WHERE tg_user_id_hash = ? AND deleted_at IS NULL')
      .bind(tgUserIdHash)
      .first<Record<string, unknown>>();

    if (existing) {
      return {
        isNew: false,
        tenant: {
          tenantId: String(existing.tenant_id),
          tgUserIdHash: String(existing.tg_user_id_hash),
          plan: String(existing.plan) as Tenant['plan'],
          monthlyLookLimit: Number(existing.monthly_look_limit),
          monthlyCapsuleLimit: Number(existing.monthly_capsule_limit),
          createdAt: String(existing.created_at),
          deletedAt: existing.deleted_at ? String(existing.deleted_at) : null,
        },
      };
    }

    const tenantId = `tnt_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    await this.db
      .prepare(
        'INSERT INTO tenants (tenant_id, tg_user_id_hash, plan, monthly_look_limit, monthly_capsule_limit, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .bind(tenantId, tgUserIdHash, 'tester', 40, 3, nowIso)
      .run();

    return {
      isNew: true,
      tenant: {
        tenantId,
        tgUserIdHash,
        plan: 'tester',
        monthlyLookLimit: 40,
        monthlyCapsuleLimit: 3,
        createdAt: nowIso,
        deletedAt: null,
      },
    };
  }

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

  async hardDeleteTenant(tenantId: string): Promise<{ deletedR2Keys: string[] }> {
    const photos = await this.db
      .prepare('SELECT r2_key FROM look_photos WHERE tenant_id = ?')
      .bind(tenantId)
      .all<Record<string, unknown>>();
    const keys = Array.from(new Set(photos.results.map((r) => String(r.r2_key))));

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
    ]);

    let probeUsefulCount = 0;
    let hallucinationFlagCount = 0;
    let totalLooksCompleted = 0;
    let feedbackSubmittedCount = 0;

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
