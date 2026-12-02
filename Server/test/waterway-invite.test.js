import test from 'node:test';
import assert from 'node:assert/strict';
import { makeWaterwayInvite, readWaterwayInvite, paceMessage, waterwayShareCard } from '../public/waterway-invite.js';

const date = '2026-12-02';
const source = 'https://arena.example/game?room=private&access_token=secret#callback';

test('daily invitations export only the course and optional personal time, with a clean public route', () => {
  assert.equal(makeWaterwayInvite(source, date, 37), 'https://arena.example/?waterway=2026-12-02&pace=37');
  assert.equal(makeWaterwayInvite(source, date, null), 'https://arena.example/?waterway=2026-12-02');
  for (const value of [0, -1, Infinity, 999999, '23']) assert.ok(!makeWaterwayInvite(source, date, value).includes('pace'));
  assert.throws(() => makeWaterwayInvite('file:///tmp/private', date, 10));
  assert.throws(() => makeWaterwayInvite(source, '2026-02-30', 10));
});

test('pace references are same-day only and invitations never capture a room or authentication return', () => {
  const read = suffix => readWaterwayInvite('https://arena.example/'+suffix, date);
  assert.deepEqual(read('?waterway=2026-12-02&pace=52'), { day:date, current:true, pace:52 });
  assert.deepEqual(read('?utm_source=friend&waterway=2026-12-02&fbclid=referral&pace=52'), { day:date, current:true, pace:52 });
  assert.equal(read('?waterway='+date+'&utm_campaign=team&room=red'), null);
  assert.deepEqual(read('?waterway=today&pace=3'), { day:'today', current:true, pace:null });
  assert.deepEqual(read('?waterway=2026-12-01&pace=8'), { day:'2026-12-01', current:false, pace:null });
  assert.equal(read('?waterway='+date+'&pace=010').pace, null);
  for (const extra of ['&room=red','&play=ranked','&code=abcdef','#access_token=token','&waterway=today'])
    assert.equal(read('?waterway='+date+extra), null);
  assert.equal(read('?waterway=2026-13-04'), null);
});

test('pace comparison labels elapsed ticks, including ties, without changing a stored best', () => {
  assert.match(paceMessage(51, 54), /0\.3초 빨/);
  assert.match(paceMessage(56, 54), /0\.2초 늦/);
  assert.match(paceMessage(54, 54), /동점/);
  assert.equal(paceMessage(null, 54), '');
});

test('a finish shared after midnight keeps its date and pace in the text and invites to the new course', () => {
  const card = waterwayShareCard(source, date, 18, '2026-12-03');
  assert.match(card.text, /2026-12-02.*1\.8초.*2026-12-03/);
  assert.equal(card.url, 'https://arena.example/?waterway=2026-12-03');
  assert.equal(waterwayShareCard(source, date, 18, date).url, 'https://arena.example/?waterway=2026-12-02&pace=18');
});
