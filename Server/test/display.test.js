import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as displayModule from '../public/display.js';
import { CANAL_ARENA, TEAM_ARENA } from '../public/arena-geometry.js';

function classes() {
  const values = new Set();
  return { toggle(name, on) { if (on) values.add(name); else values.delete(name); }, contains: name => values.has(name) };
}
function environment() {
  const listeners = new Map(), canvas = { width: 300, height: 150, style: {}, clientWidth: 390 }, battle = { classList: classes() };
  const document = { body: { classList: classes() }, fullscreenElement: null };
  const window = { devicePixelRatio: 3, addEventListener: (name, fn) => listeners.set(name, fn), removeEventListener: (name, fn) => { if (listeners.get(name) === fn) listeners.delete(name); } };
  return { canvas, battle, document, window, listeners };
}

test('automatic battle resolution responds to sustained slow frames without changing world geometry', () => {
  const env = environment(), display = displayModule.createDisplay(env);
  const original = display.resize({quality:'auto'}).bufferWidth;
  const advance = (session, start, count, gap) => {
    for (let n=0; n<count; n++) display.observeFrame(start + n*gap, session);
  };
  assert.ok(original > 780);
  advance('a',0,60,16.7);
  display.observeFrame(1850,'a'); // A suspension alone is insufficient.
  assert.equal(env.canvas.width,original);
  advance('a',1885,28,35);
  assert.equal(env.canvas.width,780);
  assert.equal(display.renderTransform().width,780);
  advance('a',2900,90,16.7);
  assert.equal(env.canvas.width,780,'no resolution oscillation in the same match');
  display.observeFrame(6000,'b');
  assert.equal(env.canvas.width,original);
  display.resize({quality:'high'});
  advance('b',6100,32,50);
  assert.equal(env.canvas.width,1560,'explicit high quality is honored');
});

test('slow frames on an FHD canal keep enough pixels for the whole displayed map', () => {
  const env = environment();
  env.canvas.clientWidth = 1626;
  const display = displayModule.createDisplay(env);
  for (const arena of [{width:21,height:13}, CANAL_ARENA, TEAM_ARENA]) {
    display.resize({arena});
    const session = arena.width;
    display.observeFrame(0, session);
    assert.ok(env.canvas.width * env.canvas.height <= 3_000_000, 'auto budget on a dense display');
    for (let time=35; time<1000; time+=35) display.observeFrame(time, session);
    const tile = Math.ceil(env.canvas.clientWidth / arena.width);
    assert.equal(env.canvas.width, arena.width * tile);
    assert.equal(env.canvas.height, arena.height * tile);
  }
});

test('quality changes backing pixels while all rendering stays in logical 780 by 660 coordinates', () => {
  const env = environment(), display = displayModule.createDisplay(env);
  assert.equal(displayModule.LOGICAL_WIDTH, 780); assert.equal(displayModule.LOGICAL_HEIGHT, 660);
  const high = display.resize({ quality: 'high' });
  assert.equal(high.width, 780); assert.equal(high.height, 660);
  assert.equal(env.canvas.width, 1560); assert.equal(env.canvas.height, 1320);
  const transforms = [];
  display.renderTransform({ setTransform: (...args) => transforms.push(args) });
  assert.deepEqual(transforms.at(-1), [2, 0, 0, 2, 0, 0]);
  display.resize({ quality: 'low' });
  assert.equal(env.canvas.width, 780); assert.equal(env.canvas.height, 660);
  display.renderTransform({ setTransform: (...args) => transforms.push(args) });
  assert.deepEqual(transforms.at(-1), [1, 0, 0, 1, 0, 0]);
  assert.equal(display.resize({ quality: 'auto', devicePixelRatio: 1 }).pixelRatio, 1);
  assert.equal(display.resize({ devicePixelRatio: 20 }).pixelRatio, 2);
  assert.equal(display.resize({ devicePixelRatio: NaN }).pixelRatio, 1);
});

test('orientation and CSS size changes keep logical aspect ratio, quality and transform stable', () => {
  const env = environment(), changes = [], display = displayModule.createDisplay({ ...env, onChange: value => changes.push(value) });
  display.resize({ quality: 'low' });
  env.canvas.clientWidth = 844;
  env.listeners.get('resize')();
  assert.equal(env.canvas.width, 780); assert.equal(env.canvas.height, 660);
  assert.equal(env.canvas.style.aspectRatio, '780 / 660');
  assert.equal(changes.at(-1).quality, 'low');
  assert.equal(changes.at(-1).width, 780);
  display.destroy(); assert.equal(env.listeners.size, 0);
});

