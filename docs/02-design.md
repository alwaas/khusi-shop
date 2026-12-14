# 02 – System Architecture, Database & Security Design
**Project:** Khusi Mobile Accessories Shop — Inventory, Billing & Customer Ledger ERP  
**Version:** 1.0.0  

---

## 1. High-Level System Architecture

```mermaid
flowchart TB
    subgraph Clients["Client Devices (Desktop, Tablet, Mobile PWA)"]
        UI["Next.js App Router UI (React + Tailwind + Radix)"]
        SW["Service Worker + IndexedDB Offline Billing Queue"]
        SSEClient["EventSource (/api/realtime/stream)"]
    end

    subgraph Server["Next.js Application Server (Node.js 22)"]
        MW["Auth & RBAC Middleware + CSRF + Rate Limiter"]
        API["REST API Route Handlers (Zod Validated)"]
        Services["Domain Services (Billing, Stock, Ledger, LateFee, Import, Reports, PDF)"]
        Cron["node-cron Scheduler (Idempotent Late Fee & Due Reminders)"]
        PGNotify["PG LISTEN/NOTIFY + In-Memory Event Bus"]
        Adapters["NotificationProvider & PaymentProvider Adapters"]
    end

    subgraph Data["Persistence & Storage"]
        PG[("PostgreSQL 18 (ACID, Row Locks, BigInt Paise)")]
        Backups["Daily pg_dump Backups + Restore Verification"]
    end

    UI <-->|HTTPS / JSON| MW
    SW -->|Idempotent Sync| MW
    SSEClient <-->|SSE Stream| PGNotify
    MW --> API --> Services
    Services --> PG
    Services --> PGNotify
    Services --> Adapters
    Cron --> Services
    PG <-->|LISTEN / NOTIFY| PGNotify
    PG --> Backups
```

---

## 2. Module Boundaries & Folder Structure

```text
khusi-shop/
├── prisma/
│   ├── schema.prisma          # Complete relational schema (branch-ready)
│   ├── migrations/            # Versioned SQL migrations
│   └── seed.ts                # Deterministic realistic seed data
├── public/
│   ├── manifest.webmanifest   # Installable PWA manifest
│   ├── sw.js                  # Service worker (app shell + offline API fallback)
│   └── icons/                 # PWA icons (192x192, 512x512)
├── src/
│   ├── app/                   # Next.js App Router pages & API routes
│   │   ├── (auth)/login/      # Login screen
│   │   ├── (erp)/             # Authenticated shop ERP workspace
│   │   │   ├── dashboard/     # KPIs, low-stock alerts, revenue chart
│   │   │   ├── billing/       # <30s POS & wholesale billing + offline queue
│   │   │   ├── inventory/     # Item master, variants, stock ledger, adjustments
│   │   │   ├── purchases/     # Manual purchases & Excel/CSV bulk import
│   │   │   ├── customers/     # Customers, Udhaar khata, statements, payments
│   │   │   ├── returns/       # Sales & purchase returns
│   │   │   ├── reports/       # Sales, profit (gated), GST, ageing, stock velocity
│   │   │   ├── notifications/ # In-app notifications, announcements, reminders
│   │   │   └── admin/         # Users, roles, shop/tax/late-fee settings, audit, backups
│   │   ├── portal/            # Isolated Customer Portal (CUSTOMER role only)
│   │   └── api/               # REST & SSE API route handlers
│   ├── components/            # Accessible UI components (buttons, modals, tables, QR)
│   ├── lib/                   # Pure utilities: money.ts (BigInt/Decimal), gst.ts, late-fee.ts, auth.ts, idempotency.ts
│   └── server/
│       ├── db.ts              # Prisma singleton
│       ├── rbac.ts            # Role & permission checks + field stripping
│       ├── realtime.ts        # PG LISTEN/NOTIFY + SSE fanout + replay buffer
│       ├── pdf/               # pdf-lib generators (Invoice, Ledger, Labels, Purchase List)
│       ├── jobs/              # node-cron late-fee & due reminder scheduler
│       ├── adapters/          # NotificationProvider & PaymentProvider implementations
│       └── services/          # Transactional domain services
├── scripts/
│   ├── backup.sh / backup.ps1 # Daily pg_dump + retention
│   └── restore.sh / restore.ps1
├── tests/
│   ├── unit/                  # Vitest pure business-logic unit tests
│   ├── integration/           # Real PostgreSQL transactional & concurrency tests
│   ├── e2e/                   # Playwright desktop & mobile end-to-end tests
│   └── load/                  # autocannon / k6 load test scripts
├── Dockerfile
├── docker-compose.yml
├── docker-compose.prod.yml
└── Caddyfile
```

