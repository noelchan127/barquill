// Small shared pieces: elements, icons, messages, and what the phone or computer does for the page.
export const $ = (id) => document.getElementById(id);
export const host = window.BarquillAndroid;             // Android shell
export const desk = window.__TAURI__ && window.__TAURI__.core; // Windows shell
export const native = !!(host && host.cameraState);     // the Android shell runs the camera behind the page
export const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
export const icon = (name) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS('http://www.w3.org/2000/svg', 'use'); s.setAttribute('aria-hidden', 'true'); u.setAttribute('href', '#i-' + name); s.append(u); return s; };
export const button = (text, run, cls = 'btn', ic) => { const b = el('button', cls); b.type = 'button'; if (ic) b.append(icon(ic)); if (text) b.append(el('span', '', text)); b.onclick = run; return b; };
export const load = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
export const save = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };

let toastTimer;
export function toast(text, action, run, ms = action ? 7000 : Math.max(2400, text.length * 60)) {
  // An open dialog covers the rest of the page, so the message goes inside it.
  // Long messages stay long enough to be read.
  const t = $('toast'); (document.querySelector('dialog[open]') || document.body).append(t); t.replaceChildren(el('span', '', text)); if (action) t.append(button(action, () => { t.hidden = true; run(); }, 'link'));
  t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}
// Short tick for buttons, a stronger one for a scanned code. The phone's own touch-feedback setting still applies.
export const buzz = (kind) => { if (host) host.haptic(kind); else if (navigator.vibrate) navigator.vibrate(kind === 'scan' ? 40 : 10); };

// secret: kept out of Android's clipboard preview.
export async function copy(text, secret = false) {
  if (host && text.length > 200000) { toast('That is too much to copy at once. Export it to a spreadsheet instead.'); return; } // Android's clipboard takes about a megabyte
  try { if (host) host.copy(text, secret); else await navigator.clipboard.writeText(text); toast('Copied'); } catch { toast('Could not copy. Select the text and copy it yourself.'); }
}
const base64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(s); };
const bytesOf = (data) => (typeof data === 'string' ? new TextEncoder().encode(data) : data);
// Android reports back once its "Save to" screen is done with.
let waiting = null;
window.__saved = (ok) => { if (waiting) waiting(ok); waiting = null; };
// Gives whether the file was really saved.
export async function saveFile(name, type, data) {
  const bytes = bytesOf(data);
  if (host) { window.__saved(false); return new Promise((r) => { waiting = r; host.saveFile(base64(bytes), name, type); }); }
  if (desk) {
    try { const done = await desk.invoke('save_file', bytes, { headers: { 'x-file-name': encodeURIComponent(name) } }); if (done) toast(`Saved as ${done}`); return !!done; } catch (e) { toast('Could not save: ' + e); return false; }
  }
  const a = el('a'); a.href = URL.createObjectURL(new Blob([bytes], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); toast('Saved to your downloads'); return true;
}
export const canShare = !!host || (!desk && !!navigator.share);
export function shareText(text) { if (host) host.shareText(text); else navigator.share({ text }).catch(() => {}); }
export async function shareImage(name, blob) {
  if (host) { host.shareFile(base64(new Uint8Array(await blob.arrayBuffer())), name, blob.type); return true; }
  const files = [new File([blob], name, { type: blob.type })];
  if (navigator.canShare && navigator.canShare({ files })) return navigator.share({ files }).then(() => true, () => false);
  toast('Sharing pictures is not possible here. Save it instead.'); return false;
}

// Today's date on this device (not in UTC, which is still yesterday in the morning in Australia), for file names.
export const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
// A contact file from a contact that was not one already (MECARD and the like), with every field it had.
const vEsc = (s) => String(s).replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/[,;]/g, (c) => '\\' + c);
export function vcard(a) {
  const name = (a.name || '').trim(), cut = name.lastIndexOf(' '), family = cut > 0 ? name.slice(cut + 1) : name, given = cut > 0 ? name.slice(0, cut) : '';
  return ['BEGIN:VCARD', 'VERSION:3.0', `N:${vEsc(family)};${vEsc(given)};;;`, `FN:${vEsc(name || a.company || (a.phones || [])[0] || (a.emails || [])[0] || '')}`,
    ...(a.company ? ['ORG:' + vEsc(a.company)] : []), ...(a.job ? ['TITLE:' + vEsc(a.job)] : []),
    ...(a.phones || []).map((p) => 'TEL:' + vEsc(p)), ...(a.emails || []).map((m) => 'EMAIL:' + vEsc(m)), ...(a.sites || []).map((u) => 'URL:' + String(u).replace(/\s+/g, '')),
    ...(a.address ? [`ADR:;;${vEsc(a.address)};;;;`] : []), ...(a.birthday ? ['BDAY:' + vEsc(a.birthday)] : []), ...(a.note ? ['NOTE:' + vEsc(a.note)] : []), 'END:VCARD', ''].join('\r\n');
}
// Hands over to another app, which always shows its own screen first; nothing is sent, dialled or saved from here.
export function act(a, text) {
  if (host && host.act) { host.act(JSON.stringify(a)); return; }
  const e = encodeURIComponent, go = (url) => { if (desk) { desk.invoke('open_url', { url }).catch((x) => toast(String(x))); return; } const l = el('a'); l.href = url; l.target = '_blank'; l.rel = 'noopener noreferrer'; l.click(); };
  if (a.type === 'open') go(a.url);
  else if (a.type === 'email') go(`mailto:${e(a.to || '').replace(/%40/g, '@')}?subject=${e(a.subject || '')}&body=${e(a.body || '')}`);
  else if (a.type === 'phone') go('tel:' + a.number.replace(/[^\d+*#,;]/g, ''));
  else if (a.type === 'sms') go(`sms:${a.number.replace(/[^\d+]/g, '')}?body=${e(a.body || '')}`);
  else if (a.type === 'place') go(!Number(a.lat) && !Number(a.lon) && a.place ? `https://www.openstreetmap.org/search?query=${e(a.place)}` : `https://www.openstreetmap.org/?mlat=${a.lat}&mlon=${a.lon}#map=17/${a.lat}/${a.lon}`);
  else if (a.type === 'contact') saveFile('contact.vcf', 'text/vcard', /^begin:vcard/i.test(text.trim()) ? text : vcard(a));
  else if (a.type === 'event') saveFile('event.ics', 'text/calendar', /^begin:vcalendar/i.test(text.trim()) ? text : `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Barquill//EN\r\n${text.trim()}\r\nEND:VCALENDAR\r\n`);
}
// What the main button says where there is no phone to hand over to.
export const actLabel = (a) => (host ? a.label : { contact: 'Save contact file', event: 'Save calendar file' }[a.type] || a.label);
export const canAct = (a) => !!a && (a.type !== 'wifi' || (!!host && (!host.canJoinWifi || host.canJoinWifi())));
