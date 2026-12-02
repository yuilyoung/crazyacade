import test from 'node:test';
import assert from 'node:assert/strict';
import { createFriendPlay } from '../public/friend-play.js';

test('each friend teaches its own three gestures, visible only during a self-paced preview', () => {
  const patterns = new Set();
  for (const id of ['mist-otter', 'sprout-snail', 'star-ray']) {
    const play = createFriendPlay(id);
    assert.deepEqual(play.clues, []);
    play.recall();
    assert.equal(play.phase, 'idle');
    play.preview();
    assert.equal(play.clues.length, 3);
    assert.ok(play.clues.every(cue => ['tap', 'circle', 'wave'].includes(cue)));
    patterns.add(play.clues.join('-'));
    play.input(play.clues[0]);
    assert.equal(play.progress, 0);
    play.recall();
    assert.deepEqual(play.clues, []);
  }
  assert.equal(patterns.size, 3);
});

test('an incorrect gesture offers direct retry or another look without awarding a bond', () => {
  const play = createFriendPlay('mist-otter');
  play.preview();
  const sequence = play.clues;
  play.recall();
  play.input(sequence[0]);
  assert.equal(play.progress, 1);
  play.input(sequence[1] === 'wave' ? 'tap' : 'wave');
  assert.equal(play.phase, 'mistake');
  play.input(sequence[2]);
  assert.equal(play.phase, 'mistake');
  play.recall();
  assert.equal(play.phase, 'recall');
  assert.equal(play.progress, 0);
  play.preview();
  assert.deepEqual(play.clues, sequence);
});

test('only a complete recall triggers one celebration and replay starts from the beginning', () => {
  const play = createFriendPlay('star-ray');
  play.preview();
  const sequence = play.clues;
  play.recall();
  assert.equal(play.input('invalid'), false);
  assert.equal(play.progress, 0);
  assert.equal(play.input(sequence[0]), false);
  assert.equal(play.input(sequence[1]), false);
  assert.equal(play.input(sequence[2]), true);
  assert.equal(play.phase, 'success');
  assert.equal(play.input(sequence[2]), false);
  play.preview();
  assert.equal(play.phase, 'preview');
  assert.equal(play.progress, 0);
});
