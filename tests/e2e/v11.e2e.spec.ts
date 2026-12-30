import { test, expect } from "@playwright/test";

test.describe("v1.1 Upgrade Features E2E Verification", () => {
  test("E2E-V11-01: Multi-branch creation, atomic stock transfer, adapter status & Tally XML export", async ({
    page,
    baseURL,
  }) => {
    const url = baseURL || "http://127.0.0.1:3000";

    await page.goto(`${url}/login`);
    await page.fill("#email", "owner@khusishop.local");
    await page.fill("#password", "KhusiOwner@2026");
    await page.click('button[type="submit"]');
    await page.waitForURL("**/dashboard");

    // 1. Admin -> Multi-Branch & Transfers
    await page.goto(`${url}/admin`);
    await page.getByRole("button", { name: /Multi-Branch & Transfers/i }).click();
    const branchCode = `B${Date.now().toString().slice(-4)}`;
    await page.fill('input[placeholder*="Branch Code"]', branchCode);
    await page.fill('input[placeholder="Branch Name"]', `Khusi Branch ${branchCode}`);
    await page.fill('input[placeholder="Phone"]', "9839001122");
    await page.fill('input[placeholder="Address"]', "Alambagh, Lucknow");
    await page.getByRole("button", { name: /Create Branch/i }).click();
    await expect(page.getByText(new RegExp(`Branch ${branchCode} created`, "i"))).toBeVisible();

    // Select destination branch and transfer 1 unit
    const toSelect = page.getByLabel("To Branch");
    const targetOpt = await toSelect.locator("option", { hasText: branchCode }).getAttribute("value");
    if (targetOpt) {
      await toSelect.selectOption(targetOpt);
    }
    await page.getByRole("button", { name: /Transfer Stock Atomically/i }).click();
    await expect(page.getByText(/TRF-MAIN-/i).first()).toBeVisible();

    // 2. Adapters Tab
    await page.getByRole("button", { name: /Integrations & Adapters/i }).click();
    await expect(page.getByText("Free UPI QR & Manual Verify")).toBeVisible();
    await expect(page.getByText("WhatsApp Business Cloud API")).toBeVisible();
    await expect(page.getByText("GST IRP e-Invoice (NIC / GSP)")).toBeVisible();

    // 3. Tally XML & GSTR-1 JSON Export + v1.2 Consolidated & Forecast Reports
    await page.goto(`${url}/reports`);
    const tallyHref = await page.getByRole("link", { name: /Export Tally XML/i }).getAttribute("href");
    expect(tallyHref).toBeTruthy();
    const tallyRes = await page.request.get(`${url}${tallyHref}`);
    expect(tallyRes.status()).toBe(200);
    expect(tallyRes.headers()["content-type"]).toContain("application/xml");
    const xmlBody = await tallyRes.text();
    expect(xmlBody).toContain("<ENVELOPE>");
    expect(xmlBody).toContain("<VOUCHERTYPENAME>Sales</VOUCHERTYPENAME>");

    const gstr1Href = await page.getByRole("link", { name: /Export GSTR-1/i }).getAttribute("href");
    expect(gstr1Href).toBeTruthy();
    const gstr1Res = await page.request.get(`${url}${gstr1Href}`);
    expect(gstr1Res.status()).toBe(200);
    const gstr1Json = await gstr1Res.json();
    expect(gstr1Json.version).toBe("GST3.1.6");
    expect(Array.isArray(gstr1Json.b2cs)).toBe(true);
    expect(Array.isArray(gstr1Json.hsn.data)).toBe(true);

    await page.getByRole("button", { name: /90-Day Forecast & Reorder/i }).click();
    await expect(page.getByText(/Predictive Demand Forecast/i)).toBeVisible();

    await page.getByRole("button", { name: /Multi-Branch Consolidation/i }).click();
    await expect(page.getByText(/Branch-Wise P&L, Stock & Dues Comparison/i)).toBeVisible();

    // 4. e-Invoice v1.1 JSON download & disabled-by-default IRP submission guard
    const salesRes = await page.request.get(`${url}/api/sales?pageSize=1`);
    const salesJson = await salesRes.json();
    const firstSaleId = salesJson.data[0].id as string;
    const einvGet = await page.request.get(`${url}/api/sales/${firstSaleId}/einvoice?download=1`);
    expect(einvGet.status()).toBe(200);
    const einvPayload = await einvGet.json();
    expect(einvPayload.Version).toBe("1.1");

    const einvPost = await page.request.post(`${url}/api/sales/${firstSaleId}/einvoice`);
    expect(einvPost.status()).toBe(501);

    // 5. v1.3: 80mm Thermal Receipt PDF, E-Way Bill JSON, Camera Modal & Recent Bills Reprint
    const thermalRes = await page.request.get(`${url}/api/sales/${firstSaleId}/receipt`);
    expect(thermalRes.status()).toBe(200);
    expect(thermalRes.headers()["content-type"]).toContain("application/pdf");

    const ewayRes = await page.request.get(`${url}/api/sales/${firstSaleId}/eway-bill?vehicleNo=UP32AB1234`);
    expect(ewayRes.status()).toBe(200);
    const ewayJson = await ewayRes.json();
    expect(ewayJson.version).toBe("1.0.0823");
    expect(ewayJson.billLists[0].vehicleNo).toBe("UP32AB1234");

    await page.goto(`${url}/billing`);
    await page.getByRole("button", { name: /Recent Bills \/ Reprint/i }).click();
    await expect(page.getByText(/Recent Invoices & Quick Reprint/i)).toBeVisible();
    await page.getByLabel("Close recent bills").click();

    await page.getByRole("button", { name: /Camera/i }).click();
    await expect(page.getByText(/Camera Barcode Scanner/i)).toBeVisible();
    await page.fill('input[aria-label="Manual barcode fallback"]', "KH-");
    await page.getByRole("button", { name: /Lookup/i }).click();

    // 6. v1.4: Supplier Payable Khata payment + Daily Cashbook & Shop Expenses
    await page.goto(`${url}/purchases`);
    await page.getByRole("button", { name: /Supplier Khata & Payables/i }).click();
    await expect(page.getByText(/Total Distributor Payable/i)).toBeVisible();
    await page.fill('input[placeholder="Amount (Rs.)"]', "100");
    await page.fill('input[placeholder="UTR / Ref #"]', `UTR-${Date.now().toString().slice(-5)}`);
    await page.getByRole("button", { name: /Pay Supplier/i }).click();
    await expect(page.getByText(/Supplier payment recorded/i)).toBeVisible();

    await page.goto(`${url}/reports`);
    await page.getByRole("button", { name: /Cashbook & Expenses/i }).click();
    await expect(page.getByText(/Net Cash Drawer/i)).toBeVisible();
    await page.fill('input[placeholder="Amount (Rs.)"]', "50");
    await page.fill('input[placeholder*="Shop Electricity Bill"]', "E2E Courier Expense");
    await page.getByRole("button", { name: /Record Expense/i }).click();
    await expect(page.getByText(/E2E Courier Expense/i).first()).toBeVisible();

    // 7. v1.5: Save Estimate / Quotation -> Estimate PDF -> 1-Click Convert to Bill + Warranty Claim
    await page.goto(`${url}/billing`);
    await page.getByRole("button", { name: /KH-/ }).first().click();
    await page.getByRole("button", { name: /Save as Estimate \/ Quotation/i }).click();
    await expect(page.getByText(/saved without deducting stock/i)).toBeVisible();

    const estPdfHref = await page.getByRole("link", { name: /Estimate PDF/i }).getAttribute("href");
    expect(estPdfHref).toBeTruthy();
    const estPdfRes = await page.request.get(`${url}${estPdfHref}`);
    expect(estPdfRes.status()).toBe(200);
    expect(estPdfRes.headers()["content-type"]).toContain("application/pdf");

    await page.getByRole("button", { name: /Estimates \/ Quotes/i }).click();
    await page.getByRole("button", { name: /Convert to Bill/i }).first().click();
    await expect(page.getByText(/Invoice INV\//i)).toBeVisible();
    await page.getByRole("button", { name: /Start Next Bill/i }).click();

    await page.goto(`${url}/returns`);
    await page.getByRole("button", { name: /Warranty & IMEI Claims/i }).click();
    await page.fill('input[placeholder*="Serial / IMEI"]', "SN-E2E-123");
    await page.fill('input[placeholder*="Issue description"]', "E2E Charger Warranty Test");
    await page.getByRole("button", { name: /Register Warranty Claim/i }).click();
    await expect(page.getByText(/E2E Charger Warranty Test/i).first()).toBeVisible();

    // Vercel cron endpoint rejects unauthenticated calls cleanly
    const cronRes = await page.request.get(`${url}/api/cron/late-fees`);
    expect([401, 503]).toContain(cronRes.status());
  });
});
