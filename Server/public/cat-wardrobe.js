// Original kitten costumes. Coordinates share the arena's 60-unit avatar cell.
const TAU = Math.PI * 2;
const cream = '#fff5dd';
const ink = '#493747';

const headScale = { momo: [1, 1], nori: [1.09, .93], bibi: [.96, 1.03], toto: [1.04, .98] };
const coats = {
  cat: { light: '#fffbed', fur: '#ffeac9', shade: '#e7b99b', dark: '#48434b', patch: '#ef9857', cloth: '#91c4ad', trim: '#517e75' },
  tabby: { light: '#ffe9a6', fur: '#ffbf70', shade: '#e28b4e', dark: '#aa6045', patch: '#eea45e', cloth: '#f8c4a8', trim: '#ad695e' },
  tuxedo: { light: '#79728a', fur: '#514d65', shade: '#36394e', dark: '#393749', patch: '#6b6179', cloth: '#80d6cf', trim: '#4b8e96' },
};

function paint(ctx, fill, stroke, width) {
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(); }
}

// Each four-coordinate segment is a quadratic stroke. Short segments are lines.
function path(ctx, start, segments, fill, stroke, width = 1) {
  ctx.beginPath();
  ctx.moveTo(...start);
  for (const segment of segments) {
    if (segment.length === 2) ctx.lineTo(...segment);
    else ctx.quadraticCurveTo(...segment);
  }
  if (fill) ctx.closePath();
  paint(ctx, fill, stroke, width);
}

function oval(ctx, x, y, rx, ry, fill, stroke, width = 1, angle = 0) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, angle, 0, TAU);
  paint(ctx, fill, stroke, width);
}

function fur(ctx, x, y, radius, light, color, shade) {
  const glow = ctx.createRadialGradient(x, y, 1, x, y, radius);
  glow.addColorStop(0, light);
  glow.addColorStop(.65, color);
  glow.addColorStop(1, shade);
  return glow;
}

function tail(ctx, skin, c, stroke, outline) {
  const curl = [[18, 9, 18, -3], [19, -14, 13, -13], [10, -13, 10, -10]];
  path(ctx, [0, 0], curl, null, stroke, 7 + outline * 2);
  path(ctx, [0, 0], curl, null, skin === 'tuxedo' ? c.fur : c.patch, 7);
  path(ctx, [18, -4], [[18.5, -14, 13, -13], [10, -13, 10, -10]], null, skin === 'tuxedo' ? cream : c.dark, 6.9);
  if (skin === 'tabby') {
    path(ctx, [12.5, 3.8], [[14, 2.6, 15.8, 1]], null, c.dark, 4.3);
    path(ctx, [15.7, -10], [[14.8, -11.8, 13, -11.5]], null, cream, 4.8);
  }
}

function flower(ctx, x, y, stroke) {
  ctx.save();
  ctx.translate(x, y);
  oval(ctx, 3, 1.5, 2.1, 4.1, '#73ad96', stroke, .6, -.85);
  oval(ctx, -3, 2, 1.8, 3.5, '#97c6a5', stroke, .6, .9);
  for (let i = 0; i < 5; i++) {
    const a = i * TAU / 5;
    oval(ctx, Math.sin(a) * 2.3, -Math.cos(a) * 2.3, 2, 2.65, i % 2 ? '#ffd0c1' : '#f7a7a6', '#b9717a', .45, a);
  }
  oval(ctx, 0, 0, 1.8, 1.6, '#f8c665', '#ae6755', .6);
  oval(ctx, -.55, -.55, .68, .45, '#fff3bc');
  ctx.restore();
}

