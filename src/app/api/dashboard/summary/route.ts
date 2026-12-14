import { prisma } from "@/server/db";
import { requireSessionUser } from "@/server/auth";
import { requireShopStaff } from "@/server/rbac";
import { jsonError, jsonOk } from "@/server/errors";
import { getLowStockSummary } from "@/server/services/inventory.service";

export async function GET() {
  try {
    const user = await requireSessionUser();
    requireShopStaff(user);

    const branchId = user.branchId;
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);

    const [
      todaySalesAgg,
      duesAgg,
      pendingUtrs,
      lowStock,
      recentSales,
      announcements,
    ] = await Promise.all([
      prisma.sale.aggregate({
        where: {
          branchId,
          status: { not: "VOID" },
          createdAt: { gte: startOfDay },
        },
        _sum: { grandTotalPaise: true },
        _count: { id: true },
      }),
      prisma.customer.aggregate({
        where: { branchId, isWalkIn: false, currentBalancePaise: { gt: 0n } },
        _sum: { currentBalancePaise: true },
      }),
      prisma.payment.count({
        where: { branchId, status: "PENDING_VERIFICATION" },
      }),
      getLowStockSummary(branchId),
      prisma.sale.findMany({
        where: { branchId },
        select: {
          id: true,
          invoiceNumber: true,
          grandTotalPaise: true,
          duePaise: true,
          status: true,
          createdAt: true,
          customer: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 6,
      }),
      prisma.announcement.findMany({
        where: { branchId, isActive: true },
        select: { id: true, title: true, message: true, isOffer: true },
        orderBy: { createdAt: "desc" },
        take: 3,
      }),
    ]);

    return jsonOk({
      todayRevenuePaise: todaySalesAgg._sum.grandTotalPaise ?? 0n,
      todayBills: todaySalesAgg._count.id ?? 0,
      totalOutstandingPaise: duesAgg._sum.currentBalancePaise ?? 0n,
      pendingVerifications: pendingUtrs,
      lowStockCounts: lowStock.counts,
      redItems: lowStock.items.filter((i) => i.health === "RED").slice(0, 6),
      recentSales,
      announcements,
    });
  } catch (err) {
    return jsonError(err);
  }
}
