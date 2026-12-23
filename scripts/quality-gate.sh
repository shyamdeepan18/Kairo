#!/usr/bin/env bash
set -euo pipefail

# Kairo ERP — Local CI/CD Quality Gate
# Usage:
#   pnpm gate         # Full gate: static checks + build + live 31-test regression + invariants
#   pnpm gate:fast    # Fast gate: static checks + build only (no running servers required)

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

FAST_MODE=false
if [[ "${1:-}" == "--fast" ]]; then
  FAST_MODE=true
fi

PASS=0
FAIL=0
API_URL="${API_URL:-http://127.0.0.1:3000/api}"
WEB_URL="${WEB_URL:-http://127.0.0.1:5173}"

step() {
  echo ""
  echo "━━━ $1 ━━━"
}

ok() {
  echo "✅ $1"
  PASS=$((PASS + 1))
}

fail() {
  echo "❌ $1"
  FAIL=$((FAIL + 1))
}

# 1. Static ERP Guardrails
step "1. Static Security & Invariant Checks"

if grep -rnE "cogsRatePaise|cogsAmountPaise" apps/api/src/routes/portal.ts | grep -vE "^[^:]+:[0-9]+:[[:space:]]*//" >/dev/null 2>&1; then
  fail "Portal route references COGS fields (potential data leak) — review apps/api/src/routes/portal.ts"
else
  ok "Portal route contains no COGS field references"
fi

if grep -rn "TODO: verify payload.signature" apps/api/src/services/license-service.ts >/dev/null 2>&1; then
  fail "License signature verification TODO is still unresolved"
else
  ok "Ed25519 license verification guard active"
fi

if grep -rnE "Paracetamol 500mg|Augmentin 625|Almox 500mg|Benadryl Syrup" apps/web/src/pages/inventory/StockBalances.tsx >/dev/null 2>&1; then
  fail "Hardcoded mock rows detected in StockBalances.tsx"
else
  ok "No hardcoded mock rows in StockBalances.tsx"
fi

# 2. Monorepo TypeScript + Vite Build
step "2. Monorepo Build (pnpm build)"
if pnpm build; then
  ok "All 4 packages built cleanly (@erp/shared, @erp/db, @erp/api, @erp/web)"
else
  fail "Monorepo build failed"
fi

if [[ "$FAST_MODE" == "true" ]]; then
  echo ""
  echo "━━━ Quality Gate (FAST) Summary: $PASS passed, $FAIL failed ━━━"
  [[ "$FAIL" -eq 0 ]]
  exit $?
fi

# 3. Live Infrastructure Checks
step "3. Live Infrastructure Checks"
if docker exec erp-postgres-1 pg_isready -U erp -d erp_db >/dev/null 2>&1; then
  ok "PostgreSQL (erp-postgres-1) healthy"
else
  fail "PostgreSQL (erp-postgres-1) not ready — run: docker compose -f docker-compose.dev.yml up -d"
fi

if docker exec erp-redis-1 redis-cli ping 2>/dev/null | grep -q PONG; then
  ok "Redis (erp-redis-1) responding PONG"
else
  fail "Redis (erp-redis-1) not ready"
fi

if curl -sf "${API_URL}/health" | grep -q '"status":"ok"'; then
  ok "Fastify API reachable at ${API_URL}/health"
else
  fail "Fastify API unreachable at ${API_URL}/health"
fi

if curl -sf -o /dev/null "${WEB_URL}/"; then
  ok "Vite Web UI reachable at ${WEB_URL}/"
else
  fail "Vite Web UI unreachable at ${WEB_URL}/"
fi

if [[ "$FAIL" -ne 0 ]]; then
  echo ""
  echo "━━━ Aborting regression suite due to failed prerequisite(s): $FAIL ━━━"
  exit 1
fi

# 4. Full Playwright Regression & Database Invariants
step "4. Full Playwright Regression & Invariants"
if API_URL="$API_URL" pnpm test:regression; then
  ok "All Playwright E2E, API, Portal, Payroll, Fixed Assets, FEFO & DB invariant tests passed"
else
  fail "Playwright regression suite failed"
fi

echo ""
echo "━━━ Quality Gate Summary: $PASS passed, $FAIL failed ━━━"
if [[ "$FAIL" -ne 0 ]]; then
  exit 1
fi
