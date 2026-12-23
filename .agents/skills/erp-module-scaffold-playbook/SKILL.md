---
name: erp-module-scaffold-playbook
description: End-to-end checklist for adding a new ERP module or document type (such as Payroll, Fixed Assets, or Phase 3 capabilities) without architectural drift, missing state transitions, broken permissions, or orphaned UI routes.
---

# New ERP Module Scaffold Playbook

Use this checklist whenever building a brand-new module (e.g., activating `payroll.ts` or `fixed-assets.ts`) or adding a new document type inside an existing module.

## Step-by-Step Integration Checklist

### 1. Database (`packages/db`)
- [ ] Define or confirm Drizzle schema in `packages/db/src/schema/<module>.ts` (money in `bigint` paise, qty in `numeric(18,4)`, `companyId` on every header, `ON DELETE restrict` on audit-relevant FKs).
- [ ] Export from `packages/db/src/schema/index.ts`.
- [ ] Add additive SQL migration `packages/db/src/migrations/NNNN_<slug>.sql` and entry in `meta/_journal.json`.
- [ ] Build `@erp/db` and run `pnpm db:migrate`.
- [ ] Register every new named `UNIQUE` constraint in `CONSTRAINT_MESSAGES` inside [error-handler.ts](file:///Users/shyam18/SEGA/ERP/apps/api/src/plugins/error-handler.ts).

### 2. Core ERP Engines (`apps/api/src/services/`)
- [ ] **Document lifecycle:** Register `<module>.<doc>` transitions in `TRANSITIONS` inside [status-engine.ts](file:///Users/shyam18/SEGA/ERP/apps/api/src/services/status-engine.ts) (or via `StatusEngine.register()` in a Fastify plugin — prevents BUG-001).
- [ ] **Accounting posting:** Register GL posting template in [posting-templates.ts](file:///Users/shyam18/SEGA/ERP/apps/api/src/services/posting-templates.ts) (or module plugin). Guarantee $\sum \text{Dr} = \sum \text{Cr}$ in integer paise.
- [ ] **Account mapping:** Verify COA codes exist in [coa.ts](file:///Users/shyam18/SEGA/ERP/packages/db/src/seeds/coa.ts) and `account-map.ts`.
- [ ] **Number series:** Add default document prefix in [number-series.ts](file:///Users/shyam18/SEGA/ERP/packages/db/src/seeds/number-series.ts).
- [ ] **RBAC permissions:** Add `<module>.<doc>.view/create/submit/approve/cancel` codes in [permissions.ts](file:///Users/shyam18/SEGA/ERP/packages/db/src/seeds/permissions.ts).
- [ ] **Inventory movements (if stock-impacting):** Post strictly via `app.stockLedger.post(tx, ...)` inside the same DB transaction — look up `items.primaryUom` (never hardcode `'PCS'` — prevents BUG-004/005).

### 3. Fastify API (`apps/api/src/routes/`)
- [ ] Create route plugin and mount in [index.ts](file:///Users/shyam18/SEGA/ERP/apps/api/src/index.ts).
- [ ] Apply `[app.authenticate, resolveTenantContext, authorize('...')]` on every route.
- [ ] Apply `stripServerOwned(request.body)`, Zod `.strict()` parsing, `byTenantId` / `inTenant`, and `assertOwned` / `assertAllOwned`.
- [ ] Wrap every mutating workflow step in `db.transaction()` following:
  `Validate → Lock → Core Logic → SLE Insert → GL Insert → Audit Log → Commit`.
- [ ] Add `requireModule('<module>')` if gated by Industry Blueprints (remember `isSystemAdmin` bypasses module suppression).

### 4. React Frontend (`apps/web/src/`)
- [ ] Create API wrapper in `apps/web/src/api/<module>.ts` using shared `api` client (never prepend `/api`).
- [ ] Build pages with **Tailwind CSS + `dark:` variants + Lucide icons** (per [AGENTS.md](file:///Users/shyam18/SEGA/ERP/.agents/AGENTS.md)). Use `AmountDisplay` for paise values.
- [ ] Wire route in `<Module>Routes.tsx` and [App.tsx](file:///Users/shyam18/SEGA/ERP/apps/web/src/App.tsx).
- [ ] Add sidebar link in [AppShell.tsx](file:///Users/shyam18/SEGA/ERP/apps/web/src/layouts/AppShell.tsx) with matching `perms: [...]` — verify no dead links!
- [ ] Add `PrintDocument.tsx` case if printable.
- [ ] Update [UserGuide.tsx](file:///Users/shyam18/SEGA/ERP/apps/web/src/pages/settings/UserGuide.tsx) (preserve all existing sections).

### 5. Verification & Documentation
- [ ] Add Playwright integration spec under `tests/integration/api/` covering happy path, negative validation, duplicate 409, state transitions, and Dr=Cr / SLE invariants.
- [ ] Update [PRODUCT_STATUS_MATRIX.md](file:///Users/shyam18/SEGA/ERP/docs/PRODUCT_STATUS_MATRIX.md) and [PENDING_PRODUCT_ROADMAP.md](file:///Users/shyam18/SEGA/ERP/PENDING_PRODUCT_ROADMAP.md).
- [ ] Run `pnpm build` (4/4 packages) and `pnpm test:regression` against the live stack.
