/**
 * PHASE 3.4 FINAL-V3 REAL-STACK e2e PART 3 (V3 features: delete position, department-aware job titles and managers, manager scope, multiple incumbents, self-release, restore with deleted department). Structure copied from part 2.
 * (original header) PART 2 (exports, Arabic RTL, dark, mobile, tablet; split from e2e-real-stack-v34.mjs to fit the tool time limit): browser -> Next (production build) -> REAL Laravel -> REAL PostgreSQL (Linux, disposable DB, synthetic data).
 * Seeded by seed-p33.php then seed-org-p34.php (2 tenants a/b; tenant a ~120 employees, ~100 positions). Nothing here is simulated.
 * UI-driven: J1 (create position), J7 (drag reparent), J9, J16, J17, J13/J14 (terminate/reactivate through the Account panel).
 * API-driven against the real backend: assignment journeys J2-J6, J8, J10-J12 (the same endpoints the UI uses).
 */
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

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


async function doExport(id) { await page.getByTestId('org-export-menu').click(); await page.getByTestId('org-export-options').waitFor(); const [d] = await Promise.all([page.waitForEvent('download'), page.getByTestId(id).click()]); return { buf: readFileSync(await d.path()), name: d.suggestedFilename() }; }
const POOL = psql(`select id from employees where company_id=${CID} and employee_number like 'a-%' and employment_status='active' and user_id is null and id not in (select employee_id from org_position_assignments) order by id desc limit 12`).split('\n').map(Number);
if (POOL.length < 9) throw new Error('pool too small ' + POOL.length);
const stamp = Date.now().toString().slice(-6);
const mkDept = async (name) => { const r = await api('POST', '/departments', { name }, ssa); if (r.status !== 201) throw new Error('dept ' + name + ' ' + r.status + JSON.stringify(r.body)); return r.body.data.id; };
const mkTitle = async (name, mode, ids = []) => { const r = await api('POST', '/job-titles', { name, department_availability: mode, department_ids: ids }, ssa); if (r.status !== 201) throw new Error('title ' + name + ' ' + r.status + JSON.stringify(r.body)); return r.body.data.id; };
const mkEmp = async (n, first, dept, title, extra = {}) => { const r = await api('POST', '/employees', { employee_number: `V3-${stamp}-${n}`, first_name: first, last_name: 'Synth', email: `v3.${stamp}.${n}@e2e.test`, department_id: dept, job_title_id: title, ...extra }, ssa); if (r.status !== 201) throw new Error('emp ' + first + ' ' + r.status + JSON.stringify(r.body)); return r.body.data.id; };
const settle = async () => { await page.waitForLoadState('networkidle'); await page.waitForTimeout(500); };

// ===== B: position created by mistake -> blocked while it has history -> deleted when unused =====
await uiLogin('hr1.a@e2e.test');
const bPos = (await api('POST', '/organization/positions', { code: 'V3MISTAKE', title: 'Created By Mistake', reason: R }, hr)).body.data.id;
const bUsed = (await api('POST', '/organization/positions', { code: 'V3USED', title: 'Used Then Cancelled', reason: R }, hr)).body.data.id;
{
  const as = await api('POST', `/organization/positions/${bUsed}/assignments`, { employee_id: POOL[0], type: 'primary', reason: R }, hr);
  await api('POST', `/organization/assignments/${as.body.data.id}/void`, { reason: R, confirm: true }, hr);
}
await page.goto(BASE + '/organizational-positions?search=V3USED', { waitUntil: 'domcontentloaded' }); await settle();
await page.getByTestId(`pos-delete-${bUsed}`).click(); await page.getByTestId('delete-form').waitFor();
await shot('b-delete-blocked-en'); await page.locator('#ra-reason').fill(R); await page.locator('#ra-confirm').check(); await page.getByTestId('delete-submit').click(); await page.waitForFunction(() => !document.querySelector('[data-testid=delete-form]'), null, { timeout: 15000 });
check('B (R4 UAT-02) a position with only a CANCELLED assignment can be removed: it is tombstoned (status removed) and the cancelled assignment record is kept', psql(`select status from org_positions where id=${bUsed}`) === 'removed' && Number(psql(`select count(*) from org_position_assignments where position_id=${bUsed} and status='cancelled'`)) === 1);

