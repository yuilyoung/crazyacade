import test from 'node:test';
import assert from 'node:assert/strict';
import { createArenaViewModel } from '../public/arena-viewmodel.js';
import { createLocalMovement } from '../public/local-movement.js';

function game({ mode='continuous', ack=0, startX=1, delaySend=()=>false }={}) {
  const sent=[], movement=createLocalMovement();
  const vm=createArenaViewModel({transport:{send(message) {
    if(delaySend()) return false;
    sent.push(message);
    return true;
  }}});
  vm.configure({playerId:'p',connection:'connected',settings:{movementMode:mode}});
  function state(now,tick,x,moveAck,extra={},matchId='m') {
    const me={id:'p',alive:true,bubbleTicks:0,connected:true,x,y:1,moveCooldownTicks:2,moveAck};
    vm.receive({phase:'playing',mode:'duel',roomId:'r',matchId,round:1,tick,players:[me],solid:[],soft:[],orbs:[],waves:[],...extra});
    movement.observe(vm.view,now);
  }
  function input(now,action,phase) {
    if(!vm.input(action,phase)) return false;
    return movement.press(action,vm.view,now,phase,vm.moveSeq);
  }
  function frame(now,direction=null) {
    return movement.update(vm.view,vm.view.me,now,{direction});
  }
  state(0,0,startX,ack);
  frame(0);
  return {vm,sent,state,input,frame};
}

test('only successfully dispatched directions get match-scoped IDs, including after resume',()=>{
  let fail=true;
  const {vm,state,input,sent}=game({ack:45,delaySend:()=>fail});
  assert.equal(input(0,'right'),false);
  fail=false;
  input(1,'right');input(81,'right','repeat');input(91,'right','release');
  vm.input('place_orb');
  state(100,1,1,45);
  input(110,'up');
  state(200,2,1,0,{},'rematch');
  input(210,'right');
  assert.deepEqual(sent,[
    {type:'input',action:'right',matchId:'m',moveSeq:46},
    {type:'input',action:'right',phase:'repeat',matchId:'m',moveSeq:47},
    {type:'input',action:'right',phase:'release',matchId:'m',moveSeq:48},
    {type:'input',action:'place_orb'},
    {type:'input',action:'up',matchId:'m',moveSeq:49},
    {type:'input',action:'right',matchId:'rematch',moveSeq:1}
  ]);
  state(300,3,1,undefined);
  input(310,'up');
  assert.deepEqual(sent.at(-1),{type:'input',action:'up'});
  assert.equal(vm.moveSeq,null);
});

test('snapshots produced before a delayed tap cannot reject it even after 300 ms',()=>{
  for (const mode of ['continuous','step']) {
    const {state,input,frame}=game({mode});
    input(5,'right');
    if(mode==='continuous') input(25,'right','release');
    let x=1;
    for(let t=10;t<=700;t+=10) {
      if(t%100===0) state(t,t/100,t>=500?2:1,t>=500?(mode==='step'?1:2):0);
      const pose=frame(t);
      assert.ok(pose.x>=x && pose.x<=2,'tap must not recoil or replay at '+t);
      x=pose.x;
    }
    assert.equal(x,2);
  }
});

test('an acknowledged refusal with unchanged coordinates retracts without waiting for a timeout',()=>{
  const {state,input,frame}=game();
  input(0,'right');
  const start=frame(75).x;
  state(75,1,1,1);
  assert.ok(start>1);
  assert.equal(frame(160).x,1);
  assert.equal(frame(200).predicted,false);
});

test('a second tap still in flight is reapplied exactly once from the first confirmed cell',()=>{
  const {state,input,frame,sent}=game({mode:'step'});
  input(0,'right');frame(200);
  input(225,'right');
  state(310,3,2,1);
  assert.equal(frame(310).x,2);
  assert.ok(frame(380).x>2);
  state(400,4,2,1);
  assert.equal(frame(510).x,3);
  state(610,6,3,2);
  assert.equal(frame(620).x,3);
  assert.equal(frame(900).x,3);
  assert.equal(sent.length,2,'presentation never resends a tap');
});

test('coalesced inputs and a release cannot invent extra steps after the full ACK',()=>{
  const {state,input,frame}=game();
  input(0,'right'); input(80,'right','repeat'); input(160,'right','repeat');
  input(180,'right','release');
  state(220,2,2,4);
  assert.equal(frame(230).x,2);
  assert.equal(frame(500).x,2);
  assert.equal(frame(700).predicted,false);
});

test('an approved continuation does not retract on key-up while the ACK is delayed',()=>{
  const {state,input,frame}=game();
  input(0,'right');input(80,'right','repeat');input(160,'right','repeat');
  state(180,1,2,1);frame(200,'right');frame(260,'right');
  input(275,'right','release');
  const x=frame(275).x;
  assert.ok(x>2);
  for(let t=300;t<=600;t+=100) {
    state(t,t/100,2,1);
    assert.equal(frame(t).x,x,'wait at the released pose');
  }
  state(680,7,3,4);
  assert.ok(frame(690).x>=x);
  assert.equal(frame(920).x,3);
});

