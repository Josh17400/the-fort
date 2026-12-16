/* The Fort | Astra • top-down model library
 * All dimensions are in local art units, +X forward, -Y port.
 * The only drawing surface touched by the painters below is a private bake.
 */
(function (V) {
  'use strict';
  if (!V || V.models) return;
  const api = V.api, TAU = Math.PI * 2, {sin, cos, min, max, abs} = Math;
  const clamp = (v, lo = 0, hi = 1) => max(lo, min(hi, v));
  const cache = new Map(), glows = Object.create(null);
  let id = 0, hits = 0, misses = 0, draws = 0, lights = 0, budget = 24;
  const active = () => V.models.enabled && (api.GFX?.tier ?? api.gfxTier?.() ?? (api.isHQ?.() ? 1 : 0)) >= 1;
  const now = () => api.G?.time || 0;
  const density = () => (api.sc || 1) * (api.dpr || 1);
  const tier = (line, end) => clamp(api.tierOf?.(line) | 0, 0, end);

  function canvas(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.ceil(w);
    c.height = Math.ceil(h);
    return c;
  }

  // Fixed part descriptors are created once. Neither heading, entity ID nor clock
  // is a cache key. Standard parts pack <=256px (ChaosGL2 Page 0); giant aircraft <=768px.
  function part(w, h, paint, ox = w/2, oy = h/2, big = false) {
    return {key: ++id, w, h, ox, oy, paint, cap: big ? 768 : 256};
  }
  function sprite(p, px) {
    // High density gallery close-ups stay out of the GPU atlas.
    const detail=preview && p.cap===256 && max(p.w,p.h)*px>252;
    return bakePart(detail?-p.key:p.key, px, p.w, p.h, p.ox, p.oy, p.paint, detail?displayOnly:p);
  }
  const displayOnly = {cap:512};
  let ink, seed, side;
  function bakePart(key, px, w, h, ox, oy, paintFn, opts) {
    const cap = opts.cap, limit = (cap - 4) / max(w,h);
    // Single fixed high-DPI bake per part: tack-sharp on Retina/zoomed views
    // while guaranteeing 0 steady-state cache misses and 0 ChaosGL2 atlas thrash.
    const scale = preview ? min(limit, max(6, px)) : min(limit, cap > 256 ? 10 : 12);
    const index = key;
    let s = cache.get(index);
    if (s) { ++hits; return s; }
    ++misses;
    const c = canvas(min(cap, Math.ceil(w*scale)+4), min(cap, Math.ceil(h*scale)+4));
    ink = c.getContext('2d');
    ink.setTransform(scale, 0, 0, scale, ox*scale+2, oy*scale+2);
    ink.lineJoin = ink.lineCap = 'round';
    seed = key * 7919 + 73;
    side = 1;
    try { paintFn(); } finally { ink = null; }
    s = {c, b:scale, w:c.width/scale, h:c.height/scale, ox:ox+2/scale, oy:oy+2/scale, sd:null, wh:null};
    if (cache.size >= 600) cache.delete(cache.keys().next().value);
    cache.set(index,s);
    return s;
  }
  function tint(s, shadow) {
    // Crisp 2x shadow for ground armor/turrets; softer 4x shadow for high-altitude giant aircraft.
    const k = shadow ? ((s.c.width > 300 || s.c.height > 300) ? 4 : 2) : 1;
    const pad = shadow ? 2 : 0;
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
  function draw(c,s,x=0,y=0,flash=0) {
    ++draws;
    c.drawImage(s.c,x-s.ox,y-s.oy,s.w,s.h);
    if (flash > 0) {
      const alpha = c.globalAlpha;
      c.globalAlpha = alpha*flash;
      c.drawImage(s.wh || (s.wh = tint(s,false)),x-s.ox,y-s.oy,s.w,s.h);
      c.globalAlpha = alpha;
    }
  }
  function shade(c,s,dx,dy,alpha) {
    const d = s.sd || (s.sd = tint(s,true)), a = c.globalAlpha;
    c.globalAlpha = a*alpha;
    c.drawImage(d,dx-s.ox-d.u,dy-s.oy-d.u,d.width*d.k,d.height*d.k);
    c.globalAlpha = a;
  }
  function drop(c,s,wx,wy,ang,k,alpha) {
    const x = (wx*cos(ang)+wy*sin(ang))/k, y = (wy*cos(ang)-wx*sin(ang))/k;
    // hqShadow stretches ground sprites via transform(), unavailable on some
    // recorders. Only invoke its time-of-day air branch for long offsets.
    if (x*x+y*y > 16 && c === api.ctx && api.hqShadow) {
      if (!s.sd) s.sd = tint(s,true);
      const a = c.globalAlpha;
      api.hqShadow(s,x,y,alpha*a);
      c.globalAlpha = a;
    } else shade(c,s,x,y,alpha);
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
    ink.save(); ink.translate(.035,.09*side); line(p,'#e9f6ff6b',w); ink.restore();
    line(p,'#060c15b0',w);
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
  function star(x,y,r,hostile=false) {
    at(x,y,0,()=>{
      if(!hostile) {
        box(-.34,-1.76,.68,3.52,'#212d3d'); box(-.19,-1.55,.38,3.1,'#d5dde2');
        box(-.065,-1.55,.13,3.1,'#a3332b'); oval(0,0,1,1,'#1d2935','#acbcc7',.065);
      }
      const p=[];
      for(let i=0;i<10;i++) p.push(cos(i*TAU/10)*(i%2?.4:.91),sin(i*TAU/10)*(i%2?.4:.91));
      poly(p,hostile?'#c82928':'#dbe6ee',hostile?'#e6c4a0':null,.09);
    },r);
  }

  // ── Airframe components
  function mirror(p) {
    const q=p.slice();
    for(let i=p.length-2;i>=0;i-=2) if(p[i+1]) q.push(p[i],-p[i+1]);
    return q;
  }
  function body(stations,r,col,camo=0) {
    const p=mirror(stations), x=stations[0], X=stations[stations.length-2];
    poly(p,roll(0,r,col),black,.26);
    ink.save(); ink.clip();
    if(camo) patch(x,-r,X-x,r*2,camo);
    for(let i=2;i<stations.length-2;i+=2) {
      const u=stations[i],v=stations[i+1];
      groove([u,-v,u-.16,0,u,v],.087);
      if(v>1.3 && i%4===0) bolts(u-.24,-v*.84,u-.24,v*.84,7,.065);
    }
    sides(s=>{
      const q=[];
      for(let i=0;i<stations.length;i+=2) q.push(stations[i],stations[i+1]*.81);
      line(q,s<0?'#f3faff80':'#13203086',.12);
    });
    wear(x,-r,X-x,r*2,Math.floor((X-x)*r*1.8));
    ink.restore();
  }
  // Root and tip chords define the leading edge, aileron break, spars and
  // fairings together. This keeps the panel topology aligned at any sweep.
  function foil(y,Y,le,tip,te,tail,col,n=5,camo=0) {
    const p=[le,y,tip,Y,tail,Y,te,y], dy=Y-y;
    plate(p,col,.24,camo,n*9);
    ink.save(); path(p); ink.clip();
    const chord=(s,t)=> (le+(tip-le)*s)*(1-t)+(te+(tail-te)*s)*t;
    poly([te,y,tail,Y,chord(1,.78),Y,chord(0,.78),y],'#09182636');
    poly([le,y,tip,Y,chord(1,.12),Y,chord(0,.12),y],'#d6e4ec32');
    for(const t of [.12,.65,.78,.965]) groove([chord(0,t),y,chord(1,t),Y],t===.78?.14:.075);
    for(let i=1;i<n;i++){
      const s=i/n,v=y+dy*s,u=chord(s,.77);
      groove([chord(s,.08),v,u,v,u-.18,v+.13,chord(s,1),v+.13],.08);
      if(dy>7) {
        bolts(chord(s,.18),v-.15,chord(s,.7),v-.15,5,.06);
        oval(chord(s,.33),v+.39,.23,.23,'#22334355','#e5ebed87',.065);
        if(i%2) box(chord(s,.89),v+.27,.18,.7,'#b3c1c9a8');
      }
    }
    ink.restore();
    line([le,y,tip,Y],side<0?'#d6e5ee':'#a3b2be',.14);
  }
  function fin(x,y,l,h,col,band) {
    const p=[x,y,x+l*.12,y+h,x+l*.37,y+h,x+l,y,x+l*.44,y-.35];
    poly(p,grad(x,y,x,y+h,tone(col,-.63),col,tone(col,.25)),black,.16);
    line([x+l,y,x+l*.37,y+h,x+l*.13,y+h],rim,.12);
    groove([x+.16*l,y,x+.24*l,y+h],.1);
    if(band) line([x+l*.13,y+h*.84,x+l*.45,y+h*.84],band,.29);
  }
  function soot(x,y,l,r) {
    poly([x,y-r,x-l,y-r*1.4,x-l,y+r*1.6,x,y+r],
      grad(x,y,x-l,y,'#080c10c7','#241b1740','#090e1500'));
  }
  function fan(x,y,r) {
    oval(x,y,r*.64,r,roll(y,r,rim),black,.11);
    oval(x+.075,y,r*.49,r*.85,black);
    for(let i=0;i<13;i++) {
      const a=i*TAU/13;
      line([x+.07+cos(a)*r*.13,y+sin(a)*r*.25,
        x+.07+cos(a+.32)*r*.44,y+sin(a+.32)*r*.76],'#697880',.073);
    }
    oval(x+.08,y,r*.13,r*.22,rim);
  }
  function nacelle(x,y,l,r,col) {
    tube(x,y,l,r,col);
    tube(x-.34,y,1.04,r*.86,steel);
    for(let j=-2;j<=2;j++) line([x-.29,y+j*r*.29,x+.57,y+j*r*.29],shadowInk,.087);
    for(const f of [.24,.69,.88]) groove([x+l*f,y-r*.94,x+l*f,y+r*.94],.083);
    bolts(x+l*.26,y-r*.52,x+l*.68,y-r*.52,5,.065);
    fan(x+l,y,r);
  }
  function store(x,y,len,r,kind=0) {
    // Different art for iron bombs, long stores, cruise and cluster pods.
    at(x,y,0,()=>{
      const bomb=kind===0||kind===3, col=bomb?'#616340':kind===2?'#727f87':'#ccd0ca';
      const a=len*.5;
      if(kind===2) sides(()=>foil(0,r*2.3,.7,-1,-.5,-1.65,'#778692',2));
      poly(mirror([-a,r*1.52,-a+len*.21,r*.68,a*.52,r*.52,a*.74,r*1.3,a*.77,0]),'#444e55',black,.1);
      poly(mirror([-a,r*.51,-a*.64,r,a*.53,r,a*.8,r*.71,a,r*.12]),roll(0,r,col),black,.1);
      box(a*.48,-r,.26,2*r,bomb?'#ffcd38':'#ad5a27');
      if(kind===3) box(a*.28,-r,.25,2*r,amber);
      box(-a*.6,-r,.15,2*r,shadowInk);
      line([-a*.38,-r*.48,a*.37,-r*.48],sun,.085);
      oval(a*.94,0,r*.18,r*.22,bomb?steel:black);
    });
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
  function inlet(x,y,l,w,col=ram) {
    plate([x-l,y-.15*w,x-l*.31,y-w*.55,x+.53,y-w*.51,x-.38,y+w*.55,x-l*.66,y+w*.43],
      col,.14,0,9);
    poly([x-l*.65,y-.22*w,x+.26,y-.39*w,x-.36,y+w*.39,x-l*.42,y+.29*w],
      grad(x-l*.62,y,x,y,tone(col,-.2),'#111820','#020408'),black,.12);
    line([x+.26,y-w*.4,x-.36,y+w*.4,x-l*.42,y+w*.32],rim,.17);
    for(let i=0;i<3;i++) line([x-l*.65-i*.26,y,x-l*.55-i*.26,y+w*.27],shadowInk,.09);
  }
  function trench(x,y,l,w,cold=false) {
    plate([x,y-w*.35,x+l*.26,y-w*.51,x+l,y-w*.5,x+l,y+w*.42,x+l*.21,y+w*.55,x,y+w*.29],
      '#6e7983',.18);
    box(x+.29,y-w*.35,l-.48,w*.7,grad(x,y,x+l,y,'#101721','#363a41','#0b0f16'));
    for(let i=1;i<8;i++) {
      const u=x+i*l/9;
      line([u,y-w*.34,u+.07,y+w*.34],i%2?'#0b111b':'#94a0a8',.13);
    }
    box(x+.14,y-w*.32,l*.32,w*.64,grad(x,y,x+l*.41,y,cold?blue:'#f18c36','#0000'));
    line([x+.14,y-w*.29,x+.14,y+w*.29],cold?'#e5ffff':'#ffc86b',.18);
  }
  function bay(x,y,w,h,col,open=0) {
    const p=[x,y+h*.18,x+w*.19,y,x+w*.24,y+h*.15,x+w*.41,y,x+w*.48,y+h*.15,
      x+w*.72,y,x+w*.78,y+h*.15,x+w,y,x+w,y+h*.79,x+w*.75,y+h,x+w*.64,y+h*.84,
      x+w*.45,y+h,x+w*.36,y+h*.83,x,y+h];
    poly(p,open?black:'#111a2628','#040812bd',.18);
    groove([x+.26,y+h*.53,x+w-.24,y+h*.53]);
    if(open){
      for(let i=0;i<open;i++){
        const u=x+(i+.5)*w/open;
        tube(u-.27,y+h*.5,.54,.33*h,'#b3ac86');
        box(u-.13,y+h*.26,.23,.15*h,col);
      }
    } else {
      for(let i=0;i<3;i++) box(x+.35+.35*i,y+h*.28,.15,h*.26,col);
      bolts(x+.26,y+h*.74,x+w-.3,y+h*.74,9,.053);
    }
  }
  function slip(x,w,col) {
    line([x-w,-w,x,0,x-w,w],col,.17);
    panel(x-.27,-w*.34,w*.98,w*.68,'#455060',.15,.085);
    box(x-.12,-.16,w*.6,.32,black);
  }

  // ── Air support. Each station plan, wing outline and engine layout is unique.
  function warthog() {
    const c='#71806a';
    sides(s=>{
      plate([-2.8,1,5.35,1,5.2,15.55,4.88,16.45,4.14,16.95,-.75,16.95,-1.34,16,-2,10],c,.24,1,89);
      groove([4.32,2,4.18,15.81,3.8,16.7]);
      groove([-.48,2,.04,10,.09,16.6],.16);
      for(let i=0;i<6;i++){
        const v=3+i*2.28;
        groove([-1.34,v,4.27,v]); bolts([-.4,.17][i%2],v-.14,4.17,v-.14,9,.061);
        if(i<5) tube(-2.59+i*.22,v,2.46,.23,'#676f5e');
      }
      line([5.33,1.3,5.15,15.63,4.6,16.5,4,16.83],rim,.19);
      panel(-.72,16.15,4.9,.66,'#464e45');
      for(const y of [5.3,9,12.65]){
        panel(-1.55,y-.39,6.82,.78,'#343c34');
        store(2.25,y,7.6,.63);
      }
      if(s<0) star(2.02,14.61,.91);
      else stencil(1.95,14.67,'AF 81',.85);
      foil(.8,6.45,-8.3,-9.6,-12.98,-13.35,'#5d6b5a',3,1);
      fin(-14,5.65,6.15,1.2,c,'#d8d5b0');
      box(-12.42,5.8,.5,1.09,'#2c302a');
      soot(-7.95,3.65,4.5,1.3);
      nacelle(-8.8,3.65,6.12,1.85,'#75826e');
      line([-6.4,2.02,-6.4,5.26],'#753c25',.19);
    });
    body([-13.7,.14,-10,1.1,-6.7,1.77,-2,1.94,3,2.13,6,2.08,11.6,1.87,14.1,1.43,15.32,.68,15.57,0],2.03,c,1);
    tube(14.72,-.21,2.8,.42,'#404446'); tube(16.96,-.21,.56,.5,steel);
    for(let j=-1;j<2;j++) line([15.4,j*.22-.2,17.63,j*.22-.2],black,.1);
    vent(-4.8,-.83,3,1.66,7); slip(4.35,1.03,'#d6dcc4');
    glass(10.65,0,3.32,1.43,false,1);
    groove([12.65,-1.21,12.84,0,12.65,1.21],.19);
    stencil(.65,0,'FT • 81',1,'#f2efda',0);
  }
  function stratofortress() {
    const c='#838e95';
    sides(s=>{
      foil(1.1,24,9.3,-6.66,-1.05,-9.17,c,10);
      foil(.35,8.66,-11.61,-18.06,-17.92,-21.02,'#66737e',4);
      tube(-8.49,22.6,4,.4,'#545c64');
      line([-8.53,23.65,-6.71,23.65],'#d5dadf',.27);
      if(s<0) star(-4.57,17.93,1.21);
      else stencil(-4.75,18.42,'USAF',1.24);
      for(const y of [8.95,15.41]){
        const x=9.3-(y-1.1)*.696;
        soot(x-1.28,y,3.55,1.61);
        plate([x-3.65,y-.85,x+2.05,y-.65,x+2.38,y+.45,x-2.96,y+.87],'#525d65',.18);
        for(const d of [-1.04,1.04]) nacelle(x-.74,y+d,4.89,.97,'#899297');
        line([x+1.31,y,x+4.02,y],black,.14);
      }
      for(const y of [4.26,5.78]) {
        panel(-.47,y-.45,7.53,.9,'#5b625b');
        store(4.49,y,8.75,.68,3);
      }
      for(let i=0;i<4;i++) tube(-3.07-i*1.69,5.5+i*4.7,2.65,.16,'#616d79');
    });
    body([-21.84,.2,-17.46,1.01,-12.77,1.46,-9,1.96,-4,2.1,2,2.13,7.5,2.1,12,2.05,15.21,2.03,18.74,1.8,21.52,.8,22,0],2.1,'#9099a0');
    poly(mirror([19,1.76,20.92,1.11,21.75,.71,22.28,0]),roll(0,1.7,'#2a333e'),black);
    glass(16.73,0,1.75,1.73,false,4,true);
    fin(-21.8,-.17,12.37,1.5,'#6c7880','#c1c6bd');
    line([-19.01,-.44,-8.63,-.41],sun,.17);
    for(let j=0;j<4;j++) panel(-8.02+j*4.29,-1.34,3.73,2.68,'#778189',.26,.1);
    slip(12.96,1.14,'#ead9aa'); stencil(2.42,0,'S A C   052',1.16,'#243140',0);
    sides(()=>bolts(-8,1.57,14.6,1.57,32,.073));
  }
  function lancer() {
    const c='#535f70';
    sides(s=>{
      foil(.92,9.12,-11.69,-19.12,-19.43,-22.45,c,4);
      foil(4.06,19.79,5.02,-12.71,-7.23,-16.73,c,7);
      oval(.56,5.47,3.7,2.01,roll(5.47,2,steel),black,.22);
      oval(.56,5.47,2.87,1.61,'#44515f',rim,.1);
      plate([12.39,1.39,4.57,6.17,.19,6.78,-7.77,6.49,-14.38,2,1.14,1.12],c,.25,0,37);
      groove([8,3.51,2.33,5.41,-7.68,5.37]);
      for(let i=0;i<2;i++){
        const y=2.95+2.05*i;
        tube(-13.73,y,12.6,1.14,'#4e5963');
        nozzle(-15.68,y,3.11,1.03);
        vent(-10.81,y-.62,2.27,1.24,6);
      }
      inlet(.22,4.02,6.72,4.12,'#667382');
      foil(.91,3.74,16.48,14.25,14,13.49,'#74808b',2);
      bay(-4.61,.41,8.9,1.26,'#e4ca83');
      if(s<0) star(-9.87,14.82,1.12);
    });
    body([-22.9,.19,-17.65,1.1,-11,1.76,-6,2.64,2.31,2.77,8,2.29,12,1.85,16.37,1.55,19,1.25,22,.47,23.34,0],2.65,c);
    fin(-22.4,-.1,11.6,1.63,c,'#c3ccd7');
    sides(()=> bay(-8.5,.36,9.41,1.42,'#cbbb86'));
    slip(5.3,1.23,'#e7d5ae');
    glass(13.32,0,2.42,1.52,false,4,true);
    tube(5.72,2.57,4.36,.56,'#555e67'); eye(9.77,2.56,.41);
    groove([18.8,-1.18,19.28,0,18.8,1.18]);
  }

  // Angular panels run parallel to the chines. Badly aligned panel grids can
  // make a low-contrast flying wing look like one flat triangular sheet.
  function skin(half,col,n,bright=false,hot=false) {
    const p=mirror(half), x=half[0], u=half[2], span=half[3];
    plate(p,col,.29,0,Math.round(span*6));
    ink.save(); path(p); ink.clip();
    sides(s=>{
      const sweep=(x-u)/span;
      poly([x,0,u,span,u-10,span,2,2,-7,0],s<0?'#bbc9df18':'#11192430');
      for(let i=1;i<=n;i++){
        const y=span*i/(n+1), h=span/(n+1), a=x-sweep*y;
        poly([a,y,a-h*sweep,y+h,a-18-h*sweep,y+h,a-15,y],i%2?'#d2ddf00b':'#00061412');
        groove([a-.8,y,a-2.17,y,a-3,y+.55,a-6.9,y+.55,a-7.66,y,a-34,y],.08);
        if(i%2) bolts(a-1.25,y+.29,a-5.88,y+.29,9,.05);
        for(let j=0;j<3;j++){
          const b=a-1.21-j*4.6;
          groove([b,y,b-sweep*h*.63,y+h*.63,b-sweep*h*.63-.52,y+h*.66,b-sweep*h-.52,y+h],.079);
        }
      }
      for(let i=2;i<half.length-2;i+=2) {
        const a=half[i], b=half[i+1], A=half[i+2], B=half[i+3];
        poly([a,b,A,B,A+1.56,B,a+1.56,b],'#060c1a35');
        groove([a+1.57,b,A+1.57,B],.13);
        groove([a,b,a+2.45,b],.12);
        line([a+.12,b,A+.12,B],'#d4dcea66',.11);
      }
      line([x,0,u,span],hot?'#fa6228':bright?'#f8fbff':'#96a6b7',hot?1.02:.72);
      line([x-.39,0,u-.39,span],hot?'#ffe1a3':'#edf6ff',.13);
      groove([x-1,0,u-1,span]);
      for(let i=2;i<span*1.6;i++) {
        const y=i*.625, a=x-sweep*y;
        line([a,y,a-.74,y-.22],hot?'#1a0e0cb8':'#141d284d',.084);
      }
    });
    ink.restore();
  }
  function spirit() {
    // Five aft peaks define the Spirit's double-W trailing edge.
    skin([13.2,0,-3.4,25.12,-6.33,24.95,-4.81,21.97,-11.03,14.56,-6.64,10.88,
      -12.84,6.13,-8.98,3.08,-12.99,0],'#303843',7);
    sides(s=>{
      plate([9.06,.35,2,6.98,-5.96,9.66,-9.72,6.12,-6.21,3.38,-8.65,.61],
        s<0?'#3c4754':'#2a313e',.13,0,41);
      for(let i=0;i<2;i++) trench(-8.33-i*.63,4.41+i*1.99,4.19,1.81);
      inlet(4.24,4.65,7.9,3.81,'#56626f');
      line([3.63,3.15,4.55,3.02,3.94,6.16,1.54,6.99],steel,.21);
      bay(-6.28,.45,7.92,2.28,'#ff922e');
      groove([6.53,1.37,2.64,2.66,-.17,2.69]);
      if(s<0) star(-2.27,14.08,1.14); else stencil(-2.34,14,'AF  082',1.16,'#adbac6');
    });
    body([-10.76,.11,-2.71,.45,2.9,1.65,7.48,2.04,10.67,1.42,13.08,.1],2,'#36414d');
    glass(8.6,0,1.72,2.05,true,4,true); slip(3.05,1.06,'#aab2ba');
  }
  function raider() {
    skin([13.43,0,-4.1,24,-6.07,24,-3.18,17.48,-12.7,7.93,-6.74,0],'#aab6c0',6,true);
    sides(s=>{
      poly([12.4,0,6.6,5.18,-2.13,11.49,-9.81,7.82,-4.79,0],
        grad(0,0,0,11.5,'#eef4fbd4',s<0?'#bbc5d298':'#7c8fa25e','#adb9c000'));
      poly([4.36,2.22,1.82,6.8,-6.71,8.61,-3.95,3.11],roll(4.91,3.7,'#9aa8b4'));
      inlet(3.87,4.63,6.54,1.88,'#aebbc4');
      trench(-7.75,5.86,3.52,2.29,true);
      for(let i=0;i<2;i++) bay(-5.14,.58+i*1.36,6,1.16,'#91d8e7');
      line([7.01,4.2,4.51,6.06],ram,.54);
      line([6.87,4.3,4.78,5.83],blue,.17);
      for(let j=0;j<3;j++) line([-2.9+j*.4,12.02,-.18+j*.4,10.01],'#56677b80',.132);
      if(s===1) stencil(-1.64,14.1,'ED 021',1.08,'#354751');
      line([-3.07,20,-4.14,21.72],'#9cffff',.24);
    });
    glass(8.43,0,1.09,2.27,true,2,true);
    slip(2.76,.84,'#617183');
    groove([11.34,-1.11,10.32,0,11.34,1.11]);
  }
  function waverider() {
    const p=[22.36,0,2.82,7.54,-10.39,18.91,-14.42,19,-13.61,13.5,
      -20.84,8.14,-17.52,2.01,-21.86,0];
    skin(p,'#202937',6,false,true);
    sides(s=>{
      plate([21.4,.13,2.66,7.44,-10.47,18.89,-14.07,18.9,-10.6,11.57,-9.22,7.11,3.11,3.41],
        s<0?'#3f4e60':'#212937',.18,0,26);
      line([2.78,7.47,-10.37,18.91],'#e45124',.44);
      line([2.81,7.4,-10.29,18.89],'#ffcf7e',.135);
      for(let i=0;i<20;i++) {
        const x=2.7-i*.65, y=7.51+i*.57;
        line([x,y,x-.24,y-.28],shadowInk,.113);
      }
      plate([10.47,2.49,-1.87,7.01,-9.76,9.29,-19.73,7.88,-17.06,2.41,1.26,1.34],
        '#303c4b',.18,0,46);
      groove([9.74,2.68,-2.29,6.07,-11.49,7.69]);
      inlet(4.04,4.31,10.9,3.21,'#586579');
      trench(-18.74,5.08,8.66,4.54,true);
      for(let i=0;i<6;i++) line([-8.3-i*.45,3.26,-9.27-i*.45,6.71],steel,.16);
      bay(-12.4,.44,13.29,1.61,'#65e3fe');
      line([-13.21,11.53,-7.78,9.43],blue,.13);
      if(s>0) stencil(-10.72,12.94,'072',1.05,'#ccdeef');
      else star(-10.63,13.38,.88);
    });
    poly(mirror([-21.84,0,-3.41,.67,8.61,2.02,22.11,0]),roll(0,1.91,'#374358'),black);
    glass(9.31,0,2.97,1.03,true,0,true); eye(4.19,0,.56);
    line([21.97,0,14.1,0],'#ffeade',.16);
  }
  const bombers=[
    part(34,36,warthog,15,18,true),part(47,50,stratofortress,23.5,25,true),
    part(49,42,lancer,24.5,21,true),part(29,53,spirit,14.5,26.5,true),
    part(29,50,raider,14.5,25,true),part(47,41,waverider,23.5,20.5,true)
  ];


  // ── Fighter line and opponent jets
  function viper() {
    const c='#9ba9b5';
    sides(s=>{
      foil(1.23,10.45,4.27,-2.64,-5.25,-6.21,c,5);
      foil(1.27,5.89,-5.84,-10.5,-11.58,-13.28,'#7c8994',3);
      plate([8.54,1.4,1.83,3.92,-6.72,2.89,-11.39,2.4,-11.64,.82],
        '#687887',.17,0,21);
      store(-3.94,10.46,6.8,.34,1);
      store(-.17,7.36,6.32,.39,1);
      tube(-4.91,4.52,6.14,.77,'#7d8b98');
      oval(1.02,4.52,1.29,.74,roll(4.52,.75,'#9aaab4'),black);
      if(s<0) star(-2.77,8.86,.74);
      vent(-6.72,1.91,2.39,.6,6);
    });
    body([-10.84,1.64,-6.2,2.01,0,2.08,4.55,1.72,9.32,1.47,12.14,.77,14.46,0],2.02,'#8696a3');
    nozzle(-13.46,0,3.43,1.79);
    fin(-11.16,-.27,11.32,1.02,'#798793','#e2d58c');
    slip(1.75,.78,'#dcded7');
    glass(6.18,0,3.24,1.43,true);
    line([10.44,-1.12,10.75,0,10.44,1.12],shadowInk,.13);
    line([13.7,0,15,0],rim,.13);
  }
  function eagle() {
    sides(s=>{
      foil(2.21,11.99,5.39,-4.32,-5.48,-7.02,'#8796a3',5,3);
      foil(1.73,7.92,-6.96,-11.74,-12.46,-14.33,'#7c8b97',3,3);
      plate([6.13,1.31,3.41,4.3,-4.36,4.52,-12.36,4.31,-12.46,1.26],'#73848f',.22);
      for(const y of [5.88,7.63,10.33]) store(3.07-y*.53,y,6.53,.42,1);
      if(s===1) star(-3.48,9,.8);
      tube(-10.73,2.12,12.94,1.74,'#858e93');
      nozzle(-13.41,2.1,3.76,1.58);
      inlet(5.24,3.24,5.96,2.33,'#8798a7');
      vent(-3.87,2.45,2.63,1.11,7);
      fin(-12.82,3.21,8.6,1.79,'#6d808e','#254768');
      line([-9.22,4.23,-6.26,3.69],'#e9ce71',.2);
    });
    body([-11.81,.29,-5.96,1.21,-1,2.03,4.62,1.94,9.22,1.81,11.89,1,15.26,0],2.03,'#82939f');
    panel(-5.1,-.86,5.87,1.72,'#778996');
    glass(6.75,0,3.99,1.44,false,1);
    groove([8.67,-1.27,9,0,8.67,1.27],.17);
    stencil(-2.4,0,'EX',.91,'#e6f0ff',0);
  }
  function stealthJet(lead) {
    const c=lead?'#727f8c':'#525e6b';
    sides(s=>{
      if(lead) {
        foil(2.47,12.86,6.47,-4.71,-9.69,-7.47,c,4);
        plate([-5.37,3.04,-8.93,9.14,-13.61,9.03,-14.39,6.16,-12.1,2.16],'#596776',.23);
        groove([-7.14,5.85,-10.46,8.19,-13.64,7.83]);
        groove([-12.84,5.15,-11.69,8.97]);
        bolts(-10.03,7.59,-12.66,7.33,5,.072);
      } else {
        foil(2.13,10.11,5.07,-3.34,-7.89,-5.34,c,4);
        plate([-5.63,2.71,-10.29,6.55,-13.64,5.41,-13.36,4.23,-10.6,1.02],c,.21);
        groove([-9.83,4.71,-10.58,5.72,-12.12,5.17,-12.76,3.41]);
        line([-13.25,5.41,-10.29,6.39],'#b2bbc1',.15);
      }
      plate([12.04,.75,5.45,3.61,-1.52,5,-9.56,4.3,-12.11,2.73,-8.35,.55],
        c,.23,0,26);
      inlet(5.71,2.71,5.39,1.99,c);
      if(!lead) oval(4.81,2.09,1.36,.57,roll(2.09,.57,'#77828a'),black);
      line([1.27,3.56,-.19,4.31,-1.22,3.57,-2.47,4.32,-4.39,3.44,-5.39,4.23],'#adb8be',.13);
      groove([-8.43,3.36,-6.45,2.69,-1.56,2.69,.19,1.91]);
      fin(-11.13,3.26,8.21,2.51,c,lead?blue:'#cad1d5');
      if(lead){
        nozzle(-13.06,1.78,3.76,1.48,true);
        line([-4.11,11.28,-5.66,11.28],blue,.2);
      }
      if(s<0) star(-3.93,lead?8.66:7.42,.84);
    });
    body([-10.56,lead?.63:1.84,-4.71,2.48,1.46,2.26,5.44,2.11,9.74,1.63,14.91,0],2.49,c);
    if(!lead) {
      nozzle(-13.69,0,4.21,2.12);
      for(let i=-3;i<=3;i++) poly([-13.23,i*.51-.31,-14.16,i*.51,-13.23,i*.51+.31],steel,black,.093);
      eye(10.38,0,.53);
    } else {
      panel(-8.84,-.72,8.63,1.44,'#273746');
      for(let i=0;i<5;i++) box(-8.33+i*1.49,-.14,1.16,.28,blue);
      tube(-3.46,-1.33,2.27,.18,steel); tube(-3.46,1.33,2.27,.18,steel);
    }
    slip(1,.97,rim);
    glass(6.55,0,3.29,1.41,true,0,true);
    groove([10.91,-1.25,11.61,0,10.91,1.25]);
  }
  function sixth() {
    skin([15.32,0,4.79,6.36,-5.59,13.36,-8.51,12.58,-6.64,8.58,
      -13.92,5.57,-11.53,1.29,-13.45,0],'#344353',5,true);
    sides(()=>{
      plate([8.28,1.04,-.91,5.87,-7.15,6.53,-11.69,4.98,-10.66,.78],
        '#455563',.18,0,22);
      inlet(3.16,3.23,6.71,2.51,'#697984');
      trench(-11.82,3.36,6.42,3.07,true);
      line([-.32,8.97,-4.97,12.02],blue,.18);
      line([-8.37,6.33,-3.18,6.33],rim,.16);
    });
    body([-12.33,.15,-6.56,.87,1.31,1.87,7.61,1.79,14.89,0],1.86,ram);
    glass(7.19,0,2.86,1.34,true,0,true);
    dome(.99,0,1.36,'#56677a'); eye(1.41,0,.79);
    line([-8.11,0,-1.91,0],blue,.16);
  }
  function loyalWingman() {
    sides(()=>{
      foil(1.37,10.74,3.71,-3.58,-6.29,-6.56,'#687c8d',4);
      plate([-4.18,1.03,-9.77,6.36,-13.41,6.03,-11.23,1.22],'#485866',.19);
      fin(-12.66,2.53,6.78,2.86,'#728496',blue);
      line([-4.16,9.89,-6.04,9.89],blue,.27);
    });
    body([-11.04,1.71,-5.43,2.4,3.16,2.72,8.56,1.88,14.2,0],2.63,'#586a7a');
    nozzle(-12.38,0,3.81,1.7,true,blue);
    inlet(5.84,0,7.71,3.14,'#879aaa');
    vent(-7.93,-1.01,5.88,2.02,9);
    eye(9.13,0,1.02); line([6.94,-1.42,8.01,0,6.94,1.42],blue,.26);
  }
  const fighters=[part(31,24,viper),part(33,26,eagle),part(32,23,()=>stealthJet(false)),
    part(33,28,()=>stealthJet(true)),part(33,29,sixth)];
  const wingman=part(31,24,loyalWingman);

  function hostileJet(strike) {
    const c=strike?'#737a6d':'#758799';
    sides(s=>{
      foil(2.73,strike?15.81:13.89,strike?5.6:8.41,strike?-4.88:-8.49,
        strike?-10.03:-9.81,strike?-10.71:-11.38,c,6,3);
      foil(2.21,strike?9.38:8.6,-9.98,-16.97,-17.19,-21.59,c,3,3);
      if(!strike) foil(1.73,6.99,12.39,7.14,6.11,4.33,'#53616c',2);
      plate([12.06,1.73,2.03,5.73,-8.94,5.74,-17.83,4.82,-14.72,1.44],c,.24,3,45);
      tube(-16.12,2.74,16.48,2.1,'#70797f');
      nozzle(-19.86,2.65,4.86,1.89);
      inlet(5.72,3.51,8.51,3.56,c);
      fin(-19.73,4.11,12.15,2.31,c,'#d72823');
      vent(-6.83,2.67,3.56,1.36,7);
      poly(strike?[-4.73,14.55,-5.01,15.81,-10.55,15.81,-10.55,14.55]:
        [-6.62,12.59,-8.45,13.89,-11.36,13.89,-11.1,12.59],'#b62525');
      star(strike?-5.24:-5.74,10.95,1.52,true);
      if(strike) {
        store(-3.65,6.93,8.33,1.14); store(-3.33,9.01,8.51,.87,3);
      } else {
        store(-8.81,13.99,9.17,.51,1); store(-1.06,7.43,7.82,.51,1);
      }
      if(s<0) line([-11.12,5.08,-14.52,5.68],red,.22);
    });
    body([-18.12,.39,-11.4,1.24,-4.43,2.66,5.16,3.09,11.62,2.74,16.39,1.68,22.38,0],
      3.03,c,3);
    glass(9.52,0,5.36,2.15,strike,strike?1:0);
    panel(-9.49,-1.26,7.66,2.52,'#454d4b');
    stencil(-5.6,0,strike?'38':'74',1.58,'#ecd8c3',0);
    line([-1.03,-2.72,.22,0,-1.03,2.72],'#ad211d',.99);
    line([18.36,-1.03,18.83,0,18.36,1.03],shadowInk,.23);
    tube(19,strike?0:-.91,3.69,.37,'#343a3d');
  }
  function hostileBomber(open){
    sides(s=>{
      foil(3.31,45.75,12.07,-11.78,-10.93,-20.18,'#73736d',10,3);
      foil(1.59,16.43,-28.16,-36.66,-39.59,-42.27,'#6b6c67',4,3);
      line([-11.39,44.23,-19.74,44.23],'#ad201f',2.4);
      star(-10.29,34,3.1,true);
      for(const y of [10.12,22.44]){
        const x=11.3-y*.55;
        nacelle(x-12,y,15.93,3.39,'#666966');
        nozzle(x-15,y,4.9,2.91);
        line([x,y-3.15,x,y+3.15],'#b92920',.91);
      }
      if(s<0) stencil(-7.7,28.75,'106',2.29);
    });
    body([-42.41,.49,-29.14,3.43,-14.35,5.2,1.31,5.75,16.39,5.37,28.19,4.98,37.23,3.92,45.14,0],5.73,'#837d71',3);
    fin(-42.19,-.54,23.73,3.22,'#596065','#c93024');
    glass(31.38,0,4.36,4.11,true,4,true);
    line([21.13,-5.06,24.35,0,21.13,5.06],'#ac2824',1.76);
    sides(()=>{
      bay(-14,.15,28,4.13,'#ff8d33',open?12:0);
      if(open) { tube(-14,4.61,27.91,.46,steel); line([-12,4.4,12,4.4],red,.19); }
    });
  }


  // ── Gunships. Local flash anchors match GS_MZ in the game.
  const sideGuns = {m:[-7.7,-6.1],l:[6.3,-1.6],c:[-5.65,-6.4],h:[2.5,-7.7],g:[-2,-18.6]};
  const ports = [sideGuns,{...sideGuns,h:[-2.8,-9.9]},sideGuns,sideGuns,
    {m:[-1.5,-9.6],l:[12.8,0],c:[-5,-16.5],h:[-8.5,-22.5],g:[-6,-24]}];
  function director(x,y,r) {
    oval(x,y,r*1.15,r*1.15,black,steel,.19);
    for(let i=0;i<12;i++) at(x,y,i*TAU/12,()=>box(r*.79,-.13,r*.31,.26,i%3?steel:blue));
    dome(x,y,r*.89,'#748796');
    eye(x+r*.11,y,r*.55);
  }
  function battery(t) {
    for(const name of ['m','c','h']){
      const [x,y]=ports[t][name],r=name==='h'?.66:name==='c'?.41:.31;
      at(x,y,Math.PI/2,()=>{
        const l=t===4?3:-y-2.91;
        panel(l-1,-1.3*r,1.91,2.6*r,'#303a43');
        tube(0,0,l,r,'#687178'); tube(0,0,.69,1.21*r,'#363d44');
        box(.72,-r,.16,r*2,steel);
      });
    }
  }
  function hercules(t,enemy=false) {
    const c=enemy?'#737779':['#737e79','#414b59','#5c6976','#657581'][t];
    sides(s=>{
      foil(2.97,32,8.86,3.71,-3.76,-4.55,c,9,enemy?3:0);
      foil(1.13,12.74,-13.97,-18.79,-21.94,-24.53,c,4);
      for(let i=0;i<6;i++) tube(-5.21,6.1+i*4.42,2.8,.22,'#586168');
      for(const y of [13,24]){
        soot(1.74,y,5.67,1.64);
        tube(.93,y,9.44,1.82,c);
        groove([3.32,y-1.69,3.32,y+1.69]);
        tube(8.73,y,1.96,1.61,steel);
        oval(10.68,y,.61,1.61,black,steel,.11);
        tube(10.25,y,2.11,.72,'#7a8587');
        oval(12.5,y,.76,.57,roll(y,.57,rim));
        vent(4.28,y-.87,2.51,1.74,6);
      }
      if(t===1||t===3) for(const y of [8.31,18.61]){
        panel(-3.23,y-.91,9.31,1.82,'#272e35');
        if(t===1) for(const v of [-.65,.65]) store(1.35,y+v,9.6,.51,1);
        else store(1.31,y,12.54,1.09,2);
      }
      if(t===2) for(const y of [6.28,16.31,26.44]){
        vent(-2.29,y,y>26?4.73:6.6,3.73,11,'#65879b');
        line([-2.18,y+.53,2.14,y+.53],blue,.13);
      }
      line([-4.45,31.08,3.74,31.08],enemy?'#d02220':'#bbc8c955',enemy?1.63:.46);
      if(t!==2 && (s<0 || enemy)) star(.13,27.95,1.57,enemy);
      else if(t!==2) stencil(.14,28,'USAF',1.56);
    });
    body([-24.42,.46,-20,1.58,-15.16,2.62,-10.21,4.46,-5.5,4.55,1.61,4.62,7.8,4.59,
      14,4.38,18.91,4.11,21.28,3.3,23.18,1.73,23.55,0],4.55,c,enemy?3:0);
    fin(-25.66,-.23,14.46,1.46,c,enemy?red:'#c9d1cb');
    glass(18.16,0,2.39,3.73,false,4,true);
    sides(()=>{
      for(let i=0;i<5;i++) oval(6.21+i*1.79,3.51,.43,.34,'#132333',steel,.09);
      bolts(-9.17,3.96,13.87,3.96,21,.09);
      panel(11.53,.61,2.46,1.69,c);
      groove([-8.53,3.23,5.51,3.23]);
    });
    if(enemy) {
      for(let i=0;i<2;i++) line([-7.34+i*2.39,-4.42,-5.51+i*2.39,0,-7.34+i*2.39,4.42],'#ab201c',1.06);
      director(7,0,2.77); eye(7.42,0,1.48,red);
      at(2.35,-8.82,Math.PI/2,()=>tube(0,0,5.27,.74));
      star(-.84,0,2.61,true);
      return;
    }
    battery(t);
    if(t===0) {
      panel(-8.66,-2.94,14.75,5.88,'#56635f',.56);
      for(let j=0;j<5;j++) groove([-7.65+j*2.91,-2.86,-7.65+j*2.91,2.86]);
      for(const y of [-2.22,2.22]) {
        bolts(-7.86,y,5.03,y,18);
        for(const x of [-6.31,-.77,2.22]) panel(x,y-.49,1.54,.98,'#687877');
      }
      vent(7.09,-1.81,4.02,3.62,8);
      stencil(-1.91,0,'A F   130',1.81,'#d2ddd9',0);
      eye(14.5,-2.74,.84);
    } else if(t===1) {
      panel(-12.52,-2.69,6.79,5.38,'#232932');
      for(let i=0;i<10;i++) eye(-11.64+(i%5)*1.26,i<5?-1.18:1.18,.53,'#efb357');
      vent(-4,-1.81,6.18,3.62,9);
      stencil(6.35,0,'30',2.8);
    } else if(t===2) {
      vent(-10.85,-2.41,11.95,4.82,18,'#748b94');
      sides(()=>line([-10.8,2.81,2.84,2.81,4.21,1.42],blue,.24));
      director(6.3,-1.6,3.14);
    } else {
      panel(-11,-3.34,19.6,6.68,black,.41);
      for(let i=0;i<24;i++){
        const x=-9.68+i%8*2.42, y=((i/8|0)-1)*2.11;
        dome(x,y,.97,'#bbbcb2'); oval(x,y,.46,.46,'#c18e4e',rim);
      }
      sides(()=>tube(-10.62,3.44,18.75,.26,steel));
    }
  }
  function arsenalWing() {
    skin([24.51,0,-9.31,39.82,-14.63,39.82,-10.64,28.13,-21.72,17.93,-16.44,12.71,
      -24.69,6.13,-19.62,0],'#303b4b',10,true);
    sides(s=>{
      plate([15.5,1.52,1.47,16.56,-11.37,20.23,-16.79,15.32,-13.16,8.82,-17.93,3.22],
        s<0?'#394557':'#28313d',.24,0,65);
      for(let j=0;j<2;j++) {
        inlet(9.73-5.17*j,7.28+5.2*j,13.41,5.23);
        trench(-21.4+6.01*j,6.21+6.12*j,8.14,5.36,true);
      }
      bay(-15.9,.43,21.81,2.76,blue);
      bay(-10.61,16.81,13.92,3.11,blue);
      bay(-10,21.03,11.76,3.08,blue);
      line([.42,26.74,-7.85,36.54],blue,.27);
      line([-9.36,26.2,-4.42,26.2],blue,.22);
      if(s>0) stencil(-5.67,28.96,'04',1.48,'#d1dee6');
    });
    body([-19.6,0,-8,1.01,7.3,2.76,16.73,2.74,24.28,.08],2.69,ram);
    glass(18.59,0,1.23,2.94,true,2,true);
    director(12.8,0,2.73);
    battery(4);
  }
  const ships = [0,1,2,3,4].map(t=>part(53,t===4?82:66,t===4?arsenalWing:()=>hercules(t),27,t===4?41:33,true));


  // ── Armoured vehicles. One reusable strip per phase and zoom for each
  // running gear type. Only the front wheel pair pivots.
  function treadStrip(q,wheel) {
    const len=wheel?3.82:21.6, h=wheel?.98:1.53, p=wheel?.637:1.35;
    panel(-len/2,-h,len,h*2,'#1e2427',.31,.15);
    ink.save();
    ink.beginPath(); ink.rect(-len/2,-h+.08,len,h*2-.16); ink.clip();
    for(let i=-len/2-p*q/8;i<len/2;i+=p) {
      if(wheel) {
        line([i,-h,i+.22,-.46,i-.04,0,i+.22,.46,i,h],'#595b57',.24);
        line([i+.12,-h,i+.36,-.46,i+.1,0,i+.34,.46,i+.12,h],black,.09);
      } else {
        box(i,-h,p-.14,h*2,roll(0,h,'#414749'));
        box(i+.14,-.8,p-.46,1.6,'#1c2328');
        for(const s of [-1,1]){
          box(i+.14,s*1.14-.17,p-.39,.34,'#817e71');
          oval(i+.29,s*1.11,.13,.13,black);
        }
        box(i,-h,.11,h*2,'#bcb79c');
      }
    }
    ink.restore();
  }
  const tracks=[],tires=[];
  for(let q=0;q<8;q++){
    tracks.push(part(22,3.5,()=>treadStrip(q,false)));
    tires.push(part(4.32,2.4,()=>treadStrip(q,true)));
  }
  function pack(x,y,w,h,col) {
    panel(x,y,w,h,col,.28,.13);
    for(const i of [.23,.73]) {
      box(x+i*w,y,.15,h,'#1d2019'); box(x+i*w+.15,y,.074,h,'#dfd1a1');
      box(x+i*w-.03,y+.4*h,.19,.22,steel);
    }
  }
  function hatch(x,y,r,col) {
    oval(x,y,r,r,'#262a21',black,.16);
    for(let i=0;i<10;i++) at(x,y,i*TAU/10,()=>box(.76*r,-.15*r,.18*r,.3*r,i<3||i>7?'#82b6c6':'#999b88'));
    oval(x,y,r*.73,r*.73,roll(y,r,col),'#0d1414',.12);
    groove([x-r*.37,y+.1,x-r*.24,y-.22,x+r*.19,y-.22,x+r*.31,y+.1],.11);
    box(x-r*.92,y-r*.31,.25,.62*r,steel);
  }
  function whip(x,y,len=4) {
    line([x,y,x-len,y+.75],black,.17);
    line([x,y-.04,x-len,y+.67],'#aeb1a6',.061);
    dome(x,y,.26,'#3a3e3b');
  }
  function bricks(x,y,w,h,n,col,slant=.3) {
    const p=w/n;
    for(let i=0;i<n;i++){
      const a=x+p*i;
      plate([a,y,a+p-.12,y,a+p+slant,y+h*.55,a+p+slant-.13,y+h,
        a+slant,y+h,a+slant+.11,y+h*.56],i%2?col:tone(col,-.08),.109,0,3);
      line([a+slant,y+h*.56,a+p+slant-.08,y+h*.56],shadowInk,.12);
      bolts(a+.24,y+.26,a+p-.29,y+.26,2,.073);
    }
  }
  function sight(x,y,r,cold=false) {
    panel(x-r,y-r*.8,2*r,1.6*r,'#30373b',.18);
    panel(x-r*.74,y-r*.59,r*1.11,r*1.18,'#66716b');
    box(x+r*.4,y-r*.49,r*.4,r*.98,cold?blue:'#77b5d9');
    line([x+r*.53,y-r*.41,x+r*.76,y+r*.14],sun,.095);
  }
  function secondary(x,y,a,l,col) {
    at(x,y,a,()=>{
      tube(.2,0,l,.21,'#444f50');
      tube(l-.35,0,.69,.27,'#24282a');
      panel(-.86,-.52,2.26,1.04,'#373c3b');
      vent(.76,-.33,1.09,.66,4);
      pack(-.67,.52,1.58,.91,col);
    });
  }
  function rack(x,y,w,h) {
    panel(x,y,w,h,'#373b32',.26,.15);
    for(let i=.27;i<h;i+=.66) line([x,y+i,x+w,y+i],black,.13);
    for(let i=.35;i<w;i+=.75) line([x+i,y,x+i,y+h],steel,.12);
  }
  function crew(x,y,col) {
    oval(x-.21,y,.82,1.19,'#31372b',black,.12);
    sidesOfSeat(-1); sidesOfSeat(1);
    function sidesOfSeat(s) {
      tube(x-.26,y+.88*s,1.38,.27,col);
      oval(x+1.04,y+.73*s,.24,.31,'#a4875a',black);
    }
    dome(x,y,.72,col);
    line([x+.26,y-.57,x+.51,y,x+.26,y+.57],black,.21);
    box(x+.48,y-.22,.16,.44,'#76a2ad');
  }
  function pod(x,y,w,h,col,n=2) {
    panel(x,y,w,h,'#222922');
    const r=(h-.16)/n/2;
    for(let i=0;i<n;i++){
      const v=y+.08+r*(2*i+1);
      tube(x+.1,v,w-.2,r*.9,col);
      tube(x+w-.54,v,.52,r*.95,'#41443e');
      box(x+w*.22,v-r,.17,2*r,black);
      box(x+w*.72,v-r,.16,2*r,'#c9b878');
    }
  }
  function ring(x,y,r) {
    dome(x,y,r,'#475666');
    oval(x,y,r*.76,r*.76,black,blue,.15);
    for(let i=0;i<6;i++) at(x,y,i*TAU/6,()=>line([.16*r,.24*r,.58*r,0],steel,.13));
    eye(x,y,r*.21);
  }
  function lamps(x,y,hostile) {
    panel(x-.51,y-.59,1.06,1.18,'#30383a');
    box(x+.08,y-.39,.31,.78,hostile?red:'#fceab2');
    bolts(x-.27,y-.36,x-.27,y+.36,2);
  }
  const tankPaint=['#748055','#867f5f','#8c906f','#657061','#5c6974','#333e4c',sand];
  const tankLength=[17.5,18.8,19,19.2,20,21,17];
  function tankHull(t) {
    const c=tankPaint[t], enemy=t===6, rail=t===4||t===5, late=rail||t===3;
    const w=t===0?5.53:6.22;
    plate(mirror([-10.61,4.04,-9.02,w,6.81,w,10.37,4.28,10.93,2.51]),c,.35,enemy?2:late?0:1,112);
    plate(mirror([4.08,5.11,7.64,4.67,10.7,2.88]),tone(c,.04),.23,enemy?2:0,35);
    sides(s=>{
      plate([-10.43,w-1.54,8.86,w-1.73,10.44,w-.11,9.68,w+.29,-10.22,w+.29],
        tone(c,-.21),.18);
      if(t===2||enemy) bricks(-9.76,w-1.31,18.34,1.87,11,c,.44);
      else {
        const count=t===0?5:late?8:7,p=18.63/count;
        for(let i=0;i<count;i++){
          const x=-9.47+i*p;
          panel(x,w-1.19,p-.12,1.51,i%2?c:tone(c,-.1),.22,.14);
          bolts(x+.23,w-.91,x+p-.36,w-.91,2);
          if(rail) line([x+.36,w-.33,x+p-.49,w-.33],i%3?blue:steel,.18);
        }
      }
      lamps(9.48,w-1.01,enemy);
      if(rail){
        for(let j=0;j<2;j++) {
          const v=.17+j*2.11;
          panel(-10.44,v,4.03,1.86,'#1b2630');
          vent(-10.32,v+.21,3.61,1.49,7);
          box(-10.21,v+.73,3.52,.34,blue);
        }
        line([-10.28,4.34,7.53,4.34,9.32,2.7],blue,.16);
      } else {
        vent(-10.28,.19,4.31,3.62,8,'#808373');
        box(-10.34,.21,3.81,3.61,grad(-10.28,0,-6.11,0,'#0b0b0acb','#181a1500'));
      }
      if(t===2){
        rack(-11.31,.19,1.41,5.04);
        if(s<0) pack(-10.52,2.29,2.31,1.83,c);
      }
      if(late) sight(7.57,3.73,.83,rail);
      if(enemy) {
        at(-11.93,2.69,-Math.PI/2,()=>{tube(-2.03,0,4.06,1.16,'#86694a'); for(const a of [-1.32,1.1]) box(a,-1.13,.21,2.26,black);});
        bricks(6.03,.16,3.43,2.21,2,c,-.23);
        bricks(5.43,2.46,3.46,1.78,2,c,-.44);
        box(-8.46,w-1.22,1.63,1.87,'#a7211c');
      } else {
        line([3.6,4.36,7.43,4.21,9.51,2.44],'#2d302c',.22);
        bolts(7.96,2.87,9.1,1.89,3,.11);
      }
    });
    if(!enemy) {
      if(!late) hatch(8.8,0,1.13,c);
      for(let i=-1;i<=1;i++) box(10.12,i*.69-.23,.38,.46,late?blue:'#96cfdf');
    }
    if(t===0) pack(-9.26,-3.93,2.53,2.46,'#75664b');
  }
  function bustle(c,t) {
    rack(-7.22,-3.47,3.02,6.94);
    pack(-6.94,-3.22,2.29,1.71,'#615842');
    pack(-6.83,-1.29,2.16,1.86,c);
    tube(-7.14,1.54,2.67,.78,'#938366');
    for(const u of [-6.56,-5.42]) box(u,.77,.16,1.53,'#302e23');
    pack(-6.86,2.37,2.51,1.15,'#626543');
    if(t===2) vent(-6.8,-1.21,1.97,1.46,4);
  }
  function tankTop(t) {
    const c=tankPaint[t], enemy=t===6;
    if(t<3||enemy){
      if(t===0) {
        rack(-6.48,-2.77,2.11,5.54);
        pack(-6.27,-2.39,1.57,2.56,'#827b51');
      } else if(!enemy) bustle(c,t);
      const shape=enemy?[-5.82,2.76,-3.71,4.47,.14,4.93,4.66,3.08,5.96,1.37]:
        !t?[-4.98,2.46,-2.63,3.74,.23,3.68,4.36,2.28,5.32,1.12]:
          [-5.16,3.76,-2.07,4.39,2.55,4.62,6.27,2.14,6.41,1.31];
      plate(mirror(shape),c,.31,enemy?2:1,62);
      sides(s=>{
        const w=t?4.32:3.6;
        plate([t?1.49:.08,w-.11,t?5.64:4.91,1.38,3.26,1.06,-3.91,w-.89],
          tone(c,s<0?.17:-.15),.15,0,12);
        if(enemy){
          at(-3.92,3.33,.16,()=>bricks(0,0,5.09,1.19,4,c));
          at(1.09,3.41,-.47,()=>bricks(0,0,4.31,1.57,3,c,-.14));
          panel(3.42,1.24,2.17,1.79,'#56392c'); eye(4.69,2.11,.69,red);
          line([-.27,.21,-1.54,3.9],'#ae191e',.74);
        } else {
          if(t===2){
            bricks(-4.66,3.16,6.83,1.51,5,'#818670');
            panel(-3.34,4.28,2.49,1.19,'#41483e');
            dome(-2.16,4.8,.71,'#595f57'); sight(2.19,3.75,.91);
          }
          for(let i=0;i<4;i++) at(2.85+i*.53,w-.63-i*.31,.71,()=>{
            tube(-.45,0,1.33,.26,'#454a42'); oval(.88,0,.14,.24,black,steel,.06);
          });
          whip(-4.07,w-.69,s>0?4.36:5.12);
        }
      });
      panel(3.87,-1.21,2.47,2.42,'#45493d');
      hatch(-1.68,-1.63,1.39,c); hatch(-1.94,1.62,1.19,c);
      if(t===2) {
        dome(.74,1.46,.91,'#444944'); eye(1.14,1.46,.48);
        sight(-1.83,-1.76,1.21);
      } else sight(1.62,1.54,.91);
      secondary(-1.41,-1.77,-.14,t===0?4.43:5.31,c);
      if(t===1) {
        secondary(-1.77,1.44,.29,3.31,c);
        pack(-4.67,-.8,1.52,1.71,'#695641');
        stencil(-.11,3.06,'A1',.94,'#f5edc3',0);
      }
      tube(4.34,-1.27,3.39,.19,'#242826');
      if(enemy) { pack(-5.91,-2.42,1.84,4.82,'#605038'); stencil(-4.97,0,'08',1.41); }
      return;
    }
    const rail=t>=4;
    plate(mirror(t===5?[-8.61,2.26,-5.22,4.57,2.62,4.23,6.85,1.53]:
      [-6.68,2.91,-3.96,4.68,1.03,4.59,5.58,2.74,6.65,1.36]),c,.31,0,47);
    sides(s=>{
      plate([-5.68,3.38,-3.41,4.51,1.31,4.29,6.37,1.49,2.51,1.55,-.44,2.67],
        tone(c,s<0?.1:-.1),.15);
      sight(3.91,2.42,.68,rail);
      if(t===3) {
        panel(-3.63,3.44,3.57,1.07,'#333b38'); dome(-1.91,3.89,.53,c);
        vent(-5.96,.27,2.31,2.48,6);
      } else if(t===4) {
        vent(-6.38,.17,2.94,2.78,7);
        pod(-3.41,2.41,6.31,1.5,steel,1);
        line([-3.07,3.17,2.27,3.17],blue,.26);
      } else {
        ring(-5.86,1.81,1.48);
        line([-4,3.76,.47,3.57,3.09,2.31],blue,.18);
        groove([-3.49,2.54,-1.09,2.54,3.22,1.14]);
      }
    });
    if(t===3) {
      panel(-3.8,-2.4,5.24,4.56,'#3a423f');
      secondary(-1.69,-.98,-.09,8.34,c); sight(-1.42,1,1.07);
      vent(1.01,.06,2.31,1.47,4);
    } else if(t===4) {
      vent(.98,-1.34,3.9,2.68,8);
      director(-1.01,0,1.84);
    } else {
      director(-1.7,-.98,1.09);
      tube(-2.44,1.24,4.31,.65,'#62717c'); eye(1.91,1.21,.54);
      line([1.31,-.33,5.51,-.33],blue,.17);
    }
  }
  function tankBar(t) {
    const l=tankLength[t], c=tankPaint[t];
    tube(3.19,0,4.93,1.29,tone(c,-.19));
    if(t===4||t===5){
      panel(6.29,-1.49,l-6.42,2.98,'#111a24');
      for(const s of [-1,1]) tube(6.55,s*1.13,l-6.52,.43,steel);
      line([6.81,0,l-.23,0],blue,.54);
      line([6.81,0,l-.23,0],'#ebffff',.15);
      for(let x=7.24;x<l-.5;x+=t===5?1.84:2.67){
        panel(x,-1.71,.79,3.42,'#526173',.16);
        if(t===5) box(x+.34,-1.59,.14,3.18,blue);
      }
      tube(l-.55,0,1.3,1.64,'#343f4d'); box(l+.52,-1.22,.29,2.44,blue);
    } else {
      tube(6.22,0,l-6.01,t===0?.62:.74,t===3?'#4c5357':tone(c,-.09));
      for(let x=7.43;x<l-1;x+=t===3?.54:1.89) {
        box(x,-.74,.19,1.48,black); box(x+.17,-.74,.11,1.48,steel);
      }
      tube(l*.57,0,2.31,.93,c);
      tube(l-1.4,0,2.28,.87,'#484e50');
      if(t===3) for(let i=0;i<4;i++) for(let j=-1;j<2;j++) oval(l-1.13+i*.43,j*.44,.13,.14,black);
      tube(l+.59,0,.4,.89,steel); oval(l+1,0,.17,.67,black);
    }
  }


  // ── Mechanized infantry
  const apcColor=['#667546','#737b5c','#978057','#657064','#616d60','#35424f'];
  function carrier(t,enemy=false) {
    const c=enemy?sand:apcColor[t], tracked=t>=2;
    if(t===4) {
      plate([-17.71,-3.51,-10.47,-4.47,-10.47,4.47,-17.71,3.51],'#535a51',.24);
      vent(-17.37,-3.06,6.66,6.12,11,'#656e68');
      for(const s of [-1,1]) line([-17.46,3.45*s,-11.21,3.75*s],'#e4b84d',.21);
      for(let i=0;i<3;i++) at(-16.4+i*1.61,i%2?1.44:-1.06,3.18+i*.22,()=>crew(0,0,'#70714e'),.96);
    }
    const half=tracked?[-11,4.53,-9.73,5.82,7.77,5.82,11.41,3.29]:
      [-11.08,4.02,-8.26,5.85,6.66,5.85,10.72,4.1,12.04,2.11];
    plate(mirror(half),c,.29,enemy?2:t<3?1:0,104);
    plate(mirror([5.42,4.94,9.86,3.49,11.48,2.66]),tone(c,.06),.21,0,32);
    if(t!==4) {
      panel(-11.21,-3.72,2.8,7.44,tone(c,-.21));
      groove([-10.94,0,-8.52,0]);
      for(const y of [-2.64,-.86,.86,2.64]) tube(-11.27,y,.57,.33,steel);
    } else panel(-11.11,-3.42,1.94,6.84,'#181f19');
    if(t===5) {
      for(let i=0;i<3;i++) ring(-7.21+i*3.63,0,1.74);
      for(const s of [-1,1]) line([-8.87,s*2.44,.79,s*2.44,3.18,s*3.52],blue,.17);
    } else {
      panel(-8.27,-3.39,5.43,6.78,tone(c,-.16));
      if(t===4) {
        for(let i=0;i<8;i++) dome(-7.25+i%2*1.81,-2.42+(i>>1)*1.6,.73,'#999781');
      } else {
        for(const y of [-1.68,1.68]) hatch(-6.38,y,1.41,c);
      }
    }
    sides(s=>{
      if(t===2) bricks(-10.41,4.28,18.66,1.93,10,c,.52);
      else if(t>=3) {
        for(let i=0;i<5;i++) {
          const x=-9.77+i*3.58;
          panel(x,4.16,3.42,1.81,tone(c,i%2?0:-.09),.33);
          bolts(x+.41,4.61,x+2.97,4.61,4);
          if(t===5) box(x+.52,5.19,2.14,.19,blue);
        }
        sight(8.19,4.09,.78,t===5);
        sight(-9.36,4.81,.77,t===5);
      } else {
        rack(-8.76,3.44,7.77,2.24);
        for(let i=0;i<3;i++) pack(-8.46+i*2.45,3.72,2.11,1.71,i===0?'#827356':c);
        tube(.28,5.12,6.32,.45,'#484f38'); whip(-8.06,3.81);
      }
      lamps(9.66,3.31,enemy);
      bolts(7.63,3.22,10.47,1.68,4);
      if(enemy) line([-9.08,5.63,-7.33,2.72,-4.26,2.72],'#bc2820',.76);
      if(s===-1) hatch(7.53,1.63,1.19,c);
      else vent(6.17,.36,2.71,2.23,6);
    });
    if(!tracked) panel(11.21,-3.33,.91,6.66,tone(c,-.24));
    if(enemy) line([-9.67,-4.63,-9.67,4.63],'#b81818',1.02);
  }
  function carrierTop(t,enemy=false) {
    const c=enemy?sand:apcColor[t];
    if(t===5) {
      director(0,0,1.87);
      panel(-.72,-4.16,1.44,8.32,'#425561',.34,.22);
      for(let i=0;i<8;i++) {
        box(-.47,-3.86+i*.99,.94,.82,'#192c39');
        box(.07,-3.75+i*.99,.26,.57,blue);
      }
    } else if(t===0) {
      hatch(0,0,2.29,c);
      panel(-1.84,-1.53,3.73,3.06,c);
      sight(-.27,-.85,.88); pack(-1.82,.59,2.01,1.23,'#635c43');
      tube(.42,0,2.23,.73,'#34393a');
    } else {
      plate(mirror(t===2?[-4.16,2.74,-2.06,3.98,1.14,3.89,4.14,1.71]:
        [-4.14,2.29,-2.44,3.63,1.46,3.29,4.69,1.43]),c,.27,enemy?2:0,36);
      if(t===2) { hatch(-1.31,.52,1.46,c); bricks(-2.83,2.73,4.51,1.52,3,c); }
      else {
        vent(-3.58,-1.18,2.78,2.36,5);
        panel(-1.01,-1.54,3.56,3.08,'#485249');
        tube(1.29,0,3.43,1,'#666b62');
      }
      if(t>=2) pod(-4.51,-4.86,6.24,2.47,'#727653');
      if(t===1){whip(-3.13,2.31); whip(-3.19,-2.31,3.35);}
      sight(1.04,1.91,.91);
      dome(-1.37,-1.27,.88,'#454945'); eye(-1.12,-1.27,.47,enemy?red:blue);
      if(enemy) box(-3.74,-2.17,.76,4.34,'#b32620');
    }
  }
  function smallBar(l,heavy,laser=false) {
    const r=heavy?.46:.29;
    tube(.32,0,l-.52,r,'#5e6769');
    tube(.21,0,l*.46,r*1.57,'#383e41');
    for(let i=0;i<5;i++) box(l*.29+i*.28,-1.55*r,.13,3.1*r,black);
    tube(l-1.37,0,1.39,r*1.23,'#414648');
    if(laser) {
      line([1.14,0,l,0],blue,.24);
      eye(l-.18,0,.53);
    } else {
      for(let i=0;i<3;i++) box(l-1.19+i*.32,-r*.74,.17,r*1.48,black);
      box(l-.31,-r,.12,r*2,steel);
    }
  }

  // ── Light chassis and service vehicles
  const truckPaint=['#687648','#787756','#7e8062','#686f59','#827852','#5d6869','#2f3947'];
  function cab(x,w,c,enemy) {
    panel(x,-w,5.71,w*2,c,.48,.21);
    glass(x+3.79,0,.93,w-.41,false,2,true);
    panel(x+.23,-w+.28,2.41,w*2-.56,tone(c,-.08),.21);
    for(let j=0;j<4;j++) groove([x+.51,-w+1.22+j*1.45,x+2.39,-w+1.22+j*1.45],.074);
    for(let i=-3;i<=3;i++) box(x+5.07,i*.68-.21,.54,.42,black);
    sides(()=>{
      lamps(x+5.23,w-.69,enemy);
      tube(x+2.78,w+.16,.96,.31,'#303432');
    });
  }
  function truck(t,enemy=false,bomb=false) {
    const c=enemy?sand:truckPaint[t], w=t===0?4.11:t===4?4.02:4.68;
    plate(mirror([-8.57,w-.54,-7.82,w,6.78,w,8.69,w-.95]),c,.26,enemy?2:0,58);
    panel(-8.11,-w+.36,8.16,w*2-.72,tone(c,-.44));
    for(let i=0;i<5;i++) groove([-7.61,(i-2)*1.35,-.46,(i-2)*1.35]);
    if(t===0){
      cab(.46,w,c,enemy);
      panel(5.22,-w+.14,3.32,w*2-.28,c,.47,.2);
      vent(5.67,-1.81,1.31,3.62,4);
      for(let i=0;i<7;i++) box(8.1,i*.77-2.52,.54,.46,black);
      if(bomb) {
        for(let i=0;i<6;i++) at(-6.58+(i%3)*2.31,i<3?-1.63:1.63,Math.PI/2,()=>{
          tube(-1.51,0,3.02,.98,'#81442c');
          for(const j of [-1.11,.89]) box(j,-.98,.19,1.96,steel);
        });
        line([-7.63,-3.41,-.9,3.41],black,.32); line([-7.63,3.41,-.9,-3.41],black,.32);
      } else {
        sides(()=>{for(let i=0;i<3;i++) pack(-7.92+i*2.63,2.42,2.49,1.24,'#99825e');});
        pack(-7.92,-2.27,1.24,4.61,'#796849');
      }
    } else if(t===4) {
      panel(-6.4,-3.56,10.76,7.12,'#252b29');
      sides(()=>{
        panel(.53,.71,2.69,2.13,'#5f5949');
        crew(1.71,1.81,'#828565');
        line([-6.92,3.61,-3.62,3.21,.83,3.21,4.26,3.46,6.84,2.36],black,.51);
        line([-6.92,3.51,-3.62,3.11,.83,3.11,4.26,3.36,6.84,2.26],steel,.18);
        pack(-7.74,.44,1.97,2.44,'#776743');
      });
      for(const x of [-5.61,.41,3.51]) at(x,0,Math.PI/2,()=>tube(-3.56,0,7.12,.19,'#595e57'));
      vent(4.61,-1.66,2.83,3.32,6);
    } else if(t>=5){
      plate(mirror([-.86,3.51,5.09,3.78,8.59,1.94]),c,.19,0,29);
      sides(()=>{
        vent(-7.83,2.27,7.66,1.87,t===6?13:8,'#76838f');
        if(t===6) line([-7.49,3.16,-.49,3.16,1.66,2.74],blue,.21);
        sight(5.74,2.39,.77,true);
        groove([.71,2.26,3.01,2.26,7.53,1.21]);
      });
      vent(-7.84,-1.77,3.54,3.54,6);
      director(5.52,0,.98);
      if(t===6) {tube(-7.81,-1.94,6.73,.23);sight(-7.12,-1.97,.73,true);}
    } else {
      panel(-6.24,-w+.36,10.57,2*w-.72,tone(c,.03),.56,.22);
      // Split roof skin, hatch gasket, hinges and reinforcement ribs.
      plate([-2.18,-3.61,2.54,-3.24,2.54,3.24,-2.18,3.61],tone(c,-.04),.11,t===3?3:0,31);
      for(const y of [-2.7,-1.88,1.88,2.7]) {
        groove([-.87,y,1.29,y,1.63,y*.89],.097);
        bolts(-1.16,y-.14,1.16,y-.14,4,.059);
      }
      if(t===1) {
        hatch(-3.46,0,2.23,c);
        pack(-6.21,2.22,2.34,1.27,'#725f46');
        pack(-6.21,-3.49,2.34,1.27,'#725f46');
      } else if(t===2) {
        vent(.04,-1.26,1.38,2.52,4,'#939c87');
        for(const y of [-3.42,3.42]) tube(-5.84,y,5.52,.19,'#56584d');
      } else {
        panel(-6.33,-3.03,2.11,6.06,'#434a40');
        vent(-6.13,-2.71,1.7,5.42,5,'#84897c');
        for(const y of [-3.51,2.69]) bricks(-5.33,y,6.61,.88,4,c,.18);
      }
      glass(3.32,0,1.09,w-.73,false,2,true);
      plate(mirror([4.2,w-.41,6.81,t===3?2.74:w-.63,8.53,2.66]),c,.23,0,26);
      vent(5.18,-1.52,t===3?2.41:1.54,3.04,6,'#737668');
      sides(()=>{
        tube(4.73,3.4,3.14,.42,c);
        panel(-5.66,3.68,8.91,.79,'#384440');
        box(-1.32,3.68,.49,.79,c);
        tube(2.74,4.83,.76,.36,black);
        pack(-8.36,.07,2.18,3.64,'#5c603d');
        if(t===2){tube(-8.16,3.74,2.31,.46,'#3f443f');whip(-7.6,3.71,2.37);}
      });
      panel(8.32,-3.31,.88,6.62,'#464b42');
      for(let j=-3;j<=3;j++) box(8.5,j*.81-.19,.51,.38,black);
      if(t===1) {
        for(const y of [-3.17,0,3.17]) tube(7.68,y,1.86,.21,'#463f34');
        at(9.51,0,Math.PI/2,()=>tube(-3.53,0,7.06,.16,steel));
      }
      if(t===3) sides(()=>{
        plate([4.54,3.61,7.33,3.21,8.44,2.42,8.19,1.68,4.51,2.43],c,.17);
        bolts(5.11,3.14,7.11,2.83,4);
      });
    }
    sides(()=>{
      lamps(8.03,w-.92,enemy);
      if(enemy) box(-8.26,w-.62,8.06,.65,'#af281d');
      if(t!==4) bolts(-5.73,w-.27,-.39,w-.27,6,.075);
    });
    if(enemy) line([5.79,-3.62,7.24,0,5.79,3.62],'#ad211b',.74);
  }
  function truckTop(t,enemy=false) {
    const c=enemy?sand:truckPaint[t];
    if(t<3) {
      if(t===2) {
        hatch(0,0,2.99,c);
        sides(()=>{panel(-1.83,1.83,3.44,.94,c);box(-1.31,2.16,1.87,.23,'#87b3c4');});
      }
      if(t) {
        panel(1.03,-2.13,1.17,4.26,c);
        for(const y of [-1.47,.84]) box(1.47,y,.42,.66,'#89bad3');
      }
      crew(-1.77,0,enemy?'#896743':'#6b7448');
      panel(-.74,-.72,2.3,1.44,'#303638');
      pack(-.47,.79,1.82,1.12,'#696447');
    } else if(t===4) {
      tube(-3.31,0,6.71,.94,'#5f673f');
      tube(-3.34,0,.86,1.13,'#373f33'); sight(1.01,-1.46,1);
      tube(2.94,0,.83,1.06,'#3b4334'); box(2.3,-.91,.2,1.82,'#ebc359');
    } else if(t===6) {
      panel(-2.16,-2.26,4.32,4.52,c,.72);
      director(0,0,2.24);
    } else {
      plate(mirror([-2.36,1.71,-.66,2.32,1.44,2.11,2.64,.85]),c,.18,0,13);
      sight(.28,-1.31,.94);
      vent(-1.91,-.41,2.43,1.01,4);
      if(t===5) pod(-2.57,1.24,5.27,2.06,'#5b6158');
      else pack(-1.51,.81,2.64,1.26,'#645c43');
    }
  }


  // ── Opposing support vehicles
  function launcherBed() {
    panel(-10.77,-4.46,21.61,8.92,'#795c40',.51,.24);
    rack(-10.29,-4.11,13.43,8.22);
    cab(4.96,4.73,sand,true);
    sides(()=>{
      pack(2.69,.28,2.01,3.72,'#68593c');
      box(-10.66,4.01,13.46,.52,'#cd3325');
      lamps(9.97,3.77,true);
    });
    line([5.84,-4.34,5.84,4.34],'#b22022',.83);
  }
  function rocketBank(sam) {
    panel(-9.79,-4.12,13.85,8.24,'#594f3b',.61,.21);
    if(sam) {
      for(let i=0;i<4;i++) {
        const v=-3.04+i*2.02;
        tube(-10.12,v,14.71,.93,'#898261');
        for(const x of [-9.93,-5.89,1.61,3.89]) tube(x,v,.46,1.01,'#3a3c36');
        box(2.81,v-.89,.42,1.78,'#c52e23');
      }
    } else {
      for(let i=0;i<10;i++) tube(-9.41,i*.78-3.51,12.81,.34,'#777256');
      for(const x of [-8.61,-4.73,.77,2.68]) panel(x,-4.17,.58,8.34,sand,.13);
      for(let i=0;i<10;i++) oval(-9.51,i*.78-3.51,.21,.34,black,steel,.07);
      line([1.58,-4.11,1.58,4.11],'#ad1d1d',.49);
    }
    eye(-3.2,4.21,.36,red);
  }
  function flakTop() {
    plate(mirror([-6.18,2.11,-3.21,4.74,1.66,4.28,4.86,1.88]),sand,.26,2,33);
    sides(()=>{
      pod(-4.77,2.39,8.81,2.19,'#787456');
      panel(-2.38,4.37,6.21,1.74,'#564e41');
      box(-1.56,4.49,.51,1.45,red);
      sight(2.24,1.36,.93);
    });
    director(-2.38,0,2.19); eye(-2.13,0,1.19,red);
    at(-5.93,0,Math.PI/2,()=>{panel(-3.56,-.81,7.12,1.62,'#665841');vent(-3.27,-.54,6.54,1.08,15);});
  }
  function airDefenseBar() {
    sides(()=>{
      tube(2.74,5.19,11.89,.43,'#757872');
      tube(3.41,5.19,4.71,.66,'#393b38');
      tube(13.71,5.19,1.02,.52,'#242727');
      for(let i=0;i<6;i++) box(4.11+i*.57,4.53,.17,1.32,steel);
    });
  }
  const apcLength=[10.4,13.6,11.6,13.8,13.8,0], truckLength=[9.3,9.3,8.8,10.9,8.6,10.9,8.6];
  const four=[-5.48,5.64], eight=[-8,-2.84,2.37,7.64], six=[-7.87,-3.18,7.49];
  function assembly(hull,top,len,pivot,axles,y,bar,options) {
    return {hull,top,len,pivot,axles,y,bar,...options};
  }
  function tank(t) {
    return assembly(part(26,15,()=>tankHull(t),14),part(20,12,()=>tankTop(t),11),
      tankLength[t]+1,0,null,t?6.31:5.81,part(22,4.41,()=>tankBar(t),-2),
      {tank:true,scale:t===0?.91:1,rail:t===4||t===5,drones:t===5?2:0,enemy:t===6});
  }
  function autoGun(len,heavy=false,laser=false) {
    return len?part(len+1,2.48,()=>smallBar(len,heavy,laser),.36):null;
  }
  function apc(t,enemy=false) {
    const len=enemy?(t===2?14.9:10.3):apcLength[t];
    return assembly(part(t===4?32:26,14,()=>carrier(t,enemy),t===4?19:13),
      part(14,11,()=>carrierTop(t,enemy),8),len,enemy?(t===2?.6:3):t===2?-1:t===5?4.07:0,
      t<2?eight:null,t<2?6.13:6.31,autoGun(len,t>=2),{apc:true,drones:t===5?3:0,enemy});
  }
  function lightTruck(t,enemy=false,bomb=false) {
    const jav=t===4&&!enemy;
    const len=bomb?0:enemy?10.4:jav?3.9:truckLength[t];
    return assembly(part(21,12,()=>truck(t,enemy,bomb),10.75),
      bomb?part(3,3,()=>eye(0,0,.85,red)):part(9,8,()=>truckTop(t,enemy)),
      len,bomb?1.5:enemy?-3.6:t>=3?-2:-3.5,four,t===0||t===4?4.61:5.09,
      jav?null:autoGun(len,t===3||t>=5,t===6),{truck:true,enemy,bomb,laser:t===6});
  }
  function launcher(sam) {
    return assembly(part(24,12,launcherBed),part(17,11,()=>rocketBank(sam),11),
      sam?4.6:0,sam?-3:0,six,4.89,null,{enemy:true,mlrs:!sam,sam});
  }
  const ground={
    tank:Array.from({length:6},(_,t)=>tank(t)),apc:apcLength.map((_,t)=>apc(t)),
    truck:truckLength.map((_,t)=>lightTruck(t))
  };
  const opposition={
    mbt:tank(6),ifv:apc(2,true),apc:apc(0,true),mlrs:launcher(false),
    spaag:assembly(part(26,14,()=>carrier(2,true)),part(14,14,flakTop,8),14.6,-1,null,6.26,
      part(15,13,airDefenseBar,1),{enemy:true,flak:true}),
    samtel:launcher(true),technical:lightTruck(0,true),vbied:lightTruck(0,true,true)
  };
  const drone=part(7,7,()=>{
    sides(()=>{
      plate([1.59,.46,-1.79,3.08,-2.62,2.96,-1.42,.59],'#687987',.14);
      tube(-1.62,1.69,2.41,.46,'#586371'); box(-1.71,1.41,.21,.56,blue);
    });
    body([-2.31,.33,0,1.07,2.72,.04],1.11,'#3e505e');eye(1.01,0,.48);
  });


  // ── Rotorcraft
  function rotorArt(n) {
    const g=stops(ink.createRadialGradient(0,0,0,0,0,16),['#090e160c','#151e2906','#a5c1d008','#9ab3c321']);
    oval(0,0,15.9,15.9,g,'#c0d6df42',.096);
    for(let i=0;i<n;i++) at(0,0,TAU*i/n,()=>{
      for(let j=11;j>0;j--) {
        ink.save(); ink.rotate(-j*.041);
        ink.globalAlpha=.095-j*.0067;
        poly([1,-.2,14.67,-.59,15.97,-.07,15.68,.56,1,.16],'#071118');
        box(14.67,-.33,1,.73,'#eff4ee');
        ink.restore();
      }
      ink.globalAlpha=.73;
      plate([.67,-.17,4,-.43,14.79,-.49,15.9,-.08,15.81,.49,2,.42,.67,.18],
        '#27313b',.128);
      line([3.33,-.38,14.67,-.43,15.83,-.04],'#a6b1b8',.13);
      box(14.77,-.34,.42,.71,'#ebcd79'); box(13.93,-.36,.12,.75,rim);
      tube(.45,0,1.97,.29,steel);
      oval(1.63,0,.29,.29,black,steel);
      ink.globalAlpha=1;
      ink.beginPath(); ink.arc(0,0,15.62,-.65,-.016); finish(null,'#d2e3ee61',.16);
    });
    dome(0,0,1.04,'#606b70');
    eye(0,0,.34,steel);
  }
  const rotors=[null,null,...[2,3,4,5].map(n=>part(33,33,()=>rotorArt(n)))];
  const longbow=part(6,6,()=>{
    oval(0,0,2.52,2.52,black,steel,.18);
    dome(0,0,2.23,'#687158'); oval(0,0,1.81,1.81,null,'#262d25',.12);
    bolts(-1.13,1.08,1.13,1.08,6,.08);
  });
  const hub=part(6,4,()=>{
    body([-2.68,.15,-1.36,1.14,.79,1.47,2.61,.17],1.45,'#51616c');
    line([-1.46,0,1.06,0],blue,.19);
  });
  const tiltPod=part(11,4.5,()=>{
    tube(-5.06,0,9.29,1.69,'#3d4d5c');
    vent(-4.61,-1.18,3.26,2.36,6);
    inlet(3.72,0,4.11,2.91);
    line([-3.9,-1.35,2.17,-1.35],blue,.13);
  });
  function rocketPod(x,y,r) {
    tube(x-5.41,y,5.41,r,'#747865');
    tube(x-.76,y,.74,r,'#424842');
    oval(x,y,r*.5,r,black,steel,.12);
    for(let i=0;i<19;i++){
      const a=i*2.4,l=Math.sqrt(i/19)*.82*r;
      oval(x+cos(a)*l*.47,y+sin(a)*l,.071*r,.114*r,'#898573');
    }
  }
  function tail(t,c) {
    if(t===4) {
      sides(()=>{
        plate([-7.39,.66,-13.99,7.63,-18.19,7.43,-15,1.53],c,.22);
        groove([-12.32,3.76,-15.76,7.44]);
        line([-13.81,7.25,-16.68,7.25],blue,.19);
      });
    } else if(t===3) {
      sides(()=>{
        foil(.26,5.76,-12.17,-16.79,-18.77,-19.84,c,3);
        fin(-20.09,5,5.61,1.27,c,blue);
      });
      tube(-21.43,0,7,.87,'#3b4a50');
    } else {
      foilTail(-17.73,t?4.79:3.29,c);
      fin(-20.96,-.5,5.17,1.46,c,t===5?red:'#e8d69e');
      tube(-20.39,0,3.99,.49,'#40473e');
    }
    body([-19.28,.49,-15,.77,-11,1.06,-7.86,1.32,-2.33,1.87],1.69,c);
    stencil(-11.74,.01,t===5?'24':'ARMY',1.12,t===5?'#ffd8ba':'#d7debc',0);
    if(t===5) box(-16.38,-.71,1.18,1.42,'#cb241e');
  }
  function foilTail(x,w,c) { sides(()=>foil(.21,w,x+1.51,x+.61,x-1.39,x-1.44,c,2)); }
  function heloBody(t) {
    const c=['#616e4a','#6f7556','#455846','#48555b','#344452','#746e51'][t];
    tail(t,c);
    if(t===0) {
      sides(()=>{
        tube(-4.51,3.08,11.14,.21,'#474d47');
        for(const x of [-2.49,3.71]) line([x,2.37,x+.64,3.18],steel,.31);
        panel(-2.31,2.66,2.76,3.29,c);
        rocketPod(2.23,5.17,1.06);
        secondary(-1.27,3.9,0,5.49,c);
      });
      body([-7.63,.56,-4,1.83,.26,3.22,3.73,3.13,6.63,2.18,7.96,.17],3.21,c,1);
      vent(-4.94,-1.11,2.41,2.22,6);
      glass(4.04,0,3.48,2.79,false,2);
      groove([4.41,-2.76,5.36,0,4.41,2.76],.19);
      return;
    }
    sides(s=>{
      if(t===4){
        foil(1.9,12.34,5.66,3.72,-1.11,-1.93,'#465665',5);
        line([4.26,4.67,3.54,10.83],blue,.15);
        bay(.31,5.29,2.74,4.57,blue);
        inlet(.44,2.73,7.89,2.18);
        return;
      }
      if(t===3) {
        plate([5.91,2.3,-2.39,7.73,-6.21,7.28,-8.11,2.65],c,.21,0,16);
        bay(-5.1,4.36,4.61,2.14,blue); inlet(.89,2.98,7.37,2.06);
        return;
      }
      foil(2.41,t===5?10.11:9.27,2.63,.51,-4.24,-3.73,c,4,t===5?1:0);
      if(t===5) {
        rocketPod(2.97,6.08,1.09); rocketPod(1.78,8.82,1.36);
        box(-3.37,9.74,3.96,.46,'#c23222');
      } else if(t===2) {
        for(let i=0;i<8;i++) store(-.98,4.86+.56*i,6.01,.219,1);
        tube(-3.27,9.49,5.73,.51,'#595e4a');
        eye(2.34,9.5,.31,s<0?red:blue);
      } else {
        rocketPod(2.21,7.92,1.21);
        for(let i=0;i<2;i++) store(-.47,5.04+i*.83,6.71,.34,1);
      }
      tube(-7.74,3.16,8.14,1.28,c);
      vent(-7.74,2.17,1.93,1.94,5,'#474742');
      fan(.38,3.16,1.21);
      panel(1.04,1.77,t===2?6.62:4.84,t===2?2.29:1.78,c,.42);
      bolts(1.63,3.14,5.31,3.14,7);
      if(t===2) vent(5.17,2.38,1.91,1.01,4);
    });
    body([-10.41,.53,-7.28,1.72,-2.63,2.81,1.93,2.94,6.13,2.46,9.43,1.56,10.76,.32],2.84,c,t===5?1:0);
    vent(-6.89,-1.14,3.83,2.28,7);
    if(t===4){
      inlet(-1.26,0,4.6,2.64);
      glass(7.48,0,.71,1.86,false,2,true);
      line([7.1,-1.63,7.87,0,7.1,1.63],blue,.21);
    } else if(t===3) {
      glass(5.87,0,3.73,1.91,true,1,true);
      line([-7.44,0,-2.76,0],blue,.17);
    } else {
      glass(3.79,0,2.41,2.16,t===5,0,t!==5);
      glass(7.79,0,1.96,1.66,t===5,0,t!==5);
      if(t===5) line([-4.47,-2.31,-3.23,0,-4.47,2.31],'#be3027',.71);
    }
    dome(9.99,-.62,.98,'#393e38'); eye(10.29,-.62,.56,t===5?red:blue);
  }
  const helis=Array.from({length:6},(_,t)=>part(34,t===4?28:22,()=>heloBody(t),22));
  const chinLength=[4,6.87,6.87,4.4,4.6,5.61];
  const chin=chinLength.map((l,t)=>part(10,3,()=>{
    smallBar(l,t!==0,t===4); dome(0,0,.83,'#3b4445');
  },1.5));
  const hostileAir={
    heavybomber:part(94,96,()=>hostileBomber(false),46,48,true),
    strikejet:part(49,35,()=>hostileJet(true)),efighter:part(49,32,()=>hostileJet(false)),
    gunheli:helis[5],airboss:part(53,66,()=>hercules(0,true),27,33,true)
  };
  const bayOpen=part(94,96,()=>hostileBomber(true),46,48,true);


  // ── Flight effects. Five immutable falloffs and two plume profiles, shared
  // by every engine. Only their placement, scale and intensity vary with time.
  const glowOrange='#ff7525',glowCyan='#22defd',glowRed='#ff1c12',glowWhite='#ffffff',glowBlue='#479aff';
  const glowGreen='#32ff98';
  function radial(col) {
    if(glows[col]) return glows[col];
    const img=canvas(64,64), g=img.getContext('2d');
    const a=g.createRadialGradient(32,32,0,32,32,32);
    a.addColorStop(0,'#ffffff'); a.addColorStop(.085,col);
    a.addColorStop(.31,col+'86'); a.addColorStop(.66,col+'27'); a.addColorStop(1,col+'00');
    g.fillStyle=a; g.fillRect(0,0,64,64);
    return glows[col]=img;
  }
  function plume(cold) {
    const col=cold?glowCyan:glowOrange;
    poly([.22,-.66,-2.11,-.59,-8.42,0,-2.11,.59,.22,.66],
      grad(0,0,-8,0,'#fff',col+'cd',col+'46',glowBlue+'00'));
    for(let i=0;i<4;i++){
      const x=-1.16-i*1.61,r=.54-i*.089;
      poly([x+1,0,x,-r,x-1.06,0,x,r],grad(x+1,0,x-1,0,col+'5e','#fffbf2cb',glowBlue+'52'));
    }
  }
  const plumes=[part(10,2,()=>plume(false),9),part(10,2,()=>plume(true),9)];
  const burst=part(8,5,()=>{
    for(let i=0;i<9;i++){
      const a=i*TAU/9, r=i===0?5.54:1.23+1.21*rnd();
      poly([.29,-.36,.87+r*cos(a),r*sin(a),.29,.36],'#ffdc8bce');
    }
    oval(1,0,1.71,.61,'#fff');
  },2);
  let preview=false;
  function light(x,y,r,col,power) {
    if(preview||budget<=0||!api.isAAA?.()||!V.chaosgl2?.submitLight||
        !Number.isFinite(x)||!Number.isFinite(y)||power<=.01) return;
    const cold=col===glowCyan||col===glowBlue;
    V.chaosgl2.submitLight(x,y,r,cold?.18:1,cold?.79:col===glowRed?.08:.43,cold?1:.13,power);
    --budget; ++lights;
  }
  function localLight(x,y,a,k,dx,dy,r,col,power) {
    light(x+k*(dx*cos(a)-dy*sin(a)),y+k*(dx*sin(a)+dy*cos(a)),r,col,power);
  }
  // Additive glow helper used inside a single caller-managed 'lighter' pass (0 save/restore churn).
  function glowAdd(c,col,x,y,w,h,alpha,baseA) {
    if(alpha<.015) return;
    c.globalAlpha=baseA*min(1,alpha);
    c.drawImage(radial(col),x-w,y-h,2*w,2*h);
  }
  function glow(c,col,x,y,w,h,alpha) {
    if(alpha<.015) return;
    const ga=c.globalAlpha, gco=c.globalCompositeOperation;
    c.globalCompositeOperation='lighter'; c.globalAlpha=ga*min(1,alpha);
    c.drawImage(radial(col),x-w,y-h,2*w,2*h);
    c.globalAlpha=ga; c.globalCompositeOperation=gco;
  }
  function glintAdd(c,x,y,time,r,baseA) {
    const f=sin(time*2.41+x*.72), a=.18+.56*(1-f*f)**8;
    glowAdd(c,glowWhite,x+f*r,y,1.72*r,.14*r,a,baseA);
    glowAdd(c,glowBlue,x+f*r,y,.76*r,.76*r,a*.42,baseA);
  }
  function navAdd(c,x,y,time,enemy,r,baseA) {
    const q=.36+.64*max(0,cos(time*5.73))**12;
    glowAdd(c,glowRed,x,-y,1.38*r,1.38*r,q,baseA);
    glowAdd(c,enemy?glowRed:glowGreen,x,y,1.38*r,1.38*r,q,baseA);
    glowAdd(c,glowWhite,x,-y,.36*r,.36*r,q,baseA);
    glowAdd(c,glowWhite,x,y,.36*r,.36*r,q,baseA);
  }
  function flameAdd(c,x,y,r,time,cold,thr,baseA) {
    const q=.92+.09*sin(time*47+y)+.05*sin(time*79+x);
    const w=r*q*(.43+.57*thr)*.76;
    glowAdd(c,cold?glowCyan:glowOrange,x-1.34*w,y,5.6*w,2.35*r,.78*thr,baseA);
    glowAdd(c,glowBlue,x,y,2.5*w,r*1.2,.54,baseA);
    c.save(); c.translate(x,y); c.scale(w,r*q);
    c.globalAlpha=baseA*.8;
    draw(c,sprite(plumes[cold?1:0],12)); c.restore();
  }
  function muzzleAdd(c,x,y,r,laser,alpha,baseA) {
    glowAdd(c,laser?glowCyan:glowOrange,x+r,y,4.4*r,3.2*r,alpha,baseA);
    c.save(); c.translate(x,y); c.scale(r,r);
    c.globalAlpha=baseA*alpha;
    if(!laser) draw(c,sprite(burst,12));
    else glowAdd(c,glowWhite,.84,0,2.1,.28,1,baseA*alpha);
    c.restore();
  }
  function rotor(c,n,x,y,r,a,px,sx=1,sy=1,alpha=1) {
    c.save(); c.translate(x,y); c.scale(sx*r/16,sy*r/16); c.rotate(a);
    c.globalAlpha*=alpha; draw(c,sprite(rotors[n],px*r/16)); c.restore();
  }
  function props(c,px,time) {
    for(let i=-2;i<=2;i++) if(i) {
      const y=i<0?(i===-2?-24:-13):i===2?24:13;
      rotor(c,4,12.41,y,4.67,time*42+y,px,.29);
    }
  }
  // Nose glass, wing-tip lights and exhaust ports in the same local frame as art.
  const bomberMarks=[[10.6,2.09,16.71], [16.8,-7.76,23.88], [13.1,-14.28,19.62],
    [8.67,-4.91,24.84],[8.69,-5.21,23.81],[9.24,-12.11,18.72]];
  function bomber(c,t,px,time,shadow) {
    const s=sprite(bombers[t],px);
    if(shadow) { shade(c,s,0,0,.43); return; }
    if(preview) shade(c,s,-1.27,1.08,.54);
    draw(c,s);
    const ga=c.globalAlpha, gco=c.globalCompositeOperation;
    c.globalCompositeOperation='lighter';
    for(let i=-1;i<=1;i+=2) {
      const f=.44+.12*sin(time*43+i*4);
      if(t===0) glowAdd(c,glowOrange,-9.24,i*3.65,2.74,1.51,f,ga);
      if(t===1) for(let ei=0;ei<engines52.length;ei++){
        const y=engines52[ei];
        glowAdd(c,glowOrange,8-(y-1.1)*.696,i*y,2.23,.86,f*.69,ga);
      }
      if(t===2) for(let j=0;j<2;j++) flameAdd(c,-15.71,i*(2.95+2.05*j),.96,time,false,1,ga);
      if(t===3) for(let j=0;j<2;j++) glowAdd(c,glowOrange,-8.36-j*.63,i*(4.41+j*1.99),2.77,1.11,f*1.23,ga);
      if(t===4) glowAdd(c,glowCyan,-7.69,i*5.86,2.71,1.49,f,ga);
      if(t===5) flameAdd(c,-18.74,i*5.08,1.81,time,true,1,ga);
    }
    const m=bomberMarks[t];
    navAdd(c,m[1],m[2],time,false,1,ga); glintAdd(c,m[0],-.31,time,1.29,ga);
    c.globalAlpha=ga; c.globalCompositeOperation=gco;
  }
  const engines52=[7.91,9.99,14.37,16.45];
  const jetPorts=[[-13.46,0,1.59,-3.85,10.45],[-13.41,2.1,1.39,-5.61,11.89],
    [-13.81,0,1.86,-4.31,10.01],[-13.06,1.78,1.26,-5.81,12.73],[-11.83,3.36,1.36,-6.11,13.17]];
  function fighter(c,t,px,time,thr) {
    const p=jetPorts[t];
    const s=sprite(fighters[t],px);
    if(preview) shade(c,s,-1.09,.86,.56);
    draw(c,s);
    const ga=c.globalAlpha, gco=c.globalCompositeOperation;
    c.globalCompositeOperation='lighter';
    if(thr>0) {
      flameAdd(c,p[0],p[1],p[2],time,t===4,thr,ga);
      if(p[1]) flameAdd(c,p[0],-p[1],p[2],time,t===4,thr,ga);
    }
    navAdd(c,p[3],p[4],time,false,1,ga); glintAdd(c,6.71,-.36,time,1,ga);
    if(t===3) glowAdd(c,glowCyan,-3.9,0,5.41,.71,.42+.21*sin(time*8),ga);
    if(t===4) glowAdd(c,glowCyan,1.42,0,1.97,1.97,.52+.23*sin(time*7),ga);
    c.globalAlpha=ga; c.globalCompositeOperation=gco;
  }
  function companions(c,px,time) {
    const s=sprite(wingman,px*.49);
    for(let i=-1;i<=1;i+=2){
      c.save(); c.translate(-12.63,i*17.49); c.scale(.49,.49);
      shade(c,s,-1.31,1.31,.5); c.restore();
    }
    for(let i=-1;i<=1;i+=2){
      c.save(); c.translate(-12.63,i*17.49); c.scale(.49,.49);
      draw(c,s); c.restore();
    }
    const ga=c.globalAlpha, gco=c.globalCompositeOperation;
    c.globalCompositeOperation='lighter';
    for(let i=-1;i<=1;i+=2){
      c.save(); c.translate(-12.63,i*17.49); c.scale(.49,.49);
      flameAdd(c,-12.38,0,1.45,time,true,1,ga); c.restore();
    }
    c.globalAlpha=ga; c.globalCompositeOperation=gco;
  }
  function gunship(c,u,t,px,time,k,ang) {
    const s=sprite(ships[t],px), wing=t===4;
    if(preview) shade(c,s,-1.51,1.51,.53);
    else drop(c,s,44,52,ang,k,.32);
    draw(c,s);
    if(!wing) props(c,px,time);
    const ga=c.globalAlpha, gco=c.globalCompositeOperation;
    c.globalCompositeOperation='lighter';
    if(wing) {
      for(let d=-1;d<=1;d+=2){
        flameAdd(c,-21.4,6.21*d,1.76,time,true,1,ga);
        flameAdd(c,-15.39,12.33*d,1.68,time,true,1,ga);
      }
    }
    navAdd(c,wing?-11.66:0,wing?39.62:31.74,time,false,1.48,ga);
    glintAdd(c,18.31,-.43,time,1.81,ga); glintAdd(c,wing?-4:3.18,17.61,time*.81,1.3,ga);
    const m=ports[t], lens=m.l;
    if(t===2||wing||u.gk==='l'){
      const power=u.gk==='l'?1:.42+.19*sin(time*9);
      glowAdd(c,glowCyan,lens[0],lens[1],4.31,4.31,power,ga);
      localLight(u.x,u.y,ang,k,lens[0],lens[1],29,glowCyan,power*.58);
    }
    const age=time-(u.mfT??-9), size=u.mfS||0, life=.05+.05*size;
    const o=m[u.mfK];
    if(o && age>=0 && age<life) {
      const a=1-age/life;
      c.save(); c.translate(o[0],o[1]); c.rotate((u.mfA??ang-Math.PI/2)-ang);
      muzzleAdd(c,0,0,.57+size*.96,u.mfK==='l',a,ga); c.restore();
      localLight(u.x,u.y,ang,k,o[0],o[1],33,glowOrange,a*1.39);
    }
    if(u.gk==='g'||(u.mfK==='g'&&age<.37)) glowAdd(c,glowOrange,m.g[0],m.g[1],4.96,2.86,.77,ga);
    c.globalAlpha=ga; c.globalCompositeOperation=gco;
    localLight(u.x,u.y,ang,k,wing?-11.66:0,wing?-39.62:-31.74,19,glowRed,.17+.14*cos(time*5.73));
  }


  function helicopter(c,u,t,px,time,k,a,p) {
    const hostile=t===5, tilt=t===4, compound=t===3;
    const s=sprite(helis[t],px), spin=p?.rotorPhase??u.rot??p?.rotorAngle??time*26;
    const alt=clamp(u.alt??1), reach=.05+.95*alt;
    if(preview) shade(c,s,.66,1.07,.49);
    else if(!hostile) drop(c,s,20*reach,24*reach,a,k,.36);
    c.save();
    if(!preview && p) c.scale(p.scaleX||1,p.scaleY||1);
    draw(c,s,0,0,u.flash>0?.34:0);
    const pivot=tilt?9:compound?10.8:hostile?10.34:t===0?6.78:8.61;
    const aim=(u.gun??a)-a, hot=time-(u.fl??-9)<.06, len=chinLength[t];
    c.save(); c.translate(pivot,0); c.rotate(aim);
    draw(c,sprite(chin[t],px),-clamp(p?.barrelRecoil||0)*.53,0);
    c.restore();
    if(tilt) {
      const nacelle=sprite(tiltPod,px);
      for(let d=-1;d<=1;d+=2){
        c.save(); c.translate(1.48,d*12.13);
        c.rotate(d*(.09-.07*alt)); draw(c,nacelle,0,0,u.flash>0?.34:0);
        rotor(c,3,1.08,0,7.69,spin*d*1.3,px,1-.26*alt); c.restore();
      }
    } else {
      const r=t===0?12.21:hostile?16.45:16.94;
      if(compound) {
        rotor(c,5,-21.41,0,3.78,-spin*1.73,px,.32);
        rotor(c,4,0,0,r,-spin*.97,px,1,1,.68);
      } else rotor(c,t===0?2:4,-19.46,1.46,3.34,-spin*1.67,px,1,.39);
      rotor(c,hostile?5:4,0,0,r,spin,px);
      if(t===2||compound) draw(c,sprite(compound?hub:longbow,px));
    }
    // Coalesce all helicopter additive FX into a single 'lighter' pass (0 mid-sprite flushes).
    const y=tilt?13.57:compound?7.33:t===0?5.81:9.41,x=tilt?2.44:compound?-3.74:0;
    const ga=c.globalAlpha, gco=c.globalCompositeOperation;
    c.globalCompositeOperation='lighter';
    if(hot||tilt) {
      c.save(); c.translate(pivot,0); c.rotate(aim);
      if(hot) {
        muzzleAdd(c,len,0,1.04,tilt,1,ga);
        localLight(u.x,u.y,a,k,pivot+cos(aim)*len,sin(aim)*len,23,tilt?glowCyan:glowOrange,.86);
      } else glowAdd(c,glowCyan,len,0,1.53,1.53,.51,ga);
      c.restore();
    }
    navAdd(c,x,y,time,hostile,1,ga);
    glintAdd(c,t===0?4.12:7.33,-.61,time,1,ga);
    if(tilt) glowAdd(c,glowCyan,7.83,0,1.22,2.13,.41,ga);
    c.globalAlpha=ga; c.globalCompositeOperation=gco;
    c.restore();
    localLight(u.x,u.y,a,k,x,-y,14,glowRed,.15+.12*cos(time*5.73));
  }
  function enemyFlight(c,e,type,px,time,k,a,p,x,y) {
    const boss=type==='airboss', heavy=type==='heavybomber';
    const s=sprite(heavy&&e.bay>0?bayOpen:hostileAir[type],px);
    if(!preview&&p) c.scale(p.scaleX||1,p.scaleY||1);
    if(preview) shade(c,s,-1.43,1.38,.54);
    draw(c,s,0,0,e.flash>0?.35:0);
    if(boss) props(c,px,time);
    const hot=time-(e.fl??-9)<.06;
    const ga=c.globalAlpha, gco=c.globalCompositeOperation;
    c.globalCompositeOperation='lighter';
    if(boss) {
      if(hot){ c.save(); c.translate(2.35,-8.82); c.rotate(-Math.PI/2); muzzleAdd(c,0,0,1.16,false,1,ga); c.restore(); }
      glowAdd(c,glowRed,7.42,0,3.17,3.17,.53,ga);
      navAdd(c,0,31.61,time,true,1.6,ga);
    } else if(heavy) {
      for(let d=-1;d<=1;d+=2) {
        glowAdd(c,glowOrange,-9.26,d*10.12,5.39,2.41,.56+.14*sin(time*41),ga);
        glowAdd(c,glowOrange,-16.04,d*22.44,5.39,2.41,.53+.17*cos(time*47),ga);
      }
      if(e.bay>0) glowAdd(c,glowRed,0,0,15.78,5.31,.37+.18*sin(time*18),ga);
      navAdd(c,-15.51,45.47,time,true,1.93,ga);
    } else {
      const strike=type==='strikejet';
      if(hot) muzzleAdd(c,22.53,strike?0:-.91,1.14,false,1,ga);
      flameAdd(c,-19.91,2.65,1.56,time,false,1,ga); flameAdd(c,-19.91,-2.65,1.56,time,false,1,ga);
      navAdd(c,-8.41,strike?15.41:13.76,time,true,1.31,ga);
      localLight(x,y,a,k,-20,0,24,glowOrange,.43);
    }
    if(hot&&!heavy) localLight(x,y,a,k,boss?2.35:22.5,boss?-8.82:0,28,glowOrange,1.05);
    glintAdd(c,boss?18.11:heavy?31:9.51,-.76,time,heavy?2.68:1.49,ga);
    c.globalAlpha=ga; c.globalCompositeOperation=gco;
  }
  function runningGear(c,m,px,dist,steer) {
    const phase=(Math.floor(8*dist/(m.axles ? .637 : 1.35))&7);
    const s=sprite((m.axles?tires:tracks)[phase],px);
    for(let side=-1;side<=1;side+=2) {
      const y=side*m.y;
      if(!m.axles) { draw(c,s,0,y); continue; }
      for(let i=0;i<m.axles.length;i++) {
        const x=m.axles[i];
        if(i===m.axles.length-1&&abs(steer)>.005) {
          c.save(); c.translate(x,y); c.rotate(steer); draw(c,s); c.restore();
        } else draw(c,s,x,y);
      }
    }
  }
  // Pre-allocated scratch buffers for zero-alloc 3-pass batched escort drones.
  const _ex=new Float64Array(4), _ey=new Float64Array(4), _ea=new Float64Array(4);
  function escorts(c,count,orb,time,px) {
    const s=sprite(drone,px), radius=preview?15.33:count===2?13.08:13.64;
    const dk=count===2?.88:.71, yr=preview?11.04:radius;
    for(let i=0;i<count;i++) {
      const a=orb+i*TAU/count;
      _ex[i]=cos(a)*radius; _ey[i]=sin(a)*yr+.34*sin(time*3.31+i); _ea[i]=a+Math.PI/2;
    }
    // Pass 1: all escort shadows -> Pass 2: all escort hulls -> Pass 3: all cyan glows (3 batches total).
    for(let i=0;i<count;i++) {
      c.save(); c.translate(_ex[i],_ey[i]); c.rotate(_ea[i]); c.scale(dk,dk);
      shade(c,s,1.07,1.68,.36); c.restore();
    }
    for(let i=0;i<count;i++) {
      c.save(); c.translate(_ex[i],_ey[i]); c.rotate(_ea[i]); c.scale(dk,dk);
      draw(c,s); c.restore();
    }
    const ga=c.globalAlpha, gco=c.globalCompositeOperation;
    c.globalCompositeOperation='lighter';
    for(let i=0;i<count;i++) {
      c.save(); c.translate(_ex[i],_ey[i]); c.rotate(_ea[i]); c.scale(dk,dk);
      glowAdd(c,glowCyan,1.01,0,1.06,1.06,.69,ga); c.restore();
    }
    c.globalAlpha=ga; c.globalCompositeOperation=gco;
  }
  function vehicle(c,m,u,x,y,a,aim,k,px,time,pose,firing) {
    const hull=sprite(m.hull,px), top=sprite(m.top,px), bar=m.bar?sprite(m.bar,px):null;
    const hit=u.flash>0?clamp(u.flash/.08)*.34:0;
    let age=time-(u.fl??-9);
    if(m.tank&&u.boss&&!u.moving&&age>.6&&u.rate>0&&u.atk>u.rate-.6) age=u.rate-u.atk;
    const hot=firing||(age>=0&&age<(m.tank?.081:.061));
    const fallback=clamp(1-max(0,age)/(m.tank?.41:.19))**2;
    const recoil=clamp(max(pose?.barrelRecoil??pose?.recoil??0,fallback));
    const rock=clamp(pose?.chassisRock??pose?.pitch??0,-.4,.4);
    const steer=clamp(pose?.wheelSteer??pose?.steerAngle??0,-.47,.47);
    const dist=m.enemy?(u.odo??(u.wob||0)*1.8)/k:(u.tr||0)*(m.truck?8:6);
    drop(c,hull,1.07,1.49,a,1,.55);
    runningGear(c,m,px,dist,steer);
    c.save();
    c.translate(-.49*recoil-.57*rock,0); c.scale(1-.096*abs(rock),1);
    draw(c,hull,0,0,hit);
    const heading=m.drones===3?time*.91:aim;
    const rel=heading-a, kick=(m.tank?2.16:m.truck?.43:.77)*recoil;
    c.save(); c.translate(m.pivot,0); c.rotate(rel);
    // Batch turret + barrel shadows together, then barrel + turret PBR together, then all additive FX together.
    drop(c,top,.51,.74,heading,1,.57);
    if(bar) {
      c.save(); c.translate(-kick,0); drop(c,bar,.53,.72,heading,1,.46); c.restore();
      c.save(); c.translate(-kick,0); draw(c,bar,0,0,hit); c.restore();
    }
    draw(c,top,0,0,hit);
    const hasMlrs=m.mlrs&&age>=0&&age<.9;
    if(m.rail||m.laser||(m.tank&&m.enemy)||m.bomb||(hot&&m.len>0)||hasMlrs) {
      const ga=c.globalAlpha, gco=c.globalCompositeOperation;
      c.globalCompositeOperation='lighter';
      if(m.rail) glowAdd(c,glowCyan,m.len-kick-.31,0,2.13,1.11,.43+.22*sin(time*6.4),ga);
      if(m.rail||m.laser) {
        const xx=m.rail?-1.19:0;
        glowAdd(c,glowCyan,xx,0,2.76,2.76,.44+.21*cos(time*7.1),ga);
        light(x,y,22,glowCyan,.26);
        if(m.laser) glowAdd(c,glowCyan,m.len-.23,0,1.41,1.41,.45,ga);
      } else if(m.tank&&m.enemy) {
        for(let d=-1;d<=1;d+=2) glowAdd(c,glowRed,4.69,d*2.11,1.54,1.54,.66+.13*sin(time*5),ga);
      } else if(m.bomb) glowAdd(c,glowRed,0,0,3.51,3.51,.52+.44*sin(time*18),ga);
      if(hot&&m.len>0) {
        const z=m.len-kick;
        if(m.flak) { muzzleAdd(c,z,5.19,.88,false,1,ga); muzzleAdd(c,z,-5.19,.88,false,1,ga); }
        else muzzleAdd(c,z,0,m.tank?1.73:m.truck?.71:1.02,m.rail||m.laser,1,ga);
        localLight(x,y,a,k,m.pivot+z*cos(rel),z*sin(rel),m.tank?39:23,m.rail||m.laser?glowCyan:glowOrange,1.17);
      }
      if(hasMlrs) {
        const f=1-age/.9;
        glowAdd(c,glowOrange,-11.56,0,6.13,5.54,f,ga);
        glowAdd(c,glowWhite,-10.73,2.19*sin(time*38),4.61,1.29,f*f,ga);
        localLight(x,y,heading,k,-11.53,0,32,glowOrange,f);
      }
      c.globalAlpha=ga; c.globalCompositeOperation=gco;
    }
    c.restore(); c.restore();
    if(m.drones) escorts(c,m.drones,(u.orb??0)-a,time,px);
  }


  // ── Game adapters. Animation already projects full-altitude friendly
  // aircraft and temporarily supplies the interpolated unit angles.
  function local(c,x,y,a,k) {
    c.save(); c.translate(x,y); c.rotate(a); c.scale(k,k);
  }
  let groundPass=false, flights=null, flightPass=0;
  function drawPlaneCustom(info,c) {
    if(!active()) return false;
    const t=clamp(info.tier|0,0,5);
    // WREC retains the unspaced rgba string used by the fallback plane pass.
    // Its two calls per aircraft still arrive in shadow / paint order.
    const pass=flightPass++, pl=flights?.[pass>>1];
    const shadow=info.shadow||!!(pl&&!(pass&1));
    c.save(); c.scale(2.2,2.2);
    bomber(c,t,density()*2.2,now(),shadow);
    c.restore();
    if(pl&&!shadow&&(t===2||t===5)) {
      const p=V.anim?.getPlanePose?.(pl);
      if(p) localLight(p.x,p.y,p.heading,2.2,t===2?-16:-19,0,33,t===5?glowCyan:glowOrange,.63);
    }
    return true;
  }
  function drawJetCustom(info,c) {
    if(!active()) return false;
    const {j,x,y,ang=0,k=2.5}=info, t=clamp(info.tier|0,0,4), px=(info.px||density())*k;
    const pose=j&&V.anim?.getJetPose?.(j);
    if(info.shadow||info.low||(j&&!api.isHQ?.())) {
      const alt=clamp(info.alt??j?.alt??1);
      local(c,info.shadow?x:x+3+37*alt,info.shadow?y:y+4+41*alt,ang,k);
      shade(c,sprite(fighters[t],px),0,0,info.shadow?.4:.35-.05*alt);
      c.restore();
      if(info.shadow) return true;
    }
    const thr=info.low ? ((info.burn||info.thr>0) ? .45+.55*clamp(info.thr??1) : 0) : info.burn?1:0;
    local(c,x,y,ang,k);
    if(info.low&&pose) c.scale(pose.scaleX||1,pose.scaleY||1);
    fighter(c,t,px,now(),thr);
    c.restore();
    if(thr) localLight(x,y,ang,k,jetPorts[t][0],0,24,t===4?glowCyan:glowOrange,.51*thr);
    return true;
  }
  function drawGunshipCustom(u,c) {
    if(!active()) return false;
    const k=api.US?.gunship||2.2,a=u.ang||0;
    local(c,u.x,u.y,a,k);
    gunship(c,u,tier('gunship',4),density()*k,now(),k,a);
    c.restore(); return true;
  }
  function drawUnitCustom(u,flash,c) {
    if(!active()) return false;
    const key=u.k;
    if(key!=='tank'&&key!=='apc'&&key!=='truck'&&key!=='heli') return false;
    // drawUnitsHQ iterates *all* units, including the later above-fog pass.
    if(key==='heli'&&groundPass) return true;
    const p=V.anim?.getUnitPose?.(u), a=u.ang||0, base=api.US?.[key]||(key==='heli'?2:key==='apc'?2.2:2.6);
    if(key==='heli') {
      local(c,u.x,u.y,a,base);
      helicopter(c,u,tier(key,4),base*density(),now(),base,a,p);
    } else {
      const m=ground[key][tier(key,ground[key].length-1)], k=base*(m.scale||1);
      local(c,u.x,u.y,a,k);
      vehicle(c,m,u,u.x,u.y,a,(m.truck?u.gun:u.tur)??a,k,k*density(),now(),p,flash);
    }
    c.restore(); return true;
  }
  function drawEnemyAirCustom(e,x,y,c,k=1) {
    if(!active()||!Object.hasOwn(hostileAir,e.type)) return false;
    const angle=e.ang||0, p=V.anim?.getSkyPose?.(e),heli=e.type==='gunheli';
    const scale=k*(e.type==='airboss'?1.7:heli?1.21:1);
    local(c,x,y,angle,scale);
    if(heli) helicopter(c,e,5,density()*scale,now(),scale,angle,p);
    else enemyFlight(c,e,e.type,density()*scale,now(),scale,angle,p,x,y);
    c.restore(); return true;
  }
  function drawEnemyVehCustom(e,x,y,c) {
    if(!active()) return false;
    const type=e.boss?'mbt':e.vbied?'vbied':e.type;
    if(!Object.hasOwn(opposition,type)) return false;
    const m=opposition[type], k=(e.r||6)/6;
    const a=api.eHd?.(e,x,y)??e.hd??Math.atan2(-y,-x), p=V.anim?.getEnemyPose?.(e);
    const aim=m.tank?Math.atan2(-y,-x):m.flak||m.sam?e.aaA??a:
      type==='technical'?a+.14*sin(now()*1.7+(e.wob||0)):a;
    local(c,x,y,a,k);
    vehicle(c,m,e,x,y,a,aim,k,k*density(),now(),p,false);
    c.restore(); return true;
  }
  // Pre-warm active player vehicle/aircraft bakes on run start to prevent mid-battle bake hitches.
  function prewarm() {
    if(!active()) return;
    const L=api.L;
    const warmVeh=m=>{if(!m)return;sprite(m.hull,10);sprite(m.top,10);if(m.bar)sprite(m.bar,10);if(m.drones)sprite(drone,10);};
    radial(glowOrange); radial(glowCyan); radial(glowRed); radial(glowWhite); radial(glowBlue); radial(glowGreen);
    sprite(plumes[0],12); sprite(plumes[1],12); sprite(burst,12);
    for(let i=0;i<8;i++){sprite(tracks[i],10);sprite(tires[i],10);}
    if(!L||L('tank')) warmVeh(ground.tank[tier('tank',5)]);
    if(!L||L('apc')) warmVeh(ground.apc[tier('apc',5)]);
    if(!L||L('truck')) warmVeh(ground.truck[tier('truck',6)]);
    if(!L||L('heli')) {
      const ht=tier('heli',4); sprite(helis[ht],10); sprite(chin[ht],10);
      if(ht===4){sprite(tiltPod,10);sprite(rotors[3],10);}
      else{sprite(rotors[4],10);if(ht===2)sprite(longbow,10);if(ht===3){sprite(hub,10);sprite(rotors[5],10);}}
    }
    if(!L||L('air')) sprite(bombers[tier('air',5)],10);
    if(!L||L('fighter')) sprite(fighters[tier('fighter',4)],10);
    if(!L||L('gunship')) { const gt=tier('gunship',4); sprite(ships[gt],10); if(gt<4) sprite(rotors[4],10); }
  }
  V.on('startRun',prewarm,20);
  V.on('renderWorldAAA',()=>{budget=24; groundPass=false; return false;},-10);
  V.on('drawWorldStart',frame=>{if(!frame?.aaa) budget=24; groundPass=false;},-10);
  V.on('drawUnits',()=>{groundPass=true;return false;},10001);
  V.on('drawUnitsPost',()=>{groundPass=false;},-10);
  V.on('drawPlanes',list=>{flights=list;flightPass=0;return false;},-10);
  V.on('drawPlanesPost',()=>{flights=null;},-10);
  V.on('drawPlaneCustom',drawPlaneCustom,-10);
  V.on('drawJetCustom',drawJetCustom,-10);
  V.on('drawGunshipCustom',drawGunshipCustom,-10);
  V.on('drawUnitCustom',drawUnitCustom,-10);
  V.on('drawEnemyAirCustom',drawEnemyAirCustom,-10);
  V.on('drawEnemyVehCustom',drawEnemyVehCustom,-10);


  // ── Inspection gallery. It shares the painters, moving parts and FX with
  // the battle renderer and never needs to start a run or change a research tier.
  const catalog={
    bomber:['Air support  /  Bombers',
      ['A-10C Thunderbolt II','B-52H Stratofortress','B-1B Lancer','B-2A Spirit','B-21 Raider','SR-72 Waverider'],
      ['Mk 82 Bomb Run','CBU-97 Sensor-Fuzed Cluster','JDAM Precision Strike','Thermobaric BLU-118','SDB II Swarm','Hypersonic Strike (ARRW)']],
    fighter:['Fighter jets',
      ['F-16 Viper','F-15EX Eagle II','F-35A Lightning II','F-35 + CCA Wingmen','NGAD Sixth-Gen'],
      ['Single engine  /  Viper','Twin engines  /  Eagle II','Have Glass V  /  Multirole','Block 4 lead  /  Two loyal wingmen','Tailless interceptor  /  Directed energy']],
    tank:['Tank platoon',
      ['M10 Booker','M1A1 Abrams','M1A2 SEPv3 + Trophy','AbramsX (autoloader)','Rail-Gun MBT','Optionally-Crewed Rail MBT'],
      ['Light assault  /  105 mm','Heavy armor  /  120 mm','TUSK II  /  Active protection','Low profile  /  Remote 30 mm','Twin rails  /  Capacitor banks','Accelerator rings  /  Two escorts']],
    heli:['Attack helicopters',
      ['AH-6 Little Bird','AH-64E Apache','Apache with JAGM','Compound Attack Helo','Autonomous Tilt-Rotor Gunship'],
      ['Light scout  /  Bubble canopy','Tandem cockpit  /  Hellfire','Longbow radar  /  Quad racks','Raider X  /  Coaxial rotors','Dual proprotors  /  Chin laser']],
    apc:['APC squadron',
      ['Stryker Mk19','Stryker Dragoon 30mm','Bradley IFV (TOW)','XM30 Mechanized IFV 50mm','XM30 + Dismount Team','Drone-Carrier IFV'],
      ['8×8  /  Remote mount','8×8  /  MCT-30','Tracked  /  Twin launcher','Active protection  /  50 mm','Rear ramp  /  Fire team','Rotating array  /  Three silos']],
    truck:['Gun trucks',
      ['Pickup Gun Truck','Up-Armored HMMWV','HMMWV Mk19','JLTV 30mm RWS','ISV Fast Attack (Javelin)','Robotic Combat Vehicle','RCV with Laser Turret'],
      ['Open bed  /  M2','Armored cab  /  Gun shield','Protected turret  /  40 mm','Wedge hood  /  Remote mount','Tubular frame  /  Open seats','Uncrewed  /  Twin launcher','Power packs  /  Laser director']],
    gunship:['Gunships',
      ['AC-130J Ghostrider','AC-130J Block 30 (Griffin)','Laser Gunship','Arsenal Plane','Autonomous Arsenal Wing'],
      ['Hercules  /  Port battery','Griffin pylons  /  Ten launch tubes','Beam director  /  Wing radiators','Rapid Dragon  /  24 cells','Flying wing  /  Recessed exhausts']],
    enemy_air:['Opposing aircraft',
      ['Heavy bomber','Strike jet','Air-superiority fighter','Attack helicopter','Airborne gunship'],
      ['Swept wing  /  Open bay','Splinter camouflage  /  Twin jet','Canards  /  Wingtip rails','Five blades  /  Four pods','Four turboprops  /  Air boss']],
    enemy_veh:['Opposing armor',
      ['Main battle tank','Infantry fighting vehicle','Armored carrier','Rocket artillery','Self-propelled anti-aircraft','Mobile SAM launcher','Technical','VBIED'],
      ['Reactive armor  /  IR dazzlers','Tracked  /  Twin pod','8×8  /  Remote mount','6×6  /  Rocket bank','Twin mounts  /  Tracking radar','6×6  /  Quad launcher','Pickup  /  Open mount','Cargo bed  /  Warning beacon']]
  };
  const groups=Object.keys(catalog), skyTypes=Object.keys(hostileAir), vehTypes=Object.keys(opposition);
  const reviewUnit={x:0,y:0,ang:0,gun:-.19,fl:-9,orb:1.31,rot:0,tr:0,bay:1};
  let gallery=null;
  function exhibit(c,group,i,w,h,t,zoom) {
    const u=reviewUnit;
    u.rot=t*4.9+.26; u.orb=1.19+.24*sin(.7*t); u.gk=group==='gunship'&&i===2?'l':'';
    const space=(x,y)=>zoom*min(w/x,h/y);
    c.save();
    if(group==='tank'||group==='apc'||group==='truck'||group==='enemy_veh'){
      const m=group==='enemy_veh'?opposition[vehTypes[i]]:ground[group][i];
      const width=m.drones?41:m.tank?37:m.truck?23:i===4&&group==='apc'?35:31;
      const size=space(width,m.drones?29:m.tank?23:m.truck?16:21)*(m.scale||1);
      c.scale(size,size);
      const facing=m.drones?-.16:-.22;
      c.translate(m.tank?-4.83:m.truck?0:m.flak?-1.2:0,0);
      c.rotate(facing);
      vehicle(c,m,u,0,0,facing,m.mlrs||m.sam?facing:facing-.17,1,16,t,null,false);
    } else if(group==='heli'||(group==='enemy_air'&&i===3)) {
      const ht=group==='heli'?i:5, size=space(ht===4?43:ht===0?38:44,ht===4?44:ht===0?30:37);
      c.scale(size,size); c.translate(ht===0?4:ht===4?3:2.4,0); c.rotate(-.27);
      helicopter(c,u,ht,16,t,1,0,null);
    } else {
      const dim=group==='bomber'?bomberBox[i]:group==='fighter'?fighterBox[i]:
        group==='gunship'?(i===4?wingBox:shipBox):skyBox[i];
      const k=space(dim[0],dim[1]);
      c.scale(k,k); c.rotate(-Math.PI/2); c.translate(dim[2],0);
      if(group==='bomber') bomber(c,i,16,t,false);
      else if(group==='fighter') {
        if(i===3) companions(c,16,t);
        fighter(c,i,16,t,1);
      } else if(group==='gunship') gunship(c,u,i,16,t,1,0);
      else enemyFlight(c,u,skyTypes[i],16,t,1,0,null,0,0);
    }
    c.restore();
  }
  const bomberBox=[[38,35,-1.57],[52,48,0],[44,50,0],[55,30,0],[52,30,0],[42,53,2.21]];
  const fighterBox=[[25,40,3.4],[28,39,3],[26,42,4.1],[50,42,3.21],[30,38,2.7]];
  const wingBox=[86,62,2.3],shipBox=[70,54,1.02];
  const skyBox=[[99,94,-1.4],[38,57,2.33],[35,57,2.33],null,shipBox];
  function caption(c,s,x,y,size,col,width,mono=false) {
    c.fillStyle=col;
    c.font=(mono?'600 ':'bold ')+size+'px '+(mono?'Consolas, monospace':'"Segoe UI", Arial, sans-serif');
    c.textBaseline='middle'; c.fillText(s,x,y,width);
  }
  function blueprint(view) {
    const {base,W,H,ratio,header,cells,unit,group}=view;
    const c=base.getContext('2d'), theme=group.startsWith('enemy')?'#ff856f':'#70e6eb';
    const data=catalog[group], names=api.RLINES?.lines?.find(l=>l.id===(group==='bomber'?'air':group))?.t;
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
    caption(c,'0'+num+'  /  09',W-192*unit,mid,13*unit,'#a2bdce',85*unit,true);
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
    rule(W*(num-1)/9,header,W*num/9,header,theme,2.4*unit);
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
      const label=names?.[i]?.n||data[group==='bomber'?2:1][i];
      const title=group==='bomber'?data[1][i]:label;
      const sub=group==='bomber'?label:data[2][i];
      caption(c,(group.startsWith('enemy')?'E'+(i+1):'T'+i),tx+10*scale,ty,15*scale,theme,25*scale,true);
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
    cancelAnimationFrame(gallery.frame);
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
    if((e.clientY-rect.top)*H/rect.height>header) return;
    const d=(W-(e.clientX-rect.left)*W/rect.width)/unit;
    if(d<47) hideGallery(); else if(d<121) galleryStep(d<84?1:-1);
  }
  function renderGallery(group='bomber',opts={}) {
    if(!groups.includes(group)) throw new RangeError('Unknown Astra gallery group '+group);
    hideGallery();
    const W=max(280,opts.width||window.innerWidth||1280), H=max(300,opts.height||window.innerHeight||800);
    const ratio=min(4096/max(W,H),clamp(opts.dpr??max(2,window.devicePixelRatio||1),1,3));
    const unit=clamp(min(W/880,H/640),.64,1.21), header=70*unit;
    const el=canvas(W*ratio,H*ratio), n=catalog[group][1].length;
    el.id='v2ModelGallery';
    el.setAttribute('aria-label','Astra gallery. '+catalog[group][0]+'. Use arrow keys to browse and Escape to close.');
    el.style.cssText='position:fixed;inset:0;width:100vw;height:100vh;z-index:2147483647;display:block;pointer-events:auto;touch-action:none;background:#0b1621';
    const cols=clamp((opts.cols||opts.columns||(W/H<.97?2:Math.ceil(n/2)))|0,1,n);
    const rows=Math.ceil(n/cols), w=W/cols, h=(H-header)/rows;
    const scale=clamp(min(w/332,h/283),.55,1.19);
    const cells=[];
    for(let i=0;i<n;i++){
      const row=Math.floor(i/cols), count=min(cols,n-row*cols);
      const x=(i%cols+(cols-count)*.5)*w, y=header+row*h, artH=h-68*scale;
      cells.push({x,y,w,h,i,cx:x+w*.5,cy:y+artH*.5+9*scale,artH,scale});
    }
    const view=gallery={el,c:el.getContext('2d'),base:canvas(el.width,el.height),opts,
      W,H,header,ratio,group,cells,unit,zoom:clamp(opts.zoom??1,.4,1.1),frame:0};
    blueprint(view);
    const t0=performance.now(), time=opts.time??.83;
    view.c.imageSmoothingQuality='high';
    showGallery(view,time);
    (document.body||document.documentElement).appendChild(el);
    window.addEventListener('keydown',galleryKey,true);
    window.addEventListener('resize',galleryResize);
    el.addEventListener('click',galleryTap);
    if(opts.animate!==false) {
      let last=t0;
      function tick(t) {
        if(view!==gallery) return;
        if(!el.isConnected) {hideGallery();return;}
        if(t-last>=1000/30) {showGallery(view,time+(t-t0)*.001);last=t;}
        view.frame=requestAnimationFrame(tick);
      }
      view.frame=requestAnimationFrame(tick);
    }
    return el;
  }
  V.models={
    version:'2.0.0',enabled:true,groups,renderGallery,hideGallery,
    clearCache() {
      cache.clear();
      for(const key in glows) delete glows[key];
      hits=misses=draws=lights=0;
    },
    stats() {
      return {cachedSprites:cache.size,cacheHits:hits,cacheMisses:misses,draws,lightsSubmitted:lights,active:active()};
    }
  };
})(window.FORT_V2);