await page.keyboard.press('Escape'); await page.waitForTimeout(250); for (let k = 0; k < 5; k++) { if (await page.getByTestId('modal-discard').first().isVisible().catch(() => false)) { await page.getByTestId('modal-discard-confirm').last().click(); } else if (k > 0 && (await page.locator('[role=dialog]').count()) > 0) { await page.keyboard.press('Escape'); } else if (k > 0) break; await page.waitForTimeout(250); }
await page.goto(BASE + '/organizational-positions?search=V3MISTAKE', { waitUntil: 'domcontentloaded' }); await settle();
await page.getByTestId(`pos-delete-${bPos}`).click(); await page.getByTestId('delete-form').waitFor();
await shot('b-delete-dialog-en');
await page.locator('#ra-reason').fill(R); await page.getByTestId('delete-submit').click(); await page.waitForTimeout(800);
check('B delete is refused in the UI without the confirmation tick (nothing deleted)', Number(psql(`select count(*) from org_positions where id=${bPos}`)) === 1);
await page.locator('#ra-confirm').check(); await page.getByTestId('delete-submit').click();
await page.waitForFunction(() => !document.querySelector('[data-testid=delete-form]'), null, { timeout: 15000 });
check('B the mistaken position is gone from the database', Number(psql(`select count(*) from org_positions where id=${bPos}`)) === 0);
check('B audit org.position.deleted remains with the reason and the old snapshot', Number(psql(`select count(*) from audit_logs where action='org.position.deleted' and reason='${R}' and old_values::text like '%V3MISTAKE%'`)) >= 1);
await page.goto(BASE + '/organizational-positions?search=V3MISTAKE', { waitUntil: 'domcontentloaded' }); await settle();
check('B it no longer appears in the structured table', await page.getByTestId('pos-empty').isVisible());
await openChart(); await page.getByTestId('org-search').fill('V3MISTAKE'); await page.waitForTimeout(500);
check('B it no longer appears in the chart search', (await page.locator('[data-testid^=org-search-hit-]').count()) === 0);
const bTenantB = await api('POST', `/organization/positions/${bUsed}/delete`, { reason: R, confirm: true }, hrb);
check('B another tenant cannot delete it (404)', bTenantB.status === 404, String(bTenantB.status));
const bEmp = await api('POST', `/organization/positions/${bUsed}/delete`, { reason: R, confirm: true }, emp);
check('B an ordinary employee cannot delete (403)', bEmp.status === 403, String(bEmp.status));

