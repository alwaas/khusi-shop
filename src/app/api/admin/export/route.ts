import { NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { requireSessionUser } from "@/server/auth";
import {
  PERMISSIONS,
  requirePermission,
  requireShopStaff,
} from "@/server/rbac";
import { jsonError, serializeJson } from "@/server/errors";
import { writeAuditLog } from "@/server/audit";

export async function GET() {
  try {
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.EXPORT_DATA);

    const branchId = user.branchId;
    const [
      branch,
      settings,
      lateFeeRule,
      customers,
      suppliers,
      items,
      variants,
      sales,
      purchases,
      payments,
      ledgerEntries,
    ] = await Promise.all([
      prisma.branch.findUnique({ where: { id: branchId } }),
      prisma.setting.findUnique({ where: { branchId } }),
      prisma.lateFeeRule.findUnique({ where: { branchId } }),
      prisma.customer.findMany({ where: { branchId } }),
      prisma.supplier.findMany({ where: { branchId } }),
      prisma.item.findMany({ where: { branchId } }),
      prisma.itemVariant.findMany({ where: { branchId } }),
      prisma.sale.findMany({ where: { branchId }, include: { items: true } }),
      prisma.purchase.findMany({
        where: { branchId },
        include: { items: true },
      }),
      prisma.payment.findMany({ where: { branchId } }),
      prisma.ledgerEntry.findMany({ where: { branchId } }),
    ]);

    await writeAuditLog({
      branchId,
      actorUserId: user.id,
      action: "FULL_DATA_EXPORTED",
      entityType: "BRANCH",
      entityId: branchId,
    });

    const payload = serializeJson({
      exportedAt: new Date().toISOString(),
      branch,
      settings,
      lateFeeRule,
      customers,
      suppliers,
      items,
      variants,
      sales,
      purchases,
      payments,
      ledgerEntries,
    });

    return new NextResponse(JSON.stringify(payload, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Content-Disposition": `attachment; filename="khusi-erp-backup-${new Date().toISOString().slice(0, 10)}.json"`,
      },
    });
  } catch (err) {
    return jsonError(err);
  }
}
