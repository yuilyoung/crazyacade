import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measureRemoteRun } from './fixtures/steering-trace.mjs';
import { createMotionTimeline } from '../public/motion-timeline.js';
import { createLayout } from '../public/map-catalog.js';

const player = (extra = {}) => ({ id: 'p', name: 'Player', x: 1, y: 1, facing: 'up', alive: true, bubbleTicks: 0, itemsCollected: 0, speedLevel: 1, moveCooldownTicks: 1, ...extra });
const snapshot = (extra = {}) => ({ roomId: 'room', matchId: 'match', round: 1, mapId: 'garden', mode: 'solo', ruleSet: 'classic', phase: 'playing', tick: 10, players: [player()], soft: [], items: [], orbs: [], waves: [], dartEffects: [], relay: null, training: null, ...extra });
const clone = value => structuredClone(value);
const pose = frame => frame.players.get('p');
function frozen(value) {
  for (const child of Object.values(value)) if (child && typeof child === 'object') frozen(child);
  return Object.freeze(value);
}
function movingTimeline() {
  const timeline = createMotionTimeline(), first = snapshot(), next = snapshot({ tick: 11, players: [player({ x: 2, facing: 'right' })] });
  timeline.update(first, { now: 0 });
  timeline.update(next, { now: 100 });
  return { timeline, first, next };
}

test('baseline copies player DTOs and gives existing tiles settled ages without events', () => {
  const timeline = createMotionTimeline(), state = frozen(snapshot({ orbs: [{ x: 2, y: 2, fuse: 4 }], waves: [{ x: 3, y: 3, ttl: 2 }] }));
  const frame = timeline.update(state, { now: 100 });
  assert.notEqual(pose(frame).player, state.players[0]);
  assert.deepEqual(pose(frame).player, state.players[0]);
  assert.equal(pose(frame).x, 1);
  assert.equal(pose(frame).hit, null);
  assert.equal(pose(frame).spawn, null);
  assert.equal(pose(frame).bubble, false);
  assert.ok(frame.orbs.get('2,2').ageMs >= 160);
  assert.ok(frame.waves.get('3,3').ageMs >= 450);
  assert.deepEqual(frame.effects, []);
});

test('confirmed adjacent movement fills its server cadence and stops at the confirmed cell', () => {
  const { timeline, next } = movingTimeline();
  const middle = pose(timeline.update(next, { now: 150 }));
  assert.equal(middle.x, 1.5);
  assert.equal(middle.y, 1);
  assert.equal(middle.facing, 'right');
  assert.equal(middle.moving, true);
  assert.ok(middle.walkWeight > 0 && middle.walkWeight <= 1);
  assert.ok(Number.isFinite(middle.walkPhase));
  const end = pose(timeline.update(next, { now: 200 }));
  assert.equal(end.x, 2);
  assert.equal(end.moving, false);
  assert.equal(end.walkWeight, 0);
});

test('walk cadence follows elapsed milliseconds rather than the number of drawn frames', () => {
  const sparse = movingTimeline(), dense = movingTimeline();
  const start = pose(sparse.timeline.update(sparse.next, { now: 100 }));
  for (let now = 104; now < 140; now += 4) dense.timeline.update(dense.next, { now });
  const sparseMiddle = pose(sparse.timeline.update(sparse.next, { now: 140 }));
  const denseMiddle = pose(dense.timeline.update(dense.next, { now: 140 }));
  assert.notEqual(sparseMiddle.walkPhase, start.walkPhase);
  assert.equal(sparseMiddle.walkPhase, denseMiddle.walkPhase);
  assert.equal(sparseMiddle.x, denseMiddle.x);
});

test('an early turn keeps the displayed position and follows the confirmed corner', () => {
  const { timeline, next } = movingTimeline();
  const before = pose(timeline.update(next, { now: 150 }));
  const turn = snapshot({ tick: 12, players: [player({ x: 2, y: 2 })] });
  const start = pose(timeline.update(turn, { now: 150 }));
  assert.equal(start.x, before.x, 'a new snapshot must not jump to the previous server endpoint');
  assert.equal(start.y, 1);
  const approach = pose(timeline.update(turn, { now: 175 }));
  assert.equal(approach.x, 1.875);
  assert.equal(approach.y, 1, 'finish the horizontal segment before turning');
  assert.equal(approach.facing, 'right');
  const middle = pose(timeline.update(turn, { now: 200 }));
  assert.equal(middle.x, 2);
  assert.equal(middle.y, 1.25);
  assert.equal(middle.facing, 'up');
  const end = pose(timeline.update(turn, { now: 250 }));
  assert.equal(end.x, 2);
  assert.equal(end.y, 2);
  assert.equal(end.moving, false);
});

for (const [cooldown, interval] of [[1, 100], [2, 200]]) {
  test(`continuous ${interval}ms movement has no artificial stops or snapshot jumps`, () => {
    const timeline = createMotionTimeline();
    const stateAt = (tick, x) => snapshot({ tick, players: [player({ x, speedLevel: cooldown === 1 ? 1 : 0, moveCooldownTicks: cooldown })] });
    timeline.update(stateAt(0, 1), { now: 0 });
    let current = stateAt(1, 2);
    timeline.update(current, { now: 100 });
    for (let cell = 2; cell <= 5; cell++) {
      const start = 100 + (cell - 2) * interval;
      if (cooldown === 2) {
        current = stateAt(2 + (cell - 2) * cooldown, cell);
        timeline.update(current, { now: start + 100 });
      }
      const middle = pose(timeline.update(current, { now: start + interval * .75 }));
      assert.equal(middle.x, cell - .25, 'movement spans the full server movement interval');
      assert.equal(middle.moving, true);
      const almost = pose(timeline.update(current, { now: start + interval - 1 }));
      assert.ok(almost.x < cell);
      assert.equal(almost.moving, true);
      const endpoint = pose(timeline.update(current, { now: start + interval }));
      assert.equal(endpoint.x, cell);
      current = stateAt(1 + (cell - 1) * cooldown, cell + 1);
      const arrival = pose(timeline.update(current, { now: start + interval }));
      assert.equal(arrival.x, endpoint.x);
      assert.equal(arrival.moving, true);
    }
  });
}

