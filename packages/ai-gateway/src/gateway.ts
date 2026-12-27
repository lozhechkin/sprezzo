import type {
  CritiqueVerdict,
  DetectedGarment,
  GarmentCategory,
  Locale,
  LookRecord,
  StyleOverlayRules,
  TenantScopedRepo,
  WardrobeItem,
} from '@sprezzo/domain';
import {
  buildCritiqueUserContext,
  buildFollowUpUserContext,
  composeCritiqueSystemPrompt,
  composeFollowUpSystemPrompt,
  heuristicParseOverlayInstruction,
  LAYER_1_GARMENT_EXTRACTION,
  mergeOverlayRules,
  OVERLAY_COMPILER_PROMPT,
  PROMPT_VERSION,
  validateCritiqueVerdict,
} from '@sprezzo/prompts';
import { DEFAULT_BUDGET_POLICY, evaluateCircuitBreaker, type BudgetPolicy, type CircuitDecision } from './circuit-breaker.js';
import { computeRealCashCostUsd } from './pricing.js';
import type { ModelProvider } from './providers/interface.js';

export interface GatewayModels {
  tier1Model: string;
  tier2Model: string;
}

export const DEFAULT_GATEWAY_MODELS: GatewayModels = {
  tier1Model: 'gpt-4o-mini',
  tier2Model: 'gpt-4.1',
};

export interface UserHardQuotaPolicy {
  dailyRequestLimit: number;
  monthlyRequestLimit: number;
  dailyTokenLimit: number;
  monthlyTokenLimit: number;
  dailySpendCapUsd: number;
  monthlySpendCapUsd: number;
}

export const DEFAULT_USER_HARD_QUOTA_POLICY: UserHardQuotaPolicy = {
  dailyRequestLimit: 20,
  monthlyRequestLimit: 200,
  dailyTokenLimit: 120_000,
  monthlyTokenLimit: 1_500_000,
  dailySpendCapUsd: 0.5,
  monthlySpendCapUsd: 2.0,
};

export type QuotaMetric =
  | 'daily_requests'
  | 'monthly_requests'
  | 'daily_tokens'
  | 'monthly_tokens'
  | 'daily_spend_usd'
  | 'monthly_spend_usd';

export class UserQuotaExceededError extends Error {
  constructor(
    public readonly metric: QuotaMetric,
    public readonly current: number,
    public readonly limit: number
  ) {
    super(`Per-user hard anti-abuse limit reached (${metric}: ${current} >= ${limit})`);
  }
}

export class BudgetKillSwitchError extends Error {
  constructor(public readonly circuit: CircuitDecision) {
    super(`Product AI Gateway hard kill-switch active (stage=${circuit.stage}, ratio=${circuit.spendRatioPct}%)`);
  }
}

export interface SelfieAnalysisResult {
  verdict: CritiqueVerdict;
  detectedGarments: DetectedGarment[];
  promptVersion: string;
  sessionRealCostUsd: number;
  unitCostExceeded: boolean;
  circuit: CircuitDecision;
}

const VALID_CATEGORIES = new Set<GarmentCategory>([
  'outerwear',
  'jacket',
  'knit',
  'top',
  'bottom',
  'dress',
  'shoes',
  'accessory',
]);

export class ProductAIGateway {
  constructor(
    private readonly provider: ModelProvider,
    private readonly repo: TenantScopedRepo,
    private readonly models: GatewayModels = DEFAULT_GATEWAY_MODELS,
    private readonly budgetPolicy: BudgetPolicy = DEFAULT_BUDGET_POLICY,
    private readonly userQuotaPolicy: UserHardQuotaPolicy = DEFAULT_USER_HARD_QUOTA_POLICY
  ) {}

  async getCircuitState(nowIso = new Date().toISOString()): Promise<CircuitDecision> {
    const monthPrefix = nowIso.slice(0, 7);
    const mtdSpend = await this.repo.getMtdRealApiSpendUsd(monthPrefix);
    return evaluateCircuitBreaker(mtdSpend, this.budgetPolicy);
  }

