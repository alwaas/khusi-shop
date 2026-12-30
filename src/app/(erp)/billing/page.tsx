"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Search,
  Plus,
  Minus,
  Trash2,
  Printer,
  Download,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  WifiOff,
  QrCode,
  Camera,
  History,
  X,
} from "lucide-react";
import { ErpShell } from "@/components/ErpShell";
import { UpiQrCode } from "@/components/UpiQrCode";
import { CameraBarcodeModal } from "@/components/CameraBarcodeModal";
import { formatDateTime, inr, paiseToRupeesInput } from "@/lib/format";
import {
  enqueueOfflineBill,
  listOfflineBills,
  loadCatalogSnapshot,
  removeOfflineBill,
  saveCatalogSnapshot,
  syncOfflineBillingQueue,
  type OfflineQueuedBill,
} from "@/lib/offline-queue";
import { buildUpiDeepLink } from "@/lib/upi";

interface VariantDto {
  id: string;
  sku: string;
  barcode: string | null;
  variantName: string;
  colour: string;
  qualityGrade: string;
  retailPricePaise: number;
  wholesalePricePaise: number;
  bulkPricePaise: number;
  bulkMinQty: number;
  stockQty: number;
  item: {
    name: string;
    gstPercent: number;
    taxInclusive: boolean;
    hsnCode: string;
    brand: { name: string };
    model: { name: string } | null;
  };
}

interface CustomerDto {
  id: string;
  name: string;
  phone: string;
  pricingTier: "RETAIL" | "WHOLESALE" | "BULK";
  currentBalancePaise: number;
  creditLimitPaise: number;
  isWalkIn: boolean;
  stateCode: string;
}

interface CartLine {
  variant: VariantDto;
  quantity: number;
  unitPricePaiseOverride: number | null;
  discountPaise: number;
}

