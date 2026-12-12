import { createLayout, mapTheme } from '../public/map-catalog.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as rendererModule from '../public/arena-renderer.js';
import { createArenaRenderer } from '../public/arena-renderer.js';
import { prepareFriendArt } from '../public/friend-art.js';

// Record actual Canvas calls in world coordinates; no renderer/timeline stubs.
function surface() {
  const calls=[], stack=[]; let tx=0,ty=0,path=[];
  const ctx={globalAlpha:1,fillStyle:'',strokeStyle:'',font:'',lineWidth:1,
    save(){stack.push({tx,ty,globalAlpha:this.globalAlpha,fillStyle:this.fillStyle,strokeStyle:this.strokeStyle,font:this.font});},
    restore(){Object.assign(this,stack.pop());tx=this.tx??tx;ty=this.ty??ty;},
    translate(x,y){tx+=x;ty+=y;}, rotate(){},scale(){},setLineDash(){},clearRect(){},clip(){},
    beginPath(){path=[];},closePath(){},
    moveTo(x,y){path.push(['moveTo',x+tx,y+ty]);},lineTo(x,y){path.push(['lineTo',x+tx,y+ty]);},
    quadraticCurveTo(...args){path.push(['curve',...args]);},
    roundRect(x,y,w,h,r){path.push(['roundRect',x+tx,y+ty,w,h,r]);},
    arc(x,y,r){path.push(['arc',x+tx,y+ty,r]);},ellipse(x,y,rx,ry){path.push(['ellipse',x+tx,y+ty,rx,ry]);},
    fill(){calls.push({op:'fill',path:structuredClone(path),style:this.fillStyle,alpha:this.globalAlpha});},
    stroke(){calls.push({op:'stroke',path:structuredClone(path),style:this.strokeStyle,alpha:this.globalAlpha});},
    fillRect(x,y,w,h){calls.push({op:'rect',x:x+tx,y:y+ty,w,h,style:this.fillStyle});},
    strokeRect(){},drawImage(source,...bounds){
      const [x,y,width,height]=bounds.slice(-4);
      calls.push({op:'image',source,x:x+tx,y:y+ty,width,height,frame:bounds.length===8?bounds.slice(0,4):null});
    },measureText(s){return {width:s.length*8};},
    fillText(text,x,y){calls.push({op:'text',text,x:x+tx,y:y+ty,style:this.fillStyle,alpha:this.globalAlpha,font:this.font});},
    createRadialGradient(){return {addColorStop(){}};}
  };
  const canvas={dataset:{},getContext:()=>ctx,getBoundingClientRect:()=>({width:780})};
  return {canvas,calls,ctx};
}
function fixture(options={},imageFactory=()=>({})) {
  const s=surface(), visibility=new EventTarget(); visibility.hidden=false;
  const renderer=createArenaRenderer({canvas:s.canvas,display:{renderTransform(){}},imageFactory,visibilitySource:visibility});
  const player={id:'p',name:'P',x:1,y:1,alive:true,bubbleTicks:0,facing:'right',team:'blue',itemsCollected:0,speedLevel:0,moveCooldownTicks:2};
  const snapshot={tick:1,phase:'playing',mapId:'garden',mode:'team',players:[player],solid:[],soft:[],orbs:[],waves:[],items:[],dartEffects:[]};
  const view={snapshot,playerId:'p',connection:'connected',selection:{mapId:'garden',mode:'team'},settings:{effects:'full',highContrast:false},...options};
  return {...s,visibility,renderer,view,player};
}
function advance(f,changes,now=100) {
  f.view={...f.view,snapshot:{...f.view.snapshot,tick:f.view.snapshot.tick+1,...changes}};
  f.calls.length=0; return f.renderer.draw(now,f.view);
}

test('renderer consumes intermediate timeline pose and draws the avatar at that cell',()=>{
  const f=fixture();f.renderer.draw(0,f.view);
  advance(f,{players:[{...f.player,x:2}]},100);
  f.calls.length=0;const frame=f.renderer.draw(200,f.view);
  assert.equal(frame.players.get('p').x,1.5);
  assert.ok(f.calls.some(c=>c.path?.some(p=>p[0]==='ellipse'&&p[1]===120&&p[3]===22)),'shadow follows interpolated x=120');
  assert.equal(f.view.snapshot.players[0].x,2,'server cell stays authoritative');
});

test('each observer sees their own avatar and marker on top when two players share a cell', () => {
  for (const local of ['first', 'second']) {
    const f = fixture({playerId: local});
    const shared = {...f.player, team: null};
    f.view.snapshot = {...f.view.snapshot, mode: 'duel', players: [
      {...shared, id: 'first', name: 'Bibi', characterId: 'bibi', skinId: 'astronaut'},
      {...shared, id: 'second', name: 'Nori', characterId: 'nori', skinId: 'bee'}
    ]};
    f.renderer.draw(0, f.view);
    const layers = [];
    for (const call of f.calls) {
      if (call.op === 'fill' && call.path.some(p => p[0] === 'ellipse' && p[3] === 22 && p[4] === 7)) layers.push('avatar');
      if (call.op === 'text' && ['B', 'P', '나'].includes(call.text)) layers.push(call.text);
    }
    assert.deepEqual(layers, ['avatar', local === 'first' ? 'P' : 'B', 'avatar', '나']);
    const ownBadge = f.calls.find(call => call.op === 'fill' && call.style === '#fff1a3');
    assert.equal(ownBadge.path[0][0], local === 'first' ? 'arc' : 'moveTo', 'retain the original duel slot shape');
  }
});

