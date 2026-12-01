import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildEmailReturnUrl, buildInviteUrl, joinDestination, parseInvite } from '../public/invite.js';

test('invite links carry only the selected room configuration on the current origin and path', () => {
  const link = buildInviteUrl('https://player:password@arena.example/play?access_token=secret&name=Original#refresh_token=hidden', {
    roomId: '우리 방 & 친구?', mode: 'team', mapId: 'candy', itemMode: false, ruleSet: 'relay',
    name: 'Private name', accessToken: 'private-token', skinId: 'mint', characterId: 'bibi'
  });
  const url = new URL(link);
  assert.equal(url.origin, 'https://arena.example');
  assert.equal(url.pathname, '/play');
  assert.equal(url.username, '');
  assert.equal(url.password, '');
  assert.equal(url.hash, '');
  assert.deepEqual([...url.searchParams], [
    ['room', '우리 방 & 친구?'], ['mode', 'team'], ['map', 'candy'], ['items', '0'], ['rules', 'relay']
  ]);
  assert.ok(!link.includes('secret') && !link.includes('private-token'));
});

test('valid invitation choices round trip without losing encoded room names', () => {
  for (const [mode, mapId, itemMode, ruleSet] of [
    ['team', 'garden', true, 'classic'], ['team', 'lagoon', false, 'relay'],
    ['team', 'candy', true, 'relay'], ['duel', 'lagoon', false, 'classic']
  ]) {
    const expected = { roomId: '친구 + 50% / ?&=#', mode, mapId, itemMode, ruleSet };
    const link = buildInviteUrl('http://localhost:3000/arena/', expected);
    assert.deepEqual(parseInvite(new URL(link).search), expected);
  }
});

test('missing and unrecognized query values fall back to safe lobby choices', () => {
  const defaults = { roomId: '', mode: 'team', mapId: 'garden', itemMode: true, ruleSet: 'classic' };
  assert.deepEqual(parseInvite(''), defaults);
  assert.deepEqual(parseInvite('?mode=party&map=secret&items=false&rules=ranked&name=Other&skinId=mint'), defaults);
  assert.deepEqual(parseInvite('?mode=TEAM&map=GARDEN&items=2&rules=RELAY'), defaults);
});

test('duel invitations cannot request the team relay rule', () => {
  assert.deepEqual(parseInvite('?room=duel-room&mode=duel&map=candy&items=0&rules=relay'), {
    roomId: 'duel-room', mode: 'duel', mapId: 'candy', itemMode: false, ruleSet: 'classic'
  });
  const link = buildInviteUrl('https://arena.example/', {
    roomId: 'duel-room', mode: 'duel', mapId: 'garden', itemMode: true, ruleSet: 'relay'
  });
  assert.equal(new URL(link).searchParams.get('rules'), 'classic');
});

test('room names are trimmed and bounded before they reach the join form', () => {
  assert.equal(parseInvite('?room=%20%20hello%20%20').roomId, 'hello');
  assert.equal(parseInvite(`?room=${'x'.repeat(80)}`).roomId, 'x'.repeat(64));
  const link = buildInviteUrl('https://arena.example/', { roomId: `  ${'a'.repeat(80)}  ` });
  assert.equal(new URL(link).searchParams.get('room'), 'a'.repeat(64));
});

test('invalid builder values cannot export unsupported game settings', () => {
  const link = buildInviteUrl('https://arena.example/', {
    roomId: {}, mode: ['team'], mapId: 'unknown', itemMode: 'false', ruleSet: true
  });
  assert.deepEqual([...new URL(link).searchParams], [
    ['room', ''], ['mode', 'team'], ['map', 'garden'], ['items', '1'], ['rules', 'classic']
  ]);
});

test('private AI practice rooms cannot produce invitation links', () => {
  assert.throws(() => buildInviteUrl('https://arena.example/', {
    roomId: 'private-practice-room', mode: 'team', practice: true
  }), /practice/i);
});

test('invitation destinations must use a web origin', () => {
  assert.throws(() => buildInviteUrl('javascript:alert(1)', { roomId: 'friends' }), /origin|protocol/i);
});

test('small friend invitations share human capacity but never a personal team preference', () => {
  for (const humanSlots of [2, 4, 6]) {
    const url = new URL(buildInviteUrl('https://arena.example/', { mode: 'team', humanSlots, teamPreference: 'pink' }));
    assert.equal(url.searchParams.get('humans'), String(humanSlots));
    assert.equal(url.searchParams.size, 6);
    const parsed = parseInvite(url.search);
    assert.equal(parsed.humanSlots, humanSlots);
    assert.equal(Object.hasOwn(parsed, 'teamPreference'), false);
  }
});

test('default, invalid and duel invitations retain the original five fields', () => {
  for (const humanSlots of [undefined, 8, 1, 3, '2', null, 99]) {
    const url = new URL(buildInviteUrl('https://arena.example/', { humanSlots }));
    assert.equal(url.searchParams.size, 5);
    assert.equal(url.searchParams.has('humans'), false);
  }
  assert.equal(new URL(buildInviteUrl('https://arena.example/', { mode: 'duel', humanSlots: 2 })).searchParams.has('humans'), false);
  for (const query of ['?humans=1', '?humans=3', '?humans=2.0', '?humans=02', '?humans=8', '?mode=duel&humans=4']) {
    assert.equal(Object.hasOwn(parseInvite(query), 'humanSlots'), false);
  }
});

