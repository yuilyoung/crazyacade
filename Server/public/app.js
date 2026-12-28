import { createArenaViewModel } from './arena-viewmodel.js';
import { createMatchmakingViewModel, queueErrorText } from './matchmaking-viewmodel.js';
import { createSocketTransport } from './socket-transport.js';
import { fetchServerConfig } from './server-config.js';
import { PACKAGED_DEPLOYMENT } from './deployment.js';
import { gameEndpoints } from './game-endpoints.js';
import { createNetworkTiming } from './network-timing.js';
import { createArenaRenderer } from './arena-renderer.js';
import { createBattleCamera } from './battle-camera.js';
import { bindTouchControls, createInputController, createDirectionRepeater } from './input-controller.js';
import { createDisplay } from './display.js';
import { PRESETS } from './controls.js';
import { mapTheme, MAPS, mapSnapshot } from './map-catalog.js';
import { CHARACTERS } from './cosmetics.js';
import { CHARACTER_TRAITS, traitProgressLabel } from './character-traits.js';
import { renderPracticeShop } from './practice-shop.js';
import { practiceSelection, aiPartnerLabel } from './practice-selection.js';
import { onCharacterPortraitsReady, prepareFirstPoses } from './character-sprites.js';
import { createLeaderboardPanel } from './leaderboard-panel.js';
import { ratingLabel, scorePlace } from './player-rating.js';
import { battleRating, harmonyCarryHint, liveScoreboard, renderLiveScoreboard } from './battle-scorebar.js';
import { drawAvatar, drawOrb } from './visuals.js';
import { createResultCardData, createResultSharing } from './share.js';
import { createExperience } from './experience.js';
import { buildEmailReturnUrl, buildInviteUrl, joinDestination, parseInvite } from './invite.js';
import { updateWaitingRoom } from './waiting-room.js';
import { createResumeStore, createRecoveryWindow } from './reconnect.js';
import { createResultSavingPresenter } from './result-saving.js';
import { DEFAULT_BINDINGS, ACTION_LABELS, keyLabel, validateBindings, actionForEvent } from './controls.js';
import { createPreferences } from './preferences.js';
import { createMemberLoadout } from './member-loadout.js';
import { createEventFeed } from './feedback.js';
import { createBattlePickups } from './battle-pickups.js';
import { contributionText } from './party-contributions.js';
import { createDailyWaterway, waterwayForDate, waterwaySeconds, waterwayDirections } from './daily-waterway.js';
import { FRIENDS, createFriendJournal } from './friend-journal.js';
import { mountFriendHall } from './friend-hall.js';
import { createGameShell } from './game-shell.js';
import { installWaterwayLinks } from './waterway-invite.js';
import { createAccountClient, consumeEmailConfirmation } from './account-client.js';
import { createMemberPanel } from './member-panel.js';
import { createLocalAssistantPanel } from './local-assistant-panel.js';

const callbackStatus = consumeEmailConfirmation(location.href, history);
const endpoints = gameEndpoints(location.href, PACKAGED_DEPLOYMENT);
// Account sign-in uses the configured provider directly. Only our own game API moves.
const gameFetch = (url, options) => fetch(url.startsWith('/api/') ? endpoints.apiUrl(url) : url, options);
const loadConfig = () => fetchServerConfig({ fetchImpl: gameFetch });
const $ = id => document.getElementById(id);
// Updating an unchanged reflected property still invalidates browser layout and observers.
function setChanged(target, property, value) {
  if (target[property] !== value) target[property] = value;
}
const preferences = createPreferences();
document.body.dataset.graphicsStyle = preferences.value.graphicsStyle;
const shell = createGameShell({ document, onNavigate: navigateScreen, onPlay: playFromLobby, onLeave: () => disconnect(), onAccount: openAccount });
const localAssistantPanel = createLocalAssistantPanel({ document, origin:location.origin,
  send:message => socket?.send(message) ?? false, releaseControls: () => resetControls(),
  copy: text => navigator.clipboard.writeText(text), setStatus: (message,error) => setStatus(message,error) });
const refreshLeaderboard = createLeaderboardPanel(document, gameFetch);
const form = $('join-form'), fields = $('selection-fields'), canvas = $('arena');
const dailyWaterway = createDailyWaterway();
const friendJournal = createFriendJournal();
mountFriendHall({ host: $('friend-hall-content'), journal: friendJournal });
function renderFriendSummary() {
  const found = FRIENDS.filter(friend => friendJournal.has(friend.id));
  const equipped = found.find(friend => friend.id === friendJournal.equipped);
  $('shell-friend-summary').textContent = `발견 ${found.length} / ${FRIENDS.length}${equipped ? ' · 동행 ' + equipped.label : ''}`;
}
friendJournal.onChange(renderFriendSummary);
renderFriendSummary();
const experience = createExperience($);
const resultSaving = createResultSavingPresenter();
const eventFeed = createEventFeed(5);
const battlePickups = createBattlePickups($('battle-pickups'));
let bindingCapture = null;
const names = Object.fromEntries(CHARACTERS.map(character=>[character.id,character.label]));
const mapNames = Object.fromEntries(MAPS.map(map => [map.id,map.name]));
const errors = { unauthorized: '로그인을 확인할 수 없어요. 다시 입장해 주세요.', room_unavailable: '방이 가득 찼거나 경기가 진행 중이에요. 다른 방 이름을 입력해 주세요.', map_mismatch: '이 초대방은 다른 맵을 사용해요. 친구들과 같은 맵을 선택해 주세요.', already_in_room: '같은 계정이 이미 이 방에 있어요.', invalid_selection: '선택한 캐릭터·스킨·맵과 연습 아이템 선택을 다시 확인해 주세요.', profile_unavailable: '프로필을 저장할 수 없어요. 잠시 후 다시 시도해 주세요.', authentication_unavailable: '로그인 서버에 연결할 수 없어요. 잠시 후 다시 시도해 주세요.', invalid_mode: '대전 인원을 다시 선택해 주세요.', item_mode_mismatch: '이 초대방은 아이템전 설정이 달라요. 같은 규칙을 선택해 주세요.' };
errors.practice_unavailable = '연습방이 모두 사용 중이에요. 잠시 후 다시 시도해 주세요.';
errors.invalid_practice = '연습전 설정을 확인할 수 없어요. 다시 시도해 주세요.';
errors.invalid_ai_partner = 'AI 파트너를 초대하지 못했어요. 로비에서 다시 골라 주세요.';
errors.invalid_training_mode = '훈련 종류를 확인해 주세요. 구조 또는 하모니 훈련 버튼으로 시작하세요.';
errors.invalid_rule_set = '승리 규칙을 다시 선택해 주세요.';
errors.rule_set_mismatch = '이 방의 승리 규칙이 달라요. 친구의 초대 링크로 같은 규칙을 선택해 주세요.';
errors.invalid_rule_mode = '팝 릴레이는 4대4 팀전에서 플레이할 수 있어요.';
errors.resume_unavailable = '복귀 시간이 지났거나 방이 종료됐어요. 새 경기를 시작해 주세요.';
Object.assign(errors, { invalid_human_slots: '함께할 사람 수를 다시 선택해 주세요.', human_slots_mismatch: '이 방의 사람 정원이 달라요. 친구의 초대 링크를 열어 주세요.', invalid_team_preference: 'AI를 포함한 친구 팀전에서 팀을 선택할 수 있어요.', team_full: '선택한 팀이 가득 찼어요. 자동 배정이나 다른 팀을 선택해 주세요.', bot_rooms_unavailable: 'AI 친구방이 모두 사용 중이에요. 잠시 후 다시 시도해 주세요.', invalid_training: '훈련 설정을 확인할 수 없어요. 훈련 시작 버튼으로 다시 입장해 주세요.' });
Object.assign(errors, { invalid_series_mode:'3라운드 파티는 팀전과 AI 연습에서 선택할 수 있어요.', series_mode_mismatch:'이 방의 파티 설정이 달라요. 친구의 초대 링크로 같은 설정을 선택해 주세요.' });
let config, socket = null, playerId = null, state = null, connecting = false, operation = 0, lastPhase = null, localUserId = null;
let joinedRoomId = null, nextDuelSocket = null;
let joinTimer;
let arenaFrame = null;
let hudPending = false;
const transport = createSocketTransport({ url: endpoints.socketOrigin });
const viewModel = createArenaViewModel({ transport: { send: message => socket?.send(message) ?? false } });
const matchmaking = createMatchmakingViewModel({ transport: { send: message => socket?.send(message) ?? false } });
viewModel.subscribe(view => { state = view.snapshot; playerId = view.playerId; matchmaking.configure({snapshot:state,connection:view.connection,modalOpen:view.modalOpen}); });
const input = createInputController({
  bindings: preferences.value.bindings, movementMode: preferences.value.movementMode,
  onAction: action => {
    const combatAction = ({ bomb: 'place_orb', dart: 'use_dart', pass: 'pass_star' })[action];
    if (combatAction) sendInput(combatAction);
    else if (!touch.currentDirection() || viewModel.view.settings.movementMode === 'step') sendInput(action);
  },
  onDirectionRelease: (previous, next) => { if (!touch.currentDirection()) releaseHeldDirection(previous, next); }
});
const touch = bindTouchControls(document.querySelectorAll('[data-action]'), sendInput, (previous, next, reason) => {
  if (reason === 'release') releaseHeldDirection(previous || input.currentDirection(), next || input.currentDirection());
  renderControlDirection();
}, () => viewModel.view.settings.touchControl);
const needleButton = $('needle-button'), orbButton = document.querySelector('.pop-button');
const dartButton = $('dart-button'), dartCount = $('dart-count'), inventory = $('battle-inventory');
const heldNeedle = $('held-needle'), heldNeedleCount = $('held-needle-count'), rescueNeedleCount = $('rescue-needle-count');
const fieldKit = $('field-kit');
const fieldSlots = Array.from(fieldKit.children, slot => ({slot, value: slot.querySelector('dd')}));
const inventoryCells = Array.from(inventory.children, cell => ({
  cell, icon: cell.querySelector('img'), count: cell.querySelector('[data-value]')
}));
function renderInventory(view) {
  const showEquipment = Boolean(view.me && !view.snapshot?.training && view.me.alive !== false);
  if (fieldKit.hidden === showEquipment) fieldKit.hidden = !showEquipment;
  if (showEquipment) {
    for (const { slot, value } of fieldSlots) {
      const item = view.inventory.find(row => row.id === slot.dataset.kind);
      const show = item?.value != null && (item.id !== 'pin' || item.value > 0);
      if (slot.hidden === show) slot.hidden = !show;
      if (show) {
        const label = `${item.value}${item.unit}`;
        if (value.textContent !== label) value.textContent = label;
      }
    }
  }
  if (inventory.hidden !== !view.me) inventory.hidden = !view.me;
  for (const { cell, icon, count } of inventoryCells) {
    const item = view.inventory.find(row => row.id === cell.dataset.item);
    if (cell.hidden !== !item) cell.hidden = !item;
    if (!item) continue;
    if (icon.getAttribute('src') !== item.icon) icon.src = item.icon;
    const value = String(item.value ?? '—');
    if (count.textContent !== value) {
      count.textContent = value;
      cell.classList.toggle('empty-slot', item.value === 0);
    }
  }
}
viewModel.subscribe(view => {
  if (!view.snapshot) renderInventory(view);
  setChanged($('spectator-practice-retry'), 'hidden', !view.canRetryPractice);
  const showEquipment = Boolean(view.me && !view.snapshot?.training && view.me.alive !== false);
  if (view.me) {
    setChanged(shell.element.dataset, 'spectating', String(!view.me.alive));
    setChanged(shell.element.dataset, 'trapped', String(Boolean(view.me.bubbleTicks)));
  }
  const dart = view.inventory.find(row => row.action === 'use_dart');
  if (orbButton.disabled !== !view.canInput) orbButton.disabled = !view.canInput;
  const showDart = Boolean(dart && (view.snapshot?.training || dart.value > 0));
  if (dartButton.hidden !== !showDart) dartButton.hidden = !showDart;
  if (dartButton.disabled !== !view.canDart) dartButton.disabled = !view.canDart;
  const quantity = String(dart?.value ?? 0);
  const dartLabel = `구조 다트 발사 · 보유 ${quantity}발`;
  if (dartButton.getAttribute('aria-label') !== dartLabel) {
    dartCount.textContent = quantity;
    dartButton.setAttribute('aria-label', dartLabel);
  }
  if (!view.canUseNeedle && view.canInput && document.activeElement === needleButton) canvas.focus({preventScroll:true});
  if (needleButton.hidden !== !view.canUseNeedle) needleButton.hidden = !view.canUseNeedle;
  const needles = view.inventory.find(row => row.id === 'needle')?.value ?? 0;
  const showHeld = Boolean(needles && showEquipment && !view.canUseNeedle);
  if (heldNeedle.hidden === showHeld) heldNeedle.hidden = !showHeld;
  const needleQuantity = String(needles);
  if (heldNeedleCount.textContent !== needleQuantity) heldNeedleCount.textContent = needleQuantity;
  if (rescueNeedleCount.textContent !== needleQuantity) rescueNeedleCount.textContent = needleQuantity;
});
const display = createDisplay({ canvas, battle: document.querySelector('.battle'), fullscreenTarget: shell.element });
function myResultCard() {
  const data = createResultCardData(state, playerId, localUserId);
  return data && { ...data, graphicsStyle: preferences.value.graphicsStyle };
}
function canInviteFromResult() { return Boolean(state && !state.practice && !state.training && !state.matchmaking && !state.quickDuel && (state.roomId || joinedRoomId)); }
const resultSharing = createResultSharing({ getResult: myResultCard,
  getInviteUrl: () => canInviteFromResult() ? buildInviteUrl(endpoints.publicHref, {...state, roomId: state.roomId || joinedRoomId}) : null });

let storage; try { storage = sessionStorage; } catch { /* Recovery can still use memory. */ }
const resumeStore = createResumeStore(storage, `popPop:resume:v1:${location.pathname}`), recovery = createRecoveryWindow();
let memberStorage; try { memberStorage = localStorage; } catch { /* Login remains usable in memory. */ }
const accountClient = createAccountClient({ storage: memberStorage, getConfirmationRedirect,
  fetch: gameFetch, location: { href: endpoints.emailHref } });
const memberLoadout = createMemberLoadout({ client: accountClient, preferences, onChange: renderMemberLoadout });
const memberPanel = createMemberPanel({ document, client: accountClient, onSession: memberChanged, onAuthenticated: continueOnlinePlay,
  onNavigate: screen => { clearEmailReturn(); setOnlinePlay(null); shell.show(screen); } });
