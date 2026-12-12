import { resolveArena } from './arena-geometry.js';

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const PORTRAIT_COLUMNS = 9;
// The follow viewport has a one-pixel border on each side.
const FRAME_INSET = 2;

export function portraitProjection(arena, width, availableHeight, pose) {
  const tile = width / PORTRAIT_COLUMNS;
  const rows = clamp(Math.floor(availableHeight / tile), 1, arena.height);
  // A player at rest is on an integer cell. Preserve fractions during movement
  // so that the camera pans with the sprite between those aligned views.
  const column = clamp(pose.x - Math.floor(PORTRAIT_COLUMNS / 2), 0, arena.width - PORTRAIT_COLUMNS);
  const row = clamp(arena.height - 1 - pose.y - Math.floor(rows / 2), 0, arena.height - rows);
  return {
    mapWidth: arena.width * tile, mapHeight: arena.height * tile,
    x: -column * tile, y: -row * tile, frameHeight: rows * tile
  };
}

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
export function createBattleCamera(world, win = window) {
  const viewport = world.parentElement;
  const slot = viewport.parentElement;
  const touch = win.matchMedia?.('(pointer: coarse), (any-pointer: coarse) and (max-width: 860px)');
  const portrait = win.matchMedia?.('(orientation: portrait)');
  let touchScreen = Boolean(touch?.matches);
  let width = 0, height = 0, arena, pose, last, matchId;
  let slotWidth = 0, slotHeight = 0;

  function paint() {
    if (!pose) return;
    let next;
    if (portrait?.matches) {
      if (slotWidth <= FRAME_INSET || slotHeight <= FRAME_INSET) return;
      next = portraitProjection(arena, slotWidth - FRAME_INSET, slotHeight - FRAME_INSET, pose);
    } else {
      if (width <= 0 || height <= 0) return;
      next = followProjection(arena, width, height, pose, win.devicePixelRatio);
    }
    if (last?.frameHeight !== next.frameHeight) {
      if (next.frameHeight === undefined) viewport.style.removeProperty('--camera-portrait-height');
      else viewport.style.setProperty('--camera-portrait-height', next.frameHeight + 'px');
    }
    for (const [key, property] of properties) {
      if (last?.[key] !== next[key]) world.style.setProperty(property, next[key] + 'px');
    }
    last = next;
  }
  function measure() {
    width = viewport.clientWidth;
    height = viewport.clientHeight;
    slotWidth = slot.clientWidth;
    slotHeight = slot.clientHeight;
    paint();
  }
  const observer = win.ResizeObserver && new win.ResizeObserver(entries => {
    for (const {target, contentRect} of entries) {
      if (target === slot) {
        slotWidth = contentRect.width;
        slotHeight = contentRect.height;
      } else {
        width = contentRect.width;
        height = contentRect.height;
      }
    }
    paint();
  });
  if (observer) {
    observer.observe(slot);
    observer.observe(viewport);
  } else win.addEventListener('resize', measure);

  function reset() {
    if (!pose) return;
    pose = null;
    last = null;
    delete viewport.dataset.camera;
    viewport.style.removeProperty('--camera-portrait-height');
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
      const hasSize = portrait?.matches
        ? slotWidth > FRAME_INSET && slotHeight > FRAME_INSET
        : width > 0 && height > 0;
      // A newly shown battle can draw before ResizeObserver's first delivery.
      // Read that first projection once, then follow the observed dimensions.
      if (entering && (!observer || !hasSize)) measure();
      else paint();
      if (!last) return;
      // World-cell edges of the exact projection used for this frame.
      const tile = last.mapWidth / arena.width;
      const visibleWidth = last.frameHeight === undefined ? width : slotWidth - FRAME_INSET;
      const visibleHeight = last.frameHeight ?? height;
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
