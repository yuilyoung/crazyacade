import { LEGACY_ARENA, CANAL_ARENA } from '../public/arena-geometry.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decideBotInput } from '../src/bots.js';
import { createLayout } from '../src/catalog.js';

const deltas = { up: [0, 1], down: [0, -1], left: [-1, 0], right: [1, 0] };
const cell = (x, y) => `${x},${y}`;
function fixture(overrides = {}) {
  const player = { id: 'bot', slot: 0, team: 'blue', x: 1, y: 1, alive: true,
    bubbleTicks: 0, range: 3, maxOrbs: 1, activeOrbs: 0, darts: 0, facing: 'right', nextMoveTick: 0 };
  const room = { tick: 0, mode: 'team', itemMode: true, players: new Map([[player.id, player]]),
    solid: new Set(), soft: new Set(), orbs: new Map(), waves: [], items: new Map(), ...overrides };
  return { room, player };
}
function addPlayer(room, properties) {
  const target = { id: 'target', alive: true, bubbleTicks: 0, team: 'pink', ...properties };
  room.players.set(target.id, target);
  return target;
}
function nextCell(player, action) {
  const [dx, dy] = deltas[action.move] ?? [0, 0];
  return cell(player.x + dx, player.y + dy);
}

test('takes the open route around a wall toward a pickup', () => {
  const { room, player } = fixture({ solid: new Set(['2,1']), items: new Map([['3,1', { x: 3, y: 1, type: 'orb' }]]) });
  assert.equal(decideBotInput(room, player).move, 'up');
});

test('on the large canal a nearby pickup does not trigger a full rescue search without trapped allies', () => {
  const { room, player } = fixture({ arena: CANAL_ARENA, ...createLayout('canal', 'team'),
    items: new Map([['1,2', { x: 1, y: 2, type: 'orb' }]]) });
  addPlayer(room, { x: 1, y: 4, team: 'blue' });
  let probes = 0;
  const has = room.solid.has.bind(room.solid);
  room.solid.has = cell => { probes++; return has(cell); };
  assert.equal(decideBotInput(room, player).move, 'up');
  assert.ok(probes < CANAL_ARENA.width, `unexpected full-board scan: ${probes} wall checks`);
});

test('leaves the future cross lane of a live orb', () => {
  const { room, player } = fixture({ orbs: new Map([['3,1', { x: 3, y: 1, range: 3, fuse: 15 }]]) });
  assert.equal(decideBotInput(room, player).move, 'up');
  assert.equal(decideBotInput(room, player).placeOrb, undefined);
});

test('avoids active waves even when a pickup is on the wave', () => {
  const { room, player } = fixture({ waves: [{ x: 1, y: 2, ttl: 4 }], items: new Map([['1,2', { x: 1, y: 2, type: 'pin' }]]) });
  assert.equal(decideBotInput(room, player).move, 'right');
});

test('does not enter a future bomb lane to collect an item', () => {
  const { room, player } = fixture({ orbs: new Map([['3,1', { x: 3, y: 1, range: 3, fuse: 15 }]]), items: new Map([['1,1', { x: 1, y: 1, type: 'dart' }]]) });
  player.y = 2;
  assert.notEqual(decideBotInput(room, player).move, 'down');
  assert.notEqual(nextCell(player, decideBotInput(room, player)), '3,2');
});

test('accounts for a chained orb removing a soft shield before the outer blast continues', () => {
  const { room, player } = fixture({ soft: new Set(['1,3']),
    orbs: new Map([
      ['1,1', { x: 1, y: 1, range: 5, fuse: 1 }],
      ['1,2', { x: 1, y: 2, range: 5, fuse: 15 }]
    ]), items: new Map([['1,5', { x: 1, y: 5, type: 'pin' }]]) });
  player.y = 4;
  assert.equal(decideBotInput(room, player).move, 'right');
});

for (const barrier of ['solid', 'soft']) {
  test(`${barrier} blocks shield the cells behind them from a future blast`, () => {
    const { room, player } = fixture({ [barrier]: new Set(['1,2']), orbs: new Map([['1,1', { x: 1, y: 1, range: 5, fuse: 4 }]]), items: new Map([['2,3', { x: 2, y: 3, type: 'pin' }]]) });
    player.y = 3;
    assert.equal(decideBotInput(room, player).move, 'right');
  });
}

test('places a useful bomb only with an escape route and starts that escape immediately', () => {
  const { room, player } = fixture({ soft: new Set(['4,3']) });
  player.x = 3; player.y = 3;
  const action = decideBotInput(room, player);
  assert.equal(action.placeOrb, true);
  assert.ok(action.move);
  room.orbs.set('3,3', { x: 3, y: 3, range: 3, fuse: 20, ownerId: player.id });
  let escaped = false;
  for (let step = 0; step < 6; step++) {
    const decision = step === 0 ? action : decideBotInput(room, player);
    if (decision.move) {
      const [dx, dy] = deltas[decision.move];
      player.x += dx; player.y += dy;
    }
    if (player.x !== 3 && player.y !== 3) { escaped = true; break; }
    room.tick += 3;
    room.orbs.get('3,3').fuse -= 3;
  }
  assert.equal(escaped, true, 'bot must reach a cell outside its own blast before detonation');
});

