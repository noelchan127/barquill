// Works out what a scanned text is (link, Wi-Fi, contact, event, ...) and gives it as fields to show and act on.
// Result: { kind, label, title, lines: [[name, value, secret?]], note?, act?: { type, label, ...data } }
// Nothing here acts by itself; anything not clearly recognised stays plain text.

// In one pass, so that an escaped backslash followed by an n stays that. Wi-Fi has no line breaks: there \n is just an n.
const unescape = (s) => s.replace(/\\(.)/gs, (_, c) => (c === 'n' || c === 'N' ? '\n' : c));
const literal = (s) => s.replace(/\\(.)/gs, '$1');
const split = (s, at) => { const out = ['']; for (const m of s.matchAll(/\\.|[^]/gs)) if (m[0] === at) out.push(''); else out[out.length - 1] += m[0]; return out; };
const decode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
const keep = (lines) => lines.filter((l) => l[1]);

// "KEY:value;KEY:value;;" with \ before a literal ; : , or \ (Wi-Fi, MECARD, MATMSG)
function semicolonFields(text) {
  const out = [];
  for (const m of text.matchAll(/([A-Za-z0-9-]+):((?:\\.|[^\\;])*)(?:;|$)/gs)) out.push([m[1].toUpperCase(), m[2]]);
  return out;
}
const one = (fields, key) => { const f = fields.find((x) => x[0] === key); return f ? unescape(f[1]) : ''; };
const all = (fields, key) => fields.filter((x) => x[0] === key).map((x) => unescape(x[1])).filter(Boolean);

function wifi(text) {
  // Quotes round a value are packing, unless they are escaped: then they belong to it.
  const f = semicolonFields(text.slice(5)), plain = (key) => { const raw = (f.find((x) => x[0] === key) || ['', ''])[1], q = /^"((?:\\.|[^\\])*)"$/s.exec(raw); return literal(q ? q[1] : raw); }, ssid = plain('S');
  if (!ssid) return null;
  const password = plain('P'), raw = (one(f, 'T') || (password ? 'WPA' : 'nopass')).toUpperCase();
  const security = /^(NOPASS|OPEN)?$/.test(raw) ? 'open' : /SAE|WPA3/.test(raw) ? 'sae' : /WEP/.test(raw) ? 'wep' : /EAP/.test(raw) ? 'eap' : 'wpa';
  const hidden = /^(true|1|yes)$/i.test(one(f, 'H')), odd = (security === 'wpa' && !/^([\x20-\x7e]{8,63}|[0-9a-f]{64})$/i.test(password)) || (security === 'sae' && !password);
  const joinable = security === 'open' || (!odd && /^[\x20-\x7e]{1,63}$/.test(password)); // what Android accepts
  return {
    kind: 'wifi', label: 'Wi-Fi', title: ssid,
    lines: keep([['Security', { open: 'None (open network)', sae: 'WPA3', wep: 'WEP (old and weak)', eap: 'Work or school sign-in', wpa: 'WPA/WPA2' }[security]], ['Password', password, true], ['Hidden network', hidden ? 'Yes' : '']]),
    note: odd ? 'Wi-Fi passwords have 8 to 63 plain characters, so this code may be wrong.' : '',
    act: security === 'wep' || security === 'eap' || !joinable ? null : { type: 'wifi', label: 'Join', ssid, password, security, hidden },
  };
}

