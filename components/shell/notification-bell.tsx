"use client";
/**
 * Phase 4.1 remediation: a small notification bell. It reads the signed-in user's own notifications through the
 * approvals BFF and can mark them read. It never shows anyone else's notifications.
 * Known workflow events are translated at display time; legacy unknown events retain their stored text.
 */
import { useCallback, useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { useI18n } from "@/lib/i18n/client";
import { apCall } from "@/lib/approvals/client";
import type { NotificationRow, Page } from "@/lib/approvals/types";

export function NotificationBell() {
  const { t, locale } = useI18n();
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<NotificationRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [actionFailed, setActionFailed] = useState(false);
  const [serverUnread, setServerUnread] = useState<number | null>(null);

  const apply = useCallback((data: unknown) => {
    const page = data as (Page<NotificationRow> & { unread_count?: number }) | null;
    setRows((page?.data ?? []).slice(0, 20));
    setServerUnread(typeof page?.unread_count === "number" ? page.unread_count : null);
  }, []);

  const load = useCallback(async () => {
    const r = await apCall("GET", "notifications");
    if (r.ok) {
      apply(r.data);
      setFailed(false);
    } else setFailed(true);
  }, [apply]);

  useEffect(() => {
    let live = true;
    apCall("GET", "notifications").then((r) => {
      if (!live) return;
      if (r.ok) apply(r.data);
      else setFailed(true);
    });
    return () => {
      live = false;
    };
  }, [apply]);

  /* The server total counts the whole inbox; the loaded page is only a fallback for an older server. */
  const unread = serverUnread ?? (rows ?? []).filter((n) => !n.is_read).length;

  async function follow(n: NotificationRow) {
    setActionFailed(false);
    if (!n.is_read) {
      const r = await apCall("POST", `notifications/${n.id}/read`);
      if (!r.ok) { setActionFailed(true); return; }
      await load();
    }
    if (n.target) {
      const url = new URL(n.target, window.location.origin);
      if (url.origin === window.location.origin && ["/my-requests", "/my-balances", "/approvals", "/request-management"].includes(url.pathname)) {
        window.location.assign(url.href);
        return;
      }
    }
    setActionFailed(true);
  }
  async function markAll() {
    const r = await apCall("POST", "notifications/read-all");
    setActionFailed(!r.ok);
    await load();
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => { setOpen((v) => !v); void load(); }}
        aria-label={unread > 0 ? `${t("notifications.open")}, ${t("notifications.unread", { n: unread })}` : t("notifications.open")}
        aria-expanded={open}
        data-testid="notif-bell"
        className="relative flex h-10 w-10 items-center justify-center rounded-lg text-foreground-muted hover:bg-surface-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-brand-strong"
      >
        <Bell className="h-5 w-5" aria-hidden="true" />
        {unread > 0 ? (
          <span className="absolute end-1 top-1 min-w-4 rounded-full bg-red-600 px-1 text-center text-[10px] font-bold leading-4 text-white" data-testid="notif-count">
            {unread > 9 ? "9+" : unread}
          </span>
        ) : null}
      </button>
      {open ? (
        <div className="absolute end-0 top-11 z-50 w-80 max-w-[90vw] rounded-xl border border-border bg-surface p-3 shadow-lg" role="dialog" aria-label={t("notifications.title")} data-testid="notif-panel">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-foreground">{t("notifications.title")}</p>
            {unread > 0 ? (
              <button type="button" onClick={markAll} className="text-xs font-semibold text-brand-accent underline" data-testid="notif-read-all">
                {t("notifications.markAll")}
              </button>
            ) : null}
          </div>
          {actionFailed ? <p className="text-xs text-red-700" role="alert" data-testid="notif-action-failed">{t("notifications.actionFailed")}</p> : null}
          {failed ? <p className="text-xs text-foreground-muted">{t("notifications.failed")}</p> : null}
          {rows && rows.length === 0 ? <p className="text-xs text-foreground-muted">{t("notifications.empty")}</p> : null}
          <ul className="grid max-h-80 gap-1 overflow-auto">
            {(rows ?? []).map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  onClick={() => void follow(n)}
                  className={`w-full rounded-lg border border-border px-2 py-1.5 text-start text-xs ${n.is_read ? "text-foreground-muted" : "bg-surface-muted font-semibold text-foreground"}`}
                  data-testid={`notif-${n.id}`}
                >
                  <span className="block">{["balance_updated", "request_submitted", "approval_required", "approval_reminder", "step_approved", "request_rejected", "request_cancelled", "request_reassigned", "resolution_required", "executive_leave_recorded"].includes(n.type) ? t(`notifications.events.${n.type}`) : n.title}</span>
                  {n.data?.request_id ? <span className="block font-normal">{t("notifications.requestNumber", { n: n.data.request_id })}</span> : n.type === "balance_updated" ? null : n.message ? <span className="block font-normal text-foreground-muted">{n.message}</span> : null}
                  {n.created_at ? <time dateTime={n.created_at} className="block font-normal text-foreground-muted">{new Date(n.created_at).toLocaleString(locale === "ar" ? "ar-EG" : "en-GB")}</time> : null}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
