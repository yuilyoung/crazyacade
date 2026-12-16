export function awardScore(player, points) {
  if (player) player.score = (Number.isFinite(player.score) ? player.score : 0) + points;
}

// The roster can include departed players. Only persisted participants carry account IDs.
export function finishScores(room) {
  if (room.scoresFinalized) return;
  room.scoresFinalized = true;
  const roster = room.roster ?? [...room.players.values()];
  for (const player of roster) {
    if (!room.result.draw && (room.result.winnerTeam ? player.team === room.result.winnerTeam : player.userId === room.result.winnerId)) awardScore(player, 200);
  }
  room.participants = roster.map(({ id, userId, name, team, score }) => ({ id, userId, name, team, score: score ?? 0 }));
  room.result.scoreboard = roster.map(({ id, name, team, score, kills, rescues, deliveries, passes, interceptions }) => ({ id, name, team, score: score ?? 0, kills: kills ?? 0, rescues: rescues ?? 0, deliveries: deliveries ?? 0, passes: passes ?? 0, interceptions: interceptions ?? 0 })).sort((a,b) => b.score - a.score || a.id.localeCompare(b.id));
}
