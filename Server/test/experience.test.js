import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fireDart } from '../src/combat.js';

// Regression: a successful final-tick action used to disappear from the checklist.
// Presentation runs with unavailable audio/storage; combat snapshots stay authoritative.
test('tutorial counts accepted final-tick actions and a fresh basic match resets progress', async t => {
  const originals = new Map(['window', 'document', 'localStorage'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  t.after(() => { for (const [key, descriptor] of originals) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; } });
  const elements = new Map();
  function element(id) {
    if (!elements.has(id)) {
      const attributes = new Map();
      elements.set(id, { dataset: {}, textContent: '', hidden: false,
        setAttribute(key, value) { attributes.set(key, value); }, getAttribute(key) { return attributes.get(key); }, addEventListener() {} });
    }
    return elements.get(id);
  }
  globalThis.document = { body: { dataset: {} }, hidden: false, addEventListener() {}, querySelector: element };
  globalThis.window = { addEventListener() {}, matchMedia: () => ({ matches: true, addEventListener() {} }) };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('Storage blocked'); } });
  const { createExperience } = await import('../public/experience.js');
  const experience = createExperience(element);
  assert.equal(experience.reducedMotion, true);
  assert.equal(element('sound-toggle').disabled, true);
  assert.equal(element('music-toggle').disabled, true);
  experience.reset(true);
  const me = { id: 'human', x: 1, y: 1, bombsPlaced: 0, itemsCollected: 0, rescues: 0 };
  experience.update({ phase: 'playing', itemMode: true, players: [me], waves: [] }, me);
  for (const step of ['move', 'bomb', 'item']) assert.equal(element(`[data-step="${step}"]`).dataset.complete, 'false');
  let repeatedWrites = 0;
  for (const step of ['move', 'bomb', 'item', 'delivery']) {
    const row = element(`[data-step="${step}"]`);
    row.dataset = new Proxy(row.dataset, { set(target, field, value) { repeatedWrites++; target[field] = value; return true; } });
  }
  experience.update({ phase: 'playing', itemMode: true, players: [me], get waves() { assert.fail('muted audio scanned the splash tiles'); } }, me);
  assert.equal(repeatedWrites, 0);
  const final = { ...me, x: 2, bombsPlaced: 1, itemsCollected: 1 };
  experience.update({ phase: 'finished', itemMode: true, players: [final], waves: [], result: { draw: true } }, final);
  for (const step of ['move', 'bomb', 'item']) assert.equal(element(`[data-step="${step}"]`).dataset.complete, 'true', `${step} accepted on the final tick`);
  experience.reset(false);
  assert.equal(element('[data-step="item"]').dataset.optional, 'true');
  for (const step of ['move', 'bomb', 'item']) assert.equal(element(`[data-step="${step}"]`).dataset.complete, 'false', 'fresh match must reset progress');
});

async function soundTestEnvironment(t, now) {
  const originals=new Map(['window','document','localStorage'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  t.after(()=>{for(const [k,d] of originals) {if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k];}});
  const elements=new Map();
  const $=id=>{if(!elements.has(id))elements.set(id,{dataset:{},textContent:'',setAttribute(){},getAttribute(){},addEventListener(){}});return elements.get(id);};
  globalThis.document={body:{dataset:{}},hidden:false,addEventListener(){},querySelector:$};
  globalThis.window={matchMedia:()=>({matches:false,addEventListener(){}}),addEventListener(){}};
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem(){return null;}}});
  const sounds=[], burstSkins=[];
  const audio={state:{available:true,effectsEnabled:true},setHidden(){},setScene(){},setMap(){},setProfile(){},playEffect(kind, skin) { sounds.push(kind); if (kind === 'wave' || kind === 'chain') burstSkins.push(skin); }};
  const {createExperience}=await import('../public/experience.js');
  const experience=createExperience($,{audioFactory:()=>audio,now});
  return { experience, audio, sounds, burstSkins };
}