function hat(ctx, skin, stroke) {
  if (skin === 'cat') {
    flower(ctx, -13.4, -18.6, stroke);
    return;
  }
  ctx.save();
  ctx.translate(skin === 'tabby' ? -10.8 : 9.5, -20);
  ctx.rotate(skin === 'tabby' ? -.25 : .23);
  if (skin === 'tabby') {
    // Baker's toque: fluted crown, folded band and a toasted little button.
    path(ctx, [-5, 1], [[-10, -.8, -7.7, -4.9], [-6.9, -7, -4.4, -6.6], [-2.4, -11.4, 1.4, -8.2], [5, -10, 6.7, -6.9], [11.2, -4.7, 7, -1.3], [6, 1]], '#fff6dd', stroke, 1);
    path(ctx, [-5.5, -1], [[0, .2, 6.8, -2], [6.3, 1.5], [.4, 3.1, -5, 1.9]], '#ffe5bb', stroke, .8);
    path(ctx, [-2, -6], [[-3, -5, -1.8, -2.6]], null, '#dabd9a', .8);
    path(ctx, [3, -6.3], [[4, -5, 3, -3]], null, '#dabd9a', .8);
  } else {
    // Midnight postman's cap, with a crescent badge on its velvet crown.
    path(ctx, [-7.6, -.4], [[-10.8, -4, -7.4, -6.5], [-.9, -10.4, 6, -7.4], [10, -5.4, 6.2, -.3]], '#75738e', stroke, 1.1);
    path(ctx, [-7.8, -1], [[-.4, .4, 7.2, -1.6], [6.3, .7], [-.2, 4, -6.4, 2.4]], '#a2d6c9', stroke, .8);
    path(ctx, [-6.6, 1], [[0, 1.6, 7.2, -.3], [6, 2.2, 1.3, 2.9], [-4, 3.4, -6.6, 1]], '#55546e', stroke, .7);
    path(ctx, [.5, -7.5], [[-2.6, -5.3, -.1, -3.7], [1.4, -2.7, 3.2, -4.2], [2.6, -1.3, -.7, -2.1], [-4.8, -3.8, -2.4, -6.7], [-1.1, -7.8, .5, -7.5]], '#ffe59d');
  }
  ctx.restore();
}

function identity(ctx, character, side, stroke) {
  if (character === 'nori') {
    // A folded lily pad over the hood makes the frog readable from behind.
    path(ctx, [-6, -18.5], [[-9, -23.8, -5.6, -25.2], [-1.7, -25.5, .6, -22.4], [1.8, -27.1, 5.9, -27.4], [9.1, -25.8, 6.4, -22], [4, -17.9, -6, -18.5]], '#a5c77e', stroke, 1.1);
    path(ctx, [.2, -21.3], [[3, -24.2, 5.3, -25.2]], null, '#6f9361', .85);
  }
  // Features peeking out of the sewn hood identify its wearer in every view.
  for (const sign of [-1, 1]) {
    if (side && sign === side) continue;
    ctx.save();
    ctx.scale(sign, 1);
    if (character === 'momo') {
      path(ctx, [15, -6], [[19, -14, 22, -14], [24, -12, 20.8, -8.3], [25.3, -10.2, 25.1, -7.5], [24.2, -4.4, 19.9, -3.9], [23, -3.2, 21.8, -1.5], [19.5, .8, 15, -.6]], '#efa69d', stroke, .95);
    } else if (character === 'nori') {
      path(ctx, [13, -13], [[16, -21, 23.2, -21.7], [26.1, -14.8, 16, -11]], '#a8c67f', stroke, .95);
      path(ctx, [15.8, -13.6], [[19, -16.2, 20.5, -19.2]], null, '#668459', .8);
    } else if (character === 'bibi') {
      path(ctx, [13, -13], [[21.2, -15, 23.1, -2], [26.8, 12.6, 21, 14], [15.1, 15.6, 14.1, -.3]], '#ffe2d3', stroke, 1.15);
      path(ctx, [17.5, -5], [[21.8, -.5, 21.7, 9.2]], null, '#efa2a0', 2.2);
    } else {
      oval(ctx, 18.1, -11.5, 5.3, 5.2, '#dca266', stroke, 1);
      oval(ctx, 19.2, -11.6, 2.7, 2.8, '#f7c68c');
    }
    ctx.restore();
  }
}

