import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArenaRenderAssets } from '../public/arena-render-assets.js';

const TIDE = '/assets/effects/tide-burst.webp', THEMED = '/assets/effects/orb-bursts.webp';
const flush = () => new Promise(resolve => setImmediate(resolve));

function fixture(bitmapFactory) {
  const images = [];
  class TestImage extends EventTarget {
    complete = false;
    decoded = Promise.withResolvers();
    decode() { return this.decoded.promise; }
    emitReady(width, height) {
      Object.assign(this,{naturalWidth:width,naturalHeight:height,complete:true});
      this.dispatchEvent(new Event('load'));
    }
  }
  const assets = createArenaRenderAssets({ imageFactory: () => {
    const image = new TestImage();
    images.push(image);
    return image;
  }, bitmapFactory });
  return { assets, images, tide: images.find(i=>i.src===TIDE), theme: images.find(i=>i.src===THEMED) };
}

test('arena images keep the existing source paths and alias; render reads cause no loads', () => {
  const { assets, images, tide, theme } = fixture(null);
  assert.equal(assets.tideAtlas,tide);
  assert.equal(assets.themeAtlas,null,'not-ready theme must not replace the geometric fallback');
  assert.equal(theme.decoding,'async');
  assert.equal(assets.tile('garden-wall').src,'/assets/tiles/garden-wall.svg');
  assert.equal(assets.tile('harbor-wall'),undefined);
  assert.ok(assets.pickup('dash').src);
  assert.equal(assets.pickup('speed'),assets.pickup('dash'));
  const count=images.length;
  theme.emitReady(1632,1428);
  assert.equal(assets.themeAtlas,theme);
  assert.equal(images.length,count);
  assets.dispose();
});

test('ready sources remain usable until preparation finishes; rejected conversion keeps original art',async()=>{
  const conversions=new Map();
  const {assets,tide,theme}=fixture(source=>{
    const result=Promise.withResolvers();
    assert.ok(!conversions.has(source.src),'convert a source only once');
    conversions.set(source.src,result);
    return result.promise;
  });
  tide.emitReady(1700,1200);
  tide.emitReady(1700,1200);
  theme.emitReady(1632,1428);
  theme.decoded.resolve();
  await flush();
  assert.equal(conversions.size,2);
  assert.equal(assets.tideAtlas,tide);
  assert.equal(assets.themeAtlas,theme);
  let closed=0;
  const bitmap={width:1700,height:1200,close(){closed++;}};
  conversions.get(TIDE).resolve(bitmap);
  conversions.get(THEMED).reject(new Error('optional bitmap unavailable'));
  await flush();
  assert.equal(assets.tideAtlas,bitmap);
  assert.equal(assets.themeAtlas,theme);
  assets.dispose(); assets.dispose();
  assert.equal(closed,1);
});

test('disposing cancels pending HTML load and closes the bitmap of a late conversion',async()=>{
  const conversion=Promise.withResolvers(), calls=[];
  const {assets,tide,theme}=fixture(source=>{calls.push(source.src);return conversion.promise;});
  theme.emitReady(1632,1428);
  theme.decoded.resolve();
  await flush();
  assets.dispose();
  tide.emitReady(1700,1200);
  let closed=0;
  conversion.resolve({width:1632,height:1428,close(){closed++;}});
  await flush();
  assert.deepEqual(calls,[THEMED]);
  assert.equal(closed,1);
  assert.equal(assets.themeAtlas,theme,'late conversion did not replace the source');
});
