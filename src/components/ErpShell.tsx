"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  ReceiptIndianRupee,
  Package,
  Truck,
  Users,
  Wallet,
  RotateCcw,
  BarChart3,
  Bell,
  Settings,
  LogOut,
  Menu,
  X,
  Wifi,
  WifiOff,
  Moon,
  Sun,
  Smartphone,
} from "lucide-react";
import { listOfflineBills, syncOfflineBillingQueue } from "@/lib/offline-queue";

export interface SessionUserDto {
  id: string;
  branchId: string;
  name: string;
  email: string;
  roleCode: "OWNER" | "STAFF" | "ACCOUNTANT" | "CUSTOMER";
  customerId: string | null;
  permissions: string[];
}

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  permission?: string;
}

const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  {
    href: "/billing",
    label: "Quick Billing (POS)",
    icon: ReceiptIndianRupee,
    permission: "CREATE_SALE",
  },
  {
    href: "/inventory",
    label: "Inventory & Stock",
    icon: Package,
    permission: "VIEW_INVENTORY",
  },
  {
    href: "/purchases",
    label: "Purchases & Import",
    icon: Truck,
    permission: "CREATE_PURCHASE",
  },
  {
    href: "/customers",
    label: "Customers & Khata",
    icon: Users,
    permission: "MANAGE_CUSTOMERS",
  },
  {
    href: "/payments",
    label: "Payments & UPI",
    icon: Wallet,
    permission: "VIEW_LEDGER",
  },
  {
    href: "/returns",
    label: "Returns",
    icon: RotateCcw,
    permission: "PROCESS_RETURN",
  },
  {
    href: "/reports",
    label: "Reports & GST",
    icon: BarChart3,
    permission: "VIEW_REPORTS",
  },
  {
    href: "/notifications",
    label: "Reminders & Offers",
    icon: Bell,
    permission: "SEND_NOTIFICATIONS",
  },
  {
    href: "/admin",
    label: "Admin & Settings",
    icon: Settings,
    permission: "MANAGE_SETTINGS",
  },
];

