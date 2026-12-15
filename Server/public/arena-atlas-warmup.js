const IDLE_BUDGET_MS = 28;
const MAX_IDLE_ATTEMPTS = 10;

// Submit a representative crop on a tiny scratch surface. Keep the real
// artwork and atlas intact, and never await this optional pre-match work.
export function scheduleThemeAtlasWarmup(atlas,{
  schedule = globalThis.requestIdleCallback?.bind(globalThis),
  cancel = globalThis.cancelIdleCallback?.bind(globalThis),
  mayWarm = () => true,
  makeSurface = typeof OffscreenCanvas === 'function' ? (w,h)=>new OffscreenCanvas(w,h) : null
} = {}) {
  if (!schedule || !makeSurface) return ()=>{};
  let handle = null, stopped = false, attempts = 0;
  function warm(deadline) {
    handle = null;
    if (stopped || !mayWarm()) return;
    if (!(deadline.timeRemaining() >= IDLE_BUDGET_MS)) {
      if (++attempts < MAX_IDLE_ATTEMPTS) handle = schedule(warm);
      return;
    }
    try {
      const surface = makeSurface(120,120);
      const context = surface.getContext('2d');
      if (!context || !surface.transferToImageBitmap) return;
      context.drawImage(atlas,2,2,64,64,0,0,120,120);
      surface.transferToImageBitmap().close();
    } catch {
      // An unavailable backend does not affect first-use rendering.
    }
  }
  handle = schedule(warm);
  return () => {
    stopped = true;
    if (handle !== null) cancel?.(handle);
    handle = null;
  };
}
