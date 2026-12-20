// The HTML file and the web version in other browsers: opens, reads a picture, makes a code with a working check, keeps the
// history after a reload, works offline, and sends nothing. Usage: node browsers.mjs firefox webkit (or chromium:<path>)
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
const playwright = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');

const html = path.resolve('dist', fs.readdirSync('dist').find((f) => f.endsWith('.html'))), types = { html: 'text/html', js: 'text/javascript', webmanifest: 'application/manifest+json', png: 'image/png' };
const server = http.createServer((q, r) => { const f = new URL(q.url, 'http://x').pathname.replace(/^\/barquill\//, '') || 'index.html', p = path.join('dist/pages', f); if (!fs.existsSync(p)) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'Content-Type': types[f.split('.').pop()] || 'application/octet-stream' }); r.end(fs.readFileSync(p)); });
await new Promise((r) => server.listen(0, '127.0.0.1', r)); const site = `http://localhost:${server.address().port}/barquill/`;
let failed = 0; const check = (ok, t) => { console.log(`${ok ? '::notice::ok' : '::error::FAIL'} ${t}`); if (!ok) failed++; };
for (const arg of process.argv.slice(2)) {
  const [name, executablePath] = arg.split(':'), browser = await playwright[name].launch({ executablePath });
  for (const [what, url] of [['HTML file', 'file://' + html], ['web version', site]]) {
    const label = `${name} ${browser.version()}, ${what}`;
    try {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } }), p = await context.newPage(), problems = [], sent = [];
      p.on('pageerror', (e) => problems.push(e.message)); p.on('request', (q) => { if (/^(https?|wss?):/.test(q.url()) && !q.url().startsWith(site)) sent.push(q.url()); });
      const ready = () => p.waitForFunction(() => window.__barquill && window.__barquill.state.engine && window.__barquill.loaded, null, { timeout: 60000 });
      await p.goto(url); await ready();
      await p.setInputFiles('#file', 'tests/fixtures/test-sheet.png'); await p.waitForFunction(() => window.__barquill.state.session.length >= 14, null, { timeout: 60000 }).catch(() => {});
      const read = await p.evaluate(() => window.__barquill.state.session.length), want = JSON.parse(fs.readFileSync('tests/fixtures/test-sheet.json')), got = await p.evaluate(() => window.__barquill.state.session.map((x) => x.text)); const missed = want.filter((w) => !got.includes(w.text)).map((w) => w.title); if (missed.length) console.log('not read: ' + missed.join(', '));
      await p.click('#to-create'); await p.fill('#fields [name=url]', 'example.com/menu'); const verdict = async () => { await p.waitForTimeout(250); await p.waitForFunction(() => /good|risky|bad/.test(document.querySelector('#verdict').className), null, { timeout: 60000 }).catch(() => {}); return p.evaluate(() => document.querySelector('#verdict').dataset.result); };
      const plain = await verdict(); await p.setInputFiles('#logoFile', 'assets/icon-1024.png'); await p.waitForSelector('#logoTools:not([hidden])'); const logo = await verdict();
      const [d] = await Promise.all([p.waitForEvent('download'), p.click('#savePng')]); const saved = fs.statSync(await d.path()).size;
      check(read === 14 && plain === 'Reliable' && logo === 'Reliable' && saved > 1000, `${label}: ${read} of 14 codes read; code ${plain}, with a logo ${logo}; picture saved`);
      await p.waitForTimeout(300); const offline = what === 'web version' && name !== 'webkit'; // Playwright's WebKit cannot go offline with a service worker
      if (offline) { await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForTimeout(1500); await context.setOffline(true); }
      await p.reload(); await ready(); const kept = await p.evaluate(() => [window.__barquill.app.history.items.length, window.__barquill.app.history.problem].join()); check(kept === '15,', `${label}: history kept after a reload${offline ? ' while offline' : ''}: ${kept}`);
      check(!problems.length && !sent.length, `${label}: no errors, nothing sent ${[...problems, ...sent].join(' | ')}`); await context.close();
    } catch (e) { check(false, `${label}: ${e.message}`); }
  }
  await browser.close();
}
server.close(); process.exit(failed ? 1 : 0);
