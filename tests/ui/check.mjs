// Automated check, run on every build: photo scanning, live scanning with a simulated camera, themes, no network, no errors.
// Usage: node tests/ui/check.mjs <chrome> <page.html> <camera.mjpeg>
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright-core');
const [chrome, page, camera] = process.argv.slice(2);
const want = JSON.parse(fs.readFileSync('tests/fixtures/test-sheet.json', 'utf8'));
fs.mkdirSync('tests/ui/out', { recursive: true });
let failed = 0;
const check = (ok, text) => { console.log((ok ? 'ok    ' : 'FAIL  ') + text); if (!ok) failed++; };
const url = 'file://' + path.resolve(page);

async function open(args, viewport) {
  const browser = await chromium.launch({ executablePath: chrome, args });
  const p = await browser.newPage({ viewport, deviceScaleFactor: 2 });
  const problems = [], network = [];
  p.on('pageerror', (e) => problems.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  p.on('request', (r) => { if (!/^(file|blob|data):/.test(r.url())) network.push(r.url()); });
  await p.goto(url); await p.waitForFunction(() => window.__barquill.engine, null, { timeout: 30000 });
  return { browser, p, problems, network };
}
const results = (p) => p.evaluate(() => window.__barquill.results.map((r) => ({ text: r.text, format: r.format })));

{ // 1. Photo, no camera
  const { browser, p, problems, network } = await open([], { width: 412, height: 883 });
  await p.setInputFiles('#file', 'tests/fixtures/test-sheet.png');
  await p.waitForFunction(() => window.__barquill.results.length > 0, null, { timeout: 60000 });
  const got = await results(p);
  for (const w of want) check(got.some((g) => g.text === w.text), `photo: ${w.title}`);
  check(got.length === want.length, `photo: ${want.length} codes, no extras (${got.length})`);
  if (got.length !== want.length) console.log(got);
  for (const t of ['light', 'dark']) { while (!(await p.textContent('#theme')).endsWith(t)) await p.click('#theme'); check(await p.evaluate(() => document.documentElement.dataset.theme) === t, `theme: ${t}`); await p.screenshot({ path: `tests/ui/out/photo-${t}.png` }); }
  check(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'phone width: nothing sticks out');
  check(!problems.length, 'no page errors ' + problems.join(' | ')); check(!network.length, 'no network requests ' + network.join(' '));
  await browser.close();
}
{ // 2. Live, simulated camera
  const { browser, p, problems, network } = await open(['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${path.resolve(camera)}`], { width: 412, height: 883 });
  await p.waitForFunction(() => window.__barquill.results.length >= 3, null, { timeout: 60000 }).catch(() => {});
  await p.waitForTimeout(1500);
  const got = await results(p);
  check(got.length >= 3, `live camera: ${got.map((g) => g.format).join(', ')}`);
  check(got.every((g) => want.some((w) => w.text === g.text)), 'live camera: nothing misread');
  console.log('      ' + await p.textContent('#stats'));
  await p.screenshot({ path: 'tests/ui/out/live.png' });
  check(!problems.length, 'no page errors ' + problems.join(' | ')); check(!network.length, 'no network requests ' + network.join(' '));
  await browser.close();
}
process.exit(failed ? 1 : 0);
