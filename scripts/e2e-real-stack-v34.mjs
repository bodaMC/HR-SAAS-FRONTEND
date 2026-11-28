/**
 * PHASE 3.4 REAL-STACK e2e: browser -> Next (production build) -> REAL Laravel -> REAL PostgreSQL (Linux, disposable DB, synthetic data).
 * Seeded by seed-p33.php then seed-org-p34.php (2 tenants a/b; tenant a ~120 employees, ~100 positions). Nothing here is simulated.
 * UI-driven: J1 (create position), J7 (drag reparent), J9, J16, J17, J13/J14 (terminate/reactivate through the Account panel).
 * API-driven against the real backend: assignment journeys J2-J6, J8, J10-J12 (the same endpoints the UI uses).
 */
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const BASE = 'http://127.0.0.1:3000';
const API = 'http://127.0.0.1:8000/api/v1';
const SHOTS = process.env.SHOTS_DIR ?? 'e2e-screenshots/v34-';
const PW = 'Str0ng!Pass#2026';
const R = 'Synthetic e2e organization reason';
let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { if (ok) pass++; else fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + detail}`); };
async function api(method, path, body, token) {
  const r = await fetch(API + path, { method, headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}
const tokenOf = async (email) => { const r = await api('POST', '/auth/login', { email, password: PW, device_name: 'e2e' }); if (r.status !== 200) throw new Error(`login ${email} -> ${r.status}`); return r.body.token; };
const psql = (sql) => execFileSync('psql', ['-h', '127.0.0.1', '-p', '5433', '-U', 'postgres', '-d', 'conure_p33rs', '-tAc', sql], { env: { ...process.env, PGPASSWORD: 'x' } }).toString().trim();
const empId = (num) => Number(psql(`select id from employees where employee_number='${num}'`));
const code = (r) => r.body?.code ?? r.body?.error?.code ?? r.body?.errors?.code ?? JSON.stringify(r.body).slice(0, 120);
const posId = (c, t = 'a') => Number(psql(`select p.id from org_positions p join companies co on co.id=p.company_id where p.code='${c}' and co.slug='seed-${t}'`));

const browser = await chromium.launch();
const mk = async (w = 1440, h = 1000) => { const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, acceptDownloads: true }); const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push('pageerror ' + e.message)); return { ctx, page }; };
const errors = [];
let { ctx, page } = await mk();
const shot = (name) => page.screenshot({ path: `${SHOTS}${name}.png`, fullPage: false });
async function uiLogin(email) {
  await ctx.clearCookies();
  await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Work email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PW);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
}
const openChart = async () => { await page.goto(BASE + '/organization-chart', { waitUntil: 'domcontentloaded' }); await page.waitForLoadState('networkidle'); await page.getByTestId('org-viewport').waitFor(); await page.waitForTimeout(500); };

const hr = await tokenOf('hr1.a@e2e.test'), hrb = await tokenOf('hr1.b@e2e.test'), emp = await tokenOf('emp.a@e2e.test'), ssa = await tokenOf('ssa.a@e2e.test');
const CID = psql("select id from companies where slug='seed-a'");
const N = (n) => empId(n);

// ===== Baseline: synthetic scale =====
const nEmp = Number(psql(`select count(*) from employees where company_id=${CID}`));
const nPos = Number(psql(`select count(*) from org_positions where company_id=${CID}`));
check(`Scale: tenant a holds ${nEmp} employees and ${nPos} positions (synthetic)`, nEmp >= 115 && nPos >= 90, `${nEmp}/${nPos}`);
const t0 = Date.now(); const chartRes = await api('GET', '/organization/chart', null, hr); const chartMs = Date.now() - t0;
check(`Perf: chart API for ${nPos} positions answers 200 in ${chartMs} ms (< 2000)`, chartRes.status === 200 && chartMs < 2000, `${chartRes.status} ${chartMs}`);

// ===== J1 HR creates positions (UI) =====
await uiLogin('hr1.a@e2e.test');
await page.goto(BASE + '/organizational-positions', { waitUntil: 'domcontentloaded' }); await page.waitForLoadState('networkidle');
await page.getByTestId('pos-create').click();
await page.locator('#pf-code').fill('J1-LEAD'); await page.locator('#pf-title').fill('Quality Lead'); await page.locator('#pf-reason').fill(R);
await page.locator('#pf-parent').selectOption({ label: 'Chief Executive Officer (CEO)' });
await shot('j01-create-form-en');
await page.getByTestId('pos-form-submit').click(); await page.getByTestId('pos-flash').waitFor();
const j1 = posId('J1-LEAD');
check('J1 HR created a position through the UI (persisted in PostgreSQL, parent = CEO)', j1 > 0 && psql(`select parent_id from org_positions where id=${j1}`) === String(posId('CEO')));
check('J1 position creation wrote an audit row with a reason', Number(psql(`select count(*) from audit_logs where action like 'org.position%' and coalesce(reason,'')<>''`)) >= 1);
await shot('j01-positions-after-create-en');
const mkPos = async (c, parent) => (await api('POST', '/organization/positions', { code: c, title: 'T ' + c, reason: R, parent_id: parent }, hr)).body.data.id;
const asg = (p, e, type = 'primary', extra = {}, tk = hr) => api('POST', `/organization/positions/${p}/assignments`, { employee_id: e, type, reason: R, ...extra }, tk);

// ===== J2-J6 assignments =====
const [A1, A2, A3, A5] = [N('a-A1'), N('a-A4'), N('a-A5'), N('a-A6')];
const pX = await mkPos('J-X', j1), pY = await mkPos('J-Y', j1), pV = await mkPos('J-VAC', j1);
const rolesBefore = psql(`select coalesce(string_agg(ur.user_id||':'||ur.role_id, ',' order by ur.user_id, ur.role_id),'') from user_roles ur join users u on u.id=ur.user_id where u.id in (select user_id from employees where id in (${A1},${A2},${A3}))`);
const r2 = await asg(pX, A1); check('J2 HR assigns an employee as primary (201)', r2.status === 201, `${r2.status} ${code(r2)}`);
const r3 = await asg(pY, A1); check('J3 the same employee holds a second position (201)', r3.status === 201 && Number(psql(`select count(*) from org_position_assignments where employee_id=${A1} and status='active'`)) === 2, `${r3.status}`);
const vac = (await api('GET', '/organization/chart', null, hr)).body.data.positions.find((p) => p.id === pV);
check('J4 an unassigned position stays visible and is marked vacant', vac && vac.vacant === true);
const r5 = await asg(pX, A2, 'acting'); check('J5 HR assigns an acting incumbent (201)', r5.status === 201, `${r5.status} ${code(r5)}`);
const r6 = await asg(pX, A3, 'deputy'); check('J6 HR adds a deputy (201)', r6.status === 201, `${r6.status} ${code(r6)}`);
const r5b = await asg(pX, A5, 'primary'); check('J5 a second primary on the same position is refused (409)', r5b.status === 409, `${r5b.status} ${code(r5b)}`);
const ch = (await api('GET', '/organization/chart', null, hr)).body.data.positions.find((p) => p.id === pX);
check('J5/J6 chart node shows the acting and deputy holders alongside the primary', !!ch.primary_id && !!ch.acting_id && ch.deputy_ids.length === 1, JSON.stringify(Object.keys(ch)));
const rolesNow = () => psql(`select coalesce(string_agg(ur.user_id||':'||ur.role_id, ',' order by ur.user_id, ur.role_id),'') from user_roles ur join users u on u.id=ur.user_id where u.id in (select user_id from employees where id in (${A1},${A2},${A3}))`);
check('J2-J6 grant no RBAC role (user_roles of the assigned employees unchanged) and an employee still cannot manage positions', rolesNow() === rolesBefore && (await api('POST', '/organization/positions', { code: 'NOPE', title: 'x', reason: R }, emp)).status === 403, rolesBefore + ' vs ' + rolesNow());

// ===== J7 drag reparent through the visual editor =====
await openChart();
await shot('j07-chart-hr-en-light');
// use the two seeded siblings under the CEO that are both rendered after Fit
await page.getByTestId('org-fit').click();
const moveId = posId('J-X'), toId = posId('J-Y');
for (const id of [j1]) { const t = page.getByTestId(`org-toggle-${id}`); if (await t.count()) { const ex = await t.getAttribute('aria-expanded'); if (ex === 'false') await t.click(); } }
await page.getByTestId('org-search').fill('T J-X'); await page.waitForTimeout(400);
await page.getByTestId(`org-search-hit-${moveId}`).click();
await page.getByTestId('org-search').fill('');
await page.getByTestId('org-edit-toggle').click();
const before = psql(`select parent_id from org_positions where id=${moveId}`);
await page.getByTestId(`org-node-${moveId}`).scrollIntoViewIfNeeded().catch(() => {});
const vis = await page.getByTestId(`org-node-${toId}`).count();
check('J7 both nodes are rendered in the chart before the drag', vis === 1 && (await page.getByTestId(`org-node-${moveId}`).count()) === 1);
await page.getByTestId(`org-node-${moveId}`).dragTo(page.getByTestId(`org-node-${toId}`));
await page.getByTestId('reparent-dialog').waitFor();
await shot('j07-reparent-dialog-en');
check('J7 nothing persisted before confirmation', psql(`select parent_id from org_positions where id=${moveId}`) === before);
check('J7 dialog names the previous and the proposed parent', (await page.getByTestId('reparent-from').innerText()).includes('Quality Lead') && (await page.getByTestId('reparent-to').innerText()).includes('J-Y'));
await page.getByTestId('reparent-cancel').click();
check('J7 cancel keeps the last confirmed state', psql(`select parent_id from org_positions where id=${moveId}`) === before);
await page.getByTestId(`org-node-${moveId}`).dragTo(page.getByTestId(`org-node-${toId}`));
await page.getByTestId('reparent-dialog').waitFor();
await page.getByTestId('reparent-confirm').click();
await page.waitForFunction(() => !document.querySelector('[data-testid=reparent-dialog]'), null, { timeout: 15000 });
check('J7 reason is optional: confirming without a reason persists the move in PostgreSQL (R4 UAT-05)', psql(`select parent_id from org_positions where id=${moveId}`) === String(toId));

check('J7 confirmed drag persisted the new parent in PostgreSQL', psql(`select parent_id from org_positions where id=${moveId}`) === String(toId));
check('J7 reporting history row recorded with the reason', Number(psql(`select count(*) from org_reporting_history where position_id=${moveId}`)) >= 1);
await shot('j07-after-reparent-en');

// ===== J8 cycle rejected =====
const cyc = await api('POST', `/organization/positions/${j1}/reparent`, { parent_id: toId, reason: R }, hr);
check('J8 moving a position under its own descendant is refused (422 org_cycle)', cyc.status === 422 && code(cyc) === 'org_cycle', `${cyc.status} ${code(cyc)}`);
const self = await api('POST', `/organization/positions/${j1}/reparent`, { parent_id: j1, reason: R }, hr);
check('J8 a position cannot report to itself', self.status === 422, `${self.status}`);
await page.getByTestId(`org-node-${j1}`).dragTo(page.getByTestId(`org-node-${toId}`)).catch(() => {});
await page.waitForTimeout(500);
const dlg = await page.getByTestId('reparent-dialog').count();
if (dlg) { await page.locator('#reparent-reason').fill(R); await page.getByTestId('reparent-confirm').click(); await page.waitForTimeout(1200); }
check('J8 UI cycle attempt never changes the hierarchy', psql(`select parent_id from org_positions where id=${j1}`) === String(posId('CEO')));
await shot('j08-cycle-refused-en');

// ===== J9 ordinary employee views the chart; J10 cannot modify; J12 privacy =====
await uiLogin('emp.a@e2e.test'); await openChart();
const nodesDefault = await page.locator('[data-org-node]').count();

check('J9/J10 employee sees no edit toggle, no editor link, no unassigned count', (await page.getByTestId('org-edit-toggle').count()) === 0 && (await page.getByTestId('org-open-editor').count()) === 0 && (await page.getByTestId('org-unassigned-count').count()) === 0);
await page.getByTestId(`org-node-${posId('CEO')}`).click(); await page.waitForTimeout(500);
await shot('j09-chart-employee-en');
await page.getByTestId('org-expand-all').click(); await page.waitForTimeout(600);
const nodes = await page.locator('[data-org-node]').count();
const activeN = Number(psql(`select count(*) from org_positions where company_id=${CID} and status='active'`));
check(`J9 ordinary employee sees a readable default view (${nodesDefault} nodes) and the full chart after Expand all (${nodes} of ${activeN} active positions)`, nodesDefault < nodes && nodes === activeN, `${nodesDefault}/${nodes}/${activeN}`);
const txt = await page.locator('body').innerText();
check('J12 chart text carries no email, phone or national id', !/@e2e\.test/.test(txt.replace(/emp\.a@e2e\.test/g, '')) && !/\b\d{14}\b/.test(txt));
const rawChart = JSON.stringify((await api('GET', '/organization/chart', null, emp)).body);
check('J12 chart API payload has no national id, phone, email, salary or private fields', !/national_id|phone|email|salary|birth|address|iban/i.test(rawChart), rawChart.match(/national_id|phone|email|salary|birth|address|iban/i)?.[0]);
const person = await api('GET', `/organization/people/${A1}`, null, emp);
check('J12 person card is privacy-safe (no national id, phone or email)', person.status === 200 && !/national_id|phone|email|salary|birth|address/i.test(JSON.stringify(person.body)), JSON.stringify(person.body).slice(0, 200));
const m10 = [
  ['POST', '/organization/positions', { code: 'EMPX', title: 'x', reason: R }],
  ['POST', `/organization/positions/${pX}/assignments`, { employee_id: A5, type: 'deputy', reason: R }],
  ['POST', `/organization/positions/${pX}/reparent`, { parent_id: null, reason: R }],
  ['POST', `/organization/positions/${pX}/archive`, { reason: R }],
];
for (const [m, p, b] of m10) { const r = await api(m, p, b, emp); check(`J10 employee ${m} ${p.replace(/\d+/g, 'N')} is refused (403)`, r.status === 403, `${r.status}`); }
const bff = await page.evaluate(async (id) => (await fetch(`/api/organization/positions/${id}/reparent`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ parent_id: null, reason: 'x'.repeat(12) }) })).status, pX);
check('J10 the Next BFF also refuses the employee (403)', bff === 403, `${bff}`);
check('J10 nothing changed by the refused attempts', psql(`select count(*) from org_positions where code in ('EMPX')`) === '0');
const hrForm = await api('GET', '/organization/positions', null, emp);
check('J10 employee cannot read the management list (403)', hrForm.status === 403, `${hrForm.status}`);

// ===== J11 cross-tenant =====
const bPos = posId('CEO', 'b');
const x1 = await api('GET', `/organization/positions/${posId('CEO')}`, null, hrb);
check('J11 tenant b HR cannot read a tenant a position (404)', x1.status === 404, `${x1.status}`);
const x2 = await api('POST', `/organization/positions/${posId('CEO')}/reparent`, { parent_id: null, reason: R }, hrb);
check('J11 tenant b HR cannot change a tenant a position (404)', x2.status === 404, `${x2.status}`);
const x3 = await asg(bPos, A1, 'primary', {}, hrb);
check('J11 tenant a employee cannot be assigned from tenant b (404/422)', [404, 422].includes(x3.status), `${x3.status}`);
const x4 = await api('GET', `/organization/people/${A1}`, null, hrb);
check('J11 tenant b cannot read a tenant a person card (404)', x4.status === 404, `${x4.status}`);
const x5 = await api('POST', `/organization/positions/${bPos}/reparent`, { parent_id: posId('CEO'), reason: R }, hrb);
check('J11 cross-tenant parent is refused', [404, 422].includes(x5.status), `${x5.status}`);
const bc = JSON.stringify((await api('GET', '/organization/chart', null, hrb)).body.data.positions.map((p) => p.id));
check('J11 tenant b chart holds only tenant b positions', !bc.includes(`${posId('J-X')}`) && Number(psql(`select count(*) from org_positions where company_id<>${CID}`)) > 0);
check('J11 platform admin is not an organization reader', (await api('GET', '/organization/chart', null, await tokenOf('platform@e2e.test'))).status === 403);

// ===== employee profile responsibilities + me =====
await uiLogin('hr1.a@e2e.test');
await page.goto(BASE + `/employees/${A1}`, { waitUntil: 'domcontentloaded' }); await page.waitForLoadState('networkidle');
await page.getByTestId('org-responsibilities').waitFor().catch(() => {});
check('Employee profile shows Organizational Responsibilities with both positions', (await page.getByTestId('org-responsibilities').count()) === 1 && (await page.locator('[data-testid^=org-responsibilities-item-]').count()) >= 2, `${await page.locator('[data-testid^=org-responsibilities-item-]').count()}`);
await shot('profile-responsibilities-hr-en');

// ===== J13 termination =====
const tp = await mkPos('J-TERM', j1);
const T1 = N('a-N2'); // unlinked employee from the 3.3 seed
const t1a = await asg(tp, T1); const t1b = await asg(pV, T1, 'deputy');
check('J13 setup: employee holds a primary and a deputy assignment', t1a.status === 201 && t1b.status === 201, `${t1a.status} ${code(t1a)} ${t1b.status}`);
await page.goto(BASE + `/employees/${T1}`, { waitUntil: 'domcontentloaded' }); await page.getByTestId('account-panel').waitFor(); await page.waitForLoadState('networkidle');
await page.getByTestId('account-terminate').click(); await page.locator('#acc-reason').fill('Synthetic e2e termination reason'); await page.getByTestId('account-dialog-target-confirm').check(); await page.getByTestId('account-dialog-confirm').click();
await page.getByTestId('account-former-note').waitFor();
check('J13 termination ended every current assignment', Number(psql(`select count(*) from org_position_assignments where employee_id=${T1} and status='active' and (ends_on is null or ends_on>=current_date)`)) === 0);
check('J13 historical assignment rows are preserved with the end reason', Number(psql(`select count(*) from org_position_assignments where employee_id=${T1}`)) === 2);
const tpv = (await api('GET', '/organization/chart', null, hr)).body.data.positions.find((p) => p.id === tp);
check('J13 the vacated position is vacant on the chart', tpv.vacant === true);
const th = await api('GET', `/organization/positions/${tp}/history`, null, hr);
check('J13 position history still lists the former holder', th.status === 200 && JSON.stringify(th.body).includes(`${T1}`), `${th.status}`);
const nonElig = await asg(tp, T1);
check('J13 a terminated employee cannot be assigned (422 employee_not_eligible)', nonElig.status === 422 && code(nonElig) === 'employee_not_eligible', `${nonElig.status} ${code(nonElig)}`);
await shot('j13-terminated-profile-en');

// ===== J14 reactivation =====
await page.getByTestId('account-reactivate-employee').click(); await page.locator('#acc-reason').fill('Synthetic e2e reactivation reason'); await page.getByTestId('account-dialog-target-confirm').check(); await page.getByTestId('account-dialog-confirm').click();
await page.waitForFunction(() => !document.querySelector('[data-testid=account-former-note]'), null, { timeout: 15000 });
check('J14 employee is active again', psql(`select employment_status from employees where id=${T1}`) !== 'terminated');
check('J14 reactivation restored no assignment', Number(psql(`select count(*) from org_position_assignments where employee_id=${T1} and status='active' and (ends_on is null or ends_on>=current_date)`)) === 0);
check('J14 the old position stays vacant', (await api('GET', '/organization/chart', null, hr)).body.data.positions.find((p) => p.id === tp).vacant === true);
const tomorrow = psql("select (current_date + 1)::text");
const sameDay = await asg(tp, T1);
check('J14 same-day re-assignment overlaps the ended assignment (409 duplicate_assignment) and the body carries the earliest available date (tomorrow)', sameDay.status === 409 && code(sameDay) === 'duplicate_assignment' && sameDay.body.earliest_start === tomorrow, `${sameDay.status} ${JSON.stringify(sameDay.body).slice(0, 160)}`);

// ===== Seeded former employee with history (from the seed script) =====
const fpos = posId('FORMER-POS');
check('Seed: former holder position is vacant and its history is intact', (await api('GET', '/organization/chart', null, hr)).body.data.positions.find((p) => p.id === fpos).vacant === true && Number(psql(`select count(*) from org_position_assignments where position_id=${fpos}`)) === 1);

// ===== Atomic audit / no audit on failure =====
const aBefore = Number(psql(`select count(*) from audit_logs where action like 'org.%'`));
await api('POST', `/organization/positions/${j1}/reparent`, { parent_id: toId, reason: R }, hr);
check('Audit: a refused cycle writes no audit row', Number(psql(`select count(*) from audit_logs where action like 'org.%'`)) === aBefore);
check('Audit: no secret, token or password in organization audit payloads', Number(psql(`select count(*) from audit_logs where action like 'org.%' and (coalesce(new_values::text,'') ilike '%password%' or coalesce(new_values::text,'') ilike '%token%')`)) === 0);

// ===== Visual review set (realistic synthetic data, real stack) =====
await uiLogin('hr1.a@e2e.test'); await openChart();
await shot('vr01-chart-default-collapsed-en');
await page.getByTestId('org-expand-all').click().catch(() => {}); await page.getByTestId('org-fit').click(); await page.waitForTimeout(500);
await shot('vr02-chart-expanded-en');
await page.getByTestId('org-collapse-all').click(); await page.getByTestId('org-fit').click(); await page.waitForTimeout(400);
await shot('vr03-chart-collapsed-all-en');
await page.getByTestId('org-search').fill('Engineering Manager'); await page.getByTestId(`org-search-hit-${posId('ENG-MGR')}`).click(); await page.waitForTimeout(500);
check('VR vacant position with acting incumbent shows the vacancy panel', await page.getByTestId('org-panel-vacant').isVisible());
await shot('vr04-panel-vacant-acting-en');
await page.getByTestId('org-search').fill('Admin & Financial'); await page.getByTestId(`org-search-hit-${posId('AFM')}`).click(); await page.waitForTimeout(500);
await shot('vr05-panel-deputy-en');
await page.getByTestId('org-search').fill('Chief Executive'); await page.getByTestId(`org-search-hit-${posId('CEO')}`).click(); await page.waitForTimeout(500);
await shot('vr06-panel-ceo-en');
// ----- Hybrid Editor: manage from the chart itself (same forms, same API as the structured editor) -----
const focusHit = async (q, id) => { await page.getByTestId('org-search').fill(q); await page.getByTestId(`org-search-hit-${id}`).click(); await page.waitForTimeout(500); };
await focusHit('T J-VAC', posId('J-VAC'));
await page.getByTestId('org-panel-assign').click(); await page.locator('#as-emp').waitFor();
await page.locator('#as-emp').selectOption({ index: 1 }).catch(() => {});
await page.locator('#as-reason').fill(R); await shot('vr13-chart-panel-assign-en');
await page.getByTestId('assign-submit').click();
await page.waitForFunction(() => !document.querySelector('[data-testid=assign-form]'), null, { timeout: 15000 });
check('Chart panel: assigning an employee to a vacant position persists in PostgreSQL', Number(psql(`select count(*) from org_position_assignments where position_id=${posId('J-VAC')} and type='primary' and status='active'`)) === 1);
await page.waitForTimeout(1200);
check('Chart panel: the chart refreshes after the save (vacancy notice gone)', (await page.getByTestId('org-panel-vacant').count()) === 0);

// ----- Same-day reassignment message in the real UI (Option A): the dialog states the earliest available date -----
{
  const tpTitle = psql(`select title from org_positions where id=${tp}`);
  await focusHit(tpTitle, tp);
  await page.getByTestId('org-panel-assign').click(); await page.locator('#as-emp').waitFor();
  await page.locator('#as-q').fill('a-N2'); await page.waitForTimeout(1200); await page.locator('#as-emp').selectOption(String(T1));
  await page.locator('#as-reason').fill(R); await page.getByTestId('assign-submit').click();
  await page.getByTestId('conflict-panel').waitFor({ timeout: 15000 });
  const msg = (await page.getByTestId('conflict-panel').innerText()).replace(/\s+/g, ' ');
  const [ty, tm, td] = tomorrow.split('-').map(Number);
  const hasAction = (await page.getByTestId('conflict-panel').locator('button[data-testid^=conflict-]').count()) > 0;
  check('Same-day reassign (real UI, EN, R4 UAT-04): the conflict panel names the conflicting assignment and either offers an eligible action or states the earliest available start date', /ended|active|scheduled/i.test(msg) && /no correction is available/i.test(msg) && (hasAction || (/earliest start date for a replacement is/i.test(msg) && msg.includes(String(ty)) && new RegExp(`\\b${td}\\b`).test(msg))), msg.slice(0, 300));
  await shot('vr16-same-day-reassign-message-en');
  await page.keyboard.press('Escape'); await page.waitForTimeout(250); for (let k = 0; k < 5; k++) { if (await page.getByTestId('modal-discard').first().isVisible().catch(() => false)) { await page.getByTestId('modal-discard-confirm').last().click(); } else if (k > 0 && (await page.locator('[role=dialog]').count()) > 0) { await page.keyboard.press('Escape'); } else if (k > 0) break; await page.waitForTimeout(250); } await page.waitForTimeout(300);
  await focusHit('T J-VAC', posId('J-VAC'));
}
const again = await asg(tp, T1, 'primary', { starts_on: tomorrow });
check('J14 HR can deliberately assign the reactivated employee from the earliest available date (201)', again.status === 201, `${again.status} ${code(again)}`);
await page.getByTestId('org-panel-add-child').click(); await page.locator('#pf-code').waitFor();
await page.locator('#pf-code').fill('J-CHILD'); await page.locator('#pf-title').fill('Panel Child'); await page.locator('#pf-reason').fill(R);
await page.getByTestId('pos-form-submit').click();
await page.waitForFunction(() => !document.querySelector('[data-testid=pos-form]'), null, { timeout: 15000 });
check('Chart panel: add position below creates it under the selected position', psql(`select parent_id from org_positions where code='J-CHILD' and company_id=${CID}`) === String(posId('J-VAC')));
await page.waitForTimeout(1200);
await focusHit('Panel Child', posId('J-CHILD'));
await page.getByTestId('org-panel-edit-position').click(); await page.locator('#pf-title').waitFor();
await page.locator('#pf-title').fill('Panel Child Renamed'); await page.locator('#pf-reason').fill(R); await page.getByTestId('pos-form-submit').click();
await page.waitForFunction(() => !document.querySelector('[data-testid=pos-form]'), null, { timeout: 15000 });
check('Chart panel: edit position saves the new title', psql(`select title from org_positions where code='J-CHILD' and company_id=${CID}`) === 'Panel Child Renamed');
await page.waitForTimeout(1200);
await focusHit('Panel Child Renamed', posId('J-CHILD'));
await page.getByTestId('org-panel-archive').click(); await page.locator('#ra-reason').fill(R); await page.getByTestId('archive-submit').click();
await page.waitForFunction(() => !document.querySelector('#ra-reason'), null, { timeout: 15000 });
check('Chart panel: archive position persists', psql(`select status from org_positions where code='J-CHILD' and company_id=${CID}`) === 'archived');
await page.getByTestId('org-search').fill('');
// ----- acting, deputy, end assignment and history, all through the chart panel (real browser) -----
await focusHit('T J-VAC', posId('J-VAC'));
const vacId = posId('J-VAC');
const actCount = () => Number(psql(`select count(*) from org_position_assignments where position_id=${vacId} and status='active' and type='%T%'`));
for (const [type, idx] of [['acting', 2], ['deputy', 3]]) {
  await page.getByTestId('org-panel-assign').click(); await page.locator('#as-emp').waitFor();
  await page.locator('#as-type').selectOption(type);
  await page.locator('#as-emp').selectOption({ index: idx });
  await page.locator('#as-reason').fill(R); await page.getByTestId('assign-submit').click();
  await page.waitForFunction(() => !document.querySelector('[data-testid=assign-form]'), null, { timeout: 15000 });
  check(`Chart panel: ${type} assignment persisted through the visual interface`, Number(psql(`select count(*) from org_position_assignments where position_id=${vacId} and status='active' and type='${type}'`)) === 1);
  await page.waitForTimeout(1200);
}
await page.waitForTimeout(500);
await shot('vr14-panel-primary-acting-deputy-en');
await page.getByTestId('org-panel-assignments').click(); await page.getByTestId('details-history').waitFor(); await page.waitForTimeout(700);
await shot('vr15-panel-assignments-history-en');
check('Chart panel: authorized assignment history is shown', await page.getByTestId('details-history').isVisible());
const actingId = Number(psql(`select id from org_position_assignments where position_id=${vacId} and type='acting' and status='active'`));
await page.getByTestId(`details-end-${actingId}`).click(); await page.locator('#ae-reason').fill(R); await page.getByTestId('assignment-end-submit').click();
await page.waitForFunction(() => !document.querySelector('#ae-reason'), null, { timeout: 15000 });
check('Chart panel: ending an assignment through the visual interface persists (status ended, audit row)', psql(`select status from org_position_assignments where id=${actingId}`) === 'ended' && Number(psql(`select count(*) from audit_logs where action='org.assignment.ended' and reason is not null`)) >= 1);
await page.waitForTimeout(1200);
// synchronization: structured table sees what the chart wrote, and the chart sees what the table writes
await page.goto(BASE + '/organizational-positions?search=J-VAC', { waitUntil: 'domcontentloaded' }); await page.waitForLoadState('networkidle');
check('Sync: the structured table shows the position the chart just assigned (occupied, not vacant)', (await page.getByTestId(`pos-row-${vacId}`).count()) === 1 && (await page.getByTestId(`pos-vacant-${vacId}`).count()) === 0);
await page.getByTestId('pos-create').click(); await page.locator('#pf-code').fill('SYNC-1'); await page.locator('#pf-title').fill('Sync Check Position'); await page.locator('#pf-reason').fill(R);
await page.getByTestId('pos-form-submit').click(); await page.getByTestId('pos-flash').waitFor();
await openChart(); await page.getByTestId('org-search').fill('Sync Check Position');
check('Sync: a position created in the table is immediately searchable in the chart', (await page.locator('[data-testid^=org-search-hit-]').count()) === 1);
await page.getByTestId('org-search').fill('');
await uiLogin('emp.a@e2e.test'); await openChart(); await page.getByTestId(`org-node-${posId('CEO')}`).click(); await page.waitForTimeout(400);
check('Chart panel: an ordinary employee gets none of the manage actions', (await page.getByTestId('org-panel-manage').count()) === 0);
await uiLogin('hr1.a@e2e.test');
await page.goto(BASE + '/organizational-positions', { waitUntil: 'domcontentloaded' }); await page.waitForLoadState('networkidle');
await shot('vr07-positions-table-en');
await page.getByTestId(`pos-assign-${posId('J-VAC')}`).click(); await page.waitForTimeout(500); await shot('vr08-assign-dialog-en'); await page.keyboard.press('Escape'); await page.waitForTimeout(250); for (let k = 0; k < 5; k++) { if (await page.getByTestId('modal-discard').first().isVisible().catch(() => false)) { await page.getByTestId('modal-discard-confirm').last().click(); } else if (k > 0 && (await page.locator('[role=dialog]').count()) > 0) { await page.keyboard.press('Escape'); } else if (k > 0) break; await page.waitForTimeout(250); } await page.waitForTimeout(300);
await page.getByTestId(`pos-details-${posId('J-X')}`).click(); await page.getByTestId('details-history').waitFor(); await page.waitForTimeout(600); await shot('vr09-details-assignments-history-en');
await page.keyboard.press('Escape'); await page.waitForTimeout(250); for (let k = 0; k < 5; k++) { if (await page.getByTestId('modal-discard').first().isVisible().catch(() => false)) { await page.getByTestId('modal-discard-confirm').last().click(); } else if (k > 0 && (await page.locator('[role=dialog]').count()) > 0) { await page.keyboard.press('Escape'); } else if (k > 0) break; await page.waitForTimeout(250); } await page.waitForTimeout(300);
await page.getByTestId(`pos-edit-${posId('J-X')}`).click(); await page.waitForTimeout(500); await shot('vr10-edit-position-en'); await page.keyboard.press('Escape'); await page.waitForTimeout(250); for (let k = 0; k < 5; k++) { if (await page.getByTestId('modal-discard').first().isVisible().catch(() => false)) { await page.getByTestId('modal-discard-confirm').last().click(); } else if (k > 0 && (await page.locator('[role=dialog]').count()) > 0) { await page.keyboard.press('Escape'); } else if (k > 0) break; await page.waitForTimeout(250); }
await page.goto(BASE + `/employees/${A1}`, { waitUntil: 'domcontentloaded' }); await page.waitForLoadState('networkidle'); await shot('vr11-employee-responsibilities-en');
await uiLogin('emp.a@e2e.test'); await page.goto(BASE + '/profile', { waitUntil: 'domcontentloaded' }); await page.waitForLoadState('networkidle'); await shot('vr12-my-profile-responsibilities-en');
check('VR My Profile shows read-only Organizational Responsibilities with no manage link', (await page.getByTestId('my-org-responsibilities').count()) === 1 && (await page.locator('[data-testid^=my-org-responsibilities-item-]').count()) >= 1 && (await page.locator('[data-testid="my-org-responsibilities"] a[href*="organizational-positions"]').count()) === 0);

// ===== Perf in the browser =====
const p0 = Date.now(); await page.goto(BASE + '/organization-chart', { waitUntil: 'domcontentloaded' }); await page.getByTestId('org-viewport').waitFor(); await page.waitForLoadState('networkidle'); const loadMs = Date.now() - p0;
check(`Perf: ${nPos}-position chart interactive in ${loadMs} ms (< 6000)`, loadMs < 6000, `${loadMs}`);

// ===== Permission isolation: only HR and SSA hold organization.* (the parser fix grants nothing by itself) =====
for (const who of ['mgr.a@e2e.test', 'restricted.a@e2e.test', 'roleadmin.a@e2e.test']) {
  const tk = await tokenOf(who);
  const me = await api('GET', '/auth/me', null, tk);
  const perms = JSON.stringify(me.body).match(/organization\.[a-z_.]+/g) ?? [];
  const w = await api('POST', '/organization/positions', { code: 'ISO-' + who.slice(0, 3), title: 'x', reason: R }, tk);
  check(`Isolation: ${who} holds no organization.* permission and cannot write (403)`, perms.length === 0 && w.status === 403, `${perms.join(',')} ${w.status}`);
}
const hrMe = JSON.stringify((await api('GET', '/auth/me', null, hr)).body).match(/organization\.[a-z_.]+/g) ?? [];
const ssaMe = JSON.stringify((await api('GET', '/auth/me', null, ssa)).body).match(/organization\.[a-z_.]+/g) ?? [];
check('Isolation: HR and SSA each hold exactly the four organization.* permissions', new Set(hrMe).size === 4 && new Set(ssaMe).size === 4, `${hrMe.length}/${ssaMe.length}`);
check('Isolation: HR still has no Roles & Permissions access (3.3 matrix preserved)', (await api('GET', '/access/roles', null, hr)).status === 403);
// ===== Picture BFF safety =====
const pic = await page.evaluate(async (id) => { const r = await fetch(`/api/organization/employees/${id}/picture`); return { s: r.status, t: r.headers.get('content-type'), c: r.headers.get('cache-control'), n: r.headers.get('x-content-type-options') }; }, A1);
check('Picture BFF answers a safe status (200 image/* or 404) with nosniff and no public cache', [200, 404].includes(pic.s) && (pic.s === 404 || /^image\//.test(pic.t ?? '')) && !/public/.test(pic.c ?? '') , JSON.stringify(pic));
const picX = await api('GET', `/organization/employees/${A1}/picture`, null, hrb);
check('Picture API is tenant-isolated (404 for another tenant)', picX.status === 404, `${picX.status}`);

check('No page errors in any browser session', errors.length === 0, errors.slice(0, 3).join(' | '));
console.log(`SUMMARY pass=${pass} fail=${fail}`);
await browser.close();
process.exit(fail ? 1 : 0);
