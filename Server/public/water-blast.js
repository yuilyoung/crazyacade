const DIRECTIONS = [[-1, 0], [1, 0], [0, 1], [0, -1]];
const TAU = Math.PI * 2;
// The server publishes three 100 ms ticks of water. Drain before the last one expires.
const FRAME_MS = 26;
const LAST_FRAME = 11, MAX_RANGE = 7;
const SOURCE_SIZE = 96, GUTTER = 2, PITCH = SOURCE_SIZE + GUTTER * 2;
// art/effects/build_orb_bursts.py packs two 12-frame sequences in each row.
// Each theme owns three rows: impact + spray, alternating arms, matching tips.
const THEME_PITCH = 68, THEME_SIZE = 64, FRAMES = LAST_FRAME + 1;
const THEMES = new Map(['star', 'duck', 'lantern', 'nautilus', 'saturn', 'camera', 'moon-jelly'].map((id, index) => [id, index]));
export const hasBurstTheme = id => THEMES.has(id);

export function themeAtlasReady(image) {
  return Boolean(image && image.complete !== false &&
    (image.naturalWidth ?? image.width) === 2 * FRAMES * THEME_PITCH &&
    (image.naturalHeight ?? image.height) === 3 * THEMES.size * THEME_PITCH);
}

function stampTheme(ctx, atlas, theme, part, frame, x, y, size) {
  const column = (part % 2) * FRAMES + frame;
  const row = theme * 3 + Math.floor(part / 2);
  ctx.drawImage(atlas, column * THEME_PITCH + GUTTER, row * THEME_PITCH + GUTTER,
    THEME_SIZE, THEME_SIZE, x - size / 2, y - size / 2, size, size);
}

