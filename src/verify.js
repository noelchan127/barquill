// Second opinion on barcodes. Blur can merge thin bars so that the engine guesses wrong characters, which may still
// satisfy the code's own check, and the same blur gives the same wrong guess every time. A barcode partly out of view can
// read as a shorter one. So the bars that the text should have are drawn (bars.js) and compared with the picture itself.
import { drawings, STEP } from './bars.js';

const SOFT = [0.2, 0.35, 0.6, 0.9, 1.3]; // how blurred the picture may be, in bar widths; the first is for sharp close-ups
const drawn = new Map();
// The pattern at one of these softnesses, worked out only when needed.
function drawing(pattern, soft) {
  let d = drawn.get(pattern);
  if (!d) { if (drawn.size > 120) drawn.clear(); drawn.set(pattern, d = []); }
  if (!d[soft]) {
    const s = SOFT[soft], pad = 8, n = pattern.length + 2 * pad * STEP;
    const out = new Float32Array(n), reach = Math.ceil(3 * s * STEP), k = [];
    for (let i = -reach; i <= reach; i++) k.push(Math.exp(-((i / STEP / s) ** 2) / 2));
    const sum = k.reduce((a, b) => a + b);
    for (let i = 0; i < n; i++) { let v = 0; for (let j = -reach; j <= reach; j++) { const m = i + j - pad * STEP; if (pattern[m] === '1') v += k[j + reach]; } out[i] = v / sum; }
    d[soft] = { out, pad };
  }
  return d[soft];
}

// How alike the two are, judged stretch by stretch so that one wrong digit cannot hide among eleven right ones.
// bend: the code curves away to one side; round: it bulges, so both ends are squeezed (or stretched).
function likeness(profile, n, d, { from, to, bend, round }) {
  const size = 14 * STEP; let worst = 1, total = 0, parts = 0;
  const last = d.out.length - 1;
  for (let a = 0; a + size <= n; a += size / 2) {
    let x = 0, y = 0, xx = 0, yy = 0, xy = 0;
    for (let i = a; i < a + size; i++) {
      const u = i / n, at = (d.pad * STEP) + (from + (n / STEP + to - from) * u + 4 * u * (1 - u) * (bend + round * (2 * u - 1))) * STEP, j = at < 0 ? 0 : at > last ? last : at | 0;
      const p = profile[i], q = d.out[j]; x += p; y += q; xx += p * p; yy += q * q; xy += p * q;
    }
    const c = (size * xy - x * y) / Math.sqrt(Math.max(1e-9, (size * xx - x * x) * (size * yy - y * y)));
    worst = Math.min(worst, c); total += c; parts++;
  }
  return { worst, mean: total / parts };
}

// Darkness along the code between its corners, averaged over a few lines. Reaches past both ends by `beyond` (share of the length).
function slice(image, corners, band, n, inverted, beyond = 0) {
  const { width: w, height: h, data } = image, [tl, tr, br, bl] = corners, out = new Float32Array(n); let outside = 0;
  for (let k = -2; k <= 2; k++) {
    const v = band + k * 0.03, ax = tl.x + (bl.x - tl.x) * v, ay = tl.y + (bl.y - tl.y) * v, bx = tr.x + (br.x - tr.x) * v, by = tr.y + (br.y - tr.y) * v;
    for (let i = 0; i < n; i++) {
      const u = ((i + 0.5) / n) * (1 + 2 * beyond) - beyond, qx = ax + (bx - ax) * u - 0.5, qy = ay + (by - ay) * u - 0.5;
      if (qx < -1 || qy < -1 || qx > w || qy > h) outside++;
      const px = Math.min(w - 2, Math.max(0, qx)), py = Math.min(h - 2, Math.max(0, qy)), x = px | 0, y = py | 0, fx = px - x, fy = py - y, o = (y * w + x) * 4;
      const light = (data[o] * (1 - fx) + data[o + 4] * fx) * (1 - fy) + (data[o + w * 4] * (1 - fx) + data[o + w * 4 + 4] * fx) * fy;
      out[i] += inverted ? light : -light;
    }
  }
  return { out, outside };
}

// Coarse to fine: where the code starts and ends and how it bends round a curved pack.
function fit(profile, n, soft, quick) {
  const long = n / STEP / 95, most = 8 * Math.max(0.5, long), scale = Math.max(1, long);
  let at = { from: 0, to: 0, bend: 0, round: 0 }, got = likeness(profile, n, soft, at);
  // Steps of about one thin bar, however long the code: a coarser search lines up the wrong bars and settles there.
  for (let bend = -Math.ceil(6 * long); bend <= 6 * long; bend++) for (let round = -2; round <= 4 * Math.max(1, long); round += 2) { const t = { from: 0, to: 0, bend, round }, g = likeness(profile, n, soft, t); if (g.mean > got.mean) { got = g; at = t; } }
  for (const step of quick ? [1] : [1, 0.5, 0.25]) for (let again = 0; again < 3 * Math.ceil(scale); again++) {
    let moved = false;
    for (const key of ['bend', 'round', 'from', 'to']) for (const s of [-step, step]) {
      const t = { ...at, [key]: at[key] + s };
      if (Math.abs(t.from) > 3 || Math.abs(t.to) > 3 || Math.abs(t.bend) > most || Math.abs(t.round) > most) continue;
      const g = likeness(profile, n, soft, t); if (g.mean > got.mean) { got = g; at = t; moved = true; }
    }
    if (!moved) break;
  }
  return got;
}

