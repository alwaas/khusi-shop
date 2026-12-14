import { describe, expect, it } from "vitest";
import { computeDemandForecast } from "@/server/services/forecast.service";
import {
  buildEwayBillJson,
  buildGstr1Json,
  buildNicEinvoiceJson,
  getEinvoiceAdapterStatus,
  submitToNicIrp,
} from "@/server/services/gst-filing.service";

describe("UNIT-V12-01: 90-Day Predictive Demand Forecast Engine", () => {
  it("computes velocity, days left, reorder quantity, urgency, and omits cost when unauthorized", () => {
    const rows = computeDemandForecast(
      [
        {
          variantId: "v1",
          sku: "FAST-1",
          name: "Tempered Glass 11D",
          brand: "GorillaX",
          supplierName: "Delhi Mobile Hub",
          stockQty: 5,
          reorderLevel: 10,
          soldInWindow: 90,
          unitCostPaise: 2500n,
        },
        {
          variantId: "v2",
          sku: "DEAD-1",
          name: "Old MicroUSB Cable",
          brand: "Local",
          supplierName: "Lucknow Wholesale",
          stockQty: 40,
          reorderLevel: 5,
          soldInWindow: 0,
          unitCostPaise: 3000n,
        },
      ],
      90,
      30,
      false
    );

    expect(rows[0]!.sku).toBe("FAST-1");
    expect(rows[0]!.dailyVelocity).toBe(1);
    expect(rows[0]!.daysOfStockLeft).toBe(5);
    expect(rows[0]!.projected30DayDemand).toBe(30);
    expect(rows[0]!.suggestedReorderQty).toBe(25);
    expect(rows[0]!.urgency).toBe("CRITICAL");
    expect(rows[0]!.estimatedReorderCostPaise).toBeUndefined();

    expect(rows[1]!.sku).toBe("DEAD-1");
    expect(rows[1]!.daysOfStockLeft).toBeNull();
    expect(rows[1]!.urgency).toBe("NO_DEMAND");
    expect(rows[1]!.suggestedReorderQty).toBe(0);
  });

  it("includes reorder cost only when explicitly authorized", () => {
    const rows = computeDemandForecast(
      [
        {
          variantId: "v1",
          sku: "FAST-1",
          name: "Fast Charger",
          brand: "Anker",
          supplierName: "Sup A",
          stockQty: 0,
          reorderLevel: 5,
          soldInWindow: 45,
          unitCostPaise: 10000n,
        },
      ],
      90,
      30,
      true
    );

    expect(rows[0]!.projected30DayDemand).toBe(15);
    expect(rows[0]!.suggestedReorderQty).toBe(15);
    expect(rows[0]!.estimatedReorderCostPaise).toBe(150000n);
  });
});

describe("UNIT-V12-02: GSTR-1 JSON, NIC e-Invoice v1.1 & Disabled Adapter Guard", () => {
  const sampleSales = [
    {
      id: "s1",
      invoiceNumber: "INV/26-27/0001",
      createdAt: new Date("2026-12-10T10:00:00Z"),
      isInterState: false,
      taxablePaise: 100000n,
      cgstPaise: 9000n,
      sgstPaise: 9000n,
      igstPaise: 0n,
      grandTotalPaise: 118000n,
      discountPaise: 0n,
      customerName: "Suresh Telecom",
      customerPhone: "9839000001",
      customerGstin: "09AABCS1234F1Z5",
      customerStateCode: "09",
      customerAddress: "Hazratganj, Lucknow",
      items: [
        {
          hsnSnapshot: "8504",
          quantity: 2,
          taxablePaise: 100000n,
          gstPercent: 18,
          cgstPaise: 9000n,
          sgstPaise: 9000n,
          igstPaise: 0n,
          lineTotalPaise: 118000n,
          itemNameSnapshot: "20W PD Adapter",
          unitPricePaise: 50000n,
          discountPaise: 0n,
        },
      ],
    },
    {
      id: "s2",
      invoiceNumber: "INV/26-27/0002",
      createdAt: new Date("2026-12-11T10:00:00Z"),
      isInterState: true,
      taxablePaise: 50000n,
      cgstPaise: 0n,
      sgstPaise: 0n,
      igstPaise: 9000n,
      grandTotalPaise: 59000n,
      discountPaise: 0n,
      customerName: "Walk-in Cash Customer",
      customerPhone: "0000000000",
      customerGstin: null,
      customerStateCode: "07",
      customerAddress: null,
      items: [
        {
          hsnSnapshot: "8517",
          quantity: 5,
          taxablePaise: 50000n,
          gstPercent: 18,
          cgstPaise: 0n,
          sgstPaise: 0n,
          igstPaise: 9000n,
          lineTotalPaise: 59000n,
          itemNameSnapshot: "11D Tempered Glass",
          unitPricePaise: 10000n,
          discountPaise: 0n,
        },
      ],
    },
  ];

  it("builds valid GSTR-1 JSON with exact B2B, B2CS and HSN totals", () => {
    const gstr1 = buildGstr1Json({
      sellerGstin: "09AABCK1234A1Z5",
      sellerStateCode: "09",
      periodTo: new Date("2026-12-14T00:00:00Z"),
      sales: sampleSales,
    });

    expect(gstr1.fp).toBe("122026");
    expect(gstr1.b2b).toHaveLength(1);
    expect(gstr1.b2b[0]!.ctin).toBe("09AABCS1234F1Z5");
    expect(gstr1.b2b[0]!.inv[0]!.val).toBe(1180);
    expect(gstr1.b2cs).toHaveLength(1);
    expect(gstr1.b2cs[0]!.sply_ty).toBe("INTER");
    expect(gstr1.b2cs[0]!.iamt).toBe(90);
    expect(gstr1.hsn.data).toHaveLength(2);
  });

  it("builds NIC e-Invoice v1.1 payload and blocks submission when disabled", async () => {
    const payload = buildNicEinvoiceJson(
      {
        shopName: "Khusi Mobile Accessories Shop",
        shopGstin: "09AABCK1234A1Z5",
        shopAddress: "Lucknow",
        shopPhone: "9839011223",
        stateCode: "09",
      },
      sampleSales[0]!
    );

    expect(payload.Version).toBe("1.1");
    expect(payload.TranDtls.SupTyp).toBe("B2B");
    expect(payload.DocDtls.No).toBe("INV/26-27/0001");
    expect(payload.ValDtls.TotInvVal).toBe(1180);

    delete process.env.NIC_EINVOICE_CLIENT_ID;
    delete process.env.NIC_EINVOICE_CLIENT_SECRET;
    expect(getEinvoiceAdapterStatus().enabled).toBe(false);
    await expect(submitToNicIrp(payload)).rejects.toThrow(/disabled/i);

    const eway = buildEwayBillJson({
      seller: {
        shopName: "Khusi Mobile Accessories Shop",
        shopGstin: "09AABCK1234A1Z5",
        shopAddress: "Lucknow",
        shopPhone: "9839011223",
        stateCode: "09",
      },
      sale: sampleSales[0]!,
      vehicleNo: "UP32AB1234",
      distanceKm: 45,
    });
    expect(eway.version).toBe("1.0.0823");
    expect(eway.billLists[0]!.vehicleNo).toBe("UP32AB1234");
    expect(eway.billLists[0]!.transDistance).toBe("45");
    expect(eway.billLists[0]!.totInvValue).toBe(1180);
  });
});
