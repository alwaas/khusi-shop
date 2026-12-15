"use client";

import { useCallback, useEffect, useState } from "react";
import { Download } from "lucide-react";
import { ErpShell } from "@/components/ErpShell";
import { inr, formatDate } from "@/lib/format";

interface ReportPayload {
  summary: {
    billCount: number;
    totalRevenuePaise: number;
    totalTaxablePaise: number;
    totalGstPaise: number;
    totalCgstPaise: number;
    totalSgstPaise: number;
    totalIgstPaise: number;
    totalDiscountPaise: number;
    totalPaidPaise: number;
    totalPurchasePaise: number;
    totalVerifiedPaymentsPaise: number;
    totalReturnsPaise: number;
    grossProfitPaise?: number;
    marginPercent?: number;
  };
  dailySeries: Array<{
    date: string;
    revenuePaise: number;
    count: number;
    profitPaise?: number;
  }>;
  itemSales: Array<{
    sku: string;
    name: string;
    qty: number;
    revenuePaise: number;
    profitPaise?: number;
  }>;
  brandSales: Array<{ brand: string; qty: number; revenuePaise: number }>;
  customerSales: Array<{
    customerName: string;
    billCount: number;
    revenuePaise: number;
    duePaise: number;
  }>;
  staffSales: Array<{
    staffName: string;
    billCount: number;
    revenuePaise: number;
  }>;
  gstHsnSummary: Array<{
    hsn: string;
    gstPercent: number;
    taxablePaise: number;
    cgstPaise: number;
    sgstPaise: number;
    igstPaise: number;
  }>;
  stockVelocity: {
    fastMoving: Array<{
      sku: string;
      name: string;
      stockQty: number;
      soldQty: number;
    }>;
    slowMoving: Array<{
      sku: string;
      name: string;
      stockQty: number;
      soldQty: number;
    }>;
    deadStock: Array<{
      sku: string;
      name: string;
      stockQty: number;
      soldQty: number;
    }>;
  };
  duesAndAgeing: {
    totalOutstandingPaise: number;
    ageingBuckets: {
      bucket0to7Paise: number;
      bucket8to30Paise: number;
      bucket30PlusPaise: number;
    };
    customers: Array<{
      id: string;
      name: string;
      phone: string;
      balancePaise: number;
    }>;
  };
  purchases: Array<{
    id: string;
    supplierInvNo: string;
    supplierName: string;
    purchaseDate: string;
    grandTotalPaise: number;
  }>;
  payments: Array<{
    id: string;
    customerName: string;
    paymentMode: string;
    amountPaise: number;
    createdAt: string;
  }>;
  returns: Array<{
    id: string;
    returnType: string;
    partyName: string;
    settlement: string;
    totalPaise: number;
    createdAt: string;
  }>;
}

interface ConsolidatedPayload {
  totals: {
    branchCount: number;
    billCount: number;
    revenuePaise: number;
    gstPaise: number;
    purchasePaise: number;
    verifiedPaymentsPaise: number;
    outstandingDuesPaise: number;
    activeSkuCount: number;
    totalStockUnits: number;
    stockValuePaise?: number;
    grossProfitPaise?: number;
  };
  branches: Array<{
    branchId: string;
    code: string;
    name: string;
    billCount: number;
    revenuePaise: number;
    gstPaise: number;
    outstandingDuesPaise: number;
    totalStockUnits: number;
    stockValuePaise?: number;
    grossProfitPaise?: number;
  }>;
}

interface ForecastPayload {
  lookbackDays: number;
  criticalCount: number;
  reorderSoonCount: number;
  totalSuggestedUnits: number;
  rows: Array<{
    variantId: string;
    sku: string;
    name: string;
    brand: string;
    supplierName: string;
    stockQty: number;
    reorderLevel: number;
    soldInWindow: number;
    dailyVelocity: number;
    projected30DayDemand: number;
    daysOfStockLeft: number | null;
    suggestedReorderQty: number;
    estimatedReorderCostPaise?: number;
    urgency: "CRITICAL" | "REORDER_SOON" | "HEALTHY" | "NO_DEMAND";
  }>;
}

