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
import { convertQuotationToSale } from "@/server/services/quotation.service";

const convertSchema = z.object({
  paidRupees: z.union([z.number(), z.string()]).default("0"),
  paymentMode: z
    .enum(["CASH", "UPI", "BANK_TRANSFER", "CARD", "OTHER"])
    .default("CASH"),
  utrReference: z.string().max(80).optional().nullable(),
  overrideCreditLimit: z.boolean().optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    await verifySameOrigin();
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.CREATE_SALE);
    const { id } = await context.params;

    const raw = await req.json().catch(() => ({}));
    const parsed = convertSchema.parse(raw);

    const res = await convertQuotationToSale(
      id,
      {
        paidPaise: rupeesToPaise(parsed.paidRupees),
        paymentMode: parsed.paymentMode as PaymentMode,
        utrReference: parsed.utrReference,
        overrideCreditLimit: parsed.overrideCreditLimit,
      },
      user,
      req.headers.get("x-forwarded-for")
    );

    return jsonOk(res, res.alreadyConverted ? 200 : 201);
  } catch (err) {
    return jsonError(err);
  }
}
