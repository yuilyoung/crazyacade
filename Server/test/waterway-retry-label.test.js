import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { waterwayForDate } from '../public/daily-waterway.js';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const start = app.indexOf('function waterwayRetryLabel(');
const wiring = app.slice(start < 0 ? app.indexOf('function refreshWaterwayDate(') : start,
  app.indexOf("window.addEventListener('storage'"));

function setup({ finished = true, active = true } = {}) {
  let now = Date.parse('2026-12-09T14:59:59Z');
  let rollover, visibility;
  const controls = {
    'daily-waterway-retry': { textContent: '다시 도전' },
    'replay-button': { textContent: '물길 다시 도전' }
  };
  runInNewContext(wiring, {
    $: id => controls[id], renderWaterwayLobby() {},
    dailyWaterway: { active: active ? { day: '2026-12-09' } : null },
    state: { phase: finished ? 'finished' : 'playing' },
    Date: { now: () => now }, waterwayForDate: () => waterwayForDate(now),
    setTimeout: callback => { rollover = callback; },
    document: { hidden: false, addEventListener: (_, fn) => { visibility = fn; } }
  });
  return {
    labels: () => Object.values(controls).map(button => button.textContent),
    midnight: () => { now += 2000; },
    rollover: () => rollover(),
    visibility: () => visibility()
  };
}

test('both retry buttons show that a completed result will start the new Korean-day course', () => {
  const ui = setup();
  assert.deepEqual(ui.labels(), ['다시 도전', '물길 다시 도전']);
  ui.midnight();
  ui.rollover();
  assert.deepEqual(ui.labels(), ['오늘 코스로 도전', '오늘 코스로 도전']);
});

test('returning to a visible tab updates both buttons even before a delayed midnight timer runs', () => {
  const ui = setup();
  ui.midnight();
  ui.visibility();
  assert.deepEqual(ui.labels(), ['오늘 코스로 도전', '오늘 코스로 도전']);
});

test('date refresh does not overwrite unrelated or unfinished result replay text', () => {
  for (const options of [{ active: false }, { finished: false }]) {
    const ui = setup(options);
    ui.midnight();
    ui.rollover();
    assert.equal(ui.labels()[1], '물길 다시 도전');
  }
});