test('refuses a bomb in a dead end even when a soft block is in range', () => {
  const { room, player } = fixture({ solid: new Set(['1,2', '2,2']), soft: new Set(['3,1']) });
  assert.equal(decideBotInput(room, player).placeOrb, undefined);
});

test('returns no actions when completely trapped, dead, or bubbled', () => {
  const { room, player } = fixture({ solid: new Set(['1,2', '2,1']) });
  assert.deepEqual(decideBotInput(room, player), {});
  room.solid.clear(); player.alive = false;
  assert.deepEqual(decideBotInput(room, player), {});
  player.alive = true; player.bubbleTicks = 9;
  assert.deepEqual(decideBotInput(room, player), {});
});

test('prioritizes a reachable bubbled ally over a nearby pickup', () => {
  const { room, player } = fixture({ items: new Map([['1,2', { x: 1, y: 2, type: 'orb' }]]) });
  addPlayer(room, { x: 4, y: 1, team: 'blue', bubbleTicks: 15 });
  assert.equal(decideBotInput(room, player).move, 'right');
  assert.equal(decideBotInput(room, player).placeOrb, undefined);
});

test('uses a clear dart shot to rescue a bubbled ally', () => {
  const { room, player } = fixture(); player.darts = 1;
  addPlayer(room, { x: 5, y: 1, team: 'blue', bubbleTicks: 15 });
  assert.equal(decideBotInput(room, player).useDart, true);
});

test('item mode off disables dart use and ignores stale pickups', () => {
  const { room, player } = fixture({ itemMode: false, items: new Map([['1,2', { x: 1, y: 2, type: 'orb' }]]) });
  player.darts = 2;
  addPlayer(room, { x: 6, y: 1, team: 'pink', bubbleTicks: 12 });
  const action = decideBotInput(room, player);
  assert.equal(action.useDart, undefined);
  assert.equal(action.move, 'right');
});

test('does not mutate room collections or player combat state', () => {
  const { room, player } = fixture({ soft: new Set(['4,3']) }); player.x = 3; player.y = 3;
  const before = structuredClone(room);
  assert.deepEqual(decideBotInput(room, player), decideBotInput(room, player));
  assert.deepEqual(room, before);
});

test('all catalog maps and item modes produce legal one-cell decisions', () => {
  for (const map of ['garden', 'lagoon', 'candy']) for (const itemMode of [false, true]) {
    const { room, player } = fixture({ ...createLayout(map, 'team', { arena: LEGACY_ARENA }), itemMode });
    addPlayer(room, { x: 11, y: 1 });
    let moves = 0;
    for (let tick = 0; tick < 60; tick += 3) {
      room.tick = tick;
      const action = decideBotInput(room, player);
      if (!action.move) continue;
      const destination = nextCell(player, action);
      const [x, y] = destination.split(',').map(Number);
      assert.ok(x > 0 && x < 12 && y > 0 && y < 10);
      assert.equal(room.solid.has(destination) || room.soft.has(destination) || room.orbs.has(destination), false);
      player.x = x; player.y = y; moves++;
    }
    assert.ok(moves > 0, `${map} itemMode=${itemMode} must permit movement`);
  }
});

test('Relay seeks a free star before collecting an unrelated pickup', () => {
  const { room, player } = fixture({ ruleSet: 'relay',
    relay: { star: { x: 5, y: 1 }, carrierId: null },
    items: new Map([['1,2', { x: 1, y: 2, type: 'pin' }]]) });
  assert.equal(decideBotInput(room, player).move, 'right');
});

for (const [team, expectedMove] of [['blue', 'left'], ['pink', 'right']]) {
  test(`a ${team} Relay carrier heads home before pickups or combat`, () => {
    const { room, player } = fixture({ ruleSet: 'relay', relay: { star: null, carrierId: 'bot' },
      items: new Map([['6,6', { x: 6, y: 6, type: 'pin' }]]) });
    Object.assign(player, { x: 6, y: 5, team });
    assert.deepEqual(decideBotInput(room, player), { move: expectedMove });
    player.x = team === 'blue' ? 1 : 11;
    assert.deepEqual(decideBotInput(room, player), {}, 'stay at home until the server scores delivery');
  });
}

