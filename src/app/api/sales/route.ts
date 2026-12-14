import { NextRequest } from "next/server";
import { z } from "zod";
import { PaymentMode, PricingTier, type Prisma } from "@prisma/client";
import { prisma } from "@/server/db";
import { requireSessionUser, verifySameOrigin } from "@/server/auth";
import {
  hasPermission,
  PERMISSIONS,
  requirePermission,
  requireShopStaff,
} from "@/server/rbac";
import { jsonError, jsonOk } from "@/server/errors";
import { rupeesToPaise } from "@/lib/money";
import { createSale } from "@/server/services/sale.service";

const createSaleSchema = z.object({
  customerId: z.string().min(1),
  idempotencyKey: z.string().min(4).max(120),
  pricingTierOverride: z.enum(["RETAIL", "WHOLESALE", "BULK"]).optional(),
  isInterState: z.boolean().optional(),
  invoiceDiscountRupees: z.union([z.number(), z.string()]).optional(),
  paidRupees: z.union([z.number(), z.string()]).optional(),
  paymentMode: z
    .enum(["CASH", "UPI", "BANK_TRANSFER", "CARD", "OTHER"])
    .optional(),
  utrReference: z.string().max(80).optional(),
  dueDate: z.string().optional().nullable(),
  notes: z.string().max(300).optional(),
  syncedFromOffline: z.boolean().optional(),
  overrideCreditLimit: z.boolean().optional(),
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

    const q = (req.nextUrl.searchParams.get("q") || "").trim();
    const status = req.nextUrl.searchParams.get("status") || undefined;
    const customerId = req.nextUrl.searchParams.get("customerId") || undefined;
    const page = Math.max(
      1,
      Number(req.nextUrl.searchParams.get("page") || "1")
    );
    const pageSize = Math.min(
      100,
      Math.max(1, Number(req.nextUrl.searchParams.get("pageSize") || "25"))
    );

    const where: Prisma.SaleWhereInput = {
      branchId: user.branchId,
      ...(status ? { status: status as never } : {}),
      ...(customerId ? { customerId } : {}),
      ...(q
        ? {
            OR: [
              { invoiceNumber: { contains: q, mode: "insensitive" } },
              { customer: { name: { contains: q, mode: "insensitive" } } },
              { customer: { phone: { contains: q, mode: "insensitive" } } },
            ],
          }
        : {}),
    };

    const [total, sales] = await Promise.all([
      prisma.sale.count({ where }),
      prisma.sale.findMany({
        where,
        select: {
          id: true,
          invoiceNumber: true,
          grandTotalPaise: true,
          paidPaise: true,
          duePaise: true,
          dueDate: true,
          status: true,
          createdAt: true,
          customer: {
            select: { id: true, name: true, phone: true, pricingTier: true },
          },
          createdBy: { select: { id: true, name: true } },
          items: {
            select: {
              id: true,
              variantId: true,
              itemNameSnapshot: true,
              skuSnapshot: true,
              quantity: true,
              unitPricePaise: true,
              unitCostPaise: true,
              lineTotalPaise: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    const canSeeCost = hasPermission(user, PERMISSIONS.VIEW_PROFIT);
    const sanitized = sales.map((s) => ({
      ...s,
      items: s.items.map((it) => ({
        ...it,
        unitCostPaise: canSeeCost ? it.unitCostPaise : undefined,
      })),
    }));

    return jsonOk({
      data: sanitized,
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    });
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

    const body = createSaleSchema.parse(await req.json());

    const res = await createSale(
      {
        customerId: body.customerId,
        idempotencyKey: body.idempotencyKey,
        pricingTierOverride: body.pricingTierOverride as
          PricingTier | undefined,
        isInterState: body.isInterState,
        invoiceDiscountPaise:
          body.invoiceDiscountRupees !== undefined
            ? rupeesToPaise(body.invoiceDiscountRupees)
            : 0n,
        paidPaise:
          body.paidRupees !== undefined
            ? rupeesToPaise(body.paidRupees)
            : undefined,
        paymentMode: body.paymentMode as PaymentMode | undefined,
        utrReference: body.utrReference,
        dueDate: body.dueDate ? new Date(body.dueDate) : null,
        notes: body.notes,
        syncedFromOffline: body.syncedFromOffline,
        overrideCreditLimit: body.overrideCreditLimit,
        items: body.items.map((i) => ({
          variantId: i.variantId,
          quantity: i.quantity,
          unitPricePaiseOverride:
            i.unitPriceRupeesOverride !== undefined &&
            i.unitPriceRupeesOverride !== null
              ? rupeesToPaise(i.unitPriceRupeesOverride)
              : null,
          discountPaise:
            i.discountRupees !== undefined
              ? rupeesToPaise(i.discountRupees)
              : 0n,
        })),
      },
      user,
      req.headers.get("x-forwarded-for")
    );

    const canSeeCost = hasPermission(user, PERMISSIONS.VIEW_PROFIT);
    const sanitizedSale = {
      ...res.sale,
      items: res.sale.items.map((it) => ({
        ...it,
        unitCostPaise: canSeeCost ? it.unitCostPaise : undefined,
      })),
    };

    return jsonOk(
      {
        sale: sanitizedSale,
        replayed: res.replayed,
        creditWarning: res.creditWarning,
      },
      res.replayed ? 200 : 201
    );
  } catch (err) {
    return jsonError(err);
  }
}
