import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ORB_SKINS} from '../public/cosmetics.js';
import {drawArenaEffects} from '../public/arena-effects.js';
import {drawWaterBlast, hasBurstTheme, themeAtlasReady} from '../public/water-blast.js';

const water = {width:1700, height:1200};
const themes = {width:1632, height:1428};
const skins = ORB_SKINS.map(skin => skin.id).filter(skin => skin !== 'bubble');
const point = (x, y) => ({x:30 + x * 60, y:330 - y * 60});
const waveMap = cells => new Map(cells.map(w => [`${w.x},${w.y}`, w]));

function canvasProbe() {
  const images = [], strokes = [];
  const ctx = new Proxy({
    drawImage(...args) { images.push(args); },
    stroke() { strokes.push(this.strokeStyle); }
  }, {get(target, key) { return target[key] ?? (() => {}); }});
  return {ctx, images, strokes};
}

function drawWaves(cells, level = 'full', contrast = false, atlas = water, sheet = themes) {
  const probe = canvasProbe();
  drawWaterBlast(probe.ctx, waveMap(cells), point, level, contrast, atlas, sheet);
  return {...probe, stamps:probe.images.filter(call => call[0] === themes)};
}

test('every nondefault skin has six animated parts, with the shipped WebP matching the renderer', () => {
  const file = readFileSync(new URL('../public/assets/effects/orb-bursts.webp', import.meta.url));
  assert.equal(file.toString('ascii', 8,16), 'WEBPVP8X');
  assert.deepEqual({width:file.readUIntLE(24,3)+1, height:file.readUIntLE(27,3)+1}, themes);
  assert.ok(themeAtlasReady(themes));
  assert.equal(themeAtlasReady({...themes, complete:false}), false);
  assert.equal(themeAtlasReady(water), false);
  const rows = new Set();
  for (const orbSkinId of skins) {
    assert.ok(hasBurstTheme(orbSkinId), orbSkinId);
    const frames = new Set();
    for (let i = 0; i < 12; i++) {
      const {images:[stamp,...extra]} = drawWaves([{x:2, y:2, ageMs:26*i, orbSkinId, origin:true}]);
      assert.deepEqual(extra, [], 'no underlying water');
      assert.equal(stamp[0], themes);
      assert.deepEqual(stamp.slice(3), [64,64,120,180,60,60]);
      frames.add(stamp[1]);
      rows.add(stamp[2]);
    }
    assert.equal(frames.size, 12);
  }
  assert.equal(rows.size, skins.length);
  for (const skin of [undefined, 'bubble', 'retired', 'constructor']) assert.equal(hasBurstTheme(skin), false);
});

test('a blast uses a core, alternating flowing sections and a closing fan instead of water', () => {
  const cells = [
    {x:2,y:2,origin:true}, {x:3,y:2}, {x:4,y:2}, {x:5,y:2},
    {x:6,y:2,orbSkinId:'duck',origin:true}, {x:1,y:2,orbSkinId:'bubble'}, {x:8,y:8,orbSkinId:'retired'}
  ].map(w => ({orbSkinId:'star',ageMs:72,...w}));
  const {images, stamps} = drawWaves(cells);
  assert.equal(images.length, cells.length, 'one blit per cell');
  assert.equal(images.filter(call => call[0] === water).length, 2);
  assert.deepEqual(stamps.map(call => call[2]), [2,70,70,138,206]);
  assert.notEqual(stamps[1][1],stamps[2][1]);
  const plain = cells.map(c => ({...c,orbSkinId:'bubble'}));
  assert.deepEqual(drawWaves(plain).images, drawWaves(cells,'full',false,water,null).images);
  assert.deepEqual(drawWaves([]).images, []);
});

test('calm, minimal and high contrast are stationary, including while the base atlas loads', () => {
  const cells = [2,3].map(x => ({x,y:2,orbSkinId:'camera'}));
  for (const [level, contrast] of [['full',false],['calm',false],['minimal',false],['full',true],['minimal',true]]) {
    const at = ageMs => drawWaves(cells.map(w => ({...w,ageMs})), level, contrast, null);
    const start = at(0), middle = at(72), end = at(270);
    assert.equal(start.stamps.length, 2);
    if (level === 'full' && !contrast) {
      assert.notDeepEqual(start.stamps, middle.stamps);
      assert.notDeepEqual(middle.stamps, end.stamps);
    } else {
      assert.deepEqual(start.stamps, middle.stamps);
      assert.deepEqual(start.stamps, end.stamps);
    }
    if (contrast) {
      assert.ok(start.strokes.includes('#00436b'), 'accessible hatching and outline survive');
      assert.ok(start.stamps[0][7] < 60);
    }
  }
});

