// The drawings must match an independent barcode maker (zint, inside zxing-wasm's writer).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { prepareZXingModule, writeBarcode } from 'zxing-wasm/writer';
import { FNC1, drawings, STEP } from '../src/bars.js';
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
