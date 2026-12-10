// A 10 Hz snapshot feed and a separate display clock. This fixture measures
// presentation alone. It has no timers, browser dependencies or wall-clock noise.
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const FRAME_MS = 5;
const DELIVERY_MS = [0, 24, 8, 31, 2, 21, 5];

function snapshot(tick, x, y, cooldown = 2) {
  return {
    roomId: 'test', matchId: 'steering', round: 1, mapId: 'festival', phase: 'playing', mode: 'duel', tick,
    players: [{id: 'runner', x, y, moveCooldownTicks: cooldown, alive: true, connected: true, bubbleTicks: 0}],
    solid: [], soft: [], orbs: [], waves: [],
  };
}

// The Festival test corridor is a 10 x 4 rectangle, traversed counterclockwise.
function alongLap(step) {
  const position = step % 28;
  if (position <= 10) return [1 + position, 1];
  if (position <= 14) return [11, 1 + position - 10];
  if (position <= 24) return [11 - (position - 14), 5];
  return [1, 5 - (position - 24)];
}

export function measureRemoteRun(createTimeline, cooldown) {
  const timeline = createTimeline();
  let state, previous, nextTick = 0, stoppedMs = 0, longestStopMs = 0, totalStoppedMs = 0;
  let walkInterruptions = 0, distanceDrawn = 0, maxLeadTiles = 0, offCorridor = false;
  const speedErrors = [];
  for (let now = 0; now <= 4600; now += FRAME_MS) {
    const arrival = nextTick * 100 + DELIVERY_MS[nextTick % DELIVERY_MS.length];
    if (arrival <= now) {
      const [x, y] = alongLap(Math.floor(nextTick / cooldown));
      state = snapshot(nextTick, x, y, cooldown);
      timeline.observe(state, {now: arrival});
      nextTick++;
    }
    const drawn = timeline.update(state, {now}).players.get('runner');
    const travel = previous ? Math.abs(drawn.x - previous.x) + Math.abs(drawn.y - previous.y) : 0;
    distanceDrawn += travel;
    maxLeadTiles = Math.max(maxLeadTiles, distanceDrawn - Math.floor(state.tick / cooldown));
    offCorridor ||= !((drawn.x === 1 || drawn.x === 11 || drawn.y === 1 || drawn.y === 5) &&
      drawn.x >= 1 && drawn.x <= 11 && drawn.y >= 1 && drawn.y <= 5);
    if (now >= 650) {
      if (travel < 0.000001) {
        stoppedMs += FRAME_MS;
        totalStoppedMs += FRAME_MS;
        longestStopMs = Math.max(longestStopMs, stoppedMs);
      } else {
        stoppedMs = 0;
      }
      if (previous.moving && !drawn.moving) walkInterruptions++;
      speedErrors.push(Math.abs(1 - travel * cooldown * 100 / FRAME_MS));
    }
    previous = drawn;
  }
  speedErrors.sort((a, b) => a - b);
  return {totalStoppedMs, longestStopMs, walkInterruptions, maxLeadTiles, offCorridor,
    p95RelativeSpeedError: speedErrors[Math.floor(speedErrors.length * .95)]};
}

function localView(state) {
  return {snapshot: state, me: state.players[0], playerId: 'runner', canInput: true, connection: 'connected',
    settings: {movementMode: 'continuous'}};
}

// A return command reaches the server while the last outward acknowledgement
// is still in flight. It arrives 280ms into the return, followed by two bunched ticks.
export function measureLateReverse(createMovement) {
  const movement = createMovement();
  const receipts = new Map([[100, [1, 2]], [200, [2, 2]], [280, [3, 2]], [530, [4, 1]], [545, [5, 1]],
    [565, [6, 2]], [690, [7, 3]]]);
  let current = localView(snapshot(0, 3, 1)), previousX, backwardTiles = 0;
  movement.update(current, current.me, 0);
  movement.press('left', current, 0);
  for (let now = 0; now <= 800; now += FRAME_MS) {
    if (receipts.has(now)) {
      const [tick, x] = receipts.get(now);
      current = localView(snapshot(tick, x, 1));
      movement.observe(current, now);
    }
    if (now === 180 || now === 225) movement.press('left', current, now, 'repeat');
    if (now === 250) movement.press('right', current, now);
    if (now >= 305 && (now - 305) % 80 === 0) movement.press('right', current, now, 'repeat');
    const drawn = movement.update(current, current.me, now, {direction: now < 250 ? 'left' : 'right'});
    if (now >= 320) {
      if (previousX !== undefined) backwardTiles += Math.max(0, previousX - drawn.x);
      previousX = drawn.x;
    }
  }
  return {backwardTiles, finalX: previousX};
}

export function measureWallTurn(createMovement) {
  const movement = createMovement();
  function view(tick, x, y) {
    const state = snapshot(tick, x, y);
    state.solid = ['3,4'];
    return localView(state);
  }
  let current = view(0, 3, 3), previous, backwardTiles = 0, turnLatencyMs = null, cutCorner = false;
  for (let now = 0; now <= 450; now += FRAME_MS) {
    if (now === 0) {
      movement.update(current, current.me, now);
      movement.press('right', current, now);
    }
    if (now === 85) movement.press('up', current, now);
    if (now === 155 || now === 255 || now === 355) {
      current = view((now - 55) / 100, 4, now === 355 ? 4 : 3);
      movement.observe(current, now);
    }
    if (now === 230) movement.press('up', current, now, 'repeat');
    if (now === 300) movement.press('up', current, now, 'release');
    const direction = now < 85 ? 'right' : now < 300 ? 'up' : null;
    const drawn = movement.update(current, current.me, now, {direction});
    if (previous) backwardTiles += Math.max(0, previous.x - drawn.x);
    if (drawn.y > 3.002) {
      turnLatencyMs ??= now - 85;
      cutCorner ||= drawn.x < 4;
    }
    previous = drawn;
  }
  return {backwardTiles, turnLatencyMs, cutCorner, finalPosition: [previous.x, previous.y]};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const root = process.argv[2] ?? fileURLToPath(new URL('../../../', import.meta.url));
  const load = name => import(pathToFileURL(path.resolve(root, 'Server/public', name + '.js')));
  const {createMotionTimeline} = await load('motion-timeline');
  const {createLocalMovement} = await load('local-movement');
  console.log(JSON.stringify({samplePeriodMs: FRAME_MS, inboundDelayMs: DELIVERY_MS,
    wallTurn: measureWallTurn(createLocalMovement), lateReverse: measureLateReverse(createLocalMovement),
    remote100msStride: measureRemoteRun(createMotionTimeline, 1),
    remote200msStride: measureRemoteRun(createMotionTimeline, 2)}, null, 2));
}
