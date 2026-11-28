"use client";

/**
 * Employee create/edit form (Phase 3). Only form-request-validated fields
 * are offered and sent (never team_leader_id, is_disabled, insurance_years,
 * is_* flags, or company_id). user_id has no selector because Phase 3
 * exposes no user-directory endpoint; the field stays unset (nullable in
 * the contract).
 * Manager options exclude the employee themself and their reporting chain
 * (client-side UX mirror of the backend's Rule::notIn cycle prevention;
 * the backend remains the authority). Field errors arrive as app-owned
 * codes and render through the dictionary; duplicate submits are blocked.
 */
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { failureKey, readFailureCode, type FailureCode } from "@/lib/api-errors";
import { nationalIdFormatOk, normalizeNationalId } from "@/lib/national-id";
import { useI18n } from "@/lib/i18n/client";
import { Button } from "@/components/ui/button";
import { TextField, SelectField, CheckboxField } from "@/components/ui/form-controls";
import { Alert } from "@/components/ui/alert";
import type { ApiDepartment, ApiEmployee } from "@/lib/types";

interface ManagerOption {
  id: number;
  label: string;
  manager_id: number | null;
}

interface Props {
  mode: "create" | "edit";
  employee?: ApiEmployee;
  departments: ApiDepartment[];
  jobTitles: ApiDepartment[];
  managers: ManagerOption[];
}

interface FormState {
  employee_number: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  date_of_birth: string;
  gender: string;
  national_id: string;
  hire_date: string;
  employment_status: string;
  employment_type: string;
  is_trainee: boolean;
  department_id: string;
  job_title_id: string;
  manager_id: string;
}

/* Phase 3.3: termination and reactivation are dedicated, audited lifecycle actions (they also move the login
 * account). The generic form can neither enter nor leave the terminated state. */
const STATUS_VALUES = ["active", "on_leave", "suspended"];
const EMPLOYMENT_TYPES = ["full_time", "part_time", "contract"];
const GENDER_VALUES = ["male", "female"];

function initialFrom(e: ApiEmployee | undefined): FormState {
  return {
    employee_number: e?.employee_number ?? "",
    first_name: e?.first_name ?? "",
    last_name: e?.last_name ?? "",
    email: e?.email ?? "",
    phone: e?.phone ?? "",
    date_of_birth: e?.date_of_birth ?? "",
    gender: GENDER_VALUES.includes(e?.gender ?? "") ? (e?.gender ?? "") : "",
    national_id: e?.national_id ?? "",
    hire_date: e?.hire_date ?? "",
    employment_status: e?.employment_status ?? "active",
    employment_type: e?.employment_type ?? "",
    is_trainee: e?.is_trainee ?? false,
    department_id: e?.department_id != null ? String(e.department_id) : "",
    job_title_id: e?.job_title_id != null ? String(e.job_title_id) : "",
    manager_id: e?.manager_id != null ? String(e.manager_id) : "",
  };
}