---

## 3. Database Architecture & Entity Relationship Diagram

All core business tables carry `branchId` (`branches.id`) and UTC timestamps. Monetary fields use `BIGINT` in integer **paise** (`1 INR = 100 paise`).

```mermaid
erDiagram
    branches ||--o{ users : employs
    roles ||--o{ users : assigns
    branches ||--o{ customers : serves
    branches ||--o{ suppliers : sources_from
    brands ||--o{ models : owns
    brands ||--o{ items : categorizes
    categories ||--o{ items : groups
    items ||--o{ item_variants : has
    suppliers ||--o{ item_variants : supplies
    item_variants ||--o{ stock_movements : tracks
    branches ||--o{ purchases : records
    purchases ||--o{ purchase_items : contains
    branches ||--o{ sales : issues
    customers ||--o{ sales : billed_to
    sales ||--o{ sale_items : contains
    customers ||--o{ payments : submits
    sales ||--o{ payments : settles
    customers ||--o{ ledger_entries : maintains
    branches ||--o{ late_fee_rules : configures
    customers ||--o{ notifications : receives
    branches ||--o{ announcements : publishes
    branches ||--o{ import_jobs : logs
    users ||--o{ audit_logs : performs
    branches ||--o{ settings : stores
```

### Mandatory Table Inventory (25+ tables)
1. `branches` — shop branch master (`id`, `code`, `name`, `address`, `phone`, `gstin`, `isDefault`).
2. `roles` — `OWNER`, `STAFF`, `ACCOUNTANT`, `CUSTOMER` + JSON permission matrix.
3. `users` — `id`, `branchId`, `roleId`, `customerId` (nullable for portal customers), `name`, `email`, `phone`, `passwordHash` (Argon2id/bcrypt), `customPermissions`, `isActive`.
4. `sessions` — opaque token SHA-256 hash, `userId`, `expiresAt`, `ipAddress`, `userAgent`.
5. `customers` — `id`, `branchId`, `name`, `phone`, `whatsappPhone`, `email`, `gstin`, `address`, `pricingTier`, `creditLimitPaise`, `openingBalancePaise`, `currentBalancePaise`, `lateFeeExempt`, `notifyOptIn`, `isActive`.
6. `customer_variant_prices` — customer-specific custom pricing overrides per `itemVariantId`.
7. `suppliers` — `id`, `branchId`, `name`, `phone`, `email`, `gstin`, `address`, `paymentTerms`, `isActive`.
8. `brands` — mobile accessory brands (`Apple`, `Samsung`, `OnePlus`, `Boat`, `Anker`, `Spigen`, `Generic`, etc.).
9. `models` — phone models (`iPhone 15`, `Galaxy S24`, `Redmi Note 13`, `Universal`, etc.) linked to `brandId` (or device brand).
10. `categories` — `Tempered Glass`, `Back Cover`, `Charging Cable`, `Adapter`, `Earbuds`, `Neckband`, `Power Bank`, `Battery`, `Display/Spare`, etc.
11. `items` — base product grouping (`name`, `brandId`, `modelId`, `categoryId`, `hsnCode`, `gstPercent`, `taxInclusive`, `unit`).
12. `item_variants` — concrete sellable SKU (`variantName`, `colour`, `qualityGrade`, `sku`, `barcode`, `purchasePricePaise`, `retailPricePaise`, `wholesalePricePaise`, `bulkPricePaise`, `bulkMinQty`, `supplierId`, `rackLocation`, `reorderLevel`, `stockQty`, `isActive`).
13. `stock_movements` — **append-only** immutable stock ledger (`movementType`, `quantityDelta`, `balanceAfter`, `unitCostPaise`, `referenceType`, `referenceId`, `reason`, `performedByUserId`, `createdAt`).
14. `purchases` & `purchase_items` — supplier purchase headers, invoice numbers, tax totals, and line items.
15. `invoice_sequences` — `(branchId, financialYear, lastSeq)` locked via `FOR UPDATE` during billing.
16. `sales` & `sale_items` — sales headers (`invoiceNumber`, `financialYear`, `idempotencyKey`, `pricingTier`, `subtotalPaise`, `discountPaise`, `cgstPaise`, `sgstPaise`, `igstPaise`, `grandTotalPaise`, `paidPaise`, `duePaise`, `dueDate`, `status`) and line items.
17. `payments` — payment records (`paymentMode`, `amountPaise`, `utrReference`, `status`: `PENDING_VERIFICATION` | `VERIFIED` | `REJECTED`, `verifiedByUserId`, `idempotencyKey`).
18. `ledger_entries` — **immutable** customer Udhaar ledger (`entryType`, `debitPaise`, `creditPaise`, `balanceAfterPaise`, `referenceType`, `referenceId`, `description`, `idempotencyKey`).
19. `late_fee_rules` — configurable rule per branch (`enabled`, `feeType`, `rateBps`, `flatFeePaise`, `gracePeriodDays`, `maxCapPercentBps`, `maxCapPaise`, `calculationMode`, `startDate`, `stopDate`).
20. `late_fee_runs` — idempotency lock table (`branchId`, `saleId`, `periodKey`, `feePaise`, `ledgerEntryId`).
21. `returns` & `return_items` — sales returns & purchase returns with restock disposition (`RESTOCK` vs `DAMAGED`) and financial settlement (`CREDIT_NOTE` vs `REFUND`).
22. `notifications` — in-app + delivery log (`eventType`, `channel`, `customerId`, `userId`, `title`, `message`, `status`, `cooldownKey`).
23. `push_subscriptions` — Web Push VAPID endpoint & keys per user.
24. `announcements` — shop announcements & offers visible in ERP & customer portal.
25. `import_jobs` — Excel/CSV import tracking (`fileName`, `totalRows`, `successRows`, `errorRows`, `errorReportJson`, `status`).
26. `audit_logs` — immutable security & financial audit trail (`actorUserId`, `action`, `entityType`, `entityId`, `metadataJson`, `ipAddress`).
27. `settings` — branch-level JSON/typed settings (`shopName`, `upiVpa`, `upiPayeeName`, `bankDetails`, `gstin`, `stateCode`, `invoicePrefix`, `allowNegativeStock`, `creditLimitMode`).

