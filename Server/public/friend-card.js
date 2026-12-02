import { FRIENDS } from './friend-journal.js';
import { drawFriend, prepareFriendArt } from './friend-art.js';

const palettes = {
  'mist-otter': { paper: '#effaf8', sky: '#9bd9db', water: '#66aeb9', ink: '#214e59', seal: '#ab523d' },
  'sprout-snail': { paper: '#fbf8e9', sky: '#d1e4ac', water: '#8eb796', ink: '#384f3c', seal: '#9b5135' },
  'star-ray': { paper: '#f5f1fb', sky: '#c8bae2', water: '#9b98ca', ink: '#494267', seal: '#714a88' }
};
const font = '"Noto Sans CJK KR", "Malgun Gothic", system-ui, sans-serif';

export function createFriendCard(journal, id) {
  const friend = FRIENDS.find(entry => entry.id === id);
  if (!friend || !journal.has(id)) return null;
  return Object.freeze({ id, label: friend.label, species: friend.species, description: friend.description, bonded: journal.bonded(id) });
}

function text(ctx, value, x, y, weight, size) {
  ctx.font = weight + ' ' + size + 'px ' + font;
  ctx.fillText(value, x, y);
}

function sparkle(ctx, x, y, radius) {
  ctx.beginPath();
  ctx.moveTo(x, y - radius);
  for (const [dx, dy] of [[.2, -.2], [1, 0], [.2, .2], [0, 1], [-.2, .2], [-1, 0], [-.2, -.2]]) {
    ctx.lineTo(x + dx * radius, y + dy * radius);
  }
  ctx.closePath();
  ctx.fill();
}

function habitat(ctx, id, colors) {
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(58, 134, 684, 464, [164, 164, 30, 30]);
  ctx.clip();
  const gradient = ctx.createLinearGradient(0, 130, 0, 600);
  gradient.addColorStop(0, colors.sky);
  gradient.addColorStop(.65, colors.paper);
  gradient.addColorStop(1, colors.water);
  ctx.fillStyle = gradient;
  ctx.fillRect(58, 134, 684, 464);
  ctx.fillStyle = '#ffffff60';
  ctx.beginPath();
  ctx.arc(518, 247, 78, 0, Math.PI * 2);
  ctx.fill();
  for (let i = 0; i < 4; i++) {
    const y = 449 + i * 41;
    ctx.beginPath();
    ctx.moveTo(30, y);
    ctx.bezierCurveTo(248, y - 54, 435, y + 55, 766, y - 20);
    ctx.lineTo(766, 628);
    ctx.lineTo(30, 628);
    ctx.closePath();
    ctx.fillStyle = i % 2 ? colors.water + '45' : '#ffffff50';
    ctx.fill();
  }
  for (const [x,y,r] of [[105,385,12],[173,261,9],[125,488,8],[646,309,13],[682,420,9],[617,505,7]]) {
    ctx.fillStyle = '#ffffffe0';
    if (id === 'star-ray') sparkle(ctx,x,y,r);
    else {
      ctx.beginPath();
      if (id === 'sprout-snail') ctx.ellipse(x,y,r * .55,r * 1.4,-.6,0,Math.PI * 2);
      else ctx.arc(x,y,r,0,Math.PI * 2);
      ctx.strokeStyle = '#ffffffcc';
      ctx.lineWidth = 2;
      if (id === 'sprout-snail') ctx.fill();
      else ctx.stroke();
    }
  }
  ctx.restore();
}

function stamp(ctx, color) {
  ctx.save();
  ctx.translate(655, 865);
  ctx.rotate(-.12);
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let point = 0; point < 72; point++) {
    const angle = Math.PI * point / 36, radius = point % 2 === 0 ? 76 : 70;
    const x = Math.cos(angle) * radius, y = Math.sin(angle) * radius;
    if (point === 0) ctx.moveTo(x,y);
    else ctx.lineTo(x,y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0,0,61,0,Math.PI * 2);
  ctx.lineWidth = 2;
  ctx.strokeStyle = ctx.fillStyle = '#fff9dd';
  ctx.stroke();
  ctx.textAlign = 'center';
  sparkle(ctx,0,-27,10);
  text(ctx,'교감 친구',0,11,800,20);
  text(ctx,'◆',0,37,600,13);
  ctx.restore();
}

