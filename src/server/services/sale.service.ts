import {
  LedgerEntryType,
  MovementType,
  PaymentMode,
  PaymentStatus,
  PricingTier,
  SaleStatus,
} from "@prisma/client";
import { prisma } from "../db";
import { AppError } from "../errors";
import { type AuthUser } from "../rbac";
import { computeLineGst } from "@/lib/gst";
import { resolveVariantUnitPrice } from "@/lib/pricing";
import {
  formatInvoiceNumber,
  getIndianFinancialYear,
} from "@/lib/invoice-number";
import { formatLateFeePolicySummary } from "@/lib/late-fee";
import { applyStockMovementTx } from "./inventory.service";
import { appendLedgerEntryTx } from "./ledger.service";
import { writeAuditLog } from "../audit";
import { publishRealtimeEvent } from "../realtime";

export interface SaleLineInput {
  variantId: string;
  quantity: number;
  unitPricePaiseOverride?: bigint | null;
  discountPaise?: bigint;
}

export interface CreateSaleInput {
  customerId: string;
  idempotencyKey: string;
  pricingTierOverride?: PricingTier;
  isInterState?: boolean;
  invoiceDiscountPaise?: bigint;
  paidPaise?: bigint;
  paymentMode?: PaymentMode;
  utrReference?: string;
  dueDate?: Date | null;
  notes?: string;
  syncedFromOffline?: boolean;
  overrideCreditLimit?: boolean;
  items: SaleLineInput[];
}