export function ErpShell({
  children,
  onRealtimeEvent,
}: {
  children: React.ReactNode;
  onRealtimeEvent?: (ev: { eventType: string; payload: unknown }) => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<SessionUserDto | null>(null);
  const [loadingUser, setLoadingUser] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [rtConnected, setRtConnected] = useState(false);
  const [pendingQueueCount, setPendingQueueCount] = useState(0);
  const [darkMode, setDarkMode] = useState(false);

  useEffect(() => {
    setIsOnline(typeof navigator !== "undefined" ? navigator.onLine : true);
    const savedDark =
      typeof localStorage !== "undefined" &&
      localStorage.getItem("khusi_dark") === "1";
    setDarkMode(savedDark);
    if (savedDark) document.documentElement.classList.add("dark");

    fetch("/api/auth/me")
      .then(async (res) => {
        if (!res.ok) {
          router.replace("/login");
          return;
        }
        const data = await res.json();
        if (data.user?.roleCode === "CUSTOMER") {
          router.replace("/portal");
          return;
        }
        setUser(data.user);
      })
      .catch(() => {
        // Offline tolerance: keep shell mounted if cached
      })
      .finally(() => setLoadingUser(false));
  }, [router]);

  useEffect(() => {
    const refreshQueue = async () => {
      const items = await listOfflineBills().catch(() => []);
      setPendingQueueCount(
        items.filter((i) => i.status === "PENDING" || i.status === "CONFLICT")
          .length
      );
    };
    refreshQueue();

    const handleOnline = async () => {
      setIsOnline(true);
      await syncOfflineBillingQueue().catch(() => undefined);
      refreshQueue();
    };
    const handleOffline = () => setIsOnline(false);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    const timer = setInterval(refreshQueue, 4000);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!user) return;
    let es: EventSource | null = null;
    try {
      es = new EventSource("/api/realtime/stream");
      es.addEventListener("connected", () => setRtConnected(true));
      es.addEventListener("stock.updated", (e) => {
        const parsed = JSON.parse((e as MessageEvent).data);
        onRealtimeEvent?.({
          eventType: "stock.updated",
          payload: parsed.payload,
        });
        window.dispatchEvent(
          new CustomEvent("khusi:realtime", { detail: parsed })
        );
      });
      es.addEventListener("sale.created", (e) => {
        const parsed = JSON.parse((e as MessageEvent).data);
        onRealtimeEvent?.({
          eventType: "sale.created",
          payload: parsed.payload,
        });
        window.dispatchEvent(
          new CustomEvent("khusi:realtime", { detail: parsed })
        );
      });
      es.addEventListener("payment.updated", (e) => {
        const parsed = JSON.parse((e as MessageEvent).data);
        onRealtimeEvent?.({
          eventType: "payment.updated",
          payload: parsed.payload,
        });
        window.dispatchEvent(
          new CustomEvent("khusi:realtime", { detail: parsed })
        );
      });
      es.onerror = () => setRtConnected(false);
    } catch {
      setRtConnected(false);
    }
    return () => {
      es?.close();
    };
  }, [user, onRealtimeEvent]);

  const toggleDark = () => {
    const next = !darkMode;
    setDarkMode(next);
    localStorage.setItem("khusi_dark", next ? "1" : "0");
    document.documentElement.classList.toggle("dark", next);
  };

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
  };

  const visibleNav = NAV_ITEMS.filter((item) => {
    if (!user) return false;
    if (user.roleCode === "OWNER") return true;
    if (!item.permission) return true;
    return user.permissions.includes(item.permission);
  });

  if (loadingUser) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="flex flex-col items-center gap-3">
          <div className="h-9 w-9 animate-spin rounded-full border-4 border-blue-600 border-t-transparent" />
          <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
            Loading Khusi ERP...
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen bg-slate-50 dark:bg-slate-950">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:flex">
        <div className="flex h-16 items-center gap-3 border-b border-slate-200 px-5 dark:border-slate-800">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-700 text-white shadow-sm">
            <Smartphone className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-bold leading-tight text-slate-900 dark:text-white">
              Khusi Shop
            </p>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Mobile Accessories ERP
            </p>
          </div>
        </div>

        <nav
          aria-label="Primary Navigation"
          className="flex-1 space-y-1 overflow-y-auto p-3"
        >
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active =
              pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                  active
                    ? "bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300"
                    : "text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-4 dark:border-slate-800">
          {user && (
            <div className="mb-3 rounded-lg bg-slate-50 p-2.5 dark:bg-slate-800/60">
              <p className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                {user.name}
              </p>
              <p className="text-[11px] font-medium text-blue-700 dark:text-blue-400">
                {user.roleCode}
              </p>
            </div>
          )}
          <button
            type="button"
            onClick={handleLogout}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <LogOut className="h-4 w-4" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative z-10 flex w-72 flex-col bg-white p-4 shadow-xl dark:bg-slate-900">
            <div className="mb-4 flex items-center justify-between">
              <span className="text-base font-bold text-slate-900 dark:text-white">
                Khusi Shop ERP
              </span>
              <button
                type="button"
                aria-label="Close Menu"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 overflow-y-auto">
              {visibleNav.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`flex min-h-[44px] items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium ${
                      active
                        ? "bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300"
                        : "text-slate-700 hover:bg-slate-100 dark:text-slate-300"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
            <button
              type="button"
              onClick={handleLogout}
              className="mt-4 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-red-600"
            >
              <LogOut className="h-4 w-4" />
              Sign Out
            </button>
          </div>
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex min-w-0 flex-1 flex-col pb-16 lg:pb-0">
        <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-label="Open Navigation Menu"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg p-2 text-slate-700 hover:bg-slate-100 dark:text-slate-200 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="text-sm font-semibold text-slate-800 dark:text-slate-100 lg:hidden">
              Khusi Mobile ERP
            </span>
            <div className="hidden items-center gap-2 sm:flex">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${
                  isOnline && rtConnected
                    ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
                    : isOnline
                      ? "bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300"
                      : "bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300"
                }`}
              >
                {isOnline ? (
                  <Wifi className="h-3.5 w-3.5" />
                ) : (
                  <WifiOff className="h-3.5 w-3.5" />
                )}
                {isOnline
                  ? rtConnected
                    ? "Live Sync"
                    : "Online"
                  : "Offline Mode"}
              </span>
              {pendingQueueCount > 0 && (
                <Link
                  href="/billing"
                  className="inline-flex items-center rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800"
                >
                  Offline Queue: {pendingQueueCount}
                </Link>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Toggle Dark Mode"
              onClick={toggleDark}
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {darkMode ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>
            <Link
              href="/billing"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-blue-800"
            >
              <ReceiptIndianRupee className="h-3.5 w-3.5" />
              New Bill
            </Link>
          </div>
        </header>

        <main className="flex-1 p-4 md:p-6">{children}</main>
      </div>

      {/* Mobile Sticky Bottom Navigation */}
      <nav
        aria-label="Mobile Bottom Navigation"
        className="no-print fixed bottom-0 left-0 right-0 z-40 grid grid-cols-4 border-t border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:hidden"
      >
        <Link
          href="/dashboard"
          className="flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-slate-700 dark:text-slate-300"
        >
          <LayoutDashboard className="h-4 w-4" />
          Home
        </Link>
        <Link
          href="/billing"
          className="flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-blue-700 dark:text-blue-400"
        >
          <ReceiptIndianRupee className="h-4 w-4" />
          Billing
        </Link>
        <Link
          href="/inventory"
          className="flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-slate-700 dark:text-slate-300"
        >
          <Package className="h-4 w-4" />
          Stock
        </Link>
        <Link
          href="/customers"
          className="flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-slate-700 dark:text-slate-300"
        >
          <Users className="h-4 w-4" />
          Khata
        </Link>
      </nav>
    </div>
  );
}
