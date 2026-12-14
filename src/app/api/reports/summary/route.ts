import { NextRequest } from "next/server";
import { requireSessionUser } from "@/server/auth";
import {
  hasPermission,
  PERMISSIONS,
  requirePermission,
  requireShopStaff,
} from "@/server/rbac";
import { jsonError, jsonOk } from "@/server/errors";
import { generateReportsSummary } from "@/server/services/report.service";

export async function GET(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.VIEW_REPORTS);

    const { searchParams } = req.nextUrl;
    const type = searchParams.get("type") || "overview";
    const fromParam = searchParams.get("from");
    const toParam = searchParams.get("to");

    const to = toParam ? new Date(`${toParam}T23:59:59.999Z`) : new Date();
    const from = fromParam
      ? new Date(fromParam)
      : new Date(to.getTime() - 30 * 86_400_000);

    const wantsProfit =
      type === "profit" ||
      searchParams.get("includeProfit") === "true" ||
      hasPermission(user, PERMISSIONS.VIEW_PROFIT);

    if (type === "profit" && !hasPermission(user, PERMISSIONS.VIEW_PROFIT)) {
      return jsonOk(
        {
          error: {
            code: "FORBIDDEN",
            message:
              "Staff accounts are not permitted to view profit or purchase cost reports",
          },
        },
        403
      );
    }

    const report = await generateReportsSummary(
      user,
      { from, to },
      wantsProfit
    );
    return jsonOk(report);
  } catch (err) {
    return jsonError(err);
  }
}
