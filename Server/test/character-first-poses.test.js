import assert from 'node:assert/strict';
import {test} from 'node:test';
import {drawAvatar} from '../public/visuals.js';
import {onCharacterPortraitsReady, onCharacterSheetReady, prepareFirstPoses, prepareResultPortrait} from '../public/character-sprites.js';

function setup(t) {
  const requests = new Map();
  globalThis.Image = class {
    set src(value) { requests.set(new URL(value).pathname.split('/assets/characters/')[1], this); }
    async decode() {}
  };
  t.after(() => { delete globalThis.Image; });
  return requests;
}

function render(skin, pose, settings = {}) {
  const texts = [], images = [], ellipses = [];
  // No offscreen canvas: as on a memory-constrained device the real vector
  // path, when it is selected, paints its face and limbs on this context.
  const ctx = new Proxy({
    fillText(text) { texts.push(text); }, ellipse(...args) { ellipses.push(args); },
    drawImage(...args) { images.push(args); },
    createRadialGradient() { return {addColorStop() {}}; }
  }, {get(target, key) {return target[key] ?? (() => {});}});
  drawAvatar(ctx, {characterId:'bibi', skinId:skin}, {graphicsStyle:'3d', pose, ...settings});
  return {texts, images, ellipses};
}

test('cold 3D battle paints a named marker, the chosen directional model, then the same idle atlas frame', async t => {
  const requests = setup(t), pose = {facing:'right'};
  prepareFirstPoses('bee');
  const cold = render('bee', pose);
  assert.deepEqual(cold.texts,['비비','···']);
  assert.equal(cold.ellipses.length,1,'only the ground shadow is drawn');
  const first = requests.get('bee/first-poses.webp'), sheet = requests.get('bee/bibi.webp');
  assert.equal(first.fetchPriority,'high');
  let repaints=0;
  onCharacterSheetReady('bibi', () => repaints++, 'bee', true);
  await first.onload(); await Promise.resolve();
  assert.deepEqual(render('bee',pose).images, [[first,224,112,112,112,-32,-32,64,64]]);
  await sheet.onload(); await Promise.resolve();
  assert.deepEqual(render('bee',pose).images, [[sheet,0,112,112,112,-32,-32,64,64]]);
  assert.equal(requests.size,2);
  assert.equal(repaints,2);
});

test('the small portrait uses the same composition until the large sheet is ready', async t => {
  const requests=setup(t), changes=[];
  prepareFirstPoses('raincoat');
  onCharacterPortraitsReady(() => changes.push('ready'), 'raincoat', state => changes.push(state));
  assert.deepEqual(render('raincoat',null).texts,['비비','···']);
  const first=requests.get('raincoat/first-poses.webp'), full=requests.get('raincoat/portraits.webp');
  await first.onload(); await Promise.resolve();
  assert.deepEqual(render('raincoat',null).images, [[first,224,448,112,112,-32,-32,64,64]]);
  await full.onload(); await Promise.resolve();
  assert.deepEqual(render('raincoat',null).images, [[full,768,0,384,384,-32,-32,64,64]]);
  assert.deepEqual(changes,['loading','ready']);
});

test('a failed 3D animation keeps the real idle if possible, and only two terminal failures use the alternate battle artwork', async t => {
  const requests=setup(t), pose={facing:'left'};
  render('sunset',pose);
  requests.get('sunset/bibi.webp').onerror(); await Promise.resolve();
  assert.deepEqual(render('sunset',pose).texts,['비비','···']);
  await requests.get('sunset/first-poses.webp').onload();
  assert.equal(render('sunset',pose).images[0][2],336);
  render('astronaut',pose);
  requests.get('astronaut/first-poses.webp').onerror(); await Promise.resolve();
  assert.deepEqual(render('astronaut',pose).texts,['비비','···']);
  requests.get('astronaut/bibi.webp').onerror(); await Promise.resolve();
  assert.ok(render('astronaut',pose).ellipses.length>10);
  render('astronaut',null);
  requests.get('astronaut/portraits.webp').onerror(); await Promise.resolve();
  assert.deepEqual(render('astronaut',null).texts,['비비','!']);
});

test('explicit illustration and high contrast draw directly without any model request', t => {
  const requests=setup(t);
  for(const settings of [{graphicsStyle:'2d'},{highContrast:true}]) {
    const shot=render('classic',{facing:'down'},settings);
    assert.ok(shot.ellipses.length>10);
    assert.deepEqual(shot.images,[]);
    assert.deepEqual(shot.texts,[]);
  }
  assert.equal(requests.size,0);
});

test('export waits for a usable portrait when its full resolution sheet fails', async t => {
  const requests = setup(t);
  let finished = false;
  const exportReady = prepareResultPortrait('tabby').then(() => { finished = true; });
  await Promise.resolve();
  assert.equal(finished, false);
  requests.get('tabby/portraits.webp').onerror();
  await Promise.resolve();
  assert.equal(finished, false);
  const first = requests.get('tabby/first-poses.webp');
  await first.onload();
  await exportReady;
  assert.equal(render('tabby', null).images[0][0], first);
});
