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

    // 3. Tally XML Export endpoint
    await page.goto(`${url}/reports`);
    const tallyHref = await page.getByRole("link", { name: /Export Tally XML/i }).getAttribute("href");
    expect(tallyHref).toBeTruthy();
    const tallyRes = await page.request.get(`${url}${tallyHref}`);
    expect(tallyRes.status()).toBe(200);
    expect(tallyRes.headers()["content-type"]).toContain("application/xml");
    const xmlBody = await tallyRes.text();
    expect(xmlBody).toContain("<ENVELOPE>");
    expect(xmlBody).toContain("<VOUCHERTYPENAME>Sales</VOUCHERTYPENAME>");
  });
});