let resumeRecord = resumeStore.load(), recovering = false, resumeBusy = false, suspended = false, retryTimer;
dailyWaterway.resume(resumeRecord);
let lastMessageAt = 0;
const networkTiming = createNetworkTiming();
// Inspect on demand from the browser or a local playtest. No per-frame HUD,
// persistent identifiers or additional server requests.
canvas.networkTiming = () => {
  const ack = viewModel.view.me?.moveAck;
  const inMatch = state?.phase === 'playing' && viewModel.view.connection === 'connected';
  return {...networkTiming.sample(), pendingMoves:inMatch && Number.isSafeInteger(ack)
    ? Math.max(0,(viewModel.moveSeq ?? ack) - ack) : null};
};
setAppearance(memberLoadout.appearance);
const invitation = parseInvite(location.search);
const returnParams = new URLSearchParams(location.search);
const returnUrl = new URL(buildEmailReturnUrl(location.href, invitation, returnParams.get('play'), returnParams.get('team')));
const returnPlay = returnUrl.searchParams.get('play');
const savedReturn = history.state?.popPopEmailReturn;
const emailConfirmation = callbackStatus || (savedReturn?.destination === returnUrl.href &&
  ['opened', 'expired', 'invalid'].includes(savedReturn.status) ? savedReturn.status : null);
if (callbackStatus && !resumeRecord) {
  history.replaceState({ ...history.state, popPopEmailReturn: { status: callbackStatus, destination: returnUrl.href } }, '');
}
let pendingOnlinePlay = !resumeRecord && ['opened', 'expired'].includes(emailConfirmation) && ['friend', 'ranked', 'quick'].includes(returnPlay) ? returnPlay : null;
let keepFriendSelection = Boolean(invitation.roomId) || pendingOnlinePlay === 'friend';
let nameEdited = false, displayedMemberId = null, memberRating = null;
$('nickname').addEventListener('input', () => { nameEdited = true; });
$('title-room').hidden = !invitation.roomId;
$('title-room').addEventListener('click', prepareFriendMatch);
$('room-id').value = invitation.roomId; $('mode').value = invitation.mode;
if (pendingOnlinePlay === 'quick') { $('room-id').value = ''; $('mode').value = 'duel'; }
$('human-slots').value = String(invitation.humanSlots || 8);
if (pendingOnlinePlay === 'friend') $('team-preference').value = returnUrl.searchParams.get('team') || 'auto';
$('seriesModeSelect').value = invitation.seriesMode || 'single';
$('rule-set').value = invitation.ruleSet; $('item-mode').checked = invitation.itemMode;
form.querySelector(`input[name="mapId"][value="${invitation.mapId}"]`).checked = true;
// A reserved daily attempt uses its own board while the player’s normal game
// selections remain available after leaving, even across a page reload.
const savedSetup = dailyWaterway.active?.selection;
if (savedSetup && !invitation.roomId) {
  const savedMap = Array.from(form.elements.mapId).find(option => option.value === savedSetup.mapId);
  if (savedMap) savedMap.checked = true;
  if (typeof savedSetup.itemMode === 'boolean') $('item-mode').checked = savedSetup.itemMode;
  for (const [id, value] of [['mode', savedSetup.mode], ['rule-set', savedSetup.ruleSet],
    ['seriesModeSelect', savedSetup.seriesMode], ['human-slots', savedSetup.humanSlots], ['team-preference', savedSetup.teamPreference]]) {
    if (Array.from($(id).options).some(option => option.value === String(value))) $(id).value = String(value);
  }
}


function selected(name) { return form.querySelector(`input[name="${name}"]:checked`).value; }
function setStatus(message, error = false) { $('status').textContent = message; $('status').classList.toggle('error', error); shell.setStatus(message, error); }
function showOverlay(title, message, actions = '') { $('arena-overlay').hidden = false; $('overlay-title').textContent = title; $('overlay-copy').textContent = message; $('training-ready-button').hidden = actions !== 'ready'; $('training-next-actions').hidden = actions !== 'next'; }
function renderControlDirection() {
  const pad = document.querySelector('.touch-controls .dpad');
  const direction = touch.currentDirection() || input.currentDirection() || '';
  if (pad.dataset.direction !== direction) pad.dataset.direction = direction;
}
function resetControls() {
  releaseHeldDirection(touch.currentDirection() || input.currentDirection(), null);
  arenaRenderer?.resetInput(); input.reset(); touch.reset();
  renderControlDirection();
}
const selectSettings = [
  ['render-quality','quality'], ['effect-level','effects'], ['text-scale','fontScale'],
  ['item-style','itemStyle'], ['movement-mode','movementMode'], ['stick-speed','stickSpeed']
];
const touchChoices = document.querySelectorAll('input[name="touch-control"]');
function renderPlaySettings() {
  flushPendingHud();
  const prefs = preferences.value;
  const previousSettings = viewModel.view.settings;
  document.body.dataset.graphicsStyle = prefs.graphicsStyle;
  form.elements.graphicsStyle.value = prefs.graphicsStyle;
  viewModel.configure({settings:prefs}); input.configure({bindings:prefs.bindings,movementMode:prefs.movementMode});
  display.resize({quality:prefs.quality}); display.focus(prefs.focus);
  document.body.dataset.fontScale = prefs.fontScale; document.body.dataset.effects=prefs.effects;
  document.body.dataset.captions=String(prefs.captions);
  for (const [id,key] of selectSettings) $(id).value=String(prefs[key]);
  document.body.dataset.touchControl = prefs.touchControl;
  for (const choice of touchChoices) choice.checked = choice.value === prefs.touchControl;
  const usingStick = prefs.touchControl === 'stick';
  $('stick-speed').disabled = !usingStick || prefs.movementMode === 'step';
  document.querySelector('.touch-controls .dpad').setAttribute('aria-description', usingStick
    ? '조이스틱을 원하는 방향으로 밀고 손을 떼면 멈춰요.'
    : '방향키를 누르거나 다른 방향키로 밀어 이동해요.');
  $('captions-toggle').checked=prefs.captions; $('pass-guide-toggle').checked=prefs.passGuide; $('focus-toggle').setAttribute('aria-pressed',String(prefs.focus));
  const fullscreen = Boolean(document.fullscreenElement);
  const fullscreenLabel = fullscreen ? '전체 화면 종료' : '전체 화면';
  $('fullscreen-toggle').setAttribute('aria-label', fullscreenLabel);
  $('fullscreen-toggle').querySelector('span').textContent = fullscreenLabel;
  experience.setEffects?.(prefs.effects);
  document.body.dataset.highContrast = String(prefs.highContrast);
  document.body.dataset.leftHanded = String(prefs.leftHanded);
  $('battle-overview').checked = prefs.mobileOverview;
  canvas.parentElement.dataset.overview = String(prefs.mobileOverview);
  const contrastChanged = previousSettings.highContrast !== prefs.highContrast;
  if (contrastChanged) renderPreview();
  if (shell.screen === 'shop') {
    if (contrastChanged) shell.refreshShopAppearance();
    if (contrastChanged || previousSettings.itemStyle !== prefs.itemStyle) {
      renderPracticeShop($('shop-practice-items'), preferences);
    }
  }
  for (const [name, enabled] of [['contrast', prefs.highContrast], ['left-hand', prefs.leftHanded]]) {
    $(name + '-toggle').setAttribute('aria-pressed', String(enabled));
    $(name + '-state').textContent = enabled ? ' 켜짐' : ' 꺼짐';
  }
  for (const button of document.querySelectorAll('[data-binding]')) {
    const action = button.dataset.binding;
    button.textContent = bindingCapture === action ? '새 키 입력…' : keyLabel(prefs.bindings[action]);
    button.setAttribute('aria-label', `${ACTION_LABELS[action]} 조작 키 ${button.textContent}`);
    button.setAttribute('aria-pressed', String(bindingCapture === action));
  }
  const move = ['up', 'left', 'down', 'right'].map(action => keyLabel(prefs.bindings[action])).join(' ');
  $('move-key-hint').textContent = move; $('bomb-key-hint').textContent = keyLabel(prefs.bindings.bomb); $('dart-key-hint').textContent = keyLabel(prefs.bindings.dart);
  experience.setControlLabels({ move, touch: usingStick ? '조이스틱' : '방향키', bomb: keyLabel(prefs.bindings.bomb), pass:keyLabel(prefs.bindings.pass) });
  for (const keycap of document.querySelectorAll('.touch-controls .control-key')) {
    const code = prefs.bindings[keycap.dataset.control];
    keycap.textContent = keyLabel(code);
    const shortcut = code === 'Space' ? 'Space' : keycap.textContent.toLowerCase();
    keycap.parentElement.setAttribute('aria-keyshortcuts', [shortcut, keycap.dataset.arrow].filter(Boolean).join(' '));
  }
  renderControlDirection();
  updateRuleSelection();
  if (state) { if(state.training) renderTraining(); updateRelayStatus(state.players || [],viewModel.view.me); }
}
function cancelBindingCapture() { if (bindingCapture) { bindingCapture = null; renderPlaySettings(); } }
let captionTimer, partyNoticeTimer;
function showBattleCaption(text) {
  clearTimeout(captionTimer);
  const caption = $('event-peek');
  caption.textContent = text;
  caption.hidden = !text;
  if (text) captionTimer = setTimeout(() => { caption.hidden = true; }, 2600);
}
function showPartyNotice(text) {
  clearTimeout(partyNoticeTimer);
  const notice = $('partyGoalAnnouncement');
  notice.textContent = text;
  notice.hidden = !text;
  if (text) partyNoticeTimer = setTimeout(() => { notice.hidden = true; }, 4500);
}
function renderEvents(snapshot, me, baseline = false) {
  const view = eventFeed.update(snapshot, me, { baseline });
  // Keep the non-live history stable between snapshots; announce only fresh events.
  const signature = view.entries.map(entry => entry.id).join(',');
  const feed = $('event-feed');
  if (feed.dataset.events !== signature) {
    const entries = view.entries.map(entry => {
      const row = document.createElement('li');
      row.dataset.type = entry.type;
      row.textContent = entry.text;
      return row;
    });
    if (!entries.length) entries.push(Object.assign(document.createElement('li'), { textContent: '경기가 시작되면 아이템·구출·탈락을 글로 알려드려요.' }));
    feed.replaceChildren(...entries);
    feed.dataset.events = signature;
  }
  if (baseline) { $('event-announcement').textContent = ''; showBattleCaption(''); }
  else if (view.latest) {
    const confirmedPickup = battlePickups.shows(me?.itemsCollected) && view.entries.some(event => event.type === 'item' && event.text === view.latest);
    if (!confirmedPickup && !view.partyGoals.includes(view.latest)) {
      $('event-announcement').textContent = view.announcement;
      showBattleCaption(view.latest);
    }
  }
  if (baseline) showPartyNotice('');
  else if (view.partyGoals.length) showPartyNotice(view.partyGoalSummary);
}
function resetEvents(preserveParty=false) { eventFeed.reset({preserveParty}); $('event-feed').dataset.events = ''; $('event-feed').replaceChildren(Object.assign(document.createElement('li'), { textContent: '경기가 시작되면 아이템·구출·탈락을 글로 알려드려요.' })); $('event-announcement').textContent = ''; showBattleCaption(''); showPartyNotice(''); }
$('play-settings-toggle').addEventListener('click', () => {
  const expanded = $('play-settings-toggle').getAttribute('aria-expanded') !== 'true';
  $('play-settings-toggle').setAttribute('aria-expanded', String(expanded)); $('play-settings-panel').hidden = !expanded;
  resetControls(); cancelBindingCapture();
});
for (const [id, preference] of [['contrast-toggle', 'highContrast'], ['left-hand-toggle', 'leftHanded']]) $(id).addEventListener('click', () => {
  resetControls(); cancelBindingCapture(); preferences.update({ [preference]: !preferences.value[preference] }); renderPlaySettings();
});
for (const button of document.querySelectorAll('[data-binding]')) button.addEventListener('click', () => {
  resetControls(); bindingCapture = button.dataset.binding; renderPlaySettings();
  $('binding-status').textContent = `${ACTION_LABELS[bindingCapture]}에 사용할 새 키를 누르세요. ESC로 취소해요.`;
});
$('reset-keys').addEventListener('click', () => {
  resetControls(); bindingCapture = null; preferences.update({ bindings: { ...DEFAULT_BINDINGS } }); renderPlaySettings();
  $('binding-status').textContent = '기본 조작 키로 복원했어요.';
});
function selectedCapacity() { return $('mode').value === 'team' ? 8 : 2; }
function itemModeLabel(enabled) { return enabled ? '아이템전' : '기본전'; }
function numeric(value) { return Number.isFinite(Number(value)) ? Number(value) : 0; }
function selectionConfig() {
  return { roomId: $('room-id').value.trim(), mode: $('mode').value, mapId: selected('mapId'), itemMode: $('item-mode').checked, ruleSet: $('mode').value === 'duel' ? 'classic' : $('rule-set').value, humanSlots: $('mode').value === 'team' ? Number($('human-slots').value) : 2, seriesMode: $('mode').value === 'team' ? $('seriesModeSelect').value : 'single' };
}
function updateRuleSelection() {
  const duel = $('mode').value === 'duel';
  refreshMapSelection();
  if (duel) $('rule-set').value = 'classic';
  if (duel) $('seriesModeSelect').value = 'single';
  $('seriesModeSelect').disabled = duel;
  $('rule-set').disabled = duel;
  $('friend-options').hidden = duel; $('human-slots').disabled = duel;
  const humans = Number($('human-slots').value), withBots = !duel && humans < 8;
  const mapName = MAPS.find(map => map.id === selected('mapId'))?.name || '';
  const ruleName = $('rule-set').selectedOptions[0]?.textContent.split(' · ')[0] || '';
  const roster = duel ? '1대1' : withBots ? `4대4 · 사람 ${humans}명 + AI ${8 - humans}명` : '4대4 · 사람 8명';
  const team = withBots && ({blue:'블루 팀', pink:'핑크 팀'})[$('team-preference').value];
  $('friend-entry-summary').textContent = [mapName, roster, team, ruleName, itemModeLabel($('item-mode').checked)].filter(Boolean).join(' · ');
  $('team-preference').disabled = !withBots;
  if (!withBots) $('team-preference').value = 'auto';
  $('friend-help').textContent = duel ? '두 사람이 모이면 1대1로 시작해요.' : withBots ? `사람 ${humans}명이 모이면 AI ${8 - humans}명을 채워 4대4로 시작해요. 비랭크 · 팀당 최대 4명 · 내 팀 선택은 초대 링크에 포함되지 않아요.` : '8명이 모이면 4대4로 시작해요.';
  $('rule-help').textContent = ['relay','harmony'].includes($('rule-set').value)
    ? $('rule-set').value === 'harmony' ? `비랭크 하모니 · 서로 다른 아군 패스 +2, 팀 구출 +1! 한 번에 최대 4점, 먼저 7점. ${keyLabel(preferences.value.bindings.pass)}로 바라보는 방향에 패스하세요.` : '비랭크 4대4 · 중앙 별을 우리 팀 B / P 기지로 3번 전달하면 승리! 탈락해도 5초 후 복귀해요.'
    : duel ? '1대1은 클래식으로 진행해요. 마지막까지 살아남으면 승리!' : '클래식은 마지막까지 살아남은 팀이 승리해요.';
}
function newFriendRoomId() {
  const random = crypto.getRandomValues(new Uint32Array(2));
  return 'pop-' + Array.from(random, value => value.toString(16).padStart(8, '0')).join('');
}
function refreshInvite() {
  const automatic = state?.quickDuel || state?.matchmaking || matchmaking.view.busy;
  setChanged($('invite-button'), 'disabled', Boolean(connecting || state?.practice || automatic));
  if (state?.practice || automatic) {
    setChanged($('invite-url'), 'value', ''); setChanged($('invite-status'), 'textContent', automatic ? '자동 대전은 상대를 찾아 배정해요. 친구를 초대하려면 친구방을 만들어 주세요.' : 'AI 연습방은 공유할 수 없어요. 방을 나가 친구 대전을 준비해 주세요.');
  } else if ($('invite-url').value) {
    const url = buildInviteUrl(endpoints.publicHref, state ? { ...state, roomId: state.roomId || joinedRoomId } : selectionConfig());
    if ($('invite-url').value !== url) { setChanged($('invite-url'), 'value', url); setChanged($('invite-status'), 'textContent', '방 설정이 바뀌었어요. 초대 링크를 다시 복사해 주세요.'); }
  } else {
    setChanged($('invite-status'), 'textContent', state?.phase === 'waiting' ? '친구는 링크를 열고 이 방에 입장할 수 있어요.' : '친구는 링크를 열고 직접 입장해요. AI 연습방은 공유할 수 없어요.');
  }
}
$('invite-button').addEventListener('click', async () => {
  if (connecting || matchmaking.view.busy || state?.practice || state?.matchmaking || state?.quickDuel) return;
  if (!state && !$('room-id').value.trim()) {
    $('room-id').value = newFriendRoomId();
  }
  const url = buildInviteUrl(endpoints.publicHref, state ? { ...state, roomId: state.roomId || joinedRoomId } : selectionConfig());
  $('invite-url').value = url;
  let copied = false;
  try { await navigator.clipboard.writeText(url); copied = true; } catch {
    $('invite-url').focus(); $('invite-url').select();
    try { copied = document.execCommand('copy'); } catch { /* The visible URL supports manual copying. */ }
  }
  if ($('invite-url').value === url) $('invite-status').textContent = copied
    ? '초대 링크를 복사했어요. 친구에게 보내고 같은 방에 입장하세요.'
    : '아래 링크를 선택해 직접 복사해 주세요. 친구는 링크를 열고 입장하면 돼요.';
});

