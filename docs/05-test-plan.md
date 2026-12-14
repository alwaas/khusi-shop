# 05 – Master Test Plan
**Project:** Khusi Mobile Accessories Shop ERP  
**Version:** 1.0.0  

---

## 1. Testing Scope & Strategy
This test plan covers end-to-end verification of financial accuracy, inventory concurrency, RBAC/security isolation, offline-to-online billing sync, reporting, PDF/Excel generation, and PostgreSQL backup/restore.

### Test Pyramid
1. **Unit Tests (`tests/unit/` — Vitest):** Pure business logic with zero mocks on financial math (`money.ts`, `gst.ts`, `pricing.ts`, `late-fee.ts`, `invoice-number.ts`, `stock-status.ts`, `upi.ts`, `import-validation`). Target: **≥80% coverage on critical business logic**.
2. **Integration Tests (`tests/integration/` — Vitest + Real PostgreSQL 18 `khusi_erp_test`):** Transactional DB operations, `FOR UPDATE` row locks, oversell race conditions, duplicate invoice numbers under concurrent billing, idempotent payments & late fees, ledger reconciliation, stock reconciliation, RBAC/IDOR checks, import confirmation, and sales/purchase returns.
3. **E2E Browser Tests (`tests/e2e/` — Playwright Desktop & Mobile):** Full authenticated browser workflows across Desktop Chrome and Mobile Pixel 5 viewports, including two concurrent sessions verifying realtime SSE stock updates, PDF invoice generation, UPI verification, late-fee execution, offline IndexedDB queue sync & stock conflict handling, and staff privilege boundaries.
4. **Non-Functional & Security Tests (`tests/load/` + Automated Probes):**
   - Load test at 20 and 50 concurrent users (`tests/load/load.mjs`) measuring p50/p95/p99 latency against `< 300ms` p95 target.
   - Security header audit, SQLi/XSS/CSRF/IDOR probes, and `pnpm audit`.
   - Real `pg_dump` -> `pg_restore` drill into an isolated verification database (`khusi_erp_restore_verify`) with row-count and balance checks.

---

## 2. Test Environments
- **Database:** Isolated PostgreSQL 18.3 database `khusi_erp_test` (port `5433`) for integration tests; `khusi_erp` for E2E & load tests.
- **App Server:** Production Next.js build (`next start -p 3000`) for E2E and load verification.
- **Browser:** Chromium Desktop (`1280x800`) and Mobile (`Pixel 5`). (Note: WebKit/Firefox E2E availability depends on installed Playwright browser binaries; documented in `07-test-report.md`).

---

## 3. Entry & Exit Criteria
- **Entry Criteria:** `tsc --noEmit`, `eslint .`, and `next build` pass with 0 errors; migrations & seed applied cleanly.
- **Exit Criteria:**
  - 0 open Critical or High defects.
  - ≥80% unit coverage on `src/lib/*` business logic.
  - 100% pass rate on integration and critical E2E tests.
  - 0 unresolved stock or customer ledger reconciliation mismatches.
  - Backup & restore drill verified into a separate database.

---

## 4. Defect Severity Definitions
- **Critical (S1):** Data corruption, overselling/negative stock bypass, floating-point money drift, duplicate invoice numbers, unauthorized access to profit/customer data, unverified UPI crediting ledger.
- **High (S2):** Primary workflow broken (billing, import, return, PDF export, offline sync).
- **Medium (S3):** Non-blocking UI layout issue, filter inaccuracy, missing validation message.
- **Low (S4):** Minor cosmetic alignment or wording improvement.

---

## 5. Test Case Inventory

| Test ID | Level | Target Requirement(s) | Scenario Summary |
|---|---|---|---|
| `UNIT-MONEY-01` | Unit | NFR-007 | Rupee<->paise conversion, Indian INR formatting, `ROUND_HALF_UP` precision |
| `UNIT-GST-01` | Unit | FR-BIL-003 | Intra-state CGST+SGST split, Inter-state IGST, tax-inclusive vs tax-exclusive, exact paise sum invariant |
| `UNIT-BIL-01` | Unit | FR-BIL-002 | Retail, Wholesale, Bulk min-qty threshold, Customer-specific price resolution |
| `UNIT-LF-01` | Unit | FR-LF-001, FR-LF-002 | Conservative default rule, grace period, start/stop dates, simple & compound, flat fee, max %/₹ caps, customer exempt |
| `UNIT-INVNUM-01` | Unit | FR-BIL-006 | Indian Financial Year boundary (Mar 31 vs Apr 1) & sequence formatting |
| `UNIT-LS-01` | Unit | FR-LS-001 | Green / Amber / Red stock threshold classifier & suggested reorder qty |
| `UNIT-PAY-01` | Unit | FR-PAY-002, FR-PAY-004 | UPI deep link encoding & disabled paid gateway stubs |
| `UNIT-NTF-01` | Unit | FR-NTF-001..003 | `wa.me` click-to-chat URL formatting & disabled paid notification stubs |
| `INT-CONC-01` | Integration | FR-INV-002, FR-INV-003 | Parallel concurrent sales racing for limited stock -> exact non-negative stock, zero oversell |
| `INT-CONC-02` | Integration | FR-BIL-006 | Parallel concurrent sales -> strictly unique sequential invoice numbers |
| `INT-BIL-04` | Integration | FR-BIL-007 | Duplicate `idempotencyKey` billing request -> returns same invoice, stock deducted only once |
| `INT-PAY-02` | Integration | FR-PAY-003 | Customer UTR enters `PENDING_VERIFICATION` without crediting ledger; credits only after `VERIFIED` |
| `INT-LF-03` | Integration | FR-LF-004 | Idempotent late-fee job run twice on same `periodKey` -> charges overdue bill exactly once |
| `INT-RET-01` | Integration | FR-RET-001, FR-RET-003 | Partial sales return restocks inventory + posts credit note; over-return rejected with 409 |
| `INT-IMP-03` | Integration | FR-PUR-003, FR-PUR-004 | Bulk CSV/Excel import creates new SKUs, restocks existing, catches duplicates/errors |
| `INT-SEC-01..05` | Integration | FR-IM-005, FR-LED-004, FR-RPT-002 | Staff stripped of `purchasePricePaise` & blocked from profit (`403`); Customer blocked from ERP & other customers (`403`) |
| `INT-REC-01` | Integration | FR-INV-002, FR-LED-002 | Full stock & customer ledger reconciliation check across all records |
| `E2E-CORE-01` | E2E | All Core Modules | Owner login -> create product -> import stock -> 2nd session sees realtime stock decrease on bill -> partial payment -> ledger -> invoice PDF -> reminder -> late fee -> reports |
| `E2E-SEC-01` | E2E | FR-IM-005, FR-RPT-002, FR-LED-004 | Staff cannot view purchase costs/profit; Customer portal strictly isolated |
| `E2E-OFFLINE-01` | E2E | FR-PWA-001..003 | Offline bill queued in IndexedDB -> online sync confirms valid bill & flags insufficient-stock bill as `CONFLICT` |
| `E2E-MOBILE-01` | E2E | NFR-003, NFR-006 | Pixel 5 viewport layout & no horizontal overflow + a11y checks |
| `LOAD-01` | Load | NFR-002 | 20 & 50 concurrent users querying variants & dashboard -> p95 < 300ms |
| `OPS-BK-01` | Ops | FR-ADM-003 | Live `pg_dump` -> `pg_restore` into `khusi_erp_restore_verify` + row count check |
