// Faults found in the review of 1.1.0, each with a check so that it stays mended.
import test from 'node:test';
import assert from 'node:assert/strict';
import { History, clean, database } from '../src/store.js';
import { confirmed } from '../src/confirm.js';
import { toSvg } from '../src/draw.js';
import { FNC1, drawings } from '../src/bars.js';
import { barsAgree } from '../src/verify.js';
import { BUILD, checkDigit, gs1, looksGs1, narrowUpcE, widenUpcE } from '../src/payload.js';
import { describe } from '../src/content.js';

test('locations: an address or a pin without a position of its own', () => {
  const at = (s) => { const r = describe(s); return [r.title, r.act.lat, r.act.lon, r.act.place, r.lines.length]; };
  assert.deepEqual(at('geo:0,0?q=1+Main+St%2C+Sampletown'), ['1 Main St, Sampletown', '0', '0', '1 Main St, Sampletown', 0]);
  assert.deepEqual(at('geo:0,0?q=-37.8183,144.9671(Flinders+St)'), ['Flinders St', '-37.8183', '144.9671', 'Flinders St', 1]);
  assert.deepEqual(at('geo:0,0?q=-37.8183,144.9671'), ['-37.8183, 144.9671', '-37.8183', '144.9671', '', 0]);
  assert.deepEqual(at('geo:0,0'), ['0, 0', '0', '0', '', 0]); assert.equal(describe('geo:0,0?q=999,999').act.place, '999,999');
  assert.deepEqual(at('geo:-37.8,144.9?z=3&q=Cafe'), ['Cafe', '-37.8', '144.9', 'Cafe', 1]);
  assert.equal(describe(BUILD.place({ lat: '-37.8', lon: '144.9', name: 'A+B Cafe' }).text).title, 'A+B Cafe');
});
test('phone numbers: nothing is dropped quietly', () => {
  const n = (number) => BUILD.phone({ number });
  for (const bad of ['13 CATS', '0491 570 156 ext 5', '0491570156/157', 'x']) { assert.match(n(bad).error, /only have digits/, bad); assert.match(BUILD.sms({ number: bad, body: 'x' }).error, /only have digits/); }
  for (const [typed, want] of [['(03) 5550 0000', '0355500000'], ['+61 491 570 156', '+61491570156'], ['+61 (0)491 570 156', '+61491570156'], ['\u202a+61\u00a0491\u2011570\u2011156\u202c', '+61491570156'], ['*100#', '*100#']]) assert.equal(n(typed).text, 'tel:' + want);
  assert.equal(n(' ').error, ''); for (const none of ['+++', '***', '()']) assert.match(n(none).error, /only have digits/, none);
});
test('an email address typed as a link', () => {
  assert.match(BUILD.link({ url: 'robin@example.com' }).error, /email address/); assert.equal(BUILD.link({ url: 'mailto:robin@example.com' }).text, 'mailto:robin@example.com'); assert.equal(BUILD.link({ url: 'https://example.com/@robin' }).text, 'https://example.com/@robin');
});
test('calendar events: a reminder is not the description', () => {
  assert.equal(describe('BEGIN:VEVENT\nSUMMARY:A\nDTSTART:20261225T100000Z\nBEGIN:VALARM\nDESCRIPTION:Reminder\nEND:VALARM\nDESCRIPTION:Real\nEND:VEVENT').act.details, 'Real');
});
test('UPC-E as printed: every number goes there and back', () => {
  for (let i = 0; i < 1e6; i += 7) for (const system of '01') { const seven = system + String(i).padStart(6, '0'), long = widenUpcE(seven), short = narrowUpcE(long + checkDigit(long)); assert.equal(widenUpcE(short), long, seven); assert.equal(short.at(-1), String(checkDigit(long))); }
  assert.equal(narrowUpcE('0042100005264'), '04252614'); assert.equal(narrowUpcE('0036000291452'), null); assert.equal(clean({ text: '0042100005264', format: 'UPCE' }).text, '04252614'); assert.equal(clean({ text: '0042100005264', format: 'EAN13' }).text, '0042100005264');
});
test('history: a code saved twice by two windows becomes one, with both notes', async () => {
  const rows = new Map([['a', { id: 'a', text: 'one', format: 'QRCode', at: 5, first: 5, times: 3, note: 'shelf' }], ['b', { id: 'b', text: 'one', format: 'QRCode', at: 9, first: 2, times: 1, note: 'door', fav: true }], ['c', { id: 'c', text: 'two', format: 'QRCode', at: 1, first: 1 }]]);
  const db = { all: async () => [...rows.values()], put: async (l) => { l.forEach((x) => rows.set(x.id, { ...x })); }, remove: async (l) => { l.forEach((i) => rows.delete(i)); } };
  const h = new History(db); await h.load(); await new Promise((r) => setTimeout(r, 5));
  assert.equal(h.items.length, 2); assert.deepEqual([...rows.keys()], ['a', 'c']); const { first, at, times, note, fav } = rows.get('a'); assert.deepEqual([first, at, times, note, fav], [2, 9, 3, 'shelf\ndoor', true]);
  let told = 0; h.wrote = () => { told++; }; h.add({ text: 'three', format: 'QRCode', source: 'Camera' }); await new Promise((r) => setTimeout(r, 5)); assert.equal(told, 1);
  rows.delete('c'); await h.reload(); assert.deepEqual(h.items.map((x) => x.text).sort(), ['one', 'three']);
});
test('GS1: what counts as it, and what is wrong with it', () => {
  for (const s of ['(01)09501101530003', '(01)09501101530003(17)271231(10)ABC123', '(00)393123450000000013']) { assert.ok(looksGs1(s), s); assert.equal(gs1(s, 'Code128').text, s); }
  for (const s of ['(03) 5550 0000', '(02)55500000', '(10)ABC', 'x(01)09501101530003', '', '(01)09501101530003 (see note)']) assert.ok(!looksGs1(s), s);
  assert.equal(gs1('(10)ABC(21)7', 'QRCode').text, '(10)ABC(21)7'); assert.equal(gs1(' ', 'QRCode').error, '');
  for (const [s, why] of [['ABC', /number in brackets/], ['(01)09501101530004', /should be 3/], ['(01)0950', /14 digits/], ['(17)271399', /is a date/], ['(17)2712', /is a date/], ['(17)270229', /is a date/], ['(17)271331', /is a date/], ['(10)A B', /cannot hold/], ['(21)' + 'A'.repeat(47), /48/]]) assert.match(gs1(s, 'Code128').error, why, s);
  for (const day of ['271200', '280229', '271231']) assert.equal(gs1(`(17)${day}`, 'Code128').error, undefined, day); assert.equal(gs1('(21)' + 'A'.repeat(47), 'DataMatrix').error, undefined);
  assert.deepEqual([true, false, undefined, 'x'].map((g) => clean({ text: 'x', format: 'QRCode', gs1: g }).gs1), [true, false, undefined, undefined]);
});

