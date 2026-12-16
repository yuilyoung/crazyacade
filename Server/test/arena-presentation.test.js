import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createArenaPresentation } from '../public/arena-presentation.js';

test('visual sampling neither moves the authoritative cell nor delays a confirmed wave',()=>{
  const source=new EventTarget();
  source.hidden=false;
  const presentation=createArenaPresentation({visibilitySource:source});
  const p={id:'local',x:1,y:1,alive:true,bubbleTicks:0,facing:'right',moveCooldownTicks:2};
  const start={tick:1,phase:'playing',mapId:'garden',mode:'duel',matchId:'fixed',players:[p],
    solid:[],soft:[],orbs:[],waves:[],items:[],dartEffects:[]};
  const view={snapshot:start,playerId:p.id,connection:'connected',settings:{effects:'full'},moveIntent:null};
  presentation.observe(view,100);
  presentation.sample(100,view);
  const wave=Object.freeze({x:4,y:2,ttl:3,origin:true});
  const next=Object.freeze({...start,tick:2,players:Object.freeze([Object.freeze({...p,x:2})]),waves:Object.freeze([wave])});
  const finalView={...view,snapshot:next};
  presentation.observe(finalView,200);
  const {time,frame}=presentation.sample(180,finalView);
  assert.equal(time,200,'older rAF clock cannot predate an already-observed packet');
  assert.equal(frame.waves.has('4,2'),true,'danger arrives with the authoritative packet');
  assert.equal(frame.players.get(p.id).x,1,'local display can ease from the earlier visible cell');
  assert.equal(next.players[0].x,2);
  assert.equal(presentation.sample(300,finalView).frame.players.get(p.id).x,1.5);
  presentation.reset();
  assert.equal(presentation.sample(310,finalView).frame.players.get(p.id).x,2);
  assert.equal(next.waves[0],wave);
});
