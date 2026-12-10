import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { CHARACTERS, SKINS } from '../public/cosmetics.js';
import { characterFrame, characterImage, drawCharacterImage, onCharacterSheetReady } from '../public/character-sprites.js';

test('a two-cell gait uses sixteen keyed poses, followed by an immediate planted stance on stop', () => {
  const frames = Array.from({ length: 17 }, (_, i) =>
    characterFrame({ moving: true, walkWeight: 1, walkPhase: i * Math.PI / 4 }, 0, false));
  assert.deepEqual(frames, [...Array.from({ length: 16 }, (_, i) => i + 1), 1]);
  assert.equal(characterFrame({ moving: false, walkWeight: 1, walkPhase: Math.PI }, 0, false), 0);
});

test('a hit, trapped struggle and rescue select their authored poses; reduced motion freezes each status', () => {
  assert.equal(characterFrame({ hit: 0, bubble: true }, 0, false), 19);
  assert.equal(characterFrame({ bubble: true }, 0, false), 17);
  assert.equal(characterFrame({ bubble: true }, 1100, false), 18);
  assert.equal(characterFrame({ rescue: .25 }, 0, false), 20);
  for (const time of [0, 250, 1100]) {
    assert.equal(characterFrame({ bubble: true, hit: 0 }, time, true), 17);
    assert.equal(characterFrame({ moving: true, rescue: .1, walkPhase: 9, walkWeight: 1 }, time, true), 0);
  }
});

test('actors crop their own directional strip and static previews crop the selected portrait', () => {
  const calls = [], ctx = {drawImage(...args) { calls.push(args); }};
  const atlas = {};
  for (const facing of ['down', 'right', 'up', 'left']) {
    drawCharacterImage(ctx, atlas, 'momo', { facing, bubble: true }, 0, true);
  }
  assert.deepEqual(calls.map(row => row.slice(1, 5)), [0, 112, 224, 336].map(y => [1904, y, 112, 112]));
  for (const [index, name] of ['momo', 'nori', 'bibi', 'toto'].entries()) {
    drawCharacterImage(ctx, atlas, name, null, 0, true);
    assert.deepEqual(calls.at(-1), [atlas, index * 384, 0, 384, 384, -32, -32, 64, 64]);
  }
});

test('idle characters blink briefly and freeze in their resting pose with reduced motion', () => {
  assert.equal(characterFrame({}, 3399, false), 0);
  assert.equal(characterFrame({}, 3450, false), 21);
  assert.equal(characterFrame({}, 3510, false), 0);
  assert.equal(characterFrame({}, 3450, true), 0);
  assert.equal(characterFrame({}, 3450, false, 690), 0);
});

test('a static fitting room pose redraws after its sheet decodes and never schedules itself again', async t => {
  let sheet, redraws = 0;
  t.after(() => { delete globalThis.Image; });
  globalThis.Image = class {
    constructor() { sheet = this; }
    async decode() {}
  };
  function paint() {
    redraws++;
    onCharacterSheetReady('nori', paint);
  }
  onCharacterSheetReady('nori', paint);
  assert.equal(characterImage('nori', {}), null);
  await sheet.onload();
  await Promise.resolve();
  assert.equal(characterImage('nori', {}), sheet);
  assert.equal(redraws, 1);
  onCharacterSheetReady('nori', paint);
  await Promise.resolve();
  assert.equal(redraws, 1);
});

test('costumes resolve to separate lazily shared actor and portrait sheets', async t => {
  const paths = [];
  globalThis.Image = class {
    set src(url) { paths.push([new URL(url).pathname, this]); }
    async decode() {}
  };
  t.after(() => { delete globalThis.Image; });
  assert.equal(characterImage('toto', {}, 'bee'), null);
  assert.equal(characterImage('toto', {}, 'raincoat'), null);
  assert.equal(characterImage('momo', null, 'bee'), null);
  for (const [, image] of paths) await image.onload();
  assert.deepEqual(paths.map(([path]) => path.split('/assets/characters/')[1]),
    ['bee/toto.webp', 'raincoat/toto.webp', 'bee/portraits.webp']);
  assert.equal(characterImage('toto', {}, 'raincoat'), paths[1][1]);
  assert.equal(characterImage('nori', null, 'bee'), paths[2][1]);
  assert.equal(paths.length, 3, 'portrait sheets are shared across the four cast members');
});

test('every selectable outfit ships its portrait, four animated casts and matching 3D fitting models', async () => {
  const assets = new URL('../public/assets/characters/', import.meta.url);
  async function assertAtlas(relativePath, width, height) {
    const bytes = await readFile(new URL(relativePath, assets));
    assert.equal(bytes.toString('ascii', 8, 16), 'WEBPVP8X', relativePath);
    assert.deepEqual([bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1], [width, height], relativePath);
  }
  for (const { id: skin } of SKINS) {
    const outfit = skin === 'classic' ? '' : skin + '/';
    await assertAtlas(outfit + 'portraits.webp', 384 * CHARACTERS.length, 384);
    for (const { id: character } of CHARACTERS) {
      await assertAtlas(outfit + character + '.webp', 112 * 22, 112 * 4);
      const model = await readFile(new URL(`models/${skin}/${character}.glb`, assets));
      assert.equal(model.toString('ascii', 0, 4), 'glTF');
      assert.equal(model.readUInt32LE(4), 2);
      assert.equal(model.readUInt32LE(8), model.length);
      const scene = JSON.parse(model.toString('utf8', 20, 20 + model.readUInt32LE(12)));
      assert.ok(scene.meshes.length && scene.materials.length && scene.scenes[scene.scene].nodes.length);
    }
  }
});
