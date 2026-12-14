import ExcelJS from "exceljs";
import { parse } from "csv-parse/sync";
import { stringify } from "csv-stringify/sync";
import { ImportStatus, MovementType, type Prisma } from "@prisma/client";
import { prisma } from "../db";
import { AppError } from "../errors";
import { type AuthUser } from "../rbac";
import { rupeesToPaise } from "@/lib/money";
import { applyStockMovementTx } from "./inventory.service";
import { writeAuditLog } from "../audit";

export const IMPORT_TEMPLATE_COLUMNS = [
  "sku",
  "barcode",
  "productName",
  "brand",
  "model",
  "category",
  "componentType",
  "variantName",
  "colour",
  "qualityGrade",
  "hsnCode",
  "gstPercent",
  "purchasePrice",
  "retailPrice",
  "wholesalePrice",
  "bulkPrice",
  "bulkMinQty",
  "supplierName",
  "rackLocation",
  "reorderLevel",
  "quantity",
] as const;

export type ImportColumnKey = (typeof IMPORT_TEMPLATE_COLUMNS)[number];

export interface ParsedImportRow {
  rowNumber: number;
  raw: Record<string, string>;
  sku: string;
  barcode: string | null;
  productName: string;
  brand: string;
  model: string;
  category: string;
  componentType: string;
  variantName: string;
  colour: string;
  qualityGrade: string;
  hsnCode: string;
  gstPercent: number;
  purchasePricePaise: bigint;
  retailPricePaise: bigint;
  wholesalePricePaise: bigint;
  bulkPricePaise: bigint;
  bulkMinQty: number;
  supplierName: string;
  rackLocation: string;
  reorderLevel: number;
  quantity: number;
  errors: string[];
  action: "CREATE_NEW" | "RESTOCK_EXISTING" | "INVALID";
}

export async function generateImportTemplateBuffer(
  format: "xlsx" | "csv"
): Promise<Buffer> {
  const sampleRow = [
    "KH-NEW-2001",
    "89010002001",
    "9H Curved Tempered Glass",
    "Generic",
    "iPhone 15",
    "Tempered Glass",
    "Screen Guard",
    "Clear Edge",
    "Transparent",
    "OG",
    "70071900",
    "18",
    "35.00",
    "199.00",
    "75.00",
    "60.00",
    "10",
    "Gaffar Market Wholesale Hub",
    "R1-S4",
    "15",
    "25",
  ];

  if (format === "csv") {
    const csv = stringify([[...IMPORT_TEMPLATE_COLUMNS], sampleRow]);
    return Buffer.from(csv, "utf-8");
  }

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Stock Import");
  ws.addRow([...IMPORT_TEMPLATE_COLUMNS]);
  ws.addRow(sampleRow);
  ws.getRow(1).font = { bold: true };
  ws.columns.forEach((col) => {
    col.width = 18;
  });
  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export async function parseUploadToRecords(
  buffer: Buffer,
  fileName: string
): Promise<{ headers: string[]; rows: Record<string, string>[] }> {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".csv")) {
    const records = parse(buffer.toString("utf-8"), {
      columns: true,
      skip_empty_lines: true,
      trim: true,
    }) as Record<string, string>[];
    const headers = records[0] ? Object.keys(records[0]) : [];
    return { headers, rows: records };
  }

  if (lower.endsWith(".xlsx") || lower.endsWith(".xls")) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
    const ws = wb.worksheets[0];
    if (!ws) {
      throw new AppError(
        400,
        "EMPTY_WORKBOOK",
        "Excel workbook has no worksheets"
      );
    }
    const headers: string[] = [];
    const headerRow = ws.getRow(1);
    headerRow.eachCell((cell, colNumber) => {
      headers[colNumber - 1] = String(cell.value ?? "").trim();
    });

    const rows: Record<string, string>[] = [];
    ws.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;
      const obj: Record<string, string> = {};
      let hasData = false;
      headers.forEach((h, idx) => {
        if (!h) return;
        const val = row.getCell(idx + 1).value;
        const text =
          val && typeof val === "object" && "text" in val
            ? String((val as { text: unknown }).text ?? "")
            : String(val ?? "");
        const trimmed = text.trim();
        if (trimmed) hasData = true;
        obj[h] = trimmed;
      });
      if (hasData) rows.push(obj);
    });

    return { headers, rows };
  }

  throw new AppError(
    400,
    "UNSUPPORTED_FILE_TYPE",
    "Please upload an .xlsx or .csv file"
  );
}