function renderResultSaving() {
  const view = resultSaving.update(state), label = $('result-saving');
  setChanged(label, 'hidden', view.hidden);
  setChanged(label.dataset, 'status', view.status);
  setChanged(label.dataset, 'matchId', state?.matchId || '');
  if (label.textContent !== view.text) label.textContent = view.text;
  if (view.refreshLeaderboard) {
    void refreshLeaderboard();
    const member = accountClient.getSession()?.user?.id;
    if (view.status === 'saved' && member) {
      void accountClient.getAccount().then(({user, profile}) => {
        if (user.id === member && accountClient.getSession()?.user?.id === member) memberChanged(accountClient.getSession(), profile);
      }).catch(() => {});
    }
  }
}
function renderSeries() {
  const series=viewModel.view.series;
  setChanged($('seriesHud'), 'hidden', !series);
  setChanged($('seriesGuide'), 'hidden', !series);
  setChanged($('resultSeries'), 'hidden', !series || state?.phase !== 'finished');
  if(!series) return;
  $('seriesHud').dataset.round=series.round; $('seriesHud').dataset.complete=String(series.complete);
  $('seriesRound').textContent=`${series.roundLabel} · ${mapNames[state.mapId] || state.mapId} · 비랭크`;
  $('seriesScore').textContent=series.scoreText;
  const mission=series.missionKnown ? `${series.missionLabel} · ${series.missionText} · 달성 팀 +1점` : series.missionLabel;
  if($('seriesMission').textContent!==mission) $('seriesMission').textContent=mission;
  $('seriesMissionHelp').textContent=series.missionHelp;
  $('seriesGoalNextStep').textContent=series.nextStep;
  const plan=JSON.stringify(series.roundPlan);
  if($('seriesRoundPlan').dataset.plan!==plan) {
    $('seriesRoundPlan').dataset.plan=plan;
    $('seriesRoundPlan').replaceChildren(...series.roundPlan.map(row=>Object.assign(document.createElement('li'),{textContent:`${row.round}라운드 · ${mapNames[row.mapId] || '맵 확인 중'} · ${row.missionLabel}`})));
  }
  $('seriesResultTitle').textContent=series.complete ? `${series.outcomeText} · ${series.scoreText}` : `파티 중간 기록 · ${series.scoreText}`;
  $('partyOwnPanel').hidden=!series.complete;
  if(series.complete) {
    $('partyOwnTotals').textContent=contributionText(series.personal?.totals);
    const personal=JSON.stringify(series.personal?.rounds || []);
    if($('partyOwnRounds').dataset.rounds!==personal) {
      $('partyOwnRounds').dataset.rounds=personal;
      $('partyOwnRounds').replaceChildren(...(series.personal?.rounds || []).map(row=>Object.assign(document.createElement('li'),{textContent:`${row.round}라운드 · ${mapNames[row.mapId] || '맵 확인 중'} · ${contributionText(row.totals)}`})));
    }
  }
  const signature=JSON.stringify(series.history);
  if($('seriesHistory').dataset.history!==signature) {
    $('seriesHistory').dataset.history=signature;
    $('seriesHistory').replaceChildren(...series.history.map(round=>{
      const row=document.createElement('li'), mission=round.mission;
      const bonuses=['blue','pink'].filter(team=>numeric(mission?.progress?.[team])>=numeric(mission?.target) && numeric(mission?.target)>0).map(team=>team==='blue'?'B':'P');
      row.textContent=`${round.round}라운드 · ${mapNames[round.mapId] || round.mapId} · B ${numeric(round.points?.blue)} : ${numeric(round.points?.pink)} P · ${round.outcome?.draw ? '무승부' : `${round.outcome?.winnerTeam==='blue'?'블루':'핑크'} 승리`}${bonuses.length ? ` · ${bonuses.join('·')} 협동 목표 +1점` : ' · 협동 목표 미달성'}`;
      return row;
    }));
  }
}
function renderScoreboard(players) {
  const scores = state.result?.scoreboard || players;
  const rows = document.createDocumentFragment();
  [...scores].sort((a, b) => numeric(b.score) - numeric(a.score)).forEach(player => {
    const row = document.createElement('div'); row.className = 'score-row'; row.dataset.team = player.team || '';
    const position = document.createElement('span'); position.textContent = scorePlace(scores, player);
    const isBot = player.isBot ?? players.find(p => p.id === player.id)?.isBot;
    const name = document.createElement('strong'); name.textContent = `${player.team ? `${player.team === 'pink' ? 'P' : 'B'} · ` : ''}${player.name}${player.id === playerId ? ' (나)' : ''}${isBot ? ' · AI' : ''}`;
    const rescues = document.createElement('small'); rescues.className = 'rescue-score'; rescues.textContent = `${['relay','harmony'].includes(state.ruleSet) ? `전달 ${numeric(player.deliveries)}회 · ` : ''}구조 ${numeric(player.rescues)}회${['relay','harmony'].includes(state.ruleSet) ? ` · 패스 ${numeric(player.passes)} · 가로채기 ${numeric(player.interceptions)}` : ''}`;
    const score = document.createElement('b'); score.textContent = `${numeric(player.score).toLocaleString()}점`;
    row.append(position, name);
    if (state.mode === 'team') row.append(rescues);
    row.append(score);
    if (!state.practice && !isBot) {
      const participant = players.find(member => member.id === player.id);
      const ready = state.rematch?.readyPlayerIds?.includes(player.id);
      const badge = document.createElement('small');
      badge.className = 'player-ready-state';
      badge.dataset.ready = String(Boolean(ready));
      badge.textContent = !participant ? '방 나감' : participant.connected === false ? '복귀 대기' : ready ? '준비 완료' : '준비 전';
      row.append(badge);
    }
    rows.append(row);
  });
  const me = scores.find(player => player.id === playerId), rescuers = scores.filter(player => numeric(player.rescues) > 0);
  const recognition = numeric(me?.rescues) > 0 ? `팀을 살린 나의 구조 ${numeric(me.rescues)}회!` : rescuers.length ? `구조로 팀을 지킨 플레이어: ${rescuers.map(player => `${player.name} ${numeric(player.rescues)}회`).join(', ')}` : '이번 판은 구조 0회 · 다음에는 버블 아군 옆으로 가서 팀을 구해 보세요.';
  $('rescue-recognition').hidden = state.mode !== 'team';
  $('rescue-recognition').textContent = viewModel.view.training?.achievement ? `${viewModel.view.training.achievement.text} · 비랭크 훈련, 전적과 랭킹에 저장하지 않아요.` : `${['relay','harmony'].includes(state.ruleSet) ? `${state.ruleSet === 'harmony' ? '하모니' : '팝 릴레이'} · B ${numeric(state.result?.relayScores?.blue)} : ${numeric(state.result?.relayScores?.pink)} P · 비랭크, 전적과 랭킹에 저장하지 않아요. ` : state.training ? `${viewModel.view.training.label} · 전적과 랭킹에 저장하지 않아요. ` : state.practice ? 'AI 연습전 · 전적과 랭킹에 저장하지 않아요. ' : state.withBots ? '친구 + AI · 전적과 랭킹에 저장하지 않아요. ' : ''}${recognition}`;
  const shareable = Boolean(myResultCard()); $('download-result-button').disabled = !shareable; $('share-result-button').disabled = !shareable;
  $('scoreboardTitle').textContent=state.series ? `${state.series.round}라운드 개인 점수 · 이번 판 기록` : '이번 경기 개인 점수';
  $('download-result-button').textContent=state.series?.complete ? '파티 전체 내 카드 저장' : '내 결과 카드 저장';
  const shareLabel = state.series?.complete ? '파티 전체 내 기여' : '내 결과';
  $('share-result-button').textContent = canInviteFromResult() ? `${shareLabel}와 초대 공유` : `${shareLabel} 공유`;
  $('scoreboard-rows').replaceChildren(rows); $('match-scoreboard').hidden = false;
}
$('refresh-leaderboard').addEventListener('click', refreshLeaderboard);
function resetView() {
  localAssistantPanel.update(null);
  hudPending = false;
  battlePickups.reset();
  viewModel.reset(); localUserId = null; lastPhase = null; joinedRoomId = null; canvas.dataset.phase = 'preview'; canvas.dataset.practice = 'false';
  // Leaving clears the local player even when the projected queue state stays idle.
  updateMatchActions(matchmaking.view);
  $('seriesHud').hidden=true; $('seriesGuide').hidden=true; $('resultSeries').hidden=true; $('nextMatchButton').hidden=true;
  renderResultSaving(); clearShareFeedback();
  updateRuleSelection(); canvas.dataset.ruleSet = $('rule-set').value; canvas.dataset.round = '0'; canvas.dataset.carrierId = '';
  experience.reset($('item-mode').checked, $('rule-set').value); resetEvents(); $('match-kind').textContent = ['relay','harmony'].includes($('rule-set').value) ? `${$('rule-set').value === 'harmony' ? '하모니' : '팝 릴레이'} · 비랭크` : '대전 준비';
  $('phase').textContent = '입장 준비'; $('timer').textContent = '02:00'; $('player-count').textContent = `0 / ${selectedCapacity()}명`;
  renderLiveScoreboard($, liveScoreboard({mode: 'team', players: []}, null));
  $('room-label').textContent = '입장 대기';
  $('battle-trait').hidden = true;
  $('replay-button').hidden = true; $('replay-button').disabled = false;
  $('match-rules').textContent = itemModeLabel($('item-mode').checked); document.querySelector('.item-mode-toggle b').textContent = $('item-mode').checked ? 'ON' : 'OFF'; $('match-scoreboard').hidden = true;
  $('roster').replaceChildren(Object.assign(document.createElement('p'), { className: 'empty-state', textContent: '혼자라면 AI 연습전으로 바로 시작하세요. 입장하면 B 블루 / P 핑크 팀과 AI 표시를 볼 수 있어요.' }));
  showOverlay('준비됐나요?', 'AI와 바로 연습하거나 친구들과 같은 방에 입장하세요.');
  $('pass-button').hidden = true; $('relay-status').hidden = true; document.querySelector('.rescue-alert-slot').classList.remove('has-relay');
  renderTraining();
  refreshInvite();
  renderPreview();
}
function disconnect(message = '방에서 나왔어요. 다시 준비해 주세요.', isError = false, notifyServer = true) {
  dailyWaterway.end();
  renderWaterwayLobby();
  renderWaterwayHud();
  nextDuelSocket = null;
  matchmaking.reset();
  operation++; clearTimeout(joinTimer); clearTimeout(retryTimer);
  recovering = false; resumeBusy = false; recovery.stop(); resumeRecord = null; resumeStore.clear();
  const old = socket; socket = null;
  if (old) { if (notifyServer && old.readyState === WebSocket.OPEN) old.send(JSON.stringify({ type: 'leave' })); old.close(); }
  connecting = false; document.body.classList.remove('in-room'); fields.disabled = false; $('join-button').disabled = !config; $('practice-button').disabled = false; $('leave-button').hidden = true;
  setAppearance(memberLoadout.appearance);
  resetControls(); resetView(); canvas.dataset.connection = 'disconnected';
  syncMatchScreen(); shell.show('lobby'); setStatus(message, isError);
}
async function authenticate() {
  if (config?.allowDevGuests) { localUserId = null; return null; }
  const token = await accountClient.getAccessToken();
  if (!token) throw new Error('회원 로그인 후 사람 대전에 입장할 수 있어요.');
  localUserId = accountClient.getSession()?.user?.id || null;
  return token;
}

async function onlineIdentity() {
  let name = $('nickname').value.trim() || 'Popper';
  const useProfileName = pendingOnlinePlay && !nameEdited;
  clearEmailReturn();
  pendingOnlinePlay = null;
  if (useProfileName) {
    const attempt = operation;
    try {
      const { user, profile } = await accountClient.getAccount();
      const session = accountClient.getSession();
      name = profile.nickname;
      if (operation === attempt && session?.user?.id === user.id) memberChanged(session, profile);
    }
    catch { name = ''; } // The game server can use the verified signup nickname.
  }
  return { accessToken: await authenticate(), name };
}

