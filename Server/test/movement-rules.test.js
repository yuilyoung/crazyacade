import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CANAL_ARENA, DUEL_ARENA } from '../public/arena-geometry.js';
import { movementDelta, resolveGridStep } from '../src/movement-rules.js';
import { movementAck, queueInput, stepMatch } from '../src/match-engine.js';

const board = (arena = DUEL_ARENA) => ({ arena, solid: new Set(), soft: new Set(), orbs: new Map() });

test('grid movement uses server coordinates and obeys the selected arena bounds', () => {
  const duel = board();
  for (const [action, x, y] of [['up', 4, 5], ['down', 4, 3], ['left', 3, 4], ['right', 5, 4]]) {
    assert.deepEqual(resolveGridStep(duel, 4, 4, movementDelta(action)), { x, y, blocked: null });
  }
  assert.equal(movementDelta('place_orb'), undefined);
  assert.equal(movementDelta(null), undefined);
  assert.deepEqual(resolveGridStep(duel, 1, 4, movementDelta('left')), { x: 0, y: 4, blocked: 'wall' });
  assert.deepEqual(resolveGridStep(duel, 13, 4, movementDelta('right')), { x: 14, y: 4, blocked: 'wall' });
  const canal = board(CANAL_ARENA);
  assert.deepEqual(resolveGridStep(canal, 13, 4, movementDelta('right')), { x: 14, y: 4, blocked: null });
  assert.deepEqual(resolveGridStep(canal, 21, 4, movementDelta('right')), { x: 22, y: 4, blocked: 'wall' });
});

test('closed gates and crates are walls; an orb alone stops a step without a wall collision', () => {
  const room = board();
  const right = movementDelta('right');
  room.orbs.set('3,2', { fuse: 10 });
  assert.deepEqual(resolveGridStep(room, 2, 2, right), { x: 3, y: 2, blocked: 'orb' });
  room.soft.add('3,2');
  assert.equal(resolveGridStep(room, 2, 2, right).blocked, 'wall');
  room.soft.clear();
  room.solid.add('3,2');
  assert.equal(resolveGridStep(room, 2, 2, right).blocked, 'wall');
  room.solid.clear();
  assert.equal(resolveGridStep(room, 2, 2, right).blocked, 'orb');
  room.orbs.clear();
  assert.equal(resolveGridStep(room, 2, 2, right).blocked, null);
});

function fixture() {
  const player = { id: 'p', x: 2, y: 2, team: 'blue', alive: true, bubbleTicks: 0,
    nextMoveTick: 0, activeOrbs: 0, maxOrbs: 1, range: 3, bombsPlaced: 0,
    socket: { readyState: 1, OPEN: 1 } };
  const room = { ...board(), tick: 0, mode: 'team', ruleSet: 'classic', itemMode: true,
    players: new Map([[player.id, player]]), items: new Map(), waves: [], dartEffects: [] };
  return { player, room };
}

test('reading/cooldown keep the press pending; blocked movement retires it without moving', () => {
  const { player, room } = fixture();
  player.nextMoveTick = 3;
  room.training = { status: 'ready' };
  room.solid.add('3,2');
  queueInput(player, 'right', undefined, 7);
  stepMatch(room);
  assert.equal(movementAck(player), 0);
  assert.equal(player.facing, undefined);
  room.training = null;
  stepMatch(room);
  assert.equal(movementAck(player), 0);
  assert.equal(player.facing, 'right');
  assert.equal(player.wallHits, undefined);
  stepMatch(room);
  assert.equal(movementAck(player), 7);
  assert.deepEqual([player.x, player.y, player.wallHits], [2, 2, 1]);
});

test('placing uses the origin, moving steps into a wave before collecting or rescuing', () => {
  const { player, room } = fixture();
  const ally = { id: 'ally', x: 4, y: 2, team: 'blue', alive: true, bubbleTicks: 5,
    socket: { readyState: 1, OPEN: 1 } };
  room.players.set(ally.id, ally);
  room.waves.push({ x: 3, y: 2, ttl: 4, ownerId: 'enemy' });
  room.items.set('3,2', { x: 3, y: 2, type: 'dart' });
  queueInput(player, 'place_orb');
  queueInput(player, 'right', undefined, 3);
  stepMatch(room);
  assert.equal(movementAck(player), 3);
  assert.equal(room.orbs.has('2,2'), true);
  assert.deepEqual([player.x, player.y, player.bubbleSourceId], [3, 2, 'enemy']);
  assert.equal(room.items.has('3,2'), true);
  assert.equal(ally.bubbleTicks, 4);
});
