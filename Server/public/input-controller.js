import { actionForEvent, normalizeBindings } from './controls.js';

const DIRECTIONS = new Set(['up', 'down', 'left', 'right']);
const ARROW_TOUCH_MARGIN = 14; // CSS pixels beyond the digital pad
const ARROW_TURN_SLOP = 6; // CSS pixels of axis dominance before switching sectors

// The keyboard refreshes a cancelable hold. Both touch layouts issue steps
// at their own pace, so a lift cannot cancel a step that is already visible.
export function createDirectionRepeater({ held, cooldown, send, touchStride = () => 0, canRepeat = () => true }) {
  let timer, scheduledDirection;
  function schedule(direction, stride, reversing = false) {
    timer = setTimeout(() => {
      if (held() !== direction) return;
      // A pad issues a single step at a time. When a receipt is late,
      // recheck the live hold instead of accumulating missed steps.
      const step = touchStride();
      if (step && !canRepeat(direction, reversing)) return schedule(direction, 16, reversing);
      send(direction, step ? undefined : 'repeat');
      if (held() === direction) schedule(direction, step);
    }, stride || (cooldown() === 1 ? 50 : 80));
  }
  function update(action, phase) {
    if (!DIRECTIONS.has(action)) return;
    // A one-shot accessibility click does not own the active physical hold.
    if (phase !== 'release' && held() !== action) return;
    clearTimeout(timer);
    const reversing = scheduledDirection === ({left:'right',right:'left',up:'down',down:'up'})[action];
    scheduledDirection = phase === 'release' ? null : action;
    if (scheduledDirection) schedule(action, touchStride(true), reversing);
  }
  return { update };
}

// Physical codes remain independent even when several keys map to one direction.
// The caller polls tick() on its own timer; animation frames never schedule input.
export function createInputController({ bindings, movementMode = 'continuous', onAction = () => {}, onDirectionRelease = () => {} } = {}) {
  let mapping = normalizeBindings(bindings), mode = movementMode === 'step' ? 'step' : 'continuous';
  const held = new Map();
  function currentDirection() {
    return [...held.values()].reverse().find(action => DIRECTIONS.has(action)) ?? null;
  }
  function reset() { held.clear(); }
  return {
    press(event) {
      const action = actionForEvent(event, mapping);
      if (!action || event.repeat || held.has(event.code)) return null;
      held.set(event.code, action);
      onAction(action);
      return action;
    },
    // Release must work even when focus moved into a form after the press.
    release(eventOrCode) {
      const previous = currentDirection();
      if (!held.delete(typeof eventOrCode === 'string' ? eventOrCode : eventOrCode?.code)) return;
      if (previous && mode === 'continuous') {
        const next = currentDirection();
        if (next !== previous) onDirectionRelease(previous, next);
      }
    },
    currentDirection,
    tick() { return mode === 'continuous' ? currentDirection() : null; },
    reset,
    configure(options = {}) {
      if (Object.hasOwn(options, 'bindings')) mapping = normalizeBindings(options.bindings);
      if (Object.hasOwn(options, 'movementMode')) mode = options.movementMode === 'step' ? 'step' : 'continuous';
      reset();
    }
  };
}

