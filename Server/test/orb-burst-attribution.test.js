import assert from 'node:assert/strict';
import {test} from 'node:test';
import {publicWaves} from '../src/match-engine.js';
import {createMotionTimeline} from '../public/motion-timeline.js';
import {mixedOrbChain} from './fixtures/mixed-orb-chain.mjs';

test('a real chain keeps both planted themes, skips walls and stops on the broken crate', () => {
  const {before,blast,next} = mixedOrbChain();
  assert.deepEqual(before.orbs.map(orb=>[orb.orbSkinId,orb.fuse]), [['star',1],['saturn',8]]);
  assert.equal(blast.orbs.length,0);
  assert.equal(blast.soft.length,0);
  assert.equal(new Set(blast.waves.map(w=>w.x+','+w.y)).size,blast.waves.length);
  // Rendering must still use the planted theme when the observed player outfit differs.
  for (const state of [before,blast,next]) for (const player of state.players) player.orbSkinId = 'camera';
  const timeline = createMotionTimeline();
  timeline.update(before,{now:0});
  const frame = timeline.update(blast,{now:100});
  assert.deepEqual([...frame.effects.filter(e=>e.kind==='explode')].map(e=>[e.x,e.y,e.orbSkinId,e.range]),
    [[4,5,'star',3],[5,5,'saturn',3]]);
  for (const [cell,skin] of [['4,5','star'],['5,5','saturn'],['4,6','star'],['5,6','saturn'],['5,7','saturn']]) {
    assert.equal(frame.waves.get(cell).orbSkinId,skin);
  }
  assert.equal(frame.waves.get('4,5').origin,true);
  assert.equal(frame.waves.get('5,5').origin,true);
  for (const cell of ['4,7','4,8','5,8','6,5','7,5']) assert.equal(frame.waves.has(cell),false);
  assert.equal(timeline.update(next,{now:200}).effects.filter(e=>e.kind==='explode').length,2);
  const cold = createMotionTimeline().update(blast,{now:100});
  assert.equal(cold.waves.get('5,5').orbSkinId,'saturn');
  assert.equal(cold.effects.length,0);
});

test('fresh water wins overlap, then its own center; default skin and private owner stay off the wire', () => {
  const base = {x:3,y:4,ttl:2,ownerId:'hidden'};
  const waves = [{...base,origin:true,orbSkinId:'star'},{...base,ttl:3,orbSkinId:'duck'}];
  assert.deepEqual(publicWaves(waves),[{x:3,y:4,ttl:3,orbSkinId:'duck'}]);
  const center = {...base,ttl:3,origin:true,orbSkinId:'bubble'};
  for (const order of [[...waves,center],[center,...waves]]) {
    assert.deepEqual(publicWaves(order),[{x:3,y:4,ttl:3,origin:true}]);
  }
});

test('a fresh center observed between snapshots still produces one themed crown, with legacy bubble fallback', () => {
  const {before,blast,next} = mixedOrbChain('bubble','duck');
  const timeline = createMotionTimeline();
  timeline.update({...before,orbs:[]},{now:0});
  const events = timeline.update(blast,{now:100}).effects.filter(e=>e.kind==='explode');
  assert.deepEqual(events.map(e=>e.orbSkinId),['bubble','duck']);
  assert.deepEqual(timeline.update(next,{now:200}).effects.filter(e=>e.kind==='explode').map(e=>e.id),events.map(e=>e.id));
  const legacy = createMotionTimeline();
  legacy.update({...before,orbs:[{x:4,y:5,range:2}]},{now:0});
  const old = legacy.update({...blast,waves:[{x:4,y:5,ttl:3}]},{now:100});
  assert.equal(old.waves.get('4,5').orbSkinId,'bubble');
  assert.equal(old.effects.find(e=>e.kind==='explode').orbSkinId,'bubble');
});

test('the stationary owner remains at the same world anchor before, during and after chain capture', () => {
  const {before,blast,next} = mixedOrbChain('star','saturn',{holdFirst:true});
  assert.equal(before.players[0].bubbleTicks,0);
  assert.ok(blast.players[0].bubbleTicks > 0);
  const timeline = createMotionTimeline();
  for (const [time,state] of [[0,before],[100,blast],[116,blast],[190,blast],[200,next]]) {
    const owner = state.players[0], pose = timeline.update(state,{now:time}).players.get(owner.id);
    assert.deepEqual([owner.x,owner.y,pose.x,pose.y],[4,5,4,5]);
    assert.equal(pose.moving,false);
  }
});
