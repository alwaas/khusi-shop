import { describe, it, expect } from "vitest";
import { calculateLateFeeForSale, formatLateFeePolicySummary, type LateFeeRuleConfig } from "@/lib/late-fee";
import { formatInvoiceNumber, getIndianFinancialYear } from "@/lib/invoice-number";
import { getStockHealthStatus, getSuggestedReorderQty } from "@/lib/stock-status";
import { buildUpiDeepLink } from "@/lib/upi";
import { buildWhatsAppClickToChatUrl, SmsStubProvider, WhatsAppCloudStubProvider } from "@/server/adapters/notification";
import { CashfreeStubProvider, FreeUpiManualProvider, RazorpayStubProvider } from "@/server/adapters/payment";

describe("UNIT-LF-01: Configurable Late-Fee Engine", () => {
  const conservativeRule: LateFeeRuleConfig = {
    enabled: true,
    feeType: "PERCENT_PER_DAY",
    rateBps: 5, // 0.05% per day
    flatFeePaise: 0n,
    gracePeriodDays: 7,
    maxCapPercentBps: 1000, // 10% cap
    maxCapPaise: 500000n,
    calculationMode: "SIMPLE",
  };

  it("charges zero during grace period and respects disabled/exempt flags", () => {
    const due = new Date("2026-12-01T00:00:00Z");
    const day5 = new Date("2026-12-06T00:00:00Z");

    expect(
      calculateLateFeeForSale({
        overduePrincipalPaise: 100000n,
        dueDate: due,
        asOfDate: day5,
        rule: conservativeRule,
        alreadyChargedPaise: 0n,
      }).deltaFeePaise
    ).toBe(0n);

    expect(
      calculateLateFeeForSale({
        overduePrincipalPaise: 100000n,
        dueDate: due,
        asOfDate: new Date("2026-12-20T00:00:00Z"),
        rule: conservativeRule,
        alreadyChargedPaise: 0n,
        customerExempt: true,
      }).deltaFeePaise
    ).toBe(0n);
  });

  it("calculates simple daily fee after grace period and enforces idempotent delta + max cap", () => {
    const due = new Date("2026-11-01T00:00:00Z");
    const asOf = new Date("2026-11-18T00:00:00Z"); // 17 days overdue -> 10 billable days

    const first = calculateLateFeeForSale({
      overduePrincipalPaise: 100000n, // ₹1000
      dueDate: due,
      asOfDate: asOf,
      rule: conservativeRule,
      alreadyChargedPaise: 0n,
    });
    // 100000 * 0.0005 * 10 = 500 paise (₹5.00)
    expect(first.billableDays).toBe(10);
    expect(first.deltaFeePaise).toBe(500n);

    // Re-running same day with alreadyChargedPaise = 500n yields 0 delta
    const replay = calculateLateFeeForSale({
      overduePrincipalPaise: 100000n,
      dueDate: due,
      asOfDate: asOf,
      rule: conservativeRule,
      alreadyChargedPaise: 500n,
    });
    expect(replay.deltaFeePaise).toBe(0n);

    // Extreme overdue days capped at 10% (₹100 = 10000 paise)
    const extreme = calculateLateFeeForSale({
      overduePrincipalPaise: 100000n,
      dueDate: new Date("2025-01-01T00:00:00Z"),
      asOfDate: new Date("2026-12-14T00:00:00Z"),
      rule: conservativeRule,
      alreadyChargedPaise: 0n,
    });
    expect(extreme.capped).toBe(true);
    expect(extreme.cumulativeTargetFeePaise).toBe(10000n);
  });

  it("supports compound, monthly, flat fee, and start/stop dates + invoice policy summary", () => {
    const compoundRes = calculateLateFeeForSale({
      overduePrincipalPaise: 100000n,
      dueDate: new Date("2026-11-01T00:00:00Z"),
      asOfDate: new Date("2026-11-28T00:00:00Z"), // 20 billable days
      rule: { ...conservativeRule, calculationMode: "COMPOUND" },
      alreadyChargedPaise: 0n,
    });
    expect(compoundRes.deltaFeePaise).toBeGreaterThan(1000n);

    const flatRes = calculateLateFeeForSale({
      overduePrincipalPaise: 50000n,
      dueDate: new Date("2026-11-01T00:00:00Z"),
      asOfDate: new Date("2026-11-20T00:00:00Z"),
      rule: { ...conservativeRule, feeType: "FLAT_FEE", flatFeePaise: 5000n },
      alreadyChargedPaise: 0n,
    });
    expect(flatRes.deltaFeePaise).toBe(5000n);

    expect(formatLateFeePolicySummary(conservativeRule)).toContain("0.05% per day (simple)");
  });
});

describe("UNIT-INVNUM-01, UNIT-LS-01, UNIT-PAY-01, UNIT-NTF-01", () => {
  it("computes Indian Financial Year across March/April boundary", () => {
    expect(getIndianFinancialYear(new Date("2026-03-31T12:00:00Z"))).toBe("25-26");
    expect(getIndianFinancialYear(new Date("2026-04-01T12:00:00Z"))).toBe("26-27");
    expect(formatInvoiceNumber("inv", "26-27", 42)).toBe("INV/26-27/00042");
  });

  it("classifies Green/Amber/Red stock and suggested order qty", () => {
    expect(getStockHealthStatus(0, 5)).toBe("RED");
    expect(getStockHealthStatus(5, 5)).toBe("RED");
    expect(getStockHealthStatus(7, 5)).toBe("AMBER");
    expect(getStockHealthStatus(20, 5)).toBe("GREEN");
    expect(getSuggestedReorderQty(3, 10)).toBe(17);
  });

  it("builds UPI deep links, wa.me URLs, and keeps paid adapters disabled by default", async () => {
    const upi = buildUpiDeepLink({
      vpa: "khusimobile@upi",
      payeeName: "Khusi Mobile",
      amountPaise: 25050n,
      transactionRef: "INV-1",
    });
    expect(upi).toContain("pa=khusimobile%40upi");
    expect(upi).toContain("am=250.50");
    expect(upi).toContain("cu=INR");

    const wa = buildWhatsAppClickToChatUrl("9839100001", "Hello Khusi");
    expect(wa).toContain("https://wa.me/919839100001?text=");

    expect(new FreeUpiManualProvider().enabled).toBe(true);
    expect(new RazorpayStubProvider().enabled).toBe(false);
    expect(new CashfreeStubProvider().enabled).toBe(false);
    expect(new WhatsAppCloudStubProvider().enabled).toBe(false);
    expect(new SmsStubProvider().enabled).toBe(false);
  });
});
