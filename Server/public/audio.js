import { burstSkin, themedBurst } from './orb-sound.js';

// Original score: an eight-bar C-major/pentatonic call-and-response melody.
// The score and sound designs are synthesized here. Splash renders load only after effects are enabled.
const TEMPO = { lobby: 112, battle: 136, result: 104 };
const MAP_MUSIC = Object.freeze({
  garden: {tempo:136,transpose:0,instrument:'triangle'},
  lagoon: {tempo:122,transpose:5,instrument:'sine'},
  candy: {tempo:148,transpose:7,instrument:'triangle'},
  harbor: {tempo:126,transpose:-5,instrument:'sine'},
  festival: {tempo:144,transpose:2,instrument:'triangle'},
  canal: {tempo:130,transpose:3,instrument:'sine'}
});
const mapMusic = id => MAP_MUSIC[id] || MAP_MUSIC.garden;
const MELODY = [
  [[0, 72, .45], [.75, 76, .2], [1, 79, .5], [1.75, 76, .2], [2, 81, .6], [3, 79, .7]],
  [[0, 76, .5], [.75, 79, .2], [1.25, 81, .4], [2, 84, .6], [3, 81, .35], [3.5, 79, .3]],
  [[0, 81, .6], [1, 79, .35], [1.5, 76, .35], [2.25, 74, .35], [3, 76, .65]],
  [[0, 79, .4], [.75, 74, .2], [1.25, 76, .4], [2, 79, .4], [2.75, 74, .2], [3.25, 72, .5]],
  [[0, 76, .3], [.5, 79, .3], [1.25, 84, .55], [2, 81, .4], [2.75, 79, .2], [3.25, 76, .5]],
  [[0, 81, .45], [.75, 84, .25], [1.25, 86, .45], [2, 84, .6], [3, 79, .7]],
  [[0, 77, .4], [.75, 81, .2], [1.25, 79, .4], [2, 76, .4], [2.75, 74, .25], [3.25, 79, .5]],
  [[0, 76, .45], [.75, 74, .2], [1.25, 72, .55], [2.25, 79, .3], [3, 72, .8]]
];
// A spacious pickup and answering descending bells leave room for menu cues.
const LOBBY_MELODY = [
  [[0, 76, .85], [1.5, 79, .38], [2, 81, .64], [3.25, 79, .52]],
  [[.5, 76, .45], [1.25, 72, 1.2], [3, 69, .7]],
  [[0, 77, .75], [1.5, 81, .45], [2.25, 84, .85], [3.5, 81, .3]],
  [[.25, 79, .64], [1.25, 74, .95], [3, 71, .58]],
  [[0, 72, .6], [.75, 76, .4], [1.5, 79, .9], [3.25, 76, .48]],
  [[.5, 81, .65], [1.5, 84, .45], [2.25, 81, .75], [3.5, 79, .25]],
  [[0, 77, .8], [1.5, 76, .5], [2.25, 74, 1.15]],
  [[.25, 71, .65], [1.25, 74, .45], [2, 72, 1.4]]
];
// Harbor's battle-only call and response leaves space between offbeat notes.
const HARBOR_MELODY = [
  [[.5, 72, .32], [1.5, 79, .48], [2.25, 76, .42], [3.25, 74, .55]],
  [[0, 72, .62], [1.25, 76, .32], [2.5, 81, .48], [3.25, 79, .48]],
  [[.5, 77, .32], [1.5, 81, .48], [2.25, 84, .42], [3.25, 81, .55]],
  [[0, 79, .62], [1.25, 74, .32], [2.5, 71, .48], [3.25, 74, .48]],
  [[.5, 76, .32], [1.5, 79, .48], [2.25, 84, .42], [3.25, 79, .55]],
  [[0, 81, .62], [1.25, 84, .32], [2.5, 76, .48], [3.25, 72, .48]],
  [[.5, 77, .32], [1.5, 81, .48], [2.25, 84, .42], [3.25, 81, .55]],
  [[0, 79, .62], [1.25, 74, .32], [2.5, 71, .48], [3.25, 72, .48]]
];
const CHORDS = [[48, 60, 64, 67], [45, 57, 60, 64], [53, 60, 65, 69], [43, 59, 62, 67],
  [48, 60, 64, 67], [45, 57, 60, 64], [53, 60, 65, 69], [43, 59, 62, 67]];
