---
name: erp-security-and-multi-tenant-isolation
description: Mandatory security boundaries, multi-tenant context resolution, FK ownership validation, mass-assignment stripping, ERP vs external portal JWT isolation, RBAC/module-license guards, and safe error handling for Kairo ERP. Use when creating, modifying, or auditing any Fastify route, middleware, auth flow, or database query.
---

# Security & Multi-Tenant Isolation

Use this skill whenever writing or auditing backend routes, authentication code, portal endpoints, or database queries in Kairo ERP.

## 1. Two Strictly Isolated Auth Boundaries

| Boundary | Tables | Cookie | PreHandler | JWT `scope` |
|---|---|---|---|---|
| **Internal ERP Staff** | `users`, `sessions` | `refresh_token` | `app.authenticate` | `'erp'` (or absent on legacy tokens) |
| **External Vendors / Customers (GAP 11)** | `portal_users`, `portal_sessions` | `portal_refresh_token` (`path: '/api/portal/auth'`) | `app.authenticatePortal` | `'portal'` |

**Non-negotiable rules** ([auth.ts](file:///Users/shyam18/SEGA/ERP/apps/api/src/plugins/auth.ts)):
- `app.authenticate` **rejects** any JWT where `payload.scope === 'portal'` with HTTP `403`. Never remove or weaken this guard.
- `app.authenticatePortal` requires `payload.scope === 'portal'`, `companyId`, `partyId`, and `partyType ∈ {'supplier', 'customer'}`. It populates `request.portalUser`, **never** `request.user`.
- External portal endpoints must **never** accept `companyId`, `supplierId`, or `customerId` from query/body/params. Always read them from `request.portalUser`.
- Never expose internal cost/margin fields (`cogsRatePaise`, `cogsAmountPaise`, `valuationRatePaise`, `journalEntryId`, `createdBy`) on external portal responses.
- Disabling a portal user or resetting their password must delete their rows from `portal_sessions` immediately.

## 2. Trusted Tenant Context (Internal ERP)

Every business route must follow the preHandler order ([tenant-context.ts](file:///Users/shyam18/SEGA/ERP/apps/api/src/middleware/tenant-context.ts)):

```ts
{ preHandler: [app.authenticate, resolveTenantContext, authorize('module.resource.action')] }
```

- Read `const { companyId } = tenant(request);` — **never** trust `x-company-id` headers, URL params, query strings, or request body for tenant identity.
- System admins (`isSystemAdmin: true`) may bypass permission codes in `authorize()` and module gating in `requireModule()`, **but they are NOT exempt from `resolveTenantContext`** — they must select an explicit active company before reading/writing tenant data.
- For module toggles / blueprint switches, always call `licenseService.invalidate(companyId)` so Redis never serves stale access rules ([admin.ts](file:///Users/shyam18/SEGA/ERP/apps/api/src/routes/admin.ts)).

## 3. Query & Write Safety Helpers (`apps/api/src/db/`)

| Helper | File | Mandatory Usage |
|---|---|---|
| `byTenantId(table, id, companyId)` | [tenant-query.ts](file:///Users/shyam18/SEGA/ERP/apps/api/src/db/tenant-query.ts) | Every single-record `SELECT`/`UPDATE`/`DELETE` on a tenant-owned table |
| `inTenant(table, companyId)` | [tenant-query.ts](file:///Users/shyam18/SEGA/ERP/apps/api/src/db/tenant-query.ts) | Every list query on a tenant-owned table |
| `assertOwned(table, id, companyId, label, tx)` | [fk-ownership.ts](file:///Users/shyam18/SEGA/ERP/apps/api/src/db/fk-ownership.ts) | Optional or single FK passed by client (`plantId`, `warehouseId`, `parentId`, `poId`) |
| `assertOwnedOrGlobal(...)` | [fk-ownership.ts](file:///Users/shyam18/SEGA/ERP/apps/api/src/db/fk-ownership.ts) | References that may be global (`companyId IS NULL`, e.g., system roles) |
| `assertAllOwned(table, ids, companyId, label, tx)` | [fk-ownership.ts](file:///Users/shyam18/SEGA/ERP/apps/api/src/db/fk-ownership.ts) | Batched check for all line-item FKs (`itemId`, `taxCodeId`, etc.) |
| `stripServerOwned(request.body)` | [dto.ts](file:///Users/shyam18/SEGA/ERP/apps/api/src/db/dto.ts) | Before `.strict()` Zod parse on POST/PATCH — strips `id`, `companyId`, `createdBy`, `createdAt`, `updatedBy`, `updatedAt` |

For child tables without `companyId` (e.g., `journal_entry_lines`, `purchase_order_lines`, `sales_invoice_lines`), always scope through an `innerJoin` to the tenant-owned parent header and filter `parent.companyId = companyId`.

## 4. Permission & Maker-Checker Discipline

- Use `authorize(perm, { plantFrom, warehouseFrom, amountFrom, docType })` for operational routes; use `{ noScope: true }` only on configuration routes that administer the plant/warehouse itself ([authorize.ts](file:///Users/shyam18/SEGA/ERP/apps/api/src/middleware/authorize.ts)).
- Creators must not self-approve unless granted `system.bypass_sod`.
- Never expose `passwordHash`, `refreshToken`, JWT secrets, or raw Postgres stack traces in API responses.

## 5. Error Handling & Constraint Masking

- Global plugin [error-handler.ts](file:///Users/shyam18/SEGA/ERP/apps/api/src/plugins/error-handler.ts) translates Postgres codes (`23505` → 409, `23503` → 409, `23514` → 400, `23502` → 400, `22P02` → 400) into safe human-readable messages.
- When adding a new `UNIQUE` constraint, add its friendly message to `CONSTRAINT_MESSAGES` in `error-handler.ts`.

## 6. Known Open Security Item

- **License key signature verification:** [license-service.ts](file:///Users/shyam18/SEGA/ERP/apps/api/src/services/license-service.ts#L80-L89) still has an open `TODO` to verify `payload.signature` against the embedded public key. Complete this before commercial on-prem licensing enforcement.

## 7. Quick Security Audit Checklist (Run Before Merging)

- [ ] Route has `[app.authenticate, resolveTenantContext, authorize(...)]` (or `[app.authenticatePortal, requireParty(...)]` for portal).
- [ ] All single-row fetches use `byTenantId` or parent join with `companyId`.
- [ ] All inbound FK UUIDs validated via `assertOwned` / `assertAllOwned`.
- [ ] `stripServerOwned(request.body)` called before Zod parsing.
- [ ] Zero COGS / WAC / internal GL fields exposed on portal endpoints.
- [ ] Negative auth/isolation test added (401/403 cross-tenant and portal-vs-ERP).
