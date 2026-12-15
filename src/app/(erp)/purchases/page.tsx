"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Upload,
  Download,
  CheckCircle2,
  AlertTriangle,
  Plus,
} from "lucide-react";
import { ErpShell } from "@/components/ErpShell";
import { inr, formatDateTime } from "@/lib/format";

interface PreviewRow {
  rowNumber: number;
  sku: string;
  productName: string;
  quantity: number;
  action: "CREATE_NEW" | "RESTOCK_EXISTING" | "INVALID";
  errors: string[];
}

export default function PurchasesPage() {
  const [tab, setTab] = useState<"manual" | "import" | "history" | "suppliers">(
    "manual"
  );
  const [suppliers, setSuppliers] = useState<
    Array<{
      id: string;
      name: string;
      phone?: string;
      currentBalancePaise?: number;
    }>
  >([]);
  const [totalPayablePaise, setTotalPayablePaise] = useState(0);
  const [selectedSupId, setSelectedSupId] = useState("");
  const [supStatement, setSupStatement] = useState<{
    supplier: {
      id: string;
      name: string;
      phone: string;
      currentBalancePaise: number;
    };
    entries: Array<{
      id: string;
      entryType: string;
      creditPaise: number;
      debitPaise: number;
      balanceAfterPaise: number;
      description: string;
      createdAt: string;
    }>;
  } | null>(null);
  const [supPayForm, setSupPayForm] = useState({
    amountRupees: "",
    paymentMode: "BANK_TRANSFER",
    referenceNo: "",
    notes: "",
  });
  const [variants, setVariants] = useState<
    Array<{ id: string; sku: string; item: { name: string } }>
  >([]);
  const [purchases, setPurchases] = useState<
    Array<{
      id: string;
      supplierInvNo: string;
      purchaseDate: string;
      grandTotalPaise: number;
      supplier: { name: string };
    }>
  >([]);
  const [importJobs, setImportJobs] = useState<
    Array<{
      id: string;
      fileName: string;
      totalRows: number;
      successRows: number;
      errorRows: number;
      status: string;
      createdAt: string;
      errorReportJson?: Array<{
        rowNumber: number;
        sku: string;
        errors: string[];
      }>;
    }>
  >([]);

  // Manual purchase state
  const [supplierId, setSupplierId] = useState("");
  const [supplierInvNo, setSupplierInvNo] = useState("");
  const [lines, setLines] = useState<
    Array<{
      variantId: string;
      quantity: number;
      unitCost: string;
      gstPercent: number;
    }>
  >([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Import state
  const [fileName, setFileName] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, string>[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<{
    totalRows: number;
    validRows: number;
    invalidRows: number;
    newSkuCount: number;
    restockCount: number;
    rows: PreviewRow[];
  } | null>(null);

  const loadSupplierStatement = useCallback(async (supId: string) => {
    if (!supId) return;
    const res = await fetch(`/api/suppliers/${supId}/ledger`);
    if (res.ok) {
      setSupStatement(await res.json());
    }
  }, []);

  const loadAll = useCallback(async () => {
    const [supRes, varRes, purRes, jobRes] = await Promise.all([
      fetch("/api/suppliers"),
      fetch("/api/variants?pageSize=200"),
      fetch("/api/purchases"),
      fetch("/api/imports/jobs"),
    ]);

    if (supRes.ok) {
      const sj = await supRes.json();
      setSuppliers(sj.data || []);
      setTotalPayablePaise(sj.totalPayablePaise || 0);
      if (sj.data?.[0]?.id) {
        setSupplierId((p) => p || sj.data[0].id);
        setSelectedSupId((p) => p || sj.data[0].id);
      }
    }
    if (varRes.ok) {
      const vj = await varRes.json();
      setVariants(vj.data || []);
      if (vj.data?.[0]?.id && lines.length === 0) {
        setLines([
          {
            variantId: vj.data[0].id,
            quantity: 10,
            unitCost: "50",
            gstPercent: 18,
          },
        ]);
      }
    }
    if (purRes.ok) {
      const pj = await purRes.json();
      setPurchases(pj.data || []);
    }
    if (jobRes.ok) {
      const jj = await jobRes.json();
      setImportJobs(jj.data || []);
    }
  }, [lines.length]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (selectedSupId && tab === "suppliers") {
      loadSupplierStatement(selectedSupId);
    }
  }, [selectedSupId, tab, loadSupplierStatement]);

  const handleSupplierPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSupId) return;
    setStatusMsg(null);
    const idempotencyKey =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `suppay-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const res = await fetch(`/api/suppliers/${selectedSupId}/ledger`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...supPayForm, idempotencyKey }),
    });
    const data = await res.json();
    if (!res.ok) {
      setStatusMsg(data?.error?.message || "Failed to record supplier payment");
      return;
    }
    setSupPayForm({
      amountRupees: "",
      paymentMode: "BANK_TRANSFER",
      referenceNo: "",
      notes: "",
    });
    setStatusMsg("Supplier payment recorded and Payable Khata updated!");
    await loadAll();
    await loadSupplierStatement(selectedSupId);
  };

  const handleManualPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    const res = await fetch("/api/purchases", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ supplierId, supplierInvNo, items: lines }),
    });
    const data = await res.json();
    if (!res.ok) {
      setStatusMsg(data?.error?.message || "Purchase failed");
      return;
    }
    setSupplierInvNo("");
    setStatusMsg(
      `Purchase ${data.purchase.supplierInvNo} recorded and stock updated!`
    );
    loadAll();
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setStatusMsg(null);
    const fd = new FormData();
    fd.append("file", file);
    const res = await fetch("/api/imports/preview", {
      method: "POST",
      body: fd,
    });
    const data = await res.json();
    if (!res.ok) {
      setStatusMsg(data?.error?.message || "Failed to parse file");
      return;
    }
    setFileName(data.fileName);
    setHeaders(data.headers || []);
    setRawRows(data.rawRows || []);
    setPreview(data.preview);
  };

  const handleRevalidateMapping = async () => {
    const res = await fetch("/api/imports/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fileName, rows: rawRows, mapping }),
    });
    if (res.ok) {
      const data = await res.json();
      setPreview(data.preview);
    }
  };

  const handleConfirmImport = async () => {
    setStatusMsg(null);
    const res = await fetch("/api/imports/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fileName, rows: rawRows, mapping }),
    });
    const data = await res.json();
    if (!res.ok) {
      setStatusMsg(data?.error?.message || "Import confirmation failed");
      return;
    }
    setPreview(null);
    setRawRows([]);
    setStatusMsg(
      `Import complete: ${data.job.successRows} rows imported, ${data.job.errorRows} errors.`
    );
    setTab("history");
    loadAll();
  };

  return (
    <ErpShell>
      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            Purchases & Bulk Stock Import
          </h1>
          <p className="text-xs text-slate-500">
            Record supplier invoices or bulk import variants & stock via
            Excel/CSV
          </p>
        </div>

        {statusMsg && (
          <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm text-blue-900">
            {statusMsg}
          </div>
        )}

        <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2 dark:border-slate-800">
          {[
            { id: "manual", label: "Manual Purchase Entry" },
            {
              id: "suppliers",
              label: `Supplier Khata & Payables (${suppliers.length})`,
            },
            { id: "import", label: "Excel / CSV Bulk Import" },
            { id: "history", label: `Import History (${importJobs.length})` },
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

        {tab === "manual" && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <form
              onSubmit={handleManualPurchase}
              className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-7 dark:border-slate-800 dark:bg-slate-900"
            >
              <h2 className="text-base font-bold">New Supplier Purchase</h2>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <select
                  value={supplierId}
                  onChange={(e) => setSupplierId(e.target.value)}
                  className="min-h-[42px] rounded-lg border px-3 text-sm dark:bg-slate-800"
                >
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <input
                  required
                  placeholder="Supplier Invoice # (e.g. SUP/2026/01)"
                  value={supplierInvNo}
                  onChange={(e) => setSupplierInvNo(e.target.value)}
                  className="min-h-[42px] rounded-lg border px-3 text-sm dark:bg-slate-800"
                />
              </div>

              <div className="space-y-2">
                {lines.map((l, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2">
                    <select
                      value={l.variantId}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((x, i) =>
                            i === idx ? { ...x, variantId: e.target.value } : x
                          )
                        )
                      }
                      className="col-span-6 min-h-[40px] rounded-lg border px-2 text-xs dark:bg-slate-800"
                    >
                      {variants.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.sku} — {v.item.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min="1"
                      value={l.quantity}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((x, i) =>
                            i === idx
                              ? { ...x, quantity: Number(e.target.value) }
                              : x
                          )
                        )
                      }
                      placeholder="Qty"
                      className="col-span-2 min-h-[40px] rounded-lg border px-2 text-xs dark:bg-slate-800"
                    />
                    <input
                      type="number"
                      step="0.01"
                      value={l.unitCost}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((x, i) =>
                            i === idx ? { ...x, unitCost: e.target.value } : x
                          )
                        )
                      }
                      placeholder="Cost ₹"
                      className="col-span-2 min-h-[40px] rounded-lg border px-2 text-xs dark:bg-slate-800"
                    />
                    <input
                      type="number"
                      value={l.gstPercent}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((x, i) =>
                            i === idx
                              ? { ...x, gstPercent: Number(e.target.value) }
                              : x
                          )
                        )
                      }
                      placeholder="GST%"
                      className="col-span-2 min-h-[40px] rounded-lg border px-2 text-xs dark:bg-slate-800"
                    />
                  </div>
                ))}
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() =>
                    variants[0] &&
                    setLines((p) => [
                      ...p,
                      {
                        variantId: variants[0]!.id,
                        quantity: 5,
                        unitCost: "50",
                        gstPercent: 18,
                      },
                    ])
                  }
                  className="inline-flex min-h-[40px] items-center gap-1 rounded-lg border px-3 text-xs font-semibold"
                >
                  <Plus className="h-3.5 w-3.5" /> Add Row
                </button>
                <button
                  type="submit"
                  className="min-h-[40px] flex-1 rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800"
                >
                  Save Purchase & Add Stock
                </button>
              </div>
            </form>

            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-5 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="mb-3 text-base font-bold">Recent Purchases</h2>
              <div className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
                {purchases.map((p) => (
                  <div key={p.id} className="flex justify-between py-2.5">
                    <div>
                      <p className="font-bold">{p.supplierInvNo}</p>
                      <p className="text-slate-500">
                        {p.supplier.name} • {formatDateTime(p.purchaseDate)}
                      </p>
                    </div>
                    <span className="tabular-nums font-bold">
                      {inr(p.grandTotalPaise)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === "import" && (
          <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold">
                  Step 1 & 2: Download Template & Upload Sheet
                </h2>
                <p className="text-xs text-slate-500">
                  Supports .xlsx and .csv with duplicate SKU/barcode detection
                  and preview
                </p>
              </div>
              <div className="flex gap-2">
                <a
                  href="/api/imports/template?format=xlsx"
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold"
                >
                  <Download className="h-3.5 w-3.5" /> Excel Template
                </a>
                <a
                  href="/api/imports/template?format=csv"
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold"
                >
                  <Download className="h-3.5 w-3.5" /> CSV Template
                </a>
              </div>
            </div>

            <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 p-8 hover:border-blue-500 dark:border-slate-700">
              <Upload className="h-8 w-8 text-blue-600" />
              <span className="mt-2 text-sm font-semibold">
                {fileName
                  ? `Loaded: ${fileName}`
                  : "Click to upload .xlsx or .csv stock file"}
              </span>
              <input
                type="file"
                accept=".xlsx,.csv"
                onChange={handleFileUpload}
                className="hidden"
              />
            </label>

            {headers.length > 0 && (
              <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-800">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-bold">
                    Column Mapping (Optional Override)
                  </span>
                  <button
                    type="button"
                    onClick={handleRevalidateMapping}
                    className="rounded bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white"
                  >
                    Re-validate Preview
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                  {["sku", "productName", "retailPrice", "quantity"].map(
                    (field) => (
                      <div key={field}>
                        <span className="block font-semibold text-slate-600">
                          {field}
                        </span>
                        <select
                          value={mapping[field] || field}
                          onChange={(e) =>
                            setMapping({ ...mapping, [field]: e.target.value })
                          }
                          className="mt-1 w-full rounded border px-2 py-1 dark:bg-slate-900"
                        >
                          {headers.map((h) => (
                            <option key={h} value={h}>
                              {h}
                            </option>
                          ))}
                        </select>
                      </div>
                    )
                  )}
                </div>
              </div>
            )}

            {preview && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-2 text-xs font-bold">
                    <span className="rounded-full bg-slate-100 px-3 py-1">
                      Total: {preview.totalRows}
                    </span>
                    <span className="rounded-full bg-emerald-100 px-3 py-1 text-emerald-800">
                      Valid: {preview.validRows} ({preview.newSkuCount} new,{" "}
                      {preview.restockCount} restock)
                    </span>
                    <span className="rounded-full bg-red-100 px-3 py-1 text-red-800">
                      Errors: {preview.invalidRows}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={preview.validRows === 0}
                    onClick={handleConfirmImport}
                    className="min-h-[40px] rounded-lg bg-blue-700 px-4 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50"
                  >
                    Confirm & Import {preview.validRows} Valid Rows
                  </button>
                </div>

                <div className="max-h-72 overflow-y-auto rounded-lg border">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-[11px] uppercase">
                      <tr>
                        <th className="p-2">Row</th>
                        <th className="p-2">SKU</th>
                        <th className="p-2">Product</th>
                        <th className="p-2">Qty</th>
                        <th className="p-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {preview.rows.map((r) => (
                        <tr key={r.rowNumber}>
                          <td className="p-2">{r.rowNumber}</td>
                          <td className="p-2 font-bold">{r.sku}</td>
                          <td className="p-2">{r.productName || "-"}</td>
                          <td className="p-2">{r.quantity}</td>
                          <td className="p-2">
                            {r.errors.length === 0 ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700">
                                <CheckCircle2 className="h-3.5 w-3.5" />{" "}
                                {r.action}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-red-700">
                                <AlertTriangle className="h-3.5 w-3.5" />{" "}
                                {r.errors.join("; ")}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {tab === "history" && (
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <table className="w-full text-left text-xs">
              <thead className="border-b bg-slate-50 text-[11px] uppercase">
                <tr>
                  <th className="p-3">Date</th>
                  <th className="p-3">File</th>
                  <th className="p-3">Status</th>
                  <th className="p-3 text-right">Imported / Errors</th>
                  <th className="p-3">Error Details</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {importJobs.map((j) => (
                  <tr key={j.id}>
                    <td className="p-3">{formatDateTime(j.createdAt)}</td>
                    <td className="p-3 font-semibold">{j.fileName}</td>
                    <td className="p-3">{j.status}</td>
                    <td className="p-3 text-right">
                      {j.successRows} ok / {j.errorRows} err
                    </td>
                    <td className="p-3 text-red-600">
                      {j.errorReportJson && j.errorReportJson.length > 0
                        ? j.errorReportJson
                            .slice(0, 3)
                            .map(
                              (e) =>
                                `Row ${e.rowNumber}: ${e.errors.join(", ")}`
                            )
                            .join(" | ")
                        : "None"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === "suppliers" && (
          <div className="space-y-5">
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-900 dark:bg-amber-950/30">
              <span className="text-xs font-semibold text-amber-800">
                Total Distributor Payable (All Active Suppliers)
              </span>
              <p className="tabular-nums mt-1 text-2xl font-bold text-amber-900 dark:text-amber-200">
                {inr(totalPayablePaise)}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="space-y-2 rounded-xl border bg-white p-4 lg:col-span-4 dark:border-slate-800 dark:bg-slate-900">
                <h2 className="text-sm font-bold">Distributors & Suppliers</h2>
                <div className="divide-y text-xs">
                  {suppliers.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSelectedSupId(s.id)}
                      className={`flex w-full items-center justify-between py-2.5 text-left ${
                        selectedSupId === s.id
                          ? "font-bold text-blue-700"
                          : "text-slate-700 dark:text-slate-300"
                      }`}
                    >
                      <span>{s.name}</span>
                      <span className="tabular-nums font-bold">
                        {inr(s.currentBalancePaise ?? 0)}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-4 lg:col-span-8">
                <form
                  onSubmit={handleSupplierPayment}
                  className="space-y-3 rounded-xl border bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
                >
                  <h3 className="text-sm font-bold">
                    Record Payment to{" "}
                    {supStatement?.supplier.name || "Selected Supplier"}
                  </h3>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                    <input
                      required
                      type="number"
                      step="0.01"
                      min="1"
                      placeholder="Amount (Rs.)"
                      value={supPayForm.amountRupees}
                      onChange={(e) =>
                        setSupPayForm({
                          ...supPayForm,
                          amountRupees: e.target.value,
                        })
                      }
                      className="min-h-[38px] rounded border px-3 text-xs dark:bg-slate-800"
                    />
                    <select
                      value={supPayForm.paymentMode}
                      onChange={(e) =>
                        setSupPayForm({
                          ...supPayForm,
                          paymentMode: e.target.value,
                        })
                      }
                      className="min-h-[38px] rounded border px-2 text-xs dark:bg-slate-800"
                    >
                      <option value="BANK_TRANSFER">NEFT / Bank</option>
                      <option value="UPI">UPI</option>
                      <option value="CASH">Cash</option>
                    </select>
                    <input
                      placeholder="UTR / Ref #"
                      value={supPayForm.referenceNo}
                      onChange={(e) =>
                        setSupPayForm({
                          ...supPayForm,
                          referenceNo: e.target.value,
                        })
                      }
                      className="min-h-[38px] rounded border px-3 text-xs dark:bg-slate-800"
                    />
                    <button
                      type="submit"
                      className="min-h-[38px] rounded-lg bg-blue-700 px-3 text-xs font-semibold text-white"
                    >
                      Pay Supplier
                    </button>
                  </div>
                </form>

                {supStatement && (
                  <div className="overflow-x-auto rounded-xl border bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                    <div className="mb-2 flex items-center justify-between">
                      <h3 className="text-sm font-bold">
                        Supplier Payable Ledger — {supStatement.supplier.name}
                      </h3>
                      <span className="tabular-nums text-xs font-bold text-amber-700">
                        Payable:{" "}
                        {inr(supStatement.supplier.currentBalancePaise)}
                      </span>
                    </div>
                    <table className="w-full text-left text-xs">
                      <thead className="border-b bg-slate-50 dark:bg-slate-800">
                        <tr>
                          <th className="p-2">Date</th>
                          <th className="p-2">Type</th>
                          <th className="p-2">Description</th>
                          <th className="p-2 text-right">Purchase (+)</th>
                          <th className="p-2 text-right">Paid/Ret (-)</th>
                          <th className="p-2 text-right">Balance</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {supStatement.entries.map((entry) => (
                          <tr key={entry.id}>
                            <td className="p-2">
                              {formatDateTime(entry.createdAt)}
                            </td>
                            <td className="p-2 font-semibold">
                              {entry.entryType}
                            </td>
                            <td className="p-2">{entry.description}</td>
                            <td className="tabular-nums p-2 text-right">
                              {entry.creditPaise > 0
                                ? inr(entry.creditPaise)
                                : "-"}
                            </td>
                            <td className="tabular-nums p-2 text-right text-emerald-700">
                              {entry.debitPaise > 0
                                ? inr(entry.debitPaise)
                                : "-"}
                            </td>
                            <td className="tabular-nums p-2 text-right font-bold">
                              {inr(entry.balanceAfterPaise)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </ErpShell>
  );
}
