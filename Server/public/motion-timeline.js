import { pickupLabel } from './pickup-feedback.js';
import { resolveArena } from './arena-geometry.js';
const TICK_MS = 100;
const MAX_MOVE_MS = 250;
const MAX_MOVE_POINTS = 8;
const RECEIVE_GAP_MS = 300;
const MAX_PLAYOUT_RESERVE_MS = 200;
const MAX_PLAYERS = 8;
const MAX_EFFECTS = 128;
const DURATIONS = { place: 160, explode: 450, break: 380, pickup: 600, hit: 200, rescue: 650, death: 420, spawn: 500, dart: 200, pass: 250 };
const PLAYER_FIELDS = 'id name team characterId skinId orbSkinId friendId isBot x y alive bubbleTicks maxOrbs range dash pin speedLevel moveCooldownTicks darts facing score bombsPlaced wallHits itemsCollected rescues deliveries passes interceptions respawnTicks connected reconnectRemainingMs'.split(' ');
const key = value => `${value.x},${value.y}`;
const emptyFrame = () => ({ players: new Map(), orbs: new Map(), waves: new Map(), effects: [] });

function copyPlayer(player) {
  const copy = {};
  for (const field of PLAYER_FIELDS) if (Object.hasOwn(player, field)) copy[field] = player[field];
  return copy;
}

function tiles(values = [], limit) {
  const result = new Map();
  for (const tile of values) {
    if (!Number.isFinite(tile.x) || !Number.isFinite(tile.y)) continue;
    result.set(key(tile), { x: tile.x, y: tile.y, ttl: tile.ttl, type: tile.type, range: tile.range, orbSkinId: tile.orbSkinId, origin: tile.origin });
    if (result.size === limit) break;
  }
  return result;
}

function paths(values = []) {
  const result = new Map();
  for (const path of values) {
    const copy = { x: path.x, y: path.y, dx: path.dx, dy: path.dy, length: path.length, interception: path.interception, ttl: path.ttl };
    const id = JSON.stringify([path.fromId, path.toId, copy.x, copy.y, copy.dx, copy.dy, copy.length, copy.interception]);
    // Identical simultaneous paths need only one decorative projectile.
    const previous = result.get(id);
    if (!previous || copy.ttl > previous.ttl) result.set(id, copy);
    if (result.size === MAX_EFFECTS) break;
  }
  return result;
}

function capture(snapshot) {
  const arena = resolveArena(snapshot), tileLimit = arena.width * arena.height;
  const players = new Map();
  for (const player of snapshot.players || []) {
    players.set(player.id, copyPlayer(player));
    if (players.size === MAX_PLAYERS) break;
  }
  const training = snapshot.training;
  return {
    players, orbs: tiles(snapshot.orbs,tileLimit), waves: tiles(snapshot.waves,tileLimit), items: tiles(snapshot.items,tileLimit),
    soft: new Set((snapshot.soft || []).slice(0, tileLimit)),
    darts: paths(snapshot.dartEffects), passes: paths(snapshot.relay?.passEffects),
    tick: snapshot.tick, phase: snapshot.phase,
    boundary: JSON.stringify([snapshot.roomId, snapshot.matchId, snapshot.round, snapshot.mapId, snapshot.mode, snapshot.ruleSet, arena.width, arena.height,
      training?.mode, training?.stage, training?.attempts, training?.completed, training?.status])
  };
}

const distance = (from, to) => Math.abs(to.x - from.x) + Math.abs(to.y - from.y);

function corridorCell(from, to, step) {
  return `${from.x + Math.sign(to.x - from.x) * step},${from.y + Math.sign(to.y - from.y) * step}`;
}
function isBlocked(cell, snapshot, current) {
  return snapshot.solid?.includes(cell) || current.soft.has(cell) || current.orbs.has(cell);
}

