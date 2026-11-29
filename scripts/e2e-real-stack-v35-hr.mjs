/**
 * PHASE 3.5 REAL-STACK: HR project permission configuration through the EXISTING Roles & Permissions UI.
 * Real Next production build -> real Laravel -> real PostgreSQL (disposable DB, synthetic data, seed-p33.php + seed-p35.php).
 * No project permission is granted by default to anyone: the System Super Admin grants them in the UI, then HR sees the module.
 */
import { chromium } from 'playwright';
const BASE = 'http://127.0.0.1:3000', PW = 'Str0ng!Pass#2026', SHOTS = process.env.SHOTS_DIR ?? 'e2e-screenshots/v35-';
let pass = 0, fail = 0;
const check = (name, ok, detail = '') => { if (ok) pass++; else fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + detail}`); };
const browser = await chromium.launch();
const mk = async () => { const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } }); const page = await ctx.newPage(); return page; };
const settle = async (p) => { await p.waitForLoadState('networkidle'); await p.waitForTimeout(400); };
const login = async (p, email) => { await p.goto(BASE + '/login', { waitUntil: 'domcontentloaded' }); await settle(p); await p.getByLabel('Work email').fill(email); await p.getByLabel('Password', { exact: true }).fill(PW); await p.getByRole('button', { name: 'Sign in' }).click(); await p.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 }); await settle(p); };
const nav = (p) => p.locator('nav a').evaluateAll((a) => a.map((x) => x.getAttribute('href')));

const hr = await mk(); await login(hr, 'hr1.a@e2e.test');
let links = await nav(hr);
check('H1 before configuration HR sees no Projects or Project Settings navigation (no default project privilege)', !links.includes('/projects') && !links.includes('/project-settings'), links.join(','));
check('H1b My Projects is still available to everyone (self-service)', links.includes('/my-projects'));
const apiList = await hr.evaluate(async () => { const r = await fetch('/api/projects'); return { s: r.status, n: ((await r.json().catch(() => ({}))).data ?? []).length }; });
check('H2 before configuration the projects API gives HR no projects and no create right', [401, 403, 404].includes(apiList.s) || (apiList.s === 200 && apiList.n === 0), JSON.stringify(apiList));
await hr.goto(BASE + '/projects', { waitUntil: 'domcontentloaded' }); await settle(hr);
check('H2b before configuration the Projects page offers HR no create action', (await hr.getByTestId('project-create').count()) === 0);

const ssa = await mk(); await login(ssa, 'ssa.a@e2e.test');
await ssa.goto(BASE + '/access', { waitUntil: 'domcontentloaded' }); await settle(ssa);
await ssa.getByTestId('role-add').click(); await ssa.locator('#role-name').fill('Projects Coordinator'); await ssa.locator('#role-name-ar').fill('منسق المشاريع');
const codes = ['employees.view', 'projects.view.any', 'projects.history.view.any', 'projects.create', 'projects.edit.any', 'projects.status.any', 'projects.managers.manage.any', 'projects.members.manage.any', 'projects.structure.manage.any', 'projects.roles.configure', 'projects.templates.configure'];
let enabled = 0;
for (const c of codes) { const box = ssa.locator(`input[data-perm="${c}"]`); if (await box.count()) { if (!(await box.isDisabled())) { await box.check(); enabled++; } } }
check('H3 all project permissions are listed and grantable in the Roles & Permissions UI', enabled === codes.length, String(enabled));
await ssa.screenshot({ path: `${SHOTS}h1-role-permissions-en.png` });
await ssa.getByTestId('role-review').click(); await ssa.getByTestId('role-confirm').click(); await settle(ssa);
check('H4 custom role created', (await ssa.getByText('Projects Coordinator').count()) > 0);
await ssa.getByTestId('access-tab-users').click(); await settle(ssa);
await ssa.getByPlaceholder(/Search/i).fill('hr1.a@e2e.test'); await ssa.waitForTimeout(1200);
const row = ssa.locator('[data-testid^=access-user-]').filter({ hasText: 'hr1.a@e2e.test' }).first(); await row.waitFor();
await row.getByRole('button').first().click();
await ssa.getByLabel('Projects Coordinator').check(); await ssa.getByTestId('assign-review').click(); const rev = await ssa.getByTestId('assign-review-panel').innerText(); await ssa.screenshot({ path: `${SHOTS}h2-assign-role-review-en.png` });
await ssa.getByTestId('assign-confirm').click(); await settle(ssa);
await ssa.waitForTimeout(800);
check('H5 the review step lists the added role before confirming', /Projects Coordinator/.test(rev), rev);

await hr.reload({ waitUntil: 'domcontentloaded' }); await settle(hr);
links = await nav(hr);
check('H6 after configuration HR sees Projects and Project Settings', links.includes('/projects') && links.includes('/project-settings'), links.join(','));
await hr.goto(BASE + '/projects', { waitUntil: 'domcontentloaded' }); await settle(hr);
check('H7 HR can open the Projects page and the create action is offered', (await hr.getByTestId('project-create').count()) === 1);
await hr.screenshot({ path: `${SHOTS}h3-hr-projects-en.png` });
await hr.getByTestId('project-create').click(); await hr.locator('#np-name').fill('HR Synthetic Project'); await hr.locator('#np-code').fill('HR-1'); await hr.getByTestId('project-create-submit').click();
await hr.waitForURL(/\/projects\/\d+$/, { timeout: 15000 }); await settle(hr);
check('H8 HR created a project after being granted permission', (await hr.getByTestId('project-status').innerText()).trim() === 'Draft');
await hr.screenshot({ path: `${SHOTS}h4-hr-project-created-en.png` });
console.log(`\nSUMMARY pass=${pass} fail=${fail}`);
await browser.close();
process.exit(fail ? 1 : 0);