  /**
   * Hard per-user anti-abuse gate. Fails closed BEFORE any paid LLM API call
   * if daily/monthly request, token, or USD caps are reached.
   */
  async assertUserWithinHardLimits(tenantHash: string, nowIso = new Date().toISOString()): Promise<void> {
    const [usage, overrides] = await Promise.all([
      this.repo.getUserUsageWindow(tenantHash, nowIso),
      this.repo.getTenantQuotaOverridesByHash(tenantHash),
    ]);

    const effective: UserHardQuotaPolicy = {
      dailyRequestLimit: overrides.dailyRequestLimit ?? this.userQuotaPolicy.dailyRequestLimit,
      monthlyRequestLimit: overrides.monthlyRequestLimit ?? this.userQuotaPolicy.monthlyRequestLimit,
      dailyTokenLimit: overrides.dailyTokenLimit ?? this.userQuotaPolicy.dailyTokenLimit,
      monthlyTokenLimit: overrides.monthlyTokenLimit ?? this.userQuotaPolicy.monthlyTokenLimit,
      dailySpendCapUsd: overrides.dailySpendLimitUsd ?? this.userQuotaPolicy.dailySpendCapUsd,
      monthlySpendCapUsd: overrides.monthlySpendLimitUsd ?? this.userQuotaPolicy.monthlySpendCapUsd,
    };

    if (usage.requestsToday >= effective.dailyRequestLimit) {
      throw new UserQuotaExceededError('daily_requests', usage.requestsToday, effective.dailyRequestLimit);
    }
    if (usage.requestsMonth >= effective.monthlyRequestLimit) {
      throw new UserQuotaExceededError('monthly_requests', usage.requestsMonth, effective.monthlyRequestLimit);
    }
    if (usage.tokensToday >= effective.dailyTokenLimit) {
      throw new UserQuotaExceededError('daily_tokens', usage.tokensToday, effective.dailyTokenLimit);
    }
    if (usage.tokensMonth >= effective.monthlyTokenLimit) {
      throw new UserQuotaExceededError('monthly_tokens', usage.tokensMonth, effective.monthlyTokenLimit);
    }
    if (usage.spendTodayUsd >= effective.dailySpendCapUsd) {
      throw new UserQuotaExceededError('daily_spend_usd', usage.spendTodayUsd, effective.dailySpendCapUsd);
    }
    if (usage.spendMonthUsd >= effective.monthlySpendCapUsd) {
      throw new UserQuotaExceededError('monthly_spend_usd', usage.spendMonthUsd, effective.monthlySpendCapUsd);
    }
  }

