import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { requireSessionUser } from "@/server/auth";
import {
  hasPermission,
  PERMISSIONS,
  requirePermission,
  requireShopStaff,
} from "@/server/rbac";
import { jsonError } from "@/server/errors";
import { buildTallyVouchersXml } from "@/server/services/tally.service";

export async function GET(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.VIEW_REPORTS);

    const fromParam = req.nextUrl.searchParams.get("from");
    const toParam = req.nextUrl.searchParams.get("to");
    const to = toParam ? new Date(`${toParam}T23:59:59.999Z`) : new Date();
    const from = fromParam
      ? new Date(fromParam)
      : new Date(to.getTime() - 30 * 86_400_000);

    const canSeePurchases = hasPermission(user, PERMISSIONS.VIEW_PURCHASE_COST);

    const [setting, sales, purchases] = await Promise.all([
      prisma.setting.findUnique({ where: { branchId: user.branchId } }),
      prisma.sale.findMany({
        where: {
          branchId: user.branchId,
          status: { not: "VOID" },
          createdAt: { gte: from, lte: to },
        },
        include: { customer: { select: { name: true } } },
        orderBy: { createdAt: "asc" },
      }),
      canSeePurchases
        ? prisma.purchase.findMany({
            where: {
              branchId: user.branchId,
              purchaseDate: { gte: from, lte: to },
            },
            include: { supplier: { select: { name: true } } },
            orderBy: { purchaseDate: "asc" },
          })
        : Promise.resolve([]),
    ]);

    const xml = buildTallyVouchersXml({
      companyName: setting?.shopName || "Khusi Mobile Accessories Shop",
      sales: sales.map((s) => ({
        invoiceNumber: s.invoiceNumber,
        createdAt: s.createdAt,
        customerName: s.customer.name,
        taxablePaise: s.taxablePaise,
        cgstPaise: s.cgstPaise,
        sgstPaise: s.sgstPaise,
        igstPaise: s.igstPaise,
        grandTotalPaise: s.grandTotalPaise,
      })),
      purchases: purchases.map((p) => ({
        supplierInvNo: p.supplierInvNo,
        purchaseDate: p.purchaseDate,
        supplierName: p.supplier.name,
        subtotalPaise: p.subtotalPaise,
        gstPaise: p.gstPaise,
        grandTotalPaise: p.grandTotalPaise,
      })),
    });

    return new NextResponse(xml, {
      status: 200,
      headers: {
        "Content-Type": "application/xml; charset=utf-8",
        "Content-Disposition": `attachment; filename="khusi-tally-vouchers-${to.toISOString().slice(0, 10)}.xml"`,
      },
    });
  } catch (err) {
    return jsonError(err);
  }
}
