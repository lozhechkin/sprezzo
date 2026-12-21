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

if [[ -n "${TELEGRAM_BOT_TOKEN:-}" ]]; then
  WEBHOOK_SECRET="$(node -e 'console.log(require("node:crypto").randomBytes(24).toString("hex"))')"
  printf '%s' "$TELEGRAM_BOT_TOKEN" | npx --yes wrangler secret put TELEGRAM_BOT_TOKEN --config "$API_DIR/wrangler.toml" >/dev/null
  printf '%s' "$WEBHOOK_SECRET" | npx --yes wrangler secret put TELEGRAM_WEBHOOK_SECRET --config "$API_DIR/wrangler.toml" >/dev/null
  WEBHOOK_SECRET="$WEBHOOK_SECRET" MINIAPP_URL="$MINIAPP_URL" node -e '
    (async () => {
      const token = process.env.TELEGRAM_BOT_TOKEN;
      const secret = process.env.WEBHOOK_SECRET;
      const base = process.env.MINIAPP_URL.replace(/\/$/, "");
      const post = async (method, body) => {
        const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          throw new Error(`${method} failed (HTTP ${res.status}): ${data.description || "unknown"}`);
        }
        console.log(`✓ Telegram ${method}: ok`);
      };
      await post("setWebhook", { url: `${base}/webhook/telegram`, secret_token: secret });
      await post("setChatMenuButton", {
        menu_button: { type: "web_app", text: "Sprezzo", web_app: { url: base } },
      });
    })().catch((err) => {
      console.error(err.message);
      process.exit(1);
    });
  '
fi
