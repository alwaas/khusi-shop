import { NextRequest } from "next/server";
import { prisma } from "@/server/db";
import { requireSessionUser } from "@/server/auth";
import {
  PERMISSIONS,
  requirePermission,
  requireShopStaff,
} from "@/server/rbac";
import { jsonError, jsonOk } from "@/server/errors";

export async function GET(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.VIEW_AUDIT_LOGS);

    const action = req.nextUrl.searchParams.get("action") || undefined;
    const logs = await prisma.auditLog.findMany({
      where: {
        branchId: user.branchId,
        ...(action
          ? { action: { contains: action, mode: "insensitive" } }
          : {}),
      },
      include: { actor: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: "desc" },
      take: 100,
    });

    return jsonOk({ data: logs });
  } catch (err) {
    return jsonError(err);
  }
}
