import test from 'node:test';
import assert from 'node:assert/strict';
import { createArenaViewModel } from '../public/arena-viewmodel.js';
const playing = () => ({ phase:'playing', ruleSet:'harmony', players:[{id:'me',alive:true,bubbleTicks:0,team:'blue'}], relay:{carrierId:'me',charges:{passes:2,rescue:1,total:3},goal:7,scores:{blue:0,pink:0}} });
test('VM copies and deeply freezes state and settings without exposing source references', () => {
 const vm=createArenaViewModel(), source=playing(); vm.receive(source); source.players[0].alive=false;
 assert.equal(vm.snapshot.players[0].alive,true); assert.throws(()=>{vm.snapshot.players.push({});},TypeError);
 const settings={bindings:{up:'KeyW'}}; vm.configure({settings}); settings.bindings.up='KeyZ'; assert.equal(vm.view.settings.bindings.up,'KeyW');
});
test('VM gates actual transport commands on connection, modal, phase and authoritative player', () => {
 const sent=[]; const vm=createArenaViewModel({transport:{send:m=>sent.push(m)}}); vm.receive(playing());
 assert.equal(vm.input('pass_star'),false); vm.configure({playerId:'me',connection:'connected'});
 assert.equal(vm.input('pass_star'),true); assert.deepEqual(sent,[{type:'input',action:'pass_star'}]);
 vm.configure({modalOpen:true}); assert.equal(vm.input('up'),false); vm.configure({modalOpen:false});
 assert.equal(vm.input('invented'),false); const s=playing(); s.players[0].bubbleTicks=2; vm.receive(s); assert.equal(vm.input('up'),false);
});
test('a permanently eliminated solo practice player can start over while the bots finish', () => {
  const vm = createArenaViewModel();
  vm.configure({playerId:'me', connection:'connected'});
  const practice = {phase:'playing', practice:true, ruleSet:'classic', players:[{id:'me',alive:false}]};
  vm.receive(practice);
  assert.equal(vm.view.canRetryPractice, true);
  for (const patch of [
    {practice:false}, {ruleSet:'harmony'}, {ruleSet:'relay'}, {seriesMode:'party3'},
    {dailyCourse:true}, {training:{status:'active'}}, {phase:'finished'},
    {players:[{id:'me',alive:true,bubbleTicks:8}]}
  ]) {
    vm.receive({...practice,...patch});
    assert.equal(vm.view.canRetryPractice, false);
  }
  vm.receive(practice);
  vm.configure({connection:'reconnecting'});
  assert.equal(vm.view.canRetryPractice, false);
});

test('only the connected, trapped practice player can activate a held needle', () => {
  const sent = [];
  const vm = createArenaViewModel({ transport: { send: message => sent.push(message) } });
  const player = { id: 'me', alive: true, isBot: false, connected: true, bubbleTicks: 8, rescueNeedles: 1 };
  const state = { phase: 'playing', practice: true, itemMode: true, players: [player] };
  vm.configure({ playerId: player.id, connection: 'connected' });
  vm.receive(state);
  assert.equal(vm.input('use_needle'), true);
  assert.deepEqual(sent, [{ type: 'input', action: 'use_needle' }]);
  assert.equal(vm.input('right'), false);
  assert.equal(vm.input('place_orb'), false);
  for (const fields of [{ rescueNeedles: 0 }, { bubbleTicks: 0 }, { alive: false }, { connected: false }, { isBot: true }, { id: 'ally' }]) {
    vm.receive({ ...state, players: [{ ...player, ...fields }] });
    assert.equal(vm.input('use_needle'), false);
  }
  for (const fields of [{ practice: false }, { training: { status: 'active' } }, { itemMode: false }, { phase: 'finished' }]) {
    vm.receive({ ...state, ...fields });
    assert.equal(vm.input('use_needle'), false);
  }
  vm.receive(state);
  vm.configure({ modalOpen: true });
  assert.equal(vm.input('use_needle'), false);
  vm.configure({ modalOpen: false, connection: 'reconnecting' });
  assert.equal(vm.input('use_needle'), false);
  assert.equal(sent.length, 1);
});

