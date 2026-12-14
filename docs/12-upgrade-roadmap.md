# 12 – Paid Upgrade & Scaling Roadmap

Khusi Mobile Accessories Shop ERP v1.0 runs 100% on free, open-source software. As the business grows, the following optional paid upgrades can be enabled cleanly via existing adapter interfaces (`NotificationProvider`, `PaymentProvider`) and `branchId` multi-branch scoping.

| Upgrade | Purpose | Effort | Required Config / Code Changes |
|---|---|---|---|
| **Managed Cloud Hosting (VPS / PaaS)** | 99.9% uptime, zero hardware maintenance | Low (2–4 hrs) | Deploy `docker-compose.prod.yml` on DigitalOcean/Hetzner/AWS EC2 + point domain DNS to Caddy TLS. |
| **Managed PostgreSQL** | Automated PITR backups & HA failover | Low (1–2 hrs) | Update `DATABASE_URL` in `.env` to managed Postgres connection string with `?sslmode=require`. |
| **WhatsApp Business Cloud API** | Automated background reminders without manual click | Medium (1–2 days) | Implement `WhatsAppCloudStubProvider` in `src/server/adapters/notification.ts`; set `WHATSAPP_PHONE_ID` & `WHATSAPP_TOKEN`. |
| **SMS Gateway (MSG91 / Twilio / Textlocal)** | Fallback SMS reminders for non-WhatsApp buyers | Medium (1 day) | Implement `SmsStubProvider` in `src/server/adapters/notification.ts`; add DLT template IDs & API key. |
| **Razorpay / Cashfree Auto-Payment** | Instant webhook-verified UPI/Card checkout | Medium (2–3 days) | Implement `RazorpayStubProvider` / `CashfreeStubProvider` + signed webhook route updating `Payment` to `VERIFIED`. |
| **Multi-Branch Consolidation** | Stock transfers & consolidated P&L across shops | Medium-High (1–2 wks) | Schema already includes `branchId`; add branch switcher UI and inter-branch stock transfer service. |
| **GST IRP E-Invoicing & E-Way Bill** | Mandatory when turnover crosses statutory threshold | High (1–2 wks) | Integrate NIC/GSP API client on `Sale` confirmation to store IRN & signed QR payload. |
| **Native Android/iOS Wrapper** | Play Store distribution & hardware scanner SDK | Medium (1 wk) | Wrap PWA using Capacitor (`npx cap add android`) with camera barcode plugin. |
| **Advanced BI / Tally Export** | Tally XML export & predictive demand forecasting | Medium (3–5 days) | Add Tally XML voucher serializer on `/api/reports/export` and 90-day moving average reorder model. |