function renderRecovery() {
  const seconds = Math.ceil(recovery.remaining() / 1000);
  viewModel.configure({connection:'reconnecting'}); canvas.dataset.connection = 'reconnecting';
  $('phase').textContent = '복구 중';
  $('replay-button').disabled = true; $('dart-button').disabled = true;
  const message = `${navigator.onLine === false ? '인터넷 연결을 기다리고 있어요.' : '같은 캐릭터로 돌아가고 있어요.'} 복귀 시도 ${seconds}초 남음 · 경기는 계속 진행돼요.`;
  setStatus(message); showOverlay('연결 복구 중', message);
}
function queueResume() {
  clearTimeout(retryTimer);
  if (!recovering || suspended || resumeBusy) return;
  const delay = recovery.nextDelay();
  if (delay === null) { disconnect('연결을 복구하지 못했어요. 네트워크를 확인하고 새 경기를 시작해 주세요.', true, false); return; }
  retryTimer = setTimeout(() => { if (navigator.onLine === false) queueResume(); else void tryResume(); }, delay);
}
function beginRecovery(ws = socket) {
  if (ws && socket !== ws) return;
  flushPendingHud();
  localAssistantPanel.update(null);
  battlePickups.reset();
  operation++; clearTimeout(joinTimer); resumeBusy = false;
  const old = socket; socket = null; if (old) old.close();
  if (!resumeRecord) { disconnect('대전 서버에 연결할 수 없어요. 다시 시도해 주세요.', true, false); return; }
  recovering = true; connecting = true; recovery.start(resumeRecord.reconnectGraceMs);
  fields.disabled = true; $('join-button').disabled = true; $('practice-button').disabled = true; $('leave-button').hidden = false;
  document.body.classList.add('in-room'); resetControls(); cancelBindingCapture();
  renderRecovery(); syncMatchScreen(); queueResume();
}
async function tryResume() {
  if (!recovering || !resumeRecord || suspended || resumeBusy) return;
  clearTimeout(retryTimer);
  if (recovery.remaining() <= 0) { queueResume(); return; }
  const attempt = ++operation, record = resumeRecord;
  resumeBusy = true;
  try {
    // Recovery can be the first successful configuration after a failed page load.
    // Restore both the member and online controls before authenticating this seat.
    if (!record.practice && !config) configureOnlinePlay(await loadConfig());
    if (attempt !== operation || suspended) return;
    const accessToken = record.practice ? null : await authenticate();
    if (attempt !== operation || suspended) return;
    openSocket({ type: 'resume', roomId: record.roomId, playerId: record.playerId, resumeToken: record.resumeToken, accessToken }, record.practice, true);
  } catch {
    if (attempt !== operation) return;
    resumeBusy = false; queueResume();
  }
}
function restoreSelections(message) {
  const me = message.players?.find(player => player.id === playerId);
  // Fixed courses keep the player's chosen map and rules intact.
  if ((dailyWaterway.active || message.aiPartner) && message.practice) return;
  // A link opened in this tab can target a different room than the one being resumed.
  const invitedRoom = keepFriendSelection && $('room-id').value.trim();
  const pendingInvite = invitedRoom && invitedRoom !== message.roomId;
  const restoreRules = !pendingInvite && !message.training;
  if (restoreRules) {
    $('mode').value = message.mode;
    $('rule-set').value = message.ruleSet || 'classic';
    $('item-mode').checked = message.itemMode !== false;
    $('seriesModeSelect').value = message.seriesMode || 'single';
  }
  if (!pendingInvite && !message.practice) {
    $('human-slots').value = String(message.humanSlots || 8);
    if (!message.matchmaking) $('room-id').value = message.quickDuel ? '' : message.roomId;
  }
  for (const [name, value] of [['mapId', message.mapId], ['characterId', me?.characterId], ['skinId', me?.skinId]]) {
    if (!restoreRules && name === 'mapId') continue;
    const input = [...form.querySelectorAll(`input[name="${name}"]`)].find(element => element.value === value);
    if (input) input.checked = true;
  }
  if (me?.name) $('nickname').value = me.name;
  if (me?.orbSkinId) $('orb-skin').value = me.orbSkinId;
  updateRuleSelection();
  renderPreview();
}
function openSocket(payload, practice, isResume = false) {
  function updateQueueConnection() {
    clearTimeout(joinTimer);
    connecting = matchmaking.view.busy;
    if (!connecting && !playerId) {
      // A rejected or completed search no longer needs a server connection.
      socket = null;
      ws.close();
    }
    fields.disabled = connecting || Boolean(playerId);
    $('join-button').disabled = fields.disabled || !config;
    $('practice-button').disabled = fields.disabled;
    if (state) updateHud();
    renderMatchmaking(matchmaking.view); renderTraining(); refreshInvite();
  }
  const ws = transport.connect(payload, { onMessage(message) {
    if (socket !== ws || suspended || ws === nextDuelSocket) return;
    lastMessageAt = Date.now();
    if (message.type === 'pong') { networkTiming.pong(performance.now()); return; }
    if (message.type === 'assistant_invite') { localAssistantPanel.receive(message); return; }
    if (message.type === 'queue_state') {
      if (!matchmaking.receive(message)) return;
      if (message.status === 'searching' && state && !matchmaking.view.preserveResult) {
        resumeRecord=null; resumeStore.clear(); resetControls(); resetView(); document.body.classList.remove('in-room'); $('leave-button').hidden=true;
      }
      updateQueueConnection();
    } else if (message.type === 'joined') {
      if ((message.requestId || message.resumed) && !matchmaking.acceptJoined(message,isResume ? resumeRecord : null)) {
        if(message.requestId === matchmaking.view.requestId && matchmaking.view.status === 'cancelled') disconnect('상대 찾기를 취소했어요.');
        return;
      }
      if (message.requestId) { viewModel.reset(); resumeRecord=null; resumeStore.clear(); lastPhase=null; }
      battlePickups.reset();
      viewModel.configure({playerId:message.playerId}); joinedRoomId = message.roomId;
      friendJournal.enter(message.roomId, message.playerId);
      if (message.resumeToken) {
        resumeRecord = { roomId: message.roomId, playerId: message.playerId, resumeToken: message.resumeToken, reconnectGraceMs: message.reconnectGraceMs, practice };
        resumeStore.save(resumeRecord);
      }
      document.body.classList.add('in-room'); $('leave-button').hidden = false;
      if (!isResume) {
        connecting = false; window.scrollTo({ top: 0, behavior: 'instant' });
        setStatus(payload.aiPartnerStyle ? 'AI 파트너와 입장했어요. 전적과 랭킹에 저장하지 않아요.' : practice ? 'AI 연습전 · 전적과 랭킹에 저장하지 않아요.' : '입장했어요. 모두 모이면 자동으로 시작해요.');
      }
      $('room-label').textContent = message.quickDuel ? '빠른 1대1' : message.requestId ? '자동 등급전 · 사람 8명' : practice ? '비공개 AI 연습방' : message.roomId;
    } else if (message.type === 'state' && playerId) {
      if (!viewModel.canReceive(message)) return;
      networkTiming.observe(message,performance.now());
      if (!message.players?.some(player => player.id === playerId)) { disconnect('현재 방에서 참가 정보를 찾을 수 없어요. 다시 입장해 주세요.', true, false); return; }
      const previous = state;
      if (state?.training && (state.training.stage !== message.training?.stage || state.training.status !== message.training?.status)) resetControls();
      if (state && (message.matchId !== state.matchId || numeric(message.round) !== numeric(state.round))) {
        if (pendingLeave) closeSettings();
        resetControls(); experience.reset(message.itemMode !== false, message.ruleSet); resetEvents(true); lastPhase = null;
        $('match-scoreboard').hidden = true; clearShareFeedback(); $('replay-button').hidden = true; $('replay-button').disabled = false;
      }
      const restored = recovering;
      if (!state || restored) restoreSelections(message);
      if (restored) { resetControls(); experience.baseline(); renderEvents(message, message.players.find(player => player.id === playerId), true); }
      clearTimeout(joinTimer); resumeBusy = false; recovering = false; connecting = matchmaking.view.busy; recovery.stop(); clearTimeout(retryTimer);
      const trainingActivated = message.training?.status === 'active' && state?.training?.status !== 'active';
      const trainingPrepared = message.training?.status === 'ready' && (state?.training?.status !== 'ready' || state?.training?.stage !== message.training.stage);
      if (viewModel.view.connection !== 'connected') {
        canvas.dataset.connection = 'connected';
        viewModel.configure({ connection: 'connected' });
      }
      viewModel.receive(message, {takeOwnership:true});
      arenaRenderer.observe({...viewModel.view,reducedMotion:experience.reducedMotion},performance.now());
      battlePickups.observe(message, playerId);
      dailyWaterway.observe(message, viewModel.view.me);
      const discoveries = friendJournal.observe(message, viewModel.view.me, dailyWaterway.active);
      experience.update(message, viewModel.view.me, viewModel.view, localUserId);
      renderEvents(message, viewModel.view.me);
      // The renderer and event consumers see every packet. Only the HUD can
      // skip unread intermediate values when a burst arrives between paints.
      hudPending = !restored && !connecting && !viewModel.view.modalOpen && !document.hidden &&
        shell.screen === 'battle' && arenaFrame !== null &&
        previous?.phase === 'playing' && message.phase === 'playing' && !previous.training && !message.training &&
        previous.roomId === message.roomId && previous.matchId === message.matchId && previous.round === message.round;
      if (!hudPending) updateHud();
      if (discoveries.length) {
        const labels = FRIENDS.filter(friend => discoveries.includes(friend.id)).map(friend => friend.label);
        const notice = `물가 친구 발견! ${labels.join(' · ')} · 로비 도감에서 만나 보세요.`;
        showBattleCaption(notice);
        $('event-announcement').textContent = notice;
      }
      if (trainingActivated) canvas.focus({ preventScroll: true });
      else if (trainingPrepared) $('training-ready-button').focus({ preventScroll: true });
      if (restored) setStatus('연결을 복구했어요. 같은 캐릭터로 계속 플레이하세요.');
    } else if (message.type === 'error') {
      if (message.requestId) {
        if (!matchmaking.fail(message)) return;
        setStatus(matchmaking.view.message,true); updateQueueConnection(); return;
      }
      if (isResume && message.code === 'authentication_unavailable') { beginRecovery(ws); return; }
      if (['server_draining','service_busy','server_busy','rate_limited','stale_match'].includes(message.code)) {
        const hint=queueErrorText(message.code); setStatus(hint,true);
        if (state) { viewModel.configure({pendingReady:null}); updateHud(); return; }
      }
      disconnect(errors[message.code] || queueErrorText(message.code), true, false);
    }
  }, onClose(event) {
    if (socket !== ws || suspended) return;
    if (ws === nextDuelSocket) {
      disconnect('이전 경기에서 나왔어요.', false, false);
      if (event.code === 1000) startQuickDuel();
      else setStatus('연결이 끊겼어요. 빠른 1대1을 다시 선택해 주세요.', true);
      return;
    }
    if (event.code === 4001) disconnect('다른 창에서 같은 참가자로 연결했어요. 이 창의 복귀를 종료합니다.', true, false);
    else if(event.code === 1008 || event.code === 1013 && !resumeRecord) disconnect(queueErrorText(event.code),true,false);
    else beginRecovery(ws);
  }, onError() { if (socket === ws && !suspended) beginRecovery(ws); } });
  socket = ws;
  networkTiming.reset();
  lastMessageAt = Date.now();
  joinTimer = setTimeout(() => {
    if (socket !== ws) return;
    if (isResume) beginRecovery(ws);
    else disconnect('연결 시간이 초과됐어요. 다시 시도해 주세요.', true);
  }, isResume ? Math.min(8000, recovery.remaining()) : 15000);
}

