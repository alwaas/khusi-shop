# 04 – Requirement Traceability Matrix

| Req ID | Module | Implementation Target | API / UI Component | Test Case ID(s) | Status |
|---|---|---|---|---|---|
| FR-IM-001 | Item Master | `src/server/services/variant.service.ts` | `/api/variants`, `/inventory` | UNIT-IM-01, INT-IM-01, E2E-IM-01 | NOT_STARTED |
| FR-IM-002 | Item Master | `prisma/schema.prisma` unique indexes | `/api/variants` | INT-IM-02 | NOT_STARTED |
| FR-IM-003 | Item Master | `variant.service.ts` indexed search | `GET /api/variants?q=...` | INT-IM-03, LOAD-01 | NOT_STARTED |
| FR-IM-004 | Item Master | `src/server/pdf/labels.ts` | `POST /api/variants/labels/pdf` | UNIT-PDF-01, INT-IM-04 | NOT_STARTED |
| FR-IM-005 | Item Master | `src/server/rbac.ts` DTO sanitizer | `GET /api/variants`, `/inventory` | INT-SEC-01, E2E-SEC-01 | NOT_STARTED |
| FR-INV-001 | Inventory | `src/server/services/inventory.service.ts` | `/api/inventory/movements` | UNIT-INV-01, INT-INV-01 | NOT_STARTED |
| FR-INV-002 | Inventory | `FOR UPDATE` lock + `reconcileStock` | `inventory.service.ts` | INT-INV-02, INT-CONC-01 | NOT_STARTED |
| FR-INV-003 | Inventory | Negative stock guard | `POST /api/sales`, `/api/inventory/adjustments` | INT-INV-03, E2E-RACE-01 | NOT_STARTED |
| FR-INV-004 | Inventory | `stock_movements` actor & audit fields | `/inventory` Ledger Tab | INT-INV-04 | NOT_STARTED |
| FR-INV-005 | Inventory | `src/server/realtime.ts` PG LISTEN/NOTIFY | `/api/realtime/stream` | INT-RT-01, E2E-RT-01 | NOT_STARTED |
| FR-INV-006 | Inventory | `ADJUST_STOCK` permission check | `POST /api/inventory/adjustments` | INT-SEC-02, E2E-SEC-02 | NOT_STARTED |
| FR-PUR-001 | Purchases | `src/server/services/purchase.service.ts` | `POST /api/purchases`, `/purchases` | INT-PUR-01, E2E-PUR-01 | NOT_STARTED |
| FR-PUR-002 | Import | `src/server/services/import.service.ts` | `GET /api/imports/template` | UNIT-IMP-01, INT-IMP-01 | NOT_STARTED |
| FR-PUR-003 | Import | ExcelJS/CSV parser + mapper + dup check | `POST /api/imports/preview` | UNIT-IMP-02, INT-IMP-02, E2E-IMP-01 | NOT_STARTED |
| FR-PUR-004 | Import | Transactional import + error CSV/JSON | `POST /api/imports/confirm`, `GET /api/imports/jobs` | INT-IMP-03, E2E-IMP-02 | NOT_STARTED |
| FR-BIL-001 | Billing | `/billing` POS Workspace | `src/app/(erp)/billing/page.tsx` | E2E-BIL-01 | NOT_STARTED |
| FR-BIL-002 | Billing | `src/lib/pricing.ts` | `POST /api/sales` | UNIT-BIL-01, INT-BIL-01 | NOT_STARTED |
| FR-BIL-003 | Billing | `src/lib/gst.ts` + `src/lib/money.ts` | `POST /api/sales` | UNIT-BIL-02, UNIT-GST-01 | NOT_STARTED |
| FR-BIL-004 | Billing | Partial payment & due date handler | `POST /api/sales` | UNIT-BIL-03, INT-BIL-02, E2E-BIL-02 | NOT_STARTED |
| FR-BIL-005 | Billing | Credit limit check & owner override | `src/server/services/sale.service.ts` | INT-BIL-03 | NOT_STARTED |
| FR-BIL-006 | Billing | `invoice_sequences` row lock | `sale.service.ts` | UNIT-INVNUM-01, INT-CONC-02 | NOT_STARTED |
| FR-BIL-007 | Billing | `sales.idempotencyKey` unique guard | `POST /api/sales` | INT-BIL-04, E2E-DUP-01 | NOT_STARTED |
| FR-BIL-008 | Billing | `src/server/pdf/invoice.ts` | `GET /api/sales/[id]/pdf` | UNIT-PDF-02, E2E-BIL-03 | NOT_STARTED |
| FR-LED-001 | Ledger | `src/server/services/customer.service.ts` | `/api/customers`, `/customers` | INT-LED-01 | NOT_STARTED |
| FR-LED-002 | Ledger | `ledger_entries` + `reconcileCustomerLedger` | `src/server/services/ledger.service.ts` | UNIT-LED-01, INT-LED-02 | NOT_STARTED |
| FR-LED-003 | Ledger | Statement, ageing & `src/server/pdf/ledger.ts` | `/api/customers/[id]/ledger(/pdf)` | UNIT-LED-02, E2E-LED-01 | NOT_STARTED |
| FR-LED-004 | Ledger | Customer portal strict `customerId` scope | `/api/portal/*`, `/portal` | INT-SEC-03, E2E-SEC-03 | NOT_STARTED |
| FR-LF-001 | Late Fees | `src/lib/late-fee.ts` + `late_fee_rules` | `/api/late-fees/rules` | UNIT-LF-01, INT-LF-01 | NOT_STARTED |
| FR-LF-002 | Late Fees | Conservative default rule in seed/settings | `prisma/seed.ts` | UNIT-LF-02, INT-LF-02 | NOT_STARTED |
| FR-LF-003 | Late Fees | Invoice PDF & print notice | `src/server/pdf/invoice.ts` | UNIT-PDF-03 | NOT_STARTED |
| FR-LF-004 | Late Fees | `src/server/jobs/late-fee.job.ts` + `late_fee_runs` | `POST /api/late-fees/run` | UNIT-LF-03, INT-LF-03, E2E-LF-01 | NOT_STARTED |
| FR-NTF-001 | Notifications | `src/server/adapters/notification.ts` | `notification.service.ts` | UNIT-NTF-01 | NOT_STARTED |
| FR-NTF-002 | Notifications | In-app, Web Push, `wa.me` deep link | `/api/notifications`, `/notifications` | UNIT-NTF-02, INT-NTF-01, E2E-NTF-01 | NOT_STARTED |
| FR-NTF-003 | Notifications | Disabled WhatsApp Cloud & SMS stubs | `notification.ts` | UNIT-NTF-03 | NOT_STARTED |
| FR-NTF-004 | Notifications | Opt-in check + cooldown rate limit | `notification.service.ts` | UNIT-NTF-04, INT-NTF-02 | NOT_STARTED |
| FR-LS-001 | Low Stock | Traffic-light classifier (`src/lib/stock-status.ts`) | `/api/inventory/low-stock` | UNIT-LS-01 | NOT_STARTED |
| FR-LS-002 | Low Stock | Dashboard widget & supplier list | `/dashboard`, `/inventory` | INT-LS-01, E2E-LS-01 | NOT_STARTED |
| FR-LS-003 | Low Stock | PDF/Excel/Share exports | `GET /api/inventory/low-stock/export` | INT-LS-02 | NOT_STARTED |
| FR-RPT-001 | Reports | `src/server/services/report.service.ts` | `GET /api/reports/summary`, `/reports` | INT-RPT-01, E2E-RPT-01 | NOT_STARTED |
| FR-RPT-002 | Reports | `VIEW_PROFIT` permission gate | `GET /api/reports/summary?type=profit` | INT-SEC-04, E2E-SEC-04 | NOT_STARTED |
| FR-RPT-003 | Reports | Fast/slow/dead stock queries | `report.service.ts` | INT-RPT-02 | NOT_STARTED |
| FR-RPT-004 | Reports | GST, ageing, purchase, payment, return exports | `/api/reports/export` | INT-RPT-03, E2E-RPT-02 | NOT_STARTED |
| FR-PAY-001 | Payments | UPI & bank settings in `settings` | `/admin`, `/api/admin/settings` | INT-PAY-01 | NOT_STARTED |
| FR-PAY-002 | Payments | `src/lib/upi.ts` + QR renderer | `/billing`, `/customers/[id]`, `/portal` | UNIT-PAY-01 | NOT_STARTED |
| FR-PAY-003 | Payments | `PENDING_VERIFICATION` -> `VERIFIED` flow | `/api/payments`, `/api/payments/[id]/verify` | INT-PAY-02, E2E-PAY-01 | NOT_STARTED |
| FR-PAY-004 | Payments | `PaymentProvider` adapter interface | `src/server/adapters/payment.ts` | UNIT-PAY-02 | NOT_STARTED |
| FR-RET-001 | Returns | Sales return service & UI | `POST /api/returns`, `/returns` | UNIT-RET-01, INT-RET-01, E2E-RET-01 | NOT_STARTED |
| FR-RET-002 | Returns | Purchase return service | `POST /api/returns` | INT-RET-02 | NOT_STARTED |
| FR-RET-003 | Returns | Over-return guard & RBAC & audit log | `return.service.ts` | UNIT-RET-02, INT-RET-03 | NOT_STARTED |
| FR-ADM-001 | Admin | User/Role CRUD & RBAC middleware | `/api/admin/users`, `/admin` | INT-ADM-01, INT-SEC-05 | NOT_STARTED |
| FR-ADM-002 | Admin | Settings, announcements, audit logs | `/api/admin/settings`, `/api/admin/audit-logs` | INT-ADM-02 | NOT_STARTED |
| FR-ADM-003 | Admin | Export + `backup.ps1`/`backup.sh` + restore drill | `/api/admin/export`, `scripts/` | OPS-BK-01 | NOT_STARTED |
| FR-PWA-001 | PWA | `manifest.webmanifest`, `sw.js` | `public/` | E2E-PWA-01 | NOT_STARTED |
| FR-PWA-002 | PWA | IndexedDB offline billing queue | `src/lib/offline-queue.ts` | UNIT-PWA-01, E2E-OFFLINE-01 | NOT_STARTED |
| FR-PWA-003 | PWA | Idempotent reconnect sync & 409 conflict UI | `/billing` sync manager | E2E-OFFLINE-02 | NOT_STARTED |
| NFR-001 | Realtime | SSE + PG `LISTEN/NOTIFY` | `/api/realtime/stream` | E2E-RT-01 | NOT_STARTED |
| NFR-002 | Latency | Indexed queries & `autocannon` benchmark | `tests/load/load.mjs` | LOAD-01 | NOT_STARTED |
| NFR-003 | Mobile Load | Next.js production bundle + Lighthouse | Lighthouse / Playwright | E2E-MOBILE-01 | NOT_STARTED |
| NFR-004 | Reliability | `/api/health`, Docker restart, backups | `Dockerfile`, `docker-compose.yml` | INT-HEALTH-01, OPS-BK-01 | NOT_STARTED |
| NFR-005 | Security | OWASP controls, headers, audit, rate limit | `middleware.ts`, `src/server/*` | INT-SEC-*, E2E-SEC-* | NOT_STARTED |
| NFR-006 | A11y | WCAG AA semantic controls & contrast | All pages | E2E-A11Y-01 | NOT_STARTED |
| NFR-007 | Integrity | BigInt paise + Decimal.js + row locks | `money.ts`, `sale.service.ts` | UNIT-MONEY-01, INT-CONC-* | NOT_STARTED |
| NFR-008 | Self-Host | Compose & zero mandatory paid services | `docker-compose*.yml` | OPS-COMPOSE-01 | NOT_STARTED |
