// Draws the bars a barcode should have, as 1s and 0s at STEP samples per thin bar, for checking what the engine read.
import { narrowUpcE } from './payload.js';

export const STEP = 4;
const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
const flip = (s) => s.replace(/./g, (c) => (c === '1' ? '0' : '1'));
const R = L.map(flip), G = R.map((s) => [...s].reverse().join(''));
const widen = (bits) => bits.replace(/./g, (c) => c.repeat(STEP));

function retail(format, text) {
  if ((format === 'EAN13' && /^\d{13}$/.test(text)) || (format === 'UPCA' && /^\d{12}$/.test(text))) {
    const t = text.padStart(13, '0'), p = PARITY[t[0]];
    return '101' + [...t.slice(1, 7)].map((d, i) => (p[i] === 'L' ? L : G)[d]).join('') + '01010' + [...t.slice(7)].map((d) => R[d]).join('') + '101';
  }
  if (format === 'EAN8' && /^\d{8}$/.test(text)) return '101' + [...text.slice(0, 4)].map((d) => L[d]).join('') + '01010' + [...text.slice(4)].map((d) => R[d]).join('') + '101';
  // The engine gives UPC-E in its long form (EAN-13 digits); squeeze it back to the eight that are printed.
  if (format === 'UPCE' && text.length > 8) { const short = narrowUpcE(text); return short && retail('UPCE', short); }
  if (format === 'UPCE' && /^[01]\d{7}$/.test(text)) {
    const p = ['GGGLLL', 'GGLGLL', 'GGLLGL', 'GGLLLG', 'GLGGLL', 'GLLGGL', 'GLLLGG', 'GLGLGL', 'GLGLLG', 'GLLGLG'][text[7]], even = text[0] === '0';
    return '101' + [...text.slice(1, 7)].map((d, i) => ((p[i] === 'L') === even ? L : G)[d]).join('') + '010101';
  }
  return null;
}

// ---------------------------------------------------------------- thick-and-thin codes: w = thick, n = thin
const THICK = [2, 2.25, 2.5, 2.75, 3]; // thick bars may be 2 to 3 times the thin ones
const thickThin = (elements, ratio) => { let out = ''; [...elements].forEach((e, i) => { out += (i % 2 ? '0' : '1').repeat(Math.round((e === 'w' ? ratio : 1) * STEP)); }); return out; };
const C39 = Object.fromEntries('0 nnnwwnwnn 1 wnnwnnnnw 2 nnwwnnnnw 3 wnwwnnnnn 4 nnnwwnnnw 5 wnnwwnnnn 6 nnwwwnnnn 7 nnnwnnwnw 8 wnnwnnwnn 9 nnwwnnwnn A wnnnnwnnw B nnwnnwnnw C wnwnnwnnn D nnnnwwnnw E wnnnwwnnn F nnwnwwnnn G nnnnnwwnw H wnnnnwwnn I nnwnnwwnn J nnnnwwwnn K wnnnnnnww L nnwnnnnww M wnwnnnnwn N nnnnwnnww O wnnnwnnwn P nnwnwnnwn Q nnnnnnwww R wnnnnnwwn S nnwnnnwwn T nnnnwnwwn U wwnnnnnnw V nwwnnnnnw W wwwnnnnnn X nwnnwnnnw Y wwnnwnnnn Z nwwnwnnnn - nwnnnnwnw . wwnnnnwnn $ nwnwnwnnn / nwnwnnnwn + nwnnnwnwn % nnnwnwnwn * nwnnwnwnn'.split(' ').reduce((a, x, i, all) => (i % 2 ? a : [...a, [x, all[i + 1]]]), []));
C39[' '] = 'nwwnnnwnn';
// Characters outside the basic set are written as a shift sign and a letter (Code 39 and Code 93 share the letters).
function shifted(ch) {
  const c = ch.charCodeAt(0);
  if (c >= 97 && c <= 122) return '+' + ch.toUpperCase();
  if (c >= 1 && c <= 26) return '$' + String.fromCharCode(64 + c);
  if (c >= 33 && c <= 44) return '/' + String.fromCharCode(32 + c);
  if (ch === ':') return '/Z';
  if (ch === '/') return '/O';
  if (c === 0) return '%U';
  if (c >= 27 && c <= 31) return '%' + String.fromCharCode(c + 38);
  if (c >= 59 && c <= 63) return '%' + String.fromCharCode(c + 11);
  if (ch === '@') return '%V';
  if (ch === '`') return '%W';
  if (c >= 91 && c <= 95) return '%' + String.fromCharCode(c - 16);
  if (c >= 123 && c <= 127) return '%' + String.fromCharCode(c - 43);
  return null;
}
function code39(text) {
  const plain = [...text].every((c) => C39[c] && c !== '*') ? [text] : [], full = [...text].map((c) => (/[0-9A-Z. -]/.test(c) ? c : shifted(c)));
  if (full.every(Boolean) && full.join('') !== plain[0]) plain.push(full.join(''));
  return plain.map((t) => [...`*${t}*`].map((c) => C39[c]).join('n'));
}
const CODABAR = Object.fromEntries([...'0123456789-$:/.+ABCD'].map((c, i) => [c, [0x03, 0x06, 0x09, 0x60, 0x12, 0x42, 0x21, 0x24, 0x30, 0x48, 0x0c, 0x18, 0x45, 0x51, 0x54, 0x15, 0x1a, 0x29, 0x0b, 0x0e][i].toString(2).padStart(7, '0').replace(/1/g, 'w').replace(/0/g, 'n')]));
const ITF = ['nnwwn', 'wnnnw', 'nwnnw', 'wwnnn', 'nnwnw', 'wnwnn', 'nwwnn', 'nnnww', 'wnnwn', 'nwnwn'];