test('actual experience baselines audio on reconnect, map change, stale gaps and hidden recovery',async t=>{
  let now=0;
  const { experience, sounds, burstSkins } = await soundTestEnvironment(t, () => now);
  const me={id:'p',x:1,y:1,alive:true,bubbleTicks:0,wallHits:0};
  let tick=1;
  const update=(change={},mapId='garden',phase='playing',arena={})=>{Object.assign(me,change);experience.update({roomId:'r',matchId:'m',round:1,tick:tick++,phase,mapId,players:[me],waves:[],...arena},me,{},'account');};
  update();now=100;update({wallHits:1});assert.deepEqual(sounds,['wall']);sounds.length=0;
  experience.baseline();now=200;update({wallHits:4,bubbleTicks:20,itemsCollected:3});assert.deepEqual(sounds,[]);
  now=300;update({wallHits:8,itemsCollected:6},'lagoon');assert.deepEqual(sounds,[]);
  now=1200;update({wallHits:10,bubbleTicks:0,itemsCollected:8},'lagoon');assert.deepEqual(sounds,[]);
  document.hidden=true;now=1300;update({wallHits:11},'lagoon');
  document.hidden=false;now=1400;update({wallHits:12},'lagoon');assert.deepEqual(sounds,[]);
  now=1500;update({wallHits:13},'lagoon');assert.deepEqual(sounds,['wall']);
  sounds.length=0;
  now=1600;update({darts:2,itemsCollected:9},'lagoon');assert.deepEqual(sounds,['item']);sounds.length=0;
  now=1700;update({darts:2},'lagoon');assert.deepEqual(sounds,[]);
  now=1800;update({darts:1,dartsUsed:1},'lagoon');assert.deepEqual(sounds,['dart']);sounds.length=0;
  now=1900;update({},'lagoon');assert.deepEqual(sounds,[]);
  experience.baseline();now=2000;update({dartsUsed:2},'lagoon');assert.deepEqual(sounds,[]);
  now=2100;update({dartsUsed:3,itemsCollected:10},'lagoon');assert.deepEqual(sounds,['item','dart']);sounds.length=0;
  now=2200;update({dartsUsed:4},'lagoon','finished');assert.deepEqual(sounds,['dart','result']);sounds.length=0;
  experience.baseline();
  const orbs=[{x:1,y:1,orbSkinId:'star'},{x:2,y:1,orbSkinId:'duck'}], waves=orbs.map(cell=>({...cell,ttl:3}));
  now=2300;update({},'garden','playing',{orbs});
  now=2730;update({},'garden','playing',{waves});
  assert.deepEqual(sounds,['chain'],'two confirmed bursts still play after a short frame stall');
  assert.equal(burstSkins.at(-1), 'star');
  sounds.length=0;
  now=2830;update({},'garden','playing',{waves});
  assert.deepEqual(sounds,[],'the tail of a burst must not replay');
  now=2930;update({},'garden','playing',{orbs:orbs.slice(0,1)});
  now=3030;update({},'garden','finished',{waves,result:{winnerId:'account'}});
  assert.deepEqual(sounds,['wave','victory']);
  sounds.length=0; experience.baseline();
  now=3200;update({x:1,y:1,itemsCollected:10},'garden','playing',{items:[{x:2,y:1,type:'dash'}]});
  now=3300;update({x:2,itemsCollected:11},'garden');
  assert.deepEqual(sounds,['move','pickup-dash']); sounds.length=0;
  const remoteOrb={x:3,y:1,fuse:18};
  now=3400;update({},'garden','playing',{orbs:[remoteOrb]});
  assert.deepEqual(sounds,['nearbyBomb']); sounds.length=0;
  now=3500;update({},'garden','playing',{orbs:[{...remoteOrb,fuse:4}]});
  assert.deepEqual(sounds,['fuse']); sounds.length=0;
  now=3600;update({},'garden','playing',{orbs:[{...remoteOrb,fuse:3}]});
  assert.deepEqual(sounds,[]);

  now=3700;update({},'garden','playing',{items:[{x:3,y:1,type:'pin'}]});
  now=3800;update({x:3,itemsCollected:12},'garden','finished',{result:{winnerId:'account'}});
  assert.deepEqual(sounds,['pickup-pin','victory'],'confirmed final-tick pickup precedes the result cue');
  sounds.length=0;
  now=3900;update({},'garden','finished',{result:{winnerId:'account'}});
  assert.deepEqual(sounds,[],'duplicate results do not replay audio');
});

test('a teammate who can act hears one rescue call when allies first need help', async t => {
  let tick = 0;
  const { experience, audio, sounds } = await soundTestEnvironment(t, () => tick * 100);
  const me = { id: 'self', team: 'blue', alive: true, bubbleTicks: 0 };
  const ally = { id: 'ally', team: 'blue', alive: true, bubbleTicks: 0 };
  const second = { ...ally, id: 'second' };
  const rival = { ...ally, id: 'rival', team: 'pink', bubbleTicks: 18 };
  function update(...players) {
    experience.update({ phase: 'playing', matchId: 'r', tick: ++tick, players: [me, ...players] }, me);
    return sounds.splice(0);
  }
  assert.deepEqual(update(ally), []);
  assert.deepEqual(update(rival), []);
  ally.bubbleTicks = second.bubbleTicks = 20;
  assert.deepEqual(update({ ...ally, alive: false }), []);
  assert.deepEqual(update(ally, second, rival), ['rescue-call']);
  ally.bubbleTicks--;
  assert.deepEqual(update(ally, second), []);
  assert.deepEqual(update(second), []);
  assert.deepEqual(update(), []);
  experience.setEffects('minimal');
  assert.deepEqual(update(ally), ['rescue-call']);
  assert.deepEqual(update(), []);
  me.bubbleTicks = 20;
  assert.deepEqual(update(ally), ['capture']);
  me.alive = false;
  me.bubbleTicks = 0;
  assert.deepEqual(update(), []);
  assert.deepEqual(update(ally), []);
  me.alive = true;
  experience.baseline();
  assert.deepEqual(update(ally), []);
  assert.deepEqual(update(), []);
  audio.state.effectsEnabled = false;
  assert.deepEqual(update(ally), []);
  audio.state.effectsEnabled = true;
  assert.deepEqual(update(ally), []);
});

test('only accepted dart use advances the player counter', () => {
  const player = { x: 1, y: 1, alive: true, bubbleTicks: 0, darts: 1, dartsUsed: 0, facing: 'up' };
  const room = { itemMode: false, solid: new Set(['1,2']), soft: new Set(), orbs: new Map(), players: new Map() };
  assert.equal(fireDart(room, player, () => assert.fail('unexpected explosion')), false);
  assert.equal(player.dartsUsed, 0);
  room.itemMode = true;
  assert.equal(fireDart(room, player, () => assert.fail('unexpected explosion')), true);
  assert.equal(player.dartsUsed, 1);
  assert.equal(fireDart(room, player, () => assert.fail('unexpected explosion')), false);
  assert.equal(player.dartsUsed, 1);
});
