// One scanned code, shown in full: what it is, its details, and what can be done with it.
import { describe } from './content.js';
import { el, button, copy, act, actLabel, canAct, canShare, shareText } from './ui.js';

const NAMES = { QRCode: 'QR code', QRCodeModel1: 'QR code (old style)', QRCodeModel2: 'QR code', MicroQRCode: 'Micro QR', RMQRCode: 'rMQR', DataMatrix: 'Data Matrix', PDF417: 'PDF417', CompactPDF417: 'PDF417', MicroPDF417: 'MicroPDF417', Aztec: 'Aztec', AztecCode: 'Aztec', EAN13: 'EAN-13', EAN8: 'EAN-8', UPCA: 'UPC-A', UPCE: 'UPC-E', ISBN: 'ISBN', Code128: 'Code 128', Code39: 'Code 39', Code39Ext: 'Code 39', Code93: 'Code 93', ITF14: 'ITF-14', DataBarOmni: 'DataBar', DataBarStk: 'DataBar', DataBarStkOmni: 'DataBar', DataBarLtd: 'DataBar Limited', DataBarExp: 'DataBar Expanded', DataBarExpStk: 'DataBar Expanded', TelepenAlpha: 'Telepen', TelepenNumeric: 'Telepen', DXFilmEdge: 'Film edge code', AztecRune: 'Aztec rune' };
const GS1_NAMES = { Code128: 'GS1-128', QRCode: 'GS1 QR code', RMQRCode: 'GS1 rMQR', DataMatrix: 'GS1 DataMatrix', Aztec: 'GS1 Aztec' };
export const formatName = (f, gs1) => (gs1 && GS1_NAMES[f]) || NAMES[f] || f;
// Making a code is kept as one entry, but it is not a scan.
export const scans = (x) => x.times - (x.source === 'Created' ? 1 : 0);
export const when = (ms) => { const d = new Date(ms), days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(ms).setHours(0, 0, 0, 0)) / 86400000), t = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }); return days === 0 ? `today at ${t}` : days === 1 ? `yesterday at ${t}` : `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })} at ${t}`; };

const known = new WeakMap(); // an item's text never changes
export function info(x) { let i = known.get(x); if (!i) known.set(x, i = describe(x.text, x.format)); return i; }
export const usefulText = (x) => { const i = info(x); return i.kind === 'link' ? i.act.url : i.kind === 'phone' ? i.title : x.text; };

const shown = new Set(); // secrets revealed on this screen, by code; forgotten when the app closes
export function body(x, again) {
  const i = info(x), box = el('div', 'code-body'), k = x.format + x.text, title = el('p', 'code-title', i.title);
  box.append(el('div', 'code-kind', i.label), title);
  if (i.title.length > 160) { title.classList.add('long'); const more = button('Show all', () => { title.classList.remove('long'); more.remove(); }, 'link'); box.append(more); }
  for (const [name, value, secret] of i.lines) {
    const row = el('div', 'line'), open = !secret || shown.has(k);
    row.append(el('span', 'name', name), el('span', 'value', open ? value : '••••••••'));
    if (secret) row.append(button(open ? 'Hide' : 'Show', () => { if (open) shown.delete(k); else shown.add(k); again(); }, 'link'));
    box.append(row);
  }
  if (i.note) box.append(el('p', 'note', i.note));
  if (x.unsure) box.append(el('p', 'note warn', 'This may be misread. ' + (x.format.includes('PDF417') ? 'Scan it once more, closer or in better light.' : 'Compare it with the number printed next to the code.')));
  return box;
}
export function actions(x) {
  const i = info(x), row = el('div', 'acts'), password = i.kind === 'wifi' && (i.lines.find((l) => l[0] === 'Password') || [])[1];
  if (canAct(i.act)) row.append(button(actLabel(i.act), () => act(i.act, x.text), 'btn primary'));
  row.append(button(password ? 'Copy password' : 'Copy', () => copy(password || usefulText(x), /wifi|otp/.test(i.kind)), 'btn', 'copy'));
  if (canShare) row.append(button('Share', () => shareText(usefulText(x)), 'btn', 'share'));
  return row;
}
