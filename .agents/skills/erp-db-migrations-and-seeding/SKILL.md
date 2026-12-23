---
name: erp-db-migrations-and-seeding
description: Safe PostgreSQL/Drizzle schema evolution, additive migration workflow, _journal.json tracking, unique constraint error mapping, seed scripts, and dormant schema awareness for Kairo ERP. Use before editing packages/db/src/schema/*, generating or applying migrations, running seeds, or troubleshooting migration hangs.
---

# Database Migrations & Seeding Runbook

Use this skill for **any** schema change, migration, seed script, or database troubleshooting in Kairo ERP.

## 1. Non-Negotiable Schema Protection Rules

- **Additive only:** Never drop tables, rename tables, remove columns, change primary keys, or remove `CHECK`/`UNIQUE`/`FK` constraints unless explicitly instructed by the user.
- **No `db:push` in non-interactive shells or production:** `drizzle-kit push` can hang waiting for stdin prompts on enum/view diffs. Always use numbered SQL migrations + `pnpm db:migrate`.
- **Host port is `5433`** (mapped to container port `5432`) via `DATABASE_URL` in `/Users/shyam18/SEGA/ERP/.env`.
- **Integer paise:** Money columns use `bigint('<name>_paise', { mode: 'number' })`. Quantities use `numeric(..., { precision: 18, scale: 4 })`.
- **Append-only ledgers:** Never add cascading deletes from transactional records to `stock_ledger_entries`, `journal_entries`, or `journal_entry_lines`. External portal tables (`portal_asns`, `portal_invoice_submissions`, `portal_payment_claims`) use `ON DELETE restrict` on `created_by_portal_user_id`, `supplier_id`, `customer_id`, and `po_id` to preserve audit history.

## 2. Schema Layout (`packages/db/src/schema/`)

- Exported through [index.ts](file:///Users/shyam18/SEGA/ERP/packages/db/src/schema/index.ts).
- **Active modules:** `auth`, `common`, `company`, `permissions`, `documents`, `accounting`, `tax`, `inventory`, `purchase`, `sales`, `manufacturing`, `approvals`, `licensing`, `admin`, `notifications`, `portal`.
- **Schema-only (dormant — no API routes or UI yet):**
  - `payroll.ts` (21 KB)
  - `fixed-assets.ts` (10.8 KB)
  Do not modify or drop these tables incidentally.

## 3. Adding a Migration Safely

1. Edit or add schema file in `packages/db/src/schema/*.ts` and ensure it is re-exported in `packages/db/src/schema/index.ts`.
2. Either generate via `pnpm db:generate`, **or** hand-write an idempotent numbered SQL migration in `packages/db/src/migrations/NNNN_<slug>.sql` (using `CREATE TABLE IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, `CHECK` constraints) and append a matching entry to [meta/_journal.json](file:///Users/shyam18/SEGA/ERP/packages/db/src/migrations/meta/_journal.json) with strictly increasing `idx` and `when` timestamp.
   - Current latest migration: `0013_portal_self_service.sql` (`idx: 13`, `when: 1797992000000`).
3. Rebuild `@erp/db` so `@erp/api` picks up the compiled `dist/` exports:
   ```bash
   pnpm --filter @erp/db build
   ```
4. Apply migration:
   ```bash
   pnpm db:migrate
   ```
5. Verify in Postgres:
   ```bash
   docker exec erp-postgres-1 psql -U erp -d erp_db -c "\dt"
   ```
6. **Constraint error mapping:** For every new named `UNIQUE` constraint, add a user-friendly message in `CONSTRAINT_MESSAGES` inside [error-handler.ts](file:///Users/shyam18/SEGA/ERP/apps/api/src/plugins/error-handler.ts) so duplicates return HTTP `409` instead of raw Postgres errors.

## 4. Seed Scripts Inventory

- **Core seeds (`packages/db/src/seeds/`):**
  - `coa.ts` / `run-coa.ts` — Chart of Accounts
  - `tax-codes.ts` — Indian GST tax codes
  - `uom.ts` — Standard Units of Measure
  - `number-series.ts` — Document numbering series
  - `permissions.ts` — RBAC permission catalog
  - `seed-company.ts` — Sample company bootstrap
  - `system-admin.ts` / `seed-admin.ts` — System admin bootstrap
- **API seeds (`apps/api/src/seeds/`):**
  - `system-admin.ts` — Idempotent admin creation (`pnpm exec tsx --env-file=../../.env src/seeds/system-admin.ts`)
  - `delete-dev-accounts.ts` — Removes dev test accounts before site handoff

## 5. Production Upgrade Checklist

- [ ] Back up DB (`pg_dump -F c`) before running `pnpm db:migrate`.
- [ ] Confirm migration contains zero `DROP TABLE`, `DROP COLUMN`, or destructive `ALTER COLUMN` statements.
- [ ] Restart API cleanly after `@erp/db` build so ESM `dist/` exports match running routes.
- [ ] Run `tests/integration/database/database-invariants.spec.ts` to confirm Dr=Cr, movement types, tenant isolation, and auditability remain intact.
