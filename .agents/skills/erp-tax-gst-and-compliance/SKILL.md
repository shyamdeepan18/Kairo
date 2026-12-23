---
name: erp-tax-gst-and-compliance
description: Indian GST tax calculation rules, integer paise rounding, CGST/SGST vs IGST place-of-supply, GSTIN validation, reverse charge, ITC, TDS/TCS, e-invoice payload generation, and IRP client limitations in Kairo ERP. Use when touching tax codes, invoices, credit/debit notes, GST reports, or Phase 3 E-Invoice/E-Way Bill integration (GAP 9).
---

# Tax, GST & Compliance Guide

Use this skill whenever modifying pricing/tax calculation, invoices, debit/credit notes, GST reports, or preparing GAP 9 (direct NIC/GSP E-Invoice & E-Way Bill integration).

## 1. Core Files & Entry Points

- **Tax calculation & GSTIN/IRN utilities:** [tax-engine.ts](file:///Users/shyam18/SEGA/ERP/apps/api/src/services/tax-engine.ts)
- **IRP / E-Invoice client abstraction:** [irp-client.ts](file:///Users/shyam18/SEGA/ERP/apps/api/src/services/irp-client.ts)
- **Tax Fastify plugin wiring:** [tax.ts](file:///Users/shyam18/SEGA/ERP/apps/api/src/plugins/tax.ts)
- **GST schema & tax codes:** [tax.ts](file:///Users/shyam18/SEGA/ERP/packages/db/src/schema/tax.ts), seed [tax-codes.ts](file:///Users/shyam18/SEGA/ERP/packages/db/src/seeds/tax-codes.ts)
- **Frontend GST report & settings:** [GstReports.tsx](file:///Users/shyam18/SEGA/ERP/apps/web/src/pages/accounting/GstReports.tsx), [TaxCodes.tsx](file:///Users/shyam18/SEGA/ERP/apps/web/src/pages/settings/TaxCodes.tsx)

## 2. TaxEngine API (`app.taxEngine`)

Key methods in `TaxEngine` ([tax-engine.ts](file:///Users/shyam18/SEGA/ERP/apps/api/src/services/tax-engine.ts)):
- `compute(...)` — calculates line-level and header-level GST (`cgst`, `sgst`, `igst`, `cess`, `taxAmountPaise`, `totalAmountPaise`).
- `validateGstin(gstin)` — validates 15-char GSTIN format + check digit (`computeGstinCheckDigit`).
- `stateFromGstin(gstin)` / `stateName(stateCode)` — maps against `INDIAN_STATE_CODES`.
- `loadTaxCode(companyId, code)` — loads active company-scoped tax code.
- `computeIrn(...)` / `buildEInvoicePayload(opts)` — constructs NIC-format `EInvoicePayload`.
- `roundTax(amountPaise)` — internal integer-paise rounding helper.

## 3. Non-Negotiable Tax & Money Rules

1. **Integer Paise Only:** Never compute or store GST amounts as floating-point rupees. All tax, discount, net, TDS/TCS, and total amounts are stored in integer paise (`1 INR = 100 paise`).
2. **Place of Supply Drives Split:**
   - Intra-state (`supplierStateCode === placeOfSupply`) → split equally into **CGST + SGST**.
   - Inter-state (`supplierStateCode !== placeOfSupply`), import, or export/SEZ (with tax) → **IGST**.
   - Always persist `placeOfSupply` (2-char state code) and `hsnSacCode` on transaction headers/lines.
3. **GL Tax Equilibrium:** Every tax line added to an invoice, debit note, or credit note must map cleanly in `posting-templates.ts` (Input GST asset vs Output GST liability, RCM payable if `isReverseCharge = true`, TDS/TCS accounts) so $\sum \text{Debits} = \sum \text{Credits}$ exactly to the paise.
4. **Reverse Charge & ITC Eligibility:**
   - Purchase bills carry `isReverseCharge`, `itcEligible`, `supplierInvoiceNumber`, `supplierInvoiceDate`, and `supplierIrn` (mandatory metadata for ITC claims).
   - Never drop supplier invoice number/date validation on purchase invoices.
5. **Reversals Instead of Mutation:** Cancelled/adjusted tax invoices must flow through `sales.credit_note` or `purchase.debit_note` (never delete posted tax journal entries).

## 4. Current IRP / E-Invoice Status & Caveats (GAP 9)

Check [irp-client.ts](file:///Users/shyam18/SEGA/ERP/apps/api/src/services/irp-client.ts) before promising live e-invoicing:
- `createIrpClient()` defaults to `MockIrpClient` unless configured for production.
- `ProductionIrpClient.cancelIrn()` **throws** `'ProductionIrpClient.cancelIrn not implemented'`.
- `ProductionIrpClient.getByIrn()` is currently a stub returning `null`.
- Live E-Way Bill / E-Invoice NIC/GSP integration is **Phase 3 Deferred (GAP 9)**. Do not bypass or mock IRNs silently in production mode.

## 5. MSME Compliance Fields

- `suppliers` includes `msmeType` (`'micro' | 'small' | 'medium' | 'none'`) and `msmeRegNo` for Section 43B(h) aging/compliance reporting. Preserve these fields during supplier updates and reporting.

## 6. Verification Checklist

- [ ] Intra-state vs inter-state splits sum exactly to `taxAmountPaise` (no ±1 paisa drift).
- [ ] `netAmountPaise + taxAmountPaise (+ tcs - tds where applicable) === totalAmountPaise`.
- [ ] `POST` triggers balanced journal voucher (`DR == CR`).
- [ ] `validateGstin` rejects malformed GSTINs and wrong check digits.
