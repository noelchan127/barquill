// The Create screen: a form for what the code should hold, how it looks, and whether it will scan.
import { $, el, button, toast, saveFile, shareImage, canShare, host } from './ui.js';
import { BUILD, GS1_TYPES, VALUES, gs1, looksGs1, widenUpcE } from './payload.js';
import { layout, toSvg, toCanvas, contrast, brightness } from './draw.js';
import { ask } from './scan.js';
import { describe } from './content.js';
import { formatName } from './result.js';

const F = (key, label, more = {}) => ({ key, label, ...more });
const KINDS = {
  link: ['Link', 'link', [F('url', 'Web address', { mode: 'url', hint: 'example.com' })]],
  text: ['Text', 'text', [F('text', 'Text', { area: 4 })]],
  wifi: ['Wi-Fi', 'wifi', [F('ssid', 'Network name'), F('password', 'Password', { off: (f) => f.security === 'nopass' }), F('security', 'Security', { options: [['WPA', 'WPA, WPA2 or WPA3 (usual)'], ['SAE', 'WPA3 only'], ['WEP', 'WEP (very old)'], ['nopass', 'None']] }), F('hidden', 'The network name is hidden', { tick: true })]],
  contact: ['Contact', 'person', [F('first', 'First name', { half: true }), F('last', 'Last name', { half: true }), F('phone', 'Mobile', { mode: 'tel', half: true }), F('phone2', 'Work phone', { mode: 'tel', half: true }), F('email', 'Email', { mode: 'email' }), F('company', 'Company', { half: true }), F('job', 'Job title', { half: true }), F('site', 'Website', { mode: 'url' }), F('address', 'Address'), F('note', 'Note')]],
  email: ['Email', 'mail', [F('to', 'To', { mode: 'email' }), F('subject', 'Subject'), F('body', 'Message', { area: 3 })]],
  phone: ['Phone', 'phone', [F('number', 'Phone number', { mode: 'tel' })]],
  sms: ['Message', 'message', [F('number', 'Phone number', { mode: 'tel' }), F('body', 'Message', { area: 3 })]],
  event: ['Event', 'calendar', [F('title', 'Title'), F('allDay', 'All day', { tick: true }), F('start', 'Starts', { when: true, half: true }), F('end', 'Ends', { when: true, half: true }), F('place', 'Where'), F('details', 'Details', { area: 2 })]],
  place: ['Location', 'pin', [F('lat', 'Latitude', { half: true, hint: '-37.8183' }), F('lon', 'Longitude', { half: true, hint: '144.9671' }), F('name', 'Name of the place')]],
  barcode: ['Barcode', 'bars', [F('value', 'Number or text')]],
};
const SQUARE = [['QRCode', 'QR code'], ['MicroQRCode', 'Micro QR (tiny, little text)'], ['RMQRCode', 'rMQR (long and narrow)'], ['DataMatrix', 'Data Matrix (small parts)'], ['Aztec', 'Aztec (tickets)'], ['PDF417', 'PDF417 (cards, documents)']];
const LINEAR = [['EAN13', 'EAN-13 (shop products)'], ['EAN8', 'EAN-8 (small products)'], ['UPCA', 'UPC-A (US products)'], ['UPCE', 'UPC-E (small US products)'], ['Code128', 'Code 128 (labels, parcels)'], ['Code39', 'Code 39 (industrial)'], ['Code93', 'Code 93'], ['Codabar', 'Codabar (libraries)'], ['ITF14', 'ITF-14 (cartons)'], ['ITF', 'ITF']];
const LEVELS = { QRCode: [['L', 'Low, 7%'], ['M', 'Medium, 15%'], ['Q', 'High, 25%'], ['H', 'Highest, 30%']], MicroQRCode: [['L', 'Low, 7%'], ['M', 'Medium, 15%']], RMQRCode: [['M', 'Medium, 15%'], ['H', 'Highest, 30%']], Aztec: [['10%', 'Low, 10%'], ['23%', 'Medium, 23%'], ['36%', 'High, 36%'], ['50%', 'Highest, 50%']], PDF417: [['1', 'Low'], ['3', 'Medium'], ['5', 'High'], ['6', 'Highest']] };
const QUIET = { QRCode: 4, MicroQRCode: 2, RMQRCode: 2, DataMatrix: 2, Aztec: 2, PDF417: 2 };

