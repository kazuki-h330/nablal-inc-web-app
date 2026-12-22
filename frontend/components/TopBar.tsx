"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import NotificationBell from "@/components/NotificationBell";
import UserAvatar from "@/components/UserAvatar";
import { apiFetch } from "@/lib/api";
import { USER_UPDATED_EVENT } from "@/lib/avatar";
import type { User } from "@/lib/types";

const ROLE_LABELS: Record<string, string> = {
  admin: "管理者",
  manager: "マネージャー",
  staff: "スタッフ",
};

const PATH_LABELS: Record<string, string> = {
  "/dashboard": "ホーム",
  "/quotes": "見積",
  "/ai-quote": "AI見積支援",
  "/orders": "受注台帳",
  "/sales": "納品台帳",
  "/invoices": "請求書",
  "/consolidated": "全年度台帳",
  "/customers": "顧客マスタ",
  "/items": "品名マスタ",
  "/data": "データ更新",
  "/logs": "操作ログ",
  "/settings": "システム設定",
  "/deliveries": "納品",
  "/reports": "レポート",
  "/monthly": "月次管理",
};

function useBreadcrumb() {
  const pathname = usePathname();
  const segments = pathname.split("/").filter(Boolean);
  const crumbs: { href: string; label: string }[] = [];

  // The dashboard is ホーム itself, which the bar always shows first.
  if (segments[0] === "dashboard") return crumbs;

  if (segments.length > 0) {
    const base = `/${segments[0]}`;
    const label = PATH_LABELS[base] ?? segments[0];
    crumbs.push({ href: base, label });
  }

  if (segments.length > 1) {
    const sub = segments.slice(1).join("/");
    if (sub === "print") {
      crumbs.push({ href: pathname, label: "印刷" });
    } else {
      crumbs.push({ href: pathname, label: sub });
    }
  }

  return crumbs;
}

export default function TopBar() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [open, setOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const crumbs = useBreadcrumb();

  useEffect(() => {
    apiFetch<User>("/auth/me").then(setUser).catch(() => setUser(null));
    // システム設定 announces profile changes (e.g. a new picture) so the bar updates without a reload.
    const onUserUpdated = (event: Event) => setUser((event as CustomEvent<User>).detail);
    window.addEventListener(USER_UPDATED_EVENT, onUserUpdated);
    return () => window.removeEventListener(USER_UPDATED_EVENT, onUserUpdated);
  }, []);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  async function logout() {
    setLoggingOut(true);
    try {
      await apiFetch("/auth/logout", { method: "POST" });
    } finally {
      router.replace("/login");
      router.refresh();
    }
  }

  const roleLabel = user?.role ? ROLE_LABELS[user.role] ?? user.role : "";

  return (
    <header className="topbar">
      <nav className="topbar-breadcrumb" aria-label="パンくずリスト">
        {crumbs.length === 0 ? (
          <span className="topbar-crumb topbar-crumb-current" aria-current="page">ホーム</span>
        ) : (
          <Link href="/dashboard" className="topbar-crumb">ホーム</Link>
        )}
        {crumbs.map((c, i) => (
          <span key={c.href} className="topbar-crumb-sep-wrap">
            <span className="topbar-crumb-sep">/</span>
            {i === crumbs.length - 1 ? (
              <span className="topbar-crumb topbar-crumb-current" aria-current="page">{c.label}</span>
            ) : (
              <Link href={c.href} className="topbar-crumb">{c.label}</Link>
            )}
          </span>
        ))}
      </nav>

      <div className="topbar-right">
        <NotificationBell placement="topbar" />
        <div className="topbar-user" ref={ref}>
          <button
            className="topbar-user-btn"
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-haspopup="menu"
          >
            <UserAvatar user={user} />
            <span className="topbar-name">{user?.name ?? "—"}</span>
            <span className={`topbar-role-badge topbar-role-${user?.role ?? "staff"}`}>
              {roleLabel}
            </span>
            <svg className="topbar-chevron" width="12" height="12" viewBox="0 0 12 12" fill="none">
              <path d="M3 4.5L6 7.5L9 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>

          {open && (
            <div className="topbar-dropdown" role="menu">
              <div className="topbar-dropdown-header">
                <UserAvatar user={user} size={44} />
                <div className="topbar-dropdown-identity">
                  <span className="topbar-dropdown-name">{user?.name}</span>
                  {user?.position && (
                    <span className="topbar-dropdown-position">{user.position}</span>
                  )}
                  <span className="topbar-dropdown-email">{user?.email}</span>
                  <span className={`topbar-role-badge topbar-role-${user?.role ?? "staff"}`}>
                    {roleLabel}
                  </span>
                </div>
              </div>
              <div className="topbar-dropdown-divider" />
              <Link href="/settings?tab=profile" className="topbar-dropdown-item" role="menuitem" onClick={() => setOpen(false)}>
                プロフィール画像
              </Link>
              <Link href="/settings?tab=password" className="topbar-dropdown-item" role="menuitem" onClick={() => setOpen(false)}>
                パスワード変更
              </Link>
              {user?.role === "admin" && (
                <Link href="/settings" className="topbar-dropdown-item" role="menuitem" onClick={() => setOpen(false)}>
                  システム設定
                </Link>
              )}
              <div className="topbar-dropdown-divider" />
              <button
                className="topbar-dropdown-item topbar-dropdown-logout"
                type="button"
                role="menuitem"
                onClick={logout}
                disabled={loggingOut}
              >
                {loggingOut ? "ログアウト中..." : "ログアウト"}
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