export default function BillingPage() {
  const [variants, setVariants] = useState<VariantDto[]>([]);
  const [customers, setCustomers] = useState<CustomerDto[]>([]);
  const [search, setSearch] = useState("");
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [pricingTierOverride, setPricingTierOverride] = useState<
    "AUTO" | "RETAIL" | "WHOLESALE" | "BULK"
  >("AUTO");
  const [isInterState, setIsInterState] = useState(false);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [invoiceDiscountRupees, setInvoiceDiscountRupees] = useState("0");
  const [paymentMode, setPaymentMode] = useState<
    "CASH" | "UPI" | "BANK_TRANSFER" | "CARD" | "OTHER"
  >("CASH");
  const [paidRupees, setPaidRupees] = useState("");
  const [utrRef, setUtrRef] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastCreatedSale, setLastCreatedSale] = useState<{
    id: string;
    invoiceNumber: string;
    grandTotalPaise: number;
    paidPaise: number;
    duePaise: number;
    customer: { name: string; phone: string };
    lateFeePolicyMsg?: string;
  } | null>(null);
  const [shopUpi, setShopUpi] = useState<{
    vpa: string;
    payeeName: string;
  } | null>(null);
  const [showQr, setShowQr] = useState(false);
  const [showScanner, setShowScanner] = useState(false);
  const [showRecentBills, setShowRecentBills] = useState(false);
  const [showQuotes, setShowQuotes] = useState(false);
  const [quotes, setQuotes] = useState<
    Array<{
      id: string;
      quoteNumber: string;
      grandTotalPaise: number;
      status: string;
      validUntil: string;
      customer: { name: string; phone: string };
      convertedSale: { id: string; invoiceNumber: string } | null;
    }>
  >([]);
  const [lastCreatedQuote, setLastCreatedQuote] = useState<{
    id: string;
    quoteNumber: string;
    grandTotalPaise: number;
  } | null>(null);
  const [recentSearch, setRecentSearch] = useState("");
  const [recentBills, setRecentBills] = useState<
    Array<{
      id: string;
      invoiceNumber: string;
      grandTotalPaise: number;
      duePaise: number;
      createdAt: string;
      customer: { name: string; phone: string };
    }>
  >([]);
  const [offlineQueue, setOfflineQueue] = useState<OfflineQueuedBill[]>([]);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);

  const loadRecentBills = useCallback(async (q = "") => {
    try {
      const res = await fetch(
        `/api/sales?pageSize=20&q=${encodeURIComponent(q)}`
      );
      if (res.ok) {
        const json = await res.json();
        setRecentBills(json.data || []);
      }
    } catch {
      // Offline mode safely leaves recent list empty
    }
  }, []);

  const loadQuotes = useCallback(async () => {
    try {
      const res = await fetch("/api/quotations");
      if (res.ok) {
        const json = await res.json();
        setQuotes(json.data || []);
      }
    } catch {
      // Offline mode safely leaves quote list empty
    }
  }, []);

  const refreshOfflineQueue = useCallback(async () => {
    const bills = await listOfflineBills().catch(() => []);
    setOfflineQueue(bills);
  }, []);

  const loadCatalog = useCallback(async () => {
    try {
      const [varRes, custRes, setRes] = await Promise.all([
        fetch("/api/variants?pageSize=200"),
        fetch("/api/customers"),
        fetch("/api/admin/settings"),
      ]);
      if (varRes.ok && custRes.ok) {
        const vJson = await varRes.json();
        const cJson = await custRes.json();
        const sJson = setRes.ok ? await setRes.json() : null;
        setVariants(vJson.data || []);
        setCustomers(cJson.data || []);
        if (sJson?.settings) {
          setShopUpi({
            vpa: sJson.settings.upiVpa,
            payeeName: sJson.settings.upiPayeeName,
          });
        }
        const walkIn = (cJson.data || []).find((c: CustomerDto) => c.isWalkIn);
        setSelectedCustomerId(
          (prev) => prev || walkIn?.id || cJson.data?.[0]?.id || ""
        );

        await saveCatalogSnapshot("variants", vJson.data || []);
        await saveCatalogSnapshot("customers", cJson.data || []);
      }
    } catch {
      // Load from IndexedDB snapshot when offline
      const cachedVars = await loadCatalogSnapshot<VariantDto[]>("variants");
      const cachedCusts = await loadCatalogSnapshot<CustomerDto[]>("customers");
      if (cachedVars) setVariants(cachedVars);
      if (cachedCusts) {
        setCustomers(cachedCusts);
        const walkIn = cachedCusts.find((c) => c.isWalkIn);
        setSelectedCustomerId(
          (prev) => prev || walkIn?.id || cachedCusts[0]?.id || ""
        );
      }
    }
  }, []);

  useEffect(() => {
    loadCatalog();
    refreshOfflineQueue();
  }, [loadCatalog, refreshOfflineQueue]);

  // Keyboard shortcut F2 -> focus barcode/product search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F2") {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) ?? null,
    [customers, selectedCustomerId]
  );

  const effectiveTier = useMemo(() => {
    if (pricingTierOverride !== "AUTO") return pricingTierOverride;
    return selectedCustomer?.pricingTier ?? "RETAIL";
  }, [pricingTierOverride, selectedCustomer]);

  const filteredVariants = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return variants.slice(0, 18);
    return variants
      .filter(
        (v) =>
          v.sku.toLowerCase().includes(q) ||
          (v.barcode && v.barcode.toLowerCase().includes(q)) ||
          v.item.name.toLowerCase().includes(q) ||
          v.variantName.toLowerCase().includes(q) ||
          v.item.brand.name.toLowerCase().includes(q) ||
          (v.item.model?.name.toLowerCase().includes(q) ?? false)
      )
      .slice(0, 20);
  }, [variants, search]);

  const resolveLineUnitPaise = useCallback(
    (line: CartLine): number => {
      if (line.unitPricePaiseOverride !== null)
        return line.unitPricePaiseOverride;
      if (
        line.quantity >= line.variant.bulkMinQty &&
        line.variant.bulkPricePaise > 0
      ) {
        return line.variant.bulkPricePaise;
      }
      if (effectiveTier === "BULK" && line.variant.bulkPricePaise > 0) {
        return line.variant.bulkPricePaise;
      }
      if (effectiveTier === "WHOLESALE")
        return line.variant.wholesalePricePaise;
      return line.variant.retailPricePaise;
    },
    [effectiveTier]
  );

  const addVariantToCart = useCallback((variant: VariantDto) => {
    setErrorMsg(null);
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.variant.id === variant.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx]!, quantity: next[idx]!.quantity + 1 };
        return next;
      }
      return [
        ...prev,
        {
          variant,
          quantity: 1,
          unitPricePaiseOverride: null,
          discountPaise: 0,
        },
      ];
    });
  }, []);

  const handleBarcodeEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const q = search.trim().toUpperCase();
    if (!q) return;
    const exact = variants.find(
      (v) => v.barcode?.toUpperCase() === q || v.sku.toUpperCase() === q
    );
    if (exact) {
      addVariantToCart(exact);
      setSearch("");
    } else if (filteredVariants[0]) {
      addVariantToCart(filteredVariants[0]);
      setSearch("");
    }
  };

  const totals = useMemo(() => {
    let subtotalPaise = 0;
    let taxPaise = 0;
    let grandPaise = 0;

    for (const line of cart) {
      const unitPaise = resolveLineUnitPaise(line);
      const gross = unitPaise * line.quantity - line.discountPaise;
      const net = Math.max(0, gross);
      const gst = Math.round((net * line.variant.item.gstPercent) / 100);
      subtotalPaise += net;
      taxPaise += gst;
      grandPaise += line.variant.item.taxInclusive ? net : net + gst;
    }

    const invDiscPaise = Math.max(
      0,
      Math.round((Number(invoiceDiscountRupees) || 0) * 100)
    );
    const finalTotalPaise = Math.max(0, grandPaise - invDiscPaise);
    return { subtotalPaise, taxPaise, finalTotalPaise };
  }, [cart, resolveLineUnitPaise, invoiceDiscountRupees]);

  useEffect(() => {
    // Auto-fill full paid amount for walk-in customers
    if (selectedCustomer?.isWalkIn) {
      setPaidRupees(paiseToRupeesInput(totals.finalTotalPaise));
    }
  }, [selectedCustomer, totals.finalTotalPaise]);

  const handleSubmitBill = async () => {
    setErrorMsg(null);
    if (!selectedCustomer) {
      setErrorMsg("Please select a customer");
      return;
    }
    if (cart.length === 0) {
      setErrorMsg("Add at least one item to generate a bill");
      return;
    }

    const effectivePaidRupees =
      paidRupees.trim() !== ""
        ? paidRupees.trim()
        : selectedCustomer.isWalkIn
          ? paiseToRupeesInput(totals.finalTotalPaise)
          : "0";

    const idempotencyKey =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `bill-${Date.now()}-${Math.random().toString(36).slice(2)}`;

    const payload = {
      customerId: selectedCustomer.id,
      idempotencyKey,
      pricingTierOverride:
        pricingTierOverride === "AUTO" ? undefined : pricingTierOverride,
      isInterState,
      invoiceDiscountRupees: invoiceDiscountRupees || "0",
      paidRupees: effectivePaidRupees,
      paymentMode,
      utrReference: utrRef.trim() || undefined,
      dueDate: dueDate || null,
      syncedFromOffline: false as const,
      items: cart.map((l) => ({
        variantId: l.variant.id,
        quantity: l.quantity,
        unitPriceRupeesOverride:
          l.unitPricePaiseOverride !== null
            ? paiseToRupeesInput(l.unitPricePaiseOverride)
            : null,
        discountRupees: paiseToRupeesInput(l.discountPaise),
      })),
    };

    setSubmitting(true);
    try {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        await enqueueOfflineBill({
          clientOperationId: idempotencyKey,
          createdAt: new Date().toISOString(),
          status: "PENDING",
          customerName: selectedCustomer.name,
          estimatedTotalPaise: totals.finalTotalPaise,
          payload: { ...payload, syncedFromOffline: true },
        });
        await refreshOfflineQueue();
        setCart([]);
        setUtrRef("");
        setSyncNotice(
          "Saved to Offline Billing Queue. Will sync automatically when internet returns."
        );
        return;
      }

      const res = await fetch("/api/sales", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error?.message || "Failed to create bill");
        return;
      }

      setLastCreatedSale(data.sale);
      setCart([]);
      setInvoiceDiscountRupees("0");
      setUtrRef("");
      await loadCatalog();
    } catch {
      // Network failure during request -> queue safely in IndexedDB
      await enqueueOfflineBill({
        clientOperationId: idempotencyKey,
        createdAt: new Date().toISOString(),
        status: "PENDING",
        customerName: selectedCustomer.name,
        estimatedTotalPaise: totals.finalTotalPaise,
        payload: { ...payload, syncedFromOffline: true },
      });
      await refreshOfflineQueue();
      setCart([]);
      setSyncNotice(
        "Connection lost — Bill safely queued offline for idempotent sync."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveEstimate = async () => {
    setErrorMsg(null);
    if (!selectedCustomer || cart.length === 0) {
      setErrorMsg("Select a customer and add items to save an estimate");
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/quotations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId: selectedCustomer.id,
          pricingTierOverride:
            pricingTierOverride === "AUTO" ? undefined : pricingTierOverride,
          isInterState,
          invoiceDiscountRupees: invoiceDiscountRupees || "0",
          validDays: 7,
          items: cart.map((l) => ({
            variantId: l.variant.id,
            quantity: l.quantity,
            unitPriceRupeesOverride:
              l.unitPricePaiseOverride !== null
                ? paiseToRupeesInput(l.unitPricePaiseOverride)
                : null,
            discountRupees: paiseToRupeesInput(l.discountPaise),
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data?.error?.message || "Failed to save estimate");
        return;
      }
      setLastCreatedQuote(data.quotation);
      setCart([]);
      setSyncNotice(
        `Estimate ${data.quotation.quoteNumber} saved without deducting stock.`
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleConvertQuote = async (quoteId: string) => {
    setErrorMsg(null);
    const quoteObj = quotes.find((q) => q.id === quoteId);
    const res = await fetch(`/api/quotations/${quoteId}/convert`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        paidRupees:
          quoteObj && quoteObj.grandTotalPaise > 0
            ? paiseToRupeesInput(quoteObj.grandTotalPaise)
            : "0",
        paymentMode: "CASH",
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setErrorMsg(data?.error?.message || "Failed to convert estimate");
      return;
    }
    setShowQuotes(false);
    setLastCreatedSale(data.sale);
    loadCatalog();
    loadQuotes();
  };

  const handleDetectedBarcode = useCallback(
    (code: string) => {
      const clean = code.trim().toUpperCase();
      const exact = variants.find(
        (v) =>
          v.barcode?.toUpperCase() === clean || v.sku.toUpperCase() === clean
      );
      if (exact) {
        addVariantToCart(exact);
        setSearch("");
      } else {
        setSearch(code.trim());
      }
    },
    [variants, addVariantToCart]
  );

  const handleManualSync = async () => {
    const res = await syncOfflineBillingQueue();
    await refreshOfflineQueue();
    await loadCatalog();
    setSyncNotice(
      `Sync complete: ${res.synced} synced, ${res.conflicts} conflicts, ${res.failed} failed.`
    );
  };

  const upiUri = useMemo(() => {
    if (!shopUpi?.vpa || totals.finalTotalPaise <= 0) return "";
    return buildUpiDeepLink({
      vpa: shopUpi.vpa,
      payeeName: shopUpi.payeeName,
      amountPaise: BigInt(totals.finalTotalPaise),
      transactionNote: `Khusi Shop Bill`,
    });
  }, [shopUpi, totals.finalTotalPaise]);

  return (
    <ErpShell
      onRealtimeEvent={(ev) => {
        if (ev.eventType === "stock.updated") loadCatalog();
      }}
    >
      <div className="space-y-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
              Fast Counter Billing (POS)
            </h1>
            <p className="text-xs text-slate-500">
              Press{" "}
              <kbd className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold dark:bg-slate-800">
                F2
              </kbd>{" "}
              to scan barcode or search SKUs • Offline-tolerant queue active
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setShowQuotes(true);
                loadQuotes();
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-800 hover:bg-blue-100"
            >
              Estimates / Quotes
            </button>
            <button
              type="button"
              onClick={() => {
                setShowRecentBills(true);
                loadRecentBills(recentSearch);
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <History className="h-4 w-4" />
              Recent Bills / Reprint
            </button>
            {offlineQueue.some(
              (b) => b.status === "PENDING" || b.status === "CONFLICT"
            ) && (
              <button
                type="button"
                onClick={handleManualSync}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-700"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Sync Offline Queue (
                {offlineQueue.filter((b) => b.status === "PENDING").length})
              </button>
            )}
          </div>
        </div>

        {syncNotice && (
          <div className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <div className="flex items-center gap-2">
              <WifiOff className="h-4 w-4 shrink-0" />
              <span>{syncNotice}</span>
            </div>
            <button
              type="button"
              onClick={() => setSyncNotice(null)}
              className="text-xs font-bold underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left: Product Search & Grid */}
          <div className="space-y-4 lg:col-span-7">
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-slate-400" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    onKeyDown={handleBarcodeEnter}
                    placeholder="Scan Barcode or search product, brand, model, SKU..."
                    aria-label="Scan barcode or search items"
                    className="min-h-[46px] w-full rounded-lg border border-slate-300 bg-slate-50 pl-10 pr-4 text-sm text-slate-900 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setShowScanner(true)}
                  aria-label="Camera barcode scan"
                  className="inline-flex min-h-[46px] items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Camera className="h-4 w-4 text-blue-700" />
                  <span className="hidden sm:inline">Camera</span>
                </button>
              </div>

              <div className="mt-4 grid max-h-[520px] grid-cols-1 gap-2.5 overflow-y-auto sm:grid-cols-2">
                {filteredVariants.map((v) => {
                  const displayPrice =
                    effectiveTier === "WHOLESALE"
                      ? v.wholesalePricePaise
                      : effectiveTier === "BULK"
                        ? v.bulkPricePaise
                        : v.retailPricePaise;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => addVariantToCart(v)}
                      className="flex flex-col justify-between rounded-xl border border-slate-200 p-3 text-left transition hover:border-blue-500 hover:bg-blue-50/40 dark:border-slate-800 dark:hover:bg-slate-800/70"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs font-bold text-blue-700 dark:text-blue-400">
                            {v.sku}
                          </span>
                          <span
                            className={`tabular-nums rounded-full px-2 py-0.5 text-[11px] font-bold ${
                              v.stockQty <= 0
                                ? "bg-red-100 text-red-700"
                                : v.stockQty <= 5
                                  ? "bg-amber-100 text-amber-800"
                                  : "bg-emerald-100 text-emerald-800"
                            }`}
                          >
                            Stock: {v.stockQty}
                          </span>
                        </div>
                        <p className="mt-1 line-clamp-1 text-sm font-semibold text-slate-900 dark:text-white">
                          {v.item.name}
                        </p>
                        <p className="text-xs text-slate-500">
                          {v.item.brand.name} • {v.variantName} ({v.colour})
                        </p>
                      </div>
                      <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-2 dark:border-slate-800">
                        <span className="tabular-nums text-sm font-bold text-slate-900 dark:text-white">
                          {inr(displayPrice)}
                        </span>
                        <span className="text-[11px] text-slate-500">
                          GST {v.item.gstPercent}%
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right: Active Bill Cart & Payment */}
          <div className="space-y-4 lg:col-span-5">
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="bill-customer"
                    className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300"
                  >
                    Customer (Grahak)
                  </label>
                  <select
                    id="bill-customer"
                    value={selectedCustomerId}
                    onChange={(e) => setSelectedCustomerId(e.target.value)}
                    className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                  >
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.pricingTier})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="bill-tier"
                    className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300"
                  >
                    Pricing Mode
                  </label>
                  <select
                    id="bill-tier"
                    value={pricingTierOverride}
                    onChange={(e) =>
                      setPricingTierOverride(
                        e.target.value as typeof pricingTierOverride
                      )
                    }
                    className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="AUTO">
                      Auto ({selectedCustomer?.pricingTier || "RETAIL"})
                    </option>
                    <option value="RETAIL">Retail</option>
                    <option value="WHOLESALE">Wholesale</option>
                    <option value="BULK">Bulk</option>
                  </select>
                </div>
              </div>

              {selectedCustomer && !selectedCustomer.isWalkIn && (
                <div className="mt-2 flex items-center justify-between rounded-lg bg-slate-50 px-3 py-1.5 text-xs dark:bg-slate-800">
                  <span>Current Udhaar Balance:</span>
                  <span className="tabular-nums font-bold text-amber-700 dark:text-amber-400">
                    {inr(selectedCustomer.currentBalancePaise)}
                  </span>
                </div>
              )}

              {/* Cart Items */}
              <div className="mt-4 max-h-64 space-y-2 overflow-y-auto border-y border-slate-100 py-3 dark:border-slate-800">
                {cart.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-400">
                    No items in bill. Click an item or scan barcode.
                  </p>
                ) : (
                  cart.map((line) => {
                    const unitPaise = resolveLineUnitPaise(line);
                    return (
                      <div
                        key={line.variant.id}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 p-2 dark:border-slate-800"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                            {line.variant.item.name} ({line.variant.variantName}
                            )
                          </p>
                          <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-500">
                            <span>{line.variant.sku}</span>
                            <input
                              type="number"
                              step="0.01"
                              aria-label={`Rate for ${line.variant.sku}`}
                              value={paiseToRupeesInput(unitPaise)}
                              onChange={(e) => {
                                const val = Math.max(
                                  0,
                                  Math.round(
                                    (Number(e.target.value) || 0) * 100
                                  )
                                );
                                setCart((prev) =>
                                  prev.map((c) =>
                                    c.variant.id === line.variant.id
                                      ? { ...c, unitPricePaiseOverride: val }
                                      : c
                                  )
                                );
                              }}
                              className="tabular-nums w-20 rounded border border-slate-200 px-1.5 py-0.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                            />
                          </div>
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            aria-label="Decrease quantity"
                            onClick={() =>
                              setCart((prev) =>
                                prev
                                  .map((c) =>
                                    c.variant.id === line.variant.id
                                      ? { ...c, quantity: c.quantity - 1 }
                                      : c
                                  )
                                  .filter((c) => c.quantity > 0)
                              )
                            }
                            className="flex h-8 w-8 items-center justify-center rounded border border-slate-200 hover:bg-slate-100 dark:border-slate-700"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="tabular-nums w-7 text-center text-xs font-bold">
                            {line.quantity}
                          </span>
                          <button
                            type="button"
                            aria-label="Increase quantity"
                            onClick={() =>
                              setCart((prev) =>
                                prev.map((c) =>
                                  c.variant.id === line.variant.id
                                    ? { ...c, quantity: c.quantity + 1 }
                                    : c
                                )
                              )
                            }
                            className="flex h-8 w-8 items-center justify-center rounded border border-slate-200 hover:bg-slate-100 dark:border-slate-700"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label="Remove item"
                            onClick={() =>
                              setCart((prev) =>
                                prev.filter(
                                  (c) => c.variant.id !== line.variant.id
                                )
                              )
                            }
                            className="flex h-8 w-8 items-center justify-center rounded text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Totals & Payment */}
              <div className="mt-3 space-y-2 text-xs">
                <div className="flex justify-between text-slate-600 dark:text-slate-300">
                  <span>Taxable Subtotal</span>
                  <span className="tabular-nums font-semibold">
                    {inr(totals.subtotalPaise)}
                  </span>
                </div>
                <div className="flex justify-between text-slate-600 dark:text-slate-300">
                  <span>GST ({isInterState ? "IGST" : "CGST + SGST"})</span>
                  <span className="tabular-nums font-semibold">
                    {inr(totals.taxPaise)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <label className="text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={isInterState}
                      onChange={(e) => setIsInterState(e.target.checked)}
                      className="mr-1.5"
                    />
                    Inter-State (IGST)
                  </label>
                  <div className="flex items-center gap-1.5">
                    <span>Discount ₹</span>
                    <input
                      type="number"
                      min="0"
                      value={invoiceDiscountRupees}
                      onChange={(e) => setInvoiceDiscountRupees(e.target.value)}
                      className="tabular-nums w-20 rounded border border-slate-300 px-2 py-1 text-right dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-slate-200 pt-2 text-base font-bold text-slate-900 dark:border-slate-700 dark:text-white">
                  <span>Grand Total</span>
                  <span className="tabular-nums text-blue-700 dark:text-blue-400">
                    {inr(totals.finalTotalPaise)}
                  </span>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="pay-mode"
                    className="mb-1 block text-[11px] font-semibold text-slate-600"
                  >
                    Payment Mode
                  </label>
                  <select
                    id="pay-mode"
                    value={paymentMode}
                    onChange={(e) =>
                      setPaymentMode(e.target.value as typeof paymentMode)
                    }
                    className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="CASH">Cash</option>
                    <option value="UPI">UPI / QR</option>
                    <option value="BANK_TRANSFER">Bank Transfer</option>
                    <option value="CARD">Card</option>
                    <option value="OTHER">Other</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="paid-amt"
                    className="mb-1 block text-[11px] font-semibold text-slate-600"
                  >
                    Paid Now (₹)
                  </label>
                  <input
                    id="paid-amt"
                    type="number"
                    step="0.01"
                    min="0"
                    value={paidRupees}
                    onChange={(e) => setPaidRupees(e.target.value)}
                    placeholder="0.00"
                    className="tabular-nums min-h-[40px] w-full rounded-lg border border-slate-300 px-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              {!selectedCustomer?.isWalkIn && (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setPaidRupees(paiseToRupeesInput(totals.finalTotalPaise))
                    }
                    className="rounded-md bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-200"
                  >
                    Full Paid
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaidRupees("0")}
                    className="rounded-md bg-amber-100 px-2.5 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-200"
                  >
                    Full Udhaar (₹0)
                  </button>
                  <input
                    type="date"
                    aria-label="Udhaar Due Date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="rounded-md border border-slate-300 px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              )}

              {paymentMode === "UPI" && (
                <div className="mt-3 space-y-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={utrRef}
                      onChange={(e) => setUtrRef(e.target.value)}
                      placeholder="Optional UPI UTR / Ref #"
                      className="min-h-[38px] flex-1 rounded-lg border border-slate-300 px-2.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                    <button
                      type="button"
                      onClick={() => setShowQr((s) => !s)}
                      className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-3 text-xs font-semibold text-blue-700"
                    >
                      <QrCode className="h-3.5 w-3.5" />
                      {showQr ? "Hide QR" : "Show UPI QR"}
                    </button>
                  </div>
                  {showQr && upiUri && (
                    <div className="flex justify-center pt-1">
                      <UpiQrCode
                        uri={upiUri}
                        size={150}
                        label={`Pay ${inr(totals.finalTotalPaise)}`}
                      />
                    </div>
                  )}
                </div>
              )}

              <button
                type="button"
                disabled={submitting || cart.length === 0}
                onClick={handleSubmitBill}
                className="mt-4 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-3 text-sm font-bold text-white shadow-md transition hover:bg-blue-800 disabled:opacity-50"
              >
                {submitting
                  ? "Generating Bill..."
                  : "Generate Bill (Bill Banao)"}
              </button>
              <button
                type="button"
                disabled={submitting || cart.length === 0}
                onClick={handleSaveEstimate}
                className="mt-2 flex min-h-[40px] w-full items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Save as Estimate / Quotation (Kaccha Bill)
              </button>
              {lastCreatedQuote && (
                <div className="mt-2 flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                  <span>Quote {lastCreatedQuote.quoteNumber}</span>
                  <a
                    href={`/api/quotations/${lastCreatedQuote.id}/pdf`}
                    target="_blank"
                    rel="noreferrer"
                    className="font-bold underline"
                  >
                    Estimate PDF
                  </a>
                </div>
              )}
            </div>

            {/* Offline Queue Panel */}
            {offlineQueue.length > 0 && (
              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-600">
                  Offline Billing Queue ({offlineQueue.length})
                </h2>
                <div className="space-y-2">
                  {offlineQueue.slice(0, 6).map((q) => (
                    <div
                      key={q.clientOperationId}
                      className="flex items-center justify-between rounded-lg border border-slate-100 p-2 text-xs dark:border-slate-800"
                    >
                      <div>
                        <p className="font-semibold">{q.customerName}</p>
                        <p className="text-[11px] text-slate-500">
                          {inr(q.estimatedTotalPaise)} •{" "}
                          <span className="font-bold">{q.status}</span>
                        </p>
                        {q.errorMessage && (
                          <p className="text-[11px] text-red-600">
                            {q.errorMessage}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await removeOfflineBill(q.clientOperationId);
                          await refreshOfflineQueue();
                        }}
                        className="text-xs font-semibold text-slate-500 hover:text-red-600"
                      >
                        Clear
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Invoice Success Modal */}
        {lastCreatedSale && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
            <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl dark:bg-slate-900">
              <div className="flex items-center gap-3 text-emerald-700">
                <CheckCircle2 className="h-7 w-7" />
                <div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                    Invoice {lastCreatedSale.invoiceNumber} Ready
                  </h2>
                  <p className="text-xs text-slate-500">
                    {lastCreatedSale.customer.name}
                  </p>
                </div>
              </div>

              <div className="mt-4 space-y-1.5 rounded-xl bg-slate-50 p-3.5 text-sm dark:bg-slate-800">
                <div className="flex justify-between">
                  <span>Grand Total</span>
                  <span className="tabular-nums font-bold">
                    {inr(lastCreatedSale.grandTotalPaise)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Paid</span>
                  <span className="tabular-nums font-semibold text-emerald-700">
                    {inr(lastCreatedSale.paidPaise)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Udhaar Due</span>
                  <span className="tabular-nums font-bold text-amber-700">
                    {inr(lastCreatedSale.duePaise)}
                  </span>
                </div>
              </div>

              {lastCreatedSale.lateFeePolicyMsg && (
                <p className="mt-2 text-[11px] text-slate-500">
                  {lastCreatedSale.lateFeePolicyMsg}
                </p>
              )}

              <div className="mt-5 grid grid-cols-2 gap-2">
                <a
                  href={`/api/sales/${lastCreatedSale.id}/pdf`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-2.5 py-2 text-xs font-semibold text-white hover:bg-blue-800"
                >
                  <Download className="h-4 w-4" />
                  Invoice PDF
                </a>
                <a
                  href={`/api/sales/${lastCreatedSale.id}/receipt`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-blue-300 bg-blue-50 px-2.5 py-2 text-xs font-semibold text-blue-800 hover:bg-blue-100"
                >
                  <Printer className="h-4 w-4" />
                  Thermal 80mm
                </a>
                <a
                  href={`/api/sales/${lastCreatedSale.id}/einvoice?download=1`}
                  className="inline-flex min-h-[42px] items-center justify-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                >
                  <Download className="h-3.5 w-3.5" />
                  e-Invoice JSON
                </a>
                <a
                  href={`/api/sales/${lastCreatedSale.id}/eway-bill`}
                  className="inline-flex min-h-[42px] items-center justify-center gap-1 rounded-lg border border-slate-300 px-2.5 py-2 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700"
                >
                  <Download className="h-3.5 w-3.5" />
                  E-Way Bill JSON
                </a>
              </div>

              <button
                type="button"
                onClick={() => setLastCreatedSale(null)}
                className="mt-3 min-h-[42px] w-full rounded-lg bg-slate-900 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Start Next Bill
              </button>
            </div>
          </div>
        )}

        {/* Recent Bills & Quick Reprint Modal */}
        {showRecentBills && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
            <div className="w-full max-w-2xl space-y-3 rounded-2xl bg-white p-5 shadow-2xl dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Recent Invoices & Quick Reprint
                </h2>
                <button
                  type="button"
                  onClick={() => setShowRecentBills(false)}
                  aria-label="Close recent bills"
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={recentSearch}
                  onChange={(e) => setRecentSearch(e.target.value)}
                  placeholder="Search invoice # or customer name/phone..."
                  className="min-h-[38px] flex-1 rounded-lg border border-slate-300 px-3 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
                <button
                  type="button"
                  onClick={() => loadRecentBills(recentSearch)}
                  className="min-h-[38px] rounded-lg bg-blue-700 px-4 text-xs font-semibold text-white"
                >
                  Search
                </button>
              </div>
              <div className="max-h-80 divide-y overflow-y-auto text-xs">
                {recentBills.map((b) => (
                  <div
                    key={b.id}
                    className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <p className="font-bold text-slate-900 dark:text-white">
                        {b.invoiceNumber} • {b.customer.name}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {formatDateTime(b.createdAt)} • Total{" "}
                        {inr(b.grandTotalPaise)} • Due {inr(b.duePaise)}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <a
                        href={`/api/sales/${b.id}/pdf`}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded border px-2 py-1 text-[11px] font-semibold hover:bg-slate-50"
                      >
                        A4 PDF
                      </a>
                      <a
                        href={`/api/sales/${b.id}/receipt`}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-800"
                      >
                        80mm
                      </a>
                      <a
                        href={`/api/sales/${b.id}/einvoice?download=1`}
                        className="rounded border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-800"
                      >
                        e-Inv
                      </a>
                      <a
                        href={`/api/sales/${b.id}/eway-bill`}
                        className="rounded border px-2 py-1 text-[11px] font-semibold hover:bg-slate-50"
                      >
                        E-Way
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Estimates / Quotations Modal */}
        {showQuotes && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
            <div className="w-full max-w-2xl space-y-3 rounded-2xl bg-white p-5 shadow-2xl dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Proforma Estimates & Quotations
                </h2>
                <button
                  type="button"
                  onClick={() => setShowQuotes(false)}
                  aria-label="Close quotations"
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="max-h-80 divide-y overflow-y-auto text-xs">
                {quotes.length === 0 ? (
                  <p className="py-6 text-center text-slate-500">
                    No saved quotations yet.
                  </p>
                ) : (
                  quotes.map((qt) => (
                    <div
                      key={qt.id}
                      className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div>
                        <p className="font-bold">
                          {qt.quoteNumber} • {qt.customer.name} ({qt.status})
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Est. Total {inr(qt.grandTotalPaise)} • Valid till{" "}
                          {qt.validUntil.slice(0, 10)}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <a
                          href={`/api/quotations/${qt.id}/pdf`}
                          target="_blank"
                          rel="noreferrer"
                          className="rounded border px-2.5 py-1 text-[11px] font-semibold hover:bg-slate-50"
                        >
                          Estimate PDF
                        </a>
                        {qt.status !== "CONVERTED" &&
                        qt.status !== "CANCELLED" ? (
                          <button
                            type="button"
                            onClick={() => handleConvertQuote(qt.id)}
                            className="rounded bg-blue-700 px-2.5 py-1 text-[11px] font-semibold text-white"
                          >
                            Convert to Bill
                          </button>
                        ) : qt.convertedSale ? (
                          <span className="rounded bg-emerald-100 px-2 py-1 text-[11px] font-bold text-emerald-800">
                            Billed: {qt.convertedSale.invoiceNumber}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        <CameraBarcodeModal
          open={showScanner}
          onClose={() => setShowScanner(false)}
          onDetected={handleDetectedBarcode}
        />
      </div>
    </ErpShell>
  );
}
