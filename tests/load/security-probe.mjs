/**
 * Automated OWASP Security Verification Probe against running server.
 */
const BASE_URL = process.env.LOAD_BASE_URL || "http://127.0.0.1:3000";

async function login(email, password) {
  const res = await fetch(`${BASE_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) throw new Error(`Login failed for ${email}: ${res.status}`);
  return res.headers.get("set-cookie").split(";")[0];
}

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`SECURITY CHECK FAILED: ${msg}`);
  }
}

async function main() {
  // 1. Security Headers Check
  const homeRes = await fetch(`${BASE_URL}/login`);
  assert(homeRes.headers.get("x-content-type-options") === "nosniff", "Missing nosniff header");
  assert(homeRes.headers.get("x-frame-options") === "DENY", "Missing X-Frame-Options DENY");
  assert(Boolean(homeRes.headers.get("content-security-policy")), "Missing CSP header");
  assert(!homeRes.headers.get("x-powered-by"), "x-powered-by header must be disabled");

  // 2. Unauthenticated rejection
  const unauthRes = await fetch(`${BASE_URL}/api/variants`);
  assert(unauthRes.status === 401, `Expected 401 for unauth /api/variants, got ${unauthRes.status}`);

  // 3. CSRF Cross-Origin rejection
  const ownerCookie = await login("owner@khusishop.local", "KhusiOwner@2026");
  const csrfRes = await fetch(`${BASE_URL}/api/customers`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      cookie: ownerCookie,
      origin: "https://evil-attacker.example",
    },
    body: JSON.stringify({ name: "Evil", phone: "9999999999" }),
  });
  assert(csrfRes.status === 403, `Expected 403 for cross-origin CSRF POST, got ${csrfRes.status}`);

  // 4. SQL Injection safe parameterization
  const sqliRes = await fetch(
    `${BASE_URL}/api/variants?q=${encodeURIComponent("' OR '1'='1'; DROP TABLE users; --")}`,
    { headers: { cookie: ownerCookie } }
  );
  assert(sqliRes.status === 200, `SQLi probe caused unexpected status ${sqliRes.status}`);
  const sqliJson = await sqliRes.json();
  assert(Array.isArray(sqliJson.data) && sqliJson.data.length === 0, "SQLi probe returned unexpected rows");

  // 5. Staff RBAC boundary
  const staffCookie = await login("staff@khusishop.local", "KhusiStaff@2026");
  const staffProfit = await fetch(`${BASE_URL}/api/reports/summary?type=profit`, {
    headers: { cookie: staffCookie },
  });
  assert(staffProfit.status === 403, `Staff must get 403 on profit report, got ${staffProfit.status}`);

  const staffVars = await fetch(`${BASE_URL}/api/variants?pageSize=3`, {
    headers: { cookie: staffCookie },
  });
  const staffVarsJson = await staffVars.json();
  assert(
    staffVarsJson.data[0].purchasePricePaise === undefined,
    "Staff must NOT receive purchasePricePaise"
  );

  // 6. Customer IDOR & ERP Isolation
  const custCookie = await login("suresh.telecom@khusishop.local", "KhusiCust@2026");
  const custAdmin = await fetch(`${BASE_URL}/api/admin/audit-logs`, {
    headers: { cookie: custCookie },
  });
  assert(custAdmin.status === 403, `Customer must get 403 on audit logs, got ${custAdmin.status}`);

  // IDOR check against another customer's ledger
  const custList = await fetch(`${BASE_URL}/api/customers`, { headers: { cookie: ownerCookie } });
  const allCusts = (await custList.json()).data;
  const otherCust = allCusts.find((c) => !c.isWalkIn && c.phone !== "9839100001");
  const idorRes = await fetch(`${BASE_URL}/api/customers/${otherCust.id}/ledger`, {
    headers: { cookie: custCookie },
  });
  assert(idorRes.status === 403, `IDOR check failed: customer read another customer's ledger (${idorRes.status})`);

  // 7. v1.1-v1.3 RBAC & IDOR boundaries
  const staffConsol = await fetch(`${BASE_URL}/api/branches/consolidated`, {
    headers: { cookie: staffCookie },
  });
  assert(staffConsol.status === 403, `Staff must get 403 on consolidated branch P&L, got ${staffConsol.status}`);

  const staffForecast = await fetch(`${BASE_URL}/api/inventory/forecast`, {
    headers: { cookie: staffCookie },
  });
  assert(staffForecast.status === 200, `Staff forecast expected 200, got ${staffForecast.status}`);
  const sfJson = await staffForecast.json();
  if (sfJson.rows?.[0]) {
    assert(
      sfJson.rows[0].estimatedReorderCostPaise === undefined,
      "Staff forecast must NOT receive estimatedReorderCostPaise"
    );
  }

  const ownerSalesRes = await fetch(`${BASE_URL}/api/sales?pageSize=20`, {
    headers: { cookie: ownerCookie },
  });
  const ownerSales = (await ownerSalesRes.json()).data || [];
  const otherSale = ownerSales.find((s) => s.customerId === otherCust.id) || ownerSales[0];
  if (otherSale) {
    const custEway = await fetch(`${BASE_URL}/api/sales/${otherSale.id}/eway-bill`, {
      headers: { cookie: custCookie },
    });
    assert(custEway.status === 403, `Customer must get 403 on E-Way Bill JSON, got ${custEway.status}`);
    if (otherSale.customerId === otherCust.id) {
      const custReceiptIdor = await fetch(`${BASE_URL}/api/sales/${otherSale.id}/receipt`, {
        headers: { cookie: custCookie },
      });
      assert(
        custReceiptIdor.status === 403,
        `Customer IDOR check failed on 80mm receipt (${custReceiptIdor.status})`
      );
    }
  }

  // 8. v1.4 Supplier Khata & Shop Expenses RBAC
  const staffSuppliers = await fetch(`${BASE_URL}/api/suppliers`, { headers: { cookie: staffCookie } });
  assert(staffSuppliers.status === 403, `Staff must get 403 on supplier payables, got ${staffSuppliers.status}`);
  const staffExpenses = await fetch(`${BASE_URL}/api/expenses`, { headers: { cookie: staffCookie } });
  assert(staffExpenses.status === 403, `Staff must get 403 on cashbook & expenses, got ${staffExpenses.status}`);
  const custSuppliers = await fetch(`${BASE_URL}/api/suppliers`, { headers: { cookie: custCookie } });
  assert(custSuppliers.status === 403, `Customer must get 403 on supplier payables, got ${custSuppliers.status}`);

  console.log(
    JSON.stringify(
      {
        status: "ALL_SECURITY_PROBES_PASSED",
        checks: [
          "Security Headers (CSP, X-Frame-Options, nosniff, no X-Powered-By)",
          "Unauthenticated 401 guard",
          "Cross-origin CSRF 403 rejection",
          "SQL injection parameterized query safety",
          "Staff RBAC purchase cost, consolidated P&L, forecast cost & supplier/expense restriction",
          "Customer IDOR & admin/E-Way Bill/receipt isolation 403 protection",
        ],
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
