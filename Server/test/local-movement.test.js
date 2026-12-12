import {test} from 'node:test';
import assert from 'node:assert/strict';
import { measureWallTurn, measureLateReverse } from './fixtures/steering-trace.mjs';
import * as module from '../public/local-movement.js';
const me=(extra={})=>({id:'p',x:1,y:1,alive:true,bubbleTicks:0,moveCooldownTicks:2,connected:true,...extra});
const view=(extra={})=>{const player=me(extra);return {canInput:true,connection:'connected',playerId:'p',me:player,snapshot:{roomId:'r',matchId:'m',round:1,mapId:'garden',mode:'team',tick:1,phase:'playing',players:[player],solid:[],soft:[],orbs:[]}};};
const pose=v=>({...v.me,player:v.me,facing:'down',moving:false,walkWeight:0,walkPhase:0});
function fixture(){const controller=module.createLocalMovement();const v=view();controller.update(v,pose(v),0);return {controller,v};}

test('input starts visible movement before a server tick without mutating game state',()=>{
 const {controller:c,v}=fixture(),original=structuredClone(v.snapshot);
 assert.equal(c.press('right',v,0),true);
 const p=c.update(v,pose(v),16);assert.ok(p.x>1 && p.x<2);assert.equal(p.y,1);
 assert.deepEqual(v.snapshot,original);
});
test('confirmation retains position and does not play the movement a second time',()=>{
 const {controller:c,v}=fixture();c.press('right',v,0);
 const before=c.update(v,pose(v),99);const confirmed=view({x:2});confirmed.snapshot.tick=2;
 const at=c.update(confirmed,pose(confirmed),100);assert.ok(Math.abs(at.x-before.x)<.02);
 assert.equal(c.update(confirmed,pose(confirmed),200).x,2);
 assert.equal(c.update(confirmed,{...pose(confirmed),x:1.6},216).x,2);
});
test('held movement preserves a confirmed turn corner and one unconfirmed-cell bound',()=>{
 const {controller:c,v}=fixture();c.press('right',v,0);
 const confirmed=view({x:2});confirmed.snapshot.tick=2;
 c.update(confirmed,pose(confirmed),100,{direction:'up'});
 const corner=c.update(confirmed,pose(confirmed),200,{direction:'up'});assert.equal(corner.x,2);assert.equal(corner.y,1);
 const after=c.update(confirmed,pose(confirmed),216,{direction:'up'});assert.equal(after.x,2);assert.ok(after.y>1);
 const held=c.update(confirmed,pose(confirmed),399,{direction:'up'});assert.equal(held.x,2);assert.ok(held.y<=2);
});
test('walls crates bombs and borders are never predicted into',()=>{
 for(const kind of ['solid','soft','orbs','border']) {
  const {controller:c,v}=fixture();if(kind==='orbs')v.snapshot.orbs=[{x:2,y:1}];else if(kind!=='border')v.snapshot[kind]=['2,1'];
  assert.equal(c.press(kind==='border'?'left':'right',v,0),false,kind);
  assert.equal(c.update(v,pose(v),30).x,1);
 }
});
test('stale response rolls back and does not keep walking ahead',()=>{
 const {controller:c,v}=fixture();c.press('right',v,0);c.update(v,pose(v),200,{direction:'right'});
 c.update(v,pose(v),301,{direction:'right'});
 const p=c.update(v,pose(v),420,{direction:'right'});assert.equal(p.x,1);assert.equal(p.y,1);
});

test('a fast straight hold starts its extra visual lead when the hold qualifies', () => {
  const c=module.createLocalMovement();
  let v=view({x:4, moveCooldownTicks:1});
  c.update(v,pose(v),0);
  c.press('right',v,74);
  let previous=4;
  for(let now=80;now<=464;now+=16) {
    if(now%80===0) c.press('right',v,now,'repeat');
    if(now===128 || now===336) {
      const heartbeat=view({x:4, moveCooldownTicks:1});
      heartbeat.snapshot.tick=now===128 ? 2 : 3;
      v=heartbeat;
    }
    const x=c.update(v,pose(v),now,{direction:'right'}).x;
    assert.ok(x>=previous && x-previous<=.161, 'continuous forward travel at '+now);
    if(now===208) assert.ok(x>5, 'actual repeats carry past the first cell without waiting 300ms');
    if(now>=208) assert.ok(x>previous, 'distribute the bounded lead while waiting for the server');
    previous=x;
  }
  assert.ok(previous>5 && previous<5.5);
});

test('a held repeat keeps its extra preview out of a known wall, wave or imminent blast', () => {
  for(const danger of ['wall','wave','fuse']) {
    const c=module.createLocalMovement(), start=view({x:4, moveCooldownTicks:1});
    if(danger==='wall') start.snapshot.solid=['6,1'];
    if(danger==='wave') start.snapshot.waves=[{x:6,y:1,ttl:3}];
    if(danger==='fuse') start.snapshot.orbs=[{x:4,y:1,fuse:1,range:3}];
    c.update(start,pose(start),0); c.press('right',start,5); c.press('right',start,80,'repeat');
    for(let t=16;t<272;t+=16) assert.ok(c.update(start,pose(start),t,{direction:'right'}).x<=5);
  }
});

test('transmitted hold repeats prevent a rollback just before the first delayed acknowledgement', () => {
  const c=module.createLocalMovement(), start=view({x:4}), accepted=view({x:5});
  accepted.snapshot.tick=3;
  c.update(start,pose(start),0); c.press('right',start,10);
  let previous=4;
  for(let now=16;now<=448;now+=16) {
    const v=now<360?start:accepted;
    if(now%80===0) c.press('right',v,now,'repeat');
    const x=c.update(v,pose(v),now,{direction:'right'}).x;
    assert.ok(x>=previous, 'no backwards motion at '+now);
    previous=x;
  }
});

