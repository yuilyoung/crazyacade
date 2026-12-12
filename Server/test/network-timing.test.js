import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createNetworkTiming } from '../public/network-timing.js';

const snapshot = (tick, extra = {}) => ({ roomId:'room', matchId:'match', round:1, phase:'playing', tick, ...extra });
const empty = { rttMs:null, jitterMs:null, lastGapMs:null, maxGapMs:null, skippedTicks:0, sampleCount:0 };

test('timing distinguishes delayed or bunched delivery from coalesced server ticks', () => {
  const timing = createNetworkTiming();
  timing.observe(snapshot(10), 0);
  assert.deepEqual(timing.sample(), empty);
  timing.observe(snapshot(11), 130);
  timing.observe(snapshot(11), 180); // Same-tick status update cannot reset the clock.
  timing.observe(snapshot(12), 200);
  timing.observe(snapshot(15), 500); // Three ticks took 300 ms as expected.
  assert.deepEqual(timing.sample(), {
    rttMs:null, jitterMs:20, lastGapMs:300, maxGapMs:300, skippedTicks:2, sampleCount:3
  });
});

test('recurring stable ticks retire old gaps and coalescing counts from the recent window', () => {
  const timing = createNetworkTiming();
  timing.observe(snapshot(0), 0);
  timing.observe(snapshot(3), 400);
  for (let tick = 4; tick < 36; tick++) timing.observe(snapshot(tick), 400 + (tick - 3) * 100);
  assert.deepEqual(timing.sample(), {
    rttMs:null, jitterMs:0, lastGapMs:100, maxGapMs:100, skippedTicks:0, sampleCount:32
  });
});

test('new room, match, round, resumed play and reversed tick or clock establish a fresh baseline', () => {
  for (const [newState, now] of [
    [snapshot(12,{roomId:'other'}), 300], [snapshot(12,{matchId:'next'}), 300],
    [snapshot(12,{round:2}), 300], [snapshot(4), 300], [snapshot(12), 50],
    [snapshot(11,{phase:'finished'}), 300]
  ]) {
    const timing = createNetworkTiming();
    timing.observe(snapshot(10), 0);
    timing.observe(snapshot(11), 200);
    assert.equal(timing.sample().jitterMs, 100);
    timing.observe(newState, now);
    assert.deepEqual(timing.sample(), empty);
  }
  const timing = createNetworkTiming();
  timing.observe(snapshot(10,{phase:'waiting'}), 0);
  timing.observe(snapshot(11), 60000);
  assert.deepEqual(timing.sample(), empty);
});

test('one periodic ping measures only a matching in-flight interval', () => {
  const timing = createNetworkTiming();
  timing.pong(0);
  assert.equal(timing.sample().rttMs, null);
  assert.equal(timing.ping(10), true);
  assert.equal(timing.ping(20), false);
  timing.pong(53);
  timing.pong(100);
  assert.equal(timing.sample().rttMs, 43);
  assert.equal(timing.ping(3009), false);
  assert.equal(timing.ping(5010), true);
  assert.equal(timing.ping(11000), false, 'an unanswered probe owns the slot');
  timing.pong(15011);
  assert.equal(timing.sample().rttMs, null, 'an expired response is discarded');
  assert.equal(timing.ping(15012), true);
  timing.pong(15029);
  assert.equal(timing.sample().rttMs, 17);
});

test('visibility or connection reset clears pending responses and measurements without a ping burst', () => {
  const timing = createNetworkTiming();
  assert.equal(timing.ping(0), true);
  timing.pong(16);
  timing.observe(snapshot(1), 30);
  timing.observe(snapshot(2), 180);
  assert.equal(timing.ping(5000), true);
  timing.reset();
  timing.pong(5040);
  assert.deepEqual(timing.sample(), empty);
  assert.equal(timing.ping(5041), false);
  timing.observe(snapshot(400), 60000);
  assert.deepEqual(timing.sample(), empty);
  assert.equal(timing.ping(60001), true);
});
