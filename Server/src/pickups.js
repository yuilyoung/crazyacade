import { characterTraitsEnabled } from '../public/character-traits.js';
import { awardScore, rescuePlayer } from "./combat.js";
const TYPES = ['orb', 'wave', 'dash', 'pin', 'dart'];
const PICKUP_STAT = { orb: 'maxOrbs', wave: 'range', dash: 'speedLevel', pin: 'pin', dart: 'darts', needle: 'rescueNeedles' };
const key = (x, y) => `${x},${y}`;

// Start with the same detours for both sides. Duel spawns are diagonal,
// while team spawns face one another across the board. Speed stays in crates.
export function placeStartingPickups(room) {
  if (!room.itemMode || room.training || room.dailyCourse) return;
  const { width, height } = room.arena;
  const team = room.mode === 'team';
  function pair(x, y, type) {
    const otherX = width - 1 - x, otherY = team ? y : height - 1 - y;
    const a = key(x, y), b = key(otherX, otherY);
    if (room.solid.has(a) || room.solid.has(b) || room.soft.has(a) || room.soft.has(b)) return;
    room.items.set(a, { x, y, type });
    room.items.set(b, { x: otherX, y: otherY, type });
  }
  if (team) {
    pair(3, 5, 'orb');
    pair(3, height - 6, 'orb');
    pair(6, 3, 'wave');
    pair(6, height - 4, 'wave');
  } else {
    pair(5, 3, 'orb');
    pair(5, height - 4, 'wave');
  }
}

// Drops are decided only by the authoritative server when a soft block breaks.
export function dropPickup(room, x, y, random = Math.random) {
  if (room.itemMode === false || random() >= 0.55) return null;
  const item = { x, y, type: TYPES[Math.floor(random() * TYPES.length)] };
  room.items.set(key(x, y), item);
  return item;
}

export function applyItemEffect(player, type) {
  switch (type) {
    case 'orb': player.maxOrbs = Math.min(player.maxOrbs + 1, 5); break;
    case 'wave': player.range = Math.min(player.range + 1, 7); break;
    case 'dash': player.dash = true; player.speedLevel = 1; break;
    case 'pin': player.pin = true; break;
    case 'dart': player.darts = Math.min((player.darts ?? 0) + 1, 3); break;
    case 'needle': player.rescueNeedles = 1; break;
  }
}

export function collectPickup(room, player) {
  if (room.itemMode === false || !player.alive || player.bubbleTicks > 0) return null;
  const cell = key(player.x, player.y);
  const item = room.items.get(cell);
  if (!item) return null;
  room.items.delete(cell);
  const field = PICKUP_STAT[item.type];
  const before = Number(player[field] ?? 0);
  applyItemEffect(player, item.type);
  if (player.characterId === 'bibi' && characterTraitsEnabled(room) && !player.speedLevel) {
    player.quickStepsUntil = room.tick + 20;
    player.traitActivations++;
  }
  player.itemsCollected = (player.itemsCollected ?? 0) + 1;
  const value = Number(player[field]);
  if (field && Number.isSafeInteger(value)) {
    const receipt = { seq: player.itemsCollected, tick: room.tick, type: item.type, value, increased: value > before };
    (player.recentPickups ??= []).push(receipt);
    if (player.recentPickups.length > 3) player.recentPickups.shift();
  }
  awardScore(player, 10);
  return item.type;
}

export function rescueAdjacent(room, rescuer) {
  if (room.mode !== 'team' || !rescuer.alive || rescuer.bubbleTicks > 0) return;
  for (const player of room.players.values()) {
    if (player !== rescuer && player.alive && player.team === rescuer.team && player.bubbleTicks > 0 &&
        Math.abs(player.x - rescuer.x) + Math.abs(player.y - rescuer.y) <= 1) rescuePlayer(room, rescuer, player);
  }
}

export function hitPlayer(player, tick, attackerId) {
  // Own water must not spend a pin or suppress another owner's hit this tick.
  if (attackerId != null && attackerId === player.id) return;
  if (!player.alive || player.bubbleTicks > 0 || (tick !== undefined && (player.lastHitTick === tick || tick < (player.immuneUntil ?? 0)))) return;
  player.lastHitTick = tick;
  if (player.pin) { player.pin = false; return; }
  player.bubbleTicks = 20;
  player.bubbleSourceId = attackerId ?? null;
}
