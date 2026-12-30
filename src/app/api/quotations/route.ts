import { NextRequest } from "next/server";
import { z } from "zod";
import { PricingTier, QuotationStatus } from "@prisma/client";
import { prisma } from "@/server/db";
import { requireSessionUser, verifySameOrigin } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import {
  PERMISSIONS,
  requirePermission,
  requireShopStaff,
} from "@/server/rbac";
import { rupeesToPaise } from "@/lib/money";
import { createQuotation } from "@/server/services/quotation.service";

const createQuotationSchema = z.object({
  customerId: z.string().min(1),
  pricingTierOverride: z.enum(["RETAIL", "WHOLESALE", "BULK"]).optional(),
  isInterState: z.boolean().optional(),
  invoiceDiscountRupees: z.union([z.number(), z.string()]).optional(),
  validDays: z.number().int().min(1).max(90).optional(),
  notes: z.string().max(300).optional().nullable(),
  items: z
    .array(
      z.object({
        variantId: z.string().min(1),
        quantity: z.number().int().positive(),
        unitPriceRupeesOverride: z
          .union([z.number(), z.string()])
          .optional()
          .nullable(),
        discountRupees: z.union([z.number(), z.string()]).optional(),
      })
    )
    .min(1),
});

export async function GET(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.VIEW_ALL_SALES);

    const statusParam = req.nextUrl.searchParams.get("status");
    const statusFilter =
      statusParam &&
      Object.values(QuotationStatus).includes(statusParam as QuotationStatus)
        ? (statusParam as QuotationStatus)
        : undefined;

    const quotations = await prisma.quotation.findMany({
      where: {
        branchId: user.branchId,
        ...(statusFilter ? { status: statusFilter } : {}),
      },
      include: {
        customer: { select: { id: true, name: true, phone: true } },
        items: true,
        convertedSale: { select: { id: true, invoiceNumber: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 40,
    });

    return jsonOk({ data: quotations });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    await verifySameOrigin();
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.CREATE_SALE);

    const parsed = createQuotationSchema.parse(await req.json());
    const quotation = await createQuotation(
      {
        customerId: parsed.customerId,
        pricingTierOverride: parsed.pricingTierOverride as
          PricingTier | undefined,
        isInterState: parsed.isInterState,
        invoiceDiscountPaise: parsed.invoiceDiscountRupees
          ? rupeesToPaise(parsed.invoiceDiscountRupees)
          : 0n,
        validDays: parsed.validDays,
        notes: parsed.notes,
        items: parsed.items.map((i) => ({
          variantId: i.variantId,
          quantity: i.quantity,
          unitPricePaiseOverride:
            i.unitPriceRupeesOverride !== undefined &&
            i.unitPriceRupeesOverride !== null
              ? rupeesToPaise(i.unitPriceRupeesOverride)
              : null,
          discountPaise: i.discountRupees
            ? rupeesToPaise(i.discountRupees)
            : 0n,
        })),
      },
      user,
      req.headers.get("x-forwarded-for")
    );

    return jsonOk({ quotation }, 201);
  } catch (err) {
    return jsonError(err);
  }
}