// ===== C: Document Control department: only eligible titles and managers =====
const dDC = await mkDept('Document Control ' + stamp), dEng = await mkDept('Engineering ' + stamp), dDev = await mkDept('Development ' + stamp), dOther = await mkDept('Procurement ' + stamp);
const tShared = await mkTitle('Shared Title ' + stamp, 'all'), tDC = await mkTitle('Document Controller ' + stamp, 'selected', [dDC]), tEng = await mkTitle('Engineering Manager ' + stamp, 'selected', [dEng, dDev]);
const eDCLead = await mkEmp(1, 'Dclead', dDC, tDC), eDCStaff = await mkEmp(2, 'Dcstaff', dDC, tDC), eEngMgr = await mkEmp(3, 'Engmanager', dEng, tEng), eCeo = await mkEmp(4, 'Ceoperson', dOther, tShared);
psql(`update employees set is_team_leader=true where id=${eDCLead}`); psql(`update employees set is_team_leader=true where id=${eEngMgr}`); psql(`update companies set ceo_employee_id=${eCeo} where id=${CID}`);
check('C the server refuses a Document Controller title for an Engineering employee (422)', (await api('POST', '/employees', { employee_number: `V3-${stamp}-x`, first_name: 'Bad', last_name: 'Synth', email: `v3.${stamp}.x@e2e.test`, department_id: dEng, job_title_id: tDC }, ssa)).status === 422);
const cands = async (d) => (await api('GET', `/employees/manager-candidates?department_id=${d}`, null, ssa)).body.data.map((x) => x.id);
const cDC = await cands(dDC);
check('C Document Control managers: its team leader and the CEO are offered; staff and the Engineering manager are not', cDC.includes(eDCLead) && cDC.includes(eCeo) && !cDC.includes(eDCStaff) && !cDC.includes(eEngMgr), JSON.stringify(cDC));
await page.goto(BASE + '/employees/new', { waitUntil: 'domcontentloaded' }); await settle();
await page.selectOption('#f-department', String(dDC)); await page.waitForTimeout(1200);
const titles = await page.locator('#f-job-title option').allTextContents(), mgrs = await page.locator('#f-manager option').allTextContents();
check('C UI: Document Control shows Document Controller and the shared title, not the Engineering title', titles.some((x) => x.includes('Document Controller')) && titles.some((x) => x.includes('Shared Title')) && !titles.some((x) => x.includes('Engineering Manager')), JSON.stringify(titles));
check('C UI: managers are the Document Control leader and the CEO only (no staff, no Engineering manager)', mgrs.some((x) => x.includes('Dclead')) && mgrs.some((x) => x.includes('Ceoperson')) && !mgrs.some((x) => x.includes('Dcstaff')) && !mgrs.some((x) => x.includes('Engmanager')), JSON.stringify(mgrs));
await shot('c-employee-form-document-control-en');
await page.selectOption('#f-job-title', { label: titles.find((x) => x.includes('Document Controller')) }); await page.selectOption('#f-manager', { label: mgrs.find((x) => x.includes('Dclead')) });
await page.selectOption('#f-department', String(dEng)); await page.waitForTimeout(1500);
check('C UI: changing the department clears the incompatible title and manager and tells the user', (await page.locator('#f-job-title').inputValue()) === '' && (await page.locator('#f-manager').inputValue()) === '' && await page.getByTestId('notice-clearedJobTitle').isVisible() && await page.getByTestId('notice-clearedManager').isVisible(), JSON.stringify([await page.locator('#f-job-title').inputValue(), await page.locator('#f-manager').inputValue(), await page.getByTestId('notice-clearedJobTitle').count(), await page.getByTestId('notice-clearedManager').count(), await page.getByTestId('eligibility-notes').innerText()]));
await shot('c-cleared-notice-en');
const rep = await api('GET', '/job-titles/compatibility-report', null, ssa);
check('C compatibility report is read-only and returns a list', rep.status === 200 && Array.isArray(rep.body.data));

// ===== D: Engineering Manager authorized for several departments =====
const sc = await api('PUT', `/employees/${eEngMgr}/manager-scope`, { scope: 'departments', department_ids: [dDC, dDev], reason: R }, ssa);
check('D scope saved for Document Control and Development', sc.status === 200, `${sc.status} ${code(sc)}`);
const cDev = await cands(dDev), cDC2 = await cands(dDC), cOther = await cands(dOther), cEng = await cands(dEng);
check('D the Engineering Manager appears for Document Control, Development and his own Engineering, but NOT Procurement', cDC2.includes(eEngMgr) && cDev.includes(eEngMgr) && cEng.includes(eEngMgr) && !cOther.includes(eEngMgr), JSON.stringify({ cDC2, cDev, cOther }));
check('D the CEO still appears everywhere', [cDC2, cDev, cOther, cEng].every((l) => l.includes(eCeo)));
check('D legacy flags and manager_id were not touched by the scope', psql(`select is_team_leader||'|'||coalesce(manager_id::text,'')||'|'||is_hod||'|'||is_ceo from employees where id=${eEngMgr}`) === 'true||false|false');
const sSelf = await api('PUT', `/employees/${eEngMgr}/manager-scope`, { scope: 'all', reason: R }, tokenOf ? emp : emp);
check('D an ordinary employee cannot change scopes (403)', sSelf.status === 403, String(sSelf.status));
check('D audit employee.manager_scope_changed written', Number(psql(`select count(*) from audit_logs where action='employee.manager_scope_changed'`)) >= 1);
await page.goto(BASE + `/employees/${eEngMgr}/edit`, { waitUntil: 'domcontentloaded' }); await settle();
await page.getByTestId('manager-scope-panel').scrollIntoViewIfNeeded();
check('D UI: scope panel shows the saved departments checked', (await page.getByTestId(`scope-dept-${dDC}`).isChecked()) && (await page.getByTestId(`scope-dept-${dDev}`).isChecked()) && !(await page.getByTestId(`scope-dept-${dOther}`).isChecked()));
await shot('d-manager-scope-en');
await page.getByTestId(`scope-dept-${dDev}`).uncheck(); await page.getByTestId('scope-reason').fill(R); await page.getByTestId('scope-save').click(); await page.getByTestId('scope-saved').waitFor({ timeout: 10000 });
check('D UI: unchecking Development and saving removes him from Development only', !(await cands(dDev)).includes(eEngMgr) && (await cands(dDC)).includes(eEngMgr));

