# Kairo ERP — Product Status Matrix (Single Source of Truth)

**Last Updated:** December 2026  
**Build Status:** `pnpm build` passing (4/4 packages: `@erp/shared`, `@erp/db`, `@erp/api`, `@erp/web`)  
**Open Logged Defects:** 0 (BUG-001 through BUG-005 resolved & verified)  
**Latest DB Migration:** `0013_portal_self_service.sql`

---

## 1. Live Modules (UI + Backend + DB)

| Module | Feature / Screen | UI Route | API Route File | Lines | Status | Notes / Limitations |
|---|---|---|---|---|---|---|
| **Auth & Core** | Login, Company/Plant Context, Dashboard | `/login`, `/select-company`, `/dashboard` | `auth.ts`, `companies.ts`, `notifications.ts` | 467 / 179 / 174 | **Live** | JWT + httpOnly `refresh_token`; portal tokens rejected (403) |
| **Admin** | Tenants, Users, Roles, Blueprints, Stock Override, Diagnostics | `/admin` | `admin.ts`, `governance.ts` | 1,112 / 180 | **Live** | `isSystemAdmin` bypasses module suppression; Redis invalidated on blueprint switch |
| **Settings** | Company, Plants, Users, Roles, Approval Limits, Number Series, COA, Tax Codes, Custom Fields, User Guide | `/settings/*` | `settings.ts` | 1,137 | **Live** | L2 JSONB custom fields active across core documents |
| **Settings** | Print Templates | `/settings/print-templates` | — (`PrintDocument.tsx`) | — | **Live (Read-Only Index)** | Lists 7 live `/print/:docType/:id` layouts; no custom template DB editor yet |
| **Settings** | Integrations & Connectivity | `/settings/integrations` | `/api/health` | — | **Live (Status Console)** | Live API health latency check + active/planned connector matrix |
| **Settings** | Partner Portal Management (GAP 11) | `/settings/portal-users` | `portal.ts` (`/api/portal/admin/*`) | 1,483 | **Live** | User provisioning, password reset (session revoke), ASN/invoice/claim review queues |
| **Masters** | Suppliers, Customers, Items, Item Groups, UOM | `/masters/*` | `masters.ts` | 634 | **Live** | Duplicate code violations return friendly HTTP 409 |
| **Purchase (P2P)** | PR, Blanket PO (GAP 7), PO, GRN, LCV (GAP 3), Invoices (3-Way Match), Payments, Returns (RTV), Debit Notes | `/purchase/*` | `purchase.ts` | 2,562 | **Live** | LCV uses `items.primaryUom` (BUG-004/005 fixed) |
| **Sales (O2C)** | Quick Bill (POS), Quotations, SO, Deliveries (FEFO GAP 5 + Catch-Weight GAP 6), Invoices, Receipts, Returns, Credit Notes | `/sales/*` | `sales.ts` | 2,770 | **Live** | Needs dedicated automated FEFO expiry-rejection test |
| **Inventory** | Stock Balance, Stock Ledger, Adjustments, Transfers | `/inventory/stock`, `/ledger`, `/adjustments`, `/transfers` | `inventory.ts` | 1,134 | **Live** | Hardcoded mock fallback rows removed; empty states & live batch alerts wired |
| **Inventory** | Batch Tracking (FEFO) | `/inventory/batches` | `inventory.ts` (`GET /batches`) | — | **Live** | Dedicated DB-backed view (`item_batches`), ordered by `expiry_date ASC NULLS LAST` |
| **Inventory** | Serial Number Tracking | `/inventory/serials` | `inventory.ts` (`GET /serials`) | — | **Live** | Dedicated DB-backed view (`item_serials`), warehouse & warranty traceability |
| **Manufacturing** | BOM/Formulas, Production Orders (Multi-Stage Routing), Subcontracting JWO (GAP 4), Process Batches, Work Centres | `/manufacturing/*` | `manufacturing.ts` | 1,241 | **Live** | JWO state machine fixed (BUG-001) |
| **Accounting** | Journal Vouchers, Project Accounting (GAP 8), Bank Reconciliation (GAP 10), Trial Balance, P&L, Balance Sheet, GL Ledger, AP/AR Aging, GST Reports | `/accounting/*` | `accounting.ts`, `reports.ts` | 935 / 729 | **Live** | Append-only double-entry in integer paise (`Dr == Cr`) |
| **Reports** | Purchase, Sales, Inventory, Manufacturing, Finance | `/reports/*` | `reports.ts`, `manufacturing.ts` | 729 | **Live** | `ManufacturingReport.tsx` powered by real `/api/manufacturing/*` endpoints |
| **Print Engine** | Printable PO, PR, GRN, Purchase Invoice, Quotation, SO, Sales Invoice | `/print/:docType/:id` | Module GET endpoints | — | **Live** | Browser print / Save as PDF |
| **Partner Portal (GAP 11)** | Vendor & Customer Self-Service Portal | `/portal/login`, `/portal/supplier`, `/portal/customer` | `portal.ts` (`/api/portal/*`) | 1,483 | **Live** | Isolated auth/cookies, COGS stripped, staging review queues only (never mutates SLE/GL) |
| **HR & Payroll** | Departments, Employees, Attendance, Leave, Pay Periods, Statutory Payslips (PF/ESI/PT/TDS) | `/payroll` | `payroll.ts` (`/api/payroll/*`) | — | **Live** | Balanced GL posting (`payroll.payslip`, `payroll.payment`); duplicate 409 guard |
| **Fixed Assets** | Categories, Capitalization, SLM/WDV Depreciation Runs, Disposal Gain/Loss | `/accounting/fixed-assets` | `fixed-assets.ts` (`/api/fixed-assets/*`) | — | **Live** | Balanced GL posting (`fixed_asset.*`); idempotent period run guard |

---

## 2. Schema-Only Modules

*None — both `payroll.ts` and `fixed-assets.ts` now have live API routes, balanced GL posting templates, React UI screens, and integration tests.*

---

## 3. Phase 3 Deferred Roadmap

| Gap | Capability | Status | Codebase Hooks Present |
|---|---|---|---|
| **GAP 9** | Direct E-Way Bill & E-Invoice NIC/GSP API | Deferred | `tax-engine.ts` payload builder + `MockIrpClient`; `ProductionIrpClient.cancelIrn` & `getByIrn` not implemented |
| **GAP 13** | AI Workflows (Invoice OCR, Anomaly Detection, NL Assistant) | Deferred | Cross-sell add-on |
| **GAP 14** | Standalone Offline Weighbridge & POS Sync App | Deferred | Needs idempotent `/api/sync/tickets` & API contract spec |

---

## 4. Known Technical Debt & Remaining Items

1. **Production IRP stubs (GAP 9):** `ProductionIrpClient.cancelIrn()` throws and `getByIrn()` returns `null` pending GSP API credentials.
2. **Large route files:** `sales.ts` (2,770 lines), `purchase.ts` (2,562 lines), `portal.ts` (1,483 lines) — keep edits surgical and well-scoped.
3. **CI/CD Quality Gate:** GitHub Actions workflow running `pnpm build` and `pnpm test:regression` not yet added.
4. **Custom Print Template Editor:** `/settings/print-templates` is a read-only index of the 7 live `/print/:docType/:id` layouts (optional future enhancement).

*(Resolved in Dec 2026: Ed25519 license signature verification implemented; `StockBalances.tsx` mock fallback removed; `tests/e2e/p2p`, `o2c`, `subcontracting` & FEFO expiry rejection tests added; `qa-skills/` linked into `.agents/skills/`; legacy `.rtf` files archived to `docs/archive/`.)*
