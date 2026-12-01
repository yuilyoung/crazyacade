import test from 'node:test';
import assert from 'node:assert/strict';
import { characterFrame, drawCharacterImage } from '../public/character-sprites.js';

test('a two-cell gait uses eight keyed poses, followed by an immediate planted stance on stop', () => {
  const frames = Array.from({ length: 17 }, (_, i) =>
    characterFrame({ moving: true, walkWeight: 1, walkPhase: i * Math.PI / 4 }, 0, false));
  assert.deepEqual(frames.filter((_, i) => i % 2 === 0), [1, 2, 3, 4, 5, 6, 7, 8, 1]);
  assert.equal(characterFrame({ moving: false, walkWeight: 1, walkPhase: Math.PI }, 0, false), 0);
});

test('a hit, trapped struggle and rescue select their authored poses; reduced motion freezes each status', () => {
  assert.equal(characterFrame({ hit: 0, bubble: true }, 0, false), 11);
  assert.equal(characterFrame({ bubble: true }, 0, false), 9);
  assert.equal(characterFrame({ bubble: true }, 1100, false), 10);
  assert.equal(characterFrame({ rescue: .25 }, 0, false), 12);
  for (const time of [0, 250, 1100]) {
    assert.equal(characterFrame({ bubble: true, hit: 0 }, time, true), 9);
    assert.equal(characterFrame({ moving: true, rescue: .1, walkPhase: 9, walkWeight: 1 }, time, true), 0);
  }
});

test('actors crop their own directional strip and static previews crop the selected portrait', () => {
  const calls = [], ctx = {drawImage(...args) { calls.push(args); }};
  const atlas = {};
  for (const facing of ['down', 'right', 'up', 'left']) {
    drawCharacterImage(ctx, atlas, 'momo', { facing, bubble: true }, 0, true);
  }
  assert.deepEqual(calls.map(row => row.slice(1, 5)), [0, 112, 224, 336].map(y => [1008, y, 112, 112]));
  for (const [index, name] of ['momo', 'nori', 'bibi', 'toto'].entries()) {
    drawCharacterImage(ctx, atlas, name, null, 0, true);
    assert.deepEqual(calls.at(-1), [atlas, index * 384, 0, 384, 384, -32, -32, 64, 64]);
  }
});
