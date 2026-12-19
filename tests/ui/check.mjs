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
{ // 3. Camera choice, torch and haptics, on an imitation of the Galaxy S24 Ultra's cameras
  const browser = await chromium.launch({ executablePath: chrome });
  const p = await browser.newPage({ viewport: { width: 412, height: 883 } });
  await p.addInitScript(() => {
    const cams = [['1', 'camera 1, facing front'], ['3', 'camera 3, facing front'], ['2', 'camera 2, facing back'], ['0', 'camera 0, facing back']];
    let allowed = false; window.torch = false; window.buzzes = [];
    window.BarquillAndroid = { haptic: (k) => window.buzzes.push(k), setBarsDark() {}, copy(t) { window.copied = t; }, device: () => 'imitation' };
    const md = navigator.mediaDevices || {};
    Object.defineProperty(navigator, 'mediaDevices', { value: md, configurable: true });
    md.enumerateDevices = async () => cams.map(([id, label]) => ({ kind: 'videoinput', deviceId: allowed ? id : '', label: allowed ? label : '' }));
    md.getUserMedia = async ({ video }) => {
      allowed = true;
      const id = video.deviceId ? video.deviceId.exact : '2', c = document.createElement('canvas'); c.width = 1080; c.height = 1920;
      const g = c.getContext('2d'); setInterval(() => { g.fillStyle = '#777'; g.fillRect(0, 0, 1080, 1920); }, 60);
      const s = c.captureStream(15), t = s.getVideoTracks()[0];
      Object.defineProperty(t, 'label', { value: cams.find((x) => x[0] === id)[1] });
      const born = performance.now();
      t.getSettings = () => ({ deviceId: id, width: 1080, height: 1920, zoom: 1 });
      t.getCapabilities = () => (id === '0' && performance.now() - born > 250 ? { torch: true, zoom: { min: 1, max: 10 } } : {});
      t.applyConstraints = async (k) => { const a = k.advanced[0]; if ('torch' in a) { if (id !== '0') throw new Error('no torch'); window.torch = a.torch; } };
      return s;
    };
  });
  await p.goto(url);
  const label = () => p.evaluate(() => window.__barquill.track && window.__barquill.track.label);
  await p.waitForSelector('#zoomWrap:not([hidden])', { timeout: 20000 });
  check(await label() === 'camera 0, facing back', 'camera: main back camera chosen');
  await p.click('#torch'); await p.waitForFunction(() => window.torch === true, null, { timeout: 5000 }).catch(() => {});
  check(await p.evaluate(() => window.torch), 'torch: turns on'); check((await p.getAttribute('#torch', 'aria-pressed')) === 'true', 'torch: button shows it is on');
  await p.screenshot({ path: 'tests/ui/out/torch.png' });
  await p.click('#torch'); await p.waitForTimeout(100); check(!(await p.evaluate(() => window.torch)), 'torch: turns off');
  await p.selectOption('#cam', '2'); await p.waitForFunction(() => window.__barquill.track && window.__barquill.track.label.startsWith('camera 2')); await p.waitForTimeout(1300);
  await p.click('#torch'); await p.waitForFunction(() => window.torch === true, null, { timeout: 8000 }).catch(() => {});
  check(await p.evaluate(() => window.torch) && await label() === 'camera 0, facing back', 'torch: switches from a camera without one');
  await p.evaluate(() => { window.buzzes.length = 0; }); await p.click('#clear'); await p.click('#report');
  check((await p.evaluate(() => window.buzzes.join())) === 'tap,tap', 'haptics: one tick per button');
  check((await p.evaluate(() => window.copied)).includes('Torch: true'), 'report mentions the torch');
  await browser.close();
}
{ // 4. Android shell's camera, imitated: pictures in sensor orientation, lenses, torch, tap to focus
  const browser = await chromium.launch({ executablePath: chrome });
  const p = await browser.newPage({ viewport: { width: 412, height: 883 }, deviceScaleFactor: 2 });
  const problems = []; p.on('pageerror', (e) => problems.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  const frame = fs.readFileSync('tests/ui/out/frame.gray');
  await p.route('**/*', (r) => (r.request().url().includes('/camera/frame')
    ? r.fulfill({ body: frame, contentType: 'application/octet-stream', headers: { 'X-Width': '1920', 'X-Height': '1080', 'X-Rotation': '90' } })
    : r.fulfill({ path: path.join(path.dirname(page), 'android/index.html'), contentType: 'text/html' })));
  await p.addInitScript(() => {
    const s = { state: 'running', error: '', info: 'imitation', firstPicture: 400, lens: '1×', lenses: ['0.6×', '1×', '3×', '5×'], torch: true, torchOn: false, zoom: 1, minZoom: 0.6, maxZoom: 10 };
    window.calls = []; const change = (o) => { Object.assign(s, o); window.__cameraChanged(); };
    window.BarquillAndroid = { cameraState: () => JSON.stringify(s), startCamera() {}, sinceStart: () => 700, setCameraRect: (...a) => { window.rect = a; }, haptic() {}, setBarsDark() {}, device: () => 'imitation',
      copy: (t) => { window.copied = t; }, torch: (on) => change({ torchOn: on }), lens: (l) => change({ lens: l, zoom: parseFloat(l) }), zoom: (z) => change({ zoom: z }), focus: (x, y) => window.calls.push([x, y]) };
  });
  await p.goto('https://appassets.androidplatform.net/assets/index.html');
  await p.waitForFunction(() => window.__barquill.results.length >= 13, null, { timeout: 30000 }).catch(() => {});
  const got = await results(p);
  check(got.length >= 12 && got.every((g) => want.some((w) => w.text === g.text)), `Android camera: ${got.length} of ${want.length} read, nothing misread`);
  check(got.some((g) => g.format === 'PDF417'), 'Android camera: PDF417 read');
  await p.evaluate(() => { document.querySelector('#stage').style.background = `#ccc`; }); await p.screenshot({ path: 'tests/ui/out/native.png' });
  await p.click('#lenses button:nth-child(3)'); check(await p.evaluate(() => document.querySelector('#lenses [aria-pressed=true]').dataset.lens) === '3×', 'lens: 3× chosen and lit');
  await p.evaluate(() => {
    const el = document.querySelector('#stage'), t = (id, x) => new Touch({ identifier: id, target: el, clientX: x, clientY: 200 });
    const send = (type, d) => el.dispatchEvent(new TouchEvent(type, { touches: d ? [t(1, 200 - d), t(2, 200 + d)] : [], bubbles: true }));
    send('touchstart', 50); send('touchmove', 70); send('touchmove', 100); send('touchend', 0);
  });
  check(await p.evaluate(() => { const b = document.querySelector('#lenses [aria-pressed=true]'); return b.dataset.lens + b.textContent; }) === '5×6×', 'pinch doubles the zoom and the lit button shows it');
  for (const y of [100, 205, 333, 470]) {
    await p.evaluate((v) => document.querySelector('#results').scrollTo(0, v), y); await p.waitForTimeout(500);
    const cut = await p.evaluate(() => { const top = document.querySelector('#results').getBoundingClientRect().top; return [...document.querySelectorAll('#results li')].some((l) => { const r = l.getBoundingClientRect(); return r.top < top - 1 && r.bottom > top + 1; }); });
    check(!cut, `results list: nothing sliced at the top (scrolled ${y})`);
  }
  await p.evaluate(() => { document.querySelector('#results').scrollTo(0, 0); }); await p.screenshot({ path: 'tests/ui/out/zoomed.png' });
  await p.click('#torch'); check(await p.getAttribute('#torch', 'aria-pressed') === 'true', 'Android torch icon lights up');
  await p.click('#stage', { position: { x: 200, y: 100 } }); check(await p.evaluate(() => window.calls.join()) === '400,200', 'tap to focus');
  check((await p.evaluate(() => window.rect)).every((x) => Number.isInteger(x)), 'picture placed behind the page');
  check(!problems.length, 'no page errors ' + problems.join(' | '));
  await browser.close();
}
{ // 4b. Everyday codes: recognised, secrets hidden, handed over only on a tap
  const browser = await chromium.launch({ executablePath: chrome });
  const p = await browser.newPage({ viewport: { width: 412, height: 883 }, deviceScaleFactor: 2 });
  await p.addInitScript(() => { window.acts = []; window.BarquillAndroid = { act: (j) => window.acts.push(JSON.parse(j)), haptic() {}, setBarsDark() {}, copy(t) { window.copied = t; }, device: () => 'imitation' }; });
  await p.goto(url); await p.waitForFunction(() => window.__barquill.engine);
  await p.setInputFiles('#file', 'tests/fixtures/everyday-sheet.png'); await p.waitForFunction(() => window.__barquill.results.length >= 12, null, { timeout: 30000 }).catch(() => {});
  const kinds = await p.evaluate(() => window.__barquill.results.map((r) => r.info.kind).sort().join());
  check(kinds === 'contact,contact,email,event,event,link,otp,phone,place,sms,wifi,wifi', `everyday codes recognised: ${kinds}`);
  check(await p.evaluate(() => window.acts.length) === 0, 'nothing opened by itself');
  const shown = await p.textContent('#list'); check(!shown.includes('not-a-real-password') && !shown.includes('JBSWY3DPEHPK3PXP'), 'passwords and keys hidden');
  for (const name of ['Join', 'Add contact', 'Add to calendar', 'Open', 'Call', 'Write email', 'Write message', 'Show on map']) await p.click(`#list button:text-is("${name}")`);
  check(await p.evaluate(() => window.acts.map((a) => a.type).join()) === 'wifi,contact,event,open,phone,email,sms,place', 'each button hands over the right thing');
  await p.click('#report'); check(!/Sample|Test Wi|example/.test(await p.evaluate(() => window.copied)), 'report holds no contents');
  await p.evaluate(() => { document.body.style.gridTemplateRows = 'auto 0 1fr'; document.querySelector('#toast').hidden = true; });
  await p.setViewportSize({ width: 412, height: 2900 }); await p.screenshot({ path: 'tests/ui/out/everyday.png' });
  check(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'everyday codes fit the width');
  await browser.close();
}
{ // 4c. Blurred product barcodes on curved packs: a wrong number must never be shown (some of these fool the engine)
  const { browser, p } = await open([], { width: 412, height: 883 });
  let right = 0, wrong = 0; const files = fs.readdirSync('tests/fixtures/blurred');
  for (const f of files) {
    await p.evaluate(() => { document.querySelector('#clear').click(); document.querySelector('#toast').textContent = ''; });
    await p.setInputFiles('#file', 'tests/fixtures/blurred/' + f);
    await p.waitForFunction(() => /found|No code/.test(document.querySelector('#toast').textContent), null, { timeout: 20000 });
    for (const g of await results(p)) g.text === f.slice(5, 18) ? right++ : wrong++;
  }
  check(wrong === 0 && right >= 9, `blurred product codes: ${right} right, ${wrong} wrong of ${files.length}`);
  await browser.close();
}
{ // 5. A carton barcode cut off at the edge must not be taken for a shorter one
  const { browser, p } = await open([], { width: 412, height: 883 });
  await p.setInputFiles('#file', 'tests/ui/out/cut.png'); await p.waitForTimeout(3000);
  const got = await p.evaluate(() => window.__barquill.results.map((r) => ({ text: r.text, unsure: r.unsure })));
  check(got.every((g) => g.unsure), `cut-off ITF: not passed off as a sound code ${JSON.stringify(got)}`);
  await browser.close();
}
process.exit(failed ? 1 : 0);