test('a themed pressure front travels along its own confirmed arm and stops at mixed or absent cells', () => {
  const waves = waveMap([
    {x:2,y:2,orbSkinId:'star',origin:true}, {x:3,y:2,orbSkinId:'star'},
    {x:4,y:2,orbSkinId:'duck',origin:true}, {x:5,y:2,orbSkinId:'star'}, {x:2,y:4,orbSkinId:'star'}
  ]);
  const center = point(2,2), tip = point(3,2);
  function draw(ageMs, providedWaves = waves, level = 'full', highContrast = false) {
    const probe = canvasProbe();
    drawArenaEffects(probe.ctx, [{kind:'explode',x:2,y:2,range:5,ageMs,progress:ageMs/450,orbSkinId:'star'}],
      {point,burstAtlas:water,themeAtlas:themes,waves:providedWaves,level,highContrast});
    return probe.images;
  }
  const positions = [];
  for (const ageMs of [10,40,70,100]) {
    const [stamp,...other] = draw(ageMs);
    assert.deepEqual(other, [], 'only the eligible arm receives a front');
    assert.equal(stamp[0], themes);
    const [left, top, width, height] = stamp.slice(5);
    positions.push(left + width / 2);
    assert.equal(top + height / 2, center.y);
    assert.ok(left >= center.x - 30 && left + width <= tip.x + 30);
  }
  assert.ok(positions.every((x,i) => !i || x > positions[i-1]), 'the stars actually move outward');
  assert.deepEqual(draw(135), []);
  assert.deepEqual(draw(40, new Map()), [], 'no skin event lingers over safe floor');
  for (const [level,contrast] of [['calm',false],['minimal',false],['full',true]]) {
    assert.deepEqual(draw(40,waves,level,contrast), [], 'still settings never launch a travelling particle');
  }
});

test('camera clipping skips offscreen paint while preserving arm connections across its border', () => {
  const waves = waveMap([1,2,3].map(x => ({x,y:2,ageMs:72,orbSkinId:'star'})));
  for (const [level, contrast] of [['full',false],['full',true],['minimal',false]]) {
    const probe = canvasProbe(), projected = [];
    drawWaterBlast(probe.ctx, waves, (x,y) => { projected.push([x,y]); return point(x,y); },
      level, contrast, water, themes, x => x === 2);
    assert.deepEqual(projected, [[2,2]]);
    if (!contrast) assert.equal(probe.images[0][2], 70, 'left and right neighbours remain connected');
    assert.equal(probe.images.filter(call => call[0] === themes).length, 1);
  }
});

test('a visible pressure front survives an offscreen origin without stamping its offscreen crown', () => {
  const waves = waveMap([0,1,2,3].map(x => ({x,y:2,orbSkinId:'saturn'})));
  const effects = [{kind:'explode',x:0,y:2,range:3,ageMs:92,progress:.2,orbSkinId:'saturn'}];
  const probe = canvasProbe();
  drawArenaEffects(probe.ctx, effects, {point,burstAtlas:water,themeAtlas:themes,waves,visible:x => x >= 2});
  assert.equal(probe.images.length, 1);
  assert.equal(probe.images[0][0], themes);
  const crestCenter = probe.images[0][5] + probe.images[0][7] / 2;
  assert.ok(crestCenter > point(2,2).x && crestCenter < point(3,2).x + 30);
  probe.images.length = 0;
  drawArenaEffects(probe.ctx, effects, {point,burstAtlas:water,themeAtlas:themes,waves,visible:x => x >= 4});
  assert.deepEqual(probe.images, []);
  const hidden = canvasProbe();
  drawArenaEffects(hidden.ctx, [{...effects[0],orbSkinId:'bubble'}], {point,burstAtlas:water,waves,visible:() => false});
  assert.deepEqual(hidden.images, []);
  assert.deepEqual(hidden.strokes, []);
});

test('adjacent parallel arms of the same skin follow their own source, with a tip at the last cell', () => {
  const cells = [2,3].flatMap(y => [1,2,3].map(x => ({x,y,origin:x===1,orbSkinId:'star',ageMs:52})));
  const {stamps} = drawWaves(cells);
  assert.deepEqual(stamps.map(call => call[2]), [2,70,138,2,70,138]);
});

test('a plain pressure front cannot travel over a neighbouring themed cell', () => {
  const waves = waveMap([{x:2,y:2,orbSkinId:'bubble',origin:true}, {x:3,y:2,orbSkinId:'duck',origin:true}]);
  const probe = canvasProbe(), fronts = [];
  probe.ctx.translate = (...args) => fronts.push(args);
  drawArenaEffects(probe.ctx, [{kind:'explode',x:2,y:2,range:3,ageMs:67,progress:.15,orbSkinId:'bubble'}],
    {point,burstAtlas:water,themeAtlas:themes,waves});
  assert.deepEqual(fronts, []);
});
