import { PricingTier, QuotationStatus, type PaymentMode } from "@prisma/client";
import { prisma } from "../db";
import { AppError } from "../errors";
import { type AuthUser } from "../rbac";
import { computeLineGst } from "@/lib/gst";
import { resolveVariantUnitPrice } from "@/lib/pricing";
import { getIndianFinancialYear } from "@/lib/invoice-number";
import { writeAuditLog } from "../audit";
import { createSale } from "./sale.service";

export interface QuoteLineCalcInput {
  variantId: string;
  itemNameSnapshot: string;
  skuSnapshot: string;
  hsnSnapshot: string;
  quantity: number;
  unitPricePaise: bigint;
  discountPaise: bigint;
  gstPercent: number;
  taxInclusive: boolean;
}

export interface ComputedQuoteSummary {
  subtotalPaise: bigint;
  discountPaise: bigint;
  taxablePaise: bigint;
  cgstPaise: bigint;
  sgstPaise: bigint;
  igstPaise: bigint;
  grandTotalPaise: bigint;
  lines: Array<{
    variantId: string;
    itemNameSnapshot: string;
    skuSnapshot: string;
    hsnSnapshot: string;
    quantity: number;
    unitPricePaise: bigint;
    discountPaise: bigint;
    taxablePaise: bigint;
    gstPercent: number;
    cgstPaise: bigint;
    sgstPaise: bigint;
    igstPaise: bigint;
    lineTotalPaise: bigint;
  }>;
}

/**
 * Pure integer-paise calculation for Proforma Quotations / Estimates.
 * Mirrors billing GST breakup without mutating inventory or financial ledgers.
 */
export function computeQuotationTotals(
  items: QuoteLineCalcInput[],
  isInterState: boolean,
  invoiceDiscountPaise = 0n
): ComputedQuoteSummary {
  if (!items.length) {
    throw new AppError(
      400,
      "EMPTY_QUOTE",
      "At least one item is required for a quotation"
    );
  }
  if (invoiceDiscountPaise < 0n) {
    throw new AppError(
      400,
      "INVALID_DISCOUNT",
      "Quotation discount cannot be negative"
    );
  }

  let subtotalPaise = 0n;
  let lineDiscountsPaise = 0n;
  let taxablePaise = 0n;
  let cgstPaise = 0n;
  let sgstPaise = 0n;
  let igstPaise = 0n;
  let grandTotalBeforeInvDiscount = 0n;

  const lines = items.map((line) => {
    const gst = computeLineGst({
      unitPricePaise: line.unitPricePaise,
      quantity: line.quantity,
      discountPaise: line.discountPaise,
      gstPercent: line.gstPercent,
      taxInclusive: line.taxInclusive,
      isInterState,
    });
    subtotalPaise += line.unitPricePaise * BigInt(line.quantity);
    lineDiscountsPaise += line.discountPaise;
    taxablePaise += gst.taxablePaise;
    cgstPaise += gst.cgstPaise;
    sgstPaise += gst.sgstPaise;
    igstPaise += gst.igstPaise;
    grandTotalBeforeInvDiscount += gst.lineTotalPaise;

    return {
      variantId: line.variantId,
      itemNameSnapshot: line.itemNameSnapshot,
      skuSnapshot: line.skuSnapshot,
      hsnSnapshot: line.hsnSnapshot,
      quantity: line.quantity,
      unitPricePaise: line.unitPricePaise,
      discountPaise: line.discountPaise,
      taxablePaise: gst.taxablePaise,
      gstPercent: line.gstPercent,
      cgstPaise: gst.cgstPaise,
      sgstPaise: gst.sgstPaise,
      igstPaise: gst.igstPaise,
      lineTotalPaise: gst.lineTotalPaise,
    };
  });

  if (invoiceDiscountPaise > grandTotalBeforeInvDiscount) {
    throw new AppError(
      400,
      "INVALID_DISCOUNT",
      "Discount exceeds quotation grand total"
    );
  }

  return {
    subtotalPaise,
    discountPaise: lineDiscountsPaise + invoiceDiscountPaise,
    taxablePaise,
    cgstPaise,
    sgstPaise,
    igstPaise,
    grandTotalPaise: grandTotalBeforeInvDiscount - invoiceDiscountPaise,
    lines,
  };
}

