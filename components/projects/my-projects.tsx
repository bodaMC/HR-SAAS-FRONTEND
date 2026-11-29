"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/ui/form-controls";
import { Modal } from "@/components/ui/modal";
import { useI18n } from "@/lib/i18n/client";
import { formatDate } from "@/lib/i18n/format";
import { pCall, localName, type Abilities, type TeamRow } from "@/lib/projects/client";
import { AssignDialog } from "@/components/projects/assign-dialog";
import { EndDialog } from "@/components/projects/project-detail";

export interface MineRow {
  id: number; project_id: number; code: string; name: string; name_ar: string | null; project_status: string | null; role_name: string; role_name_ar: string | null; role_class: string; scope_type: string;
  starts_on: string; ends_on: string | null; status: string; is_current: boolean; state?: string; end_cause?: string | null;
  scope?: { type: string; name: string | null; name_ar?: string | null; parent_name?: string | null; parent_name_ar?: string | null };
}
const ORDER = ["current", "scheduled", "ended", "cancelled", "corrected"] as const;

/** Read-only for self-service. With `manage` (authorized staffing users only) the profile can add and end participation; Laravel still decides every action. */
export function MyProjects({ rows, manage }: { rows: MineRow[]; manage?: { employeeId: number; employeeName: string } }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [dlg, setDlg] = useState<null | { k: "pick" } | { k: "assign"; pid: number; ab: Abilities } | { k: "end"; row: MineRow }>(null);
  const state = (r: MineRow) => r.state ?? (r.is_current ? "current" : "ended");
  const done = () => { setDlg(null); router.refresh(); };
  const groups = ORDER.map((k) => [k, rows.filter((r) => state(r) === k)] as const).filter(([, g]) => g.length > 0);
  return (
    <div className="grid gap-5" data-testid="my-projects">
      {manage && <div><Button data-testid="profile-assign" onClick={() => setDlg({ k: "pick" })}>{t("projects.profile.assign")}</Button></div>}
      {rows.length === 0 && <p data-testid="mine-empty" className="rounded-xl border border-border bg-surface p-6 text-sm text-foreground-muted">{t("projects.mine.empty")}</p>}
      {groups.map(([k, g]) => (
        <section key={k} data-testid={`mine-${k}`}><h2 className="mb-2 text-sm font-semibold">{t(`projects.state.${k}`)}</h2>
          <ul className="grid gap-2">{g.map((r) => {
            const sc = r.scope?.name ? `${localName(locale, r.scope.name, r.scope.name_ar ?? null)}${r.scope.parent_name ? ` (${localName(locale, r.scope.parent_name, r.scope.parent_name_ar ?? null)})` : ""}` : null;
            return (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface p-3 text-sm" data-testid="mine-row">
                <div className="min-w-0"><Link href={`/projects/${r.project_id}`} className="font-medium hover:underline">{localName(locale, r.name, r.name_ar)}</Link> <span dir="ltr" className="text-xs text-foreground-muted">{r.code}</span>
                  <p className="text-xs text-foreground-muted">{localName(locale, r.role_name, r.role_name_ar)} · {t(`projects.scope.${r.scope_type}`)}{sc ? `: ${sc}` : ""} · {formatDate(locale, r.starts_on)}{r.ends_on ? ` → ${formatDate(locale, r.ends_on)}` : ""}</p></div>
                {manage && (k === "current" || k === "scheduled") && <Button variant="ghost" className="h-9 px-3" data-testid="profile-end" onClick={() => setDlg({ k: "end", row: r })}>{t("projects.team.end")}</Button>}
              </li>
            );
          })}</ul></section>
      ))}
      {dlg?.k === "pick" && manage && <PickProject onClose={() => setDlg(null)} onPick={(pid, ab) => setDlg({ k: "assign", pid, ab })} />}
      {dlg?.k === "assign" && manage && <AssignDialog id={dlg.pid} manager={false} ab={dlg.ab} fixed={{ id: manage.employeeId, name: manage.employeeName }} onClose={() => setDlg(null)} onDone={done} />}
      {dlg?.k === "end" && manage && <EndDialog id={dlg.row.project_id} row={{ id: dlg.row.id, employee: { id: manage.employeeId, name: manage.employeeName, department: null, job_title: null } } as unknown as TeamRow} onClose={() => setDlg(null)} onDone={done} />}
    </div>
  );
}

function PickProject({ onClose, onPick }: { onClose: () => void; onPick: (id: number, ab: Abilities) => void }) {
  const { t, locale } = useI18n();
  const [list, setList] = useState<{ id: number; code: string; name: string; name_ar: string | null; status: string | null }[]>([]);
  const [pid, setPid] = useState("");
  useEffect(() => { pCall("GET", "?per_page=100").then((r) => { if (r.ok) setList(((r.data as { data: typeof list }).data ?? []).filter((p) => p.status === "active" || p.status === "draft" || p.status === "on_hold")); }); }, []);
  const go = async () => { const r = await pCall("GET", `/${pid}`); if (r.ok) onPick(Number(pid), (r.data as { data: { abilities: Abilities } }).data.abilities); };
  return (
    <Modal open title={t("projects.profile.assign")} onClose={onClose}
      footer={<><Button variant="ghost" data-modal-cancel onClick={onClose}>{t("projects.cancelBtn")}</Button><Button disabled={!pid} onClick={go} data-testid="profile-pick-continue">{t("projects.profile.continue")}</Button></>}>
      <SelectField id="pp-project" label={t("projects.profile.project")} value={pid} onChange={setPid} options={[{ value: "", label: "-" }, ...list.map((p) => ({ value: String(p.id), label: `${p.code} · ${localName(locale, p.name, p.name_ar)}` }))]} />
    </Modal>
  );
}
