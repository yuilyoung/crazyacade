import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as inputModule from '../public/input-controller.js';
import * as controls from '../public/controls.js';

test('releasing W preserves an independently held ArrowUp alias', () => {
  const input = inputModule.createInputController();
  input.press({ code: 'KeyW' }); input.press({ code: 'ArrowUp' });
  input.release({ code: 'KeyW', target: { tagName: 'INPUT' } });
  assert.equal(input.currentDirection(), 'up');
  input.release('ArrowUp');
  assert.equal(input.currentDirection(), null);
});

test('direction falls back in physical press order and OS repeats do not reorder it', () => {
  const input = inputModule.createInputController();
  input.press({ code: 'KeyW' }); input.press({ code: 'KeyD' });
  input.press({ code: 'KeyW', repeat: true });
  assert.equal(input.currentDirection(), 'right');
  input.release('KeyD'); assert.equal(input.currentDirection(), 'up');
  input.reset(); assert.equal(input.currentDirection(), null);
});

test('continuous ticks and one-cell presses are independent of render and OS repeats', () => {
  const sent = [], input = inputModule.createInputController({ onAction: action => sent.push(action) });
  input.press({ code: 'KeyW' }); input.press({ code: 'KeyW', repeat: true });
  assert.deepEqual(sent, ['up']);
  assert.equal(input.tick(), 'up'); assert.equal(input.tick(), 'up');
  input.configure({ movementMode: 'step' });
  assert.equal(input.currentDirection(), null);
  input.press({ code: 'KeyW' }); input.press({ code: 'KeyW', repeat: true });
  assert.equal(input.tick(), null);
  assert.deepEqual(sent, ['up', 'up']);
  input.release('KeyW'); input.press({ code: 'KeyW' });
  assert.deepEqual(sent, ['up', 'up', 'up']);
});

test('releasing the effective continuous direction reports its fallback immediately, once per change', () => {
  const releases = [];
  const input = inputModule.createInputController({ onDirectionRelease: (from, to) => releases.push([from, to]) });
  input.press({code:'KeyW'}); input.press({code:'ArrowUp'});
  input.release('KeyW');
  input.press({code:'KeyD'}); input.press({code:'Space'});
  input.release('Space'); input.release('KeyD'); input.release('KeyD'); input.release('ArrowUp');
  assert.deepEqual(releases, [['right','up'], ['up',null]]);
  input.configure({movementMode:'step'});
  input.press({code:'KeyW'}); input.press({code:'KeyD'}); input.release('KeyD');
  assert.equal(releases.length, 2);
});

test('IJKL preset, pass, protected targets and modifiers use the same physical mapping', () => {
  const sent = [], input = inputModule.createInputController({ bindings: controls.PRESETS.ijkl, onAction: a => sent.push(a) });
  assert.equal(input.press({ code: 'KeyI' }), 'up');
  input.release('KeyI');
  assert.equal(input.press({ code: 'KeyG' }), 'pass');
  assert.equal(input.press({ code: 'KeyW' }), null);
  assert.equal(input.press({ code: 'KeyI', target: { tagName: 'INPUT' } }), null);
  assert.equal(input.press({ code: 'KeyL', ctrlKey: true }), null);
  assert.deepEqual(sent, ['up', 'pass']);
  assert.equal(input.currentDirection(), null);
});

function touchButton(action) {
  const listeners = new Map();
  return {
    dataset: { action }, setPointerCapture() {},
    addEventListener(type, listener) { listeners.set(type, listener); },
    fire(type, pointerId, detail = 1) {
      listeners.get(type)({ pointerId, detail, preventDefault() {} });
    }
  };
}

function touchFixture() {
  const left = touchButton('left'), right = touchButton('right');
  const orb = touchButton('place_orb'), sent = [];
  const touch = inputModule.bindTouchControls([left, right, orb], action => sent.push(action));
  return { left, right, orb, sent, touch };
}

test('releasing the latest touch resumes the older held direction', () => {
  const { left, right, sent, touch } = touchFixture();
  left.fire('pointerdown', 1); right.fire('pointerdown', 2);
  assert.equal(touch.currentDirection(), 'right');
  right.fire('pointerup', 2);
  assert.equal(touch.currentDirection(), 'left');
  right.fire('lostpointercapture', 2);
  assert.equal(touch.currentDirection(), 'left');
  left.fire('pointercancel', 1);
  assert.equal(touch.currentDirection(), null);
  assert.deepEqual(sent, ['left', 'right']);
});

