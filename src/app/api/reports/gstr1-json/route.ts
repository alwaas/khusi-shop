import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { requireSessionUser } from "@/server/auth";
import {
  PERMISSIONS,
  requirePermission,
  requireShopStaff,
} from "@/server/rbac";
import { jsonError } from "@/server/errors";
import { buildGstr1Json } from "@/server/services/gst-filing.service";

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

    const [setting, sales] = await Promise.all([
      prisma.setting.findUnique({ where: { branchId: user.branchId } }),
      prisma.sale.findMany({
        where: {
          branchId: user.branchId,
          status: { not: "VOID" },
          createdAt: { gte: from, lte: to },
        },
        include: {
          customer: {
            select: {
              name: true,
              phone: true,
              gstin: true,
              stateCode: true,
              address: true,
            },
          },
          items: true,
        },
        orderBy: { createdAt: "asc" },
      }),
    ]);

    const gstr1 = buildGstr1Json({
      sellerGstin: setting?.shopGstin ?? null,
      sellerStateCode: setting?.stateCode ?? "09",
      periodTo: to,
      sales: sales.map((s) => ({
        id: s.id,
        invoiceNumber: s.invoiceNumber,
        createdAt: s.createdAt,
        isInterState: s.isInterState,
        taxablePaise: s.taxablePaise,
        cgstPaise: s.cgstPaise,
        sgstPaise: s.sgstPaise,
        igstPaise: s.igstPaise,
        grandTotalPaise: s.grandTotalPaise,
        discountPaise: s.discountPaise,
        customerName: s.customer.name,
        customerPhone: s.customer.phone,
        customerGstin: s.customer.gstin,
        customerStateCode: s.customer.stateCode,
        customerAddress: s.customer.address,
        items: s.items,
      })),
    });

    return new NextResponse(JSON.stringify(gstr1, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="gstr1-${from.toISOString().slice(0, 10)}-to-${to.toISOString().slice(0, 10)}.json"`,
      },
    });
  } catch (err) {
    return jsonError(err);
  }
}
