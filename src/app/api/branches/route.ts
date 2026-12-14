import { NextRequest } from "next/server";
import { z } from "zod";
import { requireSessionUser, verifySameOrigin } from "@/server/auth";
import { AppError, jsonError, jsonOk } from "@/server/errors";
import { requireShopStaff } from "@/server/rbac";
import { createBranch, listBranches } from "@/server/services/branch.service";

const createBranchSchema = z.object({
  code: z.string().min(2).max(12),
  name: z.string().min(2).max(120),
  address: z.string().min(4).max(250),
  phone: z.string().min(6).max(20),
  gstin: z.string().max(20).optional().nullable(),
  stateCode: z.string().min(2).max(4).default("09"),
});

export async function GET() {
  try {
    const user = await requireSessionUser();
    requireShopStaff(user);
    const branches = await listBranches();
    return jsonOk({ branches, activeBranchId: user.branchId });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    await verifySameOrigin();
    const user = await requireSessionUser();
    if (user.roleCode !== "OWNER") {
      throw new AppError(
        403,
        "FORBIDDEN",
        "Only OWNER can create new shop branches"
      );
    }

    const parsed = createBranchSchema.parse(await req.json());
    const branch = await createBranch(
      parsed,
      user,
      req.headers.get("x-forwarded-for")
    );
    return jsonOk({ branch }, 201);
  } catch (err) {
    return jsonError(err);
  }
}
