/* The Fort v2.0 — Apex / Skunkworks Futuristic Tech Expansion
 * Exclusive owner: expansion
 *
 * Strictly obeys Owner Rules:
 *  - NO 5th permanent nav tab: integrates inside existing R&D (#rd) via STANDARD R&D | APEX TECH sub-toggle.
 *  - NO new spendable currency & NEVER sold for real money: uses Research Points (S.rp) + campaign milestones (rsProg()).
 *  - Slow non-overwhelming rollout: APEX TECH unlocks at Desert Wave 35+ (rsProg() >= 35).
 *  - Clean persistence in S.apex (sanitized on load/save/run, wiped on RESET like S.rs, survives FORT1 & iCloud sync).
 *  - Full Low / Medium / AAA High (ChaosGL2 WebGL2 2.5D PBR + dynamic lights, 0 steady-state atlas bakes) parity.
 */
(function (global) {
  'use strict';

  const V2 = global.FORT_V2;
  if (!V2) return;

  const { PI, cos, sin, atan2, hypot, sqrt, abs, min, max, floor, ceil } = Math;
  const TAU = PI * 2;
  const APEX_OPEN_PROG = 35;   // Desert Outpost Wave 35
  const APEX_TEASE_PROG = 20;  // Show locked teaser toggle once player approaches w35

  // ==================== TECH TREE DATA ====================
  const BRANCHES = [
    {
      id: 'robotics',
      name: 'ROBOTICS',
      subtitle: 'Autonomous gas-immune combat platforms',
      accent: '#3ee8ff',
      rgb: '62,232,255'
    },
    {
      id: 'vehicles',
      name: 'ADVANCED VEHICLES & AIRCRAFT',
      subtitle: 'Long-range saturation & stealth orbital airpower',
      accent: '#ffb946',
      rgb: '255,185,70'
    },
    {
      id: 'defense',
      name: 'EXPERIMENTAL DEFENSE & CBRN',
      subtitle: 'Hazard countermeasures & directed-energy towers',
      accent: '#63f5b5',
      rgb: '99,245,181'
    }
  ];

  const TECHS = [
    {
      id: 'robo_squad',
      branch: 'robotics',
      name: 'Autonomous Robo-Soldiers',
      short: 'Robo-Soldiers',
      statIcon: 'squad',
      maxLv: 3,
      gates: [35, 110, 215],
      costs: [120, 420, 850],
      tags: ['GAS IMMUNE', 'TWIN PULSE', 'PERIMETER SALLY'],
      desc: 'Deploys sleek bipedal combat androids that patrol the perimeter wire, firing twin cyan pulse bursts with instant target switching — unaffected by Gas Attacks.',
      levels: [
        '2 androids · Twin cyan pulse rifles (55% AP) · Gas Immune',
        '4 androids · Rapid pulse bursts (+35% DMG, 72% AP) · Gas Immune',
        '6 androids · Overcharged plasma bursts + splash (85% AP) · Gas Immune'
      ]
    },
    {
      id: 'combat_mech',
      branch: 'robotics',
      name: 'Vanguard Combat Mech',
      short: 'Vanguard Mech',
      statIcon: 'tank',
      maxLv: 3,
      gates: [120, 240, 360],
      costs: [480, 950, 1600],
      tags: ['GAS IMMUNE', 'ORBITAL DROP', '2-BONE IK'],
      desc: 'Drops via orbital reentry pod onto the outer perimeter. Heavy bipedal siege walker with articulated IK legs, independent torso slew, twin arm cannons, and micro-missile pods.',
      levels: [
        'Orbital Drop-Pod · Twin rotary autocannons + 4x micro-missile salvo',
        'Twin Overcharged Plasma Cannons (90% AP + splash) + 6x micro-missiles',
        'Aegis Reactive Energy Shield (intercepts shells + EMP) + 8x micro-missiles'
      ]
    },
    {
      id: 'mlrs_truck',
      branch: 'vehicles',
      name: 'Mobile MLRS Battery',
      short: 'Mobile MLRS',
      statIcon: 'mlaunch',
      maxLv: 3,
      gates: [55, 165, 290],
      costs: [220, 640, 1180],
      tags: ['ARCING SALVO', 'CLUSTER BLAST', 'SEALED CAB'],
      desc: 'Armored 8x8 rocket launcher trucks patrolling the outer lane, firing rippling high-arc rocket salvos that saturate enemy columns with cluster blasts.',
      levels: [
        '1 armored MLRS truck · 4-rocket arcing salvo with heavy blast radius',
        '2 armored MLRS trucks · 5-rocket salvos + dual cluster submunitions',
        '2 heavy MLRS trucks · 6-rocket thermobaric cluster barrages'
      ]
    },
    {
      id: 'vtol_gunship',
      branch: 'vehicles',
      name: 'Heavy Stealth VTOL',
      short: 'Stealth VTOL',
      statIcon: 'gunship',
      maxLv: 3,
      gates: [225, 345, 470],
      costs: [720, 1280, 1950],
      tags: ['TILTROTOR', 'NOSE RAILGUN', 'SMART MISSILES'],
      desc: 'Twin-tiltrotor stealth assault gunship orbiting high above the fog with a piercing nose rail-cannon and underwing ground/air smart-missiles.',
      levels: [
        '1 Stealth VTOL · Piercing nose rail-cannon (2x) + 2x smart-missiles',
        'Enhanced rail-cannon (3x pierce, 95% AP) + 3x dual-mode smart-missiles',
        'Twin Stealth VTOL flight · 4x pierce railguns + 4x smart-missile salvos'
      ]
    },
    {
      id: 'cbrn_seal',
      branch: 'defense',
      name: 'CBRN Overpressure Systems',
      short: 'CBRN Seal',
      statIcon: 'walls',
      maxLv: 2,
      gates: [40, 145],
      costs: [140, 460],
      tags: ['GAS COUNTER', '-45% MASK TIME', 'SEALED GUNS'],
      desc: 'Positive-pressure cabin filtration seals Gun Trucks & fort emplacements against Gas Attacks and accelerates human soldier gas-mask fitting.',
      levels: [
        'Seals Gun Trucks & emplacements (Gas Immune) · -45% soldier mask fit time',
        '-65% soldier mask fit time · +15% readiness surge during active Gas Clouds'
      ]
    },
    {
      id: 'plasma_spire',
      branch: 'defense',
      name: 'Arc-Plasma Spire',
      short: 'Arc-Plasma Spire',
      statIcon: 'tesla',
      maxLv: 3,
      gates: [320, 440, 560],
      costs: [980, 1550, 2300],
      tags: ['GAS IMMUNE', 'CHAIN BEAM', 'ANTI-WALKER'],
      desc: 'Fort-mounted experimental energy tower discharging chaining superheated plasma arcs that strip shields and melt armor and wave-60+ robotic walkers.',
      levels: [
        '3-target chaining plasma beam · 100% AP · +45% vs armor, shields & walkers',
        '5-target high-voltage arc · Faster charge cycle & +35% arc damage',
        '7-target megawatt plasma storm · Rapid discharge & heavy melt bonus'
      ]
    }
  ];

  const TECH_BY_ID = Object.create(null);
  for (let i = 0; i < TECHS.length; i++) TECH_BY_ID[TECHS[i].id] = TECHS[i];

  // ==================== VISUAL ENGINE (PBR-SAFE OFFSCREEN BAKERS + 2-BONE IK) ====================
  const visuals = (function createApexVisuals() {
    const sides = [-1, 1];
    // WREC ultimately stores coordinates and light parameters as float32.
    const finite = n => Number.isFinite(n) && Number.isFinite(Math.fround(n));
    const validPoint = p => p && finite(p.x) && finite(p.y);
    const drawScale = u => finite(u.scale) && u.scale > 0 ? u.scale : 1;
    const sat = x => min(1, max(0, x || 0));
    const tier = u => min(3, max(1, floor(u.lv || 1)));
    const smooth = x => x * x * (3 - 2 * x);
    const pulse = a => 0.5 + 0.5 * sin(a);
    const ink = '#070f1b', black = '#111e2c', navy = '#23384e', slate = '#435e76';
    const steel = '#7594a9', silver = '#bfd4db', ice = '#efffff', cyan = '#47eeff';
    const blue = '#098eff', gold = '#ffba42', amber = '#ff7325', violet = '#9260ff', emerald = '#54f0b0';
    const cold = [0.2, 0.92, 1.35], warm = [1.25, 0.55, 0.15], sun = [1.2, 0.85, 0.25];
    const arcLight = [0.65, 0.45, 1.35];

    function emitLight(fn, x, y, radius, rgb, power) {
      if (typeof fn === 'function' && power > 0.01 && radius > 0 &&
          finite(x) && finite(y) && finite(radius) && finite(power) &&
          finite(rgb[0]) && finite(rgb[1]) && finite(rgb[2])) {
        fn(x, y, radius, rgb[0], rgb[1], rgb[2], power);
      }
    }
    function offsetLight(fn, u, a, x, y, radius, rgb, power) {
      if (fn) emitLight(fn, u.x + x * cos(a) - y * sin(a), u.y + x * sin(a) + y * cos(a), radius, rgb, power);
    }

    // Fixed arguments let hot paths reuse painters without closures or rest arrays.
    function at(c, x, y, angle, paint, sx = 1, sy = sx, alpha = 1, p0, p1, p2, p3, p4) {
      if (!(alpha > 0) || !finite(x) || !finite(y) || !finite(angle) || !finite(sx) || !finite(sy)) return;
      c.save();
      try {
        c.translate(x, y);
        if (angle) c.rotate(angle);
        if (sx !== 1 || sy !== 1) c.scale(sx, sy);
        if (alpha < 1) c.globalAlpha *= alpha;
        paint(c, p0, p1, p2, p3, p4);
      } finally { c.restore(); }
    }
    function rect(c, color, x, y, w, h) { c.fillStyle = color; c.fillRect(x, y, w, h); }
    function oval(c, color, x, y, rx, ry = rx) {
      c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, TAU); c.fillStyle = color; c.fill();
    }
    function stroke(c, color, w) { c.strokeStyle = color; c.lineWidth = w; c.stroke(); }
    function line(c, color, w, x, y, X, Y) {
      c.beginPath(); c.moveTo(x, y); c.lineTo(X, Y); stroke(c, color, w);
    }
    function ring(c, color, w, x, y, r, a = 0, b = TAU) {
      c.beginPath(); c.arc(x, y, r, a, b); stroke(c, color, w);
    }
    function brackets(c, color, w, r, n, spin, coverage) {
      for (let i = 0; i < n; i++) {
        const a = spin + i * TAU / n;
        ring(c, color, w, 0, 0, r, a, a + coverage * TAU / n);
      }
    }
    function path(c, p) {
      c.beginPath(); c.moveTo(p[0], p[1]);
      for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
    }
    function poly(c, color, p) { path(c, p); c.closePath(); c.fillStyle = color; c.fill(); }
    function regular(n, r, a = 0, x = 0, y = 0) {
      const p = [];
      for (let i = 0; i < n; i++, a += TAU / n) p.push(x + r * cos(a), y + r * sin(a));
      return p;
    }
    function glow(c, color, x, y, r, power = 1) {
      const a = c.globalAlpha, blend = c.globalCompositeOperation;
      try {
        c.globalCompositeOperation = 'lighter';
        c.globalAlpha = a * power * 0.12; oval(c, color, x, y, r);
        c.globalAlpha = a * power * 0.28; oval(c, color, x, y, r * 0.64);
        c.globalAlpha = a * power * 0.48; oval(c, color, x, y, r * 0.34);
      } finally { c.globalAlpha = a; c.globalCompositeOperation = blend; }
    }
    function paintFlare(c, hot) {
      glow(c, hot ? amber : blue, 0, 0, 1.25);
      c.globalCompositeOperation = 'lighter';
      c.beginPath(); c.moveTo(-0.22, 0); c.lineTo(0.16, -0.31); c.lineTo(1.65, 0); c.lineTo(0.16, 0.31); c.closePath();
      c.fillStyle = hot ? gold : cyan; c.fill();
      c.beginPath(); c.moveTo(0, -0.15); c.lineTo(1.1, 0); c.lineTo(0, 0.15); c.closePath();
      c.fillStyle = ice; c.fill();
      line(c, ice, 0.09, 0.09, -0.72, 0.09, 0.72);
      oval(c, ice, 0.1, 0, 0.21);
    }
    function flare(c, x, y, size, heat, hot = false) {
      if (heat <= 0) return;
      const r = size * (0.45 + 0.55 * heat);
      at(c, x, y, 0, paintFlare, r, r, min(1, heat * 2.5), hot);
    }
    function paintJet(c, hot) {
      c.globalCompositeOperation = 'lighter';
      c.beginPath(); c.moveTo(0, -1); c.lineTo(-1, 0); c.lineTo(0, 1); c.closePath();
      c.fillStyle = hot ? 'rgba(255,75,13,.48)' : 'rgba(4,103,255,.58)'; c.fill();
      c.beginPath(); c.moveTo(0, -0.65); c.lineTo(-0.71, 0); c.lineTo(0, 0.65); c.closePath();
      c.fillStyle = hot ? gold : cyan; c.fill();
      c.beginPath(); c.moveTo(0, -0.42); c.lineTo(-0.38, 0); c.lineTo(0, 0.42); c.closePath();
      c.fillStyle = ice; c.fill();
    }
    function jet(c, x, y, length, width, hot) {
      at(c, x, y, 0, paintJet, length, width, 1, hot);
    }

    // Offscreen sprite cache: Hi-DPI up to 256px (fits ChaosGL2 hot Page 0 <=256px bucket!)
    // Direct slot tables eliminate per-frame string concatenations and Map lookups.
    const cache = new Map();
    const slots = {
      robo: [null, null, null, null],
      rifle: [null, null, null, null],
      torso: [null, null, null, null],
      cannon: [null, null, null, null],
      truck: [null, null, null, null],
      rack: [null, null, null, null],
      airframe: [null, null, null, null],
      duct: [null, null, null, null],
      vtolShadow: [null, null, null, null],
      spireBase: [null, null, null, null],
      spireCrown: [null, null, null, null],
      link: [null, null],
      missile: { mlrs: null, micro: null, smart: null },
      foot: null, dome: null, lander: null, petal: null, tire: null, fan: null
    };
    let _bakeCount = 0;
    function clearCache() {
      cache.clear();
      for (let i = 0; i < 4; i++) {
        slots.robo[i] = slots.rifle[i] = slots.torso[i] = slots.cannon[i] = null;
        slots.truck[i] = slots.rack[i] = slots.airframe[i] = slots.duct[i] = null;
        slots.vtolShadow[i] = slots.spireBase[i] = slots.spireCrown[i] = null;
      }
      slots.link[0] = slots.link[1] = null;
      slots.missile.mlrs = slots.missile.micro = slots.missile.smart = null;
      slots.foot = slots.dome = slots.lander = slots.petal = slots.tire = slots.fan = null;
    }
    function bake(name, lv, w, h, paint) {
      const key = name + '_' + lv;
      const hit = cache.get(key);
      if (hit !== undefined) return hit;
      if (typeof document === 'undefined') return null;
      const img = document.createElement('canvas');
      // High-DPI density up to 256px max dimension for razor-sharp Retina/Zoom clarity on ChaosGL2 Page 0
      const density = min(10, 256 / max(w, h));
      img.width = min(256, ceil(w * density));
      img.height = min(256, ceil(h * density));
      const g = img.getContext('2d');
      if (!g) return null;
      g.translate(img.width / 2, img.height / 2);
      g.scale(img.width / w, img.height / h);
      g.lineJoin = 'round';
      paint(g, lv);
      const part = { img, w, h };
      cache.set(key, part);
      _bakeCount++;
      return part;
    }
    function stamp(c, part) {
      if (part) c.drawImage(part.img, -part.w / 2, -part.h / 2, part.w, part.h);
    }
    function plate(c, p, color = slate, inset = 0.18, seam = 0.55) {
      let x = 0, y = 0;
      for (let i = 0; i < p.length; i += 2) { x += p[i]; y += p[i + 1]; }
      x *= 2 / p.length; y *= 2 / p.length;
      const q = p.map((v, i) => v + ((i % 2 ? y : x) - v) * inset);
      poly(c, color, p);
      stroke(c, ink, seam * 2);
      poly(c, color, p);
      for (let j = 0, i = p.length - 2; j < p.length; i = j, j += 2) {
        const d = (p[i] + p[j] - 2 * x) * 0.45 + p[i + 1] + p[j + 1] - 2 * y;
        poly(c, d < 0 ? 'rgba(201,234,255,.42)' : 'rgba(0,6,21,.52)',
          [p[i], p[i + 1], p[j], p[j + 1], q[j], q[j + 1], q[i], q[i + 1]]);
      }
    }
    function mirror(c, paint) { for (const s of sides) at(c, 0, 0, 0, () => paint(s), 1, s); }
    function pivot(c, x, y, r, color) {
      oval(c, ink, x, y, r);
      oval(c, steel, x, y, r * 0.79);
      oval(c, black, x, y, r * 0.58);
      oval(c, color, x, y, r * 0.32);
    }
    function chevron(c, x, y, size, color) {
      c.beginPath();
      c.moveTo(x - size * 0.6, y - size); c.lineTo(x, y); c.lineTo(x - size * 0.6, y + size);
      stroke(c, color, size * 0.46);
    }

    // ---- 1. Autonomous Robo-Soldiers ----
    function bakeRoboBody(lv) {
      return slots.robo[lv] || (slots.robo[lv] = bake('robo', lv, 12, 11, c => {
        mirror(c, () => {
          if (lv === 3) plate(c, [-5, 4.4, -3, 1, 0, 2, -1, 3.2], steel, 0.27, 0.28);
          plate(c, [-3.3, 0.7, -2.2, 3.6, 0.5, 4.3, 2.2, 3.1, 1.7, 0.7], slate, 0.24, 0.34);
          line(c, lv > 1 ? gold : silver, 0.62, -1.9, 3.1, 0.4, 3.65);
        });
        plate(c, [-4, -1.5, -2, -2.6, 2, -1.3, 2, 1.3, -2, 2.6, -4, 1.5], navy, 0.2, 0.32);
        chevron(c, -2.15, 0, 1.36, cyan);
        plate(c, [-1, -1.45, 1, -2, 3.2, -1.36, 3.5, 1, 1, 2, -1, 1.45], steel, 0.22, 0.32);
        rect(c, ink, 1.3, -1.82, 1.8, 3.64);
        rect(c, cyan, 1.72, -1.6, 0.91, 3.2);
        rect(c, ice, 1.9, -0.9, 0.45, 1.8);
      }));
    }
    function bakeRifle(lv) {
      return slots.rifle[lv] || (slots.rifle[lv] = bake('rifle', lv, 10, 3, c => {
        rect(c, ink, -4.45, -1, 8.9, 2);
        rect(c, steel, -3.9, -0.67, 3.9, 1.34);
        rect(c, navy, -2.9, -0.6, 1.7, 1.2);
        rect(c, cyan, -0.65, -0.34, 4.95, 0.68);
        if (lv === 3) {
          for (const s of sides) line(c, cyan, 0.34, 0.2, 0.86 * s, 4.6, 0.86 * s);
        } else rect(c, silver, 3.3, -0.93, 0.63, 1.86);
      }));
    }
    function drawRoboSoldier(c, r, time = 0, isAAA, submitLight, heavyLoad) {
      const a = r.ang || 0, lv = tier(r), scale = (1 + 0.055 * (lv - 1)) * drawScale(r);
      const phase = r.stridePhase || 0, step = sin(phase) * 2.55 * sat(r.speed ?? 1);
      const L = sat(r.recoilL), R = sat(r.recoilR);
      const bodySpr = bakeRoboBody(lv), rifleSpr = bakeRifle(lv);
      at(c, r.x, r.y, a, () => {
        oval(c, 'rgba(0,7,16,.48)', -0.4, 0.45, 5.2, 5.9);
        for (let si = 0; si < 2; si++) {
          const s = sides[si];
          const x = step * s - 1.45, y = s * 2.45, lift = max(0, s * cos(phase));
          line(c, ink, 2.6, 0, s, x, y);
          rect(c, ink, x - 1.7, y - 1.16, 3.95, 2.32);
          rect(c, lift > 0.25 ? steel : slate, x - 1.4, y - 0.78, 3.2, 1.56);
          rect(c, silver, x + 1, y - 0.77, 0.52, 1.54);
          const kick = s < 0 ? L : R, hand = 2.15 - kick * 1.85, elbow = -0.85 - kick;
          c.beginPath(); c.moveTo(0, 3 * s); c.lineTo(elbow, 5.15 * s); c.lineTo(hand, 4.65 * s);
          stroke(c, ink, 2.45);
          stroke(c, steel, 1.38);
          pivot(c, elbow, 5.15 * s, 1.08, cyan);
          at(c, hand + 1, 4.9 * s, 0, stamp, 1, 1, 1, rifleSpr);
          if (kick > 0.05) flare(c, hand + 5.5, 4.9 * s, 3.2, kick);
        }
        stamp(c, bodySpr);
        if (!heavyLoad) glow(c, cyan, 2.2, 0, 2.4, 0.55 + 0.18 * sin(time * 5));
      }, scale);
      const f = max(L, R);
      if (isAAA && f > 0.25) {
        offsetLight(submitLight, r, a, (7.65 - 1.85 * f) * scale,
          (R > L ? 4.9 : -4.9) * scale, 18, cold, f * 0.9);
      }
    }

    // ---- 2. Vanguard Combat Mech (2-Bone IK + Drop-Pod + Aegis Shield) ----
    function bakeFoot() {
      return slots.foot || (slots.foot = bake('foot', 1, 14, 10, c => {
        plate(c, [-5, -2.5, -2, -3.6, 2, -3, 2, 3, -2, 3.6, -5, 2.5], navy);
        for (let i = -1; i <= 1; i++) {
          at(c, 1, i * 2.45, i * 0.15, () => {
            plate(c, [-0.5, -1, 3.5, -1, 4.65, -0.45, 4.65, 0.73, 0, 1], slate, 0.21, 0.32);
            rect(c, gold, 3.2, -0.86, 0.82, 1.66);
          });
        }
        pivot(c, -1, 0, 2.6, silver);
      }));
    }
    function bakeLink(shin) {
      const idx = shin ? 1 : 0;
      return slots.link[idx] || (slots.link[idx] = bake('link', idx, 10, 7, c => {
        rect(c, ink, -4.25, -2.1, 8.5, 4.2);
        for (const s of sides) line(c, silver, 0.85, -4, 1.48 * s, 4, 1.48 * s);
        plate(c, [-3.8, -2.55, 0.1, -2.55, 2.1, -1.42, 2.1, 1.42, 0.1, 2.55, -3.8, 2.55],
          shin ? slate : navy, 0.19, 0.33);
        rect(c, shin ? gold : steel, -0.9, -2.2, 0.88, 4.4);
      }));
    }
    function link(c, x, y, X, Y, shin) {
      at(c, (x + X) / 2, (y + Y) / 2, atan2(Y - y, X - x),
        stamp, hypot(X - x, Y - y) / 8.5, 1, 1, bakeLink(shin));
    }
    function leg(c, m, s) {
      const phase = (m.stepPhase || 0) + (s < 0 ? PI : 0);
      const speed = sat(m.speed), lift = max(0, cos(phase)) * speed;
      const hx = -3, hy = s * 5.4;
      const x = -5 + sin(phase) * 8 * speed, y = s * (15.2 + 1.3 * lift);
      oval(c, 'rgba(0,6,14,.45)', x + 1, y + 1, 6.5, 4.3);
      const fx = x - 1.4 * lift, fy = y - 1.7 * lift;
      const scale = 1 + 0.14 * lift;
      at(c, fx, fy, s * (0.12 + lift * 0.16), stamp, scale, scale, 1, bakeFoot());
      // Analytic 2-bone IK circle intersection
      const dx = fx - hx, dy = fy - hy, d = max(0.001, hypot(dx, dy));
      const thigh = 8.6, shin = 8.1;
      const along = (thigh * thigh - shin * shin + d * d) / (2 * d);
      const bend = s * sqrt(max(0, thigh * thigh - along * along));
      const kx = hx + (dx * along - dy * bend) / d;
      const ky = hy + (dy * along + dx * bend) / d;
      link(c, kx, ky, fx, fy, true);
      link(c, hx, hy, kx, ky, false);
      pivot(c, kx, ky, 3.05, gold);
      line(c, silver, 1.22, -1.4, 3 * s, kx + 2, ky);
      line(c, navy, 2.18, -1.4, 3 * s, (kx + 1) / 2, (ky + 3 * s) / 2);
      const stomp = max(0, 1 - abs(cos(phase)) * 4) * speed;
      if (stomp && sin(phase) > 0) {
        at(c, x, y, 0, ring, 1, 0.74, stomp, 'rgba(223,218,182,.55)', 0.9, 0, 0, 8 - 3 * stomp);
      }
    }
    function tubes(c, count, heat, side = 1) {
      for (let i = 0; i < count; i++) {
        const x = -5.5 + (i - (count - 1) * 0.5) * 1.95;
        const y = 9.75 * side;
        if (heat) glow(c, amber, x, y, 2.6, heat);
        else {
          oval(c, steel, x, y, 0.95, 1.35);
          oval(c, ink, x, y, 0.72, 1.07);
          oval(c, '#814324', x, y, 0.37, 0.65);
        }
      }
    }
    function bakeMechTorso(lv) {
      return slots.torso[lv] || (slots.torso[lv] = bake('torso', lv, 24, 30, c => {
        plate(c, [-9, -6, -5, -11, 3, -11, 6, -6, 8, 0, 6, 6, 3, 11, -5, 11, -9, 6], navy);
        mirror(c, () => {
          plate(c, [-10, 3, -5, 3, -2, 7, -5, 8, -10, 6], black, 0.15, 0.4);
          for (let i = 0; i < 4; i++) line(c, steel, 0.52, -9 + i * 1.1, 3.8, -8.4 + i * 1.1, 6);
          plate(c, [-10, 8, -7.8, 6.8, 0.5, 7.6, 3, 10, 1, 13.3, -7, 13.3, -10, 11.5], slate);
          rect(c, ink, -9.1, 8.13, 7.75, 3.27);
          tubes(c, lv + 1, 0);
          rect(c, gold, -7, 11.9, 6.2, 0.81);
          plate(c, [-1, 5, 3, 4.5, 7, 6.8, 5.8, 11.8, 2.1, 13.1, -0.9, 10.7], lv === 3 ? steel : slate);
          poly(c, gold, [0.5, 6, 1.8, 5.64, 4.65, 11.78, 3.2, 12.27]);
          line(c, ink, 0.48, 1.15, 6, 4, 12);
          plate(c, [-6, 1, 4, 1.5, 8.5, 3.6, 6.8, 6.5, -0.4, 7.3, -5, 5], slate);
          line(c, silver, 0.65, 1.2, 6.28, 6.4, 5.64);
          if (lv >= 2) line(c, cyan, 0.64, -3.9, 4.5, -1, 6.23);
          if (lv === 3) plate(c, [-10, 1, -6, 0.5, -6, 3.7, -10.6, 2.8], gold, 0.31, 0.35);
        });
        plate(c, [2, -3.4, 7, -4, 9.8, -2, 9.8, 2, 7, 4, 2, 3.4], navy);
        path(c, [7, -3, 8.3, -1.75, 8.3, 1.75, 7, 3]);
        stroke(c, cyan, 1.25);
        chevron(c, -5.6, 0, 2.2, gold);
        plate(c, regular(8, 5.3, PI / 8), steel, 0.15);
        oval(c, ink, 0, 0, 4.35);
        brackets(c, gold, 1.05, 3.72, 6, 0, 0.8);
        oval(c, '#146388', 0, 0, 2.82);
        ring(c, cyan, 0.6, 0, 0, 2.52);
      }));
    }
    function bakeCannon(lv) {
      return slots.cannon[lv] || (slots.cannon[lv] = bake('cannon', lv, 18, 8, c => {
        rect(c, ink, -6, -2.32, 14, 4.64);
        if (lv === 1) {
          for (let i = -1; i <= 1; i++) rect(c, slate, -2, 1.5 * i - 0.49, 10, 0.98);
          for (const x of [-1, 4.6, 7.3]) rect(c, black, x, -2.65, 0.86, 5.3);
        } else {
          rect(c, blue, -2, -1.64, 9.3, 3.28);
          for (let i = 0; i < 5; i++) rect(c, cyan, -1 + i * 1.45, -1.97, 0.78, 3.94);
          mirror(c, () => {
            plate(c, [-2, 1.52, 5, 1.52, 7, 2.56, -3, 2.92], lv === 3 ? gold : steel, 0.25, 0.33);
          });
          rect(c, ink, 6, -2.8, 2.3, 5.6);
          rect(c, cyan, 7.3, -2.25, 0.64, 4.5);
        }
        plate(c, [-8, -2.1, -5, -3.25, -1.75, -2.43, -1.75, 2.43, -5, 3.25, -8, 2.1], slate, 0.2, 0.4);
        rect(c, gold, -4, -2.48, 1, 4.96);
      }));
    }
    function cannon(c, lv, s, recoil, time, q) {
      stamp(c, bakeCannon(lv));
      if (lv === 1) {
        for (let i = 0; i < 3; i++) {
          const a = time * 15 + recoil * 12 + i * TAU / 3;
          if (cos(a) > -0.38) {
            const y = 1.72 * sin(a);
            line(c, cos(a) > 0.62 ? silver : steel, 0.65, 0, y, 4.52, y);
            line(c, steel, 0.62, 5.6, y, 7.27, y);
          }
        }
        if (recoil) glow(c, amber, 8, 0, 5, recoil);
      } else {
        glow(c, blue, 3, 0, 4.2 + q * 2, 0.48 + 0.16 * sin(time * 8 + s) + q * 0.52);
        if (q > 0) {
          // Sequentially excite the five windings on the baked barrel.
          const alpha = c.globalAlpha;
          c.globalCompositeOperation = 'lighter';
          for (let i = 0; i < 5; i++) {
            const heat = sat(q * 6 - i);
            if (!heat) break;
            c.globalAlpha = alpha * heat * (0.42 + 0.22 * pulse(time * 30 - i));
            rect(c, cyan, -1.18 + i * 1.45, -2.55, 1.14, 5.1);
          }
          c.globalAlpha = alpha;
          glow(c, cyan, 7.7, 0, 2.5 + q * 2, q * q * 0.86);
        }
      }
      flare(c, 8.25, 0, lv === 1 ? 5 : 8.5, recoil, lv === 1);
    }
    function bakeDome() {
      return slots.dome || (slots.dome = bake('dome', 1, 64, 64, c => {
        const wash = c.createRadialGradient(-6, -9, 3, 0, 0, 30);
        wash.addColorStop(0, 'rgba(100,240,255,.12)');
        wash.addColorStop(0.66, 'rgba(12,113,255,.035)');
        wash.addColorStop(1, 'rgba(30,222,255,.32)');
        oval(c, wash, 0, 0, 30);
        c.beginPath(); c.arc(0, 0, 30, 0, TAU); c.clip();
        for (let i = -5; i <= 5; i++) for (let j = -5; j <= 5; j++) {
          const x = 6.6 * i, y = 4.4 * sqrt(3) * (j + 0.5 * (i & 1));
          path(c, regular(6, 4.38, 0, x, y));
          c.closePath();
          stroke(c, hypot(x, y) > 21 ? 'rgba(117,241,255,.46)' : 'rgba(91,214,255,.13)', 0.22);
        }
      }));
    }
    function shield(c, m, time) {
      const r = m.shieldR ?? 28, f = sat(m.shieldFlash);
      if (r <= 0) return;
      at(c, 0, 0, 0, () => {
        stamp(c, bakeDome());
        ring(c, cyan, 0.55, 0, 0, 30);
        brackets(c, cyan, 1.25, 31, 6, time * 0.7, 0.43);
        brackets(c, ice, 0.55, 28.6, 3, -time * 0.84, 0.19);
        if (f) at(c, 0, 0, 0, () => {
          c.globalCompositeOperation = 'lighter';
          oval(c, 'rgba(73,216,255,.34)', 0, 0, 30);
          ring(c, ice, 2.4, 0, 0, 30);
          ring(c, cyan, 1, 0, 0, 34 - 4 * f);
        }, 1, 1, f);
      }, r / 30, r / 30, 0.83 + 0.14 * sin(time * 3.1) + 0.17 * f);
    }
    function walker(c, m, lv, time, lamp, scale) {
      const legs = m.legAng || 0, a = m.torsoAng ?? legs;
      const L = sat(m.recL), R = sat(m.recR), f = max(L, R), heat = sat(m.mslFl);
      const beat = pulse(4 * time), flash = sat(m.shieldFlash);
      const sink = abs(sin(m.stepPhase || 0)) * sat(m.speed) * 0.83;
      at(c, 0, 0, 0, () => {
        oval(c, 'rgba(0,6,16,.46)', 1.4, 2, 15.5, 13.6);
        at(c, 0, 0, legs, () => {
          for (const s of sides) leg(c, m, s);
          pivot(c, -2, 0, 8.6, gold);
          brackets(c, gold, 1.1, 7.8, 8, 0, 0.46);
        });
        at(c, 0, sink, a, () => {
          const q = sat(m.coilCharge);
          at(c, 10.3 - 3 * L, -11.45, 0, cannon, 1, 1, 1, lv, -1, L, time, q);
          at(c, 10.3 - 3 * R, 11.45, 0, cannon, 1, 1, 1, lv, 1, R, time, q);
          stamp(c, bakeMechTorso(lv));
          if (heat) for (const s of sides) tubes(c, lv + 1, heat, s);
          glow(c, cyan, 0, 0, 5.5, 0.67 + 0.26 * beat);
          oval(c, ice, 0, 0, 1.34 + 0.42 * beat);
        });
      }, scale);
      emitLight(lamp, m.x, m.y + sink * scale, 48 + flash * 18, cold, 0.85 + 0.24 * beat + flash);
      // Plasma muzzle lights are paired with their impacts in drawApexFx.
      if (lv === 1 && f) {
        offsetLight(lamp, m, a, (18.55 - 3 * f) * scale, (R > L ? 11.45 : -11.45) * scale,
          32, sun, 1.65 * f);
      } else if (heat) {
        offsetLight(lamp, m, a, -6 * scale, 0, 32, warm, heat * 1.2);
      }
    }
    function bakePodBase() {
      return slots.lander || (slots.lander = bake('lander', 1, 44, 44, c => {
        plate(c, regular(6, 20.5), '#433d3c', 0.14, 1);
        plate(c, regular(6, 17.2), black, 0.2, 0.9);
        ring(c, cyan, 1.35, 0, 0, 13.1);
        for (let i = 0; i < 6; i++) at(c, 0, 0, i * PI / 3, () => {
          rect(c, ink, 14.8, -2.6, 3.85, 5.2);
          rect(c, amber, 15.6, -1.85, 1, 3.7);
        });
      }));
    }
    function bakePetal() {
      return slots.petal || (slots.petal = bake('petal', 1, 20, 28, c => {
        plate(c, [-8, 0, 4, -11.8, 8, -6.1, 8, 6.1, 4, 11.8], '#554f49', 0.21, 0.74);
        plate(c, [-5, 0, 3.5, -8.8, 6, -4, 6, 4, 3.5, 8.8], navy);
        chevron(c, 3.6, 0, 4, gold);
        line(c, cyan, 0.8, -4, -1.5, 3, -8.5);
        for (let i = -2; i <= 2; i++) rect(c, ink, 4.2, i * 1.29, 2.75, 0.75);
      }));
    }
    function petals(c, open) {
      for (let i = 0; i < 4; i++) at(c, 0, 0, i * PI / 2 + PI / 4, () => {
        at(c, 8.5 + open * 18, 0, 0, () => stamp(c, bakePetal()), 1 - 0.52 * sin(open * PI), 1);
      });
    }
    function descent(c, m, t, lamp) {
      const z = (m.dropT - 0.55) * 420, x = -0.39 * z, a = atan2(1, 0.39);
      const lock = pulse(t * 13);
      oval(c, 'rgba(8,185,237,.14)', 0, 0, 21);
      ring(c, cyan, 0.74, 0, 0, 21);
      brackets(c, gold, 1.36, 24 + lock * 2, 4, t * 2, 0.68);
      for (let i = 0; i < 4; i++) at(c, 0, 0, i * PI / 2, () => line(c, ice, 1.1, 13, 0, 26, 0));
      at(c, x, -z, a, () => {
        jet(c, 8, 0, 86 + 13 * sin(t * 49), 23, false);
        for (let i = 0; i < 16; i++) {
          const p = (t * 2.8 + i * 0.618) % 1, y = (i % 2 ? -1 : 1) * (14 + 19 * p) * (0.8 + 0.2 * sin(i * 41));
          line(c, i % 3 ? cyan : gold, 1 - p * 0.74, -88 * p, y, -88 * p - 7, y * 1.08);
        }
        stamp(c, bakePodBase());
        petals(c, 0);
        glow(c, blue, 14, 0, 27);
        ring(c, cyan, 5, 0, 0, 20, -1.78, 1.78);
        ring(c, ice, 2.8, 0, 0, 21, -1.48, 1.48);
        flare(c, 21, 0, 7, 0.91);
      });
      emitLight(lamp, m.x + x, m.y - z, 75, cold, 2.2);
    }
    function drawCombatMech(c, m, time = 0, isAAA, submitLight) {
      if (!finite(time)) time = 0;
      const lv = tier(m), lamp = isAAA && submitLight, baseScale = drawScale(m);
      at(c, m.x, m.y, 0, () => {
        if (m.dropT > 0.55) return descent(c, m, time, lamp);
        if (m.dropT > 0) {
          const open = 1 - m.dropT / 0.55, fade = sat((1 - open) * 4);
          at(c, 0, 0, 0, () => {
            stamp(c, bakePodBase());
            glow(c, cyan, 0, 0, 24, 1 - open);
            if (open > 0.48) petals(c, open);
          }, 1, 1, fade);
          walker(c, m, lv, time, lamp, (0.72 + 0.28 * open) * baseScale);
          if (open <= 0.48) petals(c, open);
          for (let i = 0; i < 12; i++) {
            const a = i * TAU / 12, r = 14 + open * (10 + 7 * sin(i * 13));
            at(c, r * cos(a), r * sin(a) - open * 9, 0, () => {
              oval(c, 'rgba(195,238,255,.42)', 0, 0, 4 + 6 * open, 3 + 4 * open);
              oval(c, 'rgba(87,227,255,.36)', 0, 1, 3);
            }, 1, 1, 1 - open);
          }
          return;
        }
        walker(c, m, lv, time, lamp, baseScale);
        if (lv === 3) shield(c, m, time);
      });
    }

    // ---- 3. Mobile MLRS Battery ----
    function bakeTire() {
      return slots.tire || (slots.tire = bake('tire', 1, 6, 4, c => {
        rect(c, ink, -2.61, -1.55, 5.22, 3.1);
        for (let i = -2; i <= 2; i++) line(c, '#344150', 0.59, i - 0.26, -1.31, i + 0.26, 1.31);
      }));
    }
    function bakeMlrsHull(lv) {
      return slots.truck[lv] || (slots.truck[lv] = bake('truck', lv, 32, 16, c => {
        plate(c, [-14, -5.6, 8, -5.6, 14, -4.7, 14, 4.7, 8, 5.6, -14, 5.6], navy);
        mirror(c, () => {
          rect(c, steel, -13.7, 4.7, 27, 0.76);
          rect(c, ink, -13, 3.47, 17, 1);
          rect(c, amber, -14, 3, 0.9, 2);
          for (let i = 0; i < 3; i++) rect(c, lv > 1 ? gold : steel, 0.5 + i * 1.24, 3.48, 0.62, 1.6);
        });
        pivot(c, -5, 0, 5.32, gold);
        plate(c, [4, -5.65, 10.9, -5.65, 14.3, -3.91, 14.3, 3.91, 10.9, 5.65, 4, 5.65], slate);
        plate(c, [4.2, -4, 8, -4.3, 9, -3.4, 9, 3.4, 8, 4.3, 4.2, 4], steel, 0.17, 0.31);
        mirror(c, () => {
          plate(c, [9, 0.41, 11.86, 0.41, 11.2, 3.83, 9, 4.67], '#17658d', 0.21, 0.32);
          line(c, cyan, 0.63, 9.51, 0.65, 9.51, 4.04);
          rect(c, ice, 13.22, 2, 0.84, 1.7);
          if (lv === 3) rect(c, gold, 5.54, 4.5, 4.84, 0.71);
        });
        chevron(c, 7.8, 0, 1.93, navy);
      }));
    }
    function rack(c, lv, heat) {
      for (let i = 0; i <= lv; i++) for (let j = -1; j <= 1; j++) {
        const x = 7.25 - (lv - i) * 1.69, y = j * 2.46;
        if (heat) {
          glow(c, amber, x, y, 2.24, heat);
          oval(c, gold, x, y, 0.36 * heat, 0.74 * heat);
        } else {
          oval(c, steel, x, y, 0.83, 1.22);
          oval(c, ink, x + 0.1, y, 0.63, 1);
          oval(c, '#844832', x + 0.1, y, 0.33, 0.62);
        }
      }
    }
    function bakeMlrsPod(lv) {
      return slots.rack[lv] || (slots.rack[lv] = bake('rack', lv, 19, 13, c => {
        plate(c, [-8.38, -4, -7, -5.2, 6, -5.2, 8.3, -4, 8.3, 4, 6, 5.2, -7, 5.2, -8.38, 4], slate);
        rect(c, black, 6.3 - lv * 1.69, -3.91, 1.88 + lv * 1.69, 7.82);
        for (let j = -1; j <= 1; j++) {
          rect(c, navy, -8.36, j * 2.46 - 1, 13.95 - lv * 1.69, 2);
          rect(c, steel, -7.94, j * 2.46 - 0.8, 13.35 - lv * 1.69, 0.52);
        }
        rect(c, ink, -6.4, -4.87, 1.8, 9.74);
        rect(c, gold, -6, -4.63, 0.77, 9.26);
        rect(c, steel, -0.93, -4.8, 1.45, 9.6);
        chevron(c, -1.78, 0, 2.1, cyan);
        rack(c, lv, 0);
      }));
    }
    const truckAxles = [-11, -4.65, 4.6, 10.9];
    function drawMlrsTruck(c, u, time = 0, isAAA, submitLight) {
      const lv = tier(u), a = u.ang || 0, pod = u.podAng ?? a, sc = drawScale(u);
      const f = sat(u.fl), kick = sat(u.recoil), steer = max(-0.55, min(0.55, u.steer || 0));
      const x = u.x - 5 * sc * cos(a) - 1.7 * sc * kick * cos(pod);
      const y = u.y - 5 * sc * sin(a) - 1.7 * sc * kick * sin(pod);
      at(c, u.x, u.y, a, () => {
        oval(c, 'rgba(0,7,16,.44)', 0.8, 1.2, 16.6, 8.48);
        const tire = bakeTire();
        for (let s = -1; s <= 1; s += 2) for (let i = 0; i < truckAxles.length; i++) {
          const axle = truckAxles[i];
          at(c, axle, 5.86 * s, axle > 0 ? steer * (axle > 6 ? 1 : 0.72) : 0, stamp, 1, 1, 1, tire);
        }
        at(c, -0.7 * kick * cos(pod - a), -0.7 * kick * sin(pod - a), 0, () => stamp(c, bakeMlrsHull(lv)),
          1 - 0.042 * kick, 1 - 0.085 * kick);
      }, sc);
      at(c, x, y, pod, () => {
        if (f) at(c, -8.3, 0, 0, () => {
          jet(c, 0, 0, 13 + 9 * f + 2 * sin(time * 51), 4.7, true);
          for (let j = -1; j <= 1; j++) jet(c, 0, j * 2.65, 8 + 3 * sin(time * 71 + j), 1.4, true);
          glow(c, amber, -3, 0, 8);
        }, 1, 1, f);
        stamp(c, bakeMlrsPod(lv));
        if (f) rack(c, lv, f);
      }, (1 - 0.09 * kick) * sc, sc);
      if (isAAA && f) emitLight(submitLight, x - 11 * sc * cos(pod), y - 11 * sc * sin(pod), 44, warm, 2.0 * f);
    }

    // ---- 4. Heavy Stealth VTOL ----
    function bakeVtolHull(lv) {
      return slots.airframe[lv] || (slots.airframe[lv] = bake('airframe', lv, 46, 44, c => {
        mirror(c, () => {
          plate(c, [-9, 1, -18.6, 10.6, -13, 10, -6, 4], navy);
          line(c, steel, 0.54, -16, 9.4, -11, 4);
          plate(c, [-10, 3, -6.5, 10, -7, 12, 2.8, 20.6, 7.8, 18.8, 3.4, 10.4, 8, 3], navy, 0.12);
          poly(c, slate, [-6, 4, -2, 10.7, 5.72, 18, 2.67, 10.1, 6, 4]);
          poly(c, black, [-8, 5, -5, 11.7, 1.8, 17, -2.6, 10]);
          line(c, cyan, 0.66, -4.23, 12.3, 0.46, 16.62);
          line(c, steel, 0.61, 3.5, 10.5, 6.34, 16.7);
          if (lv === 3) line(c, gold, 1, -5, 10, -0.45, 14.3);
          for (let i = 0; i < min(lv, 2); i++) at(c, 0, 7.65 + i * 2.46, 0, () => {
            plate(c, [-4, -0.75, 4, -0.75, 6, 0, 4, 0.75, -4, 0.75], steel, 0.26, 0.31);
            rect(c, ink, -3.38, -1, 1.12, 2);
            rect(c, gold, 2.94, -0.72, 0.84, 1.44);
          });
          plate(c, [-16, 1, -12, 5.84, 3, 6.2, 10, 3.4, 4, 1], black);
          for (let i = 0; i < 4; i++) line(c, slate, 0.74, -12 + i * 1.46, 2, -10.4 + i * 1.46, 4.62);
          line(c, cyan, 0.74, -13.3, 4.12, -6.44, 5.17);
        });
        rect(c, ink, 12, -1.41, 9.48, 2.82);
        rect(c, cyan, 15, -0.47, 6.14, 0.94);
        plate(c, [-15, 0, -8, -4.3, 5, -4.73, 12, -3.1, 18, 0, 12, 3.1, 5, 4.73, -8, 4.3], navy, 0.11);
        poly(c, slate, [-13, 0, -5, -3.62, 5, -3.7, 14, 0]);
        poly(c, black, [-13, 0, 14, 0, 3.4, 3.76, -4, 3.45]);
        chevron(c, -5.5, 0, 2.2, lv === 1 ? silver : gold);
        plate(c, [1, 0, 4, -2.93, 9, -2.44, 13.94, 0, 9, 2.44, 4, 2.93], '#155784', 0.2, 0.46);
        poly(c, '#48bcde', [3, -0.4, 5, -2.3, 9, -1.9, 11.4, -0.4]);
        line(c, cyan, 0.63, 9, -1.86, 12.3, -0.39);
        line(c, ink, 0.74, 7.38, -2.55, 7.38, 2.55);
        mirror(c, () => line(c, cyan, 0.77, 12, 2.6, 15.46, 0.92));
      }));
    }
    function bakeVtolNacelle(lv) {
      return slots.duct[lv] || (slots.duct[lv] = bake('duct', lv, 19, 12, c => {
        plate(c, [-8.4, -2.53, -2, -4.8, 4, -4.63, 8.1, -1.82, 8.1, 1.82, 4, 4.63, -2, 4.8, -8.4, 2.53], slate);
        rect(c, ink, -8.6, -2.68, 3.2, 5.36);
        rect(c, cyan, -8.38, -2.14, 1, 4.28);
        oval(c, ink, 0.62, 0, 4.81);
        ring(c, steel, 0.58, 0.62, 0, 4.42);
        brackets(c, lv === 3 ? gold : cyan, 0.58, 3.84, 3, 0.36, 0.62);
        rect(c, cyan, 6.75, -1.42, 0.72, 2.84);
      }));
    }
    function bakeRotor() {
      return slots.fan || (slots.fan = bake('fan', 1, 8, 8, c => {
        oval(c, '#284860', 0, 0, 3.64);
        for (let i = 0; i < 9; i++) at(c, 0, 0, i * TAU / 9, () => {
          poly(c, 'rgba(172,211,229,.63)', [0.5, 0, 2.95, -1.91, 3.5, -0.66, 1, 0.51]);
        });
        ring(c, 'rgba(181,243,255,.4)', 0.82, 0, 0, 2.86);
        pivot(c, 0, 0, 1.56, cyan);
      }));
    }
    function bakeVtolShadow(lv) {
      return slots.vtolShadow[lv] || (slots.vtolShadow[lv] = bake('vtolShadow', lv, 48, 50, c => {
        stamp(c, bakeVtolHull(lv));
        for (const s of sides) at(c, 3, s * 18.8, 0, () => stamp(c, bakeVtolNacelle(lv)));
        c.globalCompositeOperation = 'source-in';
        rect(c, '#030916', -24, -25, 48, 50);
      }));
    }
    function paintNacelle(c, lv, time, bank, s) {
      jet(c, -8.15, 0, 12 + 2 * sin(39 * time + s) + 1.5 * sin(61 * time), 3.05, false);
      stamp(c, bakeVtolNacelle(lv));
      at(c, 0.62, 0, s * time * 22, stamp, 1, 0.92 - 0.14 * abs(bank), 1, bakeRotor());
      glow(c, blue, -8, 0, 5, 0.89);
      const strobe = Math.pow(pulse(time * 7 + s * 0.47), 12);
      const nav = s < 0 ? '#ff393b' : '#41ff92';
      oval(c, nav, 2, 4.52 * s, 0.86);
      glow(c, nav, 2, 4.52 * s, 3.6, strobe);
      if (strobe > 0.68) oval(c, ice, 2, 4.52 * s, 0.57);
    }
    function paintVtol(c, lv, time, bank, q, flash) {
      stamp(c, bakeVtolHull(lv));
      line(c, ice, 0.48, 4.6, bank * 1.4 - 1, 6.8, bank * 1.4 - 1.25);
      for (let s = -1; s <= 1; s += 2) {
        const tilt = -0.18 * bank + 0.042 * sin(time * 2.6 + s);
        at(c, 3, s * 18.8, tilt, paintNacelle, 1, 1, 1, lv, time, bank, s);
      }
      glow(c, cyan, -13, 0, 3.1, Math.pow(pulse(time * 7 + PI), 8));
      glow(c, cyan, 20.34, 0, 2 + 2.7 * pulse(time * 5), 0.6 + 0.34 * q);
      if (q > 0) {
        const alpha = c.globalAlpha, drive = q * q;
        c.globalCompositeOperation = 'lighter';
        c.globalAlpha = alpha * q;
        c.beginPath();
        c.moveTo(12, -2.55); c.lineTo(16, -1.24); c.lineTo(21.4, -1.24);
        c.moveTo(12, 2.55); c.lineTo(16, 1.24); c.lineTo(21.4, 1.24);
        stroke(c, 'rgba(9,125,255,.48)', 2.1 + drive);
        stroke(c, cyan, 0.52 + drive * 0.48);
        for (let i = 0; i < 3; i++) {
          const t = (q * 0.54 + drive * 0.78 + i / 3) % 1;
          chevron(c, 11.7 + t * 9.6, 0, 2.5 - t * 1.54, cyan);
        }
        ring(c, cyan, 0.62 + 0.46 * drive, 21, 0, 6.8 - 5 * q);
        glow(c, blue, 21, 0, 4.2 + drive * 3.1, 0.9);
        c.globalAlpha = alpha;
      }
      flare(c, 21.38, 0, 8, flash);
    }
    function drawStealthVtol(c, v, time = 0, isAAA, submitLight) {
      if (!finite(time)) time = 0;
      const lv = tier(v), a = v.ang || 0, bank = max(-1, min(1, v.bank || 0)), sc = drawScale(v);
      const squash = 1 - 0.22 * abs(bank), q = sat(v.railCharge);
      if (!v.noShadow) {
        at(c, v.x + 36, v.y + 42, a, stamp, sc, sc * squash, 0.42, bakeVtolShadow(lv));
      }
      at(c, v.x, v.y, a, paintVtol, sc, sc * squash, 1, lv, time, bank, q, sat(v.railFl));
      if (isAAA) {
        offsetLight(submitLight, v, a, -8 * sc, 0, 52, cold, 0.85 + 0.14 * sin(time * 39));
        if (q) offsetLight(submitLight, v, a, 21 * sc, 0, 19 + q * 17, cold, q * q * 0.68);
      }
    }

    // ---- 5. Arc-Plasma Spire ----
    function bakeSpireBase(lv) {
      return slots.spireBase[lv] || (slots.spireBase[lv] = bake('spireBase', lv, 30, 30, c => {
        plate(c, regular(8, 13.9, PI / 8), slate, 0.14, 0.72);
        plate(c, regular(8, 11.5, PI / 8), black);
        for (let i = 0; i < 8; i++) at(c, 0, 0, i * PI / 4, () => {
          for (let j = -1; j <= 1; j++) rect(c, steel, 9.44, j * 1.36 - 0.44, 3.83, 0.88);
          line(c, lv === 3 ? gold : cyan, 0.74, 7, 2.3, 11.7, 4.28);
          pivot(c, 11.94, 4.79, 1.12, ink);
        });
        ring(c, steel, 1.16, 0, 0, 8.22);
        brackets(c, cyan, 0.76, 7.12, 8, 0, 0.67);
      }));
    }
    function bakeSpireHead(lv) {
      return slots.spireCrown[lv] || (slots.spireCrown[lv] = bake('spireCrown', lv, 26, 26, c => {
        plate(c, regular(6, 6.67), navy, 0.16, 0.46);
        for (let i = 0; i < 3; i++) at(c, 0, 0, i * TAU / 3, () => {
          plate(c, [3, -2.3, 7, -3, 11.9, -1.3, 11.9, 1.3, 7, 3, 3, 2.3], lv === 3 ? gold : steel, 0.24);
          rect(c, ink, 5, -1.52, 6.8, 3.04);
          rect(c, cyan, 5, -0.6, 6.8, 1.2);
          for (let j = 0; j < lv; j++) rect(c, violet, 6.12 + j * 1.62, -1.72, 0.72, 3.44);
          oval(c, ice, 11.28, 0, 0.72, 1.12);
        });
        oval(c, ink, 0, 0, 4.92);
        ring(c, violet, 1.1, 0, 0, 4);
      }));
    }
    const noise = n => { const v = sin(n * 41.73) * 43758.5453; return v - floor(v); };
    const remaining = fx => sat((fx.life ?? 1) / (fx.max || 1));

    // Append a crooked leader to the current path. Bend is relative to its length.
    function filament(c, x, y, dx, dy, bend, seed) {
      const k = bend * (noise(seed) < 0.5 ? -1 : 1);
      const u = k * (0.42 + noise(seed + 1)), v = k * (0.28 + noise(seed + 2));
      c.moveTo(x, y);
      c.lineTo(x + dx * 0.32 - dy * u, y + dy * 0.32 + dx * u);
      c.lineTo(x + dx * 0.53 + dy * v, y + dy * 0.53 - dx * v);
      c.lineTo(x + dx * 0.78 - dy * k * 0.48, y + dy * 0.78 + dx * k * 0.48);
      c.lineTo(x + dx, y + dy);
    }

    // One batched fan of streaks. The seed stays fixed as the fronts travel outward.
    function sparkSpray(c, x, direction, seed, age, count, spread, reach, color, width, hotCore = false) {
      const travel = age * (2 - age);
      c.beginPath();
      for (let j = 0; j < count; j++) {
        const s = seed + j * 17;
        const a = direction + spread * ((j + 0.16 + 0.68 * noise(s)) * 2 / count - 1);
        const ux = cos(a), uy = sin(a), speed = reach * (0.54 + 0.58 * noise(s + 3));
        const start = 1.6 + travel * speed, end = start + speed * (0.56 - age * 0.35);
        c.moveTo(x + ux * start, uy * start);
        c.lineTo(x + ux * end, uy * end);
      }
      stroke(c, color, width);
      if (hotCore) stroke(c, ice, 0.46);
    }

    function paintSpire(c, sp, time, q, heavyLoad) {
      const lv = tier(sp), angle = finite(sp.ang) ? sp.ang : 0;
      const heat = smooth(sat((q - 0.45) / 0.55)), q2 = q * q;
      // Advance by accumulated turns as charge rises. This stays smooth even late in a run.
      const turns = q2 * (0.4 + 1.6 * q2), spin = time * 2.4 + turns * TAU;
      const phase = time * 1.7 + turns * 2.3, tick = floor(phase * 3);
      const beat = pulse(spin * 2 + time * 4), alpha = c.globalAlpha;
      oval(c, 'rgba(0,5,13,.49)', 1, 2, 14, 13.6);
      stamp(c, bakeSpireBase(lv));
      at(c, 0, 0, angle, stamp, 1, 1, 1, bakeSpireHead(lv));

      c.globalCompositeOperation = 'lighter';
      c.globalAlpha = alpha * (0.36 + 0.44 * q + 0.18 * beat);
      brackets(c, violet, 0.82 + q * 0.58, 16.4 - 10.6 * q2, 3, spin, 0.72);
      c.globalAlpha = alpha * (0.42 + 0.34 * q + 0.19 * (1 - beat));
      brackets(c, cyan, 0.62 + q * 0.48, 13.7 - 9.1 * q2, 6, -spin * 1.5, 0.51);

      // The three heated tracks follow the actual emitter tips on the rotating head.
      c.globalAlpha = alpha * (0.12 + 0.26 * q + 0.39 * heat);
      c.beginPath();
      for (let i = 0; i < 3; i++) {
        const a = angle + i * TAU / 3, ux = cos(a), uy = sin(a);
        c.moveTo(ux * 5, uy * 5); c.lineTo(ux * 11.35, uy * 11.35);
      }
      stroke(c, 'rgba(79,59,255,.48)', 3.4 + 1.2 * heat);
      stroke(c, cyan, 0.68 + 0.9 * heat);
      const count = q <= 0.45 ? 3 : heavyLoad ? 4 : 4 + floor(heat * 2.5);
      for (let i = 0; i < count; i++) {
        const tip = i < 3, a = tip ? angle + i * TAU / 3 : (i - 3) * PI * 0.75;
        const ux = cos(a), uy = sin(a), r = tip ? 11.28 : 13.1;
        const t = (phase + i * 0.38197) % 1, span = (r - 2.5) * min(1, 0.21 + 1.22 * t);
        const seed = tick + i * 47;
        c.globalAlpha = alpha * (0.14 + 0.32 * q + 0.54 * heat);
        if (tip) glow(c, blue, ux * r, uy * r, 2.15 + heat * 2.1, 0.82);
        c.beginPath();
        filament(c, ux * r, uy * r, -ux * span, -uy * span, 0.17 + 0.13 * heat, seed);
        stroke(c, tip ? violet : cyan, 0.64 + heat * 0.62);
        c.globalAlpha *= 0.34 + 0.48 * t;
        stroke(c, ice, 0.32 + heat * 0.34);
        oval(c, cyan, ux * (r - span), uy * (r - span), 0.48 + 0.58 * q);
      }

      if (q > 0.78) {
        const runaway = (q - 0.78) / 0.22;
        c.globalAlpha = alpha * (0.25 + 0.69 * runaway);
        c.beginPath();
        for (let i = 0; i < (heavyLoad ? 4 : 7); i++) {
          const seed = tick * 5 + i * 13;
          const a = i < 3 ? angle + i * TAU / 3 : spin + (i - 3) * PI / 2;
          const dir = a + (noise(seed) - 0.5) * 1.3;
          const r = i < 3 ? 11.28 : 3, length = (2.8 + 5.2 * noise(seed + 2)) * (0.6 + runaway);
          filament(c, r * cos(a), r * sin(a), length * cos(dir), length * sin(dir), 0.18, seed);
        }
        stroke(c, 'rgba(119,76,255,.53)', 1.76);
        stroke(c, cyan, 0.69);
      }
      c.globalAlpha = alpha;
      glow(c, violet, 0, 0, 6 + q * 7, 0.36 + q * 0.46);
      glow(c, cyan, 0, 0, 4 + q * 3, 0.26 + 0.46 * heat);
      c.globalCompositeOperation = 'source-over';
      oval(c, cyan, 0, 0, 2.48 + 1.22 * q);
      oval(c, ice, -0.44, -0.44, 1.22 + 0.78 * q + 0.32 * beat);
    }

    function fork(c, x, y, length, side, seed, width, capillary) {
      const dx = length * (0.25 + 0.74 * noise(seed)), dy = length * side;
      const bx = x + dx * (0.24 + 0.57 * noise(seed + 3)), by = y + dy * 0.55;
      c.beginPath();
      filament(c, x, y, bx - x, by - y, 0.19, seed);
      stroke(c, 'rgba(65,122,255,.38)', width * 2.6);
      stroke(c, cyan, width);
      c.beginPath();
      filament(c, bx, by, dx * (0.9 - 0.84 * noise(seed + 2)), dy * 0.43, 0.17, seed + 4);
      if (capillary) filament(c, bx, by, -dx * 0.48, dy * 0.37, 0.18, seed + 9);
      stroke(c, 'rgba(144,208,255,.86)', width * 0.63);
    }

    // Re-evaluate only the fork roots so each is welded to a step in the main stroke.
    function channelX(j, step, seed) {
      return step * (j + (noise(seed - j * 13) - 0.5) * 0.66);
    }
    function channelY(j, count, amplitude, seed) {
      const t = j / count;
      return amplitude * (sin(PI * t) * sin(t * 12 + seed * 0.19) * 0.55 + noise(seed + j * 7) - 0.5);
    }
    function paintHop(c, d, seed, age, width, heavyLoad) {
      c.globalCompositeOperation = 'lighter';
      const snap = seed + floor(age * 10), f = 1 - age;
      if (d > 0.01) {
        const count = min(heavyLoad ? 28 : 48, max(5, ceil(d / (heavyLoad ? 8 : 5.6))));
        const step = d / count, amplitude = min(10, d * 0.2);
        c.beginPath(); c.moveTo(0, 0);
        for (let j = 1; j < count; j++) {
          c.lineTo(channelX(j, step, snap), channelY(j, count, amplitude, snap));
        }
        c.lineTo(d, 0);
        stroke(c, 'rgba(116,58,255,.22)', 10.8 * width);
        stroke(c, 'rgba(36,178,255,.46)', 5.8 * width);
        stroke(c, cyan, 2.48 * width);
        stroke(c, ice, 0.94 * width + 0.16);
        const branches = heavyLoad ? 2 : d > 54 ? 3 : 2;
        const side = noise(snap) < 0.5 ? -1 : 1;
        for (let j = 0; j < branches; j++) {
          const key = snap + j * 23;
          const k = max(1, floor(count * (j + 0.26 + noise(key) * 0.56) / branches));
          const span = min(23, d * 0.35) * (0.48 + 0.67 * noise(key + 7));
          fork(c, channelX(k, step, snap), channelY(k, count, amplitude, snap), span, j & 1 ? -side : side,
            key, 0.53 + width * 0.47, !heavyLoad && j === 0 && d > 38);
        }
      }

      // This frame's local +X is the incoming direction. Even coincident hits splash.
      const r = 3.1 + 13 * age * (2 - age);
      ring(c, 'rgba(103,76,255,.42)', 1.4 + 2.1 * f, d, 0, r);
      ring(c, cyan, 0.68 + 0.65 * f, d, 0, r);
      const arcs = heavyLoad ? 3 : 4;
      c.beginPath();
      for (let j = 0; j < arcs; j++) {
        const a = j * TAU / arcs + seed + age * 2.7 + noise(snap + j) * 0.62;
        const dx = cos(a), dy = sin(a), span = (4.1 + r * 0.56) * (0.76 + noise(snap - j) * 0.6);
        filament(c, d + dx * 1.4, dy * 1.4, span * dx, span * dy, 0.22, snap + j);
      }
      stroke(c, 'rgba(145,180,255,.96)', 0.86 + f * 0.28);
      sparkSpray(c, d, 0, seed, age, heavyLoad ? 3 : 6, 1.43, 18, cyan, 0.68 + f * 0.42);
      glow(c, violet, d, 0, 6.6 + 3 * f, 0.79);
      oval(c, cyan, d, 0, 2.1 + f, 1.42 + 0.64 * f);
      oval(c, ice, d, 0, 1.1 + f * 0.38);
    }
    function chain(c, pts, f, heavyLoad, lamp) {
      const age = 1 - f, surge = sat(1 - age / 0.18);
      const restrike = Math.pow(pulse(age * TAU * 4.6), 4);
      const flash = surge + (1 - surge) * restrike * 0.78;
      const current = sqrt(f) * (0.61 + 0.39 * flash);
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        if (!validPoint(a) || !validPoint(b)) continue;
        const dx = b.x - a.x, dy = b.y - a.y, d = hypot(dx, dy);
        const seed = b.x * 0.31 + b.y + i * 137;
        if (!finite(d) || !finite(seed)) continue;
        const hopIdx = i - 1, taper = 1 / (1 + 0.06 * hopIdx);
        const width = taper * (0.78 + 0.38 * flash + 0.26 * surge);
        at(c, a.x, a.y, atan2(dy, dx), paintHop, 1, 1, current * taper, d, seed, age, width, heavyLoad);
        if (i <= 6) emitLight(lamp, b.x, b.y, (24 + current * 27) * taper, cold, 0.011 + 1.56 * current * taper);
      }
      return current;
    }
    function drawPlasmaSpire(c, sp, time = 0, isAAA, submitLight, heavyLoad) {
      if (!validPoint(sp)) return;
      const q = sat(sp.charge), sc = drawScale(sp), lamp = isAAA && submitLight;
      at(c, sp.x, sp.y, 0, paintSpire, sc, sc, 1, sp, finite(time) ? time : 0, q, heavyLoad);
      let peak = 0;
      if (sp.beams) for (let i = 0; i < sp.beams.length; i++) {
        const beam = sp.beams[i], f = remaining(beam), pts = beam.pts;
        if (!f || !pts || pts.length < 2) continue;
        peak = max(peak, chain(c, pts, f, heavyLoad, lamp));
      }
      emitLight(lamp, sp.x, sp.y, 34 + q * 20 + peak * 24, arcLight, 0.36 + q * q * 0.82 + 1.24 * peak);
    }

    // ---- 6. CBRN Seal Emblem (Thumbnails & Sealed Unit Indicator) ----
    function drawCbrnBadge(c, x, y, r, lv, time = 0) {
      const p = pulse(time * 3.2);
      at(c, x, y, 0, () => {
        plate(c, regular(6, r, PI / 6), navy, 0.16, 0.65);
        ring(c, emerald, 1.3, 0, 0, r * 0.72);
        brackets(c, cyan, 1.1, r * 0.86, 3, time * 0.8, 0.45);
        // Stylized biohazard / filtration trefoil + visor core
        for (let i = 0; i < 3; i++) {
          const a = -PI / 2 + i * TAU / 3;
          ring(c, lv >= 2 ? gold : emerald, 1.8, cos(a) * r * 0.28, sin(a) * r * 0.28, r * 0.24);
        }
        oval(c, ink, 0, 0, r * 0.2);
        oval(c, cyan, 0, 0, r * 0.13);
        glow(c, emerald, 0, 0, r * 0.55, 0.45 + 0.2 * p);
      });
    }
    function drawCbrnHalo(c, u, time = 0) {
      const p = pulse(time * 3.5 + (u.x || 0) * 0.05);
      at(c, u.x, u.y, 0, () => {
        brackets(c, 'rgba(90,245,185,.55)', 1.1, 13.5 + p * 1.2, 3, time * 0.7, 0.35);
      });
    }

    // ---- 7. Projectiles & Combat FX ----
    // Local +X runs from the muzzle to the hit. Signed lengths let the splash
    // fan back toward the shooter without reflecting the live canvas transform.
    function blastCone(c, x, length, half, bias, color) {
      c.beginPath();
      c.moveTo(x, 0);
      c.lineTo(x + length * 0.3, -half);
      c.lineTo(x + length, bias);
      c.lineTo(x + length * 0.24, half * 0.82);
      c.closePath(); c.fillStyle = color; c.fill();
    }
    function muzzleFlash(c, age, size, plasma) {
      if (age >= 0.55) return;
      const alpha = c.globalAlpha, t = age / 0.55, power = 1 - t;
      const radius = size * (0.31 + 1.05 * t * (2 - t));
      c.globalAlpha = alpha * power;
      ring(c, plasma ? 'rgba(255,144,38,.42)' : 'rgba(28,146,255,.48)', size * 0.27, 0, 0, radius);
      ring(c, plasma ? gold : cyan, 0.65 + power * 0.68, 0, 0, radius);
      const length = size * (0.72 + 1.6 * power);
      blastCone(c, 0, length, size * 0.88, 0, plasma ? 'rgba(255,117,21,.64)' : 'rgba(22,147,255,.6)');
      blastCone(c, 0, length * 0.76, size * 0.46, 0, plasma ? gold : cyan);
      oval(c, ice, 0, 0, size * 0.21, size * 0.29);
      c.globalAlpha = alpha;
    }
    function machRing(c, r) {
      // WREC handles a scaled full-circle stroke as one ring instance.
      ring(c, 'rgba(23,127,255,.38)', 2.1, 0, 0, r);
      ring(c, cyan, 1.08, 0, 0, r);
    }
    function railShaft(c, d, age, seed, pierceLength, heavyLoad) {
      const f = 1 - age, w = 1.24 + 3.25 * f * f;
      line(c, 'rgba(33,81,255,.16)', 7 + 1.9 * w, 0, 0, d, 0);
      line(c, 'rgba(9,156,255,.4)', 3.3 + 1.42 * w, 0, 0, d, 0);
      line(c, cyan, w, 0, 0, d, 0);
      line(c, ice, 0.5 + 0.42 * w, 0, 0, d, 0);
      if (finite(pierceLength) && pierceLength > d) {
        line(c, 'rgba(22,143,255,.26)', w + 1.6, d, 0, pierceLength, 0);
        line(c, 'rgba(128,244,255,.86)', w * 0.56, d, 0, pierceLength, 0);
      }
      const count = heavyLoad ? 3 : 4;
      for (let i = 0; i < count; i++) {
        const t = (i / count + age * 1.14) % 1, r = 3.72 + 3.48 * t + f * 1.4;
        if (!heavyLoad) blastCone(c, d * t, -min(d * t, 2.5 * r), r, 0, 'rgba(47,172,255,.19)');
        at(c, d * t, 0, 0, machRing, 0.38, 1, 0.66 + 0.3 * f, r);
      }
      if (!heavyLoad) {
        const tick = seed + floor(age * 7);
        c.beginPath();
        for (let i = 0; i < 4; i++) {
          const x = d * (i + noise(tick + i) * 0.56) * 0.24;
          const y = (i & 1 ? -1 : 1) * (1.9 + w * 0.64);
          const span = min(d - x, 34, d * 0.23);
          filament(c, x, y, span, -y * 0.55, 0.075, tick + i);
        }
        stroke(c, 'rgba(112,221,255,.76)', 0.66);
      }
    }
    function plasmaShaft(c, d, age, time, heavyLoad) {
      const f = 1 - age, beat = pulse(time * 43), w = 1.35 + f * 1.75;
      line(c, 'rgba(255,89,15,.2)', 9 + w + beat * 2, 0, 0, d, 0);
      line(c, 'rgba(255,142,24,.42)', 3.6 + w, 0, 0, d, 0);
      const turns = min(heavyLoad ? 4 : 6, max(1, d / 35));
      const steps = ceil(turns * (heavyLoad ? 6 : 9)), radius = 2.34 + f * 1.55 + beat * 0.66;
      for (let side = -1; side <= 1; side += 2) {
        c.beginPath(); c.moveTo(0, 0);
        for (let i = 1; i < steps; i++) {
          const t = i / steps, envelope = min(1, t * 9, (1 - t) * 9);
          const y = radius * envelope * sin(TAU * (turns * t - age * 1.54));
          c.lineTo(t * d, side * y);
        }
        c.lineTo(d, 0);
        stroke(c, side < 0 ? gold : cyan, 0.92 + 0.48 * f);
      }
      line(c, 'rgba(65,228,255,.8)', w, 0, 0, d, 0);
      line(c, ice, 0.62 + 0.32 * w, 0, 0, d, 0);
    }
    function moltenImpact(c, d, seed, age, plasma, heavyLoad) {
      const f = 1 - age, radius = 3.6 + (plasma ? 15 : 19) * age * (2 - age);
      const tint = plasma ? gold : cyan;
      ring(c, plasma ? 'rgba(255,102,19,.32)' : 'rgba(40,144,255,.3)', 1.7 + 2.4 * f, d, 0, radius);
      ring(c, tint, 0.62 + f * 0.72, d, 0, radius);
      const size = 3.5 + 4.9 * f, bias = (noise(seed) < 0.5 ? -1 : 1) * size * 0.88;
      glow(c, plasma ? amber : blue, d, 0, 1.43 * size, 0.74);
      blastCone(c, d, -size * 1.86, size * 1.06, bias, 'rgba(255,113,25,.52)');
      blastCone(c, d, -size * 1.48, size * 0.68, -bias * 0.93, 'rgba(255,195,63,.88)');
      oval(c, tint, d, 0, 1.1 + 1.23 * f, 1.64 + 1.88 * f);
      oval(c, ice, d, 0, 1.02 + f * 0.63, 1.35 + 0.84 * f);
      sparkSpray(c, d, PI, seed, age, heavyLoad ? 5 : 8, 2.03, plasma ? 20 : 23, gold, 0.61 + f * 0.63, !heavyLoad);
    }
    function paintBolt(c, b, d, age, time, heavyLoad) {
      const rail = b.kind === 'rail', plasma = b.kind === 'plasma', auto = b.kind === 'auto';
      const f = 1 - age, seed = b.x + b.y;
      c.globalCompositeOperation = 'lighter';
      if (auto) {
        blastCone(c, 0, 6 * f, 1.42, 0.35, gold);
      } else {
        muzzleFlash(c, age, rail ? 9.4 : plasma ? 7.6 : 3.55, plasma);
      }
      if (d > 0.01) {
        if (rail) railShaft(c, d, age, seed, b.pierceLength, heavyLoad);
        else if (plasma) plasmaShaft(c, d, age, time, heavyLoad);
        else {
          const head = min(d, d * (0.24 + age * 1.26));
          line(c, auto ? 'rgba(255,112,18,.38)' : 'rgba(9,156,255,.38)', auto ? 2.5 : 3.7, 0, 0, d, 0);
          line(c, auto ? gold : cyan, auto ? 0.93 : 1.38, 0, 0, d, 0);
          line(c, ice, auto ? 1.16 : 1.74, max(0, head - min(28, d * 0.24)), 0, head, 0);
        }
      }
      if (rail || plasma) {
        moltenImpact(c, d, seed, age, plasma, heavyLoad);
      } else {
        const tint = auto ? gold : cyan;
        oval(c, auto ? 'rgba(255,96,17,.5)' : 'rgba(14,145,255,.48)', d, 0, 2.46 + f, 1.8 + f);
        oval(c, ice, d, 0, 0.88 + 0.56 * f);
        sparkSpray(c, d, PI, seed, age, heavyLoad ? 2 : 4, 1.78, auto ? 10.8 : 8.7, tint, 0.68 + 0.39 * f);
      }
    }
    function bolt(c, b, time, heavyLoad) {
      if (!validPoint(b) || !finite(b.x0) || !finite(b.y0) || !finite(b.x + b.y)) return 0;
      const f = remaining(b), age = 1 - f;
      if (!f) return 0;
      const dx = b.x - b.x0, dy = b.y - b.y0, a = atan2(dy, dx), d = hypot(dx, dy);
      if (!finite(d)) return 0;
      at(c, b.x0, b.y0, a, paintBolt, 1, 1, sqrt(f), b, d, age, time, heavyLoad);
      return f;
    }
    function boltLights(submitLight, b, f) {
      const rail = b.kind === 'rail';
      // Keep both ends just above ChaosGL2's 0.01 cutoff until the bolt expires.
      emitLight(submitLight, b.x0, b.y0, (rail ? 28 : 22) + 23 * f, cold, 0.011 + (rail ? 1.65 : 1.31) * f * f);
      emitLight(submitLight, b.x, b.y, (rail ? 32 : 26) + 26 * f, rail ? cold : sun, 0.011 + (rail ? 1.7 : 1.55) * f);
    }
    function bakeRocket(kind) {
      const k = kind === 'smart' ? 'smart' : kind === 'micro' ? 'micro' : 'mlrs';
      return slots.missile[k] || (slots.missile[k] = bake('missile', k, 12, 6, c => {
        const smart = k === 'smart', micro = k === 'micro';
        mirror(c, () => {
          plate(c, [-4.7, 2.25, -4, 0.4, -1, 0.42], smart ? steel : slate, 0.22, 0.24);
          if (smart) poly(c, steel, [0.4, 0.7, -0.7, 2.44, 2.48, 0.7]);
        });
        plate(c, [-4, -1, 2.65, -1, 5.17, 0, 2.65, 1, -4, 1], silver, 0.25, 0.33);
        rect(c, smart ? blue : micro ? gold : amber, 1, -1, 1.38, 2);
        line(c, ink, 0.44, -3, 0, 0.61, 0);
      }));
    }
    function paintRocket(c, r, time, smart, heavyLoad) {
      jet(c, -3.92, 0, 8.8 + 1.83 * sin(time * 57 + r.x), 1.42, !smart);
      stamp(c, bakeRocket(r.kind));
      if (!heavyLoad) glow(c, smart ? cyan : amber, -4.27, 0, 2.95);
    }
    function rocket(c, r, time, heavyLoad) {
      const micro = r.kind === 'micro', smart = r.kind === 'smart';
      const scale = micro ? 0.65 : smart ? 0.88 : 1.05, a = r.ang || 0, z = r.z || 0;
      const y = r.y - z, x = r.x;
      if (!finite(x) || !finite(y) || !finite(a)) return;
      at(c, x, r.y, a, oval, scale, scale, 1, 'rgba(0,6,16,.37)', 0, 0, 5, 1.52);
      const tLen = r.trailLen | 0, tCap = r.trailCap || 16;
      const maxSeg = heavyLoad ? 7 : 14;
      const count = tLen > 0 ? min(maxSeg, tLen) : 5;
      const stepStride = tLen > count ? tLen / count : 1;
      let px = x - 3.8 * scale * cos(a), py = y - 3.8 * scale * sin(a);
      const prevAlpha = c.globalAlpha;
      const lineCol = smart ? '#7cc6e8' : '#abb5be';
      const puffCol = smart ? '#bfefff' : '#dce2dc';
      for (let i = 1; i <= count; i++) {
        const t = i / count;
        let X, Y;
        if (tLen > 0) {
          const back = floor((i - 1) * stepStride) + 1;
          const idx = (r.trailHead - back + tCap * 4) % tCap;
          X = r.trailX[idx];
          Y = r.trailY[idx] - r.trailZ[idx];
          if (!finite(X) || !finite(Y)) continue;
        } else {
          const d = scale * (4 + 29 * t);
          X = x - d * cos(a);
          Y = y - d * sin(a) + 3 * t * sin(x + time * 8);
        }
        c.globalAlpha = prevAlpha * 0.38 * (1 - t * 0.94);
        line(c, lineCol, scale * (1 + 3.4 * t), px, py, X, Y);
        if (!heavyLoad || (i & 1) === 1) oval(c, puffCol, X, Y, scale * (0.55 + 1.8 * t));
        px = X; py = Y;
      }
      c.globalAlpha = prevAlpha;
      at(c, x, y, a, paintRocket, scale, scale, 1, r, time, smart, heavyLoad);
    }
    function paintWave(c, radius, f, time, emp, drop) {
      c.globalCompositeOperation = 'lighter';
      ring(c, drop ? 'rgba(253,181,84,.28)' : emp ? 'rgba(44,203,255,.3)' : 'rgba(149,70,255,.38)',
        3 + 4 * f, 0, 0, radius);
      ring(c, drop ? gold : cyan, 1.1 + f, 0, 0, radius);
      brackets(c, emp ? cyan : ice, 0.92, radius * 0.83, emp ? 6 : 9, time * (emp ? -2 : 1), 0.64);
      if (!drop && !emp) glow(c, violet, 0, 0, radius * 0.72, f);
      if (drop) for (let i = 0; i < 12; i++) {
        const a = i * TAU / 12, d = radius * (1.06 + 0.19 * noise(i));
        line(c, ice, 1, cos(a) * radius, sin(a) * radius, cos(a) * d, sin(a) * d);
      }
    }
    function drawApexFx(c, fxState, time = 0, isAAA, submitLight, heavyLoad) {
      if (!finite(time)) time = 0;
      let best = 0, second = 0, hit, nextHit, burst = 0, impact;
      if (fxState.rings) for (let i = 0; i < fxState.rings.length; i++) {
        const r = fxState.rings[i], f = remaining(r), drop = r.kind === 'drop';
        if (!f || !finite(r.r) || r.r <= 0 || !validPoint(r)) continue;
        at(c, r.x, r.y, 0, paintWave, 1, drop ? 0.84 : 1, sqrt(f), r.r, f, time, r.kind === 'emp', drop);
        // The spire already lights its first node along with the other hops.
        if (r.kind !== 'plasma' && f > burst) { burst = f; impact = r; }
      }
      if (fxState.rockets) for (let i = 0; i < fxState.rockets.length; i++) {
        rocket(c, fxState.rockets[i], time, heavyLoad);
      }
      if (fxState.bolts) for (let i = 0; i < fxState.bolts.length; i++) {
        const b = fxState.bolts[i];
        const f = bolt(c, b, time, heavyLoad);
        // Keep the two freshest discharges in scalar slots (two light pairs total).
        if (!isAAA || f <= second || (b.kind !== 'rail' && b.kind !== 'plasma')) continue;
        if (f > best) {
          second = best; nextHit = hit;
          best = f; hit = b;
        } else {
          second = f; nextHit = b;
        }
      }
      if (hit) boltLights(submitLight, hit, best);
      if (nextHit) boltLights(submitLight, nextHit, second);
      if (isAAA && impact) {
        emitLight(submitLight, impact.x, impact.y, min(68, impact.r + 14),
          impact.kind === 'drop' ? warm : impact.kind === 'emp' ? cold : arcLight, burst * 1.45);
      }
    }

    function warmUp(lvMap) {
      if (!lvMap || typeof document === 'undefined') return;
      if ((lvMap.robo_squad | 0) > 0) {
        const l = clamp(lvMap.robo_squad | 0, 1, 3);
        bakeRoboBody(l); bakeRifle(l);
      }
      if ((lvMap.combat_mech | 0) > 0) {
        const l = clamp(lvMap.combat_mech | 0, 1, 3);
        bakeFoot(); bakeLink(false); bakeLink(true); bakeMechTorso(l); bakeCannon(l);
        bakePodBase(); bakePetal(); bakeRocket('micro');
        if (l >= 3) bakeDome();
      }
      if ((lvMap.mlrs_truck | 0) > 0) {
        const l = clamp(lvMap.mlrs_truck | 0, 1, 3);
        bakeTire(); bakeMlrsHull(l); bakeMlrsPod(l); bakeRocket('mlrs');
      }
      if ((lvMap.vtol_gunship | 0) > 0) {
        const l = clamp(lvMap.vtol_gunship | 0, 1, 3);
        bakeVtolHull(l); bakeVtolNacelle(l); bakeRotor(); bakeVtolShadow(l); bakeRocket('smart');
      }
      if ((lvMap.plasma_spire | 0) > 0) {
        const l = clamp(lvMap.plasma_spire | 0, 1, 3);
        bakeSpireBase(l); bakeSpireHead(l);
      }
    }

    return {
      drawRoboSoldier, drawCombatMech, drawMlrsTruck, drawStealthVtol,
      drawPlasmaSpire, drawCbrnBadge, drawCbrnHalo, drawApexFx,
      clearCache, warmUp, bakeCount: () => _bakeCount
    };
  })();

  // ==================== MODULE STATE ====================
  let _api = null;
  let _booted = false;
  let _activeTab = 'std'; // 'std' | 'apex'
  let _rdClickBound = false;
  let _animMaskWrapped = false;

  // Live run state (reset every run; isolated from index.html saves)
  const _run = {
    lv: null,         // snapshot of S.apex for the active run
    robos: [],        // Autonomous Robo-Soldiers
    mech: null,       // Vanguard Combat Mech (single hero walker)
    mlrs: [],         // Mobile MLRS Trucks
    vtols: [],        // Heavy Stealth VTOLs
    spire: null,      // Arc-Plasma Spire
    fx: {
      bolts: [],      // { kind, x0, y0, x, y, life, max }
      rockets: [],    // { kind, src, x, y, z, vx, vy, ang, tx, ty, tgt, t, dur, dmg, r, cluster, emp, trail, done }
      rings: []       // { kind, x, y, r, r0, r1, life, max }
    },
    stats: {
      dmg: Object.create(null),
      kills: Object.create(null),
      intercepts: 0
    }
  };

  // ==================== HELPERS & SAVE SANITIZATION ====================
  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function wrapAng(a) {
    while (a > PI) a -= TAU;
    while (a < -PI) a += TAU;
    return a;
  }
  function turnToward(cur, target, maxStep) {
    const d = wrapAng(target - cur);
    return abs(d) <= maxStep ? target : cur + (d > 0 ? maxStep : -maxStep);
  }
  function fmtN(n) {
    n = Math.floor(Number(n) || 0);
    if (n >= 1e9) return (n / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B';
    if (n >= 1e6) return (n / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M';
    if (n >= 1e4) return (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
    return n.toLocaleString('en-US');
  }

  /**
   * Sanitizes S.apex in place (flat integer map matching S.rs and v2_hazards.js).
   * Safe on legacy saves (no S.apex), corrupted values, and post-RESET fresh S objects.
   */
  function ensureSaveApex(S) {
    if (!S || typeof S !== 'object') return null;
    const raw = (S.apex && typeof S.apex === 'object' && !Array.isArray(S.apex)) ? S.apex : {};
    const clean = {};
    for (let i = 0; i < TECHS.length; i++) {
      const t = TECHS[i];
      const v = Math.floor(Number(raw[t.id]) || 0);
      clean[t.id] = clamp(isFinite(v) ? v : 0, 0, t.maxLv);
    }
    S.apex = clean;
    return clean;
  }

  function savedLv(id) {
    const S = _api && _api.S;
    if (!S) return 0;
    const ap = ensureSaveApex(S);
    return ap ? (ap[id] | 0) : 0;
  }

  function activeLv(id) {
    if (_api && _api.running && _run.lv) return _run.lv[id] | 0;
    return savedLv(id);
  }

  function totalApexLevels() {
    const S = _api && _api.S;
    if (!S) return 0;
    const ap = ensureSaveApex(S);
    let tot = 0;
    for (let i = 0; i < TECHS.length; i++) tot += ap[TECHS[i].id] | 0;
    return tot;
  }

  function maxTotalApexLevels() {
    let tot = 0;
    for (let i = 0; i < TECHS.length; i++) tot += TECHS[i].maxLv;
    return tot;
  }

  function getProg() {
    if (!_api) return 0;
    if (typeof _api.rsProg === 'function') return _api.rsProg() | 0;
    return (_api.S && (_api.S.best | 0)) || 0;
  }

  function gateLabel(gate) {
    const maps = (_api && _api.MAPS) || [];
    const idx = clamp(floor((gate - 1) / 100), 0, max(0, maps.length - 1));
    const wave = ((gate - 1) % 100) + 1;
    const m = maps[idx];
    return m ? (m.name + ' W' + wave) : ('Wave ' + gate);
  }

  function isApexUnlocked() {
    return getProg() >= APEX_OPEN_PROG || totalApexLevels() > 0;
  }

  function isApexVisible() {
    return getProg() >= APEX_TEASE_PROG || totalApexLevels() > 0;
  }

  function affordableApexCount() {
    const S = _api && _api.S;
    if (!S || !isApexUnlocked()) return 0;
    const prog = getProg();
    let rp = S.rp | 0, n = 0;
    const costs = [];
    for (let i = 0; i < TECHS.length; i++) {
      const t = TECHS[i], lv = savedLv(t.id);
      if (lv >= t.maxLv) continue;
      if (prog >= t.gates[lv]) costs.push(t.costs[lv]);
    }
    costs.sort((a, b) => a - b);
    for (let i = 0; i < costs.length; i++) {
      if (costs[i] > rp) break;
      rp -= costs[i];
      n++;
    }
    return n;
  }

  // ==================== CBRN INTEROP ====================
  const SEALABLE_UNITS = { truck: 1, turret: 1, sniper: 1, arty: 1, aagun: 1, mlaunch: 1 };

  function getMaskDurationMult() {
    const lv = activeLv('cbrn_seal');
    if (lv >= 2) return 0.35; // -65% mask fitting time
    if (lv >= 1) return 0.55; // -45% mask fitting time
    return 1.0;
  }

  function isCbrnSealed(ent) {
    if (!ent || activeLv('cbrn_seal') < 1) return false;
    if (ent.gasImmune === true) return true;
    return !!(ent.k && SEALABLE_UNITS[ent.k]);
  }

  function applyCbrnSeals() {
    if (!_api || !_api.G || activeLv('cbrn_seal') < 1) return;
    const G = _api.G;
    if (Array.isArray(G.units)) {
      for (let i = 0; i < G.units.length; i++) {
        const u = G.units[i];
        if (u && SEALABLE_UNITS[u.k]) u.gasImmune = true;
      }
    }
    if (Array.isArray(G.air)) {
      for (let i = 0; i < G.air.length; i++) {
        const u = G.air[i];
        if (u && SEALABLE_UNITS[u.k]) u.gasImmune = true;
      }
    }
    if (Array.isArray(G.aa)) {
      for (let i = 0; i < G.aa.length; i++) {
        const u = G.aa[i];
        if (u && SEALABLE_UNITS[u.k]) u.gasImmune = true;
      }
    }
    if (G.gun && typeof G.gun === 'object') {
      G.gun.gasImmune = true;
    }
  }

  function wrapAnimGasMask() {
    if (_animMaskWrapped || !V2.anim || typeof V2.anim.triggerGasMask !== 'function') return;
    const orig = V2.anim.triggerGasMask;
    V2.anim.triggerGasMask = function (entity, duration) {
      const mult = getMaskDurationMult();
      // Only shorten if caller passed the baseline ~2.0s duration (avoid double-multiplying if hazards already scaled it)
      const base = (typeof duration === 'number' && duration > 0) ? duration : 2.0;
      const eff = (mult < 1 && base >= 1.5) ? max(0.35, base * mult) : base;
      return orig.call(this, entity, eff);
    };
    _animMaskWrapped = true;
  }

  // ==================== COMBAT DAMAGE & STAT ATTRIBUTION ====================
  function registerStatSources() {
    const src = _api && _api.STAT_SRC;
    if (!src) return;
    for (let i = 0; i < TECHS.length; i++) {
      const t = TECHS[i];
      if (t.id === 'cbrn_seal') continue;
      src[t.id] = [t.short, t.statIcon];
    }
  }

  function getWaveRefHp() {
    const G = _api && _api.G;
    const w = (G && G.wave) || 1;
    const base = (_api && typeof _api.waveHp === 'function') ? _api.waveHp(w) : (30 * Math.pow(1.14, w));
    const L = _api && _api.L;
    const armBonus = L ? min(0.45, ((L('dmg') + L('squad') + L('tank')) / 65) * 0.45) : 0;
    return max(35, base) * (1 + armBonus);
  }

  /**
   * Deals damage via index.html's hurtEnemy (preserving perks, armor, HVT shields, Theater Bosses,
   * kill bounties, medals, and dqKill daily missions) while accurately attributing G.st.d & G.st.ks
   * to our registered STAT_SRC key instead of 'other'.
   */
  function dealApexDamage(srcKey, e, dmg, opts) {
    if (!_api || !e || e.dead || !(dmg > 0)) return false;
    const G = _api.G;
    const o = opts || {};
    let d = dmg;

    // Optional armor penetration modeling for ballistic/pulse rounds (energy/explosive passes pen=1)
    if (e.arm && o.pen !== undefined && o.pen < 1) {
      d *= 1 - e.arm * (1 - clamp(o.pen, 0, 1));
    }
    // Anti-armor / walker / shield bonus (e.g. Arc-Plasma Spire)
    if (o.armorBonus && (e.veh || e.boss || e.robo || e.mech || e.sh > 0)) {
      d *= (1 + o.armorBonus);
    }
    if (o.airBonus && e.air) {
      d *= (1 + o.airBonus);
    }

    const st = G && G.st;
    const prevOtherD = st ? (st.d.other || 0) : 0;
    const prevOtherK = st ? (st.ks.other || 0) : 0;
    const prevBig = st ? (st.big || 0) : 0;
    const wasDead = !!e.dead;

    if (typeof _api.hurtEnemy === 'function') {
      _api.hurtEnemy(e, d, !!o.crit);
    } else {
      e.hp -= d;
      if (e.hp <= 0 && typeof _api.kill === 'function') _api.kill(e);
    }

    // Re-attribute any 'other' delta recorded by hurtEnemy/kill to srcKey
    if (st) {
      const deltaD = (st.d.other || 0) - prevOtherD;
      if (deltaD > 0) {
        st.d.other = max(0, (st.d.other || 0) - deltaD);
        if (st.d.other < 0.01) delete st.d.other;
        st.d[srcKey] = (st.d[srcKey] || 0) + deltaD;
        _run.stats.dmg[srcKey] = (_run.stats.dmg[srcKey] || 0) + deltaD;
      }
      const deltaK = (st.ks.other || 0) - prevOtherK;
      if (deltaK > 0) {
        st.ks.other = max(0, (st.ks.other || 0) - deltaK);
        if (st.ks.other <= 0) delete st.ks.other;
        st.ks[srcKey] = (st.ks[srcKey] || 0) + deltaK;
        _run.stats.kills[srcKey] = (_run.stats.kills[srcKey] || 0) + deltaK;
      }
      if (st.big > prevBig && st.bs === 'other') {
        st.bs = srcKey;
      }
    }
    return !wasDead && !!e.dead;
  }

  function apexSplash(srcKey, x, y, r, dmg, opts) {
    const G = _api && _api.G;
    if (!G || !Array.isArray(G.enemies)) return;
    const r2 = r * r;
    for (let i = 0; i < G.enemies.length; i++) {
      const e = G.enemies[i];
      if (!e || e.dead) continue;
      const dx = e.x - x, dy = e.y - y, er = r + (e.r || 6);
      if (dx * dx + dy * dy <= er * er) {
        const dist = hypot(dx, dy);
        const fall = dist <= r * 0.4 ? 1 : max(0.35, 1 - (dist / max(1, er)) * 0.55);
        dealApexDamage(srcKey, e, dmg * fall, opts);
      }
    }
    if (opts && opts.hitAir && Array.isArray(G.sky)) {
      for (let i = 0; i < G.sky.length; i++) {
        const e = G.sky[i];
        if (!e || e.dead) continue;
        const dx = e.x - x, dy = e.y - y, er = r + (e.r || 10);
        if (dx * dx + dy * dy <= er * er) {
          dealApexDamage(srcKey, e, dmg, opts);
        }
      }
    }
  }

  // ==================== TARGETING HELPERS ====================
  function isTargetVisible(e) {
    if (!e || e.dead) return false;
    if (_api && typeof _api.visible === 'function') return _api.visible(e);
    const V = (_api && _api.vision) ? _api.vision() : 260;
    return e.x * e.x + e.y * e.y <= V * V;
  }

  // Zero-alloc reusable scratch buffers & FX pools for heavy-combat 60fps stability
  const _visBuf = [];
  const _poolBuf = [];
  const _topTargets = [null, null, null, null];
  const _topScores = [0, 0, 0, 0];
  const _chainHit = new Set();
  const _boltPool = [];
  const _ringPool = [];
  const _rocketPool = [];
  const TRAIL_CAP = 16;
  let _heavyLoad = false;

  function isHeavyCombat() {
    const G = _api && _api.G;
    if (!G) return false;
    const n = (G.enemies ? G.enemies.length : 0) + (G.sky ? G.sky.length : 0);
    return n >= 60;
  }

  function pickTarget(origin, range, preferHeavy, canAir) {
    const G = _api && _api.G;
    if (!G) return null;
    const prio = (_api.S && _api.S.set && _api.S.set.prio) || 'near';
    const maxR = range || ((_api.vision ? _api.vision() : 260) * 1.05);
    const maxR2 = maxR * maxR;
    const ox = origin.x, oy = origin.y;
    const heavyMode = preferHeavy || prio === 'tough';
    const threatMode = !heavyMode && prio === 'threat';
    let best = null, bestScore = -1e18;

    const enemies = G.enemies;
    if (Array.isArray(enemies)) {
      const len = enemies.length;
      for (let i = 0; i < len; i++) {
        const e = enemies[i];
        if (!e || e.dead || !isTargetVisible(e)) continue;
        const dx = e.x - ox, dy = e.y - oy;
        const d2 = dx * dx + dy * dy;
        if (d2 > maxR2) continue;
        const d = sqrt(d2);
        let score = -d;
        if (heavyMode) {
          score = (e.boss ? 9000 : (e.robo || e.mech) ? 6500 : e.veh ? 4200 : e.sh > 0 ? 3500 : 0) + (e.hp || 0) * 0.02 - d * 1.4;
        } else if (threatMode) {
          score = (e.boss ? 5000 : e.veh ? 2200 : (e.type === 'mortar' || e.type === 'rpg') ? 2800 : 0) - d * 2.2;
        }
        if (score > bestScore) { bestScore = score; best = e; }
      }
    }
    if (canAir && Array.isArray(G.sky)) {
      const sky = G.sky, slen = sky.length;
      for (let i = 0; i < slen; i++) {
        const e = sky[i];
        if (!e || e.dead || !isTargetVisible(e)) continue;
        const dx = e.x - ox, dy = e.y - oy;
        const d2 = dx * dx + dy * dy;
        if (d2 > maxR2) continue;
        const d = sqrt(d2);
        let score = -d;
        if (heavyMode) {
          score = (e.boss ? 9000 : 3200) + (e.hp || 0) * 0.02 - d * 1.4;
        } else if (threatMode) {
          score = (e.boss ? 5000 : 1800) - d * 2.2;
        }
        if (score > bestScore) { bestScore = score; best = e; }
      }
    }
    return best;
  }

  function pickClusterTarget(radius) {
    const G = _api && _api.G;
    if (!G || !Array.isArray(G.enemies)) return null;
    _visBuf.length = 0;
    const enemies = G.enemies, elen = enemies.length;
    for (let i = 0; i < elen; i++) {
      const e = enemies[i];
      if (e && !e.dead && isTargetVisible(e)) _visBuf.push(e);
    }
    const vlen = _visBuf.length;
    if (!vlen) return null;
    const r2 = radius * radius;
    let best = _visBuf[0], bestW = -1;
    // Bounded O(1) stride sampling prevents O(N^2) stalls on 150+ enemy waves
    const cStride = max(1, floor(vlen / 20));
    const jStride = max(1, floor(vlen / 36));
    for (let i = 0; i < vlen; i += cStride) {
      const c = _visBuf[i];
      let w = 0;
      for (let j = 0; j < vlen; j += jStride) {
        const o = _visBuf[j];
        const dx = o.x - c.x, dy = o.y - c.y;
        if (dx * dx + dy * dy <= r2) {
          w += o.boss ? 6 : (o.robo || o.mech) ? 4 : o.veh ? 3 : 1;
        }
      }
      if (w > bestW) { bestW = w; best = c; }
    }
    _visBuf.length = 0;
    return best;
  }

  function hopChainTarget(x, y, range, hitSet) {
    const G = _api && _api.G;
    if (!G) return null;
    let best = null, bestD2 = range * range;
    for (let li = 0; li < 2; li++) {
      const list = li === 0 ? G.enemies : G.sky;
      if (!Array.isArray(list)) continue;
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (!e || e.dead || hitSet.has(e) || !isTargetVisible(e)) continue;
        const dx = e.x - x, dy = e.y - y;
        const d2 = dx * dx + dy * dy;
        if (d2 < bestD2) { bestD2 = d2; best = e; }
      }
    }
    return best;
  }

  // ==================== UNIT SPAWNING / BUILD ====================
  function getFortHalf() {
    if (!_api) return 40;
    const wlv = _api.L ? _api.L('walls') : 0;
    return wlv > 0 && _api.wallHalfAt ? _api.wallHalfAt(wlv) : (_api.fortHalf ? _api.fortHalf() : 28);
  }

  function spawnApexUnits(opts) {
    if (!_api || !_api.G) return;
    const S = _api.S;
    const ap = ensureSaveApex(S);
    _run.lv = Object.assign({}, ap);
    const o = opts || {};
    const ph = getFortHalf();
    const wire = _api.wireOut ? _api.wireOut() : (ph + 26);

    // 1. Autonomous Robo-Soldiers (2 / 4 / 6)
    const roboLv = _run.lv.robo_squad | 0;
    const roboCount = roboLv > 0 ? roboLv * 2 : 0;
    _run.robos.length = 0;
    for (let i = 0; i < roboCount; i++) {
      const ang = (i / roboCount) * TAU + 0.35;
      const rad = max(ph + 16, wire - 4);
      _run.robos.push({
        id: 'robo_' + i,
        k: 'robo_squad',
        lv: roboLv,
        gasImmune: true,
        orb: ang,
        x: cos(ang) * rad,
        y: sin(ang) * rad,
        ang: ang,
        moveAng: ang + PI / 2,
        stridePhase: i * 1.4,
        speed: 0.6,
        cd: 0.2 + i * 0.08,
        burstLeft: 0,
        burstT: 0,
        altSide: i % 2,
        recoilL: 0,
        recoilR: 0,
        tgt: null
      });
    }

    // 2. Vanguard Combat Mech (1 massive bipedal siege walker with orbital drop-pod entrance)
    const mechLv = _run.lv.combat_mech | 0;
    if (mechLv > 0) {
      const startAng = -0.65;
      const rad = ph + 40;
      const prev = _run.mech;
      const doDrop = !o.instantDrop && (!prev || o.forceDrop);
      _run.mech = {
        id: 'vanguard_mech',
        k: 'combat_mech',
        lv: mechLv,
        gasImmune: true,
        orb: prev && !o.forceDrop ? prev.orb : startAng,
        x: prev && !o.forceDrop ? prev.x : cos(startAng) * rad,
        y: prev && !o.forceDrop ? prev.y : sin(startAng) * rad,
        legAng: startAng + PI / 2,
        torsoAng: startAng,
        stepPhase: 0,
        lastStepIdx: 0,
        speed: 0,
        dropT: doDrop ? 1.6 : 0,
        dropImpacted: !doDrop,
        cd: 0.3,
        coilCharge: 0,
        mslCd: 2.2,
        altSide: 0,
        recL: 0,
        recR: 0,
        mslFl: 0,
        shieldR: mechLv >= 3 ? 30 : 0,
        shieldFlash: 0,
        shieldCd: 0,
        shieldScanT: 0,
        empCd: 4.0,
        empScanT: 0,
        tgt: null
      };
    } else {
      _run.mech = null;
    }

    // 3. Mobile MLRS Battery (1 / 2 / 2 trucks on outer perimeter lane)
    const mlrsLv = _run.lv.mlrs_truck | 0;
    const mlrsCount = mlrsLv === 0 ? 0 : mlrsLv === 1 ? 1 : 2;
    _run.mlrs.length = 0;
    for (let i = 0; i < mlrsCount; i++) {
      const ang = PI * 0.25 + i * PI;
      const rad = max((_api.laneHalf ? _api.laneHalf() : ph + 32) + 22, ph + 54);
      _run.mlrs.push({
        id: 'mlrs_' + i,
        k: 'mlrs_truck',
        lv: mlrsLv,
        gasImmune: true,
        orb: ang,
        x: cos(ang) * rad,
        y: sin(ang) * rad,
        ang: ang - PI / 2,
        podAng: ang,
        steer: 0,
        recoil: 0,
        fl: 0,
        cd: 0.75 + i * 1.35,
        salvoLeft: 0,
        salvoT: 0,
        salvoTarget: null
      });
    }

    // 4. Heavy Stealth VTOL (1 aircraft Lv 1-2, 2 wingmen at Lv 3)
    const vtolLv = _run.lv.vtol_gunship | 0;
    const vtolCount = vtolLv === 0 ? 0 : vtolLv >= 3 ? 2 : 1;
    _run.vtols.length = 0;
    for (let i = 0; i < vtolCount; i++) {
      const ang = -PI * 0.4 + i * PI;
      const rad = max(ph + 110, (_api.vision ? _api.vision() : 220) * 0.62);
      _run.vtols.push({
        id: 'vtol_' + i,
        k: 'vtol_gunship',
        lv: vtolLv,
        gasImmune: true,
        orb: ang,
        x: cos(ang) * rad,
        y: sin(ang) * rad,
        ang: ang + PI / 2,
        bank: 0.45,
        railCd: 0.8 + i * 0.45,
        railCharge: 0,
        mslCd: 2.0 + i * 1.1,
        railFl: 0
      });
    }

    // 5. Arc-Plasma Spire (Master Courtyard Grid: east flank (+0.64, +0.22), mirrored opposite Artillery, above Eng Bay)
    const spireLv = _run.lv.plasma_spire | 0;
    if (spireLv > 0) {
      const sx = max(18, ph * 0.64);
      const sy = ph * 0.22;
      _run.spire = {
        id: 'plasma_spire',
        k: 'plasma_spire',
        lv: spireLv,
        gasImmune: true,
        x: sx,
        y: sy,
        ang: 0.25,
        cd: 1.0,
        maxCd: spireLv === 1 ? 2.1 : spireLv === 2 ? 1.75 : 1.45,
        charge: 0.4,
        beams: []
      };
    } else {
      _run.spire = null;
    }

    applyCbrnSeals();
    visuals.warmUp(_run.lv);
  }

  function clearRunState() {
    _run.lv = null;
    _run.robos.length = 0;
    _run.mech = null;
    _run.mlrs.length = 0;
    _run.vtols.length = 0;
    _run.spire = null;
    while (_run.fx.bolts.length) _boltPool.push(_run.fx.bolts.pop());
    while (_run.fx.rings.length) _ringPool.push(_run.fx.rings.pop());
    while (_run.fx.rockets.length) {
      const rk = _run.fx.rockets.pop();
      rk.tgt = null;
      _rocketPool.push(rk);
    }
    _run.stats.dmg = Object.create(null);
    _run.stats.kills = Object.create(null);
    _run.stats.intercepts = 0;
  }

  // ==================== SIMULATION UPDATE ====================
  function pushBolt(kind, x0, y0, x, y, life, pierceLength = 0) {
    const cap = _heavyLoad ? 40 : 68;
    if (_run.fx.bolts.length >= cap) _boltPool.push(_run.fx.bolts.shift());
    const b = _boltPool.length ? _boltPool.pop() : {};
    b.kind = kind; b.x0 = x0; b.y0 = y0; b.x = x; b.y = y; b.life = life; b.max = life;
    b.pierceLength = pierceLength;
    _run.fx.bolts.push(b);
  }

  function pushRing(kind, x, y, r0, r1, life) {
    const cap = _heavyLoad ? 14 : 24;
    if (_run.fx.rings.length >= cap) _ringPool.push(_run.fx.rings.shift());
    const r = _ringPool.length ? _ringPool.pop() : {};
    r.kind = kind; r.x = x; r.y = y; r.r = r0; r.r0 = r0; r.r1 = r1; r.life = life; r.max = life;
    _run.fx.rings.push(r);
  }

  function pushRocket(kind, src, sx, sy, z, tx, ty, tgt, ang, dur, apexZ, startZ, dmg, rad, cluster, hitAir, airBonus) {
    const cap = _heavyLoad ? 30 : 48;
    if (_run.fx.rockets.length >= cap) {
      const old = _run.fx.rockets.shift();
      old.tgt = null;
      _rocketPool.push(old);
    }
    let rk;
    if (_rocketPool.length) {
      rk = _rocketPool.pop();
    } else {
      rk = {
        trailX: new Float32Array(TRAIL_CAP),
        trailY: new Float32Array(TRAIL_CAP),
        trailZ: new Float32Array(TRAIL_CAP),
        trailCap: TRAIL_CAP
      };
    }
    rk.kind = kind; rk.src = src;
    rk.x = sx; rk.y = sy; rk.z = z;
    rk.sx = sx; rk.sy = sy; rk.tx = tx; rk.ty = ty; rk.tgt = tgt || null;
    rk.ang = ang; rk.t = 0; rk.dur = dur; rk.apexZ = apexZ; rk.startZ = startZ;
    rk.dmg = dmg; rk.r = rad; rk.cluster = cluster | 0;
    rk.hitAir = !!hitAir; rk.airBonus = airBonus || 0;
    rk.trailHead = 0; rk.trailLen = 0; rk.done = false;
    _run.fx.rockets.push(rk);
  }

  function keepRunwayClear(x, y, ph) {
    if (!_api || !_api.L || !_api.L('airstrip') || !_api.L('walls')) return y;
    const ry = _api.runwayY ? _api.runwayY() : (ph + 42);
    // Avoid parking directly on the runway asphalt strip [ry - 14, ry + 54]
    if (y > ry - 16 && y < ry + 56 && abs(x) < max(ph * 1.45, 110)) {
      return y < ry + 20 ? ry - 18 : ry + 58;
    }
    return y;
  }

  function updateRoboSoldiers(dt, ph, refHp) {
    const robos = _run.robos;
    if (!robos.length) return;
    const wire = _api.wireOut ? _api.wireOut() : (ph + 26);
    const baseR = max(ph + 15, wire - 3);
    const maxSally = min((_api.vision ? _api.vision() : 240) * 0.72, baseR + 48);

    for (let i = 0; i < robos.length; i++) {
      const r = robos[i];
      r.recoilL = max(0, r.recoilL - dt * 5.2);
      r.recoilR = max(0, r.recoilR - dt * 5.2);
      r.cd -= dt;

      // Target acquisition with fast target-switching AI
      if (!r.tgt || r.tgt.dead || !isTargetVisible(r.tgt)) {
        r.tgt = pickTarget(r, max(190, (_api.vision ? _api.vision() : 220) * 0.96), false, true);
      }

      // Perimeter patrol & sally toward threat sector
      r.orb += (0.34 + (i % 2) * 0.08) * dt * (i % 2 ? 1 : -1);
      let goalX = cos(r.orb) * baseR;
      let goalY = sin(r.orb) * baseR;

      if (r.tgt) {
        const ta = atan2(r.tgt.y, r.tgt.x);
        const spread = ((i % 3) - 1) * 0.24;
        const td = hypot(r.tgt.x, r.tgt.y);
        const sallyR = clamp(td - 58, baseR, maxSally);
        const sa = ta + spread;
        goalX = cos(sa) * sallyR;
        goalY = sin(sa) * sallyR;
      }
      goalY = keepRunwayClear(goalX, goalY, ph);

      const dx = goalX - r.x, dy = goalY - r.y, dist = hypot(dx, dy);
      const maxSpd = 64 + r.lv * 7;
      if (dist > 3) {
        const step = min(dist, maxSpd * dt);
        r.x += (dx / dist) * step;
        r.y += (dy / dist) * step;
        r.speed = clamp(step / max(0.001, maxSpd * dt), 0.2, 1);
        r.stridePhase += step * 0.34;
        r.moveAng = atan2(dy, dx);
      } else {
        r.speed = max(0, r.speed - dt * 4);
      }

      // Smooth aim slew
      const aimTarget = r.tgt ? atan2(r.tgt.y - r.y, r.tgt.x - r.x) : r.moveAng;
      r.ang = turnToward(r.ang, aimTarget, 11 * dt);

      // Fire twin cyan pulse bursts (never suppressed by Gas — gasImmune = true!)
      if (r.tgt && r.cd <= 0) {
        r.burstLeft = r.lv >= 3 ? 3 : 2;
        r.burstT = 0;
        r.cd = r.lv === 1 ? 0.56 : r.lv === 2 ? 0.46 : 0.38;
      }
      if (r.burstLeft > 0) {
        r.burstT -= dt;
        if (r.burstT <= 0) {
          if (!r.tgt || r.tgt.dead || !isTargetVisible(r.tgt)) {
            r.tgt = pickTarget(r, max(190, (_api.vision ? _api.vision() : 220) * 0.96), false, true);
          }
          if (r.tgt) {
            r.burstLeft--;
            r.burstT = 0.085;
            r.altSide = 1 - r.altSide;
            const side = r.altSide ? 1 : -1;
            if (side < 0) r.recoilL = 1; else r.recoilR = 1;
            const face = atan2(r.tgt.y - r.y, r.tgt.x - r.x);
            r.ang = face;
            const mx = r.x + cos(face) * 7 - sin(face) * 4.5 * side;
            const my = r.y + sin(face) * 7 + cos(face) * 4.5 * side;
            const dmg = refHp * (r.lv === 1 ? 0.22 : r.lv === 2 ? 0.30 : 0.38);
            const pen = r.lv === 1 ? 0.55 : r.lv === 2 ? 0.72 : 0.85;
            pushBolt('pulse', mx, my, r.tgt.x, r.tgt.y, 0.11);
            if (_api.light && !(_api.isAAA && _api.isAAA())) {
              _api.light(mx, my, 24, '70,235,255', 0.07);
            }
            const killed = dealApexDamage('robo_squad', r.tgt, dmg, { pen });
            if (r.lv >= 3 && !r.tgt.air) {
              apexSplash('robo_squad', r.tgt.x, r.tgt.y, 18, dmg * 0.42, { pen });
            }
            if (_api.tone && (i === 0 || i === 1)) {
              _api.tone(920 + r.altSide * 140, 0.045, 'triangle', -260, 0.018);
            }
            if (killed) r.tgt = null; // Instant target-switching!
          } else {
            r.burstLeft = 0;
          }
        }
      }
    }
  }

  function updateCombatMech(dt, ph, refHp) {
    const m = _run.mech;
    if (!m) return;

    m.recL = max(0, m.recL - dt * 4.6);
    m.recR = max(0, m.recR - dt * 4.6);
    m.mslFl = max(0, m.mslFl - dt * 2.8);
    m.shieldFlash = max(0, m.shieldFlash - dt * 3.0);

    // Phase 1: Dramatic Orbital Drop-Pod Entrance!
    if (m.dropT > 0) {
      const prevT = m.dropT;
      m.dropT = max(0, m.dropT - dt);
      if (prevT > 0.55 && m.dropT <= 0.55 && !m.dropImpacted) {
        m.dropImpacted = true;
        // Massive orbital impact shockwave + crater + dust + banner!
        pushRing('drop', m.x, m.y, 14, 96, 0.55);
        if (_api.boomFx) _api.boomFx(m.x, m.y, 58, true);
        if (_api.decal) _api.decal(m.x, m.y, 'scorch', 26);
        if (_api.puff) _api.puff(m.x, m.y, 12, 11, 0.85, '165,160,145', 42, 0.55);
        if (_api.light) _api.light(m.x, m.y, 130, '80,235,255', 0.35);
        if (_api.shake) _api.shake(8);
        if (_api.hapt) _api.hapt('heavy');
        if (_api.sfx) _api.sfx('boom', m.x, m.y, 1.0);
        if (_api.banner) _api.banner('VANGUARD MECH DEPLOYED', 'ORBITAL DROP · ONLINE', '80,235,255', 'feed');
        if (V2.chaosgl2 && typeof V2.chaosgl2.submitShockwave === 'function') {
          V2.chaosgl2.submitShockwave(m.x, m.y, 92, 0.9);
        }
        apexSplash('combat_mech', m.x, m.y, 95, refHp * (3.0 + m.lv * 1.4), { pen: 1, armorBonus: 0.3 });
      }
      return;
    }

    // Phase 2: Perimeter Patrol with Articulated 2-Bone IK Stomping Legs
    const patrolR = ph + 40;
    const tgt = pickTarget(m, max(260, (_api.vision ? _api.vision() : 260) * 1.02), true, m.lv >= 2);
    m.tgt = tgt;

    // Slowly stalk around perimeter, gravitating smoothly toward the active threat quadrant
    let targetOrb = m.orb + 0.16 * dt;
    if (tgt) {
      const threatOrb = atan2(tgt.y, tgt.x);
      const diff = wrapAng(threatOrb - m.orb);
      if (abs(diff) > 0.22) {
        targetOrb = m.orb + clamp(diff, -0.34 * dt, 0.34 * dt);
      }
    }
    m.orb = targetOrb;
    let gx = cos(m.orb) * patrolR;
    let gy = keepRunwayClear(gx, sin(m.orb) * patrolR, ph);
    const dx = gx - m.x, dy = gy - m.y, dist = hypot(dx, dy);
    const mechSpd = 34;

    if (dist > 4) {
      const step = min(dist, mechSpd * dt);
      m.x += (dx / dist) * step;
      m.y += (dy / dist) * step;
      m.speed = clamp(step / max(0.001, mechSpd * dt), 0.3, 1);
      m.legAng = turnToward(m.legAng, atan2(dy, dx), 2.4 * dt);
      m.stepPhase += step * 0.15;
      // Footstep dust cloud + subtle mechanical thump on each stride half-cycle
      const stepIdx = floor(m.stepPhase / PI);
      if (stepIdx !== m.lastStepIdx) {
        m.lastStepIdx = stepIdx;
        const side = stepIdx % 2 ? 1 : -1;
        const fx = m.x - sin(m.legAng) * 14 * side;
        const fy = m.y + cos(m.legAng) * 14 * side;
        if (_api.puff && !_heavyLoad) _api.puff(fx, fy, 3, 5.5, 0.5, '145,138,122', 14, 0.38);
        if (_api.tone) _api.tone(68, 0.075, 'sine', -26, 0.028);
      }
    } else {
      m.speed = max(0, m.speed - dt * 3);
    }

    // Independent upper torso slew
    const desiredTorso = tgt ? atan2(tgt.y - m.y, tgt.x - m.x) : m.legAng;
    m.torsoAng = turnToward(m.torsoAng, desiredTorso, 4.2 * dt);

    // Primary Twin Arm Cannons
    m.cd -= dt;
    if (tgt && m.cd <= 0 && abs(wrapAng(desiredTorso - m.torsoAng)) < 0.45) {
      m.altSide = 1 - m.altSide;
      const side = m.altSide ? 1 : -1;
      if (side < 0) m.recL = 1; else m.recR = 1;
      const a = m.torsoAng;
      const mx = m.x + cos(a) * 18 - sin(a) * 11.4 * side;
      const my = m.y + sin(a) * 18 + cos(a) * 11.4 * side;

      if (m.lv === 1) {
        // Twin rotary autocannons
        m.cd = 0.14;
        const dmg = refHp * 0.46;
        pushBolt('auto', mx, my, tgt.x + (Math.random() - 0.5) * 6, tgt.y + (Math.random() - 0.5) * 6, 0.09);
        dealApexDamage('combat_mech', tgt, dmg, { pen: 0.65 });
        if (_api.sfx) _api.sfx('mg', mx, my);
      } else {
        // Lv 2-3 Twin Overcharged Plasma Cannons
        m.cd = m.lv === 2 ? 0.34 : 0.28;
        const dmg = refHp * (m.lv === 2 ? 1.55 : 2.15);
        pushBolt('plasma', mx, my, tgt.x, tgt.y, 0.16);
        dealApexDamage('combat_mech', tgt, dmg, { pen: m.lv === 2 ? 0.9 : 1.0, armorBonus: 0.25 });
        apexSplash('combat_mech', tgt.x, tgt.y, m.lv === 2 ? 26 : 34, dmg * 0.48, { pen: 0.95 });
        if (_api.spark && !_heavyLoad) _api.spark(tgt.x, tgt.y, 4, 75, ['#47eeff', '#ffba42', '#efffff'], 0.25, 1.8);
        if (_api.light && !(_api.isAAA && _api.isAAA())) _api.light(mx, my, 46, '90,235,255', 0.1);
        if (_api.tone) _api.tone(360, 0.1, 'sawtooth', -180, 0.032);
      }
    }

    // Read the resolved cooldown so the coils drop out on the firing frame.
    m.coilCharge = m.lv >= 2 && tgt ? clamp(1 - m.cd / 0.24, 0, 1) : 0;

    // Shoulder Micro-Missile Salvo (4 / 6 / 8 missiles)
    m.mslCd -= dt;
    if (tgt && m.mslCd <= 0) {
      const count = 2 + m.lv * 2; // 4, 6, 8
      m.mslCd = m.lv === 1 ? 4.8 : m.lv === 2 ? 4.2 : 3.6;
      m.mslFl = 1.0;
      const G = _api.G;
      _poolBuf.length = 0;
      if (G && Array.isArray(G.enemies)) {
        for (let i = 0; i < G.enemies.length && _poolBuf.length < 16; i++) {
          const e = G.enemies[i];
          if (e && !e.dead && isTargetVisible(e)) _poolBuf.push(e);
        }
      }
      const pLen = _poolBuf.length;
      for (let i = 0; i < count; i++) {
        const pick = pLen ? _poolBuf[i % pLen] : tgt;
        const side = (i % 2) ? 1 : -1;
        const sx = m.x - cos(m.torsoAng) * 5 - sin(m.torsoAng) * 10 * side;
        const sy = m.y - sin(m.torsoAng) * 5 + cos(m.torsoAng) * 10 * side;
        const tx = pick.x + (Math.random() - 0.5) * 18;
        const ty = pick.y + (Math.random() - 0.5) * 18;
        const d = hypot(tx - sx, ty - sy);
        pushRocket(
          'micro', 'combat_mech', sx, sy, 8, tx, ty, pick,
          atan2(ty - sy, tx - sx) + side * 0.35,
          clamp(d / 210 + i * 0.055, 0.35, 1.35),
          28 + (i % 3) * 10, 8, refHp * (1.05 + m.lv * 0.42), 28, 0, false, 0
        );
      }
      _poolBuf.length = 0;
      if (_api.sfx) _api.sfx('nade', m.x, m.y);
    }

    // Lv 3 Aegis Reactive Energy Shield: intercepts incoming enemy shells/shots + EMP counter-pulse
    if (m.lv >= 3) {
      m.shieldR = 30;
      m.shieldCd -= dt;
      m.shieldScanT = (m.shieldScanT || 0) - dt;
      m.empCd -= dt;
      m.empScanT = (m.empScanT || 0) - dt;
      const G = _api.G;
      if (m.shieldCd <= 0 && m.shieldScanT <= 0 && G) {
        m.shieldScanT = 0.1;
        let intercepted = 0;
        if (Array.isArray(G.shells)) {
          for (let i = G.shells.length - 1; i >= 0 && intercepted < 2; i--) {
            const sh = G.shells[i];
            if (sh && hypot(sh.x - m.x, sh.y - m.y) < 105) {
              G.shells.splice(i, 1);
              intercepted++;
              if (_api.spark && !_heavyLoad) _api.spark(sh.x, sh.y, 6, 90, ['#47eeff', '#efffff'], 0.3, 1.8);
            }
          }
        }
        if (Array.isArray(G.eshots)) {
          for (let i = G.eshots.length - 1; i >= 0 && intercepted < 3; i--) {
            const es = G.eshots[i];
            if (es && hypot(es.x - m.x, es.y - m.y) < 52) {
              G.eshots.splice(i, 1);
              intercepted++;
            }
          }
        }
        if (intercepted > 0) {
          m.shieldFlash = 1.0;
          m.shieldCd = 1.4;
          _run.stats.intercepts += intercepted;
          pushRing('emp', m.x, m.y, 26, 66, 0.34);
          if (_api.tone) _api.tone(1280, 0.08, 'sine', -420, 0.025);
        }
      }
      // Periodic close-quarters EMP pulse when enemies crowd the mech (throttled scan)
      if (m.empCd <= 0 && m.empScanT <= 0 && G && Array.isArray(G.enemies)) {
        m.empScanT = 0.22;
        let closeCount = 0;
        for (let i = 0; i < G.enemies.length; i++) {
          const e = G.enemies[i];
          if (e && !e.dead && hypot(e.x - m.x, e.y - m.y) < 88) {
            if (++closeCount >= 2) break;
          }
        }
        if (closeCount >= 2) {
          m.empCd = 5.5;
          m.shieldFlash = 1.0;
          pushRing('emp', m.x, m.y, 18, 92, 0.42);
          apexSplash('combat_mech', m.x, m.y, 90, refHp * 1.15, { pen: 1, armorBonus: 0.3 });
          for (let i = 0; i < G.enemies.length; i++) {
            const e = G.enemies[i];
            if (e && !e.dead && hypot(e.x - m.x, e.y - m.y) < 92) {
              e.stun = max(e.stun || 0, 1.1);
            }
          }
          if (_api.tone) _api.tone(240, 0.22, 'sawtooth', 480, 0.032);
        }
      }
    }
  }

  function updateMlrsTrucks(dt, ph, refHp) {
    const trucks = _run.mlrs;
    if (!trucks.length) return;
    const laneR = max((_api.laneHalf ? _api.laneHalf() : ph + 34) + 22, ph + 54);

    for (let i = 0; i < trucks.length; i++) {
      const u = trucks[i];
      u.fl = max(0, u.fl - dt * 3.4);
      u.recoil = max(0, u.recoil - dt * 4.2);
      u.cd -= dt;

      // Patrol outer lane smoothly (slow down when firing a ripple salvo)
      const firing = u.salvoLeft > 0;
      const angularSpd = firing ? 0.04 : 0.22;
      u.orb -= angularSpd * dt;
      const gx = cos(u.orb) * laneR;
      const gy = keepRunwayClear(gx, sin(u.orb) * laneR, ph);
      const dx = gx - u.x, dy = gy - u.y, dist = hypot(dx, dy);
      const spd = firing ? 14 : 42;
      if (dist > 2) {
        const moveA = atan2(dy, dx);
        const steerDiff = wrapAng(moveA - u.ang);
        u.steer = clamp(steerDiff * 1.8, -0.5, 0.5);
        u.ang = turnToward(u.ang, moveA, 2.8 * dt);
        const step = min(dist, spd * dt);
        u.x += (dx / dist) * step;
        u.y += (dy / dist) * step;
      } else {
        u.steer *= max(0, 1 - dt * 6);
      }

      // Acquire enemy cluster for arcing saturation barrage
      if (u.cd <= 0 && u.salvoLeft <= 0) {
        const cluster = pickClusterTarget(55);
        if (cluster) {
          u.salvoTarget = { x: cluster.x, y: cluster.y, ref: cluster };
          u.salvoLeft = 3 + u.lv; // 4 / 5 / 6 rockets
          u.salvoT = 0;
          u.cd = u.lv === 1 ? 5.2 : u.lv === 2 ? 4.6 : 4.0;
        } else {
          u.cd = 0.5;
        }
      }

      const aimAng = u.salvoTarget
        ? atan2(u.salvoTarget.y - u.y, u.salvoTarget.x - u.x)
        : u.ang;
      u.podAng = turnToward(u.podAng, aimAng, 4.5 * dt);

      if (u.salvoLeft > 0) {
        u.salvoT -= dt;
        if (u.salvoT <= 0) {
          u.salvoLeft--;
          u.salvoT = 0.115;
          u.fl = 1.0;
          u.recoil = 1.0;
          const ref = u.salvoTarget && u.salvoTarget.ref && !u.salvoTarget.ref.dead
            ? u.salvoTarget.ref : u.salvoTarget;
          const spread = 24 + u.lv * 5;
          const tx = ref.x + (Math.random() - 0.5) * spread * 2;
          const ty = ref.y + (Math.random() - 0.5) * spread * 2;
          const sx = u.x - cos(u.ang) * 5 + cos(u.podAng) * 5;
          const sy = u.y - sin(u.ang) * 5 + sin(u.podAng) * 5;
          const d = hypot(tx - sx, ty - sy);
          pushRocket(
            'mlrs', 'mlrs_truck', sx, sy, 6, tx, ty, null, u.podAng,
            clamp(d / 185, 0.5, 1.55), 48 + Math.random() * 22, 6,
            refHp * (u.lv === 1 ? 1.55 : u.lv === 2 ? 2.1 : 2.75),
            u.lv === 1 ? 42 : u.lv === 2 ? 48 : 56,
            u.lv >= 2 ? u.lv : 0, false, 0
          );
          if (_api.puff && !_heavyLoad) _api.puff(sx - cos(u.podAng) * 12, sy - sin(u.podAng) * 12, 2, 5, 0.5, '215,195,165', 22, 0.42);
          if (_api.light && !(_api.isAAA && _api.isAAA())) _api.light(sx, sy, 48, '255,160,60', 0.12);
          if (_api.sfx) _api.sfx('nade', sx, sy);
        }
      }
    }
  }

  function updateStealthVtols(dt, ph, refHp) {
    const vtols = _run.vtols;
    if (!vtols.length) return;
    const orbitR = max(ph + 115, (_api.vision ? _api.vision() : 230) * 0.64);

    for (let i = 0; i < vtols.length; i++) {
      const v = vtols[i];
      v.railFl = max(0, v.railFl - dt * 3.8);
      v.railCd -= dt;
      v.mslCd -= dt;

      // Smooth banking orbital kinematics (slight figure-8 radial weave for organic stealth flight)
      const prevAng = v.ang;
      v.orb += (0.38 + i * 0.04) * dt;
      const rad = orbitR + sin(v.orb * 2 + i * 2) * 28;
      const nx = cos(v.orb) * rad;
      const ny = sin(v.orb) * rad;
      const moveA = atan2(ny - v.y, nx - v.x);
      v.x = nx;
      v.y = ny;
      v.ang = turnToward(v.ang, moveA, 3.6 * dt);
      const turnRate = wrapAng(v.ang - prevAng) / max(0.001, dt);
      const targetBank = clamp(turnRate * 0.85 + 0.34, -0.95, 0.95);
      v.bank += (targetBank - v.bank) * min(1, dt * 6);

      // Nose Rail-Cannon (hypervelocity piercing cyan-white rail beam)
      if (v.railCd <= 0) {
        const tgt = pickTarget(v, max(360, orbitR * 1.8), true, true);
        if (tgt) {
          v.railCd = v.lv === 1 ? 1.15 : v.lv === 2 ? 0.95 : 0.80;
          v.railFl = 1.0;
          const mx = v.x + cos(v.ang) * 20;
          const my = v.y + sin(v.ang) * 20;
          const ba = atan2(tgt.y - my, tgt.x - mx);
          const beamLen = min(380, hypot(tgt.x - mx, tgt.y - my) + 65);
          const bx = mx + cos(ba) * beamLen;
          const by = my + sin(ba) * beamLen;
          // Keep the impact on the enemy and draw the piercing exit trail separately.
          pushBolt('rail', mx, my, tgt.x, tgt.y, 0.22, beamLen);

          // Pierces up to 2 / 3 / 4 enemies along the rail beam!
          const maxHits = v.lv + 1;
          const dmg = refHp * (v.lv === 1 ? 1.4 : v.lv === 2 ? 1.9 : 2.45);
          dealApexDamage('vtol_gunship', tgt, dmg, { pen: 0.95, crit: true, airBonus: 0.3 });
          let hits = 1;
          const G = _api.G;
          const dx = bx - mx, dy = by - my, len2 = max(1, dx * dx + dy * dy);
          const scanList = tgt.air ? (G && G.sky) : (G && G.enemies);
          if (Array.isArray(scanList)) {
            for (let j = 0; j < scanList.length && hits < maxHits; j++) {
              const o = scanList[j];
              if (!o || o === tgt || o.dead || !isTargetVisible(o)) continue;
              const t = clamp(((o.x - mx) * dx + (o.y - my) * dy) / len2, 0, 1);
              const px = mx + dx * t, py = my + dy * t;
              if (hypot(o.x - px, o.y - py) <= (o.r || 8) + 12) {
                dealApexDamage('vtol_gunship', o, dmg * 0.8, { pen: 0.95, airBonus: 0.3 });
                hits++;
              }
            }
          }
          if (_api.spark && !_heavyLoad) _api.spark(tgt.x, tgt.y, 5, 110, ['#47eeff', '#efffff'], 0.28, 1.8);
          if (_api.light && !(_api.isAAA && _api.isAAA())) _api.light(tgt.x, tgt.y, 55, '90,235,255', 0.14);
          if (_api.tone) _api.tone(1420, 0.11, 'sawtooth', -980, 0.03);
        } else {
          v.railCd = 0.25;
        }
      }

      v.railCharge = clamp(1 - v.railCd / 0.38, 0, 1);

      // Underwing Smart-Missiles (zero-alloc top-4 target insertion, targets ground armor & enemy air!)
      if (v.mslCd <= 0) {
        const G = _api.G;
        let found = 0;
        for (let k = 0; k < 4; k++) { _topTargets[k] = null; _topScores[k] = -1e18; }
        const insertTop = (e) => {
          const sc = (e.boss ? 9e6 : e.air ? 5e6 : e.veh ? 2e6 : 0) + (e.hp || 0);
          if (found === 4 && sc <= _topScores[3]) return;
          let pos = found < 4 ? found++ : 3;
          while (pos > 0 && sc > _topScores[pos - 1]) {
            _topTargets[pos] = _topTargets[pos - 1];
            _topScores[pos] = _topScores[pos - 1];
            pos--;
          }
          _topTargets[pos] = e;
          _topScores[pos] = sc;
        };
        if (G && Array.isArray(G.sky)) {
          for (let j = 0; j < G.sky.length; j++) {
            const e = G.sky[j];
            if (e && !e.dead && isTargetVisible(e)) insertTop(e);
          }
        }
        if (G && Array.isArray(G.enemies)) {
          for (let j = 0; j < G.enemies.length; j++) {
            const e = G.enemies[j];
            if (e && !e.dead && isTargetVisible(e)) insertTop(e);
          }
        }
        if (found > 0) {
          const salvo = 1 + v.lv; // 2 / 3 / 4 smart-missiles
          v.mslCd = v.lv === 1 ? 3.4 : v.lv === 2 ? 2.8 : 2.4;
          for (let k = 0; k < salvo; k++) {
            const pick = _topTargets[k % found];
            const side = k % 2 ? 1 : -1;
            const sx = v.x - sin(v.ang) * 11 * side;
            const sy = v.y + cos(v.ang) * 11 * side;
            const d = hypot(pick.x - sx, pick.y - sy);
            pushRocket(
              'smart', 'vtol_gunship', sx, sy, 32, pick.x, pick.y, pick,
              v.ang + side * 0.22, clamp(d / 280 + k * 0.07, 0.32, 1.1),
              12, 32, refHp * (1.45 + v.lv * 0.42), 30, 0, true, 0.4
            );
          }
          for (let k = 0; k < 4; k++) _topTargets[k] = null;
          if (_api.tone) _api.tone(640, 0.08, 'triangle', 320, 0.025);
        } else {
          v.mslCd = 0.35;
        }
      }
    }
  }

  function updatePlasmaSpire(dt, ph, refHp) {
    const sp = _run.spire;
    if (!sp) return;

    // Keep spire anchored cleanly on Master Courtyard Grid (+0.64, +0.22) as walls expand
    sp.x = max(18, ph * 0.64);
    sp.y = ph * 0.22;
    sp.maxCd = sp.lv === 1 ? 2.1 : sp.lv === 2 ? 1.75 : 1.45;
    sp.cd -= dt;
    sp.charge = clamp(1 - sp.cd / sp.maxCd, 0, 1);

    // Decay active plasma beam visuals
    for (let i = sp.beams.length - 1; i >= 0; i--) {
      sp.beams[i].life -= dt;
      if (sp.beams[i].life <= 0) sp.beams.splice(i, 1);
    }

    const tgt = pickTarget(sp, max(290, (_api.vision ? _api.vision() : 260) * 1.08), true, true);
    if (tgt) {
      sp.ang = turnToward(sp.ang, atan2(tgt.y - sp.y, tgt.x - sp.x), 5.5 * dt);
    } else {
      sp.ang += 0.9 * dt;
    }

    if (tgt && sp.cd <= 0) {
      sp.cd = sp.maxCd;
      const hops = 1 + sp.lv * 2; // 3 / 5 / 7 targets
      const baseDmg = refHp * (sp.lv === 1 ? 1.85 : sp.lv === 2 ? 2.55 : 3.4);
      _chainHit.clear();
      const pts = [{ x: sp.x, y: sp.y }];
      let cur = tgt;

      for (let h = 0; h < hops && cur; h++) {
        _chainHit.add(cur);
        pts.push({ x: cur.x, y: cur.y });
        const hopDmg = baseDmg * Math.pow(0.85, h);
        // Strip enemy shields rapidly + massive +45% melt bonus vs armored vehicles, bosses & robotic walkers!
        if (cur.sh > 0) cur.sh = max(0, cur.sh - hopDmg * 0.55);
        dealApexDamage('plasma_spire', cur, hopDmg, { pen: 1.0, armorBonus: 0.45, crit: h === 0 });
        if (_api.spark && !_heavyLoad) _api.spark(cur.x, cur.y, 4, 70, ['#47eeff', '#9260ff', '#efffff'], 0.28, 1.7);
        const cx = cur.x, cy = cur.y;
        cur = hopChainTarget(cx, cy, 125, _chainHit);
      }
      _chainHit.clear();

      sp.beams.push({ pts, life: 0.38, max: 0.38 });
      pushRing('plasma', tgt.x, tgt.y, 6, 26, 0.28);
      if (_api.light && !(_api.isAAA && _api.isAAA())) {
        _api.light(sp.x, sp.y, 70, '120,160,255', 0.22);
        _api.light(tgt.x, tgt.y, 65, '80,235,255', 0.22);
      }
      if (_api.tone) _api.tone(540, 0.14, 'sawtooth', 420, 0.032);
    }
  }

  function updateApexFx(dt) {
    const bolts = _run.fx.bolts;
    for (let i = bolts.length - 1; i >= 0; i--) {
      bolts[i].life -= dt;
      if (bolts[i].life <= 0) {
        const dead = bolts[i];
        bolts[i] = bolts[bolts.length - 1];
        bolts.pop();
        _boltPool.push(dead);
      }
    }

    const rings = _run.fx.rings;
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i];
      r.life -= dt;
      const p = clamp(1 - r.life / max(0.01, r.max), 0, 1);
      r.r = r.r0 + (r.r1 - r.r0) * (1 - (1 - p) * (1 - p));
      if (r.life <= 0) {
        rings[i] = rings[rings.length - 1];
        rings.pop();
        _ringPool.push(r);
      }
    }

    const rockets = _run.fx.rockets;
    for (let i = rockets.length - 1; i >= 0; i--) {
      const rk = rockets[i];
      rk.t += dt;
      const p = clamp(rk.t / max(0.05, rk.dur), 0, 1);
      if (rk.tgt && !rk.tgt.dead) {
        rk.tx = rk.tgt.x;
        rk.ty = rk.tgt.y;
      }
      const prevX = rk.x, prevY = rk.y, prevZ = rk.z;
      const startZ = rk.startZ || 6;
      rk.x = rk.sx + (rk.tx - rk.sx) * p;
      rk.y = rk.sy + (rk.ty - rk.sy) * p;
      rk.z = startZ * (1 - p) + sin(p * PI) * (rk.apexZ || 34);
      rk.ang = atan2((rk.y - rk.z) - (prevY - prevZ), rk.x - prevX);

      // Zero-alloc ring buffer write for rocket smoke trail
      const h = rk.trailHead;
      rk.trailX[h] = rk.x;
      rk.trailY[h] = rk.y;
      rk.trailZ[h] = rk.z;
      rk.trailHead = (h + 1) % rk.trailCap;
      if (rk.trailLen < rk.trailCap) rk.trailLen++;

      if (p >= 1) {
        // Impact detonation!
        apexSplash(rk.src, rk.tx, rk.ty, rk.r, rk.dmg, {
          pen: 1.0,
          hitAir: !!rk.hitAir,
          airBonus: rk.airBonus || 0
        });
        if (_api.boomFx) _api.boomFx(rk.tx, rk.ty, rk.r * 0.85, rk.kind === 'mlrs');
        if (_api.light && !(_api.isAAA && _api.isAAA())) {
          _api.light(rk.tx, rk.ty, rk.r * 1.4, rk.kind === 'smart' ? '70,225,255' : '255,155,55', 0.22);
        }
        if (rk.kind === 'mlrs') {
          if (_api.sfx) _api.sfx('boom', rk.tx, rk.ty, 0.55);
          // Cluster submunitions for Lv 2-3 Mobile MLRS!
          if (rk.cluster > 0) {
            for (let c = 0; c < rk.cluster; c++) {
              const ca = (c / rk.cluster) * TAU + Math.random() * 0.9;
              const cd = 18 + Math.random() * 20;
              const cx = rk.tx + cos(ca) * cd, cy = rk.ty + sin(ca) * cd;
              apexSplash(rk.src, cx, cy, 24, rk.dmg * 0.45, { pen: 1.0 });
              if (!_heavyLoad || c === 0) {
                if (_api.boomFx) _api.boomFx(cx, cy, 22, false);
                if (_api.fireball) _api.fireball(cx, cy, 16, 0.3);
              }
            }
          }
        }
        rk.tgt = null;
        rockets[i] = rockets[rockets.length - 1];
        rockets.pop();
        _rocketPool.push(rk);
      }
    }
  }

  function applyCbrnGasSurge(dt) {
    // CBRN Lv 2: +15% readiness surge to fortified soldiers & units while Gas Clouds are active!
    if (activeLv('cbrn_seal') < 2) return;
    const zones = V2.weather && V2.weather.gasZones;
    if (!zones || !zones.length) return;
    const G = _api && _api.G;
    if (!G) return;
    const bonusDt = dt * 0.15;
    if (Array.isArray(G.sold)) {
      for (let i = 0; i < G.sold.length; i++) {
        const s = G.sold[i];
        if (s && s.cd > 0 && !V2.claim('unitSuppressed', s)) s.cd = max(0, s.cd - bonusDt);
      }
    }
    if (Array.isArray(G.units)) {
      for (let i = 0; i < G.units.length; i++) {
        const u = G.units[i];
        if (u && u.cd > 0 && !V2.claim('unitSuppressed', u)) u.cd = max(0, u.cd - bonusDt);
      }
    }
  }

  function onUpdateUnits(dt, ph) {
    if (!_api || !_api.running || !_api.G) return;
    if (!_run.lv) spawnApexUnits({ instantDrop: false });
    _heavyLoad = isHeavyCombat();
    const half = ph || getFortHalf();
    const refHp = getWaveRefHp();

    applyCbrnSeals();
    applyCbrnGasSurge(dt);
    updateRoboSoldiers(dt, half, refHp);
    updateCombatMech(dt, half, refHp);
    updateMlrsTrucks(dt, half, refHp);
    updateStealthVtols(dt, half, refHp);
    updatePlasmaSpire(dt, half, refHp);
    updateApexFx(dt);
  }

  // ==================== WORLD RENDERING (LOW, MEDIUM & AAA HIGH) ====================
  function onDrawUnitsPost(ctx) {
    if (!ctx || !_api || !_api.G) return;
    const G = _api.G;
    const time = G.time || 0;
    const isAAA = !!(_api.isAAA && _api.isAAA());
    const heavy = _heavyLoad;
    const submitLight = (isAAA && V2.chaosgl2 && typeof V2.chaosgl2.submitLight === 'function')
      ? V2.chaosgl2.submitLight : null;

    // CBRN Overpressure filtration indicators on sealed trucks & emplacements during Gas Attacks
    if (activeLv('cbrn_seal') >= 1 && V2.weather && V2.weather.gasZones && V2.weather.gasZones.length > 0) {
      if (Array.isArray(G.units)) {
        for (let i = 0; i < G.units.length; i++) {
          const u = G.units[i];
          if (u && SEALABLE_UNITS[u.k] && u.gasImmune) visuals.drawCbrnHalo(ctx, u, time);
        }
      }
    }

    // Arc-Plasma Spire (fort-mounted energy tower)
    if (_run.spire) {
      visuals.drawPlasmaSpire(ctx, _run.spire, time, isAAA, submitLight, heavy);
    }

    // Mobile MLRS Battery
    for (let i = 0; i < _run.mlrs.length; i++) {
      visuals.drawMlrsTruck(ctx, _run.mlrs[i], time, isAAA, submitLight);
    }

    // Autonomous Robo-Soldiers
    for (let i = 0; i < _run.robos.length; i++) {
      visuals.drawRoboSoldier(ctx, _run.robos[i], time, isAAA, submitLight, heavy);
    }

    // Vanguard Combat Mech (centerpiece hero walker + drop-pod + hex shield)
    if (_run.mech) {
      visuals.drawCombatMech(ctx, _run.mech, time, isAAA, submitLight);
    }

    // Ground/mid-layer bolts, arcing rockets, EMP/drop-pod shockwaves
    visuals.drawApexFx(ctx, _run.fx, time, isAAA, submitLight, heavy);
  }

  function onDrawPlanesPost(_planes, ctx) {
    if (!ctx || !_api || !_api.G || !_run.vtols.length) return;
    const time = _api.G.time || 0;
    const isAAA = !!(_api.isAAA && _api.isAAA());
    const submitLight = (isAAA && V2.chaosgl2 && typeof V2.chaosgl2.submitLight === 'function')
      ? V2.chaosgl2.submitLight : null;

    for (let i = 0; i < _run.vtols.length; i++) {
      visuals.drawStealthVtol(ctx, _run.vtols[i], time, isAAA, submitLight);
    }
  }

  // ==================== R&D APEX TECH SUB-TOGGLE & UI ====================
  function injectApexCss() {
    if (typeof document === 'undefined' || document.getElementById('v2ApexCss')) return;
    const st = document.createElement('style');
    st.id = 'v2ApexCss';
    st.textContent = `
.apex-subtoggle{display:inline-flex;align-items:center;gap:6px;padding:4px;margin:0 0 14px;border-radius:var(--rad-pill,999px);
  background:rgba(16,22,16,.88);border:1px solid rgba(110,195,255,.26);box-shadow:0 4px 16px rgba(0,0,0,.3);max-width:100%;flex-wrap:wrap}
.apex-subtoggle button{position:relative;display:inline-flex;align-items:center;gap:7px;min-height:44px;padding:0 16px;border-radius:var(--rad-pill,999px);
  border:1px solid transparent;background:transparent;color:var(--c-text-2,#b9c1aa);cursor:pointer;
  font:700 12px/1 var(--f-display,Oxanium,sans-serif);letter-spacing:.12em;text-transform:uppercase;transition:all .16s ease}
.apex-subtoggle button.on{background:linear-gradient(135deg,rgba(71,238,255,.22),rgba(14,116,204,.28));color:#efffff;
  border-color:rgba(71,238,255,.55);box-shadow:0 0 18px rgba(71,238,255,.18)}
.apex-subtoggle button[data-apex-tab="std"].on{background:linear-gradient(135deg,rgba(110,195,255,.2),rgba(110,195,255,.08));
  color:var(--c-text,#e6ead9);border-color:rgba(110,195,255,.45);box-shadow:none}
.apex-subtoggle button:disabled{opacity:.58;cursor:not-allowed;color:var(--c-dim,#8f9882)}
.apex-subtoggle .apex-pill-lock{font:700 11px/1 var(--f-display,Oxanium,sans-serif);padding:3px 7px;border-radius:999px;
  background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);color:var(--c-dim,#8f9882);letter-spacing:.08em}
.apex-subtoggle .apex-dot{width:8px;height:8px;border-radius:50%;background:#47eeff;box-shadow:0 0 8px #47eeff}
.apex-view{display:flex;flex-direction:column;gap:18px;padding-bottom:18px}
.apex-hdr{display:flex;align-items:center;gap:14px 20px;flex-wrap:wrap;padding:16px 18px;border-radius:var(--rad-lg,14px);
  background:linear-gradient(135deg,rgba(20,56,78,.58),rgba(16,24,22,.82) 65%);
  border:1px solid rgba(71,238,255,.32);box-shadow:0 8px 26px rgba(0,0,0,.28)}
.apex-hdr-rp{display:flex;align-items:center;gap:12px}
.apex-hdr-ico{width:46px;height:46px;border-radius:12px;display:grid;place-items:center;font:800 18px var(--f-display,Oxanium,sans-serif);
  color:#47eeff;background:radial-gradient(circle at 50% 35%,rgba(71,238,255,.28),rgba(9,142,255,.06));border:1px solid rgba(71,238,255,.42)}
.apex-hdr-rp small{display:block;font:700 11px var(--f-display,Oxanium,sans-serif);letter-spacing:.18em;color:#8beeff}
.apex-hdr-rp b{font:800 26px/1.1 var(--f-display,Oxanium,sans-serif);color:#f0fbff}
.apex-hdr-rp b em{margin-left:5px;font-style:normal;font-size:14px;color:#47eeff}
.apex-hdr-meta{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.apex-chip{font:700 11px/1 var(--f-display,Oxanium,sans-serif);letter-spacing:.1em;padding:6px 10px;border-radius:999px;
  background:rgba(71,238,255,.1);border:1px solid rgba(71,238,255,.3);color:#9ef5ff}
.apex-chip.go{background:rgba(99,245,181,.12);border-color:rgba(99,245,181,.4);color:#8ff8c8}
.apex-hdr p{flex:1;min-width:220px;margin:0;font:400 13px/1.45 var(--f-body,Inter,sans-serif);color:var(--c-text-2,#b9c1aa)}
.apex-branch{display:flex;flex-direction:column;gap:10px}
.apex-bhead{display:flex;align-items:center;gap:10px;padding-left:10px;border-left:3px solid var(--br-c,#47eeff)}
.apex-bhead h2{margin:0;font:800 14px/1.2 var(--f-display,Oxanium,sans-serif);letter-spacing:.16em;color:#eef6fa}
.apex-bhead span{font:400 12px/1.3 var(--f-body,Inter,sans-serif);color:var(--c-dim,#8f9882)}
.apex-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
@media (max-width:740px){.apex-grid{grid-template-columns:1fr}}
.apex-card{position:relative;display:flex;flex-direction:column;gap:10px;padding:14px;border-radius:var(--rad-lg,14px);
  background:linear-gradient(180deg,rgba(24,33,38,.92),rgba(17,22,22,.96));
  border:1px solid rgba(110,195,255,.22);box-shadow:var(--el-1,0 2px 8px rgba(0,0,0,.25));transition:border-color .16s ease,box-shadow .16s ease}
.apex-card.owned{border-color:rgba(71,238,255,.45);box-shadow:0 0 22px rgba(71,238,255,.1)}
.apex-card.can{border-color:rgba(99,245,181,.52)}
.apex-card.maxed{border-color:rgba(255,186,66,.52)}
.apex-card.locked{opacity:.86}
.apex-card.flash{animation:apexFlash 1.2s ease-out}
@keyframes apexFlash{0%,45%{box-shadow:0 0 0 2px #47eeff,0 0 28px rgba(71,238,255,.45)}100%{box-shadow:none}}
.apex-top{display:flex;gap:12px;align-items:flex-start}
.apex-thumb-wrap{flex:none;width:76px;height:76px;border-radius:12px;overflow:hidden;position:relative;
  background:radial-gradient(circle at 50% 45%,rgba(28,62,84,.72),rgba(9,15,22,.96));
  border:1px solid rgba(71,238,255,.28);display:grid;place-items:center}
.apex-thumb-wrap canvas{width:76px;height:76px;display:block}
.apex-card.locked .apex-thumb-wrap canvas{filter:grayscale(.72) brightness(.7)}
.apex-info{flex:1;min-width:0;display:flex;flex-direction:column;gap:5px}
.apex-title-row{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.apex-name{font:800 15px/1.2 var(--f-display,Oxanium,sans-serif);letter-spacing:.03em;color:#f2f8fb}
.apex-lv{font:700 11px/1 var(--f-display,Oxanium,sans-serif);letter-spacing:.1em;padding:4px 8px;border-radius:999px;
  background:rgba(71,238,255,.14);border:1px solid rgba(71,238,255,.35);color:#8ef4ff;white-space:nowrap}
.apex-card.maxed .apex-lv{background:rgba(255,186,66,.16);border-color:rgba(255,186,66,.45);color:#ffd57a}
.apex-pips{display:flex;gap:5px}
.apex-pips i{display:block;height:4px;flex:1;max-width:26px;border-radius:2px;background:rgba(255,255,255,.12)}
.apex-pips i.on{background:linear-gradient(90deg,#47eeff,#098eff);box-shadow:0 0 8px rgba(71,238,255,.45)}
.apex-card.maxed .apex-pips i.on{background:linear-gradient(90deg,#ffba42,#ffdf85)}
.apex-tags{display:flex;flex-wrap:wrap;gap:5px}
.apex-tag{font:700 11px/1 var(--f-display,Oxanium,sans-serif);letter-spacing:.07em;padding:3px 7px;border-radius:6px;
  background:rgba(255,255,255,.05);border:1px solid rgba(190,210,150,.18);color:#c2d4de}
.apex-desc{margin:0;font:400 12.5px/1.45 var(--f-body,Inter,sans-serif);color:var(--c-text-2,#b9c1aa)}
.apex-tiers{display:flex;flex-direction:column;gap:4px;padding:8px 10px;border-radius:10px;background:rgba(0,0,0,.24);border:1px solid rgba(255,255,255,.06)}
.apex-trow{display:flex;gap:8px;font:500 12px/1.35 var(--f-body,Inter,sans-serif);color:var(--c-dim,#8f9882)}
.apex-trow b{flex:none;font:700 11px/1.35 var(--f-display,Oxanium,sans-serif);letter-spacing:.08em;color:var(--c-dim,#8f9882);min-width:32px}
.apex-trow.cur{color:#e8f8ff}
.apex-trow.cur b{color:#47eeff}
.apex-trow.nxt{color:#c9f6dc}
.apex-trow.nxt b{color:#63f5b5}
.apex-gate{display:flex;flex-direction:column;gap:5px;padding:8px 10px;border-radius:10px;background:rgba(255,186,66,.07);border:1px solid rgba(255,186,66,.26)}
.apex-gate-txt{display:flex;justify-content:space-between;gap:8px;font:700 11.5px/1.2 var(--f-display,Oxanium,sans-serif);letter-spacing:.07em;color:#ffd075}
.apex-gate-bar{height:5px;border-radius:3px;background:rgba(0,0,0,.38);overflow:hidden}
.apex-gate-bar i{display:block;height:100%;background:linear-gradient(90deg,#e3a82c,#ffd76a)}
.apex-btn{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;min-height:46px;padding:8px 14px;border-radius:11px;
  border:1px solid rgba(110,195,255,.28);background:rgba(255,255,255,.04);color:var(--c-text-2,#b9c1aa);cursor:pointer;
  font:800 13px/1.15 var(--f-display,Oxanium,sans-serif);letter-spacing:.09em;text-transform:uppercase;transition:transform .1s ease,filter .15s ease}
.apex-btn.go{background:linear-gradient(135deg,#5cefff,#1493e6);color:#041621;border-color:#98f6ff;box-shadow:0 6px 20px rgba(32,188,255,.28)}
.apex-btn.go:active{transform:scale(.985)}
.apex-btn.maxed{background:rgba(255,186,66,.12);border-color:rgba(255,186,66,.35);color:#ffd57a;cursor:default}
.apex-btn:disabled:not(.maxed){opacity:.65;cursor:not-allowed}
.apex-btn small{font:700 11.5px/1 var(--f-display,Oxanium,sans-serif);opacity:.9}
`;
    document.head.appendChild(st);
  }

  function paintApexThumb(canvas, techId, lv) {
    if (!canvas) return;
    const c = canvas.getContext('2d');
    if (!c) return;
    const w = canvas.width, h = canvas.height;
    c.clearRect(0, 0, w, h);
    c.save();
    // Subtle blueprint grid backdrop
    c.strokeStyle = 'rgba(71,238,255,.08)';
    c.lineWidth = 1;
    for (let x = 16; x < w; x += 16) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, h); c.stroke(); }
    for (let y = 16; y < h; y += 16) { c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }
    const showLv = max(1, lv || 1);
    const cx = w * 0.5, cy = h * 0.5;
    if (techId === 'robo_squad') {
      c.translate(cx, cy); c.scale(2.8, 2.8);
      visuals.drawRoboSoldier(c, { x: -4, y: -4, lv: showLv, ang: -0.35, stridePhase: 0.7, speed: 0.8, recoilL: 0.35, recoilR: 0 }, 0.8, false, null);
      visuals.drawRoboSoldier(c, { x: 6, y: 5, lv: showLv, ang: -0.25, stridePhase: 2.3, speed: 0.8, recoilL: 0, recoilR: 0.6 }, 0.8, false, null);
    } else if (techId === 'combat_mech') {
      c.translate(cx, cy); c.scale(1.65, 1.65);
      visuals.drawCombatMech(c, {
        x: 0, y: 0, lv: showLv, legAng: -0.3, torsoAng: -0.45, stepPhase: 0.9, speed: 0.7,
        dropT: 0, recL: 0.45, recR: 0, mslFl: 0.25, shieldR: showLv >= 3 ? 25 : 0, shieldFlash: 0.1
      }, 1.2, false, null);
    } else if (techId === 'mlrs_truck') {
      c.translate(cx, cy); c.scale(2.15, 2.15);
      visuals.drawMlrsTruck(c, { x: 0, y: 2, lv: showLv, ang: -0.32, podAng: -0.58, steer: 0.22, fl: 0.55, recoil: 0.3 }, 1.1, false, null);
    } else if (techId === 'vtol_gunship') {
      c.translate(cx, cy); c.scale(1.55, 1.55);
      visuals.drawStealthVtol(c, { x: 0, y: 0, lv: showLv, ang: -0.45, bank: 0.32, railFl: 0.4, noShadow: true }, 1.4, false, null);
    } else if (techId === 'cbrn_seal') {
      visuals.drawCbrnBadge(c, cx, cy, 31, showLv, 1.0);
    } else if (techId === 'plasma_spire') {
      c.translate(cx, cy); c.scale(2.15, 2.15);
      visuals.drawPlasmaSpire(c, {
        x: 0, y: 2, lv: showLv, ang: -0.5, charge: 0.85,
        beams: [{ pts: [{ x: 0, y: 2 }, { x: 14, y: -12 }, { x: 20, y: -18 }], life: 0.3, max: 0.38 }]
      }, 1.3, false, null);
    }
    c.restore();
  }

  function renderApexCardHtml(t, prog, rp) {
    const lv = savedLv(t.id);
    const maxed = lv >= t.maxLv;
    const nextGate = maxed ? 0 : t.gates[lv];
    const nextCost = maxed ? 0 : t.costs[lv];
    const gateOpen = maxed || prog >= nextGate;
    const canBuy = !maxed && gateOpen && rp >= nextCost;
    const cls = maxed ? 'maxed owned' : (canBuy ? 'can' : '') + (lv > 0 ? ' owned' : '') + (!gateOpen && lv === 0 ? ' locked' : '');

    let pips = '';
    for (let i = 0; i < t.maxLv; i++) pips += `<i class="${i < lv ? 'on' : ''}"></i>`;

    let tiersHtml = '';
    for (let i = 0; i < t.levels.length; i++) {
      const rowCls = i === lv - 1 ? 'cur' : (i === lv ? 'nxt' : '');
      tiersHtml += `<div class="apex-trow ${rowCls}"><b>LV ${i + 1}</b><span>${t.levels[i]}</span></div>`;
    }

    let footerHtml = '';
    if (maxed) {
      footerHtml = `<button class="apex-btn maxed" disabled><span>MAXED · LV ${lv}</span><small>DEPLOYED</small></button>`;
    } else if (!gateOpen) {
      const pct = clamp(Math.round((prog / max(1, nextGate)) * 100), 0, 100);
      footerHtml =
        `<div class="apex-gate"><div class="apex-gate-txt"><span>LOCKED · ${gateLabel(nextGate).toUpperCase()}</span><span>${prog} / ${nextGate}</span></div>` +
        `<div class="apex-gate-bar"><i style="width:${pct}%"></i></div></div>` +
        `<button class="apex-btn" disabled><span>${lv === 0 ? 'UNLOCK' : 'UPGRADE'} LV ${lv + 1}</span><small>${fmtN(nextCost)} RP</small></button>`;
    } else if (canBuy) {
      footerHtml = `<button class="apex-btn go" data-apex-buy="${t.id}"><span>${lv === 0 ? 'UNLOCK' : 'UPGRADE'} LV ${lv + 1}</span><small>${fmtN(nextCost)} RP</small></button>`;
    } else {
      footerHtml = `<button class="apex-btn" disabled><span>NEED ${fmtN(nextCost - rp)} MORE RP</span><small>${fmtN(nextCost)} RP</small></button>`;
    }

    return `<article class="apex-card ${cls.trim()}" data-apex-card="${t.id}">` +
      `<div class="apex-top">` +
        `<div class="apex-thumb-wrap"><canvas class="apex-thumb" data-apex-th="${t.id}" width="96" height="96"></canvas></div>` +
        `<div class="apex-info">` +
          `<div class="apex-title-row"><span class="apex-name">${t.name}</span><span class="apex-lv">${lv > 0 ? 'LV ' + lv + ' / ' + t.maxLv : 'LOCKED'}</span></div>` +
          `<div class="apex-pips">${pips}</div>` +
          `<div class="apex-tags">${t.tags.map(tag => `<span class="apex-tag">${tag}</span>`).join('')}</div>` +
        `</div>` +
      `</div>` +
      `<p class="apex-desc">${t.desc}</p>` +
      `<div class="apex-tiers">${tiersHtml}</div>` +
      footerHtml +
    `</article>`;
  }

  function buildApexViewHtml() {
    const S = _api && _api.S;
    const rp = (S && (S.rp | 0)) || 0;
    const prog = getProg();
    const tot = totalApexLevels();
    const maxTot = maxTotalApexLevels();
    const aff = affordableApexCount();

    let h = `<section id="apexView" class="apex-view" aria-label="Apex Tech Tree">` +
      `<div class="apex-hdr">` +
        `<div class="apex-hdr-rp"><div class="apex-hdr-ico">⚡</div><div><small>APEX SKUNKWORKS · RP</small><b>${fmtN(rp)}<em>RP</em></b></div></div>` +
        `<div class="apex-hdr-meta">` +
          `<span class="apex-chip">PROTOCOLS ${tot} / ${maxTot}</span>` +
          (aff > 0 ? `<span class="apex-chip go">${aff} READY TO DEPLOY</span>` : '') +
        `</div>` +
        `<p>Experimental futuristic unit lines funded strictly with earned Research Points and campaign milestones. Deployed automatically with your next run.</p>` +
      `</div>`;

    for (let bi = 0; bi < BRANCHES.length; bi++) {
      const br = BRANCHES[bi];
      const list = TECHS.filter(t => t.branch === br.id);
      h += `<div class="apex-branch" style="--br-c:${br.accent}">` +
        `<div class="apex-bhead"><h2>${br.name}</h2><span>${br.subtitle}</span></div>` +
        `<div class="apex-grid">${list.map(t => renderApexCardHtml(t, prog, rp)).join('')}</div>` +
      `</div>`;
    }
    return h + `</section>`;
  }

  function renderApexIntoRd() {
    if (typeof document === 'undefined' || !_api) return;
    const rd = document.getElementById('rd');
    if (!rd) return;
    ensureSaveApex(_api.S);

    // Remove any prior injected nodes before re-mounting cleanly
    const oldToggle = rd.querySelector('#apexSubToggle');
    if (oldToggle) oldToggle.remove();
    const oldView = rd.querySelector('#apexView');
    if (oldView) oldView.remove();

    const rsw = rd.querySelector('.rsw');
    if (!isApexVisible()) {
      _activeTab = 'std';
      if (rsw) rsw.style.display = '';
      return;
    }

    const unlocked = isApexUnlocked();
    if (!unlocked) _activeTab = 'std';
    const aff = unlocked ? affordableApexCount() : 0;

    const toggle = document.createElement('div');
    toggle.id = 'apexSubToggle';
    toggle.className = 'apex-subtoggle';
    toggle.setAttribute('role', 'tablist');
    toggle.setAttribute('aria-label', 'Research Programs');
    toggle.innerHTML =
      `<button type="button" role="tab" data-apex-tab="std" class="${_activeTab === 'std' ? 'on' : ''}" aria-selected="${_activeTab === 'std'}">STANDARD R&amp;D</button>` +
      `<button type="button" role="tab" data-apex-tab="apex" class="${_activeTab === 'apex' ? 'on' : ''}" aria-selected="${_activeTab === 'apex'}"${unlocked ? '' : ' disabled'}>` +
        `APEX TECH${unlocked ? (aff > 0 ? '<span class="apex-dot" title="Apex tech affordable"></span>' : '') : '<span class="apex-pill-lock">W35</span>'}` +
      `</button>`;

    const vhead = rd.querySelector('.vhead');
    if (vhead && vhead.parentNode === rd) {
      vhead.insertAdjacentElement('afterend', toggle);
    } else {
      rd.prepend(toggle);
    }

    if (_activeTab === 'apex' && unlocked) {
      if (rsw) rsw.style.display = 'none';
      toggle.insertAdjacentHTML('afterend', buildApexViewHtml());
      const thumbs = rd.querySelectorAll('canvas[data-apex-th]');
      for (let i = 0; i < thumbs.length; i++) {
        const cv = thumbs[i];
        const id = cv.getAttribute('data-apex-th');
        paintApexThumb(cv, id, savedLv(id));
      }
    } else {
      if (rsw) rsw.style.display = '';
    }
  }

  function buyApexTech(id) {
    if (!_api || !_api.S) return false;
    const t = TECH_BY_ID[id];
    if (!t || !isApexUnlocked()) return false;
    const S = _api.S;
    const ap = ensureSaveApex(S);
    const lv = ap[id] | 0;
    if (lv >= t.maxLv) return false;
    const gate = t.gates[lv], cost = t.costs[lv];
    if (getProg() < gate || (S.rp | 0) < cost) {
      if (_api.sfx) _api.sfx('deny');
      return false;
    }

    S.rp = max(0, (S.rp | 0) - cost);
    ap[id] = lv + 1;
    if (typeof _api.save === 'function') _api.save();
    if (_api.sfx) _api.sfx('buy');
    if (_api.hapt) _api.hapt('success');
    if (_api.tone) {
      _api.tone(880, 0.09, 'triangle', 120, 0.04);
      setTimeout(() => { if (_api && _api.tone) _api.tone(1320, 0.14, 'sine', 80, 0.04); }, 95);
    }
    if (typeof _api.renderHome === 'function') {
      _api.renderHome();
    } else {
      renderApexIntoRd();
    }
    const card = typeof document !== 'undefined' && document.querySelector(`[data-apex-card="${id}"]`);
    if (card) {
      card.classList.remove('flash');
      void card.offsetWidth;
      card.classList.add('flash');
    }
    return true;
  }

  function bindRdEvents() {
    if (_rdClickBound || typeof document === 'undefined') return;
    const rd = document.getElementById('rd');
    if (!rd) return;
    _rdClickBound = true;
    rd.addEventListener('click', (e) => {
      const tabBtn = e.target && e.target.closest ? e.target.closest('[data-apex-tab]') : null;
      if (tabBtn && !tabBtn.disabled) {
        const next = tabBtn.getAttribute('data-apex-tab') === 'apex' ? 'apex' : 'std';
        if (_activeTab !== next) {
          _activeTab = next;
          if (_api && _api.sfx) _api.sfx('buy');
          renderApexIntoRd();
        }
        return;
      }
      const buyBtn = e.target && e.target.closest ? e.target.closest('[data-apex-buy]') : null;
      if (buyBtn && !buyBtn.disabled) {
        buyApexTech(buyBtn.getAttribute('data-apex-buy'));
      }
    });
  }

  // ==================== PUBLIC API & QA HOOKS ====================
  const expansion = {
    version: '2.0.0',
    BRANCHES,
    TECHS,

    getLevels() {
      const S = _api && _api.S;
      return S ? Object.assign({}, ensureSaveApex(S)) : {};
    },

    getMaskDurationMult,
    isCbrnSealed,
    isUnlocked: isApexUnlocked,

    setTab(tab) {
      const next = tab === 'apex' ? 'apex' : 'std';
      if (next === 'apex' && !isApexUnlocked()) return false;
      _activeTab = next;
      renderApexIntoRd();
      return true;
    },

    setLevel(id, lv) {
      if (!_api || !_api.S || !TECH_BY_ID[id]) return false;
      const ap = ensureSaveApex(_api.S);
      ap[id] = clamp(Math.floor(Number(lv) || 0), 0, TECH_BY_ID[id].maxLv);
      if (typeof _api.save === 'function') _api.save();
      if (_api.running && _api.G) spawnApexUnits({ instantDrop: false });
      renderApexIntoRd();
      return true;
    },

    /**
     * QA/Test Hook: Unlocks all 6 Apex techs to max level.
     * If currently in battle, immediately spawns all Apex units onto the battlefield!
     */
    unlockAll(opts) {
      if (!_api || !_api.S) return null;
      const ap = ensureSaveApex(_api.S);
      for (let i = 0; i < TECHS.length; i++) {
        ap[TECHS[i].id] = TECHS[i].maxLv;
      }
      if (typeof _api.save === 'function') _api.save();
      if (_api.running && _api.G) {
        spawnApexUnits({ instantDrop: !!(opts && opts.instantDrop), forceDrop: !(opts && opts.instantDrop) });
      }
      renderApexIntoRd();
      return this.stats();
    },

    resetApex() {
      if (!_api || !_api.S) return null;
      const ap = ensureSaveApex(_api.S);
      for (let i = 0; i < TECHS.length; i++) ap[TECHS[i].id] = 0;
      if (typeof _api.save === 'function') _api.save();
      clearRunState();
      if (!isApexUnlocked()) _activeTab = 'std';
      renderApexIntoRd();
      return this.stats();
    },

    triggerMechDrop() {
      if (!_run.mech) return false;
      _run.mech.dropT = 1.6;
      _run.mech.dropImpacted = false;
      return true;
    },

    stats() {
      const S = _api && _api.S;
      const ap = S ? ensureSaveApex(S) : {};
      let gasImmuneCount = _run.robos.length + (_run.mech ? 1 : 0) + _run.mlrs.length + _run.vtols.length + (_run.spire ? 1 : 0);
      if (_api && _api.G && Array.isArray(_api.G.units)) {
        for (let i = 0; i < _api.G.units.length; i++) {
          if (_api.G.units[i] && _api.G.units[i].gasImmune) gasImmuneCount++;
        }
      }
      return {
        version: this.version,
        unlocked: isApexUnlocked(),
        visible: isApexVisible(),
        tab: _activeTab,
        prog: getProg(),
        rp: (S && (S.rp | 0)) || 0,
        affordable: affordableApexCount(),
        levels: Object.assign({}, ap),
        activeLevels: _run.lv ? Object.assign({}, _run.lv) : null,
        roboCount: _run.robos.length,
        mech: _run.mech ? {
          lv: _run.mech.lv,
          x: Math.round(_run.mech.x * 10) / 10,
          y: Math.round(_run.mech.y * 10) / 10,
          dropT: Math.round(_run.mech.dropT * 100) / 100,
          shieldR: _run.mech.shieldR,
          gasImmune: !!_run.mech.gasImmune
        } : null,
        mlrsCount: _run.mlrs.length,
        vtolCount: _run.vtols.length,
        spire: _run.spire ? {
          lv: _run.spire.lv,
          x: Math.round(_run.spire.x * 10) / 10,
          y: Math.round(_run.spire.y * 10) / 10,
          charge: Math.round(_run.spire.charge * 100) / 100,
          activeBeams: _run.spire.beams.length
        } : null,
        cbrnLv: activeLv('cbrn_seal'),
        maskDurationMult: getMaskDurationMult(),
        gasImmuneCount,
        projectiles: {
          bolts: _run.fx.bolts.length,
          rockets: _run.fx.rockets.length,
          rings: _run.fx.rings.length
        },
        intercepts: _run.stats.intercepts,
        bakes: visuals.bakeCount(),
        heavyLoad: _heavyLoad,
        damageBySource: Object.assign({}, _run.stats.dmg),
        killsBySource: Object.assign({}, _run.stats.kills)
      };
    },

    // Expose live entities (read-only QA inspection)
    entities() {
      return {
        robos: _run.robos,
        mech: _run.mech,
        mlrs: _run.mlrs,
        vtols: _run.vtols,
        spire: _run.spire,
        fx: _run.fx
      };
    }
  };

  V2.expansion = expansion;

  // ==================== HOOK REGISTRATION ====================
  V2.on('boot', (api) => {
    if (_booted) return;
    _booted = true;
    _api = api;
    ensureSaveApex(api.S);
    registerStatSources();
    wrapAnimGasMask();
    injectApexCss();
    bindRdEvents();
    renderApexIntoRd();
  }, 15);

  V2.on('save', (S) => {
    ensureSaveApex(S);
  }, -10);

  V2.on('renderResearch', () => {
    if (!_api) _api = V2.api;
    injectApexCss();
    bindRdEvents();
    renderApexIntoRd();
  }, 10);

  V2.on('renderHome', () => {
    if (!_api) _api = V2.api;
    if (_api && _api.S) ensureSaveApex(_api.S);
  }, 10);

  V2.on('startRun', () => {
    if (!_api) _api = V2.api;
    clearRunState();
    spawnApexUnits({ instantDrop: false, forceDrop: true });
  }, 20);

  V2.on('buildUnits', () => {
    applyCbrnSeals();
  }, 20);

  V2.on('buildAir', () => {
    applyCbrnSeals();
  }, 20);

  V2.on('endRun', () => {
    clearRunState();
  }, 20);

  V2.on('updateUnits', (dt, ph) => {
    onUpdateUnits(dt, ph);
  }, 20);

  V2.on('drawUnitsPost', (ctx) => {
    onDrawUnitsPost(ctx);
  }, 40);

  V2.on('drawPlanesPost', (planes, ctx) => {
    onDrawPlanesPost(planes, ctx);
  }, 40);
})(typeof window !== 'undefined' ? window : globalThis);
