import { createLocalMovement } from './local-movement.js';
import { createMotionTimeline } from './motion-timeline.js';

/** Build the visual pose and effects from server snapshots; only presentation state is writable here. */
export function createArenaPresentation({ visibilitySource } = {}) {
  const timeline = createMotionTimeline(), localMovement = createLocalMovement();
  let lastEventAt = -Infinity;

  function options(view,now) {
    return { now, connection: view.connection ?? 'connected', reducedMotion: Boolean(view.reducedMotion),
      effects: view.settings.effects || 'full', hidden: Boolean(visibilitySource?.hidden) };
  }
  return {
    observe(view,now) {
      lastEventAt = now;
      const frameOptions = options(view,now);
      timeline.observe(view.snapshot,frameOptions);
      if (!frameOptions.reducedMotion && !frameOptions.hidden) localMovement.observe(view,now);
    },
    predict(action,view,now,phase,moveSeq) {
      if (view.reducedMotion || visibilitySource?.hidden) return false;
      lastEventAt = now;
      return localMovement.press(action,view,now,phase,moveSeq);
    },
    sample(timestamp,view) {
      // rAF timestamps can precede a processed input or packet.
      const time = Math.max(timestamp,lastEventAt);
      const frame = timeline.update(view.snapshot,options(view,time));
      const local = frame.players.get(view.playerId);
      if (local) frame.players.set(view.playerId,localMovement.update(view,local,time,{
        direction: view.moveIntent, enabled: !view.reducedMotion, hidden: Boolean(visibilitySource?.hidden)
      }));
      return { time,frame };
    },
    reset() {
      timeline.reset();
      localMovement.reset();
      lastEventAt = -Infinity;
    },
    resetInput: ()=>localMovement.reset()
  };
}
