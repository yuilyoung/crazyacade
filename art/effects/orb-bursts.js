// Authoring canvas only. Each theme has 12 poses of a core, travelling spray,
// two contiguous sections of a 128-unit loop, and the two corresponding tips.
// The ground art is visible immediately. Wind-up and decay change its silhouette.
const TAU = Math.PI * 2;
const {cos, sin, PI, max, min} = Math;
const gold = ['#fffed8', '#ffdc43', '#ff852c', '#8c3963'];
const rose = ['#fff6f2', '#ff99c1', '#ed4d85', '#762d75'];
const ice = ['#f1ffff', '#68fcff', '#28aacd', '#345192'];

function cell(c, part, t) {
  const core = part === 0, spray = part === 1, tip = part >= 4;
  const offset = part % 2 * 64;
  const swell = .63 + .37 * Math.sin(Math.PI * Math.pow(t, .65));
  const decay = max(0, (t - .58) / .42);
  const expand = 1 - (1 - t) ** 3;
  c.lineCap = c.lineJoin = 'round';
  function at(x, y, angle, size, draw) {
    c.save(); c.translate(x,y); c.rotate(angle); c.scale(size,size); draw(); c.restore();
  }
  function paint(fill, stroke, width) {
    if (fill) {c.fillStyle=fill; c.fill();}
    if (stroke) {c.lineWidth=width; c.strokeStyle=stroke; c.stroke();}
  }
  function oval(x,y,rx,ry,fill,stroke,width=1,angle=0) {
    c.beginPath(); c.ellipse(x,y,rx,ry,angle,0,TAU); paint(fill,stroke,width);
  }
  function dot(x,y,r,color) {oval(x,y,r,r,color);}
  function path(d,fill,stroke,width=1) {
    const p = new Path2D(d);
    if (fill) {c.fillStyle=fill; c.fill(p);}
    if (stroke) {c.lineWidth=width; c.strokeStyle=stroke; c.stroke(p);}
  }
  function line(fn,ink,width,n=48) {
    c.beginPath();
    for(let i=0;i<=n;i++) c.lineTo(...fn(i/n));
    paint(null,ink,width);
  }
  function grad(radius,...colors) {
    const g=c.createLinearGradient(0,-radius,0,radius);
    colors.forEach((v,i)=>g.addColorStop(i/(colors.length-1),v));
    return g;
  }
  function glow(x,y,r,color) {
    const g=c.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,color);g.addColorStop(1,color.slice(0,7)+'00');
    dot(x,y,r,g);
  }
  function glint(x,y,r,ink='#ffffed',angle=0) {
    at(x,y,angle,r/10,()=>path('M0 -11 Q1 -1 8 0 Q1 1 0 11 Q-1 1 -8 0 Q-1 -1 0 -11',ink));
  }
  // A section cut from an authored two-tile cycle. Tip particles gather at
  // its leading edge instead of running straight into a neighbouring wall.
  function repeat(count,speed,draw) {
    for (let i=0;i<count;i++) {
      const x=(i*128/count + speed*t + 256-offset)%128-64;
      if (!tip) draw(x,i);
      else if (x < 22) draw(x < -16 ? x : -16 + (x+16)*.79, i);
    }
  }
  function ribbon(fn,ink,width,end=tip ? 9 : 35) {
    line(p=>{const x=-35+(end+35)*p; return [x, fn((x+offset)/128*TAU)];}, ink,width);
  }
  function radial(n,start,draw) {
    for (let i=0;i<n;i++) {
      const a=start+i*TAU/n;
      draw(cos(a),sin(a),i,a);
    }
  }
  function bead(x,y,r,color) {
    dot(x,y,r,'#28336c');
    dot(x,y,r*.82,color);
    dot(x-r*.28,y-r*.32,r*.32,'#ffffff');
  }
  function star(x,y,r,angle,palette=gold) {
    at(x,y,angle,r/10,()=>{
      const shape='M-1 -9 Q0 -11 1 -9 L3 -4 L8.5 -3.5 Q11 -3 9 -1 L5 2.5 L6 8 Q6.3 10 4 9 L0 6.3 L-4 9 Q-6.3 10 -6 8 L-5 2.5 L-9 -1 Q-11 -3 -8.5 -3.5 L-3 -4 Z';
      path(shape,grad(9,...palette.slice(0,3)),palette[3],1.5);
      path('M-7 -1 L-2 -2.6 L0 -7 L1 -1 L-3 1 Z',palette[0]);
      path('M-2 4 L0 2 L4 6 L0 4 Z',palette[2]);
    });
  }

  function stardust() {
    if (core || spray) {
      glow(0,0,32,core?'#8928ff':'#ffad37');
      radial(core ? 12 : 5, -.8+t, (u,v,i,a)=>{
        const d=10+(i%2?11:14)*expand;
        line(p=>[u*(d-11*p),v*(d-11*p)], i%2?'#ff97e6':'#fff9a5',2);
        if (i%2) glint(u*d,v*d,8*swell,'#fffcd7',a);
        else star(u*d,v*d, (i%3?7:9)*swell,a-t*4,i%4 ? (i%3?rose:ice) : gold);
      });
      star(0,0,(core?17:13)*swell*(1-decay*.55),-.5+1.5*t);
      glint(-6,-6,6*swell);
      return;
    }
    // Separate shooting stars weave over aurora strands at three speeds.
    for(let k=0;k<3;k++) {
      const arc = a => (10*sin(a*2-5*t+k*1.3)+(k-1)*6)*swell;
      ribbon(arc,['#632c9fbd','#8f33cfa6','#a3229f99'][k],(12-k)*swell);
      ribbon(arc,['#8e88ff','#ffc3f5','#ffca61'][k],2.1);
    }
    repeat(13,49,(x,i)=>glint(x,19*cos(i*14.65+5*t)*swell,3+i%4,i%2?'#fffed3':'#edecff'));
    repeat(7,81,(x,i)=>{
      const y=(i%2?-12:10)*swell+4*sin(7*t+i);
      line(p=>[x-16*p,y+sin(p*PI)*3],'#fff4a9',2.8);
      star(x,y,(6+i%3*2)*swell,-t*3+i,i%3?gold:rose);
    });
    repeat(3,105,(x,i)=>star(x,6*sin(i+4*t),12*swell,4*t+i,i===2?ice:gold));
    if (tip) {
      glow(13,0,18,'#ff7dcc');
      star(13,0,13*swell,t*3);
      for(const k of [-1,1]) glint(13+11*expand,k*15*expand,7*swell,'#fffbd4',.3*k);
    }
  }

  function duck(x,y,r,angle) {
    at(x,y,angle,r/16,()=>{
      path('M-15 0 Q-9 5 -5 1 C-10 -13 9 -19 12 -6 Q14 -1 9 3 C16 15 -17 19 -15 0Z',
        grad(14,'#fffdb6','#ffe448','#ffa025'),'#92512b',1.8);
      path('M9 -3 Q19 -5 16 0 Q11 4 8 1Z','#ff8e36','#99453b',1.3);
      dot(5,-5,1.95,'#3f292d'); dot(4.5,-5.7,.7,'white');
      oval(1,-1,3,1.65,'#ffab6e');
      path('M-11 5 Q-4 0 1 5 Q-2 12 -11 5','#fff786','#ea8a23',1.25);
      oval(-1,-9,3,1.4,'white',null,0,-.6);
    });
  }
  function parade() {
    function foam(x,y,r) {
      oval(x,y,r,r,'#8ae8ffc5','#227aa3',1.2);
      oval(x-r*.23,y-r*.35,r*.43,r*.22,'white',null,0,-.5);
    }
    if(core || spray) {
      radial(8,t*.6,(u,v,i)=>foam(u*(11+13*expand),v*(11+13*expand),(5+i%3)*swell));
      duck(0,-3*sin(t*TAU),24*swell,.28*sin(t*TAU)); return;
    }
    repeat(12,37,(x,i)=>foam(x,10+5*sin(i*2+t*7),(7+i%4)*swell));
    repeat(9,54,(x,i)=>foam(x,-6+13*cos(i*8+t*5),2.5+i%3));
    repeat(4,66,(x,i)=>duck(x,-2-10*Math.abs(sin(7*t+i)),(i%2?12:17)*swell,.24*cos(t*9+i)));
    if(tip) duck(10,-4,18*swell,-.35+.5*t);
  }

  function firefly(x,y,r,a) {
    at(x,y,a,r/8,()=>{
      glow(0,0,18,'#e9ff33');
      for(const sign of [-1,1]) oval(0,sign*5,5.5,2.6,'#c6ffdf','#08706a',1.1,sign*.75);
      oval(0,0,7,4.6,'#ffbc25','#754321',1.4);
      oval(-1,0,4.5,3,'#fffca4');
      dot(5,0,3,'#284943');
    });
  }
  function fireflies() {
    if (core || spray) {
      glow(0,0,32,'#07594d');
      radial(6,4*t,(u,v,i,a)=>{
        const d=10+12*expand;
        line(p=>[cos(a-p)*d,sin(a-p)*d],'#ffcf51',1.6);
        firefly(u*d,v*d,6*swell,a+1.6);
      });
      glint(0,0,22*swell,'#fff06f',t);
      glint(0,0,11,'#ffffef',t+.75);return;
    }
    for(const k of [-1,1]){
      const arc=a=>k*15*sin(a-5*t)*swell;
      ribbon(arc,'#045045ad',17*swell);
      ribbon(arc,'#e1fe7699',3.5);
      ribbon(arc,'#ffdf51',1.4);
    }
    repeat(16,48,(x,i)=>dot(x,20*sin(i*11+4*t),1+i%3*.65,'#fff887'));
    repeat(6,98,(x,i)=>firefly(x,13*sin(i*1.4+4*t),swell*(i%2?7:10),cos(4*t+i)));
    if(tip) firefly(13,2,12*swell,-t);
  }

  function vortex(x,y,r,a) {
    at(x,y,a,r/20,()=>{
      const spiral=p=>[p*20*cos(p*10),p*20*sin(p*10)];
      line(spiral,'#963760',10);
      line(spiral,'#ff766c',7);
      line(spiral,'#ffdca0',3);
      for(let i=0;i<4;i++) {
        const [u,v]=spiral(.6+i*.13);
        bead(u,v,3.2,'#fff4d0');
      }
    });
  }
  function shells() {
    if (core || spray) {
      radial(8,-3*t,(u,v,i,a)=>{
        oval(18*u,18*v,11*swell,6*swell,'#ff9f91','#973e64',1.4,a+.4);
        glint(23*u,23*v,5,'#efeaff',a);
      });
      vortex(0,0,20*swell,7*t);
      bead(0,0,6,'#fff6ce');return;
    }
    repeat(6,46,(x,i)=>{
      const y=(i%2?1:-1)*10*cos(t*3+i);
      vortex(x,y,(i%2?11:15)*swell,6*t+i*2);
    });
    repeat(11,79,(x,i)=>bead(x,17*cos(i-6*t),2.75+i%3,'#c2ffff'));
    if(tip) vortex(9,0,16*swell,8*t);
  }

  function planet(x,y,r,angle) {
    at(x,y,angle,r/15,()=>{
      oval(0,0,22,6,null,'#ff9f4f',3.6);
      oval(0,0,15,15,grad(15,'#ffd1fe','#bd73ff','#5343b9'),'#402774',2);
      path('M-8 -10 Q-3 -6 5 -9 M-9 6 Q0 10 9 6',null,'#fd9cec',2.5);
      path('M-22 0 C-22 9 22 9 22 0',null,'#fff3a1',2.8);
      dot(-8,-8,2,'white');
    });
  }
  function galaxy() {
    if (core || spray) {
      glow(0,0,32,'#3c1576');
      planet(0,0,19*swell,-.7+.9*t);
      radial(4,5*t,(u,v,i)=>bead(u*24,v*24,3+i%2*2,i%2?'#7af2ff':'#ffce6d'));
      return;
    }
    ribbon(a=>5*sin(a+t),'#342179d4',31*swell,tip?12:35);
    for(const k of [-1,1]){
      const orbit=a=>k*17*cos(a*2-4*t)*swell;
      ribbon(orbit,'#292168',5);
      ribbon(orbit,k>0?'#ffb546':'#d6abff',2.6);
    }
    repeat(15,58,(x,i)=>glint(x,13*cos(6*t+i*11),2.5+i%3));
    repeat(4,64,(x,i)=>bead(x,14*cos(7*t+i),4+i%2*2,i%2?'#73e8fc':'#ff8966'));
    repeat(2,79,(x,i)=>planet(x,6*sin(t*6+i),12*swell,-.8+t));
    if(tip) planet(11,1,13*swell,-.5-t);
  }

  function shutter() {
    if (core || spray) {
      at(0,0,2*t,swell,()=>{
        oval(0,0,27,27,'#102044','#00b3b9',3);
        for(let i=0;i<6;i++) at(0,0,TAU*i/6,1,()=>{
          path('M-21 -10 L-6 -24 L20 -11 L5 -6 Z',i%2?'#41e8cd':'#179eae','#162753',1.7);
        });
        glint(0,0,12+16*sin(t*PI),'#fffbea',-2*t);
        glint(0,0,10,'white',.8);
      }); return;
    }
    // A moving filmstrip with alternating exposed frames and perforated edges.
    const curve=a=>6*sin(a-4*t);
    ribbon(curve,'#10314b',36*swell,tip?11:34);
    repeat(4,75,(x,i)=>{
      const a=(x+offset)/128*TAU-4*t;
      at(x,6*sin(a),.28*cos(a),swell,()=>{
        c.fillStyle=i%2?'#92ffeb':'#ff9dc1';c.fillRect(-13,-11,26,22);
        path('M-13 10 L-5 -1 L2 5 L7 -2 L13 6 L13 11 L-13 11Z','#24789f');
        dot(-5,-6,3,'#fffbc8');
      });
    });
    repeat(13,75,x=>{
      const y=curve((x+offset)/128*TAU);
      c.fillStyle='#cdffff';
      for(const k of [-1,1]) c.fillRect(x-2,y+k*14*swell-1,4,2.5);
    });
    repeat(3,91,(x,i)=>glint(x,11*cos(9*t+i),4+i*3));
    if (tip) glint(13,0,20*swell);
  }

  function jelly(x,y,r) {
    at(x,y,0,r/14,()=>{
      path('M-14 3 C-14 -19 14 -19 14 3 Q10 9 6 5 Q0 11 -6 5 Q-11 9 -14 3Z',
        grad(12,'#f5dfff','#e594ff','#7953eb'),'#4f378c',1.8);
      path('M-4 -8 Q-7 2 5 -2 Q-3 5 -6 -2 Q-7 -5 -4 -8','#fff7bb');
      oval(6,-5,2,3,'#ffeaff',null,0,-.65);
    });
  }
  function moonlight() {
    if(core || spray) {
      glow(0,0,32,'#5940cc');
      for(let i=-2;i<=2;i++) {
        const cord=p=>[i*5+5*sin(5*p+7*t+i), -3+27*p];
        line(cord,'#5542aa',4);line(cord,'#98fcff',2);
        bead(...cord(1),3,'#fff7cd');
      }
      jelly(0,-6,22*swell);return;
    }
    for(let i=-2;i<=2;i++) {
      const strand=a=>(i*7+5*sin(a*2-7*t+i*.8))*swell;
      ribbon(strand,'#5734baba',7);
      ribbon(strand,i%2?'#ffb5ec':'#83f7ff',2.7);
      repeat(3,47+i*7,x=>bead(x,strand((x+offset)*TAU/128),i%2?3:4,'#ffeccc'));
    }
    if(tip) at(9,0,PI/2,1,()=>jelly(0,0,21*swell));
  }
  c.globalAlpha = 1 - decay * .32;
  return [stardust,parade,fireflies,shells,galaxy,shutter,moonlight];
}

function bakeBursts() {
  const canvas = document.createElement('canvas');
  canvas.width = 24*256; canvas.height = 256;
  const c=canvas.getContext('2d'), rows=[];
  for(let theme=0;theme<7;theme++) for(let row=0;row<3;row++) {
    c.clearRect(0,0,canvas.width,canvas.height);
    for(let col=0;col<24;col++) {
      c.save();
      c.translate(128+col*256,128);
      c.scale(4,4);
      c.beginPath(); c.rect(-32,-32,64,64); c.clip();
      cell(c,2*row+Math.floor(col/12),(col%12)/11)[theme]();
      c.restore();
    }
    rows.push(canvas.toDataURL().split(',')[1]);
  }
  return rows;
}
