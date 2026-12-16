/* The Fort v2.0 | Astra emplacements and field architecture
 * Local art uses +X forward. Construction dimensions and unit positions are
 * world coordinates. Only private bake surfaces and the gallery use paths.
 */
(function (V) {
  'use strict';
  if (!V?.on || V.emplacements) return;
  const api = V.api || {}, {sin,cos,min,max,abs,PI,ceil,floor,round} = Math;
  const TAU = PI*2, Q = PI/2, finite = Number.isFinite;
  const num = (v,f=0) => finite(v) ? v : f;
  const clamp = (v,lo=0,hi=1) => max(lo,min(hi,num(v,lo)));
  const positive = (v,f=1) => finite(v) && v>0 ? v : f;
  const valid = p => finite(p?.x) && finite(p?.y);
  const list = v => Array.isArray(v) ? v : empty;
  const empty = [], sequence = (n,f) => Array.from({length:n},(_,i)=>f(i));
  const active = () => V.emplacements.enabled && (api.GFX?.tier ?? api.gfxTier?.() ?? (api.isHQ?.() ? 1 : 0)) >= 1;
  const now = () => num(api.G?.time);
  const level = k => num(api.L?.(k));
  const tier = (k,end) => clamp(api.tierOf?.(k)|0,0,end);
  const design = () => clamp(api.fortDes?.() ?? api.tierOf?.('walls') ?? 0,0,6)|0;

  // Descriptors are the entire, finite key space. In particular, neither
  // inspection nor changing zoom creates a second copy of a combat part.
  const cache = new Map(), composites = new Map();
  let id=0,hits=0,misses=0,draws=0,lights=0,budget=28,preview=false;
  let ink,seed,side;
  function composite(slot,k0,k1,k2,k3,k4,x0,y0,w,h,maxDim,paintFn) {
    let e=composites.get(slot);
    if(e && e.k0===k0 && e.k1===k1 && e.k2===k2 && e.k3===k3 && e.k4===k4) { ++hits; return e; }
    ++misses;
    const scale=min(8,(maxDim-4)/max(1,w,h));
    const cw=max(1,min(maxDim,ceil(w*scale)+4)), ch=max(1,min(maxDim,ceil(h*scale)+4));
    const bx=(cw-4)/max(1,w), by=(ch-4)/max(1,h), b=min(bx,by);
    const cv=canvas(cw,ch);
    const g=cv.getContext('2d');
    g.setTransform(b,0,0,b,-x0*b+2,-y0*b+2);
    g.imageSmoothingQuality='high';
    const prevDraws=draws, prevHits=hits, prevMisses=misses;
    try { paintFn(g); } finally { draws=prevDraws; hits=prevHits; misses=prevMisses; }
    e={k0,k1,k2,k3,k4,c:cv,x:x0-2/b,y:y0-2/b,w:cv.width/b,h:cv.height/b};
    composites.set(slot,e);
    return e;
  }
  function drawComposite(c,e) {
    ++draws;
    c.drawImage(e.c,e.x,e.y,e.w,e.h);
  }
  function canvas(w,h) {
    const c=document.createElement('canvas');
    c.width=ceil(w); c.height=ceil(h);
    return c;
  }
  function part(w,h,paint,ox=w/2,oy=h/2,big=false) {
    return {key:++id,w,h,ox,oy,paint,cap:big?512:256};
  }
  function slab(w,h,paint,ox=w/2,oy=h/2) {
    return part(w,h,paint,ox,oy,true);
  }
  function bakePart(p) {
    const {key,w,h,ox,oy,paint,cap}=p;
    // Leave room for filtering and stay below ChaosGL2's dedicated 512px
    // terrain/fort slots so different modules can coexist on atlas pages.
    const b=min(16,(cap-6)/max(w,h));
    const c=canvas(w*b+4,h*b+4);
    ink=c.getContext('2d');
    ink.setTransform(b,0,0,b,ox*b+2,oy*b+2);
    ink.lineJoin=ink.lineCap='round';
    seed=key*7919+73; side=1;
    try { paint(); } finally { ink=null; }
    const s={c,b,ox:ox+2/b,oy:oy+2/b,w:c.width/b,h:c.height/b,sd:null};
    cache.set(p,s); ++misses;
    return s;
  }
  function sprite(p) {
    if(!warm) {
      for(const effect of maps.values()) bakePart(effect);
      bakePart(burst); warm=true;
    }
    const s=cache.get(p);
    if(!s) return bakePart(p);
    ++hits;
    return s;
  }
  function bakeShadow(s) {
    const k=2, d=canvas(s.c.width/k+6,s.c.height/k+6), a=d.getContext('2d');
    a.imageSmoothingQuality='high';
    a.drawImage(s.c,3,3,s.c.width/k,s.c.height/k);
    a.globalCompositeOperation='source-in';
    a.fillStyle='#000'; a.fillRect(0,0,d.width,d.height);
    d.k=k/s.b; d.u=3*d.k; // ChaosGL2 shadow blend
    return d;
  }
  function draw(c,s,x=0,y=0,k=1,h=k) {
    ++draws;
    c.drawImage(s.c,x-s.ox*k,y-s.oy*h,s.w*k,s.h*h);
  }
  function put(c,p,x=0,y=0,k=1,h=k) {
    draw(c,sprite(p),x,y,k,h);
  }
  function shade(c,s,x,y,alpha,k=1,h=k) {
    const d=s.sd || (s.sd=bakeShadow(s)), a=c.globalAlpha;
    c.globalAlpha=a*alpha;
    c.drawImage(d,x-(s.ox+d.u)*k,y-(s.oy+d.u)*h,d.width*d.k*k,d.height*d.k*h);
    ++draws; c.globalAlpha=a;
  }
  function shadePart(c,p,x=0,y=0,z=1,a=0,k=1,h=k) {
    shade(c,sprite(p),x+z*(.68*cos(a)+sin(a)),y+z*(cos(a)-.68*sin(a)),.54,k,h);
  }
  // Project all elevated parts away from the same northwest key light.
  function drop(c,p,x=0,y=0,z=1,a=0,k=1,h=k) {
    const s=sprite(p);
    shade(c,s,x+z*(.68*cos(a)+sin(a)),y+z*(cos(a)-.68*sin(a)),.54,k,h);
    draw(c,s,x,y,k,h);
  }
  function local(c,x,y,a=0,k=1) {
    c.save(); c.translate(x,y); if(a) c.rotate(a); if(k!==1) c.scale(k,k);
  }

  // ── Bake-only paint shop. Fine grooves have a dark cut and a lit far lip.
  const black = '#090f16', steel = '#969fa7', rim = '#c4ccd4', blue = '#55eaff',
    red = '#ff3431', amber = '#ffad35', sand = '#b49466', ram = '#384452',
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
    ink.save(); ink.translate(.035,.09*side); line(p,'#eaf6ff68',w); ink.restore();
    line(p,'#050b14ad',w);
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
      box(u,v,.045+rnd()**3*.53,.035+rnd()*.075,rnd()>.5?'#edf5ff47':'#060b1380');
    }
  }
  function patch(x,y,w,h,mode) {
    for(let i=0;i<14;i++){
      const u=x+rnd()*w, v=y+rnd()*h, r=w*(.06+rnd()*.18), t=h*(.11+rnd()*.22);
      const col = mode===1 ? (i%2?'#23291e97':'#795c4294') :
        mode===2 ? (i%2?'#653a2985':'#efcf915d') : (i%2?'#202e418a':'#c0d4db55');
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
    poly(p,grad(x,side>0?y:Y,X,side>0?Y:y,tone(col,.22),col,tone(col,-.23)),black,depth*1.42);
    ink.save(); ink.clip();
    if(camo) patch(x,y,X-x,Y-y,camo);
    if(grain) wear(x,y,X-x,Y-y,grain);
    for(let i=0;i<l;i+=2){
      const u=p[i], v=p[i+1], U=p[(i+2)%l], W=p[(i+3)%l];
      const dot=((U-u)*side-(W-v)*.55)*Math.sign(area)/(Math.hypot(U-u,W-v)||1);
      const q=[u,v,U,W];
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

  const olive='#626e48', pine='#45543b', brass='#d8a452', ivory='#e4e7df',
    navy='#253342', gunmetal='#464f56', alloy='#798998', graphite='#202930',
    tan='#ae9367', cement='#858883', yellow='#f4bc36', rust='#9e5134',
    cyan='#36e4ff', mint='#4bffa8', orange='#ff7628', white='#fff6d8';
  function oct(x,y,w,h,col,cut,d=.22,camo=0,grain=20) {
    const t=min(cut,w*.86,h*.86);
    plate([x-w+t,y-h,x+w-t,y-h,x+w,y-h+t,x+w,y+h-t,x+w-t,y+h,
      x-w+t,y+h,x-w,y+h-t,x-w,y-h+t],col,d,camo,grain);
  }
  function arc(x,y,r,a,b,col,w) {
    ink.beginPath(); ink.arc(x,y,r,a,b); finish(null,col,w);
  }
  function ring(x,y,r,col,w) { arc(x,y,r,0,TAU,col,w); }
  function roundels(x,y,r,n,fn,start=0) {
    for(let i=0;i<n;i++) {
      const a=start+TAU*i/n;
      at(x+r*cos(a),y+r*sin(a),a,()=>fn(i));
    }
  }
  function flange(x,y,r,col=gunmetal,n=10) {
    oval(x,y+.14,r+.16,r+.16,shadowInk);
    oval(x,y,r,r,grad(x-r,y-r,x+r,y+r,rim,col,tone(col,-.56)),black,.18);
    ring(x,y,r*.85,tone(col,-.48),r*.07);
    oval(x,y,r*.74,r*.74,roll(y,r,col),black,.12);
    if(n) roundels(x,y,r*.91,n,()=>bolts(0,0,0,0,1,min(.17,r*.068)));
  }
  function beam(x,y,X,Y,r,col=steel) {
    at(x,y,Math.atan2(Y-y,X-x),()=>tube(0,0,Math.hypot(X-x,Y-y),r,col));
  }
  function stripe(x,y,w,h,col=yellow,pitch=h*1.54) {
    ink.save(); ink.beginPath(); ink.rect(x,y,w,h); ink.clip();
    box(x,y,w,h,graphite);
    for(let u=x-pitch;u<x+w+h;u+=pitch)
      poly([u,y,u+pitch*.5,y,u+pitch*.5-h*.62,y+h,u-h*.62,y+h],col);
    box(x,y,w,h*.13,sun); box(x,y+h*.77,w,h*.23,shadowInk);
    ink.restore();
  }
  function grid(x,y,w,h,pitch,col='#18252c9e',size=.085) {
    for(let i=x;i<x+w+.01;i+=pitch) line([i,y,i,y+h],col,size);
    for(let i=y;i<y+h+.01;i+=pitch) line([x,i,x+w,i],col,size);
  }
  function grit(x,y,w,h,n,r=.35) {
    for(let i=0;i<n;i++) {
      const q=.04+r*rnd();
      box(x+w*rnd(),y+h*rnd(),q,q*.68,i%3?'#15131348':'#faf5de41');
    }
  }
  function stain(x,y,w,h,col='#100f10') {
    at(x,y,0,()=>{
      ink.scale(w,h);
      oval(0,0,1,1,stops(ink.createRadialGradient(0,0,.04,0,0,1),[col+'ac',col+'62',col+'00']));
    });
  }
  function bag(x,y,w,h,col=sand) {
    const r=h*.5;
    oval(x+.09,y+.18,w*.54,r*1.08,shadowInk);
    const a=x-w/2,b=y-r;
    poly([a,y,a+.18,b+.11,a+w*.26,b,a+w*.63,b+.06,a+w-.1,b,a+w,y,
      a+w-.21,y+r,a+w*.4,y+r-.06,a+.22,y+r],roll(y,r,col),tone(col,-.67),.12);
    groove([a+.28,y-r*.49,a+w*.5,y-r*.67,a+w-.32,y-r*.46],.079);
    for(const i of [-1,1]) line([x+i*w*.43,y-r*.23,x+i*w*.32,y,x+i*w*.42,y+r*.27],shadowInk,.11);
    grit(a+.23,b+.29,w-.48,h-.6,9,.12);
  }
  function bags(r,n,h=1.9) {
    roundels(0,0,r,n,i=>at(0,0,Q+(rnd()-.5)*.1,()=>bag(0,0,TAU*r/n*1.03,h,tone(sand,rnd()*.2-.1))));
  }
  function hesco(x,y,w,h,col='#92805d') {
    panel(x,y,w,h,col,.33,.23);
    grit(x+.25,y+.25,w-.6,h-.6,round(w*h*2),.21);
    grid(x+.2,y+.2,w-.4,h-.4,min(w,h)/4,'#1317149c',.11);
    bolts(x+.27,y+.26,x+w-.27,y+.26,4,.12);
  }
  function net(x,y,w,h) {
    ink.save();
    const p=[x-.36,y+.8,x+w*.66,y-.55,x+w,y+.2,x+w+.46,y+h*.71,x+w*.3,y+h,x,y+h*.75];
    poly(p,'#586840aa',graphite,.18); ink.clip();
    patch(x,y,w,h,1);
    at(x+w/2,y+h/2,.63,()=>grid(-w-h,-w-h,2*(w+h),2*(w+h),.85,'#1b251bcc',.12));
    grit(x,y,w,h,70,.35); ink.restore();
    for(let i=0;i<p.length;i+=2) dome(p[i],p[i+1],.21,olive);
  }
  function crate(x,y,w,h,col=olive) {
    panel(x,y,w,h,col,.28,.19);
    for(const f of [.19,.79]) {
      const u=x+w*f;
      tube(u-.21,y+h*.5,.42,h*.48,tone(col,-.17));
      bolts(u,y+.29,u,y+h-.29,2,.11);
    }
    groove([x+.1,y+h*.49,x+w-.1,y+h*.49]);
    box(x+w*.39,y+h*.21,w*.23,h*.13,ivory);
    wear(x,y,w,h,10);
  }
  function tyre(x,y,w,h) {
    tube(x-w*.5,y,w,h*.5,'#22262b');
    for(let i=1;i<9;i++) {
      const u=x-w*.5+w*i/9;
      groove([u,y-h*.41,u+.14,y,u,y+h*.41],.12);
    }
  }
  function tracks(w,y,h) {
    sides(()=>{
      panel(-w/2,y-h/2,w,h,graphite,.6,.18);
      for(let i=-w/2+.2;i<w/2-.4;i+=.79) {
        box(i,y-h*.47,.5,h*.94,roll(y,h*.5,'#353b40'));
        line([i+.24,y-h*.42,i+.48,y,i+.24,y+h*.42],'#929891',.09);
      }
      tube(-w*.45,y-h*.46,w*.9,.16,steel);
    });
  }
  function cockpit(x,y,w,h,col) {
    oct(x,y,w,h,col,.88,.25,0,32);
    sides(()=>{
      tube(x-w*.64,y+h*.98,w*1.39,.16,gunmetal);
      eye(x+w-.33,y+h*.7,.26,white);
    });
    glass(x+w*.26,y,w*.27,h*.82,false,2,true);
    panel(x-w*.89,y-h*.68,w*.59,h*1.36,col);
    vent(x+w*.64,y-h*.54,w*.28,h*1.08,3);
  }

  // Shared immutable emission maps. The first sprite lookup warms the small
  // palette together so a change of strobe phase never allocates a sprite.
  const maps=new Map(), colors=[white,amber,orange,red,cyan,mint];
  const rgb=[[1,.9,.64],[1,.54,.08],[1,.26,.04],[1,.05,.03],[.1,.77,1],[.1,1,.45]];
  for(const col of colors) maps.set(col,part(6,6,()=>{
    box(-3,-3,6,6,stops(ink.createRadialGradient(0,0,0,0,0,3),
      ['#ffffff',col+'9a',col+'4a',col+'1c',col+'00']));
    oval(0,0,.94,.94,stops(ink.createRadialGradient(0,0,0,0,0,.94),[white,col,col+'00']));
  }));
  const burst=part(8,5,()=>{
    for(let i=0;i<13;i++) {
      const a=i*TAU/13, r=i===0?5.63:1+1.23*rnd();
      poly([.13,-.35,.97+r*cos(a),r*sin(a),.13,.35],i%2?'#ffa02ac7':'#ffed9cdc');
    }
    oval(1.24,0,1.71,.49,'#fffee8');
  },1.24);
  let warm=false;
  const ARTY_RAD=[0,8,14,17], TANK_Y=[-36,-11], FIRE_Y=[-36,-11,24];
  const _rwyGeo={w:200,y:82};
  // Fast additive glow inside an existing globalCompositeOperation='lighter' pass.
  function glowAdd(c,col,x,y,w,h,alpha,baseAlpha) {
    if(alpha<.01) return;
    c.globalAlpha=baseAlpha*clamp(alpha);
    put(c,maps.get(col),x,y,w/3,h/3);
  }
  function glow(c,col,x,y,w,h,alpha) {
    if(alpha<.01) return;
    c.save(); c.globalCompositeOperation='lighter'; c.globalAlpha*=clamp(alpha);
    put(c,maps.get(col),x,y,w/3,h/3); c.restore();
  }
  function light(x,y,r,col,power) {
    if(preview || budget<=0 || !api.isAAA?.() || !V.chaosgl2?.submitLight ||
      !finite(x) || !finite(y) || !finite(r) || !finite(power) || power<=.01) return;
    const v=rgb[colors.indexOf(col)];
    V.chaosgl2.submitLight(x,y,r,v[0],v[1],v[2],power);
    --budget; ++lights;
  }
  function localLight(x,y,a,k,u,v,r,col,power) {
    light(x+k*(u*cos(a)-v*sin(a)),y+k*(u*sin(a)+v*cos(a)),r,col,power);
  }
  function muzzle(c,x,y,r,cold) {
    const prev=c.globalAlpha;
    c.save(); c.globalCompositeOperation='lighter';
    glowAdd(c,cold?cyan:orange,x+r,y,5.2*r,3.67*r,.94,prev);
    if(cold) glowAdd(c,white,x+r,y,3.24*r,.49*r,1,prev);
    else { c.globalAlpha=prev; put(c,burst,x,y,r); }
    c.restore();
  }

  // ── Emplacement paint shop. Fixed foundations, swivels, slides and rotors
  // have independent silhouettes. Positions here are local to their bearings.
  const armor=[olive,'#75815c','#9b926f','#6b807c','#536679','#435469','#303e55'];
  function footing(r,t,style=0) {
    const col=armor[t], hi=t>=4;
    if(!style) {
      oval(0,0,r,r,'#524634',black,.28);
      grit(-r*.68,-r*.68,r*1.34,r*1.34,98);
      bags(r-.73,round(r*2.1),1.96);
    } else if(style===1) {
      oct(0,0,r*.94,r*.94,hi?alloy:cement,t===1?1.36:r*.48,.37,0,78);
      sides(()=>{
        stripe(-r*.43,r*.77,r*.86,.75,hi?cyan:yellow);
        for(const d of [-1,1]) flange(r*.72*d,r*.58,.52,ram,4);
      });
    } else {
      flange(0,0,r,gunmetal,20);
      roundels(0,0,r*.83,style===2?4:6,i=>{
        oct(0,0,r*.19,r*(style===2?.35:.27),col,.59,.2);
        if(hi) box(-.3,-r*.19,.23,r*.38,cyan);
        else vent(-.52,-.78,1.1,1.56,3);
      },style===2?PI/4:0);
    }
    flange(0,0,r*.72,hi?navy:gunmetal,16);
    ring(0,0,r*.48,black,.38);
    roundels(0,0,r*.61,24,i=>box(-.14,-.06,i%3?.32:.54,.12,i%6?steel:hi?cyan:amber));
  }
  function sensor(x,y,r,col=cyan) {
    oct(x,y,r*1.41,r*1.09,graphite,r*.48,.14);
    eye(x+r*.29,y,r*.74,col);
    eye(x-r*.77,y-r*.41,r*.32,red);
    box(x-r,y+r*.35,r*.54,r*.15,white);
  }
  function hatch(x,y,r,col) {
    flange(x,y,r,col,8);
    tube(x-r*.39,y,r*.78,r*.14,gunmetal);
    bolts(x-r*.28,y,x+r*.28,y,2,.09);
  }
  function ribs(x,y,w,h,n,col=alloy) {
    for(let i=0;i<n;i++) panel(x+w*i/n,y,w*.74/n,h,col,.1,.1);
  }
  function bank(x,y,w,h,n=5) {
    panel(x,y,w,h,navy,.32,.17);
    ribs(x+.2,y+.13,w-.31,h-.26,n,steel);
    line([x+.18,y+h*.52,x+w-.18,y+h*.52],cyan,.22);
  }
  function cannon(len,r,col=gunmetal,port=true) {
    tube(0,0,len,r,col);
    tube(.36,0,len*.52,r*1.45,tone(col,.1));
    for(const u of [.28,.48,.61,.87]) tube(len*u,0,r*.49,r*1.22,ram);
    tube(len-r*2.4,0,r*2.4,r*(port?1.48:1.13),graphite);
    if(port) for(let j=0;j<3;j++) groove([len-r*(.63+j*.6),-r,len-r*(.63+j*.6),r],r*.29);
    oval(len,0,r*.28,r*1.11,black,steel,.08);
  }
  function rail(len,r,kinetic=false) {
    tube(0,0,len*.95,r*.71,graphite);
    sides(()=>{
      plate([1,.34*r,len*.96,.34*r,len,r*.79,len*.84,r*1.33,
        len*.48,r*1.34,len*.42,r*1.62,1,r*1.62],kinetic?rim:alloy,.16,0,17);
      line([2,.34*r,len*.93,.34*r],cyan,.24*r);
      for(let i=0;i<5;i++) groove([len*(.47+i*.07),r*.68,len*(.44+i*.07),r*1.3]);
    });
    if(kinetic) for(let i=0;i<4;i++) {
      const x=len*(.33+i*.14);
      panel(x,-r*1.76,r*.82,r*3.52,ram,.21,.18);
      box(x+r*.26,-r*1.52,r*.22,r*3.04,cyan);
    }
  }
  function rotary(len) {
    for(let i=-2;i<=2;i++) tube(1,i*.38,len-1,.205,steel);
    for(const u of [.34,.46,.77,.92]) tube(u*len,0,.71,1.19,ram);
    panel(1,-1.41,len*.23,2.82,gunmetal,.34,.17);
    vent(1.4,-.8,len*.14,1.6,4);
  }
  const spin=part(3,3,()=>{
    ring(0,0,1.05,'#d7e7ed9d',.39);
    roundels(0,0,.72,6,()=>oval(0,0,.31,.31,black,ivory,.11));
    arc(0,0,1.18,.2,2.56,'#ffffffbc',.16);
    arc(0,0,.53,3.6,6.2,steel,.24);
  });
  const spinBlur=part(6,2.4,()=>{
    for(let i=-2;i<=2;i++) box(-3,i*.39,6,.29,grad(-3,0,3,0,'#56678400','#ccf5fff5','#a2ddff32'));
  });
  function gunShield(x,r,col) {
    sides(()=>{
      plate([x,-.1,x+.78,-.1,x+.56,r*.78,x-.68,r,x-1.23,r-.39,x-.24,r*.63],col,.16,0,13);
      bolts(x+.13,.46,x,r*.54,3);
    });
  }
  function paintNest(t) {
    const col=armor[t];
    footing(6.61,t,t===0?0:t<3?1:t===4?3:2);
    if(t===1||t===2) sides(()=>{
      oct(0,5.09,4.29,1.11,col,.55,.18,1);
      vent(-2.74,4.73,3.51,.7,7);
      bolts(1.71,5.07,3.37,5.07,3,.13);
    });
    if(t===0) {
      crate(-4.9,-3.14,2.16,3.42,pine);
      for(let i=0;i<8;i++) at(-3.8+rnd()*3,1.6+rnd()*2.2,rnd(),()=>tube(0,0,.8,.13,brass));
    }
    if(t===4) roundels(0,0,5.42,8,()=>eye(0,0,.43,mint),PI/8);
    if(t===5) sides(()=>bank(-2.7,4.5,5.4,1.44,7));
  }
  const nestLen=[9.81,10.07,11.62,10.75,11.3,12.28];
  function paintSentry(t) {
    const col=armor[t], len=nestLen[t];
    if(!t) {
      dome(-2.21,1.68,1.49,olive);
      beam(-1.7,1.72,.1,.35,.34,pine);
      cannon(len,.34,gunmetal,false);
      gunShield(2,2.24,pine);
      panel(-2.41,-.66,5.68,1.32,graphite);
      crate(-1.27,-2.85,2.55,1.71,pine);
      for(let i=0;i<6;i++) tube(-.63,-1.46+i*.16,1,.095,brass);
      vent(2.3,-.39,2.2,.78,6);
      bolts(-2,0,1.51,0,5); return;
    }
    if(t===1) sides(()=>{
      at(0,1.22,0,()=>cannon(len,.38,graphite));
      crate(-3.41,1.71,3.35,1.76,col);
    });
    else if(t===3) rotary(len);
    else if(t===5) rail(len,1.02);
    else cannon(len,t===2?.69:.54,gunmetal);
    if(t===1) gunShield(2.32,3.83,col);
    if(t===3) {
      tube(-4.44,-2.1,5,1.54,olive);
      ribs(-3.95,-3.46,3.61,2.74,6,pine);
      for(let j=0;j<8;j++) tube(-3.2+.39*j,-1.59+.13*j,.33,.38,brass);
    }
    oct(-.61,0,3.26,t===1?1.87:2.36,col,1,.24,t===2?2:0,38);
    if(t===2) {
      panel(-1.96,-3.36,4.36,1.89,tan);
      vent(-1.47,-2.84,2.41,.86,6);
      sensor(.94,2.47,1.1,red);
    }
    if(t>=4) {
      sides(()=>{
        plate([-4,1.33,1.16,1.34,4.07,2,2.7,3.48,-2.2,3.61,-4.47,2.1],alloy,.18);
        if(t===5) bank(-2.5,1.86,4.65,1.39);
        else eye(1.9,2.48,.59,mint);
      });
      flange(-.46,0,2.02,navy,12);
      if(t===4) roundels(-.46,0,1.62,8,()=>eye(0,0,.31,mint));
    }
    if(t<4) hatch(-1.38,0,1.29,col);
    sensor(t>=4?-.46:1.39,0,t>=4?1.06:.68,t===3?amber:cyan);
  }

  function planks(x,y,w,h,n) {
    box(x,y,w,h,'#2c2015');
    const r=h/n;
    for(let i=0;i<n;i++) {
      const b=y+i*r, bh=max(.2,r-.22), col=tone('#7c5f43',rnd()*.16-.08);
      box(x+.1,b+.11,w-.2,bh,col);
      // Flat, strictly straight horizontal woodgrain fibers (zero pillow bevels).
      for(let j=0;j<3;j++) {
        const q=x+.25+rnd()*max(.1,w*.6), len=min(w-(q-x)-.25,w*(.18+rnd()*.32)), v=b+.22+rnd()*max(.1,bh-.3);
        box(q,v,len,.13,j%2?'rgba(32,20,10,.2)':'rgba(218,195,158,.11)');
      }
      // Crisp flat dark plank seam and tiny iron nails near board ends.
      box(x,b,w,.14,'rgba(24,15,8,.52)');
      for(const nx of [x+.55,x+w-.55]) {
        oval(nx,b+r*.33,.13,.13,'#241a11');
        oval(nx,b+r*.68,.13,.13,'#241a11');
      }
    }
  }
  function paintTower(t) {
    const col=armor[t];
    if(t<2) {
      oct(0,0,6.4,6.4,t?gunmetal:'#684d35',.61,.36);
      if(!t) planks(-6.15,-6.14,12.3,12.28,8);
      else { grid(-6,-6,12,12,2,'#0712158c',.2); wear(-6,-6,12,12,64); }
      for(const x of [-5.9,5.9]) for(const y of [-5.9,5.9]) {
        beam(0,0,x,y,.24,t?steel:tan);
        oct(x,y,.88,.88,t?alloy:sand,.19);
        bolts(x,y,x,y,1,.22);
      }
      for(let i=-2;i<=2;i++) bag(-5.1,i*2.14,2.23,2.09);
      for(const x of [1.4,4.27]) beam(x,5,x,10.31,.19,steel);
      for(let i=0;i<6;i++) tube(1.43,5.4+i*.9,2.81,.16,gunmetal);
      if(!t) net(-6.81,-6.69,9.7,5.34);
      else sides(()=>{
        panel(-3.95,4.54,9.18,1.48,pine);
        bolts(-3.58,5.24,4.85,5.24,7,.13);
      });
    } else if(t===2) {
      footing(7.53,t,1);
      sides(()=>{
        oct(-.33,4.91,5.85,1.96,'#a6a391',.7,.24,0,35);
        vent(-4.81,4.36,4,1.19,7);
        glass(2.21,4.92,2.35,.55,true);
      });
    } else {
      footing(7.28,t,t===3?2:3);
      roundels(0,0,4.34,t===3?3:t===4?4:6,()=>{
        plate([-2.34,-1.41,.49,-1.47,2.9,-.55,2.92,.56,.4,1.46,-2.34,1.39],col,.2);
        if(t===5) bank(-.97,-.68,2.43,1.36,4);
        else {vent(-1.37,-.72,1.76,1.45,4); eye(1.26,0,.41,t===4?red:cyan);}
      },PI/4);
    }
    flange(0,0,t<3?2.36:3.28,col);
  }
  const rifleLen=[12.52,14.1,13.86,13.67,12.73,15.47];
  function paintRifle(t) {
    const len=rifleLen[t], col=armor[t];
    if(t<3) {
      oct(-1.9,1.87,2.2,1.11,olive,.49,.15,1);
      beam(-.21,1.87,2.24,.35,.46,pine);
      dome(-2.16,1.11,1.48,pine);
      arc(-2.16,1.11,1.29,-.95,1,steel,.2);
      beam(4.46,0,5.91,1.86,.12);
      beam(4.46,0,5.91,-1.86,.12);
    } else {
      oct(-1.12,0,3.24,2.67,col,1.11,.22,0,31);
      sides(()=>{
        plate([-3,1.7,1.31,1.7,4.46,2.28,3.18,3.28,-2.2,3.26],alloy,.21);
        if(t===5) bank(-2.7,1.97,5.55,1.08,6);
        else vent(-1.94,2.07,3.03,.89,6);
      });
    }
    if(t===5) rail(len,.82,true);
    else {
      cannon(len,t===1?.48:t===4?.7:.33,t===2?tan:graphite,t===1||t===3);
      if(t===1) tube(len-1.62,0,1.55,.82,gunmetal);
      if(t===4) {tube(5.31,0,5.18,.94,ram); eye(len-.59,0,.76,red);}
    }
    plate([-4.1,-.79,-2.41,-.84,-1,-.58,4.24,-.75,4.44,.57,-1.3,.68,-4.38,1.03],
      t===0?'#96683e':t===2?sand:gunmetal,.15,0,21);
    tube(-.94,-.47,4.21,.49,graphite);
    tube(2.39,-.47,1.41,.72,ram);
    eye(3.48,-.47,.45,t===2?amber:t===4?red:cyan);
    if(t>=2) sensor(-1.96,t===2?-1.5:0,t===4?1.51:1.03,t===4?red:mint);
    if(t===3) dome(-1.31,1.32,.7,steel);
  }

  // The foreshortened front face and ribbed roofs are separate planes.
  // Each opening gets a recessed seal, internal glint and corner fasteners.
  function cells(x,y,w,h,n,m,col,square=false,lit=false) {
    oct(x+w/2,y+h/2,w*.5+.19,h*.5+.19,graphite,.38,.17);
    const a=w/n,b=h/m,r=min(a,b)*.38;
    for(let i=0;i<n;i++) for(let j=0;j<m;j++) {
      const u=x+(i+.5)*a,v=y+(j+.5)*b;
      panel(u-a*.47,v-b*.47,a*.94,b*.94,col,.19,.11);
      if(square) panel(u-a*.32,v-b*.33,a*.64,b*.66,'#111923',.16,.09);
      else oval(u,v,r,r,black,rim,.12);
      oval(u,v,r*.53,r*.56,roll(v,r,tone(col,-.39)),black);
      if(lit) box(u-r*.38,v+r*.48,r*.78,.16,cyan);
      bolts(u-a*.38,v-b*.36,u+a*.38,v-b*.36,2,.064);
    }
  }
  function pod(x,y,w,h,n,m,col,square=false,lit=false) {
    const face=min(w*.65,n*h/m*.81), f=x+w-face;
    plate([x,y+.7,x+.64,y,f+.42,y,f+.14,y+h,x+.62,y+h,x,y+h-.62],col,.21,0,28);
    for(let j=0;j<m;j++) {
      const v=y+h*(j+.5)/m;
      tube(x+.27,v,w-face+.13,h/m*.43,col);
      line([x+.41,v-.12,f-.15,v-.12],shadowInk,.1);
    }
    for(const u of [x+.32,f-.62]) {
      panel(u,y,.45,h,steel,.1,.11);
      bolts(u+.2,y+.39,u+.2,y+h-.39,m+1,.094);
    }
    cells(f,y,face,h,n,m,col,square,lit);
    stripe(x+.18,y,w-face-.2,.36,lit?cyan:yellow,.9);
  }
  function paintCarrier(t,sam) {
    const col=armor[t], wide=sam&&t===2;
    if(!sam) {
      footing(9.14,t,t<2?0:t===2?1:3);
      if(t===3) sides(()=>bank(-4.22,5.86,8.44,1.64,9));
      return;
    }
    if(t===4) {
      footing(9.32,t,3);
      roundels(0,0,6.84,4,()=>bank(-1,-2.2,2,4,3),PI/4);
      return;
    }
    if(t>0) {
      for(const x of [-6,6]) for(const y of [-6,6]) {
        beam(x*.57,y*.41,x*1.36,y*1.31,.43,steel);
        oct(x*1.36,y*1.31,.87,.87,ram,.26);
        dome(x*1.36,y*1.31,.35,amber);
      }
      beam(-7,0,-11,0,.45,steel); ring(-11.37,0,.5,rim,.22);
    }
    sides(()=>{
      for(const u of (t===0?[-5.4,5.46]:wide?[-5.2,-1.4,3.71]:[-4.8,-1.1]))
        tyre(u,wide?5.82:4.76,3.32,1.75);
    });
    oct(0,0,8.07,wide?5.49:4.52,col,1.08,.22,t===1?1:0,38);
    if(t===0) cockpit(4.64,0,3.65,4.05,pine);
    else {
      vent(-7.42,-3.41,1.7,6.82,5);
      sides(()=>stripe(4.24,3.67,3.1,.48));
    }
    flange(t===0?-2.17:0,0,4.17,ram,12);
  }
  const samLen=[6.06,8.5,9.37,8.84,10.77], launcherLen=[8.37,8.6,9,6.65,10.64];
  function paintLauncher(t,sam) {
    const col=armor[t], len=(sam?samLen:launcherLen)[t];
    oct(-1,0,4.48,4.93,ram,1.26,.24);
    if(sam&&t===0) {
      sides(()=>pod(-4.59,1.64,10.65,4.58,2,2,pine,true));
      oct(-1.13,0,2.39,1.7,olive,.71);
      sensor(.25,0,1.12,amber);
      tube(-4.36,0,2.26,.36,ram);
    } else if(t===4) {
      sides(()=>{
        const r=sam?3.18:2.58;
        plate([-6,.66,-2,.5,len-1,.57,len,2.6,len-2.26,r*1.69,-2.88,r*2.01,-6,r*1.33],alloy,.23,3,38);
        tube(-5.27,r,len+4.78,1.34,navy);
        tube(-4.92,r,len*.79,1.07,rim);
        cells(len-3.31,r-1.52,3.32,3.04,sam?2:1,sam?2:1,ram,false,true);
        bank(-4.3,r+1.34,5.33,1.12,6);
        line([-.39,r-1.12,len-3.36,r-1.12],cyan,.29);
      });
      sensor(-2,0,.86);
      tube(.15,0,5.36,.46,graphite);
    } else if(t===3) {
      if(sam) pod(-6.29,-6.18,len+6.29,12.36,3,5,'#7d8982',true);
      else {
        oct(.3,0,6.84,5.48,col,.92,.31);
        cells(-5.52,-4.66,11.64,9.32,5,3,alloy,false,true);
        sides(()=>stripe(-3.13,4.91,6.33,.43));
      }
    } else if(t===2) {
      sides(()=>pod(-5.56,.31,len+5.56,sam?5.98:4.97,sam?4:2,2,sam?'#b4a27d':olive,true));
      panel(-4.51,-.34,8.82,.68,gunmetal);
      bolts(-4.15,0,3.9,0,6);
    } else if(sam) {
      sides(()=>pod(-6.48,.36,len+6.48,5.13,3,1,olive));
      sensor(-5.36,0,.78,mint);
    } else {
      pod(-4.29,-4.81,len+4.29,9.62,2,t===0?3:2,t?tan:olive,!!t);
      if(t===1) sides(()=>tube(-4.57,5.16,9.81,.49,steel));
    }
    if(!sam && t<2) sensor(-4.86,0,1,amber);
    else if(t!==4 && (sam?t!==0:t!==3)) {
      panel(-5.8,-3.63,1.3,7.26,gunmetal);
      vent(-5.64,-2.81,.95,5.62,3);
    }
  }

  function paintPit(t) {
    const col=armor[t];
    if(t<3) {
      oval(0,0,10,10,'#5b5140',black,.21);
      stain(0,0,10,10);
      grit(-6.94,-6.94,13.88,13.88,168,.3);
      bags(10,18,2.35);
      crate(-6.53,-5.21,4.48,3.14,pine);
      for(let j=0;j<5;j++) at(-5.82+j*.98,5.91,-1.46,()=>{
        tube(0,0,2.54,.38,brass); tube(.16,0,.21,.43,tan); dome(2.49,0,.29,olive);
      });
    } else {
      footing(10,t,t===3?1:t===6?3:2);
      sides(()=>{
        if(t<5) stripe(-3.91,8.09,7.82,.74);
        else bank(-3.73,7.06,7.46,1.79,8);
      });
    }
    flange(0,0,3.44,col);
  }
  const artyLen=[8,21.67,12.36,14.54,25.8,26.6,25.4];
  function paintArtillery(t) {
    const col=armor[t];
    if(!t) {
      oct(-1,0,3.91,3.36,pine,1.72,.28);
      sides(()=>{
        beam(3.75,0,1.67,3.4,.29,steel);
        panel(1.04,3.13,1.69,.62,graphite);
      });
      flange(-1.11,0,2.73,gunmetal);
      sensor(-1,-2.17,.68,amber);
      return;
    }
    if(t===1) {
      sides(()=>{
        at(0,0,-.41,()=>{
          tube(-12.1,0,11.9,.76,olive);
          beam(-10.46,0,-2.91,-1.89,.29,pine);
          plate([-12.18,-1.85,-11.17,-1.58,-10.98,1.65,-12.41,1.89],gunmetal,.28);
          bolts(-11.59,-1.22,-11.59,1.24,4,.14);
        });
        tube(-1.62,4.23,5.35,.62,pine);
        tyre(1.72,5.47,5.29,2.31);
        beam(3.42,4.33,6.54,1.43,.41,steel);
        dome(-3.62,6.79,1.51,olive);
      });
      oct(-.49,0,4.04,3.66,col,1.45,.27,1,45);
      gunShield(2.97,4.64,olive);
      return;
    }
    if(t<4) {
      sides(()=>{
        for(const x of [-9.2,-3.62,7.43]) tyre(x,7.27,4.95,2.51);
        if(t===3) {
          beam(-6.91,3.59,-12.7,9.83,.64,steel);
          flange(-12.7,9.83,1.16,ram,5);
        }
      });
      oct(-.4,0,12.47,6.48,t===3?alloy:olive,1.59,.31,1,62);
      cockpit(-9.1,0,3.28,6.16,t===3?tan:olive);
      sides(()=>{
        pod(-5.46,.33,artyLen[t]+5.46,5.38,3,t===2?1:2,t===2?pine:tan,t===3);
        if(t===3) bank(-4.81,5.91,10,1.17,10);
      });
      sensor(-5.11,0,1.29,t===3?cyan:amber);
      stencil(1.61,-2.1,t===2?'M 142':'G 03',1.46,ivory,0);
      return;
    }
    if(t===4) tracks(23.52,7.68,3.34);
    else roundels(0,0,10,t===5?4:6,()=>{
      oct(0,0,4.52,1.82,alloy,.76,.28);
      bank(-3.37,-1.43,5.58,2.86,5);
      eye(3.05,0,.7);
    },t===5?PI/4:0);
    oct(-.42,0,11.82,6.63,col,2.28,.28,t===4?1:3,88);
    sides(()=>{
      vent(-10.71,2.74,4.11,2.75,8);
      tube(-4.74,6.22,13.63,.46,steel);
      if(t>4) bank(-5.83,3.43,13.88,2.24,11);
      else {crate(-4.89,3.5,4.89,2.14,tan); hatch(5.27,4.48,1.27,col);}
    });
    if(t===6) {
      flange(-5.56,0,5.62,navy,18);
      roundels(-5.56,0,4.23,8,()=>eye(0,0,.57));
      dome(-5.56,0,2.94,steel); eye(-5.56,0,1.82);
    } else {
      oct(-1.34,0,6.7,4.22,col,2.1,.34,t===4?1:0,48);
      hatch(-3.16,-2.16,1.67,alloy);
      sensor(.14,2.44,1.12);
    }
  }
  function paintSlide(t) {
    const len=artyLen[t];
    if(!t) {
      tube(-1.16,0,9.06,1.27,ram);
      for(const x of [1.21,4.06,7.18]) tube(x,0,.72,1.44,gunmetal);
      oval(7.85,0,.82,1.28,black,steel,.19); return;
    }
    if(t>=5) rail(len,t===6?1.84:1.52,t===6);
    else {
      cannon(len,t===1?1.01:1.24,t===1?pine:gunmetal);
      sides(()=>tube(1,1.42,7.21,.37,steel));
      tube(len*.51,0,3.06,1.52,t===1?olive:alloy);
      stripe(len*.76,-.89,1.21,1.78,ivory,1.1);
    }
    oct(-.64,0,3.42,1.87,gunmetal,.49,.25);
    tube(-5.18,0,3.95,1.34,steel);
    tube(-5.41,0,.96,1.67,graphite);
    if(t>4) bank(-3.58,-1.46,5.28,2.92,6);
    else {vent(-1.29,-1.1,2.85,2.2,5); bolts(-3.7,-1.54,2.1,-1.54,6,.13);}
  }

  function arrayFace(x,y,w,h,col) {
    oct(x,y,w,h,alloy,.67,.22,0,18);
    panel(x-w+.29,y-h+.29,w*2-.58,h*2-.58,navy,.22);
    const n=max(2,floor(2*w)), m=max(3,floor(2*h));
    const a=(2*w-.85)/n,b=(2*h-.85)/m;
    for(let i=0;i<n;i++) for(let j=0;j<m;j++) {
      const X=x-w+.43+i*a,Y=y-h+.43+j*b;
      box(X,Y,a*.83,b*.81,grad(X,Y,X+a,Y+b,tone(col,.24),col,tone(col,-.62)));
      box(X+.11,Y+.13,.16,.13,sun);
    }
    for(const d of [-1,1]) bolts(x-w+.24,y+d*(h-.21),x+w-.24,y+d*(h-.21),5,.1);
  }
  function optical(x,y,r,col=cyan) {
    flange(x,y,r*1.19,navy,14);
    dome(x,y,r,'#a7bbc7');
    tube(x+.2*r,y,1.18*r,.46*r,ram);
    tube(x+1.04*r,y,.41*r,.58*r,alloy);
    eye(x+1.42*r,y,r*.41,col);
    arc(x,y,r*.88,.89,4.67,white,.16);
  }
  function dish() {
    oval(0,0,3.37,7.99,grad(-3,0,3,0,gunmetal,ivory,alloy,navy),black,.24);
    oval(.32,0,2.82,7.62,grad(-2,-6,2,6,'#718491',ram,'#13222e'),rim,.22);
    for(let j=1;j<=4;j++) oval(.32,0,j*.67,j*1.88,null,'#c2d9eab6',.095);
    for(let i=0;i<24;i++) {
      const a=i*TAU/24;
      line([.32,0,.32+cos(a)*2.8,sin(a)*7.52],i%3?steel:ivory,i%3?.073:.16);
    }
    for(const y of [-6.9,0,6.9]) {
      beam(0,y,5.11,0,.18,steel);
      dome(0,y,.33,ivory);
    }
    tube(4.31,0,1.82,.54,ram);
    eye(5.8,0,.4,mint);
  }
  const rearDish=part(7.32,7.32,()=>at(0,0,0,dish,.42));
  const aaLen=[13.17,13.38,14.2,12.61,8.5,7.38,5.2];
  function paintAADeck(t) {
    if(t===1||t===2) {
      tracks(16.32,6.51,2.62);
      oct(0,0,8.36,5.92,armor[t],1.51,.24,t===2?2:1,65);
      sides(()=>{
        vent(-7.49,1.62,3.36,3.61,7);
        tube(-6.51,5.62,12.91,.34,olive);
        stripe(4.49,4.51,2.47,.64);
      });
      flange(0,0,5.05,pine,14);
      if(t===2) net(-8.52,-7.19,8.63,5.1);
    } else if(t===3) {
      sides(()=>{ for(const x of [-6,-2,2,6]) tyre(x,5.69,3.11,2.14); });
      oct(0,0,8.11,5.31,olive,2.02,.28,1,55);
      cockpit(5.82,0,2.11,3.88,olive);
      flange(-.87,0,4.87,ram);
    } else {
      footing(8.48,t,t===0?0:t===6?3:t===5?2:1);
      if(t===0) roundels(0,0,5.96,4,()=>{tube(-2,0,4,.36,pine);flange(1.83,0,.71,steel,4);},PI/4);
    }
  }
  function paintAA(t) {
    const col=armor[t], len=aaLen[t];
    if(t<3) {
      sides(()=>{
        const y=t===0?2.14:3.43;
        at(0,y,0,()=>cannon(len,t===2?.66:.49,t===0?gunmetal:ram));
        if(t===2) {tube(10.24,y,1.44,.82,tan);tube(11.2,y,.29,.84,brass);}
        oct(-.77,y,3.89,.98,col,.44,.15,0,14);
        vent(-2.12,y-.57,3.12,1.14,6);
        if(!t) {
          crate(-3.36,3.31,4.12,1.76,pine);
          for(let i=0;i<6;i++) tube(-2.97+i*.57,4.31,.39,.63,brass);
        }
      });
      if(!t) gunShield(3.56,4.53,olive);
      oct(-.64,0,t?5.26:2.68,t?2.94:1.61,col,1.05,.25,t===2?2:0);
      hatch(.64,0,1.38,olive);
      if(t) sensor(3.44,0,1.06,t===2?amber:mint);
    } else if(t===3) {
      cannon(len,.65,ram);
      oct(-.88,0,4.31,3.4,olive,1.36,.23,1);
      pod(-4.9,-5.46,10.62,4.52,2,2,pine,true);
      arrayFace(-2.49,3.52,2.23,1.69,'#38505e');
      sensor(1.91,1.27,1.26,amber);
    } else if(t===4) {
      sides(()=>pod(-4.7,.51,13.2,4.68,2,1,alloy));
      panel(-2,-.51,7.71,1.02,graphite);
      sensor(-4.17,0,1.36);
      stripe(1.05,-.26,4.4,.52);
    } else if(t===5) {
      sides(()=>bank(-4.7,3.32,8.5,2.26,8));
      optical(1.27,0,3.86); sensor(-4.08,0,1.11);
    } else {
      sides(()=>{
        plate([-6,1,-2,.5,3,1.1,3,6.93,-.16,6.93,-6,3.86],navy,.23);
        bank(-5.31,1.27,3.78,2.69,5);
      });
      arrayFace(1.51,0,3.55,7.41,'#437f99');
      tube(4.97,0,.53,6.47,ram);
      line([5.22,-5.91,5.22,5.91],cyan,.24);
      eye(-3.77,0,.78);
    }
  }
  function paintCIWS(t) {
    if(t<2) {
      rotary(11.16);
      oct(-.54,0,4.86,3.76,ivory,.91,.27);
      sides(()=>{
        tube(.28,3.67,4.69,.67,alloy);
        panel(2.46,1.05,2.69,2,steel);
        bolts(2.79,1.44,4.61,1.44,3);
      });
      if(t) {
        pod(-2.26,3.35,8.53,2.59,3,1,steel,true);
        sensor(1.25,-4.41,1.39,amber);
        vent(2.01,-2.82,1.93,1.47,5);
      }
      flange(-2.79,0,4.24,steel,14);
      dome(-2.79,0,3.82,ivory);
      arc(-2.79,0,3.21,1.02,3.95,'#4b5d7566',.12);
      stencil(-2.74,.77,t?'B2':'01',1.24,'#273347a1',0);
    } else if(t===3) {
      oct(-.41,0,3.21,6.23,alloy,1.1,.24);
      sides(()=>{bank(-5.22,1.17,2.89,4.66,4);optical(1.3,3.48,2.59);});
      tube(-3.83,0,6.13,.34,cyan);
      sensor(-2.23,0,.91,mint);
    } else {
      const r=t===4?4.22:3.57;
      if(t===4) roundels(0,0,4.9,9,i=>{
        if(!i) return;
        panel(-1.61,-.89,4.05,1.78,navy);
        tube(-.56,0,2.6,.42,steel);
        box(-.35,-.1,2.21,.2,cyan);
      });
      else sides(()=>bank(-4.37,2.56,7.6,2.62,7));
      optical(0,0,r); eye(-.71,0,r*.48);
    }
  }
  function paintFlame(t) {
    const col=t<2?'#806845':armor[t];
    oct(-1,0,4.6,5.81,t<2?cement:alloy,1.26,.33,0,39);
    sides(()=>{
      panel(-4.01,4.43,6.08,1.11,gunmetal);
      stripe(-3.28,4.61,4.72,.68,t<2?yellow:cyan);
    });
    oct(-.61,0,4.17,4.58,col,1.07,.24,0,28);
    if(t<2) {
      sides(()=>{
        tube(-5.37,3.13,5.71,1.16,'#b73624');
        for(const u of [-4.32,-1.11]) tube(u,3.13,.57,1.25,steel);
        beam(.31,3.06,2.53,t?1.18:.42,.38,brass);
      });
      for(let i=0;i<=t;i++) {
        const y=t?(i?1.51:-1.51):0;
        tube(.1,y,7.21,.76,gunmetal);
        tube(5.46,y,2.16,1.08,ram);
        for(let n=0;n<3;n++) tube(5.67+n*.42,y,.19,1.09,brass);
        eye(7.41,y,.51,orange);
      }
      vent(-3.57,-1.16,3.7,2.32,7);
    } else if(t===4) {
      bank(-3.87,-3.12,3.93,6.24,5);
      arrayFace(2.63,0,2.98,5.02,'#397d91');
      line([5.6,-3.9,5.6,3.9],blue,.31);
    } else {
      sides(()=>bank(-4.14,.31,4.11,3.53));
      if(t===2) optical(2.21,0,3.14);
      else for(const y of [-3,0,3]) {
        tube(.14,y,6.23,1.08,alloy);
        tube(3.01,y,2.93,1.21,navy);
        eye(6.18,y,.92);
      }
    }
  }

  function paintRadar(t) {
    footing(8.67,t,t?1:0);
    roundels(0,0,5.94,4,()=>{
      panel(-1.16,-1.14,2.32,2.28,alloy);
      beam(-5,-.42,.81,-.91,.29,steel); beam(-5,.42,.81,.91,.29,steel);
      for(let i=0;i<4;i++) beam(-4+i,i%2?.69:-.69,-3+i,i%2?-.69:.69,.12,gunmetal);
      flange(.41,0,.71,ram,5);
    },PI/4);
    flange(0,0,2.73,gunmetal);
    if(t) sides(()=>bank(-6.07,1.27,2.56,3.21,4));
    oct(0,6.96,3.38,1.49,navy,.32,.24);
    vent(-2.89,6.14,1.41,1.64,4);
    panel(-1.09,5.93,3.86,2.09,'#12433d');
    grid(-.94,6.14,3.44,1.53,.51,'#61fff34a');
    line([-.69,7.04,.13,7.32,.45,6.6,.87,7.17,2.29,6.77],mint,.17);
  }
  const sweep=part(21,14,()=>{
    for(let i=0;i<22;i++) {
      const a=-.64+i*.0291;
      ink.beginPath(); ink.moveTo(0,0); ink.arc(0,0,20,a,a+.033); ink.closePath();
      finish('rgba(65,255,156,'+(.018+.19*(i/22)**2)+')');
    }
    for(const r of [9,14,19.9]) arc(0,0,r,-.49,0,'#78ffd054',.13);
    line([1,0,20,0],'#8affcc9e',.16);
  },.53,13);
  function paintMast(t) {
    if(!t) {dish(); return;}
    sides(()=>{
      beam(-2.56,0,.64,6.7,.36,steel);
      oct(-.3,6.54,1.64,1.97,ram,.39);
      stripe(-1.6,6.06,2.64,.52);
    });
    arrayFace(1.42,0,2.21,8.32,'#327981');
    for(let i=0;i<4;i++) line([3.44,-7.84+i*4,3.44,-4.4+i*4],mint,.23);
    tube(-3.61,0,4.77,1.04,gunmetal);
    eye(-1.4,0,.8,mint);
  }

  function paintSilo(t) {
    const col=t<2?cement:t===2?'#9b9582':alloy, trim=t<3?yellow:cyan;
    oct(0,0,10.41,10.41,col,3.51,.36,0,142);
    roundels(0,0,8.9,4,()=>{
      groove([-1.54,-3.43,1.1,-5.96],.14);
      vent(-.61,-2.56,1.46,5.12,5);
      for(const v of [-4.37,4.37]) flange(.23,v,.43,ram,0);
    },PI/4);
    flange(0,0,8.44,ram,24);
    roundels(0,0,7.57,28,()=>{
      poly([-.56,-.98,.58,-.45,.58,.37,-.56,-.11],trim);
    });
    oval(0,0,6.71,6.71,stops(ink.createRadialGradient(0,0,2,0,0,6.71),
      [black,'#050608','#1f2a32',black]),steel,.22);
    roundels(0,0,5.68,8,()=>{
      panel(-.79,-.73,1.4,1.46,graphite);
      box(-.63,-.44,.24,.88,t===3?cyan:amber);
    });
    flange(0,0,4.61,graphite,12);
    if(t===0) {
      dome(0,0,3.33,ivory); ring(0,0,2.14,'#b83e30',.48); dome(0,0,1.49,rust);
    } else if(t===1) {
      roundels(0,0,1.79,3,()=>{dome(0,0,1.54,ivory);dome(0,0,.77,'#ae4632');},-Q);
      eye(0,0,.45,amber);
    } else if(t===2) {
      roundels(0,0,0,3,()=>plate([-.4,0,2.97,-2.12,3.7,.41,2.73,2.32],ram,.21));
      dome(0,0,1.93,graphite); ring(0,0,1.27,amber,.22);
    } else if(t===3) {
      dome(0,0,3.61,alloy);
      roundels(0,0,2.72,8,()=>box(-.83,-.25,1.48,.5,cyan));
      eye(0,0,1.62,cyan);
    } else {
      roundels(0,0,2.49,6,()=>bank(-1.27,-.8,2.44,1.6,3));
      flange(0,0,1.72,steel); dome(0,0,1.08,rim);
    }
    for(const y of [-8.27,8.27]) {
      tube(-6.97,y,13.94,.36,steel);
      stripe(-4.91,y-.29,9.82,.58,trim);
    }
    eye(-6.48,8.22,.69,red);
    stencil(0,-9.39,'S 0'+(t+1),1.4,white,0);
  }
  const door=part(7.62,14.56,()=>{
    plate([0,-6.86,4.07,-6.86,6.94,-4.42,6.94,4.42,4.07,6.86,0,6.86],alloy,.23,0,54);
    for(const y of [-4.52,-1.52,1.48,4.48]) {
      panel(.52,y-1.29,abs(y)>4?4.28:5.97,2.59,steel,.36,.16);
      bolts(.91,y-.79,abs(y)>4?4.22:5.83,y-.79,5,.13);
    }
    box(.11,-6.32,.32,12.64,black);
    stripe(.42,-.42,5.97,.84);
    wear(.63,-5.5,4.31,11,42);
  },.31);

  const models={
    turret:sequence(6,t=>({base:part(16,16,()=>paintNest(t)),top:part(19,12,()=>paintSentry(t),5.6),
      len:nestLen[t],off:t===1?1.22:0,spin:t===3,cold:t===5})),
    sniper:sequence(6,t=>({base:part(17,20,()=>paintTower(t),8.5,8.6),top:part(22,9,()=>paintRifle(t),5.5),
      len:rifleLen[t],cold:t>=4})),
    arty:sequence(7,t=>({base:part(24,24,()=>paintPit(t)),top:part(32,t===6?31:26,()=>paintArtillery(t),15),
      bar:t===2||t===3?null:part(34,8,()=>paintSlide(t),6),len:artyLen[t],cold:t>=5})),
    aagun:sequence(7,t=>({base:part(20,20,()=>paintAADeck(t)),top:part(23,16,()=>paintAA(t),7),
      len:aaLen[t],off:t===0?2.14:t<3?3.43:0,cold:t>=5})),
    sam:sequence(5,t=>({base:part(23,21,()=>paintCarrier(t,true),12.6),
      top:part(19,15,()=>paintLauncher(t,true),7.27),len:samLen[t]})),
    mlaunch:sequence(5,t=>({base:part(21,21,()=>paintCarrier(t,false)),
      top:part(19,15,()=>paintLauncher(t,false),7.27),len:launcherLen[t]})),
    tesla:sequence(5,t=>({base:part(20,20,()=>{
      footing(8.64,t,t>2?3:1);
      roundels(0,0,7.13,4,()=>at(0,0,Q,()=>stripe(-3.61,-.54,7.22,1.08,t<2?yellow:cyan)));
    }),top:part(22,16,()=>paintCIWS(t),9),spin:t<2,cold:t>=2,
    len:[11.16,11.16,5.1,5.01,5.99][t],off:t===3?3.48:0})),
    flame:sequence(5,t=>({top:part(15,13,()=>paintFlame(t),6.2),cold:t>1,len:[7.43,7.43,6.65,6.18,5.6][t]})),
    radar:sequence(2,t=>({base:part(20,20,()=>paintRadar(t)),top:part(12,18,()=>paintMast(t),4.78)})),
    silo:sequence(5,t=>({base:part(23,23,()=>paintSilo(t))}))
  };

  // ── Sprite-only assemblies, shared by the battle and inspector.
  function radar(c,m,time,x,y,k) {
    const a=time*1.6, blink=.1+.9*max(0,cos(time*6.28))**6;
    glow(c,mint,.83,7,4.11,2.67,.51+.13*sin(time*4.4));
    local(c,0,0,a);
    // Keep the full sweep within its viewport in both inspection layouts.
    c.save(); c.globalCompositeOperation='lighter';
    put(c,sweep,0,0,preview?.62:1); c.restore();
    drop(c,m.top,0,0,1.47,a);
    glow(c,red,0,0,2.11,2.11,blink);
    c.restore();
    localLight(x,y,0,k,.83,7,19,mint,.46);
    if(blink>.37) light(x,y,16,red,blink*.51);
  }
  function silo(c,t,time,x,y,k,open) {
    for(let sign=-1;sign<=1;sign+=2) {
      // Slide into pockets. Crop the outside edge to keep the door ribs rigid.
      const s=sprite(door), dist=open*5.92, w=s.w-dist;
      local(c,0,0,sign<0?PI:0);
      c.drawImage(s.c,0,0,w*s.b,s.c.height,dist-s.ox,-s.oy,w,s.h);
      ++draws; c.restore();
    }
    if(open>0) {
      const f=.21+.79*max(0,cos(time*13))**3;
      glow(c,red,-6.48,8.22,3.75,3.75,f);
      glow(c,t>=3?cyan:orange,0,0,5*open,4,.28*open);
      localLight(x,y,0,k,-6.48,8.22,26,red,f*1.31);
    }
  }
  function projector(c,m,t,time,x,y,a,k,hot) {
    const n=t===1?2:t===3?3:1, col=m.cold?cyan:orange;
    const q=hot?.9+.1*sin(51*time):.36+.09*sin(time*4);
    for(let i=0;i<n;i++) {
      const v=(i-(n-1)/2)*3;
      glow(c,col,m.len,v,hot?4.57:2,t===4?5:2,q);
      if(hot) glow(c,white,m.len+.81,v,2.64,.62,.83);
    }
    if(hot) localLight(x,y,a,k,m.len,0,32,col,1.36*q);
  }
  function mount(c,key,t,x,y,a,k,time,u,flash=false,pr=17) {
    const m=models[key][t],age=time-num(u?.fl,-9),recoil=clamp(u?.recoil);
    const hot=key==='mlaunch'?num(u?.cd)>2.4:key==='arty'?recoil>.78:
      key==='aagun'||key==='sam'?age<.06:flash||age<.06;
    local(c,x,y,0,k);
    if(m.base) drop(c,m.base,0,0,key==='sniper'?1.81:.83,0,key==='arty'?pr/10:1);
    if(key==='radar') radar(c,m,time,x,y,k);
    else if(key==='silo') {
      const cd=num(u?.cd,9);
      silo(c,t,time,x,y,k,cd<3?clamp((3-cd)/1.5):0);
    } else {
      c.rotate(a);
      const back=key==='arty'||key==='flame'||key==='sam'||key==='mlaunch'?0:
        max(hot?1:0,clamp(1-age*6))*(m.cold?.13:.39);
      const kick=m.bar?recoil*(t===0?1.12:t>=5?1.79:2.57):back;
      const tip=m.len-kick, h=m.off||0, v=u?.side?-h:h;
      drop(c,m.top,-back,0,key==='arty'?1.23:.81,a);
      if(m.bar) drop(c,m.bar,-kick,0,.64,a);
      if(key==='aagun'&&(t===1||t===2)) {
        local(c,-4.11-back,0,time*4);
        drop(c,rearDish,0,0,.47,a+time*4); c.restore();
      }
      if(m.spin) {
        const fast=hot||age<.28, phase=time*(fast?58:5);
        local(c,tip,0); c.scale(.28,1); c.rotate(phase);
        put(c,spin); c.restore();
        c.save(); c.globalCompositeOperation='lighter';
        c.globalAlpha*=fast?.33+.15*sin(phase):.09;
        put(c,spinBlur,tip-3.47,.12*sin(phase)); c.restore();
      }
      if(key==='flame') projector(c,m,t,time,x,y,a,k,flash);
      else {
        if(m.cold) {
          const col=key==='sniper'&&t===4?red:cyan;
          const f=.5+.19*cos(time*5);
          glow(c,col,tip-.29,h,2.31,t===6&&key==='aagun'?7:1.67,f);
          if(h) glow(c,col,tip-.29,-h,2.31,1.67,f);
          if(key==='arty'||key==='tesla'||key==='turret') glow(c,cyan,-1,0,4.05,3.27,f*.78);
        } else if(key==='sam') {
          const ready=age>1.2;
          glow(c,ready?mint:amber,-4.91,0,2.96,2.43,ready?.51:.55+.36*sin(time*11));
          if(!ready) glow(c,orange,tip-1,1.77,4.11,3.46,clamp(1-age));
        } else if(key==='turret'&&t===4) glow(c,mint,0,0,3.38,3.38,.42);
        if(hot) {
          const size=key==='arty'?2.31:key==='sniper'?1.18:1;
          muzzle(c,tip,v,size,m.cold);
          if(h && key!=='aagun') muzzle(c,tip,-v,size,m.cold);
          localLight(x,y,a,k,tip,v,25*size,m.cold?cyan:orange,1.23);
        }
      }
    }
    c.restore();
  }

  // ── Fort modules. Each side runs west to east in its own frame, with
  // the ditch to the north. Only placement and span depend on wall level.
  const masonry=['#94724b','#9b9b91','#747e80','#b8a47c','#65736b','#547285','#465973'];
  // Full-courtyard flat procedural deck painter (runs inside fortStatic's offscreen
  // composite or gallery canvas — zero repeating tiles, zero bowed pillow bevels).
  function paintCourtyardFloor(c,r,d) {
    let st=(4242+d*1973+round(r)*31)|0;
    const rn=()=>{ st=(Math.imul(st,1664525)+1013904223)|0; return (st>>>0)/4294967296; };
    const w=2*r;
    c.save();
    c.beginPath(); c.rect(-r,-r,w,w); c.clip();
    if(d===0) {
      // Tier-0 wooden outpost deck: flat matte staggered long timber planks.
      const palette=['#786046','#715a42','#80674c','#6d573f','#7c6449','#69533c','#755d44'];
      c.fillStyle='#2a1e13';
      c.fillRect(-r,-r,w,w);
      const bw=3.45, seam=.24, jSeam=.22;
      let row=0;
      for(let y=-r;y<r;y+=bw,row++) {
        const bh=min(bw,r-y)-seam;
        if(bh<=.1) continue;
        // Staggered running-bond offset so joints never line up across rows.
        let x=-r-((row*13.7+rn()*19)%29);
        while(x<r) {
          const bl=18+rn()*26;
          const x0=max(-r,x), x1=min(r,x+bl-jSeam), segW=x1-x0;
          if(segW>.2) {
            const base=palette[(rn()*palette.length)|0];
            c.fillStyle=tone(base,(rn()-.5)*.08);
            c.fillRect(x0,y+seam*.5,segW,bh);
            // Subtle straight horizontal woodgrain fibers (never curved, zero bevels).
            const fibers=3+((segW/8)|0);
            for(let f=0;f<fibers;f++) {
              const fx=x0+rn()*segW*.78, fl=min(x1-fx,3+rn()*min(16,segW*.55));
              const fy=y+seam*.5+.25+rn()*max(.2,bh-.55);
              c.fillStyle=f%3?'rgba(32,20,10,.13)':'rgba(218,196,162,.075)';
              c.fillRect(fx,fy,fl,.15+rn()*.11);
            }
            // Occasional subtle weathered knot dot.
            if(rn()<.18 && segW>7) {
              const kx=x0+2+rn()*(segW-4), ky=y+seam*.5+bh*(.3+rn()*.4);
              c.fillStyle='rgba(36,23,12,.32)';
              c.beginPath(); c.ellipse(kx,ky,.52+rn()*.3,.26+rn()*.12,0,0,TAU); c.fill();
            }
            // Tiny realistic nail pairs at real staggered butt-joints.
            c.fillStyle='rgba(26,18,11,.68)';
            const nOff=.72;
            if(x>-r+.5 && x+nOff<r-.3) {
              c.fillRect(x+nOff-.16,y+seam*.5+bh*.26,.32,.32);
              c.fillRect(x+nOff-.16,y+seam*.5+bh*.72-.16,.32,.32);
            }
            if(x+bl<r-.5 && x+bl-jSeam-nOff>-r+.3) {
              c.fillRect(x+bl-jSeam-nOff-.16,y+seam*.5+bh*.26,.32,.32);
              c.fillRect(x+bl-jSeam-nOff-.16,y+seam*.5+bh*.72-.16,.32,.32);
            }
          }
          x+=bl;
        }
        // Crisp thin horizontal seam line.
        c.fillStyle='rgba(22,14,8,.46)';
        c.fillRect(-r,y,w,seam);
      }
      // Subtle boot-worn & cart-worn traffic path from South Gate to Central Keep.
      const pathW=max(10,min(18,r*.28));
      const pg=c.createLinearGradient(-pathW,0,pathW,0);
      pg.addColorStop(0,'rgba(148,125,94,0)');
      pg.addColorStop(.32,'rgba(148,125,94,.13)');
      pg.addColorStop(.5,'rgba(160,136,102,.18)');
      pg.addColorStop(.68,'rgba(148,125,94,.13)');
      pg.addColorStop(1,'rgba(148,125,94,0)');
      c.fillStyle=pg;
      c.fillRect(-pathW,0,pathW*2,r);
      // Soft worn apron around the central command keep.
      const keepR=min(r*.58,34);
      const kg=c.createRadialGradient(0,0,keepR*.2,0,0,keepR);
      kg.addColorStop(0,'rgba(154,132,100,.14)');
      kg.addColorStop(.7,'rgba(136,114,84,.08)');
      kg.addColorStop(1,'rgba(136,114,84,0)');
      c.fillStyle=kg; c.beginPath(); c.arc(0,0,keepR,0,TAU); c.fill();
      // Subtle packed-dirt & wind-blown dust drift tucked near the inner wall edges.
      const drift=min(11,r*.22);
      const dg0=c.createLinearGradient(0,-r,0,-r+drift);
      dg0.addColorStop(0,'rgba(82,66,46,.34)'); dg0.addColorStop(1,'rgba(82,66,46,0)');
      c.fillStyle=dg0; c.fillRect(-r,-r,w,drift);
      const dg2=c.createLinearGradient(0,r,0,r-drift);
      dg2.addColorStop(0,'rgba(82,66,46,.32)'); dg2.addColorStop(1,'rgba(82,66,46,0)');
      c.fillStyle=dg2; c.fillRect(-r,r-drift,w,drift);
      const dg3=c.createLinearGradient(-r,0,-r+drift,0);
      dg3.addColorStop(0,'rgba(82,66,46,.3)'); dg3.addColorStop(1,'rgba(82,66,46,0)');
      c.fillStyle=dg3; c.fillRect(-r,-r,drift,w);
      const dg1=c.createLinearGradient(r,0,r-drift,0);
      dg1.addColorStop(0,'rgba(82,66,46,.3)'); dg1.addColorStop(1,'rgba(82,66,46,0)');
      c.fillStyle=dg1; c.fillRect(r-drift,-r,drift,w);
      // Fine matte dust & boot-scuff speckles (restrained, zero harsh noise).
      const dots=min(750,round(w*w*.022));
      for(let i=0;i<dots;i++) {
        const dx=-r+rn()*w, dy=-r+rn()*w, s=.22+rn()*.45;
        c.fillStyle=i%3?'rgba(42,30,18,.18)':'rgba(178,156,124,.14)';
        c.fillRect(dx,dy,s,s*.75);
      }
    } else if(d===1) {
      // Tier-1 Concrete T-Walls: flat matte staggered precast stone/concrete pavers.
      c.fillStyle='#3d3b36';
      c.fillRect(-r,-r,w,w);
      const rh=7.5, seam=.32;
      let row=0;
      for(let y=-r;y<r;y+=rh,row++) {
        const sh=min(rh,r-y)-seam;
        if(sh<=.1) continue;
        let x=-r-((row*6.4+rn()*5)%11);
        while(x<r) {
          const sw=9.5+rn()*5.5, x0=max(-r,x), x1=min(r,x+sw-seam), bw=x1-x0;
          if(bw>.2) {
            c.fillStyle=tone('#75736a',(rn()-.5)*.11);
            c.fillRect(x0,y+seam*.5,bw,sh);
            // Subtle flat top-left dry lip (no pillow gradient).
            c.fillStyle='rgba(235,230,214,.09)';
            c.fillRect(x0,y+seam*.5,bw,.26);
            c.fillRect(x0,y+seam*.5,.26,sh);
            if(rn()<.14 && bw>5) {
              c.strokeStyle='rgba(30,28,24,.28)'; c.lineWidth=.22;
              c.beginPath(); c.moveTo(x0+bw*.25,y+seam); c.lineTo(x0+bw*.45,y+sh*.55); c.lineTo(x0+bw*.35,y+sh); c.stroke();
            }
          }
          x+=sw;
        }
      }
      const dots=min(900,round(w*w*.025));
      for(let i=0;i<dots;i++) {
        const dx=-r+rn()*w, dy=-r+rn()*w, s=.26+rn()*.48;
        c.fillStyle=i%4?'rgba(28,26,22,.16)':'rgba(215,212,198,.11)';
        c.fillRect(dx,dy,s,s*.8);
      }
    } else {
      // Tier-2..6: flat engineered concrete / tactical composite courtyard deck plates.
      const baseCol=['','',' #6d7371','#777870','#636d6d','#4f6270','#435467'][d].trim();
      const seamCol=d>=5?'rgba(16,26,38,.58)':'rgba(22,26,28,.48)';
      const hiCol=d>=5?'rgba(160,218,245,.08)':'rgba(235,242,240,.08)';
      c.fillStyle=tone(baseCol,-.22);
      c.fillRect(-r,-r,w,w);
      const sl=16, seam=.38;
      // Center slab grid cleanly around (0,0) so tactical markings align symmetrically.
      const i0=floor(-r/sl), i1=ceil(r/sl);
      for(let iy=i0;iy<i1;iy++) for(let ix=i0;ix<i1;ix++) {
        const x0=max(-r,ix*sl+seam*.5), y0=max(-r,iy*sl+seam*.5);
        const x1=min(r,(ix+1)*sl-seam*.5), y1=min(r,(iy+1)*sl-seam*.5);
        const sw=x1-x0, sh=y1-y0;
        if(sw<=.2||sh<=.2) continue;
        // 100% flat per-slab tone (zero diagonal pillow gradient).
        c.fillStyle=tone(baseCol,(rn()-.5)*.075);
        c.fillRect(x0,y0,sw,sh);
        // Thin flat crisp top/left micro-edge highlight.
        c.fillStyle=hiCol;
        c.fillRect(x0,y0,sw,.28);
        c.fillRect(x0,y0,.28,sh);
        // Subtle corner tie-down bolts on full slabs.
        if(sw>10 && sh>10) {
          c.fillStyle='rgba(16,22,28,.45)';
          const bo=1.1;
          c.fillRect(x0+bo,y0+bo,.38,.38); c.fillRect(x1-bo-.38,y0+bo,.38,.38);
          c.fillRect(x0+bo,y1-bo-.38,.38,.38); c.fillRect(x1-bo-.38,y1-bo-.38,.38,.38);
          if(d>=4 && ((ix+iy)&1)===0) {
            c.fillStyle=d>=5?'rgba(110,235,255,.22)':'rgba(245,205,98,.18)';
            c.fillRect(x1-5.2,y0+1.15,3.4,.32);
          }
        }
      }
      // Subtle matte weathering stains & fine surface grit.
      const stains=min(28,max(8,round(w*w/1100)));
      for(let i=0;i<stains;i++) {
        const sx=-r+rn()*w, sy=-r+rn()*w, sr=2.2+rn()*5.5;
        const sg=c.createRadialGradient(sx,sy,0,sx,sy,sr);
        sg.addColorStop(0,'rgba(18,20,22,.15)'); sg.addColorStop(1,'rgba(18,20,22,0)');
        c.fillStyle=sg; c.beginPath(); c.arc(sx,sy,sr,0,TAU); c.fill();
      }
      const dots=min(950,round(w*w*.022));
      for(let i=0;i<dots;i++) {
        const dx=-r+rn()*w, dy=-r+rn()*w, s=.25+rn()*.45;
        c.fillStyle=i%3?'rgba(14,18,22,.16)':'rgba(220,232,238,.09)';
        c.fillRect(dx,dy,s,s*.8);
      }
      // Symmetrical recessed steel drainage grates in the courtyard quadrants.
      if(r>=26) {
        const gd=r*.52;
        for(const gx of [-gd,gd]) for(const gy of [-gd,gd]) {
          c.fillStyle='#2b3237'; c.fillRect(gx-3.8,gy-1.35,7.6,2.7);
          c.fillStyle='#14191d'; c.fillRect(gx-3.3,gy-.95,6.6,1.9);
          c.fillStyle='#6c767d';
          for(let k=-2.8;k<=2.8;k+=.8) c.fillRect(gx+k-.16,gy-.88,.32,1.76);
        }
      }
      // Subtle painted tactical perimeter zone line inside concrete/composite courtyard.
      if(r>=32) {
        const pr=r*.72;
        c.strokeStyle=d>=5?'rgba(110,235,255,.22)':'rgba(224,186,74,.28)';
        c.lineWidth=.65; c.setLineDash([4.5,3.5]);
        c.strokeRect(-pr,-pr,pr*2,pr*2);
        c.setLineDash([]);
      }
      // Crisp expansion seam reinforcement around edges.
      c.strokeStyle=seamCol; c.lineWidth=.4; c.strokeRect(-r+.2,-r+.2,w-.4,w-.4);
    }
    // Narrow, flat inner wall-contact ambient occlusion (grounds walls cleanly without bowing).
    const ao=min(4.5,r*.14);
    const a0=c.createLinearGradient(0,-r,0,-r+ao); a0.addColorStop(0,'rgba(10,8,6,.28)'); a0.addColorStop(1,'rgba(10,8,6,0)');
    c.fillStyle=a0; c.fillRect(-r,-r,w,ao);
    const a2=c.createLinearGradient(0,r,0,r-ao); a2.addColorStop(0,'rgba(10,8,6,.28)'); a2.addColorStop(1,'rgba(10,8,6,0)');
    c.fillStyle=a2; c.fillRect(-r,r-ao,w,ao);
    const a3=c.createLinearGradient(-r,0,-r+ao,0); a3.addColorStop(0,'rgba(10,8,6,.28)'); a3.addColorStop(1,'rgba(10,8,6,0)');
    c.fillStyle=a3; c.fillRect(-r,-r,ao,w);
    const a1=c.createLinearGradient(r,0,r-ao,0); a1.addColorStop(0,'rgba(10,8,6,.28)'); a1.addColorStop(1,'rgba(10,8,6,0)');
    c.fillStyle=a1; c.fillRect(r-ao,-r,ao,w);
    c.restore();
  }
  function paintDais(t) {
    const col=masonry[t],trim=t>=5?cyan:yellow;
    oct(0,0,15.76,15.76,gunmetal,8.42,.42,0,42);
    oct(0,0,14.67,14.67,col,7.61,.39,0,100);
    flange(0,0,12.71,t>=4?ram:gunmetal,24);
    roundels(0,0,14.1,8,i=>{
      for(const y of [-3.6,3.6]) flange(0,y,.51,ram,4);
      if(i%2) {vent(-.79,-2.8,1.49,5.6,4); return;}
      stripe(-.66,-2.84,1.31,5.68,trim,1.52);
    });
    roundels(0,0,9.15,4,()=>{
      tube(-2.19,0,4.21,.38,brass);
      line([-1.52,-2.5,-2.52,-2.5,-2.52,2.5,-1.52,2.5],ivory,.36);
    });
    hatch(0,0,5.86,col);
    oct(-11.3,-8.52,2.78,2.28,ram,.43);
    panel(-13.2,-9.97,3.02,1.71,'#18403a');
    line([-13,-9,-12.2,-9.3,-11.6,-8.8,-10.69,-9.6],mint,.22);
    vent(-13.26,-7.92,3.87,1.06,6);
    beam(-13.51,-8.11,-15.92,-13.1,.17,steel);
    eye(-15.91,-13.1,.36,red);
    for(const y of [-7.34,-6.54]) {
      line([-10,y,-6.57,y,-2.56,-2.55],black,.59);
      line([-10,y,-6.57,y,-2.56,-2.55],brass,.28);
    }
  }
  function wallTile(t) {
    const col=masonry[t];
    panel(-13,-4.96,26,9.92,t<2?'#625744':gunmetal,.38,.26);
    if(!t) {
      for(let i=0;i<11;i++) {
        const x=-11.81+i*2.36;
        at(x,0,Q,()=>{
          tube(-4.96,0,9.91,1.16,tone('#996838',rnd()*.26-.16));
          for(let j=0;j<3;j++) groove([-4.26,j*.46-.51,1.69,j*.47-.47,4.27,j*.42-.55]);
        });
      }
      tube(-12.9,-2.96,25.8,.39,'#61432a');
      for(let i=0;i<5;i++) {
        const x=-12.84+i*5.14;
        hesco(x,-1.81,5.11,4.43);
        bag(x+2.48,3.51,5.18,2.61,tone(sand,rnd()*.19-.11));
      }
      return;
    }
    for(let i=0;i<(t===1?3:2);i++) {
      const n=t===1?3:2,w=26/n,x=-13+w*i;
      panel(x+.12,-4.67,w-.24,9.34,col,.56,.29);
      grit(x+.29,-4.38,w-.72,8.45,64,.35);
      bolts(x+.79,-3.81,x+w-.79,-3.81,4,.19);
      if(t===1) {
        panel(x+.26,-2.03,w-.52,4.06,'#adafa9',.28,.26);
        for(const y of [-1.07,1.07]) bolts(x+1.32,y,x+w-1.32,y,2,.21);
        groove([x+1.28,2.4,x+1.28,4.33],.19);
        stripe(x+2,3.27,w-4,.72);
      } else if(t===2) {
        oct(x+w/2,-.31,5.81,2.79,cement,.66,.24);
        panel(x+2.06,-1.11,w-4.12,1.76,black,.34,.19);
        box(x+2.56,.11,w-5.12,.29,steel);
        for(const u of [x+1.37,x+w-1.37]) dome(u,3.48,.67,ram);
        tube(x+2.46,3.47,w-4.92,.42,steel);
      } else if(t===3) {
        for(let a=0;a<3;a++) for(let b=0;b<2;b++) {
          const X=x+.34+a*4.17,Y=-3.19+b*3.55;
          panel(X,Y,3.99,3.41,tone(col,(a+b)%2?.12:-.06),.42,.24);
          groove([X+.42,Y+2.89,X+3.52,Y+.47],.14);
          bolts(X+.62,Y+.61,X+3.31,Y+.61,2,.12);
        }
      } else if(t===4) {
        panel(x+.46,-3.21,w-.92,6.82,pine,.58,.24);
        for(const q of [x+1.07,x+w-4.33]) cells(q,-2.21,3.34,4.24,2,2,olive);
        sensor(x+w*.5,.15,1.39,mint);
        stripe(x+4.13,2.18,w-8.26,.62);
      } else {
        plate([x+.36,-2.84,x+w-2,-2.84,x+w-.38,-.64,x+w-2,2.5,x+.36,2.5,x+2.17,-.51],
          t===5?alloy:ram,.25,3,32);
        line([x+.29,2.61,x+2.07,-.52,x+.49,-2.73],cyan,.43);
        if(t===6) {bank(x+3.34,-2.16,6.55,3.93,7);eye(x+11.26,0,.77);}
        else {vent(x+3.1,-1.51,5.23,2.14,8);eye(x+10,-.17,.67);}
        tube(x+.28,3.58,w-.56,.47,steel);
      }
    }
    if(t>1) tube(-12.91,-4.51,25.82,.37,t===3?tan:steel);
    if(t>=5) {
      line([-13,-3.57,13,-3.57],cyan,.51);
      if(t===6) {
        tube(-12.94,-5.04,25.88,.54,rim);
        box(-13,-6.63,26,1.23,grad(0,-6.63,0,-5.4,'#00eaff00','#53faffdb'));
        box(-13,-5.91,26,.27,white);
      }
    }
  }

  function bastion(t) {
    const col=masonry[t];
    if(!t) {
      oct(0,0,8.74,8.74,'#584332',1.28,.31);
      planks(-8,-8,16,16,8);
      roundels(0,0,7.42,4,()=>{
        at(0,0,Q,()=>tube(-7.18,0,14.36,.74,'#925e2f'));
        flange(0,0,.72,ram,4);
        for(const y of [-4.74,4.74]) bag(-1.57,y,2.09,4.41);
      });
    } else if(t===1) {
      flange(0,0,9.67,cement,16);
      roundels(0,0,8,14,i=>oct(0,0,1.49,1.68,tone(col,i%2?.07:-.07),.37,.25));
    } else {
      oct(0,0,9.29,9.29,gunmetal,5.27,.41,0,62);
      oct(0,0,8.61,8.61,col,4.96,.37,0,48);
      roundels(0,0,7.44,8,i=>{
        if(t===4&&i%2) {cells(-1.24,-2.12,2.48,4.24,2,3,olive);return;}
        oct(0,0,1.42,2.64,t===3?tan:alloy,.48,.24);
        if(t>=5) line([.61,-2,.61,2],cyan,.48);
        else vent(-.84,-1.76,1.63,3.52,4);
        for(const y of [-2.22,2.22]) bolts(0,y,0,y,1,.16);
      });
    }
    flange(0,0,5.84,t>=5?navy:gunmetal,12);
    hatch(0,0,4.54,col);
    if(t===6) roundels(0,0,4.52,4,()=>eye(0,0,.76));
    // Yoke faces away from the courtyard.
    tube(-3.41,0,4.48,2.39,ram);
    tube(-2.72,0,2.39,1.94,steel);
    oct(1.72,0,2.14,3.43,gunmetal,.96,.23);
    eye(2.34,0,2.35,t>=5?cyan:white);
    sides(()=>{tube(-2.39,2.57,3.76,.46,steel);dome(.28,2.54,.45,amber);});
  }
  function gate(t) {
    const col=masonry[t];
    oct(0,0,17.81,6.52,graphite,1,.38);
    for(const y of [-5.71,5.71]) {
      tube(-17.3,y,34.6,.59,steel);
      bolts(-16.51,y,16.51,y,20,.15);
    }
    for(let i=0;i<2;i++) at(0,0,i*PI,()=>{
      const wood=t<2;
      if(wood) {
        at(7.66,0,Q,()=>planks(-5,-7.37,10,14.74,7));
        beam(.52,-4.49,14.77,4.49,.56,gunmetal);
        beam(.52,4.49,14.77,-4.49,.56,gunmetal);
      } else {
        oct(7.46,0,7.3,5.28,col,.84,.28,0,36);
        for(let j=0;j<3;j++) {
          const x=3.09+j*2.86;
          line([x+2,-3.01,x,0,x+2,3.01],graphite,1.68);
          line([x+2,-3.01,x,0,x+2,3.01],t>=5?cyan:yellow,.87);
        }
        stripe(1.11,-4.81,12.73,.91,t>=5?cyan:yellow);
        tube(2.08,4.11,11.06,.54,steel);
      }
      panel(.26,-4.83,1.39,9.66,gunmetal);
      bolts(.94,-4.17,.94,4.17,6,.18);
      oct(14.9,0,2.78,6.77,wood?tan:alloy,1.06,.29);
      vent(13.01,-4.71,3.53,6.28,7);
      eye(14.86,3.91,1.04,t>=5?cyan:amber);
      if(t>=5) box(.17,-4.71,.34,9.42,cyan);
    });
  }
  function concertina(n) {
    for(let j=0;j<n;j++) {
      const y=(j-(n-1)/2)*2.11;
      line([-19,y,19,y],graphite,.46);
      for(let i=0;i<15;i++) at(-17.73+i*2.53,y,-.38,()=>{
        oval(.21,.3,1.49,1.91,null,shadowInk,.45);
        oval(0,0,1.48,1.92,null,graphite,.48);
        oval(0,0,1.48,1.92,null,steel,.23);
        arc(0,0,1.71,3.49,5.56,rim,.15);
        line([-.6,-2.42,.3,-1.36,.49,-2.21],steel,.29);
        line([.6,2.46,-.17,1.58,-.4,2.1],rim,.23);
      });
    }
    for(const x of [-18.5,0]) {
      tube(x-1.3,0,2.57,n+.86,n===3?gunmetal:tan);
      if(n===3) {panel(x-1.24,-2.85,2.49,5.71,alloy);stripe(x-1.11,-1,2.22,1.94);}
      for(const d of [-1,1]) dome(x,d*(n-.28),.46,steel);
    }
  }
  function crack(x,y,r) {
    stain(x,y,r*1.31,r);
    for(let i=0;i<7;i++) {
      let u=x,v=y;
      const a=i*.91, q=[x,y];
      for(let j=0;j<5;j++) {
        u+=(cos(a)+rnd()-.5)*r*.26;
        v+=(sin(a)+rnd()-.5)*r*.24;
        q.push(u,v);
      }
      groove(q,.23); line(q,'#1a1110a3',.19);
    }
  }
  function debris(t) {
    for(let i=0;i<8;i++) stain(-11+i*3,0,5.1,7.71);
    for(let i=0;i<48;i++) {
      const x=rnd()*24-12,y=(rnd()-.5)*10,r=.38+rnd()**2*2.3;
      const col=t%2?'#564e44':'#484745';
      at(x,y,rnd()*TAU,()=>{
        plate([-r,-r*.51,.34*r,-r*.69,r,.1*r,.49*r,.76*r,-.81*r,.61*r],
          tone(col,rnd()*.44-.27),.18,0,5);
      });
    }
    for(let i=0;i<9;i++) {
      const x=rnd()*17-10,y=rnd()*6-3;
      line([x,y,x+2.47,y-1.12,x+4.51,y-1.12,x+5.6,y-2.32],graphite,.49);
      line([x,y-.21,x+2.43,y-1.33,x+4.51,y-1.33,x+5.6,y-2.53],i%2?rust:alloy,.21);
    }
    for(let i=0;i<15;i++) box(rnd()*24-12,rnd()*6-3,.47,.23,orange);
  }
  const architecture=sequence(7,t=>({
    dais:slab(35,35,()=>paintDais(t)),
    wall:part(26.6,14,()=>wallTile(t),13.3,7.61),corner:part(21,21,()=>bastion(t)),
    gate:slab(37,15,()=>gate(t))
  }));
  const wire=sequence(3,i=>slab(41,11,()=>concertina(i+1)));
  const ruin=sequence(3,i=>slab(32,17,()=>debris(i)));
  const scars=sequence(3,i=>part(26,13,()=>{
    crack(-5+i*4,0,4.11);crack(6-i*6,.7,2.54);grit(-10,-4,20,8,78,.46);
  }));
  const breach=part(26,14,()=>{
    box(-13,-7,26,14,grad(0,-7,0,7,'#ff311300','#ff2d2144','#ff100000'));
    box(-13,-5,26,.39,'#ff503795');
    for(let i=0;i<4;i++) box(-12.7+6.5*i,-5.36,3.28,.73,'#ff392966');
  });
  const supplies=part(22,15,()=>{
    planks(-10,-6.32,20,12.64,7);
    crate(-9.57,-5.83,9.49,6.26,pine);
    crate(-9.57,.71,9.49,5.21,tan);
    crate(.18,-5.83,4.19,11.8,olive);
    for(const y of [-3.11,2.97]) {flange(7.15,y,2.53,rust);dome(7.72,y-.68,.56,brass);}
  });
  function paintH() {
    ring(0,0,12.4,yellow,1.17);
    for(const x of [-5.11,2.64]) box(x,-6.62,2.47,13.24,ivory);
    box(-3.31,-1.28,6.62,2.56,ivory);
    wear(-6,-7,12,14,57);
  }
  const markH=part(28,28,paintH);
  const taxiMark=part(32,9,()=>{
    for(let i=0;i<4;i++) box(-15+i*8,-.31,4.6,.62,'#ffe69acc');
    for(const x of [-15.5,15.5]) line([x,-3.63,x,3.63],ivory,.66);
  });
  function tiled(c,p,x,y,w,h,n,m) {
    const s=sprite(p),dx=w/n,dy=h/m, k=(dx+.14)/p.w,l=(dy+.14)/p.h;
    for(let i=0;i<n;i++) for(let j=0;j<m;j++)
      draw(c,s,x+dx*(i+.5),y+dy*(j+.5),k,l);
  }
  function fortStatic(c,ph,T,d,out,up) {
    const f=architecture[d], wireR=ph+T/2+out;
    const r=ph-T*.31;
    const supK=min(1,ph/59), daisK=min(1,r/17);
    paintCourtyardFloor(c,r,d);
    if(ph>=40 && d>=2) {
      put(c,taxiMark,0,-r*.77,supK);
      put(c,taxiMark,0,r*.8,supK);
    }
    if(ph>=60 && d>=2) {
      const a0=c.globalAlpha; c.globalAlpha=a0*.73;
      put(c,markH,ph*.46,ph*.56); c.globalAlpha=a0;
    }
    const wc=out?max(2,round(2*wireR/38)):0, step=out?2*wireR/wc:0;
    if(out) {
      const coil=sprite(wire[d===0?0:d<3?1:2]);
      for(let i=0;i<4;i++) {
        local(c,0,0,i*Q);
        for(let j=0;j<wc;j++) draw(c,coil,-wireR+(j+.5)*step,-wireR,step/38,1);
        c.restore();
      }
    }
    const span=ph*2, n=T?max(2,round(span/26)):0, pitch=n?span/n:0, sy=T/10;
    const sx=n?(pitch+.23)/26:1;
    const k=min(ph*.28,max(.75,T/12)), gateK=T?min(sy,(ph-6*k)/18):1;
    const segment=T&&up?sprite(f.wall):null;
    const cornerSpr=T&&up?sprite(f.corner):null;
    // Shadows first, then diffuse walls/props/bastions.
    if(ph>=40) {
      shadePart(c,supplies,-r*.65,-r*.61,1,0,supK);
      shadePart(c,supplies,r*.65,-r*.61,1,0,supK);
    }
    shadePart(c,f.dais,0,0,.91,0,daisK);
    if(T&&up) {
      for(let i=0;i<4;i++) {
        const a=i*Q, sa=sin(a), ca=cos(a), ox=.94*sa+.63*ca, oy=.94*ca-.63*sa;
        local(c,0,0,a);
        for(let j=0;j<n;j++) shade(c,segment,-ph+(j+.5)*pitch+ox,-ph+oy,.49,sx,sy);
        c.restore();
      }
      shadePart(c,f.gate,0,ph,1.51,0,gateK,sy);
      for(let i=0;i<4;i++) {
        const a=PI/4+i*Q, x=i===0||i===3?ph:-ph, y=i<2?ph:-ph;
        local(c,x,y,a,k);
        shade(c,cornerSpr,1.54*(.68*cos(a)+sin(a)),1.54*(cos(a)-.68*sin(a)),.54);
        c.restore();
      }
    }
    if(ph>=40) {
      put(c,supplies,-r*.65,-r*.61,supK);
      put(c,supplies,r*.65,-r*.61,supK);
    }
    put(c,f.dais,0,0,daisK);
    if(T) {
      for(let i=0;i<4;i++) {
        local(c,0,0,i*Q);
        for(let j=0;j<n;j++) {
          const x=-ph+(j+.5)*pitch, q=(i*7+j*13)%3;
          if(up) draw(c,segment,x,-ph,sx,sy);
          else { put(c,ruin[q],x,-ph,sx,sy); put(c,breach,x,-ph,sx,sy); }
        }
        c.restore();
      }
      if(up) {
        put(c,f.gate,0,ph,gateK,sy);
        for(let i=0;i<4;i++) {
          const a=PI/4+i*Q, x=i===0||i===3?ph:-ph, y=i<2?ph:-ph;
          local(c,x,y,a,k);
          draw(c,cornerSpr);
          c.restore();
        }
      }
    }
  }
  // Static fort composite renders in 1 drawImage into ChaosGL2's dedicated MAT_FORT largeSlot[1] (<=1536px).
  function fort(c,ph,T,d,out,hp,time) {
    const up=hp>0, r=ph-T*.31, daisK=min(1,r/17);
    const span=ph*2, n=T?max(2,round(span/26)):0, pitch=n?span/n:0, sy=T/10;
    const sx=n?(pitch+.23)/26:1, k=min(ph*.28,max(.75,T/12));
    if(preview) {
      fortStatic(c,ph,T,d,out,up);
    } else {
      const ext=max(ph+T/2+out+10, ph+max(T,12)*1.6+12);
      const comp=composite('fort',round(ph*2),round(T*4),d,round(out*2),up?1:0,-ext,-ext,2*ext,2*ext,1536,g=>fortStatic(g,ph,T,d,out,up));
      drawComposite(c,comp);
    }
    // Live wall damage scars (only when damaged; warmed up front for 0 cache misses).
    if(T&&up) {
      for(let s=0;s<scars.length;s++) sprite(scars[s]);
      if(hp<1) {
        const a0=c.globalAlpha; c.globalAlpha=a0*clamp(.26+(1-hp)*1.36);
        for(let i=0;i<4;i++) {
          local(c,0,0,i*Q);
          for(let j=0;j<n;j++) {
            if(j===0||((j*37+i*23)%97)/97>hp) put(c,scars[(i*7+j*13)%3],-ph+(j+.5)*pitch,-ph,sx,sy);
          }
          c.restore();
        }
        c.globalAlpha=a0;
      }
    }
    // Single additive glow batch + ChaosGL2 dynamic lights.
    const prevA=c.globalAlpha, color=d>=5?cyan:white;
    c.save(); c.globalCompositeOperation='lighter';
    glowAdd(c,mint,-11.76*daisK,-9.07*daisK,3.62,2.79,.52,prevA);
    if(T&&up) {
      if(d>=5) {
        for(let i=0;i<4;i++) {
          const a=i*Q, fl=.36+.14*sin(time*3.17+i);
          local(c,0,0,a);
          glowAdd(c,cyan,0,-ph-T*.37,ph,5*sy,fl,prevA);
          c.restore();
          light(sin(a)*ph,-cos(a)*ph,37,cyan,fl);
        }
        glowAdd(c,cyan,0,ph,5,11*sy,.66,prevA);
      }
      for(let i=0;i<4;i++) {
        const a=PI/4+i*Q, x=i===0||i===3?ph:-ph, y=i<2?ph:-ph;
        const q=.74+.14*cos(time*3+i);
        local(c,x,y,a,k);
        glowAdd(c,color,2.34,0,7.3,7.3,q,prevA);
        glowAdd(c,white,2.34,0,5.54,.69,.72,prevA);
        c.restore();
        localLight(x,y,a,k,2.34,0,32*k,color,q);
      }
    }
    c.restore();
  }

  // ── Airfield. Threshold art stays undistorted as the runway grows.
  const RWY_H=56, APRON_H=58;
  function oil(x,y,r) {
    stain(x,y,r,r*.58,'#131819');
    for(let i=0;i<10;i++) {
      const a=x+r*(rnd()-.5), b=y+.65*r*(rnd()-.5);
      oval(a,b,.23+r*rnd()*.29,.11+r*rnd()*.17,'#16171a49');
    }
  }
  function concrete(x,y,w,h,n,m,col) {
    box(x,y,w,h,tone(col,-.31));
    const a=w/n,b=h/m;
    for(let i=0;i<n;i++) for(let j=0;j<m;j++) {
      const u=x+i*a,v=y+j*b;
      panel(u,v,a,b,tone(col,rnd()*.08-.04),.37,.21);
      if(rnd()<.31) groove([u,v+b*.31,u+1.86,v+b*.22,u+3.98,v+b*.27,u+a*.41,v],.11);
    }
    grit(x,y,w,h,ceil(w*h*.36),.47);
    wear(x,y,w,h,ceil(w*h*.11));
  }
  function deflector(x,y,w) {
    panel(x,y,w,3.31,ram,.27,.28);
    for(let i=0;i<6;i++) {
      const u=x+.28+i*w/6;
      panel(u,y+.21,w/6-.53,2.46,steel,.2,.19);
      bolts(u+.39,y+.78,u+w/6-1,y+.78,3,.11);
    }
    stripe(x+.29,y+2.64,w-.58,.81);
  }
  const asphalt=slab(54,66,()=>{
    box(-27,-33,54,66,'#464942'); box(-27,-28,54,56,'#31363a');
    for(const y of [-28,-14,0,14]) {
      box(-27,y,54,14,grad(0,y,0,y+14,'#ffffff0b','#0000000e'));
      groove([-27,y,27,y],.19);
    }
    for(let i=0;i<58;i++) {
      const x=-26+40*rnd(), y=(rnd()-.5)*23, r=rnd()*1.04+.33;
      box(x,y,6+11*rnd(),r,grad(x,0,x+14,0,'#0b0d1000','#090e146b','#07080921'));
    }
    for(let j=0;j<5;j++) {
      const x=rnd()*39-19,y=rnd()*41-22;
      groove([x,y,x+.88,y+1.37,x+3.91,y+2.03,x+4.16,y+4.03,x+7.81,y+5.62],.23);
    }
    for(const d of [-1,1]) {
      box(-27,26*d-.57,54,1.14,'#edead9');
      box(-27,28*d-.31,54,.62,yellow);
      box(-27,32*d-.44,54,.88,graphite);
      for(let i=0;i<3;i++) eye(i*18-18,30.19*d,.86,i===1?amber:white);
    }
    grit(-27,-33,54,66,1964,.49); wear(-27,-28,54,56,431);
  });
  const dash=part(18,2,()=>{box(-5.6,-.67,11.2,1.34,ivory);wear(-5.6,-.67,11.2,1.34,27);});
  // Geometric runway numerals retain their stencil cuts at very low zoom.
  function numeral(n,x) {
    const q=[x-2.73,-4.69,x-1.51,-6,x+1.41,-6,x+2.73,-4.69,x+2.73,4.69,x+1.41,6,x-1.51,6,x-2.73,4.69];
    if(n===0) line([...q,q[0],q[1]],ivory,1.64);
    if(n===9) {
      line(q.slice(0,14),ivory,1.64);
      line([x-2.73,-4.69,x-2.73,-.44,x-1.72,.46,x+2.28,.46],ivory,1.64);
    }
    if(n===2) line([...q.slice(0,8),x+2.73,-1.27,x-2.73,4,x-2.73,6,x+2.73,6],ivory,1.64);
    if(n===7) line([x-2.73,-6,x+2.73,-6,x-.87,6],ivory,1.64);
  }
  const thresholds=sequence(2,i=>slab(57,56,()=>{
    box(-.56,-26,1.12,52,ivory);
    for(const d of [-1,1]) {
      for(let j=0;j<5;j++) box(3.56,d*(3.73+4.4*j)-1.31,10.16,2.62,ivory);
      box(36,d*10-2.84,11.76,5.68,ivory);
      for(let j=0;j<4;j++) eye(1.53,d*(3.72+6.63*j),.91,i?red:mint);
      at(-2.76,14.54*d,Q,()=>deflector(-9.24,-1.6,18.48));
    }
    at(24.31,0,Q,()=>{numeral(i?2:0,-4.67);numeral(i?7:9,4.67);});
    wear(1,-24,46,48,239);
  },6));
  const apronSlab=slab(54,58,()=>{
    concrete(-27,-29,54,58,3,4,'#727775');
    oil(-14,-5,5.32); oil(12,10,7.49); oil(7.43,-14.31,2.72);
    box(-27,-29,54,1.14,rim); box(-27,27.68,54,1.32,ram);
    vent(-6.1,24.47,12.2,2.17,21);
  });
  const revetment=slab(43,64,()=>{
    box(-9,-33,18,4.34,gunmetal);
    line([0,-33,0,20.41],yellow,.92);
    line([-9,20.41,9,20.41],yellow,.92);
    for(const d of [-1,1]) {
      line([d*8.26,-32.9,d*8.26,-28,d*14,-20],yellow,.47);
      for(let j=0;j<4;j++) {
        const y=j*10.73-18.2;
        oct(18.43*d,y+5.71,1.92,5.33,'#99998e',.68,.29,0,21);
        panel(18.43*d-.78,y+1.22,1.56,8.72,cement);
        bolts(d*18.43,y+1.93,d*18.43,y+8.84,3,.21);
      }
      panel(d*14.37-4.98,23.46,9.96,3.54,cement,.31,.34);
      stripe(d*18.43-1.71,-17.52,3.42,3.21,yellow,1.86);
      for(const y of [-14,15]) flange(13*d,y,.92,gunmetal,4);
    }
    deflector(-10.36,23.44,20.72);
  },21.5,34);
  const helipad=slab(37,37,()=>{
    flange(0,0,17.65,cement,24);
    oval(0,0,15.86,15.86,grad(-11,-11,11,11,'#808682','#4d5658'),black,.22);
    grit(-10,-10,20,20,232,.36);
    roundels(0,0,15.13,8,i=>{
      groove([-14,0,-.46,0],.22);
      eye(0,0,.84,i%2?amber:mint);
    });
    roundels(0,0,10.06,4,()=>{flange(0,0,.81,ram,4);tube(-.56,0,1.12,.17,steel);},PI/4);
    paintH();
    roundels(0,0,14.63,4,()=>stripe(-.64,-2.52,1.28,5.04,yellow,1.4),PI/4);
  });
  function renderHelipads(c,pads,time) {
    const arr=list(pads), len=arr.length;
    if(!len) return;
    const phase=floor(time*4)%8;
    for(let idx=0;idx<len;idx++) { const p=arr[idx]; if(valid(p)) shadePart(c,helipad,p.x,p.y,1.44); }
    for(let idx=0;idx<len;idx++) { const p=arr[idx]; if(valid(p)) put(c,helipad,p.x,p.y); }
    const prevA=c.globalAlpha;
    c.save(); c.globalCompositeOperation='lighter';
    for(let idx=0;idx<len;idx++) {
      const p=arr[idx]; if(!valid(p)) continue;
      for(let i=0;i<8;i++) {
        const a=i*PI/4,q=(phase+i)%8;
        glowAdd(c,i%2?amber:mint,p.x+15.13*cos(a),p.y+15.13*sin(a),3.61,3.61,q===0?1:q===1?.58:.19,prevA);
      }
    }
    c.restore();
  }
  function runwayGeometry() {
    const ph=positive(api.wallHalfAt?.(level('walls')),positive(api.fortHalf?.(),60));
    _rwyGeo.w=max(ph*2.8,200); _rwyGeo.y=num(api.runwayY?.(),ph+22);
    return _rwyGeo;
  }
  function paintRunwayStatic(c,w,y) {
    const cy=y+RWY_H/2, n=max(3,round(w/54));
    tiled(c,asphalt,-w/2,y-5,w,66,n,1);
    const dashes=max(3,round((w-94)/18)),step=(w-94)/dashes;
    for(let i=0;i<dashes;i++) put(c,dash,(i-(dashes-1)*.5)*step,cy,step/18,1);
    for(let i=0;i<2;i++) {
      local(c,i?w/2:-w/2,cy,i*PI);
      put(c,thresholds[i]);
      c.restore();
    }
  }
  function renderRunway(c,g=runwayGeometry(),time=now()) {
    const {w,y}=g, cy=y+RWY_H/2, n=max(3,round(w/54)),dx=w/n;
    if(preview) {
      paintRunwayStatic(c,w,y);
    } else {
      const comp=composite('rwy',round(w),round(y),0,0,0,-w/2-8,y-6,w+16,68,1024,ctx=>paintRunwayStatic(ctx,w,y));
      drawComposite(c,comp);
    }
    // Pass 2: ALL threshold & runway edge LEDs in ONE additive batch.
    const prevA=c.globalAlpha;
    c.save(); c.globalCompositeOperation='lighter';
    for(let i=0;i<2;i++) {
      const x=i?w/2:-w/2,col=i?red:mint;
      local(c,x,cy,i*PI);
      for(let j=0;j<4;j++) for(let d=-1;d<=1;d+=2)
        glowAdd(c,col,1.53,d*(3.72+j*6.63),4.66,4.66,.88,prevA);
      c.restore();
      for(let d=-1;d<=1;d+=2) light(x,cy+d*14,21,col,.59);
    }
    const edgeN=n*2;
    for(let i=0;i<edgeN;i++) {
      const x=-w/2+dx*(i+.5)/2, col=i%3===1?amber:white;
      const q=.61+.28*cos(time*5.8-i*1.31);
      for(let d=-1;d<=1;d+=2) {
        const v=cy+30.19*d;
        glowAdd(c,col,x,v,3.42,3.42,q,prevA);
        if(i===n+(d>0?1:0)) light(x,v,19,col,q*.63);
      }
    }
    c.restore();
  }
  function paintApronStatic(c,g,fleet) {
    const w=g.w-8,y=g.y+RWY_H+4, arr=list(fleet), len=arr.length;
    tiled(c,apronSlab,-w*.5,y,w,APRON_H,max(1,round(w/54)),1);
    for(let i=0;i<len;i++) if(valid(arr[i]?.spot)) shadePart(c,revetment,arr[i].spot.x,arr[i].spot.y,.86);
    for(let i=0;i<len;i++) if(valid(arr[i]?.spot)) put(c,revetment,arr[i].spot.x,arr[i].spot.y);
  }
  function renderApron(c,g,fleet) {
    if(preview) { paintApronStatic(c,g,fleet); return; }
    const arr=list(fleet), w=g.w-8, y=g.y+RWY_H+4;
    let hashX=0;
    for(let i=0;i<arr.length;i++) if(valid(arr[i]?.spot)) hashX=(Math.imul(hashX,31)+round(arr[i].spot.x))|0;
    const comp=composite('apron',round(w),round(y),arr.length,hashX,0,-w*.5-6,g.y+RWY_H-2,w+12,APRON_H+14,1024,ctx=>paintApronStatic(ctx,g,arr));
    drawComposite(c,comp);
  }

  // ── Fuel farm and shared perimeter details.
  const sandWall=part(32,6,()=>{
    for(let j=0;j<6;j++) bag(-12.92+j*5.15,0,5.16,3.86,tone(tan,rnd()*.22-.11));
    line([-15.45,1.92,15.45,1.92],shadowInk,.44);
  });
  const gabions=part(32,7,()=>{
    for(let i=0;i<5;i++) hesco(-15.5+i*6.2,-3,6.16,6);
  });
  function fence(c,p,x,y,a,len) {
    const n=max(1,round(len/31)),s=sprite(p);
    local(c,x,y,a);
    for(let i=0;i<n;i++) draw(c,s,(i+.5)*len/n,0,len/(31*n),1);
    c.restore();
  }
  const gunBase=part(17,17,()=>footing(7.21,0));
  function defenses(c,guns,time) {
    const arr=list(guns), len=arr.length;
    if(!len) return;
    // Pass 1: all gun shadows.
    for(let i=0;i<len;i++) {
      const g=arr[i]; if(!valid(g)) continue;
      const aa=g.k==='aa', a=num(g.ang), k=aa?1.26:1;
      local(c,g.x,g.y,0,k);
      shadePart(c,gunBase);
      c.rotate(a);
      shadePart(c,aa?models.aagun[0].top:models.turret[0].top,0,0,.76,a,aa?1:1.18);
      c.restore();
    }
    // Pass 2: all gun diffuse sprites.
    for(let i=0;i<len;i++) {
      const g=arr[i]; if(!valid(g)) continue;
      const aa=g.k==='aa', a=num(g.ang), k=aa?1.26:1;
      local(c,g.x,g.y,0,k);
      put(c,gunBase);
      c.rotate(a);
      put(c,aa?models.aagun[0].top:models.turret[0].top,0,0,aa?1:1.18);
      c.restore();
    }
    // Pass 3: active muzzle flashes only.
    for(let i=0;i<len;i++) {
      const g=arr[i]; if(!valid(g) || time-num(g.fl,-9)>=.05) continue;
      const aa=g.k==='aa', a=num(g.ang), k=aa?1.26:1;
      local(c,g.x,g.y,a,k);
      muzzle(c,aa?13.17:11.54,aa?2.14:0,1.37,false);
      c.restore();
      localLight(g.x,g.y,a,k,12,0,24,orange,1.13);
    }
  }
  const groundFuel=slab(94,126,()=>{
    oct(0,0,44,60,'#534f40',4,.6,0,216);
    concrete(-40,-55,80,110,4,6,'#72736a');
    for(const x of [-37,8.61]) {
      for(let i=0;i<16;i++) box(x,-54+6.92*i,.73,3.71,'#eed379b0');
      for(let j=0;j<4;j++) oil(x+5,-43+j*27,5.11);
    }
    panel(10.4,-51,8.49,102,'#9b9a88',1.3,.35);
    for(const y of [-50.6,47.6]) stripe(10.51,y,8.21,2.52);
    for(const y of [-54.4,51.1]) vent(23,y,14,3.37,16);
    for(const x of [20.61,23.39]) beam(x,-48.76,x,42.61,.87,steel);
    for(let i=0;i<11;i++) {
      const y=-48+i*8.83;
      tube(19.32,y,5.39,.62,gunmetal);
      bolts(19.68,y,24.27,y,2,.19);
    }
    for(const y of [-36,-11,9,31]) {
      tube(15,y,14,1.27,steel);
      flange(20.61,y,1.95,ram,6);
      ring(20.61,y,1.32,red,.42);
      tube(19.41,y,2.38,.19,rust);
      dome(20.61,y,.52,brass);
    }
    oct(30.46,-.68,10.66,52.03,'#52554d',1,.24,0,186);
    for(const y of [-36,-11]) oval(30,y,11.42,11.42,graphite);
    for(let i=0;i<4;i++) tube(21.71,1.57+i*.97,17.9,.31,steel);
    stripe(26,47.46,12.28,2.17);
  });
  const tank=part(26,26,()=>{
    flange(0,0,11.36,gunmetal,20);
    dome(0,0,10.39,'#d1d2bf');
    for(const r of [5.72,8.21]) ring(0,0,r,'#444944a6',.18);
    roundels(0,0,9.31,12,()=>{groove([-6.46,0,0,0],.13);bolts(-1,-.36,-1,.36,2,.12);});
    for(let j=0;j<4;j++) arc(0,0,9.41,j*Q+.21,j*Q+1.32,'#bc4830',.97);
    hatch(0,0,2.48,steel);
    tube(-10.7,3.67,18.4,.98,steel);
    for(let j=0;j<9;j++) groove([-9.74+j*2,2.81,-9.74+j*2,4.53]);
    for(const y of [2.63,4.77]) {
      tube(-10.9,y,18.9,.16,brass);
      bolts(-10,y,7.42,y,8,.15);
    }
    for(let i=0;i<11;i++) tube(-9.83,-6.21+i*1.26,2.69,.21,steel);
    for(const x of [-9.82,-7.14]) beam(x,-6.74,x,6.41,.18,yellow);
    eye(-4.91,-4.03,.63,red);
    stencil(.2,-3.82,'FUEL',1.86,ram,0);
    wear(-7,-6,14,12,67);
  });
  const tanker=slab(46,18,()=>{
    oct(0,0,20.36,5.67,olive,1.43,.39);
    sides(()=>{for(const x of [-16,-9,14]) tyre(x,6.29,5.43,2.28);});
    cockpit(14.51,0,5.58,5.71,olive);
    tube(-20.74,0,29.21,5.96,'#babfb5');
    for(const x of [-18.61,-11.61,.52,5.19]) tube(x,0,.93,6.11,steel);
    for(const x of [-13.32,1.91]) hatch(x,0,1.74,steel);
    panel(-10.41,-2.17,9.91,4.34,'#b24331');
    stencil(-5.48,0,'FUEL',2.7,white,0);
    stripe(-19.62,3.26,26.32,1.18);
    tube(8.41,-4.57,1.56,.61,gunmetal);
  });
  const pump=slab(59,24,()=>{
    for(let i=-1;i<=1;i+=2) {
      line([-25,i*10.61,21,i*10.61,21,i*5.11],'#efc960df',.71);
      stripe(21,i*8.4-1.11,4.24,2.22);
    }
    panel(20,-5.11,3.03,10.22,ram,.54,.27);
    for(const y of [-5.1,5.1]) line([-15,y,-11,y,-11,y*.48],ivory,.51);
  },29.5);
  const dispenser=part(9,14,()=>{
    oct(0,0,2.64,5.34,'#bd4935',.68,.31);
    panel(-1.94,-3.9,3.88,3.43,ivory);
    panel(-1.54,-3.29,3.08,2.16,navy);
    line([-1,-2.39,.83,-2.39],mint,.29);
    eye(0,2.5,.94,mint);
    tube(-3.26,.86,2.12,.51,gunmetal);
  });
  const hose=part(32,9,()=>{
    const p=[0,0,5,3.34,12,4.61,18,4.27,23,2.31,28,0];
    line(p,black,1.08); line(p,'#8d9291',.19);
    for(const x of [0,26]) tube(x,0,2,.48,brass);
  },2,1.46);
  function hoseTo(c,x,y,X,Y) {
    const dx=X-x,dy=Y-y;
    local(c,x,y,Math.atan2(dy,dx));
    put(c,hose,0,0,max(.01,Math.hypot(dx,dy)/28),-1);
    c.restore();
  }
  const fieldDump=slab(37,35,()=>{
    oct(0,0,15.26,15.82,'#666347',2.17,.39,0,66);
    planks(-12.3,-13,24.6,26,9);
    for(let j=0;j<3;j++) for(let i=0;i<3;i++) {
      const x=i*6.51-6.51,y=-8.39+j*6.36;
      flange(x,y,3.07,i===2?rust:olive,8);
      dome(x+.84,y-.67,.61,brass);
    }
    for(let i=0;i<4;i++) crate(-9.62+i*4.86,8,4.73,5.74,olive);
    net(-11.37,-12.41,21.21,8.74);
    at(-14.06,1,0,()=>{tube(-2.17,0,4.16,2.27,rust);eye(0,0,.96,amber);});
    line([-14,.89,-16.46,4,-16.21,10,-13.74,12.48,-12.63,8.92],black,.83);
  });
  const burntTank=part(27,27,()=>{
    stain(0,0,13.3,13.3);
    flange(0,0,11.13,'#413c39',19); oval(0,0,9.47,9.47,'#141417');
    roundels(0,0,8.69,17,()=>{
      plate([-rnd()*6,0,1.91,-1.64,rnd()*3,1.76,-1.64,1.46],rnd()<.53?'#53453b':'#29272a',.14,0,6);
    });
    grit(-6,-6,12,12,65,.55);
  });
  const fire=part(24,27,()=>{
    stain(0,0,11.4,11.4,'#d93a0a');
    for(let i=0;i<21;i++) {
      const x=rnd()*13-6.5, y=rnd()*7-2,h=rnd()*10+3;
      poly([x-1.84,y,x-1,y-.52*h,x+2.04,y-h,x+1.24,y-.55*h,x+2,y,x,y+1.46],
        grad(x,y,x,y-h,'#fffcafed','#ff7316ce','#f5230400'));
      box(x*1.43,y-1.33*h,.37,.89,'#ffb538c9');
    }
  },12,15);
  function burnAdd(c,x,y,time,prevA,r=1) {
    const f=.86+.11*sin(time*13+y)+.09*cos(time*19+x);
    glowAdd(c,orange,x,y,22*r,18*r,f,prevA);
    c.globalAlpha=prevA*.86;
    put(c,fire,x+r*sin(9*time+y),y,r*f,r*(1.98-f));
    put(c,fire,x-2*r,y+r*2,-.61*r,r*f*.83);
    light(x,y,38*r,orange,f*1.71);
  }
  function burn(c,x,y,time,r=1) {
    const prevA=c.globalAlpha;
    c.save(); c.globalCompositeOperation='lighter';
    burnAdd(c,x,y,time,prevA,r);
    c.restore();
  }
  const burntDeck=slab(55,56,()=>{
    concrete(-27.5,-28,55,56,3,3,'#383638');
    for(let i=0;i<6;i++) {
      const x=rnd()*28-14,y=rnd()*34-17;
      stain(x,y,14,11); crack(x,y,5.2);
    }
    for(let i=0;i<12;i++) at(-18+rnd()*36,-18+rnd()*36,TAU*rnd(),()=>{
      tube(-8,0,16,.67,i%2?'#574038':'#262526');
      bolts(-6.81,0,6.81,0,6,.14);
    });
    grit(-27,-28,54,56,280,.84);
  });
  // Turn the same tile under each collapse. Long, broken structural parts
  // cross its seams so the original shape of a ruined site remains legible.
  function scorched(c,x,y,w,h,n,m) {
    const s=sprite(burntDeck),dx=w/n,dy=h/m;
    for(let i=0;i<n;i++) for(let j=0;j<m;j++) {
      const q=(2*i+j)&3;
      local(c,x+(i+.5)*dx,y+(j+.5)*dy,q*Q);
      draw(c,s,0,0,((q%2?dy:dx)+.28)/55,((q%2?dx:dy)+.28)/56);
      c.restore();
    }
  }
  const burntTruck=slab(51,25,()=>{
    stain(0,0,25,12.41);
    for(const d of [-1,1]) for(const x of [-16,-9,14]) tyre(x,d*6.39,5,2.31);
    panel(-20,-5.83,40,11.66,'#393638',1.11,.42);
    at(14.26,.4,.18,()=>{
      oct(0,0,6,5.56,'#483e35',1.14,.41,0,83);
      plate([-1,-4.76,2,-4.84,3,-1.26,1.81,4,-1.6,4.88],black);
      crack(1.71,0,4.11);
    });
    for(const d of [-1,1]) {
      for(let i=0;i<5;i++) {
        const x=-20+i*5.48;
        plate([x,5.57*d,x+4.97,6.27*d,x+5.23,1.3*d,x+3,2*d,x+.61,rnd()*3*d],
          i%2?'#65554a':'#484549',.26,0,14);
      }
    }
    for(let i=0;i<34;i++) box(rnd()*30-20,rnd()*9-4.5,.49,.28,orange);
  });
  const collapse=sequence(2,air=>slab(65,61,()=>{
    stain(0,0,30,27);
    for(let j=0;j<3;j++) at(-3,-14+j*15,rnd()-.5,()=>{
      if(air) {
        for(let i=0;i<9;i++) tube(-19,-5.5+i*1.39,25+rnd()*11,.69,i%2?'#574946':'#343033');
        crack(4,0,6.11);
      } else {
        tube(-18,-1.33,33,1.39,'#664b32');
        stripe(-14,-2,23,1.37,'#91622e');
      }
      trussBeam(-21,1,42,3.76,air?'#595052':'#925931');
      stain(7,1,15,7);
      grit(-19,-5,37,11,89,.75);
    });
  }));
  function renderFieldDump(F,c) {
    if(valid(F)) drop(c,fieldDump,F.x,F.y,1.54);
  }
  function paintDepotStatic(c,D) {
    const {x,y}=D;
    if(D.dead) {
      scorched(c,x-44,y-60,88,120,2,2);
      for(let i=0;i<FIRE_Y.length;i++) {
        const v=FIRE_Y[i];
        if(v<0) put(c,burntTank,x+29,y+v);
        else {local(c,x+29,y+24,Q+.11);put(c,burntTruck);c.restore();}
      }
      put(c,ruin[1],x-18,y-32,1.47);
      put(c,ruin[2],x-7,y+37,1.39);
      return;
    }
    const slots=list(D.slots), slen=slots.length;
    shadePart(c,groundFuel,x,y,2.49);
    for(let i=0;i<TANK_Y.length;i++) shadePart(c,tank,x+29,y+TANK_Y[i],2.24);
    local(c,x+30.38,y+25.33,Q); shadePart(c,tanker,0,0,1.37,Q); c.restore();
    for(let i=0;i<slen;i++) if(valid(slots[i])) shadePart(c,dispenser,x+15,slots[i].y,.84);
    put(c,groundFuel,x,y);
    fence(c,sandWall,x+43,y-57,Q,114);
    for(let d=-1;d<=1;d+=2) {
      fence(c,sandWall,x-43,y+58*d,0,86);
      fence(c,sandWall,x-42,y+d*56,-d*Q,17);
    }
    for(let i=0;i<TANK_Y.length;i++) put(c,tank,x+29,y+TANK_Y[i]);
    local(c,x+30.38,y+25.33,Q); put(c,tanker); c.restore();
    for(let i=0;i<slen;i++) {
      const slot=slots[i]; if(!valid(slot)) continue;
      put(c,pump,slot.x,slot.y);
      put(c,dispenser,x+15,slot.y);
    }
  }
  function renderDepot(D,c,time=now()) {
    const {x,y}=D, slots=list(D.slots), slen=slots.length;
    if(preview) {
      paintDepotStatic(c,D);
    } else {
      const comp=composite('depot',D.dead?1:0,round(x),round(y),slen,0,x-54,y-70,108,140,640,ctx=>paintDepotStatic(ctx,D));
      drawComposite(c,comp);
    }
    if(D.dead) {
      const prevA=c.globalAlpha;
      c.save(); c.globalCompositeOperation='lighter';
      for(let i=0;i<FIRE_Y.length;i++) burnAdd(c,x+29,y+FIRE_Y[i],time,prevA);
      c.restore();
      return;
    }
    sprite(hose);
    for(let i=0;i<slen;i++) {
      const slot=slots[i];
      if(valid(slot) && slot.u?.fs==='fuel' && valid(slot.u)) hoseTo(c,x+12.5,slot.y+1,slot.u.x+4,slot.u.y+5);
    }
    if(slen) {
      const prevA=c.globalAlpha;
      c.save(); c.globalCompositeOperation='lighter';
      for(let i=0;i<slen;i++) {
        const slot=slots[i]; if(!valid(slot)) continue;
        const busy=slot.u?.fs==='fuel'&&valid(slot.u);
        glowAdd(c,mint,x+15,slot.y+2.5,3.67,3.67,busy?.64+.35*sin(12*time):.19,prevA);
      }
      c.restore();
    }
    defenses(c,D.guns,time);
  }

  // ── Recovery fleet. +X is the cab end for both vehicles.
  const wrecker=part(28,13,()=>{
    oct(0,0,11.52,3.99,graphite,.63,.29);
    sides(()=>{
      for(const x of [-8.47,-3.68,7.64]) {
        tyre(x,4.39,4.03,2.26);
        tube(x-2.11,3.93,4.22,.24,steel);
      }
      tube(-10.38,3.71,13.5,.31,alloy);
      panel(-8.69,2.39,8.36,1.66,olive);
      bolts(-7.98,3.23,-1.08,3.23,6,.12);
      eye(11.48,2.97,.48,white);
    });
    panel(-10.41,-3.51,13.51,7.02,ram,.3,.23);
    ribs(-10.11,-3.31,12.46,6.62,17,'#596263');
    cockpit(7.24,0,4.49,3.98,'#768151');
    hatch(5.05,0,1.57,olive);
    tube(2.24,-3.38,1.73,.72,gunmetal);
    panel(11.46,-3.66,.71,7.32,steel);
    vent(10.13,-1.87,1.26,3.74,4);
    oct(-10.83,0,.96,4.52,gunmetal,.51,.18);
    for(const d of [-1,1]) beam(-9.98,d*3.81,-7.09,d*1.33,.38,steel);
    beam(-6.1,-1.82,.76,-1.82,.52,steel);
    beam(-6.1,1.82,.76,1.82,.52,steel);
    oct(-3.08,0,7.54,1.14,'#b17a24',.57,.21);
    stripe(-9.48,-.77,9.24,1.54);
    at(.3,0,Q,()=>{
      tube(-2.27,0,4.54,.97,gunmetal);
      for(let i=0;i<10;i++) tube(-1.61+i*.32,0,.19,.84,steel);
    });
    line([-1.01,0,-11.91,0],black,.27);
    flange(-9.84,0,.79,ram,6);
    arc(-12.28,.69,.73,-1.27,3.56,brass,.41);
    for(const d of [-1,1]) eye(4.43,d*3.83,.56,amber);
    stripe(11.41,-2.51,.69,5.02,yellow,1.3);
    wear(-10,-3,20,6,47);
  });
  const tug=part(15,9,()=>{
    for(const y of [-3.14,3.14]) for(const x of [-3.22,3.22]) tyre(x,y,3.01,1.72);
    oct(0,0,5.26,2.98,'#db9c23',.79,.24,0,44);
    tube(-8.21,0,3.43,.36,alloy); ring(-8.37,0,.46,steel,.26);
    for(const d of [-1,1]) {
      beam(-4.13,d*1.69,-6.51,0,.19,gunmetal);
      tube(-4.36,d*2.76,8.73,.16,white);
      eye(4.79,d*2,.32,white);
    }
    stripe(-4.98,-1.97,1.69,3.94,yellow,1.32);
    oct(.23,0,2.13,2.36,graphite,.47,.18);
    glass(.88,0,1.11,2.01,false,2,true);
    vent(2.96,-1.46,1.01,2.92,4);
    eye(-.84,-2.71,.51,amber);
  },9.19);
  function renderCrew(crew,air,c,time=now()) {
    const {x,y}=crew,a=num(crew.ang),k=air?2:2.3,phase=time*3+num(crew.i);
    local(c,x,y,a,k);
    drop(c,air?tug:wrecker,0,0,.81,a);
    if(crew.st!=='home') {
      const v=air?-2.71:floor(phase)%2?3.83:-3.83,u=air?-.84:4.43;
      const f=air?.55+.44*cos(phase*3.14):.9+.1*cos(phase*TAU);
      glow(c,amber,u,v,3.47,3.47,f);
      glow(c,white,u,v,2.32,.31,f);
      localLight(x,y,a,k,u,v,22,amber,f*.91);
    }
    c.restore();
  }

  const yardTiles=sequence(2,i=>slab(58,55,()=>{
    concrete(-29,-27.5,58,55,3,3,i?'#707571':'#6d685c');
    oil(3,-7,6.2); oil(-18,13,3.73);
    for(let j=0;j<2;j++) {
      const p=[-26,23-j*5,-14,15-j*5,1,11-j*5,26,11-j*5];
      line(p,'#100c0839',1.66);
    }
  }));
  function hydraulic(air) {
    const w=air?31:24;
    concrete(-w,-30,w*2,60,3,4,air?'#848a86':'#86827b');
    oil(-6,-6,7.3); oil(10,11,5); oil(-9,17,2.21);
    for(const d of [-1,1]) {
      stripe(-w,d*28.7-1.23,w*2,2.46);
      panel(w*d-1.17,-30,2.34,60,ram,.34,.26);
      for(let y=-28;y<=29;y+=3.2) tube(w*d-1.38,y,2.76,.33,steel);
      beam(w*d,-29,w*d,29,.31,steel);
      for(const y of [-21,21]) flange(d*(w-5),y,1.07,gunmetal,6);
      if(air) {
        line([d*23.51,-23.37,d*23.51,-17,d*17,-17],ivory,.78);
        vent(-22.47,23*d-1.04,40,2.08,41);
      } else {
        const x=10*d;
        panel(x-3.3,-20,6.6,40,graphite,.52,.33);
        for(const v of [-14,14]) {
          tube(x-3.09,v,6.18,.81,steel);
          beam(x,v,x*.53,v*.53,1.14,yellow);
          flange(x*.54,v*.53,1.36,ram,5);
        }
        panel(x-2.04,-19,4.08,38,alloy,.34,.28);
        for(let i=0;i<18;i++) groove([x-1.59,-17+i*2,x+1.6,-17+i*2],.26);
        for(const v of [-18,16]) stripe(x-2,v,4,2);
      }
    }
    if(air) {
      line([-22,0,24,0],yellow,1.01);
      line([24,-6,24,6],yellow,1.14);
      stencil(-4,-10,'AIR',5.31,'#ffffff94',0);
    } else {
      vent(-3.72,-21,7.44,42,11);
      stripe(-4.31,-24.41,8.62,2.18);
    }
  }
  const bays=sequence(2,i=>slab(i?68:54,62,()=>hydraulic(i)));
  const queue=slab(51,61,()=>{
    for(const d of [-1,1]) {
      for(let i=0;i<10;i++) box(23.47*d,-28+i*5.86,.67,3.66,'#f7c55dca');
      for(let i=0;i<8;i++) box(-23+i*6,28.3*d,3.96,.67,'#f7c55dca');
    }
    for(let i=0;i<3;i++) line([14-6*i,-4,19-6*i,0,14-6*i,4],'#f4cb6187',1.24);
  });
  const lot=slab(26,38,()=>{
    for(const d of [-1,1]) box(d*11.72,-17,.81,34,'#fbf5d4ba');
    box(-11.7,-17,23.76,1.14,ivory);
    oil(-5,4,3.8);
  });
  const shop=slab(27,57,()=>{
    oct(0,0,12.64,27.33,'#48575d',.93,.36);
    for(const d of [-1,1]) {
      for(let i=0;i<24;i++) tube(d<0?-12.38:.14,-25.76+i*2.24,12.12,1.07,d<0?'#869397':'#667479');
      beam(d*11.96,-26,d*11.96,26,.39,gunmetal);
      for(const y of [-18,17]) {
        panel(d*6-2.64,y-4.06,5.28,8.12,alloy);
        glass(d*6,y,2.29,3.57,false,3,true);
      }
    }
    beam(0,-27,0,27,.58,rim);
    flange(-5,0,3.78,steel,12); vent(-7.51,-2.13,5.02,4.26,7);
    stripe(10.33,-4,1.72,8,yellow,2.84);
  });
  const iso=sequence(3,i=>part(14,24,()=>{
    const col=[olive,'#a75d3d','#506f81'][i];
    oct(0,0,6.14,11.52,col,.48,.26,0,56);
    for(let j=0;j<13;j++) tube(-5.37,.98+j*1.56-10.37,10.74,.56,col);
    for(const x of [-5.84,5.84]) bolts(x,-10.98,x,10.98,12,.17);
    stencil(0,.32,['ISO','M-6','R 2'][i],2.77,ivory,0);
  }));
  const equipment=slab(33,20,()=>{
    oct(5.47,-.39,9.76,7.63,olive,1.56,.29,0,54);
    vent(3.76,-6.59,8.14,12.94,11);
    panel(-3.16,-5.82,5.97,8.96,ram);
    hatch(-.18,-1.83,2.56,alloy);
    stripe(-3.24,4.32,6,1.84);
    eye(13.82,.1,.87,mint);
    for(let i=0;i<3;i++) {
      flange(-10.37,-5.94+i*5.87,2.92,graphite,12);
      hatch(-10.37,-5.94+i*5.87,1.23,alloy);
    }
  });
  const tools=part(21,11,()=>{
    panel(-9.71,-4.61,19.42,9.22,rust,.53,.28);
    panel(-8.91,-3.87,11.61,7.74,navy);
    for(let i=0;i<6;i++) {
      const x=i*1.81-7.68;
      beam(x,-2.21,x,2.54,.29,steel);
      ring(x,-2.21,.54,rim,.24);
      tube(x-.41,1.86,.82,.83,i%2?yellow:rust);
    }
    crate(3.37,-3.94,5.36,7.88,olive);
    stripe(-9.21,3.54,11.72,.96);
  });

  function trussBeam(x,y,w,h,col) {
    panel(x,y,w,h,gunmetal,.36,.23);
    const n=round(w/h);
    for(let i=0;i<n;i++) {
      const a=x+i*w/n,b=x+(i+1)*w/n;
      beam(a,y+.46,b,y+h-.46,.26,col);
      beam(a,y+h-.46,b,y+.46,.26,col);
    }
    for(const v of [y+.24,y+h-.24]) {
      tube(x,v,w,.36,col);
      bolts(x+.52,v,x+w-.52,v,n,.11);
    }
  }
  const gantry=part(58,10,()=>{
    trussBeam(-25,-2.51,50,5.02,yellow);
    for(const d of [-1,1]) {
      const x=24*d;
      oct(x,0,3.13,4.08,'#da981e',.53,.26);
      for(const v of [-3,3]) tyre(x,v,4.91,1.38);
      stripe(x-2.58,-2.01,5.16,4.02);
      stripe(x>0?11.72:-20.32,-1.91,8.6,3.82);
      eye(x,0,.71,amber);
    }
  });
  const trolley=part(11,19,()=>{
    for(const x of [-1.04,1.04]) beam(x,2,x,9,.24,graphite);
    oct(0,8.71,1.62,1.13,yellow,.45);
    arc(.25,11.13,1.45,-.81,4.83,ram,.68);
    arc(.25,11.13,1.45,-.81,4.83,steel,.29);
    oct(0,0,4.26,3.94,ram,.48,.27);
    tube(-3.34,0,6.68,2.51,alloy);
    for(let i=0;i<8;i++) tube(-2.6+i*.67,0,.39,2.42,gunmetal);
    stripe(-2.76,-3.74,5.52,1.26);
    eye(3.54,2.23,.62,amber);
  },5.5,5.23);
  const truss=slab(68,65,()=>{
    for(const x of [-30.56,30.56]) {
      beam(x,-30.57,x,30.57,1.16,steel);
      for(const v of [-29,0,29]) flange(x,v,2.19,ram,6);
    }
    for(const y of [-27.96,27.96]) trussBeam(-31,y-1.72,62,3.44,rim);
    for(let i=-1;i<=1;i++) {
      const y=i*14;
      tube(-30.19,y,60.38,.47,steel);
      for(const x of [-29,29]) {
        beam(x,y-5,x*.73,y,.41,alloy);
        beam(x,y+5,x*.73,y,.41,alloy);
      }
    }
    for(const d of [-1,1]) {
      const x=d*26.08;
      panel(x-2.34,-25.81,4.68,51.62,'#748592',.2,.22);
      for(let i=0;i<22;i++) tube(x-2.13,-24.47+i*2.31,4.26,.71,alloy);
      stripe(x-2.11,-3.83,4.22,7.66);
    }
  });
  const picker=part(33,12,()=>{
    oct(0,0,4.39,3.62,'#ba7b23',.71,.28);
    for(const y of [-3,3]) tyre(.31,y,5.33,1.74);
    tube(-1.1,-.14,16.61,1.39,yellow);tube(12.68,0,11.12,.96,steel);
    stripe(4.01,-1.04,8.81,2.08);
    flange(0,0,2.54,ram);
    panel(20.1,-3.28,5.93,6.56,yellow);
    panel(20.76,-2.62,4.61,5.24,navy);
    grid(20.76,-2.63,4.61,5.24,1.46,steel,.21);
  },5.67);
  const sock=part(21,8,()=>{
    flange(0,0,1.91,alloy,6);
    for(let i=0;i<5;i++) {
      const x=1.07+i*2.99,r=2.37-i*.31;
      poly([x,-r,x+3,-r+.29,x+3,r-.29,x,r],roll(0,r,i%2?ivory:orange),ram,.14);
    }
    eye(0,0,.67,red);
  },3.1);
  function paintYardBaseStatic(s,c) {
    const air=!!s.air,hw=positive(s.hw,air?62:58),x=s.x-hw,y=s.y+num(s.top,-104);
    const b=max(y+1,s.y+num(s.bot,76)), h=b-y, w=2*hw;
    const cols=max(1,round(w/58)),rows=max(1,round(h/55));
    const bayList=list(s.bays), blen=bayList.length;
    if(s.dead) {
      scorched(c,x-3,y-3,w+6,h+6,cols,rows);
      let i=0;
      for(let bi=0;bi<blen;bi++) {
        const p=bayList[bi]; if(!valid(p)) continue;
        local(c,p.x,p.y,-.41+.38*(i%3));
        put(c,collapse[+air]);
        put(c,ruin[i%3],-4,11,1.52);
        c.restore();
        i++;
      }
      put(c,burntTank,x+19,b-22);
      return;
    }
    const qList=list(s.q), qlen=qList.length, crList=list(s.crews), clen=crList.length;
    const shopRows=air?max(1,round((h-44)/55)):0, shopSy=air?(h-44)/shopRows/55:1;
    tiled(c,yardTiles[+air],x-3,y-3,w+6,h+6,cols,rows);
    fence(c,gabions,x-2,y,Q,h);
    fence(c,gabions,x,y-2,0,w);
    fence(c,gabions,x,b+2,0,w);
    for(let i=0;i<qlen;i++) if(valid(qList[i])) put(c,queue,qList[i].x,qList[i].y,air?1.26:1,1);
    for(let i=0;i<clen;i++) if(finite(crList[i]?.hx)&&finite(crList[i].hy)) put(c,lot,crList[i].hx,crList[i].hy,air?.81:1);
    for(let i=0;i<blen;i++) {
      const p=bayList[i]; if(!valid(p)) continue;
      shadePart(c,bays[+air],p.x,p.y,1.18);
      if(air) shadePart(c,tools,p.x-9.16,p.y-20.72,.86,0,.68);
      else shadePart(c,tools,p.x,p.y+24.42,1,0,.57);
    }
    if(air) {
      for(let i=0;i<shopRows;i++) shadePart(c,shop,x+16,y+18+(h-44)*(i+.5)/shopRows,2.76,0,1,shopSy);
      shadePart(c,tools,x+17,y+9,.83);
      shadePart(c,iso[2],x+w-10,b-18);
    } else {
      for(let j=0;j<3;j++) shadePart(c,iso[j],x+11+j*13.21,y+15,1.53);
      shadePart(c,tools,x+w-21,y+11,1.03);
      shadePart(c,iso[0],x+12,b-15);
    }
    shadePart(c,equipment,air?x+18:x+w-14,b-13,1,0,air?.94:.72);
    for(let i=0;i<blen;i++) {
      const p=bayList[i]; if(!valid(p)) continue;
      put(c,bays[+air],p.x,p.y);
      if(air) put(c,tools,p.x-9.16,p.y-20.72,.68);
      else put(c,tools,p.x,p.y+24.42,.57);
    }
    if(air) {
      for(let i=0;i<shopRows;i++) put(c,shop,x+16,y+18+(h-44)*(i+.5)/shopRows,1,shopSy);
      put(c,tools,x+17,y+9);
      put(c,iso[2],x+w-10,b-18);
    } else {
      for(let j=0;j<3;j++) put(c,iso[j],x+11+j*13.21,y+15);
      put(c,tools,x+w-21,y+11);
      put(c,iso[0],x+12,b-15);
    }
    put(c,equipment,air?x+18:x+w-14,b-13,air?.94:.72);
  }
  function yardBase(s,c,time) {
    const air=!!s.air,hw=positive(s.hw,air?62:58),x=s.x-hw,y=s.y+num(s.top,-104);
    const b=max(y+1,s.y+num(s.bot,76)), h=b-y, w=2*hw;
    const bayList=list(s.bays), blen=bayList.length;
    if(preview) {
      paintYardBaseStatic(s,c);
    } else {
      const slot=air?'hg':'mp';
      const comp=composite(slot,s.dead?1:0,round(s.x),round(s.y),(round(hw)<<16)|(round(h)&0xffff),(blen<<8)|list(s.crews).length,x-12,y-10,w+24,h+20,720,ctx=>paintYardBaseStatic(s,ctx));
      drawComposite(c,comp);
    }
    if(s.dead) {
      const prevA=c.globalAlpha;
      c.save(); c.globalCompositeOperation='lighter';
      let fi=0;
      for(let bi=0;bi<blen;bi++) {
        const p=bayList[bi]; if(!valid(p)) continue;
        if(fi<2) burnAdd(c,p.x,p.y,time,prevA,.86);
        fi++;
      }
      burnAdd(c,x+19,b-22,time,prevA,.71);
      c.restore();
    }
  }
  function yardTop(s,c,time) {
    if(s.dead) return;
    const air=!!s.air, bayList=list(s.bays), blen=bayList.length;
    const sx=air?s.x+positive(s.hw,62)-9:0, sy=air?s.y+num(s.top,-106)+10:0;
    const sa=air?-.41+sin(time*.89)*.26:0;
    // Pass 1: all overhead shadows.
    for(let i=0;i<blen;i++) {
      const p=bayList[i]; if(!valid(p)) continue;
      const busy=p.w&&!p.w.svc;
      if(air) {
        const a=busy?-.67+.36*sin(time*.63+p.y):-.09;
        local(c,p.x-16.56,p.y+15,a); shadePart(c,picker,0,0,1.37,a); c.restore();
        shadePart(c,truss,p.x,p.y,2.27);
      } else {
        const v=p.y+(busy?10.82*sin(time*.58+p.x):-23.42);
        const u=p.x+(busy?10.22*sin(time*.89+p.y):3.81);
        shadePart(c,gantry,p.x,v,2.74); shadePart(c,trolley,u,v,1.34);
      }
    }
    if(air) { local(c,sx,sy,sa); shadePart(c,sock,0,0,1.74,sa); c.restore(); }
    // Pass 2: all overhead diffuse sprites.
    for(let i=0;i<blen;i++) {
      const p=bayList[i]; if(!valid(p)) continue;
      const busy=p.w&&!p.w.svc;
      if(air) {
        const a=busy?-.67+.36*sin(time*.63+p.y):-.09;
        local(c,p.x-16.56,p.y+15,a); put(c,picker); c.restore();
        put(c,truss,p.x,p.y);
      } else {
        const v=p.y+(busy?10.82*sin(time*.58+p.x):-23.42);
        const u=p.x+(busy?10.22*sin(time*.89+p.y):3.81);
        put(c,gantry,p.x,v); put(c,trolley,u,v);
      }
    }
    if(air) { local(c,sx,sy,sa); put(c,sock); c.restore(); }
    // Pass 3: all overhead beacons in ONE lighter batch.
    const prevA=c.globalAlpha;
    c.save(); c.globalCompositeOperation='lighter';
    for(let i=0;i<blen;i++) {
      const p=bayList[i]; if(!valid(p)) continue;
      const busy=p.w&&!p.w.svc;
      if(!air) {
        const v=p.y+(busy?10.82*sin(time*.58+p.x):-23.42);
        const u=p.x+(busy?10.22*sin(time*.89+p.y):3.81);
        glowAdd(c,amber,u+3.54,v+2.23,3.36,3.36,.62+.31*sin(7*time+p.y),prevA);
      }
      const bx=p.x+(air?30.48:24), by=p.y-29, f=.55+.41*cos(time*7+p.x);
      glowAdd(c,amber,bx,by,4.11,4.11,f,prevA);
      if(busy&&f>.65) light(bx,by,19,amber,f*.57);
    }
    if(air) glowAdd(c,red,sx,sy,2.81,2.81,.74,prevA);
    c.restore();
    defenses(c,s.guns,time);
  }

  // ── Wave 4 adapters. Fallback art retains ownership on Low and for
  // other units. Do not write pose, cooldown or gallery data to game objects.
  const baseScale=()=>positive(api.bS?.());
  const unitScale=(k,f=1.6)=>positive(api.US?.[k],f);
  function drawUnitCustom(u,flash,c) {
    if(!active()||!c||!valid(u)) return false;
    const key=u.k;
    if(key!=='turret'&&key!=='sniper'&&key!=='tesla') return false;
    const k=key==='turret'?unitScale(key,1.8):unitScale(key)*baseScale();
    mount(c,key,tier(key,models[key].length-1),u.x,u.y,num(u.ang),k,now(),u,!!flash);
    return true;
  }
  function drawArtyCustom(g,c) {
    if(!active()||!c||!valid(g)) return false;
    const stage=positive(api.artyTier?.()),pr=ARTY_RAD[stage]||14;
    const rt=tier('arty',6),vt=rt>=3?rt:max(rt,clamp(stage-1,0,2)|0);
    mount(c,'arty',vt,g.x,g.y,num(g.ang),1,now(),g,false,pr);
    return true;
  }
  function drawSkyGroundCustom(u,c) {
    if(!active()||!c||!valid(u)) return false;
    const key=u.k;
    if(key!=='aagun'&&key!=='sam'&&key!=='radar') return false;
    const t=key==='radar'?(level('radar')>=3||design()>=4?1:0):tier(key,key==='sam'?4:6);
    mount(c,key,t,u.x,u.y,num(u.ang),unitScale(key)*baseScale(),now(),u);
    return true;
  }
  function drawAirGroundCustom(u,c) {
    if(!active()||!c||!valid(u)) return false;
    const key=u.k;
    if(key!=='mlaunch'&&key!=='silo') return false;
    const k=unitScale(key,key==='mlaunch'?2.4:1.7)*baseScale();
    mount(c,key,tier(key,4),u.x,u.y,num(u.ang),k,now(),u);
    return true;
  }
  const bunkerAngles=[-Q,0,PI];
  function drawFlameCustom(ph,ft,c) {
    if(!active()||!c||!finite(ph)) return false;
    const t=clamp(ft|0,0,4), fire=api.G?.flameT>.05, time=now(), m=models.flame[t];
    // Pass 1: all 3 flame bunker shadows.
    for(let i=0;i<3;i++) {
      const a=bunkerAngles[i];
      local(c,cos(a)*ph,sin(a)*ph,a,1.6);
      shadePart(c,m.top,0,0,.81,a);
      c.restore();
    }
    // Pass 2: all 3 flame bunker diffuse sprites.
    for(let i=0;i<3;i++) {
      const a=bunkerAngles[i];
      local(c,cos(a)*ph,sin(a)*ph,a,1.6);
      put(c,m.top);
      c.restore();
    }
    // Pass 3: all 3 emitter pilot/beam glows in one lighter batch.
    const n=t===1?2:t===3?3:1, col=m.cold?cyan:orange;
    const q=fire?.9+.1*sin(51*time):.36+.09*sin(time*4), prevA=c.globalAlpha;
    c.save(); c.globalCompositeOperation='lighter';
    for(let i=0;i<3;i++) {
      const a=bunkerAngles[i], x=cos(a)*ph, y=sin(a)*ph;
      local(c,x,y,a,1.6);
      for(let j=0;j<n;j++) {
        const v=(j-(n-1)/2)*3;
        glowAdd(c,col,m.len,v,fire?4.57:2,t===4?5:2,q,prevA);
        if(fire) glowAdd(c,white,m.len+.81,v,2.64,.62,.83,prevA);
      }
      c.restore();
      if(fire) localLight(x,y,a,1.6,m.len,0,32,col,1.36*q);
    }
    c.restore();
    return true;
  }
  function drawFortCustom(ph,wlv,c) {
    if(!active()||!c||!finite(ph)||ph<=0) return false;
    const T=wlv?positive(api.wallThickAt?.(wlv),10):0, d=design();
    const out=level('wire')>0?positive(api.wireOut?.(),12):0;
    const g=api.G,total=num(g?.wallMax),hp=num(g?.wallHp,max(total,1));
    fort(c,ph,T,d,out,hp<=0?0:total>hp?hp/total:1,now());
    return 'all';
  }
  function drawRunwayCustom(c) {
    if(!active()||!c) return false;
    if(level('airstrip')&&level('walls')) renderRunway(c);
    return true;
  }
  function drawDepotCustom(D,c) {
    if(!active()||!c||!valid(D)) return false;
    renderDepot(D,c); return true;
  }
  function drawRepairSiteCustom(site,c,pass) {
    if(!active()||!c||!valid(site)) return false;
    yardBase(site,c,now());
    return true; // The host sandwiches drawFcWreck between this and yardTop.
  }
  function drawRepairSiteTopCustom(site,c) {
    if(!active()||!c||!valid(site)) return false;
    yardTop(site,c,now()); return true;
  }
  function drawRepairCrewCustom(crew,air,c) {
    if(!active()||!c||!valid(crew)) return false;
    renderCrew(crew,air,c); return true;
  }
  function parkedJet(c,j,t,k) {
    if(!valid(j)) return;
    V.claim?.('drawJetCustom',{j,x:j.x,y:j.y,ang:num(j.ang,-Q),k,alt:num(j.alt),
      low:true,shadow:false,burn:false,thr:0,tier:t},c);
  }
  function drawBaseGroundCustom(c) {
    if(!active()||!c) return false;
    const g=api.G, hasStrip=level('airstrip')&&level('walls');
    const geo=hasStrip||g?.fleet?.length?runwayGeometry():null;
    if(hasStrip) renderRunway(c,geo);
    if(!g?.fleet) return true;
    if(g.fleet.length) renderApron(c,geo,g.fleet);
    if(g.pads?.length) renderHelipads(c,g.pads,now());
    if(valid(g.depot)) renderDepot(g.depot,c);
    else if(g.field&&list(g.units).some(u=>u?.fuel!=null&&u.k!=='heli')) renderFieldDump(g.field,c);
    window.drawRepairGround?.();
    // drawJetsLow dispatches drawJetCustom with Astra's animated taxi poses.
    // A stand-alone renderer may expose only the claim registry.
    if(window.drawJetsLow) window.drawJetsLow(false);
    else for(const j of list(g.fleet)) if(num(j?.alt)<=.02) parkedJet(c,j,tier('fighter',4),2.1);
    return true;
  }
  function prewarm() {
    if(!active()) return;
    for(const effect of maps.values()) sprite(effect);
    sprite(burst); sprite(spin); sprite(spinBlur); sprite(door); sprite(sweep);
    for(let i=0;i<scars.length;i++) sprite(scars[i]);
    const warmMount=(k,t)=>{const m=models[k]?.[t];if(!m)return;if(m.base)sprite(m.base);if(m.top)sprite(m.top);if(m.bar)sprite(m.bar);};
    if(level('turret')) warmMount('turret',tier('turret',5));
    if(level('sniper')) warmMount('sniper',tier('sniper',5));
    if(level('tesla')) warmMount('tesla',tier('tesla',4));
    if(level('arty')) { const st=positive(api.artyTier?.()),rt=tier('arty',6); warmMount('arty',rt>=3?rt:max(rt,clamp(st-1,0,2)|0)); }
    if(level('aagun')) warmMount('aagun',tier('aagun',6));
    if(level('sam')) warmMount('sam',tier('sam',4));
    if(level('mlaunch')) warmMount('mlaunch',tier('mlaunch',4));
    if(level('flame')) warmMount('flame',tier('flame',4));
    if(level('radar')) warmMount('radar',level('radar')>=3||design()>=4?1:0);
    if(level('silo')) warmMount('silo',tier('silo',4));
    const wlv=level('walls'), ph=positive(api.wallHalfAt?.(wlv),positive(api.fortHalf?.(),0));
    if(ph>0) {
      const T=wlv?positive(api.wallThickAt?.(wlv),10):0, d=design();
      const out=level('wire')>0?positive(api.wireOut?.(),12):0;
      const ext=max(ph+T/2+out+10,ph+max(T,12)*1.6+12);
      composite('fort',round(ph*2),round(T*4),d,round(out*2),1,-ext,-ext,2*ext,2*ext,1536,g=>fortStatic(g,ph,T,d,out,true));
    }
  }
  V.on('startRun',prewarm,-10);
  V.on('renderWorldAAA',()=>{budget=28;return false;},-10);
  V.on('drawWorldStart',frame=>{if(!frame?.aaa) budget=28;},-10);
  V.on('drawUnitCustom',drawUnitCustom,-10);
  V.on('drawArtyCustom',drawArtyCustom,-10);
  V.on('drawSkyGroundCustom',drawSkyGroundCustom,-10);
  V.on('drawAirGroundCustom',drawAirGroundCustom,-10);
  V.on('drawFlameCustom',drawFlameCustom,-10);
  V.on('drawFortCustom',drawFortCustom,-10);
  V.on('drawBaseGroundCustom',drawBaseGroundCustom,-10);
  V.on('drawRunwayCustom',drawRunwayCustom,-10);
  V.on('drawDepotCustom',drawDepotCustom,-10);
  V.on('drawRepairSiteCustom',drawRepairSiteCustom,-10);
  V.on('drawRepairSiteTopCustom',drawRepairSiteTopCustom,-10);
  V.on('drawRepairCrewCustom',drawRepairCrewCustom,-10);

  // ── Astra blueprint inspector. All examples have private, read-only poses.
  const keys=Object.keys(models),groups=['emplacements','fort','structures',...keys];
  const catalog={
    emplacements:['Fort emplacements',
      ['Sentry','Watchtower','Artillery','Air defense','Surface-to-air','Missile launcher','Point defense','Wall projector','Radar','Strike silo'],
      ['Sandbags  /  Rail sentry','Timber  /  Gauss spire','Mortar  /  Kinetic battery','Flak  /  Leonidas','Avenger  /  Glide phase',
        'Javelin  /  Hypersonic','Phalanx  /  HELIOS','Flame  /  Active denial','Lattice  /  AESA','PrSM  /  Tungsten rod']],
    fort:['Fort architecture',
      ['Sandbag & HESCO','Concrete T-walls','Reinforced bastion','Ceramic composite','Active protection','Self-healing nanocrete','EM armor screen','Breached perimeter'],
      ['Timber blockhouse  /  Single coil','Precast blocks  /  Masonry','Firing slits  /  Rebar caps','ERA tiles  /  Triple coil','APS pods  /  Sensor lenses','Cyan seams  /  Plasma gate','Titanium  /  Emitter rails','Scorched slabs  /  Exposed rebar']],
    structures:['Logistics and recovery',
      ['Fuel depot','Fuel farm wreckage','Air strip and apron','Motor pool','Maintenance hangar','Recovery fleet'],
      ['Catwalks  /  Pump island  /  Defenses','Burning tanks  /  Field fuel dump','09–27  /  Revetments  /  Helipad','Hydraulic bays  /  Overhead cranes',
        'Open truss  /  Workshop  /  Lift','6×6 wrecker  /  Aircraft tug']],
    turret:['Sentry turrets',
      ['M2HB nest','Twin .50 bunker','30 mm RWS','M134 Gatling','Autonomous sentry','Rail sentry'],
      ['Sandbag ring  /  Belt feed','Armored shield  /  Twin mount','Remote station  /  Optics','Rotary cluster  /  Drum','Sensor ring  /  Eight lenses','Twin rails  /  Capacitors']],
    sniper:['Watchtowers',
      ['M24 watchtower','M107 reinforced post','Mk22 thermal hide','Robotic spire','Laser designator','Gauss spire'],
      ['Timber  /  Net and ladder','Anti-materiel  /  Steel deck','Concrete  /  Thermal glass','Smart rifle  /  Armored post','Optical head  /  Designator','Precision rails  /  Capacitors']],
    arty:['Artillery batteries',
      ['M252 mortar','M777 howitzer','M142 HIMARS','GMLRS precision battery','ERCA / Paladin','Hypervelocity railgun','Kinetic strike battery'],
      ['Sandbag pit  /  Brass','155 mm  /  Split spades','6×6  /  Rocket carrier','Twin pods  /  Stabilizers','Tracked  /  Recoiling cannon','Long rails  /  Power banks','Accelerator rings  /  Power core']],
    aagun:['Air defense',
      ['Twin 35 mm flak','Gepard','AHEAD Gepard','M-SHORAD','Coyote interceptors','HEL air defense','Leonidas'],
      ['Bofors / Oerlikon','Twin 35  /  Tracking dish','Airburst  /  Camo net','30 mm  /  Stinger and radar','Quad rack  /  Interceptors','Beam director  /  Laser turret','Microwave phased array']],
    sam:['Surface-to-air batteries',
      ['Avenger HMMWV','NASAMS','Patriot PAC-3','Enduring Shield','Glide-phase interceptor'],
      ['Quad-box Stingers','Six canisters  /  Trailer','Sixteen canisters  /  Trailer','Fifteen cells  /  Multi-launcher','Hypersonic  /  Angled deck']],
    mlaunch:['Missile launchers',
      ['Javelin / Stinger','Spike NLOS','JAGM ripple pod','Switchblade 600','Hypersonic strike'],
      ['Six tubes  /  Turret','Four heavy cells','Eight cells  /  Quad packs','Fifteen vertical tubes','Mach 5  /  Twin pods']],
    tesla:['Point defense',
      ['Phalanx C-RAM','C-RAM Block 2','Iron Beam HELIOS','Networked grid','Megawatt HELIOS'],
      ['Radome  /  Six-barrel Vulcan','FLIR  /  SeaRAM','Directed-energy dome','Twin-dome point defense','Capacitor fins  /  Optical core']],
    flame:['Wall projectors',
      ['M2 flame pillbox','Thermobaric casemate','HEL-50','HEL-300','Active denial'],
      ['Fuel tanks  /  Pilot light','Twin projectors','Laser emitter','Triple laser battery','Millimeter-wave array']],
    radar:['Radar stations',['Parabolic lattice dish','Phased-array AESA'],
      ['Braced tower  /  Sandbag pad','Rotating mast  /  Status console']],
    silo:['Strategic silos',
      ['PrSM','PrSM Inc 2 MIRV','Dark Eagle','CPS + EMP','Tungsten rod'],
      ['Armored blast doors','Multiple nosecones','Faceted shroud','EM collar  /  Cyan core','Recessed kinetic core']]
  };

  const displayGuns=[[-46,-62],[46,62],[46,-62],[-46,62],[56,-4]].map(([x,y],i)=>
    ({x,y,k:i===4?'aa':'mg',ang:Math.atan2(y,x)}));
  const demoDepot={x:0,y:0,guns:displayGuns,slots:[-36,-12,12,36].map((y,i)=>
    ({x:-16,y,u:i===1?{x:-16,y,fs:'fuel'}:null}))};
  const demoStrip={w:210,y:-59}, demoFleet=[-74,-27,20,67].map(x=>({spot:{x,y:30}}));
  const demoPads=[{x:79,y:82}];
  function demoSite(air) {
    return {x:0,y:0,hw:air?62:58,top:-106,bot:76,air,
      bays:(air?[12]:[-26,26]).map(x=>({x,y:0,w:{}})),
      q:(air?[12]:[-26,26]).map(x=>({x,y:-69})),
      guns:[{x:64,y:-112,ang:-.61},{x:-64,y:82,ang:2.46}],
      crews:[{hx:7,hy:53,x:7,y:53,ang:0,st:'home'}]};
  }
  const demoSites=[demoSite(false),demoSite(true)];
  const demoCrew=[{x:0,y:-13,ang:-.17,i:0},{x:4,y:13,ang:-.17,i:1}];
  const displayBox=[[162,158,-6,0],[182,152,-22,0],[233,178,0,-17],
    [163,228,0,16],[163,228,0,16],[75,60,0,0]];
  function displayStructure(c,i,time,w,h) {
    const [bw,bh,x,y]=displayBox[i],k=min(w/bw,h/bh);
    c.scale(k,k); c.translate(x,y);
    if(i===0) {
      renderDepot(demoDepot,c,time);
      local(c,-17,-12,0,.81); drop(c,tanker); c.restore();
    } else if(i===1) {
      renderDepot({x:0,y:0,dead:true},c,time);
      local(c,78,15,-.19,1.44); renderFieldDump({x:0,y:0},c); c.restore();
    } else if(i===2) {
      renderRunway(c,demoStrip,time);
      renderApron(c,demoStrip,demoFleet);
      renderHelipads(c,demoPads,time);
      for(let j=0;j<3;j++) parkedJet(c,{...demoFleet[j].spot,ang:-Q,alt:0},j,1.42);
    } else if(i===5) {
      renderCrew(demoCrew[0],false,c,time);
      local(c,0,13,0,1.36); c.translate(0,-13);
      renderCrew(demoCrew[1],true,c,time); c.restore();
    } else {
      const site=demoSites[i-3];
      yardBase(site,c,time);
      renderCrew(site.crews[0],site.air,c,time);
      yardTop(site,c,time);
    }
  }
  const spacing={
    turret:[21.7,16.81,-2.16],sniper:[25.41,21.4,-3.17],aagun:[25.51,21,-2.21],
    sam:[26.21,22.91,0],mlaunch:[22,21.7,0],tesla:[22.46,21.14,-.73],
    flame:[17.61,15.28,-.81],radar:[26,26,0],silo:[23,23,0]
  };
  const artilleryBoxes=[[21,21,0],[40,36,-2.8],[43,43,0],[47,43,-3.6]];
  function displayMount(c,key,t,x,y,w,h,time) {
    const [bw,bh,dx]=key==='arty'?artilleryBoxes[t<2?t:t<4?2:3]:spacing[key];
    const k=min(w/bw,h/bh);
    local(c,x+dx*k,y);
    const a=key==='flame'?-.16:key==='sam'?-.55:-.34;
    const cd=key==='silo'?1.23+.58*sin(time*1.26+t):0;
    mount(c,key,t,0,0,a,k,time,{cd,fl:-9,recoil:.22*(1+cos(time*3))},false,t===0?8:t===1?14:17);
    c.restore();
  }
  function exhibit(c,group,i,w,h,time,zoom) {
    w*=zoom; h*=zoom;
    if(group==='fort') {
      const k=min(w,h)/176;
      c.scale(k,k); fort(c,61,12,i===7?2:i,13,i===7?0:1,time);
    } else if(group==='structures') displayStructure(c,i,time,w,h);
    else if(group==='emplacements') {
      const key=keys[i],last=models[key].length-1,mid=last>>1;
      const tight=w>h*1.43;
      // Three disjoint viewports. The final variant gets the large viewport.
      const mainH=tight?h:h*.61, mainW=tight?w*.64:w;
      const miniH=tight?h*.44:h*.31, miniW=tight?w*.32:w*.43;
      const u=tight?-w*.33:0,v=tight?0:h*.317;
      displayMount(c,key,last,tight?w*.18:0,tight?0:-h*.184,mainW,mainH,time);
      displayMount(c,key,0,u-(mid&&!tight?w*.237:0),v-(mid&&tight?h*.24:0),miniW,miniH,time);
      if(mid) displayMount(c,key,mid,u+(tight?0:w*.237),v+(tight?h*.24:0),miniW,miniH,time);
    } else displayMount(c,group,i,0,0,w*.97,h*.97,time);
  }
  let gallery=null;
  function caption(c,s,x,y,size,col,width,mono=false) {
    c.fillStyle=col;
    c.font=(mono?'600 ':'bold ')+size+'px '+(mono?'Consolas, monospace':'"Segoe UI", Arial, sans-serif');
    c.textBaseline='middle'; c.fillText(s,x,y,width);
  }
  function blueprint(view) {
    const {base,W,H,ratio,header,cells,unit,group}=view;
    const c=base.getContext('2d'), theme='#70e6eb';
    const data=catalog[group];
    const rule=(x,y,X,Y,col,w=1)=>{
      c.strokeStyle=col; c.lineWidth=w; c.beginPath(); c.moveTo(x,y); c.lineTo(X,Y); c.stroke();
    };
    c.scale(ratio,ratio); c.fillStyle='#0b1621'; c.fillRect(0,0,W,H);
    const g=c.createLinearGradient(0,0,W,H);
    g.addColorStop(0,'#152d3e'); g.addColorStop(.48,'#122434'); g.addColorStop(1,'#0a1826');
    c.fillStyle=g; c.fillRect(0,header,W,H-header);
    for(let i=0;i<W;i+=24*unit) rule(i,header,i,H,'#9ad6ff0b');
    for(let i=header;i<H;i+=24*unit) rule(0,i,W,i,'#9ad6ff0b');
    const gap=27*unit, mid=header*.5;
    c.save(); c.translate(gap,mid); c.scale(unit,unit);
    for(let j=0;j<3;j++){
      const x=7*j;
      rule(x,10,x+9,-11,theme,4);
    }
    c.restore();
    caption(c,'THE FORT   /   ASTRA',gap+39*unit,mid-14*unit,11*unit,theme,W*.48,true);
    caption(c,data[0],gap+38*unit,mid+8.7*unit,23*unit,'#f2f7fc',W-254*unit);
    const num=groups.indexOf(group)+1;
    caption(c,String(num).padStart(2,'0')+'  /  '+groups.length,W-192*unit,mid,13*unit,'#a2bdce',85*unit,true);
    for(let j=0;j<3;j++){
      const x=W-(102-j*37)*unit, r=5*unit;
      if(j<2) {
        const s=j?1:-1;
        rule(x-r*s/2,mid-r,x+r*s/2,mid,'#e6f8ff',1.9*unit);
        rule(x+r*s/2,mid,x-r*s/2,mid+r,'#e6f8ff',1.9*unit);
      } else {
        rule(x-r,mid-r,x+r,mid+r,'#e6f8ff',1.8*unit);
        rule(x-r,mid+r,x+r,mid-r,'#e6f8ff',1.8*unit);
      }
    }
    rule(0,header,W,header,'#739ab775');
    rule(W*(num-1)/groups.length,header,W*num/groups.length,header,theme,2.4*unit);
    for(const cell of cells) {
      const {x,y,w,h,cx,cy,scale,i}=cell;
      const r=min(w*.41,cell.artH*.454);
      const halo=c.createRadialGradient(cx,cy,0,cx,cy,r*1.31);
      halo.addColorStop(0,'#76bde529'); halo.addColorStop(1,'#76bde500');
      c.fillStyle=halo; c.fillRect(x,y,w,h);
      rule(x,y,x,y+h,'#98bed12f'); rule(x,y+h,x+w,y+h,'#98bed13a');
      for(let j=0;j<4;j++) {
        const a=j*Math.PI/2;
        c.beginPath(); c.arc(cx,cy,r,a+.064,a+1.5);
        c.strokeStyle='#b7e0f21c'; c.lineWidth=1; c.stroke();
        rule(cx+(r-4)*cos(a),cy+(r-4)*sin(a),cx+(r+4)*cos(a),cy+(r+4)*sin(a),'#bbecff54');
      }
      const tx=x+19*scale, ty=y+h-36*scale;
      rule(tx,ty-9*scale,tx,ty+19*scale,theme,2.6*scale);
      const title=data[1][i],sub=data[2][i];
      const tag=group==='emplacements'||group==='structures'?String(i+1).padStart(2,'0'):
        group==='fort'&&i===7?'//':'T'+i;
      caption(c,tag,tx+10*scale,ty,15*scale,theme,25*scale,true);
      caption(c,title,tx+42*scale,ty,17*scale,'#edf6ff',w-77*scale);
      caption(c,sub,tx+42*scale,ty+20*scale,12.8*scale,'#a7bfd1',w-77*scale,true);
    }
  }
  function showGallery(view,time) {
    const c=view.c;
    c.drawImage(view.base,0,0);
    c.save(); c.scale(view.ratio,view.ratio);
    preview=true;
    try {
      for(const cell of view.cells) {
        c.save(); c.translate(cell.cx,cell.cy);
        exhibit(c,view.group,cell.i,cell.w*.91,cell.artH,time,view.zoom);
        c.restore();
      }
    } finally {preview=false; c.restore();}
  }
  function hideGallery() {
    if(!gallery) return;
    window.cancelAnimationFrame?.(gallery.frame);
    window.removeEventListener('keydown',galleryKey,true);
    window.removeEventListener('resize',galleryResize);
    gallery.el.removeEventListener('click',galleryTap);
    gallery.el.remove(); gallery=null;
  }
  function galleryStep(step) {
    if(gallery) renderGallery(groups[(groups.indexOf(gallery.group)+step+groups.length)%groups.length],gallery.opts);
  }
  function galleryKey(e) {
    if(e.key==='Escape') hideGallery();
    else if(e.key==='ArrowLeft') galleryStep(-1);
    else if(e.key==='ArrowRight') galleryStep(1);
    else return;
    e.preventDefault(); e.stopPropagation();
  }
  function galleryResize() {if(gallery) renderGallery(gallery.group,gallery.opts);}
  function galleryTap(e) {
    if(!gallery) return;
    const {el,W,H,unit,header}=gallery, rect=el.getBoundingClientRect();
    const y=(e.clientY-rect.top)*H/rect.height,x=(e.clientX-rect.left)*W/rect.width;
    if(y>header) {
      if(gallery.group==='emplacements') {
        const cell=gallery.cells.find(v=>x>=v.x&&x<v.x+v.w&&y>=v.y&&y<v.y+v.h);
        if(cell) renderGallery(keys[cell.i],gallery.opts);
      }
      return;
    }
    const d=(W-(e.clientX-rect.left)*W/rect.width)/unit;
    if(d<47) hideGallery(); else if(d<121) galleryStep(d<84?1:-1);
  }
  function renderGallery(group='emplacements',opts={}) {
    opts=opts||{};
    if(!groups.includes(group)) throw new RangeError('Unknown Astra gallery group '+group);
    hideGallery();
    const W=max(280,positive(opts.width,window.innerWidth||1280)), H=max(300,positive(opts.height,window.innerHeight||800));
    const ratio=min(4096/max(W,H),clamp(opts.dpr??max(2,window.devicePixelRatio||1),1,3));
    const unit=clamp(min(W/880,H/640),.64,1.21), header=70*unit;
    const el=canvas(W*ratio,H*ratio), n=catalog[group][1].length;
    el.id='v2EmplacementGallery';
    el.setAttribute('aria-label','Astra gallery. '+catalog[group][0]+'. Use arrow keys to browse and Escape to close.');
    el.style.cssText='position:fixed;inset:0;width:100vw;height:100vh;z-index:2147483647;display:block;pointer-events:auto;touch-action:none;background:#0b1621';
    const cols=clamp((opts.cols||opts.columns||(n===2?2:ceil(n/2)))|0,1,n);
    const rows=Math.ceil(n/cols), w=W/cols, h=(H-header)/rows;
    const scale=min(w/209,h/131,clamp(min(w/332,h/283),.61,1.19));
    const cells=[];
    for(let i=0;i<n;i++){
      const row=Math.floor(i/cols), count=min(cols,n-row*cols);
      const x=(i%cols+(cols-count)*.5)*w, y=header+row*h, artH=max(1,h-68*scale);
      cells.push({x,y,w,h,i,cx:x+w*.5,cy:y+artH*.5+9*scale,artH,scale});
    }
    const view=gallery={el,c:el.getContext('2d'),base:canvas(el.width,el.height),opts,
      W,H,header,ratio,group,cells,unit,zoom:clamp(opts.zoom??1,.4,1.04),frame:0};
    blueprint(view);
    const t0=performance.now(), time=num(opts.time,.83);
    view.c.imageSmoothingQuality='high';
    showGallery(view,time);
    (document.body||document.documentElement).appendChild(el);
    window.addEventListener('keydown',galleryKey,true);
    window.addEventListener('resize',galleryResize);
    el.addEventListener('click',galleryTap);
    if(opts.animate!==false && window.requestAnimationFrame) {
      let last=t0;
      function tick(t) {
        if(view!==gallery) return;
        if(!el.isConnected) {hideGallery();return;}
        if(t-last>=1000/30) {showGallery(view,time+(t-t0)*.001);last=t;}
        view.frame=window.requestAnimationFrame(tick);
      }
      view.frame=window.requestAnimationFrame(tick);
    }
    return el;
  }
  function clearCache() {
    cache.clear(); composites.clear(); warm=false;
    hits=misses=draws=lights=0;
  }
  function stats() {
    return {cachedSprites:cache.size+composites.size,composites:composites.size,cacheHits:hits,cacheMisses:misses,draws,lightsSubmitted:lights,active:active()};
  }
  V.emplacements={version:'2.0.0',enabled:true,groups,renderGallery,hideGallery,clearCache,stats};
})(window.FORT_V2);
