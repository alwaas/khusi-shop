import {
  LedgerEntryType,
  PaymentMode,
  PaymentStatus,
  SaleStatus,
} from "@prisma/client";
import { prisma } from "../db";
import { AppError } from "../errors";
import { type AuthUser } from "../rbac";
import { appendLedgerEntryTx } from "./ledger.service";
import { writeAuditLog } from "../audit";
import { publishRealtimeEvent } from "../realtime";

export interface SubmitPaymentInput {
  customerId: string;
  saleId?: string | null;
  amountPaise: bigint;
  paymentMode: PaymentMode;
  utrReference?: string | null;
  notes?: string | null;
  idempotencyKey: string;
  autoVerifyIfAuthorized?: boolean;
}

/**
 * Records a payment. Customer-submitted UPI references ALWAYS enter PENDING_VERIFICATION
 * and never credit the customer ledger until verified by authorized staff/accountant/owner.
 */
export async function submitPayment(
  input: SubmitPaymentInput,
  actor: AuthUser,
  ipAddress?: string | null
) {
  if (input.amountPaise <= 0n) {
    throw new AppError(
      400,
      "INVALID_PAYMENT_AMOUNT",
      "Payment amount must be greater than zero"
    );
  }

  const existing = await prisma.payment.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
  });
  if (existing) {
    return { payment: existing, replayed: true };
  }

  const branchId = actor.branchId;

  return prisma.$transaction(async (tx) => {
    const again = await tx.payment.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (again) {
      return { payment: again, replayed: true };
    }

    const customer = await tx.customer.findFirst({
      where: { id: input.customerId, branchId },
    });
    if (!customer) {
      throw new AppError(404, "CUSTOMER_NOT_FOUND", "Customer not found");
    }

    if (actor.roleCode === "CUSTOMER" && actor.customerId !== customer.id) {
      throw new AppError(
        403,
        "FORBIDDEN",
        "You can only submit payments for your own account"
      );
    }

    if (input.saleId) {
      const sale = await tx.sale.findFirst({
        where: { id: input.saleId, branchId, customerId: customer.id },
      });
      if (!sale) {
        throw new AppError(
          404,
          "SALE_NOT_FOUND",
          "Linked invoice not found for this customer"
        );
      }
    }

    const canAutoVerify =
      actor.roleCode !== "CUSTOMER" &&
      input.autoVerifyIfAuthorized === true &&
      (actor.roleCode === "OWNER" ||
        actor.roleCode === "ACCOUNTANT" ||
        actor.permissions.includes("VERIFY_PAYMENTS"));

    const initialStatus = canAutoVerify
      ? PaymentStatus.VERIFIED
      : PaymentStatus.PENDING_VERIFICATION;

    const payment = await tx.payment.create({
      data: {
        branchId,
        customerId: customer.id,
        saleId: input.saleId ?? null,
        amountPaise: input.amountPaise,
        paymentMode: input.paymentMode,
        utrReference: input.utrReference?.trim() || null,
        status: initialStatus,
        notes: input.notes ?? null,
        idempotencyKey: input.idempotencyKey,
        submittedByUserId: actor.id,
        ...(canAutoVerify
          ? { verifiedByUserId: actor.id, verifiedAt: new Date() }
          : {}),
      },
    });

    if (canAutoVerify) {
      await applyVerifiedPaymentEffectsTx(tx, payment.id, actor.id);
    }

    await writeAuditLog(
      {
        branchId,
        actorUserId: actor.id,
        action: canAutoVerify
          ? "PAYMENT_RECORDED_VERIFIED"
          : "PAYMENT_SUBMITTED_PENDING",
        entityType: "PAYMENT",
        entityId: payment.id,
        metadata: {
          customerId: customer.id,
          amountPaise: input.amountPaise.toString(),
          paymentMode: input.paymentMode,
          utrReference: payment.utrReference,
        },
        ipAddress,
      },
      tx
    );

    await publishRealtimeEvent(
      {
        branchId,
        customerId: customer.id,
        eventType: "payment.updated",
        payload: {
          paymentId: payment.id,
          customerId: customer.id,
          status: payment.status,
          amountPaise: payment.amountPaise.toString(),
        },
      },
      tx
    );

    return { payment, replayed: false };
  });
}

