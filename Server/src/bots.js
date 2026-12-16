import { insideArena, resolveArena, arenaBases } from '../public/arena-geometry.js';
import { arenaHazards } from './hazards.js';
export { arenaHazards } from './hazards.js';
import { nextOrbRange } from './combat.js';
import { relayPassTarget } from './relay.js';
const DIRECTIONS = [
  { move: 'up', dx: 0, dy: 1 }, { move: 'right', dx: 1, dy: 0 },
  { move: 'down', dx: 0, dy: -1 }, { move: 'left', dx: -1, dy: 0 }
];
const DECISION_TICKS = 3;
const key = (x, y) => `${x},${y}`;
const distance = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
function blastCells(room, orb) {
  const cells = new Set([key(orb.x, orb.y)]);
  for (const { dx, dy } of DIRECTIONS) {
    for (let step = 1; step <= Math.min(7, orb.range ?? 3); step++) {
      const x = orb.x + dx * step, y = orb.y + dy * step, cell = key(x, y);
      if (!insideArena(room, x, y) || room.solid.has(cell)) break;
      cells.add(cell);
      if (room.soft.has(cell)) break;
    }
  }
  return cells;
}

function walkable(room, x, y) {
  const cell = key(x, y);
  return insideArena(room, x, y) && !room.solid.has(cell) && !room.soft.has(cell) && !room.orbs.has(cell);
}

// Each search visits an interior cell at most once.
function route(room, player, directions, canEnter, isGoal, maxSteps = (resolveArena(room).width - 2) * (resolveArena(room).height - 2)) {
  const queue = [{ x: player.x, y: player.y, steps: 0 }];
  const visited = new Set([key(player.x, player.y)]);
  for (let head = 0; head < queue.length; head++) {
    const current = queue[head];
    if (current.steps >= maxSteps) continue;
    for (const direction of directions) {
      const x = current.x + direction.dx, y = current.y + direction.dy, cell = key(x, y);
      const next = { x, y, steps: current.steps + 1, move: current.move ?? direction.move };
      if (visited.has(cell) || !walkable(room, x, y) || !canEnter(cell, next.steps)) continue;
      visited.add(cell);
      if (isGoal(next, cell)) return next;
      queue.push(next);
    }
  }
  return null;
}

function escape(room, player, directions, danger) {
  const delay = Math.max(0, (player.nextMoveTick ?? 0) - room.tick);
  return route(room, player, directions,
    (cell, steps) => !danger.waves.has(cell) &&
      (danger.deadlines.get(cell) ?? Infinity) > delay + steps * DECISION_TICKS,
    (_position, cell) => !danger.deadlines.has(cell), 6);
}

function dartRescue(room, player, directions, safe) {
  if (room.itemMode === false || !(player.darts > 0) || room.mode !== 'team') return null;
  for (const direction of directions) {
    for (let step = 1; step <= 7; step++) {
      const x = player.x + direction.dx * step, y = player.y + direction.dy * step, cell = key(x, y);
      if (!insideArena(room, x, y) || room.solid.has(cell) || room.soft.has(cell) || room.orbs.has(cell)) break;
      const target = [...room.players.values()].find(other => other !== player && other.alive && other.bubbleTicks > 0 && other.x === x && other.y === y);
      if (!target) continue;
      if (target.team === player.team) {
        if (player.facing === direction.move) return { useDart: true };
        const nx = player.x + direction.dx, ny = player.y + direction.dy;
        if (walkable(room, nx, ny) && safe(key(nx, ny))) return { move: direction.move, useDart: true };
      }
      break;
    }
  }
  return null;
}

function usefulBombInput(room, player, directions, allies, opponents) {
  const projectedOrb = { x: player.x, y: player.y, range: nextOrbRange(room, player), fuse: 20 };
  const projectedBlast = blastCells(room, projectedOrb);
  const usefulBomb = [...projectedBlast].some(cell => room.soft.has(cell)) ||
    opponents.some(other => projectedBlast.has(key(other.x, other.y)));
  const bombTurn = (Math.floor(room.tick / DECISION_TICKS) + (player.slot ?? 0)) % 4 === 0;
  if (usefulBomb && bombTurn && player.activeOrbs < player.maxOrbs &&
      room.tick >= (player.nextMoveTick ?? 0) && !room.orbs.has(key(player.x, player.y)) &&
      !allies.some(ally => projectedBlast.has(key(ally.x, ally.y)))) {
    const exit = escape(room, player, directions, arenaHazards(room, projectedOrb));
    if (exit) return { move: exit.move, placeOrb: true };
  }
  return null;
}

// Tactics only change the destination. Both styles use the ordinary movement,
// rescue, placement and escape rules, including the normal decision cadence.
function partnerInput(room, player, directions, safe, teammates, opponents) {
  const human = teammates[0];
  if (room.aiPartner.style === 'rescue' && human) {
    if (distance(player, human) > 2) {
      const escort = route(room, player, directions, safe, position => distance(position, human) <= 2);
      if (escort) return { move: escort.move };
    } else {
      const bomb = usefulBombInput(room, player, directions, teammates, opponents);
      if (bomb) return bomb;
      // Guard close by rather than chasing a distant pickup.
      const pickup = room.itemMode !== false && room.items.size && route(room, player, directions, safe,
        (position, cell) => distance(position, human) <= 2 && room.items.has(cell), 1);
      return pickup ? { move: pickup.move } : {};
    }
  }
  if (room.aiPartner.style === 'block' && opponents.length) {
    const range = nextOrbRange(room, player);
    const inLane = position => {
      if (!opponents.some(other => (other.x === position.x || other.y === position.y) && distance(position, other) <= range)) return false;
      const cells = blastCells(room, { x: position.x, y: position.y, range });
      return opponents.some(other => cells.has(key(other.x, other.y))) &&
        !teammates.some(ally => cells.has(key(ally.x, ally.y)));
    };
    if (inLane(player)) return usefulBombInput(room, player, directions, teammates, opponents) ?? {};
    const intercept = route(room, player, directions, safe, inLane);
    if (intercept) return { move: intercept.move };
  }
  // The path is sealed: let ordinary exploration and crate clearing open it.
  return null;
}