test('an early straight update rebases from the drawn position without jumping ahead', () => {
  const { timeline, next } = movingTimeline();
  const before = pose(timeline.update(next, { now: 150 }));
  const nextCell = snapshot({ tick: 12, players: [player({ x: 3 })] });
  assert.equal(pose(timeline.update(nextCell, { now: 150 })).x, before.x);
  assert.equal(pose(timeline.update(nextCell, { now: 200 })).x, 2.25);
  assert.equal(pose(timeline.update(nextCell, { now: 250 })).x, 3);
});

test('a stopped or delayed player settles at the last confirmed cell without extrapolating', () => {
  const { timeline, next } = movingTimeline();
  const stopped = snapshot({ tick: 12, players: [player({ x: 2 })], waves: [{ x: 3, y: 1, ttl: 3 }] });
  const settled = timeline.update(stopped, { now: 200 });
  assert.equal(pose(settled).x, 2);
  assert.equal(pose(settled).moving, false);
  assert.equal(settled.waves.has('3,1'), true, 'hazards are visible in their authoritative cells immediately');
  for (const now of [250, 300, 400]) {
    const held = pose(timeline.update(stopped, { now }));
    assert.equal(held.x, 2);
    assert.equal(held.moving, false);
  }
  const delayed = snapshot({ tick: 13, players: [player({ x: 3 })] });
  assert.equal(pose(timeline.update(delayed, { now: 450 })).x, 2);
  assert.equal(pose(timeline.update(delayed, { now: 500 })).x, 2.5);
  assert.equal(pose(timeline.update(delayed, { now: 550 })).x, 3);
});

test('normal cooldown keeps moving through stationary snapshots then stops without replay', () => {
  const timeline = createMotionTimeline();
  const base = snapshot({ tick: 0, players: [player({ moveCooldownTicks: 2, speedLevel: 0 })] });
  const moved = snapshot({ tick: 1, players: [player({ x: 2, moveCooldownTicks: 2, speedLevel: 0 })] });
  timeline.update(base, { now: 0 });
  timeline.update(moved, { now: 100 });
  const cooldown = { ...moved, tick: 2 };
  assert.equal(pose(timeline.update(cooldown, { now: 200 })).x, 1.5);
  assert.equal(pose(timeline.update(cooldown, { now: 280 })).moving, true);
  const stopped = { ...moved, tick: 3 };
  assert.equal(pose(timeline.update(stopped, { now: 300 })).x, 2);
  assert.equal(pose(timeline.update({ ...stopped, tick: 4 }, { now: 400 })).moving, false);
});

test('a remote player reconnect establishes its confirmed cell immediately', () => {
  const timeline = createMotionTimeline();
  timeline.update(snapshot({ players: [player({ connected: false })] }), { now: 0 });
  const frame = timeline.update(snapshot({ tick: 11, players: [player({ x: 2, connected: true })] }), { now: 100 });
  assert.equal(pose(frame).x, 2);
  assert.equal(pose(frame).moving, false);
});

test('a slightly slower observed tick cadence keeps movement advancing past 100ms', () => {
  const timeline = createMotionTimeline();
  timeline.update(snapshot({ tick: 0 }), { now: 0 });
  const moved = snapshot({ tick: 1, players: [player({ x: 2 })] });
  timeline.update(moved, { now: 120 });
  const nearEnd = pose(timeline.update(moved, { now: 220 }));
  assert.ok(nearEnd.x > 1.9 && nearEnd.x < 2);
  assert.equal(nearEnd.moving, true);
  assert.equal(pose(timeline.update(moved, { now: 240 })).x, 2);
});

for (const [name, extra] of [['two cells', { x: 3 }], ['diagonal', { x: 2, y: 2 }]]) {
  test(`${name} movement snaps instead of crossing unknown cells`, () => {
    const timeline = createMotionTimeline();
    timeline.update(snapshot(), { now: 0 });
    const result = pose(timeline.update(snapshot({ players: [player(extra)] }), { now: 100 }));
    assert.equal(result.x, extra.x);
    assert.equal(result.y, extra.y ?? 1);
    assert.equal(result.moving, false);
  });
}

for (const settings of [{ effects: 'calm' }, { reducedMotion: true }, { effects: 'minimal' }]) {
  test(`changing motion settings settles the active segment: ${JSON.stringify(settings)}`, () => {
    const { timeline, next } = movingTimeline();
    const result = pose(timeline.update(next, { now: 140, ...settings }));
    assert.equal(result.x, 2);
    assert.equal(result.moving, false);
    assert.equal(result.walkWeight, 0);
    assert.equal(pose(timeline.update(next, { now: 150 })).x, 2, 'enabling full does not replay a completed move');
  });
}

