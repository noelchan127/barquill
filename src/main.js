/* Barquill. Copyright (C) 2026 Noel Chan. GNU GPL v3 or later; see LICENSE. */
const $ = (id) => document.getElementById(id);
const host = window.BarquillAndroid;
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
async function startCamera(deviceId) {
  const turn = ++starting;
  stopCamera(); message('Starting the camera…');
  const want = { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } };
  if (deviceId) want.deviceId = { exact: deviceId }; else want.facingMode = { ideal: 'environment' };
  try {
    if (!navigator.mediaDevices) throw Object.assign(new Error('no camera support'), { name: 'NotFoundError' });
    const stream = await navigator.mediaDevices.getUserMedia({ video: want, audio: false });
    if (turn !== starting || document.hidden) { stream.getTracks().forEach((t) => t.stop()); return; }
    state.stream = stream; state.track = stream.getVideoTracks()[0];
    video.srcObject = stream; await video.play();
    state.caps = state.track.getCapabilities ? state.track.getCapabilities() : {};
    if (state.caps.focusMode && state.caps.focusMode.includes('continuous')) state.track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
    setUpControls(); await listCameras();
    state.running = true; state.error = ''; state.ms = []; state.frames = 0; state.since = performance.now();
    message(''); loop(turn);
  } catch (e) {
    if (turn !== starting) return;
    state.error = `${e.name}: ${e.message}`;
    message({ NotAllowedError: 'Camera access is off. Allow it to scan live, or scan a photo instead.', NotFoundError: 'No camera found. You can still scan a photo.', NotReadableError: 'The camera is being used by another app.' }[e.name] || 'The camera could not start.', true);
  }
}
function setUpControls() {
  const c = state.caps;
  $('torch').hidden = !c.torch; $('torch').setAttribute('aria-pressed', 'false');
  const zoomable = c.zoom && c.zoom.max > c.zoom.min;
  $('zoomWrap').hidden = !zoomable;
  if (zoomable) {
    const now = state.track.getSettings().zoom || 1;
    Object.assign($('zoom'), { min: Math.max(c.zoom.min, 0.5), max: Math.min(c.zoom.max, 8), step: 0.1 }); $('zoom').value = now;
    $('zoomVal').textContent = Number(now).toFixed(1) + '×';
  }
  $('controls').hidden = !c.torch && !zoomable;
}
$('torch').onclick = async () => {
  const on = $('torch').getAttribute('aria-pressed') !== 'true';
  try { await state.track.applyConstraints({ advanced: [{ torch: on }] }); $('torch').setAttribute('aria-pressed', String(on)); } catch { toast('The torch did not respond'); }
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
  const cams = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
  state.cameras = cams.map((c) => c.label);
  $('camWrap').hidden = cams.length < 2;
  const current = state.track.getSettings().deviceId;
  $('cam').replaceChildren(...cams.map((c, i) => new Option(c.label || `Camera ${i + 1}`, c.deviceId, false, c.deviceId === current)));
}
$('cam').onchange = () => startCamera($('cam').value);
$('start').onclick = () => startCamera();
document.addEventListener('visibilitychange', () => { if (document.hidden) { starting++; stopCamera(); } else if (state.engine) startCamera(); });

// ---------------------------------------------------------------- live scanning
// The part of the camera picture that is on screen (the video fills the area, so its edges are cut off).
function visiblePart() {
  const vw = video.videoWidth, vh = video.videoHeight, k = Math.max(video.clientWidth / vw, video.clientHeight / vh);
  const w = Math.min(vw, video.clientWidth / k), h = Math.min(vh, video.clientHeight / k);
  return { x: (vw - w) / 2, y: (vh - h) / 2, w, h, k };
}
const recent = new Map(); // codes without strong checks must be read twice before they count
const nextFrame = () => new Promise((r) => (video.requestVideoFrameCallback ? video.requestVideoFrameCallback(r) : requestAnimationFrame(r)));
async function loop(turn) {
  let n = 0;
  while (state.running && turn === starting) {
    if (!video.videoWidth) { await nextFrame(); continue; }
    const part = visiblePart();
    // Every second frame looks only at the middle at full detail, which helps with small or distant codes.
    const zoomIn = n++ % 2 === 1;
    const crop = zoomIn ? { x: part.x + part.w / 4, y: part.y + part.h / 4, w: part.w / 2, h: part.h / 2 } : part;
    try {
      const bitmap = await createImageBitmap(video);
      const r = await ask({ type: 'live', bitmap, crop: { x: crop.x, y: crop.y, w: crop.w, h: crop.h } }, [bitmap]);
      if (turn !== starting) return;
      state.frames++; state.ms.push(r.ms); if (state.ms.length > 60) state.ms.shift();
      if (r.codes.length || !zoomIn) draw(r.codes, part);
      r.codes.forEach((c) => confirmLive(c));
    } catch (e) { state.error = String(e.message || e); await new Promise((r) => setTimeout(r, 200)); }
    if (state.frames % 10 === 0) stats();
    await Promise.race([nextFrame(), new Promise((r) => setTimeout(r, 500))]);
  }
}
const MATRIX = /QR|Aztec|Data ?Matrix|PDF417|MaxiCode/i;
function confirmLive(c) {
  const key = c.format + '\n' + c.text, now = performance.now(), seen = recent.get(key);
  recent.set(key, { at: now, count: seen && now - seen.at < 1500 ? seen.count + 1 : 1 });
  if (MATRIX.test(c.format) || recent.get(key).count >= 2) add(c, 'Camera', seen && now - seen.at < 3000);
}
function draw(codes, part) {
  const dpr = devicePixelRatio || 1, w = video.clientWidth, h = video.clientHeight;
  if (overlay.width !== Math.round(w * dpr) || overlay.height !== Math.round(h * dpr)) { overlay.width = Math.round(w * dpr); overlay.height = Math.round(h * dpr); }
  const g = overlay.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
  g.lineWidth = 4; g.lineJoin = 'round'; g.strokeStyle = '#3ddc84';
  for (const c of codes) { g.beginPath(); c.corners.forEach((p, i) => g[i ? 'lineTo' : 'moveTo']((p.x - part.x) * part.k, (p.y - part.y) * part.k)); g.closePath(); g.stroke(); }
}

