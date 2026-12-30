import { vi, beforeAll, afterAll, describe, it, expect } from "vitest";
import { execSync } from "child_process";
import { ExpenseCategory, PaymentMode, PrismaClient } from "@prisma/client";
import { runSeed } from "../../prisma/seed";

const TEST_DB_URL = vi.hoisted(() => {
  const url =
    process.env.TEST_DATABASE_URL ||
    "postgresql://postgres@127.0.0.1:5433/khusi_erp_test?schema=public";
  process.env.DATABASE_URL = url;
  return url;
});

import { prisma } from "@/server/db";
import {
  createBranch,
  getConsolidatedBranchAnalytics,
  transferStockBetweenBranches,
} from "@/server/services/branch.service";
import { getDemandForecastForBranch } from "@/server/services/forecast.service";
import { reconcileVariantStock } from "@/server/services/inventory.service";
import { createPurchase } from "@/server/services/purchase.service";
import {
  getCashbookAndExpensesSummary,
  reconcileSupplierLedger,
  recordShopExpense,
  recordSupplierPayment,
} from "@/server/services/supplier-ledger.service";
import { convertQuotationToSale, createQuotation } from "@/server/services/quotation.service";
import { createWarrantyClaim, resolveWarrantyClaim } from "@/server/services/warranty.service";
import { DEFAULT_ROLE_PERMISSIONS, type AuthUser } from "@/server/rbac";

