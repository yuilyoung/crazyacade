// Canal tiles are painted into the shared static terrain layer in 60-unit cells.
export function createCanalPainter(ctx, { roundRect, circle }) {
  function stroke(color, width, points) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(...points[0]);
    for (const point of points.slice(1)) ctx.lineTo(...point);
    ctx.stroke();
  }

  function stone(cx, cy, x, y, edge) {
    ctx.save();
    ctx.translate(cx, cy);
    roundRect(-29, -23, 58, 52, 4, '#3c6569');
    roundRect(-29, -18, 58, 37, 4, '#73999a');
    ctx.fillStyle = '#5d8284';
    ctx.fillRect(-28, 12, 56, 3);
    const seam = (x + y) % 2 ? 10 : -10;
    ctx.fillRect(seam, 4, 2, 9);
    ctx.fillRect(-seam, 15, 2, 9);
    roundRect(-29, -28, 58, 33, 5, '#a2bfb5', '#517c7e');
    stroke('#d1dfc6', 2, [[-23,-23],[20,-23]]);
    if (edge) {
      roundRect(-25, -8, 50, 8, 3, '#71968d');
      stroke('#f3deb1', 3, [[-29,-11],[-13,-8],[13,-8],[29,-11]]);
      if ((x+y) % 3 === 0) {
        roundRect(-5, -15, 10, 10, 3, '#526d70');
        roundRect(-7, -17, 14, 5, 2, '#dab88a', '#6a7775');
      }
    } else {
      roundRect(-14, 5, 28, 11, 4, '#476a6c');
      roundRect(-8, -10, 16, 20, 4, '#527779');
      roundRect(-12, -22, 24, 16, 5, '#ffd780', '#4a6669');
      roundRect(-14, -25, 28, 6, 3, '#47686c');
      stroke('#fff1ba', 3, [[-6,-17],[-6,-11]]);
      ctx.fillStyle = '#b99156'; ctx.fillRect(4,-19,2,10);
    }
    ctx.restore();
  }

  function crate(cx, cy) {
    ctx.save();
    ctx.translate(cx, cy);
    roundRect(-22, -14, 48, 39, 5, '#4c797550');
    roundRect(-24, -17, 48, 39, 4, '#ae754d', '#8a654b');
    roundRect(-24, -23, 48, 33, 4, '#e7b879', '#9d7250');
    stroke('#c08f5d', 1.8, [[-22,-13],[22,-13]]);
    stroke('#c08f5d', 1.8, [[-22,-2],[22,-2]]);
    stroke('#8d6347', 1.8, [[-22,15],[22,15]]);
    roundRect(-17, -22, 7, 42, 2, '#608d85', '#4b6c64');
    roundRect(10, -22, 7, 42, 2, '#608d85', '#4b6c64');
    for (const x of [-13, 13]) {
      circle(x, -17, 1.4, '#e9ca94'); circle(x, 15, 1.4, '#e9ca94');
    }
    ctx.beginPath(); ctx.moveTo(-23,-6); ctx.quadraticCurveTo(0,1,23,-6);
    ctx.lineWidth=3; ctx.strokeStyle='#fff0c3'; ctx.stroke();
    roundRect(-5, -6, 10, 7, 2, '#c49451', '#845f36');
    ctx.restore();
  }

  function water(cx, cy, x, y, center) {
    if (y !== 3 && y !== center && y !== center * 2 - 3) return;
    ctx.fillStyle = (x + y) % 2 ? '#b4e1da' : '#bae4db';
    ctx.fillRect(cx-30,cy-30,60,60);
    ctx.fillStyle = '#9dcec2';
    ctx.fillRect(cx-30,cy-29,60,2);
    ctx.fillRect(cx-30,cy+27,60,2);
    if ((x + y) % 3 === 0) {
      ctx.beginPath(); ctx.moveTo(cx-17,cy+8);
      ctx.quadraticCurveTo(cx-11,cy+11,cx-5,cy+8);
      ctx.quadraticCurveTo(cx,cy+6,cx+5,cy+8);
      ctx.strokeStyle = '#d9f1e8'; ctx.lineWidth = 2; ctx.stroke();
    }
  }
  return { stone, crate, water };
}