test('releasing one of two touches on the same direction preserves the other', () => {
  const { right, touch } = touchFixture();
  right.fire('pointerdown', 1); right.fire('pointerdown', 2);
  right.fire('pointerup', 1);
  assert.equal(touch.currentDirection(), 'right');
  touch.reset();
  assert.equal(touch.currentDirection(), null);
});

test('placing an orb is one-shot and leaves the held direction intact', () => {
  const { right, orb, touch, sent } = touchFixture();
  right.fire('pointerdown', 1); orb.fire('pointerdown', 2);
  orb.fire('pointerup', 2); orb.fire('click', 2);
  assert.equal(touch.currentDirection(), 'right');
  orb.fire('click', 0, 0);
  assert.deepEqual(sent, ['right', 'place_orb', 'place_orb']);
});

test('one hold timer follows player cooldown without queuing extra repeats on turn, release or reset', t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const sent=[];
  let direction='right',cooldown=2;
  const repeater=inputModule.createDirectionRepeater({
    held:()=>direction, cooldown:()=>cooldown, send:action=>sent.push(action)
  });
  repeater.update('right');
  t.mock.timers.tick(79);
  assert.deepEqual(sent,[]);
  cooldown=1;
  t.mock.timers.tick(1);
  assert.deepEqual(sent,['right']);
  t.mock.timers.tick(49);
  repeater.update('place_orb');
  t.mock.timers.tick(1);
  assert.deepEqual(sent,['right','right']);
  direction='up';
  repeater.update('up');
  t.mock.timers.tick(50);
  assert.deepEqual(sent,['right','right','up']);
  direction=null;
  repeater.update('up','release');
  t.mock.timers.tick(200);
  repeater.update('left'); // no held direction in one-cell mode
  t.mock.timers.tick(200);
  assert.deepEqual(sent,['right','right','up']);
});

test('a stick schedules one pulse per stride, never queues while waiting and cancels on lift', t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const sent=[];
  let held='right',stride=380,ready=true;
  const repeater=inputModule.createDirectionRepeater({
    held:()=>held,cooldown:()=>2,touchStride:opening=>stride+(opening?80:0),canRepeat:()=>ready,
    send:(action,phase)=>sent.push([action,phase])
  });
  repeater.update('right');
  t.mock.timers.tick(459);
  assert.deepEqual(sent,[]);
  stride=280;
  t.mock.timers.tick(1);
  assert.deepEqual(sent,[['right',undefined]]);
  ready=false;
  t.mock.timers.tick(700);
  assert.deepEqual(sent,[['right',undefined]]);
  ready=true;
  t.mock.timers.tick(20);
  assert.deepEqual(sent,[['right',undefined],['right',undefined]]);
  held=null;
  repeater.update('right','release');
  t.mock.timers.tick(500);
  assert.deepEqual(sent,[['right',undefined],['right',undefined]]);
});

test('only the first pulse on a reversal may overlap a superseded direction receipt', t => {
  t.mock.timers.enable({apis:['setTimeout']});
  let held='right';
  const sent=[];
  const repeater=inputModule.createDirectionRepeater({
    held:()=>held, cooldown:()=>2, touchStride:()=>200,
    canRepeat:(direction,reversing)=>direction==='left' && reversing, send:direction=>sent.push(direction)
  });
  repeater.update('right');
  t.mock.timers.tick(250);
  held='left';
  repeater.update('left');
  t.mock.timers.tick(620);
  assert.deepEqual(sent,['left']);
  held=null;
  repeater.update('left','release');
  held='up';
  repeater.update('up');
  t.mock.timers.tick(450);
  assert.deepEqual(sent,['left']);
});

test('a focused direction button activated once cannot cancel a held joystick repeat', t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const sent=[];
  const repeater=inputModule.createDirectionRepeater({
    held:()=>'up', cooldown:()=>2, send:action=>sent.push(action)
  });
  repeater.update('up');
  t.mock.timers.tick(45);
  repeater.update('right'); // a separate keyboard or assistive click
  t.mock.timers.tick(35);
  assert.deepEqual(sent,['up']);
  repeater.update('up','release');
  t.mock.timers.tick(80);
  assert.deepEqual(sent,['up']);
});

