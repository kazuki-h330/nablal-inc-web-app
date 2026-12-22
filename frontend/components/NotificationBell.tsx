"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { apiFetch } from "@/lib/api";
import { shortCustomerName } from "@/lib/format";
import { ACTION_LABELS, TARGET_ROUTES } from "@/lib/operationLog";

type DeadlineItem = {
  key: string;
  kind: "order" | "sales";
  id: number;
  label: string;
  title: string;
  customer_name: string;
  due_date: string;
  days_left: number;
  quantity: number | null;
  unit: string;
  unread: boolean;
};

type ActivityItem = {
  key: string;
  id: number;
  action: string;
  user_name: string;
  target_type: string | null;
  target_id: number | null;
  target_label: string | null;
  detail: string | null;
  created_at: string;
  unread: boolean;
};

type NotificationFeed = {
  today: string;
  window_days: number;
  seen_at: string | null;
  unread_count: number;
  deadlines: DeadlineItem[];
  activities: ActivityItem[];
};

function dueBadge(days: number): { text: string; tone: "overdue" | "soon" | "later" } {
  if (days < 0) return { text: `${-days}日超過`, tone: "overdue" };
  if (days === 0) return { text: "今日", tone: "overdue" };
  if (days === 1) return { text: "明日", tone: "soon" };
  return { text: `あと${days}日`, tone: days <= 3 ? "soon" : "later" };
}

function shortDate(iso: string) {
  const [, month, day] = iso.split("-");
  return `${Number(month)}/${Number(day)}`;
}