let ownerActor: AuthUser;
let mainBranchId: string;

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy", {
    stdio: "pipe",
    env: { ...process.env, DATABASE_URL: TEST_DB_URL },
  });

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

  const owner = await prisma.user.findUniqueOrThrow({
    where: { email: "owner@khusishop.local" },
  });
  mainBranchId = owner.branchId;
  ownerActor = {
    id: owner.id,
    branchId: mainBranchId,
    roleCode: "OWNER",
    customerId: null,
    name: owner.name,
    email: owner.email,
    permissions: DEFAULT_ROLE_PERMISSIONS.OWNER,
  };
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("INT-V11-BRANCH-01: Multi-Branch Creation & Atomic Inter-Branch Stock Transfers", () => {
  it("creates branch 2, transfers stock atomically preserving total stock, and blocks oversell transfers", async () => {
    const branch2 = await createBranch(
      {
        code: "BR2",
        name: "Khusi Mobile — Gomti Nagar Branch",
        phone: "9839990001",
        address: "Patrakarpuram, Gomti Nagar, Lucknow",
      },
      ownerActor
    );
    expect(branch2.code).toBe("BR2");

    const srcVariant = await prisma.itemVariant.findFirstOrThrow({
      where: { branchId: mainBranchId, stockQty: { gte: 10 } },
    });
    const beforeSrc = srcVariant.stockQty;

    const transfer = await transferStockBetweenBranches(
      {
        fromBranchId: mainBranchId,
        toBranchId: branch2.id,
        notes: "Opening stock transfer to Gomti Nagar",
        items: [{ variantId: srcVariant.id, quantity: 4 }],
      },
      ownerActor
    );
    expect(transfer.transferNumber).toContain("TRF-MAIN-BR2-");

    const afterSrc = await prisma.itemVariant.findUniqueOrThrow({ where: { id: srcVariant.id } });
    const targetVar = await prisma.itemVariant.findUniqueOrThrow({
      where: { branchId_sku: { branchId: branch2.id, sku: srcVariant.sku } },
    });

    expect(afterSrc.stockQty).toBe(beforeSrc - 4);
    expect(targetVar.stockQty).toBe(4);
    expect(afterSrc.stockQty + targetVar.stockQty).toBe(beforeSrc);

    // Reconcile both source and destination variant ledgers
    expect((await reconcileVariantStock(srcVariant.id)).reconciled).toBe(true);
    expect((await reconcileVariantStock(targetVar.id)).reconciled).toBe(true);

    // Attempting to transfer more than remaining source stock must fail cleanly
    await expect(
      transferStockBetweenBranches(
        {
          fromBranchId: mainBranchId,
          toBranchId: branch2.id,
          items: [{ variantId: srcVariant.id, quantity: afterSrc.stockQty + 50 }],
        },
        ownerActor
      )
    ).rejects.toThrow(/Insufficient stock/);
  });

  it("INT-V12-01: Aggregates multi-branch P&L/stock & gates forecast purchase cost by role", async () => {
    const consolidated = await getConsolidatedBranchAnalytics(ownerActor, {
      from: new Date(Date.now() - 365 * 86_400_000),
      to: new Date(),
    });
    expect(consolidated.totals.branchCount).toBeGreaterThanOrEqual(2);
    expect(consolidated.totals.grossProfitPaise).toBeDefined();

    const staffUser = await prisma.user.findUniqueOrThrow({
      where: { email: "staff@khusishop.local" },
    });
    const staffActor: AuthUser = {
      id: staffUser.id,
      branchId: staffUser.branchId,
      roleCode: "STAFF",
      customerId: null,
      name: staffUser.name,
      email: staffUser.email,
      permissions: DEFAULT_ROLE_PERMISSIONS.STAFF,
    };

    await expect(
      getConsolidatedBranchAnalytics(staffActor, {
        from: new Date(Date.now() - 30 * 86_400_000),
        to: new Date(),
      })
    ).rejects.toThrow(/Not authorized/);

    const ownerForecast = await getDemandForecastForBranch(ownerActor, 90);
    const staffForecast = await getDemandForecastForBranch(staffActor, 90);
    expect(ownerForecast.rows.length).toBeGreaterThan(0);
    expect(ownerForecast.rows[0]!.estimatedReorderCostPaise).toBeDefined();
    expect(staffForecast.rows[0]!.estimatedReorderCostPaise).toBeUndefined();
  });

  it("INT-V14-01: Supplier Khata purchase/payment idempotency, reconciliation & Cashbook Net Profit", async () => {
    const supplier = await prisma.supplier.findFirstOrThrow({
      where: { branchId: mainBranchId },
    });
    const recBefore = await reconcileSupplierLedger(supplier.id);
    expect(recBefore.reconciled).toBe(true);

    const variant = await prisma.itemVariant.findFirstOrThrow({
      where: { branchId: mainBranchId },
    });
    const pur = await createPurchase(
      {
        supplierId: supplier.id,
        supplierInvNo: `INV-SUP-${Date.now().toString().slice(-4)}`,
        items: [{ variantId: variant.id, quantity: 5, unitCostPaise: 10000n, gstPercent: 18 }],
      },
      ownerActor
    );
    expect(pur.grandTotalPaise).toBe(59000n);

    const payKey = `sup-pay-key-${Date.now()}`;
    const p1 = await recordSupplierPayment(
      {
        supplierId: supplier.id,
        amountPaise: 20000n,
        paymentMode: PaymentMode.UPI,
        referenceNo: "UTR-SUP-01",
        idempotencyKey: payKey,
      },
      ownerActor
    );
    expect(p1.deduplicated).toBe(false);

    const p2 = await recordSupplierPayment(
      {
        supplierId: supplier.id,
        amountPaise: 20000n,
        paymentMode: PaymentMode.UPI,
        referenceNo: "UTR-SUP-01",
        idempotencyKey: payKey,
      },
      ownerActor
    );
    expect(p2.deduplicated).toBe(true);

    const recAfter = await reconcileSupplierLedger(supplier.id);
    expect(recAfter.reconciled).toBe(true);
    expect(recAfter.projectedBalancePaise).toBe(recBefore.projectedBalancePaise + 59000n - 20000n);

    const expKey = `exp-int-${Date.now()}`;
    const e1 = await recordShopExpense(
      {
        category: ExpenseCategory.RENT,
        amountPaise: 100000n,
        paymentMode: PaymentMode.BANK_TRANSFER,
        description: "Test Rent Expense",
        idempotencyKey: expKey,
      },
      ownerActor
    );
    expect(e1.deduplicated).toBe(false);
    const e2 = await recordShopExpense(
      {
        category: ExpenseCategory.RENT,
        amountPaise: 100000n,
        paymentMode: PaymentMode.BANK_TRANSFER,
        description: "Test Rent Expense",
        idempotencyKey: expKey,
      },
      ownerActor
    );
    expect(e2.deduplicated).toBe(true);

    const cb = await getCashbookAndExpensesSummary(ownerActor, {
      from: new Date(Date.now() - 30 * 86_400_000),
      to: new Date(),
    });
    expect(cb.cashbook.totalExpensesPaise).toBeGreaterThanOrEqual(100000n);
    expect(cb.cashbook.netProfitPaise).toBe(
      (cb.cashbook.grossProfitPaise ?? 0n) - cb.cashbook.totalExpensesPaise
    );
  });

  it("INT-V15-01: Quotations preserve stock until 1-click conversion & Warranty replacements prevent double deduction", async () => {
    const customer = await prisma.customer.findFirstOrThrow({
      where: { branchId: mainBranchId, isWalkIn: false },
    });
    const variant = await prisma.itemVariant.findFirstOrThrow({
      where: { branchId: mainBranchId, stockQty: { gte: 10 } },
    });
    const stockBefore = variant.stockQty;

    const quote = await createQuotation(
      {
        customerId: customer.id,
        validDays: 7,
        notes: "Bulk accessory estimate",
        items: [{ variantId: variant.id, quantity: 3 }],
      },
      ownerActor
    );
    expect(quote.quoteNumber).toContain("QT/");
    expect(quote.grandTotalPaise).toBeGreaterThan(0n);

    // Stock unchanged while only a Quotation
    const varDuringQuote = await prisma.itemVariant.findUniqueOrThrow({ where: { id: variant.id } });
    expect(varDuringQuote.stockQty).toBe(stockBefore);

    const conv1 = await convertQuotationToSale(
      quote.id,
      { paidPaise: quote.grandTotalPaise, paymentMode: PaymentMode.CASH },
      ownerActor
    );
    expect(conv1.alreadyConverted).toBe(false);
    expect(conv1.sale.invoiceNumber).toContain("INV/");

    const conv2 = await convertQuotationToSale(
      quote.id,
      { paidPaise: quote.grandTotalPaise, paymentMode: PaymentMode.CASH },
      ownerActor
    );
    expect(conv2.alreadyConverted).toBe(true);

    const varAfterConvert = await prisma.itemVariant.findUniqueOrThrow({ where: { id: variant.id } });
    expect(varAfterConvert.stockQty).toBe(stockBefore - 3);

    // Open and resolve Warranty replacement with atomic replacement stock check
    const claim = await createWarrantyClaim(
      {
        customerId: customer.id,
        variantId: variant.id,
        saleId: conv1.sale.id,
        serialOrImei: "SN-TEST-9911",
        issueDescription: "Defective unit inside 6-month warranty",
      },
      ownerActor
    );
    expect(claim.claimNumber).toContain("WC-");

    const res1 = await resolveWarrantyClaim(
      claim.id,
      {
        status: "REPLACED",
        resolutionNotes: "Swapped new piece",
        deductReplacementStock: true,
      },
      ownerActor
    );
    expect(res1.replacementGiven).toBe(true);

    const res2 = await resolveWarrantyClaim(
      claim.id,
      {
        status: "REPLACED",
        deductReplacementStock: true,
      },
      ownerActor
    );
    expect(res2.replacementGiven).toBe(true);

    const varAfterWarranty = await prisma.itemVariant.findUniqueOrThrow({ where: { id: variant.id } });
    expect(varAfterWarranty.stockQty).toBe(stockBefore - 4);
    expect((await reconcileVariantStock(variant.id)).reconciled).toBe(true);
  });
});