test('overlapping live players share one readable team count in place of their names', () => {
  const f = fixture();
  const teammate = {...f.player, id:'ally', name:'Teammate'};
  const opponent = {...f.player, id:'enemy', name:'Opponent', team:'pink'};
  const down = {...opponent, id:'out', name:'Out', alive:false};
  const neighbor = {...opponent, id:'next', name:'Neighbor', x:2};
  f.view.snapshot.players = [opponent, f.player, teammate, down, neighbor];
  f.renderer.draw(0, f.view);
  const text = f.calls.filter(call => call.op === 'text').map(call => call.text);
  assert.equal(text.filter(label => label === 'B2 P1').length, 1);
  assert.ok(text.includes('나') && text.includes('Neighbor'));
  for (const hidden of ['P · 나','Teammate','Opponent','Out']) assert.ok(!text.includes(hidden));
  assert.equal(f.calls.filter(call => call.path?.some(p => p[0] === 'ellipse' && p[3] === 22 && p[4] === 7)).length, 4);
});

test('the shared count waits for interpolated characters to meet and disappears when their cells separate', () => {
  const f = fixture({playerId:'spectator'});
  const other = {...f.player,id:'other',name:'Other',x:2};
  f.view.snapshot.players = [f.player,other];
  f.renderer.draw(0, f.view);
  const count = () => f.calls.some(call => call.op === 'text' && call.text === 'B2');
  assert.equal(count(), false);
  advance(f,{players:[f.player,{...other,x:1}]},100);
  assert.equal(count(), false, 'an accepted move is not yet a visible overlap');
  f.calls.length = 0;
  f.renderer.draw(300, f.view);
  assert.equal(count(), true);
  advance(f,{players:[f.player,other]},400);
  assert.equal(count(), false);
  assert.ok(f.calls.some(call => call.op === 'text' && call.text === 'Other'));
});

test('a compact high-contrast duel shows a neutral head count and keeps the rescue timer above the avatar', () => {
  const f = fixture();
  f.canvas.getBoundingClientRect = () => ({width:390});
  f.view.settings = {effects:'minimal',highContrast:true};
  const first = {...f.player,team:null,bubbleTicks:18};
  f.view.snapshot = {...f.view.snapshot, mode:'duel', players:[first,{...first,id:'r',name:'R',bubbleTicks:0}]};
  f.renderer.draw(0,f.view);
  const badge = f.calls.find(call => call.op === 'text' && call.text === '2명');
  const countdown = f.calls.find(call => call.op === 'text' && call.text === '2');
  assert.ok(countdown.y < badge.y && badge.font === countdown.font);
  assert.ok(f.calls.some(call => call.op === 'text' && call.text === '나'));
});

test('friends follow the painted position, respect motion settings and leave combat markers clear', async t => {
  const f = fixture({playerId:'remote-viewer'});
  const previousImage = globalThis.Image;
  t.after(() => { if (previousImage) globalThis.Image = previousImage; else delete globalThis.Image; });
  globalThis.Image = class {
    set src(value) { this.url = value; queueMicrotask(() => this.onload?.()); }
    get src() { return this.url; }
    complete = true;
    naturalWidth = 1152;
    naturalHeight = 768;
  };
  const friend = {...f.player, friendId:'mist-otter'};
  f.view.snapshot.players = [friend];
  assert.equal(await prepareFriendArt(friend.friendId), true);
  function art(time) {
    f.calls.length = 0;
    f.renderer.draw(time, f.view);
    return f.calls.filter(c => c.op === 'image' && c.source.src?.endsWith('/assets/friends/poses.webp'));
  }
  const start = art(0);
  assert.equal(start.length, 1);
  advance(f, {players:[{...friend,x:2}]}, 100);
  assert.equal(art(200)[0].x - start[0].x, 30, 'friend follows the halfway remote pose');
  f.view.reducedMotion = true;
  assert.deepEqual(art(500), art(1100), 'reduced motion uses a still pose');
  f.view.settings.effects = 'minimal';
  assert.equal(art(1200).length, 0);
  f.view.settings.effects = 'full';
  f.canvas.getBoundingClientRect = () => ({width:360});
  assert.equal(art(1300).length, 0, 'compact arena reserves space for the local friend');
  f.view.playerId = friend.id;
  assert.equal(art(1400).length, 1);
  for (const change of [{bubbleTicks:20},{alive:false},{connected:false}]) {
    advance(f, {players:[{...friend,...change}]}, 1500);
    assert.equal(art(1500).length, 0);
  }
});

test('every confirmed wave cell draws immediately while its local foam evolves',()=>{
  const f=fixture();f.renderer.draw(0,f.view);
  const waves=[{x:2,y:2,ttl:4},{x:3,y:2,ttl:4},{x:4,y:2,ttl:4}];
  const frame=advance(f,{waves},100);
  for(const x of [121,181,241]) assert.ok(f.calls.some(c=>c.path?.some(p=>p[0]==='roundRect'&&p[1]===x&&p[2]===483&&p[3]===58&&p[4]===54)));
  assert.equal(frame.waves.size,3);
  const first=structuredClone(f.calls);f.calls.length=0;f.renderer.draw(160,f.view);
  assert.notDeepEqual(f.calls,first,'foam is animated on already visible danger');
});

test('water channels join only the cardinal edges of confirmed hazard cells, including overlapping explosions',()=>{
  const f=fixture(); f.renderer.draw(0,f.view);
  // The right-most drop also has a diagonal neighbour, separated by safe ground.
  const waves=[[2,2],[3,2],[3,3],[4,1],[3,2]].map(([x,y])=>({x,y,ttl:4}));
  advance(f,{waves},100);
  const channels=f.calls.filter(call=>call.op==='stroke' && call.style==='#1685a3' && call.path.some(p=>p[0]==='lineTo'));
  assert.equal(channels.length,3,'one set of connected streams per non-isolated cell');
  const edges=channels.flatMap(call=>call.path.filter(p=>p[0]==='lineTo').map(p=>p.slice(1)));
  assert.deepEqual(edges.sort(),[[180,510],[180,510],[210,480],[210,480]].sort(),
    'both sides reach each shared boundary and leave every safe tile clear');
});

