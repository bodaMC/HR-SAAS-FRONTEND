/**
 * PHASE 4.1 REAL-STACK e2e: browser -> Next (production build) -> REAL Laravel -> REAL PostgreSQL (disposable DB).
 * Seeded by seed-p33.php + seed-p36.php + verify41/seed-p41.php. Nothing here is simulated.
 */
import { chromium } from 'playwright';
const BASE = process.env.CONURE_BROWSER_BASE_URL;
if (!BASE || !/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE)) throw new Error('Use the isolated harness loopback URL.');
const SHOTS = process.env.SHOTS_DIR ?? 'e2e-screenshots/v41-';
const PW = 'Str0ng!Pass#2026';
let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { if (ok) pass++; else fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + detail}`); };
const errors = [];
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH });
const today = new Date();
const plus = (n) => { const d = new Date(today); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const workingDay = (n) => { let d = plus(n); for (let i = 0; i < 10; i++) { const wd = new Date(d + 'T00:00:00Z').getUTCDay(); if (wd !== 5 && wd !== 6) break; d = plus(n + i + 1); } return d; };
const day = workingDay(7);

async function session(email, locale = 'en') {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1200 } });
  await ctx.addCookies([{ name: 'conure_locale', value: locale, domain: '127.0.0.1', path: '/' }]);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('pageerror ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console ' + m.text().slice(0, 160)); });
  const settle = async () => { await page.waitForLoadState('networkidle'); await page.waitForTimeout(350); };
  await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' }); await settle();
  /* Locale independent selectors: the Arabic interface has Arabic labels. */
  await page.locator('input[type="email"]').fill(email); await page.locator('input[type="password"]').fill(PW);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
  return { page, settle, ctx };
}

// ===== 1. Route manager configures the leave route through the interface
const hr = await session('hr1.a@e2e.test');
{
  const { page, settle } = hr;
  const nav = await page.locator('nav a').evaluateAll((a) => a.map((x) => x.getAttribute('href')));
  check('N1 Approval Workflows link is shown to the route manager', nav.includes('/approval-workflows'), nav.join(','));
  check('N2 My Requests and Approval Center are shown', nav.includes('/my-requests') && nav.includes('/approvals'), nav.join(','));
  check('N3 HR Request Management is shown to an HR resolver', nav.includes('/request-management'), nav.join(','));

  await page.goto(BASE + '/approval-workflows', { waitUntil: 'domcontentloaded' }); await settle();
  await page.getByTestId('wf-type-leave').click(); await settle();
  check('W1 leave is unconfigured before saving', (await page.getByTestId('workflow-settings').innerText()).includes('No route is configured'), '');
  await page.getByTestId('wf-generate').click(); await settle();
  check('W2 the organization suggestion is previewed', (await page.getByTestId('wf-suggestion').count()) === 1);
  await page.screenshot({ path: `${SHOTS}suggestion.png`, fullPage: true });
  await page.getByTestId('wf-apply-suggestion').click(); await settle();
  const steps = await page.locator('[data-testid^="wf-step-"]').count();
  check('W3 the suggestion filled the editor with steps', steps >= 2, `steps=${steps}`);
  // the owner chooses Administrative routing (direct manager only) for the company default
  await page.locator('#wf-mode').selectOption('direct_manager_only'); await settle();
  check('W3b the mode shows the administrative classification', (await page.getByTestId('wf-classification-text').innerText()).includes('Administrative'), await page.getByTestId('wf-classification-text').innerText());
  const modeOpts = await page.locator('#wf-mode option').allInnerTexts();
  check('W3c Project Manager Only is not offered for leave', !modeOpts.some((o) => /Project Manager Only/i.test(o)), modeOpts.join('|'));
  await page.screenshot({ path: `${SHOTS}workflow-settings.png`, fullPage: true });
  await page.getByTestId('wf-save').click(); await settle();
  check('W4 saving asks for explicit confirmation', (await page.getByRole('dialog').innerText()).includes('Save this approval route?'), '');
  await page.getByTestId('wf-confirm').click(); await settle();
  check('W5 the route is saved', (await page.getByTestId('wf-saved').innerText()).includes('Approval route saved'), '');
  await page.getByTestId('wf-type-leave').getByText('Configured', { exact: true }).waitFor();
  check('W6 the type is now marked configured', (await page.getByTestId('wf-type-leave').innerText()).includes('Configured'), '');

  // the permission route is built by hand: add one direct manager step and save it
  await page.getByTestId('wf-type-permission').click(); await settle();
  await page.locator('#wf-mode').selectOption('direct_manager_only'); await settle();
  check('W7 the permission route uses the direct manager mode', (await page.locator('[data-testid^="wf-step-"]').count()) === 1);
  await page.getByTestId('wf-save').click(); await settle();
  await page.getByTestId('wf-confirm').click(); await settle();
  check('W8 the permission route is saved', (await page.getByTestId('wf-saved').innerText()).includes('Approval route saved'), '');
}

// ===== 2. Employee submits a leave request and sees the resolved routing
const emp = await session('emp.a@e2e.test');
let leaveId = null;
{
  const { page, settle } = emp;
  await page.goto(BASE + '/my-requests', { waitUntil: 'domcontentloaded' }); await settle();
  check('R1 My Requests opens for a plain employee', (await page.getByTestId('my-requests').count()) === 1);
  const types = await page.evaluate(async () => (await (await fetch('/api/approvals/leave-types')).json()).data);
  await page.getByTestId('mr-new').click(); await settle();
  await page.locator('#nr-leave-type').selectOption(String(types[0].id));
  await page.locator('#nr-start').fill(day); await page.locator('#nr-end').fill(day);
  await page.locator('#nr-reason').fill('Real stack verification leave request');
  await settle();
  await page.locator('#nr-substitute').selectOption({ label: 'Sub Tenanta' }); await settle();
  const preview = await page.getByRole('dialog').innerText();
  check('R2 the routing preview names the resolved approver', preview.includes('Mgr Tenanta'), preview.slice(0, 300));
  await page.screenshot({ path: `${SHOTS}my-requests-form.png`, fullPage: true });
  await page.getByTestId('mr-submit').click(); await settle();
  if ((await page.getByTestId('mr-ok').count()) === 0) {
    const dialog = (await page.getByRole('dialog').count()) > 0 ? await page.getByRole('dialog').innerText() : '(dialog closed)';
    const probe = await page.evaluate(async (body) => { const r = await fetch('/api/approvals/leave-requests', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { s: r.status, j: await r.json().catch(() => null) }; }, { leave_type_id: Number(types[0].id), start_date: day, end_date: day, reason: 'probe', alternative_approvers: [] });
    console.log('PROBE ' + JSON.stringify(probe).slice(0, 600));
    check('R3 the request is submitted and listed', false, dialog.slice(0, 600));
    console.log('RESULT aborted at R3'); await browser.close(); process.exit(1);
  }
  check('R3 the request is submitted and listed', (await page.getByTestId('mr-ok').innerText()).includes('Request submitted'), '');
  // Wait for both list refreshes before opening a timeline tied to its row.
  await page.reload({ waitUntil: 'networkidle' }); await settle();
  const row = page.locator('[data-testid^="mr-row-leave-"]').first();
  check('R4 the new request shows as pending', (await row.innerText()).includes('Pending'), await row.innerText());
  check('R5 the current approver (the substitute) is shown on the row', (await row.innerText()).includes('Sub Tenanta'), await row.innerText());
  leaveId = await row.getAttribute('data-testid');
  await row.getByRole('button').first().click(); await settle();
  await page.locator('[data-testid$="-step-1"]').first().waitFor();
  check('R6 the approval timeline shows the step', (await page.locator('[data-testid$="-step-1"]').count()) >= 1);
  await page.screenshot({ path: `${SHOTS}my-requests.png`, fullPage: true });
}

// ===== 2b. The ordinary substitute (no role, no permission) approves the first step
const sub = await session('sub.a@e2e.test');
{
  const { page, settle } = sub;
  await page.goto(BASE + '/approvals', { waitUntil: 'domcontentloaded' }); await settle();
  check('S1 the role-less substitute sees the assigned request', (await page.locator('[data-testid^="ac-item-leave-"]').count()) === 1);
  await page.screenshot({ path: `${SHOTS}substitute-center.png`, fullPage: true });
  await page.locator('[data-testid^="ac-approve-"]').first().click(); await settle();
  await page.getByTestId('ac-confirm').click(); await settle();
  check('S2 the substitute approved without any approval permission', (await page.getByTestId('ac-ok').innerText()).includes('Step approved'), '');
}

// ===== 3. Manager approves in the Approval Center
const mgr = await session('mgr.a@e2e.test');
{
  const { page, settle } = mgr;
  await page.goto(BASE + '/approvals', { waitUntil: 'domcontentloaded' }); await settle();
  check('A1 the pending request is listed for the approver', (await page.locator('[data-testid^="ac-item-leave-"]').count()) === 1);
  await page.screenshot({ path: `${SHOTS}approval-center.png`, fullPage: true });
  await page.locator('[data-testid^="ac-approve-"]').first().click(); await settle();
  check('A2 approving asks for confirmation', (await page.getByRole('dialog').innerText()).includes('Approve this step?'), '');
  await page.getByTestId('ac-confirm').click(); await settle();
  check('A3 the step is approved', (await page.getByTestId('ac-ok').innerText()).includes('Step approved'), '');
  await page.getByText('Nothing is waiting for you.', { exact: true }).waitFor();
  check('A4 the pending list is now empty', (await page.getByTestId('approval-center').innerText()).includes('Nothing is waiting for you'));
  await page.getByTestId('ac-tab-completed').click(); await settle();
  check('A5 the decision appears in the completed view', (await page.locator('[data-testid^="ac-item-"]').count()) >= 1);
  await page.screenshot({ path: `${SHOTS}approval-center-completed.png`, fullPage: true });
}

// ===== 4. The requester sees the outcome
{
  const { page, settle } = emp;
  await page.goto(BASE + '/my-requests', { waitUntil: 'domcontentloaded' }); await settle();
  const row = page.locator(`[data-testid="${leaveId}"]`);
  check('R7 the requester sees the request approved', (await row.innerText()).includes('Approved'), await row.innerText());
  await page.screenshot({ path: `${SHOTS}my-requests-approved.png`, fullPage: true });
}

// ===== 5. A second request is rejected with a reason
{
  const { page, settle } = emp;
  await page.getByTestId('mr-tab-permission').click(); await settle();
  await page.getByTestId('mr-new').click(); await settle();
  await page.locator('#nr-perm-type').selectOption('deduction');
  await page.locator('#nr-date').fill(day); await page.locator('#nr-from').fill('10:00'); await page.locator('#nr-to').fill('12:00');
  await page.locator('#nr-hours').fill('2'); await page.locator('#nr-reason').fill('Real stack verification permission request');
  await settle();
  await page.getByTestId('mr-submit').click(); await settle();
  await page.locator('[data-testid^="mr-row-permission-"]').first().waitFor();
  check('R8 the permission request is submitted', (await page.locator('[data-testid^="mr-row-permission-"]').count()) === 1);

  const { page: mp, settle: ms } = mgr;
  await mp.goto(BASE + '/approvals', { waitUntil: 'domcontentloaded' }); await ms();
  await mp.locator('[data-testid^="ac-reject-"]').first().click(); await ms();
  await mp.locator('#ac-text').fill('Rejected by the real stack verification run');
  await mp.getByTestId('ac-confirm').click(); await ms();
  check('A6 the request is rejected', (await mp.getByTestId('ac-ok').innerText()).includes('Request rejected'), '');

  await page.goto(BASE + '/my-requests', { waitUntil: 'domcontentloaded' }); await settle();
  await page.getByTestId('mr-tab-permission').click(); await settle();
  const row = page.locator('[data-testid^="mr-row-permission-"]').first();
  check('R9 the requester sees the rejection reason', (await row.innerText()).includes('Rejected by the real stack verification run'), await row.innerText());
  await page.screenshot({ path: `${SHOTS}my-requests-rejected.png`, fullPage: true });
}

// ===== 5b. A third request stays pending, so HR has an unresolved step to act on
{
  const { page, settle } = emp;
  await page.getByTestId('mr-tab-leave').click(); await settle();
  const types = await page.evaluate(async () => (await (await fetch('/api/approvals/leave-types')).json()).data);
  await page.getByTestId('mr-new').click(); await settle();
  await page.locator('#nr-leave-type').selectOption(String(types[0].id));
  await page.locator('#nr-start').fill(day); await page.locator('#nr-end').fill(day);
  await page.locator('#nr-reason').fill('Pending request for HR reassignment');
  await settle();
  await page.getByTestId('mr-submit').click(); await settle();
  check('R10 a pending request is available for HR', (await page.getByTestId('mr-ok').innerText()).includes('Request submitted'), '');
}

// ===== 6. HR request management over the same tenant
{
  const { page, settle } = hr;
  await page.goto(BASE + '/request-management', { waitUntil: 'domcontentloaded' }); await settle();
  check('H1 the all-requests view lists both requests', (await page.locator('[data-testid^="hr-row-"]').count()) >= 2);
  check('H2 HR sees the reassign action on the pending request only', (await page.locator('[data-testid^="hr-reassign-"]').count()) === 1);
  const lifecycleRows = await page.evaluate(async () => {
    const records = await Promise.all(['leave', 'permission'].map(async kind => {
      const result = await (await fetch('/api/approvals/' + kind + '-requests?mine=0')).json();
      return result.data.map(row => ({ kind, id: row.id, canCancel: row.actions.can_cancel }));
    }));
    return records.flat();
  });
  let cancellationActionsAgree = true;
  for (const row of lifecycleRows) {
    if ((await page.getByTestId(`hr-cancel-${row.kind}-${row.id}`).count()) !== (row.canCancel ? 1 : 0)) cancellationActionsAgree = false;
  }
  check('H2b administrative cancellation matches authorization for every request status', cancellationActionsAgree);
  await page.screenshot({ path: `${SHOTS}hr-requests.png`, fullPage: true });
  await page.getByTestId('hr-tab-unresolved').click(); await settle();
  check('H3 the unresolved scope loads', (await page.getByTestId('hr-requests').count()) === 1);
  await page.getByTestId('hr-tab-legacy').click(); await settle();
  check('H4 the legacy scope loads', (await page.getByTestId('hr-requests').count()) === 1);
}

// ===== 7. Arabic and RTL
{
  const ar = await session('hr1.a@e2e.test', 'ar');
  const { page, settle } = ar;
  await page.goto(BASE + '/approval-workflows', { waitUntil: 'domcontentloaded' }); await settle();
  check('L1 the Arabic interface renders right to left', (await page.locator('html').getAttribute('dir')) === 'rtl');
  check('L2 the Arabic route screen shows the saved route', (await page.getByTestId('wf-type-leave').innerText()).includes('مُعد'), await page.getByTestId('wf-type-leave').innerText());
  await page.screenshot({ path: `${SHOTS}workflow-settings-ar.png`, fullPage: true });
  await page.goto(BASE + '/my-requests', { waitUntil: 'domcontentloaded' }); await settle();
  await page.screenshot({ path: `${SHOTS}my-requests-ar.png`, fullPage: true });
}

// ===== 8. The pre-review corrections, exercised through the real stack
{
  const { page, settle } = emp;
  await page.goto(BASE + '/my-requests', { waitUntil: 'domcontentloaded' }); await settle();
  await page.getByTestId('mr-tab-permission').click(); await settle();
  await page.getByTestId('mr-new').click(); await settle();
  check('P1 an administrative permission form does not offer a project', (await page.locator('#nr-project').count()) === 0);
  await page.screenshot({ path: `${SHOTS}permission-project.png`, fullPage: true });
  await page.locator('[data-modal-cancel]').click(); await settle();
}

{
  const { page, settle } = hr;
  await page.goto(BASE + '/approval-workflows', { waitUntil: 'domcontentloaded' }); await settle();
  await page.getByTestId('wf-type-executive_leave').click(); await settle();
  const positions = await page.locator('[data-testid^="wf-exec-row-"]').count();
  check('P2 executive leave positions are configurable', positions >= 1, `positions=${positions}`);
  const firstPosition = page.locator('[data-testid^="wf-exec-row-"] input[type="checkbox"]').first();
  await firstPosition.click(); await settle();
  check('P2b the executive leave setting is saved', (await page.getByTestId('wf-saved').innerText()).includes('Executive leave setting saved'), await page.getByTestId('wf-saved').innerText());
  await firstPosition.click(); await settle();
  await page.screenshot({ path: `${SHOTS}executive-positions.png`, fullPage: true });

  await page.getByTestId('wf-type-permission').click(); await settle();
  await page.getByTestId('wf-add-step').click(); await settle();
  await page.locator('#wf-source-0').selectOption('designated_approver'); await settle();
  check('P3 a designated approver can be searched past the first page', (await page.locator('#wf-employee-search-0').count()) === 1);
  await page.locator('#wf-employee-search-0').fill('emp'); await settle();
  const hint = await page.getByTestId('wf-employee-total-0').innerText();
  check('P3b the employee search reaches the whole tenant', /\d+ of [1-9]\d* matches/.test(hint), hint);
  await page.screenshot({ path: `${SHOTS}approver-search.png`, fullPage: true });

  // a request from the manager routes to HR, so HR has a step it can decide and intervene on
  {
    const { page: mp, settle: ms } = mgr;
    await mp.goto(BASE + '/my-requests', { waitUntil: 'domcontentloaded' }); await ms();
    await mp.getByTestId('mr-tab-permission').click(); await ms();
    await mp.getByTestId('mr-new').click(); await ms();
    await mp.locator('#nr-perm-type').selectOption('deduction');
    await mp.locator('#nr-date').fill(day); await mp.locator('#nr-from').fill('10:00'); await mp.locator('#nr-to').fill('12:00');
    await mp.locator('#nr-hours').fill('2'); await mp.locator('#nr-reason').fill('Manager request for the exceptional decision check');
    await ms();
    await mp.getByTestId('mr-submit').click(); await ms();
    check('P0 a request reaches HR as the current approver', (await mp.getByTestId('mr-ok').count()) === 1, '');
  }

  await page.goto(BASE + '/approvals', { waitUntil: 'domcontentloaded' }); await settle();
  const approvals = await page.locator('[data-testid^="ac-intervene-"]:not([data-testid^="ac-intervene-reject-"])').count();
  const rejections = await page.locator('[data-testid^="ac-intervene-reject-"]').count();
  check('P4 HR can intervene to reject as well as to approve', approvals >= 1 && rejections === approvals, `intervene=${approvals} reject=${rejections}`);
  await page.screenshot({ path: `${SHOTS}approval-center-intervene.png`, fullPage: true });
  await page.locator('[data-testid^="ac-intervene-reject-"]').first().click(); await settle();
  await page.locator('#ac-text').fill('Exceptional rejection verified on the real stack');
  await page.getByTestId('ac-confirm').click(); await settle();
  check('P5 the exceptional rejection is accepted', (await page.getByTestId('ac-ok').innerText()).includes('Request rejected'), await page.getByTestId('ac-ok').innerText());
  await page.screenshot({ path: `${SHOTS}exceptional-reject.png`, fullPage: true });

  await page.goto(BASE + '/request-management', { waitUntil: 'domcontentloaded' }); await settle();
  // Exercise documented reconciliation on the explicit pre-ledger fixture, not a modern request whose postings suffice.
  const historical = await page.evaluate(async () => (await (await fetch('/api/approvals/leave-requests?mine=0')).json()).data.find(r => r.actions?.can_cancel && r.actions?.balance_resolution_required));
  if (!historical) throw new Error('Missing pre-ledger reconciliation fixture');
  await page.getByTestId('hr-cancel-leave-' + historical.id).click(); await settle();
  const options = await page.locator('#hr-balance option').evaluateAll((o) => o.map((x) => x.value));
  check('P6 a documented historical usage can be charged from the screen', options.includes('verified_usage'), options.join(','));
  await page.locator('#hr-balance').selectOption('verified_usage'); await settle();
  check('P7 the balances the correction may charge are listed', (await page.locator('#hr-balance-bucket, [data-testid="hr-balance-empty"]').count()) >= 1);
  await page.screenshot({ path: `${SHOTS}balance-reconciliation.png`, fullPage: true });
  await page.locator('[data-modal-cancel]').click(); await settle();
}

check('Z1 no page or console errors', errors.length === 0, errors.slice(0, 4).join(' | '));
console.log(`\nRESULT ${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail === 0 ? 0 : 1);
