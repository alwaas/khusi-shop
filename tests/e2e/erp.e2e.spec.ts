import { test, expect } from "@playwright/test";

test.describe("Khusi ERP Critical End-to-End Workflows", () => {
  test("E2E-CORE-01: Full owner workflow + 2-session realtime stock sync + billing + ledger + PDF + late fee", async ({
    browser,
    baseURL,
  }) => {
    const url = baseURL || "http://127.0.0.1:3000";

    // Session 1: Owner
    const ownerCtx = await browser.newContext();
    const ownerPage = await ownerCtx.newPage();

    // Session 2: Staff watching Inventory
    const staffCtx = await browser.newContext();
    const staffPage = await staffCtx.newPage();

    // 1. Login Owner
    await ownerPage.goto(`${url}/login`);
    await ownerPage.fill("#email", "owner@khusishop.local");
    await ownerPage.fill("#password", "KhusiOwner@2026");
    await ownerPage.click('button[type="submit"]');
    await ownerPage.waitForURL("**/dashboard");
    await expect(ownerPage.getByText("Shop Dashboard")).toBeVisible();

    // 2. Login Staff on Session 2 & open Inventory
    await staffPage.goto(`${url}/login`);
    await staffPage.fill("#email", "staff@khusishop.local");
    await staffPage.fill("#password", "KhusiStaff@2026");
    await staffPage.click('button[type="submit"]');
    await staffPage.waitForURL("**/dashboard");
    await staffPage.goto(`${url}/inventory`);
    await expect(staffPage.getByText("Inventory & Stock Ledger")).toBeVisible();

    // 3. Owner creates a brand-new product variant
    const uniqueSku = `E2E-${Date.now().toString().slice(-6)}`;
    await ownerPage.goto(`${url}/inventory`);
    await ownerPage.getByRole("button", { name: /Add Product/i }).click();
    await ownerPage.fill('input[placeholder="Product Name (e.g. 11D Glass)"]', "E2E Super Glass");
    await ownerPage.fill('input[placeholder="SKU (e.g. KH-2001)"]', uniqueSku);
    await ownerPage.fill('input[placeholder="Opening Stock Qty"]', "20");
    await ownerPage.click('button[type="submit"]');
    await expect(ownerPage.getByText(uniqueSku, { exact: true })).toBeVisible();

    // Search the new SKU on Staff session so stock=20 is visible
    await staffPage.fill('input[placeholder*="Search SKU"]', uniqueSku);
    await expect(staffPage.getByText(uniqueSku, { exact: true })).toBeVisible();
    await expect(staffPage.locator("tr", { hasText: uniqueSku }).getByText("20", { exact: true })).toBeVisible();

    // 4. Owner imports stock via CSV on /purchases
    await ownerPage.goto(`${url}/purchases`);
    await ownerPage.getByRole("button", { name: /Excel \/ CSV Bulk Import/i }).click();
    const csvContent =
      "sku,productName,retailPrice,quantity\n" + `${uniqueSku},E2E Super Glass,199,5\n`;
    await ownerPage.setInputFiles('input[type="file"]', {
      name: "restock.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csvContent, "utf-8"),
    });
    await expect(ownerPage.getByText(/Confirm & Import 1 Valid Rows/i)).toBeVisible();
    await ownerPage.getByRole("button", { name: /Confirm & Import 1 Valid Rows/i }).click();
    await expect(ownerPage.getByText(/Import complete: 1 rows imported/i)).toBeVisible();

    // Wait briefly for realtime SSE update on Staff session -> stock should now be 25
    await expect(
      staffPage.locator("tr", { hasText: uniqueSku }).getByText("25", { exact: true })
    ).toBeVisible({ timeout: 5000 });

    // 5. Owner creates a partial-payment wholesale bill on /billing
    await ownerPage.goto(`${url}/billing`);
    await ownerPage.fill('input[placeholder*="Scan Barcode"]', uniqueSku);
    await ownerPage.getByRole("button", { name: new RegExp(uniqueSku) }).first().click();

    // Select named customer Suresh Telecom
    const custSelect = ownerPage.locator("#bill-customer");
    const sureshOpt = await custSelect.locator("option", { hasText: "Suresh Telecom" }).getAttribute("value");
    if (sureshOpt) {
      await custSelect.selectOption(sureshOpt);
    }
    await ownerPage.fill("#paid-amt", "50");
    await ownerPage.getByRole("button", { name: /Generate Bill/i }).click();
    await expect(ownerPage.getByText(/Invoice INV\//i)).toBeVisible();

    // Verify realtime stock drop on Staff session (25 -> 24) within < 3s
    await expect(
      staffPage.locator("tr", { hasText: uniqueSku }).getByText("24", { exact: true })
    ).toBeVisible({ timeout: 4000 });

    // Verify Invoice PDF endpoint returns valid PDF
    const pdfHref = await ownerPage.getByRole("link", { name: /Invoice PDF/i }).getAttribute("href");
    expect(pdfHref).toBeTruthy();
    const pdfRes = await ownerPage.request.get(`${url}${pdfHref}`);
    expect(pdfRes.status()).toBe(200);
    expect(pdfRes.headers()["content-type"]).toContain("application/pdf");

    // 6. Trigger Late Fee job & inspect Reports
    await ownerPage.goto(`${url}/admin`);
    await ownerPage.getByRole("button", { name: /Late-Fee Engine/i }).click();
    await ownerPage.getByRole("button", { name: /Run Idempotent Job Now/i }).click();
    await expect(ownerPage.getByText(/Late-fee job executed/i)).toBeVisible();

    await ownerPage.goto(`${url}/reports`);
    await expect(ownerPage.getByText(/Gross Profit/i)).toBeVisible();

    await ownerCtx.close();
    await staffCtx.close();
  });

  test("E2E-SEC-01: Staff profit restriction & Customer portal strict isolation", async ({
    browser,
    baseURL,
  }) => {
    const url = baseURL || "http://127.0.0.1:3000";

    // Staff cannot access profit report or purchase prices
    const staffCtx = await browser.newContext();
    const staffPage = await staffCtx.newPage();
    await staffPage.goto(`${url}/login`);
    await staffPage.fill("#email", "staff@khusishop.local");
    await staffPage.fill("#password", "KhusiStaff@2026");
    await staffPage.click('button[type="submit"]');
    await staffPage.waitForURL("**/dashboard");

    const profitRes = await staffPage.request.get(`${url}/api/reports/summary?type=profit`);
    expect(profitRes.status()).toBe(403);

    const varRes = await staffPage.request.get(`${url}/api/variants?pageSize=5`);
    const varJson = await varRes.json();
    expect(varJson.data[0].purchasePricePaise).toBeUndefined();
    await staffCtx.close();

    // Customer isolated to /portal and cannot access ERP APIs
    const custCtx = await browser.newContext();
    const custPage = await custCtx.newPage();
    await custPage.goto(`${url}/login`);
    await custPage.fill("#email", "suresh.telecom@khusishop.local");
    await custPage.fill("#password", "KhusiCust@2026");
    await custPage.click('button[type="submit"]');
    await custPage.waitForURL("**/portal");
    await expect(custPage.getByText(/Outstanding Udhaar Balance/i)).toBeVisible();

    const adminRes = await custPage.request.get(`${url}/api/admin/settings`);
    expect(adminRes.status()).toBe(403);
    const customersRes = await custPage.request.get(`${url}/api/customers`);
    expect(customersRes.status()).toBe(403);
    await custCtx.close();
  });

  test("E2E-OFFLINE-01: Offline billing queue persists and syncs on reconnect", async ({
    browser,
    baseURL,
  }) => {
    const url = baseURL || "http://127.0.0.1:3000";
    const ctx = await browser.newContext();
    const page = await ctx.newPage();

    await page.goto(`${url}/login`);
    await page.fill("#email", "owner@khusishop.local");
    await page.fill("#password", "KhusiOwner@2026");
    await page.click('button[type="submit"]');
    await page.waitForURL("**/dashboard");

    await page.goto(`${url}/billing`);
    await expect(page.getByText("Fast Counter Billing")).toBeVisible();
    // Wait for catalog snapshot to load
    await expect(page.locator("button:has-text('KH-')").first()).toBeVisible();

    // Go offline and create a bill
    await ctx.setOffline(true);
    await page.locator("button:has-text('KH-')").first().click();
    await page.getByRole("button", { name: /Generate Bill/i }).click();
    await expect(page.getByRole("heading", { name: /Offline Billing Queue/i })).toBeVisible();

    // Go back online -> auto-sync (or manual sync button) transitions queue item to SYNCED
    await ctx.setOffline(false);
    const syncBtn = page.getByRole("button", { name: /Sync Offline Queue/i });
    if (await syncBtn.isVisible().catch(() => false)) {
      await syncBtn.click().catch(() => undefined);
    }
    await expect(page.getByText(/• SYNCED/i)).toBeVisible({ timeout: 8000 });

    await ctx.close();
  });

  test("E2E-MOBILE-01: No horizontal overflow on mobile viewport", async ({ page, baseURL }) => {
    const url = baseURL || "http://127.0.0.1:3000";
    await page.goto(`${url}/login`);
    await page.fill("#email", "owner@khusishop.local");
    await page.fill("#password", "KhusiOwner@2026");
    await page.click('button[type="submit"]');
    await page.waitForURL("**/dashboard");

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(overflow).toBe(false);
  });

  test("E2E-PWA-A11Y-01: PWA manifest, service worker, semantic landmarks & fast page load", async ({
    page,
    baseURL,
  }) => {
    const url = baseURL || "http://127.0.0.1:3000";
    const t0 = Date.now();
    await page.goto(`${url}/login`);
    const loadMs = Date.now() - t0;
    expect(loadMs).toBeLessThan(3000);

    // Verify manifest & service worker script are served cleanly
    const manifestRes = await page.request.get(`${url}/manifest.webmanifest`);
    expect(manifestRes.status()).toBe(200);
    const manifest = await manifestRes.json();
    expect(manifest.name).toContain("Khusi");
    expect(manifest.display).toBe("standalone");

    const swRes = await page.request.get(`${url}/sw.js`);
    expect(swRes.status()).toBe(200);

    // Login & verify semantic landmarks, heading & labeled controls on /billing
    await page.fill("#email", "owner@khusishop.local");
    await page.fill("#password", "KhusiOwner@2026");
    await page.click('button[type="submit"]');
    await page.waitForURL("**/dashboard");
    await page.goto(`${url}/billing`);

    await expect(page.locator("main")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByLabel("Scan barcode or search items")).toBeVisible();
  });
});