test('auto quality covers the visible board on FHD and tracks scene-only size changes', () => {
  const env = environment();
  let listener, observed, disconnected = false;
  env.window.ResizeObserver = class {
    constructor(callback) { listener = callback; }
    observe(target) { observed = target; }
    disconnect() { disconnected = true; }
  };
  env.window.devicePixelRatio = 1;
  env.canvas.clientWidth = 0; // The battle starts on a hidden shell screen.
  const display = displayModule.createDisplay(env);
  const arena = { width: 15, height: 13 };
  display.resize({ arena });
  assert.equal(observed, env.canvas);
  env.canvas.clientWidth = 1120;
  listener([{ target: env.canvas, contentRect: { width: 1120 } }]);
  assert.equal(display.cssWidth, 1120);
  assert.equal(env.canvas.width, 1125); // 75 whole backing pixels per tile.
  assert.equal(env.canvas.height, 975);
  assert.equal(display.renderTransform().pixelRatio, 75 / 60);
  env.window.devicePixelRatio = 3;
  env.canvas.clientWidth = 360;
  listener([{ target: env.canvas, contentRect: { width: 360 } }]);
  assert.equal(display.cssWidth, 360);
  assert.equal(env.canvas.width, 1080);
  assert.equal(env.canvas.height, 936);
  listener([{ target: env.canvas, contentRect: { width: 0 } }]);
  assert.equal(env.canvas.width, 1080, 'hiding a scene preserves the backing store');
  display.resize({ quality: 'low' });
  listener([{ target: env.canvas, contentRect: { width: 1120 } }]);
  assert.equal(env.canvas.width, 900, 'explicit power-saving quality stays at native logical size');
  display.destroy();
  assert.equal(disconnected, true);
});

test('fullscreen button toggles fallback focus when native fullscreen is unavailable or denied', async () => {
  for (const requestFullscreen of [undefined, () => Promise.reject(Error('denied')), () => { throw Error('denied'); }]) {
    const env = environment(); env.battle.requestFullscreen = requestFullscreen;
    const changes = [], display = displayModule.createDisplay({ ...env, onChange: value => changes.push(value) });
    assert.equal(await display.fullscreen(), false);
    assert.equal(env.battle.classList.contains('focus-mode'), true);
    assert.equal(env.document.body.classList.contains('arena-focus'), true);
    assert.equal(changes.at(-1).focused, true);
    assert.equal(await display.fullscreen(), false);
    assert.equal(env.battle.classList.contains('focus-mode'), false);
    assert.equal(env.document.body.classList.contains('arena-focus'), false);
    assert.equal(changes.at(-1).focused, false);
    assert.equal(await display.fullscreen(), false);
    assert.equal(changes.at(-1).focused, true);
  }
});

test('fullscreen enters and exits using the injected DOM and focus follows the request', async () => {
  const env = environment();
  env.battle.requestFullscreen = async () => { env.document.fullscreenElement = env.battle; };
  env.document.exitFullscreen = async () => { env.document.fullscreenElement = null; };
  const display = displayModule.createDisplay(env);
  assert.equal(await display.fullscreen(), true);
  assert.equal(env.document.fullscreenElement, env.battle);
  assert.equal(env.battle.classList.contains('focus-mode'), true);
  assert.equal(await display.fullscreen(), true);
  assert.equal(env.document.fullscreenElement, null);
  assert.equal(env.battle.classList.contains('focus-mode'), false);
});

test('game shell fullscreen retains navigation and dialogs outside the battle element', async () => {
  const env = environment(), shell = {};
  shell.requestFullscreen = async () => { env.document.fullscreenElement = shell; };
  env.battle.requestFullscreen = async () => { throw Error('battle must not own fullscreen'); };
  const display = displayModule.createDisplay({ ...env, fullscreenTarget: shell });
  assert.equal(await display.fullscreen(), true);
  assert.equal(env.document.fullscreenElement, shell);
  display.destroy();
});

test('native Escape exit restores focus state and releases fullscreen listener', async () => {
  const env = environment(), events = new Map();
  env.document.addEventListener = (name, fn) => events.set(name, fn);
  env.document.removeEventListener = (name, fn) => { if (events.get(name) === fn) events.delete(name); };
  env.battle.requestFullscreen = async () => { env.document.fullscreenElement = env.battle; };
  const display = displayModule.createDisplay(env);
  await display.fullscreen();
  env.document.fullscreenElement = null;
  events.get('fullscreenchange')?.();
  assert.equal(env.document.body.classList.contains('arena-focus'), false);
  assert.equal(display.resize().focused, false);
  display.destroy();
  assert.equal(events.size, 0);
});

