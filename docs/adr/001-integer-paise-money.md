# ADR-001: Store All Money in Integer Paise

- **Status:** Accepted
- **Context:** Floating-point arithmetic introduces ±0.01 rounding drift across GST splits, weighted-average cost (WAC), payroll statutory deductions, and double-entry vouchers.
- **Decision:** Every monetary column in PostgreSQL uses `bigint('<name>_paise', { mode: 'number' })` (`1 INR = 100 paise`). Rounding occurs deterministically at computation boundaries via `Math.round`. Display formatting is centralized in `<AmountDisplay paise={...} />`.
- **Consequences:** Zero floating-point drift in Trial Balance (`SUM(debit) - SUM(credit) === 0 paise`) and avoids 32-bit `integer` overflow (~₹2.14 Cr ceiling).
