import { NextRequest } from "next/server";
import { z } from "zod";
import { MovementType } from "@prisma/client";
import { prisma } from "@/server/db";
import { requireSessionUser, verifySameOrigin } from "@/server/auth";
import {
  PERMISSIONS,
  requirePermission,
  requireShopStaff,
} from "@/server/rbac";
import { jsonError, jsonOk } from "@/server/errors";
import { applyStockMovementTx } from "@/server/services/inventory.service";
import { writeAuditLog } from "@/server/audit";

const schema = z.object({
  variantId: z.string().min(1),
  movementType: z.enum(["MANUAL_ADJUSTMENT", "DAMAGE_OUT"]),
  quantityDelta: z
    .number()
    .int()
    .refine((n) => n !== 0, "Delta cannot be zero"),
  reason: z.string().min(3).max(250),
});

export async function POST(req: NextRequest) {
  try {
    await verifySameOrigin();
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.ADJUST_STOCK);

    const parsed = schema.parse(await req.json());
    const delta =
      parsed.movementType === "DAMAGE_OUT"
        ? -Math.abs(parsed.quantityDelta)
        : parsed.quantityDelta;

    const result = await prisma.$transaction(async (tx) => {
      const res = await applyStockMovementTx(tx, {
        branchId: user.branchId,
        variantId: parsed.variantId,
        movementType: parsed.movementType as MovementType,
        quantityDelta: delta,
        referenceType: "MANUAL_ADJUSTMENT",
        referenceId: `adj-${Date.now()}`,
        reason: parsed.reason.trim(),
        performedByUserId: user.id,
      });

      await writeAuditLog(
        {
          branchId: user.branchId,
          actorUserId: user.id,
          action: "STOCK_ADJUSTED",
          entityType: "ITEM_VARIANT",
          entityId: parsed.variantId,
          metadata: {
            movementType: parsed.movementType,
            quantityDelta: delta,
            newStockQty: res.newStockQty,
            reason: parsed.reason.trim(),
          },
        },
        tx
      );

      return res;
    });

    return jsonOk(result, 201);
  } catch (err) {
    return jsonError(err);
  }
}
