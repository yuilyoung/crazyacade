import test from 'node:test';
import assert from 'node:assert/strict';
import { battleRating, harmonyCarryHint, liveScoreboard } from '../public/battle-scorebar.js';

const blue = {id:'b', team:'blue', alive:true, score:120, kills:2};
const pink = {id:'p', team:'pink', alive:false, score:120, kills:0};
const players = [blue, pink];
const team = {mode:'team', ruleSet:'classic', players};

test('classic shows survivors, confirmed KOs, personal score and tie-aware place', () => {
  const view = liveScoreboard(team, pink);
  assert.deepEqual(view.blue, {label:'블루 팀', symbol:'B', count:1, unit:'생존'});
  assert.deepEqual(view.pink, {label:'핑크 · 우리 팀', symbol:'P', count:0, unit:'생존'});
  assert.equal(view.objective, '팀 생존전');
  assert.deepEqual([view.score, view.kills, view.place, view.status], ['120점', '0', '공동 1위', '관전 중']);
  assert.equal(liveScoreboard(team, {...blue, bubbleTicks:8}).status, '구조 요청');
});

test('goal modes show delivered team points and the actual target independent of survivor count', () => {
  for (const [ruleSet, goal, label] of [['relay',3,'별 릴레이'],['harmony',7,'하모니']]) {
    const view = liveScoreboard({...team, ruleSet, relay:{goal, scores:{blue:0,pink:2}}}, pink);
    assert.equal(view.objective, label + ' · ' + goal + '점');
    assert.equal(view.blue.count, 0);
    assert.deepEqual([view.pink.count, view.pink.unit, view.status], [2, '점', '복귀 대기']);
  }
});

test('duel uses the local seat and never invents kills or a personal rank for observers', () => {
  const duel = {mode:'duel', players};
  const mine = liveScoreboard(duel, {...pink,kills:undefined});
  assert.deepEqual([mine.blue.label, mine.pink.label, mine.kills, mine.objective], ['상대','나','','1대1 생존전']);
  const spectator = liveScoreboard(duel, null);
  assert.deepEqual([spectator.blue.label,spectator.pink.label,spectator.score,spectator.kills,spectator.place,spectator.status], ['1P','2P','','','','관전 중']);
});

test('account ranking requires a signed-in member and confirmed rating, and handles a valid zero', () => {
  assert.equal(battleRating(null,1500).value, '게스트');
  assert.equal(battleRating('member',null).value, '미확인');
  assert.equal(battleRating('member',0).value, '브론즈');
  assert.deepEqual(battleRating('member',1250), {value:'골드',label:'등급 · 1,250 RP',detail:'내 등급 골드 · 1,250 RP'});
});

test('the Harmony carrier shows the payable points and only bonuses that can still increase them', () => {
  const me = {id:'me',name:'물빛',team:'blue'};
  const ally = {id:'ally',name:'구름',team:'blue'};
  const enemy = {id:'enemy',name:'별비',team:'pink'};
  function hint(passes,rescue,carrier=me,viewer=me) {
    const {holder,detail} = harmonyCarryHint({deliveryValue:1+passes+rescue,charges:{passes,rescue}},carrier,viewer);
    return holder + detail;
  }
  assert.equal(hint(0,0), '★ 내 별 · B 기지 전달 시 1점 · 새 아군 패스·구출 각 +1');
  assert.equal(hint(1,0,ally), '★ 아군 구름 · B 기지 전달 시 2점 · 새 아군 패스·구출 각 +1');
  assert.equal(hint(2,0), '★ 내 별 · B 기지 전달 시 3점 · 구출 +1');
  assert.equal(hint(0,1), '★ 내 별 · B 기지 전달 시 2점 · 새 아군 패스 +1');
  assert.equal(hint(2,1), '★ 내 별 · B 기지 전달 시 4점 · 최대 충전');
  assert.equal(hint(0,0,enemy), '★ 상대 별비 · P 기지 전달 시 1점 · 가로채기');
  assert.equal(hint(1,0,ally,{...me,bubbleTicks:8}), '★ 아군 구름 · B 기지 전달 시 2점');
});

test('a captured duel player sees the water-prison state, not a teammate rescue request', () => {
  const trapped = {...pink, alive:true, bubbleTicks:8};
  const duel = {mode:'duel', ruleSet:'classic', players:[blue, trapped]};
  assert.equal(liveScoreboard(duel, trapped).status, '물 감옥');
  assert.equal(liveScoreboard({...team, players:[blue, trapped]}, trapped).status, '구조 요청');
});
