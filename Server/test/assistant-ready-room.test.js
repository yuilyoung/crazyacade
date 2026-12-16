import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLocalAssistantBridge } from '../src/local-assistant.js';
import { close, send, setup, waitFor } from './fixtures/relay-server.mjs';
const env = {ENABLE_LOCAL_AI_BRIDGE:'true'};
const wait = ms => new Promise(r => setTimeout(r,ms));
async function command(port, command, token, extra = {}) {
  return fetch(`http://127.0.0.1:${port}/api/local-assistant/${command}`,{
    method:command === 'state' ? 'GET' : 'POST', headers:{authorization:'Bearer '+token,...extra}});
}
async function issue(owner) {
  const start = owner.messages.length;
  send(owner,'assistant_invite');
  await waitFor(() => owner.messages.slice(start).some(x=>x.type==='assistant_invite'));
  const m = owner.messages.slice(start).find(x=>x.type==='assistant_invite');
  assert.equal(m.status,'issued');
  return m.code;
}
test('assistant invite is accepted before the clock and remains scoped to the match after start', async t => {
  const {join,port} = await setup(t,env);
  const owner = await join({practice:true,aiPartnerStyle:'rescue',assistantReadyRoom:true});
  assert.equal(owner.state.phase,'waiting');
  assert.equal(owner.state.players.length,4);
  assert.equal(owner.state.tick,0);
  assert.equal(owner.state.remainingSeconds,120);
  assert.deepEqual(owner.state.assistantReady,{ownerReady:false,canStart:false});
  const initial = owner.state.players.map(({x,y})=>[x,y]);
  const code = await issue(owner);
  await waitFor(() => owner.state.assistantControl === 'pending');
  send(owner,'assistant_ready',{ready:true});
  await waitFor(() => owner.state.assistantReady.ownerReady);
  assert.equal(owner.state.assistantReady.canStart,false);
  send(owner,'assistant_start');
  await wait(275);
  assert.equal(owner.state.phase,'waiting');
  assert.equal(owner.state.tick,0);
  assert.deepEqual(owner.state.players.map(({x,y})=>[x,y]),initial);
  const claim=await command(port,'claim',code);
  assert.equal(claim.status,201);
  const {token}=await claim.json();
  await waitFor(() => owner.state.assistantReady.canStart);
  const waiting=await command(port,'state',token);
  assert.equal(waiting.status,200);
  assert.equal((await waiting.json()).phase,'waiting');
  assert.equal((await command(port,'action',token,{'x-arena-tick':'0','x-arena-action':'right'})).status,409);
  send(owner,'assistant_start');
  await waitFor(() => owner.state.phase==='playing' && owner.state.tick>0);
  assert.equal(owner.state.roomId,owner.messages.find(m=>m.type==='joined').roomId);
  assert.equal(owner.state.assistantControl,'connected');
  const state=await command(port,'state',token);
  assert.equal(state.status,200);
  const view=await state.json();
  assert.equal(view.phase,'playing');
  assert.equal((await command(port,'action',token,{'x-arena-tick':String(view.tick),'x-arena-action':'wait'})).status,202);
});
test('explicit bot fallback revokes pending code and owner still must ready; flag absent keeps legacy start',async t=>{
  const {join,port}=await setup(t,env);
  const owner=await join({practice:true,aiPartnerStyle:'block',assistantReadyRoom:true});
  const oldCode=await issue(owner);
  send(owner,'assistant_revoke');
  await waitFor(()=>owner.state.assistantControl==='bot');
  assert.equal(owner.state.assistantReady.canStart,false);
  assert.equal((await command(port,'claim',oldCode)).status,401);
  send(owner,'assistant_ready',{ready:true});
  await waitFor(()=>owner.state.assistantReady.canStart);
  send(owner,'assistant_start');
  await waitFor(()=>owner.state.phase==='playing');
  assert.equal((await join({practice:true})).state.phase,'playing');
  assert.equal((await join({practice:true,aiPartnerStyle:'block'})).state.phase,'playing');
});
test('leaving during preparation invalidates the controller',async t=>{
  const {join,port}=await setup(t,env);
  const owner=await join({practice:true,aiPartnerStyle:'rescue',assistantReadyRoom:true});
  assert.equal(owner.state.phase,'waiting');
  const code=await issue(owner);
  const response=await command(port,'claim',code);
  assert.equal(response.status,201);
  const {token}=await response.json();
  await close(owner);
  assert.equal((await command(port,'state',token)).status,401);
});

