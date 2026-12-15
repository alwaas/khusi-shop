# 13 – Maintenance Procedures & Shop UAT Checklist

## 1. Monthly Maintenance Checklist
- [ ] Run `.\scripts\backup.ps1` (or verify `./backups/khusi_erp_*.dump` on Linux Docker) and test restore into `khusi_erp_restore_verify`.
- [ ] Review `/admin` -> **Audit Logs** for unusual logins, stock adjustments, or rejected UPI references.
- [ ] Verify stock & customer ledger reconciliation (`0` mismatches).
- [ ] Review `/inventory?tab=low-stock` and dead-stock report (`/reports`).
- [ ] Run `pnpm audit --prod --audit-level=high` and apply security updates.
- [ ] Check disk space for PostgreSQL volume and `./backups/` retention cleanup.

## 2. Dependency Update & Database Migration Procedure
1. Back up PostgreSQL before updating (`./scripts/backup.sh` or `.\scripts\backup.ps1`).
2. Pull latest release tag / update packages and run `pnpm run typecheck && pnpm run lint && pnpm run test:unit && pnpm run test:integration`.
3. Apply migrations safely: `pnpm exec prisma migrate deploy`.
4. Verify `/api/health` returns `200 OK` (`database: "connected"`).

## 3. Shop Owner & Staff UAT Checklist
- [ ] Owner logs in, verifies Shop Name, GSTIN, Address, UPI VPA, and conservative Late-Fee Rule (`0.05%/day`, 7d grace, 10% cap).
- [ ] Staff logs in and confirms **Purchase Cost** and **Gross Profit** are NOT visible.
- [ ] Staff scans/searches an accessory and completes a retail Cash bill in under 30 seconds.
- [ ] Staff creates a Wholesale bill with partial payment and due date; Invoice PDF downloads with UPI QR and late-fee notice.
- [ ] Second open browser session sees stock quantity update automatically within 1–2 seconds.
- [ ] Owner imports a sample Excel/CSV stock sheet after reviewing Preview.
- [ ] Customer logs into `/portal`, views only their own invoices/balance, and submits a test UPI UTR (`PENDING_VERIFICATION`).
- [ ] Accountant/Owner verifies the UTR in `/payments` and confirms customer Khata balance reduces accurately.
- [ ] Owner processes a 1-unit partial return and confirms stock + credit note update cleanly.
- [ ] Offline bill queued when Wi-Fi disconnected and synced cleanly upon reconnect.
- [ ] Multi-branch stock transfer deducts source branch and provisions target branch atomically, and Consolidated P&L updates in `/reports`.
- [ ] Accountant downloads Tally XML (`/api/reports/tally-xml`), GSTR-1 JSON (`/api/reports/gstr1-json`), NIC e-Invoice JSON, and E-Way Bill JSON cleanly.
- [ ] Counter reprints a past invoice from **Recent Bills / Reprint** in **80mm Thermal POS** format and tests **Camera** barcode scanner fallback.
- [ ] Owner records a wholesale distributor payment in **Supplier Khata & Payables** (`/purchases`) and verifies supplier balance reduces accurately.
- [ ] Owner records a shop expense (`Electricity` / `Courier`) in **Cashbook & Expenses** (`/reports`) and verifies **Net Cash Drawer** and **Net Profit**.
