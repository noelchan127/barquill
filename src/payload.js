// Turns the Create form into the text inside a code, and checks barcode values. Each function returns { text } or { error }.
const esc = (s) => s.replace(/([\\;,:"])/g, '\\$1');           // Wi-Fi
const line = (s) => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1'); // vCard and calendar
const t = (f, k) => (f[k] || '').trim();
const need = (text) => ({ error: text });
// Null if there is anything a phone number cannot have: dropping letters would quietly give another number ("13 CATS" as 13,
// "… ext 5" with a 5 at the end). Invisible marks that come along when copying are ignored, and so is the (0) in +61 (0)3 ….
const number = (s) => { const v = s.replace(/\p{Cf}/gu, '').replace(/^(\s*\+\d+\s*)\(0\)/, '$1'); return /[^\d\s+*#().\u2010-\u2015-]/.test(v) || (v.trim() && !/\d/.test(v)) ? null : v.replace(/[^\d+*#]/g, ''); };
const WRONG_NUMBER = 'A phone number can only have digits, spaces and + * # ( ) . or -. Leave out letters and extensions.';
const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, '');

export const BUILD = {
  link(f) {
    let u = t(f, 'url').replace(/\s/g, '%20'); if (!u) return need(''); // a space would end the link for most scanners
    if (/^[^\s@/:?#]+@[^\s@/:?#]+\.[^\s@/:?#]+$/.test(u)) return need('That looks like an email address. Choose Email above for that.');
    // "example.com:8080" is a website with a port, not a link of the kind "example.com:".
    if (/^localhost(:\d+)?([/?#]|$)/i.test(u)) u = 'http://' + u; else if (/^[^/?#:@\s]+\.[^/?#:@\s]+:\d+([/?#]|$)/.test(u) || !/^[a-z][a-z0-9+.-]*:/i.test(u)) u = 'https://' + u;
    if (/^(javascript|data|vbscript|file|blob|about):/i.test(u)) return need('That kind of link is blocked by phones and browsers, so it would not open. To store it anyway, use Text.');
    try { const x = new URL(u); if (/^https?:$/.test(x.protocol) && !/^localhost$|\./.test(x.hostname)) return need('That link looks incomplete. Check the website name.'); } catch { return need('That is not a working link. Check for spaces or missing parts.'); }
    return { text: u };
  },
  text(f) { return f.text ? { text: f.text } : need(''); },
  wifi(f) {
    const s = f.ssid || ''; if (!s) return need('');
    const open = f.security === 'nopass', p = f.password || '';
    if (!open && !p) return need('Enter the Wi-Fi password, or choose “None” for an open network.');
    // As content.js judges them when scanned. WPA2 takes plain characters or a 64-digit key; WPA3 alone also takes others.
    if (!open && f.security !== 'WEP' && !/^[0-9a-f]{64}$/i.test(p) && (p.length < 8 || p.length > 63)) return need('Wi-Fi passwords have 8 to 63 characters.');
    if (!open && f.security !== 'WEP' && f.security !== 'SAE' && !/^[\x20-\x7e]*$/.test(p)) return need('Wi-Fi passwords cannot have accents, emoji or other scripts. Check it for a typing mistake.');
    return { text: `WIFI:T:${f.security || 'WPA'};S:${esc(s)};${open ? '' : `P:${esc(p)};`}${f.hidden ? 'H:true;' : ''};` };
  },
  contact(f) {
    const first = t(f, 'first'), last = t(f, 'last'), full = [first, last].filter(Boolean).join(' ') || t(f, 'company');
    if (!full) return need(''); const rows = ['BEGIN:VCARD', 'VERSION:3.0', `N:${line(last)};${line(first)};;;`, `FN:${line(full)}`];
    const put = (name, k) => { if (t(f, k)) rows.push(`${name}:${line(t(f, k))}`); };
    put('ORG', 'company'); put('TITLE', 'job'); put('TEL;TYPE=CELL', 'phone'); put('TEL;TYPE=WORK', 'phone2'); put('EMAIL', 'email'); put('URL', 'site');
    if (t(f, 'address')) rows.push(`ADR:;;${line(t(f, 'address'))};;;;`);
    put('NOTE', 'note');
    return { text: [...rows, 'END:VCARD'].join('\r\n') };
  },
  email(f) {
    const to = t(f, 'to'); if (!to) return need(''); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return need('That email address is incomplete.');
    const q = [['subject', t(f, 'subject')], ['body', t(f, 'body')]].filter((x) => x[1]).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
    return { text: `mailto:${to}${q ? '?' + q : ''}` };
  },
  phone(f) { const n = number(t(f, 'number')); if (n === null) return need(WRONG_NUMBER); return n ? { text: 'tel:' + n } : need(''); },
  sms(f) { const n = number(t(f, 'number')); if (n === null) return need(WRONG_NUMBER); return n ? { text: `SMSTO:${n}:${t(f, 'body')}` } : need(''); },
  event(f) {
    if (!t(f, 'title') || !f.start) return need('');
    const rows = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', `SUMMARY:${line(t(f, 'title'))}`], end = f.end || f.start;
    if (f.allDay) {
      const d = (s, more) => { const x = new Date(s.slice(0, 10) + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + more); return x.toISOString().slice(0, 10).replace(/-/g, ''); };
      if ([f.start, end].some((s) => Number.isNaN(Date.parse(s.slice(0, 10) + 'T00:00:00Z')))) return need('Check the date.');
      if (end.slice(0, 10) < f.start.slice(0, 10)) return need('The event ends before it starts.');
      rows.push(`DTSTART;VALUE=DATE:${d(f.start, 0)}`, `DTEND;VALUE=DATE:${d(end, 1)}`);
    } else {
      const a = new Date(f.start).getTime(), b = f.end ? new Date(f.end).getTime() : a + 3600000;
      if (Number.isNaN(a) || Number.isNaN(b)) return need('Check the date and time.');
      if (b < a) return need('The event ends before it starts.');
      rows.push(`DTSTART:${stamp(a)}`, `DTEND:${stamp(b)}`);
    }
    if (t(f, 'place')) rows.push(`LOCATION:${line(t(f, 'place'))}`); if (t(f, 'details')) rows.push(`DESCRIPTION:${line(t(f, 'details'))}`);
    return { text: [...rows, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n') };
  },
  place(f) {
    const both = t(f, 'lat').match(/^(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)$/), lat = both ? both[1] : t(f, 'lat'), lon = both ? both[2] : t(f, 'lon');
    if (!lat || !lon) return need(''); if (!/^-?\d+(\.\d+)?$/.test(lat) || !/^-?\d+(\.\d+)?$/.test(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return need('Latitude goes from -90 to 90 and longitude from -180 to 180.');
    return { text: `geo:${lat},${lon}${t(f, 'name') ? '?q=' + encodeURIComponent(t(f, 'name')) : ''}` };
  },
};

// ---------------------------------------------------------------- barcodes
export const checkDigit = (digits) => (10 - ([...digits].reverse().reduce((s, d, i) => s + d * (i % 2 ? 1 : 3), 0) % 10)) % 10;
function retail(name, length) {
  return (raw) => {
    const v = raw.replace(/[\s-]/g, ''); if (!v) return need('');
    if (!/^\d+$/.test(v)) return need(`${name} holds digits only.`);
    if (v.length === length - 1) return { text: v + checkDigit(v), note: `Check digit ${checkDigit(v)} added.` };
    if (v.length !== length) return need(`${name} needs ${length - 1} or ${length} digits. This has ${v.length}.`);
    const c = checkDigit(v.slice(0, -1)); return c === Number(v.at(-1)) ? { text: v } : need(`The last digit should be ${c}. Check the number for a typing mistake.`);
  };
}
export function widenUpcE(v) { // UPC-E (8 digits) to the UPC-A it stands for
  const d = v.slice(1, 7), e = d[5];
  return v[0] + (e < '3' ? d.slice(0, 2) + e + '0000' + d.slice(2, 5) : e === '3' ? d.slice(0, 3) + '00000' + d.slice(3, 5) : e === '4' ? d.slice(0, 4) + '00000' + d[4] : d.slice(0, 5) + '0000' + e);
}
// The opposite: the eight digits printed under a UPC-E, from its long form (UPC-A, or EAN-13 with a leading zero). Null if there is none.
export function narrowUpcE(long) {
  if (!/^0?[01]\d{11}$/.test(long)) return null;
  const t = long.slice(-12), maker = t.slice(1, 6), item = t.slice(6, 11);
  const six = /[0-2]00$/.test(maker) && item.startsWith('00') ? maker.slice(0, 2) + item.slice(2) + maker[2] : maker.endsWith('00') && item.startsWith('000') ? maker.slice(0, 3) + item.slice(3) + '3' : maker.endsWith('0') && item.startsWith('0000') ? maker.slice(0, 4) + item[4] + '4' : /^0000[5-9]$/.test(item) ? maker + item[4] : null;
  return six && t[0] + six + t[11];
}
const ascii = (name, ok, hint) => (raw) => (!raw ? need('') : ok.test(raw) ? { text: raw } : need(`${name} holds ${hint}.`));
export const VALUES = {
  EAN13: retail('EAN-13', 13), EAN8: retail('EAN-8', 8), UPCA: retail('UPC-A', 12), ITF14: retail('ITF-14', 14),
  UPCE(raw) {
    let v = raw.replace(/[\s-]/g, ''); if (!v) return need(''); if (!/^\d+$/.test(v)) return need('UPC-E holds digits only.');
    if (v.length === 6) v = '0' + v; if (v.length !== 7 && v.length !== 8) return need(`UPC-E needs 6 to 8 digits. This has ${v.length}.`);
    if (v[0] > '1') return need('An 8-digit UPC-E starts with 0 or 1.');
    const c = String(checkDigit(widenUpcE(v))); if (v.length === 8 && v[7] !== c) return need(`The last digit should be ${c}. Check the number for a typing mistake.`);
    return { text: v.slice(0, 7) + c, note: v.length === 7 ? `Check digit ${c} added.` : '' };
  },
  Code128: ascii('Code 128', /^[\x00-\x7f]{1,80}$/, 'up to 80 plain letters, digits and signs, without accents or other scripts'),
  Code39: ascii('Code 39', /^[0-9A-Z. $/+%-]{1,50}$/, 'capital letters, digits and - . $ / + % or spaces, up to 50'),
  Code93: ascii('Code 93', /^[0-9A-Z. $/+%-]{1,60}$/, 'capital letters, digits and - . $ / + % or spaces, up to 60'),
  Codabar(raw) { const v = raw.toUpperCase().trim(); if (!v) return need(''); const full = /^[A-D].+[A-D]$/.test(v) ? v : `A${v}B`; return /^[A-D][0-9$:/.+-]{1,50}[A-D]$/.test(full) ? { text: full, note: full !== v ? 'Start and stop letters A and B added.' : '' } : need('Codabar holds digits and - $ : / . + only.'); },
  ITF(raw) { const v = raw.replace(/\s/g, ''); if (!v) return need(''); if (!/^\d{2,60}$/.test(v)) return need('ITF holds 2 to 60 digits.'); return v.length % 2 ? need('ITF needs an even number of digits. Add a 0 at the front.') : { text: v }; },
};

// ---------------------------------------------------------------- GS1 (cartons, medicines, freight)
// Written as printed under such codes: each part's number in brackets, then its value, for example (01)…(17)…(10)….
export const GS1_TYPES = ['Code128', 'QRCode', 'RMQRCode', 'DataMatrix', 'Aztec']; // those the engine can make as GS1
const GS1 = /^(?:\(\d{2,4}\)[^()]+)+$/;
// Only what can hardly be anything else counts by itself: a full shipping or product number first. "(03) 5550 0000" is a phone number.
export const looksGs1 = (text) => GS1.test(text) && /^(?:\(00\)\d{18}|\(0[12]\)\d{14})(?:\(|$)/.test(text);
export function gs1(raw, format) {
  const text = raw.trim(); if (!text) return need('');
  if (!GS1.test(text)) return need('Write each part as its number in brackets, then its value, for example (01)09501101530003(10)ABC123.');
  for (const [, id, value] of text.matchAll(/\((\d+)\)([^()]+)/g)) {
    if (!/^[!"%&'*+,./0-9:;<=>?A-Z_a-z-]+$/.test(value)) return need(`Part (${id}) has a space or a character that GS1 codes cannot hold.`);
    const length = { '00': 18, '01': 14, '02': 14 }[id];
    if (length) {
      if (!/^\d+$/.test(value) || value.length !== length) return need(`Part (${id}) needs ${length} digits. This has ${value.length} characters.`);
      const c = checkDigit(value.slice(0, -1)); if (c !== Number(value.at(-1))) return need(`The last digit of part (${id}) should be ${c}. Check the number for a typing mistake.`);
    }
    if (/^1[1-7]$/.test(id) && id !== '14') { // dates; day 00 stands for the whole month
      const d = /^\d\d(\d\d)(\d\d)$/.exec(value); if (!d || new Date(Date.UTC(2000 + Number(value.slice(0, 2)), d[1] - 1, Number(d[2]) || 1)).getUTCMonth() !== d[1] - 1) return need(`Part (${id}) is a date and needs 6 digits that make a real one: year, month, day, for example 271231.`);
    }
  }
  if (format === 'Code128' && text.replace(/[()]/g, '').length > 48) return need('A GS1 barcode holds up to 48 characters. Shorten it, or use Data Matrix or a QR code.');
  return { text };
}
