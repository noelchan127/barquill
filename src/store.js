import { narrowUpcE } from './payload.js';

// The saved history. Everything is kept in memory for speed and written to the browser's own database straight away.
const DB = 'barquill', STORE = 'codes';
const key = (x) => x.format + '\n' + x.text;
const newId = () => (globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

function openDatabase() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
    r.onerror = () => reject(r.error); r.onblocked = () => reject(new Error('blocked')); r.onsuccess = () => resolve(r.result);
  });
}
// The browser may drop the connection while the page stays open (Safari does, in the background). Everything saved after that
// would be lost, so a failed step is tried once more on a new connection.
export async function database(open = openDatabase) {
  let db = open(), before = Promise.resolve(), mending = 0; await db;
  // Only the abort event: a failed request reports an error first, when the reason is not known yet, and then always aborts.
  const once = (d, mode, work) => new Promise((ok, no) => { const t = d.transaction(STORE, mode), out = work(t.objectStore(STORE)); if (mode === 'readwrite' && t.commit) t.commit(); t.oncomplete = () => ok(out && out.result); t.onabort = () => no(t.error || new Error('stopped')); });
  // Steps start at once, so that nothing waits if the app is closed, and the database keeps their order. After a failure they
  // wait for the ones before them: otherwise a deleted code could come back, saved again after it was deleted.
  const step = async (mode, work, earlier) => {
    if (!mending) {
      const mine = db;
      try { return await once(await mine, mode, work); } catch (e) {
        if (e && e.name === 'QuotaExceededError') throw e;
        if (db === mine) { mine.then((d) => d.close()).catch(() => {}); db = open(); db.catch(() => {}); }
      }
    }
    mending++;
    try { await earlier; return await once(await db, mode, work); } finally { mending--; }
  };
  const run = (mode, work) => { const mine = step(mode, work, before); before = Promise.allSettled([before, mine]); return mine; };
  return { all: () => run('readonly', (s) => s.getAll()), put: (items) => run('readwrite', (s) => { items.forEach((i) => s.put(i)); }), remove: (ids) => run('readwrite', (s) => { ids.forEach((i) => s.delete(i)); }), clear: () => run('readwrite', (s) => { s.clear(); }) };
}

const str = (v, most) => (typeof v === 'string' ? v.slice(0, most) : '');
const time = (v) => (Number.isFinite(v) && v > 0 && v < 8.64e15 ? v : null);
// Anything read from a file or the database is checked before use.
export function clean(x) {
  if (!x || typeof x !== 'object' || typeof x.text !== 'string' || !x.text || x.text.length > 20000 || !str(x.format, 40)) return null;
  const at = time(x.at) || time(x.first) || Date.now(), format = str(x.format, 40);
  return { id: str(x.id, 80) || newId(), text: (format === 'UPCE' && narrowUpcE(x.text)) || x.text, format, source: ['Camera', 'Photo', 'Created'].includes(x.source) ? x.source : 'Camera', first: Math.min(time(x.first) || at, at), at, times: Math.max(1, Math.min(1e6, Math.floor(x.times) || 1)), note: str(x.note, 5000), fav: x.fav === true, unsure: x.unsure === true, gs1: typeof x.gs1 === 'boolean' ? x.gs1 : undefined }; // gs1: not known for codes saved up to 1.1.0
}

const join = (old, x) => Object.assign(old, { first: Math.min(old.first, x.first), at: Math.max(old.at, x.at), times: Math.max(old.times, x.times), note: old.note || x.note, fav: old.fav || x.fav, unsure: old.unsure && x.unsure, gs1: old.gs1 ?? x.gs1 });

export class History {
  constructor(db) { this.db = db; this.items = []; this.byKey = new Map(); this.problem = ''; this.owed = new Set(); this.edits = 0; this.changed = () => {}; this.wrote = () => {}; }
  async load() {
    if (!this.db) return;
    const waiting = this.items; // scanned while the database was still opening
    await this.read();
    for (const w of waiting) this.merge([w]);
    this.changed();
  }
  // Another window of the web version changed the history: take over what it saved. Read again if something changed here meanwhile.
  async reload() { if (!this.db) return; let before; do { before = this.edits; await this.read(() => before === this.edits); } while (before !== this.edits); this.changed(); }
  async read(still = () => true) {
    const all = (await this.db.all()).map(clean).filter(Boolean); if (!still()) return;
    // Two windows could each have saved the same code. Keep one of them, with everything both know.
    const one = new Map(), extra = [], mended = new Set();
    for (const x of all) { const old = one.get(key(x)); if (!old) { one.set(key(x), x); continue; } join(old, x); if (x.note && !old.note.includes(x.note)) old.note = (old.note + '\n' + x.note).slice(0, 5000); mended.add(old); extra.push(x.id); }
    this.items = [...one.values()]; this.index();
    if (extra.length) this.write((d) => Promise.all([d.put([...mended]), d.remove(extra)]), [...[...mended].map((i) => i.id), ...extra]);
  }
  index() { this.items.sort((a, b) => b.at - a.at); this.byKey = new Map(this.items.map((i) => [key(i), i])); }
  // ids: what it is about. What could not be saved is owed, and made good as soon as saving works again.
  write(work, ids) {
    this.edits++; if (!this.db) return;
    work(this.db).then(() => { this.wrote(); if (this.owed.size) this.settle(); }).catch((e) => { ids.forEach((i) => this.owed.add(i)); this.problem = String((e && e.message) || e); this.changed(); });
  }
  settle() {
    const ids = [...this.owed], here = this.items.filter((i) => this.owed.has(i.id)), gone = ids.filter((id) => !here.some((i) => i.id === id)); this.owed.clear();
    Promise.all([this.db.put(here), this.db.remove(gone)]).then(() => { if (this.owed.size) return; this.problem = ''; this.wrote(); this.changed(); }).catch(() => { ids.forEach((i) => this.owed.add(i)); });
  }
  find(x) { return this.byKey.get(key(x)); }
  // A code scanned before moves to the top and counts up, keeping its note and star. Making or saving it again is no scan.
  add(x, now = Date.now()) {
    const old = this.find(x);
    let item;
    if (old) { item = Object.assign(old, { at: now, times: old.times + (x.source === 'Created' ? 0 : 1), unsure: old.unsure && !!x.unsure, gs1: x.gs1 ?? old.gs1 }); this.items.splice(this.items.indexOf(old), 1); } else { item = clean({ ...x, id: newId(), first: now, at: now, times: 1 }); if (!item) return null; this.byKey.set(key(item), item); }
    this.items.unshift(item); this.write((d) => d.put([item]), [item.id]); this.changed();
    return item;
  }
  update(id, change) { const i = this.items.find((x) => x.id === id); if (!i) return; Object.assign(i, change); this.write((d) => d.put([i]), [id]); this.changed(); }
  remove(ids) {
    const gone = new Set(ids), out = this.items.filter((i) => gone.has(i.id));
    this.items = this.items.filter((i) => !gone.has(i.id)); this.index(); this.write((d) => d.remove(ids), ids); this.changed();
    return out; // for undo
  }
  merge(list) {
    let added = 0; const touched = [], ids = new Set(this.items.map((i) => i.id));
    for (const raw of list) {
      const x = clean(raw); if (!x) continue;
      const old = this.find(x);
      if (old) { join(old, x); touched.push(old); continue; }
      if (ids.has(x.id)) x.id = newId(); ids.add(x.id);
      this.items.push(x); this.byKey.set(key(x), x); touched.push(x); added++;
    }
    this.index(); this.write((d) => d.put(touched), touched.map((x) => x.id)); this.changed();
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
