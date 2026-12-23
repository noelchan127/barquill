// The Scan screen: live camera, pictures, the screen itself, and the card that shows what was found.
import { $, el, icon, button, toast, buzz, load, save, host, native, desk } from './ui.js';
import { body, actions, formatName } from './result.js';
import { narrowUpcE } from './payload.js';

const video = $('video'), overlay = $('overlay');
export const state = { stream: null, track: null, caps: {}, running: false, error: '', session: [], ms: [], frames: 0, since: 0, size: null, pending: new Map(), wanted: false };
let app; // { history, saving() }

// ---------------------------------------------------------------- engine (worker)
let worker, seq = 0;
// Waits for the engine if it is still starting.
let started;
// part: called with what is known so far, where the engine tells (photos).
export async function ask(message, transfer, part) {
  if (message.type !== 'init' && !state.engine) await started;
  return new Promise((resolve, reject) => { const id = ++seq; state.pending.set(id, { resolve, reject, part }); worker.postMessage({ id, ...message }, transfer || []); });
}
export function startEngine() { started = boot(); return started; }
// If the engine breaks down (out of memory, say), whatever waited for it fails and a fresh one is started.
let restarts = 0;
function brokeDown(why) {
  const lost = [...state.pending.values()]; state.pending.clear(); state.engine = false; worker.terminate(); state.error = 'Engine restarted: ' + why;
  if (restarts++ < 5) startEngine().catch((e) => { state.error = String(e.message || e); }); else started = Promise.reject(new Error(why));
  started.catch(() => {}); lost.forEach((p) => p.reject(new Error(why)));
}
async function boot() {
  const url = URL.createObjectURL(new Blob([$('w-reader').textContent], { type: 'text/javascript' })), mine = worker = state.worker = new Worker(url);
  worker.onerror = (e) => { if (mine === worker) brokeDown(e.message || 'unknown'); };
  worker.onmessage = ({ data }) => { const p = state.pending.get(data.id); if (data.part) { if (p && p.part) p.part(data); return; } state.pending.delete(data.id); if (p) data.ok ? p.resolve(data) : p.reject(new Error(data.error)); if (data.broken && mine === worker) brokeDown(data.error); };
  try {
    const zipped = Uint8Array.from(atob($('wasm').textContent), (c) => c.charCodeAt(0));
    const wasm = await new Response(new Blob([zipped]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    if (mine !== worker) return started; // broke down meanwhile: the fresh engine counts
    await ask({ type: 'init', wasm }, [wasm]);
  } catch (e) { if (mine !== worker) return started; throw e; } finally { URL.revokeObjectURL(url); }
  state.engine = true; if (!state.readyAfter) state.readyAfter = native && host.sinceStart ? host.sinceStart() : Math.round(performance.now());
}

// ---------------------------------------------------------------- camera on and off
// A phone goes straight to the camera. A computer starts with pictures and the screen, and uses a webcam only when asked.
// The Windows app counts as a computer even on a touch screen, where it would otherwise get no Paste or Scan the screen.
const computer = !native && (!!desk || matchMedia('(pointer: fine)').matches);
document.documentElement.classList.toggle('computer', computer);
export function enter() {
  state.wanted = native || !computer || state.webcam;
  if (native && state.native && state.native.state === 'denied') { cameraChanged(); return; } // ask again only when asked to
  if (state.wanted && state.engine) startCamera(); else if (state.wanted) { $('desk').hidden = true; if (!state.failed) message('Getting ready…'); } else idle();
}
export function leave() { state.wanted = false; starting++; stopCamera(); }
function idle() { $('desk').hidden = !computer || state.webcam || !!state.failed; if (computer && !state.webcam && !state.failed) message(''); }
// On a computer the webcam is only one way in: turning it off goes back to pictures, pasting and the screen.
// Named "Back" when there is no picture to stop (refused, failed, unplugged).
function backLabel(back) { $('stopText').textContent = back ? 'Back' : 'Stop'; $('stopMore').hidden = back; }
function stopWebcam() { state.webcam = state.wanted = false; starting++; stopCamera(); idle(); if (!$('desk').hidden) $('webcam').focus(); }
function message(text, canStart) { $('msgText').textContent = text; $('start').hidden = !canStart; $('msg').hidden = !text; }
function setRunning(on) { state.running = on; $('stage').setAttribute('aria-label', on ? 'Camera on, looking for codes' : 'Camera off'); }
function stopCamera() {
  setRunning(false);
  if (native) { host.pauseCamera(); return; }
  if (state.stream) state.stream.getTracks().forEach((t) => t.stop());
  state.stream = state.track = null; video.srcObject = null; $('torch').hidden = $('zoomWrap').hidden = $('camWrap').hidden = true;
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
  if (best && best.deviceId) { try { return await openStream({ ...want, deviceId: { exact: best.deviceId } }); } catch (e) { if (e.name === 'NotAllowedError') throw e; } }
  const first = await openStream({ ...want, facingMode: { ideal: 'environment' } });
  best = choose(await cameraList());
  if (!best || best.deviceId === first.getVideoTracks()[0].getSettings().deviceId) return first;
  first.getTracks().forEach((t) => t.stop());
  try { return await openStream({ ...want, deviceId: { exact: best.deviceId } }); } catch { return openStream({ ...want, facingMode: { ideal: 'environment' } }); }
}
// Torch and zoom can be reported a moment after the picture starts.
async function readCaps(track) {
  let caps = {};
  for (let i = 0; i < 8; i++) { caps = track.getCapabilities ? track.getCapabilities() : {}; if (caps.torch || caps.zoom || !isBack(track.label)) break; await new Promise((r) => setTimeout(r, 100)); }
  return caps;
}
async function startCamera(deviceId) {
  $('desk').hidden = true;
  if (native) { host.startCamera(); cameraChanged(); return; }
  const turn = ++starting;
  stopCamera(); message('Starting the camera…'); backLabel(false);
  try {
    if (!navigator.mediaDevices) throw Object.assign(new Error('no camera support'), { name: 'NotFoundError' });
    const stream = await openCamera(deviceId);
    if (turn !== starting || document.hidden) { stream.getTracks().forEach((t) => t.stop()); return; }
    state.stream = stream; state.track = stream.getVideoTracks()[0];
    state.track.onended = () => { if (turn === starting) lost(); }; // unplugged, or taken by another app
    video.srcObject = stream; await video.play(); if (turn !== starting) return; save('bq-camera-id', state.track.getSettings().deviceId || '');
    state.caps = {}; setUpControls(); await listCameras(); if (turn !== starting) return; // stopped or left meanwhile
    message(''); setRunning(true); state.error = ''; state.ms = []; state.frames = 0; state.since = performance.now();
    loop(turn);
    const caps = await readCaps(stream.getVideoTracks()[0]); if (turn !== starting) return;
    state.caps = caps; setUpControls();
    if (caps.focusMode && caps.focusMode.includes('continuous')) state.track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
  } catch (e) {
    if (turn !== starting) return;
    state.error = `${e.name}: ${e.message}`; state.webcam = false; if (computer) state.wanted = false; backLabel(true); // no retry by itself when the window comes back
    message({ NotAllowedError: 'Barquill may not use the camera. Allow it to scan live, or scan a picture instead.', NotFoundError: 'No camera found. You can still scan a picture.', NotReadableError: 'Another app is using the camera. Close it and try again.' }[e.name] || 'The camera could not start. Try again, or scan a picture instead.', true);
  }
}

// The camera went away while in use: say so, and offer to start again (or, on a computer, to go back).
function lost() {
  starting++; stopCamera(); state.error = 'Camera stopped: unplugged or taken by another app';
  if (computer) { state.webcam = state.wanted = false; backLabel(true); }
  message('The camera stopped. It may have been unplugged or taken by another app. Try again, or scan a picture instead.', true);
}

// ---------------------------------------------------------------- Android: the shell holds the truth, this shows it
let nativeLoop = false;
const lensName = (n) => (parseFloat(n) < 0.95 ? 'Wide' : parseFloat(n) < 1.5 ? 'Main' : 'Telephoto');
function cameraChanged() {
  const c = state.native = JSON.parse(host.cameraState());
  overlay.style.transform = c.front ? 'scaleX(-1)' : ''; // a front camera is shown as a mirror
  state.error = c.error || state.error; setRunning(state.wanted && c.state === 'running');
  message({ running: '', paused: '', starting: 'Starting the camera…', denied: 'Barquill may not use the camera. Allow it to scan live, or scan a photo instead.' }[c.state] ?? 'The camera could not start. Try again, or scan a photo instead.', !/starting|running|paused/.test(c.state));
  $('torch').hidden = !c.torch; $('torch').setAttribute('aria-pressed', String(!!c.torchOn));
  if ((c.lenses || []).join() !== state.lensList) {
    state.lensList = (c.lenses || []).join();
    $('lenses').replaceChildren(...(c.lenses || []).map((name) => { const b = el('button', 'lens'); b.dataset.lens = name; b.setAttribute('aria-label', `${lensName(name)} lens, ${name}`); b.append(el('span')); b.onclick = () => host.lens(name); return b; }));
  }
  // The lit button is the lens the zoom has reached, and shows the exact zoom, so pinching needs no separate read-out.
  const value = (b) => parseFloat(b.dataset.lens), separate = c.lens && parseFloat(c.lens) < 1 && c.minZoom >= 0.95;
  const buttons = [...$('lenses').children], reached = separate ? c.lens : (buttons.filter((b) => value(b) <= c.zoom + 0.05).pop() || { dataset: {} }).dataset.lens;
  buttons.forEach((b) => { const on = b.dataset.lens === reached; b.setAttribute('aria-pressed', String(on)); b.firstChild.textContent = on ? (separate ? reached : Number(c.zoom.toFixed(1)) + '×') : b.dataset.lens.replace('×', ''); });
  $('lenses').hidden = buttons.length < 2 || c.state !== 'running';
  if (state.running && state.engine && !nativeLoop) { nativeLoop = true; state.ms = []; state.frames = 0; state.since = performance.now(); loop(++starting); }
}
function placePicture() {
  const r = $('stage').getBoundingClientRect(), k = devicePixelRatio;
  if (r.width) host.setCameraRect(Math.round(r.left * k), Math.round(r.top * k), Math.round(r.width * k), Math.round(r.height * k));
}
function nativeGestures() {
  new ResizeObserver(placePicture).observe($('stage')); addEventListener('resize', placePicture);
  let pinch = null;
  const stage = $('stage'), gap = (e) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
  stage.addEventListener('touchstart', (e) => { pinch = e.touches.length === 2 && state.native && state.native.zoom ? { gap: gap(e), zoom: state.native.zoom } : null; }, { passive: true });
  stage.addEventListener('touchmove', (e) => {
    if (!pinch || e.touches.length !== 2) return;
    const c = state.native, z = Math.min(Math.min(c.maxZoom, 10), Math.max(c.minZoom, pinch.zoom * gap(e) / pinch.gap));
    if (Math.abs(z - (pinch.sent || pinch.zoom)) > 0.02 * z) { pinch.sent = z; host.zoom(z); }
  }, { passive: true });
  stage.addEventListener('touchend', () => { pinch = null; }, { passive: true });
  $('tapArea').addEventListener('click', (e) => {
    const r = stage.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; host.focus(x * devicePixelRatio, y * devicePixelRatio);
    const ring = el('i', 'ring'); ring.style.left = x + 'px'; ring.style.top = y + 'px'; stage.append(ring); setTimeout(() => ring.remove(), 700);
  });
}

// ---------------------------------------------------------------- browser camera controls
function setUpControls() {
  const c = state.caps;
  $('torch').hidden = !c.torch && !(state.cameraInfo || []).some((x) => isBack(x.label)); setTorchLook(false);
  const zoomable = c.zoom && c.zoom.max > c.zoom.min; $('zoomWrap').hidden = !zoomable;
  if (zoomable) { const now = state.track.getSettings().zoom || 1; Object.assign($('zoom'), { min: Math.max(c.zoom.min, 0.5), max: Math.min(c.zoom.max, 8), step: 0.1 }); $('zoom').value = now; $('zoomVal').textContent = Number(now).toFixed(1) + '×'; }
}
function setTorchLook(on) { $('torch').setAttribute('aria-pressed', String(on)); }
async function toggleTorch() {
  const on = $('torch').getAttribute('aria-pressed') !== 'true';
  if (native) { host.torch(on); return; }
  $('torch').disabled = true;
  try {
    // This camera has no torch: move to the main back camera, which does.
    if (on && !state.caps.torch) { const main = mainBackCamera(state.cameraInfo); if (main && main.label !== state.track.label) await startCamera(main.deviceId); }
    if (!state.caps.torch) throw new Error('no torch');
    await state.track.applyConstraints({ advanced: [{ torch: on }] }); setTorchLook(on);
  } catch (e) { state.error = 'Torch: ' + (e.message || e); toast('This camera has no torch'); }
  $('torch').disabled = false;
}
let zoomBusy = false, zoomNext = null;
async function zoomTo() {
  zoomNext = Number($('zoom').value); $('zoomVal').textContent = zoomNext.toFixed(1) + '×'; if (zoomBusy) return;
  zoomBusy = true; while (zoomNext !== null && state.track) { const z = zoomNext; zoomNext = null; await state.track.applyConstraints({ advanced: [{ zoom: z }] }).catch(() => {}); } zoomBusy = false;
}
async function listCameras() {
  const cams = await cameraList(); state.cameraInfo = cams; $('camWrap').hidden = cams.length < 2; if (!state.track) return;
  const current = state.track.getSettings().deviceId, main = mainBackCamera(cams); let backs = 1, fronts = 0;
  const names = cams.map((c, i) => (!c.label ? `Camera ${i + 1}` : c === main ? 'Back (main)' : isBack(c.label) ? `Back ${++backs}` : /front/i.test(c.label) ? `Front ${++fronts}` : c.label));
  $('cam').replaceChildren(...cams.map((c, i) => new Option(names[i], c.deviceId, false, c.deviceId === current)));
}

// ---------------------------------------------------------------- live scanning
let drawn = 0;
// The part of the camera picture that is on screen (the video fills the area, so its edges are cut off).
function visiblePart() {
  const [vw, vh] = state.size, k = Math.max(video.clientWidth / vw, video.clientHeight / vh), w = Math.min(vw, video.clientWidth / k), h = Math.min(vh, video.clientHeight / k);
  return { x: (vw - w) / 2, y: (vh - h) / 2, w, h, k };
}
// The newest picture: from the shell, or from the page's own camera. Null if there is nothing new.
async function grab() {
  if (!native) {
    if (!video.videoWidth) return null;
    state.size = [video.videoWidth, video.videoHeight]; const bitmap = await createImageBitmap(video); return { bitmap, transfer: [bitmap] };
  }
  const r = await fetch('/camera/frame?' + state.frames + '-' + performance.now()), w = Number(r.headers.get('X-Width')), h = Number(r.headers.get('X-Height')), buffer = await r.arrayBuffer();
  if (!w || buffer.byteLength < w * h) return null;
  const rotation = Number(r.headers.get('X-Rotation')); state.size = rotation % 180 === 90 ? [h, w] : [w, h];
  return { bitmap: { data: new Uint8Array(buffer), w, h, rotation }, transfer: [buffer] };
}
const nextFrame = () => new Promise((r) => (video.requestVideoFrameCallback ? video.requestVideoFrameCallback(r) : requestAnimationFrame(r)));
// Looks take turns: the whole view or its middle (small or distant codes), upright, sideways, or turned to suit the bars.
const LOOKS = [['flat'], ['straight', true], ['straight'], ['all', true], ['all'], ['straight', true]];
const PACE = 50; // ms: no more than 20 looks a second, which spares the battery
const seenAgain = () => new Promise((r) => document.addEventListener('visibilitychange', r, { once: true }));
async function loop(turn) {
  let n = 0;
  while (state.running && turn === starting) {
    if (document.hidden) { await seenAgain(); continue; }
    const began = performance.now(); let picture = null;
    try { picture = await grab(); } catch (e) { state.error = String(e.message || e); }
    if (!picture) { await new Promise((r) => setTimeout(r, 60)); continue; }
    if (!state.running || turn !== starting) { if (picture.bitmap.close) picture.bitmap.close(); break; }
    const part = visiblePart();
    const [way, zoomIn] = LOOKS[n++ % LOOKS.length], crop = zoomIn ? { x: part.x + part.w / 4, y: part.y + part.h / 4, w: part.w / 2, h: part.h / 2 } : part;
    try {
      const r = await ask({ type: 'live', way, bitmap: picture.bitmap, crop: { x: crop.x, y: crop.y, w: crop.w, h: crop.h } }, picture.transfer);
      if (turn !== starting || !state.running) break;
      state.frames++; state.ms.push(r.ms); if (state.ms.length > 60) state.ms.shift();
      if (r.codes.length) { draw(r.codes, part); drawn = performance.now(); } else if (performance.now() - drawn > 250) draw([], part); // no flicker between looks
      r.codes.forEach(confirmLive);
    } catch (e) { state.error = String(e.message || e); await new Promise((r) => setTimeout(r, 200)); }
    const rest = PACE - (performance.now() - began); if (rest > 4) await new Promise((r) => setTimeout(r, rest));
    if (!native) await Promise.race([nextFrame(), new Promise((r) => setTimeout(r, 500))]);
  }
  if (native) { nativeLoop = false; overlay.getContext('2d').clearRect(0, 0, overlay.width, overlay.height); if (state.running && state.wanted) cameraChanged(); }
}
// An ITF barcode that is partly out of view reads as a shorter one. Cartons use 14 digits with a check digit; any
// other ITF number cannot be verified, so it needs more matching reads and is marked.
function itfUnsure(c) {
  if (c.format !== 'ITF' && c.format !== 'ITF14') return false;
  return c.text.length !== 14 || [...c.text].reduce((sum, d, i) => sum + Number(d) * (i % 2 ? 1 : 3), 0) % 10 !== 0;
}
// A code counts only after matching reads: two if the picture bears it out, more if that could not be checked.
const recent = new Map();
function confirmLive(c) {
  const key = c.format + '\n' + c.text, now = performance.now(), seen = recent.get(key); if (recent.size > 500) recent.clear();
  const next = { at: now, count: seen && now - seen.at < 10000 ? seen.count + 1 : 1 }; recent.set(key, next);
  if (next.count < (itfUnsure(c) ? 4 : c.checked === 'yes' ? 2 : /^(Code|Codabar|ITF|PZN|DataBar|Telepen|PDF417)/.test(c.format) ? 4 : 2)) return;
  next.added = true;
  if (!(seen && seen.added && now - seen.at < 10000)) found(c, 'Camera'); // still in view: already counted
  else if (now - seen.at > 1500 && !state.session.some((s) => s.key === key)) found(c, 'Camera', true); // pointed at again after closing the card
}
function draw(codes, part) {
  const dpr = devicePixelRatio || 1, w = video.clientWidth, h = video.clientHeight;
  if (overlay.width !== Math.round(w * dpr) || overlay.height !== Math.round(h * dpr)) { overlay.width = Math.round(w * dpr); overlay.height = Math.round(h * dpr); }
  const g = overlay.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h); g.lineWidth = 2.5; g.lineJoin = 'round'; g.strokeStyle = '#3ddc84';
  for (const c of codes) { g.beginPath(); c.corners.forEach((p, i) => g[i ? 'lineTo' : 'moveTo']((p.x - part.x) * part.k, (p.y - part.y) * part.k)); g.closePath(); g.stroke(); }
}

// ---------------------------------------------------------------- what was found
function found(c, source, again) {
  // A UPC-A code is read as an EAN-13 with a leading zero, and a UPC-E in its long form; show both the way they are printed.
  let x = { key: c.format + '\n' + c.text, text: c.text, format: c.format, source, unsure: itfUnsure(c) || !!c.unsure, gs1: c.contentType === 'GS1' };
  if (x.format === 'EAN13' && /^0\d{12}$/.test(x.text)) x = { ...x, format: 'UPCA', text: x.text.slice(1) }; else if (x.format === 'UPCE') x.text = narrowUpcE(x.text) || x.text;
  if (app.saving() && !again) app.history.add(x);
  state.session = [x, ...state.session.filter((s) => s.text !== x.text || s.format !== x.format)].slice(0, 100);
  if (source === 'Camera') buzz('scan'); // pictures buzz once, when done
  showCard();
}
let whole = false, top = '', settled = 0;
const SETTLE = 500; // ms
export const ignored = (e) => performance.now() < settled && $('cardList').contains(e.target);
export function showCard() {
  // Another code can take the place of the one shown just as a button is tapped. Taps count again a moment later.
  const first = state.session.length ? state.session[0].key : ''; if (first && first !== top) settled = performance.now() + SETTLE; top = first;
  const card = $('card'), list = state.session; card.hidden = !list.length; $('stage').classList.toggle('has-card', !!list.length); if (!list.length) { whole = false; return; }
  card.classList.toggle('whole', whole && list.length > 1);
  $('cardCount').textContent = list.length === 1 ? '1 code found' : `${list.length} codes found`;
  const more = $('cardMore'); more.hidden = list.length < 2; more.textContent = whole ? 'Show newest only' : `Show all ${list.length}`;
  $('cardList').replaceChildren(...(whole ? list : list.slice(0, 1)).map((x) => { const li = el('li'); li.append(body(x, showCard), el('p', 'small', formatName(x.format, x.gs1) + (app.saving() ? '' : ', not saved')), actions(x)); return li; }));
}
export function closeCard() { if (!state.session.length) return false; state.session = []; showCard(); return true; }

// ---------------------------------------------------------------- pictures and the screen
// Very large photos are opened at a reduced size (a 200-megapixel one would need over a gigabyte of memory), and drawings
// (SVG) by drawing them. An <img> runs no scripts and loads nothing else.
const MOST = 24e6;
async function openPicture(f) {
  const image = new Image(), url = URL.createObjectURL(f);
  try {
    const opened = await new Promise((r) => { image.onload = () => r(true); image.onerror = () => r(false); image.src = url; });
    const w = image.naturalWidth || 1, h = image.naturalHeight || 1, drawing = /svg/.test(f.type);
    if (!opened || (!drawing && w * h <= MOST)) return await createImageBitmap(f);
    const k = drawing ? 1600 / Math.max(w, h) : Math.sqrt(MOST / (w * h)), c = el('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'medium'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(image, 0, 0, c.width, c.height);
    const b = await createImageBitmap(c); c.width = c.height = 0; return b;
  } finally { URL.revokeObjectURL(url); image.src = ''; }
}
// One after the other: a picture pasted while another is still being read waits, so that their messages do not mix.
let queue = Promise.resolve(0);
export function scanPictures(files) { queue = queue.then(() => readPictures(files)).catch(() => 0); return queue; }
async function readPictures(files) {
  if (state.failed) { toast('The scanner could not start on this device.'); return 0; }
  let count = 0, shown = false; toast('Reading the picture…', null, null, 60000); // until the answer replaces it
  const seen = new Set(), show = (codes) => { for (const c of codes) { const k = c.format + '\n' + c.text; if (seen.has(k)) continue; seen.add(k); found(c, 'Photo'); count++; } };
  const arrange = () => { if (count && whole !== count > 1) { whole = count > 1; showCard(); } }; // all of them, if there are several
  const early = ({ codes }) => { show(codes); arrange(); if (!shown) buzz('scan'); shown = true; toast(`${count} ${count === 1 ? 'code' : 'codes'} found, looking for more…`, null, null, 60000); };
  for (const f of files) {
    try {
      seen.clear(); const bitmap = f instanceof ImageBitmap ? f : await openPicture(f), r = await ask({ type: 'photo', bitmap }, [bitmap], early);
      show(r.codes);
    } catch (e) { state.error = String(e.message || e); if (files.length === 1 && !count) { toast(state.failed ? 'The scanner could not start on this device.' : 'That file is not a picture Barquill can open. Try a JPG or PNG.'); return 0; } }
  }
  if (count && !shown) buzz('scan'); arrange();
  toast(count ? `${count} ${count === 1 ? 'code' : 'codes'} found` : 'No code found. Try a closer or sharper picture.');
  return count;
}
async function scanScreen() {
  let stream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: 'monitor' }, audio: false });
    const v = el('video'); v.muted = true; v.srcObject = stream; await v.play(); await new Promise((r) => setTimeout(r, 500));
    const bitmap = await createImageBitmap(v); stream.getTracks().forEach((t) => t.stop()); await scanPictures([bitmap]);
  } catch (e) { if (stream) stream.getTracks().forEach((t) => t.stop()); if (e.name !== 'NotAllowedError' && !(e.name === 'AbortError' && /firefox/i.test(navigator.userAgent))) toast('The screen could not be read. Take a screenshot and paste it here instead.'); }
}
async function pasteButton() {
  try {
    const files = []; for (const i of await navigator.clipboard.read()) { const type = i.types.find((t) => t.startsWith('image/')); if (type) files.push(await i.getType(type)); }
    if (files.length) await scanPictures(files); else toast('There is no picture to paste. Copy one first.');
  } catch { toast(`Press ${$('pasteKey').textContent} to paste the picture.`); }
}