function drawTheme(ctx, atlas, theme, wave, waves, x, y, level, highContrast) {
  const frame = level === 'full' && !highContrast
    ? Math.max(0, Math.min(LAST_FRAME, Math.floor((wave.ageMs || 0) / FRAME_MS))) : 4;
  if (wave.origin || highContrast) {
    stampTheme(ctx, atlas, theme, 0, frame, x, y, highContrast ? 44 : 60);
    return;
  }
  // Find the nearest origin through uninterrupted cells of the same theme.
  // Adjacent parallel arms can have neighbours on both axes. Never assume
  // this is a new impact, or lose a source just because the camera cut it off.
  let neighbours = 0, direction = -1, distance = MAX_RANGE + 1;
  for (let i = 0; i < DIRECTIONS.length; i++) {
    const [dx, dy] = DIRECTIONS[i];
    for (let step = 1; step <= Math.min(distance, MAX_RANGE); step++) {
      const cell = waves.get(`${wave.x + dx * step},${wave.y + dy * step}`);
      if (cell?.orbSkinId !== wave.orbSkinId) break;
      if (step === 1) neighbours |= 1 << i;
      if (cell.origin) {
        if (step < distance) { direction = i; distance = step; }
        break;
      }
    }
  }
  if (direction < 0) {
    // A crossing blast may own the original source cell. Still draw every
    // confirmed fragment, without guessing a route through another theme.
    if (!neighbours || ((neighbours & 3) && (neighbours & 12))) {
      stampTheme(ctx, atlas, theme, 0, frame, x, y, 60);
      return;
    }
    direction = DIRECTIONS.findIndex((_, i) => neighbours & (1 << i));
    distance = direction < 2 ? wave.x : wave.y;
  }
  // Directions are paired: left/right and up/down. Look away from the source.
  const continues = neighbours & (1 << (direction ^ 1));
  const part = (continues ? 2 : 4) + (distance + 1) % 2;
  if (direction === 0) {
    stampTheme(ctx, atlas, theme, part, frame, x, y, 60);
    return;
  }
  ctx.save();
  ctx.translate(x, y);
  if (direction === 1) ctx.scale(-1, 1);
  else ctx.rotate(direction === 2 ? Math.PI / 2 : -Math.PI / 2);
  stampTheme(ctx, atlas, theme, part, frame, 0, 0, 60);
  ctx.restore();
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


/** A single animated spray travels outward along each uninterrupted arm. */
export function drawPressureFronts(ctx, effect, waves, x, y, themeAtlas, visible) {
  if (!Number.isFinite(effect.range) || !waves?.has(`${effect.x},${effect.y}`)) return;
  const age = effect.ageMs, maxRange = Math.min(MAX_RANGE, effect.range);
  if (!Number.isFinite(age) || age < 10 || age > 86 + 22 * maxRange) return;
  const theme = themeAtlas ? THEMES.get(effect.orbSkinId) : undefined;
  const skin = effect.orbSkinId ?? 'bubble';
  if ((waves.get(`${effect.x},${effect.y}`).orbSkinId ?? 'bubble') !== skin) return;
  for (const [dx, dy] of DIRECTIONS) {
    let reach = 0;
    while (reach < maxRange) {
      const next = waves.get(`${effect.x + (reach + 1) * dx},${effect.y + (reach + 1) * dy}`);
      if (!next || (next.orbSkinId ?? 'bubble') !== skin) break;
      reach++;
    }
    if (!reach) continue;
    const progress = age / (86 + reach * 22);
    if (progress >= 1) continue;
    const distance = (reach * 60 + (theme === undefined ? 15 : 6)) * (1 - (1 - progress) ** 1.5);
    if (visible && !visible(effect.x + Math.round(distance / 60) * dx,
                            effect.y + Math.round(distance / 60) * dy)) continue;
    if (theme !== undefined) {
      stampTheme(ctx, themeAtlas, theme, 1, Math.floor(progress * FRAMES),
        x + distance * dx, y - distance * dy, 42 - 10 * progress);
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
export function drawWaterBlast(ctx, waves, point, level, highContrast, atlas, themeAtlas = null, visible) {
  if (!waves.size) return;
  const water = level !== 'minimal' && !highContrast && burstAtlasReady(atlas);
  if (!water) {
    ctx.save();
    ctx.lineJoin = 'round';
  }
  for (const wave of waves.values()) {
    if (visible && !visible(wave.x, wave.y)) continue;
    const { x, y } = point(wave.x, wave.y);
    const theme = themeAtlas ? THEMES.get(wave.orbSkinId) : undefined;
    if (theme !== undefined && !highContrast) {
      drawTheme(ctx, themeAtlas, theme, wave, waves, x, y, level, false);
      continue;
    }
    if (water) {
      let mask = 0;
      for (let i = 0; i < DIRECTIONS.length; i++) {
        const [dx, dy] = DIRECTIONS[i];
        if (waves.has(`${wave.x + dx},${wave.y + dy}`)) mask |= 1 << i;
      }
      const frame = level === 'full' ? Math.min(LAST_FRAME, Math.floor(wave.ageMs / FRAME_MS)) : 4;
      stamp(ctx, atlas, mask, frame, x, y);
      continue;
    }
    // A geometric footprint remains available while art loads and in high contrast.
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
    if (theme !== undefined) {
      drawTheme(ctx, themeAtlas, theme, wave, waves, x, y, level, true);
      continue;
    }
    if (level === 'minimal') continue;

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

    if (neighbours === 0) {
      // An isolated burst has no channel to show direction. Keep the splash
      // inside its danger tile; calm mode uses the same cue without motion.
      const age = Number.isFinite(wave.ageMs) ? wave.ageMs : 0;
      const spread = level === 'full' ? 11 + 7 * Math.min(1, Math.max(0, age / 120)) : 14;
      ctx.beginPath();
      for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const dropX = x + dx * spread, dropY = y + dy * spread;
        ctx.moveTo(dropX + 2, dropY);
        ctx.arc(dropX, dropY, 2, 0, TAU);
      }
      ctx.fillStyle = highContrast ? '#00436b' : '#edffff';
      ctx.fill();
    }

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
  }
  if (!water) ctx.restore();
}