let app, kind = 'link', values = {}, square = 'QRCode', linear = 'EAN13', level = 'auto', fg = '#000000', bg = '#ffffff', logo = null, share = 0.18, round = false, size = 1024;
let model = null, made = null, turn = 0;
const format = () => (kind === 'barcode' ? linear : square);
const f = () => (values[kind] = values[kind] || (kind === 'wifi' ? { security: 'WPA' } : {}));

// GS1: what was chosen, or else what the text looks like. Offered for the types used in industry, and wherever the text looks like it.
const mayGs1 = () => (kind === 'text' || kind === 'barcode') && GS1_TYPES.includes(format());
const content = () => (kind === 'text' ? f().text : f().value) || '';
const isGs1 = () => mayGs1() && (f().gs1 ?? looksGs1(content().trim()));
function gs1Tick() { $('gs1Box').hidden = !mayGs1() || !(/^(Code128|DataMatrix)$/.test(format()) || f().gs1 !== undefined || looksGs1(content().trim())); $('gs1').checked = isGs1(); }
// ---------------------------------------------------------------- form
function form() {
  $('kinds').replaceChildren(...Object.entries(KINDS).map(([k, [name, ic]]) => { const b = button(name, () => { kind = k; form(); change(); }, 'kind', ic); b.setAttribute('aria-pressed', String(k === kind)); return b; }));
  const types = kind === 'barcode' ? LINEAR : SQUARE; $('format').replaceChildren(...types.map(([v, n]) => new Option(n, v, false, v === format())));
  $('fields').replaceChildren(...KINDS[kind][2].map(field)); $('fields').onsubmit = (e) => e.preventDefault(); options();
}
function field(d) {
  const v = f(), box = el('label', d.tick ? 'tick' : 'field' + (d.half ? ' half' : '')), set = (x) => { v[d.key] = x; if (!x && /^(text|value)$/.test(d.key)) v.gs1 = undefined; change(); if (d.key === 'security' || d.key === 'allDay') { form(); const again = $('fields').querySelector(`[name="${d.key}"]`); if (again) again.focus(); } }; // the form is redrawn: keep the place
  let i;
  if (d.options) { i = el('select'); i.append(...d.options.map(([val, n]) => new Option(n, val, false, val === v[d.key]))); i.onchange = () => set(i.value); } else if (d.tick) { i = el('input'); i.type = 'checkbox'; i.checked = !!v[d.key]; i.onchange = () => set(i.checked); } else {
    i = el(d.area ? 'textarea' : 'input'); if (d.area) i.rows = d.area; else { i.type = d.when ? (v.allDay ? 'date' : 'datetime-local') : 'text'; if (d.mode) i.inputMode = d.mode; }
    i.value = d.when && v[d.key] ? (v.allDay ? v[d.key].slice(0, 10) : v[d.key].length === 10 ? v[d.key] + 'T09:00' : v[d.key]) : v[d.key] || ''; if (d.when) v[d.key] = i.value;
    i.autocomplete = 'off'; i.autocapitalize = /url|email/.test(d.mode || '') || /ssid|password|value/.test(d.key) ? 'none' : 'sentences'; i.spellcheck = !!d.area; if (d.hint) i.placeholder = d.hint; i.oninput = () => set(i.value); i.disabled = !!(d.off && d.off(v));
  }
  i.name = d.key; box.append(...(d.tick ? [i, el('span', '', d.label)] : [el('span', '', d.label), i])); return box;
}
const plain = () => { $('colourReset').hidden = fg === '#000000' && bg === '#ffffff'; }; // nothing to go back to
function options() {
  const levels = LEVELS[format()]; $('levelBox').hidden = !levels; gs1Tick();
  if (kind === 'barcode') $('fields').querySelector('[name=value]').inputMode = /^(EAN|UPC|ITF)/.test(format()) ? 'numeric' : 'text'; // number keys on a phone
  if (levels) { if (level !== 'auto' && !levels.some((l) => l[0] === level)) level = 'auto'; $('level').replaceChildren(new Option('Automatic (best for this code)', 'auto', false, level === 'auto'), ...levels.map(([v, n]) => new Option(n, v, false, v === level))); }
  $('logoBox').hidden = format() !== 'QRCode'; $('logoTools').hidden = $('logoRemove').hidden = !logo; $('logoAdd').lastChild.textContent = logo ? 'Change logo' : 'Add a logo';
  $('fg').value = fg; $('bg').value = bg; plain(); $('logoSize').value = Math.round(share * 100); $('logoSizeVal').textContent = Math.round(share * 100) + '%'; $('logoRound').checked = round; $('size').value = String(size);
}

