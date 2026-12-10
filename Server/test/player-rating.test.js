import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ratingLabel, scorePlace } from '../public/player-rating.js';

test('rank badges use account rating boundaries and omit absent data', () => {
  for (const value of [null, undefined, '', -1, NaN]) assert.equal(ratingLabel(value), '');
  assert.equal(ratingLabel(1100), '실버 · 1,100 RP');
  assert.equal(ratingLabel(1280), '골드 · 1,280 RP');
  assert.equal(ratingLabel(1450), '다이아 · 1,450 RP');
});

test('tied players have the same score place during play and at the result', () => {
  const players = [100, 100, 30].map((score, id) => ({id, score}));
  assert.deepEqual(players.map(player => scorePlace(players, player)), ['공동 1위','공동 1위','3위']);
});
