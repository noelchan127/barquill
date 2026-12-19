import test from 'node:test';
import assert from 'node:assert/strict';
import { describe as d } from '../src/content.js';
const line = (r, n) => (r.lines.find((l) => l[0] === n) || [])[1];

test('Wi-Fi', () => {
  let r = d('WIFI:T:WPA;S:Home\\;Net;P:pa\\:ss\\\\\\"1;;'); assert.equal(r.title, 'Home;Net'); assert.equal(r.act.password, 'pa:ss\\"1'); assert.equal(r.lines.find((l) => l[0] === 'Password')[2], true);
  r = d('WIFI:S:Cafe;T:nopass;;'); assert.equal(r.act.security, 'open'); r = d('WIFI:P:x1234567;H:true;T:SAE;S:New;;'); assert.equal(r.act.security, 'sae'); assert.equal(r.act.hidden, true);
  assert.equal(d('WIFI:T:WPA;;').kind, 'text');
});
test('vCard 3, 2.1 and MECARD', () => {
  let r = d('BEGIN:VCARD\r\nVERSION:3.0\r\nN:Citizen;Jane;;Dr;\r\nFN:Dr Jane Citizen\r\nORG:Example Pty Ltd;Lighting\r\nTITLE:Engineer\r\nitem1.TEL;TYPE=CELL:+61 491 570 156\r\nTEL;TYPE=WORK:+61 3 5550 1234\r\nEMAIL:jane@example.com\r\nADR;TYPE=WORK:;;1 Test St;Melbourne;VIC;3000;Australia\r\nNOTE:Line one\\nline two\\, more\r\nEND:VCARD');
  assert.equal(r.title, 'Dr Jane Citizen'); assert.equal(r.act.phones.length, 2); assert.equal(r.act.address, '1 Test St, Melbourne, VIC, 3000, Australia'); assert.equal(r.act.note, 'Line one\nline two, more');
  r = d('BEGIN:VCARD\nVERSION:2.1\nN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:=E9=99=88;=E5=B0=8F=\n=E6=98=8E\nTEL;CELL:123\nEND:VCARD'); assert.equal(r.title, '小明 陈');
  r = d('MECARD:N:Citizen,Jane;TEL:+61491570156;EMAIL:jane@example.com;;'); assert.equal(r.title, 'Jane Citizen'); assert.equal(r.act.phones[0], '+61491570156');
});
test('events', () => {
  let r = d('BEGIN:VCALENDAR\nBEGIN:VEVENT\nSUMMARY:Review\nDTSTART;TZID=Australia/Melbourne:20270115T100000\nDTEND;TZID=Australia/Melbourne:20270115T113000\nLOCATION:Room 2\\, Level 1\nEND:VEVENT\nEND:VCALENDAR');
  assert.equal(r.act.start, Date.UTC(2027, 0, 14, 23, 0)); assert.equal(r.act.end - r.act.start, 5400000); assert.equal(r.act.place, 'Room 2, Level 1');
  r = d('BEGIN:VEVENT\nSUMMARY:Trip\nDTSTART;VALUE=DATE:20270126\nDTEND;VALUE=DATE:20270128\nEND:VEVENT'); assert.equal(r.act.allDay, true); assert.match(line(r, 'When'), /26.* to .*27.*all day/);
  r = d('BEGIN:VEVENT\nSUMMARY:Call\nDTSTART:20270115T000000Z\nDURATION:PT45M\nEND:VEVENT'); assert.equal(r.act.end - r.act.start, 2700000);
  assert.equal(d('BEGIN:VEVENT\nSUMMARY:No date\nEND:VEVENT').kind, 'text');
});
test('messages, phone, place, login code', () => {
  let r = d('mailto:a@example.com?subject=Hi%20there&body=1%2B1'); assert.deepEqual([r.act.to, r.act.subject, r.act.body], ['a@example.com', 'Hi there', '1+1']);
  assert.equal(d('MATMSG:TO:a@example.com;SUB:Hi;BODY:Yo;;').act.subject, 'Hi'); assert.equal(d('tel:+61491570156').act.number, '+61491570156');
  assert.equal(d('SMSTO:+61491570156:Hello: you').act.body, 'Hello: you'); assert.equal(d('sms:123?body=Hi%20x').act.body, 'Hi x');
  assert.equal(d('geo:-37.8183,144.9671?q=Flinders+Street').title, 'Flinders Street'); assert.equal(d('geo:999,0').kind, 'text');
  r = d('otpauth://totp/Example:me?secret=ABC&issuer=Example'); assert.equal(r.act, null); assert.equal(r.lines.at(-1)[2], true);
});
test('links are shown honestly and nothing else can be opened', () => {
  assert.equal(d('https://example.com/a').note, ''); assert.match(d('http://example.com@evil.test/').note, /goes to evil\.test/); assert.equal(d('www.example.com').act.url, 'https://www.example.com/');
  for (const bad of ['javascript:alert(1)', 'intent://x#Intent;end', 'file:///etc/passwd', 'just text: https://example.com']) assert.equal(d(bad).act, null);
  assert.equal(d('9300000000019', 'EAN13').kind, 'product'); assert.equal(d('hello').kind, 'text');
});