function ears(ctx, skin, c, rear, stroke, outline) {
  for (const sign of [-1, 1]) {
    const color = skin === 'cat' ? sign < 0 ? c.patch : c.dark : c.fur;
    // Three pillow-like corners keep the contrasting ear silhouette at tile size.
    path(ctx, [17.8 * sign, -11], [[21.2 * sign, -31.6, 17.2 * sign, -28.7], [12.9 * sign, -28.8, 6.2 * sign, -18]], color, stroke, outline);
    if (!rear) path(ctx, [16.7 * sign, -15.8], [[18.4 * sign, -26, 16.7 * sign, -25], [12.6 * sign, -22.2, 10.9 * sign, -18.7]], '#efb0b0', '#cb9094', .6);
  }
}

function markings(ctx, skin, c, rear, side) {
  if (skin === 'cat') {
    path(ctx, [-17.3, -13], [[-15, -19.7, -7.5, -20.2], [-2.5, -21, -4.7, -16.7], [-6, -13.7, -9, -14.4], [-12, -12, -13.8, -10.2], [-17.4, -7, -17.3, -13]], c.patch);
    path(ctx, [4.2, -20.3], [[15.8, -21, 18.4, -12.4], [20.5, -5, 14, -4.1], [10.2, -3.8, 8, -8.2], [6, -12, 2.4, -13.7], [-1, -16.6, 4.2, -20.3]], c.dark);
    if (rear) oval(ctx, -6, -2, 5.8, 3.3, c.patch, null, 0, -.3);
  } else if (skin === 'tabby') {
    path(ctx, [-10.2, -18.7], [[-8, -20, -6.2, -20], [-3.6, -15.2], [-1.4, -18.5], [1.2, -18.5], [3.5, -15], [5.4, -20], [8, -19.6, 9.4, -18.4], [5.5, -10.6, 3.5, -10.6], [.1, -14.6], [-3.2, -10.8], [-5, -9.8, -10.2, -18.7]], c.dark);
    for (const sign of [-1, 1]) {
      path(ctx, [sign * 17.6, -9.7], [[sign * 20, -8.6, sign * 18.8, -7], [sign * 16.4, -5.2, sign * 13, -6.4]], c.dark);
      path(ctx, [sign * 18.4, -4.5], [[sign * 20, -3.3, sign * 18.9, -2.1], [sign * 16.7, -1.1, sign * 14.4, -2.1]], c.dark);
    }
  } else if (!rear) {
    ctx.save(); ctx.translate(side * 3.5, 0);
    path(ctx, [0, -16.2], [[.7, -12.2, 3.2, -9.7], [4.7, -6.1, 7.6, -4.2], [10, -1.7, 8.4, 1.3], [4.5, 5.8, -.6, 5.9], [-5.7, 6.5, -8.7, 2.2], [-11.4, -1.1, -7.3, -4.6], [-1.5, -9.7, 0, -16.2]], cream);
    ctx.restore();
  } else {
    path(ctx, [-7, 4], [[0, 7, 7, 4], [4, 7.6], [2.4, 6.8], [0, 9.5], [-2.4, 7.6], [-4, 8.3]], cream);
  }
}

function eye(ctx, x, c, expression) {
  const y = -4.5;
  if (expression === 'hurt') {
    const inward = x < 0 ? 1 : -1;
    path(ctx, [x - 2.6 * inward, y - 1.9], [[x + 1.9 * inward, y], [x - 2.6 * inward, y + 1.8]], null, ink, 1.45);
    return;
  }
  if (expression === 'blink' || expression === 'happy') {
    path(ctx, [x - 3.1, y + .7], [[x, y + (expression === 'happy' ? -3 : 1.7), x + 3.1, y + .6]], null, ink, 1.55);
    return;
  }
  oval(ctx, x, y, 3.9, 4.15, '#fff1d9', null, 0);
  oval(ctx, x, y - .15, 3.2, expression === 'worried' ? 3.8 : 3.55, '#453444');
  oval(ctx, x, y + 1.08, 2.45, 2.03, c === coats.tuxedo ? '#7fbdb4' : '#bd825d');
  oval(ctx, x, y - .6, 1.8, 2.5, '#203f50');
  oval(ctx, x - .92, y - 1.45, 1.23, 1.28, '#fffdf3');
  oval(ctx, x + 1.35, y + .65, .61, .59, '#fff4db');
  if (expression === 'worried') path(ctx, [x - 2.1, y - 4.4], [[x, y - 4.6, x + (x < 0 ? 1.5 : -1.5), y - 5.7]], null, ink, 1);
}

