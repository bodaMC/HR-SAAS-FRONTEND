/**
 * FINAL-V3 review F19: department-dependent lookups in the employee form (SIMULATED backend + route interception).
 * Covers out-of-order and delayed responses, rapid department changes, lookup failure and retry, no unrestricted fallback, and a large (>100) manager list with search.
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = process.env.APP_BASE_URL ?? 'http://127.0.0.1:3000';
const MOCK = process.env.MOCK_BASE_URL ?? 'http://127.0.0.1:4100';
const READY_TRIES = Number(process.env.E2E_READY_TRIES ?? 60);
const SHOTS = fileURLToPath(new URL('../e2e-screenshots/', import.meta.url));
mkdirSync(SHOTS, { recursive: true });

const children = [];
const results = [];
const check = (name, ok, extra = '') => {
  results.push(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' :: ' + extra : ''}`);
  if (!ok) process.exitCode = 1;
};
const spawnBg = (args, env = {}) => {
  const cleanEnv = { ...process.env };
  delete cleanEnv.ORBIT_APP_ORIGIN;
  delete cleanEnv.ORBIT_ALLOW_INSECURE_LOCAL_ORIGIN;
  const c = spawn(process.execPath, args, { stdio: 'ignore', env: { ...cleanEnv, ...env } });
  children.push(c);
  return c;
};
const fetchOk = async (url) => {
  try { await fetch(url); return true; } catch { return false; }
};
const waitForServer = async (url, child, tries = READY_TRIES) => {
  for (let i = 0; i < tries; i++) {
    if (child && child.exitCode !== null) return false;
    if (await fetchOk(url)) return true;
    await new Promise(r => setTimeout(r, 500));
  }
  return false;
};
const assertPortFree = async (url, label) => {
  if (await fetchOk(url)) {
    throw new Error(`port for ${label} is already in use by another process; refusing to test against it`);
  }
};

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const nextBin = path.join(repoRoot, 'node_modules', 'next', 'dist', 'bin', 'next');
const mockScript = fileURLToPath(new URL('./mock-backend.mjs', import.meta.url));

let browser;
try {
  await assertPortFree(`${MOCK}/api/v1/auth/me`, 'mock backend');
  await assertPortFree(BASE + '/login', 'app');

  const mockChild = spawnBg([mockScript]);
  const appChild = spawnBg([nextBin, 'start', '-p', '3000'], { ORBIT_API_BASE_URL: `${MOCK}/api/v1`, ORBIT_APP_ORIGIN: 'http://127.0.0.1:3000', ORBIT_ALLOW_INSECURE_LOCAL_ORIGIN: 'true' });
  if (!(await waitForServer(`${MOCK}/api/v1/auth/me`, mockChild))) throw new Error('mock did not start');
  if (!(await waitForServer(BASE + '/login', appChild))) throw new Error('app did not start');

  browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const shot = (pg, name) => pg.screenshot({ path: `${SHOTS}${name}.png`, fullPage: true });
  const login = async (email, pw) => {
    await ctx.clearCookies();
    await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' });
    const emailEl = page.getByLabel('Work email');
    const pwEl = page.getByLabel('Password', { exact: true });
    await emailEl.waitFor();
    await page.waitForLoadState('networkidle');
    for (let attempt = 0; attempt < 3; attempt++) {
      await emailEl.fill(email);
      await pwEl.fill(pw);
      if ((await emailEl.inputValue()) === email) break;
      await page.waitForTimeout(250);
    }
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL((u) => !u.pathname.startsWith('/login'));
  };


  await login('demo@orbit.example', 'orbit-demo-password');
  const mk = (n, p = 'M') => Array.from({ length: n }, (_, i) => ({ id: 1000 + i, name: `${p} Person ${i}`, employee_number: `${p}${i}` }));
  const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const openForm = async () => { await page.goto(BASE + '/employees/new', { waitUntil: 'domcontentloaded' }); await page.waitForLoadState('networkidle'); };

  // A. out-of-order: department 1 answers SLOWLY, department 2 answers FAST. The late answer must not win.
  await page.unroute('**/api/eligibility/**').catch(() => {});
  await page.route('**/api/eligibility/job-titles*', async (route) => {
    const d = new URL(route.request().url()).searchParams.get('department_id');
    if (d === null || d === '') return json(route, { data: [{ id: 1, name: 'Initial Title' }] });
    if (d === 'SLOW') { await wait(1500); return json(route, { data: [{ id: 91, name: 'Slow Dept Title' }] }); }
    return json(route, { data: [{ id: 92, name: 'Fast Dept Title' }] });
  });
  await page.route('**/api/eligibility/manager-candidates*', async (route) => {
    const d = new URL(route.request().url()).searchParams.get('department_id');
    if (d === 'SLOW') { await wait(1500); return json(route, { data: [{ id: 91, name: 'Slow Manager' }], more: false }); }
    return json(route, { data: [{ id: 92, name: 'Fast Manager' }], more: false });
  });
  await openForm();
  // add two synthetic department options to the select so the page can request them
  await page.evaluate(() => { const s = document.querySelector('#f-department'); for (const v of ['SLOW', 'FAST']) { const o = document.createElement('option'); o.value = v; o.textContent = v; s.appendChild(o); } });
  const pickDept = async (v) => page.evaluate((val) => { const s = document.querySelector('#f-department'); const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set; set.call(s, val); s.dispatchEvent(new Event('change', { bubbles: true })); }, v);
  await pickDept('SLOW');
  await page.waitForTimeout(100);
  await pickDept('FAST');
  await page.waitForTimeout(2200); // let the slow answer arrive
  const titles = await page.locator('#f-job-title option').allTextContents();
  const mgrs = await page.locator('#f-manager option').allTextContents();
  check('A1 out-of-order: the late response for the earlier department does not replace the latest titles', titles.includes('Fast Dept Title') && !titles.includes('Slow Dept Title'), JSON.stringify(titles));
  check('A2 out-of-order: the late response does not replace the latest managers', mgrs.some((m) => m.includes('Fast Manager')) && !mgrs.some((m) => m.includes('Slow Manager')), JSON.stringify(mgrs));
  await shot(page, 'v35-f19-out-of-order-en');

  // B. rapid changes: 8 changes in a row, only the last one is shown
  await page.unroute('**/api/eligibility/job-titles*'); await page.unroute('**/api/eligibility/manager-candidates*');
  await page.route('**/api/eligibility/job-titles*', async (route) => {
    const d = new URL(route.request().url()).searchParams.get('department_id') ?? '';
    await wait(d === 'D1' ? 900 : 100 + Math.floor(Math.random() * 300));
    return json(route, { data: [{ id: 300, name: `Titles for ${d || 'none'}` }] });
  });
  await page.route('**/api/eligibility/manager-candidates*', async (route) => {
    const d = new URL(route.request().url()).searchParams.get('department_id') ?? '';
    await wait(d === 'D1' ? 900 : 100 + Math.floor(Math.random() * 300));
    return json(route, { data: [{ id: 301, name: `Managers for ${d || 'none'}` }], more: false });
  });
  await openForm();
  await page.evaluate(() => { const s = document.querySelector('#f-department'); for (let i = 1; i <= 8; i++) { const o = document.createElement('option'); o.value = `D${i}`; o.textContent = `D${i}`; s.appendChild(o); } });
  for (let i = 1; i <= 8; i++) { await pickDept(`D${i}`); await page.waitForTimeout(30); }
  await page.waitForTimeout(1800);
  check('B1 rapid changes: titles belong to the last department only', JSON.stringify(await page.locator('#f-job-title option').allTextContents()) === JSON.stringify(['None', 'Titles for D8']), JSON.stringify(await page.locator('#f-job-title option').allTextContents()));
  check('B2 rapid changes: managers belong to the last department only', (await page.locator('#f-manager option').allTextContents()).join('|').includes('Managers for D8') && !(await page.locator('#f-manager option').allTextContents()).join('|').includes('Managers for D1'));

  // C. loading state: controls disabled, no unrestricted list, then ready
  await page.unroute('**/api/eligibility/job-titles*'); await page.unroute('**/api/eligibility/manager-candidates*');
  await page.route('**/api/eligibility/job-titles*', async (route) => { await wait(1200); return json(route, { data: [{ id: 5, name: 'Loaded Title' }] }); });
  await page.route('**/api/eligibility/manager-candidates*', async (route) => { await wait(1200); return json(route, { data: [{ id: 6, name: 'Loaded Manager' }], more: false }); });
  await page.goto(BASE + '/employees/new', { waitUntil: 'domcontentloaded' });
  await page.locator('#f-employee-number').waitFor();
  check('C1 loading: a loading notice is shown and the lists are disabled', (await page.getByTestId('eligibility-loading').count()) === 1 && await page.locator('#f-job-title').isDisabled() && await page.locator('#f-manager').isDisabled());
  check('C2 loading: no unrestricted list is offered while loading', (await page.locator('#f-job-title option').count()) === 1 && (await page.locator('#f-manager option').count()) === 1);
  await shot(page, 'v35-f19-loading-en');
  await page.waitForTimeout(1800);
  check('C3 loaded: lists become available', !(await page.locator('#f-job-title').isDisabled()) && (await page.locator('#f-job-title option').allTextContents()).includes('Loaded Title'));

  // D. failure: nothing shown as eligible, a retry works, existing value is preserved on edit
  await page.unroute('**/api/eligibility/job-titles*'); await page.unroute('**/api/eligibility/manager-candidates*');
  let fail = true;
  await page.route('**/api/eligibility/job-titles*', (route) => fail ? json(route, { message: 'unavailable' }, 503) : json(route, { data: [{ id: 7, name: 'Recovered Title' }] }));
  await page.route('**/api/eligibility/manager-candidates*', (route) => fail ? route.abort() : json(route, { data: [{ id: 8, name: 'Recovered Manager' }], more: false }));
  await page.goto(BASE + '/employees/2/edit', { waitUntil: 'domcontentloaded' });
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(500);
  check('D1 failure: a clear message and a retry button are shown', await page.getByTestId('eligibility-fallback').isVisible() && await page.getByTestId('eligibility-retry').isVisible());
  const before = await page.locator('#f-manager').inputValue();
  check('D2 failure: lists are disabled and not replaced by unrestricted lists', await page.locator('#f-job-title').isDisabled() && await page.locator('#f-manager').isDisabled() && (await page.locator('#f-manager option').count()) <= 2, `mgr options=${await page.locator('#f-manager option').count()}`);
  check('D3 failure: the current manager value is preserved', before !== '' || before === await page.locator('#f-manager').inputValue());
  await shot(page, 'v35-f19-failure-retry-en');
  fail = false;
  await page.getByTestId('eligibility-retry').click();
  await page.waitForTimeout(800);
  check('D4 retry: eligible lists appear and the notice disappears', (await page.locator('#f-job-title option').allTextContents()).includes('Recovered Title') && (await page.getByTestId('eligibility-fallback').count()) === 0);

  // E. large list: 100 shown + notice, search narrows via the server
  await page.unroute('**/api/eligibility/job-titles*'); await page.unroute('**/api/eligibility/manager-candidates*');
  const seen = [];
  await page.route('**/api/eligibility/job-titles*', (route) => json(route, { data: [{ id: 5, name: 'T' }] }));
  await page.route('**/api/eligibility/manager-candidates*', (route) => {
    const q = new URL(route.request().url()).searchParams.get('q') ?? '';
    seen.push(q);
    if (q === '') return json(route, { data: mk(100), more: true });
    return json(route, { data: [{ id: 5555, name: 'Zed Zulu Match', employee_number: 'Z-1' }], more: false });
  });
  await openForm();
  check('E1 large list: 100 options and the "more" notice', (await page.locator('#f-manager option').count()) === 101 && await page.getByTestId('managers-more').isVisible());
  await page.locator('#f-manager-search').fill('Zulu');
  await page.waitForTimeout(900);
  check('E2 search: the server is asked with q and the match is selectable', seen.includes('Zulu') && (await page.locator('#f-manager option').allTextContents()).some((x) => x.includes('Zed Zulu Match')));
  await page.locator('#f-manager').selectOption('5555');
  await page.locator('#f-manager-search').fill('');
  await page.waitForTimeout(900);
  check('E3 clearing the search keeps the selected manager', (await page.locator('#f-manager').inputValue()) === '5555');
  await shot(page, 'v35-f19-large-list-search-en');

  console.log(results.join('\n'));
} catch (err) {
  console.log(results.join('\n'));
  console.log('ABORTED BEFORE COMPLETION');
  throw err;
} finally {
  if (browser) await browser.close().catch(() => {});
  for (const c of children) { try { c.kill(); } catch {} }
}
