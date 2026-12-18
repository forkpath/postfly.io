#!/usr/bin/env bash
# Browser end-to-end tests of the signed-in product (Library, the product shell and the document editor)
# against the full local stack: `pnpm bootstrap --seed --start` brings up the gateway,
# databases, object storage, engine, pulse, worker and web, then Playwright drives
# Chromium through the gateway origin as the seeded demo user.
# Run only in a disposable checkout; it refuses to touch an existing .env.
set -euo pipefail

cd "$(dirname "$0")/../.."
report_dir=${1:-dist/test-results/product-e2e}
ready_timeout=${BOOTSTRAP_READY_TIMEOUT:-1200}
mkdir -p "$report_dir"
log="$report_dir/stack.log"

if [[ -e .env ]]; then
  echo 'Refusing to run: .env already exists. Use a fresh checkout.' >&2
  exit 1
fi

started=$(date +%s)
node scripts/development/bootstrap.mjs --seed --start >"$log" 2>&1 &
pid=$!

stop_stack() {
  if kill -0 "$pid" 2>/dev/null; then
    kill -TERM "$pid"
    wait "$pid" || true
  fi
}
trap stop_stack EXIT

deadline=$((started + ready_timeout))
until grep -q '^Full stack ready' "$log"; do
  if ! kill -0 "$pid" 2>/dev/null; then
    echo 'the stack exited before it became ready' >&2
    tail -n 80 "$log" >&2
    exit 1
  fi
  if (($(date +%s) > deadline)); then
    echo "stack not ready within ${ready_timeout}s" >&2
    tail -n 80 "$log" >&2
    exit 1
  fi
  sleep 5
done
echo "Full stack ready in $(($(date +%s) - started))s"

# Values come from the generated .env and go straight into the test environment;
# the seed password is never printed.
env_value() {
  node -e "
    const line = require('fs').readFileSync('.env', 'utf8').split('\n').find(l => l.startsWith(process.argv[1] + '='))
    if (!line) process.exit(1)
    process.stdout.write(line.slice(process.argv[1].length + 1))
  " "$1"
}
origin=$(env_value PUBLIC_ORIGIN)
seed_email=$(env_value SEED_EMAIL)

# The development server compiles each page on its first request: do that before the clock of a test starts.
for path in /home /library /studio; do
  curl --fail --silent --show-error --location --max-time 120 --output /dev/null "$origin$path"
done

BASE_URL="$origin" \
  E2E_EXPECT_TIMEOUT_MS=15000 \
  E2E_API_BASE_URL="$origin" \
  E2E_OWNER_EMAIL="${seed_email/@/+user@}" \
  E2E_OWNER_PASSWORD="$(env_value SEED_PASSWORD)" \
  E2E_MEMBER_EMAIL="${seed_email/@/+admin@}" \
  E2E_MEMBER_PASSWORD="$(env_value SEED_PASSWORD)" \
  pnpm exec playwright test -c apps/web-e2e/playwright.config.ts \
  --project=chromium --workers=1 \
  product-shell.spec.ts library.spec.ts doc-editor.spec.ts extension-sign-in.spec.ts
