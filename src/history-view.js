// The History screen: search, filters, choosing several, and one code's details.
import { $, el, icon, button, toast, buzz, copy, saveFile, today } from './ui.js';
import { info, body, actions, formatName, scans, when, usefulText } from './result.js';
import { spreadsheet } from './xlsx.js';

let app, filter = 'all', words = '', limit = 80, choosing = null, shownId = '';
const FILTERS = [['all', 'All'], ['fav', 'Starred'], ['link', 'Links'], ['barcode', 'Barcodes'], ['wifi', 'Wi-Fi'], ['contact', 'Contacts'], ['text', 'Text'], ['other', 'Other'], ['Created', 'Created']];
const ICONS = { link: 'link', wifi: 'wifi', contact: 'person', product: 'bars', barcode: 'bars', event: 'calendar', email: 'mail', phone: 'phone', sms: 'message', place: 'pin', otp: 'key', text: 'text' };
const lower = new WeakMap(); // what a search looks through, worked out once per item
const matches = (x, f) => f === 'all' || (f === 'fav' ? x.fav : f === 'Created' ? x.source === 'Created' : f === 'other' ? /event|email|phone|sms|place|otp/.test(info(x).kind) : f === 'barcode' ? /product|barcode/.test(info(x).kind) : info(x).kind === f);

function searchText(x) {
  const old = lower.get(x); if (old && old.note === x.note && old.gs1 === x.gs1) return old.all;
  const i = info(x), all = [i.label, i.title, x.note, formatName(x.format, x.gs1), x.format, i.kind === 'wifi' || i.kind === 'otp' ? '' : x.text].join('\n').toLowerCase(); lower.set(x, { note: x.note, gs1: x.gs1, all }); return all;
}
function selected() {
  const w = words.toLowerCase().split(/\s+/).filter(Boolean);
  return app.history.items.filter((x) => matches(x, filter) && w.every((k) => searchText(x).includes(k)));
}
const dayName = (ms) => { const d = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(ms).setHours(0, 0, 0, 0)) / 86400000); return d <= 0 ? 'Today' : d === 1 ? 'Yesterday' : new Date(ms).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'long', year: d > 300 ? 'numeric' : undefined }); };

export function render() {
  const all = app.history.items, list = selected(), box = $('historyList');
  if (choosing) { const ids = new Set(all.map((x) => x.id)); for (const id of choosing) if (!ids.has(id)) choosing.delete(id); if (!all.length) choosing = null; } // deleted elsewhere: no longer chosen
  $('historyTools').hidden = !all.length; $('filters').replaceChildren(...FILTERS.filter(([f]) => f === 'all' || f === filter || all.some((x) => matches(x, f))).map(([f, name]) => { const b = button(name, () => { filter = f; limit = 80; render(); }, 'chip'); b.setAttribute('aria-pressed', String(f === filter)); return b; }));
  $('notSaving').hidden = app.saving(); $('storageProblem').hidden = !app.history.problem;
  const rows = []; let day = '';
  for (const x of list.slice(0, limit)) { const d = dayName(x.at); if (d !== day) { day = d; rows.push(el('li', 'day', d)); } rows.push(row(x)); }
  box.replaceChildren(...rows);
  $('historyMore').hidden = list.length <= limit;
  const empty = $('historyEmpty'); empty.hidden = !!list.length; empty.textContent = all.length ? 'Nothing matches. Try another word or filter.' : 'Codes you scan are kept here, on this device only.';
  $('chooseBar').hidden = !choosing; $('chooseStart').hidden = !!choosing || !all.length;
  if (choosing) { const n = choosing.size, shown = new Set(list.map((x) => x.id)), hidden = [...choosing].filter((id) => !shown.has(id)).length; $('chooseCount').textContent = n ? `${n} chosen` + (hidden ? `, ${hidden} not shown here` : '') : 'Tap codes to choose them'; for (const id of ['chooseCopy', 'chooseExport', 'chooseDelete']) $(id).disabled = !n; }
}
function row(x) {
  const i = info(x), li = el('li', 'item'), b = el('button', 'item-open'), words2 = el('span', 'item-words'), on = choosing && choosing.has(x.id);
  const sub = [/text|product|barcode/.test(i.kind) ? formatName(x.format, x.gs1) : i.label, new Date(x.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })];
  words2.append(el('span', 'item-title', i.title.replace(/\s+/g, ' ').slice(0, 200)), el('span', 'item-sub', sub.join(', ') + (scans(x) > 1 ? `, scanned ${scans(x)} times` : '')));
  if (x.note) words2.append(el('span', 'item-note', x.note));
  b.append(icon(choosing ? (on ? 'checked' : 'circle') : ICONS[i.kind] || 'text'), words2); b.type = 'button';
  if (choosing) b.setAttribute('aria-pressed', String(!!on));
  b.onclick = () => { if (choosing) { if (on) choosing.delete(x.id); else choosing.add(x.id); render(); } else show(x); };
  let hold; b.onpointerdown = (e) => { if (!choosing && e.button === 0) hold = setTimeout(() => { choosing = new Set([x.id]); hold = 0; buzz('tap'); render(); }, 550); }; b.onpointerup = b.onpointerleave = b.onpointercancel = () => clearTimeout(hold); b.oncontextmenu = (e) => e.preventDefault();
  li.append(b);
  if (!choosing) { const s = button('', () => app.history.update(x.id, { fav: !x.fav }), 'star', x.fav ? 'starred' : 'star'); s.setAttribute('aria-label', x.fav ? 'Remove star' : 'Star'); s.setAttribute('aria-pressed', String(x.fav)); li.append(s); }
  return li;
}

