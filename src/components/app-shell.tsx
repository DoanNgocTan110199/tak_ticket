"use client";

import {
  Barricade,
  ChartBar,
  CheckCircle,
  CashRegister,
  Desktop,
  Gear,
  Handshake,
  HardDrives,
  List,
  Moon,
  Package,
  Plugs,
  Receipt,
  SignOut,
  Sliders,
  SquaresFour,
  Storefront,
  Sun,
  Ticket,
  Users,
  X,
} from "@phosphor-icons/react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

const NAV: { href: string; label: string; roles: string[]; permission?: string; icon: React.ElementType }[] = [
  { href: "/", label: "Tổng quan", roles: ["admin", "cashier", "operator", "tech", "agent"], permission: "order.view", icon: SquaresFour },
  { href: "/pos", label: "POS", roles: ["admin", "cashier"], permission: "ticket.sell", icon: CashRegister },
  { href: "/kiosk", label: "Kiosk", roles: ["admin", "cashier", "operator"], permission: "ticket.sell", icon: Desktop },
  { href: "/gate", label: "Soát vé", roles: ["admin", "operator", "tech"], permission: "gate.validate", icon: Barricade },
  { href: "/orders", label: "Đơn hàng", roles: ["admin", "cashier", "agent"], permission: "order.view", icon: Receipt },
  { href: "/tickets", label: "Vé", roles: ["admin", "cashier", "operator"], permission: "ticket.view", icon: Ticket },
  { href: "/products", label: "Sản phẩm", roles: ["admin", "cashier"], permission: "product.manage", icon: Package },
  { href: "/customers", label: "Khách / hội viên", roles: ["admin", "cashier", "operator"], permission: "customer.view", icon: Users },
  { href: "/agents", label: "Đại lý", roles: ["admin", "agent"], permission: "agent.view", icon: Handshake },
  { href: "/devices", label: "Thiết bị", roles: ["admin", "tech"], permission: "device.manage", icon: HardDrives },
  { href: "/reports", label: "Báo cáo", roles: ["admin", "cashier", "agent"], permission: "report.view_site", icon: ChartBar },
  { href: "/approvals", label: "Chờ duyệt", roles: ["admin", "cashier"], permission: "approval.request", icon: CheckCircle },
  { href: "/integrations", label: "Thanh toán & MISA", roles: ["admin", "cashier"], permission: "bank.view", icon: Plugs },
  { href: "/settings", label: "Cài đặt", roles: ["admin", "tech"], permission: "settings.manage", icon: Gear },
  { href: "/app-settings", label: "Tham số hệ thống", roles: ["admin"], permission: "settings.manage", icon: Sliders },
  { href: "/users", label: "Người dùng", roles: ["admin"], permission: "user.manage", icon: Users },
  { href: "/roles", label: "Phân quyền", roles: ["admin"], permission: "role.manage", icon: Users },
];

const ROLE_LABEL: Record<string, string> = {
  admin: "Quản trị",
  cashier: "Thu ngân",
  operator: "Vận hành",
  tech: "Kỹ thuật",
  agent: "Đại lý",
  customer: "Khách",
};

export type Me = {
  id: string;
  username: string;
  name: string;
  role: string;
  permissions?: string[];
  rbacMode?: string;
};

// Giữ phiên giữa các lần chuyển trang để không nháy "Đang tải".
let cachedMe: Me | null = null;

function ThemeToggle() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const attr = document.documentElement.getAttribute("data-theme");
    setDark(attr ? attr === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches);
  }, []);
  return (
    <button
      type="button"
      className="nav-link w-full cursor-pointer border-0 bg-transparent text-left"
      onClick={() => {
        const next = dark ? "light" : "dark";
        document.documentElement.setAttribute("data-theme", next);
        try {
          localStorage.setItem("tak_theme", next);
        } catch {
          /* ignore */
        }
        setDark(!dark);
      }}
    >
      {dark ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
      {dark ? "Giao diện sáng" : "Giao diện tối"}
    </button>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const [me, setMe] = useState<Me | null>(cachedMe);
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => r.json())
      .then((d) => {
        if (d.user) {
          // RBAC-6: menu theo permission hiệu lực từ /api/auth/me; server vẫn chốt cuối.
          cachedMe = { ...d.user, permissions: d.permissions ?? [], rbacMode: d.rbacMode };
          setMe(cachedMe);
        } else {
          cachedMe = null;
          router.replace("/login");
        }
      })
      .catch(() => router.replace("/login"));
  }, [router]);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!me) {
    return (
      <div className="p-8 muted" role="status">
        Đang tải phiên…
      </div>
    );
  }

  const nav = NAV.filter((n) => {
    if (me.rbacMode === "enforce" && n.permission) return (me.permissions ?? []).includes(n.permission);
    return n.roles.includes(me.role) || me.role === "admin" || (!!n.permission && (me.permissions ?? []).includes(n.permission));
  });

  return (
    <div className="shell">
      <a href="#main" className="skip-link">
        Bỏ qua điều hướng
      </a>
      <header className="topbar">
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          aria-expanded={open}
          aria-controls="sidebar"
          onClick={() => setOpen((v) => !v)}
        >
          {open ? <X size={20} aria-hidden="true" /> : <List size={20} aria-hidden="true" />}
          <span>Menu</span>
        </button>
        <span className="font-semibold">TAK Ticket</span>
      </header>
      {open ? <div className="scrim" onClick={() => setOpen(false)} aria-hidden="true" /> : null}
      <aside id="sidebar" className="sidebar" data-open={open}>
        <div className="px-1 pb-3 mb-2" style={{ borderBottom: "1px solid var(--color-border)" }}>
          <div className="font-bold text-lg flex items-center gap-2">
            <Ticket size={22} weight="fill" aria-hidden="true" style={{ color: "var(--color-accent-text)" }} />
            TAK Ticket
          </div>
          <Link href="/profile" className="muted text-sm mt-1 block" title="Hồ sơ của tôi">
            {me.name === (ROLE_LABEL[me.role] ?? me.role) ? me.name : `${me.name} · ${ROLE_LABEL[me.role] ?? me.role}`}
          </Link>
        </div>
        <nav aria-label="Điều hướng chính" className="flex flex-col gap-1">
          {nav.map((n) => {
            const Icon = n.icon;
            const active = n.href === "/" ? pathname === "/" : pathname.startsWith(n.href);
            return (
              <Link key={n.href} href={n.href} className="nav-link" aria-current={active ? "page" : undefined}>
                <Icon size={20} weight={active ? "fill" : "regular"} aria-hidden="true" />
                {n.label}
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto pt-4 flex flex-col gap-1">
          <Link href="/profile" className="nav-link">
            <Users size={20} aria-hidden="true" />
            Hồ sơ của tôi
          </Link>
          <Link href="/shop" className="nav-link">
            <Storefront size={20} aria-hidden="true" />
            Cửa hàng website
          </Link>
          <ThemeToggle />
          <button
            type="button"
            className="btn btn-sm"
            onClick={async () => {
              await fetch("/api/auth/logout", { method: "POST" });
              cachedMe = null;
              router.replace("/login");
            }}
          >
            <SignOut size={18} aria-hidden="true" />
            Đăng xuất
          </button>
        </div>
      </aside>
      <main id="main" className="main" tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}

export function money(n: number) {
  return new Intl.NumberFormat("vi-VN").format(n) + " đ";
}
