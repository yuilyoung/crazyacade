import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as engine from '../src/match-engine.js';
import { initializeRelay } from '../src/relay.js';
import { setup, send, close, waitFor } from './fixtures/relay-server.mjs';

function match() {
  const p = {id:'me', x:3, y:3, alive:true, bubbleTicks:0, nextMoveTick:3, socket:{readyState:1, OPEN:1}};
  const room = {arena:{width:13, height:11}, mode:'duel', tick:0, players:new Map([[p.id,p]]),
    solid:new Set(), soft:new Set(), orbs:new Map(), items:new Map(), waves:[], dartEffects:[]};
  return {p,room,ack:() => engine.movementAck(p),step:() => engine.stepMatch(room)};
}

test('release retires a withdrawn repeat but cannot overtake a pending press', () => {
  const {p,ack,step} = match();
  engine.queueInput(p,'right',undefined,1);
  engine.queueInput(p,'right','repeat',2);
  engine.queueInput(p,'right','release',3);
  step(); step();
  assert.deepEqual([p.x,ack()],[3,0]);
  step();
  assert.deepEqual([p.x,ack()],[4,3]);
  engine.queueInput(p,'up','repeat',4);
  engine.queueInput(p,'up','release',5);
  assert.equal(ack(),5);
  step(); step();
  assert.equal(p.y,3);
});

test('superseded repeats retire, a different repeat waits behind a press and blocked moves settle', () => {
  const {p,room,ack,step} = match();
  engine.queueInput(p,'right','repeat',3);
  engine.queueInput(p,'right','repeat',6);
  assert.equal(ack(),0);
  engine.queueInput(p,'up',undefined,9);
  assert.equal(ack(),6);
  engine.queueInput(p,'right','repeat',10);
  step(); step(); step();
  assert.deepEqual([p.x,p.y,ack()],[3,4,9]);
  step();
  assert.equal(ack(),9);
  room.solid.add('4,4');
  step();
  assert.deepEqual([p.x,p.y,ack()],[3,4,10]);
  engine.queueInput(p,'left',undefined,9);
  engine.queueInput(p,'left',undefined,10);
  step(); step();
  assert.equal(p.x,3);
});

test('a press and same-direction repeats settle on one authoritative step', () => {
  const {p,ack,step} = match();
  engine.queueInput(p,'up',undefined,1);
  engine.queueInput(p,'up','repeat',2);
  engine.queueInput(p,'up','repeat',3);
  step(); step();
  assert.equal(ack(),0);
  step(); step(); step();
  assert.deepEqual([p.y,ack()],[4,3]);
});

test('clearing input during a lock or disconnect retires every pending sequence', () => {
  const {p,ack,step} = match();
  engine.queueInput(p,'right',undefined,1);
  engine.queueInput(p,'up','repeat',2);
  p.bubbleTicks=5;
  step();
  assert.equal(ack(),2);
  engine.queueInput(p,'up',undefined,3);
  engine.clearInput(p);
  assert.equal(ack(),3);
  p.bubbleTicks=0;
  engine.queueInput(p,'left',undefined,2);
  step(); step(); step();
  assert.deepEqual([p.x,p.y],[3,3]);
});