function getMappedValue(
  raw: Record<string, string>,
  mapping: Partial<Record<ImportColumnKey, string>>,
  key: ImportColumnKey
): string {
  const sourceCol = mapping[key] || key;
  return (raw[sourceCol] ?? raw[key] ?? "").trim();
}

export async function previewImportRows(
  branchId: string,
  rawRows: Record<string, string>[],
  mapping: Partial<Record<ImportColumnKey, string>> = {}
) {
  const existingVariants = await prisma.itemVariant.findMany({
    where: { branchId },
    select: { id: true, sku: true, barcode: true },
  });
  const skuSet = new Map(
    existingVariants.map((v) => [v.sku.toUpperCase(), v.id])
  );
  const barcodeSet = new Map(
    existingVariants
      .filter((v) => v.barcode)
      .map((v) => [v.barcode!.toUpperCase(), v.id])
  );

  const seenFileSkus = new Set<string>();
  const seenFileBarcodes = new Set<string>();

  const parsed: ParsedImportRow[] = rawRows.map((raw, index) => {
    const rowNumber = index + 2; // 1-based + header
    const errors: string[] = [];

    const sku = getMappedValue(raw, mapping, "sku").toUpperCase();
    const barcodeRaw = getMappedValue(raw, mapping, "barcode");
    const barcode = barcodeRaw ? barcodeRaw.toUpperCase() : null;
    const productName = getMappedValue(raw, mapping, "productName");
    const brand = getMappedValue(raw, mapping, "brand") || "Generic";
    const model = getMappedValue(raw, mapping, "model") || "Universal";
    const category =
      getMappedValue(raw, mapping, "category") || "Tempered Glass";
    const componentType =
      getMappedValue(raw, mapping, "componentType") || category;
    const variantName =
      getMappedValue(raw, mapping, "variantName") || "Standard";
    const colour = getMappedValue(raw, mapping, "colour") || "Standard";
    const qualityGrade =
      getMappedValue(raw, mapping, "qualityGrade") || "Standard";
    const hsnCode = getMappedValue(raw, mapping, "hsnCode") || "85177990";
    const supplierName =
      getMappedValue(raw, mapping, "supplierName") ||
      "Gaffar Market Wholesale Hub";
    const rackLocation =
      getMappedValue(raw, mapping, "rackLocation") || "R1-S1";

    if (!sku) errors.push("Missing SKU");
    if (sku && seenFileSkus.has(sku)) {
      errors.push(`Duplicate SKU in file: ${sku}`);
    }
    if (sku) seenFileSkus.add(sku);

    if (barcode) {
      if (seenFileBarcodes.has(barcode)) {
        errors.push(`Duplicate barcode in file: ${barcode}`);
      }
      seenFileBarcodes.add(barcode);
      const existingByBc = barcodeSet.get(barcode);
      const existingBySku = skuSet.get(sku);
      if (existingByBc && existingByBc !== existingBySku) {
        errors.push(`Barcode ${barcode} already belongs to another variant`);
      }
    }

    const existingId = sku ? skuSet.get(sku) : undefined;
    if (!existingId && !productName) {
      errors.push("Product name is required for new SKU");
    }

    const qtyStr = getMappedValue(raw, mapping, "quantity") || "0";
    const quantity = Number(qtyStr);
    if (!Number.isInteger(quantity) || quantity < 0) {
      errors.push(`Invalid quantity: ${qtyStr}`);
    }

    const gstStr = getMappedValue(raw, mapping, "gstPercent") || "18";
    const gstPercent = Number(gstStr);
    if (!Number.isFinite(gstPercent) || gstPercent < 0 || gstPercent > 28) {
      errors.push(`Invalid GST %: ${gstStr}`);
    }

    const reorderStr = getMappedValue(raw, mapping, "reorderLevel") || "5";
    const reorderLevel = Number(reorderStr);
    if (!Number.isInteger(reorderLevel) || reorderLevel < 0) {
      errors.push(`Invalid reorderLevel: ${reorderStr}`);
    }

    const bulkMinStr = getMappedValue(raw, mapping, "bulkMinQty") || "10";
    const bulkMinQty = Number(bulkMinStr);
    if (!Number.isInteger(bulkMinQty) || bulkMinQty < 1) {
      errors.push(`Invalid bulkMinQty: ${bulkMinStr}`);
    }

    let purchasePricePaise = 0n;
    let retailPricePaise = 0n;
    let wholesalePricePaise = 0n;
    let bulkPricePaise = 0n;

    try {
      const pCost = getMappedValue(raw, mapping, "purchasePrice") || "0";
      const pRet = getMappedValue(raw, mapping, "retailPrice") || "0";
      const pWh = getMappedValue(raw, mapping, "wholesalePrice") || pRet;
      const pBulk = getMappedValue(raw, mapping, "bulkPrice") || pWh;

      purchasePricePaise = rupeesToPaise(pCost);
      retailPricePaise = rupeesToPaise(pRet);
      wholesalePricePaise = rupeesToPaise(pWh);
      bulkPricePaise = rupeesToPaise(pBulk);

      if (
        purchasePricePaise < 0n ||
        retailPricePaise < 0n ||
        wholesalePricePaise < 0n ||
        bulkPricePaise < 0n
      ) {
        errors.push("Prices cannot be negative");
      }
      if (!existingId && retailPricePaise <= 0n) {
        errors.push("Retail price must be > 0 for new items");
      }
    } catch {
      errors.push("Invalid numeric price format");
    }

    const action: ParsedImportRow["action"] =
      errors.length > 0
        ? "INVALID"
        : existingId
          ? "RESTOCK_EXISTING"
          : "CREATE_NEW";

    return {
      rowNumber,
      raw,
      sku,
      barcode,
      productName,
      brand,
      model,
      category,
      componentType,
      variantName,
      colour,
      qualityGrade,
      hsnCode,
      gstPercent: Number.isFinite(gstPercent) ? Math.round(gstPercent) : 18,
      purchasePricePaise,
      retailPricePaise,
      wholesalePricePaise,
      bulkPricePaise,
      bulkMinQty:
        Number.isInteger(bulkMinQty) && bulkMinQty > 0 ? bulkMinQty : 10,
      supplierName,
      rackLocation,
      reorderLevel:
        Number.isInteger(reorderLevel) && reorderLevel >= 0 ? reorderLevel : 5,
      quantity: Number.isInteger(quantity) && quantity >= 0 ? quantity : 0,
      errors,
      action,
    };
  });

  return {
    totalRows: parsed.length,
    validRows: parsed.filter((r) => r.errors.length === 0).length,
    invalidRows: parsed.filter((r) => r.errors.length > 0).length,
    newSkuCount: parsed.filter((r) => r.action === "CREATE_NEW").length,
    restockCount: parsed.filter((r) => r.action === "RESTOCK_EXISTING").length,
    rows: parsed,
  };
}