/** Decide ordinary inputs only. The caller applies cooldowns, combat, and items. */
export function decideBotInput(room, player) {
  if (!player.alive || player.bubbleTicks > 0) return {};
  // Rotate tie breaks slowly so bots explore without flickering direction every tick.
  const offset = ((player.slot ?? 0) + Math.floor(room.tick / 18)) % DIRECTIONS.length;
  const directions = [...DIRECTIONS.slice(offset), ...DIRECTIONS.slice(0, offset)];
  const danger = arenaHazards(room);
  const safe = cell => !danger.waves.has(cell) && !danger.deadlines.has(cell);
  if (!safe(key(player.x, player.y))) {
    const exit = escape(room, player, directions, danger);
    return exit ? { move: exit.move } : {};
  }

  const dart = dartRescue(room, player, directions, safe);
  if (dart) return dart;
  const partner = room.aiPartner && room.aiPartner.playerId === player.id;
  const allies = [...room.players.values()].filter(other => other !== player && other.alive &&
    room.mode === 'team' && other.team === player.team && other.bubbleTicks > 0);
  // Searching for an absent target would traverse the whole board for every bot.
  if (allies.length) {
    const rescue = route(room, player, directions, safe,
      position => allies.some(ally => distance(position, ally) <= 1));
    if (rescue) return { move: rescue.move };
    // Let a nearby rescue lane clear by the next decision instead of sealing it with a new orb.
    if (partner && room.aiPartner.style === 'rescue' && allies.some(ally =>
      distance(player, ally) <= 2 && ally.bubbleTicks > DECISION_TICKS &&
      room.waves.some(w => w.ttl > 0 && w.ttl <= DECISION_TICKS && distance(w, ally) <= 1))) return {};
  }

  if (['relay', 'harmony'].includes(room.ruleSet) && room.relay) {
    const carrier = room.players.get(room.relay.carrierId);
    const enemyCarrier = carrier && carrier.team !== player.team;
    if (carrier === player && room.tick >= (room.relay.nextPassTick ?? 0)) {
      const base = arenaBases(room)[player.team];
      for (const direction of directions) {
        const target = relayPassTarget(room, player, direction.move);
        if (target && target.team === player.team && safe(key(target.x, target.y)) && distance(target, base) < distance(player, base)) {
          return { face: direction.move, passStar: true };
        }
      }
    }
    if (enemyCarrier && blastCells(room, player).has(key(carrier.x, carrier.y))) {
      const interception = usefulBombInput(room, player, directions, allies, [carrier]);
      if (interception) return interception;
    }
    const target = carrier === player ? arenaBases(room)[player.team]
      : room.relay.star ?? (enemyCarrier ? carrier : null);
    if (target) {
      if (!enemyCarrier && distance(player, target) === 0) return {};
      const objective = route(room, player, directions, safe, position => distance(position, target) === 0);
      if (objective) return { move: objective.move };
    }
  }

  const teammates = partner ? [...room.players.values()].filter(other =>
    other !== player && other.alive && other.team === player.team) : allies;
  const opponents = [...room.players.values()].filter(other => other !== player && other.alive &&
    (room.mode !== 'team' || other.team !== player.team));
  if (partner && !allies.length) {
    // The simulation resolves blasts after the decision. Hold if the human is about to be hit.
    if (room.aiPartner.style === 'rescue' && teammates.some(ally =>
      distance(player, ally) <= 2 && danger.deadlines.get(key(ally.x, ally.y)) <= DECISION_TICKS)) return {};
    const tactic = partnerInput(room, player, directions, safe, teammates, opponents);
    if (tactic) return tactic;
  }

  if (room.itemMode !== false && room.items.size) {
    const pickup = route(room, player, directions, safe, (_position, cell) => room.items.has(cell));
    if (pickup) return { move: pickup.move };
  }

  const bomb = usefulBombInput(room, player, directions, teammates, opponents);
  if (bomb) return bomb;

  if (opponents.length) {
    const opponent = route(room, player, directions, safe,
      position => opponents.some(other => distance(position, other) <= 1));
    if (opponent) return { move: opponent.move };
  }
  if (room.soft.size) {
    const block = route(room, player, directions, safe,
      position => DIRECTIONS.some(({ dx, dy }) => room.soft.has(key(position.x + dx, position.y + dy))));
    if (block) return { move: block.move };
  }
  // With no reachable target, continue through a safe open route.
  for (const direction of directions) {
    const x = player.x + direction.dx, y = player.y + direction.dy;
    if (walkable(room, x, y) && safe(key(x, y))) return { move: direction.move };
  }
  return {};
}
