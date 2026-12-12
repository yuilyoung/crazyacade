import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as catalog from '../public/map-catalog.js';
import { readFile } from 'node:fs/promises';
import { arenaForMode } from '../public/arena-geometry.js';

test('map previews share unique arena palettes and useful landmark descriptions', () => {
  assert.equal(typeof catalog.mapTheme, 'function');
  const floors = new Set();
  for (const map of catalog.MAPS) {
    const theme = catalog.mapTheme(map.id); floors.add(theme.floor);
    assert.ok(Object.isFrozen(theme)); assert.ok(theme.landmark && theme.strategy);
    assert.notEqual(theme.wall, theme.floor);
  }
  assert.equal(floors.size,catalog.MAPS.length);
  assert.equal(catalog.mapTheme('invalid'),catalog.mapTheme('garden'));
});

test('every map has distinct team and duel WebP snapshots with the correct board geometry', async () => {
  const images = new Set();
  for (const map of catalog.MAPS) for (const mode of ['duel', 'team']) {
    const {width, height, src} = catalog.mapSnapshot(map.id, mode);
    assert.deepEqual({width,height}, arenaForMode(mode, false, map.id));
    assert.equal(src, `/assets/map-previews/${map.id}${mode==='team' ? '' : '-duel'}.webp`);
    const data = await readFile(new URL('../public' + src, import.meta.url));
    assert.equal(data.toString('ascii', 8, 12), 'WEBP');
    // Chromium's extended WebP header stores width and height minus one.
    assert.equal(data.toString('ascii', 12, 16), 'VP8X');
    assert.equal(data.readUIntLE(24, 3) + 1, width * 32, src);
    assert.equal(data.readUIntLE(27, 3) + 1, height * 32, src);
    images.add(data.toString('base64'));
  }
  assert.equal(images.size, 2 * catalog.MAPS.length);
});
