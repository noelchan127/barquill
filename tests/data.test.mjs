import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { History, clean } from '../src/store.js';
import { BUILD, VALUES } from '../src/payload.js';
import { describe } from '../src/content.js';
import { spreadsheet } from '../src/xlsx.js';

test('history: repeats, undo, backup and restore', () => {
  const h = new History(null), a = h.add({ text: 'one', format: 'QRCode', source: 'Camera' }, 1000); h.add({ text: 'two', format: 'QRCode', source: 'Photo' }, 2000); h.update(a.id, { note: 'shelf', fav: true });
  h.add({ text: 'one', format: 'QRCode', source: 'Camera' }, 3000); assert.equal(h.items.length, 2); assert.deepEqual([h.items[0].text, h.items[0].times, h.items[0].first, h.items[0].note], ['one', 2, 1000, 'shelf']);
  const file = h.backup(), gone = h.remove([a.id]); assert.equal(h.items.length, 1); h.merge(gone); assert.equal(h.items[0].note, 'shelf');
  const other = new History(null); assert.deepEqual(other.restore(file), { added: 2, total: 2 }); assert.deepEqual(other.restore(file), { added: 0, total: 2 }); assert.equal(other.items[0].fav, true);
  for (const bad of ['', '{}', '[1]', '{"app":"x","items":[]}']) assert.throws(() => other.restore(bad), /not a Barquill backup/); assert.throws(() => other.restore('{"app":"barquill","version":9,"items":[]}'), /newer/);
  assert.equal(clean({ text: 5, format: 'x' }), null); assert.equal(clean({ text: 'x', format: 'QRCode', at: 'soon', times: -4, fav: 'yes' }).times, 1);
});
test('what the form builds is recognised again', () => {
  let r = describe(BUILD.wifi({ ssid: 'A;b\\c:"d"', password: 'p,a;s:s\\word', security: 'WPA', hidden: true }).text); assert.deepEqual([r.title, r.act.password, r.act.hidden], ['A;b\\c:"d"', 'p,a;s:s\\word', true]);
  r = describe(BUILD.contact({ first: '小明', last: '陈', company: 'A, B; C', phone: '+61 491 570 156', email: 'a@example.com', address: '1 Test St, Melbourne', note: 'x\ny' }).text); assert.deepEqual([r.title, r.act.company, r.act.address, r.act.note], ['小明 陈', 'A, B; C', '1 Test St, Melbourne', 'x\ny']);
  r = describe(BUILD.event({ title: 'Lunch; late', start: '2027-01-15T12:00', end: '2027-01-15T13:30', place: 'Cafe, 2' }).text); assert.equal(r.act.start, new Date('2027-01-15T12:00').getTime()); assert.equal(r.act.place, 'Cafe, 2');
  r = describe(BUILD.event({ title: 'Trip', start: '2027-01-26', end: '2027-01-27', allDay: true }).text); assert.equal(r.act.end - r.act.start, 2 * 86400000);
  r = describe(BUILD.email({ to: 'a@example.com', subject: 'a & b', body: '1+1=2?' }).text); assert.deepEqual([r.act.subject, r.act.body], ['a & b', '1+1=2?']);
  assert.equal(describe(BUILD.link({ url: 'example.com/x' }).text).act.url, 'https://example.com/x'); assert.ok(BUILD.link({ url: 'not a link' }).error); assert.equal(describe(BUILD.sms({ number: '0491 570 156', body: 'Hi: you' }).text).act.body, 'Hi: you');
  assert.equal(describe(BUILD.place({ lat: '-37.8183, 144.9671', name: 'Flinders Street' }).text).title, 'Flinders Street'); assert.ok(BUILD.wifi({ ssid: 'x', password: 'short', security: 'WPA' }).error);
});
test('barcode values', () => {
  assert.equal(VALUES.EAN13('931480708109').text, '9314807081096'); assert.match(VALUES.EAN13('9314807081095').error, /should be 6/); assert.equal(VALUES.UPCE('123456').text, '01234565'); assert.equal(VALUES.Codabar('40156').text, 'A40156B');
  assert.match(VALUES.ITF('123').error, /even/); assert.ok(VALUES.Code39('abc').error); assert.equal(VALUES.UPCA('01234567890').text, '012345678905');
});
test('spreadsheet', () => {
  const x = Buffer.from(spreadsheet('Codes', [['Text', 'When', 'Times'], ['0012345678905', new Date(2026, 11, 20, 9, 30), 2], ['=1+1 <&"', new Date(), 1], ['broken \ud83d pair, whole 👍', new Date(), 1]], [30, 18, 8])), text = x.toString('utf8');
  assert.equal(x.subarray(0, 2).toString(), 'PK'); for (const part of ['[Content_Types].xml', 'xl/workbook.xml', 'xl/styles.xml', 'xl/worksheets/sheet1.xml']) assert.ok(text.includes(part), part);
  assert.ok(text.includes('>0012345678905</t>')); assert.ok(text.includes('>=1+1 &lt;&amp;&quot;</t>')); assert.ok(text.includes('broken \ufffd pair, whole 👍')); assert.ok(!text.includes('<f>'));
});
test('awkward passwords, links and dates', () => {
  for (const p of ['pass\\n1234', 'C:\\new\\N', '"secret123"', '"half1234', 'semi;co:lon,"x\\', '\\\\nnnnnnn']) { const r = describe(BUILD.wifi({ ssid: p, password: p, security: 'WPA' }).text); assert.deepEqual([r.title, r.act.password], [p, p]); }
  assert.equal(describe('WIFI:S:"Net";P:"secret123";T:WPA;;').act.password, 'secret123'); const short = describe('WIFI:S:Net;P:short;T:WPA;;'); assert.equal(short.act, null); assert.match(short.note, /8 to 63/);
  for (const n of ['C:\\new\\x', 'a\nb', 'x;y,z\\']) assert.equal(describe(BUILD.contact({ first: 'A', company: n.replace('\n', ' '), note: n }).text).act.note, n); assert.equal(describe(BUILD.contact({ first: 'A', company: 'x;y\\' }).text).act.company, 'x;y\\');
  const link = (u) => BUILD.link({ url: u }).text; assert.deepEqual(['example.com:8080/a', 'localhost:3000', '192.168.1.1:8080', 'HTTP://x.com', 'spotify:track:123', 'example.com'].map(link), ['https://example.com:8080/a', 'http://localhost:3000', 'https://192.168.1.1:8080', 'HTTP://x.com', 'spotify:track:123', 'https://example.com']);
  const spaced = link(' example.com/my page '); assert.equal(spaced, 'https://example.com/my%20page'); assert.equal(describe(spaced).kind, 'link'); assert.ok(BUILD.link({ url: 'example.com my page' }).error);
  const pass = (password, security) => BUILD.wifi({ ssid: 'Net', password, security }); assert.match(pass('café12345', 'WPA').error, /accents/); for (const [p, s] of [['a'.repeat(64), 'WPA'], ['plain pass ~1', 'WPA'], ['café12345', 'SAE']]) assert.equal(describe(pass(p, s).text).note, '', p);
  for (const u of ['javascript:alert(1)', 'JavaScript:x', 'data:text/html,x', 'file:///c:/x']) assert.ok(BUILD.link({ url: u }).error, u);
  assert.ok(BUILD.event({ title: 'X', start: 'bad', allDay: true }).error); assert.ok(BUILD.event({ title: 'X', start: '2026-12-20', end: '2026-13-99', allDay: true }).error);
  assert.equal(describe('sms:123?foo=1&body=Hi').act.body, 'Hi'); assert.equal(describe('sms:123&body=Hi').act.body, 'Hi'); assert.equal(describe('SMSTO:123:a=b&c').act.body, 'a=b&c'); assert.equal(describe('BQ-42', 'Code128').kind, 'barcode');
});
