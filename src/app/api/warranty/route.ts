import { NextRequest } from "next/server";
import { z } from "zod";
import { WarrantyStatus } from "@prisma/client";
import { prisma } from "@/server/db";
import { requireSessionUser, verifySameOrigin } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import {
  PERMISSIONS,
  requirePermission,
  requireShopStaff,
} from "@/server/rbac";
import { createWarrantyClaim } from "@/server/services/warranty.service";

const createClaimSchema = z.object({
  customerId: z.string().min(1),
  variantId: z.string().min(1),
  saleId: z.string().optional().nullable(),
  serialOrImei: z.string().max(80).optional().nullable(),
  issueDescription: z.string().min(3).max(300),
});

export async function GET(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.VIEW_INVENTORY);

    const statusParam = req.nextUrl.searchParams.get("status");
    const status =
      statusParam &&
      Object.values(WarrantyStatus).includes(statusParam as WarrantyStatus)
        ? (statusParam as WarrantyStatus)
        : undefined;

    const claims = await prisma.warrantyClaim.findMany({
      where: {
        branchId: user.branchId,
        ...(status ? { status } : {}),
      },
      include: {
        customer: { select: { id: true, name: true, phone: true } },
        variant: {
          select: {
            id: true,
            sku: true,
            variantName: true,
            warrantyMonths: true,
            item: { select: { name: true } },
          },
        },
        sale: { select: { id: true, invoiceNumber: true, createdAt: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 60,
    });

    return jsonOk({ data: claims });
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

    const parsed = createClaimSchema.parse(await req.json());
    const claim = await createWarrantyClaim(
      parsed,
      user,
      req.headers.get("x-forwarded-for")
    );

    return jsonOk({ claim }, 201);
  } catch (err) {
    return jsonError(err);
  }
}
