import { prisma } from "@/server/db";
import { requireSessionUser } from "@/server/auth";
import { AppError, jsonError, jsonOk } from "@/server/errors";
import { getCustomerStatement } from "@/server/services/ledger.service";
import { buildUpiDeepLink } from "@/lib/upi";

export async function GET() {
  try {
    const user = await requireSessionUser();
    if (user.roleCode !== "CUSTOMER" || !user.customerId) {
      throw new AppError(
        403,
        "FORBIDDEN",
        "Customer portal access requires a linked CUSTOMER account"
      );
    }

    const [statement, sales, payments, announcements, setting] =
      await Promise.all([
        getCustomerStatement(user.branchId, user.customerId),
        prisma.sale.findMany({
          where: { branchId: user.branchId, customerId: user.customerId },
          include: { items: true },
          orderBy: { createdAt: "desc" },
          take: 30,
        }),
        prisma.payment.findMany({
          where: { branchId: user.branchId, customerId: user.customerId },
          orderBy: { createdAt: "desc" },
          take: 30,
        }),
        prisma.announcement.findMany({
          where: { branchId: user.branchId, isActive: true },
          orderBy: { createdAt: "desc" },
          take: 5,
        }),
        prisma.setting.findUnique({ where: { branchId: user.branchId } }),
      ]);

    const upiDeepLink =
      setting?.upiVpa && statement.customer.currentBalancePaise > 0n
        ? buildUpiDeepLink({
            vpa: setting.upiVpa,
            payeeName: setting.upiPayeeName,
            amountPaise: statement.customer.currentBalancePaise,
            transactionNote: `Udhaar - ${statement.customer.name}`,
          })
        : null;

    return jsonOk({
      customer: statement.customer,
      entries: statement.entries,
      ageing: statement.ageing,
      sales: sales.map((s) => ({
        ...s,
        items: s.items.map((it) => ({ ...it, unitCostPaise: undefined })),
      })),
      payments,
      announcements,
      shopPaymentInfo: {
        shopName: setting?.shopName,
        upiVpa: setting?.upiVpa,
        upiPayeeName: setting?.upiPayeeName,
        bankDetails: setting?.bankDetails,
        paymentNotes: setting?.paymentNotes,
        upiDeepLink,
      },
    });
  } catch (err) {
    return jsonError(err);
  }
}
