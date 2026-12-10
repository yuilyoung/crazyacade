const DIRECTIONS = [[-1, 0], [1, 0], [0, 1], [0, -1]];
const TAU = Math.PI * 2;
// The server publishes three 100 ms ticks of water. Drain before the last one expires.
const FRAME_MS = 26;
const LAST_FRAME = 11;
const SOURCE_SIZE = 96, GUTTER = 2, PITCH = SOURCE_SIZE + GUTTER * 2;
const MOTIF_SIZE = 96;
const MOTIF_COLUMNS = new Map(['star', 'duck', 'lantern', 'nautilus', 'saturn', 'camera', 'moon-jelly'].map((id, index) => [id, index]));

export const hasBurstMotif = id => MOTIF_COLUMNS.has(id);

export function motifAtlasReady(image) {
  return Boolean(image && image.complete !== false &&
    (image.naturalWidth ?? image.width) === MOTIF_COLUMNS.size * MOTIF_SIZE &&
    (image.naturalHeight ?? image.height) === 3 * MOTIF_SIZE);
}

function stampMotif(ctx, atlas, column, row, x, y, size) {
  ctx.drawImage(atlas, column * MOTIF_SIZE, row * MOTIF_SIZE, MOTIF_SIZE, MOTIF_SIZE,
    x - size / 2, y - size / 2, size, size);
}

// Each confirmed cell gets at most one transparent art stamp over the normal water.
// Row zero is the upright impact emblem; the other rows carry its horizontal or vertical trail.
function drawWaveMotif(ctx, atlas, wave, mask, x, y, level, highContrast) {
  if (!atlas) return;
  const column = MOTIF_COLUMNS.get(wave.orbSkinId);
  if (column === undefined) return;
  const compact = highContrast || level === 'minimal';
  const row = compact || wave.origin || !mask ? 0 : (mask & 3 ? 1 : 2);
  let size = compact ? 49 : 60;
  if (!compact && level === 'full') {
    const age = Number.isFinite(wave.ageMs) ? wave.ageMs : 0;
    // Unfurl, hold, then recede with the underlying jet. Never enlarge the cell.
    size -= age < 72 ? 12 * (1 - age / 72) : Math.min(18, Math.max(0, (age - 175) * .15));
  }
  stampMotif(ctx, atlas, column, row, x, y, size);
}

function stamp(ctx, atlas, column, frame, x, y) {
  ctx.drawImage(atlas, column * PITCH + GUTTER, frame * PITCH + GUTTER, SOURCE_SIZE, SOURCE_SIZE,
    x - 30, y - 30, 60, 60);
}

export function burstAtlasReady(image) {
  if (!image || image.complete === false) return false;
  return (image.naturalWidth ?? image.width) === 17 * PITCH &&
    (image.naturalHeight ?? image.height) === (LAST_FRAME + 1) * PITCH;
}

/** A disappearing orb has its own impact crown, including each confirmed orb in a chain. */
export function drawBurstCrown(ctx, atlas, progress, x, y, occupied = true) {
  // The last two frames contain only retreating droplets and a thin surface ring.
  const frame = Math.min(LAST_FRAME, Math.floor(progress * 15));
  stamp(ctx, atlas, 16, occupied ? frame : Math.max(10, frame), x, y);
}


/** A travelling whitecap crosses the already-visible jet during the pressure impulse. */
export function drawPressureFronts(ctx, effect, waves, x, y, motifAtlas, visible) {
  if (!Number.isFinite(effect.range) || !waves?.has(`${effect.x},${effect.y}`)) return;
  const age = effect.ageMs, maxRange = Math.min(7, effect.range);
  if (!Number.isFinite(age) || age < 10 || age > 86 + 22 * maxRange) return;
  const column = motifAtlas ? MOTIF_COLUMNS.get(effect.orbSkinId) : undefined;
  if (column !== undefined && waves.get(`${effect.x},${effect.y}`).orbSkinId !== effect.orbSkinId) return;
  for (const [dx, dy] of DIRECTIONS) {
    let reach = 0;
    while (reach < maxRange) {
      const next = waves.get(`${effect.x + (reach + 1) * dx},${effect.y + (reach + 1) * dy}`);
      if (!next || (column !== undefined && next.orbSkinId !== effect.orbSkinId)) break;
      reach++;
    }
    if (!reach) continue;
    const progress = age / (86 + reach * 22);
    if (progress >= 1) continue;
    const distance = (reach * 60 + (column === undefined ? 15 : 6)) * (1 - (1 - progress) ** 1.5);
    if (visible && !visible(effect.x + Math.round(distance / 60) * dx,
                            effect.y + Math.round(distance / 60) * dy)) continue;
    if (column !== undefined) {
      // The motif rides the impulse down its own stream in place of a vector whitecap.
      stampMotif(ctx, motifAtlas, column, 0, x + distance * dx, y - distance * dy, 43 - 10 * progress);
      continue;
    }
    const width = 9 + Math.sin(progress * Math.PI) * 8;
    ctx.save();
    ctx.translate(x + distance * dx, y - distance * dy);
    ctx.rotate(Math.atan2(-dy, dx));
    ctx.globalAlpha = Math.min(1, (1 - progress) * 4);
    ctx.beginPath();
    ctx.moveTo(-6, -width);
    ctx.quadraticCurveTo(6, -width * .47, 4, 0);
    ctx.quadraticCurveTo(6, width * .47, -6, width);
    ctx.quadraticCurveTo(0, width * .35, -1, 0);
    ctx.quadraticCurveTo(0, -width * .35, -6, -width);
    ctx.fillStyle = '#edffff';
    ctx.fill();
    ctx.restore();
  }
}

