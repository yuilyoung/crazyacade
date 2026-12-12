import { drawCatCostume } from './cat-wardrobe.js';
import { actorArtUnavailable, characterImage, drawCharacterImage, drawFirstPose } from './character-sprites.js';
import { CHARACTERS, SKINS, ORB_SKINS, ITEM_STYLES } from './cosmetics.js';

// Original Canvas2D vector artwork. All positions are local to a 60px cell;
// translation, team markers and gameplay overlays belong to the arena view.
const TAU = Math.PI * 2;
const INK = '#203f50';
const ids = values => new Set(values.map(value => value.id));
const characters = ids(CHARACTERS), skins = ids(SKINS), orbs = ids(ORB_SKINS), styles = ids(ITEM_STYLES);
const palettes = {
  classic: { main: '#6bbaca', dark: '#367e97', light: '#e7f4da', accent: '#f2bf55' },
  sunset: { main: '#ee886e', dark: '#b85263', light: '#ffe8b3', accent: '#ffd36c' },
  mint: { main: '#83c8a0', dark: '#347c69', light: '#eff5d3', accent: '#f6dc81' },
  astronaut: { main: '#eff4f2', dark: '#50738d', light: '#d5edf3', accent: '#ff9d68' },
  bee: { main: '#f9d66d', dark: '#514748', light: '#fff0bf', accent: '#eeb454' },
  raincoat: { main: '#f1c64e', dark: '#397b96', light: '#fff0aa', accent: '#ec9469' },
};

function shape(ctx, fill, stroke = INK, width = 1.8) {
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(); }
}
function oval(ctx, x, y, rx, ry, fill, stroke = INK, width = 1.8, rotation = 0) {
  ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rotation, 0, TAU); shape(ctx, fill, stroke, width);
}
function box(ctx, x, y, w, h, r, fill, stroke = INK, width = 1.8) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r); ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h); ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r); ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath(); shape(ctx, fill, stroke, width);
}
function poly(ctx, points, fill, stroke = INK, width = 1.8) {
  ctx.beginPath(); points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
  ctx.closePath(); shape(ctx, fill, stroke, width);
}
function line(ctx, points, color = INK, width = 1.8) {
  ctx.beginPath(); points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
}
function star(ctx, x, y, radius, fill, stroke = INK, width = 1.8) {
  const points = Array.from({ length: 10 }, (_, i) => {
    const angle = i * Math.PI / 5 - Math.PI / 2, r = i % 2 ? radius * .48 : radius;
    return [x + Math.cos(angle) * r, y + Math.sin(angle) * r];
  });
  poly(ctx, points, fill, stroke, width);
}
function leaf(ctx, x, y, size, color, rotation = -.5) {
  oval(ctx, x, y, size * .45, size, color, INK, 1.2, rotation);
  line(ctx, [[x - size * .2, y + size * .6], [x + size * .2, y - size * .6]], INK, 1);
}

const species = {
  momo: { fur: '#88dcd0', muzzle: '#d4f3de', iris: '#509e97' },
  nori: { fur: '#abc979', muzzle: '#f2eac5', iris: '#a8844b' },
  bibi: { fur: '#fff0df', muzzle: '#fff7e4', iris: '#ad748f' },
  toto: { fur: '#efb773', muzzle: '#ffdfae', iris: '#986e54' },
};

const classicClothes = {
  momo: palettes.classic,
  nori: { main: '#9ab886', dark: '#65895e', light: '#f2efbe', accent: '#fff0d1' },
  bibi: { main: '#e97785', dark: '#a94f70', light: '#fff0df', accent: '#ffe3d5' },
  toto: { main: '#738fa7', dark: '#46787e', light: '#ffdf9d', accent: '#bd7950' },
};

// The widest point sits at the cheeks. The rounded jaw covers the shoulders
// and leaves a compact body and a readable face at arena scale.
function plushHead(ctx, halfWidth, crown, chin, fur, outline) {
  ctx.beginPath();
  ctx.moveTo(0, crown);
  ctx.quadraticCurveTo(halfWidth * .87, crown, halfWidth, -7);
  ctx.quadraticCurveTo(halfWidth * 1.19, chin, 0, chin);
  ctx.quadraticCurveTo(-halfWidth * 1.19, chin, -halfWidth, -7);
  ctx.quadraticCurveTo(-halfWidth * .87, crown, 0, crown);
  ctx.closePath();
  shape(ctx, fur, INK, outline);
}

