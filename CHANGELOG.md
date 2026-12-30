# CHANGELOG

All notable changes to the **Khusi Mobile Accessories Shop — Inventory, Billing & Customer Ledger ERP** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.5.0] - 2026-12-30

### Added
- **Proforma Quotations / Estimates & 1-Click Conversion:** Added `Quotation` and `QuotationItem` models (`20261230150546_v1_5_quotations_and_warranty`), `quotation.service.ts` (`computeQuotationTotals`, `createQuotation`, idempotent `convertQuotationToSale` auto-handling Walk-in full payment), `generateQuotationPdf`, `/api/quotations/*`, plus **Save as Estimate / Quotation** & **Estimates / Quotes** modal in `/billing`.
- **Warranty & Serial/IMEI Replacement Tracking:** Added `warrantyMonths` on `ItemVariant` and `WarrantyClaim` model, `warranty.service.ts` (`computeWarrantyEligibility`, `createWarrantyClaim`, stock-locked `resolveWarrantyClaim`), `/api/warranty/*`, and **Warranty & IMEI Claims** workspace tab in `/returns`.
- **Vercel Serverless Deployment Readiness:** Added `vercel-build` (`prisma generate && next build`) in `package.json`, `vercel.json` Cron configuration, and `CRON_SECRET`-authenticated `/api/cron/late-fees`.
- **Verification:** `tests/unit/v15-quotations-and-warranty.test.ts` (3 tests -> `27/27` unit tests total), `INT-V15-01` (`40/40` Vitest total), and expanded `tests/e2e/v11.e2e.spec.ts` (`14/14` Playwright E2E).

## [1.4.0] - 2026-12-15

### Added
- **Supplier Payable Khata (`SupplierLedgerEntry`):** Migration `20261215101558_v1_4_supplier_khata_and_expenses` adding `openingBalancePaise` + `currentBalancePaise` on `Supplier` (with historical purchase backfill), row-locked `appendSupplierLedgerEntryTx`, automatic ledger posting inside `createPurchase` & `PURCHASE_RETURN`, `/api/suppliers`, `/api/suppliers/[id]/ledger`, and **Supplier Khata & Payables** tab in `/purchases`.
- **Daily Shop Cashbook & Operating Expenses (`ShopExpense`):** Added `ShopExpense` (`RENT`, `ELECTRICITY`, `SALARY`, `COURIER`, `MAINTENANCE`, `TEA_SNACKS`, `OTHER`), `getCashbookAndExpensesSummary` (Cash Drawer In/Out & `VIEW_PROFIT`-gated Net Profit = Gross Profit - Operating Expenses), `/api/expenses`, and **Cashbook & Expenses** tab in `/reports`.
- **Verification:** `INT-V14-01` in `tests/integration/v11.integration.test.ts`, expanded `tests/e2e/v11.e2e.spec.ts` & `tests/load/security-probe.mjs` (36/36 Vitest + 14/14 Playwright E2E + 0 stock/customer/supplier ledger mismatches).

## [1.3.0] - 2026-12-14

### Added
- **80mm Thermal POS Receipt PDF:** Added `generateThermalReceiptPdf` in `src/server/pdf/generators.ts` and `/api/sales/[id]/receipt` (role-isolated for customers, printable at 80mm roll width).
- **GST E-Way Bill JSON Export:** Added `buildEwayBillJson` (`1.0.0823`) in `src/server/services/gst-filing.service.ts` and `/api/sales/[id]/eway-bill` supporting vehicle number, transport mode & distance params.
- **Shop-Floor Mobile Camera Barcode Scanner & Reprint Drawer:** Created accessible `src/components/CameraBarcodeModal.tsx` (`BarcodeDetector` live camera + manual fallback + `aria-label="Camera barcode scan"`), wired into `/billing` and `/inventory`, plus `Recent Bills / Reprint` modal in `/billing` with one-click A4 PDF, 80mm Thermal, e-Invoice JSON, and E-Way Bill JSON links.
- **Capacitor Native Wrapper Config:** Added `capacitor.config.ts` and documented Android APK packaging in `docs/08-deployment.md`.

## [1.2.0] - 2026-12-14