// ---------------------------------------------------------------- making
let timer; function change() { clearTimeout(timer); timer = setTimeout(make, 120); }
function nothing(text, isError) { model = made = null; $('preview').replaceChildren(el('p', isError ? 'problem' : 'hint', text)); $('rated').hidden = $('verdict').hidden = $('output').hidden = true; }
async function make() {
  gs1Tick(); const mine = ++turn, fmt = format(), business = isGs1(), r = business ? gs1(content(), fmt) : kind === 'barcode' ? VALUES[fmt]((f().value || '')) : BUILD[kind](f());
  if (r.error !== undefined) { nothing(r.error || { barcode: 'Type a number to see the barcode.' }[kind] || 'Fill in the form to see the code.', !!r.error); return; }
  const levels = LEVELS[fmt], hasLogo = logo && fmt === 'QRCode', extra = fmt === 'DataMatrix' ? 'forceSquare' : '';
  const tries = !levels ? [extra] : level !== 'auto' ? ['ecLevel=' + level] : hasLogo ? ['ecLevel=H', 'ecLevel=Q'] : fmt === 'QRCode' ? ['ecLevel=M', 'ecLevel=Q', 'ecLevel=H', 'ecLevel=L'] : fmt === 'RMQRCode' ? ['ecLevel=M', 'ecLevel=H'] : [''];
  // Accents, curly quotes, ° and the like: say in the code that it is UTF-8. Otherwise the engine picks an older character set,
  // which other scanners take for another one (°C came out as a Chinese character).
  // The other square codes hold Western European letters without a mark, by their standards; only what goes beyond needs one.
  const letters = (fmt === 'QRCode' ? /[^\x00-\x7f]/ : /[^\x00-\xff]/).test(r.text) && /^(QRCode|RMQRCode|DataMatrix|Aztec|PDF417)$/.test(fmt) ? 'eci=UTF-8' : '';
  let out; try { out = (await ask({ type: 'make', text: r.text, format: fmt === 'ITF14' ? 'ITF' : fmt, options: tries.map((o) => [o, letters, business && 'gs1'].filter(Boolean).join()) })).made; } catch (e) { out = [{ error: String(e.message || e) }]; }
  if (mine !== turn) return;
  // Automatic: start from medium and take any stronger level that makes the code no bigger.
  let pick = out.findIndex((m) => !m.error); if (pick < 0) { nothing(business && /AI|GS1|data length/i.test(out[0].error) ? 'That is not valid GS1 data. Check the numbers in brackets and the length of each value.' : tooMuch(fmt, out[0].error), true); return; }
  if (level === 'auto' && !hasLogo && pick === 0) out.forEach((m, i) => { if (!m.error && i < 3 && m.w === out[0].w && m.h === out[0].h) pick = i; });
  const g = out[pick], isLinear = kind === 'barcode', grid = trim(g, isLinear);
  made = { text: r.text, format: fmt, gs1: business, level: (tries[pick].match(/ecLevel=(.+)/) || [])[1] };
  model = { grid, linear: isLinear, quiet: isLinear ? 11 : QUIET[fmt], caption: isLinear ? r.text : '', fg, bg, logo: hasLogo ? { ...logo, share, round } : null };
  const c = toCanvas(model, Math.max(2, Math.min(12, Math.floor(900 / layout(model).w)))); c.setAttribute('role', 'img'); c.setAttribute('aria-label', `${formatName(fmt, business)} preview`);
  $('preview').replaceChildren(c, ...(r.note ? [el('p', 'small', r.note)] : [])); $('rated').hidden = $('output').hidden = false; printAdvice();
  $('verdict').hidden = false; verdict('busy', 'Checking that it scans…'); await check(mine);
}
const tooMuch = (fmt, e) => (/too long|too many|too large|capacity|exceed|fit/i.test(e || '') ? `That is too much for ${formatName(fmt)}. Shorten it${fmt === 'QRCode' ? '' : ', or use a QR code'}.` : fmt === 'MicroQRCode' || fmt === 'RMQRCode' ? `${formatName(fmt)} cannot hold that. Use a QR code instead.` : `This could not be made into a ${formatName(fmt)} code. ${e || ''}`);
// A linear code needs one row of bars; the maker may draw taller end bars and a frame, so take a row from the middle.
function trim(g, isLinear) {
  if (!isLinear) return { w: g.w, h: g.h, dark: (x, y) => g.data[y * g.w + x] < 128 };
  const y = Math.floor(g.h * 0.4) * g.w; let a = 0, b = g.w; while (a < b && g.data[y + a] >= 128) a++; while (b > a && g.data[y + b - 1] >= 128) b--;
  return { w: b - a, h: 1, dark: (x) => g.data[y + a + x] < 128 };
}

