"use client";

/**
 * Interactive organization chart (Hybrid Editor, visual half). Custom tree layout, no dependencies.
 * Positions are boxes; people are shown through the privacy-safe read model only. Drag-and-drop reparenting (edit mode) and the keyboard
 * alternative both go through ReparentDialog: nothing persists before confirmation and the chart always renders the last server-confirmed state.
 */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/ui/form-controls";
import { useI18n } from "@/lib/i18n/client";
import { formatDate } from "@/lib/i18n/format";
import { NODE_H, NODE_W, ancestorIds, branchNodes, computeLayout, descendantIds, filterByDepartment, type LayoutMode } from "@/lib/org/layout";
import { canvasToPdfBlob, canvasToPngBlob, drawChart, exportScale, fixedPdfPage, MIN_READABLE_PT, printedTextPt, READABLE_SCALE, type PaperChoice } from "@/lib/org/export";
import { positionLabel, type OrgChart, type OrgNode, type OrgPerson, type OrgResponsibility } from "@/lib/org/types";
import { orgCall } from "@/lib/org/client";
import { PersonChip, personPicture } from "./person-chip";
import { Avatar } from "@/components/account/avatar";
import { ReparentDialog, type ReparentRequest } from "./reparent-dialog";
import { OccupancySummary } from "./assignment-conflict";
import { RemovePosition } from "./remove-position";
import { AssignForm, AssignmentAction, Details, PositionForm, ReasonAction } from "./positions-manager";
import type { OrgAssignmentRow } from "@/lib/org/types";
import type { OrgPositionRow } from "@/lib/org/types";

export interface ChartPerms { canReparent: boolean; canEditor: boolean; canPositions: boolean; canAssign: boolean; canHistory: boolean }

const MM_W = 200, MM_H = 120;

