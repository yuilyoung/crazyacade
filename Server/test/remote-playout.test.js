import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRemotePlayout } from '../public/remote-playout.js';
import { createNetworkTiming } from '../public/network-timing.js';

function record(gaps) {
  const playout = createRemotePlayout(), diagnostic = createNetworkTiming();
  let now = 1000, tick = 0;
  const observe = () => diagnostic.observe({ roomId: 'room', matchId: 'match', round: 1, phase: 'playing', tick }, now);
  playout.baseline(tick, now);
  observe();
  function advance(gap) { now += gap; playout.observe(++tick, now); observe(); }
  for (const gap of gaps) advance(gap);
  return { playout, diagnostic, advance, get tick() { return tick; }, get now() { return now; },
    deadline: () => playout.deadline(tick, 1, now, playout.tickMs) };
}

test('the same diagnostic jitter can produce different motion pacing', () => {
  const steady = record([110, 110, 110, 110, 110, 110]);
  const uneven = record([110, 90, 110, 90, 110, 90]);
  assert.equal(steady.diagnostic.sample().jitterMs, 10);
  assert.equal(uneven.diagnostic.sample().jitterMs, 10);
  assert.equal(steady.playout.receiveGapMs, 300);
  assert.equal(steady.deadline(), steady.now + steady.playout.tickMs);
  assert.equal(uneven.playout.receiveGapMs, 500);
  assert.equal(uneven.deadline(), uneven.now + 100 + 26);
});

test('same or older ticks cannot change the pacing of confirmed moves', () => {
  const run = record([110, 90, 110, 90, 110, 90]);
  const control = record([110, 90, 110, 90, 110, 90]);
  run.playout.observe(run.tick, run.now + 90);
  run.playout.observe(run.tick - 1, run.now + 95);
  run.advance(110);
  control.advance(110);
  assert.equal(run.deadline(), control.deadline());
  assert.equal(run.playout.tickMs, control.playout.tickMs);
});

test('the reserve stays bounded and gives back four milliseconds per tick', () => {
  const wide = record([350, 20, 350, 20]);
  assert.equal(wide.deadline(), (wide.tick + 1) * 100 + 1200);
  assert.equal(wide.playout.tickMs, 100, 'bursts and stalls do not alter the estimate');
  const release = record([110, 90, 110, 90, 110, 90, ...Array(13).fill(100)]);
  assert.equal(release.deadline(), release.now + 126);
  for (const reserve of [22, 18, 14, 10, 6, 2, 0]) {
    release.advance(100);
    assert.equal(release.deadline(), release.now + 100 + reserve);
  }
});

test('a new baseline or explicit reset discards an established reserve', () => {
  const { playout } = record([110, 90, 110, 90, 110, 90]);
  playout.baseline(0, 3500);
  assert.equal(playout.receiveGapMs, 300);
  assert.equal(playout.tickMs, 100);
  playout.observe(1, 3600);
  assert.equal(playout.deadline(1, 1, 3600, 100), 3700);
  playout.reset();
  assert.equal(playout.receiveGapMs, 300);
  assert.equal(playout.tickMs, 100);
});
