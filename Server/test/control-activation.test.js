import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bindTouchControls } from '../public/input-controller.js';

function fixture(action) {
  const button = Object.assign(new EventTarget(), { dataset: { action }, setPointerCapture() {} });
  const actions = [];
  const controls = bindTouchControls([button], value => actions.push(value));
  const fire = (type, properties) => button.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), properties));
  return { actions, controls, fire };
}

test('releasing the primary mouse button ends movement while a secondary button stays down', () => {
  const { actions, controls, fire } = fixture('right');
  const mouse = { pointerType: 'mouse', pointerId: 1 };
  fire('pointerdown', { ...mouse, button: 0, buttons: 1 });
  fire('pointermove', { ...mouse, button: 2, buttons: 3 });
  assert.equal(controls.currentDirection(), 'right');
  fire('pointermove', { ...mouse, button: 0, buttons: 2 });
  assert.equal(controls.currentDirection(), null);
  assert.deepEqual(actions, ['right']);
});

test('holding Enter activates a focused game button once per physical press', () => {
  const { actions, fire } = fixture('place_orb');
  // A native button dispatches detail=0 click as the default action of Enter keydown.
  for (const repeat of [false, true, true, false]) {
    if (fire('keydown', { key: 'Enter', repeat })) fire('click', { detail: 0 });
  }
  assert.deepEqual(actions, ['place_orb', 'place_orb']);
  assert.equal(fire('keydown', { key: ' ', repeat: true }), true);
  fire('click', { detail: 0 });
  assert.equal(actions.length, 3);
});

test('a captured finger steers across the pad, rests outside it and resumes on re-entry', () => {
  let target = null;
  const ownerDocument = { elementFromPoint: () => target };
  const makeButton = action => Object.assign(new EventTarget(), {
    dataset: { action }, ownerDocument, setPointerCapture() {}
  });
  const right = makeButton('right'), up = makeButton('up'), orb = makeButton('place_orb');
  const actions = [], changes = [];
  const controls = bindTouchControls([right, up, orb], action => actions.push(action), (...change) => changes.push(change));
  const fire = (type, pointerId) => right.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), {
    pointerId, pointerType: 'touch', button: 0, clientX: 45, clientY: 85
  }));
  const moveTo = button => {
    target = button && { closest: () => button };
    fire('pointermove', 1);
  };

  fire('pointerdown', 1);
  moveTo(up); moveTo(up);
  assert.equal(controls.currentDirection(), 'up');
  moveTo(orb); moveTo(null);
  assert.equal(controls.currentDirection(), null);
  moveTo(right);
  fire('lostpointercapture', 1);
  moveTo(up);
  assert.equal(controls.currentDirection(), null);
  assert.deepEqual(actions, ['right', 'up', 'right']);
  assert.deepEqual(changes, [
    [null, 'right', 'press'], ['right', 'up', 'press'], ['up', null, 'release'],
    [null, 'right', 'press'], ['right', null, 'release']
  ]);
});

test('cancel and reset clear the displayed hold while preserving other fingers', () => {
  const changes = [];
  const makeButton = action => Object.assign(new EventTarget(), { dataset: { action }, setPointerCapture() {} });
  const left = makeButton('left'), up = makeButton('up');
  const controls = bindTouchControls([left, up], () => {}, (...change) => changes.push(change));
  const fire = (button, type, pointerId) => button.dispatchEvent(Object.assign(new Event(type), { pointerId, button: 0 }));
  fire(left, 'pointerdown', 1); fire(up, 'pointerdown', 2); fire(up, 'pointercancel', 2);
  controls.reset();
  fire(left, 'lostpointercapture', 1);
  assert.deepEqual(changes, [
    [null, 'left', 'press'], ['left', 'up', 'press'],
    ['up', 'left', 'release'], ['left', null, 'reset']
  ]);
});

