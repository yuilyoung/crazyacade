import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ORB_SKINS } from '../public/cosmetics.js';
import { burstSkin } from '../public/orb-sound.js';
import { createAudioDirector, scheduleMusicBar, scheduleEffect, musicBarDuration } from '../public/audio.js';

// Node has no Web Audio device. This boundary fake enforces AudioParam timing,
// tracks connected signal paths, and lets tests advance audio and wall clocks.
class Parameter {
  constructor(value = 0) { this.value = value; this.events = []; }
  event(kind, value, time) {
    assert.ok(Number.isFinite(value));
    assert.ok(Number.isFinite(time) && time >= 0);
    if (kind === 'exponential') assert.ok(value > 0);
    this.value = value; this.events.push({ kind, value, time }); return this;
  }
  setValueAtTime(value, time) { return this.event('set', value, time); }
  linearRampToValueAtTime(value, time) { return this.event('linear', value, time); }
  exponentialRampToValueAtTime(value, time) { return this.event('exponential', value, time); }
  cancelScheduledValues(time) { this.events = this.events.filter(event => event.time < time); return this; }
}
class AudioNode {
  constructor(context) { this.context = context; this.connections = []; context.nodes.push(this); }
  connect(node) { this.connections.push(node); return node; }
  disconnect() { this.connections = []; }
}
class Source extends AudioNode {
  constructor(context, kind) {
    super(context); this.kind = kind; this.frequency = new Parameter(440);
    this.playbackRate = new Parameter(1); this.stops = []; context.sources.push(this);
  }
  start(time = 0) { assert.ok(Number.isFinite(time) && time >= 0); this.startTime = time; }
  stop(time = 0) {
    assert.ok(Number.isFinite(time) && time >= 0);
    this.stops.push(time); this.stopTime = time;
    if (time <= this.context.currentTime) this.onended?.();
  }
}
class AudioContextFake {
  static instances = [];
  constructor() {
    this.state = 'suspended'; this.currentTime = 0; this.sampleRate = 8000;
    this.nodes = []; this.sources = []; this.destination = new AudioNode(this);
    AudioContextFake.instances.push(this);
  }
  createGain() { const node = new AudioNode(this); node.gain = new Parameter(1); return node; }
  createOscillator() { return new Source(this, 'oscillator'); }
  createBufferSource() { return new Source(this, 'noise'); }
  createBiquadFilter() { const node = new AudioNode(this); node.frequency = new Parameter(350); node.Q = new Parameter(1); return node; }
  createBuffer(channels, length, sampleRate) {
    assert.ok(Number.isInteger(length) && length > 0 && sampleRate > 0);
    const samples = Array.from({ length: channels }, () => new Float32Array(length));
    return { getChannelData: channel => samples[channel], duration: length / sampleRate };
  }
  async resume() { this.state = 'running'; }
  async close() { this.state = 'closed'; }
  advance(time) {
    this.currentTime = time;
    for (const source of this.sources) if (!source.ended && source.stopTime <= time) {
      source.ended = true; source.onended?.();
    }
  }
}
function environment(t, Constructor = AudioContextFake) {
  AudioContextFake.instances = [];
  const originals = Object.fromEntries(['AudioContext', 'webkitAudioContext'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  Object.defineProperty(globalThis, 'AudioContext', { configurable: true, writable: true, value: Constructor });
  Object.defineProperty(globalThis, 'webkitAudioContext', { configurable: true, writable: true, value: undefined });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => {
    for (const [key, descriptor] of Object.entries(originals)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  return { tick(time) {
    AudioContextFake.instances.at(-1)?.advance(time);
    t.mock.timers.tick(25);
  } };
}
function reaches(source, destination, visited = new Set()) {
  if (source === destination) return true;
  if (visited.has(source)) return false;
  visited.add(source);
  return source.connections.some(node => reaches(node, destination, visited));
}

test('audio profile selection is allowlisted and never unlocks or enables playback', t => {
  environment(t);
  const director = createAudioDirector();
  assert.equal(director.state.profile, 'bright');
  director.setProfile('soft');
  assert.equal(director.state.profile, 'soft');
  director.setProfile('unknown'); director.setProfile(null);
  assert.equal(director.state.profile, 'soft');
  director.setScene('battle'); director.playEffect('rescue');
  assert.equal(director.state.effectsEnabled, false);
  assert.equal(director.state.musicEnabled, false);
  assert.equal(AudioContextFake.instances.length, 0);
  director.dispose(); director.setProfile('bright');
  assert.equal(director.state.profile, 'soft');
});

test('soft profile filters both live channels and attenuates output without changing user volumes or starting notes', async t => {
  environment(t); const director = createAudioDirector(); t.after(() => director.dispose());
  await director.setMusicEnabled(true); await director.setEffectsEnabled(true);
  director.setMusicVolume(.5); director.setEffectsVolume(.8);
  director.playEffect('rescue');
  const context = AudioContextFake.instances[0], sources = [...context.sources];
  const masters = context.nodes.filter(node => node.gain && node.connections.includes(context.destination));
  const musicMaster = masters.find(node => reaches(sources[0], node));
  const effectsMaster = masters.find(node => node !== musicMaster);
  director.setProfile('soft');
  assert.equal(context.sources.length, sources.length);
  assert.equal(director.state.musicVolume, .5); assert.equal(director.state.effectsVolume, .8);
  assert.ok(musicMaster.gain.value > 0 && musicMaster.gain.value < .5);
  assert.ok(effectsMaster.gain.value > 0 && effectsMaster.gain.value < .8);
  const filters = context.nodes.filter(node => node.type === 'lowpass' && masters.some(master => node.connections.includes(master)));
  assert.equal(filters.length, 2);
  assert.ok(filters.every(node => node.frequency.value <= 1800 && node.Q.value <= .71));
  assert.ok(sources.every(source => filters.some(filter => reaches(source, filter))));
  director.setHidden(true); director.setProfile('bright');
  assert.equal(context.sources.length, sources.length);
  assert.ok(masters.every(master => master.gain.value === 0));
  director.setHidden(false);
  assert.equal(musicMaster.gain.value, .5); assert.equal(effectsMaster.gain.value, .8);
  assert.ok(filters.every(filter => filter.type === 'allpass'));
});

test('soft synthesis lengthens note attacks and replaces piercing highpass percussion with lowpass noise', () => {
  for (const schedule of [
    (context, profile) => scheduleEffect(context, context.destination, 'item', 1, profile),
    (context, profile) => scheduleMusicBar(context, context.destination, 1, 0, 'battle', profile),
  ]) {
    const bright = new AudioContextFake(), soft = new AudioContextFake();
    schedule(bright, 'bright'); schedule(soft, 'soft');
    assert.equal(bright.sources.length, soft.sources.length);
    const attackTimes = context => context.nodes.filter(node => node.gain).map(node => {
      const start = node.gain.events.find(event => event.kind === 'set');
      const attack = node.gain.events.find(event => event.kind === 'linear' && event.value > 0);
      return attack.time - start.time;
    });
    const brightAttacks = attackTimes(bright), softAttacks = attackTimes(soft);
    assert.ok(softAttacks.every((attack, i) => attack > brightAttacks[i]));
    for (const source of soft.sources.filter(source => source.kind === 'noise')) {
      const filter = source.connections[0];
      assert.equal(filter.type, 'lowpass');
      assert.ok(filter.frequency.value <= 1200);
    }
  }
});

test('changing profile after a device interruption does not restart the music scheduler', async t => {
  environment(t); const director = createAudioDirector(); t.after(() => director.dispose());
  await director.setMusicEnabled(true);
  const context = AudioContextFake.instances[0], count = context.sources.length;
  context.state = 'interrupted'; context.onstatechange?.();
  context.state = 'running';
  director.setProfile('soft');
  assert.equal(context.sources.length, count);
  context.onstatechange?.();
  assert.ok(context.sources.length > count);
});

test('audio stays silent and creates no context before explicit enable', t => {
  environment(t);
  const director = createAudioDirector();
  assert.equal(director.state.effectsEnabled, false);
  assert.equal(director.state.musicEnabled, false);
  assert.equal(director.state.available, true);
  director.setScene('battle'); director.playEffect('bomb'); director.setHidden(true); director.setHidden(false);
  director.setMusicVolume(.2); director.setEffectsVolume(.4);
  assert.equal(AudioContextFake.instances.length, 0);
  director.dispose();
});

test('music and effects have independent gains and muting cancels their future sources', async t => {
  const clock = environment(t); const director = createAudioDirector(); t.after(() => director.dispose());
  await director.setMusicEnabled(true);
  await director.setEffectsEnabled(true);
  const context = AudioContextFake.instances[0];
  const musicSources = [...context.sources];
  director.playEffect('rescue');
  const effectSources = context.sources.slice(musicSources.length);
  assert.ok(musicSources.length > 0 && effectSources.length > 0);
  const masters = context.nodes.filter(node => node.gain && node.connections.includes(context.destination));
  assert.equal(masters.length, 2);
  const musicMaster = masters.find(node => reaches(musicSources[0], node));
  const effectsMaster = masters.find(node => reaches(effectSources[0], node));
  assert.notEqual(musicMaster, effectsMaster);
  director.setMusicVolume(.19); director.setEffectsVolume(.73);
  assert.equal(musicMaster.gain.value, .19); assert.equal(effectsMaster.gain.value, .73);
  director.setMusicVolume(-1); director.setEffectsVolume(2);
  assert.equal(musicMaster.gain.value, 0); assert.equal(effectsMaster.gain.value, 1);
  director.setMusicVolume(Number.NaN); director.setEffectsVolume(Number.POSITIVE_INFINITY);
  assert.ok(Number.isFinite(musicMaster.gain.value) && Number.isFinite(effectsMaster.gain.value));
  await director.setMusicEnabled(false);
  assert.ok(musicSources.every(source => source.stopTime === 0));
  assert.ok(effectSources.every(source => source.stopTime > 0));
  assert.equal(effectsMaster.gain.value, 1);
  await director.setEffectsEnabled(false);
  assert.ok(effectSources.every(source => source.stopTime === 0));
  assert.equal(effectsMaster.gain.value, 0);
  const finalCount = context.sources.length; clock.tick(10);
  assert.equal(context.sources.length, finalCount);
});

test('hidden tabs cancel scheduled sound and resume only the enabled music channel', async t => {
  const clock = environment(t); const director = createAudioDirector(); t.after(() => director.dispose());
  await director.setMusicEnabled(true); await director.setEffectsEnabled(true);
  director.playEffect('wave'); const context = AudioContextFake.instances[0];
  const initialCount = context.sources.length;
  director.setHidden(true);
  assert.ok(context.sources.every(source => source.stopTime === 0));
  director.playEffect('item'); clock.tick(10);
  assert.equal(context.sources.length, initialCount);
  assert.equal(director.state.musicEnabled, true);
  director.setHidden(false); await Promise.resolve();
  assert.ok(context.sources.length > initialCount);
  assert.ok(context.sources.slice(initialCount).every(source => source.startTime >= 10));
  director.setHidden(true); await director.setMusicEnabled(false);
  const stoppedCount = context.sources.length;
  director.setHidden(false); await Promise.resolve(); clock.tick(11);
  assert.equal(context.sources.length, stoppedCount);
});

test('scene changes cancel the old phrase and long timer stalls do not schedule a backlog', async t => {
  const clock = environment(t); const director = createAudioDirector(); t.after(() => director.dispose());
  await director.setMusicEnabled(true); const context = AudioContextFake.instances[0];
  const lobbySources = [...context.sources]; director.setScene('battle');
  assert.ok(lobbySources.every(source => source.stopTime === 0));
  const oldCount = context.sources.length; clock.tick(50);
  const resumed = context.sources.slice(oldCount);
  assert.ok(resumed.length > 0 && resumed.length < 100);
  assert.ok(resumed.every(source => source.startTime >= 50));
  assert.ok(musicBarDuration('battle') < musicBarDuration('lobby'));
  assert.ok(musicBarDuration('result') > musicBarDuration('lobby'));
});

test('browser audio interruptions clear queued notes and resume enabled music without a backlog', async t => {
  const clock = environment(t); const director = createAudioDirector(); t.after(() => director.dispose());
  await director.setMusicEnabled(true); await director.setEffectsEnabled(true);
  director.playEffect('rescue');
  const context = AudioContextFake.instances[0], interruptedSources = [...context.sources];
  context.state = 'interrupted'; context.onstatechange?.(); clock.tick(.2);
  assert.ok(interruptedSources.every(source => source.stopTime === 0));
  context.currentTime = 8; context.state = 'running'; context.onstatechange?.();
  const resumed = context.sources.slice(interruptedSources.length);
  assert.ok(resumed.length > 0 && resumed.length < 100);
  assert.ok(resumed.every(source => source.startTime >= 8));
  await director.setMusicEnabled(false);
  const mutedCount = context.sources.length;
  context.state = 'suspended'; context.onstatechange?.();
  context.state = 'running'; context.onstatechange?.(); clock.tick(10);
  assert.equal(context.sources.length, mutedCount);
  director.dispose();
  assert.equal(context.onstatechange, null);
});

test('disposal during a pending browser unlock cannot start audio later', async t => {
  let resume;
  class DelayedContext extends AudioContextFake {
    resume() { return new Promise(resolve => { resume = () => { this.state = 'running'; resolve(); }; }); }
  }
  const clock = environment(t, DelayedContext); const director = createAudioDirector();
  const enabling = director.setMusicEnabled(true);
  director.dispose(); resume(); await enabling;
  assert.equal(director.state.musicEnabled, false);
  clock.tick(10);
  assert.equal(AudioContextFake.instances[0].sources.length, 0);
  await director.setEffectsEnabled(true);
  director.playEffect('bomb'); director.setHidden(false);
  assert.equal(AudioContextFake.instances.length, 1);
});

test('unsupported audio and rejected browser unlocks leave controls safely disabled', async t => {
  environment(t, undefined);
  // Explicitly remove the optional browser constructor (the helper has a default).
  globalThis.AudioContext = undefined;
  const unsupported = createAudioDirector();
  assert.equal(unsupported.state.available, false);
  await unsupported.setEffectsEnabled(true); await unsupported.setMusicEnabled(true);
  unsupported.playEffect('item'); unsupported.dispose();
  assert.equal(unsupported.state.effectsEnabled, false);
  class RejectedContext extends AudioContextFake { async resume() { throw new Error('denied'); } }
  globalThis.AudioContext = RejectedContext;
  const rejected = createAudioDirector();
  await rejected.setMusicEnabled(true);
  assert.equal(rejected.state.available, false);
  assert.equal(rejected.state.musicEnabled, false);
  rejected.dispose();
});

test('audio device construction or scheduling failure cannot escape into gameplay', async t => {
  const clock = environment(t, class { constructor() { throw new Error('device unavailable'); } });
  const noDevice = createAudioDirector();
  await noDevice.setEffectsEnabled(true);
  assert.equal(noDevice.state.available, false);
  noDevice.playEffect('item'); noDevice.dispose();
  globalThis.AudioContext = AudioContextFake;
  const director = createAudioDirector(); t.after(() => director.dispose());
  await director.setEffectsEnabled(true); await director.setMusicEnabled(true);
  const context = AudioContextFake.instances[0];
  context.createOscillator = () => { throw new Error('device disconnected'); };
  director.playEffect('bomb');
  assert.equal(director.state.available, false);
  assert.equal(director.state.effectsEnabled, false);
  assert.equal(director.state.musicEnabled, false);
  assert.ok(context.sources.every(source => source.stopTime === 0));
  const count = context.sources.length; clock.tick(10);
  assert.equal(context.sources.length, count);
});

test('eight music bars schedule connected finite notes, soft envelopes and varied phrases', () => {
  const phrases = [];
  for (const scene of ['lobby', 'battle', 'result']) {
    for (let bar = 0; bar < 8; bar++) {
      const context = new AudioContextFake(); const start = 3;
      const sources = scheduleMusicBar(context, context.destination, start, bar, scene);
      assert.ok(sources.length >= 10);
      assert.ok(sources.some(source => source.kind === 'noise'));
      assert.ok(sources.every(source => reaches(source, context.destination)));
      assert.ok(sources.every(source => source.startTime >= start && source.startTime < start + musicBarDuration(scene)));
      assert.ok(sources.every(source => source.stopTime > source.startTime && source.stopTime <= start + musicBarDuration(scene) + .5));
      for (const node of context.nodes.filter(node => node.gain)) {
        assert.ok(node.gain.events.every(event => event.value >= 0 && event.value <= .3));
      }
      if (scene === 'lobby') phrases.push(sources.filter(source => source.kind === 'oscillator').map(source => source.frequency.events.map(event => event.value)).flat().join(','));
      context.advance(10);
      assert.ok(sources.every(source => source.connections.length === 0));
    }
  }
  assert.ok(new Set(phrases).size >= 6);
});

test('effects are short, distinct, connected sounds and movement is quieter than rewards', () => {
  const signatures = new Set(); const peaks = {};
  const kinds = ['move', 'bomb', 'nearbyBomb', 'fuse', 'wave', 'chain', 'item', 'pickup-orb', 'pickup-wave',
    'pickup-dash', 'pickup-dart', 'pickup-pin', 'dart', 'needle', 'guard', 'rescue-call', 'rescue', 'enter', 'victory', 'defeat', 'draw'];
  for (const kind of kinds) {
    const context = new AudioContextFake(); const sources = scheduleEffect(context, context.destination, kind, 2);
    assert.ok(sources.length > 0);
    assert.ok(sources.every(source => reaches(source, context.destination)));
    assert.ok(sources.every(source => source.startTime >= 2 && source.stopTime <= 4));
    peaks[kind] = Math.max(...context.nodes.filter(node => node.gain).flatMap(node => node.gain.events.map(event => event.value)));
    signatures.add(sources.map(source => `${source.kind}:${source.frequency.events.map(event => event.value)}:${source.startTime}`).join('|'));
    context.advance(5); assert.ok(sources.every(source => source.connections.length === 0));
  }
  assert.equal(signatures.size, kinds.length);
  assert.ok(peaks.nearbyBomb < peaks.bomb);
  assert.ok(peaks.move < peaks.item && peaks.move < peaks.rescue);
  const context = new AudioContextFake();
  assert.deepEqual(scheduleEffect(context, context.destination, 'unknown', 0), []);
  const firstNoise = scheduleEffect(context, context.destination, 'wave', 0).find(source => source.kind === 'noise').buffer.getChannelData(0);
  const otherContext = new AudioContextFake();
  const secondNoise = scheduleEffect(otherContext, otherContext.destination, 'wave', 0).find(source => source.kind === 'noise').buffer.getChannelData(0);
  assert.deepEqual(firstNoise, secondNoise);
  assert.ok(firstNoise.some(value => value !== 0));
});

test('each battle map has a distinct score and bar duration',()=>{
  const signatures=new Set(),durations=new Set();
  for(const map of ['garden','lagoon','candy','harbor','festival','canal']) {
    const ctx=new AudioContextFake();
    const sources=scheduleMusicBar(ctx,ctx.destination,1,0,'battle','bright',map);
    signatures.add(JSON.stringify(sources.map(s=>[s.type,s.frequency.events,s.startTime])));
    durations.add(musicBarDuration('battle',map));
  }
  assert.equal(signatures.size,6);assert.equal(durations.size,6);
});

test('capture escape and wall collision each synthesize a bounded distinctive effect',()=>{
  const signatures=new Set();
  for(const kind of ['capture','escape','wall']) {
    const ctx=new AudioContextFake();const sources=scheduleEffect(ctx,ctx.destination,kind,1);
    assert.ok(sources.length>0 && sources.length<=8);
    assert.ok(sources.every(s=>s.stopTime<=2));
    signatures.add(JSON.stringify(sources.map(s=>[s.kind,s.frequency.events,s.startTime])));
  }
  assert.equal(signatures.size,3);
});

test('map configuration never unlocks audio and map changes cancel the old music',async t=>{
  environment(t);const audio=createAudioDirector();
  assert.equal(typeof audio.setMap,'function');
  audio.setMap('lagoon');assert.equal(AudioContextFake.instances.length,0);
  await audio.setMusicEnabled(true);audio.setScene('battle');
  const ctx=AudioContextFake.instances.at(-1),before=ctx.sources.slice();
  audio.setMap('candy');
  assert.ok(before.every(s=>s.stops.includes(ctx.currentTime)));
  assert.equal(audio.state.mapId,'candy');
  audio.setMap('unknown');assert.equal(audio.state.mapId,'garden');audio.dispose();
});

test('a gesture retries a temporary OS audio denial without replacing the device or unmuting a channel', async t => {
  class Interrupted extends AudioContextFake {
    attempts = 0;
    async resume() {
      if (this.attempts++ === 0) throw new DOMException('tap again', 'NotAllowedError');
      this.state = 'running';
    }
  }
  environment(t, Interrupted);
  const audio = createAudioDirector(); t.after(() => audio.dispose());
  await audio.setMusicEnabled(true);
  const device = AudioContextFake.instances.at(-1);
  assert.ok(audio.state.available);
  assert.equal(device.sources.length, 0);
  audio.resumeOnGesture();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(device.state, 'running');
  assert.ok(device.sources.length > 0);
  assert.equal(audio.state.effectsEnabled, false);
});

test('lobby and harbor each have their own lead rhythm', () => {
  function lead(scene, map) {
    const context = new AudioContextFake(), beat = musicBarDuration(scene, map) / 4;
    const sources = scheduleMusicBar(context, context.destination, 1, 0, scene, 'bright', map);
    return sources.slice(0, 8).filter((_, index) => index % 2 === 0)
      .map(source => Math.round((source.startTime - 1) / beat * 100));
  }
  assert.notDeepEqual(lead('lobby', 'garden'), lead('battle', 'garden'));
  assert.notDeepEqual(lead('battle', 'harbor'), lead('battle', 'garden'));
  assert.deepEqual(lead('lobby', 'garden'), lead('lobby', 'harbor'));
});

test('live music slices match the complete bar while limiting each scheduled group', () => {
  const signature = sources => sources.map(source => [
    source.kind, source.type, source.startTime.toFixed(5), source.stopTime.toFixed(5),
    source.frequency.events.map(event => event.value).join(',')
  ].join('|')).sort();
  for (const [scene, map] of [['lobby', 'garden'], ['battle', 'festival'], ['battle', 'harbor'], ['result', 'garden']]) {
    const context = new AudioContextFake();
    const full = scheduleMusicBar(context, context.destination, 1, 1, scene, 'bright', map);
    const sliced = [];
    for (let step = 0; step < 16; step++) {
      const when = 1 + step * musicBarDuration(scene, map) / 16;
      const group = scheduleMusicBar(context, context.destination, when, 1, scene, 'bright', map, step);
      assert.ok(group.length <= 7);
      sliced.push(...group);
    }
    assert.deepEqual(signature(sliced), signature(full));
  }
});

test('enabled effects decode the splash bank once and use one stoppable source per cue', async t => {
  let requests = 0;
  const buffer = { duration: 2.4 };
  class CachedContext extends AudioContextFake {
    async decodeAudioData() { return buffer; }
    createBufferSource() {
      const source = super.createBufferSource(), start = source.start.bind(source);
      source.start = (when, offset, duration) => { source.slice = [offset, duration]; start(when); };
      return source;
    }
  }
  environment(t, CachedContext);
  t.mock.method(globalThis, 'fetch', async url => {
    requests++;
    assert.ok(url.pathname.endsWith('/assets/audio/water-bursts.wav'));
    return { ok: true, arrayBuffer: async () => new ArrayBuffer(0) };
  });
  const director = createAudioDirector(); t.after(() => director.dispose());
  assert.equal(requests, 0);
  await director.setMusicEnabled(true);
  assert.equal(requests, 0);
  await director.setMusicEnabled(false);
  await director.setEffectsEnabled(true);
  await new Promise(resolve => setImmediate(resolve));
  const context = CachedContext.instances[0];
  const before = context.nodes.length;
  director.playEffect('wave');
  director.setProfile('soft');
  director.playEffect('chain');
  assert.equal(context.nodes.length - before, 2);
  const [single, chain] = context.sources.slice(-2);
  assert.equal(single.buffer, buffer);
  assert.deepEqual(single.slice, [0, .37]);
  assert.ok(Math.abs(chain.slice[0] - 1.8) < .00001);
  assert.equal(chain.slice[1], .52);
  await director.setEffectsEnabled(false);
  assert.equal(chain.connections.length, 0);
  await director.setEffectsEnabled(true);
  assert.equal(requests, 1);
});

test('resuming an initially denied effects device warms the splash bank once', async t => {
  class Interrupted extends AudioContextFake {
    attempts = 0;
    async resume() {
      if (this.attempts++ === 0) throw new DOMException('tap again', 'NotAllowedError');
      this.state = 'running';
    }
    async decodeAudioData() { return { duration: 2.4 }; }
  }
  environment(t, Interrupted);
  const request = t.mock.method(globalThis, 'fetch', async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) }));
  const audio = createAudioDirector(); t.after(() => audio.dispose());
  await audio.setEffectsEnabled(true);
  assert.equal(request.mock.callCount(), 0);
  audio.resumeOnGesture();
  await new Promise(resolve => setImmediate(resolve));
  const device = AudioContextFake.instances.at(-1);
  assert.equal(request.mock.callCount(), 1);
  audio.playEffect('wave');
  assert.equal(device.sources.length, 1);
  audio.resumeOnGesture();
  assert.equal(request.mock.callCount(), 1);
});


test('every catalog skin has distinct single and chain cues in both levels of the mix', async () => {
  const designs = new Set();
  for (const { id } of ORB_SKINS) {
    assert.equal(burstSkin(id), id);
    const file = id === 'bubble' ? 'water-bursts.wav' : `burst-${id}.wav`;
    const wav = await readFile(new URL(`../public/assets/audio/${file}`, import.meta.url));
    const rate = wav.readUInt32LE(24), size = Math.round(.6 * rate);
    assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
    assert.equal(wav.readUInt16LE(22), 1);
    assert.equal(wav.length, 44 + 8 * size);
    const levels = [];
    for (let slot = 0; slot < 4; slot++) {
      let sum = 0, peak = 0;
      for (let i = 0; i < size; i++) {
        const sample = wav.readInt16LE(44 + (slot * size + i) * 2) / 32768;
        sum += sample * sample;
        peak = Math.max(peak, Math.abs(sample));
      }
      levels.push(Math.sqrt(sum / size));
      assert.ok(peak > .04 && peak < .95, `${id} slot ${slot} should be audible and have headroom`);
    }
    assert.ok(levels[2] < levels[0] && levels[3] < levels[1], `${id} soft profile`);
    for (const kind of ['wave', 'chain']) {
      const ctx = new AudioContextFake();
      const notes = scheduleEffect(ctx, ctx.destination, kind, 0, 'bright', id);
      const score = JSON.stringify(notes.map(source => [source.type, source.startTime, source.stopTime,
        source.frequency.events.map(event => event.value)]));
      assert.ok(!designs.has(score), `${id} ${kind} has a unique motif`);
      designs.add(score);
      assert.ok(notes.length <= 12 && notes.every(source => source.stopTime <= .525));
    }
  }
});

test('themed banks warm once per observed skin and cached chains use one source across the mix', async t => {
  class Decoding extends AudioContextFake {
    async decodeAudioData(bytes) { return { duration: 2.4, id: bytes }; }
  }
  environment(t, Decoding);
  const fetch = t.mock.method(globalThis, 'fetch', async url => ({
    ok: true, arrayBuffer: async () => url.pathname.split('/').at(-1)
  }));
  const director = createAudioDirector(); t.after(() => director.dispose());
  director.warmOrbSkin('star');
  assert.equal(fetch.mock.callCount(), 0);
  await director.setEffectsEnabled(true);
  director.warmOrbSkin('star'); director.warmOrbSkin('star'); director.warmOrbSkin('unknown');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(fetch.mock.callCount(), 2);
  const ctx = Decoding.instances[0], count = ctx.nodes.length;
  director.playEffect('chain', 'star');
  director.playEffect('chain', 'duck');
  assert.equal(ctx.nodes.length, count + 1, 'all themes share the chain debounce');
  assert.equal(ctx.sources.at(-1).buffer.id, 'burst-star.wav');
  director.setHidden(true);
  director.warmOrbSkin('saturn');
  assert.equal(fetch.mock.callCount(), 2);
});
