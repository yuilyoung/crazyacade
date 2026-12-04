import test from 'node:test';
import assert from 'node:assert/strict';
import { activeTraitDetails, releaseBubble, rescuePlayer } from '../src/combat.js';
import { traitProgressLabel } from '../public/character-traits.js';

const casual = { ranked: false, itemMode: true, phase: 'playing', tick: 100 };
function label(characterId, stats, room = casual) {
  const player = { characterId, ...stats };
  return traitProgressLabel(room, { ...player, ...activeTraitDetails(room, player) });
}

test('placement and crate counters show the next reachable reward, respecting inventory caps', () => {
  assert.match(label('momo', { bombsPlaced: 5, range: 4 }), /다음 물폭탄 \+1칸/);
  assert.match(label('momo', { bombsPlaced: 6, range: 4 }), /3개째 강화/);
  assert.match(label('momo', { bombsPlaced: 5, range: 7 }), /최대 사거리 7칸/);
  assert.match(label('toto', { cratesOpened: 7, darts: 2 }), /상자 2개/);
  assert.match(label('toto', { cratesOpened: 8, darts: 3 }), /가득 참/);
  assert.match(label('toto', {}), /상자 3개/);
});

test('HUD timers use server deadlines, round up by half-seconds and disappear at expiry', () => {
  assert.deepEqual(activeTraitDetails(casual, { characterId: 'nori', immuneUntil: 105, noriShieldUntil: 105 }), { protectionTicks: 5 });
  assert.match(label('nori', { immuneUntil: 103, noriShieldUntil: 103 }), /현재 보호 0\.5초/);
  assert.match(label('nori', { immuneUntil: 100, noriShieldUntil: 100 }), /아군 구출 시 보호/);
  assert.match(label('bibi', { quickStepsUntil: 119 }), /가속 2초/);
  assert.match(label('bibi', { quickStepsUntil: 111 }), /가속 1\.5초/);
  assert.match(label('bibi', { quickStepsUntil: 100 }), /아이템 획득 시 가속/);
  assert.match(label('bibi', { quickStepsUntil: 107, speedLevel: 1 }), /대시 최고 속도/);
  assert.deepEqual(activeTraitDetails(casual, { characterId: 'momo', immuneUntil: 105, noriShieldUntil: 105 }), {});
});

test('spectators, fixed modes and finished rounds do not show personal character progress', () => {
  assert.equal(label('nori', { alive: false }), '');
  assert.equal(label('nori', {}, { ...casual, phase: 'finished' }), '');
  for (const fixed of [{ training: true }, { dailyCourse: true }, { ranked: true }, { itemMode: false }]) {
    const room = { ...casual, ...fixed };
    assert.deepEqual(activeTraitDetails(room, { characterId: 'nori', immuneUntil: 200, noriShieldUntil: 200 }), {});
    assert.equal(label('nori', {}, room), '');
  }
  assert.equal(traitProgressLabel(casual, null), '');
  assert.equal(traitProgressLabel(casual, { characterId: 'unknown' }), '');
});

test('Nori trait countdown distinguishes ordinary bubble escape from the umbrella bonus', () => {
  const room = { ...casual };
  const nori = { characterId: 'nori', alive: true, bubbleTicks: 4, traitActivations: 0 };
  releaseBubble(room, nori);
  assert.equal(nori.immuneUntil, 105, 'ordinary release still grants generic protection');
  assert.deepEqual(activeTraitDetails(room, nori), {});
  assert.match(traitProgressLabel(room, { ...nori, ...activeTraitDetails(room, nori) }), /아군 구출 시 보호/);

  const ally = { characterId: 'nori', alive: true, bubbleTicks: 4, traitActivations: 0 };
  rescuePlayer(room, nori, ally);
  assert.equal(nori.traitActivations, 1);
  assert.equal(nori.immuneUntil, 110);
  assert.equal(ally.immuneUntil, 110);
  assert.deepEqual(activeTraitDetails(room, nori), { protectionTicks: 10 });
  assert.deepEqual(activeTraitDetails(room, ally), { protectionTicks: 10 });

  room.tick = 110;
  assert.deepEqual(activeTraitDetails(room, nori), {});
  ally.bubbleTicks = 4;
  rescuePlayer(room, { characterId: 'momo' }, ally);
  assert.equal(ally.immuneUntil, 115, 'ordinary ally rescue still grants generic protection');
  assert.deepEqual(activeTraitDetails(room, ally), {});
});