export async function createSale(
  input: CreateSaleInput,
  actor: AuthUser,
  ipAddress?: string | null
) {
  if (!input.items.length) {
    throw new AppError(
      400,
      "EMPTY_BILL",
      "At least one item is required to create a bill"
    );
  }

  // Idempotent replay check
  const existingSale = await prisma.sale.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
    include: { items: true, customer: true, payments: true },
  });
  if (existingSale) {
    return { sale: existingSale, replayed: true, creditWarning: null };
  }

  const branchId = actor.branchId;

  let result;
  try {
    result = await prisma.$transaction(async (tx) => {
      const doubleCheck = await tx.sale.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        include: { items: true, customer: true, payments: true },
      });
      if (doubleCheck) {
        return {
          sale: doubleCheck,
          replayed: true,
          creditWarning: null as string | null,
        };
      }

      const customer = await tx.customer.findFirst({
        where: { id: input.customerId, branchId, isActive: true },
      });
      if (!customer) {
        throw new AppError(
          404,
          "CUSTOMER_NOT_FOUND",
          "Selected customer does not exist"
        );
      }

      const setting = await tx.setting.findUnique({ where: { branchId } });
      const lateFeeRule = await tx.lateFeeRule.findUnique({
        where: { branchId },
      });

      const fy = getIndianFinancialYear();
      // Row-lock invoice sequence for branch + financialYear
      await tx.invoiceSequence.upsert({
        where: { branchId_financialYear: { branchId, financialYear: fy } },
        update: {},
        create: { branchId, financialYear: fy, lastSeq: 0 },
      });

      const seqRows = await tx.$queryRaw<
        Array<{ id: string; lastSeq: number }>
      >`
      SELECT id, "lastSeq"
      FROM invoice_sequences
      WHERE "branchId" = ${branchId} AND "financialYear" = ${fy}
      FOR UPDATE
    `;
      const nextSeq = (seqRows[0]?.lastSeq ?? 0) + 1;
      await tx.invoiceSequence.update({
        where: { branchId_financialYear: { branchId, financialYear: fy } },
        data: { lastSeq: nextSeq },
      });

      const invoiceNumber = formatInvoiceNumber(
        setting?.invoicePrefix ?? "INV",
        fy,
        nextSeq
      );
      const effectiveTier = input.pricingTierOverride ?? customer.pricingTier;
      const isInterState =
        input.isInterState ??
        Boolean(
          customer.stateCode &&
          setting?.stateCode &&
          customer.stateCode !== setting.stateCode
        );

      // Sort items deterministically by variantId to avoid lock deadlocks under concurrent sales
      const sortedLines = [...input.items].sort((a, b) =>
        a.variantId.localeCompare(b.variantId)
      );

      // Fetch customer custom variant prices
      const customPrices = await tx.customerVariantPrice.findMany({
        where: {
          customerId: customer.id,
          variantId: { in: sortedLines.map((l) => l.variantId) },
        },
      });
      const customPriceMap = new Map(
        customPrices.map((c) => [c.variantId, c.pricePaise])
      );

      let subtotalPaise = 0n;
      let totalLineDiscountPaise = 0n;
      let taxablePaise = 0n;
      let cgstPaise = 0n;
      let sgstPaise = 0n;
      let igstPaise = 0n;
      let grandTotalPaise = 0n;

      const preparedItems: Array<{
        variantId: string;
        itemNameSnapshot: string;
        skuSnapshot: string;
        hsnSnapshot: string;
        quantity: number;
        unitPricePaise: bigint;
        unitCostPaise: bigint;
        discountPaise: bigint;
        taxablePaise: bigint;
        gstPercent: number;
        cgstPaise: bigint;
        sgstPaise: bigint;
        igstPaise: bigint;
        lineTotalPaise: bigint;
      }> = [];

      for (const line of sortedLines) {
        const variant = await tx.itemVariant.findFirst({
          where: { id: line.variantId, branchId, isActive: true },
          include: { item: true },
        });
        if (!variant) {
          throw new AppError(
            404,
            "VARIANT_NOT_FOUND",
            `Variant ${line.variantId} not found`
          );
        }

        const resolved = resolveVariantUnitPrice({
          variant: {
            retailPricePaise: variant.retailPricePaise,
            wholesalePricePaise: variant.wholesalePricePaise,
            bulkPricePaise: variant.bulkPricePaise,
            bulkMinQty: variant.bulkMinQty,
          },
          customerTier: effectiveTier,
          quantity: line.quantity,
          customPricePaise: customPriceMap.get(variant.id) ?? null,
        });

        const unitPricePaise =
          line.unitPricePaiseOverride !== undefined &&
          line.unitPricePaiseOverride !== null
            ? line.unitPricePaiseOverride
            : resolved.unitPricePaise;

        const gst = computeLineGst({
          unitPricePaise,
          quantity: line.quantity,
          discountPaise: line.discountPaise ?? 0n,
          gstPercent: variant.item.gstPercent,
          taxInclusive: variant.item.taxInclusive,
          isInterState,
        });

        subtotalPaise += gst.grossPaise;
        totalLineDiscountPaise += gst.discountPaise;
        taxablePaise += gst.taxablePaise;
        cgstPaise += gst.cgstPaise;
        sgstPaise += gst.sgstPaise;
        igstPaise += gst.igstPaise;
        grandTotalPaise += gst.lineTotalPaise;

        preparedItems.push({
          variantId: variant.id,
          itemNameSnapshot: `${variant.item.name} - ${variant.variantName} (${variant.colour})`,
          skuSnapshot: variant.sku,
          hsnSnapshot: variant.item.hsnCode,
          quantity: line.quantity,
          unitPricePaise,
          unitCostPaise: variant.purchasePricePaise,
          discountPaise: gst.discountPaise,
          taxablePaise: gst.taxablePaise,
          gstPercent: variant.item.gstPercent,
          cgstPaise: gst.cgstPaise,
          sgstPaise: gst.sgstPaise,
          igstPaise: gst.igstPaise,
          lineTotalPaise: gst.lineTotalPaise,
        });
      }

      const invoiceDiscountPaise = input.invoiceDiscountPaise ?? 0n;
      if (invoiceDiscountPaise < 0n || invoiceDiscountPaise > grandTotalPaise) {
        throw new AppError(
          400,
          "INVALID_DISCOUNT",
          "Invoice discount exceeds bill total"
        );
      }

      const finalGrandTotal = grandTotalPaise - invoiceDiscountPaise;
      const totalDiscountPaise = totalLineDiscountPaise + invoiceDiscountPaise;

      const paidPaise =
        input.paidPaise ?? (customer.isWalkIn ? finalGrandTotal : 0n);
      if (paidPaise < 0n || paidPaise > finalGrandTotal) {
        throw new AppError(
          400,
          "INVALID_PAYMENT_AMOUNT",
          "Paid amount must be between 0 and grand total"
        );
      }

      if (customer.isWalkIn && paidPaise < finalGrandTotal) {
        throw new AppError(
          400,
          "WALKIN_FULL_PAYMENT_REQUIRED",
          "Walk-in cash customer cannot have Udhaar balance. Select a named customer."
        );
      }

      const duePaise = finalGrandTotal - paidPaise;
      let creditWarning: string | null = null;

      if (
        !customer.isWalkIn &&
        duePaise > 0n &&
        customer.creditLimitPaise > 0n
      ) {
        const projectedBalance = customer.currentBalancePaise + duePaise;
        if (projectedBalance > customer.creditLimitPaise) {
          const msg = `Customer credit limit exceeded (${projectedBalance.toString()} > ${customer.creditLimitPaise.toString()} paise)`;
          if (
            setting?.creditLimitMode === "BLOCK" &&
            !(actor.roleCode === "OWNER" && input.overrideCreditLimit)
          ) {
            throw new AppError(409, "CREDIT_LIMIT_EXCEEDED", msg);
          }
          creditWarning = msg;
        }
      }

      const status =
        duePaise === 0n
          ? SaleStatus.COMPLETED
          : paidPaise > 0n
            ? SaleStatus.PARTIAL
            : SaleStatus.UNPAID;

      const defaultDueDays = setting?.defaultDueDays ?? 15;
      const dueDate =
        duePaise > 0n
          ? (input.dueDate ??
            new Date(Date.now() + defaultDueDays * 86_400_000))
          : null;

      const lateFeePolicyMsg = lateFeeRule
        ? formatLateFeePolicySummary({
            enabled: lateFeeRule.enabled,
            feeType: lateFeeRule.feeType,
            rateBps: lateFeeRule.rateBps,
            flatFeePaise: lateFeeRule.flatFeePaise,
            gracePeriodDays: lateFeeRule.gracePeriodDays,
            maxCapPercentBps: lateFeeRule.maxCapPercentBps,
            maxCapPaise: lateFeeRule.maxCapPaise,
            calculationMode: lateFeeRule.calculationMode,
            startDate: lateFeeRule.startDate,
            stopDate: lateFeeRule.stopDate,
          })
        : "Late fee: No automatic late fee applied (0%).";

      const sale = await tx.sale.create({
        data: {
          branchId,
          customerId: customer.id,
          invoiceNumber,
          financialYear: fy,
          idempotencyKey: input.idempotencyKey,
          pricingTier: effectiveTier,
          isInterState,
          subtotalPaise,
          discountPaise: totalDiscountPaise,
          taxablePaise,
          cgstPaise,
          sgstPaise,
          igstPaise,
          grandTotalPaise: finalGrandTotal,
          paidPaise,
          duePaise,
          dueDate,
          status,
          notes: input.notes ?? null,
          lateFeePolicyMsg,
          syncedFromOffline: Boolean(input.syncedFromOffline),
          createdByUserId: actor.id,
          items: {
            create: preparedItems,
          },
        },
        include: {
          items: true,
          customer: true,
        },
      });

      // Deduct stock atomically via locked stock movements
      for (const item of preparedItems) {
        await applyStockMovementTx(tx, {
          branchId,
          variantId: item.variantId,
          movementType: MovementType.SALE_OUT,
          quantityDelta: -item.quantity,
          unitCostPaise: item.unitCostPaise,
          referenceType: "SALE",
          referenceId: sale.id,
          reason: `Invoice ${invoiceNumber}`,
          performedByUserId: actor.id,
        });
      }

      // Record Udhaar ledger entries for named customers
      if (!customer.isWalkIn) {
        await appendLedgerEntryTx(tx, {
          branchId,
          customerId: customer.id,
          entryType: LedgerEntryType.SALE_INVOICE,
          debitPaise: finalGrandTotal,
          referenceType: "SALE",
          referenceId: sale.id,
          description: `Invoice ${invoiceNumber}`,
          idempotencyKey: `sale-inv-${sale.id}`,
        });
      }

      // Record upfront counter payment if paidPaise > 0
      if (paidPaise > 0n) {
        const payment = await tx.payment.create({
          data: {
            branchId,
            customerId: customer.id,
            saleId: sale.id,
            amountPaise: paidPaise,
            paymentMode: input.paymentMode ?? PaymentMode.CASH,
            utrReference: input.utrReference ?? null,
            status: PaymentStatus.VERIFIED,
            idempotencyKey: `sale-pay-${sale.id}`,
            submittedByUserId: actor.id,
            verifiedByUserId: actor.id,
            verifiedAt: new Date(),
          },
        });

        if (!customer.isWalkIn) {
          await appendLedgerEntryTx(tx, {
            branchId,
            customerId: customer.id,
            entryType: LedgerEntryType.PAYMENT_RECEIVED,
            creditPaise: paidPaise,
            referenceType: "PAYMENT",
            referenceId: payment.id,
            description: `Payment (${input.paymentMode ?? "CASH"}) against ${invoiceNumber}`,
            idempotencyKey: `sale-pay-le-${payment.id}`,
          });
        }
      }

      await writeAuditLog(
        {
          branchId,
          actorUserId: actor.id,
          action: "SALE_CREATED",
          entityType: "SALE",
          entityId: sale.id,
          metadata: {
            invoiceNumber,
            grandTotalPaise: finalGrandTotal.toString(),
            paidPaise: paidPaise.toString(),
            duePaise: duePaise.toString(),
            syncedFromOffline: Boolean(input.syncedFromOffline),
          },
          ipAddress,
        },
        tx
      );

      await publishRealtimeEvent(
        {
          branchId,
          customerId: customer.id,
          eventType: "sale.created",
          payload: {
            saleId: sale.id,
            invoiceNumber,
            grandTotalPaise: finalGrandTotal.toString(),
            duePaise: duePaise.toString(),
          },
        },
        tx
      );

      return { sale, replayed: false, creditWarning };
    });
  } catch (err: unknown) {
    // Handle concurrent identical idempotencyKey race cleanly by returning the committed sale
    if (
      typeof err === "object" &&
      err !== null &&
      "code" in err &&
      (err as { code?: string }).code === "P2002"
    ) {
      const winner = await prisma.sale.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        include: { items: true, customer: true, payments: true },
      });
      if (winner) {
        return { sale: winner, replayed: true, creditWarning: null };
      }
    }
    throw err;
  }

  return result;
}
