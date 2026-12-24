// The drawings must match an independent barcode maker (zint, inside zxing-wasm's writer).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { prepareZXingModule, writeBarcode } from 'zxing-wasm/writer';
import { FNC1, drawings, STEP } from '../src/bars.js';
import { barsAgree } from '../src/verify.js';
prepareZXingModule({ overrides: { wasmBinary: fs.readFileSync('node_modules/zxing-wasm/dist/writer/zxing_writer.wasm').buffer } });
export async function made(format, text) {
  const r = await writeBarcode(text, { format, addQuietZones: false, scale: 1 }); if (r.error) throw new Error(r.error);
  const { data, width, height } = r.symbol, y = Math.floor(height / 3) * width; let s = '';
  for (let x = 0; x < width; x++) s += data[y + x] < 128 ? '1' : '0';
  return s.replace(/^0+|0+$/g, '');
}
const runs = (s) => s.match(/1+|0+/g).map((x) => x.length);
const same = (a, b) => { const x = runs(a), y = runs(b), sx = x.reduce((p, q) => p + q), sy = y.reduce((p, q) => p + q); return x.length === y.length && x.every((v, i) => Math.abs(v / sx - y[i] / sy) < 0.35 / (sy / Math.min(...y))); };
const CASES = [['EAN13', '9314807081096'], ['EAN8', '96385074'], ['UPCA', '012345678905'], ['UPCE', '01234565'], ['Code39', 'PART-39 $/+%.'], ['Code39', 'ABCDEFGHIJKLM'], ['Code39', 'NOPQRSTUVWXYZ0123456789'], ['Codabar', 'A0123456789-$:/.+B'], ['Codabar', 'C40156D'], ['ITF', '12345678901231'], ['ITF', '0987654321'],
  ['Code93', 'CODE 93-TEST $/+%.'], ['Code93', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'], ['Code128', 'BARQUILL-128'], ['Code128', 'abc XYZ~{}'], ['Code128', '1234567890'], ['Code128', '12345'], ['Code128', 'AB123456CD'], ['Code128', 'SN0012345'], ['Code128', '99ABCD1234']];
for (const [format, text] of CASES) test(`${format} ${text}`, async () => { const m = await made(format, text), d = drawings(format, text); assert.ok(d.some((x) => same(m, x)), `${m}\n${d.map((x) => x.length / STEP)}`); });

// UPC-E comes back from the engine in long form
for (const short of ['01234505', '01234514', '01234523', '01234531', '01234543', '01234558', '04252614']) test(`UPC-E long form ${short}`, () => {
  const d = short.slice(1, 7), long = d[5] < 3 ? d.slice(0, 2) + d[5] + '0000' + d.slice(2, 5) : d[5] === '3' ? d.slice(0, 3) + '00000' + d.slice(3, 5) : d[5] === '4' ? d.slice(0, 4) + '00000' + d[4] : d.slice(0, 5) + '0000' + d[5];
  assert.equal(drawings('UPCE', '00' + long + short[7])[0], drawings('UPCE', short)[0]);
});
// GS1-128: FNC1 first and after each part of open length, without the brackets shown to people
for (const [shown, held] of [['(01)09501101530003', '010950110153000 3'], ['(01)09501101530003(17)271231(10)ABC123', '010950110153000317271231 10ABC123'], ['(00)393123450000000013', '00393123450000000013'], ['(10)1234(21)56789', '101234|2156789'], ['(21)AB12(17)271231', '21AB12|17271231'], ['(17)271210(37)8(3103)361255', '17271210378|3103361255']]) test(`GS1-128 ${shown}`, async () => {
  const r = await writeBarcode(shown, { format: 'Code128', options: 'gs1', addQuietZones: false, scale: 1 }), { data, width, height } = r.symbol, y = Math.floor(height / 3) * width; let s = ''; for (let x = 0; x < width; x++) s += data[y + x] < 128 ? '1' : '0';
  const m = s.replace(/^0+|0+$/g, ''); assert.ok(drawings('Code128', FNC1 + held.replaceAll(' ', '').replaceAll('|', FNC1)).some((d) => same(m, d)));
});
// Code 128 as other makers write it, as sign numbers without the check: BWIPP, then JsBarcode. | is FNC1.
const C128 = [...fs.readFileSync(new URL('../src/bars.js', import.meta.url), 'utf8').match(/C128 = '(\d+)'/)[1].matchAll(/.{6}/g)].map(([w]) => [...w].map((n, k) => (k % 2 ? '0' : '1').repeat(n)).join(''));
const thin = (d) => d.split('').filter((_, i) => i % STEP === 0).join('');
const numbers = (d) => { const out = [], t = thin(d); for (let i = 0; i + 13 < t.length; i += 11) out.push(C128.indexOf(t.slice(i, i + 11))); return out.slice(0, -1); };
const drawn = (held) => drawings('Code128', held.replaceAll('|', FNC1)).map(numbers);
for (const [held, ...ways] of [
  ['|01095011015300031012345|21987654321', '105 102 1 9 50 11 1 53 0 3 10 12 34 100 21 102 18 99 19 87 65 43 21', '105 102 1 9 50 11 1 53 0 3 10 12 34 101 21 102 18 99 19 87 65 43 21'],
  ['|21AB063344|3922064', '105 102 21 100 33 34 16 99 63 34 100 20 102 19 99 92 20 64'], ['0564661G51554', '105 5 64 66 100 17 39 21 99 15 54', '105 5 64 66 101 17 39 21 99 15 54'],
  ['ab\tc', '104 65 66 98 73 67'], ['ab\t\tc', '104 65 66 98 73 98 73 67'], ['a\tB1234\r', '104 65 101 73 34 99 12 34 101 77'], // a shift sign for one character, or a change of set
  ['WE3596872N631687055732', '104 55 37 19 99 59 68 72 100 46 99 63 16 87 5 57 32', '104 55 37 19 99 59 68 72 101 46 99 63 16 87 5 57 32'],
]) test(`Code 128 by other makers ${held}`, () => { const known = drawn(held).map((x) => x.join(' ')); for (const w of ways) assert.ok(known.includes(w), w); });

let seed = 9; const R = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const int = (a, b) => a + Math.floor(R() * (b - a + 1)), some = (n, from) => Array.from({ length: n }, () => from[int(0, from.length - 1)]).join('');
test('GS1-128 at random: always includes the way zint draws it', async () => {
  for (let i = 0; i < 300; i++) {
    const parts = [['10', some(int(1, 11), '0123456789')], ['21', some(int(1, 11), R() < 0.5 ? '0123456789' : '0123456789012345AB-')], ['17', '2712' + int(10, 28)], ['400', some(int(1, 9), '0123456789')]].sort(() => R() - 0.5).slice(0, int(1, 4));
    const shown = parts.map(([a, v]) => `(${a})${v}`).join(''), held = FNC1 + parts.map(([a, v], k) => a + v + (a !== '17' && k < parts.length - 1 ? FNC1 : '')).join('');
    const r = await writeBarcode(shown, { format: 'Code128', options: 'gs1', addQuietZones: false, scale: 1 }), y = Math.floor(r.symbol.height / 3) * r.symbol.width; let s = ''; for (let x = 0; x < r.symbol.width; x++) s += r.symbol.data[y + x] < 128 ? '1' : '0';
    assert.equal(thin(drawings('Code128', held)[0]), s.replace(/^0+|0+$/g, ''), shown); // the first one tried, too
  }
});
test('Code 128 with control characters: always includes the way zint draws it; GS1 may be in one set throughout', async () => {
  for (let i = 0; i < 300; i++) { const text = some(int(2, 12), ['abcdef0123456789\t\r', 'aBcD01234567\t\r\x1d-', 'ABCD0123456789\t'][i % 3]); assert.ok(drawings('Code128', text).map(thin).includes(await made('Code128', text)), JSON.stringify(text)); }
  const starts = new Set(drawn('|0109501101530003').map((x) => x[0])); assert.deepEqual([...starts].sort(), [103, 104, 105]);
});
test('Code 128: every drawing says exactly the text', () => {
  const says = ([first, ...rest]) => { let set = 'ABC'[first - 103], out = ''; let once = ''; for (const v of rest) if (v === 102) out += FNC1; else if (v === 98 && set !== 'C') once = set === 'A' ? 'B' : 'A'; else if (once) { out += String.fromCharCode(once === 'A' && v > 63 ? v - 64 : v + 32); once = ''; } else if (set === 'C' ? v > 99 : v > 98) set = { 99: 'C', 100: 'B', 101: 'A' }[v]; else out += set === 'C' ? String(v).padStart(2, '0') : String.fromCharCode(set === 'A' && v > 63 ? v - 64 : v + 32); return out; };
  for (let i = 0; i < 1500; i++) { const text = some(int(1, 16), ['0123456789', '0123456789AB' + FNC1, '01234567aZ \t\x00_`~' + FNC1][i % 3]), all = drawn(text); assert.ok(all.length, JSON.stringify(text)); for (const d of all) assert.equal(says(d), text, d.join(' ')); }
});
test('Code 128 with glare across the middle is still borne out by the rest, in whatever way it is drawn', () => {
  const text = '12345678901234'; let tried = 0;
  for (const d of drawings('Code128', text)) for (const glare of [false, true]) {
    const bits = thin(d), px = 3, W = bits.length * px + 80, H = 120, data = new Uint8ClampedArray(W * H * 4).fill(240);
    for (let y = 20; y < 100; y++) for (let x = 40; x < W - 40; x++) if (bits[Math.floor((x - 40) / px)] === '1' && !(glare && y >= 52 && y < 68 && x > W / 2)) { const o = (y * W + x) * 4; data[o] = data[o + 1] = data[o + 2] = 25; }
    const c = [{ x: 40, y: 20 }, { x: W - 40, y: 20 }, { x: W - 40, y: 100 }, { x: 40, y: 100 }]; assert.equal(barsAgree({ data, width: W, height: H }, c, 'Code128', text), 'yes', `${bits.length} wide, glare ${glare}`); tried++;
    assert.equal(barsAgree({ data, width: W, height: H }, c, 'Code128', '12345678901235'), 'doubtful');
  }
  assert.ok(tried >= 6);
});