---

## 4. Data Integrity & Concurrency Rules
1. **Zero Floating-Point Money:** Every amount is stored as `BigInt` paise. All GST, discount, and late-fee math uses `decimal.js` (`precision: 20`, `ROUND_HALF_UP`) returning `bigint` paise.
2. **Row-Level Locking on Stock:** Every sale, purchase, return, or adjustment executes inside `prisma.$transaction`, acquires `SELECT id, "stockQty" FROM item_variants WHERE id = $1 FOR UPDATE`, checks `stockQty + delta >= 0` (unless `allowNegativeStock === true`), inserts into `stock_movements`, and updates `stockQty`.
3. **Invoice Sequence Safety:** Inside the same sale transaction, `SELECT ... FROM invoice_sequences WHERE "branchId" = $1 AND "financialYear" = $2 FOR UPDATE` guarantees monotonic, gap-free, unique invoice numbers under concurrent requests.
4. **Idempotency Keys:** `sales.idempotencyKey`, `payments.idempotencyKey`, `ledger_entries.idempotencyKey`, and `late_fee_runs(branchId, saleId, periodKey)` carry unique database constraints. Retried requests return the existing confirmed resource safely without double-charging or double-deducting stock.
5. **Reconciliation Functions:**
   - `reconcileStock(variantId)`: asserts `variant.stockQty === SUM(stock_movements.quantityDelta)`.
   - `reconcileCustomerLedger(customerId)`: asserts `customer.currentBalancePaise === customer.openingBalancePaise + SUM(debitPaise - creditPaise)`.

---

## 5. Realtime Architecture
- **Transport:** Authenticated Server-Sent Events (`GET /api/realtime/stream?since=<cursor>`).
- **Backend Fanout:** After committing stock/sale/payment transactions, the service inserts an entry into `realtime_events` (`id`, `branchId`, `eventType`, `payloadJson`, `createdAt`) and executes `SELECT pg_notify('khusi_events', ...)`.
- **Events:**
  - `stock.updated`: `{ variantId, sku, newStockQty, movementType, timestamp }`
  - `sale.created`: `{ saleId, invoiceNumber, grandTotalPaise, staffId }`
  - `payment.updated`: `{ paymentId, customerId, status, amountPaise }`
  - `notification.created`: `{ notificationId, userId, title }`
