import { NextRequest } from "next/server";
import { z } from "zod";
import { MovementType, Prisma } from "@prisma/client";
import { prisma } from "@/server/db";
import { requireSessionUser, verifySameOrigin } from "@/server/auth";
import {
  PERMISSIONS,
  requirePermission,
  requireShopStaff,
  sanitizeVariantForUser,
} from "@/server/rbac";
import { AppError, jsonError, jsonOk } from "@/server/errors";
import { rupeesToPaise } from "@/lib/money";
import { getStockHealthStatus } from "@/lib/stock-status";
import { applyStockMovementTx } from "@/server/services/inventory.service";
import { writeAuditLog } from "@/server/audit";

const createVariantSchema = z.object({
  itemId: z.string().optional(),
  name: z.string().min(2).max(120),
  brandName: z.string().min(1).max(80).default("Generic"),
  modelName: z.string().min(1).max(80).default("Universal"),
  categoryName: z.string().min(1).max(80).default("Tempered Glass"),
  componentType: z.string().min(1).max(80).default("Accessory"),
  hsnCode: z.string().min(2).max(16).default("85177990"),
  gstPercent: z.number().int().min(0).max(28).default(18),
  taxInclusive: z.boolean().default(false),
  unit: z.string().min(1).max(16).default("PCS"),
  variantName: z.string().min(1).max(80).default("Standard"),
  colour: z.string().min(1).max(50).default("Standard"),
  qualityGrade: z.string().min(1).max(50).default("Standard"),
  sku: z.string().min(2).max(50),
  barcode: z.string().max(64).optional().nullable(),
  purchasePrice: z.union([z.number(), z.string()]),
  retailPrice: z.union([z.number(), z.string()]),
  wholesalePrice: z.union([z.number(), z.string()]),
  bulkPrice: z.union([z.number(), z.string()]),
  bulkMinQty: z.number().int().min(1).default(10),
  supplierId: z.string().optional().nullable(),
  rackLocation: z.string().max(40).optional().nullable(),
  reorderLevel: z.number().int().min(0).default(5),
  openingStockQty: z.number().int().min(0).default(0),
});