export async function confirmImport(
  fileName: string,
  rawRows: Record<string, string>[],
  mapping: Partial<Record<ImportColumnKey, string>>,
  actor: AuthUser,
  ipAddress?: string | null
) {
  const branchId = actor.branchId;
  const preview = await previewImportRows(branchId, rawRows, mapping);
  const validRows = preview.rows.filter((r) => r.errors.length === 0);
  const errorRows = preview.rows.filter((r) => r.errors.length > 0);

  const importJob = await prisma.$transaction(async (tx) => {
    const job = await tx.importJob.create({
      data: {
        branchId,
        fileName,
        totalRows: preview.totalRows,
        successRows: validRows.length,
        errorRows: errorRows.length,
        status:
          validRows.length > 0 ? ImportStatus.COMPLETED : ImportStatus.FAILED,
        errorReportJson: errorRows.map((e) => ({
          rowNumber: e.rowNumber,
          sku: e.sku,
          errors: e.errors,
        })) as Prisma.InputJsonValue,
        createdByUserId: actor.id,
      },
    });

    for (const row of validRows) {
      const existing = await tx.itemVariant.findUnique({
        where: { branchId_sku: { branchId, sku: row.sku } },
      });

      if (existing) {
        if (row.purchasePricePaise > 0n) {
          await tx.itemVariant.update({
            where: { id: existing.id },
            data: { purchasePricePaise: row.purchasePricePaise },
          });
        }
        if (row.quantity > 0) {
          await applyStockMovementTx(tx, {
            branchId,
            variantId: existing.id,
            movementType: MovementType.PURCHASE_IN,
            quantityDelta: row.quantity,
            unitCostPaise:
              row.purchasePricePaise > 0n
                ? row.purchasePricePaise
                : existing.purchasePricePaise,
            referenceType: "IMPORT_JOB",
            referenceId: job.id,
            reason: `Bulk import ${fileName} (row ${row.rowNumber})`,
            performedByUserId: actor.id,
          });
        }
      } else {
        const brand = await tx.brand.upsert({
          where: { name: row.brand },
          update: {},
          create: { name: row.brand },
        });
        const category = await tx.category.upsert({
          where: { name: row.category },
          update: {},
          create: { name: row.category },
        });
        const model = await tx.model.upsert({
          where: { brandId_name: { brandId: brand.id, name: row.model } },
          update: {},
          create: { brandId: brand.id, name: row.model },
        });
        const supplier = await tx.supplier.upsert({
          where: { branchId_name: { branchId, name: row.supplierName } },
          update: {},
          create: {
            branchId,
            name: row.supplierName,
            phone: "9800000000",
          },
        });

        const item = await tx.item.create({
          data: {
            branchId,
            name: row.productName,
            brandId: brand.id,
            modelId: model.id,
            categoryId: category.id,
            componentType: row.componentType,
            hsnCode: row.hsnCode,
            gstPercent: row.gstPercent,
          },
        });

        const variant = await tx.itemVariant.create({
          data: {
            branchId,
            itemId: item.id,
            supplierId: supplier.id,
            variantName: row.variantName,
            colour: row.colour,
            qualityGrade: row.qualityGrade,
            sku: row.sku,
            barcode: row.barcode,
            purchasePricePaise: row.purchasePricePaise,
            retailPricePaise: row.retailPricePaise,
            wholesalePricePaise: row.wholesalePricePaise,
            bulkPricePaise: row.bulkPricePaise,
            bulkMinQty: row.bulkMinQty,
            rackLocation: row.rackLocation,
            reorderLevel: row.reorderLevel,
            stockQty: 0,
          },
        });

        if (row.quantity > 0) {
          await applyStockMovementTx(tx, {
            branchId,
            variantId: variant.id,
            movementType: MovementType.PURCHASE_IN,
            quantityDelta: row.quantity,
            unitCostPaise: row.purchasePricePaise,
            referenceType: "IMPORT_JOB",
            referenceId: job.id,
            reason: `Bulk import ${fileName} (row ${row.rowNumber})`,
            performedByUserId: actor.id,
          });
        }
      }
    }

    await writeAuditLog(
      {
        branchId,
        actorUserId: actor.id,
        action: "IMPORT_CONFIRMED",
        entityType: "IMPORT_JOB",
        entityId: job.id,
        metadata: {
          fileName,
          totalRows: preview.totalRows,
          successRows: validRows.length,
          errorRows: errorRows.length,
        },
        ipAddress,
      },
      tx
    );

    return job;
  });

  return importJob;
}
