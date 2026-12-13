import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPreferences } from '../public/preferences.js';

function memoryStorage(initial) {
  const values = new Map(initial ? [['popPop:playPreferences', initial]] : []);
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
}

test('saved bindings, accessibility options and mobile camera preference survive a new visit', () => {
  const storage = memoryStorage(), preferences = createPreferences(storage);
  assert.equal(preferences.value.mobileOverview, false);
  preferences.update({ bindings: { ...preferences.value.bindings, up: 'KeyI' }, highContrast: true, leftHanded: true, mobileOverview: true });
  const restored = createPreferences(storage).value;
  assert.equal(restored.bindings.up, 'KeyI');
  assert.equal(restored.highContrast, true);
  assert.equal(restored.leftHanded, true);
  assert.equal(restored.mobileOverview, true);
  restored.bindings.up = 'KeyG';
  assert.equal(preferences.value.bindings.up, 'KeyI');
});

test('mobile controls default to arrows even after a joystick-only visit, and preserve independent choices', () => {
  const storage = memoryStorage(JSON.stringify({ stickSpeed: 'slow', movementMode: 'step' }));
  const prefs = createPreferences(storage);
  assert.equal(prefs.value.touchControl, 'arrows');
  prefs.update({touchControl: 'stick'});
  const reloaded = createPreferences(storage);
  assert.equal(reloaded.value.touchControl, 'stick');
  reloaded.update({touchControl:'arrows'});
  assert.equal(createPreferences(storage).value.touchControl, 'arrows');
  assert.equal(reloaded.value.stickSpeed, 'slow');
  assert.equal(reloaded.value.movementMode, 'step');
  assert.equal(reloaded.update({touchControl: 'broken'}).touchControl, 'arrows');
  assert.equal(reloaded.reset().touchControl, 'arrows');
});

test('joystick pace defaults to normal and survives a reload independently of keyboard bindings', () => {
  const storage = memoryStorage();
  const preferences = createPreferences(storage);
  assert.equal(preferences.value.stickSpeed, 'normal');
  for (const stickSpeed of ['slow', 'fast', 'normal']) {
    preferences.update({stickSpeed});
    assert.equal(createPreferences(storage).value.stickSpeed, stickSpeed);
  }
  assert.equal(preferences.update({stickSpeed:'unsupported'}).stickSpeed, 'normal');
});

test('denied reads and writes retain choices in memory and reset works', () => {
  const preferences = createPreferences({ getItem() { throw Error('denied'); }, setItem() { throw Error('denied'); } });
  preferences.update({ highContrast: true, leftHanded: true, bindings: { ...preferences.value.bindings, bomb: 'Digit1' } });
  assert.equal(preferences.value.bindings.bomb, 'Digit1');
  assert.equal(preferences.value.highContrast, true);
  const reset = preferences.reset();
  assert.equal(reset.bindings.bomb, 'Space');
  assert.equal(reset.highContrast, false);
  assert.equal(reset.leftHanded, false);
});

test('corrupt storage cannot activate options or retain duplicate shortcuts', () => {
  for (const serialized of ['{broken', 'null', '[]', '{"highContrast":"false","leftHanded":1,"bindings":{"up":"KeyI"}}',
    '{"bindings":{"up":"KeyW","down":"KeyS","left":"KeyA","right":"KeyD","bomb":"Space","dart":"Space"}}']) {
    const value = createPreferences(memoryStorage(serialized)).value;
    assert.equal(value.bindings.up, 'KeyW');
    assert.equal(value.bindings.dart, 'KeyF');
    assert.equal(value.highContrast, false);
    assert.equal(value.leftHanded, false);
  }
});

test('an invalid binding update leaves the previously working settings intact', () => {
  const preferences = createPreferences(memoryStorage());
  preferences.update({ highContrast: true });
  assert.throws(() => preferences.update({ bindings: { ...preferences.value.bindings, up: 'KeyF' } }), /키|key|binding/i);
  assert.equal(preferences.value.highContrast, true);
  assert.equal(preferences.value.bindings.up, 'KeyW');
});

test('display, movement and cosmetic settings survive reload without leaking mutable loadout', () => {
  const storage = memoryStorage(), preferences = createPreferences(storage);
  const patch = { quality: 'high', fontScale: 130, effects: 'minimal', captions: false, itemStyle: 'garden', focus: true, movementMode: 'step',
    loadout: { characterId: 'bibi', skinId: 'astronaut', orbSkinId: 'duck', practiceItemId: 'dash' } };
  preferences.update(patch);
  const restored = createPreferences(storage).value;
  for (const key of Object.keys(patch)) assert.deepEqual(restored[key], patch[key]);
  restored.loadout.orbSkinId = 'star';
  assert.equal(preferences.value.loadout.orbSkinId, 'duck');
  preferences.update({ loadout: { skinId: 'bee' } });
  assert.deepEqual(preferences.value.loadout, { characterId: 'bibi', skinId: 'bee', orbSkinId: 'duck', practiceItemId: 'dash' });
});

