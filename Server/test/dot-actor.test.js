import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selectDotAlly, dotFrameX, DOT_CELL } from '../public/dot-arena-actor.js';

const me={id:'me',team:'blue',isBot:false};
const bot={id:'bot',team:'blue',isBot:true};
const enemy={id:'enemy',team:'pink',isBot:true};
const room={mode:'team',practice:true,aiPartner:{style:'rescue',playerId:'bot'},players:[me,bot,enemy]};
test('skin follows the assigned bot on the viewer’s team, not a display name or team color',()=>{
  assert.equal(selectDotAlly(room,'me'),'bot');
  assert.equal(selectDotAlly({...room,aiPartner:{style:'block',playerId:'bot'}},'me'),'bot');
  assert.equal(selectDotAlly({...room,aiPartner:{style:'rescue',playerId:'enemy'}},'me'),null);
  assert.equal(selectDotAlly(room,'enemy'),null);
});
test('ordinary practice and non-bot players never receive the allied dot skin',()=>{
  assert.equal(selectDotAlly({...room,aiPartner:undefined},'me'),null);
  assert.equal(selectDotAlly({...room,practice:false},'me'),null);
  assert.equal(selectDotAlly({...room,players:[me,{...bot,isBot:false},enemy]},'me'),null);
  assert.equal(selectDotAlly(room,'bot'),null);
});
test('atlas uses directional cells with safe forward fallback',()=>{
  assert.deepEqual(['down','left','right','up','toString',undefined].map(dotFrameX),[0,1,2,3,0,0].map(n=>n*DOT_CELL));
});
