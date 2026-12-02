import { drawFriend, onFriendArtReady } from './friend-art.js';
import { mountFriendCard } from './friend-card.js';
import { FRIENDS } from './friend-journal.js';
import { createFriendPlay, SIGNALS } from './friend-play.js';

const STATES = { locked: '미발견', discovered: '발견', bonded: '교감 완료' };

export function mountFriendHall({ host, journal }) {
  const document = host.ownerDocument;
  const win = document.defaultView;
  const scene = host.closest('.shell-scene');
  const $ = selector => host.querySelector(selector);
  const firstKnown = () => journal.equipped || FRIENDS.find(friend => journal.has(friend.id))?.id || FRIENDS[0].id;
  let selectedId = firstKnown();
  let play = createFriendPlay(selectedId);
  let animation = 0;
  let celebratingUntil = 0;
  let offArt = null;
  host.innerHTML = `
    <div class="friend-hall">
      <section aria-labelledby="friend-index-title">
        <header class="friend-index-heading"><h2 id="friend-index-title">나의 친구들</h2><p id="friend-count"></p><small>이 브라우저에 저장돼요.</small></header>
        <div class="friend-index" role="group" aria-labelledby="friend-index-title">
          ${FRIENDS.map(friend => `<button type="button" class="friend-index-entry" data-friend-select="${friend.id}">
            <canvas width="116" height="108" aria-hidden="true"></canvas>
            <span><strong>${friend.label}</strong><small></small></span></button>`).join('')}
        </div>
      </section>
      <div class="friend-spread">
        <article class="friend-specimen" aria-labelledby="friend-specimen-name">
          <div class="friend-habitat">
            <span class="friend-stamp" id="friend-specimen-state"></span>
            <div class="friend-ripples" aria-hidden="true"></div>
            <canvas id="friend-portrait" width="448" height="406" aria-hidden="true"></canvas>
          </div>
          <div class="friend-specimen-copy">
            <div class="friend-identity"><h2 id="friend-specimen-name"></h2><span id="friend-specimen-species"></span></div>
            <p id="friend-personality"></p>
            <div class="friend-hint"><b id="friend-hint-label"></b><p id="friend-specimen-hint"></p></div>
            <div class="friend-actions"><button type="button" id="friend-walk-toggle" aria-pressed="false">산책 동행하기</button><div id="friend-card-mount"></div></div>
          </div>
        </article>
        <section id="friend-play-panel" aria-labelledby="friend-play-title" class="friend-play-panel">
          <div class="friend-game-mark" aria-hidden="true">〰</div><h2 id="friend-play-title">교감 놀이</h2>
          <p class="friend-play-intro"></p>
          <ol id="friend-play-clues" aria-label="인사 동작 순서" hidden></ol>
          <div id="friend-play-inputs" role="group" aria-label="인사 동작" hidden>
            ${Object.entries(SIGNALS).map(([id, signal]) => `<button type="button" data-friend-signal="${id}"><i aria-hidden="true">${signal.symbol}</i>${signal.label}</button>`).join('')}
          </div>
          <p id="friend-play-status" role="status" aria-atomic="true"></p>
          <div class="friend-game-actions">
            <button type="button" id="friend-play-start"></button>
            <button type="button" id="friend-play-recall" hidden>외웠어요 · 따라 하기</button>
            <button type="button" id="friend-play-retry" hidden>다시 도전</button>
            <button type="button" id="friend-play-review" hidden>순서 다시 보기</button>
          </div>
        </section>
      </div>
    </div>`;
  const entries = [...host.querySelectorAll('[data-friend-select]')];
  const portrait = $('#friend-portrait');
  const habitat = $('.friend-habitat');
  const panel = $('#friend-play-panel');
  const clues = $('#friend-play-clues');
  const inputs = $('#friend-play-inputs');
  const start = $('#friend-play-start');
  const recall = $('#friend-play-recall');
  const retry = $('#friend-play-retry');
  const review = $('#friend-play-review');
  const walk = $('#friend-walk-toggle');
  const card = mountFriendCard($('#friend-card-mount'), { journal, getSelected: () => selectedId });
  const selected = () => FRIENDS.find(friend => friend.id === selectedId);
  const stateOf = id => journal.bonded(id) ? 'bonded' : journal.has(id) ? 'discovered' : 'locked';
  const reduceMotion = () => document.body.dataset.reducedMotion === 'true' || ['calm', 'minimal'].includes(document.body.dataset.effects);
  const isVisible = () => !scene?.hidden && !document.hidden;

  function paint(canvas, id, pose, time = 0, moving = false) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const elapsed = 1 - (celebratingUntil - time) / 1800;
    const lift = moving ? Math.abs(Math.sin(elapsed * Math.PI * 2)) * (1 - elapsed) * canvas.height * .045 : 0;
    drawFriend(ctx, id, { x: canvas.width / 2, y: canvas.height / 2 - lift,
      size: Math.min(canvas.width, canvas.height) * .94, pose, time,
      reducedMotion: !moving || reduceMotion(), highContrast: document.body.dataset.highContrast === 'true' });
  }
  function paintPortrait(now) {
    animation = 0;
    if (!isVisible()) return;
    const moving = now < celebratingUntil && !reduceMotion();
    paint(portrait, selectedId, journal.bonded(selectedId) ? 'joy' : 'idle', now, moving);
    if (moving) animation = win.requestAnimationFrame(paintPortrait);
  }
  function refreshArt() {
    win.cancelAnimationFrame(animation);
    if (!isVisible()) return;
    offArt ??= onFriendArtReady(refreshArt);
    for (const entry of entries) paint(entry.querySelector('canvas'), entry.dataset.friendSelect, 'idle');
    paintPortrait(win.performance.now());
  }

  function renderGame() {
    const friend = selected();
    const { phase, progress } = play;
    const known = journal.has(selectedId);
    const bonded = journal.bonded(selectedId);
    panel.dataset.phase = phase;
    $('.friend-play-intro').textContent = known
      ? `${friend.label}의 인사 ‘${friend.signature}’에는 세 동작이 있어요. 차례대로 따라 해 보세요.`
      : '이 친구를 발견하면 둘만의 인사를 배울 수 있어요.';
    start.hidden = !known || (phase !== 'idle' && phase !== 'success');
    start.textContent = bonded ? '인사 다시 해보기' : '인사 순서 보기';
    clues.hidden = phase !== 'preview';
    clues.innerHTML = play.clues.map((id, i) => `<li data-cue="${id}"><small>${i + 1}번째</small><i aria-hidden="true">${SIGNALS[id].symbol}</i>${SIGNALS[id].label}</li>`).join('');
    inputs.hidden = phase !== 'recall';
    recall.hidden = phase !== 'preview';
    retry.hidden = phase !== 'mistake';
    review.hidden = phase !== 'mistake' && phase !== 'recall';
    let status = '';
    if (known) {
      if (phase === 'idle') status = bonded ? '서로의 인사를 기억하고 있어요.' : '천천히 외워도 괜찮아요. 시간 제한은 없어요.';
      if (phase === 'preview') status = '순서를 살펴보고 준비되면 따라 하기를 눌러요.';
      if (phase === 'recall') status = progress ? `맞았어요! ${progress + 1}번째 동작을 골라요.` : '첫 번째 동작을 골라요.';
      if (phase === 'mistake') status = '다른 동작이었어요. 순서를 다시 보거나 처음부터 따라 해요.';
      if (phase === 'success') status = `교감 성공! ${friend.label}의 ‘${friend.signature}’ 도장을 받았어요.`;
    }
    $('#friend-play-status').textContent = status;
  }

  function refresh() {
    if (!journal.has(selectedId)) play = createFriendPlay(selectedId);
    const friend = selected();
    const state = stateOf(selectedId);
    $('#friend-count').textContent = `발견 ${FRIENDS.filter(item => journal.has(item.id)).length} / ${FRIENDS.length}`;
    for (const entry of entries) {
      const id = entry.dataset.friendSelect;
      const entryState = stateOf(id);
      entry.dataset.state = entryState;
      entry.setAttribute('aria-pressed', String(id === selectedId));
      entry.querySelector('small').textContent = STATES[entryState] + (journal.equipped === id ? ' · 동행' : '');
    }
    habitat.dataset.friend = selectedId;
    habitat.dataset.state = state;
    $('#friend-specimen-state').textContent = STATES[state];
    $('#friend-specimen-name').textContent = friend.label;
    $('#friend-specimen-species').textContent = friend.species;
    $('#friend-personality').textContent = friend.description;
    $('#friend-hint-label').textContent = state === 'locked' ? '발견 힌트' : '처음 만나는 방법';
    $('#friend-specimen-hint').textContent = friend.hint;
    walk.disabled = state === 'locked';
    walk.textContent = journal.equipped === selectedId ? '동행 해제' : '산책 동행하기';
    walk.setAttribute('aria-pressed', String(journal.equipped === selectedId));
    card.refresh();
    renderGame();
    refreshArt();
  }

  function click(event) {
    const button = event.target.closest('button');
    if (!button || button.disabled) return;
    if (button.dataset.friendSelect) {
      if (button.dataset.friendSelect === selectedId) return;
      selectedId = button.dataset.friendSelect;
      play = createFriendPlay(selectedId);
      celebratingUntil = 0;
      refresh();
      return;
    }
    if (!journal.has(selectedId)) return;
    if (button === walk) {
      journal.equip(journal.equipped === selectedId ? null : selectedId);
      return;
    }
    let focus;
    if (button === start || button === review) {
      play.preview();
      focus = recall;
    } else if (button === recall || button === retry) {
      play.recall();
      focus = inputs.querySelector('button');
    } else if (button.dataset.friendSignal) {
      if (play.input(button.dataset.friendSignal)) {
        celebratingUntil = win.performance.now() + 1800;
        journal.bond(selectedId);
        refreshArt();
        focus = start;
      } else if (play.phase === 'mistake') focus = retry;
    } else return;
    renderGame();
    focus?.focus();
  }

  host.addEventListener('click', click);
  const unsubscribe = journal.onChange(() => {
    if (scene?.hidden && !journal.has(selectedId)) {
      selectedId = firstKnown();
      play = createFriendPlay(selectedId);
      celebratingUntil = 0;
    }
    refresh();
  });
  const sceneObserver = new win.MutationObserver(() => {
    if (scene.hidden) {
      celebratingUntil = 0;
      play = createFriendPlay(selectedId);
      renderGame();
    }
    refreshArt();
  });
  if (scene) sceneObserver.observe(scene, { attributes: true, attributeFilter: ['hidden'] });
  const appearanceObserver = new win.MutationObserver(refreshArt);
  appearanceObserver.observe(document.body, { attributes: true, attributeFilter: ['data-high-contrast', 'data-reduced-motion', 'data-effects'] });
  document.addEventListener('visibilitychange', refreshArt);
  refresh();
  return { refresh, destroy() {
    unsubscribe();
    offArt?.();
    card.destroy();
    sceneObserver.disconnect();
    appearanceObserver.disconnect();
    win.cancelAnimationFrame(animation);
    host.removeEventListener('click', click);
    document.removeEventListener('visibilitychange', refreshArt);
  } };
}
