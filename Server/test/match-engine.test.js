import { LEGACY_ARENA } from '../public/arena-geometry.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ruleFor } from '../src/rules.js';
import { stepMatch, queueInput } from '../src/match-engine.js';
import { initializeMapFeatures } from '../src/map-features.js';
import { createLayout } from '../src/catalog.js';
import { arenaHazards } from '../src/hazards.js';

function fixture(ruleSet='harmony') {
  const room={ruleSet,mode:'team',mapId:'harbor',itemMode:true,tick:99,players:new Map(),items:new Map(),orbs:new Map(),waves:[],dartEffects:[],...createLayout('harbor', 'team', { arena: LEGACY_ARENA })};
  const player={id:'p',userId:'u',team:'blue',alive:true,bubbleTicks:0,connected:true,socket:{readyState:1,OPEN:1},x:6,y:2,facing:'up',range:4,darts:1,maxOrbs:1,activeOrbs:0,bombsPlaced:0,nextMoveTick:0};
  room.players.set(player.id,player);initializeMapFeatures(room);ruleFor(room).initialize(room);
  return {room,player};
}
test('every selected rule exposes lifecycle and detached presentation through the same contract',()=>{
  for(const ruleSet of ['classic','relay','harmony']) {
    const {room}=fixture(ruleSet), rule=ruleFor(room);
    for(const method of ['initialize','step','result','snapshot'])assert.equal(typeof rule[method],'function');
    if(ruleSet==='classic')assert.equal(rule.result(room).winnerTeam,'blue');
    else { room.players.set('enemy',{id:'enemy',team:'pink',alive:false}); assert.equal(rule.result(room),null); const publicState=rule.snapshot(room);publicState.relay.scores.blue=99; assert.equal(room.relay.scores.blue,0); }
  }
});
test('gate closes before movement, passes, darts, blasts and neutral hazard prediction',()=>{
  const {room,player}=fixture();
  const target={id:'target',team:'blue',x:6,y:5,alive:true,bubbleTicks:12,connected:true};room.players.set(target.id,target);
  room.relay.carrierId=player.id;room.relay.star=null;
  queueInput(player,'up');queueInput(player,'use_dart');queueInput(player,'pass_star');
  room.orbs.set('6,2',{x:6,y:2,fuse:1,range:4,ownerId:player.id});
  stepMatch(room);
  assert.equal(room.solid.has('6,3'),true);assert.deepEqual([player.x,player.y],[6,2]);
  assert.equal(target.bubbleTicks,11,'closed gate blocks rescue dart and explosion');
  assert.equal(room.waves.some(w=>w.x===6&&w.y>=3),false);
  assert.equal(room.relay.passEffects.length,0);
  room.orbs.set('6,2',{x:6,y:2,fuse:5,range:4});
  assert.equal(arenaHazards(room).deadlines.has('6,5'),false);
});
test('occupying a closing gate holds it open until a player leaves; then all actions see closure',()=>{
  const {room,player}=fixture();player.y=3;
  stepMatch(room);assert.equal(room.solid.has('6,3'),false);
  queueInput(player,'down');stepMatch(room);assert.equal(player.y,2);assert.equal(room.solid.has('6,3'),false);
  stepMatch(room);assert.equal(room.solid.has('6,3'),true);
});
test('bot pass decisions execute ordinary pass input and charge harmony without privileged transfer',()=>{
  const {room,player}=fixture();room.tick=2;room.solid.clear();room.soft.clear();room.mapFeatures=null;
  Object.assign(player,{x:6,y:5,isBot:true,facing:'right'});
  room.relay.carrierId=player.id;room.relay.star=null;
  const ally={id:'ally',team:'blue',x:3,y:5,alive:true,bubbleTicks:0,connected:true,socket:{readyState:1,OPEN:1}};room.players.set(ally.id,ally);
  stepMatch(room);
  assert.equal(room.relay.carrierId,ally.id);assert.equal(player.passes,1);
  assert.equal(room.relay.passRecipients.size,1);assert.equal(room.relay.nextPassTick,13);
});
test('both movement and ranged dart rescues charge the carried team once and a drop clears actual charges',()=>{
  for(const action of ['right','use_dart']) {
    const {room,player}=fixture();room.tick=1;room.solid.clear();room.soft.clear();room.mapFeatures=null;
    Object.assign(player,{x:2,y:5,facing:'right'});
    const carrier={id:'carrier',team:'blue',x:8,y:5,alive:true,bubbleTicks:0,connected:true,socket:{readyState:1,OPEN:1}};
    const trapped={id:'trapped',team:'blue',x:4,y:5,alive:true,bubbleTicks:10,connected:true,socket:{readyState:1,OPEN:1}};
    room.players.set(carrier.id,carrier);room.players.set(trapped.id,trapped);room.relay.carrierId=carrier.id;room.relay.star=null;
    queueInput(player,action);stepMatch(room);
    assert.equal(trapped.bubbleTicks,0);assert.equal(player.rescues,1);assert.equal(room.relay.rescueCharge,1);
    carrier.connected=false;stepMatch(room);assert.equal(room.relay.rescueCharge,0);assert.equal(room.relay.carrierId,null);
  }
});