function face(ctx, c, side, expression) {
  const noseX = side * 14;
  for (const sign of side ? [side] : [-1, 1]) {
    const cheek = side ? side * 5 : sign * 14;
    oval(ctx, cheek, -.2, 3.9, 1.85, '#f3acaa');
    oval(ctx, cheek - .7, -.7, 1.75, .48, '#ffd3bd');
    eye(ctx, side ? side * 9.3 : sign * 8.1, c, expression);
    path(ctx, [sign * 16, .3], [[sign * 21.7, -1.4]], null, '#203f50', .8);
    path(ctx, [sign * 16, 1.6], [[sign * 21, 3.1]], null, '#203f50', .75);
  }
  oval(ctx, noseX - 2.1, .7, 3.2, 2.25, cream);
  oval(ctx, noseX + 2.1, .7, 3.2, 2.25, cream);
  path(ctx, [noseX - 1.6, -1.8], [[noseX, -2.6, noseX + 1.6, -1.8], [noseX + 1.3, -.7, noseX, -.05], [noseX - 1.2, -.4, noseX - 1.6, -1.8]], '#ab7074');
  if (expression === 'worried' || expression === 'hurt') oval(ctx, noseX, 2.1, 1.5, 1.9, '#704553');
  else if (expression === 'happy') {
    path(ctx, [noseX - 2.5, 1.1], [[noseX, 2.2, noseX + 2.5, 1.1], [noseX, 6.5, noseX - 2.5, 1.1]], '#d98889', '#805b57', .65);
  } else path(ctx, [noseX - 2.4, .95], [[noseX - 1.4, 2.7, noseX, .75], [noseX + 1.3, 2.8, noseX + 2.5, 1]], null, '#805b57', .75);
}

function drawHood(ctx, skin, c, character, side, rear, expression, stroke, outline) {
  ctx.save(); ctx.scale(...headScale[character]);
  identity(ctx, character, side, stroke);
  ears(ctx, skin, c, rear, stroke, outline);
  const shading = fur(ctx, -5, -17, 30, c.light, c.fur, c.shade);
  if (character === 'toto') {
    path(ctx, [-18.4, -12], [[-18.1, -21.1, -6, -21.3], [8, -22.6, 14.6, -18.9], [19, -16.6, 19.2, -11.2], [20.6, -4, 20.2, 1], [20.2, 7.7, 13.4, 8.5], [-1.4, 10.1, -13.3, 8.7], [-19.8, 7.5, -20.3, 2.3], [-20.5, -4.1, -18.4, -12]], shading, stroke, outline);
  } else path(ctx, [-18.1, -11.6], [[-17, -21.6, -4.7, -21.5], [5, -23, 13, -18.5], [18.5, -16, 19.1, -9.1], [19.1, -5.3, 20.1, -2.4], [21.9, 4.8, 13.7, 7.1], [7.6, 9.7, .1, 9.2], [-10.5, 9.6, -16.4, 5.9], [-22.7, 2.7, -19.4, -4.1], [-18.7, -6.6, -18.1, -11.6]], shading, stroke, outline);
  markings(ctx, skin, c, rear, side);
  if (!rear) face(ctx, c, side, expression);
  hat(ctx, skin, stroke);
  ctx.restore();
}

