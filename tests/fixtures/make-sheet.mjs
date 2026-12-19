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
// Everyday QR codes. All made up: example.com, numbers reserved for fiction, networks that do not exist.
const q = (title, text) => [title, 'QRCode', text, 'ecLevel=M', 210];
const EVERYDAY = [
  q('1. Wi-Fi with password', 'WIFI:T:WPA;S:Barquill Test Wi-Fi;P:not-a-real-password;;'), q('2. Open Wi-Fi', 'WIFI:T:nopass;S:Barquill Test Cafe;;'),
  q('3. Contact card', 'BEGIN:VCARD\r\nVERSION:3.0\r\nN:Sample;Alex;;;\r\nFN:Alex Sample\r\nORG:Example Pty Ltd\r\nTITLE:Engineer\r\nTEL;TYPE=CELL:+61 491 570 156\r\nEMAIL:alex@example.com\r\nURL:https://example.com\r\nADR;TYPE=WORK:;;1 Example St;Melbourne;VIC;3000;Australia\r\nEND:VCARD'),
  q('4. Contact, short form', 'MECARD:N:Sample,Robin;TEL:+61491570157;EMAIL:robin@example.com;;'),
  q('5. Calendar event', 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nSUMMARY:Barquill test meeting\r\nDTSTART;TZID=Australia/Melbourne:20270115T100000\r\nDTEND;TZID=Australia/Melbourne:20270115T113000\r\nLOCATION:Room 2\\, Level 1\r\nEND:VEVENT\r\nEND:VCALENDAR'),
  q('6. All-day event, 2 days', 'BEGIN:VEVENT\r\nSUMMARY:Barquill test trip\r\nDTSTART;VALUE=DATE:20270126\r\nDTEND;VALUE=DATE:20270128\r\nEND:VEVENT'),
  q('7. Email', 'mailto:hello@example.com?subject=Barquill%20test&body=This%20is%20only%20a%20test.'), q('8. Phone number', 'tel:+61491570156'), q('9. Text message', 'SMSTO:+61491570156:This is only a test.'),
  q('10. Location', 'geo:-37.8183,144.9671?q=Flinders+Street+Station'), q('11. Misleading link', 'http://www.example.com@example.org/login'), q('12. Two-step login code', 'otpauth://totp/Example:alex@example.com?secret=JBSWY3DPEHPK3PXP&issuer=Example'),
];
const b = await chromium.launch({ executablePath: process.argv[2] });
async function sheet(name, title, codes) {
let cells = '';
const list = [];
for (const [title, format, text, options, width] of codes) {
  const r = await writeBarcode(text, { format, options, addQuietZones: true });
  if (r.error || !r.svg) { console.error('FAILED', title, r.error); process.exitCode = 1; continue; }
  list.push({ title, format, text });
  const linear = !/QR|Matrix|Aztec|PDF/.test(format);
  // The writer gives a width and height but no viewBox, so add one to be able to scale it.
  const [, w, h] = r.svg.match(/<svg[^>]*?width="([\d.]+)"[^>]*?height="([\d.]+)"/);
  const svg = r.svg.replace(/<\?xml[^>]*>|<!DOCTYPE[^>]*>/g, '').replace('<svg ', `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" style="width:${width}px;height:${linear ? 80 : Math.round((width * h) / w)}px" `);
  cells += `<figure><div>${svg}</div><figcaption>${title}</figcaption></figure>`;
}
const p = await b.newPage({ viewport: { width: 1120, height: 900 }, deviceScaleFactor: 2 });
await p.setContent(`<style>body{margin:0;padding:28px;background:#fff;font:15px system-ui,sans-serif;color:#222}h1{font-size:20px;margin:0 0 18px}section{display:grid;grid-template-columns:repeat(3,1fr);gap:26px 20px}figure{margin:0;display:grid;justify-items:center;align-content:end;gap:6px}figure div{display:grid;place-items:center}</style><h1>${title}</h1><section>${cells}</section>`);
await p.screenshot({ path: `tests/fixtures/${name}.png`, fullPage: true });
await p.close();
fs.writeFileSync(`tests/fixtures/${name}.json`, JSON.stringify(list, null, 1));
console.log(list.length, 'codes');
}
await sheet('test-sheet', 'Barquill test sheet: 14 codes', CODES);
await sheet('everyday-sheet', 'Barquill everyday codes (all made up)', EVERYDAY);
await b.close();
