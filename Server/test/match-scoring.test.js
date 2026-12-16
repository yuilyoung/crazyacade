import { test } from 'node:test';
import assert from 'node:assert/strict';
import { awardScore, finishScores } from '../src/match-scoring.js';
import * as combat from '../src/combat.js';

test('duel finalizes the original roster once, breaks ties by player ID and keeps account IDs private', () => {
  const winner = { id: 'z', userId: 'member-a', name: 'Zoe', score: 10 };
  const departed = { id: 'a', userId: 'member-z', name: 'Ace', score: 210 };
  const room = {
    roster: [winner, departed], players: new Map([[winner.id, winner]]),
    result: { winnerId: winner.userId }
  };

  finishScores(room);
  combat.finishScores(room);
  assert.equal(winner.score, 210);
  assert.deepEqual(room.participants.map(p => [p.userId, p.score]), [['member-a', 210], ['member-z', 210]]);
  assert.deepEqual(room.result.scoreboard.map(p => [p.id, p.score]), [['a', 210], ['z', 210]]);
  assert.ok(room.result.scoreboard.every(row => !Object.hasOwn(row, 'userId')));
  winner.score = 0;
  assert.equal(room.participants[0].score, 210);
  assert.equal(room.result.scoreboard[1].score, 210);
});

test('a draw never earns a win bonus and falls back to active players without a roster', () => {
  const blue = { id: 'a', team: 'blue' };
  const pink = { id: 'b', team: 'pink' };
  const room = {
    players: new Map([['a', blue], ['b', pink]]),
    result: { draw: true, winnerTeam: 'blue' }
  };

  awardScore(pink, 10);
  combat.awardScore(pink, 5);
  finishScores(room);
  assert.deepEqual(room.result.scoreboard.map(p => [p.id, p.score]), [['b', 15], ['a', 0]]);
});