test('coalesced fast steps keep their confirmed corridor while an explosion destroys a crate', () => {
  for (const effects of ['full', 'calm', 'minimal']) {
    const timeline = createMotionTimeline();
    const teammate = player({id:'other', x:2});
    const before = snapshot({players:[player(),teammate], orbs:[{x:5,y:2}], soft:['6,2']});
    const after = snapshot({tick:12, players:[player({x:3,facing:'right'}),teammate], waves:[{x:5,y:2,ttl:3},{x:6,y:2,ttl:3}]});
    timeline.update(before, {now:0,effects});
    const start = timeline.update(after, {now:200,effects});
    assert.equal(pose(start).x, 1);
    assert.deepEqual(start.effects.map(effect=>effect.kind), effects==='minimal' ? [] : ['explode','break']);
    let prior = 1;
    for (const now of [216,232,248,264,280,296,312,328]) {
      const point = pose(timeline.update(after, {now,effects}));
      assert.ok(point.x>prior && point.x<3);
      assert.equal(point.y,1);
      prior=point.x;
    }
    assert.equal(pose(timeline.update(after,{now:350,effects})).x,3);
  }
});

test('a skipped update around a permanent wall follows the only possible corner in either direction', () => {
  const solid = [...createLayout('garden', 'team').solid];
  assert.ok(solid.includes('4,2'));
  for (const [from, to] of [[[4,1], [5,2]], [[5,2], [4,1]]]) {
    const timeline = createMotionTimeline();
    const state = (tick, [x,y]) => snapshot({tick, mode:'team', solid, players:[player({x,y})]});
    const start = state(10, from), end = state(13, to);
    timeline.update(start, {now:0});
    const positions = [200, 216, 232, 248, 264, 280, 296, 312, 328, 344].map(now => {
      const {x,y} = pose(timeline.update(end, {now}));
      assert.ok(x === 5 || y === 1, 'never cross the wall or cut the corner');
      return [x,y];
    });
    assert.deepEqual(positions[0], from);
    assert.deepEqual(positions.at(-1), to);
    for (let i = 1; i < positions.length; i++) {
      const [x,y] = positions[i], [lastX,lastY] = positions[i-1];
      assert.ok(Math.abs(x-lastX) + Math.abs(y-lastY) <= .241, 'at most 1.5 times confirmed speed');
    }
  }
});

test('uncertain corners stay authoritative and a newly blocked proven turn stops immediately', () => {
  const start = snapshot({players:[player({x:4,y:1})]});
  const end = {...start, tick:13, players:[player({x:5,y:2})]};
  for (const geometry of [{}, {soft:['4,2']}, {orbs:[{x:4,y:2}]},
    {solid:['4,2'], mapFeatures:{gates:[{cells:['4,2']}]}}, {solid:['4,2'], soft:['5,1']}]) {
    const timeline = createMotionTimeline();
    timeline.update({...start,...geometry}, {now:0});
    const p = pose(timeline.update({...end,...geometry}, {now:200}));
    assert.deepEqual([p.x,p.y,p.moving],[5,2,false]);
  }
  const timeline = createMotionTimeline(), solid = ['4,2'];
  timeline.update({...start,solid}, {now:0});
  timeline.update({...end,solid}, {now:200});
  const p = pose(timeline.update({...end,solid,tick:14,orbs:[{x:5,y:1}]}, {now:250}));
  assert.deepEqual([p.x,p.y,p.moving],[5,2,false]);
});

test('two successful moves in two ticks use the final facing to reconstruct an open junction', () => {
  const start = snapshot({players:[player({x:4,y:4})]});
  for (const [x,y,facing,corner] of [[5,5,'right',[4,5]], [5,5,'up',[5,4]],
    [3,3,'left',[4,3]], [3,3,'down',[3,4]]]) {
    const timeline = createMotionTimeline(), end = {...start,tick:12,players:[player({x,y,facing})]};
    timeline.update(start,{now:0});
    const received = pose(timeline.update(end,{now:200}));
    assert.deepEqual([received.x,received.y],[4,4]);
    const turn = pose(timeline.update(end,{now:200+200/3}));
    assert.ok(Math.hypot(turn.x-corner[0],turn.y-corner[1]) < .001);
    const arrived = pose(timeline.update(end,{now:340}));
    assert.deepEqual([arrived.x,arrived.y],[x,y]);
  }
  // A third tick can turn to face a wall after moving. Also keep a new
  // obstacle in the indicated corner from manufacturing a walkable route.
  for (const guard of [{tick:13}, {tick:12,orbs:[{x:5,y:4}]}]) {
    const timeline = createMotionTimeline();
    timeline.update(start,{now:0});
    const end = {...start,players:[player({x:5,y:5,facing:'up'})],...guard};
    const received = pose(timeline.update(end,{now:200}));
    assert.deepEqual([received.x,received.y,received.moving],[5,5,false]);
  }
});

test('coalescing cannot manufacture a route through a blocked tile, a slow step or a training relocation', () => {
  for (const guard of [{solid:['2,1']},{soft:['2,1']},{orbs:[{x:2,y:1}]},
      {players:[player({x:3,moveCooldownTicks:2})]}, {players:[player({x:3,bubbleTicks:18})]},
      {training:{stage:'avoid',status:'active'}}]) {
    const timeline=createMotionTimeline();
    timeline.update(snapshot({training:guard.training}),{now:0});
    const state=snapshot({tick:12,players:[player({x:3})],...guard});
    assert.equal(pose(timeline.update(state,{now:200})).x,3);
  }
});