// ---------------------------------------------------------------- vCard and iCalendar lines
function quotedPrintable(s, charset) {
  const bytes = [];
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(s.substr(i + 1, 2))) { bytes.push(parseInt(s.substr(i + 1, 2), 16)); i += 2; } else bytes.push(...new TextEncoder().encode(s[i]));
  }
  try { return new TextDecoder(charset || 'utf-8').decode(new Uint8Array(bytes)); } catch { return new TextDecoder().decode(new Uint8Array(bytes)); }
}
function contentLines(text) {
  const flat = text.replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, ''), rows = [];
  for (const line of flat.split('\n')) {
    const last = rows[rows.length - 1];
    if (last && /QUOTED-PRINTABLE/i.test(last.split(':')[0]) && last.endsWith('=')) rows[rows.length - 1] = last.slice(0, -1) + line; else rows.push(line);
  }
  return rows.map((row) => {
    const m = /^(?:[\w-]+\.)?([\w-]+)((?:;(?:"[^"]*"|[^":;])*)*):(.*)$/s.exec(row.trim());
    if (!m) return null;
    const params = {};
    for (const p of m[2].split(';').slice(1)) { const [k, v] = p.split('='); if (v === undefined) params.TYPE = [params.TYPE, k].filter(Boolean).join(','); else params[k.toUpperCase()] = [params[k.toUpperCase()], v.replace(/"/g, '')].filter(Boolean).join(','); }
    const value = /QUOTED-PRINTABLE/i.test(m[2]) ? quotedPrintable(m[3], params.CHARSET) : m[3];
    return { name: m[1].toUpperCase(), params, value };
  }).filter(Boolean);
}
const pieces = (value) => split(value, ';').map((x) => unescape(x).trim());

function contactResult(c) {
  if (!c.name && !c.phones.length && !c.emails.length && !c.company) return null;
  return {
    kind: 'contact', label: 'Contact', title: c.name || c.company || c.phones[0] || c.emails[0],
    lines: keep([['Job', [c.job, c.name ? c.company : ''].filter(Boolean).join(', ')], ...c.phones.map((p) => ['Phone', p]), ...c.emails.map((e) => ['Email', e]), ...c.sites.map((s) => ['Website', s]), ['Address', c.address], ['Birthday', c.birthday], ['Note', c.note]]),
    act: { type: 'contact', label: 'Add contact', ...c },
  };
}
function vcard(text) {
  const rows = contentLines(text), get = (n) => (rows.find((r) => r.name === n) || { value: '' }).value, many = (n) => rows.filter((r) => r.name === n).map((r) => unescape(r.value).replace(/^(tel|mailto):/i, '').trim()).filter(Boolean);
  const n = pieces(get('N'));
  return contactResult({
    name: unescape(get('FN')).trim() || [n[3], n[1], n[2], n[0], n[4]].filter(Boolean).join(' '), company: pieces(get('ORG')).filter(Boolean).join(', '), job: unescape(get('TITLE')),
    phones: many('TEL'), emails: many('EMAIL'), sites: many('URL'), address: pieces(get('ADR')).filter(Boolean).join(', '), birthday: get('BDAY'), note: unescape(get('NOTE')), first: n[1] || '', last: n[0] || '',
  });
}
function mecard(text) {
  const f = semicolonFields(text.slice(7)), raw = (f.find((x) => x[0] === 'N') || ['', ''])[1]; const named = split(raw, ',').map((x) => unescape(x).trim());
  return contactResult({ name: named.length > 1 ? [named[1], named[0]].filter(Boolean).join(' ') : named[0], company: one(f, 'ORG'), job: one(f, 'TITLE'), phones: all(f, 'TEL'), emails: all(f, 'EMAIL'), sites: all(f, 'URL'), address: one(f, 'ADR').split(',').map((x) => x.trim()).filter(Boolean).join(', '), birthday: one(f, 'BDAY'), note: one(f, 'NOTE') });
}