### Added
- **Multi-Branch Consolidated Analytics:** `getConsolidatedBranchAnalytics` in `src/server/services/branch.service.ts` + `/api/branches/consolidated` + `Multi-Branch Consolidation` tab in `/reports` (revenue, GST, dues, stock units, and permission-gated profit/stock value across all branches).
- **90-Day Predictive Demand Forecast:** `computeDemandForecast` & `getDemandForecastForBranch` in `src/server/services/forecast.service.ts` + `/api/inventory/forecast` + `90-Day Forecast & Reorder` tab in `/reports` with daily velocity, days of stock remaining, urgency tiers, and reorder suggestions.
- **GSTR-1 JSON & Statutory NIC e-Invoice v1.1 Engine:** `src/server/services/gst-filing.service.ts` (`buildGstr1Json` for B2B/B2CS/HSN, `buildNicEinvoiceJson`, env-gated `submitToNicIrp`), Prisma migration `20261214130150_v1_2_einvoice_fields` (`irn`, `ackNo`, `ackDate`, `signedQrPayload` on `Sale`), Invoice PDF IRN display, `/api/reports/gstr1-json`, `/api/sales/[id]/einvoice`, and `/billing` e-Invoice JSON quick download.
- **Verification:** `tests/unit/v12-forecast-and-gstfiling.test.ts` (4 tests), `INT-V12-01` in `tests/integration/v11.integration.test.ts`, and expanded `E2E-V11-01` in `tests/e2e/v11.e2e.spec.ts` (35/35 Vitest + 14/14 Playwright E2E passing).

## [1.1.0] - 2026-12-14

### Added
- **Multi-Branch & Atomic Transfers:** Prisma migration `20261214120428_v1_1_branches_transfers` (`TRANSFER_OUT`/`TRANSFER_IN`, `BranchTransfer`, `BranchTransferItem`), `src/server/services/branch.service.ts` (`FOR UPDATE` locked cross-branch stock transfers + automatic target variant & `Setting`/`LateFeeRule`/walk-in initialization), `/api/branches`, `/api/branches/switch`, `/api/branches/transfers`, and Admin UI tab.
- **Tally Prime XML Accounting Export:** `src/server/services/tally.service.ts` + `/api/reports/tally-xml` + `/reports` Export Tally XML link.
- **Disabled-by-Default Paid Provider Adapters & Signed Webhooks:** Env-gated `RazorpayStubProvider`, `CashfreeStubProvider` (timing-safe HMAC-SHA256 verification), `WhatsAppCloudStubProvider`, and `SmsStubProvider`, plus `/api/admin/adapters`, `/api/webhooks/payment`, `.env.example` documentation, and Admin UI Integrations tab.
- **Verification:** `tests/unit/v11-adapters-and-tally.test.ts`, `tests/integration/v11.integration.test.ts`, and `tests/e2e/v11.e2e.spec.ts` across Desktop & Mobile Chrome.

## [1.0.0] - 2026-12-14

### Added
- **Phase 1 & 2:** Ralph Loop persistence files, `docs/01-requirements.md`, `docs/02-design.md`, `docs/openapi.yaml`, `docs/03-ux.md`, and `docs/04-traceability.md`.
- **Database & Seed:** Prisma PostgreSQL 18 schema (31 tables with `branchId`, `BigInt` paise, `idempotencyKey`, and append-only ledgers) + deterministic seed (`55` products, `110` variants, `10` customers + walk-in).
- **Backend & Domain Services:** Integer-paise/Decimal GST & pricing engine, row-locked (`FOR UPDATE`) stock & FY invoice sequencing, `pdf-lib` Invoice/Ledger/Purchase List/Barcode PDFs, ExcelJS/CSV bulk import with preview & error reports, 2-step UPI UTR verification, conservative idempotent `node-cron` late-fee engine, `wa.me` + Web Push + In-App notification adapters, returns, gated profit/GST/ageing/velocity reports, and PG `LISTEN/NOTIFY` SSE realtime stream.
- **Frontend PWA:** Commercial desktop/mobile responsive UI across 11 ERP workspaces + isolated Customer Portal (`/portal`), service worker (`/sw.js`), and IndexedDB offline billing queue with idempotent sync.
- **Verification, DevOps & Handover:** Vitest unit/integration suite (26 tests), Playwright E2E suite (10 tests), load & OWASP security probes, `Dockerfile`, `docker-compose.yml`, `docker-compose.prod.yml`, `Caddyfile`, GitHub Actions CI, backup/restore scripts, Hinglish User & Admin guides, and `docs/FINAL-RELEASE-REPORT.md`.

### Fixed
- `DEF-001`: Single-flight offline sync mutex + `P2002` idempotency replay handling in `sale.service.ts`.
- `DEF-002`: Next.js `outputFileTracingRoot` and Linux-gated standalone output for clean Windows + Docker builds.
- `DEF-004`: Short-TTL session cache & explicit Prisma `select` projections bringing 20-user p95 latency from `492.64 ms` down to `261.27 ms`.
