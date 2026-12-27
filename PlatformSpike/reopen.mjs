import assert from 'node:assert/strict';
import test from 'node:test';

const base = new URL(process.env.POPPOP_REPLAY_URL ?? 'http://127.0.0.1:45182');
assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname) && base.protocol === 'http:');

test('the local replay preserves the fixture and seat acknowledgment across a workerd restart', async t => {
  const response = await fetch(new URL('/state', base), { signal: AbortSignal.timeout(5000) });
  assert.equal(response.status, 200);
  const state = await response.json();
  assert.equal(state.tick, 105);
  assert.equal(state.matchId, 'fixture-round-1');
  assert.equal(state.players.length, 8);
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
