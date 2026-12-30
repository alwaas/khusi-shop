import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { requireSessionUser } from "@/server/auth";
import { AppError, jsonError } from "@/server/errors";
import { generateQuotationPdf } from "@/server/pdf/generators";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireSessionUser();
    const { id } = await context.params;

    const quote = await prisma.quotation.findFirst({
      where: { id, branchId: user.branchId },
      include: { customer: true, items: true },
    });
    if (!quote) {
      throw new AppError(404, "QUOTATION_NOT_FOUND", "Quotation not found");
    }
    if (user.roleCode === "CUSTOMER" && quote.customerId !== user.customerId) {
      throw new AppError(
        403,
        "FORBIDDEN",
        "Cannot view another customer's estimate"
      );
    }

    const setting = await prisma.setting.findUnique({
      where: { branchId: user.branchId },
    });
    const pdfBytes = await generateQuotationPdf({
      shopName: setting?.shopName || "Khusi Mobile Accessories Shop",
      shopAddress: setting?.shopAddress || "",
      shopPhone: setting?.shopPhone || "",
      shopGstin: setting?.shopGstin || null,
      quoteNumber: quote.quoteNumber,
      createdAt: quote.createdAt,
      validUntil: quote.validUntil,
      customerName: quote.customer.name,
      customerPhone: quote.customer.phone,
      pricingTier: quote.pricingTier,
      isInterState: quote.isInterState,
      items: quote.items,
      taxablePaise: quote.taxablePaise,
      discountPaise: quote.discountPaise,
      cgstPaise: quote.cgstPaise,
      sgstPaise: quote.sgstPaise,
      igstPaise: quote.igstPaise,
      grandTotalPaise: quote.grandTotalPaise,
      notes: quote.notes,
    });

    const safeFileName = quote.quoteNumber.replace(/[^a-zA-Z0-9_-]/g, "_");
    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${safeFileName}.pdf"`,
      },
    });
  } catch (err) {
    return jsonError(err);
  }
}
