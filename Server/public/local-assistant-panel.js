// One-match invitation UI. The code never goes into a link or browser storage.
export function createLocalAssistantPanel({ document, origin, send, releaseControls, copy, setStatus }) {
  const launcher = document.getElementById('local-assistant-launch');
  const prep = document.getElementById('assistant-ready-controls');
  const prepLauncher = document.getElementById('local-assistant-prep-launch');
  const fallback = document.getElementById('assistant-prep-fallback');
  const ready = document.getElementById('assistant-prep-ready');
  const start = document.getElementById('assistant-prep-start');
  const dialog = document.getElementById('local-assistant-dialog');
  const info = dialog.querySelector('p');
  const codeField = document.getElementById('local-assistant-code');
  const copyButton = document.getElementById('local-assistant-copy');
  const issue = document.getElementById('local-assistant-issue');
  const revoke = document.getElementById('local-assistant-revoke');
  const close = document.getElementById('local-assistant-close');
  let state, preparation, value = '', timer, requesting = false;

  function clearCode() {
    clearTimeout(timer); value = ''; codeField.value = '';
  }

  function render() {
    launcher.hidden = !state || Boolean(preparation);
    prep.hidden = !preparation;
    fallback.hidden = !preparation || state === 'bot';
    ready.disabled = !preparation;
    const ownerReady = Boolean(preparation?.ownerReady);
    const readyLabel = ownerReady ? '준비 취소' : '준비';
    if (ready.textContent !== readyLabel) ready.textContent = readyLabel;
    if (ready.getAttribute('aria-pressed') !== String(ownerReady)) ready.setAttribute('aria-pressed', String(ownerReady));
    start.disabled = !preparation?.canStart;
    if (!state && dialog.open) dialog.close();
    const manual = state === 'manual', connected = manual || state === 'connected', pending = state === 'pending';
    const label = manual ? '비서 조종 중 · 설정' : connected ? '비서 연결됨 · 설정' : pending ? '비서 초대 대기' : state === 'expired' ? '다시 초대하기' : '비서 초대 (로컬)';
    if (launcher.textContent !== label) launcher.textContent = label;
    if (prepLauncher.textContent !== label) prepLauncher.textContent = label;
    if (!dialog.open) return;
    const note = manual ? '비서가 아군 캐릭터에 입력을 보냈어요.' : connected ? (preparation
      ? '비서가 연결됐어요. 준비를 누른 뒤, 경기 시작을 누르세요.'
      : '비서가 단독 조종 중이에요. 비서가 입력하지 않으면 캐릭터는 대기해요.')
      : value ? '초대할 비서에게만 복사해서 보내세요. 같은 PC에서 90초 동안 한 번 쓸 수 있어요.'
      : state === 'expired' ? '코드가 만료됐거나 연결이 끊겼어요. 다시 초대하거나 내장 봇으로 되돌릴 수 있어요.'
      : '같은 PC에서 실행 중인 비서에게만 이번 비랭크 경기의 아군 조종권을 초대할 수 있어요.';
    if (info.textContent !== note) info.textContent = note;
    codeField.hidden = !value; copyButton.hidden = !value;
    revoke.hidden = !connected && !pending && state !== 'expired' && !value;
    issue.hidden = connected;
    issue.disabled = requesting;
    const issueLabel = value ? '새 코드 만들기' : '비서 초대 코드 만들기';
    if (issue.textContent !== issueLabel) issue.textContent = issueLabel;
  }

  function open() {
    if (!state || dialog.open) return;
    releaseControls(); dialog.showModal(); render();
    if (!value && (state === 'bot' || state === 'expired')) issue.click();
  }
  launcher.addEventListener('click', open);
  prepLauncher.addEventListener('click', open);
  ready.addEventListener('click', () => {
    if (preparation) send({type:'assistant_ready',ready:!preparation.ownerReady});
  });
  start.addEventListener('click', () => {
    if (preparation?.canStart) send({type:'assistant_start'});
  });
  close.addEventListener('click', () => dialog.close());
  issue.addEventListener('click', () => {
    if (!state || ['connected','manual'].includes(state) || requesting) return;
    if (!send({type:'assistant_invite'})) { setStatus('연결이 끊겨서 코드를 만들 수 없어요.', true); return; }
    requesting = true;
    clearCode(); render();
    timer = setTimeout(() => { requesting = false; render(); }, 5000);
  });
  function revokeInvite() {
    if (!send({type:'assistant_revoke'})) { setStatus('연결을 확인해 주세요.', true); return; }
    requesting = false; clearCode(); render(); if (dialog.open) dialog.close();
  }
  revoke.addEventListener('click', revokeInvite);
  fallback.addEventListener('click', revokeInvite);
  copyButton.addEventListener('click', async () => {
    if (!value) return;
    try { await copy(value); copyButton.textContent = '초대 정보 복사됨'; }
    catch { codeField.focus(); codeField.select(); copyButton.textContent = '선택된 초대 정보를 복사하세요'; }
  });
  return {
    get open() { return dialog.open; },
    update(snapshot) {
      const control = snapshot?.assistantControl;
      const local = /^http:\/\/127\.0\.0\.1:[0-9]+$/.test(origin);
      const nextPrep = local && snapshot?.phase === 'waiting' ? snapshot.assistantReady : null;
      const next = local && (nextPrep || snapshot?.phase === 'playing') &&
        ['bot','pending','expired','connected','manual'].includes(control) ? control : null;
      const changed = state !== next;
      if (!changed && Boolean(preparation) === Boolean(nextPrep) && preparation?.canStart === nextPrep?.canStart && preparation?.ownerReady === nextPrep?.ownerReady) return;
      const wasPreparing = preparation;
      preparation = nextPrep;
      state = next;
      if (changed && (!state || ['bot','expired','connected','manual'].includes(state))) { requesting = false; clearCode(); }
      if (dialog.open && (wasPreparing && !preparation || preparation && changed && state === 'connected')) dialog.close();
      render();
    },
    receive(message) {
      if (!state) return;
      requesting = false; clearCode();
      const remaining = message.expiresAt - Date.now();
      if (message.status === 'issued' && /^[A-Za-z0-9_-]{43}$/.test(message.code) &&
          Number.isFinite(remaining) && remaining > 0 && remaining <= 100000) {
        value = 'Pop Pop Arena 비공개 비서 초대\n주소: ' + origin + '\n일회용 코드: ' + message.code;
        codeField.value = value; copyButton.textContent = '초대 정보 복사';
        timer = setTimeout(() => { clearCode(); render(); }, remaining);
      } else if (message.status !== 'connected') setStatus('지금은 비서 초대를 할 수 없어요.', true);
      render();
    }
  };
}