function head(ctx, character, outline, rear, side, classic) {
  const { fur, muzzle } = species[character];
  if (character === 'momo') {
    for (const sign of [-1, 1]) {
      for (const [x, y, length, angle] of [[17, -15, 8, .59], [20, -9, 8, 1.36], [18, -3, 6.2, 2.02]]) {
        oval(ctx, sign * x, y, 2.8, length, '#ef929b', INK, outline, sign * angle);
        oval(ctx, sign * x, y, .8, length * .67, '#ffd1be', null, 0, sign * angle);
      }
    }
    oval(ctx, 2, -21, 2.8, 4.2, fur, INK, outline, .5);
    plushHead(ctx, 18, -22, 8, fur, outline);
  } else if (character === 'nori') {
    plushHead(ctx, 19.8, -16, 7.5, fur, outline);
    for (const sign of [-1, 1]) {
      oval(ctx, sign * 9.2, -13.5, 7.3, 7.7, fur, INK, outline);
      if (!rear && (!side || side === sign)) oval(ctx, sign * 8.8, -13.5, 4.8, 5, '#fff8df', null);
    }
    if (classic) {
      oval(ctx, 1, -20, 7, 2.6, '#68926b', INK, 1.2, -.33);
      if (!rear) {
        for (let petal = 0; petal < 5; petal++) {
          const angle = petal * TAU / 5;
          oval(ctx, -5.5 + 1.8 * Math.sin(angle), -22.8 - 1.8 * Math.cos(angle),
            1.35, 1.85, '#fff8df', '#776956', .65, angle);
        }
        oval(ctx, -5.5, -22.8, 1.3, 1.3, '#e9ac44', null);
      }
    }
  } else if (character === 'bibi') {
    for (const [x, y, angle] of [[-7.8, -21.7, -.24], [11.5, -19.2, 1.02]]) {
      oval(ctx, x, y, 4.1, 9.2, fur, INK, outline, angle);
      if (!rear) oval(ctx, x, y, 1.8, 6.1, '#efb0ac', null, 0, angle);
    }
    plushHead(ctx, 17.5, -21, 8, fur, outline);
    if (!rear) {
      oval(ctx, 9, -17, 2.8, 3.4, '#e88287', INK, .8, -.2);
      oval(ctx, 9.7, -20, 2.4, 1.1, '#709b6b', null, 0, -.3);
    }
  } else {
    for (const sign of [-1, 1]) {
      oval(ctx, sign * 13, -16, 5.7, 5.8, fur, INK, outline);
      if (!rear) oval(ctx, sign * 13, -16, 3.3, 3.2, muzzle, null);
    }
    plushHead(ctx, 18.4, -20.5, 8.8, fur, outline);
    if (classic) {
      oval(ctx, -3, -19.8, 8.5, 2.3, '#426a77', INK, 1.2, -.18);
      oval(ctx, -3, -21.6, 7.0, 3.2, '#7895ac', INK, 1.2, -.18);
      if (!rear) star(ctx, -2.8, -21.8, 2.45, '#ffdc85', null);
    }
  }
}

// A standard mascot's neutral head is identical across all 16 walking poses.
// At normal arena precision a bounded tile can be shared by every matching actor.
const neutralHeads = new Map();
const HEAD_X = -34, HEAD_Y = -36, HEAD_WIDTH = 68, HEAD_HEIGHT = 58;
const HEAD_SCALE = 2, HEAD_CACHE_LIMIT = 48;

function drawHeadLayer(ctx, reusable, character, skin, facing, highContrast, paint) {
  if (!reusable || !ctx.canvas?.ownerDocument || !ctx.getTransform || ctx.globalAlpha !== 1) {
    paint(ctx);
    return;
  }
  const { a, b, c, d } = ctx.getTransform();
  if (Math.max(Math.hypot(a, b), Math.hypot(c, d)) > HEAD_SCALE) {
    paint(ctx);
    return;
  }
  const key = character + '/' + skin + '/' + facing + '/' + highContrast;
  let tile = neutralHeads.get(key);
  if (tile === undefined) {
    tile = ctx.canvas.ownerDocument.createElement('canvas');
    tile.width = HEAD_WIDTH * HEAD_SCALE;
    tile.height = HEAD_HEIGHT * HEAD_SCALE;
    const brush = tile.getContext('2d');
    if (brush) {
      brush.scale(HEAD_SCALE, HEAD_SCALE);
      brush.translate(-HEAD_X, -HEAD_Y);
      brush.lineCap = 'round';
      brush.lineJoin = 'round';
      paint(brush);
    } else {
      // A memory-limited browser can decline a new drawing surface.
      // Remember this variant so the next frame can use the existing context.
      tile = null;
    }
    if (neutralHeads.size >= HEAD_CACHE_LIMIT) neutralHeads.delete(neutralHeads.keys().next().value);
    neutralHeads.set(key, tile);
  }
  if (tile) ctx.drawImage(tile, HEAD_X, HEAD_Y, HEAD_WIDTH, HEAD_HEIGHT);
  else paint(ctx);
}

const unit = value => Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
const active = value => Number.isFinite(value);

/** Local body motion only; the caller owns position, alpha and gameplay indicators.
 * Omitted pose keeps previews and exported result cards in their static front view. */
