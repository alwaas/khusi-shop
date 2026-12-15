import { NextRequest } from "next/server";
import { z } from "zod";
import { ExpenseCategory, PaymentMode } from "@prisma/client";
import { requireSessionUser, verifySameOrigin } from "@/server/auth";
import { jsonError, jsonOk } from "@/server/errors";
import { requireShopStaff } from "@/server/rbac";
import { rupeesToPaise } from "@/lib/money";
import {
  getCashbookAndExpensesSummary,
  recordShopExpense,
} from "@/server/services/supplier-ledger.service";

const createExpenseSchema = z.object({
  category: z
    .enum([
      "RENT",
      "ELECTRICITY",
      "SALARY",
      "COURIER",
      "MAINTENANCE",
      "TEA_SNACKS",
      "OTHER",
    ])
    .default("OTHER"),
  amountRupees: z.union([z.number(), z.string()]),
  paymentMode: z
    .enum(["CASH", "UPI", "BANK_TRANSFER", "CARD", "OTHER"])
    .default("CASH"),
  description: z.string().min(2).max(240),
  referenceNo: z.string().max(80).optional().nullable(),
  expenseDate: z.string().optional(),
  idempotencyKey: z.string().min(4).max(120),
});

export async function GET(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    requireShopStaff(user);

    const fromParam = req.nextUrl.searchParams.get("from");
    const toParam = req.nextUrl.searchParams.get("to");
    const to = toParam ? new Date(`${toParam}T23:59:59.999Z`) : new Date();
    const from = fromParam
      ? new Date(fromParam)
      : new Date(to.getTime() - 30 * 86_400_000);

    const data = await getCashbookAndExpensesSummary(user, { from, to });
    return jsonOk(data);
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    await verifySameOrigin();
    const user = await requireSessionUser();
    requireShopStaff(user);

    const parsed = createExpenseSchema.parse(await req.json());
    const amountPaise = rupeesToPaise(parsed.amountRupees);

    const res = await recordShopExpense(
      {
        category: parsed.category as ExpenseCategory,
        amountPaise,
        paymentMode: parsed.paymentMode as PaymentMode,
        description: parsed.description,
        referenceNo: parsed.referenceNo,
        expenseDate: parsed.expenseDate
          ? new Date(parsed.expenseDate)
          : undefined,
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
