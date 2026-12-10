import { BATTLE_ITEMS } from './practice-items.js';

const items = new Map(BATTLE_ITEMS.map(item => [item.id, item]));
const capacities = { orb: 5, wave: 7, dash: 1, pin: 1, dart: 3, needle: 1 };

function describe(receipt) {
  const { type, value, increased } = receipt;
  const item = items.get(type);
  if (!item || !Number.isSafeInteger(value) || value < 1 || value > capacities[type] || typeof increased !== 'boolean') return null;
  const stat = {
    orb: `동시 설치 ${value}개`, wave: `파동 ${value}칸`, dash: '이동 속도 2배',
    dart: `보유 ${value}발`, pin: '피격 방어 1회', needle: '자가 탈출 1회'
  }[type];
  const change = increased ? '' : ' · 유지';
  return { item, effect: stat + change };
}

export function createBattlePickups(host, { schedule = setTimeout, cancel = clearTimeout } = {}) {
  const card = host.querySelector('[data-pickup-card]');
  const icon = card.querySelector('img'), label = card.querySelector('strong'), effect = card.querySelector('span');
  const announcement = host.querySelector('[role="status"]');
  let match = null, participant = null, round = null, sequence = 0, lastTick = -1, lastConfirmed = 0, timer = null;
  const pending = [];

  function present() {
    const notice = pending.shift();
    if (!notice) {
      card.hidden = true;
      announcement.textContent = '';
      timer = null;
      return;
    }
    icon.src = notice.item.icon;
    label.textContent = notice.item.label;
    effect.textContent = notice.effect;
    announcement.textContent = `${notice.item.label} 획득. ${notice.effect}`;
    card.hidden = false;
    timer = schedule(present, pending.length ? 1050 : 1900);
  }

  function reset() {
    cancel(timer);
    timer = null;
    pending.length = 0;
    card.hidden = true;
    announcement.textContent = '';
    match = participant = round = null;
    sequence = lastConfirmed = 0;
    lastTick = -1;
  }

  function observe(snapshot, playerId) {
    const me = snapshot?.players?.find(player => player.id === playerId);
    if (!me || !snapshot.matchId || snapshot.phase !== 'playing' || !Number.isSafeInteger(me.itemsCollected)) {
      if (match !== null) reset();
      return;
    }
    if (snapshot.matchId !== match || snapshot.round !== round || participant !== playerId) {
      reset();
      match = snapshot.matchId;
      participant = playerId;
      round = snapshot.round;
      sequence = me.itemsCollected;
      lastTick = snapshot.tick;
      return;
    }
    if (snapshot.tick < lastTick || me.itemsCollected < sequence) return;
    lastTick = snapshot.tick;
    if (me.itemsCollected === sequence) return;
    for (const receipt of Array.isArray(me.recentPickups) ? me.recentPickups : []) {
      if (!receipt || !Number.isSafeInteger(receipt.seq) || receipt.seq <= sequence || receipt.seq > me.itemsCollected ||
          !Number.isSafeInteger(receipt.tick) || receipt.tick > lastTick || lastTick - receipt.tick > 25) continue;
      sequence = receipt.seq;
      const notice = describe(receipt);
      if (notice) {
        pending.push(notice);
        lastConfirmed = receipt.seq;
      }
    }
    sequence = me.itemsCollected;
    // A burst may arrive in a single snapshot after a short network delay.
    // Keep the newest three and finish displaying the current card before moving on.
    if (pending.length > 3) pending.splice(0, pending.length - 3);
    if (timer === null && pending.length) present();
  }
  return { observe, reset, shows(sequence) { return !card.hidden && sequence === lastConfirmed; } };
}
