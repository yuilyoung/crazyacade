import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMatchmakingViewModel } from '../public/matchmaking-viewmodel.js';
import { close, send, setup, waitFor } from './fixtures/relay-server.mjs';

test('two duel clients see the equipped friend after joining and reconnecting', async t => {
  const server = await setup(t);
  const first = await server.join({ roomId: 'friend-walk', reconnect: true, friendId: 'mist-otter' });
  const peer = await server.join({ roomId: 'friend-walk' });
  await waitFor(() => first.state.phase === 'playing');
  const own = client => client.state.players.find(p => p.id === first.playerId);
  assert.equal(own(peer).friendId, 'mist-otter');
  assert.equal(Object.hasOwn(peer.state.players.find(p => p.id === peer.playerId), 'friendId'), false);
  const combat = player => [player.maxOrbs, player.range, player.speedLevel, player.moveCooldownTicks];
  assert.deepEqual(combat(own(peer)), combat(peer.state.players.find(p => p.id === peer.playerId)));
  const {roomId, playerId, resumeToken} = first.messages.find(m => m.type === 'joined');
  await close(first);
  const resumed = await server.connect();
  send(resumed, 'resume', { roomId, playerId, resumeToken });
  await waitFor(() => resumed.state?.phase === 'playing');
  assert.equal(own(resumed).friendId, 'mist-otter');
  send(resumed, 'input', { action: 'right' });
  await waitFor(() => own(peer).x === 2);
  assert.equal(own(peer).friendId, 'mist-otter');
});

test('practice accepts known friends and rejects invalid selections before admission', async t => {
  const server = await setup(t), client = await server.connect();
  for (const friendId of [null, {}, '', 'unknown']) {
    const reply = await server.sendJoin(client, { practice: true, friendId });
    assert.equal(reply.code, 'invalid_selection');
  }
  const practice = await server.join({ practice: true, friendId: 'sprout-snail' });
  assert.equal(practice.state.players.find(p => p.id === practice.playerId).friendId, 'sprout-snail');
  assert.ok(practice.state.players.filter(p => p.isBot).every(p => !Object.hasOwn(p, 'friendId')));
});

test('ranked queue and next match preserve cosmetics across all eight clients', async t => {
  const server = await setup(t, {}, { tickMs: 2 });
  const clients = await Promise.all(Array.from({ length: 8 }, () => server.connect()));
  const ids = ['star-ray', 'mist-otter', 'sprout-snail'];
  for (const [i, client] of clients.entries()) {
    const vm = createMatchmakingViewModel();
    vm.configure({ enabled: true, connection: 'connected' });
    assert.equal(vm.begin('friends-' + i), true);
    const payload = vm.joinPayload(null, { name: 'Player' + i, friendId: ids[i] });
    assert.equal(payload.friendId, ids[i]);
    client.ws.send(JSON.stringify(payload));
  }
  await waitFor(() => clients.every(c => c.state?.players.length === 8));
  for (const viewer of clients) {
    for (const [i, client] of clients.entries()) {
      assert.equal(viewer.state.players.find(p => p.id === client.playerId).friendId, ids[i]);
    }
  }
  await waitFor(() => clients.every(c => c.state?.phase === 'finished'), 10000);
  const matchId = clients[0].state.matchId;
  for (const [i, client] of clients.entries()) send(client, 'next_match', { requestId: 'friends-next-' + i, matchId });
  await waitFor(() => clients.every(c => c.state.matchId !== matchId));
  for (const viewer of clients) assert.equal(viewer.state.players.find(p => p.name === 'Player0').friendId, 'star-ray');
});
