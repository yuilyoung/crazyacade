import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAP_IDS, createLayout } from '../public/map-catalog.js';
import { arenaForMode, arenaCenter, spawnPoints, tideGateGroups } from '../public/arena-geometry.js';
import { placeStartingPickups } from '../src/pickups.js';
import { setup, send, waitFor } from './fixtures/relay-server.mjs';

test('each map offers matched starting upgrades off the spawn lanes and relay route', () => {
  for (const mapId of MAP_IDS) for (const mode of ['duel', 'team']) {
    const arena = arenaForMode(mode, false, mapId);
    const { width, height } = arena;
    const items = new Map();
    const room = { ...createLayout(mapId, mode), mapId, mode, arena, itemMode: true, items };
    placeStartingPickups(room);
    const label = mapId + '/' + mode;
    const team = mode === 'team';
    assert.equal(items.size, team ? 8 : 4, label);
    for (const type of ['orb', 'wave']) {
      assert.equal([...items.values()].filter(item => item.type === type).length, items.size / 2, label);
    }
    const gates = mapId === 'harbor' ? tideGateGroups(room).flatMap(gate => gate.cells) : [];
    const spawns = spawnPoints(room);
    for (const [cell, { x, y, type }] of items) {
      const mirrorY = team ? y : height - 1 - y;
      assert.equal(items.get(`${width - 1 - x},${mirrorY}`)?.type, type, label);
      assert.equal(cell, `${x},${y}`);
      assert.ok(!room.solid.has(cell) && !room.soft.has(cell) && !gates.includes(cell), label + ' ' + cell);
      assert.notEqual(y, arenaCenter(room).y);
      assert.notEqual(x, arenaCenter(room).x);
      for (const [sx, sy] of team ? spawns : [spawns[0], spawns.at(-1)]) {
        assert.ok(x !== sx && y !== sy && Math.abs(sx - x) + Math.abs(sy - y) >= 3, label);
      }
    }
  }
});

test('the starting board respects item settings and scripted play even with bots', async t => {
  const { join } = await setup(t);
  for (const options of [{}, {itemMode: false}, {training: true}, {training: true, trainingMode: 'harmony'}, {dailyCourse: true}]) {
    const client = await join({practice: true, ...options});
    const start = client.messages.find(m => m.type === 'state' && m.phase === 'playing' && m.tick === 0);
    assert.equal(start.items.length, options.itemMode === false || options.training || options.dailyCourse ? 0 : 8);
  }
});

test('duel players see the same upgrades at kickoff and a collected one stays gone', async t => {
  const { join } = await setup(t, {}, { tickMs: 20 });
  const first = await join({ mode: 'duel', roomId: 'floor-items', mapId: 'festival' });
  assert.deepEqual(first.state.items, []);
  const second = await join({ mode: 'duel', roomId: 'floor-items' });
  await waitFor(() => first.state.phase === 'playing');
  assert.equal(first.state.items.length, 4);
  assert.deepEqual(first.state.items, second.state.items);
  const me = () => first.state.players.find(p => p.id === first.playerId);
  const move = async (action, x, y) => {
    send(first, 'input', {action});
    await waitFor(() => me().x === x && me().y === y);
  };
  await move('up', 1, 2);
  await move('up', 1, 3);
  for (let x = 2; x <= 5; x++) await move('right', x, 3);
  await move('left', 4, 3);
  await move('right', 5, 3);
  assert.equal(me().maxOrbs, 2);
  assert.equal(me().itemsCollected, 1);
  assert.equal(me().score, 10);
  await waitFor(() => second.state.items.length === 3);
  assert.deepEqual(first.state.items, second.state.items);
});