function caption(ctx, description) {
  ctx.font = '500 25px ' + font;
  let line = '', y = 817;
  for (const word of description.split(/\s+/)) {
    const next = line ? line + ' ' + word : word;
    if (line && ctx.measureText(next).width > 480) {
      ctx.fillText(line, 72, y);
      y += 37;
      line = word;
    } else line = next;
  }
  ctx.fillText(line, 72, y);
}

export function renderFriendCard(canvas, card) {
  canvas.width = 800;
  canvas.height = 1000;
  const ctx = canvas.getContext('2d');
  const colors = palettes[card.id];
  ctx.fillStyle = colors.paper;
  ctx.fillRect(0, 0, 800, 1000);
  ctx.lineWidth = 2;
  ctx.strokeStyle = colors.water;
  ctx.strokeRect(23,23,754,954);
  ctx.fillStyle = colors.ink;
  text(ctx,'물가 친구 도감',64,90,750,31);
  ctx.textAlign = 'right';
  text(ctx,'POP POP ARENA',736,88,700,18);
  ctx.textAlign = 'left';
  habitat(ctx,card.id,colors);
  drawFriend(ctx,card.id,{x:400, y:383, size:414, pose:card.bonded ? 'joy' : 'idle', reducedMotion:true});
  ctx.fillStyle = colors.ink;
  text(ctx,card.species,70,668,650,27);
  text(ctx,card.label,65,748,850,68);
  ctx.fillRect(72,773,52,4);
  caption(ctx,card.description);
  if (card.bonded) stamp(ctx,colors.seal);
  ctx.fillStyle = colors.ink;
  text(ctx,'물가에서 만난 작은 친구들',72,935,550,20);
  return canvas;
}

async function createCardPng(doc, card) {
  // A stalled atlas request must still let the player save the illustrated fallback.
  let timeout;
  try {
    await Promise.race([prepareFriendArt(card.id), new Promise(resolve => { timeout = setTimeout(resolve, 3000); })]);
  } finally {
    clearTimeout(timeout);
  }
  const canvas = renderFriendCard(doc.createElement('canvas'),card);
  return new Promise((resolve,reject) => canvas.toBlob(blob => {
    if (blob?.type === 'image/png') resolve(blob);
    else reject(new Error('PNG unavailable'));
  },'image/png'));
}

export function mountFriendCard(host, { journal, getSelected, createPng = createCardPng }) {
  const doc = host.ownerDocument;
  const save = doc.createElement('button');
  save.type = 'button';
  save.className = 'shell-button shell-button-light friend-card-button';
  save.id = 'friend-card-save';
  save.textContent = '기념 카드 저장';
  const status = doc.createElement('span');
  status.id = 'friend-card-status';
  status.setAttribute('role','status');
  const link = doc.createElement('a');
  link.textContent = '만든 카드 열기';
  link.target = '_blank';
  link.rel = 'noopener';
  link.hidden = true;
  host.replaceChildren(save, status, link);
  let modelKey, generation = 0, objectUrl;
  function clearLink() {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = null;
    link.hidden = true;
    link.removeAttribute('href');
  }
  function refresh() {
    const selected = getSelected();
    const model = createFriendCard(journal, selected);
    const key = selected + '/' + (model?.bonded ?? 'locked');
    if (key === modelKey) return;
    modelKey = key;
    generation++;
    clearLink();
    save.dataset.friendId = selected;
    save.disabled = !model;
    status.textContent = model ? '' : '친구를 발견하면 카드를 저장할 수 있어요.';
  }
  save.addEventListener('click', async () => {
    const card = createFriendCard(journal, getSelected());
    if (!card || save.disabled) return;
    const job = ++generation;
    clearLink();
    save.disabled = true;
    status.textContent = '카드 그리는 중…';
    try {
      const blob = await createPng(doc,card);
      if (job !== generation) return;
      objectUrl = URL.createObjectURL(blob);
      link.href = objectUrl;
      link.hidden = false;
      const download = doc.createElement('a');
      download.href = objectUrl;
      download.download = 'friends-' + card.id + (card.bonded ? '-bonded' : '') + '.png';
      download.hidden = true;
      host.append(download);
      try { download.click(); } finally { download.remove(); }
      status.textContent = '저장을 요청했어요.';
    } catch {
      if (job === generation) status.textContent = objectUrl ? '만든 카드를 열어 저장해 주세요.' : '카드를 만들지 못했어요. 다시 시도해 주세요.';
    } finally {
      if (job === generation) save.disabled = false;
    }
  });
  refresh();
  return { refresh, destroy() { generation++; clearLink(); host.replaceChildren(); } };
}
