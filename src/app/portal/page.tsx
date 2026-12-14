"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, LogOut, Smartphone, Megaphone } from "lucide-react";
import { UpiQrCode } from "@/components/UpiQrCode";
import { inr, formatDateTime } from "@/lib/format";

interface PortalData {
  customer: {
    id: string;
    name: string;
    phone: string;
    currentBalancePaise: number;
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
  sales: Array<{
    id: string;
    invoiceNumber: string;
    grandTotalPaise: number;
    duePaise: number;
    status: string;
    createdAt: string;
  }>;
  payments: Array<{
    id: string;
    amountPaise: number;
    utrReference: string | null;
    status: string;
    createdAt: string;
  }>;
  announcements: Array<{ id: string; title: string; message: string }>;
  shopPaymentInfo: {
    shopName: string;
    upiVpa: string;
    upiDeepLink: string | null;
    paymentNotes: string | null;
  };
}

export default function CustomerPortalPage() {
  const router = useRouter();
  const [data, setData] = useState<PortalData | null>(null);
  const [amountRupees, setAmountRupees] = useState("");
  const [utrReference, setUtrReference] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  const loadPortal = useCallback(async () => {
    const res = await fetch("/api/portal/summary");
    if (res.status === 401 || res.status === 403) {
      router.replace("/login");
      return;
    }
    if (res.ok) {
      setData(await res.json());
    }
  }, [router]);

  useEffect(() => {
    loadPortal();
  }, [loadPortal]);

  const submitUtr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data) return;
    setMsg(null);
    const res = await fetch("/api/payments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customerId: data.customer.id,
        amountRupees,
        paymentMode: "UPI",
        utrReference,
        idempotencyKey: crypto.randomUUID(),
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setMsg(json?.error?.message || "Failed to submit UTR");
      return;
    }
    setAmountRupees("");
    setUtrReference("");
    setMsg(
      "Payment reference submitted (Pending Verification). Shop staff will verify and update your Khata."
    );
    loadPortal();
  };

  const logout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
  };

  if (!data) {
    return (
      <div className="p-8 text-center text-sm text-slate-500">
        Loading your Khata portal...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950">
      <header className="border-b bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-5xl items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-700 text-white">
              <Smartphone className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-sm font-bold">
                {data.shopPaymentInfo.shopName || "Khusi Shop"}
              </h1>
              <p className="text-xs text-slate-500">
                Customer Portal — {data.customer.name}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={logout}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold"
          >
            <LogOut className="h-3.5 w-3.5" /> Logout
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 p-4 md:p-6">
        <div className="flex flex-col justify-between gap-4 rounded-2xl border bg-white p-5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
          <div>
            <span className="text-xs font-semibold uppercase text-slate-500">
              Outstanding Udhaar Balance
            </span>
            <p className="tabular-nums mt-1 text-3xl font-bold text-amber-700">
              {inr(data.customer.currentBalancePaise)}
            </p>
          </div>
          <a
            href={`/api/customers/${data.customer.id}/ledger/pdf`}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white"
          >
            <Download className="h-4 w-4" /> Download Ledger Statement PDF
          </a>
        </div>

        {data.announcements.length > 0 && (
          <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-xs text-blue-900">
            <div className="flex items-center gap-2 font-bold">
              <Megaphone className="h-4 w-4" /> {data.announcements[0]!.title}
            </div>
            <p className="mt-1">{data.announcements[0]!.message}</p>
          </div>
        )}

        {msg && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            {msg}
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 md:grid-cols-12">
          {/* Pay via UPI QR & Submit UTR */}
          <div className="space-y-4 rounded-xl border bg-white p-5 md:col-span-5 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-base font-bold">
              Pay via UPI & Submit Reference
            </h2>
            {data.shopPaymentInfo.upiDeepLink && (
              <div className="flex flex-col items-center">
                <UpiQrCode
                  uri={data.shopPaymentInfo.upiDeepLink}
                  size={160}
                  label={`UPI ID: ${data.shopPaymentInfo.upiVpa}`}
                />
                <a
                  href={data.shopPaymentInfo.upiDeepLink}
                  className="mt-2 text-xs font-semibold text-blue-700 underline"
                >
                  Open UPI App
                </a>
              </div>
            )}
            <form onSubmit={submitUtr} className="space-y-2.5">
              <input
                required
                type="number"
                step="0.01"
                min="1"
                placeholder="Amount Paid (₹)"
                value={amountRupees}
                onChange={(e) => setAmountRupees(e.target.value)}
                className="min-h-[40px] w-full rounded-lg border px-3 text-sm dark:bg-slate-800"
              />
              <input
                required
                minLength={6}
                placeholder="12-digit UPI UTR / Reference #"
                value={utrReference}
                onChange={(e) => setUtrReference(e.target.value)}
                className="min-h-[40px] w-full rounded-lg border px-3 text-sm dark:bg-slate-800"
              />
              <button
                type="submit"
                className="min-h-[42px] w-full rounded-lg bg-blue-700 text-xs font-bold text-white"
              >
                Submit Payment Reference
              </button>
            </form>
          </div>

          {/* Invoices & Ledger */}
          <div className="space-y-4 md:col-span-7">
            <div className="rounded-xl border bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="mb-3 text-base font-bold">Your Invoices</h2>
              <div className="divide-y text-xs">
                {data.sales.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between py-2"
                  >
                    <div>
                      <p className="font-bold">{s.invoiceNumber}</p>
                      <p className="text-slate-500">
                        {formatDateTime(s.createdAt)} • {s.status}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="tabular-nums font-bold">
                        {inr(s.grandTotalPaise)}
                      </p>
                      <a
                        href={`/api/sales/${s.id}/pdf`}
                        target="_blank"
                        rel="noreferrer"
                        className="font-semibold text-blue-700 hover:underline"
                      >
                        PDF Invoice
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="mb-3 text-base font-bold">
                Your Submitted Payments
              </h2>
              <div className="divide-y text-xs">
                {data.payments.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between py-2"
                  >
                    <div>
                      <p className="font-semibold">
                        UTR: {p.utrReference || "-"}
                      </p>
                      <p className="text-slate-500">
                        {formatDateTime(p.createdAt)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="tabular-nums font-bold">
                        {inr(p.amountPaise)}
                      </p>
                      <span className="text-[11px] font-bold text-amber-700">
                        {p.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
