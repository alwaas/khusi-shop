import { NextRequest } from "next/server";
import { z } from "zod";
import { requireSessionUser, verifySameOrigin } from "@/server/auth";
import {
  PERMISSIONS,
  requirePermission,
  requireShopStaff,
} from "@/server/rbac";
import { jsonError, jsonOk } from "@/server/errors";
import { runLateFeeJobForBranch } from "@/server/services/late-fee.service";

const runSchema = z.object({
  asOfDate: z.string().optional(),
});

export async function POST(req: NextRequest) {
  try {
    await verifySameOrigin();
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.MANAGE_LATE_FEES);

    const raw = await req.json().catch(() => ({}));
    const body = runSchema.parse(raw);
    const asOf = body.asOfDate ? new Date(body.asOfDate) : new Date();

    const summary = await runLateFeeJobForBranch(user.branchId, asOf, user.id);
    return jsonOk({ summary });
  } catch (err) {
    return jsonError(err);
  }
}
