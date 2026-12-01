import { CHARACTERS, SKINS, ORB_SKINS } from './cosmetics.js';
import { drawAvatar, drawOrb } from './visuals.js';
import { onCharacterPortraitsReady } from './character-sprites.js';

const CAT_IDS = ['cat', 'tabby', 'tuxedo'];
const skinCollection = [
  ...CAT_IDS.map(id => SKINS.find(skin => skin.id === id)),
  ...SKINS.filter(skin => !CAT_IDS.includes(skin.id)),
];

const shelves = {
  skin: { label: '캐릭터 스킨', products: skinCollection },
  orb: { label: '물폭탄 외형', products: ORB_SKINS },
};

function drawProduct(canvas, category, id, characterId) {
  const ctx = canvas.getContext('2d');
  const scale = Math.min(canvas.width / 76, canvas.height / 70);
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height * 0.55);
  ctx.scale(scale, scale);
  const options = {
    reducedMotion: true,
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
  function drawLobbyPortraits() {
    lobbyEntry.querySelectorAll('canvas').forEach((canvas, index) => drawProduct(canvas, 'skin', CAT_IDS[index], 'momo'));
  }
  drawLobbyPortraits();

  content.innerHTML = `
    <div class="shop-categories" role="group" aria-label="외형 상품 분류">
      ${Object.entries(shelves).map(([id, shelf]) => `
        <button type="button" data-shop-category="${id}" aria-pressed="${id === 'skin'}" aria-controls="shop-catalog shop-preview">
          ${shelf.label} <span>${shelf.products.length}</span>
        </button>`).join('')}
    </div>
    <article class="shop-product" aria-labelledby="shop-name">
      <figure class="shop-stage">
        <div class="shop-awning" aria-hidden="true"></div>
        <div class="shop-floor" aria-hidden="true"></div>
        <i class="shop-paw shop-paw-one" aria-hidden="true"></i><i class="shop-paw shop-paw-two" aria-hidden="true"></i>
        <i class="shop-glint shop-glint-one" aria-hidden="true"></i><i class="shop-glint shop-glint-two" aria-hidden="true"></i>
        <div class="shop-podium" aria-hidden="true"></div>
        <canvas id="shop-preview" width="640" height="640" role="img"></canvas>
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
    </article>
    <section class="shop-collection" id="shop-catalog" aria-labelledby="shop-collection-name">
      <div class="shop-collection-heading"><h2 id="shop-collection-name"></h2></div>
      ${Object.entries(shelves).map(([category, shelf]) => `
        <div class="shop-skins" data-shop-shelf="${category}" ${category === 'skin' ? '' : 'hidden'}>
          ${shelf.products.map(product => `
            <button type="button" class="shop-skin" data-shop-${category}="${product.id}" aria-pressed="false" aria-controls="shop-preview shop-name">
              <span class="shop-thumbnail"><canvas width="184" height="144" aria-hidden="true"></canvas></span>
              <span class="shop-skin-name">${product.label}</span><span class="shop-worn" hidden>장착 중</span>
            </button>`).join('')}
        </div>`).join('')}
    </section>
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
  const equip = content.querySelector('#shop-equip');
  const announcement = content.querySelector('[role="status"]');
  let category = 'skin';
  let previewId = CAT_IDS[0];

  function character() {
    return CHARACTERS.find(entry => entry.id === form.elements.characterId.value) || CHARACTERS[0];
  }

  function equippedId() {
    return category === 'skin' ? form.elements.skinId.value : orbSelect.value;
  }

  function productId(button) {
    return button.getAttribute(`data-shop-${category}`);
  }

  function renderSelection() {
    const product = shelves[category].products.find(entry => entry.id === previewId);
    const model = character();
    const worn = equippedId();
    const isSkin = category === 'skin';
    content.querySelector('.shop-product').dataset.category = category;
    drawProduct(hero, category, product.id, model.id);
    hero.setAttribute('aria-label', isSkin ? `${model.label}의 ${product.label} 착용 모습` : `${product.label} 물폭탄 설치 모습`);
    content.querySelector('.shop-caption').textContent = isSkin ? `${model.label} 착용 미리보기` : '물폭탄 설치 미리보기';
    content.querySelector('.shop-family').textContent = isSkin && CAT_IDS.includes(product.id) ? '고양이 컬렉션' : shelves[category].label;
    content.querySelector('#shop-name').textContent = product.label;
    content.querySelector('#shop-description').textContent = product.description;
    content.querySelector('#shop-target').textContent = isSkin ? '모든 캐릭터' : '내가 설치한 물폭탄';
    equip.disabled = product.id === worn;
    equip.textContent = equip.disabled ? '장착 중' : '장착하기';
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
    catalog.querySelector('h2').textContent = shelves[category].label;
    refreshAppearance();
  }

  function selectCategory(event) {
    const button = event.target.closest('[data-shop-category]');
    if (!button || button.dataset.shopCategory === category) return;
    category = button.dataset.shopCategory;
    previewId = equippedId() || shelves[category].products[0].id;
    announcement.textContent = '';
    showShelf();
  }

  function selectProduct(event) {
    const button = event.target.closest(`button[data-shop-${category}]`);
    if (!button) return;
    previewId = productId(button);
    renderSelection();
    announcement.textContent = hero.getAttribute('aria-label');
  }

  function equipProduct() {
    const isSkin = category === 'skin';
    const control = isSkin ? form.querySelector(`input[name="skinId"][value="${previewId}"]`) : orbSelect;
    if (!control || equippedId() === previewId || control.matches(':disabled')) return;
    if (isSkin) control.checked = true;
    else control.value = previewId;
    control.dispatchEvent(new Event('change', { bubbles: true }));
    renderSelection();
    announcement.textContent = `${content.querySelector('#shop-name').textContent} 장착 완료`;
  }
  function showPracticeItems() {
    const section = content.querySelector('#shop-practice-items fieldset');
    if (!section) return;
    section.tabIndex = -1;
    section.focus({ preventScroll: true });
    content.scrollTop += section.getBoundingClientRect().top - content.getBoundingClientRect().top;
  }
  practiceShortcut.addEventListener('click', showPracticeItems);
  categories.addEventListener('click', selectCategory);
  catalog.addEventListener('click', selectProduct);
  equip.addEventListener('click', equipProduct);

  function refreshAppearance() {
    const model = character();
    for (const button of catalog.querySelectorAll(`[data-shop-${category}]`)) {
      drawProduct(button.querySelector('canvas'), category, productId(button), model.id);
    }
    renderSelection();
  }

  onCharacterPortraitsReady(() => {
    drawLobbyPortraits();
    refreshAppearance();
  });
  return {
    refreshAppearance,
    open() {
      category = 'skin';
      previewId = CAT_IDS[0];
      announcement.textContent = '';
      showShelf();
      content.scrollTop = 0;
    },
    destroy() {
      practiceShortcut.removeEventListener('click', showPracticeItems);
      categories.removeEventListener('click', selectCategory);
      catalog.removeEventListener('click', selectProduct);
      equip.removeEventListener('click', equipProduct);
    },
  };
}
