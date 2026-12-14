import { MovementType, PricingTier } from "@prisma/client";
import { prisma } from "../db";
import { AppError } from "../errors";
import { hasPermission, PERMISSIONS, type AuthUser } from "../rbac";
import { applyStockMovementTx } from "./inventory.service";
import { writeAuditLog } from "../audit";

export interface CreateBranchInput {
  code: string;
  name: string;
  address: string;
  phone: string;
  gstin?: string | null;
  stateCode?: string;
}

export async function listBranches() {
  return prisma.branch.findMany({
    where: { isActive: true },
    orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
  });
}

/**
 * Creates a new shop branch along with isolated Setting, conservative LateFeeRule,
 * and Walk-in Cash Customer so billing works immediately in the new branch.
 */
export async function createBranch(
  input: CreateBranchInput,
  actor: AuthUser,
  ipAddress?: string | null
) {
  const code = input.code.trim().toUpperCase();
  const existing = await prisma.branch.findUnique({ where: { code } });
  if (existing) {
    throw new AppError(
      409,
      "DUPLICATE_BRANCH_CODE",
      `Branch code ${code} already exists`
    );
  }

  return prisma.$transaction(async (tx) => {
    const parentSetting = await tx.setting.findUnique({
      where: { branchId: actor.branchId },
    });
    const branch = await tx.branch.create({
      data: {
        code,
        name: input.name.trim(),
        address: input.address.trim(),
        phone: input.phone.trim(),
        gstin: input.gstin?.trim() || parentSetting?.shopGstin || null,
        stateCode: input.stateCode || "09",
        isDefault: false,
      },
    });

    await tx.setting.create({
      data: {
        branchId: branch.id,
        shopName: input.name.trim(),
        shopTagline:
          parentSetting?.shopTagline ?? "Retail & Wholesale Mobile Accessories",
        shopPhone: input.phone.trim(),
        shopAddress: input.address.trim(),
        shopGstin: input.gstin?.trim() || parentSetting?.shopGstin || null,
        stateCode: input.stateCode || "09",
        invoicePrefix: code.slice(0, 5),
        invoiceFooter:
          parentSetting?.invoiceFooter ?? "Thank you for your business!",
        upiVpa: parentSetting?.upiVpa ?? "khusimobile@upi",
        upiPayeeName: parentSetting?.upiPayeeName ?? input.name.trim(),
        allowNegativeStock: false,
        creditLimitMode: "WARN",
        defaultDueDays: 15,
      },
    });

    await tx.lateFeeRule.create({
      data: {
        branchId: branch.id,
        enabled: true,
        feeType: "PERCENT_PER_DAY",
        rateBps: 5,
        flatFeePaise: 0n,
        gracePeriodDays: 7,
        maxCapPercentBps: 1000,
        maxCapPaise: 500000n,
        calculationMode: "SIMPLE",
      },
    });

    await tx.customer.create({
      data: {
        branchId: branch.id,
        name: "Walk-in Cash Customer",
        phone: "0000000000",
        pricingTier: PricingTier.RETAIL,
        isWalkIn: true,
        notifyOptIn: false,
      },
    });

    await writeAuditLog(
      {
        branchId: actor.branchId,
        actorUserId: actor.id,
        action: "BRANCH_CREATED",
        entityType: "BRANCH",
        entityId: branch.id,
        metadata: { code, name: branch.name },
        ipAddress,
      },
      tx
    );

    return branch;
  });
}

export interface TransferStockInput {
  fromBranchId: string;
  toBranchId: string;
  notes?: string;
  items: Array<{ variantId: string; quantity: number }>;
}

/**
 * Atomically transfers stock between branches using row-locked TRANSFER_OUT on source
 * and TRANSFER_IN on destination (auto-provisioning matching SKU/Item in target branch).
 */
