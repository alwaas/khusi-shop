import { NextRequest } from "next/server";
import { z } from "zod";
import {
  ReturnDisposition,
  ReturnSettlement,
  ReturnType,
} from "@prisma/client";
import { prisma } from "@/server/db";
import { requireSessionUser, verifySameOrigin } from "@/server/auth";
import {
  PERMISSIONS,
  requirePermission,
  requireShopStaff,
} from "@/server/rbac";
import { jsonError, jsonOk } from "@/server/errors";
import { processReturn } from "@/server/services/return.service";

const createReturnSchema = z.object({
  returnType: z.enum(["SALES_RETURN", "PURCHASE_RETURN"]),
  saleId: z.string().optional().nullable(),
  supplierId: z.string().optional().nullable(),
  settlement: z.enum(["CREDIT_NOTE", "REFUND"]).default("CREDIT_NOTE"),
  notes: z.string().max(250).optional(),
  items: z
    .array(
      z.object({
        variantId: z.string().min(1),
        saleItemId: z.string().optional().nullable(),
        purchaseItemId: z.string().optional().nullable(),
        quantity: z.number().int().positive(),
        disposition: z.enum(["RESTOCK", "DAMAGED"]).default("RESTOCK"),
      })
    )
    .min(1),
});

export async function GET() {
  try {
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.VIEW_ALL_SALES);

    const returns = await prisma.return.findMany({
      where: { branchId: user.branchId },
      include: {
        sale: { select: { id: true, invoiceNumber: true } },
        customer: { select: { id: true, name: true } },
        supplier: { select: { id: true, name: true } },
        createdBy: { select: { id: true, name: true } },
        items: {
          include: {
            variant: { include: { item: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    });

    return jsonOk({ data: returns });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    await verifySameOrigin();
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.PROCESS_RETURN);

    const parsed = createReturnSchema.parse(await req.json());
    const ret = await processReturn(
      {
        returnType: parsed.returnType as ReturnType,
        saleId: parsed.saleId ?? null,
        supplierId: parsed.supplierId ?? null,
        settlement: parsed.settlement as ReturnSettlement,
        notes: parsed.notes,
        items: parsed.items.map((i) => ({
          variantId: i.variantId,
          saleItemId: i.saleItemId ?? null,
          purchaseItemId: i.purchaseItemId ?? null,
          quantity: i.quantity,
          disposition: i.disposition as ReturnDisposition,
        })),
      },
      user,
      req.headers.get("x-forwarded-for")
    );

    return jsonOk({ returnRecord: ret }, 201);
  } catch (err) {
    return jsonError(err);
  }
}
