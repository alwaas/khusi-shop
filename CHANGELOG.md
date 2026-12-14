# CHANGELOG

All notable changes to the **Khusi Mobile Accessories Shop — Inventory, Billing & Customer Ledger ERP** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
