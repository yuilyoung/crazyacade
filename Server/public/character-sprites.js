import { reactionOffsets } from './character-origins.js';

// Each image is shared by every actor using that character. Offline Blender
// poses keep the arena on Canvas2D even when all eight slots are occupied.
const SIZE = 112;
const PORTRAIT = 384;
const CAST = ['momo', 'nori', 'bibi', 'toto'];
const DIRECTIONS = ['down', 'right', 'up', 'left'];
// Eight players can wear eight distinct looks in one match (about 34 MiB RGBA).
// The fitting room uses separate shared portrait strips.
const actorSheets = new Map();
const portraitSheets = new Map();
const MAX_ACTOR_SHEETS = 8;
let useCount = 0;

function releaseOldestActor() {
  let oldest;
  for (const entry of actorSheets.values()) {
    if (!oldest || entry.lastUsed < oldest.lastUsed) oldest = entry;
  }
  actorSheets.delete(oldest.key);
  oldest.released = true;
  oldest.request?.abort();
  oldest.image?.close?.();
  oldest.image = null;
}

function outfitSheet(file, skin) {
  if (typeof Image === 'undefined') return null;
  const actor = file !== 'portraits';
  const cache = actor ? actorSheets : portraitSheets;
  const key = skin === 'classic' ? file : skin + '/' + file;
  let sheet = cache.get(key);
  if (!sheet) {
    if (actor && cache.size >= MAX_ACTOR_SHEETS) releaseOldestActor();
    sheet = { key, image: null, ready: false, released: false };
    cache.set(key, sheet);
    const url = new URL('./assets/characters/' + key + '.webp', import.meta.url).href;
    sheet.loaded = actor && typeof globalThis.createImageBitmap === 'function' && typeof fetch === 'function'
      ? loadActorBitmap(sheet, url) : loadImage(sheet, url);
  }
  if (actor) sheet.lastUsed = ++useCount;
  return sheet;
}

async function loadActorBitmap(sheet, url) {
  // Decoding an HTML image can leave the first cropped drawImage to decode the
  // WebP a second time during layer commit. A blob-backed bitmap is prepared
  // before the renderer sees it, even when several new outfits arrive at once.
  try {
    sheet.request = new AbortController();
    const response = await fetch(url, { signal: sheet.request.signal });
    if (!response.ok) throw new Error('Character atlas unavailable');
    const source = await response.blob();
    if (sheet.released) return false;
    const bitmap = await globalThis.createImageBitmap(source);
    if (sheet.released) {
      bitmap.close();
      return false;
    }
    sheet.image = bitmap;
    sheet.ready = true;
    return true;
  } catch {
    return sheet.released ? false : loadImage(sheet, url);
  } finally {
    sheet.request = null;
  }
}

function loadImage(sheet, url) {
  const image = new Image();
  image.decoding = 'async';
  return new Promise(resolve => {
    image.onload = async () => {
      try {
        await image.decode?.();
        if (!sheet.released) {
          sheet.image = image;
          sheet.ready = true;
        }
      } catch { /* Keep the vector artwork if the browser cannot decode the file. */ }
      resolve(sheet.ready);
    };
    image.onerror = () => resolve(false);
    image.src = url;
  });
}

export function onCharacterPortraitsReady(redraw, skin = 'classic') {
  outfitSheet('portraits', skin)?.loaded.then(ready => { if (ready) redraw(); });
}

export function onCharacterSheetReady(character, redraw, skin = 'classic') {
  const sheet = outfitSheet(character, skin);
  if (sheet && !sheet.ready) sheet.loaded.then(ready => { if (ready) redraw(); });
}

export function characterImage(character, pose, skin = 'classic') {
  const sheet = outfitSheet(pose ? character : 'portraits', skin);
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

export function drawCharacterImage(ctx, image, character, pose, time, reducedMotion, skin = 'classic') {
  if (!pose) {
    ctx.drawImage(image, CAST.indexOf(character) * PORTRAIT, 0, PORTRAIT, PORTRAIT, -32, -32, 64, 64);
    return;
  }
  const direction = Math.max(0, DIRECTIONS.indexOf(pose.facing));
  const actor = CAST.indexOf(character);
  const frame = characterFrame(pose, time, reducedMotion, actor * 690);
  // The model leans and raises its hands in these poses. Keep its silhouette
  // centered over the same ground mark as its idle pose in this direction.
  const offset = frame >= TRAPPED && frame <= RESCUED
    ? (reactionOffsets[skin] || reactionOffsets.classic)[actor]?.[direction * 4 + frame - TRAPPED] ?? 0 : 0;
  ctx.drawImage(image, frame * SIZE, direction * SIZE, SIZE, SIZE, -32 + offset * 64 / SIZE, -32, 64, 64);
}
