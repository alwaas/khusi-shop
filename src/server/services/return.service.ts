import {
  LedgerEntryType,
  MovementType,
  ReturnDisposition,
  ReturnSettlement,
  ReturnType,
  SaleStatus,
  SupplierLedgerEntryType,
} from "@prisma/client";
import { prisma } from "../db";
import { AppError } from "../errors";
import { type AuthUser } from "../rbac";
import { applyStockMovementTx } from "./inventory.service";
import { appendLedgerEntryTx } from "./ledger.service";
import { appendSupplierLedgerEntryTx } from "./supplier-ledger.service";
import { writeAuditLog } from "../audit";

export interface ReturnLineInput {
  variantId: string;
  saleItemId?: string | null;
  purchaseItemId?: string | null;
  quantity: number;
  disposition: ReturnDisposition;
}

export interface CreateReturnInput {
  returnType: ReturnType;
  saleId?: string | null;
  supplierId?: string | null;
  settlement: ReturnSettlement;
  notes?: string;
  items: ReturnLineInput[];
}

export async function processReturn(
  input: CreateReturnInput,
  actor: AuthUser,
  ipAddress?: string | null
) {
  if (!input.items.length) {
    throw new AppError(
      400,
      "EMPTY_RETURN",
      "At least one return item is required"
    );
  }

  const branchId = actor.branchId;

  return prisma.$transaction(async (tx) => {
    if (input.returnType === ReturnType.SALES_RETURN) {
      if (!input.saleId) {
        throw new AppError(
          400,
          "SALE_ID_REQUIRED",
          "Original sale invoice is required for sales return"
        );
      }

      const sale = await tx.sale.findFirst({
        where: { id: input.saleId, branchId },
        include: { items: true, customer: true },
      });
      if (!sale) {
        throw new AppError(404, "SALE_NOT_FOUND", "Sale invoice not found");
      }

      let totalReturnPaise = 0n;
      const preparedItems: Array<{
        variantId: string;
        saleItemId: string;
        quantity: number;
        unitPricePaise: bigint;
        unitCostPaise: bigint;
        lineTotalPaise: bigint;
        disposition: ReturnDisposition;
      }> = [];

      for (const line of input.items) {
        if (!Number.isInteger(line.quantity) || line.quantity <= 0) {
          throw new AppError(
            400,
            "INVALID_QTY",
            "Return quantity must be positive"
          );
        }
        const saleItem = sale.items.find((si) =>
          line.saleItemId
            ? si.id === line.saleItemId
            : si.variantId === line.variantId
        );
        if (!saleItem) {
          throw new AppError(
            400,
            "ITEM_NOT_IN_SALE",
            "Returned item does not belong to this invoice"
          );
        }

        const prevReturnedAgg = await tx.returnItem.aggregate({
          where: { saleItemId: saleItem.id },
          _sum: { quantity: true },
        });
        const alreadyReturned = prevReturnedAgg._sum.quantity ?? 0;
        if (alreadyReturned + line.quantity > saleItem.quantity) {
          throw new AppError(
            409,
            "OVER_RETURN",
            `Cannot return ${line.quantity} of ${saleItem.skuSnapshot}: sold ${saleItem.quantity}, already returned ${alreadyReturned}`
          );
        }

        const unitRefundPaise =
          saleItem.lineTotalPaise / BigInt(saleItem.quantity);
        const lineTotalPaise = unitRefundPaise * BigInt(line.quantity);
        totalReturnPaise += lineTotalPaise;

        preparedItems.push({
          variantId: saleItem.variantId,
          saleItemId: saleItem.id,
          quantity: line.quantity,
          unitPricePaise: unitRefundPaise,
          unitCostPaise: saleItem.unitCostPaise,
          lineTotalPaise,
          disposition: line.disposition,
        });
      }

      const ret = await tx.return.create({
        data: {
          branchId,
          returnType: ReturnType.SALES_RETURN,
          saleId: sale.id,
          customerId: sale.customerId,
          settlement: input.settlement,
          totalPaise: totalReturnPaise,
          notes: input.notes ?? null,
          createdByUserId: actor.id,
          items: {
            create: preparedItems.map((i) => ({
              variantId: i.variantId,
              saleItemId: i.saleItemId,
              quantity: i.quantity,
              unitPricePaise: i.unitPricePaise,
              lineTotalPaise: i.lineTotalPaise,
              disposition: i.disposition,
            })),
          },
        },
        include: { items: true },
      });

      // Restock or record damaged write-off
      for (const item of preparedItems) {
        if (item.disposition === ReturnDisposition.RESTOCK) {
          await applyStockMovementTx(tx, {
            branchId,
            variantId: item.variantId,
            movementType: MovementType.SALE_RETURN_IN,
            quantityDelta: item.quantity,
            unitCostPaise: item.unitCostPaise,
            referenceType: "RETURN",
            referenceId: ret.id,
            reason: `Sales Return (${sale.invoiceNumber}) - Restocked`,
            performedByUserId: actor.id,
          });
        } else {
          // Record return-in followed by immediate damage quarantine so stock net stays unchanged and movement history is complete
          await applyStockMovementTx(tx, {
            branchId,
            variantId: item.variantId,
            movementType: MovementType.SALE_RETURN_IN,
            quantityDelta: item.quantity,
            unitCostPaise: item.unitCostPaise,
            referenceType: "RETURN",
            referenceId: ret.id,
            reason: `Sales Return (${sale.invoiceNumber}) - Received Damaged`,
            performedByUserId: actor.id,
          });
          await applyStockMovementTx(tx, {
            branchId,
            variantId: item.variantId,
            movementType: MovementType.DAMAGE_OUT,
            quantityDelta: -item.quantity,
            unitCostPaise: item.unitCostPaise,
            referenceType: "RETURN",
            referenceId: ret.id,
            reason: `Damaged stock write-off from return (${sale.invoiceNumber})`,
            performedByUserId: actor.id,
          });
        }
      }

      // Financial ledger & sale due adjustment
      if (!sale.customer.isWalkIn) {
        await appendLedgerEntryTx(tx, {
          branchId,
          customerId: sale.customerId,
          entryType:
            input.settlement === ReturnSettlement.CREDIT_NOTE
              ? LedgerEntryType.CREDIT_NOTE
              : LedgerEntryType.REFUND,
          creditPaise:
            input.settlement === ReturnSettlement.CREDIT_NOTE
              ? totalReturnPaise
              : 0n,
          debitPaise: 0n,
          ...(input.settlement === ReturnSettlement.REFUND
            ? { creditPaise: totalReturnPaise }
            : {}),
          referenceType: "RETURN",
          referenceId: ret.id,
          description: `${input.settlement === ReturnSettlement.CREDIT_NOTE ? "Credit Note" : "Refund"} for ${sale.invoiceNumber}`,
          idempotencyKey: `ret-le-${ret.id}`,
        });
      }

      // Adjust sale duePaise if credit note reduces remaining due
      if (
        input.settlement === ReturnSettlement.CREDIT_NOTE &&
        sale.duePaise > 0n
      ) {
        const reduceDue =
          totalReturnPaise < sale.duePaise ? totalReturnPaise : sale.duePaise;
        const nextDue = sale.duePaise - reduceDue;
        await tx.sale.update({
          where: { id: sale.id },
          data: {
            duePaise: nextDue,
            status: nextDue === 0n ? SaleStatus.RETURNED : SaleStatus.PARTIAL,
          },
        });
      }

      await writeAuditLog(
        {
          branchId,
          actorUserId: actor.id,
          action: "SALES_RETURN_PROCESSED",
          entityType: "RETURN",
          entityId: ret.id,
          metadata: {
            saleId: sale.id,
            invoiceNumber: sale.invoiceNumber,
            totalPaise: totalReturnPaise.toString(),
            settlement: input.settlement,
          },
          ipAddress,
        },
        tx
      );

      return ret;
    }

    // PURCHASE_RETURN
    if (!input.supplierId) {
      throw new AppError(
        400,
        "SUPPLIER_REQUIRED",
        "Supplier is required for purchase return"
      );
    }

    const supplier = await tx.supplier.findFirst({
      where: { id: input.supplierId, branchId },
    });
    if (!supplier) {
      throw new AppError(404, "SUPPLIER_NOT_FOUND", "Supplier not found");
    }

    let totalPurchaseReturnPaise = 0n;
    const purItems: Array<{
      variantId: string;
      quantity: number;
      unitPricePaise: bigint;
      lineTotalPaise: bigint;
      disposition: ReturnDisposition;
    }> = [];

    for (const line of input.items) {
      if (!Number.isInteger(line.quantity) || line.quantity <= 0) {
        throw new AppError(
          400,
          "INVALID_QTY",
          "Return quantity must be positive"
        );
      }
      const variant = await tx.itemVariant.findFirst({
        where: { id: line.variantId, branchId },
      });
      if (!variant) {
        throw new AppError(404, "VARIANT_NOT_FOUND", "Variant not found");
      }
      const lineTotalPaise = variant.purchasePricePaise * BigInt(line.quantity);
      totalPurchaseReturnPaise += lineTotalPaise;
      purItems.push({
        variantId: variant.id,
        quantity: line.quantity,
        unitPricePaise: variant.purchasePricePaise,
        lineTotalPaise,
        disposition: line.disposition,
      });
    }

    const ret = await tx.return.create({
      data: {
        branchId,
        returnType: ReturnType.PURCHASE_RETURN,
        supplierId: supplier.id,
        settlement: input.settlement,
        totalPaise: totalPurchaseReturnPaise,
        notes: input.notes ?? null,
        createdByUserId: actor.id,
        items: { create: purItems },
      },
      include: { items: true },
    });

    for (const item of purItems) {
      await applyStockMovementTx(tx, {
        branchId,
        variantId: item.variantId,
        movementType: MovementType.PURCHASE_RETURN_OUT,
        quantityDelta: -item.quantity,
        unitCostPaise: item.unitPricePaise,
        referenceType: "RETURN",
        referenceId: ret.id,
        reason: `Purchase Return to ${supplier.name}`,
        performedByUserId: actor.id,
      });
    }

    if (totalPurchaseReturnPaise > 0n) {
      await appendSupplierLedgerEntryTx(tx, {
        branchId,
        supplierId: supplier.id,
        entryType: SupplierLedgerEntryType.PURCHASE_RETURN,
        debitPaise: totalPurchaseReturnPaise,
        referenceType: "RETURN",
        referenceId: ret.id,
        description: `Purchase Return (${input.settlement}) to ${supplier.name}`,
        idempotencyKey: `ret-sle-${ret.id}`,
        createdByUserId: actor.id,
      });
    }

    await writeAuditLog(
      {
        branchId,
        actorUserId: actor.id,
        action: "PURCHASE_RETURN_PROCESSED",
        entityType: "RETURN",
        entityId: ret.id,
        metadata: {
          supplierId: supplier.id,
          totalPaise: totalPurchaseReturnPaise.toString(),
        },
        ipAddress,
      },
      tx
    );

    return ret;
  });
}
