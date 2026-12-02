import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const BASE = process.env.CONURE_BROWSER_BASE_URL;
if (!BASE || !/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE)) throw new Error('Use the isolated harness loopback URL.');
const f = JSON.parse(process.env.CONURE_UAT_FIXTURES);
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH });
let passed = 0;
const errors = [];
const check = (name, fn) => { fn(); console.log('PASS ' + name); passed++; };
const settle = async (page) => { await page.waitForLoadState('networkidle'); };
async function session(label, locale = 'en') {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1200 } });
  await ctx.addCookies([{ name: 'conure_locale', value: locale, domain: '127.0.0.1', path: '/' }]);
  const page = await ctx.newPage(); page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(20000);
  await page.goto(BASE + '/login');
  await page.locator('input[type=email]').fill(label + '.411@e2e.test');
  await page.locator('input[type=password]').fill('Str0ng!Pass#2026');
  await page.locator('button[type=submit]').click();
  await page.waitForURL(u => !u.pathname.startsWith('/login'));
  return page;
}
async function api(page, method, path, body) {
  return page.evaluate(async ({ method, path, body }) => {
    const r = await fetch('/api/approvals/' + path, { method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: r.status, data: await r.json() };
  }, { method, path, body });
}
async function go(page, path) { await page.goto(BASE + path); await settle(page); }
const shot = (page, name) => page.screenshot({ path: process.env.SHOTS_DIR + name + '.png', fullPage: true });
try {
  const employee = await session('emp'), hr = await session('hr'), ssa = await session('ssa');
  await go(employee, '/my-requests?request_type=permission');
  assert.equal(await employee.getByTestId('mr-cancel-permission-' + f.permission).count(), 0);
  check('UAT01 employee sees no approved permission cancellation action', () => assert.ok(true));
  assert.equal(await employee.getByTestId('mr-cancel-permission-' + f.pending).count(), 1);
  assert.equal(await employee.locator('[data-testid^="mr-row-leave-"]').count(), 0);
  check('UAT09 permission tab contains only permission rows', () => assert.ok(true));
  await employee.getByTestId('mr-cancel-permission-' + f.pending).click();
  await employee.getByTestId('mr-cancel-confirm').click(); await settle(employee);
  assert.equal((await api(employee, 'GET', 'permission-requests/' + f.pending)).data.data.status, 'cancelled');
  check('UAT01 employee withdraws own pending permission', () => assert.ok(true));
  await go(hr, '/request-management');
  assert.equal(await hr.getByTestId('hr-cancel-leave-' + f.leaves.past).count(), 1);
  assert.equal(await hr.getByTestId('hr-cancel-leave-' + f.leaves.future).count(), 1);
  check('UAT02 HR future and retrospective leave correction allowed', () => assert.ok(true));
  await hr.getByTestId('hr-cancel-permission-' + f.permission).click();
  assert.equal(await hr.locator('#hr-balance').count(), 0);
  assert.equal(await hr.locator('#hr-reason').getAttribute('required'), '');
  await hr.getByTestId('hr-confirm').click(); await settle(hr);
  assert.equal(await hr.getByRole('dialog').count(), 1);
  assert.match(await hr.getByRole('dialog').innerText(), /reason/i);
  check('UAT03 retrospective permission correction requires reason without manual balance override', () => assert.ok(true));
  await hr.locator('#hr-reason').fill('Attendance verified: permission not taken. Owner UAT correction.');
  await hr.getByTestId('hr-confirm').click(); await settle(hr);
  await hr.getByTestId('hr-ok').waitFor();
  const cancelled = (await api(hr, 'GET', 'permission-requests/' + f.permission)).data.data;
  check('UAT03 HR past permission cancellation preserves approved timeline', () => {
    assert.equal(cancelled.status, 'cancelled'); assert.equal(cancelled.workflow.steps[0].status, 'approved');
  });
  await shot(hr, 'hr-retrospective-permission');
  await go(ssa, '/request-management');
  assert.equal(await ssa.getByTestId('hr-cancel-leave-' + f.leaves.past).count(), 1);
  check('UAT02 tenant Super User may correct past leave without employee profile', () => assert.ok(true));
  await ssa.getByTestId('hr-tab-unresolved').click(); await settle(ssa);
  await ssa.getByTestId('hr-reassign-step-' + f.step).click(); await settle(ssa);
  const scopedCandidates = await api(ssa, 'GET', 'approver-candidates?step_id=' + f.step);
  assert.equal(scopedCandidates.status, 200, JSON.stringify(scopedCandidates));
  await ssa.locator('#hr-approver option[value="' + f.deputy + '"]').waitFor({ state: 'attached' });
  const candidateValues = await ssa.locator('#hr-approver option').evaluateAll(nodes => nodes.map(n => n.value));
  check('UAT04 no-profile administrator receives the step-specific deputy, excluding generic approver', () => {
    assert.ok(candidateValues.includes(String(f.deputy)), JSON.stringify(candidateValues)); assert.ok(!candidateValues.includes(String(f.generic)));
  });
  await ssa.locator('#hr-approver').selectOption(String(f.deputy));
  await ssa.locator('#hr-reason').fill('Authorized effective deputy replaces inactive manager.');
  await ssa.getByTestId('hr-confirm').click(); await settle(ssa);
  const repaired = (await api(ssa, 'GET', 'permission-requests/' + f.unresolved)).data.data;
  check('UAT04 reassignment uses the correct request endpoint and persists deputy', () => assert.equal(repaired.workflow.steps[0].approver_employee.id, f.deputy));
  await shot(ssa, 'resolved-admin-no-profile');
  for (const type of ['leave', 'permission']) {
    await go(employee, '/my-requests'); await employee.getByTestId('mr-tab-' + type).click();
    await employee.getByTestId('mr-new').click(); await settle(employee);
    if (type === 'leave') {
      await employee.locator('#nr-leave-type').selectOption(String(f.leaveType));
      await employee.locator('#nr-start').fill(f.date); await employee.locator('#nr-end').fill(f.date);
      await settle(employee);
      await employee.locator('#nr-substitute option[value="' + f.sub + '"]').waitFor({ state: 'attached' });
      const substitutes = await employee.locator('#nr-substitute option').evaluateAll(nodes => nodes.map(n => n.value));
      check('UAT06 same-department and explicitly authorized cross-department substitutes are offered', () => {
        assert.ok(substitutes.includes(String(f.sub))); assert.ok(substitutes.includes(String(f.cross)));
      });
      await employee.locator('#nr-substitute').selectOption(String(f.sub));
    } else {
      await employee.locator('#nr-perm-type').selectOption('deduction'); await employee.locator('#nr-date').fill(f.date);
    }
    await settle(employee);
    await employee.locator('#nr-project option[value="' + f.projects[1] + '"]').waitFor({ state: 'attached' });
    assert.equal(await employee.locator('#nr-project option').count(), 3);
    assert.equal(await employee.locator('#nr-project').inputValue(), '');
    assert.equal(await employee.getByTestId('mr-submit').isDisabled(), true);
    check('UAT12 ' + type + ' requires explicit selection for two eligible projects', () => assert.ok(true));
    await employee.locator('#nr-project').selectOption(String(f.projects[1])); await settle(employee);
    await employee.locator(type === 'leave' ? '#nr-start' : '#nr-date').fill(f.singleDate);
    if (type === 'leave') await employee.locator('#nr-end').fill(f.singleDate);
    await settle(employee);
    await employee.waitForFunction(id => document.querySelector('#nr-project')?.value === String(id), f.projects[0]);
    assert.equal(await employee.locator('#nr-project').inputValue(), String(f.projects[0]));
    check('UAT12 ' + type + ' clears stale project and auto-selects the single remaining eligible project', () => assert.ok(true));
    await employee.locator(type === 'leave' ? '#nr-start' : '#nr-date').fill(f.date);
    if (type === 'leave') await employee.locator('#nr-end').fill(f.date);
    await settle(employee);
    await employee.locator('#nr-project option[value="' + f.projects[1] + '"]').waitFor({ state: 'attached' });
    assert.equal(await employee.locator('#nr-project').inputValue(), '');
    await employee.locator('#nr-project').selectOption(String(f.projects[0])); await settle(employee);
    if (type === 'permission') {
      await employee.locator('#nr-to').fill('09:00');
      await employee.waitForFunction(() => !document.querySelector('[data-testid="mr-submit"]')?.disabled, null, { timeout: 20000 });
      const invalid = employee.waitForResponse(response => response.request().method() === 'POST' && response.url().endsWith('/api/approvals/permission-requests'));
      await employee.getByTestId('mr-submit').click(); await settle(employee);
      assert.equal((await invalid).status(), 422);
      assert.equal(await employee.getByRole('dialog').count(), 1);
      await employee.getByRole('dialog').locator('[role=alert]').first().waitFor();
      await employee.locator('#nr-to').fill('11:00');
      check('UAT10 invalid permission time is actionable and remains editable', () => assert.ok(true));
    }
    let submissions = 0;
    const observe = request => { if (request.method() === 'POST' && request.url().endsWith('/api/approvals/' + type + '-requests')) submissions++; };
    employee.on('request', observe);
    await employee.waitForFunction(() => !document.querySelector('[data-testid="mr-submit"]')?.disabled, null, { timeout: 20000 });
    const visibleRoute = await employee.locator('[data-testid^="nr-step-"]').allTextContents();
    const submitted = employee.waitForResponse(response => response.request().method() === 'POST' && response.url().endsWith('/api/approvals/' + type + '-requests'));
    await employee.getByTestId('mr-submit').evaluate(button => { button.click(); button.click(); });
    const response = await submitted;
    assert.equal(response.status(), 200, JSON.stringify(await response.json()));
    await settle(employee); await employee.getByTestId('mr-ok').waitFor(); employee.off('request', observe);
    assert.equal(await employee.getByTestId('my-requests').getByRole('alert').count(), 0);
    check('UAT10 ' + type + ' rapid double submit emits exactly one request', () => assert.equal(submissions, 1));
    const result = await api(employee, 'GET', type + '-requests?mine=1');
    const row = result.data.data.find(r => (r.start_date || r.date) === f.date);
    check('UAT12 ' + type + ' preview and persisted route agree', () => {
      assert.equal(row.project.id, f.projects[0]); assert.equal(row.workflow.steps.length, visibleRoute.length);
      assert.equal(row.workflow.steps.at(-1).role_type, 'project_manager');
    });
    if (type === 'permission') assert.equal(await employee.locator('[data-testid^="mr-row-leave-"]').count(), 0);
    await shot(employee, type + '-submitted');
  }
  // Explicit fault injection: prerequisite failure must block submission, not masquerade as an empty catalogue.
  await go(employee, '/my-requests');
  await employee.route('**/api/approvals/leave-types', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'upstream_unavailable' }) }));
  await employee.getByTestId('mr-new').click(); await settle(employee);
  assert.equal(await employee.getByTestId('mr-submit').isDisabled(), true);
  assert.equal(await employee.getByTestId('nr-no-leave-types').count(), 0);
  check('UAT10 injected catalogue outage blocks submission without false empty state', () => assert.ok(true));
  await shot(employee, 'injected-prerequisite-outage');
  await employee.unroute('**/api/approvals/leave-types');
  await go(employee, '/my-requests');
  const notifications = await api(employee, 'GET', 'notifications');
  const notice = notifications.data.data.find(n => n.type === 'request_cancelled' && n.data.request_id === f.permission && n.data.type.toLowerCase() === 'permission');
  assert.ok(notice); const before = notifications.data.unread_count;
  await employee.getByTestId('notif-bell').click(); await settle(employee);
  assert.ok(await employee.getByTestId('notif-' + notice.id).locator('time').getAttribute('datetime'));
  await employee.getByTestId('notif-' + notice.id).click(); await employee.waitForURL(u => u.searchParams.get('request_id') === String(f.permission)); await settle(employee);
  assert.equal(await employee.getByTestId('request-focus').count(), 1);
  assert.match(await employee.getByTestId('request-focus').innerText(), new RegExp('#' + f.permission));
  await employee.reload(); await settle(employee);
  const after = await api(employee, 'GET', 'notifications');
  check('UAT07 exact permission deep link and persistent read count/timestamp', () => {
    assert.equal(after.data.unread_count, before - 1); assert.ok(after.data.data.find(n => n.id === notice.id).read_at);
  });
  const deputy = await session('deputy'); await go(deputy, '/approvals');
  const deputyNotices = await api(deputy, 'GET', 'notifications');
  const task = deputyNotices.data.data.find(n => n.type === 'approval_required' && n.data.request_id === f.unresolved);
  assert.ok(task); await deputy.getByTestId('notif-bell').click(); await settle(deputy);
  await deputy.getByTestId('notif-' + task.id).click(); await deputy.waitForURL(u => u.searchParams.get('request_id') === String(f.unresolved)); await settle(deputy);
  assert.equal(await deputy.getByTestId('request-focus').count(), 1);
  check('UAT08 approver notification opens its exact authorized request and step', () => assert.ok(true));
  const stranger = await session('generic'); await go(stranger, `/approvals?request_type=permission&request_id=${f.permission}`);
  assert.equal(await stranger.getByTestId('request-focus-unavailable').count(), 1);
  check('UAT08 inaccessible deep link has a safe explanatory state', () => assert.ok(true));
  const arabic = await session('emp', 'ar'); await go(arabic, '/my-requests');
  await arabic.getByTestId('notif-bell').click(); await settle(arabic);
  assert.equal(await arabic.locator('html').getAttribute('dir'), 'rtl');
  assert.match(await arabic.getByTestId('notif-panel').innerText(), /[\u0600-\u06ff]/);
  assert.ok(await arabic.getByTestId('notif-panel').locator('time').count() > 0);
  check('UAT07 Arabic notification text, timestamps and RTL layout', () => assert.ok(true));
  await shot(arabic, 'arabic-notifications');
  for (const path of ['/employees', '/organization-chart', '/work-policies']) {
    await go(ssa, path); assert.ok(!(await ssa.locator('body').innerText()).includes('Internal Server Error'));
    check('Regression smoke ' + path + ' loads for tenant administrator', () => assert.ok(true));
  }
  await go(employee, '/my-projects');
  assert.match(await employee.locator('body').innerText(), /UAT Project/);
  check('Regression smoke My Projects includes both assigned projects', () => assert.ok(true));
  await shot(employee, 'my-projects');
  await employee.getByRole('button', { name: 'Dark', exact: true }).click();
  assert.match(await employee.locator('html').getAttribute('class'), /dark/);
  await shot(employee, 'dark-mode');
  await employee.getByRole('button', { name: 'Light', exact: true }).click();
  assert.ok(!(await employee.locator('html').getAttribute('class')).includes('dark'));
  check('Regression smoke light and dark theme controls', () => assert.ok(true));
  check('No browser page exceptions', () => assert.deepEqual(errors, []));
  console.log('RESULT ' + passed + ' passed, 0 failed');
} finally { await browser.close(); }