test('new map and harmony invitation roundtrips keep only safe public choices', () => {
  for (const mapId of ['harbor','festival','canal']) {
    const invite=buildInviteUrl('https://example.com/?access_token=secret#token', {roomId:'harmony-friends',mode:'team',mapId,ruleSet:'harmony',humanSlots:2,resumeToken:'secret'});
    const parsed=parseInvite(new URL(invite).search);
    assert.equal(parsed.mapId,mapId);assert.equal(parsed.ruleSet,'harmony');assert.equal(parsed.humanSlots,2);
    assert.ok(!invite.includes('secret'));assert.equal(parseInvite('?mode=duel&rules=harmony').ruleSet,'classic');
  }
});

test('party invitations roundtrip the team series without exporting private data or progress', () => {
  const url = new URL(buildInviteUrl('https://arena.example/play?access_token=secret#refresh_token=hidden', {
    roomId: 'three rounds & friends', mode: 'team', mapId: 'festival', itemMode: false,
    ruleSet: 'harmony', humanSlots: 2, seriesMode: 'party3',
    series: { id: 'private-series', round: 3, points: { blue: 7, pink: 2 } },
    rating: 2000, resumeToken: 'private-resume'
  }));
  assert.deepEqual([...url.searchParams], [
    ['room', 'three rounds & friends'], ['mode', 'team'], ['map', 'festival'],
    ['items', '0'], ['rules', 'harmony'], ['humans', '2'], ['series', 'party3']
  ]);
  assert.equal(url.hash, '');
  assert.deepEqual(parseInvite(url.search), {
    roomId: 'three rounds & friends', mode: 'team', mapId: 'festival',
    itemMode: false, ruleSet: 'harmony', humanSlots: 2, seriesMode: 'party3'
  });
});

test('duel and unsupported series requests cannot enter the team party flow through an invitation', () => {
  for (const seriesMode of ['single', 'party4', 'PARTY3', true, 3]) {
    const url = new URL(buildInviteUrl('https://arena.example/', { seriesMode }));
    assert.equal(url.searchParams.has('series'), false);
    assert.equal(Object.hasOwn(parseInvite(`?series=${seriesMode}`), 'seriesMode'), false);
  }
  const duel = new URL(buildInviteUrl('https://arena.example/', { mode: 'duel', seriesMode: 'party3' }));
  assert.equal(duel.searchParams.has('series'), false);
  assert.equal(Object.hasOwn(parseInvite('?mode=duel&series=party3'), 'seriesMode'), false);
});

test('automatic match rooms never produce private invitation links', () => {
  for (const matchmaking of [{ source: 'demo', requiredPlayers: 8 }, { source: 'supabase', requiredPlayers: 8 }, true]) {
    assert.throws(() => buildInviteUrl('https://arena.example/', {
      roomId: 'assigned-room', mode: 'team', matchmaking
    }), /match/i);
  }
  assert.throws(() => buildInviteUrl('https://arena.example/', { roomId: 'assigned-duel', mode: 'duel', quickDuel: true }), /match/i);
});

test('a blank duel requests server pairing and named or team rooms retain their existing identities', () => {
  assert.deepEqual(joinDestination({ roomId: '  ', mode: 'duel', mapId: 'lagoon' }), { quickDuel: true });
  assert.deepEqual(joinDestination({ roomId: ' 초대 ', mode: 'duel' }), { roomId: '초대' });
  assert.deepEqual(joinDestination({ mode: 'team', mapId: 'harbor', itemMode: false, ruleSet: 'harmony', humanSlots: 2, seriesMode: 'party3' }),
    { roomId: 'team-quick-harbor-basic-harmony-humans2-party3' });
  assert.deepEqual(joinDestination({ mode: 'team', mapId: 'garden', itemMode: true, ruleSet: 'classic', humanSlots: 8 }),
    { roomId: 'team-quick-garden-items-classic' });
});

test('quick-duel confirmation returns preserve map and rules without an assigned room or account data', () => {
  const url = new URL(buildEmailReturnUrl('https://arena.example/play?room=private#refresh_token=secret',
    { mode: 'team', mapId: 'lagoon', roomId: 'stale', ruleSet: 'harmony', itemMode: false, humanSlots: 2 }, 'quick', 'pink'));
  assert.equal(url.searchParams.get('play'), 'quick');
  assert.deepEqual(parseInvite(url.search), { mode: 'duel', roomId: '', mapId: 'lagoon', ruleSet: 'classic', itemMode: false });
  assert.equal(url.searchParams.has('room'), false);
  assert.doesNotMatch(url.href, /private|secret|stale|pink/);
});

test('signup returns to the selected online action and retains a personal team only in eligible friend matches', () => {
  const page = 'https://arena.example/play?access_token=private#refresh_token=secret';
  const selection = { roomId: '모임', mode: 'team', mapId: 'harbor', humanSlots: 4, ruleSet: 'harmony', seriesMode: 'party3' };
  const friend = new URL(buildEmailReturnUrl(page, selection, 'friend', 'pink'));
  assert.equal(friend.searchParams.get('play'), 'friend');
  assert.equal(friend.searchParams.get('team'), 'pink');
  assert.deepEqual(parseInvite(friend.search), { ...selection, itemMode: true });
  assert.doesNotMatch(friend.href, /private|secret/);
  for (const changes of [{ humanSlots: 8 }, { mode: 'duel' }]) {
    const url = new URL(buildEmailReturnUrl(page, { ...selection, ...changes }, 'friend', 'pink'));
    assert.equal(url.searchParams.has('team'), false);
  }
  const ranked = new URL(buildEmailReturnUrl(page, selection, 'ranked', 'blue'));
  assert.equal(ranked.href, 'https://arena.example/play?play=ranked');
  assert.equal(buildEmailReturnUrl(page, selection, null, 'blue'), buildInviteUrl(page, selection));
  assert.equal(buildEmailReturnUrl(page, null, null), 'https://arena.example/play');
});
