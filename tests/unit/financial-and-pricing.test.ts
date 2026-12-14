import { describe, it, expect } from "vitest";
import {
  bpsOfPaise,
  formatINR,
  paiseToJsonNumber,
  paiseToRupeesString,
  percentOfPaise,
  rupeesToPaise,
} from "@/lib/money";
import { computeLineGst } from "@/lib/gst";
import { resolveVariantUnitPrice } from "@/lib/pricing";

describe("UNIT-MONEY-01: Integer Paise & Decimal Precision", () => {
  it("converts rupees to paise without floating point drift", () => {
    expect(rupeesToPaise("19.99")).toBe(1999n);
    expect(rupeesToPaise(0.1 + 0.2)).toBe(30n);
    expect(rupeesToPaise("1250.555")).toBe(125056n); // ROUND_HALF_UP
  });

  it("formats Indian Rupee numbering cleanly", () => {
    expect(paiseToRupeesString(125050n)).toBe("1250.50");
    expect(formatINR(125050n)).toBe("₹1,250.50");
    expect(formatINR(123456789n)).toBe("₹12,34,567.89");
    expect(formatINR(-5005n)).toBe("-₹50.05");
  });

  it("computes percentages and basis points with ROUND_HALF_UP", () => {
    expect(percentOfPaise(10000n, 18)).toBe(1800n);
    expect(bpsOfPaise(100000n, 5)).toBe(50n); // 0.05% of ₹1000 = ₹0.50
    expect(paiseToJsonNumber(99999n)).toBe(99999);
  });
});

describe("UNIT-GST-01: GST Breakup & Invariants", () => {
  it("computes intra-state CGST + SGST (exclusive) with exact sum invariant", () => {
    const res = computeLineGst({
      unitPricePaise: 15000n, // ₹150
      quantity: 3,
      discountPaise: 5000n, // ₹50 discount
      gstPercent: 18,
      taxInclusive: false,
      isInterState: false,
    });
    expect(res.grossPaise).toBe(45000n);
    expect(res.taxablePaise).toBe(40000n);
    expect(res.totalTaxPaise).toBe(7200n);
    expect(res.cgstPaise).toBe(3600n);
    expect(res.sgstPaise).toBe(3600n);
    expect(res.igstPaise).toBe(0n);
    expect(res.lineTotalPaise).toBe(47200n);
    expect(res.taxablePaise + res.cgstPaise + res.sgstPaise + res.igstPaise).toBe(
      res.lineTotalPaise
    );
  });

  it("handles odd-paise tax split so CGST + SGST equals totalTaxPaise", () => {
    const res = computeLineGst({
      unitPricePaise: 105n,
      quantity: 1,
      gstPercent: 18,
      taxInclusive: false,
      isInterState: false,
    });
    expect(res.cgstPaise + res.sgstPaise).toBe(res.totalTaxPaise);
    expect(res.taxablePaise + res.cgstPaise + res.sgstPaise).toBe(res.lineTotalPaise);
  });

  it("computes inter-state IGST and tax-inclusive reverse GST accurately", () => {
    const res = computeLineGst({
      unitPricePaise: 11800n, // ₹118 inclusive of 18% GST
      quantity: 2,
      gstPercent: 18,
      taxInclusive: true,
      isInterState: true,
    });
    expect(res.lineTotalPaise).toBe(23600n);
    expect(res.taxablePaise).toBe(20000n);
    expect(res.igstPaise).toBe(3600n);
    expect(res.cgstPaise).toBe(0n);
    expect(res.sgstPaise).toBe(0n);
  });
});

describe("UNIT-BIL-01: Pricing Tier & Bulk Threshold Resolution", () => {
  const variant = {
    retailPricePaise: 15000n,
    wholesalePricePaise: 7000n,
    bulkPricePaise: 5500n,
    bulkMinQty: 10,
  };

  it("resolves retail, wholesale, bulk threshold, and customer-specific prices", () => {
    expect(
      resolveVariantUnitPrice({ variant, customerTier: "RETAIL", quantity: 2 })
    ).toEqual({ unitPricePaise: 15000n, appliedTier: "RETAIL" });

    expect(
      resolveVariantUnitPrice({ variant, customerTier: "WHOLESALE", quantity: 5 })
    ).toEqual({ unitPricePaise: 7000n, appliedTier: "WHOLESALE" });

    // Quantity >= bulkMinQty automatically applies bulk price
    expect(
      resolveVariantUnitPrice({ variant, customerTier: "WHOLESALE", quantity: 10 })
    ).toEqual({ unitPricePaise: 5500n, appliedTier: "BULK" });

    // Customer-specific override wins over everything
    expect(
      resolveVariantUnitPrice({
        variant,
        customerTier: "RETAIL",
        quantity: 12,
        customPricePaise: 5000n,
      })
    ).toEqual({ unitPricePaise: 5000n, appliedTier: "CUSTOMER_SPECIFIC" });
  });
});
