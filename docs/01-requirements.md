# 01 – Requirements Specification
**Project:** Khusi Mobile Accessories Shop — Inventory, Billing & Customer Ledger ERP  
**Version:** 1.0.0  
**Date:** 2026-12-14  

---

## 1. Business Objectives
1. **Eliminate stock leakage and manual notebook errors** across thousands of mobile-accessory SKUs (tempered glass, covers, cables, chargers, batteries, neckbands, earbuds, adapters, spare parts) for both retail walk-in buyers and wholesale B2B dealers.
2. **Speed up counter checkout** so a standard retail or wholesale bill is generated with GST breakup, invoice PDF, and UPI QR in under 30 seconds — including during brief internet outages via an offline-tolerant billing queue.
3. **Maintain exact Udhaar / Khata (Customer Ledger) accuracy** with partial payments, configurable non-predatory late fees, due reminders, and reconciled customer statements.
4. **Prevent overselling and unauthorized financial access** via transactional row-locked stock movements, strict RBAC (`OWNER`, `STAFF`, `ACCOUNTANT`, `CUSTOMER`), and immutable audit trails.
5. **Operate with zero mandatory paid SaaS dependencies**, deployable via Docker Compose on a local shop PC or low-cost Linux VPS.

---

## 2. Scope
### In Scope (Free & Self-Hosted Core)
- Multi-variant Item Master (thousands of variants, fast indexed search, barcode/SKU lookup, barcode label PDF).
- Append-only Stock Movement Ledger (`PURCHASE_IN`, `SALE_OUT`, `SALE_RETURN_IN`, `PURCHASE_RETURN_OUT`, `DAMAGE_OUT`, `MANUAL_ADJUSTMENT`, `OPENING_STOCK`) with realtime cross-device synchronization.
- Purchase Management & Bulk Excel/CSV Import with column mapping, row-level validation, duplicate detection, preview, confirmation, error reports, and import history.
- Retail, Wholesale, Bulk & Customer-Specific Billing with GST (CGST/SGST/IGST), discounts, partial payments, FY-safe invoice numbering, PDF invoices, print views, and offline queue.
- Customer Management & Udhaar Khata Ledger with running balances, credit limits, ageing (0–7, 8–30, 30+ days), and PDF statements.
- Configurable & Idempotent Late-Fee Engine (`node-cron` + unique period locks).
- Free Notification System (in-app notifications, Web Push where supported, WhatsApp `wa.me` click-to-chat prefilled messages, copy/share, opt-in/opt-out, rate limiting) + provider adapter interface.
- Low Stock Traffic-Light Dashboard (Green/Amber/Red) and Supplier-wise Purchase Lists (PDF/Excel/Share).
- Comprehensive Business Reports & Analytics (sales, profit/margins restricted by role, fast/slow/dead stock, GST summary, dues ageing, purchases, payments, returns).
- Free UPI Payment Flow (UPI deep link + QR display, customer reference submission -> pending verification -> staff verification -> ledger credit) + `PaymentProvider` adapter interface.
- Sales & Purchase Returns (partial/full, damaged vs restockable, credit notes, refunds, audit trail).
- Administration (users, roles, permissions, shop/tax/invoice/late-fee settings, audit logs, PostgreSQL backup & restore).
- Installable PWA with Service Worker and conflict-safe offline billing queue.
- Branch-ready data model (`branchId` on all core entities).

### Out of Scope (v1.0 Core)
- Mandatory paid WhatsApp Business Cloud API / SMS gateway accounts (adapters stubbed & disabled by default).
- Mandatory Razorpay / Cashfree live merchant checkout (adapter interface provided; disabled by default).
- Government IRP E-Invoicing / E-Way Bill API live integration (covered in Upgrade Roadmap).
- Multi-branch consolidated inter-branch stock transfers UI (schema includes `branchId`; single active branch default in v1.0).
- Native iOS/Android binaries (covered via installable PWA).

---

## 3. Stakeholders & User Personas