const noiseBuffers = new WeakMap();
const sourceCleanup = new WeakMap();
const normalizeScene = scene => Object.hasOwn(TEMPO, scene) ? scene : 'lobby';
const frequency = note => 440 * 2 ** ((note - 69) / 12);
const safeStart = (context, when) => Math.max(context.currentTime, Number.isFinite(when) ? when : context.currentTime);

// Keep the score and event timing intact. Soft notes round off their attacks;
// percussion loses its highpass hiss, and the director also filters both buses.
function profileVoice(options, profile) {
  if (profile !== 'soft') return options;
  return {
    ...options, attack: Math.max(options.attack ?? .006, .032),
    ...(options.noise ? { highpass: false, cutoff: Math.min(options.cutoff ?? 2400, 1200), level: options.level * .65,
      ...(options.endCutoff ? { endCutoff: Math.min(options.endCutoff, 1200) } : {}) } : {}),
  };
}

export function musicBarDuration(scene = 'lobby', mapId = 'garden') { return 240 / (scene === 'battle' ? mapMusic(mapId).tempo : TEMPO[normalizeScene(scene)]); }

function noiseBuffer(context) {
  let buffer = noiseBuffers.get(context);
  if (!buffer) {
    buffer = context.createBuffer(1, Math.ceil(context.sampleRate * .6), context.sampleRate);
    const samples = buffer.getChannelData(0);
    let seed = 0x23ab19;
    for (let index = 0; index < samples.length; index++) {
      seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
      samples[index] = (seed >>> 0) / 0x80000000 - 1;
    }
    noiseBuffers.set(context, buffer);
  }
  return buffer;
}

function stopSources(sources, when) {
  for (const source of [...sources]) {
    try { source.stop(when); } catch { /* A source can already have ended. */ }
    sourceCleanup.get(source)?.();
  }
  sources.clear?.();
}

function voice(context, destination, { when, duration, level, pitch = 440, endPitch, type = 'sine', noise = false, cutoff = 2400, endCutoff, highpass = false, attack = .006, sustain = 0 }) {
  const nodes = [];
  let source;
  const cleanup = () => { for (const node of nodes) { try { node.disconnect(); } catch { /* Closed audio context. */ } } };
  try {
    source = noise ? context.createBufferSource() : context.createOscillator(); nodes.push(source);
    const envelope = context.createGain(); nodes.push(envelope);
    const end = when + duration;
    envelope.gain.setValueAtTime(0, when);
    envelope.gain.linearRampToValueAtTime(level, when + Math.min(attack, duration / 4));
    if (sustain > 0) envelope.gain.exponentialRampToValueAtTime(level * sustain, when + duration * .65);
    envelope.gain.exponentialRampToValueAtTime(.0001, end - .008);
    envelope.gain.linearRampToValueAtTime(0, end);
    if (noise) {
      source.buffer = noiseBuffer(context);
      const filter = context.createBiquadFilter(); nodes.push(filter);
      filter.type = highpass ? 'highpass' : 'lowpass';
      filter.frequency.setValueAtTime(cutoff, when); filter.Q.value = .6;
      if (endCutoff) filter.frequency.exponentialRampToValueAtTime(endCutoff, end);
      source.connect(filter); filter.connect(envelope);
    } else {
      source.type = type; source.frequency.setValueAtTime(pitch, when);
      if (endPitch) source.frequency.exponentialRampToValueAtTime(endPitch, end);
      source.connect(envelope);
    }
    envelope.connect(destination);
    source.onended = cleanup; sourceCleanup.set(source, cleanup);
    source.start(when); source.stop(end + .005);
    return source;
  } catch (error) {
    if (source) { try { source.stop(); } catch { /* It may not have started. */ } }
    cleanup(); throw error;
  }
}

