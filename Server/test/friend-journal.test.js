import test from 'node:test';
import assert from 'node:assert/strict';
import { createFriendJournal } from '../public/friend-journal.js';

const player = { id: 'me', connected: true, isBot: false, bombsPlaced: 0, itemsCollected: 0, rescues: 0 };
const other = { ...player, id: 'other', bombsPlaced: 9, itemsCollected: 9, rescues: 9 };

function state(stats = {}, patch = {}) {
  return { type: 'state', phase: 'playing', tick: 10, round: 0, roomId: 'canal', matchId: 'first', practice: true,
    players: [{ ...player, ...stats }, other], ...patch };
}

function storage() {
  const values = new Map();
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
    clear: () => values.clear(),
    keys: () => [...values.keys()]
  };
}

function join(options = { storage: null }) {
  const journal = createFriendJournal(options);
  journal.enter('canal', 'me');
  return journal;
}

test('only the joined human’s own confirmed counters discover each companion once', () => {
  const journal = join();
  assert.deepEqual(journal.observe(state(), other), []);
  assert.deepEqual(journal.observe(state(), { ...player, bombsPlaced: 9 }), []);
  assert.deepEqual(journal.observe(state({ bombsPlaced: 4 }, { tick: 11 }), player), ['mist-otter']);
  const later = state({ bombsPlaced: 5, itemsCollected: 1, rescues: 1 }, { tick: 12 });
  assert.deepEqual(journal.observe(later, player), ['sprout-snail', 'star-ray']);
  assert.deepEqual(journal.observe(later, player), []);
  assert.equal(journal.equipped, null);
});

test('a rejected identity, stale round, obsolete tick or non-playing snapshot cannot grant a companion', () => {
  const journal = createFriendJournal({ storage: null });
  const proved = { itemsCollected: 1 };
  assert.deepEqual(journal.observe(state(proved), player), []);
  journal.enter('canal', 'me');
  for (const invalid of [
    state(proved, { roomId: 'other' }), state(proved, { phase: 'waiting' }),
    state({ ...proved, isBot: true }), state({ ...proved, connected: false }),
    state({ itemsCollected: '1' }), state({ itemsCollected: Infinity }),
    state(proved, { players: [other] })
  ]) assert.deepEqual(journal.observe(invalid, player), []);
  journal.observe(state(), player);
  journal.observe(state({}, { matchId: 'second', round: 1, tick: 1 }), player);
  journal.enter('canal', 'me'); // Same reservation after reconnect.
  assert.deepEqual(journal.observe(state(proved, { tick: 11 }), player), []);
  assert.deepEqual(journal.observe(state(proved, { matchId: 'other', round: 1, tick: 2 }), player), []);
  assert.deepEqual(journal.observe(state(proved, { matchId: 'second', round: 1, tick: 0 }), player), []);
  assert.deepEqual(journal.observe(state(proved, { matchId: 'second', round: 1, tick: 2, phase: 'finished' }), player), ['sprout-snail']);
});

test('the completed Daily Waterway must belong to this exact player, match and tick', () => {
  const journal = join();
  const live = state({ bombsPlaced: 1 });
  journal.observe(live, player);
  const completed = { stage: 'complete', roomId: 'canal', matchId: 'first', playerId: 'me', ticks: 9 };
  for (const changes of [{ stage: 'escape' }, { roomId: 'other' }, { matchId: 'old' }, { playerId: 'other' }, { ticks: 11 }]) {
    assert.deepEqual(journal.observe(live, player, { ...completed, ...changes }), []);
  }
  assert.deepEqual(journal.observe({ ...live, practice: false }, player, completed), []);
  assert.deepEqual(journal.observe(live, player, completed), ['star-ray']);
});

test('independent tabs preserve discoveries and bonds and synchronize changed selection and removal', () => {
  const disk = storage(), events = new EventTarget();
  const first = join({ storage: disk, eventTarget: events }), second = join({ storage: disk, eventTarget: events });
  const changed = [];
  const unsubscribe = first.onChange(() => changed.push(first.equipped));
  first.observe(state({ bombsPlaced: 1 }), player);
  second.observe(state({ itemsCollected: 1 }), player);
  assert.equal(first.bond('mist-otter'), true);
  assert.equal(second.bond('sprout-snail'), true);
  assert.equal(second.equip('sprout-snail'), true);
  events.dispatchEvent(new Event('storage'));
  assert.equal(first.equipped, 'sprout-snail');
  assert.equal(first.bonded('sprout-snail'), true);
  const restored = join({ storage: disk });
  assert.equal(restored.has('mist-otter'), true);
  assert.equal(restored.bonded('mist-otter'), true);
  assert.equal(restored.equipped, 'sprout-snail');
  first.equip(null);
  events.dispatchEvent(new Event('storage'));
  assert.equal(second.equipped, null);
  assert.ok(changed.length);
  unsubscribe();
  const count = changed.length;
  disk.clear();
  events.dispatchEvent(new Event('storage'));
  assert.equal(first.has('mist-otter'), false);
  assert.equal(changed.length, count);
});

test('corrupt storage cannot select or bond a locked friend and denied storage keeps progress in memory', () => {
  const disk = storage();
  const first = join({ storage: disk });
  first.observe(state({ bombsPlaced: 1 }), player);
  first.bond('mist-otter');
  first.equip('mist-otter');
  for (const key of disk.keys()) disk.setItem(key, '{broken');
  const restored = join({ storage: disk });
  assert.equal(restored.has('mist-otter'), false);
  assert.equal(restored.bonded('mist-otter'), false);
  assert.equal(restored.equipped, null);
  assert.equal(restored.equip('star-ray'), false);
  assert.equal(restored.bond('star-ray'), false);
  const blocked = () => { throw Error('Storage unavailable'); };
  const restricted = join({ storage: { getItem: blocked, setItem: blocked, removeItem: blocked } });
  restricted.observe(state({ rescues: 1 }), player);
  assert.equal(restricted.bond('star-ray'), true);
  assert.equal(restricted.equip('star-ray'), true);
  assert.equal(restricted.equipped, 'star-ray');
  assert.equal(restricted.bonded('star-ray'), true);
});
