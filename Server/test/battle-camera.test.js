import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBattleCamera, followProjection, portraitProjection } from '../public/battle-camera.js';
import { CANAL_ARENA, TEAM_ARENA, DUEL_ARENA, LEGACY_ARENA } from '../public/arena-geometry.js';

test('touch viewports fill with square tiles and show the approach on both axes', () => {
  for (const [arena, width, height, portrait] of [
    [TEAM_ARENA, 388, 502, true], [LEGACY_ARENA, 370, 405, true],
    [CANAL_ARENA, 382, 565, true],
    [TEAM_ARENA, 495, 330, false], [CANAL_ARENA, 570, 308, false]
  ]) {
    const view = (portrait ? portraitProjection : followProjection)(arena, width, height, {x:6, y:5}, 2);
    const tile = view.mapWidth / arena.width;
    assert.ok(Math.abs(tile - view.mapHeight / arena.height) < 1e-8);
    assert.ok(view.mapWidth >= view.frameWidth - 1e-8 && view.mapHeight >= view.frameHeight - 1e-8);
    const cells = portrait ? width / tile : view.frameHeight / tile;
    assert.ok(cells >= 8.5 && cells <= 11.25, `visible cells: ${cells}`);
    assert.ok(tile > Math.min(width / arena.width, height / arena.height));
  }
});

test('fractional local movement pans in the same frame, Y follows game coordinates, and edges stop exactly', () => {
  const arena = CANAL_ARENA, width = 365, height = 341, dpr = 2;
  const at = (x, y) => followProjection(arena, width, height, { x, y }, dpr);
  const x = (arena.width - 1) / 2, y = (arena.height - 1) / 2;
  const center = at(x, y), moved = at(x + .25, y + .25);
  const delta = center.mapWidth / arena.width / 4;
  assert.ok(Math.abs(moved.x - center.x + delta) <= 1 / dpr);
  assert.ok(Math.abs(moved.y - center.y - delta) <= 1 / dpr);
  assert.equal(moved.x * dpr, Math.round(moved.x * dpr));
  const topLeft = at(0, arena.height - 1), bottomRight = at(arena.width - 1, 0);
  assert.deepEqual([topLeft.x, topLeft.y], [0, 0]);
  assert.deepEqual([bottomRight.x, bottomRight.y], [center.frameWidth - center.mapWidth, center.frameHeight - center.mapHeight]);
});

test('landscape framing leaves whole cells at rest and shows both 4v4 spawn columns on 844×390', () => {
  for (const arena of [DUEL_ARENA, TEAM_ARENA, CANAL_ARENA]) {
    for (const [width, height, dpr] of [[612,337,1], [612,337,3], [435,322,2], [336,267,2.625]]) {
      for (const {x,y} of [{x:1,y:1}, {x:arena.width-2,y:arena.height-2}, {x:7,y:6}]) {
        const view = followProjection(arena, width, height, {x,y}, dpr);
        const tile = view.mapWidth / arena.width;
        assert.ok(view.frameHeight <= height && view.frameWidth <= width);
        assert.ok(view.frameWidth * view.frameHeight >= width * height * .86);
        const left = -view.x / tile, right = left + view.frameWidth / tile;
        const top = -view.y / tile, bottom = top + view.frameHeight / tile;
        for (const edge of [left,right,top,bottom]) assert.ok(Math.abs(edge - Math.round(edge)) < 1e-8);
        if (x===1) assert.ok(Math.abs(left)<1e-8 && Math.abs(bottom-arena.height)<1e-8);
        if (x===arena.width-2) assert.ok(Math.abs(right-arena.width)<1e-8 && Math.abs(top)<1e-8);
        if (arena===TEAM_ARENA && width===612) {
          assert.ok(tile >= 32);
          assert.ok(Math.abs(right-left-19)<1e-8);
        }
      }
    }
  }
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
  const slot = {get clientWidth() { sizeReads++; return slotWidth; }, clientHeight:slotHeight};
  const viewport = {parentElement: slot, dataset: {},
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
      constructor(callback) { resize = (width, height, target = slot) => callback([{target,contentRect:{width, height}}]); }
      observe(element) { assert.equal(element, slot); }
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
  assert.equal(parseFloat(f.styles.get('--camera-map-width')), TEAM_ARENA.width * (382 / 9));
  assert.equal(f.sizeReads(), 1);
  f.resize(362, 640, f.slot);
  f.camera.update(f.snapshot, {...f.pose, x:2}, false);
  assert.equal(parseFloat(f.styles.get('--camera-map-width')), TEAM_ARENA.width * 40);
  assert.equal(f.sizeReads(), 1);
});

test('rotating recomputes frame size from the slot and overview clears both dimensions', () => {
  const {camera, viewport, styles, resize, snapshot, pose, portrait, slot, frameStyles} = fixture();
  portrait.matches = true;
  resize(384, 649, slot);
  camera.update(snapshot, pose, false);
  const fullHeight = TEAM_ARENA.height * (382 / 9);
  assert.equal(parseFloat(frameStyles.get('--camera-frame-height')), fullHeight);
  assert.equal(parseFloat(frameStyles.get('--camera-frame-width')), 382);
  assert.equal(parseFloat(styles.get('--camera-map-width')), TEAM_ARENA.width * (382 / 9));
  portrait.matches = false;
  resize(596, 337);
  assert.ok(parseFloat(frameStyles.get('--camera-frame-height')) <= 335);
  assert.ok(parseFloat(frameStyles.get('--camera-frame-width')) > 382);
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
