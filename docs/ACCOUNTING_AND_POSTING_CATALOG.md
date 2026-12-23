# Accounting & GL Posting Catalog

**Single Source of Truth** for Chart of Accounts codes and every automated double-entry posting template in Kairo ERP.  
All amounts are integer **paise** (`1 INR = 100 paise`). Every voucher strictly enforces $\sum \text{Debits} = \sum \text{Credits}$.

## 1. Key Chart of Accounts Codes (`packages/db/src/seeds/coa.ts`)

| Code | Account Name | Type | Normal | `postingCategory` |
|---|---|---|---|---|
| `1110` | Land | Asset | Dr | — |
| `1120` | Buildings | Asset | Dr | — |
| `1130` | Plant & Machinery | Asset | Dr | `fixed_assets` |
| `1140` | Vehicles | Asset | Dr | — |
| `1150` | Furniture & Fixtures | Asset | Dr | — |
| `1190` | Accumulated Depreciation | Asset (Contra) | Cr | `accumulated_depreciation` |
| `1310` | Raw Materials | Asset | Dr | `inventory_raw_material` |
| `1320` | Work in Progress | Asset | Dr | `inventory_wip` |
| `1325` | Semi-Finished Goods | Asset | Dr | `inventory_semi_finished` |
| `1330` | Finished Goods | Asset | Dr | `inventory_finished` |
| `1340` | Stores & Consumables | Asset | Dr | `inventory_stores` |
| `1350` | Scrap | Asset | Dr | `inventory_scrap` |
| `1410` | Debtors (Trade AR) | Asset | Dr | `accounts_receivable` |
| `1420` | Advance from Customers | Asset | Dr | `customer_advance` |
| `1510` | Cash in Hand | Asset | Dr | `cash` |
| `1520` | Bank Account | Asset | Dr | `bank` |
| `1611/1612/1613` | Input CGST / SGST / IGST | Asset | Dr | `input_cgst` / `input_sgst` / `input_igst` |
| `1620` | Advance to Suppliers | Asset | Dr | `supplier_advance` |
| `2310` | Creditors (Trade AP) | Liability | Cr | `accounts_payable` |
| `2411/2412/2413` | Output CGST / SGST / IGST | Liability | Cr | `output_cgst` / `output_sgst` / `output_igst` |
| `2420` | TDS Payable | Liability | Cr | — (resolved by code `2420`) |
| `2430` | Salaries Payable | Liability | Cr | `salary_payable` |
| `2440` | PF Payable | Liability | Cr | `pf_payable` |
| `2450` | ESI Payable | Liability | Cr | `esi_payable` |
| `2460` | Professional Tax Payable | Liability | Cr | `professional_tax_payable` |
| `2510` | GR/IR Clearing | Liability | Cr | `grn_clearing` |
| `2511` | GR/IR Tax Clearing | Liability | Cr | `grn_tax_clearing` |
| `2520` | Round-off Account | Liability | Cr | `round_off` |
| `3010` | Sales — Products | Revenue | Cr | `sales_revenue` |
| `3020` | Sales — Services | Revenue | Cr | `service_revenue` |
| `3030` | Sales Returns | Revenue (Contra) | Dr | — |
| `3040` | Other Income | Revenue | Cr | — (used for Asset Disposal Gain) |
| `4105` | Cost of Goods Sold (COGS) | Expense | Dr | `cogs` |
| `4110` | Raw Material Consumed | Expense | Dr | `raw_material_consumed` |
| `4210` | Factory Wages / Salary Expense | Expense | Dr | `salary_expense` |
| `4220` | Labour Absorption | Expense (Contra) | Cr | `labour_absorption` |
| `4230` | PF Employer Contribution | Expense | Dr | `pf_employer_contribution` |
| `4240` | ESI Employer Contribution | Expense | Dr | `esi_employer_contribution` |
| `4320` | Overhead Absorption | Expense (Contra) | Cr | `overhead_absorption` |
| `4400` | Purchases (Trading) | Expense | Dr | `purchases` |
| `4500` | Administrative Expenses | Expense | Dr | — (used for Asset Disposal Loss) |
| `4800` | Depreciation | Expense | Dr | `depreciation_expense` |
| `4900` | Inventory Adjustments | Expense | Dr | `stock_adjustment` |
| `4910` | Production Variance | Expense | Dr | `production_variance` |

