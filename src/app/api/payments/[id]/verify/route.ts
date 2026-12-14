import { NextRequest } from "next/server";
import { z } from "zod";
import { requireSessionUser, verifySameOrigin } from "@/server/auth";
import {
  PERMISSIONS,
  requirePermission,
  requireShopStaff,
} from "@/server/rbac";
import { jsonError, jsonOk } from "@/server/errors";
import { verifyOrRejectPayment } from "@/server/services/payment.service";

const verifySchema = z.object({
  decision: z.enum(["VERIFY", "REJECT"]),
  rejectedReason: z.string().max(250).optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await verifySameOrigin();
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.VERIFY_PAYMENTS);

    const { id } = await context.params;
    const body = verifySchema.parse(await req.json());

    const payment = await verifyOrRejectPayment(
      {
        paymentId: id,
        decision: body.decision,
        rejectedReason: body.rejectedReason,
      },
      user,
      req.headers.get("x-forwarded-for")
    );

    return jsonOk({ payment });
  } catch (err) {
    return jsonError(err);
  }
}
