"use client";
/**
 * Phase 4.1 remediation: the leave type catalogue.
 *
 * Authorized administrators add and activate the leave types employees can request. Names and flags only:
 * entitlement and accrual rules belong to Phase 4.2 and are not set here.
 */
import { useState } from "react";
import { useI18n } from "@/lib/i18n/client";
import { Button } from "@/components/ui/button";
import { CheckboxField, SelectField, TextField } from "@/components/ui/form-controls";
import { apCall, apErrorKey } from "@/lib/approvals/client";
import type { LeaveTypeRow, Page } from "@/lib/approvals/types";
import { Card, ErrBox, OkBox, useLoad } from "@/components/approvals/shared";

export function LeaveTypes() {
  const { t } = useI18n();
  const [tick, setTick] = useState(0);
  const { data, failed } = useLoad<Page<LeaveTypeRow>>("leave-types?all=1", tick);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [paid, setPaid] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [fieldErr, setFieldErr] = useState<{ name?: string; code?: string }>({});

  async function create() {
    if (busy) return;
    setErr(null);
    setOk(null);
    setFieldErr({});
    if (name.trim() === "" || code.trim() === "") {
      setErr("leaveTypes.required");
      return;
    }
    setBusy(true);
    const r = await apCall("POST", "leave-types", { name: name.trim(), code: code.trim().toUpperCase(), is_paid: paid, is_active: true });
    setBusy(false);
    if (r.ok) {
      setName("");
      setCode("");
      setOk("leaveTypes.created");
      setTick((n) => n + 1);
    } else {
      /* Say which field the server rejected, so the administrator can fix it without guessing. */
      const next: { name?: string; code?: string } = {};
      if (r.errors?.name?.length) next.name = "leaveTypes.nameInvalid";
      if (r.errors?.code?.length) next.code = "leaveTypes.codeInvalid";
      setFieldErr(next);
      if (!next.name && !next.code) setErr(apErrorKey(r));
    }
  }

  async function toggle(row: LeaveTypeRow) {
    setErr(null);
    setOk(null);
    const r = await apCall("PUT", `leave-types/${row.id}`, { is_active: row.is_active === false });
    if (r.ok) {
      setOk("leaveTypes.updated");
      setTick((n) => n + 1);
    } else setErr(apErrorKey(r));
  }

  async function classify(row: LeaveTypeRow, category: string) {
    if (busy) return;
    setBusy(true); setErr(null); setOk(null);
    const r = await apCall("PUT", `leave-types/${row.id}`, { accounting_category: category || null });
    setBusy(false);
    if (r.ok) { setOk("leaveTypes.updated"); setTick((n) => n + 1); }
    else setErr(apErrorKey(r));
  }

  if (failed) return <ErrBox k={failed} />;
  const rows = data?.data ?? [];

  return (
    <div className="grid gap-4" data-testid="leave-types">
      <ErrBox k={err} />
      <OkBox k={ok} testid="lt-ok" />
      <Card title={t("leaveTypes.add")}>
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField id="lt-name" label={t("leaveTypes.name")} value={name} onChange={setName} maxLength={100} required error={fieldErr.name ? t(fieldErr.name) : null} />
          <TextField id="lt-code" label={t("leaveTypes.code")} value={code} onChange={setCode} maxLength={50} required error={fieldErr.code ? t(fieldErr.code) : null} />
        </div>
        <p className="mt-1 text-xs text-foreground-muted">{t("leaveTypes.codeHint")}</p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <CheckboxField id="lt-paid" label={t("leaveTypes.paid")} checked={paid} onChange={setPaid} />
          <Button type="button" onClick={create} loading={busy} data-testid="lt-create">
            {t("leaveTypes.create")}
          </Button>
        </div>
      </Card>
      <Card title={t("leaveTypes.title")}>
        {data && rows.length === 0 ? <p className="text-sm text-foreground-muted">{t("leaveTypes.empty")}</p> : null}
        <ul className="grid gap-2">
          {rows.map((row) => (
            <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2" data-testid={`lt-row-${row.id}`}>
              <span className="text-sm text-foreground">
                <span className="font-semibold">{row.name}</span> <span className="text-xs text-foreground-muted">{row.code}</span>
                <span className="ms-2 text-xs text-foreground-muted">{row.is_active === false ? t("leaveTypes.inactive") : t("leaveTypes.active")}</span>
              </span>
              <SelectField id={`lt-category-${row.id}`} label={t("leaveTypes.accountingCategory")} value={row.accounting_category ?? ""} onChange={(value) => void classify(row, value)}
                options={[{ value: "", label: t("leaveTypes.categoryFromCode") }, ...["ANNUAL", "CASUAL", "SICK", "OTHER"].map((value) => ({ value, label: t(`leaveTypes.categories.${value}`) }))]} />
              <Button type="button" variant="ghost" className="h-8 px-3" onClick={() => toggle(row)} data-testid={`lt-toggle-${row.id}`}>
                {row.is_active === false ? t("leaveTypes.activate") : t("leaveTypes.deactivate")}
              </Button>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
