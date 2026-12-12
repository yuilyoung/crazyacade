const installedKey = 'popPop:homeInstalled';
const guides = {
  ios: ['브라우저에서 공유 버튼을 누르세요. 보이지 않으면 더 보기(…)에서 공유를 선택하세요.', '공유 메뉴를 내려 ‘홈 화면에 추가’를 선택한 뒤 ‘추가’를 누르세요.'],
  android: ['브라우저 메뉴(⋮)를 여세요.', '‘앱 설치’ 또는 ‘홈 화면에 추가’를 선택하고 확인하세요.'],
  desktop: ['주소창의 설치 아이콘 또는 브라우저 메뉴를 여세요.', '‘Pop Pop Arena 설치’를 선택하고 확인하세요.'],
  iosExternal: ['현재 앱의 메뉴에서 Safari로 이 페이지를 여세요.', 'Safari의 공유 메뉴에서 ‘홈 화면에 추가’를 선택하고 ‘추가’를 누르세요.'],
  androidExternal: ['현재 앱의 메뉴에서 기본 브라우저로 이 페이지를 여세요.', '브라우저 메뉴에서 ‘앱 설치’ 또는 ‘홈 화면에 추가’를 선택하세요.']
};

function mobileGuide(navigator) {
  const ua = navigator.userAgent;
  const inApp = /\bwv\b|KAKAOTALK|NAVER\(inapp|FBAN|FBAV|Instagram|Line\//i.test(ua);
  if (/iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) {
    return inApp || !/Safari\//i.test(ua) ? 'iosExternal' : 'ios';
  }
  if (/Android/i.test(ua)) return inApp ? 'androidExternal' : 'android';
  return null;
}

/** The browser owns installation. Game networking and asset delivery keep their normal paths. */
export function mountHomeInstall(shell) {
  const doc = shell.ownerDocument;
  const win = doc.defaultView;
  const nav = win.navigator;
  const platform = mobileGuide(nav);
  const ios = platform === 'ios' || platform === 'iosExternal';
  const standalone = win.matchMedia('(display-mode: standalone), (display-mode: window-controls-overlay), (display-mode: minimal-ui)');
  const launchedAsApp = standalone.matches || nav.standalone === true;
  if ((platform || launchedAsApp) && win.isSecureContext && nav.serviceWorker) {
    // Some mobile browsers require a fetch handler for the native prompt.
    // Keep manual installation available even if registration is disabled.
    nav.serviceWorker.register('/home-worker.js').catch(() => {});
  }
  const events = new AbortController();
  const options = {signal: events.signal};
  let prompt = null;
  let offered = false;
  let accepted = false;
  let prompting = false;
  let installed = false;
  try { installed = win.localStorage.getItem(installedKey) === 'yes'; } catch { /* Storage may be restricted. */ }

  const button = doc.createElement('button');
  button.id = 'home-install';
  button.type = 'button';
  button.hidden = true;
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-label', ios ? '팝팝 아레나 홈 화면에 추가' : '팝팝 아레나 앱 설치');
  button.innerHTML = `<span class="install-tray" aria-hidden="true">↓</span>${ios ? '홈 화면 추가' : '앱 설치'}`;
  shell.querySelector('.shell-brand').after(button);

  const help = doc.createElement('dialog');
  help.id = 'home-install-help';
  help.setAttribute('aria-labelledby', 'home-install-title');
  help.innerHTML = `<div class="install-heading"><img src="/assets/app-icons/arena-192.png" width="58" height="58" loading="lazy" alt=""><div><span lang="en">POP POP ARENA</span><h2 id="home-install-title">${ios ? '홈 화면에 추가' : '앱 설치'}</h2></div></div>
    <ol><li></li><li></li></ol><button type="button" data-install-close>닫기</button>`;
  shell.append(help);
  const steps = guides[platform || 'desktop'];
  help.querySelectorAll('li').forEach((item, index) => { item.textContent = steps[index]; });

  function refresh() {
    button.hidden = !win.isSecureContext || launchedAsApp || standalone.matches || installed || accepted || !(platform || offered);
    button.disabled = prompting;
    if (button.hidden && help.open) help.close();
  }
  function remember(value) {
    installed = value;
    try {
      if (value) win.localStorage.setItem(installedKey, 'yes');
      else win.localStorage.removeItem(installedKey);
    } catch { /* The current window still remembers its state. */ }
  }
  function showHelp() {
    if (help.isConnected && !help.open && ['title', 'lobby'].includes(shell.dataset.screen)) help.showModal();
  }
  const sceneObserver = new MutationObserver(() => {
    if (help.open && !['title', 'lobby'].includes(shell.dataset.screen)) help.close();
  });
  sceneObserver.observe(shell, {attributes:true, attributeFilter:['data-screen']});
  win.addEventListener('beforeinstallprompt', event => {
    if (typeof event.prompt !== 'function') return;
    event.preventDefault();
    // A new offer can follow an uninstall or a dismissed prompt.
    remember(false);
    accepted = false;
    offered = true;
    prompt = event;
    refresh();
  }, options);
  win.addEventListener('appinstalled', () => {
    prompt = null;
    remember(true);
    refresh();
  }, options);
  win.addEventListener('storage', event => {
    if (event.key !== installedKey) return;
    installed = event.newValue === 'yes';
    refresh();
  }, options);
  standalone.addEventListener('change', refresh, options);
  if (typeof nav.getInstalledRelatedApps === 'function' && win.isSecureContext) {
    nav.getInstalledRelatedApps().then(apps => {
      // Only the related web app declared in our manifest represents this installation.
      if (!offered && !events.signal.aborted && apps.some(app => app.platform === 'webapp' &&
        (app.url === new URL('/manifest.webmanifest', doc.baseURI).href || app.id === new URL('/', doc.baseURI).href))) {
        remember(true);
        refresh();
      }
    }).catch(() => { /* Support and permissions vary by browser. */ });
  }
  button.addEventListener('click', async () => {
    if (button.hidden || prompting) return;
    if (!prompt) { showHelp(); return; }
    const current = prompt;
    prompt = null;
    prompting = true;
    refresh();
    try {
      // prompt() must run in the original click handler while user activation is current.
      const choice = await current.prompt() ?? await current.userChoice;
      accepted = choice?.outcome === 'accepted';
    } catch {
      if (!installed) showHelp();
    } finally {
      prompting = false;
      refresh();
    }
  }, options);
  help.querySelector('[data-install-close]').addEventListener('click', () => help.close(), options);
  help.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    help.close();
  }, options);
  help.addEventListener('close', () => {
    if (button.getClientRects().length) button.focus({preventScroll:true});
  }, options);
  refresh();
  return {destroy() { sceneObserver.disconnect(); events.abort(); button.remove(); help.remove(); }};
}