test('wall collision counter excludes cooldown, bubbles, bombs and free movement',()=>{
  const {room,player}=fixture('classic');room.mapFeatures=null;room.solid.clear();room.soft.clear();
  Object.assign(player,{x:1,y:1,nextMoveTick:0});
  queueInput(player,'left');stepMatch(room);assert.equal(player.wallHits,1);
  player.nextMoveTick=room.tick+5;queueInput(player,'left');stepMatch(room);assert.equal(player.wallHits,1);
  player.nextMoveTick=0;player.bubbleTicks=5;queueInput(player,'left');stepMatch(room);assert.equal(player.wallHits,1);
  player.bubbleTicks=0;room.orbs.set('2,1',{x:2,y:1,fuse:20});queueInput(player,'right');stepMatch(room);assert.equal(player.wallHits,1);
  room.orbs.clear();room.soft.add('2,1');queueInput(player,'right');stepMatch(room);assert.equal(player.wallHits,2);
  room.soft.clear();queueInput(player,'right');stepMatch(room);assert.equal(player.wallHits,2);assert.equal(player.x,2);
});

test('key release preserves a tapped step and cancels only an unconsumed held repeat', () => {
  const {room, player}=fixture('classic');
  room.tick=0; room.soft.clear(); room.solid.clear(); room.mapFeatures=null;
  Object.assign(player,{x:2,y:3,nextMoveTick:0});
  queueInput(player,'right'); queueInput(player,'right','repeat'); queueInput(player,'right','release');
  stepMatch(room); assert.equal(player.x,3);
  queueInput(player,'right','repeat'); stepMatch(room); // still cooling down
  queueInput(player,'place_orb'); queueInput(player,'right','release');
  stepMatch(room); assert.equal(player.x,3); assert.equal(player.bombsPlaced,1);
  queueInput(player,'up','repeat'); queueInput(player,'right','release');
  stepMatch(room); assert.equal(player.y,4);
});

test('a held fallback follows a fresh tap without replacing or duplicating it', () => {
  const {room, player}=fixture('classic');
  room.tick=0; room.soft.clear(); room.solid.clear(); room.mapFeatures=null;
  Object.assign(player,{x:2,y:3,nextMoveTick:0});
  queueInput(player,'right'); queueInput(player,'right','release'); queueInput(player,'up','repeat');
  stepMatch(room); assert.deepEqual([player.x,player.y],[3,3]);
  stepMatch(room); assert.deepEqual([player.x,player.y],[3,3]);
  stepMatch(room); assert.deepEqual([player.x,player.y],[3,4]);
  queueInput(player,'place_orb','release'); queueInput(player,'up','invalid');
  stepMatch(room); stepMatch(room);
  assert.equal(player.bombsPlaced,0); assert.deepEqual([player.x,player.y],[3,4]);
});

test('actual pickups increase simultaneous bombs, blast footprint and movement cadence',()=>{
  const {room,player}=fixture('classic');room.mapFeatures=null;room.solid.clear();room.soft.clear();
  Object.assign(player,{x:2,y:3,nextMoveTick:0,maxOrbs:1,range:3,speedLevel:0,activeOrbs:0});
  const pickup=(x,type)=>{room.items.set(`${x},3`,{x,y:3,type});queueInput(player,'right');stepMatch(room);};
  pickup(3,'orb');assert.equal(player.maxOrbs,2);
  // The movement request remains queued until the server cooldown permits it.
  pickup(4,'wave');stepMatch(room);assert.equal(player.range,4);
  pickup(5,'dash');stepMatch(room);assert.equal(player.speedLevel,1);
  const x=player.x;queueInput(player,'right');stepMatch(room);assert.equal(player.x,x+1);
  queueInput(player,'place_orb');stepMatch(room);queueInput(player,'right');stepMatch(room);
  queueInput(player,'place_orb');stepMatch(room);assert.equal(room.orbs.size,2);
  queueInput(player,'right');stepMatch(room);queueInput(player,'place_orb');stepMatch(room);assert.equal(room.orbs.size,2);
  const bomb=[...room.orbs.values()][0];bomb.fuse=1;stepMatch(room);
  assert.ok(room.waves.some(w=>w.x===bomb.x && w.y===bomb.y+4));
  assert.ok(!room.waves.some(w=>w.x===bomb.x && w.y===bomb.y+5));
});