test('one-cell mode waits for a delayed step without predicting another cell', () => {
  const c=module.createLocalMovement(), start=view({x:4}), accepted=view({x:5});
  for(const v of [start,accepted]) v.settings={movementMode:'step'};
  accepted.snapshot.tick=3;
  c.update(start,pose(start),0); c.press('right',start,10);
  let previous=4;
  for(let now=16;now<640;now+=16) {
    const v=now<360?start:accepted;
    const x=c.update(v,pose(v),now).x;
    assert.ok(x>=previous && x<=5);
    previous=x;
  }
  assert.equal(previous,5);
});

test('two confirmed turns received during correction retain their corners without snapping', () => {
  const c=module.createLocalMovement(), start=view({x:3,y:3,moveCooldownTicks:1});
  const positions=[[3,4],[4,4],[4,5]];
  const snapshots=positions.map(([x,y],i)=>{const v=view({x,y,moveCooldownTicks:1});v.snapshot.tick=i+2;return v;});
  c.update(start,pose(start),0); c.press('right',start,2);
  let v=start,previous={x:3,y:3};
  for(let time=16;time<=720;time+=16) {
    if(time===96 || time===112 || time===128) {
      v=snapshots[(time-96)/16];
      c.observe(v,time);
    }
    const next=c.update(v,pose(v),time);
    assert.ok(Math.hypot(next.x-previous.x,next.y-previous.y)<=.25, 'bounded movement at '+time);
    assert.ok(next.y===3 || next.x===3 || next.y===4 || next.x===4);
    previous=next;
  }
  assert.deepEqual([previous.x,previous.y],positions[2]);
});
test('newly blocked target rolls back and capture death modal or connection resets safely',()=>{
 const {controller:c,v}=fixture();c.press('right',v,0);c.update(v,pose(v),50);
 const blocked=view();blocked.snapshot.tick=2;blocked.snapshot.solid=['2,1'];c.update(blocked,pose(blocked),60);
 assert.equal(c.update(blocked,pose(blocked),160).x,1);
 for(const change of [{bubbleTicks:20},{alive:false}]) {
  const f=fixture();f.controller.press('right',f.v,0);const next=view(change);
  assert.equal(f.controller.update(next,pose(next),50).x,1);
 }
 for(const mode of ['modal','disconnect','reduced','hidden']) {
  const f=fixture();f.controller.press('right',f.v,0);const next={...f.v,canInput:mode!=='modal',connection:mode==='disconnect'?'reconnecting':'connected'};
  assert.equal(f.controller.update(next,pose(next),50,{enabled:mode!=='reduced',hidden:mode==='hidden'}).x,1);
 }
});
test('a map or match boundary discards local history',()=>{
 const {controller:c,v}=fixture();c.press('right',v,0);c.update(v,pose(v),50);
 const next=view();next.snapshot.mapId='lagoon';assert.equal(c.update(next,pose(next),80).x,1);
});

test('a confirmed orthogonal turn finishes its corner within 50ms then responds before 100ms',()=>{
 const {controller:c,v}=fixture();c.press('right',v,0);
 const confirmed=view({x:2});confirmed.snapshot.tick=2;c.update(confirmed,pose(confirmed),55,{direction:'right'});
 const before=c.update(confirmed,pose(confirmed),60,{direction:'right'});
 c.press('up',confirmed,60);
 const noJump=c.update(confirmed,pose(confirmed),60,{direction:'up'});assert.equal(noJump.x,before.x);assert.equal(noJump.y,1);
 c.update(confirmed,pose(confirmed),110,{direction:'up'});
 const turned=c.update(confirmed,pose(confirmed),126,{direction:'up'});assert.equal(turned.x,2);assert.ok(turned.y>1);
});
test('same-corridor reverse input responds immediately instead of completing the old stride',()=>{
 const {controller:c,v}=fixture();c.press('right',v,0);
 const confirmed=view({x:2});confirmed.snapshot.tick=2;c.update(confirmed,pose(confirmed),55,{direction:'right'});
 const before=c.update(confirmed,pose(confirmed),60,{direction:'right'});
 c.press('left',confirmed,60);
 const reversed=c.update(confirmed,pose(confirmed),76,{direction:'left'});assert.ok(reversed.x<before.x);assert.equal(reversed.y,1);
});

test('authority advancing during a correction cannot leave a stale settled display',()=>{
 const {controller:c,v}=fixture();c.press('right',v,0);c.update(v,pose(v),50);
 const turn=view({x:1,y:2});turn.snapshot.tick=2;c.update(turn,pose(turn),60);
 const advanced=view({x:1,y:3});advanced.snapshot.tick=3;c.update(advanced,pose(advanced),100);
 c.update(advanced,pose(advanced),150);
 const final=c.update(advanced,pose(advanced),280);assert.equal(final.x,1);assert.equal(final.y,3);
});

test('an unconfirmed reversal or orthogonal replacement responds without waiting for acknowledgement',()=>{
 for(const action of ['left','up']) {
  const c=module.createLocalMovement(),v=view({x:3,y:3});c.update(v,pose(v),0);c.press('right',v,0);c.update(v,pose(v),50);
  assert.equal(c.press(action,v,50),true);
  c.update(v,pose(v),90,{direction:action});const next=c.update(v,pose(v),106,{direction:action});
  if(action==='left')assert.ok(next.x<3.25);else {assert.equal(next.x,3);assert.ok(next.y>3);}
 }
});
test('a snapshot received before keydown does not make the turn wait a full old interpolation',()=>{
 const {controller:c,v}=fixture();const confirmed=view({x:2});confirmed.snapshot.tick=2;
 c.update(confirmed,{...pose(confirmed),x:1},100);
 assert.equal(c.press('up',confirmed,100),true);
 c.update(confirmed,{...pose(confirmed),x:1.25},150,{direction:'up'});
 const turn=c.update(confirmed,{...pose(confirmed),x:1.33},166,{direction:'up'});
 assert.equal(turn.x,2);assert.ok(turn.y>1);
});

