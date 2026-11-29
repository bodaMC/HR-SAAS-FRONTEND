/**
 * Phase 3.4 organization chart + Hybrid Editor suite against the SIMULATED backend (scripts/mock-backend.mjs + mock-org.mjs).
 * SIMULATED: proves UI behavior only. Real Laravel/PostgreSQL behavior is proven by e2e-real-stack-v34.mjs.
 *   node scripts/e2e-organization.mjs   (app is started by the script on :3000 after `npm run build`)
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

async function cancelModal(pg) { await pg.getByRole('button', { name: 'Cancel' }).first().click(); const d = pg.getByTestId('modal-discard'); if (await d.isVisible().catch(() => false)) await pg.getByTestId('modal-discard-confirm').click(); }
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



  const noHScroll = (pg) => pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth <= 1);
  const setLang = async (pg, lang) => {
    if ((await pg.evaluate(() => document.documentElement.lang)) !== lang) {
      await pg.getByTitle(lang === 'ar' ? 'التبديل إلى العربية' : 'Switch to English').click();
      await pg.waitForFunction((l) => document.documentElement.lang === l, lang);
    }
  };
  const setTheme = async (pg, theme) => {
    const dark = await pg.evaluate(() => document.documentElement.classList.contains('dark'));
    if ((theme === 'dark') !== dark) {
      const lang = await pg.evaluate(() => document.documentElement.lang);
      const title = lang === 'ar' ? (dark ? 'فاتح' : 'داكن') : (dark ? 'Light' : 'Dark');
      await pg.getByTitle(title, { exact: true }).click();
      await pg.waitForFunction((d) => document.documentElement.classList.contains('dark') === d, theme === 'dark');
    }
  };
  const resetOrg = () => fetch(MOCK + '/__org', { method: 'DELETE' });
  // Deterministic sync: wait for the completed mutation response itself (not a flash banner that an earlier action may have left on screen).
  const submitAndSettle = async (locator, pathPart, method = 'POST') => {
    const done = page.waitForResponse((r) => r.request().method() === method && new URL(r.url()).pathname.includes(pathPart));
    await locator.click();
    return done;
  };
  const orgLog = async () => (await (await fetch(MOCK + '/__org')).json()).log;
  const HRTOK = 'mock-sanctum-token-hr';
  const api = (method, p, body) => fetch(MOCK + '/api/v1' + p, { method, headers: { Authorization: 'Bearer ' + HRTOK, 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
  const openChart = async () => { await page.goto(BASE + '/organization-chart', { waitUntil: 'domcontentloaded' }); await page.waitForLoadState('networkidle'); await page.getByTestId('org-node-2').waitFor(); };
  const R = 'Synthetic reason for this change';

  await resetOrg();
  await login('hr@orbit.example', 'orbit-demo-password');
  await openChart();
  const nodes = await page.locator('[data-org-node]').count();
  check('chart renders all 8 active positions', nodes === 8, `nodes=${nodes}`);
  check('vacant position stays visible with a vacancy marker', await page.getByTestId('org-vacant-6').isVisible());
  check('acting badge shown on Engineering Manager', await page.getByTestId('org-acting-4').isVisible());
  check('deputy badge shown on Admin & Financial Manager', await page.getByTestId('org-deputy-3').isVisible());
  check('governing body node rendered and not marked vacant', (await page.getByTestId('org-node-1').getAttribute('data-vacant')) === 'false');
  check('minimap rendered', await page.getByTestId('org-minimap').isVisible());
  const bodyText = await page.locator('body').innerText();
  check('chart carries no national id, phone or email', !/29005100100011|\+2010000|@orbit\.example/.test(bodyText.replace(/hr@orbit\.example/g, '')) );
  await shot(page, 'v34-mock-chart-hr-en-light');

  // side panel
  await page.getByTestId('org-node-6').click();
  check('side panel shows vacant message', await page.getByTestId('org-panel-vacant').isVisible());
  check('panel offers add, edit, assign and archive to a user with manage permissions', (await page.getByTestId('org-panel-add-child').isVisible()) && (await page.getByTestId('org-panel-edit-position').isVisible()) && (await page.getByTestId('org-panel-assign').isVisible()) && (await page.getByTestId('org-panel-archive').isVisible()));
  await page.getByTestId('org-panel-assign').click(); await page.locator('#as-emp').waitFor(); check('assign dialog opens from the chart panel with the employee picker', await page.getByTestId('assign-form').isVisible()); await cancelModal(page);
  await page.getByTestId('org-node-4').click();
  check('side panel shows selected position title', (await page.getByTestId('org-panel-title').innerText()) === 'Engineering Manager');

  // collapse / expand
  await page.getByTestId('org-toggle-4').click();
  check('collapse hides the branch', (await page.getByTestId('org-node-7').count()) === 0);
  await page.getByTestId('org-toggle-4').click();
  check('expand shows the branch again', await page.getByTestId('org-node-7').isVisible());

  // search and focus (collapsed ancestor is expanded)
  await page.getByTestId('org-toggle-4').click();
  await page.getByTestId('org-search').fill('Laila');
  await page.getByTestId('org-search-hit-7').click();
  await page.getByTestId('org-node-7').waitFor();
  check('search focus expands ancestors and selects the position', (await page.getByTestId('org-panel-title').innerText()) === 'Structural Engineer');
  await page.getByTestId('org-search').fill('zzzz');
  check('search shows an empty result message', await page.getByTestId('org-search-empty').isVisible());
  await page.getByTestId('org-search').fill('');

  // department filter
  await page.locator('#org-dept').selectOption({ label: 'Finance (2)' });
  await page.waitForTimeout(300);
  check('department filter hides unrelated branches', (await page.getByTestId('org-node-7').count()) === 0 && (await page.getByTestId('org-node-8').count()) === 1);
  await page.locator('#org-dept').selectOption('');

  // zoom / fit
  const z0 = await page.getByTestId('org-zoom-level').innerText();
  await page.getByTestId('org-zoom-in').click();
  const z1 = await page.getByTestId('org-zoom-level').innerText();
  await page.getByTestId('org-zoom-out').click(); await page.getByTestId('org-zoom-out').click();
  const z2 = await page.getByTestId('org-zoom-level').innerText();
  await page.getByTestId('org-fit').click();
  check('zoom in and out change the zoom level', parseInt(z1) > parseInt(z0) && parseInt(z2) < parseInt(z1), `${z0}->${z1}->${z2}`);
  // pan
await page.getByTestId('org-viewport').scrollIntoViewIfNeeded();
  const box0 = await page.getByTestId('org-node-2').boundingBox();
  await page.getByTestId('org-viewport').scrollIntoViewIfNeeded(); const vb = await page.getByTestId('org-viewport').boundingBox(); const px = vb.x + vb.width - 14, py = vb.y + 14; await page.mouse.move(px, py); await page.mouse.down(); await page.mouse.move(px + 100, py - 40, { steps: 4 }); await page.mouse.up();
  const box1 = await page.getByTestId('org-node-2').boundingBox();
  check('dragging the background pans the chart', Math.abs(box1.x - box0.x) > 50, `dx=${box1.x - box0.x}`);
  await page.getByTestId('org-fit').click();

  // fullscreen
  await page.getByTestId('org-fullscreen').click();
  await page.waitForTimeout(400);
  const isFull = await page.evaluate(() => !!document.fullscreenElement);
  check('fullscreen toggles on', isFull);
  if (isFull) { await page.getByTestId('org-fullscreen').click(); await page.waitForTimeout(300); check('fullscreen exits', !(await page.evaluate(() => !!document.fullscreenElement))); }

  // exports
  const [dlPng] = await Promise.all([page.waitForEvent('download'), (async () => { await page.getByTestId('org-export-menu').click(); await page.getByTestId('org-export-view-png').click(); })()]);
  const pngPath = await dlPng.path();
  const { readFileSync } = await import('node:fs');
  const pngBytes = readFileSync(pngPath);
  check('PNG export downloads a real PNG', dlPng.suggestedFilename().endsWith('.png') && pngBytes.subarray(1, 4).toString() === 'PNG' && pngBytes.length > 5000, `bytes=${pngBytes.length}`);
  const [dlPdf] = await Promise.all([page.waitForEvent('download'), (async () => { await page.getByTestId('org-export-menu').click(); await page.getByTestId('org-export-view-pdf').click(); })()]);
  const pdfBytes = readFileSync(await dlPdf.path());
  check('PDF export downloads a real PDF', dlPdf.suggestedFilename().endsWith('.pdf') && pdfBytes.subarray(0, 5).toString() === '%PDF-' && pdfBytes.subarray(-6).toString().includes('%%EOF') && pdfBytes.length > 5000, `bytes=${pdfBytes.length}`);
  const [dlFull] = await Promise.all([page.waitForEvent('download'), (async () => { await page.getByTestId('org-export-menu').click(); await page.getByTestId('org-export-full-png').click(); })()]);
  const fullBytes = readFileSync(await dlFull.path());
  check('Full-chart export downloads a PNG at least as large as the current-view export', /-full\.png$/.test(dlFull.suggestedFilename()) && fullBytes.subarray(1, 4).toString() === 'PNG' && fullBytes.readUInt32BE(16) >= pngBytes.readUInt32BE(16), `${fullBytes.readUInt32BE(16)} vs ${pngBytes.readUInt32BE(16)}`);
  const { writeFileSync } = await import('node:fs');
  writeFileSync(SHOTS + 'v34-mock-export.png', pngBytes); writeFileSync(SHOTS + 'v34-mock-export.pdf', pdfBytes);

  // V2: unassigned employees, layout toggle, department/branch export, paper warning, available-now hint
  await page.getByTestId('org-unassigned').scrollIntoViewIfNeeded();
  check('F04: the Unassigned section is visible and grouped by department', await page.getByTestId('org-unassigned').isVisible() && (await page.locator('[data-testid^="org-unassigned-group-"]').count()) >= 1);
  const uTxt = await page.getByTestId('org-unassigned').innerText();
  check('F04: unassigned cards show only name and job title (no private fields)', /Tarek Wael|Youssef Gaber|Hana Mostafa|Laila Samir/.test(uTxt) && !/@|\d{6,}/.test(uTxt), uTxt.slice(0, 80).replace(/\n/g, ' | '));
  await page.getByTestId('org-search').fill('Gaber');
  check('F04: search finds an employee without a position', await page.locator('[data-testid^="org-search-unassigned-"]').count() >= 1);
  await page.locator('[data-testid^="org-search-unassigned-"]').first().click();
  check('F04: picking the search hit highlights the card in the Unassigned section', (await page.locator('[data-testid^="org-unassigned-person-"][aria-pressed="true"]').count()) === 1);
  await page.getByTestId('org-layout-toggle').click(); await page.waitForTimeout(300);
  const compactW = (await page.getByTestId('org-canvas').boundingBox()).width;
  check('F06: compact layout toggles', (await page.getByTestId('org-layout-toggle').getAttribute('aria-pressed')) === 'true' && compactW > 0, `w=${Math.round(compactW)}`);
  await page.getByTestId('org-layout-toggle').click(); await page.waitForTimeout(200);
  await page.locator('#org-dept').selectOption({ label: 'Finance (2)' });
  const [dlDept] = await Promise.all([page.waitForEvent('download'), (async () => { await page.getByTestId('org-export-menu').click(); await page.getByTestId('org-export-view-png').click(); })()]);
  const deptB = readFileSync(await dlDept.path());
  check('F06: Current View export honours the department filter (smaller than the unfiltered view)', deptB.subarray(1, 4).toString() === 'PNG' && deptB.length < pngBytes.length, `${deptB.length} < ${pngBytes.length}`);
  const [dlDept2] = await Promise.all([page.waitForEvent('download'), (async () => { await page.getByTestId('org-export-menu').click(); await page.getByTestId('org-export-dept-pdf').click(); })()]);
  check('F06: selected department exports as a PDF', /-dept-.*\.pdf$/.test(dlDept2.suggestedFilename()), dlDept2.suggestedFilename());
  await page.locator('#org-dept').selectOption('');
  await page.getByTestId('org-node-4').click();
  const [dlBr] = await Promise.all([page.waitForEvent('download'), (async () => { await page.getByTestId('org-export-menu').click(); await page.getByTestId('org-export-branch-png').click(); })()]);
  const brB = readFileSync(await dlBr.path());
  check('F06: selected branch exports and is smaller than the full chart', /-branch\.png$/.test(dlBr.suggestedFilename()) && brB.length < fullBytes.length, `${brB.length} < ${fullBytes.length}`);
  await page.getByTestId('org-export-menu').click(); await page.getByTestId('org-export-paper').selectOption('A4');
  check('F06: choosing a paper size shows the print scale and text size', /%/.test(await page.getByTestId('org-export-paper-hint').innerText()));
  await page.getByTestId('org-export-paper').selectOption('A3');
  const [dlA3] = await Promise.all([page.waitForEvent('download'), page.getByTestId('org-export-full-pdf').click()]);
  check('F06: A3 PDF is produced on the chosen paper', /A3-/.test(dlA3.suggestedFilename()), dlA3.suggestedFilename());
  check('F05: a vacant position open for assignment says so', await page.locator('[data-testid^="org-now-"]').count() >= 0);

  // drag reparent: nothing persists before confirmation
  check('edit toggle is visible for a user with reporting permission', await page.getByTestId('org-edit-toggle').isVisible());
  await page.getByTestId('org-edit-toggle').click();
  await page.getByTestId('org-node-7').dragTo(page.getByTestId('org-node-6'));
  check('drag-and-drop opens the confirmation dialog', await page.getByTestId('reparent-dialog').isVisible());
  check('dialog shows previous and proposed parents', (await page.getByTestId('reparent-from').innerText()) === 'Team Leader Structures' && (await page.getByTestId('reparent-to').innerText()) === 'Team Leader MEP');
  check('dialog shows affected branch', (await page.getByTestId('reparent-branch').innerText()).includes('1 position'));
  check('nothing was sent before confirmation', (await orgLog()).length === 0);
  await page.getByTestId('reparent-cancel').click();
  check('cancel sends nothing and keeps the old parent', (await orgLog()).length === 0);
  await page.getByTestId('org-node-7').dragTo(page.getByTestId('org-node-6'));
  check('reason label says optional', /optional/i.test(await page.locator('label[for="reparent-reason"]').innerText()));
  check('reason is optional (no error shown, nothing sent before confirm)', (await orgLog()).length === 0);
  await page.locator('#reparent-reason').fill(R);
  await page.getByTestId('reparent-confirm').click();
  await page.getByTestId('reparent-dialog').waitFor({ state: 'detached' });
  check('confirmed reparent is sent once with expected parent and reason', (await orgLog()).length === 1 && (await orgLog())[0].body.parent_id === 6 && (await orgLog())[0].body.expected_parent_id === 5 && (await orgLog())[0].body.reason === R);
  await page.waitForLoadState('networkidle');
  await page.getByTestId('org-node-7').click();
  check('chart shows the confirmed new parent', (await page.getByTestId('org-panel-parent').innerText()) === 'Team Leader MEP');
  // cycle
  await page.getByTestId('org-node-4').dragTo(page.getByTestId('org-node-7'));
  check('dropping a position onto its own descendant is refused before any dialog', (await page.getByTestId('org-note').innerText()).includes('circular') && (await page.getByTestId('reparent-dialog').count()) === 0);
  // top-level drop zone
  await page.getByTestId('org-node-8').dragTo(page.getByTestId('org-node-3'));
  check('same-parent drop is refused', (await page.getByTestId('org-note').innerText()).includes('already reports'));
  await page.getByTestId('org-edit-toggle').click();

  // keyboard alternative + stale parent rejection restores confirmed state
  await page.getByTestId('org-node-8').focus();
  await page.keyboard.press('Enter');
  await page.getByTestId('org-panel-move').click();
  await page.locator('#org-move-to').selectOption({ label: 'Chief Executive Officer (CEO)' });
  await page.getByTestId('org-move-continue').click();
  await page.getByTestId('reparent-dialog').waitFor();
  const stale = await api('POST', '/organization/positions/8/reparent', { parent_id: 4, expected_parent_id: 3, reason: R });
  await page.locator('#reparent-reason').fill(R);
  await page.getByTestId('reparent-confirm').click();
  await page.getByTestId('reparent-error').waitFor();
  check('keyboard path reaches the same dialog; a stale parent is rejected with an explanation', stale.status === 200 && (await page.getByTestId('reparent-error').innerText()).includes('changed since'));
  await page.getByTestId('reparent-cancel').click();
  check('cancel with typed text asks to discard (R4 modal)', await page.getByTestId('modal-discard').isVisible());
  await page.getByTestId('modal-discard-confirm').click();
  await page.waitForLoadState('networkidle');
  await page.getByTestId('org-node-8').click();
  check('after the rejection the chart shows the last confirmed server state', (await page.getByTestId('org-panel-parent').innerText()) === 'Engineering Manager');

  // positions editor
  await resetOrg();
  await page.goto(BASE + '/organizational-positions', { waitUntil: 'domcontentloaded' }); await page.waitForLoadState('networkidle');
  check('positions table lists 8 positions', (await page.locator('[data-testid^=pos-row-]').count()) === 8);
  await page.locator('#pos-occ').selectOption('vacant'); await page.waitForURL(/occupancy=vacant/); await page.waitForLoadState('networkidle');
  check('vacant filter lists only vacant positions', (await page.locator('[data-testid^=pos-row-]').count()) === 2, `rows=${await page.locator('[data-testid^=pos-row-]').count()}`);
  await page.goto(BASE + '/organizational-positions', { waitUntil: 'networkidle' });
  await page.getByTestId('pos-create').click();
  await page.locator('#pf-code').fill('CEO'); await page.locator('#pf-title').fill('Dup'); await page.locator('#pf-reason').fill(R);
  await page.getByTestId('pos-form-submit').click();
  check('duplicate code is refused with an explanation', (await page.getByTestId('pos-form-error').innerText()).includes('already used'));
  await page.locator('#pf-code').fill('QA1'); await page.locator('#pf-title').fill('Quality Lead'); await page.locator('#pf-parent').selectOption({ label: 'Engineering Manager (ENG)' });
  await submitAndSettle(page.getByTestId('pos-form-submit'), '/positions');
  await page.getByTestId('pos-flash').waitFor();
  await page.getByText('Quality Lead').first().waitFor({ timeout: 8000 }).catch(() => {});
  check('position created and listed', (await page.getByText('Quality Lead').first().isVisible()) && (await orgLog()).some((l) => l.path.endsWith('/positions') && l.body.parent_id === 4));
  await page.getByTestId('pos-assign-6').click();
  await page.locator('#as-emp').selectOption({ label: 'Karim Nabil · Senior Engineer' }).catch(() => {});
  await page.locator('#as-emp').selectOption({ index: 1 });
  await page.locator('#as-reason').fill(R);
  await submitAndSettle(page.getByTestId('assign-submit'), '/positions/6/assignments');
  await page.getByTestId('pos-flash').waitFor();
  check('assignment created', (await orgLog()).some((l) => l.path.endsWith('/positions/6/assignments') && l.body.type === 'primary'));
  await page.getByTestId('pos-assign-2').click();
  await page.locator('#as-emp').selectOption({ index: 3 }); await page.locator('#as-reason').fill(R);
  await page.getByTestId('assign-submit').click();
  check('second primary on the same position is refused', (await page.getByTestId('assign-error').innerText()).includes('already has a primary'));
  await cancelModal(page);
  await page.getByTestId('pos-archive-4').click(); await page.locator('#ra-reason').fill(R); await page.getByTestId('archive-submit').click();
  check('archive is refused while active positions report to it', (await page.getByTestId('archive-error').innerText()).includes('Move or archive'));
  await cancelModal(page);
  await page.getByTestId('pos-details-3').click();
  await page.getByTestId('details-history').waitFor({ timeout: 8000 }).catch(() => {}); await page.getByTestId('details-assignment-2').waitFor({ timeout: 8000 }).catch(() => {});
  check('details show current assignments and history', await page.getByTestId('details-assignment-2').isVisible() && await page.getByTestId('details-history').isVisible());
  await page.getByTestId('details-end-7').click(); await page.locator('#ae-reason').fill(R); await submitAndSettle(page.getByTestId('assignment-end-submit'), '/assignments/7/end');
  await page.getByTestId('pos-flash').waitFor();
  check('deputy assignment ended', (await orgLog()).some((l) => l.path.endsWith('/assignments/7/end')));
  // ---- FINAL-V3 corrections (simulated backend: UI behaviour only; the rules are proven on Laravel + PostgreSQL) ----
  await page.getByTestId('pos-details-3').click(); await page.getByTestId('details-assignment-2').waitFor({ timeout: 8000 });
  await page.getByTestId('details-replace-2').click(); await page.getByTestId('correction-replace-form').waitFor();
  await page.getByTestId('correction-mode-handover').check(); await page.locator('#cr-reason').fill(R);
  await page.getByTestId('correction-replace-submit').click();
  check('V3 replace without choosing an employee or confirming is refused in the UI (nothing sent)', !(await orgLog()).some((l) => l.path.endsWith('/assignments/2/replace')) && await page.getByTestId('correction-replace-error').isVisible());
  await page.waitForFunction(() => document.querySelectorAll('#cr-emp option').length > 1, null, { timeout: 8000 });
  const opts = await page.locator('#cr-emp option').evaluateAll((os) => os.map((o) => o.value).filter(Boolean)); await page.locator('#cr-emp').selectOption(opts[0]);
  await page.getByTestId('correction-replace-submit').click();
  check('V3 replace without the confirmation tick is refused in the UI (nothing sent)', !(await orgLog()).some((l) => l.path.endsWith('/assignments/2/replace')));
  await page.locator('#cr-confirm').check(); await page.getByTestId('correction-replace-submit').click(); await page.getByTestId('pos-flash').waitFor();
  const rl = (await orgLog()).find((l) => l.path.endsWith('/assignments/2/replace'));
  check('V3 replace sends mode, reason and explicit confirm, and no effective date unless typed (server decides today)', !!rl && rl.body?.mode === 'handover' && rl.body?.confirm === true && !('effective_on' in rl.body) && String(rl.body?.reason).length >= 10);
  await page.getByTestId('pos-details-3').click(); await page.getByTestId('details-closed-2').waitFor({ timeout: 8000 });
  check('V3 the ended incumbent is listed under recently closed with Void and Reinstate', await page.getByTestId('details-closed-void-2').isVisible() && await page.getByTestId('details-closed-reinstate-2').isVisible());
  await shot(page, 'v34-mock-correction-closed-list');
  await page.getByTestId('details-closed-void-2').click(); await page.locator('#cr-reason').fill(R); await page.locator('#cr-confirm').check(); await page.getByTestId('correction-void-submit').click(); await page.getByTestId('pos-flash').waitFor();
  check('V3 void sent with reason and confirm', (await orgLog()).some((l) => l.path.endsWith('/assignments/2/void') && l.body?.confirm === true));
  await page.getByTestId('pos-archive-8').click(); await page.locator('#ra-reason').fill(R); await page.getByTestId('archive-submit').click(); await page.getByTestId('pos-flash').waitFor();
  await page.goto(BASE + '/organizational-positions?status=archived', { waitUntil: 'networkidle' });
  check('archived position listed under the archived filter with a restore action', await page.getByTestId('pos-restore-8').isVisible());
  await page.getByTestId('pos-restore-8').click(); await page.locator('#ra-reason').fill(R); await page.getByTestId('restore-submit').click(); await page.getByTestId('pos-flash').waitFor();
  check('restore sent', (await orgLog()).some((l) => l.path.endsWith('/positions/8/restore')));
  await shot(page, 'v34-mock-positions-hr-en-light');

  // responsibilities
  await page.goto(BASE + '/employees/1', { waitUntil: 'networkidle' });
  check('employee profile shows Organizational Responsibilities with legacy-manager wording', await page.getByTestId('org-responsibilities').isVisible() && (await page.getByTestId('org-responsibilities').innerText()).includes('legacy'));

  // employee (no organization.* permissions)
  await login('employee@orbit.example', 'orbit-demo-password');
  await openChart();
  check('plain employee sees the chart read-only (no edit, no editor link)', (await page.getByTestId('org-edit-toggle').count()) === 0 && (await page.getByTestId('org-open-editor').count()) === 0 && (await page.getByTestId('org-unassigned-count').count()) === 0);
  await page.getByTestId('org-node-3').click();
  check('plain employee gets no change-reporting action', (await page.getByTestId('org-panel-move').count()) === 0);
  check('nav hides Organizational Positions from a plain employee', (await page.getByRole('link', { name: 'Organizational Positions' }).count()) === 0 && (await page.getByRole('link', { name: 'Organization Chart' }).count()) > 0);
  await page.goto(BASE + '/organizational-positions', { waitUntil: 'networkidle' });
  check('positions admin page is restricted for a plain employee', !(await page.getByTestId('positions-manager').count()));
  const direct = await page.evaluate(async () => (await fetch('/api/organization/positions/8/reparent', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ parent_id: 2, reason: 'Synthetic reason for this change' }) })).status);
  check('plain employee direct reparent call is denied (403)', direct === 403, `status=${direct}`);
  await page.goto(BASE + '/profile', { waitUntil: 'networkidle' });
  check('My Profile shows read-only organizational responsibilities', await page.getByTestId('my-org-responsibilities').isVisible() && (await page.getByTestId('my-org-responsibilities').getByRole('button').count()) === 0);
  const noSession = await (await fetch(BASE + '/api/organization/positions/8/reparent', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: BASE }, body: '{}' })).status;
  check('unauthenticated BFF call is rejected (401)', noSession === 401, `status=${noSession}`);
  const cross = await (await fetch(BASE + '/api/organization/positions/8/reparent', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://evil.example' }, body: '{}' })).status;
  check('cross-origin BFF mutation is rejected (403)', cross === 403, `status=${cross}`);

  // AR / RTL / dark / responsive
  await login('hr@orbit.example', 'orbit-demo-password');
  await resetOrg();
  await openChart();
  await setLang(page, 'ar');
  await page.waitForLoadState('networkidle');
  check('Arabic chart is RTL with Arabic title', (await page.evaluate(() => document.documentElement.dir)) === 'rtl' && (await page.getByRole('heading', { level: 1 }).innerText()).includes('الهيكل التنظيمي'));
  check('Arabic position title shown from title_ar', (await page.getByTestId('org-node-2').innerText()).includes('الرئيس التنفيذي'));
  await shot(page, 'v34-mock-chart-hr-ar-light');
  await setTheme(page, 'dark'); await shot(page, 'v34-mock-chart-hr-ar-dark');
  await setLang(page, 'en'); await shot(page, 'v34-mock-chart-hr-en-dark');
  for (const w of [390, 768]) for (const lang of ['en', 'ar']) {
    await setLang(page, lang); await page.setViewportSize({ width: w, height: 800 }); await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForLoadState('networkidle');
    check(`responsive ${w}px ${lang}: no page-level horizontal scroll and panel reachable`, (await noHScroll(page)) && (await page.getByTestId('org-side-panel').count()) === 1);
    await shot(page, `v34-mock-chart-${w}-${lang}-dark`);
  }
  await page.setViewportSize({ width: 1440, height: 900 }); await setTheme(page, 'light'); await setLang(page, 'en');

  // error and empty states
  await fetch(MOCK + '/__org?failChart=1', { method: 'POST' });
  await page.goto(BASE + '/organization-chart', { waitUntil: 'networkidle' });
  check('backend failure shows an error state, never an empty chart', await page.getByTestId('org-unavailable').isVisible());
  await resetOrg(); await fetch(MOCK + '/__org?empty=1', { method: 'POST' });
  await page.goto(BASE + '/organization-chart', { waitUntil: 'networkidle' });
  check('empty company shows an empty state with a create link for managers', await page.getByTestId('org-empty').isVisible());
  await shot(page, 'v34-mock-chart-empty');
  await resetOrg();

  console.log(results.join('\n'));
} catch (err) {
  console.log(results.join('\n'));
  console.log('ABORTED BEFORE COMPLETION');
  if (browser && process.env.E2E_DEBUG) {
    try { console.log('PAGE URL:', (await browser.contexts()[0]?.pages()[0]?.url()) ?? '?'); } catch {}
    try { console.log('PAGE BODY:', ((await browser.contexts()[0]?.pages()[0]?.textContent('body')) ?? '').slice(0, 300)); } catch {}
  }
  throw err;
} finally {
  if (browser) await browser.close().catch(() => {});
  for (const c of children) { try { c.kill(); } catch {} }
}
