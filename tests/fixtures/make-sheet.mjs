// Makes the printable test sheet (tests/fixtures/test-sheet.png) and the list of what it holds.
// Usage: node tests/fixtures/make-sheet.mjs <chrome>
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { prepareZXingModule, writeBarcode } from 'zxing-wasm/writer';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright-core');
prepareZXingModule({ overrides: { wasmBinary: fs.readFileSync('node_modules/zxing-wasm/dist/writer/zxing_writer.wasm').buffer } });

const long = 'SAMPLE TEXT (dense QR): The quick brown fox jumps over the lazy dog. Pack my box with five dozen jugs. 0123456789. The quick brown fox jumps over the lazy dog. Pack my box with five dozen jugs. END OF SAMPLE';
export const CODES = [
  ['QR code', 'QRCode', 'https://example.com/barquill-test', 'ecLevel=M', 190], ['QR code, dense', 'QRCode', long, 'ecLevel=H', 190], ['QR code, tiny', 'QRCode', 'Tiny QR 12345', 'ecLevel=M', 64],
  ['Data Matrix', 'DataMatrix', 'DM-2026-000123', '', 130], ['Aztec', 'Aztec', 'AZTEC TICKET 98765', '', 130], ['Micro QR', 'MicroQRCode', 'MQR 123', '', 90],
  ['PDF417', 'PDF417', 'PDF417 sample: licence and boarding pass style', '', 300], ['EAN-13 (shop)', 'EAN13', '9300000000019', '', 230], ['UPC-A (shop)', 'UPCA', '012345678905', '', 230],
  ['EAN-8 (small items)', 'EAN8', '96385074', '', 160], ['Code 128 (parcels, labels)', 'Code128', 'BARQUILL-128', '', 300], ['Code 39 (industrial)', 'Code39', 'PART-39', '', 300],
  ['ITF (cartons)', 'ITF', '12345678901231', '', 280], ['Codabar (libraries)', 'Codabar', 'A123456B', '', 260],
];
let cells = '';
const list = [];
for (const [title, format, text, options, width] of CODES) {
  const r = await writeBarcode(text, { format, options, addQuietZones: true });
  if (r.error || !r.svg) { console.error('FAILED', title, r.error); process.exitCode = 1; continue; }
  list.push({ title, format, text });
  const linear = !/QR|Matrix|Aztec|PDF/.test(format);
  // The writer gives a width and height but no viewBox, so add one to be able to scale it.
  const [, w, h] = r.svg.match(/<svg[^>]*?width="([\d.]+)"[^>]*?height="([\d.]+)"/);
  const svg = r.svg.replace(/<\?xml[^>]*>|<!DOCTYPE[^>]*>/g, '').replace('<svg ', `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" style="width:${width}px;height:${linear ? 80 : Math.round((width * h) / w)}px" `);
  cells += `<figure><div>${svg}</div><figcaption>${title}</figcaption></figure>`;
}
const b = await chromium.launch({ executablePath: process.argv[2] });
const p = await b.newPage({ viewport: { width: 1120, height: 900 }, deviceScaleFactor: 2 });
await p.setContent(`<style>body{margin:0;padding:28px;background:#fff;font:15px system-ui,sans-serif;color:#222}h1{font-size:20px;margin:0 0 18px}section{display:grid;grid-template-columns:repeat(3,1fr);gap:26px 20px}figure{margin:0;display:grid;justify-items:center;align-content:end;gap:6px}figure div{display:grid;place-items:center}</style><h1>Barquill test sheet: 14 codes</h1><section>${cells}</section>`);
await p.screenshot({ path: 'tests/fixtures/test-sheet.png', fullPage: true });
await b.close();
fs.writeFileSync('tests/fixtures/test-sheet.json', JSON.stringify(list, null, 1));
console.log(list.length, 'codes');