export function drawAvatar(ctx, player = {}, { time = 0, reducedMotion = false, highContrast = false, graphicsStyle = '3d', pose } = {}) {
  const character = characters.has(player.characterId) ? player.characterId : 'momo';
  const skin = skins.has(player.skinId) ? player.skinId : 'classic';
  const p = skin === 'classic' ? classicClothes[character] : palettes[skin];
  const outline = highContrast ? 2.7 : 1.8;
  const catCostume = skin === 'cat' || skin === 'tabby' || skin === 'tuxedo';
  const facing = pose?.facing || 'down', rear = facing === 'up';
  const side = facing === 'left' ? -1 : facing === 'right' ? 1 : 0;
  const animate = !!pose && !reducedMotion;
  const trapped = !!pose?.bubble;
  const wantsModel = graphicsStyle === '3d' && !highContrast && typeof Image !== 'undefined';
  const model = wantsModel && characterImage(character, pose, skin);
  // A failed animation may still have its actual 3D idle sheet. Only fall
  // back to the accessible battle artwork after both sources have failed.
  const useModel = wantsModel && (model || !pose || !actorArtUnavailable(character, skin));
  // The timeline advances 2π per tile. Alternate the planted foot each tile.
  const stride = animate && !trapped && pose.moving && Number.isFinite(pose.walkPhase) ? Math.sin(pose.walkPhase / 2) * unit(pose.walkWeight) : 0;
  const hit = animate && active(pose.hit) ? 1 - unit(pose.hit) : 0;
  const rescue = animate && active(pose.rescue) ? 1 - unit(pose.rescue) : 0;
  const spawn = animate && active(pose.spawn) ? 1 - unit(pose.spawn) : 0;
  const dying = active(pose?.death);
  const death = animate && dying ? unit(pose.death) : 0;
  const deathSquash = animate && dying ? .05 + death * .15 : 0;
  const capture = animate && active(pose.capture) ? Math.sin(unit(pose.capture) * Math.PI) : 0;
  const struggle = animate && trapped ? Math.sin(time / 250) : 0;
  const handLift = trapped ? 12 + capture * 3 : rescue * 16;
  ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (!dying) oval(ctx, 0, 24, 20, 4, '#24475525', null);
  // Anchor deformation at the feet; it never moves the authoritative cell.
  ctx.translate(0, 23 + death * 5);
  ctx.scale((side && !useModel ? .85 : 1) + capture * .09, (trapped ? .91 : 1) - capture * .12 - hit * .07 - spawn * .25 - deathSquash + rescue * .05);
  ctx.translate(0, -23);

  if (useModel) {
    if (model) drawCharacterImage(ctx, model, character, pose, time, reducedMotion, skin);
    else {
      const status = drawFirstPose(ctx, character, pose, skin);
      if (status !== 'drawn') {
        // A grounded, labelled token keeps the occupied cell identifiable even
        // when both image requests fail. It is deliberately distinct from a skin.
        box(ctx, -17, -16, 34, 37, 10, '#e0f1f1', INK, 1.8);
        ctx.fillStyle = INK; ctx.textAlign = 'center'; ctx.font = 'bold 11px system-ui';
        ctx.fillText(CHARACTERS.find(entry => entry.id === character).label, 0, 0);
        ctx.font = 'bold 9px system-ui';
        ctx.fillText(status === 'unavailable' ? '!' : '···', 0, 13);
      }
    }
    if (player.pin) star(ctx, 19, -13, 5.5, '#ffe897', INK, 1.4);
    ctx.restore();
    return;
  }

  if (catCostume) {
    const blinkOffset = { momo: 0, nori: 780, bibi: 1380, toto: 2140 }[character];
    const blink = animate && (time + blinkOffset) % 3600 >= 3485;
    drawCatCostume(ctx, skin, character, { side, rear, stride, trapped, struggle, hit, rescue, dying, highContrast, blink, posed: !!pose });
    if (player.pin) star(ctx, 19, -13, 5.5, '#ffe897', INK, 1.4);
    ctx.restore();
    return;
  }

  // Accessories extend the silhouette, while each creature keeps its own head.
  if (skin === 'astronaut') {
    box(ctx, -24, -3, 12, 23, 5, p.dark, INK, outline);
    box(ctx, 12, -3, 12, 23, 5, p.dark, INK, outline);
    line(ctx, [[-20, 2], [-25, 8], [-20, 14]], p.accent, 3);
  } else if (skin === 'bee') {
    oval(ctx, -20, 2, 7, 13, '#e1f8f3', INK, outline, -.5);
    oval(ctx, 20, 2, 7, 13, '#e1f8f3', INK, outline, .5);
    line(ctx, [[-22, -4], [-17, 7]], '#8bbac7', 1);
    line(ctx, [[22, -4], [17, 7]], '#8bbac7', 1);
  } else if (skin === 'raincoat') {
    poly(ctx, [[-12, -5], [12, -5], [25, 19], [13, 23], [-13, 23], [-25, 19]], p.main, INK, outline);
  }

  // Feet and hands stay legible against every arena floor.
  for (const sign of [-1, 1]) {
    const swing = -sign * stride;
    const stance = (sign < 0 ? -16 : 3) - Math.abs(side) * sign * 4;
    const footX = stance + side * 2 + side * swing * 7 - (trapped ? sign * 3 : 0);
    const lift = Math.max(0, swing) * (side ? 2.5 : 4) + (trapped ? 3 + struggle * sign * 2 : 0);
    const footY = (rear ? 16 : 17) - lift;
    box(ctx, footX, footY, rear ? 12 : 13, rear ? 7 : 8, 4, p.dark, INK, outline);
    if (skin === 'raincoat') box(ctx, footX + 1, footY - 4, 11, 10, 2, p.dark, INK, outline);
  }
  const armSwing = stride * 3.5 + struggle * 2.5;
  oval(ctx, -17 - rescue * 2 - side * stride * 3, 8 - handLift - armSwing, 4.5, 6, p.main, INK, outline, .3 + stride * .35 + handLift * .035);
  oval(ctx, 17 + rescue * 2 + side * stride * 3, 8 - handLift + armSwing, 4.5, 6, p.main, INK, outline, -.3 + stride * .35 - handLift * .035);
  box(ctx, -14, 1, 28, 21, character === 'toto' ? 5 : 10, p.main, INK, outline);

  if (rear) {
    // Back seams replace front pockets and buttons, with the same outfit colors.
    line(ctx, [[0, 3], [0, 18]], p.dark, highContrast ? 2.2 : 1.4);
    if (skin === 'astronaut' || skin === 'mint') box(ctx, -9, 4, 18, 15, 4, p.dark, INK, outline);
    else if (skin === 'bee') {
      line(ctx, [[-11, 8], [11, 8]], p.dark, 4.5);
      line(ctx, [[-10, 16], [10, 16]], p.dark, 4.5);
    } else line(ctx, [[-9, 5], [0, 9], [9, 5]], p.accent, 2.5);
  } else if (skin === 'sunset') {
    poly(ctx, [[0, -1], [21, 13], [10, 21], [0, 18], [-10, 21], [-21, 13]], p.main, INK, outline);
    line(ctx, [[-13, 10], [0, 16], [13, 10]], p.light, 3.8);
    line(ctx, [[-8, 5], [0, 9], [8, 5]], p.dark, 2.5);
    oval(ctx, 0, 15, 3, 2.5, p.accent, INK, 1);
  } else if (skin === 'mint') {
    box(ctx, -10, 2, 20, 18, 3, p.light, INK, 1.3);
    line(ctx, [[-7, 2], [-9, -2]], p.dark, 2);
    line(ctx, [[7, 2], [9, -2]], p.dark, 2);
    box(ctx, -6, 11, 12, 6, 2, p.main, INK, 1);
    leaf(ctx, 0, 7, 3.3, p.dark);
  } else if (skin === 'astronaut') {
    box(ctx, -9, 6, 18, 10, 2, p.dark, INK, 1.2);
    oval(ctx, -4, 10, 2, 2, p.accent, null);
    line(ctx, [[1, 9], [5, 9]], p.light, 1.5);
    line(ctx, [[1, 13], [5, 13]], p.light, 1.5);
    box(ctx, -13, 18, 26, 4, 1, p.dark, null);
  } else if (skin === 'bee') {
    line(ctx, [[-11, 8], [11, 8]], p.dark, 4.5);
    line(ctx, [[-10, 16], [10, 16]], p.dark, 4.5);
  } else if (skin === 'raincoat') {
    line(ctx, [[0, 1], [0, 21]], p.dark, 1.5);
    [8, 14, 20].forEach(y => oval(ctx, 3, y, 1, 1, p.dark, null));
    box(ctx, -11, 11, 6, 5, 1, p.light, INK, 1);
    box(ctx, 6, 11, 6, 5, 1, p.light, INK, 1);
  } else if (character === 'momo') {
    poly(ctx, [[-11, 2], [11, 2], [6, 10], [0, 8], [-6, 10]], '#fff0d1', INK, 1.2);
    poly(ctx, [[-2, 9], [2, 8], [4, 16], [0, 14]], '#ed9198', INK, 1);
  } else if (character === 'nori') {
    box(ctx, -8, 4, 16, 16, 5, p.accent, INK, 1.2);
    box(ctx, -5, 13, 10, 4, 1, p.dark, INK, 1);
  } else if (character === 'bibi') {
    poly(ctx, [[-9, 4], [9, 4], [15, 20], [-15, 20]], p.main, INK, 1.4);
    oval(ctx, 0, 7, 7, 4, p.accent, INK, 1);
    for (const [x, y] of [[-6, 15], [0, 17], [6, 14]]) oval(ctx, x, y, .6, 1.1, p.accent, null);
  } else {
    line(ctx, [[-10, 5], [10, 15]], p.accent, 2.8);
    ctx.save();
    ctx.translate(11, 13);
    ctx.rotate(-.14 + stride * .18);
    box(ctx, -4.5, 0, 11.5, 8, 1.7, '#fff0d1', INK, 1.3);
    line(ctx, [[-4, 1], [1.25, 4.5], [6.5, 1]], p.accent, 1);
    oval(ctx, 1.25, 4.5, 1.2, 1.1, '#de8378', null);
    ctx.restore();
  }

  // Feet, hands and equipment animate independently of this head artwork.
  const neutralFace = !trapped && !dying && hit <= .2 && rescue <= .35;
  drawHeadLayer(ctx, pose && neutralFace, character, skin, facing, highContrast, brush => {
    paintCostumedHead(brush, { character, skin, p, outline, rear, side, trapped, hit, rescue, dying });
  });

  if (player.pin) star(ctx, 19, -13, 5.5, '#ffe897', INK, 1.4);
  ctx.restore();
}

