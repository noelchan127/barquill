// Automated check, run on every build: scanning photos and a simulated camera, history, creating, themes, no network, no errors.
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

const ready = (p) => p.waitForFunction(() => window.__barquill.state.engine && window.__barquill.loaded, null, { timeout: 30000 });
const closed = (p) => p.waitForFunction(() => document.querySelector('#card').hidden);
async function open(args, viewport) {
  const browser = await chromium.launch({ executablePath: chrome, args });
  const p = await browser.newPage({ viewport, deviceScaleFactor: 2, isMobile: viewport.width < 600, hasTouch: viewport.width < 600 });
  const problems = [], network = [];
  p.on('pageerror', (e) => problems.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  p.on('request', (r) => { if (!/^(file|blob|data):/.test(r.url())) network.push(r.url()); });
  await p.goto(url); await ready(p);
  return { browser, p, problems, network };
}
const results = (p) => p.evaluate(() => window.__barquill.state.session.map((r) => ({ text: r.text, format: r.format })));

{ // 1. Photo, no camera
  const { browser, p, problems, network } = await open([], { width: 412, height: 883 });
  await p.setInputFiles('#file', 'tests/fixtures/test-sheet.png');
  await p.waitForFunction(() => window.__barquill.state.session.length > 0, null, { timeout: 60000 });
  const got = await results(p);
  for (const w of want) check(got.some((g) => g.text === w.text), `photo: ${w.title}`);
  check(got.length === want.length, `photo: ${want.length} codes, no extras (${got.length})`);
  if (got.length !== want.length) console.log(got);
  await p.waitForTimeout(2600); await p.screenshot({ path: 'tests/ui/out/photo.png' });
  for (const t of ['light', 'dark']) { await p.click('#to-settings'); await p.selectOption('#themeChoice', t); check(await p.evaluate(() => document.documentElement.dataset.theme) === t, `theme: ${t}`); for (const s of ['settings', 'history', 'create']) { await p.click('#to-' + s); await p.waitForTimeout(250); check(await p.evaluate((x) => { const e = document.getElementById(x); return e.scrollWidth <= e.clientWidth + 1; }, s), `${s}: nothing sticks out`); await p.screenshot({ path: `tests/ui/out/${s}-${t}.png` }); } }
  check(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'phone width: nothing sticks out');
  check(!problems.length, 'no page errors ' + problems.join(' | ')); check(!network.length, 'no network requests ' + network.join(' '));
  await browser.close();
}
{ // 2. Live, simulated camera
  const { browser, p, problems, network } = await open(['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${path.resolve(camera)}`], { width: 412, height: 883 });
  // The clip shows each barcode only briefly, so on a slow machine it can take several rounds.
  await p.waitForFunction(() => window.__barquill.state.session.length >= 3, null, { timeout: 180000 }).catch(() => {});
  await p.waitForTimeout(1500);
  const got = await results(p);
  check(got.length >= 3, `live camera: ${got.map((g) => g.format).join(', ')}`);
  check(got.every((g) => want.some((w) => w.text === g.text)), 'live camera: nothing misread');
  check(await p.evaluate(() => window.__barquill.app.history.items.length) === got.length, 'live camera: everything saved to history');
  await p.click('#to-history'); await p.waitForTimeout(300); check(await p.evaluate(() => !window.__barquill.state.stream), 'camera is switched off on other screens'); await p.click('#to-scan'); await p.waitForFunction(() => window.__barquill.state.running, null, { timeout: 10000 }).catch(() => {}); check(await p.evaluate(() => window.__barquill.state.running), 'camera comes back');
  await p.screenshot({ path: 'tests/ui/out/live.png' });
  check(!problems.length, 'no page errors ' + problems.join(' | ')); check(!network.length, 'no network requests ' + network.join(' '));
  await browser.close();
}
{ // 2b. Computer: the webcam is used only when asked, and turning it off goes back to pictures, pasting and the screen
  const { browser, p, problems, network } = await open(['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${path.resolve(camera)}`], { width: 1280, height: 900 });
  const shown = (id) => p.evaluate((i) => { const e = document.getElementById(i); return !e.hidden && e.getClientRects().length > 0; }, id);
  check(await shown('desk') && !(await p.evaluate(() => window.__barquill.state.stream)), 'computer: starts with pictures and the screen, webcam off');
  await p.click('#webcam'); await p.waitForFunction(() => window.__barquill.state.running, null, { timeout: 10000 }).catch(() => {});
  check(await p.evaluate(() => window.__barquill.state.running) && !(await shown('desk')) && await shown('stopWebcam'), 'computer: webcam on, with a way back');
  await p.screenshot({ path: 'tests/ui/out/webcam.png' });
  await p.click('#stopWebcam'); await p.waitForTimeout(300);
  check(await shown('desk') && await shown('paste') && await p.evaluate(() => !window.__barquill.state.stream && !window.__barquill.state.running), 'computer: stop webcam goes back to Paste and Scan the screen, camera off');
  await p.click('#to-history'); await p.click('#to-scan'); await p.waitForTimeout(500);
  check(await shown('desk') && await p.evaluate(() => !window.__barquill.state.stream), 'computer: webcam stays off after changing screens');
  await p.click('#webcam'); await p.waitForFunction(() => window.__barquill.state.running, null, { timeout: 10000 }).catch(() => {}); check(await p.evaluate(() => window.__barquill.state.running), 'computer: webcam can be turned on again');
  check(!problems.length, 'no page errors ' + problems.join(' | ')); check(!network.length, 'no network requests ' + network.join(' '));
  await browser.close();
}
{ // 2d. Computer: Stop webcam pressed while the webcam is still starting leaves it off
  const { browser, p, problems } = await open(['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${path.resolve(camera)}`], { width: 1280, height: 900 });
  await p.evaluate(() => { const was = navigator.mediaDevices.enumerateDevices.bind(navigator.mediaDevices); navigator.mediaDevices.enumerateDevices = async () => { await new Promise((r) => setTimeout(r, 300)); return was(); }; });
  await p.click('#webcam'); await p.waitForFunction(() => window.__barquill.state.stream, null, { timeout: 10000 }).catch(() => {}); await p.click('#stopWebcam'); await p.waitForTimeout(1200);
  check(await p.evaluate(() => !window.__barquill.state.running && !window.__barquill.state.stream && !document.querySelector('#desk').hidden && document.querySelector('#stage').getAttribute('aria-label') === 'Camera off'), 'computer: stopping a webcam that is still starting leaves it off');
  check(!problems.length, 'no page errors ' + problems.join(' | ')); await browser.close();
}
{ // 2e. Computer: a refused webcam offers a way back, and does not ask again by itself
  const browser = await chromium.launch({ executablePath: chrome }), p = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await p.addInitScript(() => { window.asks = 0; navigator.mediaDevices.getUserMedia = async () => { window.asks++; throw new DOMException('denied', 'NotAllowedError'); }; });
  await p.goto(url); await ready(p); await p.click('#webcam'); await p.waitForFunction(() => /may not use the camera/.test(document.querySelector('#msgText').textContent), null, { timeout: 10000 }).catch(() => {});
  const visible = await p.isVisible('#stopWebcam'); await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await p.waitForTimeout(500);
  check(visible && await p.evaluate(() => window.asks) === 1, 'computer: refused webcam shows a way back and does not ask again by itself');
  check(await p.innerText('#stopWebcam') === 'Back', 'computer: with no picture, the button says Back: ' + await p.innerText('#stopWebcam'));
  await p.click('#stopWebcam'); check(await p.isVisible('#paste'), 'computer: back to Paste after a refused webcam'); await browser.close();
}
{ // 2f. Computer: if the scanner cannot start, the message is not hidden behind the picture panel
  const browser = await chromium.launch({ executablePath: chrome }), p = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await p.addInitScript(() => { window.Worker = function () { const me = { postMessage() { setTimeout(() => me.onmessage({ data: { id: 1, ok: false, error: 'test failure' } })); }, terminate() {} }; return me; }; });
  await p.goto(url); await p.waitForTimeout(1500);
  check(await p.isVisible('#msgText') && /could not start/.test(await p.textContent('#msgText')), 'computer: scanner failure is shown');
  check(!(await p.isVisible('#stopWebcam')) && !(await p.isVisible('#photo')), 'computer: no buttons that cannot work on the failure screen');
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  for (const n of [1, 2]) { await p.evaluate((k) => { const d = new DataTransfer(); for (let i = 0; i < k; i++) d.items.add(new File([new Uint8Array(8)], `a${i}.png`, { type: 'image/png' })); document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true })); }, n); await p.waitForTimeout(400); check(/scanner could not start/.test(await p.textContent('#toast')) && !errors.length, `computer: pasting ${n} picture(s) after a failure says why ${errors.join(' | ')}`); }
  await browser.close();
}
{ // 2g. Computer: the webcam is unplugged; Escape; pressed before the scanner is ready; narrow and short windows
  const args = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${path.resolve(camera)}`];
  { const { browser, p, problems } = await open(args, { width: 1280, height: 900 });
    const on = async () => { await p.click('#webcam'); await p.waitForFunction(() => window.__barquill.state.running, null, { timeout: 10000 }).catch(() => {}); };
    await on(); await p.evaluate(() => window.__barquill.state.track.dispatchEvent(new Event('ended'))); await p.waitForTimeout(200);
    check(await p.evaluate(() => !window.__barquill.state.running && !window.__barquill.state.stream) && /camera stopped/.test(await p.textContent('#msgText')) && await p.innerText('#stopWebcam') === 'Back' && await p.isVisible('#start'), 'computer: an unplugged webcam is reported, with Try again and Back');
    await p.click('#stopWebcam'); check(await p.isVisible('#paste'), 'computer: Back after an unplugged webcam');
    await on(); check(await p.innerText('#stopWebcam') === 'Stop webcam', 'computer: the button says Stop webcam again');
    await p.setInputFiles('#file', 'tests/fixtures/test-sheet.png'); await p.waitForFunction(() => !document.querySelector('#card').hidden, null, { timeout: 30000 }).catch(() => {});
    await p.keyboard.press('Escape'); const cardShut = await p.evaluate(() => document.querySelector('#card').hidden && window.__barquill.state.running);
    await p.keyboard.press('Escape'); await p.waitForTimeout(200);
    check(cardShut && await p.isVisible('#paste') && await p.evaluate(() => !window.__barquill.state.stream), 'computer: Escape closes the card, then turns off the webcam');
    check(!problems.length, 'no page errors ' + problems.join(' | ')); await browser.close(); }
  { const browser = await chromium.launch({ executablePath: chrome, args }), p = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await p.addInitScript(() => { const W = window.Worker; window.Worker = function (u) { const me = new W(u), post = me.postMessage.bind(me); me.postMessage = (m, t) => (m.type === 'init' ? setTimeout(() => post(m, t), 1500) : post(m, t)); return me; }; });
    await p.goto(url); await p.waitForSelector('#webcam', { state: 'visible' }); await p.click('#webcam');
    check(await p.isVisible('#msgText') && await p.textContent('#msgText') === 'Getting ready…', 'computer: webcam pressed before the scanner is ready says Getting ready: ' + await p.textContent('#msgText'));
    await p.waitForFunction(() => window.__barquill.state.running, null, { timeout: 15000 }).catch(() => {}); check(await p.evaluate(() => window.__barquill.state.running), 'computer: then the webcam starts'); await browser.close(); }
  for (const [w, h] of [[380, 600], [900, 480]]) {
    const browser = await chromium.launch({ executablePath: chrome, args }), p = await browser.newPage({ viewport: { width: w, height: h } }); // a narrow computer window, not a phone
    await p.goto(url); await ready(p); await p.click('#webcam'); await p.waitForFunction(() => window.__barquill.state.running, null, { timeout: 10000 }).catch(() => {});
    await p.evaluate(() => { document.querySelector('#camWrap').hidden = false; document.querySelector('#cam').append(new Option('Integrated Webcam HD'), new Option('USB camera')); document.querySelector('#zoomWrap').hidden = false; });
    await p.setInputFiles('#file', 'tests/fixtures/test-sheet.png'); await p.waitForFunction(() => !document.querySelector('#card').hidden, null, { timeout: 30000 }).catch(() => {}); await p.waitForTimeout(300);
    const bad = await p.evaluate(() => { const ids = ['stopWebcam', 'camWrap', 'zoomWrap', 'photo', 'card'], b = (i) => document.getElementById(i).getBoundingClientRect(), out = []; for (const i of ids) { const r = b(i); if (r.width < 40 || r.height < 40) out.push(i + ' squashed'); if (r.right > innerWidth + 1) out.push(i + ' off screen'); for (const j of ids) { const q = b(j); if (i < j && r.left < q.right && r.right > q.left && r.top < q.bottom && r.bottom > q.top) out.push(i + ' over ' + j); } } const s = document.getElementById('stopWebcam'); if (s.scrollHeight > s.clientHeight + 1 || s.getBoundingClientRect().height > 53) out.push('label wraps'); return out; });
    check(!bad.length, `computer ${w}×${h}: webcam controls fit, nothing overlaps ${bad.join(', ')}`); await p.screenshot({ path: `tests/ui/out/webcam-${w}x${h}.png` }); await browser.close();
  }
}
{ // 2h. History, Create and contact files: the fixes from the December review
  const browser = await chromium.launch({ executablePath: chrome }), ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: 'Australia/Sydney' }), p = await ctx.newPage(), problems = [];
  p.on('pageerror', (e) => problems.push(e.message));
  await p.clock.setFixedTime(new Date('2026-12-21T22:30:00Z')); // 9:30 in the morning on 22 December in Sydney, still the 21st in UTC
  await p.addInitScript(() => { window.__TAURI__ = { core: { invoke: async (cmd, bytes, o) => { if (cmd !== 'save_file') return null; window.savedNames = [...(window.savedNames || []), decodeURIComponent(o.headers['x-file-name'])]; window.savedText = new TextDecoder().decode(bytes); if (window.slowSave) await new Promise((r) => { window.finishSave = r; }); return 'C:\\test\\' + decodeURIComponent(o.headers['x-file-name']); } } }; });
  await p.goto(url); await ready(p);
  const add = (text, format = 'QRCode') => p.evaluate(([t, f]) => window.__barquill.app.history.add({ text: t, format: f, source: 'Photo' }), [text, format]);
  for (const t of ['WIFI:S:One;T:WPA;P:password1;;', 'WIFI:S:Two;T:WPA;P:password2;;', 'https://a.example.com/', 'https://b.example.com/']) await add(t);
  await p.click('#to-history'); await p.click('#chooseStart');
  await p.click('#historyList .item-open:has-text("a.example.com")'); await p.click('#historyList .item-open:has-text("b.example.com")');
  await p.click('#filters button:has-text("Wi-Fi")'); await p.click('#chooseAll');
  const chosen = await p.evaluate(() => document.querySelectorAll('#historyList [aria-pressed=true]').length), count = await p.textContent('#chooseCount');
  check(chosen === 2 && count === '4 chosen, 2 not shown here', `history: All chooses the codes shown, and says how many chosen are hidden (${chosen}; ${count})`);
  await p.click('#chooseAll'); check(await p.textContent('#chooseCount') === '2 chosen, 2 not shown here', 'history: All again unchooses only the codes shown: ' + await p.textContent('#chooseCount'));
  await p.click('#chooseCancel'); await p.click('#filters button:has-text("All")');
  { const b = await p.$('#historyList .item-open'), r = await b.boundingBox(); await p.mouse.move(r.x + 40, r.y + 20); await p.mouse.down({ button: 'right' }); await p.waitForTimeout(800); await p.mouse.up({ button: 'right' }); check(await p.isHidden('#chooseBar'), 'history: holding the right mouse button does not start choosing'); }
  // A note typed and then Star tapped without leaving the box (as in Safari)
  await p.click('#historyList .item-open:has-text("a.example.com")'); await p.fill('#noteText', 'kept note');
  await p.evaluate(() => [...document.querySelectorAll('#detailBody button')].find((b) => /Star/.test(b.textContent)).click());
  check(await p.evaluate(() => window.__barquill.app.history.items.find((x) => x.text.includes('a.example.com')).note) === 'kept note' && await p.inputValue('#noteText') === 'kept note', 'history: a note being typed is kept when Star is tapped');
  // A picture pasted while the details are open
  await p.evaluate(() => { const d = new DataTransfer(); d.items.add(new File([new Uint8Array(8)], 'x.png', { type: 'image/png' })); document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true })); }); await p.waitForTimeout(300);
  check(await p.evaluate(() => !document.querySelector('#detail').open && !document.querySelector('#scan').hidden), 'paste with the details open: they close and Scan shows');
  // A MECARD contact saved as a contact file keeps every field
  await add('MECARD:N:Sample,Robin;ORG:Example Pty Ltd;TITLE:Engineer;TEL:0491570156;EMAIL:robin@example.com;URL:https://example.com;ADR:1 Test St, Sampletown;BDAY:19900101;NOTE:Met at the expo\\, Hall 2;;');
  await p.click('#to-history'); await p.click('#historyList .item-open >> nth=0'); await p.click('#detailBody button:has-text("Save contact file")'); await p.waitForTimeout(300);
  const vcf = await p.evaluate(() => window.savedText || '');
  check(['N:Sample;Robin;;;', 'FN:Robin Sample', 'ORG:Example Pty Ltd', 'TITLE:Engineer', 'TEL:0491570156', 'EMAIL:robin@example.com', 'URL:https://example.com', 'ADR:;;1 Test St\\, Sampletown;;;;', 'BDAY:19900101', 'NOTE:Met at the expo\\, Hall 2'].every((l) => vcf.split('\r\n').includes(l)), 'contact file from a MECARD keeps every field: ' + JSON.stringify(vcf));
  await p.evaluate(() => document.querySelector('#detailClose').click());
  // File names use the date here, not in UTC
  await p.click('#to-settings'); await p.click('#backup'); await p.waitForTimeout(300);
  check((await p.evaluate(() => window.savedNames.at(-1))) === 'barquill-backup-2026-12-22.json', 'backup file named with the local date: ' + await p.evaluate(() => window.savedNames.at(-1)));
  // Create: the code saved is the one on screen when Save was pressed, even if the form changes meanwhile
  await p.click('#to-create'); await p.click('#kinds button:has-text("Link")'); await p.fill('#fields [name=url]', 'example.com/first');
  await p.waitForFunction(() => !document.querySelector('#output').hidden, null, { timeout: 15000 });
  await p.evaluate(() => { window.slowSave = true; }); await p.click('#savePng'); await p.waitForFunction(() => window.finishSave, null, { timeout: 10000 });
  await p.fill('#fields [name=url]', 'example.com/second'); await p.waitForTimeout(400); await p.evaluate(() => { window.slowSave = false; window.finishSave(); }); await p.waitForTimeout(300);
  check(await p.evaluate(() => window.__barquill.app.history.items[0].text) === 'https://example.com/first', 'create: the code saved goes to History, not the edited one: ' + await p.evaluate(() => window.__barquill.app.history.items[0].text));
  // Create: ticking All day and changing Wi-Fi security keep the keyboard in place
  await p.click('#kinds button:has-text("Event")'); await p.focus('#fields [name=allDay]'); await p.keyboard.press('Space');
  const a = await p.evaluate(() => document.activeElement.name);
  await p.click('#kinds button:has-text("Wi-Fi")'); await p.selectOption('#fields [name=security]', 'nopass'); const b = await p.evaluate(() => document.activeElement.name);
  check(a === 'allDay' && b === 'security', `create: focus stays put when the form is redrawn (${a}, ${b})`);
  check(!problems.length, 'no page errors ' + problems.join(' | ')); await browser.close();
}
{ // 2i. Choices gone with cleared codes; the Mac paste message; the zoom value readable on white
  const browser = await chromium.launch({ executablePath: chrome }), p = await browser.newPage({ viewport: { width: 1280, height: 900 } }), problems = []; p.on('pageerror', (e) => problems.push(e.message));
  await p.addInitScript(() => { Object.defineProperty(Navigator.prototype, 'platform', { get: () => 'MacIntel' }); navigator.clipboard.read = async () => { throw new DOMException('denied', 'NotAllowedError'); }; });
  await p.goto(url); await ready(p);
  for (const t of ['https://a.example.com/', 'https://b.example.com/']) await p.evaluate((x) => window.__barquill.app.history.add({ text: x, format: 'QRCode', source: 'Photo' }), t);
  await p.click('#to-history'); await p.click('#chooseStart'); await p.click('#historyList .item-open >> nth=0'); await p.click('#historyList .item-open >> nth=1');
  await p.click('#to-settings'); await p.click('#clearAll'); await p.click('#clearYes'); await p.click('#to-history');
  check(await p.isHidden('#chooseBar'), 'history: clearing everything also ends choosing: ' + (await p.isVisible('#chooseBar') ? await p.textContent('#chooseCount') : ''));
  await p.click('#to-scan'); await p.click('#paste'); await p.waitForTimeout(200); check(/⌘V/.test(await p.textContent('#toast')) && await p.textContent('#pasteKey') === '⌘V', 'Mac: paste hints say ⌘V: ' + await p.textContent('#toast'));
  const zoom = await p.evaluate(() => { const z = document.querySelector('#zoomVal'); z.textContent = '1.0×'; return getComputedStyle(z).backgroundColor; });
  check(/rgba\(16, 19, 28/.test(zoom), 'zoom value has a dark background: ' + zoom);
  check(!problems.length, 'no page errors ' + problems.join(' | ')); await browser.close();
}
{ // 2c. A phone has no Stop webcam button
  const { browser, p } = await open([], { width: 412, height: 883 });
  check(await p.evaluate(() => document.getElementById('stopWebcam').hidden), 'phone: no Stop webcam button'); await browser.close();
}
{ // 3. Camera choice, torch and haptics, on an imitation of the Galaxy S24 Ultra's cameras
  const browser = await chromium.launch({ executablePath: chrome });
  const p = await browser.newPage({ viewport: { width: 412, height: 883 }, isMobile: true, hasTouch: true });
  await p.addInitScript(() => {
    const cams = [['1', 'camera 1, facing front'], ['3', 'camera 3, facing front'], ['2', 'camera 2, facing back'], ['0', 'camera 0, facing back']];
    let allowed = false; window.torch = false; window.buzzes = [];
    window.BarquillAndroid = { takeOpened: () => '[]', haptic: (k) => window.buzzes.push(k), setBarsDark() {}, copy(t) { window.copied = t; }, device: () => 'imitation' };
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
  const label = () => p.evaluate(() => window.__barquill.state.track && window.__barquill.state.track.label);
  await p.waitForSelector('#zoomWrap:not([hidden])', { timeout: 20000 });
  check(await label() === 'camera 0, facing back', 'camera: main back camera chosen');
  await p.click('#torch'); await p.waitForFunction(() => window.torch === true, null, { timeout: 5000 }).catch(() => {});
  check(await p.evaluate(() => window.torch), 'torch: turns on'); check((await p.getAttribute('#torch', 'aria-pressed')) === 'true', 'torch: button shows it is on');
  await p.screenshot({ path: 'tests/ui/out/torch.png' });
  await p.click('#torch'); await p.waitForTimeout(100); check(!(await p.evaluate(() => window.torch)), 'torch: turns off');
  await p.selectOption('#cam', '2'); await p.waitForFunction(() => window.__barquill.state.track && window.__barquill.state.track.label.startsWith('camera 2')); await p.waitForTimeout(1300);
  await p.click('#torch'); await p.waitForFunction(() => window.torch === true, null, { timeout: 8000 }).catch(() => {});
  check(await p.evaluate(() => window.torch) && await label() === 'camera 0, facing back', 'torch: switches from a camera without one');
  await p.evaluate(() => { window.buzzes.length = 0; }); await p.click('#to-settings'); await p.click('#report');
  check((await p.evaluate(() => window.buzzes.join())) === 'tap,tap', 'haptics: one tick per button');
  check((await p.evaluate(() => window.copied)).startsWith('Barquill '), 'problem report copied');
  await browser.close();
}
{ // 4. Android shell's camera, imitated: pictures in sensor orientation, lenses, torch, tap to focus
  const browser = await chromium.launch({ executablePath: chrome });
  const p = await browser.newPage({ viewport: { width: 412, height: 883 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const problems = []; p.on('pageerror', (e) => problems.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
  const frame = fs.readFileSync('tests/ui/out/frame.gray'), blank = Buffer.alloc(frame.length, 180); let hold = false; // hold: nothing in view
  await p.route('**/*', (r) => (r.request().url().includes('/camera/frame')
    ? r.fulfill({ body: hold ? blank : frame, contentType: 'application/octet-stream', headers: { 'X-Width': '1920', 'X-Height': '1080', 'X-Rotation': '90' } })
    : r.request().url().includes('/opened/') ? (r.request().url().endsWith('/0') ? r.fulfill({ path: 'tests/fixtures/everyday-sheet.png', contentType: 'image/png' }) : r.fulfill({ status: 404, body: '' }))
    : r.fulfill({ path: path.join(path.dirname(page), 'android/index.html'), contentType: 'text/html' })));
  await p.addInitScript(() => {
    const s = { state: 'running', error: '', info: 'imitation', firstPicture: 400, lens: '1×', lenses: ['0.6×', '1×', '3×', '5×'], torch: true, torchOn: false, zoom: 1, minZoom: 0.6, maxZoom: 10 };
    window.calls = []; const change = (o) => { Object.assign(s, o); window.__cameraChanged(); };
    window.BarquillAndroid = { cameraState: () => JSON.stringify(s), startCamera() { change({ state: 'running' }); }, pauseCamera() { change({ state: 'paused', torchOn: false }); window.pauses = (window.pauses || 0) + 1; }, takeOpened: () => { const o = window.give || []; window.give = []; return JSON.stringify(o); }, saveFile: (d, n, t) => window.calls.push([n, t, d.length > 100]), shareFile() {}, shareText() {}, sinceStart: () => 700, setCameraRect: (...a) => { window.rect = a; }, haptic() {}, setBarsDark() {}, device: () => 'imitation',
      copy: (t) => { window.copied = t; }, torch: (on) => change({ torchOn: on }), lens: (l) => change({ lens: l, zoom: parseFloat(l) }), zoom: (z) => change({ zoom: z }), focus: (x, y) => window.calls.push([x, y]) };
  });
  await p.goto('https://appassets.androidplatform.net/assets/index.html');
  await p.waitForFunction(() => window.__barquill.state.session.length >= 13, null, { timeout: 30000 }).catch(() => {});
  const got = await results(p);
  check(got.length >= 12 && got.every((g) => want.some((w) => w.text === g.text)), `Android camera: ${got.length} of ${want.length} read, nothing misread; not read: ${want.filter((w) => !got.some((g) => g.text === w.text)).map((w) => w.title).join(', ')}`);
  check(got.some((g) => g.format === 'PDF417'), 'Android camera: PDF417 read');
  await p.evaluate(() => { document.querySelector('#stage').style.background = `#777`; }); await p.screenshot({ path: 'tests/ui/out/native.png' });
  const spot = (q) => p.evaluate((x) => { const b = document.querySelector(x).getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, top: b.top, right: b.right }; }, q);
  { const l = await spot('#lenses'), t = await spot('#torch'), f = await spot('#photo'), c = await spot('#card'); check(Math.abs(l.y - t.y) < 3 && Math.abs(l.x - 206) < 8 && l.y < c.top && l.right <= f.x - 25, 'upright: zoom buttons centred between torch and photo, above the card'); }
  await p.setViewportSize({ width: 883, height: 412 }); await p.waitForTimeout(300); { const l = await spot('#lenses'), f = await spot('#photo'); check(l.x > 820 && l.y < f.y - 80, 'sideways: zoom buttons on the right'); const c = await spot('#card'), t = await spot('#torch'); check(c.top > 150 && c.right < f.x - 25 && t.right < 2 * c.x - c.right, 'sideways: card low, between the buttons'); } await p.screenshot({ path: 'tests/ui/out/sideways.png' });
  await p.setViewportSize({ width: 412, height: 883 }); await p.waitForTimeout(300);
  await p.click('#lenses button:nth-child(3)'); check(await p.evaluate(() => document.querySelector('#lenses [aria-pressed=true]').dataset.lens) === '3×', 'lens: 3× chosen and lit');
  await p.evaluate(() => {
    const el = document.querySelector('#stage'), t = (id, x) => new Touch({ identifier: id, target: el, clientX: x, clientY: 200 });
    const send = (type, d) => el.dispatchEvent(new TouchEvent(type, { touches: d ? [t(1, 200 - d), t(2, 200 + d)] : [], bubbles: true }));
    send('touchstart', 50); send('touchmove', 70); send('touchmove', 100); send('touchend', 0);
  });
  check(await p.evaluate(() => { const b = document.querySelector('#lenses [aria-pressed=true]'); return b.dataset.lens + b.textContent; }) === '5×6×', 'pinch doubles the zoom and the lit button shows it');
  await p.screenshot({ path: 'tests/ui/out/zoomed.png' });
  await p.click('#torch'); check(await p.getAttribute('#torch', 'aria-pressed') === 'true', 'Android torch icon lights up');
  await p.click('#stage', { position: { x: 200, y: 100 } }); check(await p.evaluate(() => window.calls.join()) === '400,200', 'tap to focus');
  check((await p.evaluate(() => window.rect)).every((x) => Number.isInteger(x)), 'picture placed behind the page');
  await p.click('#to-history'); check(await p.evaluate(() => window.pauses) === 1 && await p.evaluate(() => !window.__barquill.state.running), 'Android camera pauses on other screens');
  await p.click('.item-open >> nth=0'); const back = () => p.evaluate(() => window.__back());
  check(await back() === '1' && !(await p.evaluate(() => document.querySelector('#detail').open)), 'Back closes the details'); check(await back() === '1' && await p.evaluate(() => document.body.dataset.screen) === 'scan', 'Back returns to Scan');
  await p.waitForFunction(() => window.__barquill.state.running, null, { timeout: 5000 }).catch(() => {}); check(await p.evaluate(() => window.__barquill.state.running), 'Android camera comes back');
  const times = () => p.evaluate(() => window.__barquill.app.history.items.reduce((n, i) => n + i.times, 0)), was = await times(); await p.click('#cardClose'); await p.waitForTimeout(2600); hold = true; await p.waitForTimeout(2200); hold = false;
  await p.waitForFunction(() => !document.querySelector('#card').hidden, null, { timeout: 5000 }).catch(() => {}); check(await p.evaluate(() => !document.querySelector('#card').hidden) && await times() === was, 'pointing at a code again after closing the card shows it again, without counting it twice');
  await p.evaluate(() => { const { history } = window.__barquill.app; history.remove(history.items.map((i) => i.id)); }); await p.click('#cardClose'); hold = true; await p.waitForTimeout(2200); hold = false; await p.waitForFunction(() => !document.querySelector('#card').hidden, null, { timeout: 5000 }).catch(() => {}); check(await p.evaluate(() => window.__barquill.app.history.items.length) > 0, 'a code deleted from History and pointed at again is saved again');
  { // A doubtful barcode live, with answers put in the scanner's place: marked, and the mark goes with a clearer look, on the card and in History, also if the card was closed
    await p.evaluate(() => { const w = window.__barquill.state.worker, post = w.postMessage.bind(w); window.looks = []; window.unfake = () => { w.postMessage = post; }; w.postMessage = (m, t) => { if (m.type !== 'live') { post(m, t); return; } const [text, checked] = window.looks.shift() || []; setTimeout(() => w.onmessage({ data: { id: m.id, ok: true, ms: 1, codes: text ? [{ text, checked, format: 'Code128', contentType: 'Text', corners: [{ x: 1, y: 1 }, { x: 9, y: 1 }, { x: 9, y: 9 }, { x: 1, y: 9 }] }] : [] } }), 5); }; });
    const looks = async (...l) => { await p.evaluate((x) => { window.looks = x; }, l); await p.waitForFunction(() => !window.looks.length, null, { timeout: 5000 }); await p.waitForTimeout(150); };
    const marks = (text) => p.evaluate((t) => [document.querySelector('#card').hidden ? 'closed' : /may be misread/.test(document.querySelector('#card').textContent) ? 'marked' : 'clear', window.__barquill.app.history.items.find((i) => i.text === t).unsure ? 'marked' : 'clear'].join(), text);
    const four = (t) => Array(4).fill([t, 'doubtful']), got = []; await p.waitForTimeout(300); await p.click('#cardClose');
    await looks(...four('LIVE-1')); got.push(await marks('LIVE-1')); await looks(['LIVE-1', 'yes']); got.push(await marks('LIVE-1'));
    await looks(...four('LIVE-2')); got.push(await marks('LIVE-2')); await p.click('#cardClose'); await p.waitForTimeout(1700); await looks(['LIVE-2', 'yes']); got.push(await marks('LIVE-2')); await p.evaluate(() => window.unfake());
    check(got.join(' ') === 'marked,marked clear,clear marked,marked clear,clear', `live: a doubtful barcode is marked until a clearer look, also with the card closed (${got.join(' ')})`);
  }
  while (await p.evaluate(() => !document.querySelector('#card').hidden)) await back(); hold = true; check(await back() === '', 'Back leaves the app from Scan'); hold = false;
  await p.evaluate(() => { window.give = ['/opened/0']; }); await p.evaluate(() => window.__opened()); check((await p.evaluate(() => window.__barquill.app.history.items.filter((i) => i.source === 'Photo').length)) >= 12, 'picture shared to the app is scanned');
  await p.evaluate(() => { window.give = ['/opened/1']; }); const before = problems.length; await p.evaluate(() => window.__opened()); check((await p.textContent('#toast')).includes('could not be opened'), 'says so if a shared picture cannot be opened'); problems.length = before;
  await p.click('#to-history'); await p.click('#historyList .item-open >> nth=0'); await p.evaluate(() => { window.give = ['/opened/0']; }); await p.evaluate(() => window.__opened()); check(await p.evaluate(() => !document.querySelector('#detail').open && !document.querySelector('#scan').hidden), 'Android: a picture shared while the details are open closes them and shows Scan');
  await p.click('#to-settings'); await p.click('#clearAll'); check(await back() === '1' && await p.evaluate(() => document.body.dataset.screen === 'settings' && !document.querySelector('#clearAsk').open && window.__barquill.app.history.items.length > 0), 'Back closes the "clear history" question, deleting nothing');
  await p.evaluate(() => { window.calls.length = 0; }); await p.click('#backup'); check(/barquill-backup-.*json,application\/json,true/.test(await p.evaluate(() => window.calls.join())), 'backup handed to Android to save');
  await p.click('#to-create'); await p.fill('#fields [name=url]', 'example.com/cancel'); await p.waitForFunction(() => /good/.test(document.querySelector('#verdict').className), null, { timeout: 15000 }); const has = () => p.evaluate(() => window.__barquill.app.history.items.some((i) => i.text.endsWith('/cancel')));
  await p.click('#savePng'); await p.waitForTimeout(300); await p.evaluate(() => window.__saved(false)); await p.waitForTimeout(100); check(!(await has()), 'a cancelled save is not added to history'); await p.click('#savePng'); await p.waitForTimeout(300); await p.evaluate(() => window.__saved(true)); await p.waitForTimeout(100); check(await has(), 'a finished save is');
  check(!problems.length, 'no page errors ' + problems.join(' | '));
  await browser.close();
}
{ // 4a. Second review: tiny codes, doubtful barcodes, several files, a dropped database connection, small wording
  const { browser, p, problems } = await open([], { width: 1200, height: 800 });
  const table = fs.readFileSync('src/bars.js', 'utf8').match(/C128 = '(\d+)'/)[1].match(/.{6}/g);
  // Bars drawn at any size: ordinary ones, or a Code 128 with a needless change of set, which the check does not know.
  const picture = (kind, px) => p.evaluate(async ([k, s, table]) => {
    let grid; if (k === 'odd') { const v = [105, 100, 33, 34, 35, 99, 100, 36, 37, 38]; v.push(v.reduce((a, x, i) => a + x * (i || 1), 0) % 103); const bits = v.map((x) => [...table[x]].map((w, i) => (i % 2 ? '0' : '1').repeat(w)).join('')).join('') + '1100011101011'; grid = { w: bits.length, h: 40, on: (x) => bits[x] === '1' }; }
    else { const r = await new Promise((done) => { const w = window.__barquill.state.worker, on = (e) => { if (e.data.id === -1) { w.removeEventListener('message', on); done(e.data.made[0]); } }; w.addEventListener('message', on); w.postMessage({ id: -1, type: 'make', text: 'https://example.com/menu', format: k, options: [''] }); }); grid = { w: r.w, h: r.h, on: (x, y) => r.data[y * r.w + x] < 128 }; }
    const big = document.createElement('canvas'), m = 12, c = document.createElement('canvas'); big.width = (grid.w + 24) * m; big.height = (grid.h + 24) * m; const g = big.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, big.width, big.height); g.fillStyle = '#000'; for (let y = 0; y < grid.h; y++) for (let x = 0; x < grid.w; x++) if (grid.on(x, y)) g.fillRect((x + 12) * m, (y + 12) * m, m, m);
    c.width = Math.round(big.width * s / m); c.height = Math.round(big.height * s / m); const h = c.getContext('2d'); h.imageSmoothingQuality = 'high'; h.drawImage(big, 0, 0, c.width, c.height); return c.toDataURL('image/png').split(',')[1];
  }, [kind, px, table]).then((b) => ({ name: kind + '.png', mimeType: 'image/png', buffer: Buffer.from(b, 'base64') }));
  const junk = (name) => ({ name, mimeType: 'image/png', buffer: Buffer.from('not a picture') });
  const scan = async (files) => { await p.evaluate(() => { document.querySelector('#cardClose').click(); document.querySelector('#toast').textContent = ''; }); await p.setInputFiles('#file', files); await p.waitForFunction(() => /found$|^No code|can open/.test(document.querySelector('#toast').textContent.replace(/\. Try.*/, ' can open')), null, { timeout: 20000 }); return { said: await p.textContent('#toast'), got: await results(p), card: await p.textContent('#card') }; };
  let tiny = 0; for (const px of [1.2, 1.25, 1.3, 1.35, 1.4]) { const r = await scan([await picture('DataMatrix', px)]); if (r.got.some((x) => x.text === 'https://example.com/menu')) tiny++; } check(tiny >= 4, `tiny codes, under 1.5 pixels a square: ${tiny} of 5 read`);
  { const r = await scan([await picture('odd', 3)]); check(r.got.length === 1 && r.got[0].text === 'ABCDEF' && /may be misread/.test(r.card), `a barcode that the picture does not bear out is marked (${r.got.map((x) => x.text)})`); }
  { // Colours that one channel cannot tell apart: red on white, black on blue; also tilted
    const inked = (fg, bg, tilt) => p.evaluate(([bits, a, b, t]) => { const c = document.createElement('canvas'); c.width = 700; c.height = 500; const g = c.getContext('2d'); g.fillStyle = b; g.fillRect(0, 0, 700, 500); g.translate(350, 250); g.rotate(t); g.fillStyle = a; [...bits].forEach((x, i) => { if (x === '1') g.fillRect((i - bits.length / 2) * 4, -50, 4, 100); }); return c.toDataURL('image/png').split(',')[1]; }, [ean, fg, bg, tilt]).then((x) => ({ name: 'colour.png', mimeType: 'image/png', buffer: Buffer.from(x, 'base64') }));
    const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'], ean = '101' + [...'9638'].map((d) => L[d]).join('') + '01010' + [...'5074'].map((d) => [...L[d]].map((x) => 1 - x).join('')).join('') + '101';
    const bad = []; for (const [fg, bg] of [['#ff0000', '#ffffff'], ['#000000', '#0000ff'], ['#000000', '#ff00ff'], ['#0000ff', '#ffff00']]) for (const tilt of bg === '#0000ff' ? [0] : [0, 0.5]) { const r = await scan([await inked(fg, bg, tilt)]); if (r.got.length !== 1 || r.got[0].text !== '96385074') bad.push([fg, bg, tilt]); } check(!bad.length, `coloured barcodes, straight and tilted (black on blue is too faint for that): 7 read, except ${JSON.stringify(bad)}`);
  }
  const qr = await picture('QRCode', 4); { const r = await scan([qr, { ...qr, name: 'copy.png' }]); check(r.said === '1 code found', `the same code in two pictures counts once: ${r.said}`); }
  { const r = await scan([qr, junk('a.png')]); check(r.said === 'One picture could not be opened. 1 code found', `says so if one of several pictures cannot be opened: ${r.said}`); }
  { const r = await scan([junk('a.png'), junk('b.png')]); check(/^Those files are not pictures/.test(r.said), `and if none can: ${r.said}`); }
  await p.click('#to-history'); await p.click('#chooseStart'); await p.click('#to-scan'); check(await p.evaluate(() => window.__back()) === '', 'Back leaves the app from Scan, also while choosing in History');
  const cdp = await p.context().newCDPSession(p); await cdp.send('Storage.clearDataForOrigin', { origin: 'file://', storageTypes: 'indexeddb' }); await p.waitForTimeout(300);
  await p.evaluate(() => window.__barquill.app.history.add({ text: 'after the connection was lost', format: 'QRCode', source: 'Camera' })); await p.waitForTimeout(400); check(await p.evaluate(() => window.__barquill.app.history.problem) === '', 'a dropped database connection is opened again');
  await p.reload(); await ready(p); check(await p.evaluate(() => window.__barquill.app.history.items.map((x) => x.text).join()) === 'after the connection was lost', 'and what was scanned after it is kept');
  await p.click('#to-settings'); await p.click('#clearAll'); check((await p.textContent('#clearText')).startsWith('Delete the one saved code '), 'clear history: right wording for one code'); await p.click('#clearNo');
  check(!problems.length, 'no page errors ' + problems.join(' | '));
  await browser.close();
}
{ // 4b. Everyday codes: recognised, secrets hidden, handed over only on a tap
  const browser = await chromium.launch({ executablePath: chrome });
  const p = await browser.newPage({ viewport: { width: 412, height: 883 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await p.addInitScript(() => { window.acts = []; window.BarquillAndroid = { takeOpened: () => '[]', act: (j) => window.acts.push(JSON.parse(j)), haptic() {}, setBarsDark() {}, copy(t) { window.copied = t; }, device: () => 'imitation' }; });
  await p.goto(url); await ready(p);
  await p.setInputFiles('#file', 'tests/fixtures/everyday-sheet.png'); await p.waitForFunction(() => window.__barquill.state.session.length >= 12, null, { timeout: 30000 }).catch(() => {});
  const kinds = await p.evaluate(() => [...document.querySelectorAll('#cardList .code-kind')].map((e) => e.textContent).sort().join());
  check(kinds === 'Calendar event,Calendar event,Contact,Contact,Email,Link,Location,Phone number,Text message,Two-step login code,Wi-Fi,Wi-Fi', `everyday codes recognised: ${kinds}`);
  check(await p.evaluate(() => window.acts.length) === 0, 'nothing opened by itself');
  const shown = await p.textContent('#cardList'); check(!shown.includes('not-a-real-password') && !shown.includes('JBSWY3DPEHPK3PXP'), 'passwords and keys hidden');
  await p.waitForTimeout(600); // taps right after the card changed do not count
  for (const name of ['Join', 'Add contact', 'Add to calendar', 'Open', 'Call', 'Write email', 'Write message', 'Show on map']) await p.click(`#cardList button:has(span:text-is("${name}"))`);
  check(await p.evaluate(() => window.acts.map((a) => a.type).join()) === 'wifi,contact,event,open,phone,email,sms,place', 'each button hands over the right thing');
  await p.click('#to-settings'); await p.click('#report'); check(!/Sample|Test Wi|example/.test(await p.evaluate(() => window.copied)), 'report holds no contents');
  await p.click('#to-history'); check(!/not-a-real-password|JBSWY3DPEHPK3PXP/.test(await p.textContent('#history')), 'history hides passwords and keys');
  await browser.close();
}
{ // 4c. Blurred product barcodes on curved packs: a wrong number must never be shown (some of these fool the engine)
  const { browser, p } = await open([], { width: 412, height: 883 });
  let right = 0, wrong = 0; const files = fs.readdirSync('tests/fixtures/blurred');
  for (const f of files) {
    await p.evaluate(() => { document.querySelector('#cardClose').click(); document.querySelector('#toast').textContent = ''; });
    await p.setInputFiles('#file', 'tests/fixtures/blurred/' + f);
    await p.waitForFunction(() => /found$|No code/.test(document.querySelector('#toast').textContent), null, { timeout: 20000 });
    for (const g of await results(p)) g.text === f.slice(5, 18) ? right++ : wrong++;
  }
  check(wrong === 0 && right >= 9, `blurred product codes: ${right} right, ${wrong} wrong of ${files.length}`);
  await browser.close();
}
{ // 5. A carton barcode cut off at the edge must not be taken for a shorter one
  const { browser, p } = await open([], { width: 412, height: 883 });
  await p.setInputFiles('#file', 'tests/ui/out/cut.png'); await p.waitForTimeout(3000);
  const got = await p.evaluate(() => window.__barquill.state.session.map((r) => ({ text: r.text, unsure: r.unsure })));
  check(got.every((g) => g.unsure), `cut-off ITF: not passed off as a sound code ${JSON.stringify(got)}`);
  await browser.close();
}
{ // 6. History: search, filter, note, star, delete and undo, several at once, export, backup and restore, kept after closing
  const { browser, p, problems, network } = await open([], { width: 412, height: 883 }); const count = () => p.evaluate(() => window.__barquill.app.history.items.length), rows = () => p.locator('#historyList .item').count();
  const saved = async (sel) => { const [d] = await Promise.all([p.waitForEvent('download'), p.click(sel)]); const f = 'tests/ui/out/' + d.suggestedFilename(); await d.saveAs(f); return f; };
  await p.setInputFiles('#file', 'tests/fixtures/everyday-sheet.png'); await p.waitForFunction(() => window.__barquill.app.history.items.length >= 12, null, { timeout: 30000 });
  await p.click('#to-history'); check(await rows() === 12, 'history: all 12 listed');
  await p.fill('#search', 'robin'); check(await rows() >= 1 && await rows() < 4, 'history: search narrows the list'); await p.fill('#search', 'not-a-real-password'); check(await rows() === 0, 'history: search does not reveal a password'); await p.fill('#search', '');
  await p.click('#filters button:has(span:text-is("Wi-Fi"))'); check(await rows() === 2, 'history: Wi-Fi filter'); await p.click('#filters button:has(span:text-is("All"))');
  await p.click('.item-open >> nth=0'); await p.fill('#noteText', 'Front door sign'); await p.click('#detailClose'); check((await p.textContent('#historyList')).includes('Front door sign'), 'history: note kept');
  await p.click('.item-open >> nth=0'); await p.click('#detail .acts button:has(span:text-is("Copy"))'); await p.waitForFunction(() => /cop/i.test(document.querySelector('#toast').textContent)); check(await p.evaluate(() => { const r = document.querySelector('#toast').getBoundingClientRect(), e = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!e.closest('#toast'); }), 'messages show above an open code'); await p.click('#detailClose');
  await p.click('.star >> nth=0'); check(await p.evaluate(() => window.__barquill.app.history.items[0].fav), 'history: starred');
  await p.click('.item-open >> nth=1'); await p.screenshot({ path: 'tests/ui/out/detail.png' }); await p.click('#detail button:has(span:text-is("Delete"))'); check(await count() === 11, 'history: deleted'); await p.click('#toast button'); check(await count() === 12, 'history: undo brings it back');
  await p.click('#chooseStart'); await p.click('.item-open >> nth=1'); await p.click('.item-open >> nth=2'); await p.screenshot({ path: 'tests/ui/out/choose.png' }); await p.click('#chooseDelete'); check(await count() === 10, 'history: two deleted together');
  await p.reload(); await ready(p); check(await count() === 10, 'history: still there after closing and opening ' + await count()); await p.click('#to-settings');
  const backup = await saved('#backup'), sheet = await saved('#exportAll'); check(fs.readFileSync(sheet).subarray(0, 2).toString() === 'PK', 'spreadsheet exported');
  await p.click('#clearAll'); await p.click('#clearYes'); check(await count() === 0, 'history: cleared'); await p.setInputFiles('#restoreFile', backup); await p.waitForTimeout(300); check(await count() === 10 && await p.evaluate(() => window.__barquill.app.history.items.some((i) => i.fav && i.note === 'Front door sign')), 'backup restored with notes and stars');
  await p.setInputFiles('#restoreFile', sheet); await p.waitForTimeout(300); check(await count() === 10, 'a wrong file changes nothing: ' + await p.textContent('#toast'));
  await p.uncheck('#saveCodes'); await p.click('#to-scan'); await p.setInputFiles('#file', 'tests/fixtures/test-sheet.png'); await p.waitForFunction(() => window.__barquill.state.session.length > 5, null, { timeout: 30000 }); check(await count() === 10, 'nothing saved when saving is off'); check((await p.textContent('#cardList')).includes('not saved'), 'and the result says so');
  check(!problems.length, 'no page errors ' + problems.join(' | ')); check(!network.length, 'no network requests ' + network.join(' ')); await browser.close();
}
{ // 6b. On a phone the code, the logo size and the verdict are in view together
  for (const [w, h] of [[412, 780], [360, 640]]) {
    const { browser, p } = await open([], { width: w, height: h }); await p.click('#to-create'); await p.fill('#fields [name=url]', 'example.com/menu'); await p.setInputFiles('#logoFile', 'assets/icon-1024.png'); await p.waitForSelector('#logoTools:not([hidden])');
    await p.waitForFunction(() => /good|risky|bad/.test(document.querySelector('#verdict').className)); await p.evaluate(() => document.querySelector('.seen').scrollIntoView());
    const r = await p.evaluate(() => { const e = document.querySelector('#create').getBoundingClientRect(), b = (q) => document.querySelector(q).getBoundingClientRect(); return { code: b('#preview canvas').top >= e.top - 1, size: b('#logoSize').bottom <= e.bottom, verdict: b('#verdict strong').bottom <= e.bottom }; });
    check(r.code && r.size && (h < 700 || r.verdict), `${w}x${h}: code and logo size in one view ${JSON.stringify(r)}`); await p.screenshot({ path: `tests/ui/out/logo-${w}.png` }); await browser.close();
  }
}
{ // 6c. A very large photo is opened at a reduced size
  const { browser, p, problems } = await open([], { width: 412, height: 883 });
  await p.evaluate(async () => { const c = document.createElement('canvas'); c.width = 9000; c.height = 7000; const g = c.getContext('2d'); g.fillStyle = '#eee'; g.fillRect(0, 0, 9000, 7000); g.font = '300px sans-serif'; g.fillStyle = '#000'; g.fillText('no code here', 900, 3000); const b = await new Promise((r) => c.toBlob(r, 'image/jpeg')); const d = new DataTransfer(); d.items.add(new File([b], 'big.jpg', { type: 'image/jpeg' })); const f = document.querySelector('#file'); f.files = d.files; f.dispatchEvent(new Event('change')); });
  await p.waitForFunction(() => /No code found/.test(document.querySelector('#toast').textContent), null, { timeout: 60000 }).catch(() => {}); check(/No code found/.test(await p.textContent('#toast')), 'a 63-megapixel photo is handled'); check(!problems.length, 'no page errors ' + problems.join(' | ')); await browser.close();
}
{ // 6d. The engine breaks down while it is still starting, then starts cleanly: one setting-up each
  for (const when of ['at once', 'while setting up']) {
    const browser = await chromium.launch({ executablePath: chrome }), p = await browser.newPage({ viewport: { width: 1280, height: 900 } }), problems = []; p.on('pageerror', (e) => problems.push(e.message));
    await p.addInitScript((w) => { const W = window.Worker; window.inits = []; let n = 0; window.Worker = function (url) { const me = new W(url), k = n++, post = me.postMessage.bind(me), fail = () => me.onerror({ message: 'test' }); window.inits[k] = 0; me.postMessage = (m, t) => { if (m.type === 'init') { window.inits[k]++; if (!k && w !== 'at once') { setTimeout(fail); return; } } post(m, t); }; if (!k && w === 'at once') setTimeout(fail); return me; }; }, when);
    await p.goto(url); await ready(p).catch(() => {}); await p.waitForTimeout(400); const inits = await p.evaluate(() => window.inits.join());
    await p.setInputFiles('#file', 'tests/fixtures/test-sheet.png'); await p.waitForFunction(() => window.__barquill.state.session.length >= 14, null, { timeout: 30000 }).catch(() => {});
    check(inits === (when === 'at once' ? '0,1' : '1,1') && (await results(p)).length === 14 && !(await p.textContent('#msgText')).includes('could not start') && !problems.length, `engine breaking down on starting (${when}) recovers, ${inits} ${problems.join(' | ')}`); await browser.close();
  }
}
{ // 7. Create: every kind and code type, the verdict, the saved files read back, logo, colours
  const { browser, p, problems, network } = await open([], { width: 1280, height: 900 }); await p.click('#to-settings'); { const links = await p.evaluate(() => { const opened = [], was = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.target === '_blank') opened.push(this.href); else was.call(this); }; document.querySelectorAll('.links a').forEach((a) => a.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))); HTMLAnchorElement.prototype.click = was; return opened.join(); }); check(links === 'https://github.com/noelchan127/barquill/releases/latest,https://github.com/noelchan127/barquill,https://noelchan127.github.io/', 'About links open in the browser'); }
  await p.click('#to-create');
  const verdict = async () => { await p.waitForTimeout(160); await p.waitForFunction(() => !document.querySelector('#verdict').hidden && /good|risky|bad/.test(document.querySelector('#verdict').className), null, { timeout: 20000 }).catch(() => {}); return p.evaluate(() => document.querySelector('#verdict').dataset.result); };
  const kind = (n) => p.click(`#kinds button:has-text("${n}")`), fill = async (o) => { for (const k in o) await p.fill(`#fields [name=${k}]`, o[k]); };
  const KINDS = { Link: { url: 'example.com/menu' }, Text: { text: 'Grüße, 你好, hello' }, 'Wi-Fi': { ssid: 'Test; Wi-Fi', password: 'not-a-real:password' }, Contact: { first: 'Robin', last: 'Sample', phone: '0491 570 156', email: 'robin@example.com' }, Email: { to: 'hello@example.com', subject: 'Hi' }, Phone: { number: '0491 570 156' }, Message: { number: '0491 570 156', body: 'Hello' }, Event: { title: 'Test meeting', start: '2027-01-12T09:00', end: '2027-01-12T10:00' }, Location: { lat: '-37.8183', lon: '144.9671' } };
  for (const k in KINDS) { await kind(k); await fill(KINDS[k]); check(await verdict() === 'Reliable', `create ${k}: ${await verdict()}`); }
  await kind('Link'); for (const f of ['MicroQRCode', 'RMQRCode', 'DataMatrix', 'Aztec', 'PDF417', 'QRCode']) { await fill({ url: f === 'MicroQRCode' ? 'a.co' : 'example.com/menu' }); await p.selectOption('#format', f); check(await verdict() === 'Reliable', `create ${f}: ${await verdict()}`); }
  const readBack = async (sel) => { const [d] = await Promise.all([p.waitForEvent('download'), p.click(sel)]); const f = 'tests/ui/out/' + d.suggestedFilename(); await d.saveAs(f); return f; };
  await fill({ url: 'example.com/menu' }); await p.setInputFiles('#logoFile', 'assets/icon-1024.png'); await p.waitForSelector('#logoTools:not([hidden])'); check(await verdict() === 'Reliable', 'create: logo at the normal size is reliable'); await p.screenshot({ path: 'tests/ui/out/create-logo.png' });
  const png = await readBack('#savePng'), svg = await readBack('#saveSvg');
  await p.evaluate(() => { const e = document.querySelector('#logoSize'); e.value = 25; e.dispatchEvent(new Event('input')); }); check(await verdict() !== 'Reliable', 'create: a logo that is too big is flagged: ' + await verdict()); await p.click('#logoRemove');
  const colour = (id, v) => p.evaluate(([i, x]) => { const e = document.getElementById(i); e.value = x; e.dispatchEvent(new Event('input')); }, [id, v]);
  await colour('fg', '#ffe08a'); check(await verdict() !== 'Reliable', 'create: pale code flagged: ' + await verdict()); await colour('fg', '#ffffff'); await colour('bg', '#101010'); check(await verdict() === 'Risky', 'create: light on dark flagged'); await p.click('#colourReset');
  await kind('Barcode'); const V = { EAN13: '931480708109', EAN8: '9638507', UPCA: '03600029145', UPCE: '0123456', Code128: 'BQ-2026-0042', Code39: 'BQ-42 A', Code93: 'BQ-42A', Codabar: 'A40156B', ITF14: '1931480708109', ITF: '123456' };
  for (const f in V) { await p.selectOption('#format', f); await fill({ value: V[f] }); check(await verdict() === 'Reliable', `create ${f}: ${await verdict()}`); }
  await p.selectOption('#format', 'EAN13'); await fill({ value: '9314807081097' }); await p.waitForTimeout(400); check(await p.evaluate(() => document.querySelector('#output').hidden), 'create: wrong check digit refused: ' + await p.textContent('#preview'));
  check(await p.evaluate(() => window.__barquill.app.history.items.length === 1 && window.__barquill.app.history.items[0].source === 'Created'), 'created code kept in history, once');
  await p.click('#to-history'); await p.click('.item-open >> nth=0'); await p.click('#detail button:has(span:text-is("Make this code"))'); const again = [await verdict(), await p.inputValue('#fields [name=url]')].join(); check(again === 'Reliable,https://example.com/menu', 'make a saved code again, in the Link form: ' + again);
  const reopened = await p.evaluate(() => { const out = []; for (const [text, format] of [['WIFI:S:Cafe;T:SAE;P:p\\\\n45678;;', 'QRCode'], ['tel:+61491570156', 'QRCode'], ['geo:-37.8,144.9', 'QRCode'], ['BEGIN:VCARD\nVERSION:3.0\nN:Citizen;Jane;;Dr;\nFN:Dr Jane Citizen\nEND:VCARD', 'QRCode'], ['BQ-42', 'Code128'], ['hello', 'Aztec']]) { window.__barquill.app.create({ text, format }); out.push(document.querySelector('#kinds [aria-pressed=true]').textContent + (document.querySelector('[name=password]') ? ' ' + document.querySelector('[name=password]').value : '')); } return out.join(); });
  check(reopened === 'Wi-Fi p\\n45678,Phone,Location,Text,Barcode,Text', 'saved codes reopen in their own form, or as text if something would be lost: ' + reopened);
  await p.evaluate(() => window.__barquill.app.create({ text: 'https://example.com/menu', format: 'QRCode' })); await verdict();
  await p.click('#to-scan'); await p.evaluate(() => { document.querySelector('#verdict').className = 'verdict kept'; }); await p.click('#to-create'); await p.waitForTimeout(400); check(await p.evaluate(() => document.querySelector('#verdict').classList.contains('kept')), 'coming back to Create does no needless work');
  await p.evaluate(() => window.__barquill.state.worker.onerror({ message: 'test' })); await p.fill('#fields [name=url]', 'example.com/again'); check(await verdict() === 'Reliable', 'the engine restarts after a breakdown');
  for (const f of [png, svg]) { await p.evaluate(() => { document.querySelector('#cardClose').click(); }); await p.setInputFiles('#file', f); await p.waitForFunction(() => window.__barquill.state.session.length, null, { timeout: 15000 }).catch(() => {}); check((await results(p))[0]?.text === 'https://example.com/menu', `saved ${f.slice(-3).toUpperCase()} with a logo scans`); }
  check(!problems.length, 'no page errors ' + problems.join(' | ')); check(!network.length, 'no network requests ' + network.join(' ')); await browser.close();
}
{ // 2i. The faults found in the review of 1.1.0
  const browser = await chromium.launch({ executablePath: chrome }), ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } }), p = await ctx.newPage(), problems = [];
  p.on('pageerror', (e) => problems.push(e.message));
  // What is sent to the engine to be made, and a browser that cannot blur on a canvas (Safari)
  await p.addInitScript(() => { const W = window.Worker; window.Worker = function (u) { const me = new W(u), post = me.postMessage.bind(me); me.postMessage = (m, t) => { if (m.type === 'make') window.asked = m.options; post(m, t); }; return me; }; delete CanvasRenderingContext2D.prototype.filter; const put = CanvasRenderingContext2D.prototype.putImageData; window.puts = 0; CanvasRenderingContext2D.prototype.putImageData = function (...a) { window.puts++; return put.apply(this, a); }; });
  await p.goto(url); await ready(p); await p.click('#to-create'); await p.click('#kinds button:has-text("Text")');
  const made = async (text) => { await p.fill('#fields [name=text]', text); await p.waitForTimeout(300); await p.waitForFunction(() => /good|risky|bad/.test(document.querySelector('#verdict').className), null, { timeout: 30000 }).catch(() => {}); return p.evaluate(() => [document.querySelector('#verdict').dataset.result, window.asked.every((o) => o.includes('eci=UTF-8')), window.puts]); };
  const plain = await made('Plain text'), accents = await made('25 °C – café');
  check(plain[0] === 'Reliable' && !plain[1] && accents[0] === 'Reliable' && accents[1], `create: accents and signs are marked as UTF-8, plain text is not (${plain}; ${accents})`);
  check(plain[2] >= 5, `create: without the browser's own blur, the blurred looks are still blurred (${plain[2]})`);
  // The same code twice in one picture
  const twice = await p.evaluate(async () => { const c = document.querySelector('#preview canvas'), d = document.createElement('canvas'); d.width = c.width * 2; d.height = c.height; const g = d.getContext('2d'); g.drawImage(c, 0, 0); g.drawImage(c, c.width, 0); return [...new Uint8Array(await (await new Promise((r) => d.toBlob(r))).arrayBuffer())]; });
  await p.click('#to-scan'); await p.setInputFiles('#file', { name: 'twice.png', mimeType: 'image/png', buffer: Buffer.from(twice) }); await p.waitForFunction(() => /found$/.test(document.querySelector('#toast').textContent), null, { timeout: 30000 }).catch(() => {});
  check(await p.textContent('#toast') === '1 code found' && await p.evaluate(() => window.__barquill.app.history.items[0].times) === 1, 'the same code twice in one picture counts once: ' + await p.textContent('#toast'));
  // Two windows
  const q = await ctx.newPage(); await q.goto(url); await ready(q); await p.evaluate(() => { window.__barquill.app.history.add({ text: 'from the first window', format: 'QRCode', source: 'Photo' }); });
  const sees = await q.waitForFunction(() => window.__barquill.app.history.items.some((x) => x.text === 'from the first window'), null, { timeout: 5000 }).then(() => true, () => false);
  await q.evaluate(() => { const h = window.__barquill.app.history; h.remove(h.items.filter((x) => x.text === 'from the first window').map((x) => x.id)); }); const gone = await p.waitForFunction(() => !window.__barquill.app.history.items.some((x) => x.text === 'from the first window'), null, { timeout: 5000 }).then(() => true, () => false);
  check(sees && gone, `history: two windows keep in step (${sees}, ${gone})`);
  check(!problems.length, 'no page errors ' + problems.join(' | ')); await browser.close();
}
{ // 2j. GS1, photos answered early, taps just after the card changed, number keys
  const browser = await chromium.launch({ executablePath: chrome }), p = await browser.newPage({ viewport: { width: 1280, height: 900 } }), problems = [];
  p.on('pageerror', (e) => problems.push(e.message));
  await p.goto(url); await ready(p);
  const verdict = async () => { await p.waitForTimeout(300); await p.waitForFunction(() => /good|risky|bad/.test(document.querySelector('#verdict').className), null, { timeout: 30000 }).catch(() => {}); return p.evaluate(() => document.querySelector('#verdict').dataset.result); };
  const last = () => p.evaluate(() => { const { text, format, gs1, source } = window.__barquill.app.history.items[0]; return [text, format, gs1, source].join(); });
  const data = '(01)09501101530003(17)271231(10)ABC123';
  await p.click('#to-create'); await p.click('#kinds button:has-text("Text")'); await p.fill('#fields [name=text]', 'Plain (01) text'); await verdict(); check(await p.isHidden('#gs1Box'), 'create: no GS1 choice for ordinary text');
  for (const [name, type] of [['Text', 'QRCode'], ['Text', 'DataMatrix'], ['Text', 'Aztec'], ['Text', 'RMQRCode'], ['Barcode', 'Code128']]) {
    await p.click('#to-create'); await p.click(`#kinds button:has-text("${name}")`); await p.selectOption('#format', type); await p.fill(name === 'Text' ? '#fields [name=text]' : '#fields [name=value]', data);
    const v = await verdict(), ticked = await p.isChecked('#gs1'), [d] = await Promise.all([p.waitForEvent('download'), p.click('#savePng')]), file = await d.path();
    await p.evaluate(() => { const h = window.__barquill.app.history; h.remove(h.items.map((x) => x.id)); document.querySelector('#cardClose').click(); });
    await p.click('#to-scan'); await p.setInputFiles('#file', { name: 'x.png', mimeType: 'image/png', buffer: fs.readFileSync(file) }); await p.waitForFunction(() => window.__barquill.app.history.items.length, null, { timeout: 15000 }).catch(() => {});
    const read = await last(); await p.evaluate(() => { const a = window.__barquill.app; a.create(a.history.items[0]); }); const again = await verdict();
    check(ticked && v === 'Reliable' && read === `${data},${type},true,Photo` && await p.isChecked('#gs1') && again === 'Reliable', `GS1 ${type}: made, read back as GS1 and made again as GS1 (${v}; ${read}; ${again})`);
  }
  await p.click('#gs1'); await verdict(); await p.evaluate(() => { window.savedBefore = window.__barquill.app.history.items.length; }); await Promise.all([p.waitForEvent('download'), p.click('#savePng')]); await p.waitForFunction(() => window.__barquill.app.history.items[0].source === 'Created', null, { timeout: 5000 }).catch(() => {});
  check((await last()).split(',')[2] === 'false', 'GS1: can be switched off, and that is kept: ' + await last());
  await p.click('#gs1'); await p.fill('#fields [name=value]', '(01)09501101530004'); await p.waitForTimeout(400); check(/should be 3/.test(await p.innerText('#preview')), 'GS1: a wrong check digit is pointed out');
  const old = await p.evaluate((text) => { const a = window.__barquill.app; a.history.remove(a.history.items.map((x) => x.id)); a.create(a.history.add({ text, format: 'DataMatrix', source: 'Camera' })); return document.querySelector('#gs1').checked; }, data); check(old, 'GS1: a code scanned with 1.1.0 is made as GS1 too');
  await p.click('#kinds button:has-text("Barcode")'); const keys = []; for (const t of ['EAN13', 'ITF', 'Code128', 'UPCE']) { await p.selectOption('#format', t); keys.push(await p.evaluate(() => document.querySelector('#fields [name=value]').inputMode)); } check(keys.join() === 'numeric,numeric,text,numeric', 'create: number keys for barcodes with only numbers: ' + keys);
  // The first codes show before the slow passes are done
  await p.click('#to-scan'); await p.evaluate(() => { const h = window.__barquill.app.history; h.remove(h.items.map((x) => x.id)); document.querySelector('#cardClose').click(); window.said = []; new MutationObserver(() => { const t = document.querySelector('#toast').textContent; if (window.said.at(-1) !== t) window.said.push(t); }).observe(document.querySelector('#toast'), { childList: true, subtree: true, characterData: true }); });
  await p.setInputFiles('#file', 'tests/fixtures/test-sheet.png'); await p.waitForFunction(() => /codes found$/.test(window.said.at(-1) || ''), null, { timeout: 60000 }).catch(() => {});
  const said = await p.evaluate(() => window.said), counted = await p.evaluate(() => window.__barquill.app.history.items.every((x) => x.times === 1) && window.__barquill.app.history.items.length);
  check(said.some((s) => /looking for more/.test(s)) && said.at(-1) === `${want.length} codes found` && counted === want.length, `photo: codes show while the rest is still being read, each counted once (${said.join(' > ')}; ${counted})`);
  // A tap meant for one link must not open the next one
  await p.evaluate(() => { document.querySelector('#cardClose').click(); window.opened = 0; HTMLAnchorElement.prototype.click = function () { window.opened++; }; });
  // The first tap comes from inside the page, at the moment the card changes: a slow machine would miss it from here.
  await p.evaluate(() => { window.tap = () => { [...document.querySelectorAll('#cardList button')].find((b) => /Open/.test(b.textContent)).click(); return window.opened; }; const o = new MutationObserver(() => { if (/Open/.test(document.querySelector('#cardList').textContent)) { o.disconnect(); window.soon = window.tap(); } }); o.observe(document.querySelector('#cardList'), { childList: true }); });
  await p.setInputFiles('#file', 'tests/fixtures/everyday-sheet.png'); await p.waitForFunction(() => /found$/.test(document.querySelector('#toast').textContent), null, { timeout: 60000 }).catch(() => {}); await p.waitForTimeout(700); const soon = await p.evaluate(() => window.soon), later = await p.evaluate(() => window.tap());
  check(soon === 0 && later === 1, `card: a tap right after the code changed does nothing, a moment later it opens (${soon}, ${later})`);
  check(!problems.length, 'no page errors ' + problems.join(' | ')); await browser.close();
}
{ // 2k. Points from the second review of the same changes
  const browser = await chromium.launch({ executablePath: chrome }), ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } }), p = await ctx.newPage(), problems = [];
  p.on('pageerror', (e) => problems.push(e.message)); await p.goto(url); await ready(p);
  const data = '(01)09501101530003(10)ABC123', box = '#fields [name=text]';
  await p.click('#to-create'); check(await p.isHidden('#rated'), 'create: no empty panel before there is a code');
  await p.click('#kinds button:has-text("Text")'); await p.fill(box, data); await p.waitForTimeout(300); await p.click('#gs1'); await p.fill(box, ''); await p.fill(box, data); await p.waitForTimeout(300); const back = await p.isChecked('#gs1');
  await p.evaluate((text) => { const a = window.__barquill.app; a.create(a.history.add({ text, format: 'QRCode', source: 'Photo', gs1: true })); }, data); const kept = await p.isChecked('#gs1'); await p.fill(box, 'Ordinary text'); await p.waitForTimeout(400);
  check(back && kept && !(await p.locator('#preview .problem').count()), 'GS1: the choice does not stick to other text');
  await p.fill(box, 'München – café'); await p.waitForTimeout(600); await p.evaluate(() => { const was = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { window.named = this.download; was.call(this); }; }); await Promise.all([p.waitForEvent('download'), p.click('#savePng')]); const named = await p.evaluate(() => window.named); check(named === 'code-München-café.png', 'file names keep accents: ' + named);
  // Searching after the same code turned out to be GS1
  await p.evaluate((text) => { const h = window.__barquill.app.history; h.remove(h.items.map((x) => x.id)); h.add({ text, format: 'Code128', source: 'Photo', gs1: false }); }, data); await p.click('#to-history'); const rows = () => p.locator('#historyList .item').count();
  await p.fill('#search', 'gs1-128'); const none = await rows(); await p.evaluate((text) => { window.__barquill.app.history.add({ text, format: 'Code128', source: 'Photo', gs1: true }); }, data); check(none === 0 && await rows() === 1, 'history: search goes by what a code is now'); await p.fill('#search', '');
  // Details open here while another window changes or deletes the code
  const q = await ctx.newPage(); await q.goto(url); await ready(q); await p.click('#historyList .item-open');
  await q.evaluate(() => { const h = window.__barquill.app.history; h.update(h.items[0].id, { note: 'from the other window' }); }); const told = await p.waitForFunction(() => document.querySelector('#noteText').value === 'from the other window', null, { timeout: 5000 }).then(() => true, () => false);
  await p.click('#detailClose'); await p.waitForTimeout(200); const safe = await q.evaluate(() => window.__barquill.app.history.items[0].note) === 'from the other window';
  await p.click('#historyList .item-open'); await q.evaluate(() => { const h = window.__barquill.app.history; h.remove([h.items[0].id]); }); const shut = await p.waitForFunction(() => !document.querySelector('#detail').open, null, { timeout: 5000 }).then(() => true, () => false);
  check(told && safe && shut, `history: open details follow another window (${told}, ${safe}, ${shut})`);
  // Two pictures, the second pasted while the first is still being read
  await p.click('#to-scan'); await p.evaluate(() => { window.said = []; new MutationObserver(() => { const t = document.querySelector('#toast').textContent; if (window.said.at(-1) !== t) window.said.push(t); }).observe(document.querySelector('#toast'), { childList: true, subtree: true, characterData: true }); });
  await p.setInputFiles('#file', 'tests/fixtures/test-sheet.png'); await p.setInputFiles('#file', 'tests/fixtures/everyday-sheet.png'); await p.waitForFunction(() => window.said.filter((s) => /found$/.test(s)).length >= 2, null, { timeout: 60000 }).catch(() => {});
  const said = await p.evaluate(() => window.said.join(' > ')); check(/^Reading the picture… > (14 codes found, looking for more… > )?14 codes found > Reading the picture… > (12 codes found, looking for more… > |\d+ codes found, looking for more… > )?12 codes found$/.test(said), 'two pictures are read one after the other: ' + said);
  check(!problems.length, 'no page errors ' + problems.join(' | ')); await browser.close();
}
process.exit(failed ? 1 : 0);
