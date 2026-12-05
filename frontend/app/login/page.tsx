"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { apiJson } from "@/lib/api";
import type { User } from "@/lib/types";

export default function LoginPage() {
  const router = useRouter();
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      await apiJson<User>("/auth/login", "POST", { email: loginId, password });
      router.replace("/dashboard");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "ログインに失敗しました。");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-left">
        <div className="login-left-content">
          <img src="/nablal-logo-white.png" alt="Nablal inc." width={200} height={34} className="login-brand-logo" />
          <h2 className="login-brand-title">内部業務システム</h2>
          <p className="login-brand-desc">
            見積・受注・納品・請求書・売上管理・データ分析を一元管理。
            <br />
            業務の効率化と経営判断をサポートします。
          </p>
          <div className="login-brand-features">
            <div className="login-feature">
              <span className="login-feature-icon">&#9633;</span>
              <span>受注・納品台帳</span>
            </div>
            <div className="login-feature">
              <span className="login-feature-icon">&#9633;</span>
              <span>見積・請求書作成</span>
            </div>
            <div className="login-feature">
              <span className="login-feature-icon">&#9633;</span>
              <span>売上分析・レポート</span>
            </div>
          </div>
        </div>
      </div>

      <div className="login-right">
        <div className="login-card">
          <div className="login-card-header">
            <h1 className="login-title">ログイン</h1>
            <p className="login-sub">アカウント情報を入力してください</p>
          </div>

          <form onSubmit={onSubmit}>
            {error ? <div className="alert alert-error">{error}</div> : null}

            <div className="login-field">
              <label htmlFor="login-id">ログインID</label>
              <div className="login-input-wrap">
                <svg className="login-input-icon" viewBox="0 0 20 20" fill="currentColor" width="18" height="18">
                  <path d="M10 10a4 4 0 100-8 4 4 0 000 8zm-6.5 8a6.5 6.5 0 0113 0h-13z" />
                </svg>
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
            </div>

            <div className="login-field">
              <label htmlFor="password">パスワード</label>
              <div className="login-input-wrap">
                <svg className="login-input-icon" viewBox="0 0 20 20" fill="currentColor" width="18" height="18">
                  <path fillRule="evenodd" d="M5 9V7a5 5 0 0110 0v2a2 2 0 012 2v5a2 2 0 01-2 2H5a2 2 0 01-2-2v-5a2 2 0 012-2zm8-2v2H7V7a3 3 0 016 0z" clipRule="evenodd" />
                </svg>
                <input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="パスワードを入力"
                  required
                />
              </div>
            </div>

            <button className="login-btn" type="submit" disabled={loading}>
              {loading ? (
                <span className="login-btn-loading">
                  <span className="login-spinner" />
                  ログイン中...
                </span>
              ) : (
                "ログイン"
              )}
            </button>
          </form>

          <div className="login-footer">
            <img src="/nablal-seal.png" alt="" width={28} height={28} className="login-footer-seal" />
            <span>Nablal inc.</span>
          </div>
        </div>
      </div>
    </div>
  );
}
