import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { requireSessionUser, verifySameOrigin } from "@/server/auth";
import {
  PERMISSIONS,
  requirePermission,
  requireShopStaff,
} from "@/server/rbac";
import { AppError, jsonError, jsonOk } from "@/server/errors";
import { rupeesToPaise } from "@/lib/money";

const patchSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  whatsappPhone: z.string().max(20).optional().nullable(),
  gstin: z.string().max(20).optional().nullable(),
  address: z.string().max(250).optional().nullable(),
  pricingTier: z.enum(["RETAIL", "WHOLESALE", "BULK"]).optional(),
  creditLimitRupees: z.union([z.number(), z.string()]).optional(),
  lateFeeExempt: z.boolean().optional(),
  notifyOptIn: z.boolean().optional(),
});

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireSessionUser();
    const { id } = await context.params;
    if (user.roleCode === "CUSTOMER" && user.customerId !== id) {
      throw new AppError(
        403,
        "FORBIDDEN",
        "Cannot view another customer's profile"
      );
    }

    const customer = await prisma.customer.findFirst({
      where: { id, branchId: user.branchId },
    });
    if (!customer) {
      throw new AppError(404, "CUSTOMER_NOT_FOUND", "Customer not found");
    }
    return jsonOk({ customer });
  } catch (err) {
    return jsonError(err);
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await verifySameOrigin();
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.MANAGE_CUSTOMERS);

    const { id } = await context.params;
    const body = patchSchema.parse(await req.json());

    const existing = await prisma.customer.findFirst({
      where: { id, branchId: user.branchId },
    });
    if (!existing) {
      throw new AppError(404, "CUSTOMER_NOT_FOUND", "Customer not found");
    }

    const updated = await prisma.customer.update({
      where: { id },
      data: {
        ...(body.name !== undefined ? { name: body.name.trim() } : {}),
        ...(body.whatsappPhone !== undefined
          ? { whatsappPhone: body.whatsappPhone }
          : {}),
        ...(body.gstin !== undefined ? { gstin: body.gstin } : {}),
        ...(body.address !== undefined ? { address: body.address } : {}),
        ...(body.pricingTier !== undefined
          ? { pricingTier: body.pricingTier }
          : {}),
        ...(body.creditLimitRupees !== undefined
          ? { creditLimitPaise: rupeesToPaise(body.creditLimitRupees) }
          : {}),
        ...(body.lateFeeExempt !== undefined
          ? { lateFeeExempt: body.lateFeeExempt }
          : {}),
        ...(body.notifyOptIn !== undefined
          ? { notifyOptIn: body.notifyOptIn }
          : {}),
      },
    });

    return jsonOk({ customer: updated });
  } catch (err) {
    return jsonError(err);
  }
}
