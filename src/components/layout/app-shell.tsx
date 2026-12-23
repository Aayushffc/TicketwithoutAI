"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "next-auth/react";
import {
  LayoutDashboard,
  FileText,
  Workflow,
  ShieldCheck,
  CheckSquare,
  FileCode2,
  Sliders,
  Plug,
  LogOut,
  Menu,
  X,
  Bell,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";

interface NavGroup {
  label: string;
  items: Array<{
    title: string;
    href: string;
    icon: React.ComponentType<{ className?: string }>;
  }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: "Workflow",
    items: [
      { title: "Dashboard", href: "/", icon: LayoutDashboard },
      { title: "Validate Tickets", href: "/validation", icon: ShieldCheck },
      { title: "Requirements", href: "/requirements", icon: FileText },
      { title: "Generate Tickets", href: "/generator", icon: Workflow },
      { title: "Approvals & Sync", href: "/approvals", icon: CheckSquare },
    ],
  },
  {
    label: "Setup",
    items: [
      { title: "Ticket Templates", href: "/config/templates", icon: FileCode2 },
      { title: "Validation Rules", href: "/config/rules", icon: Sliders },
      { title: "Azure & Settings", href: "/config/integrations", icon: Plug },
    ],
  },
];

export interface AppShellProps {
  user: {
    name: string;
    email: string;
  };
  children: React.ReactNode;
}

export function AppShell({ user, children }: AppShellProps) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<
    Array<{
      id: string;
      severity: "ERROR" | "WARNING" | "INFO";
      title: string;
      detail: string;
      href: string;
    }>
  >([]);

  useEffect(() => {
    let active = true;
    fetch("/api/notifications", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d) setNotifications(d.notifications ?? []);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [pathname]);

  const isActive = (href: string) => {
    if (href === "/") return pathname === "/";
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white border-r border-slate-200/80">
      <div className="flex items-center justify-between px-5 py-5">
        <Link href="/" className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-700 text-white font-bold text-xs">
            EO
          </div>
          <div>
            <div className="text-sm font-semibold text-slate-900 leading-tight">
              EngOps
            </div>
            <div className="text-[11px] text-slate-400">
              Rule-Based Tickets
            </div>
          </div>
        </Link>
        <button
          onClick={() => setMobileOpen(false)}
          className="rounded-md p-1 text-slate-500 hover:bg-slate-100 lg:hidden"
          aria-label="Close menu"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-2 space-y-6">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            <div className="px-3 mb-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-400">
              {group.label}
            </div>
            <ul className="space-y-1">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = isActive(item.href);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={() => setMobileOpen(false)}
                      className={cn(
                        "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                        active
                          ? "bg-blue-50 text-blue-700"
                          : "text-slate-600 hover:bg-slate-100/80 hover:text-slate-900"
                      )}
                    >
                      <Icon
                        className={cn(
                          "h-4 w-4 shrink-0",
                          active ? "text-blue-700" : "text-slate-400"
                        )}
                      />
                      <span>{item.title}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-slate-100 p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate text-sm font-medium text-slate-900">
              {user.name}
            </div>
            <div className="truncate text-xs text-slate-400">{user.email}</div>
          </div>
          <button
            onClick={() => signOut({ callbackUrl: "/signin" })}
            title="Sign out"
            className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50/70">
      <aside className="hidden lg:block lg:w-60 lg:shrink-0">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative z-10 w-64 max-w-full">{sidebarContent}</div>
        </div>
      )}

      <div className="flex flex-1 flex-col min-w-0">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-200/80 bg-white/90 px-4 backdrop-blur-xs lg:px-8">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="hidden sm:flex items-center gap-4 text-xs">
              <Link
                href="/azure-boards"
                className={cn(
                  "transition-colors",
                  isActive("/azure-boards")
                    ? "font-semibold text-blue-700"
                    : "text-slate-500 hover:text-slate-900"
                )}
              >
                Azure Boards
              </Link>
              <Link
                href="/reports"
                className={cn(
                  "transition-colors",
                  isActive("/reports")
                    ? "font-semibold text-blue-700"
                    : "text-slate-500 hover:text-slate-900"
                )}
              >
                Reports
              </Link>
              <Link
                href="/audit-logs"
                className={cn(
                  "transition-colors",
                  isActive("/audit-logs")
                    ? "font-semibold text-blue-700"
                    : "text-slate-500 hover:text-slate-900"
                )}
              >
                Audit Logs
              </Link>
            </div>
          </div>

          <div className="flex items-center gap-3 relative">
            <Badge variant="outline" className="text-[11px] font-medium text-slate-500">
              Zero AI &bull; Deterministic
            </Badge>
            <button
              type="button"
              onClick={() => setNotifOpen((v) => !v)}
              className="relative rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 cursor-pointer"
              aria-label="Notifications"
            >
              <Bell className="h-4 w-4" />
              {notifications.length > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
                  {notifications.length}
                </span>
              )}
            </button>
            {notifOpen && (
              <div className="absolute right-0 top-11 z-50 w-80 rounded-xl border border-slate-200 bg-white p-3 shadow-lg">
                <div className="mb-2 flex items-center justify-between text-xs font-semibold text-slate-700">
                  <span>Alerts ({notifications.length})</span>
                  <button
                    type="button"
                    onClick={() => setNotifOpen(false)}
                    className="text-slate-400 hover:text-slate-600"
                  >
                    Close
                  </button>
                </div>
                {notifications.length === 0 ? (
                  <p className="py-4 text-center text-xs text-slate-400">
                    All clear — no pending alerts.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-64 overflow-y-auto">
                    {notifications.map((n) => (
                      <Link
                        key={n.id}
                        href={n.href}
                        onClick={() => setNotifOpen(false)}
                        className="block rounded-lg border border-slate-100 bg-slate-50/70 p-2 hover:bg-blue-50/60"
                      >
                        <div className="text-xs font-semibold text-slate-900">
                          {n.title}
                        </div>
                        <div className="text-[11px] text-slate-500">{n.detail}</div>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </header>

        <main className="flex-1 px-4 py-8 lg:px-10 max-w-6xl w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