// Calendar time to milliseconds. "Z" is UTC, a named zone is looked up, anything else is the phone's own time.
function calendarTime(row) {
  const m = row && /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(row.value.trim());
  if (!m) return null;
  const n = m.slice(1, 7).map((x) => Number(x || 0)), utc = Date.UTC(n[0], n[1] - 1, n[2], n[3], n[4], n[5]);
  if (!m[4]) return { ms: utc, day: true };
  if (m[7]) return { ms: utc };
  if (row.params.TZID) {
    try {
      const f = new Intl.DateTimeFormat('en-US', { timeZone: row.params.TZID, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
      const shown = (t) => { const p = Object.fromEntries(f.formatToParts(t).map((x) => [x.type, Number(x.value)])); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second); };
      let t = utc; for (let i = 0; i < 2; i++) t += utc - shown(t);
      return { ms: t };
    } catch { return { ms: new Date(n[0], n[1] - 1, n[2], n[3], n[4], n[5]).getTime(), unsureZone: true }; }
  }
  return { ms: new Date(n[0], n[1] - 1, n[2], n[3], n[4], n[5]).getTime() };
}
function duration(value) {
  const m = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value || '');
  return m ? ((((Number(m[1] || 0) * 7 + Number(m[2] || 0)) * 24 + Number(m[3] || 0)) * 60 + Number(m[4] || 0)) * 60 + Number(m[5] || 0)) * 1000 : 0;
}
function event(text) {
  const body = /BEGIN:VEVENT([\s\S]*?)(?:END:VEVENT|$)/i.exec(text);
  if (!body) return null;
  const rows = contentLines(body[1].replace(/BEGIN:VALARM[\s\S]*?(?:END:VALARM|$)/gi, '')), row = (n) => rows.find((r) => r.name === n), get = (n) => unescape((row(n) || { value: '' }).value);
  const start = calendarTime(row('DTSTART')), day = 86400000;
  if (!start) return null;
  const end = calendarTime(row('DTEND')) || { ms: start.ms + (duration((row('DURATION') || {}).value) || (start.day ? day : 0)) };
  const date = (t, zone) => new Date(t).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', ...zone }), time = (t) => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const utc = { timeZone: 'UTC' }, lastDay = Math.max(start.ms, end.ms - day);
  const when = start.day ? date(start.ms, utc) + (lastDay > start.ms ? ' to ' + date(lastDay, utc) : '') + ', all day'
    : `${date(start.ms)}, ${time(start.ms)}${end.ms > start.ms ? ' to ' + (date(end.ms) === date(start.ms) ? '' : date(end.ms) + ', ') + time(end.ms) : ''}`;
  const repeats = !!row('RRULE'), notes = [start.unsureZone && 'The time zone was not recognised, so check the time.', repeats && 'This event repeats; only the first one is added.'].filter(Boolean).join(' ');
  return {
    kind: 'event', label: 'Calendar event', title: get('SUMMARY') || 'Untitled event', note: notes,
    lines: keep([['When', when], ['Where', get('LOCATION')], ['Details', get('DESCRIPTION')]]),
    act: { type: 'event', label: 'Add to calendar', title: get('SUMMARY'), place: get('LOCATION'), details: get('DESCRIPTION'), start: start.ms, end: end.ms, allDay: !!start.day },
  };
}

