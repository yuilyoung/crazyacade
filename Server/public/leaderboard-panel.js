import { tierNames } from './player-rating.js';

export function createLeaderboardPanel(document, fetchImpl = globalThis.fetch) {
  const $ = id => document.getElementById(id);
  const numeric = value => Number.isFinite(Number(value)) ? Number(value) : 0;
  let generation = 0;
  return async function refreshLeaderboard() {
    const latest = ++generation;
    $('refresh-leaderboard').disabled = true;
    try {
      const response = await fetchImpl('/api/leaderboard', { cache: 'no-store', signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new Error('unavailable');
      const data = await response.json();
      if (!Array.isArray(data.entries)) throw new Error('invalid');
      if (latest !== generation) return;
      $('leaderboard-note').textContent = data.source === 'demo'
        ? '개발 서버 임시 랭킹 · 서버를 재시작하면 초기화됩니다. 정식 계정 전적과 별개입니다.'
        : '인증된 경기 결과로 집계한 랭킹입니다. 상대 팀과 우리 팀의 레이팅, 경기 결과에 따라 레이팅이 달라져요.';
      const rows = document.createDocumentFragment();
      for (const entry of data.entries) {
        const tr = document.createElement('tr');
        for (const value of [entry.rank, entry.name, tierNames[entry.tier] || entry.tier, entry.rating, `${numeric(entry.wins)} / ${numeric(entry.losses)} / ${numeric(entry.draws)}`, numeric(entry.score)]) {
          const td = document.createElement('td'); td.textContent = String(value ?? '—'); tr.append(td);
        }
        tr.children[2].className = 'rank-tier';
        const badge = document.createElement('span'); badge.className = Object.hasOwn(tierNames, entry.tier) ? `tier ${entry.tier}` : 'tier';
        badge.textContent = tierNames[entry.tier] || '—'; tr.children[2].replaceChildren(badge);
        rows.append(tr);
      }
      $('leaderboard-rows').replaceChildren(rows);
      $('leaderboard-empty').hidden = data.entries.length > 0;
    } catch {
      if (latest !== generation) return;
      $('leaderboard-rows').replaceChildren();
      $('leaderboard-empty').hidden = true;
      $('leaderboard-note').textContent = '랭킹을 불러오지 못했어요. 새로고침으로 다시 시도해 주세요.';
    } finally { if (generation === latest) $('refresh-leaderboard').disabled = false; }
  };
}
