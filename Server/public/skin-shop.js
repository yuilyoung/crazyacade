import { openModelFitting } from './model-fitting.js';
import { createShopBurstPreview } from './shop-burst-preview.js';
import { CHARACTERS, SKINS, ORB_SKINS } from './cosmetics.js';
import { drawAvatar, drawOrb } from './visuals.js';
import { onCharacterPortraitsReady, onCharacterSheetReady } from './character-sprites.js';

const CAT_IDS = ['cat', 'tabby', 'tuxedo'];
const skinCollection = [
  ...CAT_IDS.map(id => SKINS.find(skin => skin.id === id)),
  ...SKINS.filter(skin => !CAT_IDS.includes(skin.id)),
];

const shelves = {
  skin: { label: '캐릭터 스킨', products: skinCollection },
  orb: { label: '물폭탄 외형', products: ORB_SKINS },
};

const directions = [['down', '정면'], ['right', '오른쪽'], ['up', '뒷면'], ['left', '왼쪽']];

function drawProduct(canvas, category, id, characterId, pose, time = 0) {
  const ctx = canvas.getContext('2d');
  const scale = Math.min(canvas.width / 76, canvas.height / 70);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height * 0.55);
  ctx.scale(scale, scale);
  const options = {
    pose, time, reducedMotion: !pose?.moving, graphicsStyle: canvas.ownerDocument.body.dataset.graphicsStyle,
    highContrast: canvas.ownerDocument.body.dataset.highContrast === 'true',
  };
  if (category === 'skin') drawAvatar(ctx, { characterId, skinId: id }, options);
  else drawOrb(ctx, { orbSkinId: id }, options);
  ctx.restore();
}

