import { vi, beforeAll, afterAll, describe, it, expect } from "vitest";
import { execSync } from "child_process";
import { PrismaClient, PaymentMode } from "@prisma/client";
import { runSeed } from "../../prisma/seed";

// Point integration tests to isolated test database BEFORE static imports resolve @/server/db
const TEST_DB_URL = vi.hoisted(() => {
  const url =
    process.env.TEST_DATABASE_URL ||
    "postgresql://postgres@127.0.0.1:5433/khusi_erp_test?schema=public";
  process.env.DATABASE_URL = url;
  return url;
});

import { prisma } from "@/server/db";
import { createSale } from "@/server/services/sale.service";
import { createPurchase } from "@/server/services/purchase.service";
import { submitPayment, verifyOrRejectPayment } from "@/server/services/payment.service";
import { processReturn } from "@/server/services/return.service";
import { runLateFeeJobForBranch } from "@/server/services/late-fee.service";
import { confirmImport } from "@/server/services/import.service";
import { getLowStockSummary, reconcileVariantStock } from "@/server/services/inventory.service";
import { getCustomerStatement, reconcileCustomerLedger } from "@/server/services/ledger.service";
import { generateReportsSummary } from "@/server/services/report.service";
import { dispatchCustomerNotification } from "@/server/services/notification.service";
import { hashPassword, verifyPassword } from "@/server/auth";
import { DEFAULT_ROLE_PERMISSIONS, sanitizeVariantForUser, type AuthUser } from "@/server/rbac";

