/**
 * PHASE 3.6 REAL-STACK e2e: browser -> Next (production build) -> REAL Laravel -> REAL PostgreSQL (Linux, disposable DB, synthetic data).
 * Seeded by seed-p33.php + seed-p36.php. Nothing here is simulated.
 */
import { chromium } from 'playwright';
const BASE = 'http://127.0.0.1:3000';
const SHOTS = process.env.SHOTS_DIR ?? 'e2e-screenshots/v36-';
const PW = 'Str0ng!Pass#2026';
let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { if (ok) pass++; else fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + detail}`); };
const errors = [];
const browser = await chromium.launch();
const today = new Date(); const plus = (n) => { const d = new Date(today); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
async function session(email) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('pageerror ' + e.message));
  const settle = async () => { await page.waitForLoadState('networkidle'); await page.waitForTimeout(400); };
  await page.goto(BASE + '/login', { waitUntil: 'domcontentloaded' }); await settle();
  await page.getByLabel('Work email').fill(email); await page.getByLabel('Password', { exact: true }).fill(PW);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
  return { page, settle, ctx };
}
const api = (page, method, path, body) => page.evaluate(async ([m, p, b]) => { const r = await fetch(p, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return { s: r.status, j: await r.json().catch(() => null) }; }, [method, path, body]);

// ===== manager (view + manage + assignments, NO multiplier permission)
{
  const { page, settle } = await session('wp.manager@e2e.test');
  const nav = await page.locator('nav a').evaluateAll((a) => a.map((x) => x.getAttribute('href')));
  check('N1 Work Policies link is shown to a user with work_policies.view', nav.includes('/work-policies'), nav.join(','));
  await page.goto(BASE + '/work-policies', { waitUntil: 'domcontentloaded' }); await settle();
  check('T1 all seven sections are present', (await page.locator('[role=tab]').count()) === 7);

  // schedules
  await page.getByTestId('wp-schedule-new').click();
  await page.locator('#wp-name').fill('Standard'); await page.locator('#wp-from').fill(plus(-60));
  await page.locator('#wp-default').check(); await page.getByTestId('wp-save').click(); await settle();
  check('S1 default schedule created; official end is calculated (09:00 + 8h = 17:00)', (await page.getByTestId('wp-schedule-row').filter({ hasText: 'Standard' }).innerText()).includes('09:00-17:00'));
  await page.getByTestId('wp-schedule-new').click();
  await page.locator('#wp-name').fill('Second default'); await page.locator('#wp-from').fill(plus(-10)); await page.locator('#wp-default').check(); await page.getByTestId('wp-save').click(); await settle();
  check('S2 a second overlapping default is refused with localized wording', (await page.getByRole('dialog').innerText()).includes('Another active default schedule'), (await page.getByRole('dialog').innerText()).slice(0, 200));
  await page.locator('#wp-default').uncheck(); await page.getByTestId('wp-save').click(); await settle();
  check('S2b the same schedule saves as a non-default schedule', (await page.getByTestId('wp-schedule-row').filter({ hasText: 'Second default' }).count()) === 1);
  // seasonal
  await page.getByTestId('wp-schedule-new').click();
  await page.locator('#wp-name').fill('Ramadan'); await page.locator('#wp-kind').selectOption('temporary'); await page.locator('#wp-dur').fill('360');
  await page.locator('#wp-from').fill(plus(30)); await page.locator('#wp-to').fill(plus(59)); await page.getByTestId('wp-save').click(); await settle();
  check('S3 seasonal schedule created with dates', (await page.getByTestId('wp-schedule-row').filter({ hasText: 'Ramadan' }).innerText()).includes(plus(59)));
  await page.screenshot({ path: `${SHOTS}schedules.png` });

  // lateness with tiers
  await page.getByTestId('wp-tab-lateness').click(); await settle();
  await page.getByTestId('wp-lateness-new').click();
  await page.locator('#wp-from').fill(plus(-60)); await page.locator('#wp-f-allowance_minutes').fill('30'); await page.locator('#wp-f-multiplier_applies_to').selectOption('excess');
  await page.getByTestId('wp-tier-add').click(); await page.locator('#wp-tier-from-0').fill('40'); await page.locator('#wp-tier-mult-0').fill('1');
  await page.getByTestId('wp-save').click(); await settle();
  check('L1 a tier that does not start right after the allowance is refused', (await page.getByRole('dialog').innerText()).includes('right after the allowance'), (await page.getByRole('dialog').innerText()).slice(0, 200));
  await page.locator('#wp-tier-from-0').fill('31'); await page.locator('#wp-tier-to-0').fill('60');
  await page.getByTestId('wp-tier-add').click(); await page.locator('#wp-tier-from-1').fill('61'); await page.locator('#wp-tier-mult-1').fill('1.5');
  await page.getByTestId('wp-save').click(); await settle();
  const lrow = await page.getByTestId('wp-lateness-row').first().innerText();
  check('L2 valid lateness policy saved with both tiers', lrow.includes('31-60') && lrow.includes('61-') && lrow.includes('1.5'), lrow);
  // new version keeps the old one
  await page.getByTestId('wp-lateness-new').click(); await page.locator('#wp-from').fill(plus(20)); await page.locator('#wp-f-allowance_minutes').fill('15');
  await page.locator('#wp-tier-from-0').fill('16'); await page.locator('#wp-tier-to-0').fill(''); await page.getByTestId('wp-tier-remove-1').click().catch(() => {});
  await page.getByRole('button', { name: 'Remove' }).last().click();
  await page.getByTestId('wp-save').click(); await settle();
  check('L3 a new version is added and the old version stays as history', (await page.getByTestId('wp-lateness-row').count()) === 2);

  // overtime
  await page.getByTestId('wp-tab-overtime').click(); await settle();
  await page.getByTestId('wp-overtime-new').click(); await page.locator('#wp-from').fill(plus(-60)); await page.locator('#wp-f-min_minutes').fill('30'); await page.locator('#wp-f-rounding_method').selectOption('down');
  await page.getByTestId('wp-save').click(); await settle();
  check('O1 overtime policy saved', (await page.getByTestId('wp-overtime-row').count()) === 1);
  check('O2 the employee multiplier section is hidden without the multiplier permission', (await page.getByTestId('wp-multiplier').count()) === 0);
  const refused = await api(page, 'POST', '/api/work-policies/employees/1/overtime-multiplier', { multiplier: '2', effective_from: plus(1) });
  check('O3 the API refuses the multiplier without its permission', refused.s === 403, JSON.stringify(refused));

  // midday + hourly
  await page.getByTestId('wp-tab-midday').click(); await settle();
  await page.getByTestId('wp-midday-new').click(); await page.locator('#wp-from').fill(plus(-60)); await page.locator('#wp-f-settlement_order').selectOption('o,c,p'); await page.getByTestId('wp-save').click(); await settle();
  check('M1 mid-day settlement order saved from supported options', (await page.getByTestId('wp-midday-row').first().innerText()).includes('Overtime, then compensatory time'));
  await page.getByTestId('wp-tab-hourly').click(); await settle();
  await page.getByTestId('wp-hourly-new').click(); await page.locator('#wp-from').fill(plus(-60)); await page.getByTestId('wp-save').click(); await settle();
  check('H1 hourly rounding policy saved', (await page.getByTestId('wp-hourly-row').count()) === 1);
  await page.locator('#wp-pb-emp-q').fill('Wp1'); await page.waitForTimeout(700);
  await page.locator('#wp-pb-emp').selectOption({ index: 1 }); await settle();
  await page.locator('#wp-pb').selectOption('hourly'); await page.locator('#wp-pb-start').fill('08:30'); await page.locator('#wp-pb-from').fill(plus(1)); await page.getByTestId('wp-pb-save').click(); await settle();
  check('H2 employee payment basis set to hourly with eligible start', (await page.getByTestId('wp-pb-row').first().innerText()).includes('Hourly 08:30'), await page.getByTestId('wp-payment-basis').innerText());

  // holidays
  await page.getByTestId('wp-tab-holidays').click(); await settle();
  await page.getByTestId('wp-holiday-new').click(); await page.locator('#wp-h-name').fill('Revolution Day'); await page.locator('#wp-h-name-ar').fill('عيد الثورة'); await page.locator('#wp-h-start').fill(plus(40));
  await page.getByTestId('wp-save').click(); await settle();
  check('HO1 holiday saved with Arabic name', (await page.getByTestId('wp-holiday-row').count()) >= 1);
  await page.getByTestId('wp-holiday-row').filter({ hasText: 'Revolution Day' }).getByRole('button', { name: 'Deactivate' }).click(); await settle();
  check('HO2 holiday deactivated, not deleted', (await page.getByTestId('wp-holiday-row').filter({ hasText: 'Revolution Day' }).innerText()).includes('Inactive'));

  // assignments
  await page.getByTestId('wp-tab-assignments').click(); await settle();
  check('A0 a seasonal schedule is not offered for individual assignment', (await page.locator('#wp-a-sched option').allInnerTexts()).every((o) => o !== 'Ramadan'));
  await page.locator('#wp-a-sched').selectOption({ label: 'Second default' });
  await page.locator('#wp-a-q').fill('Wp'); await page.waitForTimeout(700);
  await page.getByLabel(/Wp2 Tester/).check(); await page.getByLabel(/Wp3 Tester/).check();
  await page.locator('#wp-from').fill(plus(35)); await page.locator('#wp-to').fill(plus(70)); await page.getByTestId('wp-a-save').click(); await settle();
  check('A1 bulk assignment creates one row per employee', (await page.getByTestId('wp-assignment-row').count()) === 2);
  await page.getByLabel(/Wp2 Tester/).check().catch(() => {});
  await page.locator('#wp-a-sched').selectOption({ label: 'Second default' }); await page.locator('#wp-from').fill(plus(32)); await page.locator('#wp-to').fill(plus(50)); await page.getByTestId('wp-a-save').click(); await settle();
  check('A2 an assignment that collides with a later version is refused', (await page.getByRole('alert').first().innerText()).length > 5 && (await page.getByTestId('wp-assignment-row').count()) === 2);
  await page.screenshot({ path: `${SHOTS}assignments.png` });
  await page.getByTestId('wp-tab-schedules').click(); await settle();
  check('S3b lifecycle status is shown and an upcoming schedule can be cancelled', (await page.getByTestId('wp-schedule-row').filter({ hasText: 'Ramadan' }).innerText()).includes('Upcoming') && (await page.getByTestId('wp-schedule-row').filter({ hasText: 'Ramadan' }).getByRole('button', { name: 'Cancel schedule' }).count()) === 1);
  await page.getByTestId('wp-schedule-row').filter({ hasText: 'Second default' }).getByRole('button', { name: 'Edit' }).click();
  check('S4 a schedule with assignments only allows name and end date', (await page.getByTestId('wp-locked-note').count()) === 1 && await page.locator('#wp-dur').isDisabled());
  await page.keyboard.press('Escape');

  // resolve through the API
  const ev = await api(page, 'GET', '/api/work-policies/employees');
  const wp2 = ev.j.data.find((e) => e.name.startsWith('Wp2')).id;
  const at = async (d) => (await api(page, 'GET', `/api/work-policies/resolve?employee_id=${wp2}&date=${d}`)).j.data.schedule;
  check('R1 resolution: the seasonal schedule wins for everyone, the individual schedule returns after it, the default applies before', (await at(plus(36))).name === 'Ramadan' && (await at(plus(36))).source === 'temporary' && (await at(plus(65))).name === 'Second default' && (await at(plus(1))).name === 'Standard');
  check('R2 resolution never exposes the multiplier to this caller', !('overtime_multiplier' in (await api(page, 'GET', `/api/work-policies/resolve?employee_id=${wp2}&date=${plus(1)}`)).j.data));
}

// ===== viewer: read-only, no mutation controls
{
  const { page, settle } = await session('wp.viewer@e2e.test');
  await page.goto(BASE + '/work-policies', { waitUntil: 'domcontentloaded' }); await settle();
  check('V1 viewer sees schedules but no add button', (await page.getByTestId('wp-schedule-row').count()) >= 2 && (await page.getByTestId('wp-schedule-new').count()) === 0);
  const w = await api(page, 'POST', '/api/work-policies/schedules', { name: 'x' });
  check('V2 viewer mutation refused by the API', w.s === 403, JSON.stringify(w));
}

// ===== System Super Admin: multiplier controls and values
{
  const { page, settle } = await session('ssa.a@e2e.test');
  await page.goto(BASE + '/work-policies', { waitUntil: 'domcontentloaded' }); await settle();
  await page.getByTestId('wp-tab-overtime').click(); await settle();
  check('X1 multiplier section is visible with the multiplier permission', (await page.getByTestId('wp-multiplier').count()) === 1);
  await page.locator('#wp-mult-emp-q').fill('Wp4'); await page.waitForTimeout(700); await page.locator('#wp-mult-emp').selectOption({ index: 1 }); await settle();
  await page.locator('#wp-mult').fill('0'); await page.locator('#wp-mult-from').fill(plus(2)); await page.getByTestId('wp-mult-save').click(); await settle();
  check('X2 an invalid multiplier is refused with localized wording', (await page.getByTestId('wp-multiplier').innerText()).includes('greater than 0'), (await page.getByTestId('wp-multiplier').innerText()).slice(0, 200));
  await page.locator('#wp-mult').fill('1.5'); await page.getByTestId('wp-mult-save').click(); await settle();
  check('X3 valid multiplier saved with its effective date', (await page.getByTestId('wp-mult-row').first().innerText()).includes('1.500'));
  await page.screenshot({ path: `${SHOTS}multiplier.png` });
  await page.getByTestId('language-switcher').click(); await page.waitForFunction(() => document.documentElement.lang === 'ar', null, { timeout: 15000 }).catch(() => {}); await settle();
  check('AR1 Arabic renders RTL with translated tabs', (await page.evaluate(() => document.documentElement.dir)) === 'rtl' && (await page.getByTestId('wp-tab-schedules').innerText()).includes('جداول العمل'));
  await page.getByTestId('wp-tab-schedules').click(); await settle();
  await page.screenshot({ path: `${SHOTS}schedules-ar.png` });
}
check('E0 no uncaught page errors', errors.length === 0, errors.join(' | '));
console.log(`\nRESULT: ${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
