import type { MovementType, Prisma } from "@prisma/client";
import { prisma } from "../db";
import { AppError } from "../errors";
import { publishRealtimeEvent } from "../realtime";
import {
  getStockHealthStatus,
  getSuggestedReorderQty,
} from "@/lib/stock-status";

export interface StockMovementInput {
  branchId: string;
  variantId: string;
  movementType: MovementType;
  quantityDelta: number;
  unitCostPaise?: bigint | null;
  referenceType: string;
  referenceId: string;
  reason?: string;
  performedByUserId: string;
  allowNegativeOverride?: boolean;
}

/**
 * Atomically locks the variant row with FOR UPDATE, validates non-negative stock
 * (unless branch settings or explicit owner override permits), updates stockQty,
 * appends an immutable StockMovement record, and broadcasts a realtime update.
 */
export async function applyStockMovementTx(
  tx: Prisma.TransactionClient,
  input: StockMovementInput
) {
  if (!Number.isInteger(input.quantityDelta) || input.quantityDelta === 0) {
    throw new AppError(
      400,
      "INVALID_QTY",
      "Stock movement delta must be a non-zero integer"
    );
  }

  const lockedRows = await tx.$queryRaw<
    Array<{ id: string; stockQty: number; sku: string; branchId: string }>
  >`
    SELECT id, "stockQty", sku, "branchId"
    FROM item_variants
    WHERE id = ${input.variantId} AND "branchId" = ${input.branchId}
    FOR UPDATE
  `;

  const variant = lockedRows[0];
  if (!variant) {
    throw new AppError(
      404,
      "VARIANT_NOT_FOUND",
      "Item variant not found in this branch"
    );
  }

  const nextQty = variant.stockQty + input.quantityDelta;
  if (nextQty < 0) {
    let allowNeg = Boolean(input.allowNegativeOverride);
    if (!allowNeg) {
      const setting = await tx.setting.findUnique({
        where: { branchId: input.branchId },
        select: { allowNegativeStock: true },
      });
      allowNeg = Boolean(setting?.allowNegativeStock);
    }

    if (!allowNeg) {
      throw new AppError(
        409,
        "INSUFFICIENT_STOCK",
        `Insufficient stock for SKU ${variant.sku}: available ${variant.stockQty}, requested ${Math.abs(input.quantityDelta)}`,
        {
          variantId: variant.id,
          sku: variant.sku,
          available: variant.stockQty,
          requested: Math.abs(input.quantityDelta),
        }
      );
    }
  }

  await tx.itemVariant.update({
    where: { id: variant.id },
    data: { stockQty: nextQty },
  });

  const movement = await tx.stockMovement.create({
    data: {
      branchId: input.branchId,
      variantId: variant.id,
      movementType: input.movementType,
      quantityDelta: input.quantityDelta,
      balanceAfter: nextQty,
      unitCostPaise: input.unitCostPaise ?? null,
      referenceType: input.referenceType,
      referenceId: input.referenceId,
      reason: input.reason ?? null,
      performedByUserId: input.performedByUserId,
    },
  });

  await publishRealtimeEvent(
    {
      branchId: input.branchId,
      eventType: "stock.updated",
      payload: {
        variantId: variant.id,
        sku: variant.sku,
        newStockQty: nextQty,
        movementType: input.movementType,
        delta: input.quantityDelta,
      },
    },
    tx
  );

  return { movement, newStockQty: nextQty, sku: variant.sku };
}

/**
 * Reconciles a variant's projected stockQty against the sum of append-only movements.
 */
export async function reconcileVariantStock(variantId: string) {
  const variant = await prisma.itemVariant.findUnique({
    where: { id: variantId },
    select: { id: true, sku: true, stockQty: true },
  });
  if (!variant) {
    throw new AppError(404, "VARIANT_NOT_FOUND", "Variant not found");
  }
  const agg = await prisma.stockMovement.aggregate({
    where: { variantId },
    _sum: { quantityDelta: true },
  });
  const ledgerSum = agg._sum.quantityDelta ?? 0;
  return {
    variantId: variant.id,
    sku: variant.sku,
    projectedStockQty: variant.stockQty,
    ledgerSumQty: ledgerSum,
    reconciled: variant.stockQty === ledgerSum,
  };
}

/**
 * Classifies active branch variants into GREEN / AMBER / RED and builds supplier purchase list.
 */
export async function getLowStockSummary(
  branchId: string,
  supplierId?: string | null
) {
  const variants = await prisma.itemVariant.findMany({
    where: {
      branchId,
      isActive: true,
      ...(supplierId ? { supplierId } : {}),
    },
    select: {
      id: true,
      sku: true,
      variantName: true,
      colour: true,
      qualityGrade: true,
      supplierId: true,
      stockQty: true,
      reorderLevel: true,
      purchasePricePaise: true,
      item: {
        select: {
          name: true,
          brand: { select: { name: true } },
          category: { select: { name: true } },
          model: { select: { name: true } },
        },
      },
      supplier: { select: { name: true, phone: true } },
    },
    orderBy: [{ stockQty: "asc" }, { sku: "asc" }],
  });

  let greenCount = 0;
  let amberCount = 0;
  let redCount = 0;

  const items = variants.map((v) => {
    const health = getStockHealthStatus(v.stockQty, v.reorderLevel);
    if (health === "GREEN") greenCount++;
    else if (health === "AMBER") amberCount++;
    else redCount++;

    return {
      id: v.id,
      sku: v.sku,
      itemName: v.item.name,
      variantName: v.variantName,
      colour: v.colour,
      qualityGrade: v.qualityGrade,
      brandName: v.item.brand.name,
      modelName: v.item.model?.name ?? "Universal",
      categoryName: v.item.category.name,
      supplierId: v.supplierId,
      supplierName: v.supplier?.name ?? "Unassigned Supplier",
      supplierPhone: v.supplier?.phone ?? null,
      stockQty: v.stockQty,
      reorderLevel: v.reorderLevel,
      health,
      suggestedOrderQty:
        health === "GREEN"
          ? 0
          : getSuggestedReorderQty(v.stockQty, v.reorderLevel),
      purchasePricePaise: v.purchasePricePaise,
    };
  });

  return {
    counts: {
      green: greenCount,
      amber: amberCount,
      red: redCount,
      total: items.length,
    },
    items,
  };
}
