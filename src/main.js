/* Barquill. Copyright (C) 2026 Noel Chan. GNU GPL v3 or later; see LICENSE. */
import { describe } from './content.js';

const $ = (id) => document.getElementById(id);
const host = window.BarquillAndroid;
const native = !!(host && host.cameraState); // the Android shell runs the camera and shows its picture behind the page
if (native) document.documentElement.classList.add('native');
const video = $('video'), overlay = $('overlay');
const state = { stream: null, track: null, caps: {}, running: false, error: '', results: [], live: [], ms: [], frames: 0, since: 0, pending: new Map() };
window.__barquill = state; // for the automated checks

// ---------------------------------------------------------------- small helpers
let toastTimer;
function toast(text) { $('toast').textContent = text; $('toast').hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 2200); }
async function copy(text) {
  try {
    if (host) host.copy(text); else await navigator.clipboard.writeText(text);
    toast('Copied');
  } catch { toast('Could not copy'); }
}
// Short tick for buttons, a stronger one for a scanned code. The phone's own touch-feedback setting still applies.
const buzz = (kind) => { if (host) host.haptic(kind); else if (navigator.vibrate) navigator.vibrate(kind === 'scan' ? 40 : 10); };
document.addEventListener('click', (e) => { if (e.isTrusted && e.target.closest('button,select')) buzz('tap'); }, true);
const load = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const save = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };

// ---------------------------------------------------------------- theme
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
let theme = load('bq-theme') || 'auto';
function applyTheme() {
  const dark = theme === 'auto' ? darkQuery.matches : theme === 'dark';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('theme').textContent = { auto: 'Theme: auto', light: 'Theme: light', dark: 'Theme: dark' }[theme];
  if (host) host.setBarsDark(dark, getComputedStyle(document.documentElement).getPropertyValue('--panel').trim());
}
$('theme').onclick = () => { theme = { auto: 'light', light: 'dark', dark: 'auto' }[theme]; save('bq-theme', theme); applyTheme(); };
darkQuery.addEventListener('change', applyTheme);