test('battle inventory uses the local player’s published capacities, protection and consumable counts', () => {
  const vm = createArenaViewModel({ transport: { send: () => true } });
  const mine = { id: 'me', alive: true, bubbleTicks: 0, maxOrbs: 3, range: 5, speedLevel: 1, pin: true, darts: 2, rescueNeedles: 1 };
  const snapshot = { phase: 'playing', practice: true, itemMode: true, players: [{ ...mine, id: 'other', darts: 0 }, mine] };
  vm.configure({ playerId: 'me', connection: 'connected' });
  vm.receive(snapshot);
  const rows = () => vm.view.inventory.map(({ id, value, action, canUse }) => [id, value, action, canUse]);
  assert.deepEqual(rows(), [
    ['orb', 3, null, false], ['wave', 5, null, false], ['dash', 2, null, false], ['pin', 1, null, false],
    ['dart', 2, 'use_dart', true], ['needle', 1, 'use_needle', false]
  ]);
  assert.ok(Object.isFrozen(vm.view.inventory) && vm.view.inventory.every(Object.isFrozen));
  assert.equal(vm.input('use_dart'), true);
  assert.equal(vm.view.inventory.find(item => item.id === 'dart').value, 2);
  vm.receive({ ...snapshot, players: [{ ...mine, darts: 1, pin: false, bubbleTicks: 10 }] });
  assert.deepEqual(rows().slice(3), [['pin', 0, null, false], ['dart', 1, 'use_dart', false], ['needle', 1, 'use_needle', true]]);
  vm.configure({ modalOpen: true });
  assert.equal(vm.view.inventory.some(item => item.canUse), false);
  vm.reset();
  assert.deepEqual(vm.view.inventory, []);
});

test('inventory respects item modes and handles older player snapshots', () => {
  const vm = createArenaViewModel();
  const player = { id: 'me', alive: true, bubbleTicks: 0, dash: true, darts: 1 };
  vm.configure({ playerId: 'me', connection: 'connected' });
  vm.receive({ phase: 'playing', players: [player] });
  assert.deepEqual(vm.view.inventory.map(item => item.id), ['orb', 'wave', 'dash', 'pin', 'dart']);
  assert.equal(vm.view.inventory.find(item => item.id === 'orb').value, null);
  assert.equal(vm.view.inventory.find(item => item.id === 'dash').value, 2);
  vm.receive({ phase: 'playing', practice: true, itemMode: false, players: [player] });
  assert.deepEqual(vm.view.inventory.map(item => item.id), ['orb', 'wave', 'dash']);
  assert.equal(vm.view.canDart, false);
  assert.equal(vm.input('use_dart'), false);
  vm.receive({ phase: 'playing', practice: true, itemMode: true, training: { status: 'active' }, players: [player] });
  assert.equal(vm.view.inventory.some(item => item.id === 'needle'), false);
});

test('only directions carry hold repeat and release phases; a press keeps its existing shape', () => {
  const sent=[];
  const vm=createArenaViewModel({transport:{send:message=>sent.push(message)}});
  vm.configure({playerId:'me', connection:'connected'}); vm.receive(playing());
  assert.ok(vm.input('up'));
  assert.ok(vm.input('up','repeat'));
  assert.ok(vm.input('up','release'));
  assert.equal(vm.input('up','invalid'),false);
  assert.equal(vm.input('place_orb','repeat'),false);
  assert.deepEqual(sent,[{type:'input',action:'up'},{type:'input',action:'up',phase:'repeat'},{type:'input',action:'up',phase:'release'}]);
});
test('VM projects harmony contribution and cleans subscriptions', () => {
 const vm=createArenaViewModel(); let calls=0; const stop=vm.subscribe(()=>calls++); vm.configure({playerId:'me',connection:'connected'}); vm.receive(playing());
 assert.equal(vm.view.relay.deliveryValue,4); assert.equal(vm.view.canPass,true); const before=calls; stop(); vm.receive(playing()); assert.equal(calls,before); vm.reset(); assert.equal(vm.snapshot,null);
});