// How many times light and dark change along the code. Ripples smaller than an eighth of the full range do not count.
function edges(profile) {
  let low = Infinity, high = -Infinity; for (const v of profile) { if (v < low) low = v; if (v > high) high = v; }
  const enough = (high - low) / 8; let n = 0, up = true, turn = profile[0];
  for (const v of profile) { if (up ? v > turn : v < turn) turn = v; else if (Math.abs(v - turn) > enough) { n++; up = !up; turn = v; } }
  return n;
}
const changes = (pattern) => { let n = 0; for (let i = STEP; i < pattern.length; i += STEP) if (pattern[i] !== pattern[i - STEP]) n++; return n; };

const BANDS = [0.5, 0.3, 0.7]; // where to look, as shares of the height
const MEAN = 0.94, WORST = 0.78; // measured on 8,000 blurred, curved or cut-off pictures: about 1 % of right reads lost
const fits = (g) => g.mean >= MEAN && g.worst >= WORST;
// So good that no better one need be looked for, which saves most of the work. Stopping at the first that merely fits let more
// wrong digits through; with this margin 4,900 simulated reads let no
// more wrong ones through than trying everything, and lost no right one.
const clear = (g) => g.mean >= 0.95 && g.worst >= 0.86;
// image: upright RGBA; corners: where the engine found the code, in image pixels. The first likeness (0..1) that is clear,
// else the best one; null if this kind is not covered.
export function matchBars(image, corners, format, text, inverted = false) {
  let ways = drawings(format, text);
  if (!ways.length || ways[0].length > 600 * STEP) return null;
  if (ways.length > 2) {
    const tried = [], longest = ways.reduce((a, b) => (b.length > a.length ? b : a)).length, seen = Math.max(...BANDS.map((band) => edges(slice(image, corners, band, longest, inverted).out))); // glare may cross one of them
    // Far more or fewer bars than the picture shows: no need to try. (Blur can hide a few.)
    const near = ways.filter((p) => { const c = changes(p); return c > seen * 0.8 && c < seen * 1.4; }); if (near.length) ways = near;
    for (const p of ways) { const g = fit(slice(image, corners, 0.5, p.length, inverted).out, p.length, drawing(p, 2), true); if (clear(g)) return { ...g, bars: p.length / STEP }; tried.push({ p, g }); }
    tried.sort((a, b) => b.g.mean - a.g.mean); ways = tried.slice(0, 3).map((x) => x.p);
  }
  let best = { worst: -1, mean: -1 };
  for (const band of BANDS) for (const p of ways) {
    const { out } = slice(image, corners, band, p.length, inverted);
    for (let soft = 0; soft < SOFT.length; soft++) { const g = fit(out, p.length, drawing(p, soft)); if (g.mean > best.mean) best = { ...g, bars: p.length / STEP }; if (clear(g)) return { ...g, bars: p.length / STEP }; }
  }
  return best;
}

// An ITF code must have clear space at both ends, or it may be the visible part of a longer one.
export function clearEnds(image, corners, count, inverted = false) {
  const reach = 5 / count, n = Math.round(count * 4 * (1 + 2 * reach)); let good = 0;
  for (const band of [0.3, 0.5, 0.7]) {
    const { out, outside } = slice(image, corners, band, n, inverted, reach);
    if (outside) continue;
    const inner = [...out.slice(20, n - 20)].sort((a, b) => a - b), light = inner[Math.floor(inner.length * 0.1)], dark = inner[Math.floor(inner.length * 0.9)], limit = light + (dark - light) * 0.4;
    // Skip the bar width nearest the code, where blur spreads.
    if ([out.slice(0, 14), out.slice(n - 14)].every((end) => end.every((v) => v < limit))) good++;
  }
  return good >= 2;
}

// PDF417: damage beyond what its error correction can mend may be "mended" into garbage. The engine tells how much of the
// correction was left unused (1 = none needed, 0 = all of it); garbage comes out at or near 0.
export function pdfAgrees(extra) {
  let unused; try { unused = JSON.parse(extra || '{}').UEC; } catch { /* not given */ }
  return typeof unused !== 'number' ? 'unknown' : unused < 0.1 ? 'no' : unused < 0.3 ? 'unknown' : 'yes';
}

// 'yes', 'no', 'unknown' if this kind cannot be compared, or 'doubtful' for a Code 128 that does not fit: nearly every way of
// drawing one is known, but not all.
export function barsAgree(image, corners, format, text, inverted) {
  const m = matchBars(image, corners, format, text, inverted);
  if (!m) return 'unknown';
  const same = fits(m);
  if (/^ITF/.test(format)) return same && clearEnds(image, corners, m.bars, inverted) ? 'yes' : 'no';
  return same ? 'yes' : format === 'Code128' ? 'doubtful' : 'no';
}
