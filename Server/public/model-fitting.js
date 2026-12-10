// The fitting room loads its WebGL renderer on the first explicit inspection.
export function openModelFitting(doc, character, skin) {
  if (doc.querySelector('#model-fitting')) return;
  const dialog = doc.createElement('dialog');
  dialog.id = 'model-fitting';
  dialog.setAttribute('aria-labelledby', 'model-fitting-name');
  dialog.innerHTML = '<header><h2 id="model-fitting-name"></h2><button type="button" autofocus>닫기</button></header><p role="status">모델을 불러오는 중…</p>';
  dialog.querySelector('h2').textContent = character.label + ' · ' + skin.label;
  const status = dialog.querySelector('[role="status"]');
  doc.body.append(dialog);
  const close = dialog.querySelector('button');
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  dialog.showModal();
  import('/vendor/model-viewer.js').then(() => {
    if (!dialog.open) return;
    const viewer = doc.createElement('model-viewer');
    viewer.setAttribute('camera-controls', '');
    viewer.setAttribute('touch-action', 'none');
    viewer.setAttribute('interaction-prompt', 'none');
    viewer.setAttribute('camera-orbit', '8deg 78deg auto');
    viewer.setAttribute('alt', character.label + '의 ' + skin.label + ' 3D 모델');
    viewer.addEventListener('load', () => { status.textContent = '드래그 또는 방향키로 회전'; }, { once: true });
    viewer.addEventListener('error', () => { status.textContent = '이 기기에서 3D 모델을 열 수 없어요. 닫으면 착용 모습을 볼 수 있어요.'; }, { once: true });
    viewer.src = '/assets/characters/models/' + skin.id + '/' + character.id + '.glb';
    dialog.insertBefore(viewer, status);
  }).catch(() => { status.textContent = '3D 뷰어를 불러오지 못했어요. 창을 닫고 다시 시도해 주세요.'; });
}