export function bindTouchControls(buttons, sendAction, onDirectionChange = () => {}, touchControl = () => 'arrows') {
  const held = new Map();
  const directions = new Set(Array.from(buttons).filter(button => DIRECTIONS.has(button.dataset.action)));
  function currentDirection() {
    let latest = null;
    for (const { direction } of held.values()) if (direction) latest = direction;
    return latest;
  }
  function touchStride(cooldown, speed = 'normal', opening = false) {
    let current;
    for (const contact of held.values()) if (contact.direction) current = contact;
    if (!current?.bounds) return 0;
    if (!current.stick) return cooldown === 1 ? 100 : 200;
    // The outer ring in fast mode retains the full server movement rate.
    if (speed === 'fast') return cooldown === 1 ? (current.firm ? 100 : 180) : (current.firm ? 200 : 300);
    // Give short flicks time to end before a second step. The first press
    // still goes out immediately, and a sustained hold has a steady cadence.
    const delay = opening ? (cooldown === 1 ? 50 : 80) : 0;
    if (speed === 'slow') return delay + (cooldown === 1 ? (current.firm ? 250 : 340) : (current.firm ? 360 : 460));
    return delay + (cooldown === 1 ? (current.firm ? 180 : 260) : (current.firm ? 280 : 380));
  }
  function notify(previous, reason) {
    const next = currentDirection();
    if (previous !== next) onDirectionChange(previous, next, reason);
  }
  const pad = [...directions][0]?.closest?.('.dpad');
  const cap = pad?.querySelector?.('.stick-cap');
  let capTransform = '';

  function drawThumb() {
    if (!cap) return;
    let touch;
    for (const contact of held.values()) {
      if (contact.stick && !contact.needsReentry && (contact.direction || !touch?.direction)) touch = contact;
    }
    const transform = touch ? `translate(${touch.x.toFixed(1)}px,${touch.y.toFixed(1)}px)` : '';
    if (transform !== capTransform) cap.style.transform = capTransform = transform;
  }
  function steer(pointerId, contact, direction) {
    const previous = currentDirection();
    // A finger that changes direction takes priority over older holds.
    held.delete(pointerId);
    if (!contact.direction && direction) contact.layoutAnchor = contact.bounds;
    contact.direction = direction;
    held.set(pointerId, contact);
    drawThumb();
    if (direction) sendAction(direction);
    notify(previous, direction ? 'press' : 'release');
  }
  function sampleStick(contact, event) {
    const { left, top, width, height } = contact.bounds;
    const radius = Math.min(width, height) / 2;
    const dx = event.clientX - left - width / 2, dy = event.clientY - top - height / 2;
    const length = Math.hypot(dx, dy);
    if (!(radius > 0) || !Number.isFinite(length)) return null;
    if (contact.needsReentry && length > radius) return null;
    contact.needsReentry = false;
    // Hysteresis lets a thumb hover near the speed change without chattering.
    contact.firm = length >= radius * (contact.firm ? .60 : .72);
    const travel = Math.min(1, radius / Math.max(length, 1)) * .42;
    contact.x = dx * travel;
    contact.y = dy * travel;
    const horizontal = dx < 0 ? 'left' : 'right', vertical = dy < 0 ? 'up' : 'down';
    const difference = Math.abs(dx) - Math.abs(dy);
    const nearDiagonal = Math.abs(difference) < .12 * length;
    let direction = difference > 0 ? horizontal : vertical;
    if (nearDiagonal && (contact.direction === horizontal || contact.direction === vertical)) direction = contact.direction;
    // Only the held direction may persist inside the engagement radius.
    const threshold = direction === contact.direction ? .21 : .30;
    return length < radius * threshold ? null : direction;
  }
  function refreshLayout() {
    // Capture can survive a phone rotation. Read the layout once on resize,
    // never on every pointermove. Ignore old coordinates until re-entry.
    const previous = currentDirection();
    let rect;
    for (const contact of held.values()) {
      if (!contact.bounds) continue;
      // A burst of small resizes can move the pad as far as one rotation.
      const origin = contact.layoutAnchor ?? contact.bounds;
      rect ??= pad.getBoundingClientRect();
      contact.bounds = rect;
      const dx = rect.left - origin.left + (rect.width - origin.width) / 2;
      const dy = rect.top - origin.top + (rect.height - origin.height) / 2;
      if (Math.hypot(dx, dy) >= Math.min(rect.width, rect.height) / 2) {
        contact.layoutAnchor = rect;
        contact.needsReentry = true;
        contact.firm = false;
        contact.direction = null;
      }
    }
    if (!rect) return;
    drawThumb();
    notify(previous, 'release');
  }
  function activeArrow(direction) {
    return [...directions].some(arrow => arrow.dataset.action === direction && !arrow.disabled && !arrow.hidden);
  }
  // Native buttons keep their own hits. Only a touch on the unoccupied
  // background just past an arrow counts, never the hub, a menu or an item.
  function rimDirection(event, target, bounds) {
    if (event.pointerType !== 'touch' || !bounds?.width || !bounds.height ||
        (target !== pad && !target?.matches?.('#screen-battle, .battle, .touch-controls, .shell-arena-slot, #arena'))) return null;
    const dx = event.clientX - bounds.left - bounds.width / 2, dy = event.clientY - bounds.top - bounds.height / 2;
    const radius = Math.min(bounds.width, bounds.height) / 2;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < radius || Math.hypot(dx, dy) > radius + ARROW_TOUCH_MARGIN ||
        pad.querySelector?.('#needle-button:not([hidden])')) return null;
    const direction = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'up' : 'down');
    return activeArrow(direction) ? direction : null;
  }
  function buttonAt(event, contact) {
    const target = contact.button.ownerDocument?.elementFromPoint?.(event.clientX, event.clientY);
    const button = target?.closest?.('button[data-action]');
    const next = directions.has(button)
      ? (button.disabled || button.hidden ? null : button.dataset.action)
      : rimDirection(event, target, contact.bounds);
    const previous = contact.direction;
    if (!next || !previous || next === previous || event.pointerType !== 'touch' ||
        touchControl() !== 'arrows' || !contact.bounds) return next;

    const { left, top, width, height } = contact.bounds;
    const dx = event.clientX - left - width / 2, dy = event.clientY - top - height / 2;
    const horizontal = dx < 0 ? 'left' : 'right', vertical = dy < 0 ? 'up' : 'down';
    // A thumb already on an arrow can wobble at a shared diagonal. Let go at
    // the neutral hub or outside the hit area; never delay an opposite turn.
    if ((previous === horizontal && next === vertical || previous === vertical && next === horizontal) &&
        Math.abs(Math.abs(dx) - Math.abs(dy)) <= ARROW_TURN_SLOP && activeArrow(previous)) return previous;
    return next;
  }
  // A near miss starts outside the pad. Hand capture to the pad so the same
  // turn, release, cancel, blur and rotation paths own the rest of the gesture.
  pad?.closest?.('#screen-battle')?.addEventListener?.('pointerdown', event => {
    if (event.defaultPrevented || event.button > 0 || event.pointerType !== 'touch' ||
        touchControl() !== 'arrows' || pad.checkVisibility?.({ visibilityProperty: true }) === false) return;
    const contact = { button: pad, bounds: pad.getBoundingClientRect() };
    const direction = rimDirection(event, event.target, contact.bounds);
    if (!direction) return;
    event.preventDefault();
    pad.setPointerCapture(event.pointerId);
    steer(event.pointerId, contact, direction);
  });
  const surfaces = pad ? [...buttons, pad] : buttons;
  for (const button of surfaces) {
    const { action } = button.dataset;
    button.addEventListener('pointerdown', event => {
      if (event.button > 0 || (button === pad && event.target !== pad)) return;
      const onPad = button === pad || directions.has(button);
      const coarse = pad && (event.pointerType === 'touch' || event.pointerType === 'pen' ||
        (event.pointerType === 'mouse' && globalThis.matchMedia?.('(any-pointer: coarse)').matches));
      if (button === pad && (!coarse || pad.querySelector?.('#needle-button:not([hidden])'))) return;
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      if (!onPad) { sendAction(action); return; }
      const stick = coarse && touchControl() === 'stick';
      const contact = { button, direction: null, stick, bounds: coarse && pad.getBoundingClientRect(), x: 0, y: 0 };
      const direction = stick ? sampleStick(contact, event) : button === pad ? rimDirection(event, pad, contact.bounds) : action;
      steer(event.pointerId, contact, direction);
    });
    const release = event => {
      if (held.get(event.pointerId)?.button !== button) return;
      const previous = currentDirection();
      held.delete(event.pointerId);
      drawThumb();
      notify(previous, 'release');
    };
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(type, release);
    button.addEventListener('pointermove', event => {
      // Releasing one mouse button during a chord emits pointermove, not pointerup.
      if (event.pointerType === 'mouse' && event.button === 0 && !(event.buttons & 1)) release(event);
      const contact = held.get(event.pointerId);
      if (contact?.button !== button) return;
      if (!contact.bounds && !['touch', 'pen'].includes(event.pointerType)) return;
      const direction = contact.stick ? sampleStick(contact, event) : buttonAt(event, contact);
      if (contact.direction !== direction) steer(event.pointerId, contact, direction);
      else if (contact.stick) drawThumb();
    });
    if (button === pad) continue;
    // Keep keyboard and assistive-technology activation one-shot.
    button.addEventListener('keydown', event => {
      if (event.key === 'Enter' && event.repeat) event.preventDefault();
    });
    button.addEventListener('click', event => { if (event.detail === 0) sendAction(action); });
  }
  return {
    currentDirection,
    touchStride,
    refreshLayout,
    reset() {
      const previous = currentDirection();
      held.clear();
      drawThumb();
      notify(previous, 'reset');
    }
  };
}
