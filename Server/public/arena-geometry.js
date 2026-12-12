/** Shared, DOM-free board geometry. Missing or invalid descriptors stay legacy. */
export const LEGACY_ARENA = Object.freeze({ width: 13, height: 11 });
export const DUEL_ARENA = Object.freeze({ width: 15, height: 13 });
export const TEAM_ARENA = Object.freeze({ width: 19, height: 15 });
export const CANAL_ARENA = Object.freeze({ width: 23, height: 15 });
const previousCanal = Object.freeze({ width: 21, height: 13 });

export function resolveArena(value) {
  const arena = value && typeof value === 'object' && 'arena' in value ? value.arena : value;
  if (arena?.height === TEAM_ARENA.height) {
    if (arena.width === TEAM_ARENA.width) return TEAM_ARENA;
    if (arena.width === CANAL_ARENA.width) return CANAL_ARENA;
  } else if (arena?.height === DUEL_ARENA.height) {
    if (arena.width === DUEL_ARENA.width) return DUEL_ARENA;
    if (arena.width === previousCanal.width) return previousCanal;
  }
  return LEGACY_ARENA;
}

export function arenaForMode(mode, training = false, mapId) {
  if (training) return LEGACY_ARENA;
  if (mode === 'duel') return DUEL_ARENA;
  if (mode !== 'team') return LEGACY_ARENA;
  return mapId === 'canal' ? CANAL_ARENA : TEAM_ARENA;
}

export function arenaCenter(value) {
  const { width, height } = resolveArena(value);
  return { x: (width - 1) / 2, y: (height - 1) / 2 };
}

export function arenaBases(value) {
  const { width } = resolveArena(value), { y } = arenaCenter(value);
  return { blue: { x: 1, y }, pink: { x: width - 2, y } };
}

export function insideArena(value, x, y) {
  const { width, height } = resolveArena(value);
  return Number.isFinite(x) && Number.isFinite(y) && x > 0 && x < width - 1 && y > 0 && y < height - 1;
}

// Both teams get the same four starts. Keep the middle lane free for relay bases.
const starts = new Map(), gates = new Map();
for (const arena of [LEGACY_ARENA, DUEL_ARENA, TEAM_ARENA, CANAL_ARENA, previousCanal]) {
  const { x, y } = arenaCenter(arena);
  const inner = arena === LEGACY_ARENA ? 3 : 4;
  const rows = [1, inner, arena.height - 1 - inner, arena.height - 2];
  starts.set(arena, Object.freeze([1, arena.width - 2].flatMap(column =>
    rows.map(row => Object.freeze([column, row])))));
  gates.set(arena, Object.freeze([
    Object.freeze({ id: 'a', cells: Object.freeze([`${x - 2},${y}`, `${x + 2},${y}`]) }),
    Object.freeze({ id: 'b', cells: Object.freeze([`${x},${y - 2}`, `${x},${y + 2}`]) })
  ]));
}

export function spawnPoints(value) {
  return starts.get(resolveArena(value));
}

export function tideGateGroups(value) {
  return gates.get(resolveArena(value));
}