function digitalPadFixture() {
  const battle = new EventTarget(), pad = new EventTarget();
  const bounds = { left: 20, top: 20, width: 100, height: 100 };
  const captured = [], sent = [];
  let needleVisible = false;
  pad.dataset = {};
  pad.getBoundingClientRect = () => bounds;
  pad.querySelector = selector => selector.startsWith('#needle-button') && needleVisible ? {} : null;
  pad.closest = () => battle;
  pad.setPointerCapture = id => captured.push(id);
  const arrows = Object.fromEntries(['up', 'down', 'left', 'right'].map(action => {
    const arrow = new EventTarget();
    arrow.dataset = { action };
    arrow.closest = () => pad;
    arrow.setPointerCapture = id => captured.push(id);
    return [action, arrow];
  }));
  const background = { matches: () => true };
  const protectedControl = { matches: () => false };
  const document = {
    elementFromPoint(clientX, clientY) {
      const x = clientX - 70, y = clientY - 70;
      if (Math.max(Math.abs(x), Math.abs(y)) > 50) return background;
      if (Math.max(Math.abs(x), Math.abs(y)) < 10) return pad;
      const arrow = Math.abs(x) > Math.abs(y) ? arrows[x < 0 ? 'left' : 'right'] : arrows[y < 0 ? 'up' : 'down'];
      return { closest: () => arrow };
    }
  };
  for (const element of [pad, ...Object.values(arrows)]) element.ownerDocument = document;
  function fire(element, type, x, y, { pointerType = 'touch', target = background } = {}) {
    const event = Object.assign(new Event(type, { cancelable: true }), {
      clientX: x + 70, clientY: y + 70, pointerType, button: 0, pointerId: 1
    });
    if (element === battle) Object.defineProperty(event, 'target', { value: target });
    element.dispatchEvent(event);
    return event;
  }
  const touch = inputModule.bindTouchControls(Object.values(arrows), action => sent.push(action));
  return { arrows, background, battle, pad, protectedControl, captured, sent, fire, touch,
    showNeedle() { needleVisible = true; } };
}

test('touch beyond the old arrow rim starts a held direction, then cancels', () => {
  const { battle, pad, captured, fire, sent, touch } = digitalPadFixture();
  assert.equal(fire(battle, 'pointerdown', 0, -62).defaultPrevented, true);
  assert.deepEqual(captured, [1]);
  assert.equal(touch.currentDirection(), 'up');
  fire(pad, 'pointercancel', 0, -62);
  assert.equal(touch.currentDirection(), null);
  assert.deepEqual(sent, ['up']);
});

test('arrow rim leaves distant points, corners, other controls, mouse and rescue needle alone', () => {
  const { battle, captured, fire, protectedControl, sent, showNeedle, touch } = digitalPadFixture();
  for (const [x, y, options] of [[0, -66], [51, -51], [0, 0],
    [0, -62, { target: protectedControl }], [0, -62, { pointerType: 'mouse' }]]) {
    assert.equal(fire(battle, 'pointerdown', x, y, options).defaultPrevented, false);
  }
  showNeedle();
  assert.equal(fire(battle, 'pointerdown', 0, -62).defaultPrevented, false);
  assert.equal(touch.currentDirection(), null);
  assert.deepEqual(captured, []);
  assert.deepEqual(sent, []);
});

test('arrow drag ignores diagonal wobble but turns immediately on a deliberate slide', () => {
  const { arrows, fire, sent, touch } = digitalPadFixture();
  const up = arrows.up;
  fire(up, 'pointerdown', 0, -35);
  for (const [x, y] of [[30, -32], [32, -30], [30, -32], [34, -30]]) {
    fire(up, 'pointermove', x, y);
    assert.equal(touch.currentDirection(), 'up', 'tiny diagonal crossing must not switch direction');
  }
  fire(up, 'pointermove', 39, -28);
  assert.equal(touch.currentDirection(), 'right');
  fire(up, 'pointermove', 30, -32);
  assert.equal(touch.currentDirection(), 'right', 'the new direction gets the same tolerance');
  fire(up, 'pointermove', 0, 0);
  assert.equal(touch.currentDirection(), null);
  fire(up, 'pointermove', 0, 35);
  assert.equal(touch.currentDirection(), 'down');
  fire(up, 'pointerup', 0, 35);
  assert.equal(touch.currentDirection(), null);
  assert.deepEqual(sent, ['up', 'right', 'down']);
});
