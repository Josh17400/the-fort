/* The Fort v2.0 | Skunkworks
 * Model space: +X forward, -Y port. Only the paint shop touches a raster context.
 * World, showcase and shadow passes share the same hardpoints and articulation.
 */
(function (V) {
  'use strict';

  const { PI, sin, cos, atan2, hypot, sqrt, abs, min, max, floor } = Math, TAU = 2 * PI;
  const ids = Object.freeze(['behemoth', 'valkyrie', 'ratte', 'archangel', 'titanx', 'hivemind']);
  const AMBER = '#f59e0b', BLUE = '#38bdf8', RED = '#ef4444', VIOLET = '#a855f7',
    CYAN = '#22d3ee', GREEN = '#10b981', GOLD = '#ffce68', HOT = '#ff6026',
    MINT = '#60ffc8', PINK = '#ff4888', WHITE = '#ffffff', ICE = '#cbfaff';
  const accent = [AMBER, BLUE, RED, VIOLET, CYAN, GREEN];
  const EMPTY = Object.freeze({}), NONE = Object.freeze([]);
  const finite = Number.isFinite;
  const clamp = (v, lo = 0, hi = 1) => max(lo, min(hi, v));
  const num = (v, fallback = 0) => finite(v) ? clamp(v, -1e8, 1e8) : fallback;
  const unit = (v, fallback) => clamp(num(v, fallback));
  const mark = v => clamp(floor(num(v, 1)), 1, 3);
  const frac = x => x - floor(x);
  const list = a => Array.isArray(a) ? a : NONE;
  const pulse = t => .5 + .5 * sin(t);
  const beat = (t, width = .24) => max(0, 1 - frac(t) / width);
  const alpha = c => unit(c.globalAlpha, 1);

  function local(c, x = 0, y = 0, a = 0, sx = 1, sy = sx) {
    c.save();
    if (x || y) c.translate(x, y);
    if (a) c.rotate(a);
    if (sx !== 1 || sy !== 1) c.scale(sx, sy);
  }
  function add(c, k = 1) {
    c.save();
    c.globalCompositeOperation = 'lighter';
    if (k !== 1) c.globalAlpha = alpha(c) * clamp(k);
  }
  function line(c, x, y, X, Y, col, w = .3) {
    c.beginPath(); c.moveTo(x, y); c.lineTo(X, Y);
    c.strokeStyle = col; c.lineWidth = w; c.stroke();
  }
  function ring(c, x, y, r, col, w = .35, a = 0, b = TAU) {
    if (r <= 0) return;
    c.beginPath(); c.arc(x, y, r, a, b);
    c.strokeStyle = col; c.lineWidth = w; c.stroke();
  }
  function dot(c, x, y, r, col) {
    c.beginPath(); c.arc(x, y, r, 0, TAU); c.fillStyle = col; c.fill();
  }
  function path(c, points, close = true) {
    c.beginPath(); c.moveTo(points[0], points[1]);
    for (let i = 2; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]);
    if (close) c.closePath();
  }
  function hexPath(c, x, y, r, a = 0) {
    c.beginPath(); c.moveTo(x + r * cos(a), y + r * sin(a));
    for (let i = 1; i <= 6; i++) {
      const q = a + i * PI / 3;
      c.lineTo(x + r * cos(q), y + r * sin(q));
    }
  }

  // Finite catalog. All descriptors are defined at load time. No key depends on a
  // frame, a user color, a target, canvas dimensions or a particular game entity.
  const cache = new Map(), CACHE_LIMIT = 224;
  let serial = 0, g, seed;
  function part(w, h, paint, density = 11, cap = 512) {
    return { w, h, paint, density, cap, key: ++serial };
  }
  function canvas(w, h) {
    const c = typeof document !== 'undefined' && document?.createElement
      ? document.createElement('canvas')
      : typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(w, h) : null;
    if (c) { c.width = w; c.height = h; }
    return c;
  }
  function sprite(p) {
    if (cache.has(p)) return cache.get(p);
    const b = min(p.density, (p.cap - 4) / max(p.w, p.h));
    const img = canvas(Math.ceil(p.w * b) + 4, Math.ceil(p.h * b) + 4);
    const parent = g, parentSeed = seed;
    g = img?.getContext?.('2d');
    let s = null;
    if (g) {
      g.setTransform(b, 0, 0, b, img.width / 2, img.height / 2);
      g.lineJoin = g.lineCap = 'round';
      seed = p.key * 7187 + 109;
      try { p.paint(); } finally { g = parent; seed = parentSeed; }
      s = { img, b, w: img.width / b, h: img.height / b, sd: null, hit: null };
    } else g = parent;
    if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value);
    cache.set(p, s);
    return s;
  }
  function tint(s, shadow) {
    const pad = shadow ? 2 : 0, ratio = shadow ? 2 : 1;
    const img = canvas(Math.ceil(s.img.width / ratio) + pad * 2, Math.ceil(s.img.height / ratio) + pad * 2);
    const ink = img?.getContext?.('2d');
    if (!ink) return null;
    ink.drawImage(s.img, pad, pad, img.width - 2 * pad, img.height - 2 * pad);
    ink.globalCompositeOperation = 'source-in';
    ink.fillStyle = shadow ? '#000000' : WHITE;
    ink.fillRect(0, 0, img.width, img.height);
    // ChaosGL2 uses these two numeric fields to select BLEND_SHADOW.
    if (shadow) { img.k = ratio / s.b; img.u = pad * img.k; }
    return img;
  }
  function blit(c, p, x = 0, y = 0, a = 0, sx = 1, sy = sx, opacity = 1, shadow = false, flash = 0) {
    if (opacity < .003) return;
    const s = sprite(p);
    if (!s) return;
    const img = shadow ? (s.sd || (s.sd = tint(s, true))) : s.img;
    if (!img) return;
    const w = shadow ? img.width * img.k : s.w, h = shadow ? img.height * img.k : s.h;
    const transform = a || sx !== 1 || sy !== 1;
    if (transform) { local(c, x, y, a, sx, sy); x = y = 0; }
    const k = alpha(c);
    if (opacity < 1) c.globalAlpha = k * opacity;
    c.drawImage(img, x - w / 2, y - h / 2, w, h);
    if (flash > .001 && !shadow) {
      const white = s.hit || (s.hit = tint(s, false));
      c.globalAlpha = k * flash * .75;
      if (white) c.drawImage(white, x - w / 2, y - h / 2, w, h);
    }
    if (transform) c.restore();
    else if (opacity < 1 || flash) c.globalAlpha = k;
  }
  function clearCache() { cache.clear(); }

  // ── Paint shop. Directional bevels, milled edges and deterministic paint wear.
  const INK = '#080e16', BLACK = '#141e29', IRON = '#384654', STEEL = '#8293a3',
    SILVER = '#bccbd3', BRASS = '#c48b40', CHALK = '#e3e8d6', OXIDE = '#943d2e';
  const skin = [null, '#697260', '#516275', '#293447'];
  const edge = [null, '#959c80', '#93a8b6', '#d6a24e'];
  function rnd() {
    seed = Math.imul(1664525, seed) + 1013904223 | 0;
    return (seed >>> 0) / 4294967296;
  }
  function mix(col, k) {
    const n = parseInt(col.slice(1), 16), f = 1 - abs(k), z = max(0, k) * 255;
    return '#' + (0x1000000 + ((z + (n >> 16) * f | 0) << 16) +
      ((z + (n >> 8 & 255) * f | 0) << 8) + (z + (n & 255) * f | 0)).toString(16).slice(1);
  }
  function stops(gradient, colors) {
    colors.forEach((col, i) => gradient.addColorStop(i / (colors.length - 1), col));
    return gradient;
  }
  function grad(x, y, X, Y, ...colors) { return stops(g.createLinearGradient(x, y, X, Y), colors); }
  function rad(x, y, r, ...colors) { return stops(g.createRadialGradient(x, y, 0, x, y, r), colors); }
  function finish(fill, stroke, w = .14) {
    if (fill) { g.fillStyle = fill; g.fill(); }
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = w; g.stroke(); }
  }
  function poly(points, fill, stroke, w) { path(g, points); finish(fill, stroke, w); }
  function wire(points, col, w = .14) { path(g, points, false); finish(null, col, w); }
  function box(x, y, w, h, col) { g.fillStyle = col; g.fillRect(x, y, w, h); }
  function disc(x, y, r, fill, stroke, w) {
    g.beginPath(); g.arc(x, y, r, 0, TAU); finish(fill, stroke, w);
  }
  function sides(fn) {
    for (let s = -1; s <= 1; s += 2) {
      local(g, 0, 0, 0, 1, s); fn(s); g.restore();
    }
  }
  function radial(n, fn, offset = 0) {
    for (let i = 0; i < n; i++) {
      local(g, 0, 0, offset + TAU * i / n); fn(i); g.restore();
    }
  }
  function mirror(pts) {
    const p = pts.slice();
    for (let i = pts.length - 2; i >= 0; i -= 2) if (pts[i + 1]) p.push(pts[i], -pts[i + 1]);
    return p;
  }
  function bevel(p, col, d = .24, grain = 0) {
    let x = Infinity, y = x, X = -x, Y = -x, area = 0;
    for (let i = 0; i < p.length; i += 2) {
      const u = p[i], v = p[i + 1], j = (i + 2) % p.length;
      x = min(x, u); X = max(X, u); y = min(y, v); Y = max(Y, v);
      area += u * p[j + 1] - v * p[j];
    }
    poly(p, grad(x, y, (x + X) / 2, Y, mix(col, .31), mix(col, .08), col, mix(col, -.38)), INK, d * 1.8);
    g.save(); g.clip();
    for (let i = 0; i < grain; i++) {
      const u = x + (X - x) * rnd(), v = y + (Y - y) * rnd();
      const len = .07 + rnd() ** 4 * 1.45;
      box(u, v, len, .04 + .09 * rnd(), rnd() > .5 ? '#f0f6ea4d' : '#00091767');
      if (len > 1.24) line(g, u, v + .1, u + len * .8, v - .15, '#09121c88', .12);
    }
    for (let i = 0; i < p.length; i += 2) {
      const j = (i + 2) % p.length, u = p[i], v = p[i + 1], U = p[j], W = p[j + 1];
      const light = Math.sign(area) * (U - u - (W - v) * .62) / (hypot(U - u, W - v) || 1);
      line(g, u, v, U, W, light > 0 ? '#e4f3ff46' : '#03091499', d * 3.3);
      line(g, u, v, U, W, light > .26 ? '#f6f8f7dc' : light > -.2 ? '#acbccc99' : '#030a11cd', d);
    }
    g.restore();
  }
  function panel(x, y, w, h, col, cut = .36, d = .16, grain = 0) {
    const t = min(w * .4, h * .4, cut), X = x + w, Y = y + h;
    bevel([x + t,y, X - t,y, X,y + t, X,Y - t, X - t,Y, x + t,Y, x,Y - t, x,y + t], col, d, grain);
  }
  function seam(p, w = .15) {
    local(g, .03, w); wire(p, '#e6f3ff69', w); g.restore();
    wire(p, '#030c19d4', w);
  }
  function rivets(x, y, X, Y, n, r = .15) {
    for (let i = 0; i < n; i++) {
      const k = i / max(1, n - 1), u = x + (X - x) * k, v = y + (Y - y) * k;
      disc(u, v, r, INK); disc(u - r * .15, v - r * .37, r * .66, '#c8d3d6');
    }
  }
  function tube(x, y, len, r, col = STEEL) {
    const b = min(len * .18, r * .45), X = x + len;
    poly([x,y-r*.8, x+b,y-r, X-b,y-r, X,y-r*.8, X,y+r*.8, X-b,y+r, x+b,y+r, x,y+r*.8],
      grad(x,y-r,x,y+r, mix(col,-.45),mix(col,.48),col,mix(col,-.6),mix(col,-.26)), INK, min(.16,r*.34));
    line(g, x+b, y-r*.61, X-b, y-r*.61, '#ffffff95', .09);
  }
  function vent(x, y, w, h, n, col = STEEL) {
    panel(x-.15, y-.15, w+.3, h+.3, INK, .15, .12);
    for (let i = 0; i < n; i++) {
      const u = x + i*w/n, a = w/n*.64;
      box(u, y, a, h, grad(u,y,u+a,y,col,IRON,INK));
    }
  }
  function hazard(x, y, w, h, n = 5) {
    box(x, y, w, h, BLACK);
    const d = w / (n + .6);
    for (let i = 0; i < n; i++) {
      const u = x + d*i;
      poly([u,y+h,u+d*.54,y,u+d*1.13,y,u+d*.58,y+h], '#f1ba4f');
    }
  }
  function joint(x, y, r, col = STEEL) {
    disc(x,y,r,grad(x,y-r,x,y+r,SILVER,col,BLACK),INK,.18);
    disc(x,y,r*.73,INK);
    disc(x,y,r*.56,grad(x,y-r*.6,x,y+r*.6,mix(col,.37),mix(col,-.26)));
    line(g,x-r*.3,y+r*.15,x+r*.3,y-r*.15,INK,r*.12);
  }
  function eye(x, y, r, col) {
    disc(x,y,r*1.2,BLACK,STEEL,.15);
    disc(x,y,r,rad(x-r*.21,y-r*.24,r*1.25,WHITE,col,mix(col,-.64),INK));
    disc(x-r*.26,y-r*.28,r*.2,WHITE);
  }
  function conduit(p, col, w = .4) {
    wire(p, INK, w*2.2); wire(p, col, w); wire(p, mix(col,.72), w*.32);
  }
  function cells(x, y, cols, rows, step, col) {
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const u = x+i*step, v = y+j*step;
      disc(u,v,step*.42,INK,STEEL,.09);
      disc(u,v,step*.26,grad(u,v-step*.26,u,v+step*.26,mix(col,.66),col,mix(col,-.73)));
    }
  }
  function reactor(x, y, r, col, trim = BRASS) {
    local(g,x,y,0,r/4);
    disc(0,0,4.3,grad(-2,-4,2,4,SILVER,IRON,INK),INK,.26);
    disc(0,0,3.72,INK,trim,.25);
    radial(12, i => {
      panel(2.65,-.44,1.27,.88,i%3 ? IRON : trim,.16,.108);
      box(2.73,-.28,.36,.56,col);
    });
    eye(0,0,2.12,col);
    ring(g,0,0,2.36,mix(col,.53),.15);
    g.restore();
  }
  function barrel(len, r, col, rail = false) {
    tube(0,0,len,r*.67,STEEL);
    tube(0,0,len*.53,r,col);
    tube(len*.48,0,len*.13,r*1.04,IRON);
    tube(len*.79,0,len*.21,r*.97,col);
    for (let i=0;i<3;i++) tube(len*(.81+.056*i),0,len*.028,r,BLACK);
    tube(len-.45,0,.5,r*1.05,STEEL);
    if (rail) {
      for (let i=0;i<8;i++) tube(1.6+i*len*.071,0,len*.048,r*1.06,i%2 ? CYAN : RED);
      sides(() => tube(len*.52,r*.84,len*.56,r*.3,BRASS));
      conduit([1,0,len*.98,0],RED,.48);
    }
  }

  // Shared optics and atmospheric sprites. All bloom uses the same finite palette.
  const halos = Object.create(null);
  for (const col of [...accent, GOLD, HOT, MINT, PINK, WHITE, ICE]) {
    halos[col] = part(2,2,() => {
      disc(0,0,1,rad(0,0,1,mix(col,.32),col+'aa',col+'4c',col+'16',col+'00'));
    },56);
  }
  const beamCone = part(2,2,() => {
    poly([-1,-.06,1,-1,1,1,-1,.06],grad(-1,0,1,0,'#dafaffbf','#a8dfff3a','#79bbff00'));
  },72);
  const jet = part(2,1,() => {
    for (let j = 0; j < 3; j++) {
      const h = .48-j*.14, end = 1-j*.48;
      poly([-1,-h*.74,-.59,-h,end,0,-.59,h,-1,h*.74],
        grad(-1,0,end,0,WHITE,j ? CYAN : BLUE,'#2b70ff00'));
    }
  },72);
  const flame = part(2,1,() => {
    for (let j=0;j<70;j++) {
      const u=rnd(), x=-1+1.68*u, y=(rnd()-.5)*(.14+u*.37), r=.11+u*.18;
      disc(x,y,r,rad(x,y,r,u<.25?'#fff9cfef':'#ffb331cf','#ff520e7d','#a11b0800'));
    }
  },96);
  function cloud(col) {
    return part(2,2,() => {
      for(let i=0;i<32;i++) {
        const a=rnd()*TAU, d=rnd()*.62, r=.17+rnd()*.22, x=d*cos(a), y=d*sin(a);
        disc(x,y,r,rad(x,y,r,mix(col,rnd()*.27)+'9c',col+'72',col+'00'));
      }
    },62);
  }
  const dust = cloud('#b09578'), smoke = cloud('#52606c');
  const crater = part(2,2,() => {
    disc(0,0,1,rad(0,0,1,'#08070af5','#1f1613eb','#362523da','#1c121183','#22141000'));
    radial(53, () => {
      const r=.53+rnd()*.26, w=rnd()*.07;
      poly([r-.12,0,r,w,r+.1+rnd()*.1,0,r,-w],rnd()>.55?'#b892655d':'#0a0811a3');
      if (rnd()<.48) wire([.15,0,.41,-.06,r,.04],rnd()>.4?'#fe632a91':'#030912ac',.016);
    });
  },96);
  const striker = droneSprite(false), arcDrone = droneSprite(true);
  function droneSprite(hot) {
    const col = hot ? PINK : MINT;
    return part(6,6,() => {
      disc(0,0,3,rad(0,0,3,col+'ee',col+'66',col+'00'));
      hexPath(g,0,0,1.74); finish(INK,col,.24);
      sides(() => {
        bevel([-1.4,.34,-1.79,1.5,.06,1.09,1.4,.24],hot?BRASS:STEEL,.11);
        wire([-1.6,1.35,-.17,1.02,1,.26],hot?GOLD:CYAN,.23);
      });
      eye(.28,0,.72,hot?AMBER:GREEN);
      box(-1.81,-.34,.42,.68,col);
    },18);
  }
  const interceptor = part(10,10,() => {
    bevel(mirror([-4.3,1.02,-2.7,1.66,-3.36,4.77,-1.83,4.65,2.42,1.19,4.9,0]),IRON,.21,18);
    sides(() => {
      tube(-4.07,1.02,4,.56,BLACK);
      box(-4.18,.68,.41,.67,CYAN);
      wire([-2.87,4.22,1.94,1],SILVER,.17);
    });
    bevel([-3.6,0,1,-.9,4.3,0,1,.9],STEEL,.11);
    eye(1.25,0,.57,BLUE);
  },16);
  const sensor = part(7,7,() => {
    joint(0,0,3.14);
    panel(-2.6,-1.82,4.8,3.64,IRON,.61,.22,10);
    sides(() => tube(.1,1.18,3.24,.36));
    eye(.64,0,1.05,CYAN);
    rivets(-2,-.94,-2,.94,3);
  },16);
  const pod = part(10,6,() => {
    panel(-4.8,-2.8,9.6,5.6,IRON,.93,.29,24);
    panel(-3,-2.29,7,4.58,BLACK,.44,.15);
    cells(-1.98,-1.36,4,3,1.35,RED);
    hazard(-3.99,-1.8,.77,3.6,2);
    rivets(-2,2.52,3,2.52,4);
  },15);
  const piston = part(11,4,() => {
    sides(() => {
      tube(-4.9,.92,9.8,.54,SILVER);
      tube(-4.82,.92,5.26,.84,IRON);
      tube(-.27,.92,.97,.88,BRASS);
    });
    tube(-4.95,0,9.9,.34,BLACK);
  });
  const pad = part(9,6,() => {
    panel(-4.18,-2.8,8.36,5.6,BLACK,1.25,.21);
    for(let i=-1;i<=1;i++) panel(1.86,i*1.57-.63,2.39,1.26,STEEL,.26,.16);
    panel(-3.75,-2.45,5.7,4.9,IRON,1,.31,25);
    joint(-.46,0,1.8);
    rivets(-3.1,-1.32,-3.1,1.32,3);
  });
  function glow(c, x, y, r, col, k = 1, ry = r, a = 0) {
    if (k < .003 || r <= 0) return;
    const prev = c.globalCompositeOperation;
    c.globalCompositeOperation = 'lighter';
    blit(c, halos[col] || halos[WHITE], x, y, a, r, ry, k);
    c.globalCompositeOperation = prev;
  }
  function flare(c, x, y, r, col, k = 1, a = 0) {
    glow(c,x,y,r,col,k);
    glow(c,x,y,r*1.57,col,k,.085*r,a);
    glow(c,x,y,.39*r,WHITE,k,.17*r,a);
  }
  function exhaust(c, x, y, a, len, w, k, fire = false) {
    if (k < .005) return;
    add(c,k); blit(c,fire ? flame : jet,x+cos(a)*len*.5,y+sin(a)*len*.5,a,len*.5,w); c.restore();
    glow(c,x,y,w*1.49,fire ? HOT : CYAN,k*.71);
  }

  // ── Shared animation state, populated once per public draw call.
  const frame = {};
  // The live simulation stores campaign Mark and cooldown state separately.
  // External poses can provide the normalized fields directly.
  function worldMark(sw) { return mark(num(sw.mk,num(sw.mark,1))); }
  function pose(c, i, m, p, night, world = false, f = frame) {
    p = p || EMPTY;
    f.c=c; f.i=i; f.m=m; f.col=accent[i]; f.t=num(p.t,num(p.time));
    f.walk=num(p.walkPhase,num(p.stridePhase));
    f.night=night ? 1 : 0; f.shadow=false; f.preview=false; f.world=world;
    f.hull=world ? num(p.ang) : 0;
    f.aim=world ? relative(p.turretRelAng,p.turretAng,f.hull) : num(p.turretAng);
    f.sec=world ? relative(p.secRelAng,p.secAng,f.hull) : num(p.secAng);
    f.kick=max(unit(p.recoil),unit(p.recoilR)); f.aux=unit(p.secRecoil,unit(p.recoilL));
    f.flash=unit(p.flash,unit(p.fl)*.47);
    f.hot=world && finite(p.omegaActiveT) && !finite(p.mk) ? (p.omegaActiveT>0?1:0) : (p.omegaActive?1:0);
    f.charge=max(f.hot,unit(p.omegaCharge));
    f.shield=unit(p.shieldK,i===4 && p.enterImpacted && num(p.up?.mod)>0 ? .5+unit(p.shieldFlash)*.5 : 0);
    f.z=max(0,num(p.hoverZ,.45*num(p.z)));
    f.hp=unit(p.hpFrac,num(p.maxHp)>0 && finite(p.hp)?unit(p.hp/p.maxHp,1):1);
    f.enter=unit(p.enterK,1); f.len=max(0,num(p.beamLen)); f.drones=list(p.drones);
    f.lock=max(f.hot,p.lockdown === true || p.lockedDown ? 1 : unit(p.lockdown));
    f.leap=!!p.leaping || f.z>2; f.leapK=unit(p.leapK);
    f.slash=max(0,num(p.slashT,num(p.bladeT))); f.blade=num(p.slashAng,f.hull+f.aim)-f.hull;
    f.fire=0; f.autoBeam=true; f.autoSlash=true; f.autoBomb=true; f.autoWeb=true;
    f.light=.55+.28*f.night+.15*pulse(f.t*3.4)+.22*f.charge;
    return f;
  }
  function relative(rel, world, hull) { return num(rel,num(world,hull)-hull); }
  function put(f, p, x = 0, y = 0, a = 0, sx = 1, sy = sx, body = false) {
    blit(f.c,p,x,y,a,sx,sy,1,f.shadow,body ? f.flash : 0);
  }
  function link(f, p, x, y, X, Y, len, w = 1) {
    put(f,p,(x+X)/2,(y+Y)/2,atan2(Y-y,X-x),hypot(X-x,Y-y)/len,w);
  }
  function led(f,x,y,r,col,k=1) {
    if (!f.shadow) glow(f.c,x,y,r,col,k*f.light);
  }
  function lamp(f,x,y,a) {
    if (!f.night || f.shadow) return;
    const c=f.c;
    add(c,.28); blit(c,beamCone,x+cos(a)*10,y+sin(a)*10,a,10,4.4); c.restore();
    led(f,x,y,2.3,ICE);
  }
  function variants(make) { return [null,make(1),make(2),make(3)]; }

  // ── Behemoth. The head, chin hardpoints and sight line share the neck pivot.
  const strider = variants(m => {
    const armor=skin[m], trim=edge[m];
    return {
      thigh:part(11,6,() => {
        tube(-5,0,10,1.85,IRON);
        bevel([-4,-2.36,1.4,-2.8,4.52,-1.3,4.52,1.3,1.4,2.8,-4,2.36],armor,.26,18);
        joint(3.38,0,1.82,trim);
        seam([-1.1,-2.25,.21,0,-1.1,2.25]);
        if(m===3) conduit([-4,0,-1,.01,.34,1,1.65,1],AMBER);
        else vent(-3.54,-1.36,2,2.72,4);
      }),
      hull:part(29,18,() => {
        bevel(mirror([-14,5,-11.32,8.4,6.9,8.4,12.9,5,14,2.7]),BLACK,.38,44);
        sides(() => {
          tube(-13.9,5.24,23,1.32);
          for(let i=0;i<3;i++) {
            const x=-12.8+i*7.65;
            panel(x,2.72,7.42,5.14,armor,.83,.26,28);
            rivets(x+.77,7.21,x+6.33,7.21,4);
            vent(x+.96,4.1,5,1.7,7);
          }
          eye(-12.2,6.38,.54,RED);
        });
        bevel(mirror([-13,3.31,-9.32,5.09,7.7,4.53,12.7,2.27]),armor,.37,94);
        for(let i=0;i<4;i++) {
          const x=-11.72+i*5.47;
          panel(x,-3.64,5.2,7.28,i===3 ? trim : armor,.87,.23,20);
          sides(() => rivets(x+.72,2.96,x+4.44,2.96,3));
          if (i<2) vent(x+.72,-1.87,3.76,3.74,6);
        }
        if(m===1) {
          joint(2.02,0,2.5,STEEL);
          hazard(5.74,-.64,3.46,1.28,3);
        } else {
          sides(() => conduit([-11,3.39,-5,3.39,-3.5,2.51,6,2.51,8,1.4],m===3?AMBER:OXIDE,.29));
          if(m===3) {
            panel(-11.61,-2.58,13.58,5.16,INK,.82,.21);
            for(let i=0;i<8;i++) {
              const x=-10.9+i*1.52;
              tube(x,0,1.19,2.12,BRASS);
              box(x+.15,-1.84,.78,3.68,grad(x,-2,x,2,HOT,GOLD,WHITE,AMBER,HOT));
            }
          }
        }
      }),
      skirt:part(26,11,() => {
        if (m===3) {
          bevel([-12.74,5.1,-10,-4.75,12,-4.75,7,.93,-3.3,2.13],BLACK,.33,39);
          wire([-11,4,-3,1.56,6,.58,9.63,-2.31],BRASS,.6);
        }
        for (let i=0;i<5;i++) {
          const x=-11.68+4.61*i;
          bevel([x,-4.22,x+4.36,-4.22,x+3.81,.22,x+2.48,1.19,x-.4,.76],armor,.27,21);
          seam([x+.12,-2.65,x+3.58,-2.65]);
          rivets(x+.4,.03,x+2.66,.35,3);
          if(i===0||i===4) hazard(x+.41,-2.23,3.12,1.15,3);
        }
        eye(10.37,-.41,.6,AMBER);
        if(m===3) conduit([-10.51,3.44,-6.4,1.56,-1.1,1.2],AMBER,.36);
      }),
      neck:part(12,8,() => {
        sides(() => tube(-5.63,2.28,11.2,.86));
        for(let i=0;i<5;i++) panel(-5.2+2.06*i,-3.46,1.94,6.92,i%2?armor:IRON,.7,.26,6);
        if(m===3) conduit([-5,0,5,0],AMBER,.82);
      }),
      head:part(13,12,() => {
        bevel(mirror([-6.15,3.18,-4,5.59,2.47,5.32,5.98,3.08]),armor,.35,66);
        sides(() => {
          bevel([-5,2.36,1.37,1.66,4.44,3.48,2.1,5.09,-3,4.91],m===3?trim:IRON,.23,11);
          vent(-3.59,3.09,3.44,1.23,5);
          rivets(-2.74,2.44,.11,2.17,3);
          eye(2.54,3.53,.62,AMBER);
        });
        panel(-4.86,-2.58,7.88,5.16,armor,1.02,.23,22);
        wire([2.57,-3.79,4.61,-2,4.61,2,2.57,3.79],INK,1.66);
        conduit([2.57,-3.79,4.61,-2,4.61,2,2.57,3.79],RED,.78);
        wire([4.69,-1.19,4.69,1.19],GOLD,.34);
        if(m===3) reactor(-1.64,0,2.08,AMBER);
        else { seam([-3.53,-2,-2.68,0,-3.53,2]); box(-1.5,-.41,2.4,.82,CHALK); }
      }),
      chin:part(10,3,() => {
        g.translate(-4.8,0); barrel(9.4,1.18,m===3?BRASS:IRON);
        if(m===3) conduit([1,0,8.7,0],AMBER,.51);
      })
    };
  });
  function drawStrider(f) {
    const { c,m,t,walk,aim,kick,shadow }=f, p=strider[m];
    // Solve the two-link knee in the plane of each diagonal foot pair.
    for(let s=-1;s<=1;s+=2) for(let end=-1;end<=1;end+=2) {
      const phase=walk+(s*end>0?0:PI), lift=max(0,sin(phase));
      const x=-3+end*8, y=s*5.8, X=x+end*3.38+cos(phase)*2.56, Y=s*(16.47-lift*1.32);
      const dx=X-x, dy=Y-y, d=hypot(dx,dy), h=sqrt(max(0,6.95*6.95-d*d/4))/d;
      const u=(x+X)/2+s*end*dy*h, v=(y+Y)/2-s*end*dx*h;
      if(!shadow && abs(walk)>.005 && cos(phase)<-.6 && sin(phase)<0) {
        const q=-sin(phase);
        blit(c,dust,X-3-q*3,Y,phase,3+q*3,2+q,.58*(1-q));
      }
      put(f,pad,X,Y,s*end*.19,1+.09*lift);
      link(f,piston,u,v,X,Y,10);
      link(f,p.thigh,x,y,u,v,8.42);
      if(m===3 && !shadow) {
        add(c,.72); line(c,u,v,X,Y,AMBER,.26); c.restore();
        led(f,u,v,2.22,AMBER);
      }
    }
    const bob=.28*sin(2*t)+.18*cos(2*walk);
    local(c,0,bob);
    put(f,p.hull,-3,0,0,1,1,true);
    if(m>=2) {
      for(let s=-1;s<=1;s+=2) {
        put(f,p.skirt,-3,8.24*s,0,1,s);
        put(f,pod,-4.6,s*(7.94+.23*f.aux),s*.065,.97);
        led(f,7.35,7.83*s,3,AMBER,beat(t*1.63+s*.15,.49));
      }
      if(!shadow) put(f,sensor,1,0,f.sec,1.19);
      if(m===3) led(f,-8.3,0,8.2,AMBER,.63+.32*f.charge);
    }
    local(c,7,0,aim);
    put(f,p.neck,3.46,0);
    for(let s=-1;s<=1;s+=2) put(f,p.chin,13.08-1.38*kick,s*2.76);
    if(m===3) put(f,p.chin,13.73-kick,0,0,1,1.34);
    put(f,p.head,8.36-.43*kick,0,0,1,1,true);
    if(!shadow) {
      led(f,12.76,0,4.83,HOT); lamp(f,13,0,0);
      if(m===3) led(f,17,0,3+f.charge*4,AMBER,.75);
      if(kick>.02) for(let s=-1;s<=1;s+=2) muzzle(c,17.8-1.38*kick,2.76*s,0,4.6,kick,t,AMBER);
    }
    c.restore(); c.restore();
  }

  // ── Valkyrie. Each impeller rotates inside its stationary armored duct.
  const fan = part(17,17,() => {
    radial(13,() => {
      poly([1,-.24,5.39,-1.68,7.79,-1.32,7.98,.15,4.69,-.33,1.53,.54],
        grad(3,-1.53,3,.38,BLACK,STEEL,IRON,BLACK),INK,.1);
      wire([2,-.51,5.37,-1.56,7.61,-1.24],SILVER,.09);
    });
    joint(0,0,2.58); eye(0,0,1.48,CYAN);
  });
  const carrier = variants(m => {
    const armor=[null,'#495865','#405369','#202f43'][m], trim=edge[m];
    return {
      wing:part(m===3?58:49,32,() => {
        const tip=m===3 ? 15.56 : 11.83;
        bevel([-23,-15.4,23,-15.4,17.72,-2.44,4.1,6.51,-9.55,tip-2.1,-21.7,tip,
          -18.62,4.3,-23,2.54,-18.21,-7.92],armor,.46,165);
        bevel([-18,-11.2,20,-11.2,14,-4.17,-15,6.15,-19,5.2,-14.4,-4.4],IRON,.24,58);
        seam([16.8,-8.56,4.51,-.8,-7.45,1.23,-14.3,9.32]);
        tube(-22.71,-6.35,16,2.19,armor);
        tube(-22.83,-6.35,2.04,2.3,STEEL);
        vent(-18.72,-8.06,6.12,3.21,9);
        bevel([-19.91,tip-1,-12.37,tip-2.03,-6.27,tip-7,-16,tip-7.5],m===3?BLACK:STEEL,.21,20);
        wire([-19.49,tip-.63,-9.75,tip-2.6,-4.21,tip-5.94],trim,.47);
        if(m===3) {
          bevel([-28.47,15.61,-23,-7.45,-19.4,-12.5,-14.56,-7.42,-14.2,9.53],BLACK,.34,49);
          bevel([-27.12,14.37,-23.36,-3.55,-19.2,-6.94,-21.61,10.26],armor,.22,24);
          wire([-28.16,15.04,-17.76,10.95,-11.05,10.29],BRASS,.54);
          conduit([-26.23,12.54,-23.45,2.23,-23.15,-3],BLUE,.62);
          conduit([-19.9,13.68,-10.01,11.71,1.83,4.3,9,-7],BLUE,.51);
          bevel([-22.79,-11.15,8,-11.15,4.57,-8.56,-14,-7.3],BRASS,.25,27);
        } else hazard(-8.9,-9.9,8.57,1.04);
        eye(-20,tip-1.25,.71,RED);
      }),
      duct:part(22,22,() => {
        disc(0,0,10.64,grad(-3,-10,3,10,SILVER,armor,BLACK),INK,.46);
        disc(0,0,9.29,INK,trim,.34);
        ring(g,0,0,8.33,BLUE,.37);
        radial(8,i => {
          bevel([8.93,-2.81,10,-3,10.62,-1.44,10.49,2.57,9.18,2.83],armor,.14,9);
          rivets(9.76,-1.76,9.76,1.98,3,.12);
          ring(g,0,0,8.85,i%2?CYAN:trim,.39,-.15,.15);
        });
      }),
      deck:part(59,25,() => {
        bevel(mirror([-28.5,7.66,-24.39,11.09,5.82,11.24,21,7.47,28.62,2.02]),BLACK,.48,85);
        sides(() => {
          bevel([-26,6.8,21.83,5.38,12.18,9.25,-18.2,11.61,-26.58,9.81],armor,.37,87);
          vent(-23,8.19,9.15,1.5,12);
          rivets(-11,9.8,10,8.54,11);
          for(let i=0;i<6;i++) box(-12.51+i*4.54,8.61-i*.19,1.98,.34,m===3?BLUE:CHALK);
        });
        bevel([-27,-7.27,-15.2,-9.08,12.93,-8.68,26.94,-3.47,28.81,1.49,19.07,6.01,-22.84,8.84,-27.81,7.09],
          armor,.38,380);
        // Angled landing strip, blast deflectors, arresting cables and launch marks.
        local(g,0,0,-.079);
        poly([-26,-4.5,23,-4.5,26.4,3.94,-26,3.94],'#0b131e96');
        for(let i=0;i<9;i++) seam([-23+i*5.63,-4.2,-23+i*5.63,3.77],.095);
        for(let i=0;i<12;i++) box(-25+i*4.27,-.18,2.53,.31,CHALK);
        for(let i=0;i<4;i++) wire([-23+i*1.71,-4,-22.3+i*1.71,0,-23+i*1.71,3.8],STEEL,.25);
        sides(s => {
          const y=s>0?3.72:4.43;
          wire([-25,y,23,y],m===3?BRASS:SILVER,.32);
          for(let i=0;i<13;i++) box(-24+i*3.73,y-.74,.51,.43,m===1?GOLD:CYAN);
          if(m===3) conduit([-14,2.07,19.53,2.07,23,.97],BLUE,.42);
          wire([14,1.36,16.22,.19],CHALK,.51);
          wire([17,1.36,19.22,.19],CHALK,.51);
        });
        g.restore();
        // Offset control island.
        panel(-11.72,-8.98,14.3,4.41,BLACK,.84,.22,38);
        panel(-9.84,-8.47,8.93,3.69,STEEL,.64,.24,14);
        panel(-8.1,-8.05,6.9,2.71,armor,.39,.16);
        for(let i=0;i<5;i++) box(-7.7+i*1.21,-7.93,.87,.47,CYAN);
        joint(-7.21,-6.68,1.35); eye(-2.13,-6.66,.82,GOLD);
        hazard(-24.52,6.48,6.12,1.05);
        if(m===3) sides(() => conduit([-23,7.66,-1,6.68,13,5.86,21,3.45],BLUE,.34));
      }),
      bay:part(15,4,() => {
        panel(-7.27,-1.75,14.54,3.5,armor,.68,.26,30);
        vent(-5.78,-1.18,11.56,1.36,15);
        hazard(-5.48,.46,10.95,.71,10);
      }),
      broadside:part(13,5,() => {
        g.translate(-6.15,0); barrel(12,1.29,IRON);
        panel(-.15,-2.2,5.14,4.4,armor,.86,.29,15);
        joint(1.55,0,1.32,trim);
      })
    };
  });
  // A single union avoids multiplying shadow opacity where the deck covers
  // the nacelles. The rotating blades stay inside these fixed silhouettes.
  const carrierShade=variants(m => part(60,70,() => {
    const p=carrier[m];
    for(let s=-1;s<=1;s+=2) {
      blit(g,p.wing,0,18*s,0,1,s);
      if(m===1) blit(g,p.duct,-4,20*s,0,1.16);
      else {
        blit(g,p.duct,-12.9,21.1*s,0,.93);
        blit(g,p.duct,10.5,17.93*s,0,.93);
      }
    }
    blit(g,p.deck);
  },5));
  function drawCarrier(f) {
    const { c,m,t,shadow,hot }=f, p=carrier[m], over=max(f.fire,hot);
    if(shadow) { put(f,carrierShade[m]); return; }
    for(let s=-1;s<=1;s+=2) {
      put(f,p.wing,0,s*18,0,1,s);
      exhaustIfLit(f,-22.8,s*11.65,PI,6+over*9+pulse(t*31),4.2,.58+over*.4);
      const count=m===1?1:2;
      for(let i=0;i<count;i++) {
        const x=m===1?-4:i?10.5:-12.9, y=s*(m===1?20:i?17.93:21.1), k=m===1?1.16:.93;
        put(f,p.duct,x,y,0,k);
        put(f,fan,x,y,s*(i?-1:1)*t*(4+over*7),k);
        led(f,x,y,m===3?8.64:5.5,BLUE,m===3?1.22:.66);
        if(m===3) {
          add(c,.59+.32*over);
          ring(c,x,y,2.73,CYAN,.48);
          ring(c,x,y,6.86,BLUE,.63,-t*4,-t*4+4.82);
          c.restore();
        }
        const q=frac(t*1.19+i*.5);
        add(c,(.41+.22*over)*(1-q));
        ring(c,x,y,(8.4+q*4.6)*k,CYAN,.44);
        ring(c,x,y,7.46*k,ICE,.25,s*t*4,s*t*4+2.4);
        c.restore();
      }
      const navY=s*(m===3?32.3:28.58);
      led(f,-20,navY,4,s>0?GREEN:RED,.55+.92*beat(t*1.49,.26));
      const a=s*.89+f.sec;
      local(c,18.91,8.42*s,a);
      put(f,p.broadside,3-f.aux,0,0,.62);
      if(f.aux) muzzle(c,7-f.aux,0,0,4.5,f.aux,t,AMBER);
      c.restore();
      if(m>=2) {
        local(c,-1.72,12.77*s,s*PI/2+f.sec*.39);
        put(f,p.broadside,5-f.kick*1.4,0,0,1.21,1.16);
        if(f.kick) muzzle(c,12.37-f.kick*1.4,0,0,7,f.kick,t,GOLD);
        c.restore();
      }
    }
    put(f,p.deck,0,0,0,1,1,true);
    if(m>=2) {
      put(f,sensor,9.8,-5.73,f.aim,.92);
      for(let i=0;i<3;i++) put(f,interceptor,-15+i*5.39,5.86-i*.41,-.35,.42);
    }
    if(m===3) {
      for(let s=-1;s<=1;s+=2) {
        put(f,p.bay,-2,s*(1.53+hot*3.4),-.079,1,s);
        glow(c,2,s*2,12,BLUE,.57,1.38,-.079);
      }
      if(hot) {
        glow(c,-2,0,10,HOT,.94,4.7);
        for(let j=-2;j<=2;j++) flare(c,j*2.85-2,.41*sin(13*t+j),1.95,GOLD,.94);
      }
    }
    led(f,-2.13,-6.66,3.26,GOLD,beat(t*1.43,.41));
    lamp(f,27,0,0); led(f,26.91,0,3,BLUE);
  }
  function exhaustIfLit(f,x,y,a,len,w,k,fire=false) {
    if(!f.shadow) exhaust(f.c,x,y,a,len,w,k,fire);
  }

  // ── Ratte. The outer tread pair and four ground shoes deploy independently.
  const track = part(49,8,() => {
    panel(-24.2,-3.8,48.4,7.6,INK,1.94,.36,90);
    for(let i=0;i<20;i++) {
      const x=-23.7+i*2.39;
      panel(x,-3.33,2.18,6.66,IRON,.42,.17,7);
      sides(() => box(x+.4,1.73,1.2,1.06,BLACK));
    }
  });
  const cleat = part(2.6,7,() => {
    bevel([-.93,-3.22,.49,-3.22,1.09,0,.49,3.22,-.93,3.22,-.35,0],STEEL,.13,11);
    rivets(-.21,-2.28,-.21,2.28,2,.23);
  });
  const shoe = part(8,6,() => {
    panel(-3.77,-2.83,7.54,5.66,IRON,.83,.28,31);
    hazard(-3.02,1.08,6.04,1.13);
    joint(0,-.5,1.61,BRASS);
    sides(() => eye(2.84,1.44,.39,RED));
  });
  const landship = variants(m => {
    const armor=skin[m], trim=edge[m];
    return {
      deck:part(50,29,() => {
        bevel(mirror([-24.6,8.81,-20.8,13.84,17.91,13.84,24.49,9.13]),BLACK,.41,110);
        bevel(mirror([-23,7.51,-18.16,11.32,17,11.54,23.12,8.4]),armor,.4,230);
        sides(() => {
          for(let i=0;i<6;i++) {
            const x=-20.68+i*6.78;
            panel(x,9.07,6.49,4.47,armor,.59,.29,18);
            rivets(x+.61,12.93,x+5.89,12.93,4);
            seam([x+.76,11.77,x+2.97,10.24,x+5.65,10.24]);
            if(m===3) box(x+1,11.95,3.81,.43,RED);
          }
          tube(-24.62,7.12,7.21,1.95,STEEL);
          tube(-24.35,7.12,2.84,2.14,IRON);
          disc(-21.98,7.14,1.37,INK,STEEL,.34);
          vent(-18.56,4.21,6.9,4.16,10);
          joint(17.24,6.27,2.06,trim);
          rivets(13,8.18,18.8,8.18,5);
          if(m>1) hazard(13.36,9.74,5.78,1.84);
          eye(21.32,7.8,.62,GOLD);
        });
        panel(-21.05,-4.23,10.81,8.46,IRON,1.24,.23,22);
        if(m>1) {
          panel(-20.55,-3.68,8.1,7.36,BLACK,.55);
          cells(-19.2,-2.26,4,3,2.21,m===3?RED:AMBER);
        } else vent(-19.89,-3.01,7.24,6.02,10);
        panel(-12.05,-6.77,5.33,13.54,armor,.92,.27,24);
        for(let i=0;i<6;i++) box(-8.16,-5.26+i*1.83,.8,1.14,i%2?CYAN:BLUE);
        joint(-9.98,0,1.98,STEEL);
        if(m===3) sides(() => conduit([-20,4.11,-10,4.11,-7,7.8,13.87,7.8],RED,.46));
      }),
      ram:part(9,32,() => {
        sides(() => {
          bevel([-4,-.5,3.21,-.5,.59,14.51,-3.74,15.39],IRON,.33,47);
          bevel([1.03,0,3.6,0,.74,14.48,-.67,15.09],trim,.24,28);
          rivets(-2.64,.92,-2.68,13.93,8,.18);
          if(m>1) {
            local(g,-.76,2.1,PI/2+.095); hazard(0,0,10.91,1.38,8); g.restore();
            for(let j=1;j<=4;j++) {
              const u=2.66-j*.6, y=j*3.14;
              bevel([u-.73,y-1,u+1.95,y,u-1.12,y+1],STEEL,.21);
            }
          }
        });
      }),
      turret:part(24,20,() => {
        joint(0,0,9.45,IRON);
        bevel(mirror([-11.45,5.2,-8,8.52,4.55,9.13,10.88,5.14,11.38,1.55]),armor,.41,145);
        sides(() => {
          bevel([-10.41,4.13,7.27,4.47,5.06,7.93,-7.17,7.61],armor,.26,33);
          rivets(-6.77,6.98,4.47,7.24,7);
          vent(-8.44,4.91,5.47,1.47,8);
          wire([-.84,5.46,4.54,5.46,7.36,4.27],m===3?BRASS:OXIDE,.71);
          if(m===3) conduit([-8.53,3.43,6.01,3.43,9,2.65],RED,.49);
        });
        panel(-8.32,-4.09,15.04,8.18,armor,1.32,.32,43);
        joint(-3.88,0,3.22,trim);
        panel(.27,-2.78,4.87,5.56,IRON,.45,.18,13);
        vent(1.06,-1.94,3.16,3.88,6);
        eye(-7.01,-2.7,.57,RED);
        if(m===3) reactor(-2.58,0,3.32,RED);
      }),
      cannon:part(23,5,() => {
        g.translate(-11.12,0); barrel(22.13,m===1?2.33:1.94,armor);
        if(m>1) tube(11.67,0,1.47,1.7,trim);
      }),
      flank:part(15,7,() => {
        tube(-2,0,9.13,1.22,STEEL);
        tube(4.2,0,3,1.69,IRON);
        panel(-7.27,-3.19,8.94,6.38,armor,1.26,.27,21);
        joint(-3.29,0,2.16,trim); eye(.06,0,.83,RED);
        hazard(-6.03,1.97,5.31,.65);
      })
    };
  });
  const howitzer = part(28,5,() => { g.translate(-13.59,0); barrel(25.16,2.12,BLACK,true); });
  function drawLandship(f) {
    const {c,t,walk,m,kick,aux,shadow,lock}=f, p=landship[m];
    for(let s=-1;s<=1;s+=2) {
      for(let j=0;j<(m===3?2:1);j++) {
        const y=s*(m===3?12.53+j*5.33:14.24), w=m===3?.72:1;
        put(f,track,0,y,0,1,w);
        if(!shadow) for(let n=0;n<19;n++)
          put(f,cleat,(n-9.5+frac(walk*.94))*2.39,y,0,1,w);
      }
      if(m===3) for(let end=-1;end<=1;end+=2) {
        const x=end*15, X=x+end*(1+4*lock), Y=s*(16.7+8.44*lock);
        link(f,piston,x,s*9.36,X,Y,10,1.24);
        put(f,shoe,X,Y,-end*s*.19,1,s);
        if(!shadow && lock>.12) {
          led(f,X,Y,4,RED,lock);
          sparks(c,X,Y,6,t+end+s*.41,AMBER,7,lock);
        }
      }
      if(!shadow) for(let j=0;j<3;j++) {
        const q=frac(t*.78+j/3);
        blit(c,smoke,-23-10*q,s*(7.2+q*2),q*2,2.2+q*5,1.68+q*4,(1-q)*.59);
      }
    }
    put(f,p.ram,24,0); put(f,p.deck,0,0,0,1,1,true);
    for(let s=-1;s<=1;s+=2) {
      lamp(f,26,s*8,s*.1);
      if(m<2) continue;
      local(c,2,s*13.54,f.sec+s*.28);
      put(f,p.flank,2.8-aux,0);
      exhaustIfLit(f,10,0,0,16+pulse(t*35)*6,8,aux,true);
      c.restore();
      if(!shadow && aux>.1) exhaust(c,-16,s*2.7,PI+s*.55,10,4.3,aux,true);
    }
    local(c,1.76,0,f.aim);
    for(let j=0;j<(m===1?1:2);j++) {
      const y=m===1?0:j?3.12:-3.12, k=j?max(aux,kick*.68):kick, x=16.55-k*3.1;
      put(f,p.cannon,x,y);
      if(!shadow && k>.02) muzzle(c,x+11.11,y,0,8.87,k,t+j,GOLD);
    }
    put(f,p.turret,0,0,0,1,1,true);
    if(m===3) {
      put(f,howitzer,12.47-kick*2,0);
      if(!shadow) {
        led(f,-2.58,0,5.97,RED);
        glow(c,8,0,10,RED,.61,2.43);
        for(let s=-1;s<=1;s+=2) bolt(c,2,1.54*s,15,1.54*s,t+s,CYAN,.32,.31+.6*f.charge);
      }
    }
    c.restore();
  }

  // ── Archangel. Folded radiator leaves, photovoltaic tiles and prism mirrors.
  const orbital = variants(m => {
    const trim=m===1?STEEL:BRASS;
    return {
      array:part(24,12,() => {
        tube(-11.6,0,22.14,.91,trim);
        joint(-9.45,0,1.64,STEEL);
        const reach=m===1?7.32:11.72;
        sides(() => {
          const w=reach+6.84;
          panel(-7.16,.36,w,5.18,trim,.67,.22,21);
          panel(-6.63,.81,w-1.06,4.3,BLACK,.21,.13);
          for(let i=0;i<(m===1?2:3);i++) {
            const x=-6.32+i*5.62;
            box(x,1,5.24,3.86,grad(x,1,x+5.24,4.86,'#10192f','#48557e','#202846','#67567b','#152234'));
            for(let j=1;j<6;j++) box(x+j*.86,1,.085,3.85,'#c2d4ff89');
            box(x,2.92,5.23,.14,trim);
            wire([x,1,x+5.24,1,x+5.24,4.85],GOLD,.08);
          }
          rivets(-5.57,5.32,reach-1.47,5.32,9,.092);
          if(m===3) conduit([-6,.54,9.51,.54,11.05,1.36],VIOLET,.33);
        });
        tube(-6.4,0,reach+5.95,.29,trim);
      }),
      bus:part(33,23,() => {
        sides(() => {
          for(let i=0;i<6;i++) panel(-14.98+i*1.52,2.91,1.24,6.21-i*.32,STEEL,.26,.13);
          tube(-14.81,4.15,24.32,.84,trim);
          bevel([-11.9,2,-9.83,8.72,-.84,10.83,6.55,7.74,11.78,3.08],BLACK,.26,56);
          vent(-7.73,5.39,6.54,2.45,9,trim);
          if(m>1) for(let j=0;j<4;j++) {
            const x=-5.53+j*2.36;
            tube(x,8.28,2.19,.8,trim); box(x+.3,7.81,1.49,.89,VIOLET);
          }
          eye(6.08,6.19,.88,VIOLET);
        });
        bevel(mirror([-13.53,3.64,-5.21,8.51,4.88,8.45,12.16,3.73,15.3,1.98]),m===1?IRON:BLACK,.41,105);
        sides(() => {
          wire([-11.36,3.84,-4.52,7.84,4.54,7.85,11.42,3.57],trim,.69);
          rivets(-2.9,7.08,3.14,7.08,5);
        });
        tube(7.5,0,8.44,2.5,trim); eye(13.08,0,1.89,VIOLET);
        joint(-8.31,0,4.13,STEEL);
        local(g,-8.31,0);
        radial(8,() => eye(2.59,0,.67,GOLD));
        g.restore();
        reactor(1,0,m===3?6.81:5.46,VIOLET,trim);
        if(m===3) {
          local(g,1,0);
          radial(6,i => poly([0,0,3.65,-2.1,3.65,2.1],i%2?'#bc81ff':'#7959ec',GOLD,.13));
          disc(0,0,3.7,rad(0,0,3.7,WHITE,'#eaceffb2','#bc55ff00'));
          g.restore();
        }
      }),
      mirror:part(11,7,() => {
        tube(-5.21,0,9.21,.81,STEEL);
        joint(-3.82,0,1.29,BRASS);
        disc(1.88,0,3.14,INK,BRASS,.35);
        ring(g,1.88,0,2.49,VIOLET,.42);
        poly([-.34,0,1.88,-1.92,4.17,0,1.88,1.92],grad(0,-1,4,1,BLUE,WHITE,VIOLET),GOLD,.14);
      })
    };
  });
  function drawSatellite(f) {
    const {c,m,t,charge,shadow}=f, p=orbital[m];
    for(let s=-1;s<=1;s+=2) {
      const count=m===3?2:1;
      for(let j=0;j<count;j++) {
        const d=count===2?(j?1:-1):0;
        const a=s*(PI/2-d*(.33+.08*charge)+.069*sin(t*.87)+.13*(1-f.enter));
        const x=d*6.6, y=s*6.15;
        put(f,p.array,x+cos(a)*10.48,y+sin(a)*10.48,a,1,.82+.18*charge+.08*sin(t*.74));
      }
    }
    put(f,p.bus,0,0,0,1,1,true);
    if(m>1) for(let s=-1;s<=1;s+=2) for(let j=0;j<(m===3?2:1);j++) {
      const d=j?-1:1, a=(j?PI:0)+s*d*(.39+.19*sin(t*.96)+charge*.3);
      const x=d*8.23+cos(a)*5, y=s*3.34+sin(a)*5;
      put(f,p.mirror,x,y,a);
      if(!shadow) {
        const u=x+1.88*cos(a), v=y+1.88*sin(a);
        led(f,u,v,4.27,VIOLET);
        if(m===3) bolt(c,u,v,1,0,t+s+j,j?GOLD:VIOLET,.26,.38+charge*.47);
      }
    }
    if(!shadow) {
      flare(c,1,0,5.6+m+charge*4.1,VIOLET,f.light);
      add(c,.8);
      for(let i=0;i<m+1;i++) {
        const a=t*1.29+TAU*i/(m+1);
        ring(c,1,0,4.8+.47*m,i%2?GOLD:ICE,.28,a,a+.72);
      }
      c.restore();
    }
  }

  // ── Titan-X. The pelvis follows the ground track while the chest aims freely.
  const titan = variants(m => {
    const armor=skin[m], trim=edge[m];
    return {
      shin:part(14,7,() => {
        tube(-6.77,0,13.32,1.76,STEEL);
        bevel([-5.82,-2.97,1.1,-3.16,4.49,-1.64,4.49,1.64,1.1,3.16,-5.82,2.97],armor,.33,38);
        joint(-4.16,0,2.29,trim);
        vent(-1.35,-1.82,3.5,3.64,6);
        if(m===3) sides(() => wire([-5,2.54,.18,2.54,3.58,1.35],CYAN,.39));
      }),
      torso:part(24,21,() => {
        bevel(mirror([-11.51,5.27,-6,9.68,2.1,9.36,10.41,3.36]),BLACK,.36,66);
        sides(() => {
          tube(-11.73,5.37,12.24,2.74,IRON);
          tube(-11.84,5.37,2.42,2.81,STEEL);
          box(-11.83,3.3,.76,4.14,CYAN);
          vent(-8.77,3.47,4.33,3.88,7);
          bevel([-6.07,2,-5.49,7.01,-1.46,9.18,5.78,6.82,8.15,2.83],armor,.36,32);
          conduit([-3.23,6.42,1.6,6.42,6.46,3.23],m===3?CYAN:trim,.47);
          rivets(-1.93,7.71,2.95,7.04,4);
        });
        bevel(mirror([-8.36,2.73,-3.33,5.56,3.45,5.04,9.21,2.43]),armor,.33,45);
        if(m===3) reactor(-1.91,0,4.86,CYAN);
        else { vent(-5.83,-2.56,5.05,5.12,7); eye(1.32,0,1.58,CYAN); }
      }),
      breast:part(10,5,() => {
        bevel([-4.87,-2.12,2.56,-1.86,4.81,.18,1.4,2.22,-3.2,1.67],armor,.3,19);
        wire([-4.06,-1.46,2.23,-1.1,3.53,.1],BRASS,.49);
        conduit([-2.76,.85,1.17,1.27,2.91,.44],CYAN,.32);
      }),
      helm:part(9,9,() => {
        bevel(mirror([-4.27,2.07,-1.63,4.07,1.09,3.28,4.29,1.89]),armor,.32,26);
        sides(() => {
          tube(-3.71,3.11,4.26,.69,trim);
          joint(-1.9,2.86,.86,STEEL);
        });
        panel(-3.62,-1.86,4.74,3.72,IRON,.71,.18,12);
        wire([1,-2.83,2.57,0,1,2.83],INK,1.64);
        conduit([1,-2.83,2.57,0,1,2.83],CYAN,.81);
      }),
      shoulder:part(17,11,() => {
        joint(-1,0,4.54,STEEL);
        bevel([-7.89,-2.55,-3.46,-4.98,4.31,-4.54,8.02,-.74,5.68,4.23,-2.86,5.19,-7.99,2.15],
          armor,.41,66);
        bevel([-5.09,-2.98,3.46,-3.37,6.33,-.53,4.31,2.26,-3.32,3.42],m===3?BLACK:armor,.26,31);
        wire([-4.8,3.69,4.84,3.01,7.2,-.58],trim,.59);
        seam([-2,-2.9,-1,0,-2.79,2.33]); rivets(-.44,1.93,3.59,1.67,4);
        if(m===1) { vent(-4.1,-1.71,3.71,3.21,6); box(2,-2,1.3,3.17,CHALK); }
        else { hazard(-3.94,3.29,6.55,.97); eye(5.93,-.25,.76,CYAN); }
      }),
      rotary:part(18,7,() => {
        for(let i=-2;i<=2;i++) tube(-7.32,i*.99,16.13,.49,i%2?STEEL:IRON);
        tube(-8.82,0,7.3,3.16,armor);
        for(let i=0;i<3;i++) tube(-2.93+i*4.95,0,1.19,2.88,trim);
        hazard(-7.5,-.82,4,1.64,4);
        if(m===3) sides(() => conduit([-7,2.2,-1,2.2,1.5,1.69,7,1.69],CYAN,.35));
      })
    };
  });
  const fist = part(9,8,() => {
    panel(-4.31,-3.47,6.66,6.94,IRON,1,.27,23);
    for(let i=-1;i<=1;i++) panel(.67,i*2.32-1,3.51,2,STEEL,.55,.19);
    joint(-1.65,0,1.89);
  });
  function drawTitan(f) {
    const {c,t,m,shadow,walk,hot}=f, p=titan[m];
    for(let s=-1;s<=1;s+=2) {
      const a=walk+(s===1?PI:0), x=-12.53+3.76*cos(a), y=s*(8.18+1.23*sin(a));
      put(f,pad,x,y,s*.18,1.56,1.38);
      link(f,p.shin,x,y,1.8,s*3.23,11.2);
    }
    local(c,0,0,f.aim);
    for(let s=-1;s<=1;s+=2) {
      const k=s>0?f.kick:f.aux, spread=hot*2.31;
      exhaustIfLit(f,-11.44,s*5.37,PI+s*.14,(f.leap?19:4)+pulse(t*28)*2,4.55,f.leap?1:.29);
      local(c,1,s*(11.23+spread),s*.09);
      put(f,piston,3,0,0,1.44,1.32);
      if(m===1 && s<0) put(f,fist,9.12,0);
      else {
        put(f,p.rotary,9.6-k*1.98,0);
        if(!shadow) {
          led(f,17.99,0,3.55,CYAN,.46+.56*k);
          if(k>.01) muzzle(c,18.3-k*1.98,sin(t*51)*1.47,0,5.8,k,t,CYAN);
        }
      }
      const armorScale=m===1?.88:m===2?1:1.1;
      put(f,p.shoulder,-1.21,0,0,armorScale,s*armorScale);
      if(m>=2) put(f,pod,-2.71,s*(.21+2*hot),s*(.09+hot*.46),.93);
      c.restore();
    }
    put(f,p.torso,0,0,0,1,1,true);
    if(m===3) for(let s=-1;s<=1;s+=2) {
      put(f,p.breast,-2,s*(2.42+3.01*f.charge),s*f.charge*.36,1,s);
      if(hot && !shadow) bolt(c,-2,0,2,s*14.82,t+s,CYAN,.51,.84);
    }
    put(f,p.helm,6.43,0,0,1,1,true);
    if(!shadow) {
      led(f,8.54,1.61*sin(t*3),3.56,CYAN); lamp(f,9,0,0);
      if(m===3) flare(c,-2,0,4.07+4.05*f.charge,CYAN,.48+.45*f.charge);
    }
    c.restore();
  }

  // ── Hive-Mind. Open ring segments allow the machinery below to show through.
  function hexBand(r, width, armor, trim, ports) {
    return part(2*r+3,2*r+3,() => {
      const u=r*.866, v=u-width;
      radial(6,i => {
        const a=r*.5-.46, b=a-width*.57;
        bevel([v,-b,v+.79,-b-.51,u-.55,-a,u,-a+.72,u,a-.72,u-.55,a,v+.79,b+.51,v,b],
          armor,.31,36);
        wire([u-.97,-a+.32,u-.48,-a+1.1,u-.48,a-1.1,u-.97,a-.32],trim,.38);
        const len=a*.69;
        if(ports===6 || ports===4 && i%3!==0) {
          panel(v+.41,-len,width-1.53,len*2,INK,.61,.18);
          const x=v+width*.36;
          conduit([x,-len+.68,x,len-.68],i%2?GREEN:CYAN,.65);
          for(let j=-1;j<=1;j++) box(x+.36,j*len*.51-.19,.81,.38,MINT);
        } else {
          vent(v+.72,-len*.64,width-1.63,len*1.28,4);
          rivets(v+.53,-b+.78,v+.53,b-.78,4);
        }
        joint(v+width*.5,a-.66,.89,trim);
      });
    });
  }
  const hive = variants(m => ({
    base:part(34,34,() => {
      hexPath(g,0,0,16.49); finish(rad(0,0,17,IRON,BLACK,INK),STEEL,.29);
      radial(6,() => {
        bevel([4,-1,12,-6.41,14.12,-3.2,14.12,3.2,12,6.41,4,1],skin[m],.28,28);
        vent(9.4,-2.83,2.95,5.66,5);
        conduit([5.62,0,7.25,0,11.58,4.26],GREEN,.4);
      });
    }),
    outer:hexBand(m===1?18.67:m===2?20.17:22,5.3,skin[m],edge[m],m===1?4:6),
    core:part(19,19,() => {
      reactor(0,0,8.34,GREEN,edge[m]);
      if(m>=2) {
        disc(0,0,5.08,rad(0,0,5.08,MINT,'#205263',INK),edge[m],.41);
        radial(6,() => wire([.19,0,3.93,0],STEEL,.25));
        eye(0,0,3.03,m===3?MINT:GREEN);
        ring(g,0,0,4.31,GOLD,.27);
      }
    }),
    vane:part(9,5,() => {
      bevel([-4.18,-1.33,2.53,-2.22,4.28,0,2.53,2.22,-4.18,1.33,-2,0],skin[m],.22,17);
      conduit([-.72,-1,2.39,0,-.72,1],GREEN,.46);
      if(m>=2) eye(1.16,0,1.29,m===3?CYAN:GOLD);
    })
  }));
  const middle = hexBand(14.8,4.27,IRON,STEEL,6), inner = hexBand(10.42,2.7,BLACK,BRASS,0);
  function drawHive(f) {
    const {c,t,m,shadow}=f, p=hive[m], a=t*(.26+1.12*f.fire+1.26*f.hot);
    if(!shadow) put(f,p.base,0,0,0,1,1,true);
    put(f,p.outer,0,0,a);
    if(shadow) {
      put(f,p.base,0,0,0,.71);
      return;
    }
    if(m>=2) put(f,middle,0,0,-a*1.68);
    if(m===3) put(f,inner,0,0,a*2.46);
    const n=m>1?6:4;
    for(let i=0;i<n;i++) {
      const b=TAU*i/n+PI/2, r=(m===1?17.64:20.09)+.75*sin(t*1.92+i);
      const x=cos(b)*r, y=sin(b)*r;
      put(f,p.vane,x,y,b);
      led(f,x,y,3.56,i%2?CYAN:GREEN);
      if(!shadow && m>=2 && i%3===0) {
        put(f,sensor,x,y,-a,.81);
        if(f.hot) bolt(c,x,y,0,0,t+i,MINT,.31,.74);
      }
    }
    put(f,p.core,0,0,-a*.5);
    if(!shadow) {
      flare(c,0,0,7.56+4*f.charge,GREEN,f.light);
      add(c,.64);
      ring(c,0,0,6.31,GOLD,.41,t*2,t*2+1.44);
      ring(c,0,0,6.31,MINT,.41,t*2+PI,t*2+4.58);
      c.restore();
    }
  }
  const painters=[drawStrider,drawCarrier,drawLandship,drawSatellite,drawTitan,drawHive];

  // ── Live effects. Paths use only recorder primitives. No live gradient or blur.
  function sparks(c,x,y,r,t,col,n=10,k=1) {
    if(k<.005) return;
    add(c,k);
    const opacity=alpha(c);
    for(let i=0;i<n;i++) {
      const q=frac(t*1.81+i*.618), a=i*2.4+floor(t*1.81+i*.618)*.89;
      const dx=cos(a)*r, dy=sin(a)*r;
      c.globalAlpha=opacity*(1-q);
      line(c,x+dx*q,y+dy*q,x+dx*(q+.14),y+dy*(q+.14),i%3?col:WHITE,.16+r*.024);
    }
    c.restore();
  }
  function bolt(c,x,y,X,Y,t,col=CYAN,w=.4,k=1) {
    const dx=X-x, dy=Y-y, d=hypot(dx,dy);
    if(d<.05 || k<.005) return;
    const n=clamp(Math.ceil(d/2.8),5,21), jitter=min(.098,4.6/d), phase=floor(t*19);
    add(c,k);
    c.beginPath(); c.moveTo(x,y);
    for(let i=1;i<n;i++) {
      const q=i/n, e=sin(i*74.319+phase*13.17)*sin(i*21.4+phase)*jitter;
      c.lineTo(x+dx*q-dy*e,y+dy*q+dx*e);
    }
    c.lineTo(X,Y);
    c.strokeStyle=col; c.lineWidth=w*2.3; c.stroke();
    c.strokeStyle=ICE; c.lineWidth=w*.79; c.stroke();
    c.restore();
  }
  function laser(c,x,y,X,Y,col,w=.57,k=1) {
    add(c,k*.27); line(c,x,y,X,Y,col,w*4.2); c.restore();
    add(c,k); line(c,x,y,X,Y,col,w*1.64); line(c,x,y,X,Y,WHITE,w*.5); c.restore();
    glow(c,X,Y,w*6,col,k);
  }
  function muzzle(c,x,y,a,r,k,t,col) {
    if(k<.005) return;
    local(c,x,y,a);
    flare(c,0,0,r,col,k);
    add(c,k);
    for(let i=-1;i<=1;i++) {
      const u=(1.13+.31*pulse(t*74+i)-abs(i)*.58)*r;
      c.beginPath(); c.moveTo(-.18*r,0); c.lineTo(.26*r,-r*.21);
      c.lineTo(u,r*i*.44); c.lineTo(.26*r,r*.21);
      c.fillStyle=i?col:WHITE; c.fill();
    }
    c.restore();
    blit(c,smoke,r*(1-k),0,t,r*.73,r*.61,k*.49);
    local(c,r*(1-k),0,0,.39,1);
    add(c,k*.75); ring(c,0,0,r*(1-.69*k),ICE,r*.054); c.restore();
    c.restore(); c.restore();
  }

  function slag(c,x,y,r,k=1) {
    blit(c,crater,x,y,0,r,r*.78,k);
    glow(c,x,y,r*.86,HOT,k,r*.52);
  }
  function wave(c,x,y,r,k,t,emp=false,col=emp?CYAN:GOLD,w=.67) {
    if(k<=.005 || r<=.05) return;
    add(c,k*.24); ring(c,x,y,r,col,w*5); c.restore();
    add(c,k);
    ring(c,x,y,r,col,w*1.31); ring(c,x,y,r*.91,col,w*.4);
    for(let i=0;i<6;i++) {
      const a=TAU*i/6+t*.91;
      ring(c,x,y,r+.63*w,ICE,w*.52,a,a+.54);
      if(emp) bolt(c,x+r*cos(a),y+r*sin(a),x+r*cos(a+.56),y+r*sin(a+.56),t+i,BLUE,w*.69,.96);
    }
    c.restore();
    if(!emp) for(let i=0;i<8;i++) {
      const a=i*PI/4+.24*sin(i*82), d=r*(.98+sin(i*31)*.07);
      blit(c,dust,x+cos(a)*d,y+sin(a)*d,a,r*.13,r*.34,k*.6);
    }
  }
  function blast(c,x,y,r,q,t,k=1) {
    const h=k*(1-q), d=r*(.23+.76*sqrt(q));
    wave(c,x,y,d*1.68,h,t,false,GOLD,r*.063);
    for(let i=0;i<7;i++) {
      const a=TAU*i/7+t*.17, u=x+cos(a)*d*.66, v=y+sin(a)*d*.54;
      blit(c,smoke,u,v,a,d*.88,d*.83,h*.86);
      glow(c,u,v,d*(.91+sin(i*11+t*36)*.23),i%2?AMBER:HOT,h);
    }
    flare(c,x,y,d*1.61,HOT,h); glow(c,x,y,d,GOLD,h);
    sparks(c,x,y,d*1.86,t,AMBER,14,h);
  }
  function trench(c,x,y,X,Y,r,k=1) {
    const len=hypot(X-x,Y-y);
    if(len<.1) return;
    local(c,x,y,atan2(Y-y,X-x));
    c.globalAlpha=alpha(c)*k;
    line(c,0,0,len,0,'#2013109c',r*2.93);
    line(c,0,0,len,0,'#100b0bed',r*2.19);
    const n=clamp(Math.ceil(len/10),3,26);
    for(let i=0;i<n;i++) {
      const u=(i+.5)*len/n;
      blit(c,crater,u,0,0,len/n*1.12,r*1.72,.74);
      line(c,u,0,u+2*sin(i*41),r*1.48*sin(i*13),HOT,.49);
    }
    glow(c,len/2,0,len,HOT,.53,r*2);
    c.restore(); slag(c,X,Y,r*3.32,k);
  }
  function plasma(c,x,y,X,Y,r,t,k=1,ion=false) {
    const d=hypot(X-x,Y-y), col=ion?VIOLET:HOT, band=ion?CYAN:GOLD;
    if(d<.01 || k<.004) return;
    local(c,x,y,atan2(Y-y,X-x));
    r*=.94+.11*pulse(t*25);
    const n=clamp(Math.ceil(d/2.5),52,100);
    glow(c,d*.5,0,d*.81,col,k,r*3.94);
    add(c,.36*k); line(c,0,0,d,0,col,r*2.72); c.restore();
    add(c,k);
    line(c,0,0,d,0,col,r*1.6);
    line(c,0,0,d,0,band,r*.93);
    line(c,0,0,d,0,WHITE,r*.52);
    for(let s=-1;s<=1;s+=2) {
      c.beginPath(); c.moveTo(0,0);
      for(let i=1;i<=n;i++) {
        const q=i/n, h=sin(PI*q)**.42;
        c.lineTo(d*q,s*r*h*(1.57*sin(q*26-t*12)+.45*sin(q*57-t*17)));
      }
      c.strokeStyle=s===1?band:ICE; c.lineWidth=r*.16; c.stroke();
    }
    c.restore(); c.restore();
    flare(c,x,y,r*3.1,band,k);
    flare(c,X,Y,r*4.95,col,k);
    glow(c,X,Y,r*2.48,band,k);
    sparks(c,X,Y,r*4.7,t,band,16,k);
  }
  function nova(c,x,y,h,r,t,k=1) {
    for(let i=0;i<4;i++) {
      const s=i<2?-1:1, d=i%2, a=(d?.24:.82)+.048*sin(t*2.61+i);
      const u=x+s*h*a, v=y-h*(d?1:.72), col=d?VIOLET:GOLD;
      laser(c,u,v,x,y,col,r*.48,k);
      add(c,k*.36); line(c,u,v,x,y,d?BLUE:VIOLET,r*2); c.restore();
      flare(c,u,v,r*1.68,col,k);
    }
    add(c,k*.8);
    for(let j=0;j<12;j++) {
      const a=t*.47+TAU*j/12, d=r*(2.89+2*pulse(t*13+j*7));
      line(c,x,y,x+cos(a)*d,y+sin(a)*d,j%2?GOLD:VIOLET,r*.14);
    }
    c.restore();
    flare(c,x,y,6.18*r,VIOLET,k); flare(c,x,y,3.48*r,GOLD,k,t*.38);
    wave(c,x,y,r*(1+4.1*frac(t*1.14)),k*(1-frac(t*1.14)),t,true,VIOLET,r*.17);
    sparks(c,x,y,5*r,t,GOLD,18,k);
  }
  function rod(c,x,y,h,q,r,t,k,ground) {
    const impact=clamp((q-.67)/.33);
    if(ground) {
      if(q>=.67) {
        slag(c,x,y,3.5*r,k);
        wave(c,x,y,(1+impact*6.4)*r,(1-impact)*k,t,false,GOLD,r*.25);
      }
      return;
    }
    if(q<.67) {
      const v=y-h*(1-q/.67), u=x+(y-v)*.23, len=h*.29;
      laser(c,u+len*.23,v-len,u,v,GOLD,r*.44,k);
      laser(c,u+len*.08,v-len*.35,u,v,ICE,r*.72,k);
      add(c,k);
      line(c,u,v,u-r*1.35,v-r*4.76,AMBER,r*.28);
      line(c,u,v,u+r*3.06,v-r*4,AMBER,r*.28);
      c.restore();
      flare(c,u,v,r*3.67,HOT,k);
    } else blast(c,x,y,r*4.4,impact,t,k);
  }
  function missile(c,x,y,a,len,q,t,k,col=HOT,bend=1) {
    const end=clamp(q);
    local(c,x,y,a);
    let X=0,Y=0;
    for(let i=0;i<=10;i++) {
      const u=end*(i/10), x1=u*len, y1=sin(u*11+t*7)*sin(u*PI)*bend*min(3.65,len*.11);
      if(i) {
        blit(c,smoke,x1,y1,t+u,(13-i)*.27,(13-i)*.21,k*i*.066);
        add(c,k*i*.077); line(c,X,Y,x1,y1,col,.47); c.restore();
      }
      X=x1; Y=y1;
    }
    flare(c,X,Y,3.4,col,k);
    add(c,k); line(c,X-.87,Y,X+1.74,Y,WHITE,.81); c.restore();
    c.restore();
  }

  const dome = part(2,2,() => {
    disc(0,0,.99,rad(0,0,.99,'#006fff03','#08c8ff09','#009dff14','#10cbff29','#6afaff9a'));
    g.save(); g.clip();
    for(let i=-6;i<=6;i++) for(let j=-6;j<=6;j++) {
      const x=i*.19, y=(j+(i%2)*.5)*.2194;
      hexPath(g,x,y,.122); finish(null,'#71daff48',.008);
    }
    g.restore();
    ring(g,0,0,.983,CYAN,.022);
    ring(g,0,0,.959,ICE,.006);
  },224);
  function shield(c,r,t,k) {
    if(k<=.01) return;
    add(c,k);
    const base=alpha(c);
    blit(c,dome,0,0,0,r);
    for(let j=0;j<6;j++) {
      const a=j*PI/3+t*.96;
      ring(c,0,0,r*.98,ICE,.41,a,a+.49);
      const x=cos(j*2.12)*r*.77, y=sin(j*2.12)*r*.77;
      c.globalAlpha=.13*base*pulse(t*4+j);
      hexPath(c,x,y,r*.117); c.fillStyle=CYAN; c.fill();
      c.globalAlpha=base;
    }
    const u=frac(t*.73);
    c.globalAlpha=base*(1-u)*.66;
    ring(c,0,0,(.49+.47*u)*r,ICE,.42,t,t+2.7);
    c.restore();
    glow(c,r*cos(t*.96),r*sin(t*.96),6,CYAN,k);
  }
  function slash(c,x,y,a,r,t,k) {
    local(c,x,y,a);
    for(let j=0;j<7;j++) {
      const b=1.24-j*.19;
      add(c,k*(1-j/7));
      ring(c,0,0,r-j*.94,j?BLUE:CYAN,j?1.89:1.42,-1.06,b);
      if(!j) {
        ring(c,0,0,r+.42,WHITE,.65,-.79,b);
        line(c,r*.27,r*.41,r*cos(b),r*sin(b),CYAN,1.12);
      }
      c.restore();
    }
    flare(c,r*cos(1.24),r*sin(1.24),6.5,CYAN,k);
    sparks(c,r,0,r*.49,t,CYAN,12,k);
    c.restore();
  }

  function nanites(c,x,y,X,Y,t,k) {
    const dx=X-x, dy=Y-y, d=hypot(dx,dy);
    if(d<.1) return;
    local(c,x,y,atan2(dy,dx));
    const n=clamp(Math.ceil(d*.36),12,32);
    add(c,k);
    for(let j=0;j<2;j++) {
      const col=j?GOLD:MINT;
      c.beginPath(); c.moveTo(0,0);
      for(let i=1;i<=n;i++) {
        const q=i/n;
        c.lineTo(q*d,sin(q*15-t*6+PI*j)*sin(q*PI)*4);
      }
      c.strokeStyle=col; c.lineWidth=.25; c.stroke();
      for(let i=0;i<10;i++) {
        const q=frac(i*.1+t*.58+j*.035);
        dot(c,q*d,sin(q*15-t*6+PI*j)*sin(q*PI)*4,.35+.29*pulse(q*13),col);
      }
    }
    c.restore(); c.restore();
    glow(c,X,Y,7,GREEN,k);
  }
  const formation = Array.from({length:60},() => ({x:0,y:0,ang:0,kind:'',fire:0}));
  function orbit(f,count,air) {
    const {t,hot,fire,preview}=f;
    for(let i=0;i<count;i++) {
      const d=formation[i], j=i%3, dir=j===1?-1:1;
      const a=i*2.39996+dir*t*(air?1.51:.61+.29*j+.63*hot+.52*fire);
      const r=air ? 36.4+5.7*sin(i+t*3) :
        26.9+j*(preview?2.17:5.68)+(2+4*fire)*sin(i*1.7+t*2.21);
      d.x=cos(a)*r; d.y=sin(a)*r*(air?.78:.94)+1.72*sin(t*3.31+i);
      d.ang=a+dir*PI/2; d.kind=!air && hot && i%4===0 ? 'arc' : '';
      d.fire=air?beat(t*3+i*.31,.38):0;
    }
    swarm(f,formation,count,air,true);
  }
  function liveDrone(d) {
    return d && d.active!==false && !d.dead && finite(d.x) && finite(d.y);
  }
  function swarm(f,drones,count,air,automatic) {
    const {c,t,m,hot}=f;
    if(!air && m>=2 && count>=2 && f.autoWeb) {
      let links=0;
      for(let i=0;i<count-1 && links<16;i++) {
        const d=drones[i];
        if(!liveDrone(d)) continue;
        let best=hot?52*52:38*38, near=null;
        for(let j=i+1;j<count;j++) {
          const b=drones[j];
          if(!liveDrone(b)) continue;
          const dx=num(b.x)-num(d.x), dy=num(b.y)-num(d.y), dist=dx*dx+dy*dy;
          if(dist>0 && dist<best) { best=dist; near=b; }
        }
        if(near) {
          bolt(c,num(d.x),num(d.y),num(near.x),num(near.y),t+i,i%2?CYAN:MINT,
            .26+.13*hot,.32+.29*pulse(t*19+i)+hot*.3);
          links++;
        }
      }
    }
    for(let i=0;i<count;i++) {
      const d=drones[i];
      if(!liveDrone(d)) continue;
      const x=num(d.x), y=num(d.y), a=num(d.ang,num(d.a,atan2(num(d.vy),num(d.vx))));
      const kamikaze=d.kamikaze || d.kind==='arc', col=kamikaze?PINK:CYAN;
      const scale=automatic && f.preview ? air?.78:.75 : 1;
      const k=unit(d.alpha,1), len=air?7.3:kamikaze?5.36:3.84;
      local(c,x,y,a,scale);
      c.globalAlpha=alpha(c)*k;
      if(air) exhaust(c,-3.21,0,PI,len+sin(t*38+i),2.56,.93);
      else {
        add(c,.64);
        line(c,-1.19,0,-len,0,col,.51);
        line(c,-1,0,-len*.77,0,ICE,.19);
        c.restore();
      }
      blit(c,air?interceptor:kamikaze?arcDrone:striker);
      const shoot=max(d.firing?1:0,unit(d.fire),unit(d.flash,num(d.fl)));
      if(shoot>0 && !(finite(d.targetX) && finite(d.targetY))) laser(c,3,0,10+5*shoot,0,GOLD,.33,shoot);
      c.restore();
      if(shoot>0 && finite(d.targetX) && finite(d.targetY))
        laser(c,x,y,num(d.targetX),num(d.targetY),col,.34,shoot);
    }
  }

  // Orbital fire control. The reticle stays on the surface. A passing point of
  // specular light and a diffuse track are the only signs of the bus overhead.
  function reticle(c,x,y,r,m,t,k) {
    local(c,x,y,0,r/22);
    add(c,k);
    const base=alpha(c);
    for(let j=0;j<m;j++) {
      const a=t*(j===1?-.69:.44)+j*.84, d=21.7-j*4.1;
      local(c,0,0,a);
      ring(c,0,0,d,VIOLET,.34);
      for(let i=0;i<4;i++) {
        const b=i*PI/2;
        ring(c,0,0,d+.57,i%2?GOLD:VIOLET,.76,b+.09,b+.94);
        ring(c,0,0,d-.61,ICE,.24,b+.57,b+1.38);
      }
      c.restore();
    }
    for(let i=0;i<48;i++) {
      const a=i*TAU/48-t*.18, d=22.52+(i%4?.93:2.34);
      line(c,cos(a)*22.43,sin(a)*22.43,cos(a)*d,sin(a)*d,i%4?VIOLET:GOLD,i%4?.28:.53);
    }
    for(let i=0;i<4;i++) {
      local(c,0,0,i*PI/2);
      const u=18.63+1.1*sin(t*3);
      line(c,u,-3.54,u,3.54,WHITE,.57);
      line(c,u,-3.54,u-2.57,-3.54,GOLD,.64); line(c,u,3.54,u-2.57,3.54,GOLD,.64);
      line(c,3.24,0,15.74,0,VIOLET,.43); line(c,21,0,28,0,GOLD,.48);
      if(m>=2) {
        line(c,6,1.55,11,1.55,CYAN,.27);
        line(c,6,-1.55,11,-1.55,CYAN,.27);
      }
      if(m===3) {
        for(let j=0;j<3;j++) {
          line(c,3.18+j*2.74,3.31,3.18+j*2.74,9.72,GOLD,.18);
          line(c,3.31,3.18+j*2.74,9.72,3.18+j*2.74,VIOLET,.27);
        }
        flare(c,10,10,3.2,VIOLET,.6);
      }
      c.restore();
    }
    c.globalAlpha=base*.74;
    const v=sin(t*2.2)*10;
    line(c,-13,v,13,v,ICE,.26);
    if(m>1) line(c,-v,-13,-v,13,CYAN,.31);
    ring(c,0,0,3.22+.68*sin(4*t),GOLD,.45);
    dot(c,0,0,.92,WHITE);
    c.restore();
    glow(c,0,0,9,VIOLET,.64*k);
    c.restore();
  }
  function flyover(c,x,y,t) {
    const q=frac(t*.083+.33), k=sin(q*PI)**3, u=x+(q-.5)*242, v=y-64+q*24;
    blit(c,crater,u+14,v+26,.13,16,4,.16*k);
    flare(c,u,v,8.46,VIOLET,k,.21);
    flare(c,u,v,3.54,GOLD,k,1.78);
    add(c,.35*k); line(c,u-28,v-2.8,u,v,VIOLET,.28); c.restore();
  }

  // ── World-space events. Arrays are owned by the simulation and never mutated.
  const groups=['fx','beams','rods','stompRings','empRings','bombs','missiles','arcs','chains','slashes','nanites','pdBeams'];
  const defaults=['','beam','rod','stomp','emp','thermobaric','missile','lightning','chain','slash','nanite','pd'];
  function eventType(e,fallback) {
    const type=e.kind || e.type || e.k;
    return typeof type==='string' ? type : fallback;
  }
  function age(e,fallback) {
    if(finite(e.progress)) return unit(e.progress);
    if(finite(e.t) && num(e.maxT)>0) return unit(e.t/e.maxT);
    if(finite(e.life) && num(e.maxLife)>0) return unit(1-e.life/e.maxLife);
    return unit(e.t,fallback);
  }
  function targetCoord(sw,key,preferred,aim,base) {
    const ret=Array.isArray(sw.reticle)?sw.reticle[0]:sw.reticle;
    return num(ret?.[key],num(sw[preferred],num(sw[aim],base)));
  }
  function hasKind(arr,kind,other) {
    for(let j=0;j<arr.length;j++) if(arr[j]) {
      const type=eventType(arr[j],'');
      if(type===kind || type===other) return true;
    }
    return false;
  }
  function effect(f,e,fallback,ground) {
    const {c,t,i}=f, kind=eventType(e,fallback);
    if(e.active===false) return;
    const q=age(e,.36), k=unit(e.alpha,finite(e.life)&&num(e.maxLife)>0?1-q:1);
    if(k<.002) return;
    const orbital=i===3, atTarget=orbital || kind==='rod' || kind==='nova' || kind==='ion';
    const paired=finite(e.x0) && finite(e.y0);
    const x=paired?num(e.x0):num(e.x,num(e.x1,atTarget?f.tx:f.x));
    const y=paired?num(e.y0):num(e.y,num(e.y1,atTarget?f.ty:f.y));
    const a=num(e.ang,num(e.a,f.hull+f.aim)), len=max(.01,num(e.len,36));
    const X=paired?num(e.x1,x):num(e.x2,num(e.targetX,x+len*cos(a)));
    const Y=paired?num(e.y1,y):num(e.y2,num(e.targetY,y+len*sin(a)));
    const col=typeof e.col==='string' && e.col.length<=48 ? e.col : null;
    const r=max(.01,num(e.r,num(e.maxR,24)*q)), w=clamp(num(e.w,.62),.04,120);
    switch(kind) {
      case 'emp': case 'ring': case 'shockwave': case 'stomp': {
        if(!ground) return;
        const emp=kind==='emp' || (orbital && kind==='stomp');
        wave(c,x,y,r,k,t,emp,col || (emp?CYAN:GOLD),w);
        return;
      }
      case 'crater':
        if(ground) slag(c,x,y,r,k);
        return;
      case 'drop':
        if(ground) { slag(c,x,y,r*.83,k); wave(c,x,y,r*1.68,k,t); }
        else sparks(c,x,y,r,t,HOT,15,k);
        return;
      case 'thermobaric': case 'explosion': case 'blast': {
        const size=max(.1,num(e.maxR,num(e.r,14)));
        if(ground) slag(c,x,y,size*.87,k);
        else blast(c,x,y,size,q,t,k);
        return;
      }
      case 'rod':
        rod(c,num(e.x2,num(e.targetX,x)),num(e.y2,num(e.targetY,y)),
          max(.1,num(e.len,num(e.height,218))),q,max(.1,num(e.w,3)),t,k,ground);
        return;
      case 'ion': case 'nova': case 'beam': {
        if(kind!=='beam' || orbital || e.nova || e.ion) {
          const u=num(e.x2,num(e.targetX,x)), v=num(e.y2,num(e.targetY,y));
          const h=max(.1,num(e.len,num(e.height,264))), novaMode=kind==='nova' || e.nova;
          const width=max(.1,num(e.w,novaMode?5.2:3.84));
          if(ground) slag(c,u,v,width*4.05,k);
          else if(novaMode) nova(c,u,v,h,width,t,k);
          else plasma(c,finite(e.x2)?x:u+h*.16,finite(e.y2)?y:v-h,u,v,width,t,k,true);
        } else if(i===0) {
          const S=paired?x:num(e.x,num(e.x1,f.mx)), T=paired?y:num(e.y,num(e.y1,f.my));
          const d=max(.1,num(e.len,f.len||340)), width=max(.1,num(e.w,4.37));
          const u=paired?X:num(e.x2,num(e.targetX,S+d*cos(a)));
          const v=paired?Y:num(e.y2,num(e.targetY,T+d*sin(a)));
          if(ground) trench(c,S,T,u,v,width,k);
          else plasma(c,S,T,u,v,width,t,k);
        } else if(!ground) laser(c,x,y,X,Y,col||f.col,w*1.41,k);
        return;
      }
    }
    if(ground) return;
    switch(kind) {
      case 'pd': case 'laser': case 'tracer': case 'shell':
        laser(c,x,y,X,Y,col || (kind==='pd'||kind==='laser'?CYAN:GOLD),w,k);
        if(kind==='shell') flare(c,X,Y,3.76,AMBER,k);
        break;
      case 'rocket': case 'missile':
        if(finite(e.x2) || finite(e.targetX)) missile(c,x,y,atan2(Y-y,X-x),hypot(X-x,Y-y),q,t,k,col||HOT);
        else missile(c,x-len*cos(a),y-len*sin(a),a,len,1,t,k,col||HOT);
        break;
      case 'flame': exhaust(c,x,y,a,len,max(.1,num(e.w,len*.38)),k,true); break;
      case 'muzzle': muzzle(c,x,y,a,max(.1,num(e.r,6)),k,t,col||AMBER); break;
      case 'slash': slash(c,x,y,a+(q-.5)*1.86,max(.1,num(e.r,26)),t,k); break;
      case 'chain': case 'bolt': case 'lightning': {
        const points=list(e.pts);
        if(points.length<2) bolt(c,x,y,X,Y,t,col||CYAN,w,k);
        else for(let j=1;j<points.length;j++) {
          const p=points[j-1], b=points[j];
          if(p && b) bolt(c,num(p.x),num(p.y),num(b.x),num(b.y),t+j,col||CYAN,w,k);
        }
        break;
      }
      case 'nanite':
        nanites(c,finite(e.x2)?x:f.cx,finite(e.y2)?y:f.cy,
          tgt(e.x2,e.targetX,e.x),tgt(e.y2,e.targetY,e.y),t,k);
        break;
      case 'smoke': blit(c,smoke,x,y,a+t*.12,r,r,k*.82); break;
    }
  }
  function tgt(end,target,point) { return num(end,num(target,num(point))); }
  function events(f,sw,ground) {
    for(let j=0;j<groups.length;j++) {
      if(ground && j>5) break;
      const arr=list(sw[groups[j]]);
      for(let n=0;n<arr.length;n++) {
        const e=arr[n];
        if(e) effect(f,e,defaults[j],ground);
      }
    }
    if(sw.ionBeam) effect(f,sw.ionBeam,'ion',ground);
    if(f.i===0 && sw.sweepBeam) {
      const b=sw.sweepBeam, x=num(b.x0,f.mx), y=num(b.y0,f.my), X=num(b.x1,x), Y=num(b.y1,y);
      if(ground) trench(f.c,x,y,X,Y,5.2);
      else plasma(f.c,x,y,X,Y,5.2,f.t);
    }
    if(f.i===3 && f.hot && !f.hasNova && (f.m===3 || !f.hasIon)) {
      const {c,tx:x,ty:y,t}=f;
      if(ground) slag(c,x,y,19);
      else if(f.m===3) nova(c,x,y,251,5.14,t);
      else plasma(c,x+27+13*sin(2*t),y-261,x,y,3.93,t,1,true);
    }
  }

  function siege(f,ground) {
    if(f.i!==0 || !f.hot || !f.autoBeam) return;
    const {c,aim,t}=f, x=7+(18.44-f.kick)*cos(aim),
      y=.28*sin(2*t)+.18*cos(2*f.walk)+(18.44-f.kick)*sin(aim);
    const len=f.len||340, X=x+cos(aim)*len, Y=y+sin(aim)*len;
    const w=f.preview?2.3:4.07, k=f.preview?f.fire:1;
    if(ground) trench(c,x,y,X,Y,w,k);
    else plasma(c,x,y,X,Y,w,t,k);
  }
  function armorFX(f) {
    const {c,i,m,hot,t}=f;
    if(f.hp<.58) {
      const q=frac(t*.96);
      blit(c,smoke,-6-q*8,-6*q,t,3+q*8,4+q*7,(.58-f.hp)*(1-q));
      if(f.hp<.27) sparks(c,-4,0,8,t,HOT);
    }
    if(f.flash) flare(c,0,0,21,WHITE,f.flash*.56);
    if(f.charge>.02 && !hot) glow(c,0,0,9.76,f.col,f.charge*.56);
    if(i===0) siege(f,false);
    if(i===1 && hot && f.autoBomb) {
      for(let j=0;j<3;j++) {
        const q=frac(t*.94+j/3);
        blast(c,-15+17*j,13+q*15,9.9,q,t+j,f.preview?f.fire:1);
      }
    }
    if(i===4) {
      if(f.shield>.01) shield(c,25.8,t,f.shield);
      if(f.autoSlash && (f.slash>0 || hot)) {
        const a=f.slash ? f.blade : f.aim+sin(t*4.69)*1.18;
        slash(c,0,0,a,25.3,t,hot?(f.preview?f.fire:1):clamp(f.slash*6));
      }
    }
    if(!f.drones.length) {
      if(i===5) {
        const count=f.preview?(f.fire>0?4+8*m:6+m*2):m===1?8:m===2?21:hot?60:30;
        orbit(f,count,false);
      } else if(i===1 && (hot || f.fire>0)) orbit(f,hot?5:3,true);
    } else if(!f.world && (i===1 || i===5)) {
      swarm(f,f.drones,min(60,f.drones.length),i===1,false);
    }
  }
  function drawChassis(c,id,mk,p,isNight) {
    const i=ids.indexOf(id);
    if(!c || i<0) return;
    // World and hangar passes already resolved relative angles and effect ownership.
    const f=p===frame?frame:pose(c,i,mark(mk),p,isNight);
    c.save();
    if(!f.world) siege(f,true);
    painters[i](f);
    armorFX(f);
    c.restore();
  }

  const height=[7,19,3,0,8,10], shadowScale=[1,1.15,1,1,1.04,1.02];
  function position(f,sw) {
    const {i,hull:a,t,enter}=f;
    f.x=num(sw.x); f.y=num(sw.y);
    f.tx=targetCoord(sw,'x','targetX','aimX',num(sw.novaBeams?.tx,f.x));
    f.ty=targetCoord(sw,'y','targetY','aimY',num(sw.novaBeams?.ty,f.y));
    const q=1-enter, d=i===1?146*q*q:i===2?64*q*q:0;
    const drop=i===0?83*q*q:i===4?123*q*q:i===1?20*q:0;
    const leap=i===4 && sw.leaping?sin(f.leapK*PI)*18:0;
    f.lift=max(f.z,leap,drop);
    f.gx=f.x-cos(a)*d; f.gy=f.y-sin(a)*d;
    f.cx=f.gx; f.cy=f.gy-f.lift;
    f.scale=i===5?.12+.88*enter:i===1?1+.24*q:1+.1*q;
    f.rotation=a+(i===5?q*q*PI*1.69:0);
    const angle=f.rotation+f.aim, bob=.28*sin(2*t)+.18*cos(2*f.walk);
    f.mx=f.cx+f.scale*(7*cos(a)-bob*sin(a)+(18.44-f.kick)*cos(angle));
    f.my=f.cy+f.scale*(7*sin(a)+bob*cos(a)+(18.44-f.kick)*sin(angle));
  }
  function shadowPass(f,x,y,a,sx,sy,k) {
    if(k<.004) return;
    const {c,i}=f;
    local(c,x,y,a,sx,sy);
    c.globalCompositeOperation='source-over';
    c.globalAlpha=alpha(c)*k;
    f.shadow=true;
    try { painters[i](f); } finally { f.shadow=false; c.restore(); }
  }
  function arrival(f) {
    const {c,i,enter,x,y,t,leapK}=f;
    if(i===4 && leapK>.81) {
      const q=(leapK-.81)/.19;
      slag(c,x,y,23,q);
      wave(c,x,y,21+q*23,1-q*.81,t,false,CYAN,1.14);
    }
    if(enter>=1) return;
    if(i===5) {
      add(c,1-enter*.64);
      for(let j=0;j<3;j++) {
        hexPath(c,x,y,12+j*7+enter*12,t+j*.45);
        c.strokeStyle=j===1?MINT:GREEN; c.lineWidth=.39+j*.33; c.stroke();
      }
      c.restore();
      flare(c,x,y,31,GREEN,1-enter);
      return;
    }
    const q=clamp((enter-.46)/.54);
    if(i!==1) {
      slag(c,x,y,14+12*q,.93*enter);
      wave(c,x,y,13+33*q,(1-q)*enter*1.81,t,false,i===4?HOT:GOLD,1.37);
    }
    if(i===2) {
      for(let s=-1;s<=1;s+=2)
        blit(c,dust,f.gx-21*cos(f.hull)-14*s*sin(f.hull),f.gy-21*sin(f.hull)+14*s*cos(f.hull),t,19,10,1-enter);
    } else if(i===4 || i===0) {
      for(let s=-1;s<=1;s+=2)
        exhaust(c,f.cx+11*s,f.cy,-PI/2,15+37*(1-enter),9,1-q,i===4);
      glow(c,f.cx,f.cy,32,i===4?HOT:AMBER,1-enter);
      sparks(c,f.cx,f.cy,24,t,HOT,18,1-q);
    } else {
      for(let s=-1;s<=1;s+=2)
        exhaust(c,f.cx-20*s*sin(f.hull),f.cy+20*s*cos(f.hull),f.hull+PI,56,7,1-enter);
    }
  }
  function worldReticle(f,sw) {
    const {c,t,m,tx,ty}=f, many=list(sw.reticle);
    flyover(c,tx,ty,t);
    if(!many.length) {
      reticle(c,tx,ty,clamp(num(sw.reticle?.r,21+2*m),1,250),m,t,unit(sw.reticle?.alpha,1));
    } else for(let j=0;j<many.length;j++) {
      const r=many[j];
      if(r) reticle(c,num(r.x,tx),num(r.y,ty),clamp(num(r.r,21+2*m),1,250),m,t,unit(r.alpha,1));
    }
  }
  function drawWorldFX(c,sw,isNight) {
    if(!c || !sw || !sw.id) return;
    const i=ids.indexOf(sw.id);
    if(i<0) return;
    const f=pose(c,i,worldMark(sw),sw,isNight,true);
    position(f,sw);
    const beams=list(sw.beams), fx=list(sw.fx);
    f.hasIon=!!sw.ionBeam || beams.length>0 || hasKind(fx,'beam','ion');
    f.hasNova=hasKind(beams,'nova') || hasKind(fx,'nova');
    f.autoBeam=!sw.sweepBeam && !beams.length && !hasKind(fx,'beam');
    f.autoBomb=!list(sw.bombs).length && !hasKind(fx,'thermobaric');
    f.autoSlash=!list(sw.slashes).length && !hasKind(fx,'slash');
    f.autoWeb=!list(sw.chains).length && !list(sw.arcs).length && !hasKind(fx,'chain','lightning');
    c.save();
    events(f,sw,true);
    if(i===3) worldReticle(f,sw);
    else {
      arrival(f);
      if(i===0 && f.hot && f.autoBeam) {
        local(c,f.cx,f.cy,f.rotation,f.scale); siege(f,true); c.restore();
      }
      const d=height[i]+f.lift, scale=shadowScale[i]*f.scale/(1+min(d,170)*.0031);
      shadowPass(f,f.gx+d*.49,f.gy+d*.66,f.rotation,scale,scale,
        (.46-.13*f.night)*(.34+.66*f.enter)/(1+.012*f.lift));
      if(i===4 && f.shield>.01) {
        glow(c,f.gx,f.gy,32,BLUE,f.shield*.39,24);
        add(c,f.shield*.48); ring(c,f.gx,f.gy,26.9,CYAN,.48); c.restore();
      }
      local(c,f.cx,f.cy,f.rotation,f.scale);
      if(i===5) c.globalAlpha=alpha(c)*f.enter;
      drawChassis(c,sw.id,f.m,f,isNight);
      c.restore();
    }
    if(f.drones.length) {
      swarm(f,f.drones,min(60,f.drones.length),i===1,false);
      // The campaign's overlay checks this flag before drawing fallback drones.
      if(sw.layer && sw.stats && !sw._modelsDrewDrones && Object.isExtensible(sw))
        sw._modelsDrewDrones=true;
    }
    if(i===5 && f.m>=2 && !list(sw.nanites).length && !hasKind(fx,'nanite'))
      nanites(c,f.cx,f.cy,0,0,f.t,.51+.38*f.hot);
    events(f,sw,false);
    c.restore();
  }

  // ── PBR submission. The engine consumes each record synchronously. Neither
  // pose normalization nor light selection constructs arrays or closures here.
  const lightFrame = {}, lightPool = Array.from({length:6},() => ({
    x:0, y:0, r:0, col:'#ffffff', intensity:0, height:24
  }));
  let lightCount=0;
  function emit(send,x,y,r,col,intensity,h=24) {
    if(lightCount>=6 || !finite(x) || !finite(y) || !finite(r) || r<=0 ||
       !finite(intensity) || intensity<=0 || !finite(h)) return;
    const o=lightPool[lightCount++];
    o.x=x; o.y=y; o.r=r; o.col=col; o.intensity=intensity; o.height=h;
    send(o);
  }
  function beamLights(send,x,y,X,Y,col) {
    emit(send,(x+X)*.5,(y+Y)*.5,71,col,1.36,21);
    emit(send,X,Y,59,col,2.31,13);
  }
  function eventLight(send,f,e,fallback) {
    if(!e || e.active===false || unit(e.alpha,1)<=0) return;
    const kind=eventType(e,fallback), orbital=f.i===3;
    const x=num(e.x,num(e.x1,orbital?f.tx:f.i===0?f.mx:f.cx));
    const y=num(e.y,num(e.y1,orbital?f.ty:f.i===0?f.my:f.cy));
    const X=num(e.x2,num(e.targetX,x)), Y=num(e.y2,num(e.targetY,y));
    if(kind==='nova' || e.nova) {
      emit(send,X,Y,112,GOLD,2.82,28);
      emit(send,X,Y,72,VIOLET,2.46,12);
    } else if(kind==='ion' || e.ion || (orbital && kind==='beam')) {
      emit(send,X,Y,73,VIOLET,2.24,16);
      emit(send,X,Y-23,51,CYAN,1.41,32);
    } else if(kind==='rod') {
      emit(send,X,Y,51,GOLD,1.97,12);
    } else if(kind==='beam') {
      const a=num(e.ang,num(e.a,f.hull+f.aim)), d=max(0,num(e.len,f.len||340));
      beamLights(send,x,y,num(e.x2,num(e.targetX,x+d*cos(a))),num(e.y2,num(e.targetY,y+d*sin(a))),f.col);
    } else if(kind==='blast' || kind==='explosion' || kind==='thermobaric' || kind==='muzzle') {
      emit(send,x,y,46,HOT,1.82,14);
    } else if(kind==='chain' || kind==='bolt' || kind==='lightning' || kind==='emp') {
      emit(send,(x+X)*.5,(y+Y)*.5,44,CYAN,1.16,17);
    }
  }
  function submitLights(sw,addLight) {
    if(!sw) return;
    const send=typeof addLight==='function'?addLight:V.api?.addChaosLight;
    const i=ids.indexOf(sw.id);
    if(i<0 || typeof send!=='function') return;
    lightCount=0;
    const f=pose(null,i,worldMark(sw),sw,false,true,lightFrame);
    position(f,sw);
    const orbital=i===3, x=orbital?f.tx:f.cx, y=orbital?f.ty:f.cy;
    const a=f.hull+f.aim, hit=max(f.flash,f.kick,f.aux);
    emit(send,x,y,29+6*f.m+12*f.charge,f.col,.41+.15*f.m+.68*f.charge+.12*pulse(4*f.t),18+min(44,f.z));
    const beams=list(sw.beams), fx=list(sw.fx);
    if(i===0 && sw.sweepBeam) {
      const b=sw.sweepBeam;
      beamLights(send,num(b.x0,f.mx),num(b.y0,f.my),num(b.x1,x),num(b.y1,y),AMBER);
    } else if(i===0 && f.hot && !beams.length && !hasKind(fx,'beam')) {
      const d=f.scale*(f.len||340);
      beamLights(send,f.mx,f.my,f.mx+cos(a)*d,f.my+sin(a)*d,AMBER);
    }
    if(orbital && f.hot && f.m===3 && !hasKind(beams,'nova') && !hasKind(fx,'nova')) {
      emit(send,x,y,112,GOLD,2.82,28); emit(send,x,y,72,VIOLET,2.46,12);
    } else if(orbital && f.hot && !sw.ionBeam && !beams.length) emit(send,x,y,76,CYAN,2.2,19);
    if(i===4 && f.shield>.01) emit(send,x,y,61,CYAN,1.3*f.shield,21);
    if(hit>.01 && !orbital) {
      const reach=i===2?28:19;
      emit(send,i===0?f.mx:x+reach*cos(a),i===0?f.my:y+reach*sin(a),37,i===4?CYAN:GOLD,hit*2.11,14);
    }
    if(i===5 || (i===1 && f.drones.length)) {
      const n=min(60,f.drones.length);
      let dx=0, dy=0, count=0;
      for(let j=0;j<n;j++) {
        const d=f.drones[j];
        if(liveDrone(d)) { dx+=num(d.x); dy+=num(d.y); count++; }
      }
      emit(send,count?dx/count:x,count?dy/count:y,69,f.m>=2?CYAN:GREEN,.74+f.hot*.94,22);
    }
    if(sw.ionBeam) eventLight(send,f,sw.ionBeam,'ion');
    for(let j=0;j<groups.length && lightCount<6;j++) {
      const arr=list(sw[groups[j]]);
      for(let n=0;n<arr.length && lightCount<6;n++) eventLight(send,f,arr[n],defaults[j]);
    }
  }

  // ── Skunkworks. The chamber stretches to the viewport. The plinth and model
  // use independent uniform units so neither is distorted on a narrow phone.
  const chamber=part(160,100,() => {
    g.translate(0,50);
    box(-80,-100,160,100,grad(0,-100,0,0,'#0a111b','#26394e','#0b1624','#263b50'));
    // Recessed blast shutter, steel ribs and inset lamps.
    panel(-62,-99,124,51,'#142331',5.8,.72,300);
    for(let i=0;i<11;i++) {
      const y=-97+i*3.66;
      box(-53,y,106,3.34,grad(0,y,0,y+3.34,'#26374a','#152232','#111c28'));
      line(g,-53,y,53,y,'#415266',.13);
      rivets(-51,y+.64,51,y+.64,15,.14);
    }
    for(let s=-1;s<=1;s+=2) {
      local(g,0,0,0,s,1);
      for(let j=0;j<3;j++) {
        const x=j*12+37;
        bevel([x-7,-100,x+4,-100,x+16,-85,x+16,-47,x+6,-47,x+6,-83,x-7,-96],'#1d2c3c',.48,64);
        wire([x-1,-99,x+12,-84,x+12,-55],INK,1.79);
        wire([x+7,-89,x+12,-84,x+12,-73],'#51647a',.38);
        for(let l=0;l<4;l++) {
          const y=-82+l*6.57;
          panel(x+6.53,y,8.41,5.7,'#1c2936',.78,.23,8);
          rivets(x+7.81,y+1.03,x+13.82,y+1.03,3,.28);
          if(l%2===j%2) {
            box(x+8,y+2.24,5.32,.91,'#90dfff');
            disc(x+10.51,y+2.74,7,rad(x+10.51,y+2.74,7,'#72cfff70','#447ce100'));
          }
        }
      }
      for(let j=0;j<2;j++) {
        panel(3.7+j*18,-99,16.33,3.85,BLACK,.72,.31);
        vent(4.51+j*18,-98.74,14.6,2.94,14,IRON);
      }
      panel(42,-62,39,9.44,'#1a2939',1.17,.28);
      hazard(54,-60,9,1.65,6);
      rivets(44,-56.34,76,-56.34,10,.23);
      g.restore();
    }
    box(-80,-57,160,57,grad(0,-57,0,0,'#0b1421','#1d3044','#233446','#101e2d'));
    // Perspective coordinate grid with expansion joints and recessed rail lights.
    for(let j=-14;j<=14;j++) {
      line(g,j*4,-57,j*13,0,j%3?'#7393a638':'#030a1296',j%3?.14:.42);
      if(j%3===0) line(g,j*4+.5,-57,j*13+.5,0,'#9db4c438',.16);
    }
    for(let j=0;j<=10;j++) {
      const y=-57+57*(j/10)**1.67;
      line(g,-80,y,80,y,'#030e19a6',.34);
      line(g,-80,y+.34,80,y+.34,'#84b7d945',.16);
    }
    for(let y=-52,j=0;y<0;y+=4.03,j++) for(let x=-79;x<80;x+=9.31) {
      local(g,x+(j%2)*4.65,y,0,1,.75);
      hexPath(g,0,0,3.05); finish(null,'#63caff24',.13); g.restore();
    }
    for(let s=-1;s<=1;s+=2) {
      local(g,0,0,0,s,1);
      poly([39,-57,46,-57,79,0,66,0],grad(42,-32,77,-49,'#0e1928','#304154','#0d1721'),INK,.69);
      for(let l=0;l<9;l++) {
        const d=l/9, x=42.1+d*29.4, y=-55.63+d*57;
        line(g,x-2.43,y,x+2.43,y,'#0a1321',1.38);
        line(g,x-1.82,y,x+1.82,y,l%3?'#5584a0':'#ffd088',.62);
        if(l%3===0) disc(x,y,7,rad(x,y,7,'#ffaf594a','#fc9c1900'));
      }
      g.restore();
    }
    for(let i=0;i<3400;i++)
      box(-80+rnd()*160,-100+rnd()*100,rnd()*1.48,.08,rnd()>.5?'#bbdef019':'#00000024');
    box(-80,-100,160,100,rad(0,-51,92,'#40628a12','#0a13211c','#0309127d','#01040bec'));
  },7.5,1200);
  const shaft=part(2,2,() => {
    for(let j=0;j<20;j++) {
      const u=(j-9.5)/10, k=1-u*u;
      g.globalAlpha=k*.55;
      poly([u*.07,-1,(u+.1)*.07,-1,u+.1,1,u,1],
        grad(0,-1,0,1,'#ddf9ffab','#8acbff67','#6eaeff26','#77abef00'));
    }
  },176);
  const platform=variants(m => part(92,92,() => {
    const trim=m===1?STEEL:m===2?'#af8363':BRASS;
    disc(0,0,45.74,grad(-23,-39,23,39,'#8f9fb0',IRON,BLACK,STEEL),INK,.37);
    disc(0,0,44.7,INK);
    radial(24,j => {
      bevel([39.47,-4.81,43.81,-5.64,44.43,-4.3,44.43,4.3,43.81,5.64,39.47,4.81],
        j%3===0?IRON:'#263546',.21,21);
      rivets(43.43,-3.93,43.43,3.93,3,.23);
      if(j%3===0) {
        local(g,41.77,-3.96,PI/2); hazard(0,0,7.92,1.53); g.restore();
      } else {
        panel(40.36,-3.57,2.41,7.14,BLACK,.53,.18);
        box(41,-2.58,.99,5.16,m===1?'#dda957':m===2?'#fc9955':'#6b91bb');
      }
    });
    disc(0,0,39.76,rad(0,0,40,'#3e5364','#25394a','#1a2737','#101c29'),trim,.34);
    radial(12,i => {
      bevel([8,-1.96,32.53,-8.4,35.16,-5.77,35.16,5.77,32.53,8.4,8,1.96],
        i%2?'#253747':'#293949',.22,72);
      seam([25,-6.17,26,-4.21,26,4.21,25,6.17]);
      rivets(33.91,-4.86,33.91,4.86,5,.21);
      wire([27.39,-6.9,31.3,-7.81,34.31,-5],i%2?STEEL:trim,.31);
      if(m>1) {
        panel(29.54,-3.74,3.26,7.48,IRON,.52,.19,8);
        vent(30.09,-2.73,2.07,5.46,3);
      }
      if(m===3) wire([9.41,0,22.13,0,26.83,3.32,28.79,3.32],INK,1.12);
    });
    for(let i=0;i<120;i++) {
      const a=i*TAU/120, r=i%5?37.81:36.97;
      line(g,r*cos(a),r*sin(a),38.81*cos(a),38.81*sin(a),i%5?STEEL:CHALK,i%5?.14:.33);
    }
    ring(g,0,0,36.49,BLACK,.76); ring(g,0,0,35.94,STEEL,.19);
    ring(g,0,0,26.71,INK,.56); ring(g,0,0,26.19,IRON,.31);
    if(m>1) {
      ring(g,0,0,32.36,BLACK,.81); ring(g,0,0,32.8,trim,.23);
      radial(6,() => {
        panel(34.61,-3.24,6.72,6.48,BLACK,.97,.32,9);
        sides(() => tube(34.47,1.74,6.43,.73,STEEL));
        panel(33.46,-2.57,3.55,5.14,IRON,.39,.23);
        hazard(34.12,-1.63,2.09,3.26,2);
      });
    }
    reactor(0,0,11.43,m===1?AMBER:CYAN,trim);
  },7.8,736));

  function bay(c,w,h,u,f,turn) {
    const {t,m,col}=f, x=w*.5, y=h*.559, radius=min(w*.476,h*.568);
    blit(c,chamber,x,h*.5,0,w/160,h/100);
    glow(c,x,y,radius*1.33,col,.19+.08*m,radius);
    for(let s=-1;s<=1;s+=2) {
      const a=s*(.43+sin(t*.54+s)*.114), d=h*.41;
      const u0=w*.5+s*w*.29;
      add(c,.56);
      blit(c,shaft,u0-sin(a)*d,cos(a)*d,a,h*.239,d);
      c.restore();
      flare(c,u0,h*.035,u*.106,m===1?GOLD:col,.78);
      glow(c,u0-sin(a)*h*.59,h*.67,u*.33,ICE,.12,u*.082);
    }
    const scan=frac(t*.116);
    glow(c,x,h*(.45+.52*scan),w*.58,col,.31*sin(PI*scan),u*.012);
    const sx=radius/46, sy=min(sx*.804,h*.00833);
    glow(c,x,y+sy*10,radius*1.18,col,m===3?.61:.22,sy*51);
    blit(c,crater,x,y+sy*6,0,sx*54,sy*51,.88);
    // Project a rotating disc after applying the deck's foreshortening.
    local(c,x,y,0,sx,sy);
    for(let j=4;j>=1;j--) {
      dot(c,0,j,45.81,j===4?INK:j===2?IRON:BLACK);
      if(j===3) for(let n=0;n<10;n++) {
        const a=n*PI/10;
        ring(c,0,j,45.41,m===1?GOLD:col,.71,a+.07,a+.23);
      }
    }
    c.rotate(turn);
    blit(c,platform[m]);
    const lampColor=m===1?AMBER:col;
    add(c,.78);
    for(let j=0;j<12;j++) {
      const a=j*PI/6, x0=cos(a), y0=sin(a);
      glow(c,x0*41.6,y0*41.6,5.17,lampColor,.82);
      if(m>1) ring(c,0,0,36.42,col,m===3?1:.46,a+.12,a+.43);
      if(m===3) {
        ring(c,0,0,32.36,col,.66,a+.03,a+.47);
        ring(c,0,0,44.93,col,.64,a+.06,a+.4);
        if(j%2===0) bolt(c,x0*17,y0*17,x0*31,y0*31,t+j,col,.31,.7);
      }
    }
    c.restore(); c.restore();
    glow(c,x,y,radius*.94,col,(m===3?.47:.21)+.1*pulse(t*2.1),sy*44);
    if(m===3) for(let j=0;j<33;j++) {
      const q=frac(j*.618+t*(.17+.03*(j%5))), a=j*2.399+t*.21;
      const b=x+cos(a)*radius*.86, v=y+sin(a)*sy*36-q*u*.34;
      glow(c,b,v,u*.011,j%3?col:GOLD,sin(q*PI)*.94,u*.018);
    }
  }
  function brackets(c,w,h,u,m,col) {
    const b=.044*u, r=.059*u, weight=max(.84,u*.0032);
    for(let s=-1;s<=1;s+=2) for(let j=-1;j<=1;j+=2) {
      local(c,s===1?b:w-b,j===1?b:h-b,0,s,j);
      line(c,0,0,r,0,STEEL,weight); line(c,0,0,0,r,STEEL,weight);
      line(c,r*.28,r*.28,r*.68,r*.28,col,weight);
      if(s===1 && j===1) for(let n=0;n<3;n++) {
        const x=r*(1.42+n*.39);
        line(c,x,r*.31,x+r*.16,0,n<m?(m===3?GOLD:col):IRON,weight*2.34);
        if(n<m) glow(c,x,.16*r,r*.46,col,.58);
      }
      c.restore();
    }
  }

  const previewRadius=[26,36,32,31,23,31];
  function showcasePose(f,state,t,env) {
    const {i,m}=f;
    f.preview=true; f.t=t; f.fire=env; f.hot=m===3?env:0;
    f.charge=m===3?.24+.15*pulse(t*1.68)+.61*env:env;
    f.light=.78+.14*pulse(t*3.3)+.15*env;
    f.aim=sin(t*(env?1.61:.72))*(i===0?.27:.22);
    f.sec=sin(t*1.29)*.43;
    f.walk=i===0?t*(env?4.96:.34):i===2?t*(env?4.3:.24):i===4?.55+.14*sin(t*1.71):0;
    f.lock=f.hot; f.shield=i===4 && m>=2?env*.87:0;
    f.kick=env*(i===4?.51+.49*beat(t*13,.87):i===2?beat(t*1.21,.46):beat(t*4.3,.63));
    f.aux=env*(i===4?.51+.49*beat(t*13+.5,.87):i===2 && m>1?.71+.24*sin(t*5):beat(t*6.7+.18,.72));
    if(i===1 && m===1) f.kick=0;
    if(i===2 && m<2) f.aux=0;
    f.len=34; f.autoBomb=true;
    return num(state?.turntableAng,num(state?.inspectAngle)+(i===3?-.28:i===4?-.63:-.43)+.28*sin(t*.37)+.12*sin(t*.126));
  }
  function showcaseFire(f,turn) {
    const {c,t,m,i,aim,fire}=f;
    if(fire<=0) return;
    c.save(); c.globalAlpha=alpha(c)*fire;
    if(i===0) {
      local(c,7,0,aim);
      for(let s=-1;s<=1;s+=2) {
        const q=frac(t*5.36+s*.16), x=18+q*16;
        laser(c,x,s*2.76,x+6.14,s*(2.76+q),GOLD,.41,1-q);
      }
      c.restore();
      if(m>1) {
        local(c,1,0,f.sec);
        const q=frac(t*7.65);
        muzzle(c,4,0,0,3.17,1-q,t,AMBER);
        laser(c,6+q*20,0,12+q*20,-.41,GOLD,.32,1-q);
        c.restore();
        for(let s=-1;s<=1;s+=2) missile(c,-4.6,s*8,s*.66,35,frac(t*1.41+s*.17),t,1,AMBER);
      }
    } else if(i===1) {
      for(let s=-1;s<=1;s+=2) {
        const q=frac(t*2.4+s*.23);
        const a=s*.89+f.sec;
        muzzle(c,18.91+7*cos(a),s*8.42+7*sin(a),a,5.14,1-q,t,GOLD);
        if(m>=2) {
          laser(c,10,-5.73,34,s*(14+sin(t*11)*9),CYAN,.46,1-q);
          muzzle(c,-1.72,s*25,s*PI/2,7.31,beat(t*1.69+s*.14,.65),t,AMBER);
        }
      }
    } else if(i===2) {
      local(c,1.76,0,aim);
      for(let j=0;j<(m===1?1:2);j++) {
        const q=frac(t*1.21-j*.21), y=m===1?0:j?3.12:-3.12;
        muzzle(c,27.61-q*2,y,0,9.76,beat(q,.42),t,GOLD);
        blit(c,smoke,28+11*q,y,t+j,4+5*q,3+6*q,.66*(1-q));
        local(c,28+9*q,y,0,.4,1);
        add(c,.73*(1-q)); ring(c,0,0,2+9*q,ICE,.67); c.restore(); c.restore();
      }
      if(m===3) {
        const q=frac(t*1.81), x=25+q*23;
        bolt(c,4,0,x+10,0,t,CYAN,.61);
        laser(c,x,0,x+12,0,RED,1.32,1-q*.7); flare(c,x,0,5.36,CYAN);
      }
      c.restore();
      if(m>=2) for(let s=-1;s<=1;s+=2)
        missile(c,-16,s*2.32,PI+s*.8,27,frac(t*1.64+s*.18),t,.94,AMBER);
    } else if(i===3) {
      local(c,0,0,-turn);
      const u=sin(t*2.61)*12, y=29;
      rod(c,9,y+2,35,frac(t*.94),1.71,t,1,false);
      if(m>=2) {
        plasma(c,0,0,u,y,1.83,t,1,true);
        wave(c,u,y,3+frac(t*.81)*13,1-frac(t*.81),t,true,CYAN,.56);
      }
      if(m===3) nova(c,u,y,35,2.51,t);
      c.restore();
    } else if(i===4) {
      local(c,0,0,aim);
      for(let s=-1;s<=1;s+=2) {
        if(s===-1 && m===1) continue;
        const y=s*(12.81+2.31*f.hot), q=frac(t*9.1+s*.17);
        laser(c,18+q*11,y,23+q*13,y+q*s,s<0?AMBER:CYAN,.66,1-q*.52);
        if(m>=2) missile(c,-2,s*12.71,s*.57,26,frac(t*2.22+s*.29),t,.92,HOT);
      }
      c.restore();
    } else if(m>=2) {
      const a=t*.94;
      nanites(c,0,0,31*cos(a),31*sin(a),t,.93);
      if(m===3) for(let j=0;j<6;j++) {
        const a0=j*PI/3+t*.73;
        bolt(c,17*cos(a0),17*sin(a0),36*cos(a0+.62),36*sin(a0+.62),t+j,MINT,.39,.86);
      }
    }
    c.restore();
  }
  function drawHangarPreview(c,id,mk,previewState,w,h,t) {
    const i=ids.indexOf(id);
    w=num(w); h=num(h); t=num(t);
    if(!c || i<0 || w<=0 || h<=0) return;
    const m=mark(mk), u=min(w,h), env=clamp(min(num(previewState?.testFireT),.35)/.35);
    const f=pose(c,i,m,EMPTY,false), turn=showcasePose(f,previewState,t,env);
    c.save();
    bay(c,w,h,u,f,turn);
    const air=i===1 || i===3 || i===5, scale=min(w*.387,h*.402)/previewRadius[i]*(1-env*(i===0?.27:.16));
    const shift=env*(i===0?.134:i===2 || i===4?.083:0)*u;
    const x=w*.5-shift*cos(turn), y=h*.518-shift*sin(turn)-(i===3?.095*u*env:0);
    shadowPass(f,x+scale*.92,y+scale*(air?5.28:2.65),turn,scale*.96,scale*.96,.53);
    local(c,x,y+(air?.86*sin(t*1.69)*scale:0),turn,scale);
    if(i===2) c.translate(-f.kick*.71,0);
    drawChassis(c,id,m,f,false);
    showcaseFire(f,turn);
    c.restore();
    brackets(c,w,h,u,m,f.col);
    c.restore();
  }

  // ── HUD insignia. Broad positive and negative shapes stay legible at 28 px.
  // This stencil doubles as a small fallback on hosts without a canvas factory.
  function emblem(c,i,m) {
    const col=accent[i], steel=m===1?'#b8c5c8':m===2?'#e0edf3':'#ffda87';
    const bright=m===1?col:m===2?col:WHITE;
    function shape(points,fill=steel,stroke=INK,w=.84) {
      path(c,points); c.closePath(); c.fillStyle=fill; c.fill();
      if(stroke) { c.strokeStyle=stroke; c.lineWidth=w; c.stroke(); }
    }
    if(i===0) {
      for(let j=0;j<4;j++) {
        const x=j*4.41-8.54;
        shape([x-1,-1,x+2,-1,x+1,4,x+2,9,x-2.21,9,x-1,4],j%2?steel:STEEL);
      }
      shape([-11,-4,-8,-8,3,-8,6,-4,10,-4,11,1,5,1,3,-1,1,2,-9,2]);
      shape([6,-5,11,-5,13,0,7,0],steel);
      line(c,8,-2,12,-2,RED,1.74);
      line(c,-7,-4,2,-4,INK,3.18); line(c,-7,-4,2,-4,col,1.53);
    } else if(i===1) {
      shape([0,-13,4,-5,12,2,12,7,4,4,3,10,-3,10,-4,4,-12,7,-12,2,-4,-5]);
      for(let s=-1;s<=1;s+=2) {
        dot(c,7*s,1,3.28,INK); dot(c,7*s,1,1.77,col);
        if(m>1) dot(c,3.68*s,-4.39,1.64,INK);
      }
      shape([-1.9,-6,0,-9,1.9,-6,1.9,8,-1.9,8],INK);
      line(c,0,-5,0,7,col,1.36);
    } else if(i===2) {
      for(let s=-1;s<=1;s+=2) {
        local(c,0,0,0,s,1);
        shape([5,-7,10,-7,12,-4,12,5,10,8,5,8]);
        for(let j=-4;j<=4;j+=4) line(c,7,j,11,j,IRON,1.6);
        c.restore();
      }
      shape([-6,-6,6,-6,7,7,3,10,-3,10,-7,7],STEEL);
      shape([-6,3,-6,-3,-3,-6,3,-6,6,-3,6,3,3,5,-3,5]);
      for(let j=0;j<(m>1?2:1);j++) {
        const x=m===1?0:j?2.27:-2.27;
        line(c,x,-3,x,-13,INK,4.3); line(c,x,-3,x,-13,steel,2.52);
      }
      line(c,-3,1,3,1,RED,2.78);
    } else if(i===3) {
      local(c,0,0,-.5);
      for(let s=-1;s<=1;s+=2) {
        local(c,0,0,0,s,1);
        shape([2,-1.7,6,-1.7,6,-5,13,-5,13,5,6,5,6,1.7,2,1.7]);
        line(c,9.5,-4,9.5,4,IRON,1.34); line(c,6,0,13,0,IRON,1.24);
        c.restore();
      }
      shape([0,-11,4,-6,4,5,0,10,-4,5,-4,-6]);
      dot(c,0,0,4.25,INK); dot(c,0,0,2.94,VIOLET);
      c.restore();
    } else if(i===4) {
      for(let s=-1;s<=1;s+=2) {
        local(c,0,0,0,s,1);
        shape([3,-5,7,-8,11,-7,13,-1,11,1,11,7,7,7,6,1,2,1]);
        shape([0,0,8,-2,6,6,2,10,0,9],STEEL);
        line(c,7,-4,11,-4,col,1.62);
        c.restore();
      }
      shape([-4,-3,-4,-8,-2,-11,2,-11,4,-8,4,-3,0,0]);
      line(c,-3,-5,3,-5,INK,3.62); line(c,-3,-5,3,-5,CYAN,1.67);
      shape([0,7,-4,2,4,2],col);
    } else {
      hexPath(c,0,0,9.67,PI/6); c.strokeStyle=steel; c.lineWidth=2.46; c.stroke();
      for(let j=0;j<6;j++) {
        const a=j*PI/3+PI/6;
        dot(c,10.36*cos(a),10.36*sin(a),3.12,INK);
        dot(c,10.36*cos(a),10.36*sin(a),1.91,j%2?MINT:steel);
      }
      hexPath(c,0,0,5.89); c.fillStyle=col; c.fill();
      dot(c,0,0,3.07,INK); dot(c,0,0,1.72,MINT);
    }
    if(m===3) {
      ring(c,0,0,14.16,GOLD,1.49,PI/2+.72,TAU+PI/2-.72);
      line(c,-9.6,10.65,-4.41,10.65,GOLD,2.07);
      line(c,4.41,10.65,9.6,10.65,GOLD,2.07);
      flare(c,0,0,7.1,col,.93);
      dot(c,0,0,1.61,bright);
    } else if(m===2) {
      shape([-11,7,-.01,11,11,7,10,11,0,15,-10,11],col);
      line(c,-6,10,0,12.43,WHITE,1.16); line(c,0,12.43,6,10,WHITE,1.16);
      glow(c,0,0,8.31,col,.45);
    }
  }
  function drawIcon(c,id,mk,size) {
    const i=ids.indexOf(id), m=mark(mk);
    size=num(size);
    if(!c || i<0 || size<=0) return;
    local(c,size*.5,size*.5,0,size/32);
    dot(c,0,0,14.82,'#091422');
    glow(c,0,0,14.69,accent[i],m===1?.21:.52);
    emblem(c,i,m);
    c.restore();
  }

  V.superwModels={ids,drawChassis,drawWorldFX,drawHangarPreview,drawIcon,submitLights,clearCache};
})(window.FORT_V2 = window.FORT_V2 || {});
