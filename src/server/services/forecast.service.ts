import { prisma } from "../db";
import { hasPermission, PERMISSIONS, type AuthUser } from "../rbac";
import { Decimal } from "@/lib/money";

export type ForecastUrgency =
  "CRITICAL" | "REORDER_SOON" | "HEALTHY" | "NO_DEMAND";

export interface ForecastInputItem {
  variantId: string;
  sku: string;
  name: string;
  brand: string;
  supplierName: string;
  stockQty: number;
  reorderLevel: number;
  soldInWindow: number;
  unitCostPaise: bigint;
}

export interface ForecastRow {
  variantId: string;
  sku: string;
  name: string;
  brand: string;
  supplierName: string;
  stockQty: number;
  reorderLevel: number;
  soldInWindow: number;
  dailyVelocity: number;
  projected30DayDemand: number;
  daysOfStockLeft: number | null;
  suggestedReorderQty: number;
  estimatedReorderCostPaise?: bigint;
  urgency: ForecastUrgency;
}

/**
 * Computes 90-day moving-average daily sales velocity, days of stock left,
 * and smart 30-day target reorder quantities without mutating inventory.
 */
export function computeDemandForecast(
  items: ForecastInputItem[],
  lookbackDays = 90,
  targetCoverDays = 30,
  includeCost = false
): ForecastRow[] {
  const safeDays = Math.max(1, lookbackDays);

  const rows: ForecastRow[] = items.map((item) => {
    const sold = Math.max(0, item.soldInWindow);
    const velocityDec = new Decimal(sold).div(safeDays);
    const dailyVelocity = Number(
      velocityDec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2)
    );
    const projected30DayDemand = Math.ceil(
      velocityDec.mul(targetCoverDays).toNumber()
    );

    const daysOfStockLeft =
      sold > 0
        ? Math.floor(
            new Decimal(Math.max(0, item.stockQty)).div(velocityDec).toNumber()
          )
        : null;

    const targetStock = Math.max(item.reorderLevel * 2, projected30DayDemand);
    const suggestedReorderQty = Math.max(0, targetStock - item.stockQty);

    let urgency: ForecastUrgency = "HEALTHY";
    if (
      item.stockQty <= 0 ||
      (daysOfStockLeft !== null && daysOfStockLeft <= 7)
    ) {
      urgency = "CRITICAL";
    } else if (
      item.stockQty <= item.reorderLevel ||
      (daysOfStockLeft !== null && daysOfStockLeft <= 15)
    ) {
      urgency = "REORDER_SOON";
    } else if (sold === 0) {
      urgency = "NO_DEMAND";
    }

    return {
      variantId: item.variantId,
      sku: item.sku,
      name: item.name,
      brand: item.brand,
      supplierName: item.supplierName,
      stockQty: item.stockQty,
      reorderLevel: item.reorderLevel,
      soldInWindow: sold,
      dailyVelocity,
      projected30DayDemand,
      daysOfStockLeft,
      suggestedReorderQty,
      ...(includeCost
        ? {
            estimatedReorderCostPaise:
              BigInt(suggestedReorderQty) * item.unitCostPaise,
          }
        : {}),
      urgency,
    };
  });

  const priorityRank: Record<ForecastUrgency, number> = {
    CRITICAL: 0,
    REORDER_SOON: 1,
    HEALTHY: 2,
    NO_DEMAND: 3,
  };

  return rows.sort((a, b) => {
    if (priorityRank[a.urgency] !== priorityRank[b.urgency]) {
      return priorityRank[a.urgency] - priorityRank[b.urgency];
    }
    return b.suggestedReorderQty - a.suggestedReorderQty;
  });
}

export async function getDemandForecastForBranch(
  actor: AuthUser,
  lookbackDays = 90
) {
  const safeDays = Math.min(365, Math.max(7, lookbackDays));
  const since = new Date(Date.now() - safeDays * 86_400_000);
  const canViewCost = hasPermission(actor, PERMISSIONS.VIEW_PURCHASE_COST);

  const [variants, movements] = await Promise.all([
    prisma.itemVariant.findMany({
      where: { branchId: actor.branchId, isActive: true },
      include: {
        item: { include: { brand: true } },
        supplier: { select: { name: true } },
      },
    }),
    prisma.stockMovement.groupBy({
      by: ["variantId"],
      where: {
        branchId: actor.branchId,
        movementType: "SALE_OUT",
        createdAt: { gte: since },
      },
      _sum: { quantityDelta: true },
    }),
  ]);

  const soldByVariant = new Map<string, number>();
  for (const m of movements) {
    soldByVariant.set(m.variantId, Math.abs(m._sum.quantityDelta ?? 0));
  }

  const inputs: ForecastInputItem[] = variants.map((v) => ({
    variantId: v.id,
    sku: v.sku,
    name: `${v.item.name} - ${v.variantName}`,
    brand: v.item.brand.name,
    supplierName: v.supplier?.name ?? "Unassigned",
    stockQty: v.stockQty,
    reorderLevel: v.reorderLevel,
    soldInWindow: soldByVariant.get(v.id) ?? 0,
    unitCostPaise: v.purchasePricePaise,
  }));

  const rows = computeDemandForecast(inputs, safeDays, 30, canViewCost);
  return {
    lookbackDays: safeDays,
    criticalCount: rows.filter((r) => r.urgency === "CRITICAL").length,
    reorderSoonCount: rows.filter((r) => r.urgency === "REORDER_SOON").length,
    totalSuggestedUnits: rows.reduce((a, r) => a + r.suggestedReorderQty, 0),
    rows,
  };
}
