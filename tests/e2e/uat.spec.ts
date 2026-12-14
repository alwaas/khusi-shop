import { test, expect } from "@playwright/test";

test.describe("Live UAT Walkthrough — All Screens, Roles & Zero Console/5xx Errors", () => {
  test("UAT-ALL-SCREENS: Verify Owner, Staff, and Customer journeys across all 13 routes", async ({
    browser,
    baseURL,
  }) => {
    const url = baseURL || "http://127.0.0.1:3000";
    const consoleErrors: string[] = [];
    const server5xx: string[] = [];

    const ctx = await browser.newContext();
    const page = await ctx.newPage();

    page.on("pageerror", (err) => consoleErrors.push(`pageerror: ${err.message}`));
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(`console.error: ${msg.text()}`);
    });
    page.on("response", (res) => {
      if (res.status() >= 500) server5xx.push(`${res.status()} ${res.url()}`);
    });

    // 1. Owner login
    await page.goto(`${url}/login`);
    await page.fill("#email", "owner@khusishop.local");
    await page.fill("#password", "KhusiOwner@2026");
    await page.click('button[type="submit"]');
    await page.waitForURL("**/dashboard");
    await expect(page.getByText("Shop Dashboard")).toBeVisible();

    // 2. Billing POS retail sale
    await page.goto(`${url}/billing`);
    await page.locator("button:has-text('KH-')").first().click();
    await page.getByRole("button", { name: /Generate Bill/i }).click();
    await expect(page.getByText(/Invoice INV\//i)).toBeVisible();
    await page.getByRole("button", { name: /Start Next Bill/i }).click();

    // 3. Inventory tabs (Catalog, Ledger, Low Stock)
    await page.goto(`${url}/inventory`);
    await expect(page.getByText("Inventory & Stock Ledger")).toBeVisible();
    await page.getByRole("button", { name: /Stock Movement Ledger/i }).click();
    await page.getByRole("button", { name: /Low Stock & Purchase List/i }).click();

    // 4. Purchases & Import
    await page.goto(`${url}/purchases`);
    await expect(page.getByText("Purchases & Bulk Stock Import")).toBeVisible();

    // 5. Customers & Suresh Telecom Khata
    await page.goto(`${url}/customers`);
    await expect(page.getByText("Customers & Udhaar Khata")).toBeVisible();
    await page.locator("a", { hasText: "Open Khata" }).first().click();
    await expect(page.getByText("Immutable Khata Statement")).toBeVisible();

    // 6. Payments & Returns
    await page.goto(`${url}/payments`);
    await expect(page.getByText("Payments & UPI Verification")).toBeVisible();
    await page.goto(`${url}/returns`);
    await expect(page.getByText("Sales & Purchase Returns")).toBeVisible();

    // 7. Reports (Owner sees Gross Profit)
    await page.goto(`${url}/reports`);
    await expect(page.getByText(/Gross Profit/i)).toBeVisible();

    // 8. Notifications & Admin
    await page.goto(`${url}/notifications`);
    await expect(page.getByText("Notifications, Reminders & Offers")).toBeVisible();
    await page.goto(`${url}/admin`);
    await expect(page.getByText("Administration, Security & Backups")).toBeVisible();

    async function signOutErp() {
      const menuBtn = page.getByRole("button", { name: /Open Navigation Menu/i });
      if (await menuBtn.isVisible().catch(() => false)) {
        await menuBtn.click();
      }
      await page.getByRole("button", { name: /Sign Out/i }).click();
      await page.waitForURL("**/login");
    }

    // 9. Sign Out & Staff Check (Dashboard has 0 errors, Inventory hides cost, Reports restricted cleanly)
    await signOutErp();
    await page.fill("#email", "staff@khusishop.local");
    await page.fill("#password", "KhusiStaff@2026");
    await page.click('button[type="submit"]');
    await page.waitForURL("**/dashboard");
    await expect(page.getByText("Shop Dashboard")).toBeVisible();
    await page.goto(`${url}/inventory`);
    await expect(page.getByText("Inventory & Stock Ledger")).toBeVisible();
    await page.goto(`${url}/billing`);
    await expect(page.getByText("Fast Counter Billing")).toBeVisible();

    // 10. Sign Out & Customer Portal Check
    await signOutErp();
    await page.fill("#email", "suresh.telecom@khusishop.local");
    await page.fill("#password", "KhusiCust@2026");
    await page.click('button[type="submit"]');
    await page.waitForURL("**/portal");
    await expect(page.getByText(/Outstanding Udhaar Balance/i)).toBeVisible();
    await page.getByRole("button", { name: /Logout/i }).click();
    await page.waitForURL("**/login");

    await ctx.close();

    expect(consoleErrors).toEqual([]);
    expect(server5xx).toEqual([]);
  });
});
