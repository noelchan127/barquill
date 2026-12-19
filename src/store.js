// The saved history. Everything is kept in memory for speed and written to the browser's own database straight away.
const DB = 'barquill', STORE = 'codes';
const key = (x) => x.format + '\n' + x.text;
const newId = () => (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

export function database() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
    r.onerror = () => reject(r.error); r.onblocked = () => reject(new Error('blocked'));
    r.onsuccess = () => {
      const db = r.result;
      const run = (mode, work) => new Promise((ok, no) => { const t = db.transaction(STORE, mode), out = work(t.objectStore(STORE)); if (mode === 'readwrite' && t.commit) t.commit(); t.oncomplete = () => ok(out && out.result); t.onerror = t.onabort = () => no(t.error); });
      resolve({ all: () => run('readonly', (s) => s.getAll()), put: (items) => run('readwrite', (s) => { items.forEach((i) => s.put(i)); }), remove: (ids) => run('readwrite', (s) => { ids.forEach((i) => s.delete(i)); }), clear: () => run('readwrite', (s) => { s.clear(); }) });
    };
  });
}

const str = (v, most) => (typeof v === 'string' ? v.slice(0, most) : '');
const time = (v) => (Number.isFinite(v) && v > 0 && v < 8.64e15 ? v : null);
// Anything read from a file or the database is checked before use.
export function clean(x) {
  if (!x || typeof x !== 'object' || typeof x.text !== 'string' || !x.text || x.text.length > 20000 || !str(x.format, 40)) return null;
  const at = time(x.at) || time(x.first) || Date.now();
  return { id: str(x.id, 80) || newId(), text: x.text, format: str(x.format, 40), source: ['Camera', 'Photo', 'Created'].includes(x.source) ? x.source : 'Camera', first: Math.min(time(x.first) || at, at), at, times: Math.max(1, Math.min(1e6, Math.floor(x.times) || 1)), note: str(x.note, 5000), fav: x.fav === true, unsure: x.unsure === true };
}

export class History {
  constructor(db) { this.db = db; this.items = []; this.byKey = new Map(); this.problem = ''; this.changed = () => {}; }
  async load() {
    if (!this.db) return;
    const waiting = this.items; // scanned while the database was still opening
    this.items = (await this.db.all()).map(clean).filter(Boolean); this.index();
    for (const w of waiting) this.merge([w]);
    this.changed();
  }
  index() { this.items.sort((a, b) => b.at - a.at); this.byKey = new Map(this.items.map((i) => [key(i), i])); }
  write(work) { if (this.db) work(this.db).catch((e) => { this.problem = String((e && e.message) || e); this.changed(); }); }
  find(x) { return this.byKey.get(key(x)); }
  // A code scanned before moves to the top and counts up, keeping its note and star.
  add(x, now = Date.now()) {
    const old = this.find(x);
    let item;
    if (old) { item = Object.assign(old, { at: now, times: old.times + 1, unsure: old.unsure && !!x.unsure }); this.items.splice(this.items.indexOf(old), 1); } else { item = clean({ ...x, id: newId(), first: now, at: now, times: 1 }); if (!item) return null; this.byKey.set(key(item), item); }
    this.items.unshift(item); this.write((d) => d.put([item])); this.changed();
    return item;
  }
  update(id, change) { const i = this.items.find((x) => x.id === id); if (!i) return; Object.assign(i, change); this.write((d) => d.put([i])); this.changed(); }
  remove(ids) {
    const gone = new Set(ids), out = this.items.filter((i) => gone.has(i.id));
    this.items = this.items.filter((i) => !gone.has(i.id)); this.index(); this.write((d) => d.remove(ids)); this.changed();
    return out; // for undo
  }
  merge(list) {
    let added = 0; const touched = [], ids = new Set(this.items.map((i) => i.id));
    for (const raw of list) {
      const x = clean(raw); if (!x) continue;
      const old = this.find(x);
      if (old) { Object.assign(old, { first: Math.min(old.first, x.first), at: Math.max(old.at, x.at), times: Math.max(old.times, x.times), note: old.note || x.note, fav: old.fav || x.fav }); touched.push(old); continue; }
      if (ids.has(x.id)) x.id = newId(); ids.add(x.id);
      this.items.push(x); this.byKey.set(key(x), x); touched.push(x); added++;
    }
    this.index(); this.write((d) => d.put(touched)); this.changed();
    return added;
  }
  backup() { return JSON.stringify({ app: 'barquill', kind: 'history', version: 1, saved: new Date().toISOString(), items: this.items }, null, 1); }
  restore(text) {
    let d; try { d = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { throw new Error('This is not a Barquill backup file.'); }
    if (!d || d.app !== 'barquill' || !Array.isArray(d.items)) throw new Error('This is not a Barquill backup file.');
    if (d.version > 1) throw new Error('This backup was made by a newer version of Barquill. Update the app first.');
    return { added: this.merge(d.items), total: d.items.length };
  }
}
