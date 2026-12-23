---
name: erp-frontend-patterns-and-design-system
description: Frontend architecture, Tailwind v4 + Ant Design 5 dual-theme rules, Axios client isolation, AmountDisplay paise formatting, permissions, unsaved-change guards, and print patterns for Kairo ERP (apps/web). Use when building or editing React pages, modals, or shared components.
---

# Frontend Patterns & Design System (`apps/web`)

## 1. Visual & Theme Rules (Mandatory — from `.agents/AGENTS.md`)

- Use **Tailwind CSS utility classes** for layout, spacing, typography, cards, and interactive controls.
- **Never build light-mode-only UI.** Every color utility must have a `dark:` counterpart (e.g., `bg-white dark:bg-slate-900`, `text-slate-900 dark:text-white`, `border-slate-200 dark:border-slate-700`).
- Prefer **Lucide icons** (`lucide-react`) for consistent crisp iconography.
- Use segmented pill controls (`bg-slate-200/70 dark:bg-slate-800/80 rounded-xl`) over plain switches where switching views/modes.
- Ant Design 5 `<Table>`, `<Modal>`, `<Tag>`, `<Select>`, `<message>` remain allowed for dense data grids and dialogs, wrapped inside Tailwind dual-theme containers.

## 2. API Clients (Never Mix!)

| Client | File | Auth Store | Used By |
|---|---|---|---|
| `api` | [client.ts](file:///Users/shyam18/SEGA/ERP/apps/web/src/api/client.ts) | `useAuthStore` | All internal ERP routes (`/dashboard`, `/masters`, `/purchase`, `/sales`, `/inventory`, `/manufacturing`, `/accounting`, `/payroll`, `/reports`, `/settings`, `/admin`) |
| `portalHttp` | [portal.ts](file:///Users/shyam18/SEGA/ERP/apps/web/src/api/portal.ts) | `usePortalAuthStore` | **Only** external `/portal/*` pages (`PortalLogin`, `SupplierPortal`, `CustomerPortal`) |

- **Never prepend `/api`** when calling `api.get('/inventory/batches')` — `baseURL: '/api'` already applies it.
- On `409 tenant_context_required`, `api` automatically redirects to `/select-company`.

## 3. Shared Components & Hooks

- **Money display:** Always render integer paise with `<AmountDisplay paise={...} />` (`src/components/shared/AmountDisplay.tsx`). Never divide by 100 manually in random tables when `AmountDisplay` is available.
- **Dynamic Custom Fields (L2):** `<DynamicCustomFields />` binds to JSONB `custom_data` on PO, GRN, Bill, SO, and DC.
- **Unsaved edits guard:** `useUnsavedChanges` (`src/hooks/useUnsavedChanges.ts`) before switching tabs or closing forms.
- **Permissions:** `usePermissionStore` — gate nav links via `perms: [...]` in [AppShell.tsx](file:///Users/shyam18/SEGA/ERP/apps/web/src/layouts/AppShell.tsx) and gate sensitive fields like cost via `hasPermission('field.purchase_cost.view')`.
- **Workspace Shell:** `WorkspaceTabs`, `CommandPalette`, `SwipeToCloseLogo`, `ChangePasswordModal`, `AccessDenied`.
- **Printing:** Standard print route `/print/:docType/:id` ([PrintDocument.tsx](file:///Users/shyam18/SEGA/ERP/apps/web/src/pages/print/PrintDocument.tsx)); use `.no-print` class on headers/action bars for inline `window.print()` pages (e.g., Partner Portal statements).

## 4. Zero-Mock Data Rule

- Never leave hardcoded fallback sample rows when an API returns `[]`. Render an honest empty state (`locale={{ emptyText: '...' }}` or empty table row).
- Every sidebar entry in `AppShell.tsx` must match a real `<Route>` in `App.tsx` or its module `*Routes.tsx` — zero 404s or `PlaceholderPage` stubs.
