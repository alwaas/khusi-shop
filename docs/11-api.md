# 11 – API Reference Summary

Full machine-readable specification: [`docs/openapi.yaml`](openapi.yaml).

## Authentication & Security
- Cookie session auth (`khusi_session`, `HttpOnly`, `SameSite=Lax`, `Secure` on HTTPS).
- Mutating endpoints validate same-origin `Origin` / `Host` headers.
- All financial inputs accept rupees (parsed via `decimal.js` into integer `BigInt` paise) or exact integers.
- Standard error format: `{ "error": { "code": "...", "message": "...", "details": ... } }`.

## Key Endpoints

| Method & Path | Role / Permission | Description |
|---|---|---|
| `GET /api/health` | Public | DB + Scheduler health probe |
| `POST /api/auth/login` | Public (Rate-limited) | Login & issue session cookie |
| `POST /api/auth/logout` | Authenticated | Revoke session |
| `GET /api/auth/me` | Authenticated | Current user & permission matrix |
| `GET/POST /api/variants` | `VIEW_INVENTORY` / `MANAGE_ITEMS` | Search variants (cost stripped for `STAFF`) & create item+variant |
| `PATCH/DELETE /api/variants/[id]` | `MANAGE_ITEMS` | Edit or soft-deactivate variant |
| `POST /api/variants/labels/pdf` | `VIEW_INVENTORY` | Printable barcode/QR label sheet PDF |
| `GET /api/inventory/movements` | `VIEW_INVENTORY` | Append-only stock ledger |
| `POST /api/inventory/adjustments` | `ADJUST_STOCK` | Manual adjustment / damage write-off |
| `GET /api/inventory/low-stock` | `VIEW_INVENTORY` | Green/Amber/Red classification & reorder list |
| `GET /api/inventory/low-stock/export` | `VIEW_INVENTORY` | Download PDF or XLSX supplier purchase list |
| `GET/POST /api/purchases` | `CREATE_PURCHASE` | List & record supplier purchases |
| `GET /api/imports/template` | `IMPORT_STOCK` | Download `.xlsx` or `.csv` import template |
| `POST /api/imports/preview` | `IMPORT_STOCK` | Parse, map, validate & check duplicates |
| `POST /api/imports/confirm` | `IMPORT_STOCK` | Transactional bulk import + ImportJob |
| `GET /api/imports/jobs` | `IMPORT_STOCK` | Import history & row-level error reports |
| `GET/POST /api/sales` | `VIEW_ALL_SALES` / `CREATE_SALE` | List sales & create idempotent GST bill |
| `GET /api/sales/[id]/pdf` | Staff or Owning Customer | Download GST Invoice PDF |
| `GET/POST /api/customers` | `MANAGE_CUSTOMERS` | Customer directory & creation |
| `GET /api/customers/[id]/ledger` | `VIEW_LEDGER` or Owning Customer | Reconciled Khata statement & ageing |
| `GET /api/customers/[id]/ledger/pdf` | `VIEW_LEDGER` or Owning Customer | Customer Ledger PDF |
| `GET/POST /api/payments` | `SUBMIT_PAYMENT` / `CUSTOMER` | Submit counter payment or pending UTR |
| `POST /api/payments/[id]/verify` | `VERIFY_PAYMENTS` | Verify or reject pending UPI reference |
| `GET/POST /api/returns` | `PROCESS_RETURN` | Sales & purchase returns with restock/damage |
| `GET/PUT /api/late-fees/rules` | `MANAGE_LATE_FEES` | Read & configure late-fee engine |
| `POST /api/late-fees/run` | `MANAGE_LATE_FEES` | Trigger idempotent late-fee assessment |
| `GET/POST/PATCH /api/notifications` | `SEND_NOTIFICATIONS` / Auth | Notifications, `wa.me` reminders & announcements |
| `GET /api/reports/summary` | `VIEW_REPORTS` (`VIEW_PROFIT` for profit) | Sales, GST, velocity, ageing & gated profit |
| `GET /api/reports/export` | `VIEW_REPORTS` | Multi-sheet Excel report export |
| `GET /api/realtime/stream` | Authenticated | SSE stream backed by PostgreSQL `LISTEN/NOTIFY` |
| `GET/POST/PATCH /api/admin/users` | `MANAGE_USERS` | Staff & customer portal user management |
| `GET/PUT /api/admin/settings` | `MANAGE_SETTINGS` | Shop, tax, UPI & credit settings |
| `GET /api/admin/audit-logs` | `VIEW_AUDIT_LOGS` | Immutable audit trail |
| `GET /api/admin/export` | `EXPORT_DATA` | Full JSON business export |
| `GET /api/portal/summary` | `CUSTOMER` | Isolated customer self-service portal data |
| `GET/POST /api/branches` | Authenticated / `MANAGE_SETTINGS` | List branches & create new shop branch |
| `POST /api/branches/switch` | `OWNER`, `ACCOUNTANT`, `STAFF` | Switch active session branch context |
| `GET/POST /api/branches/transfers` | `VIEW_INVENTORY` / `ADJUST_STOCK` | List & execute atomic inter-branch stock transfers |
| `GET /api/branches/consolidated` | `VIEW_REPORTS` (`VIEW_PROFIT` for profit) | Cross-branch consolidated P&L, dues & stock valuation |
| `GET /api/inventory/forecast` | `VIEW_INVENTORY` | 90-day moving-average demand forecast & smart reorder list |
| `GET /api/reports/tally-xml` | `VIEW_REPORTS` | Export Tally Prime compatible Sales & Purchase XML vouchers |
| `GET /api/reports/gstr1-json` | `VIEW_REPORTS` | Export Indian GST Offline Tool compatible GSTR-1 JSON |
| `GET/POST /api/sales/[id]/einvoice` | `VIEW_ALL_SALES` / `CREATE_SALE` | Download NIC e-Invoice v1.1 JSON or submit IRN when enabled |
| `GET /api/sales/[id]/receipt` | Staff or Owning Customer | Download compact 80mm thermal POS receipt PDF |
| `GET /api/sales/[id]/eway-bill` | `VIEW_ALL_SALES` | Export NIC E-Way Bill JSON (`1.0.0823`) for dispatch |
| `GET/POST /api/suppliers` | `CREATE_PURCHASE` | List active suppliers with payable balances & add new supplier |
| `GET/POST /api/suppliers/[id]/ledger` | `CREATE_PURCHASE` | Supplier Payable Khata statement & idempotent supplier payment |
| `GET/POST /api/expenses` | `VIEW_REPORTS` / `CREATE_PURCHASE` | Daily cashbook drawer, operating expenses & Net Profit (`VIEW_PROFIT`) |
| `GET/POST /api/quotations` | `VIEW_ALL_SALES` / `CREATE_SALE` | List & create stock-free Proforma Quotations / Estimates |
| `POST /api/quotations/[id]/convert` | `CREATE_SALE` | Atomically convert Quotation into a GST Invoice (`CONVERTED`) |
| `GET /api/quotations/[id]/pdf` | Staff or Owning Customer | Download Proforma Estimate PDF |
| `GET/POST /api/warranty` | `VIEW_INVENTORY` / `PROCESS_RETURN` | List & register customer Warranty / Serial / IMEI claims |
| `PATCH /api/warranty/[id]` | `PROCESS_RETURN` | Resolve claim (`REPLACED` / `REPAIRED` / `REJECTED`) with atomic replacement guard |
| `GET /api/cron/late-fees` | `Bearer CRON_SECRET` | Vercel Serverless Cron endpoint for daily idempotent late-fee assessment |
| `GET /api/admin/adapters` | `MANAGE_SETTINGS` | Inspect runtime enabled/disabled status of paid adapters |
| `POST /api/webhooks/payment` | Signed HMAC Webhook | Process Razorpay/Cashfree HMAC-verified payment webhooks |
