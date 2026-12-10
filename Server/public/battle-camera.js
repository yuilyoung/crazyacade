import { resolveArena } from './arena-geometry.js';

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

/** Size the complete canvas and locate the visible rectangle in CSS pixels.
 * Game Y starts at the bottom. Round to physical pixels to keep the terrain
 * and character markers stable throughout a fractional predicted step.
 */
export function followProjection(arena, width, height, pose, density = 1) {
  const dpr = Number.isFinite(density) && density > 0 ? density : 1;
  const target = width < height ? width / 10.75 : height / 9.75;
  const tile = Math.ceil(Math.max(target, width / arena.width, height / arena.height) * dpr) / dpr;
  const mapWidth = arena.width * tile, mapHeight = arena.height * tile;
  function offset(center, viewport, map) {
    const centered = Math.round((viewport / 2 - center * tile) * dpr) / dpr;
    return clamp(centered, viewport - map, 0);
  }
  return {
    mapWidth, mapHeight,
    x: offset(pose.x + 0.5, width, mapWidth),
    y: offset(arena.height - pose.y - 0.5, height, mapHeight)
  };
}

const properties = Object.entries({
  mapWidth: '--camera-map-width', mapHeight: '--camera-map-height',
  x: '--camera-x', y: '--camera-y'
});

/** Move only the painted world. Captions and dialogs remain inside the viewport. */
export function createBattleCamera(canvas, win = window) {
  const viewport = canvas.parentElement;
  const touch = win.matchMedia?.('(pointer: coarse), (any-pointer: coarse) and (max-width: 860px)');
  let touchScreen = Boolean(touch?.matches);
  let width = 0, height = 0, arena, pose, last;

  function paint() {
    if (!pose || width <= 0 || height <= 0) return;
    const next = followProjection(arena, width, height, pose, win.devicePixelRatio);
    for (const [key, property] of properties) {
      if (last?.[key] !== next[key]) canvas.style.setProperty(property, next[key] + 'px');
    }
    last = next;
  }
  function measure() {
    width = viewport.clientWidth;
    height = viewport.clientHeight;
    paint();
  }
  const observer = win.ResizeObserver && new win.ResizeObserver(([entry]) => {
    width = entry.contentRect.width;
    height = entry.contentRect.height;
    paint();
  });
  if (observer) observer.observe(viewport);
  else win.addEventListener('resize', measure);

  function reset() {
    if (!pose) return;
    pose = null;
    last = null;
    delete viewport.dataset.camera;
    for (const [, property] of properties) canvas.style.removeProperty(property);
  }
  function inputChanged(event) {
    touchScreen = event.matches;
    if (!touchScreen) reset();
  }
  touch?.addEventListener?.('change', inputChanged);
  return {
    update(snapshot, localPose, reducedMotion) {
      if (!touchScreen || reducedMotion || viewport.dataset.overview === 'true' ||
          snapshot?.phase !== 'playing' || snapshot.training || snapshot.dailyCourse ||
          !localPose?.player?.alive || !Number.isFinite(localPose.x) || !Number.isFinite(localPose.y)) {
        reset();
        return;
      }
      arena = resolveArena(snapshot);
      pose = localPose;
      if (viewport.dataset.camera !== 'follow') {
        viewport.dataset.camera = 'follow';
        if (!observer) measure();
      }
      paint();
    },
    reset,
    destroy() {
      reset();
      observer?.disconnect();
      touch?.removeEventListener?.('change', inputChanged);
      if (!observer) win.removeEventListener('resize', measure);
    }
  };
}