function paintCostumedHead(ctx, { character, skin, p, outline, rear, side, trapped, hit, rescue, dying }) {
  if (skin === 'raincoat') {
    // A hood follows the head contour instead of hiding ears and cap geometry.
    oval(ctx, 0, -8, character === 'nori' ? 24 : 21, 20, p.main, INK, outline);
  }
  head(ctx, character, outline, rear, side, skin === 'classic');

  if (skin === 'sunset') {
    oval(ctx, 0, -16, character === 'nori' ? 25 : 19, 3.7, p.accent, INK, 1.4);
    box(ctx, -9, -22, 18, 6, 3, p.main, INK, 1.3);
    line(ctx, [[-6, -19], [6, -19]], p.dark, 1.5);
  } else if (skin === 'mint') {
    leaf(ctx, 7, -23, 6, p.main, .6);
    leaf(ctx, -1, -25, 5, p.dark, -.8);
    // A real watering can with handle and spout, carried beside the apron.
    oval(ctx, 20, 10, 5, 5, null, p.dark, 2);
    box(ctx, 13, 9, 10, 10, 2, p.main, INK, 1.3);
    poly(ctx, [[23, 12], [28, 9], [28, 13], [23, 16]], p.main, INK, 1.2);
  } else if (skin === 'bee') {
    line(ctx, [[-8, -19], [-14, -27]], p.dark, 2);
    line(ctx, [[8, -19], [14, -27]], p.dark, 2);
    oval(ctx, -14, -27, 2.8, 2.8, p.main, INK, 1.2);
    oval(ctx, 14, -27, 2.8, 2.8, p.main, INK, 1.2);
  } else if (skin === 'raincoat') {
    poly(ctx, [[-17, -9], [-6, -13], [6, -13], [17, -9], [11, -5], [-11, -5]], p.main, INK, 1.3);
    line(ctx, [[-12, -3], [-12, 3]], p.dark, 1);
    line(ctx, [[12, -3], [12, 3]], p.dark, 1);
  }

  // The side muzzle and single visible eye read as a profile, while the rear
  // keeps the creature's silhouette without drawing a face through its head.
  if (!rear) {
    const faceX = side * 8, frog = character === 'nori', bear = character === 'toto';
    const { muzzle, iris } = species[character];
    if (bear) {
      for (const sign of [-1, 1]) oval(ctx, faceX + sign * 2.5, .3, 4.2, 3.5, muzzle, null);
      oval(ctx, faceX, -2, 2.4, 1.6, INK, null);
    } else {
      oval(ctx, faceX, frog ? .1 : .2, side ? 8 : frog ? 14 : 11.8, frog ? 5.4 : 5.2, muzzle, null);
      if (character === 'bibi') oval(ctx, faceX, -1.8, 1.45, 1, '#b36b7b', null);
    }
    const eyeY = frog ? -12.8 : -6.4, apart = frog ? 9 : 7.5;
    const relaxed = frog && !trapped;
    for (const eyeX of side ? [side * (frog ? 9.2 : 11)] : [-apart, apart]) {
      if (dying || hit > .2 || rescue > .35) {
        ctx.beginPath();
        ctx.moveTo(eyeX - 2.7, eyeY + .7);
        ctx.quadraticCurveTo(eyeX, eyeY - (rescue > .35 ? 4.3 : 2), eyeX + 2.7, eyeY + .7);
        shape(ctx, null, INK, 1.85);
      } else {
        if (trapped) {
          const inward = eyeX < 0 ? 1 : -1;
          line(ctx, [[eyeX - inward * 2, eyeY - 4.8], [eyeX + inward * 2.3, eyeY - 6.6]], INK, 1.5);
        }
        const eyeHeight = relaxed ? 2.9 : trapped ? 4.5 : 3.9;
        oval(ctx, eyeX, eyeY, side ? 2.8 : 3.35, eyeHeight, iris, INK, 1.3);
        oval(ctx, eyeX, eyeY - .45, 1.8, eyeHeight * .72, INK, null);
        oval(ctx, eyeX - .9, eyeY - 1.65, 1.14, 1.17, '#fff8ed', null);
      }
    }
    for (const cheekX of side ? [side * 4] : [-13, 13]) {
      oval(ctx, cheekX, -.5, 3.65, 1.85, '#ec9a9a', null, 0, Math.sign(cheekX) * -.14);
    }
    if (trapped || hit > .2) oval(ctx, faceX, 2.2, 1.7, 2.2, '#583f4c', null);
    else if (rescue > .35) {
      const width = 3.9;
      ctx.beginPath();
      ctx.moveTo(faceX - width, 1);
      ctx.quadraticCurveTo(faceX, 2, faceX + width, 1);
      ctx.quadraticCurveTo(faceX, 8.4, faceX - width, 1);
      ctx.closePath();
      shape(ctx, '#ae6270', INK, 1.15);
    } else if (dying) line(ctx, [[faceX - 1.5, 2], [faceX + 1.5, 2]], INK, 1.4);
    else if (character === 'bibi') {
      oval(ctx, faceX, 2.6, 2.3, 1.9, '#85465a', INK, 1);
      box(ctx, faceX - 1.1, .9, 1.8, 1.4, .35, '#fff8ed', null);
    } else {
      const width = frog ? 6 : 3.2;
      ctx.beginPath();
      ctx.moveTo(faceX - width, .9);
      if (bear) {
        ctx.quadraticCurveTo(faceX - width * .5, 3.8, faceX, 1.1);
        ctx.quadraticCurveTo(faceX + width * .5, 3.8, faceX + width, .9);
      } else {
        ctx.quadraticCurveTo(faceX + 1, 5.2, faceX + width, -.2);
      }
      shape(ctx, null, INK, 1.55);
    }
  }

  if (skin === 'astronaut') {
    // Transparent visor overlays the intact, recognizable creature silhouette.
    oval(ctx, 0, -7, character === 'nori' ? 26 : 23, 23, '#b1e8f21c', p.dark, outline + .6);
    ctx.beginPath(); ctx.ellipse(0, -7, character === 'nori' ? 22 : 19, 19, 0, 3.7, 4.6);
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3; ctx.stroke();
    box(ctx, -15, 9, 30, 5, 2, p.dark, INK, 1.2);
  }
}

