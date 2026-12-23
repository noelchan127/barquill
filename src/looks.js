// Reads one picture with the given options and checks what comes out. Shared by the worker and the tests.
import { readBarcodes } from 'zxing-wasm/full';
import { FNC1 } from './bars.js';
import { barsAgree, pdfAgrees } from './verify.js';
import { slanted } from './straighten.js';

// Code 39 is read exactly as printed: its Code 32 and "extended" readings would turn the label P79802 into A712286210 and
// 50%OFF into 50_FF.
const formats = ['AllMatrix', 'Codabar', 'Code39Std', 'PZN', 'Code93', 'Code128', 'ITF', 'DataBar', 'EANUPC', 'Telepen', 'DXFilmEdge'];
export const LIVE = { formats, tryHarder: true, tryRotate: true, tryInvert: true, tryDownscale: true, minLineCount: 4, maxNumberOfSymbols: 12 };
export const FLAT = { ...LIVE, tryRotate: false }; // about half the work: upright barcodes, and 2D codes at any angle
export const PHOTO = { ...LIVE, maxNumberOfSymbols: 60 };

// A code that has passed twice is already in the list, so while it stays in view it need not be compared again.
const SHORTER = /^(UPCE|EAN8|ITF|Code|Codabar|DataBar|PZN|Telepen)/; // may be part of a longer barcode
const passed = new Map();
// What the bars of a GS1 barcode hold: FNC1 first and between parts, and none of the brackets shown to people.
const inBars = (r) => (r.format === 'Code128' && r.contentType === 'GS1' ? FNC1 + String.fromCharCode(...r.bytes).replaceAll('\x1d', FNC1) : r.text);
function checkOnce(image, corners, r, live) {
  const key = r.format + '\n' + r.text, now = performance.now(), seen = passed.get(key);
  if (live && seen && seen.times >= 2 && now - seen.at < 30000) return 'yes';
  const result = /PDF417/.test(r.format) ? pdfAgrees(r.extra) : SHORTER.test(r.format) && slanted(image, corners) ? 'no' : barsAgree(image, corners, r.format, inBars(r), r.isInverted);
  if (live && result === 'yes') { if (passed.size > 200) passed.clear(); passed.set(key, { times: seen && now - seen.at < 30000 ? seen.times + 1 : 1, at: now }); }
  return result;
}

export async function codesIn(image, toSource, options, live) {
  const found = await readBarcodes(image, options);
  return found.filter((r) => r.isValid).map((r) => { const corners = [r.position.topLeft, r.position.topRight, r.position.bottomRight, r.position.bottomLeft]; return { r, corners, checked: checkOnce(image, corners, r, live) }; })
      .filter((c) => c.checked !== 'no').map(({ r, corners, checked }) => ({
      checked, text: r.text, format: r.format, symbology: r.symbology, contentType: r.contentType, ecLevel: r.ecLevel,
      corners: corners.map(toSource),
    }));
}
