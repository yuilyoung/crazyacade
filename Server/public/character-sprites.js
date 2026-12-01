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

function actorSheet(character) {
  if (!images.has(character)) images.set(character, load(character));
  return images.get(character);
}

export function onCharacterSheetReady(character, redraw) {
  const sheet = actorSheet(character);
  if (sheet && !sheet.ready) sheet.loaded.then(ready => { if (ready) redraw(); });
}

export function characterImage(character, pose) {
  if (!pose) {
    const sheet = portraitSheet();
    return sheet?.ready ? sheet.image : null;
  }
  const sheet = actorSheet(character);
  return sheet?.ready ? sheet.image : null;
}

// Atlas order matches the pose markers in the editable Blender scene.
const WALK_FRAMES = 16;
const TRAPPED = 17, HIT = 19, RESCUED = 20, BLINK = 21;

export function characterFrame(pose, time, reducedMotion, blinkOffset = 0) {
  if (pose.bubble) {
    if (!reducedMotion && Number.isFinite(pose.hit) && pose.hit < .35) return HIT;
    return reducedMotion || Math.sin(time / 250) >= 0 ? TRAPPED : TRAPPED + 1;
  }
  if (reducedMotion) return 0;
  if (Number.isFinite(pose.death) || Number.isFinite(pose.hit) && pose.hit < .6) return HIT;
  if (Number.isFinite(pose.rescue) && pose.rescue < .7) return RESCUED;
  if (!pose.moving || !Number.isFinite(pose.walkPhase) || !pose.walkWeight) {
    return (time + blinkOffset) % 3500 >= 3400 ? BLINK : 0;
  }
  // The timeline advances one full turn per cell. A left/right gait spans two.
  const step = Math.round(pose.walkPhase * WALK_FRAMES / (4 * Math.PI));
  return 1 + (step % WALK_FRAMES + WALK_FRAMES) % WALK_FRAMES;
}

export function drawCharacterImage(ctx, image, character, pose, time, reducedMotion) {
  if (!pose) {
    ctx.drawImage(image, CAST.indexOf(character) * PORTRAIT, 0, PORTRAIT, PORTRAIT, -32, -32, 64, 64);
    return;
  }
  const direction = Math.max(0, DIRECTIONS.indexOf(pose.facing));
  const frame = characterFrame(pose, time, reducedMotion, CAST.indexOf(character) * 690);
  ctx.drawImage(image, frame * SIZE, direction * SIZE, SIZE, SIZE, -32, -32, 64, 64);
}
