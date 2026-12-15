// The server watermark covers rejected/cancelled inputs as well as moves.
// It never covers a queued press/repeat which can still change the next cell.
export function moveAck(snapshot, player) {
  const ack=player?.moveAck;
  return snapshot?.matchId && Number.isSafeInteger(ack) && ack>=0 ? ack : null;
}

export function sameMovementMatch(previous, next) {
  return previous?.roomId===next?.roomId && previous?.matchId===next?.matchId &&
    previous?.round===next?.round;
}

// This is an acceptance guard, not a jitter/playout buffer. Same-tick
// broadcasts can carry real changes (training, connection and results).
export function isOlderMovementSnapshot(previous, next, playerId) {
  if(!previous || !next || previous.roomId!==next.roomId) return false;
  if(Number.isSafeInteger(next.round) && Number.isSafeInteger(previous.round) && next.round<previous.round) return true;
  if(!sameMovementMatch(previous,next)) return false;
  if(Number.isSafeInteger(next.tick) && Number.isSafeInteger(previous.tick) && next.tick<previous.tick) return true;
  const prior=moveAck(previous,previous.players?.find(p=>p.id===playerId));
  if(prior!==null && previous.phase==='finished' && next.phase==='playing') return true;
  const player=next.players?.find(p=>p.id===playerId), ack=moveAck(next,player);
  return Boolean(player && prior!==null && (ack===null || ack<prior));
}

// Replayable input mirrors the server's two coalescing slots. `last` only
// supplies a dependency while unresolved; it is not another movement slot.
export function retireInputs(pending, ack, now) {
  if(!pending || ack<=pending.ack) return false;
  pending.ack=ack;
  pending.since=now;
  if(pending.press?.seq<=ack) pending.press=null;
  if(pending.repeat?.seq<=ack) pending.repeat=null;
  if(pending.last?.seq<=ack) pending.last=null;
  return true;
}
