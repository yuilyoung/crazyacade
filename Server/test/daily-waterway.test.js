import test from 'node:test';
import assert from 'node:assert/strict';
import {createDailyWaterway, waterwayForDate, waterwayDirections} from '../public/daily-waterway.js';
import {createLayout, MAP_IDS} from '../public/map-catalog.js';

const today = waterwayForDate(Date.parse('2026-12-02T00:00:00Z'));
const player = {id: 'human', x: 1, y: 1, alive: true, bubbleTicks: 0};
const game = {mapId: today.mapId, roomId: 'private-room', matchId: 'first', practice: true, ruleSet: 'classic', phase: 'playing', orbs: [], tick: 1};
const orb = {ownerId: player.id, ...today.launch, fuse: 15};
function store() {
  const items = new Map();
  return {get length() {return items.size;}, key: i => [...items.keys()][i], getItem: key => items.get(key) ?? null,
    setItem: (key, value) => items.set(key, String(value)), removeItem: key => items.delete(key)};
}
function complete(attempt, finish = 14) {
  attempt.start(today);
  attempt.observe(game, player);
  attempt.observe({...game, tick: 5, orbs: [orb]}, {...player, ...today.launch});
  attempt.observe({...game, tick: finish, orbs: [orb]}, {...player, ...today.safe});
}

test('the Seoul course changes at midnight and every marked two-step escape is open and off the blast axes', () => {
  const lastMinute = Date.parse('2026-12-02T14:59:59.999Z');
  assert.equal(waterwayForDate(lastMinute).day, '2026-12-02');
  assert.equal(waterwayForDate(lastMinute + 1).day, '2026-12-03');
  assert.deepEqual(waterwayForDate(lastMinute), today);
  const maps = new Set();
  for (let i = 0; i < 6; i++) {
    const route = waterwayForDate(lastMinute + i * 86400000), {launch, safe} = route;
    const layout = createLayout(route.mapId, 'team');
    const free = (x, y) => !layout.solid.has(x + ',' + y) && !layout.soft.has(x + ',' + y);
    for (let x=1; x<=launch.x; x++) assert.ok(free(x, 1));
    for (let y=1; y<=launch.y; y++) assert.ok(free(launch.x, y));
    for (const p of [safe, {x:safe.x,y:launch.y}]) assert.ok(free(p.x,p.y));
    assert.equal(Math.abs(launch.x-safe.x), 1);
    assert.equal(Math.abs(launch.y-safe.y), 1);
    assert.match(waterwayDirections(launch,safe), /칸 · .+칸/);
    maps.add(route.mapId);
  }
  assert.deepEqual(maps, new Set(MAP_IDS));
});

test('server-confirmed position, ownership and a live safe arrival are required', () => {
  const run = createDailyWaterway({historyStorage: store(), attemptStorage: store()});
  run.start(today);
  run.observe({...game, orbs:[orb]}, {...player, ...today.launch, isBot: true});
  assert.equal(run.active, null);
  run.start(today);
  run.observe(game, {...player, ...today.safe});
  assert.equal(run.active.stage, 'route');
  run.observe(game, {...player, ...today.launch});
  assert.equal(run.active.stage, 'plant');
  run.observe({...game, orbs:[{...orb, ownerId:'another'}]}, {...player, ...today.safe});
  assert.equal(run.active.stage, 'plant');
  run.observe({...game,tick:9,orbs:[orb]}, {...player, ...today.launch});
  assert.equal(run.active.stage, 'escape');
  run.observe({...game,tick:10,orbs:[]}, {...player,...today.safe});
  assert.equal(run.active.stage, 'failed', 'chain detonation ended this attempt');
  assert.equal(run.best(today.day), null);
});

test('finishes once on authoritative match ticks, keeps the fastest across tabs, and ignores other modes', () => {
  const historyStorage = store(), first = createDailyWaterway({historyStorage, attemptStorage: store()});
  const second = createDailyWaterway({historyStorage, attemptStorage: store()});
  complete(first, 12); complete(second, 15); complete(second, 11);
  assert.equal(first.best(today.day), 11);
  first.observe({...game, tick:111, phase:'finished'}, player);
  assert.equal(first.active.ticks,12);
  for (const other of [{training: {}}, {series: {}}, {practice:false}, {ruleSet:'relay'}, {matchmaking:{}}, {quickDuel:true}]) {
    first.start(today); first.observe({...game,...other},player);
    assert.equal(first.active, null);
  }
  assert.equal(first.best('2026-12-03'), null);
});

test('a reload can only resume its reserved practice room and player; midnight preserves the original day', () => {
  const historyStorage=store(), attemptStorage=store(), opts={historyStorage,attemptStorage};
  const original=createDailyWaterway(opts);
  const setup={mapId:'lagoon',itemMode:false,mode:'team',ruleSet:'relay',seriesMode:'party3',humanSlots:2,teamPreference:'pink'};
  original.start(today,setup);
  original.observe({...game,tick:5,orbs:[orb]}, {...player,...today.launch});
  const next=createDailyWaterway(opts);
  next.resume({practice:true,playerId:player.id,roomId:game.roomId});
  assert.equal(next.active.stage,'escape'); assert.equal(next.active.day,today.day);
  assert.deepEqual(next.active.selection,setup);
  next.observe({...game,tick:7,orbs:[orb]}, {...player,...today.safe}); assert.equal(next.best(today.day),7);
  next.resume({practice:true,playerId:'someone-else',roomId:game.roomId}); assert.equal(next.active,null);
  complete(original);
  original.observe({...game,matchId:'new-match'},player); assert.equal(original.active,null);
});

test('storage denial preserves this tab’s result and trapped or eliminated players cannot finish', () => {
  const blocked = new Proxy({}, {get(){throw new Error('blocked');}});
  const run = createDailyWaterway({historyStorage:blocked,attemptStorage:blocked});
  complete(run, 12); assert.equal(run.best(today.day),12);
  for (const change of [{bubbleTicks:2}, {alive:false}]) {
    run.start(today); run.observe({...game,tick:4,orbs:[orb]}, {...player,...today.launch});
    run.observe({...game,tick:6,orbs:[orb]}, {...player,...today.safe,...change});
    assert.equal(run.active.stage,'failed'); assert.equal(run.best(today.day),12);
  }
});
