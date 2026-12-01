import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { burstAtlasReady, drawWaterBlast, drawPressureFronts } from '../public/water-blast.js';
import { drawArenaEffects } from '../public/arena-effects.js';
import { createMotionTimeline } from '../public/motion-timeline.js';

const atlas = {complete: true, naturalWidth: 1700, naturalHeight: 1200};
const point = (x, y) => ({x: 30 + 60 * x, y: 630 - 60 * y});
const neighbours = [[-1, 0], [1, 0], [0, 1], [0, -1]];
function cells(points, ageMs = 0) {
  return new Map(points.map(([x, y]) => [`${x},${y}`, {x, y, ageMs}]));
}
function stamped(waves, level = 'full') {
  const calls = [];
  drawWaterBlast({drawImage(...args) {calls.push(args);}}, waves, point, level, false, atlas);
  return calls;
}

test('all 16 connections stamp each confirmed cell once on the first frame including isolated and blocked arms', () => {
  for (let mask = 0; mask < 16; mask++) {
    const points = [[5, 5], [6, 6]];
    for (const [i, [dx, dy]] of neighbours.entries()) if (mask & (1 << i)) points.push([5 + dx, 5 + dy]);
    const calls = stamped(cells(points));
    assert.equal(calls.length, points.length);
    assert.deepEqual(calls[0], [atlas, mask * 100 + 2, 2, 96, 96, 300, 300, 60, 60]);
    assert.deepEqual(calls.map(c => c.slice(-4)), points.map(([x,y]) => [x*60,(10-y)*60,60,60]));
  }
});

test('a stationary splash swells and drains in full mode and freezes at one readable frame in calm mode', () => {
  const frames = (level, ages) => ages.map(age => stamped(cells([[2,2]], age), level)[0][2]);
  assert.deepEqual(frames('full', [0,26,78,260,286,9999]), [2,102,302,1002,1102,1102]);
  assert.deepEqual(frames('calm', [0,108,360]), [402,402,402]);
  assert.deepEqual(stamped(cells([])), []);
});

test('asset dimensions, gutter and atlas layout agree with the actual shipped WebP', () => {
  const file = readFileSync(new URL('../public/assets/effects/tide-burst.webp', import.meta.url));
  assert.equal(file.toString('ascii', 8,12), 'WEBP');
  assert.equal(file.toString('ascii',12,16), 'VP8X');
  assert.ok(burstAtlasReady({complete:true,naturalWidth:file.readUIntLE(24,3)+1,naturalHeight:file.readUIntLE(27,3)+1}));
  assert.equal(Boolean(burstAtlasReady({...atlas, complete:false})), false);
  assert.equal(Boolean(burstAtlasReady({...atlas, naturalWidth:60})), false);
});

test('chained orbs each yield one bounded impact and fronts respect the confirmed footprint and orb range', () => {
  const timeline = createMotionTimeline();
  const orbs = [{x:3,y:3,range:1},{x:4,y:3,range:3}];
  const snapshot = {phase:'playing', tick:1,players:[],orbs,waves:[]};
  timeline.update(snapshot, {now:0});
  const places = [[3,3],[4,3],[5,3],[6,3]];
  const next = {...snapshot,tick:2,orbs:[],waves:places.map(([x,y])=>({x,y,ttl:4}))};
  timeline.update(next,{now:100});
  const {effects,waves} = timeline.update(next,{now:183});
  const bursts = effects.filter(e=>e.kind==='explode');
  assert.deepEqual(bursts.map(e=>e.range), [1,3]);
  const crowns = [], fronts = [];
  const ctx = {save(){},restore(){},rotate(){},beginPath(){},moveTo(){},quadraticCurveTo(){},fill(){},
    drawImage(...args){crowns.push(args);}, translate(x,y){fronts.push([x,y]);}};
  drawArenaEffects(ctx, bursts, {point,burstAtlas:atlas,waves});
  assert.deepEqual(crowns.map(args=>[args[1],...args.slice(-4)]), [[1602,180,420,60,60],[1602,240,420,60,60]]);
  const q = point(3,3);
  assert.equal(fronts.length,3,'one first-orb front and two second-orb fronts');
  assert.ok(fronts[0][0] > q.x && fronts[0][0] < q.x + 75);
  assert.ok(fronts.every(([x,y]) => x >= q.x - 30 && x <= point(6,3).x + 30 && y === q.y));
  fronts.length = 0;
  drawPressureFronts(ctx, bursts[0], cells([[4,3]]), q.x,q.y);
  assert.deepEqual(fronts, [], 'the spray disappears with its confirmed source cell');
  crowns.length = 0;
  drawArenaEffects(ctx, [bursts[0]], {point,burstAtlas:atlas,waves:cells([])});
  assert.equal(crowns[0][2], 1002, 'only the last thin ring can linger after the danger clears');
});