test('death afterimage is translucent and has no live name, team or self indicators',()=>{
  const f=fixture();f.renderer.draw(0,f.view);
  const frame=advance(f,{players:[{...f.player,alive:false}]},100);
  assert.equal(frame.players.get('p').death,0);
  assert.ok(f.calls.some(c=>c.op==='fill'&&c.alpha>0&&c.alpha<=.6),'afterimage body drawn');
  assert.ok(!f.calls.some(c=>c.op==='text'&&['나','B','P · 나'].includes(c.text)));
});

test('effect detail preserves cell travel and static cues, while explicit reduced motion snaps',()=>{
  for(const settings of [{effects:'calm'},{effects:'full',reduced:true},{effects:'minimal'}]){
    const f=fixture();f.view.settings={...f.view.settings,effects:settings.effects};f.view.reducedMotion=Boolean(settings.reduced);
    f.renderer.draw(0,f.view);const frame=advance(f,{players:[{...f.player,x:2,bubbleTicks:20}]},100);
    assert.equal(frame.players.get('p').x,settings.reduced ? 2 : 1);
    const first=structuredClone(f.calls);f.calls.length=0;
    const next=f.renderer.draw(130,f.view).players.get('p');
    if(settings.reduced) assert.deepEqual(f.calls,first,'explicit reduced motion draws a still cue');
    else assert.ok(next.x>1 && next.x<2,'a captured player settles into their confirmed cell');
    assert.equal(next.moving,false,'the trap suppresses walking immediately');
    assert.ok(f.calls.some(c=>c.op==='text'&&c.text==='나'),'essential self marker retained');
    assert.ok(f.calls.some(c=>c.op==='text'&&c.text==='2'),'bubble countdown retained');
    if(settings.effects==='minimal')assert.equal(frame.effects.length,0);
  }
});

test('visibility event resets interpolation even when no hidden frame ran; dispose removes listener',()=>{
  const f=fixture();f.renderer.draw(0,f.view);advance(f,{players:[{...f.player,x:2}]},100);
  f.visibility.hidden=true;f.visibility.dispatchEvent(new Event('visibilitychange'));
  f.visibility.hidden=false;f.visibility.dispatchEvent(new Event('visibilitychange'));
  assert.equal(f.renderer.draw(140,f.view).players.get('p').x,2);
  advance(f,{players:[{...f.player,x:3}]},180);f.renderer.dispose();
  f.visibility.dispatchEvent(new Event('visibilitychange'));
  assert.equal(f.renderer.draw(280,f.view).players.get('p').x,2.5,'disposed visibility listener no longer changes timeline');
});

test('explicit reset prevents stale interpolation and events after a connection transition',()=>{
  const f=fixture();f.renderer.draw(0,f.view);advance(f,{players:[{...f.player,x:2,bubbleTicks:10}]},100);
  f.renderer.reset();const frame=f.renderer.draw(140,f.view);
  assert.equal(frame.players.get('p').x,2);assert.deepEqual(frame.effects,[]);
});

test('arena effects project cells once, keep projectile travel on its confirmed path, and cap decoration',async()=>{
  const {drawArenaEffects}=await import('../public/arena-effects.js');const s=surface();
  const point=(x,y)=>({x:x*60+30,y:(10-y)*60+30});
  const projectile={id:'d',kind:'dart',x:1,y:2,dx:1,dy:0,length:3,ageMs:100,durationMs:200,progress:.5};
  drawArenaEffects(s.ctx,[projectile],{point,highContrast:false,level:'full',markerFont:10});
  assert.ok(s.calls.some(c=>c.path?.some(p=>p[0]==='moveTo'&&p[1]===188&&p[2]===510)),'dart nose at halfway cell x=180 plus 8px');
  for(const kind of ['place','explode','break','pickup','hit','rescue','death','spawn','pass']) {
    s.calls.length=0;drawArenaEffects(s.ctx,[{...projectile,kind}],{point,level:'full',markerFont:10});
    assert.ok(s.calls.length>0,`${kind} visibly renders`);assert.ok(s.calls.length<=16,`${kind} uses at most 8 filled+stroked shapes`);
  }
});

test('calm event markers stay fixed, minimal has none, unknown pickup does not invent a type',async()=>{
  const {drawArenaEffects}=await import('../public/arena-effects.js');const s=surface();const point=(x,y)=>({x:x*60+30,y:(10-y)*60+30});
  const effect={id:'p',kind:'pickup',x:2,y:3,ageMs:0,durationMs:600,progress:0};
  drawArenaEffects(s.ctx,[effect],{point,level:'calm',markerFont:12});const first=structuredClone(s.calls);
  s.calls.length=0;drawArenaEffects(s.ctx,[{...effect,progress:.6,ageMs:360}],{point,level:'calm',markerFont:12});
  assert.deepEqual(s.calls,first);assert.ok(s.calls.some(c=>c.op==='text'&&c.text==='획득'));
  s.calls.length=0;drawArenaEffects(s.ctx,[effect],{point,level:'minimal',markerFont:12});assert.deepEqual(s.calls,[]);
});

test('minimal high contrast preserves danger tiles, confirmed dart and pass paths, bubble and team state',()=>{
  const f=fixture();f.view.settings={effects:'minimal',highContrast:true};
  f.view.snapshot={...f.view.snapshot,players:[{...f.player,bubbleTicks:10}],waves:[{x:4,y:4,ttl:3}],dartEffects:[{x:1,y:1,dx:1,dy:0,length:3,ttl:3}],relay:{bases:{},carrierId:null,star:null,passEffects:[{x:2,y:2,dx:0,dy:1,length:2,ttl:3}]}};
  f.renderer.draw(0,f.view);
  assert.ok(f.calls.some(c=>c.style==='#8eddf8'&&c.path?.some(p=>p[0]==='roundRect'&&p[1]===241&&p[2]===363)));
  assert.ok(f.calls.some(c=>c.path?.some(p=>p[0]==='lineTo'&&p[1]===270&&p[2]===570)),'complete dart path visible immediately');
  assert.ok(f.calls.some(c=>c.path?.some(p=>p[0]==='lineTo'&&p[1]===150&&p[2]===390)),'complete pass path visible immediately');
  assert.ok(f.calls.some(c=>c.op==='text'&&c.text==='나'));assert.ok(f.calls.some(c=>c.op==='text'&&c.text==='1'));
});

