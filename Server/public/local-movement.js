import { insideArena } from './arena-geometry.js';
import { moveAck, retireInputs } from './movement-reconciliation.js';
const DELTA={up:[0,1],down:[0,-1],left:[-1,0],right:[1,0]};
const OPPOSITE={up:'down',down:'up',left:'right',right:'left'};
const distance=(a,b)=>Math.abs(a.x-b.x)+Math.abs(a.y-b.y);
const pathLength=points=>points.slice(1).reduce((sum,p,i)=>sum+distance(points[i],p),0);
const same=(a,b)=>distance(a,b)<1e-6;
const oneAxis=(a,b)=>a.x===b.x || a.y===b.y;
const cell=p=>({x:p.x,y:p.y});
const facing=(a,b)=>b.x>a.x?'right':b.x<a.x?'left':b.y>a.y?'up':'down';
const strideMs=view=>view.me.moveCooldownTicks===1?100:200;
// An outward acknowledgement may arrive just after the reversal. Pace the
// visible distance to the new target over a stride, with a shorter duration
// for tiny residual distances. No additional cell is needed.
function reversalDuration(remaining,view,waitingForOrigin=false) {
  // A late repeat can still change the return cell. Share even a 6% residual
  // across one stride while that origin is uncertain, with a lower bound of
  // 0.005 tile per 60 Hz frame. Settled turns keep their quicker response.
  const pace=waitingForOrigin ? (1000/60)/.005 : 700;
  return Math.max(16,Math.min(remaining*pace,strideMs(view)));
}
const RELEASE_GRACE_MS=100;
const ACK_TIMEOUT_MS=1000;
// Touch moves are sampled on a display frame. Allow one frame around a
// simulation tick when distinguishing an early flick from a committed step.
const TOUCH_TURN_MS=100-1000/60;
// createDirectionRepeater sends every 50 ms during a 100 ms sprint stride.
const SPRINT_REPEATS_PER_STEP=2;
// Mirror the server's two movement slots. An auto-repeat is not
// another tile: it replaces the previous repeat until a movement tick.
// Keep the release watermark even when there is nothing left to predict.
function recordInput(pending,seq,action,phase,now) {
  const p=pending ?? {press:null,repeat:null,since:now};
  p.sent=seq;
  if(phase==='release') {
    if(p.repeat?.action===action) p.repeat=null;
  } else {
    // Two directions may have crossed a tick boundary in transit. Until
    // the earlier one settles we do not know the origin of the turn.
    const previous=p.last;
    const after=!previous ? 0 : previous.action===action ? previous.after : previous.seq;
    const command={seq,action,at:now,repeat:phase==='repeat',after};
    if(previous?.action===action) command.approach=previous.approach;
    else if(previous && OPPOSITE[action]!==previous.action)
      command.approach={action:previous.action,after:previous.after};
    if(p.last?.repeat && p.last.action!==action) command.afterRepeat=true;
    p.last=command;
    if(command.repeat) {
      // Refresh the sequence, not the start of an uninterrupted hold. Otherwise
      // a refresh between the end of a stride and its next paint costs a frame.
      if(p.repeat?.action===action) command.at=p.repeat.at;
      p.repeat=command;
    }
    else { p.press=command; p.repeat=null; }
  }
  return p;
}
function continuesThrough(prior,target,next,ticksElapsed) {
  if(!prior || distance(target,next)!==1) return false;
  if(same(prior,target)) return true;
  // If draws skipped a tick, two collinear server steps still identify the
  // intermediate tile. Never invent an unobserved corner or animate a teleport.
  return ticksElapsed>=2 && distance(prior,target)===1 && distance(prior,next)===2 &&
    (prior.x===target.x && target.x===next.x || prior.y===target.y && target.y===next.y);
}
const identity=v=>JSON.stringify([v.snapshot.roomId,v.snapshot.matchId,v.snapshot.round,v.snapshot.mapId,
  v.snapshot.training?.stage,v.snapshot.training?.attempts,v.playerId]);
const eligible=v=>v?.snapshot && v.me?.alive && !v.me.bubbleTicks && v.me.connected!==false && v.canInput && v.connection==='connected';
function clearTarget(v,to) {
  const name=`${to.x},${to.y}`,s=v.snapshot;
  return insideArena(s,to.x,to.y) && !(s.solid||[]).includes(name) && !(s.soft||[]).includes(name)
    && !(s.orbs||[]).some(o=>o.x===to.x && o.y===to.y);
}
// Remove retraced portions of a cardinal corridor but keep every turn.
function remainingPath(points) {
  const path=[];
  for(const point of points) {
    const corner=path.at(-1),prior=path.at(-2);
    if(corner && same(corner,point)) continue;
    if(prior && ((prior.x===corner.x && corner.x===point.x) || (prior.y===corner.y && corner.y===point.y))) path.pop();
    if(!path.length || !same(path.at(-1),point)) path.push(point);
  }
  return path;
}
function sample(move,now) {
  if(move.releasedAt!==undefined) now=Math.min(now,move.releasedAt);
  if(move.brakeAt!==undefined && now>move.brakeAt) {
    // The next server tick may merge two directions. A paced touch pulse
    // is already visible, so spend less of it while the corner is uncertain.
    const elapsed=now-move.brakeAt;
    const brakeMs=move.duration/(move.paced ? 16 : 5);
    now=move.brakeAt+elapsed/(1+elapsed/brakeMs);
  }
  const age=Math.max(0,Math.min(move.duration,now-move.start)),progress=age/move.duration;
  // A captured player has stopped walking. Ease the visual correction in and
  // out without changing the authoritative cell or the normal walking pace.
  let remaining=move.trapped ? move.duration*progress*progress*(3-2*progress) : age,travelled=0;
  for(let i=1;i<move.points.length;i++) {
    const a=move.points[i-1],b=move.points[i],length=distance(a,b),duration=move.durations[i-1];
    if(length && remaining<duration) {
      const t=remaining/duration;
      // Keep linear travel throughout the ease. A small touch reversal
      // needs more of it than the half-cell lead on a delayed key repeat.
      const linear=move.paced ? .5 : .15;
      const f=move.leadPower ? linear*t+(1-linear)*(1-(1-t)**move.leadPower)
        : move.stickEase ? t+move.stickEase*t*(1-t) : t;
      return {x:a.x+(b.x-a.x)*f,y:a.y+(b.y-a.y)*f,progress,nextIndex:i,travelled:travelled+length*f,
        facing:facing(a,b)};
    }
    remaining-=duration;travelled+=length;
  }
  return {...move.points.at(-1),progress,nextIndex:move.points.length,travelled:move.length,facing:move.facing};
}

