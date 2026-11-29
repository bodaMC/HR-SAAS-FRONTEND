"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { TextField } from "@/components/ui/form-controls";
import { useI18n } from "@/lib/i18n/client";
import { formatDate } from "@/lib/i18n/format";
import { pCall, pErrorKey, STATUSES, localName, type ProjectBrief } from "@/lib/projects/client";

export interface ListMeta { page: number; per_page: number; total: number; counts: Record<string, number> }

export function ProjectsList({ rows, meta, canCreate, query }: { rows: ProjectBrief[]; meta: ListMeta; canCreate: boolean; query: { q: string; status: string } }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [q, setQ] = useState(query.q);
  const [creating, setCreating] = useState(false);
  const go = (p: Record<string, string>) => {
    const u = new URLSearchParams({ ...(query.q ? { q: query.q } : {}), ...(query.status ? { status: query.status } : {}), ...p });
    for (const [k, v] of [...u.entries()]) if (!v) u.delete(k);
    router.push(`/projects${u.toString() ? `?${u}` : ""}`);
  };
  const pages = Math.max(1, Math.ceil(meta.total / meta.per_page));
  return (
    <div data-testid="projects-page">
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <form className="flex min-w-0 flex-1 gap-2" onSubmit={(e) => { e.preventDefault(); go({ q, page: "" }); }}>
          <div className="min-w-0 flex-1"><TextField id="proj-search" label={t("projects.search")} value={q} onChange={setQ} maxLength={100} /></div>
          <Button type="submit" variant="ghost" className="self-end">{t("projects.open")}</Button>
        </form>
        {canCreate && <Button data-testid="project-create" onClick={() => setCreating(true)}>{t("projects.create")}</Button>}
      </div>
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label={t("projects.fields.status")}>
        <Chip active={!query.status} onClick={() => go({ status: "", page: "" })} label={`${t("projects.all")} (${meta.counts.total ?? 0})`} />
        {STATUSES.map((s) => <Chip key={s} active={query.status === s} onClick={() => go({ status: s, page: "" })} label={`${t(`projects.status.${s}`)} (${meta.counts[s] ?? 0})`} />)}
        {(meta.counts.legacy ?? 0) > 0 && <Chip active={query.status === "legacy"} onClick={() => go({ status: "legacy", page: "" })} label={`${t("projects.status.legacy")} (${meta.counts.legacy})`} />}
      </div>
      {rows.length === 0 ? <p className="rounded-xl border border-border bg-surface p-6 text-sm text-foreground-muted">{t("projects.empty")}</p> : (
        <ul className="grid gap-3" data-testid="projects-rows">
          {rows.map((p) => (
            <li key={p.id} className="rounded-xl border border-border bg-surface p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <Link href={`/projects/${p.id}`} className="font-semibold text-foreground hover:underline">{localName(locale, p.name, p.name_ar)}</Link>
                  <span className="ms-2 text-xs text-foreground-muted" dir="ltr">{p.code}</span>
                  {p.client && <p className="text-sm text-foreground-muted">{p.client}</p>}
                </div>
                <span className="rounded-full border border-border px-3 py-1 text-xs">{t(`projects.status.${p.status ?? "legacy"}`)}</span>
              </div>
              <p className="mt-2 text-sm text-foreground-muted" data-testid="project-row-meta">
                {p.main_manager ? p.main_manager.name : p.manager_vacant ? t("projects.vacant") : ""}
                {p.team_count !== undefined ? ` · ${t("projects.teamCount", { n: p.team_count })}` : ""}{p.start_date ? ` · ${formatDate(locale, p.start_date)}` : ""}{p.end_date ? ` → ${formatDate(locale, p.end_date)}` : ""}
              </p>
            </li>
          ))}
        </ul>
      )}
      {pages > 1 && (
        <div className="mt-4 flex items-center justify-between">
          <Button variant="ghost" disabled={meta.page <= 1} onClick={() => go({ page: String(meta.page - 1) })}>{t("projects.prev")}</Button>
          <span className="text-sm">{t("projects.page", { n: meta.page })} / {pages}</span>
          <Button variant="ghost" disabled={meta.page >= pages} onClick={() => go({ page: String(meta.page + 1) })}>{t("projects.next")}</Button>
        </div>
      )}
      {creating && <CreateProject onClose={() => setCreating(false)} />}
    </div>
  );
}

function Chip({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return <button type="button" aria-pressed={active} onClick={onClick} className={`rounded-full border px-3 py-1 text-xs ${active ? "border-brand-primary bg-brand-primary text-white" : "border-border bg-surface text-foreground"}`}>{label}</button>;
}

function CreateProject({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const router = useRouter();
  const [f, setF] = useState({ name: "", name_ar: "", code: "", client: "", project_type: "", location: "", description: "", start_date: "", end_date: "" });
  const [err, setErr] = useState<string | null>(null);
  const [fe, setFe] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF((s) => ({ ...s, [k]: v }));
  const submit = async () => {
    setBusy(true); setErr(null); setFe({});
    const body = Object.fromEntries(Object.entries(f).filter(([, v]) => v.trim() !== ""));
    const r = await pCall("POST", "", body);
    setBusy(false);
    if (!r.ok) { setErr(pErrorKey(r)); setFe(r.errors); return; }
    const id = (r.data as { data?: { id?: number } } | null)?.data?.id;
    onClose();
    router.push(id ? `/projects/${id}` : "/projects");
    router.refresh();
  };
  const field = (k: keyof typeof f, type = "text") => <TextField id={`np-${k}`} label={t(`projects.fields.${k}`)} value={f[k]} onChange={set(k)} type={type} error={fe[k]?.[0] ?? null} maxLength={k === "description" ? 1000 : 255} dir={k === "name_ar" ? "rtl" : undefined} />;
  return (
    <Modal open title={t("projects.createTitle")} onClose={onClose} pending={busy} dirty
      footer={<><Button variant="ghost" data-modal-cancel onClick={onClose}>{t("projects.cancelBtn")}</Button><Button loading={busy} disabled={!f.name.trim() || !f.code.trim()} onClick={submit} data-testid="project-create-submit">{t("projects.save")}</Button></>}>
      <div className="grid gap-3">
        {err && <Alert message={t(err)} />}
        {field("name")}{field("name_ar")}{field("code")}{field("client")}{field("project_type")}{field("location")}{field("description")}{field("start_date", "date")}{field("end_date", "date")}
      </div>
    </Modal>
  );
}
