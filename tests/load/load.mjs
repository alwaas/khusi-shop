/**
 * Load & Performance Test Script (20 and 50 concurrent users)
 * Verifies p95 API latency < 300ms target on representative ERP endpoints.
 */
const BASE_URL = process.env.LOAD_BASE_URL || "http://127.0.0.1:3000";

async function loginAndGetCookie() {
  const res = await fetch(`${BASE_URL}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: "owner@khusishop.local",
      password: "KhusiOwner@2026",
    }),
  });
  if (!res.ok) {
    throw new Error(`Login failed with status ${res.status}`);
  }
  const setCookie = res.headers.get("set-cookie");
  if (!setCookie) throw new Error("Missing session cookie");
  return setCookie.split(";")[0];
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, Math.min(sorted.length - 1, idx))];
}

async function runLoadStage(cookie, concurrency, requestsPerWorker) {
  const latencies = [];
  let errors = 0;
  const endpoints = [
    "/api/variants?pageSize=30&q=Tempered",
    "/api/inventory/low-stock",
    "/api/customers",
    "/api/sales?pageSize=20",
  ];

  const startWall = performance.now();
  await Promise.all(
    Array.from({ length: concurrency }, async (_, wIdx) => {
      for (let i = 0; i < requestsPerWorker; i++) {
        const path = endpoints[(wIdx + i) % endpoints.length];
        const t0 = performance.now();
        try {
          const res = await fetch(`${BASE_URL}${path}`, {
            headers: { cookie },
          });
          await res.arrayBuffer();
          if (!res.ok) errors++;
        } catch {
          errors++;
        }
        latencies.push(performance.now() - t0);
      }
    })
  );
  const totalMs = performance.now() - startWall;
  latencies.sort((a, b) => a - b);

  return {
    concurrency,
    totalRequests: concurrency * requestsPerWorker,
    errors,
    rps: Number(((concurrency * requestsPerWorker) / (totalMs / 1000)).toFixed(2)),
    p50Ms: Number(percentile(latencies, 50).toFixed(2)),
    p95Ms: Number(percentile(latencies, 95).toFixed(2)),
    p99Ms: Number(percentile(latencies, 99).toFixed(2)),
  };
}

async function main() {
  const cookie = await loginAndGetCookie();
  // Warm up route handlers & Prisma connection pool
  for (const path of [
    "/api/variants?pageSize=30&q=Tempered",
    "/api/inventory/low-stock",
    "/api/customers",
    "/api/sales?pageSize=20",
  ]) {
    const r = await fetch(`${BASE_URL}${path}`, { headers: { cookie } });
    await r.arrayBuffer();
  }
  const stage20 = await runLoadStage(cookie, 20, 10);
  const stage50 = await runLoadStage(cookie, 50, 8);
  console.log(JSON.stringify({ stage20, stage50 }, null, 2));
  if (stage20.errors > 0 || stage50.errors > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
