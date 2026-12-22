# Step 6 UX Specification: Before → After Outfit Verification Loop

**Date:** 2026-12-22  
**Owner:** Autonomous Product Owner  
**Aligned with:** `docs/PO-POSITIONING-2026-12-22.md` (`H-14`, `H-15`)  
**Status:** Shipped (Zero-Migration v1)

---

## 1. Problem & Goal

In the primary 6-step scenario (`Show → Context → Strengths → Opportunities → Actionable Adjustments → Verify After-State`), sending a second photo after trying a suggested adjustment previously behaved like an unrelated cold look. Users had to re-type the occasion, and Sprezzo had no explicit link to the prior constraint or suggested probe.

**Goal:** Make Step 6 frictionless inside the existing Telegram thread and cleanly visible in the Mini App without bloating the UI, adding paid LLM calls, or requiring risky D1 schema migrations.

---

## 2. User Flow

### Telegram Bot (`@SprezzoBot`)
1. **Trigger under critique:** Every analyzed outfit includes a single inline CTA:
   - RU: `🔄 Проверить после правки`
   - EN: `🔄 Check updated outfit`
   - DE: `🔄 Geändertes Outfit prüfen`
   - `callback_data: followup:<lookId>`
2. **Armed after-check window (60 min TTL):**
   - Validates tenant ownership of `<lookId>` (strict tenant isolation — cross-tenant IDs fail safely).
   - Stores a tenant-scoped pending pointer (`followup:<lookId>`) in existing `rate_limits` with 60-minute expiration (`expires_at = now + 60m`), auto-cleared on consumption or `/delete_me`.
   - Logs `after_check_started` in `product_events`.
   - Replies concisely that the next photo within 60 minutes will be compared directly against that look.
3. **Updated photo submission:**
   - Consumes the active pending follow-up (if unexpired and owned by the tenant).
   - Inherits `beforeLook.occasion` automatically when the updated photo has no caption.
   - Passes `beforeLook` into `ProductAIGateway.analyzeMorningSelfie(...)` → `buildCritiqueUserContext(...)`, injecting a dedicated `BEFORE -> AFTER VERIFICATION MODE (STEP 6)` block with the prior score, `whatWorks`, `mainConstraint`, and `actionableProbe`.
   - Deterministically preserves `beforeLook.lookId` at the head of `anchorLookIds` in `looks.anchor_look_ids_json`.
   - Prepends a compact 1-line `Before → After` badge to the Telegram reply (with numeric score delta when both looks are `complete`).
   - Adds 1-tap H-14 validation buttons under the after-check reply:
     - `✨ Стало лучше` / `✨ Looks better` / `✨ Sieht besser aus` (`fb:improved:<afterLookId>`)
     - `➖ Без изменений` / `➖ No better` / `➖ Nicht besser` (`fb:same:<afterLookId>`)
   - Logs `after_check_completed` (with `beforeLookId`, `afterLookId`, `beforeScore`, `afterScore`, `scoreDelta`).

### Telegram Mini App (`Tailor's Ledger`)
- On the **Looks** tab, if a look references an earlier look via `anchorLookIds[0]` present in the user's history, renders one subtle inline badge (`До → После · 7/10 → 9/10` / `Before → After · 7/10 → 9/10` / `Vorher → Nachher · 7/10 → 9/10`). No extra tabs or modal clutter.

---

## 3. Telemetry & H-14 Evaluation Criteria

All signals stay strictly anonymized (`tenant_hash` only, zero PII, zero raw photos) in `product_events` and surface in `/api/admin/pulse`:

| Event | Meaning |
| :--- | :--- |
| `after_check_started` | User tapped Step 6 CTA on a look |
| `after_check_completed` | User uploaded the updated photo and received a linked before→after critique |
| `after_check_improved` | User confirmed the updated outfit looks better (`fb:improved:<id>`) |
| `after_check_not_improved` | User reported no improvement (`fb:same:<id>`) |

**Metrics in `getGuardrailsCohortMetrics`:**
- `afterCheckStartedCount`
- `afterCheckCompletedCount`
- `afterCheckImprovedCount`
- `afterCheckFollowThroughPct` (`completed / started`, %)
- `afterCheckImprovedRatePct` (`improved / completed`, %)

**H-14 Guardrails:**
- **Success target:** `>= 40%` of users who apply a change confirm perceived improvement while keeping `avgRealCostPerSessionUsd <= $0.05`.
- **Kill / iterate condition:** `< 15%` follow-through on Step 6 after 2 UX iterations, or D3 drop `> 10%`.
