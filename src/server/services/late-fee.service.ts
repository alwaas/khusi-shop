import {
  LedgerEntryType,
  NotificationChannel,
  NotificationEventType,
  SaleStatus,
} from "@prisma/client";
import { prisma } from "../db";
import { calculateLateFeeForSale } from "@/lib/late-fee";
import { formatINR } from "@/lib/money";
import { appendLedgerEntryTx } from "./ledger.service";
import { writeAuditLog } from "../audit";

/**
 * Evaluates all overdue sales in a branch and applies idempotent late fees.
 * A unique constraint on (branchId, saleId, periodKey) ensures the same overdue
 * period is never charged twice even across retries or concurrent cron executions.
 */
export async function runLateFeeJobForBranch(
  branchId: string,
  asOfDate: Date = new Date(),
  actorUserId?: string | null
) {
  const rule = await prisma.lateFeeRule.findUnique({ where: { branchId } });
  if (!rule || !rule.enabled) {
    return {
      branchId,
      evaluated: 0,
      chargedCount: 0,
      totalFeePaise: 0n,
      skippedDisabled: true,
    };
  }

  const periodKey = asOfDate.toISOString().slice(0, 10); // YYYY-MM-DD

  const overdueSales = await prisma.sale.findMany({
    where: {
      branchId,
      duePaise: { gt: 0n },
      dueDate: { lt: asOfDate },
      status: { in: [SaleStatus.UNPAID, SaleStatus.PARTIAL] },
      customer: { isWalkIn: false, lateFeeExempt: false },
    },
    include: { customer: true },
  });

  let chargedCount = 0;
  let totalFeePaise = 0n;

  for (const sale of overdueSales) {
    if (!sale.dueDate) continue;

    // Check idempotency key BEFORE transaction
    const existingRun = await prisma.lateFeeRun.findUnique({
      where: {
        branchId_saleId_periodKey: {
          branchId,
          saleId: sale.id,
          periodKey,
        },
      },
    });
    if (existingRun) continue;

    const prevFeeAgg = await prisma.lateFeeRun.aggregate({
      where: { saleId: sale.id },
      _sum: { feePaise: true },
    });
    const alreadyChargedPaise = prevFeeAgg._sum.feePaise ?? 0n;

    const calc = calculateLateFeeForSale({
      overduePrincipalPaise: sale.duePaise,
      dueDate: sale.dueDate,
      asOfDate,
      rule: {
        enabled: rule.enabled,
        feeType: rule.feeType,
        rateBps: rule.rateBps,
        flatFeePaise: rule.flatFeePaise,
        gracePeriodDays: rule.gracePeriodDays,
        maxCapPercentBps: rule.maxCapPercentBps,
        maxCapPaise: rule.maxCapPaise,
        calculationMode: rule.calculationMode,
        startDate: rule.startDate,
        stopDate: rule.stopDate,
      },
      alreadyChargedPaise,
      customerExempt: sale.customer.lateFeeExempt,
    });

    if (calc.deltaFeePaise <= 0n) continue;

    await prisma.$transaction(async (tx) => {
      const doubleCheck = await tx.lateFeeRun.findUnique({
        where: {
          branchId_saleId_periodKey: { branchId, saleId: sale.id, periodKey },
        },
      });
      if (doubleCheck) return;

      const ledgerEntry = await appendLedgerEntryTx(tx, {
        branchId,
        customerId: sale.customerId,
        entryType: LedgerEntryType.LATE_FEE,
        debitPaise: calc.deltaFeePaise,
        referenceType: "LATE_FEE",
        referenceId: sale.id,
        description: `Late fee for ${sale.invoiceNumber} (${periodKey})`,
        idempotencyKey: `lf-${sale.id}-${periodKey}`,
      });

      await tx.lateFeeRun.create({
        data: {
          branchId,
          saleId: sale.id,
          periodKey,
          feePaise: calc.deltaFeePaise,
          ledgerEntryId: ledgerEntry.id,
        },
      });

      await tx.notification.create({
        data: {
          branchId,
          customerId: sale.customerId,
          eventType: NotificationEventType.OVERDUE_PAYMENT,
          channel: NotificationChannel.IN_APP,
          title: `Overdue Late Fee Applied (${sale.invoiceNumber})`,
          message: `A late fee of ${formatINR(calc.deltaFeePaise)} was applied on overdue invoice ${sale.invoiceNumber}.`,
        },
      });

      await writeAuditLog(
        {
          branchId,
          actorUserId: actorUserId ?? null,
          action: "LATE_FEE_APPLIED",
          entityType: "SALE",
          entityId: sale.id,
          metadata: {
            invoiceNumber: sale.invoiceNumber,
            periodKey,
            feePaise: calc.deltaFeePaise.toString(),
            billableDays: calc.billableDays,
          },
        },
        tx
      );
    });

    chargedCount++;
    totalFeePaise += calc.deltaFeePaise;
  }

  return {
    branchId,
    periodKey,
    evaluated: overdueSales.length,
    chargedCount,
    totalFeePaise,
    skippedDisabled: false,
  };
}
