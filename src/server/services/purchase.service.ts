import { MovementType, SupplierLedgerEntryType } from "@prisma/client";
import { prisma } from "../db";
import { AppError } from "../errors";
import { type AuthUser } from "../rbac";
import { applyStockMovementTx } from "./inventory.service";
import { appendSupplierLedgerEntryTx } from "./supplier-ledger.service";
import { writeAuditLog } from "../audit";
import { Decimal } from "@/lib/money";

export interface PurchaseLineInput {
  variantId: string;
  quantity: number;
  unitCostPaise: bigint;
  gstPercent: number;
}

export interface CreatePurchaseInput {
  supplierId: string;
  supplierInvNo: string;
  purchaseDate?: Date;
  notes?: string;
  items: PurchaseLineInput[];
}

export async function createPurchase(
  input: CreatePurchaseInput,
  actor: AuthUser,
  ipAddress?: string | null
) {
  if (!input.items.length) {
    throw new AppError(
      400,
      "EMPTY_PURCHASE",
      "At least one purchase item is required"
    );
  }

  const branchId = actor.branchId;

  return prisma.$transaction(async (tx) => {
    const supplier = await tx.supplier.findFirst({
      where: { id: input.supplierId, branchId, isActive: true },
    });
    if (!supplier) {
      throw new AppError(404, "SUPPLIER_NOT_FOUND", "Supplier not found");
    }

    let subtotalPaise = 0n;
    let gstPaise = 0n;

    const prepared = input.items.map((line) => {
      if (!Number.isInteger(line.quantity) || line.quantity <= 0) {
        throw new AppError(
          400,
          "INVALID_QTY",
          "Purchase quantity must be positive"
        );
      }
      if (line.unitCostPaise < 0n) {
        throw new AppError(400, "INVALID_COST", "Unit cost cannot be negative");
      }
      const lineSub = line.unitCostPaise * BigInt(line.quantity);
      const lineGst = BigInt(
        new Decimal(lineSub.toString())
          .mul(line.gstPercent)
          .div(100)
          .toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
          .toFixed(0)
      );
      subtotalPaise += lineSub;
      gstPaise += lineGst;
      return {
        variantId: line.variantId,
        quantity: line.quantity,
        unitCostPaise: line.unitCostPaise,
        gstPercent: line.gstPercent,
        gstPaise: lineGst,
        lineTotalPaise: lineSub + lineGst,
      };
    });

    const purchase = await tx.purchase.create({
      data: {
        branchId,
        supplierId: supplier.id,
        supplierInvNo: input.supplierInvNo.trim(),
        purchaseDate: input.purchaseDate ?? new Date(),
        subtotalPaise,
        gstPaise,
        grandTotalPaise: subtotalPaise + gstPaise,
        notes: input.notes ?? null,
        createdByUserId: actor.id,
        items: { create: prepared },
      },
      include: { items: true, supplier: true },
    });

    const sorted = [...prepared].sort((a, b) =>
      a.variantId.localeCompare(b.variantId)
    );
    for (const item of sorted) {
      await tx.itemVariant.updateMany({
        where: { id: item.variantId, branchId },
        data: { purchasePricePaise: item.unitCostPaise },
      });

      await applyStockMovementTx(tx, {
        branchId,
        variantId: item.variantId,
        movementType: MovementType.PURCHASE_IN,
        quantityDelta: item.quantity,
        unitCostPaise: item.unitCostPaise,
        referenceType: "PURCHASE",
        referenceId: purchase.id,
        reason: `Purchase ${purchase.supplierInvNo}`,
        performedByUserId: actor.id,
      });
    }

    await appendSupplierLedgerEntryTx(tx, {
      branchId,
      supplierId: supplier.id,
      entryType: SupplierLedgerEntryType.PURCHASE,
      creditPaise: purchase.grandTotalPaise,
      referenceType: "PURCHASE",
      referenceId: purchase.id,
      description: `Purchase Invoice ${purchase.supplierInvNo}`,
      idempotencyKey: `pur-sle-${purchase.id}`,
      createdByUserId: actor.id,
    });

    await writeAuditLog(
      {
        branchId,
        actorUserId: actor.id,
        action: "PURCHASE_CREATED",
        entityType: "PURCHASE",
        entityId: purchase.id,
        metadata: {
          supplierId: supplier.id,
          supplierInvNo: purchase.supplierInvNo,
          grandTotalPaise: purchase.grandTotalPaise.toString(),
        },
        ipAddress,
      },
      tx
    );

    return purchase;
  });
}
