const TICK_MS = 100;
const RECENT_INTERVALS = 32;
const PING_INTERVAL_MS = 5000;
const PING_TIMEOUT_MS = 10000;

// Connection-local measurements from the browser's monotonic clock.
export function createNetworkTiming() {
  const intervals = [];
  let previous = null, lastPingAt = -Infinity, pendingAt = null, rttMs = null;

  function reset() {
    previous = null;
    intervals.length = 0;
    pendingAt = null;
    rttMs = null;
    // Keep the send deadline across rapid focus or connection changes.
  }

  function observe(snapshot, now) {
    if (!snapshot || (snapshot.phase && snapshot.phase !== 'playing')) {
      intervals.length = 0;
      previous = null;
      return;
    }
    const { roomId, matchId, round, tick } = snapshot;
    if (!Number.isSafeInteger(tick) || tick < 0 || !Number.isFinite(now)) return;
    if (!previous || roomId !== previous.roomId || matchId !== previous.matchId || round !== previous.round ||
        tick < previous.tick || now < previous.now) {
      intervals.length = 0;
    } else {
      const ticks = tick - previous.tick;
      if (ticks === 0) return;
      const gap = now - previous.now;
      intervals.push({ gap, error:Math.abs(gap - ticks * TICK_MS), skipped:ticks - 1 });
      if (intervals.length > RECENT_INTERVALS) intervals.shift();
    }
    previous = { roomId, matchId, round, tick, now };
  }

  function ping(now) {
    if (!Number.isFinite(now) || now - lastPingAt < PING_INTERVAL_MS) return false;
    if (pendingAt !== null) {
      if (now - pendingAt < PING_TIMEOUT_MS) return false;
      rttMs = null;
    }
    lastPingAt = pendingAt = now;
    return true;
  }

  function pong(now) {
    if (pendingAt === null || !Number.isFinite(now) || now < pendingAt) return;
    const elapsed = now - pendingAt;
    rttMs = elapsed < PING_TIMEOUT_MS ? elapsed : null;
    pendingAt = null;
  }

  function sample() {
    let errorSum = 0, maxGapMs = null, skippedTicks = 0;
    for (const {gap, error, skipped} of intervals) {
      errorSum += error;
      maxGapMs = Math.max(maxGapMs ?? 0, gap);
      skippedTicks += skipped;
    }
    const sampleCount = intervals.length;
    return { rttMs, jitterMs:sampleCount ? errorSum / sampleCount : null, lastGapMs:intervals.at(-1)?.gap ?? null,
      maxGapMs, skippedTicks, sampleCount };
  }

  return { reset, observe, ping, pong, sample };
}