async function applyVerifiedPaymentEffectsTx(
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  paymentId: string,
  verifierUserId: string
) {
  const payment = await tx.payment.findUnique({ where: { id: paymentId } });
  if (!payment) {
    throw new AppError(404, "PAYMENT_NOT_FOUND", "Payment not found");
  }

  const customer = await tx.customer.findUnique({
    where: { id: payment.customerId },
  });
  if (!customer) {
    throw new AppError(404, "CUSTOMER_NOT_FOUND", "Customer not found");
  }

  if (!customer.isWalkIn) {
    await appendLedgerEntryTx(tx, {
      branchId: payment.branchId,
      customerId: payment.customerId,
      entryType: LedgerEntryType.PAYMENT_RECEIVED,
      creditPaise: payment.amountPaise,
      referenceType: "PAYMENT",
      referenceId: payment.id,
      description: `Verified ${payment.paymentMode}${payment.utrReference ? ` (UTR: ${payment.utrReference})` : ""}`,
      idempotencyKey: `pay-verify-le-${payment.id}`,
    });
  }

  // Allocate verified payment toward linked sale or oldest open invoices
  let remainingToAllocate = payment.amountPaise;

  if (payment.saleId) {
    const sale = await tx.sale.findUnique({ where: { id: payment.saleId } });
    if (sale && sale.duePaise > 0n) {
      const alloc =
        remainingToAllocate < sale.duePaise
          ? remainingToAllocate
          : sale.duePaise;
      const newPaid = sale.paidPaise + alloc;
      const newDue = sale.duePaise - alloc;
      await tx.sale.update({
        where: { id: sale.id },
        data: {
          paidPaise: newPaid,
          duePaise: newDue,
          status: newDue === 0n ? SaleStatus.COMPLETED : SaleStatus.PARTIAL,
        },
      });
      remainingToAllocate -= alloc;
    }
  } else {
    const openSales = await tx.sale.findMany({
      where: {
        branchId: payment.branchId,
        customerId: payment.customerId,
        duePaise: { gt: 0n },
        status: { in: [SaleStatus.UNPAID, SaleStatus.PARTIAL] },
      },
      orderBy: { createdAt: "asc" },
    });

    for (const sale of openSales) {
      if (remainingToAllocate <= 0n) break;
      const alloc =
        remainingToAllocate < sale.duePaise
          ? remainingToAllocate
          : sale.duePaise;
      const newPaid = sale.paidPaise + alloc;
      const newDue = sale.duePaise - alloc;
      await tx.sale.update({
        where: { id: sale.id },
        data: {
          paidPaise: newPaid,
          duePaise: newDue,
          status: newDue === 0n ? SaleStatus.COMPLETED : SaleStatus.PARTIAL,
        },
      });
      remainingToAllocate -= alloc;
    }
  }

  await writeAuditLog(
    {
      branchId: payment.branchId,
      actorUserId: verifierUserId,
      action: "PAYMENT_VERIFIED",
      entityType: "PAYMENT",
      entityId: payment.id,
      metadata: {
        customerId: payment.customerId,
        amountPaise: payment.amountPaise.toString(),
      },
    },
    tx
  );
}

export async function verifyOrRejectPayment(
  input: {
    paymentId: string;
    decision: "VERIFY" | "REJECT";
    rejectedReason?: string;
  },
  actor: AuthUser,
  ipAddress?: string | null
) {
  return prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<
      Array<{
        id: string;
        status: PaymentStatus;
        branchId: string;
        customerId: string;
        amountPaise: bigint;
      }>
    >`
      SELECT id, status, "branchId", "customerId", "amountPaise"
      FROM payments
      WHERE id = ${input.paymentId} AND "branchId" = ${actor.branchId}
      FOR UPDATE
    `;
    const payment = locked[0];
    if (!payment) {
      throw new AppError(404, "PAYMENT_NOT_FOUND", "Payment record not found");
    }
    if (payment.status !== PaymentStatus.PENDING_VERIFICATION) {
      throw new AppError(
        409,
        "PAYMENT_ALREADY_PROCESSED",
        `Payment is already ${payment.status}`
      );
    }

    if (input.decision === "REJECT") {
      const updated = await tx.payment.update({
        where: { id: payment.id },
        data: {
          status: PaymentStatus.REJECTED,
          verifiedByUserId: actor.id,
          verifiedAt: new Date(),
          rejectedReason:
            input.rejectedReason?.trim() || "Reference could not be verified",
        },
      });

      await writeAuditLog(
        {
          branchId: actor.branchId,
          actorUserId: actor.id,
          action: "PAYMENT_REJECTED",
          entityType: "PAYMENT",
          entityId: payment.id,
          metadata: { reason: updated.rejectedReason },
          ipAddress,
        },
        tx
      );

      await publishRealtimeEvent(
        {
          branchId: actor.branchId,
          customerId: payment.customerId,
          eventType: "payment.updated",
          payload: { paymentId: payment.id, status: "REJECTED" },
        },
        tx
      );

      return updated;
    }

    const updated = await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: PaymentStatus.VERIFIED,
        verifiedByUserId: actor.id,
        verifiedAt: new Date(),
      },
    });

    await applyVerifiedPaymentEffectsTx(tx, payment.id, actor.id);

    await publishRealtimeEvent(
      {
        branchId: actor.branchId,
        customerId: payment.customerId,
        eventType: "payment.updated",
        payload: {
          paymentId: payment.id,
          status: "VERIFIED",
          amountPaise: payment.amountPaise.toString(),
        },
      },
      tx
    );

    return updated;
  });
}
