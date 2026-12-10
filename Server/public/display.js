import { resolveArena } from './arena-geometry.js';
export const LOGICAL_WIDTH = 780;
export const LOGICAL_HEIGHT = 660;
const TILE = 60;
const AUTO_PIXEL_BUDGET = 3_000_000;

// Canvas backing pixels are deliberately unrelated to world/cell coordinates.
export function createDisplay({ canvas, battle = canvas, fullscreenTarget = battle, onChange = () => {}, window: windowRef = globalThis.window, document: documentRef = globalThis.document } = {}) {
  let quality = 'auto', pixelRatio = 1, focused = false, arena = resolveArena(), measuredWidth = 0;
  let frameSession = null, lastFrame = null, elapsed = 0, frames = 0, slowFrames = 0;
  let limitDensity = false;
  function clearSamples() { elapsed = frames = slowFrames = 0; lastFrame = null; }
  function snapshot() {
    return { width: arena.width * TILE, height: arena.height * TILE, pixelRatio, bufferWidth: canvas.width, bufferHeight: canvas.height, quality, focused };
  }
  function changed() { const value = snapshot(); onChange(value); return value; }
  function fitBuffer(cssWidth, dpr = windowRef?.devicePixelRatio) {
    if (cssWidth > 0) measuredWidth = cssWidth;
    let tilePixels = quality === 'high' ? TILE * 2 : TILE;
    if (quality === 'auto' && cssWidth > 0) {
      const density = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
      // Under sustained load, retain a backing pixel per CSS pixel on large
      // boards and drop only the extra sampling used for dense displays.
      const renderDensity = limitDensity ? Math.min(1, density) : density;
      const needed = Math.ceil(cssWidth * renderDensity / arena.width);
      // One integer scale per tile keeps both axes aligned. Bound both retained
      // surfaces (terrain and live board) on dense screens with large maps.
      const budget = Math.floor(Math.sqrt(AUTO_PIXEL_BUDGET / (arena.width * arena.height)));
      tilePixels = Math.max(TILE, Math.min(needed, TILE * 2, budget));
    }
    pixelRatio = tilePixels / TILE;
    const width = arena.width * tilePixels, height = arena.height * tilePixels;
    // Assigning width/height clears the drawing state, so avoid it on unchanged resizes.
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
  }
  function resize(options = {}) {
    if (Object.hasOwn(options, 'arena')) arena = resolveArena(options.arena);
    if (Object.hasOwn(options, 'quality')) {
      const next = ['auto', 'low', 'high'].includes(options.quality) ? options.quality : 'auto';
      if (next !== quality) { limitDensity = false; clearSamples(); }
      quality = next;
    }
    const logicalWidth = arena.width * TILE, logicalHeight = arena.height * TILE;
    if (canvas.style) canvas.style.aspectRatio = `${logicalWidth} / ${logicalHeight}`;
    battle?.style?.setProperty?.('--arena-ratio', `${arena.width} / ${arena.height}`);
    battle?.style?.setProperty?.('--arena-width', String(arena.width));
    battle?.style?.setProperty?.('--arena-height', String(arena.height));
    fitBuffer(canvas.clientWidth, options.devicePixelRatio);
    return changed();
  }
  function focus(enabled = !focused) {
    focused = Boolean(enabled);
    battle?.classList?.toggle('focus-mode', focused);
    documentRef?.body?.classList?.toggle('arena-focus', focused);
    return changed();
  }
  let layoutFrame = null;
  function cancelLayoutFrame() {
    if (layoutFrame !== null) windowRef?.cancelAnimationFrame?.(layoutFrame);
    layoutFrame = null;
  }
  function preservePartyGoal() {
    layoutFrame = null;
    if (canvas.dataset?.phase !== 'playing' || documentRef?.fullscreenElement || documentRef?.querySelector?.('dialog[open]')) return;
    const goal = battle?.querySelector?.('#partyGoalAnnouncement'), rect = goal?.getBoundingClientRect();
    // Leave deliberate lower-panel scrolling alone. Only retain an announcement
    // that remains visible but became clipped at the top during the resize.
    if (!rect?.width || rect.top >= 0 || rect.bottom <= 0) return;
    const delta = Math.floor(rect.top), height = windowRef?.innerHeight;
    const essentials = [canvas, ...(battle?.querySelectorAll?.('[data-action]') || [])];
    const fits = essentials.every(element => {
      const bounds = element.getBoundingClientRect();
      return !bounds.width || !bounds.height || bounds.top - delta >= 0 && bounds.bottom - delta <= height;
    });
    if (fits) windowRef?.scrollBy?.({top:delta,left:0,behavior:'instant'});
  }
  const onResize = () => {
    resize(); cancelLayoutFrame();
    // Browser focus/scroll anchoring can finish after responsive styles change.
    if (windowRef?.requestAnimationFrame) layoutFrame = windowRef.requestAnimationFrame(() => {
      layoutFrame = windowRef.requestAnimationFrame(preservePartyGoal);
    });
  };
  const onFullscreenChange = () => {
    focus(Boolean(documentRef?.fullscreenElement));
    resize();
  };
  windowRef?.addEventListener?.('resize', onResize);
  documentRef?.addEventListener?.('fullscreenchange', onFullscreenChange);
  // Opening the battle scene or resizing its HUD can reveal/resize the canvas
  // without a window resize. The box has an explicit CSS size and aspect ratio.
  const boxObserver = windowRef?.ResizeObserver && new windowRef.ResizeObserver(([entry]) => {
    if (entry.contentRect.width > 0) fitBuffer(entry.contentRect.width);
  });
  boxObserver?.observe(canvas);
  resize();
  return {
    resize,
    observeFrame(timestamp, session) {
      if (frameSession !== session) {
        frameSession = session;
        clearSamples();
        if (limitDensity) { limitDensity = false; fitBuffer(measuredWidth); }
      }
      if (quality !== 'auto' || !session || limitDensity || pixelRatio <= 1 || documentRef?.hidden) {
        clearSamples();
        return;
      }
      const gap = timestamp - (lastFrame ?? timestamp);
      lastFrame = timestamp;
      if (gap <= 0 || gap > 500) { elapsed = frames = slowFrames = 0; return; }
      elapsed += gap;
      frames++;
      if (gap > 28) slowFrames++;
      if (elapsed < 600) return;
      // Reduce backing pixels once per match only after sustained missed frames.
      // The CSS projection, art, controls and 60-pixel world tiles stay identical.
      if (slowFrames >= 4 && slowFrames * 3 >= frames && elapsed / frames >= 25) {
        limitDensity = true;
        fitBuffer(measuredWidth);
      }
      elapsed = frames = slowFrames = 0;
    },
    get cssWidth() { return boxObserver ? measuredWidth : null; },
    renderTransform(context = canvas.getContext?.('2d')) {
      context?.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      return snapshot();
    },
    focus,
    async fullscreen() {
      if (documentRef?.fullscreenElement && documentRef.exitFullscreen) {
        try { await documentRef.exitFullscreen(); focus(false); return true; }
        catch { focus(true); return false; }
      }
      const wasFocused = focused;
      const target = typeof fullscreenTarget?.requestFullscreen === 'function' ? fullscreenTarget : canvas;
      if (typeof target?.requestFullscreen === 'function') {
        try {
          await target.requestFullscreen();
          focus(true);
          return true;
        } catch { /* Use the in-page focus toggle when native fullscreen is denied. */ }
      }
      focus(!wasFocused);
      return false;
    },
    destroy() { boxObserver?.disconnect(); cancelLayoutFrame(); windowRef?.removeEventListener?.('resize', onResize); documentRef?.removeEventListener?.('fullscreenchange', onFullscreenChange); }
  };
}
