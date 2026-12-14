"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Plus, Search, ArrowRight, X } from "lucide-react";
import { ErpShell } from "@/components/ErpShell";
import { inr } from "@/lib/format";

interface CustomerRow {
  id: string;
  name: string;
  phone: string;
  pricingTier: "RETAIL" | "WHOLESALE" | "BULK";
  creditLimitPaise: number;
  currentBalancePaise: number;
  isWalkIn: boolean;
}

export default function CustomersPage() {
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [q, setQ] = useState("");
  const [onlyDue, setOnlyDue] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({
    name: "",
    phone: "",
    pricingTier: "WHOLESALE",
    creditLimitRupees: "25000",
    openingBalanceRupees: "0",
    gstin: "",
    address: "",
  });
  const [msg, setMsg] = useState<string | null>(null);

  const loadCustomers = useCallback(async () => {
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    if (onlyDue) params.set("onlyDue", "true");
    const res = await fetch(`/api/customers?${params.toString()}`);
    if (res.ok) {
      const data = await res.json();
      setCustomers(data.data || []);
    }
  }, [q, onlyDue]);

  useEffect(() => {
    loadCustomers();
  }, [loadCustomers]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const res = await fetch("/api/customers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg(data?.error?.message || "Failed to add customer");
      return;
    }
    setShowAdd(false);
    setForm({
      name: "",
      phone: "",
      pricingTier: "WHOLESALE",
      creditLimitRupees: "25000",
      openingBalanceRupees: "0",
      gstin: "",
      address: "",
    });
    loadCustomers();
  };

  return (
    <ErpShell>
      <div className="space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
              Customers & Udhaar Khata
            </h1>
            <p className="text-xs text-slate-500">
              Manage retail/wholesale buyers, credit limits & outstanding
              balances
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAdd(true)}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
          >
            <Plus className="h-4 w-4" /> Add Customer
          </button>
        </div>

        {msg && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-800">
            {msg}
          </div>
        )}

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search customer name, phone, GSTIN..."
              className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm dark:border-slate-700 dark:bg-slate-900"
            />
          </div>
          <label className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900">
            <input
              type="checkbox"
              checked={onlyDue}
              onChange={(e) => setOnlyDue(e.target.checked)}
            />
            Only Udhaar Due (&gt; ₹0)
          </label>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {customers.map((c) => (
            <div
              key={c.id}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                      {c.name}
                    </h2>
                    <p className="text-xs text-slate-500">{c.phone}</p>
                  </div>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    {c.pricingTier}
                  </span>
                </div>

                <div className="mt-4 flex items-baseline justify-between rounded-lg bg-slate-50 p-3 dark:bg-slate-800/70">
                  <span className="text-xs font-medium text-slate-500">
                    Udhaar Balance
                  </span>
                  <span
                    className={`tabular-nums text-lg font-bold ${
                      c.currentBalancePaise > 0
                        ? "text-amber-700 dark:text-amber-400"
                        : "text-emerald-700 dark:text-emerald-400"
                    }`}
                  >
                    {inr(c.currentBalancePaise)}
                  </span>
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between text-xs">
                <span className="text-slate-400">
                  Limit:{" "}
                  {c.creditLimitPaise > 0 ? inr(c.creditLimitPaise) : "No Cap"}
                </span>
                <Link
                  href={`/customers/${c.id}`}
                  className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:underline"
                >
                  Open Khata <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          ))}
        </div>

        {showAdd && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
            <form
              onSubmit={handleCreate}
              className="w-full max-w-md space-y-3 rounded-2xl bg-white p-6 shadow-xl dark:bg-slate-900"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold">Add Customer</h2>
                <button type="button" onClick={() => setShowAdd(false)}>
                  <X className="h-5 w-5" />
                </button>
              </div>
              <input
                required
                placeholder="Customer / Shop Name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="min-h-[40px] w-full rounded-lg border px-3 text-sm dark:bg-slate-800"
              />
              <input
                required
                placeholder="Phone Number"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="min-h-[40px] w-full rounded-lg border px-3 text-sm dark:bg-slate-800"
              />
              <select
                value={form.pricingTier}
                onChange={(e) =>
                  setForm({ ...form, pricingTier: e.target.value })
                }
                className="min-h-[40px] w-full rounded-lg border px-3 text-sm dark:bg-slate-800"
              >
                <option value="RETAIL">Retail Tier</option>
                <option value="WHOLESALE">Wholesale Tier</option>
                <option value="BULK">Bulk Tier</option>
              </select>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  placeholder="Credit Limit ₹"
                  value={form.creditLimitRupees}
                  onChange={(e) =>
                    setForm({ ...form, creditLimitRupees: e.target.value })
                  }
                  className="min-h-[40px] rounded-lg border px-3 text-sm dark:bg-slate-800"
                />
                <input
                  type="number"
                  placeholder="Opening Balance ₹"
                  value={form.openingBalanceRupees}
                  onChange={(e) =>
                    setForm({ ...form, openingBalanceRupees: e.target.value })
                  }
                  className="min-h-[40px] rounded-lg border px-3 text-sm dark:bg-slate-800"
                />
              </div>
              <input
                placeholder="GSTIN (Optional)"
                value={form.gstin}
                onChange={(e) => setForm({ ...form, gstin: e.target.value })}
                className="min-h-[40px] w-full rounded-lg border px-3 text-sm dark:bg-slate-800"
              />
              <input
                placeholder="Address (Optional)"
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="min-h-[40px] w-full rounded-lg border px-3 text-sm dark:bg-slate-800"
              />
              <button
                type="submit"
                className="min-h-[44px] w-full rounded-lg bg-blue-700 font-semibold text-white"
              >
                Create Customer
              </button>
            </form>
          </div>
        )}
      </div>
    </ErpShell>
  );
}
