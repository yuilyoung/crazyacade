import { dropPickup, collectPickup, rescueAdjacent, hitPlayer } from './pickups.js';
import { awardScore, nextOrbRange, movementCooldown, fireDart, eliminatePlayer, releaseBubble } from './combat.js';
import { decideBotInput } from './bots.js';
import { dropRelayCarrier, passRelayStar } from './relay.js';
import { dropTrainingPickup, noteTrainingDartRescue, stepTrainingClock, syncTrainingClock } from './training.js';
import { ruleFor } from './rules.js';
import { stepMapFeatures } from './map-features.js';
import { insideArena } from '../public/arena-geometry.js';
import { characterTraitsEnabled } from '../public/character-traits.js';
import { canUseRescueNeedle } from '../public/practice-items.js';
const key = (x, y) => `${x},${y}`;
export function isConnected(player) { return player.isBot || Boolean(player.socket && player.socket.readyState === player.socket.OPEN); }
export function clearInput(player) { player.input = null; player.repeatInput = null; player.placeRequested = false; player.dartRequested = false; player.passRequested = false; }
export function useRescueNeedle(room, player) {
  if (!canUseRescueNeedle(room, player) || !isConnected(player)) return false;
  clearInput(player);
  player.rescueNeedles--;
  releaseBubble(room, player);
  return true;
}
// Each of the two movement slots can hold back the public watermark. Save
// the preceding received number, so even a jump in sequence IDs is safe.
export function movementAck(player) {
  const receipt = player.moveReceipt;
  if (!receipt) return 0;
  return Math.min(receipt.latest, player.input ? receipt.beforePress : Infinity,
    player.repeatInput ? receipt.beforeRepeat : Infinity);
}

function trackMovement(player, action, phase, sequence) {
  if (sequence !== undefined && (!Number.isSafeInteger(sequence) || sequence <= (player.moveReceipt?.latest ?? 0))) return false;
  if (!player.moveReceipt) {
    if (sequence === undefined) return true; // Legacy clients and bots need no receipt bookkeeping.
    player.moveReceipt = { latest: 0, beforePress: Infinity, beforeRepeat: Infinity };
  }
  const receipt = player.moveReceipt;
  const before = sequence === undefined ? Infinity : receipt.latest;
  if (phase === undefined) {
    receipt.beforePress = Math.min(before, player.input === action ? receipt.beforePress : Infinity,
      player.repeatInput === action ? receipt.beforeRepeat : Infinity);
  } else if (phase === 'repeat') {
    receipt.beforeRepeat = Math.min(before, player.repeatInput === action ? receipt.beforeRepeat : Infinity);
  }
  if (sequence !== undefined) receipt.latest = sequence;
  return true;
}

export function queueInput(player, action, phase, moveSeq) {
  if (["up", "down", "left", "right"].includes(action)) {
    if (phase !== undefined && phase !== 'repeat' && phase !== 'release') return;
    if (!trackMovement(player, action, phase, moveSeq)) return;
    // Keep one physical press through keyup and cooldown. A held continuation can be withdrawn.
    if (phase === undefined) { player.input = action; player.repeatInput = null; }
    else if (phase === 'repeat') player.repeatInput = action;
    else if (phase === 'release' && player.repeatInput === action) player.repeatInput = null;
    return;
  }
  if (phase !== undefined || moveSeq !== undefined) return;
  if (action === "place_orb") player.placeRequested = true;
  else if (action === "use_dart") player.dartRequested = true;
  else if (action === "pass_star") player.passRequested = true;
}
function isWalkable(room, x, y) { const c = key(x, y); return insideArena(room, x, y) && !room.solid.has(c) && !room.soft.has(c) && !room.orbs.has(c); }
function hit(room, player, ownerId) {
  hitPlayer(player, room.tick, ownerId);
  if (!player.alive || player.bubbleTicks > 0) dropRelayCarrier(room, player.id);
}
function wave(room, x, y, orb) {
  const { ownerId, orbSkinId = 'bubble' } = orb;
  room.waves.push({ x, y, ttl: 4, ownerId, orbSkinId, origin: x === orb.x && y === orb.y });
  room.items.delete(key(x, y));
  for (const p of room.players.values()) if (p.x === x && p.y === y) hit(room, p, ownerId);
}