test('timeline events feed actual arena pickup, rescue, destruction and projectile drawing without mutating snapshots',()=>{
  const f=fixture();f.view.snapshot={...f.view.snapshot,players:[{...f.player,bubbleTicks:10}],soft:['3,3'],orbs:[{x:3,y:3,fuse:2}],items:[{x:1,y:1,type:'dart'}]};
  f.renderer.draw(0,f.view);
  const frame=advance(f,{players:[{...f.player,itemsCollected:1,darts:1}],soft:[],orbs:[],items:[],waves:[{x:3,y:3,ttl:3}],dartEffects:[{x:1,y:1,dx:1,dy:0,length:2,ttl:3}],relay:{bases:{},passEffects:[{x:1,y:1,dx:0,dy:1,length:2,ttl:3}]}});
  const original=structuredClone(f.view.snapshot);
  assert.deepEqual(new Set(frame.effects.map(e=>e.kind)),new Set(['rescue','pickup','break','explode','dart','pass']));
  assert.ok(f.calls.some(c=>c.op==='text'&&c.text==='구출'));assert.ok(f.calls.some(c=>c.op==='text'&&c.text==='다트 +'));
  f.calls.length=0;f.renderer.draw(180,f.view);assert.deepEqual(f.view.snapshot,original);
  assert.ok(f.calls.some(c=>c.style==='#ae754c'),'local crate debris drawn');
});

test('calm death uses a fixed event marker without a dead avatar silhouette',()=>{
  const f=fixture();f.view.settings.effects='calm';f.renderer.draw(0,f.view);
  advance(f,{players:[{...f.player,alive:false}]},100);
  assert.ok(f.calls.some(c=>c.op==='text'&&c.text==='탈락'));
  assert.ok(!f.calls.some(c=>c.path?.some(p=>p[0]==='ellipse')),'calm death has no avatar body');
});

test('blocked pin hits use an accurate generic label without claiming imprisonment',()=>{
  const f=fixture();f.view.settings.effects='calm';
  f.view.snapshot={...f.view.snapshot,players:[{...f.player,pin:true}]};f.renderer.draw(0,f.view);
  const frame=advance(f,{players:[{...f.player,pin:false}]},100);
  assert.equal(frame.players.get('p').bubble,false);
  assert.ok(f.calls.some(c=>c.op==='text'&&c.text==='피격'));
  assert.ok(!f.calls.some(c=>c.op==='text'&&c.text==='감금'));
});

for(const width of [780,390]) for(const reduced of [false,true]) {
  test(`static event decoration stays behind essential overlays with a visible cue at ${width}px, reduced=${reduced}`,()=>{
    const f=fixture();f.canvas.getBoundingClientRect=()=>({width});
    f.view.settings.effects=reduced?'full':'calm';f.view.reducedMotion=reduced;
    f.renderer.draw(0,f.view);advance(f,{players:[{...f.player,bubbleTicks:20}]},100);
    const markerIndex=f.calls.findIndex(c=>c.op==='fill'&&c.style==='#fff'&&c.path?.some(p=>p[0]==='arc'&&p[3]===7));
    assert.ok(markerIndex>=0,'event circle still renders');
    const eventLabelIndex=f.calls.findIndex(c=>c.op==='text'&&['피격','감금'].includes(c.text));
    assert.ok(eventLabelIndex>=0,'event label still renders');
    const countdownIndex=f.calls.findIndex(c=>c.op==='text'&&c.text==='2');
    const teamSelfIndex=f.calls.findIndex(c=>c.op==='text'&&c.text==='나');
    const selfRingIndex=f.calls.findIndex(c=>c.op==='stroke'&&c.path?.some(p=>p[0]==='arc'&&p[3]===26));
    assert.ok(countdownIndex>markerIndex&&countdownIndex>eventLabelIndex,'countdown composites over decoration');
    assert.ok(teamSelfIndex>markerIndex&&teamSelfIndex>eventLabelIndex,'team/self composites over decoration');
    assert.ok(selfRingIndex>markerIndex,'self ring composites over decoration');
    const marker=f.calls[markerIndex].path.find(p=>p[0]==='arc');
    assert.ok(marker[1]+marker[3]<90-22,'static cue remains left of the avatar head instead of hidden behind it');
    assert.equal(f.canvas.dataset.essentialMarkerCssPx,'10.00');
  });
}

for(const settings of [{effects:'full',x:102},{effects:'calm',x:68},{effects:'full',reduced:true,x:116},{effects:'minimal',x:null}]) {
  test(`pickup label follows its moving recipient, not a nearby player: ${JSON.stringify(settings)}`,()=>{
    const f=fixture(),other={...f.player,id:'other',name:'Other',x:1,y:2};
    f.view.settings.effects=settings.effects;f.view.reducedMotion=Boolean(settings.reduced);
    f.view.snapshot={...f.view.snapshot,players:[f.player,other],items:[{x:1,y:1,type:'dart'}]};
    f.renderer.draw(0,f.view);
    const collected={...f.player,itemsCollected:1,darts:1};
    const collectedFrame=advance(f,{players:[collected,other],items:[]},100);
    const originalEvent=structuredClone(collectedFrame.effects.find(e=>e.kind==='pickup'));
    advance(f,{players:[{...collected,x:2},{...other,y:1}]},200);
    const originalSnapshot=structuredClone(f.view.snapshot);f.calls.length=0;
    const frame=f.renderer.draw(240,f.view),label=f.calls.find(c=>c.op==='text'&&c.text==='다트 +');
    if(settings.x===null)assert.equal(label,undefined);
    else {
      assert.equal(label?.x,settings.x,'label follows recipient display point, not the original x=90 or other player');
      assert.equal(label.y,settings.effects==='full'&&!settings.reduced?537.2:524);
      assert.ok(f.calls.findIndex(c=>c.op==='text'&&c.text==='나')>f.calls.indexOf(label),'essential overlays still composite last');
      const event=frame.effects.find(e=>e.kind==='pickup');assert.equal(event.x,1);assert.equal(event.y,1);
      assert.equal(event.playerId,'p');assert.equal(event.itemType,'dart');
      assert.deepEqual(collectedFrame.effects.find(e=>e.kind==='pickup'),originalEvent,'old frame event stays immutable');
    }
    assert.deepEqual(f.view.snapshot,originalSnapshot);
  });
}

