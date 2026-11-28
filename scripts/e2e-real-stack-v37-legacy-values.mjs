/**
 * PHASE 3.4 FINAL-V3 R3 REAL-STACK e2e (review F19-R2): existing stored manager and job title values are kept when an employee is opened or edited
 * without changing the department; incompatible legacy values are flagged; an explicit department change applies the eligibility rules.
 * Browser -> Next (production build) -> REAL Laravel -> REAL PostgreSQL, synthetic data (seeded by seed-p33.php + seed-org-p34.php).
 * The incompatible legacy values are written with SQL because the API refuses to create them (that is how legacy data looks).
 */
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';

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
const ssa = await tokenOf('ssa.a@e2e.test');
const stamp = Date.now().toString().slice(-6);
const mkDept = async (name) => { const r = await api('POST', '/departments', { name }, ssa); if (r.status !== 201) throw new Error('dept ' + name + ' ' + r.status + JSON.stringify(r.body)); return r.body.data.id; };
const mkTitle = async (name, mode, ids = []) => { const r = await api('POST', '/job-titles', { name, department_availability: mode, department_ids: ids }, ssa); if (r.status !== 201) throw new Error('title ' + name + ' ' + r.status + JSON.stringify(r.body)); return r.body.data.id; };
const mkEmp = async (n, first, dept, title, extra = {}) => { const r = await api('POST', '/employees', { employee_number: `V3-${stamp}-${n}`, first_name: first, last_name: 'Synth', email: `v3.${stamp}.${n}@e2e.test`, department_id: dept, job_title_id: title, ...extra }, ssa); if (r.status !== 201) throw new Error('emp ' + first + ' ' + r.status + JSON.stringify(r.body)); return r.body.data.id; };
const phoneOf = (id) => psql(`select coalesce(phone,'') from employees where id=${id}`);
const col = (id, c) => psql(`select coalesce(${c}::text,'') from employees where id=${id}`);

await uiLogin('hr1.a@e2e.test');
const dX = await mkDept(`R3 Home ${stamp}`), dY = await mkDept(`R3 Other ${stamp}`), dZ = await mkDept(`R3 Target ${stamp}`);
const tY = await mkTitle(`R3 Only-Other ${stamp}`, 'selected', [dY]);
const tAll = await mkTitle(`R3 Everywhere ${stamp}`, 'all');
const mgrY = await mkEmp('MY', 'OtherDeptMgr', dY, tAll);
const legacyEmp = await mkEmp('E1', 'LegacyEmp', dX, tAll);
// legacy state: a job title that is not available for the employee's department and a manager from an unrelated department (no scope)
psql(`update employees set job_title_id=${tY}, manager_id=${mgrY}, phone='+201000000111' where id=${legacyEmp}`);
const reqs = [];
page.on('request', (r) => { if (r.url().includes('/api/eligibility/')) reqs.push(r.url()); });
const open = async () => { await page.goto(BASE + `/employees/${legacyEmp}/edit`, { waitUntil: 'domcontentloaded' }); await page.waitForLoadState('networkidle'); await page.waitForTimeout(800); };

await open();
check('R3-1 opening the edit form keeps the stored job title', (await page.locator('#f-job-title').inputValue()) === String(tY), await page.locator('#f-job-title').inputValue());
check('R3-2 opening the edit form keeps the stored manager', (await page.locator('#f-manager').inputValue()) === String(mgrY), await page.locator('#f-manager').inputValue());
check('R3-3 the incompatible legacy values are flagged (notice + "not available for this department" labels)', (await page.getByTestId('legacy-incompatible-notice').count()) === 1 && /not available/i.test(await page.locator('#f-job-title option:checked').textContent()) && /not available/i.test(await page.locator('#f-manager option:checked').textContent()));
check('R3-4 nothing was cleared (no "cleared" notices)', (await page.locator('[data-testid^=notice-cleared]').count()) === 0);
await page.getByTestId('legacy-incompatible-notice').scrollIntoViewIfNeeded(); await shot('r3-legacy-values-kept-en');