// Simulation keeps each hit and its owner. Clients need one visible wave per
// cell; the freshest water wins, then a bomb's own center before crossing arms.
export function publicWaves(waves) {
  if (!waves.length) return [];
  const cells = new Map();
  for (const wave of waves) {
    const cell = key(wave.x, wave.y), prior = cells.get(cell);
    if (!prior || wave.ttl > prior.ttl || (wave.ttl === prior.ttl && wave.origin && !prior.origin)) {
      cells.set(cell, wave);
    }
  }
  return Array.from(cells.values(), ({ x, y, ttl, orbSkinId, origin }) => ({
    x, y, ttl, ...(orbSkinId && orbSkinId !== 'bubble' && { orbSkinId }), ...(origin && { origin: true })
  }));
}
function explode(room, orb) {
  if (!room.orbs.delete(key(orb.x, orb.y))) return;
  const owner = room.players.get(orb.ownerId); if (owner) owner.activeOrbs = Math.max(0, owner.activeOrbs - 1);
  wave(room, orb.x, orb.y, orb);
  for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) for (let step = 1; step <= orb.range; step++) {
    const x = orb.x + dx * step, y = orb.y + dy * step, cell = key(x, y);
    if (!insideArena(room, x, y) || room.solid.has(cell)) break;
    if (room.soft.delete(cell)) {
      awardScore(owner, 5);
      if (owner?.characterId === 'toto' && characterTraitsEnabled(room)) {
        owner.cratesOpened = (owner.cratesOpened ?? 0) + 1;
        if (owner.cratesOpened % 3 === 0 && owner.darts < 3) {
          owner.darts++;
          owner.traitActivations++;
        }
      }
      wave(room, x, y, orb);
      if (!dropTrainingPickup(room, x, y)) dropPickup(room, x, y);
      break;
    }
    const chained = room.orbs.get(cell); if (chained) explode(room, chained);
    wave(room, x, y, orb);
  }
}
function processInput(room, p) {
  if (!isConnected(p)) { clearInput(p); return; }
  const input = p.input ?? p.repeatInput, placeRequested = p.placeRequested, dartRequested = p.dartRequested, passRequested = p.passRequested;
  p.placeRequested = false; p.dartRequested = false; p.passRequested = false;
  if (!p.alive || p.bubbleTicks > 0) { clearInput(p); return; }
  const delta = { up: [0, 1], down: [0, -1], left: [-1, 0], right: [1, 0] }[input];
  if (delta) p.facing = input;
  if (placeRequested && p.activeOrbs < p.maxOrbs && !room.orbs.has(key(p.x, p.y))) {
    const range = nextOrbRange(room, p);
    if (range > p.range) p.traitActivations++;
    p.bombsPlaced++;
    const orb = { x: p.x, y: p.y, fuse: 20, range, ownerId: p.id, orbSkinId: p.orbSkinId ?? "bubble" };
    room.orbs.set(key(orb.x, orb.y), orb); p.activeOrbs++;
  }
  if (passRequested) passRelayStar(room, p);
  if (dartRequested) {
    const rescues = p.rescues;
    fireDart(room, p, orb => explode(room, orb));
    if (p.rescues > rescues) noteTrainingDartRescue(room, p);
  }
  if (delta && room.tick >= p.nextMoveTick && p.bubbleTicks === 0) {
    p.input = null;
    if (p.repeatInput === input) p.repeatInput = null;
    if (!isWalkable(room, p.x + delta[0], p.y + delta[1])) {
      const x=p.x+delta[0], y=p.y+delta[1], cell=key(x,y);
      if (!insideArena(room,x,y) || room.solid.has(cell) || room.soft.has(cell)) p.wallHits=(p.wallHits ?? 0)+1;
      return;
    }
    p.x += delta[0]; p.y += delta[1];
    p.nextMoveTick = room.tick + movementCooldown(p, room.tick);
    const hazard = room.waves.find(w => w.x === p.x && w.y === p.y);
    if (hazard) hit(room, p, hazard.ownerId);
    if (p.bubbleTicks > 0) return;
    collectPickup(room, p);
    p.nextMoveTick = room.tick + movementCooldown(p, room.tick);
    rescueAdjacent(room, p);
  }
}

/** Advance authoritative gameplay only. The caller owns sockets, room lifecycle and persistence.
 * Room data is still shared with the transport; this is an execution boundary, not full encapsulation.
 */
export function stepMatch(room, { resetPlayer, now = Date.now() } = {}) {
  room.tick++;
  stepTrainingClock(room, now);
  if (room.training?.status === 'ready') return;
  if (room.training?.mode === 'harmony' && room.training.status === 'retrying') {
    ruleFor(room).step(room, { resetPlayer }); syncTrainingClock(room, now); return;
  }
  stepMapFeatures(room);
  for (const p of room.players.values()) {
    if (p.isBot && !room.training && room.tick % 3 === 0) {
      const decision = decideBotInput(room, p);
      if (decision.face) p.facing = decision.face;
      queueInput(p, decision.move);
      if (decision.placeOrb) queueInput(p, 'place_orb');
      if (decision.useDart) queueInput(p, 'use_dart');
      if (decision.passStar) queueInput(p, 'pass_star');
    }
    processInput(room, p);
  }
  for (const orb of [...room.orbs.values()]) if (--orb.fuse <= 0) explode(room, orb);
  room.waves = room.waves.filter(w => --w.ttl > 0);
  room.dartEffects = room.dartEffects.filter(effect => --effect.ttl > 0);
  if (room.relay) room.relay.passEffects = room.relay.passEffects.filter(effect => --effect.ttl > 0);
  for (const p of room.players.values()) if (p.bubbleTicks > 0 && --p.bubbleTicks === 0) eliminatePlayer(room, p);
  ruleFor(room).step(room, { resetPlayer });
  syncTrainingClock(room, now);
}