test('harmony learning projection follows authoritative stages and remapped keys', () => {
 const vm=createArenaViewModel(); vm.configure({playerId:'me',connection:'connected',settings:{bindings:{pass:'KeyH',dart:'KeyF'}}});
 const source=playing(); source.training={mode:'harmony',stage:'pass',status:'ready',title:'별 패스',instruction:'표시된 아군에게 별을 보내세요.',step:1,total:4,completed:0,attempts:0,target:{x:6,y:5}};
 vm.receive(source); assert.equal(vm.view.training.mode,'harmony');assert.match(vm.view.training.instruction,/H.*패스/);assert.ok(!vm.view.training.instruction.includes('G'));
 assert.equal(vm.view.canInput,false); assert.equal(vm.view.canTrainingReady,true);
 source.training={...source.training,stage:'charge_rescue',status:'retrying',failureReason:'target_eliminated',attempts:1}; vm.receive(source);
 assert.match(vm.view.training.failure,/구출.*시간|아군.*탈락/);assert.match(vm.view.training.instruction,/F/);
 source.training={...source.training,stage:'complete',status:'complete',completed:4}; vm.receive(source);
 assert.equal(vm.view.training.continueRuleSet,'harmony');assert.equal(vm.view.training.complete,true);
});

test('loss of a pass target does not claim an ally rescue timed out', () => {
  for (const stage of ['pass', 'intercept']) {
    const vm = createArenaViewModel();
    vm.receive({ ...playing(), training: { mode: 'harmony', stage, status: 'retrying', failureReason: 'target_eliminated' } });
    assert.match(vm.view.training.failure, /패스 대상.*탈락/);
    assert.doesNotMatch(vm.view.training.failure, /구출|아군/);
  }
});

test('classic training keeps its own controls and continuation rules', () => {
 const vm=createArenaViewModel(); vm.receive({...playing(),ruleSet:'classic',training:{stage:'escape',status:'active',title:'회피',instruction:'안전칸으로 이동',step:1,total:4,completed:0,attempts:0}});
 assert.equal(vm.view.training.mode,'classic');assert.match(vm.view.training.instruction,/SPACE/);assert.equal(vm.view.training.continueRuleSet,null);
});
test('training explains paused reading time and a distinct idle expiry without claiming completion',()=>{
 const vm=createArenaViewModel();const source={...playing(),training:{stage:'pass',mode:'harmony',status:'ready',readingIdleRemainingSeconds:600}};
 vm.receive(source);assert.match(vm.view.training.readingHint,/3분.*멈춰/);assert.match(vm.view.training.readingHint,/10분/);
 vm.receive({...source,phase:'finished',result:{reason:'training_idle_timeout'}});
 assert.equal(vm.view.training.complete,false);assert.match(vm.view.training.endHint,/준비 대기.*다시/);
});

test('the socket can transfer its parsed snapshot without copying or exposing mutable state', () => {
  const vm=createArenaViewModel();
  const packet=playing();
  vm.receive(packet,{takeOwnership:true});
  assert.equal(vm.snapshot,packet);
  assert.equal(vm.view.snapshot.players[0],packet.players[0]);
  assert.ok(Object.isFrozen(packet.players[0]));
  assert.throws(()=>{packet.players[0].x=99;},TypeError);
  const retained=playing();
  vm.receive(retained);
  assert.notEqual(vm.snapshot,retained);
  retained.players.length=0;
  assert.ok(vm.snapshot.players.length>0);
});
