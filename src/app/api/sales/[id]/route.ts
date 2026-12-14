import { NextRequest } from "next/server";
import { prisma } from "@/server/db";
import { requireSessionUser } from "@/server/auth";
import { hasPermission, PERMISSIONS } from "@/server/rbac";
import { AppError, jsonError, jsonOk } from "@/server/errors";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireSessionUser();
    const { id } = await context.params;

    const sale = await prisma.sale.findFirst({
      where: { id, branchId: user.branchId },
      include: {
        customer: true,
        items: true,
        payments: true,
        createdBy: { select: { id: true, name: true } },
      },
    });
    if (!sale) {
      throw new AppError(404, "SALE_NOT_FOUND", "Invoice not found");
    }

    if (user.roleCode === "CUSTOMER" && sale.customerId !== user.customerId) {
      throw new AppError(
        403,
        "FORBIDDEN",
        "You cannot access another customer's invoice"
      );
    }

    const canSeeCost =
      user.roleCode !== "CUSTOMER" &&
      hasPermission(user, PERMISSIONS.VIEW_PROFIT);
    return jsonOk({
      sale: {
        ...sale,
        items: sale.items.map((it) => ({
          ...it,
          unitCostPaise: canSeeCost ? it.unitCostPaise : undefined,
        })),
      },
    });
  } catch (err) {
    return jsonError(err);
  }
}
