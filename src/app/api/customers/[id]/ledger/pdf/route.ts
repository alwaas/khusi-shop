import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/server/db";
import { requireSessionUser } from "@/server/auth";
import { PERMISSIONS, requirePermission } from "@/server/rbac";
import { AppError, jsonError } from "@/server/errors";
import { getCustomerStatement } from "@/server/services/ledger.service";
import { generateLedgerPdf } from "@/server/pdf/generators";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireSessionUser();
    const { id } = await context.params;

    if (user.roleCode === "CUSTOMER") {
      if (user.customerId !== id) {
        throw new AppError(
          403,
          "FORBIDDEN",
          "Cannot download another customer's ledger"
        );
      }
    } else {
      requirePermission(user, PERMISSIONS.VIEW_LEDGER);
    }

    const fromStr = req.nextUrl.searchParams.get("from");
    const toStr = req.nextUrl.searchParams.get("to");
    const from = fromStr ? new Date(fromStr) : undefined;
    const to = toStr ? new Date(`${toStr}T23:59:59.999Z`) : undefined;

    const [statement, setting] = await Promise.all([
      getCustomerStatement(user.branchId, id, { from, to }),
      prisma.setting.findUnique({ where: { branchId: user.branchId } }),
    ]);

    const pdfBytes = await generateLedgerPdf({
      shopName: setting?.shopName || "Khusi Mobile Accessories Shop",
      customerName: statement.customer.name,
      customerPhone: statement.customer.phone,
      openingBalancePaise: statement.customer.openingBalancePaise,
      currentBalancePaise: statement.customer.currentBalancePaise,
      entries: statement.entries,
    });

    return new NextResponse(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="ledger-${statement.customer.phone}.pdf"`,
      },
    });
  } catch (err) {
    return jsonError(err);
  }
}
