import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBattleCamera, followProjection, portraitProjection } from '../public/battle-camera.js';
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

test('both portrait borders end on cell boundaries at either spawn and after a pan settles', () => {
  for (const [arena, width, availableHeight] of [[TEAM_ARENA,382,647], [LEGACY_ARENA,352,448], [CANAL_ARENA,317.5,355]]) {
    const tile = width / 9;
    for (const x of [1, 5, 7, arena.width - 2]) {
      for (const y of [1, Math.floor(arena.height / 2), arena.height - 2]) {
        const view = portraitProjection(arena, width, availableHeight, {x, y});
        const bounds = [-view.x, width - view.x, -view.y, view.frameHeight - view.y];
        for (const edge of bounds) assert.ok(Math.abs(edge / tile - Math.round(edge / tile)) < 1e-8);
        assert.ok(view.frameHeight <= availableHeight && view.frameHeight <= view.mapHeight);
        assert.ok(view.x <= 0 && view.y <= 0 && bounds[1] <= view.mapWidth + 1e-8 && bounds[3] <= view.mapHeight + 1e-8);
      }
    }
    const at = x => portraitProjection(arena, width, availableHeight, {x, y:5}).x;
    assert.ok(Math.abs(at(5.25) - at(5) + tile / 4) < 1e-8);
  }
});

test('the render bounds follow the same nine portrait columns as the camera at either edge', () => {
  const {camera, viewport, resize, snapshot, pose, portrait, slot} = fixture();
  portrait.matches = true;
  resize(362, 650, slot);
  const at = x => camera.update(snapshot, {...pose, x}, false);
  const left = at(1), right = at(snapshot.arena.width - 2);
  assert.equal(Math.abs(left.left), 0);
  assert.equal(left.right, 9);
  assert.deepEqual([right.left, right.right], [snapshot.arena.width - 9, snapshot.arena.width]);
  viewport.dataset.overview = 'true';
  assert.equal(at(1), undefined);
});

function fixture({slotWidth = 0, slotHeight = 0} = {}) {
  const styles = new Map(), writes = [];
  const frameStyles = new Map();
  let sizeReads = 0;
  const slot = {clientWidth:slotWidth, clientHeight:slotHeight};
  const viewport = {parentElement: slot, dataset: {}, get clientWidth() { sizeReads++; return 0; }, clientHeight:0,
    style: {setProperty: (name, value) => frameStyles.set(name, value), removeProperty: name => frameStyles.delete(name)}};
  const canvas = {
    parentElement: viewport,
    style: {
      setProperty(name, value) { styles.set(name, value); writes.push(name); },
      removeProperty(name) { styles.delete(name); }
    }
  };
  let resize;
  const touch = Object.assign(new EventTarget(), { matches: true });
  const portrait = {matches: false};
  const camera = createBattleCamera(canvas, {
    matchMedia: query => query.includes('orientation') ? portrait : touch, devicePixelRatio: 2,
    ResizeObserver: class {
      constructor(callback) { resize = (width, height, target = viewport) => callback([{target,contentRect:{width, height}}]); }
      observe(element) { assert.ok(element === viewport || element === slot); }
      disconnect() {}
    }
  });
  const snapshot = {arena: TEAM_ARENA, phase: 'playing'};
  const pose = {x:7.5, y:5.5, player:{alive:true}};
  return {camera, viewport, styles, writes, touch, resize, snapshot, pose, portrait, slot, frameStyles, sizeReads:()=>sizeReads};
}

test('a newly shown portrait battle gets its first projection before the observer delivers', () => {
  const f = fixture({slotWidth:384, slotHeight:649});
  f.portrait.matches = true;
  const first = f.camera.update(f.snapshot, f.pose, false);
  assert.equal(first.right - first.left, 9);
  assert.equal(parseFloat(f.styles.get('--camera-map-width')), 15 * (382 / 9));
  assert.equal(f.sizeReads(), 1);
  f.resize(362, 640, f.slot);
  f.camera.update(f.snapshot, {...f.pose, x:2}, false);
  assert.equal(parseFloat(f.styles.get('--camera-map-width')), 600);
  assert.equal(f.sizeReads(), 1);
});

test('portrait frame is sized from the available slot; rotating or entering overview clears its height', () => {
  const {camera, viewport, styles, resize, snapshot, pose, portrait, slot, frameStyles} = fixture();
  portrait.matches = true;
  resize(384, 649, slot);
  camera.update(snapshot, pose, false);
  assert.equal(parseFloat(frameStyles.get('--camera-portrait-height')), 13 * (382 / 9));
  resize(382, 551.765625);
  assert.equal(parseFloat(styles.get('--camera-map-width')), 15 * (382 / 9));
  portrait.matches = false;
  resize(596, 337);
  assert.equal(frameStyles.size, 0);
  portrait.matches = true;
  resize(384, 649, slot);
  viewport.dataset.overview = 'true';
  camera.update(snapshot, pose, false);
  assert.equal(frameStyles.size, 0);
  assert.equal(styles.size, 0);
});

test('only the canvas moves, stationary frames skip style writes, and rotating uses new viewport bounds', () => {
  const {camera, viewport, styles, writes, resize, snapshot, pose, sizeReads} = fixture();
  camera.update(snapshot, pose, false);
  resize(375, 440);
  assert.equal(viewport.dataset.camera, 'follow');
  assert.equal(writes.length, 4);
  camera.update(snapshot, pose, false);
  assert.equal(writes.length, 4);
  const prior = styles.get('--camera-map-width');
  resize(560, 305);
  assert.notEqual(styles.get('--camera-map-width'), prior);
  assert.equal(sizeReads(), 1);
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

test('mobile framing holds through the local defeat fade and yields to spectator or forced overview', () => {
  const {camera, viewport, styles, resize, snapshot, pose} = fixture();
  resize(550, 320);
  snapshot.matchId = 'A';
  pose.player.id = 'local';
  const dying = { ...pose, x: 1, y: 1, player: { id: 'local', alive: false }, death: .35, alpha: .39 };
  camera.update(snapshot, dying, false);
  assert.equal(viewport.dataset.camera, undefined, 'first snapshot is already a spectator');
  const bounds = camera.update(snapshot, pose, false), before = new Map(styles);
  assert.deepEqual(camera.update(snapshot, dying, false), bounds);
  assert.deepEqual(styles, before);
  assert.equal(viewport.dataset.camera, 'follow');
  camera.update(snapshot, {...dying, alpha:0}, false);
  assert.equal(viewport.dataset.camera, undefined);
  for (const [next, reduce, overview] of [[{...snapshot, phase:'finished'}, false, false],
    [{...snapshot, matchId:'B'}, false, false], [snapshot, true, false], [snapshot, false, true]]) {
    delete viewport.dataset.overview;
    camera.update(snapshot, pose, false);
    if (overview) viewport.dataset.overview = 'true';
    camera.update(next, dying, reduce);
    assert.equal(viewport.dataset.camera, undefined);
  }
});