test('expired code never silently unlocks Start; claiming a fresh code can wait for the host', () => {
  let now = 2000;
  const bridge = createLocalAssistantBridge({enabled:true,now:()=>now});
  const room = {practice:true,mode:'team',ruleSet:'classic',phase:'waiting',assistantReadyRoom:true,
    assistantOwnerReady:true,matchId:null,tick:0,arena:{width:1,height:1},players:new Map(),
    aiPartner:{playerId:'bot'},solid:new Set(),soft:new Set(),items:new Map(),orbs:new Map(),waves:[]};
  const socket = {readyState:1,OPEN:1};
  const owner = {room,id:'owner',team:'blue',socket};
  const bot = {id:'bot',team:'blue',isBot:true};
  room.players.set('owner',owner); room.players.set('bot',bot);
  function call(command, token) {
    const req = {url:'/api/local-assistant/'+command,method:command==='state'?'GET':'POST',
      socket:{localPort:18900,remoteAddress:'127.0.0.1'},headers:{host:'127.0.0.1:18900',authorization:'Bearer '+token}};
    let result;
    bridge.handle(req,{},req.url,(status,body)=>{result={status,body:JSON.parse(body)};});
    return result;
  }
  const old = bridge.invite(owner);
  now += 90000;
  assert.equal(bridge.status(room),'expired');
  assert.equal(bridge.readiness(room).canStart,false);
  assert.equal(call('claim',old.code).status,401);
  const fresh = bridge.invite(owner);
  Object.assign(bot,{input:'right',repeatInput:'right',placeRequested:true,dartRequested:true});
  const claim = call('claim',fresh.code);
  assert.equal(bot.assistantControlsInput,true);
  assert.equal(bot.input,null);
  assert.equal(bot.repeatInput,null);
  assert.equal(bot.placeRequested,false);
  assert.equal(bot.dartRequested,false);
  assert.equal(claim.status,201);
  now += 160000;
  assert.equal(call('state',claim.body.token).status,200);
  assert.equal(bridge.readiness(room).canStart,true);
  bridge.begin(room,'match'); room.matchId='match'; room.phase='playing';
  assert.equal(call('state',claim.body.token).status,200);
  Object.assign(bot,{input:'left',repeatInput:'left',placeRequested:true});
  now += 130000;
  assert.equal(call('state',claim.body.token).status,401);
  assert.equal(bot.assistantControlsInput,undefined);
  assert.equal(bot.input,null);
  assert.equal(bot.repeatInput,null);
  assert.equal(bot.placeRequested,false);
});

test('claimed partner stays idle while other bots run, then resumes only after revoke',async t=>{
  const {join,port}=await setup(t,env);
  const owner=await join({practice:true,aiPartnerStyle:'block',assistantReadyRoom:true});
  const id=owner.state.aiPartner.playerId;
  const coords=p=>[p.x,p.y,p.facing];
  const partner=()=>owner.state.players.find(p=>p.id===id);
  const initial=coords(partner());
  const initialEnemies=owner.state.players.filter(p=>p.isBot&&p.id!==id).map(coords);
  const claim=await command(port,'claim',await issue(owner));
  assert.equal(claim.status,201);
  const {token}=await claim.json();
  send(owner,'assistant_ready',{ready:true});
  await waitFor(()=>owner.state.assistantReady.canStart);
  send(owner,'assistant_start');
  await waitFor(()=>owner.state.phase==='playing' && owner.state.tick>=15);
  assert.deepEqual(coords(partner()),initial);
  assert.notDeepEqual(owner.state.players.filter(p=>p.isBot&&p.id!==id).map(coords),initialEnemies);
  assert.equal(owner.state.assistantControl,'connected');
  send(owner,'assistant_revoke');
  await waitFor(()=>owner.state.assistantControl==='bot');
  await waitFor(()=>JSON.stringify(coords(partner()))!==JSON.stringify(initial));
  assert.equal((await command(port,'state',token)).status,401);
});
