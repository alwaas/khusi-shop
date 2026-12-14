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
import { writeAuditLog } from "@/server/audit";

const settingsSchema = z.object({
  shopName: z.string().min(2).max(120),
  shopTagline: z.string().max(150).optional().nullable(),
  shopPhone: z.string().min(6).max(20),
  shopAddress: z.string().min(4).max(250),
  shopGstin: z.string().max(20).optional().nullable(),
  stateCode: z.string().min(2).max(4),
  invoicePrefix: z.string().min(1).max(10),
  invoiceFooter: z.string().max(300).optional().nullable(),
  upiVpa: z.string().min(3).max(80),
  upiPayeeName: z.string().min(2).max(80),
  bankDetails: z.string().max(250).optional().nullable(),
  paymentNotes: z.string().max(250).optional().nullable(),
  allowNegativeStock: z.boolean(),
  creditLimitMode: z.enum(["WARN", "BLOCK"]),
  defaultDueDays: z.number().int().min(0).max(180),
});

export async function GET() {
  try {
    const user = await requireSessionUser();
    requireShopStaff(user);
    const settings = await prisma.setting.findUnique({
      where: { branchId: user.branchId },
    });
    return jsonOk({ settings });
  } catch (err) {
    return jsonError(err);
  }
}

export async function PUT(req: NextRequest) {
  try {
    await verifySameOrigin();
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.MANAGE_SETTINGS);

    const parsed = settingsSchema.parse(await req.json());
    const settings = await prisma.setting.upsert({
      where: { branchId: user.branchId },
      update: parsed,
      create: { branchId: user.branchId, ...parsed },
    });

    await writeAuditLog({
      branchId: user.branchId,
      actorUserId: user.id,
      action: "SETTINGS_UPDATED",
      entityType: "SETTING",
      entityId: settings.id,
      metadata: {
        allowNegativeStock: settings.allowNegativeStock,
        upiVpa: settings.upiVpa,
      },
    });

    return jsonOk({ settings });
  } catch (err) {
    return jsonError(err);
  }
}
