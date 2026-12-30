# 04 – Requirement Traceability Matrix (Verified)

| Req ID | Module | Implementation Target | API / UI Component | Test Case ID(s) | Status |
|---|---|---|---|---|---|
| FR-IM-001..005 | Item Master | `src/app/api/variants/**`, `src/server/pdf/generators.ts` | `/inventory`, `/api/variants` | `UNIT-PDF-01`, `INT-SEC-01`, `E2E-CORE-01`, `E2E-SEC-01` | VERIFIED |
| FR-INV-001..006 | Inventory & Stock | `src/server/services/inventory.service.ts`, `src/server/realtime.ts` | `/api/inventory/*`, `/api/realtime/stream` | `INT-CONC-01`, `INT-REC-01`, `E2E-CORE-01` | VERIFIED |
| FR-PUR-001..004 | Purchases & Import | `src/server/services/purchase.service.ts`, `import.service.ts` | `/purchases`, `/api/purchases`, `/api/imports/*` | `INT-IMP-03`, `E2E-CORE-01` | VERIFIED |
| FR-BIL-001..008 | Billing & Sales | `src/server/services/sale.service.ts`, `src/lib/gst.ts`, `pricing.ts` | `/billing`, `/api/sales`, `/api/sales/[id]/pdf` | `UNIT-GST-01`, `UNIT-BIL-01`, `INT-CONC-02`, `E2E-CORE-01` | VERIFIED |
| FR-LED-001..004 | Udhaar Khata | `src/server/services/ledger.service.ts` | `/customers`, `/customers/[id]`, `/portal` | `INT-REC-01`, `E2E-SEC-01` | VERIFIED |
| FR-LF-001..004 | Late-Fee Engine | `src/lib/late-fee.ts`, `src/server/services/late-fee.service.ts` | `/admin`, `/api/late-fees/*` | `UNIT-LF-01`, `INT-LF-03`, `E2E-CORE-01` | VERIFIED |
| FR-NTF-001..004 | Notifications | `src/server/services/notification.service.ts`, `adapters/notification.ts` | `/notifications`, `/api/notifications` | `UNIT-NTF-01`, `INT-NTF-01` | VERIFIED |
| FR-LS-001..003 | Low Stock | `src/lib/stock-status.ts`, `inventory.service.ts` | `/inventory`, `/api/inventory/low-stock/*` | `UNIT-LS-01`, `INT-LS-01` | VERIFIED |
| FR-RPT-001..004 | Reports | `src/server/services/report.service.ts` | `/reports`, `/api/reports/*` | `INT-SEC-04`, `E2E-CORE-01`, `E2E-SEC-01` | VERIFIED |
| FR-PAY-001..004 | Payments & UPI | `src/server/services/payment.service.ts`, `adapters/payment.ts` | `/payments`, `/portal`, `/api/payments/*` | `UNIT-PAY-01`, `INT-PAY-02` | VERIFIED |
| FR-RET-001..003 | Returns | `src/server/services/return.service.ts` | `/returns`, `/api/returns` | `INT-RET-01` | VERIFIED |
| FR-ADM-001..003 | Admin & Backups | `src/app/api/admin/*`, `scripts/backup.*`, `scripts/restore.*` | `/admin`, `/api/admin/*` | `OPS-BK-01`, `E2E-SEC-01` | VERIFIED |
| FR-PWA-001..003 | PWA & Offline | `public/sw.js`, `manifest.webmanifest`, `src/lib/offline-queue.ts` | `/billing` | `E2E-OFFLINE-01`, `E2E-PWA-A11Y-01` | VERIFIED |
| NFR-001..008 | Non-Functional | SSE, Prisma locks, CSP/CSRF/RBAC, Docker Compose | All endpoints | `LOAD-01`, `SECURITY-PROBE`, `E2E-MOBILE-01`, `OPS-BK-01` | VERIFIED |
| V11-BR-001..003 | Multi-Branch & Transfers | `src/server/services/branch.service.ts`, `src/app/api/branches/**` | `/admin`, `/api/branches/*` | `INT-V11-01`, `E2E-V11-01` | VERIFIED |
| V11-TALLY-001 | Tally Prime XML Export | `src/server/services/tally.service.ts`, `src/app/api/reports/tally-xml` | `/reports`, `/api/reports/tally-xml` | `UNIT-TALLY-01`, `E2E-V11-01` | VERIFIED |
| V11-ADP-001..002 | Paid Adapters & Webhooks | `src/server/adapters/payment.ts`, `notification.ts`, `src/app/api/webhooks/payment` | `/admin`, `/api/admin/adapters`, `/api/webhooks/payment` | `UNIT-V11-PAY-01`, `UNIT-V11-NTF-01`, `E2E-V11-01` | VERIFIED |
| V12-CON-001 | Consolidated Multi-Branch P&L | `src/server/services/branch.service.ts` | `/reports`, `/api/branches/consolidated` | `INT-V12-01`, `E2E-V11-01` | VERIFIED |
| V12-FCT-001 | 90-Day Demand Forecast | `src/server/services/forecast.service.ts` | `/reports`, `/api/inventory/forecast` | `UNIT-V12-01`, `INT-V12-01`, `E2E-V11-01` | VERIFIED |
| V12-GST-001..002 | GSTR-1 JSON & NIC e-Invoice | `src/server/services/gst-filing.service.ts`, `pdf/generators.ts` | `/reports`, `/billing`, `/api/reports/gstr1-json`, `/api/sales/[id]/einvoice` | `UNIT-V12-02`, `E2E-V11-01` | VERIFIED |
| V13-POS-001..003 | Thermal 80mm, E-Way Bill & Camera Scan | `pdf/generators.ts`, `gst-filing.service.ts`, `CameraBarcodeModal.tsx`, `capacitor.config.ts` | `/billing`, `/inventory`, `/api/sales/[id]/receipt`, `/api/sales/[id]/eway-bill` | `UNIT-COVERAGE-01`, `UNIT-V12-02`, `E2E-V11-01` | VERIFIED |
| V14-FIN-001..002 | Supplier Khata & Cashbook Expenses | `src/server/services/supplier-ledger.service.ts`, `purchase.service.ts`, `return.service.ts` | `/purchases`, `/reports`, `/api/suppliers/*`, `/api/expenses` | `INT-V14-01`, `E2E-V11-01`, `SECURITY-PROBE` | VERIFIED |
| V15-QTE-001..003 | Quotations, Warranty Claims & Vercel Cron | `quotation.service.ts`, `warranty.service.ts`, `vercel.json`, `generators.ts` | `/billing`, `/returns`, `/api/quotations/*`, `/api/warranty/*`, `/api/cron/late-fees` | `UNIT-V15-01..02`, `INT-V15-01`, `E2E-V11-01` | VERIFIED |
