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

export async function GET() {
  try {
    const user = await requireSessionUser();
    requireShopStaff(user);
    const [brands, models, categories, suppliers] = await Promise.all([
      prisma.brand.findMany({
        where: { isActive: true },
        orderBy: { name: "asc" },
      }),
      prisma.model.findMany({
        where: { isActive: true },
        orderBy: { name: "asc" },
      }),
      prisma.category.findMany({
        where: { isActive: true },
        orderBy: { name: "asc" },
      }),
      prisma.supplier.findMany({
        where: { branchId: user.branchId, isActive: true },
        orderBy: { name: "asc" },
      }),
    ]);

    return jsonOk({ brands, models, categories, suppliers });
  } catch (err) {
    return jsonError(err);
  }
}

const createSupplierSchema = z.object({
  type: z.literal("SUPPLIER"),
  name: z.string().min(2).max(120),
  phone: z.string().min(6).max(20),
  gstin: z.string().max(20).optional().nullable(),
  address: z.string().max(250).optional().nullable(),
  paymentTerms: z.string().max(80).optional().nullable(),
});

export async function POST(req: NextRequest) {
  try {
    await verifySameOrigin();
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.MANAGE_ITEMS);

    const parsed = createSupplierSchema.parse(await req.json());
    const supplier = await prisma.supplier.create({
      data: {
        branchId: user.branchId,
        name: parsed.name.trim(),
        phone: parsed.phone.trim(),
        gstin: parsed.gstin?.trim() || null,
        address: parsed.address?.trim() || null,
        paymentTerms: parsed.paymentTerms?.trim() || null,
      },
    });
    return jsonOk({ supplier }, 201);
  } catch (err) {
    return jsonError(err);
  }
}
