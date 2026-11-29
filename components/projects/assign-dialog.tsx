"use client";

import { useEffect, useMemo, useState } from "react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { SelectField, TextField } from "@/components/ui/form-controls";
import { useI18n } from "@/lib/i18n/client";
import { formatDate } from "@/lib/i18n/format";
import { pCall, pErrorKey, fieldErrKey, localName, type Abilities, type ScopeAbility } from "@/lib/projects/client";

interface Role { id: number; name: string; name_ar: string | null; functional_class: string; is_active: boolean }
interface Person { id: number; name: string; department: string | null; job_title: string | null }
interface Lookup { id: number; name: string }
interface Sub { id: number; code: string; name: string; name_ar: string | null; status: string }
interface Struct { subprojects: Sub[]; staffable: ScopeAbility }
const MGMT = ["main_manager", "additional_manager", "deputy_manager", "assistant_manager", "acting_manager"];
const OPEN = ["planned", "active", "on_hold"];

/** Individual and bulk assignment to the whole project or to subprojects (phases are discontinued). Scope choices follow the caller's abilities, never a fixed scope. */
export function AssignDialog({ id, manager, ab, fixed, projectStart, onClose, onDone }: { id: number; manager: boolean; ab: Abilities; projectStart?: string | null; fixed?: { id: number; name: string }; onClose: () => void; onDone: () => void }) {
  const { t, locale } = useI18n();
  const [roles, setRoles] = useState<Role[]>([]);
  const [st, setSt] = useState<Struct | null>(null);
  const [q, setQ] = useState(""); const [dep, setDep] = useState(""); const [jt, setJt] = useState("");
  const [found, setFound] = useState<Person[]>([]); const [more, setMore] = useState(false);
  const [deps, setDeps] = useState<Lookup[]>([]); const [jts, setJts] = useState<Lookup[]>([]);
  const [picked, setPicked] = useState<Record<number, Person>>(fixed ? { [fixed.id]: { id: fixed.id, name: fixed.name, department: null, job_title: null } } : {});
  const [scopes, setScopes] = useState<string[]>([]); const [touched, setTouched] = useState(false);
  const [role, setRole] = useState(""); const [start, setStart] = useState(""); const [end, setEnd] = useState("");
  const [err, setErr] = useState<string | null>(null); const [fe, setFe] = useState<Record<string, string[]>>({}); const [busy, setBusy] = useState(false);
  useEffect(() => { pCall("GET", `/${id}/structure`).then((r) => { if (r.ok) setSt((r.data as { data: Struct }).data); }); }, [id]);
  useEffect(() => {
    const h = setTimeout(() => {
      const p = new URLSearchParams();
      if (q.trim().length >= 2) p.set("q", q.trim());
      if (dep) p.set("department_id", dep);
      if (jt) p.set("job_title_id", jt);
      pCall("GET", `/${id}/eligible-employees${p.toString() ? `?${p}` : ""}`).then((r) => {
        if (!r.ok) return;
        const body = r.data as { data: Person[]; meta?: { more?: boolean; filters?: { departments: Lookup[]; job_titles: Lookup[]; roles: Role[] } } };
        setFound(body.data ?? []); setMore(!!body.meta?.more);
        if (body.meta?.filters) { setDeps(body.meta.filters.departments); setJts(body.meta.filters.job_titles); setRoles(body.meta.filters.roles); }
      });
    }, 250);
    return () => clearTimeout(h);
  }, [q, dep, jt, id]);
  const mgmtOnly = manager;
  const opts = roles.filter((r) => MGMT.includes(r.functional_class) === manager);
  const can = ab.scopes?.[manager ? "managers" : "members"];
  const subs = (st?.subprojects ?? []).filter((s) => OPEN.includes(s.status) && (can ? can.project || can.subproject_ids.includes(s.id) : true));
  const wholeProject = can ? can.project : true;
  const nm = (x: { name: string; name_ar: string | null }) => localName(locale, x.name, x.name_ar);
  /* When the caller may assign to the whole project, that is the default choice (they can still pick subprojects instead). */
  const chosen = useMemo(() => (touched ? scopes : st && wholeProject ? ["project:0"] : []), [touched, scopes, st, wholeProject]);
  const toggleScope = (k: string) => { setTouched(true); setScopes(((s) => (mgmtOnly ? (s.includes(k) ? [] : [k]) : s.includes(k) ? s.filter((x) => x !== k) : [...s, k]))(chosen)); };
  const people = Object.values(picked);
  const items = useMemo(() => people.flatMap((p) => chosen.map((k) => {
    const [kind, sid] = k.split(":");
    return { employee_id: p.id, project_role_id: Number(role), scope_type: kind, ...(kind === "subproject" ? { subproject_id: Number(sid) } : {}), ...(start ? { starts_on: start } : {}), ...(end ? { ends_on: end } : {}) };
  })), [people, chosen, role, start, end]);
  const submit = async () => {
    setBusy(true); setErr(null); setFe({});
    const r = await pCall("POST", `/${id}/assignments`, { assignments: items });
    setBusy(false);
    if (r.ok) { onDone(); return; }
    setErr(pErrorKey(r)); setFe(r.errors);
  };
  const first = (k: string) => { const c = Object.entries(fe).find(([key]) => key.endsWith(k))?.[1]?.[0]; if (!c) return null; const key = fieldErrKey(c); return t(key ?? "projects.errors.validation"); };
  const togglePerson = (p: Person) => setPicked((s) => { const n = { ...s }; if (n[p.id]) delete n[p.id]; else if (mgmtOnly) return { [p.id]: p }; else n[p.id] = p; return n; });
  return (
    <Modal open title={manager ? t("projects.assign.titleManager") : t("projects.assign.title")} onClose={onClose} pending={busy} dirty
      footer={<><Button variant="ghost" data-modal-cancel onClick={onClose}>{t("projects.cancelBtn")}</Button><Button loading={busy} disabled={people.length === 0 || chosen.length === 0 || !role} onClick={submit} data-testid="assign-submit">{t("projects.assign.submit", { n: items.length })}</Button></>}>
      <div className="grid gap-3" data-testid="assign-dialog">
        {err && <Alert message={t(err)} />}
        <p className="text-xs text-foreground-muted">{t("projects.assign.noPercent")}</p>
        <fieldset className="grid gap-1 rounded-lg border border-border p-3">
          <legend className="px-1 text-xs text-foreground-muted">{t("projects.assign.scope")}</legend>
          {wholeProject && <label className="flex items-center gap-2 text-sm"><input type="checkbox" data-testid="scope-project" checked={chosen.includes("project:0")} onChange={() => toggleScope("project:0")} />{t("projects.assign.wholeProject")}</label>}
          {subs.map((s) => <label key={s.id} className="flex items-center gap-2 text-sm"><input type="checkbox" data-testid={`scope-subproject-${s.id}`} checked={chosen.includes(`subproject:${s.id}`)} onChange={() => toggleScope(`subproject:${s.id}`)} />{t("projects.assign.subproject")}: {nm(s)}</label>)}
          {!wholeProject && subs.length === 0 && <p className="text-xs text-foreground-muted">{t("projects.assign.noScopes")}</p>}
          {mgmtOnly && <p className="text-xs text-foreground-muted">{t("projects.assign.managerOneScope")}</p>}
        </fieldset>
        {!fixed && <div className="grid gap-2 sm:grid-cols-3">
          <TextField id="as-q" label={t("projects.assign.employeeSearch")} value={q} onChange={setQ} maxLength={100} error={first("employee_id")} />
          <SelectField id="as-dep" label={t("projects.assign.department")} value={dep} onChange={setDep} options={[{ value: "", label: t("projects.assign.any") }, ...deps.map((d) => ({ value: String(d.id), label: d.name }))]} />
          <SelectField id="as-jt" label={t("projects.assign.jobTitle")} value={jt} onChange={setJt} options={[{ value: "", label: t("projects.assign.any") }, ...jts.map((d) => ({ value: String(d.id), label: d.name }))]} />
        </div>}
        {!fixed && <ul className="grid max-h-48 gap-1 overflow-auto rounded-lg border border-border p-2" data-testid="assign-people">
          {found.length === 0 && <li className="text-xs text-foreground-muted">{t("projects.assign.searchHint")}</li>}
          {found.map((p) => <li key={p.id}><label className="flex items-center gap-2 text-sm"><input type={mgmtOnly ? "radio" : "checkbox"} data-testid={`assign-person-${p.id}`} checked={!!picked[p.id]} onChange={() => togglePerson(p)} />{p.name}<span className="text-xs text-foreground-muted">{[p.job_title, p.department].filter(Boolean).join(" · ")}</span></label></li>)}
          {more && <li className="text-xs text-foreground-muted">{t("projects.assign.more")}</li>}
        </ul>}
        {people.length > 0 && <p className="text-xs" data-testid="assign-picked">{t("projects.assign.picked", { n: people.length })}: {people.map((p) => p.name).join(", ")}</p>}
        <SelectField id="as-role" label={t("projects.assign.role")} value={role} onChange={setRole} error={first("project_role_id")} options={[{ value: "", label: "-" }, ...opts.map((r) => ({ value: String(r.id), label: nm(r) }))]} />
        <div className="grid gap-2 sm:grid-cols-2">
          <TextField id="as-start" type="date" label={t("projects.assign.start")} value={start} onChange={setStart} error={first("starts_on")} />
          <TextField id="as-end" type="date" label={t("projects.assign.end")} value={end} onChange={setEnd} error={first("ends_on")} />
        </div>
        <p className="text-xs text-foreground-muted" data-testid="assign-date-hint">{projectStart ? t("projects.dateHint.start", { date: ` (${formatDate(locale, projectStart)})` }) : t("projects.dateHint.startNoDate")} {t("projects.dateHint.end")}</p>
      </div>
    </Modal>
  );
}
