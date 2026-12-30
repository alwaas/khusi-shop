import { describe, expect, it } from "vitest";
import { computeQuotationTotals } from "@/server/services/quotation.service";
import { computeWarrantyEligibility } from "@/server/services/warranty.service";
import { generateQuotationPdf } from "@/server/pdf/generators";

describe("UNIT-V15-01: Quotations / Estimates Calculation & Proforma PDF", () => {
  it("computes intra-state CGST/SGST, inter-state IGST, invoice discounts & invalid guards cleanly", () => {
    const intra = computeQuotationTotals(
      [
        {
          variantId: "v1",
          itemNameSnapshot: "20W PD Charger",
          skuSnapshot: "CHG-20W",
          hsnSnapshot: "8504",
          quantity: 2,
          unitPricePaise: 50000n,
          discountPaise: 0n,
          gstPercent: 18,
          taxInclusive: false,
        },
      ],
      false,
      5000n
    );

    expect(intra.subtotalPaise).toBe(100000n);
    expect(intra.taxablePaise).toBe(100000n);
    expect(intra.cgstPaise).toBe(9000n);
    expect(intra.sgstPaise).toBe(9000n);
    expect(intra.igstPaise).toBe(0n);
    expect(intra.discountPaise).toBe(5000n);
    expect(intra.grandTotalPaise).toBe(113000n);

    const inter = computeQuotationTotals(
      [
        {
          variantId: "v2",
          itemNameSnapshot: "USB-C Cable",
          skuSnapshot: "CBL-01",
          hsnSnapshot: "8544",
          quantity: 1,
          unitPricePaise: 11800n,
          discountPaise: 0n,
          gstPercent: 18,
          taxInclusive: true,
        },
      ],
      true
    );

    expect(inter.taxablePaise).toBe(10000n);
    expect(inter.igstPaise).toBe(1800n);
    expect(inter.cgstPaise).toBe(0n);
    expect(inter.grandTotalPaise).toBe(11800n);

    expect(() => computeQuotationTotals([], false)).toThrow(/At least one item/);
    expect(() =>
      computeQuotationTotals(
        [
          {
            variantId: "v1",
            itemNameSnapshot: "Item",
            skuSnapshot: "SKU1",
            hsnSnapshot: "8517",
            quantity: 1,
            unitPricePaise: 1000n,
            discountPaise: 0n,
            gstPercent: 0,
            taxInclusive: false,
          },
        ],
        false,
        5000n
      )
    ).toThrow(/exceeds quotation grand total/);
  });

  it("generates a valid Proforma Quotation PDF binary", async () => {
    const pdf = await generateQuotationPdf({
      shopName: "Khusi Mobile Accessories Shop",
      shopAddress: "Lucknow",
      shopPhone: "9839011223",
      shopGstin: "09AABCK1234A1Z5",
      quoteNumber: "QT/26-27/0001",
      createdAt: new Date("2026-12-30T00:00:00Z"),
      validUntil: new Date("2027-01-06T00:00:00Z"),
      customerName: "Suresh Telecom",
      customerPhone: "9839000001",
      pricingTier: "WHOLESALE",
      isInterState: false,
      items: [
        {
          itemNameSnapshot: "20W PD Charger",
          skuSnapshot: "CHG-20W",
          hsnSnapshot: "8504",
          quantity: 10,
          unitPricePaise: 45000n,
          taxablePaise: 450000n,
          gstPercent: 18,
          lineTotalPaise: 531000n,
        },
      ],
      taxablePaise: 450000n,
      discountPaise: 0n,
      cgstPaise: 40500n,
      sgstPaise: 40500n,
      igstPaise: 0n,
      grandTotalPaise: 531000n,
      notes: "Prices valid for 7 days",
    });
    expect(Buffer.from(pdf).toString("ascii", 0, 5)).toBe("%PDF-");
  });
});

describe("UNIT-V15-02: Warranty & Serial Eligibility Calculator", () => {
  it("evaluates active, expired, and zero-warranty eligibility cleanly", () => {
    const purchase = new Date("2026-06-01T00:00:00Z");

    const active = computeWarrantyEligibility(purchase, 12, new Date("2026-12-30T00:00:00Z"));
    expect(active.hasWarranty).toBe(true);
    expect(active.inWarranty).toBe(true);
    expect(active.daysRemaining).toBeGreaterThan(140);

    const expired = computeWarrantyEligibility(purchase, 6, new Date("2026-12-30T00:00:00Z"));
    expect(expired.hasWarranty).toBe(true);
    expect(expired.inWarranty).toBe(false);
    expect(expired.daysRemaining).toBe(0);

    const none = computeWarrantyEligibility(purchase, 0, new Date("2026-12-30T00:00:00Z"));
    expect(none.hasWarranty).toBe(false);
    expect(none.expiryDate).toBeNull();
    expect(none.inWarranty).toBe(false);
  });
});
