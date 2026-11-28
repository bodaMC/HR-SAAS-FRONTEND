/**
 * SIMULATED organization endpoints for the Phase 3.4 mock suite ONLY (not Laravel, not PostgreSQL).
 * Mirrors the contract of the real endpoints closely enough to exercise the UI states: privacy-safe chart, positions list/detail/history,
 * reparent (cycle, stale parent, reason), assignments (primary/acting/deputy conflicts), end, placement, archive/restore, responsibilities.
 * Real behavior is verified only by the real-stack suite. All data is fictional.
 */
const TODAY = "2026-11-26";
const PEOPLE = [
  [1, "Mona Hassan", "Chief Executive", 1], [2, "Omar Fathy", "Finance Lead", 2], [3, "Salma Adel", "Engineering Lead", 1], [4, "Karim Nabil", "Senior Engineer", 1],
  [5, "Laila Samir", "Engineer", 1], [6, "Youssef Gaber", "Designer", 3], [7, "Hana Mostafa", "Accountant", 2], [8, "Tarek Wael", "Engineer", 1],
].map(([id, name, job, dep]) => ({ id, name, job_title: job, department: { id: dep, name: ["", "Engineering", "Finance", "Design"][dep] }, has_picture: false, picture_version: null }));
const DEPTS = [{ id: 1, name: "Engineering" }, { id: 2, name: "Finance" }, { id: 3, name: "Design" }];

export function createOrgStore() {
  let pid = 10, aid = 10;
  const P = (id, code, title, parent_id, department_id = null, kind = "position", extra = {}) => ({ id, code, title, title_en: title, title_ar: extra.ar ?? null, description: null, kind, classification: null, status: "active", department_id, parent_id, display_order: id, ...extra });
  const positions = [
    P(1, "BOARD", "Board of Directors", null, null, "body", { ar: "مجلس الإدارة" }),
    P(2, "CEO", "Chief Executive Officer", 1, null, "position", { ar: "الرئيس التنفيذي" }),
    P(3, "AFM", "Admin & Financial Manager", 2, 2),
    P(4, "ENG", "Engineering Manager", 2, 1),
    P(5, "TL1", "Team Leader Structures", 4, 1),
    P(6, "TL2", "Team Leader MEP", 4, 1),
    P(7, "ENG1", "Structural Engineer", 5, 1),
    P(8, "ACC", "Accountant", 3, 2),
  ];
  const A = (id, position_id, employee_id, type, extra = {}) => ({ id, position_id, employee_id, type, status: "active", starts_on: "2026-01-01", ends_on: null, is_primary_placement: type !== "deputy", reason: "Initial synthetic setup", end_cause: null, end_reason: null, ...extra });
  const assignments = [A(1, 2, 1, "primary"), A(2, 3, 2, "primary"), A(3, 4, 1, "acting", { is_primary_placement: false }), A(4, 5, 4, "primary"), A(5, 7, 5, "primary"), A(6, 8, 7, "primary"), A(7, 3, 8, "deputy")];
  const history = [];
  return { positions, assignments, history, nextP: () => ++pid, nextA: () => ++aid };
}

