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

test('holding at a confirmed map edge leaves the next turn free of redundant inputs',()=>{
  const {vm,state,input}=game({startX:2});
  input(0,'left');
  assert.equal(vm.canRepeatTouch('left'),false,'the last step to the edge is already on its way');
  state(100,1,1,1);
  assert.equal(vm.canRepeatTouch('left'),false);
  assert.equal(vm.canRepeatTouch('up'),true);
  assert.equal(vm.input('left'),true,'an explicit tap still changes facing at the edge');
  vm.input('right');
  assert.equal(vm.canRepeatTouch('right'),false);
  assert.equal(vm.canRepeatTouch('right',true),true,'first reversal can overlap an earlier command');
  vm.input('right');
  assert.equal(vm.canRepeatTouch('right',true),false);
  state(400,4,2,4);
  assert.equal(vm.canRepeatTouch('left'),true);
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

test('a paced stick covers one tile per pulse and does not stop then restart on release',()=>{
  for(const ms of [280,380]) {
    const {vm,state}=game();
    const local=createLocalMovement();
    const press=(now,phase,seq)=>local.press('right',{...vm.view,touchStrideMs:ms},now,phase,seq);
    const x=(t,held=true)=>local.update(vm.view,vm.view.me,t,{direction:held?'right':null}).x;
    press(0,undefined,1);
    const mid=x(ms/2);
    assert.ok(mid>1.5 && mid<1.75,'front-load the first step, easing into the hold');
    state(ms-20,2,2,1);
    x(ms-20);
    assert.equal(x(ms),2);
    press(ms,undefined,2);
    const atLift=x(ms+25);
    press(ms+25,'release',3);
    assert.ok(Math.abs(x(ms+25,false)-atLift)<1e-6,'no jump on lift');
    let previous=atLift;
    for(let t=ms+41;t<ms+260;t+=16) {
      const now=x(t,false);
      assert.ok(now>previous || previous===3,'no pause before the receipt');
      assert.ok(now-previous<=.125,'the release must not snap to a new tile');
      previous=now;
    }
    state(ms+260,5,3,3);
    x(ms+260,false);
    assert.equal(x(ms+440,false),3);
    assert.equal(x(ms+800,false),3);
  }
});

test('turning just after a stick pulse cannot run past a corner when the server merges both inputs',()=>{
  const {vm,state}=game();
  const local=createLocalMovement();
  const press=(t,action,seq,ms)=>local.press(action,{...vm.view,touchStrideMs:ms},t,undefined,seq);
  const frame=(t,direction)=>local.update(vm.view,vm.view.me,t,{direction});
  press(0,'right',1,360);
  state(270,2,2,1);
  frame(360,'right');
  press(360,'right',2,280);
  state(610,5,3,2);
  frame(640,'right');
  press(640,'right',3,280);
  frame(656,'right');
  press(661,'up',4,360);
  for(let t=672;t<928;t+=16) {
    const pose=frame(t,'up');
    assert.ok(pose.x<=3.2,`crossed an unconfirmed corner at ${t}ms, x=${pose.x}`);
  }
  vm.receive({...vm.snapshot,tick:8,players:[{...vm.view.me,x:3,y:2,moveAck:4}]});
  frame(928,'up');
  const end=frame(1180,'up');
  assert.deepEqual([end.x,end.y],[3,2]);
});

test('a held arrow paints the next issued cell at full pace despite a delayed receipt and lift',()=>{
  const {vm,state}=game();
  const local=createLocalMovement();
  const send=(t,seq,phase)=>local.press('right',{...vm.view,touchStrideMs:phase ? 0 : 200},t,phase,seq);
  const pose=t=>local.update(vm.view,vm.view.me,t,{direction:t<360?'right':null});
  send(0,1);
  for(let t=0;t<=600;t+=10) {
    if(t===200) send(t,2);
    if(t===360) send(t,3,'release');
    if(t===300) state(t,3,2,1);
    if(t===500) state(t,5,3,3);
    const x=pose(t).x;
    assert.ok(Math.abs(x-Math.min(3,1+t/200))<.001, `at ${t}ms, x=${x}`);
  }
});

test('an immediate corner can replace a second pulse while its predecessor is in flight',()=>{
  const {vm,state}=game({startX:5});
  const local=createLocalMovement();
  const send=(t,seq,dir)=>local.press(dir,{...vm.view,touchStrideMs:200},t,undefined,seq);
  send(0,1,'right');send(200,2,'right');send(205,3,'up');
  for(let t=210;t<=800;t+=10) {
    if(t===300 || t===400) state(t,t/100,6,1);
    if(t===500) state(t,5,6,3,{players:[{...vm.view.me,x:6,y:2,moveAck:3}]});
    const pose=local.update(vm.view,vm.view.me,t,{direction:'up'});
    assert.ok(pose.x<6.15, `at ${t}ms approached a cancelled pulse ${pose.x}`);
    if(t===800) assert.deepEqual([pose.x,pose.y],[6,2]);
  }
});

test('batched snapshots still show the intermediate corner when the second step is replaced',()=>{
  const {vm,state}=game({startX:5});
  const local=createLocalMovement();
  const send=(t,seq,dir)=>local.press(dir,{...vm.view,touchStrideMs:200},t,undefined,seq);
  const pose=t=>local.update(vm.view,vm.view.me,t,{direction:'up'});
  send(0,1,'right');send(200,2,'right');send(205,3,'up');
  let prev=pose(492);
  state(505,5,6,3,{players:[{...vm.view.me,x:6,y:2,moveAck:3}]});
  for(let t=508;t<=780;t+=16) {
    const next=pose(t);
    assert.ok(next.x===6 || next.y===1);
    assert.ok(Math.abs(next.x-prev.x)+Math.abs(next.y-prev.y)<.15,`jump at ${t}ms`);
    prev=next;
  }
  assert.deepEqual([prev.x,prev.y],[6,2]);
});

test('a sprint reversal does not mistake an intermediate outward cell for the return',()=>{
  const {vm,state}=game({startX:5});
  const local=createLocalMovement();
  const send=(t,seq,dir)=>local.press(dir,{...vm.view,touchStrideMs:100},t,undefined,seq);
  const observe=(t,x,moveAck)=>state(t,Math.floor(t/100),x,moveAck,
    {players:[{...vm.view.me,x,moveAck,moveCooldownTicks:1}]});
  observe(0,5,0);
  send(0,1,'right');send(100,2,'right');send(180,3,'left');
  for(let t=185;t<=605;t+=10) {
    if(t%100===85 && t<=485) observe(t, [5,6,7,6][(t-185)/100], (t-185)/100);
    const pose=local.update(vm.view,vm.view.me,t,{direction:'left'});
    assert.ok(pose.x>=6,`exceeded issued return at ${t}ms`);
    if(t>485) assert.equal(pose.x,6);
  }
});

test('a late receipt need not stop the next touch step at an open corner',()=>{
  const {vm,state}=game({startX:5});
  const local=createLocalMovement();
  const send=(t,seq,dir)=>local.press(dir,{...vm.view,touchStrideMs:200},t,undefined,seq);
  send(0,1,'right');send(200,2,'right');
  state(300,3,6,1);
  send(325,3,'up');
  for(let t=330;t<=600;t+=10) {
    if(t===490) state(t,5,7,2);
    const pose=local.update(vm.view,vm.view.me,t,{direction:'up'});
    assert.ok(pose.x===7 || pose.y===1);
    if(t>=420) assert.ok(pose.y>1,`paused at ${t}ms`);
  }
});

test('a delayed outward receipt cannot pull back a reversing touch hold',()=>{
  const {vm,state}=game({startX:8});
  const local=createLocalMovement();
  const send=(t,seq,dir)=>local.press(dir,{...vm.view,touchStrideMs:200},t,undefined,seq);
  const pose=t=>local.update(vm.view,vm.view.me,t,{direction:t<190?'right':'left'});
  send(0,1,'right');
  let last=pose(185).x;
  send(190,2,'left');
  for(let t=210;t<=590;t+=20) {
    if(t===310) state(t,3,9,1);
    if(t===390) send(t,3,'left');
    if(t===510) state(t,5,8,2);
    const x=pose(t).x;
    assert.ok(x<last && x>=last-.15,`at ${t}ms ${last} → ${x}`);
    last=x;
  }
  state(710,7,7,3);
  assert.equal(pose(710).x,7);
});

test('a burst of outward receipts cannot rewind a held return behind its visible position',()=>{
  const {vm,state}=game({startX:8});
  const local=createLocalMovement();
  const send=(t,seq,dir)=>local.press(dir,{...vm.view,touchStrideMs:200},t,undefined,seq);
  const x=t=>local.update(vm.view,vm.view.me,t,{direction:t<145?'right':'left'}).x;
  send(0,1,'right');
  state(95,1,9,1);
  x(100);
  send(125,2,'right'); // The timer was already ahead after a delayed turn.
  let last=x(145);
  send(145,3,'left');
  for(let t=155;t<=635;t+=10) {
    if(t===235) state(t,2,10,2);
    if(t===345) send(t,4,'left');
    if(t===445) state(t,3,9,3);
    if(t===595) state(t,5,8,4);
    const now=x(t);
    assert.ok(now<=last && now>=8,`recoil at ${t}ms ${last} → ${now}`);
    if(t<535) assert.ok(now<last,`stall at ${t}ms`);
    last=now;
  }
  assert.equal(last,8);
});

test('a small reversal is visible immediately and never crosses its destination',()=>{
  const {vm,state}=game({startX:3});
  const local=createLocalMovement();
  const send=(t,seq,dir,phase)=>local.press(dir,{...vm.view,touchStrideMs:460},t,phase,seq);
  const x=t=>local.update(vm.view,vm.view.me,t,{direction:t<60?'right':'left'}).x;
  send(0,1,'right');
  state(30,1,4,1);
  const before=x(60);
  send(60,2,'left');
  assert.ok(before-x(77)>.015, 'a thumb reversal should cover a visible fraction on the first frame');
  state(215,3,3,2);
  const atLift=x(300);
  send(300,3,'left','release');
  assert.ok(Math.abs(x(300)-atLift)<.001);
  assert.ok(x(400)>=3);
});

test('the joystick uses its selected stride through a reversal, including a mid-return lift',()=>{
  const {vm,state}=game({startX:3});
  const local=createLocalMovement();
  const send=(t,seq,dir,phase)=>local.press(dir,{...vm.view,touchStrideMs:460},t,phase,seq);
  const x=t=>local.update(vm.view,vm.view.me,t,{direction:t<380?'right':t<760?'left':null}).x;
  send(0,1,'right');
  state(80,1,4,1);
  x(80);
  let last=x(380);
  send(380,2,'left');
  state(450,5,3,2);
  for(let t=460;t<=760;t+=20) {
    const pose=x(t);
    assert.ok(pose<last && pose>3,`return stopped at ${t}ms`);
    last=pose;
  }
  send(760,3,'left','release');
  assert.ok(Math.abs(last-x(760))<.001);
  assert.equal(x(960),3);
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

test('a delayed arrival at the border frees the pending turn even if a wall repeat is still in flight',()=>{
  const {input,frame,state}=game({startX:2});
  input(0,'left');input(80,'left','repeat');
  frame(150,'left');input(160,'left','repeat');
  input(196,'up');
  state(205,2,1,1);
  assert.ok(frame(230,'up').y>1, 'the old repeat can only lead into the border');
  state(300,3,1,3);
  assert.ok(frame(315,'up').y>1.4);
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

test('a held reversal can ease past its first cell once the last outward input has settled',()=>{
  const {state,input,frame,sent}=game({startX:7});
  input(0,'right');
  input(81,'right','repeat');
  state(100,1,8,1);
  frame(130,'right');
  input(145,'left');
  input(190,'left','repeat');
  state(210,2,8,2); // The outstanding right repeat is now retired at x=8.
  let previous=frame(350,'left').x;
  for(const now of [366,382,398,414,430,446,462]) {
    const {x,y}=frame(now,'left');
    assert.ok(x<previous,`standstill at ${now}: ${x} after ${previous}`);
    assert.ok(x>=6.5,'only a transmitted repeat may lead up to half an additional tile');
    assert.equal(y,1);
    previous=x;
  }
  assert.equal(sent.length,4,'presenting the repeat must not send another command');
});

test('a coalesced acknowledgement between held repeats does not retrace the visible lead',()=>{
  for(const next of ['repeat','release','silence']) {
    const {state,input,frame}=game({startX:3});
    input(0,'right');input(80,'right','repeat');input(160,'right','repeat');
    frame(196,'right');
    const lead=frame(221,'right').x;
    assert.ok(lead>4 && lead<4.5);
    state(222,2,4,3); // All three commands occupied the same server movement tick.
    const waiting=frame(235,'right').x;
    assert.ok(waiting>=lead,'a completed cadence between repeats must not rewind the runner');
    if(next==='repeat') {
      input(240,'right','repeat');
      assert.ok(frame(265,'right').x>waiting,'the next actual send resumes from the displayed position');
    } else {
      if(next==='release') input(240,'right','release');
      state(300,3,4,next==='release'?4:3);
      frame(350);
      assert.equal(frame(550).x,4,'a stopped input stream must settle on the accepted tile');
    }
  }
});

test('a brief draw pause does not skip two visible cells when server confirmations kept arriving',()=>{
  for(const gate of [false,true]) {
    const {state,input,frame}=game({startX:3});
    const snapshot=(now,tick,x,ack,solid=[])=>state(now,tick,x,ack,{solid,players:[{
      id:'p',alive:true,bubbleTicks:0,connected:true,x,y:1,moveCooldownTicks:1,moveAck:ack
    }]});
    snapshot(0,1,3,0);
    input(1,'right');
    const shown=frame(17,'right').x;
    for(let step=1;step<=3;step++) {
      input(step*100-15,'right','repeat');
      snapshot(step*100,1+step,3+step,step,gate && step===3 ? ['4,1'] : []);
    }
    const resumed=frame(316,'right').x;
    if(gate) {
      assert.ok(resumed>=5,'never take a route through the newly closed gate');
      continue;
    }
    assert.ok(resumed>=shown && resumed-shown<=.25,`resumed draw jumped ${resumed-shown} cells`);
    input(318,'right','release');snapshot(325,5,6,5);
    let previous=resumed;
    for(let now=332;now<620;now+=16) {
      const {x,y}=frame(now);
      assert.ok(x>=previous && x-previous<=.241);
      assert.equal(y,1);
      previous=x;
    }
    assert.equal(previous,6);
  }
});

test('standard speed resumes a held straight run from its last draw after consecutive server ticks',()=>{
  for(const gap of [160,240,299,350,400,480,500]) {
    const {state,input,frame,sent}=game({startX:3});
    input(1,'right');
    const shown=frame(17,'right').x;
    let x=3,ack=0;
    for(let now=20;now<=17+gap;now++) {
      if(now%80===0) input(now,'right','repeat');
      if(now%100===0) {
        const tick=now/100;
        if(tick%2===1) { x++; ack=sent.length; }
        state(now,tick,x,ack);
      }
    }
    let drawn=frame(17+gap,'right').x;
    assert.ok(drawn>=shown && drawn-shown<=.126,`gap ${gap}: first step ${drawn-shown}`);
    input(18+gap,'right','release');
    state(20+gap,Math.floor((17+gap)/100)+1,x,sent.length);
    for(let t=33+gap;t<650+gap;t+=16) {
      const next=frame(t).x;
      assert.ok(next>=drawn && next-drawn<=.121,`gap ${gap}: resumed step ${next-drawn}`);
      drawn=next;
    }
    assert.equal(drawn,x);
  }
});

test('normal-speed draw recovery never replays a route whose intermediate cell or hold is uncertain',()=>{
  for(const reason of ['missing tick','new gate','changed direction','long pause']) {
    const {state,input,frame}=game({startX:3});
    input(1,'right');frame(17,'right');
    input(80,'right','repeat');state(100,1,4,2);
    input(160,'right','repeat');
    if(reason!=='missing tick') state(200,2,4,2);
    input(240,'right','repeat');state(300,3,5,4);
    if(reason==='changed direction') {
      input(336,'up');
      input(348,'up','release');
      input(364,'right');
    }
    input(380,'right','repeat');
    state(400,4,5,4,reason==='new gate'?{solid:['4,1']}:{});
    const {x}=frame(reason==='long pause'?540:417,'right');
    assert.ok(x>=4,`${reason}: returned to the old side of the intermediate cell`);
  }
});

test('a brief missed paint during a held, acknowledged step cannot skip half a tile',()=>{
  for(const gap of [70,90,120,127]) {
    const {state,input,frame}=game({startX:3});
    input(1,'right');
    frame(17,'right');
    const shown=frame(33,'right').x;
    input(81,'right','repeat');
    state(100,1,4,2);
    let x=frame(33+gap,'right').x;
    assert.ok(x>shown && x-shown<=.126,`gap ${gap} advanced ${x-shown}`);
    input(34+gap,'right','release');
    state(200,2,4,3);
    for(let now=201;now<=400;now+=16) {
      const next=frame(now).x;
      assert.ok(next>=x && next<=4);
      x=next;
    }
    assert.equal(x,4);
  }
});

test('a reversal with one old repeat outstanding paces the return without crossing its unconfirmed origin',()=>{
  const {state,input,frame}=game({startX:8});
  input(0,'right');
  frame(16,'right');
  state(20,1,9,1);
  input(25,'right','repeat');
  input(31,'left'); // Only 0.155 of a tile is left before the return cell.
  let previous=8.155;
  for(let t=47;t<=287;t+=16) {
    if(t===95 || t===175 || t===255) input(t,'left','repeat');
    const {x}=frame(t,'left');
    assert.ok(x>=8 && x<=previous);
    if(t<230) assert.ok(previous-x>.0025,`paused at ${t}ms, x=${x}`);
    previous=x;
  }
  state(299,2,9,2);
  state(304,3,8,4);
  assert.ok(frame(320,'left').x<8);
});

test('a missed paint between receipts can resume the same confirmed stride',()=>{
  const {state,input,frame}=game({startX:5});
  input(0,'right');
  state(60,1,6,1);
  const before=frame(72,'right').x;
  input(81,'right','repeat');
  input(180,'right','repeat');
  const after=frame(214,'right').x;
  assert.ok(after>before && after-before<=.126,`skipped ${after-before} of the confirmed stride`);
  assert.ok(frame(230,'right').x>after);
});

test('a paint stall mid-repeat before the next receipt cannot advance by half a tile in one frame',()=>{
  const {state,input,frame}=game({startX:4});
  input(0,'right');
  input(80,'right','repeat');
  state(110,1,5,1);
  input(160,'right','repeat');
  frame(185,'right');
  const before=frame(201,'right').x;
  const resumed=frame(301,'right').x;
  assert.ok(resumed>before && resumed-before<=.126,`in-flight repeat drew ${resumed-before}`);
  input(312,'right','release');
  state(320,2,5,4);
  assert.equal(frame(530).x,5,'a withdrawn repeat must still settle at the confirmed cell');
});

test('held movement eases into a delayed receipt without abruptly dropping to a fraction of walking speed',()=>{
  for(const cooldown of [1,2]) {
    const {input,frame,state}=game();
    const step=cooldown*100;
    function snapshot(at,tick,x,moveAck) {
      state(at,tick,x,moveAck,{players:[{id:'p',alive:true,bubbleTicks:0,connected:true,x,y:1,moveCooldownTicks:cooldown,moveAck}]});
    }
    snapshot(0,0,1,0);
    input(0,'right');
    input(45,'right','repeat');
    snapshot(75,1,2,1);
    frame(step,'right');
    input(step+40,'right','repeat');
    snapshot(step+50,1+cooldown,2,1);
    const end=2*step;
    const previous=frame(end,'right');
    assert.equal(previous.x,3);
    const early=frame(end+16,'right');
    const speed=(early.x-previous.x)*step/16;
    assert.ok(speed>.75 && speed<=1.001,`speed ratio before ACK ${speed} at ${step} ms/cell`);
    const late=frame(end+100,'right');
    assert.ok(late.x>early.x && late.x<=3.5);
    snapshot(end+101,2+cooldown,3,2);
    const resumed=frame(end+116,'right');
    assert.ok(resumed.x>late.x && resumed.x-late.x<=16/step+.001);
    input(end+120,'right','release');
    snapshot(end+200,3+cooldown,3,4);
    assert.equal(frame(end+400).x,3);
  }
});

test('an in-flight repeat refreshed between paints does not interrupt an acknowledged straight stride',()=>{
  const {input,frame,state}=game();
  input(1,'right');
  input(81,'right','repeat');
  state(95,1,2,1);
  input(161,'right','repeat');
  const before=frame(196,'right').x;
  input(212,'right','repeat');
  assert.ok(Math.abs(frame(213,'right').x-before-17/200)<1e-6);
});

test('two late outward steps cannot rewind a held reversal past the visible return',()=>{
  const {input,frame,state}=game({startX:5});
  // The last known tile is 4 when the player turns. Positions 3 and 2
  // were already in flight. Their receipts arrive after the turn.
  const receipts=[[4,1],[4,1],[4,1],[3,4],[3,4],[2,6],[2,6],[3,8],[3,8],[4,10]];
  let previous,firstResponse;
  for(let now=0;now<=1150;now+=4) {
    if(now && now%100===0 && now<=1000) state(now,now/100,...receipts[now/100-1]);
    if(!now) input(0,'left');
    if([40,100,140,180,220].includes(now)) input(now,'left','repeat');
    if(now===260) input(now,'right');
    if(now>=260 && now%80===20) input(now,'right','repeat');
    if(now%16) continue;
    const {x}=frame(now,now<260?'left':'right');
    if(now>260 && x>previous+.001) firstResponse??=now-260;
    if(firstResponse) assert.ok(x>=previous-1e-6 && x-previous<=.125,`at ${now}ms: ${previous} → ${x}`);
    previous=x;
  }
  assert.ok(firstResponse<=32);
  assert.ok(previous>=4);
});

test('a direction change with no late outward step continues only after the earlier input settles',()=>{
  const {input,frame,state}=game({startX:5});
  input(0,'left');
  input(80,'left','repeat');
  input(160,'left','repeat');
  frame(170,'left');
  input(180,'right');
  state(210,1,5,0);
  assert.ok(frame(320,'right').x<=5);
  state(355,2,5,3);
  frame(380,'right');
  assert.ok(frame(430,'right').x>5);
  state(475,3,6,4);
  assert.equal(frame(690).x,6);
});

test('a reversal six percent into a stride keeps moving while the last outward repeat is in flight',()=>{
  const {state,input,frame}=game({startX:7});
  input(0,'right');
  state(50,1,8,1);
  input(80,'right','repeat');
  input(160,'right','repeat');
  frame(200,'right');
  state(204,3,9,2);
  input(212,'left');
  let previous=frame(212,'left').x;
  assert.ok(Math.abs(previous-8.06)<.001);
  for(let now=228;now<=388;now+=16) {
    if(now===292 || now===372) input(now,'left','repeat');
    const {x}=frame(now,'left');
    assert.ok(x>=8 && previous-x>.0025,`stopped before the late receipt at ${now}`);
    previous=x;
  }
  state(488,4,9,3);
  state(492,5,8,5);
  assert.ok(frame(506,'left').x<8);
});

test('turning sideways before an accepted stride arrives does not replay the last corner',()=>{
  for(const [approach,turn] of [['up','right'],['up','left'],['down','right'],['right','up'],['left','down']]) {
    const {vm,input,frame}=game();
    const delta={right:[1,0],left:[-1,0],up:[0,1],down:[0,-1]};
    const dot=(p,d)=>(p.x-6)*delta[d][0]+(p.y-5)*delta[d][1];
    // 10 Hz server, 85 ms in each direction. At 720 ms the player has reached
    // the intersection on the server but the client still sees the previous tile.
    const steps=[[0,0],[0,0],[0,0],[1,2],[1,2],[2,4],[2,4],[3,7],[3,7],[3,10,1],[3,10,1]];
    let previous,firstTurn;
    for(let t=0;t<=1088;t++) {
      if(!t || t%100===85 && t>100) {
        const tick=Math.floor(t/100), [along,moveAck,across=0]=steps[tick];
        const x=6+delta[approach][0]*(along-3)+delta[turn][0]*across;
        const y=5+delta[approach][1]*(along-3)+delta[turn][1]*across;
        vm.receive({...vm.snapshot,tick,players:[{...vm.view.me,x,y,moveAck}]});
        frame(t,t<720?approach:turn);
      }
      if(t>=130 && t<720 && (t-130)%80===0) input(t,approach,t===130?undefined:'repeat');
      if(t>=720 && (t-720)%80===0) input(t,turn,t===720?undefined:'repeat');
      if(t%16) continue;
      const p=frame(t,t<130?null:t<720?approach:turn);
      if(t>=720) {
        for(const d of [approach,turn]) {
          const travel=dot(p,d)-dot(previous,d);
          assert.ok(travel>=-1e-6 && travel<=.125,`${approach} → ${turn} at ${t}, ${d} travelled ${travel}`);
        }
        if(dot(p,turn)>0) {
          assert.equal(Math.abs(dot(p,approach)),0,'turn at the intersection');
          firstTurn??=t;
        }
      }
      previous=p;
    }
    assert.ok(firstTurn<=832,'a confirmed corner should not wait for the next stride: '+firstTurn);
  }
});

test('when a turn actually replaces a step it continues from the unchanged cell',()=>{
  const {state,input,frame}=game({startX:4});
  input(0,'right');frame(40,'right');input(55,'up');
  frame(72,'up');
  state(85,1,4,1); // The old request was superseded. The new one is still outstanding.
  frame(85,'up');
  const p=frame(165,'up');
  assert.equal(p.x,4);
  assert.ok(p.y>1,'the old ACK should free the pending turn immediately');
});

test('a held sideways repeat cannot start at an intermediate cell while more approach steps are pending',()=>{
  const {input,frame,state}=game({startX:3});
  input(10,'right');
  input(90,'right','repeat');
  frame(160,'right');
  for(const t of [170,250]) input(t,'right','repeat');
  input(260,'up');
  state(280,1,4,1); // Three old repeats have not settled.
  frame(288,'up');
  input(340,'up','repeat');
  assert.equal(frame(400,'up').y,1,'still waiting for the intersection');
  state(480,3,5,4);
  input(500,'up','repeat');
  for(let now=512;now<850;now+=16) {
    const p=frame(now,'up');
    if(p.y>1) assert.equal(p.x,5);
  }
  assert.ok(frame(850,'up').y>1);
});

test('an early sideways turn cannot spend another full repeat across an open intersection',()=>{
  const {vm,input,frame}=game({startX:3});
  input(0,'right');
  input(80,'right','repeat');
  input(160,'right','repeat');
  vm.receive({...vm.snapshot,tick:1,players:[{...vm.view.me,x:4,moveAck:1}]});
  frame(180,'right');
  frame(200,'right');
  frame(232,'right');
  input(240,'up'); // Turn 20% into the speculative repeat.
  input(320,'up','repeat');
  assert.ok(frame(368,'up').x<=4.4,'do not run a full tile past the turn while its origin is unresolved');
  vm.receive({...vm.snapshot,tick:3,players:[{...vm.view.me,x:4,y:2,moveAck:5}]});
  frame(380,'up');
  const settled=frame(660,'up');
  assert.deepEqual([settled.x,settled.y],[4,2]);
});

test('changing back before a sideways turn settles cannot skip the rest of a slowed stride',()=>{
  const {state,input,frame}=game({startX:3});
  input(0,'right');
  input(80,'right','repeat');
  input(160,'right','repeat');
  state(180,1,4,1);
  frame(200,'right');
  input(240,'up');
  const atTurn=frame(304,'up').x;
  input(304,'right');
  input(384,'right','repeat');
  let x=atTurn;
  for(let t=320;t<=448;t+=16) {
    const next=frame(t,'right').x;
    assert.ok(next>=x && next-x<=.125,`resumed at ${t} from ${x} to ${next}`);
    x=next;
  }
  assert.ok(x>4.9,'return to walking speed without waiting for another receipt');
});

test('a sprint reversal cannot be dragged back through three late outgoing steps',()=>{
  const {vm,input,frame}=game({startX:3});
  // 50 ms repeats, 100 ms movement ticks and 140 ms each way.
  const positions=[3,3,4,5,6,7,8,7,6,5,4,3];
  let previous,turnedAt;
  for(let t=0;t<=1200;t+=2) {
    if(!t || t>=240 && t%100===40) {
      const tick=t?((t-140)/100):0;
      vm.receive({...vm.snapshot,tick,players:[{...vm.view.me,x:positions[tick],
        moveCooldownTicks:1,moveAck:Math.max(0,(tick-1)*2)}]});
      frame(t,t<500?'right':'left');
    }
    if(t<500 && t%50===10) input(t,'right',t===10?undefined:'repeat');
    if(t>=500 && t%50===0) input(t,'left',t===500?undefined:'repeat');
    if(t%16) continue;
    const {x}=frame(t,t<10?null:t<500?'right':'left');
    if(t>500 && x<previous-.001) turnedAt??=t;
    if(turnedAt) assert.ok(x<=previous+1e-6,`late step at ${t} pulled back ${previous} → ${x}`);
    previous=x;
  }
  assert.ok(turnedAt<840,'show the reversal before its server receipt');
  assert.ok(previous<5);
});

test('an ordinary sprint reversal responds on the next frame without waiting for old repeats',()=>{
  const {vm,input,frame}=game({startX:4});
  const sprint=(tick,x,moveAck)=>vm.receive({...vm.snapshot,tick,
    players:[{...vm.view.me,moveCooldownTicks:1,x,moveAck}]});
  sprint(0,4,0);frame(0);
  input(10,'right');
  for(const t of [60,110,160]) {
    input(t,'right','repeat');
    frame(t,'right');
  }
  sprint(1,5,1);
  const x=frame(176,'right').x;
  input(176,'left');
  assert.ok(frame(192,'left').x<x);
});

test('held seq burst does not reopen completed inputs on delayed, duplicate, or out-of-order snapshots',()=>{
  const fixture=game({startX:2});
  const control=game({startX:2});
  // Both see the same simulated server results. In the first case add
  // duplicates and held-back packets; those must not change the visible turn.
  for (const c of [fixture,control]) {
    c.input(10,'right');
    for(let seq=2;seq<=12;seq++) {
      const at=10+(seq-1)*80;
      if(seq%2===0) c.state(at-20,seq/2,2+seq/2-1,seq-2);
      c.input(at,'right','repeat');
      c.frame(at+10,'right');
    }
    c.input(921,'up');
    c.state(960,7,8,12);
    c.frame(960,'up');
  }
  fixture.state(975,7,8,12); // exact repeated ACK and position
  fixture.state(990,6,7,10); // late older authority
  fixture.state(1003,8,7,11); // inconsistent ACK even though tick is higher
  assert.equal(fixture.vm.view.me.moveAck,12);
  assert.equal(fixture.vm.view.me.x,8);
  assert.equal(fixture.vm.snapshot.tick,7);
  assert.equal(fixture.vm.moveSeq,13);
  for(let time=1008;time<=1288;time+=20) {
    if(time===1128) for(const c of [fixture,control])
      c.state(time,9,8,13,{players:[{...c.vm.view.me,y:2,moveAck:13}]});
    const first=fixture.frame(time,'up'), second=control.frame(time,'up');
    assert.deepEqual([first.x,first.y,first.predicted],[second.x,second.y,second.predicted],`frame at ${time}`);
  }
  assert.deepEqual([fixture.vm.view.me.x,fixture.vm.view.me.y],[8,2]);
  assert.equal(fixture.frame(1320,'up').predicted,false,'held intent is not a new input');
  fixture.input(1330,'up','repeat');
  assert.equal(fixture.sent.at(-1).moveSeq,14);
});

test('held intent with no successful dispatch never predicts a sequenced move',()=>{
  let offline=true;
  const {vm,input,frame,state,sent}=game({ack:12,delaySend:()=>offline});
  assert.equal(input(10,'right'),false);
  frame(16,'right');
  assert.equal(frame(100,'right').x,1);
  assert.ok(!frame(150,'right').predicted);
  offline=false;
  input(160,'right','repeat');
  assert.equal(sent.at(-1).moveSeq,13);
  assert.ok(frame(220,'right').x>1,'new successful seq remains responsive');
  state(240,2,2,13);
  assert.equal(frame(400,'right').x,2);
  assert.equal(frame(440,'right').predicted,false);
});

test('settled sequence cannot be reapplied by a replay callback even while its key stays held',()=>{
  const {vm,state}=game({ack:11});
  const local=createLocalMovement();
  const sample=now=>local.update(vm.view,vm.view.me,now,{direction:'right'});
  assert.equal(local.press('right',vm.view,0,'repeat',12),true);
  sample(80);
  state(100,1,2,12);
  sample(100);
  assert.equal(sample(220).x,2);
  assert.equal(local.press('right',vm.view,225,'repeat',12),false);
  assert.equal(sample(300).x,2);
  assert.equal(sample(320).predicted,false);
});

test('a newer reversal remains buffered after the old direction reaches ACK 12',()=>{
  const {vm,input,frame,state,sent}=game({ack:9,startX:5});
  input(10,'right');                     // seq 10
  input(90,'right','repeat');            // seq 11
  frame(205,'right');
  input(210,'right','repeat');           // seq 12
  input(222,'left');                     // seq 13, still waiting for its receipt
  let previous=frame(230,'left').x;
  for(let now=240;now<=560;now+=16) {
    if(now===240) state(now,2,6,12);
    if(now===256) state(now,1,5,9);       // very late old direction
    if(now===320) state(now,3,5,13);
    const pose=frame(now,'left');
    assert.ok(pose.x<=previous && pose.x>=5,`reversed again at ${now}ms: ${previous} -> ${pose.x}`);
    previous=pose.x;
  }
  const end=frame(580,'left');
  assert.deepEqual([end.x,end.y,end.predicted],[5,1,false]);
  assert.equal(vm.view.me.moveAck,13);
  assert.deepEqual(sent.map(m=>[m.moveSeq,m.action]),[[10,'right'],[11,'right'],[12,'right'],[13,'left']]);
});

test('resume keeps its own watermark, and a true next round can start at tick and ACK zero',()=>{
  const {vm,state,input,sent}=game({ack:12,startX:5});
  state(100,3,6,12);
  input(110,'right');                     // seq 13 may be lost before reaching the server
  vm.configure({connection:'reconnecting'});
  vm.configure({connection:'connected'});
  state(195,3,6,12);                     // legitimate same-tick resume state
  input(200,'up');
  assert.equal(sent.at(-1).moveSeq,14);   // do not reuse a potentially received number
  state(220,0,1,0,{round:2},'rematch');
  state(230,4,6,13,{round:1},'m');        // cannot reset the clock to the previous epoch
  assert.equal(vm.snapshot.matchId,'rematch');
  assert.equal(vm.view.me.moveAck,0);
  input(240,'right');
  assert.deepEqual(sent.at(-1),{type:'input',action:'right',matchId:'rematch',moveSeq:1});
});
