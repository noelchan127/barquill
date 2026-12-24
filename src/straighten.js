// Barcodes and PDF417 are read in straight lines, so a tilted one is missed. This finds which way the bars in a picture run
// and turns the picture to match. (QR, Data Matrix and Aztec read at any angle.)

// The directions across the bars, strongest first, in degrees from -90 to 90; none if nothing looks like bars. Small blocks
// whose light and dark change in one direction only vote for that direction.
export function barAngles({ data, width: w, height: h }, most = 1, box = { x: 0, y: 0, w, h }) {
  const votes = new Float64Array(180), step = Math.max(1, Math.round(Math.max(box.w, box.h) / 1000)), B = 24, right = Math.min(w, box.x + box.w), low = Math.min(h, box.y + box.h); let total = 0;
  for (let by = Math.max(step, box.y); by + (B + 1) * step < low; by += B * step) for (let bx = Math.max(step, box.x); bx + (B + 1) * step < right; bx += B * step) {
    let xx = 0, yy = 0, xy = 0;
    for (let y = 0; y < B; y++) for (let x = 0, o = ((by + y * step) * w + bx) * 4 + 1; x < B; x++, o += 4 * step) {
      // All eight neighbours, weighed (Scharr) so that every direction counts alike; with only four, sharp pictures were 2 to 6 degrees off.
      const n = o - 4 * w, m = o + 4 * w, nw = data[n - 4], ne = data[n + 4], sw = data[m - 4], se = data[m + 4];
      const gx = ((ne + se - nw - sw) * 3 + (data[o + 4] - data[o - 4]) * 10) / 16, gy = ((sw + se - nw - ne) * 3 + (data[m] - data[n]) * 10) / 16; xx += gx * gx; yy += gy * gy; xy += gx * gy;
    }
    const energy = xx + yy; if (energy < B * B * 250) continue;
    const one = Math.hypot(xx - yy, 2 * xy) / energy; if (one < 0.45) continue; // 1: one direction only
    const deg = Math.atan2(2 * xy, xx - yy) * 90 / Math.PI, v = one * one * Math.min(energy, B * B * 6000);
    votes[(Math.round(deg) + 360) % 180] += v; total += v;
  }
  const near = (a) => { let s = 0; for (let k = -3; k <= 3; k++) s += votes[(a + k + 180) % 180] * (4 - Math.abs(k)); return s; };
  const found = [];
  while (total && found.length < most) {
    let best = 0, top = 0; for (let a = 0; a < 180; a++) { const n = near(a); if (n > top) { top = n; best = a; } }
    let sum = 0, at = 0; for (let k = -3; k <= 3; k++) { const v = votes[(best + k + 180) % 180]; sum += v; at += v * k; }
    if (sum < total * 0.03) break;
    const a = best + at / sum; found.push(a > 90 ? a - 180 : a);
    for (let k = -8; k <= 8; k++) votes[(best + k + 180) % 180] = 0;
  }
  return found;
}

// Whether the bars at these corners run at a slant to the line they were read along. Such a line can leave the code through its
// side, so that part of a barcode passes for a whole, shorter one (half of an EAN-13 for a UPC-E).
export function slanted(image, [tl, tr, br, bl]) {
  const xs = [tl.x, tr.x, br.x, bl.x], ys = [tl.y, tr.y, br.y, bl.y], x = Math.max(0, Math.floor(Math.min(...xs)) - 12), y = Math.max(0, Math.floor(Math.min(...ys)) - 12);
  const [a] = barAngles(image, 1, { x, y, w: Math.ceil(Math.max(...xs)) + 12 - x, h: Math.ceil(Math.max(...ys)) + 12 - y }); if (a === undefined) return false;
  const line = Math.atan2(tr.y - tl.y + br.y - bl.y, tr.x - tl.x + br.x - bl.x) * 180 / Math.PI, off = Math.abs(a - line) % 180;
  return Math.min(off, 180 - off) > 5;
}

// Not quite upright on purpose: with bars exactly upright every line meets the pixels at the same places, and bars of two
// pixels or less are missed on all of them alike. At a slight slant the lines differ (measured: 1 degree does best).
export const straightened = (image, deg) => turned(image, deg + 1);

// The picture turned by -deg, in grey, and where a point in it came from.
export function turned({ data, width: w, height: h }, deg) {
  const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), W = Math.ceil(Math.abs(w * c) + Math.abs(h * s)), H = Math.ceil(Math.abs(w * s) + Math.abs(h * c));
  const out = new Uint32Array(W * H).fill(0xffffffff), x0 = w / 2 - (W / 2) * c + (H / 2) * s, y0 = h / 2 - (W / 2) * s - (H / 2) * c, row = w * 4;
  for (let y = 0; y < H; y++) {
    // The stretch of this line that falls inside the picture.
    let u = x0 - y * s, v = y0 + y * c, from = 0, to = W;
    for (const [p, d, end] of [[u, c, w - 1.01], [v, s, h - 1.01]]) {
      if (Math.abs(d) < 1e-9) { if (p < 0 || p > end) to = 0; continue; }
      const a1 = -p / d, a2 = (end - p) / d; from = Math.max(from, Math.ceil(Math.min(a1, a2))); to = Math.min(to, Math.floor(Math.max(a1, a2)) + 1);
    }
    u += from * c; v += from * s;
    for (let x = from, o = y * W + from; x < to; x++, o++, u += c, v += s) {
      if (u < 0 || v < 0) continue;
      const i = u | 0, j = v | 0, fx = u - i, fy = v - j, p = j * row + i * 4 + 1;
      const g = ((data[p] * (1 - fx) + data[p + 4] * fx) * (1 - fy) + (data[p + row] * (1 - fx) + data[p + row + 4] * fx) * fy + 0.5) | 0;
      out[o] = 0xff000000 | (g * 0x010101);
    }
  }
  return { image: { data: new Uint8ClampedArray(out.buffer), width: W, height: H }, toSource: (p) => ({ x: x0 + p.x * c - p.y * s, y: y0 + p.x * s + p.y * c }) };
}