// ---------------------------------------------------------------- second review (after 1.2.0)
test('live camera: a look that does not bear a code out, while it stays in view, does not make it count twice', () => {
  const none = () => false, showing = () => true, see = (text, checked, now, shows = showing) => confirmed({ format: 'Code128', text, checked }, now, shows);
  assert.deepEqual([see('A', 'unknown', 0), see('A', 'yes', 100), see('A', 'doubtful', 200), see('A', 'yes', 300), see('A', 'yes', 400)], ['', 'new', '', '', '']);
  assert.deepEqual([see('B', 'doubtful', 0), see('B', 'doubtful', 100), see('B', 'doubtful', 200), see('B', 'doubtful', 300)], ['', '', '', 'new']);
  assert.equal(see('A', 'yes', 3000, none), 'again'); assert.equal(see('A', 'yes', 3100, none), ''); assert.deepEqual([see('A', 'yes', 20000), see('A', 'yes', 20100)], ['', 'new']);
  const itf = (text, now) => confirmed({ format: 'ITF', text, checked: 'yes' }, now, showing); assert.deepEqual([itf('1234', 0), itf('1234', 1), itf('1234', 2), itf('1234', 3)], ['', '', '', 'new']); assert.deepEqual([itf('12345678901231', 0), itf('12345678901231', 1)], ['', 'new']);
});
test('history: saving goes on after the browser dropped the database connection, in the same order', async () => {
  const kept = new Map(); let opened = 0;
  const open = async () => { const mine = ++opened; return { close() {}, dead: false, transaction() { if (this.dead) throw Object.assign(new Error('closing'), { name: 'InvalidStateError' }); const t = { objectStore: () => ({ put: (i) => { kept.set(i.id, mine); }, delete: (i) => { kept.delete(i); }, getAll: () => ({ result: [...kept.keys()] }) }) }; setTimeout(() => t.oncomplete(), 1); return t; }, set lost(v) { this.dead = v; } }; };
  let first; const db = await database(async () => { const d = await open(); first ||= d; return d; }); await db.put([{ id: 'a' }]); first.lost = true;
  await Promise.all([db.put([{ id: 'b' }]), db.remove(['b']), db.put([{ id: 'c' }])]); assert.deepEqual(await db.all(), ['a', 'c']); assert.equal(opened, 2);
  const full = await database(async () => { opened++; return { close() {}, transaction() { throw Object.assign(new Error('full'), { name: 'QuotaExceededError' }); } }; }); const was = opened; await assert.rejects(full.put([{ id: 'x' }]), /full/); assert.equal(opened, was);
});
test('history: making a code is not a scan', () => {
  const h = new History(null), made = { text: 'a', format: 'QRCode', source: 'Created' }; h.add(made); h.add(made); assert.equal(h.items[0].times, 1); h.add({ ...made, source: 'Camera' }); assert.equal(h.items[0].times, 2); h.add(made); assert.equal(h.items[0].times, 2);
});
test('a pin with its position in front too, and what counts as a book number', () => {
  const r = describe('geo:-37.8,144.9?q=-37.8,144.9(Sample+Cafe)'); assert.deepEqual([r.title, r.act.lat, r.act.lon, r.act.place, r.lines], ['Sample Cafe', '-37.8', '144.9', 'Sample Cafe', [['Position', '-37.8, 144.9']]]);
  assert.equal(describe('9780306406157', 'EAN13').label, 'Book number (ISBN)'); assert.equal(describe('97812347', 'EAN8').label, 'Product number'); assert.equal(describe('978123456786', 'UPCA').label, 'Product number');
});
test('barcodes with control characters or ñ', () => {
  const svg = toSvg({ grid: { w: 10, h: 1, dark: () => true }, linear: true, quiet: 11, caption: 'A\x1dB<\r', fg: '#000000', bg: '#ffffff' }, 0.3); assert.ok(!/[\x00-\x1f]/.test(svg)); assert.ok(svg.includes('>A B&lt; </text>'));
  assert.equal(drawings('Code128', 'MA\u00f1ANA').length, 0); assert.ok(drawings('Code128', FNC1 + '10ABC').length);
  const grey = { data: new Uint8ClampedArray(400 * 40 * 4).fill(200), width: 400, height: 40 }, c = [{ x: 10, y: 5 }, { x: 390, y: 5 }, { x: 390, y: 35 }, { x: 10, y: 35 }];
  assert.deepEqual([barsAgree(grey, c, 'Code128', 'ABC'), barsAgree(grey, c, 'Code128', 'MA\u00f1ANA'), barsAgree(grey, c, 'EAN8', '96385074'), barsAgree(grey, c, 'DataBarOmni', '(01)09501101530003')], ['doubtful', 'unknown', 'no', 'unknown']);
});
