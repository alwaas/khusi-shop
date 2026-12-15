import { NextRequest } from "next/server";
import { z } from "zod";
import { PaymentMode } from "@prisma/client";
import { requireSessionUser, verifySameOrigin } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import {
  PERMISSIONS,
  requirePermission,
  requireShopStaff,
} from "@/server/rbac";
import { rupeesToPaise } from "@/lib/money";
import {
  getSupplierStatement,
  recordSupplierPayment,
} from "@/server/services/supplier-ledger.service";

const supplierPaymentSchema = z.object({
  amountRupees: z.union([z.number(), z.string()]),
  paymentMode: z
    .enum(["CASH", "UPI", "BANK_TRANSFER", "CARD", "OTHER"])
    .default("BANK_TRANSFER"),
  referenceNo: z.string().max(80).optional().nullable(),
  notes: z.string().max(240).optional().nullable(),
  idempotencyKey: z.string().min(4).max(120),
});

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.CREATE_PURCHASE);
    const { id } = await context.params;

    const statement = await getSupplierStatement(id, user.branchId);
    return jsonOk(statement);
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await verifySameOrigin();
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.CREATE_PURCHASE);
    const { id } = await context.params;

    const parsed = supplierPaymentSchema.parse(await req.json());
    const amountPaise = rupeesToPaise(parsed.amountRupees);

    const res = await recordSupplierPayment(
      {
        supplierId: id,
        amountPaise,
        paymentMode: parsed.paymentMode as PaymentMode,
        referenceNo: parsed.referenceNo,
        notes: parsed.notes,
        idempotencyKey: parsed.idempotencyKey,
      },
      user,
      req.headers.get("x-forwarded-for")
    );

    return jsonOk(res, res.deduplicated ? 200 : 201);
  } catch (err) {
    return jsonError(err);
  }
}
