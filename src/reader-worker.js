// Reads and makes codes off the main thread. The engine (zxing-cpp, WebAssembly) is passed in, so nothing is ever downloaded.
import { prepareZXingModule, readBarcodes, writeBarcode } from 'zxing-wasm/full';
import { FLAT, LIVE, PHOTO, codesIn } from './looks.js';
import { barAngles, straightened } from './straighten.js';
import { isBars } from './confirm.js';

// Brightness only, weighed as the engine does: the checks look at one channel, in which red on white or black on blue is blank.
function grey(image) {
  const p = new Uint32Array(image.data.buffer);
  for (let i = 0; i < p.length; i++) { const v = p[i]; p[i] = 0xff000000 | (((306 * (v & 255) + 601 * ((v >>> 8) & 255) + 117 * ((v >>> 16) & 255) + 512) >>> 10) * 0x010101); }
  return image;
}

let canvas, ctx;
// grow: how many times larger it may be made, for tiny codes
function pixels(bitmap, crop, maxSide, grow = 1) {
  const c = crop || { x: 0, y: 0, w: bitmap.width, h: bitmap.height };
  const k = Math.min(grow, maxSide / Math.max(c.w, c.h));
  const w = Math.max(1, Math.round(c.w * k)), h = Math.max(1, Math.round(c.h * k));
  if (!canvas) { canvas = new OffscreenCanvas(w, h); ctx = canvas.getContext('2d', { willReadFrequently: true }); }
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); // transparent images would otherwise read as black
  ctx.imageSmoothingEnabled = true; ctx.drawImage(bitmap, c.x, c.y, c.w, c.h, 0, 0, w, h);
  return { image: grey(ctx.getImageData(0, 0, w, h)), toSource: (p) => ({ x: p.x / k + c.x, y: p.y / k + c.y }) };
}

// A camera picture from the Android shell: brightness only, in the sensor's orientation. Turns the wanted part upright.
function upright({ data, w, h, rotation }, c) {
  const X = Math.max(0, Math.round(c.x)), Y = Math.max(0, Math.round(c.y));
  const side = rotation % 180 === 90, W = Math.min(Math.round(c.w), (side ? h : w) - X), H = Math.min(Math.round(c.h), (side ? w : h) - Y);
  const out = new Uint32Array(W * H);
  // Step through the source for one pixel right and one pixel down in the upright picture.
  const [start, right, down] = { 0: [0, 1, w], 90: [(h - 1) * w, -w, 1], 180: [w * h - 1, -1, -w], 270: [w - 1, w, -1] }[rotation];
  for (let y = 0, o = 0; y < H; y++) for (let x = 0, s = start + X * right + (Y + y) * down; x < W; x++, s += right) out[o++] = 0xff000000 | (data[s] * 0x010101);
  return { image: new ImageData(new Uint8ClampedArray(out.buffer), W, H), toSource: (p) => ({ x: p.x + X, y: p.y + Y }) };
}

