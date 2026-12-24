// Tilted codes are read, part of a barcode is never taken for a whole one, and Code 39 is read as printed.
import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import { prepareZXingModule, writeBarcode } from 'zxing-wasm/full';
import { FLAT, LIVE, codesIn } from '../src/looks.js';
import { barAngles, straightened, turned } from '../src/straighten.js';

await prepareZXingModule({ overrides: { wasmBinary: fs.readFileSync('node_modules/zxing-wasm/dist/full/zxing_full.wasm') }, fireImmediately: true });
let seed = 5; const R = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const digits = (n) => Array.from({ length: n }, () => Math.floor(R() * 10)).join(''), withCheck = (d) => d + ((10 - ([...d].reverse().reduce((s, x, i) => s + x * (i % 2 ? 1 : 3), 0) % 10)) % 10);

// A code drawn at any angle, with blur and noise.
async function picture(text, format, px, deg, tall, blur = 1, W = 720, options = '') {
  const s = (await writeBarcode(text, { format, options, addQuietZones: false, scale: 1 })).symbol, flat = tall > 0, gw = s.width, gh = flat ? tall : s.height, c = Math.cos(deg * Math.PI / 180), n = Math.sin(deg * Math.PI / 180); let g = new Float32Array(W * W).fill(205);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const X0 = x - W / 2, Y0 = y - W / 2; if (Math.abs((X0 * c + Y0 * n) / px) > gw / 2 + 10 || Math.abs((-X0 * n + Y0 * c) / px) > gh / 2 + 5) continue; let v = 0;
    for (const [ox, oy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) { const X = X0 + ox, Y = Y0 + oy, a = Math.floor((X * c + Y * n) / px + gw / 2), b = Math.floor((-X * n + Y * c) / px + gh / 2); v += a >= 0 && a < gw && b >= 0 && b < gh && s.data[(flat ? Math.floor(s.height * 0.4) : b) * gw + a] < 128 ? 45 : 205; }
    g[y * W + x] = v / 4;
  }
  for (let k = 0; k < blur; k++) { const o = g.slice(); for (let y = 1; y < W - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; o[i] = (g[i] * 4 + (g[i - 1] + g[i + 1] + g[i - W] + g[i + W]) * 2 + g[i - W - 1] + g[i - W + 1] + g[i + W - 1] + g[i + W + 1]) / 16; } g = o; }
  const data = new Uint8ClampedArray(W * W * 4).fill(255); for (let i = 0; i < W * W; i++) data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = g[i] + R() * 14 - 7;
  return { data, width: W, height: W };
}
const same = (p) => p;
async function look(image) { // as the live camera does: as it is, then straightened
  const out = await codesIn(image, same, LIVE, false); for (const a of barAngles(image)) { const t = straightened(image, a); out.push(...await codesIn(t.image, t.toSource, FLAT, false)); } return out;
}

test('tilted barcodes and PDF417 are read, and outlined where they are', async () => {
  for (const [text, format, px, tall] of [['9314807081096', 'EAN13', 3, 30], ['BQ-2026-0042', 'Code128', 2.5, 30], ['19314807081093', 'ITF', 2.6, 40], ['sample card', 'PDF417', 3, 0]]) for (const deg of [0, 15, 45, 75, 90, 130, 180, 250]) {
    const hit = (await look(await picture(text, format, px, deg, tall))).find((c) => c.text === text); assert.ok(hit, `${format} at ${deg}`);
    const mid = hit.corners.reduce((s, p) => ({ x: s.x + p.x / 4, y: s.y + p.y / 4 }), { x: 0, y: 0 }); assert.ok(Math.hypot(mid.x - 360, mid.y - 360) < 40, `${format} at ${deg}: outline at ${mid.x | 0},${mid.y | 0}`);
  }
});
test('no wrong reads from blurred, tilted barcodes', async () => {
  const wrong = []; let right = 0;
  for (let i = 0; i < 240; i++) {
    const [format, text] = [['EAN13', withCheck(digits(12))], ['ITF', withCheck(digits(13))], ['Code128', 'LOT' + digits(5)], ['Code39', 'P' + digits(5)]][i % 4];
    const got = await look(await picture(text, format, 1.4 + R() * 1.6, R() * 360, 25 + Math.floor(R() * 35), Math.floor(R() * 4), 560)); if (got.some((c) => c.text === text)) right++;
    wrong.push(...got.filter((c) => c.text !== text).map((c) => `${c.format} ${c.text} was ${text}`));
  }
  assert.deepEqual(wrong, []); assert.ok(right > 110, `${right} of 240 read`);
});
test('Code 39 is read as printed', async () => { for (const text of ['P79802', 'PART+A1', '50%OFF']) assert.deepEqual((await look(await picture(text, 'Code39', 2.5, 0, 40))).map((c) => c.text).filter((t, i, a) => a.indexOf(t) === i), [text]); });
test('sharp barcodes are read however large they are in the picture', async () => {
  for (const [text, format, bars] of [['9300000000019', 'EAN13', 95], ['96385074', 'EAN8', 67], ['BQ-42', 'Code128', 90], ['PART-39', 'Code39', 144], ['A123456B', 'Codabar', 90], ['19300000000016', 'ITF', 135]]) for (const px of [3, 4.6, 6.1, 8, 11]) {
    if (px * bars > 1300) continue; const got = await codesIn(await picture(text, format, px, 0, 40, 0, Math.ceil(px * bars) + 160), same, LIVE, false); assert.ok(got.some((c) => c.text === text && c.checked === 'yes'), `${format} at ${px} pixels a bar`);
  }
});
test('pictures without bars give nothing to straighten', () => { const d = new Uint8ClampedArray(400 * 400 * 4).fill(200); assert.deepEqual(barAngles({ data: d, width: 400, height: 400 }), []); });
test('GS1 barcodes are checked against the picture like any other', async () => {
  for (const text of ['(01)09501101530003(17)271231(10)ABC123', '(00)393123450000000013', '(10)AB12(21)77', '(01)09501101530003(10)12345(21)987654321']) { const got = (await codesIn(await picture(text, 'Code128', 2.5, 0, 60, 1, 960, 'gs1'), same, LIVE, false)).find((c) => c.format === 'Code128'); assert.deepEqual([got?.text, got?.contentType, got?.checked], [text, 'GS1', 'yes']); }
});
test('the direction of the bars is found exactly, also in a sharp picture, and small tilted barcodes are read', async () => {
  let read = 0, most = 0; const tilts = [7, 16, 24, 29, 41, 46, 58, 64, 73, 82];
  for (const deg of tilts) { const text = withCheck(digits(7)), image = await picture(text, 'EAN8', 2, deg, 50, 0), [a] = barAngles(image); most = Math.max(most, Math.abs(a - deg)); if ((await look(image)).some((c) => c.text === text)) read++; }
  assert.ok(most < 1, `off by ${most}`); assert.ok(read >= 9, `${read} of ${tilts.length} read`);
});
