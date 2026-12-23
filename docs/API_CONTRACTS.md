# Kairo ERP — REST API Route Index

All endpoints sit behind `/api` (Vite reverse proxy in dev, Nginx in production).  
- **Internal Auth:** `Authorization: Bearer <erp-jwt>` + httpOnly `refresh_token` cookie (`resolveTenantContext` derives `companyId`).  
- **Portal Auth (GAP 11):** `Authorization: Bearer <portal-jwt>` + httpOnly `portal_refresh_token` cookie (`authenticatePortal`).

| Prefix | Source File | Auth Boundary | Key Endpoints |
|---|---|---|---|
| `/api/health` | `index.ts` | Public | `GET /health`, `GET /api/health` |
| `/api/auth` | `routes/auth.ts` | Public / ERP | `POST /login`, `/refresh`, `/logout`, `/select-context`, `GET /context-options`, `/me` |
| `/api/companies` | `routes/companies.ts` | ERP | Company & plant selector endpoints |
| `/api/settings` | `routes/settings.ts` | ERP | Company, plants/warehouses, users, roles, approval limits, number series, COA, tax codes, custom fields |
| `/api/masters` | `routes/masters.ts` | ERP | `/:companyId/suppliers`, `/customers`, `/items`, `/item-groups`, `/uom` |
| `/api/purchase` | `routes/purchase.ts` | ERP | Requisitions, blanket POs, POs, GRNs, LCVs, invoices (3-way match), payments, returns, debit notes |
| `/api/sales` | `routes/sales.ts` | ERP | Quick invoice, quotations, SOs, deliveries, `GET /fefo-recommendations`, invoices, receipts, returns, credit notes |
| `/api/inventory` | `routes/inventory.ts` | ERP | `GET /stock-balances`, `/stock-ledger`, `/batches`, `/serials`, `/items/:itemId/batches`, adjustments, transfers |
| `/api/manufacturing` | `routes/manufacturing.ts` | ERP | Work centers, formulas/BOMs, orders (+ `/issue`, `/receive`, `/close`, `/operations/:seq/complete`), job work orders/challans/receipts |
| `/api/accounting` | `routes/accounting.ts` | ERP | Journal vouchers, projects (GAP 8), bank reconciliation (GAP 10), trial balance, P&L, balance sheet, aging, GST |
| `/api/payroll` | `routes/payroll.ts` | ERP | Departments, employees, attendance, leave types/requests (+ `/approve`, `/reject`), salary components/structures, pay periods (+ `/generate-payslips`), payslips (+ `/approve`, `/pay`) |
| `/api/fixed-assets` | `routes/fixed-assets.ts` | ERP | Categories, assets (+ `/dispose`), depreciation schedules, `POST /depreciation/run` |
| `/api/reports` | `routes/reports.ts` | ERP | Stock ledger, general ledger, P&L, balance sheet, AR/AP aging, sales/purchase, sales profitability, party ledger, dashboard KPIs |
| `/api/notifications` | `routes/notifications.ts` | ERP | In-app alerts & approvals |
| `/api/governance` | `routes/governance.ts` | ERP | Approval workflows & licensing (Ed25519 offline validation) |
| `/api/admin` | `routes/admin.ts` | System Admin | Tenants, users, roles, industry blueprints, stock adjustment overrides, diagnostics |
| `/api/portal/auth` | `routes/portal.ts` | Public / Portal | `POST /login`, `/refresh`, `/logout`, `GET /me` |
| `/api/portal/supplier` | `routes/portal.ts` | Portal (`supplier`) | `/dashboard`, `/purchase-orders`, `/asns`, `/invoices`, `/invoice-submissions`, `/payments`, `/statement` |
| `/api/portal/customer` | `routes/portal.ts` | Portal (`customer`) | `/dashboard`, `/orders`, `/deliveries`, `/invoices`, `/receipts`, `/payment-claims`, `/statement` |
| `/api/portal/admin` | `routes/portal.ts` | ERP (`settings.company.view`) | `/users`, `/asns` (+ `/review`), `/invoice-submissions` (+ `/review`), `/payment-claims` (+ `/review`) |
