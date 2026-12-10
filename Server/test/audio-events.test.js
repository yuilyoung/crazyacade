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

test('mixed chain chooses a confirmed local or nearest origin, independently of array order', () => {
  const me = { id: 'local', x: 1, y: 2 };
  const star = { x: 3, y: 2, orbSkinId: 'star', ownerId: 'remote' };
  const duck = { x: 5, y: 2, orbSkinId: 'duck', ownerId: 'local' };
  const field = (orbs, tiles) => ({
    orbs: new Map(orbs.map(orb => [`${orb.x},${orb.y}`, orb])), waves: audio.audioWaveTiles(tiles)
  });
  const old = field([duck, star], []);
  const tiles = [
    { x: 1, y: 2, ttl: 3, orbSkinId: 'camera' },
    { x: 3, y: 2, ttl: 3, orbSkinId: 'camera' },
    { ...star, origin: true, ttl: 3 }, { ...duck, origin: true, ttl: 3 }
  ];
  for (const ordered of [tiles, [...tiles].reverse()]) {
    const burst = field([], ordered);
    assert.deepEqual(audio.burstSound(old, burst, me), { kind: 'chain', skin: 'duck' });
    assert.deepEqual(audio.burstSound(field([], []), burst, me), { kind: 'chain', skin: 'star' });
    assert.equal(audio.burstSound(burst, burst, me), null);
  }
  assert.deepEqual(audio.burstSound(old, field([], [{ x: 3, y: 2, ttl: 3 }]), me), { kind: 'wave', skin: 'star' });
  assert.deepEqual(audio.burstSound(old, field([], [{ x: 5, y: 2, ttl: 3, origin: true }]), me), { kind: 'wave', skin: 'bubble' });
  assert.deepEqual(audio.burstSound(old, field([], [{ x: 7, y: 2, ttl: 3, orbSkinId: 'saturn' }]), me), { kind: 'wave', skin: 'bubble' });
});
