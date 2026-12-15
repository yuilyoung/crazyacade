import { BATTLE_ITEMS } from './practice-items.js';

export const BURST_FRAME_COUNT = 12;
export const ATLAS_GUTTER = 2;
export const TIDE_FRAME_SIZE = 96;
export const TIDE_PITCH = TIDE_FRAME_SIZE + ATLAS_GUTTER * 2;
// art/effects/build_orb_bursts.py packs two 12-frame sequences per row.
export const THEME_FRAME_SIZE = 64;
export const THEME_PITCH = THEME_FRAME_SIZE + ATLAS_GUTTER * 2;
const themes = new Map(['star', 'duck', 'lantern', 'nautilus', 'saturn', 'camera', 'moon-jelly']
  .map((id,index)=>[id,index]));
export const burstThemeIndex = id => themes.get(id);
export const hasBurstTheme = id => themes.has(id);

function atlasReady(image,width,height) {
  return Boolean(image && image.complete !== false &&
    (image.naturalWidth ?? image.width) === width && (image.naturalHeight ?? image.height) === height);
}
export const burstAtlasReady = image => atlasReady(image, 17 * TIDE_PITCH, BURST_FRAME_COUNT * TIDE_PITCH);
export const themeAtlasReady = image => atlasReady(image, 2 * BURST_FRAME_COUNT * THEME_PITCH, 3 * themes.size * THEME_PITCH);

/** The arena owns these image resources for its lifetime, independent of the match snapshot. */
export function createArenaRenderAssets({
  imageFactory = () => new Image(),
  bitmapFactory = typeof globalThis.createImageBitmap === 'function' ? image => globalThis.createImageBitmap(image) : null
} = {}) {
  let disposed = false;
  const tideSource = imageFactory();
  let tideAtlas = tideSource;
  function prepareTide() {
    if (disposed || !bitmapFactory || !burstAtlasReady(tideSource)) return;
    // Prewarm rasterization before the first fuse; keep the source usable while it completes.
    bitmapFactory(tideSource).then(bitmap => {
      if (disposed) bitmap.close();
      else tideAtlas = bitmap;
    }).catch(()=>{});
  }
  tideSource.addEventListener?.('load',prepareTide,{once:true});
  tideSource.src = '/assets/effects/tide-burst.webp';

  const themeSource = imageFactory();
  let themeAtlas = themeSource;
  themeSource.decoding = 'async';
  themeSource.src = '/assets/effects/orb-bursts.webp';
  if (themeSource.decode && bitmapFactory) {
    themeSource.decode().then(() => {
      if (!disposed && themeAtlasReady(themeSource)) return bitmapFactory(themeSource);
    }).then(bitmap => {
      if (!bitmap) return;
      if (disposed) bitmap.close();
      else themeAtlas = bitmap;
    }).catch(()=>{});
  }

  const tiles = new Map();
  for (const map of ['garden','lagoon','candy']) for (const type of ['wall','crate']) {
    const image = imageFactory();
    const key = map+'-'+type;
    image.src = '/assets/tiles/'+key+'.svg';
    tiles.set(key,image);
  }
  const pickups = new Map(BATTLE_ITEMS.map(item => {
    const image = imageFactory();
    image.src = item.icon;
    return [item.id,image];
  }));
  pickups.set('speed',pickups.get('dash'));

  return {
    get tideAtlas() { return tideAtlas; },
    get themeAtlas() { return themeAtlasReady(themeAtlas) ? themeAtlas : null; },
    tile: key => tiles.get(key),
    pickup: id => pickups.get(id),
    dispose() {
      if (disposed) return;
      disposed = true;
      tideSource.removeEventListener?.('load',prepareTide);
      tideAtlas.close?.();
      themeAtlas.close?.();
    }
  };
}
