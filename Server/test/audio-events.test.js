import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as audio from '../public/audio-events.js';
const state=(extra={})=>({match:'room:match:1:stage0',phase:'playing',alive:true,bubbleTicks:0,wallHits:0,x:1,y:1,...extra});
test('audio uses confirmed capture escape and collision transitions only',()=>{
  assert.deepEqual(audio.combatSounds(state(),state({bubbleTicks:20})),['capture']);
  assert.deepEqual(audio.combatSounds(state({bubbleTicks:10}),state()),['escape']);
  assert.deepEqual(audio.combatSounds(state({bubbleTicks:1}),state({alive:false})),[]);
  assert.deepEqual(audio.combatSounds(state(),state({wallHits:1})),['wall']);
  assert.deepEqual(audio.combatSounds(state({wallHits:1}),state({wallHits:1})),[]);
  assert.deepEqual(audio.combatSounds(state(),state({match:'new-match',wallHits:10,bubbleTicks:20})),[]);
  assert.deepEqual(audio.combatSounds(null,state({bubbleTicks:20})),[]);
});

test('a spent rescue needle and consumed guard sound once and leave ordinary rescue distinct', () => {
  const trapped = state({bubbleTicks: 10, rescueNeedles: 1});
  const escaped = state({rescueNeedles: 0});
  assert.deepEqual(audio.combatSounds(trapped, escaped), ['needle']);
  assert.deepEqual(audio.combatSounds(escaped, escaped), []);
  assert.deepEqual(audio.combatSounds(trapped, state({rescueNeedles: 1})), ['escape']);
  assert.deepEqual(audio.combatSounds(state({pin: true}), state({pin: false})), ['guard']);
  assert.deepEqual(audio.combatSounds(state({pin: true, alive: false}), state({pin: false})), []);
});

test('nearby enemy orb placement and final fuse crossing sound once per snapshot', () => {
  const me = {id: 'p', x: 2, y: 3};
  const incoming = (x, ownerId, fuse) => ({x, y: 3, ownerId, fuse});
  const field = (...orbs) => new Map(orbs.map(o => [o.x + ',' + o.y, o]));
  const empty = field(), placed = field(incoming(2, 'p', 19), incoming(4, 'q', 19), incoming(5, 'r', 19));
  assert.deepEqual(audio.nearbyOrbSounds(empty, placed, me, true), []);
  assert.deepEqual(audio.nearbyOrbSounds(empty, placed, me, false), ['nearbyBomb']);
  assert.deepEqual(audio.nearbyOrbSounds(placed, placed, me, false), []);
  const almost = field(incoming(4, 'q', 6), incoming(5, 'r', 6)), soon = field(incoming(4, 'q', 3), incoming(5, 'r', 4));
  assert.deepEqual(audio.nearbyOrbSounds(almost, soon, me, false), ['fuse']);
  assert.deepEqual(audio.nearbyOrbSounds(soon, soon, me, false), []);
  assert.deepEqual(audio.nearbyOrbSounds(empty, field(incoming(10, 'q', 18)), me, false), []);
});
