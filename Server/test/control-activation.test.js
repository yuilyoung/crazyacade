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

function touchPad(onDirectionChange, mode = 'stick') {
  const actions = [];
  const cap = { style:{} };
  const scene = Object.assign(new EventTarget(), { matches: selector => selector.includes('#screen-battle') });
  const pad = Object.assign(new EventTarget(), {
    dataset: {}, setPointerCapture() {}, closest: () => scene,
    querySelector: selector => selector === '.stick-cap' ? cap : null,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 150, height: 150 })
  });
  const origin = { elementFromPoint: () => pad };
  const button = Object.assign(new EventTarget(), {
    dataset: { action: 'right' }, ownerDocument: origin, closest: () => pad, setPointerCapture() {}
  });
  pad.ownerDocument = origin;
  const controls = bindTouchControls([button], action => actions.push(action), onDirectionChange, () => mode);
  const touch = (type, x, y) => pad.dispatchEvent(Object.assign(new Event(type), {
    pointerId: 7, pointerType: 'touch', button: 0, clientX: x, clientY: y
  }));
  return { actions, controls, touch, cap, pad, button, scene };
}

test('digital arrows use the button under the finger and stop on exit or rotation', () => {
  const { actions, controls, cap, pad, button } = touchPad(undefined, 'arrows');
  const fire = (type, x, y) => button.dispatchEvent(Object.assign(new Event(type), {
    pointerId: 8, pointerType: 'touch', button: 0, clientX: x, clientY: y
  }));
  fire('pointerdown', 90, 75);
  assert.equal(controls.currentDirection(), 'right');
  assert.equal(controls.touchStride(2, 'slow'), 200);
  assert.equal(controls.touchStride(1, 'slow'), 100);
  fire('pointermove', 200, 75);
  assert.equal(controls.currentDirection(), null);
  button.ownerDocument.elementFromPoint = () => ({closest: () => button});
  fire('pointermove', 127, 75);
  assert.equal(controls.currentDirection(), 'right');
  controls.refreshLayout();
  assert.equal(controls.currentDirection(), 'right');
  pad.getBoundingClientRect = () => ({left: 30, top: 500, width:100, height:100});
  controls.refreshLayout();
  assert.equal(controls.currentDirection(), null);
  assert.deepEqual(actions, ['right','right']);
  assert.ok(!cap.style.transform);
});

test('a touch just past a digital arrow can start and resume a hold, but the hub and other controls stay neutral', () => {
  const { actions, controls, touch, pad, button, scene } = touchPad(undefined, 'arrows');
  const hit = pad.ownerDocument;
  const start = (x, y, pointerType = 'touch') => scene.dispatchEvent(Object.assign(new Event('pointerdown', { cancelable: true }), {
    pointerId: 7, pointerType, button: 0, clientX: x, clientY: y
  }));
  assert.equal(start(156, 80, 'mouse'), true);
  assert.equal(start(161, 75), true);
  assert.equal(start(156, 130), true); // outside the circular margin at a corner
  assert.equal(start(156, 80), false);
  assert.equal(controls.currentDirection(), 'right');
  hit.elementFromPoint = () => scene;
  touch('pointermove', 155, 75);
  assert.equal(controls.currentDirection(), 'right');
  assert.deepEqual(actions, ['right']);
  touch('pointermove', 75, 75);
  assert.equal(controls.currentDirection(), null);
  hit.elementFromPoint = () => ({ closest: () => ({ dataset: { action: 'place_orb' } }) });
  touch('pointermove', 156, 75);
  assert.equal(controls.currentDirection(), null);
  hit.elementFromPoint = () => pad;
  button.disabled = true;
  touch('pointermove', 156, 75);
  assert.equal(controls.currentDirection(), null);
  button.disabled = false;
  touch('pointermove', 156, 75);
  assert.equal(controls.currentDirection(), 'right');
  touch('pointercancel', 156, 75);
  touch('pointermove', 155, 75);
  assert.equal(controls.currentDirection(), null);
  assert.deepEqual(actions, ['right', 'right']);
});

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
  assert.equal(controls.touchStride(2), 0);
  touch('pointerdown', 106, 75);
  const gentle = controls.touchStride(2);
  assert.ok(gentle > 330 && gentle <= 420);
  assert.ok(controls.touchStride(2,'normal',true)>gentle);
  touch('pointermove', 144, 75);
  const firm = controls.touchStride(2);
  assert.ok(firm >= 250 && firm <= 310);
  assert.ok(controls.touchStride(2,'normal',true)>320);
  assert.ok(controls.touchStride(2,'slow') > firm);
  assert.equal(controls.touchStride(2,'fast'), 200);
  assert.equal(controls.touchStride(1,'fast'), 100);
  assert.ok(controls.touchStride(1) < firm && controls.touchStride(1) > 100);
  touch('pointermove', 125, 75);
  assert.equal(controls.touchStride(2), firm);
  touch('pointermove', 112, 75);
  assert.equal(controls.touchStride(2), gentle);
  assert.deepEqual(actions, ['right']);
  touch('pointercancel', 112, 75);
  assert.equal(controls.touchStride(2), 0);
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

