import { CHARACTERS, SKINS } from './cosmetics.js';
import { MAPS, mapSnapshot } from './map-catalog.js';
import { buildInviteUrl } from './invite.js';

const skins = new Set(SKINS.map(skin => skin.id));
const roomRows = new WeakMap();

export function buildWaitingRoom(waiting, rosterPanel, invitePanel, make) {
  const summary = make('section', 'waiting-summary', `
    <span class="waiting-status-icon" aria-hidden="true"></span>
    <div class="waiting-copy"><h2 id="waiting-ready-count" role="status" aria-live="polite"></h2><p id="waiting-rules"></p></div>
    <div class="waiting-meter" aria-hidden="true"></div>`);
  const map = make('figure', 'waiting-map', `
    <button type="button" class="waiting-map-art" aria-label="전체 맵 확대" aria-expanded="false">
      <img id="waiting-map-preview" alt=""><span class="waiting-map-zoom" aria-hidden="true">확대</span>
    </button>
    <figcaption><div class="waiting-map-label">선택한 맵</div><h2 id="waiting-map-name"></h2>
    <p id="waiting-map-settings"></p></figcaption>`);
  const zoom = map.querySelector('button');
  zoom.addEventListener('click', () => {
    const enlarged = map.classList.toggle('enlarged');
    zoom.setAttribute('aria-expanded', String(enlarged));
    zoom.setAttribute('aria-label', enlarged ? '전체 맵 축소' : '전체 맵 확대');
    zoom.lastElementChild.textContent = enlarged ? '축소' : '확대';
  });
  const heading = waiting.parentElement.querySelector('.shell-scene-heading');
  heading.querySelector('.shell-back').remove();
  const leave = make('button', 'waiting-leave', '대기방 나가기 <span aria-hidden="true">↗</span>');
  leave.type = 'button';
  leave.setAttribute('data-leave', '');
  heading.append(leave);
  const admitted = make('span', 'waiting-present');
  admitted.id = 'waiting-present';
  rosterPanel.querySelector('h2').after(admitted);
  const share = make('button', 'waiting-share', '공유하기');
  share.id = 'waiting-share';
  share.type = 'button';
  share.hidden = !globalThis.navigator?.share;
  const copy = invitePanel.querySelector('#invite-button');
  const inviteActions = make('div', 'waiting-invite-actions');
  copy.before(inviteActions);
  inviteActions.append(copy, share);
  invitePanel.querySelector('label').textContent = '친구 초대 링크';
  share.addEventListener('click', async () => {
    const url = share.dataset.url;
    if (!url) return;
    try { await navigator.share({ title: 'Pop Pop Arena 친구 대전', url }); }
    catch (error) {
      if (error.name !== 'AbortError') invitePanel.querySelector('#invite-status').textContent = '공유를 열 수 없어요. 초대 링크를 복사해 보내세요.';
    }
  });
  waiting.append(summary, map, rosterPanel, invitePanel);
  return summary;
}

function setText(element, value) {
  if (element.textContent !== value) element.textContent = value;
}

function makeSeat(doc, player, me, vacancy, readiness) {
  const li = doc.createElement('li');
  const art = doc.createElement('span'), name = doc.createElement('strong'), info = doc.createElement('small');
  art.setAttribute('aria-hidden', 'true');
  const details = doc.createElement('div');
  name.className = 'name'; info.className = 'player-state';
  details.append(name, info); li.append(art, details);
  if (!player) {
    li.className = 'waiting-seat waiting-vacant';
    art.className = 'waiting-vacancy-icon';
    art.textContent = vacancy === 'bot' ? 'AI' : '+';
    setText(name, vacancy === 'bot' ? 'AI 합류 예정' : vacancy === 'choice' ? '합류 가능' : '빈자리');
    info.remove();
    return li;
  }
  const isMe = player.id === me?.id;
  li.className = 'waiting-seat roster-player' + (isMe ? ' me' : '');
  Object.assign(li.dataset, { playerId: player.id, team: player.team || '', character: player.characterId,
    skin: player.skinId, bot: String(Boolean(player.isBot)), connected: String(player.connected !== false) });
  const index = Math.max(0, CHARACTERS.findIndex(character => character.id === player.characterId));
  const skin = skins.has(player.skinId) ? player.skinId : 'classic';
  art.className = 'waiting-avatar';
  art.style.backgroundImage = `url("/assets/characters/${skin === 'classic' ? '' : skin + '/'}first-poses.webp")`;
  art.style.backgroundPosition = `${index * 100 / 3}% 100%`;
  name.textContent = player.name || '플레이어';
  if (isMe) {
    const self = doc.createElement('b');
    self.className = 'waiting-self';
    self.textContent = '나';
    name.append(self);
  }
  if (player.connected === false) {
    const seconds = Math.ceil((player.reconnectRemainingMs || 0) / 1000);
    info.textContent = seconds > 0 ? `재연결 대기 · ${seconds}초` : '재연결 대기';
  } else if (readiness) {
    info.textContent = readiness.label;
    if (readiness.dot) art.classList.add('waiting-avatar-dot');
  } else info.textContent = player.isBot ? 'AI 참가' : '연결 완료';
  return li;
}

