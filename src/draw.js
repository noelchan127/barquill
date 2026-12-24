// Draws a code from its grid of squares: as SVG text, and the same on a canvas for PNG, preview and the scan check.
// model: { grid: { w, h, dark: (x, y) => bool }, linear, quiet, caption, fg, bg, logo: { image, data, share, round } | null }
export function layout(m) {
  const tall = m.linear ? Math.max(24, Math.round(m.grid.w * (m.grid.w > 150 ? 0.28 : 0.45))) : m.grid.h, text = m.linear && m.caption ? Math.max(8, Math.min(12, m.grid.w * 0.09)) : 0;
  const q = m.quiet, edge = m.linear ? 4 : q, w = m.grid.w + 2 * q, h = tall + 2 * edge + (text ? text * 1.25 : 0);
  let hole = null;
  if (m.logo) { const size = m.grid.w * m.logo.share, box = size + 2, c = w / 2; hole = { size, box, x: c - box / 2, y: h / 2 - box / 2, c, cy: h / 2 }; }
  return { w, h, q, edge, tall, text, hole };
}
// Squares under the logo are left out entirely, so no slivers show round it.
function bars(m, l, put) {
  const inHole = (x, y) => {
    if (!l.hole) return false;
    const cx = l.q + x + 0.5 - l.hole.c, cy = l.edge + y + 0.5 - l.hole.cy, r = l.hole.box / 2;
    return m.logo.round ? Math.hypot(cx, cy) < r + 0.35 : Math.abs(cx) < r + 0.2 && Math.abs(cy) < r + 0.2;
  };
  for (let y = 0; y < (m.linear ? 1 : m.grid.h); y++) for (let x = 0; x < m.grid.w; x++) {
    if (!m.grid.dark(x, y) || inHole(x, y)) continue;
    const from = x; while (x + 1 < m.grid.w && m.grid.dark(x + 1, y) && !inHole(x + 1, y)) x++;
    put(l.q + from, l.edge + y, x - from + 1, m.linear ? l.tall : 1);
  }
}
const esc = (s) => s.replace(/[\x00-\x1f\x7f]/g, ' ').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const FONT = '"Segoe UI", Roboto, Arial, sans-serif';

export function toSvg(m, mm) {
  const l = layout(m), n = (v) => Number(v.toFixed(3)); let d = '';
  bars(m, l, (x, y, w, h) => { d += `M${x} ${y}h${w}v${h}h-${w}z`; });
  let out = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n(l.w)} ${n(l.h)}" width="${n(l.w * mm)}mm" height="${n(l.h * mm)}mm" shape-rendering="crispEdges"><rect width="${n(l.w)}" height="${n(l.h)}" fill="${m.bg}"/><path fill="${m.fg}" d="${d}"/>`;
  if (l.hole) { const { size, c, cy } = l.hole, s = fitLogo(m.logo, size); out += `${m.logo.round ? `<defs><clipPath id="round"><circle cx="${n(c)}" cy="${n(cy)}" r="${n(size / 2)}"/></clipPath></defs>` : ''}<image x="${n(c - s.w / 2)}" y="${n(cy - s.h / 2)}" width="${n(s.w)}" height="${n(s.h)}" href="${m.logo.data}"${m.logo.round ? ' preserveAspectRatio="xMidYMid slice" clip-path="url(#round)"' : ''}/>`; }
  if (l.text) out += `<text x="${n(l.w / 2)}" y="${n(l.edge + l.tall + l.text)}" text-anchor="middle" font-family="${esc(FONT)}" font-size="${n(l.text)}" fill="${m.fg}" textLength="${n(Math.min(m.grid.w, m.caption.length * l.text * 0.72))}">${esc(m.caption)}</text>`;
  return out + '</svg>';
}
function fitLogo(logo, size) { const r = logo.image.width / logo.image.height || 1; return logo.round ? { w: size, h: size } : r >= 1 ? { w: size, h: size / r } : { w: size * r, h: size }; }

// Draws at `scale` pixels per square.
export function toCanvas(m, scale, canvas = document.createElement('canvas')) {
  const l = layout(m); canvas.width = Math.round(l.w * scale); canvas.height = Math.round(l.h * scale);
  const g = canvas.getContext('2d'), p = (v) => Math.round(v * scale); g.imageSmoothingQuality = 'high';
  g.fillStyle = m.bg; g.fillRect(0, 0, canvas.width, canvas.height); g.fillStyle = m.fg;
  bars(m, l, (x, y, w, h) => g.fillRect(p(x), p(y), p(x + w) - p(x), p(y + h) - p(y)));
  if (l.hole) {
    const { size, c, cy } = l.hole, s = fitLogo(m.logo, size); g.save();
    if (m.logo.round) { g.beginPath(); g.arc(c * scale, cy * scale, (size / 2) * scale, 0, 7); g.clip(); }
    if (m.logo.round) { const k = Math.min(m.logo.image.width, m.logo.image.height); g.drawImage(m.logo.image, (m.logo.image.width - k) / 2, (m.logo.image.height - k) / 2, k, k, (c - size / 2) * scale, (cy - size / 2) * scale, size * scale, size * scale); } else g.drawImage(m.logo.image, (c - s.w / 2) * scale, (cy - s.h / 2) * scale, s.w * scale, s.h * scale);
    g.restore();
  }
  if (l.text) {
    g.textAlign = 'center'; g.textBaseline = 'alphabetic'; const wide = Math.min(m.grid.w, m.caption.length * l.text * 0.72) * scale;
    g.font = `${l.text * scale}px ${FONT}`; const own = g.measureText(m.caption).width; if ('letterSpacing' in g && m.caption.length > 1) g.letterSpacing = Math.max(-2, (wide - own) / m.caption.length) + 'px';
    g.fillText(m.caption, canvas.width / 2, (l.edge + l.tall + l.text) * scale, wide * 1.05);
  }
  return canvas;
}

// ---------------------------------------------------------------- colours
export function brightness(hex) { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }
export function contrast(a, b) { const x = brightness(a), y = brightness(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