for (const mode of ['arrows', 'stick']) {
  test(`${mode} held direction releases after cumulative layout moves`, () => {
    const changes = [];
    const { actions, controls, touch, pad, button } = touchPad((...change) => changes.push(change), mode);
    let offset = 0;
    const movePad = (left) => {
      offset = left;
      pad.getBoundingClientRect = () => ({ left, top: 0, width: 150, height: 150 });
      controls.refreshLayout();
    };
    button.ownerDocument.elementFromPoint = x =>
      x >= offset + 100 && x <= offset + 150 ? { closest: () => button } : null;
    const pointer = (type, x) => mode === 'stick'
      ? touch(type, x, 75)
      : button.dispatchEvent(Object.assign(new Event(type), {
          pointerId: 9, pointerType: 'touch', button: 0, clientX: x, clientY: 75
        }));

    pointer('pointerdown', 145);
    for (const left of [20, 30, 20, 30, 60]) {
      movePad(left);
      assert.equal(controls.currentDirection(), 'right', 'small jitter and sub-threshold shifts keep the hold');
    }
    movePad(90);
    assert.equal(controls.currentDirection(), null, 'cumulative relocation must release');
    assert.equal(controls.touchStride(2), 0);
    pointer('pointermove', 145); // Same original coordinate, now outside the right hit area or inside the stick deadzone.
    assert.equal(controls.currentDirection(), null);

    movePad(120); // Further movement while neutral must not count against a fresh direction.
    pointer('pointermove', 245);
    assert.equal(controls.currentDirection(), 'right');
    for (const left of [150, 180]) {
      movePad(left);
      assert.equal(controls.currentDirection(), 'right', 're-entry establishes a fresh layout origin');
    }
    movePad(210);
    assert.equal(controls.currentDirection(), null, 'a second cumulative relocation also releases');
    pointer('pointermove', 335);
    pointer('pointercancel', 335);
    assert.equal(controls.touchStride(2), 0);
    assert.deepEqual(actions, ['right', 'right', 'right']);
    assert.deepEqual(changes, [
      [null, 'right', 'press'], ['right', null, 'release'],
      [null, 'right', 'press'], ['right', null, 'release'],
      [null, 'right', 'press'], ['right', null, 'release']
    ]);
  });
}

test('phased pad relocation clears the previous firm pace before first valid stick re-entry', () => {
  const { actions, controls, touch, pad } = touchPad();
  let top = 0;
  pad.getBoundingClientRect = () => ({ left: 0, top, width: 100, height: 100 });
  touch('pointerdown', 93, 50);
  assert.equal(controls.touchStride(2), 280);
  for (top of [20, 40]) {
    controls.refreshLayout();
    assert.equal(controls.currentDirection(), 'right');
  }
  top = 60;
  controls.refreshLayout();
  assert.equal(controls.touchStride(2), 0);
  touch('pointermove', 93, 50); // Still outside the relocated stick.
  assert.equal(controls.currentDirection(), null);
  assert.deepEqual(actions, ['right']);
  touch('pointermove', 83, 110); // Between the old firm hold and fresh engagement thresholds.
  assert.equal(controls.currentDirection(), 'right');
  assert.equal(controls.touchStride(2), 380);
  touch('pointermove', 93, 110);
  assert.equal(controls.touchStride(2), 280);
  touch('pointerup', 93, 110);
  assert.equal(controls.touchStride(2), 0);
  assert.deepEqual(actions, ['right', 'right']);
});