test('persisted settings use explicit allowlists and defaults with storage unavailable', () => {
  const storage = memoryStorage(JSON.stringify({ quality: 'ultra', fontScale: 999, effects: 'flash', captions: 0, itemStyle: 'html', focus: 'yes', movementMode: 'turbo',
    loadout: { characterId: 'unknown', skinId: 'unknown', orbSkinId: 'unknown', practiceItemId: 'unknown', secret: 'discard' }, secret: 'discard' }));
  const defaults = createPreferences(memoryStorage()).value;
  assert.deepEqual(createPreferences(storage).value, defaults);
  assert.equal(defaults.quality, 'auto'); assert.equal(defaults.fontScale, 100);
  assert.equal(defaults.effects, 'full'); assert.equal(defaults.captions, true);
  assert.deepEqual(defaults.loadout, { characterId: 'momo', skinId: 'classic', orbSkinId: 'bubble', practiceItemId: 'none' });
  const denied = createPreferences({ getItem() { throw Error('denied'); }, setItem() { throw Error('denied'); } });
  denied.update({ quality: 'low', effects: 'calm', loadout: { orbSkinId: 'star' } });
  assert.equal(denied.value.quality, 'low'); assert.equal(denied.value.effects, 'calm');
  assert.equal(denied.value.loadout.orbSkinId, 'star');
  assert.deepEqual(denied.reset(), defaults);
});

test('legacy loadouts start unequipped and can select and remove a free practice item', () => {
  const storage = memoryStorage(JSON.stringify({ loadout: { orbSkinId: 'duck' } }));
  const preferences = createPreferences(storage);
  assert.equal(preferences.value.loadout.practiceItemId, 'none');
  for (const practiceItemId of ['orb', 'wave', 'dash', 'pin', 'dart', 'needle', 'none']) {
    preferences.update({ loadout: { practiceItemId } });
    const { loadout } = createPreferences(storage).value;
    assert.equal(loadout.practiceItemId, practiceItemId);
    assert.equal(loadout.orbSkinId, 'duck');
  }
});

test('legacy six-key storage is upgraded without a collision with a customized G shortcut', () => {
  const bindings = { up: 'KeyG', down: 'KeyS', left: 'KeyA', right: 'KeyD', bomb: 'Space', dart: 'KeyF' };
  const preferences = createPreferences(memoryStorage(JSON.stringify({ bindings })));
  assert.equal(preferences.value.bindings.up, 'KeyG');
  assert.equal(new Set(Object.values(preferences.value.bindings)).size, 7);
});

test('pass guidance defaults on, persists explicit off, ignores nonboolean settings and survives denied storage',()=>{
 const storage=memoryStorage();const preferences=createPreferences(storage);assert.equal(preferences.value.passGuide,true);preferences.update({passGuide:false});assert.equal(createPreferences(storage).value.passGuide,false);
 assert.equal(createPreferences(memoryStorage('{"passGuide":"false"}')).value.passGuide,true);
 const denied=createPreferences({getItem(){throw Error('denied');},setItem(){throw Error('denied');}});denied.update({passGuide:false});assert.equal(denied.value.passGuide,false);assert.equal(denied.reset().passGuide,true);
});

test('character rendering style persists independently of wardrobe and migrates old preferences', () => {
  const saved = memoryStorage(JSON.stringify({ loadout: { skinId: 'bee' } }));
  const preferences = createPreferences(saved);
  assert.equal(preferences.value.graphicsStyle, '3d');
  preferences.update({ graphicsStyle: '2d' });
  assert.equal(createPreferences(saved).value.graphicsStyle, '2d');
  assert.equal(createPreferences(saved).value.loadout.skinId, 'bee');
  assert.equal(preferences.update({ graphicsStyle: 'invalid' }).graphicsStyle, '3d');
});

test('a legacy guest outfit stays on its character across switches, reloads, resets and unrelated changes', () => {
  const storage=memoryStorage(JSON.stringify({loadout:{characterId:'bibi',skinId:'cat',orbSkinId:'duck'}}));
  const prefs=createPreferences(storage);
  assert.equal(prefs.update({loadout:{characterId:'nori'}}).loadout.skinId,'classic');
  prefs.update({loadout:{skinId:'bee'}});
  const external=prefs.value.loadout;
  external.skinsByCharacter.bibi='mint';
  prefs.update({loadout:{practiceItemId:'dash'}});
  const reloaded=createPreferences(storage);
  assert.equal(reloaded.update({loadout:{characterId:'bibi'}}).loadout.skinId,'cat');
  assert.equal(reloaded.update({loadout:{characterId:'nori'}}).loadout.skinId,'bee');
  reloaded.update({loadout:{skinId:'classic'}});
  reloaded.update({loadout:{characterId:'momo'}});
  const {loadout}=reloaded.update({loadout:{characterId:'bibi'}});
  assert.equal(loadout.skinId,'cat');
  assert.equal(loadout.orbSkinId,'duck');
  assert.equal(loadout.practiceItemId,'dash');
  assert.equal(reloaded.update({loadout:{characterId:'nori'}}).loadout.skinId,'classic');
  reloaded.reset();
  assert.equal(createPreferences(storage).update({loadout:{characterId:'bibi'}}).loadout.skinId,'classic');
});
