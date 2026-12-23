# On-Premise Deployment, Backup & Recovery Runbook

Target environment: **Windows Server with Docker Desktop / WSL2** using [docker-compose.yml](file:///Users/shyam18/SEGA/ERP/docker-compose.yml).

## 1. Initial Site Installation

1. Copy `.env.example` to `.env` in `ERP/`.
2. Set required secrets:
   - `POSTGRES_DB=erp_db`, `POSTGRES_USER=erp`, `POSTGRES_PASSWORD=<strong-secret>`
   - `JWT_SECRET=<64-char-random-hex>`
   - `LICENSE_PUBLIC_KEY="<ed25519-spki-pem-with-\n>"`
   - `CORS_ORIGIN=http://<server-ip-or-domain>`
   - `HTTP_PORT=80` (or `8080` if IIS uses port 80)
   - `TZ=Asia/Kolkata`
3. Start the stack:
   ```powershell
   docker compose up -d --build
   ```
4. Confirm `migrate` exits `0` and `api`, `web`, `postgres`, `redis` are `healthy`:
   ```powershell
   docker compose ps
   curl http://localhost/api/health
   ```
5. Bootstrap initial System Admin (if greenfield) and remove dev seed accounts before handoff.

## 2. Nightly Backup Verification

The `backup` container writes custom-format dumps nightly to `./backups/erp_YYYYMMDD_HHMMSS.dump` (14-day retention). Confirm backups exist and are non-zero:
```powershell
dir backups\*.dump
```

## 3. Restore Drill / Disaster Recovery

```bash
# 1. Stop API so no writes occur during restore
docker compose stop api

# 2. Restore into a verification database first
docker exec -i erp-postgres-1 createdb -U erp erp_restore_test
docker exec -i erp-postgres-1 pg_restore -U erp -d erp_restore_test --no-owner < backups/erp_YYYYMMDD_HHMMSS.dump

# 3. Sanity-check critical ledgers
docker exec -i erp-postgres-1 psql -U erp -d erp_restore_test -c "SELECT count(*) FROM journal_entries; SELECT count(*) FROM stock_ledger_entries;"

# 4. If swapping into production, rename or drop/recreate erp_db carefully and restart API
docker compose start api
```

## 4. Safe Application Upgrade

1. Trigger manual backup (`pg_dump -F c`) into `./backups/pre_upgrade_<date>.dump`.
2. Verify all new migrations in `packages/db/src/migrations/` are additive-only.
3. Run `docker compose up -d --build`.
4. Verify `/api/health` and run trial balance equilibrium SQL (`SUM(debit) - SUM(credit) = 0`).

## 5. Secret Rotation (`JWT_SECRET`)

1. Update `JWT_SECRET` in `.env`.
2. Recreate API container: `docker compose up -d api`.
3. All active internal and portal sessions are invalidated and must re-authenticate cleanly.
