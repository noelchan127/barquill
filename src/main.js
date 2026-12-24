/* Barquill. Copyright (C) 2026 Noel Chan. GNU GPL v3 or later; see LICENSE. */
import { $, act, buzz, copy, desk, host, load, native, save, saveFile, toast, today } from './ui.js';
import { History, database } from './store.js';
import * as scan from './scan.js';
import * as historyView from './history-view.js';
import * as create from './create-view.js';

const app = { history: new History(null), saving: () => load('bq-save') !== 'no', create: (x) => { go('create'); create.fill(x); } };
window.__barquill = { state: scan.state, app }; // for the automated checks
if (native) document.documentElement.classList.add('native');
document.documentElement.classList.toggle('desk', !!desk);

// ---------------------------------------------------------------- screens
let screen = '';
function go(name) {
  if (name === screen) { if (name !== 'scan') $(name).scrollTop = 0; return; }
  if (screen === 'scan') scan.leave(); screen = name;
  for (const s of ['scan', 'create', 'history', 'settings']) { $(s).hidden = s !== name; $('to-' + s).toggleAttribute('aria-current', s === name); if (s === name) $('to-' + s).setAttribute('aria-current', 'page'); }
  document.body.dataset.screen = name; bars();
  if (name === 'scan') scan.enter(); if (name === 'create') create.enter(); if (name === 'history') historyView.render(); if (name === 'settings') settings();
}
for (const s of ['scan', 'create', 'history', 'settings']) $('to-' + s).onclick = () => go(s);
// The phone's Back button: close what is open, then return to Scan, then leave the app.
window.__back = () => { if ($('clearAsk').open) { $('clearAsk').close(); return '1'; } if (historyView.back()) return '1'; if (screen !== 'scan') { go('scan'); return '1'; } return scan.closeCard() ? '1' : ''; };
document.addEventListener('click', (e) => { if (e.isTrusted && !scan.ignored(e) && e.target.closest('button,select,input[type=checkbox]')) buzz('tap'); }, true);

// The on-screen keyboard makes the page shorter: keep the box being typed in visible.
addEventListener('resize', () => { const a = document.activeElement; if (a && a.matches('textarea,input') && a.offsetParent) a.scrollIntoView({ block: 'nearest' }); });

// ---------------------------------------------------------------- theme
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
const isDark = () => { const t = load('bq-theme') || 'auto'; return t === 'auto' ? darkQuery.matches : t === 'dark'; };
function bars() { if (host) { const s = getComputedStyle(document.documentElement); host.setBarsDark(isDark(), s.getPropertyValue('--bar').trim()); } }
function theme() { document.documentElement.dataset.theme = isDark() ? 'dark' : 'light'; document.querySelector('meta[name=theme-color]').content = getComputedStyle(document.documentElement).getPropertyValue('--bar').trim(); bars(); if (desk) desk.invoke('set_theme', { dark: (load('bq-theme') || 'auto') === 'auto' ? null : isDark() }).catch(() => {}); }
darkQuery.addEventListener('change', theme);

