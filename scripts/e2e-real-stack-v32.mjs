/**
 * V3.2 REAL-STACK e2e: browser -> Next (production build) -> REAL Laravel -> REAL PostgreSQL (Linux, disposable DB, synthetic data).
 * Covers the UAT corrections: shared mutation handling (dialogs close, notices, nested 422, scope-preview refusals), phases discontinued,
 * Whole project preselected, date hints, subproject deletion and removal blockers. Nothing here is simulated.
 */
import { chromium } from 'playwright';
const BASE = 'http://127.0.0.1:3000';
const PW = 'Str0ng!Pass#2026';
let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { if (ok) pass++; else fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + detail}`); };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const settle = async () => { await page.waitForLoadState('networkidle'); await page.waitForTimeout(400); };
const call = (method, path, body) => page.evaluate(async ([m, p, b]) => { const r = await fetch(p, { method: m, headers: b ? { 'Content-Type': 'application/json' } : {}, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => null) }; }, [method, path, body]);
const move = async (id, action, extra = {}) => { const pv = await call('POST', `/api/projects/${id}/transitions/preview`, { action }); return call('POST', `/api/projects/${id}/transitions/confirm`, { action, version: pv.j.data.version, confirm: true, ...extra }); };
const pick = async (name) => page.getByTestId('assign-people').getByLabel(new RegExp(name)).check();
const iso = (d) => d.toISOString().slice(0, 10);
const startDay = new Date(); startDay.setUTCDate(startDay.getUTCDate() - 5);

await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' }); await settle();
await page.getByLabel('Work email').fill('pm.admin@e2e.test');
await page.getByLabel('Password', { exact: true }).fill(PW);
await page.getByRole('button', { name: 'Sign in' }).click();
await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });

const mk = async (code) => { const r = await call('POST', '/api/projects', { name: `V32 ${code}`, code, start_date: iso(startDay) }); return r.j.data.id; };
const id = await mk('V32A'); await move(id, 'activate');

// --- #1 manager assignment: dialog closes, list refreshes, success notice, no generic error
await page.goto(`${BASE}/projects/${id}`, { waitUntil: 'domcontentloaded' }); await settle();
await page.getByTestId('tab-management').click(); await settle();
await page.getByTestId('manager-add').click(); await page.locator('#as-q').fill('Emp1'); await page.waitForTimeout(900); await pick('Emp1 Tester');
check('U5 Whole project is selected by default when the user may assign to it, also for a manager', await page.getByTestId('scope-project').isChecked());
const hint = await page.getByTestId('assign-date-hint').innerText();
check('U6 the dialog states the allowed dates (not before the project start, end optional)', /project start date/i.test(hint) && /optional/i.test(hint), hint);
await page.locator('#as-role').selectOption({ label: 'Main Project Manager' });
await page.locator('#as-start').fill(iso(new Date(startDay.getTime() - 86400000 * 3)));
await page.getByTestId('assign-submit').click(); await settle();
const dlg1 = await page.getByTestId('assign-dialog').innerText();
check('F4 a date before the project start shows the exact reason next to the field, not "Something went wrong"', /cannot start before the project start date/i.test(dlg1) && !/Something went wrong/.test(dlg1), dlg1.slice(0, 300));
await page.locator('#as-start').fill('');
await page.getByTestId('assign-submit').click(); await settle();
check('F1 the manager assignment saves, the dialog closes, the list refreshes and a success notice is shown',
  (await page.getByTestId('assign-dialog').count()) === 0 && (await page.getByTestId('team-row').count()) === 1 && /Assignment saved/.test(await page.getByTestId('project-notice').innerText()) && (await page.getByText('Something went wrong').count()) === 0);

// --- #2 nested validation errors keep their field and message code across the BFF; phases refused for new assignments
const emp = (await call('GET', `/api/projects/${id}/eligible-employees?q=Emp2`)).j.data[0];
const roles = (await call('GET', `/api/projects/${id}/eligible-employees`)).j.meta.filters.roles;
const member = roles.find((r) => r.name === 'Project Member').id;
const st0 = await call('POST', `/api/projects/${id}/phases`, { code: 'HIDDEN', name: 'Old phase' });
const r1 = await call('POST', `/api/projects/${id}/assignments`, { assignments: [{ employee_id: emp.id, project_role_id: member, scope_type: 'phase', phase_id: st0.j.data.id }] });
check('F2 a phase-scoped new assignment is refused with 422 and a nested field code (not an empty errors object)', r1.s === 422 && (r1.j.errors['assignments.0.scope_type'] ?? []).includes('phases_discontinued'), JSON.stringify(r1));
const r2 = await call('POST', `/api/projects/${id}/assignments`, { assignments: [{ employee_id: 999999, project_role_id: member, scope_type: 'project' }] });
check('F2b an unknown employee gives a nested field error with a stable code', r2.s === 422 && Object.keys(r2.j.errors).some((k) => k.startsWith('assignments.0.')), JSON.stringify(r2));
const r3 = await call('POST', `/api/projects/${id}/assignments`, { assignments: [{ employee_id: emp.id, project_role_id: member, scope_type: 'project', starts_on: iso(new Date(startDay.getTime() - 86400000 * 9)) }] });
check('F2c a date before the project start gives before_project_start on the nested field', r3.s === 422 && (r3.j.errors['assignments.0.starts_on'] ?? []).includes('before_project_start'), JSON.stringify(r3));

// --- #3 scope previews: closed-parent refusal keeps its code; complete and cancel previews open in the UI
const sA = (await call('POST', `/api/projects/${id}/subprojects`, { code: 'B1', name: 'Building 1' })).j.data.id;
const ph = (await call('POST', `/api/projects/${id}/phases`, { code: 'OLDP', name: 'Old phase in B1', subproject_id: sA })).j.data.id;
await call('POST', `/api/projects/${id}/scopes/phase/${ph}/transitions/preview`, { action: 'complete' });
const pvP = await call('POST', `/api/projects/${id}/scopes/phase/${ph}/transitions/preview`, { action: 'complete' });
await call('POST', `/api/projects/${id}/scopes/phase/${ph}/transitions/confirm`, { action: 'complete', version: pvP.j.data.version, confirm: true });
const pvS = await call('POST', `/api/projects/${id}/scopes/subproject/${sA}/transitions/preview`, { action: 'complete' });
await call('POST', `/api/projects/${id}/scopes/subproject/${sA}/transitions/confirm`, { action: 'complete', version: pvS.j.data.version, confirm: true });
const rr = await call('POST', `/api/projects/${id}/scopes/phase/${ph}/transitions/preview`, { action: 'reopen' });
check('F3 reopening a scope under a closed parent returns a 409 with the stable code parent_scope_closed', rr.s === 409 && rr.j.code === 'parent_scope_closed', JSON.stringify(rr));
const sB = (await call('POST', `/api/projects/${id}/subprojects`, { code: 'B2', name: 'Building 2' })).j.data.id;
await page.reload({ waitUntil: 'domcontentloaded' }); await settle();
await page.getByTestId('tab-structure').click(); await settle();
check('U-phase phases are not shown anywhere in the structure tab even though a hidden phase record exists', (await page.getByTestId('phase-row').count()) === 0 && (await page.getByText('Old phase').count()) === 0);
await page.getByTestId(`complete-subproject-${sB}`).click(); await page.getByTestId('scope-dialog').waitFor(); await settle();
check('F3b the complete preview of a subproject opens with its counts and no error', (await page.getByTestId('scope-dialog').getByRole('alert').count()) === 0 && /\d/.test(await page.getByTestId('scope-dialog').innerText()));
await page.keyboard.press('Escape'); await settle();
await page.getByTestId(`cancel-subproject-${sB}`).click(); await page.getByTestId('scope-dialog').waitFor(); await settle();
check('F3c the cancel preview of a subproject opens with no error', (await page.getByTestId('scope-dialog').getByRole('alert').count()) === 0);
await page.getByTestId('scope-confirm').click(); await settle();
check('F3d confirming the cancel closes the dialog, refreshes and says so', (await page.getByTestId('scope-dialog').count()) === 0 && /status changed/i.test(await page.getByTestId('project-notice').innerText()));

// --- #7/#8 subproject deletion
await page.getByTestId('add-subproject').click(); await page.locator('#sn-code').fill('B3'); await page.locator('#sn-name').fill('Unused building'); await page.getByTestId('structure-save').click(); await settle();
const stR = (await call('GET', `/api/projects/${id}/structure`)).j.data; const sC = stR.subprojects.find((x) => x.code === 'B3').id;
await page.getByTestId(`delete-subproject-${sC}`).click(); await page.getByTestId('subproject-delete-confirm').click(); await settle();
check('U7 an unused subproject is deleted after confirmation, with a notice', (await call('GET', `/api/projects/${id}/structure`)).j.data.subprojects.every((x) => x.code !== 'B3') && /Subproject deleted/.test(await page.getByTestId('project-notice').innerText()));
const sD = (await call('POST', `/api/projects/${id}/subprojects`, { code: 'B4', name: 'Staffed building' })).j.data.id;
const ra = await call('POST', `/api/projects/${id}/assignments`, { assignments: [{ employee_id: emp.id, project_role_id: member, scope_type: 'subproject', subproject_id: sD }] });
await page.reload({ waitUntil: 'domcontentloaded' }); await settle(); await page.getByTestId('tab-structure').click(); await settle();
await page.getByTestId(`delete-subproject-${sD}`).click(); await page.getByTestId('subproject-delete-confirm').click(); await settle();
const dl = await page.getByTestId('subproject-delete-dialog').innerText();
check('U8 a staffed subproject is not deleted and the reason is listed', ra.s === 201 && /has assignments/i.test(dl) && (await page.getByTestId('subproject-delete-blockers').count()) === 1, dl.slice(0, 300));
await page.keyboard.press('Escape'); await settle();

// --- #4 removal preview explains blockers
const id4 = await mk('V32D'); await move(id4, 'archive'); await move(id4, 'unarchive');
await page.goto(`${BASE}/projects/${id4}`, { waitUntil: 'domcontentloaded' }); await settle();
await page.getByTestId('project-remove').click(); await page.getByTestId('remove-blockers').waitFor(); await settle();
const rb = await page.getByTestId('remove-blockers').innerText();
check('F5 the removal preview opens and lists why the project cannot be removed', /status history/i.test(rb) && (await page.getByRole('dialog').getByRole('alert').count()) === 0, rb);
await page.keyboard.press('Escape'); await settle();

// --- discontinuation: phase surfaces hidden, hidden phase does not block closing
check('U-nav the Phase Matrix tab is gone', (await page.getByTestId('tab-matrix').count()) === 0);
await page.goto(`${BASE}/project-settings`, { waitUntil: 'domcontentloaded' }); await settle();
check('U-set Phase Templates are hidden in project settings while roles stay', (await page.getByText('Phase templates').count()) === 0 && (await page.getByTestId('project-config').getByText('Main Project Manager').count()) > 0);
const id2 = await mk('V32B'); await move(id2, 'activate');
await call('POST', `/api/projects/${id2}/phases`, { code: 'ONLYP', name: 'Only a phase' });
const pvC = await call('POST', `/api/projects/${id2}/transitions/preview`, { action: 'complete' });
const done = await call('POST', `/api/projects/${id2}/transitions/confirm`, { action: 'complete', version: pvC.j.data.version, confirm: true });
check('U-close a project whose only open child is a hidden phase completes without a decision or unexplained blocker', pvC.j.data.children_decision_required === false && done.s === 200, JSON.stringify([pvC.j.data.children_decision_required, done.s]));
const id3 = await mk('V32C'); await call('POST', `/api/projects/${id3}/subprojects`, { code: 'E1', name: 'Empty building' }); await call('POST', `/api/projects/${id3}/phases`, { code: 'EP', name: 'Empty phase' });
const rp = await call('POST', `/api/projects/${id3}/removal/preview`, {});
check('U-rm an unused draft with empty subprojects and hidden phases can be removed', rp.s === 200 && rp.j.data.deletable === true, JSON.stringify(rp));
const rc = await call('POST', `/api/projects/${id3}/removal/confirm`, { confirm: true, version: rp.j.data.version });
check('U-rm2 and the removal is confirmed', rc.s === 200 || rc.s === 204, JSON.stringify(rc));

check('no uncaught page errors', errors.length === 0, errors.join(' | '));
console.log(`\nSUMMARY pass=${pass} fail=${fail}`);
await browser.close();
process.exit(fail ? 1 : 0);