export async function GET(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.VIEW_INVENTORY);

    const { searchParams } = req.nextUrl;
    const q = (searchParams.get("q") || "").trim();
    const categoryId = searchParams.get("categoryId") || undefined;
    const brandId = searchParams.get("brandId") || undefined;
    const supplierId = searchParams.get("supplierId") || undefined;
    const healthFilter = searchParams.get("health") || undefined;
    const includeInactive = searchParams.get("includeInactive") === "true";
    const page = Math.max(1, Number(searchParams.get("page") || "1"));
    const pageSize = Math.min(
      200,
      Math.max(1, Number(searchParams.get("pageSize") || "30"))
    );

    const where: Prisma.ItemVariantWhereInput = {
      branchId: user.branchId,
      ...(includeInactive ? {} : { isActive: true }),
      ...(supplierId ? { supplierId } : {}),
      ...(categoryId || brandId
        ? {
            item: {
              ...(categoryId ? { categoryId } : {}),
              ...(brandId ? { brandId } : {}),
            },
          }
        : {}),
      ...(q
        ? {
            OR: [
              { sku: { contains: q, mode: "insensitive" } },
              { barcode: { contains: q, mode: "insensitive" } },
              { variantName: { contains: q, mode: "insensitive" } },
              { colour: { contains: q, mode: "insensitive" } },
              { qualityGrade: { contains: q, mode: "insensitive" } },
              { item: { name: { contains: q, mode: "insensitive" } } },
              {
                item: { brand: { name: { contains: q, mode: "insensitive" } } },
              },
              {
                item: { model: { name: { contains: q, mode: "insensitive" } } },
              },
            ],
          }
        : {}),
    };

    const variants = await prisma.itemVariant.findMany({
      where,
      select: {
        id: true,
        sku: true,
        barcode: true,
        variantName: true,
        colour: true,
        qualityGrade: true,
        purchasePricePaise: true,
        retailPricePaise: true,
        wholesalePricePaise: true,
        bulkPricePaise: true,
        bulkMinQty: true,
        rackLocation: true,
        reorderLevel: true,
        stockQty: true,
        isActive: true,
        item: {
          select: {
            id: true,
            name: true,
            gstPercent: true,
            taxInclusive: true,
            hsnCode: true,
            unit: true,
            brand: { select: { id: true, name: true } },
            model: { select: { id: true, name: true } },
            category: { select: { id: true, name: true } },
          },
        },
        supplier: { select: { id: true, name: true } },
      },
      orderBy: [{ item: { name: "asc" } }, { sku: "asc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    });

    const total =
      variants.length === pageSize || (variants.length === 0 && page > 1)
        ? await prisma.itemVariant.count({ where })
        : (page - 1) * pageSize + variants.length;

    const mapped = variants
      .map((v) => {
        const sanitized = sanitizeVariantForUser(v, user);
        return {
          ...sanitized,
          health: getStockHealthStatus(v.stockQty, v.reorderLevel),
        };
      })
      .filter((v) => (!healthFilter ? true : v.health === healthFilter));

    return jsonOk({
      data: mapped,
      meta: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    await verifySameOrigin();
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.MANAGE_ITEMS);

    const parsed = createVariantSchema.parse(await req.json());
    const sku = parsed.sku.trim().toUpperCase();
    const barcode = parsed.barcode?.trim()
      ? parsed.barcode.trim().toUpperCase()
      : null;

    const existingSku = await prisma.itemVariant.findUnique({
      where: { branchId_sku: { branchId: user.branchId, sku } },
    });
    if (existingSku) {
      throw new AppError(409, "DUPLICATE_SKU", `SKU ${sku} already exists`);
    }

    if (barcode) {
      const existingBc = await prisma.itemVariant.findUnique({
        where: { branchId_barcode: { branchId: user.branchId, barcode } },
      });
      if (existingBc) {
        throw new AppError(
          409,
          "DUPLICATE_BARCODE",
          `Barcode ${barcode} already exists`
        );
      }
    }

    const purchasePricePaise = rupeesToPaise(parsed.purchasePrice);
    const retailPricePaise = rupeesToPaise(parsed.retailPrice);
    const wholesalePricePaise = rupeesToPaise(parsed.wholesalePrice);
    const bulkPricePaise = rupeesToPaise(parsed.bulkPrice);

    const created = await prisma.$transaction(async (tx) => {
      let itemId = parsed.itemId;
      if (!itemId) {
        const brand = await tx.brand.upsert({
          where: { name: parsed.brandName.trim() },
          update: {},
          create: { name: parsed.brandName.trim() },
        });
        const category = await tx.category.upsert({
          where: { name: parsed.categoryName.trim() },
          update: {},
          create: { name: parsed.categoryName.trim() },
        });
        const model = await tx.model.upsert({
          where: {
            brandId_name: { brandId: brand.id, name: parsed.modelName.trim() },
          },
          update: {},
          create: { brandId: brand.id, name: parsed.modelName.trim() },
        });

        const item = await tx.item.create({
          data: {
            branchId: user.branchId,
            name: parsed.name.trim(),
            brandId: brand.id,
            modelId: model.id,
            categoryId: category.id,
            componentType: parsed.componentType.trim(),
            hsnCode: parsed.hsnCode.trim(),
            gstPercent: parsed.gstPercent,
            taxInclusive: parsed.taxInclusive,
            unit: parsed.unit.trim(),
          },
        });
        itemId = item.id;
      }

      const variant = await tx.itemVariant.create({
        data: {
          branchId: user.branchId,
          itemId,
          supplierId: parsed.supplierId || null,
          variantName: parsed.variantName.trim(),
          colour: parsed.colour.trim(),
          qualityGrade: parsed.qualityGrade.trim(),
          sku,
          barcode,
          purchasePricePaise,
          retailPricePaise,
          wholesalePricePaise,
          bulkPricePaise,
          bulkMinQty: parsed.bulkMinQty,
          rackLocation: parsed.rackLocation?.trim() || null,
          reorderLevel: parsed.reorderLevel,
          stockQty: 0,
        },
        include: {
          item: { include: { brand: true, model: true, category: true } },
          supplier: true,
        },
      });

      if (parsed.openingStockQty > 0) {
        await applyStockMovementTx(tx, {
          branchId: user.branchId,
          variantId: variant.id,
          movementType: MovementType.OPENING_STOCK,
          quantityDelta: parsed.openingStockQty,
          unitCostPaise: purchasePricePaise,
          referenceType: "VARIANT_CREATE",
          referenceId: variant.id,
          reason: "Opening stock on item creation",
          performedByUserId: user.id,
        });
      }

      await writeAuditLog(
        {
          branchId: user.branchId,
          actorUserId: user.id,
          action: "VARIANT_CREATED",
          entityType: "ITEM_VARIANT",
          entityId: variant.id,
          metadata: { sku, openingStockQty: parsed.openingStockQty },
        },
        tx
      );

      return tx.itemVariant.findUniqueOrThrow({
        where: { id: variant.id },
        include: {
          item: { include: { brand: true, model: true, category: true } },
          supplier: true,
        },
      });
    });

    return jsonOk({ variant: sanitizeVariantForUser(created, user) }, 201);
  } catch (err) {
    return jsonError(err);
  }
}
