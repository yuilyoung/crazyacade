import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { battleState, checkpoint, connect, disconnect, fixtureRoom, receive, restore, seats, step } from './room.mjs';

const base = new URL(process.env.POPPOP_REPLAY_URL ?? 'http://127.0.0.1:45182');
assert.ok(['127.0.0.1', 'localhost'].includes(base.hostname) && base.protocol === 'http:');

function firstMessage(socket) {
  return new Promise((resolve, reject) => {
    const signal = AbortSignal.timeout(5000);
    signal.addEventListener('abort', () => reject(new Error('Fixture socket timed out')), { once: true });
    socket.addEventListener('message', event => resolve(JSON.parse(event.data)), { once: true, signal });
    socket.addEventListener('error', () => reject(new Error('Fixture socket failed')), { once: true, signal });
  });
}

async function http(path, method) {
  const response = await fetch(new URL(path, base), { method, signal: AbortSignal.timeout(5000) });
  assert.equal(response.status, 200, await response.clone().text());
  return response.json();
}

test('eight socket seats replay the Node engine with durable checkpoints and ordered movement acknowledgments', async t => {
  const room = fixtureRoom();
  const sockets = new Set();
  t.after(() => { for (const socket of sockets) socket.close(); });
  const trace = [];
  function compare(observed) {
    assert.deepEqual(observed, battleState(room));
    trace.push(structuredClone(observed));
  }

  async function peer(seat) {
    const url = new URL('/socket', base);
    url.protocol = 'ws:';
    url.searchParams.set('seat', seat);
    const socket = new WebSocket(url);
    sockets.add(socket);
    const connection = connect(room, seat);
    assert.deepEqual(await firstMessage(socket), { type: 'ready', ...connection, matchId: room.matchId });
    return { socket, connection };
  }

  async function submit(peer, command) {
    const reply = firstMessage(peer.socket);
    peer.socket.send(JSON.stringify(command));
    const local = receive(room, peer.connection, command);
    assert.deepEqual(await reply, local);
    return local;
  }

  async function tick() {
    step(room);
    compare(await http('/tick', 'POST'));
  }

  compare(await http('/fixture', 'POST'));
  const players = [];
  for (const seat of seats) players.push(await peer(seat));
  compare(await http('/state'));
  assert.equal(trace.at(-1).players.filter(p => p.connected).length, 8);

  for (const [index, p] of players.entries()) {
    const direction = index < 4 ? 'right' : 'left';
    assert.deepEqual(await submit(p, { action: direction, moveSeq: 1 }), { accepted: true, ack: 0 });
    assert.equal((await submit(p, { action: 'place_orb' })).accepted, true);
  }
  await tick();
  const initial = trace[0].players;
  assert.ok(trace.at(-1).players.filter((p, i) => p.x !== initial[i].x).length >= 4);
  assert.ok(trace.at(-1).players.every(p => p.ack === 1 && p.bombsPlaced === 1));
  assert.equal(trace.at(-1).orbs.length, 8);

  assert.deepEqual(await submit(players[0], { action: 'down', moveSeq: 4 }), { accepted: true, ack: 1 });
  assert.deepEqual(await submit(players[0], { action: 'down', phase: 'repeat', moveSeq: 6 }), { accepted: true, ack: 1 });
  assert.deepEqual(await submit(players[0], { action: 'down', phase: 'release', moveSeq: 5 }),
    { accepted: false, reason: 'duplicate-or-reordered', ack: 1 });
  assert.deepEqual(await submit(players[0], { action: 'down', phase: 'release', moveSeq: 7 }), { accepted: true, ack: 1 });
  compare(await http('/state'));
  assert.equal(restore(structuredClone(checkpoint(room))).players.get(seats[0]).moveReceipt.beforeRepeat, 4);

  const old = players[0];
  players[0] = await peer(seats[0]);
  assert.deepEqual(await submit(old, { action: 'down', moveSeq: 8 }), { accepted: false, reason: 'stale-generation' });
  assert.equal(disconnect(room, old.connection), false);
  old.socket.close();
  compare(await http('/state'));
  assert.equal(trace.at(-1).players[0].ack, 7);
  assert.deepEqual(await submit(players[0], { action: 'down', moveSeq: 7 }),
    { accepted: false, reason: 'duplicate-or-reordered', ack: 7 });
  assert.deepEqual(await submit(players[0], { action: 'down', moveSeq: 8 }), { accepted: true, ack: 7 });
  for (let i = 0; i < 104; i++) await tick();
  assert.ok(trace.some(frame => frame.waves.length));
  assert.ok(trace.some(frame => frame.soft.length < trace[0].soft.length));
  assert.ok(trace.some(frame => frame.map.phase === 1));
  assert.equal(trace.at(-1).players[0].ack, 8);
  assert.equal(trace.at(-1).matchId, trace[0].matchId);

  const evidence = {
    engine: 'workerd-durable-object-vs-node', players: 8,
    ticks: trace.at(-1).tick, comparedStates: trace.length, movementAck: 8,
    transportGeneration: players[0].connection.generation,
    manualTick: true, randomPickups: false, paidOrHostedResource: false,
    traceSha256: createHash('sha256').update(JSON.stringify(trace)).digest('hex')
  };
  t.diagnostic(JSON.stringify(evidence));
});
