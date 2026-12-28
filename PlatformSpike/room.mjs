import { arenaForMode, spawnPoints } from '../Server/public/arena-geometry.js';
import { createLayout } from '../Server/src/catalog.js';
import { clearInput, movementAck, queueInput, stepMatch } from '../Server/src/match-engine.js';
import { initializeMapFeatures } from '../Server/src/map-features.js';
import { ruleFor } from '../Server/src/rules.js';

export const seats = Array.from({ length: 8 }, (_, index) => 'seat-' + index);
export const tickMs = 100;
const epoch = 1_770_000_000_000;

// Classic eight-human fixture. Disable random drops so the comparison is deterministic.
export function fixtureRoom() {
  const mode = 'team';
  const mapId = 'harbor';
  const arena = arenaForMode(mode, false, mapId);
  const room = {
    ...createLayout(mapId, mode, { arena }), mode, mapId, arena,
    id: 'local-eight-seat-replay', matchId: 'fixture-round-1', ruleSet: 'classic',
    practice: false, training: false, itemMode: false,
    tick: 0, phase: 'playing', result: null,
    players: new Map(), items: new Map(), orbs: new Map(), waves: [], dartEffects: []
  };
  const spawns = spawnPoints(room);
  for (const [slot, id] of seats.entries()) {
    const [x, y] = spawns[slot];
    room.players.set(id, {
      id, slot, team: slot < 4 ? 'blue' : 'pink', x, y, facing: 'up',
      isBot: false, connected: false, generation: 0, socket: null, alive: true,
      bubbleTicks: 0, maxOrbs: 1, activeOrbs: 0, range: 3, nextMoveTick: 0,
      score: 0, kills: 0, bombsPlaced: 0, wallHits: 0, itemsCollected: 0,
      darts: 0, dartsUsed: 0, rescues: 0, traitActivations: 0, cratesOpened: 0
    });
  }
  initializeMapFeatures(room);
  ruleFor(room).initialize(room);
  return room;
}

function socketFor(connected) {
  return connected ? { readyState: 1, OPEN: 1 } : null;
}

// Do not persist the transport stub. Workers storage preserves Map, Set and Infinity.
export function checkpoint(room) {
  const { players, ...game } = room;
  return {
    version: 1,
    game,
    players: [...players.values()].map(({ socket, ...player }) => player)
  };
}

export function restore(saved) {
  if (saved.version !== 1) throw new TypeError('Unknown fixture checkpoint');
  return {
    ...saved.game,
    players: new Map(saved.players.map(player => [
      player.id, { ...player, socket: socketFor(player.connected) }
    ]))
  };
}

export function connect(room, seat) {
  const player = room.players.get(seat);
  if (!player) throw new RangeError('Unknown fixture seat');
  player.generation++;
  player.connected = true;
  player.socket = socketFor(true);
  clearInput(player);
  return { seat, generation: player.generation };
}

export function disconnect(room, connection) {
  const player = room.players.get(connection.seat);
  if (!player || player.generation !== connection.generation) return false;
  player.connected = false;
  player.socket = null;
  clearInput(player);
  return true;
}

// A persisted connected bit cannot tell a worker restart from a sleeping object.
// Preserve a pending action only for a socket still attached to this exact seat generation.
export function reconcileSeats(room, attachments) {
  let changed = false;
  for (const player of room.players.values()) {
    if (!player.connected || attachments.some(a => a?.seat === player.id && a.generation === player.generation)) continue;
    disconnect(room, { seat: player.id, generation: player.generation });
    changed = true;
  }
  return changed;
}

function isFixtureInput(message) {
  if (!message || typeof message !== 'object' || Array.isArray(message)) return false;
  const { action, phase, moveSeq } = message;
  if (action === 'place_orb') return phase === undefined && moveSeq === undefined;
  return ['up', 'down', 'left', 'right'].includes(action) &&
    [undefined, 'repeat', 'release'].includes(phase) &&
    Number.isSafeInteger(moveSeq) && moveSeq > 0;
}

export function receive(room, connection, message) {
  const player = room.players.get(connection.seat);
  if (!player?.connected || player.generation !== connection.generation) return { accepted: false, reason: 'stale-generation' };
  if (room.phase !== 'playing') return { accepted: false, reason: 'round-ended' };
  if (!isFixtureInput(message)) return { accepted: false, reason: 'invalid-fixture-input' };
  if (message.moveSeq !== undefined && message.moveSeq <= (player.moveReceipt?.latest ?? 0)) {
    return { accepted: false, reason: 'duplicate-or-reordered', ack: movementAck(player) };
  }
  queueInput(player, message.action, message.phase, message.moveSeq);
  return { accepted: true, ack: movementAck(player) };
}

export function step(room) {
  if (room.phase !== 'playing') return;
  stepMatch(room, { now: epoch + (room.tick + 1) * tickMs });
  room.result = ruleFor(room).result(room);
  if (room.result) room.phase = 'finished';
}

export function battleState(room) {
  return {
    matchId: room.matchId, tick: room.tick, phase: room.phase, result: room.result,
    players: [...room.players.values()].map(p => ({
      id: p.id, x: p.x, y: p.y, connected: p.connected, facing: p.facing,
      alive: p.alive, bubbleTicks: p.bubbleTicks, ack: movementAck(p), score: p.score,
      activeOrbs: p.activeOrbs, bombsPlaced: p.bombsPlaced
    })),
    soft: [...room.soft], orbs: [...room.orbs.values()], waves: room.waves,
    map: room.mapFeatures
  };
}
