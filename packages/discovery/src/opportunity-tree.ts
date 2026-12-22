export type HypothesisStatus = 'active' | 'shipped' | 'validated' | 'killed' | 'pivoted';

export interface DiscoveryHypothesis {
  id: string;
  frictionSource: string;
  title: string;
  hypothesis: string;
  targetMetric: string;
  successThreshold: string;
  killCondition: string;
  status: HypothesisStatus;
}

/**
 * Autonomous Discovery Cycle #1 Opportunity Solution Tree (2026-12-16),
 * grounded in real 2025–2026 user churn & review signals across Whering, Indyx, Acloset, Fits, Alta, Style AI.
 */
export const DISCOVERY_OPPORTUNITY_TREE: DiscoveryHypothesis[] = [
  {
    id: 'H-01',
    frictionSource: 'F5: Hollow AI flattery & agreeableness bias in outfit raters',
    title: 'Critique 2.0 Radical Honesty Wedge',
    hypothesis: 'Users return faster when given an honest 4-line critique with typed constraints and abstention statuses instead of inflated 9/10 praise.',
    targetMetric: 'Retention D7 & Probe Useful Rate',
    successThreshold: 'D7 >= 20%, Probe Useful >= 35%',
    killCondition: 'D7 < 10% after 2 prompt iterations',
    status: 'shipped',
  },
  {
    id: 'H-02',
    frictionSource: 'F6: Photo privacy & biometric anxiety killing first upload',
    title: 'Inline Privacy Proof Receipt at Onboarding',
    hypothesis: 'Explicitly confirming EXIF/GPS stripping, zero face recognition, and 1-click /delete_me during /start and first photo lifts onboarding conversion above 50%.',
    targetMetric: 'Onboarding Conversion (/start -> first feedback)',
    successThreshold: '> 50%',
    killCondition: 'Onboarding <= 35% with privacy receipt live',
    status: 'shipped',
  },
  {
    id: 'H-03',
    frictionSource: 'F7: Daily logging fatigue ("Honeycomb -> Churn" cycle)',
    title: 'Zero-Cost Pull Moments (/outfit & /capsule)',
    hypothesis: 'Providing instant deterministic /outfit and /capsule planning grounded in the passive closet creates return triggers even on days users do not send selfies.',
    targetMetric: 'Weekly Returning Styled Users (WRSU) & D7',
    successThreshold: '>= 25% of D7 users invoke /outfit or /capsule',
    killCondition: '< 5% adoption across 30 days',
    status: 'shipped',
  },
  {
    id: 'H-04',
    frictionSource: 'F1/F2/F3: Paywalled item caps, social clutter, gated wear stats',
    title: 'Clean Unlimited Tailor\'s Ledger Mini App',
    hypothesis: 'Uncapped passive wardrobe with free wear counts and zero social feeds yields higher Mini App return rate than cluttered social closet apps.',
    targetMetric: 'Closet Open Rate (14d)',
    successThreshold: '>= 50% of active testers open Mini App >= 2x',
    killCondition: '< 15% Mini App opens (pivot to pure chat)',
    status: 'shipped',
  },
  {
    id: 'H-05',
    frictionSource: 'Constitution Tenet 2: Hyper-personalization vs One Size Fits All',
    title: 'Natural-Language Style Overlay (user_style_overlay)',
    hypothesis: 'Letting users freely customize tone and target aesthetic in Telegram chat (gentle/strict/90s/sprezzatura) reduces emotional churn from critique.',
    targetMetric: 'Overlay Adoption & D7 lift among overlay users',
    successThreshold: '>= 20% users customize tone/style and show higher D7',
    killCondition: 'Overlay users drop D3 > 10% vs default Critique 2.0',
    status: 'shipped',
  },
  {
    id: 'H-06',
    frictionSource: 'F4: Distorted cutouts & warm indoor lighting color errors',
    title: 'Lighting-Aware Honesty & Clean Crop UX',
    hypothesis: 'Admitting warm indoor lamp ambiguity instead of criticizing hallucinated color mismatches keeps wrong-fact complaints below 5%.',
    targetMetric: 'Hallucination / Wrong-Fact Flag Rate',
    successThreshold: '< 5%',
    killCondition: '>= 15% color/item error flags',
    status: 'active',
  },
  {
    id: 'H-07',
    frictionSource: 'F3/F7: Gated wear stats & D7 retention drop after Week 1',
    title: 'Zero-Cost Weekly Wardrobe Digest (/digest & /api/me/digest)',
    hypothesis: 'Surfacing top real combos, most-worn workhorses, and underworn closet gems deterministically ($0) creates a high-value D7 return habit without purchase pushing.',
    targetMetric: 'Retention D7 & Digest View Rate',
    successThreshold: 'D7 >= 20% & >= 30% of active testers view /digest in week 2',
    killCondition: '< 5% digest engagement or D3 drop > 10%',
    status: 'shipped',
  },
  {
    id: 'H-08',
    frictionSource: 'Constitution §3.2: Missing real user quality signal (Probe Useful & Hallucination Flag)',
    title: '1-Tap Telegram Quality Feedback Loop (👍 Полезно / ⚠️ Ошибка факта)',
    hypothesis: 'Embedding 1-tap feedback buttons below every critique captures real Probe Useful (>=35%) and Hallucination (<5%) rates without adding survey friction.',
    targetMetric: 'Probe Useful Rate & Hallucination Flag Rate',
    successThreshold: 'Probe Useful >= 35%, Hallucination Flag < 5%',
    killCondition: 'Hallucination Flag >= 10% triggers immediate prompt rollback/fix',
    status: 'shipped',
  },
  {
    id: 'H-09',
    frictionSource: 'Autonomous PDLC: Zero-PII closed-loop cohort telemetry & Sync Brief automation',
    title: 'Live Cohort SQL Pulse + Automated 15-min Voice Sync Brief Generator',
    hypothesis: 'Computing onboarding, D7, D3, quality rates, and FinOps live in /api/admin/pulse + rendering Meta-Instruction §0 Sync Brief eliminates manual PO reporting.',
    targetMetric: '100% automated pulse accuracy & zero manual brief prep time',
    successThreshold: 'Every guardrail in Constitution v1.1 computed live from D1',
    killCondition: 'Telemetry drift or PII leak',
    status: 'shipped',
  },
  {
    id: 'H-10',
    frictionSource: 'Single-provider outage & billing lock-in risk (Constitution Tenet 1 & §2)',
    title: 'Multi-Provider AI Gateway (OpenAI + Gemini 2.5 + Automatic Failover)',
    hypothesis: 'Adding GeminiModelProvider and automatic OpenAI <-> Gemini failover eliminates single-vendor downtime and enables Tier 1/2 unit-cost arbitrage while logging exact commercial cash cost.',
    targetMetric: 'Photo Flow Error Rate & Avg Session Unit-Cost',
    successThreshold: 'Zero provider-outage dropoffs and avg real session cost <= $0.05',
    killCondition: 'Failover introduces schema drift or unlogged spend',
    status: 'shipped',
  },
  {
    id: 'H-11',
    frictionSource: 'Constitution §2.3 anti-abuse gap: hourly photo burst protection not wired to D1 rate_limits',
    title: 'D1 Hourly Anti-Abuse Rate Limit (5 photos/hour, SHA-256 duplicates exempt)',
    hypothesis: 'Enforcing 5 new photos/hour per tenant via D1 rate_limits protects the monthly API cap from spam bursts without penalizing legitimate repeat uploads.',
    targetMetric: 'Burst spend containment & false-positive block rate',
    successThreshold: '0 runaway burst incidents; SHA-256 duplicates stay $0 & unthrottled',
    killCondition: 'Legitimate F&F testers complain about 5/hr ceiling',
    status: 'shipped',
  },
  {
    id: 'H-12',
    frictionSource: 'F&F qualitative feedback friction: testers had to leave the bot to report bugs or feature ideas',
    title: 'Direct-to-PO Anonymized Feedback Channel (/feedback & Mini App POST /api/me/feedback)',
    hypothesis: 'Providing 1-step anonymized feedback inside both Telegram (/feedback) and Mini App Data tab closes the Autonomous Discovery loop without leaking PII or raw photos.',
    targetMetric: 'Qualitative feedback submissions per active F&F tester',
    successThreshold: '>= 30% of active F&F testers submit actionable signal via /feedback or Mini App',
    killCondition: 'Spam or zero signal after 30 days',
    status: 'shipped',
  },
  {
    id: 'H-13',
    frictionSource: 'Live D1 cohort audit (2026-12-20): deep-link /start <ref> dropped & Mini App confirmations bypassed product_events',
    title: 'Full Bot+MiniApp Funnel Telemetry & Telegram Command Normalization',
    hypothesis: 'Normalizing @botname / deep-link /start commands and logging Mini App confirm/merge/style/digest/capsule events makes First-Item Confirm (>=65%) and D7 Retention 100% accurate.',
    targetMetric: 'Telemetry parity (D1 entities vs product_events) & First-Item Confirm %',
    successThreshold: '100% parity between tenants/confirmations and /api/admin/pulse',
    killCondition: 'Metric drift > 2%',
    status: 'shipped',
  },
  {
    id: 'H-14',
    frictionSource: 'PO Positioning Refinement (2026-12-22): core value is helping people dress better, not passive wardrobe logging',
    title: '6-Step Outfit Evaluation & Before-After Improvement Loop',
    hypothesis: 'Guiding users through Show -> Contextual Analysis -> Strengths -> Opportunities -> Actionable Adjustments -> Verify After-State inside one outfit thread measurably improves concrete outfits and lifts Probe Useful / D7.',
    targetMetric: 'Adjustment Applied Rate & Perceived After-State Improvement',
    successThreshold: '>= 40% apply at least one suggested change and report improved outfit',
    killCondition: '< 15% follow-through on step 6 after 2 UX iterations',
    status: 'active',
  },
  {
    id: 'H-15',
    frictionSource: 'PO Positioning Refinement (2026-12-22): ideal stylist response format (depth, structure, tone, visual cues) is still open',
    title: 'Iterative Stylist Response Format Exploration',
    hypothesis: 'Testing concise vs. structured vs. visual-cue critique variants with the F&F cohort surfaces the response format users find clearest and most trustworthy without inflating unit cost above $0.05/session.',
    targetMetric: 'Format Clarity / Trust Signal & Probe Useful Rate by Variant',
    successThreshold: 'Winning format lifts Probe Useful >= 10pp over baseline at <= $0.05/session',
    killCondition: 'Variant drops D3 > 10% or breaches unit-cost cap',
    status: 'active',
  },
];