- **Authorization:** `CUSTOMER` role receives ONLY events scoped to `customerId`; `STAFF` receives stock/sale events without purchase cost fields; `OWNER`/`ACCOUNTANT` receive full branch events.
- **Reconnection & Recovery:** Browser `EventSource` automatically reconnects with `Last-Event-ID`; server replays missed events from `realtime_events WHERE id > lastId`. If cursor is older than retention window, server sends `resync.required` triggering client React state refresh.

---

## 6. Security Architecture
- **Authentication:** Argon2id (`@node-rs/argon2`) password hashing (with automatic `bcryptjs` cost-12 compatibility fallback documented in ADR-004); random 32-byte session tokens stored as SHA-256 digest in `sessions` with `HttpOnly`, `SameSite=Lax`, `Path=/`, and `Secure` in production HTTPS.
- **RBAC Matrix:**
  - `OWNER`: Full access including profit reports, purchase costs, user/role management, late-fee rules, backup/restore, negative-stock override.
  - `ACCOUNTANT`: Purchases, imports, billing, customer ledger, payment verification, returns, GST/financial/profit reports (if granted `VIEW_PROFIT`), audit log read.
  - `STAFF`: Billing, item lookup (NO purchase price, NO profit margins), customer dues view, UTR submission, low-stock view. Cannot adjust stock unless granted `ADJUST_STOCK`, cannot verify payments unless granted `VERIFY_PAYMENTS`.
  - `CUSTOMER`: Strictly isolated `/portal` + `/api/portal/*` endpoints scoped to `session.user.customerId`. Any attempt to access admin/ERP routes or another customer's ID returns `403 Forbidden`.
- **OWASP Protections:**
  - CSRF: Origin/Referer verification on mutating routes + `SameSite=Lax` cookies.
  - XSS: React JSX escaping + strict `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`.
  - SQLi: Parameterized Prisma queries and `$queryRaw` tagged templates only.
  - IDOR: Every single-record endpoint scopes `WHERE id = $id AND branchId = $branchId` and for `CUSTOMER` enforces `customerId = session.customerId`.
  - Rate Limiting: Sliding-window in-memory limiter on `/api/auth/login` (max 10 attempts / 15 min per IP+email) and customer UTR submissions.

---

## 7. API Design & OpenAPI 3 Specification
Full OpenAPI 3.0.3 YAML specification is published in [`docs/openapi.yaml`](file:///d:/Projects/khusi-shop/docs/openapi.yaml).
Standard error envelope:
```json
{
  "error": {
    "code": "INSUFFICIENT_STOCK",
    "message": "Only 2 units available for SKU-TG-IP15",
    "details": { "variantId": "...", "available": 2, "requested": 5 }
  }
}
```
Standard paginated envelope:
```json
{
  "data": [],
  "meta": { "page": 1, "pageSize": 25, "total": 140, "totalPages": 6 }
}
```

---

## 8. Deployment Architecture & Environment Variables

```mermaid
flowchart LR
    Internet((HTTPS / LAN)) --> Caddy["Caddy Reverse Proxy (Auto Let's Encrypt TLS)"]
    Caddy --> App["Khusi ERP Next.js Container (:3000)"]
    App --> DB[("PostgreSQL 18 Container (:5432)")]
    Backup["Backup Sidecar / Cron (pg_dump -> /backups)"] --> DB
```

| Variable | Required | Description | Example |
|---|---|---|---|
| `DATABASE_URL` | Yes | PostgreSQL connection string | `postgresql://khusi:secret@localhost:5432/khusi_erp` |
| `SESSION_SECRET` | Yes | 32+ char secret for cookie/CSRF signing | `change-me-in-prod-32-chars-min` |
| `APP_URL` | Yes | Base public URL of the application | `http://localhost:3000` |
| `NODE_ENV` | Yes | `development` \| `production` \| `test` | `production` |
| `VAPID_PUBLIC_KEY` | No | Optional free Web Push public key | `""` |
| `VAPID_PRIVATE_KEY` | No | Optional free Web Push private key | `""` |
| `VAPID_SUBJECT` | No | Contact URI for Web Push | `mailto:admin@khusishop.local` |
| `ENABLE_CRON_SCHEDULER` | No | Enable in-process `node-cron` jobs | `true` |
| `BACKUP_DIR` | No | Directory for `pg_dump` backups | `./backups` |
