import { MovementType, WarrantyStatus } from "@prisma/client";
import { prisma } from "../db";
import { AppError } from "../errors";
import { type AuthUser } from "../rbac";
import { applyStockMovementTx } from "./inventory.service";
import { writeAuditLog } from "../audit";

/**
 * Pure helper evaluating whether an item is within warranty coverage on a given date.
 */
export function computeWarrantyEligibility(
  purchaseDate: Date,
  warrantyMonths: number,
  checkDate: Date = new Date()
): {
  hasWarranty: boolean;
  expiryDate: Date | null;
  inWarranty: boolean;
  daysRemaining: number;
} {
  if (!Number.isInteger(warrantyMonths) || warrantyMonths <= 0) {
    return {
      hasWarranty: false,
      expiryDate: null,
      inWarranty: false,
      daysRemaining: 0,
    };
  }
  const expiry = new Date(purchaseDate.getTime());
  expiry.setUTCMonth(expiry.getUTCMonth() + warrantyMonths);
  const diffDays = Math.ceil(
    (expiry.getTime() - checkDate.getTime()) / 86_400_000
  );
  return {
    hasWarranty: true,
    expiryDate: expiry,
    inWarranty: diffDays >= 0,
    daysRemaining: Math.max(0, diffDays),
  };
}

export async function createWarrantyClaim(
  input: {
    customerId: string;
    variantId: string;
    saleId?: string | null;
    serialOrImei?: string | null;
    issueDescription: string;
  },
  actor: AuthUser,
  ipAddress?: string | null
) {
  const branchId = actor.branchId;
  const [customer, variant] = await Promise.all([
    prisma.customer.findFirst({
      where: { id: input.customerId, branchId, isActive: true },
    }),
    prisma.itemVariant.findFirst({ where: { id: input.variantId, branchId } }),
  ]);
  if (!customer)
    throw new AppError(404, "CUSTOMER_NOT_FOUND", "Customer not found");
  if (!variant)
    throw new AppError(404, "VARIANT_NOT_FOUND", "Product variant not found");

  if (input.saleId) {
    const sale = await prisma.sale.findFirst({
      where: { id: input.saleId, branchId },
    });
    if (!sale)
      throw new AppError(404, "SALE_NOT_FOUND", "Linked invoice not found");
  }

  const count = await prisma.warrantyClaim.count({ where: { branchId } });
  const claimNumber = `WC-${String(count + 1).padStart(4, "0")}-${Date.now().toString().slice(-4)}`;

  return prisma.$transaction(async (tx) => {
    const claim = await tx.warrantyClaim.create({
      data: {
        branchId,
        claimNumber,
        customerId: customer.id,
        variantId: variant.id,
        saleId: input.saleId || null,
        serialOrImei: input.serialOrImei?.trim() || null,
        issueDescription: input.issueDescription.trim(),
        status: WarrantyStatus.OPEN,
        createdByUserId: actor.id,
      },
      include: {
        customer: { select: { id: true, name: true, phone: true } },
        variant: {
          select: {
            id: true,
            sku: true,
            variantName: true,
            warrantyMonths: true,
            item: { select: { name: true } },
          },
        },
        sale: { select: { id: true, invoiceNumber: true, createdAt: true } },
      },
    });

    await writeAuditLog(
      {
        branchId,
        actorUserId: actor.id,
        action: "WARRANTY_CLAIM_OPENED",
        entityType: "WARRANTY_CLAIM",
        entityId: claim.id,
        metadata: {
          claimNumber: claim.claimNumber,
          sku: variant.sku,
          serialOrImei: claim.serialOrImei,
        },
        ipAddress,
      },
      tx
    );

    return claim;
  });
}

export async function resolveWarrantyClaim(
  claimId: string,
  input: {
    status: WarrantyStatus;
    resolutionNotes?: string | null;
    supplierRmaRef?: string | null;
    deductReplacementStock?: boolean;
  },
  actor: AuthUser,
  ipAddress?: string | null
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.warrantyClaim.findFirst({
      where: { id: claimId, branchId: actor.branchId },
      include: { variant: true },
    });
    if (!existing) {
      throw new AppError(404, "CLAIM_NOT_FOUND", "Warranty claim not found");
    }

    const shouldDeduct =
      input.status === WarrantyStatus.REPLACED &&
      Boolean(input.deductReplacementStock) &&
      !existing.replacementGiven;

    if (shouldDeduct) {
      await applyStockMovementTx(tx, {
        branchId: actor.branchId,
        variantId: existing.variantId,
        movementType: MovementType.DAMAGE_OUT,
        quantityDelta: -1,
        unitCostPaise: existing.variant.purchasePricePaise,
        referenceType: "WARRANTY_REPLACEMENT",
        referenceId: existing.id,
        reason: `Warranty replacement issued (${existing.claimNumber})`,
        performedByUserId: actor.id,
      });
    }

    const isFinal =
      input.status === WarrantyStatus.REPLACED ||
      input.status === WarrantyStatus.REPAIRED ||
      input.status === WarrantyStatus.REJECTED;

    const updated = await tx.warrantyClaim.update({
      where: { id: existing.id },
      data: {
        status: input.status,
        resolutionNotes:
          input.resolutionNotes?.trim() || existing.resolutionNotes,
        supplierRmaRef: input.supplierRmaRef?.trim() || existing.supplierRmaRef,
        replacementGiven: existing.replacementGiven || shouldDeduct,
        resolvedByUserId: isFinal ? actor.id : existing.resolvedByUserId,
        resolvedAt: isFinal ? new Date() : existing.resolvedAt,
      },
      include: {
        customer: { select: { id: true, name: true, phone: true } },
        variant: {
          select: {
            id: true,
            sku: true,
            variantName: true,
            warrantyMonths: true,
            item: { select: { name: true } },
          },
        },
        sale: { select: { id: true, invoiceNumber: true, createdAt: true } },
      },
    });

    await writeAuditLog(
      {
        branchId: actor.branchId,
        actorUserId: actor.id,
        action: "WARRANTY_CLAIM_UPDATED",
        entityType: "WARRANTY_CLAIM",
        entityId: updated.id,
        metadata: {
          claimNumber: updated.claimNumber,
          status: updated.status,
          replacementDeducted: shouldDeduct,
        },
        ipAddress,
      },
      tx
    );

    return updated;
  });
}
