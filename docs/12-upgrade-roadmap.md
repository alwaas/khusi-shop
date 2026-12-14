# 12 – Paid Upgrade & Scaling Roadmap

Khusi Mobile Accessories Shop ERP v1.0 runs 100% on free, open-source software. As the business grows, the following optional paid upgrades can be enabled cleanly via existing adapter interfaces (`NotificationProvider`, `PaymentProvider`) and `branchId` multi-branch scoping.

| Upgrade | Purpose | Effort | Required Config / Code Changes |
|---|---|---|---|
| **Managed Cloud Hosting (VPS / PaaS)** | 99.9% uptime, zero hardware maintenance | Low (2–4 hrs) | Deploy `docker-compose.prod.yml` on DigitalOcean/Hetzner/AWS EC2 + point domain DNS to Caddy TLS. |
| **Managed PostgreSQL** | Automated PITR backups & HA failover | Low (1–2 hrs) | Update `DATABASE_URL` in `.env` to managed Postgres connection string with `?sslmode=require`. |
| **WhatsApp Business Cloud API** | Automated background reminders without manual click | Ready (v1.1) | Adapter shipped in `src/server/adapters/notification.ts`; set `WHATSAPP_PHONE_NUMBER_ID` & `WHATSAPP_ACCESS_TOKEN`. |
| **SMS Gateway (MSG91 / Twilio / Textlocal)** | Fallback SMS reminders for non-WhatsApp buyers | Ready (v1.1) | Adapter shipped in `src/server/adapters/notification.ts`; set `SMS_API_URL` & `SMS_API_KEY`. |
| **Razorpay / Cashfree Auto-Payment** | Instant webhook-verified UPI/Card checkout | Ready (v1.1) | HMAC webhook `/api/webhooks/payment` & adapters shipped; set gateway keys & webhook secrets. |
| **Multi-Branch Consolidation** | Stock transfers & consolidated P&L across shops | Complete (v1.1–v1.2) | Branch creation, switcher, `FOR UPDATE` transfers & `/api/branches/consolidated` shipped. |
| **GST IRP E-Invoicing & GSTR-1 JSON** | Official GST portal JSON & IRN statutory support | Complete (v1.2) | GSTR-1 JSON & NIC v1.1 schema shipped; set `NIC_EINVOICE_CLIENT_ID` & `NIC_EINVOICE_CLIENT_SECRET` for live IRP IRNs. |
| **Native Android/iOS Wrapper** | Play Store distribution & hardware scanner SDK | Medium (1 wk) | Wrap PWA using Capacitor (`npx cap add android`) with camera barcode plugin. |
| **Advanced BI / Tally Export & Forecast** | Tally XML export & 90-day demand forecasting | Complete (v1.1–v1.2) | Tally XML (`/api/reports/tally-xml`) & 90-day forecast (`/api/inventory/forecast`) shipped. |
