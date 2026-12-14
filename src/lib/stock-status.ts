export type StockHealth = "GREEN" | "AMBER" | "RED";

/**
 * Traffic-light stock classification:
 * - RED: zero or at/below reorder level
 * - AMBER: approaching reorder level (<= 1.5x reorderLevel or reorderLevel + 2)
 * - GREEN: healthy stock
 */
export function getStockHealthStatus(
  stockQty: number,
  reorderLevel: number
): StockHealth {
  if (stockQty <= 0 || (reorderLevel > 0 && stockQty <= reorderLevel)) {
    return "RED";
  }
  const amberThreshold = Math.max(
    reorderLevel + 2,
    Math.ceil(reorderLevel * 1.5)
  );
  if (stockQty <= amberThreshold) {
    return "AMBER";
  }
  return "GREEN";
}

export function getSuggestedReorderQty(
  stockQty: number,
  reorderLevel: number
): number {
  const target = Math.max(reorderLevel * 2, 10);
  return Math.max(0, target - Math.max(0, stockQty));
}
