import { resolveArena } from './arena-geometry.js';

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const PORTRAIT_COLUMNS = 9;
// The follow viewport has a one-pixel border on each side.
const FRAME_INSET = 2;

// Keep both frame edges on cell boundaries at rest. Between cells the
// camera follows the fractional pose, never snapping the player to a tile.
function cellFrame(arena, pose, columns, tile, height, dpr) {
  const rows = clamp(Math.floor(height / tile + 1e-8), 1, arena.height);
  const column = clamp(pose.x - Math.floor(columns / 2), 0, arena.width - columns);
  const row = clamp(arena.height - 1 - pose.y - Math.floor(rows / 2), 0, arena.height - rows);
  const offset = cell => dpr ? Math.round(-cell * tile * dpr) / dpr || 0 : -cell * tile;
  return {
    mapWidth: arena.width * tile, mapHeight: arena.height * tile,
    x: offset(column), y: offset(row), frameWidth: columns * tile, frameHeight: rows * tile
  };
}

export function portraitProjection(arena, width, availableHeight, pose) {
  return cellFrame(arena, pose, PORTRAIT_COLUMNS, width / PORTRAIT_COLUMNS, availableHeight);
}

export function followProjection(arena, width, height, pose, density = 1) {
  const dpr = Number.isFinite(density) && density > 0 ? density : 1;
  // Aim for ten rows. When only one column would be missing, fit both
  // spawn lanes instead. Keep at least nine rows on ultrawide screens.
  const target = Math.max(1, Math.round(10 * width / height));
  const columns = target >= arena.width - 1 ? arena.width : target;
  const maxTile = Math.min(width / columns, height / 9);
  const tile = Math.floor(maxTile * dpr) / dpr || maxTile;
  return cellFrame(arena, pose, columns, tile, height, dpr);
}

const properties = Object.entries({
  mapWidth: '--camera-map-width', mapHeight: '--camera-map-height',
  x: '--camera-x', y: '--camera-y'
});

/** Move only the painted world. Captions and dialogs remain inside the viewport. */
export function createBattleCamera(world, win = window) {
  const viewport = world.parentElement;
  const slot = viewport.parentElement;
  const touch = win.matchMedia?.('(pointer: coarse), (any-pointer: coarse) and (max-width: 860px)');
  const portrait = win.matchMedia?.('(orientation: portrait)');
  let touchScreen = Boolean(touch?.matches);
  let arena, pose, last, matchId;
  let slotWidth = 0, slotHeight = 0;

  function paint() {
    if (!pose || slotWidth <= FRAME_INSET || slotHeight <= FRAME_INSET) return;
    const project = portrait?.matches ? portraitProjection : followProjection;
    const next = project(arena, slotWidth - FRAME_INSET, slotHeight - FRAME_INSET, pose, win.devicePixelRatio);
    if (last?.frameWidth !== next.frameWidth) viewport.style.setProperty('--camera-frame-width', next.frameWidth + 'px');
    if (last?.frameHeight !== next.frameHeight) viewport.style.setProperty('--camera-frame-height', next.frameHeight + 'px');
    for (const [key, property] of properties) {
      if (last?.[key] !== next[key]) world.style.setProperty(property, next[key] + 'px');
    }
    last = next;
  }
  function measure() {
    slotWidth = slot.clientWidth;
    slotHeight = slot.clientHeight;
    paint();
  }
  // The slot is independent of our own frame size. Observing the cropped
  // viewport instead would shrink the next projection after each resize.
  const observer = win.ResizeObserver && new win.ResizeObserver(([entry]) => {
    slotWidth = entry.contentRect.width;
    slotHeight = entry.contentRect.height;
    paint();
  });
  if (observer) observer.observe(slot);
  else win.addEventListener('resize', measure);

  function reset() {
    if (!pose) return;
    pose = null;
    last = null;
    delete viewport.dataset.camera;
    viewport.style.removeProperty('--camera-frame-width');
    viewport.style.removeProperty('--camera-frame-height');
    for (const [, property] of properties) world.style.removeProperty(property);
  }
  function inputChanged(event) {
    touchScreen = event.matches;
    if (!touchScreen) reset();
  }
  touch?.addEventListener?.('change', inputChanged);
  return {
    update(snapshot, localPose, reducedMotion) {
      // The local sprite remains on screen during its defeat animation. Hold its
      // last framing until that sprite fades, then let the spectator layout fit the board.
      const finishingDefeat = last && matchId === snapshot?.matchId && localPose?.player?.alive === false &&
        pose?.player?.id === localPose.player.id && localPose.death != null && localPose.alpha > 0;
      if (!touchScreen || reducedMotion || viewport.dataset.overview === 'true' ||
          snapshot?.phase !== 'playing' || snapshot.training || snapshot.dailyCourse ||
          (!localPose?.player?.alive && !finishingDefeat) || !Number.isFinite(localPose.x) || !Number.isFinite(localPose.y)) {
        reset();
        return;
      }
      if (!finishingDefeat) {
        arena = resolveArena(snapshot);
        matchId = snapshot.matchId;
        pose = localPose;
      }
      const entering = viewport.dataset.camera !== 'follow';
      if (entering) viewport.dataset.camera = 'follow';
      const hasSize = slotWidth > FRAME_INSET && slotHeight > FRAME_INSET;
      // A newly shown battle can draw before ResizeObserver's first delivery.
      // Read that first projection once, then follow the observed dimensions.
      if (entering && (!observer || !hasSize)) measure();
      else paint();
      if (!last) return;
      // World-cell edges of the exact projection used for this frame.
      const tile = last.mapWidth / arena.width;
      const visibleWidth = last.frameWidth;
      const visibleHeight = last.frameHeight;
      return {
        left: -last.x / tile, right: (visibleWidth - last.x) / tile,
        bottom: arena.height - (visibleHeight - last.y) / tile, top: arena.height + last.y / tile
      };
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
