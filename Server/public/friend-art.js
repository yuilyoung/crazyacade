// Both atlases are shared by all three waterway friends. Coordinates are the
// center of the requested square, and the arena animation clock is in ms.
const SPECIES = ['mist-otter', 'sprout-snail', 'star-ray'];
const TILE = 128;
const PORTRAIT = 384;
const SHEETS = new Map();
const POSE_ROW = { idle: 0, walk: 1, joy: 2 };
const FRAME_MS = [450, 125, 190];
const PING_PONG = [0, 1, 2, 1];
const EMPTY = Promise.resolve(false);

function sheet(name) {
  if (SHEETS.has(name)) return SHEETS.get(name);
  if (typeof Image === 'undefined') return null;
  const image = new Image();
  const entry = { image, ready: false };
  SHEETS.set(name, entry);
  image.decoding = 'async';
  entry.loaded = new Promise(resolve => {
    image.onload = async () => {
      try {
        await image.decode?.();
        entry.ready = true;
      } catch { /* The ink drawing is also usable offline. */ }
      resolve(entry.ready);
    };
    image.onerror = () => resolve(false);
  });
  image.src = new URL('./assets/friends/' + name + '.webp', import.meta.url).href;
  return entry;
}

export function prepareFriendArt(id) {
  if (!SPECIES.includes(id)) return EMPTY;
  return Promise.all(['portraits', 'poses'].map(name => sheet(name)?.loaded ?? EMPTY))
    .then(results => results.every(Boolean));
}

export function onFriendArtReady(redraw) {
  let subscribed = typeof redraw === 'function';
  prepareFriendArt(SPECIES[0]).then(() => { if (subscribed) redraw(); });
  return () => { subscribed = false; };
}

function ellipse(ctx, x, y, rx, ry, fill, stroke = false, rotation = 0) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rotation, 0, Math.PI * 2);
  ctx.fill();
  if (stroke) ctx.stroke();
}

function path(ctx, fill, points) {
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (const curve of points.slice(1)) ctx.bezierCurveTo(...curve);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.stroke();
}

function fallback(ctx, index, phase, highContrast) {
  const line = highContrast ? '#142239' : '#5e4755';
  ctx.lineWidth = highContrast ? .030 : .018;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = line;
  ctx.translate(0, -.018 * phase);
  if (index === 0) {
    ellipse(ctx, .17,.26,.16,.067,'#57b4ae',true,-.23);
    ellipse(ctx, 0,.17,.23,.25,'#65bfb3',true);
    for (const sign of [-1,1]) {
      ellipse(ctx, sign*.19,.33,.12,.07,'#7acdc0',true);
      ellipse(ctx, sign*.26,-.22,.11,.10,'#79cabe',true);
      ellipse(ctx, sign*.27,-.23,.062,.053,'#bdeadd');
    }
    ellipse(ctx, 0,-.087,.295,.254,'#ffe0ad',true);
    ellipse(ctx,-.06,-.31,.089,.065,'#fff0cf');
    ellipse(ctx,.036,-.339,.08,.062,'#fff0cf');
    ellipse(ctx,0,-.026,.113,.071,'#fff3d7');
    ellipse(ctx,0,-.058,.041,.027,line);
    for (const sign of [-1,1]) {
      ellipse(ctx, sign*.205,-.043,.048,.019,'#f29990');
      ellipse(ctx, sign*.119,-.117,.036,.047,line);
      ellipse(ctx, sign*.119-.010,-.13,.010,.012,'#fff');
    }
    path(ctx,'#74deee',[[0,.056],[.007,.11,.14,.18,.11,.253],[.073,.349,-.082,.345,-.11,.253],[-.136,.193,-.035,.12,0,.056]]);
    ellipse(ctx,-.048,.209,.018,.035,'#e4fffd',false,.30);
    for (const sign of [-1,1]) ellipse(ctx,sign*.136,.21,.058,.081,'#ffe6bc',true,sign*.6);
  } else if (index === 1) {
    ellipse(ctx,.033,.23,.34,.119,'#ffdf9e',true);
    ellipse(ctx,.144,.064,.196,.215,'#e58c69',true);
    ctx.strokeStyle = '#ffe2a4';
    ctx.lineWidth = .032;
    ctx.beginPath();
    ctx.arc(.161,.079,.098,-.5,Math.PI*1.83);
    ctx.stroke();
    ctx.strokeStyle = line;
    ctx.lineWidth = highContrast ? .030 : .018;
    for (const sign of [-1,1]) {
      ellipse(ctx,.15+sign*.092,-.206,.055,.128,sign<0?'#a8df98':'#6acf9e',true,sign*.83);
    }
    ellipse(ctx,-.14,.081,.205,.173,'#ffb07d',true);
    for (const sign of [-1,1]) {
      const x=-.14+sign*.113;
      ctx.beginPath();
      ctx.moveTo(x,.018);
      ctx.lineTo(x+sign*.022,-.129);
      ctx.stroke();
      ellipse(ctx,x+sign*.022,-.139,.073,.069,'#ffdda1',true);
      ellipse(ctx,x+sign*.022,-.143,.032,.037,line);
      ellipse(ctx,x+sign*.022-.008,-.154,.009,.009,'#fff');
      ellipse(ctx,-.14+sign*.12,.093,.032,.019,'#ed9183');
    }
    ctx.beginPath();
    ctx.moveTo(-.18,.115);
    ctx.quadraticCurveTo(-.14,.145,-.10,.115);
    ctx.stroke();
  } else {
    ctx.strokeStyle='#9280be';
    ctx.lineWidth=.052;
    ctx.beginPath();
    ctx.moveTo(.02,-.03);
    ctx.bezierCurveTo(.20,-.07,.33,-.39,.185,-.37);
    ctx.quadraticCurveTo(.14,-.36,.16,-.30);
    ctx.stroke();
    ctx.strokeStyle=line;
    ctx.lineWidth=highContrast ? .030 : .018;
    path(ctx,'#b6a0e7',[[0,-.14],[.21,-.17,.30,-.07,.44,-.18],[.39,.01,.24,.105,.14,.119],
      [.07,.208,-.08,.21,-.16,.112],[-.29,.066,-.38,-.02,-.44,-.18],[-.30,-.081,-.22,-.17,0,-.14]]);
    ellipse(ctx,0,.038,.18,.114,'#e7d8f3');
    for (const sign of [-1,1]) {
      ellipse(ctx,sign*.083,.025,.028,.034,line);
      ellipse(ctx,sign*.083-.008,.015,.008,.009,'#fff');
      ellipse(ctx,sign*.135,.069,.023,.013,'#eaa4b5');
    }
    for (const [x,y,r] of [[-.035,-.095,.041],[.165,-.291,.039]]) {
      ctx.fillStyle='#ffe896';
      ctx.beginPath();
      for (let i=0; i<10; i++) {
        const a=-Math.PI/2+i*Math.PI/5;
        const length=r*(i%2 ? .46 : 1);
        const px=x+Math.cos(a)*length, py=y+Math.sin(a)*length;
        if (i === 0) ctx.moveTo(px,py); else ctx.lineTo(px,py);
      }
      ctx.closePath();
      ctx.fill();
    }
    ctx.beginPath();
    ctx.moveTo(-.027,.065);
    ctx.quadraticCurveTo(0,.087,.027,.065);
    ctx.stroke();
  }
}