test('a coalesced crossing settles to authority if its remaining intermediate tile closes', () => {
  for (const obstacle of [{solid:['2,1']}, {soft:['2,1']}, {orbs:[{x:2,y:1}]}]) {
    const timeline=createMotionTimeline();
    const target=snapshot({tick:12,players:[player({x:3})]});
    timeline.update(snapshot(),{now:0});
    timeline.update(target,{now:200});
    assert.ok(pose(timeline.update(target,{now:240})).x<2);
    const closed={...target,tick:13,...obstacle};
    const settled=pose(timeline.update(closed,{now:250}));
    assert.equal(settled.x,3);
    assert.equal(settled.moving,false);
    assert.equal(pose(timeline.update(closed,{now:270})).x,3);
  }
});

test('an origin bomb, off-path obstacle or gate behind the drawn player leaves the crossing intact', () => {
  const timeline=createMotionTimeline();
  const target=snapshot({tick:12,players:[player({x:3})]});
  timeline.update(snapshot(),{now:0});
  timeline.update(target,{now:200});
  const originBomb={...target,tick:13,orbs:[{x:1,y:1},{x:3,y:1}],solid:['2,2']};
  assert.equal(pose(timeline.update(originBomb,{now:250})).x,1.75);
  const gateBehind={...originBomb,tick:14,solid:['2,1']};
  const position=pose(timeline.update(gateBehind,{now:310}));
  assert.ok(position.moving && position.x>2.5 && position.x<3);
});

test('an early turn retains the intermediate gate guard until the old straight segment is clear', () => {
  const timeline=createMotionTimeline();
  timeline.update(snapshot(),{now:0});
  timeline.update(snapshot({tick:12,players:[player({x:3})]}),{now:200});
  const turned=snapshot({tick:13,players:[player({x:3,y:2})]});
  assert.ok(pose(timeline.update(turned,{now:220})).x<2);
  const closed={...turned,tick:14,solid:['2,1']};
  const settled=pose(timeline.update(closed,{now:230}));
  assert.deepEqual([settled.x,settled.y,settled.moving],[3,2,false]);
});

test('new snapshots with the same tick process actual changes once', () => {
  const timeline = createMotionTimeline();
  timeline.update(snapshot(), { now: 0 });
  const changed = snapshot({ orbs: [{ x: 2, y: 2, fuse: 30 }] });
  const initial = timeline.update(changed, { now: 10 });
  assert.equal(initial.effects.length, 1);
  assert.equal(initial.effects[0].kind, 'place');
  assert.equal(initial.effects[0].ageMs, 0);
  const repeated = timeline.update(clone(changed), { now: 30 });
  assert.equal(repeated.effects.length, 1);
  assert.equal(repeated.effects[0].id, initial.effects[0].id);
  assert.equal(repeated.effects[0].ageMs, 20);
  assert.equal(repeated.orbs.get('2,2').ageMs, 20);
  assert.equal(timeline.update(changed, { now: 40 }).effects.length, 1);
});

test('repeated rAF frames do not refresh the snapshot receive deadline', () => {
  const { timeline, next } = movingTimeline();
  for (let now = 116; now <= 388; now += 16) timeline.update(next, { now });
  const changed = snapshot({ tick: 12, players: [player({ x: 3 })], orbs: [{ x: 4, y: 4 }] });
  const frame = timeline.update(changed, { now: 401 });
  assert.equal(pose(frame).x, 3);
  assert.deepEqual(frame.effects, []);
  assert.ok(frame.orbs.get('4,4').ageMs >= 160);
});

test('exactly 300ms between received snapshots still permits a real event', () => {
  const timeline = createMotionTimeline();
  timeline.update(snapshot(), { now: 0 });
  const frame = timeline.update(snapshot({ orbs: [{ x: 2, y: 2 }] }), { now: 300 });
  assert.equal(frame.effects[0].kind, 'place');
});

for (const [name, change, options] of [
  ['new match', { matchId: 'next' }, {}], ['new round', { round: 2 }, {}], ['new map', { mapId: 'candy' }, {}],
  ['new room', { roomId: 'other' }, {}], ['backward tick', { tick: 9 }, {}],
  ['clock reversal', {}, { now: -1 }], ['disconnected', {}, { connection: 'reconnecting' }], ['hidden tab', {}, { hidden: true }],
  ['waiting transition', { phase: 'waiting' }, {}]
]) {
  test(`${name} establishes a baseline without synthetic rescue or movement`, () => {
    const timeline = createMotionTimeline();
    timeline.update(snapshot({ players: [player({ bubbleTicks: 10 })] }), { now: 0 });
    const frame = timeline.update(snapshot({ players: [player({ x: 2 })], orbs: [{ x: 3, y: 3 }], ...change }), { now: 100, ...options });
    assert.equal(pose(frame).x, 2);
    assert.equal(pose(frame).rescue, null);
    assert.deepEqual(frame.effects, []);
  });
}

test('resuming after hidden or disconnected frames cannot replay changes', () => {
  for (const boundary of [{ hidden: true }, { connection: 'disconnected' }]) {
    const timeline = createMotionTimeline();
    timeline.update(snapshot(), { now: 0 });
    timeline.update(snapshot({ players: [player({ bubbleTicks: 10 })] }), { now: 100, ...boundary });
    const resumed = timeline.update(snapshot({ players: [player({ x: 2 })], orbs: [{ x: 2, y: 2 }] }), { now: 110 });
    assert.deepEqual(resumed.effects, []);
    assert.equal(pose(resumed).x, 2);
  }
});

