"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Plus,
  Search,
  Download,
  SlidersHorizontal,
  Barcode,
  Share2,
  X,
  Camera,
} from "lucide-react";
import { ErpShell } from "@/components/ErpShell";
import { CameraBarcodeModal } from "@/components/CameraBarcodeModal";
import { inr, formatDateTime } from "@/lib/format";

interface VariantRow {
  id: string;
  sku: string;
  barcode: string | null;
  variantName: string;
  colour: string;
  qualityGrade: string;
  purchasePricePaise?: number;
  retailPricePaise: number;
  wholesalePricePaise: number;
  bulkPricePaise: number;
  reorderLevel: number;
  stockQty: number;
  rackLocation: string | null;
  health: "GREEN" | "AMBER" | "RED";
  item: {
    name: string;
    gstPercent: number;
    hsnCode: string;
    brand: { name: string };
    model: { name: string } | null;
    category: { name: string };
  };
  supplier: { id: string; name: string } | null;
}

interface MovementRow {
  id: string;
  movementType: string;
  quantityDelta: number;
  balanceAfter: number;
  reason: string | null;
  createdAt: string;
  variant: { sku: string; variantName: string; item: { name: string } };
  performedBy: { name: string };
}

interface LowStockRow {
  id: string;
  sku: string;
  itemName: string;
  variantName: string;
  supplierName: string;
  stockQty: number;
  reorderLevel: number;
  health: "GREEN" | "AMBER" | "RED";
  suggestedOrderQty: number;
}