/** Join the water only across two occupied cells. The full danger area is visible on the first frame. */
export function drawWaterBlast(ctx, waves, point, level, highContrast, atlas, motifAtlas = null, visible) {
  if (!waves.size) return;
  if (level !== 'minimal' && !highContrast && burstAtlasReady(atlas)) {
    for (const wave of waves.values()) {
      if (visible && !visible(wave.x, wave.y)) continue;
      const { x, y } = point(wave.x, wave.y);
      let mask = 0;
      for (let i = 0; i < DIRECTIONS.length; i++) {
        const [dx, dy] = DIRECTIONS[i];
        if (waves.has(`${wave.x + dx},${wave.y + dy}`)) mask |= 1 << i;
      }
      const frame = level === 'full' ? Math.min(LAST_FRAME, Math.floor(wave.ageMs / FRAME_MS)) : 4;
      stamp(ctx, atlas, mask, frame, x, y);
      drawWaveMotif(ctx, motifAtlas, wave, mask, x, y, level, highContrast);
    }
    return;
  }
  // The geometric footprint is immediate while art loads and remains available for accessibility.
  ctx.save();
  ctx.lineJoin = 'round';
  for (const wave of waves.values()) {
    if (visible && !visible(wave.x, wave.y)) continue;
    const { x, y } = point(wave.x, wave.y);
    ctx.beginPath();
    ctx.roundRect(x - 29, y - 27, 58, 54, 13);
    ctx.fillStyle = highContrast ? '#8eddf8' : '#81e3f0be';
    ctx.fill();
    if (highContrast) {
      ctx.strokeStyle = '#00436b';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.save();
      ctx.clip();
      ctx.beginPath();
      for (let offset = -60; offset <= 60; offset += 12) {
        ctx.moveTo(x + offset, y - 30);
        ctx.lineTo(x + offset + 60, y + 30);
      }
      ctx.stroke();
      ctx.restore();
    }
    if (level === 'minimal') {
      drawWaveMotif(ctx, motifAtlas, wave, 0, x, y, level, highContrast);
      continue;
    }

    let horizontal = false, vertical = false;
    let neighbours = 0, tipX = 0, tipY = 0;
    ctx.beginPath();
    ctx.lineCap = 'butt';
    for (const [dx, dy] of DIRECTIONS) {
      if (!waves.has(`${wave.x + dx},${wave.y + dy}`)) continue;
      horizontal ||= dx !== 0;
      vertical ||= dy !== 0;
      neighbours++;
      tipX = -dx;
      tipY = dy;
      ctx.moveTo(x, y);
      ctx.lineTo(x + 30 * dx, y - 30 * dy);
    }
    if (horizontal || vertical) {
      ctx.strokeStyle = highContrast ? '#00436b' : '#1685a3';
      ctx.lineWidth = 25;
      ctx.stroke();
      ctx.strokeStyle = highContrast ? '#a5edf8' : '#4ad2e3';
      ctx.lineWidth = 19;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(x, y, 11, 0, TAU);
    ctx.fillStyle = highContrast ? '#a5edf8' : '#4ad2e3';
    ctx.fill();

    // A crest follows the channel without moving its edge or changing the hitbox.
    const ripple = level === 'full' ? Math.sin(wave.ageMs / 100 + wave.x * .7 - wave.y * .7) * 3 : 0;
    if (neighbours === 1) {
      // A curling tip and a pair of drops mark the end of the jet inside its last cell.
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.atan2(tipY, tipX));
      ctx.beginPath();
      ctx.moveTo(0, -11);
      ctx.quadraticCurveTo(9, -12, 15, -7 + ripple * .4);
      ctx.quadraticCurveTo(25, -2, 16, 5);
      ctx.quadraticCurveTo(10, 11, 0, 11);
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = highContrast ? '#00436b' : '#1685a3';
      ctx.stroke();
      ctx.fillStyle = highContrast ? '#00436b' : '#edffff';
      ctx.beginPath();
      ctx.ellipse(13, -4 + ripple * .4, 4, 1.7, .5, 0, TAU);
      ctx.moveTo(26, -7);
      ctx.arc(24, -7, 2, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    ctx.lineCap = 'round';
    ctx.lineWidth = highContrast ? 3 : 2.5;
    ctx.strokeStyle = highContrast ? '#00436b' : '#edffff';
    ctx.beginPath();
    if (horizontal || !vertical) {
      ctx.moveTo(x - 13 + ripple, y - 4);
      ctx.quadraticCurveTo(x - 5 + ripple, y - 9, x + 2 + ripple, y - 5);
    }
    if (vertical) {
      ctx.moveTo(x + 4, y + 13 - ripple);
      ctx.quadraticCurveTo(x + 9, y + 5 - ripple, x + 5, y - 2 - ripple);
    }
    ctx.stroke();
    drawWaveMotif(ctx, motifAtlas, wave, horizontal ? 3 : vertical ? 12 : 0, x, y, level, highContrast);
  }
  ctx.restore();
}
