export const FRIENDS = Object.freeze([
  { id: 'mist-otter', label: '보송달', species: '물안개 수달', hint: '경기에서 물폭탄을 하나 놓아 보세요.',
    signature: '뭉게발 톡톡', description: '물방울 속에 두 앞발을 담갔다가, 당신의 발자국을 톡톡 따라 찍어요.' },
  { id: 'sprout-snail', label: '새싹팽', species: '새싹 달팽이', hint: '맵에 떨어진 아이템을 직접 주워 보세요.',
    signature: '새싹 까딱', description: '껍데기 위에 작은 텃밭을 가꿔요. 좋은 걸 발견하면 새싹 끝이 먼저 까딱해요.' },
  { id: 'star-ray', label: '별잠이', species: '별빛 가오리', hint: '물방울에 갇힌 팀원을 구조하거나 오늘의 물길을 완주하세요.',
    signature: '별지느러미 짝짝', description: '친구가 길을 잃으면 빈 물길에 별빛을 띄워요. 다시 만나면 지느러미를 짝짝 맞대요.' }
].map(Object.freeze));

const PREFIX = 'poppop.friends.v1.';
const DISCOVERY_COUNTERS = { 'mist-otter': 'bombsPlaced', 'sprout-snail': 'itemsCollected', 'star-ray': 'rescues' };
const validCount = value => Number.isSafeInteger(value) && value >= 0;

export function createFriendJournal({ storage, eventTarget = globalThis } = {}) {
  const found = new Set(), bonds = new Set(), listeners = new Set();
  const unwritten = new Map();
  let equipped = null, session = null, last = null;
  try { if (storage === undefined) storage = globalThis.localStorage; } catch { /* Restricted origin. */ }

  function read(key) {
    if (unwritten.has(key)) return unwritten.get(key);
    return storage?.getItem(PREFIX + key);
  }

  // Independent, monotonic keys let concurrent discoveries survive without a read-modify-write race.
  function write(key, value) {
    if (!storage) return;
    try {
      if (value === null) storage.removeItem(PREFIX + key);
      else storage.setItem(PREFIX + key, value);
      unwritten.delete(key);
    } catch { unwritten.set(key, value); }
  }

  function refresh() {
    const nextFound = [], nextBonds = [];
    let nextEquipped;
    try {
      for (const { id } of FRIENDS) {
        if (read('found.' + id) !== '1') continue;
        nextFound.push(id);
        if (read('bond.' + id) === '1') nextBonds.push(id);
      }
      const selected = read('equipped');
      nextEquipped = nextFound.includes(selected) ? selected : null;
    } catch { return; }
    const changed = nextEquipped !== equipped || nextFound.length !== found.size || nextBonds.length !== bonds.size ||
      nextFound.some(id => !found.has(id)) || nextBonds.some(id => !bonds.has(id));
    if (!changed) return;
    found.clear(); bonds.clear();
    nextFound.forEach(id => found.add(id));
    nextBonds.forEach(id => bonds.add(id));
    equipped = nextEquipped;
    publish();
  }

  function publish() { for (const fn of listeners) fn(); }
  refresh();
  eventTarget?.addEventListener?.('storage', event => {
    if (storage && (!event.storageArea || event.storageArea === storage) && (!event.key || event.key.startsWith(PREFIX))) refresh();
  });

  function enter(roomId, playerId) {
    if (session && session.roomId === roomId && session.playerId === playerId) return;
    session = roomId && playerId ? { roomId, playerId } : null;
    last = null;
  }

  function observe(state, me, waterway) {
    if (!session || state?.type !== 'state' || state.roomId !== session.roomId || me?.id !== session.playerId ||
        !state.matchId || !validCount(state.round) || !validCount(state.tick) ||
        !['playing', 'finished'].includes(state.phase)) return [];
    const player = Array.isArray(state.players) && state.players.find(p => p?.id === session.playerId);
    if (player?.isBot !== false || player.connected !== true) return [];
    if (last && (state.round < last.round || (state.round === last.round &&
        (state.matchId !== last.matchId || state.tick < last.tick)))) return [];
    last = { round: state.round, matchId: state.matchId, tick: state.tick };

    const completed = state.practice === true && validCount(player.bombsPlaced) && player.bombsPlaced > 0 && waterway?.stage === 'complete' &&
      waterway.roomId === state.roomId && waterway.matchId === state.matchId && waterway.playerId === player.id &&
      validCount(waterway.ticks) && waterway.ticks <= state.tick;
    const newlyFound = [];
    FRIENDS.forEach(({ id }) => {
      const count = player[DISCOVERY_COUNTERS[id]];
      if (found.has(id) || (!(validCount(count) && count > 0) && !(id === 'star-ray' && completed))) return;
      found.add(id);
      write('found.' + id, '1');
      newlyFound.push(id);
    });
    if (newlyFound.length) publish();
    return newlyFound;
  }

  return Object.freeze({
    enter, observe,
    has: id => found.has(id),
    bonded: id => bonds.has(id),
    get equipped() { return equipped; },
    bond(id) {
      if (!found.has(id) || bonds.has(id)) return false;
      bonds.add(id); write('bond.' + id, '1'); publish();
      return true;
    },
    equip(id) {
      if (id !== null && !found.has(id)) return false;
      if (id === equipped) return true;
      equipped = id; write('equipped', id); publish();
      return true;
    },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
  });
}