| Persona | Role | Goals & Pain Points |
|---|---|---|
| **Khusi Owner (Neeraj Kasaudhan)** | `OWNER` | Needs full visibility into cash flow, profit margins, dead stock, staff activity, Udhaar dues, and backups. Worries about staff giving unauthorized discounts or viewing purchase margins. |
| **Counter Staff (Vikram)** | `STAFF` | Needs ultra-fast barcode/SKU search, <30s billing, quick UPI QR generation, and stock checks. Must NOT see purchase costs or net profit reports. |
| **Shop Accountant (Priya)** | `ACCOUNTANT` | Needs GST summaries, purchase registers, customer ledger statements, payment verification, return credit notes, and Excel/PDF exports. |
| **Wholesale Dealer (Suresh Telecom)** | `CUSTOMER` | Buys bulk accessories on Udhaar; wants to check his own invoices, pending dues, ledger statement, and submit UPI UTR payment references without calling repeatedly. |

---

## 4. Key User Journeys
1. **30-Second Counter Sale:** Staff searches/scans item -> selects retail/wholesale/walk-in customer -> adjusts qty/discount -> picks Cash/UPI/Partial Udhaar -> confirms -> atomic stock deduction + FY invoice number + PDF/print + realtime SSE update on all screens.
2. **Bulk Inventory Import:** Owner/Accountant downloads Excel/CSV template -> uploads supplier sheet -> maps columns -> reviews validation preview & duplicate SKU/barcode warnings -> confirms -> transactional `PURCHASE_IN` movements + import job history + downloadable error report for bad rows.
3. **Udhaar Collection & Verification:** Customer opens portal or receives `wa.me` reminder -> pays via UPI QR -> submits UTR reference (`PENDING_VERIFICATION`) -> Accountant/Owner verifies UTR against bank -> ledger credited, balance reduced, notification sent.
4. **Overdue Late Fee Cron:** Nightly job checks overdue invoices past grace period -> computes conservative simple/compound/flat fee with cap -> records idempotent `late_fee_runs` key + auditable `ledger_entries` + sends notification.
5. **Low-Stock Reorder:** Staff/Owner views Red/Amber items -> filters by supplier -> exports supplier-wise Purchase List PDF/Excel or shares via WhatsApp.
6. **Offline Counter Billing:** Internet drops -> Staff creates bill -> queued in IndexedDB with unique `clientOperationId` -> UI shows `Pending Sync` -> internet returns -> client syncs -> server verifies stock; if sufficient, confirms idempotently; if insufficient stock, marks `Sync Conflict` for manual resolution without silent overselling.

---

## 5. Functional Requirements

### Module 1: Item Master (`FR-IM`)
- **FR-IM-001** *(Must)*: Create, edit, and soft-deactivate items and product variants with `name`, `brand`, `model`, `componentType`, `variantName`, `colour`, `qualityGrade`, `sku`, `barcode`, `unit`, `hsnCode`, `gstPercent`, `purchasePricePaise`, `retailPricePaise`, `wholesalePricePaise`, `bulkPricePaise`, `bulkMinQty`, `supplierId`, `rackLocation`, `reorderLevel`, `isActive`, and `branchId`.
- **FR-IM-002** *(Must)*: Enforce unique `sku` and unique non-null `barcode` per branch; support auto-generation of SKU/barcode when omitted.
- **FR-IM-003** *(Must)*: Fast indexed search across thousands of variants (<100ms query target) by product name, brand, model, SKU, barcode, component type, colour, and quality grade with pagination and filters.
- **FR-IM-004** *(Must)*: Generate printable Barcode Label PDF sheets (Code128 / QR + SKU + Retail Price) for selected variants.
- **FR-IM-005** *(Must)*: Hide `purchasePricePaise` and margin fields from API payloads and UI views for users lacking `VIEW_PURCHASE_COST` / `VIEW_PROFIT` permissions (e.g., standard `STAFF`).

