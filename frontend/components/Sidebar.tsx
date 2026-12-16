"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { apiFetch } from "@/lib/api";
import type { User } from "@/lib/types";

const NAV = [
  { href: "/dashboard", label: "ホーム", description: "売上と受注の状況を確認" },
  { href: "/quotes", label: "見積", description: "見積の作成・修正とL加工 / 3Dの分析" },
  { href: "/ai-quote", label: "AI見積支援", description: "図面から類似案件を探して見積案を作成" },
  { href: "/orders", label: "受注台帳", description: "受注・納期・月別売上予測・ガントチャート" },
  { href: "/sales", label: "納品台帳", description: "日々の納品・売上明細と年度別グラフ" },
  { href: "/invoices", label: "請求書", description: "請求書の作成・印刷・PDF保存" },
  { href: "/consolidated", label: "全年度台帳", description: "過去データの売上推移・主要顧客・単品割合" },
  { href: "/customers", label: "顧客マスタ", description: "顧客の一覧・検索・登録" },
  { href: "/items", label: "品名マスタ", description: "リピート品の品名・単価を管理" },
  { href: "/data", label: "データ更新", description: "Excelファイルの取り込みとバックアップ" },
];

export default function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    apiFetch<User>("/auth/me").then(setUser).catch(() => setUser(null));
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

  return (
    <aside className="sidebar">
      <Link href="/dashboard" className="sidebar-brand" aria-label="Nablal ホーム">
        <img src="/nablal-logo.png" alt="Nablal Inc." width={900} height={157} />
        <span className="sidebar-brand-sub">Phase1 管理システム</span>
      </Link>
      <div className="sidebar-label">メニュー</div>

      <nav className="nav" aria-label="メインメニュー">
        {NAV.map((item) => {
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`nav-link${active ? " active" : ""}`}
              aria-current={active ? "page" : undefined}
            >
              <span className="nav-link-label">{item.label}</span>
              <span className="nav-desc">{item.description}</span>
            </Link>
          );
        })}
      </nav>

      <div className="sidebar-footer">
        <div className="user-box">
          <div className="user-name">{user?.name ?? "—"}</div>
          <div className="user-role">{user?.role === "admin" ? "管理者" : user?.role ?? ""}</div>
        </div>
        <button className="logout-btn" type="button" onClick={logout} disabled={loggingOut}>
          {loggingOut ? "ログアウト中..." : "ログアウト"}
        </button>
      </div>
    </aside>
  );
}