test('an authoritative change of axis cannot turn a reverse request into a diagonal',()=>{
 const {controller:c,v}=fixture();c.press('right',v,0);
 const right=view({x:2});right.snapshot.tick=2;c.update(right,pose(right),100);c.update(right,pose(right),200);
 const up=view({x:2,y:2});up.snapshot.tick=3;c.update(up,pose(up),250);
 const before=c.update(up,pose(up),270);c.press('left',up,270);
 const after=c.update(up,pose(up),286);
 assert.ok(after.x===before.x || after.y===before.y,'one cardinal segment at a time');
});
test('returning to the authoritative origin before animation completes converges correctly',()=>{
 const {controller:c,v}=fixture();c.press('right',v,0);
 const accepted=view({x:2});accepted.snapshot.tick=2;c.update(accepted,pose(accepted),30);
 const returned=view();returned.snapshot.tick=3;c.update(returned,pose(returned),100);
 c.update(returned,pose(returned),200);
 assert.equal(c.update(returned,pose(returned),400).x,1);
});

test('early confirmation of a multi-segment replacement never cuts the remaining corner',()=>{
 for(const action of ['right','down']) {
  const c=module.createLocalMovement(),v=view({x:5,y:5});c.update(v,pose(v),0);c.press('right',v,0);
  c.update(v,pose(v),50);c.press('up',v,50);
  const confirmed=view({x:5,y:6});confirmed.snapshot.tick=2;c.update(confirmed,pose(confirmed),60);
  c.update(confirmed,pose(confirmed),65);c.press(action,confirmed,65);
  for(let now=66;now<120;now++) {
   const p=c.update(confirmed,pose(confirmed),now,{direction:action});
   assert.ok(Math.abs(p.x-Math.round(p.x))<1e-8 || Math.abs(p.y-Math.round(p.y))<1e-8,`${action} at ${now}`);
  }
 }
});

test('the latest straight input replaces a queued turn before the corner',()=>{
 const {controller:c,v}=fixture();c.press('right',v,0);
 const confirmed=view({x:2});confirmed.snapshot.tick=2;
 c.update(confirmed,pose(confirmed),55,{direction:'right'});
 c.press('up',confirmed,60);
 c.update(confirmed,pose(confirmed),75,{direction:'up'});
 c.press('right',confirmed,80);
 const corner=c.update(confirmed,pose(confirmed),110,{direction:'right'});
 assert.equal(corner.x,2);assert.equal(corner.y,1);
 const next=c.update(confirmed,pose(confirmed),126,{direction:'right'});
 assert.ok(next.x>2,'continues right instead of following the superseded turn');
 assert.equal(next.y,1);
});

test('a late acknowledgement of the superseded direction preserves the held turn',()=>{
 const c=module.createLocalMovement(),v=view({x:5,y:5});c.update(v,pose(v),0);
 c.press('right',v,0);c.update(v,pose(v),35);c.press('up',v,35);
 const right=view({x:6,y:5});
 c.update(right,pose(right),48,{direction:'up'});
 let p;for(let t=64;t<=128;t+=16)p=c.update(right,pose(right),t,{direction:'up'});
 assert.equal(p.x,6);assert.ok(p.y>5,'turn begins within 100 ms even with the old direction acknowledged');
});

test('a continuous stride carries unused frame time and walking cadence through a cell',()=>{
 const {controller:c,v}=fixture();c.press('right',v,0);
 const confirmed=view({x:2});c.update(confirmed,pose(confirmed),90,{direction:'right'});
 c.update(confirmed,pose(confirmed),185,{direction:'right'});
 const next=c.update(confirmed,pose(confirmed),217,{direction:'right'});
 assert.ok(Math.abs(next.x-2.085)<1e-6);assert.equal(next.walkWeight,1);
});

test('release preserves a discrete tap and retracts only an unconfirmed repeat',()=>{
 const {controller:c,v}=fixture();c.press('right',v,0);c.press('right',v,8,'release');
 assert.ok(c.update(v,pose(v),32).x>1);
 const right=view({x:2});c.update(right,pose(right),90);c.update(right,pose(right),200);
 c.press('right',right,201,'repeat');
 assert.ok(c.update(right,pose(right),232,{direction:'right'}).x>2);
 c.press('right',right,240,'release');
 const held=c.update(right,pose(right),240).x;
 assert.equal(c.update(right,pose(right),304).x,held,'wait for the in-flight repeat');
 const rejected=view({x:2});rejected.snapshot.tick=right.snapshot.tick+2;
 assert.equal(c.update(rejected,pose(rejected),340).x,held);
 const returning=c.update(rejected,pose(rejected),345).x;
 assert.ok(returning<held && returning>2,'unaccepted step retracts smoothly');
 assert.equal(c.update(rejected,pose(rejected),390).x,2);
});

test('taking over an interpolated server move continues past the drawn position',()=>{
 const {controller:c}=fixture(),right=view({x:2});
 c.update(right,{...pose(right),x:1},100);c.update(right,{...pose(right),x:1.25},150);
 c.press('right',right,150);
 assert.ok(c.update(right,pose(right),158).x>1.25);
});

test('a correction follows its remaining corner without retracing discarded strides',()=>{
 const c=module.createLocalMovement(),v=view({x:5,y:5});c.update(v,pose(v),0);c.press('right',v,0);
 c.update(v,pose(v),50);c.press('up',v,50);
 const accepted=view({x:6,y:5});c.update(accepted,pose(accepted),110,{direction:'up'});
 let previousX=5;
 for(let t=111;t<=150;t++) {
   const p=c.update(accepted,pose(accepted),t,{direction:'up'});
   assert.ok(p.x>=previousX,'correction only advances toward the accepted cell');previousX=p.x;
 }
});