function relativeTime(iso: string) {
  const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return "たった今";
  if (minutes < 60) return `${minutes}分前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}時間前`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}日前`;
  const date = new Date(iso);
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

function deadlineHref(item: DeadlineItem) {
  if (item.kind === "order") return `/orders?q=${encodeURIComponent(item.label)}`;
  return item.title ? `/sales?q=${encodeURIComponent(item.title)}` : "/sales";
}

function activityHref(item: ActivityItem): string | null {
  if (!item.target_type || item.action.startsWith("delete_")) return null;
  const base = TARGET_ROUTES[item.target_type];
  if (!base) return null;
  // 受注台帳 and 納品台帳 open with ?q= as their search; the other pages open at their list.
  if ((item.target_type === "order" || item.target_type === "sales") && item.target_label) {
    return `${base}?q=${encodeURIComponent(item.target_label)}`;
  }
  return base;
}

// Date and quantity come before the customer, so a narrow panel cuts off the least important part.
function deadlineSub(item: DeadlineItem) {
  const parts = [item.kind === "order" ? `受注 ${item.label}` : item.label ? `納品 ${item.label}` : "納品台帳"];
  parts.push(`${item.kind === "order" ? "納期" : "完了予定"} ${shortDate(item.due_date)}`);
  if (item.quantity) parts.push(`${item.kind === "order" ? "残" : ""}${item.quantity}${item.unit}`);
  const customer = shortCustomerName(item.customer_name);
  if (customer) parts.push(customer);
  return parts.join(" ・ ");
}

function withRead<T extends { key: string; unread: boolean }>(list: T[], key: string): T[] {
  return list.map((entry) => (entry.key === key ? { ...entry, unread: false } : entry));
}

// Marks one item read and takes one off the count; an item already read changes nothing.
function markReadInFeed(feed: NotificationFeed, key: string): NotificationFeed {
  const wasUnread = [...feed.deadlines, ...feed.activities].some((entry) => entry.key === key && entry.unread);
  if (!wasUnread) return feed;
  return {
    ...feed,
    unread_count: Math.max(0, feed.unread_count - 1),
    deadlines: withRead(feed.deadlines, key),
    activities: withRead(feed.activities, key),
  };
}

function ReadCheck({ unread, onRead }: { unread: boolean; onRead: () => void }) {
  const label = unread ? "既読にする" : "既読";
  return (
    <button
      type="button"
      className={`notif-check${unread ? "" : " notif-check-done"}`}
      onClick={onRead}
      disabled={!unread}
      aria-label={label}
      title={label}
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M5 12.5l4.5 4.5L19 7.5" />
      </svg>
    </button>
  );
}

// The list pages read ?q= only when they load, so a link to the page already open must reload it.
function ItemLink({
  href,
  pathname,
  onNavigate,
  children,
}: {
  href: string;
  pathname: string;
  onNavigate: () => void;
  children: React.ReactNode;
}) {
  if (href.split("?")[0] === pathname) {
    return (
      <a href={href} className="notif-item" onClick={onNavigate}>
        {children}
      </a>
    );
  }
  return (
    <Link href={href} className="notif-item" onClick={onNavigate}>
      {children}
    </Link>
  );
}

// Same breakpoint as globals.css, where the top bar is hidden and the sidebar becomes the page header.
const MOBILE_QUERY = "(max-width: 900px)";

function subscribeToWidth(onChange: () => void) {
  const query = window.matchMedia(MOBILE_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/**
 * The bell is placed twice: in the top bar on wide screens and in the sidebar header on narrow ones.
 * Only the copy that fits the current width renders, so there is one panel and one poller.
 */
export default function NotificationBell({ placement }: { placement: "topbar" | "sidebar" }) {
  const narrow = useSyncExternalStore(
    subscribeToWidth,
    () => window.matchMedia(MOBILE_QUERY).matches,
    () => false,
  );
  if ((placement === "sidebar") !== narrow) return null;
  return <Bell />;
}

function Bell() {
  const pathname = usePathname();
  const [feed, setFeed] = useState<NotificationFeed | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const openRef = useRef(false);
  const ref = useRef<HTMLDivElement>(null);
  const pendingReads = useRef(new Set<Promise<unknown>>());

  const load = useCallback(async () => {
    // A read mark still on its way must be saved first, or the reload would show it unread again.
    await Promise.allSettled([...pendingReads.current]);
    try {
      const data = await apiFetch<NotificationFeed>("/notifications");
      setFeed(data);
      setFailed(false);
      return data;
    } catch {
      setFailed(true);
      return null;
    }
  }, []);

  useEffect(() => {
    load();
    // No timed polling: a check every few minutes would keep the free Neon database from ever
    // scaling to zero. Refresh only when the person comes back to the tab, and not while the
    // panel is open, so its unread marks stay put.
    const refresh = () => {
      if (document.visibilityState === "visible" && !openRef.current) load();
    };
    document.addEventListener("visibilitychange", refresh);
    return () => document.removeEventListener("visibilitychange", refresh);
  }, [load]);

  const close = useCallback(() => {
    openRef.current = false;
    setOpen(false);
  }, []);

  useEffect(() => {
    if (!open) return;
    function handleClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") close();
    }
    document.addEventListener("mousedown", handleClick);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open, close]);

  // Opening the panel marks nothing read; each item is marked when clicked or checked.
  function toggle() {
    if (open) {
      close();
      return;
    }
    openRef.current = true;
    setOpen(true);
    load();
  }

  function markRead(key: string) {
    const item = [...(feed?.deadlines ?? []), ...(feed?.activities ?? [])].find((entry) => entry.key === key);
    if (!item?.unread) return;
    setFeed((current) => (current ? markReadInFeed(current, key) : current));
    // keepalive lets the request finish when the click reloads the page.
    trackSave(
      apiFetch("/notifications/read", {
        method: "POST",
        body: JSON.stringify({ keys: [key] }),
        keepalive: true,
      }),
    );
  }

  function markAllRead() {
    if (!feed || feed.unread_count === 0) return;
    setFeed((current) =>
      current
        ? {
            ...current,
            unread_count: 0,
            deadlines: current.deadlines.map((entry) => ({ ...entry, unread: false })),
            activities: current.activities.map((entry) => ({ ...entry, unread: false })),
          }
        : current,
    );
    trackSave(apiFetch("/notifications/seen", { method: "POST" }));
  }

  // A reload waits for the save; if the save fails, the server's state is shown again.
  function trackSave(request: Promise<unknown>) {
    pendingReads.current.add(request);
    request.then(
      () => pendingReads.current.delete(request),
      () => {
        pendingReads.current.delete(request);
        load();
      },
    );
  }

  function openItem(key: string) {
    markRead(key);
    close();
  }

  const unread = feed?.unread_count ?? 0;
  const deadlines = feed?.deadlines ?? [];
  const activities = feed?.activities ?? [];

  return (
    <div className="notif" ref={ref}>
      <button
        className="notif-btn"
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={unread > 0 ? `通知（未読${unread}件）` : "通知"}
        title="通知"
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M18 8a6 6 0 10-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 01-3.46 0" />
        </svg>
        {unread > 0 && <span className="notif-badge">{unread > 99 ? "99+" : unread}</span>}
      </button>

      {open && (
        <div className="notif-panel" role="dialog" aria-label="通知">
          <div className="notif-head">
            <span className="notif-head-title">通知</span>
            <div className="notif-head-side">
              {feed && <span className="notif-head-note">納期は{feed.window_days}日先まで表示</span>}
              <button type="button" className="notif-read-all" onClick={markAllRead} disabled={unread === 0}>
                すべて既読
              </button>
            </div>
          </div>

          <div className="notif-body">
            {!feed ? (
              <p className="notif-empty">{failed ? "通知を読み込めませんでした。" : "読み込み中..."}</p>
            ) : (
              <>
                <h3 className="notif-section-title">
                  納期が近い案件
                  <span className="notif-count">{deadlines.length}</span>
                </h3>
                {deadlines.length === 0 ? (
                  <p className="notif-empty">{feed.window_days}日以内に納期を迎える案件はありません。</p>
                ) : (
                  <ul className="notif-list">
                    {deadlines.map((item) => {
                      const badge = dueBadge(item.days_left);
                      return (
                        <li key={item.key} className="notif-row">
                          <ItemLink href={deadlineHref(item)} pathname={pathname} onNavigate={() => openItem(item.key)}>
                            <span className={`notif-dot${item.unread ? "" : " notif-dot-read"}`} aria-hidden="true" />
                            <span className={`notif-due notif-due-${badge.tone}`}>{badge.text}</span>
                            <span className="notif-main">
                              <span className="notif-title" title={item.title}>{item.title || item.label || "—"}</span>
                              <span className="notif-sub" title={deadlineSub(item)}>{deadlineSub(item)}</span>
                            </span>
                          </ItemLink>
                          <ReadCheck unread={item.unread} onRead={() => markRead(item.key)} />
                        </li>
                      );
                    })}
                  </ul>
                )}

                <h3 className="notif-section-title">最近の操作</h3>
                {activities.length === 0 ? (
                  <p className="notif-empty">ほかのユーザーの最近の操作はありません。</p>
                ) : (
                  <ul className="notif-list">
                    {activities.map((item) => {
                      const href = activityHref(item);
                      const content = (
                        <>
                          <span className={`notif-dot${item.unread ? "" : " notif-dot-read"}`} aria-hidden="true" />
                          <span className="notif-main">
                            <span className="notif-title">
                              {item.user_name || "—"}さんが{ACTION_LABELS[item.action] ?? item.action}
                            </span>
                            <span className="notif-sub">
                              {[item.target_label, item.detail].filter(Boolean).join(" ・ ") || "—"}
                            </span>
                          </span>
                          <span className="notif-time">{relativeTime(item.created_at)}</span>
                        </>
                      );
                      return (
                        <li key={item.key} className="notif-row">
                          {href ? (
                            <ItemLink href={href} pathname={pathname} onNavigate={() => openItem(item.key)}>
                              {content}
                            </ItemLink>
                          ) : (
                            <div className="notif-item">{content}</div>
                          )}
                          <ReadCheck unread={item.unread} onRead={() => markRead(item.key)} />
                        </li>
                      );
                    })}
                  </ul>
                )}
              </>
            )}
          </div>

          <Link href="/logs" className="notif-foot" onClick={close}>
            操作ログをすべて見る
          </Link>
        </div>
      )}
    </div>
  );
}