export async function transferStockBetweenBranches(
  input: TransferStockInput,
  actor: AuthUser,
  ipAddress?: string | null
) {
  if (input.fromBranchId === input.toBranchId) {
    throw new AppError(
      400,
      "SAME_BRANCH",
      "Source and destination branch must be different"
    );
  }
  if (!input.items.length) {
    throw new AppError(
      400,
      "EMPTY_TRANSFER",
      "At least one item is required for transfer"
    );
  }

  return prisma.$transaction(async (tx) => {
    const [fromBranch, toBranch] = await Promise.all([
      tx.branch.findFirst({
        where: { id: input.fromBranchId, isActive: true },
      }),
      tx.branch.findFirst({ where: { id: input.toBranchId, isActive: true } }),
    ]);
    if (!fromBranch || !toBranch) {
      throw new AppError(
        404,
        "BRANCH_NOT_FOUND",
        "Source or destination branch not found"
      );
    }

    const transferNumber = `TRF-${fromBranch.code}-${toBranch.code}-${Date.now().toString().slice(-6)}`;
    const transfer = await tx.branchTransfer.create({
      data: {
        transferNumber,
        fromBranchId: fromBranch.id,
        toBranchId: toBranch.id,
        notes: input.notes?.trim() || null,
        createdByUserId: actor.id,
      },
    });

    const sortedItems = [...input.items].sort((a, b) =>
      a.variantId.localeCompare(b.variantId)
    );

    for (const line of sortedItems) {
      if (!Number.isInteger(line.quantity) || line.quantity <= 0) {
        throw new AppError(
          400,
          "INVALID_QTY",
          "Transfer quantity must be a positive integer"
        );
      }

      const sourceVar = await tx.itemVariant.findFirst({
        where: { id: line.variantId, branchId: fromBranch.id, isActive: true },
        include: { item: true },
      });
      if (!sourceVar) {
        throw new AppError(
          404,
          "VARIANT_NOT_FOUND",
          "Source variant not found in source branch"
        );
      }

      // Deduct from source branch with FOR UPDATE & non-negative guard
      await applyStockMovementTx(tx, {
        branchId: fromBranch.id,
        variantId: sourceVar.id,
        movementType: MovementType.TRANSFER_OUT,
        quantityDelta: -line.quantity,
        unitCostPaise: sourceVar.purchasePricePaise,
        referenceType: "BRANCH_TRANSFER",
        referenceId: transfer.id,
        reason: `Transfer ${transferNumber} -> ${toBranch.code}`,
        performedByUserId: actor.id,
      });

      // Find or create matching SKU variant in target branch
      let targetVar = await tx.itemVariant.findUnique({
        where: { branchId_sku: { branchId: toBranch.id, sku: sourceVar.sku } },
      });

      if (!targetVar) {
        let targetItem = await tx.item.findFirst({
          where: {
            branchId: toBranch.id,
            name: sourceVar.item.name,
            brandId: sourceVar.item.brandId,
          },
        });
        if (!targetItem) {
          targetItem = await tx.item.create({
            data: {
              branchId: toBranch.id,
              name: sourceVar.item.name,
              brandId: sourceVar.item.brandId,
              modelId: sourceVar.item.modelId,
              categoryId: sourceVar.item.categoryId,
              componentType: sourceVar.item.componentType,
              hsnCode: sourceVar.item.hsnCode,
              gstPercent: sourceVar.item.gstPercent,
              taxInclusive: sourceVar.item.taxInclusive,
              unit: sourceVar.item.unit,
            },
          });
        }

        targetVar = await tx.itemVariant.create({
          data: {
            branchId: toBranch.id,
            itemId: targetItem.id,
            variantName: sourceVar.variantName,
            colour: sourceVar.colour,
            qualityGrade: sourceVar.qualityGrade,
            sku: sourceVar.sku,
            barcode: sourceVar.barcode,
            purchasePricePaise: sourceVar.purchasePricePaise,
            retailPricePaise: sourceVar.retailPricePaise,
            wholesalePricePaise: sourceVar.wholesalePricePaise,
            bulkPricePaise: sourceVar.bulkPricePaise,
            bulkMinQty: sourceVar.bulkMinQty,
            rackLocation: sourceVar.rackLocation,
            reorderLevel: sourceVar.reorderLevel,
            stockQty: 0,
          },
        });
      }

      await applyStockMovementTx(tx, {
        branchId: toBranch.id,
        variantId: targetVar.id,
        movementType: MovementType.TRANSFER_IN,
        quantityDelta: line.quantity,
        unitCostPaise: sourceVar.purchasePricePaise,
        referenceType: "BRANCH_TRANSFER",
        referenceId: transfer.id,
        reason: `Transfer ${transferNumber} <- ${fromBranch.code}`,
        performedByUserId: actor.id,
      });

      await tx.branchTransferItem.create({
        data: {
          transferId: transfer.id,
          sourceVariantId: sourceVar.id,
          targetVariantId: targetVar.id,
          sku: sourceVar.sku,
          quantity: line.quantity,
        },
      });
    }

    await writeAuditLog(
      {
        branchId: actor.branchId,
        actorUserId: actor.id,
        action: "BRANCH_STOCK_TRANSFERRED",
        entityType: "BRANCH_TRANSFER",
        entityId: transfer.id,
        metadata: {
          transferNumber,
          fromBranch: fromBranch.code,
          toBranch: toBranch.code,
          itemCount: sortedItems.length,
        },
        ipAddress,
      },
      tx
    );

    return tx.branchTransfer.findUniqueOrThrow({
      where: { id: transfer.id },
      include: {
        fromBranch: { select: { id: true, code: true, name: true } },
        toBranch: { select: { id: true, code: true, name: true } },
        items: true,
      },
    });
  });
}

export interface ConsolidatedBranchRow {
  branchId: string;
  code: string;
  name: string;
  billCount: number;
  revenuePaise: bigint;
  gstPaise: bigint;
  purchasePaise: bigint;
  verifiedPaymentsPaise: bigint;
  outstandingDuesPaise: bigint;
  activeSkuCount: number;
  totalStockUnits: number;
  stockValuePaise?: bigint;
  grossProfitPaise?: bigint;
}

/**
 * Aggregates sales, GST, collections, dues, inventory volume, and (if authorized)
 * stock valuation & gross profit across all active shop branches.
 */