export async function createQuotation(
  input: {
    customerId: string;
    pricingTierOverride?: PricingTier;
    isInterState?: boolean;
    invoiceDiscountPaise?: bigint;
    validDays?: number;
    notes?: string | null;
    items: Array<{
      variantId: string;
      quantity: number;
      unitPricePaiseOverride?: bigint | null;
      discountPaise?: bigint;
    }>;
  },
  actor: AuthUser,
  ipAddress?: string | null
) {
  const branchId = actor.branchId;
  const customer = await prisma.customer.findFirst({
    where: { id: input.customerId, branchId, isActive: true },
  });
  if (!customer) {
    throw new AppError(404, "CUSTOMER_NOT_FOUND", "Customer not found");
  }

  const setting = await prisma.setting.findUnique({ where: { branchId } });
  const isInterState =
    input.isInterState ??
    Boolean(
      setting?.stateCode &&
      customer.stateCode &&
      setting.stateCode !== customer.stateCode
    );
  const tier = input.pricingTierOverride ?? customer.pricingTier;

  const variants = await prisma.itemVariant.findMany({
    where: {
      branchId,
      isActive: true,
      id: { in: input.items.map((i) => i.variantId) },
    },
    include: {
      item: true,
      customPrices: { where: { customerId: customer.id } },
    },
  });
  const varMap = new Map(variants.map((v) => [v.id, v]));

  const lineInputs: QuoteLineCalcInput[] = input.items.map((line) => {
    const v = varMap.get(line.variantId);
    if (!v) {
      throw new AppError(
        404,
        "VARIANT_NOT_FOUND",
        `Product variant ${line.variantId} not found`
      );
    }
    const custom = v.customPrices[0]?.pricePaise ?? null;
    const unitPricePaise =
      line.unitPricePaiseOverride !== undefined &&
      line.unitPricePaiseOverride !== null
        ? line.unitPricePaiseOverride
        : resolveVariantUnitPrice({
            variant: v,
            customerTier: tier,
            quantity: line.quantity,
            customPricePaise: custom,
          }).unitPricePaise;

    return {
      variantId: v.id,
      itemNameSnapshot: `${v.item.name} (${v.variantName})`,
      skuSnapshot: v.sku,
      hsnSnapshot: v.item.hsnCode,
      quantity: line.quantity,
      unitPricePaise,
      discountPaise: line.discountPaise ?? 0n,
      gstPercent: v.item.gstPercent,
      taxInclusive: v.item.taxInclusive,
    };
  });

  const computed = computeQuotationTotals(
    lineInputs,
    isInterState,
    input.invoiceDiscountPaise ?? 0n
  );

  const fy = getIndianFinancialYear();
  const existingCount = await prisma.quotation.count({ where: { branchId } });
  const quoteNumber = `QT/${fy}/${String(existingCount + 1).padStart(4, "0")}-${Date.now()
    .toString()
    .slice(-3)}`;

  const validDays = Math.min(90, Math.max(1, input.validDays ?? 7));
  const validUntil = new Date(Date.now() + validDays * 86_400_000);

  const quote = await prisma.$transaction(async (tx) => {
    const created = await tx.quotation.create({
      data: {
        branchId,
        customerId: customer.id,
        quoteNumber,
        pricingTier: tier,
        isInterState,
        subtotalPaise: computed.subtotalPaise,
        discountPaise: computed.discountPaise,
        taxablePaise: computed.taxablePaise,
        cgstPaise: computed.cgstPaise,
        sgstPaise: computed.sgstPaise,
        igstPaise: computed.igstPaise,
        grandTotalPaise: computed.grandTotalPaise,
        validUntil,
        status: QuotationStatus.DRAFT,
        notes: input.notes?.trim() || null,
        createdByUserId: actor.id,
        items: { create: computed.lines },
      },
      include: { customer: true, items: true },
    });

    await writeAuditLog(
      {
        branchId,
        actorUserId: actor.id,
        action: "QUOTATION_CREATED",
        entityType: "QUOTATION",
        entityId: created.id,
        metadata: {
          quoteNumber: created.quoteNumber,
          grandTotalPaise: created.grandTotalPaise.toString(),
        },
        ipAddress,
      },
      tx
    );

    return created;
  });

  return quote;
}

