import { burstSkin } from './orb-sound.js';

// Pure authoritative transition checks; baselines never replay old effects.
export function combatSounds(before, after) {
  if (!before || before.match !== after.match || before.phase !== 'playing' || after.phase !== 'playing') return [];
  const sounds = [];
  if (after.alive && after.bubbleTicks > 0 && !(before.bubbleTicks > 0)) sounds.push('capture');
  if (after.alive && before.bubbleTicks > 0 && !(after.bubbleTicks > 0)) {
    sounds.push(after.rescueNeedles < before.rescueNeedles ? 'needle' : 'escape');
  }
  if (before.allyNeedsRescue === false && after.allyNeedsRescue && before.alive && after.alive && !before.bubbleTicks && !after.bubbleTicks) {
    sounds.push('rescue-call');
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

// Keep the strongest evidence on a tile when overlapping wave arms arrive together.
export function audioWaveTiles(waves = []) {
  const tiles = new Map();
  for (const wave of waves) {
    const cell = `${wave.x},${wave.y}`, existing = tiles.get(cell);
    if (!existing || wave.ttl > existing.ttl || (wave.ttl === existing.ttl && wave.origin)) tiles.set(cell, wave);
  }
  return tiles;
}

// One wet impact per snapshot. Modern snapshots identify each explosion center;
// older rooms still confirm an origin when a planted orb disappears under a wave.
export function burstSound(before, after, me) {
  let count = 0, winner = null, freshWave = false;
  for (const [cell, wave] of after.waves) {
    const prior = before.waves.get(cell), orb = before.orbs.get(cell);
    const fresh = !prior || wave.ttl > prior.ttl;
    freshWave ||= fresh;
    const vanished = orb && !after.orbs.has(cell);
    if (!vanished && !(wave.origin && (fresh || !prior?.origin))) continue;
    count++;
    const own = Boolean(me.id && orb?.ownerId === me.id);
    const distance = Math.abs(wave.x - me.x) + Math.abs(wave.y - me.y);
    if (!winner || Number(own) > Number(winner.own) || own === winner.own &&
        (distance < winner.distance || distance === winner.distance && cell < winner.cell)) {
      winner = { own, distance, cell, skin: burstSkin(wave.origin ? wave.orbSkinId : orb?.orbSkinId) };
    }
  }
  if (!winner && !freshWave) return null;
  return { kind: count > 1 ? 'chain' : 'wave', skin: winner?.skin ?? 'bubble' };
}
