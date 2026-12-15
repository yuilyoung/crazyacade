
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scheduleThemeAtlasWarmup } from '../public/arena-atlas-warmup.js';

function fixture({mayWarm=()=>true,fail=false}={}) {
  const calls=[], pending=new Map(), source={};
  let next=1;
  function run(budget) {
    const [id,task]=pending.entries().next().value;
    pending.delete(id);
    task({timeRemaining:()=>budget});
  }
  const stop=scheduleThemeAtlasWarmup(source,{
    schedule(fn){const id=next++;pending.set(id,fn);return id;},
    cancel(id){pending.delete(id);},
    mayWarm,
    makeSurface(w,h){
      calls.push(['surface',w,h]);
      if(fail) throw Error('offscreen canvas unavailable');
      return {
        getContext(kind){assert.equal(kind,'2d');return {drawImage(...args){calls.push(['draw',...args]);}};},
        transferToImageBitmap(){calls.push(['transfer']);return {close(){calls.push(['close']);}};}
      };
    }
  });
  return {calls,pending,run,stop,source};
}

test('one bounded idle preparation uses visible-resolution art and never starts in a short idle slice',()=>{
  const f=fixture();
  f.run(10);
  assert.deepEqual(f.calls,[]);
  f.run(34);
  assert.deepEqual(f.calls,[['surface',120,120],['draw',f.source,2,2,64,64,0,0,120,120],['transfer'],['close']]);
  assert.equal(f.pending.size,0);
  f.stop();
});

test('no spare budget, disposal, a started game and unsupported offscreen drawing all skip harmlessly',()=>{
  const short=fixture();
  let attempts=0;
  while(short.pending.size&&attempts++<12)short.run(8);
  assert.equal(short.pending.size,0);
  assert.ok(attempts<12);
  assert.deepEqual(short.calls,[]);

  const disposed=fixture();
  disposed.stop();
  assert.equal(disposed.pending.size,0);
  assert.deepEqual(disposed.calls,[]);

  let beforeBattle=true;
  const battle=fixture({mayWarm:()=>beforeBattle});
  beforeBattle=false;
  battle.run(45);
  assert.equal(battle.pending.size,0);
  assert.deepEqual(battle.calls,[]);

  const unsupported=fixture({fail:true});
  unsupported.run(45);
  assert.equal(unsupported.pending.size,0);
  assert.deepEqual(unsupported.calls,[['surface',120,120]]);
});
