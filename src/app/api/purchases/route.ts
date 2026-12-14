import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { requireSessionUser, verifySameOrigin } from "@/server/auth";
import {
  PERMISSIONS,
  requirePermission,
  requireShopStaff,
} from "@/server/rbac";
import { jsonError, jsonOk } from "@/server/errors";
import { rupeesToPaise } from "@/lib/money";
import { createPurchase } from "@/server/services/purchase.service";

const createPurchaseSchema = z.object({
  supplierId: z.string().min(1),
  supplierInvNo: z.string().min(1).max(80),
  purchaseDate: z.string().optional(),
  notes: z.string().max(300).optional(),
  items: z
    .array(
      z.object({
        variantId: z.string().min(1),
        quantity: z.number().int().positive(),
        unitCost: z.union([z.number(), z.string()]),
        gstPercent: z.number().int().min(0).max(28).default(18),
      })
    )
    .min(1),
});

export async function GET() {
  try {
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.CREATE_PURCHASE);

    const purchases = await prisma.purchase.findMany({
      where: { branchId: user.branchId },
      include: {
        supplier: { select: { id: true, name: true } },
        createdBy: { select: { id: true, name: true } },
        items: {
          include: {
            variant: { include: { item: true } },
          },
        },
      },
      orderBy: { purchaseDate: "desc" },
      take: 50,
    });

    return jsonOk({ data: purchases });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    await verifySameOrigin();
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.CREATE_PURCHASE);

    const parsed = createPurchaseSchema.parse(await req.json());
    const purchase = await createPurchase(
      {
        supplierId: parsed.supplierId,
        supplierInvNo: parsed.supplierInvNo,
        purchaseDate: parsed.purchaseDate
          ? new Date(parsed.purchaseDate)
          : undefined,
        notes: parsed.notes,
        items: parsed.items.map((i) => ({
          variantId: i.variantId,
          quantity: i.quantity,
          unitCostPaise: rupeesToPaise(i.unitCost),
          gstPercent: i.gstPercent,
        })),
      },
      user,
      req.headers.get("x-forwarded-for")
    );

    return jsonOk({ purchase }, 201);
  } catch (err) {
    return jsonError(err);
  }
}