### Module 2: Inventory & Stock Ledger (`FR-INV`)
- **FR-INV-001** *(Must)*: Represent all stock changes exclusively via append-only `stock_movements` records (`PURCHASE_IN`, `SALE_OUT`, `SALE_RETURN_IN`, `PURCHASE_RETURN_OUT`, `DAMAGE_OUT`, `MANUAL_ADJUSTMENT`, `OPENING_STOCK`). Never update stock counts directly without a movement entry.
- **FR-INV-002** *(Must)*: Maintain a transactional `stockQty` balance projection on `item_variants` inside the same database transaction using PostgreSQL row locking (`SELECT ... FOR UPDATE`), plus a reconciliation utility verifying projection equals `SUM(movementDelta)`.
- **FR-INV-003** *(Must)*: Reject any outward stock movement that would cause `stockQty < 0` unless `allowNegativeStock` is explicitly enabled by `OWNER` in shop settings.
- **FR-INV-004** *(Must)*: Record `performedByUserId`, `referenceType`, `referenceId`, `reason`, and timestamp on every stock movement; preserve movement history permanently.
- **FR-INV-005** *(Must)*: Broadcast stock changes via PostgreSQL `LISTEN/NOTIFY` + SSE to connected sessions within 1–2 seconds, supporting `since` cursor replay on reconnect.
- **FR-INV-006** *(Must)*: Restrict manual stock adjustments and damage write-offs to authorized roles (`OWNER`, `ACCOUNTANT`, or permitted `STAFF`) with mandatory reason and audit log.

### Module 3: Purchase Management & Import (`FR-PUR`)
- **FR-PUR-001** *(Must)*: Create manual single-item and multi-item purchase entries linked to a `Supplier`, recording supplier invoice number, invoice date, cost per unit, GST breakup, and creating `PURCHASE_IN` stock movements transactionally.
- **FR-PUR-002** *(Must)*: Provide downloadable Excel (`.xlsx`) and CSV import templates with documented columns and sample rows.
- **FR-PUR-003** *(Must)*: Support Excel/CSV upload with interactive column mapping, row-level schema/business validation, duplicate SKU/barcode detection, and preview summary before confirmation.
- **FR-PUR-004** *(Must)*: On import confirmation, transactionally ingest valid rows, record an `ImportJob` history record, and generate a downloadable row-level error report (CSV/JSON) for invalid rows without losing data.

### Module 4: Billing & Sales (`FR-BIL`)
- **FR-BIL-001** *(Must)*: Fast billing workspace supporting barcode scanner input (Enter-to-add), instant variant search, keyboard shortcuts, quantity/rate editing, and line/invoice discounts.
- **FR-BIL-002** *(Must)*: Support Walk-in Customer and named Customers with automatic pricing tier resolution (`RETAIL`, `WHOLESALE`, `BULK` when `qty >= bulkMinQty`, or `CUSTOMER_SPECIFIC` price override).
- **FR-BIL-003** *(Must)*: Calculate GST accurately using integer paise + `decimal.js` (`ROUND_HALF_UP`), supporting intra-state (`CGST + SGST`) and inter-state (`IGST`), storing exact subtotal, discount, taxable amount, tax breakup, and grand total.
- **FR-BIL-004** *(Must)*: Support full payment, zero payment (full Udhaar), and partial payment across `CASH`, `UPI`, `BANK_TRANSFER`, `CARD`, and `OTHER`, calculating outstanding balance and due date.
- **FR-BIL-005** *(Must)*: Enforce customer `creditLimitPaise` warning/block policy (configurable: warn or block when overdue/limit exceeded, overrideable by `OWNER`).
- **FR-BIL-006** *(Must)*: Generate transactionally safe, gap-free, unique financial-year invoice numbers (e.g., `INV/26-27/00001`) via row-locked `invoice_sequences`.
- **FR-BIL-007** *(Must)*: Prevent duplicate bill submissions via server-enforced `idempotencyKey` (`clientOperationId`) unique constraint.
- **FR-BIL-008** *(Must)*: Generate downloadable GST Invoice PDF and print-friendly A4/thermal invoice view displaying configured late-fee policy notice and shop UPI QR.

