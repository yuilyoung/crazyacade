import test from 'node:test';
import assert from 'node:assert/strict';
import { makeWaterwayInvite, readWaterwayInvite, paceMessage, waterwayShareCard, installWaterwayLinks } from '../public/waterway-invite.js';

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

test('a dated pace follows the displayed course across Seoul midnight without leaking to the next course', t => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-01T14:59:59Z') });
  const makeNode = () => ({
    dataset: {}, children: [], callbacks: [],
    setAttribute() {}, addEventListener() {},
    append(...children) { this.children.push(...children); },
  });
  const sections = Object.fromEntries(['lobby', 'hud', 'result'].map(id => ['daily-waterway-' + id, makeNode()]));
  const lobby = sections['daily-waterway-lobby'];
  const hud = sections['daily-waterway-hud'];
  const result = sections['daily-waterway-result'];
  const comparison = node => node.children[0].children[0].textContent;
  const notify = node => node.callbacks.forEach(fn => fn());
  const observer = globalThis.MutationObserver;
  globalThis.MutationObserver = class {
    constructor(fn) { this.fn = fn; }
    observe(node) { node.callbacks.push(this.fn); }
  };
  t.after(() => {
    if (observer === undefined) delete globalThis.MutationObserver;
    else globalThis.MutationObserver = observer;
  });
  lobby.dataset.day = '2026-12-01';
  const href = 'https://arena.example/?waterway=' + date + '&pace=52';
  const doc = { getElementById: id => sections[id], querySelector: () => null, createElement: makeNode };
  installWaterwayLinks(doc, href, {});
  assert.equal(comparison(lobby), '');

  t.mock.timers.tick(1000);
  lobby.dataset.day = date;
  hud.dataset.day = date;
  notify(lobby);
  assert.equal(comparison(lobby), '초대 기록 5.2초');
  assert.equal(comparison(hud), '초대 기록 5.2초');
  Object.assign(result.dataset, { day: date, stage: 'complete', ticks: '50' });
  notify(result);
  assert.match(comparison(result), /0\.2초 빨라요/);

  t.mock.timers.tick(24 * 60 * 60 * 1000);
  lobby.dataset.day = '2026-12-03';
  notify(lobby);
  assert.equal(comparison(lobby), '');
  assert.match(comparison(result), /0\.2초 빨라요/);
});
