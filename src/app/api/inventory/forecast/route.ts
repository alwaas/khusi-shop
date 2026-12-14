import { NextRequest } from "next/server";
import { requireSessionUser } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import {
  PERMISSIONS,
  requirePermission,
  requireShopStaff,
} from "@/server/rbac";
import { getDemandForecastForBranch } from "@/server/services/forecast.service";

export async function GET(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.VIEW_INVENTORY);

    const daysParam = Number(req.nextUrl.searchParams.get("days") ?? "90");
    const lookbackDays =
      Number.isFinite(daysParam) && daysParam > 0 ? daysParam : 90;
    const forecast = await getDemandForecastForBranch(user, lookbackDays);
    return jsonOk(forecast);
  } catch (err) {
    return jsonError(err);
  }
}