test('a second tap in the same direction is preserved through a confirmed stride',()=>{
 const {controller:c,v}=fixture();c.press('right',v,0);
 const confirmed=view({x:2});c.update(confirmed,pose(confirmed),60);
 c.press('right',confirmed,110);c.press('right',confirmed,125,'repeat');c.press('right',confirmed,128,'release');
 const p=c.update(confirmed,pose(confirmed),225);
 assert.ok(p.x>2);assert.ok(p.x<3);
});

test('a short reversal stays in motion through the remaining confirmed cooldown',()=>{
 const c=module.createLocalMovement(),start=view({x:3,y:2});c.update(start,pose(start),0);c.press('up',start,0);
 const accepted=view({x:3,y:3});c.update(accepted,pose(accepted),45,{direction:'up'});
 const turned=c.update(accepted,pose(accepted),60,{direction:'up'});c.press('down',accepted,60);
 let previous=turned.y;
 for(let t=76;t<=236;t+=16) {
   const p=c.update(accepted,pose(accepted),t,{direction:'down'});
   assert.ok(p.y<previous,'every frame moves toward the next legal cell');assert.ok(p.y>=2);
   previous=p.y;
 }
});

test('changing an unconfirmed reversal returns promptly to the confirmed cell',()=>{
 const c=module.createLocalMovement(),v=view({x:4,y:5});c.update(v,pose(v),0);c.press('right',v,0);
 const next=view({x:5,y:5});c.update(next,pose(next),45,{direction:'right'});
 c.press('left',next,60);c.update(next,pose(next),100,{direction:'left'});c.press('right',next,100);
 assert.ok(c.update(next,pose(next),151,{direction:'right'}).x>5);
});

for (const [name, x, y] of [['straight', 5, 3], ['turn', 4, 4]]) {
  test(`bunched confirmations keep the onscreen ${name} continuous`, () => {
    const c = module.createLocalMovement();
    const initial = view({ x: 3, y: 3 }), first = view({ x: 4, y: 3 }), second = view({ x, y });
    first.snapshot.tick = 3;
    second.snapshot.tick = 5;
    c.update(initial, pose(initial), 0);
    c.press('right', initial, 0);
    c.update(first, pose(first), 160);
    let previous = c.update(first, pose(first), 175);
    for (let t = 176; t <= 510; t++) {
      const next = c.update(second, pose(second), t);
      assert.ok(Math.hypot(next.x - previous.x, next.y - previous.y) <= .011,
        `jump at ${t}ms from ${previous.x},${previous.y} to ${next.x},${next.y}`);
      assert.ok(next.y === 3 || next.x === 4, 'the accepted corner is retained');
      previous = next;
    }
    assert.deepEqual([previous.x, previous.y], [x, y]);
    assert.equal(previous.facing, name === 'straight' ? 'right' : 'up');
  });
}

test('an accepted held step never reverses when keyup precedes the server acknowledgement', () => {
  const c = module.createLocalMovement();
  const initial = view({ x: 3, y: 3 }), first = view({ x: 4, y: 3 }), second = view({ x: 5, y: 3 });
  c.update(initial, pose(initial), 0);
  c.press('right', initial, 0);
  c.update(first, pose(first), 100, { direction: 'right' });
  c.update(first, pose(first), 200, { direction: 'right' });
  let previous = 4;
  for (let t = 216; t <= 560; t += 8) {
    if (t === 280) c.press('right', first, t, 'release');
    const state = t < 392 ? first : second;
    const next = c.update(state, pose(state), t, { direction: t < 280 ? 'right' : null });
    assert.ok(next.x >= previous, `accepted step moved backwards at ${t}: ${previous} to ${next.x}`);
    assert.ok(next.x <= 5);
    previous = next.x;
  }
  assert.equal(previous, 5);
});

test('a quiet network interval following an unchanged tick is not a movement rejection', () => {
  const { controller: c, v } = fixture();
  c.press('right', v, 0);
  const unchanged = view(); unchanged.snapshot.tick = 3;
  c.update(unchanged, pose(unchanged), 190, { direction: 'right' });
  for (let t = 200; t <= 380; t += 10) {
    assert.equal(c.update(unchanged, pose(unchanged), t, { direction: 'right' }).x, 2);
  }
  const accepted = view({ x: 2 }); accepted.snapshot.tick = 4;
  assert.equal(c.update(accepted, pose(accepted), 390, { direction: 'right' }).x, 2);
  assert.ok(c.update(accepted, pose(accepted), 406, { direction: 'right' }).x > 2);
});

test('a late old-direction acknowledgement preserves the reversed straight corridor', () => {
  const c = module.createLocalMovement();
  const start = view({ x: 3 }), left = view({ x: 2 }), late = view({ x: 1 });
  c.update(start, pose(start), 0); c.press('left', start, 0);
  c.update(left, pose(left), 100, { direction: 'left' });
  c.update(left, pose(left), 200, { direction: 'left' });
  c.press('right', left, 250);
  const before = c.update(left, pose(left), 279, { direction: 'right' });
  let previous = before.x;
  for (let t = 280; t <= 420; t += 4) {
    const next = c.update(late, pose(late), t, { direction: 'right' });
    assert.ok(next.x >= previous && next.x <= 2, 'continue toward the new safe target');
    previous = next.x;
  }
});

test('tiny reversals have a visible first frame even when the next server step is far away', () => {
  const c = module.createLocalMovement(), start = view({ x: 3 }), next = view({ x: 4 });
  c.update(start, pose(start), 0); c.press('right', start, 0);
  c.update(next, pose(next), 3, { direction: 'right' });
  const before = c.update(next, pose(next), 12, { direction: 'right' });
  c.press('left', next, 12);
  const after = c.update(next, pose(next), 28, { direction: 'left' });
  assert.ok(before.x - after.x > .01, 'at least half a pixel on a 50px tile');
});

