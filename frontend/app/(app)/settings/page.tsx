"use client";

import { useEffect, useState } from "react";

import { apiFetch, apiJson } from "@/lib/api";
import type { OperationLog, User } from "@/lib/types";

const ROLE_LABELS: Record<string, string> = {
  admin: "管理者",
  manager: "マネージャー",
  staff: "スタッフ",
};

function fmtLogin(iso: string | null | undefined) {
  if (!iso) return "未ログイン";
  const d = new Date(iso);
  return d.toLocaleString("ja-JP", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function fmtDate(iso: string) {
  const d = new Date(iso);
  return d.toLocaleString("ja-JP", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export default function SettingsPage() {
  const [user, setUser] = useState<User | null>(null);
  const [tab, setTab] = useState<"password" | "users" | "login-history">("password");

  useEffect(() => {
    apiFetch<User>("/auth/me").then(setUser).catch(() => {});
  }, []);

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">システム設定</h1>
          <p className="page-subtitle">アカウント管理・ログイン履歴</p>
        </div>
      </div>

      <div className="report-tabs">
        <button
          className={`report-tab${tab === "password" ? " active" : ""}`}
          onClick={() => setTab("password")}
        >
          パスワード変更
        </button>
        {user?.role === "admin" && (
          <button
            className={`report-tab${tab === "users" ? " active" : ""}`}
            onClick={() => setTab("users")}
          >
            アカウント管理
          </button>
        )}
        <button
          className={`report-tab${tab === "login-history" ? " active" : ""}`}
          onClick={() => setTab("login-history")}
        >
          ログイン履歴
        </button>
      </div>

      {tab === "password" && <PasswordSection />}
      {tab === "users" && user?.role === "admin" && <UsersSection />}
      {tab === "login-history" && <LoginHistorySection />}
    </>
  );
}

function PasswordSection() {
  const [current, setCurrent] = useState("");
  const [newPw, setNewPw] = useState("");
  const [confirm, setConfirm] = useState("");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMsg("");
    setErr("");
    if (newPw !== confirm) {
      setErr("新しいパスワードが一致しません。");
      return;
    }
    if (newPw.length < 6) {
      setErr("パスワードは6文字以上で入力してください。");
      return;
    }
    setSaving(true);
    try {
      await apiJson("/auth/change-password", "POST", {
        current_password: current,
        new_password: newPw,
      });
      setMsg("パスワードを変更しました。");
      setCurrent("");
      setNewPw("");
      setConfirm("");
    } catch (e: unknown) {
      setErr((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="card">
      <div className="card-body">
        <h2 style={{ margin: "0 0 18px", fontSize: 18, fontWeight: 600 }}>パスワード変更</h2>
        {msg && <div className="alert alert-info">{msg}</div>}
        {err && <div className="alert alert-error">{err}</div>}
        <form onSubmit={submit} style={{ maxWidth: 400 }}>
          <div className="field" style={{ marginBottom: 14 }}>
            <label>現在のパスワード</label>
            <input
              type="password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              required
            />
          </div>
          <div className="field" style={{ marginBottom: 14 }}>
            <label>新しいパスワード</label>
            <input
              type="password"
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              required
              minLength={6}
            />
          </div>
          <div className="field" style={{ marginBottom: 20 }}>
            <label>新しいパスワード（確認）</label>
            <input
              type="password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              required
              minLength={6}
            />
          </div>
          <button className="btn btn-primary" type="submit" disabled={saving}>
            {saving ? "変更中..." : "パスワードを変更"}
          </button>
        </form>
      </div>
    </div>
  );
}

function LoginHistorySection() {
  const [logs, setLogs] = useState<OperationLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 50;

  async function load(p: number) {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set("limit", String(pageSize));
      params.set("offset", String((p - 1) * pageSize));
      const data = await apiFetch<{ items: OperationLog[]; total: number }>(
        `/logs/login-history?${params}`
      );
      setLogs(data.items);
      setTotal(data.total);
      setPage(p);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load(1);
  }, []);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="card">
      <div className="card-body">
        <h2 style={{ margin: "0 0 18px", fontSize: 18, fontWeight: 600 }}>ログイン履歴</h2>

        {loading ? (
          <div className="empty">読み込み中...</div>
        ) : logs.length === 0 ? (
          <div className="empty">
            <div className="empty-title">ログイン履歴がありません</div>
          </div>
        ) : (
          <>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>日時</th>
                    <th>ユーザー</th>
                    <th>役職</th>
                    <th>メールアドレス</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((log) => (
                    <tr key={log.id}>
                      <td style={{ whiteSpace: "nowrap" }}>{fmtDate(log.created_at)}</td>
                      <td>{log.user_name || "—"}</td>
                      <td>{(log as Record<string, unknown>).user_position as string || "—"}</td>
                      <td>{(log as Record<string, unknown>).user_email as string || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div className="pagination">
                <span className="muted" style={{ fontSize: 12 }}>
                  全{total}件 / {page}ページ目
                </span>
                <div className="pagination-buttons">
                  <button
                    className="btn btn-secondary btn-sm pagination-page"
                    disabled={page <= 1}
                    onClick={() => load(page - 1)}
                  >
                    前へ
                  </button>
                  <button
                    className="btn btn-secondary btn-sm pagination-page"
                    disabled={page >= totalPages}
                    onClick={() => load(page + 1)}
                  >
                    次へ
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function UsersSection() {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);

  async function loadUsers() {
    setLoading(true);
    try {
      const data = await apiFetch<User[]>("/auth/users");
      setUsers(data);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadUsers();
  }, []);

  return (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>アカウント管理</h2>
        <button className="btn btn-primary btn-sm" onClick={() => setShowCreate(true)}>
          新規ユーザー
        </button>
      </div>

      {showCreate && (
        <CreateUserForm
          onClose={() => setShowCreate(false)}
          onCreated={() => {
            setShowCreate(false);
            loadUsers();
          }}
        />
      )}

      {loading ? (
        <div className="empty">読み込み中...</div>
      ) : (
        <div className="settings-user-list">
          {users.map((u) => (
            <UserCard key={u.id} user={u} onUpdated={loadUsers} />
          ))}
        </div>
      )}
    </>
  );
}

function UserCard({ user, onUpdated }: { user: User; onUpdated: () => void }) {
  const [expanded, setExpanded] = useState(false);
  const [editRole, setEditRole] = useState(false);
  const [role, setRole] = useState(user.role);
  const [editPos, setEditPos] = useState(false);
  const [position, setPosition] = useState(user.position ?? "");
  const [saving, setSaving] = useState(false);
  const [resetMsg, setResetMsg] = useState("");

  const initial = user.name?.charAt(0) ?? "?";

  async function saveRole() {
    if (role === user.role) { setEditRole(false); return; }
    setSaving(true);
    try {
      await apiJson(`/auth/users/${user.id}`, "PUT", { role });
      setEditRole(false);
      onUpdated();
    } finally { setSaving(false); }
  }

  async function savePosition() {
    setSaving(true);
    try {
      await apiJson(`/auth/users/${user.id}`, "PUT", { position: position.trim() });
      setEditPos(false);
      onUpdated();
    } finally { setSaving(false); }
  }

  async function toggleActive() {
    await apiJson(`/auth/users/${user.id}`, "PUT", { is_active: !user.is_active });
    onUpdated();
  }

  async function resetPassword() {
    const pw = prompt("新しいパスワードを入力してください（6文字以上）:");
    if (!pw || pw.length < 6) return;
    try {
      await apiJson(`/auth/users/${user.id}/reset-password`, "POST", { new_password: pw });
      setResetMsg("リセット完了");
      setTimeout(() => setResetMsg(""), 3000);
    } catch (e: unknown) {
      alert((e as Error).message);
    }
  }

  return (
    <div className={`settings-user-card${user.is_active === false ? " settings-user-inactive" : ""}`}>
      <div className="settings-user-main" onClick={() => setExpanded((v) => !v)}>
        <span className={`topbar-avatar topbar-avatar-${user.role}`}>{initial}</span>
        <div className="settings-user-info">
          <div className="settings-user-name-row">
            <span className="settings-user-name">{user.name}</span>
            {user.position && (
              <span className="settings-user-position">{user.position}</span>
            )}
          </div>
          <div className="settings-user-meta-row">
            <span className={`topbar-role-badge topbar-role-${user.role}`}>
              {ROLE_LABELS[user.role] ?? user.role}
            </span>
            <span className="settings-user-email">{user.email}</span>
            <span className="settings-user-login">
              最終ログイン {fmtLogin(user.last_login_at)}
            </span>
          </div>
        </div>
        {user.is_active === false && (
          <span className="badge badge-cancel" style={{ marginLeft: "auto", flexShrink: 0 }}>無効</span>
        )}
        <svg
          className={`settings-user-expand${expanded ? " open" : ""}`}
          width="16" height="16" viewBox="0 0 16 16" fill="none"
        >
          <path d="M4 6L8 10L12 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>

      {expanded && (
        <div className="settings-user-actions">
          <div className="settings-user-action-row">
            <span className="settings-user-action-label">権限</span>
            {editRole ? (
              <span style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <select value={role} onChange={(e) => setRole(e.target.value)} style={{ padding: "5px 8px", fontSize: 12, borderRadius: 7, border: "1px solid var(--border-strong)" }}>
                  <option value="admin">管理者</option>
                  <option value="manager">マネージャー</option>
                  <option value="staff">スタッフ</option>
                </select>
                <button className="btn btn-primary btn-sm" onClick={saveRole} disabled={saving}>保存</button>
                <button className="btn btn-secondary btn-sm" onClick={() => { setEditRole(false); setRole(user.role); }}>取消</button>
              </span>
            ) : (
              <button className="btn btn-secondary btn-sm" onClick={() => setEditRole(true)}>
                {ROLE_LABELS[user.role] ?? user.role} — 変更
              </button>
            )}
          </div>
          <div className="settings-user-action-row">
            <span className="settings-user-action-label">役職</span>
            {editPos ? (
              <span style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <input
                  value={position}
                  onChange={(e) => setPosition(e.target.value)}
                  placeholder="例: CEO, 工場長"
                  style={{ padding: "5px 8px", fontSize: 12, borderRadius: 7, border: "1px solid var(--border-strong)", width: 180 }}
                />
                <button className="btn btn-primary btn-sm" onClick={savePosition} disabled={saving}>保存</button>
                <button className="btn btn-secondary btn-sm" onClick={() => { setEditPos(false); setPosition(user.position ?? ""); }}>取消</button>
              </span>
            ) : (
              <button className="btn btn-secondary btn-sm" onClick={() => setEditPos(true)}>
                {user.position || "未設定"} — 変更
              </button>
            )}
          </div>
          <div className="settings-user-action-row">
            <span className="settings-user-action-label">パスワード</span>
            <button className="btn btn-secondary btn-sm" onClick={resetPassword}>
              {resetMsg || "リセット"}
            </button>
          </div>
          <div className="settings-user-action-row">
            <span className="settings-user-action-label">アカウント</span>
            <button className={`btn btn-sm ${user.is_active !== false ? "btn-danger" : "btn-primary"}`} onClick={toggleActive}>
              {user.is_active !== false ? "無効化" : "有効化"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function CreateUserForm({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("staff");
  const [position, setPosition] = useState("");
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    setSaving(true);
    try {
      await apiJson("/auth/users", "POST", {
        name,
        email,
        password,
        role,
        position: position.trim() || null,
      });
      onCreated();
    } catch (e: unknown) {
      setErr((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="card" style={{ marginBottom: 18, border: "1px solid var(--border-strong)", background: "var(--surface-2)" }}>
      <div className="card-body">
        <h3 style={{ margin: "0 0 14px", fontSize: 15, fontWeight: 600 }}>新規ユーザー作成</h3>
        {err && <div className="alert alert-error">{err}</div>}
        <form onSubmit={submit}>
          <div className="form-grid" style={{ maxWidth: 600 }}>
            <div className="field">
              <label>名前</label>
              <input value={name} onChange={(e) => setName(e.target.value)} required />
            </div>
            <div className="field">
              <label>役職</label>
              <input value={position} onChange={(e) => setPosition(e.target.value)} placeholder="例: CEO, 工場長" />
            </div>
            <div className="field">
              <label>メールアドレス</label>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            <div className="field">
              <label>パスワード</label>
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} />
            </div>
            <div className="field">
              <label>権限</label>
              <select value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="admin">管理者</option>
                <option value="manager">マネージャー</option>
                <option value="staff">スタッフ</option>
              </select>
            </div>
          </div>
          <div style={{ display: "flex", gap: 10, marginTop: 16 }}>
            <button className="btn btn-primary" type="submit" disabled={saving}>
              {saving ? "作成中..." : "作成"}
            </button>
            <button className="btn btn-secondary" type="button" onClick={onClose}>
              キャンセル
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
