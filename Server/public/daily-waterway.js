// One route per Seoul calendar day. All pairs have an open two-step escape
// around a corner, outside the planted orb's horizontal and vertical rays.
const COURSES = [
  ['garden', [3, 1], [2, 2]], ['harbor', [1, 3], [2, 2]],
  ['lagoon', [3, 2], [2, 3]], ['canal', [2, 3], [3, 2]],
  ['festival', [3, 3], [2, 2]], ['candy', [2, 2], [3, 3]],
];
const DAY_MS = 86400000;
const RECORD = 'popPop:waterway:v1:';
const ATTEMPT = 'popPop:waterway:attempt:v1';
const STAGES = ['route', 'plant', 'escape', 'complete', 'failed'];
const point = ([x, y]) => ({x, y});
const onTile = (a, b) => a.x === b.x && a.y === b.y;
const validTicks = value => Number.isInteger(value) && value >= 0 && value <= 1200;

export function waterwayForDate(now = Date.now()) {
  const ordinal = Math.floor((Number(now) + 9 * 3600000) / DAY_MS);
  const [mapId, launch, safe] = COURSES[((ordinal % COURSES.length) + COURSES.length) % COURSES.length];
  return {day: new Date(ordinal * DAY_MS).toISOString().slice(0, 10), mapId, launch: point(launch), safe: point(safe)};
}

export function waterwayDirections(from, to) {
  const dx = to.x - from.x, dy = to.y - from.y;
  return [dx && (dx > 0 ? '오른쪽 ' : '왼쪽 ') + Math.abs(dx) + '칸', dy && (dy > 0 ? '위 ' : '아래 ') + Math.abs(dy) + '칸'].filter(Boolean).join(' · ');
}

export function waterwaySeconds(ticks) { return (ticks / 10).toFixed(1) + '초'; }

function routeFromDay(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const parsed = Date.parse(day + 'T00:00:00Z');
  if (!Number.isFinite(parsed)) return null;
  const route = waterwayForDate(parsed);
  return route.day === day ? route : null;
}

function storage(name) {
  try { return globalThis[name]; } catch { return null; }
}

export function createDailyWaterway({historyStorage = storage('localStorage'), attemptStorage = storage('sessionStorage')} = {}) {
  let active = null;
  const memory = new Map();

  // Independent times cannot overwrite a faster result from another open tab.
  function savedTimes(day) {
    const prefix = RECORD + day + ':', times = [];
    try {
      for (let i = 0; i < historyStorage.length; i++) {
        const key = historyStorage.key(i);
        if (!key?.startsWith(prefix)) continue;
        const suffix = key.slice(prefix.length), ticks = Number(suffix);
        if (String(ticks) === suffix && validTicks(ticks)) times.push(ticks);
      }
    } catch { /* This tab's times remain available. */ }
    return times;
  }
  function best(day) {
    const times = savedTimes(day);
    if (memory.has(day)) times.push(memory.get(day));
    return times.length ? Math.min(...times) : null;
  }
  function record(day, ticks) {
    const previous = best(day);
    const fastest = Math.min(previous ?? ticks, ticks);
    memory.set(day, fastest);
    try {
      const prefix = RECORD + day + ':';
      historyStorage.setItem(prefix + fastest, '1');
      for (const slower of savedTimes(day)) if (slower > fastest) historyStorage.removeItem(prefix + slower);
    } catch { /* Private browsing and full storage keep the in-memory record. */ }
  }
  function saveAttempt() {
    try {
      if (active?.roomId) {
        const {day, roomId, matchId, playerId, stage, deadline, ticks, selection} = active;
        attemptStorage.setItem(ATTEMPT, JSON.stringify({day, roomId, matchId, playerId, stage, deadline, ticks, selection}));
      } else attemptStorage.removeItem(ATTEMPT);
    } catch { /* Playing the route does not require storage. */ }
  }
  function end() { active = null; saveAttempt(); }
  function start(route = waterwayForDate(), selection = null) {
    active = {day: route.day, route, selection, stage: 'route', roomId: null, playerId: null, matchId: null, ticks: null, deadline: null};
    saveAttempt();
  }
  function resume(reservation) {
    let saved;
    try { saved = JSON.parse(attemptStorage.getItem(ATTEMPT)); } catch { /* No saved attempt. */ }
    const route = routeFromDay(saved?.day);
    if (!reservation?.practice || !route || !saved.roomId || saved.roomId !== reservation.roomId ||
        !saved.playerId || saved.playerId !== reservation.playerId || !saved.matchId || !STAGES.includes(saved.stage) ||
        (saved.stage === 'complete' && !validTicks(saved.ticks)) ||
        (saved.stage === 'escape' && !Number.isInteger(saved.deadline))) { end(); return; }
    active = {...saved, route};
  }
  function observe(state, me) {
    if (!active) return;
    if (!me || me.isBot || !state?.practice || state.training || state.series || state.matchmaking || state.quickDuel ||
        state.ruleSet !== 'classic' || state.mapId !== active.route.mapId || !state.roomId) { end(); return; }
    if (!state.matchId || !validTicks(state.tick)) return;
    if (!active.roomId) {
      Object.assign(active, {roomId: state.roomId, matchId: state.matchId, playerId: me.id});
      saveAttempt();
    }
    if (active.roomId !== state.roomId || active.matchId !== state.matchId || active.playerId !== me.id) { end(); return; }
    if (active.stage === 'complete' || active.stage === 'failed') return;
    const before = active.stage;
    if (state.phase === 'finished' || !me.alive) active.stage = 'failed';
    else if (state.phase === 'playing') {
      const {launch, safe} = active.route;
      const free = !me.bubbleTicks;
      const orb = state.orbs?.find(o => o.ownerId === me.id && onTile(o, launch));
      // A live owned orb on the launch tile also proves arrival after a reconnect.
      if (active.stage === 'route' && (orb || free && onTile(me, launch))) active.stage = 'plant';
      if (active.stage === 'plant' && orb) {
        active.stage = 'escape';
        active.deadline = state.tick + orb.fuse;
      }
      if (active.stage === 'escape') {
        if (state.tick > active.deadline || !orb || !free) active.stage = 'failed';
        else if (onTile(me, safe)) {
          active.stage = 'complete'; active.ticks = state.tick;
          record(active.day, active.ticks);
        }
      }
    }
    if (active.stage !== before) saveAttempt();
  }
  return {get active() { return active; }, best, start, resume, observe, end};
}