test('an accepted continuation arriving mid-retraction resumes immediately', () => {
  const c = module.createLocalMovement();
  const start = view({ x: 3 }), first = view({ x: 4 }), unchanged = view({ x: 4 }), second = view({ x: 5 });
  first.snapshot.tick = 3; unchanged.snapshot.tick = 5; second.snapshot.tick = 6;
  c.update(start, pose(start), 0); c.press('right', start, 0);
  c.update(first, pose(first), 100, { direction: 'right' });
  c.update(first, pose(first), 200, { direction: 'right' });
  c.press('right', first, 280, 'release');
  c.update(unchanged, pose(unchanged), 380);
  const accepted = c.update(second, pose(second), 392);
  assert.ok(c.update(second, pose(second), 408).x > accepted.x);
  assert.equal(c.update(second, pose(second), 610).x, 5);
});

test('capture disables prediction immediately and settles from the last visible fraction', () => {
  const { controller: c, v } = fixture();
  c.press('right', v, 0);
  const preceding = c.update(v, pose(v), 120).x;
  const trapped = view({ bubbleTicks: 18 });
  const bubble = {...pose(trapped),bubble:true,capture:0};
  const hit = c.update(trapped, bubble, 121, { direction: 'right' });
  assert.equal(hit.x, preceding);
  assert.equal(hit.bubble, true);
  assert.equal(hit.moving, false);
  assert.equal(c.press('right', trapped, 124), false);
  const halfway = c.update(trapped, bubble, 150, { direction: 'right' });
  assert.ok(halfway.x < preceding && halfway.x > 1);
  assert.equal(c.update(trapped, bubble, 321).x, 1);
  assert.equal(trapped.me.bubbleTicks, 18);
});

test('a late capture retracts a nearly complete unconfirmed step without a fast backwards frame', () => {
  const { controller, v } = fixture();
  controller.press('right', v, 0);
  const before = controller.update(v, pose(v), 176);
  assert.ok(before.x > 1.85);
  const caught = view({bubbleTicks:19}), bubble = {...pose(caught), bubble:true};
  let previous = controller.update(caught, bubble, 192);
  assert.equal(previous.x, before.x);
  for (let time = 208; time <= 400; time += 16) {
    const next = controller.update(caught, bubble, time);
    assert.ok(previous.x >= next.x && previous.x - next.x <= .115);
    assert.equal(next.moving, false);
    previous = next;
  }
  assert.equal(previous.x, caught.me.x);
});

test('death during capture correction and a later respawn use their own timeline poses', () => {
  const { controller, v } = fixture();
  controller.press('right', v, 0);
  controller.update(v, pose(v), 170);
  const caught = view({bubbleTicks:19});
  controller.update(caught, {...pose(caught), bubble:true}, 180);
  const dead = view({alive:false});
  const fading = {...pose(dead), death:.2, alpha:.48};
  assert.equal(controller.update(dead, fading, 210), fading);
  const spawn = view({x:7, y:5});
  const appearing = {...pose(spawn), spawn:0};
  assert.equal(controller.update(spawn, appearing, 420), appearing);
  assert.equal(controller.press('left', spawn, 421), true);
});

test('a closing gate never holds the captured sprite in a rejected tile', () => {
  const { controller, v } = fixture();
  controller.press('right', v, 0);
  assert.ok(controller.update(v, pose(v), 150).x > 1.5);
  const caught = view({bubbleTicks:19});
  caught.snapshot.solid = ['2,1'];
  const hit = controller.update(caught, {...pose(caught), bubble:true}, 164);
  assert.deepEqual([hit.x, hit.y], [1, 1]);
});

test('two late acknowledgements settle a trapped turning player along the last confirmed corner', () => {
  for (const closeGate of [false, true]) {
    const controller = module.createLocalMovement();
    const playerView = (x, y, tick, bubbleTicks = 0) => {
      const v = view({x, y, bubbleTicks, moveCooldownTicks:1});
      v.snapshot.tick = tick;
      return v;
    };
    const start = playerView(3, 3, 10), corner = playerView(4, 3, 11), caught = playerView(4, 4, 12, 19);
    controller.update(start, pose(start), 0);
    controller.press('right', start, 1);
    controller.update(start, pose(start), 96);
    controller.press('up', start, 105);
    controller.update(start, pose(start), 208);
    controller.observe(corner, 220);
    const before = controller.update(corner, pose(corner), 224);
    assert.ok(before.y > 3.6 && before.x === 3);
    const bubble = {...pose(caught), bubble:true};
    const hit = controller.update(caught, bubble, 240);
    assert.deepEqual([hit.x, hit.y], [before.x, before.y]);
    let previous = hit;
    for (let time = 256; time <= 528; time += 16) {
      if (closeGate && time === 272) {
        const closed = playerView(4, 4, 13, 18);
        closed.snapshot.soft = ['4,3'];
        const stopped = controller.update(closed, {...pose(closed), bubble:true}, time);
        assert.deepEqual([stopped.x, stopped.y], [4, 4]);
        const still = controller.update(closed, {...pose(closed), x:3.8, y:3, bubble:true}, time + 16);
        assert.deepEqual([still.x, still.y], [4, 4]);
        break;
      }
      const next = controller.update(caught, bubble, time);
      assert.ok(next.x === 3 || next.y === 3 || next.x === 4, 'follow registered cardinal edges');
      assert.ok(Math.hypot(next.x - previous.x, next.y - previous.y) < .27);
      assert.ok(next.bubble && !next.moving && !next.predicted);
      previous = next;
    }
    if (!closeGate) assert.deepEqual([previous.x, previous.y], [4, 4]);
  }
});