### Module 5: Customer Ledger – Udhaar Khata (`FR-LED`)
- **FR-LED-001** *(Must)*: Manage customer profiles (name, phone, WhatsApp, GSTIN, address, pricing tier, credit limit, opening balance, late-fee exemption flag, notification opt-in).
- **FR-LED-002** *(Must)*: Maintain an immutable `ledger_entries` table recording `OPENING_BALANCE`, `SALE_INVOICE`, `PAYMENT_RECEIVED`, `CREDIT_NOTE`, `DEBIT_ADJUSTMENT`, `LATE_FEE`, and `REFUND` with exact debit/credit paise and reconciled balance.
- **FR-LED-003** *(Must)*: Display customer statement with date-range filters, invoice/payment drilldown, ageing buckets (`0-7`, `8-30`, `30+` days), and downloadable Ledger PDF.
- **FR-LED-004** *(Must)*: Enforce strict customer data isolation so `CUSTOMER` users can only read their own profile, invoices, and ledger entries (zero IDOR).

### Module 6: Late Fee Engine (`FR-LF`)
- **FR-LF-001** *(Must)*: Configurable shop-level late-fee rules supporting: `enabled` toggle, `PERCENT_PER_DAY`, `PERCENT_PER_MONTH`, `FLAT_FEE`, `gracePeriodDays`, `maxCapPercent` / `maxCapPaise`, `SIMPLE` vs `COMPOUND` mode, `startDate`, `stopDate`, and per-customer exemption/override.
- **FR-LF-002** *(Must)*: Default late-fee configuration MUST be conservative (e.g., `0.05% per day` simple interest, `7` days grace period, `10%` max cap; never 10%/day).
- **FR-LF-003** *(Must)*: Display active late-fee policy summary clearly on invoices/bills.
- **FR-LF-004** *(Must)*: Execute scheduled daily evaluation via `node-cron` (and authenticated manual trigger for admin/tests) using unique `late_fee_runs` keys so the same overdue period is never billed twice, creating auditable `LATE_FEE` ledger entries.

### Module 7: Notifications (`FR-NTF`)
- **FR-NTF-001** *(Must)*: Define a `NotificationProvider` adapter interface supporting events: `PAYMENT_DUE`, `OVERDUE_PAYMENT`, `PAYMENT_RECEIVED`, `NEW_ITEM_AVAILABLE`, `SHOP_ANNOUNCEMENT`, `OFFER`.
- **FR-NTF-002** *(Must)*: Implement free adapters: In-app notifications center, Web Push (VAPID self-hosted, free), and WhatsApp click-to-chat (`https://wa.me/<phone>?text=...`) with prefilled message, copy, and share actions.
- **FR-NTF-003** *(Should)*: Provide disabled-by-default stub adapters for WhatsApp Cloud API and SMS providers.
- **FR-NTF-004** *(Must)*: Respect customer notification opt-in/opt-out preferences and per-customer/per-event rate limits (cooldown window).

### Module 8: Low Stock & Purchase List (`FR-LS`)
- **FR-LS-001** *(Must)*: Classify item variants into Green (healthy), Amber (approaching reorder level), and Red (at/below reorder level or zero stock).
- **FR-LS-002** *(Must)*: Provide Low-Stock Dashboard Widget, filterable Low-Stock Report, and Supplier-wise Purchase List generator with suggested reorder quantities.
- **FR-LS-003** *(Must)*: Export supplier-wise Purchase List to PDF, Excel (`.xlsx`), and shareable WhatsApp/clipboard text.

