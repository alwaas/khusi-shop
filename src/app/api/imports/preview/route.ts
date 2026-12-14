import { NextRequest } from "next/server";
import { requireSessionUser, verifySameOrigin } from "@/server/auth";
import {
  PERMISSIONS,
  requirePermission,
  requireShopStaff,
} from "@/server/rbac";
import { AppError, jsonError, jsonOk } from "@/server/errors";
import {
  IMPORT_TEMPLATE_COLUMNS,
  parseUploadToRecords,
  previewImportRows,
  type ImportColumnKey,
} from "@/server/services/import.service";

export async function POST(req: NextRequest) {
  try {
    await verifySameOrigin();
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.IMPORT_STOCK);

    const contentType = req.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      const body = (await req.json()) as {
        fileName: string;
        rows: Record<string, string>[];
        mapping?: Partial<Record<ImportColumnKey, string>>;
      };
      const preview = await previewImportRows(
        user.branchId,
        body.rows || [],
        body.mapping || {}
      );
      return jsonOk({
        fileName: body.fileName || "import.csv",
        expectedColumns: IMPORT_TEMPLATE_COLUMNS,
        headers: body.rows?.[0] ? Object.keys(body.rows[0]) : [],
        rawRows: body.rows || [],
        preview,
      });
    }

    const formData = await req.formData();
    const file = formData.get("file");
    if (!file || !(file instanceof File)) {
      throw new AppError(
        400,
        "FILE_REQUIRED",
        "Please attach an Excel (.xlsx) or CSV file"
      );
    }

    const mappingRaw = formData.get("mapping");
    const mapping =
      typeof mappingRaw === "string" && mappingRaw.trim()
        ? (JSON.parse(mappingRaw) as Partial<Record<ImportColumnKey, string>>)
        : {};

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const { headers, rows } = await parseUploadToRecords(buffer, file.name);
    const preview = await previewImportRows(user.branchId, rows, mapping);

    return jsonOk({
      fileName: file.name,
      expectedColumns: IMPORT_TEMPLATE_COLUMNS,
      headers,
      rawRows: rows,
      preview,
    });
  } catch (err) {
    return jsonError(err);
  }
}
