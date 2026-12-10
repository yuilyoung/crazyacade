// Two human inputs on adjacent cells. The first fuse triggers the second orb
// early, against a wall and a destructible crate. Shared by logic and pixel QA.
import { publicWaves, queueInput, stepMatch } from '../../src/match-engine.js';

export function mixedOrbChain(firstSkin = 'star', secondSkin = 'saturn', { holdFirst = false } = {}) {
  const arena = {width:13, height:11};
  const room = {
    mode:'duel', mapId:'garden', ruleSet:'classic', phase:'playing', itemMode:false, arena, tick:0,
    players:new Map(), solid:new Set(['4,7','6,5']), soft:new Set(['5,7']),
    items:new Map(), orbs:new Map(), waves:[], dartEffects:[]
  };
  function entrant(id, x, skin, characterId, team) {
    const player = {id, name:id, x, y:5, characterId, skinId:'classic', orbSkinId:skin, team,
      alive:true, bubbleTicks:0, socket:{readyState:1,OPEN:1}, nextMoveTick:0, speedLevel:0, bombsPlaced:0,
      activeOrbs:0, maxOrbs:1, range:3, facing:'down', traitActivations:0, score:0};
    room.players.set(id,player);
    return player;
  }
  const first = entrant('A',4,firstSkin,'momo','blue'), second = entrant('B',5,secondSkin,'bibi','pink');
  function snapshot() {
    return {arena, mode:room.mode, mapId:room.mapId, ruleSet:room.ruleSet, phase:room.phase,
      tick:room.tick, players:[...room.players.values()].map(({socket,...p})=>p),
      solid:[...room.solid], soft:[...room.soft], items:[], dartEffects:[],
      orbs:[...room.orbs.values()].map(({x,y,fuse,range,orbSkinId})=>({x,y,fuse,range,orbSkinId})),
      waves:publicWaves(room.waves)};
  }
  let before;
  for (let tick=1; tick<=20; tick++) {
    if (tick===1 || tick===8) {
      const owner=tick===1 ? first : second;
      queueInput(owner,'place_orb');
      if (owner !== first || !holdFirst) queueInput(owner,'down');
    }
    if (tick===4 && !holdFirst) queueInput(first,'left');
    if (tick===11) queueInput(second,'right');
    if (tick===20) before=snapshot();
    stepMatch(room);
  }
  const blast=snapshot();
  stepMatch(room);
  return {before,blast,next:snapshot()};
}
