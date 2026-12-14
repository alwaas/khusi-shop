"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ReceiptIndianRupee,
  AlertTriangle,
  Wallet,
  TrendingUp,
  PackageCheck,
  Megaphone,
  ArrowRight,
} from "lucide-react";
import { ErpShell } from "@/components/ErpShell";
import { inr, formatDateTime } from "@/lib/format";

interface DashboardData {
  todayRevenuePaise: number;
  todayBills: number;
  totalOutstandingPaise: number;
  pendingVerifications: number;
  lowStockCounts: { green: number; amber: number; red: number; total: number };
  redItems: Array<{
    id: string;
    sku: string;
    itemName: string;
    variantName: string;
    stockQty: number;
    reorderLevel: number;
    supplierName: string;
  }>;
  recentSales: Array<{
    id: string;
    invoiceNumber: string;
    grandTotalPaise: number;
    duePaise: number;
    status: string;
    createdAt: string;
    customer: { name: string };
  }>;
  announcements: Array<{ id: string; title: string; message: string; isOffer: boolean }>;
}

export default function DashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  const loadDashboard = useCallback(async () => {
    try {
      const today = new Date().toISOString().slice(0, 10);
      const [repRes, lowRes, salesRes, payRes, notifRes] = await Promise.all([
        fetch(`/api/reports/summary?from=${today}&to=${today}`),
        fetch("/api/inventory/low-stock"),
        fetch("/api/sales?pageSize=6"),
        fetch("/api/payments?status=PENDING_VERIFICATION"),
        fetch("/api/notifications"),
      ]);

      const rep = repRes.ok ? await repRes.json() : null;
      const low = lowRes.ok ? await lowRes.json() : null;
      const sales = salesRes.ok ? await salesRes.json() : null;
      const pay = payRes.ok ? await payRes.json() : null;
      const notif = notifRes.ok ? await notifRes.json() : null;

      setData({
        todayRevenuePaise: rep?.summary?.totalRevenuePaise ?? 0,
        todayBills: rep?.summary?.billCount ?? 0,
        totalOutstandingPaise: rep?.duesAndAgeing?.totalOutstandingPaise ?? 0,
        pendingVerifications: pay?.data?.length ?? 0,
        lowStockCounts: low?.counts ?? { green: 0, amber: 0, red: 0, total: 0 },
        redItems: (low?.items ?? []).filter((i: { health: string }) => i.health === "RED").slice(0, 6),
        recentSales: sales?.data ?? [],
        announcements: notif?.announcements ?? [],
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  return (
    <ErpShell onRealtimeEvent={() => loadDashboard()}>
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              Shop Dashboard
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Daily billing, stock alerts & Udhaar overview — Khusi Mobile Accessories
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/billing"
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-800"
            >
              <ReceiptIndianRupee className="h-4 w-4" />
              Naya Bill (New Sale)
            </Link>
            <Link
              href="/inventory"
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              Stock & Alerts
            </Link>
          </div>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-28 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
            ))}
          </div>
        ) : (
          data && (
            <>
              {/* KPI Cards */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex items-center justify-between text-slate-500">
                    <span className="text-xs font-semibold uppercase tracking-wider">Today&apos;s Sales</span>
                    <TrendingUp className="h-4 w-4 text-blue-600" />
                  </div>
                  <p className="tabular-nums mt-2 text-2xl font-bold text-slate-900 dark:text-white">
                    {inr(data.todayRevenuePaise)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">{data.todayBills} bills generated today</p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex items-center justify-between text-slate-500">
                    <span className="text-xs font-semibold uppercase tracking-wider">Total Udhaar Due</span>
                    <Wallet className="h-4 w-4 text-amber-600" />
                  </div>
                  <p className="tabular-nums mt-2 text-2xl font-bold text-amber-700 dark:text-amber-400">
                    {inr(data.totalOutstandingPaise)}
                  </p>
                  <Link href="/customers" className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline">
                    View Customer Khata <ArrowRight className="h-3 w-3" />
                  </Link>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex items-center justify-between text-slate-500">
                    <span className="text-xs font-semibold uppercase tracking-wider">Pending UTR Checks</span>
                    <PackageCheck className="h-4 w-4 text-indigo-600" />
                  </div>
                  <p className="tabular-nums mt-2 text-2xl font-bold text-slate-900 dark:text-white">
                    {data.pendingVerifications}
                  </p>
                  <Link href="/payments" className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline">
                    Verify UPI References <ArrowRight className="h-3 w-3" />
                  </Link>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex items-center justify-between text-slate-500">
                    <span className="text-xs font-semibold uppercase tracking-wider">Stock Health</span>
                    <AlertTriangle className="h-4 w-4 text-red-600" />
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
                      {data.lowStockCounts.green} OK
                    </span>
                    <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-800">
                      {data.lowStockCounts.amber} Low
                    </span>
                    <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-bold text-red-800">
                      {data.lowStockCounts.red} Critical
                    </span>
                  </div>
                  <Link href="/inventory?tab=low-stock" className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline">
                    Prepare Purchase List <ArrowRight className="h-3 w-3" />
                  </Link>
                </div>
              </div>

              {/* Announcements */}
              {data.announcements.length > 0 && (
                <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 dark:border-blue-900/50 dark:bg-blue-950/30">
                  <div className="flex items-start gap-3">
                    <Megaphone className="mt-0.5 h-5 w-5 shrink-0 text-blue-700 dark:text-blue-400" />
                    <div>
                      <p className="text-sm font-bold text-blue-900 dark:text-blue-200">
                        {data.announcements[0]!.title}
                      </p>
                      <p className="text-xs text-blue-800 dark:text-blue-300">
                        {data.announcements[0]!.message}
                      </p>
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                {/* Low Stock Red Widget */}
                <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                  <div className="mb-4 flex items-center justify-between">
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                      Critical Low Stock (Red Alert)
                    </h2>
                    <Link href="/inventory?tab=low-stock" className="text-xs font-semibold text-blue-700 hover:underline">
                      View All
                    </Link>
                  </div>
                  {data.redItems.length === 0 ? (
                    <p className="py-6 text-center text-sm text-slate-500">All items are well stocked.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {data.redItems.map((item) => (
                        <div key={item.id} className="flex items-center justify-between py-2.5">
                          <div className="min-w-0 pr-3">
                            <p className="truncate text-sm font-semibold text-slate-800 dark:text-slate-100">
                              {item.itemName} ({item.variantName})
                            </p>
                            <p className="text-xs text-slate-500">
                              {item.sku} • {item.supplierName}
                            </p>
                          </div>
                          <span className="tabular-nums shrink-0 rounded-full bg-red-100 px-2.5 py-1 text-xs font-bold text-red-700">
                            {item.stockQty} / {item.reorderLevel}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Recent Invoices */}
                <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                  <div className="mb-4 flex items-center justify-between">
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">Recent Invoices</h2>
                    <Link href="/reports" className="text-xs font-semibold text-blue-700 hover:underline">
                      Sales Reports
                    </Link>
                  </div>
                  {data.recentSales.length === 0 ? (
                    <p className="py-6 text-center text-sm text-slate-500">No invoices generated yet.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {data.recentSales.map((s) => (
                        <div key={s.id} className="flex items-center justify-between py-2.5">
                          <div>
                            <p className="text-sm font-semibold text-slate-900 dark:text-white">
                              {s.invoiceNumber}
                            </p>
                            <p className="text-xs text-slate-500">
                              {s.customer.name} • {formatDateTime(s.createdAt)}
                            </p>
                          </div>
                          <div className="text-right">
                            <p className="tabular-nums text-sm font-bold text-slate-900 dark:text-white">
                              {inr(s.grandTotalPaise)}
                            </p>
                            <a
                              href={`/api/sales/${s.id}/pdf`}
                              target="_blank"
                              rel="noreferrer"
                              className="text-xs font-semibold text-blue-700 hover:underline"
                            >
                              PDF Bill
                            </a>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          )
        )}
      </div>
    </ErpShell>
  );
}
