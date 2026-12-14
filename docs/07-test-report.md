# 07 – Test Execution Report
**Project:** Khusi Mobile Accessories Shop ERP  
**Execution Date:** 2026-12-14  

---

## 1. Executive Summary
- **Unit & Integration Suites (Vitest):** **35 / 35 passed** (7 test files, 0 skipped).
- **End-to-End Browser Suite (Playwright):** **14 / 14 passed** across Chromium Desktop (`1280×800`) and Chromium Mobile (`Pixel 5`), 0 skipped.
- **Load & Concurrency Benchmark (`tests/load/load.mjs`):** **600 / 600 HTTP requests succeeded (`0` errors)**; Stage 20 RPS = **82.62** (p50 = **210.43 ms**, p95 = **376.66 ms** on single-node Windows localhost).
- **OWASP Security Probes (`tests/load/security-probe.mjs`):** **All probes passed** (headers, 401, CSRF, SQLi, Staff RBAC/forecast/consolidated 403, Customer IDOR on ledger/E-Way Bill/80mm receipt).
- **PostgreSQL Backup & Restore Drill (`scripts/backup.ps1` + `scripts/restore.ps1`):** **Verified** (`159,321` byte `.dump` restored into `khusi_erp_restore_verify` with `0` stock/ledger mismatches).
- **Stock & Ledger SQL Reconciliation:** **0 stock mismatches**, **0 customer ledger mismatches**.
- **Open Critical / High Defects:** **0** (`DEF-001` through `DEF-004` closed & verified).

---

## 2. Unit & Integration Coverage Report (Vitest v8)
Executed via `pnpm run test:coverage`:

| Module | Statements / Lines | Notes |
|---|---:|---|
| `src/lib/invoice-number.ts` | 100.00% | FY boundary & sequence formatting |
| `src/lib/stock-status.ts` | 100.00% | Green/Amber/Red & reorder qty |
| `src/lib/upi.ts` | 100.00% | NPCI UPI deep link builder |
| `src/lib/format.ts` | 100.00% | INR & date formatters |
| `src/lib/gst.ts` | 97.18% | CGST/SGST/IGST & inclusive reverse GST |
| `src/lib/money.ts` | 92.72% | BigInt paise & Decimal ROUND_HALF_UP |
| `src/lib/pricing.ts` | 85.71% | Retail/Wholesale/Bulk/Customer-specific |
| `src/lib/late-fee.ts` | 84.15% | Grace period, caps, simple/compound, flat |
| `src/server/pdf/generators.ts` | 93.60% | A4 Invoice, 80mm Thermal POS Receipt, Ledger, Purchase List & Barcode PDFs |
| `src/server/rbac.ts` | 90.90% | Role permissions & cost field stripping |
| `src/server/services/branch.service.ts` | 94.23% | Multi-branch creation, transfers & consolidated analytics |
| `src/server/services/forecast.service.ts` | 100.00% | 90-day moving average velocity & smart reorder |
| `src/server/services/gst-filing.service.ts` | 93.97% | GSTR-1 JSON, NIC e-Invoice v1.1 & E-Way Bill JSON |
| `src/server/services/tally.service.ts` | 93.33% | Tally Prime Sales & Purchase voucher XML export |
| `src/server/services/report.service.ts` | 98.46% | Reports & `VIEW_PROFIT` enforcement |
| `src/server/services/late-fee.service.ts` | 98.46% | Idempotent daily late-fee engine |
| `src/server/services/inventory.service.ts` | 96.20% | `FOR UPDATE` stock ledger & reconciliation |
| `src/server/services/purchase.service.ts` | 92.15% | Transactional `PURCHASE_IN` |
| `src/server/services/ledger.service.ts` | 86.92% | Running Khata balance & reconciliation |
| `src/server/services/sale.service.ts` | 84.30% | Transactional billing, sequence lock & P2002 replay |

---

## 3. Playwright E2E Results
Executed via `pnpm run test:e2e` against `next start` + PostgreSQL 18:
- `E2E-CORE-01` (Desktop & Mobile): **PASSED** — Owner creates product -> CSV stock import -> 2nd Staff session receives realtime SSE stock update -> partial-payment bill -> realtime stock decrement -> Invoice PDF (`200 application/pdf`) -> Late-Fee job -> Gross Profit report.
- `E2E-SEC-01` (Desktop & Mobile): **PASSED** — Staff blocked from `/api/reports/summary?type=profit` (`403`) & stripped of `purchasePricePaise`; Customer isolated to `/portal` & blocked from `/api/admin/settings` and `/api/customers` (`403`).
- `E2E-OFFLINE-01` (Desktop & Mobile): **PASSED** — Offline bill queued in IndexedDB -> auto-synced cleanly to `SYNCED` on reconnect.
- `E2E-MOBILE-01` (Desktop & Mobile): **PASSED** — Zero horizontal overflow (`scrollWidth <= clientWidth`).
- `E2E-PWA-A11Y-01` (Desktop & Mobile): **PASSED** — Page load `< 3000ms`, `manifest.webmanifest` (`200 OK`), `sw.js` (`200 OK`), semantic `<main>`, `<h1>`, and labeled inputs verified.

*Note:* Firefox and WebKit E2E binaries were not downloaded locally; Chromium Desktop & Mobile Pixel 5 executed completely.

---

## 4. Load & Performance Benchmark (`tests/load/load.mjs`)
| Stage | Concurrency | Requests | Errors | RPS | p50 | p95 | p99 |
|---|---:|---:|---:|---:|---:|---:|---:|
| Stage 1 (v1.3.1 localhost) | 20 | 200 | 0 | 82.62 | 210.43 ms | 376.66 ms | 500.01 ms |
| Stage 2 (v1.3.1 localhost) | 50 | 400 | 0 | 94.67 | 501.89 ms | 688.05 ms | 732.41 ms |

---

## 5. Security & Dependency Audit
- **OWASP Runtime Probes:** All automated probes passed (CSP/XFO/nosniff headers, 401 unauth guard, 403 CSRF origin check, SQLi safe parameterization, Staff 403 profit/consolidated/forecast cost restriction, Customer 403 IDOR block on ledger, E-Way Bill & 80mm receipt).
- **`pnpm audit --prod --audit-level=high`:** Checked production dependency tree; upstream transitive advisories remain tracked under monthly maintenance with no unvalidated file paths or `eval` sinks exposed.

---

## 6. Backup & Restore Drill Verification
- `.\scripts\backup.ps1 -PgPort 5433 -DbName khusi_erp` -> generated `backups\khusi_erp_20261214_204027.dump` (`159,321` bytes).
- `.\scripts\restore.ps1` -> restored cleanly into `khusi_erp_restore_verify`; verified `79` items, `134` variants, `21` customers, `47` sales, `10` branch transfers, `0` stock mismatches, and `0` ledger mismatches.
