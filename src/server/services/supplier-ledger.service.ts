import {
  type ExpenseCategory,
  type PaymentMode,
  type Prisma,
  SupplierLedgerEntryType,
} from "@prisma/client";
import { prisma } from "../db";
import { AppError } from "../errors";
import { hasPermission, PERMISSIONS, type AuthUser } from "../rbac";
import { writeAuditLog } from "../audit";

export interface SupplierLedgerTxInput {
  branchId: string;
  supplierId: string;
  entryType: SupplierLedgerEntryType;
  creditPaise?: bigint;
  debitPaise?: bigint;
  paymentMode?: PaymentMode | null;
  referenceNo?: string | null;
  referenceType: string;
  referenceId: string;
  description: string;
  idempotencyKey: string;
  createdByUserId: string;
}

/**
 * Appends an immutable entry to Supplier Payable Khata inside an active transaction
 * with row-level locking (`FOR UPDATE`) and idempotency protection.
 */
export async function appendSupplierLedgerEntryTx(
  tx: Prisma.TransactionClient,
  input: SupplierLedgerTxInput
) {
  const existing = await tx.supplierLedgerEntry.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
  });
  if (existing) {
    return existing;
  }

  const creditPaise = input.creditPaise ?? 0n;
  const debitPaise = input.debitPaise ?? 0n;
  if (
    creditPaise < 0n ||
    debitPaise < 0n ||
    (creditPaise === 0n && debitPaise === 0n)
  ) {
    throw new AppError(
      400,
      "INVALID_SUPPLIER_LEDGER_ENTRY",
      "Supplier ledger entry must have positive debit or credit"
    );
  }

  const locked = await tx.$queryRaw<
    Array<{ id: string; currentBalancePaise: bigint; branchId: string }>
  >`
    SELECT id, "currentBalancePaise", "branchId"
    FROM suppliers
    WHERE id = ${input.supplierId} AND "branchId" = ${input.branchId}
    FOR UPDATE
  `;

  const supplier = locked[0];
  if (!supplier) {
    throw new AppError(
      404,
      "SUPPLIER_NOT_FOUND",
      "Supplier not found in branch"
    );
  }

  const nextBalance = supplier.currentBalancePaise + creditPaise - debitPaise;

  await tx.supplier.update({
    where: { id: supplier.id },
    data: { currentBalancePaise: nextBalance },
  });

  return tx.supplierLedgerEntry.create({
    data: {
      branchId: input.branchId,
      supplierId: supplier.id,
      entryType: input.entryType,
      creditPaise,
      debitPaise,
      balanceAfterPaise: nextBalance,
      paymentMode: input.paymentMode ?? null,
      referenceNo: input.referenceNo ?? null,
      referenceType: input.referenceType,
      referenceId: input.referenceId,
      description: input.description,
      idempotencyKey: input.idempotencyKey,
      createdByUserId: input.createdByUserId,
    },
  });
}

export async function recordSupplierPayment(
  input: {
    supplierId: string;
    amountPaise: bigint;
    paymentMode: PaymentMode;
    referenceNo?: string | null;
    notes?: string | null;
    idempotencyKey: string;
  },
  actor: AuthUser,
  ipAddress?: string | null
) {
  if (!hasPermission(actor, PERMISSIONS.CREATE_PURCHASE)) {
    throw new AppError(
      403,
      "FORBIDDEN",
      "Not authorized to record supplier payments"
    );
  }
  if (input.amountPaise <= 0n) {
    throw new AppError(
      400,
      "INVALID_AMOUNT",
      "Supplier payment amount must be positive"
    );
  }

  return prisma.$transaction(async (tx) => {
    const existing = await tx.supplierLedgerEntry.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (existing) {
      return { deduplicated: true, entry: existing };
    }

    const entry = await appendSupplierLedgerEntryTx(tx, {
      branchId: actor.branchId,
      supplierId: input.supplierId,
      entryType: SupplierLedgerEntryType.PAYMENT,
      debitPaise: input.amountPaise,
      paymentMode: input.paymentMode,
      referenceNo: input.referenceNo?.trim() || null,
      referenceType: "SUPPLIER_PAYMENT",
      referenceId: input.idempotencyKey,
      description:
        input.notes?.trim() ||
        `Payment to supplier (${input.paymentMode}${input.referenceNo ? ` #${input.referenceNo}` : ""})`,
      idempotencyKey: input.idempotencyKey,
      createdByUserId: actor.id,
    });

    await writeAuditLog(
      {
        branchId: actor.branchId,
        actorUserId: actor.id,
        action: "SUPPLIER_PAYMENT_RECORDED",
        entityType: "SUPPLIER",
        entityId: input.supplierId,
        metadata: {
          amountPaise: input.amountPaise.toString(),
          paymentMode: input.paymentMode,
          referenceNo: input.referenceNo ?? null,
        },
        ipAddress,
      },
      tx
    );

    return { deduplicated: false, entry };
  });
}

