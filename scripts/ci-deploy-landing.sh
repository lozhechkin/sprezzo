#!/usr/bin/env bash
set -euo pipefail

# Non-interactive isolated deploy script for the Sprezzo promo landing (sprezzo.app).
# Zero Blast-Radius Firewall: runs strictly in lozhechkin/sprezzo's own main-only
# `production` GitHub Environment using dedicated per-repo credentials.
#
# Required env vars:
#   CLOUDFLARE_API_TOKEN   - Dedicated per-repo token (Cloudflare Pages: Edit, D1: Edit, Account Settings: Read)
#   CLOUDFLARE_ACCOUNT_ID  - Cloudflare Account ID
# Optional:
#   SPREZZO_PAGES_PROJECT  - Cloudflare Pages project name (default: sprezzo-landing)
#   WAITLIST_DB_NAME       - Isolated D1 database name (default: sprezzo-waitlist-db)
#   WAITLIST_D1_DATABASE_ID - Pre-known D1 UUID (resolved/created automatically if omitted)

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LANDING_DIR="$ROOT_DIR/apps/landing"
PROJECT_NAME="${SPREZZO_PAGES_PROJECT:-sprezzo-landing}"
DB_NAME="${WAITLIST_DB_NAME:-sprezzo-waitlist-db}"

: "${CLOUDFLARE_API_TOKEN:?CLOUDFLARE_API_TOKEN environment variable is required}"
: "${CLOUDFLARE_ACCOUNT_ID:?CLOUDFLARE_ACCOUNT_ID environment variable is required}"

cd "$ROOT_DIR"

# 1. Ensure isolated Cloudflare Pages project exists (idempotent)
npx --yes wrangler@4 pages project create "$PROJECT_NAME" --production-branch=main >/dev/null 2>&1 || true

# 2. Resolve or create isolated D1 database for waitlist signups
DB_ID="${WAITLIST_D1_DATABASE_ID:-}"
resolve_d1_id() {
  local raw
  raw="$(npx --yes wrangler@4 d1 list --json 2>/dev/null || echo '[]')"
  node -e '
    const raw = process.argv[1];
    const target = process.argv[2];
    const start = raw.indexOf("[");
    if (start === -1) process.exit(0);
    const list = JSON.parse(raw.slice(start));
    const found = Array.isArray(list) ? list.find((d) => d && d.name === target) : null;
    if (found && found.uuid) process.stdout.write(String(found.uuid));
  ' "$raw" "$DB_NAME"
}

if [[ -z "$DB_ID" ]]; then
  DB_ID="$(resolve_d1_id)"
fi

if [[ -z "$DB_ID" ]]; then
  echo "Creating isolated D1 database '${DB_NAME}'..."
  npx --yes wrangler@4 d1 create "$DB_NAME" >/dev/null
  DB_ID="$(resolve_d1_id)"
fi

if [[ -z "$DB_ID" ]]; then
  echo "Failed to resolve D1 database UUID for '${DB_NAME}'" >&2
  exit 1
fi

# 3. Generate gitignored apps/landing/wrangler.toml from template
cp "$LANDING_DIR/wrangler.example.toml" "$LANDING_DIR/wrangler.toml"
node -e '
  const fs = require("node:fs");
  const [p, projectName, dbName, uuid] = process.argv.slice(1);
  const text = fs.readFileSync(p, "utf8")
    .replace(/^name\s*=\s*"[^"]*"/m, `name = "${projectName}"`)
    .replace(/database_name\s*=\s*"[^"]*"/m, `database_name = "${dbName}"`)
    .replace("<YOUR_ISOLATED_WAITLIST_D1_UUID>", uuid);
  fs.writeFileSync(p, text, "utf8");
' "$LANDING_DIR/wrangler.toml" "$PROJECT_NAME" "$DB_NAME" "$DB_ID"

# 4. Apply isolated D1 waitlist migrations remotely
CI=true npx --yes wrangler@4 d1 migrations apply "$DB_NAME" --remote --config "$LANDING_DIR/wrangler.toml"

# 5. Build multilingual static landing (EN / RU / DE)
npm run build:landing

# 6. Deploy static assets + Pages Functions (wrangler.toml binds WAITLIST_DB automatically)
cd "$LANDING_DIR"
npx --yes wrangler@4 pages deploy dist --project-name="$PROJECT_NAME" --branch=main --commit-dirty=true

# 7. Verify live pages.dev endpoints (EN / RU / DE + POST /api/waitlist Function) with brief edge warmup retries
BASE_URL="https://${PROJECT_NAME}.pages.dev"
check_status() {
  local method="$1"
  local url="$2"
  local expected="$3"
  local body="${4:-}"
  local attempt code="000"
  for attempt in 1 2 3 4 5; do
    if [[ "$method" == "POST" ]]; then
      code="$(curl -sS -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d "$body" "$url" || echo '000')"
    else
      code="$(curl -sS -o /dev/null -w '%{http_code}' "$url" || echo '000')"
    fi
    echo "${method} ${url} (attempt ${attempt}) -> HTTP ${code}"
    if [[ "$code" == "$expected" ]]; then
      return 0
    fi
    sleep 3
  done
  echo "Expected HTTP ${expected} for ${method} ${url}, got ${code}" >&2
  return 1
}

for path in "/" "/ru/" "/de/"; do
  check_status GET "${BASE_URL}${path}" "200"
done
check_status POST "${BASE_URL}/api/waitlist" "400" '{}'
