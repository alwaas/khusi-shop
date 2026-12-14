"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, XCircle } from "lucide-react";
import { ErpShell } from "@/components/ErpShell";
import { inr, formatDateTime } from "@/lib/format";

interface PaymentRow {
  id: string;
  amountPaise: number;
  paymentMode: string;
  utrReference: string | null;
  status: "PENDING_VERIFICATION" | "VERIFIED" | "REJECTED";
  notes: string | null;
  createdAt: string;
  customer: { id: string; name: string; phone: string };
  sale: { id: string; invoiceNumber: string } | null;
}

export default function PaymentsPage() {
  const [filter, setFilter] = useState<string>("PENDING_VERIFICATION");
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [msg, setMsg] = useState<string | null>(null);

  const loadPayments = useCallback(async () => {
    const qs = filter ? `?status=${filter}` : "";
    const res = await fetch(`/api/payments${qs}`);
    if (res.ok) {
      const json = await res.json();
      setPayments(json.data || []);
    }
  }, [filter]);

  useEffect(() => {
    loadPayments();
  }, [loadPayments]);

  const handleDecision = async (
    paymentId: string,
    decision: "VERIFY" | "REJECT"
  ) => {
    setMsg(null);
    const res = await fetch(`/api/payments/${paymentId}/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        decision,
        rejectedReason:
          decision === "REJECT"
            ? "UTR not matched in bank statement"
            : undefined,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setMsg(json?.error?.message || "Action failed");
      return;
    }
    setMsg(
      `Payment ${decision === "VERIFY" ? "verified & ledger credited" : "rejected"}.`
    );
    loadPayments();
  };

  return (
    <ErpShell
      onRealtimeEvent={(ev) => {
        if (ev.eventType === "payment.updated") loadPayments();
      }}
    >
      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            Payments & UPI Verification
          </h1>
          <p className="text-xs text-slate-500">
            Customer-submitted UPI UTR references remain pending until verified
            against shop bank/UPI app
          </p>
        </div>

        {msg && (
          <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm text-blue-900">
            {msg}
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {[
            { id: "PENDING_VERIFICATION", label: "Pending Verification" },
            { id: "VERIFIED", label: "Verified" },
            { id: "REJECTED", label: "Rejected" },
            { id: "", label: "All Payments" },
          ].map((t) => (
            <button
              key={t.label}
              type="button"
              onClick={() => setFilter(t.id)}
              className={`min-h-[38px] rounded-lg px-3.5 py-1.5 text-xs font-semibold ${
                filter === t.id
                  ? "bg-blue-700 text-white"
                  : "bg-white text-slate-700 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <table className="w-full text-left text-xs">
            <thead className="border-b bg-slate-50 text-[11px] uppercase dark:bg-slate-800">
              <tr>
                <th className="p-3">Date</th>
                <th className="p-3">Customer</th>
                <th className="p-3">Mode / UTR</th>
                <th className="p-3">Invoice</th>
                <th className="p-3 text-right">Amount</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {payments.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-500">
                    No payments found in this filter.
                  </td>
                </tr>
              ) : (
                payments.map((p) => (
                  <tr key={p.id}>
                    <td className="p-3 text-slate-500">
                      {formatDateTime(p.createdAt)}
                    </td>
                    <td className="p-3 font-semibold">{p.customer.name}</td>
                    <td className="p-3">
                      <span className="font-semibold">{p.paymentMode}</span>
                      {p.utrReference && (
                        <span className="block text-[11px] text-slate-500">
                          UTR: {p.utrReference}
                        </span>
                      )}
                    </td>
                    <td className="p-3">
                      {p.sale?.invoiceNumber || "On Account"}
                    </td>
                    <td className="tabular-nums p-3 text-right font-bold">
                      {inr(p.amountPaise)}
                    </td>
                    <td className="p-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                          p.status === "VERIFIED"
                            ? "bg-emerald-100 text-emerald-800"
                            : p.status === "REJECTED"
                              ? "bg-red-100 text-red-700"
                              : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {p.status}
                      </span>
                    </td>
                    <td className="p-3 text-right">
                      {p.status === "PENDING_VERIFICATION" && (
                        <div className="inline-flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleDecision(p.id, "VERIFY")}
                            className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                          >
                            <Check className="h-3.5 w-3.5" /> Verify
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDecision(p.id, "REJECT")}
                            className="inline-flex items-center gap-1 rounded bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-700"
                          >
                            <XCircle className="h-3.5 w-3.5" /> Reject
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </ErpShell>
  );
}