// ---------------------------------------------------------------- settings
function settings() {
  $('themeChoice').value = load('bq-theme') || 'auto'; $('saveCodes').checked = app.saving(); const n = app.history.items.length; $('savedCount').textContent = n === 1 ? '1 code saved on this device.' : `${n} codes saved on this device.`; $('clearAll').disabled = !n;
}
$('themeChoice').onchange = () => { save('bq-theme', $('themeChoice').value); theme(); };
$('saveCodes').onchange = () => { save('bq-save', $('saveCodes').checked ? 'yes' : 'no'); toast($('saveCodes').checked ? 'New codes will be saved' : 'New codes will not be saved'); };
$('saveAgain').onclick = () => { save('bq-save', 'yes'); historyView.render(); toast('New codes will be saved'); };
$('backup').onclick = () => { if (!app.history.items.length) { toast('There is nothing to back up yet'); return; } saveFile(`barquill-backup-${today()}.json`, 'application/json', app.history.backup()); };
$('restore').onclick = () => $('restoreFile').click();
$('restoreFile').onchange = async () => { const f = $('restoreFile').files[0]; $('restoreFile').value = ''; if (!f) return; try { const r = app.history.restore(await f.text()); settings(); toast(r.added ? `${r.added} ${r.added === 1 ? 'code' : 'codes'} added from the backup` : 'Everything in that backup is already here'); } catch (e) { toast(e.message); } };
$('exportAll').onclick = () => historyView.exportSheet(app.history.items);
$('clearAll').onclick = () => { $('clearText').textContent = (app.history.items.length === 1 ? 'Delete the one saved code from this device? Back up first if you may want it again.' : `Delete all ${app.history.items.length} saved codes from this device? Back up first if you may want them again.`); $('clearAsk').showModal(); };
$('clearNo').onclick = () => $('clearAsk').close();
$('clearYes').onclick = () => { $('clearAsk').close(); const gone = app.history.remove(app.history.items.map((i) => i.id)); settings(); toast('History cleared', 'Undo', () => { app.history.merge(gone); settings(); }); };
$('report').onclick = () => copy(scan.report());
// Links in About open in the browser, never inside the app.
for (const a of document.querySelectorAll('.links a')) a.onclick = (e) => { e.preventDefault(); act({ type: 'open', url: a.href }); };

// ---------------------------------------------------------------- pictures from elsewhere
const pictures = (list) => [...(list || [])].filter((f) => f.type.startsWith('image/'));
async function take(files) {
  if (!files.length) return;
  if ($('clearAsk').open) $('clearAsk').close(); historyView.close(); // nothing left open over the Scan screen
  go('scan'); try { await ready; } catch { toast('The scanner could not start on this device.'); return; }
  await scan.scanPictures(files);
}
document.addEventListener('paste', (e) => { const p = pictures(e.clipboardData.files); if (p.length) { e.preventDefault(); take(p); } });
let over = 0; const drop = (on) => { $('dropHint').hidden = !on; };
addEventListener('dragenter', (e) => { if ([...e.dataTransfer.types].includes('Files')) { over++; drop(true); } }); addEventListener('dragleave', () => { over = Math.max(0, over - 1); if (!over) drop(false); });
addEventListener('dragover', (e) => e.preventDefault()); addEventListener('drop', (e) => { e.preventDefault(); over = 0; drop(false); const p = pictures(e.dataTransfer.files); if (p.length) take(p); else if (e.dataTransfer.files.length) toast('That is not a picture. Try a JPG or PNG.'); });
// Photos shared to the app from the phone's gallery
window.__opened = async () => { const files = []; for (const u of JSON.parse(host.takeOpened())) { try { const r = await fetch(u); if (!r.ok) throw new Error(String(r.status)); files.push(await r.blob()); } catch (e) { scan.state.error = 'Shared picture: ' + (e.message || e); toast('The shared picture could not be opened. Save it to this phone first, then scan it as a photo.'); } } await take(files); }; // same path as pasting and dropping

// ---------------------------------------------------------------- start
scan.setUp(app); historyView.setUp(app); create.setUp(app); theme();
const ready = scan.startEngine();
go('scan');
ready.then(() => { if (screen === 'scan') scan.enter(); else if (screen === 'create') create.enter(); if (host && host.takeOpened) window.__opened(); }, (e) => { scan.state.error = String(e.message || e); scan.state.failed = true; document.documentElement.classList.add('failed'); $('desk').hidden = true; $('msgText').textContent = 'The scanner could not start on this device. ' + scan.state.error; $('msg').hidden = false; });
app.history.changed = () => { if (screen === 'history') historyView.render(); if (screen === 'settings') settings(); };
// The web version may be open in several windows at once: each tells the others when it has saved something.
function keepInStep() { try { const others = new BroadcastChannel('barquill-history'); app.history.wrote = () => others.postMessage('saved'); others.onmessage = () => app.history.reload().then(historyView.refresh).catch(() => {}); } catch { /* not possible here */ } }
(async () => {
  try { app.history.db = await database(); await app.history.load(); keepInStep(); if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch (e) { app.history.problem = String((e && e.message) || e); app.history.changed(); }
  window.__barquill.loaded = true;
})();
