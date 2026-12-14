import { NextRequest } from "next/server";
import { requireSessionUser } from "@/server/auth";
import {
  hasPermission,
  PERMISSIONS,
  requirePermission,
  requireShopStaff,
} from "@/server/rbac";
import { jsonError, jsonOk } from "@/server/errors";
import { getLowStockSummary } from "@/server/services/inventory.service";

export async function GET(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.VIEW_INVENTORY);

    const supplierId = req.nextUrl.searchParams.get("supplierId");
    const summary = await getLowStockSummary(user.branchId, supplierId);
    const canSeeCost = hasPermission(user, PERMISSIONS.VIEW_PURCHASE_COST);

    return jsonOk({
      counts: summary.counts,
      items: summary.items.map((item) => ({
        ...item,
        purchasePricePaise: canSeeCost ? item.purchasePricePaise : undefined,
      })),
    });
  } catch (err) {
    return jsonError(err);
  }
}