async function join(practice = false, training = false, trainingMode = 'classic', {route, aiPartnerStyle, retryRules} = {}) {
  if ((!practice && !config) || connecting || matchmaking.view.busy || playerId) return;
  if (route && practice && !training) {
    const {mapId, itemMode, mode, ruleSet, seriesMode, humanSlots} = selectionConfig();
    dailyWaterway.start(route, {mapId, itemMode, mode, ruleSet, seriesMode, humanSlots, teamPreference: $('team-preference').value});
  }
  else dailyWaterway.end();
  const destination = practice
    ? { practice: true, ...(training ? { training: true, ...(trainingMode === 'harmony' ? { trainingMode } : {}) } : {}) }
    : joinDestination(selectionConfig());
  if (!practice && !config?.allowDevGuests && !accountClient.getSession()) { openAccount('login', destination.quickDuel ? 'quick' : 'friend'); return; }
  matchmaking.reset();
  resetControls(); cancelBindingCapture();
  const attempt = ++operation;
  resumeRecord = null; resumeStore.clear();
  connecting = true; fields.disabled = true; $('join-button').disabled = true; $('practice-button').disabled = true; $('training-button').disabled = true; $('harmony-training-button').disabled = true; $('harmony-training-panel-button').disabled = true;
  canvas.dataset.connection = 'connecting';
  syncMatchScreen();
  if (aiPartnerStyle) setStatus('AI 파트너와 함께할 비랭크 2대2 대전을 준비하고 있어요…');
  else setStatus(training ? `4단계 ${trainingMode === 'harmony' ? '하모니 패스' : '구조'} 훈련을 준비하고 있어요…` : practice ? 'AI 7명과 함께할 비랭크 연습방을 준비하고 있어요…' : '로그인하고 방을 찾고 있어요…');
  const selection = { characterId: selected('characterId'), skinId: selected('skinId'), orbSkinId: $('orb-skin').value, mapId: training ? 'garden' : selected('mapId'), mode: practice ? 'team' : $('mode').value, itemMode: training || $('item-mode').checked, ruleSet: training ? trainingMode === 'harmony' ? 'harmony' : 'classic' : $('rule-set').value, seriesMode: training || !practice && $('mode').value === 'duel' ? 'single' : $('seriesModeSelect').value };
  if (practice && retryRules) Object.assign(selection, retryRules);
  if (practice) Object.assign(selection, practiceSelection({
    training, route, aiPartnerStyle, itemMode: selection.itemMode, practiceItem: preferences.value.loadout.practiceItemId,
  }));
  // Opt in on loopback even if its config fetch is still in flight; the server gates this independently.
  if (selection.aiPartnerStyle && location.hostname === '127.0.0.1') selection.assistantReadyRoom = true;
  if (!practice && selection.mode === 'team') {
    selection.humanSlots = Number($('human-slots').value);
    if (selection.humanSlots < 8) selection.teamPreference = $('team-preference').value;
  }
  experience.reset(selection.itemMode, selection.ruleSet); refreshInvite();
  try {
    const identity = practice ? { name: $('nickname').value.trim() || 'Popper' } : await onlineIdentity();
    if (!practice || accountClient.getSession()) Object.assign(selection, await matchAppearance());
    if (attempt !== operation || suspended) return;
    const friendId = friendJournal.equipped;
    openSocket({ type: 'join', reconnect: true, ...destination, ...identity, ...selection, ...(friendId ? { friendId } : {}) }, practice);
  } catch (error) { if (attempt === operation) disconnect(error.name === 'TimeoutError' ? '로그인 시간이 초과됐어요. 다시 시도해 주세요.' : error.message, true); }
}
function updateMatchActions(view) {
  const quickDuel = $('quick-duel'), ranked = $('rankedButton'), lobbyRanked = $('lobby-ranked');
  const quickDisabled = !config || connecting || Boolean(playerId) || view.busy;
  const rankedDisabled = !view.canStart || connecting;
  if (quickDuel.disabled !== quickDisabled) quickDuel.disabled = quickDisabled;
  if (ranked.disabled !== rankedDisabled) ranked.disabled = rankedDisabled;
  if (lobbyRanked.disabled !== (!config || rankedDisabled)) lobbyRanked.disabled = !config || rankedDisabled;
  const next = $('nextMatchButton');
  const finishedDuel = state?.quickDuel && state.phase === 'finished';
  const hidden = !(finishedDuel || state?.matchmaking && state.phase === 'finished');
  const disabled = finishedDuel ? connecting || recovering || Boolean(nextDuelSocket) : !view.canNextMatch;
  if (next.hidden !== hidden) next.hidden = hidden;
  if (next.disabled !== disabled) next.disabled = disabled;
}
function renderMatchmaking(view) {
  if (viewModel.view.queueBusy !== view.busy) viewModel.configure({queueBusy:view.busy});
  updateMatchActions(view);
  const panel = $('matchmakingPanel');
  if (view.status === 'expired' && panel.dataset.status !== 'expired') setStatus(view.message);
  panel.hidden = !view.visible; panel.dataset.status=view.status;
  const queueStatus = $('queueStatus');
  if (queueStatus.textContent !== view.message) queueStatus.textContent = view.message;
  $('queueIdentity').textContent=view.identity;
  $('queueIdentity').hidden=!['authenticating','searching'].includes(view.status);
  const elapsed = view.elapsedSeconds;
  $('queueElapsed').textContent=view.remainingSeconds === null ? '—' :
    `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}`;
  $('queueRadius').textContent=view.searchRadius === null ? '검색 범위 확인 중' : `내 등급 기준 ±${view.searchRadius}점`;
  $('queuePolicyText').textContent=view.policyText;
  $('queueRemaining').textContent=view.remainingSeconds === null ? '남은 검색 시간 확인 중' : `검색 종료까지 최대 ${view.remainingSeconds}초`;
  $('queueWiden').textContent=view.remainingSeconds === 0 ? '서버의 검색 종료 확인 중' : view.searchRadius===400 ? '검색 범위 최대 ±400점' : view.nextWidenSeconds === null ? '다음 확대 확인 중' : `다음 범위 확대까지 ${view.nextWidenSeconds}초`;
  for(const id of ['queueElapsed','queueRadius','queueRemaining','queueWiden']) $(id).hidden=view.status !== 'searching';
  $('queueCancelButton').disabled=!view.canCancel; $('queueCancelButton').hidden=!view.busy;
  $('queuePracticeButton').disabled=!view.canPractice;
  syncMatchScreen();
}
matchmaking.subscribe(renderMatchmaking);
const requestId = () => `queue_${crypto.randomUUID()}`;
async function findRankedMatch() {
  if (!config?.allowDevGuests && !accountClient.getSession()) { openAccount('login', 'ranked'); return; }
  const id=requestId();
  if (connecting || !matchmaking.begin(id)) return;
  resetControls(); cancelBindingCapture(); resumeRecord=null; resumeStore.clear();
  if(socket) { socket.close(); socket=null; }
  const attempt=++operation; connecting=true; fields.disabled=true;
  $('join-button').disabled=true; $('practice-button').disabled=true;
  setStatus('사람 8명의 등급전을 준비하고 있어요.'); refreshInvite(); renderTraining();
  try {
    const {accessToken, name}=await onlineIdentity();
    const selection=await matchAppearance();
    if(attempt !== operation || suspended || matchmaking.view.requestId !== id) return;
    const friendId = friendJournal.equipped;
    const payload=matchmaking.joinPayload(accessToken,{...selection,name,...(friendId ? {friendId} : {})}); if(!payload) return;
    openSocket(payload,false);
  } catch {
    if(attempt !== operation) return;
    matchmaking.fail({requestId:id,code:'authentication_unavailable'}); connecting=false;
    fields.disabled=false; $('join-button').disabled=!config; $('practice-button').disabled=false;
    renderMatchmaking(matchmaking.view); renderTraining(); setStatus(matchmaking.view.message,true);
  }
}
function cancelRankedMatch() {
  const preserve=matchmaking.view.preserveResult;
  if(!matchmaking.cancel()) return;
  if (matchmaking.view.cancelDeliveryFailed) { beginRecovery(); return; }
  operation++; clearTimeout(joinTimer); connecting=matchmaking.view.busy;
  if(!preserve) {
    const old=socket; socket=null; old?.send({type:'leave'}); old?.close(); resumeRecord=null; resumeStore.clear();
    document.body.classList.remove('in-room'); resetControls(); resetView(); $('leave-button').hidden=true;
  } else if(state) updateHud();
  fields.disabled=Boolean(playerId); $('join-button').disabled=Boolean(playerId) || !config; $('practice-button').disabled=Boolean(playerId);
  renderMatchmaking(matchmaking.view); renderTraining(); refreshInvite(); setStatus('상대 찾기를 취소했어요.');
}
$('rankedButton').addEventListener('click',()=>void findRankedMatch());
$('queueCancelButton').addEventListener('click',cancelRankedMatch);
$('queuePracticeButton').addEventListener('click',()=>{
  if(!matchmaking.view.canPractice) return;
  if(matchmaking.view.busy) cancelRankedMatch();
  disconnect('AI 연습으로 이동해요. 이 경기는 비랭크예요.'); void join(true);
});
$('nextMatchButton').addEventListener('click',()=>{
  if (state?.quickDuel && state.phase === 'finished') {
    if (!socket || nextDuelSocket || connecting || recovering) return;
    // Acknowledge departure before the new socket claims the same member.
    if (!socket.send({ type: 'leave' })) { disconnect('연결을 확인하고 빠른 1대1을 다시 선택해 주세요.', true, false); return; }
    nextDuelSocket = socket;
    resumeRecord = null; resumeStore.clear();
    connecting = true; syncMatchScreen(); setStatus('다음 1대1 상대를 찾고 있어요.');
    clearTimeout(joinTimer);
    joinTimer = setTimeout(() => disconnect('이전 방의 종료를 확인하지 못했어요. 다시 시도해 주세요.', true), 15000);
    return;
  }
  if(matchmaking.nextMatch(requestId())) { connecting=true; updateHud(); refreshInvite(); }
});
form.addEventListener('submit', event => { event.preventDefault(); void join(); });
$('practice-button').addEventListener('click', () => { void join(true); });
function startTraining(mode = 'classic') {
  if (connecting || state && !(state.training && state.phase === 'finished')) return;
  if (state) disconnect('새 훈련을 준비하고 있어요.');
  void join(true, true, mode);
}
$('training-button').addEventListener('click', () => startTraining(viewModel.view.training?.mode || 'classic'));
$('harmony-training-button').addEventListener('click', () => startTraining('harmony'));
$('harmony-training-panel-button').addEventListener('click', () => startTraining('harmony'));
$('quick-training').addEventListener('click', () => startTraining('classic'));
$('quick-practice').addEventListener('click', () => { void join(true); });
const partnerDialog = $('ai-partner-dialog');
$('quick-ai-partner').addEventListener('click', () => {
  if (playerId || connecting || recovering || matchmaking.view.busy || partnerDialog.open) return;
  $('ai-partner-start').textContent = config?.localAssistantReady ? '준비실 입장' : '초대하고 시작';
  partnerDialog.showModal();
  partnerDialog.querySelector('input:checked').focus({preventScroll:true});
});
$('ai-partner-close').addEventListener('click', () => partnerDialog.close());
$('ai-partner-form').addEventListener('submit', event => {
  event.preventDefault();
  if (!partnerDialog.open) return;
  const aiPartnerStyle = event.currentTarget.elements.aiPartnerStyle.value;
  partnerDialog.close();
  void join(true, false, 'classic', {aiPartnerStyle});
});
function startDailyWaterway(retry = false) {
  if (connecting || recovering || matchmaking.view.busy) return;
  if ((retry && !dailyWaterway.active) || (!retry && (state || playerId))) return;
  const route = waterwayForDate();
  if (retry) disconnect('오늘의 코스를 다시 준비해요.');
  void join(true, false, 'classic', {route});
}

function renderWaterwayLobby() {
  const route = waterwayForDate(), best = dailyWaterway.best(route.day);
  const panel = $('daily-waterway-lobby');
  panel.dataset.day = route.day;
  panel.dataset.stage = best === null ? 'available' : 'complete';
  panel.dataset.ticks = best ?? '';
  $('daily-waterway-course').textContent = route.day.slice(5).replace('-', '/') + ' · ' + mapNames[route.mapId] + ' · 부표에 물폭탄을 놓고 안전 부표로 대피하세요.';
  $('daily-waterway-best').textContent = best === null ? '비랭크 AI전 · 매일 한국 시간 0시 새 코스' : '이 기기의 오늘 최고 ' + waterwaySeconds(best);
}

function waterwayMarker() {
  const run = dailyWaterway.active;
  if (!run || ['complete', 'failed'].includes(run.stage)) return null;
  return run.stage === 'escape' ? run.route.safe : run.route.launch;
}

