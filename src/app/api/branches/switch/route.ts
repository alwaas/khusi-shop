import { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/server/db";
import {
  clearAllSessionCaches,
  requireSessionUser,
  verifySameOrigin,
} from "@/server/auth";
import { AppError, jsonError, jsonOk } from "@/server/errors";
import { writeAuditLog } from "@/server/audit";

const switchSchema = z.object({
  branchId: z.string().min(1),
});

export async function POST(req: NextRequest) {
  try {
    await verifySameOrigin();
    const user = await requireSessionUser();
    if (user.roleCode !== "OWNER") {
      throw new AppError(
        403,
        "FORBIDDEN",
        "Only OWNER can switch active shop branches"
      );
    }

    const { branchId } = switchSchema.parse(await req.json());
    const branch = await prisma.branch.findFirst({
      where: { id: branchId, isActive: true },
    });
    if (!branch) {
      throw new AppError(404, "BRANCH_NOT_FOUND", "Target branch not found");
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { branchId: branch.id },
    });
    clearAllSessionCaches();

    await writeAuditLog({
      branchId: branch.id,
      actorUserId: user.id,
      action: "BRANCH_SWITCHED",
      entityType: "BRANCH",
      entityId: branch.id,
      metadata: { code: branch.code, name: branch.name },
    });

    return jsonOk({ activeBranchId: branch.id, branch });
  } catch (err) {
    return jsonError(err);
  }
}
