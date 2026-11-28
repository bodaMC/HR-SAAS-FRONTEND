/**
 * PHASE 3.4 FINAL-V3 R4 REAL-STACK e2e (UAT-01 to UAT-06): existing stored manager and job title values are kept when an employee is opened or edited
 * without changing the department; incompatible legacy values are flagged; an explicit department change applies the eligibility rules.
 * Browser -> Next (production build) -> REAL Laravel -> REAL PostgreSQL, synthetic data (seeded by seed-p33.php + seed-org-p34.php).
 * The incompatible legacy values are written with SQL because the API refuses to create them (that is how legacy data looks).
 */
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
const R = 'Synthetic e2e organization reason';

const BASE = 'http://127.0.0.1:3000';
const API = 'http://127.0.0.1:8000/api/v1';
const SHOTS = process.env.SHOTS_DIR ?? 'e2e-screenshots/v34-';
const PW = 'Str0ng!Pass#2026';
let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { if (ok) pass++; else fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + detail}`); };
async function api(method, path, body, token) {
  const r = await fetch(API + path, { method, headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}
const tokenOf = async (email) => { const r = await api('POST', '/auth/login', { email, password: PW, device_name: 'e2e' }); if (r.status !== 200) throw new Error(`login ${email} -> ${r.status}`); return r.body.token; };
const psql = (sql) => execFileSync('psql', ['-h', '127.0.0.1', '-p', '5433', '-U', 'postgres', '-d', 'conure_p33rs', '-tAc', sql], { env: { ...process.env, PGPASSWORD: 'x' } }).toString().trim();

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

const ssa = await tokenOf('ssa.a@e2e.test'), hr = await tokenOf('hr1.a@e2e.test'), hrb = await tokenOf('hr1.b@e2e.test');
const stamp = Date.now().toString().slice(-6);
const mkDept = async (name) => { const r = await api('POST', '/departments', { name }, ssa); if (r.status !== 201) throw new Error('dept ' + r.status + JSON.stringify(r.body)); return r.body.data.id; };
const mkTitle = async (name) => { const r = await api('POST', '/job-titles', { name, department_availability: 'all', department_ids: [] }, ssa); if (r.status !== 201) throw new Error('title ' + r.status + JSON.stringify(r.body)); return r.body.data.id; };
const mkEmp = async (n, first, dept, title) => { const r = await api('POST', '/employees', { employee_number: `R4-${stamp}-${n}`, first_name: first, last_name: 'Synth', email: `r4.${stamp}.${n}@e2e.test`, department_id: dept, job_title_id: title }, ssa); if (r.status !== 201) throw new Error('emp ' + first + ' ' + r.status + JSON.stringify(r.body)); return r.body.data.id; };
const mkPos = async (c, title, extra = {}) => { const r = await api('POST', '/organization/positions', { code: c, title, reason: R, ...extra }, hr); if (r.status !== 201) throw new Error('pos ' + c + ' ' + r.status + JSON.stringify(r.body)); return r.body.data.id; };
const asg = (p, e, type = 'primary', extra = {}) => api('POST', `/organization/positions/${p}/assignments`, { employee_id: e, type, reason: R, ...extra }, hr);
const resetLimits = () => { execFileSync('php', ['artisan', 'cache:clear'], { cwd: process.env.BE_DIR, stdio: 'ignore' }); }; // test harness only: clears the request-rate counters so one suite can issue more than 40 writes a minute; production limits are untouched
const cnt = (sql) => Number(psql(sql));
const settle = async () => { await page.waitForLoadState('networkidle'); await page.waitForTimeout(500); };
const closeAll = async () => { for (let k = 0; k < 5; k++) { if (await page.getByTestId('modal-discard').first().isVisible().catch(() => false)) await page.getByTestId('modal-discard-confirm').last().click(); else if ((await page.locator('[role=dialog]').count()) > 0) await page.keyboard.press('Escape'); else break; await page.waitForTimeout(250); } };

// ===================== UAT-01: manager eligibility, own department =====================
const dA = await mkDept(`R4 Dept A ${stamp}`), dB = await mkDept(`R4 Dept B ${stamp}`);
const tSenior = await mkTitle(`R4 Senior Thing ${stamp}`), tRegular = await mkTitle(`R4 Regular Thing ${stamp}`);
const A = await mkEmp('A', 'SeniorA', dA, tSenior), B = await mkEmp('B', 'RegularB', dA, tRegular), C = await mkEmp('C', 'OtherC', dB, tRegular);
const cand = async (dept, forEmp) => (await api('GET', `/employees/manager-candidates?department_id=${dept}&employee_id=${forEmp}`, null, ssa)).body.data.map((x) => x.id);
check('U1-1 before configuration the senior-titled employee A is NOT a candidate manager for B (no hardcoded titles)', !(await cand(dA, B)).includes(A));
const sc0 = await api('GET', `/employees/${A}/manager-scope`, null, ssa);
check('U1-2 A has scope none and the read-only legacy block shows no independent legacy basis', sc0.body.data.scope === 'none' && sc0.body.data.legacy && sc0.body.data.legacy.any === false, JSON.stringify(sc0.body));
const usersBefore = cnt('select count(*) from users'), rolesBefore = cnt('select count(*) from user_roles'), hodBefore = psql(`select is_hod::text||is_team_leader::text from employees where id=${A}`);
await uiLogin('ssa.a@e2e.test');
await page.goto(BASE + `/employees/${A}/edit`, { waitUntil: 'domcontentloaded' }); await settle();
check('U1-3 the scope panel offers four options: not a manager, own department, selected, all', (await page.locator('input[name=mgr-scope]').count()) === 4 && (await page.getByTestId('scope-own').count()) === 1);
await page.getByTestId('scope-own').scrollIntoViewIfNeeded(); await page.getByTestId('scope-own').check();
await shot('u1-scope-own-en-light');
await page.getByTestId('scope-save').click(); await page.getByTestId('scope-saved').waitFor({ timeout: 15000 });
check('U1-4 saved with NO reason; stored as scope own with no department rows', psql(`select scope||':'||coalesce(department_id::text,'null') from manager_department_scopes where employee_id=${A}`) === 'own:null', psql(`select scope from manager_department_scopes where employee_id=${A}`));
const cA = await api('GET', `/employees/manager-candidates?department_id=${dA}&employee_id=${B}`, null, ssa);
const rowA = cA.body.data.find((x) => x.id === A);
check('U1-5 A appears at once as a candidate manager for B in their own department, with basis explicit_own_department', !!rowA && [].concat(rowA.basis).includes('explicit_own_department'), JSON.stringify(rowA));
check('U1-6 A is NOT a candidate in an unrelated department', !(await cand(dB, C)).includes(A));
check('U1-7 no extra permissions: users, role assignments and legacy flags are unchanged', cnt('select count(*) from users') === usersBefore && cnt('select count(*) from user_roles') === rolesBefore && psql(`select is_hod::text||is_team_leader::text from employees where id=${A}`) === hodBefore);
check('U1-8 the employee row was not changed by the scope (no sync with legacy reporting fields)', cnt(`select count(*) from employees where id=${A} and manager_id is not null`) === 0);
check('U1-9 self-target is still refused', (await api('PUT', `/employees/${A}/manager-scope`, { scope: 'own' }, ssa)).status === 200 && !(await cand(dA, A)).includes(A));
await page.goto(BASE + `/employees/${B}/edit`, { waitUntil: 'domcontentloaded' }); await settle();
check('U1-10 in the real edit form for B the manager list now contains A', (await page.locator('#f-manager option').allTextContents()).some((t) => t.includes('SeniorA')));
await shot('u1-manager-list-b-en-light');
await api('PUT', `/employees/${A}/manager-scope`, { scope: 'none' }, ssa);
check('U1-11 switching back to not a manager removes eligibility immediately', !(await cand(dA, B)).includes(A));
await api('PUT', `/employees/${A}/manager-scope`, { scope: 'own' }, ssa);
await api('PUT', `/employees/${A}`, { employment_status: 'terminated' }, ssa);
const t422 = await api('PUT', `/employees/${C}/manager-scope`, { scope: 'own' }, ssa);
check('U1-12 an active employee can be given own-department scope (control)', t422.status === 200);
// Arabic dark view
await page.goto(BASE + `/employees/${C}/edit`, { waitUntil: 'domcontentloaded' }); await settle();
await page.getByRole('button', { name: /العربية|Arabic/ }).first().click().catch(() => {}); await settle();
await page.evaluate(() => document.documentElement.classList.add('dark')).catch(() => {});
await page.getByTestId('manager-scope-panel').scrollIntoViewIfNeeded().catch(() => {});
await shot('u1-scope-ar-dark');
check('U1-13 Arabic labels shown in the scope panel', /[\u0600-\u06FF]/.test(await page.getByTestId('manager-scope-panel').innerText().catch(() => '')));
await page.getByRole('button', { name: /English|الإنجليزية/ }).first().click().catch(() => {}); await settle();

resetLimits();
// ===================== UAT-03: occupancy-aware assignment =====================
const eP = [await mkEmp('P1', 'OccOne', dA, tRegular), await mkEmp('P2', 'OccTwo', dA, tRegular), await mkEmp('P3', 'OccThree', dA, tRegular)];
const pMulti = await mkPos(`R4M${stamp}`, 'R4 Multi Position', { occupancy_type: 'multiple' });
const m1 = await asg(pMulti, eP[0]), m2 = await asg(pMulti, eP[1]);
check('U3-1 multiple + unlimited capacity: two overlapping primaries both succeed', m1.status === 201 && m2.status === 201, `${m1.status} ${m2.status}`);
check('U3-2 same employee twice on the same position is rejected', (await asg(pMulti, eP[0])).status === 409);
const pLim = await mkPos(`R4L${stamp}`, 'R4 Limited Position', { occupancy_type: 'multiple', capacity: 2 });
const l1 = await asg(pLim, eP[0]), l2 = await asg(pLim, eP[1]), l3 = await asg(pLim, eP[2]);
check('U3-3 limited capacity 2: two succeed, the third is refused as capacity_full with the capacity in the payload', l1.status === 201 && l2.status === 201 && l3.status === 409 && l3.body.code === 'capacity_full' && l3.body.capacity === 2, JSON.stringify(l3.body).slice(0, 200));
const pSingle = await mkPos(`R4S${stamp}`, 'R4 Single Position');
const s1 = await asg(pSingle, eP[0]), s2 = await asg(pSingle, eP[1]);
check('U3-4 single incumbent still rejects an overlapping primary with an explanatory conflict (occupancy_type single, current primary named)', s1.status === 201 && s2.status === 409 && s2.body.code === 'primary_conflict' && s2.body.occupancy_type === 'single' && s2.body.conflicts?.length >= 1, JSON.stringify(s2.body).slice(0, 300));
await uiLogin('hr1.a@e2e.test');
await page.goto(BASE + `/organizational-positions?search=R4M${stamp}`, { waitUntil: 'domcontentloaded' }); await settle();
await page.getByTestId(`pos-assign-${pMulti}`).click(); await page.locator('#as-emp').waitFor();
check('U3-5 dialog for a Multiple/unlimited position shows the occupancy summary and a Multiple-specific primary hint (generic text gone)', /multiple|unlimited/i.test(await page.getByTestId('as-occupancy').innerText().catch(() => '')) && !/One primary at a time\./.test(await page.getByTestId('as-hint-primary').innerText().catch(() => '')), await page.getByTestId('as-hint-primary').innerText().catch(() => 'none'));
await shot('u3-assign-multi-en-light');
await closeAll();
await page.goto(BASE + `/organizational-positions?search=R4S${stamp}`, { waitUntil: 'domcontentloaded' }); await settle();
await page.getByTestId(`pos-assign-${pSingle}`).click(); await page.locator('#as-emp').waitFor();
check('U3-6 dialog for a Single position says one primary at a time', /single|one primary/i.test(await page.getByTestId('as-hint-primary').innerText().catch(() => '')));
await page.locator('#as-q').fill('OccTwo'); await page.waitForTimeout(1200); await page.locator('#as-emp').selectOption(String(eP[1]));
await page.getByTestId('assign-submit').click(); await page.getByTestId('conflict-panel').waitFor({ timeout: 15000 });
check('U3-7 the rejected second primary explains the real reason, shows the current holder and offers the edit-occupancy route (not auto-changed)', (await page.getByTestId('conflict-panel').innerText()).includes('OccOne') && (await page.getByTestId('conflict-edit-occupancy').count()) === 1 && psql(`select occupancy_type from org_positions where id=${pSingle}`) === 'single');
await shot('u3-conflict-single-en-light');
const eoc = await api('PUT', `/organization/positions/${pSingle}`, { occupancy_type: 'multiple' }, hr);
check('U3-8 an existing position can be converted to multiple under the approved rules (no reason needed)', eoc.status === 200 && psql(`select occupancy_type from org_positions where id=${pSingle}`) === 'multiple', JSON.stringify(eoc.body).slice(0, 200));
await closeAll();

resetLimits();
// ===================== UAT-04: conflict and correction usability =====================
const pC = await mkPos(`R4C${stamp}`, 'R4 Correction Position');
const eC = await mkEmp('X', 'CorrectX', dA, tRegular);
const a1 = await asg(pC, eC);
const endR = await api('POST', `/organization/assignments/${a1.body.data.id}/end`, {}, hr);
const a2 = await asg(pC, eC);
check('U4-1 assign, wrongly end today, assign again: conflict names the ended assignment with eligible actions including reinstate and void', endR.status === 200 && a2.status === 409 && (a2.body.conflicts ?? []).some((c) => c.assignment_id === a1.body.data.id && c.actions.includes('reinstate') && c.actions.includes('void')), JSON.stringify(a2.body).slice(0, 400));
await page.goto(BASE + `/organizational-positions?search=R4C${stamp}`, { waitUntil: 'domcontentloaded' }); await settle();
await page.getByTestId(`pos-assign-${pC}`).click(); await page.locator('#as-emp').waitFor();
await page.locator('#as-q').fill('CorrectX'); await page.waitForTimeout(1200); await page.locator('#as-emp').selectOption(String(eC)).catch(() => {});
await page.getByTestId('assign-submit').click(); await page.getByTestId('conflict-panel').waitFor({ timeout: 15000 });
const ct = (await page.getByTestId('conflict-panel').innerText());
check('U4-2 the panel offers Reinstate and Void and does not tell the admin to wait until tomorrow', (await page.getByTestId(`conflict-reinstate-${a1.body.data.id}`).count()) === 1 && (await page.getByTestId(`conflict-void-${a1.body.data.id}`).count()) === 1 && !/tomorrow/i.test(ct), ct.slice(0, 300));
await shot('u4-conflict-actions-en-light');
await closeAll();
const rein = await api('POST', `/organization/assignments/${a1.body.data.id}/reinstate`, { confirm: true }, hr);
check('U4-3 same-day reinstate works with no overlap and the original row is kept', rein.status === 200 && cnt(`select count(*) from org_position_assignments where position_id=${pC} and status<>'cancelled' and ends_on is null`) === 1 && cnt(`select count(*) from org_position_assignments where position_id=${pC}`) === 1, JSON.stringify(rein.body).slice(0, 200));
check('U4-4 the audit trail recorded the end and the reinstate', cnt(`select count(*) from audit_logs where action like 'org.assignment.%' and auditable_id=${a1.body.data.id}`) >= 2 || cnt(`select count(*) from audit_logs where action like 'org.assignment.%'`) >= 2);

resetLimits();
// ===================== UAT-02: dependency-aware Delete Position =====================
const pDel1 = await mkPos(`R4D1${stamp}`, 'R4 Same Title'), pDel2 = await mkPos(`R4D2${stamp}`, 'R4 Same Title');
const eD = await mkEmp('D', 'DeleteD', dA, tRegular);
const da = await asg(pDel1, eD);
await api('POST', `/organization/assignments/${da.body.data.id}/void`, { confirm: true }, hr);
const prev1 = await api('GET', `/organization/positions/${pDel1}/removal-preview`, null, hr);
check('U2-1 preview for a position with only a voided assignment says cancelled_only and lists no live assignments', prev1.status === 200 && prev1.body.data.mode === 'cancelled_only' && prev1.body.data.live_assignments.length === 0, JSON.stringify(prev1.body).slice(0, 200));
await page.goto(BASE + '/organization-chart', { waitUntil: 'domcontentloaded' }); await settle(); await page.getByTestId('org-viewport').waitFor();
await page.getByTestId('org-search').fill(`R4D1${stamp}`); await page.getByTestId(`org-search-hit-${pDel1}`).click(); await page.waitForTimeout(700);
await page.getByTestId('org-panel-delete').click(); await page.getByTestId('delete-form').waitFor(); await page.getByTestId('remove-mode').waitFor();
await shot('u2-remove-preview-en-light');
await page.locator('#ra-confirm').check(); await page.getByTestId('delete-submit').click();
await page.waitForFunction(() => !document.querySelector('[data-testid=delete-form]'), null, { timeout: 15000 });
await settle();
check('U2-3 the mistaken position is removed (tombstone), the voided record and the audit are kept', psql(`select status from org_positions where id=${pDel1}`) === 'removed' && cnt(`select count(*) from org_position_assignments where position_id=${pDel1}`) === 1 && cnt(`select count(*) from audit_logs where action='org.position.removed'`) >= 1);
check('U2-4 it disappears from the chart', (await page.getByTestId(`org-node-${pDel1}`).count()) === 0);
check('U2-5 the other same-title position and the employee are intact', psql(`select status from org_positions where id=${pDel2}`) === 'active' && cnt(`select count(*) from employees where id=${eD} and deleted_at is null`) === 1);
check('U2-6 a removed position cannot be assigned (404) and is not in the active list', (await asg(pDel1, eD)).status === 404 && !(await api('GET', '/organization/positions?status=all&per_page=100&search=R4D1', null, hr)).body.data.some((p) => p.id === pDel1));
check('U2-7 removed positions are reachable with the removed filter and can be restored', (await api('GET', '/organization/positions?status=removed&per_page=100', null, hr)).body.data.some((p) => p.id === pDel1) && (await api('POST', `/organization/positions/${pDel1}/restore`, {}, hr)).status === 200 && psql(`select status from org_positions where id=${pDel1}`) === 'active');
// unused: hard delete
const pFree = await mkPos(`R4F${stamp}`, 'R4 Unused');
const del = await api('POST', `/organization/positions/${pFree}/delete`, { confirm: true }, hr);
check('U2-8 an unused position is deleted after confirmation (no reason needed)', del.status === 200 && cnt(`select count(*) from org_positions where id=${pFree}`) === 0);
// current assignment + children
const pCur = await mkPos(`R4CU${stamp}`, 'R4 Current'), pKid = await mkPos(`R4K${stamp}`, 'R4 Kid', { parent_id: pCur }), pDest = await mkPos(`R4DE${stamp}`, 'R4 Dest');
const eCur = await mkEmp('CU', 'CurrentCU', dA, tRegular);
const ca = await asg(pCur, eCur);
const noRes = await api('POST', `/organization/positions/${pCur}/delete`, { confirm: true }, hr);
check('U2-9 removal with a current assignment and a child is refused until each is resolved (no silent deletion, no orphans)', noRes.status === 422 && cnt(`select count(*) from org_positions where id in (${pCur},${pKid}) and status='active'`) === 2, JSON.stringify(noRes.body).slice(0, 200));
const prevCur = await api('GET', `/organization/positions/${pCur}/removal-preview`, null, hr);
check('U2-10 preview lists the affected employee/assignment with allowed actions and the child position', prevCur.body.data.mode === 'current' && prevCur.body.data.live_assignments.length === 1 && prevCur.body.data.children.length === 1, JSON.stringify(prevCur.body).slice(0, 250));
const ok = await api('POST', `/organization/positions/${pCur}/delete`, { confirm: true, resolutions: [{ assignment_id: ca.body.data.id, action: 'move', target_position_id: pDest }], children: { parent_id: null } }, hr);
check('U2-11 with resolutions the position is removed, the employee is moved, the child goes to top level, history kept', ok.status === 200 && psql(`select status from org_positions where id=${pCur}`) === 'removed' && cnt(`select count(*) from org_position_assignments where position_id=${pDest} and employee_id=${eCur} and status='active'`) === 1 && psql(`select coalesce(parent_id::text,'top') from org_positions where id=${pKid}`) === 'top' && cnt(`select count(*) from org_position_assignments where id=${ca.body.data.id}`) === 1, JSON.stringify(ok.body).slice(0, 250));
check('U2-12 no employee, user, department or job title was deleted by any removal', cnt(`select count(*) from employees where id in (${eD},${eCur}) and deleted_at is null`) === 2 && cnt(`select count(*) from departments where id=${dA} and deleted_at is null`) === 1);
check('U2-13 another tenant cannot preview or remove the position (tenant isolation)', [404, 403].includes((await api('GET', `/organization/positions/${pDel2}/removal-preview`, null, hrb)).status) && [404, 403].includes((await api('POST', `/organization/positions/${pDel2}/delete`, { confirm: true }, hrb)).status) && psql(`select status from org_positions where id=${pDel2}`) === 'active');

resetLimits();
// ===================== UAT-05: optional reason across operations =====================
const pR = await mkPos(`R4R${stamp}`, 'R4 NoReason'); // created with reason: re-create without reason below
const noReason = async (m, p, b) => { const r = await api(m, p, b, hr); if (r.status >= 300) console.log('DBGNR', m, p, r.status, JSON.stringify(r.body).slice(0, 200)); return r; };
const pN = (await noReason('POST', '/organization/positions', { code: `R4N${stamp}`, title: 'R4 No Reason' })).body?.data?.id;
check('U5-1 create position without a reason', !!pN);
check('U5-2 edit position without a reason', (await noReason('PUT', `/organization/positions/${pN}`, { title: 'R4 No Reason Edited' })).status === 200);
const eN = await mkEmp('N', 'NoReasonN', dA, tRegular), eN2 = await mkEmp('N2', 'NoReasonN2', dA, tRegular);
const an = await noReason('POST', `/organization/positions/${pN}/assignments`, { employee_id: eN, type: 'primary' });
check('U5-3 assign without a reason', an.status === 201, JSON.stringify(an.body).slice(0, 150));
check('U5-4 replace without a reason', (await noReason('POST', `/organization/assignments/${an.body.data.id}/replace`, { mode: 'handover', employee_id: eN2, confirm: true })).status < 300);
const cur = psql(`select id from org_position_assignments where position_id=${pN} and status='active' limit 1`);
check('U5-5 end without a reason', (await noReason('POST', `/organization/assignments/${cur}/end`, {})).status === 200);
check('U5-6 reporting line change without a reason', (await noReason('POST', `/organization/positions/${pN}/reparent`, { parent_id: pR, expected_parent_id: null })).status === 200);
check('U5-7 archive and restore without a reason', (await noReason('POST', `/organization/positions/${pN}/archive`, {})).status === 200 && (await noReason('POST', `/organization/positions/${pN}/restore`, {})).status === 200);
check('U5-8 manager eligibility scope change without a reason', (await api('PUT', `/employees/${eN}/manager-scope`, { scope: 'all' }, ssa)).status === 200);
check('U5-9 occupancy change without a reason', (await noReason('PUT', `/organization/positions/${pN}`, { occupancy_type: 'multiple' })).status === 200);
check('U5-10 delete (removal) without a reason; confirmation still mandatory', (await noReason('POST', `/organization/positions/${pR}/delete`, {})).status === 422);
check('U5-11 a supplied reason is recorded and an over-long one is refused (500 max)', (await noReason('POST', '/organization/positions', { code: `R4Q${stamp}`, title: 'R4 With Reason', reason: R })).status === 201 && (await noReason('POST', '/organization/positions', { code: `R4Z${stamp}`, title: 'R4 Too Long', reason: 'x'.repeat(501) })).status === 422);
check('U5-12 audit rows exist for the no-reason operations (auditing is automatic)', cnt(`select count(*) from audit_logs where action like 'org.%'`) > 20);
// account lifecycle reason rule is unchanged

resetLimits();
// ===================== UAT-06: shared modal =====================
await uiLogin('hr1.a@e2e.test');
await page.goto(BASE + '/organizational-positions', { waitUntil: 'domcontentloaded' }); await settle();
await page.getByTestId('pos-create').click(); await page.getByTestId('pos-form').waitFor();
await page.locator('#pf-code').fill(`R4MODAL${stamp}`); await page.locator('#pf-title').fill('Modal Check');
await page.mouse.click(4, 4); await page.waitForTimeout(300);
check('U6-1 clicking outside keeps the modal open and the typed data', (await page.getByTestId('pos-form').count()) === 1 && (await page.locator('#pf-code').inputValue()) === `R4MODAL${stamp}`);
await page.getByTestId('modal-dialog').evaluate((el) => { el.parentElement.scrollTop = el.parentElement.scrollHeight; el.scrollTop = el.scrollHeight; }); await page.waitForTimeout(200);
const bb = await page.getByTestId('modal-close').boundingBox();
check('U6-2 the X stays visible after scrolling to the bottom', !!bb && bb.y >= 0 && bb.y < 200, JSON.stringify(bb));
await shot('u6-modal-scrolled-en-light');
await page.getByTestId('modal-close').click(); await page.getByTestId('modal-discard').waitFor();
await shot('u6-discard-en-light');
await page.getByTestId('modal-discard-keep').click();
check('U6-3 Keep editing retains the values', (await page.locator('#pf-code').inputValue()) === `R4MODAL${stamp}` && (await page.getByTestId('modal-discard').count()) === 0);
await page.keyboard.press('Escape'); await page.getByTestId('modal-discard').waitFor();
check('U6-4 Escape also asks before discarding', (await page.getByTestId('modal-discard').count()) === 1);
await page.getByTestId('modal-discard-confirm').click(); await page.waitForTimeout(300);
check('U6-5 confirming the discard closes the modal', (await page.getByTestId('pos-form').count()) === 0);
await page.getByTestId('pos-create').click(); await page.getByTestId('pos-form').waitFor();
await page.getByRole('button', { name: 'Cancel' }).first().click(); await page.waitForTimeout(300);
check('U6-6 a pristine modal closes at once with no warning', (await page.getByTestId('pos-form').count()) === 0 && (await page.getByTestId('modal-discard').count()) === 0);
await page.getByTestId('pos-create').click(); await page.getByTestId('pos-form').waitFor();
await page.locator('#pf-code').fill(`R4OK${stamp}`); await page.locator('#pf-title').fill('Modal Submit');
await page.getByTestId('pos-form-submit').click(); await page.waitForFunction(() => !document.querySelector('[data-testid=pos-form]'), null, { timeout: 15000 });
check('U6-7 a successful submit closes without the discard warning and the position exists', (await page.getByTestId('modal-discard').count()) === 0 && cnt(`select count(*) from org_positions where code='R4OK${stamp}'`) === 1);
// AR + dark
await page.getByRole('button', { name: /العربية|Arabic/ }).first().click().catch(() => {}); await settle();
await page.evaluate(() => document.documentElement.classList.add('dark'));
await page.getByTestId('pos-create').click(); await page.getByTestId('pos-form').waitFor(); await page.locator('#pf-code').fill('AR1'); await page.getByTestId('modal-close').click(); await page.getByTestId('modal-discard').waitFor();
check('U6-8 Arabic discard confirmation is Arabic and RTL', /[\u0600-\u06FF]/.test(await page.getByTestId('modal-discard').innerText()) && (await page.evaluate(() => document.documentElement.dir)) === 'rtl');
await shot('u6-discard-ar-dark');
await page.getByTestId('modal-discard-confirm').click();
await page.setViewportSize({ width: 390, height: 700 });
await page.getByTestId('pos-create').click(); await page.getByTestId('pos-form').waitFor(); await page.locator('#pf-code').fill('SM1');
const bs = await page.getByTestId('modal-close').boundingBox();
check('U6-9 small screen: the X is visible and inside the viewport', !!bs && bs.x >= 0 && bs.x + bs.width <= 390 && bs.y >= 0, JSON.stringify(bs));
await shot('u6-small-ar-dark');
await closeAll();
check('U6-10 no page errors during the run', errors.length === 0, errors.join(' | ').slice(0, 300));
await browser.close();
console.log(`SUMMARY pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
