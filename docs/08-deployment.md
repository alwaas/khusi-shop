# 08 – Production Deployment, HTTPS & Backup Guide

## 1. Prerequisites
- Linux VPS (Ubuntu 22.04/24.04, 2 vCPU, 2–4 GB RAM) or local Windows/Linux PC with **Docker Engine + Docker Compose v2**.
- Domain name pointed to your server IP (e.g. `erp.khusishop.in`) for automatic free **Let's Encrypt HTTPS** via Caddy.

## 2. Production Environment Setup
1. Copy `.env.example` to `.env` and set strong secrets:
   ```bash
   POSTGRES_USER=khusi_prod
   POSTGRES_PASSWORD=<strong-32-char-random-password>
   POSTGRES_DB=khusi_erp
   SESSION_SECRET=<strong-64-char-hex-secret>
   APP_URL=https://erp.khusishop.in
   DOMAIN=erp.khusishop.in
   ENABLE_CRON_SCHEDULER=true
   BACKUP_RETENTION_DAYS=14
   ```
2. Start the production stack (`postgres`, `app`, `caddy`, `backup`):
   ```bash
   docker compose -f docker-compose.prod.yml up -d --build
   ```
3. Verify health check:
   ```bash
   curl -fsS https://erp.khusishop.in/api/health
   ```
4. Seed initial roles/settings (only once on fresh DB, then immediately rotate demo passwords):
   ```bash
   docker compose -f docker-compose.prod.yml exec app pnpm run prisma:seed
   ```

## 3. Automated Backups & Retention
- The `backup` service runs `scripts/backup.sh` every 24 hours, writing compressed custom-format PostgreSQL dumps (`khusi_erp_YYYYMMDD_HHMMSS.dump`) into `./backups/` and pruning backups older than `BACKUP_RETENTION_DAYS` (default 14 days).
- On Windows standalone PostgreSQL hosts, run:
  ```powershell
  .\scripts\backup.ps1 -PgPort 5433 -DbName khusi_erp
  ```

## 4. Backup Verification & Restore Procedure
> **Rule:** Never assume a backup works until restored into a separate database.

Linux / Docker:
```bash
docker compose -f docker-compose.prod.yml exec postgres \
  /bin/sh -c "pg_restore --no-owner --no-acl -d khusi_erp_restore_verify /backups/<file>.dump"
```
Windows PowerShell:
```powershell
.\scripts\restore.ps1 -DumpFile .\backups\khusi_erp_YYYYMMDD_HHMMSS.dump -TargetDb khusi_erp_restore_verify
```

## 5. Monitoring & Logs
- **Health Endpoint:** `GET /api/health` checks database connectivity (`200 ok` / `503 degraded`).
- **Uptime Kuma (Free):** Point an HTTP(s) monitor at `https://erp.khusishop.in/api/health` every 60s.
- **Log Rotation:** `docker-compose.prod.yml` limits JSON container logs to `10m × 5 files` per service.
- **Database Migration Upgrade:**
  ```bash
  git pull origin main
  docker compose -f docker-compose.prod.yml up -d --build
  ```
  `Dockerfile` automatically executes `npx prisma migrate deploy` before starting Node.js.

## 6. Optional Native Android APK (Capacitor Wrapper)
1. Update `CAPACITOR_SERVER_URL` (defaults to `http://192.168.1.9:3000` in `capacitor.config.ts`) to your shop's local LAN or HTTPS ERP URL.
2. Install Capacitor tooling locally when ready to build the Android APK:
   ```bash
   npm install -D @capacitor/cli @capacitor/core
   npx cap add android
   npx cap sync android
   npx cap open android
   ```
