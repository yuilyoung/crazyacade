export const TICK_MS = 100;
export const MAX_PLAYOUT_RESERVE_MS = 200;
const RECEIVE_GAP_MS = 300;

/** Remote presentation pacing, not a network diagnostic or an input ACK. */
export function createRemotePlayout() {
  let tickMs = TICK_MS, cadenceTick = null, cadenceAt = null;
  let receiptOffsets = [], playoutOffset = null;

  function reset() {
    tickMs = TICK_MS; cadenceTick = null; cadenceAt = null;
    receiptOffsets = []; playoutOffset = null;
  }

  function baseline(tick, now) {
    tickMs = TICK_MS; cadenceTick = tick; cadenceAt = now;
    receiptOffsets = [now - tick * TICK_MS]; playoutOffset = null;
  }

  function observe(tick, now) {
    if (!(tick > cadenceTick)) return;
    // Use a recent window of arrival offsets relative to a nominal server tick.
    receiptOffsets.push(now - tick * TICK_MS);
    if (receiptOffsets.length > 16) receiptOffsets.shift();
    const early = Math.min(...receiptOffsets), variation = Math.max(...receiptOffsets) - early;
    // Steady off-nominal cadence should not build a jitter reserve.
    const swings = receiptOffsets.slice(1).map((offset, i) => offset - receiptOffsets[i]);
    const unevenDelivery = Math.max(...swings) >= 2 && Math.min(...swings) <= -2;
    const target = receiptOffsets.length >= 4 && variation >= 4 && unevenDelivery
      ? early + Math.min(MAX_PLAYOUT_RESERVE_MS, variation + 16) : null;
    // Giving back the whole reserve in one tick abruptly accelerates a runner.
    const floor = target ?? early;
    if (playoutOffset !== null && playoutOffset > floor) {
      playoutOffset = Math.min(early + MAX_PLAYOUT_RESERVE_MS,
        Math.max(floor, playoutOffset - 4 * (tick - cadenceTick)));
    } else playoutOffset = target;
    const observed = (now - cadenceAt) / (tick - cadenceTick);
    // Bunched packets and isolated stalls do not change the speed estimate.
    if (observed >= 75 && observed <= 150) tickMs += (observed - tickMs) * .2;
    cadenceTick = tick; cadenceAt = now;
  }

  return {
    reset, baseline, observe,
    get tickMs() { return tickMs; },
    get receiveGapMs() { return RECEIVE_GAP_MS + (playoutOffset === null ? 0 : MAX_PLAYOUT_RESERVE_MS); },
    deadline(tick, cooldown, now, stride) {
      return playoutOffset === null ? now + stride : (tick + cooldown) * TICK_MS + playoutOffset;
    },
  };
}
