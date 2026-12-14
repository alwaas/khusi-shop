import { describe, it, expect } from "vitest";
import { computeLineGst } from "@/lib/gst";
import { formatDate, formatDateTime, inr, paiseToRupeesInput } from "@/lib/format";
import {
  generateBarcodeLabelsPdf,
  generateInvoicePdf,
  generateLedgerPdf,
  generatePurchaseListPdf,
  generateThermalReceiptPdf,
} from "@/server/pdf/generators";
import { DEFAULT_ROLE_PERMISSIONS, hasPermission, PERMISSIONS, requirePermission, resolvePermissions } from "@/server/rbac";

describe("UNIT-COVERAGE-01: Edge Cases, PDF Generators, Formatters & RBAC", () => {
  it("handles 0% GST and invalid GST input guards", () => {
    const zeroGst = computeLineGst({
      unitPricePaise: 10000n,
      quantity: 2,
      gstPercent: 0,
      taxInclusive: false,
      isInterState: false,
    });
    expect(zeroGst.lineTotalPaise).toBe(20000n);
    expect(zeroGst.totalTaxPaise).toBe(0n);

    expect(() =>
      computeLineGst({
        unitPricePaise: 10000n,
        quantity: 0,
        gstPercent: 18,
        taxInclusive: false,
        isInterState: false,
      })
    ).toThrow();

    expect(() =>
      computeLineGst({
        unitPricePaise: 10000n,
        quantity: 1,
        discountPaise: 20000n,
        gstPercent: 18,
        taxInclusive: false,
        isInterState: false,
      })
    ).toThrow();
  });

  it("formats client currency and dates cleanly", () => {
    expect(inr(null)).toBe("₹0.00");
    expect(inr(125050)).toBe("₹1,250.50");
    expect(paiseToRupeesInput(125050)).toBe("1250.50");
    expect(formatDate("2026-12-14T10:00:00Z")).toContain("2026");
    expect(formatDate(null)).toBe("-");
    expect(formatDateTime("2026-12-14T10:00:00Z")).toContain("2026");
  });

  it("resolves RBAC permissions with custom grants/revokes and blocks unauthorized actions", () => {
    const perms = resolvePermissions("STAFF", DEFAULT_ROLE_PERMISSIONS.STAFF, {
      grant: [PERMISSIONS.ADJUST_STOCK],
      revoke: [PERMISSIONS.SEND_NOTIFICATIONS],
    });
    expect(perms).toContain(PERMISSIONS.ADJUST_STOCK);
    expect(perms).not.toContain(PERMISSIONS.SEND_NOTIFICATIONS);

    const staffUser = {
      id: "u1",
      branchId: "b1",
      roleCode: "STAFF" as const,
      customerId: null,
      name: "Staff",
      email: "s@local",
      permissions: perms,
    };
    expect(hasPermission(staffUser, PERMISSIONS.CREATE_SALE)).toBe(true);
    expect(() => requirePermission(staffUser, PERMISSIONS.VIEW_PROFIT)).toThrow();
  });

  it("generates valid PDF binaries for Invoices, Ledgers, Purchase Lists & Barcode Labels", async () => {
    const invPdf = await generateInvoicePdf({
      shopName: "Khusi Mobile Accessories",
      shopAddress: "Lucknow",
      shopPhone: "9876543210",
      shopGstin: "09AABCK1234F1Z5",
      upiVpa: "khusimobile@upi",
      upiPayeeName: "Khusi Mobile",
      invoiceNumber: "INV/26-27/00001",
      createdAt: new Date("2026-12-14T00:00:00Z"),
      dueDate: new Date("2026-12-29T00:00:00Z"),
      customerName: "Suresh Telecom",
      customerPhone: "9839100001",
      customerGstin: null,
      customerAddress: "Indra Market",
      pricingTier: "WHOLESALE",
      isInterState: false,
      items: [
        {
          itemNameSnapshot: "11D Tempered Glass",
          skuSnapshot: "KH-1001",
          hsnSnapshot: "70071900",
          quantity: 5,
          unitPricePaise: 5500n,
          taxablePaise: 27500n,
          gstPercent: 18,
          cgstPaise: 2475n,
          sgstPaise: 2475n,
          igstPaise: 0n,
          lineTotalPaise: 32450n,
        },
      ],
      subtotalPaise: 27500n,
      discountPaise: 0n,
      taxablePaise: 27500n,
      cgstPaise: 2475n,
      sgstPaise: 2475n,
      igstPaise: 0n,
      grandTotalPaise: 32450n,
      paidPaise: 10000n,
      duePaise: 22450n,
      lateFeePolicyMsg: "Late fee: 0.05% per day (simple) after 7-day grace period.",
      footerNote: "Thank you!",
    });
    expect(Buffer.from(invPdf).toString("ascii", 0, 5)).toBe("%PDF-");

    const ledgerPdf = await generateLedgerPdf({
      shopName: "Khusi Mobile",
      customerName: "Suresh Telecom",
      customerPhone: "9839100001",
      openingBalancePaise: 0n,
      currentBalancePaise: 22450n,
      entries: [
        {
          createdAt: new Date("2026-12-14T00:00:00Z"),
          entryType: "SALE_INVOICE",
          description: "Invoice INV/26-27/00001",
          debitPaise: 32450n,
          creditPaise: 0n,
          balanceAfterPaise: 32450n,
        },
      ],
    });
    expect(Buffer.from(ledgerPdf).toString("ascii", 0, 5)).toBe("%PDF-");

    const purListPdf = await generatePurchaseListPdf({
      shopName: "Khusi Mobile",
      items: [
        {
          sku: "KH-1001",
          itemName: "11D Glass",
          variantName: "Clear",
          supplierName: "Gaffar Hub",
          stockQty: 2,
          reorderLevel: 10,
          suggestedOrderQty: 18,
        },
      ],
    });
    expect(Buffer.from(purListPdf).toString("ascii", 0, 5)).toBe("%PDF-");

    const labelsPdf = await generateBarcodeLabelsPdf([
      {
        sku: "KH-1001",
        barcode: "89010001001",
        title: "11D Glass",
        retailPricePaise: 15000n,
      },
    ]);
    expect(Buffer.from(labelsPdf).toString("ascii", 0, 5)).toBe("%PDF-");

    const receiptPdf = await generateThermalReceiptPdf({
      shopName: "Khusi Mobile",
      shopAddress: "Naka Hindola, Lucknow",
      shopPhone: "9839011223",
      shopGstin: "09AABCK1234A1Z5",
      upiVpa: "khusi@upi",
      invoiceNumber: "INV/26-27/00001",
      createdAt: new Date("2026-12-14T00:00:00Z"),
      customerName: "Walk-in Cash Customer",
      customerPhone: "0000000000",
      isInterState: false,
      items: [
        { itemNameSnapshot: "11D Glass", quantity: 2, unitPricePaise: 15000n, lineTotalPaise: 30000n },
      ],
      taxablePaise: 25424n,
      cgstPaise: 2288n,
      sgstPaise: 2288n,
      igstPaise: 0n,
      grandTotalPaise: 30000n,
      paidPaise: 30000n,
      duePaise: 0n,
      footerNote: "Visit again!",
    });
    expect(Buffer.from(receiptPdf).toString("ascii", 0, 5)).toBe("%PDF-");
  });
});
