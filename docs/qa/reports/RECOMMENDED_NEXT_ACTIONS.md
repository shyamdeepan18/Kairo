# Recommended Next Actions & QA Roadmap

## 1. Immediate Next Actions (Sprint Priority)

1. **Remediate BUG-001 (Subcontracting JWO Transition):** *(Completed & Verified)*
   - Registered `'manufacturing.job_work_order'`, `'manufacturing.bom'`, `'sales.return'`, and `'sales.credit_note'` in `ERP/apps/api/src/services/status-engine.ts`.
   - Verified passing in `tests/integration/api/subcontracting-api.spec.ts` (22/22 suite green).
2. **Expand UI Page Objects for Granular Form Filling:**
   - Expand `PurchaseOrdersPage.ts`, `GrnPage.ts`, `SalesOrdersPage.ts`, `DeliveriesPage.ts` to execute end-to-end multi-line form submission directly through the browser UI, complementing the existing high-speed API integration suites.
3. **Automate Landed Cost Voucher (LCV - GAP 3) Integration Test:** *(Completed & Verified)*
   - Covered in `tests/integration/api/extended-modules.spec.ts` (`4. Landed Cost Voucher (LCV) lifecycle & Valuation Roll-Up`).
4. **Automate Automated FEFO Batch Expiry Enforcement (GAP 5):**
   - Write test asserting rejection of expired batches during delivery approval.
5. **CI/CD Quality Gate Integration:**
   - Add `npm test` into GitHub Actions or GitLab CI pipeline so no pull request can merge if debit $\ne$ credit or if inventory movements fail.