export async function convertQuotationToSale(
  quotationId: string,
  paymentOpts: {
    paidPaise: bigint;
    paymentMode: PaymentMode;
    utrReference?: string | null;
    overrideCreditLimit?: boolean;
  },
  actor: AuthUser,
  ipAddress?: string | null
) {
  const quote = await prisma.quotation.findFirst({
    where: { id: quotationId, branchId: actor.branchId },
    include: { items: true, customer: true },
  });
  if (!quote) {
    throw new AppError(404, "QUOTATION_NOT_FOUND", "Quotation not found");
  }
  if (quote.status === QuotationStatus.CANCELLED) {
    throw new AppError(
      400,
      "QUOTATION_CANCELLED",
      "Cancelled quotation cannot be converted"
    );
  }
  if (quote.status === QuotationStatus.CONVERTED && quote.convertedSaleId) {
    const existingSale = await prisma.sale.findUniqueOrThrow({
      where: { id: quote.convertedSaleId },
      include: { customer: true, items: true, payments: true },
    });
    return { alreadyConverted: true, sale: existingSale, quotation: quote };
  }

  const lineDiscounts = quote.items.reduce(
    (acc, it) => acc + it.discountPaise,
    0n
  );
  const invDiscount =
    quote.discountPaise > lineDiscounts
      ? quote.discountPaise - lineDiscounts
      : 0n;
  const effectivePaidPaise =
    quote.customer.isWalkIn && paymentOpts.paidPaise < quote.grandTotalPaise
      ? quote.grandTotalPaise
      : paymentOpts.paidPaise;

  const saleRes = await createSale(
    {
      customerId: quote.customerId,
      idempotencyKey: `quote-conv-${quote.id}`,
      pricingTierOverride: quote.pricingTier,
      isInterState: quote.isInterState,
      invoiceDiscountPaise: invDiscount,
      paidPaise: effectivePaidPaise,
      paymentMode: paymentOpts.paymentMode,
      utrReference: paymentOpts.utrReference ?? undefined,
      overrideCreditLimit: paymentOpts.overrideCreditLimit,
      notes: `Converted from ${quote.quoteNumber}`,
      items: quote.items.map((item) => ({
        variantId: item.variantId,
        quantity: item.quantity,
        unitPricePaiseOverride: item.unitPricePaise,
        discountPaise: item.discountPaise,
      })),
    },
    actor,
    ipAddress
  );

  const updatedQuote = await prisma.$transaction(async (tx) => {
    const q = await tx.quotation.update({
      where: { id: quote.id },
      data: {
        status: QuotationStatus.CONVERTED,
        convertedSaleId: saleRes.sale.id,
      },
      include: { customer: true, items: true },
    });

    await writeAuditLog(
      {
        branchId: actor.branchId,
        actorUserId: actor.id,
        action: "QUOTATION_CONVERTED",
        entityType: "QUOTATION",
        entityId: quote.id,
        metadata: {
          quoteNumber: quote.quoteNumber,
          saleId: saleRes.sale.id,
          invoiceNumber: saleRes.sale.invoiceNumber,
        },
        ipAddress,
      },
      tx
    );

    return q;
  });

  return {
    alreadyConverted: false,
    sale: saleRes.sale,
    quotation: updatedQuote,
  };
}