for (const training of [
  { stage: 'pickup', attempts: 0, completed: 1, status: 'ready' },
  { stage: 'escape', attempts: 1, completed: 0, status: 'retrying' },
  { stage: 'escape', attempts: 0, completed: 0, status: 'ready' }
]) {
  test(`training reset is a baseline: ${JSON.stringify(training)}`, () => {
    const timeline = createMotionTimeline();
    timeline.update(snapshot({ training: { stage: 'escape', attempts: 0, completed: 0, status: 'active' }, players: [player({ bubbleTicks: 10 })] }), { now: 0 });
    const frame = timeline.update(snapshot({ training, players: [player({ x: 5 })] }), { now: 100 });
    assert.deepEqual(frame.effects, []);
    assert.equal(pose(frame).x, 5);
    assert.equal(pose(frame).rescue, null);
  });
}

function eventSnapshots() {
  const players = [player(), player({ id: 'rescue', bubbleTicks: 10 }), player({ id: 'death' }), player({ id: 'spawn', alive: false }), player({ id: 'pickup' })];
  const before = snapshot({ players, orbs: [{ x: 2, y: 2 }], soft: ['4,4'], items: [{ x: 1, y: 1, type: 'wave' }] });
  const after = snapshot({ tick: 11, players: players.map(p => ({ ...p, bubbleTicks: p.id === 'p' ? 10 : 0, alive: p.id !== 'death', itemsCollected: p.id === 'pickup' ? 1 : 0 })), orbs: [{ x: 3, y: 3 }], waves: [{ x: 2, y: 2, ttl: 4 }, { x: 4, y: 4, ttl: 4 }], dartEffects: [{ x: 1, y: 1, dx: 1, dy: 0, length: 3, ttl: 3 }], relay: { passEffects: [{ x: 1, y: 2, dx: 0, dy: 1, length: 4, interception: true, ttl: 5 }] } });
  return { before, after };
}

const durations = { place: 160, explode: 450, break: 380, pickup: 600, hit: 200, rescue: 650, death: 420, spawn: 500, dart: 200, pass: 250 };
test('real snapshot transitions generate all ten event kinds with active zero progress', () => {
  const timeline = createMotionTimeline(), { before, after } = eventSnapshots();
  timeline.update(before, { now: 0 });
  const frame = timeline.update(after, { now: 100 });
  assert.deepEqual(frame.effects.map(e => e.kind).sort(), Object.keys(durations).sort());
  for (const effect of frame.effects) {
    assert.equal(effect.ageMs, 0);
    assert.equal(effect.progress, 0);
    assert.equal(effect.durationMs, durations[effect.kind]);
    assert.ok(Number.isFinite(effect.x) && Number.isFinite(effect.y));
  }
  assert.equal(pose(frame).hit, 0);
  assert.equal(pose(frame).bubble, true);
  assert.equal(frame.players.get('rescue').rescue, 0);
  assert.equal(frame.players.get('spawn').spawn, 0);
  assert.equal(frame.players.get('death').death, 0);
  assert.ok(frame.players.get('death').alpha <= .6);
  const pass = frame.effects.find(e => e.kind === 'pass');
  assert.equal(pass.dx, 0);
  assert.equal(pass.dy, 1);
  assert.equal(pass.length, 4);
  assert.equal(pass.interception, true);
});

for (const [kind, duration] of Object.entries(durations)) {
  test(`${kind} advances with time and expires at exactly ${duration}ms`, () => {
    const timeline = createMotionTimeline(), { before, after } = eventSnapshots();
    timeline.update(before, { now: 0 });
    timeline.update(after, { now: 100 });
    for (let age = 50; age < duration; age += 50) timeline.update(clone(after), { now: 100 + age });
    const almost = timeline.update(clone(after), { now: 100 + duration - 1 });
    const effect = almost.effects.find(e => e.kind === kind);
    assert.equal(effect.ageMs, duration - 1);
    assert.equal(effect.progress, (duration - 1) / duration);
    const expired = timeline.update(clone(after), { now: 100 + duration });
    assert.equal(expired.effects.some(e => e.kind === kind), false);
    if (kind === 'death') {
      assert.equal(expired.players.get('death').alpha, 0);
      assert.equal(expired.players.get('death').death, null);
    }
  });
}

test('disappearing tiles without a real wave create no explosion or break', () => {
  const timeline = createMotionTimeline();
  timeline.update(snapshot({ soft: ['2,2'], orbs: [{ x: 3, y: 3 }] }), { now: 0 });
  assert.deepEqual(timeline.update(snapshot(), { now: 100 }).effects, []);
});

test('pickup needs an increased counter and uses a generic marker when type is uncertain', () => {
  const timeline = createMotionTimeline();
  timeline.update(snapshot({ items: [{ x: 4, y: 4, type: 'dart' }] }), { now: 0 });
  assert.deepEqual(timeline.update(snapshot(), { now: 100 }).effects, []);
  const frame = timeline.update(snapshot({ players: [player({ itemsCollected: 1 })] }), { now: 200 });
  assert.equal(frame.effects[0].kind, 'pickup');
  assert.equal(frame.effects[0].itemType, undefined);
});

test('a known disappeared pickup at the collecting cell preserves its actual type', () => {
  const timeline = createMotionTimeline();
  timeline.update(snapshot({ items: [{ x: 1, y: 1, type: 'wave' }] }), { now: 0 });
  const frame = timeline.update(snapshot({ players: [player({ itemsCollected: 1 })] }), { now: 100 });
  assert.equal(frame.effects[0].itemType, 'wave');
});

