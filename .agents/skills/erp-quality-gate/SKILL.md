---
name: erp-quality-gate
description: Local CI/CD quality gate for Kairo ERP replacing or complementing GitHub Actions. Runs static security/invariant checks, full 4-package build, live infra health checks, and the full Playwright regression + DB equilibrium suite via `pnpm gate` (or `pnpm gate:fast`). Use before committing, pushing, releasing, or finishing any feature/bugfix.
---

# Kairo ERP Local Quality Gate

Use this skill whenever completing a feature, fixing a bug, or preparing a commit/release to catch accounting, security, inventory, or UI regressions locally before code leaves the machine.

## Commands

- **Full Gate (build + static checks + infra + all Playwright tests + DB invariants):**
  ```bash
  cd /Users/shyam18/SEGA/ERP && pnpm gate
  ```
- **Fast Gate (static checks + 4-package TypeScript/Vite build, no servers needed):**
  ```bash
  cd /Users/shyam18/SEGA/ERP && pnpm gate:fast
  ```
- **Optional Git `pre-push` Hook (runs `pnpm gate:fast` before every `git push`):**
  ```bash
  bash /Users/shyam18/SEGA/ERP/scripts/install-git-hook.sh
  ```

Script source: [quality-gate.sh](file:///Users/shyam18/SEGA/ERP/scripts/quality-gate.sh).

## What the Gate Enforces

1. **Static Safety Checks:**
   - No `cogsRatePaise` / `cogsAmountPaise` leaks in `apps/api/src/routes/portal.ts`.
   - License signature verification TODO stays resolved in `license-service.ts`.
   - No hardcoded sample mock rows returned to `StockBalances.tsx`.
2. **Build Verification:** `pnpm build` passes for `@erp/shared`, `@erp/db`, `@erp/api`, and `@erp/web`.
3. **Infrastructure Checks (full mode):** `erp-postgres-1`, `erp-redis-1`, `http://127.0.0.1:3000/api/health`, and `http://127.0.0.1:5173/`. *(Uses `127.0.0.1` deliberately so macOS IPv6 `::` listeners from unrelated apps cannot shadow Fastify.)*
4. **Full Regression & Invariants (full mode):** `API_URL=http://127.0.0.1:3000/api pnpm test:regression` (UI E2E, P2P, O2C, Subcontracting, LCV, Blanket PO, FEFO expiry rejection, GAP 11 Portal isolation, Payroll, Fixed Assets, Ed25519 License, duplicate 409 guards, and global `Dr == Cr` / movement / tenant / auditability DB invariants).

## How to Handle Failures

- **Infra unreachable:** Follow [erp-app-orchestration](file:///Users/shyam18/SEGA/ERP/.agents/skills/erp-app-orchestration/SKILL.md) to start OrbStack, containers, API, and Web.
- **Imbalance / GL failure:** Use [erp-accounting-and-gl](file:///Users/shyam18/SEGA/ERP/.agents/skills/erp-accounting-and-gl/SKILL.md) and [qa-erp-financial-validation](file:///Users/shyam18/SEGA/ERP/.agents/skills/qa-erp-financial-validation/SKILL.md). Do not edit posted journal entries.
- **403 / Auth / Portal leak:** Use [erp-security-and-multi-tenant-isolation](file:///Users/shyam18/SEGA/ERP/.agents/skills/erp-security-and-multi-tenant-isolation/SKILL.md) and [erp-rbac-and-diagnostics](file:///Users/shyam18/SEGA/ERP/.agents/skills/erp-rbac-and-diagnostics/SKILL.md).
- **Workflow / transition error:** Check [status-engine.ts](file:///Users/shyam18/SEGA/ERP/apps/api/src/services/status-engine.ts) and [qa-bug-analysis](file:///Users/shyam18/SEGA/ERP/.agents/skills/qa-bug-analysis/SKILL.md).
- **Rule:** Never mark a change "ready to commit" or "released" until `pnpm gate` exits `0`.
