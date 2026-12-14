import { NextRequest } from "next/server";
import { requireSessionUser } from "@/server/auth";
import { PERMISSIONS, requirePermission } from "@/server/rbac";
import { AppError, jsonError, jsonOk } from "@/server/errors";
import { getCustomerStatement } from "@/server/services/ledger.service";
import { prisma } from "@/server/db";
import { buildUpiDeepLink } from "@/lib/upi";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireSessionUser();
    const { id } = await context.params;

    if (user.roleCode === "CUSTOMER") {
      if (user.customerId !== id) {
        throw new AppError(
          403,
          "FORBIDDEN",
          "Cannot view another customer's ledger"
        );
      }
    } else {
      requirePermission(user, PERMISSIONS.VIEW_LEDGER);
    }

    const fromStr = req.nextUrl.searchParams.get("from");
    const toStr = req.nextUrl.searchParams.get("to");
    const from = fromStr ? new Date(fromStr) : undefined;
    const to = toStr ? new Date(`${toStr}T23:59:59.999Z`) : undefined;

    const [statement, setting] = await Promise.all([
      getCustomerStatement(user.branchId, id, { from, to }),
      prisma.setting.findUnique({ where: { branchId: user.branchId } }),
    ]);

    const upiDeepLink =
      setting?.upiVpa && statement.customer.currentBalancePaise > 0n
        ? buildUpiDeepLink({
            vpa: setting.upiVpa,
            payeeName: setting.upiPayeeName,
            amountPaise: statement.customer.currentBalancePaise,
            transactionNote: `Udhaar payment - ${statement.customer.name}`,
          })
        : null;

    return jsonOk({
      ...statement,
      upiDeepLink,
      upiVpa: setting?.upiVpa ?? null,
    });
  } catch (err) {
    return jsonError(err);
  }
}