for (const quality of ['low','high']) test(`arena changes retain 60px tiles and ${quality} quality across resizes`, () => {
  const env=environment(), properties={}; env.battle.style={setProperty:(key,value)=>properties[key]=value};
  const display=displayModule.createDisplay(env), ratio=quality==='high'?2:1;
  for (const arena of [{width:15,height:13}, TEAM_ARENA, CANAL_ARENA]) {
    const width=arena.width*60, height=arena.height*60;
    display.resize({quality,arena});
    assert.equal(display.renderTransform().width,width); assert.equal(display.renderTransform().height,height);
    assert.equal(env.canvas.width,width*ratio); assert.equal(env.canvas.height,height*ratio);
    assert.equal(properties['--arena-ratio'],`${arena.width} / ${arena.height}`);
    assert.equal(properties['--arena-width'],String(arena.width)); assert.equal(properties['--arena-height'],String(arena.height));
    env.listeners.get('resize')(); display.focus(true);
    assert.equal(env.canvas.width,width*ratio); assert.equal(env.canvas.height,height*ratio);
  }
  display.resize({arena:{width:13,height:11}}); assert.equal(env.canvas.width,780*ratio); assert.equal(env.canvas.height,660*ratio);
  display.resize({arena:{width:15,height:13}}); display.resize({quality}); assert.equal(env.canvas.width,900*ratio);
  display.resize({arena:{width:15,height:11}}); assert.equal(env.canvas.width,780*ratio);
});

test('viewport resize keeps a partially clipped live party goal above fitting board and controls',()=>{
  const env=environment(), frames=new Map(), scrolls=[];let sequence=0;
  env.canvas.dataset={phase:'playing'};
  env.canvas.getBoundingClientRect=()=>({top:58,bottom:299,width:278,height:241});
  const goal={getBoundingClientRect:()=>({top:-3.90625,bottom:23.140625,width:530,height:27.046875})};
  env.battle.querySelector=()=>goal;
  env.battle.querySelectorAll=()=>[{getBoundingClientRect:()=>({top:118,bottom:270,width:44,height:44})}];
  Object.assign(env.window,{innerHeight:390,requestAnimationFrame:fn=>{frames.set(++sequence,fn);return sequence;},cancelAnimationFrame:id=>frames.delete(id),scrollBy:value=>scrolls.push(value)});
  const display=displayModule.createDisplay(env);
  env.listeners.get('resize')();assert.equal(scrolls.length,0,'wait for orientation layout and browser anchoring');
  for(let i=0;i<2;i++){const [id,fn]=frames.entries().next().value || [];frames.delete(id);fn?.();}
  assert.deepEqual(scrolls,[{top:-4,left:0,behavior:'instant'}]);
  display.destroy();
});

test('viewport resize preserves deliberate lower-panel scrolling and never pushes touch controls out',()=>{
  for(const [goalTop,goalBottom,controlsBottom,phase,blocked] of [[-60,-30,270,'playing'],[-4,23,389,'playing'],[-4,23,270,'finished'],[-4,23,270,'playing','fullscreen'],[-4,23,270,'playing','dialog']]) {
    const env=environment(), frames=[];let scrolls=0;
    if(blocked==='fullscreen')env.document.fullscreenElement={};
    if(blocked==='dialog')env.document.querySelector=()=>({});
    env.canvas.dataset={phase};env.canvas.getBoundingClientRect=()=>({top:58,bottom:299,width:278,height:241});
    env.battle.querySelector=()=>({getBoundingClientRect:()=>({top:goalTop,bottom:goalBottom,width:530,height:27})});
    env.battle.querySelectorAll=()=>[{getBoundingClientRect:()=>({top:118,bottom:controlsBottom,width:44,height:44})}];
    Object.assign(env.window,{innerHeight:390,requestAnimationFrame:fn=>{frames.push(fn);return frames.length;},scrollBy:()=>scrolls++});
    const display=displayModule.createDisplay(env);env.listeners.get('resize')();
    for(let i=0;i<2;i++)frames.shift()?.();
    assert.equal(scrolls,0);display.destroy();
  }
});
