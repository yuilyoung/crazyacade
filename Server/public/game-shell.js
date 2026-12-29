import { createSkinShop } from './skin-shop.js';
import { buildWaitingRoom } from './waiting-room.js';
import { mountHomeInstall } from './home-install.js';
import { PACKAGED_DEPLOYMENT } from './deployment.js';

const SCREENS = ['title', 'lobby', 'loadout', 'friends', 'shop', 'maps', 'connecting', 'waiting', 'battle', 'results', 'login', 'profile', 'ranking'];

/** Owns screen visibility without replacing the existing game controls or their handlers. */
export function createGameShell({ document: documentRef = globalThis.document, onNavigate = () => {}, onPlay = () => {}, onLeave = () => {}, onAccount = () => {} } = {}) {
  const $ = id => documentRef.getElementById(id);
  const query = selector => documentRef.querySelector(selector);
  const make = (tag, className, html = '') => {
    const node = documentRef.createElement(tag);
    if (className) node.className = className;
    node.innerHTML = html;
    return node;
  };
  const shell = make('div', 'game-shell');
  shell.id = 'game-shell';
  const parts = $('game-parts');
  documentRef.body.prepend(shell);
  const form = $('join-form'), fields = $('selection-fields'), setup = query('.setup');
  const battle = query('.battle');
  const header = make('header', 'shell-header', `
    <button type="button" class="shell-brand" data-screen="lobby" aria-label="Pop Pop Arena 로비"><span class="shell-brand-mark">✦</span><span>POP POP <b>ARENA</b></span></button>
    <nav class="shell-nav" aria-label="게임 메뉴"><button type="button" data-screen="lobby">로비</button><button type="button" data-screen="loadout">캐릭터</button><button type="button" data-screen="shop">아이템샵</button><button type="button" data-screen="maps">맵 · 규칙</button><button type="button" data-screen="ranking">랭킹</button><button type="button" data-account="profile">내 정보</button></nav>
    <button type="button" id="shell-member-name" class="shell-member-badge" data-account="profile">게스트</button><div class="shell-tools"></div>`);
  header.querySelector('.shell-tools').append(query('.display-toolbar'));
  const stage = make('main', 'shell-stage');
  stage.id = 'shell-stage';
  shell.append(header, stage);
  const homeInstall = !PACKAGED_DEPLOYMENT || PACKAGED_DEPLOYMENT.installInBrowser === true
    ? mountHomeInstall(shell) : null;
  const scenes = {};
  function scene(name, title, subtitle = '') {
    const node = make('section', `shell-scene shell-scene-${name}`);
    node.id = `screen-${name}`;
    node.dataset.screen = name;
    node.setAttribute('aria-label', title);
    node.hidden = true;
    node.tabIndex = -1;
    if (name !== 'battle' && name !== 'login') {
      const heading = make('div', 'shell-scene-heading', `<div><p class="shell-kicker">POP POP ARENA / ${name.toUpperCase()}</p><h1>${title}</h1>${subtitle ? `<p>${subtitle}</p>` : ''}</div><button class="shell-back" type="button" data-screen="lobby">← 로비</button>`);
      node.append(heading);
    }
    const content = make('div', 'shell-scene-content');
    node.append(content);
    stage.append(node);
    scenes[name] = node;
    return content;
  }
  const title = scene('title', 'Pop Pop Arena 게임 입장');
  title.append(query('.entry-panel'));
  $('entry-progress').remove();
  $('entry-actions').inert = false;

  const lobby = scene('lobby', '플레이 로비');
  lobby.innerHTML = `
    <div class="shell-lobby-play"></div>
    <section id="daily-waterway-lobby" class="shell-lobby-banner waterway-lobby" aria-labelledby="daily-course-heading">
      <div><h2 id="daily-course-heading">오늘의 물길</h2><p id="daily-waterway-course"></p><p id="daily-waterway-best"></p></div>
      <button id="daily-waterway-start" class="shell-button shell-button-primary" type="button" data-play="daily-waterway">오늘 코스 도전</button>
    </section>
    <section class="lobby-collection" aria-labelledby="collection-heading">
      <h2 id="collection-heading">꾸미기와 기록</h2>
      <div class="shell-lobby-menu">
        <button type="button" data-screen="loadout"><canvas id="lobby-portrait" width="144" height="144" aria-hidden="true"></canvas><span><strong>캐릭터 · 스킨</strong><small id="shell-loadout-summary"></small></span><b aria-hidden="true">↗</b></button>
        <button type="button" data-screen="maps"><img id="lobby-map" loading="lazy" alt=""><span><strong>맵 · 규칙</strong><small id="shell-map-summary"></small></span><b aria-hidden="true">↗</b></button>
        <button type="button" data-screen="ranking"><span class="shell-menu-icon gold" aria-hidden="true">♜</span><span><strong>랭킹 · 등급</strong></span><b aria-hidden="true">↗</b></button>
        <button type="button" data-account="profile"><span class="shell-menu-icon pink" aria-hidden="true">☆</span><span><strong>내 정보 · 전적</strong></span><b aria-hidden="true">↗</b></button>
      </div>
    </section>`;
  const quickStart = query('.quick-start');
  lobby.querySelector('.shell-lobby-play').append(quickStart);
  const friendLink = make('button', 'friend-lobby-link', '<span class="shell-menu-icon" aria-hidden="true">✿</span><span><strong>물가 친구 도감</strong><small id="shell-friend-summary">발견 0 / 3</small></span><b aria-hidden="true">↗</b>');
  friendLink.type = 'button';
  friendLink.dataset.screen = 'friends';
  lobby.querySelector('.shell-lobby-menu').children[0].after(friendLink);

  const loadout = scene('loadout', '나만의 탐험대', '캐릭터 특성은 비랭크 아이템전에서 발동해요. 훈련과 오늘의 물길은 공통 규칙으로 진행해요.');
  const friendContent = scene('friends', '물가 친구 도감', '운하에서 만난 친구의 인사를 배우고 함께 산책해요.');
  friendContent.id = 'friend-hall-content';
  const shopContent = scene('shop', '아이템샵');
  const maps = scene('maps', '맵과 규칙 선택');
  const loadoutCard = make('div', 'shell-loadout-card shell-card');
  const mapCard = make('div', 'shell-map-card shell-card');
  const mapRules = make('div', 'shell-map-rules shell-card');
  const mapSelection = query('.map-grid');
  const mapLabel = mapSelection.previousElementSibling;
  const fieldNodes = [...fields.children];
  let mapStarted = false, rulesStarted = false;
  for (const node of fieldNodes) {
    if (node === mapLabel) mapStarted = true;
    if (mapStarted && node.classList.contains('two-fields')) rulesStarted = true;
    (rulesStarted ? mapRules : mapStarted ? mapCard : loadoutCard).append(node);
  }
  const setupHeading = setup.querySelector('.section-heading');
  // Keep the original heading ID for integrations that label the form.
  setupHeading.classList.add('sr-only');
  loadoutCard.prepend(setupHeading);
  const shopLink = make('button', 'shop-loadout-link', '아이템샵 <span aria-hidden="true">↗</span>');
  shopLink.type = 'button';
  shopLink.dataset.screen = 'shop';
  loadoutCard.querySelector('.skin-grid').previousElementSibling.append(shopLink);
  loadout.append(loadoutCard, make('div', 'shell-scene-actions', '<button class="shell-button shell-button-light friend-loadout-entry" type="button" data-screen="friends">물가 친구 도감 ↗</button><button class="shell-button shell-button-primary" type="button" data-screen="maps">맵 · 규칙 선택으로 →</button><button class="shell-button shell-button-light" type="button" data-screen="lobby">선택 완료 · 로비</button>'));
  mapRules.prepend(make('h2', 'map-rules-title', '경기 설정'));
  mapRules.tabIndex = -1;
  mapRules.setAttribute('role', 'group');
  mapRules.setAttribute('aria-label', '경기 설정');
  const viewer = make('dialog', 'map-viewer', `
    <div><h2 id="map-viewer-heading"></h2><button type="button" class="shell-back">닫기</button></div>
    <img alt=""><p></p>`);
  viewer.id = 'map-viewer';
  viewer.setAttribute('aria-labelledby', 'map-viewer-heading');
  mapCard.querySelector('#map-zoom').addEventListener('click', () => {
    const card = mapSelection.querySelector('input:checked').closest('label');
    viewer.querySelector('h2').textContent = card.querySelector('strong').textContent + ' · ' + ($('mode').value === 'duel' ? '1대1' : '4대4');
    viewer.querySelector('img').src = card.querySelector('img').src;
    viewer.querySelector('p').textContent = $('map-description').textContent;
    viewer.showModal();
  });
  viewer.querySelector('button').addEventListener('click', () => viewer.close());
  maps.append(mapCard, mapRules, viewer);
  const entries = make('div', 'shell-entry-card shell-card');
  for (const selector of ['.practice-entry', '.ranked-entry', '#auth-note', '#join-button']) entries.append(query(selector));
  maps.append(entries);
  const friendEntry = make('section', 'friend-entry', '<div class="friend-room-overview"><h2 id="friend-entry-title">친구 초대방</h2><p id="friend-entry-summary"></p></div><button type="button" class="friend-loadout" data-screen="loadout"><canvas width="144" height="144" aria-hidden="true"></canvas><span>캐릭터</span></button><button class="shell-button shell-button-light" type="button" id="friend-edit">방 설정</button>');
  friendEntry.hidden = true;
  maps.prepend(friendEntry);
  friendEntry.querySelector('#friend-edit').addEventListener('click', () => {
    mapRules.scrollIntoView({block:'start'});
    mapRules.focus({preventScroll:true});
  });
  let invitedRoom = '';
  function updateRoomTitle() {
    const room = $('room-id').value.trim();
    const invited = room && room === invitedRoom;
    const quick = !room && $('mode').value === 'duel';
    $('friend-entry-title').textContent = invited ? '초대받은 방 · ' + room : quick ? '빠른 1대1' : '친구 초대방';
    $('join-button').textContent = friendEntry.hidden ? '아레나 입장 →' :
      invited ? '초대방 입장' : quick ? '상대 찾기' : '대기방 입장';
    scenes.maps.querySelector('.shell-scene-heading h1').textContent = friendEntry.hidden ? '맵과 규칙 선택' :
      invited ? '초대 확인' : quick ? '자동 매칭' : '친구와 플레이';
  }
  $('room-id').addEventListener('input', updateRoomTitle);
  $('mode').addEventListener('change', updateRoomTitle);
  function friendSetup(enabled, invited = false) {
    friendEntry.hidden = !enabled;
    invitedRoom = invited ? $('room-id').value.trim() : '';
    (enabled ? friendEntry : entries).append($('join-button'));
    updateRoomTitle();
    maps.scrollTop = 0;
  }
  setup.classList.add('shell-setup');
  fields.append(scenes.loadout, scenes.maps);
  stage.append(setup);
  const shop = createSkinShop({ content: shopContent, lobbyMenu: lobby.querySelector('.shell-lobby-menu'), form });
  for (const panel of [loadoutCard, shopContent.querySelector('.shop-details')]) {
    const notice = make('div', 'member-loadout-sync', '<span role="status"></span> <button type="button" hidden></button>');
    notice.hidden = true;
    panel.append(notice);
  }


  const connecting = scene('connecting', '대전 연결');
  connecting.innerHTML = `
    <div class="matching-art" aria-hidden="true">
      <img src="/assets/promotion/waterway.webp" width="1120" height="860" alt="">
    </div>
    <div class="matching-connection">
      <div class="matching-heading">
        <span class="matching-light" aria-hidden="true"></span>
        <h1><span class="matching-join-title">경기 연결 중</span><span class="matching-resume-title">경기 복귀 중</span></h1>
      </div>
      <p id="shell-connection-status" role="status">게임 서버에 연결하고 있어요.</p>
      <button class="matching-action" type="button" data-leave>취소 · 로비로</button>
    </div>`;
  connecting.append($('matchmakingPanel'));
  const waiting = scene('waiting', '대전 대기실');
  const rosterPanel = query('.roster-panel');
  const waitingSummary = buildWaitingRoom(waiting, rosterPanel, query('.invite-panel'), make);

  const assistantRoom = make('section', 'assistant-ready-controls', `
    <button id="local-assistant-prep-launch" type="button" aria-haspopup="dialog">비서 초대 (로컬)</button>
    <button id="assistant-prep-fallback" type="button" hidden>내장 봇으로 되돌리기</button>
    <button id="assistant-prep-ready" type="button" aria-pressed="false">준비</button>
    <button id="assistant-prep-start" type="button" disabled>경기 시작</button>`);
  assistantRoom.id = 'assistant-ready-controls';
  assistantRoom.setAttribute('aria-label', '비서 초대 및 경기 준비');
  assistantRoom.hidden = true;
  waitingSummary.after(assistantRoom);

  const battleScene = scene('battle', '대전 아레나');
  const rail = make('div', 'shell-battle-rail');
  const matchHud = make('section', 'match-hud');
  matchHud.id = 'battle-hud';
  matchHud.hidden = true;
  matchHud.setAttribute('aria-label', '실시간 경기 기록');
  const personal = make('div', 'match-personal', '<span class="personal-stat rating-stat"><small id="battle-rating-label">등급</small><b id="battle-rating">게스트</b></span>');
  const matchTools = make('div', 'match-tools');
  matchHud.append(personal, matchTools);
  const displayToolbar = query('.display-toolbar');
  const battleInfo = make('section', 'shell-battle-info');
  battleInfo.setAttribute('aria-label', '경기 정보와 훈련 안내');
  battleInfo.tabIndex = 0;
  const arenaSlot = make('div', 'shell-arena-slot');
  arenaSlot.append(query('.arena-wrap'));
  battle.append(arenaSlot, rail);
  for (const selector of ['.battle-heading', '.scorebar', '#seriesHud', '.rescue-alert-slot']) battleInfo.append(query(selector));
  const trainingCue = make('div', 'shell-training-cue');
  trainingCue.hidden = true;
  for (const id of ['training-status', 'training-instruction', 'training-progress']) trainingCue.append($(id));
  const partnerHud = make('span');
  partnerHud.id = 'ai-partner-hud';
  partnerHud.hidden = true;
  const assistantLaunch = make('button', 'shell-back', '비서 초대 (로컬)');
  assistantLaunch.id = 'local-assistant-launch';
  assistantLaunch.type = 'button';
  assistantLaunch.hidden = true;
  assistantLaunch.setAttribute('aria-haspopup', 'dialog');
  const assistantDialog = make('dialog', '', '<h2 id="local-assistant-heading">이번 경기 비서 초대</h2><p></p>' +
    '<textarea id="local-assistant-code" aria-label="비서에게 보낼 초대 정보" readonly rows="4" hidden></textarea>' +
    '<button id="local-assistant-copy" type="button" hidden>초대 정보 복사</button> ' +
    '<button id="local-assistant-issue" type="button">비서 초대 코드 만들기</button> ' +
    '<button id="local-assistant-revoke" type="button" hidden>초대·조종권 끊기</button> ' +
    '<button id="local-assistant-close" type="button">닫기</button>');
  assistantDialog.id = 'local-assistant-dialog';
  assistantDialog.setAttribute('aria-labelledby', 'local-assistant-heading');
  battleInfo.append(partnerHud, assistantLaunch, trainingCue);
  const waterway = make('section', 'waterway-hud', '<strong>오늘의 물길</strong><span id="daily-waterway-status" role="status" aria-live="polite"></span><button id="daily-waterway-retry" type="button" class="shell-back" data-play="daily-waterway-retry" hidden>다시 도전</button>');
  waterway.id = 'daily-waterway-hud';
  waterway.hidden = true;
  battleInfo.insertBefore(waterway, trainingCue);

  const touchControls = query('.touch-controls');
  const bombArt = make('img', 'bomb-glyph');
  bombArt.alt = '';
  bombArt.src = '/assets/items/orb.webp';
  touchControls.querySelector('.pop-button').prepend(bombArt);
  const heldNeedle = make('div', 'held-needle',
    '<img alt="" src="/assets/items/needle.webp"><span aria-hidden="true">바늘</span>' +
    '<span class="sr-only">비상 바늘 보유 </span><b id="held-needle-count" class="item-quantity">0</b><span class="sr-only">개</span>');
  heldNeedle.id = 'held-needle';
  heldNeedle.hidden = true;
  touchControls.querySelector('.action-buttons').append(heldNeedle);
  const rescueCount = make('b', 'rescue-needle-count item-quantity');
  rescueCount.id = 'rescue-needle-count';
  rescueCount.setAttribute('aria-hidden', 'true');
  $('needle-button').append(rescueCount);
  rail.append(battleInfo, touchControls, query('.battle-footer'));
  const results = scene('results', '경기 결과');
  const resultExit = scenes.results.querySelector('.shell-back');
  resultExit.removeAttribute('data-screen');
  resultExit.dataset.leave = '';
  resultExit.textContent = '방 나가기 · 로비';
  const resultPanel = make('div', 'result-round');
  const summary = make('div', 'shell-result-summary',
    '<canvas id="result-avatar" width="160" height="160" aria-hidden="true"></canvas>' +
    '<div><p id="result-mode"></p><h2 id="shell-result-title"></h2><p id="shell-result-copy"></p><p id="result-rating" hidden></p></div>');
  const routeResult = make('section', 'waterway-hud', '<strong>오늘의 물길</strong><span id="daily-waterway-outcome"></span>');
  routeResult.id = 'daily-waterway-result';
  routeResult.hidden = true;
  const resultActions = make('section', 'shell-result-actions');
  resultActions.setAttribute('aria-labelledby', 'result-actions-heading');
  resultActions.innerHTML = '<h2 id="result-actions-heading">다음 경기</h2><p id="result-ready-status" role="status" hidden></p><div class="result-buttons"></div><p id="result-queue-note" hidden>다음 상대를 찾으면 지금 방에서 나가요.</p>';
  resultActions.querySelector('.result-buttons').append($('training-next-actions'), $('replay-button'), $('nextMatchButton'));
  resultPanel.append(summary, routeResult, resultActions);
  results.append(resultPanel, $('match-scoreboard'));

  const dialog = $('settings-dialog');
  const menuActions = query('.battle-menu-actions');
  const settingsFooter = query('.settings-footer');
  const quickSettings = query('.settings-quick');
  const dialogExtras = make('div', 'shell-settings-extra');
  for (const selector of ['.experience-settings', '.play-settings', '.control-hint', '#seriesGuide', '#training-panel', '.event-panel', '#tutorial-panel', '.guide-panel']) dialogExtras.append(query(selector));
  dialog.querySelector('.settings-scroll').append(dialogExtras);
  const keyboard = make('details', 'keyboard-settings', '<summary>키보드 설정</summary>');
  const preferences = query('.preference-buttons');
  const keyboardControls = [query('#play-settings-panel > .settings-help'), $('key-bindings'), $('reset-keys'), $('binding-status')];
  const preset = $('key-preset').closest('label');
  const touchMenu = documentRef.defaultView?.matchMedia?.('(pointer:coarse), (any-pointer:coarse)');
  function arrangeMatchTools() {
    if (matchHud.hidden) return;
    const compact = Boolean(touchMenu?.matches);
    menuActions.hidden = !compact;
    $('settings-open').setAttribute('aria-label', compact ? '경기 메뉴 · 설정, 방 나가기' : '조작 · 화면 설정');
    (compact ? menuActions : matchTools).append($('fullscreen-toggle'));
    if (compact) settingsFooter.prepend($('leave-button'));
    else matchTools.append($('leave-button'));
  }
  // Keep a single set of controls and handlers when a tablet changes input devices.
  function arrangeSettings() {
    if (dialog.open) dialog.close();
    $('fullscreen-toggle').hidden = Boolean(touchMenu?.matches && !documentRef.fullscreenEnabled);
    if (touchMenu?.matches) {
      quickSettings.append(preferences, query('.experience-settings'));
      keyboard.append(preset, ...keyboardControls);
      $('play-settings-panel').append(keyboard);
    } else if (keyboard.isConnected) {
      dialogExtras.prepend(query('.experience-settings'));
      query('.settings-grid .caption-option').before(preset);
      keyboard.replaceWith(preferences, ...keyboardControls);
    }
    arrangeMatchTools();
  }
  arrangeSettings();
  touchMenu?.addEventListener('change', arrangeSettings);
  const fieldKit = make('dl', 'field-kit');
  fieldKit.hidden = true;
  fieldKit.id = 'field-kit';
  fieldKit.setAttribute('aria-label', '현재 장비 능력');
  for (const [kind, label] of [['orb', '물폭탄'], ['wave', '사거리'], ['dash', '속도'], ['pin', '보호 핀']]) {
    const slot = make('div', 'field-kit-slot', `<dt><img src="/assets/items/${kind}.webp" width="32" height="32" alt="">${label}</dt><dd></dd>`);
    slot.dataset.kind = kind;
    fieldKit.append(slot);
  }
  const retryPractice = make('button', 'shell-button shell-button-primary', '연습 다시 하기');
  retryPractice.type = 'button';
  retryPractice.id = 'spectator-practice-retry';
  retryPractice.hidden = true;
  battle.replaceChildren(matchHud, arenaSlot, rail, fieldKit, $('battle-pickups'), retryPractice);
  battleScene.append(battle);

  const login = scene('login', '회원 계정');
  scenes.login.setAttribute('aria-labelledby', 'member-title');
  login.append(make('div', 'shell-member-mount'));
  login.lastElementChild.id = 'member-login-panel';
  const profile = scene('profile', '나의 아레나', '프로필, 경기 기록과 계정 정보를 한곳에서 확인해요.');
  profile.append(make('div', 'shell-member-mount'));
  profile.lastElementChild.id = 'member-panel';
  const ranking = scene('ranking', '아레나의 주인공들', '친구들과 함께 쌓아가는 도전의 기록.');
  ranking.append(query('.leaderboard-panel'));

  const statusBar = make('div', 'shell-statusbar', '<span class="shell-status-dot" aria-hidden="true"></span><span class="shell-status-brand">POP POP ARENA</span>');
  statusBar.prepend($('status'));
  // The event history lives in settings, but live captions must also reach
  // assistive technology during normal and fullscreen play with settings closed.
  shell.append(header, stage, statusBar, $('event-announcement'), dialog, $('ai-partner-dialog'), assistantDialog);
  documentRef.body.prepend(shell);
  // All ID-bearing controls have been moved above. Remove only the old page scaffolding.
  parts.remove();
  $('entry-stage').remove();
  documentRef.body.classList.add('game-shell-mounted');

  let current = null, previousLifecycle = null, destroyed = false;
  function updateSummary() {
    const selectedLabel = name => form.querySelector(`input[name="${name}"]:checked`)?.closest('label')?.querySelector('strong')?.textContent;
    $('shell-loadout-summary').textContent = [selectedLabel('characterId'), form.querySelector('input[name="skinId"]:checked')?.closest('label')?.textContent.trim()].filter(Boolean).join(' · ') || '나만의 탐험대';
    $('shell-map-summary').textContent = [selectedLabel('mapId'), $('rule-set').selectedOptions?.[0]?.textContent?.split(' · ')[0]].filter(Boolean).join(' · ') || '우리 팀의 놀이터';
  }
  function show(name) {
    if (destroyed || !SCREENS.includes(name)) return false;
    if (current === name) return true;
    if (current === 'shop') shop.close();
    current = name;
    shell.dataset.screen = name;
    const normalMatch = name === 'battle' && shell.dataset.training !== 'true';
    if (normalMatch) {
      matchHud.hidden = false;
      battleInfo.tabIndex = -1;
      query('.action-buttons').append($('needle-button'));
      matchHud.prepend(query('.scorebar'));
      personal.prepend($('player-stats'));
      matchTools.append($('settings-open'));
      arrangeMatchTools();
      dialogExtras.prepend(rosterPanel, $('battle-inventory'), $('battle-trait'));
    } else {
      if (!matchHud.hidden) {
        matchHud.hidden = true;
        menuActions.hidden = true;
        if (dialog.open) dialog.close();
        $('settings-open').setAttribute('aria-label', '조작 · 화면 설정');
        battleInfo.tabIndex = 0;
        query('.dpad').append($('needle-button'));
        displayToolbar.prepend($('settings-open'));
        displayToolbar.append($('fullscreen-toggle'));
        query('.battle-footer-actions').append($('leave-button'));
        query('.battle-readout').append($('battle-inventory'), $('battle-trait'), $('player-stats'));
        query('.battle-heading').after(query('.scorebar'));
      }
      if (name === 'battle') battleInfo.append(rosterPanel);
      else if (rosterPanel.parentElement !== waiting) waitingSummary.after(rosterPanel);
    }
    for (const [key, node] of Object.entries(scenes)) {
      node.hidden = key !== name;
      node.inert = key !== name;
    }
    for (const button of header.querySelectorAll('[data-screen]')) {
      if (button.dataset.screen === name) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    }
    updateSummary();
    if (name === 'shop') shop.open();
    if (name === 'maps') maps.scrollTop = 0;
    if (name === 'lobby') {
      // A loadout edit from a room should return there. A fresh trip from
      // the lobby opens normal settings, even if an invite was used earlier.
      if (!friendEntry.hidden) friendSetup(false);
      shop.refreshAppearance();
    }
    // Focus the scene rather than an action: opening a scene must never start play.
    scenes[name].focus?.({ preventScroll: true });
    return true;
  }
  function click(event) {
    const button = event.target.closest?.('button');
    if (!button || !shell.contains(button) || button.disabled) return;
    if (button.hasAttribute('data-screen')) onNavigate(button.dataset.screen);
    else if (button.hasAttribute('data-account')) onAccount(button.dataset.account);
    else if (button.hasAttribute('data-play')) onPlay(button.dataset.play);
    else if (button.hasAttribute('data-leave')) onLeave();
  }
  shell.addEventListener('click', click);
  form.addEventListener('change', updateSummary);
  show('title');
  return {
    element: shell,
    get screen() { return current; },
    friendSetup,
    refreshShopAppearance() { updateSummary(); shop.refreshAppearance(); },
    show,
    sync({ state = null, connecting: isConnecting = false, recovering = false, queueBusy = false } = {}) {
      const training = Boolean(state?.training);
      if (trainingCue.hidden === training) trainingCue.hidden = !training;
      if (shell.dataset.training !== String(training)) shell.dataset.training = String(training);
      if (state?.phase === 'finished') {
        $('shell-result-title').textContent = $('overlay-title').textContent;
        $('shell-result-copy').textContent = $('overlay-copy').textContent;
      }
      const target = recovering || isConnecting || queueBusy ? 'connecting'
        : state ? state.phase === 'finished' ? 'results' : state.phase === 'waiting' ? 'waiting' : 'battle' : null;
      const lifecycle = target || 'idle';
      if (lifecycle !== previousLifecycle) {
        const wasActive = previousLifecycle && previousLifecycle !== 'idle';
        previousLifecycle = lifecycle;
        if (target) show(target);
        else if (wasActive && ['connecting', 'waiting', 'battle', 'results'].includes(current)) show('lobby');
      }
    },
    setStatus(message, isError = false) {
      const status = $('status');
      status.textContent = String(message || '');
      status.classList.toggle('error', Boolean(isError));
      statusBar.classList.toggle('has-error', Boolean(isError));
      $('shell-connection-status').textContent = String(message || '안전하게 게임 서버에 연결하고 있어요.');
    },
    destroy() {
      destroyed = true;
      homeInstall?.destroy();
      touchMenu?.removeEventListener('change', arrangeSettings);
      shop.destroy();
      shell.removeEventListener('click', click);
      form.removeEventListener('change', updateSummary);
    }
  };
}
