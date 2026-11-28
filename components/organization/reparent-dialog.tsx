"use client";

/**
 * Reporting-line change confirmation (shared by chart drag-and-drop, the chart keyboard alternative and the structured editor).
 * Nothing is sent before the user confirms. Shows previous parent, proposed parent, affected branch and a required reason.
 * On any failure the dialog keeps the last confirmed state (no optimistic change exists) and explains the refusal.
 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { TextAreaField } from "@/components/ui/form-controls";
import { Alert } from "@/components/ui/alert";
import { useI18n } from "@/lib/i18n/client";
import { orgCall, orgErrorKey, ORG_ERROR_CODES, reasonValid, REASON_MAX } from "@/lib/org/client";

export interface ReparentRequest {
  positionId: number;
  positionTitle: string;
  fromId: number | null;
  fromTitle: string | null;
  toId: number | null;
  toTitle: string | null;
  branchCount: number;
  branchTitles: string[];
}

export function ReparentDialog({ req, onClose, onDone }: { req: ReparentRequest | null; onClose: () => void; onDone?: () => void }) {
  const { t } = useI18n();
  const router = useRouter();
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const close = () => { setReason(""); setErr(null); setPending(false); onClose(); };
  const submit = async () => {
    if (!req || pending) return;
    if (!reasonValid(reason)) { setErr(t("org.errors.reason")); return; }
    setPending(true); setErr(null);
    const r = await orgCall("POST", `/api/organization/positions/${req.positionId}/reparent`, { parent_id: req.toId, expected_parent_id: req.fromId, reason: reason.trim() });
    if (r.ok) { setReason(""); setPending(false); onDone?.(); onClose(); router.refresh(); return; }
    setPending(false);
    setErr(t(orgErrorKey(r, ORG_ERROR_CODES)));
    if (r.code === "stale_parent") router.refresh();
  };

  return (
    <Modal
      open={req !== null}
      title={t("org.reparent.title")}
      onClose={close}
      footer={
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" data-modal-cancel onClick={close} data-testid="reparent-cancel">{t("forms.cancel")}</Button>
          <Button type="button" onClick={submit} loading={pending} data-testid="reparent-confirm">{t("org.reparent.confirm")}</Button>
        </div>
      }
    >
      {req ? (
        <div className="space-y-3 text-sm" data-testid="reparent-dialog">
          <p className="text-foreground-muted">{t("org.reparent.intro")}</p>
          <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1">
            <dt className="text-foreground-muted">{t("org.reparent.position")}</dt>
            <dd className="font-semibold text-foreground" data-testid="reparent-position">{req.positionTitle}</dd>
            <dt className="text-foreground-muted">{t("org.reparent.previous")}</dt>
            <dd data-testid="reparent-from">{req.fromTitle ?? t("org.reparent.topLevel")}</dd>
            <dt className="text-foreground-muted">{t("org.reparent.proposed")}</dt>
            <dd className="font-semibold" data-testid="reparent-to">{req.toTitle ?? t("org.reparent.topLevel")}</dd>
            <dt className="text-foreground-muted">{t("org.reparent.branch")}</dt>
            <dd data-testid="reparent-branch">
              {t("org.reparent.branchCount", { count: req.branchCount })}
              {req.branchTitles.length > 0 ? <span className="block text-xs text-foreground-muted">{req.branchTitles.join(" · ")}{req.branchCount - 1 > req.branchTitles.length ? " …" : ""}</span> : null}
            </dd>
          </dl>
          <p className="text-xs text-foreground-muted">{t("org.reparent.noEffect")}</p>
          <TextAreaField id="reparent-reason" label={`${t("org.reason")} (${t("org.optional")})`} value={reason} onChange={setReason} maxLength={REASON_MAX} />
          {err ? <div data-testid="reparent-error"><Alert message={err} /></div> : null}
        </div>
      ) : null}
    </Modal>
  );
}
