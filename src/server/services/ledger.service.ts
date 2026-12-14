import type { LedgerEntryType, Prisma } from "@prisma/client";
import { prisma } from "../db";
import { AppError } from "../errors";

export interface LedgerEntryInput {
  branchId: string;
  customerId: string;
  entryType: LedgerEntryType;
  debitPaise?: bigint;
  creditPaise?: bigint;
  referenceType: string;
  referenceId: string;
  description: string;
  idempotencyKey: string;
}

/**
 * Appends an immutable Udhaar Khata ledger entry inside a transaction with row locking
 * and idempotency protection.
 */
export async function appendLedgerEntryTx(
  tx: Prisma.TransactionClient,
  input: LedgerEntryInput
) {
  const existing = await tx.ledgerEntry.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
  });
  if (existing) {
    return existing;
  }

  const debitPaise = input.debitPaise ?? 0n;
  const creditPaise = input.creditPaise ?? 0n;
  if (
    debitPaise < 0n ||
    creditPaise < 0n ||
    (debitPaise === 0n && creditPaise === 0n)
  ) {
    throw new AppError(
      400,
      "INVALID_LEDGER_ENTRY",
      "Ledger entry must have positive debit or credit"
    );
  }

  const locked = await tx.$queryRaw<
    Array<{ id: string; currentBalancePaise: bigint; branchId: string }>
  >`
    SELECT id, "currentBalancePaise", "branchId"
    FROM customers
    WHERE id = ${input.customerId} AND "branchId" = ${input.branchId}
    FOR UPDATE
  `;

  const customer = locked[0];
  if (!customer) {
    throw new AppError(
      404,
      "CUSTOMER_NOT_FOUND",
      "Customer not found in branch"
    );
  }

  const nextBalance = customer.currentBalancePaise + debitPaise - creditPaise;

  await tx.customer.update({
    where: { id: customer.id },
    data: { currentBalancePaise: nextBalance },
  });

  return tx.ledgerEntry.create({
    data: {
      branchId: input.branchId,
      customerId: customer.id,
      entryType: input.entryType,
      debitPaise,
      creditPaise,
      balanceAfterPaise: nextBalance,
      referenceType: input.referenceType,
      referenceId: input.referenceId,
      description: input.description,
      idempotencyKey: input.idempotencyKey,
    },
  });
}

/**
 * Reconciles customer.currentBalancePaise against openingBalance + SUM(debits - credits).
 */
export async function reconcileCustomerLedger(customerId: string) {
  const customer = await prisma.customer.findUnique({
    where: { id: customerId },
    select: {
      id: true,
      name: true,
      openingBalancePaise: true,
      currentBalancePaise: true,
    },
  });
  if (!customer) {
    throw new AppError(404, "CUSTOMER_NOT_FOUND", "Customer not found");
  }

  // Note: OPENING_BALANCE entries are already included in ledger_entries when customer has opening balance,
  // so ledgerBalance = SUM(debitPaise - creditPaise) when OPENING_BALANCE entry exists,
  // or openingBalancePaise if no OPENING_BALANCE entry exists.
  const entries = await prisma.ledgerEntry.findMany({
    where: { customerId },
    select: { entryType: true, debitPaise: true, creditPaise: true },
  });

  let sumNet = 0n;
  let hasOpeningEntry = false;
  for (const e of entries) {
    if (e.entryType === "OPENING_BALANCE") hasOpeningEntry = true;
    sumNet += e.debitPaise - e.creditPaise;
  }

  const expectedBalance = hasOpeningEntry
    ? sumNet
    : customer.openingBalancePaise + sumNet;

  return {
    customerId: customer.id,
    name: customer.name,
    projectedBalancePaise: customer.currentBalancePaise,
    computedBalancePaise: expectedBalance,
    reconciled: customer.currentBalancePaise === expectedBalance,
  };
}

/**
 * Returns customer statement, filtered ledger entries, ageing buckets (0-7, 8-30, 30+ days),
 * and reconciliation status.
 */
export async function getCustomerStatement(
  branchId: string,
  customerId: string,
  options?: { from?: Date; to?: Date }
) {
  const customer = await prisma.customer.findFirst({
    where: { id: customerId, branchId },
  });
  if (!customer) {
    throw new AppError(404, "CUSTOMER_NOT_FOUND", "Customer not found");
  }

  const whereDate: Prisma.LedgerEntryWhereInput = {
    branchId,
    customerId,
    ...(options?.from || options?.to
      ? {
          createdAt: {
            ...(options.from ? { gte: options.from } : {}),
            ...(options.to ? { lte: options.to } : {}),
          },
        }
      : {}),
  };

  const entries = await prisma.ledgerEntry.findMany({
    where: whereDate,
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });

  const openSales = await prisma.sale.findMany({
    where: {
      branchId,
      customerId,
      duePaise: { gt: 0n },
      status: { in: ["UNPAID", "PARTIAL"] },
    },
    orderBy: { createdAt: "asc" },
  });

  const nowMs = Date.now();
  const ageing = {
    bucket0to7Paise: 0n,
    bucket8to30Paise: 0n,
    bucket30PlusPaise: 0n,
    totalInvoiceDuePaise: 0n,
  };

  for (const s of openSales) {
    const refDate = s.dueDate ?? s.createdAt;
    const days = Math.max(
      0,
      Math.floor((nowMs - refDate.getTime()) / 86_400_000)
    );
    ageing.totalInvoiceDuePaise += s.duePaise;
    if (days <= 7) ageing.bucket0to7Paise += s.duePaise;
    else if (days <= 30) ageing.bucket8to30Paise += s.duePaise;
    else ageing.bucket30PlusPaise += s.duePaise;
  }

  const reconciliation = await reconcileCustomerLedger(customerId);

  return {
    customer,
    entries,
    openSales,
    ageing,
    reconciliation,
  };
}
