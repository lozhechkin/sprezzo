#!/usr/bin/env bash
set -euo pipefail

# Non-interactive deploy script for Cloudflare Workers Builds & GitHub Actions.
# Required env vars:
#   D1_DATABASE_ID  - Cloudflare D1 database UUID
#   MINIAPP_URL     - Public Worker URL (e.g. https://sprezzo-api.<subdomain>.workers.dev)
# Optional:
#   APPLY_MIGRATIONS=true  - Also run remote D1 migrations before deploy

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
API_DIR="$ROOT_DIR/apps/api"

: "${D1_DATABASE_ID:?D1_DATABASE_ID environment variable is required}"
: "${MINIAPP_URL:?MINIAPP_URL environment variable is required}"

MINIAPP_URL="${MINIAPP_URL%/}"

cp "$API_DIR/wrangler.example.toml" "$API_DIR/wrangler.toml"
node -e '
  const fs = require("node:fs");
  const [p, uuid, url, botUser, inviteOnly] = process.argv.slice(1);
  let text = fs.readFileSync(p, "utf8")
    .replace("<YOUR_D1_DATABASE_UUID>", uuid)
    .replace("https://<YOUR_WORKER_DOMAIN>", url)
    .replace("<YOUR_BOT_USERNAME>", (botUser || "").replace(/^@/, ""));
  if (inviteOnly === "true" || inviteOnly === "false") {
    text = text.replace(/^INVITE_ONLY_MODE\s*=\s*"[^"]*"/m, `INVITE_ONLY_MODE = "${inviteOnly}"`);
  }
  fs.writeFileSync(p, text, "utf8");
' "$API_DIR/wrangler.toml" "$D1_DATABASE_ID" "$MINIAPP_URL" "${TELEGRAM_BOT_USERNAME:-}" "${INVITE_ONLY_MODE:-}"

cd "$ROOT_DIR"
npm run build:miniapp

if [[ "${APPLY_MIGRATIONS:-false}" == "true" ]]; then
  npx --yes wrangler d1 migrations apply look-product-db --remote --config "$API_DIR/wrangler.toml"
fi

npx --yes wrangler deploy --config "$API_DIR/wrangler.toml"

if [[ -n "${ADMIN_TELEGRAM_USER_IDS:-}" ]]; then
  printf '%s' "$ADMIN_TELEGRAM_USER_IDS" | npx --yes wrangler secret put ADMIN_TELEGRAM_USER_IDS --config "$API_DIR/wrangler.toml" >/dev/null
fi