for(const level of ['full','calm','minimal']) {
  test(`all player cues use an injected display point and drop missing/dead recipients: ${level}`,async()=>{
    const {drawArenaEffects}=await import('../public/arena-effects.js');
    const point=(x,y)=>({x:x*60+30,y:(10-y)*60+30});
    const effects=['pickup','hit','rescue','spawn','death'].map(kind=>({id:kind,kind,x:1,y:1,playerId:'p',progress:0,itemType:'dart'}));
    for(const effect of effects) {
      const s=surface(),original=structuredClone(effect);
      drawArenaEffects(s.ctx,[effect],{point,level,playerPoint:()=>({x:410,y:320,alive:true})});
      if(level==='minimal')assert.deepEqual(s.calls,[]);
      else if(level==='calm')assert.ok(s.calls.some(c=>c.path?.some(p=>p[0]==='arc'&&p[1]===376&&p[2]===286)));
      else if(effect.kind==='pickup')assert.ok(s.calls.some(c=>c.op==='text'&&c.text==='다트 +'&&c.x===410&&c.y===290));
      else if(['rescue','spawn'].includes(effect.kind))assert.ok(s.calls.some(c=>c.path?.some(p=>p[0]==='arc'&&p[1]===410&&p[2]===320)));
      else if(effect.kind==='death')assert.ok(s.calls.some(c=>c.path?.some(p=>p[0]==='arc'&&p[1]===399&&p[2]===330)));
      else {
        const drops=s.calls.filter(c=>c.op==='fill'&&c.style==='#dcfaff');
        assert.equal(drops.length,5,'one bounded splash crown per confirmed hit');
        for(const drop of drops) {
          const [,tailX,tailY]=drop.path[0];
          assert.ok(Math.abs(Math.hypot(tailX-410,tailY-320)-25)<.001,'splash tails surround the moving recipient');
        }
      }
      assert.deepEqual(effect,original);
      s.calls.length=0;drawArenaEffects(s.ctx,[effect],{point,level,playerPoint:()=>null});assert.deepEqual(s.calls,[],'removed recipients never keep cues');
      s.calls.length=0;drawArenaEffects(s.ctx,[effect],{point,level,playerPoint:()=>({x:410,y:320,alive:false})});
      if(effect.kind==='death'&&level!=='minimal')assert.ok(s.calls.length>0,'death cue remains valid for dead recipient');
      else assert.deepEqual(s.calls,[],'dead players have no stale alive cues');
    }
  });
}

test('origin effects and authoritative projectiles ignore player display lookup and standalone calls stay compatible',async()=>{
  const {drawArenaEffects}=await import('../public/arena-effects.js');
  const point=(x,y)=>({x:x*60+30,y:(10-y)*60+30});
  for(const level of ['full','calm','minimal'])for(const kind of ['place','explode','break','dart','pass']) {
    const a=surface(),b=surface(),effect={id:kind,kind,playerId:'p',x:1,y:2,dx:1,dy:0,length:3,progress:.5};
    drawArenaEffects(a.ctx,[effect],{point,level});
    drawArenaEffects(b.ctx,[effect],{point,level,playerPoint:()=>null});
    assert.deepEqual(b.calls,a.calls,`${kind} remains at its world origin or authoritative path in ${level}`);
    if(level==='full'&&kind==='dart')assert.ok(b.calls.some(c=>c.path?.some(p=>p[0]==='moveTo'&&p[1]===188&&p[2]===510)));
  }
  const s=surface();drawArenaEffects(s.ctx,[{id:'pickup',kind:'pickup',playerId:'p',x:1,y:1,progress:0}],{point,level:'full'});
  assert.ok(s.calls.some(c=>c.op==='text'&&c.text==='획득'&&c.x===90&&c.y===540),'standalone player event keeps its original location without lookup');
});

test('water prison stretches on entry, settles and leaves a fixed outline in calm mode',async()=>{
  const {drawWaterPrison}=await import('../public/arena-effects.js');
  const s=surface();
  function shell(time,capture,still) {
    s.calls.length=0;
    drawWaterPrison(s.ctx,{time,capture,still,highContrast:true});
    return structuredClone(s.calls);
  }
  const entered=shell(100,.24,false), settled=shell(340,1,false);
  const outline=art=>art.find(c=>c.op==='stroke'&&c.style==='#073247').path[0];
  const [,x,y,rx,ry]=outline(entered);
  assert.equal(x,0);assert.equal(y,0);
  assert.ok(rx>ry+4 && rx<33);
  assert.ok(Math.abs(outline(settled)[3]-outline(settled)[4])<2);
  assert.deepEqual(shell(100,.24,true),shell(900,1,true));
});

test('renderer suppresses lingering pickup and rescue after death while retaining valid death cue',()=>{
  const f=fixture();f.view.settings.effects='calm';f.view.snapshot={...f.view.snapshot,players:[{...f.player,bubbleTicks:10}]};f.renderer.draw(0,f.view);
  const collected={...f.player,itemsCollected:1};advance(f,{players:[collected]},100);
  assert.ok(f.calls.some(c=>c.op==='text'&&c.text==='구출'));assert.ok(f.calls.some(c=>c.op==='text'&&c.text==='획득'));
  advance(f,{players:[{...collected,alive:false}]},200);
  assert.ok(!f.calls.some(c=>c.op==='text'&&['획득','구출'].includes(c.text)));
  assert.ok(f.calls.some(c=>c.op==='text'&&c.text==='탈락'));
  advance(f,{players:[]},250);assert.ok(!f.calls.some(c=>c.op==='text'&&['획득','구출','탈락'].includes(c.text)));
});