export function orgHandler(req, res, url, token, ctx) {
  const { send, readBody, can, isKnownToken, DEMO, org } = ctx;
  const path = url.pathname;
  const isOrg = path.startsWith("/api/v1/organization/") || path === "/api/v1/me/organization" || /^\/api\/v1\/employees\/\d+\/organization$/.test(path);
  if (!isOrg) return false;
  if (!isKnownToken(token)) { send(res, 401, { message: "Unauthenticated." }); return true; }
  const deny = (status, code) => send(res, status, { message: code, code });
  if (token === DEMO.platformToken) { deny(403, "forbidden"); return true; }
  const manage = ["organization.positions.manage", "organization.assignments.manage", "organization.reporting.manage", "organization.history.view"].some((p) => can(token, p));
  const eff = (a) => a.status === "active" && a.starts_on <= TODAY && (!a.ends_on || a.ends_on >= TODAY);
  const person = (id) => PEOPLE.find((p) => p.id === id);
  const posById = (id) => org.positions.find((p) => p.id === id);
  const descendants = (id) => { const out = new Set(); const walk = (x) => { for (const c of org.positions.filter((p) => p.parent_id === x)) { if (!out.has(c.id)) { out.add(c.id); walk(c.id); } } }; walk(id); return out; };
  const row = (p) => {
    const live = org.assignments.filter((a) => a.position_id === p.id && eff(a));
    const prim = live.find((a) => a.type === "primary"), act = live.find((a) => a.type === "acting");
    const par = p.parent_id ? posById(p.parent_id) : null;
    return { id: p.id, code: p.code, title: p.title, title_en: p.title_en, title_ar: p.title_ar, description: p.description, kind: p.kind, classification: p.classification, status: p.status, display_order: p.display_order,
      department: p.department_id ? { id: p.department_id, name: DEPTS.find((d) => d.id === p.department_id)?.name ?? null } : null, parent: par ? { id: par.id, code: par.code, title: par.title } : null,
      vacant: p.kind === "position" && !prim, primary: prim ? person(prim.employee_id) : null, acting: act ? person(act.employee_id) : null, deputies: live.filter((a) => a.type === "deputy").map((a) => person(a.employee_id)) };
  };
  const arow = (a) => { const e = person(a.employee_id); const p = posById(a.position_id); return { id: a.id, type: a.type, status: a.status, starts_on: a.starts_on, ends_on: a.ends_on, is_primary_placement: a.is_primary_placement, reason: a.reason, end_cause: a.end_cause, end_reason: a.end_reason, voided_at: a.voided ? "2026-11-26T10:00:00Z" : null, replaces_assignment_id: a.replaces ?? null, scheduled: a.status === "active" && a.starts_on > TODAY, employee: e ? { id: e.id, name: e.name, terminated: false } : null, position: p ? { id: p.id, code: p.code, title: p.title } : null }; };
  const resp = (eid) => org.assignments.filter((a) => a.employee_id === eid && a.status === "active" && (!a.ends_on || a.ends_on >= TODAY)).map((a) => {
    const p = posById(a.position_id), par = p.parent_id ? posById(p.parent_id) : null;
    const h = par ? org.assignments.filter((x) => x.position_id === par.id && eff(x) && (x.type === "primary" || x.type === "acting")).sort((x) => (x.type === "acting" ? -1 : 1))[0] : null;
    return { assignment_id: a.id, type: a.type, starts_on: a.starts_on, ends_on: a.ends_on, is_primary_placement: a.is_primary_placement, scheduled: a.starts_on > TODAY, position: { id: p.id, code: p.code, title: p.title, title_en: p.title_en, title_ar: p.title_ar, status: p.status },
      reports_to: par ? { position_id: par.id, title: par.title, title_en: par.title_en, title_ar: par.title_ar, holder: h ? person(h.employee_id)?.name ?? null : null } : null };
  });
  const reasonOk = (b) => typeof b?.reason === "string" && b.reason.trim().length >= 10 && b.reason.trim().length <= 500;
  const v422 = (errors) => send(res, 422, { message: "The given data was invalid.", errors });
  const needPerm = (perm) => { if (!can(token, perm)) { deny(403, "forbidden"); return false; } return true; };
  const GET = req.method === "GET";
  let m;

  if (GET && path === "/api/v1/organization/chart") {
    if (org.failChart) { send(res, 500, { message: "simulated" }); return true; }
    const ps = org.positions.filter((p) => p.status === "active");
    const live = org.assignments.filter((a) => eff(a) && ps.some((p) => p.id === a.position_id));
    const ids = [...new Set(live.map((a) => a.employee_id))];
    const people = {};
    for (const id of ids) people[id] = { ...person(id), position_count: live.filter((a) => a.employee_id === id).length, placement_position_id: live.find((a) => a.employee_id === id && a.is_primary_placement)?.position_id ?? null };
    const heldUntil = (pid) => { const e = org.assignments.filter((a) => a.position_id === pid && a.type === "primary" && a.status === "ended" && a.ends_on && a.ends_on >= TODAY).map((a) => a.ends_on).sort().pop(); if (!e) return null; const d = new Date(e + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };
    const unassignedPeople = PEOPLE.filter((p) => !ids.includes(p.id));
    const groups = [...DEPTS.map((d) => ({ d, list: unassignedPeople.filter((p) => p.department?.id === d.id) })), { d: null, list: unassignedPeople.filter((p) => !p.department) }].filter((g) => g.list.length > 0)
      .map((g) => ({ department_id: g.d ? g.d.id : null, name: g.d ? g.d.name : null, count: g.list.length, truncated: false, people: g.list.map((p) => person(p.id)) }));
    const nodes = ps.map((p) => { const l = live.filter((a) => a.position_id === p.id); const pr = l.find((a) => a.type === "primary"), ac = l.find((a) => a.type === "acting");
      return { id: p.id, code: p.code, title: p.title, title_en: p.title_en, title_ar: p.title_ar, kind: p.kind, classification: null, status: p.status, department_id: p.department_id, parent_id: p.parent_id, display_order: p.display_order,
        vacant: p.kind === "position" && !pr, available_from: p.kind === "position" && !pr ? heldUntil(p.id) : null, primary_id: pr?.employee_id ?? null, acting_id: ac?.employee_id ?? null, deputy_ids: l.filter((a) => a.type === "deputy").map((a) => a.employee_id), effective_holder_id: ac?.employee_id ?? pr?.employee_id ?? null }; });
    send(res, 200, { data: { company: { name: "Demo Engineering Consultancy" }, generated_on: TODAY, positions: nodes, people, departments: DEPTS.map((d) => ({ ...d, member_count: PEOPLE.filter((p) => p.department.id === d.id).length })), can_manage: manage, unassigned_groups: groups, deleted_departments: [], ...(manage ? { unassigned_count: PEOPLE.filter((p) => !ids.includes(p.id)).length } : {}) } });
    return true;
  }
  if (GET && (m = path.match(/^\/api\/v1\/organization\/people\/(\d+)$/))) {
    const p = person(Number(m[1])); if (!p) { deny(404, "not_found"); return true; }
    send(res, 200, { data: { employee: p, responsibilities: resp(p.id).filter((r) => !r.scheduled) } }); return true;
  }
  if (GET && path === "/api/v1/organization/eligible-employees") {
    if (!needPerm("organization.assignments.manage")) return true;
    const q = (url.searchParams.get("q") ?? "").toLowerCase();
    send(res, 200, { data: PEOPLE.filter((p) => !q || p.name.toLowerCase().includes(q)).slice(0, 25) }); return true;
  }
  if (GET && path === "/api/v1/organization/positions") {
    if (!manage) { deny(403, "forbidden"); return true; }
    const st = url.searchParams.get("status") ?? "active", occ = url.searchParams.get("occupancy"), dep = url.searchParams.get("department_id"), q = (url.searchParams.get("search") ?? "").toLowerCase();
    let list = org.positions.filter((p) => st === "all" || p.status === st).filter((p) => !dep || String(p.department_id) === dep).filter((p) => !q || `${p.code} ${p.title} ${p.title_ar ?? ""}`.toLowerCase().includes(q)).map(row);
    if (occ === "vacant") list = list.filter((r) => r.vacant && r.kind === "position"); if (occ === "occupied") list = list.filter((r) => r.primary);
    send(res, 200, { data: list, meta: { total: list.length, last_page: 1, current_page: 1 } }); return true;
  }
  if (GET && (m = path.match(/^\/api\/v1\/organization\/positions\/(\d+)$/))) {
    if (!manage) { deny(403, "forbidden"); return true; }
    const p = posById(Number(m[1])); if (!p) { deny(404, "not_found"); return true; }
    send(res, 200, { data: { ...row(p), assignments: org.assignments.filter((a) => a.position_id === p.id && a.status === "active" && (!a.ends_on || a.ends_on >= TODAY)).map(arow), closed_assignments: org.assignments.filter((a) => a.position_id === p.id && a.status === "ended" && ["manual", "replaced"].includes(a.end_cause)).map(arow), children_count: org.positions.filter((c) => c.parent_id === p.id && c.status === "active").length, can_view_history: can(token, "organization.history.view") } }); return true;
  }
  if (GET && (m = path.match(/^\/api\/v1\/organization\/positions\/(\d+)\/history$/))) {
    if (!needPerm("organization.history.view")) return true;
    const id = Number(m[1]);
    send(res, 200, { data: { assignments: org.assignments.filter((a) => a.position_id === id).map(arow).reverse(), reporting: org.history.filter((h) => h.position_id === id).map((h) => ({ from_parent: h.from ? { id: h.from, title: posById(h.from)?.title } : null, to_parent: h.to ? { id: h.to, title: posById(h.to)?.title } : null, reason: h.reason, changed_at: h.at })).reverse() } }); return true;
  }
  if (GET && path === "/api/v1/me/organization") {
    const eid = token === DEMO.employeeToken ? 2 : 1;
    send(res, 200, { data: { responsibilities: resp(eid) } }); return true;
  }
  if (GET && (m = path.match(/^\/api\/v1\/employees\/(\d+)\/organization$/))) {
    if (!can(token, "employees.view")) { deny(403, "forbidden"); return true; }
    const out = { responsibilities: resp(Number(m[1])), can_manage: can(token, "organization.assignments.manage") };
    if (can(token, "organization.history.view")) out.history = org.assignments.filter((a) => a.employee_id === Number(m[1])).map(arow);
    send(res, 200, { data: out }); return true;
  }
  if (req.method === "POST" || req.method === "PUT") {
    readBody(req).then((b) => {
      if (org.mutationLog) org.mutationLog.push({ method: req.method, path, body: b });
      if (!reasonOk(b)) return v422({ reason: ["required"] });
      if (path === "/api/v1/organization/positions" && req.method === "POST") {
        if (!needPerm("organization.positions.manage")) return;
        if (b.parent_id != null && !needPerm("organization.reporting.manage")) return;
        if (org.positions.some((p) => p.code === b.code)) return deny(409, "code_taken");
        if (!b.code || !b.title) return v422({ [!b.code ? "code" : "title"]: ["required"] });
        const p = { id: org.nextP(), code: b.code, title: b.title, title_en: b.title_en ?? null, title_ar: b.title_ar ?? null, description: b.description ?? null, kind: b.kind ?? "position", classification: null, status: "active", department_id: b.department_id ?? null, parent_id: b.parent_id ?? null, display_order: 99 };
        org.positions.push(p); return send(res, 201, { data: row(p) });
      }
      if ((m = path.match(/^\/api\/v1\/organization\/positions\/(\d+)$/)) && req.method === "PUT") {
        if (!needPerm("organization.positions.manage")) return;
        const p = posById(Number(m[1])); if (!p) return deny(404, "not_found");
        if ("parent_id" in b) return deny(422, "use_reparent");
        Object.assign(p, Object.fromEntries(["title", "title_en", "title_ar", "description", "department_id", "kind"].filter((k) => k in b).map((k) => [k, b[k]]))); return send(res, 200, { data: row(p) });
      }
      if ((m = path.match(/^\/api\/v1\/organization\/positions\/(\d+)\/(archive|restore|reparent|assignments)$/)) && req.method === "POST") {
        const p = posById(Number(m[1])); if (!p) return deny(404, "not_found");
        if (m[2] === "archive") {
          if (!needPerm("organization.positions.manage")) return;
          if (org.positions.some((c) => c.parent_id === p.id && c.status === "active")) return deny(409, "has_active_children");
          p.status = "archived"; org.assignments.filter((a) => a.position_id === p.id && a.status === "active").forEach((a) => { a.status = "ended"; a.ends_on = TODAY; a.end_cause = "position_archived"; });
          return send(res, 200, { data: row(p) });
        }
        if (m[2] === "restore") { if (!needPerm("organization.positions.manage")) return; if (p.status !== "archived") return deny(409, "position_not_archived"); p.status = "active"; return send(res, 200, { data: row(p) }); }
        if (m[2] === "reparent") {
          if (!needPerm("organization.reporting.manage")) return;
          if (!("parent_id" in b)) return v422({ parent_id: ["required"] });
          if ("expected_parent_id" in b && (b.expected_parent_id ?? null) !== p.parent_id) return deny(409, "stale_parent");
          const np = b.parent_id; if (np === p.parent_id) return deny(422, "parent_unchanged");
          if (np != null) { const t = posById(np); if (!t) return deny(422, "parent_invalid"); if (t.status !== "active") return deny(422, "parent_archived"); if (np === p.id || descendants(p.id).has(np)) return deny(422, "org_cycle"); }
          org.history.push({ position_id: p.id, from: p.parent_id, to: np, reason: b.reason, at: TODAY }); p.parent_id = np;
          return send(res, 200, { data: row(p), branch_positions: descendants(p.id).size + 1 });
        }
        if (!needPerm("organization.assignments.manage")) return;
        if (p.status === "archived") return deny(409, "position_archived"); if (p.kind === "body") return deny(422, "body_not_assignable");
        if (!person(b.employee_id)) return deny(404, "not_found");
        const start = b.starts_on ?? TODAY, end = b.ends_on ?? null; if (end && end < start) return v422({ ends_on: ["invalid"] });
        const overl = (a) => a.status !== "cancelled" && a.starts_on <= (end ?? "9999-12-31") && (!a.ends_on || a.ends_on >= start);
        const same = org.assignments.filter((a) => a.position_id === p.id && overl(a));
        if (same.some((a) => a.employee_id === b.employee_id)) return deny(409, "duplicate_assignment");
        if (b.type === "primary" && same.some((a) => a.type === "primary")) return deny(409, "primary_conflict");
        if (b.type === "acting" && same.some((a) => a.type === "acting")) return deny(409, "acting_conflict");
        const has = org.assignments.some((a) => a.employee_id === b.employee_id && a.is_primary_placement && eff(a));
        const a = { id: org.nextA(), position_id: p.id, employee_id: b.employee_id, type: b.type, status: "active", starts_on: start, ends_on: end, is_primary_placement: b.type !== "deputy" && !has, reason: b.reason, end_cause: null, end_reason: null };
        org.assignments.push(a); return send(res, 201, { data: arow(a) });
      }
      if ((m = path.match(/^\/api\/v1\/organization\/assignments\/(\d+)\/(end|placement)$/)) && req.method === "POST") {
        if (!needPerm("organization.assignments.manage")) return;
        const a = org.assignments.find((x) => x.id === Number(m[1])); if (!a) return deny(404, "not_found"); if (a.status !== "active") return deny(409, "assignment_not_active");
        if (m[2] === "end") { a.ends_on = b.ends_on ?? TODAY; if (a.ends_on <= TODAY) a.status = "ended"; a.end_cause = "manual"; a.end_reason = b.reason; return send(res, 200, { data: arow(a) }); }
        if (a.type === "deputy") return deny(422, "placement_type_invalid");
        org.assignments.filter((x) => x.employee_id === a.employee_id).forEach((x) => { x.is_primary_placement = false; }); a.is_primary_placement = true; return send(res, 200, { data: arow(a) });
      }
      if ((m = path.match(/^\/api\/v1\/organization\/assignments\/(\d+)\/(void|reinstate|replace)$/)) && req.method === "POST") {
        // SIMULATED backend: mirrors the documented contract only; the real rules are proven on Laravel + PostgreSQL.
        if (!needPerm("organization.assignments.manage")) return;
        if (b.confirm !== true) return v422({ confirm: ["required"] });
        if (typeof b.reason !== "string" || b.reason.trim().length < 10) return v422({ reason: ["invalid"] });
        const a = org.assignments.find((x) => x.id === Number(m[1])); if (!a) return deny(404, "not_found");
        if (m[2] === "void") { if (a.status === "cancelled") return deny(409, "assignment_not_active"); a.status = "cancelled"; a.is_primary_placement = false; a.end_cause = "correction"; a.voided = true; return send(res, 200, { data: arow(a) }); }
        if (m[2] === "reinstate") { if (a.status === "active") return deny(409, "assignment_not_ended"); a.status = "active"; a.ends_on = b.ends_on ?? null; a.end_cause = null; a.voided = false; return send(res, 200, { data: arow(a) }); }
        if (a.status !== "active") return deny(409, "assignment_not_active"); if (a.employee_id === b.employee_id) return deny(422, "same_employee"); if (!person(b.employee_id)) return deny(404, "not_found");
        const eff2 = b.effective_on ?? TODAY; if (eff2 < TODAY) return v422({ effective_on: ["invalid"] });
        if (b.mode === "correction") { a.status = "cancelled"; a.is_primary_placement = false; a.end_cause = "correction"; a.voided = true; } else { const d = new Date(eff2 + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() - 1); a.ends_on = d.toISOString().slice(0, 10); a.status = "ended"; a.end_cause = "replaced"; a.is_primary_placement = false; }
        const n2 = { id: org.nextA(), position_id: a.position_id, employee_id: b.employee_id, type: a.type, status: "active", starts_on: eff2, ends_on: null, is_primary_placement: a.type !== "deputy", reason: b.reason, end_cause: null, end_reason: null, replaces: a.id };
        org.assignments.push(n2); return send(res, 201, { data: { id: n2.id, previous: arow(a), replacement: arow(n2) } });
      }
      send(res, 404, { message: "Not found." });
    });
    return true;
  }
  send(res, 404, { message: "Not found." }); return true;
}
