import { NextRequest, NextResponse } from "next/server";
import { requireSessionUser } from "@/server/auth";
import {
  PERMISSIONS,
  requirePermission,
  requireShopStaff,
} from "@/server/rbac";
import { jsonError } from "@/server/errors";
import { generateImportTemplateBuffer } from "@/server/services/import.service";

export async function GET(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.IMPORT_STOCK);

    const format =
      req.nextUrl.searchParams.get("format") === "csv" ? "csv" : "xlsx";
    const buf = await generateImportTemplateBuffer(format);

    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type":
          format === "csv"
            ? "text/csv; charset=utf-8"
            : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="khusi-stock-import-template.${format}"`,
      },
    });
  } catch (err) {
    return jsonError(err);
  }
}