// Snapshot ticks only: this gauge does not predict a detonation time. A chain
// explosion can still consume the orb before its twenty-tick fuse runs out.
function drawFuseGauge(ctx, fuse, highContrast) {
  if (!Number.isFinite(fuse)) return;
  const remaining = Math.max(0, Math.min(20, fuse));
  ctx.save(); ctx.lineCap = 'butt';
  // The pale backing keeps the fixed track legible on every arena floor.
  oval(ctx, 0, 0, 24, 24, null, '#fff7e4', 4);
  oval(ctx, 0, 0, 24, 24, null, INK, highContrast ? 1.5 : 1);
  if (remaining > 0) {
    ctx.beginPath(); ctx.ellipse(0, 0, 24, 24, 0, -Math.PI / 2, -Math.PI / 2 + TAU * remaining / 20);
    ctx.strokeStyle = INK; ctx.lineWidth = highContrast ? 3.2 : 2.8; ctx.stroke();
  }
  // Long remaining ticks and short spent ticks communicate without color.
  ctx.lineCap = 'round';
  for (let i = 0; i < 20; i++) {
    const angle = -Math.PI / 2 + (i + .5) * TAU / 20;
    const inner = i < remaining ? 22 : 24.3;
    line(ctx, [[Math.cos(angle) * inner, Math.sin(angle) * inner], [Math.cos(angle) * 25, Math.sin(angle) * 25]], INK, highContrast ? 1.6 : 1.2);
  }
  ctx.restore();
}