export function setUp(shared) {
  app = shared;
  $('torch').onclick = toggleTorch; $('zoom').oninput = zoomTo; $('start').onclick = () => { if (computer) state.webcam = true; state.wanted = true; startCamera(); };
  $('cam').onchange = () => { const c = state.cameraInfo.find((x) => x.deviceId === $('cam').value); if (c) save('bq-camera', c.label); startCamera($('cam').value); };
  $('photo').onclick = $('openPicture').onclick = () => $('file').click();
  $('file').onchange = async () => { const files = [...$('file').files]; $('file').value = ''; if (files.length) await scanPictures(files); };
  $('webcam').onclick = () => { state.webcam = true; enter(); }; $('stopWebcam').onclick = stopWebcam; $('stopWebcam').hidden = !computer; $('paste').onclick = pasteButton; $('screen').onclick = scanScreen; $('screen').hidden = !(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia);
  if (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)) $('pasteKey').textContent = '⌘V';
  // Escape closes the card first, then turns off the webcam.
  document.addEventListener('keydown', (e) => { if (e.key !== 'Escape' || e.defaultPrevented || $('scan').hidden || document.querySelector('dialog[open]')) return; if (closeCard()) e.preventDefault(); else if (computer && !$('stopWebcam').hidden && $('desk').hidden && !state.failed) { e.preventDefault(); stopWebcam(); } });
  $('cardList').addEventListener('click', (e) => { if (ignored(e)) { e.stopPropagation(); e.preventDefault(); } }, true);
  $('cardClose').onclick = closeCard; $('cardMore').onclick = () => { whole = !whole; showCard(); };
  if (native) { window.__cameraChanged = () => { if (state.wanted) cameraChanged(); }; nativeGestures(); } else document.addEventListener('visibilitychange', () => { if (!state.wanted) return; if (document.hidden) { starting++; stopCamera(); } else if (state.engine) startCamera(); });
}
export function report() {
  const s = [...state.ms].sort((a, b) => a - b), v = state.native;
  return [`Barquill ${__APP_VERSION__} (build ${__BUILD__})`, `Device: ${host ? host.device() : navigator.userAgent}`, `Browser engine: ${(navigator.userAgent.match(/Chrome\/[\d.]+/) || [''])[0]}`,
    ...(v ? [`Camera: ${v.state}; ${v.info}`, `Startup: first picture ${v.firstPicture} ms, ready to read ${state.readyAfter} ms`] : [`Cameras: ${(state.cameraInfo || []).map((c) => c.label).join(' | ') || 'not used'}`]),
    `Picture: ${state.size ? state.size.join('×') : 'none'}, ${state.frames ? (state.frames / ((performance.now() - state.since) / 1000)).toFixed(1) : 0} looks/s, ${s.length ? Math.round(s[s.length >> 1]) : 0} ms each`, `Last error: ${state.error || 'none'}`,
    `Saved codes: ${app.history.items.length}${app.history.problem ? `; storage problem: ${app.history.problem}` : ''}`].join('\n'); // never any contents
}
