import { activeTraitDetails, movementCooldown } from './combat.js';
import { isConnected, movementAck } from './match-engine.js';

// Explicit public fields: never broadcast the player's socket, session or input queue.
export function playerSnapshot(room, player, now = Date.now()) {
  const {
    id, name, team, characterId, skinId, orbSkinId, friendId, isBot, x, y, alive,
    bubbleTicks, maxOrbs, range, dash, pin, speedLevel, darts, dartsUsed, rescueNeedles,
    facing, score, kills, bombsPlaced, wallHits, itemsCollected, rescues, deliveries,
    passes, interceptions, respawnAt, recentPickups
  } = player;
  return {
    id, name, team, characterId, skinId, orbSkinId, friendId, isBot,
    ...(!isBot && { moveAck: movementAck(player) }),
    x, y, alive, bubbleTicks, maxOrbs, range, dash, pin, speedLevel,
    moveCooldownTicks: movementCooldown(player, room.tick),
    traitActivations: player.traitActivations, ...activeTraitDetails(room, player),
    darts, dartsUsed, rescueNeedles, facing, score, kills, bombsPlaced,
    wallHits: wallHits ?? 0, itemsCollected,
    ...(recentPickups?.at(-1)?.tick >= room.tick - 25 ? { recentPickups } : {}),
    rescues, deliveries, passes, interceptions,
    respawnTicks: Math.max(0, (respawnAt ?? room.tick) - room.tick),
    connected: isConnected(player),
    reconnectRemainingMs: Math.max(0, (player.reconnectDeadline ?? 0) - now)
  };
}
