"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, Play, ShieldCheck, UserPlus } from "lucide-react";
import { ErpShell } from "@/components/ErpShell";
import { formatDateTime } from "@/lib/format";

export default function AdminPage() {
  const [tab, setTab] = useState<"settings" | "latefee" | "users" | "audit" | "backup">("settings");
  const [settings, setSettings] = useState({
    shopName: "",
    shopTagline: "",
    shopPhone: "",
    shopAddress: "",
    shopGstin: "",
    stateCode: "09",
    invoicePrefix: "INV",
    invoiceFooter: "",
    upiVpa: "",
    upiPayeeName: "",
    bankDetails: "",
    paymentNotes: "",
    allowNegativeStock: false,
    creditLimitMode: "WARN",
    defaultDueDays: 15,
  });
  const [lateRule, setLateRule] = useState({
    enabled: true,
    feeType: "PERCENT_PER_DAY",
    rateBps: 5,
    flatFeeRupees: "0",
    gracePeriodDays: 7,
    maxCapPercentBps: 1000,
    maxCapRupees: "5000",
    calculationMode: "SIMPLE",
  });
  const [users, setUsers] = useState<
    Array<{ id: string; name: string; email: string; isActive: boolean; role: { code: string } }>
  >([]);
  const [auditLogs, setAuditLogs] = useState<
    Array<{ id: string; action: string; entityType: string; entityId: string; createdAt: string; actor: { name: string } | null }>
  >([]);
  const [newUser, setNewUser] = useState({
    name: "",
    email: "",
    password: "",
    roleCode: "STAFF",
  });
  const [msg, setMsg] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const [sRes, lRes, uRes, aRes] = await Promise.all([
      fetch("/api/admin/settings"),
      fetch("/api/late-fees/rules"),
      fetch("/api/admin/users"),
      fetch("/api/admin/audit-logs"),
    ]);
    if (sRes.ok) {
      const sj = await sRes.json();
      if (sj.settings) setSettings((prev) => ({ ...prev, ...sj.settings }));
    }
    if (lRes.ok) {
      const lj = await lRes.json();
      if (lj.rule) {
        setLateRule({
          enabled: lj.rule.enabled,
          feeType: lj.rule.feeType,
          rateBps: lj.rule.rateBps,
          flatFeeRupees: String((lj.rule.flatFeePaise || 0) / 100),
          gracePeriodDays: lj.rule.gracePeriodDays,
          maxCapPercentBps: lj.rule.maxCapPercentBps,
          maxCapRupees: String((lj.rule.maxCapPaise || 0) / 100),
          calculationMode: lj.rule.calculationMode,
        });
      }
    }
    if (uRes.ok) {
      const uj = await uRes.json();
      setUsers(uj.users || []);
    }
    if (aRes.ok) {
      const aj = await aRes.json();
      setAuditLogs(aj.data || []);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const res = await fetch("/api/admin/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...settings, defaultDueDays: Number(settings.defaultDueDays) }),
    });
    const json = await res.json();
    setMsg(res.ok ? "Shop & UPI settings saved!" : json?.error?.message || "Failed to save");
  };

  const saveLateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const res = await fetch("/api/late-fees/rules", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...lateRule,
        rateBps: Number(lateRule.rateBps),
        gracePeriodDays: Number(lateRule.gracePeriodDays),
        maxCapPercentBps: Number(lateRule.maxCapPercentBps),
      }),
    });
    setMsg(res.ok ? "Late-fee policy updated!" : "Failed to update late-fee policy");
  };

  const triggerLateFeeRun = async () => {
    setMsg(null);
    const res = await fetch("/api/late-fees/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    const json = await res.json();
    if (res.ok) {
      setMsg(
        `Late-fee job executed: ${json.summary.evaluated} overdue bills evaluated, ${json.summary.chargedCount} charged.`
      );
      loadAll();
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const res = await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(newUser),
    });
    const json = await res.json();
    if (!res.ok) {
      setMsg(json?.error?.message || "Failed to create user");
      return;
    }
    setNewUser({ name: "", email: "", password: "", roleCode: "STAFF" });
    setMsg("User created!");
    loadAll();
  };

  return (
    <ErpShell>
      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            Administration, Security & Backups
          </h1>
          <p className="text-xs text-slate-500">
            Configure shop profile, UPI QR settings, conservative late-fee rules, RBAC users & audit logs
          </p>
        </div>

        {msg && (
          <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm text-blue-900">
            {msg}
          </div>
        )}

        <div className="flex flex-wrap gap-2 border-b pb-2 dark:border-slate-800">
          {[
            { id: "settings", label: "Shop & UPI Settings" },
            { id: "latefee", label: "Late-Fee Engine" },
            { id: "users", label: "Users & Roles" },
            { id: "audit", label: "Audit Logs" },
            { id: "backup", label: "Backup & Export" },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold ${
                tab === t.id ? "bg-blue-700 text-white" : "bg-white dark:bg-slate-900"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {tab === "settings" && (
          <form onSubmit={saveSettings} className="grid grid-cols-1 gap-4 rounded-xl border bg-white p-5 sm:grid-cols-2 dark:border-slate-800 dark:bg-slate-900">
            <input
              required
              value={settings.shopName}
              onChange={(e) => setSettings({ ...settings, shopName: e.target.value })}
              placeholder="Shop Name"
              className="min-h-[40px] rounded-lg border px-3 text-sm dark:bg-slate-800"
            />
            <input
              required
              value={settings.shopPhone}
              onChange={(e) => setSettings({ ...settings, shopPhone: e.target.value })}
              placeholder="Shop Phone"
              className="min-h-[40px] rounded-lg border px-3 text-sm dark:bg-slate-800"
            />
            <input
              required
              value={settings.shopAddress}
              onChange={(e) => setSettings({ ...settings, shopAddress: e.target.value })}
              placeholder="Shop Address"
              className="min-h-[40px] rounded-lg border px-3 text-sm sm:col-span-2 dark:bg-slate-800"
            />
            <input
              value={settings.shopGstin || ""}
              onChange={(e) => setSettings({ ...settings, shopGstin: e.target.value })}
              placeholder="GSTIN"
              className="min-h-[40px] rounded-lg border px-3 text-sm dark:bg-slate-800"
            />
            <input
              required
              value={settings.upiVpa}
              onChange={(e) => setSettings({ ...settings, upiVpa: e.target.value })}
              placeholder="Shop UPI ID (VPA)"
              className="min-h-[40px] rounded-lg border px-3 text-sm dark:bg-slate-800"
            />
            <input
              required
              value={settings.upiPayeeName}
              onChange={(e) => setSettings({ ...settings, upiPayeeName: e.target.value })}
              placeholder="UPI Payee Name"
              className="min-h-[40px] rounded-lg border px-3 text-sm dark:bg-slate-800"
            />
            <input
              value={settings.bankDetails || ""}
              onChange={(e) => setSettings({ ...settings, bankDetails: e.target.value })}
              placeholder="Bank A/C & IFSC"
              className="min-h-[40px] rounded-lg border px-3 text-sm dark:bg-slate-800"
            />
            <label className="flex items-center gap-2 text-xs font-semibold">
              <input
                type="checkbox"
                checked={settings.allowNegativeStock}
                onChange={(e) => setSettings({ ...settings, allowNegativeStock: e.target.checked })}
              />
              Allow Negative Stock (Not Recommended)
            </label>
            <select
              value={settings.creditLimitMode}
              onChange={(e) => setSettings({ ...settings, creditLimitMode: e.target.value })}
              className="min-h-[40px] rounded-lg border px-3 text-sm dark:bg-slate-800"
            >
              <option value="WARN">Credit Limit: Warn Only</option>
              <option value="BLOCK">Credit Limit: Block Bill</option>
            </select>
            <button type="submit" className="min-h-[42px] rounded-lg bg-blue-700 font-semibold text-white sm:col-span-2">
              Save Shop Settings
            </button>
          </form>
        )}

        {tab === "latefee" && (
          <div className="space-y-4 rounded-xl border bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold">Conservative Late-Fee Policy</h2>
              <button
                type="button"
                onClick={triggerLateFeeRun}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white"
              >
                <Play className="h-3.5 w-3.5" /> Run Idempotent Job Now
              </button>
            </div>
            <form onSubmit={saveLateRule} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="flex items-center gap-2 text-xs font-semibold sm:col-span-3">
                <input
                  type="checkbox"
                  checked={lateRule.enabled}
                  onChange={(e) => setLateRule({ ...lateRule, enabled: e.target.checked })}
                />
                Enable Scheduled Late-Fee Engine
              </label>
              <div>
                <label className="block text-[11px] font-semibold">Fee Type</label>
                <select
                  value={lateRule.feeType}
                  onChange={(e) => setLateRule({ ...lateRule, feeType: e.target.value })}
                  className="mt-1 min-h-[38px] w-full rounded border px-2 text-xs dark:bg-slate-800"
                >
                  <option value="PERCENT_PER_DAY">Percent / Day</option>
                  <option value="PERCENT_PER_MONTH">Percent / Month</option>
                  <option value="FLAT_FEE">Flat Fee (₹)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold">Rate (bps, 5 = 0.05%)</label>
                <input
                  type="number"
                  value={lateRule.rateBps}
                  onChange={(e) => setLateRule({ ...lateRule, rateBps: Number(e.target.value) })}
                  className="mt-1 min-h-[38px] w-full rounded border px-2 text-xs dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold">Grace Period (Days)</label>
                <input
                  type="number"
                  value={lateRule.gracePeriodDays}
                  onChange={(e) => setLateRule({ ...lateRule, gracePeriodDays: Number(e.target.value) })}
                  className="mt-1 min-h-[38px] w-full rounded border px-2 text-xs dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold">Max Cap (bps, 1000 = 10%)</label>
                <input
                  type="number"
                  value={lateRule.maxCapPercentBps}
                  onChange={(e) => setLateRule({ ...lateRule, maxCapPercentBps: Number(e.target.value) })}
                  className="mt-1 min-h-[38px] w-full rounded border px-2 text-xs dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold">Max Cap (₹)</label>
                <input
                  type="number"
                  value={lateRule.maxCapRupees}
                  onChange={(e) => setLateRule({ ...lateRule, maxCapRupees: e.target.value })}
                  className="mt-1 min-h-[38px] w-full rounded border px-2 text-xs dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold">Mode</label>
                <select
                  value={lateRule.calculationMode}
                  onChange={(e) => setLateRule({ ...lateRule, calculationMode: e.target.value })}
                  className="mt-1 min-h-[38px] w-full rounded border px-2 text-xs dark:bg-slate-800"
                >
                  <option value="SIMPLE">Simple Interest</option>
                  <option value="COMPOUND">Compound Interest</option>
                </select>
              </div>
              <button type="submit" className="min-h-[42px] rounded-lg bg-blue-700 font-semibold text-white sm:col-span-3">
                Save Late-Fee Rule
              </button>
            </form>
          </div>
        )}

        {tab === "users" && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <form onSubmit={handleCreateUser} className="space-y-3 rounded-xl border bg-white p-5 lg:col-span-4 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="flex items-center gap-2 text-sm font-bold">
                <UserPlus className="h-4 w-4" /> Add Staff / User
              </h2>
              <input
                required
                placeholder="Full Name"
                value={newUser.name}
                onChange={(e) => setNewUser({ ...newUser, name: e.target.value })}
                className="min-h-[38px] w-full rounded border px-3 text-xs dark:bg-slate-800"
              />
              <input
                required
                type="email"
                placeholder="Email"
                value={newUser.email}
                onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                className="min-h-[38px] w-full rounded border px-3 text-xs dark:bg-slate-800"
              />
              <input
                required
                minLength={8}
                type="password"
                placeholder="Password (min 8 chars)"
                value={newUser.password}
                onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                className="min-h-[38px] w-full rounded border px-3 text-xs dark:bg-slate-800"
              />
              <select
                value={newUser.roleCode}
                onChange={(e) => setNewUser({ ...newUser, roleCode: e.target.value })}
                className="min-h-[38px] w-full rounded border px-3 text-xs dark:bg-slate-800"
              >
                <option value="STAFF">STAFF</option>
                <option value="ACCOUNTANT">ACCOUNTANT</option>
                <option value="OWNER">OWNER</option>
              </select>
              <button type="submit" className="min-h-[40px] w-full rounded-lg bg-blue-700 text-xs font-semibold text-white">
                Create User
              </button>
            </form>

            <div className="rounded-xl border bg-white p-5 lg:col-span-8 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="mb-3 text-sm font-bold">Active Users</h2>
              <table className="w-full text-left text-xs">
                <thead className="border-b bg-slate-50 dark:bg-slate-800">
                  <tr>
                    <th className="p-2.5">Name</th>
                    <th className="p-2.5">Email</th>
                    <th className="p-2.5">Role</th>
                    <th className="p-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="p-2.5 font-semibold">{u.name}</td>
                      <td className="p-2.5">{u.email}</td>
                      <td className="p-2.5 font-bold text-blue-700">{u.role.code}</td>
                      <td className="p-2.5">{u.isActive ? "Active" : "Disabled"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === "audit" && (
          <div className="rounded-xl border bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-bold">
              <ShieldCheck className="h-4 w-4 text-blue-700" /> Security & Financial Audit Trail
            </h2>
            <div className="max-h-96 overflow-y-auto text-xs">
              <table className="w-full text-left">
                <thead className="border-b bg-slate-50 dark:bg-slate-800">
                  <tr>
                    <th className="p-2">Time</th>
                    <th className="p-2">Actor</th>
                    <th className="p-2">Action</th>
                    <th className="p-2">Entity</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {auditLogs.map((a) => (
                    <tr key={a.id}>
                      <td className="p-2 text-slate-500">{formatDateTime(a.createdAt)}</td>
                      <td className="p-2">{a.actor?.name || "System"}</td>
                      <td className="p-2 font-bold">{a.action}</td>
                      <td className="p-2">{a.entityType} ({a.entityId.slice(0, 10)})</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === "backup" && (
          <div className="space-y-4 rounded-xl border bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-base font-bold">Data Export & PostgreSQL Backup</h2>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Download a full JSON business snapshot anytime, or run the automated PostgreSQL <code>pg_dump</code> / <code>pg_restore</code> scripts documented in <code>docs/08-deployment.md</code>.
            </p>
            <a
              href="/api/admin/export"
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white"
            >
              <Download className="h-4 w-4" /> Download Full Shop Snapshot (.json)
            </a>
          </div>
        )}
      </div>
    </ErpShell>
  );
}
