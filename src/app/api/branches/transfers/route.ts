import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import { requireSessionUser, verifySameOrigin } from "@/server/auth";
import { AppError, jsonError, jsonOk } from "@/server/errors";
import {
  PERMISSIONS,
  requirePermission,
  requireShopStaff,
} from "@/server/rbac";
import { transferStockBetweenBranches } from "@/server/services/branch.service";

const transferSchema = z.object({
  fromBranchId: z.string().min(1),
  toBranchId: z.string().min(1),
  notes: z.string().max(250).optional(),
  items: z
    .array(
      z.object({
        variantId: z.string().min(1),
        quantity: z.number().int().positive(),
      })
    )
    .min(1),
});

export async function GET() {
  try {
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.VIEW_INVENTORY);

    const transfers = await prisma.branchTransfer.findMany({
      where: {
        OR: [{ fromBranchId: user.branchId }, { toBranchId: user.branchId }],
      },
      include: {
        fromBranch: { select: { id: true, code: true, name: true } },
        toBranch: { select: { id: true, code: true, name: true } },
        createdBy: { select: { id: true, name: true } },
        items: true,
      },
      orderBy: { createdAt: "desc" },
      take: 40,
    });

    return jsonOk({ data: transfers });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    await verifySameOrigin();
    const user = await requireSessionUser();
    if (
      user.roleCode !== "OWNER" &&
      !user.permissions.includes(PERMISSIONS.ADJUST_STOCK)
    ) {
      throw new AppError(
        403,
        "FORBIDDEN",
        "Not authorized to transfer stock across branches"
      );
    }

    const parsed = transferSchema.parse(await req.json());
    const transfer = await transferStockBetweenBranches(
      parsed,
      user,
      req.headers.get("x-forwarded-for")
    );
    return jsonOk({ transfer }, 201);
  } catch (err) {
    return jsonError(err);
  }
}
