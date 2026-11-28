/**
 * FINAL-V3 regression: sign-in credentials must never reach a URL or a server log, even when JavaScript is off or has not hydrated.
 * Starts the mock backend (:4100) and the production Next server (:3000) itself, captures the Next server output to a file and inspects it.
 * Synthetic credentials only.
 */
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = fileURLToPath(new URL('..', import.meta.url));
const next = path.join(root, 'node_modules', 'next', 'dist', 'bin', 'next');
const mock = fileURLToPath(new URL('./mock-backend.mjs', import.meta.url));
const SHOTS = path.join(root, 'e2e-screenshots') + '/';
mkdirSync(SHOTS, { recursive: true });
const LOGF = '/tmp/p34w/logs/login-nojs-next-server.log';
const PW = 'Synthetic-Only-Pw-9X!';
const EM = 'synthetic.user@example.test';
let pass = 0, fail = 0;
const check = (n, ok, d = '') => { (ok ? pass++ : fail++); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${d ? '  -> ' + d : ''}`); };
const up = async (u) => { try { return (await fetch(u)).status > 0; } catch { return false; } };
const wait = async (u) => { for (let i = 0; i < 60; i++) { if (await up(u)) return true; await new Promise(r => setTimeout(r, 500)); } return false; };
const env = { ...process.env, ORBIT_API_BASE_URL: 'http://127.0.0.1:4100/api/v1', ORBIT_APP_ORIGIN: 'http://127.0.0.1:3000', ORBIT_ALLOW_INSECURE_LOCAL_ORIGIN: 'true' };
const logFd = (await import('node:fs')).openSync(LOGF, 'w');
const m = spawn(process.execPath, [mock], { stdio: 'ignore', env });
const n = spawn(process.execPath, [next, 'start', '-p', '3000'], { stdio: ['ignore', logFd, logFd], env });
let browser;
try {
  if (!(await wait('http://127.0.0.1:4100/api/v1/auth/me')) || !(await wait('http://127.0.0.1:3000/login'))) throw new Error('servers did not start');
  browser = await chromium.launch();
  const submit = async (ctx, label) => {
    const page = await ctx.newPage();
    await page.goto('http://127.0.0.1:3000/login', { waitUntil: 'domcontentloaded' });
    const form = await page.evaluate(() => { const f = document.querySelector('form'); return { method: f?.method, action: f?.getAttribute('action') }; });
    check(`${label}: the form is a POST form with a safe action`, form.method === 'post' && form.action === '/api/auth/login-fallback', JSON.stringify(form));
    await page.locator('input[type=email], input[name=email]').first().fill(EM);
    await page.locator('input[type=password]').first().fill(PW);
    await Promise.all([page.waitForLoadState('load').catch(() => {}), page.locator('button[type=submit]').first().click()]);
    await page.waitForTimeout(1500);
    const url = page.url();
    check(`${label}: the URL never contains the password or e-mail`, !url.includes(PW) && !url.includes(encodeURIComponent(PW)) && !/password=|email=/.test(url), url);
    check(`${label}: the visitor is returned to the sign-in page with the safe notice, not signed in`, /\/login\?notice=script-required/.test(url) && (await ctx.cookies()).every(c => !/session|token/i.test(c.name)), url);
    const txt = await page.locator('body').innerText();
    check(`${label}: the notice is shown and the password is not echoed`, /JavaScript/i.test(txt) && !txt.includes(PW));
    await page.screenshot({ path: `${SHOTS}v3-login-fallback-${label.replace(/\W+/g, '-')}.png` });
    await page.close();
  };
  // 1. JavaScript disabled
  await submit(await browser.newContext({ javaScriptEnabled: false }), 'js-disabled');
  // 2. JavaScript enabled but the scripts never load (failed / delayed hydration)
  const ctx2 = await browser.newContext();
  await ctx2.route('**/_next/static/**', r => r.abort());
  await submit(ctx2, 'hydration-failed');
  // 3. legacy GET with credentials in the query is dropped
  const ctx3 = await browser.newContext({ javaScriptEnabled: false });
  const p3 = await ctx3.newPage();
  await p3.goto(`http://127.0.0.1:3000/login?email=${encodeURIComponent(EM)}&password=${encodeURIComponent(PW)}`, { waitUntil: 'load' });
  check('GET /login with credentials in the query is redirected to a clean URL', !/password=|email=/.test(p3.url()), p3.url());
  // 4. normal JS submit still signs in via the JSON route (mock) and still rejects bad origin
  const ctx4 = await browser.newContext();
  const bad = await ctx4.request.post('http://127.0.0.1:3000/api/auth/login', { data: { email: EM, password: PW }, headers: { Origin: 'http://evil.example' } });
  check('a foreign origin is still rejected by the JSON login route (403)', bad.status() === 403, String(bad.status()));
  const fb = await ctx4.request.post('http://127.0.0.1:3000/api/auth/login-fallback', { form: { email: EM, password: PW }, maxRedirects: 0 });
  check('the native fallback answers 303 and sets no session cookie', fb.status() === 303 && !(fb.headers()['set-cookie'] || '').includes('session'), String(fb.status()));
  await new Promise(r => setTimeout(r, 500));
  const log = readFileSync(LOGF, 'utf8');
  check('the Next.js server log contains neither the password nor the e-mail', !log.includes(PW) && !log.includes(encodeURIComponent(PW)) && !log.includes(EM) && !log.includes(encodeURIComponent(EM)), `log bytes=${log.length}`);
} catch (e) { fail++; console.log('FAIL  suite error: ' + e.message); } finally {
  await browser?.close(); n.kill(); m.kill();
}
console.log(`SUMMARY pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
