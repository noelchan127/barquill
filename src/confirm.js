// When a code seen by the live camera counts as read, and which barcodes to doubt. No page needed, so it can be tested by itself.

// An ITF barcode that is partly out of view reads as a shorter one. Cartons use 14 digits with a check digit; any
// other ITF number cannot be verified, so it needs more matching reads and is marked.
export function itfUnsure(c) {
  if (c.format !== 'ITF' && c.format !== 'ITF14') return false;
  return c.text.length !== 14 || [...c.text].reduce((sum, d, i) => sum + Number(d) * (i % 2 ? 1 : 3), 0) % 10 !== 0;
}
const CHECKED = /^(Code|Codabar|ITF|PZN|DataBar|Telepen|DXFilm|PDF417)/; // compared with the picture where that is possible
export const isBars = (format) => /^(EAN|UPC|Code|Codabar|ITF|PZN|DataBar|Telepen|DXFilm)/.test(format);
// Two matching reads if the picture bears it out, more if that could not be checked.
const enough = (c) => (itfUnsure(c) ? 4 : c.checked === 'yes' ? 2 : CHECKED.test(c.format) ? 4 : 2);

// A code that the picture does not bear out is shown, but marked: the same blur gives the same wrong guess every time.
const doubted = (c) => c.checked === 'doubtful' || (c.format.includes('PDF417') && c.checked !== 'yes');

const recent = new Map(), KEEP = 10000; // ms between matching reads
// { what, unsure }: 'new' once a code has enough matching reads, then nothing while it stays in view, whether or not a later look
// bears it out; 'again' if it is pointed at once more after a pause and is no longer showing; 'sure' when a later look bears out
// one that was shown as unsure. Null: nothing to do.
export function confirmed(c, now, showing) {
  const key = c.format + '\n' + c.text, seen = recent.get(key), fresh = !!seen && now - seen.at < KEEP;
  if (recent.size > 500) for (const [k, v] of recent) if (now - v.at >= KEEP) recent.delete(k);
  const next = { at: now, count: fresh ? seen.count + 1 : 1, added: fresh && seen.added, proved: c.checked === 'yes' || (fresh && seen.proved), unsure: fresh && seen.unsure }; recent.set(key, next);
  if (next.added) {
    const sure = next.unsure && next.proved; if (sure) next.unsure = false;
    return now - seen.at > 1500 && !showing(key) ? { what: 'again', unsure: next.unsure } : sure ? { what: 'sure', unsure: false } : null;
  }
  if (next.count < enough(c)) return null;
  next.added = true; next.unsure = doubted(c) && !next.proved; return { what: 'new', unsure: next.unsure };
}
