import { createCanalPainter } from './canal-terrain.js';
import { createLocalMovement } from './local-movement.js';
import { resolveArena, arenaForMode, arenaCenter, arenaBases } from './arena-geometry.js';
import { createLayout, mapTheme } from './map-catalog.js';
import { BATTLE_ITEMS } from './practice-items.js';
import { drawAvatar, drawOrb, drawPickup } from './visuals.js';
import { createMotionTimeline } from './motion-timeline.js';
import { burstAtlasReady, drawWaterBlast, themeAtlasReady } from './water-blast.js';
import { drawArenaEffects, drawWaterPrison } from './arena-effects.js';
import { drawFriend } from './friend-art.js';
/** Lobby map art follows the same selected geometry as the arena preview. */
export function drawMapMiniature(canvas, {mapId,mode,training=false}) {
  const arena=arenaForMode(mode,training,mapId), layout=createLayout(mapId,mode,{arena}), ctx=canvas.getContext('2d');
  canvas.width=arena.width*10; canvas.height=arena.height*10;
  if (canvas.style) canvas.style.aspectRatio=`${arena.width} / ${arena.height}`;
  const theme=mapTheme(mapId);
  for(let x=0;x<arena.width;x++) for(let y=0;y<arena.height;y++) {
    ctx.fillStyle=layout.solid.has(`${x},${y}`)?theme.wall:layout.soft.has(`${x},${y}`)?theme.box:theme.floor;
    ctx.fillRect(x*10,(arena.height-1-y)*10,9,9);
  }
}
/** Canvas view owns drawing only; state and display transform are injected. */
export function createArenaRenderer({ canvas, display, camera, imageFactory = () => new Image(), visibilitySource = globalThis.document }) {
const ctx=canvas.getContext('2d', {alpha:false});
const timeline=createMotionTimeline(), localMovement=createLocalMovement();
let lastEventAt=-Infinity;
const reset=()=>{timeline.reset();localMovement.reset();lastEventAt=-Infinity;};
function motionOptions(view,now) {
  return {now,connection:view.connection ?? 'connected',reducedMotion:Boolean(view.reducedMotion),
    effects:view.settings.effects || 'full',hidden:Boolean(visibilitySource?.hidden)};
}
function observe(view,now) {
  lastEventAt=now;
  const options=motionOptions(view,now);
  timeline.observe(view.snapshot,options);
  if(!options.reducedMotion && !options.hidden) localMovement.observe(view,now);
}
function predict(action,view,now,phase,moveSeq) {
  if(view.reducedMotion || visibilitySource?.hidden) return false;
  lastEventAt=now;
  return localMovement.press(action,view,now,phase,moveSeq);
}
visibilitySource?.addEventListener('visibilitychange',reset);
function dispose(){
  if (disposed) return;
  disposed=true;
  visibilitySource?.removeEventListener('visibilitychange',reset);
  burstAtlas.removeEventListener?.('load',prepareBurstAtlas);
  burstAtlas.close?.();
  themeAtlas.close?.();
}
let motionFrame, bounds, arena = resolveArena(), displayedArena = null;
function visible(x, y) {
  // An actor's label, companion or wave crest can enter before its center.
  return !bounds || (x >= bounds.left - 2 && x <= bounds.right + 2 && y >= bounds.bottom - 2 && y <= bounds.top + 2);
}
let state=null, playerId=null, selection={}, highContrast=false, graphicsStyle='3d', experience={reducedMotion:false};
let disposed=false, burstAtlas=imageFactory();
function prepareBurstAtlas() {
  if (disposed || typeof globalThis.createImageBitmap!=='function' || !burstAtlasReady(burstAtlas)) return;
  // Decoding the WebP alone can still leave rasterization of its 2M pixels
  // for the first cropped drawImage. Prepare that source before the first fuse.
  globalThis.createImageBitmap(burstAtlas).then(bitmap=>{
    if (disposed) bitmap.close();
    else burstAtlas=bitmap;
  }).catch(()=>{}); // Keep the original image on browsers without a usable bitmap.
}
burstAtlas.addEventListener?.('load',prepareBurstAtlas,{once:true});
burstAtlas.src = '/assets/effects/tide-burst.webp';
let themeAtlas = imageFactory();
themeAtlas.decoding = 'async';
themeAtlas.src = '/assets/effects/orb-bursts.webp';
if (themeAtlas.decode && globalThis.createImageBitmap) {
  const source = themeAtlas;
  source.decode().then(() => {
    if (!disposed && themeAtlasReady(source)) return globalThis.createImageBitmap(source);
  }).then(bitmap => {
    if (!bitmap) return;
    if (disposed) bitmap.close();
    else themeAtlas = bitmap;
  }).catch(() => {}); // The original sheet remains usable without a bitmap.
}
const tileImages={};
for(const map of ['garden','lagoon','candy']) for(const type of ['wall','crate']) {const image=imageFactory();image.src=`/assets/tiles/${map}-${type}.svg`;tileImages[`${map}-${type}`]=image;}
const pickupImages = new Map(BATTLE_ITEMS.map(item => {
  const image = imageFactory();
  image.src = item.icon;
  return [item.id, image];
}));
pickupImages.set('speed', pickupImages.get('dash'));
const tile = 60;
let markerScale = 1, markerFont = 10, markerRadius = 8, compactMarkers = false;
let markerWidth = 0, markerArena = null;
function measureMarkers() {
  const width = display.cssWidth ?? canvas.getBoundingClientRect().width;
  if (!width || (width === markerWidth && arena === markerArena)) return;
  markerWidth = width; markerArena = arena;
  markerScale = width / (arena.width * tile); markerFont = Math.max(10, Math.ceil(10 / markerScale));
  markerRadius = Math.max(8, Math.ceil(7 / markerScale)); compactMarkers = width < 480;
  canvas.dataset.essentialMarkerCssPx = (markerFont * markerScale).toFixed(2);
  canvas.dataset.teamMarkerCssPx = (markerRadius * 2 * markerScale).toFixed(2);
}

function shapes(ctx) {
  function roundRect(x, y, w, h, radius, fill, stroke) { ctx.beginPath(); ctx.roundRect(x, y, w, h, radius); if (fill) { ctx.fillStyle = fill; ctx.fill(); } if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = highContrast ? 4 : 2; ctx.stroke(); } }
  function circle(x, y, r, fill, stroke) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); if (fill) { ctx.fillStyle = fill; ctx.fill(); } if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = highContrast ? 4 : 2; ctx.stroke(); } }
  return {roundRect,circle};
}
const {roundRect,circle}=shapes(ctx);
function point(x, y) { return { x: x * tile + tile / 2, y: (arena.height - 1 - y) * tile + tile / 2 }; }
// One retained board at the display's backing resolution. Live overlays are drawn on the main canvas.
const terrainCanvas=canvas.ownerDocument?.createElement('canvas');
const terrainContext=terrainCanvas?.getContext('2d');
const paintTerrain=createTerrainPainter(terrainContext || ctx);
let cachedTerrain=null;
function createTerrainPainter(ctx) {
  const brush = shapes(ctx), {roundRect,circle}=brush;
  const canal = createCanalPainter(ctx, brush);
  function drawLandmark(mapId, q) {
    ctx.save();ctx.translate(q.x,q.y);
    if(mapId==='garden') {
      roundRect(-20,4,40,14,4,'#b57850');
      for(const dx of [-12,0,12]) {ctx.strokeStyle='#397b54';ctx.lineWidth=3;ctx.beginPath();ctx.moveTo(dx,8);ctx.lineTo(dx,-12);ctx.stroke();circle(dx,-14,6,dx?'#ffdf7b':'#f294ac');circle(dx,-14,2,'#fff5c4');}
    } else if(mapId==='lagoon') {
      ctx.strokeStyle='#f1a4a3';ctx.lineWidth=6;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(0,15);ctx.lineTo(0,-17);ctx.moveTo(0,-2);ctx.lineTo(-14,-13);ctx.lineTo(-14,-21);ctx.moveTo(0,6);ctx.lineTo(15,-5);ctx.lineTo(15,-15);ctx.stroke();circle(-18,12,3,'#e7ffff');
    } else if(mapId==='candy') {
      roundRect(-3,-5,6,27,2,'#fff3d5');circle(0,-9,16,'#fff1e7','#bd5e94');circle(0,-9,10,'#ed8fb8');circle(0,-9,5,'#fff1e7');
    } else if(mapId==='harbor') {
      roundRect(-13,-15,26,34,5,'#38536a');ctx.fillStyle='#e8ce8c';ctx.fillRect(-19,-9,38,7);circle(0,-15,15,'#7495a6','#2e5064');circle(0,-15,6,'#b7d5df');
    } else {
      ctx.strokeStyle='#7c597c';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(-10,-1);ctx.lineTo(0,20);ctx.lineTo(12,-2);ctx.stroke();circle(-11,-11,11,'#f99ab0');circle(12,-12,11,'#91d8db');circle(0,-23,9,'#ffe384');
    }
    ctx.restore();
  }
  return function paint(mapId,relay,wall,crate,changedCells) {
    const theme = highContrast ? { floor: '#fff', alternate: '#e3ecf2', wall: '#152c3b', wallTop: '#304c60', box: '#6b4300', boxTop: '#f2c46c' } : mapTheme(mapId);
    const canalArt = mapId === 'canal' && !highContrast;
    const layout = state ? null : createLayout(mapId, selection.mode, {arena});
    const solid = new Set(state?.solid || layout?.solid || []);
    function paintGround(x,y) {
      const q = point(x, y); ctx.fillStyle = (x + y) % 2 ? theme.floor : theme.alternate; ctx.fillRect(q.x - 30, q.y - 30, 60, 60);
      if (solid.has(`${x},${y}`)) {
        if (canalArt) {
          canal.stone(q.x, q.y, x, y, x === 0 || y === 0 || x === arena.width-1 || y === arena.height-1);
          return;
        }
        if (wall) ctx.drawImage(wall, q.x - 30, q.y - 30, 60, 60);
        else { roundRect(q.x - 28, q.y - 25, 56, 53, 8, theme.wall); roundRect(q.x - 28, q.y - 30, 56, 47, 8, theme.wallTop); roundRect(q.x - 21, q.y - 24, 42, 5, 3, '#ffffff30'); }
        if(!highContrast && x>0 && y>0 && x<arena.width-1 && y<arena.height-1) drawLandmark(mapId,q);
      } else if (canalArt) canal.water(q.x, q.y, x, y, (arena.height-1)/2);
    }
    if (changedCells) {
      for (const cell of changedCells) {
        const [x,y]=cell.split(',').map(Number);
        paintGround(x,y);
      }
    } else {
      for (let x=0;x<arena.width;x++) for (let y=0;y<arena.height;y++) paintGround(x,y);
    }
    const previewCrates = [...(layout?.soft || [])].filter(cell => { if (!relay) return true; const [x,y]=cell.split(',').map(Number); return [relay.star,...Object.values(relay.bases)].every(base=>Math.abs(x-base.x)+Math.abs(y-base.y)>1); });
    for (const cell of state?.soft || previewCrates) {
      if (changedCells && !changedCells.has(cell)) continue;
      const [x, y] = cell.split(',').map(Number), q = point(x, y);
      if (canalArt) { canal.crate(q.x, q.y); continue; }
      if (crate) { ctx.drawImage(crate, q.x - 30, q.y - 30, 60, 60); continue; }
      roundRect(q.x - 23, q.y - 19, 46, 44, 7, theme.box); roundRect(q.x - 23, q.y - 25, 46, 38, 7, theme.boxTop, highContrast ? theme.box : undefined);
      ctx.strokeStyle = theme.box; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(q.x - 14, q.y - 16); ctx.lineTo(q.x + 14, q.y + 5); ctx.moveTo(q.x + 14, q.y - 16); ctx.lineTo(q.x - 14, q.y + 5); ctx.stroke();
    }
  };
}
function readyTexture(key) {
  const image=tileImages[key];
  return !highContrast && image?.complete && image.naturalWidth ? image : null;
}
function sameCells(previous,current) {
  return previous===current || (previous && current && previous.length===current.length && previous.every((cell,i)=>cell===current[i]));
}
function drawTerrain(mapId,relay) {
  const wall=readyTexture(`${mapId}-wall`), crate=readyTexture(`${mapId}-crate`);
  if (!terrainContext) {
    ctx.clearRect(0, 0, arena.width * tile, arena.height * tile);
    paintTerrain(mapId,relay,wall,crate);
    return;
  }

  const resized=terrainCanvas.width!==canvas.width || terrainCanvas.height!==canvas.height;
  const cached=cachedTerrain;
  if (!state || !cached || resized || cached.arena!==arena || cached.mapId!==mapId ||
      cached.highContrast!==highContrast || cached.wall!==wall || cached.crate!==crate ||
      !sameCells(cached.solid,state.solid)) {
    if (resized) { terrainCanvas.width=canvas.width; terrainCanvas.height=canvas.height; }
    display.renderTransform(terrainContext);
    paintTerrain(mapId,relay,wall,crate);
    cachedTerrain=state ? {arena,mapId,highContrast,wall,crate,solid:state.solid,soft:state.soft} : null;
  } else {
    if (!sameCells(cached.soft,state.soft)) {
      // A crate fits inside one tile. Restore its original floor, including
      // canal water, and repaint crates only where occupancy actually changed.
      const oldCrates=new Set(cached.soft), newCrates=new Set(state.soft), changed=new Set();
      for (const cell of oldCrates) if (!newCrates.has(cell)) changed.add(cell);
      for (const cell of newCrates) if (!oldCrates.has(cell)) changed.add(cell);
      if (changed.size) paintTerrain(mapId,relay,wall,crate,changed);
    }
    // Subsequent animation frames can reuse identity after a fresh server snapshot.
    cached.solid=state.solid;
    cached.soft=state.soft;
  }
  // Opaque terrain erases the previous actors. With a follow camera, restore
  // only the visible map plus a tile for rounding at fractional camera edges.
  if (!bounds) {
    ctx.drawImage(terrainCanvas,0,0,arena.width*tile,arena.height*tile);
    return;
  }
  const left = Math.max(0, Math.floor(bounds.left) - 1);
  const right = Math.min(arena.width, Math.ceil(bounds.right) + 1);
  const top = Math.max(0, Math.floor(arena.height - bounds.top) - 1);
  const bottom = Math.min(arena.height, Math.ceil(arena.height - bounds.bottom) + 1);
  const pixels = terrainCanvas.width / arena.width;
  const columns = right - left, rows = bottom - top;
  ctx.drawImage(terrainCanvas, left*pixels, top*pixels, columns*pixels, rows*pixels,
    left*tile, top*tile, columns*tile, rows*tile);
}
function drawTeamMarker(blue, me) {
  // Keep essential labels readable in CSS pixels as the arena scales down.
  const x = compactMarkers ? 10 : 20, y = compactMarkers ? 20 : 17, radius = markerRadius;
  ctx.save(); ctx.beginPath();
  if (blue) ctx.arc(x, y, radius, 0, Math.PI * 2);
  else { const extent = radius * 1.15; ctx.moveTo(x, y - extent); ctx.lineTo(x + extent, y); ctx.lineTo(x, y + extent); ctx.lineTo(x - extent, y); ctx.closePath(); }
  ctx.fillStyle = me ? '#fff1a3' : blue ? '#124e77' : '#82244c'; ctx.fill();
  ctx.strokeStyle = me ? '#182c3a' : '#fff'; ctx.lineWidth = Math.max(2, 1 / markerScale); ctx.stroke();
  ctx.font = `bold ${markerFont}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = me ? '#182c3a' : '#fff';
  ctx.fillText(me ? '나' : blue ? 'B' : 'P', x, y + .5 / markerScale); ctx.restore();
}
function drawStar(x, y, radius = 20) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const angle = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? radius * .45 : radius;
    const px = x + Math.cos(angle) * r, py = y + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath(); ctx.fillStyle = '#ffe482'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = '#875b13'; ctx.stroke();
}
function drawRelayBases(relay) {
  if (!relay) return;
  for (const [team, base] of Object.entries(relay.bases)) {
    const q = point(base.x, base.y), blue = team === 'blue';
    roundRect(q.x - 27, q.y - 26, 54, 52, 11, blue ? '#d5edff' : '#ffe1ed', blue ? '#175883' : '#8d2e54');
    ctx.fillStyle = blue ? '#175883' : '#8d2e54'; ctx.font = `bold ${markerFont}px system-ui`; ctx.textAlign = 'center';
    ctx.fillText(`${blue ? 'B' : 'P'}`, q.x, q.y + 18);
    ctx.font = 'bold 23px system-ui'; ctx.fillText('⌂', q.x, q.y - 9);
  }
}
function drawPassGuide(guide, markersOnly = false) {
  if (!guide) return;
  const ink=highContrast?'#132c3b':guide.outcome==='enemy'?'#963355':guide.outcome==='ally'?'#1c6654':'#75602c';
  ctx.save(); ctx.strokeStyle=ink;ctx.lineWidth=Math.max(3,1.5/markerScale);
  if (!markersOnly) {
    const from=point(guide.from.x,guide.from.y),last=guide.target || guide.cells.at(-1) || guide.from,to=point(last.x,last.y);
    ctx.globalAlpha=.55;ctx.setLineDash([9,7]);ctx.beginPath();ctx.moveTo(from.x,from.y);ctx.lineTo(to.x,to.y);ctx.stroke();
  } else {
    ctx.setLineDash([]);
    if (guide.target) {
      const target=point(guide.target.x,guide.target.y);roundRect(target.x-27,target.y-27,54,54,8,null,ink);
      const symbol=guide.outcome==='enemy'?'!':'✓',radius=Math.max(11,markerFont*.6),x=target.x+20,y=target.y-23;
      circle(x,y,radius,'#fff',ink);ctx.font=`bold ${markerFont}px system-ui`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=ink;ctx.fillText(symbol,x,y);
    } else if (guide.obstacle) {
      const target=point(guide.obstacle.x,guide.obstacle.y);circle(target.x,target.y,Math.max(11,markerFont*.6),'#fff',ink);
      ctx.font=`bold ${markerFont}px system-ui`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=ink;ctx.fillText('×',target.x,target.y);
    }
  }
  ctx.restore();
}
function drawFriends(time) {
  for (const pose of motionFrame.players.values()) {
    const p = pose.player;
    if (!p.friendId || !p.alive || p.bubbleTicks > 0 || p.connected === false || !visible(pose.x, pose.y) || (compactMarkers && p.id !== playerId)) continue;
    const q = point(pose.x, pose.y);
    drawFriend(ctx, p.friendId, {x:q.x + 22, y:q.y + 15, size:28, pose:pose.moving ? 'walk' : 'idle',
      facing:pose.facing, time, reducedMotion:experience.reducedMotion, highContrast});
  }
}
// Only replace names when the actors occupy the same cell and their displayed
// bodies have actually met. Prediction can otherwise put them a full tile apart.
const sharedNames = new Map();
let previousOccupants, mayOverlap = false;
function sameLiveCell(players) {
  for (let i = 1; i < players.length; i++) {
    const p = players[i];
    if (!p.alive) continue;
    for (let j = 0; j < i; j++) {
      const other = players[j];
      if (other.alive && other.x === p.x && other.y === p.y) return true;
    }
  }
  return false;
}
function updateSharedNames() {
  // Most frames have no shared cell. Check the eight server positions only
  // on a new snapshot, with no temporary containers in the common path.
  if (previousOccupants !== state?.players) {
    previousOccupants = state?.players;
    mayOverlap = previousOccupants && sameLiveCell(previousOccupants);
  }
  if (sharedNames.size) sharedNames.clear();
  if (!mayOverlap) return;
  for (const pose of motionFrame.players.values()) {
    const p = pose.player;
    if (!p.alive || sharedNames.has(p.id) || !visible(pose.x, pose.y)) continue;
    let count = 1, blue = Number(p.team === 'blue'), pink = Number(p.team === 'pink'), front = p.id;
    for (const other of motionFrame.players.values()) {
      const next = other.player;
      if (other === pose || !next.alive || sharedNames.has(next.id) || p.x !== next.x || p.y !== next.y ||
          Math.abs(pose.x - other.x) > .4 || Math.abs(pose.y - other.y) > .4 || !visible(other.x, other.y)) continue;
      sharedNames.set(next.id, '');
      count++;
      blue += Number(next.team === 'blue');
      pink += Number(next.team === 'pink');
      if (front !== playerId) front = next.id;
    }
    if (count === 1) continue;
    sharedNames.set(p.id, '');
    const teams = [blue && 'B' + blue, pink && 'P' + pink].filter(Boolean).join(' ');
    sharedNames.set(front, teams && state?.mode === 'team' ? teams : count + '명');
  }
}
function drawPlayer(pose, time, index) {
  if (!visible(pose.x, pose.y)) return;
  const p=pose.player;
  const q = point(pose.x, pose.y), me = p.id === playerId, blue = p.team ? p.team === 'blue' : index === 0;
  if (!p.alive) {
    if(!experience.reducedMotion && pose.death!==null && pose.alpha>0){ctx.save();ctx.translate(q.x,q.y);ctx.globalAlpha=pose.alpha;drawAvatar(ctx,p,{time,reducedMotion:experience.reducedMotion,highContrast,graphicsStyle,pose});ctx.restore();}
    return;
  }
  ctx.save(); ctx.translate(q.x, q.y);
  ctx.fillStyle = '#25444325'; ctx.beginPath(); ctx.ellipse(0, 20, 22, 7, 0, 0, Math.PI * 2); ctx.fill();
  if (me && p.facing && (p.darts > 0 || state?.relay?.carrierId === p.id)) {
    const angle = { right: 0, up: -Math.PI / 2, left: Math.PI, down: Math.PI / 2 }[p.facing] ?? 0;
    ctx.save(); ctx.rotate(angle); ctx.fillStyle = '#f9c454'; ctx.beginPath(); ctx.moveTo(29, -5); ctx.lineTo(38, 0); ctx.lineTo(29, 5); ctx.fill(); ctx.restore();
  }
  if (me) { circle(0, 3, 26, null, highContrast ? '#101a24' : '#ffe581'); ctx.fillStyle = highContrast ? '#101a24' : '#ffe581'; ctx.beginPath(); ctx.moveTo(-6, -37); ctx.lineTo(6, -37); ctx.lineTo(0, -29); ctx.fill(); }
  drawAvatar(ctx, p, { time, reducedMotion: experience.reducedMotion, highContrast, graphicsStyle, pose });
  if (state?.relay?.carrierId === p.id) {
    drawStar(22, -25, 11); roundRect(-18, -48, 36, 14, 4, '#fff4bf', '#875b13');
    ctx.font = 'bold 10px system-ui'; ctx.fillStyle = '#704600'; ctx.textAlign = 'center'; ctx.fillText('별 운반', 0, -37);
  }
  if (p.bubbleTicks > 0) {
    drawWaterPrison(ctx,{time, capture:pose.capture, still:experience.reducedMotion, highContrast});
  }
  drawTeamMarker(blue, me);
  if (p.bubbleTicks > 0) {
    const ally = !me && p.team && p.team === state?.players.find(player => player.id === playerId)?.team;
    const label = `${ally ? '+' : ''}${Math.ceil(p.bubbleTicks / 10)}`;
    ctx.font = `bold ${markerFont}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const width = ctx.measureText(label).width + 8, height = markerFont * 1.2;
    roundRect(-width / 2, -23 - height / 2, width, height, 4, ally ? '#fff2b6' : '#fff', ally ? '#643b00' : '#075681');
    ctx.fillStyle = ally ? '#643b00' : '#123c55'; ctx.fillText(label, 0, -23);
    ctx.textBaseline = 'alphabetic';
  }
  const shared = sharedNames.get(p.id);
  if (shared) {
    ctx.font = `bold ${markerFont}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const width = ctx.measureText(shared).width + 7 / markerScale, height = markerFont * 1.3;
    roundRect(-width / 2, 27, width, height, height / 2, '#16384a', '#fff');
    ctx.fillStyle = '#fff'; ctx.fillText(shared, 0, 27 + height / 2);
  } else if (shared === undefined && !compactMarkers) {
    if (highContrast) roundRect(-36, 28, 72, 15, 3, '#fff');
    ctx.font = 'bold 10px system-ui'; ctx.textAlign = 'center'; ctx.fillStyle = highContrast ? '#102b3c' : '#264d54'; ctx.fillText(me ? `${p.name} · 나` : p.name, 0, 38, 68);
  }
  ctx.restore();
}
function drawWaterwayBuoy(cell, escape) {
  const {x, y} = point(cell.x, cell.y);
  const ink = '#133d46', rim = escape ? '#aff1dc' : '#ffe79c';
  ctx.save(); ctx.translate(x, y);
  roundRect(-26, -26, 52, 52, 12, escape ? '#5bbfa88c' : '#f0ba4278', ink);
  ctx.strokeStyle = rim; ctx.lineWidth = 4; ctx.setLineDash([8, 5]);
  ctx.strokeRect(-22, -22, 44, 44); ctx.setLineDash([]);
  circle(0, 0, 13, rim, ink);
  ctx.lineWidth = 2.5; ctx.lineCap = 'round'; ctx.strokeStyle = ink;
  ctx.beginPath();
  if (escape) {
    ctx.moveTo(-3, 7); ctx.lineTo(-3, -8); ctx.lineTo(7, -5); ctx.lineTo(-3, -2);
  } else {
    ctx.moveTo(0, -7); ctx.quadraticCurveTo(10, 5, 1, 7); ctx.quadraticCurveTo(-8, 7, 0, -7);
  }
  ctx.stroke(); ctx.restore();
}
function draw(time, view) {
  // A frame's timestamp can precede the latest input or WebSocket callback.
  time=Math.max(time,lastEventAt);
  state = view.snapshot; playerId = view.playerId;
  selection = view.selection || {};
  arena = state ? resolveArena(state) : arenaForMode(selection.mode,selection.training,selection.mapId);
  highContrast = view.settings.highContrast;
  graphicsStyle = view.settings.graphicsStyle;
  experience = { reducedMotion: view.reducedMotion || view.settings.effects !== 'full' };
  const level=view.settings.effects==='minimal'?'minimal':experience.reducedMotion?'calm':'full';
  motionFrame=timeline.update(state,motionOptions(view,time));
  const ownPose=motionFrame.players.get(playerId);
  if(ownPose) motionFrame.players.set(playerId,localMovement.update(view,ownPose,time,{
    direction:view.moveIntent,enabled:!view.reducedMotion,hidden:Boolean(visibilitySource?.hidden)
  }));
  bounds = camera?.update(state, motionFrame.players.get(playerId), view.reducedMotion);
  // The follow projection sets the board's CSS width. Size the backing canvas
  // afterward so the first painted terrain survives the initial layout.
  if (arena !== displayedArena) { display.resize?.({arena}); displayedArena = arena; }
  display.renderTransform(ctx); measureMarkers();
  const guide = view.passGuide;
  const status = guide?.status || '', target = guide?.target ? `${guide.target.x},${guide.target.y}` : '', obstacle = guide?.obstacle?.kind || '';
  if (canvas.dataset.passGuide !== status) canvas.dataset.passGuide = status;
  if (canvas.dataset.passTarget !== target) canvas.dataset.passTarget = target;
  if (canvas.dataset.passObstacle !== obstacle) canvas.dataset.passObstacle = obstacle;
  const relay = state?.relay || (!state && ['relay', 'harmony'].includes(selection.ruleSet) ? { star: arenaCenter(arena), bases: arenaBases(arena) } : null);
  drawTerrain(state?.mapId || selection.mapId, relay);
  // Companions share their owner's displayed pose and sit behind every objective and hazard.
  if (level !== 'minimal') drawFriends(time);
  drawRelayBases(relay);
  if (view.dailyTarget) drawWaterwayBuoy(view.dailyTarget, view.dailyEscape);
  if (state?.training?.target && state.training.status === 'active') {
    const target = point(state.training.target.x, state.training.target.y);
    ctx.save(); ctx.setLineDash([7, 4]); roundRect(target.x - 27, target.y - 27, 54, 54, 7, '#fff59d55', '#554000'); ctx.setLineDash([]);
    roundRect(target.x - 23, target.y - 25, 46, 17, 3, '#fff8ca', '#554000'); ctx.fillStyle = '#3c2b00'; ctx.font = `bold ${markerFont}px system-ui`; ctx.textAlign = 'center'; ctx.fillText(view.training?.targetLabel || '목표', target.x, target.y - 12); ctx.restore();
  }
  drawPassGuide(view.passGuide);
  for (const item of state?.items || []) {
    if (!visible(item.x, item.y)) continue;
    const q = point(item.x, item.y);
    ctx.save(); ctx.translate(q.x, q.y);
    drawPickup(ctx, item, { image: pickupImages.get(item.type), style: view.settings.itemStyle, highContrast, time, reducedMotion: experience.reducedMotion });
    ctx.restore();
  }
  for (const orb of state?.orbs || []) {
    if (!visible(orb.x, orb.y)) continue;
    const q = point(orb.x,orb.y);
    ctx.save(); ctx.translate(q.x,q.y);
    drawOrb(ctx,orb,{time,reducedMotion:experience.reducedMotion,highContrast,ageMs:motionFrame.orbs.get(`${orb.x},${orb.y}`)?.ageMs});
    ctx.restore();
  }
  for (const gate of state?.mapFeatures?.gates || []) for (const cell of gate.cells) {
    const [x,y] = cell.split(',').map(Number), q=point(x,y);
    if (gate.closing || gate.pending) { roundRect(q.x-27,q.y-27,54,54,5,'#fff0aabb','#795000'); ctx.fillStyle='#513c00'; ctx.font='bold 22px system-ui'; ctx.textAlign='center'; ctx.fillText('!',q.x,q.y+8); }
    else if (!gate.closed) { ctx.strokeStyle='#267894'; ctx.lineWidth=3; ctx.strokeRect(q.x-25,q.y-25,50,50); }
  }
  for (const pass of relay?.passEffects || []) {
    const from=point(pass.x,pass.y),to=point(pass.x+pass.dx*pass.length,pass.y+pass.dy*pass.length);
    ctx.save(); ctx.strokeStyle=pass.interception?'#9f2655':'#947100';ctx.lineWidth=6;ctx.setLineDash([10,7]);ctx.beginPath();ctx.moveTo(from.x,from.y);ctx.lineTo(to.x,to.y);ctx.stroke();drawStar(to.x,to.y,12);ctx.restore();
  }
  const themes = themeAtlasReady(themeAtlas) ? themeAtlas : null;
  drawWaterBlast(ctx, motionFrame.waves, point, level, highContrast, burstAtlas, themes, visible);
  for (const dart of state?.dartEffects || []) {
    const from = point(dart.x, dart.y), to = point(dart.x + dart.dx * dart.length, dart.y + dart.dy * dart.length);
    ctx.save(); ctx.globalAlpha = Math.min(1, (dart.ttl || 1) / 3); ctx.strokeStyle = '#fff2a8'; ctx.lineWidth = 5; ctx.setLineDash([8, 5]);
    ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.lineTo(to.x, to.y); ctx.stroke(); ctx.setLineDash([]);
    ctx.translate(to.x, to.y); ctx.rotate(Math.atan2(-dart.dy, dart.dx)); ctx.fillStyle = '#e9ae4e'; ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(-6, -6); ctx.lineTo(-6, 6); ctx.fill(); ctx.restore();
  }
  if (relay?.star) {
    const q = point(relay.star.x, relay.star.y);
    circle(q.x, q.y, 25, '#ffffffa8'); drawStar(q.x, q.y - 3);
    ctx.fillStyle = '#704600'; ctx.font = 'bold 11px system-ui'; ctx.textAlign = 'center'; ctx.fillText('별', q.x, q.y + 24);
  }
  drawArenaEffects(ctx,motionFrame.effects,{point,highContrast,level,markerFont,burstAtlas,themeAtlas:themes,waves:motionFrame.waves,visible,playerPoint:id=>{
    const pose=motionFrame.players.get(id);
    return pose ? {...point(pose.x,pose.y),alive:pose.player.alive} : null;
  }});
  // Players can share a cell. Keep the local avatar and its marker visible
  // when a teammate or opponent crosses it, without moving either sprite.
  updateSharedNames();
  let playerIndex = 0, localIndex = -1;
  for (const pose of motionFrame.players.values()) {
    if (pose.player.alive && pose.player.id === playerId) localIndex = playerIndex;
    else drawPlayer(pose,time,playerIndex);
    playerIndex++;
  }
  if (localIndex >= 0) drawPlayer(motionFrame.players.get(playerId),time,localIndex);
  drawPassGuide(view.passGuide,true);
  return motionFrame;
}
return { draw, observe, reset, dispose, predict, resetInput:()=>localMovement.reset() };
}