// The arrow and count describe the planted orb's authoritative reach. Keeping
// this badge outside body motion makes the number readable during placement.
function drawRangeBadge(ctx, range, highContrast) {
  if (range === null) return;
  ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  box(ctx, -13, 5, 26, 14, 5, '#fff7e4', INK, highContrast ? 1.8 : 1.3);
  line(ctx, [[-10, 12], [-2, 12]], INK, 1.4);
  line(ctx, [[-7, 9], [-10, 12], [-7, 15]], INK, 1.4);
  line(ctx, [[-5, 9], [-2, 12], [-5, 15]], INK, 1.4);
  ctx.font = 'bold 11px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = INK; ctx.fillText(String(range), 6, 12);
  ctx.restore();
}

/** Skins share a bounded range-based body scale and the same fixed fuse cap. */
export function drawOrb(ctx, orb = {}, { time = 0, reducedMotion = false, highContrast = false, ageMs = 160 } = {}) {
  const skin = orbs.has(orb.orbSkinId) ? orb.orbSkinId : 'bubble';
  const range = Number.isSafeInteger(orb.range) && orb.range > 0 ? orb.range : null;
  // Growth is a power cue, not a blast-area preview. Unknown preview values
  // keep legacy size; even the strongest orb body stays inside its 60px cell.
  const size = 1 + Math.min(4, Math.max(0, (range ?? 3) - 3)) * .02;
  const pulse = reducedMotion || !Number.isFinite(time) ? 0 : Math.sin(time / 170) * .6;
  const urgency = Number.isFinite(orb.fuse) ? unit((12 - orb.fuse) / 12) : 0;
  const wobble = reducedMotion || !Number.isFinite(time) ? 0 : Math.sin(time / (95 - urgency * 40)) * urgency * .045;
  const place = reducedMotion || !Number.isFinite(ageMs) ? 1 : unit(ageMs / 160);
  const spring = place < 1 ? Math.cos(place * Math.PI * 2) * (1 - place) * .16 : 0;
  const outline = highContrast ? 2.8 : 1.8;
  ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  oval(ctx, 0, 19, 20, 5, '#24475525', null);
  ctx.translate(0, pulse);
  ctx.translate(0, 19); ctx.rotate(wobble); ctx.scale(1 + spring * .45, 1 - spring); ctx.translate(0, -19);
  ctx.save();
  // Grow from the upper body so the valve has room for placement stretch.
  if (size !== 1) { ctx.translate(0, -18); ctx.scale(size, size); ctx.translate(0, 18); }
  if (skin === 'star') {
    star(ctx, 0, 1, 22, '#b4e9f0', INK, outline);
    star(ctx, 0, 1, 14, '#fff0a8', '#689aa5', 1.2);
    oval(ctx, -4, -3, 2, 3, '#ffffff', null, 1, .5);
  } else if (skin === 'duck') {
    oval(ctx, 0, 6, 18, 13, '#ffe3a0', INK, outline);
    oval(ctx, -4, -6, 12, 12, '#ffe9ac', INK, outline);
    poly(ctx, [[5, -8], [20, -4], [18, 1], [5, 1]], '#f3a263', INK, outline);
    oval(ctx, -1, -9, 1.8, 2.2, INK, null);
    oval(ctx, -2, 9, 9, 5, '#f5c96f', '#ad8047', 1.2, -.2);
    line(ctx, [[-17, 8], [-23, 2], [-19, 13]], INK, outline);
    oval(ctx, -9, -12, 3, 2, '#ffffffaa', null);
  } else if (skin === 'lantern') {
    box(ctx, -10, -19, 20, 16, 7, null, INK, outline);
    box(ctx, -7, -16, 14, 10, 5, null, '#78a89f', 1);
    box(ctx, -13, -9, 26, 26, 7, '#469395', INK, outline);
    box(ctx, -9, -6, 18, 19, 5, '#fae4a1', INK, 1.4);
    oval(ctx, 0, 4, 6.2, 6.5, '#ffcd69', null);
    poly(ctx, [[0, -3], [2, 2], [6, 4], [2, 6], [0, 10], [-2, 6], [-6, 4], [-2, 2]], '#fffce0', null);
    box(ctx, -16, -12, 32, 5, 2, '#78b8ad', INK, outline);
    box(ctx, -15, 15, 30, 5, 2, '#4f8a82', INK, outline);
    line(ctx, [[-13, -9], [-5, -9]], '#d6e8bf', 1.5);
  } else if (skin === 'nautilus') {
    poly(ctx, [[4, 7], [17, 3], [22, 7], [18, 17], [5, 19]], '#ffc2a0', INK, outline);
    oval(ctx, -3, 1, 16.5, 18, '#f39e87', INK, outline, -.34);
    for (const [x, y, cx, cy, ex, ey] of [[-15,-9,-12,-9,-10,-6], [-7,-14,-5,-11,-5,-8], [3,-14,1,-10,0,-8], [10,-8,6,-7,4,-5]]) {
      ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(cx, cy, ex, ey); shape(ctx, null, '#b96463', 1.4);
    }
    ctx.beginPath(); ctx.moveTo(8, 12); ctx.quadraticCurveTo(-5, 23, -14, 8);
    ctx.quadraticCurveTo(-18, -4, -7, -6); ctx.quadraticCurveTo(4, -9, 6, 2);
    ctx.quadraticCurveTo(8, 11, 0, 11); ctx.quadraticCurveTo(-8, 10, -6, 4);
    ctx.quadraticCurveTo(-4, 0, -1, 4); shape(ctx, null, '#854e54', 2);
    oval(ctx, 17, 10, 2, 5, '#a65c65', null, 1, .33);
    oval(ctx, -10, -9, 3.5, 1.4, '#ffe9c9', null, 1, -.6);
  } else if (skin === 'saturn') {
    box(ctx, -2.5, -19, 5, 7, 1, '#7b8dac', INK, 1);
    oval(ctx, 0, 2, 21.5, 6.8, '#f1bf7c', INK, outline, -.36);
    oval(ctx, 0, 1, 14.8, 15.5, '#a192d3', INK, outline);
    ctx.beginPath(); ctx.moveTo(-13, -6); ctx.quadraticCurveTo(-4, -3, 9, -11);
    shape(ctx, null, '#d7c6ed', 2.5);
    ctx.beginPath(); ctx.moveTo(-11, 10); ctx.quadraticCurveTo(2, 14, 14, 3);
    shape(ctx, null, '#716ba2', 1.7);
    ctx.beginPath(); ctx.moveTo(-21, 9); ctx.quadraticCurveTo(-12, 19, 18, 0);
    ctx.quadraticCurveTo(23, -4, 19, -6); ctx.quadraticCurveTo(5, 6, -18, 9);
    ctx.closePath(); shape(ctx, '#ffdea1', INK, 1.3);
    oval(ctx, -6, -8, 3.6, 1.6, '#eee5fa', null, 1, -.45);
  } else if (skin === 'moon-jelly') {
    const sway = reducedMotion || !Number.isFinite(time) ? 0 : Math.sin(time / 360) * 1.7;
    for (const [x, tip, color] of [[-12, 13, '#e8c3ed'], [-5, 16, '#adcde9'], [5, 15, '#ffd8b2'], [12, 12, '#baebe4']]) {
      const bend = x < 0 ? -2 : 2;
      ctx.beginPath(); ctx.moveTo(x, 2);
      ctx.quadraticCurveTo(x + bend * 2, 8, x + bend + sway, 11);
      ctx.quadraticCurveTo(x - bend + sway, tip - 1, x - bend + sway, tip);
      shape(ctx, null, INK, highContrast ? 5 : 4);
      shape(ctx, null, color, highContrast ? 2.5 : 2.3);
      oval(ctx, x - bend + sway, tip, 2.1, 2.5, color, INK, 1);
    }
    // The scalloped rim and crescent remain legible in a single board cell.
    ctx.beginPath(); ctx.moveTo(-19, 3);
    ctx.quadraticCurveTo(-19, -17, -2, -18);
    ctx.quadraticCurveTo(17, -20, 20, 2);
    ctx.quadraticCurveTo(20, 8, 14, 5);
    ctx.quadraticCurveTo(10, 11, 5, 6);
    ctx.quadraticCurveTo(0, 11, -5, 6);
    ctx.quadraticCurveTo(-10, 10, -13, 5);
    ctx.quadraticCurveTo(-19, 8, -19, 3);
    ctx.closePath(); shape(ctx, '#928bd6', INK, outline);
    ctx.beginPath(); ctx.moveTo(-16, 1);
    ctx.quadraticCurveTo(-14, -15, -1, -15);
    ctx.quadraticCurveTo(12, -16, 16, -1);
    ctx.quadraticCurveTo(3, -5, -16, 1); ctx.closePath();
    shape(ctx, highContrast ? '#dedaff' : '#c7bded', null);
    ctx.beginPath(); ctx.moveTo(-1, -13);
    ctx.quadraticCurveTo(-5, -5, 3, -5);
    ctx.quadraticCurveTo(5, -5, 7, -7);
    ctx.quadraticCurveTo(5, 1, -2, -1);
    ctx.quadraticCurveTo(-11, -5, -1, -13);
    ctx.closePath(); shape(ctx, '#ffedac', highContrast ? INK : '#967198', highContrast ? 1.6 : .9);
    oval(ctx, -10.5, -.6, 1.3, 1.8, INK, null);
    oval(ctx, 10, -.8, 1.3, 1.8, INK, null);
    oval(ctx, -14, 1.7, 2.1, 1.3, '#f7bccc', null);
    oval(ctx, 13.5, 1.5, 2.1, 1.3, '#f7bccc', null);
    oval(ctx, -10, -10, 3.3, 1.4, '#f5f3ff', null, 0, -.8);
  } else if (skin === 'camera') {
    box(ctx, -2.5, -19, 5, 8, 1, '#89999b', INK, 1);
    box(ctx, -18, -12, 9, 5, 1.5, '#fbba88', INK, 1.5);
    box(ctx, -8, -14, 17, 7, 2, '#e8dfc4', INK, outline);
    box(ctx, -20, -10, 40, 28, 4, '#80beb6', INK, outline);
    box(ctx, -19, -9, 38, 8, 3, '#fcf0cb', INK, 1.3);
    box(ctx, -16, -7, 7, 3, 1, '#84798b', null);
    box(ctx, 11, -7, 5, 3.2, 1, '#f8bd73', '#725d57', .8);
    oval(ctx, 1, 5, 10, 10, '#e2ded0', INK, outline);
    oval(ctx, 1, 5, 7, 7, '#37737a', INK, 1.4);
    oval(ctx, 2, 6, 3, 3.4, '#234958', null);
    oval(ctx, -1.5, 2, 2.2, 1.3, '#d7ffff', null, 1, -.5);
    line(ctx, [[-16, 11], [-11, 11]], '#458184', 1.5);
  } else {
    const gradient = ctx.createRadialGradient(-7, -8, 1, 0, 0, 20);
    gradient.addColorStop(0, '#f3ffff'); gradient.addColorStop(.4, '#a4ebf2'); gradient.addColorStop(1, '#4ebbd4');
    oval(ctx, 0, 1, 19, 19, gradient, highContrast ? INK : '#26768e', outline);
    oval(ctx, -7, -8, 4, 6, '#ffffffb0', null, 1, .5);
    line(ctx, [[6, 12], [11, 8]], '#d7fbff', 2);
  }
  // The same mint valve identifies every variant as a placed water orb.
  box(ctx, -4, -23, 8, 7, 2, '#7ee1c6', INK, outline);
  line(ctx, [[-1, -21], [1, -21]], '#ffffff', 1.3);
  ctx.restore();
  if (Number.isFinite(orb.fuse) && orb.fuse <= 8) {
    line(ctx, [[-24, -13], [-27, -17]], INK, outline);
    line(ctx, [[24, -13], [27, -17]], INK, outline);
  }
  ctx.restore();
  drawRangeBadge(ctx, range, highContrast);
  // Gauge is anchored to the cell, outside placement squash and fuse wobble.
  drawFuseGauge(ctx, orb.fuse, highContrast);
}

