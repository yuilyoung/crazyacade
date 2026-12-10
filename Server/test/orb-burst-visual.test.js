import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ORB_SKINS} from '../public/cosmetics.js';
import {drawArenaEffects} from '../public/arena-effects.js';
import {drawWaterBlast, hasBurstMotif, motifAtlasReady} from '../public/water-blast.js';

const water = {width:1700, height:1200};
const motifs = {width:672, height:288};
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

function drawWaves(cells, level = 'full', contrast = false, atlas = water, sheet = motifs) {
  const probe = canvasProbe();
  drawWaterBlast(probe.ctx, waveMap(cells), point, level, contrast, atlas, sheet);
  return {...probe, stamps:probe.images.filter(call => call[0] === motifs)};
}

test('every nondefault catalog skin has an independent column in the shipped lossless atlas', () => {
  const file = readFileSync(new URL('../public/assets/effects/orb-burst-motifs.webp', import.meta.url));
  assert.equal(file.toString('ascii', 8, 16), 'WEBPVP8L');
  assert.equal(file[20], 0x2f);
  const dimensions = file.readUInt32LE(21);
  assert.deepEqual({width:(dimensions & 0x3fff) + 1, height:((dimensions >>> 14) & 0x3fff) + 1}, motifs);
  assert.ok(motifAtlasReady(motifs));
  assert.equal(motifAtlasReady({...motifs, complete:false}), false);
  assert.equal(motifAtlasReady(water), false);
  const columns = new Set();
  for (const orbSkinId of skins) {
    assert.ok(hasBurstMotif(orbSkinId), orbSkinId);
    const {stamps:[stamp]} = drawWaves([{x:2, y:2, ageMs:72, orbSkinId, origin:true}]);
    assert.equal(stamp[2], 0, 'upright impact silhouette');
    columns.add(stamp[1]);
  }
  assert.equal(columns.size, skins.length);
  for (const skin of [undefined, 'bubble', 'retired', 'constructor']) assert.equal(hasBurstMotif(skin), false);
});

test('floor art follows the actual water footprint, with a crown and two trail axes, and no extra default cost', () => {
  const cells = [
    {x:2,y:2,origin:true}, {x:3,y:2}, {x:2,y:3},
    {x:6,y:5,orbSkinId:'duck'}, {x:1,y:2,orbSkinId:'bubble'}, {x:8,y:8,orbSkinId:'retired'}
  ].map(w => ({orbSkinId:'star',ageMs:72,...w}));
  const {images, stamps} = drawWaves(cells);
  assert.equal(images.filter(call => call[0] === water).length, cells.length);
  assert.equal(stamps.length, 4, 'one extra blit per themed cell');
  assert.deepEqual(stamps.map(call => call[2]), [0,96,192,0]);
  for (const [index, call] of stamps.entries()) {
    const center = point(cells[index].x, cells[index].y);
    assert.deepEqual(call.slice(5), [center.x - 30, center.y - 30, 60, 60]);
  }
  const plain = cells.map(c => ({...c,orbSkinId:'bubble'}));
  assert.deepEqual(drawWaves(plain).images, drawWaves(cells,'full',false,water,null).images);
  assert.deepEqual(drawWaves([]).images, []);
});

test('calm, minimal and high contrast keep stable silhouettes, including while the base atlas loads', () => {
  const cells = [2,3].map(x => ({x,y:2,orbSkinId:'camera'}));
  for (const [level, contrast] of [['full',false],['calm',false],['minimal',false],['full',true],['minimal',true]]) {
    const at = ageMs => drawWaves(cells.map(w => ({...w,ageMs})), level, contrast, null);
    const start = at(0), middle = at(72), end = at(270);
    assert.equal(start.stamps.length, 2);
    if (level === 'full' && !contrast) {
      assert.ok(start.stamps[0][7] < middle.stamps[0][7] && middle.stamps[0][7] > end.stamps[0][7]);
    } else {
      assert.deepEqual(start.stamps, middle.stamps);
      assert.deepEqual(start.stamps, end.stamps);
    }
    if (contrast) {
      assert.ok(start.strokes.includes('#00436b'), 'accessible water hatching and outline survive');
      assert.equal(start.stamps[0][2], 0, 'quiet core keeps its edges clear');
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
      {point,burstAtlas:water,motifAtlas:motifs,waves:providedWaves,level,highContrast});
    return probe.images;
  }
  const positions = [];
  for (const ageMs of [10,40,70,100]) {
    const [stamp,...other] = draw(ageMs);
    assert.deepEqual(other, [], 'only the eligible arm receives a front');
    assert.equal(stamp[0], motifs);
    const [left, top, width, height] = stamp.slice(5);
    positions.push(left + width / 2);
    assert.equal(top + height / 2, center.y);
    assert.ok(left >= center.x - 30 && left + width <= tip.x + 30);
  }
  assert.ok(positions.every((x,i) => !i || x > positions[i-1]), 'the stars actually move outward');
  assert.deepEqual(draw(135), []);
  assert.deepEqual(draw(40, new Map()), [], 'no skin event lingers over safe floor');
  for (const [level,contrast] of [['calm',false],['minimal',false],['full',true]]) {
    assert.deepEqual(draw(40,waves,level,contrast), [], 'still settings never launch a travelling motif');
  }
});

test('camera clipping skips offscreen paint while preserving water connections across its border', () => {
  const waves = waveMap([1,2,3].map(x => ({x,y:2,ageMs:72,orbSkinId:'star'})));
  for (const [level, contrast] of [['full',false],['full',true],['minimal',false]]) {
    const probe = canvasProbe(), projected = [];
    drawWaterBlast(probe.ctx, waves, (x,y) => { projected.push([x,y]); return point(x,y); },
      level, contrast, water, motifs, x => x === 2);
    assert.deepEqual(projected, [[2,2]]);
    const base = probe.images.find(call => call[0] === water);
    if (level === 'full' && !contrast) assert.equal(base[1], 302, 'left and right neighbours remain connected');
    assert.equal(probe.images.filter(call => call[0] === motifs).length, 1);
  }
});

test('a visible pressure front survives an offscreen origin without stamping its offscreen crown', () => {
  const waves = waveMap([0,1,2,3].map(x => ({x,y:2,orbSkinId:'saturn'})));
  const effects = [{kind:'explode',x:0,y:2,range:3,ageMs:92,progress:.2,orbSkinId:'saturn'}];
  const probe = canvasProbe();
  drawArenaEffects(probe.ctx, effects, {point,burstAtlas:water,motifAtlas:motifs,waves,visible:x => x >= 2});
  assert.equal(probe.images.length, 1);
  assert.equal(probe.images[0][0], motifs);
  const crestCenter = probe.images[0][5] + probe.images[0][7] / 2;
  assert.ok(crestCenter > point(2,2).x && crestCenter < point(3,2).x + 30);
  probe.images.length = 0;
  drawArenaEffects(probe.ctx, effects, {point,burstAtlas:water,motifAtlas:motifs,waves,visible:x => x >= 4});
  assert.deepEqual(probe.images, []);
  const hidden = canvasProbe();
  drawArenaEffects(hidden.ctx, [{...effects[0],orbSkinId:'bubble'}], {point,burstAtlas:water,waves,visible:() => false});
  assert.deepEqual(hidden.images, []);
  assert.deepEqual(hidden.strokes, []);
});
