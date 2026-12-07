import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { projectArena } from '../public/arena-viewmodel.js';

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const handler = app.slice(app.indexOf('function updateRescueAlert('), app.indexOf('function sendInput('));
const near = '아군 옆으로 다가가세요!';

function rescueAlert({ itemMode = true, darts = 0, bubbleTicks = 0, ruleSet = 'classic', phase = 'playing', team = 'blue' } = {}) {
  const players = [
    { id: 'me', team: 'blue', alive: true, bubbleTicks, darts },
    { id: 'ally', team, alive: true, name: '노리', bubbleTicks: 21 }
  ];
  const state = { players, itemMode, ruleSet, phase };
  const view = projectArena(state, { playerId: 'me', connection: 'connected' });
  const alert = { hidden: false, textContent: '' };
  runInNewContext(handler + '\nupdateRescueAlert(state.players, viewModel.view.me);', {
    state, viewModel: { view }, $: () => alert
  });
  return alert;
}

test('a free classic teammate gets an approach-only hint when darts are out of stock', () => {
  assert.deepEqual(rescueAlert(), { hidden: false, textContent: `구조 요청 · 노리 · 3초 남음 · ${near}` });
});

test('item-free classic never suggests firing even if the snapshot has a dart', () => {
  assert.ok(rescueAlert({ itemMode: false, darts: 1 }).textContent.endsWith(near));
});

test('classic still suggests firing when the player can use a dart', () => {
  assert.ok(rescueAlert({ darts: 1 }).textContent.endsWith('옆으로 다가가거나 다트를 쏘세요!'));
});

test('a trapped teammate waits and relay and harmony keep their nearby rescue hint', () => {
  assert.ok(rescueAlert({ darts: 1, bubbleTicks: 15 }).textContent.endsWith('팀원의 구조를 기다리고 있어요.'));
  for (const ruleSet of ['relay', 'harmony']) {
    assert.ok(rescueAlert({ darts: 1, ruleSet }).textContent.endsWith('옆으로!'));
  }
});

test('the rescue alert stays hidden outside play or with only a trapped opponent', () => {
  assert.equal(rescueAlert({ phase: 'finished' }).hidden, true);
  assert.equal(rescueAlert({ team: 'pink' }).hidden, true);
});
