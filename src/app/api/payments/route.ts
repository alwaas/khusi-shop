import { NextRequest } from "next/server";
import { z } from "zod";
import { PaymentMode, PaymentStatus } from "@prisma/client";
import { prisma } from "@/server/db";
import { requireSessionUser, verifySameOrigin } from "@/server/auth";
import { PERMISSIONS, requirePermission } from "@/server/rbac";
import { AppError, jsonError, jsonOk } from "@/server/errors";
import { rupeesToPaise } from "@/lib/money";
import { submitPayment } from "@/server/services/payment.service";

const createPaymentSchema = z.object({
  customerId: z.string().min(1),
  saleId: z.string().optional().nullable(),
  amountRupees: z.union([z.number(), z.string()]),
  paymentMode: z.enum(["CASH", "UPI", "BANK_TRANSFER", "CARD", "OTHER"]),
  utrReference: z.string().max(80).optional().nullable(),
  notes: z.string().max(250).optional().nullable(),
  idempotencyKey: z.string().min(4).max(120),
  autoVerify: z.boolean().optional(),
});

export async function GET(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    const status = req.nextUrl.searchParams.get(
      "status"
    ) as PaymentStatus | null;
    const customerId = req.nextUrl.searchParams.get("customerId") || undefined;

    if (user.roleCode === "CUSTOMER") {
      const payments = await prisma.payment.findMany({
        where: {
          branchId: user.branchId,
          customerId: user.customerId || "__none__",
          ...(status ? { status } : {}),
        },
        include: {
          sale: { select: { id: true, invoiceNumber: true } },
        },
        orderBy: { createdAt: "desc" },
      });
      return jsonOk({ data: payments });
    }

    requirePermission(user, PERMISSIONS.VIEW_LEDGER);
    const payments = await prisma.payment.findMany({
      where: {
        branchId: user.branchId,
        ...(status ? { status } : {}),
        ...(customerId ? { customerId } : {}),
      },
      include: {
        customer: { select: { id: true, name: true, phone: true } },
        sale: { select: { id: true, invoiceNumber: true } },
        submittedBy: { select: { id: true, name: true } },
        verifiedBy: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });

    return jsonOk({ data: payments });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    await verifySameOrigin();
    const user = await requireSessionUser();
    const body = createPaymentSchema.parse(await req.json());

    if (user.roleCode === "CUSTOMER") {
      if (user.customerId !== body.customerId) {
        throw new AppError(
          403,
          "FORBIDDEN",
          "Cannot submit payment for another customer"
        );
      }
    } else {
      requirePermission(user, PERMISSIONS.SUBMIT_PAYMENT);
    }

    const res = await submitPayment(
      {
        customerId: body.customerId,
        saleId: body.saleId ?? null,
        amountPaise: rupeesToPaise(body.amountRupees),
        paymentMode: body.paymentMode as PaymentMode,
        utrReference: body.utrReference ?? null,
        notes: body.notes ?? null,
        idempotencyKey: body.idempotencyKey,
        // Never allow CUSTOMER role to auto-verify
        autoVerifyIfAuthorized:
          user.roleCode !== "CUSTOMER" && Boolean(body.autoVerify),
      },
      user,
      req.headers.get("x-forwarded-for")
    );

    return jsonOk(res, res.replayed ? 200 : 201);
  } catch (err) {
    return jsonError(err);
  }
}