test('several pickups between snapshots use a generic marker rather than guessing one type', () => {
  const timeline = createMotionTimeline();
  timeline.update(snapshot({ items: [{ x: 1, y: 1, type: 'wave' }] }), { now: 0 });
  const frame = timeline.update(snapshot({ players: [player({ itemsCollected: 2 })] }), { now: 100 });
  assert.equal(frame.effects.length, 1);
  assert.equal(frame.effects[0].kind, 'pickup');
  assert.equal(frame.effects[0].itemType, undefined);
});

test('new waves begin at zero age and renewed wave TTL restarts only that tile', () => {
  const timeline = createMotionTimeline();
  timeline.update(snapshot(), { now: 0 });
  const initial = timeline.update(snapshot({ waves: [{ x: 2, y: 2, ttl: 4 }, { x: 3, y: 3, ttl: 4 }] }), { now: 100 });
  assert.equal(initial.waves.get('2,2').ageMs, 0);
  const aged = timeline.update(snapshot({ waves: [{ x: 2, y: 2, ttl: 3 }, { x: 3, y: 3, ttl: 3 }] }), { now: 200 });
  assert.equal(aged.waves.get('2,2').ageMs, 100);
  const renewed = timeline.update(snapshot({ waves: [{ x: 2, y: 2, ttl: 4 }, { x: 3, y: 3, ttl: 2 }] }), { now: 250 });
  assert.equal(renewed.waves.get('2,2').ageMs, 0);
  assert.equal(renewed.waves.get('3,3').ageMs, 150);
  assert.deepEqual(renewed.effects, []);
});

test('consuming an owned pin records an actual hit while preserving an unbubbled pose', () => {
  const timeline = createMotionTimeline();
  timeline.update(snapshot({ players: [player({ pin: true })] }), { now: 0 });
  const frame = timeline.update(snapshot({ players: [player({ pin: false })] }), { now: 100 });
  assert.equal(pose(frame).bubble, false);
  assert.equal(pose(frame).hit, 0);
  assert.equal(frame.effects[0].kind, 'hit');
});

test('final elimination remains visible on playing to finished without a rescue', () => {
  const timeline = createMotionTimeline();
  timeline.update(snapshot({ players: [player({ bubbleTicks: 1 })] }), { now: 0 });
  const frame = timeline.update(snapshot({ phase: 'finished', players: [player({ alive: false })] }), { now: 100 });
  assert.deepEqual(frame.effects.map(e => e.kind), ['death']);
  assert.equal(pose(frame).death, 0);
});

test('finished screens cannot turn cleared bubbles into rescues', () => {
  const timeline = createMotionTimeline();
  timeline.update(snapshot({ players: [player({ bubbleTicks: 1 })] }), { now: 0 });
  const frame = timeline.update(snapshot({ phase: 'finished' }), { now: 100 });
  assert.equal(pose(frame).rescue, null);
  assert.deepEqual(frame.effects, []);
});

test('a removed player creates neither a death ghost nor a spawn when newly listed', () => {
  const timeline = createMotionTimeline();
  timeline.update(snapshot(), { now: 0 });
  const removed = timeline.update(snapshot({ players: [] }), { now: 100 });
  assert.equal(removed.players.size, 0);
  assert.deepEqual(removed.effects, []);
  assert.deepEqual(timeline.update(snapshot(), { now: 200 }).effects, []);
});

test('respawning snaps immediately even at an adjacent position', () => {
  const timeline = createMotionTimeline();
  timeline.update(snapshot({ players: [player({ alive: false })] }), { now: 0 });
  const frame = timeline.update(snapshot({ players: [player({ x: 2 })] }), { now: 100 });
  assert.equal(pose(frame).x, 2);
  assert.equal(pose(frame).moving, false);
  assert.equal(pose(frame).spawn, 0);
});

test('dart and pass paths restart only when newly visible or their TTL increases', () => {
  const timeline = createMotionTimeline();
  timeline.update(snapshot(), { now: 0 });
  const path = { x: 1, y: 1, dx: 1, dy: 0, length: 3, ttl: 3 };
  const state = snapshot({ dartEffects: [path], relay: { passEffects: [path] } });
  const first = timeline.update(state, { now: 10 });
  assert.equal(first.effects.length, 2);
  const decreasing = snapshot({ dartEffects: [{ ...path, ttl: 2 }], relay: { passEffects: [{ ...path, ttl: 2 }] } });
  assert.equal(timeline.update(decreasing, { now: 30 }).effects.length, 2);
  const renewed = timeline.update(clone(state), { now: 50 });
  assert.equal(renewed.effects.length, 4);
  assert.equal(renewed.effects.filter(e => e.ageMs === 0).length, 2);
});

test('baseline paths do not launch projectiles on the next identical snapshot', () => {
  const timeline = createMotionTimeline(), state = snapshot({ dartEffects: [{ x: 1, y: 1, dx: 1, dy: 0, length: 3, ttl: 3 }] });
  timeline.update(state, { now: 0 });
  assert.deepEqual(timeline.update(clone(state), { now: 100 }).effects, []);
});