function showSeats(roster, state, me, players, missing) {
  const team = state.mode === 'team';
  const signature = JSON.stringify([team, state.withBots, missing, me?.id, state.assistantControl, state.assistantReady?.ownerReady, ...players.map(p =>
    [p.id, p.team, p.name, p.characterId, p.skinId, p.isBot, p.connected, Math.ceil((p.reconnectRemainingMs || 0) / 1000)])]);
  if (roomRows.get(roster) === signature && roster.firstElementChild?.classList.contains('waiting-team')) return;
  roomRows.set(roster, signature);
  const doc = roster.ownerDocument;
  const groups = team ? [['blue', '블루 팀'], ['pink', '핑크 팀']] : [['self', '내 자리'], ['opponent', '상대 자리']];
  const sections = groups.map(([id, label]) => {
    const group = doc.createElement('section');
    group.className = 'waiting-team'; group.dataset.side = id;
    const people = players.filter(p => team ? p.team === id : (p.id === me?.id) === (id === 'self'));
    const capacity = team ? (state.assistantReady ? 2 : 4) : 1;
    const heading = doc.createElement('h3');
    const marker = doc.createElement('i'); marker.setAttribute('aria-hidden', 'true');
    const text = doc.createElement('span'); text.textContent = label;
    heading.append(marker, text);
    if (team && me?.team === id) {
      const self = doc.createElement('small'); self.textContent = '내 팀'; heading.append(self);
    }
    const list = doc.createElement('ul');
    const vacancies = capacity - people.length;
    const guaranteedBots = state.withBots ? Math.max(0, vacancies - missing) : 0;
    for (const player of people) {
      const dot = state.assistantReady && player.id === state.aiPartner?.playerId;
      const label = player.id === me?.id ? (state.assistantReady?.ownerReady ? '준비 완료' : '준비 전')
        : dot ? ({pending:'비서 연결 대기', expired:'초대 만료', connected:'비서 연결 · 준비 완료'})[state.assistantControl] || '내장 봇 · 준비 완료'
        : '내장 봇 · 준비 완료';
      list.append(makeSeat(doc, player, me, null, state.assistantReady ? { label, dot } : null));
    }
    // With two possible teams for one remaining human, neither choice is
    // another required participant. Only pre-label the guaranteed AI seats.
    for (let i = 0; i < vacancies; i++) {
      const vacancy = i >= vacancies - guaranteedBots ? 'bot' : state.withBots ? 'choice' : 'open';
      list.append(makeSeat(doc, null, me, vacancy));
    }
    group.append(heading, list);
    return group;
  });
  roster.replaceChildren(...sections);
}

export function updateWaitingRoom($, state, me, inviteHref) {
  const team = state.mode === 'team', capacity = team ? 8 : 2;
  const players = state.players || [], humans = players.filter(p => !p.isBot);
  const slots = state.humanSlots || capacity;
  const connected = humans.filter(p => p.connected !== false).length;
  const pending = humans.length - connected, missing = Math.max(0, slots - humans.length);
  const needed = [];
  if (missing) needed.push(`${missing}명이 더 입장`);
  if (pending) needed.push(`기존 참가자 ${pending}명이 재연결`);
  const condition = state.quickDuel && missing && !pending ? '같은 규칙의 상대가 연결되면 ' : needed.length ? needed.join('하고 ') + '하면 ' : '';
  const bots = state.withBots ? capacity - slots : 0;
  const prep = state.assistantReady;
  const pendingAssistant = state.assistantControl === 'pending' || state.assistantControl === 'expired';
  const readyCount = 2 + Number(!pendingAssistant) + Number(prep?.ownerReady);
  const info = prep ? (pendingAssistant ? '비서 연결을 기다리는 동안 경기 시간은 흐르지 않아요.' : '모두 준비되면 경기 시작을 누르세요. 아직 경기 시간은 멈춰 있어요.')
    : condition + (bots ? `AI ${bots}명이 합류해 자동으로 시작해요.` : '자동으로 시작해요.');
  const count = prep ? `${readyCount} / 4명 준비 완료` : `${connected} / ${slots}명 연결 완료`;
  setText($('waiting-ready-count'), count);
  setText($('waiting-rules'), info);
  setText($('waiting-present'), prep ? '2대2 · 비랭크' : `사람 ${humans.length}명 입장`);
  const meter = $('waiting-ready-count').closest('.waiting-summary').querySelector('.waiting-meter');
  const meterSlots = prep ? 4 : slots;
  if (meter.childElementCount !== meterSlots) meter.replaceChildren(...Array.from({length:meterSlots}, () => meter.ownerDocument.createElement('i')));
  [...meter.children].forEach((node, i) => node.classList.toggle('connected', i < (prep ? readyCount : connected)));
  const map = MAPS.find(item => item.id === state.mapId) || MAPS[0];
  const preview = $('waiting-map-preview');
  const { src } = mapSnapshot(map.id, state.mode);
  if (preview.getAttribute('src') !== src) {
    preview.alt = `${map.name} 전체 맵 배치`;
    preview.src = src;
  }
  setText($('waiting-map-name'), map.name);
  const rule = ({harmony:'하모니', relay:'팝 릴레이'})[state.ruleSet] || '클래식';
  const mode = team ? (prep ? '2대2 팀전' : '4대4 팀전') : state.quickDuel ? '빠른 1대1' : '1대1 대전';
  setText($('waiting-map-settings'), [mode, rule, state.itemMode === false ? '기본전' : '아이템전', state.seriesMode === 'party3' ? '3라운드' : ''].filter(Boolean).join(' · '));
  showSeats($('roster'), state, me, players, missing);
  const canInvite = !state.quickDuel && !state.matchmaking && !state.practice;
  $('invite-button').closest('.invite-panel').hidden = !canInvite;
  const share = $('waiting-share');
  if (canInvite && !$('invite-url').value) $('invite-url').value = buildInviteUrl(inviteHref ?? location.href, state);
  if (!share.hidden) share.dataset.url = canInvite ? $('invite-url').value : '';
  return { count, info };
}