test('a coalesced straight step can be recovered while an unrelated relocation still snaps', () => {
  const { controller: c, v } = fixture();
  c.press('right', v, 0);
  const coalesced = view({ x: 3 }); coalesced.snapshot.tick = 5;
  const before = c.update(v, pose(v), 150);
  const received = c.update(coalesced, pose(coalesced), 151);
  assert.ok(Math.abs(received.x - before.x) < .01);
  const teleport = view({ x: 7, y: 5 }); teleport.snapshot.tick = 6;
  const relocalized = c.update(teleport, pose(teleport), 200);
  assert.deepEqual([relocalized.x, relocalized.y], [7, 5]);
});

test('held repeats stay visibly in motion while a confirmed corridor step is delayed', () => {
  const c=module.createLocalMovement(), start=view({x:3}), accepted=view({x:4}), pending=view({x:4}), arrived=view({x:5});
  accepted.snapshot.tick=2; pending.snapshot.tick=4; arrived.snapshot.tick=5;
  c.update(start,pose(start),0); c.press('right',start,0);
  c.update(accepted,pose(accepted),100,{direction:'right'});
  c.update(accepted,pose(accepted),200,{direction:'right'});
  c.press('right',pending,280,'repeat');
  c.press('right',pending,360,'repeat');
  let last=c.update(pending,pose(pending),400,{direction:'right'}).x;
  for(let t=416;t<=544;t+=16) {
    const state=t<496?pending:arrived;
    const next=c.update(state,pose(state),t,{direction:'right'});
    assert.ok(next.x>last+.0025,'visible advance at '+t);
    assert.ok(next.x<5.7,'bounded prediction');
    last=next.x;
  }
});

test('an unconfirmed continuation never crosses a newly observed obstacle', () => {
  const {controller:c,v}=fixture();
  c.press('right',v,0);
  const unchanged=view(); unchanged.snapshot.tick=2; unchanged.snapshot.solid=['3,1'];
  c.press('right',unchanged,110,'repeat');
  assert.equal(c.update(unchanged,pose(unchanged),260,{direction:'right'}).x,2);
});

test('a late outgoing step cannot pull a reversed held avatar backwards across the return cell', () => {
  const c=module.createLocalMovement(),initial=view({x:3}),first=view({x:2}),late=view({x:1}),returned=view({x:2});
  first.snapshot.tick=2; late.snapshot.tick=4; returned.snapshot.tick=6;
  c.update(initial,pose(initial),0); c.press('left',initial,0);
  c.update(first,pose(first),100,{direction:'left'}); c.update(first,pose(first),200,{direction:'left'});
  c.press('left',first,225,'repeat'); c.press('right',first,250);
  c.press('right',first,300,'repeat');
  let prev=c.update(first,pose(first),330,{direction:'right'}).x;
  assert.ok(prev>2);
  for(let t=335;t<=525;t+=10) {
    const state=t<485?late:returned;
    const {x}=c.update(state,pose(state),t,{direction:'right'});
    assert.ok(x>=prev,'backtracked at '+t);
    prev=x;
  }
});

test('a newly blocked corridor extension retracts as its intermediate cell is acknowledged', () => {
  const c=module.createLocalMovement(),start=view({x:3}),accepted=view({x:4}),waiting=view({x:4}),blocked=view({x:5});
  accepted.snapshot.tick=2; waiting.snapshot.tick=4; blocked.snapshot.tick=5;
  c.update(start,pose(start),0); c.press('right',start,0);
  c.update(accepted,pose(accepted),100,{direction:'right'});
  c.update(accepted,pose(accepted),200,{direction:'right'});
  c.press('right',waiting,320,'repeat');
  const leading=c.update(waiting,pose(waiting),440,{direction:'right'});
  assert.ok(leading.x>5);
  blocked.snapshot.orbs=[{x:6,y:1}];
  const receipt=c.update(blocked,pose(blocked),441,{direction:'right'});
  const correction=c.update(blocked,pose(blocked),459,{direction:'right'});
  assert.ok(correction.x<=receipt.x && correction.x>=5);
  assert.equal(c.update(blocked,pose(blocked),560,{direction:'right'}).x,5);
});

test('a late reversing acknowledgement leaves enough visual travel for a jittered return', () => {
  const c=module.createLocalMovement(),initial=view({x:3}),first=view({x:2}),late=view({x:1}),waiting=view({x:1});
  first.snapshot.tick=2; late.snapshot.tick=4; waiting.snapshot.tick=5;
  c.update(initial,pose(initial),0); c.press('left',initial,0);
  c.update(first,pose(first),100,{direction:'left'}); c.update(first,pose(first),200,{direction:'left'});
  c.press('left',first,225,'repeat'); c.press('right',first,250); c.press('right',first,300,'repeat');
  let prev=c.update(late,pose(late),340,{direction:'right'}).x;
  for(let t=356;t<=692;t+=16) {
    const state=t<500?late:waiting;
    const next=c.update(state,pose(state),t,{direction:'right'}).x;
    assert.ok(next-prev>.0025,'visible travel at '+t);
    assert.ok(next<2.76,'bounded lead');
    prev=next;
  }
});

test('capture during a corridor lead settles the known straight path while a teleport snaps', () => {
  for(const target of [{x:4,y:1},{x:4,y:3}]) {
    const c=module.createLocalMovement(),start=view({x:3}),accepted=view({x:4}),waiting=view({x:4});
    accepted.snapshot.tick=2; waiting.snapshot.tick=4;
    c.update(start,pose(start),0); c.press('right',start,0);
    c.update(accepted,pose(accepted),100,{direction:'right'}); c.update(accepted,pose(accepted),200,{direction:'right'});
    c.press('right',waiting,320,'repeat');
    const before=c.update(waiting,pose(waiting),440,{direction:'right'});
    assert.ok(before.x>5);
    const captured=view({...target,bubbleTicks:18}); captured.snapshot.tick=5;
    const fallback={...pose(captured),bubble:true};
    const hit=c.update(captured,fallback,441);
    assert.equal(hit.bubble,true);
    assert.equal(hit.moving,false);
    if(target.y===1) {
      assert.equal(hit.x,before.x);
      assert.ok(c.update(captured,fallback,465).x<hit.x);
      assert.equal(c.update(captured,fallback,651).x,4);
    } else assert.deepEqual([hit.x,hit.y],[4,3]);
  }
});

