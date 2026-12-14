import { NextRequest } from "next/server";
import { prisma } from "@/server/db";
import { requireSessionUser } from "@/server/auth";
import {
  hasPermission,
  PERMISSIONS,
  requirePermission,
  requireShopStaff,
} from "@/server/rbac";
import { jsonError, jsonOk } from "@/server/errors";

export async function GET(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.VIEW_INVENTORY);

    const variantId = req.nextUrl.searchParams.get("variantId") || undefined;
    const movementType =
      req.nextUrl.searchParams.get("movementType") || undefined;
    const page = Math.max(
      1,
      Number(req.nextUrl.searchParams.get("page") || "1")
    );
    const pageSize = Math.min(
      100,
      Math.max(1, Number(req.nextUrl.searchParams.get("pageSize") || "30"))
    );

    const where = {
      branchId: user.branchId,
      ...(variantId ? { variantId } : {}),
      ...(movementType ? { movementType: movementType as never } : {}),
    };

    const [total, movements] = await Promise.all([
      prisma.stockMovement.count({ where }),
      prisma.stockMovement.findMany({
        where,
        include: {
          variant: { include: { item: true } },
          performedBy: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    const canSeeCost = hasPermission(user, PERMISSIONS.VIEW_PURCHASE_COST);
    const sanitized = movements.map((m) => ({
      ...m,
      unitCostPaise: canSeeCost ? m.unitCostPaise : undefined,
    }));

    return jsonOk({
      data: sanitized,
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    });
  } catch (err) {
    return jsonError(err);
  }
}