test('calm and reduced motion keep static event timing while minimal omits decorations', () => {
  for (const options of [{ effects: 'calm' }, { reducedMotion: true }]) {
    const timeline = createMotionTimeline();
    timeline.update(snapshot(), { now: 0, ...options });
    const next = snapshot({ players: [player({ bubbleTicks: 10 })] });
    const frame = timeline.update(next, { now: 100, ...options });
    assert.equal(pose(frame).hit, 0);
    assert.equal(frame.effects[0].kind, 'hit');
    assert.equal(pose(frame).bubble, true);
    assert.deepEqual(timeline.update(next, { now: 110, effects: 'minimal' }).effects, []);
    assert.deepEqual(timeline.update(next, { now: 120 }).effects, []);
  }
});

test('players, transient events, and tile history stay within their hard caps', () => {
  const timeline = createMotionTimeline();
  timeline.update(snapshot(), { now: 0 });
  const tiles = Array.from({ length: 180 }, (_, i) => ({ x: i % 13, y: Math.floor(i / 13) }));
  const frame = timeline.update(snapshot({ players: Array.from({ length: 20 }, (_, i) => player({ id: `p${i}` })), orbs: tiles, waves: tiles }), { now: 100 });
  assert.equal(frame.players.size, 8);
  assert.equal(frame.orbs.size, 143);
  assert.equal(frame.waves.size, 143);
  assert.equal(frame.effects.length, 128);
  assert.equal(new Set(frame.effects.map(e => e.id)).size, 128);
  const cleared = timeline.update(snapshot(), { now: 200 });
  assert.equal(cleared.orbs.size, 0);
  assert.equal(cleared.waves.size, 0);
});

test('input snapshots and previous frames remain unchanged by later updates or frame edits', () => {
  const timeline = createMotionTimeline(), first = frozen(snapshot()), next = frozen(snapshot({ players: [player({ x: 2 })], orbs: [{ x: 2, y: 2 }] }));
  const before = JSON.stringify([first, next]);
  timeline.update(first, { now: 0 });
  const frame = timeline.update(next, { now: 100 });
  const previousFrame = clone(frame);
  timeline.update(next, { now: 140 });
  assert.deepEqual(frame, previousFrame);
  pose(frame).player.x = 99;
  frame.effects[0].x = 99;
  frame.orbs.get('2,2').ageMs = 99;
  const later = timeline.update(next, { now: 150 });
  assert.equal(pose(later).x, 1.5);
  assert.equal(later.effects[0].x, 2);
  assert.equal(later.orbs.get('2,2').ageMs, 50);
  assert.equal(JSON.stringify([first, next]), before);
});

test('explicit reset and absent snapshots clear all history and reestablish a baseline', () => {
  const { timeline, next } = movingTimeline();
  timeline.reset();
  assert.equal(pose(timeline.update(next, { now: 150 })).x, 2);
  const empty = timeline.update(null, { now: 160 });
  assert.equal(empty.players.size, 0);
  assert.equal(empty.orbs.size, 0);
  assert.deepEqual(empty.effects, []);
  const returned = timeline.update(snapshot({ players: [player({ x: 3 })] }), { now: 170 });
  assert.equal(pose(returned).x, 3);
  assert.deepEqual(returned.effects, []);
});

for (const [name, initial, changed] of [
  ['full to calm and back', { effects: 'full' }, { effects: 'calm' }],
  ['reduced motion on and off', { effects: 'full' }, { effects: 'full', reducedMotion: true }],
  ['calm to minimal and back', { effects: 'calm' }, { effects: 'minimal' }],
  ['minimal to full and back', { effects: 'minimal' }, { effects: 'full' }],
  ['reduced preference changes within calm', { effects: 'calm' }, { effects: 'calm', reducedMotion: true }]
]) {
  test(`settings boundary settles all already observed motion: ${name}`, () => {
    const timeline = createMotionTimeline();
    timeline.update(snapshot(), { now: 0, ...initial });
    const observed = snapshot({ players: [player({ x: 2, bubbleTicks: 10 })], orbs: [{ x: 2, y: 2 }], waves: [{ x: 3, y: 3, ttl: 4 }] });
    timeline.update(observed, { now: 100, ...initial });
    for (const [now, settings] of [[110, changed], [120, initial]]) {
      const frame = timeline.update(observed, { now, ...settings });
      assert.deepEqual(frame.effects, [], 'changing preferences must clear old events');
      assert.equal(pose(frame).x, 2);
      assert.equal(pose(frame).moving, false);
      assert.equal(pose(frame).hit, null);
      assert.equal(pose(frame).bubble, true, 'essential state survives');
      assert.ok(frame.orbs.get('2,2').ageMs >= 160, 'an observed orb cannot resume placement spring');
      assert.ok(frame.waves.get('3,3').ageMs >= 450, 'existing waves settle with the boundary');
    }
    const next = timeline.update(snapshot({ ...observed, orbs: [...observed.orbs, { x: 4, y: 4 }] }), { now: 130, ...initial });
    assert.equal(next.effects.some(effect => effect.kind === 'place'), initial.effects !== 'minimal', 'new authoritative events remain enabled');
  });
}

test('large tile histories preserve the complete board with area caps and legacy fallback',()=>{
 for(const [arena,cap] of [[{width:15,height:13},195],[{width:13,height:11},143],[undefined,143],[{width:15,height:11},143]]) {
  const timeline=createMotionTimeline(),values=Array.from({length:220},(_,i)=>({x:i%15,y:Math.floor(i/15)}));
  timeline.update(snapshot({arena}),{now:0});
  const frame=timeline.update(snapshot({arena,tick:11,orbs:values,waves:values,players:Array.from({length:20},(_,i)=>player({id:`p${i}`}))}),{now:100});
  assert.equal(frame.orbs.size,cap);assert.equal(frame.waves.size,cap);assert.equal(frame.players.size,8);assert.equal(frame.effects.length,128);
  if(cap===195)assert.ok(frame.waves.has('14,12'));
 }
});
test('geometry transition baselines movement and effects even in the same match',()=>{
 const timeline=createMotionTimeline();timeline.update(snapshot({arena:{width:13,height:11}}),{now:0});
 const frame=timeline.update(snapshot({arena:{width:15,height:13},tick:11,players:[player({x:2})],waves:[{x:13,y:11}]}),{now:100});
 assert.equal(pose(frame).x,2);assert.deepEqual(frame.effects,[]);assert.ok(frame.waves.get('13,11').ageMs>=450);
});

