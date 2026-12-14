# ARCHITECTURE & BUSINESS DECISIONS

This log records all architectural, technology, security, database, UX, and business assumptions made during autonomous execution.

---

## ADR-001: Full-Stack Framework & Runtime
- **Decision**: Next.js (App Router) with React, TypeScript (`strict: true`), Tailwind CSS, and accessible UI primitives (Radix UI / shadcn-style components + Lucide icons).
- **Rationale**: Single unified TypeScript codebase for SSR/CSR frontend, REST API route handlers, PWA assets, and server-side business logic; minimizes operational complexity for a single-shop / future multi-branch deployment on a low-cost VPS or local PC.

## ADR-002: Database & ORM
- **Decision**: PostgreSQL 18 + Prisma ORM (`prisma/schema.prisma`), with row-level locking (`SELECT ... FOR UPDATE`) inside `prisma.$transaction` for stock and invoice sequence mutations.
- **Rationale**: ACID transactions, `BIGINT` / `DECIMAL` support, `LISTEN/NOTIFY` for realtime events, and strong relational integrity. All business entities include `branchId` (defaulting to the primary shop branch) for future multi-branch readiness.

## ADR-003: Financial Precision (Zero Floating-Point Arithmetic)
- **Decision**: Store all monetary values in **integer paise (`BigInt`)** in PostgreSQL (`1 INR = 100 paise`) and perform all percentage, GST, discount, and late-fee calculations using `decimal.js` with `ROUND_HALF_UP` to integer paise.
- **Rationale**: Eliminates IEEE-754 floating-point rounding drift across GST line items, partial payments, ledger running balances, and late-fee compounding.

## ADR-004: Authentication & Session Management
- **Decision**: Custom hardened credential authentication using `@node-rs/argon2` (Argon2id, or `bcryptjs` cost 12 if native addon unavailable in target platform) and database-backed opaque session tokens (`SHA-256` hashed in `sessions` table, raw token in `HttpOnly; SameSite=Lax; Path=/` cookie, `Secure` when served over HTTPS).
- **Rationale**: Supports instant server-side session revocation, role-based access control (`OWNER`, `STAFF`, `ACCOUNTANT`, `CUSTOMER`), strict customer data isolation, rate limiting, and full audit logging without framework beta incompatibilities.

## ADR-005: Realtime Stock Synchronization
- **Decision**: Server-Sent Events (SSE) at `/api/realtime/stream` backed by PostgreSQL `LISTEN/NOTIFY` (`khusi_events` channel) + an in-process event bus and `realtime_events` cursor table for missed-event replay (`?since=<eventId>`).
- **Rationale**: Satisfies the 1–2 second stock sync target across devices natively within Next.js without requiring a separate Socket.IO daemon or Redis server, while handling reconnects and missed-event recovery cleanly.

## ADR-006: PDF, Excel/CSV, and QR Generation
- **Decision**: Use `pdf-lib` + `qrcode` for GST invoice PDFs, customer ledger PDFs, purchase list PDFs, and barcode label sheets; use `exceljs` for Excel (`.xlsx`) import/export and `csv-parse` / `csv-stringify` for CSV.
- **Rationale**: Pure JS/TS libraries require no headless Chromium inside the production Docker image, keep memory usage low on a small VPS, and avoid known vulnerabilities in unmaintained legacy `xlsx` npm builds.

## ADR-007: Scheduled Jobs & Idempotent Late-Fee Engine
- **Decision**: In-app `node-cron` scheduler (plus an authenticated manual/cron trigger endpoint) using PostgreSQL unique constraints (`late_fee_runs` keyed by `branchId + customerId/saleId + periodKey`) to guarantee idempotency.
- **Default Late-Fee Policy**: Disabled or conservative by default: `0.05% per day` (or `1.5% per month` simple interest), **7-day grace period** after due date, **10% maximum cap** of overdue principal, **simple calculation** by default (configurable to flat fee or compound, with start/stop dates and per-customer override). Never applies punitive 10%/day automatically.

## ADR-008: Local PostgreSQL Isolation for Development & Verification
- **Decision**: Because Docker Engine is not installed on the current Windows host and system PostgreSQL credentials are external, use local PostgreSQL 18 binaries (`initdb`, `pg_ctl`, `pg_dump`, `pg_restore`, `psql`) on a workspace-isolated data directory (or test port `5433`) for development, automated integration tests, E2E verification, and backup/restore drills, while keeping `docker-compose.yml` and `docker-compose.prod.yml` cleanly configured for standard port `5432` deployment.
- **Rationale**: Allows full end-to-end verification against real PostgreSQL 18 without modifying host system services or credentials.

## ADR-009: Business Defaults & Ambiguity Resolution
- **Financial Year**: Indian FY (`April 1 – March 31`), e.g., `FY26-27`, invoice numbers formatted `INV/26-27/00001` via a locked `invoice_sequences` row per `(branchId, financialYear)`.
- **Negative Stock**: Prohibited by default (`allowNegativeStock = false` in branch/shop settings; only `OWNER` can enable it explicitly).
- **GST Mode**: Supports intra-state (`CGST + SGST`, 50/50 split) and inter-state (`IGST`) per invoice, defaulting to intra-state, with tax-exclusive or tax-inclusive rate configuration at shop/item level (default: price entered includes or excludes GST explicitly per item `taxInclusive` flag, defaulting to GST-exclusive for B2B wholesale and configurable for retail; line items store exact taxable value, CGST, SGST, IGST, and line total in paise).
- **Customer Portal**: Customers with `CUSTOMER` role can log in to view ONLY their own invoices, ledger statement, payment QR, and submit a UPI payment reference (which enters `PENDING_VERIFICATION` state and never auto-credits the ledger until verified by `OWNER` or `ACCOUNTANT` or authorized `STAFF`).
- **Low Stock Thresholds**: Green (`stock > reorderLevel * 1.5`), Amber (`reorderLevel < stock <= reorderLevel * 1.5` or `stock == reorderLevel && stock > 0`), Red (`stock <= reorderLevel` when `reorderLevel > 0`, or `stock <= 0`).
