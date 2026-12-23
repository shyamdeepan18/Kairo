---
name: erp-production-deployment-and-ops
description: On-premise Windows Server (Docker Desktop / WSL2) production deployment, Dockerfile topology, environment secrets, Ed25519 offline licensing, nightly pg_dump backups, safe restore drills, and upgrade runbook for Kairo ERP. Use when preparing releases, customer installs, backups, or license keys.
---

# Production Deployment & Operations (`docker-compose.yml`)

## 1. Production Topology

[docker-compose.yml](file:///Users/shyam18/SEGA/ERP/docker-compose.yml) runs 6 services for on-premise Windows Server (Docker Desktop / WSL2):
- `postgres` (`postgres:16-alpine`, `pg_stat_statements`, persistent volume `postgres_data`)
- `redis` (`redis:7-alpine`, `--appendonly yes`, persistent volume `redis_data`)
- `migrate` (one-shot `apps/api/Dockerfile` target `migrate`, runs `DB_BOOTSTRAP=migrate` before API starts)
- `api` (Fastify runner, port `3000` internal only, depends on healthy `postgres`, `redis`, and completed `migrate`)
- `web` (Nginx serving built Vite SPA + `/api` reverse proxy, port `${HTTP_PORT:-80}:80`)
- `backup` (nightly `pg_dump -F c` to `./backups/erp_YYYYMMDD_HHMMSS.dump`, 14-day retention)

## 2. Mandatory Environment Secrets (`.env`)

- `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` (strong random value — required)
- `JWT_SECRET` (≥64 random chars — required; rotating logs out all sessions)
- `LICENSE_PUBLIC_KEY` (Ed25519 SPKI public key PEM, `\n`-escaped for single-line `.env` — **required in `NODE_ENV=production`** for offline license validation via [license-service.ts](file:///Users/shyam18/SEGA/ERP/apps/api/src/services/license-service.ts))
- `CORS_ORIGIN` (exact site URL, e.g., `http://erp.internal` or `https://erp.company.com`)
- `HTTP_PORT` (set `8080` if IIS owns port 80)
- `TZ` (`Asia/Kolkata`)

## 3. Safe Upgrade Procedure

1. Take an immediate pre-upgrade backup: `docker exec <pg> pg_dump -U erp -d erp_db -F c > backups/pre_upgrade_$(date +%Y%m%d_%H%M%S).dump`
2. Pull new code/image and verify migration files in `packages/db/src/migrations/` are additive-only.
3. Run `docker compose up -d --build` (one-shot `migrate` completes before `api` boots).
4. Run health checks: `curl http://localhost:${HTTP_PORT:-80}/api/health`.
5. Verify DB invariants (`Dr == Cr`, no null movement types).

## 4. Backup Restore Drill (Quarterly)

```bash
createdb -U erp erp_restore_test
pg_restore -U erp -d erp_restore_test --no-owner backups/erp_YYYYMMDD_HHMMSS.dump
# Verify row counts on journal_entries, stock_ledger_entries, companies
dropdb -U erp erp_restore_test
```

## 5. Offline Ed25519 License Key Issuance

Use `LicenseService.signKey(payload, privateKeyPem)` offline (keep the private key **off** customer servers!). Only `LICENSE_PUBLIC_KEY` ships to customer deployments. Unsigned or tampered blobs fail closed in production.