export async function getConsolidatedBranchAnalytics(
  actor: AuthUser,
  range: { from: Date; to: Date }
) {
  if (!hasPermission(actor, PERMISSIONS.VIEW_REPORTS)) {
    throw new AppError(
      403,
      "FORBIDDEN",
      "Not authorized to view consolidated branch reports"
    );
  }
  const canViewProfit = hasPermission(actor, PERMISSIONS.VIEW_PROFIT);
  const canViewCost = hasPermission(actor, PERMISSIONS.VIEW_PURCHASE_COST);

  const branches = await prisma.branch.findMany({
    where: { isActive: true },
    orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
  });

  const [sales, purchases, payments, customers, variants] = await Promise.all([
    prisma.sale.findMany({
      where: {
        status: { not: "VOID" },
        createdAt: { gte: range.from, lte: range.to },
      },
      include: {
        items: {
          select: { taxablePaise: true, unitCostPaise: true, quantity: true },
        },
      },
    }),
    prisma.purchase.findMany({
      where: { purchaseDate: { gte: range.from, lte: range.to } },
      select: { branchId: true, grandTotalPaise: true },
    }),
    prisma.payment.findMany({
      where: {
        status: "VERIFIED",
        createdAt: { gte: range.from, lte: range.to },
      },
      select: { branchId: true, amountPaise: true },
    }),
    prisma.customer.findMany({
      where: { isWalkIn: false, currentBalancePaise: { gt: 0n } },
      select: { branchId: true, currentBalancePaise: true },
    }),
    prisma.itemVariant.findMany({
      where: { isActive: true },
      select: { branchId: true, stockQty: true, purchasePricePaise: true },
    }),
  ]);

  const branchMap = new Map<string, ConsolidatedBranchRow>();
  for (const b of branches) {
    branchMap.set(b.id, {
      branchId: b.id,
      code: b.code,
      name: b.name,
      billCount: 0,
      revenuePaise: 0n,
      gstPaise: 0n,
      purchasePaise: 0n,
      verifiedPaymentsPaise: 0n,
      outstandingDuesPaise: 0n,
      activeSkuCount: 0,
      totalStockUnits: 0,
      ...(canViewCost ? { stockValuePaise: 0n } : {}),
      ...(canViewProfit ? { grossProfitPaise: 0n } : {}),
    });
  }

  for (const s of sales) {
    const row = branchMap.get(s.branchId);
    if (!row) continue;
    row.billCount += 1;
    row.revenuePaise += s.grandTotalPaise;
    row.gstPaise += s.cgstPaise + s.sgstPaise + s.igstPaise;
    if (canViewProfit) {
      let saleCost = 0n;
      for (const li of s.items) {
        saleCost += li.unitCostPaise * BigInt(li.quantity);
      }
      row.grossProfitPaise =
        (row.grossProfitPaise ?? 0n) + (s.taxablePaise - saleCost);
    }
  }

  for (const p of purchases) {
    const row = branchMap.get(p.branchId);
    if (row) row.purchasePaise += p.grandTotalPaise;
  }

  for (const pay of payments) {
    const row = branchMap.get(pay.branchId);
    if (row) row.verifiedPaymentsPaise += pay.amountPaise;
  }

  for (const c of customers) {
    const row = branchMap.get(c.branchId);
    if (row) row.outstandingDuesPaise += c.currentBalancePaise;
  }

  for (const v of variants) {
    const row = branchMap.get(v.branchId);
    if (!row) continue;
    row.activeSkuCount += 1;
    row.totalStockUnits += v.stockQty;
    if (canViewCost) {
      row.stockValuePaise =
        (row.stockValuePaise ?? 0n) +
        BigInt(Math.max(0, v.stockQty)) * v.purchasePricePaise;
    }
  }

  const branchRows = Array.from(branchMap.values());
  const totals = {
    branchCount: branchRows.length,
    billCount: branchRows.reduce((a, r) => a + r.billCount, 0),
    revenuePaise: branchRows.reduce((a, r) => a + r.revenuePaise, 0n),
    gstPaise: branchRows.reduce((a, r) => a + r.gstPaise, 0n),
    purchasePaise: branchRows.reduce((a, r) => a + r.purchasePaise, 0n),
    verifiedPaymentsPaise: branchRows.reduce(
      (a, r) => a + r.verifiedPaymentsPaise,
      0n
    ),
    outstandingDuesPaise: branchRows.reduce(
      (a, r) => a + r.outstandingDuesPaise,
      0n
    ),
    activeSkuCount: branchRows.reduce((a, r) => a + r.activeSkuCount, 0),
    totalStockUnits: branchRows.reduce((a, r) => a + r.totalStockUnits, 0),
    ...(canViewCost
      ? {
          stockValuePaise: branchRows.reduce(
            (a, r) => a + (r.stockValuePaise ?? 0n),
            0n
          ),
        }
      : {}),
    ...(canViewProfit
      ? {
          grossProfitPaise: branchRows.reduce(
            (a, r) => a + (r.grossProfitPaise ?? 0n),
            0n
          ),
        }
      : {}),
  };

  return { totals, branches: branchRows };
}
