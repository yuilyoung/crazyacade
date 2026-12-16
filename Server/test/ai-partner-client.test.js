import test from 'node:test';
import assert from 'node:assert/strict';
import { practiceSelection, aiPartnerLabel } from '../public/practice-selection.js';

const saved = {itemMode: true, practiceItem: 'dash'};
test('partner invite overrides party rules and omits the equipped practice item for both styles', () => {
  for (const aiPartnerStyle of ['rescue', 'block']) {
    assert.deepEqual(practiceSelection({...saved, aiPartnerStyle}), {
      aiPartnerStyle, ruleSet: 'classic', seriesMode: 'single',
    });
  }
});

test('ordinary practice, training and daily courses never adopt partner settings', () => {
  assert.deepEqual(practiceSelection(saved), {practiceItemId: 'dash'});
  assert.deepEqual(practiceSelection({...saved, itemMode: false}), {});
  assert.deepEqual(practiceSelection({...saved, practiceItem: 'none'}), {});
  assert.deepEqual(practiceSelection({...saved, aiPartnerStyle: 'other'}), {practiceItemId: 'dash'});
  assert.deepEqual(practiceSelection({...saved, aiPartnerStyle: 'block', training: true}), {});
  assert.deepEqual(practiceSelection({...saved, aiPartnerStyle: 'rescue', route: {mapId:'garden'}}), {
    dailyCourse: true, mapId:'garden', ruleSet:'classic', itemMode:true, seriesMode:'single',
  });
});

test('partner label uses the confirmed teammate, not a bot slot or the last dialog selection', () => {
  const state = {practice:true, players:[{id:'first',name:'봇 1'}, {id:'partner',name:'차단 AI'}],
    aiPartner:{style:'block',playerId:'partner'}};
  assert.equal(aiPartnerLabel(state), '파트너 차단 AI · 통로 차단 · 비랭크');
  assert.equal(aiPartnerLabel({...state, practice:false}), '');
  assert.equal(aiPartnerLabel({...state, aiPartner:undefined}), '');
  assert.equal(aiPartnerLabel({...state, aiPartner:{style:'unknown',playerId:'partner'}}), '');
  assert.equal(aiPartnerLabel({...state, players:[]}), '');
  assert.equal(aiPartnerLabel({...state, aiPartner:{style:'rescue',playerId:'first'}}), '파트너 봇 1 · 구출 우선 · 비랭크');
});
