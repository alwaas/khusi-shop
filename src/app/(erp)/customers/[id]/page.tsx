"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import {
  Download,
  MessageSquare,
  CheckCircle2,
  QrCode,
  Wallet,
} from "lucide-react";
import { ErpShell } from "@/components/ErpShell";
import { UpiQrCode } from "@/components/UpiQrCode";
import { inr, formatDateTime, paiseToRupeesInput } from "@/lib/format";

interface StatementResponse {
  customer: {
    id: string;
    name: string;
    phone: string;
    pricingTier: string;
    openingBalancePaise: number;
    currentBalancePaise: number;
    creditLimitPaise: number;
  };
  entries: Array<{
    id: string;
    entryType: string;
    debitPaise: number;
    creditPaise: number;
    balanceAfterPaise: number;
    description: string;
    createdAt: string;
  }>;
  ageing: {
    bucket0to7Paise: number;
    bucket8to30Paise: number;
    bucket30PlusPaise: number;
  };
  reconciliation: {
    reconciled: boolean;
  };
  upiDeepLink: string | null;
  upiVpa: string | null;
}

export default function CustomerLedgerPage() {
  const params = useParams<{ id: string }>();
  const customerId = params.id;

  const [data, setData] = useState<StatementResponse | null>(null);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [payAmount, setPayAmount] = useState("");
  const [payMode, setPayMode] = useState<"CASH" | "UPI" | "BANK_TRANSFER">(
    "CASH"
  );
  const [utr, setUtr] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [showQr, setShowQr] = useState(false);

  const loadStatement = useCallback(async () => {
    const qs = new URLSearchParams();
    if (from) qs.set("from", from);
    if (to) qs.set("to", to);
    const res = await fetch(
      `/api/customers/${customerId}/ledger?${qs.toString()}`
    );
    if (res.ok) {
      const json = (await res.json()) as StatementResponse;
      setData(json);
      if (json.customer.currentBalancePaise > 0) {
        setPayAmount(
          (prev) =>
            prev || paiseToRupeesInput(json.customer.currentBalancePaise)
        );
      }
    }
  }, [customerId, from, to]);

  useEffect(() => {
    loadStatement();
  }, [loadStatement]);

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const res = await fetch("/api/payments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customerId,
        amountRupees: payAmount,
        paymentMode: payMode,
        utrReference: utr || undefined,
        idempotencyKey: crypto.randomUUID(),
        autoVerify: true,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setMsg(json?.error?.message || "Payment failed");
      return;
    }
    setUtr("");
    setMsg(
      json.payment.status === "VERIFIED"
        ? "Payment verified and Khata balance updated!"
        : "Payment submitted for verification."
    );
    loadStatement();
  };

  const handleWhatsAppReminder = async () => {
    if (!data) return;
    const message = `Namaste ${data.customer.name}, your current Udhaar balance at Khusi Mobile Accessories is ${inr(
      data.customer.currentBalancePaise
    )}.${data.upiVpa ? ` Pay via UPI: ${data.upiVpa}` : ""} Thank you!`;

    const res = await fetch("/api/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "CUSTOMER_REMINDER",
        customerId,
        eventType: "PAYMENT_DUE",
        channel: "WHATSAPP_LINK",
        title: "Payment Reminder",
        message,
      }),
    });
    const json = await res.json();
    if (res.ok && json.whatsappUrl) {
      window.open(json.whatsappUrl, "_blank");
    } else if (!res.ok) {
      setMsg(json?.error?.message || "Could not send reminder");
    }
  };

  if (!data) {
    return (
      <ErpShell>
        <div className="p-8 text-sm text-slate-500">
          Loading customer Khata...
        </div>
      </ErpShell>
    );
  }

  return (
    <ErpShell onRealtimeEvent={() => loadStatement()}>
      <div className="space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
                {data.customer.name}
              </h1>
              {data.reconciliation.reconciled && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Reconciled
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500">
              Phone: {data.customer.phone} • Tier: {data.customer.pricingTier}
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <a
              href={`/api/customers/${customerId}/ledger/pdf`}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white"
            >
              <Download className="h-4 w-4" /> Ledger PDF
            </a>
            <button
              type="button"
              onClick={handleWhatsAppReminder}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white"
            >
              <MessageSquare className="h-4 w-4" /> WhatsApp Reminder
            </button>
          </div>
        </div>

        {msg && (
          <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm text-blue-900">
            {msg}
          </div>
        )}

        {/* Balance & Ageing Cards */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <span className="text-xs font-semibold text-slate-500">
              Current Balance Due
            </span>
            <p className="tabular-nums mt-1 text-2xl font-bold text-amber-700 dark:text-amber-400">
              {inr(data.customer.currentBalancePaise)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <span className="text-xs font-semibold text-slate-500">
              0–7 Days Ageing
            </span>
            <p className="tabular-nums mt-1 text-xl font-bold">
              {inr(data.ageing.bucket0to7Paise)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <span className="text-xs font-semibold text-slate-500">
              8–30 Days Ageing
            </span>
            <p className="tabular-nums mt-1 text-xl font-bold">
              {inr(data.ageing.bucket8to30Paise)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <span className="text-xs font-semibold text-slate-500">
              30+ Days Overdue
            </span>
            <p className="tabular-nums mt-1 text-xl font-bold text-red-700">
              {inr(data.ageing.bucket30PlusPaise)}
            </p>
          </div>
        </div>

        {/* Collect Payment & UPI QR */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleRecordPayment}
            className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-5 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-bold">
                <Wallet className="h-4 w-4 text-blue-700" /> Collect Payment
                (Jama)
              </h2>
              {data.upiDeepLink && (
                <button
                  type="button"
                  onClick={() => setShowQr((s) => !s)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700"
                >
                  <QrCode className="h-3.5 w-3.5" />{" "}
                  {showQr ? "Hide QR" : "Show UPI QR"}
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <input
                required
                type="number"
                step="0.01"
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                placeholder="Amount ₹"
                className="min-h-[40px] rounded-lg border px-3 text-sm dark:bg-slate-800"
              />
              <select
                value={payMode}
                onChange={(e) => setPayMode(e.target.value as typeof payMode)}
                className="min-h-[40px] rounded-lg border px-3 text-sm dark:bg-slate-800"
              >
                <option value="CASH">Cash</option>
                <option value="UPI">UPI</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
              </select>
            </div>

            <input
              value={utr}
              onChange={(e) => setUtr(e.target.value)}
              placeholder="Optional UTR / Reference #"
              className="min-h-[40px] w-full rounded-lg border px-3 text-sm dark:bg-slate-800"
            />

            {showQr && data.upiDeepLink && (
              <div className="flex justify-center py-2">
                <UpiQrCode
                  uri={data.upiDeepLink}
                  size={150}
                  label={`UPI: ${data.upiVpa}`}
                />
              </div>
            )}

            <button
              type="submit"
              className="min-h-[42px] w-full rounded-lg bg-blue-700 text-xs font-bold text-white hover:bg-blue-800"
            >
              Record Payment
            </button>
          </form>

          {/* Ledger Table */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold">Immutable Khata Statement</h2>
              <div className="flex gap-2 text-xs">
                <input
                  type="date"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                  aria-label="Filter from date"
                  className="rounded border px-2 py-1 dark:bg-slate-800"
                />
                <input
                  type="date"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                  aria-label="Filter to date"
                  className="rounded border px-2 py-1 dark:bg-slate-800"
                />
              </div>
            </div>

            <div className="max-h-96 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b bg-slate-50 text-[11px] uppercase dark:bg-slate-800">
                  <tr>
                    <th className="p-2.5">Date</th>
                    <th className="p-2.5">Description</th>
                    <th className="p-2.5 text-right">Debit (+)</th>
                    <th className="p-2.5 text-right">Credit (-)</th>
                    <th className="p-2.5 text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.entries.map((e) => (
                    <tr key={e.id}>
                      <td className="p-2.5 text-slate-500">
                        {formatDateTime(e.createdAt)}
                      </td>
                      <td className="p-2.5">
                        <span className="font-semibold">{e.description}</span>
                        <span className="ml-1.5 text-[10px] text-slate-400">
                          ({e.entryType})
                        </span>
                      </td>
                      <td className="tabular-nums p-2.5 text-right text-red-700">
                        {e.debitPaise > 0 ? inr(e.debitPaise) : "-"}
                      </td>
                      <td className="tabular-nums p-2.5 text-right text-emerald-700">
                        {e.creditPaise > 0 ? inr(e.creditPaise) : "-"}
                      </td>
                      <td className="tabular-nums p-2.5 text-right font-bold">
                        {inr(e.balanceAfterPaise)}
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
