import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBattleCamera, followProjection } from '../public/battle-camera.js';
import { CANAL_ARENA, TEAM_ARENA, LEGACY_ARENA } from '../public/arena-geometry.js';

test('touch viewports fill with square tiles and show the approach on both axes', () => {
  for (const [arena, width, height, portrait] of [
    [TEAM_ARENA, 388, 502, true], [LEGACY_ARENA, 370, 405, true],
    [CANAL_ARENA, 382, 565, true],
    [TEAM_ARENA, 495, 330, false], [CANAL_ARENA, 570, 308, false]
  ]) {
    const view = followProjection(arena, width, height, {x:6, y:5}, 2);
    const tile = view.mapWidth / arena.width;
    assert.equal(tile, view.mapHeight / arena.height);
    assert.ok(view.mapWidth >= width && view.mapHeight >= height);
    const cells = portrait ? width / tile : height / tile;
    assert.ok(cells >= 8.5 && cells <= 11.25, `visible cells: ${cells}`);
    assert.ok(tile > Math.min(width / arena.width, height / arena.height));
  }
});

test('fractional local movement pans in the same frame, Y follows game coordinates, and edges stop exactly', () => {
  const arena = CANAL_ARENA, width = 365, height = 341, dpr = 2;
  const at = (x, y) => followProjection(arena, width, height, { x, y }, dpr);
  const center = at(10, 6), moved = at(10.25, 6.25);
  const delta = center.mapWidth / arena.width / 4;
  assert.ok(Math.abs(moved.x - center.x + delta) <= 1 / dpr);
  assert.ok(Math.abs(moved.y - center.y - delta) <= 1 / dpr);
  assert.equal(moved.x * dpr, Math.round(moved.x * dpr));
  assert.deepEqual([at(0, 12).x, at(0, 12).y], [0, 0]);
  assert.deepEqual([at(20, 0).x, at(20, 0).y], [width - center.mapWidth, height - center.mapHeight]);
});

function fixture() {
  const styles = new Map(), writes = [];
  const viewport = {dataset: {}, get clientWidth() { throw Error('per-frame viewport read'); }};
  const canvas = {
    parentElement: viewport,
    style: {
      setProperty(name, value) { styles.set(name, value); writes.push(name); },
      removeProperty(name) { styles.delete(name); }
    }
  };
  let resize;
  const touch = Object.assign(new EventTarget(), { matches: true });
  const camera = createBattleCamera(canvas, {
    matchMedia: () => touch, devicePixelRatio: 2,
    ResizeObserver: class {
      constructor(callback) { resize = (width, height) => callback([{contentRect:{width, height}}]); }
      observe(element) { assert.equal(element, viewport); }
      disconnect() {}
    }
  });
  const snapshot = {arena: TEAM_ARENA, phase: 'playing'};
  const pose = {x:7.5, y:5.5, player:{alive:true}};
  return {camera, viewport, styles, writes, touch, resize, snapshot, pose};
}

test('only the canvas moves, stationary frames skip style writes, and rotating uses new viewport bounds', () => {
  const {camera, viewport, styles, writes, resize, snapshot, pose} = fixture();
  camera.update(snapshot, pose, false);
  resize(375, 440);
  assert.equal(viewport.dataset.camera, 'follow');
  assert.equal(writes.length, 4);
  camera.update(snapshot, pose, false);
  assert.equal(writes.length, 4);
  const prior = styles.get('--camera-map-width');
  resize(560, 305);
  assert.notEqual(styles.get('--camera-map-width'), prior);
});

test('overview preference, reduced motion, spectators, tutorials, daily courses and desktop restore full map', () => {
  const {camera, viewport, styles, touch, resize, snapshot, pose} = fixture();
  resize(375, 440);
  function checkOverview(change, check) {
    camera.update(snapshot, pose, false);
    assert.equal(viewport.dataset.camera, 'follow');
    change();
    assert.equal(viewport.dataset.camera, undefined);
    assert.equal(styles.size, 0);
    check?.();
  }
  checkOverview(() => {
    viewport.dataset.overview = 'true';
    camera.update(snapshot, pose, false);
  }, () => { delete viewport.dataset.overview; });
  checkOverview(() => camera.update(snapshot, pose, true));
  checkOverview(() => camera.update(snapshot, {...pose, player:{alive:false}}, false));
  checkOverview(() => camera.update(snapshot, undefined, false));
  checkOverview(() => camera.update({...snapshot, training:{}}, pose, false));
  checkOverview(() => camera.update({...snapshot, dailyCourse:true}, pose, false));
  checkOverview(() => camera.update({...snapshot, phase:'finished'}, pose, false));
  checkOverview(() => touch.dispatchEvent(Object.assign(new Event('change'), {matches:false})));
  camera.update(snapshot, pose, false);
  assert.equal(viewport.dataset.camera, undefined);
  camera.destroy();
});
