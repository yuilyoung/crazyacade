import { drawArenaEffects } from './arena-effects.js';
import { burstAtlasReady, drawWaterBlast, hasBurstTheme, themeAtlasReady } from './water-blast.js';

const WAVE_MS = 300;
const SLOWDOWN = 4;
const point = (x, y) => ({ x: x * 60, y: -y * 60 });

export function createShopBurstPreview(canvas, finish) {
  const win = canvas.ownerDocument.defaultView;
  const artwork = new Map();
  let current = null;

  function loadArtwork(themed) {
    const file = themed ? 'orb-bursts' : 'tide-burst';
    if (!artwork.has(file)) {
      const image = new win.Image();
      image.src = `/assets/effects/${file}.webp`;
      const loaded = image.decode().then(() => {
        if (!(themed ? themeAtlasReady(image) : burstAtlasReady(image))) throw new Error(file);
        return image;
      }).catch(error => {
        artwork.delete(file);
        throw error;
      });
      artwork.set(file, loaded);
    }
    return artwork.get(file);
  }

  function stop() {
    if (!current) return;
    win.cancelAnimationFrame(current.frame);
    win.clearTimeout(current.timer);
    current = null;
  }

  async function play(orbSkinId, level, highContrast) {
    stop();
    const run = current = { frame: 0, timer: 0 };
    const themed = hasBurstTheme(orbSkinId);
    let image;
    try {
      image = await loadArtwork(themed);
    } catch {
      if (current === run) { stop(); finish(false); }
      return;
    }
    if (current !== run) return;

    const waves = new Map();
    for (let n = -2; n <= 2; n++) {
      waves.set(`${n},0`, { x: n, y: 0, orbSkinId, origin: n === 0 });
      if (n) waves.set(`0,${n}`, { x: 0, y: n, orbSkinId });
    }
    const effect = { kind: 'explode', x: 0, y: 0, range: 2, orbSkinId };
    const options = { point, waves, highContrast, level,
      burstAtlas: themed ? null : image, themeAtlas: themed ? image : null };
    const ctx = canvas.getContext('2d');
    const paint = age => {
      for (const wave of waves.values()) wave.ageMs = age;
      effect.ageMs = age;
      effect.progress = age / 450; // The arena's impact crown outlives the ground water.
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.save();
      ctx.translate(canvas.width / 2, canvas.height / 2);
      const scale = Math.min(canvas.width, canvas.height) / 316;
      ctx.scale(scale, scale);
      drawWaterBlast(ctx, waves, point, level, highContrast, options.burstAtlas, options.themeAtlas);
      drawArenaEffects(ctx, [effect], options);
      ctx.restore();
    };
    const complete = () => { stop(); finish(true); };
    if (level !== 'full' || highContrast) {
      paint(104);
      run.timer = win.setTimeout(complete, WAVE_MS * SLOWDOWN);
      return;
    }
    const start = win.performance.now();
    function tick(now) {
      const age = (now - start) / SLOWDOWN;
      if (age >= WAVE_MS) { complete(); return; }
      paint(age);
      run.frame = win.requestAnimationFrame(tick);
    }
    tick(start);
  }
  return { play, stop };
}
