# ADR-003: Isolated External Portal Auth & Staging Review Queues

- **Status:** Accepted
- **Context:** GAP 11 introduces external vendor and customer logins. Reusing internal `users` or letting external requests write directly to ERP ledgers creates severe IDOR and accounting risk.
- **Decision:** External accounts live in `portal_users`/`portal_sessions` with a distinct `portal_refresh_token` cookie and `scope: 'portal'` JWT. `app.authenticate` rejects portal tokens (403). External submissions (ASNs, invoice refs, payment claims) write strictly to staging tables (`portal_*`) for internal staff review before posting via standard ERP workflows.
- **Consequences:** Zero portal-to-ERP privilege escalation, zero unverified inventory/GL postings, and clean multi-company email disambiguation.