function touchPad(onDirectionChange) {
  const actions = [];
  const cap = { style:{} };
  const pad = Object.assign(new EventTarget(), {
    dataset: {}, setPointerCapture() {}, closest: () => true,
    querySelector: selector => selector === '.stick-cap' ? cap : null,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 150, height: 150 })
  });
  const origin = { elementFromPoint: () => pad };
  const button = Object.assign(new EventTarget(), {
    dataset: { action: 'right' }, ownerDocument: origin, closest: () => pad
  });
  pad.ownerDocument = origin;
  const controls = bindTouchControls([button], action => actions.push(action), onDirectionChange);
  const touch = (type, x, y) => pad.dispatchEvent(Object.assign(new Event(type), {
    pointerId: 7, pointerType: 'touch', button: 0, clientX: x, clientY: y
  }));
  return { actions, controls, touch, cap, pad };
}

test('joystick captures travel beyond its rim, uses separate neutral thresholds and resets its cap', () => {
  const { controls, touch, cap, actions } = touchPad();
  touch('pointerdown', 75, 75);
  touch('pointermove', 94, 75);
  assert.equal(controls.currentDirection(), null);
  touch('pointermove', 101, 75);
  touch('pointermove', 94, 75);
  assert.equal(controls.currentDirection(), 'right');
  touch('pointermove', 375, 75);
  assert.equal(cap.style.transform, 'translate(31.5px,0.0px)');
  touch('pointermove', 75, -100);
  assert.equal(controls.currentDirection(), 'up');
  touch('pointermove', 75, 65);
  assert.equal(controls.currentDirection(), null);
  touch('pointermove', 75, 220);
  touch('pointercancel', 75, 220);
  assert.equal(cap.style.transform, '');
  touch('pointermove', 75, 150);
  assert.deepEqual(actions, ['right', 'up', 'down']);
  touch('pointerdown', 0, 75);
  controls.reset();
  assert.equal(controls.currentDirection(), null);
  assert.equal(cap.style.transform, '');
});

test('pushing farther out changes joystick pace without tapping a second direction', () => {
  const { controls, touch, actions } = touchPad();
  assert.equal(controls.stickStride(2), 0);
  touch('pointerdown', 106, 75);
  const gentle = controls.stickStride(2);
  assert.ok(gentle > 330 && gentle <= 420);
  assert.ok(controls.stickStride(2,'normal',true)>gentle);
  touch('pointermove', 144, 75);
  const firm = controls.stickStride(2);
  assert.ok(firm >= 250 && firm <= 310);
  assert.ok(controls.stickStride(2,'normal',true)>320);
  assert.ok(controls.stickStride(2,'slow') > firm);
  assert.equal(controls.stickStride(2,'fast'), 200);
  assert.equal(controls.stickStride(1,'fast'), 100);
  assert.ok(controls.stickStride(1) < firm && controls.stickStride(1) > 100);
  touch('pointermove', 125, 75);
  assert.equal(controls.stickStride(2), firm);
  touch('pointermove', 112, 75);
  assert.equal(controls.stickStride(2), gentle);
  assert.deepEqual(actions, ['right']);
  touch('pointercancel', 112, 75);
  assert.equal(controls.stickStride(2), 0);
});

test('a thumb can start in the neutral hub and turn across the space between arrows', () => {
  const { actions, controls, touch } = touchPad();
  touch('pointerdown', 74, 73);
  assert.equal(controls.currentDirection(), null);
  touch('pointermove', 125, 60);
  touch('pointermove', 89, 24);
  touch('pointermove', 115, 95);
  touch('pointermove', 75, 75);
  assert.deepEqual(actions, ['right', 'up', 'right']);
  assert.equal(controls.currentDirection(), null);
  touch('pointercancel', 75, 75);
  touch('pointermove', 100, 35);
  assert.equal(controls.currentDirection(), null);
});