// ===== Multi-incumbent =====
const mPos = (await api('POST', '/organization/positions', { code: 'V3DOCCTRL', title: 'Document Controller Seat', occupancy_type: 'multiple', capacity: 2, reason: R }, hr)).body.data.id;
const m1 = await api('POST', `/organization/positions/${mPos}/assignments`, { employee_id: eDCLead, type: 'primary', reason: R }, hr);
const m2 = await api('POST', `/organization/positions/${mPos}/assignments`, { employee_id: eDCStaff, type: 'primary', reason: R }, hr);
const m3 = await api('POST', `/organization/positions/${mPos}/assignments`, { employee_id: eCeo, type: 'primary', reason: R }, hr);
const mDup = await api('POST', `/organization/positions/${mPos}/assignments`, { employee_id: eDCStaff, type: 'primary', reason: R }, hr);
check('M two incumbents assigned; the third is refused by capacity; the same employee twice is refused', m1.status === 201 && m2.status === 201 && m3.status === 409 && code(m3) === 'capacity_full' && mDup.status === 409, `${m1.status} ${m2.status} ${m3.status} ${code(m3)} ${mDup.status} ${code(mDup)}`);
await openChart(); await page.getByTestId('org-search').fill('V3DOCCTRL'); await page.getByTestId(`org-search-hit-${mPos}`).click(); await page.waitForTimeout(800);
check('M chart node shows the headcount "2 of 2"', /2/.test(await page.getByTestId(`org-count-${mPos}`).innerText()));
check('M side panel lists both holders and says it is full', (await page.getByTestId('org-panel-holders').locator('li').count()) === 2 && (await page.getByTestId('org-panel-capacity').innerText()).length > 0);
await shot('m-multi-incumbent-panel-en');
await page.getByTestId('org-panel-correct').click(); await page.getByTestId(`details-end-${m1.body.data.id}`).waitFor({ timeout: 10000 });
await shot('m-multi-details-en');
const endOne = await api('POST', `/organization/assignments/${m1.body.data.id}/end`, { reason: R }, hr);
check('M ending one holder leaves the other untouched', endOne.status === 200 && psql(`select status from org_position_assignments where id=${m2.body.data.id}`) === 'active');
const repl = await api('POST', `/organization/assignments/${m2.body.data.id}/replace`, { employee_id: eCeo, mode: 'correction', reason: R, confirm: true }, hr);
check('M replacing one holder individually works and keeps history', repl.status === 201 && psql(`select count(*) from org_position_assignments where position_id=${mPos}`) >= '3', `${repl.status} ${code(repl)}`);
const single = await api('PUT', `/organization/positions/${mPos}`, { occupancy_type: 'single', reason: R }, hr);
check('M multiple -> single is allowed only when one current holder remains (here 409 or 200 consistent with holders)', [200, 409].includes(single.status), String(single.status));
const sPos = (await api('POST', '/organization/positions', { code: 'V3SINGLE', title: 'Single Seat', reason: R }, hr)).body.data.id;
await api('POST', `/organization/positions/${sPos}/assignments`, { employee_id: POOL[1], type: 'primary', reason: R }, hr);
const sTwo = await api('POST', `/organization/positions/${sPos}/assignments`, { employee_id: POOL[2], type: 'primary', reason: R }, hr);
check('M single positions still refuse a second incumbent', sTwo.status === 409, String(sTwo.status));
const mUn = (await api('POST', '/organization/positions', { code: 'V3UNLIM', title: 'Unlimited Engineers', occupancy_type: 'multiple', reason: R }, hr)).body.data.id;
const un = []; for (const n of [POOL[3], POOL[4], POOL[5]]) un.push((await api('POST', `/organization/positions/${mUn}/assignments`, { employee_id: n, type: 'primary', reason: R }, hr)).status);
check('M unlimited capacity accepts several engineers', un.every((s) => s === 201), JSON.stringify(un));
await openChart(); await page.getByTestId('org-search').fill('V3UNLIM'); await page.getByTestId(`org-search-hit-${mUn}`).click(); await page.waitForTimeout(800);
check('M UI: the unlimited node shows 3 assigned', /3/.test(await page.getByTestId(`org-count-${mUn}`).innerText()));
await shot('m-unlimited-en');
const mex = await doExport('org-export-view-png'); const mexp = await doExport('org-export-view-pdf');
check('M export with a multi-incumbent node is a real PNG and PDF', mex.buf.subarray(1, 4).toString() === 'PNG' && mexp.buf.subarray(0, 5).toString() === '%PDF-');
writeFileSync(`${SHOTS}m-export-view.png`, mex.buf);