// ---------------------------------------------------------------- links and messages
function link(text) {
  const address = /^urlto:/i.test(text) ? text.replace(/^urlto:(?:[^:]*:(?=https?:))?/i, '') : /^www\./i.test(text) ? 'https://' + text : text;
  let u; try { u = new URL(address); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || /\s/.test(address)) return null;
  const notes = [];
  if (u.username || u.password) notes.push(`The part before the @ is not the website. This goes to ${u.hostname}.`);
  if (/(^|\.)xn--/.test(u.hostname)) notes.push('The address uses look-alike or foreign letters.');
  if (/^[\d.]+$|^\[/.test(u.hostname)) notes.push('The address is a bare number, which real websites rarely use.');
  if (u.protocol === 'http:') notes.push('Not encrypted (http).');
  return { kind: 'link', label: 'Link', title: u.hostname, lines: [['Full link', address]], note: notes.join(' '), act: { type: 'open', label: 'Open', url: u.href } };
}
function email(to, subject, body) {
  if (!to && !subject && !body) return null;
  return { kind: 'email', label: 'Email', title: to || 'New email', lines: keep([['Subject', subject], ['Message', body]]), act: { type: 'email', label: 'Write email', to, subject, body } };
}
function query(q) { return Object.fromEntries((q || '').split('&').map((p) => { const i = p.indexOf('='); return i < 0 ? [p.toLowerCase(), ''] : [p.slice(0, i).toLowerCase(), decode(p.slice(i + 1))]; })); }

function recognise(text) {
  let m;
  if (/^wifi:/i.test(text)) return wifi(text);
  if (/^begin:vcard/i.test(text)) return vcard(text);
  if (/^mecard:/i.test(text)) return mecard(text);
  if (/^begin:(vcalendar|vevent)/i.test(text)) return event(text);
  if (/^matmsg:/i.test(text)) { const f = semicolonFields(text.slice(7)); return email(one(f, 'TO'), one(f, 'SUB'), one(f, 'BODY')); }
  if ((m = /^mailto:([^?]*)(?:\?(.*))?$/is.exec(text))) { const q = query(m[2]); return email(decode(m[1]) || q.to, q.subject, q.body); }
  if ((m = /^tel:(.+)$/i.exec(text))) { const n = decode(m[1]); return /^[+\d*#(][\d\s().*#,;+-]*$/.test(n) ? { kind: 'phone', label: 'Phone number', title: n, lines: [], act: { type: 'phone', label: 'Call', number: n } } : null; }
  if ((m = /^(?:sms|smsto|mms|mmsto):([+\d\s().-]+)(?:([:?&])(.*))?$/is.exec(text))) { const tail = m[3] || '', body = m[2] === ':' || !tail.includes('=') ? tail : query(tail).body || ''; return { kind: 'sms', label: 'Text message', title: m[1].trim(), lines: keep([['Message', body]]), act: { type: 'sms', label: 'Write message', number: m[1].trim(), body } }; }
  if ((m = /^geo:(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)[^?]*(?:\?(.*))?$/i.exec(text))) {
    if (Math.abs(m[1]) > 90 || Math.abs(m[2]) > 180) return null;
    // A plus is a space there; a real plus is written %2B. "geo:0,0?q=…" is how Android asks for an address, or for a pin given
    // as "latitude,longitude(name)"; other apps write the pin's position in front as well.
    let [, lat, lon] = m, place = decode((/(?:^|&)q=([^&]*)/i.exec(m[3] || '') || ['', ''])[1].replace(/\+/g, ' ')).trim(), nowhere = !Number(lat) && !Number(lon) && !!place;
    const pin = /^(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)\s*(?:\((.*)\))?$/s.exec(place);
    if (pin && Math.abs(pin[1]) <= 90 && Math.abs(pin[2]) <= 180) { [, lat, lon] = pin; place = (pin[3] || '').trim(); nowhere = false; }
    return { kind: 'place', label: 'Location', title: place || `${lat}, ${lon}`, lines: place && !nowhere ? [['Position', `${lat}, ${lon}`]] : [], act: { type: 'place', label: 'Show on map', lat, lon, place } };
  }
  if ((m = /^otpauth:\/\/(?:totp|hotp)\/([^?]*)\?(.*)$/i.exec(text))) { const q = query(m[2]); return { kind: 'otp', label: 'Two-step login code', title: q.issuer || decode(m[1]), lines: keep([['Account', decode(m[1])], ['Secret key', q.secret, true]]), note: 'Scan this in your authenticator app. Anyone with the key can make your login codes.' }; }
  if (/^(https?:\/\/|www\.|urlto:)/i.test(text)) return link(text);
  return null;
}

export function describe(text, format = '') {
  const t = text.trim();
  let r = null;
  try { r = recognise(t); } catch { /* badly made code: show it as it is */ }
  if (r) return { ...r, title: r.title.trim(), act: r.act || null };
  if (/^(EAN|UPC|ISBN)/.test(format)) return { kind: 'product', label: /^97[89]\d{10}$/.test(t) ? 'Book number (ISBN)' : 'Product number', title: t, lines: [], act: null };
  if (/^(Code|Codabar|ITF|PZN|DataBar|Telepen|DXFilm)/.test(format)) return { kind: 'barcode', label: 'Barcode', title: text, lines: [], act: null };
  return { kind: 'text', label: 'Text', title: text, lines: [], act: null };
}
