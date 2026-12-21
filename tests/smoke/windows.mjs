// Smoke test for the Windows app: scans a picture, makes a code, checks links, and that the history survives a restart.
// Usage: node windows.mjs <exe> <test sheet.png> <out folder> <label>: in full, on a copy built with WebView2's debugging port open.
//        node windows.mjs <exe> starts <out folder> <label>: the app as it ships: opens its window and has no such port.
import { chromium } from 'playwright-core';
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const [exe, sheet, out, label] = process.argv.slice(2), PORT = 9333, name = path.basename(exe), wait = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(out, { recursive: true });
let failed = 0; const errors = [];
const check = (ok, text) => { console.log(`${ok ? '::notice::ok' : '::error::FAIL'} ${label}: ${text}`); if (!ok) failed++; };
const running = () => { try { return execSync(`tasklist /FI "IMAGENAME eq ${name}" /FO CSV /NH`).toString().includes(name); } catch { return false; } };
async function stop() { for (let i = 0; i < 40 && running(); i++) { try { execSync(`taskkill /F /T /IM "${name}"`, { stdio: 'ignore' }); } catch { /* gone */ } await wait(500); } }
async function start() {
  const began = Date.now(); spawn(exe, [], { detached: true, stdio: 'ignore' }).unref();
  for (let i = 0; i < 120; i++) {
    try {
      const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`), page = browser.contexts().flatMap((c) => c.pages()).find((p) => /tauri\.localhost/.test(p.url()));
      if (page) {
        page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
        await page.waitForFunction(() => window.__barquill && window.__barquill.state.engine && window.__barquill.loaded, null, { timeout: 60000 });
        console.log(`ready after ${Date.now() - began} ms`); return page;
      }
      await browser.close();
    } catch { /* not up yet */ }
    await wait(500);
  }
  throw new Error('could not connect to the app; running: ' + running());
}
if (sheet === 'starts') {
  await stop(); spawn(exe, [], { env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`, BARQUILL_TEST_DEVTOOLS_PORT: String(PORT) }, detached: true, stdio: 'ignore' }).unref();
  let title = ''; for (let i = 0; i < 60 && !/Barquill/.test(title); i++) { await wait(500); try { title = execSync(`powershell -NoProfile -Command "(Get-Process -Name '${path.basename(exe, '.exe')}' -ErrorAction SilentlyContinue).MainWindowTitle"`).toString().trim(); } catch { /* not yet */ } }
  check(/Barquill/.test(title), `window opens: ${title}`); await wait(8000); const open = await fetch(`http://127.0.0.1:${PORT}/json/version`).then(() => true, () => false);
  check(running() && !open, 'keeps running, no debugging port'); await stop(); process.exit(failed ? 1 : 0);
}
try {
  await stop(); let page = await start(); await page.screenshot({ path: `${out}/${label}-start.png` });
  check(await page.evaluate(() => isSecureContext && !!navigator.mediaDevices && !!navigator.mediaDevices.getDisplayMedia), 'webcam and screen scanning available');
  // The test machine has no webcam: the app starts on pictures, Use the webcam says so, and Back returns.
  const shown = (q) => page.evaluate((x) => { const e = document.querySelector(x); return !!e && !e.hidden && e.getClientRects().length > 0; }, q);
  check(await shown('#desk') && await shown('#paste') && await shown('#screen') && await shown('#webcam'), 'starts on pictures, paste and the screen');
  await page.click('#webcam'); await page.waitForFunction(() => !document.querySelector('#msg').hidden && !/Starting|Getting/.test(document.querySelector('#msgText').textContent), null, { timeout: 20000 }).catch(() => {});
  const said = await page.textContent('#msgText'); check(await shown('#stopWebcam'), `webcam: "${said}", with a way back`); await page.screenshot({ path: `${out}/${label}-webcam.png` });
  await page.click('#stopWebcam'); check(await shown('#desk') && await page.evaluate(() => !window.__barquill.state.stream), 'back to pictures, webcam off');
  await page.setInputFiles('#file', path.resolve(sheet)); await page.waitForFunction(() => window.__barquill.state.session.length >= 14, null, { timeout: 60000 }).catch(() => {});
  const found = await page.evaluate(() => window.__barquill.state.session.length); check(found === 14, `picture scanned: ${found} of 14 codes`); await page.screenshot({ path: `${out}/${label}-scan.png` });
  await page.click('#to-create'); await page.fill('#fields [name=url]', 'example.com/menu'); await page.waitForFunction(() => /good|risky|bad/.test(document.querySelector('#verdict').className), null, { timeout: 30000 }).catch(() => {});
  const verdict = await page.evaluate(() => document.querySelector('#verdict').dataset.result); check(verdict === 'Reliable', `code made: ${verdict}`); await page.screenshot({ path: `${out}/${label}-create.png` });
  const refused = await page.evaluate(async () => { const r = []; for (const url of ['file:///C:/Windows/System32/calc.exe', 'ms-settings:display', 'javascript:alert(1)']) { try { await window.__TAURI__.core.invoke('open_url', { url }); r.push('opened'); } catch { r.push('refused'); } } return r.join(); });
  check(refused === 'refused,refused,refused', `unsafe links: ${refused}`);
  await page.click('#to-settings'); await page.selectOption('#themeChoice', 'dark'); await wait(500); check(await page.evaluate(() => document.documentElement.dataset.theme) === 'dark', 'dark theme'); await page.screenshot({ path: `${out}/${label}-dark.png` });
  await page.selectOption('#themeChoice', 'auto'); await wait(1500); await stop(); page = await start();
  const kept = await page.evaluate(() => window.__barquill.app.history.items.length); check(kept === 14, `history after a restart: ${kept} codes`);
  check(!errors.length, 'no page errors ' + errors.join(' | '));
} catch (e) { check(false, String(e.message || e)); }
await stop(); process.exit(failed ? 1 : 0);