function confirmedCorner(prior, player, ticks, snapshot, current) {
  const horizontalFirst = {x:player.x,y:prior.y}, verticalFirst = {x:prior.x,y:player.y};
  let corner;
  if (ticks === 2) {
    // Two cells in two server ticks means both inputs moved: unlike an idle
    // or blocked tick, the final facing identifies the last successful step.
    if (player.facing === (player.y > prior.y ? 'up' : 'down')) corner = horizontalFirst;
    if (player.facing === (player.x > prior.x ? 'right' : 'left')) corner = verticalFirst;
  }
  if (!corner) {
    // In three ticks there still isn't time for a detour. Only a permanent
    // wall rules out a corner: crates, bombs and tide gates can change.
    const permanentWall = point => {
      const cell = key(point);
      return snapshot.solid?.includes(cell) && !snapshot.mapFeatures?.gates?.some(gate => gate.cells.includes(cell));
    };
    if (permanentWall(horizontalFirst)) corner = verticalFirst;
    else if (permanentWall(verticalFirst)) corner = horizontalFirst;
  }
  return corner && !isBlocked(key(corner), snapshot, current) ? [corner] : null;
}

// A direct route needs no intermediate points. Null means the path is unknown.
const DIRECT = Object.freeze([]);
function confirmedRoute(prior, player, ticks, snapshot, current) {
  const steps = distance(prior, player);
  if (steps === 1) return DIRECT;
  const cooldown = player.moveCooldownTicks;
  if ((steps !== 2 && steps !== 3) || (ticks !== 2 && ticks !== 3) ||
      (cooldown !== 1 && cooldown !== 2) || prior.moveCooldownTicks !== cooldown ||
      steps > Math.ceil(ticks / cooldown) ||
      snapshot.training || prior.bubbleTicks || player.bubbleTicks) return null;
  if (prior.x !== player.x && prior.y !== player.y) {
    return steps === 2 ? confirmedCorner(prior, player, ticks, snapshot, current) : null;
  }
  for (let step = 1; step < steps; step++) {
    if (isBlocked(corridorCell(prior, player, step), snapshot, current)) return null;
  }
  return DIRECT;
}

// Traverse only already confirmed cardinal segments, including a turn's corner.
function sampleMove(move, now) {
  const progress = Math.max(0, Math.min(1, (now - move.startMs) / move.durationMs));
  const travelled = move.distance * progress;
  let remaining = travelled;
  for (let index = 1; index < move.points.length; index++) {
    const from = move.points[index - 1], to = move.points[index], length = distance(from, to);
    if (remaining < length) {
      const fraction = remaining / length;
      return {
        x: from.x + (to.x - from.x) * fraction, y: from.y + (to.y - from.y) * fraction,
        nextIndex: index, moving: true, travelled,
        facing: to.x > from.x ? 'right' : to.x < from.x ? 'left' : to.y > from.y ? 'up' : 'down'
      };
    }
    remaining -= length;
  }
  return { ...move.points.at(-1), nextIndex: move.points.length, moving: false, travelled };
}

