# ADR-002: Append-Only Stock & General Ledgers

- **Status:** Accepted
- **Context:** Direct mutation of `quantity_on_hand` or editing posted journal lines destroys audit trails and breaks financial reconciliation.
- **Decision:** Inventory changes strictly insert into `stock_ledger_entries` via `StockLedgerService.post(tx, ...)` inside the same database transaction as the matching `PostingEngine.post(tx, ...)` journal entry. Corrections use reversal entries (`isReversal = true` / `PostingEngine.reverse()`), never deletions or in-place updates.
- **Consequences:** Every stock balance and financial statement is mathematically reproducible and auditable.