// Bitmap layers keep the eight-player arena cheap while joints follow the
// continuous walk phase. Oversized shop illustrations use the source vectors.
const layerCache = new Map();
const rasterScale = 3;
const bounds = {
  hood: [-30, -34, 60, 52], jacket: [-15, 1, 30, 25],
  tail: [-8, -22, 34, 36], shoe: [-8, -7, 16, 14], mitten: [-7, -8, 14, 16],
};

function canCache(ctx, posed) {
  if (!posed || !ctx.canvas?.ownerDocument || !ctx.getTransform) return false;
  const { a, b, c, d } = ctx.getTransform();
  return Math.max(Math.hypot(a, b), Math.hypot(c, d)) <= rasterScale;
}

function layer(ctx, raster, part, variant, draw) {
  if (!raster) {
    draw(ctx);
    return;
  }
  const key = part + '/' + variant;
  const [x, y, width, height] = bounds[part];
  let tile = layerCache.get(key);
  if (tile === undefined) {
    tile = ctx.canvas.ownerDocument.createElement('canvas');
    tile.width = width * rasterScale;
    tile.height = height * rasterScale;
    const painter = tile.getContext('2d');
    if (painter) {
      painter.scale(rasterScale, rasterScale);
      painter.translate(-x, -y);
      painter.lineCap = 'round'; painter.lineJoin = 'round';
      draw(painter);
    } else tile = null;
    if (layerCache.size >= 96) layerCache.delete(layerCache.keys().next().value);
    layerCache.set(key, tile);
  }
  if (tile) ctx.drawImage(tile, x, y, width, height);
  else draw(ctx);
}

function expression({ rear, trapped, hit, dying, rescue, blink }) {
  if (rear) return 'idle';
  if (dying || hit > .2) return 'hurt';
  if (trapped) return 'worried';
  if (rescue > .3) return 'happy';
  return blink ? 'blink' : 'idle';
}

function jacket(ctx, skin, c, character, side, rear, stroke, outline) {
  oval(ctx, 0, 13, 11.7, 9.3, c.trim, stroke, outline);
  if (skin === 'cat') {
    path(ctx, [-10.7, 8], [[0, 5.2, 10.7, 8], [12, 12.9], [8.5, 15, 5, 14.4], [2.2, 15.9, -.4, 16], [-4, 16, -6.4, 14.5], [-11, 15.1, -12.4, 12.7]], c.cloth, stroke, .85);
    for (const x of [-8, -3, 2, 7]) path(ctx, [x, 9], [[x + 1, 11.6, x + 2, 13.8]], null, '#c9e2c7', .85);
    path(ctx, [-10.4, 12.2], [[0, 14.8, 10.5, 11.9]], null, '#c9e2c7', .85);
    if (!rear) {
      oval(ctx, side * 3, 16, 2.9, 2.8, '#f6c26c', '#79584b', .9);
      path(ctx, [side * 3 - 1.2, 16.4], [[side * 3, 16, side * 3 + 1.3, 16.3]], null, '#936651', .65);
    }
  } else if (skin === 'tabby') {
    path(ctx, [-8, 7], [[0, 9.2, 7.8, 7], [8.3, 12], [11, 17.4], [6, 21.2, 0, 20.3], [-7.6, 21, -11, 17.8], [-8.2, 12]], '#ffeece', stroke, .85);
    path(ctx, [-10.1, 16.6], [[0, 19.6, 9.9, 16.4]], null, c.cloth, 1.45);
    if (!rear) {
      oval(ctx, side * 2.6, 14, 4.2, 2.6, '#eeb777', '#b88057', .7, -.18);
      for (const x of [-1.6, .6]) path(ctx, [side * 2.6 + x, 12.9], [[side * 2.6 + x + .9, 13.9]], null, '#fff2c4', .7);
    }
  } else {
    path(ctx, [-7.6, 7.8], [[0, 9.3, 7.5, 7.7], [5.2, 14], [0, 18.6], [-5.3, 14]], cream);
    ctx.save(); ctx.translate(rear ? -4 : side * 3, 11.2);
    path(ctx, [-.7, .1], [[-6.6, -4.4, -6.2, .6], [-7.3, 5.4, -.4, 2], [6.3, 5, 6.3, 1.2], [7.4, -3.2, -.7, .1]], c.cloth, stroke, .9);
    oval(ctx, 0, 1.2, 1.45, 1.7, '#b6e9d6', c.trim, .5);
    ctx.restore();
  }
  if (character === 'toto') {
    path(ctx, [-8, 10], [[0, 15.4, 8.8, 16.7]], null, '#876858', 1.5);
    path(ctx, [3.8, 15], [[7.8, 14.1, 11.1, 15.4], [10.8, 19.8], [7.5, 21, 3.6, 19.2]], '#86bdba', stroke, .85);
    path(ctx, [4.4, 15.5], [[7.6, 18.1, 10.6, 15.8]], null, '#598f8d', .75);
  }
}

