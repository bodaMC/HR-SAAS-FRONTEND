"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { Modal } from "@/components/ui/modal";
import { SelectField, TextField } from "@/components/ui/form-controls";
import { useI18n } from "@/lib/i18n/client";
import { orgCall } from "@/lib/org/client";
import { localName } from "@/lib/projects/client";

interface Role { id: number; code: string; name: string; name_ar: string | null; functional_class: string; is_active: boolean }
interface Item { code: string; name: string; name_ar: string | null }
interface Tpl { id: number; code: string; name: string; name_ar: string | null; is_active: boolean; items?: Item[] }
const CLASSES = ["main_manager", "additional_manager", "deputy_manager", "assistant_manager", "acting_manager", "discipline_lead", "coordinator", "member"];

export function ProjectConfig({ canRoles = true, canTemplates = false }: { canRoles?: boolean; canTemplates?: boolean }) {
  const { t, locale } = useI18n();
  const [roles, setRoles] = useState<Role[]>([]);
  const [tpls, setTpls] = useState<Tpl[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [rc, setRc] = useState(""); const [rn, setRn] = useState(""); const [rna, setRna] = useState(""); const [rk, setRk] = useState("member");
  const [tc, setTc] = useState(""); const [tn, setTn] = useState(""); const [tna, setTna] = useState("");
  const [edit, setEdit] = useState<null | { k: "role"; x: Role } | { k: "tpl"; x: Tpl }>(null);
  const load = useCallback(async () => {
    const [a, b] = await Promise.all([orgCall("GET", "/api/project-config/roles"), orgCall("GET", "/api/project-config/templates")]);
    if (a.ok) setRoles((a.data as { data: Role[] }).data ?? []);
    if (b.ok) setTpls((b.data as { data: Tpl[] }).data ?? []);
  }, []);
  useEffect(() => { let live = true; Promise.all([orgCall("GET", "/api/project-config/roles"), orgCall("GET", "/api/project-config/templates")]).then(([a, b]) => { if (!live) return; if (a.ok) setRoles((a.data as { data: Role[] }).data ?? []); if (b.ok) setTpls((b.data as { data: Tpl[] }).data ?? []); }); return () => { live = false; }; }, []);
  const send = async (method: "POST" | "PUT", path: string, body: unknown): Promise<boolean> => {
    const r = await orgCall(method, path, body);
    if (!r.ok) { setErr("projects.errors.validation"); return false; }
    setErr(null); await load(); return true;
  };
  return (
    <div className="grid gap-6" data-testid="project-config">
      {err && <Alert message={t(err)} />}
      {canRoles && <section className="grid gap-3"><h2 className="text-sm font-semibold">{t("projects.config.roles")}</h2>
        <ul className="grid gap-2">{roles.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm" data-testid="role-row">
            <span>{localName(locale, r.name, r.name_ar)} <span dir="ltr" className="text-xs text-foreground-muted">{r.code}</span> · {t(`projects.role.${r.functional_class}`)}{r.is_active ? "" : ` · ${t("projects.config.inactive")}`}</span>
            <span className="flex gap-1">
              <Button variant="ghost" className="h-9 px-3" data-testid={`role-edit-${r.id}`} onClick={() => setEdit({ k: "role", x: r })}>{t("projects.structure.edit")}</Button>
              <Button variant="ghost" className="h-9 px-3" onClick={() => send("PUT", `/api/project-config/roles/${r.id}`, { is_active: !r.is_active })}>{r.is_active ? t("projects.config.deactivate") : t("projects.config.activate")}</Button>
            </span>
          </li>))}</ul>
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-32"><TextField id="rc" label={t("projects.structure.code")} value={rc} onChange={setRc} maxLength={50} /></div>
          <div className="min-w-0 flex-1"><TextField id="rn" label={t("projects.structure.name")} value={rn} onChange={setRn} maxLength={255} /></div>
          <div className="min-w-0 flex-1"><TextField id="rna" label={t("projects.structure.nameAr")} value={rna} onChange={setRna} maxLength={255} dir="rtl" /></div>
          <div className="w-48"><SelectField id="rk" label={t("projects.config.roleClass")} value={rk} onChange={setRk} options={CLASSES.map((c) => ({ value: c, label: t(`projects.role.${c}`) }))} /></div>
          <Button data-testid="role-create" disabled={!rc.trim() || !rn.trim()} onClick={() => send("POST", "/api/project-config/roles", { code: rc, name: rn, ...(rna.trim() ? { name_ar: rna } : {}), functional_class: rk }).then((ok) => { if (ok) { setRc(""); setRn(""); setRna(""); } })}>{t("projects.save")}</Button>
        </div>
      </section>}
      {canTemplates && <section className="grid gap-3"><h2 className="text-sm font-semibold">{t("projects.config.templates")}</h2>
        {tpls.length === 0 ? <p className="text-sm text-foreground-muted">{t("projects.config.none")}</p> : <ul className="grid gap-2">{tpls.map((x) => (
          <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm" data-testid="template-row"><span>{localName(locale, x.name, x.name_ar)} <span dir="ltr" className="text-xs text-foreground-muted">{x.code}</span> · {t("projects.config.itemCount", { n: x.items?.length ?? 0 })}{x.is_active ? "" : ` · ${t("projects.config.inactive")}`}</span>
            <span className="flex gap-1"><Button variant="ghost" className="h-9 px-3" data-testid={`template-edit-${x.id}`} onClick={() => setEdit({ k: "tpl", x })}>{t("projects.structure.edit")}</Button>
              <Button variant="ghost" className="h-9 px-3" onClick={() => send("PUT", `/api/project-config/templates/${x.id}`, { is_active: !x.is_active })}>{x.is_active ? t("projects.config.deactivate") : t("projects.config.activate")}</Button></span></li>))}</ul>}
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-32"><TextField id="tc" label={t("projects.structure.code")} value={tc} onChange={setTc} maxLength={50} /></div>
          <div className="min-w-0 flex-1"><TextField id="tn" label={t("projects.structure.name")} value={tn} onChange={setTn} maxLength={255} /></div>
          <div className="min-w-0 flex-1"><TextField id="tna" label={t("projects.structure.nameAr")} value={tna} onChange={setTna} maxLength={255} dir="rtl" /></div>
          <Button data-testid="template-create" disabled={!tc.trim() || !tn.trim()} onClick={() => send("POST", "/api/project-config/templates", { code: tc, name: tn, ...(tna.trim() ? { name_ar: tna } : {}), items: [] }).then((ok) => { if (ok) { setTc(""); setTn(""); setTna(""); } })}>{t("projects.save")}</Button>
        </div>
      </section>}
      {edit?.k === "role" && <RoleEdit x={edit.x} onClose={() => setEdit(null)} onSave={async (b) => { if (await send("PUT", `/api/project-config/roles/${edit.x.id}`, b)) setEdit(null); }} />}
      {edit?.k === "tpl" && <TemplateEdit x={edit.x} onClose={() => setEdit(null)} onSave={async (b) => { if (await send("PUT", `/api/project-config/templates/${edit.x.id}`, b)) setEdit(null); }} />}
    </div>
  );
}

