import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const BASE = process.env.CONURE_BROWSER_BASE_URL;
if (!BASE || !/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE)) throw new Error('Use the isolated harness loopback URL.');
const fixtures = JSON.parse(process.env.CONURE_HEAD_FIXTURES);
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH });
const errors = [];
let passed = 0, offset = 20;
const check = (name, fn) => { fn(); passed++; console.log('PASS ' + name); };
const settle = async (page) => { await page.waitForLoadState('networkidle'); };
const day = () => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offset++);
  while ([5, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() + 1);
  offset = Math.max(offset, Math.ceil((d.getTime() - Date.now()) / 86400000) + 2);
  return d.toISOString().slice(0, 10);
};
async function session(email) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1200 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE + '/login');
  await page.locator('input[type=email]').fill(email);
  await page.locator('input[type=password]').fill('Str0ng!Pass#2026');
  await page.locator('button[type=submit]').click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'));
  return page;
}
async function api(page, method, path, body) {
  return page.evaluate(async ({ method, path, body }) => {
    const r = await fetch('/api/approvals/' + path, { method, headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: r.status, data: await r.json() };
  }, { method, path, body });
}
async function save(page, type, executive) {
  const steps = [
    ...(type === 'leave' ? [{ source: 'substitute', conditions: ['always'], allow_alternative: false }] : []),
    { source: 'direct_manager', conditions: ['requester_not_department_manager'], allow_alternative: false },
    ...(executive ? [{ source: 'executive_position', position_id: fixtures.executivePositionId, conditions: ['requester_is_department_manager'], allow_alternative: false }] : []),
  ];
  const r = await api(page, 'PUT', 'approval-routes/' + type, {
    confirm: true, classification: 'administrative', reminders_enabled: false, reminder_after_hours: 24, reminder_repeat_hours: 24, steps,
  });
  assert.equal(r.status, 200, JSON.stringify(r));
}
try {
  const admin = await session('ssa.b@e2e.test');
  const substitute = await session('restricted.b@e2e.test');
  for (const [membership, head] of Object.entries(fixtures.heads)) {
    const page = await session(head.email);
    for (const type of ['leave', 'permission']) {
      const date = day();
      await page.goto(BASE + '/my-requests'); await settle(page);
      await page.getByTestId('mr-tab-' + type).click();
      await page.getByTestId('mr-new').click(); await settle(page);
      if (type === 'leave') {
        await page.locator('#nr-leave-type').selectOption(String(fixtures.leaveTypeId));
        await page.locator('#nr-start').fill(date); await page.locator('#nr-end').fill(date);
        await page.locator('#nr-substitute').selectOption(String(fixtures.substituteId));
      } else {
        await page.locator('#nr-perm-type').selectOption('deduction');
        await page.locator('#nr-date').fill(date); await page.locator('#nr-from').fill('10:00'); await page.locator('#nr-to').fill('11:00'); await page.locator('#nr-hours').fill('1');
      }
      await settle(page);
      const preview = await api(page, 'GET', 'routing-preview?' + new URLSearchParams({ request_type: type, date, substitute_employee_id: String(fixtures.substituteId) }));
      const expected = type === 'leave' ? ['substitute', 'executive_position'] : ['executive_position'];
      check(membership + ' ' + type + ' default preview retains unresolved executive', () => {
        assert.deepEqual(preview.data.steps.map((s) => s.source), expected);
        assert.equal(preview.data.project_required, false);
        assert.equal(preview.data.steps.at(-1).status, 'unresolved');
      });
      const rows = await page.locator('[data-testid^="nr-step-"]').allTextContents();
      check(membership + ' ' + type + ' visible order matches execution order', () => {
        assert.equal(rows.length, expected.length);
        rows.forEach((row, i) => assert.match(row.trim(), new RegExp('^' + (i + 1) + '\\.')));
      });
      await page.screenshot({ path: process.env.SHOTS_DIR + membership + '-' + type + '-default.png', fullPage: true });
      await page.getByTestId('mr-submit').click(); await settle(page);
      await page.getByTestId('mr-ok').waitFor();
      assert.equal(await page.getByTestId('mr-ok').count(), 1);
      const path = type === 'leave' ? 'leave-requests' : 'permission-requests';
      const list = await api(page, 'GET', path + '?mine=1');
      const row = list.data.data.find((r) => (r.start_date || r.date).slice(0, 10) === date);
      assert.ok(row, JSON.stringify(list));
      check(membership + ' ' + type + ' persisted route agrees with preview', () => assert.deepEqual(row.workflow.steps.map((s) => s.role_type), expected));
      if (type === 'leave') {
        const r = await api(substitute, 'POST', path + '/' + row.id + '/approve', { step_id: row.workflow.steps[0].id });
        assert.equal(r.status, 200, JSON.stringify(r));
      }
      const after = await api(page, 'GET', path + '?mine=1');
      assert.equal(after.status, 200, JSON.stringify(after));
      const afterRow = after.data.data.find((r) => r.id === row.id);
      check(membership + ' ' + type + ' remains pending at executive destination', () => {
        assert.equal(afterRow.status, 'pending');
        assert.equal(afterRow.workflow.steps.at(-1).status, 'pending');
      });
    }
  }
  const page = await session(fixtures.heads.project.email);
  for (const type of ['leave', 'permission']) {
    await save(admin, type, false);
    const date = day(), path = type === 'leave' ? 'leave-requests' : 'permission-requests';
    const body = type === 'leave' ? { leave_type_id: fixtures.leaveTypeId, start_date: date, end_date: date, substitute_employee_id: fixtures.substituteId }
      : { type: 'deduction', date, start_time: '10:00', end_time: '11:00', duration_hours: 1 };
    const rejected = await api(page, 'POST', path, body);
    check(type + ' missing executive is refused through BFF with stable code', () => {
      assert.equal(rejected.status, 422); assert.deepEqual(rejected.data.errors.route, ['route_executive_required']);
    });
    await save(admin, type, true);
    const preview = await api(page, 'GET', 'routing-preview?' + new URLSearchParams({ request_type: type, date, project_id: String(fixtures.projectId), substitute_employee_id: String(fixtures.substituteId) }));
    const created = await api(page, 'POST', path, { ...body, project_id: fixtures.projectId });
    assert.equal(created.status, 200, JSON.stringify(created));
    const persisted = await api(page, 'GET', path + '?mine=1');
    assert.equal(persisted.status, 200, JSON.stringify(persisted));
    const persistedRow = persisted.data.data.find((r) => r.id === created.data.data.id);
    check(type + ' configured executive and project exception agree through BFF', () => {
      assert.deepEqual(persistedRow.workflow.steps.map((s) => s.role_type), preview.data.steps.map((s) => s.source));
      assert.equal(preview.data.steps.at(-1).approver_employee_id, fixtures.executiveEmployeeId);
    });
  }
  check('no page errors', () => assert.deepEqual(errors, []));
  console.log('RESULT ' + passed + ' passed, 0 failed');
} finally {
  await browser.close();
}
