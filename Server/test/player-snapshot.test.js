import { test } from 'node:test';
import assert from 'node:assert/strict';
import { playerSnapshot } from '../src/player-snapshot.js';
import { queueInput, clearInput } from '../src/match-engine.js';

test('WebSocket player state includes the retired move watermark, not pending inputs or session identity', () => {
  const room = { tick: 40, itemMode: true, ranked: false };
  const player = {
    id: 'p1', userId: 'member', resumeToken: 'private', session: {}, isBot: false,
    characterId: 'bibi', x: 3, y: 4, quickStepsUntil: 43, respawnAt: 51,
    recentPickups: [{ tick: 15 }], reconnectDeadline: 2400
  };
  queueInput(player, 'right', undefined, 4);
  clearInput(player);
  queueInput(player, 'up', undefined, 9);
  const wire = JSON.parse(JSON.stringify(playerSnapshot(room, player, 1000)));
  assert.deepEqual(wire, {
    id: 'p1', isBot: false, characterId: 'bibi', x: 3, y: 4, moveAck: 4,
    moveCooldownTicks: 1, quickStepTicks: 3, wallHits: 0, recentPickups: [{ tick: 15 }],
    respawnTicks: 11, connected: false, reconnectRemainingMs: 1400
  });
  assert.equal(player.input, 'up');
  assert.equal(playerSnapshot(room, player, 2500).reconnectRemainingMs, 0);
});

test('bots report no move watermark; expired pickups and timers disappear or clamp to zero', () => {
  const bot = { isBot: true, recentPickups: [{ tick: 14 }], respawnAt: 39 };
  const wire = playerSnapshot({ tick: 40 }, bot, 1000);
  assert.ok(!Object.hasOwn(wire, 'moveAck'));
  assert.ok(!Object.hasOwn(wire, 'recentPickups'));
  assert.equal(wire.moveCooldownTicks, 2);
  assert.equal(wire.respawnTicks, 0);
  assert.equal(wire.connected, true);
});
