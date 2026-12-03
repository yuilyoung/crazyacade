import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawWaterBlast } from '../public/water-blast.js';

test('isolated water blast gets a contained splash without changing its danger area', () => {
  function draw(level, ageMs, withNeighbour = false, highContrast = false) {
    const arcs = [], tiles = [];
    const ctx = new Proxy({
      arc: (x, y, radius) => arcs.push([x, y, radius]),
      roundRect: (...rectangle) => tiles.push(rectangle),
    }, { get: (target, key) => target[key] ?? (() => {}) });
    const waves = new Map([['0,0', { x: 0, y: 0, ageMs }]]);
    if (withNeighbour) waves.set('1,0', { x: 1, y: 0, ageMs });
    drawWaterBlast(ctx, waves, (x, y) => ({ x: 60 * x, y: -60 * y }), level, highContrast);
    return { tiles, drops: arcs.filter(arc => arc[2] === 2 && Math.abs(arc[1]) >= 10) };
  }

  for (const contrast of [false, true]) {
    const start = draw('full', 0, false, contrast);
    const later = draw('full', 120, false, contrast);
    const calm = draw('calm', 0, false, contrast);
    const minimal = draw('minimal', 120, false, contrast);
    assert.equal(start.drops.length, 4);
    assert.notDeepEqual(later.drops, start.drops);
    assert.equal(calm.drops.length, 4);
    assert.deepEqual(calm, draw('calm', 120, false, contrast));
    assert.deepEqual(minimal.drops, []);
    assert.deepEqual(start.tiles, minimal.tiles);
    assert.deepEqual(later.tiles, minimal.tiles);
    assert.deepEqual(calm.tiles, minimal.tiles);
    for (const [x, y, radius] of [...start.drops, ...later.drops, ...calm.drops]) {
      assert.ok(Math.abs(x) + radius <= 24 && Math.abs(y) + radius <= 24);
    }
    assert.deepEqual(draw('full', 80, true, contrast).drops, [], 'connected waves keep their existing tips');
  }
});