function traitRound(characterId) {
  const { room, player } = fixture('classic');
  Object.assign(room, { ranked: false, itemMode: true, mapFeatures: null });
  room.soft.clear();
  room.solid.clear();
  Object.assign(player, { characterId, traitActivations: 0, cratesOpened: 0, range: 3, darts: 0, x: 2, y: 3 });
  return { room, player };
}

test('Momo extends only the third successful placement, within the seven-cell cap', () => {
  const { room, player } = traitRound('momo');
  player.bombsPlaced = 1;
  queueInput(player, 'place_orb'); stepMatch(room);
  assert.equal(room.orbs.get('2,3').range, 3);
  queueInput(player, 'place_orb'); stepMatch(room);
  assert.equal(player.bombsPlaced, 2, 'a rejected input cannot charge the next wave');
  room.orbs.clear(); player.activeOrbs = 0;
  queueInput(player, 'place_orb'); stepMatch(room);
  assert.equal(room.orbs.get('2,3').range, 4);
  assert.equal(player.range, 3);
  assert.equal(player.traitActivations, 1);
  room.orbs.clear(); player.activeOrbs = 0; player.bombsPlaced = 5; player.range = 7;
  queueInput(player, 'place_orb'); stepMatch(room);
  assert.equal(room.orbs.get('2,3').range, 7);
  assert.equal(player.traitActivations, 1);
});

test('Nori protects both players after a real rescue through the advertised immunity window', () => {
  const { room, player } = traitRound('nori');
  const ally = { id: 'ally', x: 4, y: 3, team: player.team, alive: true, bubbleTicks: 9 };
  room.players.set(ally.id, ally);
  queueInput(player, 'right'); stepMatch(room);
  assert.equal(ally.bubbleTicks, 0);
  assert.equal(player.traitActivations, 1);
  assert.equal(player.immuneUntil, room.tick + 10);
  assert.equal(ally.immuneUntil, player.immuneUntil);
  room.orbs.set('3,3', { x: 3, y: 3, range: 2, fuse: 1 });
  stepMatch(room);
  assert.equal(ally.bubbleTicks, 0);
  assert.equal(player.bubbleTicks, 0);
  room.tick = player.immuneUntil - 1;
  room.orbs.set('3,3', { x: 3, y: 3, range: 2, fuse: 1 });
  stepMatch(room);
  assert.ok(player.bubbleTicks > 0 && ally.bubbleTicks > 0);
});

test('Bibi runs on consecutive ticks after collecting an item and returns to her normal cadence', () => {
  const { room, player } = traitRound('bibi');
  room.items.set('3,3', { x: 3, y: 3, type: 'orb' });
  queueInput(player, 'right'); stepMatch(room);
  assert.equal(player.traitActivations, 1);
  assert.equal(player.quickStepsUntil, room.tick + 20);
  queueInput(player, 'right'); stepMatch(room);
  assert.equal(player.x, 4);
  room.tick = player.quickStepsUntil - 1;
  queueInput(player, 'right'); stepMatch(room);
  queueInput(player, 'right'); stepMatch(room);
  assert.equal(player.x, 5);
  stepMatch(room);
  assert.equal(player.x, 6);
});

test('Toto earns a limited dart from every third crate destroyed by his own orb', () => {
  const { room, player } = traitRound('toto');
  const blast = ownerId => {
    for (const cell of ['6,4', '7,3', '6,2']) room.soft.add(cell);
    room.orbs.set('6,3', { x: 6, y: 3, range: 1, fuse: 1, ownerId });
    stepMatch(room);
  };
  blast('other-owner');
  assert.equal(player.cratesOpened, 0);
  blast(player.id);
  assert.equal(player.darts, 1);
  assert.equal(player.traitActivations, 1);
  player.darts = 3;
  blast(player.id);
  assert.equal(player.darts, 3);
  assert.equal(player.traitActivations, 1);
});