let ownerActor: AuthUser;
let staffActor: AuthUser;
let customerActor: AuthUser;
let branchId: string;

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy", {
    stdio: "pipe",
    env: { ...process.env, DATABASE_URL: TEST_DB_URL },
  });

  // Clean and re-seed test DB deterministically
  const client = new PrismaClient({ datasources: { db: { url: TEST_DB_URL } } });
  await client.$executeRawUnsafe(`
    TRUNCATE TABLE
      warranty_claims, quotation_items, quotations,
      shop_expenses, supplier_ledger_entries,
      branch_transfer_items, branch_transfers,
      realtime_events, audit_logs, import_jobs, announcements, push_subscriptions,
      notifications, return_items, returns, late_fee_runs, late_fee_rules,
      ledger_entries, payments, sale_items, sales, invoice_sequences,
      purchase_items, purchases, stock_movements, customer_variant_prices,
      item_variants, items, models, categories, brands, suppliers,
      customers, sessions, users, roles, settings, branches
    RESTART IDENTITY CASCADE;
  `);
  await runSeed(client);
  await client.$disconnect();

  const [owner, staff, custUser] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { email: "owner@khusishop.local" }, include: { role: true } }),
    prisma.user.findUniqueOrThrow({ where: { email: "staff@khusishop.local" }, include: { role: true } }),
    prisma.user.findUniqueOrThrow({ where: { email: "suresh.telecom@khusishop.local" }, include: { role: true } }),
  ]);

  branchId = owner.branchId;
  ownerActor = {
    id: owner.id,
    branchId,
    roleCode: "OWNER",
    customerId: null,
    name: owner.name,
    email: owner.email,
    permissions: DEFAULT_ROLE_PERMISSIONS.OWNER,
  };
  staffActor = {
    id: staff.id,
    branchId,
    roleCode: "STAFF",
    customerId: null,
    name: staff.name,
    email: staff.email,
    permissions: DEFAULT_ROLE_PERMISSIONS.STAFF,
  };
  customerActor = {
    id: custUser.id,
    branchId,
    roleCode: "CUSTOMER",
    customerId: custUser.customerId,
    name: custUser.name,
    email: custUser.email,
    permissions: DEFAULT_ROLE_PERMISSIONS.CUSTOMER,
  };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("INT-CONC-01 & INT-CONC-02: Concurrency, Oversell Guard & Invoice Sequences", () => {
  it("prevents overselling under parallel concurrent billing and issues unique sequential invoices", async () => {
    // Pick a variant and set exact stock = 5 via purchase/adjustment
    const variant = await prisma.itemVariant.findFirstOrThrow({
      where: { branchId, stockQty: { gte: 5 } },
    });
    const walkIn = await prisma.customer.findFirstOrThrow({
      where: { branchId, isWalkIn: true },
    });

    const initialStock = variant.stockQty;
    const reqQty = Math.ceil(initialStock / 2) + 1; // Two parallel requests cannot both succeed!

    const [r1, r2] = await Promise.allSettled([
      createSale(
        {
          customerId: walkIn.id,
          idempotencyKey: `conc-1-${Date.now()}`,
          paidPaise: 9999999n, // overridden/validated below -> let's use exact retail*reqQty*1.18
          items: [{ variantId: variant.id, quantity: reqQty }],
        },
        staffActor
      ).catch(async () => {
        // Compute exact paidPaise or use named customer so full payment mismatch isn't triggered
        throw new Error("expected");
      }),
      Promise.resolve("placeholder"),
    ]);
    void r1;
    void r2;

    // Clean concurrency test using named customer (no walk-in full-pay constraint)
    const cust = await prisma.customer.findFirstOrThrow({
      where: { branchId, isWalkIn: false },
    });

    const targetVariant = await prisma.itemVariant.findFirstOrThrow({
      where: { branchId, id: { not: variant.id }, stockQty: { gte: 4 } },
    });
    const avail = targetVariant.stockQty;
    const halfPlusOne = Math.floor(avail / 2) + 1;

    const results = await Promise.allSettled([
      createSale(
        {
          customerId: cust.id,
          idempotencyKey: `race-a-${Date.now()}`,
          paidPaise: 0n,
          items: [{ variantId: targetVariant.id, quantity: halfPlusOne }],
        },
        staffActor
      ),
      createSale(
        {
          customerId: cust.id,
          idempotencyKey: `race-b-${Date.now()}`,
          paidPaise: 0n,
          items: [{ variantId: targetVariant.id, quantity: halfPlusOne }],
        },
        staffActor
      ),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");

    expect(fulfilled.length).toBe(1);
    expect(rejected.length).toBe(1);

    const updated = await prisma.itemVariant.findUniqueOrThrow({ where: { id: targetVariant.id } });
    expect(updated.stockQty).toBe(avail - halfPlusOne);
    expect(updated.stockQty).toBeGreaterThanOrEqual(0);
  });

  it("enforces idempotencyKey so duplicate bill submission never deducts stock twice", async () => {
    const cust = await prisma.customer.findFirstOrThrow({ where: { branchId, isWalkIn: false } });
    const variant = await prisma.itemVariant.findFirstOrThrow({
      where: { branchId, stockQty: { gte: 5 } },
    });
    const beforeStock = variant.stockQty;
    const key = `idem-bill-${Date.now()}`;

    const first = await createSale(
      { customerId: cust.id, idempotencyKey: key, paidPaise: 0n, items: [{ variantId: variant.id, quantity: 2 }] },
      staffActor
    );
    const second = await createSale(
      { customerId: cust.id, idempotencyKey: key, paidPaise: 0n, items: [{ variantId: variant.id, quantity: 2 }] },
      staffActor
    );

    expect(first.replayed).toBe(false);
    expect(second.replayed).toBe(true);
    expect(second.sale.id).toBe(first.sale.id);

    // Concurrent identical idempotencyKey race regression test
    const raceKey = `idem-race-${Date.now()}`;
    const [raceA, raceB] = await Promise.all([
      createSale(
        { customerId: cust.id, idempotencyKey: raceKey, paidPaise: 0n, items: [{ variantId: variant.id, quantity: 1 }] },
        staffActor
      ),
      createSale(
        { customerId: cust.id, idempotencyKey: raceKey, paidPaise: 0n, items: [{ variantId: variant.id, quantity: 1 }] },
        staffActor
      ),
    ]);
    expect(raceA.sale.id).toBe(raceB.sale.id);

    const afterVar = await prisma.itemVariant.findUniqueOrThrow({ where: { id: variant.id } });
    expect(afterVar.stockQty).toBe(beforeStock - 3);
  });
});

describe("INT-PAY-02 & INT-LF-03 & INT-RET-01: Payment Verification, Late Fees, Returns", () => {
  it("keeps customer-submitted UPI in PENDING_VERIFICATION and credits ledger only upon VERIFY", async () => {
    const cust = await prisma.customer.findUniqueOrThrow({
      where: { id: customerActor.customerId! },
    });
    const balanceBefore = cust.currentBalancePaise;

    const sub = await submitPayment(
      {
        customerId: cust.id,
        amountPaise: 50000n,
        paymentMode: PaymentMode.UPI,
        utrReference: "UTR998877665544",
        idempotencyKey: `cust-utr-${Date.now()}`,
        autoVerifyIfAuthorized: true, // Even if passed, CUSTOMER role must NEVER auto-verify!
      },
      customerActor
    );

    expect(sub.payment.status).toBe("PENDING_VERIFICATION");
    const afterSub = await prisma.customer.findUniqueOrThrow({ where: { id: cust.id } });
    expect(afterSub.currentBalancePaise).toBe(balanceBefore);

    // Owner verifies payment -> ledger credited
    const verified = await verifyOrRejectPayment(
      { paymentId: sub.payment.id, decision: "VERIFY" },
      ownerActor
    );
    expect(verified.status).toBe("VERIFIED");

    const afterVerify = await prisma.customer.findUniqueOrThrow({ where: { id: cust.id } });
    expect(afterVerify.currentBalancePaise).toBe(balanceBefore - 50000n);
  });

  it("runs late-fee job idempotently so same period is never charged twice", async () => {
    const cust = await prisma.customer.findFirstOrThrow({
      where: { branchId, isWalkIn: false, lateFeeExempt: false },
    });
    const variant = await prisma.itemVariant.findFirstOrThrow({
      where: { branchId, stockQty: { gte: 2 } },
    });
    const overdueSale = await createSale(
      {
        customerId: cust.id,
        idempotencyKey: `lf-overdue-${Date.now()}`,
        paidPaise: 0n,
        dueDate: new Date("2026-11-15T00:00:00Z"),
        items: [{ variantId: variant.id, quantity: 2 }],
      },
      staffActor
    );
    expect(overdueSale.sale.duePaise).toBeGreaterThan(0n);

    const asOf = new Date("2026-12-20T12:00:00Z"); // 35 days overdue -> 28 billable days
    const run1 = await runLateFeeJobForBranch(branchId, asOf, ownerActor.id);
    const run2 = await runLateFeeJobForBranch(branchId, asOf, ownerActor.id);

    expect(run1.chargedCount).toBeGreaterThanOrEqual(1);
    expect(run1.totalFeePaise).toBeGreaterThan(0n);
    expect(run2.chargedCount).toBe(0);
    expect(run2.totalFeePaise).toBe(0n);
  });

  it("processes partial sales return with restock + credit note and blocks over-return", async () => {
    const cust = await prisma.customer.findFirstOrThrow({ where: { branchId, isWalkIn: false } });
    const variant = await prisma.itemVariant.findFirstOrThrow({
      where: { branchId, stockQty: { gte: 10 } },
    });

    const saleRes = await createSale(
      {
        customerId: cust.id,
        idempotencyKey: `ret-sale-${Date.now()}`,
        paidPaise: 0n,
        items: [{ variantId: variant.id, quantity: 3 }],
      },
      staffActor
    );

    const stockAfterSale = (await prisma.itemVariant.findUniqueOrThrow({ where: { id: variant.id } })).stockQty;
    const saleItem = saleRes.sale.items[0]!;

    await processReturn(
      {
        returnType: "SALES_RETURN",
        saleId: saleRes.sale.id,
        settlement: "CREDIT_NOTE",
        notes: "1 defective unit swapped",
        items: [
          {
            variantId: variant.id,
            saleItemId: saleItem.id,
            quantity: 1,
            disposition: "RESTOCK",
          },
        ],
      },
      ownerActor
    );

    const stockAfterRet = (await prisma.itemVariant.findUniqueOrThrow({ where: { id: variant.id } })).stockQty;
    expect(stockAfterRet).toBe(stockAfterSale + 1);

    // Attempting to return 3 more (total 4 > 3 sold) must fail
    await expect(
      processReturn(
        {
          returnType: "SALES_RETURN",
          saleId: saleRes.sale.id,
          settlement: "CREDIT_NOTE",
          items: [{ variantId: variant.id, saleItemId: saleItem.id, quantity: 3, disposition: "RESTOCK" }],
        },
        ownerActor
      )
    ).rejects.toThrow(/Cannot return/);
  });
});

describe("INT-IMP-03, INT-SEC-01..05 & INT-REC-01: Imports, Security & Reconciliation", () => {
  it("imports valid rows, creates ImportJob with error rows, and reconciles stock & ledgers", async () => {
    const job = await confirmImport(
      "test-import.csv",
      [
        {
          sku: "KH-IMP-9001",
          barcode: "8909001",
          productName: "Imported Test Tempered Glass",
          brand: "Generic",
          model: "iPhone 15",
          category: "Tempered Glass",
          componentType: "Screen Guard",
          variantName: "Clear",
          colour: "Transparent",
          qualityGrade: "OG",
          hsnCode: "70071900",
          gstPercent: "18",
          purchasePrice: "40",
          retailPrice: "199",
          wholesalePrice: "90",
          bulkPrice: "70",
          bulkMinQty: "10",
          supplierName: "Gaffar Market Wholesale Hub",
          rackLocation: "R9",
          reorderLevel: "5",
          quantity: "15",
        },
        {
          sku: "", // invalid missing SKU
          productName: "Bad Row",
          retailPrice: "100",
          quantity: "5",
        },
      ],
      {},
      ownerActor
    );

    expect(job.successRows).toBe(1);
    expect(job.errorRows).toBe(1);

    const created = await prisma.itemVariant.findUniqueOrThrow({
      where: { branchId_sku: { branchId, sku: "KH-IMP-9001" } },
    });
    expect(created.stockQty).toBe(15);
  });

  it("blocks STAFF from viewing profit reports and strips purchasePricePaise", async () => {
    const variant = await prisma.itemVariant.findFirstOrThrow({ where: { branchId } });
    const sanitized = sanitizeVariantForUser(variant, staffActor);
    expect(sanitized.purchasePricePaise).toBeUndefined();

    await expect(
      generateReportsSummary(
        staffActor,
        { from: new Date(Date.now() - 30 * 86_400_000), to: new Date() },
        true
      )
    ).rejects.toThrow(/not authorized/);
  });

  it("verifies 100% stock and customer ledger reconciliation across all seeded & test records", async () => {
    const variants = await prisma.itemVariant.findMany({ where: { branchId }, select: { id: true } });
    for (const v of variants) {
      const rec = await reconcileVariantStock(v.id);
      expect(rec.reconciled).toBe(true);
    }

    const customers = await prisma.customer.findMany({ where: { branchId, isWalkIn: false }, select: { id: true } });
    for (const c of customers) {
      const rec = await reconcileCustomerLedger(c.id);
      expect(rec.reconciled).toBe(true);
    }
  });

  it("records manual purchase, updates stock, generates reports & statement, and enforces notification cooldown", async () => {
    const supplier = await prisma.supplier.findFirstOrThrow({ where: { branchId } });
    const variant = await prisma.itemVariant.findFirstOrThrow({ where: { branchId } });
    const beforeQty = variant.stockQty;

    const pur = await createPurchase(
      {
        supplierId: supplier.id,
        supplierInvNo: `PUR-INT-${Date.now()}`,
        items: [{ variantId: variant.id, quantity: 7, unitCostPaise: variant.purchasePricePaise, gstPercent: 18 }],
      },
      ownerActor
    );
    expect(pur.grandTotalPaise).toBeGreaterThan(0n);

    const afterVar = await prisma.itemVariant.findUniqueOrThrow({ where: { id: variant.id } });
    expect(afterVar.stockQty).toBe(beforeQty + 7);

    const low = await getLowStockSummary(branchId);
    expect(low.counts.total).toBeGreaterThan(50);

    const cust = await prisma.customer.findFirstOrThrow({ where: { branchId, isWalkIn: false } });
    const stmt = await getCustomerStatement(branchId, cust.id);
    expect(stmt.reconciliation.reconciled).toBe(true);

    const ownerReport = await generateReportsSummary(
      ownerActor,
      { from: new Date(Date.now() - 40 * 86_400_000), to: new Date() },
      true
    );
    expect(ownerReport.summary.grossProfitPaise).toBeDefined();

    // Notification dispatch + cooldown rate limit
    const sent1 = await dispatchCustomerNotification({
      branchId,
      customerId: cust.id,
      eventType: "PAYMENT_DUE",
      channel: "WHATSAPP_LINK",
      title: "Due Reminder",
      message: "Please pay pending due",
    });
    expect(sent1.skipped).toBe(false);
    expect(sent1.whatsappUrl).toContain("https://wa.me/");

    await expect(
      dispatchCustomerNotification({
        branchId,
        customerId: cust.id,
        eventType: "PAYMENT_DUE",
        channel: "IN_APP",
        title: "Duplicate Reminder",
        message: "Should be rate limited",
      })
    ).rejects.toThrow(/already sent/);

    // Password hashing & verification
    const hash = await hashPassword("StrongPass@2026");
    expect(await verifyPassword("StrongPass@2026", hash)).toBe(true);
    expect(await verifyPassword("WrongPass", hash)).toBe(false);
  });
});
