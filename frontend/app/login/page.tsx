"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { ApiError, apiJson } from "@/lib/api";
import type { LoginStep } from "@/lib/types";

const PASSWORD_MIN_LENGTH = 10;

/** Where to go after logging in: the page the user was on when the session ran out, if any. */
function nextPath(): string {
  const next = new URLSearchParams(window.location.search).get("next");
  // Only a path on this site: never another site ("//…") or the login page itself.
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\") || next.startsWith("/login")) {
    return "/dashboard";
  }
  return next;
}

// The screens of one login: password → authenticator code (or the first-time setup) → the
// 復旧コード right after setup → a new password when the old one is under 10 characters.
type Stage = "password" | "otp" | "setup" | "recovery" | "newPassword";

type Setup = { secret: string; qr: string };

function groupKey(secret: string): string {
  return (secret.match(/.{1,4}/g) ?? [secret]).join(" ");
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export default function LoginPage() {
  const router = useRouter();
  const [stage, setStage] = useState<Stage>("password");
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);
  const [remember, setRemember] = useState(false);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [recoverySaved, setRecoverySaved] = useState(false);
  const [afterRecovery, setAfterRecovery] = useState<"done" | "newPassword">("done");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [copied, setCopied] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [returning, setReturning] = useState(false);

  useEffect(() => {
    // Sent here from another page because the session ran out (lib/api.ts).
    setReturning(new URLSearchParams(window.location.search).has("next"));
  }, []);

  function finish() {
    router.replace(nextPath());
    router.refresh();
  }

  function restart(message = "") {
    setStage("password");
    setPassword("");
    setCode("");
    setUseRecovery(false);
    setSetup(null);
    setError(message);
  }

  /** Moves to whatever the server says comes next. */
  function show(result: LoginStep) {
    setCode("");
    setError("");
    if (result.recovery_codes && result.recovery_codes.length > 0) {
      setRecoveryCodes(result.recovery_codes);
      setRecoverySaved(false);
      setAfterRecovery(result.step === "password" ? "newPassword" : "done");
      setStage("recovery");
      return;
    }
    if (result.step === "done") finish();
    else if (result.step === "otp") setStage("otp");
    else if (result.step === "password") setStage("newPassword");
    else if (result.step === "setup") {
      setSetup({ secret: result.otp_secret ?? "", qr: result.otp_qr ?? "" });
      setStage("setup");
    }
  }

  function fail(err: unknown) {
    // 410: the half-done login timed out. 429: locked after too many wrong tries. Both start over.
    if (err instanceof ApiError && (err.status === 410 || err.status === 429)) {
      restart(err.message);
      return;
    }
    setError(err instanceof Error ? err.message : "ログインに失敗しました。");
  }

  async function submitPassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      show(await apiJson<LoginStep>("/auth/login", "POST", { email: loginId, password }));
    } catch (err) {
      fail(err);
    } finally {
      setLoading(false);
    }
  }

  async function submitCode(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError("");
    try {
      show(await apiJson<LoginStep>("/auth/login/otp", "POST", { code: code.trim(), remember }));
    } catch (err) {
      fail(err);
    } finally {
      setLoading(false);
    }
  }

  async function submitNewPassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (newPassword.length < PASSWORD_MIN_LENGTH) {
      setError(`パスワードは${PASSWORD_MIN_LENGTH}文字以上で入力してください。`);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("確認用のパスワードが一致しません。");
      return;
    }
    setLoading(true);
    setError("");
    try {
      show(await apiJson<LoginStep>("/auth/login/password", "POST", { new_password: newPassword }));
    } catch (err) {
      fail(err);
    } finally {
      setLoading(false);
    }
  }

  async function copy(text: string, what: string) {
    setCopied((await copyText(text)) ? what : "");
    setTimeout(() => setCopied(""), 2500);
  }

  function downloadRecoveryCodes() {
    const text = [
      "Nablal 業務管理システム 復旧コード",
      `ログインID: ${loginId}`,
      "スマートフォンが使えないとき、認証コードの代わりに1つずつ使えます（各1回）。",
      "",
      ...recoveryCodes,
      "",
    ].join("\r\n");
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "nablal-recovery-codes.txt";
    link.click();
    URL.revokeObjectURL(url);
  }

  const errorBox = error ? <div className="alert alert-error">{error}</div> : null;
  const restartButton = (
    <button className="login-link-button" type="button" onClick={() => restart()}>
      最初からやり直す
    </button>
  );
  const rememberBox = (
    <label className="login-remember">
      <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
      このブラウザでは30日間コードの入力を省略する
    </label>
  );

  let body: React.ReactNode;
  if (stage === "setup" && setup) {
    body = (
      <>
        <h1 className="login-title">二段階認証の設定</h1>
        <p className="login-sub">初回のみの設定です。スマートフォンの認証アプリを使います。</p>
        <form onSubmit={submitCode}>
          {errorBox}
          <ol className="login-steps">
            <li>認証アプリ（Google Authenticator、Microsoft Authenticator など）を開きます。</li>
            <li>
              アプリで下のQRコードを読み取ります。読み取れない場合は、キーを入力してください。
              <div className="login-qr">
                <img src={setup.qr} alt="二段階認証のQRコード" width={180} height={180} />
              </div>
              <div className="login-key">
                <span className="login-key-label">キー</span>
                <code className="login-key-value">{groupKey(setup.secret)}</code>
                <button className="btn btn-secondary btn-sm" type="button" onClick={() => copy(setup.secret, "key")}>
                  {copied === "key" ? "コピーしました" : "コピー"}
                </button>
              </div>
            </li>
            <li>アプリに表示された6桁のコードを入力します。</li>
          </ol>
          <div className="field" style={{ marginBottom: 12 }}>
            <label htmlFor="otp-code">認証コード（6桁）</label>
            <input
              id="otp-code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              pattern="\d{6}"
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
              placeholder="123456"
              required
              autoFocus
            />
          </div>
          {rememberBox}
          <button className="btn btn-primary" type="submit" disabled={loading} style={{ width: "100%" }}>
            {loading ? "確認中..." : "設定してログイン"}
          </button>
          {restartButton}
        </form>
      </>
    );
  } else if (stage === "otp") {
    body = (
      <>
        <h1 className="login-title">認証コードの入力</h1>
        <p className="login-sub">
          {useRecovery
            ? "保存しておいた復旧コードを1つ入力してください。"
            : "認証アプリに表示されている6桁のコードを入力してください。"}
        </p>
        <form onSubmit={submitCode}>
          {errorBox}
          <div className="field" style={{ marginBottom: 12 }}>
            <label htmlFor="otp-code">{useRecovery ? "復旧コード" : "認証コード（6桁）"}</label>
            {useRecovery ? (
              <input
                key="recovery"
                id="otp-code"
                type="text"
                autoComplete="off"
                maxLength={11}
                value={code}
                onChange={(event) => setCode(event.target.value)}
                placeholder="xxxxx-xxxxx"
                required
                autoFocus
              />
            ) : (
              <input
                key="otp"
                id="otp-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                pattern="\d{6}"
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
                placeholder="123456"
                required
                autoFocus
              />
            )}
          </div>
          {rememberBox}
          <button className="btn btn-primary" type="submit" disabled={loading} style={{ width: "100%" }}>
            {loading ? "確認中..." : "ログイン"}
          </button>
          <button
            className="login-link-button"
            type="button"
            onClick={() => {
              setUseRecovery((value) => !value);
              setCode("");
              setError("");
            }}
          >
            {useRecovery ? "認証アプリのコードを使う" : "スマートフォンが使えない場合（復旧コード）"}
          </button>
          {restartButton}
        </form>
      </>
    );
  } else if (stage === "recovery") {
    body = (
      <>
        <h1 className="login-title">復旧コードの保存</h1>
        <p className="login-sub">
          スマートフォンをなくしたときなどに、認証コードの代わりに1つずつ使えます（各1回）。
          この画面を離れると二度と表示されません。
        </p>
        <ul className="login-recovery-codes">
          {recoveryCodes.map((item) => (
            <li key={item}>
              <code>{item}</code>
            </li>
          ))}
        </ul>
        <div className="login-recovery-actions">
          <button className="btn btn-secondary btn-sm" type="button" onClick={() => copy(recoveryCodes.join("\n"), "codes")}>
            {copied === "codes" ? "コピーしました" : "コピー"}
          </button>
          <button className="btn btn-secondary btn-sm" type="button" onClick={downloadRecoveryCodes}>
            テキストで保存
          </button>
        </div>
        <label className="login-remember">
          <input
            type="checkbox"
            checked={recoverySaved}
            onChange={(event) => setRecoverySaved(event.target.checked)}
          />
          復旧コードを安全な場所に保存しました
        </label>
        <button
          className="btn btn-primary"
          type="button"
          disabled={!recoverySaved}
          style={{ width: "100%" }}
          onClick={() => {
            setRecoveryCodes([]);
            if (afterRecovery === "newPassword") setStage("newPassword");
            else finish();
          }}
        >
          次へ
        </button>
      </>
    );
  } else if (stage === "newPassword") {
    body = (
      <>
        <h1 className="login-title">パスワードの変更</h1>
        <p className="login-sub">
          パスワードが{PASSWORD_MIN_LENGTH}文字未満です。続けるには、{PASSWORD_MIN_LENGTH}文字以上の新しいパスワードを設定してください。
        </p>
        <form onSubmit={submitNewPassword}>
          {errorBox}
          <div className="field" style={{ marginBottom: 14 }}>
            <label htmlFor="new-password">新しいパスワード（{PASSWORD_MIN_LENGTH}文字以上）</label>
            <input
              id="new-password"
              type="password"
              autoComplete="new-password"
              minLength={PASSWORD_MIN_LENGTH}
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              required
              autoFocus
            />
          </div>
          <div className="field" style={{ marginBottom: 18 }}>
            <label htmlFor="confirm-password">新しいパスワード（確認）</label>
            <input
              id="confirm-password"
              type="password"
              autoComplete="new-password"
              minLength={PASSWORD_MIN_LENGTH}
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              required
            />
          </div>
          <button className="btn btn-primary" type="submit" disabled={loading} style={{ width: "100%" }}>
            {loading ? "変更中..." : "変更してログイン"}
          </button>
          {restartButton}
        </form>
      </>
    );
  } else {
    body = (
      <>
        <h1 className="login-title">ログイン</h1>
        <p className="login-sub">アカウント情報を入力してください。</p>

        <form onSubmit={submitPassword}>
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
      </>
    );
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
          {body}
          <p className="login-copyright">© Nablal Inc.</p>
        </div>
      </div>
    </div>
  );
}