// ---------------------------------------------------------------- Code 93 and Code 128
const C93_SIGNS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%abcd*';
const C93 = [0x114, 0x148, 0x144, 0x142, 0x128, 0x124, 0x122, 0x150, 0x112, 0x10a, 0x1a8, 0x1a4, 0x1a2, 0x194, 0x192, 0x18a, 0x168, 0x164, 0x162, 0x134, 0x11a, 0x158, 0x14c, 0x146, 0x12c, 0x116, 0x1b4, 0x1b2, 0x1ac, 0x1a6, 0x196, 0x19a, 0x16c, 0x166, 0x136, 0x13a, 0x12e, 0x1d4, 0x1d2, 0x1ca, 0x16e, 0x176, 0x1ae, 0x126, 0x1da, 0x1d6, 0x132, 0x15e];
function code93(text) {
  const signs = [...text].map((c) => (/[0-9A-Z. $/+%-]/.test(c) ? c : (shifted(c) || '?').replace(/^[$%/+]/, (s) => 'abcd'['$%/+'.indexOf(s)]))).join('');
  const v = [...signs].map((c) => C93_SIGNS.indexOf(c));
  if (v.includes(-1)) return [];
  for (const most of [20, 15]) v.push(v.reduceRight((sum, x, i) => sum + x * (((v.length - 1 - i) % most) + 1), 0) % 47);
  return [[47, ...v, 47].map((x) => C93[x].toString(2)).join('') + '1'];
}
const C128 = '212222222122222221121223121322131222122213122312132212221213221312231212112232122132122231113222123122123221223211221132221231213212223112312131311222321122321221312212322112322211212123212321232121111323131123131321112313132113132311211313231113231311112133112331132131113123113321133121313121211331231131213113213311213131311123311321331121312113312311332111314111221411431111111224111422121124121421141122141221112214112412122114122411142112142211241211221114413111241112134111111242121142121241114212124112124211411212421112421211212141214121412121111143111341131141114113114311411113411311113141114131311141411131211412211214211232'.match(/.{6}/g);
const inSet = { A: (c) => (c < 96 ? (c < 32 ? c + 64 : c - 32) : -1), B: (c) => (c >= 32 && c < 128 ? c - 32 : -1) };
// FNC1, the sign that makes a code GS1 and separates its parts. It is the same in all three sets.
// Kept as a character no text has (ñ, its number in most fonts, can be in a code).
export const FNC1 = '\ue0f1'; const F1 = 0xe0f1;
const START = { A: 103, B: 104, C: 105 }, TO = { A: 101, B: 100, C: 99 }, DIGIT = (c) => c >= 48 && c <= 57;
// How the next characters are written in a set: the sign's number and how many characters it takes, or nothing.
const signs = (codes, i, set) => {
  if (codes[i] === F1) return [102, 1];
  if (set === 'C') return DIGIT(codes[i]) && DIGIT(codes[i + 1]) ? [(codes[i] - 48) * 10 + codes[i + 1] - 48, 2] : null;
  const v = inSet[set](codes[i]); return v < 0 ? null : [v, 1];
};
// The shortest way, as zint and other makers do it. Several are often equally short: order is the choice between them, and
// stay prefers not to change sets yet.
// One character of the other letter set may also be written after a shift sign (98), which leaves the set as it is.
function shortest(codes, order, stay) {
  const n = codes.length, rest = { A: Array(n + 1).fill(0), B: Array(n + 1).fill(0), C: Array(n + 1).fill(0) }, out = [];
  const shift = (i, s) => (s === 'C' ? null : signs(codes, i, s === 'A' ? 'B' : 'A'));
  const cost = (i, s) => { const x = signs(codes, i, s); return x ? 1 + rest[s][i + x[1]] : shift(i, s) ? 2 + rest[s][i + 1] : Infinity; };
  for (let i = n - 1; i >= 0; i--) { const c = { A: cost(i, 'A'), B: cost(i, 'B'), C: cost(i, 'C') }, other = 1 + Math.min(c.A, c.B, c.C); for (const s of 'ABC') rest[s][i] = Math.min(c[s], other); }
  for (let i = 0, set = ''; i < n;) {
    let best = Infinity, pick = '';
    for (const s of (stay ? set : '') + order) { const c = cost(i, s) + (s === set ? 0 : 1); if (c < best) { best = c; pick = s; } }
    if (pick !== set) { out.push(set ? TO[pick] : START[pick]); set = pick; }
    const own = signs(codes, i, set), [v, took] = own || shift(i, set); if (!own) out.push(98); out.push(v); i += took;
  }
  return out;
}
// The rules in the standard (ISO/IEC 15417): four digits or more (two after the first FNC1) go in pairs, with a spare one last
// at the start of a code and first later on. A character of the other letter set comes after a shift sign if the next one that
// only one set has belongs to the set in use. Makers differ in the set used at the start and after pairs, and in whether they
// count digits across an FNC1.
function standard(codes, first, later, across) {
  const out = []; let set = '', i = 0;
  const run = (k, over) => { let n = 0; for (; DIGIT(codes[k]) || (over && codes[k] === F1); k++) if (codes[k] !== F1) n++; return n; };
  const go = (s) => { if (s !== set) { out.push(set ? TO[s] : START[s]); set = s; } };
  const letters = () => { const c = codes.slice(i).find((x) => x < 32 || (x > 95 && x !== F1)); return c === undefined ? (set ? later : first) : c < 32 ? 'A' : 'B'; };
  while (i < codes.length) {
    if (!set) { const k = codes[0] === F1 ? 1 : 0, n = run(k); go(n >= (k ? 2 : 4) || (n >= 2 && n === codes.length) ? 'C' : letters()); }
    if (codes[i] !== F1) {
      const n = run(i);
      if (set === 'C' ? n < 2 : n >= 4 && run(i, across) % 2 === 0) go(set === 'C' ? letters() : 'C');
      if (!signs(codes, i, set)) {
        const other = set === 'A' ? 'B' : 'A', next = codes.slice(i + 1).find((x) => x < 32 || (x > 95 && x !== F1));
        if (next !== undefined && signs([next], 0, set)) { out.push(98, signs(codes, i, other)[0]); i++; continue; }
        go(other);
      }
    }
    const [v, took] = signs(codes, i, set); out.push(v); i += took;
  }
  return out;
}
// The same text can be written in several ways. The usual ones come first, as the search ends at the first clear match; then
// other limits for pairs, and one set throughout.
function code128(text) {
  const codes = [...text].map((c) => c.charCodeAt(0)); if (!codes.length || codes.some((c) => c > 127 && c !== F1)) return [];
  const ways = new Map(), add = (out) => { const key = out.join(); if (!ways.has(key)) ways.set(key, out); };
  for (const order of ['CBA', 'CAB']) for (const stay of [false, true]) add(shortest(codes, order, stay));
  for (const [first, later] of ['BB', 'BA', 'AA']) for (const across of [false, true]) add(standard(codes, first, later, across));
  const run = (i) => { let n = 0; while (codes[i + n] >= 48 && codes[i + n] <= 57) n++; return n; };
  for (const order of ['BA', 'AB']) for (const least of [2, 4, 5, 6, 999]) for (const spare of ['first', 'last']) for (const early of text.includes(FNC1, 1) ? [false, true] : [false]) { // early: changes set before an FNC1 rather than after it
    let set = '', i = 0, ok = true; const out = [];
    const go = (s) => { if (s !== set) { out.push(set ? TO[s] : START[s]); set = s; } };
    while (i < codes.length && ok) {
      if (codes[i] === F1) {
        const k = run(i + 1), next = ((least < 999 && k >= Math.min(least, 4)) || (k >= 2 && i + 1 + k === codes.length && least < 999)) && (k % 2 === 0 || spare === 'last') ? 'C' : codes[i + 1] < 32 ? 'A' : set && set !== 'C' ? set : order[0];
        if (!set || (early && next !== set)) go(next); out.push(102); i++; continue;
      }
      const n = run(i), whole = i === 0 && n === codes.length;
      if (set === 'C' ? n >= 2 : (n >= least || (whole && n >= 2 && least < 999)) && (n % 2 === 0 || spare === 'last')) { go('C'); out.push((codes[i] - 48) * 10 + codes[i + 1] - 48); i += 2; continue; }
      let s = set === 'A' || set === 'B' ? set : order[0];
      if (inSet[s](codes[i]) < 0) s = s === 'A' ? 'B' : 'A';
      if (!set || set === 'C') { const next = codes.slice(i).find((c) => c < 32 || (c > 95 && c !== F1)); if (next !== undefined) s = next < 32 ? 'A' : 'B'; if (inSet[s](codes[i]) < 0) s = s === 'A' ? 'B' : 'A'; }
      const v = inSet[s](codes[i]); if (v < 0) { ok = false; break; }
      go(s); out.push(v); i++;
    }
    if (ok) add(out);
  }
  return [...ways.values()].map((o) => [...o, o.reduce((s, x, i) => s + x * (i || 1), 0) % 103].map((x) => [...C128[x]].map((w, k) => (k % 2 ? '0' : '1').repeat(w)).join('')).join('') + '1100011101011');
}

// Every way this text could be drawn, or an empty list if this kind is not covered.
export function drawings(format, text) {
  const fixed = retail(format, text);
  if (fixed) return [widen(fixed)];
  let elements = [];
  if (/^Code39(Std|Ext)?$/.test(format)) elements = code39(text);
  else if (format === 'Codabar' && /^[A-D][0-9$:/.+-]+[A-D]$/.test(text)) elements = [[...text].map((c) => CODABAR[c]).join('n')];
  else if (/^ITF/.test(format) && /^(\d\d)+$/.test(text)) elements = ['nnnn' + text.match(/../g).map((p) => [...ITF[p[0]]].map((e, i) => e + ITF[p[1]][i]).join('')).join('') + 'wnn'];
  if (elements.length) return elements.flatMap((e) => THICK.map((r) => thickThin(e, r)));
  return (format === 'Code93' ? code93(text) : format === 'Code128' ? code128(text) : []).map(widen);
}
