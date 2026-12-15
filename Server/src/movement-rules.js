import { insideArena } from '../public/arena-geometry.js';

const deltas = new Map([
  ['up', Object.freeze([0, 1])], ['down', Object.freeze([0, -1])],
  ['left', Object.freeze([-1, 0])], ['right', Object.freeze([1, 0])]
]);

export function movementDelta(action) {
  return deltas.get(action);
}

// No input, clocks or player mutations here. Only a destination and its collision class.
export function resolveGridStep(room, x, y, [dx, dy]) {
  const nextX = x + dx, nextY = y + dy;
  const cell = `${nextX},${nextY}`;
  if (!insideArena(room, nextX, nextY) || room.solid.has(cell) || room.soft.has(cell)) {
    return { x: nextX, y: nextY, blocked: 'wall' };
  }
  return { x: nextX, y: nextY, blocked: room.orbs.has(cell) ? 'orb' : null };
}
