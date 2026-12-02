import assert from 'node:assert/strict';
import test from 'node:test';

function useImage(t, Constructor) {
  const previous = Object.getOwnPropertyDescriptor(globalThis,'Image');
  Object.defineProperty(globalThis,'Image',{ configurable:true, value:Constructor });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis,'Image',previous);
    else delete globalThis.Image;
  });
}

function drawing() {
  const images = [], ellipses = [];
  const ctx = new Proxy({
    drawImage: (...args) => images.push(args),
    ellipse: (...args) => ellipses.push(args)
  }, { get: (obj, name) => name in obj ? obj[name] : () => {} });
  return { ctx, images, ellipses };
}

test('shared portrait and arena sheets decode once and select the right pose, species and contrast', async t => {
  const files = [];
  class TestImage {
    set src(value) { files.push(value); queueMicrotask(() => this.onload()); }
    async decode() {}
  }
  useImage(t, TestImage);
  const { drawFriend, onFriendArtReady, prepareFriendArt } = await import('../public/friend-art.js?ready');
  let count = 0;
  const cancel = onFriendArtReady(() => { count++; });
  cancel();
  const notified = new Promise(resolve => onFriendArtReady(resolve));
  assert.equal(await prepareFriendArt('mist-otter'), true);
  await notified;
  assert.equal(count, 0);
  assert.equal(files.length, 2);
  const { ctx, images } = drawing();
  for (const time of [0, 500, 1300]) {
    assert.equal(drawFriend(ctx,'star-ray',{size:28, pose:'joy', reducedMotion:true, time, highContrast:true}),true);
  }
  assert.deepEqual(images.map(args => args.slice(1,5)), Array(3).fill([8*128, 5*128, 128, 128]));
  drawFriend(ctx,'sprout-snail',{size:180, pose:'joy'});
  assert.deepEqual(images.at(-1).slice(1,5), [384, 768, 384, 384]);
  drawFriend(ctx,'sprout-snail',{size:28, pose:'walk',time:125});
  assert.deepEqual(images.at(-1).slice(1,5), [512, 128, 128, 128]);
  assert.equal(files.length,2);
});

test('failed artwork still provides distinct synchronous vector companions and settles readiness', async t => {
  class FailedImage {
    set src(_) { queueMicrotask(() => this.onerror()); }
  }
  useImage(t, FailedImage);
  const { drawFriend, prepareFriendArt } = await import('../public/friend-art.js?failed');
  assert.equal(await prepareFriendArt('mist-otter'), false);
  const silhouettes = ['mist-otter','sprout-snail','star-ray'].map(id => {
    const { ctx, images, ellipses } = drawing();
    drawFriend(ctx,id,{ size:28, highContrast:true });
    assert.equal(images.length,0);
    return JSON.stringify(ellipses);
  });
  assert.equal(new Set(silhouettes).size,3);
  assert.equal(drawFriend(drawing().ctx,'invalid',{}),false);
  assert.equal(await prepareFriendArt('invalid'),false);
});

test('a first battlefield draw fetches only the small shared atlas', async t => {
  const files = [];
  class PendingImage {
    set src(value) { files.push(value); }
  }
  useImage(t, PendingImage);
  const { drawFriend } = await import('../public/friend-art.js?arena-only');
  const { ctx } = drawing();
  for (const id of ['mist-otter','sprout-snail','star-ray']) {
    assert.equal(drawFriend(ctx,id,{size:28}),true);
  }
  assert.equal(files.length,1);
  assert.match(files[0], /\/assets\/friends\/poses\.webp$/);
});
