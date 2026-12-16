export const DOT_CELL = 144;
export const DOT_ATLAS = '/assets/dot-sprout-atlas-vivid.png';
const facings = new Map([['down',0],['left',1],['right',2],['up',3]]);
export const dotFrameX = direction => (facings.get(direction) ?? 0) * DOT_CELL;

// The server assigns one partner for this non-ranked practice room.
export function selectDotAlly(snapshot, playerId) {
  const partnerId = snapshot?.aiPartner?.playerId;
  if (snapshot?.mode !== 'team' || !snapshot.practice || !playerId || !partnerId || partnerId === playerId) return null;
  const self = snapshot.players.find(p => p.id === playerId);
  const partner = snapshot.players.find(p => p.id === partnerId);
  return self?.team && partner?.isBot === true && partner.team === self.team ? partner.id : null;
}

export function drawDotActor(ctx, atlas, pose, reducedMotion) {
  if (!atlas || atlas.complete === false || atlas.naturalWidth !== 4 * DOT_CELL || atlas.naturalHeight !== DOT_CELL) return false;
  const hops = !reducedMotion && pose.moving && Number.isFinite(pose.walkPhase) ?
    Math.abs(Math.sin(pose.walkPhase)) * (pose.walkWeight ?? 1) * 2.5 : 0;
  ctx.drawImage(atlas, dotFrameX(pose.facing), 0, DOT_CELL, DOT_CELL, -32, -42 - hops, 64, 64);
  return true;
}