test('fixed rules disable character effects in ranked, training, daily and item-off games', async () => {
  const { characterTraitsEnabled } = await import('../public/character-traits.js');
  const casual = { ranked: false, itemMode: true };
  assert.equal(characterTraitsEnabled(casual), true);
  for (const fixed of [{ ranked: true }, { training: { status: 'ready' } }, { dailyCourse: true }, { itemMode: false }]) {
    assert.equal(characterTraitsEnabled({ ...casual, ...fixed }), false);
  }
  assert.equal(characterTraitsEnabled({ itemMode: true }), false);
  const { room, player } = traitRound('momo');
  room.ranked = true; player.bombsPlaced = 2;
  queueInput(player, 'place_orb'); stepMatch(room);
  assert.equal(room.orbs.get('2,3').range, 3);
  assert.equal(player.traitActivations, 0);
});

test('own center and lingering arms are safe without consuming a pin or dropping the relay star', () => {
  const { room, player } = fixture('harmony');
  room.mapFeatures = null; room.solid.clear(); room.soft.clear();
  Object.assign(player, { x: 3, y: 3, pin: true });
  room.relay.carrierId = player.id; room.relay.star = null;
  room.soft.add('3,4');
  room.items.set('2,3', { x: 2, y: 3, type: 'dart' });
  queueInput(player, 'place_orb');
  for (let i = 0; i < 20; i++) stepMatch(room);
  assert.ok(room.waves.some(w => w.x === 3 && w.y === 3 && w.origin));
  assert.equal(room.soft.has('3,4'), false);
  assert.equal(room.items.has('2,3'), false);
  assert.equal(player.score, 5);
  assert.equal(player.activeOrbs, 0);
  assert.equal(player.pin, true);
  queueInput(player, 'right'); stepMatch(room);
  assert.equal(player.x, 4);
  assert.ok(room.waves.some(w => w.x === 4 && w.y === 3));
  assert.equal(player.pin, true);
  assert.equal(player.lastHitTick, undefined);
  assert.equal(player.bubbleTicks, 0);
  assert.equal(room.relay.carrierId, player.id);
});

test('an own blast spares only its owner, not an ally or an opponent on the same lane', () => {
  const { room, player } = traitRound('momo');
  const ally = { ...player, id: 'ally', x: 3 };
  const enemy = { ...player, id: 'enemy', x: 4, team: 'pink' };
  room.players.set(ally.id, ally); room.players.set(enemy.id, enemy);
  queueInput(player, 'place_orb');
  for (let i = 0; i < 20; i++) stepMatch(room);
  assert.equal(player.bubbleTicks, 0);
  for (const victim of [ally, enemy]) {
    assert.equal(victim.bubbleTicks, 19);
    assert.equal(victim.bubbleSourceId, player.id);
  }
  for (let i = 0; i < 19; i++) stepMatch(room);
  assert.equal(player.alive, true);
  assert.equal(player.kills, 1);
  assert.equal(player.score, 100);
});

test('walking into overlapping water uses the other owner regardless of wave order', () => {
  for (const owners of [['p', 'enemy'], ['enemy', 'p']]) {
    const { room, player } = traitRound('momo');
    room.waves = owners.map(ownerId => ({ x: 3, y: 3, ttl: 2, ownerId }));
    queueInput(player, 'right'); stepMatch(room);
    assert.equal(player.bubbleTicks, 19);
    assert.equal(player.bubbleSourceId, 'enemy');
  }
});

test('a chain resolves each orb by its planter, not the initiator or first wave', () => {
  for (const secondOwner of ['p', 'enemy']) {
    const { room, player } = traitRound('momo');
    room.orbs.set('2,3', { x: 2, y: 3, range: 2, fuse: 1, ownerId: player.id });
    room.orbs.set('4,3', { x: 4, y: 3, range: 2, fuse: 15, ownerId: secondOwner });
    stepMatch(room);
    assert.equal(room.orbs.size, 0);
    assert.equal(room.waves.filter(w => w.origin).length, 2);
    assert.equal(player.bubbleTicks, secondOwner === player.id ? 0 : 19);
    assert.equal(player.bubbleSourceId, secondOwner === player.id ? undefined : 'enemy');
  }
});