const pickupColors = { orb: '#80d6c3', wave: '#f3cd6f', dash: '#9abcf1', speed: '#9abcf1', pin: '#efaec5', dart: '#f0bb87', needle: '#bda9d6' };

function pickupSymbol(ctx, type, ink) {
  // Deliberately identical geometric symbols across themes; no font fallback.
  if (type === 'orb') {
    line(ctx, [[-6, 0], [6, 0]], ink, 3);
    line(ctx, [[0, -6], [0, 6]], ink, 3);
  } else if (type === 'wave') {
    line(ctx, [[-9, 0], [9, 0]], ink, 2.5);
    line(ctx, [[-5, -4], [-9, 0], [-5, 4]], ink, 2.5);
    line(ctx, [[5, -4], [9, 0], [5, 4]], ink, 2.5);
  } else if (type === 'dash' || type === 'speed') {
    line(ctx, [[-8, -6], [-2, 0], [-8, 6]], ink, 2.7);
    line(ctx, [[1, -6], [7, 0], [1, 6]], ink, 2.7);
  } else if (type === 'pin') {
    poly(ctx, [[0, -9], [2.5, -2.5], [8, 0], [2.5, 2.5], [0, 9], [-2.5, 2.5], [-8, 0], [-2.5, -2.5]], null, ink, 2);
  } else if (type === 'needle') {
    poly(ctx, [[-8, 8], [2, -6], [5, -3]], '#f3f5f8', ink, 1.4);
    oval(ctx, 5, -5, 2.6, 1.8, '#ffffff', ink, 1.5, -.65);
    line(ctx, [[5, -5], [8, -7], [10, -5]], '#775b8e', 1.6);
  } else if (type === 'dart') {
    line(ctx, [[-7, 7], [7, -7], [0, -7]], ink, 2.7);
    line(ctx, [[7, -7], [7, 0]], ink, 2.7);
    line(ctx, [[-7, 3], [-3, 7]], ink, 2);
  } else {
    // Unknown server item: an explicit question mark, never a misleading buff.
    ctx.font = 'bold 18px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = ink; ctx.fillText('?', 0, 1);
  }
}