test('walking phase survives an exactly completed cell and starts with a soft weight', () => {
  const { timeline, next } = movingTimeline();
  const start = pose(timeline.update(next, { now: 100 }));
  assert.equal(start.walkWeight, 0);
  const before = pose(timeline.update(next, { now: 199 }));
  timeline.update(next, { now: 200 });
  const third = snapshot({ tick: 12, players: [player({x: 3, facing: 'right'})] });
  const after = pose(timeline.update(third, { now: 200 }));
  assert.ok(after.walkPhase >= before.walkPhase, 'do not restart gait at each tile');
  assert.equal(after.walkWeight, 1, 'continuous input must not fade in every tile');
});

test('capture age starts only on an observed imprisonment and resets on rescue', () => {
  const timeline = createMotionTimeline();
  timeline.update(snapshot(), {now: 0});
  const trapped = snapshot({tick: 11, players: [player({bubbleTicks: 20})]});
  assert.equal(pose(timeline.update(trapped, {now: 100})).capture, 0);
  assert.ok(pose(timeline.update(trapped, {now: 200})).capture > 0);
  const freed = snapshot({tick: 12});
  assert.equal(pose(timeline.update(freed, {now: 210})).capture, null);
  assert.equal(pose(timeline.update(freed, {now: 210})).rescue, 0);
});

test('repeated packet jitter gives remote runners time to traverse confirmed cells at a bounded speed', () => {
  const t=createMotionTimeline(), offsets=[0,0,0,190,90,0,0,0], packets=[];
  let arrival=0;
  for(let tick=0;tick<=36;tick++) {
    arrival=Math.max(arrival+1,tick*100+offsets[tick%8]);
    packets.push({at:arrival,state:snapshot({tick,players:[player({x:1+Math.floor(tick/2),moveCooldownTicks:2})]})});
  }
  let state,previous=1,largestStep=0,still=0,maxStill=0;
  for(let now=4;now<3500;now+=10) {
    while(packets[0]?.at<=now) {
      const packet=packets.shift(); state=packet.state; t.observe(state,{now:packet.at});
    }
    const {x}=pose(t.update(state,{now}));
    if(now>1000) {
      assert.ok(x<=state.players[0].x);
      largestStep=Math.max(largestStep,x-previous);
      still=x-previous<.001?still+10:0;
      maxStill=Math.max(still,maxStill);
    }
    previous=x;
  }
  assert.ok(largestStep<=.076,'burst speed capped at 1.5 times normal');
  assert.ok(maxStill<=30,'remote standstill lasted '+maxStill+' ms');
});

test('an established jitter reserve survives a slightly late consecutive server tick', () => {
  const timeline=createMotionTimeline();
  const state=(tick,x)=>snapshot({tick,players:[player({x,moveCooldownTicks:2})]});
  for(const [tick,at] of [[0,0],[1,100],[2,200],[3,450],[4,451],[5,500]]) timeline.observe(state(tick,1),{now:at});
  const first=state(6,2); timeline.observe(first,{now:600});
  const justBefore=pose(timeline.update(first,{now:901}));
  const next=state(7,3), received=pose(timeline.update(next,{now:902}));
  assert.ok(Math.abs(justBefore.x-received.x)<.02);
  assert.ok(received.x<2,'still finishing the first confirmed step');
  assert.ok(pose(timeline.update(next,{now:930})).x>received.x);
});

test('remote capture stops the walking pose and settles buffered movement on the rescue cell in 100ms', () => {
  const timeline=createMotionTimeline();
  const state=(tick,bubbleTicks=0)=>snapshot({tick,players:[player({x:tick+1,bubbleTicks})]});
  for(const [tick,at] of [[0,0],[1,100],[2,200],[3,450],[4,451],[5,500]]) timeline.observe(state(tick),{now:at});
  const before=pose(timeline.update(state(5),{now:599})),trap=state(6,18);
  const hit=pose(timeline.update(trap,{now:600}));
  assert.equal(hit.bubble,true);
  assert.equal(hit.moving,false);
  assert.equal(hit.walkWeight,0);
  assert.ok(Math.abs(before.x-hit.x)<.04);
  assert.ok(pose(timeline.update(trap,{now:640})).x>hit.x);
  assert.equal(pose(timeline.update(trap,{now:700})).x,7);
});

test('ordinary delivery jitter does not plant remote feet or pulse their speed on a lap', () => {
  for (const cooldown of [1, 2]) {
    const run = measureRemoteRun(createMotionTimeline, cooldown);
    assert.equal(run.walkInterruptions, 0);
    assert.equal(run.totalStoppedMs, 0);
    assert.ok(run.p95RelativeSpeedError < .1);
    assert.ok(run.maxLeadTiles < 1e-6, 'never extrapolate a remote player');
    assert.equal(run.offCorridor, false, 'preserve every confirmed corner');
  }
});