test('sockets publish scoped movement receipts across duplicates, resume and a new round', async t => {
  const {join,connect} = await setup(t, {}, {tickMs:30});
  const room = {roomId:'movement-receipts',mode:'duel',mapId:'garden',itemMode:false,reconnect:true};
  const first = await join(room), other = await join(room);
  await waitFor(() => first.state.phase === 'playing');
  const actor = client => client.state.players.find(p => p.id === first.playerId);
  const matchId = first.state.matchId;
  const move = (client, action, moveSeq, id=matchId) => send(client,'input',{action,moveSeq,matchId:id});
  assert.equal(actor(first).moveAck,0);
  move(first,'left',90,'stale-round');
  move(first,'left','1');
  move(first,'place_orb',40);
  send(first,'input',{action:'left',moveSeq:99});
  move(first,'right',1);
  await waitFor(() => actor(other).moveAck === 1);
  assert.deepEqual([actor(other).x,actor(other).y,actor(other).bombsPlaced],[2,1,0]);
  move(first,'right',1);
  const settleAt = other.state.tick + 3;
  await waitFor(() => other.state.tick >= settleAt);
  assert.deepEqual([actor(other).x,actor(other).moveAck],[2,1]);
  send(first,'input',{action:'left'});
  await waitFor(() => actor(other).x === 1);
  assert.equal(actor(other).moveAck,1);
  const {resumeToken} = first.messages.find(m => m.type === 'joined');
  await close(first);
  await waitFor(() => actor(other).connected === false);
  const resumed = await connect();
  send(resumed,'resume',{playerId:first.playerId,roomId:room.roomId,resumeToken});
  await waitFor(() => resumed.state?.phase === 'playing');
  assert.equal(actor(resumed).moveAck,1);
  move(resumed,'right',1); move(resumed,'up',2);
  await waitFor(() => actor(other).moveAck === 2);
  assert.deepEqual([actor(other).x,actor(other).y],[1,2]);
  send(resumed,'input',{action:'place_orb'});
  await waitFor(() => other.state.phase === 'finished');
  send(resumed,'rematch',{ready:true,matchId}); send(other,'rematch',{ready:true,matchId});
  await waitFor(() => resumed.state?.phase === 'playing' && resumed.state.matchId !== matchId);
  const nextId=resumed.state.matchId;
  assert.equal(actor(resumed).moveAck,0);
  move(resumed,'right',99,matchId); move(resumed,'up',1,nextId);
  await waitFor(() => actor(other).moveAck === 1);
  assert.deepEqual([actor(other).x,actor(other).y],[1,2]);
});

test('a round ending between ticks resolves the pending press without moving', async t => {
  const {join} = await setup(t, {}, {tickMs:60000});
  const room = {roomId:'move-ack-finish'};
  const first = await join(room), other = await join(room);
  await waitFor(() => first.state.phase === 'playing');
  send(first,'input',{action:'right',moveSeq:5,matchId:first.state.matchId});
  send(first,'ping');
  await waitFor(() => first.messages.some(m => m.type === 'pong'));
  send(other,'leave');
  await waitFor(() => first.state.phase === 'finished');
  const me = first.state.players.find(p => p.id === first.playerId);
  assert.deepEqual([me.x,me.y,me.moveAck],[1,1,5]);
});

test('practice rescue clears a pending step and retains its receipt', () => {
  const {p,room,ack,step} = match();
  Object.assign(room,{phase:'playing',practice:true,itemMode:true});
  Object.assign(p,{bubbleTicks:3,rescueNeedles:1});
  engine.queueInput(p,'right',undefined,2);
  assert.equal(engine.useRescueNeedle(room,p),true);
  assert.equal(ack(),2);
  step(); step(); step();
  assert.deepEqual([p.x,p.y],[3,3]);
});

test('respawning in the same round retires old input and preserves duplicate protection', () => {
  const {p,room,ack,step} = match();
  Object.assign(room,{mode:'team', phase:'playing', ruleSet:'relay'});
  Object.assign(p,{slot:0, alive:false, respawnAt:1});
  initializeRelay(room);
  engine.queueInput(p,'right',undefined,4);
  step();
  assert.equal(p.alive,true);
  assert.deepEqual([p.x,p.y,ack()],[1,1,4]);
  engine.queueInput(p,'right',undefined,4);
  step();
  assert.deepEqual([p.x,p.y,ack()],[1,1,4]);
});

test('bot slots omit movement receipts in a shared practice snapshot', async t => {
  const {join} = await setup(t);
  const client = await join({practice:true});
  const humans = client.state.players.filter(p => !p.isBot);
  const bots = client.state.players.filter(p => p.isBot);
  assert.equal(bots.length,7);
  assert.deepEqual(humans.map(p => p.moveAck),[0]);
  assert.ok(bots.every(p => !Object.hasOwn(p,'moveAck')));
});
