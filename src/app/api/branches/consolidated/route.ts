import { NextRequest } from "next/server";
import { requireSessionUser } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { requireShopStaff } from "@/server/rbac";
import { getConsolidatedBranchAnalytics } from "@/server/services/branch.service";

export async function GET(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    requireShopStaff(user);

    const fromParam = req.nextUrl.searchParams.get("from");
    const toParam = req.nextUrl.searchParams.get("to");
    const to = toParam ? new Date(`${toParam}T23:59:59.999Z`) : new Date();
    const from = fromParam
      ? new Date(fromParam)
      : new Date(to.getTime() - 30 * 86_400_000);

    const data = await getConsolidatedBranchAnalytics(user, { from, to });
    return jsonOk(data);
  } catch (err) {
    return jsonError(err);
  }
}