export async function getSupplierStatement(
  supplierId: string,
  branchId: string
) {
  const supplier = await prisma.supplier.findFirst({
    where: { id: supplierId, branchId },
  });
  if (!supplier) {
    throw new AppError(404, "SUPPLIER_NOT_FOUND", "Supplier not found");
  }

  const [entries, purchases] = await Promise.all([
    prisma.supplierLedgerEntry.findMany({
      where: { supplierId: supplier.id, branchId },
      include: { createdBy: { select: { name: true } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 200,
    }),
    prisma.purchase.findMany({
      where: { supplierId: supplier.id, branchId },
      orderBy: { purchaseDate: "desc" },
      take: 50,
    }),
  ]);

  return { supplier, entries, purchases };
}

export async function reconcileSupplierLedger(supplierId: string) {
  const supplier = await prisma.supplier.findUnique({
    where: { id: supplierId },
  });
  if (!supplier) {
    throw new AppError(404, "SUPPLIER_NOT_FOUND", "Supplier not found");
  }

  const agg = await prisma.supplierLedgerEntry.aggregate({
    where: { supplierId },
    _sum: { creditPaise: true, debitPaise: true },
  });

  const calculatedBalance =
    supplier.openingBalancePaise +
    (agg._sum.creditPaise ?? 0n) -
    (agg._sum.debitPaise ?? 0n);

  return {
    supplierId: supplier.id,
    projectedBalancePaise: supplier.currentBalancePaise,
    calculatedBalancePaise: calculatedBalance,
    reconciled: supplier.currentBalancePaise === calculatedBalance,
  };
}

export async function recordShopExpense(
  input: {
    category: ExpenseCategory;
    amountPaise: bigint;
    paymentMode: PaymentMode;
    description: string;
    referenceNo?: string | null;
    expenseDate?: Date;
    idempotencyKey: string;
  },
  actor: AuthUser,
  ipAddress?: string | null
) {
  if (
    !hasPermission(actor, PERMISSIONS.CREATE_PURCHASE) &&
    !hasPermission(actor, PERMISSIONS.MANAGE_SETTINGS)
  ) {
    throw new AppError(
      403,
      "FORBIDDEN",
      "Not authorized to record shop expenses"
    );
  }
  if (input.amountPaise <= 0n) {
    throw new AppError(
      400,
      "INVALID_AMOUNT",
      "Expense amount must be positive"
    );
  }

  return prisma.$transaction(async (tx) => {
    const existing = await tx.shopExpense.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (existing) {
      return { deduplicated: true, expense: existing };
    }

    const expense = await tx.shopExpense.create({
      data: {
        branchId: actor.branchId,
        category: input.category,
        amountPaise: input.amountPaise,
        paymentMode: input.paymentMode,
        description: input.description.trim(),
        referenceNo: input.referenceNo?.trim() || null,
        expenseDate: input.expenseDate ?? new Date(),
        idempotencyKey: input.idempotencyKey,
        createdByUserId: actor.id,
      },
    });

    await writeAuditLog(
      {
        branchId: actor.branchId,
        actorUserId: actor.id,
        action: "SHOP_EXPENSE_RECORDED",
        entityType: "SHOP_EXPENSE",
        entityId: expense.id,
        metadata: {
          category: expense.category,
          amountPaise: expense.amountPaise.toString(),
          paymentMode: expense.paymentMode,
        },
        ipAddress,
      },
      tx
    );

    return { deduplicated: false, expense };
  });
}

/**
 * Computes Cashbook Drawer Position (Cash In - Cash Out), Expenses by Category,
 * and Profit-Gated Net Profit (Gross Profit - Total Operating Expenses).
 */
export async function getCashbookAndExpensesSummary(
  actor: AuthUser,
  range: { from: Date; to: Date }
) {
  if (!hasPermission(actor, PERMISSIONS.VIEW_REPORTS)) {
    throw new AppError(
      403,
      "FORBIDDEN",
      "Not authorized to view cashbook and expenses"
    );
  }

  const branchId = actor.branchId;
  const canViewProfit = hasPermission(actor, PERMISSIONS.VIEW_PROFIT);

  const [expenses, verifiedPayments, supplierPayments, sales] =
    await Promise.all([
      prisma.shopExpense.findMany({
        where: {
          branchId,
          expenseDate: { gte: range.from, lte: range.to },
        },
        include: { createdBy: { select: { name: true } } },
        orderBy: [{ expenseDate: "desc" }, { createdAt: "desc" }],
      }),
      prisma.payment.findMany({
        where: {
          branchId,
          status: "VERIFIED",
          createdAt: { gte: range.from, lte: range.to },
        },
        select: { amountPaise: true, paymentMode: true },
      }),
      prisma.supplierLedgerEntry.findMany({
        where: {
          branchId,
          entryType: SupplierLedgerEntryType.PAYMENT,
          createdAt: { gte: range.from, lte: range.to },
        },
        select: { debitPaise: true, paymentMode: true },
      }),
      canViewProfit
        ? prisma.sale.findMany({
            where: {
              branchId,
              status: { not: "VOID" },
              createdAt: { gte: range.from, lte: range.to },
            },
            include: {
              items: {
                select: {
                  taxablePaise: true,
                  unitCostPaise: true,
                  quantity: true,
                },
              },
            },
          })
        : Promise.resolve([]),
    ]);

  let cashInPaise = 0n;
  let digitalInPaise = 0n;
  for (const p of verifiedPayments) {
    if (p.paymentMode === "CASH") cashInPaise += p.amountPaise;
    else digitalInPaise += p.amountPaise;
  }

  let cashExpensesPaise = 0n;
  let digitalExpensesPaise = 0n;
  const byCategoryMap = new Map<
    string,
    { category: string; count: number; totalPaise: bigint }
  >();

  for (const e of expenses) {
    if (e.paymentMode === "CASH") cashExpensesPaise += e.amountPaise;
    else digitalExpensesPaise += e.amountPaise;

    const bucket = byCategoryMap.get(e.category) ?? {
      category: e.category,
      count: 0,
      totalPaise: 0n,
    };
    bucket.count += 1;
    bucket.totalPaise += e.amountPaise;
    byCategoryMap.set(e.category, bucket);
  }

  let cashSupplierOutPaise = 0n;
  let digitalSupplierOutPaise = 0n;
  for (const sp of supplierPayments) {
    if (sp.paymentMode === "CASH") cashSupplierOutPaise += sp.debitPaise;
    else digitalSupplierOutPaise += sp.debitPaise;
  }

  const totalExpensesPaise = cashExpensesPaise + digitalExpensesPaise;
  const totalCashOutPaise = cashExpensesPaise + cashSupplierOutPaise;
  const netCashDrawerPaise = cashInPaise - totalCashOutPaise;

  let grossProfitPaise = 0n;
  if (canViewProfit) {
    for (const s of sales) {
      let saleCost = 0n;
      for (const li of s.items) {
        saleCost += li.unitCostPaise * BigInt(li.quantity);
      }
      grossProfitPaise += s.taxablePaise - saleCost;
    }
  }

  return {
    cashbook: {
      cashInPaise,
      digitalInPaise,
      cashExpensesPaise,
      digitalExpensesPaise,
      cashSupplierOutPaise,
      digitalSupplierOutPaise,
      totalCashOutPaise,
      netCashDrawerPaise,
      totalExpensesPaise,
      ...(canViewProfit
        ? {
            grossProfitPaise,
            netProfitPaise: grossProfitPaise - totalExpensesPaise,
          }
        : {}),
    },
    expensesByCategory: Array.from(byCategoryMap.values()).sort((a, b) =>
      Number(b.totalPaise - a.totalPaise)
    ),
    expenses: expenses.map((e) => ({
      id: e.id,
      category: e.category,
      amountPaise: e.amountPaise,
      paymentMode: e.paymentMode,
      description: e.description,
      referenceNo: e.referenceNo,
      expenseDate: e.expenseDate,
      createdByName: e.createdBy.name,
    })),
  };
}
