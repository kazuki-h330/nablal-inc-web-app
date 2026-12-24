"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { apiJson } from "@/lib/api";
import type { User } from "@/lib/types";

/** Where to go after logging in: the page the user was on when the session ran out, if any. */
function nextPath(): string {
  const next = new URLSearchParams(window.location.search).get("next");
  // Only a path on this site: never another site ("//…") or the login page itself.
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\") || next.startsWith("/login")) {
    return "/dashboard";
  }
  return next;
}

export default function LoginPage() {
  const router = useRouter();
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [returning, setReturning] = useState(false);

  useEffect(() => {
    // Sent here from another page because the session ran out (lib/api.ts).
    setReturning(new URLSearchParams(window.location.search).has("next"));
  }, []);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      await apiJson<User>("/auth/login", "POST", { email: loginId, password });
      router.replace(nextPath());
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "ログインに失敗しました。");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-shell">
        <aside className="login-brand">
          <img
            className="login-brand-logo"
            src="/nablal-logo-white.png"
            alt="Nablal Inc."
            width={900}
            height={157}
          />
          <div className="login-brand-copy">
            <p className="login-brand-kicker">Business Management</p>
            <h2 className="login-brand-title">
              見積から請求まで、
              <br />
              ひとつの流れに。
            </h2>
            <p className="login-brand-text">
              見積・受注・納品・請求の情報を、ひとつの画面で確認できます。
            </p>
          </div>
          <p className="login-brand-footer">Nablal Inc.</p>
        </aside>

        <div className="login-card">
          <p className="login-eyebrow">業務管理システム</p>
          <h1 className="login-title">ログイン</h1>
          <p className="login-sub">アカウント情報を入力してください。</p>

          <form onSubmit={onSubmit}>
            {error ? (
              <div className="alert alert-error">{error}</div>
            ) : returning ? (
              <div className="alert alert-info">続けるにはログインしてください。ログイン後、元の画面に戻ります。</div>
            ) : null}

            <div className="field" style={{ marginBottom: 14 }}>
              <label htmlFor="login-id">ログインID</label>
              <input
                id="login-id"
                type="text"
                autoComplete="username"
                value={loginId}
                onChange={(event) => setLoginId(event.target.value)}
                placeholder="管理者IDを入力"
                required
              />
            </div>

            <div className="field" style={{ marginBottom: 18 }}>
              <label htmlFor="password">パスワード</label>
              <input
                id="password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </div>

            <button className="btn btn-primary" type="submit" disabled={loading} style={{ width: "100%" }}>
              {loading ? "ログイン中..." : "ログイン"}
            </button>
          </form>

          <p className="login-copyright">© Nablal Inc.</p>
        </div>
      </div>
    </div>
  );
}
