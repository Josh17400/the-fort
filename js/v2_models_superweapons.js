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
  function wrap(a) {
    a %= TAU;
    return a <= -PI ? a + TAU : a > PI ? a - TAU : a;
  }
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
  function part(w, h, paint, density = 11, cap = 512, key = ++serial) {
    return { w, h, paint, density, cap, key };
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
    const col=hot?PINK:MINT, tip=hot?GOLD:CYAN;
    return part(7,7,() => {
      bevel(mirror([-2.42,0,-1.64,1.05,-2.76,3.08,-.83,2.73,1.53,1.1,3.27,0]),
        hot?'#5e2c46':'#143c45',.22,12);
      sides(() => {
        bevel([-2.53,2.92,-.52,1.14,2.53,.28,-.83,2.52],hot?BRASS:STEEL,.12);
        wire([-2.35,2.82,-.88,2.47,1.72,.74],tip,.25);
        tube(-2.15,.82,2.26,.42,BLACK);
        box(-2.19,.51,.39,.64,col);
      });
      bevel([-1.89,0,.13,-.84,3.15,0,.13,.84],BLACK,.12);
      eye(.23,0,.68,col);
      if(hot) conduit([-.97,0,1.6,0,2.48,0],GOLD,.32);
    },20);
  }
  const interceptor = part(11,11,() => {
    bevel(mirror([-3.36,0,-4.36,1.62,-2.43,2.08,-3.82,4.98,-1.63,4.44,2.31,1.37,5.23,0]),
      '#354d69',.23,23);
    sides(() => {
      bevel([-3.38,4.63,-1.12,1.11,3.03,.76,-1.72,4.18],STEEL,.14,8);
      wire([-3.42,4.65,-1.76,4.18,1.88,1.36],ICE,.18);
      poly([-2.67,3.64,-1.34,1.71,.44,1.71],IRON);
      tube(-4.06,1.05,4.43,.59,BLACK);
      box(-4.14,.64,.36,.82,CYAN);
      bevel([-4.31,1.45,-3.28,2.77,-.38,1.19],IRON,.14);
    });
    bevel([-3.71,0,.68,-.94,4.88,0,.68,.94],SILVER,.14);
    poly([-.64,0,.79,-.56,2.64,0,.79,.56],grad(1,-.56,1,.56,ICE,BLUE,INK),INK,.12);
  },20);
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
  const footShade = part(2,2,() => {
    disc(0,0,1,rad(0,0,1,'#000000ff','#000000da','#00000069','#00000000'));
  },48);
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
  function walkerFrame() { return {legs:[{},{},{},{}]}; }
  const frame = walkerFrame();
  // The live simulation stores campaign Mark and cooldown state separately.
  // External poses can provide the normalized fields directly.
  function worldMark(sw) { return mark(num(sw.mk,num(sw.mark,1))); }
  function pose(c, i, m, p, night, world = false, f = frame) {
    p = p || EMPTY;
    f.c=c; f.i=i; f.m=m; f.col=accent[i]; f.t=num(p.t,num(p.time));
    f.walk=num(p.walkPhase,num(p.stridePhase));
    f.speed=unit(p.speed,abs(f.walk)>.005?1:0);
    f.night=night ? 1 : 0; f.shadow=false; f.preview=false; f.world=world;
    f.hull=world ? num(p.ang) : 0;
    f.aim=world ? relative(p.turretRelAng,p.turretAng,f.hull) : num(p.turretAng);
    f.sec=world ? relative(p.secRelAng,p.secAng,f.hull) : num(p.secAng);
    f.kick=max(unit(p.recoil),unit(p.recoilR)); f.aux=unit(p.secRecoil,unit(p.recoilL));
    f.kickL=finite(p.recoilL)?unit(p.recoilL):f.aux;
    f.kickR=finite(p.recoilR)?unit(p.recoilR):f.kick;
    f.flash=unit(p.flash,unit(p.fl)*.47);
    f.hot=world && finite(p.omegaActiveT) && !finite(p.mk) ? (p.omegaActiveT>0?1:0) : (p.omegaActive?1:0);
    // On a live campaign chassis omegaActive means equipped, not currently firing.
    if(world && p.stats && finite(p.omegaActiveT) && (i===1 || i===2 || i===3 || i===5)) {
      f.hot=p.omegaActiveT>0?(i===1?unit(p.bombBayK,1):1):0;
    }
    f.charge=max(f.hot,unit(p.omegaCharge));
    f.shield=unit(p.shieldK,i===4 && p.enterImpacted && num(p.up?.mod)>0 ? .5+unit(p.shieldFlash)*.5 : 0);
    f.z=max(0,num(p.hoverZ,.45*num(p.z)));
    f.hp=unit(p.hpFrac,num(p.maxHp)>0 && finite(p.hp)?unit(p.hp/p.maxHp,1):1);
    f.enter=unit(p.enterK,1); f.len=max(0,num(p.beamLen)); f.drones=list(p.drones);
    f.bank=i===5?clamp(num(p.bank),-.5,.5):clamp(num(p.bank),-.85,.85);
    f.bay=max(f.hot,unit(p.bombBayK));
    f.lock=finite(p.lockK)?unit(p.lockK):max(f.hot,p.lockdown === true || p.lockedDown ? 1 : unit(p.lockdown));
    f.trackL=finite(p.trackL)?p.trackL:f.walk;
    f.trackR=finite(p.trackR)?p.trackR:f.walk;
    f.vls=unit(p.vlsFlash); f.launch=unit(p.launchFlash);
    f.flankKick=unit(p.secRecoil);
    f.lockK=unit(p.lockK,unit(p.reticle?.lockK,.5));
    f.leap=!!p.leaping || f.z>2 || (i===4 && p.leap===true); f.leapK=unit(p.leapK);
    f.slash=max(0,num(p.slashT,num(p.bladeT))); f.blade=num(p.slashAng,f.hull+f.aim)-f.hull;
    f.fire=0; f.autoBeam=true; f.autoSlash=true; f.autoBomb=true; f.autoWeb=true;
    f.light=.55+.28*f.night+.15*pulse(f.t*3.4)+.22*f.charge;
    if(i===0) striderPose(f);
    if(i===4) {
      const jump=p.leaping || p.leap===true?(finite(p.leapK)?2.5*sin(f.leapK*PI):1):0;
      const air=clamp(max((f.z-2)/6,jump));
      f.tuck=air*air*(3-2*air);
      titanPose(f);
    }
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

  // Keep the original paint seeds of the other chassis and the Hangar when
  // adding walker parts. Negative keys use the same bounded sprite cache.
  let walkerKey=0;
  function walkerPart(w,h,paint,density=16) {
    return part(w,h,paint,density,512,--walkerKey);
  }
  function plantFoot(f,p,leg,angle,scale,contact) {
    const {x,y,lift,u}=leg, {c,speed,shadow}=f;
    if(!shadow && !f.leap && f.enter>=1) {
      blit(c,footShade,x+.75*lift,y+1.45*lift,angle,5.9,4.6,.62-.24*lift,true);
      if(speed>.15 && u<contact) {
        const q=u/contact, k=speed*(1-q);
        blit(c,dust,x-1.6-q,y,angle,5+3*q,3.9+3*q,.65*k);
        blit(c,dust,x+2.6,y+Math.sign(y)*(2.4+q),angle,2.6+q,1.8+q,.53*k);
      }
    }
    put(f,p,x,y,angle,scale);
  }

  // ── Behemoth. Fixed parallel tracks, ordered FR, RL, FL, RR.
  const offsets=[0,.5*PI,PI,1.5*PI];
  const striderIdle=[1.6,1.2,-1.2,-1.4];
  const collarX=9.1, dorsalX=2.1, chinY=3.12;
  function striderPose(f) {
    const headAim=clamp(wrap(f.aim),-.96,.96);
    f.aim=headAim;
    let rollY=0, pitchX=0, heave=0;
    for(let j=0;j<4;j++) {
      const leg=f.legs[j], s=j===0 || j===3?1:-1, front=!(j&1);
      const hipX=front?8.2:-9.6, u=frac((f.walk+offsets[j])/TAU);
      const sw=max(0,(u-.70)/.30);
      const strideX=u<.70?6*(1-2*(u/.70)):-6+12*sw*sw*(3-2*sw);
      const lift=f.speed*sin(sw*PI);
      leg.s=s; leg.end=front?1:-1; leg.hipX=hipX; leg.hipY=s*7.6;
      leg.u=u; leg.lift=lift; leg.y=s*10.1;
      leg.x=hipX+striderIdle[j]+(strideX-striderIdle[j])*f.speed;
      // Unload the lifting corner. Only the sprung chassis follows this motion.
      const load=lift*lift;
      rollY-=s*.46*load; pitchX-=leg.end*.33*load; heave+=load;
    }
    f.rollY=rollY; f.pitchX=pitchX; f.bodyScale=1+.014*heave;
    f.chinX=17.65-1.38*f.kick;
    f.railX=18.44-f.kick;
    f.muzzleX=pitchX+f.bodyScale*(collarX+f.railX*cos(headAim));
    f.muzzleY=rollY+f.bodyScale*f.railX*sin(headAim);
  }
  const strider = variants(m => {
    const armor=skin[m], trim=edge[m], apex=m===3;
    const flank=apex?'#1d2531':m===2?'#394957':'#495344';
    return {
      foot:walkerPart(8.6,7,() => {
        bevel(mirror([-3.63,2.1,-2.53,3.11,1.86,3.11,3.72,1.83]),BLACK,.24);
        sides(() => {
          for(let j=0;j<6;j++) {
            const x=-2.68+j*.93;
            panel(x,2.32,.69,.94,IRON,.12,.09);
          }
          tube(-3.87,1.35,7.92,.48,SILVER);
          panel(-4.03,.52,1.96,1.86,flank,.41,.18);
          bevel([1.4,.29,3.58,.29,4.12,1.26,3.81,2.25,1.42,2.59],armor,.18,7);
          seam([3,.52,3.47,1.44,3.25,2.12]);
          if(apex) conduit([-2.5,2.37,1.47,2.37,2.53,1.87],AMBER,.28);
        });
        bevel(mirror([-2.93,1.55,-2.04,2.51,1.4,2.51,2.65,1.44]),flank,.23,26);
        joint(-.21,0,2.05,trim);
        sides(() => rivets(-1.87,1.84,1.29,1.84,4,.17));
      }),
      shin:walkerPart(10,4.9,() => {
        tube(-4.72,0,9.44,1.44,SILVER);
        tube(-1.4,0,6.18,1.76,BLACK);
        sides(() => {
          tube(-4.31,1.76,7.96,.34,IRON);
          tube(-3.68,1.76,3.28,.24,trim);
        });
        tube(-2.07,0,.76,1.61,trim);
        bevel([-1.2,-1.41,.3,-2.16,3.73,-2.16,4.57,-1.31,4.57,1.31,3.73,2.16,.3,2.16,-1.2,1.41],flank,.21,19);
        vent(.38,-1.29,2.26,2.58,4);
        if(apex) sides(() => conduit([-.43,1.25,.49,1.74,3.44,1.74],AMBER,.29));
      }),
      thigh:part(10.4,5.8,() => {
        tube(-4.85,0,9.63,1.94,IRON);
        bevel(mirror([-4.93,1.71,-3.74,2.56,-.37,2.56,3.97,2.21,4.81,1.25]),armor,.26,26);
        panel(-3.98,-1.88,4.62,3.76,flank,.57,.17,9);
        sides(() => {
          rivets(-3.41,1.36,-.04,1.36,3,.17);
          if(apex) conduit([-3.67,2.1,-.28,2.1,1.36,1.54],AMBER,.37);
        });
        if(apex) conduit([-3.39,0,-.23,0],AMBER,.74);
        else vent(-3.26,-.8,2.89,1.6,4);
        panel(.77,-2.32,3.55,4.64,flank,.68,.18);
      },16),
      knee:walkerPart(4.8,5.6,() => {
        panel(-2.11,-2.55,4.22,5.1,apex?trim:armor,.78,.24,16);
        joint(0,0,1.6,apex?BLACK:trim);
        sides(() => rivets(-1.23,1.97,1.23,1.97,2));
      }),
      hull:part(28,15.6,() => {
        bevel(mirror([-13.62,4.21,-10.76,7.28,8.45,7.28,13.25,3.49]),BLACK,.36,44);
        // Recessed power pack and the two sloping banks of side armor.
        panel(-13.59,-4.64,5.12,9.28,flank,1.18,.28,34);
        sides(() => {
          tube(-13.62,4.18,12.81,.81,IRON);
          tube(-13.67,4.18,1.48,.86,trim);
          vent(-13, .53,3.79,2.84,6);
          tube(-10.28,6.52,19.74,.68,STEEL);
          tube(-7.69,6.52,8.44,.79,flank);
          tube(-.28,6.52,.94,.82,BRASS);
          bevel([-11.91,3.27,-8.96,6.56,7.67,6.56,12.8,3.12,7.1,1.74,-8.08,1.74],flank,.27,35);
          bevel([-10.24,3.47,-8.19,6.06,-3.76,6.06,-4.74,2.98],armor,.18,23);
          vent(-8.3,3.94,3.25,1.62,5);
          bevel([-4.46,3.12,-3.42,6.15,3.09,6.15,4.74,3.12],armor,.23,17);
          rivets(-2.89,5.6,2.8,5.6,5);
          bevel([4.94,3.11,3.55,6.16,7.39,6.16,11.79,3.11,9.76,2.16],armor,.23,15);
          wire([5.34,5.52,7.07,5.52,10.33,3.39],trim,.53);
          eye(-11.65,4.16,.46,RED);
          if(m===1) hazard(-2.77,4.16,5.24,.83,5);
        });
        bevel(mirror([-10.62,2.24,-8.63,3.91,6.54,3.91,11.66,2.18,12.25,0]),armor,.37,82);
        sides(() => {
          seam([-9.53,2.06,-8.23,3.14,6.39,3.14,10.3,1.87]);
          rivets(-7.81,3.45,5.93,3.45,8,.14);
          if(m>=2) conduit([-8.51,2.84,-1.12,2.84,1.24,2.14,7.17,2.14],apex?AMBER:trim,.29);
        });
        if(apex) {
          panel(-10.15,-2.56,12.82,5.12,INK,.93,.22);
          box(-9.53,-1.77,11.84,3.54,grad(0,-1.77,0,1.77,OXIDE,HOT,GOLD,WHITE,GOLD,HOT,OXIDE));
          for(let j=0;j<8;j++) {
            const x=-9.18+j*1.48;
            sides(() => {
              tube(x,1.49,.77,.91,BRASS);
              box(x+.13,.76,.39,.85,AMBER);
            });
            tube(x+.14,0,.48,.97,BLACK);
          }
          conduit([-9.31,0,1.85,0],GOLD,.43);
        } else {
          panel(-9.78,-2.65,6.81,5.3,flank,.8,.21,21);
          vent(-8.89,-1.93,4.98,3.86,7);
          panel(-2.7,-2.57,4.47,5.14,armor,.71,.18,16);
          sides(() => rivets(-2.13,1.97,1.17,1.97,3));
          hazard(-1.98,-.55,2.91,1.1,3);
        }
        if(m===1) {
          panel(2.18,-2.73,5.71,5.46,flank,1.18,.24,22);
          joint(5.02,0,2.22,STEEL);
          sides(() => rivets(3.17,2.04,6.94,2.04,3));
        } else joint(5.1,0,3.19,trim);
        joint(11.68,0,2.7,IRON);
      },15),
      skirt:part(25,7.8,() => {
        bevel([-11.98,-2.23,12.03,-2.23,9.14,1.42,-10.72,1.42],BLACK,.27);
        if(apex) {
          bevel([2.17,-1.29,11.79,-1.9,9.18,1.66,3.37,3.61,4.55,.97],flank,.27,22);
          wire([4.16,3,8.93,1.24,10.95,-1.14],BRASS,.53);
          conduit([4.89,2.12,8.48,.82],AMBER,.31);
        }
        for(let j=0;j<5;j++) {
          const x=-11.87+4.73*j;
          bevel([x,-2.46,x+4.52,-2.46,x+3.75,.68,x+2.67,1.35,x-.12,1.04],armor,.23,17);
          seam([x+.17,-1.64,x+4.03,-1.64]);
          rivets(x+.44,.45,x+2.82,.71,3,.18);
          if(j===0 || j===4) hazard(x+.39,-1.26,3.05,1.12,3);
        }
        eye(9.74,.54,.49,AMBER);
      },15),
      turret:walkerPart(12,7.4,() => {
        joint(-2.17,0,3.32,IRON);
        sides(() => {
          tube(-1.48,1.08,7.24,.4,STEEL);
          tube(4.42,1.08,1.32,.57,IRON);
          tube(.1,1.08,2.7,.68,flank);
        });
        bevel(mirror([-5.17,1.04,-3.31,2.81,-.29,2.61,1.16,1.68]),armor,.21,27);
        vent(-4.03,-1.2,1.48,2.4,3);
        eye(-.91,0,.91,AMBER);
        sides(() => wire([-3.36,2.21,-.42,2.08],trim,.29));
      }),
      neck:part(10,7,() => {
        sides(() => tube(-4.64,2.37,9.43,.65,SILVER));
        tube(-4.93,0,9.84,2.35,BLACK);
        for(let j=0;j<7;j++) {
          const h=3.14-.36*sin(j*PI/6);
          panel(-4.85+j*1.4,-h,1.05,h*2,j===0 || j===6?trim:IRON,.38,.2,3);
        }
        sides(() => conduit([-4.61,1.63,4.65,1.63],apex?AMBER:STEEL,.33));
      },16),
      head:part(12.4,11.8,() => {
        bevel(mirror([-5.87,2.65,-3.79,5.13,1.72,5.23,5.77,2.8,5.77,0]),flank,.32,49);
        sides(() => {
          bevel([-5.03,2.29,.04,1.69,3.93,3.8,2.06,5.41,-2.66,5.18],armor,.22,15);
          vent(-3.16,3.21,3.32,1.39,5);
          panel(.58,3.09,2.67,2.05,apex?BRASS:IRON,.66,.17);
          eye(2,4.12,.63,AMBER);
        });
        bevel(mirror([-4.82,1.44,-3.72,2.87,1.61,3.29,4.52,1.85,4.72,0]),armor,.28,31);
        const slit=[2.39,-3.62,4.64,-2.04,4.94,0,4.64,2.04,2.39,3.62];
        wire(slit,INK,1.98); conduit(slit,'#ec3821',.9);
        wire([4.64,-1.76,4.91,0,4.64,1.76],GOLD,.45);
        sides(() => {
          wire([-.65,2.52,1.67,2.63,3.79,1.36],trim,.39);
          rivets(-3.19,2.19,-1.34,2.33,3);
        });
        if(apex) reactor(-1.17,0,2.01,AMBER);
        else {
          seam([-3.33,-1.76,-2.34,0,-3.33,1.76]);
          panel(-1.79,-1.31,3.6,2.62,flank,.56,.14);
          box(-1.13,-.32,2.22,.64,CHALK);
        }
      },17),
      chin:part(10,2.8,() => {
        g.translate(-4.77,0); barrel(9.42,1.13,apex?BRASS:IRON);
        if(apex) conduit([1,0,8.7,0],AMBER,.42);
      },17),
      rail:walkerPart(10,3.5,() => {
        tube(-4.72,0,9.41,1.47,BLACK);
        sides(() => {
          tube(-4.52,1.07,9.16,.51,BRASS);
          wire([-.74,.76,4.37,.76],HOT,.33);
        });
        conduit([-4.68,0,4.71,0],AMBER,.83);
      })
    };
  });
  function drawStrider(f) {
    const {c,m,t,kick,shadow,rollY,pitchX,bodyScale}=f, p=strider[m];
    for(let j=0;j<4;j++) {
      const leg=f.legs[j], {s,end,x,y,lift}=leg;
      const hx=pitchX+leg.hipX*bodyScale, hy=rollY+leg.hipY*bodyScale;
      // A folded leg still has a broad silhouette when seen from overhead.
      // Extend the plates past both pins so they overlap through compression.
      const kx=(hx+x)*.5+end*(3.35+1.12*lift), ky=s*9.59+.36*rollY;
      plantFoot(f,p.foot,leg,0,1+.13*lift,.08);
      link(f,p.shin,x-end*1.96,y,kx+end*1.84,ky,9.15);
      link(f,p.thigh,hx-end*2.09,hy,kx+end*2.12,ky,9.28);
      put(f,p.knee,kx,ky,atan2(ky-hy,kx-hx+end*4.21));
      if(m===3) led(f,kx,ky,2.5,AMBER,.48+.32*lift);
    }
    local(c,pitchX,rollY,0,bodyScale);
    put(f,p.hull,-3,0,0,1,1,true);
    if(m>=2) {
      for(let s=-1;s<=1;s+=2) {
        put(f,p.skirt,-2.18,s*7.1,0,1,s);
        put(f,pod,-3.16,s*6.82,0,.82);
        led(f,7.56,s*7.64,2.93,AMBER,beat(t*1.63+s*.15,.49));
      }
      if(m===3 && !shadow) glow(c,-6.82,0,8.15,AMBER,.32+.29*f.charge,2.86);
    }
    local(c,collarX,0,f.aim);
    put(f,p.neck,2.43,0);
    for(let s=-1;s<=1;s+=2) put(f,p.chin,f.chinX-4.7,s*chinY);
    if(m===3) put(f,p.rail,f.railX-4.71,0);
    put(f,p.head,8.62-.43*kick,0,0,1,1,true);
    if(!shadow) {
      led(f,13.45-.43*kick,0,4.16,HOT); lamp(f,13.57,0,0);
      if(m===3) led(f,f.railX,0,2.53+f.charge*3.8,AMBER,.79);
      if(kick>.02) for(let s=-1;s<=1;s+=2) muzzle(c,f.chinX,s*chinY,0,4.6,kick,t,AMBER);
    }
    c.restore();
    if(m>=2) {
      local(c,dorsalX,0,f.sec);
      put(f,p.turret,2.17-.32*f.aux,0);
      c.restore();
    }
    c.restore();
  }

  // ── Valkyrie. Additional moving pieces use a separate paint seed sequence so
  // inserting them never changes the grain on the walkers or the Hangar floor.
  let detailKey=1000;
  function detail(w,h,paint,density=14) {
    return part(w,h,paint,density,512,++detailKey);
  }
  const rotorBlur=detail(16,16,() => {
    disc(0,0,7.85,rad(0,0,7.85,INK,IRON,'#132433','#5d7484',INK));
    radial(22,() => {
      poly([1.14,0,4.73,-1.26,7.63,-1.57,7.77,-.04,5,.03,1.36,.29],
        grad(4,-1.47,4,.27,'#b3e8ff04','#c2e3fe63','#01101e32'));
    });
    for(let j=0;j<12;j++) ring(g,0,0,2.2+j*.46,j%3?'#bceaff2a':'#01142485',.14);
  });
  const fan=part(16,16,() => {
    radial(4,() => {
      ring(g,0,0,6.46,'#d1faff85',.22,.09,1.02);
      ring(g,0,0,4.3,'#c3e5fd59',.37,.51,1.46);
      wire([1.83,0,4.1,-.64,7.48,-.86],'#accddd59',.25);
    });
    disc(0,0,2.61,grad(0,-2.5,0,2.5,SILVER,IRON,BLACK),INK,.26);
    radial(6,() => box(1.84,-.16,.51,.32,SILVER));
    eye(0,0,1.46,CYAN);
  },14);
  const radarBar=detail(7,2,() => {
    panel(-3.22,-.65,6.44,1.3,BLACK,.31,.14);
    box(-2.87,-.48,5.74,.32,CYAN);
    for(let i=-2;i<=2;i++) box(i-.17,.04,.34,.49,STEEL);
    joint(0,0,.82,STEEL);
  });
  const carrier=variants(m => {
    const apex=m===3, armor=[null,'#526578','#3e526b','#21334f'][m], trim=apex?BRASS:STEEL;
    const tipX=apex?-26.8:-21.1, tipY=apex?33.9:30.5;
    const outline=[-24.4,5,25.5,3.2,20,18.6,15.7,25.22,-6.7,31.12,tipX,tipY,
      -21.23,21.39,-23.6,19.7,-20.9,14.7,-24.4,13.57];
    return {
      wing:part(57,36,() => {
        g.translate(0,-18);
        bevel(outline,armor,.44,197);
        bevel([-21.84,10.42,22.7,5.6,18.31,19.9,13.79,24.67,-7.24,30.11,
          -18.76,28.94,-21.51,20.11,-17.73,16.07],IRON,.29,81);
        // Faceted chine running uninterrupted from the bow to the outboard tip.
        bevel([24.2,5.2,19.8,18.54,15.63,25.03,-6.7,30.84,tipX+.6,tipY-.37,
          -13.29,28.4,13.71,23.43,17.82,17.96,20.73,8.82],armor,.22,38);
        wire([22.82,8.41,19.44,18.19,15.43,24.63,-6.78,30.35,tipX+1.25,tipY-.76],trim,.51);
        wire([19.13,18.65,15.22,24.26,9.43,25.81],apex?CYAN:CHALK,.33);
        rivets(-5.41,29.48,6.13,26.49,9);
        bevel([-23.91,8.1,-8,7.21,-14.9,12.57,-20.2,14.01,-23.88,13.04],armor,.31,30);
        vent(-21.8,9.69,4.08,2.86,6);
        tube(-24.21,11.44,1.72,1.99,BLACK);
        box(-24.21,10.18,.27,2.52,BLUE);
        bevel([-5.73,9.18,.4,8.34,4.65,10.22,1.03,20.62,-2.25,22.79,-4.37,14.69],armor,.23,21);
        seam([-2.11,22.88,2.26,24.79,5.42,24.02]);
        if(m===1) {
          bevel([6.83,11.71,19.76,8.1,16.71,17.62,12.12,22.76,6.68,23.39],armor,.28,55);
          vent(9.91,13.12,5.43,5.63,7);
          seam([8.72,20.12,13.11,20.12,15.47,18.69]);
          vent(-18.91,17.11,4.58,6.31,6);
        }
        if(apex) {
          bevel([tipX+.37,tipY-.71,-22.62,18.53,-19.39,14.51,-17.94,29.5],BLACK,.27,24);
          conduit([-25.24,32.22,-22.27,25.81,-21.12,20.72],BLUE,.65);
          conduit([-22.64,32.7,-6.76,29.84,11.64,25.15],BLUE,.49);
          wire([-18.77,30.89,-8.34,29.48],GOLD,.23);
        }
        eye(tipX+1.86,tipY-1.16,.53,apex?CYAN:CHALK);
      }),
      reflection:detail(57,36,() => {
        g.translate(0,-18);
        poly(outline,grad(-7,6,-4,32,'#a7dfff00','#afe1ff80','#d2f7ffdd'));
        wire([24,7,19.62,18.28,15.4,24.9,-6.7,30.85,tipX+.73,tipY-.42],WHITE,.68);
      }),
      duct:part(22,22,() => {
        disc(0,0,10.54,grad(-4,-10,4,10,SILVER,armor,BLACK),INK,.45);
        disc(0,0,9.08,rad(0,0,9.08,BLACK,INK,STEEL,INK),trim,.24);
        radial(24,i => {
          poly([7.22,-.33,8.81,-1.04,8.92,-.11,7.71,.48],grad(8,-.9,8,.36,STEEL,BLACK),INK,.08);
          if(i%3===0) {
            bevel([9.03,-2.94,9.87,-3.23,10.56,-1.35,10.4,2.3,9.13,2.85],armor,.17,8);
            rivets(9.8,-1.56,9.8,1.69,3,.14);
            ring(g,0,0,9.22,i%2?trim:CYAN,.35,-.16,.16);
          }
        });
        ring(g,0,0,7.89,apex?ICE:BLUE,apex?.47:.27);
      },15),
      deck:part(60,25,() => {
        bevel(mirror([-28.47,7.29,-24.88,10.22,-6.2,11.51,11.03,10,24.73,6.05,29.25,1.56]),BLACK,.44,123);
        sides(() => {
          bevel([-26.6,6.3,24.37,4.7,17.1,8.11,1.21,10.53,-20.15,10.74,-26.47,9],armor,.28,77);
          vent(-23.84,8.31,8.91,1.35,11);
          rivets(-13,9.76,10,8.65,11);
          wire([2,9.56,13.51,8.28,21.35,6.2],apex?BLUE:trim,.42);
        });
        bevel([-27.62,-6.5,-20.61,-8.63,8.33,-8.97,24.46,-5.54,29.16,-.38,
          24.57,4.36,12.41,6.13,-22.85,9.46,-27.87,6.73],armor,.37,293);
        local(g,0,.54,-.078);
        poly([-26.84,-4.58,21.2,-4.58,27.9,1.14,24.76,4.58,-26.84,4.58],
          grad(-17,-4,12,4,'#1f2c3b','#394656','#16212e'),INK,.22);
        for(let j=0;j<10;j++) seam([-24+j*5.14,-4.4,-24+j*5.14,4.4],.11);
        for(let j=0;j<13;j++) box(-24.39+j*3.89,-.15,2.18,.3,CHALK);
        for(let j=0;j<3;j++) wire([-25+j*1.72,-2,-23.89+j*1.72,0,-25+j*1.72,2],CHALK,.36);
        sides(() => {
          for(let j=0;j<4;j++) wire([-19.2+j*1.28,.22,-19.62+j*1.28,3.7],STEEL,.17);
          wire([-25.1,4.27,21.74,4.27],apex?GOLD:CHALK,.27);
          wire([-11.87,2.94,19.35,2.94,22.46,1.42],INK,.63);
          wire([-11.87,2.94,19.35,2.94,22.46,1.42],STEEL,.19);
          for(let j=0;j<12;j++) box(-11.6+j*2.88,3.49,.88,.33,'#517c91');
          for(let j=0;j<3;j++) wire([13+j*2.44,1.66,14.83+j*2.44,.33],CHALK,.41);
          bevel([-13.24,1.36,-11.83,1.11,-11.44,3.94,-12.77,3.94],STEEL,.15);
          for(let j=0;j<3;j++) box(-12.68+j*.09,1.63+j*.68,.76,.34,BLACK);
        });
        if(m>=2) {
          panel(-8.5,-2.36,14.9,4.72,INK,.5,.21);
          for(let j=0;j<6;j++) {
            local(g,-6.96+2.35*j,0,PI/2);
            tube(-1.75,0,3.5,.71,'#a94d31');
            tube(-.98,0,.58,.77,BRASS);
            tube(.81,0,.57,.75,AMBER);
            g.restore();
          }
          sides(() => wire([-7.88,2.24,5.7,2.24],STEEL,.19));
        }
        g.restore();
        // Staggered armor belts, recessed wraparound glazing and mast foundation.
        bevel([-15.44,-8.01,-12.1,-10.18,-2.18,-9.33,2.19,-6.69,-1.87,-4.76,-13.81,-4.42],BLACK,.26,35);
        panel(-13.61,-9.18,11.64,4.38,armor,.92,.26,22);
        bevel([-10.63,-8.91,-4.49,-8.91,-1.55,-7.14,-3.63,-5.09,-10.63,-5.09],STEEL,.16);
        poly([-8.3,-8.71,-4.38,-8.71,-1.85,-7.13,-3.86,-5.27,-8.3,-5.27],grad(-5,-8.7,-5,-5.2,BLUE,INK,'#184260',INK),BLACK,.17);
        for(let i=0;i<4;i++) box(-7.41+i*1.05,-8.78,.18,3.51,BLACK);
        panel(-11.29,-8.27,7.38,2.53,armor,.64,.17);
        joint(-10.37,-7.02,1.38,trim);
        eye(-2.88,-7.1,.54,GOLD);
        if(apex) wire([7.15,6.18,19.39,4.25,25.41,1.09],CYAN,.31);
        hazard(-25.67,-6.71,7,.83);
      }),
      bay:part(15,2.6,() => {
        panel(-7.26,-1.12,14.52,2.23,armor,.24,.15,23);
        for(let j=0;j<5;j++) seam([-5.92+j*2.77,.94,-5.32+j*2.77,-.59]);
        wire([-6.91,-.92,6.91,-.92],INK,.24);
        hazard(-6.76,.34,3.12,.49,4);
        rivets(-2.84,.63,6.42,.63,6,.11);
        if(apex) box(4.29,-.72,2.26,.36,BLUE);
      },18),
      broadside:part(13,5,() => {
        g.translate(-6.15,0); barrel(12,1.15,IRON);
        panel(-.15,-2.2,5.14,4.4,armor,.86,.29,15);
        joint(1.55,0,1.32,trim);
      },16)
    };
  });
  // The duct centres are shared by the union silhouette and the live rotors.
  const liftPods=[null,[-3,19.22,1.13],[-12.46,20.45,.93,10.62,17.08,.85]];
  const carrierShade=variants(m => part(60,70,() => {
    const p=carrier[m], pods=liftPods[min(m,2)];
    for(let s=-1;s<=1;s+=2) {
      blit(g,p.wing,0,s*18,0,1,s);
      for(let i=0;i<pods.length;i+=3) blit(g,p.duct,pods[i],s*pods[i+1],0,pods[i+2]);
    }
    blit(g,p.deck);
  },5));
  function drawCarrier(f) {
    const {c,m,t,shadow,hot,bay}=f, p=carrier[m], over=max(f.fire,hot);
    const bk=clamp(f.bank,-.85,.85), ab=abs(bk), pods=liftPods[min(m,2)];
    local(c,0,bk*2.2,0,1,1-ab*.24);
    if(shadow) { put(f,carrierShade[m]); c.restore(); return; }
    for(let s=-1;s<=1;s+=2) {
      const kick=s<0?f.kickL:f.kickR;
      put(f,p.wing,0,s*18,0,1,s);
      if(s*bk<0) blit(c,p.reflection,0,s*18,0,1,s,.38*ab);
      else if(ab) blit(c,p.wing,0,s*18,0,1,s,.31*ab,true);
      exhaust(c,-24.1,s*11.44,PI,6+over*7+pulse(t*31),3.54,.5+over*.36);
      for(let i=0;i<pods.length;i+=3) {
        const x=pods[i], y=s*pods[i+1], k=pods[i+2], spin=s*(i?-1:1)*t;
        local(c,x,y,0,k);
        put(f,p.duct);
        put(f,rotorBlur,0,0,-spin*2.71);
        put(f,fan,0,0,spin*8.72);
        const q=frac(t*1.24+i*.17), power=.5+.19*over+.14*pulse(28*t+s+i);
        led(f,0,0,m===3?8:4.61,BLUE,power);
        if(m>=2) {
          add(c,(1-q)*power);
          ring(c,-q*.81,q*s*.84,7.92+q*3.47,BLUE,.74);
          ring(c,-q*.81,q*s*.84,8.06+q*3.47,ICE,.27,spin*3,spin*3+3.73);
          c.restore();
          if(m===3) {
            add(c,power);
            ring(c,0,0,6.77,CYAN,.51,spin*4,spin*4+4.63);
            ring(c,0,0,2.61,ICE,.33);
            c.restore();
            flare(c,0,0,3.76,CYAN,power);
          }
        }
        c.restore();
      }
      led(f,m===3?-24.94:-19.24,s*(m===3?32.74:29.34),3.8,s>0?GREEN:RED,.53+.9*beat(t*1.49,.26));
      local(c,19.53,7.7*s,s*.86+clamp(wrap(f.sec),-.4,.4));
      put(f,p.broadside,3.07-.85*kick,0,0,.63);
      if(kick) muzzle(c,6.76-.85*kick,0,0,4.44,kick,t,AMBER);
      c.restore();
      if(m>=2) {
        local(c,-1.6,12.11*s,s*PI/2+clamp(wrap(f.sec)*.27,-.19,.19));
        put(f,p.broadside,5.16-1.58*kick,0,0,1.18,1.09);
        if(kick) muzzle(c,12.07-1.58*kick,0,0,6.61,kick,t,GOLD);
        c.restore();
      }
    }
    put(f,p.deck,0,0,0,1,1,true);
    local(c,0,.54,-.078);
    for(let s=-1;s<=1;s+=2) {
      // A travelling pulse lights successive inset fixtures along each rail.
      for(let j=0;j<12;j++) {
        const k=beat(t*.92-j/12+.08*s,.28);
        if(k>0) glow(c,-11.16+2.88*j,s*3.66,1.72,CYAN,k,1.03);
      }
      if(m>=2) {
        const slide=m===3?bay*2.28:0;
        put(f,p.bay,-1.05,s*(1.13+slide),0,1,s);
      }
    }
    if(m===3 && bay>0) {
      glow(c,-1,0,10.4,HOT,bay*.86,3.4*bay);
      for(let j=0;j<6;j++) flare(c,-6.96+j*2.35,0,1.58*bay,GOLD,bay*(.56+.4*pulse(t*9-j)));
    }
    c.restore();
    if(m>=2) {
      put(f,sensor,8.64,-6.89,f.aim,.78);
      const launched=f.preview?3*f.fire:f.drones.length;
      for(let j=0;j<3;j++) blit(c,interceptor,-22.08+j*5.5,7.15-j*.45,-.32,.44,.44,unit(3-j-launched));
    }
    put(f,radarBar,-10.37,-7.02,t*1.83);
    led(f,-2.88,-7.1,2.88,GOLD,beat(t*1.43,.41));
    lamp(f,27,0,0); led(f,27,0,3,BLUE);
    c.restore();
  }
  function exhaustIfLit(f,x,y,a,len,w,k,fire=false) {
    if(!f.shadow) exhaust(f.c,x,y,a,len,w,k,fire);
  }

  // ── Ratte. A smooth race under a single moving tread pattern. The shoes
  // turn under the two end caps instead of popping across the ends of a run.
  const track=part(50,8,() => {
    panel(-24.55,-3.82,49.1,7.64,BLACK,1.64,.29,26);
    panel(-23.78,-3.29,47.56,6.58,INK,1.21,.13);
    sides(() => {
      bevel([-22.45,3.06,21.8,3.06,23.08,3.72,-22.87,3.72],IRON,.13);
      wire([-19.2,3.23,18.9,3.23],STEEL,.12);
    });
    for(let s=-1;s<=1;s+=2) {
      disc(s*21.49,0,2.96,INK,STEEL,.23);
      joint(s*21.49,0,2.52);
    }
  });
  const sprocket=detail(6,6,() => {
    radial(10,() => panel(1.62,-.41,1.07,.82,STEEL,.13,.09));
    joint(0,0,1.76,IRON);
    radial(6,() => disc(1.18,0,.16,BRASS));
  });
  const cleat=part(3.4,6.4,() => {
    bevel([-1.48,-2.95,.72,-2.95,1.56,0,.72,2.95,-1.48,2.95,-.67,0],IRON,.15,8);
    wire([-.71,-2.84,.04,0,-.71,2.84],STEEL,.58);
    wire([-.88,-2.76,-.16,0,-.88,2.76],SILVER,.14);
    rivets(.25,-2.25,.25,2.25,2,.22);
  },17);
  const shoe=part(9,8,() => {
    for(let j=-1;j<=1;j++) {
      const x=j*2.77;
      bevel([x-1.08,1.24,x+1.08,1.24,x,3.76],STEEL,.17,7);
    }
    panel(-4.1,-3.17,8.2,5.77,IRON,.92,.25,31);
    hazard(-3.42,1.12,6.84,1.05);
    joint(0,-.65,1.96,BRASS);
    rivets(-3.18,-2.05,-3.18,.38,3,.19);
    eye(2.84,-.55,.51,RED);
  });
  const outrigger=detail(6,4,() => {
    sides(() => {
      tube(-2.86,.91,5.45,.83,IRON);
      tube(1.7,.91,.91,.88,BRASS);
    });
    panel(-2.93,-1.87,3.1,3.74,BLACK,.39,.18);
    joint(-1.44,0,1.26);
  });
  const landship=variants(m => {
    const armor=skin[m], trim=edge[m], apex=m===3;
    return {
      deck:part(50,28,() => {
        bevel(mirror([-24.56,8.12,-20.78,12.92,17.96,12.92,24.53,8.64]),BLACK,.46,131);
        bevel(mirror([-23,7.51,-18.16,11.32,17,11.54,23.12,8.4]),armor,.4,230);
        sides(() => {
          // Sloped glacis, raised ERA cassettes and their recessed fasteners.
          bevel([12.14,.2,24.31,.2,22.71,8.36,18.51,11.42,10.26,9.15],armor,.31,65);
          bevel([16.72,.19,23.38,.19,21.94,7.57,18.56,9.11],trim,.22,42);
          seam([18.07,.83,19.43,6.37,21.8,6.37]);
          for(let i=0;i<6;i++) {
            const x=-20.74+i*6.83;
            panel(x,8.66,6.57,4.1,IRON,.52,.24,15);
            bevel([x+.46,9.12,x+5.49,9.12,x+6.12,11.8,x+1.17,11.8],armor,.17,17);
            rivets(x+1.25,12.09,x+5.92,12.09,4,.15);
            rivets(x+.94,9.52,x+4.99,9.52,2,.16);
            if(apex) box(x+1.47,10.59,3.64,.42,RED);
          }
          tube(-24.64,6.62,7.43,1.88,STEEL);
          tube(-24.53,6.62,2.29,2.12,IRON);
          disc(-22.41,6.62,1.31,INK,STEEL,.29);
          vent(-19.57,4.77,6.48,3.22,9);
          joint(15.48,6.51,1.99,trim);
          rivets(13.13,8.18,18.87,8.18,5);
          hazard(13.98,9.74,4.89,1.41);
          eye(21.32,7.8,.63,GOLD);
        });
        panel(-23.25,-4.42,11.03,8.84,IRON,1.06,.27,21);
        if(m>=2) {
          panel(-22.52,-3.86,9.65,7.72,BLACK,.51);
          for(let j=0;j<4;j++) for(let k=-1;k<=1;k++) {
            const x=-21.04+2.23*j, y=k*2.37;
            panel(x-1,y-1,2,2,IRON,.27,.12);
            disc(x,y,.81,INK,trim,.13);
            disc(x,y,.54,grad(x,y-.5,x,y+.5,STEEL,BLACK,INK));
            wire([x-.54,y,x+.54,y],apex?RED:AMBER,.17);
          }
        } else vent(-21.99,-3.22,8.68,6.44,12);
        panel(-12.09,-6.77,5.37,13.54,armor,.89,.26,28);
        for(let j=0;j<6;j++) box(-11.36,-5.09+j*1.81,.75,1.16,j%2?RED:AMBER);
        if(apex) sides(() => conduit([-20,4.21,-11,4.21,-7,7.99,13.51,7.99],RED,.41));
      }),
      ram:part(14,34,() => {
        sides(() => {
          tube(-6.52,10.53,5.41,1.24,STEEL);
          tube(-6.64,10.53,2.38,1.51,IRON);
          bevel([-4.33,-.36,4.2,-.36,-.17,14.91,-5.32,16.04,-5.63,13.46],IRON,.34,72);
          bevel([1.44,0,4.18,0,-.08,14.86,-2.11,15.16],STEEL,.22,54);
          rivets(-3.18,1,-4.49,13.64,8,.21);
          local(g,.22,1.61,PI/2+.24);
          hazard(0,0,12.78,1.53,8); g.restore();
          for(let j=0;j<5;j++) {
            const y=1.42+j*3, x=3.77-y*.29;
            bevel([x-1,y-1.18,x+2.96,y-.33,x-1.62,y+1.24],m===1?STEEL:SILVER,.23,14);
            wire([x-.76,y-.81,x+2.46,y-.31],CHALK,.16);
            line(g,x-.48,y+.54,x+.64,y-.06,IRON,.15);
          }
          joint(-3.51,10.61,1.08,trim);
        });
      }),
      turret:part(28,22,() => {
        joint(0,0,9.72,IRON);
        panel(-13.42,-6.73,6.14,13.46,BLACK,1.36,.32,49);
        sides(() => {
          panel(-12.88,.33,4.84,5.96,armor,.72,.2,21);
          vent(-12.28,1.13,3.27,4.14,5);
          tube(-8.93,7.88,9.3,.81,trim);
        });
        bevel(mirror([-10.77,5.6,-7.45,8.82,4.55,8.88,10.84,5.38,11.41,1.33]),armor,.46,146);
        sides(() => {
          bevel([-10.43,4.28,8.49,4.55,4.42,8.03,-7.13,7.84],armor,.28,43);
          rivets(-6.85,7.31,4.38,7.47,7);
          wire([-.69,5.54,4.5,5.54,7.32,4.38],apex?BRASS:OXIDE,.77);
          if(apex) conduit([-8.53,3.43,6.01,3.43,9,2.65],RED,.49);
          panel(-5.44,6.37,5.09,4.31,BLACK,.73,.24,19);
          tube(-4.74,8.77,4.74,1.34,armor);
          tube(-1.55,8.77,1.52,1.51,IRON);
          eye(-.94,8.77,.77,m===1?GOLD:RED);
          rivets(-4.82,6.9,-1.18,6.9,3);
          // Armored mantlets stay fixed while the barrels slide through them.
          if(m>1) {
            panel(7.64,.73,4.07,4.8,IRON,.69,.25);
            tube(9.04,3.14,2.68,1.92,armor);
          }
        });
        panel(-8.7,-4.09,15.38,8.18,armor,1.32,.32,57);
        joint(-4.27,0,3.21,trim);
        panel(.27,-2.78,4.87,5.56,IRON,.45,.18,13);
        vent(1.06,-1.94,3.16,3.88,6);
        eye(-7.01,-2.7,.57,RED);
        if(apex) reactor(-4.71,0,3.64,RED);
      }),
      cannon:part(27,6,() => {
        g.translate(-13,0);
        sides(() => {
          tube(3.64,2.09,10.31,.57,SILVER);
          tube(3.45,2.09,7.7,.72,IRON);
          tube(10.39,2.09,.89,.73,trim);
          tube(13.29,2.09,1.1,.63,BLACK);
        });
        barrel(25.76,m===1?2.36:1.78,armor);
        tube(13.8,0,1.51,1.78,trim);
      },16),
      flank:part(15,7,() => {
        tube(-2,0,9.13,1.22,STEEL);
        tube(4.2,0,3,1.69,IRON);
        panel(-7.27,-3.19,8.94,6.38,armor,1.26,.27,21);
        joint(-3.29,0,2.16,trim); eye(.06,0,.83,RED);
        hazard(-6.03,1.97,5.31,.65);
      })
    };
  });
  const howitzer=part(28,5.2,() => {
    panel(-13.58,-2.34,7.86,4.68,BLACK,.88,.22);
    tube(-8.54,0,21.73,1.14,IRON);
    sides(() => {
      tube(-6.82,1.47,20.36,.55,STEEL);
      tube(7.69,1.47,5.61,.68,BLACK);
      wire([-6.52,1.43,12.73,1.43],BRASS,.23);
    });
    for(let j=0;j<9;j++) {
      tube(-12.47+j*1.92,0,1.4,2.2,IRON);
      tube(-12.17+j*1.92,0,.61,2.24,j%2?RED:BRASS);
    }
    conduit([-12.5,0,12.93,0],RED,.46);
  },16);
  function drawLandship(f) {
    const {c,t,m,shadow,lock,vls}=f, p=landship[m], throttle=.25+.75*f.speed;
    for(let s=-1;s<=1;s+=2) {
      // Campaign travel is cumulative in world units. One unit of chassis
      // travel advances the ground run by exactly one world unit in reverse.
      const distance=(s<0?f.trackL:f.trackR)/(f.world?f.scale:1);
      const pitch=2.86, phase=frac(-distance/pitch);
      for(let j=0;j<(m===3?2:1);j++) {
        const y=s*(m===3?13.48+j*5.47:15.23), w=m===3?.715:1;
        put(f,track,0,y,0,1,w);
        if(shadow) continue;
        for(let n=-7;n<=6;n++) {
          const x=(n+phase)*pitch, fold=unit((19.99-abs(x))/1.62);
          if(fold>.01) put(f,cleat,x,y,0,fold,w);
        }
        for(let end=-1;end<=1;end+=2) {
          local(c,end*21.49,y,0,1,w);
          put(f,sprocket,0,0,distance/2.55);
          c.restore();
        }
      }
      if(m===3) for(let end=-1;end<=1;end+=2) {
        const x=end*15, y=s*10.68, X=x+end*(1.28+4.04*lock), Y=s*(16.22+9.27*lock);
        const a=atan2(Y-y,X-x);
        link(f,piston,x,y,X,Y,10,1.04);
        put(f,outrigger,x+2.44*cos(a),y+2.44*sin(a),a);
        put(f,shoe,X,Y,-end*s*(.09+.18*lock),1,s);
        if(!shadow && lock>.78) {
          const q=unit((lock-.78)/.22), burst=4*q*(1-q);
          led(f,X,Y,4,RED,lock*.7);
          if(burst>0) {
            blit(c,dust,X+end*2*q,Y+s*3.3*q,a,2+q*5,3.2+q*6,burst*.87);
            sparks(c,X,Y+s*2.31,7,t+end+s*.41,AMBER,9,burst);
          }
        }
      }
      if(!shadow) for(let j=0;j<5;j++) {
        const q=frac(t*1.04+j/5+.13*s), r=1.94+q*(3.74+3*throttle);
        blit(c,smoke,-23.8-(6.2+13*throttle)*q,s*(6.66+q*2.2)+q*sin(4*t+j),
          q*2,r*1.32,r,(1-q)*.79*throttle);
      }
    }
    put(f,p.ram,25.04,0); put(f,p.deck,0,0,0,1,1,true);
    for(let s=-1;s<=1;s+=2) {
      lamp(f,26,s*8,s*.1);
      if(m<2) continue;
      local(c,2,s*13.58,clamp(wrap(f.sec),-.52,.52)+s*.29);
      put(f,p.flank,2.8-f.flankKick,0);
      exhaustIfLit(f,10,0,0,16+pulse(t*35)*6,8,f.flankKick,true);
      c.restore();
    }
    if(!shadow && m>=2 && vls>0) {
      for(let j=0;j<4;j++) for(let n=-1;n<=1;n++)
        glow(c,-21.04+2.23*j,n*2.37,2.04,HOT,vls*(.56+.4*pulse(17*t+j+n)));
      for(let s=-1;s<=1;s+=2) {
        const x=s<0?-21.04:-16.58, y=s*2.37;
        for(let j=0;j<4;j++) {
          const q=frac(t*2.34+j*.25);
          blit(c,smoke,x-q*9,y+s*q*5,t+s*q,1+4*q,1.2+3*q,vls*(1-q)*.86);
        }
        exhaust(c,x,y,PI+s*.48,6+6*vls,4.28,vls,true);
        flare(c,x,y,4.8,GOLD,vls);
      }
    }
    local(c,1.76,0,f.aim);
    for(let j=0;j<(m===1?1:2);j++) {
      const y=m===1?0:j?3.14:-3.14, k=m===1?max(f.kick,f.kickL):j?f.kickR:f.kickL;
      const x=21.52-k*3.14;
      put(f,p.cannon,x,y);
      if(!shadow && k>.005) muzzle(c,x+12.76,y,0,8.87,k,t+j,GOLD);
    }
    put(f,p.turret,0,0,0,1,1,true);
    if(m===3) {
      const power=max(lock,f.charge);
      put(f,howitzer,14.86,0,0,1.16,1);
      if(!shadow) {
        led(f,-4.71,0,5.97,RED,.63+power*.51);
        glow(c,8,0,11,RED,.26+.47*power,2.43);
        for(let j=0;j<9;j++) glow(c,.78+j*1.92,0,2.61,j%2?RED:CYAN,power*beat(t*2-j*.09,.41),3.25);
        for(let s=-1;s<=1;s+=2) bolt(c,-2,1.54*s,23,1.54*s,t+s,CYAN,.25+.14*power,.19+.78*power);
      }
    }
    c.restore();
  }

  // ── Archangel. Folded foil facets are baked in the same light as the bus.
  function blanket(x,y,w,h) {
    panel(x,y,w,h,'#b67621',.29,.15);
    const foil=['#64320b','#8e5112','#fed067','#ffd584','#a76518','#ffea98','#c08734'];
    for(let j=0;j<3;j++) for(let i=0;i<6;i++) {
      const u=x+.18+i*(w-.36)/6, v=y+.19+j*(h-.38)/3;
      const U=u+(w-.36)/6, V=v+(h-.38)/3;
      const a=u+(.16+.68*rnd())*(U-u), b=v+(.16+.68*rnd())*(V-v);
      poly([u,v,U,v,a,b],foil[floor(rnd()*7)]);
      poly([u,v,u,V,a,b],foil[floor(rnd()*7)]);
      poly([u,V,U,V,a,b],foil[floor(rnd()*7)]);
      poly([U,v,U,V,a,b],foil[floor(rnd()*7)]);
      wire([u,v,a,b,U,V],'#fff1af8b',.069);
    }
    wire([x+.23,y+h-.33,x+w-.23,y+h-.33],GOLD,.12);
  }
  const solarSweep=detail(3,11,() => {
    sides(() => poly([-.56,.96,.91,.96,1.45,5.02,-.02,5.02],
      grad(-.32,1.1,1.22,1.1,'#9ecaff00','#b8e7ff65','#fffce9ef','#c3ebff63','#aecbff00')));
  },20);
  const drum=detail(10,10,() => {
    disc(0,0,4.72,grad(-3,-4,3,4,SILVER,IRON,BLACK),INK,.24);
    disc(0,0,4.24,BLACK,BRASS,.2);
    radial(10,i => {
      disc(3.23,0,.89,INK,STEEL,.13);
      disc(3.23,0,.66,rad(3.02,-.22,.94,WHITE,SILVER,IRON,BLACK));
      disc(3.2,-.08,.22,WHITE);
      if(i%2===0) ring(g,0,0,4.43,GOLD,.22,-.12,.12);
    });
    joint(0,0,2.1,STEEL);
    eye(0,0,.91,VIOLET);
  },20);
  const orbital=variants(m => {
    const apex=m===3, trim=m===1?STEEL:BRASS, tiles=m+1, pitch=18.6/tiles;
    return {
      array:part(25,12,() => {
        tube(-12.17,0,24.13,.72,STEEL);
        joint(-10.54,0,1.39,trim);
        sides(() => {
          tube(-10.44,1.44,21.72,.31,STEEL);
          for(let j=0;j<5;j++) {
            const x=-10.34+4.21*j;
            wire([x,1.36,x+2.11,.13,x+4.21,1.36],SILVER,.27);
          }
          for(let i=0;i<tiles;i++) {
            const x=-7.38+i*pitch, w=pitch-.36;
            panel(x-.17,.47,pitch-.03,5.01,BRASS,.27,.13);
            box(x,.8,w,4.35,'#070f2b');
            box(x+.11,.91,w-.22,4.13,grad(x,.79,x+w,5.14,
              '#152a63','#284b99','#121e4e','#28377c','#102955'));
            for(let j=1;j<7;j++) box(x+j*w/7,.91,.061,4.13,'#accbff97');
            for(let j=1;j<4;j++) box(x+.11,.91+j*1.03,w-.22,.077,j===2?SILVER:'#040d24');
            wire([x+.08,.88,x+w-.12,.88,x+w-.12,5.03],SILVER,.1);
            tube(x-.24,3.02,.31,.87,BRASS);
            rivets(x+.37,5.29,x+w-.46,5.29,3,.09);
          }
          tube(-8.34,.36,19.63,.19,trim);
          tube(10.72,.29,1.42,.48,IRON);
          box(11.91,.03,.27,.52,SILVER);
        });
      },17),
      bus:part(36,22,() => {
        sides(() => {
          for(let j=0;j<6;j++) panel(-15.43+j*1.49,2.54,1.26,6.7-j*.36,STEEL,.16,.11);
          tube(-15.76,5.21,27.92,.59,STEEL);
          tube(-11.72,8.47,20.73,.42,trim);
          for(let j=0;j<5;j++) {
            const x=-11.43+j*4;
            wire([x,8.41,x+2,5.21,x+4,8.41],SILVER,.34);
          }
          blanket(-5.33,6.22,9.77,3.43);
          joint(6.49,7.16,1.59,trim);
        });
        bevel(mirror([-16.77,3.15,-10.96,6.84,-5.21,7.63,4.88,7.35,13.2,4.44,16.54,2.21]),
          '#222d3c',.39,154);
        sides(s => {
          bevel([-14.26,2.63,-10.22,5.84,5.29,6.67,11.46,3.72,7.96,2.51],BLACK,.24,42);
          wire([-11.36,3.84,-4.62,7.33,4.54,6.89,11.42,3.57],trim,.49);
          blanket(-10.73,4.42,5.93,2.54);
          blanket(6.22,2.19,5.33,2.51);
          tube(10.23,1.78,5.79,.74,STEEL);
          eye(13.97,1.8,.67,s>0?CYAN:GOLD);
          // Offset dish, feedhorn and three titanium stays.
          local(g,-13.89,5.02,.36,1,.74);
          disc(0,0,3.09,rad(.73,.78,3.98,INK,IRON,STEEL,SILVER),INK,.25);
          ring(g,0,0,2.79,CHALK,.19);
          radial(3,() => wire([.27,0,2.69,0],SILVER,.16));
          joint(.12,0,.84,BRASS);
          g.restore();
        });
        blanket(-16.07,-2.06,4.72,4.12);
        tube(8.33,0,8.79,1.41,trim);
        tube(14.72,0,2.54,1.78,BLACK);
        eye(16.22,0,1.12,VIOLET);
        disc(-7.89,0,5.17,INK,STEEL,.31);
        reactor(2,0,apex?6.32:5.41,VIOLET,trim);
        if(apex) {
          local(g,2,0);
          radial(6,i => {
            poly([0,0,3.51,-2.03,3.51,2.03],i%2?'#b889fc':'#5945b7',GOLD,.13);
            wire([2.29,-1.33,2.29,1.33],ICE,.12);
          });
          disc(0,0,3.8,rad(-.56,-.86,4,WHITE,'#eaceffb2','#bc55ff00'));
          g.restore();
        }
      },14),
      mirror:part(15,9,() => {
        tube(-7.06,0,10.97,.84,STEEL);
        joint(-5.77,0,1.24,BRASS);
        bevel([-4.32,0,-1.83,-2.89,4.56,-4.13,7.11,0,4.56,4.13,-1.83,2.89],BRASS,.24,28);
        poly([-3.52,0,-1.5,-2.42,4.28,-3.57,6.51,0,4.28,3.57,-1.5,2.42],
          grad(-1,-2,4,3,'#411c66','#9950e4','#fff8e5','#c3a6ff','#7040a9','#362960'),GOLD,.22);
        sides(() => {
          wire([-3.38,0,2.19,1.53,4.19,3.37],GOLD,.17);
          wire([-1.28,2.24,2.19,1.53,6.23,0],ICE,.14);
          line(g,4.27,3.61,6.48,.19,CHALK,.21);
        });
        wire([-3.36,0,6.31,0],GOLD,.29);
        eye(2.24,0,.79,VIOLET);
      },17)
    };
  });
  function drawSatellite(f) {
    const {c,m,t,charge,shadow}=f, p=orbital[m], open=charge*charge*(3-2*charge);
    for(let s=-1;s<=1;s+=2) {
      const count=m===3?2:1;
      for(let j=0;j<count;j++) {
        const d=count===2?(j?1:-1):0;
        const a=s*(PI/2-d*(.32+.065*open)+.041*sin(t*.83)+.09*(1-f.enter));
        const reach=m===1?.85:m===2?1:.92;
        local(c,d*6.47,s*6.13,a,reach,.89+.1*open+.05*sin(t*.74));
        put(f,p.array,10.61,0);
        if(!shadow) {
          const q=frac(t*.207+.11*s+.047*d), u=q*18.6;
          const k=sin(PI*q)**2;
          add(c,.74*k);
          blit(c,solarSweep,3.23+u,0,0,min(1,u/1.46,(18.6-u)/1.46),1);
          c.restore();
          glow(c,3.23+u,0,2.48,ICE,.32*k,6.29);
          const puff=beat(t*.52+j*.43+s*.23,.13);
          if(puff>0) {
            exhaust(c,22.63,0,0,2.7+3*puff,1.73,puff*.68);
            blit(c,smoke,24.14+2*(1-puff),0,0,2.17,1.17,puff*.56);
          }
        }
        c.restore();
      }
    }
    put(f,p.bus,0,0,0,1,1,true);
    if(shadow && m===1) return;
    if(!shadow) {
      // The Geneva-like index dwells between slots while the carrier revolves.
      const step=t*.94, q=unit((frac(step)-.53)/.47);
      put(f,drum,-7.89,0,t*.19+(floor(step)+q*q*(3-2*q))*TAU/10);
    }
    if(m>=2) for(let s=-1;s<=1;s+=2) for(let j=0;j<(m===3?2:1);j++) {
      const d=j?-1:1, a=s*(.18+.53*open+.045*sin(t*.97+j));
      const x=j?-9.3:9.52, y=s*3.65, reach=.69+.31*open;
      local(c,x,y,d*a,d,1);
      put(f,p.mirror,5.77*reach,0,0,reach,.47+.53*open);
      c.restore();
      if(!shadow) {
        const u=x+d*8.01*reach*cos(a), v=y+8.01*reach*sin(a);
        led(f,u,v,3.02,VIOLET,.48+open*.52);
        if(open>.04) laser(c,u,v,2,0,j?GOLD:VIOLET,.21+.1*open,open*.81);
      }
    }
    if(!shadow) {
      flare(c,2,0,4.47+m+charge*3.61,VIOLET,.54+.37*charge);
      add(c,.73);
      for(let i=0;i<m+1;i++) {
        const a=t*1.29+TAU*i/(m+1);
        ring(c,2,0,4.23+.48*m,i%2?GOLD:ICE,.24,a,a+.72);
      }
      c.restore();
    }
  }

  // ── Titan-X. Feet track the pelvis heading, shoulders turn on the waist ring.
  function titanPose(f) {
    const {walk,speed,tuck,t,hot}=f, march=speed*(1-tuck);
    const support=cos(walk-.29*TAU), drive=cos(walk-.04*TAU)*march;
    const heave=march*support*support+.17*(1-speed)*pulse(t*2.14);
    f.shift=-.9*support*march;
    f.torsoScale=1+.025*heave;
    f.torsoAim=f.aim-.06*drive;
    f.chestX=-.26*max(f.kick,f.aux)-.35*tuck;
    for(let j=0;j<2;j++) {
      const s=j?1:-1, leg=f.legs[j], u=frac((walk+(s>0?PI:0))/TAU);
      const sw=max(0,(u-.58)/.42), lift=sin(sw*PI)*march;
      const footX=u<.58?9.2-16*(u/.58):-6.8+16*sw*sw*(3-2*sw);
      const idleX=s<0?3.5:-3.2, x=idleX+(footX-idleX)*speed;
      leg.s=s; leg.u=u; leg.lift=lift;
      leg.x=x+(-1.35*s-x)*tuck;
      leg.y=s*(5.8-.2*speed-1.03*tuck);
      leg.toe=s*.10*(1-speed)*(1-tuck);
      // The arm opposing the advancing knee leads, with recoil taken first
      // at the receiver and then by the elbow and shoulder suspension.
      const k=s>0?f.kick:f.aux;
      leg.sx=-3.16+.33*s*drive-.19*k;
      leg.sy=s*(10.52+.78*hot);
      leg.ex=6.38+s*(1.06*drive+.78*(1-speed)*(1-tuck))-.53*k-1.28*tuck;
      leg.ey=s*(13.36+1.11*hot+.48*lift+.73*tuck);
      leg.gunA=-s*(.103+.035*hot)+.039*drive;
      leg.tip=13.51-1.47*k;
      leg.podA=s*(.09+.67*hot);
    }
  }
  const titan = variants(m => {
    const apex=m===3, armor=m===1?'#5b6b77':m===2?'#426580':'#202a3a';
    const trim=apex?'#dba951':m===1?'#9daeb2':'#a6c1cf', inlay=apex?BRASS:IRON;
    return {
      foot:walkerPart(12.8,7.6,() => {
        bevel(mirror([-4.81,1.57,-2.71,3.16,3.37,3.39,5.36,2.14]),BLACK,.28,15);
        panel(-5.14,-1.96,3.72,3.92,IRON,.72,.22,17);
        sides(() => {
          tube(-4.73,1.29,4.7,.51,STEEL);
          for(let j=0;j<5;j++) panel(-2.66+j*.91,2.49,.68,.99,BLACK,.12,.09);
          tube(1.12,1.61,3.22,1.28,IRON);
          bevel([1.82,.21,5.46,.26,6.1,1.11,5.72,2.44,4.38,3.14,1.37,3.09],armor,.22,18);
          seam([4.15,.58,4.64,1.64,4.13,2.71]);
          if(apex) conduit([5.27,.73,5.64,1.26,5.29,2.21],CYAN,.29);
          else wire([5.27,.73,5.64,1.26,5.29,2.21],trim,.36);
        });
        bevel(mirror([-3.06,1.56,-1.29,2.92,1.18,2.93,2.91,1.71]),armor,.22,21);
        joint(-.17,0,2.24,trim);
        sides(() => rivets(-1.09,2.38,1.09,2.38,3));
      }),
      shin:part(12,5.6,() => {
        tube(-5.71,0,11.43,1.51,SILVER);
        tube(-5.66,0,4.6,1.98,BLACK);
        tube(-2.37,0,.83,2.02,trim);
        sides(() => {
          tube(-4.78,1.99,9.93,.41,STEEL);
          panel(-5.64,1.48,3.56,1.15,armor,.31,.14);
          if(apex) wire([-5.19,1.99,-2.45,1.99],CYAN,.26);
        });
        bevel(mirror([-.15,1.43,1.47,2.52,4.94,2.37,5.76,.94]),armor,.27,21);
        vent(1.83,-1.34,2.39,2.68,4);
      },16),
      thigh:walkerPart(13,6.3,() => {
        tube(-6.16,0,12.34,2.34,IRON);
        bevel(mirror([-6,1.78,-4.67,2.91,.38,2.91,5.82,1.82]),armor,.26,33);
        panel(-4.61,-2.13,6.77,4.26,BLACK,.72,.2);
        vent(-3.82,-1.48,4.82,2.96,6);
        sides(() => {
          tube(2.07,1.18,3.98,.78,trim);
          wire([-4.36,2.48,.16,2.48,3.91,1.73],apex?CYAN:trim,.31);
        });
      }),
      knee:walkerPart(7.3,6.8,() => {
        bevel(mirror([-3.31,1.77,-1.73,3.11,1.4,2.84,3.39,1.29,3.39,0]),inlay,.24,12);
        bevel(mirror([-2.11,1.42,-.61,2.51,1.07,2.32,3.16,.86]),armor,.24,18);
        wire([.96,-1.94,2.37,0,.96,1.94],apex?CYAN:trim,.42);
        joint(-1.28,0,1.23,STEEL);
      }),
      pelvis:walkerPart(12,15,() => {
        bevel(mirror([-5.55,2.76,-3.18,6.71,1.34,7.02,4.71,3.02]),BLACK,.31,24);
        sides(() => {
          panel(-3.27,2.47,6.62,4.77,armor,.88,.29,20);
          joint(0,4.4,2.51,trim);
          rivets(-1.76,6.62,1.74,6.62,4);
        });
        joint(0,0,4.97,STEEL);
        ring(g,0,0,3.88,inlay,.42);
      }),
      torso:part(23,20,() => {
        // Broad crossmember feeds the arms. The forward taper leaves both
        // knee guards and the split toes visible below the chest.
        bevel(mirror([-9.38,3.1,-5.08,8.18,-1.78,9.41,3.28,6.24,7.23,2.51]),BLACK,.35,39);
        sides(() => {
          joint(-2.02,7.26,2.51,trim);
          tube(-10.84,3.86,10.76,2.21,IRON);
          tube(-11.22,3.86,2.42,2.25,trim);
          tube(-11.31,3.86,.96,1.87,BLACK);
          box(-11.26,2.41,.43,2.9,CYAN);
          bevel([-9.47,1.84,-9.1,5.92,-4.58,6.36,-2.51,4.94,-4.39,1.41],armor,.25,27);
          vent(-8.63,2.49,3.37,2.85,5);
          wire([-9.01,5.76,-5.29,6.04],trim,.42);
          bevel([-5.93,3.09,-4.26,6.22,-.19,8.58,4.28,5.31,6.63,2.51,2.59,1.2],armor,.31,35);
          bevel([-3.69,5.77,-.27,7.72,3.78,4.83,4.66,3.21,1.44,3.62],inlay,.19,11);
          conduit([-2.56,5.59,-.31,6.84,2.94,4.64],apex?CYAN:trim,.38);
          rivets(-2.21,6.94,-.46,7.93,3);
        });
        bevel(mirror([-8.53,1.37,-4.64,3.78,.72,4.48,5.17,2.52,6.47,0]),armor,.31,38);
        if(apex) {
          reactor(-1.85,0,3.82,CYAN);
          sides(() => tube(-6.68,3.27,2.62,.58,BRASS));
        } else {
          panel(-7.64,-1.49,5.24,2.98,IRON,.58,.19,15);
          vent(-7.03,-.93,3.83,1.86,6);
          sides(() => {
            bevel([-5.96,1.87,-2.38,3.39,1.26,3.23,2.95,1.39,-.25,1.44],armor,.19,13);
            wire([-4.8,2.14,-1.89,2.82,.72,2.62],trim,.31);
          });
          if(m===2) reactor(-.07,0,2.38,CYAN,trim);
          else { joint(-.06,0,2.13,trim); eye(.14,0,.91,CYAN); }
        }
      },16),
      breast:part(9.5,4.3,() => {
        bevel([-4.56,-1.67,2.65,-1.67,4.46,-.14,3.27,1.87,-2.93,1.52,-4.56,.7],armor,.24,22);
        wire([-4.07,-1.16,2.47,-1.16,3.86,-.04],trim,.46);
        conduit([-2.99,.74,1.54,1.14,2.77,.31],CYAN,.3);
        rivets(-2.89,-.37,.23,-.37,4);
      },17),
      helm:part(9,8.6,() => {
        bevel(mirror([-4.17,1.74,-2.69,3.41,.79,3.62,3.96,1.67,4.29,0]),BLACK,.29,19);
        sides(() => {
          bevel([-3.76,1.29,-3.36,3.23,-.72,4.01,1.97,2.89,2.81,1.27],armor,.19,12);
          joint(-1.71,2.86,.97,trim);
          wire([-.41,3.34,1.79,2.43],trim,.34);
        });
        bevel(mirror([-3.92,1.07,-2.18,2.26,.34,2.56,2.63,1.14,2.91,0]),armor,.24,26);
        panel(-3.19,-.86,3.84,1.72,inlay,.43,.16,7);
        seam([-2.58,0,-.17,0]);
        const visor=[.76,-2.76,2.63,-1.32,3.12,0,2.63,1.32,.76,2.76];
        wire(visor,INK,1.76); conduit(visor,CYAN,.8);
        wire([2.51,-1.22,3,0,2.51,1.22],ICE,.38);
      },19),
      mount:walkerPart(8,7.7,() => {
        panel(-3.84,-3.47,7.68,6.94,BLACK,1.36,.26,15);
        sides(() => tube(-3.28,2.33,6.56,.91,STEEL));
        joint(0,0,3.28,trim);
      }),
      shoulder:part(14.8,12.4,() => {
        if(apex) {
          bevel([-7.12,5.88,-5.89,-2.31,1.8,-3.08,5.91,.83,1.02,4.47],BLACK,.29,29);
          wire([-6.48,5.14,.87,3.94,4.91,1.02],trim,.63);
        }
        bevel([-6.47,-1.81,-3.71,-4.32,2.15,-4.02,5.63,-1.32,4.39,2.76,.53,4.48,-4.41,4.48,-6.61,2.54],
          armor,.36,41);
        bevel([-5.86,-.96,-3.69,-3.79,.27,-3.39,2.59,-1.96,2.02,2.16,-3.64,3.76,-5.78,1.62],apex?BLACK:IRON,.22,17);
        bevel([.61,-3.57,3.23,-3.13,5.23,-1.24,4.02,2.44,.31,3.94,1.65,.4],armor,.21,22);
        wire([-4.64,3.45,.23,3.45,3.63,2.12,4.79,-1.19],trim,.52);
        rivets(2.48,-2.43,4.29,-1.13,3,.16);
        if(m===1) {
          vent(-4.27,-2.11,4.35,4.13,6);
          wire([1.54,-2.71,2.82,-.47,1.58,2.32],CHALK,.66);
          hazard(-3.36,2.29,4.33,.76,4);
        } else {
          for(let j=0;j<3;j++) {
            const x=-5.28+j*1.91;
            bevel([x,-1.87,x+1.74,-2.36,x+2.61,2.37,x+.83,2.96],armor,.16,8);
            wire([x+.73,2.14,x+2.29,1.67],trim,.28);
          }
          panel(-4.49,3.27,5.21,1.43,apex?BRASS:STEEL,.37,.15,12);
          hazard(-3.85,3.54,4.07,.89,4);
          hexPath(g,3.16,.34,1.42,PI/6); finish(INK,trim,.21);
          eye(3.16,.34,.79,CYAN);
          conduit([-3.51,-3.39,.53,-3.17,1.89,-2.41],CYAN,.29);
        }
      },16),
      humerus:walkerPart(11,6.1,() => {
        tube(-5.23,0,10.45,1.91,IRON);
        sides(() => {
          tube(-4.97,1.86,9.65,.69,SILVER);
          tube(-5.08,1.86,5.82,.83,BLACK);
        });
        bevel(mirror([-4.59,2,-3.31,2.84,1.73,2.84,3.81,1.67,4.44,0]),armor,.26,27);
        panel(-3.63,-1.75,5.98,3.5,inlay,.59,.19,10);
        vent(-2.74,-1.13,4.28,2.26,5);
        sides(() => {
          rivets(-2.37,2.21,1.41,2.21,4,.15);
          if(apex) wire([-1.33,1.55,1.94,1.55,3.29,.76],CYAN,.33);
        });
      }),
      elbow:walkerPart(5.9,5.9,() => {
        joint(0,0,2.76,trim);
        radial(6,() => rivets(2.22,0,2.22,0,1,.19));
        ring(g,0,0,1.83,apex?CYAN:BLACK,.26);
      }),
      gauntlet:walkerPart(10,7.7,() => {
        bevel(mirror([-4.49,1.82,-1.93,3.37,3.14,3.08,4.64,1.71]),IRON,.26,21);
        bevel(mirror([-2.36,1.88,.17,2.88,3.68,2.61,4.23,1.29]),armor,.21,21);
        sides(() => {
          tube(-1.67,2.65,4.83,.48,trim);
          rivets(-.11,1.85,2.96,1.85,4);
        });
        if(apex) {
          panel(-2.51,2.29,6.5,1.29,BRASS,.32,.13);
          conduit([-1.94,2.91,3.41,2.91],CYAN,.5);
          wire([1.12,-1.21,2.47,0,1.12,1.21],trim,.58);
        } else hazard(-.92,-.81,4.41,1.62,4);
      }),
      rotary:part(14.4,6.3,() => {
        tube(-6.97,0,8.13,2.92,BLACK);
        for(let j=-2;j<=2;j++) tube(-2.73,j*.96,9.7,.46,j%2?STEEL:IRON);
        for(let j=0;j<3;j++) {
          const x=-1.92+3.76*j;
          tube(x,0,1.03,2.76,trim);
          tube(x+.34,0,.32,2.82,BLACK);
        }
        sides(() => conduit([-.79,1.54,1.46,1.54],CYAN,.29));
        if(apex) conduit([-.64,0,6.39,0],CYAN,.27);
      },17)
    };
  });
  const fist = part(10,8.6,() => {
    panel(-4.74,-3.52,7.81,7.04,BLACK,1,.27,23);
    for(let j=-1;j<=1;j++) {
      tube(-3.86,j*2.36,6.94,.97,STEEL);
      panel(.1,j*2.47-1.12,4.46,2.24,STEEL,.55,.21,8);
      seam([2.87,j*2.47-.86,2.87,j*2.47+.86]);
    }
    panel(-3.9,-3.12,4.37,6.24,IRON,.83,.22,19);
    joint(-1.8,0,1.74);
    hazard(-3.47,2.02,3.37,.69,3);
  },16);
  function drawTitan(f) {
    const {c,t,m,shadow,hot,shift,tuck,charge}=f, p=titan[m];
    for(let j=0;j<2;j++) {
      const leg=f.legs[j], {s,x,y,lift}=leg;
      const hipY=s*4.4+shift, kx=x*.36+3.35+3.35*lift-.78*tuck, ky=s*5.7+.39*shift;
      plantFoot(f,p.foot,leg,leg.toe,1+.16*lift-.17*tuck,.09);
      link(f,p.shin,x-1.78,y,kx+1.71,ky,11.25);
      link(f,p.thigh,-1.98,hipY,kx+1.88,ky,12.04);
      put(f,p.knee,kx,ky,s*.035,.86+.14*lift-.09*tuck);
    }
    put(f,p.pelvis,0,shift);
    local(c,f.chestX,shift,f.torsoAim,f.torsoScale);
    for(let j=0;j<2;j++) {
      const {s,sx,sy,ex,ey,gunA,tip}=f.legs[j], k=s>0?f.kick:f.aux;
      const plume=1.32+17.6*tuck+pulse(t*28+s)*(.73+1.44*tuck);
      exhaustIfLit(f,-11.16,s*3.86,PI+s*.12,plume,3.77+1.37*tuck,.17+.83*tuck);
      if(f.leap && !shadow) {
        exhaust(c,-11.16,s*3.86,PI+s*.12,plume*.74,2.51,tuck);
        flare(c,-11.16,s*3.86,4.32,ICE,tuck);
      }
      put(f,p.mount,sx,sy-s*2.65);
      link(f,p.humerus,sx,sy,ex,ey,9.02);
      local(c,ex,ey,gunA,1,s);
      if(m===1 && s<0) put(f,fist,9.46+.31*sin(t*2.14),0);
      else put(f,p.rotary,tip-6.97,0);
      put(f,p.gauntlet,2.54,0,0,.88,1);
      put(f,p.elbow,0,0,.36*k,.86);
      if(!shadow && (m>1 || s>0)) {
        const spin=sin(t*51+s)*1.53;
        led(f,tip,spin,3.02,CYAN,.37+.56*k);
        if(k>.01) muzzle(c,tip,spin,0,5.42,k,t,CYAN);
        if(m===3) {
          led(f,4.18,2.91,3.11,CYAN,.51+hot*.49);
          const arc=max(hot,clamp(f.slash*5));
          if(arc>.01 && s>0) {
            laser(c,5.54,2.91,15.2,4.03,CYAN,.77,arc);
            bolt(c,5.54,2.91,15.2,4.03,t,ICE,.26,arc);
          }
        }
      }
      c.restore();
    }
    put(f,p.torso,0,0,0,1,1,true);
    for(let j=0;j<2;j++) {
      const {s,sx,sy,podA}=f.legs[j], scale=m===1?.89:m===2?1:1.09;
      put(f,p.shoulder,sx,sy,s*.042,scale,s*scale);
      if(m>=2) {
        local(c,sx-3.12,sy+s*.63,podA);
        put(f,pod,2.57,0,0,.63);
        c.restore();
        led(f,sx+3.17*scale,sy+s*.47,2.84,CYAN,.5+.45*f.shield);
      }
      if(m===3) {
        local(c,-6.36,s*3.27,s*.73*charge,1,s);
        put(f,p.breast,4.38,-1.54);
        c.restore();
        if(hot && !shadow) bolt(c,-1.86,0,sx+3.42,sy+s*.47,t+s,CYAN,.38,.78*hot);
      }
    }
    put(f,p.helm,5.54,0,0,1,1,true);
    if(!shadow) {
      const scan=sin(t*2.61)*1.93;
      led(f,8.63-.56*abs(scan),scan,3.15,CYAN); lamp(f,8.94,0,0);
      if(m===3) flare(c,-1.85,0,3.12+3.56*charge,CYAN,.14+.74*charge);
    }
    c.restore();
  }

  // ── Hive-Mind. The load-bearing hexagon, launch mouths and relay towers
  // keep their heading. Only the independently suspended capacitors turn.
  function capacitor(r,w,trim,ports) {
    return part(2*r+1,2*r+1,() => {
      const pitch=TAU/ports;
      ring(g,0,0,r-w/2,INK,w);
      ring(g,0,0,r-.21,trim,.27);
      ring(g,0,0,r-w+.17,STEEL,.22);
      radial(ports,() => {
        const x=r-w*.52;
        ring(g,0,0,x,IRON,w*.69,-pitch*.42,pitch*.42);
        ring(g,0,0,x+.32,STEEL,w*.21,-pitch*.39,pitch*.39);
        ring(g,0,0,x-.21,BLACK,w*.42,-pitch*.33,pitch*.33);
        ring(g,0,0,x-.23,GREEN,w*.24,-pitch*.29,pitch*.29);
        ring(g,0,0,x-.23,MINT,w*.1,-pitch*.19,pitch*.19);
        local(g,0,0,pitch*.5);
        panel(r-w+.19,-.61,w-.38,1.22,trim,.21,.13);
        rivets(x,-.27,x,.27,2,.11);
        g.restore();
      });
    },16);
  }
  const iris=detail(6.6,6.6,() => {
    disc(0,0,3.13,rad(0,0,3.13,GREEN,'#163235',INK),STEEL,.16);
    radial(6,() => {
      bevel([.59,-.69,1.33,-2.36,2.47,-1.31,2.84,.1,1.28,.82],IRON,.13);
      wire([1.42,-2.13,2.4,-1.12,2.56,-.41],MINT,.19);
    });
    ring(g,0,0,1.09,GREEN,.22);
  },19);
  const repairDish=detail(8,8,() => {
    disc(0,0,3.62,grad(-3,-3,3,3,SILVER,IRON,BLACK),INK,.25);
    disc(0,0,3.11,rad(.49,.49,3.48,BLACK,'#285359',GREEN,INK),BRASS,.16);
    radial(8,() => wire([.73,0,2.76,0],STEEL,.19));
    ring(g,0,0,2.11,MINT,.19);
    eye(0,0,1.24,GOLD);
  },17);
  const hive=variants(m => {
    const r=18+2*m, rim=r*.866, bayR=rim-3.62, apex=m===3;
    const armor=m===1?'#344553':m===2?'#263c48':'#1d293c', trim=apex?BRASS:STEEL;
    return {
      base:part(54,46,() => {
        hexPath(g,0,0,r); finish(grad(-7,-rim,7,rim,IRON,BLACK,INK),INK,.63);
        hexPath(g,0,0,r-.63); finish(null,trim,.41);
        disc(0,0,rim-6.29,rad(0,0,rim-6.29,INK,'#115548',INK),BLACK,.27);
        radial(6,j => {
          const wing=r*.5;
          bevel([rim-6.1,-wing*.62,rim-1,-wing+.56,rim-.19,-wing+1.53,rim-.19,wing-1.53,
            rim-1,wing-.56,rim-6.1,wing*.62,rim-7.09,3.67,rim-7.09,-3.67],armor,.27,42);
          bevel([rim-5.46,-6.94,rim-1.11,-8.48,rim-1.11,-4.44,rim-3,-3.36,rim-5.91,-4.32],BLACK,.19,12);
          vent(rim-4.66,-6.82,2.82,2.06,4);
          wire([rim-1.2,4.7,rim-1.2,7.44,rim-4.09,6.11],trim,.28);
          rivets(rim-.63,-6.38,rim-.63,6.38,7,.13);
          // Six stationary iris wells, two secured behind armor on Mk I.
          hexPath(g,bayR,0,3.78,PI/6); finish(INK,trim,.24);
          disc(bayR,0,3.14,rad(bayR,0,3.14,MINT,GREEN,INK),BLACK,.19);
          if(m===1 && j%3===1) {
            panel(bayR-2.64,-2.71,5.28,5.42,BLACK,.98,.26);
            vent(bayR-1.94,-1.83,3.88,3.66,5);
            wire([bayR-1.83,2.18,bayR+1.83,2.18],GREEN,.29);
          }
        },PI/6);
        radial(6,j => {
          const nose=j===0?2.13:j===3?.12:1.03;
          bevel([r-8.18,0,r-5.92,-2.44,r-1.61,-2.12,r+nose,0,r-1.61,2.12,r-5.92,2.44],armor,.31,19);
          bevel([r-7.52,0,r-4.9,-1.33,r-.31,0,r-4.9,1.33],BLACK,.16);
          wire([r-5.51,-.79,r-2.33,0,r-5.51,.79],apex?GOLD:CYAN,.26);
          if(j===0) {
            eye(r-.39,0,1.13,MINT);
            sides(() => wire([r-5.37,1.86,r-1.46,1.57,r+1.21,.22],MINT,.27));
          }
        });
        sides(() => {
          bevel([-r+.31,.34,-r+5.98,1.88,-r+4.33,6.01,-r+.31,5.43,-r-1.16,3.34],BLACK,.29,18);
          tube(-r-.94,3.32,4,1.18,IRON);
          box(-r-.95,2.51,.47,1.62,GREEN);
        });
      }),
      outer:capacitor(rim-6.97,2.79,trim,12),
      core:part(16,16,() => {
        const core=m===1?6.79:m===2?5.52:4.58;
        reactor(0,0,core,GREEN,trim);
        if(m>=2) {
          hexPath(g,0,0,core*.66,PI/6); finish(INK,trim,.21);
          radial(6,j => {
            poly([0,0,core*.46,-core*.26,core*.46,core*.26],
              j%2?'#279782':'#61e9c9',BLACK,.11);
          });
          eye(0,0,core*.29,apex?ICE:GOLD);
          if(apex) ring(g,0,0,core*.62,MINT,.29);
        }
      },21),
      vane:part(9,6,() => {
        bevel([-4.13,-1.09,-.92,-2.34,3.28,-1.33,4.17,0,3.28,1.33,-.92,2.34,-4.13,1.09],
          BLACK,.23,21);
        tube(-3.12,0,6.37,1.24,trim);
        for(let j=0;j<4;j++) tube(-2.84+1.19*j,0,.71,1.68,IRON);
        eye(2.61,0,1.13,CYAN);
      },16)
    };
  });
  const middle=capacitor(9.13,2.33,STEEL,9), inner=capacitor(6.57,1.73,BRASS,6);
  function drawHive(f) {
    const {c,t,m,shadow,launch}=f, p=hive[m], r=18+2*m, bayR=r*.866-3.62;
    const bk=clamp(f.bank,-.5,.5), ab=abs(bk), power=max(f.charge,launch);
    if(!shadow) {
      // The projected field stays below the hull even when it rolls.
      local(c,0,3.19+.43*sin(2*t),0,1,.9);
      const q=frac(t*.91), d=r+.77+q*3.4;
      glow(c,0,0,r*1.54,GREEN,.44+.15*power);
      add(c,.31+.28*pulse(t*3.2));
      ring(c,0,0,r+.56,GREEN,.83);
      for(let j=0;j<6;j++) ring(c,0,0,r+.59,MINT,.25,j*PI/3+.12,j*PI/3+.67);
      c.restore();
      add(c,(1-q)*.4);
      ring(c,0,0,d,MINT,.38);
      c.restore(); c.restore();
    }
    local(c,0,bk*1.84,0,1-ab*.28);
    put(f,p.base,0,0,0,1,1,true);
    if(!shadow) {
      for(let s=-1;s<=1;s+=2) {
        exhaust(c,-r-.74,s*3.32,PI,3.57+f.speed*3.53+pulse(t*18+s),2.24,.64);
        if(ab>0) {
          c.save(); c.globalAlpha=alpha(c)*ab;
          line(c,-r*.44,s*r*.84,r*.44,s*r*.84,s*bk<0?ICE:INK,s*bk<0?.76:1.74);
          glow(c,0,s*r*.75,r*.68,ICE,s*bk<0?.66:0,3.43);
          c.restore();
        }
      }
      for(let j=0;j<6;j++) {
        const a=PI/6+j*PI/3, x=bayR*cos(a), y=bayR*sin(a);
        const active=m>1 || j%3!==1, open=launch*(.77+.23*pulse(t*18-j*1.41));
        if(active) {
          put(f,iris,x,y,a+open*.74);
          add(c,.71+.26*open);
          dot(c,x,y,.86+open*1.28,MINT);
          ring(c,x,y,1.29+open*1.11,ICE,.22);
          c.restore();
          glow(c,x,y,3.17+open*3.41,GREEN,.49+.26*pulse(t*3.28+j)+open*.44);
          if(open) flare(c,x,y,3.87,MINT,open,a);
        }
      }
      const a=.21*t+.12*sin(t*1.03)+.23*power;
      put(f,p.outer,0,0,a);
      if(m>=2) put(f,middle,0,0,-a*1.62, m===3?1.14:1);
      if(m===3) {
        put(f,inner,0,0,a*2.61,1.16);
        for(let j=0;j<3;j++) {
          const b=a*2.61+j*TAU/3, e=b+.48*sin(t*2.4+j);
          bolt(c,6.49*cos(b),6.49*sin(b),12.32*cos(e),12.32*sin(e),t+j,
            j===1?CYAN:MINT,.24+.09*power,.62+.29*pulse(15*t+j));
        }
      }
      put(f,p.core);
      flare(c,0,0,4.93+2.52*power,GREEN,.6+.27*pulse(t*3.26));
      if(m===3) flare(c,0,0,2.72,ICE,.81,t*.29);
    }
    if(m>=2) {
      put(f,repairDish,-r+3.87,0,0,.96);
      led(f,-r+3.87,0,3.62,GREEN,.69+.31*pulse(t*4));
      for(let s=-1;s<=1;s+=2) {
        const a=s*PI/3;
        put(f,p.vane,(r-1.79)*cos(a),(r-1.79)*sin(a),a);
        led(f,(r+.82)*cos(a),(r+.82)*sin(a),3.12,CYAN);
      }
    }
    c.restore();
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
    const step=floor(t*24)*149+floor(x)*31+floor(y)*73+floor(X)*113+floor(Y)*179;
    const short=d<10, n=short?5:clamp(Math.ceil(d/3.4),8,32), jitter=min(d*.15,2*d/n,11);
    const forks=short?0:d<24?2:3, side=dischargeNoise(step)<.5?-1:1;
    add(c,k);
    c.translate(x,y); c.rotate(atan2(dy,dx));
    const base=alpha(c), node=min(w,d*(short?.034:.055));
    c.beginPath(); c.moveTo(0,0);
    for(let i=1;i<n;i++) {
      const u=d*(i+.42*(dischargeNoise(step-i)-.5))/n;
      c.lineTo(u,(dischargeNoise(step+i)-.5)*jitter);
    }
    c.lineTo(d,0);
    c.globalAlpha=base*.16; c.strokeStyle=col; c.lineWidth=w*4.4; c.stroke();
    c.globalAlpha=base*.84; c.lineWidth=w*1.9; c.stroke();
    c.globalAlpha=base; c.strokeStyle=WHITE; c.lineWidth=w*.65; c.stroke();

    // Branch from the outward bend in each section of the leader's middle span.
    const first=Math.ceil(n*.28+.21), span=floor(n*.74-.21)-first+1;
    for(let j=0;j<forks;j++) {
      const key=step+40+j*9, s=j%2?-side:side;
      const end=first+floor((j+1)*span/forks);
      let i=first+floor(j*span/forks), v=dischargeNoise(step+i);
      for(let p=i+1;p<end;p++) {
        const offset=dischargeNoise(step+p);
        if(s*(offset-v)>0) { i=p; v=offset; }
      }
      let u=d*(i+.42*(dischargeNoise(step-i)-.5))/n;
      v=(v-.5)*jitter;
      const a=s*(22+22*dischargeNoise(key+1))*PI/180, count=dischargeNoise(key+2)>.5?3:2;
      const len=min(d,124)*(.18+.12*dischargeNoise(key+3))/count;
      for(let m=0;m<count;m++) {
        const b=a+(m===0?0:s*(m===1?.36:-.32)*(.6+dischargeNoise(key+4+m)));
        const U=u+len*cos(b), V=v+len*sin(b), h=w*.66*(1-m/count), tip=w*.66*(1-(m+1)/count);
        c.globalAlpha=base*.25; line(c,u,v,U,V,col,2.1*(h+tip));
        c.globalAlpha=base;
        c.beginPath(); c.moveTo(u,v-h); c.lineTo(U,V-tip);
        c.lineTo(U,V+tip); c.lineTo(u,v+h); c.closePath();
        c.fillStyle=m?col:ICE; c.fill();
        u=U; v=V;
      }
    }
    glow(c,0,0,node*4.6,col,.88);
    ring(c,0,0,node*(1.28+.53*dischargeNoise(step+70)),col,node*.32);
    dot(c,0,0,node*.84,WHITE);
    flare(c,d,0,node*5.6,col,1,PI*.5);
    if(!short) {
      const ticks=dischargeNoise(step+71)>.5?3:2;
      c.beginPath();
      for(let j=0;j<ticks;j++) {
        const a=step*.51+j*TAU/ticks, len=node*(3.6+3*dischargeNoise(step+72+j));
        const u=cos(a)*len, v=sin(a)*len;
        c.moveTo(d,0); c.lineTo(d+u*.42-v*.16,v*.42+u*.16);
        c.lineTo(d+u*.61+v*.07,v*.61-u*.07); c.lineTo(d+u,v);
      }
      c.strokeStyle=ICE; c.lineWidth=node*.46; c.stroke();
    }
    c.restore();
  }
  function dischargeNoise(n) {
    n=Math.imul(n^(n>>>16),0x7feb352d);
    n=Math.imul(n^(n>>>15),0x846ca68b);
    return ((n^(n>>>16))>>>0)/4294967296;
  }
  // The local X axis follows the beam. A scaled full arc stays one ring in WREC.
  function shockRing(c,x,y,a,r,col,w,depth=.32) {
    local(c,x,y,a,depth,1);
    ring(c,0,0,r,col,w);
    c.restore();
  }
  function pressureCone(c,r,col) {
    const base=alpha(c);
    c.beginPath(); c.moveTo(0,0); c.lineTo(3.8*r,-1.72*r); c.lineTo(3.8*r,1.72*r); c.closePath();
    c.globalAlpha=base*.28; c.fillStyle=col; c.fill();
    c.globalAlpha=base*.73; shockRing(c,3.8*r,0,0,1.72*r,col,.23*r);
    c.globalAlpha=base;
  }
  function impactSpray(c,x,y,a,reach,t,col,count,drops=false) {
    local(c,x,y,a);
    const base=alpha(c);
    for(let i=0;i<count;i++) {
      const age=t*(drops?2.43:4.17)+i*.618, q=frac(age), key=floor(age)*53+i;
      const b=(i%2?1:-1)*(.22+1.16*dischargeNoise(key));
      const len=reach*(.55+.54*dischargeNoise(key+19)), u=len*cos(b), v=len*sin(b);
      const size=reach*((drops?.013:.023)+.019*(1-q));
      c.globalAlpha=base*(1-q*q);
      line(c,u*q,v*q,u*(q+.17),v*(q+.17),i%3?WHITE:col,size);
      if(drops && i%3===0) dot(c,u*(q+.17),v*(q+.17),size*1.32,WHITE);
    }
    c.restore();
  }
  function laser(c,x,y,X,Y,col,w=.57,k=1,t=frame.t||0) {
    const dx=X-x, dy=Y-y, d=hypot(dx,dy);
    if(d<.01 || k<.005) return;
    col=col||CYAN;
    const a=atan2(dy,dx), charge=frac(t*3.2+a/TAU), hot=pulse(t*43+a), r=min(w,d*.075);
    add(c,k);
    c.translate(x,y); c.rotate(a);
    const base=alpha(c);
    glow(c,d*.5,0,d*.76,col,.43,w*5.4);
    c.globalAlpha=base*.15; line(c,0,0,d,0,col,w*4.6);
    c.globalAlpha=base*(.74+.24*hot); line(c,0,0,d,0,col,w*(1.48+.38*hot));
    c.globalAlpha=base; line(c,0,0,d,0,WHITE,w*.53);
    const nodes=d>24*w?3:2;
    for(let j=0;j<nodes;j++) {
      const q=frac(t*2.68+j/nodes), u=d*q, len=min(w*9,d*.13);
      c.globalAlpha=base*sin(PI*q);
      glow(c,u-len*.27,0,len,col,.89,r*3.12);
      line(c,u-len*.61,0,u,0,ICE,r*1.06);
      dot(c,u,0,r*1.07,WHITE);
    }
    c.globalAlpha=base;
    pressureCone(c,r,col);
    flare(c,0,0,r*(5.83-2.31*charge),col,.63+.37*charge,PI*.5);
    c.globalAlpha=base*(1-charge);
    shockRing(c,-r*charge*2,0,-.13,r*(1.6+charge*2.2),ICE,r*.34);

    const hit=frac(t*3.76+a/TAU);
    c.globalAlpha=base*(1-hit);
    shockRing(c,d,0,.21,r*(2+6.6*hit),col,r*.51,.52);
    c.globalAlpha=base;
    flare(c,d,0,r*(5.8+1.77*pulse(t*59)),col,1,PI*.5+.21);
    glow(c,d,0,2.65*r,WHITE,.91);
    impactSpray(c,d,0,PI,14*r,t,col,7);
    c.restore();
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
  function plasma(c,x,y,X,Y,r,t,k=1,ion=false,sheath=VIOLET,core=ICE) {
    const d=hypot(X-x,Y-y), col=ion?sheath:HOT, band=ion?core:GOLD;
    if(d<.01 || k<.004) return;
    const drive=pulse(t*25), surge=pulse(t*39);
    const rings=d<r*18?5:d<r*48?6:7, twist=clamp(d/r,8,26);
    r=min(r,d*.082)*(.94+.11*drive);
    moltenPool(c,X,Y,r*(1.92+.29*surge),t,k*.87);
    add(c,k);
    c.translate(x,y); c.rotate(atan2(Y-y,X-x));
    const base=alpha(c), n=clamp(Math.ceil(d/2.5),Math.ceil(twist*2),100);
    glow(c,d*.5,0,d*.81,col,.86,r*(4.2+drive));
    c.globalAlpha=base*(.22+.12*surge);
    line(c,0,0,d,0,col,r*(2.6+.42*drive));
    c.globalAlpha=base*.81;
    line(c,0,0,d,0,col,r*1.6);
    line(c,0,0,d,0,band,r*.93);
    c.globalAlpha=base;
    line(c,0,0,d,0,WHITE,r*.52);
    for(let s=-1;s<=1;s+=2) {
      c.beginPath(); c.moveTo(0,0);
      for(let i=1;i<n;i++) {
        const q=i/n, h=sin(PI*q)**.42;
        c.lineTo(d*q,s*r*h*(1.57*sin(q*twist-t*12)+.45*sin(q*twist*2.2-t*17)));
      }
      c.lineTo(d,0);
      c.strokeStyle=s===1?band:ICE; c.lineWidth=r*.16; c.stroke();
    }
    for(let j=0;j<rings;j++) {
      const q=frac(t*1.63+j/rings), u=d*q, radius=r*(1.71+.62*q);
      c.globalAlpha=base*min(1,8*q,8*(1-q));
      glow(c,u,0,r*1.3,col,.46,radius*1.54);
      shockRing(c,u,0,0,radius,col,r*.39,.27);
      shockRing(c,u,0,0,radius,band,r*.15,.27);
    }

    // Filaments spiral into the aperture through two counter-rotating collars.
    local(c,0,0,0,.58,1);
    for(let j=0;j<8;j++) {
      const q=frac(t*2.26+j*.618), a=j*2.4+t*1.72-q*.82, len=r*(6.4-5.9*q);
      c.globalAlpha=base*sin(PI*q);
      c.beginPath(); c.moveTo(len*cos(a),len*sin(a));
      c.quadraticCurveTo(len*.72*cos(a-.57),len*.72*sin(a-.57),0,0);
      c.strokeStyle=j%2?band:col; c.lineWidth=r*(.09+.14*q); c.stroke();
    }
    for(let j=0;j<2;j++) {
      const radius=r*(2.27+1.12*j+.21*drive), a=t*(j?-4.2:5.7);
      c.globalAlpha=base*.74;
      ring(c,0,0,radius,col,r*.24);
      c.globalAlpha=base;
      for(let i=0;i<2;i++) {
        const start=a+i*PI;
        ring(c,0,0,radius,band,r*.21,start,start+1.24);
      }
    }
    c.restore();
    c.globalAlpha=base;
    pressureCone(c,r*(1.19+.23*drive),col);
    glow(c,0,0,r*4.8,col,.82);
    flare(c,0,0,r*3.1,band,1,PI*.5);

    for(let j=0;j<3;j++) {
      const q=frac(t*1.83+j/3);
      c.globalAlpha=base*(1-q);
      shockRing(c,d,0,0,r*(1.67+5.77*q),j===1?band:col,r*(.28-.17*q),.62);
    }
    c.globalAlpha=base;
    flare(c,d,0,r*(4.95+surge),col,1,PI*.5);
    glow(c,d,0,r*2.48,band);
    dot(c,d,0,r*(.64+.23*drive),WHITE);
    impactSpray(c,d,0,PI,r*8.6,t,ion?col:band,18,true);
    c.restore();
  }
  const molten=detail(2,2,() => {
    disc(0,0,.97,rad(0,0,.98,'#fffcc5','#ffda51','#fb6321','#821e0bb2','#39100400'));
    radial(24,() => {
      const d=.52+rnd()*.29;
      poly([.25,0,d,-.15,d+.17,.06,d,.09],rnd()<.5?'#81221480':'#5b180baf');
      wire([.21,0,d-.11,-.07,d+.11,.04],rnd()<.37?GOLD:HOT,.029);
    });
  },91);
  function moltenPool(c,x,y,r,t,k) {
    slag(c,x,y,r*1.37,k);
    blit(c,molten,x,y,0,r,r*.74,k);
    add(c,k);
    for(let j=0;j<7;j++) {
      const a=j*2.39, q=frac(t*1.56+j*.618);
      const d=(.37+.33*pulse(j*28))*r, u=x+cos(a)*d, v=y+sin(a)*d*.69;
      ring(c,u,v,r*(.033+.14*q)*(1-q),j%3?GOLD:WHITE,r*.052*(1-q)+.01);
      if(j%2) dot(c,u,v-sin(PI*q)*r*.48,r*.054*(1-q),AMBER);
    }
    c.restore();
  }
  const prismColors=[VIOLET,GOLD,BLUE,PINK];
  function nova(c,x,y,h,r,t,k=1,sources=NONE,progress=.68) {
    if(k<.004 || r<=0) return;
    const p=unit(progress), energy=.41+.59*p, width=r*(.52+.65*p);
    moltenPool(c,x,y,width*(2.18+.34*pulse(t*31)),t,k*energy);
    add(c,k*energy);
    const base=alpha(c);
    for(let j=0;j<4;j++) {
      const b=sources[j], side=j<2?-1:1, outer=j%2===0;
      const u=num(b?.x,x+side*h*((outer?.72:.23)+.05*sin(t*2+j)));
      const v=num(b?.y,y-h*(outer?.74:1)), dx=x-u, dy=y-v, d=hypot(dx,dy);
      const col=prismColors[j], phase=j*PI/2+t*4.29;
      if(d>.01) {
        // The spiral is pinned to both the live sky point and the prism.
        const bend=min(d*.11,width*4.2);
        local(c,u,v,atan2(dy,dx));
        c.beginPath(); c.moveTo(0,0);
        for(let i=1;i<28;i++) {
          const q=i/28;
          c.lineTo(d*q,bend*sin(q*PI)*sin(phase+q*7.8));
        }
        c.lineTo(d,0);
        c.globalAlpha=base*.21; c.strokeStyle=col; c.lineWidth=width*2.76; c.stroke();
        c.globalAlpha=base*.84; c.lineWidth=width; c.stroke();
        c.globalAlpha=base; c.strokeStyle=WHITE; c.lineWidth=width*.36; c.stroke();
        // Differentiate the spiral so each compression ring faces along its tangent.
        for(let i=0;i<3;i++) {
          const q=frac(t*1.91+i/3+j*.25), a=phase+q*7.8, envelope=sin(PI*q);
          const offset=bend*envelope*sin(a);
          const tilt=atan2(bend*(PI*cos(PI*q)*sin(a)+7.8*envelope*cos(a)),d);
          const size=min(width,d*.11)*(1.72-.59*q);
          c.globalAlpha=base*min(1,7*q,7*(1-q));
          glow(c,d*q,offset,size*1.81,col,.79,size*1.37,tilt);
          shockRing(c,d*q,offset,tilt,size,col,size*.29);
          shockRing(c,d*q,offset,tilt,size,WHITE,size*.097);
        }
        c.restore();
      }
      for(let i=0;i<2;i++) {
        const q=frac(t*1.87+j*.25+i*.5);
        c.globalAlpha=base*sin(PI*q);
        ring(c,u,v,width*(.61+(1-q)*(2.82-p)),i?ICE:col,width*.16);
      }
      c.globalAlpha=base;
      glow(c,u,v,width*(3.87-p),col,.84);
      flare(c,u,v,width*2.52,col,.94,phase);
    }

    // The last focus ring contracts as the ground fronts travel out through it.
    local(c,x,y,0,1,.69);
    ring(c,0,0,r*(1.42+7.68*(1-p)),VIOLET,r*.19);
    for(let i=0;i<3;i++) {
      const q=frac(t*1.24+i/3), radius=width*(1.63+7.42*q);
      c.globalAlpha=base*(1-q)*.51;
      ring(c,0,0,radius,ICE,width*.34);
      c.globalAlpha=base*(1-q);
      for(let j=0;j<4;j++) {
        const a=t*1.43+j*PI/2+i*.74;
        ring(c,0,0,radius,prismColors[j],width*.21,a,a+1.49);
      }
    }
    c.restore();
    for(let j=0;j<7;j++) {
      const a=j*TAU/7+t*.23, b=a+.24*sin(j*4.2+t*3);
      const len=width*(6.45+2.62*pulse(t*5.3+j*7));
      bolt(c,x+width*cos(a),y+width*.69*sin(a),x+cos(b)*len,y+sin(b)*len*.69,
        t+j,prismColors[j%4],width*.14,.78);
    }
    flare(c,x,y,5.42*width,VIOLET);
    flare(c,x,y,3.48*width,GOLD,1,t*.38);
    dot(c,x,y,width*(.78+.24*pulse(t*43)),WHITE);
    impactSpray(c,x,y,-PI*.5,width*9.71,t,GOLD,22,true);
    c.restore();
  }
  const reentry=detail(28,9,() => {
    // +X is the direction of travel. The tip is at (12,0).
    poly([-13.74,-1.36,8,-2.32,12,0,8,2.32,-13.74,1.36],
      grad(-13.74,0,12,0,'#7d21ff00','#bb64ff7e','#ff953aeb','#ffed90'));
    for(let j=0;j<6;j++) {
      const x=6.13-j*3.18, w=1.21-.12*j;
      poly([x,0,x-1.51,-w,x-3.19,0,x-1.51,w],
        grad(x-3.17,0,x,0,'#ffd6ac45','#fcfdffeb','#ffa2479c'));
    }
    sides(() => {
      poly([12.62,0,11.28,1.72,5.33,4.31,8,1.41],
        grad(12,0,6,3.42,WHITE,'#ffd071df','#ff5a2400'));
      wire([12.53,0,11.33,1.64,7.17,3.49],'#ffcf8cdb',.29);
    });
    tube(5.54,0,4.46,.69,SILVER);
    poly([5.54,-.27,10.16,-.77,12.41,0,10.16,.77,5.54,.27],WHITE);
  },15);
  function rod(c,x,y,h,q,r,t,k,ground,hit,radius=6.8*r) {
    // Live progress saturates at one on contact. Alpha then times the splash.
    const timed=hit===undefined, struck=timed?q>=.67:!!hit;
    const fall=timed?unit(q/.67):q, impact=timed?unit((q-.67)/.33):1-k;
    if(ground) {
      if(struck) {
        moltenPool(c,x,y,radius*.54,t,k);
        wave(c,x,y,radius*(.21+sqrt(impact)*1.13),k*(1-impact*.54),t,false,GOLD,r*.39);
      } else {
        const d=radius*(1-.83*fall), w=max(.23,r*.28);
        ring(c,x,y,d,INK,w*2.87);
        add(c,k);
        ring(c,x,y,d,VIOLET,w*1.4);
        ring(c,x,y,d*.89,AMBER,w*.61);
        for(let j=0;j<4;j++) {
          const a=j*PI/2;
          ring(c,x,y,d,ICE,w*1.71,a-.24,a+.24);
          line(c,x+d*.69*cos(a),y+d*.69*sin(a),x+d*1.24*cos(a),y+d*1.24*sin(a),GOLD,w);
        }
        dot(c,x,y,w*1.56,WHITE);
        c.restore();
      }
      return;
    }
    if(!struck) {
      const altitude=h*(1-fall), u=x+altitude*.17, v=y-altitude, a=atan2(1,-.17);
      const size=min(r,h*.032);
      local(c,u,v,a);
      glow(c,-size*7,0,14*size,HOT,k*.56,4.1*size);
      add(c,k);
      blit(c,reentry,-12*size,0,0,size);
      c.restore();
      flare(c,0,0,size*3.19,GOLD,k,PI/2);
      c.restore();
    } else {
      blast(c,x,y,radius*.54,impact,t,k);
      glow(c,x,y,radius*.68,HOT,k*.8,radius*.42);
      sparks(c,x,y,radius*1.29,t,GOLD,14,k);
    }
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
    if(d<.1 || k<.003) return;
    local(c,x,y,atan2(dy,dx));
    const n=clamp(Math.ceil(d*.55),22,58), twist=clamp(d*.23,10,29), width=min(d*.096,4.36);
    const count=clamp(Math.ceil(d*.18),8,24);
    add(c,k);
    const base=alpha(c);
    for(let j=0;j<2;j++) {
      const col=j?GOLD:MINT, phase=PI*j-t*5.83;
      c.beginPath(); c.moveTo(0,0);
      for(let i=1;i<=n;i++) {
        const q=i/n;
        c.lineTo(q*d,sin(q*twist+phase)*sin(q*PI)*width);
      }
      c.globalAlpha=base*.19; c.strokeStyle=j?AMBER:GREEN; c.lineWidth=1.39; c.stroke();
      c.globalAlpha=base*.73; c.strokeStyle=col; c.lineWidth=.31; c.stroke();
      for(let i=0;i<count;i++) {
        const q=frac(i/count+t*.54+j*.029), a=q*twist+phase, v=sin(a)*sin(q*PI)*width;
        const depth=.34+.66*pulse(a+PI*.5);
        c.globalAlpha=base*depth;
        dot(c,q*d,v,.31+.38*depth,col);
        if(i%3===0) dot(c,q*d-.54,v+1.12*sin(q*34+j)*sin(q*PI),.23,ICE);
      }
    }
    c.restore(); c.restore();
    glow(c,x,y,3.6,MINT,k*.68);
    flare(c,X,Y,4.3+2.61*pulse(t*6.7),GREEN,k);
    add(c,k*(1-frac(t*1.48)));
    ring(c,X,Y,1.23+frac(t*1.48)*4.67,MINT,.42);
    c.restore();
  }
  function relay(c,x,y,X,Y,t,col,w,k) {
    const dx=X-x, dy=Y-y, bend=.067*sin(floor(t*17)*2.41);
    const u=x+dx*.57-dy*bend, v=y+dy*.57+dx*bend;
    bolt(c,x,y,u,v,t,col,w,k);
    bolt(c,u,v,X,Y,t+.26,col,w,k);
    if(dx*dx+dy*dy>50) {
      const dir=sin(t*13)>0?.17:-.17;
      bolt(c,u,v,u+dx*.19-dy*dir,v+dy*.19+dx*dir,t+.72,col,w*.62,k*.71);
    }
  }
  const formation=Array.from({length:60},() => ({x:0,y:0,ang:0,bank:0,kind:'',fire:0,alpha:1}));
  function orbit(f,count,air) {
    const {t,hot,fire,preview,m}=f;
    for(let i=0;i<count;i++) {
      const d=formation[i], j=i%3, dir=j===1?-1:1;
      const a=i*2.39996+dir*t*(air?1.51:.61+.29*j)+.17*fire*sin(2*t+i);
      const r=air?36.4+4.51*sin(i+t*3):
        26.9+j*(preview?2.71:5.68)+(2+2.6*fire)*sin(i*1.7+t*2.21);
      d.x=cos(a)*r; d.y=sin(a)*r*(air?.82:.94)+1.72*sin(t*3.31+i);
      d.ang=a+dir*PI/2+.18*sin(t*3+i);
      d.bank=dir*(.42+.34*sin(t*2.71+i));
      d.kind=!air && m>=2 && i%5===0?'arc':'';
      d.fire=fire*beat(t*2.74+i*.31,.23);
      d.alpha=preview?(air?unit(3*fire-i):i<5+2*m?1:unit(2*fire-(i%3)*.49)):1;
      if(!preview && hot) d.fire=beat(t*2.74+i*.31,.19);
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
        if(!liveDrone(d) || d.alpha===0) continue;
        let best=hot?52*52:38*38, near=null;
        for(let j=i+1;j<count;j++) {
          const b=drones[j];
          if(!liveDrone(b) || b.alpha===0) continue;
          const dx=num(b.x)-num(d.x), dy=num(b.y)-num(d.y), dist=dx*dx+dy*dy;
          if(dist>0 && dist<best) { best=dist; near=b; }
        }
        if(near) {
          const k=min(unit(d.alpha,1),unit(near.alpha,1));
          relay(c,num(d.x),num(d.y),num(near.x),num(near.y),t+i,i%2?CYAN:MINT,
            .23+.12*hot,k*(.24+.29*pulse(t*19+i)+hot*.25));
          links++;
        }
      }
    }
    for(let i=0;i<count;i++) {
      const d=drones[i];
      if(!liveDrone(d)) continue;
      const x=num(d.x), y=num(d.y), a=num(d.ang,num(d.a,atan2(num(d.vy),num(d.vx))));
      const kamikaze=d.kamikaze || d.kind==='arc' || d.kind==='kamikaze' || d.kind==='arcDrone';
      const col=air?CYAN:kamikaze?PINK:i%2?MINT:CYAN;
      const scale=automatic && f.preview?(air?.73:.69):1;
      const k=unit(d.alpha,1), len=air?6.96:kamikaze?5.36:3.84;
      if(!k) continue;
      const bank=clamp(num(d.bank),-.8,.8);
      local(c,x,y,a,scale,scale*(1-abs(bank)*.34));
      c.globalAlpha=alpha(c)*k;
      const tip=air?4.71:2.77, tail=air?-3.52:-2.43;
      add(c,.64);
      for(let s=-1;s<=1;s+=2) {
        const v=s*tip, drift=bank*len*.29;
        line(c,tail,v,tail-len,v+drift,col,.29);
        line(c,tail,v,tail-len*.46,v+drift*.46,ICE,.14);
      }
      if(!air) {
        line(c,-1.93,0,-len-1.36,0,col,.72);
        line(c,-1.97,0,-len*.92,0,kamikaze?GOLD:ICE,.32);
      }
      c.restore();
      if(air) for(let s=-1;s<=1;s+=2)
        exhaust(c,-4.06,s*1.06,PI,len+sin(t*38+i+s*.28),1.46,.94);
      blit(c,air?interceptor:kamikaze?arcDrone:striker);
      const shoot=max(d.firing?1:0,unit(d.fire),unit(d.flash,num(d.fl)));
      const aimed=finite(d.targetX) && finite(d.targetY);
      if(shoot>0 && !aimed) laser(c,air?4.85:3,0,10+4*shoot,0,col,.32,shoot);
      c.restore();
      if(shoot>0 && aimed) {
        const nose=scale*(air?4.85:3);
        laser(c,x+cos(a)*nose,y+sin(a)*nose,num(d.targetX),num(d.targetY),col,.34,shoot*k);
      }
    }
  }

  // Orbital fire control stays in ground coordinates. Keep the compass fixed
  // as the gimbals slew so lock contraction can be read against the ticks.
  const transit=detail(17,14,() => {
    sides(() => {
      tube(-1,0,2,.63,IRON);
      panel(-2.49,2.07,5.03,4.5,'#203361',.19,.12);
      for(let j=1;j<4;j++) box(-2.49+j*1.26,2.14,.12,4.27,IRON);
      box(-2.32,4.18,4.7,.17,STEEL);
    });
    bevel(mirror([-7.81,1,-3.34,2.31,3.19,2.14,7.85,.65]),BLACK,.16);
    eye(2,0,1.11,GOLD);
  });
  function reticle(c,x,y,r,m,t,k,lockK) {
    if(k<.003) return;
    local(c,x,y,0,r/22);
    const eased=lockK*lockK*(3-2*lockK), span=23.2-11.78*eased;
    const fix=unit((lockK-.85)/.15), ticks=m===1?24:m===2?40:60;
    c.globalAlpha=alpha(c)*k;
    ring(c,0,0,21.64,'#100826bb',1.42);
    for(let j=0;j<4;j++) {
      local(c,0,0,j*PI/2);
      line(c,span,span-5.04,span,span,INK,1.86);
      line(c,span,span,span-5.04,span,INK,1.86);
      c.restore();
    }
    add(c,.91);
    ring(c,0,0,21.64,VIOLET,.48);
    for(let j=0;j<ticks;j++) {
      const a=j*TAU/ticks, major=j%(ticks/4)===0, d=major?25.28:j%2?22.93:23.74;
      line(c,cos(a)*21.94,sin(a)*21.94,cos(a)*d,sin(a)*d,major?ICE:VIOLET,major?.74:.32);
    }
    for(let j=0;j<4;j++) {
      local(c,0,0,j*PI/2);
      const a=t*.47;
      ring(c,0,0,20.14,j%2?VIOLET:GOLD,.68,a,a+.76);
      line(c,span,span-5.04,span,span,WHITE,.71+.37*fix);
      line(c,span,span,span-5.04,span,WHITE,.71+.37*fix);
      line(c,span,span,span-2.6,span-2.6,fix>.8?ICE:GOLD,.52);
      line(c,3.61,0,8.44,0,ICE,.36);
      line(c,16.32,0,20.39,0,GOLD,.6);
      if(m>=2) {
        ring(c,0,0,15.41,VIOLET,.34,-.3-t*.26,.28-t*.26);
        for(let n=0;n<4;n++) line(c,10.34+n*1.31,-.62,10.34+n*1.31,.62,CYAN,.25);
      }
      if(m===3) {
        ring(c,0,0,17.36,ICE,.26,.52,.97);
        line(c,span-1.67,span-4.7,span-1.67,span-3.09,GOLD,.5);
        line(c,span-4.7,span-1.67,span-3.09,span-1.67,GOLD,.5);
        glow(c,span,span,2.1+fix*1.52,VIOLET,.67);
      }
      c.restore();
    }
    const v=sin(t*2.26)*(13-5*eased), w=sqrt(196-v*v);
    line(c,-w,v,w,v,ICE,.25);
    if(m>1) line(c,-v,-w,-v,w,CYAN,.21);
    ring(c,0,0,2.14+2.97*(1-eased),GOLD,.43);
    dot(c,0,0,.63+.37*fix,WHITE);
    c.restore();
    glow(c,0,0,6.7,VIOLET,.46+.28*fix);
    c.restore();
  }
  function flyover(c,x,y,t) {
    const q=frac(t*.083+.33), k=sin(q*PI)**2, u=x+(q-.5)*312, v=y-76+q*43;
    const spec=k*(.11+.89*pulse(q*TAU*2+1.46)**12);
    blit(c,transit,u,v,.137,.78,.78,k*.81);
    glow(c,u-11,v-1.52,18,BLUE,k*.29,1.42,.137);
    flare(c,u+1,v,10.46,VIOLET,spec,.137);
    flare(c,u+1,v,4.52,GOLD,spec,1.71);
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
          max(.1,num(e.len,num(e.height,440))),q,max(.1,num(e.w,3)),t,k,ground,e.hit,
          clamp(num(e.rad,num(e.r,27)),.1,350));
        return;
      case 'ion': case 'nova': case 'beam': {
        if(kind!=='beam' || orbital || e.nova || e.ion) {
          const u=num(e.tx,num(e.x2,num(e.targetX,x))), v=num(e.ty,num(e.y2,num(e.targetY,y)));
          const h=max(.1,num(e.len,num(e.height,460))), novaMode=kind==='nova' || e.nova;
          const width=clamp(num(e.w,novaMode?5.2:6.4),.1,120);
          const core=typeof e.core==='string' && e.core.length<=48?e.core:ICE;
          if(ground) moltenPool(c,u,v,novaMode?width*(1.98+2.36*unit(e.p,.68)):width*1.96,t,k);
          else if(novaMode) nova(c,u,v,h,width,t,k,list(e.beams),unit(e.p,.68));
          else plasma(c,finite(e.x2)?x:u+h*.078,finite(e.y2)?y:v-h,u,v,width*.63,t,k,true,col||VIOLET,core);
        } else if(i===0) {
          siegeEndpoint(f,e);
          const width=max(.1,num(e.w,4.37));
          if(ground) trench(c,f.mx,f.my,f.bx,f.by,width,k);
          else plasma(c,f.mx,f.my,f.bx,f.by,width,t,k);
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
        if(points.length<2) {
          if(i===5) relay(c,x,y,X,Y,t,col||MINT,w,k);
          else bolt(c,x,y,X,Y,t,col||CYAN,w,k);
        }
        else for(let j=1;j<points.length;j++) {
          const p=points[j-1], b=points[j];
          if(p && b) {
            if(i===5) relay(c,num(p.x),num(p.y),num(b.x),num(b.y),t+j,col||CYAN,w,k);
            else bolt(c,num(p.x),num(p.y),num(b.x),num(b.y),t+j,col||CYAN,w,k);
          }
        }
        break;
      }
      case 'nanite':
        if(paired) nanites(c,x,y,X,Y,t,k);
        else nanites(c,finite(e.x2)?x:f.cx,finite(e.y2)?y:f.cy,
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
    if(f.i===3 && sw.novaBeams) effect(f,sw.novaBeams,'nova',ground);
    if(f.i===0 && sw.sweepBeam) {
      siegeEndpoint(f,sw.sweepBeam);
      if(ground) trench(f.c,f.mx,f.my,f.bx,f.by,5.2);
      else plasma(f.c,f.mx,f.my,f.bx,f.by,5.2,f.t);
    }
    if(f.i===3 && f.hot && !f.hasNova && (f.m===3 || !f.hasIon)) {
      const {c,tx:x,ty:y,t}=f;
      if(ground) slag(c,x,y,19);
      else if(f.m===3) nova(c,x,y,251,5.14,t);
      else plasma(c,x+27+13*sin(2*t),y-261,x,y,3.93,t,1,true);
    }
  }

  // Live beams may carry absolute simulation endpoints. Preserve their reach
  // while attaching both the visible sweep and its lights to the rail socket.
  function siegeEndpoint(f,b) {
    const paired=finite(b.x0) && finite(b.y0);
    const x=paired?b.x0:num(b.x,num(b.x1,f.mx)), y=paired?b.y0:num(b.y1,f.my);
    const X=paired?b.x1:num(b.x2,b.targetX), Y=paired?b.y1:num(b.y2,b.targetY);
    const d=finite(X) && finite(Y)?hypot(num(X)-num(x),num(Y)-num(y)):max(.1,num(b.len,f.len||340));
    const a=f.rotation+f.aim;
    f.bx=f.mx+d*cos(a); f.by=f.my+d*sin(a);
  }
  function siege(f,ground) {
    if(f.i!==0 || !f.hot || !f.autoBeam) return;
    const {c,aim,t,muzzleX:x,muzzleY:y}=f;
    const len=(f.len||340)/(f.world && f.scale>0?f.scale:1), X=x+cos(aim)*len, Y=y+sin(aim)*len;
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
        const count=f.preview?6+5*m:m===1?8:m===2?21:hot?60:30;
        orbit(f,count,false);
      } else if(i===1 && (hot || f.fire>0) && (!f.preview || m>=2)) orbit(f,f.preview?3:hot?5:3,true);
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

  const height=[7,19,3,0,8,10], shadowScale=[1,1.15,1,1,1.04,1.02], worldScale=[1.85,1.65,1.80,1.25,1.75,1.55];
  function position(f,sw) {
    const {i,hull:a,enter}=f;
    f.x=num(sw.x); f.y=num(sw.y);
    f.tx=targetCoord(sw,'x','targetX','aimX',num(sw.novaBeams?.tx,f.x));
    f.ty=targetCoord(sw,'y','targetY','aimY',num(sw.novaBeams?.ty,f.y));
    const q=1-enter, d=i===1?146*q*q:i===2?64*q*q:0;
    const drop=i===0?83*q*q:i===4?123*q*q:i===1?20*q:0;
    const leap=i===4 && sw.leaping?sin(f.leapK*PI)*18:0;
    f.lift=max(f.z,leap,drop);
    f.gx=f.x-cos(a)*d; f.gy=f.y-sin(a)*d;
    f.cx=f.gx; f.cy=f.gy-f.lift;
    f.scale=worldScale[i]*(i===5?.12+.88*enter:i===1?1+.24*q:1+.1*q);
    f.rotation=a;
    if(i===0) {
      f.mx=f.cx+f.scale*(f.muzzleX*cos(a)-f.muzzleY*sin(a));
      f.my=f.cy+f.scale*(f.muzzleX*sin(a)+f.muzzleY*cos(a));
    }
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
    const {c,t,m,tx,ty}=f, many=list(sw.reticle), ws=worldScale[3];
    flyover(c,tx,ty,t);
    if(!many.length) {
      reticle(c,tx,ty,clamp(num(sw.reticle?.r,(21+2*m)*ws),1,250),m,t,unit(sw.reticle?.alpha,1),f.lockK);
    } else for(let j=0;j<many.length;j++) {
      const r=many[j];
      if(r) reticle(c,num(r.x,tx),num(r.y,ty),clamp(num(r.r,(21+2*m)*ws),1,250),m,t,unit(r.alpha,1),unit(sw.lockK,unit(r.lockK,f.lockK)));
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
    f.hasNova=!!sw.novaBeams || hasKind(beams,'nova') || hasKind(fx,'nova');
    f.autoBeam=!sw.sweepBeam && !beams.length && !hasKind(fx,'beam');
    f.autoBomb=!list(sw.bombs).length && !hasKind(fx,'thermobaric');
    f.autoSlash=!list(sw.slashes).length && !hasKind(fx,'slash');
    f.autoWeb=!list(sw.chains).length && !list(sw.arcs).length && !hasKind(fx,'chain','lightning');
    c.save();
    events(f,sw,true);
    if(i===3) {
      worldReticle(f,sw);
      if (sw.layer && sw.stats && !sw._modelsDrewOrbital && Object.isExtensible(sw)) sw._modelsDrewOrbital = true;
    } else {
      arrival(f);
      if(i===0 && f.hot && f.autoBeam) {
        local(c,f.cx,f.cy,f.rotation,f.scale); siege(f,true); c.restore();
      }
      const d=height[i]*worldScale[i]+f.lift, scale=shadowScale[i]*f.scale/(1+min(d,170)*.0031);
      const drift=i===1?f.bank*5.2:0;
      shadowPass(f,f.gx+d*.49-drift*sin(f.rotation),f.gy+d*.66+drift*cos(f.rotation),f.rotation,scale,scale,
        (.46-.13*f.night)*(.34+.66*f.enter)/(1+.012*f.lift));
      if(i===4 && f.shield>.01) {
        glow(c,f.gx,f.gy,32*f.scale,BLUE,f.shield*.39,24*f.scale);
        add(c,f.shield*.48); ring(c,f.gx,f.gy,26.9*f.scale,CYAN,.48*f.scale); c.restore();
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
  const lightFrame = walkerFrame(), lightPool = Array.from({length:6},() => ({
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
    } else if(kind==='beam' && f.i===0) {
      siegeEndpoint(f,e);
      beamLights(send,f.mx,f.my,f.bx,f.by,AMBER);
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
    if(i===0 && (sw.sweepBeam || (f.hot && !beams.length && !hasKind(fx,'beam')))) {
      siegeEndpoint(f,sw.sweepBeam || EMPTY);
      beamLights(send,f.mx,f.my,f.bx,f.by,AMBER);
    }
    if(orbital && f.hot && f.m===3 && !hasKind(beams,'nova') && !hasKind(fx,'nova')) {
      emit(send,x,y,112,GOLD,2.82,28); emit(send,x,y,72,VIOLET,2.46,12);
    } else if(orbital && f.hot && !sw.ionBeam && !beams.length) emit(send,x,y,76,CYAN,2.2,19);
    if(i===4 && f.shield>.01) emit(send,x,y,61,CYAN,1.3*f.shield,21);
    if(hit>.01 && !orbital) {
      const reach=(i===2?28:19)*f.scale;
      emit(send,i===0?f.mx:x+reach*cos(a),i===0?f.my:y+reach*sin(a),37*worldScale[i],i===4?CYAN:GOLD,hit*2.11,14);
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

  const previewRadius=[28,36,32,31,25,31];
  function showcasePose(f,state,t,env) {
    const {i,m}=f;
    f.preview=true; f.t=t; f.fire=env; f.hot=m===3?env:0;
    f.charge=m===3?.24+.15*pulse(t*1.68)+.61*env:env;
    f.light=.78+.14*pulse(t*3.3)+.15*env;
    f.aim=sin(t*(env?1.61:.72))*.22;
    f.sec=sin(t*1.29)*.43;
    f.walk=i===2?t*(env?4.3:.24):0;
    f.lock=f.hot; f.shield=i===4 && m>=2?env*.87:0;
    f.kick=env*(i===2?beat(t*1.21,.46):beat(t*4.3,.63));
    f.aux=env*(i===2 && m>1?.71+.24*sin(t*5):beat(t*6.7+.18,.72));
    if(i===0) {
      f.speed=env; f.walk=env>0?t*3.8:0;
      f.aim=sin(t*.72)*.16+env*sin(t*1.61)*.34;
      f.sec=t*.51+env*sin(t*2.57)*.76;
      striderPose(f);
    } else if(i===4) {
      f.speed=env; f.walk=env>0?t*5.2:0;
      f.aim=sin(t*.71)*.075+env*sin(t*1.61)*.21;
      f.kick=env*beat(t*6.5,.75);
      f.aux=m>=2?env*beat(t*6.5+.5,.75):0;
      titanPose(f);
    }
    if(i===1 && m===1) f.kick=0;
    if(i===2 && m<2) f.aux=0;
    // Retract the showcase beam as the inspection camera moves back in.
    f.len=i===0?2+20*env:34; f.autoBomb=true;
    return num(state?.turntableAng,num(state?.inspectAngle)+(i===3?-.28:i===4?-.63:-.43)+.28*sin(t*.37)+.12*sin(t*.126));
  }
  function showcaseFire(f,turn) {
    const {c,t,m,i,aim,fire}=f;
    if(fire<=0) return;
    c.save(); c.globalAlpha=alpha(c)*fire;
    if(i===0) {
      local(c,f.pitchX,f.rollY,0,f.bodyScale);
      local(c,collarX,0,aim);
      for(let s=-1;s<=1;s+=2) {
        const q=frac(t*5.36+s*.16), x=f.chinX+q*16*fire;
        laser(c,x,s*chinY,x+2+4*fire,s*chinY,GOLD,.41,1-q);
      }
      c.restore();
      if(m>1) {
        local(c,dorsalX,0,f.sec);
        const q=frac(t*7.65), x=7.93-.32*f.aux, y=q<.5?-1.08:1.08;
        muzzle(c,x,y,0,3.17,1-q,t,AMBER);
        laser(c,x+q*16,y,x+5+q*16,y,GOLD,.32,1-q);
        c.restore();
        for(let s=-1;s<=1;s+=2) missile(c,-3.16,s*6.82,s*.66,35,frac(t*1.41+s*.17),t,1,AMBER);
      }
      c.restore();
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
      local(c,f.chestX,f.shift,f.torsoAim,f.torsoScale);
      for(let j=0;j<2;j++) {
        const {s,sx,sy,ex,ey,gunA,tip,podA}=f.legs[j];
        if(s<0 && m===1) continue;
        const q=frac(t*6.5+(s<0?.5:0)), x=tip+q*(3+7*fire);
        local(c,ex,ey,gunA);
        laser(c,x,0,x+3+q*2,0,CYAN,.59,1-q*.63);
        c.restore();
        if(m>=2) missile(c,sx-3.12,sy+s*.63,podA,29,frac(t*2.22+s*.29),t,.92,HOT);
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