test('renderer draws every large tile and far-edge actor from server geometry over lobby mode',()=>{
 const f=fixture();const cleared=[];f.ctx.clearRect=(...args)=>cleared.push(args);
 f.view.selection={mapId:'garden',mode:'invalid-lobby-mode'};
 f.view.snapshot={...f.view.snapshot,arena:{width:15,height:13},players:[{...f.player,x:13,y:11}],waves:[{x:13,y:11,ttl:3}]};
 f.renderer.draw(0,f.view);
 const floors=f.calls.filter(c=>c.op==='rect'&&c.w===60&&c.h===60);
 assert.equal(floors.length,195);assert.deepEqual(cleared.at(-1),[0,0,900,780]);
 for(const [x,y] of [[0,0],[840,0],[0,720],[840,720]])assert.ok(floors.some(c=>c.x===x&&c.y===y));
 assert.ok(f.calls.some(c=>c.path?.some(p=>p[0]==='ellipse'&&p[1]===810&&p[2]===110)),'far-edge player uses y inversion from 13 rows');
 assert.ok(f.calls.some(c=>c.path?.some(p=>p[0]==='roundRect'&&p[1]===781&&p[2]===63&&p[3]===58)));
 f.view.snapshot={...f.view.snapshot,arena:{width:13,height:11},players:[],waves:[]};f.calls.length=0;f.renderer.draw(100,f.view);
 assert.equal(f.calls.filter(c=>c.op==='rect'&&c.w===60&&c.h===60).length,143);assert.deepEqual(cleared.at(-1),[0,0,780,660]);
});
test('lobby uses team geometry while training and missing snapshot geometry stay legacy',()=>{
 const f=fixture();f.view.snapshot=null;f.renderer.draw(0,f.view);
 assert.equal(f.calls.filter(c=>c.op==='rect'&&c.w===60&&c.h===60).length,195);
 f.view.selection.training=true;f.calls.length=0;f.renderer.draw(100,f.view);
 assert.equal(f.calls.filter(c=>c.op==='rect'&&c.w===60&&c.h===60).length,143);
 f.view.snapshot={tick:1,phase:'playing',mode:'team',mapId:'garden',solid:[],soft:[],players:[]};f.calls.length=0;f.renderer.draw(200,f.view);
 assert.equal(f.calls.filter(c=>c.op==='rect'&&c.w===60&&c.h===60).length,143);
});
test('large mobile essential markers remain at least ten CSS pixels',()=>{
 const f=fixture();f.canvas.getBoundingClientRect=()=>({width:300});f.view.snapshot={...f.view.snapshot,arena:{width:15,height:13}};f.renderer.draw(0,f.view);
 assert.ok(Number(f.canvas.dataset.essentialMarkerCssPx)>=10);assert.ok(Number(f.canvas.dataset.teamMarkerCssPx)>=10);
 const self=f.calls.find(c=>c.op==='text'&&c.text==='나');assert.ok(Number(self.font.match(/([\d.]+)px/)[1])*300/900>=10,'actual self font uses the large logical width');
});

test('map miniatures redraw selected mode and training dimensions with complete inverted edges',()=>{
 assert.equal(typeof rendererModule.drawMapMiniature,'function');
 const s=surface();s.canvas.style={};
 for(const [mode,training,width,height] of [['team',false,15,13],['duel',false,13,11],['team',true,13,11]]) {
  s.calls.length=0;rendererModule.drawMapMiniature(s.canvas,{mapId:'garden',mode,training});
  assert.equal(s.canvas.width,width*10);assert.equal(s.canvas.height,height*10);assert.equal(s.canvas.style.aspectRatio,`${width} / ${height}`);
  const tiles=s.calls.filter(c=>c.op==='rect');assert.equal(tiles.length,width*height);
  for(const [x,y] of [[0,0],[(width-1)*10,0],[0,(height-1)*10],[(width-1)*10,(height-1)*10]])assert.ok(tiles.some(c=>c.x===x&&c.y===y&&c.style===mapTheme('garden').wall));
 }
});

test('local accepted intent draws before server movement while opponents remain authoritative',()=>{
 const f=fixture();f.view={...f.view,canInput:true,me:f.player};f.renderer.draw(0,f.view);
 assert.equal(typeof f.renderer.predict,'function');
 assert.equal(f.renderer.predict('right',f.view,0),true);
 const frame=f.renderer.draw(16,f.view);assert.ok(frame.players.get('p').x>1);
 assert.equal(f.view.snapshot.players[0].x,1);
 for(const effects of ['calm','minimal']) {
   const quiet=fixture({settings:{effects,highContrast:false}});
   quiet.view={...quiet.view,canInput:true,me:quiet.player};
   quiet.renderer.draw(0,quiet.view);
   assert.equal(quiet.renderer.predict('right',quiet.view,0),true);
   assert.ok(quiet.renderer.draw(16,quiet.view).players.get('p').x>1);
   quiet.view.reducedMotion=true;
   assert.equal(quiet.renderer.predict('right',quiet.view,30),false);
   assert.equal(quiet.renderer.draw(32,quiet.view).players.get('p').x,1);
 }
});

