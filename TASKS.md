# TASKS – Master Execution Inventory

**Status Legend:** `NOT_STARTED` | `IN_PROGRESS` | `BLOCKED` | `IMPLEMENTED` | `TESTED` | `VERIFIED`

| Task ID | Phase | Module | Task Description | Priority | Dependencies | Status | Related Test IDs | Verification Evidence |
|---|---|---|---|---|---|---|---|---|
| T-001 | Phase 1 | Requirements | Initialize Ralph Loop files, ADR baseline, and complete `docs/01-requirements.md` | P0 | - | VERIFIED | GATE-1 | `docs/01-requirements.md`, `DECISIONS.md`, `TASKS.md` created and reviewed against all 13 modules |
| T-002 | Phase 2 | Architecture | Design system architecture, DB schema, API OpenAPI spec, security & realtime architecture (`docs/02-design.md`) | P0 | T-001 | NOT_STARTED | GATE-2 | - |
| T-003 | Phase 2 | UX & Traceability | Design UX flows/wireframes (`docs/03-ux.md`) and full requirement-to-test matrix (`docs/04-traceability.md`) | P0 | T-001 | NOT_STARTED | GATE-2 | - |
| T-004 | Phase 3 | Project Setup | Initialize Next.js (TS strict), Tailwind, Prisma, PostgreSQL 18 local instance, ESLint, Prettier, `.env.example`, Dockerfiles | P0 | T-002 | NOT_STARTED | INT-HEALTH-01 | - |
| T-005 | Phase 3 | Database & Seed | Author `prisma/schema.prisma`, run migrations, build deterministic idempotent seed script (50+ products, 100+ variants, 10 customers, purchases, sales, payments, returns) | P0 | T-004 | NOT_STARTED | INT-SEED-01 | - |
| T-006 | Phase 3 | Auth & Admin | Implement Argon2id/bcrypt auth, DB sessions, RBAC (`OWNER`, `STAFF`, `ACCOUNTANT`, `CUSTOMER`), user CRUD, settings, audit logs | P0 | T-005 | NOT_STARTED | UNIT-AUTH-*, INT-AUTH-*, E2E-SEC-* | - |
| T-007 | Phase 3 | Item Master | Implement brands, models, categories, items, variants, SKU/barcode uniqueness, fast search, barcode label PDF | P0 | T-005 | NOT_STARTED | UNIT-IM-*, INT-IM-*, E2E-IM-* | - |
| T-008 | Phase 3 | Stock & Realtime | Implement append-only stock movement ledger, `FOR UPDATE` locking, stock reconciliation, SSE + PostgreSQL `LISTEN/NOTIFY` realtime sync | P0 | T-007 | NOT_STARTED | UNIT-INV-*, INT-INV-*, E2E-RT-01 | - |
| T-009 | Phase 3 | Purchases & Import | Implement manual purchase entry, Excel/CSV templates, mapping, validation, duplicate detection, preview, confirmation, error reports, import history | P0 | T-008 | NOT_STARTED | UNIT-IMP-*, INT-IMP-*, E2E-IMP-* | - |
| T-010 | Phase 3 | Billing & Sales | Implement fast billing UI, retail/wholesale/bulk/customer pricing, GST (CGST/SGST/IGST), discounts, partial payments, FY invoice sequence, PDF invoice | P0 | T-008 | NOT_STARTED | UNIT-BIL-*, INT-BIL-*, E2E-BIL-* | - |
| T-011 | Phase 3 | Customer Ledger | Implement customer profiles, credit limits, immutable ledger entries, running balances, statements, ageing, Ledger PDF, customer portal isolation | P0 | T-010 | NOT_STARTED | UNIT-LED-*, INT-LED-*, E2E-LED-* | - |
| T-012 | Phase 3 | Payments & Late Fees | Implement UPI deep link/QR, 2-step UTR verification, `PaymentProvider` interface, configurable late-fee engine + idempotent `node-cron` | P0 | T-011 | NOT_STARTED | UNIT-LF-*, UNIT-PAY-*, INT-LF-*, INT-PAY-* | - |
| T-013 | Phase 3 | Returns | Implement sales returns (partial/full, restock vs damage, credit note/refund) and purchase returns | P0 | T-011 | NOT_STARTED | UNIT-RET-*, INT-RET-*, E2E-RET-* | - |
| T-014 | Phase 3 | Low Stock & Reports | Implement Green/Amber/Red low stock alerts, supplier purchase lists (PDF/Excel/Share), and all sales/profit/GST/ageing/stock reports | P0 | T-013 | NOT_STARTED | UNIT-RPT-*, INT-RPT-*, E2E-RPT-* | - |
| T-015 | Phase 3 | Notifications | Implement `NotificationProvider` adapter, in-app notifications, Web Push, `wa.me` click-to-chat, announcements, opt-in/rate limits | P1 | T-011 | NOT_STARTED | UNIT-NTF-*, INT-NTF-*, E2E-NTF-01 | - |
| T-016 | Phase 3 | PWA & Offline | Implement Web App Manifest, Service Worker, IndexedDB offline billing queue with idempotent sync & stock conflict handling | P0 | T-010 | NOT_STARTED | UNIT-PWA-*, E2E-OFFLINE-01 | - |
| T-017 | Phase 4 | Test Planning | Author comprehensive `docs/05-test-plan.md` covering unit, integration, E2E, k6/autocannon load, security & backup drills | P0 | T-003 | NOT_STARTED | GATE-4 | - |
| T-018 | Phase 5 | Unit & Integration Tests | Implement and execute Vitest unit (>80% critical logic) and PostgreSQL integration suites (including concurrency & oversell races) | P0 | T-016, T-017 | NOT_STARTED | UNIT-*, INT-* | - |
| T-019 | Phase 5 | E2E & Non-Functional Tests | Implement and execute Playwright E2E (desktop + mobile), load tests, security headers/XSS/SQLi/IDOR checks, Lighthouse/a11y, defect resolution (`docs/06-defects.md`, `docs/07-test-report.md`) | P0 | T-018 | NOT_STARTED | E2E-*, NFR-* | - |
| T-020 | Phase 6 | Deployment, Backup & Docs | Finalize prod Docker Compose, Caddy HTTPS config, CI/CD GitHub Actions, execute real `pg_dump` -> `pg_restore` drill, write Hinglish guides & API docs (`docs/08`–`12`, `README.md`) | P0 | T-019 | NOT_STARTED | OPS-BK-01, CI-01 | - |
| T-021 | Phase 7 | Quality Loop & Release | Perform multi-persona quality review (owner, staff, accountant, customer, security, mobile), fix issues, write `docs/FINAL-RELEASE-REPORT.md`, final regression pass | P0 | T-020 | NOT_STARTED | GATE-5, FINAL-REG | - |
