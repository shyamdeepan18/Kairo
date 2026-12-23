---
name: erp-portal-and-external-apis
description: Architecture, auth isolation, staging review queues, multi-company email disambiguation, and UI conventions for Kairo ERP's GAP 11 Vendor & Customer Self-Service Portal (/api/portal/*, /portal/*, /settings/portal-users). Use when extending the partner portal or designing external-facing APIs.
---

# Partner Portal & External APIs (GAP 11)

Use this skill whenever extending the Vendor & Customer Self-Service Portal or adding any external-facing API (e.g., third-party integrations or GAP 14 offline sync).

## 1. Key Files

- **DB Schema & Migration:** [portal.ts](file:///Users/shyam18/SEGA/ERP/packages/db/src/schema/portal.ts), [0013_portal_self_service.sql](file:///Users/shyam18/SEGA/ERP/packages/db/src/migrations/0013_portal_self_service.sql)
- **Backend Route Plugin:** [portal.ts](file:///Users/shyam18/SEGA/ERP/apps/api/src/routes/portal.ts) (mounted at `/api/portal`)
- **Auth Decorators & Types:** [auth.ts](file:///Users/shyam18/SEGA/ERP/apps/api/src/plugins/auth.ts), [fastify.d.ts](file:///Users/shyam18/SEGA/ERP/apps/api/src/types/fastify.d.ts)
- **Frontend Auth & API Clients:** [portalAuth.ts](file:///Users/shyam18/SEGA/ERP/apps/web/src/store/portalAuth.ts), [api/portal.ts](file:///Users/shyam18/SEGA/ERP/apps/web/src/api/portal.ts)
- **Frontend Pages:**
  - External (outside `AppShell`): [PortalLogin.tsx](file:///Users/shyam18/SEGA/ERP/apps/web/src/pages/portal/PortalLogin.tsx), [SupplierPortal.tsx](file:///Users/shyam18/SEGA/ERP/apps/web/src/pages/portal/SupplierPortal.tsx), [CustomerPortal.tsx](file:///Users/shyam18/SEGA/ERP/apps/web/src/pages/portal/CustomerPortal.tsx)
  - Internal ERP Admin: [PortalManagement.tsx](file:///Users/shyam18/SEGA/ERP/apps/web/src/pages/settings/PortalManagement.tsx) (`/settings/portal-users`)
- **Integration & Isolation Test:** [portal-and-inventory.spec.ts](file:///Users/shyam18/SEGA/ERP/tests/integration/api/portal-and-inventory.spec.ts)

## 2. Core Design Invariants

1. **Staging Review Queues Only:** External submissions **never** write directly to `stock_ledger_entries`, `stock_balances`, `journal_entries`, `goods_receipt_notes`, `purchase_invoices`, or `sales_receipts`:
   - Supplier ASNs → `portal_asns` / `portal_asn_lines` (`submitted` → `acknowledged` / `received` / `rejected`)
   - Supplier invoice metadata → `portal_invoice_submissions` (`pending_review` → `accepted` / `rejected`)
   - Customer payment claims → `portal_payment_claims` (`pending_verification` → `verified` / `rejected`)
   Internal staff verifies these and posts actual inventory/GL documents using standard ERP workflows.
2. **Strict Session & Cookie Isolation:**
   - External portal uses `portal_users` + `portal_sessions` + `portal_refresh_token` cookie (`path: '/api/portal/auth'`).
   - Portal frontend uses `portalHttp` (separate Axios instance) and `usePortalAuthStore` (separate Zustand store) — never import `api` or `useAuthStore` in `/portal/*` pages.
3. **Multi-Company Email Disambiguation:**
   - `UNIQUE (company_id, email)` allows the same partner email across multiple companies.
   - `POST /api/portal/auth/login` returns `409 company_selection_required` with `{ companies: [...] }` when multiple active accounts match email+password and no `companyId` is provided.
4. **Explicit Field Projections:** Always `.select({ ... })` explicitly on external endpoints. Never return `cogsRatePaise`, `cogsAmountPaise`, `valuationRatePaise`, `journalEntryId`, `createdBy`, or internal remarks.
5. **Audit Trail Preservation:** Do not delete `portal_users` rows with submitted documents (enforced via `ON DELETE restrict`). Disable accounts via `isActive: false`, which also revokes `portal_sessions`.

## 3. Rules When Extending

- Verify every child document reference (`poId`, `poLineId`, `salesInvoiceId`) belongs to **both** `portalUser.companyId` **and** `portalUser.partyId`.
- Enforce remaining-quantity checks on ASNs (`shippedQty <= orderedQty - receivedQty`).
- Add a negative isolation assertion to [portal-and-inventory.spec.ts](file:///Users/shyam18/SEGA/ERP/tests/integration/api/portal-and-inventory.spec.ts) for every new portal endpoint (portal token rejected on internal route, wrong `partyType` rejected 403).
