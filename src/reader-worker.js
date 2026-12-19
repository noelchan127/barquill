// Reads codes off the main thread. The engine (zxing-cpp, WebAssembly) is passed in, so nothing is ever downloaded.
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';

const LIVE = { tryHarder: true, tryRotate: true, tryInvert: true, tryDownscale: true, maxNumberOfSymbols: 12 };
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

async function read(bitmap, crop, maxSide, options) {
  const t = performance.now();
  const { image, toSource } = pixels(bitmap, crop, maxSide);
  const found = await readBarcodes(image, options);
  return {
    ms: performance.now() - t,
    codes: found.filter((r) => r.isValid).map((r) => ({
      text: r.text, format: r.format, symbology: r.symbology, contentType: r.contentType, ecLevel: r.ecLevel,
      corners: [r.position.topLeft, r.position.topRight, r.position.bottomRight, r.position.bottomLeft].map(toSource),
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
      // A photo gives no second look, so read PDF417 again at other sizes; without a match it is marked as unsure.
      if (r.codes.some((c) => c.format.includes('PDF417'))) {
        const again = new Set();
        for (const side of [1500, 2600]) (await read(data.bitmap, null, Math.min(side, big * 0.85), PHOTO)).codes.forEach((c) => again.add(c.text));
        r.codes.forEach((c) => { if (c.format.includes('PDF417') && !again.has(c.text)) c.unsure = true; });
      }
      self.postMessage({ id, ok: true, ...r });
    }
  } catch (e) {
    self.postMessage({ id, ok: false, error: String((e && e.message) || e) });
  } finally {
    if (data.bitmap) data.bitmap.close();
  }
};