  async analyzeMorningSelfie(params: {
    tenantHash: string;
    sessionId: string;
    imageBase64Jpeg: string;
    occasion: string;
    wardrobe: WardrobeItem[];
    recentLooks: LookRecord[];
    overlay: StyleOverlayRules | null;
    locale?: Locale;
    beforeLook?: LookRecord | null;
    nowIso?: string;
  }): Promise<SelfieAnalysisResult> {
    const nowIso = params.nowIso ?? new Date().toISOString();
    const circuit = await this.getCircuitState(nowIso);
    if (!circuit.allowApiCall) {
      throw new BudgetKillSwitchError(circuit);
    }

    // Hard anti-abuse per-user quota check (fail-closed BEFORE Step 1 LLM call)
    await this.assertUserWithinHardLimits(params.tenantHash, nowIso);

    let sessionRealCostUsd = 0;

    // Step 1 — Tier 1: Fast Vision garment detection & closet candidate matching
    const wardrobeCompact = params.wardrobe
      .slice(0, 60)
      .map((w) => `${w.itemId}|${w.code}|${w.category}|${w.title}|${w.color}`)
      .join('\n');

    const extractRes = await this.provider.invoke({
      tier: 'tier1',
      model: this.models.tier1Model,
      systemPrompt: LAYER_1_GARMENT_EXTRACTION,
      userText: wardrobeCompact ? `Existing wardrobe:\n${wardrobeCompact}` : 'Existing wardrobe: empty',
      imageBase64Jpeg: params.imageBase64Jpeg,
      maxOutputTokens: 500,
    });
    const extractCost = computeRealCashCostUsd({
      model: extractRes.model,
      promptTokens: extractRes.promptTokens,
      cachedTokens: extractRes.cachedTokens,
      completionTokens: extractRes.completionTokens,
    });
    sessionRealCostUsd += extractCost;

    await this.repo.recordUsage({
      eventId: `use_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`,
      tenantHash: params.tenantHash,
      sessionId: params.sessionId,
      operation: 'garment_extract',
      tier: 'tier1',
      provider: extractRes.provider,
      model: extractRes.model,
      promptTokens: extractRes.promptTokens,
      cachedTokens: extractRes.cachedTokens,
      completionTokens: extractRes.completionTokens,
      realCashCostUsd: extractCost,
      latencyMs: extractRes.latencyMs,
      createdAt: nowIso,
    });

    const detectedGarments = parseGarments(extractRes.text);

    // Re-check per-user hard caps BEFORE Step 2 LLM call
    await this.assertUserWithinHardLimits(params.tenantHash, nowIso);

    // Step 2 — Tier 2 (or downgraded Tier 1 when Circuit Breaker >= 90%): Critique 2.0 + User Style Overlay
    const useTier1ForCritique = circuit.stage === 'throttle_90';
    const critiqueTier = useTier1ForCritique ? 'tier1' : 'tier2';
    const critiqueModel = useTier1ForCritique ? this.models.tier1Model : this.models.tier2Model;

    const excludeWornItemIds = detectedGarments
      .map((g) => g.matchedItemId)
      .filter((id): id is string => Boolean(id));

    const critiqueRes = await this.provider.invoke({
      tier: critiqueTier,
      model: critiqueModel,
      systemPrompt: composeCritiqueSystemPrompt(params.overlay),
      userText: buildCritiqueUserContext({
        occasion: params.occasion,
        wardrobe: params.wardrobe,
        recentLooks: params.recentLooks,
        locale: params.locale,
        beforeLook: params.beforeLook,
        excludeWornItemIds,
      }),
      imageBase64Jpeg: params.imageBase64Jpeg,
      maxOutputTokens: 700,
    });

    const critiqueCost = computeRealCashCostUsd({
      model: critiqueRes.model,
      promptTokens: critiqueRes.promptTokens,
      cachedTokens: critiqueRes.cachedTokens,
      completionTokens: critiqueRes.completionTokens,
    });
    sessionRealCostUsd = Number((sessionRealCostUsd + critiqueCost).toFixed(6));

    await this.repo.recordUsage({
      eventId: `use_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`,
      tenantHash: params.tenantHash,
      sessionId: params.sessionId,
      operation: 'critique_2_0',
      tier: critiqueTier,
      provider: critiqueRes.provider,
      model: critiqueRes.model,
      promptTokens: critiqueRes.promptTokens,
      cachedTokens: critiqueRes.cachedTokens,
      completionTokens: critiqueRes.completionTokens,
      realCashCostUsd: critiqueCost,
      latencyMs: critiqueRes.latencyMs,
      createdAt: nowIso,
    });

    const verdict = validateCritiqueVerdict(safeJsonParse(critiqueRes.text));
    if (params.beforeLook) {
      const rest = verdict.anchorLookIds.filter((id) => id !== params.beforeLook!.lookId);
      verdict.anchorLookIds = [params.beforeLook.lookId, ...rest];
    }
    const unitCostExceeded = sessionRealCostUsd > this.budgetPolicy.maxSessionRealCostUsd;

    return {
      verdict,
      detectedGarments,
      promptVersion: PROMPT_VERSION,
      sessionRealCostUsd,
      unitCostExceeded,
      circuit,
    };
  }

  async compileUserStyleOverlay(params: {
    tenantHash: string;
    sessionId: string;
    currentRules: StyleOverlayRules | null;
    instruction: string;
    nowIso?: string;
  }): Promise<{ rules: StyleOverlayRules; realCostUsd: number }> {
    const nowIso = params.nowIso ?? new Date().toISOString();
    const circuit = await this.getCircuitState(nowIso);
    if (!circuit.allowApiCall) {
      // Graceful zero-cost deterministic fallback when global kill-switch is active
      return {
        rules: heuristicParseOverlayInstruction(params.currentRules, params.instruction),
        realCostUsd: 0,
      };
    }

    // Hard anti-abuse per-user quota check (fail-closed BEFORE calling LLM API)
    await this.assertUserWithinHardLimits(params.tenantHash, nowIso);

    try {
      const res = await this.provider.invoke({
        tier: 'tier1',
        model: this.models.tier1Model,
        systemPrompt: OVERLAY_COMPILER_PROMPT,
        userText: `Current rules: ${JSON.stringify(params.currentRules ?? {})}\nUser instruction: ${params.instruction}`,
        maxOutputTokens: 300,
      });
      const cost = computeRealCashCostUsd({
        model: res.model,
        promptTokens: res.promptTokens,
        cachedTokens: res.cachedTokens,
        completionTokens: res.completionTokens,
      });
      await this.repo.recordUsage({
        eventId: `use_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`,
        tenantHash: params.tenantHash,
        sessionId: params.sessionId,
        operation: 'overlay_compile',
        tier: 'tier1',
        provider: res.provider,
        model: res.model,
        promptTokens: res.promptTokens,
        cachedTokens: res.cachedTokens,
        completionTokens: res.completionTokens,
        realCashCostUsd: cost,
        latencyMs: res.latencyMs,
        createdAt: nowIso,
      });
      const parsed = safeJsonParse(res.text) as Partial<StyleOverlayRules>;
      return {
        rules: mergeOverlayRules(params.currentRules, parsed),
        realCostUsd: cost,
      };
    } catch (err) {
      if (err instanceof UserQuotaExceededError || err instanceof BudgetKillSwitchError) {
        throw err;
      }
      return {
        rules: heuristicParseOverlayInstruction(params.currentRules, params.instruction),
        realCostUsd: 0,
      };
    }
  }

