# Khusi Mobile Accessories Shop — Inventory, Billing & Customer Ledger ERP

A production-grade, self-hostable Retail + Wholesale Inventory, GST Billing, and Udhaar Khata ERP PWA built for **Khusi Mobile Accessories Shop**.

## Core Capabilities
- **Item Master & Variants**: Manage brands, phone models, categories, colours, quality grades, SKUs, barcodes, HSN codes, GST %, retail/wholesale/bulk pricing, rack locations, and barcode label PDFs.
- **Append-Only Stock Ledger & Realtime Sync**: Transactional `FOR UPDATE` row-locked stock movements (`PURCHASE_IN`, `SALE_OUT`, `SALE_RETURN_IN`, `PURCHASE_RETURN_OUT`, `DAMAGE_OUT`, `MANUAL_ADJUSTMENT`, `OPENING_STOCK`) with PostgreSQL `LISTEN/NOTIFY` + SSE live updates across open devices.
- **Fast <30s POS Billing & Offline Queue**: Barcode scanner support (`F2`), automatic retail/wholesale/bulk/customer-specific pricing, exact integer-paise + `decimal.js` CGST/SGST/IGST calculations, FY-safe sequential invoice numbers, GST Invoice PDFs, and IndexedDB offline billing queue with idempotent sync & stock-conflict detection.
- **Customer Udhaar Khata & UPI Verification**: Running ledger balances, credit limits, ageing (`0-7`, `8-30`, `30+` days), Ledger PDF statements, UPI QR deep links, and 2-step UTR verification (`PENDING_VERIFICATION` -> `VERIFIED`).
- **Configurable Idempotent Late-Fee Engine**: Conservative default policy (`0.05%/day` simple, `7-day` grace period, `10%` cap) with `node-cron` daily scheduling and unique period locks.
- **Bulk Excel/CSV Stock Import**: Downloadable `.xlsx`/`.csv` templates, column mapping, duplicate SKU/barcode detection, preview, transactional commit, and row-level error reports.
- **RBAC & Customer Portal**: `OWNER`, `STAFF`, `ACCOUNTANT`, and isolated `CUSTOMER` portal role; staff are restricted from viewing purchase costs or profit reports.

## Quick Start (Local Development / Windows & Linux)

On Windows with PostgreSQL 18 installed (no Docker required), run the one-command launcher:
```powershell
.\scripts\start-app.ps1
```

Or run step-by-step:
```bash
# 1. Copy environment template
cp .env.example .env

# 2. Install dependencies
pnpm install

# 3. Start local PostgreSQL on port 5433 (Windows)
.\scripts\start-local-db.ps1

# 4. Generate Prisma client, apply migrations & seed demo data
pnpm exec prisma generate
pnpm exec prisma migrate deploy
pnpm run prisma:seed

# 5. Build and start production server
pnpm run build
pnpm run start
```

## Quick Start (Docker Compose)

```bash
cp .env.example .env
docker compose up -d --build
docker compose exec app pnpm run prisma:seed
```

## Verification Commands
```bash
pnpm run typecheck
pnpm run lint
pnpm run test:unit
pnpm run test:integration
pnpm run test:e2e
```

## Documentation Index
- [`docs/01-requirements.md`](docs/01-requirements.md) — Requirements Specification
- [`docs/02-design.md`](docs/02-design.md) — Architecture, DB Schema & Security Design
- [`docs/03-ux.md`](docs/03-ux.md) — UI/UX & Critical Workflows
- [`docs/04-traceability.md`](docs/04-traceability.md) — Requirement Traceability Matrix
- [`docs/05-test-plan.md`](docs/05-test-plan.md) — Test Plan
- [`docs/06-defects.md`](docs/06-defects.md) — Defect Log
- [`docs/07-test-report.md`](docs/07-test-report.md) — Test Execution Report
- [`docs/08-deployment.md`](docs/08-deployment.md) — Production Deployment & Backup/Restore Guide
- [`docs/09-user-guide.md`](docs/09-user-guide.md) — Shop Staff & Billing User Guide (Hinglish)
- [`docs/10-admin-guide.md`](docs/10-admin-guide.md) — Owner & Admin Maintenance Guide (Hinglish)
- [`docs/11-api.md`](docs/11-api.md) — API Reference
- [`docs/12-upgrade-roadmap.md`](docs/12-upgrade-roadmap.md) — Paid Upgrade Roadmap
- [`docs/FINAL-RELEASE-REPORT.md`](docs/FINAL-RELEASE-REPORT.md) — Final Release & Verification Report
