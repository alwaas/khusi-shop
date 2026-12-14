import { NextRequest } from "next/server";
import { z } from "zod";
import { requireSessionUser, verifySameOrigin } from "@/server/auth";
import {
  PERMISSIONS,
  requirePermission,
  requireShopStaff,
} from "@/server/rbac";
import { jsonError, jsonOk } from "@/server/errors";
import {
  confirmImport,
  type ImportColumnKey,
} from "@/server/services/import.service";

const confirmSchema = z.object({
  fileName: z.string().min(1),
  rows: z.array(z.record(z.string(), z.string())).min(1).max(2000),
  mapping: z.record(z.string(), z.string()).optional(),
});

export async function POST(req: NextRequest) {
  try {
    await verifySameOrigin();
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.IMPORT_STOCK);

    const body = confirmSchema.parse(await req.json());
    const job = await confirmImport(
      body.fileName,
      body.rows,
      (body.mapping ?? {}) as Partial<Record<ImportColumnKey, string>>,
      user,
      req.headers.get("x-forwarded-for")
    );

    return jsonOk({ job }, 201);
  } catch (err) {
    return jsonError(err);
  }
}
