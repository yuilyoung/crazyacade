// Pure authoritative transition checks; baselines never replay old effects.
export function combatSounds(before, after) {
  if (!before || before.match !== after.match || before.phase !== 'playing' || after.phase !== 'playing') return [];
  const sounds = [];
  if (after.alive && after.bubbleTicks > 0 && !(before.bubbleTicks > 0)) sounds.push('capture');
  if (after.alive && before.bubbleTicks > 0 && !(after.bubbleTicks > 0)) {
    sounds.push(after.rescueNeedles < before.rescueNeedles ? 'needle' : 'escape');
  }
  if (before.alive && after.alive && before.pin && !after.pin) sounds.push('guard');
  if ((after.wallHits ?? 0) > (before.wallHits ?? 0)) sounds.push('wall');
  return sounds;
}

// Nearby placements share one quiet plop. An expiring fuse takes priority over
// that plop, so overlapping eight-player actions cannot flood the mix.
export function nearbyOrbSounds(before, after, me, placedOwn) {
  let nearbyPlacement = false;
  for (const [cell, orb] of after) {
    if (!(orb.fuse > 0) || Math.abs(orb.x - me.x) + Math.abs(orb.y - me.y) > 4) continue;
    const earlier = before.get(cell);
    if (earlier?.fuse > 4 && orb.fuse <= 4) return ['fuse'];
    if (!earlier && !placedOwn && orb.ownerId !== me.id) nearbyPlacement = true;
  }
  return nearbyPlacement ? ['nearbyBomb'] : [];
}