### Module 9: Reports & Analytics (`FR-RPT`)
- **FR-RPT-001** *(Must)*: Sales reports across Daily, Weekly, Monthly, Quarterly, Yearly, and custom date ranges, plus Item-wise, Brand-wise, Customer-wise, and Staff-wise breakdowns.
- **FR-RPT-002** *(Must)*: Profit & Margin report strictly gated behind `VIEW_PROFIT` permission (`OWNER` & `ACCOUNTANT` only if permitted; strictly blocked for `STAFF` and `CUSTOMER`).
- **FR-RPT-003** *(Must)*: Inventory velocity analytics: Fast-moving, Slow-moving, and Dead stock reports.
- **FR-RPT-004** *(Must)*: Financial compliance reports: GST Summary (HSN/rate-wise CGST/SGST/IGST), Outstanding Dues & Ageing (`0-7`, `8-30`, `30+`), Purchase Report, Payment Report, and Return Report with charts and PDF/Excel exports.

### Module 10: Payments & UPI Verification (`FR-PAY`)
- **FR-PAY-001** *(Must)*: Shop payment settings for UPI ID (`vpa`), Payee Name, Bank Account details, static/dynamic QR rendering, and payment instructions.
- **FR-PAY-002** *(Must)*: Generate standard `upi://pay?...` deep links and QR codes for exact invoice/outstanding amounts.
- **FR-PAY-003** *(Must)*: Two-step verification workflow: customer/staff can submit a UPI UTR/reference (`PENDING_VERIFICATION`), which NEVER credits the customer ledger until verified by `OWNER` or `ACCOUNTANT` (or authorized `STAFF`), creating an idempotent `VERIFIED` payment and `PAYMENT_RECEIVED` ledger entry.
- **FR-PAY-004** *(Should)*: Provide a `PaymentProvider` adapter interface for future Razorpay/Cashfree integrations (disabled by default).

### Module 11: Returns & Refunds (`FR-RET`)
- **FR-RET-001** *(Must)*: Support partial and full Sales Returns linked to an original invoice (or customer), choosing per-line restock decision (`RESTOCK` -> `SALE_RETURN_IN` vs `DAMAGED` -> `DAMAGE_OUT`/quarantine) and settlement (`CREDIT_NOTE` to ledger vs cash/UPI `REFUND`).
- **FR-RET-002** *(Must)*: Support partial and full Purchase Returns to suppliers (`PURCHASE_RETURN_OUT` movement + supplier return record).
- **FR-RET-003** *(Must)*: Prevent returning more quantity than originally sold/purchased; enforce authorization (`OWNER`, `ACCOUNTANT`, or permitted staff) and log audit trail.

### Module 12: Administration & Backup (`FR-ADM`)
- **FR-ADM-001** *(Must)*: User & Role management (`OWNER`, `STAFF`, `ACCOUNTANT`, `CUSTOMER`) with fine-grained permission matrix enforcement on every API endpoint and UI route.
- **FR-ADM-002** *(Must)*: Shop profile, Tax settings, Invoice prefix/FY settings, Late-Fee settings, Announcements, and immutable Audit Logs viewer with filters.
- **FR-ADM-003** *(Must)*: Full database & JSON data export, automated daily PostgreSQL backup script (`pg_dump`), retention policy, and verified restore procedure (`pg_restore`).

### Module 13: PWA & Offline-Tolerant Billing (`FR-PWA`)
- **FR-PWA-001** *(Must)*: Valid Web App Manifest, install prompt support, and Service Worker caching app shell and catalog snapshots.
- **FR-PWA-002** *(Must)*: Persistent IndexedDB offline billing queue assigning unique `clientOperationId` (UUIDv4) to each offline bill with explicit states (`PENDING`, `SYNCED`, `CONFLICT`, `FAILED`).
- **FR-PWA-003** *(Must)*: Automatic & manual reconnect sync that validates live stock server-side; rejects conflicting bills cleanly with clear user alert without silent negative stock or duplicate billing.

---

