/* The Fort v2.0 | Astra • Theater bosses
 * Local art space is +X forward, -Y port. The simulation owns the root transform.
 * Painters run offscreen once. The world recorder only sees transformed images.
 */
(function (V) {
  'use strict';
  if (!V || V.bosses) return;
  const api=V.api, {PI,sin,cos,min,max,abs,hypot,atan2}=Math, TAU=2*PI;
  const clamp=(v,lo=0,hi=1)=>max(lo,min(hi,v));
  const active=()=>V.bosses.enabled && (api.GFX?.tier ?? api.gfxTier?.() ?? (api.isHQ?.() ? 1 : 0))>=1;
  const cache=new Map();
  let ink,seed,side,id=0,hits=0,misses=0,draws=0,lights=0,budget=16;

  function canvas(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.ceil(w);
    c.height = Math.ceil(h);
    return c;
  }
  function part(w, h, paint, ox = w/2, oy = h/2, big = false) {
    const cap = big ? (max(w, h) >= 80 ? 768 : 512) : 256;
    return {key: ++id, w, h, ox, oy, paint, cap};
  }
  function sprite(p) {
    let s=cache.get(p);
    if(s){ ++hits; return s; }
    ++misses;
    const {w,h,ox,oy,cap}=p, b=min(10,(cap-4)/max(w,h));
    const c=canvas(min(cap,Math.ceil(w*b)+4),min(cap,Math.ceil(h*b)+4));
    ink=c.getContext('2d');
    ink.setTransform(b,0,0,b,ox*b+2,oy*b+2);
    ink.lineJoin=ink.lineCap='round';
    side=1; seed=p.key*7919+73;
    try { p.paint(); } finally { ink=null; }
    s={c,b,w:c.width/b,h:c.height/b,ox:ox+2/b,oy:oy+2/b,sd:null,wh:null,ch:null};
    cache.set(p,s);
    return s;
  }
  function tint(s, shadow) {
    const pad = shadow ? 2 : 0, k = shadow ? 2 : 1;
    const c = canvas(s.c.width/k + 2*pad, s.c.height/k + 2*pad);
    const a = c.getContext('2d');
    a.imageSmoothingQuality = 'high';
    a.drawImage(s.c,pad,pad,s.c.width/k,s.c.height/k);
    a.globalCompositeOperation = 'source-in';
    a.fillStyle = shadow ? '#000' : '#fff';
    a.fillRect(0,0,c.width,c.height);
    // Numeric u and k also select ChaosGL2's unlit shadow blend.
    if (shadow) { c.k = k/s.b; c.u = pad*c.k; }
    return c;
  }
  // Keep a little cold steel in the high values of the burned paint.
  function charTint(s) {
    const c=canvas(s.c.width,s.c.height), a=c.getContext('2d');
    a.filter='grayscale(94%) contrast(123%)';
    a.drawImage(s.c,0,0);
    a.filter='none';
    a.globalCompositeOperation='source-atop';
    const g=a.createLinearGradient(0,0,c.width*.36,c.height);
    g.addColorStop(0,'#211e1ab2'); g.addColorStop(.52,'#0c0c11c1'); g.addColorStop(1,'#24120db6');
    a.fillStyle=g; a.fillRect(0,0,c.width,c.height);
    return c;
  }
  function local(c,x=0,y=0,a=0,sx=1,sy=sx) {
    c.save(); c.translate(x,y); if(a) c.rotate(a);
    if(sx!==1||sy!==1) c.scale(sx,sy);
  }
  function shade(f,p,x,y,opacity) {
    const s=sprite(p), c=f.c, d=s.sd||(s.sd=tint(s,true)), alpha=c.globalAlpha;
    c.globalAlpha=alpha*opacity;
    c.drawImage(d,x-s.ox-d.u,y-s.oy-d.u,d.width*d.k,d.height*d.k);
    c.globalAlpha=alpha; ++draws;
  }
  function draw(f,p,x=0,y=0) {
    const s=sprite(p), c=f.c, a=c.globalAlpha;
    x-=s.ox; y-=s.oy;
    if(f.burn<1) { c.drawImage(s.c,x,y,s.w,s.h); ++draws; }
    if(f.burn||f.hit) {
      c.globalAlpha=a*(f.burn||f.hit);
      const d=f.burn ? (s.ch||(s.ch=charTint(s))) : (s.wh||(s.wh=tint(s,false)));
      c.drawImage(d,x,y,s.w,s.h); ++draws;
      c.globalAlpha=a;
    }
  }
  // Pre-allocated additive queue: batches all per-boss additive glows/arcs/embers
  // into a single contiguous 'lighter' pass at the end of render() (zero GC, 1 GL flush).
  const addQ = new Array(96);
  for (let i = 0; i < addQ.length; i++) addQ[i] = { s: null, x: 0, y: 0, a: 0, sx: 1, sy: 1, al: 1 };
  let addN = 0;
  function flushAdd(c, baseAlpha) {
    if (!addN) return;
    const prevOp = c.globalCompositeOperation;
    c.globalCompositeOperation = 'lighter';
    for (let i = 0; i < addN; i++) {
      const q = addQ[i], s = q.s;
      c.save();
      c.translate(q.x, q.y);
      if (q.a) c.rotate(q.a);
      if (q.sx !== 1 || q.sy !== 1) c.scale(q.sx, q.sy);
      c.globalAlpha = baseAlpha * q.al;
      c.drawImage(s.c, -s.ox, -s.oy, s.w, s.h);
      ++draws;
      c.restore();
    }
    c.globalCompositeOperation = prevOp;
    c.globalAlpha = baseAlpha;
    addN = 0;
  }
  function fx(f,p,x,y,alpha=1,sx=1,sy=sx,a=0,add=true) {
    if(alpha<.005) return;
    const s=sprite(p), al=min(1,alpha);
    if(add) {
      if(addN<addQ.length) {
        const q=addQ[addN++];
        q.s=s; q.x=x; q.y=y; q.a=a; q.sx=sx; q.sy=sy; q.al=al;
        return;
      }
    }
    const c=f.c;
    local(c,x,y,a,sx,sy);
    c.globalAlpha*=al;
    if(add) c.globalCompositeOperation='lighter';
    c.drawImage(s.c,-s.ox,-s.oy,s.w,s.h); ++draws;
    c.restore();
  }

  // ── Bake-only paint shop. Fine grooves have a dark cut and a lit far lip.
  const black = '#090f16', steel = '#969fa7', rim = '#c4ccd4', blue = '#55eaff',
    red = '#ff3431', amber = '#ffad35', sand = '#bc9255', ram = '#384452',
    shadowInk = 'rgba(3,9,15,.62)', sun = 'rgba(241,248,255,.62)';
  function rnd() {
    seed = Math.imul(seed,1664525) + 1013904223 | 0;
    return (seed >>> 0) / 4294967296;
  }
  function tone(col, f) {
    const n = parseInt(col.slice(1),16), v = f > 0 ? f*255 : 0, u = 1-abs(f);
    return '#' + (0x1000000 + ((v+(n>>16)*u|0)<<16) +
      ((v+(n>>8&255)*u|0)<<8) + (v+(n&255)*u|0)).toString(16).slice(1);
  }
  function stops(g, colors) {
    colors.forEach((v,i) => g.addColorStop(i/(colors.length-1),v));
    return g;
  }
  function grad(x,y,X,Y,...colors) {
    return stops(ink.createLinearGradient(x,y,X,Y),colors);
  }
  function roll(y,r,col) {
    return grad(0,y-side*r,0,y+side*r,tone(col,-.35),tone(col,.18),tone(col,.36),
      tone(col,.06),col,tone(col,-.24),tone(col,-.54),tone(col,-.32));
  }
  function sides(fn) {
    for (let s = -1; s <= 1; s+=2) {
      ink.save(); ink.scale(1,s); side *= s;
      fn(side);
      side *= s; ink.restore();
    }
  }
  function at(x,y,a,fn,scale=1) {
    ink.save(); ink.translate(x,y); ink.rotate(a); ink.scale(scale,scale); fn(); ink.restore();
  }
  function path(p, closed=true) {
    ink.beginPath(); ink.moveTo(p[0],p[1]);
    for(let i=2;i<p.length;i+=2) ink.lineTo(p[i],p[i+1]);
    if(closed) ink.closePath();
  }
  function finish(col,line,w) {
    if(col) { ink.fillStyle=col; ink.fill(); }
    if(line) { ink.strokeStyle=line; ink.lineWidth=w; ink.stroke(); }
  }
  function poly(p,col,line,w=.12) { path(p); finish(col,line,w); }
  function line(p,col=black,w=.12) { path(p,false); finish(null,col,w); }
  function box(x,y,w,h,col) { ink.fillStyle=col; ink.fillRect(x,y,w,h); }
  function oval(x,y,w,h,col,edge,lw=.1) {
    ink.beginPath(); ink.ellipse(x,y,w,h,0,0,TAU); finish(col,edge,lw);
  }
  function groove(p,w=.1) {
    ink.save(); ink.translate(.035,.09*side); line(p,'#e3f3ff52',w); ink.restore();
    line(p,'#070e198f',w);
  }
  function bolts(x,y,X,Y,n,r=.09) {
    for(let i=0;i<n;i++){
      const a=i/max(1,n-1), u=x+(X-x)*a, v=y+(Y-y)*a;
      oval(u,v,r,r,'#0b1019b8'); oval(u-.02,v-side*r*.46,r*.62,r*.54,'#d6e1e8b8');
    }
  }
  function wear(x,y,w,h,n) {
    for(let i=0;i<n;i++){
      const u=x+rnd()*w,v=y+rnd()*h;
      const length=.058+rnd()**3*.76;
      box(u,v,length,.06+rnd()*.13,rnd()>.5?'#edf5ff59':'#060b137d');
      if(length>.66) {
        line([u-.27,v-.12,u+.44,v-.09,u+.72,v-.29],'#15151786',.13);
        line([u+.42,v+.07,u+.94,v-.18],'#e0e5de87',.1);
      }
    }
  }
  function patch(x,y,w,h,mode) {
    for(let i=0;i<14;i++){
      const u=x+rnd()*w, v=y+rnd()*h, r=w*(.06+rnd()*.18), t=h*(.11+rnd()*.22);
      const col = mode===1 ? (i%2?'#23291e97':'#795c4294') :
        mode===2 ? (i%2?'#69371962':'#ffd07644') :
        mode===4 ? (i%2?'#527ba59b':'#f5fbff9c') : (i%2?'#202e418a':'#c0d4db55');
      poly([u-r,v,u-r*.42,v-t,u+r*.2,v-t*.8,u+r,v+t*.1,u+r*.2,v+t*.3,u-r*.22,v+t],col);
    }
  }
  // A bevel follows each edge's outward normal, including mirrored parts.
  function plate(p,col,depth=.22,camo=0,grain=0) {
    let x=1e3,y=x,X=-x,Y=X,area=0;
    const l=p.length;
    for(let i=0;i<l;i+=2) {
      x=min(x,p[i]); y=min(y,p[i+1]); X=max(X,p[i]); Y=max(Y,p[i+1]);
      area+=p[i]*p[(i+3)%l]-p[i+1]*p[(i+2)%l];
    }
    poly(p,grad(x,side>0?y:Y,X,side>0?Y:y,tone(col,.25),col,tone(col,-.31)),black,depth*1.42);
    ink.save(); ink.clip();
    if(camo) patch(x,y,X-x,Y-y,camo);
    if(grain) wear(x,y,X-x,Y-y,grain);
    for(let i=0;i<l;i+=2){
      const u=p[i], v=p[i+1], U=p[(i+2)%l], W=p[(i+3)%l];
      const dot=((U-u)*side-(W-v)*.55)*Math.sign(area)/(Math.hypot(U-u,W-v)||1);
      const q=[u,v,U,W];
      if(depth>.25) line(q,dot>0?'#eaf3ff21':'#07111c42',depth*4.1);
      line(q,dot>0?'#cbddef36':'#03070c60',depth*2.2);
      line(q,dot>.35?'#f3f8ffd0':dot>-.1?'#a5b4c084':'#060e19c0',depth*.86);
    }
    ink.restore();
  }
  function panel(x,y,w,h,col,cut=.25,d=.12) {
    const t=min(cut,w*.38,h*.38);
    plate([x+t,y,x+w-t,y,x+w,y+t,x+w,y+h-t,x+w-t,y+h,x+t,y+h,x,y+h-t,x,y+t],col,d);
  }
  function tube(x,y,len,r,col=steel) {
    const q=min(r*.45,len*.16);
    poly([x,y-r*.76,x+q,y-r,x+len-q,y-r,x+len,y-r*.77,
      x+len,y+r*.77,x+len-q,y+r,x+q,y+r,x,y+r*.76],roll(y,r,col),black,min(.14,r*.27));
    line([x+q,y-side*r*.71,x+len-q,y-side*r*.71],sun,min(.095,r*.2));
  }
  function vent(x,y,w,h,n,col=steel) {
    panel(x-.09,y-.09,w+.18,h+.18,'#2c343a',.18,.1);
    box(x,y,w,h,black);
    const pitch=w/n;
    for(let i=0;i<n;i++) {
      const u=x+i*pitch;
      box(u,y,pitch*.58,h,grad(u,y,u+pitch*.6,y,col,tone(col,-.41),tone(col,-.72)));
    }
    line([x,y+h,x+w,y+h],'#ced8de9c',.09);
  }
  function dome(x,y,r,col) {
    const g=stops(ink.createRadialGradient(x-r*.31,y-r*.4*side,.01,x,y,r),
      [tone(col,.55),tone(col,.08),tone(col,-.25),tone(col,-.72)]);
    oval(x,y,r,r,g,black,.14);
    oval(x-r*.21,y-r*.44*side,.33*r,.09*r,sun);
  }
  function eye(x,y,r,col=blue) {
    oval(x,y,r*1.2,r*1.2,roll(y,r,steel),black,.12);
    oval(x,y,r,r,black);
    oval(x,y,.79*r,.79*r,stops(ink.createRadialGradient(x,y,0,x,y,r),['#fff',col,tone(col,-.8)]));
    oval(x-.27*r,y-.36*r*side,.19*r,.15*r,'#fff');
  }
  function glass(x,y,w,h,gold=false,n=0,angular=false) {
    const p=angular?[x-w,y-h*.51,x-w*.59,y-h,x+w*.38,y-h,x+w,y-h*.36,
      x+w,y+h*.36,x+w*.38,y+h,x-w*.59,y+h,x-w,y+h*.51]:null;
    const g=grad(x-w*.55,y-h*side,x+w*.4,y+h*side,'#101f34','#266699','#7dd5ee',
      '#254668',gold?'#edb663':'#3276a4',gold?'#966432':'#12334e','#08111c');
    if(p) path(p);
    else { ink.beginPath(); ink.ellipse(x,y,w,h,0,0,TAU); }
    finish(null,rim,.41); finish(g,black,.29);
    ink.save(); ink.clip();
    poly([x-w,y-h,x-.28*w,y-h,x+.43*w,y+h,x+.18*w,y+h],'#bdf7ff35');
    line([x-w*.64,y-h*.96,x+w*.12,y+h*.64],'#e4ffffbc',.12);
    line([x-.53*w,y-.67*h*side,x+.26*w,y-.77*h*side,x+.65*w,y-.5*h*side],'#e1fcffdf',.13);
    for(let i=1;i<n;i++){
      const v=y-h+2*h*i/n;
      line([x-w,v,x+w,v],black,.16);
    }
    if(n>1) line([x-.26*w,y-h,x+.17*w,y,x-.26*w,y+h],black,.17);
    if(n===1) line([x,y-h,x+.16*w,y,x,y+h],black,.22);
    ink.restore();
  }
  function stencil(x,y,text,size=.85,col='#ebeeebb8',ang=Math.PI/2) {
    at(x,y,ang,()=>{
      if(side<0) ink.scale(1,-1);
      ink.font='bold 16px Consolas, monospace'; ink.textAlign='center'; ink.textBaseline='middle';
      ink.fillStyle=col; ink.fillText(text,0,0);
    },size/16);
  }
  function mirror(p) {
    const q=p.slice();
    for(let i=p.length-2;i>=0;i-=2) if(p[i+1]) q.push(p[i],-p[i+1]);
    return q;
  }
  function soot(x,y,l,r) {
    poly([x,y-r,x-l,y-r*1.4,x-l,y+r*1.6,x,y+r],
      grad(x,y,x-l,y,'#080c10c7','#241b1740','#090e1500'));
  }
  function nozzle(x,y,l,r,flat=false,hot=amber) {
    const p=[x,y-r*.84,x+l,y-r,x+l,y+r,x,y+r*.84];
    poly(p,roll(y,r,steel),black,.21);
    for(let i=-3;i<=3;i++){
      const v=y+i*r*.245;
      line([x,v,x+l*.54,v+.07,x+l*.63,v-.07,x+l,v],shadowInk,.095);
    }
    if(flat) {
      panel(x-.07,y-r*.77,l*.83,r*1.54,'#252c34',.2);
      vent(x+.33,y-r*.56,l*.56,r*1.12,4,'#747f88');
    }
    tube(x+l*.84,y,l*.22,r*1.03,'#6e787e');
    box(x-.09,y-r*.72,.26,1.44*r,black);
    box(x-.14,y-r*.63,.16,1.26*r,hot);
  }
  const crimson='#bc2629', cold='#1767a9', ice='#dce5ef', moss='#647049', iron='#46505a',
    carbon='#262e3f', titanium='#75818f', brass='#c7904c', rust='#874324';
  function circle(x,y,r,col,edge,w=.12) { oval(x,y,r,r,col,edge,w); }
  function arc(x,y,r,a,b,col,w) {
    ink.beginPath(); ink.arc(x,y,r,a,b); finish(null,col,w);
  }
  function bearing(x,y,r,col=steel,n=8) {
    circle(x+.12,y+.18*side,r+.14,shadowInk);
    circle(x,y,r,roll(y,r,col),black,.22);
    circle(x,y,r*.79,black,rim,.1);
    circle(x,y,r*.7,roll(y,r,tone(col,-.24)));
    for(let i=0;i<n;i++){
      const a=i*TAU/n;
      bolts(x+cos(a)*r*.885,y+sin(a)*r*.885,0,0,1,min(.17,r*.085));
    }
  }
  function hatch(x,y,r,col=steel) {
    bearing(x,y,r,col);
    panel(x-r*.53,y-r*.48,r*1.06,r*.96,col,.36,.15);
    tube(x-r*.4,y+r*.23,r*.8,r*.107,iron);
    tube(x-r*.67,y-r*.57,.78*r,.13*r,steel);
    groove([x,y-r*.45,x,y+r*.14]);
  }
  function pipe(p,r,col=steel) {
    line(p,black,r*2.35); line(p,col,r*1.67);
    ink.save(); ink.translate(-.06,-.32*r*side); line(p,sun,.36*r); ink.restore();
  }
  function lamps(x,y,r=.83) {
    panel(x-1,y-1.62*r,1.9,r*3.24,iron,.38,.21);
    for(const u of [-.68,.68]) eye(x,y+u*r,r*.68,'#ffdb84');
  }
  function hazard(x,y,w,h,col=amber) {
    box(x,y,w,h,'#161b20');
    for(let i=0;i<w/h-1;i++) {
      const u=x+i*h;
      poly([u,y,u+h*.55,y,u+h,y+h,u+h*.45,y+h],col);
    }
  }
  function chevron(x,y,w,h,col=crimson) {
    poly([x,y-h,x+w*.39,y-h,x+w,y,x+w*.39,y+h,x,y+h,x+w*.58,y],col);
  }
  function rack(x,y,n,m,d,col,r=.36) {
    panel(x-.28,y-.28,n*d+.56,m*d+.56,tone(col,-.48),.56,.21);
    panel(x,y,n*d,m*d,col,.43,.16);
    for(let i=0;i<n;i++) for(let j=0;j<m;j++){
      const u=x+(i+.5)*d,v=y+(j+.5)*d;
      circle(u,v,d*r,roll(v,d*r,steel),black,.16);
      circle(u,v,d*r*.78,black);
      arc(u,v,r*d*.58,.4,2.76,'#8b4f39',.14);
      circle(u,v,d*r*.27,'#551d14','#df642c',.09);
    }
  }
  function store(x,y,l,r) {
    at(x,y,0,()=>{
      poly(mirror([0,r*1.65,l*.19,r,l*.6,r,l*.66,r*1.41,l*.72,r,l,0]),iron,black);
      tube(0,0,l*.87,r,'#999d8e');
      poly(mirror([l*.85,r,l*.93,r*.7,l,0]),roll(0,r,ram),black);
      box(l*.74,-r,.32,r*2,amber);
      tube(-.15,0,.46,.79*r,iron);
      line([l*.23,-.63*r,l*.65,-.63*r],sun,.1);
    });
  }
  function mesh(x,y,w,h,d=.7) {
    box(x,y,w,h,'#131b20');
    for(let u=x;u<x+w;u+=d) line([u,y,u,y+h],'#a4b4bc63',.13);
    for(let v=y;v<y+h;v+=d) line([x,v,x+w,v],'#b4c6d471',.12);
  }
  function frost(x,y,w,h,n) {
    for(let i=0;i<n;i++){
      const u=x+w*rnd(),v=y+h*rnd(),r=.09+.44*rnd();
      poly([u-r,v,u-.31*r,v-r,u+r,v-.48*r,u+.6*r,v+r],i%3?'#ffffffb8':'#badff38c');
    }
  }

  // Shared optics. Widths of glows are radii, in art units.
  const fire='#ff7119', cyan='#23deff', green='#28ffa9', cobalt='#337aff', white='#ffffff';
  const halos=new Map(), rgbMap=new Map();
  for(const color of [fire,amber,cyan,green,cobalt,red,white,'#fff4be']) {
    const n=parseInt(color.slice(1),16);
    rgbMap.set(color,[(n>>16)/255,(n>>8&255)/255,(n&255)/255]);
    if(color==='#fff4be') continue;
    halos.set(color,part(10,10,()=>{
      const g=ink.createRadialGradient(0,0,0,0,0,5);
      g.addColorStop(0,'#fff'); g.addColorStop(.08,color);
      g.addColorStop(.28,color+'78'); g.addColorStop(.60,color+'20'); g.addColorStop(1,color+'00');
      box(-5,-5,10,10,g);
    }));
  }
  function glow(f,col,x,y,w,h,alpha) { fx(f,halos.get(col),x,y,alpha,w/5,h/5); }
  function light(f,x,y,r,col,power,dir) {
    if(f.preview||!budget||!api.isAAA?.()||!V.chaosgl2?.submitLight) return;
    power*=f.alpha;
    if(power<=.01) return;
    const wx=f.x+f.k*(x*f.ca-y*f.sa*f.sy), wy=f.y+f.k*(x*f.sa+y*f.ca*f.sy);
    if(!Number.isFinite(wx+wy)) return;
    const rgb=rgbMap.get(col);
    const R=rgb?rgb[0]:1, G=rgb?rgb[1]:0.5, B=rgb?rgb[2]:0.2;
    if(dir==null) V.chaosgl2.submitLight(wx,wy,r*f.k,R,G,B,power);
    else V.chaosgl2.submitLight(wx,wy,r*f.k,R,G,B,power,cos(dir),sin(dir),.965,17);
    ++lights; --budget;
  }
  const flare=part(10,6,()=>{
    for(let i=0;i<14;i++){
      const a=i*TAU/14,r=i===0?6.7:1+rnd()*1.7;
      poly([0,-.46,1+r*cos(a),r*sin(a),0,.46],i%2?'#ff961bcc':'#ffedaac4');
    }
    oval(1.4,0,2,.46,white);
  },2);
  function flash(f,x,y,a,r,power) {
    if(f.dy||power<.02) return;
    glow(f,fire,x,y,6*r,5*r,power);
    fx(f,flare,x,y,power,r,r,a);
    light(f,x,y,14*r,fire,power*1.42);
  }
  function glint(f,x,y,r) {
    const q=sin(2.4*f.t+x),v=.19+.67*(1-q*q)**7;
    glow(f,white,x+q*r*.5,y,2.8*r,.22*r,v);
    glow(f,cyan,x+q*r*.5,y,1.12*r,1.12*r,v*.42);
  }
  function nav(f,x,y) {
    const v=.26+.74*max(0,cos(f.t*5.7))**12;
    glow(f,red,x,-y,3,3,v); glow(f,green,x,y,3,3,v);
  }
  function charge(f,name) {
    return f.p?.special===name ? clamp(f.p.telegraph??f.p.windup??0) : 0;
  }
  function salvo(f,x,y,w,h,power) {
    if(f.dy||power<.01) return;
    const t=f.t*24+y;
    glow(f,red,x,y,w,h,power*.7);
    glow(f,fire,x+.52*w*sin(t),y+.24*h*cos(t*1.7),w*.65,h*.82,power);
    light(f,x,y,20,fire,power*.67);
  }
  // The reticle's inner circle is exactly one weak-point radius.
  function sight(col) {
    return part(24,24,()=>{
      circle(0,0,8,null,col+'b0',.32);
      for(let i=0;i<4;i++) at(0,0,i*PI/2,()=>{
        arc(0,0,9.35,-.38,.38,col,.59);
        poly([8.16,0,10.92,-1.08,10.92,1.08],col);
      });
    });
  }
  const sights=[sight('#ffca65'),sight('#7bfff9'),sight('#fff597')];
  function arcs(col,n) {
    return part(25,25,()=>{
      for(let j=0;j<n;j++) {
        const p=[];
        for(let i=0;i<=21;i++) {
          const a=(j+i/28)*TAU/n,r=8.7+(rnd()-.5)*2.8;
          p.push(cos(a)*r,sin(a)*r);
        }
        line(p,col+'53',.88); line(p,col,.23); line(p,white,.089);
      }
    });
  }
  const plasma=arcs('#33f5ff',5), lightning=arcs('#559aff',7);
  const domeGrid=part(52,52,()=>{
    const g=ink.createRadialGradient(0,0,0,0,0,25);
    g.addColorStop(0,'#155ed200'); g.addColorStop(.71,'#0b5aff0b');
    g.addColorStop(.91,'#168cff34'); g.addColorStop(.965,'#34ceff80'); g.addColorStop(1,'#1368ff00');
    circle(0,0,25,g);
    ink.save(); ink.clip();
    for(let i=-8;i<=8;i++) for(let j=-7;j<=7;j++){
      const x=i*3.15,y=(j+(i&1)*.5)*3.637, p=[];
      for(let k=0;k<6;k++) p.push(x+cos(k*PI/3)*2.1,y+sin(k*PI/3)*2.1);
      poly(p,rnd()<.085?'#389bff20':null,hypot(x,y)>18?'#66dcff67':'#48baff24',.092);
    }
    ink.restore();
    circle(0,0,24.15,null,'#8fedff',.25);
    circle(0,0,24.82,null,'#306bffc9',.4);
  },26,26,true);
  const shieldRim=part(52,52,()=>{
    for(let i=0;i<12;i++){
      arc(0,0,24.52,i*PI/6,i*PI/6+.28,'#bafcff',.32);
      arc(0,0,23.4,i*PI/6+.2,i*PI/6+.34,'#5cbdff',.19);
    }
  },26,26,true);
  function barrier(f,r) {
    if(!f.shield||f.dy) return;
    const t=f.t,s=r/24,q=.69+.19*sin(8*t);
    fx(f,domeGrid,0,0,q,s);
    fx(f,shieldRim,0,0,.8,s,s,t*.57);
    fx(f,lightning,0,0,.47+.26*sin(t*19),r/9,r/9,t*-1.5);
    light(f,0,0,r*1.58,cobalt,1.04*q);
  }
  // Independent components for the valve, turbines, magazine, grille and cores.
  function socket(kind) {
    return part(16,16,()=>{
      const bio=kind==='bio', core=kind==='core', col=bio?green:core?cyan:fire;
      bearing(0,0,6.2,core?titanium:iron,12);
      for(let i=0;i<12;i++) at(0,0,i*PI/6,()=>{
        if(bio||core) {
          panel(4.36,-.62,bio?3.01:2.05,1.24,bio?moss:steel,.24);
          box(4.53,-.26,1.34,.46,col);
        } else if(!(i%3)) panel(4.47,-1,1.89,2,brass,.24);
        else arc(0,0,4.93,-.17,.17,col,.43);
      });
      circle(0,0,4.23,black);
      if(kind==='valve'){
        circle(0,0,3.53,null,red,.92);
        for(let i=0;i<6;i++) at(0,0,i*PI/3,()=>tube(.83,0,2.49,.31,amber));
      } else if(kind==='lift') {
        circle(0,0,3.79,'#a62e14',amber,.39);
        for(let i=0;i<6;i++) at(0,0,i*PI/3,()=>{
          plate([.81,0,3.78,-1.41,3.84,.46,1.09,1.29],titanium,.17);
          line([1.56,1.03,3.49,.38],amber,.28);
        });
      } else if(kind==='hot') {
        circle(0,0,4.11,'#8e240e',fire,.33);
        for(let j=-2;j<=2;j++) {
          const w=j===0?4:4.2-abs(j)*.74;
          tube(-w,j*1.39,w*2,.53,iron);
          line([-w,j*1.39+.57,w,j*1.39+.57],amber,.38);
        }
        line([-3.14,-2.18,-1.15,-1.6,-1.44,.46,.47,1.46,1.63,3.46],amber,.29);
      } else if(kind==='grille'||kind==='feed') {
        panel(-4,-3.7,8,7.4,iron,.68,.23);
        for(let j=-2;j<=2;j++) {
          const y=j*1.24;
          box(-3.36,y-.45,6.72,.97,black);
          box(-3.25,y-.31,6.5,.54,j%2?fire:amber);
          tube(-3.29,y+.38,6.58,.23,titanium);
        }
        if(kind==='feed') hazard(-3.4,-4,7,.92);
      } else {
        circle(0,0,3.82,stops(ink.createRadialGradient(0,0,0,0,0,4),[white,col,tone(col,-.8)]));
        for(let i=0;i<14;i++) at(0,0,i*TAU/14,()=>{
          poly([1.8,.1,3.8,.45,3.62,1.36,2.68,.69],roll(.6,.69,iron),black);
        });
        circle(0,0,2.04,null,col,.36);
      }
      if(kind!=='grille'&&kind!=='feed') eye(0,0,core?2.68:1.64,bio||core?blue:amber);
    });
  }
  function target(f) {
    const [x,y,base]=f.wp, id=f.id, core=id==='capital', bio=id==='jungle';
    const r=base*(f.open?1.5:1), col=core?cyan:bio?green:fire;
    const c=f.c;
    local(c,x,y,0,r/5);
    draw(f,f.m.socket); c.restore();
    if(core) petals(f);
    if(f.dy) return;
    const locked=!f.preview&&api.G?.wpE===f.e&&api.G.wpT>f.t;
    const wave=.5+.5*sin(6*f.t+(f.e.wob||0)), power=.61+.28*wave+(locked?.2:0);
    const beam=core?max(charge(f,'laser'),f.state.lzT>f.t?1:0):0;
    glow(f,col,x,y,1.92*r,1.92*r,power*.86);
    glow(f,core||bio?cyan:amber,x,y,.76*r,.76*r,.58+.3*wave);
    if(f.open||beam) {
      fx(f,plasma,x,y,.72+.22*sin(31*f.t),r/8,r/8,-2.3*f.t);
      glow(f,cyan,x,y,2.15*r,2.15*r,.36+.36*beam);
      glow(f,white,x,y,(1.85+1.8*beam)*r,.16*r,.65+.26*beam);
    }
    fx(f,sights[locked?2:core||bio?1:0],x,y,locked?1:.52+.26*wave,r/8);
    light(f,x,y,(f.open?6.2:4.5)*r,col,(f.open?1.65:0.95)*power+beam);
  }

  // Continuous belt motion by sliding the source rectangle a single pitch.
  // The same strip is reused at every odometer reading, even in reverse.
  function belt(length,h,step,tire=false,snow=false) {
    const strip=part(length+step+1,h+.6,()=>{
      box(-.5,0,length+step+1,h,'#0c1013');
      for(let x=0;x<length+step;x+=step) {
        const v=x+step*.42;
        if(tire) {
          for(let i=0;i<2;i++){
            const y=i?h:0;
            line([x,y,v,h*.5],i?'#303337':'#444641',step*.77);
            line([x-.13,y,v-.13,h*.5],'#b2a89185',.11);
          }
        } else {
          panel(x,.18,step*.86,h-.36,'#3b424c',.31,.15);
          for(const y of [.8,h-1.7]){
            box(x-.16,y,.94*step,.83,'#181d21');
            tube(x-.15,y+.24,step*.88,.23,steel);
          }
          box(x+.52,h*.31,step*.43,h*.38,'#1c2328');
          line([v,.4,v,h*.35,x+.78*step,h*.5,v,h*.65,v,h-.4],steel,.21);
          if(snow) frost(x,.26,step,h-.51,9);
        }
      }
    },.5,.3);
    return {length,h,step,strip};
  }
  const tire=belt(7.1,5.3,.99,true), caterpillar=belt(31.5,9.1,2.47), polar=belt(20,6.4,2.16,false,true);
  function tread(f,b,x,y,a=0) {
    const c=f.c,s=sprite(b.strip),w=b.length,h=b.h,alpha=c.globalAlpha;
    const u=(s.ox+((f.odo%b.step)+b.step)%b.step)*s.b,v=s.oy*s.b;
    local(c,x,y,a);
    if(f.burn<1) { c.drawImage(s.c,u,v,w*s.b,h*s.b,-w/2,-h/2,w,h); ++draws; }
    if(f.burn) {
      c.globalAlpha=alpha*f.burn;
      c.drawImage(s.ch||(s.ch=charTint(s)),u,v,w*s.b,h*s.b,-w/2,-h/2,w,h); ++draws;
    }
    c.restore();
  }
  // Machined mantlets turn with the turret. Barrels slide on their own axes.
  function smallGun(len,r,kind=0) {
    return part(len+1,r*6+1,()=>{
      tube(0,0,len,r*.67,iron);
      tube(.24,0,len*.59,r*1.17,titanium);
      for(let i=0;i<6;i++){
        const u=1+i*len*.077;
        for(const s of [-1,1]) oval(u,s*r*.54,r*.34,r*.23,black);
      }
      if(kind===1) for(let i=-1;i<=1;i++) tube(1,i*r,len-1,.36*r,steel);
      for(const x of [.2,len*.58,len*.8]) tube(x,0,.56,r*1.25,ram);
      tube(len-1.56,0,1.56,1.1*r,carbon);
      box(len-.4,-r,.34,2*r,black);
      if(kind===2) for(let i=0;i<3;i++) tube(len-3.5+i*.83,0,.52,r*1.68,iron);
    },.5);
  }
  function mount(col,r,heavy=false) {
    return part(2.8*r,2.8*r,()=>{
      bearing(0,0,r*1.12,iron,16);
      sides(()=>{
        panel(-.64*r,.52*r,1.13*r,.49*r,tone(col,-.27),.33,.17);
        vent(-r*.5,r*.62,r*.8,r*.24,5,col);
        bolts(-.38*r,.94*r,.32*r,.94*r,4,.11);
      });
      plate(mirror([-r*.88,.39*r,-.65*r,.73*r,.48*r,.73*r,.84*r,.49*r]),col,.3,0,54);
      box(-.61*r,-.7*r,.24*r,1.4*r,crimson);
      hatch(-.18*r,0,.46*r,col);
      if(heavy) glass(r*.49,0,r*.19,r*.38,false,2,true);
      else eye(.54*r,0,.22*r,red);
    });
  }
  function battery(f,x,y,a,top,bar,len,sep,recoil,kick,hot,size) {
    const c=f.c, r=f.dy;
    local(c,x,y,a);
    if(top) shade(f,top,.5,.85,.56);
    for(let i=-1;i<=1;i+=2) {
      const back=recoil*kick*(i>0?.91:1), v=sep*i;
      shade(f,bar,.67-back,v+.69,.49);
      draw(f,bar,-back,v);
      if(!sep) break;
    }
    if(top) draw(f,top);
    c.restore();
    if(!hot||r) return;
    for(let i=-1;i<=1;i+=2){
      const u=len-recoil*kick*(i>0?.91:1),v=sep*i;
      flash(f,x+u*cos(a)-v*sin(a),y+u*sin(a)+v*cos(a),a,size,hot);
      if(!sep) break;
    }
  }

  // 01 • Scorpion. The kingpin is the tractor's pivot. The tanker stays in
  // simulation space so neither a turn nor a recoil impulse moves the valve.
  const tanker=part(49,30,()=>{
    panel(-36,-9.9,40.4,19.8,'#574839',1.76,.42);
    sides(()=>{
      for(let x=-33;x<-5;x+=4) tube(x,9.45,3.8,.67,iron);
      pipe([-34,8.7,1,8.7,5,2,8,2],.72,steel);
      panel(-33,8.1,25,2.31,sand,.62);
      hazard(-32,8.87,23,.87,'#de9e42');
      vent(-2.99,5,7.93,2.63,9,steel);
      rack(-2.68,7.94,3,2,2.38,'#625749');
    });
    plate([-3,-4,3,-3.2,8,-2,8,2,3,3.2,-3,4],iron,.32);
    bearing(5.8,0,3,steel,10); dome(5.8,0,1.28,iron);
    tube(-35,0,32.2,8.25,sand);
    sides(()=>{
      for(let j=0;j<3;j++) {
        const x=-30+j*9.1;
        line([x,6.21,x+7.14,6.21],'#fff3d169',.15);
        bolts(x,6.54,x+7.2,6.54,9,.1);
      }
    });
    wear(-33,-7.2,28,14.4,243);
    for(const x of [-33.1,-27.6,-20,-11.9,-5.67]){
      tube(x-.15,0,1.26,8.43,iron);
      tube(x,0,.84,8.58,steel);
      for(const y of [-6,6]) panel(x-.21,y-.58,1.3,1.07,iron);
    }
    box(-25.87,-8,1.77,16,'#bd2018cd'); box(-23.61,-8,.44,16,'#eed393ce');
    panel(-29,-1.58,23,3.16,iron,.35,.17);
    mesh(-28.5,-1.29,22,2.58,.49);
    for(const y of [-1.5,1.5]) {
      tube(-28.79,y,22.2,.17,steel); bolts(-28.7,y,-7,y,11,.13);
    }
    for(const x of [-26.69,-19.05,-10.96]){
      line([x,-7.09,x,7.09],'#2d170e6f',.21);
      for(let i=0;i<6;i++){
        const y=rnd()*13-6.5;
        poly([x,y,x+.55+rnd()*1.4,y+.14,x,y+.29],'#69330f6e');
      }
    }
    for(const x of [-21,-10]) hatch(x,0,1.86,sand);
    sides(()=>{
      at(-15.7,4.81,PI/4,()=>{
        panel(-1.89,-1.89,3.78,3.78,'#ffca4b');
        box(-1.45,-1.45,2.9,2.9,crimson);
        at(0,0,-PI/4,()=>poly([-1,.5,-.71,-.35,-.27,.07,.15,-1.32,1,.32,.61,.91,-.61,.91],amber));
      });
      pipe([-34,1,-34,5.6,-31,6.7,-28.9,6.7],.52,fire);
      pipe([-34,3,-30.47,3,-30.47,4.7,-26.8,4.7],.31,amber);
      vent(-35.48,5.9,4.3,2.45,6,iron);
    });
    bearing(-34,0,4.89,brass,10);
  },39,15,true);
  const tractor=part(36,34,()=>{
    sides(()=>{
      tube(23,7.96,10,1.2,iron); tube(26,7.96,6.52,.64,steel);
      plate([28.6,15.2,31,9.6,31.51,0,36.7,0,33.7,8.84,30.83,15.61],iron,.38,0,29);
      plate([30.3,14.66,35.67,0,37.3,0,31.56,14.96],steel,.18);
      for(let j=0;j<5;j++){
        const y=1.56+j*3,x=36.03-y*.38;
        at(x,y,.32,()=>{
          plate([-.81,-1.28,3.71,0,-.81,1.28],steel,.21,0,6);
          line([-.54,0,3,0],rim,.18);
          poly([1.7,-.56,3.78,0,1.7,.56],crimson);
          bolts(-.36,-.61,-.36,.61,2,.15);
        });
      }
    });
    plate(mirror([7,8.5,9.5,11.2,24.67,11.2,29.7,8.6,30.56,0]),sand,.48,2,212);
    sides(()=>{
      plate([8,8.7,17,8.42,19,11.2,25,10.84,27.6,9.68,27.6,11.54,9.57,11.78],sand,.24);
      plate([19,8.94,23.55,8.69,26,7.1,29,7.2,27.9,9.46,22,10.89],sand,.21,2,23);
      line([19.33,8.82,21,10.61],crimson,1.64);
      glass(24.5,4.37,1.27,3.71,false,2,true);
      tube(22.8,4.16,.47,3.99,iron);
      lamps(28.9,8.34,1.04);
      vent(26.46,1.1,2.72,4.83,5,iron);
      groove([8,4.43,12,4.43,15.7,8.21,19,8.21]);
      bolts(10,10.3,18.41,10.3,6,.14);
      pipe([11,8.24,8.5,9.61,8.5,12.5],.83,steel);
      bearing(8.5,12.5,1.82,steel); circle(8.5,12.5,1.19,black,rim,.18);
      arc(8.5,12.5,.97,-1.2,1.8,rust,.28);
    });
    hatch(11,-6.48,2.17,sand);
    for(let i=0;i<3;i++){
      const x=10.51+i*2.52;
      panel(x,5.05,2.32,3.42,'#827754',.5,.16);
      box(x+.9,5,.38,3.61,shadowInk);
    }
    bearing(17,0,5.61,iron,16);
    stencil(17.4,-7.37,'09',3.24,'#f6e9cae1',0);
    chevron(26.5,0,3,.95);
  },-5,17,true);
  const hmg=mount(sand,4.42), mgBar=smallGun(13.42,.67);
  const axles=[-29.9,-21.68,-13.46,13.33,22.23];
  function scorpion(f) {
    const c=f.c,q=f.dy?-.22*f.dy:clamp(f.p?.wheelSteer??f.p?.steerAngle??0,-.46,.46)*.36;
    shade(f,tanker,1.08,1.64,.6);
    for(let d=-1;d<=1;d+=2) for(let j=0;j<3;j++) tread(f,tire,axles[j],d*11.94);
    draw(f,tanker);
    for(let d=-1;d<=1;d+=2) salvo(f,.9,d*10.32,6,4.4,f.rocket);
    local(c,5.8,0,q); c.translate(-5.8,0);
    shade(f,tractor,1.17,1.78,.55);
    for(let d=-1;d<=1;d+=2) {
      tread(f,tire,axles[3],d*12.1); tread(f,tire,axles[4],d*12.1,q*1.48);
    }
    draw(f,tractor);
    c.restore();
    const cq=cos(q),sq=sin(q);
    if(!f.dy) for(let d=-1;d<=1;d+=2) {
      const heat=f.rush*(.85+.15*sin(38*f.t+d));
      const ex=5.8+2.7*cq-12.5*d*sq, ey=2.7*sq+12.5*d*cq;
      glow(f,fire,ex,ey,3.6,3.6,heat);
      glow(f,amber,5.8+1.0*cq-12.5*d*sq,1.0*sq+12.5*d*cq,5.2,1.35,heat*.72);
      glow(f,amber,5.8+23.1*cq-8.34*d*sq,23.1*sq+8.34*d*cq,3.2,2.4,.28+f.night*.56);
      light(f,ex,ey,13,fire,heat*.82);
    }
    battery(f,5.8+11.2*cq,11.2*sq,f.dy?.61*f.dy:f.aim,hmg,mgBar,13.42,1.53,
      max(f.kick,f.aux),.83,f.hot,1.04);
  }

  // The rotor, its blur and its hub are independently instanced. Wrecks use
  // asymmetric fractured roots instead of a stopped, intact disc.
  function rotor(n,shape,broken=false) {
    return part(35,35,()=>{
      for(let j=0;j<n;j++) at(0,0,TAU*j/n,()=>{
        if(broken) {
          const l=j%3===1?11.7:3.89+rnd()*4.5;
          plate([.5,-.6,l,-.9,l-.66,.02,l+.57,.25,l-.91,.79,1,.61],iron,.16);
          line([l,-.89,l-.67,.03,l+.41,.23],rim,.18);
        } else if(shape===5) {
          for(let i=1;i<8;i++) arc(0,0,4+i*1.64,-.24,-.04,'#b5d7e014',1.66);
          plate([1,-.28,4,-.63,13.67,-.51,16,-1.34,15.76,-.31,14,.46,3,.49],carbon,.11);
          line([4,-.59,13.78,-.5,15.88,-1.27],steel,.11);
          line([14.21,-.52,14.58,.05],amber,.43);
          tube(1.13,0,1.78,.42,titanium);
        } else {
          const prop=shape===4;
          plate(prop?[.53,.37,6,-1.39,11,-1.31,16,1.74,13,1.7,9,.4,6,.56,2,1.31]:
            [1.11,-1.34,10,-4.8,15,-3.69,15.7,.21,11.76,2.28,4.97,2.7,1.12,1.22],
            prop?iron:titanium,.28,0,9);
          if(prop) line([13.7,.46,13.09,1.48],amber,.74);
          else groove([2,0,11,-2,15,-1.64],.36);
        }
      });
      bearing(0,0,shape===5?1.28:3.1,steel); dome(0,0,shape===5?.63:1.9,iron);
    });
  }
  const disc=part(34,34,()=>{
    circle(0,0,16,'#8eb1cd12','#c6deef36',.15);
    for(let j=0;j<31;j++) circle(0,0,1+j*.49,null,j%2?'#aaccdd0e':'#141c2823',.21);
    for(let j=0;j<5;j++) arc(0,0,15.42,j*TAU/5,j*TAU/5+.8,'#cfdeed45',.33);
  });
  const mainRotor=rotor(5,5),fanRotor=rotor(4,0),propRotor=rotor(4,4),tailRotor=rotor(9,0),
    splitRotor=rotor(5,5,true),splitProp=rotor(4,4,true);
  function spin(f,p,x,y,r,a,aspect=1,opacity=.82) {
    const c=f.c, s=r/16;
    local(c,x,y,0,s*aspect,s);
    if(!f.dy) fx(f,disc,0,0,.84,1,1,a*.31,false);
    c.rotate(f.dy?x*.17+y*.03+(1-f.dy)**2*17:a);
    c.globalAlpha*=f.dy?1:opacity;
    draw(f,f.dy?(p===mainRotor?splitRotor:splitProp):p);
    c.restore();
  }

  // 02 • Viper Ace
  const viperHull=part(69,40,()=>{
    sides(s=>{
      plate([-32.3,.41,-35.4,9.31,-40.8,9.02,-39.8,4.1,-41,.84],iron,.26,1,24);
      line([-39.62,6.26,-34.44,6.51],crimson,1.46);
      groove([-38.2,1,-38.6,8.4]);
      plate([-7,4,4.57,4,1,18.13,-5.68,18.13],moss,.25,1,61);
      groove([-4.34,5,-4,17.8]); bolts(-4.62,5,-4.28,17.5,9,.11);
      tube(-5.82,17.64,8.1,.67,iron); eye(2,17.64,.53,s<0?red:green);
      for(let j=0;j<4;j++) store(-4.98+(j%2)*.74,8.46+j*1.36,10.17,.54);
      tube(-6.7,14.89,10.17,1.91,'#475147');
      for(const x of [-5,-.4,2.31]) tube(x,14.89,.44,1.98,steel);
      at(3.75,14.89,0,()=>{
        oval(0,0,1.48,2.11,roll(0,2.11,steel),black,.18);
        oval(0,0,1.27,1.88,iron);
        for(let j=-2;j<=2;j++){
          const n=5-abs(j);
          for(let i=0;i<n;i++) oval((i-(n-1)/2)*.46,j*.65,.19,.28,black,rim,.06);
        }
      });
    });
    plate(mirror([-40.6,.86,-33.9,1.65,-15,2.57,-5.46,3.86]),'#52604f',.28,1,77);
    line([-35,0,-12,0],sun,.22);
    for(const x of [-32,-26,-20]) { chevron(x,0,3.5,1.8); groove([x-.6,-1.5,x-.6,1.54]); }
    oval(-38,0,2.67,4.4,roll(0,4.3,steel),black,.22);
    oval(-38,0,2.25,3.93,black);
    plate(mirror([-16.2,1.35,-10,5.67,-4,7.21,5.3,6.7,14,5.38,20.64,3.52,23,0]),
      '#56634b',.32,1,164);
    sides(()=>{
      plate([-14.44,3.46,-7,2.11,3.14,3.31,4.57,5.99,.42,7.15,-8.13,6.95,-11,5.49],iron,.29,1,32);
      tube(-9.7,4.87,11.76,1.89,'#535d4b');
      at(-11.96,3.82,.36,()=>{
        soot(0,0,3,1.38); nozzle(0,0,3.68,1.62);
      });
      vent(-7.2,3.78,3.86,2.04,7,titanium);
      oval(2.56,4.97,.95,1.7,black,steel,.31);
      line([2.67,3.75,2.62,6.03],steel,.18);
      panel(-13.54,5.77,3.8,1.57,iron); vent(-13.15,5.98,2.89,1.12,5,brass);
      pipe([-12,1.83,-9,3.34,-7.94,4.27],.29,fire);
      plate([3.02,4.16,10,3.8,16,2.92,17.71,4.38,8.41,6.11,4.44,6.29],moss,.21,1,29);
      for(let j=0;j<5;j++) line([4.85+j*.78,4.76,5.17+j*.78,5.8],'#f7f2da',.31);
      line([4.56,5.57,8.8,4.83],'#f7f2da',.26);
      // Painted jaw with two opposing ranks of teeth.
      at(16.01,3.49,-.32,()=>{
        poly([0,-.22,2.48,-1.37,6.71,-1.09,5.52,.68,1.57,1.07],crimson,'#1d1510',.17);
        poly([.67,0,3,-.84,6.08,-.79,5.23,.34,1.58,.73],black);
        for(let j=0;j<5;j++){
          const x=1.57+j*.89,y=.58-j*.08;
          poly([x,y,x+.68,y,x+.24,y-.72],'#ffeec7');
          poly([x+.21,-y-.3,x+1,-y-.3,x+.51,-y+.41],'#fff2ca');
        }
      });
      poly([16.64,1.68,18.52,1.09,19.29,1.68,17.71,2],amber,black);
      circle(18.25,1.52,.32,red,black);
    });
    bearing(-12,0,4.28,iron);
    plate(mirror([1.45,2.7,5,4.42,10.42,4.18,15.87,3.48,18,0]),iron,.28);
    glass(6.49,0,3.94,3.76,true,1,true); glass(13.35,0,3.44,3.31,true,1,true);
    line([9.48,-3.7,10.39,0,9.48,3.7],steel,.42);
    bearing(-1,0,2.86,iron);
  },43,20,true);
  const swash=part(9,9,()=>{
    bearing(0,0,2.14,steel,10);
    for(let j=0;j<5;j++) at(0,0,j*TAU/5,()=>{
      tube(1.39,0,1.92,.49,steel); tube(2.65,0,.48,.56,iron); eye(1.57,0,.21,amber);
    });
    dome(0,0,1.21,iron);
  });
  const chin=part(6,5,()=>{ dome(0,0,1.62,ram); eye(.51,-.17,.76); eye(.31,.88,.29,red); });
  const chinBar=smallGun(6.75,.54);
  function viper(f) {
    hull(f,viperHull);
    const a=f.p?.rotorPhase??f.t*26;
    spin(f,tailRotor,-38,0,3.8,-a*2.07,.54);
    battery(f,18.98,0,f.dy?1.29*f.dy:.18*sin(1.7*f.t),chin,chinBar,6.75,0,f.kick,.68,f.hot,.74);
    if(!f.dy) {
      glint(f,6,-1.29,1.45); glint(f,13,-1,1.13); nav(f,2,17.64);
      for(let d=-1;d<=1;d+=2) {
        const hot=max(f.p?.dash||0,f.state.dashT>f.t?1:charge(f,'dash'));
        glow(f,fire,-12,d*6.54,4.3,2.69,hot);
        glow(f,amber,-12.68,d*4.07,3.41,1.67,.52);
        salvo(f,3.8,d*14.9,3.31,2.31,f.rocket);
        light(f,-13,d*6.5,13,fire,hot*.76);
      }
    }
    spin(f,mainRotor,-1,0,31,a,1,.69);
    local(f.c,-1,0,f.dy?-.6:a); draw(f,swash); f.c.restore();
  }

  // 03 • Leviathan. The corner fingers follow the rounded perimeter.
  function skirt() {
    function finger(x,y,a) {
      at(x,y,a,()=>{
        poly([-.99,-2.46,1.08,-2.46,1.28,1.78,.86,2.44,-.83,2.44,-1.28,1.78],
          grad(0,-2.4,0,2.48,'#111722','#3e4750','#262c30','#101419'),black,.21);
        line([-.87,-1,-.97,1.67,-.77,2.24],'#74788199',.17);
        groove([-.21,-1.64,.05,.55,.08,1.63],.17);
      });
    }
    ink.beginPath(); ink.roundRect(-41,-21.2,76,42.4,10); finish('#13171c',black,.26);
    sides(()=>{
      for(let i=0;i<24;i++) finger(-30.7+2.36*i,19.65,0);
      for(let i=0;i<=4;i++){
        finger(33.71,i*2.32,-PI/2); finger(-38.74,i*2.32,PI/2);
      }
      for(let i=1;i<=6;i++){
        const a=i*PI/14;
        finger(24.43+sin(a)*9.31,10.34+cos(a)*9.31,-a);
        finger(-29.51-sin(a)*9.31,10.34+cos(a)*9.31,a);
      }
    });
  }
  const lcac=part(83,47,()=>{
    skirt();
    plate(mirror([-39,7,-30,17.93,23,17.93,31.4,12,32,0]),'#788490',.43,3,621);
    panel(-22.58,-9.23,40.7,18.46,iron,1.1,.38);
    mesh(-21.66,-8.53,38.78,17.06,.97);
    sides(()=>{
      for(let i=0;i<9;i++){
        const x=-20.99+i*4.28;
        panel(x,.29,4.01,7.73,'#454f57',.16,.15);
        tube(x+.17,6.73,3.76,.19,steel);
        circle(x+1.81,7.39,.47,black,steel,.21);
        line([x+.66,1.48,x+3.73,1.48],'#beccd566',.23);
        if(i>7) continue;
        // Individual shoulder pads, helmets and packs in the sheltered well.
        at(x+1.82,4.91+rnd()*.83,rnd()*.83-.43,()=>{
          oval(-.26,.22,1.83,1.81,shadowInk);
          panel(-1.63,-1.25,2,2.5,'#5a583d');
          for(const y of [-1.15,1.15]) dome(.15,y,.66,moss);
          tube(.06,.93,2.51,.18,black);
          dome(.31,0,1.07,'#697452'); box(1.05,-.46,.34,.92,black);
        });
      }
      hazard(-21.72,8.24,36,.76,'#b79d64');
      panel(-23,9.23,24.51,7.93,iron,.76,.24);
      for(let x=-20;x<-3;x+=5.41) {
        panel(x,9.66,5.24,6.98,titanium,.47,.23);
        vent(x+.5,10.52,4.18,4.46,6,steel);
      }
      tube(-18,17.25,38,.27,rim); bolts(-17.8,17.26,19.73,17.26,17,.17);
      box(22.86,0,2.13,15.33,crimson); box(25.43,0,.44,14.24,ice);
      oval(-33,11,9.61,9.61,roll(11,9.61,steel),black,.38);
      circle(-33,11,8.49,black,rim,.26);
      tube(-43.01,11,4.4,1.39,iron);
      panel(-42.88,5.2,1.54,11.6,steel);
      line([-42.21,6.13,-42.21,15.91],crimson,.53);
      pipe([-31.4,4.81,-33.5,1.7,-37,1.7],.52,fire);
    });
    bearing(-37,0,4.63,iron);
    stencil(-26.9,0,'07',4,'#f7f3da',0);
    rack(3.64,10.27,5,2,2.72,ram,.409);
    plate([4.47,-10.41,6.62,-16.71,18,-17,22.53,-14.94,22.53,-10.66,18,-9.23,7,-9.3],
      titanium,.37,3,45);
    glass(20,-13.08,1.44,3.08,false,4,true);
    panel(7,-16.04,10.96,6.22,steel,.86,.22);
    hatch(15.36,-13.04,2,titanium);
    tube(8.09,-12.99,4.47,.33,iron); bearing(10.39,-13,1.32);
    at(10.39,-13,.24,()=>{panel(-.62,-4.02,1.24,8.04,rim);box(-.61,-3.57,.28,7.14,cold);});
    panel(26.01,-10.65,9.63,21.3,iron,.87,.28);
    for(let i=-7;i<=7;i++) tube(26.61,i*1.25,8.69,.55,titanium);
    sides(()=>{
      tube(24.51,10.23,9.8,.74,steel); tube(28.62,10.23,5.69,.83,iron);
      hazard(27.61,8.93,7.42,.98); lamps(34,7.12);
      bolts(32.91,1.51,32.91,8.41,6,.14);
    });
    bearing(20,0,5.24,iron,12);
  },45,23.5,true);
  const stator=part(21,21,()=>{
    circle(0,0,8.53,null,steel,.36);
    for(let j=0;j<7;j++) at(0,0,j*TAU/7,()=>{
      plate([1.76,-.29,8.38,-.9,8.42,-.31,1.76,.23],titanium,.11);
      arc(0,0,9.02,-.16,.15,j%2?crimson:rim,.49);
    });
    bearing(0,0,2.16); dome(0,0,1.31,titanium);
  });
  const spray=part(52,12,()=>{
    for(let i=0;i<380;i++){
      const x=rnd()*48-24,y=(rnd()-.5)*9*(.57-x*.016);
      oval(x,y,1.61*rnd(),.67*rnd(),i%2?'#aacfe433':'#ebfcff67');
    }
  });
  const bow=mount(titanium,4.81,true),bowBar=smallGun(14.46,.79);
  function leviathan(f) {
    const sea=f.preview||(!f.dy&&api.seaIn?.(f.x,f.y)>0);
    if(!f.dy&&(sea||f.e.moving)) for(let d=-1;d<=1;d+=2) {
      const reach=f.preview?.89:1.37;
      fx(f,spray,(f.preview?-10:-17)+sin(f.t*4)*3,d*21.68,sea?.68:.29,reach,.94,d*-.061);
      fx(f,spray,35,d*9,.54,.53,.82,-PI/2);
    }
    hull(f,lcac);
    for(let d=-1;d<=1;d+=2){
      spin(f,fanRotor,-33,d*11,8.29,d*f.t*24,1,1);
      draw(f,stator,-33,d*11);
      if(!f.dy) glow(f,amber,34,d*7.12,3.45,3.45,.24+.61*f.night);
    }
    salvo(f,10.44,12.99,9,5,max(.14,f.rocket));
    battery(f,20,0,f.dy?-.84*f.dy:f.aim,bow,bowBar,14.46,1.53,max(f.kick,f.aux),1.31,f.hot,1.18);
  }

  // 04 • Goliath
  function brick(x,y,w,h,col) {
    panel(x,y,w,h,tone(col,-.32),.37,.17);
    plate([x+.14,y+.38,x+w-.72,y+.17,x+w-.19,y+h-.43,x+.48,y+h-.21],col,.17,0,8);
    poly([x+.21,y+.45,x+w-.72,y+.18,x+w-.59,y+1,x+.31,y+1.39],'#e3efff30');
    line([x+.58,y+h-.51,x+w-.23,y+h-.77],'#101c295c',.33);
    bolts(x+.66,y+.87,x+.93,y+h-.68,2,.17);
    groove([x+w-.86,y+.72,x+w-.61,y+h-.82]);
  }
  function siegeBarrel(heavy) {
    const end=heavy?47.6:43.2, r=heavy?2.31:1.58;
    return part(44,12,()=>{
      tube(5,0,end-5,r*.77,iron);
      if(heavy) sides(()=>{
        tube(7,3.26,13.71,1.31,titanium);
        tube(13.47,3.26,10.43,.71,steel);
        tube(19,3.26,1.41,1.38,iron);
        panel(23,-.63,1.4,4.91,steel);
      });
      tube(7,0,17.8,r*1.24,heavy?steel:titanium);
      for(let j=0;j<7;j++) tube(13.77+j*1.47,0,.64,1.33*r,iron);
      tube(24.13,0,6.28,r*1.17,iron);
      tube(24.78,0,4.92,r*1.23,titanium);
      tube(30.96,0,end-37,r*.93,titanium);
      for(const x of [31.02,end-9.47,end-8.71]) tube(x,0,.55,r,iron);
      tube(end-9.07,0,.51,r,crimson);
      tube(end-6.5,0,6.5,1.39*r,iron);
      if(heavy){
        for(const x of [end-5.4,end-2.36]){
          panel(x,-3.86,1.71,7.72,ram,.43,.22);
          tube(x,0,.51,3.64,steel);
          for(const y of [-2.65,2.65]) oval(x+1,y,.42,.79,black);
        }
      } else {
        for(let i=0;i<3;i++){
          const x=end-5.43+1.58*i;
          panel(x,-1.91,1.06,3.82,black,.21);
          line([x+.97,-1.71,x+.97,1.71],steel,.16);
        }
      }
      tube(end-.74,0,.74,r*1.37,carbon);
    },-4.46);
  }
  const goliathHull=part(72,47,()=>{
    plate(mirror([-35,12,-31,16,21,16.12,28.13,13.64,32.67,8.68,33,0]),'#646e77',.59,3,453);
    panel(-34.6,-10,14,20,ram,1.08,.31);
    sides(()=>{
      for(const u of [-33.88,-.47]) {
        plate([u,12.1,u+27.78,12.1,u+30.2,16,u+28.3,19.4,u+2,19.4,u,17.2],iron,.39,3,54);
        for(let i=0;i<6;i++){
          const x=u+.86+i*4.61;
          brick(x,13.33,4.38,4.69,i===4?iron:titanium);
          bolts(x+.61,18.61,x+3.48,18.61,3,.13);
        }
        hazard(u+2.71,18.41,7.91,.61,'#b99556');
      }
      panel(-3.7,15.3,5.65,4.84,ram,.6,.25); hatch(-.99,17.57,1.78,steel);
      vent(-33.57,4.6,11.83,4.47,10,titanium);
      soot(-29.54,6.78,6,2);
      nozzle(-35.4,6.71,3.14,2.11,true,fire);
      tube(-34,11.09,10.8,1.89,iron);
      for(const x of [-32.67,-26.23]) tube(x,11.09,.72,2.02,steel);
      tube(-30.61,11.09,.74,1.94,crimson);
      plate([10,0,28,0,31.87,6,27,13,10,12.9],titanium,.35,3,42);
      box(12,0,2.13,13.03,crimson); box(14.62,0,.44,12.91,rim);
      hatch(16.89,9.89,2.28,titanium);
      for(let j=0;j<3;j++) brick(25.74-j*.78,j*3.68+.41,5.44,3.37,titanium);
      lamps(29.82,9.82);
      tube(18,12.19,8.78,.34,iron);
      bolts(21,11.12,25,11.12,5,.14);
    });
    panel(-35.3,-4.79,10.39,9.58,iron,.81,.34);
    bearing(-31,0,4.67,iron);
    bearing(-4,0,12.91,iron,22);
    bearing(20,-6,3.69,iron);
    hatch(20.83,5.12,2.81);
    stencil(22.32,9.7,'44',2.31,ice,0);
  },37,23.5,true);
  const goliathTop=part(38,32,()=>{
    plate(mirror([-20.49,9.57,-12,13.13,1.91,13.91,8,12.14,13.59,6.12,13.59,0]),iron,.55,3,246);
    panel(-21.1,-8.77,5.54,17.54,iron,.81,.27);
    mesh(-20.44,-8.32,4.4,16.64,.66);
    for(let i=-2;i<=2;i++) tube(-21,i*3.61,5,.29,steel);
    plate(mirror([-16,7.61,-9,11.02,3.64,10.28,10.9,6.88,10.9,0]),'#818992',.44,3,169);
    sides(()=>{
      for(let j=0;j<4;j++) brick(-13.28+j*4.2,9.7,4.09,3.43,steel);
      plate([2.8,7.93,9.73,5.49,12,7.63,7.26,12.24,3.58,12.53],titanium,.27,0,28);
      for(let j=0;j<4;j++) {
        const x=3.84+j*1.45;
        at(x,10.31-j*.81,.67,()=>{
          tube(-.72,0,3.16,.6,iron); oval(2.31,0,.41,.63,black,steel,.18);
        });
      }
      panel(6.51,1.39,6.92,4.33,iron,.72,.29);
      tube(8.54,3.57,4.18,1.68,titanium);
      vent(-14.66,2.6,3.62,4.34,6,iron);
    });
    box(-2.86,-10.94,2.2,21.88,crimson); box(-3.63,-10.94,.39,21.88,ice);
    hatch(-7.97,5.28,3.37,titanium);
    bearing(-7.48,-4.71,4.08,iron,12);
    dome(-7.48,-4.71,2.86,titanium); tube(-8.87,-4.71,2.78,.34,iron);
    panel(-.39,-7.65,5.83,5.91,ram,.76,.23);
    dome(2.47,-4.76,2.31,iron); eye(3.41,-4.76,1.22); eye(1.33,-4.76,.48,red);
    stencil(2.77,4.26,'IV',4.1,ice,0);
    vent(-13.42,-1.04,7.72,2.08,8,steel);
    bolts(-12.73,1.37,-5.75,1.37,7,.13);
  },22);
  const twinBar=siegeBarrel(false), mgTop=mount(iron,2.86), coax=smallGun(9.67,.48);
  function goliath(f) {
    shade(f,goliathHull,1.43,2.29,.6);
    for(let d=-1;d<=1;d+=2){
      tread(f,caterpillar,-19.84,d*18); tread(f,caterpillar,16.68,d*18);
    }
    draw(f,goliathHull);
    battery(f,20,-6,f.dy?-1.34*f.dy:f.aim2,mgTop,coax,9.67,0,f.aux,.86,f.aux,.91);
    battery(f,-4,0,f.dy?.62*f.dy:f.aim,goliathTop,twinBar,43.2,3.57,f.kick,3.86,f.aux>.15?0:f.hot,1.98);
    if(!f.dy) for(let d=-1;d<=1;d+=2) {
      glow(f,amber,29.82,d*9.82,4,3,.24+.74*f.night);
      glow(f,fire,-34.97,d*6.71,4.4,2.69,.3+.67*f.rush);
    }
    barrier(f,43);
  }

  // 05 • Glacier
  const ski=part(24,11,()=>{
    plate([-10.59,2.21,-8.9,1.81,8,1.81,10.67,2.7,9.03,4.61,-10.17,4.61],ice,.27,4,26);
    plate([-10,-4.2,9,-4.2,10.4,-2.16,-10.64,-2.16],steel,.22,4,19);
    for(const x of [-7.58,5.42]) {
      panel(x,-4.47,2.18,2.41,cold); box(x+.94,1.96,.78,2.46,crimson);
    }
    bolts(-9.8,3.77,8.66,3.77,12,.16);
    frost(-9.7,2.17,18.91,1.53,42);
  });
  const glacierHull=part(74,41,()=>{
    sides(()=>{
      for(const x of [-23,23]) {
        for(const u of [-4.78,1.21]) {
          panel(x+u,11.41,3.77,7.48,iron,.53,.3);
          at(x+u+1.97,14,PI/2,()=>tube(0,0,5.4,.89,steel));
        }
        tube(x-7.94,16.11,15.78,.89,titanium);
      }
      plate([21.83,15.84,27,2.17,32.37,0,28.2,16.52,24.58,19.51],steel,.37,4,94);
      line([32,0,27.86,16.81,25,19.22],ice,1.06);
      plate([25.27,16,27.32,.01,32.31,.01,28.2,16.52],iron,.34,0,53);
      line([30.69,.1,26.85,15.97],cold,.82);
      line([29.91,0,26.12,15.71],rim,.26);
      bolts(29.41,1,26.11,15,9,.21);
      for(let j=0;j<7;j++){
        const u=31.79-j*.66,v=j*2.57;
        plate([u-1,v,u+1.17,v+.56,u+.43,v+2,u-1.36,v+2.18],titanium,.17);
        frost(u-1,v,1.5,1.83,9);
      }
    });
    plate(mirror([-32.56,9.86,-28.41,15.23,16.49,15.41,26.37,12.41,28,0]),ice,.49,4,271);
    sides(()=>{
      vent(16.69,5.76,7.48,6.21,9,titanium);
      plate([13.43,1,25.98,1.14,25.79,4.86,15.49,4.86],steel,.21,4,24);
      bolts(15.42,3.97,25.13,3.97,8,.13);
      lamps(25.81,10.82);
      tube(-31.43,12.49,8.48,1.71,titanium);
      nozzle(-34,12.49,3.17,1.67);
      box(-24,11,.71,3,crimson);
      panel(-19.63,10.43,26.74,6.36,'#54789a',1.21,.31);
      rack(-18.8,10.92,8,2,2.61,steel);
      vent(2.95,11.39,3.47,4.44,5,steel);
      frost(-18,16.28,25,.58,35);
      groove([-31,1.37,-16,1.37,-16,8,-11,9]);
    });
    panel(-31.51,1.83,12,10.21,steel,.72,.32);
    hazard(-30.65,2.08,9.66,.91);
    for(let j=0;j<5;j++) tube(-22.43,4.51+j*1.19,3.53,.48,brass);
    bearing(-26,7,4.33,iron);
    bearing(-22,-8,4.14,cold); vent(-30.41,-9.42,3.81,6.66,6,steel);
    bearing(2,0,12,iron,16);
    frost(-28,-14,52,27,197);
  },38,20.5,true);
  const radar=part(9,15,()=>{
    bearing(0,0,2.31);
    panel(-2.27,-6.86,4.54,13.72,ice,.73,.22);
    for(let i=0;i<4;i++) {
      const y=-6.12+i*3.1;
      panel(.03,y,1.89,2.85,cold);
      mesh(.37,y+.33,1.23,2.19,.37);
    }
    tube(-1.19,0,1,.45,iron); eye(-1.08,-5.38,.56,red);
  });
  const glacierTop=part(33,25,()=>{
    plate(mirror([-15.51,7.72,-11.42,11.63,7.83,11.62,12.61,7.46,12.61,0]),titanium,.41,4,127);
    plate(mirror([-13,6.9,-9.31,10.36,5.42,10.36,10.16,5.66,10.16,0]),ice,.37,4,143);
    box(-.71,-10.29,2.01,20.58,cold); box(2.14,-10.29,1.31,20.58,crimson);
    sides(()=>{
      hatch(-6.54,5.39,3.29,steel);
      panel(4.48,5.61,4.14,3.81,ice,.44,.22);
      glass(7.57,7.51,.5,1.32,false,1,true);
      tube(7.91,3.32,5.23,1.74,steel);
      vent(-14.47,1.39,2.64,5.57,4,steel);
      frost(-10.13,9.51,16.17,1.03,27);
    });
    panel(-10.3,-1.69,7.4,3.38,'#647889',.3);
    stencil(-6.59,0,'03',2.9,white,0);
    panel(4.32,-2.43,8.37,4.86,steel,.46,.31);
    hazard(5,-1.86,6.66,.81);
  },17);
  const polarPods=[[13,-23.8],[13,17.4],[-33,-23.8],[-33,17.4]], howitzer=siegeBarrel(true);
  function glacier(f) {
    const c=f.c;
    shade(f,glacierHull,1.47,2.21,.63);
    for(const [x,y] of polarPods) {
      const d=y>0?1:-1, pivot=x>0?1:-1;
      const a=f.dy?d*pivot*.21*f.dy:(f.p?.wheelSteer||0)*pivot*.29+.024*sin(f.odo*.69+y+x);
      local(c,x+10,y+3.2,a,1,d);
      tread(f,polar,0,0); draw(f,ski); c.restore();
    }
    draw(f,glacierHull);
    local(c,-22,-8,f.dy?1.37:f.t*2.2);
    shade(f,radar,.64,.87,.46); draw(f,radar); c.restore();
    for(let d=-1;d<=1;d+=2){
      salvo(f,-8.32,d*13.53,14,5.3,f.rocket);
      if(!f.dy) glow(f,amber,25.81,d*10.82,3,3,.32+.62*f.night);
    }
    battery(f,2,0,f.dy?.68*f.dy:f.aim,glacierTop,howitzer,47.6,0,f.kick,5.31,f.hot,2.58);
  }

  // Walker joints. Upper and lower links span [0,16] before projection.
  function links(titan) {
    const col=titan?titanium:moss, trim=titan?crimson:'#9aaf4d';
    const upper=part(20,12,()=>{
      tube(0,0,16,3.36,iron);
      sides(()=>{
        tube(.6,3.57,13.83,.82,steel); tube(.7,3.57,6.63,1.06,iron);
        pipe([2,4.66,10.33,4.66,13.4,3],.39,brass);
      });
      plate(mirror([0,2.39,3,4.23,8.71,4.22,13.69,2.39,16.22,2]),col,.36,titan?3:1,93);
      box(5.61,-4.09,1.32,8.18,trim); vent(8,-1.9,3.94,3.8,5,steel);
      bolts(1,-2.1,5,-3.13,4,.19); bolts(1,2.1,5,3.13,4,.19);
    },2);
    const lower=part(20,11,()=>{
      tube(-.31,0,16.61,2.16,ram);
      sides(()=>{
        tube(.43,2.1,13.84,.85,rim); tube(.51,2.1,6.07,1.17,iron);
        tube(5.62,2.1,1.26,1.23,steel);
        tube(10.42,2.1,4.32,1.27,col);
        for(let i=0;i<3;i++){
          const x=i*1.78+10.1;
          plate([x,2.17,x+2.71,4.44,x+1.85,2.14],iron,.17);
        }
      });
      plate(mirror([0,1.1,1.73,2.21,7.8,2.28,10,1.14,15,1.26]),col,.3,0,31);
      chevron(5.61,0,2,2,trim); bolts(1.72,0,4.78,0,3,.19);
    },2);
    const knee=part(13,13,()=>{
      bearing(0,0,5.27,col,10);
      dome(0,0,3.77,iron);
      panel(-2.47,-1.61,4.94,3.22,col,.86,.29);
      tube(-2,0,4,.56,steel);
      arc(0,0,4.2,.78,2.34,trim,.46);
    });
    const foot=part(30,16,()=>{
      plate(mirror([-11,4.12,-8.51,6.86,6.07,6.87,10,4.34,10,0]),ram,.55,0,123);
      for(let i=-1;i<=1;i++) at(6,i*4,i*.16,()=>{
        plate([0,-1.84,4.12,-1.76,i?7.61:9,0,4.12,1.76,0,1.84],steel,.29,0,14);
        panel(.1,-1.38,4.67,2.76,col,.54,.19);
        line([4.91,0,i?7.01:8.32,0],rim,.31);
      });
      panel(-10,-5.44,15.31,10.88,col,1.48,.36);
      box(-7.83,-5.2,1.49,10.4,trim);
      sides(()=>{
        tube(-4.62,4.84,10.02,.9,iron); bolts(-4.43,4.88,4.32,4.88,6,.22);
      });
      bearing(-.72,0,4.62,titanium);
      dome(-.72,0,3.27,col);
      chevron(-1.86,0,2.47,2.17,trim);
    },13);
    return {upper,lower,knee,foot};
  }
  const hexLinks=links(false),titanLinks=links(true);
  function limb(f,p,x,y,X,Y,width) {
    const dx=X-x,dy=Y-y;
    local(f.c,x,y,atan2(dy,dx),hypot(dx,dy)/16,width);
    shade(f,p,.47,.83,.56); draw(f,p); f.c.restore();
  }
  function walk(f,titan) {
    const c=f.c,n=titan?2:6, kit=titan?titanLinks:hexLinks;
    const ik=f.p?.legIK?.length===n?f.p.legIK:f.p?.legs;
    const wave=sin(f.odo*(titan?.094:.283)+.97);
    for(let i=0;i<n;i++) {
      const s=i<n/2?-1:1, anchor=titan?-4:10-10*(i%3), w=(i%2?-1:1)*wave;
      const l=ik?.[i], stride=f.dy?0:w;
      let hx=anchor,hy=s*(titan?13:10),fx=anchor*(titan?1:1.69)+stride*(titan?27:3.3);
      let fy=s*(titan?22:i%3===1?29:25.5);
      let kx=(hx+fx)/2+(titan?-11:i%3===2?-6.7:6.7),ky=s*(titan?24:18.66);
      let lift=max(0,stride),absorb=0;
      if(l && hypot(l.fx-l.hx,l.fy-l.hy)>.01) {
        ({hx,hy,kx,ky,fx,fy}=l);
        lift=clamp(l.lift||0); absorb=clamp(l.absorb||0);
      }
      if(f.dy) {
        const spread=titan?s*29-8:(1-i%3)*5+s*4;
        fx+=spread*f.dy; fy+=s*(titan?15:4)*f.dy;
        kx+=spread*f.dy*.53; ky+=s*(titan?7:6)*f.dy;
      }
      const size=(titan?1:.36)*(1+lift*.18-absorb*.06);
      const a=s*(titan?.08:.29)+f.dy*(i%2?1.37:-.84);
      local(c,fx,fy,a,size);
      shade(f,kit.foot,1.3+3.1*lift,1.93+lift*3.2,.61-.27*lift);
      draw(f,kit.foot); c.restore();
      const u=(titan?1:.49)*(1+absorb*.11);
      limb(f,kit.lower,kx,ky,fx,fy,u);
      limb(f,kit.upper,hx,hy,kx,ky,u);
      local(c,kx,ky,atan2(fy-ky,fx-kx),u);
      draw(f,kit.knee); c.restore();
    }
  }

  // 06 • Marsh Stalker
  const carapace=part(54,32,()=>{
    plate(mirror([-23.86,2.51,-17.61,9.16,-6,13.3,6,13.83,16,10.54,21,3.61,20,0]),
      '#36482e',.52,1,334);
    sides(()=>{
      for(let i=0;i<3;i++){
        const x=11-i*10;
        bearing(x,10,3.98,iron);
        tube(x-1,10.21,3.7,2.14,moss);
      }
      pipe([-18.67,4.22,-11.66,8.6,-4,8.6,3,10.56,12.1,8.26],.56,'#8a933e');
      for(let j=0;j<4;j++) {
        const x=-18+j*7.49,y=j===0?8.73:12.21;
        plate([x-3.6,1.85,x+6.86,.41,x+9.38,y*.61,x+6.67,y,x+1.76,y-.84,x-.33,y*.46],
          j%2?'#68794c':'#525e35',.38,1,76);
        groove([x-.31,1.81,x+1.11,y*.53,x+3.19,y-.92],.29);
        bolts(x+1.73,y*.51,x+3.89,y-1.31,5,.17);
        for(let i=0;i<26;i++) oval(x+1.61+4.37*rnd(),y-2.29+rnd(),rnd()*.71,.24,'#9fb54661');
      }
      vent(-9.16,6.82,5.68,2.22,7,titanium);
      pipe([-6,3,-7.7,5.6,-12.11,5.6],.32,green);
      panel(-3.7,4.63,12.72,2.12,iron,.56,.22);
      bolts(-3,5.6,8,5.6,9,.16);
    });
    bearing(-13,0,6.27,iron,16);
    panel(-2.81,-4.39,12.64,8.78,iron,.86,.28);
    mesh(-2.2,-3.83,11.6,7.66,.66);
    for(let i=0;i<3;i++) eye(-.46+i*4,0,1.31,i===1?red:blue);
    plate(mirror([12.49,4.46,14.63,6.41,20.11,5.78,25.47,3.55,26.34,0]),'#425133',.4,1,71);
    chevron(12.87,0,4.13,5.52);
    plate(mirror([16.66,3.78,19.88,4.1,23.79,2.77,23.79,0]),moss,.31,1,32);
    vent(17.91,-1.37,3.29,2.74,5,iron);
    plate(mirror([21.03,3.88,24.36,4.09,26.13,1.27,26.13,0]),carbon,.26);
    for(const d of [-1,1]){
      eye(23.51,d*2.38,1.31,red); eye(22,d*1.26,.51,red);
      plate([18.33,d*4.2,26.37,d*5.78,22.87,d*3.76],steel,.29);
    }
    eye(24.77,0,1,red);
  },25,16,true);
  const bayDoor=part(13,6,()=>{
    plate([-5.7,0,5.7,0,5.58,3.46,4.16,4.24,-4.39,4.24,-5.61,3.27],moss,.26,1,51);
    tube(-5.47,.31,10.97,.21,blue);
    hazard(-4.54,2.48,8.94,.91,'#c0c660');
    bolts(-4.82,1.18,4.87,1.18,8,.13);
  },6.5,.5);
  const shoulder=part(21,10,()=>{
    tube(-8,0,18.79,3.63,'#535e38');
    tube(6.12,0,4.73,3.12,iron);
    for(let i=0;i<3;i++) tube(6.64+i*1.46,0,.51,3.24,steel);
    rack(-6.46,-2.67,4,2,2.67,iron);
    box(4.94,-3.53,.62,7.06,crimson);
  },9);
  const stalkerBar=smallGun(22.86,1.04,2);
  function stalker(f) {
    walk(f,false); hull(f,carapace);
    const c=f.c, launch=max(charge(f,'drn'),f.deploy,f.dy*.73);
    for(let d=-1;d<=1;d+=2){
      local(c,3.54,d*launch*3.41,0,1,d); draw(f,bayDoor); c.restore();
      const a=f.dy?f.dy*.61*d:clamp(f.aim,-.35,.35)+.04*d;
      battery(f,0,15*d,a,shoulder,stalkerBar,22.86,0,max(f.kick,f.aux),1.77,f.hot,1.29);
      salvo(f,-1.1,15*d,6,4,max(f.rocket,f.aux*.48));
      if(!f.dy) glow(f,red,23.51,d*2.38,4.46,3.71,.71+.21*sin(7*f.t));
    }
    if(f.dy) return;
    glow(f,red,24.77,0,2.48,6.83,.53+f.phase*.17);
    glow(f,cyan,3.4,0,8,4,launch);
    glow(f,red,3.4,0,4.2,3,launch*.68);
    light(f,24,0,23,red,.71+.27*f.phase);
  }

  // 07 • Nightshade
  const engines=[-36,-18,18,36];
  function nightWing() {
    const p=[20,5,13,23,5,42,-6.8,60,-12.6,60,-12.6,56,-15.2,54,-13.42,52,
      -14.72,47,-12.99,45,-15.44,42,-13.66,40,-16.47,35,-14.21,32,-17.46,29,
      -15.1,26,-17.83,22,-16.22,18,-19.23,15,-18.12,6];
    plate(p,'#343e52',.44,0,433);
    ink.save(); path(p); ink.clip();
    poly([21,4,12,26,-6,61,-10,61,7,25,12,4],'#95b4ca35');
    poly([-18,8,-8,10,-10,59,-16,61],'#080d19a2');
    for(let j=0;j<8;j++){
      const y=9+j*6.29,front=16.71-j*2.7;
      groove([-19,y,front-10,y,front-8,y+1.61,front-1,y+1.61,front,y,20,y],.21);
      bolts(-11,y+.39,front-4,y+.39,6,.13);
      poly([-15.2,y,-9,y,-9.51,y+5.61,-14,y+4.91],j%2?'#6a75882f':'#00081949');
      if(j<6) {
        const u=front-6.97;
        plate([u,y+2.09,u+3.84,y+2.09,u+2.56,y+5.37,u-1.1,y+5.37],ram,.18);
        line([u+3.37,y+2.33,u+2.39,y+4.98],'#a0b0bb91',.19);
      }
      if(!(j%2)) {
        panel(-9.13,y+.53,3.28,3.41,ram,.93,.16);
        line([-18,y+1.81,-11,y+1.81],crimson,.73);
      }
    }
    for(const q of [[12,8,5,26,-9.22,60],[10,8,3,26,-10.1,60],[-8,6,-9.1,34,-11.5,61]]) groove(q,.27);
    poly([-9,22,3,23,-5.8,43,-10,46],'#a4bcea13');
    line([-9.1,21.96,2.91,23],'#bdcdec55',.16);
    bolts(-8.71,22.67,-9.64,44,12,.15);
    line([-16,48.34,-1,48.34],'#8c2334',2.04);
    line([-16,50.42,-1,50.42],'#b9424a',.51);
    ink.restore();
    plate([-37.11,2,-49.3,22.74,-41.9,21.84,-25.61,3.94],carbon,.41,0,46);
    plate([-46.2,12.47,-50.34,23.6,-47.57,23.6,-36,14.7,-30.44,4.1],iron,.34,0,24);
    line([-48.48,19.56,-40.87,17.73],'#9a2538',1.38);
    tube(-14,59.77,11.61,1.43,carbon);
    nozzle(-14.64,59.77,2.64,1.19,false,blue);
    eye(-3.69,59.77,.86,blue);
  }
  const nightHull=part(102,126,()=>{
    sides(nightWing);
    for(const y of engines) {
      plate([-7,y-1.3,2,y-3.1,13,y-2.11,13,y+2.11,2,y+3.1,-7,y+1.3],ram,.32);
      soot(-4,y,6,1.79);
      nozzle(-4.33,y,4.91,2.58);
      tube(-.41,y,15.88,3.14,'#404957');
      tube(12,y,3.04,2.96,iron); tube(14.73,y,2.86,1.81,steel);
      for(const x of [1.84,5.41,11]) groove([x,y-2.99,x,y+2.99],.19);
      vent(6.54,y-1.34,3.8,2.68,5,titanium);
      line([4.18,y-2.24,11.44,y-2.24],sun,.14);
      bolts(3.42,y+2.21,12.24,y+2.21,8,.13);
    }
    pipe([-3.54,-17,1,-17,5.71,-19.34,7.33,-19.34],.6,fire);
    bearing(2,-17,4.31,iron);
    const p=mirror([-51,0,-44.5,2.72,-34,5.73,-14,8.34,16,8.72,30,7.29,40,4.85,47,0]);
    plate(p,carbon,.49,0,416);
    poly(mirror([-47,0,-31,3.76,-12,5.87,19,5.66,37,3.37,43,0]),roll(0,6,'#384152'),black,.27);
    sides(()=>{
      plate([-45,2,-29,5.76,-8,9.31,13,9.64,30,7.1,20,5.92,-12,6.06],ram,.29,0,85);
      groove([-43,2.7,-29,4.87,-12,6.99,19,6.83,34,5.33],.19);
      for(const x of [-31,-24,-15,-7,0,8,14,20,27]){
        groove([x,0,x+1.32,3.89,x,5.74],.17);
        bolts(x+.68,1.17,x+1.51,4.32,5,.13);
      }
      line([-22,5.18,8,7.81,20,7.34],'#9b2637',.64);
      plate([-48,0,-47,2.61,-35,1.42,-30,0],iron,.24);
      vent(22,2.37,5.76,1.91,8,steel);
    });
    panel(-32.31,-4.25,19.34,8.5,iron,.72,.28);
    mesh(-31.84,-3.71,18.54,7.42,.68);
    glass(37,0,4.36,4.42,false,4,true);
    plate([40.7,-2.92,46.53,0,40.7,2.92,42.1,0],ram,.31);
    dome(30,-5.6,2.81,iron); eye(30.44,-6.33,1.63,'#abebff');
    hatch(29,1.24,2.61,iron);
    vent(-8,-2.23,8,4.46,9,iron);
    chevron(6,0,7,4.83,'#852032');
    stencil(17,0,'08',3.86,'#86a2b4bc',PI/2);
    for(const x of [-12,4,16]) bearing(x,-7.59,x<0?2.66:1.84,iron);
  },53,63,true);
  const paraDoor=part(20,6,()=>{
    plate([-9,0,8.9,0,8.9,3.67,-9,3.67],ram,.21,0,52);
    for(let i=-7;i<8;i+=3) groove([i,0,i,3.56],.17);
    line([-8.3,.35,8.3,.35],crimson,.38);
    bolts(-8.43,3.27,8.43,3.27,12,.11);
  },10,1);
  const broadside=[[-12,12.57,1.38,2],[4,8.59,.91,0],[16,7.8,.78,1]].map(
    ([x,len,r,k])=>({x,len,r,bar:smallGun(len,r,k)}));
  const lampCone=part(52,21,()=>{
    for(let i=0;i<6;i++) {
      const w=9.72-i*1.45;
      poly([0,-.56,47,-w,47,w,0,.56],grad(0,0,47,0,'#d8f8ff70','#fff8cf25','#99caff12','#fff9e200'));
    }
    for(let i=0;i<32;i++){
      const y=rnd()*16-8;
      line([1,y*.02,43,y],grad(0,0,43,0,'#fffbd936','#eef7ff00'),.13);
    }
    oval(44.1,0,4,7.71,'#fffedb35','#fffdcf26',.26);
  },1);
  function nightshade(f) {
    const c=f.c;
    hull(f,nightHull);
    for(let d=-1;d<=1;d+=2) {
      local(c,-22.63,d*(f.dy?2.91:f.deploy*3.01),0,1,d);
      draw(f,paraDoor); c.restore();
      if(f.dy) continue;
      glow(f,cyan,-3.69,d*59.77,4,4,.5);
      if(f.shield) {
        glow(f,cobalt,-8,d*59.77,14,8,.82+.16*sin(f.t*21));
        fx(f,lightning,-8,d*59.77,.88,.77,.49,sin(f.t*13)*.31);
        light(f,-8,d*59.77,32,cobalt,1.36);
      }
    }
    for(const y of engines) {
      spin(f,propRotor,17.6,y,7.16,f.t*42+y,.31,.94);
      if(!f.dy) glow(f,fire,-4.33,y,4.26,2.58,.39+.14*sin(f.t*31+y));
    }
    for(const b of broadside){
      const recoil=b.x<0?f.kick:max(f.aux,f.kick*.61);
      battery(f,b.x,-7.59,-PI/2+f.dy*b.x*.018,null,b.bar,b.len,0,recoil,b.r*1.16,f.hot,b.r);
    }
    if(f.dy) return;
    nav(f,-12,59.77); glint(f,37.2,-1.24,1.83);
    if(!f.lamp&&!f.p?.lamp) return;
    const sweep=atan2(-f.y,-f.x)+sin(f.t*.7)*.35;
    let a=(Number.isFinite(f.p?.lamp)?f.p.lamp:sweep)-f.a,reach=f.preview?34:84;
    // tbBeams starts at the aircraft center. Converge at that same ground
    // point from the offset optical ball, even before the first pose update.
    if(!f.preview&&f.lamp) {
      const d=min(hypot(f.x,f.y)*.85,260)/f.k;
      const dx=d*cos(sweep-f.a)-30.44,dy=d*sin(sweep-f.a)+6.33;
      a=atan2(dy,dx); reach=hypot(dx,dy);
    }
    fx(f,lampCone,30.44,-6.33,.36+.38*f.night,reach/44,reach/44,a);
    glow(f,white,30.44+cos(a)*reach,-6.33+sin(a)*reach,reach*.22,reach*.22,.32);
    glow(f,amber,30.44,-6.33,7.5,7.5,.68); glow(f,white,30.44,-6.33,9,.55,.82);
    light(f,30.44,-6.33,reach*1.25,'#fff4be',1.55,a+f.a);
  }

  // 08 • Colossus
  const titanHull=part(56,52,()=>{
    plate(mirror([-26,5.31,-20.37,20.61,-11.36,24,11,21.6,20,12.79,23.34,0]),
      '#555f6e',.65,3,427);
    panel(-25.61,-8.97,11.92,17.94,ram,1.57,.42);
    sides(()=>{
      tube(-23.67,11.41,14.73,3.14,iron);
      for(let j=0;j<3;j++) {
        const y=2.72+j*5.31;
        panel(-25.94,y-2.31,8.62,4.84,iron,.57,.29);
        box(-25.26,y-1.61,7,3.22,black);
        for(let i=0;i<5;i++) {
          const x=-24.91+i*1.22;
          box(x,y-1.42,.63,2.84,j===1?blue:fire);
          tube(x+.36,y,.79,1.61,titanium);
        }
      }
      plate([-17.14,14.83,-13.14,21.54,-10,24.52,9.79,24.14,17.64,17.21,18.83,11.32,
        6.53,10.07,-5,11.89],titanium,.52,3,99);
      plate([-13.37,16.06,-8.47,22.37,9.4,21.92,15.78,15.31,4.84,12.28],steel,.37,0,67);
      line([-6.81,14.61,-4.44,22.39],crimson,2.79);
      line([-4.3,14.09,-2.03,22.41],crimson,.76);
      vent(-1.14,15.69,7.26,4.7,7,iron);
      bolts(-11.42,16.28,-7.6,21.29,6,.19);
      eye(10.34,18.26,1.13,red);
      pipe([-19.54,16.13,-14,16.13,-10.12,10.62,-10.12,5,-3,2.31],.86,steel);
      pipe([-19.54,18.38,-13,18.38,-8.53,11.74,-8.53,6.18,-3,4.14],.42,cyan);
      plate([-12,1.07,-14.87,9.61,-8.3,14.68,6.07,12.53,17.41,10.12,19.63,5.41,
        11.79,1.01],iron,.43,3,58);
      tube(-13.58,11.43,6.84,.99,steel);
      chevron(-14.1,6.33,4.87,4.34,crimson);
    });
    panel(-16.15,-3.97,8.16,7.94,titanium,.89,.29);
    vent(-15.61,-2.98,6.97,5.96,6,iron);
    bearing(5,0,10.62,iron,18);
    circle(5,0,9.06,black);
    for(let j=0;j<16;j++) at(5,0,j*PI/8,()=>tube(6.29,0,2.87,.56,blue));
    plate(mirror([14.74,4.18,17.44,7.44,22.17,6.06,26,3.27,26,0]),titanium,.42,0,76);
    plate(mirror([16.04,2.41,19.84,4.59,22.34,3.8,23.49,0]),iron,.29);
    chevron(16.77,0,4.91,3.51);
    line([23.09,-4.48,25.1,0,23.09,4.48],black,2.18);
    line([23.09,-4.28,25.1,0,23.09,4.28],blue,1.14);
    line([23.12,-4.22,25.11,0,23.12,4.22],white,.34);
    for(const d of [-1,1]) eye(21.69,5.54*d,.68,red);
  },28,26,true);
  const petal=part(12,12,()=>{
    plate([4.91,-2.11,7.87,-4.22,11.87,-3.76,12.49,0,11.87,3.76,7.87,4.22,4.91,2.11],
      titanium,.29,0,28);
    plate([6,-1.84,8.64,-3.03,11.47,-2.69,11.47,2.69,8.64,3.03,6,1.84],steel,.18);
    box(9.31,-2.72,.86,5.44,crimson);
    tube(6.4,0,4.79,.41,iron);
    line([5.36,-1.81,5.36,1.81],blue,.32);
    bolts(10.79,-1.82,10.79,1.82,4,.16);
  },-3);
  function petals(f) {
    // A phase transition is a single slide. Preview samples the final detent.
    const gap=f.dy?f.dy*3.43:f.aperture*3.16;
    for(let i=0;i<8;i++) {
      local(f.c,5,0,(i+.5)*PI/4);
      f.c.translate(gap,0);
      f.c.rotate(f.dy?.13*sin(i*2.7):.006*gap);
      draw(f,petal); f.c.restore();
    }
  }
  const missilePod=part(24,17,()=>{
    plate(mirror([-11,5.78,-8.66,7.82,6.51,7.82,10.94,4.29,10.94,0]),iron,.41,3,55);
    rack(-9.06,-6.24,4,3,4.16,titanium,.404);
    box(8.6,-5.64,1.16,11.28,crimson);
    bolts(-7.63,-7.23,6.26,-7.23,9,.17); bolts(-7.63,7.23,6.26,7.23,9,.17);
  });
  const actuator=part(26,17,()=>{
    plate(mirror([-5,4.73,2,7.41,11,7.19,17.36,4.53,17.36,0]),iron,.42,3,42);
    bearing(6.36,0,6.64,steel,14);
    dome(6.36,0,4.81,ram);
    plate(mirror([3,2.33,8.1,3.08,11,0]),titanium,.28);
    chevron(5.31,0,3.22,2.57);
    for(const y of [-3.43,3.43]) tube(12.49,y,5.42,1.41,steel);
  },7);
  const armBar=part(46,14,()=>{
    tube(6.12,0,42,2.67,iron);
    sides(()=>{
      tube(11.84,3.61,24.82,1.37,steel);
      tube(27,2.28,19.41,.81,titanium);
      line([32.62,1.98,44.53,1.98],blue,.36);
      for(let x=18.51;x<=33;x+=3.24) tube(x,3.61,.81,1.52,ram);
    });
    panel(13.67,-3.97,20.73,7.94,titanium,.74,.34);
    vent(17.84,-2.97,12.97,5.94,8,iron);
    box(32,-3.86,1.27,7.72,crimson);
    tube(34.52,0,3.24,3.84,iron);
    tube(44.91,0,5.09,3.27,ram);
    for(const x of [45.56,47.12,48.67]) tube(x,0,.78,3.34,x===48.67?steel:carbon);
    line([38,0,44.53,0],sun,.29);
  },-5);
  function colossus(f) {
    walk(f,true);
    shade(f,titanHull,1.81,2.66,.67);
    for(let d=-1;d<=1;d+=2) {
      const a=f.dy?f.dy*d*.57:clamp(f.aim,-.25,.25)-d*.063;
      battery(f,0,d*30,a,actuator,armBar,50,0,max(f.kick,f.aux),4.87,f.hot,2.21);
      const pitch=f.dy?d*f.dy*.89:d*(f.rocket*.13+.03*sin(f.t*1.41));
      local(f.c,-9,d*29,pitch);
      shade(f,missilePod,.71,1.11,.57); draw(f,missilePod); f.c.restore();
    }
    draw(f,titanHull);
    if(f.dy) return;
    for(let d=-1;d<=1;d+=2){
      const q=.34+.27*f.phase+.11*sin(f.t*16+d);
      glow(f,fire,-23,12.87*d,6.71,4.51,q);
      glow(f,cyan,-23,8.02*d,6.84,3.69,q);
      glow(f,fire,-23,2.47*d,5.74,4.21,q);
      glow(f,cyan,23.51,2.71*d,3.42,4.13,.92);
      salvo(f,-9.61,d*29,12,9,f.rocket);
      light(f,-23,9*d,24,fire,q*.72);
    }
    glow(f,white,24.6,0,1.66,6.51,.71);
    barrier(f,52);
  }

  // Local damage masks. Each site has a cooled rim, exposed incandescent seams
  // and an independently drifting wisp. World debris remains on the sim clock.
  const crater=part(25,25,()=>{
    circle(0,0,12,stops(ink.createRadialGradient(0,0,0,0,0,12),
      ['#05050a','#100c0bea','#180e0961','#10090300']));
    for(let i=0;i<46;i++) at(0,0,TAU*i/46,()=>{
      const l=3+rnd()*8;
      poly([1,-1.16,l,-.3,l*.71,.32,2,1.86],i%2?'#100f11cc':'#241b19a6');
      if(!(i%3)) line([3,-.78,l*.67,0,l-.51,-1],'#05070a',.28);
      circle(l,rnd()-.46,rnd()*.44,'#201c19af');
    });
    const p=[];
    for(let i=0;i<32;i++) {
      const a=TAU*i/32,r=2.46+rnd()*2.28;
      p.push(cos(a)*r,sin(a)*r);
    }
    poly(p,'#08070a','#6c4931',.39);
    for(let i=0;i<11;i++) at(0,0,i*TAU/11,()=>{
      const l=3+3.77*rnd();
      plate([2,-.71,l,-.23,l*.81,1.62,2.61,.84],i%2?'#4f4841':'#27272b',.19);
      line([2.23,-.48,l-.13,-.26],i%3?rust:steel,.15);
      if(!(i%3)) poly([l+1,1,l+3.3,.1,l+1.9,1.6],'#18171b',black,.1);
    });
  });
  const fissures=[6,4,3].map(n=>part(24,24,()=>{
    for(let i=0;i<n;i++) at(0,0,(i+.57*rnd())*TAU/n,()=>{
      const l=4.41+6.13*rnd();
      let x=0,y=0;
      for(let j=0;j<7;j++){
        const u=(j+1)*l/7,v=(rnd()-.5)*2.39,w=.09+(7-j)*.049;
        const p=[x,y,u,v];
        line(p,'#ff350a55',w*4); line(p,fire,w);
        if(j<5) line(p,amber,w*.42);
        if(j===3) line([x,y,x+.32,1.61,x+2.31,2.67],fire,.16);
        x=u; y=v;
      }
      for(let j=0;j<15;j++) circle(2+8*rnd(),5*rnd()-2.5,.04+rnd()*.14,j%2?red:amber);
    });
  }));
  const flame=part(15,18,()=>{
    for(let i=0;i<18;i++) {
      const x=rnd()*6-3,y=rnd()*4-2,r=.46+rnd()*1.16;
      poly([x-r,y,x-.67*r,y-2*r,x+rnd()*3-2,y-3-rnd()*6,x+r,y-r,x+r*.66,y+.6],
        grad(x,y,x,y-7,'#fff4b8e1','#ff7a1bbc','#fb330b40','#ff480000'));
    }
    for(let i=0;i<29;i++) oval(rnd()*10-5,-rnd()*11,.11,.29,amber);
  },7.5,12);
  const smoke=part(29,29,()=>{
    for(let i=0;i<23;i++) {
      const x=rnd()*13-6.5,y=rnd()*13-6.5,r=2+rnd()*5.62;
      const g=ink.createRadialGradient(x,y,0,x,y,r);
      g.addColorStop(0,i%2?'#181618ed':'#605b57cd'); g.addColorStop(1,'#302d2b00');
      circle(x,y,r,g);
    }
  });
  function wreck(f) {
    const sites=f.m.scars, t=f.t,dy=f.dy, rising=dy<1;
    for(let i=0;i<sites.length;i++) {
      const [x,y,r]=sites[i],a=i*2.39+x*.09;
      const hot=clamp(dy*3.6-i*.46,.08,1),size=r*(.57+.43*hot);
      const flicker=.8+.11*sin(t*19+a)+.08*cos(t*31+x);
      fx(f,crater,x,y,hot,size,size*.89,a,false);
      fx(f,fissures[i%3],x,y,hot*(.67+.23*sin(t*5+a)),size,size*(.77+.17*sin(x)),a);
      const heat=flicker*hot*(rising?1.17:i%2?.58:.86);
      glow(f,red,x,y,12*size,9*size,heat);
      glow(f,amber,x,y,5*size,4*size,heat);
      // Lift smoke in screen space, independent of which way the hull fell.
      for(let j=0;j<2;j++){
        const q=(t*.57+i*.34+j*.5)%1, drift=(.43+.69*q)*size;
        const u=-(1+q*6+sin(a+q*5))*size,v=-(3+q*12)*size;
        fx(f,smoke,x+u*f.ca+v*f.sa,y+v*f.ca-u*f.sa,hot*(1-q)*.81,drift,drift,q*2+a,false);
      }
      fx(f,flame,x,y,heat,size*.66,size*flicker*(rising?1.37:1.04),-f.a+.21*sin(t*9+a));
      if(i<2) light(f,x,y,21*size,fire,heat*1.12);
    }
  }

  // Boss data doubles as a standalone exhibit manifest. During gameplay the
  // authoritative radii and anchors are always read from the bound TBOSS.
  const BOSS_MAP={
    desert:{r:30,wp:[-34,0,3.6],render:scorpion,socket:socket('valve'),
      name:'SCORPION WAR-RIG',label:'REAR FUEL VALVE',layout:[84,60,-.36,1],
      scars:[[-31,0,.83],[15,1,1.07],[-10,-4,.78],[27,7,.59]]},
    mountain:{r:26,wp:[-12,0,3.4],render:viper,socket:socket('turbine'),
      name:'VIPER ACE',label:'DORSAL TURBINE',layout:[76,66,-.48,-5],air:true,
      scars:[[-12,0,.87],[9,1,.72],[-1,-13,.59]]},
    coastal:{r:34,wp:[-37,0,3.6],render:leviathan,socket:socket('lift'),
      name:'LEVIATHAN',label:'STERN LIFT ENGINE',layout:[88,69,-.31,-3],
      scars:[[-35,-4,.94],[10,11,1.04],[-10,1,.81],[25,-6,.8]]},
    city:{r:32,wp:[-31,0,3.8],render:goliath,socket:socket('grille'),
      name:'GOLIATH',label:'REAR ENGINE DECK',layout:[82,68,-.28,1.5],
      scars:[[-30,1,.93],[-6,-4,1.1],[19,9,.93],[16,-14,.65]]},
    arctic:{r:34,wp:[-26,7,3.6],render:glacier,socket:socket('feed'),
      name:'GLACIER',label:'AMMUNITION HATCH',layout:[94,72,-.28,4],
      scars:[[-25,7,.89],[4,-4,1.08],[-13,-13,.74],[21,10,.83]]},
    jungle:{r:32,wp:[-13,0,4],render:stalker,socket:socket('bio'),
      name:'MARSH STALKER',label:'DORSAL BIO-REACTOR',layout:[76,76,-.38,0],
      scars:[[-13,0,1.04],[7,5,.81],[4,-13,.72],[21,-1,.52]]},
    island:{r:40,wp:[2,-17,3.6],render:nightshade,socket:socket('hot'),
      name:'NIGHTSHADE',label:'PORT INBOARD ENGINE',layout:[133,119,-PI/2,-1],air:true,
      scars:[[2,-17,1.26],[-14,1,1.12],[3,36,.82],[26,-2,.83],[-6,-45,.88]]},
    capital:{r:44,wp:[5,0,5],render:colossus,socket:socket('core'),
      name:'COLOSSUS',label:'CHEST REACTOR',layout:[104,101,-.18,6],
      scars:[[5,0,1.53],[-6,-28,1.14],[19,25,.9],[-20,6,1.02]]}
  };
  const ids=Object.keys(BOSS_MAP);
  function hull(f,p) {
    // drawSkyGround already casts the airborne boss's long, sun-shifted shadow.
    if(f.preview||!f.m.air||f.dy) shade(f,p,1.32,1.79,.56);
    draw(f,p);
  }
  let transitions=new WeakMap();
  function animateDoors(e,t,open,id,state) {
    let v=transitions.get(e);
    const timer=id==='jungle'?state.a?.drn:id==='island'?state.a?.para:state.a?.rkt;
    if(!v) {
      v={open,since:t-.6,timer,activated:-10};
      transitions.set(e,v);
    }
    if(open!==v.open) { v.open=open; v.since=t; }
    if(timer>v.timer+.5) v.activated=t;
    v.timer=timer;
    return v;
  }
  const EMPTY_STATE=Object.freeze({});
  const _f={c:null,id:'',m:null,e:null,x:0,y:0,a:0,k:1,t:0,dy:0,p:null,preview:false,state:EMPTY_STATE,
    phase:0,open:false,alpha:1,ca:1,sa:0,sy:1,wp:null,burn:0,hit:0,night:0,odo:0,hot:0,aux:0,kick:0,
    aim:0,aim2:0,lamp:false,shield:false,aperture:0,deploy:0,rocket:0,rush:0};
  function render(c,id,e,x,y,a,t,p,dy,preview,exhibit=false) {
    const m=BOSS_MAP[id],data=api.TBOSS?.[id]||m, k=(e.r||data.r)/data.r;
    const state=e.tbS||EMPTY_STATE, phase=state.nph===2&&state.ph?2:state.ph||0;
    const open=id==='capital'&&!!(state.core||phase>=2);
    const doors=!preview&&!dy?animateDoors(e,t,open,id,state):null;
    const age=t-(e.fl??-10),action=doors?clamp((1.42-t+doors.activated)*2.7):0;
    const shot=age>=0&&age<.096?1-age/.096:0;
    const primary=!e.moving&&e.atk!=null&&e.rate>0&&e.atk>e.rate-.11;
    const hot=dy?0:max(shot,p?.firing||p?.mainFire||primary?1:0);
    const aux=dy?0:max(p?.secondary||0,state.mg>0?hot:0);
    const kick=dy?0:clamp(max(p?.barrelRecoil??0,aux>.15?0:hot));
    const aim=p?.turretAngle??(preview?a-.13:atan2(-y,-x)),rel=aim-a;
    const sy=dy?(p?.scaleY??1):1;
    const baseAlpha=c.globalAlpha;
    const f=_f;
    f.c=c; f.id=id; f.m=m; f.e=e; f.x=x; f.y=y; f.a=a; f.k=k; f.t=t; f.dy=dy; f.p=p;
    f.preview=preview; f.state=state; f.phase=phase; f.open=open; f.alpha=baseAlpha;
    f.ca=cos(a); f.sa=sin(a); f.sy=sy; f.wp=data.wp||m.wp;
    f.burn=dy?clamp(.22+dy*.8):0; f.hit=dy?0:.33*clamp((e.flash||0)/.08);
    f.night=exhibit?.41:api.G?.nightK||0; f.odo=dy?0:(e.odo??p?.odo??0)/k;
    f.hot=hot; f.aux=aux; f.kick=kick;
    f.aim=atan2(sin(rel),cos(rel)); f.aim2=(p?.turret2??aim+.36*sin(1.7*t))-a;
    f.lamp=!!(data.ph?.[phase]?.lamp??phase>0); f.shield=state.shT>t;
    const ap=open?(doors?clamp((t-doors.since)*2.54):1):0;
    f.aperture=ap*ap*(3-2*ap);
    f.deploy=max(charge(f,id==='jungle'?'drn':'para'),action);
    f.rocket=max(clamp(p?.pod||0),charge(f,'rkt'),id==='jungle'||id==='island'?0:action);
    f.rush=max(phase===2?.64:0,state.rushT>t?1:charge(f,'rush'));
    addN=0;
    local(c,x,y,a,k,k*sy);
    try {
      m.render(f); target(f);
      if(dy) wreck(f);
      flushAdd(c,baseAlpha);
    } finally { addN=0; c.restore(); }
  }
  function isPreview(c) {
    // tbPreview temporarily rebinds the game's ctx getter to the intel canvas.
    return c!==api.ctx||c.canvas?.id==='intelCv'||c.canvas?.id==='v2BossGallery';
  }
  function drawBossCustom(e,x,y,c,dy=0) {
    if(!active()||!e?.tb||!Object.hasOwn(BOSS_MAP,e.tb)) return false;
    const id=e.tb,preview=isPreview(c),p=preview||dy?null:V.anim?.getBossPose?.(e);
    const a=(e.air||BOSS_MAP[id].air?e.ang:api.eHd?.(e,x,y))??e.hd??p?.angle??0;
    // The stock card fits just the hull width. Reserve space for protruding
    // parts in that canvas alone, independently of the combat transform.
    const intel=c.canvas?.id==='intelCv',fit=intel?cardFits[id]:null;
    if(fit) local(c,fit[1],0,0,fit[0]);
    try { render(c,id,e,x,y,a,api.G?.time||0,p,clamp(dy),preview); }
    finally { if(fit) c.restore(); }
    return true;
  }
  const cardFits={mountain:[.96,-1],coastal:[.96,1.5],city:[.95,-.6],
    arctic:[.87,-5.1],jungle:[.89,0],island:[.84,1.7],capital:[1,-2]};
  function drawBossDeadCustom(rec,c,isDying,dy) {
    if(!active()||!rec?.id||!Object.hasOwn(BOSS_MAP,rec.id)) return false;
    const preview=isPreview(c), p=isDying&&!preview?V.anim?.getPose?.(rec):null;
    render(c,rec.id,rec,p?.x??rec.x,p?.y??rec.y,p?.angle??(rec.a||0)+(p?.list||0),
      api.G?.time||0,p,isDying?clamp(dy??p?.progress??.05,.05,.95):1,preview);
    return true;
  }
  V.on('drawBossCustom',drawBossCustom,-10);
  V.on('drawBossDeadCustom',drawBossDeadCustom,-10);
  V.on('renderWorldAAA',()=>{ budget=16; return false; },-10);
  V.on('drawWorldStart',()=>{ budget=16; return false; },-10);

  // Inspection sheet. All grid lines, typography and controls live on a
  // separate backdrop, rebuilt only when the mode or the viewport changes.
  let gallery=null;
  const modes=['live','phase3','wreck'], tags=['LIVE','PHASE 3 / OVERDRIVE','CHARRED WRECKS'];
  function blueprint(v) {
    const {W,H,ratio,base,header,unit:u,mode,cells}=v,c=base.getContext('2d');
    const tone=['#55e6e0','#ffb454','#ff754e'][mode];
    const mark=(x,y,X,Y,col,w=1)=>{
      c.strokeStyle=col; c.lineWidth=w; c.beginPath(); c.moveTo(x,y); c.lineTo(X,Y); c.stroke();
    };
    const label=(str,x,y,r,color,width,mono=false,align='left')=>{
      c.textBaseline='middle'; c.textAlign=align;
      c.font=(mono?'bold ':'800 ')+r+'px '+(mono?'Consolas, monospace':'"Segoe UI",Arial,sans-serif');
      c.fillStyle=color; c.fillText(str,x,y,width);
    };
    c.save(); c.scale(ratio,ratio);
    c.fillStyle='#06111d'; c.fillRect(0,0,W,H);
    const mid=header/2;
    for(let i=0;i<3;i++) mark((25+i*9)*u,mid+14*u,(36+i*9)*u,mid-14*u,tone,5*u);
    label('THE FORT  /  ASTRA',70*u,mid-14*u,12*u,tone,W*.41,true);
    label('THEATER BOSSES',69*u,mid+9*u,26*u,'#f0f6fc',246*u);
    label('(01–08)',320*u,mid+10*u,15*u,'#83a4bb',82*u,true);
    const badge=W-199*u;
    c.fillStyle=tone+'11'; c.fillRect(badge-103*u,mid-16*u,206*u,32*u);
    c.strokeStyle=tone+'55'; c.lineWidth=u; c.strokeRect(badge-103*u,mid-16*u,206*u,32*u);
    c.fillStyle=tone; c.fillRect(badge-90*u,mid-3*u,6*u,6*u);
    label(tags[mode],badge+7*u,mid,14*u,tone,164*u,true,'center');
    for(let j=0;j<3;j++){
      const x=W-[325,74,31][j]*u,r=5.5*u,d=j?1:-1;
      if(j===2) {
        mark(x-r,mid-r,x+r,mid+r,'#cddfec',2*u);
        mark(x-r,mid+r,x+r,mid-r,'#cddfec',2*u);
      } else {
        mark(x-r*d*.6,mid-r,x+r*d*.6,mid,'#b5dcea',2*u);
        mark(x-r*d*.6,mid+r,x+r*d*.6,mid,'#b5dcea',2*u);
      }
    }
    mark(0,header,W,header,'#335164');
    mark(mode*W/3,header,(mode+1)*W/3,header,tone,2*u);
    for(const {i,id,x,y,w,h,cx,cy,art,s} of cells){
      const m=BOSS_MAP[id],r=min(w*.386,art*.445);
      const g=c.createRadialGradient(cx,cy,0,cx,cy,max(w,h)*.71);
      g.addColorStop(0,mode===2?'#3a3940':'#224258');
      g.addColorStop(.62,'#12293b'); g.addColorStop(1,'#091826');
      c.fillStyle=g; c.fillRect(x,y,w,h);
      c.strokeStyle='#38576a'; c.lineWidth=.83*s; c.strokeRect(x,y,w,h);
      for(let j=-9;j<=9;j++){
        const a=cx+j*w/18;
        mark(a,y,a,y+h,j?'#9edfff09':'#9edfff18',s*.83);
      }
      for(let j=-9;j<=9;j++){
        const b=cy+j*w/18;
        if(b>y&&b<y+h) mark(x,b,x+w,b,j?'#9edfff09':'#9edfff18',s*.83);
      }
      for(let j=0;j<4;j++){
        for(const t of [.69,1]){
          c.beginPath(); c.arc(cx,cy,r*t,j*PI/2+.048,j*PI/2+1.522);
          c.strokeStyle='#aad9ee22'; c.lineWidth=.88*s; c.stroke();
        }
      }
      for(let j=0;j<72;j++){
        const a=j*TAU/72,l=j%9?2:6;
        mark(cx+cos(a)*(r-l*s),cy+sin(a)*(r-l*s),cx+cos(a)*(r+2*s),cy+sin(a)*(r+2*s),
          j%9?'#a4d6ea33':'#a4d6ea83',.93*s);
      }
      const left=x+16*s,top=y+20*s,bottom=y+h-40*s;
      label('0'+(i+1),left,top,13*s,tone,w*.11,true);
      mark(left+24*s,top-5*s,left+24*s,top+5*s,'#628398',s);
      label(id.toUpperCase(),left+34*s,top,13*s,'#cfdeea',w*.41,true);
      label('WAVE 50/100',x+w-16*s,top,11.7*s,'#8dafc7',w*.33,true,'right');
      label(m.name,left,bottom,20*s,'#f4f8fe',w-29*s);
      const col=mode===2?'#e18e69':i===5||i===7?'#69ecff':'#ffbb66';
      c.beginPath(); c.arc(left+5*s,bottom+21*s,4.2*s,0,TAU);
      c.strokeStyle=col; c.lineWidth=1.3*s; c.stroke();
      c.fillStyle=col; c.fillRect(left+4*s,bottom+20*s,2*s,2*s);
      label(m.label+'  ·  ×2.5',left+17*s,bottom+21*s,12*s,col,w-47*s,true);
      for(const d of [-1,1]) {
        const a=cx+d*(w*.5-7*s),b=y+7*s;
        mark(a,b,a-d*8*s,b,'#69879a',1.18*s); mark(a,b,a,b+8*s,'#69879a',1.18*s);
      }
    }
    c.restore();
  }
  function show(v,t) {
    const {c,ratio,cells,zoom,mode}=v,over=mode===1,dead=mode===2;
    c.drawImage(v.base,0,0);
    for(const cell of cells) {
      const {id,cx,cy,w,art,e,p}=cell, m=BOSS_MAP[id];
      const [span,depth,a,offset]=m.layout;
      const shield=over&&(id==='city'||id==='capital');
      const room=shield?(id==='city'?94:111):0;
      const size=min(w*.935/max(span,room),art/max(depth,room))*zoom*
        (dead&&id==='capital'?.86:dead&&id==='jungle'?.91:1);
      e.odo=t*8.3; e.tbS.shT=over?t+1:0; e.tbS.rushT=over?t+1:0; e.tbS.dashT=over?t+1:0;
      e.tbS.lzT=over?t+1:0;
      p.rotorPhase=t*8.11+.26;
      p.turretAngle=a+(id==='city'?.16:-.116)+.057*sin(t*1.2); p.turret2=a-.39*cos(t);
      p.lamp=over?a-.96+sin(t*.81)*.25:0;
      p.firing=over&&id!=='island'&&cos(t*4.56+cell.i)>.96;
      p.barrelRecoil=p.firing?.86:0;
      local(c,cx*ratio,cy*ratio,0,size*ratio);
      if(!shield) c.translate(-offset*cos(a),-offset*sin(a));
      render(c,id,e,0,0,a,t,dead?null:p,dead?1:0,true,true);
      c.restore();
    }
  }
  function hideGallery() {
    if(!gallery) return;
    cancelAnimationFrame(gallery.frame);
    gallery.el.removeEventListener('click',tap);
    window.removeEventListener('keydown',key,true);
    window.removeEventListener('resize',resize);
    gallery.el.remove(); gallery=null;
  }
  function change(step) {
    const v=gallery;
    if(!v) return;
    v.mode=(v.mode+3+step)%3;
    const over=v.mode===1;
    if(over) sprite(flare);
    for(const cell of v.cells){
      cell.e.tbS={ph:over?2:0,core:over&&cell.id==='capital'};
      cell.p={pod:over?1:0,telegraph:over?.96:0,
        special:over?(cell.id==='jungle'?'drn':cell.id==='island'?'para':'rkt'):''};
    }
    v.el.setAttribute('aria-label','THE FORT / ASTRA — THEATER BOSSES (01–08). '+tags[v.mode]+
      '. Click or use arrow keys to cycle modes. Escape closes.');
    blueprint(v); show(v,v.time);
  }
  function key(e) {
    if(e.key==='Escape') hideGallery();
    else if(e.key==='ArrowLeft'||e.key==='ArrowRight') change(e.key==='ArrowLeft'?-1:1);
    else return;
    e.preventDefault(); e.stopPropagation();
  }
  function resize() {
    if(gallery) renderGallery({...gallery.opts,time:gallery.time,mode:modes[gallery.mode]});
  }
  function tap(e) {
    if(!gallery) return;
    const {W,H,el,unit,header}=gallery,rect=el.getBoundingClientRect();
    const scale=min(rect.width/W,rect.height/H);
    const x=(W/2-(e.clientX-rect.left-rect.width/2)/scale)/unit;
    const y=H/2+(e.clientY-rect.top-rect.height/2)/scale;
    if(y<header&&x<52) hideGallery();
    else change(y<header&&x>302&&x<350?-1:1);
  }
  function renderGallery(opts={}) {
    const mode=modes.indexOf(opts.mode??'live');
    if(mode===-1) throw new RangeError('Unknown boss gallery mode '+opts.mode);
    hideGallery();
    const W=max(320,opts.width||window.innerWidth||1440),H=max(280,opts.height||window.innerHeight||900);
    const ratio=min(4096/max(W,H),clamp(opts.dpr??2,1,3));
    const unit=min(W/850,H/620,1.16),header=70*unit,gap=11*unit;
    const el=canvas(W*ratio,H*ratio), w=(W-5*gap)/4,h=(H-header-3*gap)/2;
    el.id='v2BossGallery';
    el.style.cssText='position:fixed;inset:0;width:100vw;height:100vh;object-fit:contain;display:block;z-index:2147483647;background:#06111d;pointer-events:auto;touch-action:none;cursor:pointer';
    const cells=ids.map((id,i)=>{
      const s=min(w/328,h/309,1.29),x=gap+(i%4)*(w+gap),y=header+gap+(i>>2)*(h+gap),art=h-97*s;
      return {x,y,w,h,art,s,i,id,cx:x+w/2,cy:y+36*s+art/2,e:{tb:id,r:BOSS_MAP[id].r,wob:i,air:BOSS_MAP[id].air}};
    });
    const v=gallery={opts,el,c:el.getContext('2d'),base:canvas(el.width,el.height),W,H,header,unit,ratio,
      cells,mode,zoom:clamp(opts.zoom??1,.35,1.16),time:opts.time??.87,frame:0};
    v.c.imageSmoothingQuality='high';
    change(0);
    (document.body||document.documentElement).appendChild(el);
    window.addEventListener('keydown',key,true); window.addEventListener('resize',resize);
    el.addEventListener('click',tap);
    if(opts.animate!==false) {
      let last=performance.now();
      function tick(t) {
        if(v!==gallery) return;
        if(!el.isConnected) { hideGallery(); return; }
        if(t-last>=1000/30) {
          v.time+=(t-last)*.001; last=t; show(v,v.time);
        }
        v.frame=requestAnimationFrame(tick);
      }
      v.frame=requestAnimationFrame(tick);
    }
    return el;
  }
  V.bosses={
    version:'2.0.0',enabled:true,ids,renderGallery,hideGallery,
    clearCache() {
      cache.clear(); transitions=new WeakMap();
      hits=misses=draws=lights=0;
    },
    stats() {
      return {cachedSprites:cache.size,cacheHits:hits,cacheMisses:misses,draws,lightsSubmitted:lights,active:active()};
    }
  };
})(window.FORT_V2);