// Returned nodes include future notes, allowing callers to cancel the whole bar.
export function scheduleMusicBar(context, destination, when, barIndex = 0, scene = 'lobby', profile = 'bright', mapId = 'garden', sixteenth = null) {
  scene = normalizeScene(scene);
  const score = mapMusic(mapId);
  const start = safeStart(context, when), beat = musicBarDuration(scene,mapId) / 4;
  const bar = Number.isFinite(barIndex) ? ((Math.floor(barIndex) % 8) + 8) % 8 : 0;
  const sources = [], chord = CHORDS[bar];
  const melody = scene === 'lobby' ? LOBBY_MELODY : scene === 'battle' && mapId === 'harbor' ? HARBOR_MELODY : MELODY;
  const add = (offset, options) => {
    if (sixteenth !== null && offset * 4 !== sixteenth) return;
    const onset = sixteenth === null ? start + offset * beat : start;
    sources.push(voice(context, destination, profileVoice({
      ...options, when: onset,
      ...(!options.noise && scene === 'battle' ? { pitch: options.pitch * 2 ** (score.transpose / 12), ...(options.type ? { type: score.instrument } : {}) } : {})
    }, profile)));
  };
  try {
    for (const [offset, note, length] of melody[bar]) {
      const duration = length * beat;
      add(offset, { duration, pitch: frequency(note), type: scene === 'lobby' ? 'sine' : 'triangle', level: .17, sustain: .32 });
      if (scene === 'lobby') add(offset, { duration: duration * .56, pitch: frequency(note + 19), level: .027 });
      // A soft octave makes the battle melody sparkle without a harsh square wave.
      if (scene === 'battle') add(offset, { duration: duration * .65, pitch: frequency(note + 12), level: .016 });
    }
    const chordBeats = scene === 'result' ? [0, 2] : [.5, 2.5];
    for (const offset of chordBeats) for (const note of chord.slice(1)) {
      add(offset, { duration: beat * (scene === 'result' ? 1.45 : .65),
        pitch: frequency(note), type: 'triangle', level: .029, attack: .018, sustain: .26 });
    }
    for (const [offset, note] of [[0, chord[0]], [1.5, chord[0] + 7], [2, chord[0]], [3.5, chord[0] + 12]]) {
      add(offset, { duration: beat * .52, pitch: frequency(note), level: .14, sustain: .42 });
    }
    for (const offset of [0, 2]) add(offset, { duration: .11, pitch: 135, endPitch: 48, level: .075 });
    for (const offset of [1, 3]) add(offset, { duration: .09, noise: true, cutoff: 1900, level: .045 });
    const hatBeats = scene === 'battle' ? [0, .5, 1, 1.5, 2, 2.5, 3, 3.5] : [.5, 1.5, 2.5, 3.5];
    for (const offset of hatBeats) add(offset, { duration: .045, noise: true,
      cutoff: Math.min(6500, context.sampleRate * .4), highpass: true, level: scene === 'result' ? .012 : .022 });
    return sources;
  } catch (error) { stopSources(sources, context.currentTime); throw error; }
}