export function OrgChartView({ chart, perms }: { chart: OrgChart; perms: ChartPerms }) {
  const { t, locale, dir } = useI18n();
  const rtl = dir === "rtl";
  const rootRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<HTMLDivElement>(null);
  const [collapsed, setCollapsed] = useState<Set<number>>(() => initialCollapsed(chart.positions));
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const [size, setSize] = useState({ w: 800, h: 560 });
  const [measured, setMeasured] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [dept, setDept] = useState("");
  const [edit, setEdit] = useState(false);
  const [dragId, setDragId] = useState<number | null>(null);
  const [overId, setOverId] = useState<number | "root" | null>(null);
  const [req, setReq] = useState<ReparentRequest | null>(null);
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveTo, setMoveTo] = useState("");
  const [full, setFull] = useState(false);
  const [mode, setMode] = useState<LayoutMode>(() => (chart.positions.filter((n) => n.status === "active").length > 30 ? "compact" : "tree"));
  const [paper, setPaper] = useState<PaperChoice>("auto");
  const [pickedPerson, setPickedPerson] = useState<number | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const panRef = useRef<{ sx: number; sy: number; ox: number; oy: number } | null>(null);
  const fittedRef = useRef(false);
  const [panning, setPanning] = useState(false);

  const people = chart.people;
  const person = (id: number | null): OrgPerson | null => (id === null ? null : (people[String(id)] ?? null));
  const nodeById = useMemo(() => new Map(chart.positions.map((n) => [n.id, n])), [chart.positions]);
  const title = useCallback((n: { title: string; title_en: string | null; title_ar: string | null }) => positionLabel(n, locale), [locale]);

  const deptId = dept ? Number(dept) : null;
  const { nodes: visibleNodes, matching } = useMemo(() => filterByDepartment(chart.positions, deptId), [chart.positions, deptId]);
  const layout = useMemo(() => computeLayout(visibleNodes, collapsed, rtl, mode), [visibleNodes, collapsed, rtl, mode]);

  /* container size */
  useEffect(() => {
    const el = viewRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    setMeasured(true);
    return () => ro.disconnect();
  }, []);

  const fit = useCallback((initial = false) => {
    const pad = 24;
    const k = Math.min(1, (size.w - pad * 2) / layout.width, (size.h - pad * 2) / layout.height);
    // Opening view keeps text readable: never below 55%, centred on the top of the hierarchy. The Fit button always fits everything.
    const kk = initial ? Math.max(0.55, k) : Math.max(0.15, k);
    const root = layout.placed[0];
    const fitsWidth = layout.width * kk <= size.w - pad * 2;
    const x = fitsWidth || !root ? (size.w - layout.width * kk) / 2 : size.w / 2 - (root.x + NODE_W / 2) * kk;
    setView({ k: kk, x, y: pad });
  }, [size, layout.width, layout.height, layout.placed]);

  useEffect(() => {
    if (measured && !fittedRef.current && size.w > 0 && size.h > 0) { fittedRef.current = true; fit(true); }
  }, [size, fit, measured]);

  const zoomBy = useCallback((f: number, cx?: number, cy?: number) => {
    setView((v) => {
      const k = Math.min(2.5, Math.max(0.15, v.k * f));
      const px = cx ?? size.w / 2, py = cy ?? size.h / 2;
      return { k, x: px - ((px - v.x) / v.k) * k, y: py - ((py - v.y) / v.k) * k };
    });
  }, [size]);

  /* non-passive wheel zoom */
  useEffect(() => {
    const el = viewRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1, e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomBy]);

  useEffect(() => {
    const onFs = () => setFull(document.fullscreenElement === rootRef.current);
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  const toggleFull = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await rootRef.current?.requestFullscreen();
    } catch { setNote(t("org.chart.fullscreenUnavailable")); }
  };

  const centerOn = useCallback((id: number, nextLayout = layout, k?: number) => {
    const p = nextLayout.byId.get(id);
    if (!p) return;
    setView((v) => {
      const kk = k ?? v.k;
      return { k: kk, x: size.w / 2 - (p.x + NODE_W / 2) * kk, y: size.h / 2 - (p.y + NODE_H / 2) * kk };
    });
  }, [layout, size]);

  const focusNode = (id: number) => {
    const anc = ancestorIds(chart.positions, id);
    const next = new Set(collapsed);
    let changed = false;
    for (const a of anc) if (next.delete(a)) changed = true;
    if (dept && !visibleNodes.some((n) => n.id === id)) setDept("");
    setSelected(id);
    if (changed) {
      setCollapsed(next);
      const nl = computeLayout(visibleNodes, next, rtl, mode);
      requestAnimationFrame(() => centerOn(id, nl, Math.max(view.k, 0.8)));
    } else {
      centerOn(id, layout, Math.max(view.k, 0.8));
    }
  };

  const toggleCollapse = (id: number) => setCollapsed((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const expandAll = () => setCollapsed(new Set());
  const collapseAll = () => setCollapsed(new Set(chart.positions.filter((n) => chart.positions.some((c) => c.parent_id === n.id)).map((n) => n.id)));

  /* search over position titles/codes and holder names */
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return chart.positions.filter((n) => {
      const holder = person(n.effective_holder_id)?.name ?? "";
      return `${n.code} ${n.title} ${n.title_en ?? ""} ${n.title_ar ?? ""} ${holder}`.toLowerCase().includes(q);
    }).slice(0, 8);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, chart.positions, people]);

  const unassignedHits = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return (chart.unassigned_groups ?? []).flatMap((g) => g.people).filter((p) => p.name.toLowerCase().includes(q)).slice(0, 6);
  }, [query, chart.unassigned_groups]);

  /* panning */
  const onPointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest("[data-org-node],button,input,select,a")) return;
    panRef.current = { sx: e.clientX, sy: e.clientY, ox: view.x, oy: view.y };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setPanning(true);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const p = panRef.current;
    if (p) setView((v) => ({ ...v, x: p.ox + e.clientX - p.sx, y: p.oy + e.clientY - p.sy }));
  };
  const onPointerUp = () => { panRef.current = null; setPanning(false); };

  /* reparenting */
  const requestMove = (id: number, toId: number | null) => {
    const n = nodeById.get(id);
    if (!n) return;
    setNote(null);
    const desc = descendantIds(chart.positions, id);
    if (toId !== null && (toId === id || desc.has(toId))) { setNote(t("org.errors.org_cycle")); return; }
    if (toId === n.parent_id) { setNote(t("org.errors.parent_unchanged")); return; }
    const to = toId === null ? null : nodeById.get(toId) ?? null;
    if (toId !== null && (!to || to.status !== "active")) { setNote(t("org.errors.parent_archived")); return; }
    const from = n.parent_id === null ? null : nodeById.get(n.parent_id) ?? null;
    const branch = [...desc].map((d) => nodeById.get(d)).filter((x): x is OrgNode => !!x);
    setReq({
      positionId: id, positionTitle: title(n), fromId: n.parent_id, fromTitle: from ? title(from) : null, toId, toTitle: to ? title(to) : null,
      branchCount: 1 + desc.size, branchTitles: branch.slice(0, 6).map(title),
    });
  };

  const selectedNode = selected !== null ? nodeById.get(selected) ?? null : null;

  /* exports */
  type Scope = "view" | "full" | "dept" | "branch";
  const exportNodes = (scope: Scope): OrgNode[] => {
    const active = chart.positions.filter((n) => n.status === "active");
    // "view" is exactly what is on screen (honours the department filter); "full" is every authorized active position; "dept" keeps the department's positions
    // and their ancestors; "branch" re-roots at the selected position. None of them touches on-screen state.
    if (scope === "view") return visibleNodes.filter((n) => n.status === "active");
    if (scope === "dept") return deptId === null ? [] : filterByDepartment(active, deptId).nodes;
    if (scope === "branch") return selectedNode ? branchNodes(active, selectedNode.id) : [];
    return active;
  };
  const exportInput = (scope: Scope) => ({
    layout: computeLayout(exportNodes(scope), scope === "view" ? collapsed : new Set<number>(), rtl, mode), companyName: chart.company.name, dateLabel: formatDate(locale, chart.generated_on), rtl,
    dark: document.documentElement.classList.contains("dark"),
    labels: { vacant: t("org.vacant"), acting: t("org.type.acting"), deputy: t("org.type.deputy"), title: t("org.chart.title"), exportedOn: t("org.chart.exportedOn") },
    holder: (id: number) => { const p = person(id); return p ? { name: p.name, line: [p.job_title, p.department?.name].filter(Boolean).join(" · ") } : null; },
    titleOf: (n: OrgNode) => title(n),
  });
  const download = (blob: Blob, name: string) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const [exportOpen, setExportOpen] = useState(false);
  useEffect(() => {
    if (!exportOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setExportOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [exportOpen]);
  const doExport = async (scope: Scope, kind: "png" | "pdf") => {
    setExportOpen(false); setNote(null);
    if (scope === "branch" && !selectedNode) { setNote(t("org.chart.exportNoBranch")); return; }
    if (scope === "dept" && deptId === null) { setNote(t("org.chart.exportNoDept")); return; }
    setBusy(true);
    try {
      await new Promise((r) => setTimeout(r, 0)); // let the busy state paint before the synchronous canvas work
      const input = exportInput(scope);
      const c = drawChart(input);
      const stamp = `${chart.generated_on}-${scope}`;
      const sc = exportScale(input.layout);
      if (kind === "png") { download(await canvasToPngBlob(c), `org-chart-${stamp}.png`); setNote(sc < READABLE_SCALE ? t("org.chart.exportReduced") : t("org.chart.exportedPng")); }
      else {
        const { blob, page } = canvasToPdfBlob(c, "Organization chart", sc, paper);
        download(blob, `org-chart-${stamp}-${page.name}.pdf`);
        const pt = printedTextPt(page.fit);
        const vars = { paper: page.name.split("-")[0], pct: Math.round(page.fit * 100), pt };
        setNote(sc < READABLE_SCALE ? t("org.chart.exportReduced") : pt < MIN_READABLE_PT ? t("org.chart.paperWarn", vars) : t("org.chart.paperOk", vars));
      }
    } catch { setNote(t("org.chart.exportFailed")); }
    setBusy(false);
  };
  // Readability preview for the paper picker: what the current view would print at on the chosen paper.
  const paperPreview = useMemo(() => {
    if (paper === "auto") return null;
    const w = (layout.width + 80) * 0.75, h = (layout.height + 80 + 84) * 0.75;
    const f = fixedPdfPage(paper, w, h).fit;
    return { pct: Math.round(f * 100), pt: printedTextPt(f), bad: printedTextPt(f) < MIN_READABLE_PT };
  }, [paper, layout.width, layout.height]);

  /* minimap */
  const mmK = Math.min(MM_W / layout.width, MM_H / layout.height);
  const vp = { x: -view.x / view.k, y: -view.y / view.k, w: size.w / view.k, h: size.h / view.k };
  const onMiniClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const lx = (e.clientX - r.left) / mmK, ly = (e.clientY - r.top) / mmK;
    setView((v) => ({ ...v, x: size.w / 2 - lx * v.k, y: size.h / 2 - ly * v.k }));
  };

  const empty = chart.positions.length === 0;
  const panelSide = rtl ? "lg:order-first" : "";
  const moveOptions = selectedNode ? chart.positions.filter((n) => n.status === "active" && n.id !== selectedNode.id && !descendantIds(chart.positions, selectedNode.id).has(n.id)) : [];

  return (
    <div ref={rootRef} data-testid="org-chart-root" className="flex min-h-0 flex-col gap-3 bg-background" dir={dir}>
      <div className="flex flex-wrap items-end gap-2" data-testid="org-toolbar">
        <div className="relative min-w-[12rem] flex-1">
          <label htmlFor="org-search" className="block text-xs font-medium text-foreground-muted">{t("org.chart.search")}</label>
          <input id="org-search" data-testid="org-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("org.chart.searchPlaceholder")}
            className="h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-brand-accent" />
          {query.trim() ? (
            <ul data-testid="org-search-results" className="absolute z-30 mt-1 max-h-64 w-full overflow-auto rounded-lg border border-border bg-surface shadow-lg">
              {unassignedHits.map((p) => (
                <li key={`u${p.id}`}>
                  <button type="button" data-testid={`org-search-unassigned-${p.id}`} onClick={() => { setPickedPerson(p.id); setQuery(""); requestAnimationFrame(() => document.getElementById(`org-unassigned-${p.id}`)?.scrollIntoView({ block: "center" })); }} className="block w-full px-3 py-2 text-start text-sm hover:bg-surface-muted">
                    <span className="font-medium text-foreground">{p.name}</span>
                    <span className="block text-xs text-foreground-muted">{t("org.chart.unassignedSearchHit")}{p.job_title ? ` · ${p.job_title}` : ""}</span>
                  </button>
                </li>
              ))}
              {results.length === 0 && unassignedHits.length === 0 ? <li className="px-3 py-2 text-sm text-foreground-muted" data-testid="org-search-empty">{t("org.chart.noResults")}</li> : results.map((n) => {
                const h = person(n.effective_holder_id);
                return (
                  <li key={n.id}>
                    <button type="button" data-testid={`org-search-hit-${n.id}`} onClick={() => { focusNode(n.id); setQuery(""); }} className="block w-full px-3 py-2 text-start text-sm hover:bg-surface-muted">
                      <span className="font-medium text-foreground">{title(n)}</span>
                      <span className="block text-xs text-foreground-muted">{h ? h.name : n.vacant ? t("org.vacant") : n.code}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
        <div className="w-48">
          <SelectField id="org-dept" label={t("org.chart.department")} value={dept} onChange={setDept}
            options={[{ value: "", label: t("org.chart.allDepartments") }, ...chart.departments.map((d) => ({ value: String(d.id), label: `${d.name} (${d.member_count})` }))]} />
        </div>
        <div className="flex flex-wrap gap-1" role="group" aria-label={t("org.chart.controls")}>
          <Button type="button" variant="ghost" className="h-10 px-3" data-testid="org-zoom-out" aria-label={t("org.chart.zoomOut")} onClick={() => zoomBy(1 / 1.2)}>−</Button>
          <span data-testid="org-zoom-level" className="flex h-10 min-w-12 items-center justify-center text-sm text-foreground-muted">{Math.round(view.k * 100)}%</span>
          <Button type="button" variant="ghost" className="h-10 px-3" data-testid="org-zoom-in" aria-label={t("org.chart.zoomIn")} onClick={() => zoomBy(1.2)}>+</Button>
          <Button type="button" variant="ghost" className="h-10 px-3" data-testid="org-fit" onClick={() => fit()}>{t("org.chart.fit")}</Button>
          <Button type="button" variant="ghost" className="h-10 px-3" data-testid="org-expand-all" onClick={expandAll}>{t("org.chart.expandAll")}</Button>
          <Button type="button" variant="ghost" className="h-10 px-3" data-testid="org-collapse-all" onClick={collapseAll}>{t("org.chart.collapseAll")}</Button>
          <Button type="button" variant="ghost" className="h-10 px-3" data-testid="org-layout-toggle" aria-pressed={mode === "compact"} onClick={() => { setMode((m) => (m === "tree" ? "compact" : "tree")); fittedRef.current = false; }}>{mode === "compact" ? t("org.chart.layoutTree") : t("org.chart.layoutCompact")}</Button>
          <Button type="button" variant="ghost" className="h-10 px-3" data-testid="org-fullscreen" onClick={toggleFull}>{full ? t("org.chart.exitFullscreen") : t("org.chart.fullscreen")}</Button>
          <div className="relative">
            <Button type="button" variant="ghost" className="h-10 px-3" data-testid="org-export-menu" aria-haspopup="menu" aria-expanded={exportOpen} loading={busy} onClick={() => setExportOpen((v) => !v)}>{t("org.chart.exportMenu")} ▾</Button>
            {exportOpen ? (
              <div role="menu" data-testid="org-export-options" className="absolute end-0 z-30 mt-1 w-72 max-h-[70dvh] overflow-auto rounded-lg border border-border bg-surface p-1 shadow-lg" onKeyDown={(e) => { if (e.key === "Escape") setExportOpen(false); }}>
                <p className="px-3 pt-2 text-xs font-semibold text-foreground-muted">{t("org.chart.exportView")}</p>
                <button type="button" role="menuitem" data-testid="org-export-view-png" className="block w-full rounded-md px-3 py-2 text-start text-sm hover:bg-surface-muted" onClick={() => doExport("view", "png")}>{t("org.chart.exportViewPng")}</button>
                <button type="button" role="menuitem" data-testid="org-export-view-pdf" className="block w-full rounded-md px-3 py-2 text-start text-sm hover:bg-surface-muted" onClick={() => doExport("view", "pdf")}>{t("org.chart.exportViewPdf")}</button>
                <p className="px-3 pt-2 text-xs font-semibold text-foreground-muted">{t("org.chart.exportDept")}</p>
                <button type="button" role="menuitem" data-testid="org-export-dept-png" disabled={deptId === null} className="block w-full rounded-md px-3 py-2 text-start text-sm hover:bg-surface-muted disabled:opacity-50" onClick={() => doExport("dept", "png")}>{t("org.chart.exportDeptPng")}</button>
                <button type="button" role="menuitem" data-testid="org-export-dept-pdf" disabled={deptId === null} className="block w-full rounded-md px-3 py-2 text-start text-sm hover:bg-surface-muted disabled:opacity-50" onClick={() => doExport("dept", "pdf")}>{t("org.chart.exportDeptPdf")}</button>
                <p className="px-3 pt-2 text-xs font-semibold text-foreground-muted">{t("org.chart.exportBranch")}</p>
                <button type="button" role="menuitem" data-testid="org-export-branch-png" disabled={!selectedNode} className="block w-full rounded-md px-3 py-2 text-start text-sm hover:bg-surface-muted disabled:opacity-50" onClick={() => doExport("branch", "png")}>{t("org.chart.exportBranchPng")}</button>
                <button type="button" role="menuitem" data-testid="org-export-branch-pdf" disabled={!selectedNode} className="block w-full rounded-md px-3 py-2 text-start text-sm hover:bg-surface-muted disabled:opacity-50" onClick={() => doExport("branch", "pdf")}>{t("org.chart.exportBranchPdf")}</button>
                <p className="px-3 pt-2 text-xs font-semibold text-foreground-muted">{t("org.chart.exportFull")}</p>
                <button type="button" role="menuitem" data-testid="org-export-full-png" className="block w-full rounded-md px-3 py-2 text-start text-sm hover:bg-surface-muted" onClick={() => doExport("full", "png")}>{t("org.chart.exportFullPng")}</button>
                <button type="button" role="menuitem" data-testid="org-export-full-pdf" className="block w-full rounded-md px-3 py-2 text-start text-sm hover:bg-surface-muted" onClick={() => doExport("full", "pdf")}>{t("org.chart.exportFullPdf")}</button>
                <div className="border-t border-border px-3 py-2">
                  <label htmlFor="org-paper" className="block text-xs font-semibold text-foreground-muted">{t("org.chart.paper")}</label>
                  <select id="org-paper" data-testid="org-export-paper" value={paper} onChange={(e) => setPaper(e.target.value as PaperChoice)} className="mt-1 h-9 w-full rounded-md border border-border bg-surface px-2 text-sm text-foreground">
                    <option value="auto">{t("org.chart.paperAuto")}</option><option value="A4">A4</option><option value="A3">A3</option><option value="A2">A2</option>
                  </select>
                  {paperPreview ? <p data-testid="org-export-paper-hint" className={`mt-1 text-xs ${paperPreview.bad ? "text-danger" : "text-foreground-muted"}`}>{paperPreview.bad ? t("org.chart.paperWarn", { paper, pct: paperPreview.pct, pt: paperPreview.pt }) : t("org.chart.paperOk", { paper, pct: paperPreview.pct, pt: paperPreview.pt })}</p> : null}
                </div>
              </div>
            ) : null}
          </div>
          {perms.canReparent ? (
            <Button type="button" variant={edit ? "primary" : "ghost"} className="h-10 px-3" data-testid="org-edit-toggle" aria-pressed={edit} onClick={() => setEdit((v) => !v)}>
              {edit ? t("org.chart.editOn") : t("org.chart.editOff")}
            </Button>
          ) : null}
          {perms.canEditor ? <Link href="/organizational-positions" data-testid="org-open-editor" className="inline-flex h-10 items-center rounded-lg border border-border bg-surface px-3 text-sm font-semibold text-foreground hover:bg-surface-muted">{t("org.chart.openEditor")}</Link> : null}
          {perms.canEditor ? <Link href="/organizational-positions?status=archived" data-testid="org-open-archived" className="inline-flex h-10 items-center rounded-lg border border-border bg-surface px-3 text-sm font-semibold text-foreground hover:bg-surface-muted">{t("org.chart.archivedPositions")}</Link> : null}
        </div>
      </div>

      {note ? <p role="status" data-testid="org-note" className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground">{note}</p> : null}
      {edit ? <p data-testid="org-edit-hint" className="text-xs text-foreground-muted">{t("org.chart.editHint")}</p> : null}
      {perms.canEditor && typeof chart.unassigned_count === "number" ? <p className="text-xs text-foreground-muted" data-testid="org-unassigned-count">{t("org.chart.unassigned", { count: chart.unassigned_count })}</p> : null}

      <div className="flex min-h-0 flex-1 flex-col gap-3 lg:flex-row">
        <div className="relative min-h-[28rem] min-w-0 flex-none overflow-hidden lg:flex-1 rounded-xl border border-border bg-surface-muted" style={{ height: full ? "calc(100dvh - 11rem)" : "min(70dvh, 46rem)" }}>
          {empty ? (
            <div data-testid="org-empty" className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
              <p className="text-base font-semibold text-foreground">{t("org.chart.emptyTitle")}</p>
              <p className="max-w-md text-sm text-foreground-muted">{t(perms.canEditor ? "org.chart.emptyBodyAdmin" : "org.chart.emptyBody")}</p>
              {perms.canEditor ? <Link href="/organizational-positions" className="mt-2 inline-flex h-10 items-center rounded-lg bg-brand-primary px-4 text-sm font-semibold text-white">{t("org.chart.openEditor")}</Link> : null}
            </div>
          ) : (
            <div ref={viewRef} data-testid="org-viewport" className="relative h-full w-full touch-none select-none overflow-hidden" style={{ cursor: panning ? "grabbing" : "grab" }}
              onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} dir="ltr">
              <div data-testid="org-canvas" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`, transformOrigin: "0 0", width: layout.width, height: layout.height, position: "absolute" }}>
                <svg width={layout.width} height={layout.height} className="absolute inset-0 overflow-visible" aria-hidden="true">
                  {layout.edges.map((e) => {
                    const my = (e.y1 + e.y2) / 2;
                    return <path key={`${e.from}-${e.to}`} d={e.hang ? `M${e.x1},${e.y1} V${e.y2} H${e.x2}` : `M${e.x1},${e.y1} V${my} H${e.x2} V${e.y2}`} fill="none" strokeWidth={1.5} className="stroke-border" style={{ stroke: "var(--foreground-muted)", opacity: 0.55 }} />;
                  })}
                </svg>
                {layout.placed.map((p) => {
                  const n = p.node;
                  const holder = person(n.effective_holder_id);
                  const acting = person(n.acting_id);
                  const isSel = selected === n.id;
                  const dim = deptId !== null && !matching.has(n.id);
                  const isOver = overId === n.id && dragId !== null;
                  return (
                    <div key={n.id} data-org-node data-testid={`org-node-${n.id}`} data-vacant={n.vacant ? "true" : "false"} data-kind={n.kind}
                      role="button" tabIndex={0} aria-pressed={isSel} aria-label={`${title(n)}${holder ? `, ${holder.name}` : n.vacant ? `, ${t("org.vacant")}` : ""}`}
                      draggable={edit && perms.canReparent}
                      onDragStart={(e) => { setDragId(n.id); e.dataTransfer.setData("text/plain", String(n.id)); e.dataTransfer.effectAllowed = "move"; }}
                      onDragEnd={() => { setDragId(null); setOverId(null); }}
                      onDragOver={(e) => { if (dragId !== null) { e.preventDefault(); setOverId(n.id); } }}
                      onDragLeave={() => setOverId((o) => (o === n.id ? null : o))}
                      onDrop={(e) => { e.preventDefault(); const id = dragId; setDragId(null); setOverId(null); if (id !== null) requestMove(id, n.id); }}
                      onClick={() => setSelected(n.id)}
                      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelected(n.id); } }}
                      style={{ left: p.x, top: p.y, width: NODE_W, height: NODE_H }}
                      className={`absolute flex flex-col justify-between rounded-xl border bg-surface p-2.5 text-start shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-brand-accent ${n.vacant ? "border-dashed border-danger" : "border-border"} ${isSel ? "ring-2 ring-brand-accent" : ""} ${isOver ? "ring-2 ring-brand-primary" : ""} ${dim ? "opacity-40" : ""} ${edit && perms.canReparent ? "cursor-move" : "cursor-pointer"}`}>
                      <div className="flex items-start justify-between gap-1">
                        <span className="line-clamp-2 text-sm font-semibold leading-tight text-foreground" dir="auto">{title(n)}</span>
                        {n.kind === "body" ? <span className="shrink-0 rounded bg-surface-muted px-1.5 text-[10px] text-foreground-muted">{t("org.kind.body")}</span> : null}
                      </div>
                      {n.vacant ? (
                        <span className="text-xs font-semibold text-danger" data-testid={`org-vacant-${n.id}`}>{t("org.vacant")}{!n.available_from && n.kind === "position" ? <span className="ms-1 font-normal text-foreground-muted" data-testid={`org-now-${n.id}`}>· {t("org.chart.availableNow")}</span> : null}{n.available_from ? <span className="ms-1 font-normal text-foreground-muted" data-testid={`org-held-${n.id}`}>· {t("org.chart.availableFrom", { date: formatDate(locale, n.available_from) })}</span> : null}</span>
                      ) : n.occupancy_type === "multiple" && (n.primary_ids?.length ?? 0) > 0 ? (
                        <span className="flex min-w-0 items-center gap-1.5" data-testid={`org-multi-${n.id}`}>
                          <span className="flex -space-x-2 rtl:space-x-reverse">{(n.primary_ids ?? []).slice(0, 3).map((id) => { const pp = chart.people[String(id)]; return pp ? <Avatar key={id} src={personPicture(pp)} name={pp.name} size={24} /> : null; })}</span>
                          <span className="min-w-0"><span className="block truncate text-xs font-medium text-foreground" data-testid={`org-count-${n.id}`}>{n.capacity ? t("org.occ.headcountCap", { count: n.headcount ?? 0, cap: n.capacity }) : t("org.occ.headcount", { count: n.headcount ?? 0 })}</span><span className="block truncate text-[11px] text-foreground-muted" dir="auto">{(n.primary_ids ?? []).slice(0, 2).map((id) => chart.people[String(id)]?.name).filter(Boolean).join("، ")}</span></span>
                        </span>
                      ) : holder ? (
                        <span className="flex min-w-0 items-center gap-1.5">
                          <Avatar src={personPicture(holder)} name={holder.name} size={26} />
                          <span className="min-w-0"><span className="block truncate text-xs font-medium text-foreground" dir="auto">{holder.name}</span><span className="block truncate text-[11px] text-foreground-muted" dir="auto">{holder.job_title ?? holder.department?.name ?? ""}</span></span>
                        </span>
                      ) : <span className="text-xs text-foreground-muted">{n.code}</span>}
                      <div className="flex items-center justify-between gap-1 text-[10px] text-foreground-muted">
                        <span>{acting ? <span data-testid={`org-acting-${n.id}`} className="rounded bg-surface-muted px-1.5 py-0.5">{t("org.type.acting")}</span> : null}{n.deputy_ids.length > 0 ? <span data-testid={`org-deputy-${n.id}`} className="ms-1 rounded bg-surface-muted px-1.5 py-0.5">{t("org.type.deputy")} ×{n.deputy_ids.length}</span> : null}</span>
                        {p.childCount > 0 ? (
                          <button type="button" data-testid={`org-toggle-${n.id}`} aria-expanded={!p.collapsed} aria-label={p.collapsed ? t("org.chart.expand") : t("org.chart.collapse")}
                            onClick={(e) => { e.stopPropagation(); toggleCollapse(n.id); }} className="rounded border border-border bg-surface px-1.5 py-0.5 text-[11px] font-semibold text-foreground hover:bg-surface-muted">
                            {p.collapsed ? `+${p.hiddenCount}` : "−"}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
              {edit && dragId !== null ? (
                <div data-testid="org-drop-root" onDragOver={(e) => { e.preventDefault(); setOverId("root"); }} onDragLeave={() => setOverId(null)}
                  onDrop={(e) => { e.preventDefault(); const id = dragId; setDragId(null); setOverId(null); if (id !== null) requestMove(id, null); }}
                  className={`absolute inset-x-3 top-2 z-10 rounded-lg border-2 border-dashed px-3 py-2 text-center text-xs ${overId === "root" ? "border-brand-primary bg-surface" : "border-border bg-surface/80"} text-foreground`}>
                  {t("org.chart.dropTopLevel")}
                </div>
              ) : null}
              <svg data-testid="org-minimap" width={Math.max(40, layout.width * mmK)} height={Math.max(24, layout.height * mmK)} onClick={onMiniClick} aria-label={t("org.chart.minimap")}
                className="absolute bottom-2 end-2 z-10 cursor-pointer rounded-md border border-border bg-surface/90" style={{ insetInlineEnd: 8 }}>
                {layout.placed.map((p) => <rect key={p.node.id} x={p.x * mmK} y={p.y * mmK} width={NODE_W * mmK} height={NODE_H * mmK} className={p.node.vacant ? "fill-danger" : ""} style={p.node.vacant ? { opacity: 0.6 } : { fill: "var(--brand-primary)", opacity: 0.6 }} />)}
                <rect data-testid="org-minimap-viewport" x={vp.x * mmK} y={vp.y * mmK} width={vp.w * mmK} height={vp.h * mmK} fill="none" strokeWidth={1.5} style={{ stroke: "var(--foreground)" }} />
              </svg>
            </div>
          )}
        </div>

        <aside data-testid="org-side-panel" aria-label={t("org.panel.title")} className={`w-full shrink-0 rounded-xl border border-border bg-surface p-4 lg:w-80 ${panelSide}`}>
          {selectedNode ? (
            <PositionPanel key={selectedNode.id} node={selectedNode} chart={chart} title={title} canReparent={perms.canReparent} canEditor={perms.canEditor} canPositions={perms.canPositions} canAssign={perms.canAssign} canHistory={perms.canHistory} onChanged={(m) => setNote(m)}
              onMove={() => { setMoveTo(""); setMoveOpen(true); }} onSelect={focusNode} />
          ) : <p className="text-sm text-foreground-muted" data-testid="org-panel-empty">{t("org.panel.select")}</p>}
          {moveOpen && selectedNode ? (
            <div data-testid="org-move-form" className="mt-3 space-y-2 border-t border-border pt-3">
              <SelectField id="org-move-to" label={t("org.panel.newParent")} value={moveTo} onChange={setMoveTo}
                options={[{ value: "", label: t("org.panel.chooseParent") }, { value: "root", label: t("org.reparent.topLevel") }, ...moveOptions.map((n) => ({ value: String(n.id), label: `${title(n)} (${n.code})` }))]} />
              <div className="flex gap-2">
                <Button type="button" className="h-9 px-3" data-testid="org-move-continue" disabled={!moveTo} onClick={() => { requestMove(selectedNode.id, moveTo === "root" ? null : Number(moveTo)); setMoveOpen(false); }}>{t("org.panel.continue")}</Button>
                <Button type="button" variant="ghost" className="h-9 px-3" onClick={() => setMoveOpen(false)}>{t("forms.cancel")}</Button>
              </div>
            </div>
          ) : null}
        </aside>
      </div>
      {(chart.unassigned_groups ?? []).length > 0 ? (
        <section data-testid="org-unassigned" aria-labelledby="org-unassigned-h" className="rounded-xl border border-border bg-surface p-4">
          <h2 id="org-unassigned-h" className="text-base font-bold text-foreground">{t("org.chart.unassignedTitle")}</h2>
          <p className="mt-1 text-xs text-foreground-muted">{t("org.chart.unassignedNote")}</p>
          <div className="mt-3 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {(chart.unassigned_groups ?? []).map((g) => (
              <div key={g.department_id ?? "none"} data-testid={`org-unassigned-group-${g.department_id ?? "none"}`} className="rounded-lg border border-border bg-surface-muted p-3">
                <h3 className="text-sm font-semibold text-foreground" dir="auto">{g.name ?? t("org.chart.unassignedNoDept")} <span className="font-normal text-foreground-muted">· {t("org.chart.unassignedCount", { count: g.count })}</span></h3>
                <ul className="mt-2 space-y-1">
                  {g.people.map((p) => (
                    <li key={p.id} id={`org-unassigned-${p.id}`}>
                      <button type="button" data-testid={`org-unassigned-person-${p.id}`} aria-pressed={pickedPerson === p.id} onClick={() => setPickedPerson(pickedPerson === p.id ? null : p.id)}
                        className={`block w-full rounded-md px-2 py-1 text-start hover:bg-surface ${pickedPerson === p.id ? "ring-2 ring-brand-accent" : ""}`}><PersonChip p={p} size={28} /></button>
                    </li>
                  ))}
                </ul>
                {g.truncated ? <p className="mt-2 text-xs text-foreground-muted">{t("org.chart.unassignedMore", { shown: g.people.length, count: g.count })}</p> : null}
              </div>
            ))}
          </div>
        </section>
      ) : null}
      <ReparentDialog req={req} onClose={() => setReq(null)} />
    </div>
  );
}

function PositionPanel({ node, chart, title, canReparent, canEditor, canPositions, canAssign, canHistory, onChanged, onMove, onSelect }: {
  canPositions: boolean; canAssign: boolean; canHistory: boolean; onChanged: (m: string) => void;
  node: OrgNode; chart: OrgChart; title: (n: { title: string; title_en: string | null; title_ar: string | null }) => string;
  canReparent: boolean; canEditor: boolean; onMove: () => void; onSelect: (id: number) => void;
}) {
  const { t, locale } = useI18n();
  const by = new Map(chart.positions.map((n) => [n.id, n]));
  const person = (id: number | null) => (id === null ? null : chart.people[String(id)] ?? null);
  const parent = node.parent_id !== null ? by.get(node.parent_id) ?? null : null;
  const reports = chart.positions.filter((n) => n.parent_id === node.id);
  const dept = chart.departments.find((d) => d.id === node.department_id);
  const primary = person(node.primary_id), acting = person(node.acting_id);
  const [showHolders, setShowHolders] = useState(true);
  const [resp, setResp] = useState<{ id: number; list: OrgResponsibility[] | null; failed: boolean } | null>(null);
  const holder = person(node.effective_holder_id);
  useEffect(() => {
    let live = true;
    if (!holder) return;
    orgCall("GET", `/api/organization/people/${holder.id}`).then((r) => {
      if (!live) return;
      const d = (r.data as { data?: { responsibilities?: OrgResponsibility[] } } | null)?.data;
      setResp({ id: holder.id, list: r.ok && Array.isArray(d?.responsibilities) ? d!.responsibilities! : null, failed: !r.ok });
    });
    return () => { live = false; };
  }, [holder]);
  const respFor = holder && resp && resp.id === holder.id ? resp : null;
  return (
    <div className="space-y-3" data-testid="org-panel" data-position-id={node.id}>
      <div>
        <h2 className="text-base font-bold text-foreground" data-testid="org-panel-title" dir="auto">{title(node)}</h2>
        <p className="text-xs text-foreground-muted">{node.code}{dept ? ` · ${dept.name}` : ""}</p>
        {node.kind === "position" ? <OccupancySummary type={node.occupancy_type} capacity={node.capacity} headcount={node.headcount} testId="org-panel-occupancy" /> : null}
      </div>
      {node.kind === "body" ? <p className="text-sm text-foreground-muted">{t("org.panel.body")}</p> : node.vacant ? <p className="rounded-lg bg-danger-surface px-3 py-2 text-sm font-semibold text-danger" data-testid="org-panel-vacant">{t("org.panel.vacant")}</p> : null}
      {node.kind === "position" && node.vacant ? (
        node.available_from
          ? <p className="rounded-lg border border-border bg-surface-muted px-3 py-2 text-sm text-foreground" data-testid="org-panel-available-from">{t("org.panel.availableFrom", { date: formatDate(locale, node.available_from) })}</p>
          : <p className="text-sm text-foreground-muted" data-testid="org-panel-available-now">{t("org.panel.availableNow")}</p>
      ) : null}
      {node.occupancy_type === "multiple" ? (
        <div data-testid="org-panel-holders">
          <button type="button" data-testid="org-panel-holders-toggle" aria-expanded={showHolders} onClick={() => setShowHolders((v) => !v)} className="mb-1 flex w-full items-center justify-between text-xs font-semibold uppercase text-foreground-muted">
            <span>{t("org.type.primary")} · {node.capacity ? t("org.occ.headcountCap", { count: node.headcount ?? 0, cap: node.capacity }) : t("org.occ.headcount", { count: node.headcount ?? 0 })}</span>
            <span>{showHolders ? "−" : "+"}</span>
          </button>
          <p className="mb-1 text-xs text-foreground-muted" data-testid="org-panel-capacity">{node.capacity ? ((node.headcount ?? 0) >= node.capacity ? t("org.occ.full") : t("org.occ.remaining", { count: node.capacity - (node.headcount ?? 0) })) : t("org.occ.multipleHelp")}</p>
          {showHolders ? <ul className="space-y-1">{(node.primary_ids ?? []).map((id) => { const pp = person(id); return pp ? <li key={id} data-testid={`org-holder-${id}`}><PersonChip p={pp} size={30} /></li> : null; })}</ul> : null}
        </div>
      ) : primary ? <div><p className="mb-1 text-xs font-semibold uppercase text-foreground-muted">{t("org.type.primary")}</p><PersonChip p={primary} size={36} /></div> : null}
      {acting ? <div><p className="mb-1 text-xs font-semibold uppercase text-foreground-muted">{t("org.type.acting")}</p><PersonChip p={acting} size={36} /></div> : null}
      {node.deputy_ids.length > 0 ? (
        <div><p className="mb-1 text-xs font-semibold uppercase text-foreground-muted">{t("org.type.deputy")}</p>
          <ul className="space-y-1">{node.deputy_ids.map((id) => { const p = person(id); return p ? <li key={id}><PersonChip p={p} size={28} sub={false} /></li> : null; })}</ul></div>
      ) : null}
      <div>
        <p className="text-xs font-semibold uppercase text-foreground-muted">{t("org.panel.reportsTo")}</p>
        {parent ? <button type="button" data-testid="org-panel-parent" onClick={() => onSelect(parent.id)} className="text-sm text-brand-primary underline dark:text-brand-accent">{title(parent)}</button> : <p className="text-sm text-foreground-muted">{t("org.reparent.topLevel")}</p>}
      </div>
      <div>
        <p className="text-xs font-semibold uppercase text-foreground-muted">{t("org.panel.directReports")} ({reports.length})</p>
        <ul className="mt-1 max-h-40 space-y-1 overflow-auto">{reports.map((r) => <li key={r.id}><button type="button" onClick={() => onSelect(r.id)} className="text-sm text-brand-primary underline dark:text-brand-accent">{title(r)}</button></li>)}</ul>
      </div>
      {holder ? (
        <div data-testid="org-panel-responsibilities">
          <p className="text-xs font-semibold uppercase text-foreground-muted">{t("org.panel.holderResponsibilities")}</p>
          {respFor === null ? <p className="text-sm text-foreground-muted">{t("org.panel.loading")}</p> : respFor.list === null ? <p className="text-sm text-danger">{t("org.panel.loadFailed")}</p> :
            <ul className="mt-1 space-y-0.5 text-sm text-foreground">{respFor.list.map((r) => <li key={r.assignment_id}>{positionLabel(r.position, locale)} · {t(`org.type.${r.type}`)}</li>)}</ul>}
        </div>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {canReparent && node.status === "active" ? <Button type="button" variant="ghost" className="h-9 px-3" data-testid="org-panel-move" onClick={onMove}>{t("org.panel.changeReporting")}</Button> : null}
        <PanelManage node={node} chart={chart} canPositions={canPositions} canAssign={canAssign} canHistory={canHistory} onChanged={onChanged} />
        {canEditor ? <Link href={`/organizational-positions?focus=${node.id}`} data-testid="org-panel-edit" className="inline-flex h-9 items-center rounded-lg border border-border bg-surface px-3 text-sm font-semibold text-foreground hover:bg-surface-muted">{t("org.panel.openInEditor")}</Link> : null}
      </div>
    </div>
  );
}

/** Large charts open readable: below two levels every branch starts collapsed (one click or Expand all reveals it). */
function initialCollapsed(positions: { id: number; parent_id: number | null; status: string }[]): Set<number> {
  const active = positions.filter((p) => p.status === "active");
  if (active.length <= 40) return new Set();
  const byId = new Map(active.map((p) => [p.id, p]));
  const hasChild = new Set(active.filter((p) => p.parent_id !== null).map((p) => p.parent_id as number));
  const depth = (id: number): number => { let d = 0; let cur = byId.get(id); while (cur && cur.parent_id !== null && byId.has(cur.parent_id) && d < 50) { d++; cur = byId.get(cur.parent_id); } return d; };
  return new Set(active.filter((p) => hasChild.has(p.id) && depth(p.id) >= 2).map((p) => p.id));
}

/** Manage actions inside the chart panel: the same forms and the same API as the structured editor (one authoritative backend). */
function PanelManage({ node, chart, canPositions, canAssign, canHistory, onChanged }: { node: OrgNode; chart: OrgChart; canPositions: boolean; canAssign: boolean; canHistory: boolean; onChanged: (m: string) => void }) {
  const { t } = useI18n();
  const router = useRouter();
  const [dlg, setDlg] = useState<{ kind: "child" } | { kind: "edit" | "assign" | "archive" | "restore" | "delete" | "details"; row: OrgPositionRow } | { kind: "end" | "placement"; a: OrgAssignmentRow; row: OrgPositionRow } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!canPositions && !canAssign && !canHistory) return null;
  const open = async (kind: "edit" | "assign" | "archive" | "restore" | "delete" | "details") => {
    setBusy(true); setFailed(false);
    const r = await orgCall("GET", `/api/organization/positions/${node.id}`);
    setBusy(false);
    const d = (r.data as { data?: OrgPositionRow } | null)?.data;
    if (r.ok && d && typeof d.id === "number") setDlg({ kind, row: d }); else setFailed(true);
  };
  const done = (m: string) => { setDlg(null); onChanged(m); router.refresh(); };
  const managePerms = { positions: canPositions, assignments: canAssign, reporting: false, history: canHistory };
  return (
    <div className="mt-3 flex flex-wrap gap-2" data-testid="org-panel-manage">
      {canPositions ? <Button type="button" variant="ghost" className="h-9 px-3" data-testid="org-panel-add-child" onClick={() => setDlg({ kind: "child" })}>{t("org.panel.addChild")}</Button> : null}
      {canPositions ? <Button type="button" variant="ghost" className="h-9 px-3" data-testid="org-panel-edit-position" loading={busy} onClick={() => open("edit")}>{t("org.positions.edit")}</Button> : null}
      {canAssign && node.kind === "position" ? <Button type="button" variant="ghost" className="h-9 px-3" data-testid="org-panel-assign" loading={busy} onClick={() => open("assign")}>{t("org.positions.assign")}</Button> : null}
      {canAssign && node.kind === "position" && node.status === "active" ? <Button type="button" variant="ghost" className="h-9 px-3" data-testid="org-panel-correct" loading={busy} onClick={() => open("details")}>{t("org.correction.panelCorrect")}</Button> : null}
      {canAssign || canHistory ? <Button type="button" variant="ghost" className="h-9 px-3" data-testid="org-panel-assignments" loading={busy} onClick={() => open("details")}>{t("org.panel.assignments")}</Button> : null}
      {canPositions && node.status === "active" ? <Button type="button" variant="ghost" className="h-9 px-3" data-testid="org-panel-archive" loading={busy} onClick={() => open("archive")}>{t("org.positions.archive")}</Button> : null}
      {canPositions && node.status === "archived" ? <Button type="button" variant="ghost" className="h-9 px-3" data-testid="org-panel-restore" loading={busy} onClick={() => open("restore")}>{t("org.positions.restore")}</Button> : null}
      {canPositions ? <Button type="button" variant="ghost" className="h-9 px-3" data-testid="org-panel-delete" loading={busy} onClick={() => open("delete")}>{t("org.positions.delete")}</Button> : null}
      {failed ? <p className="w-full text-xs text-danger" role="alert" data-testid="org-panel-manage-error">{t("forms.unavailable")}</p> : null}
      {dlg?.kind === "child" ? <PositionForm dlg={{ kind: "create" }} chart={chart} perms={managePerms} presetParent={node.id} onClose={() => setDlg(null)} onDone={done} /> : null}
      {dlg?.kind === "edit" ? <PositionForm dlg={{ kind: "edit", row: dlg.row }} chart={chart} perms={managePerms} onClose={() => setDlg(null)} onDone={done} /> : null}
      {dlg?.kind === "assign" ? <AssignForm row={dlg.row} onClose={() => setDlg(null)} onDone={done} canEditOccupancy={canPositions} onEditOccupancy={() => setDlg({ kind: "edit", row: dlg.row })} /> : null}
      {dlg?.kind === "details" ? <Details row={dlg.row} perms={managePerms} onClose={() => setDlg(null)} onEnd={(a) => setDlg({ kind: "end", a, row: dlg.row })} onPlace={(a) => setDlg({ kind: "placement", a, row: dlg.row })} onDone={done} /> : null}
      {dlg?.kind === "end" || dlg?.kind === "placement" ? <AssignmentAction dlg={{ kind: dlg.kind, a: dlg.a }} onClose={() => setDlg(null)} onDone={done} /> : null}
      {dlg?.kind === "archive" || dlg?.kind === "restore" ? <ReasonAction kind={dlg.kind} row={dlg.row} departments={chart.departments} onClose={() => setDlg(null)} onDone={done} /> : null}
      {dlg?.kind === "delete" ? <RemovePosition row={dlg.row} chart={chart} onClose={() => setDlg(null)} onDone={done} /> : null}
    </div>
  );
}