test('reversing across an off-center hub never engages the perpendicular axis inside its deadzone', () => {
  for (const [horizontal, forward, reverse] of [[true, 'right', 'left'], [false, 'down', 'up']]) {
    for (const offset of [-18, 18]) {
      const changes = [];
      const { actions, controls, touch } = touchPad((...change) => changes.push(change));
      const point = (type, along, across) => touch(type,
        75 + (horizontal ? along : across), 75 + (horizontal ? across : along));
      point('pointerdown', 50, offset);
      point('pointermove', 0, offset); // 24% of the radius, below the 30% engagement threshold
      assert.equal(controls.currentDirection(), null);
      point('pointermove', -23, 0);
      assert.equal(controls.currentDirection(), reverse);
      point('pointermove', 0, offset < 0 ? -23 : 23);
      const turn = horizontal ? (offset < 0 ? 'up' : 'down') : (offset < 0 ? 'left' : 'right');
      assert.equal(controls.currentDirection(), turn);
      assert.deepEqual(actions, [forward, reverse, turn]);
      assert.deepEqual(changes, [[null, forward, 'press'], [forward, null, 'release'],
        [null, reverse, 'press'], [reverse, turn, 'press']]);
    }
  }
});

test('small movements between arrows keep the held direction until the thumb turns deliberately', () => {
  for (const [xSign, ySign] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
    const { actions, controls, touch } = touchPad();
    const horizontal = xSign < 0 ? 'left' : 'right';
    const vertical = ySign < 0 ? 'up' : 'down';
    const point = (type, x, y) => touch(type, 75 + xSign * x, 75 + ySign * y);
    point('pointerdown', 38, 33);
    for (const [x, y] of [[33, 34], [34, 33], [32, 35]]) point('pointermove', x, y);
    assert.deepEqual(actions, [horizontal]);
    point('pointermove', 28, 38);
    point('pointermove', 34, 33);
    assert.deepEqual(actions, [horizontal, vertical]);
    point('pointerup', 34, 33);
    point('pointerdown', 34, 33);
    assert.equal(controls.currentDirection(), horizontal);
  }
});

test('rotating during a drag releases the old hold and reuses the same finger inside the relocated stick', () => {
  const changes = [];
  const { actions, controls, touch, cap, pad } = touchPad((...args) => changes.push(args));
  touch('pointerdown', 121, 75);
  controls.refreshLayout();
  assert.equal(controls.currentDirection(), 'right', 'resize without a layout change preserves a hold');
  pad.getBoundingClientRect = () => ({ left: 5, top: 400, width: 100, height: 100 });
  controls.refreshLayout();
  assert.equal(controls.currentDirection(), null);
  assert.equal(cap.style.transform, '');
  touch('pointermove', 121, 84); // stale movement at the old screen position
  assert.equal(controls.currentDirection(), null);
  touch('pointermove', 55, 450);
  assert.equal(controls.currentDirection(), null);
  touch('pointermove', 25, 450);
  touch('pointermove', -65, 450);
  assert.equal(controls.currentDirection(), 'left');
  touch('pointerup', -65, 450);
  assert.deepEqual(actions, ['right', 'left']);
  assert.deepEqual(changes, [[null,'right','press'], ['right',null,'release'],
    [null,'left','press'], ['left',null,'release']]);
});

test('a relocated joystick uses a fresh speed threshold on re-entry', () => {
  const { controls, touch, pad } = touchPad();
  touch('pointerdown', 109, 75); // A gentle hold.
  const gentle = controls.stickStride(2);
  touch('pointermove', 139, 75); // Enter the faster outer ring.
  const firm = controls.stickStride(2);
  assert.ok(firm < gentle);
  controls.refreshLayout();
  assert.equal(controls.stickStride(2), firm, 'unchanged layout keeps the active speed');
  pad.getBoundingClientRect = () => ({ left: 5, top: 400, width: 100, height: 100 });
  controls.refreshLayout();
  assert.equal(controls.currentDirection(), null);
  touch('pointermove', 139, 75); // Old screen coordinate must not re-engage.
  assert.equal(controls.currentDirection(), null);
  touch('pointermove', 88, 450); // 66% radius: inside the hysteresis band.
  assert.equal(controls.currentDirection(), 'right');
  assert.equal(controls.stickStride(2), gentle, 'old outer-ring speed must not survive relocation');
  touch('pointermove', 97, 450); // Deliberately enter the new outer ring.
  assert.equal(controls.stickStride(2), firm);
  touch('pointerup', 97, 450);
  assert.equal(controls.stickStride(2), 0);
});