/** Presentation-only history. No timers, simulation state, DOM, or Canvas access. */
export function createMotionTimeline() {
  let previous = null, source = null, receivedAt = null, lastNow = null;
  let lastConnection = 'connected', lastHidden = false, sequence = 0;
  let lastLevel = 'full', lastReducedMotion = false;
  let tickMs = TICK_MS, cadenceTick = null, cadenceAt = null;
  let receiptOffsets = [], playoutOffset = null;
  let gait = new Map(), captures = new Map();
  let effects = [], moves = new Map(), orbStarts = new Map(), waveStarts = new Map();

  function reset() {
    previous = null; source = null; receivedAt = null; lastNow = null;
    lastConnection = 'connected'; lastHidden = false;
    lastLevel = 'full'; lastReducedMotion = false;
    tickMs = TICK_MS; cadenceTick = null; cadenceAt = null;
    gait.clear(); captures.clear();
    effects = []; moves = new Map(); orbStarts = new Map(); waveStarts = new Map();
  }

  function add(kind, position, now, extra = {}) {
    effects.push({ id: `motion-${++sequence}`, kind, x: position.x, y: position.y, startMs: now, durationMs: DURATIONS[kind], ...extra });
    if (effects.length > MAX_EFFECTS) effects.splice(0, effects.length - MAX_EFFECTS);
  }

  function baseline(current, now) {
    effects = []; moves.clear(); gait.clear(); captures.clear();
    tickMs = TICK_MS; cadenceTick = current.tick; cadenceAt = now;
    receiptOffsets = [now-current.tick*TICK_MS]; playoutOffset=null;
    orbStarts = new Map([...current.orbs.keys()].map(cell => [cell, now - DURATIONS.place]));
    waveStarts = new Map([...current.waves.keys()].map(cell => [cell, now - DURATIONS.explode]));
  }

  function observeCadence(current, now) {
    if (!(current.tick > cadenceTick)) return;
    // Arrival offset uses only differences between the server tick and the
    // local monotonic clock. A recent window distinguishes a jittery link from
    // steady delivery and bounds the presentation delay for remote actors.
    receiptOffsets.push(now-current.tick*TICK_MS);
    if(receiptOffsets.length>16) receiptOffsets.shift();
    const early=Math.min(...receiptOffsets), variation=Math.max(...receiptOffsets)-early;
    // A missed display frame plants a fast runner's feet. Look for late AND
    // early intervals so a server with a different steady cadence stays paced
    // by its real tick interval instead of building a jitter reserve.
    const offsetSwings = receiptOffsets.slice(1).map((offset, i) => offset - receiptOffsets[i]);
    const unevenDelivery = Math.max(...offsetSwings) >= 2 && Math.min(...offsetSwings) <= -2;
    const targetOffset=receiptOffsets.length>=4 && variation>=4 && unevenDelivery
      ? early+Math.min(MAX_PLAYOUT_RESERVE_MS,variation+16) : null;
    // When a late packet leaves the window, giving back its whole reserve on
    // one tick abruptly accelerates a runner. Release at most 4 ms per tick.
    const floor = targetOffset ?? early;
    if (playoutOffset !== null && playoutOffset > floor) {
      playoutOffset = Math.min(early + MAX_PLAYOUT_RESERVE_MS,
        Math.max(floor, playoutOffset - 4 * (current.tick - cadenceTick)));
    } else playoutOffset = targetOffset;
    const observed = (now - cadenceAt) / (current.tick - cadenceTick);
    // Ignore bunched packets and isolated stalls; neither changes server speed.
    if (observed >= 75 && observed <= 150) tickMs += (observed - tickMs) * .2;
    cadenceTick = current.tick; cadenceAt = now;
  }

  function beginMove(id, prior, player, now, tick, corners) {
    const active = moves.get(id), sample = active && sampleMove(active, now);
    const points = sample?.moving
      ? [{ x: sample.x, y: sample.y }, ...active.points.slice(sample.nextIndex)]
      : [{ x: prior.x, y: prior.y }];
    points.push(...corners, { x: player.x, y: player.y });
    // A burst must not retain an unbounded trail of old server positions.
    if (points.length > MAX_MOVE_POINTS) { moves.delete(id); return; }
    const cooldown = [1, 2].includes(player.moveCooldownTicks)
      ? player.moveCooldownTicks : player.speedLevel > 0 ? 1 : 2;
    const length=points.slice(1).reduce((total,point,index)=>total+distance(points[index],point),0);
    const stride=Math.min(MAX_MOVE_MS,tickMs*cooldown);
    const deadline=playoutOffset===null ? now+stride : (tick+cooldown)*TICK_MS+playoutOffset;
    // Retain every confirmed corner on a burst while limiting catch-up speed.
    const durationMs=Math.max(length*stride/1.5,Math.min(stride+MAX_PLAYOUT_RESERVE_MS,deadline-now));
    const walkOffset = sample ? active.walkOffset + sample.travelled : gait.get(id)?.distance ?? 0;
    const crossings = active?.crossings?.filter(crossing => crossing.exitDistance > walkOffset) ?? [];
    const steps = distance(prior, player);
    for (let step = 1; step < steps; step++) {
      // A gate can close after the server crosses it but before this pose
      // leaves it. Keep each intermediate cell's exit across later turns.
      const cell = corners.length ? key(corners[step-1]) : corridorCell(prior, player, step);
      crossings.push({cell, exitDistance:walkOffset + length - steps + step + .5});
    }
    moves.set(id, {
      points, crossings, walkOffset, startMs: now, durationMs, distance:length,
      gaitStart: sample ? active.gaitStart : gait.get(id)?.endedAt >= now - 30 ? gait.get(id).start : now
    });
  }

  function settleCapture(id, now) {
    const move=moves.get(id);
    if(!move || move.startMs+move.durationMs-now<=TICK_MS) return;
    const current=sampleMove(move,now);
    move.points=[{x:current.x,y:current.y},...move.points.slice(current.nextIndex)];
    move.distance-=current.travelled;
    move.walkOffset+=current.travelled;
    move.startMs=now;
    move.durationMs=TICK_MS;
  }

  function syncTiles(current, now, gameplay) {
    const nextOrbs = new Map(), nextWaves = new Map();
    for (const [cell, orb] of current.orbs) {
      nextOrbs.set(cell, orbStarts.get(cell) ?? now);
      if (gameplay && !previous.orbs.has(cell)) add('place', orb, now);
    }
    for (const [cell, wave] of current.waves) {
      const prior = previous.waves.get(cell);
      const restarted = prior && current.tick + wave.ttl > previous.tick + prior.ttl;
      nextWaves.set(cell, restarted ? now : waveStarts.get(cell) ?? now);
      if (!gameplay) continue;
      const planted = previous.orbs.get(cell);
      const disappeared = planted && !current.orbs.has(cell);
      // An authoritative new center can arrive between two snapshots of an
      // empty cell. Older servers only confirm a blast when a planted orb vanishes.
      if (disappeared || (wave.origin && (!prior?.origin || restarted))) {
        const skin = wave.origin ? wave.orbSkinId : planted.orbSkinId;
        add('explode', wave, now, {range: planted?.range, orbSkinId: skin ?? 'bubble'});
      }
    }
    if (gameplay) {
      for (const cell of previous.soft) if (!current.soft.has(cell) && current.waves.has(cell)) add('break', current.waves.get(cell), now);
    }
    orbStarts = nextOrbs; waveStarts = nextWaves;
  }

  function closedCrossing(move, now, snapshot, current) {
    if (!move?.crossings.length) return false;
    const walked = move.walkOffset + sampleMove(move, now).travelled;
    return move.crossings.some(({cell, exitDistance}) => walked < exitDistance && isBlocked(cell, snapshot, current));
  }

  function syncPlayers(snapshot, current, now, gameplay, interpolate) {
    for (const id of moves.keys()) if (!current.players.has(id)) moves.delete(id);
    for (const id of gait.keys()) if (!current.players.has(id)) gait.delete(id);
    for (const id of captures.keys()) if (!current.players.has(id)) captures.delete(id);
    // A roster departure is not a death and must not retain a ghost or marker.
    effects = effects.filter(effect => !effect.playerId || current.players.has(effect.playerId));
    for (const [id, player] of current.players) {
      const prior = previous.players.get(id);
      if (!prior) continue;
      const changed = player.x !== prior.x || player.y !== prior.y;
      const respawn = !prior.alive && player.alive;
      const connectionChanged = (prior.connected === false) !== (player.connected === false);
      if (closedCrossing(moves.get(id), now, snapshot, current)) {
        moves.delete(id);
        gait.delete(id);
      } else if (changed || respawn || !player.alive || connectionChanged) {
        const route = changed && prior.alive && player.alive && !connectionChanged && player.connected !== false &&
          gameplay && interpolate && confirmedRoute(prior, player, current.tick - previous.tick, snapshot, current);
        if (route) {
          beginMove(id, prior, player, now, current.tick, route);
        }
        else { moves.delete(id); gait.delete(id); }
      }
      if (!player.bubbleTicks) captures.delete(id);
      if (!gameplay) continue;
      if (player.bubbleTicks > 0 && !(prior.bubbleTicks > 0)) {
        captures.set(id, now);
        settleCapture(id, now);
      }
      const extra = { playerId: id };
      if (prior.alive && !player.alive) add('death', player, now, extra);
      if (respawn) add('spawn', player, now, extra);
      if (prior.alive && player.alive) {
        if ((player.bubbleTicks > 0 && !(prior.bubbleTicks > 0)) || (prior.pin && !player.pin)) add('hit', player, now, extra);
        if (prior.bubbleTicks > 0 && !(player.bubbleTicks > 0) && current.phase === 'playing') add('rescue', player, now, extra);
        const collected = (player.itemsCollected ?? 0) - (prior.itemsCollected ?? 0);
        if (collected > 0) {
          const item = previous.items.get(key(player));
          const itemType = collected === 1 && item && !current.items.has(key(player)) && ['orb', 'wave', 'dash', 'pin', 'dart'].includes(item.type) ? item.type : undefined;
          add('pickup', player, now, { ...extra, ...(itemType ? { itemType, itemLabel: pickupLabel(itemType, player) } : {}) });
        }
      }
    }
  }

  function syncPaths(current, now) {
    for (const [kind, values, prior] of [['dart', current.darts, previous.darts], ['pass', current.passes, previous.passes]]) {
      for (const [id, path] of values) if (!prior.has(id) || path.ttl > prior.get(id).ttl) {
        const { dx, dy, length, interception } = path;
        add(kind, path, now, { dx, dy, length, ...(interception === undefined ? {} : { interception }) });
      }
    }
  }

  function project(now, interpolate) {
    effects = effects.filter(effect => now - effect.startMs < effect.durationMs);
    const frame = emptyFrame();
    for (const effect of effects) {
      const { startMs, ...copy } = effect;
      const ageMs = Math.max(0, now - startMs);
      frame.effects.push({ ...copy, ageMs, progress: ageMs / effect.durationMs });
    }
    const statuses = new Map();
    for (const effect of frame.effects) if (effect.playerId) {
      if (!statuses.has(effect.playerId)) statuses.set(effect.playerId, {});
      statuses.get(effect.playerId)[effect.kind] = effect.progress;
    }
    for (const [id, player] of previous.players) {
      const move = moves.get(id), sample = interpolate && move ? sampleMove(move, now) : null;
      const moving = Boolean(sample?.moving);
      if (!moving && move) {
        gait.set(id, { distance: move.walkOffset + move.distance, start: move.gaitStart, endedAt: move.startMs + move.durationMs });
        moves.delete(id);
      }
      const status = statuses.get(id) || {};
      const death = status.death ?? null;
      frame.players.set(id, {
        player: copyPlayer(player),
        x: moving ? sample.x : player.x,
        y: moving ? sample.y : player.y,
        facing: moving ? sample.facing : player.facing || 'up', moving: moving && !player.bubbleTicks,
        walkPhase: (moving ? move.walkOffset + sample.travelled : gait.get(id)?.distance ?? 0) * Math.PI * 2,
        walkWeight: moving && !player.bubbleTicks ? Math.min(1, Math.max(0, (now - move.gaitStart) / 40)) : 0,
        capture: captures.has(id) ? Math.min(1, Math.max(0, (now - captures.get(id)) / 400)) : null,
        bubble: Boolean(player.bubbleTicks > 0), hit: status.hit ?? null, rescue: status.rescue ?? null,
        spawn: status.spawn ?? null, death,
        alpha: player.alive ? 1 : death === null ? 0 : .6 * (1 - death)
      });
    }
    for (const [cell, start] of orbStarts) frame.orbs.set(cell, { ageMs: Math.max(0, now - start) });
    for (const [cell, start] of waveStarts) {
      const { x, y, orbSkinId = 'bubble', origin } = previous.waves.get(cell);
      frame.waves.set(cell, { x, y, orbSkinId, ...(origin && {origin:true}), ageMs: Math.max(0, now - start) });
    }
    return frame;
  }

  function observe(snapshot, { now = 0, connection = 'connected', reducedMotion = false, effects: level = 'full', hidden = false } = {}) {
    if (!snapshot) { reset(); return; }
    const fresh = snapshot !== source;
    const current = fresh || !previous ? capture(snapshot) : previous;
    const phaseReset = previous && current.phase !== previous.phase && !(previous.phase === 'playing' && current.phase === 'finished');
    const boundary = !previous || current.boundary !== previous.boundary || phaseReset ||
      now < lastNow || current.tick < previous.tick || now - receivedAt > RECEIVE_GAP_MS + (playoutOffset===null ? 0 : MAX_PLAYOUT_RESERVE_MS) ||
      hidden || lastHidden || connection !== 'connected' || connection !== lastConnection ||
      level !== lastLevel || Boolean(reducedMotion) !== lastReducedMotion;
    if (boundary) baseline(current, now);
    else if (fresh) {
      observeCadence(current, now);
      const gameplay = previous.phase === 'playing' && ['playing', 'finished'].includes(current.phase);
      syncTiles(current, now, gameplay);
      syncPlayers(snapshot, current, now, gameplay, !reducedMotion);
      if (gameplay) syncPaths(current, now);
    }
    if (fresh) receivedAt = now;
    previous = current; source = snapshot; lastNow = now; lastConnection = connection; lastHidden = hidden;
    lastLevel = level; lastReducedMotion = Boolean(reducedMotion);
    if (reducedMotion) { moves.clear(); gait.clear(); }
    if (level === 'minimal') effects = [];
  }

  function update(snapshot, options = {}) {
    observe(snapshot, options);
    return previous ? project(lastNow, !lastReducedMotion) : emptyFrame();
  }

  return { observe, update, reset };
}
