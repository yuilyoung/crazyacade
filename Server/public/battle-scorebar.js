import { ratingLabel, scorePlace } from './player-rating.js';

const validCount = value => Number.isSafeInteger(value) && value >= 0;

export function liveScoreboard(state, me) {
  const players = state.players || [];
  const team = state.mode === 'team';
  const goal = ['harmony', 'relay'].includes(state.ruleSet) ? state.relay : null;
  const objective = goal
    ? (state.ruleSet === 'harmony' ? '하모니' : '별 릴레이') + (validCount(goal.goal) ? ' · ' + goal.goal + '점' : '')
    : team ? '팀 생존전' : '1대1 생존전';
  function side(key, index, name) {
    const fighter = players[index];
    const mine = Boolean(me && (team ? me.team === key : me.id === fighter?.id));
    const label = team ? name + (mine ? ' · 우리 팀' : ' 팀') : me && fighter ? (mine ? '나' : '상대') : index + 1 + 'P';
    const alive = team ? players.filter(p => p.alive && p.team === key).length : Number(Boolean(fighter?.alive));
    const count = goal ? (validCount(goal.scores?.[key]) ? goal.scores[key] : '–') : alive;
    const symbol = team ? (key === 'blue' ? 'B' : 'P') : String(index + 1);
    return { label, symbol, count, unit: goal ? '점' : '생존' };
  }
  const status = !me ? '관전 중' : me.bubbleTicks > 0 ? (team ? '구조 요청' : '물 감옥') : !me.alive ? (goal ? '복귀 대기' : '관전 중') : '';
  return { blue: side('blue', 0, '블루'), pink: side('pink', 1, '핑크'), objective, status,
    score: validCount(me?.score) ? me.score.toLocaleString('ko-KR') + '점' : '',
    kills: validCount(me?.kills) ? String(me.kills) : '',
    place: me && validCount(me.score) ? scorePlace(players, me) : ''
  };
}

export function battleRating(memberId, rating) {
  if (!memberId) return { value: '게스트', label: '등급', detail: '게스트 계정' };
  const detail = ratingLabel(rating);
  if (!detail) return { value: '미확인', label: '등급', detail: '등급 미확인' };
  const [tier, points] = detail.split(' · ');
  return { value: tier, label: '등급 · ' + points, detail: '내 등급 ' + detail };
}

export function renderLiveScoreboard(get, board) {
  function set(id, text) {
    const node = get(id);
    if (node.textContent !== String(text)) node.textContent = text;
  }
  set('battle-objective', board.objective);
  for (const key of ['blue', 'pink']) {
    const side = board[key];
    for (const field of ['label', 'symbol', 'count', 'unit']) set(key + '-' + field, side[field]);
  }
  set('battle-player-status', board.status);
  const status = get('battle-player-status');
  if (status.hidden !== !board.status) status.hidden = !board.status;
  for (const [id, value] of [['battle-score', board.score], ['battle-ko', board.kills], ['battle-place', board.place]]) {
    set(id, value);
    get(id).parentElement.hidden = !value;
  }
}