// ---------------------------------------------------------------- results
function add(c, source, still) {
  // A UPC-A code is read as an EAN-13 with a leading zero; show it the way it is printed.
  if (c.format === 'EAN13' && /^0\d{12}$/.test(c.text)) c = { ...c, format: 'UPCA', text: c.text.slice(1) };
  const old = state.results.find((r) => r.text === c.text && r.format === c.format);
  if (old) { if (!still) { old.times++; render(); } return; }
  state.results.unshift({ ...c, source, times: 1, at: new Date(), after: source === 'Camera' ? (performance.now() - state.since) / 1000 : null });
  if (host) host.haptic(); else if (navigator.vibrate) navigator.vibrate(30);
  render();
}
function render() {
  $('empty').hidden = state.results.length > 0;
  $('list').replaceChildren(...state.results.map((r) => {
    const li = document.createElement('li'), div = document.createElement('div'), p = document.createElement('p'), small = document.createElement('small'), b = document.createElement('button');
    p.textContent = r.text; small.textContent = `${r.format} · ${r.source} · ${r.at.toLocaleTimeString()}${r.times > 1 ? ` · seen ${r.times}×` : ''}`;
    b.className = 'btn'; b.textContent = 'Copy'; b.onclick = () => copy(r.text);
    div.append(p, small); li.append(div, b); return li;
  }));
}
$('clear').onclick = () => { state.results = []; recent.clear(); state.since = performance.now(); state.frames = 0; state.ms = []; render(); stats(); };
function numbers() {
  const s = state.track ? state.track.getSettings() : {}, sorted = [...state.ms].sort((a, b) => a - b);
  return { size: s.width ? `${s.width}×${s.height}` : 'no camera', typical: sorted.length ? Math.round(sorted[sorted.length >> 1]) : 0, rate: state.frames ? (state.frames / ((performance.now() - state.since) / 1000)).toFixed(1) : '0' };
}
function stats() { const n = numbers(); $('stats').textContent = state.running ? `Picture ${n.size} · ${n.rate} looks per second · ${n.typical} ms each` : ''; }
$('report').onclick = () => {
  const n = numbers(), c = state.caps;
  copy(['Barquill camera test __V__', `Device: ${host ? host.device() : navigator.userAgent}`, `Browser engine: ${(navigator.userAgent.match(/Chrome\/[\d.]+/) || [''])[0]}`,
    `Camera: ${state.track ? state.track.label : 'none'} (${(state.cameras || []).length} listed: ${(state.cameras || []).join(' | ')})`,
    `Picture: ${n.size}, ${n.rate} looks/s, ${n.typical} ms each`, `Torch: ${!!c.torch}, zoom: ${c.zoom ? `${c.zoom.min}-${c.zoom.max}` : 'no'}, focus: ${(c.focusMode || []).join('/') || 'not reported'}`,
    `Last error: ${state.error || 'none'}`, `Codes read: ${state.results.length}`,
    // Contents are left out on purpose: a report should be safe to share.
    ...state.results.map((r) => `- ${r.format}, ${r.text.length} characters, ${r.source}${r.after ? `, ${r.after.toFixed(1)} s after start` : ''}, seen ${r.times}×`)].join('\n').replace('__V__', __APP_VERSION__));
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
startEngine().then(() => startCamera(), (e) => { state.error = String(e.message || e); message('The scanner could not start: ' + state.error); });
