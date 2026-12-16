import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { send, setup, waitFor } from './fixtures/relay-server.mjs';

test('actual server limits native control floods while healthy game ticks and JSON pings continue', { timeout: 15000 }, async t => {
  const server = await setup(t), players = [];
  for (let index = 0; index < 8; index++) players.push(await server.join({ roomId: 'native-control', mode: 'team', ruleSet: 'relay' }));
  await waitFor(() => players.every(player => player.state?.phase === 'playing'));
  for (const method of ['ping', 'pong']) {
    const attacker = await server.connect(), closed = once(attacker.ws, 'close');
    const tickBefore = players[0].state.tick;
    for (let count = 0; count < 100; count++) attacker.ws[method]('native flood');
    assert.equal((await closed)[0], 1008);
    const messagesBefore = players[0].messages.length;
    players[0].ws.send(JSON.stringify({ type: 'ping' }));
    await waitFor(() => players[0].messages.slice(messagesBefore).some(message => message.type === 'pong'));
    await waitFor(() => players.every(player => player.state.tick > tickBefore));
    assert.ok(players.every(player => player.ws.readyState === player.ws.OPEN));
  }
  const metrics = await fetch(`http://127.0.0.1:${server.port}/health/runtime`).then(response => response.json());
  assert.equal(metrics.rateLimitedSockets, 2);
  assert.equal(metrics.connections, 8);
  assert.equal(metrics.rooms, 1);
});

test('transient write pressure can skip running ticks while preserving the final state and rematch vote', async t => {
  // Deterministic soft backlog, without blocking or filling a real network buffer.
  const preload = `import { createRequire } from 'node:module';
    const ws = createRequire(process.cwd() + '/package.json')('ws');
    Object.defineProperty(ws.prototype, 'bufferedAmount', { get: () => 65536 });`;
  const server = await setup(t, { RUNTIME_SEND_SOFT_BYTES: '65536', RUNTIME_SEND_MAX_DELAY_MS: '30000' }, { preload, tickMs: 1 });
  const first = await server.join({ roomId: 'backlog-duel' });
  const other = await server.join({ roomId: 'backlog-duel' });
  // While pressure suppresses all running snapshots, let the round clock finish.
  await waitFor(() => other.state.phase === 'finished');
  assert.equal(other.state.remaining, 0);
  assert.equal(other.state.result.scoreboard.length, 2);
  assert.equal(other.messages.some(message => message.phase === 'playing' && message.tick > 0), false);
  send(other, 'rematch', { matchId: other.state.matchId });
  await waitFor(() => first.state.rematch.readyPlayerIds.includes(other.playerId));
  assert.equal(first.state.phase, 'finished');
});