export function createSkinShop({ content, lobbyMenu, form }) {
  const doc = content.ownerDocument;
  const orbSelect = form.querySelector('#orb-skin');
  for (const orb of ORB_SKINS) {
    const option = doc.createElement('option');
    option.value = orb.id;
    option.textContent = orb.label;
    orbSelect.append(option);
  }
  const lobbyEntry = doc.createElement('button');
  lobbyEntry.type = 'button';
  lobbyEntry.className = 'shop-lobby-entry';
  lobbyEntry.dataset.screen = 'shop';
  lobbyEntry.innerHTML = `
    <span class="shop-lobby-copy"><strong>아이템샵</strong><small>캐릭터 스킨 · 물폭탄 · 연습 장비</small></span>
    <span class="shop-lobby-cats" aria-hidden="true">${CAT_IDS.map(() => '<canvas width="144" height="144"></canvas>').join('')}</span>
    <span class="shop-lobby-arrow" aria-hidden="true">→</span>`;
  lobbyMenu.before(lobbyEntry);
  // The lobby advertises the trio. The shop itself models the player's current character.
  let lobbyContrast, lobbyStyle;
  function drawLobbyPortraits() {
    lobbyContrast = doc.body.dataset.highContrast;
    lobbyStyle = doc.body.dataset.graphicsStyle;
    lobbyEntry.querySelectorAll('canvas').forEach((canvas, index) => drawProduct(canvas, 'skin', CAT_IDS[index], 'momo'));
  }

  content.innerHTML = `
    <div class="shop-showroom">
      <section class="shop-collection" id="shop-catalog" aria-labelledby="shop-collection-name">
        <h2 class="sr-only" id="shop-collection-name">상품 목록</h2>
        <div class="shop-categories" role="group" aria-label="외형 상품 분류">
          ${Object.entries(shelves).map(([id, shelf]) => `
            <button type="button" data-shop-category="${id}" aria-pressed="${id === 'skin'}" aria-controls="shop-catalog shop-preview">
              ${shelf.label} <span>${shelf.products.length}</span>
            </button>`).join('')}
        </div>
        <div class="shop-shelf-controls" role="group" aria-label="상품 넘기기">
          <button type="button" class="shop-prev" aria-label="이전 상품" aria-controls="shop-preview">‹</button>
          <span class="shop-position" aria-hidden="true"></span>
          <button type="button" class="shop-next" aria-label="다음 상품" aria-controls="shop-preview">›</button>
        </div>
        ${Object.entries(shelves).map(([category, shelf]) => `
          <div class="shop-skins" data-shop-shelf="${category}" ${category === 'skin' ? '' : 'hidden'}>
            ${shelf.products.map(product => `
              <button type="button" class="shop-skin" data-shop-${category}="${product.id}" aria-pressed="false" aria-controls="shop-preview shop-name">
                <span class="shop-thumbnail"><canvas width="184" height="144" aria-hidden="true"></canvas></span>
                <span class="shop-skin-name">${product.label}</span><span class="shop-worn" hidden>장착 중</span>
              </button>`).join('')}
          </div>`).join('')}
      </section>
      <article class="shop-product" aria-labelledby="shop-name">
        <figure class="shop-stage">
          <div class="shop-awning" aria-hidden="true"></div>
          <div class="shop-floor" aria-hidden="true"></div>
          <i class="shop-paw shop-paw-one" aria-hidden="true"></i><i class="shop-paw shop-paw-two" aria-hidden="true"></i>
          <i class="shop-glint shop-glint-one" aria-hidden="true"></i><i class="shop-glint shop-glint-two" aria-hidden="true"></i>
          <div class="shop-podium" aria-hidden="true"></div>
          <canvas id="shop-preview" width="640" height="640" role="img"></canvas>
          <button id="shop-burst" type="button" aria-controls="shop-preview" hidden>폭발 미리보기</button>
          <figcaption class="shop-caption"></figcaption>
        </figure>
        <div class="shop-details">
          <span class="shop-family"></span>
          <h2 id="shop-name"></h2>
          <p id="shop-description"></p>
          <dl class="shop-facts"><div><dt>적용 대상</dt><dd id="shop-target"></dd></div><div><dt>가격</dt><dd>무료</dd></div></dl>
          <button id="shop-equip" type="button"></button>
          <span class="sr-only" role="status" aria-atomic="true"></span>
        </div>
        <div class="shop-fitting" role="group" aria-label="착용 모습 살펴보기">
          <div class="shop-style-picker" role="group" aria-label="캐릭터 표현"><button type="button" data-style="2d">2D 일러스트</button><button type="button" data-style="3d">3D 모델</button></div>
          <div class="shop-pose-controls">
            <button type="button" id="shop-model" aria-label="3D 모델 돌려보기"><span class="shop-model-prefix">3D 모델 </span>돌려보기</button>
            <button type="button" id="shop-turn" aria-controls="shop-preview">방향 돌리기</button>
            <button type="button" id="shop-walk" aria-controls="shop-preview">걷기 재생</button>
          </div>
        </div>
      </article>
    </div>
    <div id="shop-practice-items"></div>`;

  const practiceShortcut = doc.createElement('button');
  practiceShortcut.type = 'button';
  practiceShortcut.className = 'shell-back shop-practice-shortcut';
  practiceShortcut.setAttribute('aria-controls', 'shop-practice-items');
  practiceShortcut.innerHTML = '연습 아이템 <span aria-hidden="true">↓</span>';
  content.previousElementSibling.querySelector('.shell-back').before(practiceShortcut);

  const categories = content.querySelector('.shop-categories');
  const catalog = content.querySelector('#shop-catalog');
  const hero = content.querySelector('#shop-preview');
  const burst = content.querySelector('#shop-burst');
  const caption = content.querySelector('.shop-caption');
  const equip = content.querySelector('#shop-equip');
  const fitting = content.querySelector('.shop-fitting');
  const modelButton = content.querySelector('#shop-model');
  modelButton.addEventListener('click', () => {
    const skin = SKINS.find(entry => entry.id === previewedId());
    if (category === 'skin' && skin) openModelFitting(doc, character(), skin);
  });
  for (const option of content.querySelectorAll('[data-style]')) {
    option.addEventListener('click', () => {
      const radio = form.querySelector(`input[name="graphicsStyle"][value="${option.dataset.style}"]`);
      if (radio && !radio.checked) radio.click();
    });
  }
  const turn = content.querySelector('#shop-turn');
  const walk = content.querySelector('#shop-walk');
  const announcement = content.querySelector('[role="status"]');
  let category = 'skin';
  let tryOnId = null, fittingCharacterId = null;
  let direction = 0, walkTime = 0, walking = false, frame = 0, lastPaint = 0, shopOpen = false;
  const win = doc.defaultView;
  const burstPreview = createShopBurstPreview(hero, success => {
    renderSelection();
    if (!success) {
      caption.textContent = '불러오기 실패 · 다시 눌러 주세요';
      announcement.textContent = caption.textContent;
    }
  });

  function limitMotion() {
    return doc.body.dataset.reducedMotion === 'true' || ['calm', 'minimal'].includes(doc.body.dataset.effects);
  }

  function paintFitting() {
    const moving = walking || walkTime > 0;
    const pose = direction || moving ? {
      facing: directions[direction][0], moving, walkWeight: moving ? 1 : 0, walkPhase: walkTime * Math.PI / 310,
    } : undefined;
    drawProduct(hero, category, previewedId(), character().id, pose, walkTime);
  }

  function updateFitting() {
    const step = limitMotion();
    walk.textContent = step ? '한 걸음 보기' : walking ? '걷기 정지' : '걷기 재생';
    if (step) walk.removeAttribute('aria-pressed');
    else walk.setAttribute('aria-pressed', String(walking));
    caption.textContent = category === 'skin'
      ? `${character().label} 착용 미리보기 · ${directions[direction][1]}` : '물폭탄 설치 미리보기';
  }

  function stopFitting() {
    if (frame) win.cancelAnimationFrame(frame);
    walking = false;
    frame = lastPaint = walkTime = 0;
  }

  function animate(now) {
    frame = 0;
    if (!shopOpen || !walking || doc.hidden || limitMotion()) {
      stopFitting();
      updateFitting();
      return;
    }
    if (!lastPaint || now - lastPaint >= 60) {
      walkTime += lastPaint ? Math.min(100, now - lastPaint) : 0;
      paintFitting();
      lastPaint = now;
    }
    frame = win.requestAnimationFrame(animate);
  }

  function rotate() {
    direction = (direction + 1) % directions.length;
    renderSelection();
    announcement.textContent = hero.getAttribute('aria-label');
  }

  function tryWalking() {
    if (limitMotion()) walkTime += 155;
    else if (walking) stopFitting();
    else {
      walking = true;
      frame = win.requestAnimationFrame(animate);
    }
    renderSelection();
  }

  function syncFitting() {
    if (!shopOpen || (category === 'orb' && !burst.hasAttribute('aria-disabled'))) return;
    if (doc.hidden || limitMotion()) stopFitting();
    renderSelection();
  }
  const preferenceChanges = new MutationObserver(syncFitting);

  function character() {
    return CHARACTERS.find(entry => entry.id === form.elements.characterId.value) || CHARACTERS[0];
  }

  function equippedId() {
    return category === 'skin' ? form.elements.skinId.value : orbSelect.value;
  }

  function previewedId() {
    return tryOnId || equippedId() || shelves[category].products[0].id;
  }

  function productId(button) {
    return button.getAttribute(`data-shop-${category}`);
  }

  function previewBurst() {
    if (category !== 'orb' || burst.hasAttribute('aria-disabled')) return;
    burst.setAttribute('aria-disabled', 'true');
    const level = doc.body.dataset.effects === 'minimal' ? 'minimal' : limitMotion() ? 'calm' : 'full';
    const label = content.querySelector('#shop-name').textContent;
    caption.textContent = '폭발 범위 · 각 방향 2칸';
    hero.setAttribute('aria-label', `${label} 폭발 모습 · 십자 모양으로 각 방향 2칸`);
    announcement.textContent = hero.getAttribute('aria-label');
    burstPreview.play(previewedId(), level, doc.body.dataset.highContrast === 'true');
  }

  function stopBurst() {
    burstPreview.stop();
    burst.removeAttribute('aria-disabled');
  }

  function renderSelection() {
    stopBurst();
    const previewId = previewedId();
    const product = shelves[category].products.find(entry => entry.id === previewId);
    const model = character();
    const worn = equippedId();
    const isSkin = category === 'skin';
    content.querySelector('.shop-product').dataset.category = category;
    fitting.hidden = !isSkin;
    burst.hidden = isSkin;
    paintFitting();
    const style = doc.body.dataset.graphicsStyle || '3d';
    modelButton.hidden = !isSkin || style !== '3d';
    for (const option of fitting.querySelectorAll('[data-style]')) {
      option.setAttribute('aria-pressed', String(option.dataset.style === style));
    }
    if (isSkin && style === '3d' && doc.body.dataset.highContrast !== 'true' && (direction || walking || walkTime)) {
      onCharacterSheetReady(model.id, () => {
        if (shopOpen && category === 'skin' && character().id === model.id && previewedId() === previewId) paintFitting();
      }, previewId, true);
    }
    hero.setAttribute('aria-label', isSkin ? `${model.label}의 ${product.label} 착용 모습 · ${directions[direction][1]}` : `${product.label} 물폭탄 설치 모습`);
    updateFitting();
    content.querySelector('.shop-family').textContent = isSkin && CAT_IDS.includes(product.id) ? '고양이 컬렉션' : shelves[category].label;
    content.querySelector('#shop-name').textContent = product.label;
    content.querySelector('#shop-description').textContent = product.description;
    content.querySelector('#shop-target').textContent = isSkin ? model.label : '내가 설치한 물폭탄';
    equip.disabled = product.id === worn;
    equip.textContent = equip.disabled ? '장착 중' : '장착하기';
    const products = shelves[category].products;
    catalog.querySelector('.shop-position').textContent = `${products.indexOf(product) + 1} / ${products.length}`;
    for (const button of catalog.querySelectorAll(`[data-shop-${category}]`)) {
      const id = productId(button);
      button.setAttribute('aria-pressed', String(id === previewId));
      button.dataset.equipped = String(id === worn);
      button.querySelector('.shop-worn').hidden = id !== worn;
    }
  }

  function showShelf() {
    for (const button of categories.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(button.dataset.shopCategory === category));
    }
    for (const shelf of catalog.querySelectorAll('[data-shop-shelf]')) {
      shelf.hidden = shelf.dataset.shopShelf !== category;
    }
    refreshAppearance();
    revealChoice();
  }

  function selectCategory(event) {
    const button = event.target.closest('[data-shop-category]');
    if (!button || button.dataset.shopCategory === category) return;
    stopFitting();
    direction = 0;
    category = button.dataset.shopCategory;
    tryOnId = null;
    announcement.textContent = '';
    showShelf();
  }

  function revealChoice() {
    const shelf = catalog.querySelector(`[data-shop-shelf="${category}"]`);
    const selected = shelf.querySelector('[aria-pressed="true"]');
    if (!selected || (!shelf.clientWidth && !shelf.clientHeight)) return;
    // Move only the shelf. Scrolling the whole scene would hide the fitting
    // room just when the player is comparing products on a small screen.
    const item = selected.getBoundingClientRect(), area = shelf.getBoundingClientRect();
    if (item.left < area.left) shelf.scrollLeft += item.left - area.left;
    else if (item.right > area.right) shelf.scrollLeft += item.right - area.right;
    if (item.top < area.top) shelf.scrollTop += item.top - area.top;
    else if (item.bottom > area.bottom) shelf.scrollTop += item.bottom - area.bottom;
  }

  function previewChoice(button) {
    tryOnId = productId(button);
    renderSelection();
    revealChoice();
    announcement.textContent = hero.getAttribute('aria-label');
  }

  function browse(step, focusedButton) {
    const buttons = [...catalog.querySelectorAll(`button[data-shop-${category}]`)];
    const current = focusedButton ? buttons.indexOf(focusedButton) : buttons.findIndex(button => productId(button) === previewedId());
    const next = buttons[(current + step + buttons.length) % buttons.length];
    previewChoice(next);
    if (focusedButton) next.focus({ preventScroll:true });
  }

  function selectProduct(event) {
    if (event.target.closest('.shop-prev')) { browse(-1); return; }
    if (event.target.closest('.shop-next')) { browse(1); return; }
    const button = event.target.closest(`button[data-shop-${category}]`);
    if (button) previewChoice(button);
  }

  function browseByKey(event) {
    const focused = event.target.closest(`button[data-shop-${category}]`);
    if (!focused || !['ArrowLeft','ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    browse(event.key === 'ArrowLeft' ? -1 : 1, focused);
  }
  function equipProduct() {
    const previewId = previewedId();
    const isSkin = category === 'skin';
    const control = isSkin ? form.querySelector(`input[name="skinId"][value="${previewId}"]`) : orbSelect;
    if (!control || equippedId() === previewId || control.matches(':disabled')) return;
    if (isSkin) control.checked = true;
    else control.value = previewId;
    tryOnId = null;
    control.dispatchEvent(new Event('change', { bubbles: true }));
    renderSelection();
    const name = content.querySelector('#shop-name').textContent;
    announcement.textContent = isSkin ? `${character().label}에게 ${name} 장착 완료` : `${name} 장착 완료`;
  }
  function showPracticeItems() {
    const section = content.querySelector('#shop-practice-items fieldset');
    if (!section) return;
    if (burst.hasAttribute('aria-disabled')) renderSelection();
    section.tabIndex = -1;
    section.focus({ preventScroll: true });
    content.scrollTop += section.getBoundingClientRect().top - content.getBoundingClientRect().top;
  }
  practiceShortcut.addEventListener('click', showPracticeItems);
  categories.addEventListener('click', selectCategory);
  catalog.addEventListener('click', selectProduct);
  catalog.addEventListener('keydown', browseByKey);
  equip.addEventListener('click', equipProduct);
  turn.addEventListener('click', rotate);
  walk.addEventListener('click', tryWalking);
  burst.addEventListener('click', previewBurst);
  doc.addEventListener('visibilitychange', syncFitting);
  preferenceChanges.observe(doc.body, { attributes: true, attributeFilter: ['data-effects', 'data-reduced-motion'] });

  function refreshAppearance() {
    const lobbyVisible = lobbyEntry.closest('.shell-scene')?.hidden === false;
    if (lobbyVisible || (shopOpen && lobbyContrast !== undefined)) {
      watchPortraits(CAT_IDS);
      if (lobbyContrast !== doc.body.dataset.highContrast || lobbyStyle !== doc.body.dataset.graphicsStyle) drawLobbyPortraits();
    }
    if (!shopOpen) return;
    const model = character();
    if (category === 'skin') {
      if (fittingCharacterId !== model.id) {
        tryOnId = null;
        stopFitting();
        direction = 0;
        announcement.textContent = '';
        fittingCharacterId = model.id;
      }
      watchPortraits(SKINS.map(skin => skin.id));
    }
    for (const button of catalog.querySelectorAll(`[data-shop-${category}]`)) {
      drawProduct(button.querySelector('canvas'), category, productId(button), model.id);
    }
    renderSelection();
  }

  const watchedSkins = new Set();
  function watchPortraits(ids) {
    if (doc.body.dataset.graphicsStyle === '2d' || doc.body.dataset.highContrast === 'true') return;
    for (const id of ids) {
      if (watchedSkins.has(id)) continue;
      watchedSkins.add(id);
      const repaint = () => {
        if (CAT_IDS.includes(id) && lobbyEntry.closest('.shell-scene')?.hidden === false) drawLobbyPortraits();
        else if (CAT_IDS.includes(id)) lobbyStyle = null;
        if (shopOpen && category === 'skin') refreshAppearance();
      };
      onCharacterPortraitsReady(repaint, id, repaint);
    }
  }
  return {
    refreshAppearance,
    open() {
      shopOpen = true;
      direction = 0;
      category = 'skin';
      tryOnId = null;
      announcement.textContent = '';
      showShelf();
      content.scrollTop = 0;
    },
    close() {
      shopOpen = false;
      stopBurst();
      stopFitting();
    },
    destroy() {
      shopOpen = false;
      stopBurst();
      stopFitting();
      burst.removeEventListener('click', previewBurst);
      preferenceChanges.disconnect();
      doc.removeEventListener('visibilitychange', syncFitting);
      turn.removeEventListener('click', rotate);
      walk.removeEventListener('click', tryWalking);
      practiceShortcut.removeEventListener('click', showPracticeItems);
      categories.removeEventListener('click', selectCategory);
      catalog.removeEventListener('click', selectProduct);
      catalog.removeEventListener('keydown', browseByKey);
      equip.removeEventListener('click', equipProduct);
    },
  };
}