test('a discrete reversing tap never adds a second step after a delayed outgoing acknowledgement', () => {
  const c=module.createLocalMovement(),start=view({x:3}),first=view({x:2}),late=view({x:1}),back=view({x:2});
  first.snapshot.tick=2; late.snapshot.tick=4; back.snapshot.tick=6;
  c.update(start,pose(start),0); c.press('left',start,0);
  c.update(first,pose(first),100); c.update(first,pose(first),200);
  c.press('left',first,225); c.press('right',first,250); c.update(first,pose(first),330);
  const at=c.update(late,pose(late),335).x;
  for(let t=345;t<=805;t+=10) {
    const state=t<485?late:back;
    const next=c.update(state,pose(state),t);
    assert.ok(next.x<=at,'an unsent step was animated at '+t);
  }
  assert.equal(c.update(back,pose(back),820).x,2);
});

test('releasing a transmitted hold during a quiet link never retracts its accepted first tap', () => {
  const c=module.createLocalMovement(),start=view({x:2}),waiting=view({x:2}),first=view({x:3}),next=view({x:4});
  start.snapshot.tick=167; waiting.snapshot.tick=168; first.snapshot.tick=169; next.snapshot.tick=171;
  c.update(start,pose(start),0); c.press('right',start,0);
  c.press('right',start,21,'repeat'); c.observe(waiting,28);
  for(const t of [101,182,265,378]) {
    c.press('right',waiting,t,'repeat'); c.update(waiting,pose(waiting),t,{direction:'right'});
  }
  c.press('right',waiting,382,'release');
  let prev=c.update(waiting,pose(waiting),386).x;
  assert.ok(prev>=3);
  for(let t=390;t<=690;t+=5) {
    const state=t<410?first:next;
    c.observe(state,t);
    const {x}=c.update(state,pose(state),t);
    assert.ok(x>=prev,'accepted movement reversed at '+t);
    prev=x;
  }
  assert.equal(prev,4);
});

test('pressing toward the opening beyond a wall preserves the in-flight approach to the corner', () => {
  const turn = measureWallTurn(module.createLocalMovement);
  assert.equal(turn.backwardTiles, 0, 'do not retract a legal stride into the old tile');
  assert.equal(turn.cutCorner, false);
  assert.ok(turn.turnLatencyMs <= 125, 'start turning once the approach reaches the corner');
  assert.deepEqual(turn.finalPosition, [4, 4]);
});

test('a newly blocked approach cancels a buffered corner turn before entering the wall', () => {
  const movement = module.createLocalMovement(), start = view({x: 3, y: 3});
  start.snapshot.solid = ['3,4'];
  movement.update(start, pose(start), 0);
  movement.press('right', start, 0);
  movement.press('up', start, 85);
  const blocked = view({x: 3, y: 3});
  blocked.snapshot.solid = start.snapshot.solid;
  blocked.snapshot.orbs = [{x: 4, y: 3}];
  blocked.snapshot.tick = 2;
  let previousX = movement.update(blocked, pose(blocked), 130, {direction: 'up'}).x;
  assert.ok(previousX >= 3 && previousX < 4);
  for (let now = 135; now <= 450; now += 5) {
    const drawn = movement.update(blocked, pose(blocked), now, {direction: 'up'});
    assert.equal(drawn.y, 3);
    assert.ok(drawn.x <= previousX && drawn.x >= 3);
    previousX = drawn.x;
  }
  assert.equal(previousX, 3);
});

test('a late pre-reversal tick cannot drag an established returning runner back two tiles', () => {
  const run = measureLateReverse(module.createLocalMovement);
  assert.equal(run.backwardTiles, 0);
  assert.ok(run.finalX >= 3 && run.finalX <= 4);
});

test('a partial reversal retains visible travel while a late outward tick is awaiting its return', () => {
  const movement = module.createLocalMovement();
  let current = view({x: 3});
  function receive(tick, x, now) {
    current = view({x});
    current.snapshot.tick = tick;
    movement.observe(current, now);
  }
  movement.update(current, pose(current), 0);
  movement.press('left', current, 0);
  movement.press('left', current, 50, 'repeat');
  receive(2, 2, 70);
  movement.update(current, pose(current), 100, {direction: 'left'});
  movement.press('right', current, 100);
  receive(3, 2, 102);
  movement.press('right', current, 118, 'repeat');
  receive(4, 1, 170);
  let previousX;
  for (let now = 170; now < 390; now += 16) {
    if (now === 298) receive(5, 1, now);
    const drawn = movement.update(current, pose(current), now, {direction: 'right'});
    if (previousX !== undefined) assert.ok(drawn.x - previousX > .0025, 'the returning avatar appears stationary');
    assert.ok(drawn.x < 2.76, 'preserve the bounded corridor lead');
    previousX = drawn.x;
  }
});

test('an outward acknowledgement one millisecond after turning paces the confirmed return corridor', () => {
  const movement = module.createLocalMovement(), start = view({x: 1}), first = view({x: 2}), late = view({x: 3});
  first.snapshot.tick = 2; late.snapshot.tick = 3;
  movement.update(start, pose(start), 0);
  movement.press('right', start, 0);
  movement.update(first, pose(first), 100, {direction: 'right'});
  movement.update(first, pose(first), 200, {direction: 'right'});
  movement.press('right', first, 220, 'repeat');
  movement.press('left', first, 250);
  movement.observe(late, 251);
  movement.press('left', late, 280, 'repeat');
  let previous = movement.update(late, pose(late), 282, {direction: 'left'}).x;
  for (let now = 298; now <= 394; now += 16) {
    const x = movement.update(late, pose(late), now, {direction: 'left'}).x;
    assert.ok(previous - x > .0025, 'keep travelling toward the reserved cell');
    assert.ok(x >= 2, 'do not cross the reserved cell before the return is acknowledged');
    previous = x;
  }
});

