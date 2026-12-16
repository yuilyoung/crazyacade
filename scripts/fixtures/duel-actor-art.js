// Observe the real battle canvas on both clients, including a hit that can end before
// the test runner returns to the other browser. WebSocket data and drawing are untouched.
async (arena, state) => {
  const pixels = document.createElement('canvas');
  pixels.width = pixels.height = 112;
  const mask = pixels.getContext('2d', {willReadFrequently: true});
  const signatures = new WeakMap();
  function signature(source) {
    if (!signatures.has(source)) {
      mask.clearRect(0, 0, 112, 112);
      mask.drawImage(source, 0, 0, 112, 112, 0, 0, 32, 32);
      signatures.set(source, pixels.toDataURL());
    }
    return signatures.get(source);
  }
  function silhouetteCenter(source, args) {
    mask.clearRect(0, 0, 112, 112);
    mask.drawImage(source, ...args.slice(0, 4), 0, 0, 112, 112);
    const alpha = mask.getImageData(0, 0, 112, 112).data;
    let left = 112, right = -1;
    for (let i = 3; i < alpha.length; i += 4) {
      if (alpha[i] < 120) continue;
      const x = ((i - 3) / 4) % 112;
      left = Math.min(left, x);
      right = Math.max(right, x);
    }
    return args[4] + (left + right + 1) / 224 * args[6];
  }
  const art = new Map(), expected = {};
  for (const {x, y, characterId, skinId} of state.players) {
    const image = new Image();
    image.src = '/assets/characters/' + (skinId === 'classic' ? '' : skinId + '/') + characterId + '.webp';
    await image.decode();
    const name = characterId + '/' + skinId;
    art.set(signature(image), name);
    if (typeof createImageBitmap === 'function') {
      // The two decoders can round translucent pixels differently.
      const blob = await (await fetch(image.src)).blob();
      const bitmap = await createImageBitmap(blob).catch(() => null);
      if (bitmap) {
        art.set(signature(bitmap), name);
        bitmap.close();
      }
    }
    expected[[x, y]] = name;
  }
  const ctx = arena.getContext('2d'), draw = ctx.drawImage;
  const victim = document.querySelector('#roster [data-player-id="' + state.victim + '"]');
  const viewport = arena.closest('.arena-wrap');
  const resetTransform = ctx.setTransform;
  const report = {}, done = {};
  let frame, phase;
  const completed = new Set();
  // The renderer starts every frame with its backing-buffer transform. Keep the
  // two sprite samples in the same frame, including when one is still moving.
  ctx.setTransform = function(...args) {
    resetTransform.apply(this, args);
    phase = victim.dataset.trapped === 'true' ? 'hit' : 'rest';
    frame = {expected, actual: {}, positions: {}};
  };
  for (const phase of ['rest', 'hit']) {
    report[phase] = new Promise(resolve => { done[phase] = resolve; });
  }
  ctx.drawImage = function(source, ...args) {
    draw.call(this, source, ...args);
    if (!frame || completed.has(phase) || args.length !== 8 || args[2] !== 112 || args[3] !== 112) return;
    const sample = frame, m = this.getTransform();
    const drawX = m.e * state.arena.width / arena.width;
    const drawY = m.f * state.arena.height / arena.height;
    const x = Math.floor(drawX);
    const y = state.arena.height - 1 - Math.floor(drawY);
    // Entering the authoritative tile does not finish the movement interpolation.
    // Gate only the baseline; the first impact draw must never wait for centering.
    if (phase === 'rest' && Math.abs(drawX - x - .5) > .001) return;
    const cell = [x, y].join(',');
    if (Object.hasOwn(sample.actual, cell)) return;
    const board = arena.getBoundingClientRect();
    sample.boardX = board.x;
    sample.viewportX = viewport.getBoundingClientRect().x;
    sample.actual[cell] = art.get(signature(source)) ?? 'unrecognized atlas';
    sample.positions[cell] = board.x + (m.e + m.a * silhouetteCenter(source, args)) * board.width / arena.width;
    if (Object.keys(sample.actual).length === state.players.length) {
      completed.add(phase);
      done[phase](sample);
      if (phase === 'hit') {
        delete ctx.drawImage;
        delete ctx.setTransform;
      }
    }
  };
  return report;
}