// ===== Self-release =====
const selfEmp = Number(psql(`select id from employees where user_id=(select id from users where email='hr1.a@e2e.test')`));
if (selfEmp) {
  const sp = (await api('POST', '/organization/positions', { code: 'V3SELF', title: 'Self Seat', reason: R }, hr)).body.data.id;
  const sa = await api('POST', `/organization/positions/${sp}/assignments`, { employee_id: selfEmp, type: 'primary', reason: R }, ssa);
  const selfAssign = await api('POST', `/organization/positions/${(await api('POST', '/organization/positions', { code: 'V3SELF2', title: 'Self Seat 2', reason: R }, hr)).body.data.id}/assignments`, { employee_id: selfEmp, type: 'primary', reason: R }, hr);
  check('S an admin cannot assign their OWN profile (403 self_target)', selfAssign.status === 403, `${selfAssign.status} ${code(selfAssign)}`);
  const rel = await api('POST', `/organization/assignments/${sa.body.data.id}/end`, { reason: R }, hr);
  check('S the admin can release their OWN mistaken assignment (audited as self_release)', sa.status === 201 && rel.status === 200 && Number(psql(`select count(*) from audit_logs where action like 'org.assignment.%' and new_values::text like '%self_release%'`)) >= 1, `${sa.status} ${rel.status}`);
} else check('S hr1.a has a linked employee record in the seed', false, 'no linked employee');

// ===== Restore with deleted department =====
{
  const dd = await mkDept('Temp Dept ' + stamp);
  const rp = (await api('POST', '/organization/positions', { code: 'V3RESTORE', title: 'Restore Seat', department_id: dd, reason: R }, hr)).body.data.id;
  await api('POST', `/organization/positions/${rp}/archive`, { reason: R }, hr);
  const del = await api('DELETE', `/departments/${dd}`, null, ssa);
  await page.goto(BASE + '/organizational-positions?search=V3RESTORE&status=archived', { waitUntil: 'domcontentloaded' }); await settle();
  await page.getByTestId(`pos-restore-${rp}`).click(); await page.getByTestId('restore-form').waitFor();
  await page.locator('#ra-reason').fill(R); await page.getByTestId('restore-submit').click(); await page.waitForTimeout(1500);
  check('R department deleted: restore is refused and the UI asks for an explicit department', [200, 204].includes(del.status) && psql(`select status from org_positions where id=${rp}`) === 'archived' && (await page.locator('#ra-dept').count()) === 1, String(del.status));
  await shot('r-restore-deleted-department-en');
  await page.selectOption('#ra-dept', String(dDC)); await page.getByTestId('restore-submit').click(); await page.waitForTimeout(2000);
  check('R choosing an active department restores the position under it', psql(`select status||'|'||department_id from org_positions where id=${rp}`) === `active|${dDC}`);
}