// ---------------------------------------------------------------- will it scan?
// The finished picture is read back by the scanner, as it is and the ways real life spoils it.
// Limits measured so that every clean code type passes and codes weakened by a logo, colours or size do not. "small" may
// pass at either of two sizes: one exact size can clash with the picture's pixels, which a moving hand never does for long.
const at = (px, blur, dim, tilt) => (m) => spoil(toCanvas(m, 6), px / 6, blur, dim, tilt);
const TESTS = [['plain', [(m) => toCanvas(m, 6)]], ['small', [at(2.3, 0.5), at(2, 0.5)]], ['blurred', [at(4, 1.2)]], ['dim', [at(4, 0.8, true)]], ['tilted', [(m) => at(4, 0.6, false, made.format === 'PDF417' ? 0.05 : 0.1)(m)]]]; // PDF417 is read in long lines, so every scanner needs it held straight
// Safari cannot blur on a canvas by itself, so there it is worked out here (the same bell curve, sideways and then down).
function soften(g, w, h, blur) {
  const reach = Math.ceil(blur * 3), k = Array.from({ length: 2 * reach + 1 }, (_, i) => Math.exp(-(((i - reach) / blur) ** 2) / 2)), sum = k.reduce((a, b) => a + b);
  g.setTransform(1, 0, 0, 1, 0, 0); const d = g.getImageData(0, 0, w, h), a = d.data, b = new Float32Array(a.length);
  const pass = (from, to, step, along, across, lines) => { for (let l = 0; l < lines; l++) for (let i = 0; i < along; i++) for (let c = 0; c < 3; c++) { let v = 0; for (let j = -reach; j <= reach; j++) v += from[l * across + Math.min(along - 1, Math.max(0, i + j)) * step + c] * k[j + reach]; to[l * across + i * step + c] = v / sum; } };
  pass(a, b, 4, w, w * 4, h); pass(b, a, w * 4, h, 4, w); g.putImageData(d, 0, 0);
}
function spoil(src, scale, blur, dim, tilt = 0) {
  const c = document.createElement('canvas'), pad = 20, w = src.width * scale, h = src.height * scale, over = tilt ? Math.ceil((w + h) * 0.12) : 0; c.width = Math.ceil(w + 2 * (pad + over)); c.height = Math.ceil(h + 2 * (pad + over)); const g = c.getContext('2d');
  g.fillStyle = model.bg; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; const own = 'filter' in g; if (own) g.filter = `blur(${blur}px)`; g.translate(c.width / 2, c.height / 2); g.rotate(tilt); g.drawImage(src, -w / 2, -h / 2, w, h); if (!own) soften(g, c.width, c.height, blur);
  if (dim) { g.setTransform(1, 0, 0, 1, 0, 0); if ('filter' in g) g.filter = 'none'; const d = g.getImageData(0, 0, c.width, c.height); let z = 7; for (let i = 0; i < d.data.length; i += 4) { z = (z * 1103515245 + 12345) & 0x7fffffff; const n = ((z >> 12) % 17) - 8; for (let k = 0; k < 3; k++) d.data[i + k] = d.data[i + k] * 0.42 + 55 + n; } g.putImageData(d, 0, 0); }
  return c;
}
const digits = (s) => s.replace(/\D/g, '');
function same(c) {
  if (c.text === made.text) return true;
  if (made.format === 'UPCA') return digits(c.text) === '0' + made.text; if (made.format === 'UPCE') return digits(c.text) === '0' + widenUpcE(made.text) + made.text[7]; // read back in its long form
  return c.text.replace(/\r\n/g, '\n') === made.text.replace(/\r\n/g, '\n');
}
async function check(mine) {
  const failed = []; let unused = 1;
  for (const [name, ways] of TESTS) {
    let hit;
    for (const way of ways) {
      let codes = []; try { const bitmap = await createImageBitmap(way(model)); codes = (await ask({ type: 'check', bitmap, gs1: made.gs1 }, [bitmap])).codes; } catch { /* counts as unread */ }
      if (mine !== turn) return; hit = codes.find(same); if (hit) break;
    }
    if (!hit) failed.push(name); else if (name === 'plain' && hit.unused !== undefined) unused = hit.unused;
    if (name === 'plain' && !hit) break;
  }
  const why = [], k = contrast(fg, bg), light = brightness(fg) > brightness(bg);
  if (failed.includes('plain')) { verdict('bad', 'Won’t scan', [k < 3 ? 'The two colours are too alike. Make the code darker or the background lighter.' : model.logo ? 'The logo covers too much. Make it smaller, or choose stronger error correction.' : k < 4.5 || brightness(fg) > brightness(bg) ? 'Use a darker code on a lighter background.' : 'Some of the characters could not be read back. Try another code type.']); return; }
  if (light) why.push('Light on dark: many scanners cannot read this. Swap the colours.'); else if (k < 4.5) why.push('The colours are close together, so it may fail in poor light.');
  if (model.logo && unused < 0.3) why.push('The logo uses up most of the error correction, so a scratch or dirt could stop it scanning. Make it smaller.');
  const n = { small: 'when small', blurred: 'when blurred', dim: 'in poor light', tilted: 'at an angle' }, f2 = failed.map((x) => n[x]); if (f2.length) why.push(`It did not scan ${f2.length > 1 ? f2.slice(0, -1).join(', ') + ' or ' + f2.at(-1) : f2[0]}. Print it larger${model.logo ? ', or make the logo smaller' : ''}.`);
  verdict(why.length ? 'risky' : 'good', why.length ? 'Risky' : 'Reliable', why.length ? why : ['It scanned as it is, and when small, blurred, dim and tilted.']);
}
function verdict(look, title, lines = []) { const v = $('verdict'); v.className = 'verdict ' + look; v.replaceChildren(el('strong', '', title), ...lines.map((l) => el('span', '', l))); v.dataset.result = title; }
const cellMm = () => (model.linear ? 0.33 : 0.4);
function printAdvice() {
  const l = layout(model), w = Math.ceil(l.w * cellMm()), h = Math.ceil(l.h * cellMm()), lv = made.level && (LEVELS[made.format] || []).find((x) => x[0] === made.level);
  $('printSize').textContent = `Print it at least ${w} × ${h} mm, including the blank edge.${model.linear ? '' : ` To scan from 1 metre away, make it about ${Math.max(100, w)} mm wide.`}${level === 'auto' && lv ? ` Error correction chosen: ${lv[1].toLowerCase()}.` : ''}`;
}