test('bunched post-silence steps supersede a stale rollback before the next display frame', () => {
  const movement = module.createLocalMovement(), start = view({x: 8}), first = view({x: 7}), waiting = view({x: 7});
  first.snapshot.tick = 2; waiting.snapshot.tick = 3;
  movement.update(start, pose(start), 0);
  movement.press('left', start, 0);
  movement.update(first, pose(first), 100, {direction: 'left'});
  movement.update(first, pose(first), 200, {direction: 'left'});
  movement.press('left', first, 245, 'repeat');
  movement.observe(waiting, 280);
  for (let now = 300; now <= 785; now += 5) {
    if ((now - 300) % 80 === 0) movement.press('left', waiting, now, 'repeat');
    movement.update(waiting, pose(waiting), now, {direction: 'left'});
  }
  const lastSeen = movement.update(waiting, pose(waiting), 786, {direction: 'left'}).x;
  const second = view({x: 6}), third = view({x: 5});
  second.snapshot.tick = 4; third.snapshot.tick = 5;
  movement.observe(second, 792);
  movement.observe(third, 794);
  let previous = lastSeen;
  for (let now = 795; now < 900; now += 10) {
    const x = movement.update(third, pose(third), now, {direction: 'left'}).x;
    assert.ok(x <= previous, 'an obsolete origin pulled the player backwards');
    previous = x;
  }
  assert.ok(previous < lastSeen);
});

test('a held direction can restart after the authoritative bomb in its path explodes', () => {
  const {controller, v} = fixture();
  controller.press('right', v, 0);
  const draw = (state, now) => controller.update(state, pose(state), now, {direction:'right'});
  assert.ok(draw(v, 30).x>1);
  const blocked = view();
  blocked.snapshot.tick=2;
  blocked.snapshot.orbs=[{x:2,y:1}];
  draw(blocked,50);
  assert.equal(draw(blocked,150).x,1);
  controller.press('right',blocked,150,'repeat');
  assert.equal(draw(blocked,166).x,1);

  const blast = view();
  blast.snapshot.tick=3;
  blast.snapshot.players.push(me({id:'other',x:2}));
  blast.snapshot.waves=[{x:2,y:1,ttl:3}];
  draw(blast,200);
  assert.ok(draw(blast,216).x>1,'the old bomb no longer blocks the held input');
  const trapped=view({x:2,bubbleTicks:18});
  trapped.snapshot.tick=4;
  assert.equal(draw(trapped,240).moving,false);
  assert.equal(controller.press('right',trapped,260,'repeat'),false);
});

test('three coalesced fast steps do not snap a held player to the far end of the corridor', () => {
  for (const blocked of [false,true]) {
    const c=module.createLocalMovement(), start=view({x:3,moveCooldownTicks:1});
    const direction={direction:'right'};
    c.update(start,pose(start),0);
    c.press('right',start,0);
    for(let t=16;t<285;t+=16) {
      if(t%80===0) c.press('right',start,t,'repeat');
      c.update(start,pose(start),t,direction);
    }
    let x=c.update(start,pose(start),284,direction).x;
    const next=view({x:6,moveCooldownTicks:1});
    next.snapshot.tick=4;
    if(blocked) next.snapshot.solid=['5,1'];
    c.observe(next,294);
    const received=c.update(next,pose(next),300,direction);
    if(blocked) {
      assert.equal(received.x,6,'snap to authority if a gate has already closed behind the runner');
      continue;
    }
    assert.ok(received.x>=x && received.x-x<=.17, 'no teleport on receipt');
    c.press('right',next,301,'release');
    x=received.x;
    for(let t=316;t<=540;t+=16) {
      const current=c.update(next,pose(next),t);
      assert.ok(current.x>=x && current.x-x<=.241);
      x=current.x;
    }
    assert.equal(x,6);
  }
});

test('four or five confirmed fast ticks advance along their open corridor without a one-frame jump',()=>{
  for(const steps of [4,5]) for(const obstructed of [false,true]) {
    const movement=module.createLocalMovement(),start=view({x:2,moveCooldownTicks:1});
    const direction={direction:'right'},arrival=steps*100;
    movement.update(start,pose(start),0);movement.press('right',start,1);
    for(let t=16;t<arrival;t+=16) {
      if(t%80===0) movement.press('right',start,t,'repeat');
      movement.update(start,pose(start),t,direction);
    }
    const before=movement.update(start,pose(start),arrival-1,direction).x;
    const next=view({x:2+steps,moveCooldownTicks:1});
    next.snapshot.tick=start.snapshot.tick+steps;
    if(obstructed) next.snapshot.orbs=[{x:next.me.x-1,y:1}];
    movement.observe(next,arrival);
    const after=movement.update(next,pose(next),arrival+1,direction).x;
    if(obstructed) {
      assert.equal(after,next.me.x,'do not show a path through a newly occupied cell');
      continue;
    }
    assert.ok(after>=before && after-before<.04,`${steps} ticks jumped from ${before} to ${after}`);
    movement.press('right',next,arrival+2,'release');
    let previous=after;
    for(let t=arrival+16;t<=arrival+480;t+=16) {
      const {x,y}=movement.update(next,pose(next),t);
      assert.ok(x>=previous && x-previous<=.241);
      assert.equal(y,1);
      previous=x;
    }
    assert.equal(previous,next.me.x);
  }
});
