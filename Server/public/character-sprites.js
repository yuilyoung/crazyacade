// Each image is shared by every actor using that character. Offline Blender
// poses keep the arena on Canvas2D even when all eight slots are occupied.
const SIZE = 112;
const PORTRAIT = 384;
const CAST = ['momo', 'nori', 'bibi', 'toto'];
const DIRECTIONS = ['down', 'right', 'up', 'left'];
const images = new Map();
let portraits;

function load(file) {
  if (typeof Image === 'undefined') return null;
  const image = new Image();
  image.decoding = 'async';
  const sheet = { image, ready: false };
  sheet.loaded = new Promise(resolve => {
    image.onload = async () => {
      try {
        await image.decode?.();
        sheet.ready = true;
      } catch { /* Keep the vector artwork if the browser cannot decode the file. */ }
      resolve(sheet.ready);
    };
    image.onerror = () => resolve(false);
  });
  image.src = new URL('./assets/characters/' + file + '.webp', import.meta.url).href;
  return sheet;
}

function portraitSheet() {
  return portraits ??= load('portraits');
}

export function onCharacterPortraitsReady(redraw) {
  portraitSheet()?.loaded.then(ready => { if (ready) redraw(); });
}

export function characterImage(character, pose) {
  if (!pose) {
    const sheet = portraitSheet();
    return sheet?.ready ? sheet.image : null;
  }
  if (!images.has(character)) images.set(character, load(character));
  const sheet = images.get(character);
  return sheet?.ready ? sheet.image : null;
}

export function characterFrame(pose, time, reducedMotion) {
  if (pose.bubble) {
    if (!reducedMotion && Number.isFinite(pose.hit) && pose.hit < .35) return 11;
    return reducedMotion || Math.sin(time / 250) >= 0 ? 9 : 10;
  }
  if (reducedMotion) return 0;
  if (Number.isFinite(pose.death) || Number.isFinite(pose.hit) && pose.hit < .6) return 11;
  if (Number.isFinite(pose.rescue) && pose.rescue < .7) return 12;
  if (!pose.moving || !Number.isFinite(pose.walkPhase) || !pose.walkWeight) return 0;
  // The timeline advances one full turn per cell. A left/right gait spans two.
  const step = Math.round(pose.walkPhase * 2 / Math.PI);
  return 1 + (step % 8 + 8) % 8;
}

export function drawCharacterImage(ctx, image, character, pose, time, reducedMotion) {
  if (!pose) {
    ctx.drawImage(image, CAST.indexOf(character) * PORTRAIT, 0, PORTRAIT, PORTRAIT, -32, -32, 64, 64);
    return;
  }
  const direction = Math.max(0, DIRECTIONS.indexOf(pose.facing));
  const frame = characterFrame(pose, time, reducedMotion);
  ctx.drawImage(image, frame * SIZE, direction * SIZE, SIZE, SIZE, -32, -32, 64, 64);
}