// phone-only edit
await page.locator('#f-phone').fill('+201000000222');
await page.getByRole('button', { name: /save changes/i }).click();
await page.waitForURL((u) => /\/employees\/\d+$/.test(u.pathname), { timeout: 15000 }).catch(() => {});
await page.waitForTimeout(500);
check('R3-5 saving a phone-only edit succeeds', phoneOf(legacyEmp) === '+201000000222', 'phone=' + phoneOf(legacyEmp) + ' url=' + page.url());
check('R3-6 the incompatible legacy job title is still stored after the phone-only edit', col(legacyEmp, 'job_title_id') === String(tY), col(legacyEmp, 'job_title_id'));
check('R3-7 the incompatible legacy manager is still stored after the phone-only edit', col(legacyEmp, 'manager_id') === String(mgrY), col(legacyEmp, 'manager_id'));

// lookup failure then retry: values preserved throughout
await open();
let failIt = true;
await page.route('**/api/eligibility/**', (route) => failIt ? route.abort() : route.continue());
await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForLoadState('networkidle'); await page.waitForTimeout(800);
check('R3-8 during a failed lookup the stored values are kept and nothing is cleared', (await page.getByTestId('eligibility-retry').count()) === 1 && (await page.locator('#f-job-title').inputValue()) === String(tY) && (await page.locator('#f-manager').inputValue()) === String(mgrY));
failIt = false;
await page.getByTestId('eligibility-retry').click(); await page.waitForTimeout(1200);
check('R3-9 after Retry the stored values are still kept (not cleared by the eligibility rules)', (await page.locator('#f-job-title').inputValue()) === String(tY) && (await page.locator('#f-manager').inputValue()) === String(mgrY) && (await page.locator('[data-testid^=notice-cleared]').count()) === 0);
await page.unroute('**/api/eligibility/**');

// a manager search must not clear the selection either
await page.locator('#f-manager-search').fill('zzzz-no-match'); await page.waitForTimeout(900);
check('R3-10 a manager search that matches nobody does not clear the stored manager', (await page.locator('#f-manager').inputValue()) === String(mgrY));
await page.locator('#f-manager-search').fill(''); await page.waitForTimeout(900);

// explicit department change applies the rules
await page.selectOption('#f-department', String(dZ)); await page.waitForTimeout(1500);
const titlesAfter = await page.locator('#f-job-title option').allTextContents();
check('R3-11 choosing another department clears the incompatible job title and says so', (await page.locator('#f-job-title').inputValue()) === '' && (await page.getByTestId('notice-clearedJobTitle').count()) === 1, JSON.stringify(titlesAfter));
check('R3-12 choosing another department clears the incompatible manager and says so', (await page.locator('#f-manager').inputValue()) === '' && (await page.getByTestId('notice-clearedManager').count()) === 1);
check('R3-13 the job title list for the new department is filtered (the other-department-only title is not offered)', !titlesAfter.some((x) => x.includes('Only-Other')) && titlesAfter.some((x) => x.includes('Everywhere')), JSON.stringify(titlesAfter));
await shot('r3-department-change-clears-en');
check('R3-14 nothing was saved by the department change itself', col(legacyEmp, 'job_title_id') === String(tY) && col(legacyEmp, 'manager_id') === String(mgrY));

// pending debounced search vs a department change
await open();
reqs.length = 0;
await page.locator('#f-manager-search').fill('Pending');
await page.selectOption('#f-department', String(dY)); // within the 250 ms debounce window
await page.waitForTimeout(1500);
const stale = reqs.filter((u) => u.includes('manager-candidates') && u.includes('q=Pending'));
check('R3-15 a pending debounced search never runs after a department change', stale.length === 0, stale.join(' | '));
check('R3-16 the search box is reset and the manager list belongs to the new department', (await page.locator('#f-manager-search').inputValue()) === '' && reqs.some((u) => u.includes('manager-candidates') && u.includes(`department_id=${dY}`)));

check('No page errors in any browser session', errors.length === 0, errors.slice(0, 3).join(' | '));
console.log(`SUMMARY pass=${pass} fail=${fail}`);
await browser.close();
process.exit(fail ? 1 : 0);
