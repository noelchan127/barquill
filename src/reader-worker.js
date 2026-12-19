// Reads and makes codes off the main thread. The engine (zxing-cpp, WebAssembly) is passed in, so nothing is ever downloaded.
import { prepareZXingModule, readBarcodes, writeBarcode } from 'zxing-wasm/full';
import { barsAgree, pdfAgrees } from './verify.js';

const LIVE = { tryHarder: true, tryRotate: true, tryInvert: true, tryDownscale: true, minLineCount: 4, maxNumberOfSymbols: 12 };
const PHOTO = { ...LIVE, maxNumberOfSymbols: 60 };

let canvas, ctx;
function pixels(bitmap, crop, maxSide) {
  const c = crop || { x: 0, y: 0, w: bitmap.width, h: bitmap.height };
  const k = Math.min(1, maxSide / Math.max(c.w, c.h));
  const w = Math.max(1, Math.round(c.w * k)), h = Math.max(1, Math.round(c.h * k));
  if (!canvas) { canvas = new OffscreenCanvas(w, h); ctx = canvas.getContext('2d', { willReadFrequently: true }); }
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); // transparent images would otherwise read as black
  ctx.drawImage(bitmap, c.x, c.y, c.w, c.h, 0, 0, w, h);
  return { image: ctx.getImageData(0, 0, w, h), toSource: (p) => ({ x: p.x / k + c.x, y: p.y / k + c.y }) };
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

// A code that has passed twice is already in the list, so while it stays in view it need not be compared again.
const passed = new Map();
function checkOnce(image, corners, r, live) {
  const key = r.format + '\n' + r.text, now = performance.now(), seen = passed.get(key);
  if (live && seen && seen.times >= 2 && now - seen.at < 30000) return 'yes';
  const result = /PDF417/.test(r.format) ? pdfAgrees(r.extra) : barsAgree(image, corners, r.format, r.text, r.isInverted);
  if (live && result === 'yes') { if (passed.size > 200) passed.clear(); passed.set(key, { times: seen && now - seen.at < 30000 ? seen.times + 1 : 1, at: now }); }
  return result;
}

async function read(bitmap, crop, maxSide, options) {
  const live = options === LIVE;
  const t = performance.now();
  const { image, toSource } = bitmap.data ? upright(bitmap, crop) : pixels(bitmap, crop, maxSide);
  const found = await readBarcodes(image, options);
  return {
    ms: performance.now() - t,
    codes: found.filter((r) => r.isValid).map((r) => { const corners = [r.position.topLeft, r.position.topRight, r.position.bottomRight, r.position.bottomLeft]; return { r, corners, checked: checkOnce(image, corners, r, live) }; })
      .filter((c) => c.checked !== 'no').map(({ r, corners, checked }) => ({
      checked, text: r.text, format: r.format, symbology: r.symbology, contentType: r.contentType, ecLevel: r.ecLevel,
      corners: corners.map(toSource),
    })),
  };
}

self.onmessage = async ({ data }) => {
  const { id, type } = data;
  try {
    if (type === 'init') {
      await prepareZXingModule({ overrides: { wasmBinary: data.wasm }, fireImmediately: true });
      self.postMessage({ id, ok: true });
    } else if (type === 'live') {
      const r = await read(data.bitmap, data.crop, 1600, LIVE);
      self.postMessage({ id, ok: true, ...r });
    } else if (type === 'photo') {
      // Whole photo first; big photos are tried at full size too, because small codes vanish when shrunk.
      let r = await read(data.bitmap, null, 2000, PHOTO);
      const big = Math.max(data.bitmap.width, data.bitmap.height);
      if (big > 2000) {
        const full = await read(data.bitmap, null, 8000, PHOTO);
        const seen = new Set(r.codes.map((c) => c.format + '\n' + c.text));
        r = { ms: r.ms + full.ms, codes: r.codes.concat(full.codes.filter((c) => !seen.has(c.format + '\n' + c.text))) };
      }
      // A photo gives no second look, so a damaged PDF417 is read again at other sizes; without a match it is marked as unsure.
      if (r.codes.some((c) => c.format.includes('PDF417') && c.checked !== 'yes')) {
        const again = new Set();
        for (const side of [1500, 2600]) (await read(data.bitmap, null, Math.min(side, big * 0.85), PHOTO)).codes.forEach((c) => again.add(c.text));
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
      const { image } = pixels(data.bitmap, null, 4000), found = await readBarcodes(image, PHOTO);
      self.postMessage({ id, ok: true, codes: found.filter((r) => r.isValid).map((r) => ({ text: r.text, format: r.format, unused: (() => { try { return JSON.parse(r.extra || '{}').UEC; } catch { return undefined; } })() })) });
    }
  } catch (e) {
    self.postMessage({ id, ok: false, error: String((e && e.message) || e) });
  } finally {
    if (data.bitmap && data.bitmap.close) data.bitmap.close();
  }
};
