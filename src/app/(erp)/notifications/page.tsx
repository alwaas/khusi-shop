"use client";

import { useCallback, useEffect, useState } from "react";
import { Bell, Send, Megaphone } from "lucide-react";
import { ErpShell } from "@/components/ErpShell";
import { formatDateTime } from "@/lib/format";

export default function NotificationsPage() {
  const [notifications, setNotifications] = useState<
    Array<{
      id: string;
      title: string;
      message: string;
      channel: string;
      eventType: string;
      actionUrl: string | null;
      createdAt: string;
      customer: { name: string } | null;
    }>
  >([]);
  const [announcements, setAnnouncements] = useState<
    Array<{
      id: string;
      title: string;
      message: string;
      isOffer: boolean;
      createdAt: string;
    }>
  >([]);
  const [customers, setCustomers] = useState<
    Array<{ id: string; name: string; phone: string; isWalkIn: boolean }>
  >([]);
  const [custId, setCustId] = useState("");
  const [eventType, setEventType] = useState("PAYMENT_DUE");
  const [reminderMsg, setReminderMsg] = useState(
    "Namaste! Gentle reminder regarding your pending balance at Khusi Mobile Accessories."
  );
  const [annTitle, setAnnTitle] = useState("");
  const [annMsg, setAnnMsg] = useState("");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [nRes, cRes] = await Promise.all([
      fetch("/api/notifications"),
      fetch("/api/customers"),
    ]);
    if (nRes.ok) {
      const nj = await nRes.json();
      setNotifications(nj.notifications || []);
      setAnnouncements(nj.announcements || []);
    }
    if (cRes.ok) {
      const cj = await cRes.json();
      const named = (cj.data || []).filter(
        (c: { isWalkIn: boolean }) => !c.isWalkIn
      );
      setCustomers(named);
      if (named[0]?.id) setCustId((p) => p || named[0].id);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const sendReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    const res = await fetch("/api/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "CUSTOMER_REMINDER",
        customerId: custId,
        eventType,
        channel: "WHATSAPP_LINK",
        title: "Shop Reminder",
        message: reminderMsg,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setStatusMsg(json?.error?.message || "Failed to dispatch");
      return;
    }
    setStatusMsg(
      json.skipped
        ? json.reason
        : "Notification logged! Click WhatsApp link below if needed."
    );
    if (json.whatsappUrl) {
      window.open(json.whatsappUrl, "_blank");
    }
    load();
  };

  const publishAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    const res = await fetch("/api/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "ANNOUNCEMENT",
        title: annTitle,
        message: annMsg,
        isOffer: true,
      }),
    });
    if (res.ok) {
      setAnnTitle("");
      setAnnMsg("");
      setStatusMsg("Announcement published to shop & customer portal!");
      load();
    }
  };

  return (
    <ErpShell>
      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            Notifications, Reminders & Offers
          </h1>
          <p className="text-xs text-slate-500">
            Free In-App, Web Push & WhatsApp click-to-chat (wa.me) reminders
            with opt-out and rate limits
          </p>
        </div>

        {statusMsg && (
          <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 text-sm text-blue-900">
            {statusMsg}
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <form
            onSubmit={sendReminder}
            className="space-y-3 rounded-xl border bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
          >
            <h2 className="flex items-center gap-2 text-base font-bold">
              <Send className="h-4 w-4 text-emerald-600" /> Send Customer
              Reminder (wa.me)
            </h2>
            <select
              value={custId}
              onChange={(e) => setCustId(e.target.value)}
              className="min-h-[40px] w-full rounded-lg border px-3 text-sm dark:bg-slate-800"
            >
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.phone})
                </option>
              ))}
            </select>
            <select
              value={eventType}
              onChange={(e) => setEventType(e.target.value)}
              className="min-h-[40px] w-full rounded-lg border px-3 text-sm dark:bg-slate-800"
            >
              <option value="PAYMENT_DUE">Payment Due</option>
              <option value="OVERDUE_PAYMENT">Overdue Payment</option>
              <option value="NEW_ITEM_AVAILABLE">New Stock Available</option>
              <option value="OFFER">Special Offer</option>
            </select>
            <textarea
              rows={3}
              required
              value={reminderMsg}
              onChange={(e) => setReminderMsg(e.target.value)}
              className="w-full rounded-lg border p-3 text-sm dark:bg-slate-800"
            />
            <button
              type="submit"
              className="min-h-[42px] w-full rounded-lg bg-emerald-600 font-semibold text-white"
            >
              Send & Open WhatsApp
            </button>
          </form>

          <form
            onSubmit={publishAnnouncement}
            className="space-y-3 rounded-xl border bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
          >
            <h2 className="flex items-center gap-2 text-base font-bold">
              <Megaphone className="h-4 w-4 text-blue-700" /> Publish Shop
              Announcement / Offer
            </h2>
            <input
              required
              value={annTitle}
              onChange={(e) => setAnnTitle(e.target.value)}
              placeholder="Offer or announcement headline"
              className="min-h-[40px] w-full rounded-lg border px-3 text-sm dark:bg-slate-800"
            />
            <textarea
              rows={3}
              required
              value={annMsg}
              onChange={(e) => setAnnMsg(e.target.value)}
              placeholder="Details visible to staff and customers..."
              className="w-full rounded-lg border p-3 text-sm dark:bg-slate-800"
            />
            <button
              type="submit"
              className="min-h-[42px] w-full rounded-lg bg-blue-700 font-semibold text-white"
            >
              Publish Announcement
            </button>
          </form>
        </div>

        <div className="rounded-xl border bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="mb-3 flex items-center gap-2 text-base font-bold">
            <Bell className="h-4 w-4" /> Recent Notification & Reminder Log (
            {announcements.length} active offers)
          </h2>
          <div className="divide-y text-xs">
            {notifications.map((n) => (
              <div
                key={n.id}
                className="flex items-center justify-between py-2.5"
              >
                <div>
                  <p className="font-semibold">
                    {n.title} {n.customer ? `→ ${n.customer.name}` : ""}
                  </p>
                  <p className="text-slate-500">{n.message}</p>
                </div>
                <div className="text-right">
                  <span className="block text-[11px] text-slate-400">
                    {formatDateTime(n.createdAt)}
                  </span>
                  {n.actionUrl && (
                    <a
                      href={n.actionUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold text-emerald-700 hover:underline"
                    >
                      Open wa.me
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </ErpShell>
  );
}