function renderWaterwayHud() {
  const run = dailyWaterway.active;
  const hud = $('daily-waterway-hud'), result = $('daily-waterway-result'), status = $('daily-waterway-status');
  if (!run && hud.hidden && result.hidden) return;
  hud.hidden = result.hidden = !run;
  if (!run) return;
  if (hud.dataset.stage === run.stage && hud.dataset.day === run.day && hud.dataset.ticks === String(run.ticks ?? '')) return;
  const marker = waterwayMarker();
  const copy = {
    route: '1/3 · 노란 부표로 이동 · 출발점에서 ' + waterwayDirections({x: 1, y: 1}, run.route.launch),
    plant: '2/3 · 노란 부표 위에서 물폭탄을 놓으세요.',
    escape: '3/3 · 깃발 부표로 대피 · 설치 지점에서 ' + waterwayDirections(run.route.launch, run.route.safe),
    failed: '도전 종료 · 다시 도전해 두 부표를 연결하세요.'
  };
  const previous = status.dataset.stage, current = run.stage;
  const text = current === 'complete' ? '물길 완주 · ' + waterwaySeconds(run.ticks) : copy[current];
  if (status.textContent !== text) { status.textContent = text; $('daily-waterway-outcome').textContent = text; }
  status.dataset.stage = current;
  status.dataset.targetX = marker?.x ?? '';
  status.dataset.targetY = marker?.y ?? '';
  for (const panel of [hud, result]) {
    panel.dataset.stage = current; panel.dataset.day = run.day; panel.dataset.ticks = run.ticks ?? '';
  }
  const retry = $('daily-waterway-retry');
  retry.hidden = current !== 'complete' && current !== 'failed';
  if (!retry.hidden) retry.textContent = waterwayRetryLabel(run);
  if (current === 'complete' && previous !== current) renderWaterwayLobby();
}
function startQuickDuel() {
  if (!config || connecting || playerId || matchmaking.view.busy) return;
  keepFriendSelection = false;
  $('mode').value = 'duel'; $('room-id').value = ''; $('invite-url').value = '';
  updateRuleSelection();
  void join();
}
$('quick-duel').addEventListener('click', startQuickDuel);
function prepareFriendMatch() {
  if (connecting || state && !(state.training && state.phase === 'finished')) return;
  shell.friendSetup(true, Boolean(keepFriendSelection));
  if (!state && keepFriendSelection) {
    shell.show('maps'); setStatus('선택한 친구방의 맵과 규칙을 확인하고 입장하세요.');
    return;
  }
  const continueRuleSet = viewModel.view.training?.continueRuleSet;
  if (state) disconnect('친구와 함께할 팀전을 준비해요.');
  if (continueRuleSet) $('rule-set').value=continueRuleSet;
  $('mode').value = 'team'; $('human-slots').value = '2'; $('team-preference').value = 'auto'; $('room-id').value = newFriendRoomId(); $('invite-url').value = '';
  keepFriendSelection = true;
  resetView(); setStatus('친구 2명 + AI 6명의 4대4 · 맵과 팀을 고르고 입장하면 친구를 초대할 수 있어요.');
  shell.show('maps');
  $('join-button').focus({ preventScroll: true });
}
$('quick-friends').addEventListener('click', prepareFriendMatch);
$('training-friends-button').addEventListener('click', prepareFriendMatch);
$('training-practice-button').addEventListener('click', () => {
  if (connecting || !state?.training || state.phase !== 'finished') return;
  const continueRuleSet = viewModel.view.training?.continueRuleSet;
  disconnect('AI와 함께 실전에 도전해요.');
  if (continueRuleSet) { $('mode').value='team'; $('rule-set').value=continueRuleSet; updateRuleSelection(); }
  void join(true);
});
$('training-ready-button').addEventListener('click', () => {
  if (recovering || connecting || state?.training?.status !== 'ready' || state.phase !== 'playing' || socket?.readyState !== WebSocket.OPEN) return;
  resetControls(); cancelBindingCapture(); viewModel.trainingReady();
});
function restartPrivatePractice() {
  const training = Boolean(state.training);
  const aiPartnerStyle = state.aiPartner?.style;
  // The setup form may already describe the next invitation. Replay the actual match.
  const {mapId, itemMode, ruleSet, seriesMode} = state;
  const retryRules = training ? null : {mapId, itemMode, ruleSet, seriesMode};
  const mode = viewModel.view.training?.mode || 'classic';
  disconnect(training ? '새 훈련을 준비하고 있어요.' : '새 연습전을 준비하고 있어요.');
  void join(true, training, mode, {aiPartnerStyle, retryRules});
}
$('spectator-practice-retry').addEventListener('click', () => {
  if (viewModel.view.canRetryPractice) restartPrivatePractice();
});
$('replay-button').addEventListener('click', () => {
  if (!viewModel.view.canRematch || recovering) return;
  if (dailyWaterway.active) { startDailyWaterway(true); return; }
  if (state.practice && !state.series) { restartPrivatePractice(); return; }
  if(viewModel.rematch()) { updateHud(); setStatus(viewModel.view.rematch.ownReady ? '준비했어요. 같은 참가자들이 모두 준비하면 이어서 시작해요.' : '준비를 취소했어요.'); }
});
form.addEventListener('change', event => {
  if (state) return;
  const {name, id, value} = event.target;
  if (name === 'graphicsStyle') {
    preferences.update({graphicsStyle: value});
    renderPlaySettings();
    renderPreview();
    shell.refreshShopAppearance();
    return;
  }
  if (name === 'characterId' || name === 'skinId') void memberLoadout.equip({[name]: value});
  else if (id === 'orb-skin') void memberLoadout.equip({orbSkinId: value});
  updateRuleSelection();
  resetView();
});
let resultPortraitKey = '';
function drawResultPortrait(player) {
  const {highContrast, graphicsStyle} = preferences.value;
  const key = [player.id, player.characterId, player.skinId, highContrast, graphicsStyle].join('/');
  const ctx = $('result-avatar').getContext('2d');
  ctx.clearRect(0, 0, 160, 160);
  ctx.save(); ctx.translate(80, 80); ctx.scale(2.4, 2.4);
  drawAvatar(ctx, player, {reducedMotion:true, highContrast, graphicsStyle});
  ctx.restore();
  if (key === resultPortraitKey) return;
  resultPortraitKey = key;
  if (graphicsStyle === '3d' && !highContrast) {
    const repaint = () => { if (state?.phase === 'finished' && resultPortraitKey === key) drawResultPortrait(player); };
    onCharacterPortraitsReady(repaint, player.skinId, repaint);
  }
}
function updateHud() {
  hudPending = false;
  localAssistantPanel.update(state);
  const players = state.players || [], capacity = state.mode === 'team' ? 8 : 2, me = viewModel.view.me;
  renderInventory(viewModel.view);
  renderWaterwayHud();
  renderResultSaving();
  displayRating();
  setChanged(canvas.dataset, 'phase', state.phase);
  setChanged(canvas.dataset, 'map', state.mapId);
  setChanged(canvas.dataset, 'itemMode', String(state.itemMode !== false));
  setChanged(canvas.dataset, 'practice', String(state.practice === true));
  setChanged(canvas.dataset, 'ruleSet', state.ruleSet || 'classic');
  setChanged(canvas.dataset, 'round', String(numeric(state.round)));
  setChanged(canvas.dataset, 'carrierId', state.relay?.carrierId || '');
  const kind = state.quickDuel ? '빠른 1대1' : state.series ? '3라운드 파티 · 비랭크' : state.matchmaking ? state.matchmaking.source === 'demo' ? '등급전 · 개발 서버 임시 등급' : '등급전 · 인증 계정' : state.training ? `${viewModel.view.training.label} · 비랭크` : ['relay','harmony'].includes(state.ruleSet) ? `${state.ruleSet === 'harmony' ? '하모니' : '팝 릴레이'} · 비랭크` : state.practice ? 'AI 연습 · 비랭크' : state.withBots ? '친구+AI · 비랭크' : config?.allowDevGuests ? '친구 대전 · 개발 게스트' : '친구 대전';
  const partner = aiPartnerLabel(state);
  setChanged($('ai-partner-hud'), 'hidden', !partner);
  setChanged($('ai-partner-hud'), 'textContent', partner);
  setChanged($('match-kind'), 'textContent', partner || kind);
  if (state.quickDuel) setChanged($('room-label'), 'textContent', kind);
  else if (state.matchmaking) setChanged($('room-label'), 'textContent', '자동 등급전 · 사람 8명');
  renderSeries(); updateMatchActions(matchmaking.view);
  refreshInvite();
  renderTraining();
  setChanged($('match-rules'), 'textContent', itemModeLabel(state.itemMode !== false));
  setChanged($('phase'), 'textContent', state.phase === 'playing' ? state.training ? '훈련 중' : '대전 중' : state.phase === 'finished' ? '경기 종료' : '참가자 대기');
  const seconds = Math.ceil((state.remaining || 0) / 10); setChanged($('timer'), 'textContent', `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`);
  setChanged($('player-count'), 'textContent', state.training ? `${state.training.completed} / 4단계 완료` : state.practice ? `나 + AI ${players.filter(player => player.isBot).length}명` : state.withBots ? `사람 ${players.filter(player => !player.isBot).length}/${state.humanSlots} · AI ${capacity - state.humanSlots}` : `${players.length} / ${capacity}명`);
  renderLiveScoreboard($, liveScoreboard(state, me));
  const progress = traitProgressLabel(state, me);
  setChanged($('battle-trait'), 'hidden', !progress);
  const progressText = $('battle-trait-progress');
  if (progressText.textContent !== progress) progressText.textContent = progress;
  const announcement = progress && me.traitActivations > 0
    ? `${CHARACTER_TRAITS[me.characterId].name} 발동 ${me.traitActivations}회` : '';
  const traitStatus = $('battle-trait-announcement');
  if (traitStatus.textContent !== announcement) traitStatus.textContent = announcement;
  setChanged($('pass-button'), 'hidden', !viewModel.view.isRelay || (!state.training && state.relay?.carrierId !== me?.id)); setChanged($('pass-button'), 'disabled', !viewModel.view.canPass);
  updateRelayStatus(players, me); updateRescueAlert(players, me);
  if (lastPhase === 'finished' && state.phase !== 'finished') clearShareFeedback();
  if (state.phase === 'playing' && state.training?.status === 'ready') {
    showOverlay(`${state.training.step}/${state.training.total} · ${state.training.title}`, `${viewModel.view.training.instruction}\n설명 중에는 3분 연습 시간이 멈춰요.\n준비되면 시작하세요.`, 'ready');
  }
  else if (state.phase === 'waiting') {
    const { count, info } = updateWaitingRoom($, state, me, endpoints.publicHref);
    showOverlay(count, info);
  }
  else if (state.phase === 'finished') {
    let title = '경기 종료!';
    if (state.result?.draw) title = '무승부!';
    else if (state.result?.winnerTeam) title = `${state.result.winnerTeam === 'blue' ? '블루' : '핑크'} 팀 승리!`;
    else if (localUserId && state.result?.winnerId) title = state.result.winnerId === localUserId ? '승리했어요!' : '다음 판에 다시 도전!';
    else if (me && state.mode === 'duel' && state.result?.winnerId) {
      const won = state.result.disconnected ? state.result.disconnected !== me.id : me.alive;
      title = won ? '승리했어요!' : '아쉽게 패배했어요';
    }
    const { rematch, series, training } = viewModel.view;
    if (lastPhase !== 'finished') setStatus('경기가 끝났어요.');
    const daily = dailyWaterway.active;
    let summary = me ? `내 점수 ${numeric(me.score).toLocaleString()}점` : '';
    if (me && Number.isSafeInteger(me.kills) && !training && !daily) summary += ` · KO ${me.kills}`;
    if (['relay', 'harmony'].includes(state.ruleSet)) {
      summary += ` · 별 전달 B ${numeric(state.result?.relayScores?.blue)} : ${numeric(state.result?.relayScores?.pink)} P`;
    }
    if (series) {
      if (series.complete) title = series.outcomeText;
      summary = `${series.roundLabel} · ${series.scoreText}\n${series.missionLabel} · ${series.missionText}`;
    }
    if (training) {
      title = training.complete ? `${training.label} 완료!` : '훈련 시간 종료';
      summary = training.achievement?.text || `${state.training.completed} / 4단계 완료 · 재도전 ${state.training.attempts}회`;
      if (training.endHint) { title = '훈련 준비 대기 종료'; summary = training.endHint; }
    }
    showOverlay(title, summary, training ? 'next' : '');
    $('result-mode').textContent = [daily ? '오늘의 물길' : $('match-kind').textContent, mapNames[state.mapId]].filter(Boolean).join(' · ');
    if (me) drawResultPortrait(me);
    $('result-avatar').hidden = !me;
    $('training-practice-button').textContent = training?.mode === 'harmony' ? '하모니 AI 연습' : 'AI 연습 이어하기';
    $('training-friends-button').textContent = training?.mode === 'harmony' ? '친구와 하모니 준비' : '친구와 팀전 준비';
    const readyStatus = $('result-ready-status');
    readyStatus.hidden = Boolean(state.practice);
    if (!readyStatus.hidden && readyStatus.textContent !== rematch.message) readyStatus.textContent = rematch.message;
    $('result-queue-note').hidden = $('nextMatchButton').hidden;
    const replay = $('replay-button');
    if (state.practice && !series) replay.removeAttribute('aria-pressed');
    else replay.setAttribute('aria-pressed', String(rematch.ownReady));
    replay.textContent = daily ? waterwayRetryLabel(daily, '물길 다시 도전') : training ? '훈련 다시 시작' : rematch.actionLabel;
    const primary = training?.complete ? 'training-practice-button'
      : rematch.ownReady ? null
      : !viewModel.view.canRematch && !$('nextMatchButton').hidden ? 'nextMatchButton' : 'replay-button';
    // Keep keyboard focus and the touch target in place when a ready vote changes.
    const firstChoice = training?.complete ? $('training-next-actions')
      : replay;
    const choices = firstChoice.parentElement;
    if (choices.firstElementChild !== firstChoice) choices.prepend(firstChoice);
    for (const id of ['training-practice-button', 'nextMatchButton', 'replay-button']) $(id).classList.toggle('result-primary', id === primary);
    $('replay-button').disabled = !viewModel.view.canRematch; $('replay-button').hidden = false; renderScoreboard(players); resetControls();
  } else {
    setChanged($('arena-overlay'), 'hidden', true);
    setChanged($('replay-button'), 'hidden', true);
  }
  if (state.phase !== lastPhase) { lastPhase = state.phase; if (state.phase === 'playing') { setStatus(['relay','harmony'].includes(state.ruleSet) ? state.ruleSet === 'harmony' ? '하모니 · 비랭크! 패스와 아군 구출로 충전해 한 번에 최대 4점, 먼저 7점! 탈락하면 5초 후 복귀해요.' : '팝 릴레이 · 비랭크! 중앙 별을 우리 팀 B / P 기지로 3번 전달하세요. 탈락하면 5초 후 복귀해요.' : `${partner ? partner + '! ' : state.practice ? 'AI 연습 · 비랭크! ' : '시작! '}화살표와 ‘나’ 표시를 찾아 움직여 보세요. 버블 아군 옆으로 가면 구조!`); canvas.focus({ preventScroll: true }); } }
  if (state.phase !== 'waiting') renderRoster(players);
  syncMatchScreen();
}
function flushPendingHud() {
  if (hudPending) updateHud();
}
function renderRoster(players) {
  const roster = $('roster');
  for (const [index, player] of players.entries()) {
    let row = roster.children[index];
    if (row?.dataset.playerId !== player.id) {
      const previous = row;
      row = document.createElement('div');
      row.className = 'roster-player';
      row.dataset.playerId = player.id;
      row.innerHTML = '<span class="dot team-symbol"></span><span class="name"></span><small class="bot-badge">AI</small><span class="player-state"></span>';
      if (previous) previous.replaceWith(row);
      else roster.append(row);
    }
    const isMe = player.id === playerId;
    const team = player.team || (index === 0 ? 'blue' : 'pink');
    row.classList.toggle('me', isMe);
    row.classList.toggle('eliminated', !player.alive);
    const metadata = {
      team, character: player.characterId, skin: player.skinId, cell: `${player.x},${player.y}`,
      bot: String(player.isBot === true), connected: String(player.connected !== false),
      trapped: String(player.bubbleTicks > 0), deliveries: String(numeric(player.deliveries)), respawnTicks: String(numeric(player.respawnTicks))
    };
    for (const [key, value] of Object.entries(metadata)) if (row.dataset[key] !== value) row.dataset[key] = value;
    const [symbol, name, bot, status] = row.children;
    const blue = team === 'blue', teamMark = blue ? 'B' : 'P';
    if (symbol.textContent !== teamMark) {
      symbol.textContent = teamMark;
      symbol.setAttribute('aria-label', blue ? '블루 팀' : '핑크 팀');
    }
    const playerName = `${player.name}${isMe ? ' (나)' : ''}`;
    if (name.textContent !== playerName) name.textContent = playerName;
    if (bot.hidden !== !player.isBot) bot.hidden = !player.isBot;
    let condition = names[player.characterId] || '준비';
    if (player.connected === false) condition = `연결 복귀 ${Math.ceil(numeric(player.reconnectRemainingMs) / 1000)}초`;
    else if (player.bubbleTicks > 0) condition = '구조 요청';
    else if (!player.alive) condition = ['relay', 'harmony'].includes(state.ruleSet) ? `복귀 ${Math.ceil(numeric(player.respawnTicks) / 10)}초` : '탈락';
    else if (state.relay?.carrierId === player.id) condition = '★ 별 운반';
    const statusText = `${condition} · ${numeric(player.score)}점`;
    if (status.textContent !== statusText) status.textContent = statusText;
  }
  while (roster.childElementCount > players.length) roster.lastElementChild.remove();
}
function renderTraining() {
  const training = state?.training, view = viewModel.view.training;
  const disabled = connecting || Boolean(state && !(training && state.phase === 'finished'));
  for (const id of ['training-button','harmony-training-button','harmony-training-panel-button']) setChanged($(id), 'disabled', disabled);
  setChanged($('training-button'), 'textContent', training && state.phase === 'finished' ? `${view.label} 다시 시작` : '구조 훈련 시작');
  const progress = $('training-progress');
  setChanged(progress, 'hidden', !training);
  setChanged(progress, 'max', training?.total || 4);
  setChanged(progress, 'value', training?.completed || 0);
  setChanged(canvas.dataset, 'trainingMode', view?.mode || '');
  setChanged(canvas.dataset, 'trainingStage', training?.stage || '');
  setChanged(canvas.dataset, 'trainingStatus', training?.status || '');
  setChanged(canvas.dataset, 'trainingFailure', training?.failureReason || '');
  setChanged(canvas.dataset, 'trainingTarget', training?.target ? `${training.target.x},${training.target.y}` : '');
  const title = training ? `${training.step} / ${training.total} · ${training.title}` : '4단계 구조 · 하모니 훈련';
  const status = training ? `${view.progress} · 재도전 ${training.attempts}회${training.status === 'ready' ? ' · 설명을 읽고 이 단계 시작을 눌러 주세요.' : training.status === 'retrying' ? ' · 잠시 후 같은 단계를 다시 준비해요.' : training.status === 'complete' ? ' · 모든 훈련을 마쳤어요!' : ''}` : '구조: 회피 → 아이템 → 가까이 구출 → 다트 구출 / 하모니: 패스 → 가로채기 → 구출 충전 → 기지 전달';
  const instruction = training ? view.endHint || (view.achievement ? view.achievement.text : `${view.instruction} ${view.readingHint}`) : state ? '방에서 나간 뒤 훈련을 시작할 수 있어요. 표시된 목표를 따라 직접 플레이하며 익혀요.' : '로그인 없이 시작해요. 각 단계 설명을 읽은 뒤 직접 조작하세요. 전적·랭킹에는 저장하지 않아요.';
  for (const [id, text] of [['training-title', title], ['training-status', status], ['training-instruction', instruction]]) if ($(id).textContent !== text) $(id).textContent = text;
}
function updateRelayStatus(players, me) {
  if (state.training) {
    const training = state.training, view=viewModel.view.training;
    setChanged($('relay-status'), 'hidden', false); document.querySelector('.rescue-alert-slot').classList.add('has-relay');
    const heading = `${training.step}/${training.total} · ${training.title}${training.status === 'ready' ? ' · 시작 대기' : training.status === 'retrying' ? ' · 재도전' : ''}`;
    const charge = view.mode === 'harmony' && training.status === 'active' ? ` · 전달 ${view.deliveryValue}점` : '';
    const summary=view.achievement ? `${view.achievement.deliveredPoints}점 전달 · 패스 ${view.achievement.passes} · 구출 ${view.achievement.rescues}` : training.status === 'retrying' && view.failure ? view.failure : state.training.status === 'active' && viewModel.view.passHint ? viewModel.view.passHint : view.shortInstruction;
    const showingGuide=training.status === 'active' && Boolean(viewModel.view.passHint);
    const text = showingGuide ? `${heading}${charge}\n${summary}` : `${heading}\n${summary}${charge}`;
    if ($('relay-status').textContent !== text) $('relay-status').textContent = text;
    return;
  }
  const relay = state.relay, visible = ['relay','harmony'].includes(state.ruleSet) && Boolean(relay);
  setChanged($('relay-status'), 'hidden', !visible); document.querySelector('.rescue-alert-slot').classList.toggle('has-relay', visible);
  if (!visible) return;
  const carrier = players.find(player => player.id === relay.carrierId);
  const charge = state.ruleSet === 'harmony' ? `충전 ${numeric(relay.charges?.passes)}패스+${numeric(relay.charges?.rescue)}구출 → ${viewModel.view.relay.deliveryValue}점` : `나 전달 ${numeric(me?.deliveries)}회`;
  setChanged($('relay-status'), 'title', charge);
  if (state.ruleSet === 'harmony' && state.phase === 'playing' && carrier && me?.alive) {
    const line = $('relay-status'), hint = harmonyCarryHint(viewModel.view.relay, carrier, me);
    if (!line.firstElementChild) {
      const holder = document.createElement('span');
      holder.className = 'harmony-holder';
      line.replaceChildren(holder, document.createTextNode(''));
    }
    setChanged(line.firstElementChild, 'textContent', hint.holder);
    setChanged(line.lastChild, 'nodeValue', hint.detail);
    return;
  }
  const objective = state.phase === 'finished' ? '별 전달 종료' : !me?.alive && state.phase === 'playing'
    ? numeric(me?.respawnTicks) > 0 ? `복귀 ${Math.ceil(me.respawnTicks / 10)}초` : '시작 지점이 안전해지면 복귀'
    : carrier ? carrier.id === playerId ? `★ 우리 ${me.team === 'blue' ? 'B' : 'P'} 기지로!` : `★ ${carrier.name} 운반 중`
      : relay.star ? '중앙 별 → 우리 B / P 기지' : `별 재등장 ${Math.ceil(numeric(relay.respawnTicks) / 10)}초`;
  const heading=`★ B ${numeric(relay.scores?.blue)} : ${numeric(relay.scores?.pink)} P · 목표 ${numeric(relay.goal)}점`;
  const text = `${heading} · ${objective}`;
  if ($('relay-status').textContent !== text) $('relay-status').textContent = text;
}
function updateRescueAlert(players, me) {
  const target = state.phase === 'playing' && me?.team ? players.filter(player => player.alive && player.bubbleTicks > 0 && player.team === me.team && player.id !== me.id).sort((a, b) => a.bubbleTicks - b.bubbleTicks)[0] : null;
  const alert = $('rescue-alert'); setChanged(alert, 'hidden', !target);
  if (!target) return;
  // Whole seconds keep the live region readable instead of announcing every server tick.
  const text = ['relay','harmony'].includes(state.ruleSet)
    ? `구조 · ${target.name} · ${Math.ceil(target.bubbleTicks / 10)}초 · ${me.alive && !me.bubbleTicks ? '옆으로!' : '팀원 대기'}`
    : `구조 요청 · ${target.name} · ${Math.ceil(target.bubbleTicks / 10)}초`;
  if (alert.textContent !== text) alert.textContent = text;
}
const touchStride = (opening = false) => {
  const { me, settings } = viewModel.view;
  return settings.movementMode === 'step' ? 0 : touch.touchStride(me?.moveCooldownTicks, settings.stickSpeed, opening);
};
const movementRepeater = createDirectionRepeater({
  held: () => viewModel.view.settings.movementMode === 'continuous' ? touch.currentDirection() || input.tick() : null,
  cooldown: () => viewModel.view.me?.moveCooldownTicks,
  touchStride,
  canRepeat: viewModel.canRepeatTouch,
  send: transmitInput
});
function sendInput(action, phase) {
  movementRepeater.update(action, phase);
  transmitInput(action, phase, true);
}
function transmitInput(action, phase, opening = false) {
  if (!recovering && !connecting && viewModel.input(action, phase)) {
    arenaRenderer.predict(action,{...viewModel.view,reducedMotion:experience.reducedMotion,
      touchStrideMs:touchStride(opening)},performance.now(),phase,viewModel.moveSeq);
  }
  if (phase !== 'repeat') flushPendingHud();
}
function releaseHeldDirection(previous, next) {
  if (!previous || previous === next || viewModel.view.settings.movementMode !== 'continuous') return;
  sendInput(previous, 'release');
  if (next) sendInput(next, 'repeat');
}
window.addEventListener('keydown', event => {
  if (partnerDialog.open || localAssistantPanel.open || $('model-fitting')?.open || $('map-viewer')?.open) return;
  if (bindingCapture) {
    event.preventDefault(); if (event.repeat) return;
    if (event.code === 'Escape') { cancelBindingCapture(); $('binding-status').textContent = '키 변경을 취소했어요.'; return; }
    const next = { ...preferences.value.bindings, [bindingCapture]: event.code }, check = validateBindings(next);
    if (event.altKey || event.ctrlKey || event.metaKey || !check.valid) { $('binding-status').textContent = '이미 사용 중인 키는 중복할 수 없어요. 영문·숫자·SPACE 중 다른 키를 선택하세요.'; return; }
    preferences.update({ bindings: next }); resetControls(); bindingCapture = null; renderPlaySettings(); $('binding-status').textContent = '조작 키를 저장했어요.'; return;
  }
  if (event.code === 'Escape') {
    if (document.fullscreenElement && !$('settings-dialog').open) return;
    event.preventDefault();
    if (!event.repeat) { if ($('settings-dialog').open) closeSettings(); else openSettings(); }
    return;
  }
  if (event.target !== canvas && event.target.closest?.('.shell-battle-info')) return;
  if (!viewModel.view.canInput && !viewModel.view.canUseNeedle) return;
  const action = actionForEvent(event, viewModel.view.settings.bindings);
  if (viewModel.view.canUseNeedle) {
    if (action === 'bomb') {
      event.preventDefault();
      if (!event.repeat) sendInput('use_needle');
    }
    return;
  }
  if (!action) return;
  event.preventDefault(); input.press(event); renderControlDirection();
});
window.addEventListener('keyup', event => { input.release(event); renderControlDirection(); });
window.addEventListener('resize', touch.refreshLayout);
window.addEventListener('blur', cancelBindingCapture);
window.addEventListener('blur', resetControls);
document.addEventListener('visibilitychange', () => { networkTiming.reset(); resetControls(); });
document.addEventListener('focusin', event => { if (event.target !== canvas && event.target.closest?.('input,select,textarea,button,a,[contenteditable],.shell-battle-info')) resetControls(); });
window.addEventListener('offline', () => { if (resumeRecord) beginRecovery(); });
window.addEventListener('online', () => { if (recovering && !socket && !resumeBusy) void tryResume(); });
window.addEventListener('pagehide', () => {
  arenaRenderer.reset();
  suspended = true; operation++; clearTimeout(joinTimer); clearTimeout(retryTimer); resumeBusy = false; resetControls();
  const old = socket; socket = null; if (old) old.close();
});
window.addEventListener('pageshow', event => {
  if (!event.persisted) return;
  suspended = false;
  if (resumeRecord) beginRecovery(); else disconnect();
});
setInterval(() => {
  if (suspended) return;
  if (recovering) {
    if (recovery.remaining() <= 0) { disconnect('연결을 복구하지 못했어요. 네트워크를 확인하고 새 경기를 시작해 주세요.', true, false); return; }
    renderRecovery();
  }
  if (socket?.readyState !== WebSocket.OPEN) return;
  const now = Date.now();
  if (now - lastMessageAt >= 12000) { beginRecovery(); return; }
  if (networkTiming.ping(performance.now())) socket.send({type:'ping'});
}, 500);

