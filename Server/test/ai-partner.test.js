import { test } from 'node:test';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { close, provider, send, setup, waitFor } from './fixtures/relay-server.mjs';

test('AI partner: private balanced pairs play to a four-place unranked result without provider calls', async t => {
  const backend = await provider(t);
  const { join, errors } = await setup(t, { ...backend.env, ALLOW_DEV_GUESTS: 'false' }, { tickMs: 1 });
  const owners = await Promise.all(['rescue', 'block'].map(aiPartnerStyle =>
    join({ practice: true, aiPartnerStyle, itemMode: aiPartnerStyle === 'rescue', accessToken: 'unused' })));
  for (const [i, owner] of owners.entries()) {
    const state = owner.messages.find(m => m.type === 'state');
    assert.equal(state.players.length, 4);
    assert.equal(state.players.filter(p => p.isBot).length, 3);
    assert.equal(new Set(state.players.map(p => [p.x, p.y].join())).size, 4);
    const human = state.players.find(p => p.id === owner.playerId);
    const allies = state.players.filter(p => p.team === human.team && p.isBot);
    assert.equal(allies.length, 1);
    assert.equal(allies[0].name, ['구조 AI', '차단 AI'][i]);
    assert.deepEqual(state.aiPartner, { style: ['rescue', 'block'][i], playerId: allies[0].id });
    assert.equal(state.phase, 'playing');
    assert.equal(state.ranked, false);
    assert.equal(state.humanSlots, 1);
    assert.equal(state.matchmaking, null);
    await waitFor(() => owner.state.phase === 'finished', 10000);
    assert.deepEqual(owner.state.aiPartner, state.aiPartner);
    assert.equal(owner.state.result.scoreboard.length, 4);
    assert.equal(owner.state.resultSaving.status, 'unranked');
  }
  assert.deepEqual(backend.requests, []);
  assert.equal(errors(), '');
});

test('AI partner: invalid or mixed requests are rejected before admission; ordinary practice is unchanged', async t => {
  const backend = await provider(t);
  const { connect, sendJoin } = await setup(t, backend.env);
  const client = await connect();
  for (const fields of [
    ...[null, {}, ['rescue'], 'Rescue', 'block ', 'constructor', 1].map(aiPartnerStyle => ({ aiPartnerStyle })),
    { practice: false }, { roomId: 'friends' }, { mode: 'duel' }, { training: true }, { dailyCourse: true },
    { ruleSet: 'relay' }, { ruleSet: 'harmony' }, { seriesMode: 'party3' }, { practiceItemId: 'orb' },
    { humanSlots: 2 }, { teamPreference: 'pink' }, { quickDuel: true }, { matchmaking: true }
  ]) {
    const reply = await sendJoin(client, { practice: true, aiPartnerStyle: 'rescue', accessToken: 'unused', ...fields });
    assert.equal(reply.type, 'error', JSON.stringify(fields));
  }
  send(client, 'queue_join', { requestId: 'ranked', aiPartnerStyle: 'block' });
  await waitFor(() => client.messages.some(m => m.requestId === 'ranked'));
  assert.equal(client.messages.find(m => m.requestId === 'ranked').code, 'invalid_queue');
  assert.deepEqual(backend.requests, []);
  assert.equal((await sendJoin(client, { practice: true })).type, 'joined');
  await waitFor(() => client.state);
  assert.equal(client.state.players.length, 8);
  assert.equal('aiPartner' in client.state, false);
});

test('AI partner: private slot survives resume and is released on explicit leave', async t => {
  const { connect, join, sendJoin } = await setup(t);
  const owner = await join({ practice: true, aiPartnerStyle: 'block', reconnect: true });
  const { roomId, playerId, resumeToken } = owner.messages.find(m => m.type === 'joined');
  const partner = owner.state.aiPartner;
  assert.equal(partner?.style, 'block');
  const outsider = await connect();
  assert.equal((await sendJoin(outsider, { roomId, mode: 'team' })).code, 'room_unavailable');
  await close(owner);
  await Promise.all(Array.from({ length: 7 }, () => join({ practice: true })));
  assert.equal((await sendJoin(outsider, { practice: true, aiPartnerStyle: 'rescue' })).code, 'practice_unavailable');
  const resumed = await connect();
  send(resumed, 'resume', { roomId, playerId, resumeToken });
  await waitFor(() => resumed.state);
  assert.equal(resumed.playerId, playerId);
  assert.deepEqual(resumed.state.aiPartner, partner);
  send(resumed, 'leave');
  await once(resumed.ws, 'close');
  assert.equal((await sendJoin(outsider, { practice: true, aiPartnerStyle: 'rescue' })).type, 'joined');
  await waitFor(() => outsider.state);
  assert.notEqual(outsider.state.roomId, roomId);
  assert.equal(outsider.state.aiPartner.style, 'rescue');
});