test('unresolved inputs never override a new obstacle or follow the player across a match reset',()=>{
  const {state,input,frame}=game();
  input(0,'right');frame(120);
  state(130,1,1,0,{orbs:[{x:2,y:1}]});
  assert.equal(frame(250).x,1);
  state(260,0,6,0,{},'other');
  assert.equal(frame(270).x,6);
  assert.equal(frame(500).x,6);
});

test('a stream with no ACK progress cannot preserve a wrong prediction indefinitely',()=>{
  const {state,input,frame}=game();
  input(0,'right');
  for(let t=100;t<=1600;t+=100) {
    state(t,t/100,1,0);
    frame(t);
  }
  assert.equal(frame(1610).x,1);
});

test('late confirmations do not replay a fourth turn from the origin of the second',()=>{
  const {vm,input,frame}=game();
  // With 140 ms each way, the 10 Hz server replaces the short up press
  // with right, then accepts down on the following tick.
  function receive(now,tick,x,y,moveAck) {
    vm.receive({...vm.snapshot,tick,players:[{...vm.view.me,x,y,moveAck,moveCooldownTicks:1}]});
    frame(now);
  }
  receive(0,0,4,4,0);
  input(74,'right');input(80,'right','repeat');input(99,'right','release');
  receive(240,1,4,4,0);
  input(264,'up');input(289,'up','release');input(334,'right');
  receive(340,2,4,4,0);
  input(364,'right','release');input(398,'down');input(400,'down','repeat');input(424,'down','release');
  receive(440,3,5,4,3);
  for(let t=448;t<640;t+=16) {
    if(t===544) receive(540,4,5,4,3);
    assert.equal(frame(t).y,4,'the down input belongs after another unconfirmed right');
  }
  receive(640,5,6,4,6);
  receive(740,6,6,3,10);
  const result=frame(960);
  assert.deepEqual([result.x,result.y],[6,3]);
});

test('withdrawing an actual half-step of a repeat corrects at no more than 1.5x walking speed',()=>{
  const {state,input,frame}=game();
  input(0,'right');input(80,'right','repeat');
  state(100,1,2,2);
  input(160,'right','repeat');
  frame(200,'right');
  input(240,'right','repeat');
  input(300,'right','release');
  const x=frame(300).x;
  assert.equal(x,2.5);
  state(330,3,2,5);
  assert.ok(frame(346).x >= x - 16/200*1.5 - 1e-6);
  assert.equal(frame(435).x,2);
});

test('a repeat into the outer edge cannot delay a turn from a confirmed corner',()=>{
  for(const [origin,action,corner] of [[2,'left',1],[10,'right',11]]) {
    const {state,input,frame,sent}=game({startX:origin});
    input(1,action);
    input(81,action,'repeat');
    frame(145,action);
    state(171,2,corner,1); // The repeat is still in flight.
    input(176,'up');
    input(178,'up','repeat');
    assert.equal(frame(184,'up').y,1,'finish the approach before turning');
    const turned=frame(223,'up');
    assert.equal(turned.x,corner);
    assert.ok(turned.y>1,'start the new axis without another input or ACK');
    assert.equal(sent.length,4);
    state(280,3,corner,2);
    assert.ok(frame(284,'up').y>=turned.y,'a later edge ACK cannot rewind the turn');
  }
});

test('a repeat towards an open or temporarily blocked tile can still change the turn origin',()=>{
  for(const obstacles of [{},{soft:['3,1']},{orbs:[{x:3,y:1}]}]) {
    const {state,input,frame}=game();
    input(1,'right');input(81,'right','repeat');
    frame(145,'right');
    state(171,1,2,1,obstacles);
    input(176,'up');input(178,'up','repeat');
    assert.equal(frame(223,'up').y,1,'do not infer a permanent corner');
  }
});

test('a turn during a delayed sprint waits for the intersection instead of rewinding the entire lead in 40 ms',()=>{
  for (const turn of ['up','left']) {
    const {vm,input,frame}=game();
    function receive(now,tick,x,moveAck) {
      vm.receive({...vm.snapshot,tick,players:[{...vm.view.me,x,y:4,moveAck,moveCooldownTicks:1}]});
      frame(now,now<480?'right':turn);
    }
    receive(0,0,5,0);
    input(40,'right');
    for(let t=48;t<=480;t+=16) {
      if(t%80===0) input(t,'right','repeat');
      if(t===160) receive(160,1,5,0);
      frame(t,'right');
    }
    let last=frame(480,'right');
    assert.ok(last.x>6.4);
    input(485,turn);
    for(let t=496;t<=720;t+=16) {
      if(t%80===0) input(t,turn,'repeat');
      if(t===560) receive(560,2,6,1);
      if(t===576) { receive(561,3,7,3); receive(562,4,8,5); }
      const current=frame(t,turn);
      if(turn==='up') assert.ok(current.x>=last.x,'the corner cannot send a straight runner backwards at '+t);
      assert.ok(Math.abs(current.x-last.x)<=.25,'do not compress several tiles into one frame at '+t);
      last=current;
    }
  }
});