## 2. Posting Templates Catalog

Registered in [posting-templates.ts](file:///Users/shyam18/SEGA/ERP/apps/api/src/services/posting-templates.ts), [plugins/sales.ts](file:///Users/shyam18/SEGA/ERP/apps/api/src/plugins/sales.ts), and [plugins/hr-payroll-assets.ts](file:///Users/shyam18/SEGA/ERP/apps/api/src/plugins/hr-payroll-assets.ts):

| Template Key | Trigger | Debit(s) | Credit(s) |
|---|---|---|---|
| `purchase.grn` | GRN approve | Inventory Asset (`1310`/`1340`) | `2510` GR/IR Clearing |
| `purchase.lcv` | LCV post | Inventory Asset (WAC delta) / COGS | Freight/Customs Clearing |
| `purchase.invoice` | Purchase Invoice approve | `2510` GR/IR + Input GST (`1611–1613`) | `2310` Trade AP (+ TDS) |
| `purchase.payment` | Purchase Payment approve | `2310` Trade AP | `1520` Bank / `1510` Cash |
| `purchase.return` | Purchase Return approve | `2510` GR/IR Clearing | Inventory Asset |
| `purchase.debit_note` | Debit Note approve | `2310` Trade AP | Purchase/Inventory + Input GST reversal |
| `sales.delivery` | Delivery Challan approve | `4105` COGS | `1330` Finished Goods (at WAC) |
| `sales.invoice` | Sales Invoice approve | `1410` Trade AR | `3010` Sales + Output GST (`2411–2413`) |
| `sales.payment` | Sales Receipt approve | `1520` Bank / `1510` Cash | `1410` Trade AR |
| `sales.return` | Sales Return approve | `1330` Finished Goods | `4105` COGS |
| `sales.credit_note` | Credit Note approve | Revenue / Sales Return + Output GST | `1410` Trade AR |
| `manufacturing.issue` | Issue RM to order | `1320` WIP | `1310` Raw Materials |
| `manufacturing.operation` | Complete routing op | `1320` WIP | `4220` Labour / `4320` Overhead Absorption |
| `manufacturing.receipt` | Receive FG from order | `1330` Finished / `1325` Semi-Finished | `1320` WIP |
| `manufacturing.close` | Close order variance | `4910` Variance / `1320` WIP | `1320` WIP / `4910` Variance |
| `manufacturing.subcon_issue` | Outward JWO challan | Subcontractor Virtual Location / WIP | `1310` Raw Materials |
| `manufacturing.subcon_receipt` | Inward JWO receipt | `1330` Finished Goods | `1320` WIP + `2310` Subcon Service AP |
| `stock.adjustment_in` / `out` / `scrap` / `inventory.adjustment` | Stock Adjustment approve | Inventory or `4900` Adjustment | `4900` Adjustment or Inventory |
| `payroll.payslip` | Payslip approve | `4210` Salary + `4230` ER PF + `4240` ER ESI | `2430` Net + `2440` PF + `2450` ESI + `2460` PT + `2420` TDS |
| `payroll.payment` | Payslip mark paid | `2430` Salaries Payable | `1520` Bank |
| `fixed_asset.capitalize` | Asset create (`postCapitalization=true`) | Category Asset COA (`1130`, etc.) | `1520` Bank or `2310` AP |
| `fixed_asset.depreciation` | Depreciation run | Category Expense COA (`4800`) | Category Accum. Depn (`1190`) |
| `fixed_asset.disposal` | Asset dispose / write-off | Accum. Depn + Bank + Loss (`4500`) | Asset Cost + Gain (`3040`) |

## 3. Reversal & Period Rules
- Posted `journal_entries` and `journal_entry_lines` are **immutable** — never deleted or edited.
- Corrections use `PostingEngine.reverse(tx, originalEntryId, postingDate, userId, remarks)`.
- Fiscal periods follow Indian FY (April = Period `1`, …, March = Period `12`) via `fiscalPeriod(date)`.