export function scheduleEffect(context, destination, kind, when = context.currentTime, profile = 'bright', orbSkinId = 'bubble') {
  const start = safeStart(context, when), sources = [];
  const add = options => sources.push(voice(context, destination, profileVoice({ when: start, ...options }, profile)));
  const arpeggio = (notes, step, level = .11, duration = .18) => {
    notes.forEach((note, index) => add({ when: start + index * step, duration, pitch: frequency(note), type: 'triangle', level }));
  };
  try {
    if ((kind === 'wave' || kind === 'chain') && burstSkin(orbSkinId) !== 'bubble') {
      themedBurst(orbSkinId, kind === 'chain', (offset, options) => add({ ...options, when: start + offset }));
      return sources;
    }
    switch (kind) {
      case 'enter':
        arpeggio([67, 74, 79], .055, .12, .2); break;
      case 'capture':
        add({duration:.24,pitch:520,endPitch:130,level:.12});
        add({when:start+.08,duration:.2,noise:true,cutoff:850,level:.065});break;
      case 'escape':
        add({duration:.15,noise:true,cutoff:1800,level:.1});
        arpeggio([79,84,88],.055,.09,.2);break;
      case 'rescue-call':
        // A falling two-note call sits just behind the splash attack.
        add({ when: start + .085, duration: .12, pitch: 831, endPitch: 784, type: 'triangle', level: .13, sustain: .48 });
        add({ when: start + .25, duration: .22, pitch: 622, endPitch: 587, type: 'triangle', level: .13, sustain: .36 });
        break;
      case 'wall':
        add({duration:.075,pitch:145,endPitch:75,level:.07});
        add({duration:.045,noise:true,cutoff:550,level:.04});break;
      case 'move': add({ duration: .045, pitch: 250, endPitch: 190, level: .028 }); break;
      case 'bomb':
        // Rubber touching the tile, liquid settling, then a rising air bubble.
        add({ duration: .065, noise: true, cutoff: 1350, endCutoff: 280, level: .12 });
        add({ duration: .16, pitch: 310, endPitch: 92, level: .21, sustain: .19 });
        add({ when: start + .057, duration: .07, pitch: 650, endPitch: 350, level: .078 });
        add({ when: start + .115, duration: .073, pitch: 410, endPitch: 670, level: .06 }); break;
      case 'nearbyBomb':
        add({ duration: .11, pitch: 270, endPitch: 120, level: .075 });
        add({ when: start + .043, duration: .065, pitch: 460, endPitch: 345, level: .033 }); break;
      case 'fuse':
        add({ duration: .068, pitch: 610, endPitch: 755, level: .07 });
        add({ when: start + .11, duration: .075, pitch: 735, endPitch: 890, level: .075 }); break;
      case 'wave':
      case 'chain':
        // Membrane snap, water body and spray break at different instants.
        add({ duration: .09, noise: true, cutoff: 3900, endCutoff: 980, level: .22 });
        add({ duration: .23, pitch: 215, endPitch: 52, level: .25, sustain: .22 });
        add({ when: start + .035, duration: .24, noise: true, cutoff: 590, endCutoff: 3000, attack: .024, level: .17, sustain: .26 });
        add({ when: start + .12, duration: .24, noise: true, cutoff: 2300, endCutoff: 360, level: .10, sustain: .22 });
        for (const [offset, pitch] of [[.085, 735], [.14, 525], [.22, 925]]) {
          add({ when: start + offset, duration: .075, pitch, endPitch: pitch * .58, level: .075 });
        }
        if (kind === 'chain') {
          add({ when: start + .14, duration: .22, pitch: 260, endPitch: 68, level: .21, sustain: .24 });
          add({ when: start + .17, duration: .34, noise: true, cutoff: 2800, level: .16, sustain: .26 });
          arpeggio([79, 86], .1, .055, .25);
        }
        break;
      case 'item': arpeggio([76, 79, 84], .075, .115); break;
      case 'pickup-orb':
        add({ duration: .115, pitch: 175, endPitch: 390, level: .14 });
        arpeggio([72, 79], .082, .095, .13); break;
      case 'pickup-wave': arpeggio([72, 74, 79, 84], .049, .105, .16); break;
      case 'pickup-dash':
        for (const [delay, pitch] of [[0, 235], [.062, 390], [.107, 540]]) {
          add({ when: start + delay, duration: .074, pitch, endPitch: pitch * 1.5, type: 'triangle', level: .104 });
        }
        break;
      case 'pickup-pin': arpeggio([79, 86], .075, .105, .24); break;
      case 'pickup-dart': arpeggio([81, 86, 81], .038, .09, .085); break;
      case 'dart':
        add({ duration: .038, noise: true, cutoff: 2600, endCutoff: 750, level: .11 });
        add({ when: start + .011, duration: .14, pitch: 1370, endPitch: 290, level: .125, type: 'triangle' });
        add({ when: start + .035, duration: .13, noise: true, cutoff: 2100, endCutoff: 490, level: .065 }); break;
      case 'needle':
        add({ duration: .04, noise: true, cutoff: 3000, endCutoff: 640, level: .16 });
        add({ duration: .075, pitch: 890, endPitch: 250, level: .11 });
        arpeggio([76, 83, 88], .061, .095, .18); break;
      case 'guard':
        add({ duration: .21, pitch: 712, endPitch: 645, level: .125, type: 'triangle' });
        add({ when: start + .012, duration: .23, pitch: 1042, endPitch: 967, level: .076 });
        add({ when: start + .049, duration: .15, noise: true, cutoff: 2500, endCutoff: 550, level: .075 }); break;
      case 'rescue': arpeggio([67, 72, 76, 79, 84], .07, .12, .23); break;
      case 'victory':
        arpeggio([72, 76, 79, 84, 79, 84], .115, .11, .27);
        for (const note of [60, 64, 67]) add({ when: start + .58, duration: .52, pitch: frequency(note), level: .035 }); break;
      case 'defeat': arpeggio([72, 69, 65, 60], .14, .09, .3); break;
      case 'draw': arpeggio([72, 76, 74, 79], .12, .09, .22); break;
      case 'result': arpeggio([72, 76, 79, 72], .12, .09, .25); break;
      default: break;
    }
    return sources;
  } catch (error) { stopSources(sources, context.currentTime); throw error; }
}