test('Relay intercepts an opposing carrier before collecting an unrelated pickup', () => {
  const { room, player } = fixture({ ruleSet: 'relay', relay: { star: null, carrierId: 'target' },
    items: new Map([['1,2', { x: 1, y: 2, type: 'pin' }]]) });
  addPlayer(room, { x: 7, y: 1 });
  assert.equal(decideBotInput(room, player).move, 'right');
});

test('Relay threatens a carrier in blast range with a bomb and immediately escapes', () => {
  const { room, player } = fixture({ ruleSet: 'relay', relay: { star: null, carrierId: 'target' },
    items: new Map([['3,4', { x: 3, y: 4, type: 'pin' }]]) });
  Object.assign(player, { x: 3, y: 3 });
  addPlayer(room, { x: 5, y: 3 });
  const action = decideBotInput(room, player);
  assert.equal(action.placeOrb, true);
  assert.ok(action.move, 'placing an intercepting bomb must start a safe escape');
});

test('Relay waits on the star until authoritative pickup and keeps ordinary Classic priorities', () => {
  const { room, player } = fixture({ ruleSet: 'relay', relay: { star: { x: 1, y: 1 }, carrierId: null },
    items: new Map([['1,2', { x: 1, y: 2, type: 'pin' }]]) });
  assert.deepEqual(decideBotInput(room, player), {});
  room.ruleSet = 'classic';
  assert.equal(decideBotInput(room, player).move, 'up');
});

test('Relay hazard escape and ally rescue take priority over star collection', () => {
  const { room, player } = fixture({ ruleSet: 'relay', relay: { star: { x: 5, y: 1 }, carrierId: null },
    orbs: new Map([['3,1', { x: 3, y: 1, range: 3, fuse: 15 }]]) });
  assert.equal(decideBotInput(room, player).move, 'up');
  room.orbs.clear();
  addPlayer(room, { x: 1, y: 5, team: 'blue', bubbleTicks: 15 });
  assert.equal(decideBotInput(room, player).move, 'up');
});

test('AI partner: the same board yields escort, lane interception or ordinary pickup by role', () => {
  const { room, player } = fixture({ tick: 3, items: new Map([['6,4', { x: 6, y: 4, type: 'pin' }]]) });
  Object.assign(player, { x: 6, y: 3 });
  const human = addPlayer(room, { id: 'human', x: 2, y: 3, team: 'blue' });
  addPlayer(room, { x: 10, y: 3 });
  room.aiPartner = { style: 'rescue', playerId: player.id };
  assert.equal(decideBotInput(room, player).move, 'left');
  room.aiPartner.style = 'block';
  assert.equal(decideBotInput(room, player).move, 'right');
  room.aiPartner.playerId = 'another';
  assert.equal(decideBotInput(room, player).move, 'up');
  room.aiPartner.playerId = player.id;
  human.bubbleTicks = 14;
  for (const style of ['rescue', 'block']) {
    room.aiPartner.style = style;
    assert.equal(decideBotInput(room, player).move, 'left');
    room.waves = [{ x: 5, y: 3, ttl: 4 }];
    assert.notEqual(decideBotInput(room, player).move, 'left');
    room.waves = [];
  }
});

test('AI partner: a useful lane placement needs both an escape and a clear teammate', () => {
  const { room, player } = fixture({ aiPartner: { style: 'block', playerId: 'bot' } });
  Object.assign(player, { x: 4, y: 4 });
  const human = addPlayer(room, { id: 'human', x: 4, y: 2, team: 'blue' });
  addPlayer(room, { x: 6, y: 4 });
  assert.equal(decideBotInput(room, player).placeOrb, undefined);
  human.x = 3;
  const decision = decideBotInput(room, player);
  assert.ok(decision.move && decision.placeOrb);
  room.solid = new Set(['4,5', '4,3', '3,4', '5,3', '5,5', '6,3', '6,5', '7,4']);
  assert.equal(decideBotInput(room, player).placeOrb, undefined);
});

test('AI partner: a nearby guard waits through a blast instead of blocking the rescue lane', () => {
  const { room, player } = fixture({ aiPartner: { style: 'rescue', playerId: 'bot' }, soft: new Set(['2,4']) });
  Object.assign(player, { x: 2, y: 2 });
  const human = addPlayer(room, { x: 1, y: 1, team: 'blue' });
  room.orbs.set('1,1', { x: 1, y: 1, range: 3, fuse: 1 });
  assert.deepEqual(decideBotInput(room, player), {});
  room.orbs.clear();
  room.waves = [{ x: 1, y: 2, ttl: 2 }, { x: 2, y: 1, ttl: 2 }];
  assert.equal(decideBotInput(room, player).placeOrb, true);
  human.bubbleTicks = 19;
  assert.deepEqual(decideBotInput(room, player), {});
  room.tick += 3;
  room.waves = [];
  assert.ok(['left', 'down'].includes(decideBotInput(room, player).move));
});