export default function InventoryPage() {
  const [tab, setTab] = useState<"catalog" | "ledger" | "low-stock">("catalog");
  const [q, setQ] = useState("");
  const [healthFilter, setHealthFilter] = useState("");
  const [variants, setVariants] = useState<VariantRow[]>([]);
  const [movements, setMovements] = useState<MovementRow[]>([]);
  const [lowStock, setLowStock] = useState<{
    counts: { green: number; amber: number; red: number; total: number };
    items: LowStockRow[];
  }>({ counts: { green: 0, amber: 0, red: 0, total: 0 }, items: [] });
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showScanner, setShowScanner] = useState(false);
  const [adjustTarget, setAdjustTarget] = useState<VariantRow | null>(null);
  const [adjType, setAdjType] = useState<"MANUAL_ADJUSTMENT" | "DAMAGE_OUT">(
    "MANUAL_ADJUSTMENT"
  );
  const [adjDelta, setAdjDelta] = useState("1");
  const [adjReason, setAdjReason] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  // New Item Form State
  const [newForm, setNewForm] = useState({
    name: "",
    brandName: "Generic",
    modelName: "Universal",
    categoryName: "Tempered Glass",
    variantName: "Standard",
    colour: "Black",
    qualityGrade: "OG",
    sku: "",
    barcode: "",
    purchasePrice: "50",
    retailPrice: "199",
    wholesalePrice: "95",
    bulkPrice: "75",
    reorderLevel: "10",
    openingStockQty: "20",
  });

  const loadData = useCallback(async () => {
    const params = new URLSearchParams({ pageSize: "100" });
    if (q.trim()) params.set("q", q.trim());
    if (healthFilter) params.set("health", healthFilter);

    const [vRes, mRes, lRes] = await Promise.all([
      fetch(`/api/variants?${params.toString()}`),
      fetch("/api/inventory/movements?pageSize=50"),
      fetch("/api/inventory/low-stock"),
    ]);

    if (vRes.ok) {
      const vj = await vRes.json();
      setVariants(vj.data || []);
    }
    if (mRes.ok) {
      const mj = await mRes.json();
      setMovements(mj.data || []);
    }
    if (lRes.ok) {
      const lj = await lRes.json();
      setLowStock(lj);
    }
  }, [q, healthFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreateVariant = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const res = await fetch("/api/variants", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...newForm,
        reorderLevel: Number(newForm.reorderLevel),
        openingStockQty: Number(newForm.openingStockQty),
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg(data?.error?.message || "Failed to add item");
      return;
    }
    setShowAddModal(false);
    setMsg(`Added ${data.variant.sku} successfully.`);
    loadData();
  };

  const handleAdjustStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;
    setMsg(null);
    const res = await fetch("/api/inventory/adjustments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        variantId: adjustTarget.id,
        movementType: adjType,
        quantityDelta: Number(adjDelta),
        reason: adjReason,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMsg(data?.error?.message || "Adjustment failed");
      return;
    }
    setAdjustTarget(null);
    setAdjReason("");
    setMsg(`Stock updated to ${data.newStockQty}`);
    loadData();
  };

  const handlePrintLabels = async () => {
    const ids =
      selectedIds.length > 0
        ? selectedIds
        : variants.slice(0, 12).map((v) => v.id);
    const res = await fetch("/api/variants/labels/pdf", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ variantIds: ids }),
    });
    if (res.ok) {
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      window.open(url, "_blank");
    }
  };

  const sharePurchaseListWhatsApp = () => {
    const redItems = lowStock.items
      .filter((i) => i.health !== "GREEN")
      .slice(0, 20);
    const lines = redItems.map(
      (i) =>
        `- ${i.itemName} (${i.variantName}) [${i.sku}]: Order ${i.suggestedOrderQty} pcs`
    );
    const text = `Khusi Mobile Shop - Purchase Order List:\n${lines.join("\n")}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank");
  };

  return (
    <ErpShell
      onRealtimeEvent={(ev) => {
        if (ev.eventType === "stock.updated") loadData();
      }}
    >
      <div className="space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
              Inventory & Stock Ledger
            </h1>
            <p className="text-xs text-slate-500">
              Append-only stock movements, realtime stock sync & supplier
              purchase planning
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handlePrintLabels}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <Barcode className="h-4 w-4" />
              Barcode Labels PDF
            </button>
            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
            >
              <Plus className="h-4 w-4" />
              Add Product / Variant
            </button>
          </div>
        </div>

        {msg && (
          <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm text-blue-900">
            {msg}
          </div>
        )}

        {/* Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2 dark:border-slate-800">
          {[
            { id: "catalog", label: `Catalog (${variants.length})` },
            { id: "ledger", label: "Stock Movement Ledger" },
            {
              id: "low-stock",
              label: `Low Stock & Purchase List (${lowStock.counts.red + lowStock.counts.amber})`,
            },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`min-h-[38px] rounded-lg px-3.5 py-1.5 text-xs font-semibold ${
                tab === t.id
                  ? "bg-blue-700 text-white"
                  : "bg-white text-slate-700 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === "catalog" && (
          <div className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row">
              <div className="flex flex-1 gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder="Search SKU, barcode, item, brand, model..."
                    className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setShowScanner(true)}
                  aria-label="Camera barcode scan"
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  <Camera className="h-4 w-4 text-blue-700" />
                  Scan
                </button>
              </div>
              <select
                value={healthFilter}
                onChange={(e) => setHealthFilter(e.target.value)}
                aria-label="Filter by stock health"
                className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
              >
                <option value="">All Stock Health</option>
                <option value="RED">Critical (Red)</option>
                <option value="AMBER">Low (Amber)</option>
                <option value="GREEN">Healthy (Green)</option>
              </select>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-600 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300">
                  <tr>
                    <th className="p-3">SKU / Barcode</th>
                    <th className="p-3">Product & Variant</th>
                    <th className="p-3">Brand / Model</th>
                    <th className="p-3 text-right">Retail</th>
                    <th className="p-3 text-right">Wholesale</th>
                    <th className="p-3 text-right">Stock</th>
                    <th className="p-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {variants.map((v) => (
                    <tr
                      key={v.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                    >
                      <td className="p-3">
                        <label className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(v.id)}
                            onChange={(e) =>
                              setSelectedIds((prev) =>
                                e.target.checked
                                  ? [...prev, v.id]
                                  : prev.filter((id) => id !== v.id)
                              )
                            }
                          />
                          <div>
                            <p className="font-bold text-blue-700 dark:text-blue-400">
                              {v.sku}
                            </p>
                            <p className="text-[11px] text-slate-400">
                              {v.barcode || "-"}
                            </p>
                          </div>
                        </label>
                      </td>
                      <td className="p-3">
                        <p className="font-semibold text-slate-900 dark:text-white">
                          {v.item.name}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {v.variantName} • {v.colour} • {v.qualityGrade}
                        </p>
                      </td>
                      <td className="p-3 text-slate-600 dark:text-slate-300">
                        {v.item.brand.name} /{" "}
                        {v.item.model?.name ?? "Universal"}
                      </td>
                      <td className="tabular-nums p-3 text-right font-semibold">
                        {inr(v.retailPricePaise)}
                      </td>
                      <td className="tabular-nums p-3 text-right text-slate-600">
                        {inr(v.wholesalePricePaise)}
                      </td>
                      <td className="tabular-nums p-3 text-right">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            v.health === "RED"
                              ? "bg-red-100 text-red-700"
                              : v.health === "AMBER"
                                ? "bg-amber-100 text-amber-800"
                                : "bg-emerald-100 text-emerald-800"
                          }`}
                        >
                          {v.stockQty}
                        </span>
                      </td>
                      <td className="p-3 text-right">
                        <button
                          type="button"
                          onClick={() => setAdjustTarget(v)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-semibold hover:bg-slate-100 dark:border-slate-700"
                        >
                          <SlidersHorizontal className="h-3 w-3" />
                          Adjust
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === "ledger" && (
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-600 dark:border-slate-800 dark:bg-slate-800/60">
                <tr>
                  <th className="p-3">Time</th>
                  <th className="p-3">Type</th>
                  <th className="p-3">SKU / Item</th>
                  <th className="p-3 text-right">Delta</th>
                  <th className="p-3 text-right">Balance</th>
                  <th className="p-3">Reason</th>
                  <th className="p-3">By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {movements.map((m) => (
                  <tr key={m.id}>
                    <td className="p-3 text-slate-500">
                      {formatDateTime(m.createdAt)}
                    </td>
                    <td className="p-3 font-semibold">{m.movementType}</td>
                    <td className="p-3">
                      <span className="font-bold text-blue-700">
                        {m.variant.sku}
                      </span>{" "}
                      — {m.variant.item.name}
                    </td>
                    <td
                      className={`tabular-nums p-3 text-right font-bold ${
                        m.quantityDelta > 0
                          ? "text-emerald-700"
                          : "text-red-700"
                      }`}
                    >
                      {m.quantityDelta > 0
                        ? `+${m.quantityDelta}`
                        : m.quantityDelta}
                    </td>
                    <td className="tabular-nums p-3 text-right font-semibold">
                      {m.balanceAfter}
                    </td>
                    <td className="p-3 text-slate-600">{m.reason || "-"}</td>
                    <td className="p-3 text-slate-500">{m.performedBy.name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === "low-stock" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap gap-2 text-xs font-bold">
                <span className="rounded-full bg-emerald-100 px-3 py-1 text-emerald-800">
                  Healthy: {lowStock.counts.green}
                </span>
                <span className="rounded-full bg-amber-100 px-3 py-1 text-amber-800">
                  Approaching Reorder: {lowStock.counts.amber}
                </span>
                <span className="rounded-full bg-red-100 px-3 py-1 text-red-800">
                  Critical / Zero: {lowStock.counts.red}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <a
                  href="/api/inventory/low-stock/export?format=pdf"
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export PDF
                </a>
                <a
                  href="/api/inventory/low-stock/export?format=xlsx"
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export Excel
                </a>
                <button
                  type="button"
                  onClick={sharePurchaseListWhatsApp}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  Share on WhatsApp
                </button>
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase text-slate-600 dark:border-slate-800 dark:bg-slate-800/60">
                  <tr>
                    <th className="p-3">Status</th>
                    <th className="p-3">SKU</th>
                    <th className="p-3">Product / Variant</th>
                    <th className="p-3">Supplier</th>
                    <th className="p-3 text-right">Stock / Reorder</th>
                    <th className="p-3 text-right">Suggested Order</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {lowStock.items
                    .filter((i) => i.health !== "GREEN")
                    .map((i) => (
                      <tr key={i.id}>
                        <td className="p-3">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              i.health === "RED"
                                ? "bg-red-100 text-red-700"
                                : "bg-amber-100 text-amber-800"
                            }`}
                          >
                            {i.health}
                          </span>
                        </td>
                        <td className="p-3 font-bold text-blue-700">{i.sku}</td>
                        <td className="p-3 font-medium">
                          {i.itemName} ({i.variantName})
                        </td>
                        <td className="p-3 text-slate-600">{i.supplierName}</td>
                        <td className="tabular-nums p-3 text-right">
                          {i.stockQty} / {i.reorderLevel}
                        </td>
                        <td className="tabular-nums p-3 text-right font-bold text-blue-700">
                          {i.suggestedOrderQty} pcs
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Add Product Modal */}
        {showAddModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
            <form
              onSubmit={handleCreateVariant}
              className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-xl dark:bg-slate-900"
            >
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-lg font-bold">
                  Add Mobile Accessory Item & Variant
                </h2>
                <button type="button" onClick={() => setShowAddModal(false)}>
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  required
                  placeholder="Product Name (e.g. 11D Glass)"
                  value={newForm.name}
                  onChange={(e) =>
                    setNewForm({ ...newForm, name: e.target.value })
                  }
                  className="min-h-[40px] rounded-lg border px-3 text-sm sm:col-span-2 dark:bg-slate-800"
                />
                <input
                  required
                  placeholder="SKU (e.g. KH-2001)"
                  value={newForm.sku}
                  onChange={(e) =>
                    setNewForm({ ...newForm, sku: e.target.value })
                  }
                  className="min-h-[40px] rounded-lg border px-3 text-sm dark:bg-slate-800"
                />
                <input
                  placeholder="Barcode (Optional)"
                  value={newForm.barcode}
                  onChange={(e) =>
                    setNewForm({ ...newForm, barcode: e.target.value })
                  }
                  className="min-h-[40px] rounded-lg border px-3 text-sm dark:bg-slate-800"
                />
                <input
                  placeholder="Brand"
                  value={newForm.brandName}
                  onChange={(e) =>
                    setNewForm({ ...newForm, brandName: e.target.value })
                  }
                  className="min-h-[40px] rounded-lg border px-3 text-sm dark:bg-slate-800"
                />
                <input
                  placeholder="Model"
                  value={newForm.modelName}
                  onChange={(e) =>
                    setNewForm({ ...newForm, modelName: e.target.value })
                  }
                  className="min-h-[40px] rounded-lg border px-3 text-sm dark:bg-slate-800"
                />
                <input
                  placeholder="Category"
                  value={newForm.categoryName}
                  onChange={(e) =>
                    setNewForm({ ...newForm, categoryName: e.target.value })
                  }
                  className="min-h-[40px] rounded-lg border px-3 text-sm dark:bg-slate-800"
                />
                <input
                  placeholder="Variant / Colour"
                  value={newForm.variantName}
                  onChange={(e) =>
                    setNewForm({ ...newForm, variantName: e.target.value })
                  }
                  className="min-h-[40px] rounded-lg border px-3 text-sm dark:bg-slate-800"
                />
                <input
                  required
                  type="number"
                  step="0.01"
                  placeholder="Purchase Cost ₹"
                  value={newForm.purchasePrice}
                  onChange={(e) =>
                    setNewForm({ ...newForm, purchasePrice: e.target.value })
                  }
                  className="min-h-[40px] rounded-lg border px-3 text-sm dark:bg-slate-800"
                />
                <input
                  required
                  type="number"
                  step="0.01"
                  placeholder="Retail Price ₹"
                  value={newForm.retailPrice}
                  onChange={(e) =>
                    setNewForm({ ...newForm, retailPrice: e.target.value })
                  }
                  className="min-h-[40px] rounded-lg border px-3 text-sm dark:bg-slate-800"
                />
                <input
                  required
                  type="number"
                  step="0.01"
                  placeholder="Wholesale Price ₹"
                  value={newForm.wholesalePrice}
                  onChange={(e) =>
                    setNewForm({ ...newForm, wholesalePrice: e.target.value })
                  }
                  className="min-h-[40px] rounded-lg border px-3 text-sm dark:bg-slate-800"
                />
                <input
                  required
                  type="number"
                  step="0.01"
                  placeholder="Bulk Price ₹"
                  value={newForm.bulkPrice}
                  onChange={(e) =>
                    setNewForm({ ...newForm, bulkPrice: e.target.value })
                  }
                  className="min-h-[40px] rounded-lg border px-3 text-sm dark:bg-slate-800"
                />
                <input
                  required
                  type="number"
                  placeholder="Opening Stock Qty"
                  value={newForm.openingStockQty}
                  onChange={(e) =>
                    setNewForm({ ...newForm, openingStockQty: e.target.value })
                  }
                  className="min-h-[40px] rounded-lg border px-3 text-sm dark:bg-slate-800"
                />
                <input
                  required
                  type="number"
                  placeholder="Reorder Level"
                  value={newForm.reorderLevel}
                  onChange={(e) =>
                    setNewForm({ ...newForm, reorderLevel: e.target.value })
                  }
                  className="min-h-[40px] rounded-lg border px-3 text-sm dark:bg-slate-800"
                />
              </div>
              <button
                type="submit"
                className="mt-4 min-h-[44px] w-full rounded-lg bg-blue-700 font-semibold text-white hover:bg-blue-800"
              >
                Save Product & Opening Stock
              </button>
            </form>
          </div>
        )}

        {/* Stock Adjustment Modal */}
        {adjustTarget && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
            <form
              onSubmit={handleAdjustStock}
              className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl dark:bg-slate-900"
            >
              <h2 className="text-lg font-bold">
                Adjust Stock: {adjustTarget.sku} ({adjustTarget.stockQty} pcs)
              </h2>
              <div className="mt-4 space-y-3">
                <select
                  value={adjType}
                  onChange={(e) => setAdjType(e.target.value as typeof adjType)}
                  className="min-h-[40px] w-full rounded-lg border px-3 text-sm dark:bg-slate-800"
                >
                  <option value="MANUAL_ADJUSTMENT">
                    Manual Adjustment (+/-)
                  </option>
                  <option value="DAMAGE_OUT">
                    Damaged Stock Write-Off (-)
                  </option>
                </select>
                <input
                  type="number"
                  required
                  value={adjDelta}
                  onChange={(e) => setAdjDelta(e.target.value)}
                  placeholder="Quantity delta (e.g. 5 or -2)"
                  className="min-h-[40px] w-full rounded-lg border px-3 text-sm dark:bg-slate-800"
                />
                <input
                  required
                  minLength={3}
                  value={adjReason}
                  onChange={(e) => setAdjReason(e.target.value)}
                  placeholder="Mandatory reason (e.g. Physical count correction)"
                  className="min-h-[40px] w-full rounded-lg border px-3 text-sm dark:bg-slate-800"
                />
              </div>
              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  onClick={() => setAdjustTarget(null)}
                  className="min-h-[40px] flex-1 rounded-lg border px-3 text-sm font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="min-h-[40px] flex-1 rounded-lg bg-blue-700 px-3 text-sm font-semibold text-white"
                >
                  Apply Movement
                </button>
              </div>
            </form>
          </div>
        )}

        <CameraBarcodeModal
          open={showScanner}
          onClose={() => setShowScanner(false)}
          onDetected={(code) => {
            setTab("catalog");
            setQ(code);
          }}
        />
      </div>
    </ErpShell>
  );
}
