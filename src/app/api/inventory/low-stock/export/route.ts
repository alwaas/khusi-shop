import { NextRequest, NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { prisma } from "@/server/db";
import { requireSessionUser } from "@/server/auth";
import {
  PERMISSIONS,
  requirePermission,
  requireShopStaff,
} from "@/server/rbac";
import { jsonError } from "@/server/errors";
import { getLowStockSummary } from "@/server/services/inventory.service";
import { generatePurchaseListPdf } from "@/server/pdf/generators";

export async function GET(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.VIEW_INVENTORY);

    const format =
      req.nextUrl.searchParams.get("format") === "xlsx" ? "xlsx" : "pdf";
    const supplierId = req.nextUrl.searchParams.get("supplierId");

    const [setting, summary] = await Promise.all([
      prisma.setting.findUnique({ where: { branchId: user.branchId } }),
      getLowStockSummary(user.branchId, supplierId),
    ]);

    const reorderItems = summary.items.filter((i) => i.health !== "GREEN");

    if (format === "xlsx") {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("Purchase List");
      ws.addRow([
        "SKU",
        "Product",
        "Variant",
        "Brand",
        "Supplier",
        "Stock",
        "Reorder Level",
        "Suggested Order Qty",
      ]);
      ws.getRow(1).font = { bold: true };
      for (const item of reorderItems) {
        ws.addRow([
          item.sku,
          item.itemName,
          item.variantName,
          item.brandName,
          item.supplierName,
          item.stockQty,
          item.reorderLevel,
          item.suggestedOrderQty,
        ]);
      }
      const buf = Buffer.from(await wb.xlsx.writeBuffer());
      return new NextResponse(buf, {
        status: 200,
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition":
            'attachment; filename="khusi-purchase-list.xlsx"',
        },
      });
    }

    const pdfBytes = await generatePurchaseListPdf({
      shopName: setting?.shopName || "Khusi Mobile Accessories Shop",
      items: reorderItems,
    });

    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": 'attachment; filename="khusi-purchase-list.pdf"',
      },
    });
  } catch (err) {
    return jsonError(err);
  }
}
