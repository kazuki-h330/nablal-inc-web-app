"use client";

import Image from "next/image";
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
      <div className="login-card">
        <div className="login-logo">
          <Image src="/nablal-logo.png" alt="Nablal inc." width={220} height={38} priority />
        </div>
        <h1 className="login-title">ログイン</h1>
        <p className="login-sub">Phase1 管理システム</p>

        <form onSubmit={onSubmit}>
          {error ? <div className="alert alert-error">{error}</div> : null}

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
      </div>
    </div>
  );
}