function RoleEdit({ x, onClose, onSave }: { x: Role; onClose: () => void; onSave: (b: unknown) => Promise<void> }) {
  const { t } = useI18n();
  const [name, setName] = useState(x.name); const [nameAr, setNameAr] = useState(x.name_ar ?? ""); const [busy, setBusy] = useState(false);
  return (
    <Modal open title={t("projects.config.editRole")} onClose={onClose} pending={busy} dirty
      footer={<><Button variant="ghost" data-modal-cancel onClick={onClose}>{t("projects.cancelBtn")}</Button><Button loading={busy} disabled={!name.trim()} data-testid="role-edit-save" onClick={async () => { setBusy(true); await onSave({ name, name_ar: nameAr.trim() || null }); setBusy(false); }}>{t("projects.save")}</Button></>}>
      <div className="grid gap-3"><p className="text-xs text-foreground-muted" dir="ltr">{x.code} · {t(`projects.role.${x.functional_class}`)}</p>
        <TextField id="re-name" label={t("projects.structure.name")} value={name} onChange={setName} maxLength={255} />
        <TextField id="re-name-ar" label={t("projects.structure.nameAr")} value={nameAr} onChange={setNameAr} maxLength={255} dir="rtl" /></div>
    </Modal>
  );
}

function TemplateEdit({ x, onClose, onSave }: { x: Tpl; onClose: () => void; onSave: (b: unknown) => Promise<void> }) {
  const { t } = useI18n();
  const [name, setName] = useState(x.name); const [nameAr, setNameAr] = useState(x.name_ar ?? "");
  const [items, setItems] = useState<Item[]>((x.items ?? []).map((i) => ({ code: i.code, name: i.name, name_ar: i.name_ar ?? "" })));
  const [busy, setBusy] = useState(false);
  const upd = (k: number, f: Partial<Item>) => setItems((s) => s.map((i, n) => (n === k ? { ...i, ...f } : i)));
  const move = (k: number, d: number) => setItems((s) => { const n = [...s]; const j = k + d; if (j < 0 || j >= n.length) return s; [n[k], n[j]] = [n[j], n[k]]; return n; });
  const valid = name.trim() && items.every((i) => i.code.trim() && i.name.trim());
  return (
    <Modal open title={t("projects.config.editTemplate")} onClose={onClose} pending={busy} dirty
      footer={<><Button variant="ghost" data-modal-cancel onClick={onClose}>{t("projects.cancelBtn")}</Button><Button loading={busy} disabled={!valid} data-testid="template-edit-save" onClick={async () => { setBusy(true); await onSave({ name, name_ar: nameAr.trim() || null, items: items.map((i) => ({ code: i.code, name: i.name, name_ar: (i.name_ar ?? "").trim() || null })) }); setBusy(false); }}>{t("projects.save")}</Button></>}>
      <div className="grid gap-3" data-testid="template-editor"><p className="text-xs text-foreground-muted" dir="ltr">{x.code}</p>
        <TextField id="te-name" label={t("projects.structure.name")} value={name} onChange={setName} maxLength={255} />
        <TextField id="te-name-ar" label={t("projects.structure.nameAr")} value={nameAr} onChange={setNameAr} maxLength={255} dir="rtl" />
        <p className="text-xs text-foreground-muted">{t("projects.config.itemsHint")}</p>
        <ol className="grid gap-2">{items.map((i, k) => (
          <li key={k} className="grid gap-2 rounded-lg border border-border p-2 sm:grid-cols-[6rem_1fr_1fr_auto]" data-testid="template-item">
            <TextField id={`ti-c-${k}`} label={t("projects.structure.code")} value={i.code} onChange={(v) => upd(k, { code: v })} maxLength={50} />
            <TextField id={`ti-n-${k}`} label={t("projects.structure.name")} value={i.name} onChange={(v) => upd(k, { name: v })} maxLength={255} />
            <TextField id={`ti-a-${k}`} label={t("projects.structure.nameAr")} value={i.name_ar ?? ""} onChange={(v) => upd(k, { name_ar: v })} maxLength={255} dir="rtl" />
            <div className="flex items-end gap-1"><Button variant="ghost" className="h-9 px-2" aria-label={t("projects.config.up")} onClick={() => move(k, -1)}>↑</Button><Button variant="ghost" className="h-9 px-2" aria-label={t("projects.config.down")} onClick={() => move(k, 1)}>↓</Button><Button variant="ghost" className="h-9 px-2" data-testid={`ti-del-${k}`} onClick={() => setItems((s) => s.filter((_, n) => n !== k))}>{t("projects.config.removeItem")}</Button></div>
          </li>))}</ol>
        <Button variant="ghost" data-testid="template-add-item" onClick={() => setItems((s) => [...s, { code: "", name: "", name_ar: "" }])}>{t("projects.config.addItem")}</Button>
      </div>
    </Modal>
  );
}