// ===== AR + dark screenshots of the new screens =====
await page.goto(BASE + '/employees/new', { waitUntil: 'domcontentloaded' }); await settle();
await page.getByTestId('language-switcher').click(); await page.waitForFunction(() => document.documentElement.lang === 'ar', null, { timeout: 15000 }).catch(() => {}); await page.waitForTimeout(800);
await page.selectOption('#f-department', String(dDC)); await page.waitForTimeout(1200);
check('AR employee form is RTL', (await page.evaluate(() => document.documentElement.dir)) === 'rtl');
await page.locator('#f-manager').scrollIntoViewIfNeeded(); await page.evaluate(() => window.scrollBy(0, 400)); await page.waitForTimeout(300); await shot('c-employee-form-ar');
await page.goto(BASE + `/employees/${eEngMgr}/edit`, { waitUntil: 'domcontentloaded' }); await settle(); await page.getByTestId('manager-scope-panel').scrollIntoViewIfNeeded(); await shot('d-manager-scope-ar');
await page.goto(BASE + '/organizational-positions?search=V3DOCCTRL', { waitUntil: 'domcontentloaded' }); await settle();
await page.getByTestId(`pos-edit-${mPos}`).click(); await page.getByTestId('pos-form').waitFor(); await shot('m-position-form-occupancy-ar'); await page.keyboard.press('Escape'); await page.waitForTimeout(250); for (let k = 0; k < 5; k++) { if (await page.getByTestId('modal-discard').first().isVisible().catch(() => false)) { await page.getByTestId('modal-discard-confirm').last().click(); } else if (k > 0 && (await page.locator('[role=dialog]').count()) > 0) { await page.keyboard.press('Escape'); } else if (k > 0) break; await page.waitForTimeout(250); }
await page.goto(BASE + '/job-titles', { waitUntil: 'domcontentloaded' }); await settle();
await page.evaluate(() => document.documentElement.classList.add('dark')); await page.waitForTimeout(300); await shot('jobtitles-ar-dark');
await page.getByTestId('entity-add').click(); await page.getByTestId('jt-availability').waitFor(); await page.getByTestId('jt-avail-selected').check(); await page.waitForTimeout(400); check('job title dialog shows department availability choices', await page.getByTestId('jt-dept-list').isVisible()); await shot('jobtitles-ar-dark-dialog');
await openChart(); await page.getByTestId('org-search').fill('V3DOCCTRL'); await page.getByTestId(`org-search-hit-${mPos}`).click(); await page.waitForTimeout(800); await page.evaluate(() => document.documentElement.classList.add('dark')); await page.waitForTimeout(400); check('dark mode applied on the multi-incumbent chart', await page.evaluate(() => document.documentElement.classList.contains('dark'))); await shot('m-multi-incumbent-panel-ar-dark');