## 6. Non-Functional Requirements (`NFR`)
- **NFR-001 (Performance - Realtime):** Stock updates propagate across active authenticated sessions within 1–2 seconds via PostgreSQL `LISTEN/NOTIFY` + SSE.
- **NFR-002 (Performance - Latency):** p95 API latency < 300ms at 20 concurrent users on representative workloads; indexed variant search < 100ms.
- **NFR-003 (Performance - Mobile Load):** First meaningful load < 3 seconds on mid-range Android 4G profile (Lighthouse Performance/PWA/Accessibility targets 90+ where achievable).
- **NFR-004 (Reliability):** 99.5% operational availability target with Docker restart policies, health checks (`/api/health`), and daily verified backups.
- **NFR-005 (Security):** OWASP Top 10 mitigations — Argon2id/bcrypt password hashing, `HttpOnly` secure session cookies, CSRF protection, Zod input validation, parameterized Prisma queries (SQLi prevention), output escaping/CSP (XSS prevention), strict RBAC + IDOR checks, security headers, rate limiting on auth endpoints.
- **NFR-006 (Accessibility):** WCAG 2.1 AA basics — semantic HTML, keyboard navigation, visible focus rings, `aria-label`s, 4.5:1 contrast, ≥44px touch targets on mobile.
- **NFR-007 (Data Integrity):** Zero JS floating-point math for currency; 100% transactional stock + ledger mutations; idempotent billing, payments, and late-fee runs.
- **NFR-008 (Self-Hostability):** Zero paid SaaS dependencies; runnable via `docker compose up` on Windows/Linux PC or VPS.

---

## 7. MoSCoW Prioritization
- **Must Have:** Modules 1–13 core workflows, RBAC, GST, PDF invoices, Udhaar ledger, conservative late-fee engine, offline billing queue, backups, audit logs.
- **Should Have:** Web Push VAPID notifications, barcode label sheets, supplier WhatsApp share links, keyboard billing shortcuts, dark mode toggle.
- **Could Have:** Hinglish helper tooltips, announcement banner management, multi-branch filter readiness.
- **Won't Have (v1.0):** Paid WhatsApp Cloud API live credentials, paid Razorpay/Cashfree merchant checkout, government e-invoice IRP live submission.

---

## 8. Ambiguities, Assumptions & Risks
### Ambiguities Resolved (Safest Business Defaults)
1. **Negative Stock:** Disallowed by default (`allowNegativeStock = false`); only `OWNER` can toggle.
2. **Late Fee Default:** Conservative `0.05%/day` simple interest, 7-day grace period, 10% cap, disabled or clearly shown on bills; never 10%/day.
3. **Financial Year:** Indian FY April 1 – March 31 (`26-27`, etc.).
4. **GST Inclusion:** Each variant stores `taxInclusive` boolean (default `false` — price + GST, or `true` — MRP includes GST), and every sale item stores exact taxable value + CGST + SGST + IGST in paise.
5. **Customer UPI Verification:** Customer-submitted UTR creates `PENDING_VERIFICATION` payment; ledger only updates after `VERIFIED` action by `OWNER` / `ACCOUNTANT` / authorized `STAFF`.

### Key Risks & Mitigations
- **Concurrent Overselling:** Mitigated via PostgreSQL `SELECT ... FOR UPDATE` row lock on `item_variants` inside `prisma.$transaction`.
- **Offline Queue Sync Conflicts:** Mitigated via unique `clientOperationId` idempotency + server-side stock revalidation returning `409 Conflict` with item details rather than silent oversell.
- **Staff Viewing Margins:** Mitigated via server-side DTO projection stripping `purchasePricePaise` and blocking profit endpoints with `403 Forbidden`.
- **Docker Unavailable on Current Dev Host (`BLK-001`):** Mitigated by testing against local PostgreSQL 18 directly and validating Compose/Dockerfiles cleanly.

---

## 9. Paid Upgrade Roadmap (Summary)
Detailed in `docs/12-upgrade-roadmap.md`: Managed PostgreSQL, Managed Cloud Hosting, WhatsApp Business Cloud API, Razorpay/Cashfree Webhooks, SMS Gateways, Native React Native/Capacitor Apps, Multi-Branch Stock Transfers, GST IRP E-Invoicing, and BI Analytics.
