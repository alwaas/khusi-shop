import { NextRequest, NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { requireSessionUser } from "@/server/auth";
import {
  hasPermission,
  PERMISSIONS,
  requirePermission,
  requireShopStaff,
} from "@/server/rbac";
import { jsonError } from "@/server/errors";
import { generateReportsSummary } from "@/server/services/report.service";
import { paiseToRupeesString } from "@/lib/money";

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

    const canProfit = hasPermission(user, PERMISSIONS.VIEW_PROFIT);
    const report = await generateReportsSummary(user, { from, to }, canProfit);

    const wb = new ExcelJS.Workbook();
    const salesSheet = wb.addWorksheet("Item Sales");
    salesSheet.addRow(["SKU", "Item Name", "Qty Sold", "Revenue (INR)"]);
    salesSheet.getRow(1).font = { bold: true };
    for (const row of report.itemSales) {
      salesSheet.addRow([
        row.sku,
        row.name,
        row.qty,
        paiseToRupeesString(row.revenuePaise),
      ]);
    }

    const gstSheet = wb.addWorksheet("GST HSN Summary");
    gstSheet.addRow([
      "HSN",
      "GST %",
      "Taxable (INR)",
      "CGST (INR)",
      "SGST (INR)",
      "IGST (INR)",
    ]);
    gstSheet.getRow(1).font = { bold: true };
    for (const g of report.gstHsnSummary) {
      gstSheet.addRow([
        g.hsn,
        g.gstPercent,
        paiseToRupeesString(g.taxablePaise),
        paiseToRupeesString(g.cgstPaise),
        paiseToRupeesString(g.sgstPaise),
        paiseToRupeesString(g.igstPaise),
      ]);
    }

    const duesSheet = wb.addWorksheet("Customer Dues");
    duesSheet.addRow(["Customer", "Phone", "Balance Due (INR)"]);
    duesSheet.getRow(1).font = { bold: true };
    for (const c of report.duesAndAgeing.customers) {
      duesSheet.addRow([c.name, c.phone, paiseToRupeesString(c.balancePaise)]);
    }

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    return new NextResponse(buf, {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="khusi-erp-report.xlsx"',
      },
    });
  } catch (err) {
    return jsonError(err);
  }
}