export function EmployeeForm({ mode, employee, departments, jobTitles, managers }: Props) {
  const { t } = useI18n();
  const router = useRouter();
  const [form, setForm] = useState<FormState>(() => initialFrom(employee));
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [fatal, setFatal] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const alertRef = useRef<HTMLDivElement>(null);
  /* The page-level alert sits above the form; after submitting from the
   * bottom the user would not see it, so bring it into view. */
  useEffect(() => {
    if (fatal) alertRef.current?.scrollIntoView({ block: "center" });
  }, [fatal]);

  /* Fatal state holds a dictionary KEY, not a translated string, so the
   * rendered message follows the active language without resubmitting. */
  const fatalKey = (status: number, code: FailureCode | null): string =>
    failureKey(status, code, "employeeForm.forbidden", "employeeForm.submitError");

  const set = <K extends keyof FormState>(key: K, value: string) =>
    setForm((f) => ({ ...f, [key]: value }));

  /* FINAL-V3: job titles and direct managers depend on the department. The lists come only from the server eligibility
   * endpoints (the server re-validates on save). Each list has its own request counter and AbortController, so a slow or
   * out-of-order response for an earlier department can never replace the latest one. While a lookup is loading or has
   * failed, the list is NOT replaced by an unrestricted one: the control is disabled, the current value is kept as the only
   * option, and a retry button is shown. */
  type TitleOpt = { id: number; name: string };
  type MgrOpt = { id: number; name: string; employee_number?: string | null };
  type LState = "loading" | "ok" | "failed";
  const [titleOpts, setTitleOpts] = useState<TitleOpt[] | null>(null);
  const [mgrOpts, setMgrOpts] = useState<MgrOpt[] | null>(null);
  const [titleState, setTitleState] = useState<LState>("loading");
  const [mgrState, setMgrState] = useState<LState>("loading");
  const [mgrMore, setMgrMore] = useState(false);
  const [mgrQuery, setMgrQuery] = useState("");
  const [cleared, setCleared] = useState<string[]>([]);
  const titleSeq = useRef(0);
  const mgrSeq = useRef(0);
  const titleAbort = useRef<AbortController | null>(null);
  const mgrAbort = useRef<AbortController | null>(null);
  const deptRef = useRef(form.department_id);
  const queryRef = useRef("");
  const formRef = useRef(form);
  useEffect(() => { formRef.current = form; });
  const initialDept = useRef(form.department_id);
  // Existing stored values are kept on open, on retry and on unrelated edits. The eligibility rules clear a stored value only
  // after the administrator has explicitly moved the employee to another department (the server stays authoritative on save).
  const shouldDrop = () => deptRef.current !== initialDept.current;
  const dropIfNotEligible = (titles: TitleOpt[] | null, mgrs: MgrOpt[] | null) => {
    // Decide from the latest form values synchronously (no side effects inside a state updater), then clear and tell the user.
    const f = formRef.current;
    const msgs: string[] = [];
    const clear: Partial<FormState> = {};
    if (titles && f.job_title_id !== "" && !titles.some((x) => String(x.id) === f.job_title_id)) { clear.job_title_id = ""; msgs.push("employeeForm.clearedJobTitle"); }
    if (mgrs && f.manager_id !== "" && !mgrs.some((x) => String(x.id) === f.manager_id)) { clear.manager_id = ""; msgs.push("employeeForm.clearedManager"); }
    if (msgs.length === 0) return;
    setForm((cur) => ({ ...cur, ...clear }));
    setCleared((c) => Array.from(new Set([...c, ...msgs])));
  };
  const loadTitles = async (dept: string) => {
    const my = ++titleSeq.current;
    titleAbort.current?.abort();
    const ac = new AbortController();
    titleAbort.current = ac;
    setTitleState("loading");
    let list: TitleOpt[] | null = null;
    try {
      const dq = dept === "" ? "" : `department_id=${encodeURIComponent(dept)}`;
      const res = await fetch(`/api/eligibility/job-titles?${dq}`, { signal: ac.signal });
      if (res.ok) list = ((await res.json()) as { data?: TitleOpt[] }).data ?? null;
    } catch { list = null; }
    if (my !== titleSeq.current) return; // a newer request owns the state
    setTitleOpts(list);
    setTitleState(list ? "ok" : "failed");
    if (list && shouldDrop()) dropIfNotEligible(list, null);
  };
  const loadMgrs = async (dept: string, q: string) => {
    const my = ++mgrSeq.current;
    mgrAbort.current?.abort();
    const ac = new AbortController();
    mgrAbort.current = ac;
    setMgrState("loading");
    let list: MgrOpt[] | null = null;
    let more = false;
    try {
      const p = new URLSearchParams();
      if (dept !== "") p.set("department_id", dept);
      if (employee?.id != null) p.set("employee_id", String(employee.id));
      if (q.trim() !== "") p.set("q", q.trim());
      const res = await fetch(`/api/eligibility/manager-candidates?${p}`, { signal: ac.signal });
      if (res.ok) { const j = (await res.json()) as { data?: MgrOpt[]; more?: boolean }; list = j.data ?? null; more = j.more === true; }
    } catch { list = null; }
    if (my !== mgrSeq.current) return;
    setMgrOpts(list);
    setMgrMore(more);
    setMgrState(list ? "ok" : "failed");
    // A search narrows the visible list only; it must never clear the selected manager. Clearing is judged on the unfiltered list.
    // A list cut at 100 cannot prove the selected manager is ineligible, so it is kept and the server (authoritative) validates on save.
    if (list && q.trim() === "" && !more && shouldDrop()) dropIfNotEligible(null, list);
  };
  useEffect(() => {
    void loadTitles(deptRef.current);
    void loadMgrs(deptRef.current, "");
    // Cleanup deliberately reads the latest ref values: it aborts the in-flight requests and invalidates their sequence numbers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    return () => { titleAbort.current?.abort(); mgrAbort.current?.abort(); titleSeq.current++; mgrSeq.current++; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onDepartmentChange = (v: string) => {
    set("department_id", v);
    deptRef.current = v;
    // A pending debounced search belongs to the previous department and must not run (or touch the new lookup).
    if (searchTimer.current) { clearTimeout(searchTimer.current); searchTimer.current = null; }
    queryRef.current = "";
    setMgrQuery("");
    setCleared([]);
    setTitleOpts(null);
    setMgrOpts(null);
    void loadTitles(v);
    void loadMgrs(v, "");
  };
  const onMgrSearch = (q: string) => {
    setMgrQuery(q);
    queryRef.current = q;
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => { void loadMgrs(deptRef.current, q); }, 250);
  };
  useEffect(() => () => { if (searchTimer.current) clearTimeout(searchTimer.current); }, []);
  const notCompat = ` (${t("employeeForm.notCompatible")})`;
  const currentTitleLabel = jobTitles.find((j) => String(j.id) === form.job_title_id)?.name;
  const currentTitle = form.job_title_id !== "" ? { id: Number(form.job_title_id), name: currentTitleLabel ?? form.job_title_id } : null;
  const titleReady = titleState === "ok" && titleOpts !== null;
  const titleOptions: TitleOpt[] = titleReady
    ? (currentTitle && !titleOpts!.some((x) => x.id === currentTitle.id) ? [...titleOpts!, { id: currentTitle.id, name: `${currentTitle.name}${notCompat}` }] : titleOpts!)
    : currentTitle ? [currentTitle] : [];
  const curMgr = managers.find((m) => String(m.id) === form.manager_id);
  const mgrReady = mgrState === "ok" && mgrOpts !== null;
  const mgrBase = mgrReady ? mgrOpts!.map((m) => ({ id: m.id, label: `${m.name}${m.employee_number ? ` (${m.employee_number})` : ""}` })) : [];
  const mgrOptions = form.manager_id === "" || mgrBase.some((x) => String(x.id) === form.manager_id) ? mgrBase
    : [...mgrBase, { id: Number(form.manager_id), label: `${curMgr?.label ?? form.manager_id}${mgrReady && !mgrMore && mgrQuery.trim() === "" ? notCompat : ""}` }];
  const legacyTitleBad = titleReady && currentTitle !== null && !titleOpts!.some((x) => x.id === currentTitle.id);
  const legacyMgrBad = mgrReady && !mgrMore && mgrQuery.trim() === "" && form.manager_id !== "" && !mgrBase.some((x) => String(x.id) === form.manager_id);
  const lookupBusy = titleState === "loading" || mgrState === "loading";
  const lookupFailed = titleState === "failed" || mgrState === "failed";
  const retryLookups = () => { void loadTitles(deptRef.current); void loadMgrs(deptRef.current, queryRef.current); };

  const submit = async () => {
    if (pending) return;
    // Canonical national ID (Arabic/Western digits) with immediate format
    // feedback; the backend still validates and enforces uniqueness.
    const nid = normalizeNationalId(form.national_id);
    const unchangedLegacy = mode === "edit" && nid !== "" && nid === normalizeNationalId(employee?.national_id ?? "");
    if (!unchangedLegacy && !nationalIdFormatOk(nid)) {
      setErrors({ national_id: ["national_id_format"] });
      setFatal(null);
      document.getElementById("f-national-id")?.focus();
      return;
    }
    setPending(true);
    setErrors({});
    setFatal(null);
    const payload: Record<string, unknown> = {
      employee_number: form.employee_number.trim(),
      first_name: form.first_name.trim(),
      last_name: form.last_name.trim(),
      email: form.email.trim(),
      phone: form.phone.trim() === "" ? null : form.phone.trim(),
      date_of_birth: form.date_of_birth === "" ? null : form.date_of_birth,
      // Keep legacy or undisclosed values unchanged when editing other fields.
      // A new explicit selection replaces the old value; never guess a gender.
      ...(mode === "edit" && form.gender === "" &&
      (employee?.gender === undefined ||
        (employee.gender !== null && !GENDER_VALUES.includes(employee.gender)))
        ? {}
        : { gender: form.gender === "" ? null : form.gender }),
      national_id: nid === "" ? null : nid,
      hire_date: form.hire_date === "" ? null : form.hire_date,
      ...(mode === "edit" && employee?.employment_status === "terminated" ? {} : { employment_status: form.employment_status }),
      employment_type: form.employment_type === "" ? null : form.employment_type,
      is_trainee: form.is_trainee,
      department_id: form.department_id === "" ? null : Number(form.department_id),
      job_title_id: form.job_title_id === "" ? null : Number(form.job_title_id),
      manager_id: form.manager_id === "" ? null : Number(form.manager_id),
    };
    try {
      const res = await fetch(
        mode === "create" ? "/api/employees" : `/api/employees/${employee?.id}`,
        {
          method: mode === "create" ? "POST" : "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      if (res.ok) {
        const body = (await res.json().catch(() => null)) as { data?: { id?: number } } | null;
        const id = mode === "create" ? body?.data?.id : employee?.id;
        router.push(id != null ? `/employees/${id}` : "/employees");
        router.refresh();
        return;
      }
      if (res.status === 422) {
        const body = (await res.json().catch(() => null)) as
          | { errors?: Record<string, string[]> }
          | null;
        const errs = body?.errors && typeof body.errors === "object" ? body.errors : {};
        setErrors(errs);
        /* A 422 with no known field errors must still surface a generic
         * localized validation message instead of failing silently. */
        if (Object.keys(errs).length === 0) setFatal("forms.validation");
        return;
      }
      setFatal(fatalKey(res.status, readFailureCode(await res.json().catch(() => null))));
    } catch {
      setFatal("forms.unavailable");
    } finally {
      setPending(false);
    }
  };

  const fieldError = (f: string) =>
    errors[f]?.[0] ? t(`forms.errors.${errors[f][0]}`) : null;

  return (
    <div className="max-w-2xl">
      <h1 className="text-xl font-bold text-foreground">
        {mode === "create" ? t("employeeForm.createTitle") : t("employeeForm.editTitle")}
      </h1>
      {fatal ? (
        <div className="mt-4" ref={alertRef}>
          <Alert message={t(fatal)} />
        </div>
      ) : null}

      <section className="mt-6 rounded-xl border border-border bg-surface p-5">
        <h2 className="text-xs font-semibold tracking-wider text-foreground-muted uppercase">
          {t("employeeForm.identitySection")}
        </h2>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextField
            id="f-employee-number"
            label={t("employeeForm.employeeNumber")}
            value={form.employee_number}
            onChange={(v) => set("employee_number", v)}
            required
            maxLength={50}
            error={fieldError("employee_number")}
            disabled={pending}
            dir="ltr"
          />
          <TextField
            id="f-email"
            label={t("employeeForm.email")}
            type="email"
            value={form.email}
            onChange={(v) => set("email", v)}
            required
            maxLength={255}
            error={fieldError("email")}
            disabled={pending}
            dir="ltr"
          />
          <TextField
            id="f-first-name"
            label={t("employeeForm.firstName")}
            value={form.first_name}
            onChange={(v) => set("first_name", v)}
            required
            maxLength={100}
            error={fieldError("first_name")}
            disabled={pending}
          />
          <TextField
            id="f-last-name"
            label={t("employeeForm.lastName")}
            value={form.last_name}
            onChange={(v) => set("last_name", v)}
            required
            maxLength={100}
            error={fieldError("last_name")}
            disabled={pending}
          />
        </div>
      </section>

      <section className="mt-6 rounded-xl border border-border bg-surface p-5">
        <h2 className="text-xs font-semibold tracking-wider text-foreground-muted uppercase">
          {t("employeeForm.contactSection")}
        </h2>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextField
            id="f-phone"
            label={t("employeeForm.phone")}
            value={form.phone}
            onChange={(v) => set("phone", v)}
            maxLength={50}
            error={fieldError("phone")}
            disabled={pending}
            dir="ltr"
          />
          <TextField
            id="f-date-of-birth"
            label={t("employeeForm.dateOfBirth")}
            type="date"
            value={form.date_of_birth}
            onChange={(v) => set("date_of_birth", v)}
            error={fieldError("date_of_birth")}
            disabled={pending}
            dir="ltr"
          />
          <SelectField
            id="f-gender"
            label={t("employeeForm.gender")}
            value={form.gender}
            onChange={(v) => set("gender", v)}
            options={[
              { value: "", label: "—" },
              ...GENDER_VALUES.map((g) => ({ value: g, label: t(`employeeForm.genders.${g}`) })),
            ]}
            error={fieldError("gender")}
            disabled={pending}
          />
          <TextField
            id="f-national-id"
            label={t("employeeForm.nationalId")}
            value={form.national_id}
            onChange={(v) => set("national_id", v)}
            maxLength={100}
            error={fieldError("national_id")}
            disabled={pending}
            dir="ltr"
          />
        </div>
      </section>

      <section className="mt-6 rounded-xl border border-border bg-surface p-5">
        <h2 className="text-xs font-semibold tracking-wider text-foreground-muted uppercase">
          {t("employeeForm.employmentSection")}
        </h2>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <SelectField
            id="f-status"
            label={t("employeeForm.employmentStatus")}
            value={form.employment_status}
            onChange={(v) => set("employment_status", v)}
            options={(employee?.employment_status === "terminated" ? [...STATUS_VALUES, "terminated"] : STATUS_VALUES).map((s) => ({
              value: s,
              label: t(`employees.statuses.${s}`),
            }))}
            error={fieldError("employment_status")}
            disabled={pending || employee?.employment_status === "terminated"}
          />
          <TextField
            id="f-hire-date"
            label={t("employeeForm.hireDate")}
            type="date"
            value={form.hire_date}
            onChange={(v) => set("hire_date", v)}
            error={fieldError("hire_date")}
            disabled={pending}
            dir="ltr"
          />
          <SelectField
            id="f-employment-type"
            label={t("employeeForm.employmentType")}
            value={form.employment_type}
            onChange={(v) => set("employment_type", v)}
            options={[{ value: "", label: t("employeeForm.employmentTypes.none") }, ...EMPLOYMENT_TYPES.map((s) => ({ value: s, label: t(`employeeForm.employmentTypes.${s}`) }))]}
            error={fieldError("employment_type")}
            disabled={pending}
          />
          <div className="flex items-end pb-2">
            <CheckboxField
              id="f-is-trainee"
              label={t("employeeForm.isTrainee")}
              checked={form.is_trainee}
              onChange={(v) => setForm((f) => ({ ...f, is_trainee: v }))}
              disabled={pending}
            />
          </div>
          <SelectField
            id="f-department"
            label={t("employeeForm.department")}
            value={form.department_id}
            onChange={(v) => { void onDepartmentChange(v); }}
            options={[
              { value: "", label: t("employeeForm.noneOption") },
              ...departments.map((d) => ({ value: String(d.id), label: d.name })),
            ]}
            error={fieldError("department_id")}
            disabled={pending}
          />
          <SelectField
            id="f-job-title"
            label={t("employeeForm.jobTitle")}
            value={form.job_title_id}
            onChange={(v) => set("job_title_id", v)}
            options={[
              { value: "", label: t("employeeForm.noneOption") },
              ...titleOptions.map((j) => ({ value: String(j.id), label: j.name })),
            ]}
            error={fieldError("job_title_id")}
            disabled={pending || !titleReady}
          />
          <TextField
            id="f-manager-search"
            label={t("employeeForm.searchManagers")}
            value={mgrQuery}
            onChange={(v) => onMgrSearch(v)}
            disabled={pending || mgrState === "failed"}
          />
          <SelectField
            id="f-manager"
            label={t("employeeForm.manager")}
            value={form.manager_id}
            onChange={(v) => set("manager_id", v)}
            options={[
              { value: "", label: t("employeeForm.noneOption") },
              ...mgrOptions.map((m) => ({ value: String(m.id), label: m.label })),
            ]}
            error={fieldError("manager_id")}
            disabled={pending || mgrState === "loading" || (mgrState === "failed")}
          />
          <div className="sm:col-span-2 space-y-1" aria-live="polite" data-testid="eligibility-notes">
            {cleared.map((k) => <p key={k} role="status" className="rounded-md bg-surface-muted px-3 py-2 text-sm text-foreground" data-testid={`notice-${k.split(".")[1]}`}>{t(k)}</p>)}
            {titleOpts && titleOpts.length === 0 ? <p className="text-xs text-foreground-muted" data-testid="empty-titles">{t("employeeForm.noTitlesForDepartment")}</p> : null}
            {mgrOpts && mgrOpts.length === 0 ? <p className="text-xs text-foreground-muted" data-testid="empty-managers">{t("employeeForm.noManagersForDepartment")}</p> : null}
            {lookupBusy ? <p className="text-xs text-foreground-muted" data-testid="eligibility-loading">{t("employeeForm.lookupLoading")}</p> : null}
            {lookupFailed && !lookupBusy ? <p className="flex flex-wrap items-center gap-2 text-xs text-foreground-muted" data-testid="eligibility-fallback">{t("employeeForm.eligibilityFallback")} <button type="button" data-testid="eligibility-retry" className="rounded-md border border-border px-2 py-1 font-semibold text-foreground" onClick={retryLookups}>{t("employeeForm.lookupRetry")}</button></p> : null}
            {mode === "edit" && (legacyTitleBad || legacyMgrBad) ? <p role="status" className="rounded-md bg-surface-muted px-3 py-2 text-sm text-foreground" data-testid="legacy-incompatible-notice">{t("employeeForm.legacyKept")}</p> : null}
            {mgrReady && mgrMore ? <p className="text-xs text-foreground-muted" data-testid="managers-more">{t("employeeForm.managersMore")}</p> : null}
            <p className="text-xs text-foreground-muted">{t("employeeForm.eligibilityHelp")}</p>
          </div>
        </div>
      </section>

      <div className="mt-6 flex justify-end gap-3">
        <Button variant="ghost" onClick={() => router.back()} disabled={pending}>
          {t("employeeForm.cancel")}
        </Button>
        <Button onClick={submit} loading={pending} data-testid="employee-submit">
          {mode === "create" ? t("employeeForm.create") : t("employeeForm.save")}
        </Button>
      </div>
    </div>
  );
}