function terrainFixture(camera, display = {renderTransform(){}}) {
  const screen=surface(), layer=surface(), images=[], blits=[];
  screen.canvas.width=1800; screen.canvas.height=1560;
  screen.canvas.ownerDocument={createElement:()=>layer.canvas};
  screen.ctx.drawImage=(source,...bounds)=>blits.push({source,bounds});
  layer.ctx.drawImage=source=>layer.calls.push({op:'texture',source});
  const renderer=createArenaRenderer({canvas:screen.canvas,display,camera,imageFactory:()=>{
    const image={complete:false,naturalWidth:0};images.push(image);return image;
  }});
  const view={snapshot:{tick:1,phase:'playing',arena:{width:15,height:13},mapId:'garden',mode:'team',solid:['2,2'],soft:['3,3'],players:[]},settings:{effects:'full',highContrast:false}};
  function draw() {
    screen.calls.length=layer.calls.length=blits.length=0;
    renderer.draw(100,view);
    return [...screen.calls,...layer.calls].filter(c=>c.op==='rect'&&c.w===60&&c.h===60).length;
  }
  return {screen,layer,images,blits,view,draw};
}

test('the first terrain paint uses the canvas size set by the follow projection',()=>{
  let tilePixels = 60;
  const camera = {update(){ tilePixels = 85; }};
  const f = terrainFixture(camera, {
    renderTransform(){},
    resize({arena}) {
      f.screen.canvas.width = arena.width * tilePixels;
      f.screen.canvas.height = arena.height * tilePixels;
    }
  });
  f.draw();
  assert.equal(f.layer.canvas.width, 1275);
  assert.equal(f.layer.canvas.height, 1105);
  assert.equal(f.draw(), 0);
});

test('a follow camera copies the visible terrain with a one-tile gutter at backing resolution',()=>{
  let bounds={left:0, right:9, bottom:0, top:13};
  const f=terrainFixture({update:()=>bounds});
  f.draw();
  assert.deepEqual(f.blits[0].bounds,[0,0,1200,1560,0,0,600,780]);
  bounds={left:6, right:15, bottom:2.2, top:9.8};
  f.draw();
  assert.deepEqual(f.blits[0].bounds,[600,240,1200,1200,300,120,600,600]);
  bounds=undefined;
  f.draw();
  assert.deepEqual(f.blits[0].bounds,[0,0,900,780]);
});

test('unchanged 15×13 terrain costs one backing-resolution blit per frame, including the next server tick',()=>{
  const f=terrainFixture(), layout=createLayout('garden','team');
  f.view.snapshot.solid=[...layout.solid];f.view.snapshot.soft=[...layout.soft];
  for(const image of f.images) Object.assign(image,{complete:true,naturalWidth:60});
  assert.equal(f.draw(),195);
  assert.equal(f.layer.calls.filter(call=>call.op==='texture').length,layout.solid.size+layout.soft.size);
  assert.equal(f.draw(),0);assert.equal(f.layer.calls.length,0);
  f.view.snapshot=structuredClone(f.view.snapshot);
  f.view.snapshot.tick++;
  f.view.reducedMotion=true;
  f.view.snapshot.mapFeatures={gates:[{cells:['3,4'],closing:true}]};
  assert.equal(f.draw(),0);
  assert.deepEqual(f.blits,[{source:f.layer.canvas,bounds:[0,0,900,780]}]);
  assert.equal(f.layer.canvas.width,1800);assert.equal(f.layer.canvas.height,1560);
  assert.ok(f.screen.calls.some(c=>c.op==='text'&&c.text==='!'),'gate warning remains live above cached terrain');
});

test('a chain clears just its crate tiles and new crates fill only their own tiles',()=>{
  const f=terrainFixture(), layout=createLayout('canal','team');
  const crates=[...layout.soft];
  assert.ok(crates.length>8);
  f.view.snapshot={...f.view.snapshot,mapId:'canal',arena:{width:21,height:13},solid:[...layout.solid],soft:crates};
  const theme=mapTheme('canal');
  const floorCalls=()=>f.layer.calls.filter(c=>c.op==='rect'&&(c.style===theme.floor||c.style===theme.alternate));
  f.draw();assert.equal(floorCalls().length,273);
  const removed=crates.slice(0,8);
  f.view.snapshot={...f.view.snapshot,tick:2,soft:crates.slice(8)};
  f.draw();
  const painted=floorCalls();
  assert.equal(painted.length,8);
  assert.deepEqual(new Set(painted.map(c=>`${c.x/60},${12-c.y/60}`)),new Set(removed));
  assert.equal(f.draw(),0);
  f.view.snapshot={...f.view.snapshot,tick:3,soft:[...f.view.snapshot.soft,removed[0]]};
  f.draw();assert.equal(floorCalls().length,1);
  assert.ok(f.layer.calls.some(c=>c.op==='fill'&&c.style==='#e7b879'),'recreated canal crate');
  f.view.snapshot={...f.view.snapshot,tick:4,soft:[...f.view.snapshot.soft].reverse()};
  assert.equal(f.draw(),0,'ordering never changes the terrain');
});

test('terrain rerasterizes on wall, map, contrast, geometry, buffer size and texture readiness changes',()=>{
  const f=terrainFixture();
  assert.equal(f.draw(),195);
  for(const update of [
    ()=>{f.view.snapshot={...f.view.snapshot,solid:['2,4']};},
    ()=>{f.view.snapshot={...f.view.snapshot,mapId:'lagoon'};},
    ()=>{Object.assign(f.images.find(i=>i.src.endsWith('lagoon-wall.svg')),{complete:true,naturalWidth:60});},
    ()=>{Object.assign(f.images.find(i=>i.src.endsWith('lagoon-crate.svg')),{complete:true,naturalWidth:60});},
    ()=>{f.view.settings.highContrast=true;},
    ()=>{f.screen.canvas.width=900;f.screen.canvas.height=780;}
  ]) {
    update();assert.equal(f.draw(),195);assert.equal(f.draw(),0);
  }
  f.view.snapshot={...f.view.snapshot,arena:{width:13,height:11}};
  assert.equal(f.draw(),143);assert.equal(f.draw(),0);
});