// ---------------------------------------------------------------- reading engine (worker)
let worker, seq = 0;
function ask(message, transfer) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    state.pending.set(id, { resolve, reject });
    worker.postMessage({ id, ...message }, transfer || []);
  });
}
async function startEngine() {
  worker = new Worker(URL.createObjectURL(new Blob([$('w-reader').textContent], { type: 'text/javascript' })));
  worker.onmessage = ({ data }) => {
    const p = state.pending.get(data.id); state.pending.delete(data.id);
    if (p) data.ok ? p.resolve(data) : p.reject(new Error(data.error));
  };
  const zipped = Uint8Array.from(atob($('wasm').textContent), (c) => c.charCodeAt(0));
  const wasm = await new Response(new Blob([zipped]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  await ask({ type: 'init', wasm }, [wasm]);
  state.engine = true;
}

// ---------------------------------------------------------------- camera
function message(text, canStart) { $('msgText').textContent = text; $('start').hidden = !canStart; $('msg').hidden = !text; }
function stopCamera() {
  state.running = false;
  if (state.stream) state.stream.getTracks().forEach((t) => t.stop());
  state.stream = state.track = null; video.srcObject = null;
  $('controls').hidden = true;
  overlay.getContext('2d').clearRect(0, 0, overlay.width, overlay.height);
}
let starting = 0;
const isBack = (label) => /back|rear|environment/i.test(label);
const cameraNumber = (label) => Number((label.match(/\d+/) || [99])[0]);
async function cameraList() { return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput'); }
// Android numbers the main back camera lowest, and it is the one with the torch. Left alone, the browser may pick
// another one (on the Galaxy S24 Ultra the ultra-wide, which has no torch or zoom).
function mainBackCamera(cams) { return cams.filter((c) => isBack(c.label)).sort((a, b) => cameraNumber(a.label) - cameraNumber(b.label))[0]; }
const openStream = (want) => navigator.mediaDevices.getUserMedia({ video: want, audio: false });
async function openCamera(deviceId) {
  const want = { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } };
  if (deviceId) return openStream({ ...want, deviceId: { exact: deviceId } });
  const last = load('bq-camera-id'); // go straight to the camera that worked last time
  if (last) { try { return await openStream({ ...want, deviceId: { exact: last } }); } catch (e) { if (e.name === 'NotAllowedError') throw e; } }
  // Camera names are only given once access is allowed, so the first start may have to open twice.
  const choose = (cams) => cams.find((c) => c.label && c.label === load('bq-camera')) || mainBackCamera(cams);
  let best = choose(await cameraList());
  if (best) { try { return await openStream({ ...want, deviceId: { exact: best.deviceId } }); } catch (e) { if (e.name === 'NotAllowedError') throw e; } }
  const first = await openStream({ ...want, facingMode: { ideal: 'environment' } });
  best = choose(await cameraList());
  if (!best || best.deviceId === first.getVideoTracks()[0].getSettings().deviceId) return first;
  first.getTracks().forEach((t) => t.stop());
  try { return await openStream({ ...want, deviceId: { exact: best.deviceId } }); } catch { return openStream({ ...want, facingMode: { ideal: 'environment' } }); }
}
// Torch and zoom can be reported a moment after the picture starts.
async function readCaps(track) {
  let caps = {};
  for (let i = 0; i < 8; i++) {
    caps = track.getCapabilities ? track.getCapabilities() : {};
    if (caps.torch || caps.zoom || !isBack(track.label)) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  return caps;
}
async function startCamera(deviceId) {
  if (native) { host.startCamera(); cameraChanged(); return; }
  const turn = ++starting;
  stopCamera(); message('Starting the camera…');
  try {
    if (!navigator.mediaDevices) throw Object.assign(new Error('no camera support'), { name: 'NotFoundError' });
    const stream = await openCamera(deviceId);
    if (turn !== starting || document.hidden) { stream.getTracks().forEach((t) => t.stop()); return; }
    state.stream = stream; state.track = stream.getVideoTracks()[0];
    video.srcObject = stream; await video.play();
    save('bq-camera-id', state.track.getSettings().deviceId || '');
    state.caps = {}; setUpControls(); await listCameras();
    message(''); state.running = true; state.error = ''; state.ms = []; state.frames = 0; state.since = performance.now();
    loop(turn);
    const caps = await readCaps(stream.getVideoTracks()[0]);
    if (turn !== starting) return false;
    state.caps = caps; setUpControls();
    if (state.caps.focusMode && state.caps.focusMode.includes('continuous')) state.track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
    return true;
  } catch (e) {
    if (turn !== starting) return;
    state.error = `${e.name}: ${e.message}`;
    message({ NotAllowedError: 'Camera access is off. Allow it to scan live, or scan a photo instead.', NotFoundError: 'No camera found. You can still scan a photo.', NotReadableError: 'The camera is being used by another app.' }[e.name] || 'The camera could not start.', true);
  }
}
// Native camera: the shell holds the truth; this shows it.
let nativeLoop = false;
const lensName = (n) => (parseFloat(n) < 0.95 ? 'Wide' : parseFloat(n) < 1.5 ? 'Main' : 'Telephoto');
function cameraChanged() {
  const c = state.native = JSON.parse(host.cameraState());
  state.error = c.error || state.error;
  state.running = c.state === 'running';
  message({ running: '', starting: 'Starting the camera…', denied: 'Camera access is off. Allow it to scan live, or scan a photo instead.' }[c.state] ?? 'The camera could not start.', c.state !== 'starting');
  $('torch').hidden = !c.torch; $('torch').setAttribute('aria-pressed', String(!!c.torchOn));
  if ((c.lenses || []).join() !== state.lensList) {
    state.lensList = (c.lenses || []).join();
    $('lenses').replaceChildren(...(c.lenses || []).map((name) => { const b = document.createElement('button'); b.className = 'lens'; b.dataset.lens = name; b.setAttribute('aria-label', `${lensName(name)} lens, ${name}`); b.append(document.createElement('span')); b.onclick = () => host.lens(name); return b; }));
  }
  // Light up the lens the zoom has reached, so it stays right while the slider moves.
  const value = (b) => parseFloat(b.dataset.lens), separate = c.lens && parseFloat(c.lens) < 1 && c.minZoom >= 0.95;
  const buttons = [...$('lenses').children], reached = separate ? c.lens : (buttons.filter((b) => value(b) <= c.zoom + 0.05).pop() || { dataset: {} }).dataset.lens;
  // The lit button shows the exact zoom, so pinching needs no separate read-out.
  buttons.forEach((b) => {
    const on = b.dataset.lens === reached;
    b.setAttribute('aria-pressed', String(on));
    b.firstChild.textContent = on ? (separate ? reached : Number(c.zoom.toFixed(1)) + '×') : b.dataset.lens.replace('×', '');
  });
  $('lenses').hidden = buttons.length < 2 || c.state !== 'running';
  $('controls').hidden = !state.running;
  if (state.running && state.engine && !nativeLoop) { nativeLoop = true; state.ms = []; state.frames = 0; state.since = performance.now(); loop(++starting); }
}
function placePicture() {
  const r = $('stage').getBoundingClientRect(), k = devicePixelRatio;
  if (r.width) host.setCameraRect(Math.round(r.left * k), Math.round(r.top * k), Math.round(r.width * k), Math.round(r.height * k));
}
if (native) {
  window.__cameraChanged = cameraChanged;
  new ResizeObserver(placePicture).observe($('stage'));
  addEventListener('resize', placePicture);
  // Pinch to zoom
  let pinch = null;
  const gap = (e) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
  $('stage').addEventListener('touchstart', (e) => { pinch = e.touches.length === 2 ? { gap: gap(e), zoom: state.native.zoom } : null; }, { passive: true });
  $('stage').addEventListener('touchmove', (e) => {
    if (!pinch || e.touches.length !== 2) return;
    const c = state.native, z = Math.min(Math.min(c.maxZoom, 10), Math.max(c.minZoom, pinch.zoom * gap(e) / pinch.gap));
    if (Math.abs(z - (pinch.sent || pinch.zoom)) > 0.02 * z) { pinch.sent = z; host.zoom(z); }
  }, { passive: true });
  $('stage').addEventListener('touchend', () => { pinch = null; }, { passive: true });
  $('stage').addEventListener('click', (e) => {
    if (e.target.closest('#controls,#lenses,#msg')) return;
    const r = $('stage').getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    host.focus(x * devicePixelRatio, y * devicePixelRatio);
    const ring = document.createElement('i'); ring.className = 'ring'; ring.style.left = x + 'px'; ring.style.top = y + 'px';
    $('stage').append(ring); setTimeout(() => ring.remove(), 700);
  });
}
function setUpControls() {
  const c = state.caps;
  $('torch').hidden = !c.torch && !(state.cameraInfo || []).some((x) => isBack(x.label)); setTorchLook(false);
  const zoomable = c.zoom && c.zoom.max > c.zoom.min;
  $('zoomWrap').hidden = !zoomable;
  if (zoomable) {
    const now = state.track.getSettings().zoom || 1;
    Object.assign($('zoom'), { min: Math.max(c.zoom.min, 0.5), max: Math.min(c.zoom.max, 8), step: 0.1 }); $('zoom').value = now;
    $('zoomVal').textContent = Number(now).toFixed(1) + '×';
  }
  $('controls').hidden = $('torch').hidden && !zoomable;
}
function setTorchLook(on) { $('torch').setAttribute('aria-pressed', String(on)); }
$('torch').onclick = async () => {
  const on = $('torch').getAttribute('aria-pressed') !== 'true';
  if (native) { host.torch(on); return; }
  $('torch').disabled = true;
  try {
    // This camera has no torch: move to the main back camera, which does.
    if (on && !state.caps.torch) { const main = mainBackCamera(state.cameraInfo); if (main && main.label !== state.track.label) await startCamera(main.deviceId); }
    if (!state.caps.torch) throw new Error('no torch');
    await state.track.applyConstraints({ advanced: [{ torch: on }] }); setTorchLook(on);
  } catch (e) { state.error = 'Torch: ' + (e.message || e); toast('No torch is available on this camera'); }
  $('torch').disabled = false;
};
let zoomBusy = false, zoomNext = null;
$('zoom').oninput = async () => {
  zoomNext = Number($('zoom').value); $('zoomVal').textContent = zoomNext.toFixed(1) + '×';
  if (zoomBusy) return;
  zoomBusy = true;
  while (zoomNext !== null && state.track) { const z = zoomNext; zoomNext = null; await state.track.applyConstraints({ advanced: [{ zoom: z }] }).catch(() => {}); }
  zoomBusy = false;
};
async function listCameras() {
  const cams = await cameraList();
  state.cameraInfo = cams;
  state.cameras = cams.map((c) => c.label);
  $('camWrap').hidden = cams.length < 2;
  const current = state.track.getSettings().deviceId, main = mainBackCamera(cams);
  let backs = 1, fronts = 0;
  const names = cams.map((c, i) => (!c.label ? `Camera ${i + 1}` : c === main ? 'Back (main)' : isBack(c.label) ? `Back ${++backs}` : /front/i.test(c.label) ? `Front ${++fronts}` : c.label));
  $('cam').replaceChildren(...cams.map((c, i) => new Option(names[i], c.deviceId, false, c.deviceId === current)));
}
$('cam').onchange = () => { const c = state.cameraInfo.find((x) => x.deviceId === $('cam').value); if (c) save('bq-camera', c.label); startCamera($('cam').value); };
$('start').onclick = () => startCamera();
document.addEventListener('visibilitychange', () => {
  if (native) return; // the shell pauses and resumes it
  if (document.hidden) { starting++; stopCamera(); } else if (state.engine) startCamera(); });

// ---------------------------------------------------------------- live scanning
// The part of the camera picture that is on screen (the video fills the area, so its edges are cut off).
function visiblePart() {
  const [vw, vh] = state.size, k = Math.max(video.clientWidth / vw, video.clientHeight / vh);
  const w = Math.min(vw, video.clientWidth / k), h = Math.min(vh, video.clientHeight / k);
  return { x: (vw - w) / 2, y: (vh - h) / 2, w, h, k };
}
// A code counts only after two matching reads. A blurred picture can give a garbled result that still passes the
// code's own checks (seen with PDF417), but it does not come out garbled the same way twice.
const recent = new Map();
// The newest picture: from the shell, or from the page's own camera. Null if there is nothing new.
async function grab() {
  if (!native) {
    if (!video.videoWidth) return null;
    state.size = [video.videoWidth, video.videoHeight];
    const bitmap = await createImageBitmap(video);
    return { bitmap, transfer: [bitmap] };
  }
  const r = await fetch('/camera/frame?' + state.frames + '-' + performance.now()), w = Number(r.headers.get('X-Width')), h = Number(r.headers.get('X-Height'));
  const buffer = await r.arrayBuffer();
  if (!w || buffer.byteLength < w * h) return null;
  const rotation = Number(r.headers.get('X-Rotation'));
  state.size = rotation % 180 === 90 ? [h, w] : [w, h];
  return { bitmap: { data: new Uint8Array(buffer), w, h, rotation }, transfer: [buffer] };
}
const nextFrame = () => new Promise((r) => (video.requestVideoFrameCallback ? video.requestVideoFrameCallback(r) : requestAnimationFrame(r)));
async function loop(turn) {
  let n = 0;
  while (state.running && turn === starting) {
    let picture = null;
    try { picture = await grab(); } catch (e) { state.error = String(e.message || e); }
    if (!picture) { await new Promise((r) => setTimeout(r, 60)); continue; }
    const part = visiblePart();
    // Every second frame looks only at the middle at full detail, which helps with small or distant codes.
    const zoomIn = n++ % 2 === 1;
    const crop = zoomIn ? { x: part.x + part.w / 4, y: part.y + part.h / 4, w: part.w / 2, h: part.h / 2 } : part;
    try {
      const r = await ask({ type: 'live', bitmap: picture.bitmap, crop: { x: crop.x, y: crop.y, w: crop.w, h: crop.h } }, picture.transfer);
      if (turn !== starting) return;
      state.frames++; state.ms.push(r.ms); if (state.ms.length > 60) state.ms.shift();
      if (r.codes.length || !zoomIn) draw(r.codes, part);
      r.codes.forEach((c) => confirmLive(c));
    } catch (e) { state.error = String(e.message || e); await new Promise((r) => setTimeout(r, 200)); }
    if (state.frames % 10 === 0) stats();
    if (!native) await Promise.race([nextFrame(), new Promise((r) => setTimeout(r, 500))]);
  }
  if (native) { nativeLoop = false; overlay.getContext('2d').clearRect(0, 0, overlay.width, overlay.height); }
}
// An ITF barcode that is partly out of view reads as a shorter one. Cartons use 14 digits with a check digit; any
// other ITF number cannot be verified, so it needs more matching reads and is marked.
function itfUnsure(c) {
  if (c.format !== 'ITF' && c.format !== 'ITF14') return false;
  return c.text.length !== 14 || [...c.text].reduce((sum, d, i) => sum + Number(d) * (i % 2 ? 1 : 3), 0) % 10 !== 0;
}
function confirmLive(c) {
  const key = c.format + '\n' + c.text, now = performance.now(), seen = recent.get(key);
  recent.set(key, { at: now, count: seen && now - seen.at < 10000 ? seen.count + 1 : 1 });
  if (recent.get(key).count >= (itfUnsure(c) ? 4 : c.checked === 'yes' ? 2 : /^(Code|Codabar|ITF|PZN|DataBar|Telepen|PDF417)/.test(c.format) ? 4 : 2)) add(c, 'Camera', seen && now - seen.at < 3000);
}
function draw(codes, part) {
  const dpr = devicePixelRatio || 1, w = video.clientWidth, h = video.clientHeight;
  if (overlay.width !== Math.round(w * dpr) || overlay.height !== Math.round(h * dpr)) { overlay.width = Math.round(w * dpr); overlay.height = Math.round(h * dpr); }
  const g = overlay.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
  g.lineWidth = 2.5; g.lineJoin = 'round'; g.strokeStyle = '#3ddc84';
  for (const c of codes) { g.beginPath(); c.corners.forEach((p, i) => g[i ? 'lineTo' : 'moveTo']((p.x - part.x) * part.k, (p.y - part.y) * part.k)); g.closePath(); g.stroke(); }
}

// ---------------------------------------------------------------- results
let lastTouch = 0;
for (const e of ['touchmove', 'wheel']) $('results').addEventListener(e, () => { lastTouch = Date.now(); }, { passive: true });
function add(c, source, still) {
  if (itfUnsure(c)) c = { ...c, unsure: true };
  // A UPC-A code is read as an EAN-13 with a leading zero; show it the way it is printed.
  if (c.format === 'EAN13' && /^0\d{12}$/.test(c.text)) c = { ...c, format: 'UPCA', text: c.text.slice(1) };
  const old = state.results.find((r) => r.text === c.text && r.format === c.format);
  if (old) { if (!still) { old.times++; render(); } return; }
  state.results.unshift({ ...c, info: describe(c.text, c.format), source, times: 1, at: new Date(), after: source === 'Camera' ? (performance.now() - state.since) / 1000 : null });
  buzz('scan');
  render();
  if (Date.now() - lastTouch > 4000) $('results').scrollTop = 0; // show the new one, unless the list is being read
}
function render() {
  $('empty').hidden = state.results.length > 0;
  $('list').replaceChildren(...state.results.map(resultRow));
}
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const button = (text, run, cls = 'btn') => { const b = el('button', cls, text); b.onclick = run; return b; };
function resultRow(r) {
  const i = r.info, li = el('li'), box = el('div'), title = el('p', 'title', i.title);
  li.dataset.kind = i.kind;
  if (i.kind === 'text') title.onclick = () => title.classList.toggle('whole'); // long text: tap to see all of it
  box.append(el('small', 'kind', i.label), title);
  for (const [name, value, secret] of i.lines) {
    const row = el('div', 'line'), v = el('span', '', secret && !r.shown ? '••••••••' : value);
    row.append(el('small', '', name), v);
    if (secret) row.append(button(r.shown ? 'Hide' : 'Show', () => { r.shown = !r.shown; render(); }, 'small'));
    box.append(row);
  }
  if (i.note) box.append(el('div', 'note', i.note));
  box.append(el('small', '', `${r.format} · ${r.source} · ${r.at.toLocaleTimeString()}${r.times > 1 ? ` · seen ${r.times}×` : ''}${r.unsure ? ' · may be misread, please check' : ''}`));
  const acts = el('div', 'acts');
  if (i.act) acts.append(button(i.act.label, () => act(i.act), 'btn primary'));
  const password = i.kind === 'wifi' && (i.lines.find((l) => l[0] === 'Password') || [])[1];
  acts.append(password ? button('Copy password', () => copy(password)) : button('Copy', () => copy(i.kind === 'link' ? i.act.url : i.kind === 'phone' ? i.title : r.text)));
  li.append(box, acts);
  return li;
}
// Hands over to the phone's or computer's own app, which always shows its own screen first; nothing is sent or saved from here.
function act(a) {
  if (host && host.act) { host.act(JSON.stringify(a)); return; }
  const e = encodeURIComponent, go = (url) => { const l = el('a'); l.href = url; l.target = '_blank'; l.rel = 'noopener noreferrer'; l.click(); };
  if (a.type === 'open') go(a.url);
  else if (a.type === 'email') go(`mailto:${e(a.to || '')}?subject=${e(a.subject || '')}&body=${e(a.body || '')}`);
  else if (a.type === 'phone') go('tel:' + a.number.replace(/[^\d+*#,;]/g, ''));
  else if (a.type === 'sms') go(`sms:${a.number.replace(/[^\d+]/g, '')}?body=${e(a.body || '')}`);
  else if (a.type === 'place') go(`geo:${a.lat},${a.lon}`);
  else toast('This works in the Android app');
}
$('clear').onclick = () => { state.results = []; recent.clear(); state.since = performance.now(); state.frames = 0; state.ms = []; render(); stats(); };
function numbers() {
  const s = native && state.size ? { width: state.size[0], height: state.size[1] } : state.track ? state.track.getSettings() : {}, sorted = [...state.ms].sort((a, b) => a - b);
  return { size: s.width ? `${s.width}×${s.height}` : 'no camera', typical: sorted.length ? Math.round(sorted[sorted.length >> 1]) : 0, rate: state.frames ? (state.frames / ((performance.now() - state.since) / 1000)).toFixed(1) : '0' };
}
function stats() { const n = numbers(); $('stats').textContent = state.running ? `Picture ${n.size} · ${n.rate} looks per second · ${n.typical} ms each${state.native ? ` · picture after ${(state.native.firstPicture / 1000).toFixed(1)} s` : ''}` : ''; }
$('report').onclick = () => {
  const n = numbers(), c = state.caps, v = state.native;
  copy(['Barquill camera test __V__ (build __B__)', `Device: ${host ? host.device() : navigator.userAgent}`, `Browser engine: ${(navigator.userAgent.match(/Chrome\/[\d.]+/) || [''])[0]}`,
    ...(v ? [`Camera: ${v.state}; ${v.info}`, `Lenses: ${(v.lenses || []).join(' ')}; using ${v.lens} at ${Number(v.zoom || 0).toFixed(1)}×; torch: ${!!v.torch}`, `Startup: first picture ${v.firstPicture} ms, ready to read ${state.readyAfter} ms`] : [`Camera: ${state.track ? state.track.label : 'none'} (${(state.cameras || []).length} listed: ${(state.cameras || []).join(' | ')})`,
    `Torch: ${!!c.torch}, zoom: ${c.zoom ? `${c.zoom.min}-${c.zoom.max}` : 'no'}, focus: ${(c.focusMode || []).join('/') || 'not reported'}`]), `Picture: ${n.size}, ${n.rate} looks/s, ${n.typical} ms each`,
    `Last error: ${state.error || 'none'}`, `Codes read: ${state.results.length}`,
    // Contents are left out on purpose: a report should be safe to share.
    ...state.results.map((r) => `- ${r.format} (${r.info.label}), ${r.text.length} characters, ${r.source}${r.after ? `, ${r.after.toFixed(1)} s after start` : ''}, seen ${r.times}×`)].join('\n').replace('__V__', __APP_VERSION__).replace('__B__', __BUILD__));
};

// ---------------------------------------------------------------- photos
async function scanFiles(files) {
  let count = 0;
  for (const f of files) {
    toast('Reading the photo…');
    try {
      const bitmap = await createImageBitmap(f);
      const r = await ask({ type: 'photo', bitmap }, [bitmap]);
      r.codes.forEach((c) => add(c, 'Photo')); count += r.codes.length;
    } catch (e) { state.error = String(e.message || e); }
  }
  toast(count ? `${count} ${count === 1 ? 'code' : 'codes'} found` : 'No code found in that photo');
}
$('photo').onclick = () => $('file').click();
$('file').onchange = async () => { const files = [...$('file').files]; $('file').value = ''; if (files.length) await scanFiles(files); };
document.addEventListener('paste', (e) => { const files = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/')); if (files.length) scanFiles(files); });

applyTheme();
if (native) { placePicture(); cameraChanged(); }
startEngine().then(() => { state.readyAfter = native && host.sinceStart ? host.sinceStart() : 0; startCamera(); }, (e) => { state.error = String(e.message || e); message('The scanner could not start: ' + state.error); });