export function show(x) {
  // Save a note being typed before redrawing (Safari does not leave the box when a button is tapped), then show the latest copy.
  const old = $('noteText'); if (old && $('detail').open) old.onchange(); x = app.history.items.find((i) => i.id === x.id) || x; shownId = x.id;
  const d = $('detail'), note = el('textarea'); note.id = 'noteText'; note.rows = 2; note.maxLength = 5000; note.placeholder = 'For example, where you scanned it'; note.value = x.note;
  let was = note.value.trim(); // only what was typed here is saved: another window may have changed the note meanwhile
  note.onchange = () => { const v = note.value.trim(), now = app.history.items.find((i) => i.id === x.id); if (!now || v === was) return; was = v; if (v !== now.note) app.history.update(x.id, { note: v }); };
  const label = el('label', 'field'); label.append(el('span', '', 'Note'), note);
  const facts = el('p', 'small', `${formatName(x.format, x.gs1)}. ${x.source === 'Created' ? 'Created' : x.source === 'Photo' ? 'Scanned from a picture' : 'Scanned'} ${when(x.at)}.${x.source === 'Created' ? (scans(x) ? ` Scanned ${scans(x) === 1 ? 'once' : scans(x) + ' times'} since.` : '') : x.times > 1 ? ` ${x.times} times in all, first ${when(x.first)}.` : ''}`);
  const more = el('div', 'acts'), star = button(x.fav ? 'Remove star' : 'Star', () => { app.history.update(x.id, { fav: !x.fav }); show(x); }, 'btn', x.fav ? 'starred' : 'star');
  more.append(star, button('Make this code', () => { close(); app.create(x); }, 'btn', 'create'), button('Delete', () => { close(); remove([x.id]); }, 'btn danger', 'bin'));
  $('detailBody').replaceChildren(body(x, () => show(x)), facts, actions(x), label, more);
  if (!d.open) { d.showModal(); $('detailBody').scrollTop = 0; }
}
// Another window changed the history: show the details as they are now, or close them if the code is gone. Not while a note is being typed.
export function refresh() {
  if (!$('detail').open || !shownId) return; const now = app.history.items.find((i) => i.id === shownId);
  if (!now) { $('detail').close(); toast('That code was deleted in another window'); } else if (document.activeElement !== $('noteText')) show(now);
}
export function close() { const d = $('detail'); if (!d.open) return false; const n = $('noteText'); if (n) n.onchange(); d.close(); return true; }
export function back() { if (close()) return true; if (choosing && !$('history').hidden) { choosing = null; render(); return true; } return false; }

function remove(ids) { const gone = app.history.remove(ids); toast(gone.length === 1 ? 'Deleted' : `${gone.length} codes deleted`, 'Undo', () => app.history.merge(gone)); }
export async function exportSheet(items) {
  if (!items.length) { toast('There is nothing to export yet'); return; }
  const rows = [['Last scanned', 'First scanned', 'Times scanned', 'What it is', 'Title', 'Content', 'Code type', 'Note', 'Starred', 'From']];
  for (const x of items) { const i = info(x); rows.push([new Date(x.at), new Date(x.first), scans(x), i.label + (x.unsure ? ' (may be misread)' : ''), i.title, x.text, formatName(x.format, x.gs1), x.note, x.fav ? 'Yes' : '', x.source === 'Photo' ? 'Picture' : x.source]); }
  await saveFile(`barquill-codes-${today()}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', spreadsheet('Codes', rows, [17, 17, 8, 22, 36, 48, 13, 30, 9, 10]));
}
export function setUp(shared) {
  app = shared;
  $('search').oninput = () => { words = $('search').value; limit = 80; render(); };
  $('historyMore').onclick = () => { limit += 200; render(); };
  $('chooseStart').onclick = () => { choosing = new Set(); render(); }; $('chooseCancel').onclick = () => { choosing = null; render(); };
  // All: choose every code shown here, or, if they all are already, unchoose just those. Choices hidden by a filter stay.
  $('chooseAll').onclick = () => { const l = selected(), every = l.length && l.every((x) => choosing.has(x.id)); for (const x of l) every ? choosing.delete(x.id) : choosing.add(x.id); render(); };
  const chosen = () => app.history.items.filter((x) => choosing.has(x.id));
  $('chooseCopy').onclick = () => copy(chosen().map(usefulText).join('\n'), chosen().some((x) => /wifi|otp/.test(info(x).kind))); $('chooseExport').onclick = () => exportSheet(chosen());
  $('chooseDelete').onclick = () => { const ids = [...choosing]; choosing = null; remove(ids); render(); };
  $('detailClose').onclick = close; $('detail').addEventListener('cancel', (e) => { e.preventDefault(); close(); }); $('detail').addEventListener('click', (e) => { if (e.target === $('detail')) close(); });
}
