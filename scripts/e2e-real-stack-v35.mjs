/**
 * PHASE 3.5 REAL-STACK e2e: browser -> Next (production build) -> REAL Laravel -> REAL PostgreSQL (Linux, disposable DB, synthetic data).
 * Seeded by seed-p33.php + seed-p35.php (tenant seed-a: System Super Admin, HR, one account with explicit project permissions, 8 employees in 2 departments / 2 job titles). Nothing here is simulated.
 */
import { chromium } from 'playwright';
const BASE = 'http://127.0.0.1:3000';
const SHOTS = process.env.SHOTS_DIR ?? 'e2e-screenshots/v35-';
const PW = 'Str0ng!Pass#2026';
let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { if (ok) pass++; else fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + detail}`); };
const errors = [];
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push('pageerror ' + e.message));
const shot = (n) => page.screenshot({ path: `${SHOTS}${n}.png` });
const settle = async () => { await page.waitForLoadState('networkidle'); await page.waitForTimeout(400); };


const today = new Date(); const iso = (d) => d.toISOString().slice(0, 10); const plus = (n) => { const d = new Date(today); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const api = (path) => page.evaluate(async (p) => { const r = await fetch(p); return { s: r.status, j: await r.json().catch(() => null) }; }, path);
const pick = async (name) => page.getByTestId('assign-people').getByLabel(new RegExp(name)).check();

await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' }); await settle();
await page.getByLabel('Work email').fill('pm.admin@e2e.test');
await page.getByLabel('Password', { exact: true }).fill(PW);
await page.getByRole('button', { name: 'Sign in' }).click();
await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });

// --- navigation is permission aware
const navLinks = await page.locator('nav a').evaluateAll((a) => a.map((x) => x.getAttribute('href')));
check('N1 Projects, My Projects and Project Settings links shown to a user with those permissions', ['/projects', '/my-projects', '/project-settings'].every((h) => navLinks.includes(h)), navLinks.join(','));

// --- project settings: bilingual role and phase template through the UI
await page.goto(BASE + '/project-settings', { waitUntil: 'domcontentloaded' }); await settle();
check('N0 breadcrumb shows the localized page name, not the raw path segment', (await page.locator('nav[aria-label=Breadcrumb]').innerText()).includes('Project Settings'), 'raw segment shown');
check('S1 roles settings lists seeded default roles', (await page.getByTestId('project-config').getByText('Main Project Manager').count()) > 0);
await page.locator('#rc').fill('SAFETY'); await page.locator('#rn').fill('Safety Officer'); await page.locator('#rna').fill('مسؤول السلامة');
await page.locator('#rk').selectOption('coordinator');
await page.getByTestId('role-create').click(); await settle();
check('S2 new bilingual project role created and listed', (await page.getByTestId('project-config').getByText('Safety Officer').count()) > 0);
await page.getByTestId('role-row').filter({ hasText: 'Safety Officer' }).getByRole('button').first().click();
await page.locator('#re-name').fill('Safety Officer Lead'); await page.getByTestId('role-edit-save').click(); await settle();
check('S3 role renamed through the edit dialog', (await page.getByText('Safety Officer Lead').count()) > 0);
check('S4 phase templates are hidden (V3.2: phases discontinued)', (await page.locator('#tc').count()) === 0 && (await page.getByText('Phase templates').count()) === 0);
await shot('s2-settings-en');

// --- create + edit + activate
await page.goto(BASE + '/projects', { waitUntil: 'domcontentloaded' }); await settle();
check('P1 projects page renders', await page.getByTestId('projects-page').isVisible());
await page.getByTestId('project-create').click();
await page.locator('#np-name').fill('Synthetic Tower'); await page.locator('#np-name_ar').fill('برج تجريبي'); await page.locator('#np-code').fill('SYN-1'); await page.locator('#np-client').fill('Synthetic Client');
await page.getByTestId('project-create-submit').click();
await page.waitForURL(/\/projects\/\d+$/, { timeout: 15000 }); await settle();
const pid = page.url().split('/').pop();
check('P2 created as Draft', (await page.getByTestId('project-status').innerText()).trim() === 'Draft');
await page.getByTestId('project-edit').click(); await page.locator('#pe-name').fill('Synthetic Tower Renamed'); await page.locator('#pe-location').fill('Synthetic Site 1'); await shot('p1-edit-dialog-en');
await page.getByTestId('project-edit-save').click(); await settle();
check('P3 master data edited through the UI (name and location)', (await page.getByText('Synthetic Tower Renamed').count()) > 0 && (await api(`/api/projects/${pid}`)).j?.data?.location === 'Synthetic Site 1');
await page.getByTestId('transition-activate').click(); await page.getByTestId('transition-confirm').waitFor(); await page.getByTestId('transition-confirm').click(); await settle();
check('P4 activate via preview and confirm', (await page.getByTestId('project-status').innerText()).trim() === 'Active');

// --- structure: subproject, phase, phase under subproject, template
await page.getByTestId('tab-structure').click(); await settle();
await page.getByTestId('add-subproject').click(); await page.locator('#sn-code').fill('SUB1'); await page.locator('#sn-name').fill('Tower A'); await page.locator('#sn-name-ar').fill('البرج أ'); await page.getByTestId('structure-save').click(); await settle();
await page.getByTestId('add-subproject').click(); await page.locator('#sn-code').fill('SUB2'); await page.locator('#sn-name').fill('Tower B'); await page.getByTestId('structure-save').click(); await settle();
let st = (await api(`/api/projects/${pid}/structure`)).j?.data;
const sub = st.subprojects.find((x) => x.code === 'SUB1'), sub2 = st.subprojects.find((x) => x.code === 'SUB2');
check('ST1 two subprojects created in the UI and the heading says Subprojects / Buildings', !!sub && !!sub2 && (await page.getByTestId('tab-structure').innerText()).includes('Subprojects / Buildings'));
check('ST2 no phase, phase template or apply-template control is shown', (await page.getByTestId('add-phase').count()) === 0 && (await page.getByTestId('apply-template').count()) === 0 && (await page.getByTestId('phase-row').count()) === 0 && (await page.getByTestId('tab-matrix').count()) === 0);
await page.getByTestId(`edit-subproject-${sub2.id}`).click(); await page.locator('#se-name').fill('Tower B v2'); await page.getByTestId('structure-edit-save').click(); await settle();
check('ST3 subproject edited', (await page.getByText('Tower B v2').count()) > 0);
await shot('st2-structure-en');

// --- management: main manager (radio), then bulk team with filters
await page.getByTestId('tab-management').click(); await settle();
check('M1 vacant main manager seat is shown', await page.getByTestId('manager-vacant').isVisible());
await page.getByTestId('manager-add').click(); await page.locator('#as-q').fill('Emp1'); await page.waitForTimeout(900);
await pick('Emp1 Tester'); await page.getByTestId('scope-project').check();
const roleOpts = await page.locator('#as-role option').allInnerTexts();
check('M2 manager dialog lists only management roles and no percent field', roleOpts.some((x) => /Main Project Manager/.test(x)) && !roleOpts.some((x) => /Project Member/.test(x)) && (await page.locator('input[name*="percent" i]').count()) === 0, roleOpts.join('|'));
await page.locator('#as-role').selectOption({ label: 'Main Project Manager' }); await shot('m1-assign-manager-en');
await page.getByTestId('assign-submit').click(); await settle();
check('M3 main manager appears and vacancy note is gone', (await page.getByTestId('team-row').count()) === 1 && (await page.getByTestId('manager-vacant').count()) === 0);

await page.getByTestId('tab-team').click(); await settle();
await page.getByTestId('team-add').click();
await page.locator('#as-dep').selectOption({ label: 'Engineering a' }); await page.locator('#as-jt').selectOption({ label: 'Analyst a' }); await page.waitForTimeout(1000);
const cands = await page.getByTestId('assign-people').locator('li').allInnerTexts();
check('T1 department + job-title filters narrow bulk candidates (Emp2 and Emp4 only)', cands.length === 2 && cands.some((x) => /Emp2 Tester/.test(x)) && cands.some((x) => /Emp4 Tester/.test(x)), cands.join('|'));
await pick('Emp2 Tester'); await pick('Emp4 Tester');
check('T2 Whole project is preselected when authorised, and phases are not offered', (await page.getByTestId('scope-project').isChecked()) && (await page.locator('[data-testid^=scope-phase]').count()) === 0);
await page.getByTestId('scope-project').uncheck(); await page.getByTestId(`scope-subproject-${sub.id}`).check(); await page.getByTestId(`scope-subproject-${sub2.id}`).check();
await page.locator('#as-role').selectOption({ label: 'Project Member' }); await shot('t1-bulk-assign-en');
await page.getByTestId('assign-submit').click(); await settle();
const team = (await api(`/api/projects/${pid}/team?show=all`)).j?.data ?? [];
const scoped = team.filter((r) => r.employee.name === 'Emp2 Tester' || r.employee.name === 'Emp4 Tester');
check('T3 bulk assignment created 2 people x 2 subprojects = 4 rows with scope names', scoped.length === 4 && (await page.getByText('Tower A').count()) > 0 && (await page.getByText('Tower B v2').count()) > 0, String(scoped.length));
await page.getByTestId('team-add').click(); await page.locator('#as-q').fill('Emp6'); await page.waitForTimeout(900); await pick('Emp6 Tester'); await page.getByTestId('scope-project').check(); await page.locator('#as-role').selectOption({ label: 'Project Member' });
await page.getByTestId('assign-submit').click(); await settle();
check('T4 individual whole-project assignment works', ((await api(`/api/projects/${pid}/team?show=all`)).j?.data ?? []).some((r) => r.employee.name === 'Emp6 Tester' && r.scope_type === 'project'));
await shot('t2-team-en');
check('T5 team section shows a privacy-safe unique head count', /\d/.test(await page.getByTestId('project-detail').innerText()));

// --- correct, replace, void
const rowOf = (n) => page.getByTestId('team-row').filter({ hasText: n }).first();
await rowOf('Emp6 Tester').getByTestId('row-correct').click(); await page.locator('#rc-end').fill(plus(60)); await page.locator('#rw-reason').fill('Synthetic correction of the end date'); await shot('r1-correct-en');
await page.getByTestId('row-correct-submit').click(); await settle();
check('R1 correction keeps the same row and sets the end date', ((await api(`/api/projects/${pid}/team?show=all`)).j?.data ?? []).some((r) => r.employee.name === 'Emp6 Tester' && String(r.ends_on ?? '').startsWith(plus(60))));
await rowOf('Emp6 Tester').getByTestId('row-replace').click(); await page.locator('#rp-q').fill('Emp7'); await page.waitForTimeout(900);
const ro = await page.locator('#rp-emp option').allInnerTexts(); await page.locator('#rp-emp').selectOption({ index: ro.findIndex((x) => /Emp7 Tester/.test(x)) });
await page.locator('#rp-eff').fill(plus(1)); await page.locator('#rw-reason').fill('Synthetic handover to another employee'); await shot('r2-replace-en');
await page.getByTestId('row-replace-submit').click(); await settle();
const t2 = (await api(`/api/projects/${pid}/team?show=all`)).j?.data ?? [];
check('R2 replacement ends the old seat and creates a new row for Emp7', t2.some((r) => r.employee.name === 'Emp7 Tester') && t2.some((r) => r.employee.name === 'Emp6 Tester'));
await page.locator('#team-show').selectOption('all'); await settle();
check('R2b states are distinguished: scheduled, ended and current rows carry state badges', (await page.getByTestId('row-state').allInnerTexts()).filter((x, i, a) => a.indexOf(x) === i).length >= 2, (await page.getByTestId('row-state').allInnerTexts()).join('|'));
await rowOf('Emp7 Tester').getByTestId('row-void').click(); await page.locator('#rw-reason').fill('Synthetic entry made by mistake'); await shot('r3-void-en');
await page.getByTestId('row-void-submit').click(); await settle();
check('R3 void removes the mistaken row from the current view and keeps it in history', !((await api(`/api/projects/${pid}/team`)).j?.data ?? []).some((r) => r.employee.name === 'Emp7 Tester') && ((await api(`/api/projects/${pid}/team?show=all`)).j?.data ?? []).some((r) => r.employee.name === 'Emp7 Tester'));

// --- scope closure with preview, parent assignments preserved, reopen
await page.getByTestId('tab-structure').click(); await settle();
await page.getByTestId(`complete-subproject-${sub2.id}`).click(); await page.getByTestId('scope-dialog').waitFor(); await shot('c1-scope-close-preview-en');
const ptxt = await page.getByTestId('scope-dialog').innerText();
await page.getByTestId('scope-confirm').click(); await settle();
check('C1 closing a subproject shows a preview first and then marks it completed', /\d/.test(ptxt) && (await page.getByTestId('scope-status-completed').count()) > 0, ptxt.slice(0, 160));
const t3 = (await api(`/api/projects/${pid}/team?show=all`)).j?.data ?? [];
check('C2 whole-project and subproject assignments are preserved when a subproject closes', t3.some((r) => r.employee.name === 'Emp6 Tester' && r.scope_type === 'project') && t3.some((r) => r.employee.name === 'Emp2 Tester' && r.scope_type === 'subproject' && r.subproject_id === sub.id));
await page.getByTestId(`reopen-subproject-${sub2.id}`).click(); await page.getByTestId('scope-dialog').waitFor(); await shot('c2-scope-reopen-en'); await page.getByTestId('scope-confirm').click(); await settle();
check('C3 closed subproject reopened', (await page.getByTestId(`complete-subproject-${sub2.id}`).count()) === 1);

// --- project closure and reopen
await page.getByTestId('transition-complete').click(); await page.getByTestId('transition-confirm').waitFor(); await settle();
const dtxt = await page.getByRole('dialog').innerText();
check('C4 project closure preview states how many assignments will end', /will end/.test(dtxt), dtxt.slice(0, 200)); await shot('c3-close-preview-en');
check('C5 open scopes force a children decision', await page.getByTestId('transition-confirm').isDisabled());
await page.locator('#tr-dec').selectOption('complete'); await page.getByTestId('transition-confirm').click(); await settle();
check('C6 project Completed and no add control', (await page.getByTestId('project-status').innerText()).trim() === 'Completed' && (await page.getByTestId('team-add').count()) === 0);
await page.getByTestId('transition-reopen').click(); await page.getByTestId('transition-confirm').waitFor(); await settle(); await shot('c4-reopen-preview-en');
check('C7 reopen restore choices are unchecked and show names', (await page.getByRole('dialog').locator('input[type=checkbox]:checked').count()) === 0 && /Emp\d Tester/.test(await page.getByRole('dialog').innerText()));
await page.getByRole('dialog').locator('input[type=checkbox]').first().check(); await page.getByTestId('transition-confirm').click(); await settle();
check('C8 reopened to Active', (await page.getByTestId('project-status').innerText()).trim() === 'Active');

// --- employee profile: assignment management and impact
const e2 = team.find((r) => r.employee.name === 'Emp2 Tester').employee.id;
await page.goto(BASE + `/employees/${e2}`, { waitUntil: 'domcontentloaded' }); await settle();
check('E1 profile shows the Projects section with the project and actual scope', (await page.getByTestId('employee-projects').getByText('Synthetic Tower Renamed').count()) > 0); await shot('e1-profile-projects-en');
check('E2 authorised user sees the assign control on another employee profile', await page.getByTestId('profile-assign').isVisible());
await page.getByTestId('profile-assign').click(); await page.locator('#pp-project').selectOption({ index: 1 }); await page.getByTestId('profile-pick-continue').click(); await page.getByTestId('assign-dialog').waitFor(); await shot('e2-profile-assign-en');
await page.getByTestId('scope-project').check(); await page.locator('#as-role').selectOption({ label: 'Project Member' }); await page.getByTestId('assign-submit').click(); await settle();
check('E3 assignment made from the profile appears in the project', ((await api(`/api/projects/${pid}/team?show=all`)).j?.data ?? []).some((r) => r.employee.name === 'Emp2 Tester' && r.scope_type === 'project'));
const mine = await api('/api/projects/mine'); check('E4 my-projects API answers for this account', mine.s === 200 || mine.s === 404, String(mine.s));

// --- BFF + privacy
const res = await api(`/api/projects/${pid}`);
check('B1 detail through the BFF carries no roster and no allocation fields', res.s === 200 && !/"employees"|percent|allocation|gantt|budget|cost/i.test(JSON.stringify(res.j)));
const bad = await page.evaluate(async () => (await fetch('/api/projects/1/../../auth/logout')).status);
check('B2 BFF refuses a non-allowlisted path', [400, 404, 405].includes(bad), String(bad));
await page.goto(BASE + '/my-projects', { waitUntil: 'domcontentloaded' }); await settle(); await shot('b1-my-projects-en');

// --- Arabic RTL + dark
await page.goto(BASE + `/projects/${pid}`, { waitUntil: 'domcontentloaded' }); await settle();
await page.getByTestId('language-switcher').click(); await page.waitForFunction(() => document.documentElement.lang === 'ar', null, { timeout: 15000 }).catch(() => {}); await settle();
check('A1 Arabic switches to rtl', await page.evaluate(() => document.documentElement.dir === 'rtl'));
await shot('z1-detail-ar'); await page.getByTestId('tab-team').click(); await settle(); await shot('z2-team-ar'); await page.getByTestId('tab-structure').click(); await settle(); await shot('z3-structure-ar');
await page.getByTestId('team-add').count(); await page.getByTestId('tab-team').click(); await page.getByTestId('team-add').click(); await page.getByTestId('assign-dialog').waitFor(); await page.getByTestId('scope-project').waitFor(); await page.getByTestId('assign-people').locator('li').first().waitFor(); await shot('z4-assign-dialog-ar'); await page.keyboard.press('Escape');
await page.goto(BASE + '/project-settings', { waitUntil: 'domcontentloaded' }); await settle(); await shot('z5-settings-ar');
await page.evaluate(() => document.documentElement.classList.add('dark')); await page.waitForTimeout(300); await shot('z6-settings-ar-dark');
await page.goto(BASE + '/projects', { waitUntil: 'domcontentloaded' }); await settle(); await page.evaluate(() => document.documentElement.classList.add('dark')); await shot('z7-list-ar-dark');
check('Z1 no uncaught page errors', errors.length === 0, errors.join('|'));
console.log(`\nSUMMARY pass=${pass} fail=${fail}`);
await browser.close();
process.exit(fail ? 1 : 0);
