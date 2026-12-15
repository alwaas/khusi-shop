import { NextRequest } from "next/server";
import { z } from "zod";
import { SupplierLedgerEntryType } from "@prisma/client";
import { prisma } from "@/server/db";
import { requireSessionUser, verifySameOrigin } from "@/server/auth";
import { AppError, jsonError, jsonOk } from "@/server/errors";
import {
  PERMISSIONS,
  requirePermission,
  requireShopStaff,
} from "@/server/rbac";
import { rupeesToPaise } from "@/lib/money";
import { writeAuditLog } from "@/server/audit";

const createSupplierSchema = z.object({
  name: z.string().min(2).max(120),
  phone: z.string().min(6).max(20),
  email: z.string().email().optional().or(z.literal("")),
  gstin: z.string().max(20).optional().or(z.literal("")),
  address: z.string().max(300).optional().or(z.literal("")),
  paymentTerms: z.string().max(100).optional().or(z.literal("")),
  openingBalanceRupees: z.union([z.number(), z.string()]).optional(),
});

export async function GET() {
  try {
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.CREATE_PURCHASE);

    const suppliers = await prisma.supplier.findMany({
      where: { branchId: user.branchId, isActive: true },
      orderBy: [{ currentBalancePaise: "desc" }, { name: "asc" }],
    });

    const totalPayablePaise = suppliers.reduce(
      (sum, s) => sum + s.currentBalancePaise,
      0n
    );

    return jsonOk({ data: suppliers, totalPayablePaise });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    await verifySameOrigin();
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.CREATE_PURCHASE);

    const parsed = createSupplierSchema.parse(await req.json());
    const cleanName = parsed.name.trim();
    const dup = await prisma.supplier.findUnique({
      where: { branchId_name: { branchId: user.branchId, name: cleanName } },
    });
    if (dup) {
      throw new AppError(
        409,
        "DUPLICATE_SUPPLIER",
        `Supplier "${cleanName}" already exists`
      );
    }

    const openingBalancePaise = parsed.openingBalanceRupees
      ? rupeesToPaise(parsed.openingBalanceRupees)
      : 0n;

    const created = await prisma.$transaction(async (tx) => {
      const sup = await tx.supplier.create({
        data: {
          branchId: user.branchId,
          name: cleanName,
          phone: parsed.phone.trim(),
          email: parsed.email || null,
          gstin: parsed.gstin?.trim().toUpperCase() || null,
          address: parsed.address?.trim() || null,
          paymentTerms: parsed.paymentTerms?.trim() || null,
          openingBalancePaise,
          currentBalancePaise: openingBalancePaise,
        },
      });

      if (openingBalancePaise !== 0n) {
        await tx.supplierLedgerEntry.create({
          data: {
            branchId: user.branchId,
            supplierId: sup.id,
            entryType: SupplierLedgerEntryType.OPENING_BALANCE,
            creditPaise: openingBalancePaise > 0n ? openingBalancePaise : 0n,
            debitPaise: openingBalancePaise < 0n ? -openingBalancePaise : 0n,
            balanceAfterPaise: openingBalancePaise,
            referenceType: "OPENING_BALANCE",
            referenceId: sup.id,
            description: "Opening Supplier Payable Balance",
            idempotencyKey: `sup-open-${sup.id}`,
            createdByUserId: user.id,
          },
        });
      }

      await writeAuditLog(
        {
          branchId: user.branchId,
          actorUserId: user.id,
          action: "SUPPLIER_CREATED",
          entityType: "SUPPLIER",
          entityId: sup.id,
          metadata: {
            name: sup.name,
            openingBalancePaise: openingBalancePaise.toString(),
          },
          ipAddress: req.headers.get("x-forwarded-for"),
        },
        tx
      );

      return sup;
    });

    return jsonOk({ supplier: created }, 201);
  } catch (err) {
    return jsonError(err);
  }
}
