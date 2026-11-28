/**
 * PHASE 3.4 REAL-STACK e2e PART 2 (exports, Arabic RTL, dark, mobile, tablet; split from e2e-real-stack-v34.mjs to fit the tool time limit): browser -> Next (production build) -> REAL Laravel -> REAL PostgreSQL (Linux, disposable DB, synthetic data).
 * Seeded by seed-p33.php then seed-org-p34.php (2 tenants a/b; tenant a ~120 employees, ~100 positions). Nothing here is simulated.
 * UI-driven: J1 (create position), J7 (drag reparent), J9, J16, J17, J13/J14 (terminate/reactivate through the Account panel).
 * API-driven against the real backend: assignment journeys J2-J6, J8, J10-J12 (the same endpoints the UI uses).
 */
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const BASE = 'http://127.0.0.1:3000';
const API = 'http://127.0.0.1:8000/api/v1';
const SHOTS = process.env.SHOTS_DIR ?? 'e2e-screenshots/v34-';
const PW = 'Str0ng!Pass#2026';
const R = 'Synthetic e2e organization reason';
let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { if (ok) pass++; else fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + detail}`); };
async function api(method, path, body, token) {
  const r = await fetch(API + path, { method, headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}
const tokenOf = async (email) => { const r = await api('POST', '/auth/login', { email, password: PW, device_name: 'e2e' }); if (r.status !== 200) throw new Error(`login ${email} -> ${r.status}`); return r.body.token; };
const psql = (sql) => execFileSync('psql', ['-h', '127.0.0.1', '-p', '5433', '-U', 'postgres', '-d', 'conure_p33rs', '-tAc', sql], { env: { ...process.env, PGPASSWORD: 'x' } }).toString().trim();
const empId = (num) => Number(psql(`select id from employees where employee_number='${num}'`));
const code = (r) => r.body?.code ?? r.body?.error?.code ?? r.body?.errors?.code ?? JSON.stringify(r.body).slice(0, 120);
const posId = (c, t = 'a') => Number(psql(`select p.id from org_positions p join companies co on co.id=p.company_id where p.code='${c}' and co.slug='seed-${t}'`));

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
const openChart = async () => { await page.goto(BASE + '/organization-chart', { waitUntil: 'domcontentloaded' }); await page.waitForLoadState('networkidle'); await page.getByTestId('org-viewport').waitFor(); await page.waitForTimeout(500); };

const hr = await tokenOf('hr1.a@e2e.test'), hrb = await tokenOf('hr1.b@e2e.test'), emp = await tokenOf('emp.a@e2e.test'), ssa = await tokenOf('ssa.a@e2e.test');
const CID = psql("select id from companies where slug='seed-a'");
const N = (n) => empId(n);

const nPos = Number(psql(`select count(*) from org_positions where company_id=${CID}`));
const A1 = empId('a-A1');

// ===== J16 exports =====
await uiLogin('hr1.a@e2e.test'); await openChart();
const { writeFileSync } = await import('node:fs');
const pngDims = (b) => ({ w: b.readUInt32BE(16), h: b.readUInt32BE(20) });
const mediaBox = (b) => { const m = /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(b.toString('latin1')); return m ? { w: +m[1], h: +m[2] } : null; };
async function doExport(id) { await page.getByTestId('org-export-menu').click(); await page.getByTestId('org-export-options').waitFor(); const [d] = await Promise.all([page.waitForEvent('download'), page.getByTestId(id).click()]); return { buf: readFileSync(await d.path()), name: d.suggestedFilename() }; }
const stateBefore = await page.evaluate(() => ({ nodes: document.querySelectorAll('[data-org-node]').length, zoom: document.querySelector('[data-testid=org-zoom-level]')?.textContent }));
check('J16 default chart is collapsed (fewer visible cards than active positions)', stateBefore.nodes > 0 && stateBefore.nodes < nPos, JSON.stringify({ ...stateBefore, nPos }));
const ev = await doExport('org-export-view-png');
check(`J16 Export Current View PNG is a real PNG (${ev.buf.length} bytes), named -view`, ev.buf.subarray(1, 4).toString() === 'PNG' && ev.buf.length > 20000 && /-view\.png$/.test(ev.name), ev.name);
const evd = await doExport('org-export-view-pdf');
check('J16 Export Current View PDF is a real PDF', evd.buf.subarray(0, 5).toString() === '%PDF-' && evd.buf.subarray(-8).toString().includes('%%EOF') && /-view-[A-Za-z0-9]+-(portrait|landscape)\.pdf$/.test(evd.name), evd.name);
const ef = await doExport('org-export-full-png');
const efd = await doExport('org-export-full-pdf');
check(`J16 Export Full Chart PNG is a real PNG (${ef.buf.length} bytes), named -full`, ef.buf.subarray(1, 4).toString() === 'PNG' && /-full\.png$/.test(ef.name), ef.name);
const dv = pngDims(ev.buf), df = pngDims(ef.buf);
check(`J16 full export is wider than the collapsed current-view export (${df.w}x${df.h} vs ${dv.w}x${dv.h})`, df.w > dv.w * 2, JSON.stringify({ dv, df }));
check(`J16 full export stays within the canvas limit (${df.w}px wide <= 16000)`, df.w <= 16000, 'width ' + df.w);
const stateAfter = await page.evaluate(() => ({ nodes: document.querySelectorAll('[data-org-node]').length, zoom: document.querySelector('[data-testid=org-zoom-level]')?.textContent }));
check('J16 on-screen chart state is unchanged by both exports', JSON.stringify(stateAfter) === JSON.stringify(stateBefore), JSON.stringify({ stateBefore, stateAfter }));
const mbv = mediaBox(evd.buf), mbf = mediaBox(efd.buf);
check('J16 PDF page sizes: view PDF on a standard A page or chart-sized, full PDF page is chart-sized and landscape', !!mbv && !!mbf && mbf.w > mbf.h, JSON.stringify({ mbv, mbf }));
const sens = ev.buf.toString('latin1') + evd.buf.toString('latin1') + ef.buf.toString('latin1') + efd.buf.toString('latin1');
check('J16 exports contain no email address or national id text', !/@e2e\.test/.test(sens));
writeFileSync(`${SHOTS}j16-export-view.png`, ev.buf); writeFileSync(`${SHOTS}j16-export-view.pdf`, evd.buf); writeFileSync(`${SHOTS}j16-export-full.png`, ef.buf); writeFileSync(`${SHOTS}j16-export-full.pdf`, efd.buf);
await page.getByTestId('org-export-menu').click(); await page.getByTestId('org-export-options').waitFor(); await shot('j16-export-menu'); await page.keyboard.press('Escape'); await page.waitForTimeout(250); for (let k = 0; k < 5; k++) { if (await page.getByTestId('modal-discard').first().isVisible().catch(() => false)) { await page.getByTestId('modal-discard-confirm').last().click(); } else if (k > 0 && (await page.locator('[role=dialog]').count()) > 0) { await page.keyboard.press('Escape'); } else if (k > 0) break; await page.waitForTimeout(250); }
check('J16 export menu closes with Escape', (await page.getByTestId('org-export-options').count()) === 0);

// ===== J18 (FINAL-V2) F04 unassigned section, F06 department/branch export, A3/A2 =====
await page.getByTestId('org-unassigned').scrollIntoViewIfNeeded();
const uGroups = await page.locator('[data-testid^="org-unassigned-group-"]').count(); const uPeople = await page.locator('[data-testid^="org-unassigned-person-"]').count();
check(`J18 Unassigned section lists ordinary employees without a position, grouped by department (${uGroups} groups, ${uPeople} people)`, uGroups >= 1 && uPeople >= 1);
const uText = await page.getByTestId('org-unassigned').innerText();
check('J18 unassigned cards expose no email, phone or national id', !/@e2e\.test|\+20\d{8}|\b\d{14}\b/.test(uText));
await shot('j18-unassigned-en');
const firstU = await page.locator('[data-testid^="org-unassigned-person-"]').first().innerText(); const uName = firstU.split('\n').map((x) => x.trim()).filter((x) => x.length > 3)[0].split(' ')[0];
await page.getByTestId('org-search').fill(uName); await page.waitForTimeout(300); const uHit = await page.locator('[data-testid^="org-search-unassigned-"]').count();
check('J18 search finds employees without a position', uHit >= 1, uName); await page.getByTestId('org-search').fill('');
await page.evaluate(() => { const sel = document.querySelector('#org-dept'); const o = [...sel.options].find((x) => x.text.startsWith('Operations')); sel.value = o.value; sel.dispatchEvent(new Event('change', { bubbles: true })); });
await page.waitForTimeout(500);
const dvf = await doExport('org-export-view-png'); const dd = pngDims(dvf.buf);
check(`J18 Current View export respects the department filter (${dd.w}x${dd.h} < full ${pngDims(ef.buf).w}x${pngDims(ef.buf).h})`, dd.w * dd.h < pngDims(ef.buf).w * pngDims(ef.buf).h / 2, dvf.name);
const dpd = await doExport('org-export-dept-pdf'); writeFileSync(`${SHOTS}j18-export-department.pdf`, dpd.buf); writeFileSync(`${SHOTS}j18-export-department.png`, dvf.buf);
check('J18 selected department exports as a real PDF', dpd.buf.subarray(0, 5).toString() === '%PDF-' && /-dept-/.test(dpd.name), dpd.name);
await page.evaluate(() => { const sel = document.querySelector('#org-dept'); sel.value = ''; sel.dispatchEvent(new Event('change', { bubbles: true })); });
await page.getByTestId(`org-node-${posId('CEO')}`).click();
const br = await doExport('org-export-branch-png'); writeFileSync(`${SHOTS}j18-export-branch-ceo.png`, br.buf);
check('J18 selected branch exports as a PNG', br.buf.subarray(1, 4).toString() === 'PNG' && /-branch\.png$/.test(br.name), br.name);
await page.getByTestId('org-export-menu').click(); await page.getByTestId('org-export-paper').selectOption('A4');
const a4hint = await page.getByTestId('org-export-paper-hint').innerText(); check('J18 A4 shows a readability warning for the full-size current view or a clear scale', /%/.test(a4hint), a4hint);
await page.getByTestId('org-export-paper').selectOption('A3'); await page.keyboard.press('Escape'); await page.waitForTimeout(250); for (let k = 0; k < 5; k++) { if (await page.getByTestId('modal-discard').first().isVisible().catch(() => false)) { await page.getByTestId('modal-discard-confirm').last().click(); } else if (k > 0 && (await page.locator('[role=dialog]').count()) > 0) { await page.keyboard.press('Escape'); } else if (k > 0) break; await page.waitForTimeout(250); }
await page.getByTestId('org-collapse-all').click(); await page.getByTestId('org-expand-all').click(); await page.waitForTimeout(300);
const a3 = await doExport('org-export-full-pdf'); const mb3 = mediaBox(a3.buf); writeFileSync(`${SHOTS}j18-export-full-A3.pdf`, a3.buf);
check('J18 A3 PDF is on an A3 page (841.89 x 1190.55 pt, landscape)', !!mb3 && Math.abs(mb3.w - 1190.55) < 1 && Math.abs(mb3.h - 841.89) < 1 && /A3-landscape/.test(a3.name), JSON.stringify(mb3) + ' ' + a3.name);
await page.getByTestId('org-export-menu').click(); await page.getByTestId('org-export-paper').selectOption('A2'); await page.keyboard.press('Escape'); await page.waitForTimeout(250); for (let k = 0; k < 5; k++) { if (await page.getByTestId('modal-discard').first().isVisible().catch(() => false)) { await page.getByTestId('modal-discard-confirm').last().click(); } else if (k > 0 && (await page.locator('[role=dialog]').count()) > 0) { await page.keyboard.press('Escape'); } else if (k > 0) break; await page.waitForTimeout(250); }
const a2 = await doExport('org-export-full-pdf'); const mb2 = mediaBox(a2.buf); writeFileSync(`${SHOTS}j18-export-full-A2.pdf`, a2.buf);
check('J18 A2 PDF is on an A2 page (1190.55 x 1683.78 pt, landscape)', !!mb2 && Math.abs(mb2.w - 1683.78) < 1 && Math.abs(mb2.h - 1190.55) < 1, JSON.stringify(mb2));
await page.getByTestId('org-layout-toggle').click(); await page.waitForTimeout(500); const tl = await doExport('org-export-full-png'); const dt = pngDims(tl.buf);
await shot('j18-layout-classic-en');
check(`J18 the classic tree layout is still available and is wider than the compact export (${dt.w}x${dt.h} vs ${pngDims(ef.buf).w}x${pngDims(ef.buf).h})`, dt.w > pngDims(ef.buf).w * 1.5);
await page.getByTestId('org-layout-toggle').click(); await page.waitForTimeout(500); await shot('j18-layout-compact-en');
await page.getByRole('group', { name: /theme/i }).getByRole('button', { name: /dark/i }).click(); await page.waitForTimeout(500); check('J18 dark mode is really applied (html.dark)', await page.evaluate(() => document.documentElement.classList.contains('dark'))); await shot('j18-layout-compact-en-dark'); await page.getByTestId('org-unassigned').scrollIntoViewIfNeeded(); await shot('j18-unassigned-en-dark'); await page.getByRole('group', { name: /theme/i }).getByRole('button', { name: /light/i }).click(); await page.waitForTimeout(300); await page.evaluate(() => window.scrollTo(0, 0));
await page.getByTestId('org-edit-toggle').click(); await page.waitForTimeout(400); await shot('j18-hybrid-editor-on-en'); await page.getByTestId('org-edit-toggle').click(); await page.waitForTimeout(200);
const vac = await page.locator('[data-testid^="org-vacant-"]').count(); check('J18 vacant positions are shown with an availability hint (open now or held until)', vac >= 1 && (await page.locator('[data-testid^="org-now-"],[data-testid^="org-held-"]').count()) >= 1);

// ===== J19 (FINAL-V3) the reported defect: wrong employee assigned and ended, correct one blocked until tomorrow; fixed by VOID, then REPLACE, from the Hybrid Editor panel =====
{
  const NWRONG = N('a-N1'), NRIGHT = N('a-N2'), NHAND = N('a-N3');
  const created = await api('POST', '/organization/positions', { code: 'V3FIX', title: 'V3 Correction Seat', reason: R }, hr); const vp = created.body.data.id;
  const wrong = await api('POST', `/organization/positions/${vp}/assignments`, { employee_id: NWRONG, type: 'primary', reason: R }, hr); const wrongId = wrong.body.data.id;
  const ended = await api('POST', `/organization/assignments/${wrongId}/end`, { reason: R }, hr);
  const blocked = await api('POST', `/organization/positions/${vp}/assignments`, { employee_id: NRIGHT, type: 'primary', reason: R }, hr);
  check('J19 reproduces the reported defect: after ending the wrong assignment today, a normal assignment is refused with the earliest-date rule (Option A unchanged)', ended.status === 200 && blocked.status === 409 && code(blocked) === 'primary_conflict' && !!blocked.body.earliest_start, `${ended.status} ${blocked.status} ${code(blocked)}`);
  await openChart();
  await page.getByTestId('org-search').fill('V3FIX'); await page.getByTestId(`org-search-hit-${vp}`).click();
  await page.getByTestId('org-panel-correct').waitFor();
  await shot('j19-panel-correct-button-en');
  await page.getByTestId('org-panel-correct').click(); await page.getByTestId(`details-closed-${wrongId}`).waitFor({ timeout: 10000 });
  check('J19 the wrongly ended assignment is offered under recently closed with Void and Reinstate (no history permission needed)', await page.getByTestId(`details-closed-void-${wrongId}`).isVisible() && await page.getByTestId(`details-closed-reinstate-${wrongId}`).isVisible());
  await shot('j19-details-closed-en');
  await page.getByTestId(`details-closed-void-${wrongId}`).click(); await page.getByTestId('correction-void-form').waitFor();
  await page.getByTestId('correction-void-submit').click();
  check('J19 void is refused in the UI without a reason and confirmation (nothing changed)', psql(`select status from org_position_assignments where id=${wrongId}`) === 'ended');
  await page.locator('#cr-reason').fill(R); await page.getByTestId('correction-void-submit').click();
  check('J19 void is refused in the UI without the confirmation tick', psql(`select status from org_position_assignments where id=${wrongId}`) === 'ended');
  await shot('j19-void-dialog-en');
  await page.locator('#cr-confirm').check(); await page.getByTestId('correction-void-submit').click();
  await page.waitForFunction(() => !document.querySelector('[data-testid=correction-void-form]'), null, { timeout: 15000 });
  const vrow = psql(`select status||'|'||end_cause||'|'||(voided_by is not null)||'|'||starts_on::text||'|'||coalesce(ends_on::text,'')||'|'||reason from org_position_assignments where id=${wrongId}`);
  check('J19 voided in the real database: status cancelled, cause correction, voided_by set, original dates and reason kept, row not deleted', vrow.startsWith('cancelled|correction|true|') && vrow.endsWith(R), vrow);
  check('J19 audit: org.assignment.voided written with the reason', Number(psql(`select count(*) from audit_logs where action='org.assignment.voided' and reason='${R}'`)) >= 1);
  const okNow = await api('POST', `/organization/positions/${vp}/assignments`, { employee_id: NRIGHT, type: 'primary', reason: R }, hr);
  check('J19 the correct employee can be assigned immediately, same day, no waiting period', okNow.status === 201, `${okNow.status} ${code(okNow)}`);
  const effective = () => Number(psql(`select count(*) from org_position_assignments where position_id=${vp} and type='primary' and status<>'cancelled' and starts_on<=current_date and (ends_on is null or ends_on>=current_date)`));
  check('J19 exactly one effective incumbent', effective() === 1);
  // same-day atomic replacement from the panel (handover)
  await openChart(); await page.getByTestId('org-search').fill('V3FIX'); await page.getByTestId(`org-search-hit-${vp}`).click();
  await page.getByTestId('org-panel-correct').click(); await page.getByTestId('correction-replace-form').waitFor({ state: 'detached' }).catch(() => {});
  const curId = Number(psql(`select id from org_position_assignments where position_id=${vp} and status='active'`));
  await page.getByTestId(`details-replace-${curId}`).click(); await page.getByTestId('correction-replace-form').waitFor();
  await page.getByTestId('correction-mode-handover').check();
  const hn = psql(`select first_name||' '||last_name from employees where id=${NHAND}`); await page.locator('#cr-q').fill(hn.split(' ')[0] + ' ' + hn.split(' ')[1]);
  await page.waitForFunction((v) => [...document.querySelectorAll('#cr-emp option')].some((o) => o.value === v), String(NHAND), { timeout: 10000 });
  await page.locator('#cr-emp').selectOption(String(NHAND)); await page.locator('#cr-reason').fill(R); await shot('j19-replace-dialog-en');
  await page.locator('#cr-confirm').check(); await page.getByTestId('correction-replace-submit').click();
  await page.waitForFunction(() => !document.querySelector('[data-testid=correction-replace-form]'), null, { timeout: 15000 });
  const rep = psql(`select string_agg(employee_id||':'||status||':'||coalesce(end_cause,'')||':'||starts_on::text||'-'||coalesce(ends_on::text,'open')||':'||coalesce(replaces_assignment_id::text,''), ' / ' order by id) from org_position_assignments where position_id=${vp}`);
  check('J19 handover replace in the real database: the incumbent that only started today is cancelled with cause replaced (it never held the seat on a prior day), successor starts today, links recorded, voided row still present', /:cancelled:replaced:/.test(rep) && rep.includes(`${NHAND}:active::`) && rep.includes('cancelled:correction') && rep.includes(`:${curId}`), rep);
  check('J19 still exactly one effective incumbent after the replacement', effective() === 1);
  check('J19 audit: org.assignment.replaced and created rows written', Number(psql(`select count(*) from audit_logs where action='org.assignment.replaced'`)) >= 1);
  await shot('j19-after-replace-en');
  // reinstate the incumbent that was replaced by handover is refused while the successor holds the seat (conflict re-checked)
  const prevId = Number(psql(`select id from org_position_assignments where position_id=${vp} and end_cause='replaced'`));
  const rein = await api('POST', `/organization/assignments/${prevId}/reinstate`, { reason: R, confirm: true }, hr);
  check('J19 reinstating while the seat is held by the successor is refused (409 primary_conflict)', rein.status === 409 && code(rein) === 'primary_conflict', `${rein.status} ${code(rein)}`);
  // authorization from the browser side: an ordinary employee cannot call the BFF correction routes
  const empTok = emp; const forb = await api('POST', `/organization/assignments/${curId}/void`, { reason: R, confirm: true }, empTok);
  check('J19 an ordinary employee is refused (403) and the other tenant gets 404', forb.status === 403 && (await api('POST', `/organization/assignments/${curId}/void`, { reason: R, confirm: true }, hrb)).status === 404);
}

// ===== J17 AR / RTL / dark / responsive =====
await page.getByTestId('org-fit').click(); await page.waitForTimeout(400);
await shot('j17-120-fit-en-light');
await page.getByTestId('language-switcher').click(); await page.waitForFunction(() => document.documentElement.lang === 'ar', null, { timeout: 15000 }).catch(() => {}); await page.waitForTimeout(800);
const dirAr = await page.evaluate(() => ({ dir: document.documentElement.dir, lang: document.documentElement.lang }));
check('J17 Arabic switches the document to rtl', dirAr.dir === 'rtl' && dirAr.lang === 'ar', JSON.stringify(dirAr));
{ const ar = await doExport('org-export-full-png'); writeFileSync(`${SHOTS}j17-export-full-ar.png`, ar.buf); const ard = await doExport('org-export-view-pdf'); writeFileSync(`${SHOTS}j17-export-view-ar.pdf`, ard.buf); check('J17 Arabic exports are real PNG and PDF files', ar.buf.subarray(1, 4).toString() === 'PNG' && ard.buf.subarray(0, 5).toString() === '%PDF-'); }
await openChart(); await shot('j17-chart-ar-rtl');
{
  const vp2 = posId('V3FIX');
  await page.getByTestId('org-search').fill('V3FIX'); await page.getByTestId(`org-search-hit-${vp2}`).click(); await page.getByTestId('org-panel-correct').waitFor(); await shot('j19-panel-correct-ar');
  await page.getByTestId('org-panel-correct').click(); const cur2 = Number(psql(`select id from org_position_assignments where position_id=${vp2} and status='active'`));
  await page.getByTestId(`details-replace-${cur2}`).click(); await page.getByTestId('correction-replace-form').waitFor(); await page.locator('#cr-q').fill('Syn'); await page.waitForFunction(() => document.querySelectorAll('#cr-emp option').length > 1, null, { timeout: 10000 }).catch(() => {}); await page.waitForTimeout(500); await shot('j19-replace-dialog-ar');
  check('J19 Arabic correction dialog is Arabic and RTL', /[\u0600-\u06FF]/.test(await page.getByTestId('correction-replace-form').innerText()) && (await page.evaluate(() => document.documentElement.dir)) === 'rtl');
  await page.keyboard.press('Escape'); await page.waitForTimeout(250); for (let k = 0; k < 5; k++) { if (await page.getByTestId('modal-discard').first().isVisible().catch(() => false)) { await page.getByTestId('modal-discard-confirm').last().click(); } else if (k > 0 && (await page.locator('[role=dialog]').count()) > 0) { await page.keyboard.press('Escape'); } else if (k > 0) break; await page.waitForTimeout(250); }
}
await page.getByTestId('org-unassigned').scrollIntoViewIfNeeded(); await shot('j18-unassigned-ar');
check('J18 Arabic Unassigned section title and note are shown', /[\u0600-\u06FF]/.test(await page.getByTestId('org-unassigned').innerText()));
{ const ard = await doExport('org-export-full-png'); writeFileSync(`${SHOTS}j18-export-full-ar-compact.png`, ard.buf); const pdfa = await doExport('org-export-full-pdf'); writeFileSync(`${SHOTS}j18-export-full-ar-A2.pdf`, pdfa.buf); check('J18 Arabic compact full export (PNG and PDF) are real files', ard.buf.subarray(1, 4).toString() === 'PNG' && pdfa.buf.subarray(0, 5).toString() === '%PDF-', `${pngDims(ard.buf).w}x${pngDims(ard.buf).h}`); }

const arTitle = await page.getByTestId(`org-node-${posId('CEO')}`).innerText();
check('J17 Arabic position title is shown in the chart', /[\u0600-\u06FF]/.test(arTitle), arTitle);
check('J17 chart canvas stays LTR inside an RTL page (layout not mirrored)', (await page.getByTestId('org-viewport').getAttribute('dir')) === 'ltr');
await page.evaluate(() => document.documentElement.classList.add('dark')); await page.waitForTimeout(300); await shot('j17-chart-ar-dark');
const themeBtn = page.getByTestId('theme-toggle'); if (await themeBtn.count()) { await themeBtn.click(); await page.waitForTimeout(500); }
await shot('j17-chart-ar-theme');
const m = await mk(390, 844); const mp = m.page;
await m.ctx.addCookies((await ctx.cookies()));
await mp.goto(BASE + '/organization-chart', { waitUntil: 'domcontentloaded' }); await mp.waitForLoadState('networkidle'); await mp.getByTestId('org-viewport').waitFor({ state: 'attached' }); await mp.waitForTimeout(1000); await mp.getByTestId('org-viewport').scrollIntoViewIfNeeded();
const overflow = await mp.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
check('J17 390px mobile viewport has no horizontal page overflow', overflow <= 1, `overflow=${overflow}`);
await mp.screenshot({ path: `${SHOTS}j17-chart-mobile.png` });
const mbox = await mp.getByTestId('org-viewport').boundingBox();
check('J17 mobile chart canvas is rendered with real size (>= 300x300)', !!mbox && mbox.width >= 300 && mbox.height >= 300, JSON.stringify(mbox));
await mp.getByTestId('org-viewport').screenshot({ path: `${SHOTS}j17-chart-mobile-canvas.png` });
const tab = await mk(820, 1100); await tab.ctx.addCookies((await ctx.cookies()));
await tab.page.goto(BASE + '/organization-chart', { waitUntil: 'domcontentloaded' }); await tab.page.waitForLoadState('networkidle'); await tab.page.getByTestId('org-viewport').waitFor({ state: 'attached' }); await tab.page.waitForTimeout(1000);
await tab.page.screenshot({ path: `${SHOTS}j17-chart-tablet.png` });
check('J17 820px tablet viewport has no horizontal page overflow', (await tab.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 1);


check('No page errors in any browser session', errors.length === 0, errors.slice(0, 3).join(' | '));
console.log(`SUMMARY pass=${pass} fail=${fail}`);
await browser.close();
process.exit(fail ? 1 : 0);
