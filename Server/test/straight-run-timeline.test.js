import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMotionTimeline } from '../public/motion-timeline.js';

function snapshot(tick, x, cooldown, extra = {}) {
  return { roomId:'test', tick, phase:'playing', players:[{
    id:'runner', x, y:1, alive:true, connected:true, facing:'right', moveCooldownTicks:cooldown
  }], ...extra };
}

function* straightFrames(cooldown, offsets) {
  const timeline = createMotionTimeline();
  // Use the full-length lane of a 21-wide board. Reverse at each end and
  // measure the straight portions once both server and display have turned.
  let tick = 0, arrival = offsets[0], state, lastX, moves;
  for (let i = 0; i < 580; i++) {
    const now = i * (1000 / 60);
    while (arrival <= now) {
      moves = Math.floor(tick / cooldown) % 36;
      const x = 1 + (moves <= 18 ? moves : 36 - moves);
      state = snapshot(tick, x, cooldown, {arena:{width:21, height:13}});
      state.players[0].facing = moves <= 18 ? 'right' : 'left';
      timeline.observe(state, {now:arrival});
      tick++;
      arrival = Math.max(arrival + 1, tick * 100 + offsets[tick % offsets.length]);
    }
    const pose = timeline.update(state, {now}).players.get('runner');
    if (now > 1000 && moves % 18 > 3) {
      const sign = moves <= 18 ? 1 : -1;
      assert.ok((pose.x - state.players[0].x) * sign <= 0);
      yield { now, moving:pose.moving, speed:(pose.x - lastX) * sign * cooldown * 100 / (1000 / 60) };
    }
    lastX = pose.x;
  }
}

test('a held straight run keeps walking between snapshots with low-amplitude arrival jitter', () => {
  const offsets = [0, 5, 10, 6, 2, 9, 3, 7];
  for (const cooldown of [1, 2]) for (const {now, moving, speed} of straightFrames(cooldown, offsets)) {
    assert.ok(moving, `remote feet planted at ${now}ms`);
    assert.ok(speed > .9 && speed < 1.1, `relative speed ${speed} at ${now}ms`);
  }
});

test('aging an isolated delivery stall out of the jitter window does not abruptly speed up a straight run', () => {
  const offsets = [0,3,4,8,9,1,0,6,5,7,6,5,140,40,6,0,6,5,7,5,3,2,3,0];
  for (const cooldown of [1, 2]) for (const {now, speed} of straightFrames(cooldown, offsets)) {
    assert.ok(speed < 1.15, `relative catch-up speed ${speed} at ${now}ms`);
  }
});

test('three coalesced ticks of straight travel keep normal and fast runners on their known route', () => {
  for (const [cooldown, target] of [[2,4], [1,5]]) {
    const timeline = createMotionTimeline(), next = snapshot(8, target, cooldown);
    timeline.observe(snapshot(5, 2, cooldown), {now:500});
    const received = timeline.update(next, {now:795}).players.get('runner');
    assert.equal(received.x, 2, 'the receive callback does not teleport the actor');
    let prior = received.x;
    for (let now = 811; now <= 1099; now += 16) {
      const {x, y} = timeline.update(next, {now}).players.get('runner');
      assert.equal(y, 1);
      assert.ok(x >= prior && x - prior <= 16 / (cooldown * 100) * 1.52);
      prior = x;
    }
    assert.equal(prior, target);
  }
});

test('a three-tick recovery respects each intermediate obstacle and never guesses a turn', () => {
  for (const extra of [{solid:['3,1']}, {soft:['4,1']}, {orbs:[{x:4,y:1}]}]) {
    const timeline = createMotionTimeline(), state = snapshot(8, 5, 1);
    timeline.observe(snapshot(5, 2, 1), {now:500});
    assert.equal(timeline.update({...state, ...extra}, {now:795}).players.get('runner').x, 5);
    const closing = createMotionTimeline();
    closing.observe(snapshot(5, 2, 1), {now:500});
    closing.observe(state, {now:795});
    assert.equal(closing.update({...state, tick:9, ...extra}, {now:810}).players.get('runner').x, 5);
  }
  const turn = createMotionTimeline();
  turn.observe(snapshot(5, 2, 1), {now:500});
  const state = snapshot(8, 3, 1);
  state.players[0].y = 2;
  const {x, y, moving} = turn.update(state, {now:795}).players.get('runner');
  assert.deepEqual([x, y, moving], [3, 2, false]);
});
