/* The Fort v2 | Infantry, walkers and airborne / coastal reinforcements.
 * Art units follow the game's local +X heading. Only private bakes use paths,
 * text, gradients or clipping. The world pass also works on the GL recorder.
 */
(function (V) {
  'use strict';
  if (!V || V.infantry) return;
  const api = V.api, {sin, cos, min, max, abs, PI, hypot, atan2} = Math, TAU = 2*PI;
  const clamp = (v, lo=0, hi=1) => max(lo,min(hi,v));
  const active = () => V.infantry.enabled && (api.GFX?.tier ?? api.gfxTier?.() ?? (api.isHQ?.() ? 1 : 0)) >= 1;
  const now = () => api.G?.time || 0;
  const cache = new Map(), display = new Map();
  const lightLimit = 24, hordeLightLimit = 14;
  let preview = false, ink, seed, side, serial=0, budget=lightLimit, horde=false;
  let hits=0, misses=0, draws=0, lights=0;

  // Zero-allocation deferred additive batcher & shadow pre-pass for enemy/sky loops
  // so ChaosGL2 coalesces 100+ enemies into 3 unbroken batches (shadows -> bodies -> glows).
  const QCAP = 384, qImg = new Array(QCAP), qData = new Float32Array(QCAP * 8);
  let qLen = 0, deferPass = false, shadowBatched = false;
  let curX = 0, curY = 0, curA = 0, curCos = 1, curSin = 0, curK = 1;
  let subX = 0, subY = 0;

  function setFrame(x,y,a,k) {
    curX=x; curY=y; curA=a; curCos=cos(a); curSin=sin(a); curK=k; subX=0; subY=0;
  }
  function pushAdditive(img,lx,ly,dx,dy,dw,dh,ang,alpha) {
    if(qLen>=QCAP) return;
    const ux=lx+subX, uy=ly+subY;
    const wx=curX+curK*(ux*curCos-uy*curSin), wy=curY+curK*(ux*curSin+uy*curCos);
    const o=qLen*8;
    qImg[qLen++]=img;
    qData[o]=wx; qData[o+1]=wy; qData[o+2]=ang; qData[o+3]=dx*curK;
    qData[o+4]=dy*curK; qData[o+5]=dw*curK; qData[o+6]=dh*curK; qData[o+7]=alpha;
  }
  function flushGlows(c) {
    if(!qLen) return;
    c.save(); c.globalCompositeOperation='lighter';
    const baseA=c.globalAlpha;
    for(let i=0;i<qLen;++i) {
      const o=i*8, wx=qData[o], wy=qData[o+1], ang=qData[o+2];
      const dx=qData[o+3], dy=qData[o+4], dw=qData[o+5], dh=qData[o+6];
      c.globalAlpha=baseA*qData[o+7];
      if(ang===0) {
        c.drawImage(qImg[i],wx+dx,wy+dy,dw,dh);
      } else {
        c.save(); c.translate(wx,wy); c.rotate(ang);
        c.drawImage(qImg[i],dx,dy,dw,dh); c.restore();
      }
    }
    c.globalAlpha=baseA; c.restore();
    qLen=0;
  }

  function canvas(w,h) {
    const c=document.createElement('canvas');
    c.width=Math.ceil(w); c.height=Math.ceil(h);
    return c;
  }
  // The finite part table is built once. The descriptor itself is the key.
  // A zoom, stride, angle or timer only changes a draw matrix or opacity.
  function part(w,h,paint,ox=w/2,oy=h/2,large=false) {
    return {w,h,paint,ox,oy,cap:large?512:256,seed:++serial*7919+73};
  }
  function sprite(p,px=18) {
    const bank=preview?display:cache;
    let s=bank.get(p);
    if(s) { if(!preview) ++hits; return s; }
    if(!preview) ++misses;
    const {w,h,ox,oy}=p, cap=preview?512:p.cap, limit=(cap-4)/max(w,h);
    const scale = preview ? min(limit, max(6, px)) : min(limit, 12);
    const c=canvas(min(cap,Math.ceil(w*scale)+4),min(cap,Math.ceil(h*scale)+4));
    ink=c.getContext('2d');
    ink.setTransform(scale,0,0,scale,ox*scale+2,oy*scale+2);
    ink.lineJoin=ink.lineCap='round';
    seed=p.seed; side=1;
    try { p.paint(); } finally { ink=null; }
    s={c,b:scale,w:c.width/scale,h:c.height/scale,ox:ox+2/scale,oy:oy+2/scale,sd:null,wh:null};
    bank.set(p,s);
    return s;
  }
  function tint(s,shadow) {
    const k=shadow?2:1, pad=shadow?2:0;
    const c=canvas(s.c.width/k+2*pad,s.c.height/k+2*pad), b=c.getContext('2d');
    b.imageSmoothingQuality='high';
    b.drawImage(s.c,pad,pad,s.c.width/k,s.c.height/k);
    b.globalCompositeOperation='source-in';
    b.fillStyle=shadow?'#000':'#fff'; b.fillRect(0,0,c.width,c.height);
    // The recorder recognizes these two numeric fields as an unlit shadow.
    if(shadow) { c.k=k/s.b; c.u=pad*c.k; }
    return c;
  }
  function draw(c,s,x=0,y=0,flash=0) {
    if(!preview) ++draws;
    c.drawImage(s.c,x-s.ox,y-s.oy,s.w,s.h);
    if(flash>0) {
      const alpha=c.globalAlpha;
      c.globalAlpha=alpha*flash;
      c.drawImage(s.wh||(s.wh=tint(s,false)),x-s.ox,y-s.oy,s.w,s.h);
      c.globalAlpha=alpha;
    }
  }
  function shade(c,s,x,y,power) {
    const d=s.sd||(s.sd=tint(s,true)), alpha=c.globalAlpha;
    c.globalAlpha=alpha*power;
    c.drawImage(d,x-s.ox-d.u,y-s.oy-d.u,d.width*d.k,d.height*d.k);
    c.globalAlpha=alpha;
  }
  function drop(c,s,a,k,power=.46,height=1) {
    shade(c,s,(1.2*cos(a)+1.6*sin(a))*height/k,(1.6*cos(a)-1.2*sin(a))*height/k,power);
  }
  function local(c,x,y,a=0,k=1) {
    c.save(); c.translate(x,y); c.rotate(a);
    if(k!==1) c.scale(k,k);
  }
  function hit(e) { return e.flash>0?.63*clamp(e.flash/.08):0; }

  // Astra's bake-only paint shop. Mirrored edges keep the same key light.
  const black = '#090f16', steel = '#969fa7', rim = '#c4ccd4', blue = '#55eaff',
    gold = '#ffc554', crimson = '#b92027', green = '#4dff90', white = '#ffffff',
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
    ink.save(); ink.translate(.035,.09*side); line(p,'#eef7ff68',w); ink.restore();
    line(p,'#050a12b0',w);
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
  function camo(x,y,w,h,mode) {
    for(let i=0;i<14;i++){
      const u=x+rnd()*w, v=y+rnd()*h, r=w*(.06+rnd()*.18), t=h*(.11+rnd()*.22);
      const col = mode===1 ? (i%2?'#23291e97':'#795c4294') :
        mode===2 ? (i%2?'#653a2985':'#efcf915d') :
        mode===4 ? (i%3===0?'#342c2199':i%3===1?'#405335ac':'#dfc69094') :
        mode===5 ? (i%2?'#222d26a8':'#a1a37d59') : (i%2?'#202e418a':'#c0d4db55');
      poly([u-r,v,u-r*.42,v-t,u+r*.2,v-t*.8,u+r,v+t*.1,u+r*.2,v+t*.3,u-r*.22,v+t],col);
    }
  }
  // A bevel follows each edge's outward normal, including mirrored parts.
  function plate(p,col,depth=.22,pattern=0,grain=0) {
    let x=1e3,y=x,X=-x,Y=X,area=0;
    const l=p.length;
    for(let i=0;i<l;i+=2) {
      x=min(x,p[i]); y=min(y,p[i+1]); X=max(X,p[i]); Y=max(Y,p[i+1]);
      area+=p[i]*p[(i+3)%l]-p[i+1]*p[(i+2)%l];
    }
    poly(p,grad(x,side>0?y:Y,X,side>0?Y:y,tone(col,.22),col,tone(col,-.23)),black,depth*1.42);
    ink.save(); ink.clip();
    if(pattern) camo(x,y,X-x,Y-y,pattern);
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
      if(side<0) ink.scale(ang?-1:1,ang?1:-1);
      ink.font='bold 16px Consolas, monospace'; ink.textAlign='center'; ink.textBaseline='middle';
      ink.fillStyle=col; ink.fillText(text,0,0);
    },size/16);
  }
  function crest(x,y,r,col=gold) {
    const points=[];
    for(let i=0;i<10;i++){
      const a=TAU*i/10, d=i%2?r*.45:r;
      points.push(x+cos(a)*d,y+sin(a)*d);
    }
    poly(points,grad(x-r,y-r,x+r,y+r,'#fffee1',col,tone(col,-.23)),black,.14);
    for(let i=0;i<10;i+=2) line([x,y,points[i*2],points[i*2+1]],'#ffffff95',r*.09);
  }

  // Airframe components
  function mirror(p) {
    const q=p.slice();
    for(let i=p.length-2;i>=0;i-=2) if(p[i+1]) q.push(p[i],-p[i+1]);
    return q;
  }
  function body(stations,r,col,pattern=0) {
    const p=mirror(stations), x=stations[0], X=stations[stations.length-2];
    poly(p,roll(0,r,col),black,.26);
    ink.save(); ink.clip();
    if(pattern) camo(x,-r,X-x,r*2,pattern);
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

  // Shared lighting and photographic effects. All colored falloffs and flare
  // profiles are immutable, including the ones used by the animated rotors.
  const hot='#ff261c', cold='#22dbff', fire='#ff812c', glows=new Map(), rgbCache=new Map();
  function light(x,y,r,col,power) {
    if(preview||budget<=0||power<=.01||!V.chaosgl2?.submitLight||
       !(api.isAAA?.()??(api.GFX?.tier===2))||!Number.isFinite(x)||!Number.isFinite(y)) return;
    let rgb=rgbCache.get(col);
    if(rgb===undefined) { rgb=parseInt(col.slice(1),16); rgbCache.set(col,rgb); }
    V.chaosgl2.submitLight(x,y,r,(rgb>>16)/255,(rgb>>8&255)/255,(rgb&255)/255,power);
    --budget; ++lights;
  }
  function localLight(x,y,a,k,u,v,r,col,power) {
    light(x+k*(u*cos(a)-v*sin(a)),y+k*(u*sin(a)+v*cos(a)),r,col,power);
  }
  function falloff(col) {
    let img=glows.get(col);
    if(!img) {
      img=canvas(64,64);
      const g=img.getContext('2d'), grad=g.createRadialGradient(32,32,0,32,32,32);
      grad.addColorStop(0,white); grad.addColorStop(.08,col);
      grad.addColorStop(.28,col+'99'); grad.addColorStop(.61,col+'2c'); grad.addColorStop(1,col+'00');
      g.fillStyle=grad; g.fillRect(0,0,64,64);
      glows.set(col,img);
    }
    return img;
  }
  function glow(c,col,x,y,w,h,alpha,rot=0) {
    if(alpha<.015) return;
    const a=min(1,alpha);
    if(deferPass&&!preview) {
      pushAdditive(falloff(col),x,y,-w,-h,w*2,h*2,w===h&&rot===0?0:curA+rot,a*c.globalAlpha);
      return;
    }
    c.save(); c.globalCompositeOperation='lighter'; c.globalAlpha*=a;
    if(rot) { c.translate(x,y); c.rotate(rot); c.drawImage(falloff(col),-w,-h,w*2,h*2); }
    else c.drawImage(falloff(col),x-w,y-h,w*2,h*2);
    c.restore();
  }
  function glint(c,x,y,t,r=1) {
    if(horde&&!preview) return;
    const v=sin(2.12*t+.3*x), f=.11+.6*(1-v*v)**9;
    glow(c,white,x+v*r,y,1.8*r,.16*r,f);
    glow(c,'#a4dfff',x+v*r,y,.84*r,.84*r,f*.56);
  }
  const flares=[fire,cold,hot].map((col,j)=>part(9,6,()=>{
    if(!j) for(let i=0;i<10;i++){
      const a=TAU*i/10, r=i===0?5.3:1.3+rnd()*1.5;
      poly([.1,-.34,.72+r*cos(a),r*sin(a),.15,.36],i%2?'#ffcb49ec':'#ff9546d9');
    }
    else {
      poly([0,-.35,1.8,-.71,6.23,0,1.8,.71,0,.35],grad(0,0,6,0,white,col,col+'00'));
      if(j===1) for(let i=0;i<3;i++) oval(.45+i*.69,0,.26,1.28-.28*i,null,blue,.14);
      else line([0,0,6.4,0],'#ffebdc',.24);
    }
    poly([-.6,0,.9,-.55,4.64,0,.9,.55],white);
  },2.35));
  function muzzle(c,x,y,r,fx=0) {
    const col=fx===1?cold:fx===2?hot:fire;
    glow(c,col,x+r,y,4.6*r,3.3*r,.96);
    const fl=sprite(flares[fx]);
    if(deferPass&&!preview) {
      if(!preview) ++draws;
      pushAdditive(fl.c,x,y,-fl.ox*r,-fl.oy*r,fl.w*r,fl.h*r,curA,c.globalAlpha);
      return;
    }
    local(c,x,y,0,r); c.globalCompositeOperation='lighter';
    draw(c,fl); c.restore();
  }

  // Cloth, straps and hardware. Seams are drawn into the cloth before the
  // overlying webbing, so they stay continuous when a pouch covers an edge.
  function rod(x,y,X,Y,r,col) {
    at(x,y,atan2(Y-y,X-x),()=>tube(0,0,hypot(X-x,Y-y),r,col));
  }
  function arc(x,y,r,a,b,col,w) {
    ink.beginPath(); ink.arc(x,y,r,a,b); finish(null,col,w);
  }
  function stitches(x,y,X,Y,col='#efe0b19a',n=9) {
    for(let i=0;i<n;i++) {
      const a=i/n,b=(i+.47)/n;
      line([x+(X-x)*a,y+(Y-y)*a,x+(X-x)*b,y+(Y-y)*b],col,.067);
    }
  }
  function cross(x,y,r,col) {
    box(x-r,y-.33*r,2*r,.66*r,col); box(x-.33*r,y-r,.66*r,2*r,col);
  }
  function strap(x,y,X,Y,w,col,buckle=false) {
    const l=hypot(X-x,Y-y);
    at(x,y,atan2(Y-y,X-x),()=>{
      box(0,-w*.61,l,w*1.22,shadowInk); box(0,-w*.5,l,w,col);
      line([0,-w*.39,l,-w*.39],'#ffedc07d',.09);
      stitches(0,.29*w,l,.29*w,'#151916a5',Math.ceil(l*2));
      if(buckle) {
        panel(l*.55-.36,-w*.72,.72,w*1.44,steel,.12,.1);
        box(l*.55-.19,-w*.47,.39,.94*w,black);
        box(l*.55-.05,-w*.46,.11,.92*w,rim);
      }
    });
  }
  function pouch(x,y,w,h,col) {
    panel(x,y,w,h,col,.26,.14);
    panel(x+.05,y+.02,w*.53,h-.04,tone(col,.11),.17,.085);
    stitches(x+w*.43,y+.2,x+w*.43,y+h-.16,'#e1d6ac9e',4);
    oval(x+w*.54,y+h*.5,.14,.14,black);
    oval(x+w*.54,y+h*.5-.045,.088,.06,steel);
  }
  function shell(x,y,len,r,col) {
    tube(x,y,len*.74,r,col);
    poly([x+len*.7,y-r,x+len*.88,y-r*.8,x+len,y,x+len*.88,y+r*.8,x+len*.7,y+r],
      roll(y,r,gold),black,.07);
    tube(x,y,.16,r*1.05,'#b58645');
  }
  const boot=part(6.8,3.3,()=>{
    plate([-3,-.96,-1.7,-1.3,.25,-1.1,1.9,-1.25,2.86,-.7,3,.38,2.32,1.08,.55,1.29,-2.64,1.13],
      '#242423',.2,0,10);
    panel(.84,-1,1.89,2,'#55483a',.56,.15);
    for(let i=0;i<4;i++) {
      const x=-.97+i*.43;
      line([x,-.74,x+.2,.7],'#917d5b',.14);
      line([x+.27,-.7,x,.7],'#b09976',.09);
    }
    panel(-2.91,-1.13,1.87,2.28,'#504830',.42,.12);
    groove([-2.53,-.77,-2.5,.77]); wear(1,-.8,1.27,1.6,8);
  });
  function feet(c,phase,stride=0,scale=1,flash=0,stance=false) {
    const s=sprite(boot,29);
    for(let d=-1;d<=1;d+=2) {
      const x=stance?-1.06+d*(3.88+sin(phase)*stride):-2.23+d*(1.48+sin(phase)*stride);
      const y=d*(stance?4.67:3.94+stride*.09);
      local(c,x*scale,y*scale,d*.18,scale);
      shade(c,s,.31,.48,.5); draw(c,s,0,0,flash); c.restore();
    }
  }
  function arm(x,y,X,Y,r,col,pattern,exo=false,mid=x+(X-x)*.49,elbow=y+(Y-y)*.23+Math.sign(y)*.32) {
    const sleeve=(a,b,A,B,w)=>{
      const l=hypot(A-a,B-b);
      at(a,b,atan2(B-b,A-a),()=>{
        const p=[-.46,-w*.73,.31,-w,l*.51,-w*.96,l-.28,-w*.86,l+.41,-w*.51,
          l+.46,w*.48,l-.28,w*.8,l*.4,w,-.46,w*.73];
        poly(p,roll(0,w,col),black,.24);
        ink.save(); ink.clip();
        if(pattern) camo(0,-w,l,2*w,pattern);
        for(let i=0;i<3;i++) groove([l*.31+i*.36,-.94*w,l*.26+i*.36,-w*.3,l*.37+i*.4,.2*w],.09);
        wear(0,-w,l,w*2,6); ink.restore();
        if(exo) {
          tube(.08,-w*.63,l,.24,steel); tube(.11,-w*.63,.55*l,.31,ram);
          panel(.32,-.5*w,l*.68,w,'#303945',.22,.13);
        }
      });
    };
    sleeve(x,y,mid,elbow,r); sleeve(mid,elbow,X,Y,r*.86);
    at(mid,elbow,atan2(Y-y,X-x),()=>{
      const pad=exo?'#424b54':tone(col,-.35);
      panel(-.92,-.8,1.83,1.6,pad,.46,.15);
      panel(-.62,-.59,1.23,1.18,tone(pad,.1),.32,.09);
      if(exo) eye(0,0,.26,cold);
      else {
        groove([-.26,-.31,.17,-.31,.32,0,.17,.31,-.26,.31],.1);
        bolts(0,-.64,0,.64,2,.093);
      }
    },r*.92);
    at(X,Y,atan2(Y-elbow,X-mid),()=>{
      tube(-1.28,0,.68,r*.82,'#33332a');
      line([-.81,-.71*r,-.81,.71*r],exo?blue:'#a49168',.14);
    });
  }
  function hand(x,y,col,d) {
    at(x,y,-d*.27,()=>{
      oval(0,0,.91,.84,roll(0,.88,col),black,.18);
      for(let j=0;j<4;j++) tube(-.14+j*.245,.07,.24,.67-j*.046,col);
      panel(-.67,-.56,.72,1.09,tone(col,-.25),.17,.07);
      rod(-.3,d*.57,.43,d*.83,.23,col);
    });
  }
  function vest(col,w,h,pat,rig) {
    const p=mirror([-w,0,-w*.93,h*.52,-w*.53,h*.93,.86,h,w*.81,h*.65,w,0]);
    plate(p,col,.29,pat,19);
    panel(-2.68,-h*.81,5.05,h*1.62,rig,.75,.21);
    for(let i=-3;i<=3;i++){
      const v=i*h*.205;
      strap(-2.3,v,2,v,.52,tone(rig,.07));
      for(const x of [-1.74,-.57,.6,1.77]) groove([x,v-.28,x,v+.28]);
    }
    sides(()=>{
      strap(-3.53,2.58,1.98,h*.71,.64,tone(rig,-.35),true);
      pouch(-1.98,h*.56,1.75,1.36,tone(rig,.09));
      pouch(.21,h*.51,1.85,1.48,tone(rig,.19));
    });
  }

  // Soft patrol caps, fabric helmet covers and the two powered shells.
  function cap(col,officer=false) {
    const peak=officer?black:tone(col,-.21);
    plate([1.13,-2.19,2.79,-2.09,3.85,-1.38,4.09,-.51,4.06,.81,3.71,1.44,2.78,2.09,1.13,2.19],peak,.15);
    line([3.2,-1.77,3.6,-1.27,3.84,-.54,3.8,.77,3.49,1.33,3.09,1.78],officer?gold:'#e4e6c076',.14);
    oval(.28,0,3.03,2.94,roll(0,3,col),black,.24);
    ink.save(); ink.clip();
    for(let i=0;i<6;i++) {
      const a=TAU*i/6;
      groove([-.24,0,.14+3.26*cos(a),3.18*sin(a)]);
    }
    wear(-3,-3,6,6,18); ink.restore();
    if(officer) {
      arc(.28,0,2.78,-2.62,2.62,crimson,.52);
      arc(.28,0,2.51,-2.57,2.57,gold,.13);
      strap(1.81,-1.97,1.81,1.97,.71,'#a80f21');
      for(const y of [-1.92,1.92]) dome(1.81,y,.23,gold);
      crest(.89,0,1.24);
    } else {
      strap(2.07,-1.84,2.07,1.84,.34,peak);
      dome(-.24,0,.33,peak);
    }
  }
  function coveredHelm(col,pat,r=3.37,net=true) {
    oval(.28,.11,r+.16,r+.16,'#232820',black,.15);
    dome(.28,0,r,col);
    ink.save();
    ink.beginPath(); ink.arc(.28,0,r-.07,0,TAU); ink.clip();
    if(pat) camo(.28-r,-r,2*r,2*r,pat);
    if(net) for(let i=-4;i<=4;i++) {
      const x=i*1.12;
      for(const d of [-1,1]) {
        const p=[x-2*d,-r,x,-.24,x+d*2,r];
        line(p,'#11140788',.19);
        ink.save(); ink.translate(-.04,-.08); line(p,'#dbdba871',.08); ink.restore();
      }
    }
    arc(.28,0,r*.82,0,TAU,'#121b15bd',.32);
    arc(.28,0,r*.78,.9,4.83,'#f6ecc48c',.09);
    arc(.18,0,r*.9,3.24,5.19,'#f7facc6a',.23);
    wear(-r,-r,2*r,2*r,19); ink.restore();
  }
  function poweredHelm(advanced,apex) {
    const col=advanced?'#252b34':'#495561', detail=apex?gold:steel;
    plate(mirror([-2.98,0,-2.83,1.83,-1.38,3.26,1.41,3.23,3.28,1.82,3.63,0]),col,.24,3,14);
    sides(()=>{
      plate([-2.56,1.67,-.34,2.29,1.41,2.57,.66,3.34,-1.47,3.16],tone(col,.14),.13);
      tube(-1.48,2.77,1.82,.19,detail); bolts(-1.97,2.17,.74,2.61,3,.12);
      line([-.64,1.96,.96,1.95,1.71,1.24],cold,.19);
    });
    plate([-2.45,-1,-1.24,-2.11,.94,-1.89,2.23,-.94,2.23,.94,.94,1.89,-1.24,2.11,-2.45,1],
      advanced?'#313740':'#63717e',.18,0,8);
    groove([-2.29,-.67,-1.56,-.16,-1.56,.16,-2.29,.67]);
    const edge=advanced?1.27:1.95;
    plate([edge,-2.57,2.46,-2.22,3.66,-1.08,3.66,1.08,2.46,2.22,edge,2.57,edge+.38,0],black,.13);
    poly([edge+.12,-2.26,2.48,-1.88,3.43,-.94,3.43,.94,2.48,1.88,edge+.12,2.26,edge+.51,0],
      grad(2,-2,2,2,'#075278',blue,'#093b57','#187198','#98faff','#126384'));
    line([1.91,-2.11,2.69,-1.56,3.18,-.81,3.18,.81,2.69,1.56,1.91,2.11],'#baffff',.18);
    if(advanced) {
      line([-1.72,-1.41,-.56,-1.74,1.02,-1.49],detail,.15);
      line([-1.72,1.41,-.56,1.74,1.02,1.49],detail,.15);
      vent(-2.47,-.75,.71,1.5,3);
    }
  }
  function shoulder(col,pat,d,main,exo,apex,heavy) {
    const h=heavy?2.08:1.72;
    at(.04,4.84*d,d*.06,()=>{
      if(exo) {
        plate([-2.71,-1.33,.83,-h,2.47,-1.04,2.14,1.1,.67,h,-2.44,1.51],col,.24,3,11);
        panel(-1.53,-1.19,2.81,2.38,tone(col,.07),.54,.15);
        tube(-.87,-.55,1.66,.17,cold); tube(-.87,.55,1.66,.17,cold);
        bolts(1.61,-.69,1.61,.69,2,.13);
        if(apex) line([-2.34,1.15,.44,1.61,1.86,1.06],gold,.19);
      } else {
        oval(0,0,2.33,h,roll(0,h,col),black,.21);
        ink.save(); ink.clip(); camo(-2,-h,4,h*2,pat); ink.restore();
        arc(0,0,1.78,-.79,.79,'#e4e2bd7d',.11);
        strap(-1.13,-1.27,-1.29,1.27,.6,tone(col,-.34));
      }
      if(main) {
        panel(-1.39,-1.08,2.15,2.16,gold,.34,.16);
        panel(-1.19,-.89,1.74,1.78,'#353526',.28,.09);
        for(let i=0;i<2;i++) {
          const x=-.89+i*.67;
          line([x,-.64,x+.39,0,x,.64],gold,.26);
        }
      } else if(exo) eye(-.13,0,.33,cold);
    });
  }
  function ruck(x,w,h,col) {
    panel(x,-h,w,2*h,col,.78,.24);
    panel(x+.35,-h+.45,w-.68,2*h-.9,tone(col,.085),.51,.13);
    for(let i=-1;i<=1;i++) pouch(x+.31,i*h*.55-.71,w*.72,1.42,col);
    sides(()=>strap(x+.1,h*.64,x+w,h*.64,.46,tone(col,-.42),true));
    wear(x+.26,-h+.4,w-.5,h*2-.8,22);
  }
  function comms(x,y,main,col) {
    const end=main?-11.41:-9.53;
    line([x+.31,y,end,-4.57],black,.31);
    line([x+.31,y-.09,end,-4.66],steel,.072);
    rod(x+.13,y,x-1.14,y-.77,.27,ram);
    dome(end,-4.57,.18,main?gold:steel);
    panel(x,y-.81,1.71,1.97,'#222927',.24,.14);
    vent(x+.31,y+.17,1,.63,4);
    eye(x+.61,y-.32,.24,col);
  }
  function soldierPack(e,w,main) {
    const exo=e>=4, apex=w==='rail', heavy=w==='coil'||apex;
    if(exo) {
      const x=heavy?-8.02:-7.39, col=e===4?'#464e58':'#242830';
      plate([x,-2.68,x+1.02,-3.72,-3.27,-3.97,-2.75,0,-3.27,3.97,x+1.02,3.72,x,2.68],col,.26,3,12);
      panel(x+.44,-2.77,-3.62-x,5.54,black,.48,.16);
      for(let i=-2;i<=2;i++) {
        const y=i*1.04;
        tube(x+.71,y,heavy?3:2.46,.39,'#214966');
        tube(x+1,y,heavy?2.24:1.59,.21,cold);
        line([x+1.18,y-.06,x+2.24,y-.06],'#edffff',.12);
      }
      sides(()=>{
        if(e===5) vent(x+.69,2.68,3.33,.88,8,apex?gold:steel);
        else tube(x+.81,3.04,2.92,.39,steel);
        if(heavy) tube(x+.2,1.53,1.1,.76,ram);
      });
      if(apex) crest(-5.62,0,1.31);
    } else {
      const col=e===0?'#585b39':e===2?'#685a3b':'#414e2e';
      if(e) {
        at(-6.99,0,PI/2,()=>{
          tube(-3.24,0,6.48,.63,tone(col,.11));
          for(const x of [-2.51,1.86]) tube(x,0,.57,.68,'#262d1f');
        });
      }
      ruck(e?-6.75:-5.78,e?3.72:2.92,e?3.58:2.81,col);
      if(w==='m7gl') for(let i=0;i<3;i++) shell(-6.33,.46+i*.91,2.35,.42,'#67663b');
      if(w==='smart') {
        panel(-6.2,.27,2.42,1.72,ram,.27);
        vent(-5.88,.61,1.27,1.05,4); eye(-4.17,1.21,.22,amber);
      } else if(e&&w!=='m7gl') {
        for(let i=0;i<2;i++) {
          const y=.16+i*1.44;
          pouch(-5.94,y,2.61,1.31,tone(col,.12));
          strap(-4.33,y+.16,-4.33,y+1.18,.36,tone(col,-.31));
        }
      }
    }
    comms(e?-6.37:-5.63,-1.69,main,exo?cold:green);
  }

  // Kit geometry mirrors solKit, including the empty-string T1 weapon.
  const eraColors=['#6d6f4b','#5b7132','#77744c','#44533a','#3b3f44','#23262a'];
  const MUZ={pistol:[11.7,.8],shotgun:[14,.65],carbine:[14.8,.8],dmr:[17.8,.75],
    m7s:[17,.75],m7:[15.2,.8],m7gl:[15.2,.8],smart:[15.2,.8],iar:[15.8,.8],
    lmg:[16.8,.75],carlg:[9.2,-2.6],gauss:[16.6,.9],coil:[18,.9],laser:[15.8,1],rail:[19.4,.9]};
  const kitList=[
    [[0,'pistol'],[1,''],[2,'carbine'],[2,'m7'],[3,'m7'],[3,'m7'],[4,'gauss'],[5,'laser']],
    [[0,'pistol'],[1,''],[2,'dmr'],[2,'m7s'],[3,'m7gl'],[3,'smart'],[4,'gauss'],[4,'coil'],[5,'laser'],[5,'rail']]
  ];
  const support={0:'shotgun',2:'iar',3:'lmg',4:'carlg'};
  function optic(x,y,w,lens=blue,col='#242931') {
    tube(x,y,w,.48,col);
    for(const u of [x,x+w*.32,x+w*.69]) tube(u,y,.41,.64,tone(col,.1));
    tube(x+w-.88,y,.92,.73,col);
    eye(x+w-.07,y,.48,lens);
    dome(x+w*.49,y-.43,.26,ram);
  }
  function bipod(x,y,len) {
    for(const d of [-1,1]) {
      rod(x,y,x+len,y+1.6*d,.19,'#3a4344');
      tube(x+len-.31,y+1.6*d,.72,.19,'#1d2121');
    }
    tube(x,y,.5,.67,ram);
  }
  function belt(x,y,n) {
    for(let i=0;i<n;i++) shell(x-.13*sin(i),y+i*.39,1.23,.18,'#bd8547');
  }
  function rifle(end,y,col,long=false) {
    plate([-.2,y-1,2.21,y-.66,4.19,y-.57,4.38,y+.71,2.77,y+.71,.14,y+1.13],col,.15);
    tube(2.54,y,5.9,.8,'#30353c');
    tube(9.5,y,end-9.5,long?.41:.32,'#383d40');
    tube(end-.98,y,.98,.48,'#252832');
    for(let i=0;i<3;i++) box(end-.82+i*.24,y-.3,.11,.56,black);
    panel(3.41,y-.71,4.24,1.48,'#31343a',.17,.14);
    panel(7.31,y-.73,4.34,1.46,col,.32,.15);
    vent(8.51,y-.35,2.62,.67,6,tone(col,.2));
    for(let i=0;i<14;i++) box(3.47+.53*i,y-.75,.26,.28,'#acb6ba');
    box(4.76,y-.16,1.92,.47,black); tube(5.2,y+.03,1.31,.15,'#98764c');
    bolts(3.91,y+.46,6.57,y+.46,3,.11);
    tube(11.53,y,.33,.78,'#202428');
  }

  function energyWeapon(w,end,y) {
    const hel=w==='laser', rail=w==='rail', coil=w==='coil', col=rail||hel?'#252931':'#464f5a';
    plate([-.8,y-.84,5.71,y-1.46,8.61,y-1.46,10.9,y-.78,10.9,y+.86,8.6,y+1.4,-.8,y+1],col,.23,3,14);
    panel(3.12,y-1.93,4.12,1.31,'#202630',.29,.12);
    tube(3.46,y-1.33,2.41,.18,hel?hot:cold); eye(6.77,y-1.34,.42,hel?red:cold);
    vent(4.14,y-.44,3.13,1.26,6);
    panel(8.18,y-1.09,2.36,2.11,tone(col,-.24),.41,.16);
    if(hel) {
      tube(9.98,y,5.28,1.11,'#363c44');
      for(let i=0;i<6;i++) tube(10.5+i*.54,y,.32,1.29,'#171b21');
      tube(13.94,y,1.41,1.35,'#262735');
      oval(15.22,y,.58,1.19,roll(y,1.19,red),black,.1);
      oval(15.41,y,.25,.84,'#fffafa');
    } else {
      const length=end-10.37;
      tube(10.37,y,length-.31,.69,'#152634');
      for(const d of [-1,1]) {
        tube(10.24,y+d*.74,length,.31,rail?steel:ram);
        line([10.16,y+d*.48,end-.24,y+d*.48],blue,.18);
      }
      if(coil) for(let i=0;i<6;i++) {
        tube(10.47+1.13*i,y,.81,1.26,'#1c3747');
        tube(10.63+1.13*i,y,.32,1.23,cold);
      }
      else for(let i=0;i<3;i++) {
        const x=10.7+i*(length-1.92)/2;
        tube(x,y,.49,1.15,rail?'#464650':'#6e7983');
      }
      tube(end-.74,y,.74,1.16,'#2e3943');
      line([10.41,y,end-.14,y],rail?'#efffff':cold,rail?.41:.19);
      if(rail) line([8.41,y-.8,10.2,y-.8],gold,.21);
    }
  }
  function serviceWeapon(w,e,end,y) {
    const col=e===2?'#967e52':e===3?'#4e5a45':'#34383c';
    if(e>=4) { energyWeapon(w,end,y); return; }
    if(w==='pistol') {
      panel(5.03,.46,2.36,2.18,'#795a34',.42,.18);
      panel(5.64,.04,5.81,1.56,'#343a42',.19,.15);
      for(let i=0;i<5;i++) groove([6.1+i*.29,.16,5.91+i*.29,1.42],.15);
      panel(8.15,.35,1.65,.78,black,.18); tube(8.39,.7,1.21,.21,steel);
      line([7.5,.17,11.24,.17],rim,.11); tube(11.32,.8,.38,.49,'#181a1c');
      box(10.67,.49,.29,.57,'#e9d88f'); return;
    }
    if(w==='shotgun') {
      rifle(end,y,'#6d4832'); tube(6.79,y,6.97,.49,'#2d3034');
      tube(7.38,y+.82,5.03,.34,'#383d43'); tube(7.49,y+.73,3.42,.67,'#875231');
      for(let i=0;i<7;i++) tube(7.84+i*.4,y+.75,.17,.68,'#472c1d');
      for(let i=0;i<4;i++) tube(4.09+i*.51,-.31,.43,.39,crimson);
      tube(13.3,y,.7,.47,black); return;
    }
    if(w==='carlg') {
      rifle(14,.8,col); tube(-8.73,y,17.16,1.23,'#5c673c');
      tube(-9.04,y,2.41,1.53,'#292c24');
      for(const x of [-6.41,-3.79,2.08,6.98]) tube(x,y,.44,1.35,'#393f30');
      tube(7.8,y,1.4,1.5,'#2b3330'); tube(8.8,y,.24,1.49,steel);
      optic(1.15,y-1.42,3.46,amber); stencil(5.13,y,'84',.92,white,0); return;
    }
    if(w==='lmg') {
      panel(3.89,1.16,3.48,3.17,'#485233',.45,.19);
      strap(4.27,3.71,6.92,3.71,.44,'#262c20',true);
      belt(5.52,1.03,6);
    }
    const suppressed=w==='m7s', heavy=w==='iar'||w==='lmg';
    rifle(suppressed?13:end,y,col,heavy);
    if(suppressed) {
      tube(12.37,y,4.63,.67,'#41433f');
      for(const x of [12.5,13.11,16.58]) tube(x,y,.21,.7,'#212526');
    }
    if(w==='dmr'||heavy) bipod(w==='dmr'?11.64:10.81,y,3.44);
    if(w==='m7gl') {
      tube(7.19,1.98,4.94,.86,'#333736'); tube(11.26,1.98,.54,.95,'#202122');
      for(let i=0;i<5;i++) tube(8.25+i*.48,1.98,.23,.87,'#505652');
      line([11.85,1.5,11.85,2.51],gold,.16);
    }
    if(w==='smart') {
      panel(3.01,-1.58,4.39,2.16,'#242931',.41,.19);
      vent(3.53,-1.03,1.89,1.2,5); eye(6.75,-.58,.72,red); eye(5.9,-.88,.27,amber);
    } else if(w==='carbine'||(!w&&end<15)) {
      panel(3.96,-.58,1.95,1.24,'#1c2024',.28); eye(5.67,-.11,.35,blue);
    } else optic(3.12,-.31,w==='dmr'?5.49:w==='iar'?3.21:suppressed?4.09:3.75,w==='dmr'?amber:blue);
  }
  function paintSoldier(m) {
    const {main,w,e,mz,pat,col,rig,exo,apex,heavy,glove}=m;
    const pistol=w==='pistol', launcher=w==='carlg';
    const hx=pistol?6.2:launcher?.6:7.8, hy=pistol?.7:launcher?-2.6:.8, rx=pistol?5.9:3, ry=pistol?1.8:2;
    soldierPack(e,w,main);
    vest(col,3.72,5.21,pat,rig);
    if(!e) {
      strap(-2.7,-4.32,3.21,4.25,1.12,'#573d27');
      at(-2.57,-4.14,-.53,()=>{for(let i=0;i<12;i++) shell(-.35,i*.82,1.41,.27,'#c2954c');});
    }
    arm(.6,-4.6,hx,hy,1.25,col,pat,exo); arm(.6,4.6,rx,ry,1.25,col,pat,exo);
    for(const d of [-1,1]) shoulder(exo?tone(col,.08):col,pat,d,main,exo,apex,heavy);
    serviceWeapon(w,e,mz[0],mz[1]);
    hand(hx,hy,glove,-1); hand(rx,ry,glove,1);
    soldierHead(m);
  }
  function soldierHead({e,pat,exo,apex,main}) {
    oval(.49,.33,3.7,3.57,'#060b0f88');
    if(!e) cap('#687048');
    else if(exo) poweredHelm(e===5,apex);
    else {
      coveredHelm(e===1?'#6b8040':e===2?'#807853':'#506342',pat,3.37,e===1);
      panel(2.93,-.81,.94,1.62,'#1c2222',.21);
      sides(()=>{
        tube(-1.36,3.08,2.72,.29,'#32372c');
        panel(-.9,2.77,1.49,.77,'#4e5540',.21);
        bolts(-.54,3.18,.28,3.18,2,.11);
        if(e===3) {
          tube(3.25,1,1.87,.56,'#222828'); tube(4.23,1,.64,.62,'#1b1d20');
          eye(4.88,1,.42,'#76efaa');
        }
      });
      panel(-3.11,-.54,1.14,1.08,'#212525',.18); eye(-2.58,0,.24,e===3?red:green);
    }
    if(main) {
      const x=exo?-.32:0;
      oval(x,0,1.46,1.46,'#182122bc',gold,.11);
      crest(x,0,1.27);
    }
  }
  // Prone figures share the live kit. Work along the spine (+X toward the
  // head) so shoulders stay at the collar and the belt covers the hip joints.
  function foldedLeg(x,y,kx,ky,ax,ay,toe,col,pat,exo) {
    const cloth=tone(col,-.18), pad=exo?'#454e58':tone(col,-.42);
    function trouser(x,y,X,Y,w) {
      const l=hypot(X-x,Y-y);
      at(x,y,atan2(Y-y,X-x),()=>{
        const p=[-.46,-w*.68,.28,-w,l*.58,-w*.95,l+.29,-w*.62,
          l+.36,w*.47,l*.76,w*.81,l*.32,w,-.48,w*.67];
        poly(p,roll(0,w,cloth),black,.21);
        ink.save(); ink.clip(); camo(0,-w,l,w*2,pat);
        groove([.15,-w*.65,l*.51,-w*.52,l,-w*.62]);
        for(let i=0;i<3;i++) groove([l*.38+i*.32,w,l*.49+i*.24,.18,l*.41+i*.32,-.31],.08);
        if(exo) {
          panel(.22,-w*.59,l*.74,w*1.14,ram,.23,.13);
          tube(.17,-w*.6,l*.81,.14,steel);
        }
        ink.restore();
      });
    }
    trouser(x,y,kx,ky,1.04);
    trouser(kx,ky,ax,ay,.81);
    at(ax,ay,toe,()=>{ ink.scale(1,1.41); boot.paint(); },.39);
    at(kx,ky,atan2(ky-y,kx-x),()=>{
      strap(-.33,-1,.01,1,.58,'#2b2c26');
      panel(-.81,-.82,1.62,1.64,pad,.47,.16);
      panel(-.59,-.61,1.16,1.22,tone(pad,.14),.34,.1);
      if(exo) { tube(-.37,0,.74,.21,cold); bolts(0,-.57,0,.57,2,.1); }
      else groove([.14,-.41,-.16,-.27,-.16,.27,.14,.41],.12);
    });
  }
  function tuckedLegs(col,pat,exo,bend=0) {
    foldedLeg(-1.38,-.77,-3.69,-1.42-bend,-5.49,-1.16-bend,PI+.48-bend,col,pat,exo);
    foldedLeg(-1.25,.67,-3.23+bend,2.43-bend*.42,-4.69+bend,.69-bend,PI-.56-bend,col,pat,exo);
  }
  function fallenHand(x,y,a,glove,d) {
    at(x,y,a,()=>hand(0,0,glove,d),.73);
  }
  function fieldDressing() {
    at(-.17,.13,-.18,()=>{
      panel(-.84,-2.37,1.68,4.71,'#d9dfd5',.27,.13);
      for(const y of [-1.89,-1.57,1.56,1.89]) groove([-.75,y,.76,y-.13],.066);
      panel(-1.14,-1.13,2.28,2.26,'#f2f5ee',.32,.15);
      stitches(-.89,.88,.89,.88,'#858d88',8);
      cross(0,0,.8,crimson);
    });
  }
  function droppedServiceWeapon({w,e,mz}) {
    // Center the entire silhouette on a chord inside the smallest triage
    // ring. The sidearm starts at x=5, while the support tube extends aft.
    const pistol=w==='pistol', launcher=w==='carlg';
    const scale=pistol?.79:launcher?.395:min(.6,8.65/(mz[0]+(e>=4?.8:0)));
    at(.41,launcher||w==='lmg'?4.89:5.06,launcher?-.18:-.069,()=>{
      ink.translate(pistol?-8.36:launcher?-2.68:(e>=4?.4:0)-mz[0]/2,launcher?1.41:-mz[1]);
      serviceWeapon(w,e,mz[0],mz[1]);
    },scale);
  }
  function paintDownedFriendly(m) {
    const {main,w,e,col,pat,rig,glove,exo,apex,heavy}=m;
    droppedServiceWeapon(m);
    at(-.22,-.89,.25,()=>soldierPack(e,w,main),.51);
    tuckedLegs(col,pat,exo);
    at(-.33,0,.11,()=>vest(col,3.72,5.21,pat,rig),.65);
    if(!e) at(-1.91,-1.87,-.5,()=>{
      for(let i=0;i<7;i++) shell(-.28,i*.82,1.41,.27,'#c2954c');
    },.64);
    arm(.74,2.26,.37,4.04,.84,col,pat,exo,-1.61,3.02);
    fieldDressing();
    arm(.8,-2.18,-1.09,-.84,.84,col,pat,exo,-1.92,-2.8);
    at(.58,0,.14,()=>{
      for(const d of [-1,1]) shoulder(exo?tone(col,.08):col,pat,d,main,exo,apex,heavy);
    },.56);
    fallenHand(-1.09,-.84,.38,glove,-1);
    fallenHand(.37,4.04,.51,glove,1);
    at(3.4,-.2,-.37,()=>soldierHead(m),.68);
  }
  function loadout(main,t,w=kitList[+main][t][1]) {
    const e=kitList[+main][t][0], exo=e>=4, apex=w==='rail';
    const m={main,t,e,w,mz:MUZ[w]||[main?15.8:14.8,.8],exo,apex,heavy:w==='coil'||apex,
      col:tone(eraColors[e],main?0:-.1),pat:[1,1,4,5,3,3][e],
      rig:e===2?'#706843':e===3?'#3e4a34':exo?'#343940':'#606541',
      glove:exo?'#383e44':e?'#8f7957':'#bd8d65'};
    m.art=part(32.4,15.4,()=>paintSoldier(m),12.21);
    m.downed=part(14.5,13,()=>paintDownedFriendly(m),7,5.5);
    return m;
  }
  const armies=kitList.map((tiers,j)=>tiers.map((_,i)=>loadout(!!j,i)));
  const alternates=Object.fromEntries(Object.entries(support).map(([t,w])=>[w,loadout(false,+t,w)]));
  function downedLoadout(s) {
    // Mirror solKit's roster rule without constructing a kit and muzzle
    // coordinates for every triage-ring draw. Keep solKit for previews.
    const slot=api.G?.sold?.indexOf(s)??-1;
    if(slot>=0&&api.tierOf) {
      const list=s.main?armies[1]:armies[0];
      const tier=clamp(api.tierOf(s.main?'dmg':'squad')|0,0,list.length-1);
      const w=s.sw||((s.alt??(slot%3===2))&&support[tier]);
      return (!s.main&&alternates[w])||list[tier];
    }
    const kit=api.solKit?.(s);
    if(!kit) return null;
    const main=!!(kit.main??s.main), list=armies[+main], ti=clamp(kit.t|0,0,list.length-1);
    const w=s.sw||kit.w||(kit.alt&&support[ti]);
    return (!main&&alternates[w])||list[ti];
  }
  function drawDownedFriendly(c,s,t) {
    if(!active()||!s) return false;
    const m=downedLoadout(s);
    if(!m) return false;
    const spr=sprite(m.downed);
    const a=s._downAng||0;
    local(c,s.x,s.y,a,1);
    drop(c,spr,a,1,.44,.075);
    draw(c,spr);
    c.restore();
    return true;
  }
  function soldier(c,s,m,t,kit=m) {
    const a=s.ang||0, age=t-(s.fl??-9), animated=!preview&&V.anim&&V.anim.enabled!==false;
    const br=sin(t*2.2+s.x*.37+s.y*.21), kick=age>=0?clamp(1-age/.12)**2:0;
    const body=sprite(m.art), mz=kit.mz||m.mz, fx=m.w==='laser'?2:m.e>=4?1:0;
    if(!animated) feet(c,t*4,preview?.33:0,1,0,preview);
    drop(c,body,a,1,.49);
    c.save();
    // The animation pass already displaces the operator during recoil.
    c.translate(-kick*(animated?.21:.84),0); c.rotate(.009*br+.012*kick); c.scale(1+br*.006,1+br*.016);
    draw(c,body);
    glint(c,-.7,-1.51,t,.82);
    if(kit.e===3) glow(c,hot,-2.58,0,1.98,1.98,.06+.91*max(0,cos(t*10.68+s.x*.62))**15);
    if(m.w==='smart') glow(c,fire,6.75,-.58,1.34,1.34,.68+.2*sin(t*5));
    if(fx) {
      const pulse=.54+.22*sin(t*6.7);
      glow(c,fx===2?hot:cold,mz[0]-.42,mz[1],2.41,1.65,pulse);
      if(fx===1) glow(c,cold,mz[0]-3.89,mz[1],5,.65,pulse*.68);
      glow(c,cold,-5.83,0,1.17,3.06,pulse*.45);
    }
    c.restore();
    if(age>=0&&age<.05) {
      muzzle(c,mz[0],mz[1],1.1,fx);
      localLight(s.x,s.y,a,1,mz[0],mz[1],fx?24:19,fx===2?hot:fx?cold:fire,1.22);
    }
    if(preview&&m.w==='rail') escorts(c,t);
  }
  function drawSoldierBodyCustom(s,c,kit) {
    if(!active()) return false;
    kit=kit||api.solKit?.(s);
    if(!kit) return false;
    const main=!!(kit.main??s.main), list=armies[+main], t=clamp(kit.t|0,0,list.length-1);
    const m=(!main&&alternates[kit.w||(kit.alt&&support[t])])||list[t];
    c.save(); soldier(c,s,m,now(),kit); c.restore();
    return true;
  }

  // Hostile field kit. Outline, load and stance distinguish each role even
  // when the shoulder flash is the only patch of saturated color on screen.
  const uniforms={grunt:'#9a7b50',runner:'#b39063',brute:'#565b62',shooter:'#6a5a3e',
    bomber:'#857a55',rpg:'#7d6a48',manpads:'#6b6446',mortar:'#6f6444',
    mech:'#586f51',off:'#4b4442',shd:'#434c5b'};
  function armband(x,y,r=1) {
    at(x,y,-.19,()=>{
      panel(-1.24,-.83,2.48,1.66,crimson,.42,.16);
      strap(-.83,-.74,-.83,.74,.23,'#7f1715');
      line([-.36,-.64,.74,-.59,1.04,-.36],'#ffac8c',.14);
      line([-.16,-.42,.38,0,-.16,.42],'#ffdbb3',.17);
    },r);
  }
  function shemagh() {
    plate([-1.33,-1.46,-4.38,-2.13,-6.31,-1.54,-8.04,-2.16,-6.47,-.49,-4.13,.08,-2.27,.86],
      '#b6986b',.11,2,12);
    groove([-2,-.8,-4.64,-1.31,-6.36,-1.05,-7.6,-1.78]);
    dome(.8,0,2.65,'#caa674');
    ink.save(); ink.beginPath(); ink.arc(.8,0,2.56,0,TAU); ink.clip();
    for(let i=-4;i<=5;i++){
      for(const d of [-1,1]) line([i*.88-1.57*d,-3,i*.88+1.57*d,3],'#55331eb0',.14);
    }
    ink.restore();
    arc(.8,0,2.07,-.95,.97,'#28251e',.66);
    for(let i=0;i<3;i++) arc(.44,0,1.63+i*.39,1.02+i*.42,4.93+i*.19,i%2?'#75593d':'#d9bd91',.32);
    line([2.29,-.68,2.62,-.24,2.64,.36,2.29,.77],'#e1d1ad',.16);
  }
  function leaves(x,y,rx,ry,n,size) {
    const colors=['#404326','#676237','#82814e','#515536','#a19a68','#323722'];
    for(let i=0;i<n;i++) {
      const a=i*TAU/n, u=x+rx*cos(a), v=y+ry*sin(a), len=size*(.46+rnd()*.68);
      at(u,v,a-.66+rnd()*.86,()=>{
        const p=[-.71,-.38,len*.61,-.47,len,-.12,len*.51,.03,len*.72,.42,-.61,.34];
        poly(p,colors[i%colors.length],'#161a10a6',.093);
        line([-.4,-.01,len*.78,-.15],'#dad68f7a',.085);
      });
    }
  }
  function juggernautPack() {
    panel(-5.72,-3.53,3.38,7.06,'#323942',.7,.26);
    vent(-5.33,-2.41,1.89,4.82,5,'#5a6574');
  }
  function juggernaut(shield) {
    const col=shield?'#474f5f':'#555c64';
    sides(()=>{
      for(let i=0;i<3;i++){
        const x=-3.87+i*1.66;
        plate([x,3.03,x+1.81,2.61,x+2.72,5.44,x+1.68,6.89,x-.07,6.29,x-.46,4.74],
          i===1?tone(col,.15):col,.24,3,11);
        bolts(x+.32,5.78,x+1.59,6.15,3,.15);
        line([x+.18,4.3,x+.33,5.16,x+1.86,5.51],i===1?crimson:black,.33);
      }
      dome(-2.38,4.24,.66,'#414b51');
    });
  }
  function altyn(shield) {
    dome(.13,0,3.25,shield?'#364250':'#4e545a');
    arc(.13,0,2.79,.68,5.61,'#26292e',.32);
    panel(-2.98,-.69,1.23,1.38,'#343b42');
    plate([.62,-2.71,2.54,-2.29,3.52,-1.26,3.52,1.26,2.54,2.29,.62,2.71,1.07,0],'#252b32',.22);
    glass(2.48,0,.54,2.14,false,0,true);
    sides(()=>{ dome(.91,2.62,.43,steel); bolts(-1.13,2.11,.21,2.24,3,.11); });
    line([-1.88,-.27,-.18,-.27,.34,0,-.18,.27,-1.88,.27],crimson,.27);
  }
  function mantle() {
    const p=[-1,-4.67,-4.64,-5.37,-7.38,-4.86,-9.77,-5.66,-8.97,-3.27,
      -9.85,-1.42,-8.9,.28,-10.11,2.4,-8.39,3.67,-8.97,5.4,-4.81,5.01,-1.28,4.51];
    poly(p,grad(0,-5,0,5,'#842032','#f45541','#8b1025','#b92834','#58172a','#e13933','#601123'),black,.22);
    ink.save(); ink.clip();
    for(let i=-3;i<=3;i++) {
      const y=i*1.47;
      line([-1,y*.73,-5.9,y-.38,-10,y],i%2?'#591024a8':'#ffad8259',.47);
    }
    wear(-9,-5,6,10,25); ink.restore();
    line(p.slice(2,-2),gold,.16);
  }
  function epaulettes() {
    for(const d of [-1,1]) {
      at(-.4,d*4.77,d*.05,()=>{
        panel(-1.97,-1.06,3.94,2.12,'#8d6427',.57,.17);
        for(let i=0;i<8;i++) tube(-1.83+i*.39,0,.29,.9, gold);
        panel(-1.4,-.62,2.5,1.24,'#8e1c21',.29);
        crest(.08,0,.65);
      });
    }
  }
  function spanner(x,y,angle,len) {
    at(x,y,angle,()=>{
      tube(0,0,len,.34,steel); line([.49,0,len-.41,0],'#525e66',.15);
      oval(0,0,.6,.6,steel,black,.12); oval(0,0,.3,.3,black);
      plate([len-.49,-.36,len-.12,-.94,len+.74,-.93,len+1,-.56,len+.08,-.43,
        len+.09,.34,len+1,.55,len+.53,.99,len-.27,.84,len-.52,.33],steel,.12,0,5);
    });
  }
  function toolPack() {
    panel(-7.43,-3.41,4.1,6.82,'#417652',.78,.19);
    panel(-7.03,-2.87,3.17,5.74,'#285037',.45,.16);
    at(-5.51,0,PI/2,()=>{
      cross(-1.13,0,1.15,'#f1f6e8');
      spanner(.48,.58,-.67,1.64);
    });
    line([-6.69,-3.12,-4.14,-3.12],rim,.34);
    line([-6.69,3.12,-4.14,3.12],rim,.34);
  }
  function torch(lit) {
    tube(3.42,.87,3.81,.56,'#94572c'); dome(6.84,.32,.38,lit?red:'#402a25');
    rod(7,.87,8.67,-.55,.22,'#c09858'); tube(8.46,-.55,1.21,.37,lit?steel:'#54595c');
  }
  function mechanic() {
    toolPack();
    line([-5.11,3.33,-4.43,5.22,1.09,5.71,4.71,3.8,5.01,1.06],'#182021',.56);
    line([-5.11,3.33,-4.43,5.22,1.09,5.71,4.71,3.8,5.01,1.06],'#f38b30',.21);
    torch(true);
    spanner(2.25,-3.38,-.16,5.26);
    mechanicHelmet();
  }
  function mechanicHelmet() {
    coveredHelm('#6a8054',0,2.82,false);
    arc(.28,0,2.44,0,TAU,'#edf0dd',.51);
    cross(.28,0,1.64,'#f7f6ef');
  }
  function chargeRig(fallen=false) {
    panel(-5.97,-3.18,3.22,6.36,'#41422c',.4,.2);
    for(let i=-2;i<=2;i++) {
      tube(-5.79,i*1.17,2.61,.53,'#8f8560');
      tube(-5.41,i*1.17,.34,.55,'#333327');
    }
    for(const d of [-1,1]) {
      for(let i=0;i<3;i++) tube(-2.79+i*1.46,d*3.69,1.33,.69,'#908666');
      const wire=fallen?[-5.66,d*1.31,-5.67,d*3.02,-2.81,d*3.89,1.62,d*3.46,.48,d*1.33]:
        [-5.66,d*1.31,-5.67,d*3.02,-2.81,d*3.89,2.48,d*3.85,5.4,d*1.33];
      line(wire,d>0?'#ffb42e':'#f53632',.19);
    }
  }
  function demoPack(lit) {
    panel(4.68,-2.59,4.4,5.18,'#8c8263',.39,.22);
    for(let i=0;i<3;i++) panel(4.88,-2.27+i*1.57,4,1.39,'#afa681',.11,.1);
    for(const x of [5.42,8.16]) strap(x,-2.45,x,2.45,.53,'#413a27',true);
    panel(5.6,-1.2,2.63,2.36,'#1a2222',.21,.15);
    line([5.71,.68,6.07,1.88,7.71,1.76,7.64,.58],red,.19);
    line([5.89,-.61,6.12,-1.78,7.37,-1.68,8.05,-.17],gold,.17);
    if(lit) eye(6.8,0,.64,red);
    else dome(6.8,0,.64,'#441918');
  }
  function launcherSpares(air) {
    const olive='#64754a';
    if(air) {
      tube(-8.23,-1.39,5.46,.91,'#566343'); tube(-8.26,-1.39,.72,1.01,'#272b24');
    } else {
      for(const y of [-1.41,1.21]) {
        tube(-8.33,y,4.52,.78,olive);
        poly([-8,y-.76,-10,y,-8,y+.76],roll(y,.76,olive),black,.11);
        tube(-8.33,y,.37,.79,'#b69642');
      }
      strap(-6.37,-2.89,-6.37,2.88,.76,'#493725',true);
    }
  }
  function launcher(air,spares=true) {
    const olive='#64754a';
    if(spares) launcherSpares(air);
    if(air) {
      tube(-6.51,2.26,15.51,.92,olive);
      for(const x of [-6.52,-5.88,1.77,5.81,7.82]) tube(x,2.26,.42,1.09,'#232b23');
      panel(1.18,3.19,3.63,1.34,'#353b34',.19);
      tube(3.88,4.74,1.95,.46,olive);
      rod(2.51,4.18,3.63,6.31,.14,steel); rod(3.18,4.29,4.54,6.07,.14,steel);
      tube(8.15,2.26,1.02,1.25,'#2c302b'); glass(9.11,2.26,.65,.88,true);
      stencil(6.93,2.26,'02',.68,white,0);
    } else {
      tube(-5.74,-2.09,13.44,.81,'#4e5534'); tube(-6.36,-2.09,1.21,1.12,'#272b25');
      tube(1.42,-2.09,2.8,.86,'#93502c'); optic(2.43,-3.21,2.11,amber);
      tube(6.37,-2.09,1.02,.96,'#373d35');
      poly([7.13,-2.85,8.74,-3.53,9.71,-3.32,11.91,-2.09,9.71,-.86,8.74,-.65,7.13,-1.33],
        roll(-2.09,1.44,olive),black,.17);
      tube(8.55,-2.09,.25,1.43,'#ae9c55'); tube(11.69,-2.09,.39,.23,'#b68e43');
    }
  }

  function mortarAmmo() {
    panel(-4.49,4.14,6.68,3.49,'#495a30',.32,.22);
    panel(-4.42,7.45,6.58,1.21,'#65773f',.17,.15);
    groove([-3.74,7.93,1.61,7.93]);
    box(-4.09,4.48,5.87,2.71,black);
    for(let j=0;j<5;j++) at(-3.56+j*1.19,6.99,-PI/2,()=>shell(0,0,2.32,.49,'#b79450'));
  }
  function mortarBase() {
    dome(7.49,0,2.84,'#434941');
    arc(7.49,0,2.32,0,TAU,'#1b241b',.29);
    for(let i=0;i<8;i++) dome(7.49+2.21*cos(TAU*i/8),2.21*sin(TAU*i/8),.23,steel);
  }
  function mortarTube(folded=false) {
    ink.save();
    if(folded) ink.scale(1,.48);
    sides(()=>{
      rod(9.72,0,11.71,3.69,.24,'#62665b');
      tube(11.03,3.64,1.41,.27,'#343633');
      rod(10.53,1.69,11.19,.44,.13,steel);
    });
    ink.restore();
    tube(6.81,0,5.86,.92,'#414b3e'); tube(9.22,0,1.06,1.09,'#33382e');
    tube(12,0,1.14,1.14,'#4d574d'); oval(13,0,.84,1.03,roll(0,1.03,steel),black,.14);
    oval(13.06,0,.62,.83,black); optic(8.21,-1.44,1.58);
  }
  function mortarTeam() {
    const col=uniforms.mortar;
    // Loader, with a bent knee and one hand supporting the round.
    at(-3.06,-5.21,.29,()=>{
      rod(-1.43,-1.51,-4.98,-2.87,1.21,'#453b29');
      tube(-6.39,-3.11,2.56,1.17,'#242523');
      rod(.41,2.38,4.15,3.31,1.16,'#524c35');
      vest(col,3.17,4.48,2,'#625739');
      arm(.27,-3.76,4.47,-1.32,1.08,col,2); arm(.31,3.62,5.51,.64,1.03,col,2);
      at(3.47,-1.6,.27,()=>shell(0,0,5.43,.95,'#978051'));
      hand(4.28,-1.72,'#af8261',-1); hand(6.01,.01,'#be9068',1);
      coveredHelm('#857452',2,2.76,false); armband(-.23,-4.27);
    },.78);
    mortarAmmo();
    mortarBase();
    mortarTube();
    at(.09,.71,0,()=>{
      vest(col,3.11,4.37,2,'#594e31');
      for(const d of [-1,1]) {
        arm(.42,d*3.94,6.32,d*1.36-.64,1.04,col,2);
        hand(6.41,d*1.31-.64,'#ac865d',d);
      }
      enemyHead('mortar',2); armband(-.24,-4.08,.86);
    },.93);
  }
  function drumGun() {
    rifle(14.37,3.34,'#333b45',true); belt(6.29,3.44,7);
    dome(4.92,4.61,1.65,'#484c38'); arc(4.92,4.61,1.13,0,TAU,black,.15);
    dome(4.92,4.61,.44,steel);
  }
  function forearmShield() {
    plate([3.98,-4.19,6.13,-4.62,7.61,-3.58,7.71,.71,6.81,1.76,4.68,1.28],'#38414a',.26,3,18);
    glass(6.61,-1.54,.52,1.41,false,0,true); bolts(4.82,-3.41,5.21,.63,4,.14);
  }
  function enemyGun(type,dropped=false) {
    switch(type) {
      case 'grunt':
        plate([-1,.06,4.81,.18,4.86,1.49,2.26,1.35,-.51,2.13],'#9c552b',.17);
        plate([4.86,1.13,6.17,1.18,6.13,2.49,6.54,3.18,7.69,3.94,7.19,4.93,5.81,4.16,4.91,2.88],
          '#353734',.13);
        groove([5.56,1.81,5.84,3.13,7.39,4.36],.13);
        tube(3.02,.89,5.27,.78,'#303237'); tube(7.34,.89,3.19,.68,'#9a522d');
        for(let i=0;i<3;i++) groove([8.53,.42+i*.24,10.09,.49+i*.22],.076);
        tube(10.34,.89,3.3,.35,'#282a2c'); tube(12.81,.89,.52,.56,black);
        poly([13.1,.71,16.4,.92,13.09,1.42],steel,black,.12);
        line([13.32,.91,15.61,.94],white,.09); break;
      case 'runner':
        tube(.1,.82,6.49,.74,'#323438'); vent(3.51,.51,2.24,.62,5);
        tube(6.46,.82,2.46,.39,'#292f30'); tube(8.11,.82,.81,.49,black);
        at(dropped?1.49:2.11,4.56,dropped?-.41:-.11,()=>{
          tube(-.93,0,3.48,.44,'#3e3b31'); tube(2.42,0,.4,.93,black);
          poly([2.7,-.58,5.41,-.51,6.94,0,5.27,.51,2.71,.51],roll(0,.56,steel),black,.1);
          line([2.93,.42,5.13,.44,6.64,0],white,.1);
        }); break;
      case 'shooter':
        rifle(16.63,.81,'#5a5438',true); bipod(11.82,.81,3.23);
        tube(14.28,.81,2.35,.52,'#2d3326'); optic(3.01,-.56,5.33,red);
        for(let i=0;i<4;i++) strap(8.99+i*.61,.19,9.28+i*.61,1.41,.41,i%2?'#897c51':'#5e6340');
        break;
      case 'brute':
        drumGun(); forearmShield(); break;
      case 'off':
        rifle(15.72,.76,'#473935'); optic(3.84,-.46,3.51,red,'#433d33');
        line([4.01,1.36,11.41,1.36],gold,.21);
        for(const x of [5.42,8.48,11.19,14.53]) tube(x,.76,.41,x>12?.43:.73,'#b0873e');
        break;
    }
  }
  const grips={runner:[5.8,.81,3,1.71],brute:[5.2,-3.91,3.5,3.27],shd:[4.82,-3.94,4.82,3.94],
    shooter:[8.18,.86,3.11,1.82],bomber:[5.26,-1.81,5.26,1.81],rpg:[5.37,-2.01,3.09,-1.07],
    manpads:[3.41,1.81,5.24,2.49],mech:[4.71,-3.76,4.83,.96]};
  function enemyKit(type) {
    const col=uniforms[type], heavy=type==='brute'||type==='shd', runner=type==='runner', off=type==='off';
    const marks=type==='shooter', mech=type==='mech', pat=heavy||off?3:mech?5:2;
    const mortar=type==='mortar', sy=heavy?4.83:runner?3.71:4.31;
    return {col,heavy,runner,off,marks,mech,pat,sy,
      w:heavy?4:runner?2.96:mortar?3.11:3.38,h:mortar?4.37:sy+.44,
      rig:heavy?'#3a4148':mech?'#45583e':mortar?'#594e31':'#5a482e',
      glove:heavy||off?'#3d4147':mech?'#b28041':mortar?'#ac865d':'#b8865d'};
  }
  function enemyRuck(type) {
    ruck(-5.81,3.21,3.03,'#695638');
    if(type==='grunt') at(-5.95,0,PI/2,()=>{
      tube(-3.17,0,6.34,.58,'#746a48');
      for(const x of [-2.4,1.99]) tube(x,0,.48,.61,'#382e23');
    });
  }
  function enemyHead(type,pat) {
    if(type==='off') cap('#393541',true);
    else if(type==='brute'||type==='shd') altyn(type==='shd');
    else if(type==='runner') shemagh();
    else if(type==='shooter') {
      dome(0,0,3.19,'#565531'); leaves(-.07,0,2.34,2.66,22,1.11);
      oval(1.68,0,1.27,1.93,'#1b1c14',black,.15);
      arc(1.73,.13,1.19,-1.33,1.33,'#9d9161',.22);
    } else if(type==='grunt') cap('#796445');
    else if(type==='mech') mechanicHelmet();
    else if(type==='mortar') coveredHelm('#6a653f',pat,2.87,false);
    else {
      coveredHelm(type==='rpg'?'#96784f':'#59623b',pat,2.81,type==='rpg');
      if(type==='bomber') {
        panel(1.06,-2.11,1.81,4.22,'#282925',.53);
        for(const d of [-1,1]) glass(2.19,d*.96,.52,.81,true);
      }
    }
  }
  function paintEnemy(type) {
    if(type==='mortar') { mortarTeam(); return; }
    const {col,heavy,runner,off,marks,mech,pat,sy,w,h,rig,glove}=enemyKit(type);
    const [lx,ly,rx,ry]=grips[type]||[7.71,.91,3.14,1.82];
    if(marks) {
      oval(-1.91,0,4.72,5.54,'#484a33',black,.17);
      leaves(-1.68,0,4.51,5.36,38,2.01);
    } else if(!heavy&&!runner&&!off&&!mech) enemyRuck(type);
    vest(col,w,h,pat,rig);
    const r=heavy?1.51:runner?.95:1.16;
    arm(.37,-sy,lx,ly,r,col,pat,heavy); arm(.37,sy,rx,ry,r,col,pat,heavy);
    if(heavy) { juggernautPack(); juggernaut(type==='shd'); }
    else if(off) { mantle(); epaulettes(); }
    else if(marks) leaves(-.87,0,3.64,4.49,36,1.8);
    else if(type==='bomber') { chargeRig(); demoPack(true); }
    if(type==='manpads'||type==='rpg') launcher(type==='manpads');
    else if(mech) mechanic();
    else enemyGun(type);
    hand(lx,ly,glove,-1); hand(rx,ry,glove,1);
    if(!mech) {
      oval(.46,.33,runner?2.84:3.38,runner?2.8:3.43,'#06080882');
      enemyHead(type,pat);
    }
    if(!off) armband(-.61,-sy-.24,runner?.86:1);
  }
  const footmen=Object.fromEntries(Object.keys(uniforms).map(type=>[type,
    part(29,20,()=>paintEnemy(type),11.46)]));
  function paintShieldShell() {
    const outline=mirror([0,0,-.23,3.43,-1.64,6.93,.29,7.92,2.39,4.64,3.05,0]);
    plate(outline,'#415367',.29,3,32);
    sides(()=>{
      plate([.33,.18,2.74,.18,2.07,4.36,.14,7.21,-1.16,6.72,.31,3.73],'#354352',.19,0,12);
      line([2.79,0,2.21,4.51,.24,7.62],'#c1eaff',.33);
      line([2.49,.12,1.91,4.35,.08,7.24],'#349beb',.2);
      line([.27,3.91,1.88,4.44],crimson,.57);
      bolts(.27,.63,.46,3.61,5,.14); bolts(-.74,6.54,.13,6.91,2,.14);
      tube(-.83,2.53,1.63,.39,ram);
    });
    panel(.44,-2.84,1.94,5.68,'#202934',.39,.18);
    glass(1.54,0,.59,2.54,false,3,true);
    stencil(.69,5.34,'05',.85,white,.62);
  }
  const shield=part(6.7,17,paintShieldShell,2.37);

  // Static, seeded contact stain. Keep the feathered edge, flecks and
  // dragged streaks on the ground, beneath both the equipment and the body.
  function groundStain(heavy) {
    const pool=heavy?'#0b0e12c2':'#140606b8', edge=heavy?'#161616a8':'#2b0909aa';
    const clear=heavy?'#15161900':'#27070700';
    at(1.02,-.72,-.53+rnd()*.48,()=>{
      ink.globalAlpha*=.82;
      ink.scale(1,.76);
      const p=[];
      for(let i=0;i<48;i++) {
        const a=TAU*i/48, r=4.93+.64*sin(a*3)+.42*cos(a*5)+rnd()*.87;
        p.push(r*cos(a),r*sin(a));
      }
      oval(0,0,6.7,6.7,stops(ink.createRadialGradient(0,0,.5,0,0,6.7),[pool,edge,clear]));
      poly(p,stops(ink.createRadialGradient(.31,0,.7,0,0,6.34),[pool,pool,edge,clear]));
      for(let i=0;i<14;i++) {
        const a=TAU*i/14, x=4.55*cos(a), y=4.55*sin(a), r=.52+rnd()*1.16;
        oval(x,y,r,r,stops(ink.createRadialGradient(x,y,0,x,y,r),[edge,clear]));
      }
      for(let i=0;i<28;i++) {
        const a=rnd()*TAU, d=4.18+rnd()*3.53, r=.066+rnd()**3*.27;
        oval(d*cos(a),d*sin(a),r*(1+rnd()),r,i%3?edge:pool);
      }
      for(let i=0;i<7;i++) {
        const x=2+rnd()*2.64,y=(rnd()-.5)*6;
        oval(x,y,2.43,.04+rnd()*.14,grad(x-2,y,x+2.43,y,clear,edge,clear));
      }
    });
  }
  function crackedShield() {
    paintShieldShell();
    for(const i of [0,2]) at(impactSites[i][0],impactSites[i][1],0,fractures[i].paint);
    groove([1.27,-1.13,1.9,-.17,1.24,.54,1.81,1.45,1.44,1.91,2.44,3.6],.15);
    groove([1.24,.54,.64,1.17,.87,1.84,.17,2.67],.12);
  }
  function droppedEnemyKit(type) {
    switch(type) {
      case 'grunt': at(-5.43,5.19,-.11,()=>enemyGun(type),.79); break;
      case 'runner': at(-3.49,4.52,.06,()=>enemyGun(type,true),.8); break;
      case 'shooter': at(-5.9,5.36,.069,()=>enemyGun(type),.8); break;
      case 'off': at(-5.36,5.42,-.13,()=>enemyGun(type),.8); break;
      case 'brute':
        at(-5.34,3.51,-.054,drumGun,.83);
        at(-5.12,-4.29,-.61,()=>{ ink.translate(-5.86,1.41); forearmShield(); },.78);
        break;
      case 'shd': at(.45,5.54,1.36,crackedShield,.9); break;
      case 'rpg': at(-1.59,7.34,.09,()=>launcher(false,false),.77); break;
      case 'manpads': at(-1.16,3.68,-.113,()=>launcher(true,false),.81); break;
      case 'mech': {
        ink.beginPath(); ink.moveTo(-3.47,-3.04);
        ink.bezierCurveTo(-8.91,-2.19,-7.96,6.91,-4.34,6.11);
        finish(null,'#182021',.43); finish(null,'#f38b30',.16);
        at(-4.46,6.11,-.17,()=>{ ink.translate(-3.42,-.87); torch(false); },.89);
        spanner(.66,6.57,-.27,5.26);
        break;
      }
      case 'mortar':
        at(-4.32,5.84,.21,()=>{ ink.translate(1.15,-6.4); mortarAmmo(); },.77);
        at(.66,6.13,-.23,()=>{
          ink.translate(-7.49,0);
          mortarBase(); mortarTube(true);
        },.94);
        break;
    }
  }
  function fallenPack(type) {
    switch(type) {
      case 'off': at(.78,-.49,.26,mantle,.8); break;
      case 'brute': case 'shd': at(-.62,-1.34,.34,juggernautPack,.68); break;
      case 'shooter':
        at(-1.44,-1.18,.31,()=>{
          oval(0,0,5.05,3.93,'#484a33',black,.17);
          leaves(0,0,4.96,3.81,39,2.13);
          leaves(.21,-.11,3.84,3.46,32,1.61);
        });
        break;
      case 'mech':
        at(-4.36,-3.87,-.84,()=>{ ink.translate(5.51,0); toolPack(); },.8);
        break;
      case 'grunt': case 'rpg': case 'manpads': case 'bomber':
        at(-1.04,-2.44,.31,()=>enemyRuck(type),.68);
        if(type==='rpg'||type==='manpads')
          at(-.39,-3.68,.23,()=>launcherSpares(type==='manpads'),.64);
        break;
    }
  }
  // Spine angle, head tilt, knee tuck, then the two resting glove positions.
  // The near hand follows the dropped kit, independent of torso rotation.
  const fallenPoses={
    grunt:  [-.08,-.27,  .04, -.71,-.24,  .21,4.12],
    runner: [-.19, .43,  .47,  .09,-.57, -.21,3.62],
    brute:  [ .07,-.33, -.26, -.33,-.04,  .17,4.77],
    shooter:[ .19, .34,  .26, -.94, .12,  .41,4.24],
    bomber: [-.14, .25, -.14,-1.66,-.43, 1.32,3.92],
    rpg:    [ .05,-.37,  .34, -.42,-.71,  .91,4.05],
    manpads:[-.12, .21, -.23, -.83, .04,  .18,4.11],
    mortar: [ .11,-.23,  .18, -.14,-.53,  .65,3.97],
    mech:   [-.17, .34,  .14, -.86,-.15, 1.17,4.16],
    off:    [ .13,-.26, -.19, -.46,-.74, -.12,4.03],
    shd:    [-.09, .31,  .24, -.42,-.57,  .38,4.56]
  };
  function paintEnemyCorpse(type) {
    const {col,heavy,runner,off,pat,w,h,rig,glove}=enemyKit(type);
    const [lean,tilt,bend,lx,ly,rx,ry]=fallenPoses[type], r=heavy?1.07:runner?.79:.91;
    groundStain(heavy);
    droppedEnemyKit(type);
    at(0,0,lean,()=>{
      fallenPack(type);
      tuckedLegs(col,pat,heavy,bend);
      at(-.27,.03,.09,()=>vest(col,w,h,pat,rig),runner?.73:.69);
      if(type==='bomber') {
        at(.18,-.14,.12,()=>chargeRig(true),.66);
        at(-.15,.05,-.14,()=>{ ink.translate(-6.86,0); demoPack(false); },.55);
      } else at(-.26,1.26,.09,()=>{
        pouch(-1.73,-.65,1.64,1.28,tone(rig,.09));
        pouch(.04,-.65,1.64,1.28,tone(rig,.19));
      },.71);
      // One forearm folds over the webbing, the other settles along the flank.
      arm(.72,2.42,rx,ry,r,col,pat,heavy,runner?-1.56:-1.89,heavy?3.54:3.01);
      arm(.89,-2.42,lx,ly,r,col,pat,heavy,-2.03,heavy?-3.36:-2.83);
      if(heavy) at(1.47,0,.105,()=>juggernaut(type==='shd'),.65);
      if(off) at(.95,0,.09,epaulettes,.66);
      fallenHand(lx,ly,.77,glove,-1);
      fallenHand(rx,ry,.43,glove,1);
      at(3.54,-.26,tilt,()=>{
        oval(.46,.33,runner?2.84:3.38,runner?2.8:3.43,'#06080882');
        enemyHead(type,pat);
      },heavy?.76:runner?.8:.74);
      armband(off?-.94:.05,heavy?-3.58:runner?-2.81:-3.07,runner?.81:.94);
    },heavy?1.065:runner?.93:1);
  }
  const enemyCorpses=Object.fromEntries(Object.keys(uniforms).map(type=>[type,
    part(18,18,()=>paintEnemyCorpse(type),8.75,8.5)]));
  // Each impact grows from a fixed point on the curved shield. All three
  // fracture patterns share the same lifetime, regardless of the hit ratio.
  const impactSites=[[1.27,-1.13],[.79,3.36],[.29,-5.36]];
  const fractures=impactSites.map(([x,y])=>part(3.8,5.46,()=>{
    const split=(x,y,X,Y)=>{
      const p=[x,y], dx=(X-x)/5,dy=(Y-y)/5;
      for(let j=1;j<5;j++) p.push(x+dx*j+(rnd()-.5)*.57,y+dy*j+(rnd()-.5)*.52);
      p.push(X,Y); line(p,'#101820',.22); line(p,'#dcf8ff',.087);
    };
    for(let i=0;i<7;i++) {
      const a=TAU*i/7;
      split(0,0,clamp(x+cos(a)*1.43,abs(y)>4?-.54:.14,abs(y)>4?1.46:2.51)-x,sin(a)*2.31);
    }
    oval(0,0,.32,.39,'#161e29',rim,.09);
  }));
  const aura=part(20,20,()=>{
    arc(0,0,8.77,0,TAU,'#ed432b62',.26);
    for(let i=0;i<8;i++) at(0,0,TAU*i/8,()=>{
      arc(0,0,9.17,-.21,.37,i%2?gold:'#f54436',.23);
      line([8.81,0,9.65,0],gold,.19);
      if(i%2===0) poly([8.18,0,8.77,-.45,8.77,.45],gold);
    });
  });
  const dust=part(13,7,()=>{
    for(let i=0;i<24;i++){
      const x=rnd()*10,y=(rnd()-.5)*5.4;
      oval(x,y,.32+rnd()*2.1,.09+rnd()*.26,grad(x-2,y,x+2,y,'#f4d9a500','#d4a66587'));
    }
  },2.51);

  function riotShield(c,e,t,flash) {
    const f=clamp((e.shd??e.max??1)/(e.max||1)), damage=1-f;
    if(f<=0) return;
    const front=sprite(shield,26);
    local(c,5.28,0); subX=5.28;
    if(!shadowBatched||preview) shade(c,front,.61,.47,.63);
    draw(c,front,0,0,flash);
    const pulse=.78+.22*sin(t*6.9);
    glow(c,cold,2.51,0,1.6,7.2,f*pulse*.8);
    for(let i=0;i<impactSites.length;i++) {
      const lines=sprite(fractures[i],38), spread=clamp((damage-i*.21)*2.08);
      if(!spread) continue;
      const [x,y]=impactSites[i], phase=(t*4.1+i*.41)%1;
      local(c,x,y,0,.26+.74*spread);
      c.globalAlpha*=clamp(spread*2); draw(c,lines); c.restore();
      const v=damage*spread*(1-phase)**3;
      if(v<.04) continue;
      glow(c,cold,x,y,2.67,2.33,v*1.4);
      for(let j=-1;j<=1;j++){
        const sa=j*1.15+sin(i+t*11), sx=x+cos(sa)*phase*6-sin(sa)*.15, sy=y+sin(sa)*phase*6+cos(sa)*.15;
        glow(c,white,sx,sy,.37+1.47*phase,.12,v*1.7,sa);
      }
    }
    subX=0; c.restore();
  }
  const enemyPorts={grunt:[13.55,.89],runner:[8.92,.82],brute:[14.37,3.34],
    shooter:[16.63,.81],rpg:[12.08,-2.09],manpads:[9.84,2.26],mortar:[13.31,0],off:[15.72,.76]};
  function enemy(c,e,type,x,y,a,k,t,p) {
    const s=sprite(footmen[type]), phase=e.wob??p?.stridePhase??0, flash=hit(e);
    const moving=e.moving??p?.moving, runner=type==='runner', heavy=type==='brute'||type==='shd';
    const age=t-(e.fl??-9), fired=age>=0&&age<.059, br=sin(t*2.42+phase);
    if(type==='off') {
      c.save(); c.rotate(t*.68); c.globalAlpha*=.83+.15*sin(t*4); draw(c,sprite(aura)); c.restore();
    } else if(runner&&moving) {
      c.save(); c.globalAlpha*=.49+.24*sin(t*11);
      if(preview) c.scale(.71,1);
      draw(c,sprite(dust),-15.13-1.22*sin(phase),0); c.restore();
    }
    if(!shadowBatched||preview) drop(c,s,a,k,.41);
    if(type!=='mortar') feet(c,phase,moving?(runner?3.02:2.18):0,runner?.84:heavy?1.09:.94,flash);
    c.translate(-flash*1.12-(p?.recoil||0)*.36,moving?.18*sin(phase*2):0);
    c.rotate(.08*flash*sin(phase*7)+.017*(moving?sin(phase):br));
    c.scale(1+(moving?.019*abs(sin(phase)):.009*br),1+.017*br);
    draw(c,s,0,0,flash);
    if(type==='shd') riotShield(c,e,t,flash);
    if(type==='bomber') {
      const f=.24+.76*max(0,cos(phase+t*15.8))**3;
      glow(c,hot,6.8,0,3.14,3.14,f); glow(c,hot,-4.28,0,1.53,1.56,.82*f);
      localLight(x,y,a,k,6.8,0,17,hot,.61*f);
    } else if(type==='shooter'||type==='off') {
      const u=type==='off'?7.28:8.26;
      glow(c,hot,u,-.51,2.25,1.71,.42+.27*sin(5.1*t+phase)); glint(c,u,-.59,t,.99);
    } else if(type==='mech') {
      const f=1+.18*sin(t*47)+.11*sin(t*81);
      glow(c,fire,10.79,-.55,2.18*f,.91,.87);
      glow(c,cold,10.21,-.55,1.71*f,.54,1);
      glow(c,white,9.95,-.55,1.07,.17,.96);
      localLight(x,y,a,k,10.4,-.55,12,cold,f*.31);
    } else if(heavy) glint(c,2.18,-.81,t,.81);
    if(fired&&enemyPorts[type]) {
      const [u,v]=enemyPorts[type];
      muzzle(c,u,v,heavy?1.09:.88);
      localLight(x,y,a,k,u,v,18,fire,.86);
    }
  }

  // The walker is a chassis, an independent mount and four linked legs.
  // Only segment endpoints move. The chrome rods telescope between pivots.
  const ROBO_ROLE={grunt:'rifle',runner:'rifle',brute:'rifle',shooter:'rail',rpg:'pod',manpads:'pod',
    bomber:'charge',mortar:'mortar',technical:'mg',apc:'mg',ifv:'cannon',mbt:'cannon',boss:'cannon',mlrs:'rack'};
  const ROBO_MZ={rifle:[10.4,3,.7],rail:[12.4,0,.8],pod:[5,-3.1,.9],mg:[12.4,0,1],cannon:[19.6,0,1.3],rack:[8,0,1.2]};
  const upper=part(7.8,3.4,()=>{
    tube(0,0,5.28,1.05,'#333d46');
    plate([.02,-.78,1.4,-1.22,3.97,-.86,4.76,.47,1.66,.99,.03,.64],'#737a78',.18,3,8);
    vent(1.32,-.46,1.91,.82,4,'#78868c');
    tube(3.91,0,.41,.97,'#9a292b');
    for(const x of [0,5.25]) { dome(x,0,1.09,'#515e6b'); dome(x,0,.69,steel); dome(x,0,.31,ram); }
  },1.27);
  const lower=part(5.4,2.37,()=>{
    tube(0,0,3.39,.73,'#394351');
    tube(.51,0,1.88,.57,'#82888a'); tube(2.12,0,.87,.68,'#242c34');
    line([.68,-.32,2.29,-.32],rim,.16);
    bolts(.81,.19,1.98,.19,3,.12);
    dome(3.36,0,.76,'#56616a');
  },.86);
  const piston=part(4.8,1.1,()=>{
    tube(0,0,4.26,.17,rim); tube(.02,0,2.23,.32,'#3a444d');
    tube(2,0,.31,.33,'#b88938'); dome(4.18,0,.29,steel);
  },.21);
  const claw=part(3.8,3.1,()=>{
    sides(()=>{
      plate([-.4,.29,.43,.21,2.25,.63,1.95,1.11,.39,.99,-.46,.78],'#454e58',.13);
      tube(1.37,.76,.71,.21,steel);
    });
    dome(0,0,.93,'#40464e'); dome(0,0,.48,steel); groove([-.18,.23,.18,-.24]);
  },1.18);
  function link(c,s,x,y,X,Y,len,flash) {
    local(c,x,y,atan2(Y-y,X-x)); c.scale(hypot(X-x,Y-y)/len,1);
    draw(c,s,0,0,flash); c.restore();
  }
  function legs(c,phase,moving,flash,pose) {
    const up=sprite(upper,28), lo=sprite(lower,32), ram=sprite(piston,32), foot=sprite(claw,34);
    const step=moving?sin(phase)*2.24:0, height=moving?cos(phase):0;
    // Use the animator's planted foot and knee positions when it has a
    // complete moving pose. Intel cards and the gallery supply just a phase.
    const joints=pose?.feetReady&&pose.legs?.length===4?pose.legs:null;
    for(let index=0;index<4;index++) {
      const i=index<2?-1:1, j=index%2?1:-1, leg=joints?.[index];
      const pair=-i*j, lift=leg?.lift??max(0,pair*height), swing=pair*step;
      const x=leg?.hx??i*3.61,y=leg?.hy??j*2.91;
      const X=leg?.fx??i*7.61+swing,Y=leg?.fy??j*(5.91+lift*.47);
      const u=leg?.kx??x+i*1.49+swing*.42,v=leg?.ky??j*(7.85+.91*lift);
      local(c,X,Y,i<0?PI:0,1+.12*lift);
      if(!shadowBatched||preview) shade(c,foot,.23*i,(.46+.73*lift)*i,.49-lift*.19);
      draw(c,foot,0,0,flash); c.restore();
      link(c,lo,u,v,X,Y,3.36,flash);
      link(c,up,x,y,u,v,5.25,flash);
      link(c,ram,x*.67+u*.33,y*.67+v*.33,u*.37+X*.63,v*.37+Y*.63,4.18,flash);
    }
  }
  const chassis=[false,true].map(heavy=>part(16.8,9.74,()=>{
    plate(mirror([-6.11,0,-6.01,2.04,-4.62,3.61,4.26,3.61,6.12,2.11,6.29,0]),
      '#485461',.3,3,26);
    panel(-5.71,-2.71,2.1,5.42,'#282f34',.48,.16); vent(-5.44,-1.99,1.78,3.98,5);
    plate(mirror([-3.91,0,-3.91,2.14,-2.21,2.92,2.38,2.88,4.76,1.43,5.04,0]),'#96815e',.27,2,32);
    panel(-2.21,-1.93,4.97,3.86,'#7e7356',.64,.2);
    tube(-3.61,0,1.97,.83,ram); vent(-1.58,-1.22,2.13,2.44,6,'#927e60');
    sides(()=>{
      panel(-4.11,2.61,7.95,1.03,'#566371',.21,.16);
      bolts(-3.86,3.07,3.48,3.07,7,.12);
      line([-3.21,.78,-3.21,3.46],crimson,.79); line([-2.71,.91,-2.71,3.48],rim,.12);
      plate([1.28,.18,2.69,.09,4.22,1.27,3.04,2.43,1.12,2.26],'#aa9163',.15,0,7);
      dome(2.21,1.52,.31,ram);
    });
    if(heavy) sides(()=>{
      for(const x of [-4.74,1.39]) {
        plate([x,2.61,x+2.38,2.34,x+3.62,3.16,x+3.42,4.08,x+1.23,4.46,x+.13,4.04],
          sand,.18,2,9);
        panel(x+.71,2.81,2.23,1.09,'#404850',.21,.12);
        vent(x+.93,2.98,1.81,.75,5);
        bolts(x+.51,3.93,x+2.98,3.93,4,.09);
      }
      line([-4.19,2.72,-3.93,4.08],crimson,.54);
      tube(-1.29,3.06,2.76,.35,ram); tube(-.78,3.06,1.28,.26,steel);
    });
    stencil(-1.59,1.96,heavy?'K-9':'K-7',.66,'#f3e8cc',0);
    plate(mirror([4.79,0,5.12,1.67,6.49,1.84,8.54,1.02,8.81,0]),'#34414c',.22,3,15);
    panel(6.23,-1.17,2.18,2.34,black,.46,.16);
    eye(7.61,0,.73,red);
    sides(()=>tube(5.83,1.38,1.42,.16,crimson));
  },7.17));

  function paintMount(role) {
    if(role==='rifle'||role==='mg') {
      const heavy=role==='mg', y=heavy?0:3, end=heavy?12.4:10.4;
      if(heavy) {
        panel(-7.59,-2.32,5.11,4.64,'#3f494e',.6,.23);
        vent(-6.83,-1.53,2.87,3.06,6); strap(-4.69,-2.11,-4.69,2.11,.71,crimson);
        dome(0,0,2.96,'#596571');
      }
      for(const d of [-1,1]) {
        const v=y+d*(heavy?.75:.58);
        tube(1.3,v,end-1.3,.39,'#4e5760');
        tube(end-1.23,v,1.23,.53,'#242b34');
        for(let i=0;i<4;i++) tube(3.19+i*.74,v,.38,.51,'#2d3438');
      }
      panel(-.91,y-1.31,4.24,2.62,'#3c454e',.32,.19);
      vent(-.51,y-.74,2.44,1.48,6); bolts(2.56,y-.9,2.56,y+.9,3,.12);
    } else if(role==='rail') {
      panel(-2.32,-1.08,5.08,2.16,ram,.38,.18); optic(-1.67,-1.54,3.79,cold);
      tube(1.16,0,11.21,.53,'#25323d'); line([2.6,0,12.19,0],cold,.26);
      for(let i=0;i<7;i++) tube(3.09+i*1.06,0,.41,.69,'#445463');
      tube(10.68,0,1.72,.68,'#2e363f'); tube(11.87,0,.21,.69,blue);
    } else if(role==='pod'||role==='rack') {
      const rack=role==='rack', x=rack?-6.41:-1.49, y=rack?0:-3.1, n=rack?4:3;
      const w=rack?14.16:6.27, h=rack?3.62:1.86, pitch=(2*h-.44)/n;
      panel(x,y-h,w,2*h,rack?'#4f5a60':'#454e3b',.38,.23);
      for(let i=0;i<n;i++) {
        const v=y-h+.22+pitch*(i+.5);
        tube(x+.2,v,w-.57,pitch*.46,rack?'#52616a':'#616c45');
        oval(x+w-.34,v,.46,pitch*.51,steel,black,.12);
        oval(x+w-.26,v,.36,pitch*.42,black);
        oval(x+w-.18,v,.18,pitch*.21,crimson);
      }
      for(const u of [x+.69,x+w*.67]) {
        panel(u,y-h,.61,2*h,'#343e45',.16,.09); bolts(u+.31,y-h+.36,u+.31,y+h-.36,4,.1);
      }
      strap(x+w*.33,y-h,x+w*.33,y+h,rack?.91:.39,crimson);
    } else if(role==='charge') {
      dome(-2.2,0,2.19,'#8d4327');
      arc(-2.2,0,1.69,0,TAU,black,.25);
      strap(-4.17,0,-.14,0,.61,gold); eye(-2.2,0,.61,red);
    } else if(role==='mortar') {
      dome(-2.6,0,2.21,'#32383e');
      arc(-2.6,0,1.68,0,TAU,steel,.17);
      tube(-2.67,0,4.51,1.06,'#39423d');
      tube(.36,0,1.46,1.41,'#22282b');
      oval(1.61,0,.92,1.22,steel,black,.15); oval(1.78,0,.69,1,black);
    } else {
      dome(0,0,3.79,'#59636a');
      panel(-2.88,-2.31,6.41,4.62,'#776f55',.94,.22);
      vent(-2.49,-1.9,2.03,1.56,5); dome(-1.16,1.13,1.19,'#464e56');
      tube(1.17,0,18.43,.83,'#4e5963'); tube(1.17,0,5.12,1.41,ram);
      for(const x of [2,3.21,4.42,6.03,9.32,15.72]) tube(x,0,.52,x<6?1.46:.97,'#30373c');
      tube(16.34,0,3.26,1.14,'#303941');
      for(let i=0;i<3;i++) vent(16.61+i*.86,-.69,.51,1.38,2);
      line([-.43,2.03,2.01,2.03],crimson,.42);
    }
  }
  const mounts={
    rifle:part(12.5,3.5,()=>paintMount('rifle'),1.5,-1.25),
    rail:part(16,4,()=>paintMount('rail'),3,2.66),
    pod:part(8,4.6,()=>paintMount('pod'),2.12,5.4),
    charge:part(5.4,5.4,()=>paintMount('charge'),4.9),
    mortar:part(8.4,5.4,()=>paintMount('mortar'),5.32),
    cannon:part(25,8.5,()=>paintMount('cannon'),4.63),
    mg:part(21.5,7,()=>paintMount('mg'),8.34),
    rack:part(15.7,8.4,()=>paintMount('rack'),7.12)
  };
  const sensor=part(3.6,2.5,()=>{
    panel(-1.86,-.94,3.05,1.88,'#28313b',.49,.16);
    eye(0,0,.71,red);
  },2.08);
  function walker(c,e,x,y,a,k,t,p) {
    const heavy=e.robo===2, role=ROBO_ROLE[e.type]||(heavy?'cannon':'rifle');
    const S=heavy?1.55:1, moving=e.moving??p?.moving, phase=(e.wob??p?.stridePhase??0)*(heavy?.5:1);
    const flash=hit(e), bob=moving?.15*sin(2*phase):.05*sin(2.1*t);
    const age=t-(e.fl??-9), kick=max(clamp(p?.barrelRecoil??p?.recoil??0),age>=0?clamp(1-age/.19)**2:0);
    const s=sprite(chassis[+heavy],24), gun=sprite(mounts[role],23);
    c.save(); c.scale(S,S);
    if(!shadowBatched||preview) drop(c,s,a,k,.52);
    legs(c,phase,moving,flash,p);
    draw(c,s,bob,0,flash); c.restore();
    const travel=bob*S-(role==='cannon'?1.41:.51)*kick;
    if(!shadowBatched||preview) shade(c,gun,travel+.31,.54,.55);
    draw(c,gun,travel,0,flash);
    // Relocate the optical pod to the side of a centerline barrel.
    const center=role==='rail'||role==='mg'||role==='cannon';
    const u=(7.61+bob)*S,v=center?-1.36*S:0;
    if(center) {
      local(c,u,v,0,S); draw(c,sprite(sensor,26),0,0,flash); c.restore();
    }
    const pulse=.64+.28*sin(t*6.8+phase);
    glow(c,hot,u,v,2.34*S,1.71*S,pulse);
    glow(c,hot,u,v,3.14*S,.23*S,.66*pulse);
    localLight(x,y,a,k,u,v,15*S,hot,pulse*.46);
    if(role==='charge') glow(c,hot,-2.2,0,3.63,3.42,.6+.4*sin(t*16));
    if(role==='rail') glow(c,cold,8.62,0,4.26,.61,.42);
    if(age>=0&&age<.06&&ROBO_MZ[role]) {
      const [mx,my,scale]=ROBO_MZ[role], rail=role==='rail';
      muzzle(c,mx,my,scale,rail?1:0);
      localLight(x,y,a,k,mx,my,26*S,rail?cold:fire,1.12);
    }
  }
  function drawEnemyInfCustom(e,x,y,c) {
    if(!active()) return false;
    const type=e.el==='off'||e.el==='shd'?e.el:e.mech?'mech':e.type;
    if(!e.robo&&!Object.hasOwn(footmen,type)) return false;
    const a = api.eHd ? api.eHd(e, x, y) : (e.hd ?? Math.atan2(-y, -x));
    const k=(e.r||6)/6*(e.robo===2?.82:1), p=V.anim?.getEnemyPose?.(e);
    setFrame(x,y,a,k);
    local(c,x,y,a,k);
    if(e.robo) walker(c,e,x,y,a,k,now(),p);
    else enemy(c,e,type,x,y,a,k,now(),p);
    c.restore(); return true;
  }

  // AAA collapsed charred quadruped walker wrecks + infantry corpse renderer.
  function walkerWreckPart(heavy,role) {
    const S=heavy?1.55:1;
    return part(heavy?44:28,heavy?34:23,()=>{
      // Splayed collapsed spider legs folded flat on the ground
      at(0,0,0,()=>{
        for(let idx=0;idx<4;++idx) {
          const i=idx<2?-1:1, j=idx%2?1:-1;
          const hx=i*3.4, hy=j*2.7;
          const kx=hx+i*(2.1+(idx===1?.8:-.3)), ky=j*(6.9+(idx===2?.9:-.5));
          const fx=i*(7.4+(idx===0?-1.1:.6)), fy=j*(5.4+(idx===3?1.2:-.7));
          rod(hx,hy,kx,ky,.95,'#353c43');
          rod(kx,ky,fx,fy,.72,'#282e34');
          dome(kx,ky,.95,'#3e464e');
          at(fx,fy,i<0?PI+.25:-.2,()=>dome(0,0,.85,'#252a2f'));
        }
        // Main armored carapace (matching live chassis)
        plate(mirror([-6.11,0,-6.01,2.04,-4.62,3.61,4.26,3.61,6.12,2.11,6.29,0]),'#384048',.28,3,22);
        panel(-5.71,-2.71,2.1,5.42,'#1e2328',.48,.16); vent(-5.44,-1.99,1.78,3.98,5);
        plate(mirror([-3.91,0,-3.91,2.14,-2.21,2.92,2.38,2.88,4.76,1.43,5.04,0]),'#59503d',.24,2,24);
        sides(()=>line([-3.21,.78,-3.21,3.46],'#6e1b20',.72));
        // Dead cracked black optical sensor eye (power off)
        plate(mirror([4.79,0,5.12,1.67,6.49,1.84,8.54,1.02,8.81,0]),'#262d34',.2);
        oval(7.61,0,.78,.78,'#0a0c0e','#404850',.12);
      },S);
      // Knocked-askew role weapon mount
      at(-.6,.4,.22,()=>paintMount(role));
      // Charred soot & battle scorch overlay
      ink.save(); ink.globalCompositeOperation='source-atop';
      box(-26,-20,52,40,'rgba(12,11,10,.56)');
      wear(-14*S,-10*S,28*S,20*S,48);
      ink.restore();
    },heavy?18:11.5,heavy?17:11.5,heavy);
  }
  function drawCorpseCustom(c,t,life,fade,px,ctx) {
    ctx=ctx||api.ctx;
    if(!active()||!c||!ctx) return false;
    if((c.veh||c.boss)&&!c.robo) return false;
    const a=c.a||0, k=(c.r||6)/6;
    if(c.robo) {
      const heavy=c.robo===2;
      const wFade=heavy?fade:min(fade,1-max(0,t-1.2)/.6);
      if(wFade<=0) return true;
      const role=Object.hasOwn(mounts,c.wp)?c.wp:ROBO_ROLE[c.type];
      const parts=walkerWrecks[+heavy], spr=sprite(parts[role]||parts[heavy?'cannon':'rifle']);
      local(ctx,c.x,c.y,a,k*(heavy?.82:1));
      ctx.globalAlpha*=wFade;
      drop(ctx,spr,a,1,.45);
      draw(ctx,spr);
      ctx.restore(); return true;
    }
    const hvt=c.el||c.hvt;
    const type=(hvt==='off'||hvt==='shd')?hvt:c.mech?'mech':c.type;
    if(!Object.hasOwn(enemyCorpses,type)) return false;
    if(fade<=0) return true;
    // The impact moves both silhouettes together. Ease the slide out early,
    // then settle the pose with complementary smoothstep weights.
    const u=min(1,max(0,t)/.24), ease=1-(1-u)**3, blend=u*u*(3-2*u);
    const turn=(c.sp||0)*ease*.38, alpha=ctx.globalAlpha*fade;
    local(ctx,c.x,c.y,a,k);
    ctx.translate(-ease*2.4,0); ctx.rotate(turn);
    if(u<1) {
      const stand=sprite(footmen[type]);
      ctx.globalAlpha=alpha*(1-blend);
      drop(ctx,stand,a+turn,k,.41,1-.8*ease);
      draw(ctx,stand);
      if(type==='shd') draw(ctx,sprite(shield),5.28);
    }
    if(u>0) {
      const dead=sprite(enemyCorpses[type]);
      ctx.globalAlpha=alpha*blend;
      drop(ctx,dead,a+turn,1,.35,.19);
      draw(ctx,dead);
    }
    ctx.restore(); return true;
  }

  // Air drops. The canopy is normalized to a radius of sixteen art units.
  // The vent is a real opening with a bound inner lip and crossing tapes.
  const canopy=part(33.6,33.6,()=>{
    for(let i=0;i<12;i++) {
      const a=(i+.5)*TAU/12, col=i%2?'#ae9969':'#cfbd8d';
      const fabric=tone(col,-.045-.15*cos(a-.85));
      at(0,0,a,()=>{
        function gore() {
          ink.beginPath(); ink.moveTo(1.94,-.52);
          ink.lineTo(14.69,-3.94); ink.quadraticCurveTo(17.29,0,14.69,3.94);
          ink.lineTo(1.94,.52); ink.closePath();
        }
        gore(); finish(grad(0,-4,0,4,tone(fabric,-.47),fabric,tone(fabric,.18),fabric,tone(fabric,-.46)),'#423825',.21);
        ink.save(); ink.clip();
        box(1,-4.5,16,9,grad(2,0,16,0,'#251e146e','#ffeeb820','#fffacd38','#3f2f1340','#2f230e8c'));
        for(let j=0;j<4;j++) {
          const x=4.56+2.54*j, y=x*.27;
          ink.beginPath(); ink.moveTo(x,-y); ink.quadraticCurveTo(x+.69,0,x,y); finish(null,'#362c184c',.079);
        }
        for(let j=0;j<5;j++){
          const y=(rnd()-.5)*6.2;
          line([14.08-rnd()*1.44,y*.8,15.72,y],j%2?'#fff9cd54':'#37302352',.08);
        }
        wear(2,-4,14,8,26); ink.restore();
        line([2,-.53,14.69,-3.94],'#5d4d32',.22);
        line([2,-.41,14.54,-3.75],'#fff7d6be',.12);
        ink.beginPath(); ink.moveTo(14.69,-3.94); ink.quadraticCurveTo(17.29,0,14.69,3.94);
        finish(null,'#473e28',.48);
        ink.beginPath(); ink.moveTo(14.51,-3.86); ink.quadraticCurveTo(16.93,0,14.51,3.86);
        finish(null,'#dfd6a6',.15);
        for(let j=0;j<16;j++) {
          const y=-3.71+j*.46;
          line([15.39-.085*y*y,y,15.39-.085*(y+.19)**2,y+.19],'#fff5ca',.097);
        }
        panel(14.18,-4.15,.83,.55,'#7a6843',.15,.09);
      });
    }
    arc(0,0,2.16,0,TAU,'#3e3423',.63); arc(0,0,2.49,0,TAU,'#fcf1c8',.16);
    oval(0,0,1.93,1.93,'#101611bd');
    for(let i=0;i<3;i++) at(0,0,PI*i/3,()=>line([-2,0,2,0],'#837450',.13));
    arc(0,0,11.27,3.55,4.55,'#fff7ca47',1.81);
  },16.8,16.8,true);
  const risers=part(32,27,()=>{
    for(const d of [-1,1]) {
      ink.save(); ink.scale(d,1);
      for(let i=0;i<4;i++){
        const a=.15+i*.34, x=15.41*cos(a), y=15.41*sin(a);
        const p=[x,y,3.32+i*.23,20.13,2.28,23.32];
        line(p,'#251f16ed',.41); line(p,'#f5ead0',.19);
      }
      strap(3.66,20.06,2.46,24.14,.49,'#75634c',true);
      ink.restore();
    }
  },16,0);
  const jumper=part(15.1,12.5,()=>{
    sides(()=>{
      rod(.73,1.56,3.98,2.31,.93,'#574e35');
      tube(3.81,2.29,2.24,.89,'#2a2523');
      arm(-.09,2.49,-3.14,3.34,.81,'#9b8058',2);
      hand(-3.17,3.34,'#775340',1);
    });
    vest('#95744d',2.72,3.31,2,'#544633');
    strap(-2.4,-3.31,3.32,1.36,.54,'#c4ab6f',true);
    strap(-2.4,3.31,3.32,-1.36,.54,'#c4ab6f',true);
    tube(-3.41,3.08,10.49,.31,'#292928'); panel(1.36,2.61,3.32,1.01,'#433127');
    coveredHelm('#786743',2,2.17,false); armband(.28,-3.31,.61);
  });
  const crumple=part(33.2,12.4,()=>{
    for(let i=0;i<12;i++){
      const x=-14.04+i*2.53, y=sin(i*1.74)*1.1, r=3.1+1.26*rnd();
      at(x,y,-.24+.41*rnd(),()=>{
        const p=[-1.52,-r+.44,-.21,-r,1.58,-r+.46,1.27,-.47,1.64,r*.68,.41,r,-1.51,r-.44,-1.21,.09];
        poly(p,grad(-1.57,0,1.57,0,'#51452e','#b8a775','#d2bd8b','#83734e','#574b35'),'#403b26',.18);
        groove([-.49,-r+.61,.4,-1.73,-.68,.09,-.04,1.21,-.71,r-.73],.17);
        stitches(-1.16,r-.59,.74,r-.21,'#fff5c7',5);
      });
    }
    line([-15.51,-1.89,-11.81,.21,-5.74,-1.01,.14,1.11,4.12,-.43,10.81,.86,14.61,.18],'#65553a',.31);
  });
  const spentLines=part(32,20,()=>{
    for(let i=0;i<7;i++) {
      const x=-13+i*4.37;
      line([x,1.36,x*.76+sin(i),6+i%3,x*.4-1.04,10.41,x*.13,15.22],'#e4d4a6cf',.16);
    }
  },16,0);
  function descending(c,e,t) {
    const a=.17*sin(t*1.79+(e.wob||0)), flash=hit(e);
    c.rotate(a);
    const top=sprite(canopy);
    if(preview) shade(c,top,.98,1.51,.47);
    draw(c,sprite(risers));
    local(c,0,24.29,PI*.5-a*.53);
    draw(c,sprite(jumper),0,0,flash); c.restore();
    draw(c,top,0,0,flash);
    glow(c,'#fff8de',-5.46,-6.24,7.21,5.86,.13);
  }
  function drawChuteCustom(e,c) {
    if(!active()||!(e.chute>0||e.landT>0)) return false;
    const R=(e.r||7)*2.3;
    if(e.chute>0) {
      const k=e.chute/(e.chuteMax||2.1), alt=k*70, z=1+.5*k;
      local(c,e.x+alt*.45,e.y+alt*.55);
      c.scale(.95*R/16,.85*R/16); shade(c,sprite(canopy),0,0,.32-.14*k); c.restore();
      local(c,e.x,e.y,0,z*R/16);
      descending(c,e,now()); c.restore();
      if(e.hp<e.max) {
        const w=R*1.6, px=1/(api.sc||1), bh=max(2.5,1.5*px), y=e.y-R*z-bh-2*px;
        c.save(); c.fillStyle='#000'; c.fillRect(e.x-w/2,y,w,bh);
        c.fillStyle='#6c4'; c.fillRect(e.x-w/2,y,w*clamp(e.hp/e.max),bh); c.restore();
      }
    } else {
      const a=atan2(e.y,e.x), f=clamp(e.landT/.7), fold=sprite(crumple);
      local(c,e.x+cos(a)*R,e.y+sin(a)*R,a+PI/2,R/16);
      c.globalAlpha*=f*(2-f); c.scale(.7+.3*f,1);
      draw(c,sprite(spentLines)); shade(c,fold,.41,.63,.46); draw(c,fold); c.restore();
    }
    return true;
  }

  // A disc includes the swept blade sectors, tracking arcs and the shaft.
  // Spin before foreshortening so a pusher stays edge-on at every angle.
  function blades(n) {
    return part(18.5,18.5,()=>{
      oval(0,0,8.88,8.88,'#cde4f022','#111822b0',.21);
      arc(0,0,8.08,0,TAU,'#e5e8ce53',.15);
      for(let i=0;i<n;i++) at(0,0,i*TAU/n,()=>{
        for(let j=0;j<8;j++) {
          ink.beginPath(); ink.moveTo(0,0);
          ink.arc(0,0,8.55,-.83+j*.098,.04); ink.closePath();
          finish('#101b2811');
        }
        poly([.11,-.22,6.48,-.71,8.67,-.26,8.45,.31,4.8,.54,.02,.16],'#0b131eb2');
        line([1.33,.07,6.13,.18,8.42,.11],'#e2eef48e',.13);
        arc(0,0,8.48,-.69,.06,'#ebedcf9f',.26);
        arc(0,0,6.76,-.42,.02,'#adc3d979',.15);
        box(7.71,-.34,.46,.65,'#ffe69e');
      });
      dome(0,0,1.29,'#424c55'); dome(0,0,.54,steel);
    });
  }
  const triRotor=blades(3), quadRotor=blades(4);
  function rotor(c,s,x,y,r,a,squash=1) {
    c.save(); c.translate(x,y); c.scale(squash*r/8.88,r/8.88); c.rotate(a);
    draw(c,s); c.restore();
  }
  const engines=[-19,-9,9,19];
  function nacelle(y) {
    at(0,y,0,()=>{
      poly([8.1,-1.26,1.21,-1.17,-.69,.57,7.12,1.91],'#131e1b70');
      tube(3.74,0,10.46,1.27,'#48514a');
      tube(7.22,0,8.76,1.79,'#596054');
      tube(13.75,0,1.98,1.63,'#2e3738');
      tube(15.41,0,.51,1.46,'#97a5a2');
      tube(15.83,0,1.94,.83,'#424e53');
      vent(9.6,-.82,2.24,1.58,6,'#6b7167');
      for(const u of [7.83,12.67,13.52]) groove([u,-1.62,u,1.62],.15);
      bolts(8.07,-1.33,13.87,-1.33,9);
      wear(7.33,-1.47,8,2.82,18);
      tube(4.2,0,1.56,.82,'#383631'); oval(4.27,0,.41,.78,black,steel,.12);
    });
  }
  const transport=part(56,70,()=>{
    sides(d=>{
      foil(2.37,33,13.61,8.93,.42,2.71,d<0?'#656e5b':'#545e4e',8,5);
      foil(2.07,13.32,-14.08,-17.28,-24.98,-21.34,'#525c50',4,5);
      for(const [x,y,w,h] of [[2.67,28.82,6.59,1.92],[-21.91,10.29,5.29,1.48]]) {
        box(x,y,w,h,'#af2328'); box(x,y-.55,w,.24,'#edc894');
        line([x+.39,y+.24,x+w-.36,y+.24],'#f45843',.16);
      }
      crest(6.01,25.47,1.82,crimson);
      panel(4.7,32.18,2.61,1.21,'#354143',.33,.12);
      eye(6,33,.56,d<0?red:green);
      for(let i=0;i<5;i++) tube(-.61+i*.38,5.81+i*4.83,3.65,.24,'#61685c');
    });
    for(const y of engines) nacelle(y);
    body([-24.9,0,-24.1,2.87,-19.41,3.35,-13.01,3.94,-8.4,4.23,-2.09,4.26,5.73,4.26,
      11.89,4.19,16.38,4.05,19.02,3.69,21.19,2.88,22.93,1.47,23.24,0],4.3,'#68745f',5);
    sides(()=>{
      for(let i=0;i<5;i++){
        const u=-11.72+4.82*i;
        panel(u,2.2,2.64,1.51,'#59634f',.27,.11);
        groove([u+.32,3.26,u+2.21,3.26],.1);
        bolts(u+.31,2.47,u+2.31,2.47,4,.077);
      }
      tube(-7.52,3.84,13.28,.42,'#505b4a');
      tube(-1.24,4.17,8.93,.78,'#495547');
      for(let i=0;i<3;i++) oval(13.16+i*1.42,2.84,.38,.48,'#11242e',steel,.09);
      line([-16.07,3.11,-4.23,3.68,5.49,3.68],'#d2cca2a8',.13);
    });
    panel(1.61,-2.06,8.1,4.12,'#646e58',.83,.13);
    vent(2.21,-1.21,2.31,2.42,7,'#7e8873');
    stencil(7.04,0,'41',2.15,'#d7d6bd');
    panel(10.71,-1.51,2.37,3.02,'#474e47',.51,.18);
    dome(11.83,0,.92,'#84917f');
    glass(18.58,0,2.13,3.11,false,4,true);
    groove([16.43,-2.47,17.04,0,16.43,2.47],.21);
    arc(19.21,0,3.17,-.81,.81,'#303837',.27);
    // Cutaway of the open aft bay and the hinged ribbed ramp.
    plate([-27.33,-2.81,-19.46,-3.06,-15.13,-2.71,-15.13,2.71,-19.46,3.06,-27.33,2.81],
      '#282f32',.29,0,17);
    box(-26.74,-2.46,10.94,4.92,grad(-26.8,0,-15.8,0,'#4b4e47','#2f2521','#8b2b1d','#180f0f'));
    for(let j=0;j<10;j++) tube(-26.29,-2.17+j*.48,6.71,.17,'#695e53');
    sides(()=>{
      line([-27.02,2.53,-21.22,2.66,-15.32,2.53],'#b5a38a',.25);
      for(let j=0;j<4;j++) {
        const x=-19.37+j*1.14;
        panel(x,1.37,.86,.91,'#602920',.13); eye(x+.42,2.03,.23,red);
      }
      rod(-26.11,2.78,-18.38,3.36,.16,steel);
    });
    groove([-20,-2.71,-20,2.71],.32);
    plate([-17.13,-.41,-16.28,-.94,-11.87,-.83,-6.11,0,-15.93,.96,-17.13,.64],'#414b41',.19);
    box(-15.21,-.83,1.17,1.64,crimson);
    line([-16.63,-.16,-10.04,-.16],steel,.13);
    stencil(-6.66,0,'VX  04',1.39,'#dfdecc',0);
  },28.64,35,true);
  function cargo(c,x,y,a,t) {
    const s=sprite(transport), props=sprite(quadRotor,12);
    if(preview) shade(c,s,-1.43,1.32,.56);
    draw(c,s);
    for(const v of engines) rotor(c,props,17.06,v,4.47,t*37+v,.27);
    glow(c,hot,-18.37,0,7.11,3.64,.74+.05*sin(t*14.1));
    glow(c,fire,-19.26,0,4.53,1.21,.36);
    glint(c,18.63,-.72,t,1.55);
    const f=.1+.9*max(0,cos(t*4*PI))**7;
    for(let d=-1;d<=1;d+=2) {
      const col=d<0?hot:green;
      glow(c,col,6,d*33,3.12,3.13,f);
      glow(c,white,6,d*33,1.32,.76,f);
      localLight(x,y,a,1.5,6,d*33,23,col,.71*f);
    }
  }
  function drawTransportCustom(T,c) {
    if(!active()||T.t<0) return false;
    const [x,y]=api.transPos?api.transPos(T):[0,0], k=1.5, TRANS_ALT=90, a=T.a||0;
    local(c,x+TRANS_ALT*.55,y+TRANS_ALT*.7,a,k); shade(c,sprite(transport),0,0,.26); c.restore();
    local(c,x,y,a,k); cargo(c,x,y,a,now()); c.restore(); return true;
  }

  // Coastal craft. The same steel well is visible between the ranks in the
  // loaded state, and all the way through to the hinge when the ramp drops.
  const wake=part(46,24,()=>{
    poly([0,-4.41,-44,-9.82,-44,9.82,0,4.41],grad(0,0,-44,0,'#edfefe9e','#bce7f041','#b4d9f200'));
    sides(()=>{
      for(let i=0;i<110;i++) {
        const f=rnd(), x=-f*41, y=4.33+f*5.26+(rnd()-.45)*2.24;
        ink.globalAlpha=(1-f)*.89;
        line([x,y,x-1.22,y+.31,x-2.86-rnd(),y+.34+rnd()],'#dcfaff',.13+rnd()*.43);
        oval(x,y-1.47-rnd()*3.42,.28+rnd()*.93,.08+rnd()*.29,'#d0eff6da');
      }
      ink.globalAlpha=1;
    });
  },45);
  function deckGun() {
    dome(-9.77,5.13,1.23,'#3c484b');
    at(-9.89,5.16,.21,()=>{
      tube(.21,0,6.43,.24,'#282f33');
      tube(1.54,0,2.32,.36,'#464c50');
      tube(5.96,0,.84,.36,black);
      panel(-1.24,-.6,3.38,1.2,'#303638',.23,.13);
      vent(-.62,-.38,1.8,.76,5);
      panel(-.49,-1.62,1.89,1.02,'#605e3f',.14,.1);
      belt(.57,-.91,2);
    });
  }
  function landingArt(st) {
    const down=st==='D';
    plate(mirror([-17.14,0,-17.12,4.79,-14.92,6.66,12.86,6.66,17.16,5.18,17.22,0]),
      '#607074',.32,3,76);
    panel(-13.81,-5.23,28.71,10.46,'#303c3e',.61,.32);
    for(let i=0;i<24;i++) {
      const x=-12.41+i*1.12;
      box(x,-4.96,.84,9.92,grad(x,0,x+.84,0,'#66716a','#465152','#364141'));
      bolts(x+.36,-4.26,x+.36,4.26,3,.085);
    }
    sides(()=>{
      plate([-16.54,4.61,14.84,4.71,16.91,5.04,12.68,6.66,-14.89,6.66],
        '#6a787c',.23,0,34);
      tube(-14.49,5.92,27.77,.39,'#727f82');
      for(let i=0;i<15;i++) {
        const x=-14.41+1.91*i;
        groove([x,4.93,x,6.51],.14); bolts(x+.29,5.19,x+.29,6.24,2,.087);
      }
      box(7.44,4.91,1.71,1.58,crimson); box(9.56,4.91,.37,1.58,'#eee2c5');
      for(const u of [-14.66,11.24]) {
        tube(u,5.57,2.21,.28,'#394548'); dome(u+.37,5.57,.27,steel); dome(u+1.82,5.57,.27,steel);
      }
      if(st!=='L') {
        for(let j=0;j<5;j++) {
          const u=-10.82+j*5.22;
          panel(u,3.04,1.63,1.4,'#354141',.29,.12); arc(u+.81,3.76,.41,0,TAU,steel,.12);
        }
      }
    });
    if(st==='L') for(let i=0;i<5;i++) for(let j=-1;j<=1;j++) {
      const x=-9.56+i*4.51+(j?0:1.03), y=j*3.16;
      at(x,y,(rnd()-.5)*.32,()=>{
        panel(-1.98,-1.41,3.31,2.82,'#6c5e43',.61,.19);
        tube(.47,1.08,3.24,.2,'#191f1d'); panel(.79,.76,1.33,.66,'#343736',.13,.08);
        tube(-.69,-1.23,1.13,.32,crimson);
        dome(.04,0,1.28,i%2?'#6d6844':'#807752');
        arc(.04,0,.99,0,TAU,'#342e1ebf',.15);
        line([.32,-.91,.11,-.36,.39,.51],'#c7bb8d88',.14);
      });
    }
    panel(-17.13,-4.51,5.16,9.02,'#4b595e',.91,.24);
    panel(-16.43,-3.89,3.96,7.78,'#6c797a',.52,.16);
    glass(-13.47,0,.79,3.23,false,4,true);
    vent(-16.06,-3.37,1.29,2.24,4);
    dome(-15.27,2.41,.89,'#404c54'); dome(-15.29,2.43,.5,'#829197');
    dome(-15.45,0,.96,'#434c50'); rod(-15.63,0,-18.41,-1.46,.16,steel);
    at(-15.53,0,-.31,()=>panel(-.34,-2.06,.68,4.12,steel,.18,.11));
    sides(()=>deckGun());
    if(down) {
      plate([15.71,-5.18,27.12,-5.8,27.12,5.8,15.71,5.18],'#718084',.26,0,79);
      for(let i=0;i<11;i++) {
        const x=16.74+i*.92;
        box(x,-4.99,.57,9.98,grad(x,0,x+.57,0,'#313f44','#9eacaf','#575e62'));
      }
      sides(()=>{
        rod(16.11,5.12,26.94,5.57,.26,steel);
        for(let i=0;i<16;i++) oval(14.83+i*.61,5.47-.79*sin(PI*i/15),.45,i%2?.25:.15,null,'#1f282a',.14);
        for(let i=0;i<4;i++) panel(17.21+i*2.66,2.41,.55,1.39,'#424a4e',.12,.09);
      });
    } else {
      panel(12.83,-5.54,4.31,11.08,'#596b71',.4,.27);
      for(let j=0;j<6;j++) tube(13.13,-4.41+1.76*j,3.54,.46,'#7a888a');
      panel(14.29,-5.26,.91,10.52,'#444f55',.14);
      bolts(14.76,-4.69,14.76,4.69,8,.13); box(15.91,-5.2,.79,10.41,crimson);
    }
    for(let i=-2;i<=2;i++) at(15.97,i*2.17,PI/2,()=>tube(-.8,0,1.6,.31,steel));
  }
  const craft={L:part(38,17,()=>landingArt('L'),19.34,8.5,true),E:part(38,17,()=>landingArt('E'),19.34,8.5,true),
    D:part(48,17,()=>landingArt('D'),19.43,8.5,true)};
  function landing(c,st,spray,reverse,t,flash) {
    if(spray) {
      const trail=sprite(wake,9);
      c.save(); if(reverse) c.scale(-1,1);
      c.translate(-16.81,0);
      for(let j=0;j<2;j++) {
        const phase=t*7.41+j*PI;
        c.save(); c.scale((preview?.32:.94)+.09*sin(phase),.98+.08*cos(phase));
        c.globalAlpha*=.58+.24*cos(phase); draw(c,trail,0,.62*sin(phase)); c.restore();
      }
      c.restore();
    }
    const s=sprite(craft[st]);
    shade(c,s,.31,.71,.41); draw(c,s,0,0,flash); glint(c,-13.43,-.49,t,.72);
  }
  function drawLCCustom(e,x,y,c) {
    if(!active()) return false;
    const a=atan2(-y,-x), st=e.lc===2?'D':e.load>0?'L':'E';
    setFrame(x,y,a,1);
    local(c,x,y,a);
    landing(c,st,e.moving&&api.seaIn&&api.seaIn(x,y)>-4,e.lc===3,now()+(e.wob||0),hit(e));
    c.restore(); return true;
  }

  // X frames share their four motor stations. The gallery companion uses a
  // miniature blue optical package in place of the hostile center section.
  const motors=[[-4.2,-4.2],[-4.2,4.2],[4.2,-4.2],[4.2,4.2]];
  function quadArt(heavy,escort) {
    for(const [x,y] of motors) {
      at(0,0,atan2(y,x),()=>{
        const h=heavy?.89:.64;
        plate([0,-h,5.63,-h*.94,6.08,0,5.63,h*.94,0,h],'#303742',.17);
        for(let j=0;j<11;j++) {
          const u=1.66+j*.36;
          line([u-.21,-h*.74,u+.14,0,u-.21,h*.69],'#89929994',.11);
          line([u+.19,-h*.74,u-.16,0,u+.19,h*.69],'#070c11a6',.076);
        }
        if(heavy) {
          panel(1.75,-.61,3.48,1.22,'#535e69',.26,.11);
          for(let j=0;j<2;j++) line([2.94+j*.69,-.48,3.29+j*.69,0,2.94+j*.69,.48],crimson,.27);
        }
      });
      if(heavy) {
        arc(x,y,3.16,0,TAU,black,.69);
        arc(x,y,3.13,0,TAU,'#65717e',.36);
        const a=atan2(y,x);
        arc(x,y,3.16,a-1.01,a+1.01,'#85929d',.62);
        arc(x,y,3.16,a-.4,a+.4,crimson,.61);
        for(let i=0;i<3;i++) at(x,y,a+TAU*i/3,()=>tube(.8,0,2.36,.16,'#344451'));
      }
      dome(x,y,1.21,'#242a31'); arc(x,y,.94,0,TAU,escort?cold:'#c07b43',.18);
      for(let j=0;j<8;j++) at(x,y,j*PI/4,()=>tube(.67,0,.49,.103,steel));
      dome(x,y,.59,'#5c6872');
    }
    if(escort) {
      plate(mirror([-3.52,0,-2.31,1.99,.86,2.01,3.31,.92,3.54,0]),'#384758',.28,3,11);
      vent(-2.46,-1.07,1.44,2.14,4); crest(.14,0,.97); eye(2.32,0,.83,cold); return;
    }
    if(heavy) {
      tube(.14,0,6.7,1.61,'#843022'); dome(5.01,0,1.69,'#c34623');
      for(let i=0;i<4;i++) tube(2.96+i*.86,0,.29,1.51,'#ff9633');
      eye(5.53,0,.92,amber);
      plate(mirror([-3.89,0,-3.01,2.16,-.41,2.69,2.79,1.91,3.59,0]),'#4d5661',.26,3,19);
      sides(()=>{
        panel(-2.96,1.21,4.34,.91,'#303742',.26,.14);
        line([-2.44,1.68,.33,1.68],crimson,.36);
        bolts(-1.98,2.04,1.23,1.91,4,.11);
        eye(2.38,1.16,.71,red);
      });
      vent(-2.94,-.88,1.9,1.76,5);
      for(let i=0;i<2;i++) line([-.63+i*.88,-1.14,.23+i*.88,0,-.63+i*.88,1.14],'#eb3431',.47);
    } else {
      tube(.81,0,5.44,1.04,'#66743a'); tube(5.43,0,.39,1.06,'#232825');
      poly([6.14,-.93,6.76,-.52,7.23,0,6.76,.52,6.14,.93],roll(0,.94,'#c29b53'),black,.12);
      panel(-2.95,-1.93,5.61,3.86,'#41483e',.66,.21);
      panel(-2.21,-1.42,3.4,2.84,'#193933',.34,.12);
      panel(-1.66,-.83,1.64,1.66,'#23282c',.19,.09);
      for(let i=0;i<6;i++) {
        box(-1.71+i*.45,-1.23,.19,.25,gold); box(-1.71+i*.45,.93,.19,.25,steel);
      }
      bolts(-2.5,-1.26,-2.5,1.26,3,.11);
      line([-.96,-1.44,-1.47,-1.81,-3.62,-1.19,-4.17,-.61],red,.17);
      strap(3.37,-1.1,3.37,1.1,.49,'#332e29',true);
      panel(1.02,-1.21,1.76,2.42,ram,.29,.14); eye(2.29,0,.87,blue); eye(-2.39,0,.39,red);
    }
  }
  const quad=part(15.8,15.8,()=>quadArt(false,false));
  const heavyQuad=part(16.2,16.2,()=>quadArt(true,false));
  const escortQuad=part(15.8,15.8,()=>quadArt(false,true));
  function drone(c,heavy,escort,t,spin,flash) {
    const s=sprite(escort?escortQuad:heavy?heavyQuad:quad,26), rot=sprite(triRotor);
    if(preview) shade(c,s,.72,1.21,.47);
    draw(c,s,0,0,flash);
    for(const [x,y] of motors) rotor(c,rot,x,y,heavy?2.86:3,spin*Math.sign(x*y)+x*1.48);
    if(escort) {
      glow(c,cold,2.32,0,2.39,2.39,.78); return 0;
    }
    const f=heavy?.74+.26*sin(9.8*t):.13+.86*max(0,cos(14.9*t))**4;
    if(heavy) {
      glow(c,hot,4.86,0,4.61,3.98,f); glow(c,amber,5.46,0,2.54,1.94,f);
      glow(c,white,5.53,0,.47,1.71,f);
      for(let i=-1;i<=1;i+=2) glow(c,hot,2.38,i*1.16,1.46,.97,.54*f);
    } else {
      glow(c,hot,-2.39,0,2.16,1.92,f); glint(c,2.27,-.29,t,.55);
    }
    return f;
  }
  function escorts(c,t) {
    for(let i=0;i<2;i++) {
      const a=t*1.3+.41+i*PI;
      local(c,cos(a)*12.18-2.64,10.61*sin(a)+.26*cos(t*4.66),a+PI*.5,.42);
      drone(c,false,true,t,t*31,0); c.restore();
    }
  }
  const recon=part(26.4,44,()=>{
    sides(d=>{
      foil(1.12,21,5.17,4.19,-.16,.79,d<0?'#99a2aa':'#838e98',7);
      box(.86,18.61,3.36,1.19,crimson); box(.84,18.09,3.46,.19,white);
      line([.71,10.1,1.26,20.61],'#414d5a',.31);
      stencil(2.76,14.83,'R-10',1.01,'#283543');
      rod(-8.23,3.41,1.82,2.68,.29,'#64717e');
      foil(.69,6.49,-6.77,-11.26,-9.62,-12.72,'#7a858f',3);
      line([-11.77,6.32,-10.34,4.38],crimson,.81);
      line([-9.26,1.27,-12.25,6.18],'#354655',.21);
    });
    body([-9.9,0,-9.21,1.24,-6.86,1.54,-3.62,1.71,.1,1.96,4.67,2.08,7.41,2.04,9.41,1.42,10.11,0],2.11,'#8d9399');
    vent(-8.29,-.93,2.5,1.86,6); tube(-10.59,0,1.26,.55,'#3b454f');
    panel(-4.45,-1.23,3.48,2.46,'#707b86',.36,.12);
    eye(-2.37,0,.36,red); tube(-.64,0,.48,1.83,crimson);
    oval(6.01,0,3.64,2.47,roll(0,2.59,'#adb6be'),black,.17);
    arc(6.01,0,2.13,2.12,4.35,'#657484',.16);
    oval(5.76,-.92,1.76,.61,'#f7ffff65');
    dome(8.93,.11,1.63,'#313a47'); eye(9.26,-.31,.81,cold); eye(8.81,.87,.42,amber);
  },13.87,22,true);
  function uav(c,t,spin,flash) {
    const s=sprite(recon);
    if(preview) shade(c,s,-1.08,.9,.48);
    draw(c,s,0,0,flash); rotor(c,sprite(triRotor),-10.41,0,3.31,spin,.29);
    const f=.12+.87*max(0,cos(9.36*t))**9;
    glow(c,hot,-2.37,0,1.99,2.32,f); glint(c,9.18,-.49,t,.84);
    glow(c,cold,9.26,-.31,1.61,1.61,.46);
    return f;
  }
  function drawEnemyAirCustom(e,x,y,c,k) {
    if(e.type!=='drone'&&e.type!=='uav') return false;
    if(!active()) return false;
    const scale=k||1, a=e.ang||0, p=V.anim?.getSkyPose?.(e);
    // Non-helicopter animation poses currently carry a zero rotor phase.
    const t=now(), phase=t+(e.wob||0), spin=p?.rotorPhase||p?.rotorAngle||phase*39;
    const scout=e.type==='uav', heavy=!scout&&e.el==='drn';
    setFrame(x,y,a,scale);
    local(c,x,y,a,scale);
    if(p) c.scale(p.scaleX||1,p.scaleY||1);
    const f=scout?uav(c,phase,spin,hit(e)):drone(c,heavy,false,phase,spin,hit(e));
    c.restore();
    localLight(x,y,a,scale,heavy?5.16:-2.38,0,heavy?28:scout?17:12,hot,f*(heavy?1.06:.29));
    return true;
  }

  // Supply drops. The game palette is supplied as comma-separated bytes.
  const kinds=['cash','ammo','fix','intel','strike'];
  const straps=['#c8912c','#b3442c','#4f9a48','#4b7fb8','#d5782a'];
  const colors=['#ffd246','#ff6e46','#78dc78','#82beff','#ffa03c'];
  function kindColor(kind,i) {
    const rgb=api.CRATE?.[kind]?.c;
    if(!rgb) return colors[i];
    const [r,g,b]=rgb.split(',').map(Number);
    return '#'+(0x1000000+(r<<16)+(g<<8)+b).toString(16).slice(1);
  }
  function glyph(kind,col) {
    if(kind==='cash') {
      // Stencil built from strokes so the mark is independent of font metrics.
      line([.57,-.55,.33,-.76,-.34,-.76,-.61,-.51,-.54,-.19,.51,.17,.6,.51,.34,.77,-.36,.77,-.62,.53],col,.31);
      line([0,-1.06,0,1.06],col,.19);
    } else if(kind==='ammo') {
      poly([-.47,.79,-.47,-.23,-.32,-.77,0,-1.1,.32,-.77,.47,-.23,.47,.79],col);
      box(-.57,.8,1.14,.22,col); box(-.47,.11,.94,.21,'#392a28');
      box(-.26,-.54,.16,.61,'#fff3d7b5');
    } else if(kind==='fix') cross(0,0,.97,col);
    else if(kind==='intel') {
      at(-.09,-.14,-.61,()=>{
        ink.beginPath(); ink.arc(0,0,.87,0,PI); ink.closePath(); finish(col);
        line([0,0,0,-.69],col,.15); oval(0,-.69,.2,.2,col);
        arc(0,-.72,.42,-2.24,-.91,col,.1);
      });
      poly([-.48,.39,.03,.39,.4,1,-.81,1],col);
    } else {
      poly([0,-1.14,.21,-.51,1,.04,1,.29,.21,.11,.16,.59,.53,.91,.51,1.08,0,.96,
        -.51,1.08,-.53,.91,-.16,.59,-.21,.11,-1,.29,-1,.04,-.21,-.51],col);
    }
  }
  function pelican(kind,col,belt) {
    panel(-7,-7,14,14,'#222c2b',.98,.34);
    panel(-6.53,-6.6,13.06,13.2,'#555f43',.73,.25);
    panel(-5.77,-5.71,11.54,11.42,'#414d38',.59,.19);
    for(let j=-3;j<=3;j++) {
      const y=j*1.53;
      tube(-5.49,y,10.98,.58,'#5b6749'); groove([-5.02,y+.68,5.02,y+.68],.11);
    }
    for(let i=0;i<4;i++) at(0,0,i*PI/2,()=>{
      plate([3.52,-7.13,6.29,-7.13,7.16,-6.28,7.16,-3.49,6.01,-3.49,5.47,-5.37,3.52,-5.9],
        '#303a3a',.22,3,10);
      dome(6.16,-6.07,.32,steel);
      panel(-1.61,-7.19,3.22,1.67,'#1d2626',.27,.18);
      tube(-1.23,-6.71,2.46,.37,steel);
      panel(-.99,-6.62,1.98,1.12,'#8a948f',.22,.12);
      bolts(-.77,-6.13,.77,-6.13,2,.13);
    });
    for(const d of [-1,1]) {
      const x=d*4.19;
      strap(x,-6.97,x,6.97,1.16,belt);
      line([x-.5,-6.74,x-.5,6.78],col,.21);
      line([x+.44,-6.74,x+.44,6.78],col,.14);
      for(const y of [-5.21,4.45]) panel(x-.91,y,1.82,.81,'#212b2d',.17,.12);
      for(const y of [-4.86,4.82]) tube(x-.66,y,1.32,.16,steel);
      panel(-2.85,d*4.21-.41,5.7,.82,'#1a2921',.19,.09);
      tube(-2.39,d*4.21,4.78,.23,col);
    }
    panel(-3.33,-3.26,6.66,6.52,'#25312c',.64,.24);
    panel(-2.96,-2.91,5.92,5.82,'#101d1f',.61,.12);
    wear(-2.8,-2.8,5.6,5.6,12);
    at(0,0,0,()=>glyph(kind,col),2.24);
    for(let i=-1;i<=1;i++) box(-5.98,-.11+i*.61,1.03,.23,'#d5d5b3');
    stencil(5.56,0,'FT',.98,'#e5dfc5');
  }
  const miniChute=part(22,19,()=>{
    for(let i=0;i<6;i++) line([2.4+i*2.33,-12+i*.81,5.44+i*.68,-7.71+i*.41,
      i%2?6.82:-4.23,i%2?1.77:-6.18],'#e7dab7ce',.17);
    at(8.94,-9.98,.61,()=>{
      for(let j=0;j<7;j++) {
        const u=-7.13+j*2.04, y=sin(j*1.64);
        const p=[u,-2.7+y,u+1,-4+y,u+2.39,-3.5+y,u+2.57,.34,u+2.14,3+y,u+1.07,3.27+y,u-.2,2.07];
        poly(p,grad(u,0,u+2.5,0,'#434332','#bcb68c','#746f50','#535238'),'#313722',.14);
        groove([u+1.14,-3.29+y,u+.9,.66,u+1.43,2.82+y]);
      }
    });
  },5,16.5);
  const drops=Object.fromEntries(kinds.map((kind,i)=>{
    const col=kindColor(kind,i);
    return [kind,{col,box:part(15.3,15.3,()=>pelican(kind,col,straps[i]),7.65,7.65),
      ring:part(29.6,29.6,()=>{
        arc(0,0,13.37,0,TAU,col,kind==='cash'?.91:1.32);
        for(let j=0;j<4;j++) at(0,0,j*PI/2,()=>line([11.28,0,14.32,0],col,.31));
      }),
      badge:part(14.4,14.4,()=>{
        oval(0,0,6.63,6.63,'#102021f5',black,.43);
        arc(0,0,6.02,0,TAU,col,.59); at(0,0,0,()=>glyph(kind,col),4.11);
      })
    }];
  }));
  const sheen=part(16,14,()=>{
    box(-8,-7,16,14,grad(-2.26,-1.14,2.26,1.14,'#fff9ca00','#fff9dc1a','#fffbe987','#fffefa37','#fff5c100'));
  });
  function supply(c,kind,t) {
    const m=drops[kind], pulse=.5+.5*sin(t*4), ring=sprite(m.ring), pack=sprite(m.box,26);
    const q=(1.75+pulse*.2)*7/13.37;
    c.save(); c.scale(q,q); c.globalAlpha*=.18+pulse*.2; draw(c,ring); c.restore();
    const silk=sprite(miniChute);
    shade(c,silk,.71,1.02,.42); draw(c,silk);
    shade(c,pack,1.16,1.31,.61); draw(c,pack);
    if(kind!=='cash') {
      const badge=sprite(m.badge);
      shade(c,badge,.54,-19.63-pulse,.38); draw(c,badge,0,-20.3-pulse);
    }
    // Crop both rectangles in image space. World recorder clip() is a no-op.
    const band=sprite(sheen), f=((t*.45)%1+1)%1;
    if(f<.35) {
      const x=f/.35*29-14.5, left=max(-7,x-8), right=min(7,x+8);
      c.save(); c.globalCompositeOperation='lighter'; c.globalAlpha*=.28;
      c.drawImage(band.c,(left-x+band.ox)*band.b,2,(right-left)*band.b,14*band.b,left,-7,right-left,14);
      c.restore();
    }
    for(let d=-1;d<=1;d+=2) {
      glow(c,m.col,0,d*4.21,4.2,1.25,.14+.2*pulse);
      glow(c,white,0,d*4.21,3.1,.24,.18+.16*pulse);
    }
    return pulse;
  }
  function drawCrateCustom(item,c,cz) {
    if(!active()) return false;
    if(item.life<3&&Math.floor(item.life*6)%2) return true;
    const kind=item.k||'cash';
    if(!Object.hasOwn(drops,kind)) return false;
    cz=cz||max(1,9/(14*(api.sc||1)));
    const h=7*cz, t=now()+item.x*.013;
    local(c,item.x,item.y,0,cz);
    const pulse=supply(c,kind,t); c.restore();
    if(!(api.isAAA&&api.isAAA())) light(item.x,item.y,h*2.4,drops[kind].col,.14+.16*pulse);
    return true;
  }

  function beginFrame() {
    horde=(api.G?.enemies?.length||0)>48;
    budget=horde?hordeLightLimit:lightLimit;
    qLen=0; deferPass=false; shadowBatched=false;
  }
  function batchEnemyShadows(c) {
    const es=api.G?.enemies;
    if(!es||!es.length) return;
    const vis=api.vision?api.vision():600, lim=vis*1.28+40, lim2=lim*lim;
    const eHd=api.eHd;
    for(let i=0;i<es.length;++i) {
      const e=es[i];
      if(e.dead||e.tb||e.lc||e.chute>0||(!e.robo&&(e.veh||e.boss))) continue;
      const x=e.x, y=e.y;
      if(x*x+y*y>lim2) continue;
      const a=eHd?eHd(e,x,y):(e.hd??atan2(-y,-x));
      if(e.robo) {
        const heavy=e.robo===2, k=(e.r||6)/6*(heavy?.82:1), S=heavy?1.55:1;
        local(c,x,y,a,k*S);
        drop(c,sprite(chassis[+heavy],24),a,k,.52);
        c.restore();
      } else {
        const type=e.el==='off'||e.el==='shd'?e.el:e.mech?'mech':e.type;
        const partDef=footmen[type];
        if(!partDef) continue;
        const k=(e.r||6)/6;
        local(c,x,y,a,k);
        drop(c,sprite(partDef),a,k,.41);
        c.restore();
      }
    }
  }
  // Fixed descriptors avoid allocating a composite walker key per draw.
  const walkerWrecks=[false,true].map(heavy=>Object.fromEntries(
    Object.keys(mounts).map(role=>[role,walkerWreckPart(heavy,role)])));
  function warmGroundPart(p) {
    const s=sprite(p);
    if(!s.sd) s.sd=tint(s,true);
  }
  function prewarm() {
    if(!active()) return;
    const dt=clamp(api.tierOf?.('dmg')|0,0,armies[1].length-1);
    const st=clamp(api.tierOf?.('squad')|0,0,armies[0].length-1);
    sprite(armies[1][dt].art); sprite(armies[0][st].art);
    if(alternates[support[st]]) sprite(alternates[support[st]].art);
    for(const army of armies) for(const m of army) warmGroundPart(m.downed);
    for(const w in alternates) warmGroundPart(alternates[w].downed);
    sprite(boot);
    for(let i=0;i<flares.length;++i) sprite(flares[i]);
    sprite(upper); sprite(lower); sprite(piston); sprite(claw);
    sprite(shield);
    for(const k in footmen) {
      warmGroundPart(footmen[k]);
      warmGroundPart(enemyCorpses[k]);
    }
    for(const role in mounts) {
      const heavy=role==='mg'||role==='cannon'||role==='rack';
      warmGroundPart(walkerWrecks[+heavy][role]);
    }
  }
  V.on('startRun',prewarm,10);
  V.on('renderWorldAAA',()=>{beginFrame(); return false;},-10);
  V.on('drawWorldStart',frame=>{if(!frame?.aaa) beginFrame();},-10);
  V.on('drawEnemies',c=>{if(active()){deferPass=true; qLen=0; batchEnemyShadows(c); shadowBatched=true;} return false;},-20);
  V.on('drawEnemiesPost',c=>{if(deferPass){flushGlows(c); deferPass=false; shadowBatched=false;}},-20);
  V.on('drawSky',()=>{if(active()){deferPass=true; qLen=0;} return false;},-20);
  V.on('drawSkyPost',c=>{if(deferPass){flushGlows(c); deferPass=false;}},-20);
  V.on('drawSoldierBodyCustom',drawSoldierBodyCustom,-10);
  V.on('drawEnemyInfCustom',drawEnemyInfCustom,-10);
  V.on('drawCorpseCustom',drawCorpseCustom,-10);
  V.on('drawChuteCustom',drawChuteCustom,-10);
  V.on('drawTransportCustom',drawTransportCustom,-10);
  V.on('drawLCCustom',drawLCCustom,-10);
  V.on('drawCrateCustom',drawCrateCustom,-10);
  V.on('drawEnemyAirCustom',drawEnemyAirCustom,-5);

  // Blueprint inspection sheets. All exhibits run the battle painters in a
  // private preview bank, with no synthetic objects passed into V.anim.
  const catalog={
    soldiers:['Commander & squad',[
      ['T0 Recruit','Patrol cap  /  M17 sidearm'],
      ['T1 Rifleman','Woodland ACH  /  M4A1'],
      ['T2 Designated Marksman','Mk 12 SPR  /  4× scope'],
      ['T3 Squad Leader','Suppressed M7  /  LPVO'],
      ['T4 Grenadier Sergeant','M7 + M320  /  Dual NVG'],
      ['T5 Smart-Rifle Operator','Smart rifle  /  Fire control'],
      ['T6 Exoskeleton Trooper','8 mm Gauss  /  HUD'],
      ['T7 Coilgun Vanguard','Coilgun  /  Capacitor pack'],
      ['T8 Directed-Energy Operator','Stealth armor  /  Pulsed HEL'],
      ['T9 Vanguard Commander','Rail rifle  /  Two escorts'],
      ['Squad Shotgun','12-gauge  /  Pump action'],
      ['Fireteam M27 IAR','Heavy barrel  /  Bipod'],
      ['NGSW M250 LMG','Belt feed  /  Box magazine'],
      ['Carl Gustaf M4','84 mm  /  Backup carbine']
    ]],
    enemies:['Opposing infantry',[
      ['Grunt','Desert rig  /  AK-47'],
      ['Runner','Shemagh  /  Compact SMG'],
      ['Brute','Altyn  /  Shield + LMG'],
      ['Shooter','Ghillie cloak  /  Sniper rifle'],
      ['Bomber','Demo vest  /  Warning beacon'],
      ['RPG Gunner','RPG-7  /  Reserve rack'],
      ['MANPADS','Seeker tube  /  IFF aerial'],
      ['Mortar Team','81 mm  /  Gunner + loader'],
      ['Combat Mechanic','Tool pack  /  Pilot flame'],
      ['Enemy Officer (HVT)','Command aura  /  Carbine'],
      ['Shield Bearer (Intact)','Riot shield  /  Full charge'],
      ['Shield Bearer (Cracked 35%)','Fractured viewport  /  Arcing']
    ]],
    walkers_aux:['Walkers & support',[
      ['Light Walker (Twin MG)','Scout  /  Paired barrels'],
      ['Light Walker (Railgun)','Marksman  /  Rail optic'],
      ['Heavy Walker (Autocannon)','Siege frame  /  Turret'],
      ['Heavy Walker (MLRS Rack)','Siege frame  /  Four tubes'],
      ['Paratrooper Canopy','12 gores  /  Open vent'],
      ['C-130/C-17 Transport','Four turboprops  /  Jump bay'],
      ['Landing Craft (Loaded)','Full well  /  Twin pintles'],
      ['Landing Craft (Ramp Down)','Unloading  /  Bow chains'],
      ['FPV Strike Drone','Carbon frame  /  Quad'],
      ['Heavy Strike Drone (HVT)','Armored shrouds  /  Twin optics'],
      ['Predator Recon UAV','EO / IR  /  Pusher prop'],
      ['Supply Crates','Cash  /  Ammo  /  Repair  /  Intel  /  Strike']
    ]]
  };
  const groups=Object.keys(catalog), lineup=armies[1].concat(Object.values(alternates));
  const opposition=['grunt','runner','brute','shooter','bomber','rpg','manpads','mortar','mech','off','shd','shd'];
  const enemySizes=[[26,17,4.6],[24,16,-.87],[24,18,3.53],[27,18,4.18],[19,16,1.41],[25,16,.76],
    [21,17,.19],[26,22,2.58],[23,17,2.28],[29,22,2.56],[20,21,1.26],[20,21,1.26]];
  const walkerTypes=['grunt','shooter','ifv','mlrs'];
  const sample={x:0,y:0,ang:0,fl:-9,flash:0,wob:0,moving:true,shd:1,max:1};
  function exhibit(c,group,i,w,h,t,zoom) {
    const fit=(width,height,angle=0,center=0,dy=0)=>{
      const k=zoom*min(w/width,h/height);
      c.scale(k,k); c.translate(-center,dy); c.rotate(angle);
    };
    const e=sample;
    e.fl=t-((t+.37*i)%3.31); e.wob=t*4.3+i*.61; e.ang=0;
    if(group==='soldiers') {
      const m=lineup[i], escorts=m.w==='rail';
      e.ang=-.26;
      fit(escorts?40:m.mz[0]+14.63+(m.w==='carlg'?5:0),escorts?31:18.7,e.ang,
        escorts?.51:m.w==='carlg'?1:(m.mz[0]-11.51)*.48);
      soldier(c,e,m,t);
    } else if(group==='enemies') {
      const [width,height,cx]=enemySizes[i], type=opposition[i];
      e.moving=type==='runner'; e.shd=i===11?.35:1;
      fit(width,height,-.22,cx);
      enemy(c,e,type,0,0,-.22,1,t,null);
    } else if(i<4) {
      e.type=walkerTypes[i]; e.robo=i>=2?2:1; e.moving=true;
      fit(i===2?41:i===3?39:26,i>=2?34:22,-.18,i===2?1.57:i===1?.88:0);
      walker(c,e,0,0,-.18,1,t,null);
    } else if(i===4) {
      fit(38,49,0,0,-7.01); descending(c,e,t);
    } else if(i===5) {
      fit(74,59,-PI/2,0,-2.09); cargo(c,0,0,0,t);
    } else if(i===6||i===7) {
      fit(i===6?52:51,24,-.19,i===6?-5.21:4.38);
      landing(c,i===6?'L':'D',i===6,false,t,0);
    } else if(i===8||i===9) {
      fit(19,19,-.28); drone(c,i===9,false,t,t*33,0);
    } else if(i===10) {
      fit(48,28,-PI/2,0,-1.1); uav(c,t,t*34,0);
    } else {
      fit(99,81,0,0,6.29);
      for(let j=0;j<5;j++) {
        const x=j<3?(j-1)*31:(j-3.5)*31;
        local(c,x,j<3?-17.66:17.66); supply(c,kinds[j],t+j*.41); c.restore();
      }
    }
  }

  function caption(c,s,x,y,size,col,width,mono=false) {
    c.fillStyle=col;
    c.font=(mono?'600 ':'bold ')+size+'px '+(mono?'Consolas, monospace':'"Segoe UI", Arial, sans-serif');
    c.textBaseline='middle'; c.fillText(s,x,y,width);
  }
  function blueprint(view) {
    const {base,W,H,ratio,header,cells,unit,group}=view;
    const c=base.getContext('2d'), theme=group==='enemies'?'#ff856f':group==='soldiers'?'#70e6eb':'#ffca73';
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
    if(W>716*unit) {
      c.textAlign='right';
      caption(c,view.focus<0?'SELECT TO INSPECT':'SELECT TO RETURN',W-228*unit,mid,11*unit,'#8aabbd',130*unit,true);
      c.textAlign='left';
    }
    const num=groups.indexOf(group)+1;
    caption(c,'0'+num+'  /  03',W-192*unit,mid,13*unit,'#a2bdce',85*unit,true);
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
      const [title,sub]=data[1][i];
      caption(c,String(i+1).padStart(2,'0'),tx+10*scale,ty,15*scale,theme,25*scale,true);
      caption(c,title,tx+42*scale,ty,17*scale,'#edf6ff',w-77*scale);
      caption(c,sub,tx+42*scale,ty+20*scale,12.8*scale,'#a7bfd1',w-77*scale,true);
    }
  }

  let gallery=null;
  function layout(view) {
    const {group,opts,W,H,header,focus}=view;
    const count=catalog[group][1].length, n=focus<0?count:1;
    const columns=W/H<.84?2:W/H<1.25?3:W/H>2.29?Math.ceil(n/2):Math.ceil(n/3);
    const cols=clamp((opts.cols||opts.columns||columns)|0,1,n), rows=Math.ceil(n/cols);
    const w=W/cols, h=(H-header)/rows;
    const scale=min(w/220,h/91,clamp(min(w/308,h/232),.62,1.24));
    const artH=h-62*scale;
    view.cells=[];
    for(let i=0;i<n;i++) {
      const row=Math.floor(i/cols), remaining=min(cols,n-row*cols);
      const x=(i%cols+(cols-remaining)*.5)*w, y=header+row*h;
      view.cells.push({x,y,w,h,cx:x+w*.5,cy:y+artH*.5+6*scale,artH,scale,i:focus<0?i:focus});
    }
    view.base.width=view.el.width;
    blueprint(view);
  }
  function showGallery(view,t) {
    const c=view.c;
    view.time=t; c.drawImage(view.base,0,0);
    c.save(); c.scale(view.ratio,view.ratio); preview=true;
    try {
      for(const cell of view.cells) {
        c.save();
        c.beginPath(); c.rect(cell.x,cell.y,cell.w,cell.h); c.clip();
        c.translate(cell.cx,cell.cy);
        exhibit(c,view.group,cell.i,cell.w*.93,cell.artH,t,view.zoom);
        c.restore();
      }
    } finally { preview=false; c.restore(); }
  }
  function hideGallery() {
    if(!gallery) return;
    cancelAnimationFrame(gallery.frame);
    window.removeEventListener('keydown',galleryKey,true);
    window.removeEventListener('resize',galleryResize);
    gallery.el.removeEventListener('click',galleryTap);
    gallery.el.remove(); gallery=null;
    display.clear();
  }
  function galleryStep(step) {
    if(!gallery) return;
    const next=(groups.indexOf(gallery.group)+step+groups.length)%groups.length;
    renderGallery(groups[next],gallery.opts);
  }
  function galleryKey(e) {
    if(e.key==='Escape') hideGallery();
    else if(e.key==='ArrowLeft') galleryStep(-1);
    else if(e.key==='ArrowRight') galleryStep(1);
    else return;
    e.preventDefault(); e.stopPropagation();
  }
  function galleryResize() {
    if(gallery) renderGallery(gallery.group,gallery.opts);
  }
  function galleryTap(e) {
    if(!gallery) return;
    const {el,W,H,unit,header}=gallery, rect=el.getBoundingClientRect();
    const x=(e.clientX-rect.left)*W/rect.width, y=(e.clientY-rect.top)*H/rect.height;
    if(y<=header) {
      const d=(W-x)/unit;
      if(d<47) hideGallery(); else if(d<121) galleryStep(d<84?1:-1);
      return;
    }
    const cell=gallery.cells.find(a=>x>=a.x&&x<a.x+a.w&&y>=a.y&&y<a.y+a.h);
    if(!cell) return;
    gallery.focus=gallery.focus<0?cell.i:-1;
    layout(gallery); showGallery(gallery,gallery.time);
  }
  function renderGallery(group='soldiers',opts={}) {
    if(!groups.includes(group)) throw new RangeError('Unknown infantry gallery group '+group);
    hideGallery();
    const W=max(280,opts.width||window.innerWidth||1280), H=max(300,opts.height||window.innerHeight||800);
    const ratio=min(4096/max(W,H),clamp(opts.dpr??max(2,window.devicePixelRatio||1),1,3));
    const unit=clamp(min(W/880,H/640),.64,1.21), header=70*unit;
    const el=canvas(W*ratio,H*ratio);
    el.id='v2InfantryGallery';
    el.setAttribute('aria-label','The Fort. '+catalog[group][0]+'. Select to inspect, left and right to browse, Escape to close.');
    el.style.cssText='position:fixed;inset:0;width:100vw;height:100vh;z-index:2147483647;display:block;pointer-events:auto;touch-action:none;background:#0b1621;cursor:pointer';
    const view=gallery={el,c:el.getContext('2d'),base:canvas(el.width,el.height),opts,
      W,H,ratio,unit,header,group,focus:-1,cells:[],zoom:clamp(opts.zoom??1,.4,1.1),frame:0};
    const t0=performance.now(), time=opts.time??.83;
    view.c.imageSmoothingQuality='high';
    layout(view); showGallery(view,time);
    (document.body||document.documentElement).appendChild(el);
    window.addEventListener('keydown',galleryKey,true);
    window.addEventListener('resize',galleryResize);
    el.addEventListener('click',galleryTap);
    if(opts.animate!==false) {
      let last=t0;
      function tick(t) {
        if(view!==gallery) return;
        if(!el.isConnected) { hideGallery(); return; }
        if(t-last>=1000/30) { showGallery(view,time+(t-t0)*.001); last=t; }
        view.frame=requestAnimationFrame(tick);
      }
      view.frame=requestAnimationFrame(tick);
    }
    return el;
  }
  function clearCache() {
    cache.clear(); display.clear(); glows.clear();
    hits=misses=draws=lights=0;
  }
  function stats() {
    return {cachedSprites:cache.size,cacheHits:hits,cacheMisses:misses,draws,lightsSubmitted:lights,active:active()};
  }
  V.infantry={
    version:'2.0.0',enabled:true,groups,renderGallery,hideGallery,clearCache,stats,
    drawDownedFriendly
  };
})(window.FORT_V2);
