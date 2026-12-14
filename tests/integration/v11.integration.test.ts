import { vi, beforeAll, afterAll, describe, it, expect } from "vitest";
import { execSync } from "child_process";
import { PrismaClient } from "@prisma/client";
import { runSeed } from "../../prisma/seed";

const TEST_DB_URL = vi.hoisted(() => {
  const url =
    process.env.TEST_DATABASE_URL ||
    "postgresql://postgres@127.0.0.1:5433/khusi_erp_test?schema=public";
  process.env.DATABASE_URL = url;
  return url;
});

import { prisma } from "@/server/db";
import { createBranch, transferStockBetweenBranches } from "@/server/services/branch.service";
import { reconcileVariantStock } from "@/server/services/inventory.service";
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
});