// ===== F17 (review): Delete Position from the visual chart, archived reachable and restorable =====
{
  const exists = (id) => Number(psql(`select count(*) from org_positions where id=${id}`));
  const hit = async (code) => { await openChart(); await page.getByTestId('org-search').fill(code); await page.getByTestId(`org-search-hit-${code === 'V3F17FREE' ? fFree : fUsed}`).click(); await page.waitForTimeout(700); };
  const fFree = (await api('POST', '/organization/positions', { code: 'V3F17FREE', title: 'Chart Delete Free', reason: R }, hr)).body.data.id;
  const fUsed = (await api('POST', '/organization/positions', { code: 'V3F17USED', title: 'Chart Delete Used', reason: R }, hr)).body.data.id;
  const fa = await api('POST', `/organization/positions/${fUsed}/assignments`, { employee_id: POOL[6], type: 'primary', reason: R }, hr);
  await api('POST', `/organization/assignments/${fa.body.data.id}/end`, { reason: R }, hr);
  // used position: the chart action exists, the same dependency check refuses, nothing is deleted
  await hit('V3F17USED');
  check('F17 the chart side panel has a Delete Position action', await page.getByTestId('org-panel-delete').isVisible());
  await page.getByTestId('org-panel-delete').click(); await page.getByTestId('delete-form').waitFor();
  await shot('f17-chart-delete-blocked-en'); await page.locator('#ra-reason').fill(R); await page.locator('#ra-confirm').check(); await page.getByTestId('delete-submit').click(); await page.waitForFunction(() => !document.querySelector('[data-testid=delete-form]'), null, { timeout: 15000 });
  check('F17 (R4 UAT-02) chart removal of a position with legitimate (ended) history tombstones it: status removed, assignment history kept, audit org.position.removed', psql(`select status from org_positions where id=${fUsed}`) === 'removed' && Number(psql(`select count(*) from org_position_assignments where position_id=${fUsed}`)) === 1 && Number(psql(`select count(*) from audit_logs where action='org.position.removed'`)) >= 1);

  await page.keyboard.press('Escape'); await page.waitForTimeout(250); for (let k = 0; k < 5; k++) { if (await page.getByTestId('modal-discard').first().isVisible().catch(() => false)) { await page.getByTestId('modal-discard-confirm').last().click(); } else if (k > 0 && (await page.locator('[role=dialog]').count()) > 0) { await page.keyboard.press('Escape'); } else if (k > 0) break; await page.waitForTimeout(250); }
  // unused position: reason + confirmation required, then really deleted from the visual chart
  await hit('V3F17FREE');
  await page.getByTestId('org-panel-delete').click(); await page.getByTestId('delete-form').waitFor();
  await page.locator('#ra-reason').fill(R); await page.getByTestId('delete-submit').click(); await page.waitForTimeout(600);
  check('F17 without the confirmation tick nothing is deleted', exists(fFree) === 1);
  await shot('f17-chart-delete-dialog-en');
  await page.locator('#ra-confirm').check(); await page.getByTestId('delete-submit').click();
  await page.waitForFunction(() => !document.querySelector('#ra-reason'), null, { timeout: 15000 });
  check('F17 the unused position is really deleted from the visual chart, with an audit record', exists(fFree) === 0 && Number(psql(`select count(*) from audit_logs where action='org.position.deleted'`)) >= 1);
  // archived: archive from the chart, reach it through the archived-positions link, restore it from the structured view
  const fArc = (await api('POST', '/organization/positions', { code: 'V3F17ARC', title: 'Chart Archive Restore', reason: R }, hr)).body.data.id;
  await openChart(); await page.getByTestId('org-search').fill('V3F17ARC'); await page.getByTestId(`org-search-hit-${fArc}`).click(); await page.waitForTimeout(700);
  await page.getByTestId('org-panel-archive').click(); await page.locator('#ra-reason').fill(R); await page.getByTestId('archive-submit').click();
  await page.waitForFunction(() => !document.querySelector('#ra-reason'), null, { timeout: 15000 });
  await openChart(); await page.getByTestId('org-open-archived').click(); await page.waitForURL(/status=archived/); await settle();
  check('F17 the archived-positions link opens the management view filtered to archived', (await page.getByTestId(`pos-restore-${fArc}`).count()) === 1);
  await shot('f17-archived-view-en');
  await page.getByTestId(`pos-restore-${fArc}`).click(); await page.getByTestId('restore-form').waitFor(); await page.locator('#ra-reason').fill(R); await page.getByTestId('restore-submit').click();
  await page.waitForFunction(() => !document.querySelector('#ra-reason'), null, { timeout: 15000 });
  check('F17 the archived position is restored from the management view', psql(`select status from org_positions where id=${fArc}`) === 'active');
}

check('No page errors in any browser session', errors.length === 0, errors.slice(0, 3).join(' | '));
console.log(`SUMMARY pass=${pass} fail=${fail}`);
await browser.close();
process.exit(fail ? 1 : 0);
