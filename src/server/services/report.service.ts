import { prisma } from "../db";
import { hasPermission, PERMISSIONS, type AuthUser } from "../rbac";
import { AppError } from "../errors";

export interface ReportDateRange {
  from: Date;
  to: Date;
}

export async function generateReportsSummary(
  actor: AuthUser,
  range: ReportDateRange,
  includeProfit: boolean
) {
  if (includeProfit && !hasPermission(actor, PERMISSIONS.VIEW_PROFIT)) {
    throw new AppError(
      403,
      "FORBIDDEN",
      "You are not authorized to view profit and margin reports"
    );
  }

  const branchId = actor.branchId;
  const canViewProfit =
    includeProfit && hasPermission(actor, PERMISSIONS.VIEW_PROFIT);

  const sales = await prisma.sale.findMany({
    where: {
      branchId,
      status: { not: "VOID" },
      createdAt: { gte: range.from, lte: range.to },
    },
    include: {
      customer: { select: { id: true, name: true, pricingTier: true } },
      createdBy: { select: { id: true, name: true } },
      items: {
        include: {
          variant: {
            include: {
              item: { include: { brand: true, category: true } },
            },
          },
        },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  let totalRevenuePaise = 0n;
  let totalTaxablePaise = 0n;
  let totalCgstPaise = 0n;
  let totalSgstPaise = 0n;
  let totalIgstPaise = 0n;
  let totalDiscountPaise = 0n;
  let totalPaidPaise = 0n;
  let totalCostPaise = 0n;

  const dailyBuckets = new Map<
    string,
    { date: string; revenuePaise: bigint; count: number; profitPaise: bigint }
  >();
  const itemSalesMap = new Map<
    string,
    {
      sku: string;
      name: string;
      qty: number;
      revenuePaise: bigint;
      profitPaise: bigint;
    }
  >();
  const brandSalesMap = new Map<
    string,
    { brand: string; qty: number; revenuePaise: bigint }
  >();
  const customerSalesMap = new Map<
    string,
    {
      customerName: string;
      billCount: number;
      revenuePaise: bigint;
      duePaise: bigint;
    }
  >();
  const staffSalesMap = new Map<
    string,
    { staffName: string; billCount: number; revenuePaise: bigint }
  >();
  const hsnSummaryMap = new Map<
    string,
    {
      hsn: string;
      gstPercent: number;
      taxablePaise: bigint;
      cgstPaise: bigint;
      sgstPaise: bigint;
      igstPaise: bigint;
    }
  >();

  for (const s of sales) {
    totalRevenuePaise += s.grandTotalPaise;
    totalTaxablePaise += s.taxablePaise;
    totalCgstPaise += s.cgstPaise;
    totalSgstPaise += s.sgstPaise;
    totalIgstPaise += s.igstPaise;
    totalDiscountPaise += s.discountPaise;
    totalPaidPaise += s.paidPaise;

    const dateKey = s.createdAt.toISOString().slice(0, 10);
    const dBucket = dailyBuckets.get(dateKey) ?? {
      date: dateKey,
      revenuePaise: 0n,
      count: 0,
      profitPaise: 0n,
    };
    dBucket.revenuePaise += s.grandTotalPaise;
    dBucket.count += 1;

    let saleCost = 0n;
    for (const item of s.items) {
      const lineCost = item.unitCostPaise * BigInt(item.quantity);
      const lineProfit = item.taxablePaise - lineCost;
      saleCost += lineCost;

      const iEntry = itemSalesMap.get(item.variantId) ?? {
        sku: item.skuSnapshot,
        name: item.itemNameSnapshot,
        qty: 0,
        revenuePaise: 0n,
        profitPaise: 0n,
      };
      iEntry.qty += item.quantity;
      iEntry.revenuePaise += item.lineTotalPaise;
      iEntry.profitPaise += lineProfit;
      itemSalesMap.set(item.variantId, iEntry);

      const bName = item.variant.item.brand.name;
      const bEntry = brandSalesMap.get(bName) ?? {
        brand: bName,
        qty: 0,
        revenuePaise: 0n,
      };
      bEntry.qty += item.quantity;
      bEntry.revenuePaise += item.lineTotalPaise;
      brandSalesMap.set(bName, bEntry);

      const hsnKey = `${item.hsnSnapshot}-${item.gstPercent}`;
      const hEntry = hsnSummaryMap.get(hsnKey) ?? {
        hsn: item.hsnSnapshot,
        gstPercent: item.gstPercent,
        taxablePaise: 0n,
        cgstPaise: 0n,
        sgstPaise: 0n,
        igstPaise: 0n,
      };
      hEntry.taxablePaise += item.taxablePaise;
      hEntry.cgstPaise += item.cgstPaise;
      hEntry.sgstPaise += item.sgstPaise;
      hEntry.igstPaise += item.igstPaise;
      hsnSummaryMap.set(hsnKey, hEntry);
    }

    totalCostPaise += saleCost;
    dBucket.profitPaise += s.taxablePaise - saleCost;
    dailyBuckets.set(dateKey, dBucket);

    const cEntry = customerSalesMap.get(s.customerId) ?? {
      customerName: s.customer.name,
      billCount: 0,
      revenuePaise: 0n,
      duePaise: 0n,
    };
    cEntry.billCount += 1;
    cEntry.revenuePaise += s.grandTotalPaise;
    cEntry.duePaise += s.duePaise;
    customerSalesMap.set(s.customerId, cEntry);

    const stEntry = staffSalesMap.get(s.createdByUserId) ?? {
      staffName: s.createdBy.name,
      billCount: 0,
      revenuePaise: 0n,
    };
    stEntry.billCount += 1;
    stEntry.revenuePaise += s.grandTotalPaise;
    staffSalesMap.set(s.createdByUserId, stEntry);
  }

  // Purchases, Payments, Returns in range
  const purchases = await prisma.purchase.findMany({
    where: { branchId, purchaseDate: { gte: range.from, lte: range.to } },
    include: { supplier: { select: { name: true } } },
    orderBy: { purchaseDate: "desc" },
  });

  const payments = await prisma.payment.findMany({
    where: {
      branchId,
      status: "VERIFIED",
      createdAt: { gte: range.from, lte: range.to },
    },
    include: { customer: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
  });

  const returns = await prisma.return.findMany({
    where: { branchId, createdAt: { gte: range.from, lte: range.to } },
    include: {
      customer: { select: { name: true } },
      supplier: { select: { name: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  // Customer Dues & Ageing across all active open invoices
  const customersWithDues = await prisma.customer.findMany({
    where: { branchId, isWalkIn: false, currentBalancePaise: { gt: 0n } },
    orderBy: { currentBalancePaise: "desc" },
  });

  const openSales = await prisma.sale.findMany({
    where: {
      branchId,
      duePaise: { gt: 0n },
      status: { in: ["UNPAID", "PARTIAL"] },
    },
    include: { customer: { select: { id: true, name: true, phone: true } } },
  });

  const nowMs = Date.now();
  const ageingBuckets = {
    bucket0to7Paise: 0n,
    bucket8to30Paise: 0n,
    bucket30PlusPaise: 0n,
  };
  for (const os of openSales) {
    const ref = os.dueDate ?? os.createdAt;
    const days = Math.max(0, Math.floor((nowMs - ref.getTime()) / 86_400_000));
    if (days <= 7) ageingBuckets.bucket0to7Paise += os.duePaise;
    else if (days <= 30) ageingBuckets.bucket8to30Paise += os.duePaise;
    else ageingBuckets.bucket30PlusPaise += os.duePaise;
  }

  // Fast / Slow / Dead Stock Velocity (based on 30d / selected range sale quantities)
  const allVariants = await prisma.itemVariant.findMany({
    where: { branchId, isActive: true },
    include: { item: { include: { brand: true } } },
  });
  const soldQtyByVariant = new Map<string, number>();
  for (const [vid, val] of itemSalesMap.entries()) {
    soldQtyByVariant.set(vid, val.qty);
  }

  const fastMoving = allVariants
    .map((v) => ({
      sku: v.sku,
      name: `${v.item.name} - ${v.variantName}`,
      stockQty: v.stockQty,
      soldQty: soldQtyByVariant.get(v.id) ?? 0,
    }))
    .filter((x) => x.soldQty >= 5)
    .sort((a, b) => b.soldQty - a.soldQty)
    .slice(0, 20);

  const slowMoving = allVariants
    .map((v) => ({
      sku: v.sku,
      name: `${v.item.name} - ${v.variantName}`,
      stockQty: v.stockQty,
      soldQty: soldQtyByVariant.get(v.id) ?? 0,
    }))
    .filter((x) => x.soldQty > 0 && x.soldQty < 5)
    .sort((a, b) => a.soldQty - b.soldQty)
    .slice(0, 20);

  const deadStock = allVariants
    .map((v) => ({
      sku: v.sku,
      name: `${v.item.name} - ${v.variantName}`,
      stockQty: v.stockQty,
      soldQty: soldQtyByVariant.get(v.id) ?? 0,
    }))
    .filter((x) => x.soldQty === 0 && x.stockQty > 0)
    .sort((a, b) => b.stockQty - a.stockQty)
    .slice(0, 25);

  const grossProfitPaise = totalTaxablePaise - totalCostPaise;

  return {
    summary: {
      billCount: sales.length,
      totalRevenuePaise,
      totalTaxablePaise,
      totalGstPaise: totalCgstPaise + totalSgstPaise + totalIgstPaise,
      totalCgstPaise,
      totalSgstPaise,
      totalIgstPaise,
      totalDiscountPaise,
      totalPaidPaise,
      totalPurchasePaise: purchases.reduce(
        (acc, p) => acc + p.grandTotalPaise,
        0n
      ),
      totalVerifiedPaymentsPaise: payments.reduce(
        (acc, p) => acc + p.amountPaise,
        0n
      ),
      totalReturnsPaise: returns.reduce((acc, r) => acc + r.totalPaise, 0n),
      ...(canViewProfit
        ? {
            totalCostPaise,
            grossProfitPaise,
            marginPercent:
              totalTaxablePaise > 0n
                ? Number((grossProfitPaise * 10000n) / totalTaxablePaise) / 100
                : 0,
          }
        : {}),
    },
    dailySeries: Array.from(dailyBuckets.values()).map((b) => ({
      date: b.date,
      revenuePaise: b.revenuePaise,
      count: b.count,
      ...(canViewProfit ? { profitPaise: b.profitPaise } : {}),
    })),
    itemSales: Array.from(itemSalesMap.values())
      .map((i) => ({
        sku: i.sku,
        name: i.name,
        qty: i.qty,
        revenuePaise: i.revenuePaise,
        ...(canViewProfit ? { profitPaise: i.profitPaise } : {}),
      }))
      .sort((a, b) => Number(b.revenuePaise - a.revenuePaise)),
    brandSales: Array.from(brandSalesMap.values()).sort((a, b) =>
      Number(b.revenuePaise - a.revenuePaise)
    ),
    customerSales: Array.from(customerSalesMap.values()).sort((a, b) =>
      Number(b.revenuePaise - a.revenuePaise)
    ),
    staffSales: Array.from(staffSalesMap.values()).sort((a, b) =>
      Number(b.revenuePaise - a.revenuePaise)
    ),
    gstHsnSummary: Array.from(hsnSummaryMap.values()),
    stockVelocity: { fastMoving, slowMoving, deadStock },
    duesAndAgeing: {
      totalOutstandingPaise: customersWithDues.reduce(
        (a, c) => a + c.currentBalancePaise,
        0n
      ),
      ageingBuckets,
      customers: customersWithDues.map((c) => ({
        id: c.id,
        name: c.name,
        phone: c.phone,
        balancePaise: c.currentBalancePaise,
      })),
    },
    purchases: purchases.map((p) => ({
      id: p.id,
      supplierInvNo: p.supplierInvNo,
      supplierName: p.supplier.name,
      purchaseDate: p.purchaseDate,
      grandTotalPaise: p.grandTotalPaise,
    })),
    payments: payments.map((p) => ({
      id: p.id,
      customerName: p.customer.name,
      paymentMode: p.paymentMode,
      utrReference: p.utrReference,
      amountPaise: p.amountPaise,
      createdAt: p.createdAt,
    })),
    returns: returns.map((r) => ({
      id: r.id,
      returnType: r.returnType,
      partyName: r.customer?.name ?? r.supplier?.name ?? "-",
      settlement: r.settlement,
      totalPaise: r.totalPaise,
      createdAt: r.createdAt,
    })),
  };
}
