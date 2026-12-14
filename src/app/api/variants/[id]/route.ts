import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { requireSessionUser, verifySameOrigin } from "@/server/auth";
import {
  PERMISSIONS,
  requirePermission,
  requireShopStaff,
  sanitizeVariantForUser,
} from "@/server/rbac";
import { AppError, jsonError, jsonOk } from "@/server/errors";
import { rupeesToPaise } from "@/lib/money";
import { writeAuditLog } from "@/server/audit";

const patchSchema = z.object({
  variantName: z.string().min(1).max(80).optional(),
  colour: z.string().min(1).max(50).optional(),
  qualityGrade: z.string().min(1).max(50).optional(),
  barcode: z.string().max(64).optional().nullable(),
  purchasePrice: z.union([z.number(), z.string()]).optional(),
  retailPrice: z.union([z.number(), z.string()]).optional(),
  wholesalePrice: z.union([z.number(), z.string()]).optional(),
  bulkPrice: z.union([z.number(), z.string()]).optional(),
  bulkMinQty: z.number().int().min(1).optional(),
  supplierId: z.string().optional().nullable(),
  rackLocation: z.string().max(40).optional().nullable(),
  reorderLevel: z.number().int().min(0).optional(),
  isActive: z.boolean().optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await verifySameOrigin();
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.MANAGE_ITEMS);

    const { id } = await context.params;
    const existing = await prisma.itemVariant.findFirst({
      where: { id, branchId: user.branchId },
    });
    if (!existing) {
      throw new AppError(404, "VARIANT_NOT_FOUND", "Variant not found");
    }

    const body = patchSchema.parse(await req.json());

    const updated = await prisma.itemVariant.update({
      where: { id },
      data: {
        ...(body.variantName !== undefined
          ? { variantName: body.variantName.trim() }
          : {}),
        ...(body.colour !== undefined ? { colour: body.colour.trim() } : {}),
        ...(body.qualityGrade !== undefined
          ? { qualityGrade: body.qualityGrade.trim() }
          : {}),
        ...(body.barcode !== undefined
          ? { barcode: body.barcode ? body.barcode.trim().toUpperCase() : null }
          : {}),
        ...(body.purchasePrice !== undefined
          ? { purchasePricePaise: rupeesToPaise(body.purchasePrice) }
          : {}),
        ...(body.retailPrice !== undefined
          ? { retailPricePaise: rupeesToPaise(body.retailPrice) }
          : {}),
        ...(body.wholesalePrice !== undefined
          ? { wholesalePricePaise: rupeesToPaise(body.wholesalePrice) }
          : {}),
        ...(body.bulkPrice !== undefined
          ? { bulkPricePaise: rupeesToPaise(body.bulkPrice) }
          : {}),
        ...(body.bulkMinQty !== undefined
          ? { bulkMinQty: body.bulkMinQty }
          : {}),
        ...(body.supplierId !== undefined
          ? { supplierId: body.supplierId }
          : {}),
        ...(body.rackLocation !== undefined
          ? { rackLocation: body.rackLocation }
          : {}),
        ...(body.reorderLevel !== undefined
          ? { reorderLevel: body.reorderLevel }
          : {}),
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
      },
      include: {
        item: { include: { brand: true, model: true, category: true } },
        supplier: true,
      },
    });

    await writeAuditLog({
      branchId: user.branchId,
      actorUserId: user.id,
      action: "VARIANT_UPDATED",
      entityType: "ITEM_VARIANT",
      entityId: id,
      metadata: { sku: updated.sku },
    });

    return jsonOk({ variant: sanitizeVariantForUser(updated, user) });
  } catch (err) {
    return jsonError(err);
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await verifySameOrigin();
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.MANAGE_ITEMS);

    const { id } = await context.params;
    const existing = await prisma.itemVariant.findFirst({
      where: { id, branchId: user.branchId },
    });
    if (!existing) {
      throw new AppError(404, "VARIANT_NOT_FOUND", "Variant not found");
    }

    const updated = await prisma.itemVariant.update({
      where: { id },
      data: { isActive: false },
    });

    await writeAuditLog({
      branchId: user.branchId,
      actorUserId: user.id,
      action: "VARIANT_DEACTIVATED",
      entityType: "ITEM_VARIANT",
      entityId: id,
      metadata: { sku: updated.sku },
    });

    return jsonOk({ success: true });
  } catch (err) {
    return jsonError(err);
  }
}
