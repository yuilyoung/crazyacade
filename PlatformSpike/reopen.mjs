import assert from 'node:assert/strict';
import test from 'node:test';
import { battleState, checkpoint, connect, fixtureRoom, receive, reconcileSeats, restore, seats, step } from './room.mjs';

const base = new URL(process.env.POPPOP_REPLAY_URL ?? 'http://127.0.0.1:45182');
assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname) && base.protocol === 'http:');

test('a restored checkpoint retains only inputs owned by a surviving socket generation', () => {
  const room = fixtureRoom();
  const old = connect(room, seats[0]);
  const current = connect(room, seats[0]);
  for (const message of [{ action: 'right', moveSeq: 1 }, { action: 'place_orb' }]) {
    assert.equal(receive(room, current, message).accepted, true);
  }
  const saved = checkpoint(room);
  for (const attachments of [[], [old]]) {
    const restarted = restore(structuredClone(saved));
    assert.equal(reconcileSeats(restarted, attachments), true);
    assert.equal(reconcileSeats(restarted, attachments), false);
    step(restarted);
    const seat = battleState(restarted).players[0];
    assert.deepEqual([seat.connected, seat.x, seat.ack, seat.bombsPlaced], [false, 1, 1, 0]);
    const next = connect(restarted, seats[0]);
    assert.deepEqual(receive(restarted, next, { action: 'right', moveSeq: 1 }),
      { accepted: false, reason: 'duplicate-or-reordered', ack: 1 });
    assert.deepEqual(receive(restarted, next, { action: 'right', moveSeq: 2 }), { accepted: true, ack: 1 });
    step(restarted);
    const updated = battleState(restarted).players[0];
    assert.deepEqual([updated.x, updated.ack, updated.bombsPlaced], [2, 2, 0]);
  }
  const resumed = restore(structuredClone(saved));
  assert.equal(reconcileSeats(resumed, [current, old]), false);
  step(resumed);
  const seat = battleState(resumed).players[0];
  assert.deepEqual([seat.connected, seat.x, seat.ack, seat.bombsPlaced], [true, 2, 1, 1]);
});

test('the local replay preserves the fixture and seat acknowledgment across a workerd restart', async t => {
  const response = await fetch(new URL('/state', base), { signal: AbortSignal.timeout(5000) });
  assert.equal(response.status, 200);
  const state = await response.json();
  assert.equal(state.tick, 105);
  assert.equal(state.matchId, 'fixture-round-1');
  assert.equal(state.players.length, 8);
  assert.ok(state.players.every(player => !player.connected), 'no sockets survived the process restart');
  const prior = state.players.find(player => player.id === 'seat-0');
  assert.ok(prior);
  assert.equal(prior.ack, 8);

  const url = new URL('/socket?seat=seat-0', base);
  url.protocol = 'ws:';
  const socket = new WebSocket(url);
  t.after(() => socket.close());
  const signal = AbortSignal.timeout(5000);
  const result = await new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('Reconnect timed out')), { once: true });
    socket.addEventListener('message', event => resolve(JSON.parse(event.data)), { once: true, signal });
  });
  assert.deepEqual(result, { type: 'ready', seat: 'seat-0', generation: 3, matchId: state.matchId });
  t.diagnostic(JSON.stringify({ sameSeat: true, sameMatch: true, tick: state.tick, movementAck: prior.ack }));
});
