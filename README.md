<p align="left">
  <img src="docs/assets/sprezzo-logo.png" alt="Sprezzo" width="84" />
</p>

# Sprezzo

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Open-source, detachable, multi-tenant AI stylist & passive digital wardrobe powered by **Telegram Bot + Telegram Mini App (React + Vite) + Cloudflare Workers / D1 / R2 + Provider-Agnostic AI Gateway**.

## Why Sprezzo?
Most wardrobe apps fail on Day 1 because they force users to photograph and tag 100+ garments before showing any value, paywall basic wear statistics, or return hollow flattery instead of actionable outfit critique. Sprezzo flips the loop:

- **Zero-chore onboarding:** Send one morning mirror selfie in Telegram → honest 4-line critique (**Critique 2.0**) in seconds + passive closet auto-extracted with 1-tap confirmation.
- **Radical honesty + customizable voice:** Direct, objective critique without flattery by default; users personalize tone, strictness, and aesthetic targets ("soften tone", "90s aesthetic", "sprezzatura") in free-form chat via a modular contextual layer (`user_style_overlay`) while keeping safety & anti-biometric invariants immutable.
- **Zero-cost utility from your real closet:** `/outfit [occasion]`, `/capsule [days occasion]`, and `/digest` build daily outfits, travel capsules, and weekly wardrobe digests deterministically (**Tier 0, $0**) strictly from garments you already own — zero purchase pushing.
- **Privacy & multi-tenant isolation:** Strict `tenant_id` scoping on every table, binary JPEG EXIF/GPS stripping before R2 storage, short-TTL (≤15 min) HMAC-signed media URLs, explicit Privacy Proof receipt on first photo, zero facial recognition, `/export` and `/delete_me` in 1 click.
- **FinOps discipline:** 3-tier model cascade (Tier 0 deterministic code → Tier 1 fast vision/extraction → Tier 2 critique core), real commercial `real_cash_cost_usd` tracking per user/session (`≤ $0.05/session` cap), and 4-stage automatic budget Circuit Breaker (`50% / 75% / 90% / 100%`).

## Architecture
- `migrations/0001_init.sql` — Multi-tenant Cloudflare D1 (SQLite) schema.
- `packages/domain` — Pure TypeScript domain types, `TenantScopedRepo`, JPEG EXIF stripper, SHA-256 idempotency, Guardrails v1.0 evaluator, Tier 0 `$0` travel capsule & daily outfit planner.
- `packages/prompts` — 3-layer prompt engine (Layer 0 immutable kernel, Layer 1 Critique 2.0, Layer 2 `user_style_overlay`).
- `packages/ai-gateway` — Provider-agnostic AI Gateway (OpenAI + Gemini 2.5 adapters, automatic `FailoverModelProvider`, deterministic `MockModelProvider`), commercial cash cost ledger, 4-stage Circuit Breaker.
- `packages/discovery` — Autonomous Discovery Opportunity Solution Tree (`H-01..H-11`) & zero-cost stress-test eval harness (`EV-01..EV-18`).
- `apps/api` — Cloudflare Worker (Hono): Telegram webhook bot (`/start`, `/outfit`, `/capsule`, `/digest`, `/style`, `/help`, `/export`, `/delete_me`, photo flow with `5 photos/hour` D1 rate-limit, natural-language style overlays), HMAC `initData`-authenticated Mini App REST API, signed R2 media proxy, anonymized admin pulse.
- `apps/miniapp` — React + Vite SPA following the **LDS v1** `warm-utility` design system (`brass` accent, `6px` radii, `44px` touch targets, `tabular-nums`, zero AI-slop), deployed via Cloudflare Workers Static Assets (single origin, zero CORS).

## Local Verification (Node 22+)
```bash
npm install
npm run check   # typecheck + full Vitest suite (real SQLite D1) + Mini App production build
```

## Isolated Per-Repo Deployment (Zero Blast-Radius Firewall)
Sprezzo is designed as an external, multi-tenant open-source product (`deploy_mode: per-repo-isolated`). **Never share personal/central deploy credentials** with Sprezzo — always deploy through an isolated per-repo token and dedicated Worker secrets:

1. **GitHub Actions (`main`-only `production` Environment — Recommended):**
   - Create a `production` GitHub Environment restricted to the `main` branch only (protects secrets from external fork PRs).
   - Add dedicated per-repo secrets (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `D1_DATABASE_ID`) and variables (`SPREZZO_DEPLOY_ENABLED=true`, `MINIAPP_URL`).
   - Every merge to `main` triggers [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) automatically.
2. **Cloudflare Workers Builds (`Connect Git`):**
   - Open `Workers & Pages → sprezzo-api → Settings → Build → Connect Git` (`main`), Build: `npm install`, Deploy: `npm run deploy:cf`, Build env vars: `D1_DATABASE_ID` + `MINIAPP_URL`.
3. **Worker Runtime Secrets** (`Settings → Variables and Secrets`, isolated strictly to Sprezzo):
   - `TELEGRAM_BOT_TOKEN`, `OPENAI_API_KEY` (and optional `GEMINI_API_KEY` for automatic failover), `TELEGRAM_WEBHOOK_SECRET`, `MEDIA_SIGNING_SECRET`, `ADMIN_SECRET`.

## 60-Second CLI Self-Hosted Deployment (Cloudflare + Telegram)
1. Create a Telegram bot via `@BotFather` and grab `TELEGRAM_BOT_TOKEN`.
2. Create a project-scoped `OPENAI_API_KEY` (recommended: set a monthly hard spend cap in OpenAI billing).
3. Run the interactive bootstrap script (generates local gitignored `apps/api/wrangler.toml`, uploads secrets to Cloudflare Workers, applies D1 migrations, builds the Mini App, deploys the Worker, and registers the Telegram webhook):
```bash
./scripts/deploy-setup.sh
```

Or deploy manually:
1. Copy `apps/api/wrangler.example.toml` to `apps/api/wrangler.toml` (gitignored) and fill in your D1 `database_id` and `MINIAPP_URL`.
2. Apply D1 migration: `npx wrangler d1 migrations apply look-product-db --remote`.
3. Set Worker secrets (`wrangler secret put`): `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `OPENAI_API_KEY`, `MEDIA_SIGNING_SECRET`, `ADMIN_SECRET`.
4. Build Mini App & deploy Worker: `npm run build:miniapp && npm --workspace @sprezzo/api run deploy`.
5. Register Telegram webhook pointing to `https://<your-worker-url>/webhook/telegram` with `secret_token`.

## Contributing & Security
- Licensed under the [MIT License](LICENSE).
- See [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines and [SECURITY.md](SECURITY.md) for responsible disclosure.
