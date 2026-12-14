import { prisma } from "@/server/db";
import { requireSessionUser } from "@/server/auth";
import {
  PERMISSIONS,
  requirePermission,
  requireShopStaff,
} from "@/server/rbac";
import { jsonError, jsonOk } from "@/server/errors";

export async function GET() {
  try {
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.IMPORT_STOCK);

    const jobs = await prisma.importJob.findMany({
      where: { branchId: user.branchId },
      include: { createdBy: { select: { id: true, name: true } } },
      orderBy: { createdAt: "desc" },
      take: 30,
    });

    return jsonOk({ data: jobs });
  } catch (err) {
    return jsonError(err);
  }
}
