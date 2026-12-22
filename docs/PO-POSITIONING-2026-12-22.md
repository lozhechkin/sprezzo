# Product Positioning Refinement & Primary Discovery Scenario

**Date:** 2026-12-22  
**Owner:** Autonomous Product Owner  
**Status:** Active guidance for backlog prioritization, prompt iteration, and user research

---

## 1. Core Value Hierarchy

- **Primary value:** **Help people dress better.**
- **Secondary value:** Simplify daily outfit selection (useful convenience, not the primary positioning).
- **Long-term outcome:** Developing personal taste and sense of style over time as a natural byproduct of actionable feedback.

## 2. Working Product Hypothesis

The user's primary need is to receive a **professional evaluation of a concrete outfit** together with **practical, actionable recommendations to improve it**.

- **Core hypothesis to validate:** *Can a user genuinely improve a concrete outfit thanks to Sprezzo's recommendation?*
- **Open research question:** The final ideal format of the stylist's response (structure, depth, tone, visual cues) is **not** locked yet and must be explored iteratively with real users.

## 3. Primary User Scenario (6-Step Evaluation & Improvement Loop)

Prioritize this loop in Discovery, UX, and prompt evaluation ahead of passive wardrobe convenience features:

1. **Show outfit:** The user shares a concrete outfit (photo + optional context).
2. **Contextual analysis:** Sprezzo analyzes the outfit considering the occasion/situation, individual characteristics, and personal preferences.
3. **Reinforce strengths:** Clearly explains what already works well.
4. **Pinpoint opportunities:** Identifies specific, concrete opportunities for improvement.
5. **Actionable adjustments:** Proposes practically applicable changes the user can actually make right now (or with items they have).
6. **Verify after-state:** Allows the user to share/evaluate the updated outfit after making changes to confirm real improvement.

## 4. Implications for Backlog & Discovery

| Area | Prioritization Shift |
| :--- | :--- |
| **Prompt & Critique Eval (`packages/prompts`, `packages/discovery`)** | Measure actionability of suggested changes and perceived before→after improvement, not just wardrobe extraction accuracy. |
| **UX Flow (Telegram Bot + Mini App)** | Make step 6 («Check updated outfit / before-after loop») frictionless inside the same outfit thread without bloating the UI. |
| **Discovery Interviews & Telemetry** | Track: (a) did the user apply at least one suggested change? (b) did the user feel the resulting outfit looked better? (c) which response structure felt clearest and most trustworthy? |
| **Wardrobe / Daily Choice Features** | Keep and maintain as supporting context (`user_style_overlay`, passive wardrobe memory), secondary to concrete outfit improvement. |