/** Classic field art shares the inventory illustration. Themed and high-contrast pickups use their geometric symbols. */
export function drawPickup(ctx, item = {}, { image, style = 'classic', highContrast = false, time = 0, reducedMotion = false } = {}) {
  const theme = styles.has(style) ? style : 'classic';
  const color = pickupColors[item.type] || '#e4e9ed', ink = highContrast ? '#102b3c' : INK;
  ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  oval(ctx, 0, 19, 17, 4, '#24475520', null);
  if (!reducedMotion && Number.isFinite(time)) ctx.translate(0, Math.sin(time / 450) * 1.7);
  if (theme === 'classic' && !highContrast && image?.complete && image.naturalWidth > 0) {
    ctx.drawImage(image, -24, -24, 48, 48);
    ctx.restore();
    return;
  }
  if (theme === 'candy') {
    poly(ctx, [[-12, -7], [-25, -11], [-22, 0], [-25, 11], [-12, 7]], color, ink, 1.8);
    poly(ctx, [[12, -7], [25, -11], [22, 0], [25, 11], [12, 7]], color, ink, 1.8);
    line(ctx, [[-23, -5], [-16, 0], [-23, 5]], '#ffffff', 1.5);
    line(ctx, [[23, -5], [16, 0], [23, 5]], '#ffffff', 1.5);
    box(ctx, -17, -17, 34, 34, 9, color, ink, highContrast ? 2.7 : 1.8);
    line(ctx, [[-9, -13], [9, -13]], '#ffffff', 2);
  } else if (theme === 'garden') {
    for (let i = 0; i < 6; i++) {
      const angle = i * TAU / 6;
      oval(ctx, Math.cos(angle) * 13, Math.sin(angle) * 13, 8, 7, color, ink, highContrast ? 2 : 1.3, angle);
    }
    leaf(ctx, 15, 15, 6, highContrast ? '#b4d8b0' : '#84bd91', .8);
  } else {
    poly(ctx, [[-10, -18], [10, -18], [19, -9], [19, 9], [10, 18], [-10, 18], [-19, 9], [-19, -9]], color, ink, highContrast ? 2.7 : 1.8);
    oval(ctx, -12, -11, 1.5, 1.5, '#ffffff', null);
    oval(ctx, 12, 11, 1.5, 1.5, '#ffffff', null);
  }
  oval(ctx, 0, 0, 12.5, 12.5, '#ffffff', ink, highContrast ? 2.4 : 1.2);
  pickupSymbol(ctx, item.type, ink);
  ctx.restore();
}
