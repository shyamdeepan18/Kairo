# Security Architecture & Threat Model

## 1. Trust Boundaries

1. **Public Internet / Browser → Nginx / Vite Proxy → Fastify API**
2. **Internal ERP Staff (`scope: 'erp'`)** vs **External Vendors & Customers (`scope: 'portal'`)**
3. **Tenant A (`companyId = A`)** vs **Tenant B (`companyId = B`)**
4. **System Admin (`isSystemAdmin: true`)** vs **Company-scoped Users**
5. **Offline Customer Site License (`LICENSE_PUBLIC_KEY` Ed25519)**

## 2. Mitigations Implemented

| Threat | Mitigation | Location |
|---|---|---|
| Portal token accessing internal ERP APIs | `app.authenticate` explicitly returns `403` when `payload.scope === 'portal'` | `apps/api/src/plugins/auth.ts` |
| Supplier reading Customer portal data (or vice versa) | `requireParty('supplier' \| 'customer')` checks verified JWT `partyType` | `apps/api/src/routes/portal.ts` |
| External partner reading internal COGS / WAC / margins | Explicit `.select({...})` field projections strip `cogsRatePaise`, `cogsAmountPaise`, `journalEntryId`, `createdBy` | `apps/api/src/routes/portal.ts` |
| External partner mutating inventory or GL | ASNs, invoice uploads, and payment claims write strictly to staging tables (`portal_*`) | `packages/db/src/schema/portal.ts` |
| Cross-tenant IDOR (`?companyId=other`) | `resolveTenantContext` reads exclusively from signed JWT `activeCompanyId`; `byTenantId` / `inTenant` enforce `companyId` | `apps/api/src/middleware/tenant-context.ts`, `db/tenant-query.ts` |
| Cross-tenant foreign-key injection | `assertOwned` / `assertOwnedOrGlobal` / `assertAllOwned` verify referenced UUIDs belong to active tenant | `apps/api/src/db/fk-ownership.ts` |
| Mass-assignment (`createdBy`, `companyId`, `id`) | `stripServerOwned(request.body)` runs before Zod `.strict()` parsing | `apps/api/src/db/dto.ts` |
| Raw Postgres error / schema leakage | Global error handler translates `23505`, `23503`, `23514`, `23502`, `22P02` into safe HTTP 400/409 responses | `apps/api/src/plugins/error-handler.ts` |
| Stale disabled portal sessions | Disabling or resetting a portal user deletes all rows in `portal_sessions` | `apps/api/src/routes/portal.ts` |
| Stale module-license cache | `licenseService.invalidate(companyId)` called on module toggles & blueprint apply | `apps/api/src/routes/admin.ts` |
| Forged/tampered offline license key | Ed25519 signature verification via `node:crypto` fails closed in production (`LICENSE_PUBLIC_KEY`) | `apps/api/src/services/license-service.ts` |
| Timing attack on login | Constant-time Argon2 verify executed even when email is absent | `auth.ts`, `portal.ts` |

## 3. Pre-Production Customer Deployment Checklist

- [ ] Strong random `POSTGRES_PASSWORD` and `JWT_SECRET` (≥64 chars) set in `.env`.
- [ ] `NODE_ENV=production` and Ed25519 `LICENSE_PUBLIC_KEY` configured (keep private key offline).
- [ ] `CORS_ORIGIN` pinned to exact production origin (never `*`).
- [ ] Dev/test accounts removed via `apps/api/src/seeds/delete-dev-accounts.ts`.
- [ ] HTTPS terminated via reverse proxy (Nginx / IIS / Caddy) so `secure: true` cookies transmit safely.
- [ ] Backups encrypted at rest and quarterly `pg_restore` drill verified.