export function drawFriend(ctx, id, {
  x = 0, y = 0, size = 32, pose = 'idle', time = 0, reducedMotion = false,
  highContrast = false, facing
} = {}) {
  const index = SPECIES.indexOf(id);
  if (!ctx || index < 0 || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(size) || size <= 0) return false;
  const row = Object.hasOwn(POSE_ROW, pose) ? POSE_ROW[pose] : 0;
  const tick = Number.isFinite(time) ? Math.max(0,time) : 0;
  const step = Math.floor(tick / FRAME_MS[row]) % PING_PONG.length;
  const phase = reducedMotion ? (row === 2 ? 2 : row === 1 ? 1 : 0) : PING_PONG[step];
  const primary = size >= 96 ? 'portraits' : 'poses';
  const alternative = primary === 'poses' ? 'portraits' : 'poses';
  const primarySheet = sheet(primary);
  const chosen = primarySheet?.ready ? primary : alternative;
  const entry = SHEETS.get(chosen);
  ctx.save();
  ctx.translate(x,y);
  // The snail leads with its head at viewer left. The otter and ray face the camera.
  const mirror = index === 1 ? facing === 'right' || facing === 1 : facing === 'left' || facing === -1;
  if (mirror) ctx.scale(-1,1);
  if (entry?.ready) {
    const hero = chosen === 'portraits';
    if (hero && !reducedMotion && row !== 0) {
      const wave = Math.sin(tick * Math.PI / (2 * FRAME_MS[row]));
      const lift = (index === 2 ? .024 : .014) * size;
      ctx.translate(0, -Math.abs(wave) * lift);
      ctx.rotate(wave * (index === 1 ? .025 : .042));
    }
    const unit = hero ? PORTRAIT : TILE;
    const column = hero ? index : row * 3 + phase;
    const atlasRow = (hero ? row : index) + (highContrast ? 3 : 0);
    ctx.drawImage(entry.image, column*unit, atlasRow*unit, unit, unit, -size/2, -size/2, size, size);
  } else {
    ctx.scale(size,size);
    fallback(ctx, index, phase, highContrast);
  }
  ctx.restore();
  return true;
}