  /**
   * Answers a concise follow-up question about the user's latest outfit using Tier 1 LLM.
   * Respects budget kill-switch and per-user hard quotas; returns null on transient errors
   * so the bot can gracefully fall back to a guided message.
   */
  async answerOutfitQuestion(params: {
    tenantHash: string;
    sessionId: string;
    question: string;
    lastLook: LookRecord | null;
    wardrobe: WardrobeItem[];
    overlay: StyleOverlayRules | null;
    locale?: Locale;
    nowIso?: string;
  }): Promise<{ answer: string; realCostUsd: number } | null> {
    const nowIso = params.nowIso ?? new Date().toISOString();
    const circuit = await this.getCircuitState(nowIso);
    if (!circuit.allowApiCall) {
      return null;
    }

    await this.assertUserWithinHardLimits(params.tenantHash, nowIso);

    try {
      const res = await this.provider.invoke({
        tier: 'tier1',
        model: this.models.tier1Model,
        systemPrompt: composeFollowUpSystemPrompt(params.overlay),
        userText: buildFollowUpUserContext({
          question: params.question,
          lastLook: params.lastLook,
          wardrobe: params.wardrobe,
          locale: params.locale,
        }),
        maxOutputTokens: 280,
      });
      const cost = computeRealCashCostUsd({
        model: res.model,
        promptTokens: res.promptTokens,
        cachedTokens: res.cachedTokens,
        completionTokens: res.completionTokens,
      });
      await this.repo.recordUsage({
        eventId: `use_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`,
        tenantHash: params.tenantHash,
        sessionId: params.sessionId,
        operation: 'followup_qa',
        tier: 'tier1',
        provider: res.provider,
        model: res.model,
        promptTokens: res.promptTokens,
        cachedTokens: res.cachedTokens,
        completionTokens: res.completionTokens,
        realCashCostUsd: cost,
        latencyMs: res.latencyMs,
        createdAt: nowIso,
      });
      const cleaned = res.text
        .replace(/```[a-z]*|```/gi, '')
        .replace(/\s*\([A-Z]{3,5}-\d{3,4}\)/g, '')
        .trim();
      if (!cleaned) return null;
      return { answer: cleaned.slice(0, 1200), realCostUsd: cost };
    } catch (err) {
      if (err instanceof UserQuotaExceededError || err instanceof BudgetKillSwitchError) {
        throw err;
      }
      return null;
    }
  }
}

function safeJsonParse(text: string): unknown {
  const trimmed = text.trim();
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start === -1 || end === -1 || end < start) {
    throw new Error('Model response did not contain a JSON object');
  }
  return JSON.parse(trimmed.slice(start, end + 1));
}

function parseGarments(text: string): DetectedGarment[] {
  try {
    const parsed = safeJsonParse(text) as { garments?: Array<Record<string, unknown>> };
    if (!Array.isArray(parsed.garments)) return [];
    return parsed.garments.slice(0, 10).map((g) => {
      const cat = VALID_CATEGORIES.has(g.category as GarmentCategory) ? (g.category as GarmentCategory) : 'top';
      return {
        category: cat,
        title: String(g.title ?? 'Item').slice(0, 120),
        color: String(g.color ?? '').slice(0, 60),
        fabric: String(g.fabric ?? '').slice(0, 60),
        matchedItemId: g.matchedItemId ? String(g.matchedItemId) : null,
        confidence: typeof g.confidence === 'number' ? Math.max(0, Math.min(1, g.confidence)) : 0.7,
      };
    });
  } catch {
    return [];
  }
}