test('a loaded burst atlas is prepared once while its original art remains immediately drawable', async t=>{
  const original=globalThis.createImageBitmap;
  t.after(()=>{if(original) globalThis.createImageBitmap=original; else delete globalThis.createImageBitmap;});
  for (const outcome of ['ready','failed','disposed']) {
    let prepare, finish, fail, prepares=0, closes=0;
    const bitmap={width:1700,height:1200,close(){closes++;}};
    globalThis.createImageBitmap=()=>{prepares++; return new Promise((resolve,reject)=>{finish=resolve;fail=reject;});};
    const images=[];
    const f=fixture({},()=>{
      const image={complete:true,naturalWidth:1700,naturalHeight:1200,
        addEventListener(type,callback,options) {
          assert.equal(type,'load'); assert.ok(options.once); prepare=callback;
        }};
      images.push(image);return image;
    });
    const atlas=images[0];
    prepare();
    const render=()=>{
      f.calls.length=0;
      f.renderer.draw(100,f.view);
      return f.calls.find(c=>c.op==='image'&&c.frame)?.source;
    };
    f.view.snapshot={...f.view.snapshot,players:[],waves:[{x:2,y:2,ttl:3}]};
    assert.equal(render(),atlas,'full art is available during preparation');
    if(outcome==='disposed') f.renderer.dispose();
    if(outcome==='failed') fail(Error('decode failed')); else finish(bitmap);
    await Promise.resolve(); await Promise.resolve();
    if(outcome!=='disposed') {
      f.renderer.reset(); // new rounds retain the already prepared source
      assert.equal(render(),outcome==='ready'?bitmap:atlas);
    }
    f.renderer.dispose();
    assert.equal(prepares,1);
    assert.equal(closes,outcome==='failed'?0:1);
  }
});

test('field pickups reuse loaded catalog art, preserve motion settings and keep themed fallbacks',()=>{
  const assets=[];
  const f=fixture({},()=>{const image={complete:false,naturalWidth:0};assets.push(image);return image;});
  const ids=['orb','wave','dash','pin','dart','needle'];
  const images=assets.filter(image=>image.src?.startsWith('/assets/items/'));
  assert.deepEqual(images.map(image=>image.src).sort(),ids.map(id=>`/assets/items/${id}.webp`).sort());
  const byId=new Map(ids.map(id=>[id,images.find(image=>image.src.endsWith('/'+id+'.webp'))]));
  f.view.snapshot.items=[...ids,'speed','unknown'].map((type,i)=>({type,x:i+1,y:1}));
  const draw=(time=0)=>{
    f.calls.length=0;f.renderer.draw(time,f.view);
    return f.calls.filter(call=>call.op==='image'&&images.includes(call.source));
  };
  assert.equal(draw().length,0,'loading falls back to the symbols');
  assert.ok(f.calls.some(call=>call.op==='text'&&call.text==='?'));
  const requests=assets.length;
  for(const image of images) Object.assign(image,{complete:true,naturalWidth:256});
  const art=draw();
  assert.deepEqual(art.map(call=>call.source),[...ids.map(id=>byId.get(id)),byId.get('dash')]);
  assert.ok(art.every(call=>call.width===call.height&&call.width<60&&call.width>=40));
  assert.ok(f.calls.some(call=>call.op==='text'&&call.text==='?'),'unknowns stay legible');
  assert.notEqual(draw(700)[0].y,art[0].y,'the shadow stays grounded while the item bobs');
  f.view.reducedMotion=true;
  assert.equal(draw(700)[0].y,art[0].y);
  byId.get('orb').naturalWidth=0;
  assert.equal(draw().length,6,'a failed image only affects its own pickup');
  for(const settings of [{itemStyle:'candy'},{itemStyle:'garden'},{itemStyle:'classic',highContrast:true}]) {
    f.view.settings={effects:'full',...settings};
    assert.equal(draw().length,0,'custom wrappers and high-contrast keep the geometric symbols');
    assert.ok(f.calls.some(call=>call.op==='text'&&call.text==='?'));
  }
  assert.equal(assets.length,requests,'rendering creates no additional image requests');
});

test('two packets received before the next paint preserve their actual remote corner', () => {
  const f=fixture({playerId:'spectator'});
  f.renderer.draw(0,f.view);
  const step=(x,y,tick)=>({...f.view,snapshot:{...f.view.snapshot,tick,players:[{...f.player,x,y}]}});
  const first=step(2,1,2), second=step(2,2,3);
  f.calls.length=0;
  f.renderer.observe(first,100); f.renderer.observe(second,101);
  assert.equal(f.calls.length,0,'network receipt performs no Canvas work');
  const pose=t=>f.renderer.draw(t,second).players.get('p');
  const at=pose(99); assert.ok(at.x<1.1 && at.y===1,'paint timestamp may precede packet dispatch');
  let beganTurn=false;
  for(let t=110;t<=420;t+=10) {
    const p=pose(t);
    if(p.y>1) beganTurn=true;
    assert.ok(p.y===1 || p.x===2);
  }
  assert.equal(beganTurn,true);
  assert.equal(pose(440).y,2);
});

test('arena frames reuse observed layout and touch DOM markers only when values change', () => {
  const {canvas, view} = fixture();
  let width = 390, reads = 0, writes = 0;
  canvas.dataset = new Proxy({}, {
    set(values, key, value) { writes++; values[key] = value; return true; }
  });
  canvas.getBoundingClientRect = () => { reads++; return {width}; };
  const display = {get cssWidth() { return width; }, renderTransform() {}};
  const renderer = createArenaRenderer({canvas, display, imageFactory: () => ({}), visibilitySource: null});
  for (let frame = 0; frame < 60; frame++) renderer.draw(frame * (1000 / 60), view);
  assert.deepEqual({reads, writes}, {reads: 0, writes: 5});
  width = 844;
  renderer.draw(1000, view);
  assert.equal(writes, 7, 'resize updates the two marker measurements');
  renderer.draw(1016, {...view, passGuide: {status: 'blocked', from: {x: 1, y: 1}, target: {x: 2, y: 1}, obstacle: {kind: 'wall'}}});
  assert.equal(writes, 10, 'a changed pass guide updates its own three attributes');
});
