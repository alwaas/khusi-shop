import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { requireSessionUser } from "@/server/auth";
import { AppError, jsonError } from "@/server/errors";
import { generateThermalReceiptPdf } from "@/server/pdf/generators";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireSessionUser();
    const { id } = await context.params;

    const sale = await prisma.sale.findFirst({
      where: { id, branchId: user.branchId },
      include: { customer: true, items: true },
    });
    if (!sale) {
      throw new AppError(404, "SALE_NOT_FOUND", "Invoice not found");
    }
    if (user.roleCode === "CUSTOMER" && sale.customerId !== user.customerId) {
      throw new AppError(
        403,
        "FORBIDDEN",
        "You cannot download another customer's receipt"
      );
    }

    const setting = await prisma.setting.findUnique({
      where: { branchId: user.branchId },
    });
    const pdfBytes = await generateThermalReceiptPdf({
      shopName: setting?.shopName || "Khusi Mobile Accessories Shop",
      shopAddress: setting?.shopAddress || "",
      shopPhone: setting?.shopPhone || "",
      shopGstin: setting?.shopGstin || null,
      upiVpa: setting?.upiVpa || "",
      invoiceNumber: sale.invoiceNumber,
      createdAt: sale.createdAt,
      customerName: sale.customer.name,
      customerPhone: sale.customer.phone,
      isInterState: sale.isInterState,
      items: sale.items,
      taxablePaise: sale.taxablePaise,
      cgstPaise: sale.cgstPaise,
      sgstPaise: sale.sgstPaise,
      igstPaise: sale.igstPaise,
      grandTotalPaise: sale.grandTotalPaise,
      paidPaise: sale.paidPaise,
      duePaise: sale.duePaise,
      irn: sale.irn,
      footerNote: setting?.invoiceFooter || null,
    });

    const safeFileName = sale.invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, "_");
    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${safeFileName}-80mm.pdf"`,
      },
    });
  } catch (err) {
    return jsonError(err);
  }
}
