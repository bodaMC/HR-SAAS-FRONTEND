/**
 * PHASE 4.1 FINAL synthetic browser QA: real Next build -> real Laravel -> real PostgreSQL (disposable conure_qa_browser).
 * Tenant seed-b has NO saved route, so this run exercises the default route: substitute, direct manager, project manager.
 */
import { chromium } from 'playwright';
const BASE = process.env.CONURE_BROWSER_BASE_URL;
if (!BASE || !/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE)) throw new Error('Use the isolated harness loopback URL.');
const SHOTS = process.env.SHOTS_DIR ?? 'e2e-screenshots/v41f-';
const PW = 'Str0ng!Pass#2026';
let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { if (ok) pass++; else fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + detail}`); };
const errors = [];
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH });
const plus = (n) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const workingDay = (n) => { let d = plus(n); for (let i = 0; i < 10; i++) { const wd = new Date(d + 'T00:00:00Z').getUTCDay(); if (wd !== 5 && wd !== 6) break; d = plus(n + i + 1); } return d; };
const day = workingDay(9);
async function session(email, locale = 'en') {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1200 } });
  await ctx.addCookies([{ name: 'conure_locale', value: locale, domain: '127.0.0.1', path: '/' }]);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('pageerror ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console ' + m.text().slice(0, 160)); });
  const settle = async () => { await page.waitForLoadState('networkidle'); await page.waitForTimeout(350); };
  await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' }); await settle();
  await page.locator('input[type="email"]').fill(email); await page.locator('input[type="password"]').fill(PW);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
  return { page, settle };
}
async function approveFirst(email) {
  const { page, settle } = await session(email);
  await page.goto(BASE + '/approvals', { waitUntil: 'domcontentloaded' }); await settle();
  const n = await page.locator('[data-testid^="ac-item-leave-"]').count();
  if (n === 1) { await page.locator('[data-testid^="ac-approve-"]').first().click(); await settle(); await page.getByTestId('ac-confirm').click(); await settle(); }
  return { n, ok: n === 1 && (await page.getByTestId('ac-ok').innerText()).includes('Step approved'), page, settle };
}

// 1. HR role, empty state (no requests exist yet in this tenant)
{
  const { page, settle } = await session('hr1.b@e2e.test');
  await page.goto(BASE + '/request-management', { waitUntil: 'domcontentloaded' }); await settle();
  check('E1 HR request management opens with an empty state', (await page.getByTestId('hr-requests').count()) === 1 && (await page.locator('[data-testid^="hr-row-"]').count()) === 0);
  await page.screenshot({ path: `${SHOTS}hr-empty.png`, fullPage: true });
}
// 2. Leave types: field-level error on a duplicate code
{
  const { page, settle } = await session('ssa.b@e2e.test');
  await page.goto(BASE + '/leave-types', { waitUntil: 'domcontentloaded' }); await settle();
  await page.locator('#lt-name').fill('Study leave'); await page.locator('#lt-code').fill('STUDY'); await page.getByTestId('lt-create').click(); await settle();
  check('T1 a leave type is created', (await page.getByTestId('lt-ok').count()) === 1);
  await page.locator('#lt-name').fill('Study leave again'); await page.locator('#lt-code').fill('STUDY'); await page.getByTestId('lt-create').click(); await settle();
  const body = await page.getByTestId('leave-types').innerText();
  check('T2 a duplicate code shows an actionable field error', body.includes('Check the code'), body.slice(0, 300));
  await page.screenshot({ path: `${SHOTS}leave-types-error.png`, fullPage: true });
}
// 3. Employee submits on the DEFAULT route (no saved route): project is required, preview shows substitute, manager, project manager
const emp = await session('emp.b@e2e.test');
{
  const { page, settle } = emp;
  await page.goto(BASE + '/my-requests', { waitUntil: 'domcontentloaded' }); await settle();
  const types = await page.evaluate(async () => (await (await fetch('/api/approvals/leave-types')).json()).data);
  const special = types.find((t) => t.code === 'SPECIAL');
  await page.getByTestId('mr-new').click(); await settle();
  await page.locator('#nr-leave-type').selectOption(String(special.id));
  await page.locator('#nr-start').fill(day); await page.locator('#nr-end').fill(day); await settle();
  await page.locator('#nr-substitute').selectOption({ label: 'Restricted Tenantb' }); await settle();
  // Auto-selection refreshes the preview asynchronously; compare it only after the matching preview is ready.
  await page.getByTestId('nr-step-3').waitFor();
  await page.waitForFunction(() => !document.querySelector('[data-testid="mr-submit"]')?.disabled, null, { timeout: 20000 });
  const step = async (n) => ((await page.getByTestId(`nr-step-${n}`).count()) ? await page.getByTestId(`nr-step-${n}`).innerText() : '');
  const s2t = await step(2), s3t = await step(3);
  check('D1 the default route preview lists the project manager as its own step', s3t.includes('Hr2 Tenantb') && /Project/i.test(s3t), s3t);
  check('D2 the default route preview lists the direct manager as its own step', s2t.includes('Mgr Tenantb'), s2t);
  await page.screenshot({ path: `${SHOTS}default-route-form.png`, fullPage: true });
  await page.getByTestId('mr-submit').click(); await settle();
  check('D3 the request is submitted on the default route', (await page.getByTestId('mr-ok').count()) === 1, (await page.getByRole('dialog').count()) ? await page.getByRole('dialog').innerText() : '');
}
// 4. Substitute, direct manager, then project manager approve in order
const s1 = await approveFirst('restricted.b@e2e.test'); check('C1 the substitute approves first', s1.ok, `n=${s1.n}`);
const s2 = await approveFirst('mgr.b@e2e.test'); check('C2 the direct manager approves second', s2.ok, `n=${s2.n}`);
const s3 = await approveFirst('hr2.b@e2e.test'); check('C3 the project manager approves last', s3.ok, `n=${s3.n}`);
await s3.page.screenshot({ path: `${SHOTS}pm-approved.png`, fullPage: true });
// 5. Bell: server unread count, then mark all read
{
  const { page, settle } = emp;
  await page.goto(BASE + '/my-requests', { waitUntil: 'domcontentloaded' }); await settle();
  const before = await page.getByTestId('notif-count').count();
  check('B1 the bell shows an unread count', before === 1, 'count badge missing');
  await page.getByTestId('notif-bell').click(); await settle();
  await page.screenshot({ path: `${SHOTS}bell-open.png`, fullPage: true });
  await page.getByTestId('notif-read-all').click(); await settle();
  check('B2 marking all read clears the count from the server total', (await page.getByTestId('notif-count').count()) === 0);
  check('B3 no mutation error is shown after a successful mark', (await page.getByTestId('notif-action-failed').count()) === 0);
  const r = await page.evaluate(async () => (await fetch('/api/approvals/notifications')).status);
  check('B4 notifications endpoint answers', r === 200, String(r));
}
// 6. Arabic RTL form for the same employee
{
  const ar = await session('emp.b@e2e.test', 'ar');
  await ar.page.goto(BASE + '/my-requests', { waitUntil: 'domcontentloaded' }); await ar.settle();
  await ar.page.getByTestId('mr-new').click(); await ar.settle();
  check('L1 the Arabic request form is right to left', (await ar.page.locator('html').getAttribute('dir')) === 'rtl');
  await ar.page.screenshot({ path: `${SHOTS}arabic-form.png`, fullPage: true });
}
// The one deliberate duplicate leave type (T2) is a real 422 the browser logs; it is the only expected console error.
const unexpected = errors.filter((e) => !/status of 422/.test(e));
check('Z1 no unexpected page or console errors', unexpected.length === 0, unexpected.slice(0, 4).join(' | '));
console.log(`RESULT ${pass} passed, ${fail} failed`);
await browser.close();
process.exitCode = fail === 0 ? 0 : 1;
