import { NextRequest } from "next/server";
import { z } from "zod";
import { LedgerEntryType, PricingTier, type Prisma } from "@prisma/client";
import { prisma } from "@/server/db";
import { requireSessionUser, verifySameOrigin } from "@/server/auth";
import {
  PERMISSIONS,
  requirePermission,
  requireShopStaff,
} from "@/server/rbac";
import { AppError, jsonError, jsonOk } from "@/server/errors";
import { rupeesToPaise } from "@/lib/money";
import { writeAuditLog } from "@/server/audit";

const createCustomerSchema = z.object({
  name: z.string().min(2).max(120),
  phone: z.string().min(6).max(20),
  whatsappPhone: z.string().max(20).optional().nullable(),
  email: z.string().email().optional().nullable().or(z.literal("")),
  gstin: z.string().max(20).optional().nullable(),
  stateCode: z.string().max(4).default("09"),
  address: z.string().max(250).optional().nullable(),
  pricingTier: z.enum(["RETAIL", "WHOLESALE", "BULK"]).default("RETAIL"),
  creditLimitRupees: z.union([z.number(), z.string()]).default(0),
  openingBalanceRupees: z.union([z.number(), z.string()]).default(0),
  lateFeeExempt: z.boolean().default(false),
  notifyOptIn: z.boolean().default(true),
});

export async function GET(req: NextRequest) {
  try {
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.MANAGE_CUSTOMERS);

    const q = (req.nextUrl.searchParams.get("q") || "").trim();
    const onlyDue = req.nextUrl.searchParams.get("onlyDue") === "true";

    const where: Prisma.CustomerWhereInput = {
      branchId: user.branchId,
      isActive: true,
      ...(onlyDue ? { currentBalancePaise: { gt: 0n }, isWalkIn: false } : {}),
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" } },
              { phone: { contains: q, mode: "insensitive" } },
              { gstin: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const customers = await prisma.customer.findMany({
      where,
      orderBy: [
        { isWalkIn: "desc" },
        { currentBalancePaise: "desc" },
        { name: "asc" },
      ],
    });

    return jsonOk({ data: customers });
  } catch (err) {
    return jsonError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    await verifySameOrigin();
    const user = await requireSessionUser();
    requireShopStaff(user);
    requirePermission(user, PERMISSIONS.MANAGE_CUSTOMERS);

    const parsed = createCustomerSchema.parse(await req.json());
    const phone = parsed.phone.trim();

    const dup = await prisma.customer.findUnique({
      where: { branchId_phone: { branchId: user.branchId, phone } },
    });
    if (dup) {
      throw new AppError(
        409,
        "DUPLICATE_PHONE",
        `Customer with phone ${phone} already exists`
      );
    }

    const creditLimitPaise = rupeesToPaise(parsed.creditLimitRupees);
    const openingBalancePaise = rupeesToPaise(parsed.openingBalanceRupees);

    const customer = await prisma.$transaction(async (tx) => {
      const cust = await tx.customer.create({
        data: {
          branchId: user.branchId,
          name: parsed.name.trim(),
          phone,
          whatsappPhone: parsed.whatsappPhone?.trim() || phone,
          email: parsed.email?.trim() || null,
          gstin: parsed.gstin?.trim() || null,
          stateCode: parsed.stateCode,
          address: parsed.address?.trim() || null,
          pricingTier: parsed.pricingTier as PricingTier,
          creditLimitPaise,
          openingBalancePaise,
          currentBalancePaise: openingBalancePaise,
          lateFeeExempt: parsed.lateFeeExempt,
          notifyOptIn: parsed.notifyOptIn,
        },
      });

      if (openingBalancePaise > 0n) {
        await tx.ledgerEntry.create({
          data: {
            branchId: user.branchId,
            customerId: cust.id,
            entryType: LedgerEntryType.OPENING_BALANCE,
            debitPaise: openingBalancePaise,
            creditPaise: 0n,
            balanceAfterPaise: openingBalancePaise,
            referenceType: "OPENING_BALANCE",
            referenceId: cust.id,
            description: "Opening Udhaar balance",
            idempotencyKey: `ob-${cust.id}`,
          },
        });
      }

      await writeAuditLog(
        {
          branchId: user.branchId,
          actorUserId: user.id,
          action: "CUSTOMER_CREATED",
          entityType: "CUSTOMER",
          entityId: cust.id,
          metadata: { name: cust.name, phone: cust.phone },
        },
        tx
      );

      return cust;
    });

    return jsonOk({ customer }, 201);
  } catch (err) {
    return jsonError(err);
  }
}
