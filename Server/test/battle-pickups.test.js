import test from 'node:test';
import assert from 'node:assert/strict';
import { createBattlePickups } from '../public/battle-pickups.js';
import { collectPickup } from '../src/pickups.js';

function harness() {
  const icon = {}, label = {}, effect = {}, announcement = {};
  let next, id = 0;
  const card = { hidden: true, querySelector: key => ({ img: icon, strong: label, span: effect })[key] };
  const host = { querySelector: key => key === '[data-pickup-card]' ? card : announcement };
  const hud = createBattlePickups(host, {
    schedule: callback => { next = callback; return ++id; },
    cancel: () => { next = undefined; }
  });
  return { hud, card, icon, label, effect, announcement, advance() { const callback = next; next = undefined; callback?.(); } };
}
const receipt = (type, seq, tick, value, increased = true) => ({ type, seq, tick, value, increased });
const state = (tick, itemsCollected, recentPickups, other = {}) => ({
  tick, matchId: 'round-a', round: 0, phase: 'playing',
  players: [{ id: 'me', itemsCollected, recentPickups }, { id: 'bot', ...other }]
});

test('lower HUD displays only confirmed local pickups in order, including caps, then expires', () => {
  const { hud, card, label, effect, icon, advance, announcement } = harness();
  hud.observe(state(0, 0), 'me');
  const botPickup = receipt('orb', 1, 2, 2);
  hud.observe(state(2, 0, [], { itemsCollected: 1, recentPickups: [botPickup] }), 'me');
  assert.equal(card.hidden, true);
  const pickups = [receipt('wave', 1, 4, 4), receipt('dart', 2, 5, 3, false)];
  const collected = state(5, 2, pickups);
  hud.observe(collected, 'me');
  assert.equal(hud.shows(2), true);
  assert.equal(hud.shows(3), false);
  assert.equal(label.textContent, '파동 앰플');
  assert.equal(effect.textContent, '파동 4칸');
  assert.equal(icon.src, '/assets/items/wave.webp');
  assert.match(announcement.textContent, /파동 앰플 획득/);
  hud.observe(collected, 'me');
  hud.observe(state(4, 1, pickups.slice(0, 1)), 'me');
  advance();
  assert.equal(label.textContent, '구조 다트');
  assert.equal(effect.textContent, '보유 3발 · 유지');
  advance();
  assert.equal(card.hidden, true);
  assert.equal(announcement.textContent, '');
  assert.equal(hud.shows(2), false);
});

test('joining, recovering, rematching and missing receipts never replay an earlier reward', () => {
  const { hud, card } = harness();
  const earned = state(14, 1, [receipt('pin', 1, 14, 1)]);
  hud.observe(earned, 'me');
  hud.observe(earned, 'me');
  assert.equal(card.hidden, true);
  hud.observe(state(15, 2), 'me');
  assert.equal(card.hidden, true);
  hud.reset();
  hud.observe(state(16, 3, [receipt('orb', 3, 16, 2)]), 'me');
  assert.equal(card.hidden, true);
  hud.observe(state(60, 4, [receipt('orb', 4, 20, 3)]), 'me');
  assert.equal(card.hidden, true);
  hud.observe({ ...earned, round: 1, matchId: 'round-b' }, 'me');
  assert.equal(card.hidden, true);
});

test('collection receipts report the real post-pickup capability and are capped at three per player', () => {
  const me = { x: 1, y: 1, maxOrbs: 4, alive: true, itemsCollected: 0, bubbleTicks: 0 };
  const room = { tick: 0, items: new Map() };
  for (const type of ['orb', 'orb', 'pin', 'pin']) {
    room.tick++;
    room.items.set('1,1', { type });
    assert.equal(collectPickup(room, me), type);
  }
  assert.deepEqual(me.recentPickups, [
    receipt('orb', 2, 2, 5, false), receipt('pin', 3, 3, 1), receipt('pin', 4, 4, 1, false)
  ]);
  assert.equal(collectPickup(room, me), null);
  assert.equal(me.recentPickups.length, 3);
});
