import { NextRequest } from "next/server";
import { z } from "zod";
import { WarrantyStatus } from "@prisma/client";
import { requireSessionUser, verifySameOrigin } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import {
  PERMISSIONS,
  requirePermission,
  requireShopStaff,
} from "@/server/rbac";
import { resolveWarrantyClaim } from "@/server/services/warranty.service";

const resolveClaimSchema = z.object({
  status: z.enum(["OPEN", "IN_SERVICE", "REPLACED", "REPAIRED", "REJECTED"]),
  resolutionNotes: z.string().max(300).optional().nullable(),
  supplierRmaRef: z.string().max(80).optional().nullable(),
  deductReplacementStock: z.boolean().optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await verifySameOrigin();
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.PROCESS_RETURN);
    const { id } = await context.params;

    const parsed = resolveClaimSchema.parse(await req.json());
    const claim = await resolveWarrantyClaim(
      id,
      {
        status: parsed.status as WarrantyStatus,
        resolutionNotes: parsed.resolutionNotes,
        supplierRmaRef: parsed.supplierRmaRef,
        deductReplacementStock: parsed.deductReplacementStock,
      },
      user,
      req.headers.get("x-forwarded-for")
    );

    return jsonOk({ claim });
  } catch (err) {
    return jsonError(err);
  }
}