interface CashbookPayload {
  cashbook: {
    cashInPaise: number;
    digitalInPaise: number;
    cashExpensesPaise: number;
    digitalExpensesPaise: number;
    cashSupplierOutPaise: number;
    digitalSupplierOutPaise: number;
    totalCashOutPaise: number;
    netCashDrawerPaise: number;
    totalExpensesPaise: number;
    grossProfitPaise?: number;
    netProfitPaise?: number;
  };
  expensesByCategory: Array<{
    category: string;
    count: number;
    totalPaise: number;
  }>;
  expenses: Array<{
    id: string;
    category: string;
    amountPaise: number;
    paymentMode: string;
    description: string;
    referenceNo: string | null;
    expenseDate: string;
    createdByName: string;
  }>;
}

export default function ReportsPage() {
  const [from, setFrom] = useState(() =>
    new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10)
  );
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [report, setReport] = useState<ReportPayload | null>(null);
  const [consolidated, setConsolidated] = useState<ConsolidatedPayload | null>(
    null
  );
  const [forecast, setForecast] = useState<ForecastPayload | null>(null);
  const [cashbookData, setCashbookData] = useState<CashbookPayload | null>(
    null
  );
  const [expForm, setExpForm] = useState({
    category: "OTHER",
    amountRupees: "",
    paymentMode: "CASH",
    description: "",
    referenceNo: "",
  });
  const [expMsg, setExpMsg] = useState<string | null>(null);
  const [forbiddenMsg, setForbiddenMsg] = useState<string | null>(null);
  const [tab, setTab] = useState<
    | "sales"
    | "gst"
    | "velocity"
    | "forecast"
    | "branches"
    | "cashbook"
    | "dues"
    | "ledger-ops"
  >("sales");

  const loadReport = useCallback(async () => {
    setForbiddenMsg(null);
    const res = await fetch(`/api/reports/summary?from=${from}&to=${to}`);
    if (res.status === 403) {
      setForbiddenMsg(
        "Restricted: Only Owner and authorized Accountant accounts can view business reports."
      );
      return;
    }
    if (res.ok) {
      setReport(await res.json());
      const [cRes, fRes, eRes] = await Promise.all([
        fetch(`/api/branches/consolidated?from=${from}&to=${to}`),
        fetch("/api/inventory/forecast?days=90"),
        fetch(`/api/expenses?from=${from}&to=${to}`),
      ]);
      if (cRes.ok) setConsolidated(await cRes.json());
      if (fRes.ok) setForecast(await fRes.json());
      if (eRes.ok) setCashbookData(await eRes.json());
    }
  }, [from, to]);

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setExpMsg(null);
    const idempotencyKey =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `exp-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const res = await fetch("/api/expenses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...expForm, idempotencyKey }),
    });
    const data = await res.json();
    if (!res.ok) {
      setExpMsg(data?.error?.message || "Failed to record expense");
      return;
    }
    setExpForm({
      category: "OTHER",
      amountRupees: "",
      paymentMode: "CASH",
      description: "",
      referenceNo: "",
    });
    setExpMsg("Operating expense recorded cleanly.");
    await loadReport();
  };

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const applyPreset = (days: number) => {
    const end = new Date();
    const start = new Date(end.getTime() - days * 86_400_000);
    setFrom(start.toISOString().slice(0, 10));
    setTo(end.toISOString().slice(0, 10));
  };

  const maxDaily = Math.max(
    1,
    ...(report?.dailySeries.map((d) => d.revenuePaise) ?? [1])
  );

  return (
    <ErpShell>
      <div className="space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
              Reports & Business Analytics
            </h1>
            <p className="text-xs text-slate-500">
              Sales, GST HSN summary, stock velocity, Udhaar ageing & gated
              profit analytics
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <a
              href={`/api/reports/export?from=${from}&to=${to}`}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white"
            >
              <Download className="h-4 w-4" /> Export Excel (.xlsx)
            </a>
            <a
              href={`/api/reports/tally-xml?from=${from}&to=${to}`}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <Download className="h-4 w-4" /> Export Tally XML (.xml)
            </a>
            <a
              href={`/api/reports/gstr1-json?from=${from}&to=${to}`}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
            >
              <Download className="h-4 w-4" /> Export GSTR-1 (.json)
            </a>
          </div>
        </div>

        {/* Date Filter Bar */}
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
          {[
            { label: "Today", days: 0 },
            { label: "7 Days", days: 7 },
            { label: "30 Days", days: 30 },
            { label: "90 Days", days: 90 },
            { label: "1 Year", days: 365 },
          ].map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => applyPreset(p.days)}
              className="rounded-lg border px-2.5 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:border-slate-700"
            >
              {p.label}
            </button>
          ))}
          <div className="ml-auto flex items-center gap-2 text-xs">
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="rounded border px-2 py-1 dark:bg-slate-800"
            />
            <span>to</span>
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="rounded border px-2 py-1 dark:bg-slate-800"
            />
          </div>
        </div>

        {forbiddenMsg && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm font-medium text-amber-900">
            {forbiddenMsg}
          </div>
        )}

        {report && (
          <>
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
              <div className="rounded-xl border bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <span className="text-xs text-slate-500">
                  Total Sales ({report.summary.billCount})
                </span>
                <p className="tabular-nums mt-1 text-xl font-bold">
                  {inr(report.summary.totalRevenuePaise)}
                </p>
              </div>
              <div className="rounded-xl border bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <span className="text-xs text-slate-500">Total GST</span>
                <p className="tabular-nums mt-1 text-xl font-bold">
                  {inr(report.summary.totalGstPaise)}
                </p>
              </div>
              <div className="rounded-xl border bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <span className="text-xs text-slate-500">
                  Verified Collections
                </span>
                <p className="tabular-nums mt-1 text-xl font-bold text-emerald-700">
                  {inr(report.summary.totalVerifiedPaymentsPaise)}
                </p>
              </div>
              <div className="rounded-xl border bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <span className="text-xs text-slate-500">Outstanding Dues</span>
                <p className="tabular-nums mt-1 text-xl font-bold text-amber-700">
                  {inr(report.duesAndAgeing.totalOutstandingPaise)}
                </p>
              </div>
              {report.summary.grossProfitPaise !== undefined && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 dark:border-emerald-900 dark:bg-emerald-950/30">
                  <span className="text-xs font-semibold text-emerald-800">
                    Gross Profit ({report.summary.marginPercent}%)
                  </span>
                  <p className="tabular-nums mt-1 text-xl font-bold text-emerald-800">
                    {inr(report.summary.grossProfitPaise)}
                  </p>
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-2 border-b pb-2 dark:border-slate-800">
              {[
                { id: "sales", label: "Sales Breakdown" },
                { id: "gst", label: "GST Summary" },
                { id: "velocity", label: "Fast / Slow / Dead Stock" },
                { id: "forecast", label: "90-Day Forecast & Reorder" },
                { id: "branches", label: "Multi-Branch Consolidation" },
                { id: "cashbook", label: "Cashbook & Expenses" },
                { id: "dues", label: "Dues & Ageing" },
                { id: "ledger-ops", label: "Purchases / Payments / Returns" },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id as typeof tab)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                    tab === t.id
                      ? "bg-blue-700 text-white"
                      : "bg-white dark:bg-slate-900"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {tab === "sales" && (
              <div className="space-y-5">
                {/* Simple SVG/CSS Bar Chart */}
                <div className="rounded-xl border bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                  <h2 className="mb-3 text-sm font-bold">Daily Sales Trend</h2>
                  <div className="flex h-36 items-end gap-2 overflow-x-auto pb-2">
                    {report.dailySeries.map((d) => (
                      <div
                        key={d.date}
                        className="flex min-w-[44px] flex-1 flex-col items-center gap-1"
                      >
                        <div
                          style={{
                            height: `${Math.max(8, Math.round((d.revenuePaise / maxDaily) * 100))}%`,
                          }}
                          className="w-full max-w-[32px] rounded-t bg-blue-600"
                          title={`${d.date}: ${inr(d.revenuePaise)}`}
                        />
                        <span className="text-[10px] text-slate-500">
                          {d.date.slice(5)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                  <div className="rounded-xl border bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                    <h3 className="mb-2 text-sm font-bold">Item-Wise Sales</h3>
                    <div className="max-h-64 overflow-y-auto text-xs">
                      <table className="w-full text-left">
                        <thead className="border-b bg-slate-50 dark:bg-slate-800">
                          <tr>
                            <th className="p-2">Item</th>
                            <th className="p-2 text-right">Qty</th>
                            <th className="p-2 text-right">Revenue</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y">
                          {report.itemSales.map((i) => (
                            <tr key={i.sku}>
                              <td className="p-2">{i.name}</td>
                              <td className="tabular-nums p-2 text-right">
                                {i.qty}
                              </td>
                              <td className="tabular-nums p-2 text-right font-bold">
                                {inr(i.revenuePaise)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div className="rounded-xl border bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                    <h3 className="mb-2 text-sm font-bold">
                      Brand & Staff Summary
                    </h3>
                    <div className="space-y-3 text-xs">
                      <div>
                        <p className="mb-1 font-semibold text-slate-500">
                          Top Brands
                        </p>
                        {report.brandSales.map((b) => (
                          <div
                            key={b.brand}
                            className="flex justify-between py-1"
                          >
                            <span>
                              {b.brand} ({b.qty} pcs)
                            </span>
                            <span className="tabular-nums font-bold">
                              {inr(b.revenuePaise)}
                            </span>
                          </div>
                        ))}
                      </div>
                      <div className="border-t pt-2">
                        <p className="mb-1 font-semibold text-slate-500">
                          Staff-Wise Sales
                        </p>
                        {report.staffSales.map((s) => (
                          <div
                            key={s.staffName}
                            className="flex justify-between py-1"
                          >
                            <span>
                              {s.staffName} ({s.billCount} bills)
                            </span>
                            <span className="tabular-nums font-bold">
                              {inr(s.revenuePaise)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {tab === "gst" && (
              <div className="rounded-xl border bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <h2 className="mb-3 text-sm font-bold">GST HSN-Wise Summary</h2>
                <table className="w-full text-left text-xs">
                  <thead className="border-b bg-slate-50 dark:bg-slate-800">
                    <tr>
                      <th className="p-2.5">HSN</th>
                      <th className="p-2.5">Rate</th>
                      <th className="p-2.5 text-right">Taxable</th>
                      <th className="p-2.5 text-right">CGST</th>
                      <th className="p-2.5 text-right">SGST</th>
                      <th className="p-2.5 text-right">IGST</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {report.gstHsnSummary.map((g) => (
                      <tr key={`${g.hsn}-${g.gstPercent}`}>
                        <td className="p-2.5 font-bold">{g.hsn}</td>
                        <td className="p-2.5">{g.gstPercent}%</td>
                        <td className="tabular-nums p-2.5 text-right">
                          {inr(g.taxablePaise)}
                        </td>
                        <td className="tabular-nums p-2.5 text-right">
                          {inr(g.cgstPaise)}
                        </td>
                        <td className="tabular-nums p-2.5 text-right">
                          {inr(g.sgstPaise)}
                        </td>
                        <td className="tabular-nums p-2.5 text-right">
                          {inr(g.igstPaise)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {tab === "velocity" && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                {[
                  {
                    title: "Fast-Moving Stock",
                    list: report.stockVelocity.fastMoving,
                  },
                  {
                    title: "Slow-Moving Stock",
                    list: report.stockVelocity.slowMoving,
                  },
                  {
                    title: "Dead Stock (0 Sold)",
                    list: report.stockVelocity.deadStock,
                  },
                ].map((col) => (
                  <div
                    key={col.title}
                    className="rounded-xl border bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
                  >
                    <h3 className="mb-2 text-sm font-bold">{col.title}</h3>
                    <div className="max-h-72 space-y-1.5 overflow-y-auto text-xs">
                      {col.list.map((item) => (
                        <div
                          key={item.sku}
                          className="flex justify-between border-b pb-1"
                        >
                          <span className="truncate pr-2">
                            {item.sku} — {item.name}
                          </span>
                          <span className="tabular-nums shrink-0 font-bold">
                            Sold {item.soldQty} (Stk {item.stockQty})
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {tab === "forecast" && forecast && (
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-4">
                  <div className="rounded-xl border border-red-200 bg-red-50/70 p-4 dark:border-red-900 dark:bg-red-950/30">
                    <span className="text-xs font-semibold text-red-700">
                      Critical Stockout (&le;7d)
                    </span>
                    <p className="tabular-nums text-xl font-bold text-red-800">
                      {forecast.criticalCount}
                    </p>
                  </div>
                  <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-900 dark:bg-amber-950/30">
                    <span className="text-xs font-semibold text-amber-700">
                      Reorder Soon (&le;15d)
                    </span>
                    <p className="tabular-nums text-xl font-bold text-amber-800">
                      {forecast.reorderSoonCount}
                    </p>
                  </div>
                  <div className="rounded-xl border bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                    <span className="text-xs text-slate-500">
                      Suggested 30d Order Units
                    </span>
                    <p className="tabular-nums text-xl font-bold text-blue-700">
                      {forecast.totalSuggestedUnits}
                    </p>
                  </div>
                </div>
                <div className="overflow-x-auto rounded-xl border bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                  <h3 className="mb-2 text-sm font-bold">
                    Predictive Demand Forecast ({forecast.lookbackDays}-Day
                    Moving Average)
                  </h3>
                  <table className="w-full text-left text-xs">
                    <thead className="border-b bg-slate-50 dark:bg-slate-800">
                      <tr>
                        <th className="p-2">SKU / Item</th>
                        <th className="p-2 text-right">Stock</th>
                        <th className="p-2 text-right">
                          Sold ({forecast.lookbackDays}d)
                        </th>
                        <th className="p-2 text-right">Daily Avg</th>
                        <th className="p-2 text-right">Days Left</th>
                        <th className="p-2 text-right">Suggested Order</th>
                        <th className="p-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {forecast.rows.slice(0, 40).map((r) => (
                        <tr key={r.variantId}>
                          <td className="p-2">
                            <span className="font-bold text-blue-700">
                              {r.sku}
                            </span>{" "}
                            — {r.name}
                          </td>
                          <td className="tabular-nums p-2 text-right">
                            {r.stockQty}
                          </td>
                          <td className="tabular-nums p-2 text-right">
                            {r.soldInWindow}
                          </td>
                          <td className="tabular-nums p-2 text-right">
                            {r.dailyVelocity.toFixed(2)}
                          </td>
                          <td className="tabular-nums p-2 text-right">
                            {r.daysOfStockLeft !== null
                              ? `${r.daysOfStockLeft}d`
                              : "-"}
                          </td>
                          <td className="tabular-nums p-2 text-right font-bold">
                            {r.suggestedReorderQty}
                          </td>
                          <td className="p-2">
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                r.urgency === "CRITICAL"
                                  ? "bg-red-100 text-red-800"
                                  : r.urgency === "REORDER_SOON"
                                    ? "bg-amber-100 text-amber-800"
                                    : "bg-emerald-100 text-emerald-800"
                              }`}
                            >
                              {r.urgency}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {tab === "branches" && consolidated && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                  <div className="rounded-xl border bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                    <span className="text-xs text-slate-500">
                      All Branches Revenue ({consolidated.totals.branchCount})
                    </span>
                    <p className="tabular-nums mt-1 text-xl font-bold">
                      {inr(consolidated.totals.revenuePaise)}
                    </p>
                  </div>
                  <div className="rounded-xl border bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                    <span className="text-xs text-slate-500">
                      Consolidated Dues
                    </span>
                    <p className="tabular-nums mt-1 text-xl font-bold text-amber-700">
                      {inr(consolidated.totals.outstandingDuesPaise)}
                    </p>
                  </div>
                  <div className="rounded-xl border bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                    <span className="text-xs text-slate-500">
                      Total Network Stock Units
                    </span>
                    <p className="tabular-nums mt-1 text-xl font-bold">
                      {consolidated.totals.totalStockUnits}
                    </p>
                  </div>
                  {consolidated.totals.grossProfitPaise !== undefined && (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 dark:border-emerald-900 dark:bg-emerald-950/30">
                      <span className="text-xs font-semibold text-emerald-800">
                        Consolidated Gross Profit
                      </span>
                      <p className="tabular-nums mt-1 text-xl font-bold text-emerald-800">
                        {inr(consolidated.totals.grossProfitPaise)}
                      </p>
                    </div>
                  )}
                </div>

                <div className="overflow-x-auto rounded-xl border bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                  <h3 className="mb-2 text-sm font-bold">
                    Branch-Wise P&L, Stock & Dues Comparison
                  </h3>
                  <table className="w-full text-left text-xs">
                    <thead className="border-b bg-slate-50 dark:bg-slate-800">
                      <tr>
                        <th className="p-2.5">Branch</th>
                        <th className="p-2.5 text-right">Bills</th>
                        <th className="p-2.5 text-right">Revenue</th>
                        <th className="p-2.5 text-right">GST</th>
                        <th className="p-2.5 text-right">Dues</th>
                        <th className="p-2.5 text-right">Stock Units</th>
                        {consolidated.totals.stockValuePaise !== undefined && (
                          <th className="p-2.5 text-right">Stock Value</th>
                        )}
                        {consolidated.totals.grossProfitPaise !== undefined && (
                          <th className="p-2.5 text-right">Gross Profit</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {consolidated.branches.map((b) => (
                        <tr key={b.branchId}>
                          <td className="p-2.5 font-bold">
                            {b.code} — {b.name}
                          </td>
                          <td className="tabular-nums p-2.5 text-right">
                            {b.billCount}
                          </td>
                          <td className="tabular-nums p-2.5 text-right font-bold">
                            {inr(b.revenuePaise)}
                          </td>
                          <td className="tabular-nums p-2.5 text-right">
                            {inr(b.gstPaise)}
                          </td>
                          <td className="tabular-nums p-2.5 text-right text-amber-700">
                            {inr(b.outstandingDuesPaise)}
                          </td>
                          <td className="tabular-nums p-2.5 text-right">
                            {b.totalStockUnits}
                          </td>
                          {b.stockValuePaise !== undefined && (
                            <td className="tabular-nums p-2.5 text-right">
                              {inr(b.stockValuePaise)}
                            </td>
                          )}
                          {b.grossProfitPaise !== undefined && (
                            <td className="tabular-nums p-2.5 text-right font-bold text-emerald-700">
                              {inr(b.grossProfitPaise)}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {tab === "dues" && (
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-4">
                  <div className="rounded-xl border bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                    <span className="text-xs text-slate-500">0–7 Days</span>
                    <p className="tabular-nums text-lg font-bold">
                      {inr(report.duesAndAgeing.ageingBuckets.bucket0to7Paise)}
                    </p>
                  </div>
                  <div className="rounded-xl border bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                    <span className="text-xs text-slate-500">8–30 Days</span>
                    <p className="tabular-nums text-lg font-bold text-amber-700">
                      {inr(report.duesAndAgeing.ageingBuckets.bucket8to30Paise)}
                    </p>
                  </div>
                  <div className="rounded-xl border bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                    <span className="text-xs text-slate-500">30+ Days</span>
                    <p className="tabular-nums text-lg font-bold text-red-700">
                      {inr(
                        report.duesAndAgeing.ageingBuckets.bucket30PlusPaise
                      )}
                    </p>
                  </div>
                </div>

                <div className="rounded-xl border bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                  <h3 className="mb-2 text-sm font-bold">
                    Customer-Wise Outstanding Dues
                  </h3>
                  <div className="divide-y text-xs">
                    {report.duesAndAgeing.customers.map((c) => (
                      <div key={c.id} className="flex justify-between py-2">
                        <span>
                          {c.name} ({c.phone})
                        </span>
                        <span className="tabular-nums font-bold text-amber-700">
                          {inr(c.balancePaise)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {tab === "ledger-ops" && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                <div className="rounded-xl border bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900">
                  <h3 className="mb-2 text-sm font-bold">
                    Purchases ({report.purchases.length})
                  </h3>
                  {report.purchases.map((p) => (
                    <div
                      key={p.id}
                      className="flex justify-between border-b py-1.5"
                    >
                      <span>
                        {p.supplierInvNo} ({formatDate(p.purchaseDate)})
                      </span>
                      <span className="tabular-nums font-bold">
                        {inr(p.grandTotalPaise)}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="rounded-xl border bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900">
                  <h3 className="mb-2 text-sm font-bold">
                    Verified Payments ({report.payments.length})
                  </h3>
                  {report.payments.map((p) => (
                    <div
                      key={p.id}
                      className="flex justify-between border-b py-1.5"
                    >
                      <span>
                        {p.customerName} ({p.paymentMode})
                      </span>
                      <span className="tabular-nums font-bold text-emerald-700">
                        {inr(p.amountPaise)}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="rounded-xl border bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900">
                  <h3 className="mb-2 text-sm font-bold">
                    Returns ({report.returns.length})
                  </h3>
                  {report.returns.map((r) => (
                    <div
                      key={r.id}
                      className="flex justify-between border-b py-1.5"
                    >
                      <span>
                        {r.partyName} ({r.settlement})
                      </span>
                      <span className="tabular-nums font-bold text-red-700">
                        {inr(r.totalPaise)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {tab === "cashbook" && cashbookData && (
          <div className="space-y-4">
            {expMsg && (
              <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 text-xs font-medium text-blue-900">
                {expMsg}
              </div>
            )}
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <div className="rounded-xl border bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <span className="text-xs text-slate-500">
                  Cash In (Collections)
                </span>
                <p className="tabular-nums mt-1 text-xl font-bold text-emerald-700">
                  {inr(cashbookData.cashbook.cashInPaise)}
                </p>
              </div>
              <div className="rounded-xl border bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <span className="text-xs text-slate-500">Net Cash Drawer</span>
                <p className="tabular-nums mt-1 text-xl font-bold text-blue-700">
                  {inr(cashbookData.cashbook.netCashDrawerPaise)}
                </p>
              </div>
              <div className="rounded-xl border bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <span className="text-xs text-slate-500">
                  Operating Expenses
                </span>
                <p className="tabular-nums mt-1 text-xl font-bold text-amber-700">
                  {inr(cashbookData.cashbook.totalExpensesPaise)}
                </p>
              </div>
              {cashbookData.cashbook.netProfitPaise !== undefined && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 dark:border-emerald-900 dark:bg-emerald-950/30">
                  <span className="text-xs font-semibold text-emerald-800">
                    Net Profit (After Expenses)
                  </span>
                  <p className="tabular-nums mt-1 text-xl font-bold text-emerald-800">
                    {inr(cashbookData.cashbook.netProfitPaise)}
                  </p>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <form
                onSubmit={handleAddExpense}
                className="space-y-3 rounded-xl border bg-white p-4 lg:col-span-4 dark:border-slate-800 dark:bg-slate-900"
              >
                <h3 className="text-sm font-bold">Record Shop Expense</h3>
                <select
                  value={expForm.category}
                  onChange={(e) =>
                    setExpForm({ ...expForm, category: e.target.value })
                  }
                  className="min-h-[38px] w-full rounded border px-3 text-xs dark:bg-slate-800"
                >
                  <option value="RENT">Rent</option>
                  <option value="ELECTRICITY">Electricity / Internet</option>
                  <option value="SALARY">Staff Salary</option>
                  <option value="COURIER">Courier / Transport</option>
                  <option value="MAINTENANCE">Maintenance</option>
                  <option value="TEA_SNACKS">Tea & Shop Misc</option>
                  <option value="OTHER">Other</option>
                </select>
                <input
                  required
                  type="number"
                  step="0.01"
                  min="1"
                  placeholder="Amount (Rs.)"
                  value={expForm.amountRupees}
                  onChange={(e) =>
                    setExpForm({ ...expForm, amountRupees: e.target.value })
                  }
                  className="min-h-[38px] w-full rounded border px-3 text-xs dark:bg-slate-800"
                />
                <select
                  value={expForm.paymentMode}
                  onChange={(e) =>
                    setExpForm({ ...expForm, paymentMode: e.target.value })
                  }
                  className="min-h-[38px] w-full rounded border px-3 text-xs dark:bg-slate-800"
                >
                  <option value="CASH">Cash Drawer</option>
                  <option value="UPI">UPI</option>
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                </select>
                <input
                  required
                  placeholder="Description (e.g. Shop Electricity Bill)"
                  value={expForm.description}
                  onChange={(e) =>
                    setExpForm({ ...expForm, description: e.target.value })
                  }
                  className="min-h-[38px] w-full rounded border px-3 text-xs dark:bg-slate-800"
                />
                <button
                  type="submit"
                  className="min-h-[40px] w-full rounded-lg bg-blue-700 text-xs font-semibold text-white"
                >
                  Record Expense
                </button>
              </form>

              <div className="overflow-x-auto rounded-xl border bg-white p-4 lg:col-span-8 dark:border-slate-800 dark:bg-slate-900">
                <h3 className="mb-2 text-sm font-bold">
                  Expense Register ({cashbookData.expenses.length})
                </h3>
                <table className="w-full text-left text-xs">
                  <thead className="border-b bg-slate-50 dark:bg-slate-800">
                    <tr>
                      <th className="p-2">Date</th>
                      <th className="p-2">Category</th>
                      <th className="p-2">Description</th>
                      <th className="p-2">Mode</th>
                      <th className="p-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {cashbookData.expenses.map((e) => (
                      <tr key={e.id}>
                        <td className="p-2">{formatDate(e.expenseDate)}</td>
                        <td className="p-2 font-semibold">{e.category}</td>
                        <td className="p-2">{e.description}</td>
                        <td className="p-2">{e.paymentMode}</td>
                        <td className="tabular-nums p-2 text-right font-bold text-amber-700">
                          {inr(e.amountPaise)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    </ErpShell>
  );
}
