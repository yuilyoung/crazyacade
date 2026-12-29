import { waterwayForDate, waterwaySeconds } from './daily-waterway.js';

const validPace = ticks => Number.isInteger(ticks) && ticks > 0 && ticks <= 1200;
const referralTags = new Set(['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'utm_id', 'fbclid', 'gclid']);

function validDay(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

export function makeWaterwayInvite(href, day, ticks) {
  const source = new URL(href);
  if (!['https:', 'http:'].includes(source.protocol) || !validDay(day)) throw new Error('Invalid waterway invitation');
  const url = new URL('/', source.origin);
  url.searchParams.set('waterway', day);
  if (validPace(ticks)) url.searchParams.set('pace', String(ticks));
  return url.href;
}

export function readWaterwayInvite(href, today) {
  const url = new URL(href);
  const params = url.searchParams;
  if (url.hash || params.getAll('waterway').length !== 1 ||
      [...params.keys()].some(key => key !== 'waterway' && key !== 'pace' && !referralTags.has(key))) return null;
  const day = params.get('waterway');
  if (day !== 'today' && !validDay(day)) return null;
  const pace = params.get('pace'), ticks = Number(pace);
  const current = day === 'today' || day === today;
  return { day, current, pace: day === today && params.getAll('pace').length === 1 &&
    String(ticks) === pace && validPace(ticks) ? ticks : null };
}

export function paceMessage(ticks, target) {
  if (!validPace(ticks) || !validPace(target)) return '';
  if (ticks === target) return '초대 기록과 동점이에요.';
  return `초대 기록보다 ${waterwaySeconds(Math.abs(ticks - target))} ${ticks < target ? '빨라요' : '늦어요'}.`;
}

export function waterwayShareCard(href, day, ticks, today) {
  if (day !== today) {
    const record = validPace(ticks) ? ` · 내 기록 ${waterwaySeconds(ticks)}` : '';
    return { url: makeWaterwayInvite(href, today, null), text: `${day} 물길${record}. 오늘(${today})의 새 코스에서 도전해요!` };
  }
  const text = validPace(ticks)
    ? `오늘의 물길 · ${day} · 내 기록 ${waterwaySeconds(ticks)}. 같은 코스에서 도전해요!`
    : `오늘의 물길 · ${day}. 같은 코스에서 도전해요!`;
  return { url:makeWaterwayInvite(href, day, ticks), text };
}

async function shareCourse(win, url, text) {
  if (typeof win.navigator.share === 'function') {
    try {
      await win.navigator.share({ title: 'Pop Pop Arena · 오늘의 물길', text, url });
      return '공유 창을 닫았어요.';
    } catch (error) {
      if (error?.name === 'AbortError') return '공유를 취소했어요.';
    }
  }
  try {
    await win.navigator.clipboard.writeText(text + '\n' + url);
    return '코스 초대장을 복사했어요.';
  } catch { return null; }
}

export function installWaterwayLinks(doc, href, challenge, shareHref = href) {
  const currentDay = () => waterwayForDate().day;
  const calendar = doc.getElementById('daily-waterway-lobby');
  const invitation = readWaterwayInvite(href, currentDay());
  const title = doc.querySelector('#screen-title .shell-title-copy');
  if (invitation && title) {
    const heading = title.querySelector('h2');
    const detail = heading.nextElementSibling;
    const start = title.querySelector('.shell-title-actions [data-screen="lobby"]');
    delete start.dataset.screen;
    start.dataset.play = 'daily-waterway';
    start.id = 'waterway-title-start';
    const lobby = doc.createElement('button');
    lobby.type = 'button';
    lobby.className = 'shell-text-button';
    lobby.dataset.screen = 'lobby';
    lobby.textContent = '일반 로비로 가기';
    title.append(lobby);
    let presentedDay;
    function present() {
      presentedDay = currentDay();
      const invite = readWaterwayInvite(href, presentedDay);
      heading.textContent = invite.pace ? '친구의 물길 기록에 도전해요.' : '오늘의 물길';
      detail.textContent = invite.current
        ? `${presentedDay} 코스 · ${invite.pace ? '초대 기록 ' + waterwaySeconds(invite.pace) : '첫 부표에 물폭탄을 놓고 다음 부표로 대피하세요.'}`
        : `${invite.day} 초대는 오늘의 코스와 날짜가 달라요. 지금은 ${presentedDay} 코스를 플레이할 수 있어요.`;
      start.textContent = invite.pace ? '기록에 도전하기' : '오늘 코스 시작';
    }
    present();
    if (calendar) new MutationObserver(() => {
      if (presentedDay !== currentDay()) present();
    }).observe(calendar, { attributes:true, attributeFilter:['data-day'] });
    start.addEventListener('click', event => {
      if (presentedDay !== currentDay() && invitation.day !== 'today') {
        event.stopPropagation();
        present();
        detail.setAttribute('role', 'status');
      }
    });
  }

  for (const id of ['lobby', 'hud', 'result']) {
    const section = doc.getElementById('daily-waterway-' + id);
    if (!section) continue;
    const panel = doc.createElement('div');
    panel.className = 'waterway-invitation';
    const comparison = doc.createElement('span');
    comparison.className = 'waterway-comparison';
    comparison.setAttribute('aria-live', 'polite');
    const button = doc.createElement('button');
    button.id = 'daily-waterway-share' + (id === 'lobby' ? '' : '-' + id);
    button.className = 'waterway-share-button';
    button.type = 'button';
    button.textContent = '코스 공유';
    const message = doc.createElement('span');
    message.setAttribute('role', 'status');
    const manual = doc.createElement('textarea');
    manual.readOnly = true;
    manual.hidden = true;
    manual.rows = 2;
    manual.setAttribute('aria-label', '직접 복사할 코스 초대장');
    panel.append(comparison, button, message, manual);
    section.append(panel);
    let lastView;
    function refresh() {
      const { day, stage, ticks } = section.dataset;
      const today = currentDay();
      const view = [day, stage, ticks, today].join('/');
      if (lastView === view) return;
      lastView = view;
      message.textContent = '';
      manual.hidden = true;
      manual.value = '';
      // Compare with the displayed course, not the day the page was opened.
      const target = invitation?.day === day ? readWaterwayInvite(href, day)?.pace : null;
      const finished = stage === 'complete' && id !== 'lobby';
      comparison.textContent = target ? finished
        ? paceMessage(Number(ticks), target) : '초대 기록 ' + waterwaySeconds(target) : '';
      button.hidden = id !== 'lobby' && !finished;
      button.textContent = finished || (id === 'lobby' && stage === 'complete') ? '내 기록으로 초대' : '코스 공유';
      if (finished && day !== today) button.textContent = '지난 기록과 오늘 코스 공유';
    }
    const changes = new MutationObserver(refresh);
    changes.observe(section, { attributes:true, attributeFilter:['data-day', 'data-stage', 'data-ticks'] });
    if (calendar && section !== calendar) changes.observe(calendar, { attributes:true, attributeFilter:['data-day'] });
    refresh();
    button.addEventListener('click', async () => {
      refresh();
      const today = currentDay();
      const day = id === 'lobby' ? today : section.dataset.day;
      if (!validDay(day)) return;
      const ticks = id === 'lobby' ? challenge.best(day) : Number(section.dataset.ticks);
      const {url, text} = waterwayShareCard(shareHref, day, ticks, today);
      const before = lastView;
      button.disabled = true;
      try {
        const outcome = await shareCourse(doc.defaultView, url, text);
        if (lastView !== before) return;
        message.textContent = outcome || '아래의 초대장을 직접 복사하세요.';
        manual.hidden = outcome !== null;
        if (outcome === null) { manual.value = text + '\n' + url; manual.focus(); manual.select(); }
      } finally { button.disabled = false; }
    });
  }
}