// DOM view bindings: preferences and browser focus stay outside the ViewModel.
let settingsReturnFocus = null, settingsWasExpanded = false;
const settingsDialog = $('settings-dialog'), settingsPanel = $('play-settings-panel');
const settingsHome = settingsPanel.parentElement;
let pendingLeave = null;
function showLeaveConfirmation(target) {
  pendingLeave = target;
  $('settings-menu').hidden = Boolean(target);
  $('leave-confirmation').hidden = !target;
  settingsDialog.setAttribute('aria-labelledby', target ? 'leave-question' : 'settings-title');
  if (target) {
    settingsDialog.setAttribute('aria-describedby', 'leave-notice');
    $('leave-cancel').focus({preventScroll:true});
  } else {
    settingsDialog.removeAttribute('aria-describedby');
  }
}
$('leave-button').addEventListener('click', () => {
  if (!settingsDialog.contains($('leave-button'))) {
    disconnect();
    return;
  }
  // Stay in the same modal so input remains suspended and a stray tap cannot
  // discard the session. A reconnect or new round invalidates the choice.
  if (!settingsDialog.open || pendingLeave || state?.phase !== 'playing') return;
  cancelBindingCapture();
  showLeaveConfirmation({ socket, matchId: state.matchId, round: state.round });
});
$('leave-confirm').addEventListener('click', () => {
  if (!settingsDialog.open || !pendingLeave) return;
  const target = pendingLeave;
  closeSettings();
  if (target.socket === socket && socket?.readyState === WebSocket.OPEN && state?.phase === 'playing'
      && target.matchId === state.matchId && target.round === state.round) disconnect();
});
function finishClosingSettings(restoreFocus) {
  // A native close event may arrive after gameplay resumed or after a new dialog opened.
  if (settingsDialog.open || settingsPanel.parentElement === settingsHome) return;
  if (pendingLeave) showLeaveConfirmation(null);
  resetControls(); cancelBindingCapture(); settingsHome.append(settingsPanel);
  settingsPanel.hidden = !settingsWasExpanded;
  viewModel.configure({modalOpen:false});
  const target = settingsReturnFocus;
  settingsReturnFocus = null;
  if (restoreFocus && target?.isConnected) target.focus({preventScroll:true});
}
function openSettings() {
  if (settingsDialog.open) return;
  flushPendingHud();
  finishClosingSettings(false);
  resetControls(); cancelBindingCapture(); settingsReturnFocus=document.activeElement;
  settingsWasExpanded=!settingsPanel.hidden;
  $('settings-dialog-content').append(settingsPanel); settingsPanel.hidden=false;
  $('settings-done').textContent = shell.screen === 'battle' ? '계속 플레이' : '완료';
  viewModel.configure({modalOpen:true}); settingsDialog.showModal(); $('settings-close').focus();
  settingsDialog.querySelector('.settings-scroll').scrollTop = 0;
}
function closeSettings() {
  if (!settingsDialog.open) return;
  settingsDialog.close();
  finishClosingSettings(true);
}
$('settings-open').addEventListener('click',openSettings); $('settings-close').addEventListener('click',closeSettings);
$('settings-done').addEventListener('click',closeSettings);
$('leave-cancel').addEventListener('click',closeSettings);
settingsDialog.addEventListener('cancel',event=>{event.preventDefault();closeSettings();});
settingsDialog.addEventListener('close',()=>{
  const focused = document.activeElement;
  finishClosingSettings(!focused || focused === document.body || settingsDialog.contains(focused));
});
for(const [id,key] of selectSettings) $(id).addEventListener('change',()=>{
  resetControls();preferences.update({[key]:key==='fontScale'?Number($(id).value):$(id).value});renderPlaySettings();
});
for (const choice of touchChoices) choice.addEventListener('change', () => {
  if (!choice.checked) return;
  resetControls();
  preferences.update({touchControl: choice.value});
  renderPlaySettings();
});
$('pass-guide-toggle').addEventListener('change',()=>{preferences.update({passGuide:$('pass-guide-toggle').checked});renderPlaySettings();});
$('captions-toggle').addEventListener('change',()=>{preferences.update({captions:$('captions-toggle').checked});renderPlaySettings();});
$('battle-overview').addEventListener('change', () => {
  preferences.update({ mobileOverview: $('battle-overview').checked });
  renderPlaySettings();
  closeSettings();
});
$('key-preset').addEventListener('change',()=>{preferences.update({bindings:PRESETS[$('key-preset').value]});renderPlaySettings();});
$('focus-toggle').addEventListener('click',()=>{resetControls();preferences.update({focus:!preferences.value.focus});renderPlaySettings();});
$('fullscreen-toggle').addEventListener('click', async () => {
  if (settingsDialog.open) closeSettings();
  resetControls();
  await display.fullscreen();
  preferences.update({focus:document.body.classList.contains('arena-focus')});
  renderPlaySettings();
});
function clearShareFeedback() {
  $('result-share-status').textContent = '';
  $('result-share-manual').hidden = true;
  $('result-share-manual').value = '';
}
for (const [id, method] of [['download-result-button', 'download'], ['share-result-button', 'share']]) {
  $(id).addEventListener('click', async () => {
    const match = state?.matchId;
    $(id).disabled = true;
    clearShareFeedback();
    try {
      const outcome = await resultSharing[method]();
      if (state?.phase !== 'finished' || state.matchId !== match) return;
      $('result-share-status').textContent = outcome.message;
      if (outcome.manualText) {
        const field = $('result-share-manual');
        field.value = outcome.manualText;
        field.hidden = false;
        field.focus();
        field.select();
      }
    } finally { $(id).disabled = !myResultCard(); }
  });
}
const portraitStatus = new Map();
let visiblePortraitSkins = new Set();
function syncPortraitStyle(skins) {
  const root = document.documentElement;
  visiblePortraitSkins = new Set(preferences.value.graphicsStyle === '3d' && !preferences.value.highContrast ? skins : []);
  for (const skin of visiblePortraitSkins) {
    if (portraitStatus.has(skin)) continue;
    portraitStatus.set(skin, 'loading');
    onCharacterPortraitsReady(() => {
      portraitStatus.set(skin, 'ready');
      if (visiblePortraitSkins.has(skin)) renderPreview();
    }, skin, status => {
      portraitStatus.set(skin, status);
      if (visiblePortraitSkins.has(skin)) renderPreview();
    });
  }
  if (visiblePortraitSkins.size && [...visiblePortraitSkins].every(skin => portraitStatus.get(skin) === 'ready'))
    root.dataset.characterPortraits = 'ready';
  else delete root.dataset.characterPortraits;
}
function renderPreview() {
  const characterId = selected('characterId');
  const trait = CHARACTER_TRAITS[characterId];
  if (trait) {
    $('selected-trait-title').textContent = `${names[characterId]} · ${trait.name}`;
    $('selected-trait-description').textContent = trait.description;
  }
  const preview=$('appearance-preview'),pc=preview.getContext('2d');pc.clearRect(0,0,240,140);
  pc.fillStyle='#ecf8f3';pc.fillRect(0,0,240,140);pc.save();pc.translate(77,77);pc.scale(1.7,1.7);
  const artworkOptions = { time: 0, reducedMotion: true, highContrast: preferences.value.highContrast, graphicsStyle: preferences.value.graphicsStyle };
  const skinId = selected('skinId');
  if (artworkOptions.graphicsStyle === '3d' && !artworkOptions.highContrast) prepareFirstPoses(skinId);
  const cards = [...document.querySelectorAll('#characters .cast-portrait')];
  for (const card of cards) {
    card.dataset.skin = card.dataset.character === characterId ? skinId : memberLoadout.skinFor(card.dataset.character);
  }
  syncPortraitStyle([skinId, ...cards.map(card => card.dataset.skin)]);
  for (const card of cards) {
    const brush = card.getContext('2d');
    brush.clearRect(0, 0, card.width, card.height);
    brush.save();
    brush.translate(card.width / 2, card.height / 2);
    brush.scale(card.width / 64, card.height / 64);
    drawAvatar(brush, {characterId: card.dataset.character, skinId: card.dataset.skin}, artworkOptions);
    brush.restore();
  }
  drawAvatar(pc,{characterId,skinId,team:'blue'},artworkOptions);pc.restore();
  pc.save();pc.translate(181,76);pc.scale(1.35,1.35);drawOrb(pc,{orbSkinId:$('orb-skin').value,fuse:20},artworkOptions);pc.restore();
  const current = cards.find(card => card.dataset.character === characterId);
  for (const portrait of [$('lobby-portrait'), document.querySelector('.friend-loadout canvas')]) {
    const brush = portrait.getContext('2d');
    brush.clearRect(0, 0, portrait.width, portrait.height);
    brush.drawImage(current, 0, 0, portrait.width, portrait.height);
  }
}

