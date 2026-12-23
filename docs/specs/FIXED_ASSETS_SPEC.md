# Fixed Assets Module Specification (`fixed-assets.ts`)

**Status:** Implementing (Schema & COA/Permissions already seeded)  
**Schema:** [packages/db/src/schema/fixed-assets.ts](file:///Users/shyam18/SEGA/ERP/packages/db/src/schema/fixed-assets.ts)  
**Permissions:** `accounting.asset.*`, `accounting.assetcategory.*`, `accounting.depreciation.*` (pre-seeded in `packages/db/src/seeds/permissions.ts`)

---

## 1. Domain Scope

Full lifecycle management of capital assets: Category Master → Asset Capitalization → Monthly/Period Depreciation Runs (SLM & WDV) → Asset Disposal / Write-off with exact Gain/Loss GL posting.

## 2. Core Entities & API Prefix (`/api/fixed-assets`)

| Entity | Table | Operations |
|---|---|---|
| Asset Categories | `asset_categories` | List, Create, Update (maps asset, accumulated depreciation, and depreciation expense COA accounts) |
| Fixed Assets | `fixed_assets` | List, Get Detail (with schedules), Create (capitalizes asset), Update metadata |
| Depreciation Schedules | `depreciation_schedules` | Preview/Run depreciation for a period (`periodStart`..`periodEnd`), Posts GL atomically |
| Disposal / Write-off | `fixed_assets` | Dispose or write off an active asset with full reversal + gain/loss GL entry |

## 3. Depreciation Math (Integer Paise — Zero Floats)

Let `depreciableBase = originalCostPaise - salvageValuePaise`, `remainingDepreciable = currentBookValuePaise - salvageValuePaise`.
If `remainingDepreciable <= 0`, depreciation = `0`.

- **SLM (Straight Line Method):**
  - If `usefulLifeMonths > 0`: `monthly = Math.round(depreciableBase / usefulLifeMonths)`.
  - Else using annual rate: `monthly = Math.round((depreciableBase * annualRatePercent) / 100 / 12)`.
- **WDV (Written Down Value):**
  - `monthly = Math.round((currentBookValuePaise * annualRatePercent) / 100 / 12)`.
- **Floor clamp:** `depn = Math.min(monthly, remainingDepreciable)` so book value never drops below `salvageValuePaise`.
- **Idempotency guard:** Prevent duplicate depreciation runs for overlapping `(assetId, periodStart, periodEnd)` rows already marked `posted`.

## 4. GL Posting Entries (Strict Double-Entry $\sum \text{Dr} = \sum \text{Cr}$)

### Capitalization (`fixed_asset.capitalize`, optional when `postCapitalization = true` on create)
- **DR** Category `assetCoaAccountId` (e.g. `1130` Plant & Machinery) = `originalCostPaise`
- **CR** `1520` Bank / `2310` Creditors (configurable clearing/source account) = `originalCostPaise`

### Depreciation Run (`fixed_asset.depreciation`)
- **DR** Category `depnExpenseCoaAccountId` (e.g. `4800` Depreciation) = `depreciationAmountPaise`
- **CR** Category `accumDepnCoaAccountId` (e.g. `1190` Accumulated Depreciation) = `depreciationAmountPaise`

### Disposal / Write-off (`fixed_asset.disposal`)
Let `proceeds = disposalAmountPaise` (0 for write-off), `accum = accumulatedDepreciationPaise`, `cost = originalCostPaise`, `bookValue = cost - accum`, `gainOrLoss = proceeds - bookValue`.
- **DR** Category `accumDepnCoaAccountId` = `accum` (if > 0)
- **DR** `1520` Bank Account = `proceeds` (if > 0)
- If `gainOrLoss > 0`: **CR** `3040` Other Income (Profit on Asset Disposal) = `gainOrLoss`
- If `gainOrLoss < 0`: **DR** `4500` Administrative Expenses / Loss on Disposal = `Math.abs(gainOrLoss)`
- **CR** Category `assetCoaAccountId` = `cost`

*(Balance proof: `accum + proceeds + max(0, -gainOrLoss) === cost + max(0, gainOrLoss)` — exact to 0 paise!)*

## 5. Invariants

- All runs execute in a single DB transaction (`Validate → Lock row → Compute → Insert JE + Lines → Update asset / insert schedule → Commit`).
- Never delete or edit posted journal entries or posted depreciation schedules.
- Strictly tenant-scoped (`companyId`) with `assertOwned` on category/COA/plant/invoice FKs.
