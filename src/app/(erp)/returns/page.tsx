"use client";

import { useCallback, useEffect, useState } from "react";
import { ErpShell } from "@/components/ErpShell";
import { inr, formatDateTime } from "@/lib/format";

interface SaleLookup {
  id: string;
  invoiceNumber: string;
  customer: { name: string };
  items: Array<{
    id: string;
    variantId: string;
    itemNameSnapshot: string;
    skuSnapshot: string;
    quantity: number;
    lineTotalPaise: number;
  }>;
}

export default function ReturnsPage() {
  const [sales, setSales] = useState<SaleLookup[]>([]);
  const [selectedSaleId, setSelectedSaleId] = useState("");
  const [selectedSaleItemId, setSelectedSaleItemId] = useState("");
  const [qty, setQty] = useState("1");
  const [disposition, setDisposition] = useState<"RESTOCK" | "DAMAGED">(
    "RESTOCK"
  );
  const [settlement, setSettlement] = useState<"CREDIT_NOTE" | "REFUND">(
    "CREDIT_NOTE"
  );
  const [notes, setNotes] = useState("");
  const [returns, setReturns] = useState<
    Array<{
      id: string;
      returnType: string;
      settlement: string;
      totalPaise: number;
      createdAt: string;
      sale: { invoiceNumber: string } | null;
      customer: { name: string } | null;
      supplier: { name: string } | null;
    }>
  >([]);
  const [msg, setMsg] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const [sRes, rRes] = await Promise.all([
      fetch("/api/sales?pageSize=30"),
      fetch("/api/returns"),
    ]);
    if (sRes.ok) {
      const sj = await sRes.json();
      setSales(sj.data || []);
      if (sj.data?.[0]) {
        setSelectedSaleId((prev) => prev || sj.data[0].id);
        setSelectedSaleItemId(
          (prev) => prev || sj.data[0].items?.[0]?.id || ""
        );
      }
    }
    if (rRes.ok) {
      const rj = await rRes.json();
      setReturns(rj.data || []);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const activeSale = sales.find((s) => s.id === selectedSaleId);
  const activeItem = activeSale?.items.find((i) => i.id === selectedSaleItemId);

  const handleReturnSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (!activeSale || !activeItem) return;

    const res = await fetch("/api/returns", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        returnType: "SALES_RETURN",
        saleId: activeSale.id,
        settlement,
        notes,
        items: [
          {
            variantId: activeItem.variantId,
            saleItemId: activeItem.id,
            quantity: Number(qty),
            disposition,
          },
        ],
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setMsg(json?.error?.message || "Return processing failed");
      return;
    }
    setNotes("");
    setMsg("Return processed! Inventory & financial ledger updated.");
    loadData();
  };

  return (
    <ErpShell>
      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            Sales & Purchase Returns
          </h1>
          <p className="text-xs text-slate-500">
            Process partial or full returns with Restock vs Damaged disposition
            and Credit Note / Refund
          </p>
        </div>

        {msg && (
          <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm text-blue-900">
            {msg}
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleReturnSubmit}
            className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-5 dark:border-slate-800 dark:bg-slate-900"
          >
            <h2 className="text-base font-bold">Record Sales Return</h2>
            <div>
              <label className="mb-1 block text-xs font-semibold">
                Select Invoice
              </label>
              <select
                value={selectedSaleId}
                onChange={(e) => {
                  setSelectedSaleId(e.target.value);
                  const found = sales.find((s) => s.id === e.target.value);
                  setSelectedSaleItemId(found?.items?.[0]?.id || "");
                }}
                className="min-h-[40px] w-full rounded-lg border px-3 text-sm dark:bg-slate-800"
              >
                {sales.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.invoiceNumber} — {s.customer.name}
                  </option>
                ))}
              </select>
            </div>

            {activeSale && (
              <div>
                <label className="mb-1 block text-xs font-semibold">
                  Item to Return
                </label>
                <select
                  value={selectedSaleItemId}
                  onChange={(e) => setSelectedSaleItemId(e.target.value)}
                  className="min-h-[40px] w-full rounded-lg border px-3 text-sm dark:bg-slate-800"
                >
                  {activeSale.items.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.skuSnapshot} — {it.itemNameSnapshot} (Sold:{" "}
                      {it.quantity})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="mb-1 block text-[11px] font-semibold">
                  Qty
                </label>
                <input
                  type="number"
                  min="1"
                  max={activeItem?.quantity || 1}
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                  className="min-h-[40px] w-full rounded-lg border px-2 text-sm dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold">
                  Stock Action
                </label>
                <select
                  value={disposition}
                  onChange={(e) =>
                    setDisposition(e.target.value as typeof disposition)
                  }
                  className="min-h-[40px] w-full rounded-lg border px-2 text-xs dark:bg-slate-800"
                >
                  <option value="RESTOCK">Restock Good</option>
                  <option value="DAMAGED">Damaged Write-Off</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold">
                  Settlement
                </label>
                <select
                  value={settlement}
                  onChange={(e) =>
                    setSettlement(e.target.value as typeof settlement)
                  }
                  className="min-h-[40px] w-full rounded-lg border px-2 text-xs dark:bg-slate-800"
                >
                  <option value="CREDIT_NOTE">Credit Note</option>
                  <option value="REFUND">Cash/UPI Refund</option>
                </select>
              </div>
            </div>

            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Return reason / notes"
              className="min-h-[40px] w-full rounded-lg border px-3 text-sm dark:bg-slate-800"
            />

            <button
              type="submit"
              className="min-h-[44px] w-full rounded-lg bg-blue-700 font-semibold text-white hover:bg-blue-800"
            >
              Confirm Return
            </button>
          </form>

          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="mb-3 text-base font-bold">Return History</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b bg-slate-50 text-[11px] uppercase dark:bg-slate-800">
                  <tr>
                    <th className="p-2.5">Date</th>
                    <th className="p-2.5">Type</th>
                    <th className="p-2.5">Party / Invoice</th>
                    <th className="p-2.5">Settlement</th>
                    <th className="p-2.5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {returns.map((r) => (
                    <tr key={r.id}>
                      <td className="p-2.5 text-slate-500">
                        {formatDateTime(r.createdAt)}
                      </td>
                      <td className="p-2.5 font-semibold">{r.returnType}</td>
                      <td className="p-2.5">
                        {r.customer?.name || r.supplier?.name || "-"}{" "}
                        {r.sale ? `(${r.sale.invoiceNumber})` : ""}
                      </td>
                      <td className="p-2.5">{r.settlement}</td>
                      <td className="tabular-nums p-2.5 text-right font-bold">
                        {inr(r.totalPaise)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </ErpShell>
  );
}