// way: 'all' looks upright and sideways, 'flat' upright only, 'straight' first turns the picture so that its bars are upright.
async function read(bitmap, crop, maxSide, way, live) {
  const t = performance.now(), got = bitmap.data ? upright(bitmap, crop) : pixels(bitmap, crop, maxSide);
  if (way !== 'straight') { const codes = await codesIn(got.image, got.toSource, live ? (way === 'flat' ? FLAT : LIVE) : PHOTO, live); return { ms: performance.now() - t, codes }; }
  const codes = [];
  for (const a of barAngles(got.image, live ? 1 : 3)) {
    if (!live && Math.min(Math.abs(a), 90 - Math.abs(a)) < 3) continue; // already read that way
    const turn = straightened(got.image, a); codes.push(...await codesIn(turn.image, (p) => got.toSource(turn.toSource(p)), live ? FLAT : { ...PHOTO, tryRotate: false }, live));
  }
  return { ms: performance.now() - t, codes };
}
self.onmessage = async ({ data }) => {
  const { id, type } = data;
  try {
    if (type === 'init') {
      await prepareZXingModule({ overrides: { wasmBinary: data.wasm }, fireImmediately: true });
      self.postMessage({ id, ok: true });
    } else if (type === 'live') {
      const r = await read(data.bitmap, data.crop, 1600, data.way || 'all', true);
      self.postMessage({ id, ok: true, ...r });
    } else if (type === 'photo') {
      // Whole photo first; big photos are tried at full size too, because small codes vanish when shrunk.
      const r = { ms: 0, codes: [] };
      const add = (more) => { r.ms += more.ms; for (const c of more.codes) { const old = r.codes.find((x) => x.format === c.format && x.text === c.text); if (!old) r.codes.push(c); else if (c.checked === 'yes') old.checked = 'yes'; } };
      add(await read(data.bitmap, null, 2000)); // the same code twice in one picture counts once
      // The other passes take most of the time, so what is certain already is shown meanwhile.
      const early = r.codes.filter((c) => (!c.format.includes('PDF417') && c.checked !== 'doubtful') || c.checked === 'yes'); if (early.length) self.postMessage({ id, ok: true, part: true, codes: early });
      const big = Math.max(data.bitmap.width, data.bitmap.height);
      if (big > 2000) {
        add(await read(data.bitmap, null, 6000));
      }
      add(await read(data.bitmap, null, 2600, 'straight'));
      // Nothing yet: a tiny code, in a small picture or on a screen, may still be read when the picture is enlarged.
      const times = Math.min(3, 4000 / big), enlarged = !r.codes.length && times >= 1.5;
      if (enlarged) {
        const t = performance.now(), got = pixels(data.bitmap, null, 4000, times);
        add({ codes: await codesIn(got.image, got.toSource, { ...PHOTO, minLineCount: Math.round(PHOTO.minLineCount * times) }, false), ms: performance.now() - t });
      }
      for (const c of r.codes) if (c.checked === 'doubtful' || (enlarged && c.checked !== 'yes' && isBars(c.format))) c.unsure = true;
      // A photo gives no second look, so a damaged PDF417 is read again at other sizes; without a match it is marked as unsure.
      if (r.codes.some((c) => c.format.includes('PDF417') && c.checked !== 'yes')) {
        const again = new Set();
        for (const side of new Set([1500, 2600].map((s) => Math.min(s, big * 0.85)))) (await read(data.bitmap, null, side)).codes.forEach((c) => again.add(c.text));
        r.codes.forEach((c) => { if (c.format.includes('PDF417') && c.checked !== 'yes' && !again.has(c.text)) c.unsure = true; });
      }
      self.postMessage({ id, ok: true, ...r });
    } else if (type === 'make') {
      // One grid per set of options, so the page can pick the strongest error correction that costs no extra size.
      const made = [];
      for (const options of data.options) {
        const r = await writeBarcode(data.text, { format: data.format, options, addQuietZones: false, scale: 1 });
        made.push(r.error || !r.symbol || !r.symbol.width ? { error: r.error || 'nothing made' } : { w: r.symbol.width, h: r.symbol.height, data: r.symbol.data.slice(0, r.symbol.width * r.symbol.height) });
      }
      self.postMessage({ id, ok: true, made });
    } else if (type === 'check') {
      const { image } = pixels(data.bitmap, null, 4000), found = (await readBarcodes(image, { ...PHOTO, textMode: data.gs1 ? 'HRI' : 'Plain' })).filter((r) => !data.gs1 || r.contentType === 'GS1');
      self.postMessage({ id, ok: true, codes: found.filter((r) => r.isValid).map((r) => ({ text: r.text, format: r.format, unused: (() => { try { return JSON.parse(r.extra || '{}').UEC; } catch { return undefined; } })() })) });
    }
  } catch (e) {
    self.postMessage({ id, ok: false, error: String((e && e.message) || e), broken: type !== 'init' && e instanceof WebAssembly.RuntimeError });
  } finally {
    if (type === 'photo' && canvas) canvas.width = canvas.height = 1; // a large photo's copy takes up to 96 MB
    if (data.bitmap && data.bitmap.close) data.bitmap.close();
  }
};