function refreshMapSelection() {
  const mode = $('mode').value, mapId = selected('mapId');
  const theme = mapTheme(mapId);
  const selectedMap = mapSnapshot(mapId, mode);
  const label = mode === 'duel' ? '1대1' : '4대4';
  $('map-description').textContent = `${label} · ${selectedMap.width}×${selectedMap.height}칸 · ${theme.strategy}`;
  const lobby = $('lobby-map');
  if (lobby.getAttribute('src') !== selectedMap.src) lobby.src = selectedMap.src;
  const grid = document.querySelector('.map-grid');
  if (grid.dataset.mode === mode) return;
  for (const option of grid.querySelectorAll('.map-option')) {
    const image = option.querySelector('img');
    const snapshot = mapSnapshot(option.querySelector('input').value, mode);
    image.width = snapshot.width;
    image.height = snapshot.height;
    image.src = snapshot.src;
  }
  grid.dataset.mode = mode;
}
const battleCamera = createBattleCamera(canvas);
const arenaRenderer = createArenaRenderer({ canvas, display, camera: battleCamera });
let rendererConnection=viewModel.view.connection;
viewModel.subscribe(view=>{if(view.connection!==rendererConnection){rendererConnection=view.connection;arenaRenderer.reset();}});
function syncMatchScreen() {
  shell.sync({ state, connecting, recovering, queueBusy: matchmaking.view.busy });
  if (shell.screen === 'battle' && arenaFrame === null) arenaFrame = requestAnimationFrame(draw);
}
function draw(time) {
  if (shell.screen !== 'battle') {
    display.observeFrame(time, null);
    battleCamera.reset();
    arenaFrame = null;
    return;
  }
  flushPendingHud();
  const view = viewModel.view;
  display.observeFrame(time, view.snapshot?.phase === 'playing' ? view.snapshot.matchId : null);
  arenaRenderer.draw(time, {
    ...view,
    dailyTarget: waterwayMarker(),
    dailyEscape: dailyWaterway.active?.stage === 'escape',
    reducedMotion: experience.reducedMotion,
    moveIntent: view.settings.movementMode === 'continuous' ? touch.currentDirection() || input.currentDirection() : null
  });
  arenaFrame = requestAnimationFrame(draw);
}
function waterwayRetryLabel(run, sameDay = '다시 도전') {
  return run.day === waterwayForDate().day ? sameDay : '오늘 코스로 도전';
}
function refreshWaterwayLabels() {
  renderWaterwayLobby();
  const run = dailyWaterway.active;
  if (!run) return;
  $('daily-waterway-retry').textContent = waterwayRetryLabel(run);
  if (state?.phase === 'finished') $('replay-button').textContent = waterwayRetryLabel(run, '물길 다시 도전');
}
function refreshWaterwayDate() {
  refreshWaterwayLabels();
  const dayMs = 86400000;
  const wait = dayMs - (Date.now() + 9 * 3600000) % dayMs;
  setTimeout(refreshWaterwayDate, wait + 10);
}
refreshWaterwayDate();
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshWaterwayLabels(); });
window.addEventListener('storage', () => { if (shell.screen === 'lobby') renderWaterwayLobby(); });
// Opening the ranking screen already requests current results. Keep first play independent of it.
renderPlaySettings(); resetView();

if (emailConfirmation && !resumeRecord) {
  setOnlinePlay(pendingOnlinePlay);
  shell.show('login'); memberPanel.showConfirmation(emailConfirmation);
} else if (invitation.roomId) {
  shell.friendSetup(true, true);
  shell.show('maps');
} else shell.show('title');
canvas.dataset.connection = 'disconnected';
if (resumeRecord) {
  connecting = true; fields.disabled = true; $('join-button').disabled = true; $('practice-button').disabled = true; $('leave-button').hidden = false;
  document.body.classList.add('in-room'); shell.show('connecting'); showOverlay('이전 경기 확인 중', '같은 참가자로 복귀할 준비를 하고 있어요.');
  // Private practice needs no login config. Don't spend its grace period waiting for HTTP.
  if (resumeRecord.practice) beginRecovery();
}
function configureOnlinePlay(value) {
  config = value;
  $('online-mode-access').textContent = config.allowDevGuests ? '게스트 참가 가능' : '회원 로그인';
  memberPanel.configure(config); memberChanged(accountClient.getSession());
  const restoredMember = accountClient.getSession()?.user?.id;
  if (restoredMember) void accountClient.getAccount().then(data => { if(accountClient.getSession()?.user?.id === restoredMember) memberChanged(accountClient.getSession(),data.profile); }).catch(() => memberChanged(accountClient.getSession()));
  matchmaking.configure({enabled:true}); $('join-button').disabled = connecting || Boolean(playerId);
  if (config.allowDevGuests) { $('auth-note').textContent = '개발 게스트 대전 · 서버 임시 랭킹만 집계하며 계정 전적에는 저장하지 않아요.'; if (!invitation.roomId && document.querySelector('.friend-entry').hidden) $('join-button').textContent = '개발 게스트로 입장'; }
  else $('auth-note').textContent = config.supabaseUrl && config.supabaseAnonKey ? '회원 로그인 후 친구 대전과 등급전에 입장할 수 있어요.' : '친구 대전 로그인 설정 대기 · AI 연습은 지금 바로 시작할 수 있어요.';
}
loadConfig().then(value => {
  configureOnlinePlay(value);
  if (resumeRecord && !socket && !recovering && !suspended) beginRecovery();
  else if (!connecting && !playerId) setStatus(pendingOnlinePlay ? onlineLoginMessage(pendingOnlinePlay) : '혼자라면 AI와 바로 연습! 친구 대전은 같은 방·맵·규칙으로 입장하세요.');
}).catch(() => {
  $('auth-note').textContent = '친구 대전 설정을 불러오지 못했어요. AI 연습은 바로 시도할 수 있어요.';
  if (resumeRecord && !socket && !recovering && !suspended) beginRecovery();
  else if (!connecting && !playerId) setStatus('AI 연습을 시작하거나, 친구 대전을 위해 페이지를 새로고침해 주세요.');
});

// Screen navigation never abandons an active authoritative room implicitly.
function navigateScreen(screen) {
  if (screen === 'settings') { openSettings(); return; }
  if (connecting || playerId || recovering || matchmaking.view.busy) {
    setStatus('현재 방에서 나간 뒤 다른 메뉴를 이용할 수 있어요.');
    return;
  }
  clearEmailReturn();
  setOnlinePlay(null);
  resetControls(); memberPanel.invalidate();
  if (screen === 'maps' && shell.screen !== 'loadout') shell.friendSetup(false);
  shell.show(screen);
  if (screen === 'lobby') renderWaterwayLobby();
  if (screen === 'shop') renderPracticeShop($('shop-practice-items'), preferences);
  if (screen === 'ranking') void refreshLeaderboard();
  if (screen === 'profile') memberPanel.open('profile');
  if (screen === 'login') memberPanel.open('login');
}
function openAccount(view = 'login', play = null) {
  if (connecting || playerId || recovering || matchmaking.view.busy) { setStatus('방에서 나간 뒤 회원 메뉴를 이용해 주세요.'); return; }
  clearEmailReturn(); setOnlinePlay(play);
  resetControls();
  const screen = view === 'profile' && accountClient.getSession() ? 'profile' : 'login';
  shell.show(screen); memberPanel.open(screen === 'profile' ? 'profile' : view);
  if (play) setStatus(onlineLoginMessage(play));
}
function onlineLoginMessage(play) {
  if (play === 'ranked') return '로그인하면 등급전 상대 찾기를 시작해요.';
  if (play === 'quick') return '로그인하면 빠른 1대1 상대를 찾아요.';
  const room = $('room-id').value.trim();
  return room ? `로그인하면 ‘${room}’ 방에 입장해요.` : '로그인하면 선택한 맵과 규칙으로 친구 대전에 입장해요.';
}
function setOnlinePlay(play) {
  pendingOnlinePlay = play;
  if (play === 'friend') keepFriendSelection = true;
  const destination = $('shell-login-destination');
  destination.textContent = play ? onlineLoginMessage(play) : '';
  destination.hidden = !play;
}
function clearEmailReturn() {
  if (!history.state?.popPopEmailReturn) return;
  const { popPopEmailReturn, ...remainingState } = history.state;
  history.replaceState(remainingState, '');
}
function getConfirmationRedirect() {
  const selection = pendingOnlinePlay || invitation.roomId ? selectionConfig() : null;
  return buildEmailReturnUrl(endpoints.emailHref, selection, pendingOnlinePlay, $('team-preference').value);
}
function continueOnlinePlay() {
  if (!pendingOnlinePlay || !accountClient.getSession() || shell.screen !== 'login') return false;
  if (pendingOnlinePlay === 'ranked') void findRankedMatch();
  else void join();
  return true;
}
function playFromLobby(mode) {
  if (mode === 'daily-waterway') startDailyWaterway();
  else if (mode === 'daily-waterway-retry') startDailyWaterway(true);
  else if (mode === 'practice') void join(true);
  else if (mode === 'friends') prepareFriendMatch();
  else if (mode === 'training') startTraining('classic');
  else if (mode === 'harmony') startTraining('harmony');
  else if (mode === 'ranked') void findRankedMatch();
  else if (mode === 'online') { shell.show('maps'); }
}
function setAppearance({ characterId, skinId, orbSkinId }) {
  form.elements.characterId.value = characterId;
  form.elements.skinId.value = skinId;
  $('orb-skin').value = orbSkinId;
}

async function matchAppearance() {
  const id = accountClient.getSession()?.user.id ?? null;
  await memberLoadout.setMember(id);
  if ((accountClient.getSession()?.user.id ?? null) !== id) throw Error('회원이 바뀌었어요. 다시 입장해 주세요.');
  return memberLoadout.appearance;
}

const loadoutMessages = {
  loading: '계정 착장을 불러오는 중…',
  new: '현재 기기의 착장을 사용하고 있어요.',
  saving: '계정에 착장을 저장하는 중…',
  saved: '계정에 저장된 착장이에요.',
  'read-error': '계정 착장을 불러오지 못했어요.',
  'save-error': '선택한 착장을 계정에 저장하지 못했어요.'
};
function renderMemberLoadout() {
  const appearance = memberLoadout.appearance;
  if (form.elements.characterId.value !== appearance.characterId || form.elements.skinId.value !== appearance.skinId ||
      $('orb-skin').value !== appearance.orbSkinId ||
      [...document.querySelectorAll('#characters .cast-portrait')].some(card => card.dataset.skin !== memberLoadout.skinFor(card.dataset.character))) {
    setAppearance(appearance);
    renderPreview();
    shell.refreshShopAppearance();
  }
  const status = memberLoadout.status;
  for (const notice of document.querySelectorAll('.member-loadout-sync')) {
    notice.hidden = status === 'guest';
    notice.querySelector('[role="status"]').textContent = loadoutMessages[status] ?? '';
    const action = notice.querySelector('button');
    action.hidden = !['new', 'read-error', 'save-error'].includes(status);
    action.textContent = status === 'new' ? '현재 착장 저장' : '다시 시도';
  }
}
for (const action of document.querySelectorAll('.member-loadout-sync button')) {
  action.addEventListener('click', () => {
    if (memberLoadout.status === 'new') void memberLoadout.saveCurrent();
    else void memberLoadout.retry();
  });
}

function displayRating() {
  const label = ratingLabel(memberRating);
  const account = battleRating(displayedMemberId, memberRating);
  const battleBadge = $('battle-rating');
  if (battleBadge.textContent !== account.value) battleBadge.textContent = account.value;
  if (battleBadge.title !== account.detail) {
    battleBadge.title = account.detail;
    battleBadge.setAttribute('aria-label', account.detail);
  }
  if ($('battle-rating-label').textContent !== account.label) $('battle-rating-label').textContent = account.label;
  for (const id of ['lobby-rating', 'result-rating']) {
    const badge = $(id);
    if (!badge) continue;
    const visible = Boolean(label) && (id === 'lobby-rating' || state?.ranked === true);
    if (badge.hidden === visible) badge.hidden = !visible;
    const text = visible ? '내 등급 ' + label : '';
    if (badge.textContent !== text) badge.textContent = text;
  }
}
function memberChanged(session, profile) {
  const nickname = profile?.nickname;
  const id = session?.user?.id || null;
  void memberLoadout.setMember(id);
  if (displayedMemberId && displayedMemberId !== id) { $('nickname').value = $('nickname').defaultValue; nameEdited = false; }
  if (!id || id !== displayedMemberId) memberRating = null;
  if (id && Number.isSafeInteger(profile?.rating)) memberRating = profile.rating;
  displayedMemberId = id;
  displayRating();
  if (nickname && !playerId && !connecting) { $('nickname').value = nickname; nameEdited = false; }
  const badge = $('shell-member-name');
  if (badge) badge.textContent = nickname || (id ? '회원' : '게스트');
  const titleAccount = $('title-account');
  titleAccount.textContent = id ? '내 정보' : '로그인 · 회원가입';
  titleAccount.dataset.account = id ? 'profile' : 'login';
  if (!session) localUserId = null;
}
document.addEventListener('fullscreenchange', () => {
  resetControls();
  preferences.update({ focus: Boolean(document.fullscreenElement) });
  renderPlaySettings();
});

installWaterwayLinks(document, callbackStatus ? location.origin : location.href, dailyWaterway, endpoints.publicHref);
