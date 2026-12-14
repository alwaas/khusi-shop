import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { requireSessionUser } from "@/server/auth";
import { AppError, jsonError } from "@/server/errors";
import {
  PERMISSIONS,
  requirePermission,
  requireShopStaff,
} from "@/server/rbac";
import { buildEwayBillJson } from "@/server/services/gst-filing.service";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.VIEW_ALL_SALES);
    const { id } = await context.params;

    const [setting, sale] = await Promise.all([
      prisma.setting.findUnique({ where: { branchId: user.branchId } }),
      prisma.sale.findFirst({
        where: { id, branchId: user.branchId },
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
      }),
    ]);

    if (!sale) {
      throw new AppError(404, "SALE_NOT_FOUND", "Invoice not found");
    }

    const vehicleNo = req.nextUrl.searchParams.get("vehicleNo") || "";
    const distanceKm = Number(
      req.nextUrl.searchParams.get("distanceKm") || "15"
    );
    const transModeParam = req.nextUrl.searchParams.get("transMode") || "1";
    const transMode = (
      ["1", "2", "3", "4"].includes(transModeParam) ? transModeParam : "1"
    ) as "1" | "2" | "3" | "4";

    const payload = buildEwayBillJson({
      seller: {
        shopName: setting?.shopName || "Khusi Mobile Accessories Shop",
        shopGstin: setting?.shopGstin ?? null,
        shopAddress: setting?.shopAddress || "",
        shopPhone: setting?.shopPhone || "",
        stateCode: setting?.stateCode || "09",
      },
      sale: {
        id: sale.id,
        invoiceNumber: sale.invoiceNumber,
        createdAt: sale.createdAt,
        isInterState: sale.isInterState,
        taxablePaise: sale.taxablePaise,
        cgstPaise: sale.cgstPaise,
        sgstPaise: sale.sgstPaise,
        igstPaise: sale.igstPaise,
        grandTotalPaise: sale.grandTotalPaise,
        discountPaise: sale.discountPaise,
        customerName: sale.customer.name,
        customerPhone: sale.customer.phone,
        customerGstin: sale.customer.gstin,
        customerStateCode: sale.customer.stateCode,
        customerAddress: sale.customer.address,
        items: sale.items,
      },
      vehicleNo,
      distanceKm: Number.isFinite(distanceKm) ? distanceKm : 15,
      transMode,
    });

    const safeName = sale.invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, "_");
    return new NextResponse(JSON.stringify(payload, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="ewaybill-${safeName}.json"`,
      },
    });
  } catch (err) {
    return jsonError(err);
  }
}
