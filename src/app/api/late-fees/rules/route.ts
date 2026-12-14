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
import { writeAuditLog } from "@/server/audit";

const updateRuleSchema = z.object({
  enabled: z.boolean(),
  feeType: z.enum(["PERCENT_PER_DAY", "PERCENT_PER_MONTH", "FLAT_FEE"]),
  rateBps: z.number().int().min(0).max(5000),
  flatFeeRupees: z.union([z.number(), z.string()]).default(0),
  gracePeriodDays: z.number().int().min(0).max(180),
  maxCapPercentBps: z.number().int().min(0).max(10000),
  maxCapRupees: z.union([z.number(), z.string()]).default(0),
  calculationMode: z.enum(["SIMPLE", "COMPOUND"]),
  startDate: z.string().optional().nullable(),
  stopDate: z.string().optional().nullable(),
});

export async function GET() {
  try {
    const user = await requireSessionUser();
    requireShopStaff(user);
    const rule = await prisma.lateFeeRule.findUnique({
      where: { branchId: user.branchId },
    });
    return jsonOk({ rule });
  } catch (err) {
    return jsonError(err);
  }
}

export async function PUT(req: NextRequest) {
  try {
    await verifySameOrigin();
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.MANAGE_LATE_FEES);

    const parsed = updateRuleSchema.parse(await req.json());
    const rule = await prisma.lateFeeRule.upsert({
      where: { branchId: user.branchId },
      update: {
        enabled: parsed.enabled,
        feeType: parsed.feeType,
        rateBps: parsed.rateBps,
        flatFeePaise: rupeesToPaise(parsed.flatFeeRupees),
        gracePeriodDays: parsed.gracePeriodDays,
        maxCapPercentBps: parsed.maxCapPercentBps,
        maxCapPaise: rupeesToPaise(parsed.maxCapRupees),
        calculationMode: parsed.calculationMode,
        startDate: parsed.startDate ? new Date(parsed.startDate) : null,
        stopDate: parsed.stopDate ? new Date(parsed.stopDate) : null,
      },
      create: {
        branchId: user.branchId,
        enabled: parsed.enabled,
        feeType: parsed.feeType,
        rateBps: parsed.rateBps,
        flatFeePaise: rupeesToPaise(parsed.flatFeeRupees),
        gracePeriodDays: parsed.gracePeriodDays,
        maxCapPercentBps: parsed.maxCapPercentBps,
        maxCapPaise: rupeesToPaise(parsed.maxCapRupees),
        calculationMode: parsed.calculationMode,
        startDate: parsed.startDate ? new Date(parsed.startDate) : null,
        stopDate: parsed.stopDate ? new Date(parsed.stopDate) : null,
      },
    });

    await writeAuditLog({
      branchId: user.branchId,
      actorUserId: user.id,
      action: "LATE_FEE_RULE_UPDATED",
      entityType: "LATE_FEE_RULE",
      entityId: rule.id,
      metadata: {
        enabled: rule.enabled,
        feeType: rule.feeType,
        rateBps: rule.rateBps,
      },
    });

    return jsonOk({ rule });
  } catch (err) {
    return jsonError(err);
  }
}