// ---------------------------------------------------------------- saving
const fileName = (ext) => { const i = made.text.replace(/^(https?:\/\/(www\.)?|WIFI:|mailto:|tel:|geo:|SMSTO:)/i, ''); const t = kind === 'wifi' ? f().ssid : kind === 'contact' ? [f().first, f().last, !f().first && !f().last && f().company].filter(Boolean).join(' ') : kind === 'event' ? f().title : i; return `${kind === 'barcode' ? 'barcode' : 'code'}-${(t || '').normalize('NFKC').replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'barquill'}.${ext}`; };
function png() { const l = layout(model), c = toCanvas(model, Math.max(1, Math.round(size / l.w))); return new Promise((r) => { c.toBlob(r, 'image/png'); }); }
// The code is noted when saving starts: the form may change while a Save dialog is open.
const remember = (x) => { if (x && app.saving()) app.history.add({ text: x.text, format: x.format, gs1: x.gs1, source: 'Created' }); };
async function savePng() { if (!model) return; const x = made, name = fileName('png'), b = await png(); if (await saveFile(name, 'image/png', new Uint8Array(await b.arrayBuffer()))) remember(x); }
async function saveSvg() { if (!model) return; const x = made; if (await saveFile(fileName('svg'), 'image/svg+xml', toSvg(model, cellMm()))) remember(x); }
async function copyPicture() { if (!model) return; const x = made; try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': png() })]); toast('Picture copied'); remember(x); } catch { toast('Could not copy the picture. Save it instead.'); } }
async function sharePicture() { if (!model) return; const x = made; if (await shareImage(fileName('png'), await png())) remember(x); }

async function addLogo(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image(); await new Promise((ok, no) => { image.onload = ok; image.onerror = no; image.src = url; });
    const w = image.naturalWidth || 300, h = image.naturalHeight || 300, k = Math.min(1, 512 / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k)); c.getContext('2d').drawImage(image, 0, 0, c.width, c.height);
    logo = { image: c, data: c.toDataURL('image/png') }; options(); change();
  } catch { toast('That picture could not be opened. Try a PNG or JPG.'); } finally { URL.revokeObjectURL(url); }
}
// The form that holds this content, if filling it in gives the same code again; otherwise it is edited as plain text, so
// that nothing in it is lost.
const day = (ms) => new Date(ms).toISOString().slice(0, 10), minute = (ms) => new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const REFILL = {
  link: (a, text) => ({ url: text }), phone: (a) => ({ number: a.number }), sms: (a) => ({ number: a.number, body: a.body }), email: (a) => ({ to: a.to, subject: a.subject, body: a.body }), place: (a) => ({ lat: a.lat, lon: a.lon, name: a.place }),
  wifi: (a) => ({ ssid: a.ssid, password: a.password, security: { open: 'nopass', sae: 'SAE' }[a.security] || 'WPA', hidden: a.hidden }),
  contact: (a) => ({ first: a.first, last: a.last, phone: a.phones[0], phone2: a.phones[1], email: a.emails[0], company: a.company, job: a.job, site: a.sites[0], address: a.address, note: a.note }),
  event: (a) => ({ title: a.title, place: a.place, details: a.details, allDay: a.allDay, start: a.allDay ? day(a.start) : minute(a.start), end: a.allDay ? day(a.end - 86400000) : minute(a.end) }),
};
function refill(text) {
  const i = describe(text), to = REFILL[i.kind]; if (!to || !i.act) return null;
  try { const v = to(i.act, text), r = BUILD[i.kind](v), exact = i.kind === 'contact' || i.kind === 'event'; return r.text && (r.text === text || (!exact && JSON.stringify(describe(r.text)) === JSON.stringify(i))) ? [i.kind, v] : null; } catch { return null; }
}
// From History: the same content again, in the same kind of code where it can be made.
export function fill(x) {
  const line = LINEAR.find((l) => l[0] === x.format), sq = SQUARE.find((l) => l[0] === x.format); kind = line ? 'barcode' : 'text';
  // Up to 1.1.0 it was not noted whether a code was GS1: a scanned one that looks like it was, but a made one was plain text.
  const was = x.gs1 ?? (looksGs1(x.text) && x.source !== 'Created'), business = was === looksGs1(x.text) ? undefined : was; // undefined: goes by the text, also when it is edited
  // Older entries hold a scanned UPC-E as the UPC-A it stands for.
  if (line) { const long = x.format === 'UPCE' && x.text.length > 8; linear = long ? 'UPCA' : x.format; values.barcode = { value: long ? x.text.slice(-12) : x.text, gs1: business }; } else { square = sq ? x.format : 'QRCode'; const r = refill(x.text); if (r) { [kind] = r; values[kind] = r[1]; } else values.text = { text: x.text, gs1: business }; }
  form(); make(); if (!line && !sq) toast(`Barquill cannot make ${formatName(x.format)}, so this is a QR code with the same content`);
}
export function enter() { if (!$('kinds').children.length) { form(); change(); } }
export function setUp(shared) {
  app = shared;
  $('format').onchange = () => { if (kind === 'barcode') linear = $('format').value; else square = $('format').value; options(); change(); };
  $('gs1').onchange = () => { f().gs1 = $('gs1').checked; change(); };
  $('level').onchange = () => { level = $('level').value; change(); }; $('fg').oninput = () => { fg = $('fg').value; plain(); change(); }; $('bg').oninput = () => { bg = $('bg').value; plain(); change(); };
  $('colourReset').onclick = () => { fg = '#000000'; bg = '#ffffff'; options(); change(); };
  $('logoAdd').onclick = () => $('logoFile').click(); $('logoFile').onchange = () => { const x = $('logoFile').files[0]; $('logoFile').value = ''; if (x) addLogo(x); }; $('logoRemove').onclick = () => { logo = null; options(); change(); };
  $('logoSize').oninput = () => { share = $('logoSize').value / 100; $('logoSizeVal').textContent = $('logoSize').value + '%'; change(); }; $('logoRound').onchange = () => { round = $('logoRound').checked; change(); }; $('size').onchange = () => { size = Number($('size').value); };
  $('savePng').onclick = savePng; $('saveSvg').onclick = saveSvg; $('copyPng').onclick = copyPicture; $('copyPng').hidden = !!host || !window.ClipboardItem; $('sharePng').onclick = sharePicture; $('sharePng').hidden = !canShare;
}
