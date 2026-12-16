import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import { createLocalAssistantBridge } from '../src/local-assistant.js';
import { close, send, setup, waitFor } from './fixtures/relay-server.mjs';

const env = { ENABLE_LOCAL_AI_BRIDGE: 'true' };
const tokenRE = /^[A-Za-z0-9_-]{43}$/;
const vectors = { up: [0,1], down: [0,-1], left: [-1,0], right: [1,0] };
function request(port, command, {token, tick, action, origin, query = ''} = {}) {
  return fetch(`http://127.0.0.1:${port}/api/local-assistant/${command}${query}`, {
    method: command === 'state' ? 'GET' : 'POST',
    headers: {...(token && {authorization: `Bearer ${token}`}), ...(tick !== undefined && {'x-arena-tick': String(tick)}),
      ...(action && {'x-arena-action':action}), ...(origin && {origin}) }
  });
}
async function invite(owner) {
  const before = owner.messages.length;
  send(owner, 'assistant_invite');
  await waitFor(() => owner.messages.slice(before).some(m => m.type === 'assistant_invite'), 2000);
  return owner.messages.slice(before).find(m => m.type === 'assistant_invite');
}
async function activate(port, owner) {
  const result = await invite(owner);
  assert.equal(result.status, 'issued');
  assert.match(result.code, tokenRE);
  const claim = await request(port, 'claim', {token:result.code});
  assert.equal(claim.status, 201);
  assert.equal(claim.headers.get('cache-control'), 'no-store');
  const {token} = await claim.json();
  assert.match(token, tokenRE);
  return {token, code:result.code};
}
test('one private invite controls only the assigned ally and leaves regular practice unchanged', async t => {
  const {join,port} = await setup(t, env);
  const plain = await join({practice:true});
  assert.equal((await invite(plain)).status, 'unavailable');
  assert.equal(plain.state.assistantControl, undefined);
  const owner = await join({practice:true, aiPartnerStyle:'rescue', name:'PRIVATE_NICK', reconnect:true});
  const {token,code} = await activate(port, owner);
  assert.equal((await request(port, 'claim', {token:code})).status, 401);
  assert.equal((await request(port, 'claim', {token})).status, 401);
  assert.equal((await request(port, 'state', {token:code})).status, 401);
  assert.equal((await request(port, 'state', {token, origin:'https://unknown.invalid'})).status, 403);
  assert.equal((await invite(owner)).status,'connected');
  const view = await (await request(port, 'state', {token})).json();
  assert.equal(view.players.length, 4);
  assert.equal(view.players.filter(p => p.role === 'assistant').length, 1);
  assert.equal(view.players.filter(p => p.role === 'ally').length, 1);
  assert.equal(view.players.filter(p => p.role === 'enemy').length, 2);
  const text = JSON.stringify(view);
  for (const secret of [token,code,owner.playerId,owner.state.roomId,owner.state.matchId,owner.state.aiPartner.playerId,'PRIVATE_NICK']) {
    assert.ok(!text.includes(secret));
  }
  assert.equal((await request(port,'action',{token,tick:view.tick,action:'ranked_join'})).status,400);
  assert.equal((await request(port,'action',{token,tick:view.tick + 60,action:'left'})).status,409);
  const initial = view.players.find(p => p.role === 'assistant');
  const before = owner.messages.length;
  const clear = Object.entries(vectors).find(([, [dx,dy]]) => ![...view.solid,...view.crates].some(([x,y]) => x === initial.x + dx && y === initial.y + dy));
  assert.ok(clear,'spawn has open lane');
  const [action,[dx,dy]] = clear;
  assert.equal((await request(port,'action',{token,tick:view.tick,action})).status,202);
  assert.equal((await request(port,'action',{token,tick:view.tick,action})).status,409);
  await waitFor(() => owner.messages.slice(before).some(m => m.players?.some(p =>
    p.id === m.aiPartner?.playerId && p.x === initial.x + dx && p.y === initial.y + dy)));
  assert.ok(owner.messages.slice(before).some(m => m.assistantControl === 'manual'));
  await waitFor(() => owner.state.assistantControl === 'connected');
  assert.ok(!JSON.stringify(owner.state).includes(token));
  assert.ok(!JSON.stringify(owner.state).includes(code));
  send(owner, 'assistant_revoke');
  await waitFor(() => owner.state.assistantControl === 'bot');
  assert.equal((await request(port,'state',{token})).status,401);
});
test('owner disconnect, leave and a fresh match revoke old access', async t => {
  const {join,port,connect,sendJoin} = await setup(t, env);
  const owner = await join({practice:true,aiPartnerStyle:'block', reconnect:true});
  const joined = owner.messages.find(m => m.type === 'joined');
  const {token} = await activate(port, owner);
  await close(owner);
  assert.equal((await request(port,'state',{token})).status,401);
  const resumed = await connect();
  send(resumed,'resume',{roomId:joined.roomId,playerId:joined.playerId,resumeToken:joined.resumeToken});
  await waitFor(() => resumed.state?.assistantControl === 'bot');
  assert.equal((await request(port,'state',{token})).status,401);
  const nextToken = (await activate(port,resumed)).token;
  const closed = once(resumed.ws,'close');
  send(resumed,'leave');
  await closed;
  assert.equal((await request(port,'state',{token:nextToken})).status,401);
  assert.equal((await sendJoin(await connect(),{practice:true,aiPartnerStyle:'rescue'})).type,'joined');
  assert.equal((await request(port,'state',{token:nextToken})).status,401);
});
test('match finish invalidates the assistant even if the owner stays connected', async t => {
  const {join,port} = await setup(t, env, {tickMs:4});
  const owner = await join({practice:true,aiPartnerStyle:'rescue'});
  const {token} = await activate(port,owner);
  await waitFor(() => owner.state.phase === 'finished', 10000);
  assert.equal((await request(port,'state',{token})).status,401);
  assert.equal((await invite(owner)).status,'unavailable');
});
test('HTTP bridge is absent when the preview flag is off', async t => {
  const {port,join} = await setup(t,{ ENABLE_LOCAL_AI_BRIDGE:'false' });
  const owner = await join({practice:true,aiPartnerStyle:'rescue'});
  assert.equal(owner.state.assistantControl,undefined);
  assert.equal((await invite(owner)).status,'unavailable');
  assert.equal((await request(port,'state')).status,404);
  assert.equal((await request(port,'claim')).status,404);
});

test('unclaimed code expires at 90 seconds without changing the game or creating a controller', () => {
  let now = 1000;
  const bridge = createLocalAssistantBridge({ enabled:true, now:() => now });
  const partner = { id:'bot', isBot:true, team:'blue' };
  const socket = { readyState:1, OPEN:1 };
  const room = { practice:true, mode:'team', ruleSet:'classic', phase:'playing', matchId:'one', aiPartner:{playerId:'bot'}, players:new Map() };
  const owner = { room, id:'owner', team:'blue', socket };
  room.players.set('owner',owner); room.players.set('bot',partner);
  const code = bridge.invite(owner);
  assert.equal(code.expiresAt,91000);
  now = 90999;
  assert.equal(bridge.status(room),'pending');
  now++;
  assert.equal(bridge.status(room),'bot');
  const req = { url:'/api/local-assistant/claim', method:'POST',
    socket:{ localPort:18800, remoteAddress:'127.0.0.1' }, headers: { host:'127.0.0.1:18800', authorization:'Bearer ' + code.code } };
  assert.equal(bridge.handle(req, {}, req.url, (status) => assert.equal(status,401)),true);
  assert.equal(room.phase,'playing');
});