function mitten(ctx, pad, stroke, outline) {
  oval(ctx, 0, 0, 3.65, 4.85, cream, stroke, outline);
  if (pad) {
    oval(ctx, 0, .5, 1.6, 1.45, '#efa9a5');
    for (const x of [-1.5, 0, 1.5]) oval(ctx, x, x ? -1.25 : -1.85, .48, .64, '#efa9a5');
  }
}

export function drawCatCostume(ctx, skin, character, motion) {
  const { side, rear, stride, trapped, struggle, rescue, highContrast } = motion;
  const c = coats[skin], stroke = highContrast ? '#202538' : ink;
  const outline = highContrast ? 2.7 : 1.3;
  const raster = canCache(ctx, motion.posed);
  const suit = [skin, character, side, rear, stroke].join('/');
  ctx.save();
  if (side > 0) ctx.scale(-1, 1);
  ctx.translate(7, 17);
  ctx.rotate((stride * .11 + struggle * .1) * (side > 0 ? -1 : 1));
  layer(ctx, raster, 'tail', skin + stroke, brush => tail(brush, skin, c, stroke, outline));
  ctx.restore();

  for (const sign of [-1, 1]) {
    const step = sign * stride;
    const x = sign * (side ? 5.6 : 7.3) + side * step * 5.4;
    const y = 21.2 - Math.max(step, 0) * 4.3 - (trapped ? 2 + sign * struggle : 0);
    const shoe = skin === 'cat' && sign < 0 ? '#f5bb82' : cream;
    ctx.save(); ctx.translate(x, y); ctx.scale(sign, 1);
    layer(ctx, raster, 'shoe', shoe + stroke, brush => {
      oval(brush, 0, 0, 5.1, 3.7, shoe, stroke, outline, -.1);
      path(brush, [1.4, 1], [[2.2, 2.2]], null, '#d6ab95', .75);
    });
    ctx.restore();
  }
  layer(ctx, raster, 'jacket', suit, brush => jacket(brush, skin, c, character, side, rear, stroke, outline));
  ctx.save();
  ctx.translate(0, -.5 * Math.abs(stride));
  ctx.rotate(stride * .024 + struggle * .025);
  const mood = expression(motion);
  layer(ctx, raster, 'hood', suit + mood, brush => drawHood(brush, skin, c, character, side, rear, mood, stroke, outline));
  ctx.restore();

  const lift = trapped ? 10 : rescue * 8;
  const pad = trapped || rescue > .3;
  for (const sign of [-1, 1]) {
    const y = 12.6 + sign * (stride * 2.6 + struggle * 1.6) - lift;
    ctx.save();
    ctx.translate(sign * (trapped ? 16.2 : 12) + side * stride, y);
    ctx.rotate(-sign * (.28 + lift * .055));
    layer(ctx, raster, 'mitten', stroke + pad, brush => mitten(brush, pad, stroke, outline));
    ctx.restore();
  }
}
