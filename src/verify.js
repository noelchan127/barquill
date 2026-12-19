// Second opinion on product barcodes (EAN-13, EAN-8, UPC-A, UPC-E). Blur can merge thin bars so that the engine guesses
// digits which still satisfy the check digit, and the same blur gives the same wrong guess every time. So the bars that
// the number should have are drawn and compared with the picture itself.
const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
const flip = (s) => s.replace(/./g, (c) => (c === '1' ? '0' : '1'));
const R = L.map(flip), G = R.map((s) => [...s].reverse().join(''));

export function bars(format, text) {
  if ((format === 'EAN13' && /^\d{13}$/.test(text)) || (format === 'UPCA' && /^\d{12}$/.test(text))) {
    const t = text.padStart(13, '0'), p = PARITY[t[0]];
    return '101' + [...t.slice(1, 7)].map((d, i) => (p[i] === 'L' ? L : G)[d]).join('') + '01010' + [...t.slice(7)].map((d) => R[d]).join('') + '101';
  }
  if (format === 'EAN8' && /^\d{8}$/.test(text)) return '101' + [...text.slice(0, 4)].map((d) => L[d]).join('') + '01010' + [...text.slice(4)].map((d) => R[d]).join('') + '101';
  if (format === 'UPCE' && /^[01]\d{7}$/.test(text)) {
    const p = ['GGGLLL', 'GGLGLL', 'GGLLGL', 'GGLLLG', 'GLGGLL', 'GLLGGL', 'GLLLGG', 'GLGLGL', 'GLGLLG', 'GLLGLG'][text[7]], even = text[0] === '0';
    return '101' + [...text.slice(1, 7)].map((d, i) => ((p[i] === 'L') === even ? L : G)[d]).join('') + '010101';
  }
  return null;
}

const STEP = 4; // samples per bar width
const SOFT = [0.35, 0.6, 0.9, 1.3]; // how blurred the picture may be, in bar widths
const drawn = new Map();
function drawing(pattern) {
  let d = drawn.get(pattern);
  if (d) return d;
  const pad = 8, n = (pattern.length + 2 * pad) * STEP;
  d = SOFT.map((s) => {
    const out = new Float32Array(n), reach = Math.ceil(3 * s * STEP), k = [];
    for (let i = -reach; i <= reach; i++) k.push(Math.exp(-((i / STEP / s) ** 2) / 2));
    const sum = k.reduce((a, b) => a + b);
    for (let i = 0; i < n; i++) { let v = 0; for (let j = -reach; j <= reach; j++) { const m = Math.floor((i + j) / STEP) - pad; if (pattern[m] === '1') v += k[j + reach]; } out[i] = v / sum; }
    return { out, pad };
  });
  if (drawn.size > 40) drawn.clear();
  drawn.set(pattern, d);
  return d;
}

// How alike the two are, judged stretch by stretch so that one wrong digit cannot hide among eleven right ones.
function likeness(profile, n, d, from, to, bend) {
  const size = 14 * STEP; let worst = 1, total = 0, parts = 0;
  const last = d.out.length - 1;
  for (let a = 0; a + size <= n; a += size / 2) {
    let x = 0, y = 0, xx = 0, yy = 0, xy = 0;
    for (let i = a; i < a + size; i++) {
      const u = i / n, at = (d.pad * STEP) + (from + (n / STEP + to - from) * u + bend * 4 * u * (1 - u)) * STEP, j = at < 0 ? 0 : at > last ? last : at | 0;
      const p = profile[i], q = d.out[j]; x += p; y += q; xx += p * p; yy += q * q; xy += p * q;
    }
    const c = (size * xy - x * y) / Math.sqrt(Math.max(1e-9, (size * xx - x * x) * (size * yy - y * y)));
    worst = Math.min(worst, c); total += c; parts++;
  }
  return { worst, mean: total / parts };
}

// image: upright RGBA; corners: where the engine found the code, in image pixels. Returns 0..1, or null if not checkable.
export function matchBars(image, corners, format, text, inverted = false) {
  const pattern = bars(format, text);
  if (!pattern) return null;
  const n = pattern.length * STEP, { width: w, height: h, data } = image, [tl, tr, br, bl] = corners;
  const d = drawing(pattern); let best = { worst: -1, mean: -1 };
  for (const band of [0.3, 0.5, 0.7]) {
    const profile = new Float32Array(n);
    for (let k = -2; k <= 2; k++) {
      const v = band + k * 0.03, ax = tl.x + (bl.x - tl.x) * v, ay = tl.y + (bl.y - tl.y) * v, bx = tr.x + (br.x - tr.x) * v, by = tr.y + (br.y - tr.y) * v;
      for (let i = 0; i < n; i++) {
        const u = (i + 0.5) / n, px = Math.min(w - 2, Math.max(0, ax + (bx - ax) * u - 0.5)), py = Math.min(h - 2, Math.max(0, ay + (by - ay) * u - 0.5)), x = px | 0, y = py | 0, fx = px - x, fy = py - y, o = (y * w + x) * 4;
        profile[i] -= (data[o] * (1 - fx) + data[o + 4] * fx) * (1 - fy) + (data[o + w * 4] * (1 - fx) + data[o + w * 4 + 4] * fx) * fy;
      }
    }
    if (inverted) for (let i = 0; i < n; i++) profile[i] = -profile[i];
    // Coarse to fine: where the code starts and ends, how it bends round a curved pack, and how blurred it is.
    for (const soft of d) {
      let at = { from: 0, to: 0, bend: 0 }, got = likeness(profile, n, soft, 0, 0, 0);
      for (const bend of [-6, -4.5, -3, -1.5, 1.5, 3, 4.5, 6]) { const g = likeness(profile, n, soft, 0, 0, bend); if (g.mean > got.mean) { got = g; at = { from: 0, to: 0, bend }; } }
      for (const step of [1, 0.5, 0.25]) for (let again = 0; again < 3; again++) {
        let moved = false;
        for (const key of ['bend', 'from', 'to']) for (const s of [-step, step]) {
          const t = { ...at, [key]: at[key] + s };
          if (Math.abs(t.from) > 3 || Math.abs(t.to) > 3 || Math.abs(t.bend) > 8) continue;
          const g = likeness(profile, n, soft, t.from, t.to, t.bend); if (g.mean > got.mean) { got = g; at = t; moved = true; }
        }
        if (!moved) break;
      }
      if (got.mean > best.mean) best = got;
    }
  }
  return best;
}

// Limits from 620 correct and 7 wrong reads of blurred, curved barcodes; checked again on 3,000 new pictures , and on a real curved bottle that had been misread. Samples: tests/fixtures/blurred.
export function barsAgree(image, corners, format, text, inverted) {
  const m = matchBars(image, corners, format, text, inverted);
  return !m || (m.mean >= 0.93 && m.worst >= 0.75);
}