/** Only the local avatar's drawing is anticipated. No snapshot or rule is modified.
 * A transmitted repeat may ease into the next clear corridor cell while waiting
 * for the prior acknowledgement. Upgrades, hits and bombs stay authoritative. */
export function createLocalMovement() {
  let key=null,source=null,receivedAt=0,movedAt=-Infinity,observed=null,anchor=null,position=null,active=null,owned=false;
  let walked=0,lastFacing='down',blocked=null,blockedCell=null,queued=null,gaitStart=null,hold=null;
  let pending=null,lastFrame=null;
  function reset() {key=source=observed=anchor=position=active=null;owned=false;walked=0;movedAt=-Infinity;blocked=blockedCell=queued=gaitStart=hold=pending=lastFrame=null;}
  function begin(points,now,duration,confirmed,to,durations=null) {
    const length=pathLength(points);
    gaitStart??=now;
    active={points,length,start:now,startTick:source?.tick,duration,confirmed,confirmedAt:now,to,from:points[0],facing:lastFacing,walked,
      durations:durations || points.slice(1).map((p,i)=>length ? duration*distance(points[i],p)/length : duration/(points.length-1))};
  }
  function queue(action,repeat,now,seq) {
    if(queued?.action!==action || (!repeat && queued.repeat)) queued={action,repeat,at:now,seq};
    else queued.seq=seq;
  }
  function resumeReleased(now) {
    if(active?.releasedAt!==undefined) {
      active.start+=Math.max(0,now-active.releasedAt);
      delete active.releasedAt;
      delete active.heldLead;
    }
  }
  function extendConfirmed(target,now,view) {
    const current=sample(active,now);
    const path=remainingPath([cell(current),...active.points.slice(current.nextIndex),target]);
    walked=active.walked+current.travelled;
    if(path.length===1) {active=null;position=target;return;}
    const length=pathLength(path);
    // Packet bunching may confirm another tile before the first finishes.
    // Keep its corner, and catch up without multiplying speed by the queue size.
    const stride=strideMs(view);
    lastFacing=facing(active.to,target);
    const duration=active.correcting ? length*90 : Math.max(stride,length*stride/1.5);
    begin(path,now,duration,true,target);
  }
  function beginCorridorLead(origin,via,current,start,view) {
    const [dx,dy]=DELTA[lastFacing],target={x:via.x+dx,y:via.y+dy};
    const lead=(current.x-via.x)*dx+(current.y-via.y)*dy;
    // A delayed pre-turn step can arrive when the displayed avatar has
    // already passed the return cell. Preserve a little travel in that case.
    const limit=clearTarget(view,target) ? Math.max(lead,.5,Math.min(.75,lead+.25)) : lead;
    const end={x:via.x+dx*limit,y:via.y+dy*limit};
    begin([current,end],start,Math.max(350,strideMs(view)*2),false,target);
    active.from=origin;active.via=via;active.repeat=true;
  }
  function anticipateRepeat(view,now,direction) {
    if(!active || active.confirmed || active.via || active.releasedAt!==undefined || hold?.touchStrideMs ||
        direction!==active.facing || hold?.direction!==direction || hold.repeatAt==null ||
        now<active.start+active.duration || now-receivedAt>300 ||
        (moveAck(view.snapshot,view.me)!==null && pending?.repeat?.action!==direction)) return;
    // Once every outward input is settled, the received cell fixes the origin
    // of the reversal even if the first inward step has not arrived yet.
    if(hold.awaitingReverse && !(pending?.press?.action===direction && pending.press.after<=pending.ack)) return;
    const [dx,dy]=DELTA[direction], via=active.to, target={x:via.x+dx,y:via.y+dy};
    if(!clearTarget(view,via) || !clearTarget(view,target) ||
        view.snapshot.waves?.some(w=>same(w,via) || same(w,target)) ||
        view.snapshot.orbs?.some(o=>o.fuse<=2 && same(o,active.from))) return;
    // One repeat is already in flight. Further travel needs a fresh acknowledgement.
    const origin=active.from,end=active.start+active.duration;
    walked=active.walked+active.length;
    // If the corridor only just opened, never backdate travel through it.
    const steady=active.repeat && !hold.awaitingReverse;
    beginCorridorLead(origin,via,via,Math.max(end,hold.repeatAt,active.lastDrawAt ?? end),view);
    // A linear half-cell over the entire wait runs at only 1/4 (or 1/7)
    // speed. Match the entering pace, without predicting another cell.
    if(steady) active.leadPower=active.duration/(.5*strideMs(view));
  }
  function acknowledgeCorridor(view,now,confirmed) {
    // Touch segments already start at the intermediate cell. Its receipt
    // cannot restart the stride or erase a turn requested in the meantime.
    if(active.paced) {
      active.from=active.via;
      delete active.via;
      return;
    }
    const current=sample(active,now),target=active.to,via=active.via;
    const remaining=distance(current,target);
    const releasedAt=active.releasedAt,releaseTick=active.releaseTick;
    walked=active.walked+current.travelled;
    begin([cell(current),target],now,Math.max(1,remaining*strideMs(view)),confirmed,target);
    active.from=via;active.repeat=true;
    if(!confirmed && releasedAt!==undefined) {
      active.releasedAt=now;active.releaseTick=releaseTick;
    }
  }
  function capturePath(target) {
    const gap=distance(position,target);
    if(oneAxis(position,target)) {
      if(gap<=1) return [position,target];
      if(active?.via && same(active.from,target) && gap<=2) return [position,active.via,target];
      return null;
    }
    // A delayed turn may catch us on the previous speculative axis. Retrace
    // that fraction, then follow only cells the server actually confirmed.
    if(!observed || distance(observed,target)!==1) return null;
    if(oneAxis(position,observed) && distance(position,observed)<=1) return [position,observed,target];
    if(anchor && oneAxis(position,anchor) && distance(position,anchor)<=1 && distance(anchor,observed)===1)
      return [position,anchor,observed,target];
    return null;
  }
  function settleCapture(view,fallback,now) {
    const target=cell(view.me);
    if(!active?.trapped) {
      const path=capturePath(target);
      if(!path) {reset();return fallback;}
      queued=blocked=hold=null;
      const length=pathLength(path);
      const limit=oneAxis(position,target) ? 200 : 260;
      begin(path,now,Math.min(limit,80+length*145),true,target);
      active.trapped=true;
    } else if(!same(active.to,target)) {reset();return fallback;}
    const motion=sample(active,now);
    if(source!==view.snapshot) {
      source=view.snapshot;
      const drawnCell={x:Math.round(motion.x),y:Math.round(motion.y)};
      const pending=active.points.slice(motion.nextIndex,-1);
      if((!same(drawnCell,target) && !clearTarget(view,drawnCell)) || pending.some(point=>!clearTarget(view,point))) {
        // Keep later frames at the server cell too. The general timeline can
        // still be interpolating toward it along the newly closed corridor.
        begin([target,target],now,1,true,target);
        active.trapped=true;
        position=target;
        return {...fallback,...target,moving:false,walkWeight:0,predicted:false};
      }
    }
    position=motion.progress===1 ? target : cell(motion);
    return {...fallback,...position,moving:false,walkWeight:0,predicted:false};
  }
  function reconcileReverse(origin,prior,view,now) {
    // A late packet can confirm the old direction AFTER the visible reversal.
    // If the avatar is already on the new return corridor, continue from there.
    const action=active.facing,[dx,dy]=DELTA[action];
    const to={x:origin.x+dx,y:origin.y+dy};
    if(active.confirmed || active.releasedAt!==undefined || !prior || !same(prior,to) || !clearTarget(view,to)) return false;
    const current=sample(active,now);
    if((dx && current.y!==origin.y) || (dy && current.x!==origin.x)) return false;
    const offset=(current.x-origin.x)*dx+(current.y-origin.y)*dy;
    if(offset<0 || offset>2) return false;
    // The late outward step confirms the origin we already used for the
    // return. Keep the touch clock, otherwise the next pulse overtakes it.
    if(active.paced && same(active.to,to)) {
      active.from=origin;
      delete active.returnAfter;
      return true;
    }
    if(active.paced && hold?.direction===action && hold.touchStrideMs && offset>=1 && offset<2 &&
        distance(to,active.to)===1 && facing(to,active.to)===action && clearTarget(view,active.to)) {
      // A late outbound move put the return cell behind the displayed
      // runner. Spread the remaining fraction over the two return beats
      // without adding a destination or replaying a command.
      const target=active.to,end=active.start+active.duration+hold.touchStrideMs;
      walked=active.walked+current.travelled;
      begin([cell(current),target],now,Math.max(16,end-now),false,target);
      active.from=origin;active.via=to;active.paced=true;active.awaitingPulse=true;
      return true;
    }
    const repeat=active.repeat;
    walked=active.walked+current.travelled;lastFacing=action;
    if(offset>=1) {
      // The visual return has already crossed this delayed acknowledgement.
      // Keep its direction on the same clear corridor until the server follows.
      if(active.returnAfter && pending && pending.ack<active.returnAfter && hold?.direction===action) {
        // More than one old step can still arrive. Keep the return pose
        // until the old direction settles instead of spending a second lead.
        begin([cell(current),cell(current)],now,strideMs(view),false,to);
        active.from=origin;
      } else if(hold?.direction===action && hold.repeatAt!=null) {
        beginCorridorLead(origin,to,cell(current),now,view);
      } else {
        // A single tap only requests the return cell. While a continuous key
        // is still down, keep this pose until its first repeat is actually sent.
        const waiting=view.settings?.movementMode==='continuous' && hold?.direction===action;
        begin([cell(current),waiting?cell(current):to],now,strideMs(view),false,to);
        active.from=origin;active.awaitingRepeat=waiting;
      }
    } else {
      begin([cell(current),to],now,reversalDuration(1-offset,view),false,to);
      active.from=origin;active.repeat=repeat;
    }
    return true;
  }
  function rollback(view,now,block=false) {
    if(!active || active.correcting) return;
    const current=sample(active,now),origin=cell(view.me);
    if(block) {
      blocked=active.facing;
      blockedCell=[active.via,active.to].find(target=>target && !clearTarget(view,target)) ?? null;
    }
    walked=active.walked+current.travelled;
    // Return along the same cardinal segment; never cut across a turn's wall.
    const points=[cell(current),...active.points.slice(0,current.nextIndex).reverse()];
    if(!same(points.at(-1),active.from)) points.push(active.from);
    if(!same(points.at(-1),origin)) points.push(origin);
    if(points.slice(1).some((p,i)=>p.x!==points[i].x && p.y!==points[i].y)) {
      active=null;position=origin;owned=true;return;
    }
    const path=remainingPath(points);
    if(path.length===1) {position=origin;active=null;return;}
    const withdrawn=active.releasedAt!==undefined ? active.to : null;
    // An acknowledged key-up may cancel part of a step already on screen.
    // Pace that return like other catch-up motion, even on a fast link.
    const pace=pending && (withdrawn || active.turn) && !block ? strideMs(view)/1.5 : block ? 90 : 70;
    begin(path,now,Math.max(40,pathLength(path)*pace),true,origin);active.correcting=true;
    active.withdrawn=withdrawn;
  }
  function retargetStaleCorrection(prior,view,now) {
    if(!active?.staleCorrection || !prior || distance(prior,observed)!==1) return false;
    const gap=distance(position,observed);
    const axis=prior.x===observed.x ? 'x' : 'y';
    if(position[axis]!==observed[axis] || gap>2 || active.points.some(p=>p[axis]!==observed[axis])) return false;
    if(gap>1 && !clearTarget(view,{
      x:observed.x+Math.sign(position.x-observed.x),
      y:observed.y+Math.sign(position.y-observed.y)
    })) return false;
    // New authority on the same corridor supersedes an old rollback. Several
    // receipts may precede the next draw, so start at the last *visible* pose.
    walked=active.walked+distance(active.points[0],position);
    if(same(position,observed)) {active=null;return true;}
    lastFacing=facing(position,observed);
    begin([cell(position),observed],now,Math.max(16,gap*strideMs(view)),true,observed);
    active.correcting=true;active.staleCorrection=true;
    return true;
  }
  function sync(view,fallback,now) {
    const next=identity(view),fresh=source!==view.snapshot;
    if(key!==next) {reset();key=next;position=cell(fallback);}
    if(fresh) {
      const prior=observed,priorSnapshot=source;
      anchor=prior;source=view.snapshot;receivedAt=now;observed=cell(view.me);
      if(lastFrame?.straight) {
        const ticks=source.tick-priorSnapshot.tick,steps=distance(prior,observed);
        lastFrame.straight=view.me.moveCooldownTicks===2 && (
          (steps===0 && (ticks===0 || ticks===1)) ||
          (ticks===1 && steps===1 && facing(prior,observed)===lastFrame.direction));
      }
      const ack=moveAck(view.snapshot,view.me);
      if(ack===null) pending=null;
      if(ack!==null && retireInputs(pending,ack,now) && queued?.seq<=ack) queued=null;
      // A rollback caused by an actual obstacle can outlive the obstacle.
      // Resume the held direction as soon as the server opens its tile.
      if(blockedCell && clearTarget(view,blockedCell)) {blocked=null;blockedCell=null;}
      if(prior && !same(observed,prior)) {
        blocked=null;movedAt=now;
        if(hold?.awaitingReverse && facing(prior,observed)===hold.direction) hold.awaitingReverse=false;
      }
      if(retargetStaleCorrection(prior,view,now)) return;
      if(active?.correcting && active.withdrawn && same(observed,active.withdrawn)) {
        const current=sample(active,now);
        walked=active.walked+current.travelled;
        begin([cell(current),observed],now,Math.max(40,distance(current,observed)*strideMs(view)),true,observed);
      } else if(active?.correcting && prior && same(active.to,prior) && distance(prior,observed)===1) {
        // A burst can confirm several more corners before a correction finishes.
        // Keep those legal edges so completion cannot jump to the newest cell.
        extendConfirmed(observed,now,view);
        if(active) active.correcting=true;
      } else if(active && !active.correcting) {
        if(active.via && (same(observed,active.via) || (!active.paced && same(observed,active.to)))) {
          acknowledgeCorridor(view,now,same(observed,active.to));
          if(!active.confirmed && !clearTarget(view,active.to)) rollback(view,now,true);
          else if(!active.paced && !active.confirmed && pending?.sent<=ack && hold?.direction===active.facing &&
                  active.releasedAt===undefined && !same(active.points[0],observed)) {
            // The server coalesced our repeats into the first cell. Hold the
            // fraction already shown until the next repeat is actually sent.
            active.releasedAt=now;
            active.heldLead=true;
          }
        } else if(active.returnAfter && pending && pending.ack<active.returnAfter && same(observed,active.to)) {
          // Intermediate outward receipt, not the arrival of our return.
          return;
        } else if(active.returnAfter && prior && !same(prior,observed) &&
                  reconcileReverse(observed,prior,view,now)) {
          // An old outward step must not be appended as a forward continuation.
          return;
        } else if(same(observed,active.to)) {
          if(active.paced && active.via) {active.from=active.via;delete active.via;}
          // The approach was accepted after the turn was sent. At normal
          // speed a single trailing repeat shares the new cell's cooldown.
          // Predict from this corner only, without advancing the receipt.
          const turn=pending?.press;
          if(turn && active.turn===turn.seq && turn.afterRepeat && turn.after===ack+1 &&
              !active.confirmed && view.me.moveCooldownTicks===2) turn.corner=observed;
          if(active.brakeAt!==undefined) {
            const current=sample(active,now);
            walked=active.walked+current.travelled;
            begin([cell(current),observed],now,Math.max(1,distance(current,observed)*strideMs(view)/1.5),true,observed);
          }
          resumeReleased(now);
          if(!active.confirmed) active.confirmedAt=now;
          active.confirmed=true;
        }
        else if(active.paced && active.via && active.turn && active.turn<=ack &&
            distance(active.via,observed)===1 && facing(active.via,observed)===active.turnDirection) {
          // Both acknowledgements arrived together. The server took the turn
          // at the intermediate tile, so return to it before changing axes.
          const current=sample(active,now);
          const path=remainingPath([cell(current),active.via,observed]);
          walked=active.walked+current.travelled;
          lastFacing=active.turnDirection;
          begin(path,now,pathLength(path)*strideMs(view)/1.5,true,observed);
        }
        else if(continuesThrough(prior,active.to,observed,source.tick-priorSnapshot?.tick) ||
                (prior && same(active.from,prior) && confirmedSprint(prior,priorSnapshot,active.facing,view))) {
          extendConfirmed(observed,now,view);
        }
        else if(!same(observed,active.from)) {
          // A different authoritative move supersedes a direction prediction.
          if(reconcileReverse(observed,prior,view,now)) return;
          if(distance(observed,active.from)===1) rollback(view,now);
          else {active=null;position=cell(view.me);owned=true;walked=0;}
        } else if(!clearTarget(view,active.to) || (active.via && !clearTarget(view,active.via))) rollback(view,now,true);
        else if(active.turn && pending?.press?.seq===active.turn && pending.press.after<=ack) {
          // The server coalesced the old step into the turn at this cell.
          rollback(view,now);
        }
      } else if(owned && !active && prior && !same(prior,observed)) {
        if(distance(position,observed)<=1+1e-6) begin([position,observed],now,strideMs(view),true,observed);
        else position=observed;
      }
      if(pending && pending.sent<=ack && active && !active.confirmed && !active.heldLead &&
          !(active.awaitingPulse && hold?.direction===active.facing)) {
        // The server has settled every input, including a cancelled repeat
        // or a blocked step. Never infer success solely from a receipt.
        rollback(view,now);
      }
    }
  }
  // A brief backlog can hide several fast steps. At one tile per tick,
  // matching distance and elapsed ticks proves there was no time to turn.
  function confirmedSprint(prior,previous,direction,view) {
    const ticks=source.tick-previous.tick;
    if(ticks<2 || ticks>5 || distance(prior,observed)!==ticks || !oneAxis(prior,observed) || source.training ||
        direction!==facing(prior,observed) || view.me.moveCooldownTicks!==1 ||
        previous.players?.find(p=>p.id===view.playerId)?.moveCooldownTicks!==1) return false;
    const [dx,dy]=DELTA[direction];
    for(let step=1;step<ticks;step++) {
      if(!clearTarget(view,{x:prior.x+step*dx,y:prior.y+step*dy})) return false;
    }
    return true;
  }
  function resumeDisplayedRun(view,now,direction) {
    // Ignore normal frame variation. A missed paint can already skip a third
    // of a standard step after four 60 Hz intervals.
    if(!lastFrame || now-lastFrame.now<65 || now-lastFrame.now>500 || !direction ||
        direction!==lastFrame.direction || direction!==hold?.direction || !active || active.correcting) return;
    const drawn=lastFrame.position;
    if(distance(drawn,sample(active,now))<=.32 || distance(drawn,lastFrame.origin)>1 || source.training) return;
    if(!active.confirmed) {
      // A stalled frame can also land between two receipts. Shift just the
      // current repeat's clock once, without changing its input or destination.
      const gap=now-lastFrame.now;
      if(gap<=150 && lastFrame.straight && lastFrame.snapshot===source &&
          pending?.repeat?.action===direction && active.repeat && !active.via &&
          active.lastDrawAt===lastFrame.now && !active.resumed && active.releasedAt===undefined &&
          same(active.from,observed) && active.facing===direction && clearTarget(view,active.to)) {
        active.start+=gap-1000/60;
        active.resumed=true;
      }
      return;
    }
    if(!oneAxis(drawn,observed) || facing(drawn,observed)!==direction) return;
    // A normal runner has cooldown ticks in between steps. Both endpoints alone
    // cannot prove the path: require every intermediate tick and no turn.
    const ticks=source.tick-lastFrame.snapshot.tick;
    // If the server had already confirmed the step at the previous draw,
    // the rest of that very same segment needs no additional receipt.
    const sameStride=pending?.repeat?.action===direction && active.lastDrawAt===lastFrame.now && same(active.to,observed);
    const standard=lastFrame.straight && ticks>=0 && ticks<=5 &&
      (sameStride || !same(lastFrame.origin,observed));
    if(!standard && !confirmedSprint(lastFrame.origin,lastFrame.snapshot,direction,view)) return;
    // Receipts kept arriving while no frame was painted. Resume from the last
    // visible pose only if its tile and the entire accepted run are still clear.
    const [dx,dy]=DELTA[direction],start={x:Math.round(drawn.x),y:Math.round(drawn.y)};
    for(let step=0;step<distance(start,observed);step++) {
      if(!clearTarget(view,{x:start.x+step*dx,y:start.y+step*dy})) return;
    }
    walked=lastFrame.walked;
    lastFacing=direction;
    begin([drawn,observed],now-1000/60,distance(drawn,observed)*strideMs(view)/1.5,true,observed);
  }
  function canReplay(command) {
    if(!command) return false;
    if(command.after<=pending.ack || (command.corner && same(command.corner,observed))) return true;
    // A late receipt can fix the corner after the player already turned.
    // Only the permanent border proves all remaining approach inputs futile.
    if(!command.approach || command.approach.after>pending.ack) return false;
    const [dx,dy]=DELTA[command.approach.action];
    return !insideArena(source,observed.x+dx,observed.y+dy);
  }
  // Only an issued touch step can lead its predecessor's receipt, and only
  // by one clear cell. Keep the intermediate tile for reconciliation.
  function leadTouchStep(action,view,now,duration) {
    if(active.via || active.confirmed || now-receivedAt>300) return false;
    const via=active.to,from=active.from,[dx,dy]=DELTA[action];
    const target={x:via.x+dx,y:via.y+dy};
    if(!clearTarget(view,via) || !clearTarget(view,target) ||
        view.snapshot.waves?.some(w=>same(w,via) || same(w,target)) ||
        view.snapshot.orbs?.some(o=>o.fuse<=2 && same(o,from))) return false;
    walked=active.walked+active.length;
    lastFacing=action;
    begin([via,target],now,duration,false,target);
    active.via=via;active.from=from;active.paced=true;
    hold.touchStrideMs=duration;
    return true;
  }
  function start(action,view,now,repeat) {
    if(!DELTA[action] || active || blocked===action || now-receivedAt>300) return false;
    const origin=cell(view.me),[dx,dy]=DELTA[action],to={x:origin.x+dx,y:origin.y+dy};
    // Repeats arrive directly from the input timer between draws. They must
    // respect the same corner dependency as a press replayed by update().
    const turn=pending?.press;
    if(turn?.action===action && !canReplay(turn)) return false;
    // Finish an already confirmed visible segment before anticipating its next corner.
    if(!position || !same(position,origin) || !clearTarget(view,to)) return false;
    lastFacing=action;owned=true;
    const touchStrideMs=hold?.direction===action && hold.touchStrideMs;
    begin([origin,to],now,touchStrideMs || strideMs(view),false,to);
    active.repeat=repeat;
    if(touchStrideMs) {
      // Begin a deliberate tap promptly and ease into the sustained pace.
      // Cap the opening speed at the server's normal walking rate.
      active.paced=true;
      active.stickEase=Math.min(hold.opening ? .7 : .2,Math.max(0,touchStrideMs/strideMs(view)-1));
    }
    return true;
  }
  return {
    reset,
    observe(view,now) {
      if(owned && eligible(view) && !active?.trapped && key===identity(view)) sync(view,view.me,now);
    },
    press(action,view,now,phase,moveSeq) {
      if(!eligible(view) || !DELTA[action]) return false;
      if(key!==identity(view)) {reset();key=identity(view);position=cell(view.me);}
      sync(view,{...view.me},now);
      const ack=moveAck(view.snapshot,view.me);
      if(ack!==null) {
        // Held direction survives as future intent, not permission to replay
        // an already settled or already recorded sequence at this cell.
        if(!Number.isSafeInteger(moveSeq) || moveSeq<=Math.max(ack,pending?.sent ?? 0)) return false;
        if(pending && pending.sent<=pending.ack) pending=null;
        pending=recordInput(pending,moveSeq,action,phase,now);
        pending.ack=ack;
      }
      if(lastFrame && (action!==lastFrame.direction || phase==='release')) lastFrame.straight=false;
      if(phase==='release') {
        if(hold?.direction===action) {
          // Key-up withdraws future repeats. The original tap and repeats already
          // dispatched can still be acknowledged through the same jitter window.
          if(hold.repeatAt!=null && active?.facing===action) active.waitForInFlight=true;
          hold=null;
        }
        if(queued?.repeat && queued.action===action) queued=null;
        if(active?.paced && active.length && active.facing===action && active.brakeAt===undefined) {
          // Complete only the fraction of the issued step still on screen.
          // Preserve its position at lift, even if the receipt is delayed.
          const current=sample(active,now);
          const duration=Math.min(active.duration,Math.max(145,strideMs(view)));
          active.start=now-current.travelled/active.length*duration;
          active.duration=active.durations[0]=duration;
          active.stickEase=0;
          delete active.leadPower;
        } else if(active?.repeat && !active.confirmed && active.facing===action && active.releasedAt===undefined) {
          active.releasedAt=now;active.releaseTick=view.snapshot.tick;
        }
        if(blocked===action) blocked=null;
        return true;
      }
      const repeat=phase==='repeat';
      if(view.touchStrideMs && !repeat && hold?.direction===action && active?.paced &&
          active.facing===action && !active.turn) {
        if(active.awaitingPulse) {
          delete active.awaitingPulse;
          return true;
        }
        if(now>=active.start+active.duration && leadTouchStep(action,view,now,view.touchStrideMs)) return true;
        // A delayed corner can put the input timer ahead of the current
        // segment. Remember only this pulse, never a queue of missed steps.
        active.nextPulse=moveSeq;
      }
      if(hold?.direction!==action || !repeat) {
        // During a reversal the last outgoing step may still arrive. Show the
        // new first step immediately, but wait for a return acknowledgement
        // before leading into another cell on the same hold.
        const previousDirection=hold?.direction || active?.facing;
        const awaitingReverse=hold?.direction===action ? hold.awaitingReverse : previousDirection===OPPOSITE[action];
        hold={direction:action,repeatAt:null,awaitingReverse,opening:hold?.direction!==action};
      }
      hold.touchStrideMs=view.touchStrideMs;
      if(repeat) hold.repeatAt??=now;
      if(active?.awaitingRepeat && !active.confirmed && repeat && action===active.facing) {
        const current=sample(active,now);
        walked=active.walked+current.travelled;
        beginCorridorLead(active.from,active.to,cell(current),now,view);
      }
      resumeReleased(now);
      if(active?.brakeAt!==undefined && action===active.facing) {
        // The player steered back into the original lane. Restart the clock
        // at the displayed fraction so the next repeat cannot skip ahead.
        active.start=now-sample(active,now).progress*active.duration;
        delete active.brakeAt;
        delete active.turn;
        delete active.turnDirection;
      }
      if(!repeat) blocked=null;
      if(active?.correcting) {
        queue(action,repeat,now,moveSeq);
        return true;
      }
      if(!active && position && !same(position,view.me)) {
        const origin=cell(view.me),target={x:origin.x+DELTA[action][0],y:origin.y+DELTA[action][1]};
        if(!clearTarget(view,target)) return false;
        const points=[position];
        if(anchor && !same(position,anchor)) points.push(anchor);
        if(!same(points.at(-1),origin)) points.push(origin);
        if(points.slice(1).some((p,i)=>p.x!==points[i].x && p.y!==points[i].y)) return false;
        owned=true;begin(remainingPath(points),now,50,true,origin);queue(action,repeat,now,moveSeq);return true;
      }
      if(active && (queued || active.confirmed) && action===active.facing) {
        // The newest input wins, even when it follows the current segment.
        queue(action,repeat,now,moveSeq);return true;
      }
      if(active && action!==active.facing) {
        const current=sample(active,now),origin=cell(view.me),[dx,dy]=DELTA[action],to={x:origin.x+dx,y:origin.y+dy};
        const [oldX,oldY]=DELTA[current.facing] || [0,0];
        const turn=pending?.press;
        // Only defer a sprint reversal if the outstanding inputs can exceed
        // the two-cell return corridor. Once deferred, let the backlog drain
        // to one step before predicting the return.
        if(view.me.moveCooldownTicks===1 && current.facing===OPPOSITE[action] &&
            turn?.action===action && turn.after-pending.ack>SPRINT_REPEATS_PER_STEP*(turn.deferred ? 1 : 2)) {
          turn.deferred=true;
          queue(action,repeat,now,moveSeq);
          return true;
        }
        // A turn supersedes a queued repeat, not a step already taken on
        // the server. Keep the approach until its receipt fixes the corner.
        const approaching=!active.confirmed && same(active.from,origin) && !same(current,origin) &&
          turn?.action===action && turn.after>pending.ack;
        if(pending && oldX*dx+oldY*dy===0 && (active.via || approaching)) {
          if(approaching && (!active.via || active.paced)) {
            active.turn=turn.seq;
            active.turnDirection=action;
            const replaceable=active.repeat || (active.paced && now-active.start<TOUCH_TURN_MS);
            if(replaceable && active.points.length===2 && distance(current,active.via ?? origin)<.5)
              active.brakeAt??=now;
          }
          queue(action,repeat,now,moveSeq);
          return true;
        }
        // Early steering along a wall is a request at the next intersection.
        // Keep the pending approach until authority confirms it or rejects it.
        if(!active.confirmed && !active.via && oldX*dx+oldY*dy===0 && same(active.from,origin) &&
            !clearTarget(view,to) && clearTarget(view,active.to) &&
            clearTarget(view,{x:active.to.x+dx,y:active.to.y+dy})) {
          queue(action,repeat,now,moveSeq);
          return true;
        }
        walked=active.walked+current.travelled;
        const remaining=(to.x-current.x)*dx+(to.y-current.y)*dy;
        const onCorridor=dx ? current.y===to.y : current.x===to.x;
        const waitingForOrigin=pending?.press?.action===action && pending.press.after>pending.ack;
        const reversing=dx===-oldX && dy===-oldY && onCorridor && remaining>0;
        // A normal press and repeat can share one tick. With a larger backlog,
        // turn immediately but only retrace the visible fraction until we
        // know which tile the server accepted as the origin of the return.
        const retrace=reversing && remaining>1 && (remaining<2 || active.via || active.paced && remaining===2) && !active.confirmed &&
          same(active.from,origin) && waitingForOrigin && (active.paced || pending.press.after-pending.ack>2) &&
          clearTarget(view,active.via ?? origin);
        if(reversing && (retrace || remaining<=1 && clearTarget(view,to))) {
          const target=retrace ? (active.via ?? origin) : to;
          const length=distance(current,target);
          const duration=view.touchStrideMs && length>0 && length<=1
            ? Math.min(view.touchStrideMs,Math.max(16,length*2600)) : reversalDuration(length,view,waitingForOrigin);
          lastFacing=action;
          begin([cell(current),target],now,duration,false,target);
          if(view.touchStrideMs) {
            active.paced=true;
            // Tiny returns spread across a slow stick stride move less than
            // half a pixel per frame. Spend more of that distance up front.
            if(length>0 && duration>length*700) active.leadPower=duration/(length*350);
          }
          if(retrace) active.returnAfter=pending.press.after;
          active.from=origin;active.repeat=repeat;position=cell(current);queued=null;
        } else if(active.confirmed) {
          const target=active.to,from=active.from;
          const remainingMs=Math.min(50,(1-current.progress)*active.duration);
          const duration=Math.max(1,remainingMs,pending ? (active.length-current.travelled)*70 : 0);
          begin([cell(current),...active.points.slice(current.nextIndex)],now,duration,true,target);
          active.from=from;queue(action,repeat,now,moveSeq);
        } else if(clearTarget(view,to)) {
          // Replace a speculative direction: return to the confirmed corner first.
          const points=[cell(current),origin,to],base=strideMs(view);
          const returnMs=pending ? Math.max(40,distance(current,origin)*70) : 40;
          lastFacing=action;begin(points,now,returnMs+base,false,to,[returnMs,base]);active.from=origin;active.repeat=repeat;queued=null;
        } else {rollback(view,now);queued=null;}
        return true;
      }
      return start(action,view,now,repeat);
    },
    update(view,fallback,now,{direction=null,enabled=true,hidden=false}={}) {
      if(enabled && !hidden && owned && position && view?.me?.alive && view.me.bubbleTicks>0 &&
          view.connection==='connected' && view.me.connected!==false && !view.modalOpen &&
          view.snapshot?.phase==='playing' && key===identity(view)) return settleCapture(view,fallback,now);
      if(!enabled || hidden || !eligible(view)) {reset();return fallback;}
      sync(view,fallback,now);
      resumeDisplayedRun(view,now,direction);
      if(active?.heldLead && (hold?.direction!==active.facing || now-active.releasedAt>=RELEASE_GRACE_MS)) {
        rollback(view,now);
      }
      // Capture the held stride at key-up while its last input is still in
      // flight. An accepted step resumes from that exact position. Otherwise
      // wait for newer server ticks before retracting a withdrawn repeat.
      if(!pending && active?.releasedAt!==undefined && now>=active.releasedAt+RELEASE_GRACE_MS && view.snapshot.tick-active.releaseTick>=2)
        rollback(view,now);
      // Silence can outlast the first server step. An explicitly requested
      // single cell or transmitted hold repeats can wait without extending the lead.
      const repeatsInFlight=direction && hold?.direction===direction && hold.repeatAt!=null;
      const staleAfter=pending || repeatsInFlight || active?.waitForInFlight || view.settings?.movementMode==='step' ? 500 : 300;
      const ackStalled=pending && pending.sent>pending.ack && now-pending.since>ACK_TIMEOUT_MS;
      if(active && !active.confirmed && (now-receivedAt>staleAfter || ackStalled)) {
        rollback(view,now,true);
        if(active?.correcting) active.staleCorrection=true;
      }
      // Waiting a long time for a packet is not proof that a step was rejected.
      // Require a snapshot actually received beyond the normal acceptance window.
      if(!pending && active && !active.confirmed && active.releasedAt===undefined && receivedAt-active.start>300 &&
          view.snapshot.tick-active.startTick>=3)
        rollback(view,now,true);
      anticipateRepeat(view,now,direction);
      // For a corner entered after the flick window, finish the
      // approach before showing the new axis. Early flicks wait for the
      // receipt because the two inputs could still share a movement slot.
      const turn=pending?.press;
      if(active?.paced && turn && direction===turn.action && hold?.touchStrideMs &&
          !active.returnAfter && active.brakeAt===undefined && now>=active.start+active.duration &&
          (turn.seq===active.nextPulse || turn.seq===active.turn && turn.at-active.start>=TOUCH_TURN_MS))
        leadTouchStep(direction,view,Math.max(turn.at,active.start+active.duration,now-1000/60),hold.touchStrideMs);
      let nextStart=now,motion=active && sample(active,now);
      if(motion) {
        position=cell(motion);
        if(motion.progress===1 && active.confirmed) {
          nextStart=Math.max(active.start+active.duration,active.confirmedAt);
          walked=active.walked+active.length;lastFacing=motion.facing;
          active=null;motion=null;
          if(!same(position,view.me)) {
            const target=cell(view.me);
            if(position.x===target.x || position.y===target.y) {
              begin([position,target],Math.max(nextStart,movedAt),90,true,target);active.correcting=true;
            } else {position=target;}
          }
        }
      }
      if(active && !motion) {motion=sample(active,now);position=cell(motion);}
      if(!direction && !active && now-receivedAt<=300) blocked=null;
      const replay=pending?.press ?? pending?.repeat;
      const next=moveAck(view.snapshot,view.me)!==null
        ? (canReplay(replay) ? replay : null)
        : queued ?? (direction ? {action:direction,repeat:true,at:nextStart} : null);
      if(!active && !ackStalled && next) {
        queued=null;
        if(now-receivedAt<=300) start(next.action,view,Math.max(nextStart,next.at),next.repeat);
        motion=active&&sample(active,now);
        if(motion) position=cell(motion);
      }
      if(!active) gaitStart=null;
      if(!owned) {position=cell(fallback);return fallback;}
      if(!position) position=cell(view.me);
      if(active) active.lastDrawAt=now;
      const moving=Boolean(motion && motion.progress<1 && active.releasedAt===undefined && active.length>0);
      const travelled=active?motion?.travelled||0:0;
      lastFrame={now,direction,position,origin:observed,snapshot:source,straight:view.me.moveCooldownTicks===2 && Boolean(direction),
        walked:(active?active.walked:walked)+travelled};
      return {...fallback,...position,moving,facing:motion?.facing||lastFacing,
        walkPhase:lastFrame.walked*Math.PI*2,
        walkWeight:moving?Math.min(1,(now-gaitStart)/40):0,predicted:Boolean(active&&!active.confirmed)};
    }
  };
}