export function createAudioDirector() {
  const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
  const state = { effectsEnabled: false, musicEnabled: false, effectsVolume: .6, musicVolume: .35, profile: 'bright', mapId: 'garden', available: Boolean(Audio) };
  let context, effectsGain, musicGain, effectsFilter, musicFilter, resumePromise, timer;
  let disposed = false, hidden = false, scene = 'lobby', nextNoteAt = 0, barIndex = 0;
  const musicSources = new Set(), effectsSources = new Set(), lastEffect = new Map();

  function track(sources, collection) {
    for (const source of sources) {
      const cleanup = source.onended;
      source.onended = () => { collection.delete(source); cleanup?.(); };
      collection.add(source);
    }
  }
  function gain(node, value) {
    if (!node || !context) return;
    node.gain.cancelScheduledValues(context.currentTime);
    node.gain.setValueAtTime(value, context.currentTime);
  }
  let sixteenth = 0;
  const burstBuffers = new Map();
  function loadBursts(orbSkinId = 'bubble') {
    const skin = burstSkin(orbSkinId);
    if (disposed || burstBuffers.has(skin) || !context?.decodeAudioData || hidden || !state.effectsEnabled || context.state !== 'running') return;
    burstBuffers.set(skin, null);
    const file = skin === 'bubble' ? 'water-bursts.wav' : `burst-${skin}.wav`;
    void (async () => {
      try {
        const response = await fetch(new URL(`./assets/audio/${file}`, import.meta.url));
        if (disposed || !response.ok) return;
        const buffer = await context.decodeAudioData(await response.arrayBuffer());
        if (!disposed && buffer.duration >= 2.399) burstBuffers.set(skin, buffer);
      } catch { /* The same original design can still play through live synthesis. */ }
    })();
  }

  function playBurst(kind, now, buffer) {
    const slot = (state.profile === 'soft' ? 2 : 0) + (kind === 'chain' ? 1 : 0);
    const source = context.createBufferSource();
    source.buffer = buffer;
    const cleanup = () => source.disconnect();
    source.onended = cleanup;
    sourceCleanup.set(source, cleanup);
    source.connect(effectsFilter);
    source.start(now, slot * .6, kind === 'chain' ? .52 : .37);
    return [source];
  }

  function clearMusic() {
    sixteenth = 0;
    if (timer !== undefined) { globalThis.clearTimeout(timer); timer = undefined; }
    stopSources(musicSources, context?.currentTime || 0);
  }
  function closeContext() {
    if (!context) return;
    context.onstatechange = null;
    if (context.state === 'closed') return;
    try { Promise.resolve(context.close()).catch(() => {}); } catch { /* Browser teardown may already be closing. */ }
  }
  function fail() {
    state.available = state.effectsEnabled = state.musicEnabled = false;
    clearMusic(); stopSources(effectsSources, context?.currentTime || 0);
    try { gain(musicGain, 0); gain(effectsGain, 0); } catch { /* Broken context cannot play. */ }
    try { musicGain?.disconnect(); effectsGain?.disconnect(); musicFilter?.disconnect(); effectsFilter?.disconnect(); } catch { /* Already disconnected. */ }
    closeContext();
  }
  async function unlock() {
    try {
      if (!context) {
        context = new Audio();
        effectsGain = context.createGain(); musicGain = context.createGain();
        effectsGain.gain.value = musicGain.gain.value = 0;
        effectsFilter = context.createBiquadFilter(); musicFilter = context.createBiquadFilter();
        effectsFilter.connect(effectsGain); musicFilter.connect(musicGain);
        effectsGain.connect(context.destination); musicGain.connect(context.destination);
        context.onstatechange = () => {
          if (disposed || !state.available) return;
          if (context.state === 'running') reconcile();
          else {
            // OS/device interruptions may suspend a visible page. Drop queued
            // notes now and start a fresh phrase when the browser resumes audio.
            clearMusic(); stopSources(effectsSources, context.currentTime); lastEffect.clear();
            if (context.state === 'closed') fail();
          }
        };
      }
      if (context.state !== 'running') {
        if (!resumePromise) resumePromise = Promise.resolve(context.resume()).finally(() => { resumePromise = undefined; });
        await resumePromise;
      }
      if (disposed) return false;
      return context.state === 'running';
    } catch (error) {
      // Some mobile browsers require another tap after an OS interruption.
      if (!disposed && error?.name !== 'NotAllowedError') fail();
      return false;
    }
  }
  function pump() {
    if (disposed || hidden || !state.musicEnabled || context?.state !== 'running') return;
    try {
      const now = context.currentTime;
      // Browser timer throttling must never replay all missed bars in one burst.
      if (nextNoteAt < now) {
        // Start a fresh bar after a stalled/background timer, without catching up old notes.
        if (sixteenth !== 0) barIndex++;
        sixteenth = 0;
        nextNoteAt = now + .025;
      }
      while (nextNoteAt < now + .12) {
        track(scheduleMusicBar(context, musicFilter, nextNoteAt, barIndex, scene, state.profile, state.mapId, sixteenth), musicSources);
        nextNoteAt += musicBarDuration(scene, state.mapId) / 16;
        if (++sixteenth === 16) { sixteenth = 0; barIndex++; }
      }
      timer = globalThis.setTimeout(() => { timer = undefined; pump(); }, 25);
    } catch { fail(); }
  }
  function reconcile(startMusic = true) {
    if (!context || disposed) return;
    try {
      if (!hidden && state.effectsEnabled && context.state === 'running') void loadBursts();
      const soft = state.profile === 'soft';
      for (const [filter, cutoff] of [[effectsFilter, 1600], [musicFilter, 1800]]) {
        // Allpass preserves the bright profile's spectrum and avoids rewiring
        // active sources when a player changes their comfort preference.
        filter.type = soft ? 'lowpass' : 'allpass';
        filter.frequency.setValueAtTime(Math.min(soft ? cutoff : context.sampleRate * .45, context.sampleRate * .45), context.currentTime);
        filter.Q.value = .707;
      }
      gain(effectsGain, !hidden && state.effectsEnabled ? state.effectsVolume * (soft ? .6 : 1) : 0);
      gain(musicGain, !hidden && state.musicEnabled ? state.musicVolume * (soft ? .8 : 1) : 0);
      if (startMusic && !hidden && state.musicEnabled && timer === undefined) {
        nextNoteAt = context.currentTime + .025; pump();
      }
    } catch { fail(); }
  }
  async function setEnabled(channel, enabled) {
    if (disposed || !state.available) return false;
    const key = `${channel}Enabled`; state[key] = Boolean(enabled);
    if (!state[key]) {
      if (channel === 'music') clearMusic();
      else { stopSources(effectsSources, context?.currentTime || 0); lastEffect.clear(); }
      reconcile(); return false;
    }
    if (await unlock()) reconcile();
    return state[key] && !disposed;
  }
  function setVolume(channel, value) {
    if (disposed || !Number.isFinite(value)) return;
    state[`${channel}Volume`] = Math.min(1, Math.max(0, value)); reconcile();
  }
  return {
    get state() { return { ...state }; },
    resumeOnGesture() {
      if (!disposed && !hidden && context && context.state !== 'running' && (state.effectsEnabled || state.musicEnabled)) {
        void unlock().then(ok => { if (ok) reconcile(); });
      }
    },
    setEffectsEnabled: enabled => setEnabled('effects', enabled),
    setMusicEnabled: enabled => setEnabled('music', enabled),
    setEffectsVolume: value => setVolume('effects', value),
    setMusicVolume: value => setVolume('music', value),
    setProfile(profile) {
      if (disposed || (profile !== 'bright' && profile !== 'soft')) return false;
      state.profile = profile;
      // Selecting a profile is configuration, never a browser audio unlock.
      reconcile(false); return true;
    },
    warmOrbSkin: loadBursts,
    playEffect(kind, orbSkinId) {
      if (disposed || hidden || !state.effectsEnabled || context?.state !== 'running') return;
      const now = context.currentTime, interval = kind === 'wall' ? .18 : kind === 'wave' ? .12 : .045;
      if (now - (lastEffect.get(kind) ?? -Infinity) < interval || effectsSources.size >= 64) return;
      try {
        const burst = kind === 'wave' || kind === 'chain';
        if (burst) loadBursts(orbSkinId);
        const buffer = burst && burstBuffers.get(burstSkin(orbSkinId));
        const sources = buffer ? playBurst(kind, now, buffer)
          : scheduleEffect(context, effectsFilter, kind, now, state.profile, orbSkinId);
        track(sources, effectsSources);
        lastEffect.set(kind, now);
      } catch { fail(); }
    },
    setMap(mapId) {
      const next = Object.hasOwn(MAP_MUSIC,mapId) ? mapId : 'garden';
      if (disposed || state.mapId===next) return;
      state.mapId=next;
      if(scene==='battle') {barIndex=0;clearMusic();reconcile();}
    },
    setScene(nextScene) {
      if (disposed || scene === normalizeScene(nextScene)) return;
      scene = normalizeScene(nextScene); barIndex = 0; clearMusic(); reconcile();
    },
    setHidden(value) {
      if (disposed || hidden === Boolean(value)) return;
      hidden = Boolean(value);
      if (hidden) {
        clearMusic(); stopSources(effectsSources, context?.currentTime || 0); lastEffect.clear(); reconcile();
      } else if (context && (state.effectsEnabled || state.musicEnabled)) {
        if (context.state === 'running') reconcile();
        else void unlock().then(ok => { if (ok) reconcile(); });
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true; state.effectsEnabled = state.musicEnabled = false;
      clearMusic(); stopSources(effectsSources, context?.currentTime || 0); lastEffect.clear();
      try { gain(effectsGain, 0); gain(musicGain, 0); effectsGain?.disconnect(); musicGain?.disconnect(); effectsFilter?.disconnect(); musicFilter?.disconnect(); } catch { /* Closing browser. */ }
      closeContext();
    }
  };
}
