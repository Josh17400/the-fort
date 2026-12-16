/* The Fort v2.0 — Wave 2 Hazards Module: Chemical Warfare (Gas Attacks) & Real Thunderstorms
 * Exclusive file: js/v2_hazards.js
 *
 * Systems:
 *  1. Chemical Warfare (EVENTS.gas + Wave 14+ mortar/MLRS gas canisters):
 *     - Authoritative drifting/expanding/dissipating toxic cloud zones (FORT_V2.weather.gasZones)
 *     - Strict 2.0s Gas-Mask Interruption State Machine (never particle-driven, paused cooldowns
 *       with zero catch-up burst, overlap-safe, 4s post-clearance retention, crew-swap immune)
 *     - Overhead Gas-Mask Progress Ring + Respirator Icon on masking soldiers/trucks/emplacements
 *     - Tactical Counterplay: Tanks, APCs, Aircraft, CIWS/Silo, gasImmune units (Apex Robo-Soldiers,
 *       Vanguard Combat Mech, CBRN Overpressure) + Field Commendation Directive `cbrn` (CBRN Quick-Seal)
 *  2. Real Thunderstorms (EVENTS.thunder + Dynamic Weather Director):
 *     - Full lifecycle: clear -> gathering -> rising -> peak -> trailing -> recovery
 *     - Drives FORT_V2.weather ({ rain, wind:{x,y,str}, wetness, lightning, thunderActive, gasZones })
 *       for ChaosGL2 wet metallic specular reflections & sky illumination
 *     - Scalable Low/Medium/High visuals: multi-depth wind-angled rain streaks, expanding ground
 *       splash ripples, cloud-bank vignette, stepped leaders and forked return strokes
 *     - Pooled electric sparks, grounded discharge arcs, target links and cooling glass
 *     - Strict Reduced-Motion / Reduced-Flash safety (body.rm / S.set.reduceMotion / S.set.reducedFlash)
 *     - Telegraphed 0.9s ground-static strikes damaging enemies + EMP-stunning drones/robotic walkers
 *  3. Procedural WebAudio DSP (own PRNG, zero Math.random() pollution):
 *     - Rain ambience bed + gusting wind howl + delayed booming thunder claps
 *     - Gas canister hiss + chemical klaxon warning sting + lightning static crackle
 *  4. Deterministic QA Hooks:
 *     - FORT_V2.hazards.triggerGas(x, y, opts)
 *     - FORT_V2.hazards.triggerStorm(phase)
 *     - FORT_V2.hazards.triggerLightning(x, y, opts)
 *     - FORT_V2.hazards.clearHazards(), FORT_V2.hazards.stats()
 */
(function (global) {
  'use strict';

  const V2 = global.FORT_V2;
  if (!V2) return;

  const TAU = Math.PI * 2;
  const PI = Math.PI;
  const MASK_BASE_DUR = 2.0;
  const MASK_RETAIN_DUR = 4.0;
  const TELEGRAPH_DUR = 0.9;
  const STRIKE_DMG_R = 54;
  const STRIKE_EMP_R = 96;
  const STRIKE_EMP_DUR = 2.4;

  // ==================== ISOLATED DETERMINISTIC PRNGS ====================
  // Visual/hazard/audio PRNGs are completely decoupled from Math.random() so
  // seeded Desert parity runs stay untouched when no hazard is active.
  let _hSeed = 0x51a7c3d9;
  function hR() {
    _hSeed = (_hSeed + 0x6D2B79F5) | 0;
    let t = Math.imul(_hSeed ^ (_hSeed >>> 15), 1 | _hSeed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  let _aSeed = 0x91e10da5;
  function aR() {
    _aSeed = (_aSeed + 0x6D2B79F5) | 0;
    let t = Math.imul(_aSeed ^ (_aSeed >>> 15), 1 | _aSeed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function hash2(a, b) {
    let h = Math.imul((a | 0) ^ 0x27d4eb2d, 0x165667b1) ^ Math.imul((b | 0) ^ 0x85ebca6b, 0xc2b2ae35);
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    return ((h ^ (h >>> 12)) >>> 0) / 4294967296;
  }

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function positive(v) { return Number.isFinite(v) && v > 0; }
  function hasViewport(v) { return v && positive(v.VW) && positive(v.VH) && positive(v.sc); }

  // ==================== MODULE STATE ====================
  let _api = null;
  let _registered = false;
  let _nextZoneId = 1;
  let _nextBoltId = 1;
  let _lastIntelTitle = '';

  // Ensure FORT_V2.weather has the full Wave 2 contract while preserving gasZones ref
  const _windObj = {
    x: 0.32,
    y: 0.14,
    str: 0,
    valueOf() { return this.str; }
  };

  if (!V2.weather || typeof V2.weather !== 'object') {
    V2.weather = { rain: 0, wind: _windObj, wetness: 0, lightning: 0, thunderActive: false, gasZones: [] };
  }
  if (!Array.isArray(V2.weather.gasZones)) V2.weather.gasZones = [];
  V2.weather.wind = _windObj;
  V2.weather.thunderActive = false;
  V2.weather.stormPhase = 'clear';
  V2.weather.gasActive = false;
  V2.weather.maskingCount = 0;

  const _gasZones = V2.weather.gasZones;
  const _gasShells = [];     // incoming custom gas canisters (EVENTS.gas barrages)
  const _trackedGasEshots = []; // Wave 14+ tagged mortar/MLRS shells watched for impact (APS-safe!)
  const _telegraphs = [];    // 0.9s ground charge + stepped leaders
  const _bolts = [];         // active branching lightning bolts
  const _scorchGlows = [];   // cooling glass and fracture veins

  // Active sparks occupy a dense prefix. Bursts share the same bounded pool.
  const _strikeSparks = new Array(96);
  for (let i = 0; i < _strikeSparks.length; i++) {
    _strikeSparks[i] = { x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 0, color: 0 };
  }
  let _sparkCount = 0;
  const _sparkColors = ['#f5fbff', '#76e4ff', '#ffb354'];

  const _rumbleSound = { lp: 340, rate: 0.85, bus: 'big', send: 0.7 };
  const _sheetSound = { lp: 420, rate: 0.9, delay: 0.28, bus: 'big', send: 0.72 };
  const _trailingSound = { lp: 300, rate: 0.82, bus: 'big', send: 0.78 };

  // Preallocated splash ripple pool (zero GC during heavy storms)
  const MAX_SPLASHES = 64;
  const _splashes = [];
  for (let i = 0; i < MAX_SPLASHES; i++) {
    _splashes.push({ active: false, x: 0, y: 0, t: 0, dur: 0.4, maxR: 7 });
  }
  let _splashCursor = 0;
  let _splashAcc = 0;

  // Gas event director state
  const _gasDir = {
    barrageT: 0,
    lastMortarGasAt: -99,
    klaxonAt: -99,
    zoneCountWave: 0
  };

  // Storm lifecycle director state
  const _storm = {
    phase: 'clear',      // 'clear' | 'gathering' | 'rising' | 'peak' | 'trailing' | 'recovery'
    phaseT: 0,
    phaseDur: 0,
    eventDriven: false,
    nextAutoT: 75,
    windAng: 0.42,
    gustPhase: 0,
    rain: 0,
    wetness: 0,
    lightning: 0,
    cloudDark: 0,
    strikeT: 3.5,
    sheetT: 4.5,
    rumbleT: 6.0,
    lastBoltX: 0,
    lastBoltY: 0
  };

  // Telemetry snapshot counters
  const _counts = {
    masking: 0,
    masked: 0,
    immuneExposed: 0
  };

  // Commander Power (Rally / Fortify) x Gas Attack instant-seal tracker
  const _cmSeal = {
    rallySeen: 0,
    fortSeen: 0,
    rallyFed: false,
    fortFed: false,
    sealCount: 0
  };

  // ==================== REDUCED MOTION / REDUCED FLASH ====================
  function isReducedFlash() {
    const S = _api && _api.S;
    if (S && S.set && (S.set.reduceMotion || S.set.reducedFlash)) return true;
    if (typeof document !== 'undefined' && document.body && document.body.classList) {
      if (document.body.classList.contains('rm') || document.body.classList.contains('rf')) return true;
    }
    return false;
  }

  function isReducedMotion() {
    const S = _api && _api.S;
    if (S && S.set && S.set.reduceMotion) return true;
    if (typeof document !== 'undefined' && document.body && document.body.classList) {
      if (document.body.classList.contains('rm')) return true;
    }
    return false;
  }

  // ==================== PROCEDURAL WEBAUDIO DSP ====================
  // Dedicated sound bank using our own PRNG (aR) and routing cleanly through AU.
  const HazardAudio = {
    ready: false,
    bufs: Object.create(null),
    rainSrc: null,
    rainGain: null,
    rainFilter: null,
    windSrc: null,
    windGain: null,
    windFilter: null,
    bedRunning: false,
    lastPlay: Object.create(null),

    _ctx() {
      const AU = _api && _api.AU;
      const S = _api && _api.S;
      if (!AU || !AU.ctx || !S || !S.set || !S.set.vol) return null;
      if (AU.ctx.state !== 'running' && !AU.off) return null;
      return AU.ctx;
    },

    _biquadInPlace(arr, sr, type, f0, f1, q) {
      const n = arr.length;
      const fn = typeof f0 === 'function';
      const lr = fn ? 0 : Math.log(Math.max(20, f1) / Math.max(20, f0));
      const ny = sr * 0.45;
      let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
      let b0 = 0, b1 = 0, b2 = 0, a1 = 0, a2 = 0;
      for (let i = 0; i < n; i++) {
        if ((i & 31) === 0) {
          const f = clamp(fn ? f0(i / sr) : f0 * Math.exp(lr * (i / n)), 22, ny);
          const w = TAU * f / sr;
          const cs = Math.cos(w);
          const al = Math.sin(w) / (2 * q);
          const a0 = 1 + al;
          if (type === 'lp') {
            b0 = b2 = (1 - cs) * 0.5 / a0;
            b1 = (1 - cs) / a0;
          } else if (type === 'hp') {
            b0 = b2 = (1 + cs) * 0.5 / a0;
            b1 = -(1 + cs) / a0;
          } else {
            b0 = al / a0;
            b1 = 0;
            b2 = -al / a0;
          }
          a1 = -2 * cs / a0;
          a2 = (1 - al) / a0;
        }
        const v = arr[i];
        const y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
        x2 = x1; x1 = v; y2 = y1; y1 = y;
        arr[i] = y;
      }
      return arr;
    },

    _norm(arr, peak) {
      let mx = 0;
      for (let i = 0; i < arr.length; i++) {
        const a = Math.abs(arr[i]);
        if (a > mx) mx = a;
      }
      const s = (peak || 0.9) / (mx || 1);
      for (let i = 0; i < arr.length; i++) arr[i] *= s;
      return arr;
    },

    _toBuffer(ctx, data, sr) {
      const b = ctx.createBuffer(1, data.length, sr);
      b.getChannelData(0).set(data);
      return b;
    },

    _bakeThunder(ctx, variant) {
      const sr = 24000;
      const dur = 3.4 + variant * 0.35;
      const n = Math.ceil(dur * sr);
      const out = new Float32Array(n);
      const crack = new Float32Array(n);
      const body = new Float32Array(n);
      const sub = new Float32Array(n);

      let br = 0;
      let rollVal = 1, rollTgt = 1;
      const rollStep = Math.max(1, Math.round(sr / 5.5));
      let ph = 0;

      for (let i = 0; i < n; i++) {
        const t = i / sr;
        const w = aR() * 2 - 1;
        br = (br + 0.025 * w) / 1.025;

        // Sharp initial electric crack + secondary re-strike snap
        const envCrack = Math.exp(-t / 0.045) + 0.45 * Math.exp(-Math.max(0, t - 0.09) / 0.05) * (t > 0.085 ? 1 : 0);
        crack[i] = w * envCrack;

        // Rolling turbulent thunder body
        if (i % rollStep === 0) rollTgt = 0.38 + 0.62 * aR();
        rollVal += (rollTgt - rollVal) * 0.0028;
        const envBody = Math.min(1, t / 0.04) * Math.exp(-Math.max(0, t - 0.14) / (0.85 + variant * 0.15));
        body[i] = (w * 0.35 + br * 2.6) * envBody * rollVal;

        // Deep resonant sub-boom sweep (88Hz -> 30Hz)
        const fSub = 30 + 58 * Math.exp(-t / 0.35);
        ph += TAU * fSub / sr;
        const envSub = Math.min(1, t / 0.015) * Math.exp(-t / 0.52);
        sub[i] = Math.sin(ph) * envSub;
      }

      this._biquadInPlace(crack, sr, 'bp', 1800 + variant * 250, 620, 0.9);
      this._biquadInPlace(body, sr, 'lp', t => 420 * Math.exp(-t / 0.9) + 95, 0, 0.75);

      for (let i = 0; i < n; i++) {
        let s = crack[i] * 0.95 + body[i] * 1.15 + sub[i] * 0.78;
        s = Math.tanh(s * 1.85);
        out[i] = s;
      }
      // Fade tail cleanly
      const fade = Math.round(0.18 * sr);
      for (let i = 0; i < fade; i++) out[n - 1 - i] *= i / fade;
      this._norm(out, 0.92);
      return this._toBuffer(ctx, out, sr);
    },

    _bakeGasHiss(ctx, variant) {
      const sr = 24000;
      const dur = 2.4;
      const n = Math.ceil(dur * sr);
      const pop = new Float32Array(n);
      const hiss = new Float32Array(n);
      const mid = new Float32Array(n);
      let ph = 0;

      for (let i = 0; i < n; i++) {
        const t = i / sr;
        const w = aR() * 2 - 1;
        // Canister rupture thump + metallic pop
        const f = 180 * Math.exp(-t / 0.04) + 55;
        ph += TAU * f / sr;
        pop[i] = Math.sin(ph) * Math.exp(-t / 0.045) + w * Math.exp(-t / 0.012) * 0.7;

        // Pressurized turbulent gas escape hiss
        const envHiss = Math.min(1, t / 0.08) * Math.exp(-Math.max(0, t - 0.35) / 0.72);
        const flutter = 0.84 + 0.16 * Math.sin(TAU * (4.2 + variant * 1.3) * t);
        hiss[i] = w * envHiss * flutter;
        mid[i] = w * envHiss;
      }

      this._biquadInPlace(hiss, sr, 'bp', t => 3200 * Math.exp(-t / 1.5) + 1250, 0, 1.3);
      this._biquadInPlace(mid, sr, 'bp', t => 920 * Math.exp(-t / 1.2) + 420, 0, 1.1);

      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        out[i] = Math.tanh((pop[i] * 0.85 + hiss[i] * 1.25 + mid[i] * 0.65) * 1.4);
      }
      const fade = Math.round(0.12 * sr);
      for (let i = 0; i < fade; i++) out[n - 1 - i] *= i / fade;
      this._norm(out, 0.88);
      return this._toBuffer(ctx, out, sr);
    },

    _bakeGasKlaxon(ctx) {
      const sr = 24000;
      const dur = 1.75;
      const n = Math.ceil(dur * sr);
      const out = new Float32Array(n);
      let p1 = 0, p2 = 0, p3 = 0;

      for (let i = 0; i < n; i++) {
        const t = i / sr;
        // 3 urgent CBRN klaxon pulses (0..0.42, 0.56..0.98, 1.12..1.58)
        const c = t % 0.56;
        const on = t < 1.62 && c < 0.42;
        const env = on
          ? Math.min(1, c / 0.018) * Math.min(1, (0.42 - c) / 0.03)
          : 0;
        const sweep = c < 0.21 ? 1.0 : 0.84;
        const f1 = 440 * sweep;
        const f2 = 447 * sweep;
        const f3 = 220 * sweep;
        p1 += f1 / sr; p2 += f2 / sr; p3 += f3 / sr;
        const s1 = 2 * (p1 % 1) - 1;
        const s2 = 2 * (p2 % 1) - 1;
        const s3 = Math.sin(TAU * p3);
        out[i] = env * (s1 * 0.48 + s2 * 0.42 + s3 * 0.35);
      }

      this._biquadInPlace(out, sr, 'bp', 980, 820, 1.2);
      for (let i = 0; i < n; i++) out[i] = Math.tanh(out[i] * 1.8);
      this._norm(out, 0.86);
      return this._toBuffer(ctx, out, sr);
    },

    _bakeStaticCharge(ctx) {
      const sr = 24000;
      const dur = 0.65;
      const n = Math.ceil(dur * sr);
      const out = new Float32Array(n);
      let ph = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        const ramp = Math.pow(t / dur, 1.4);
        const f = 140 + 480 * ramp;
        ph += TAU * f / sr;
        const crackle = aR() < 0.025 + 0.08 * ramp ? (aR() * 2 - 1) * 1.4 : 0;
        out[i] = (Math.sin(ph) * 0.28 + crackle) * ramp * Math.min(1, (dur - t) / 0.04);
      }
      this._biquadInPlace(out, sr, 'hp', 220, 480, 0.8);
      this._norm(out, 0.78);
      return this._toBuffer(ctx, out, sr);
    },

    _bakeNoiseLoop(ctx) {
      const sr = 24000;
      const dur = 3.0;
      const xs = 0.15;
      const total = Math.ceil((dur + xs) * sr);
      const raw = new Float32Array(total);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < total; i++) {
        const w = aR() * 2 - 1;
        b0 = 0.997 * b0 + w * 0.099;
        b1 = 0.963 * b1 + w * 0.296;
        b2 = 0.57 * b2 + w * 1.052;
        raw[i] = (b0 + b1 + b2 + w * 0.32) * 0.24;
      }
      const len = Math.ceil(dur * sr);
      const fade = total - len;
      const loop = raw.slice(0, len);
      for (let i = 0; i < fade; i++) {
        const k = i / fade;
        loop[i] = raw[i] * k + raw[len + i] * (1 - k);
      }
      this._norm(loop, 0.85);
      return this._toBuffer(ctx, loop, sr);
    },

    ensure() {
      const ctx = this._ctx();
      if (!ctx) return false;
      if (this.ready && this._bakedCtx === ctx) return true;
      try {
        this.bufs.thunder = [
          this._bakeThunder(ctx, 0),
          this._bakeThunder(ctx, 1),
          this._bakeThunder(ctx, 2)
        ];
        this.bufs.gas_hiss = [
          this._bakeGasHiss(ctx, 0),
          this._bakeGasHiss(ctx, 1)
        ];
        this.bufs.gas_klaxon = [this._bakeGasKlaxon(ctx)];
        this.bufs.static_charge = [this._bakeStaticCharge(ctx)];
        this.bufs.noise_loop = this._bakeNoiseLoop(ctx);
        this._bakedCtx = ctx;
        this.ready = true;
        return true;
      } catch (_) {
        return false;
      }
    },

    play(name, gain, wx, wy, opts) {
      if (!this.ensure()) return;
      const ctx = this._ctx();
      const AU = _api && _api.AU;
      if (!ctx || !AU) return;
      const o = opts || {};
      const now = ctx.currentTime;
      if (o.gap && now - (this.lastPlay[name] || -9) < o.gap) return;
      this.lastPlay[name] = now;

      const list = this.bufs[name];
      if (!list || !list.length) return;
      const buf = list[(aR() * list.length) | 0];

      let g = gain || 0.3;
      let pan = 0;
      let send = o.send != null ? o.send : 0.28;
      if (wx != null && wy != null && _api.running) {
        const R = Math.max(420, _api.vision ? _api.vision() : 460);
        const u = clamp(Math.hypot(wx, wy) / R, 0, 1);
        g *= 1 - 0.55 * u;
        pan = clamp(wx / R, -0.8, 0.8);
        send = Math.min(0.85, send * (1 + u));
      }

      try {
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.value = (o.rate || 1) * (0.94 + aR() * 0.12);

        const out = ctx.createGain();
        out.gain.value = g;
        const nodes = [out];
        let head = src;

        if (o.lp) {
          const flt = ctx.createBiquadFilter();
          flt.type = 'lowpass';
          flt.frequency.value = o.lp;
          flt.Q.value = 0.6;
          head.connect(flt);
          head = flt;
          nodes.push(flt);
        }

        head.connect(out);
        let tail = out;
        if (pan && ctx.createStereoPanner) {
          const pn = ctx.createStereoPanner();
          pn.pan.value = pan;
          out.connect(pn);
          tail = pn;
          nodes.push(pn);
        }

        const bus = o.bus === 'big' ? (AU.big || AU.mix)
          : o.bus === 'ui' ? (AU.ui || AU.mix)
            : (AU.sfx || AU.mix);
        if (bus) tail.connect(bus);

        if (send > 0.02 && AU.rev) {
          const sg = ctx.createGain();
          sg.gain.value = send;
          out.connect(sg).connect(AU.rev);
          nodes.push(sg);
        }

        src.onended = () => {
          for (let i = 0; i < nodes.length; i++) {
            try { nodes[i].disconnect(); } catch (_) {}
          }
        };
        src.start(now + 0.006 + (o.delay || 0));
      } catch (_) {}
    },

    updateAmbience(rain, windStr, active) {
      const AU = _api && _api.AU;
      const S = _api && _api.S;
      const wantOn = active && _api && _api.running && !_api.paused && S && S.set && S.set.vol > 0 && (rain > 0.02 || windStr > 0.05);

      if (!wantOn) {
        if (this.bedRunning && AU && AU.ctx) {
          const t = AU.ctx.currentTime;
          try {
            if (this.rainGain) this.rainGain.gain.setTargetAtTime(0, t, 0.12);
            if (this.windGain) this.windGain.gain.setTargetAtTime(0, t, 0.15);
          } catch (_) {}
        }
        return;
      }

      if (!this.ensure()) return;
      const ctx = this._ctx();
      if (!ctx || !AU) return;

      if (!this.bedRunning || this._bedCtx !== ctx) {
        this.stopAmbience();
        try {
          const dest = AU.duck || AU.mix;
          if (!dest) return;

          // Rain sheet layer (high-mid filtered continuous noise)
          const rSrc = ctx.createBufferSource();
          rSrc.buffer = this.bufs.noise_loop;
          rSrc.loop = true;
          const rFlt = ctx.createBiquadFilter();
          rFlt.type = 'bandpass';
          rFlt.frequency.value = 2350;
          rFlt.Q.value = 0.55;
          const rGain = ctx.createGain();
          rGain.gain.value = 0;
          rSrc.connect(rFlt).connect(rGain).connect(dest);
          rSrc.start(0);

          // Wind gust layer (resonant low-mid howling noise)
          const wSrc = ctx.createBufferSource();
          wSrc.buffer = this.bufs.noise_loop;
          wSrc.loop = true;
          const wFlt = ctx.createBiquadFilter();
          wFlt.type = 'bandpass';
          wFlt.frequency.value = 260;
          wFlt.Q.value = 1.9;
          const wGain = ctx.createGain();
          wGain.gain.value = 0;
          wSrc.connect(wFlt).connect(wGain).connect(dest);
          wSrc.start(0, 1.1);

          this.rainSrc = rSrc;
          this.rainFilter = rFlt;
          this.rainGain = rGain;
          this.windSrc = wSrc;
          this.windFilter = wFlt;
          this.windGain = wGain;
          this._bedCtx = ctx;
          this.bedRunning = true;
        } catch (_) {
          return;
        }
      }

      try {
        const t = ctx.currentTime;
        const rLevel = clamp(rain, 0, 1) * 0.14;
        const wLevel = clamp(windStr, 0, 1) * 0.12;
        this.rainGain.gain.setTargetAtTime(rLevel, t, 0.18);
        this.rainFilter.frequency.setTargetAtTime(1600 + rain * 1500, t, 0.25);
        this.windGain.gain.setTargetAtTime(wLevel, t, 0.22);
        this.windFilter.frequency.setTargetAtTime(190 + windStr * 310 + Math.sin(_storm.gustPhase * 1.4) * 55, t, 0.25);
      } catch (_) {}
    },

    stopAmbience() {
      const items = [this.rainSrc, this.windSrc];
      for (let i = 0; i < items.length; i++) {
        if (items[i]) {
          try { items[i].stop(); } catch (_) {}
          try { items[i].disconnect(); } catch (_) {}
        }
      }
      const nodes = [this.rainFilter, this.rainGain, this.windFilter, this.windGain];
      for (let i = 0; i < nodes.length; i++) {
        if (nodes[i]) {
          try { nodes[i].disconnect(); } catch (_) {}
        }
      }
      this.rainSrc = this.rainFilter = this.rainGain = null;
      this.windSrc = this.windFilter = this.windGain = null;
      this.bedRunning = false;
    }
  };

  // ==================== OFFSCREEN SPRITE & GRADIENT CACHE (ZERO-ALLOC HOT PATH) ====================
  // Precomputed flat raindrop table (220 drops x 2 layers: [u, v, spdMul]) — zero hash2() calls per frame
  const RAIN_POOL = 220;
  const _rainData = [new Float32Array(RAIN_POOL * 3), new Float32Array(RAIN_POOL * 3)];
  for (let li = 0; li < 2; li++) {
    const arr = _rainData[li];
    for (let i = 0; i < RAIN_POOL; i++) {
      arr[i * 3]     = hash2(i + li * 311, 17);
      arr[i * 3 + 1] = hash2(i + li * 311, 53);
      arr[i * 3 + 2] = 0.8 + 0.4 * hash2(i + li * 311, 89);
    }
  }

  // Reusable scratch buffers & static descriptors (ZERO per-frame object/array allocations!)
  const _dash2 = [0, 0];
  const _emptyDash = [];
  const _drawInfoFallback = { VW: 800, VH: 600, sc: 1, dpr: 1, aaa: false };
  const _candX = new Float32Array(128);
  const _candY = new Float32Array(128);
  const _candW = new Float32Array(128);
  const _ptOut = [0, 0];
  const _rainLayerSpec0 = [{ n: 58, len: 18, spd: 560, w: 1.0, a: 0.34 }];
  const _rainLayerSpec1 = [
    { n: 82, len: 14, spd: 460, w: 0.85, a: 0.26 },
    { n: 48, len: 25, spd: 720, w: 1.35, a: 0.46 }
  ];
  const _rainLayerSpec2 = [
    { n: 115, len: 14, spd: 460, w: 0.85, a: 0.26 },
    { n: 72,  len: 25, spd: 720, w: 1.35, a: 0.46 }
  ];

  // Cached DOM refs for intel preview (zero per-frame getElementById!)
  let _intelEl = null, _intelNameEl = null, _intelCvEl = null, _intelScanAcc = 0;
  // Fast font string cache keyed by quantized px
  let _cachedPxKey = -1;
  let _cachedFont85 = '800 8.5px Oxanium,sans-serif';
  let _cachedFont80 = '800 8.0px Oxanium,sans-serif';
  // Fast O(1) idle skip flag for gas exposure
  let _hadActiveMasks = false;

  function syncCachedFonts(px) {
    const q = Math.round(px * 20);
    if (q === _cachedPxKey) return;
    _cachedPxKey = q;
    const v = q / 20;
    _cachedFont85 = '800 ' + (8.5 * v).toFixed(2) + 'px Oxanium,sans-serif';
    _cachedFont80 = '800 ' + (8.0 * v).toFixed(2) + 'px Oxanium,sans-serif';
  }

  // Dynamic heavy-combat cosmetic FX density scalar (never alters authoritative gameplay!)
  function combatFxScale() {
    const G = _api && _api.G;
    if (!G) return 1;
    const load = (G.enemies ? G.enemies.length : 0) +
      (G.sky ? G.sky.length * 1.2 : 0) +
      (G.parts ? G.parts.length * 0.15 : 0);
    if (load <= 65) return 1;
    if (load >= 150) return 0.45;
    return 1 - ((load - 65) / 85) * 0.55;
  }

  let _gasPuffSprites = null;
  let _glowSprites = null;
  let _stormVigCanvas = null;

  function getGasPuffSprites() {
    if (_gasPuffSprites) return _gasPuffSprites;
    if (typeof document === 'undefined') return [];
    _gasPuffSprites = [];
    const palettes = [
      ['rgba(168,242,88,0.62)', 'rgba(116,204,58,0.34)', 'rgba(58,128,36,0.0)'],
      ['rgba(202,238,76,0.58)', 'rgba(136,214,56,0.32)', 'rgba(62,134,34,0.0)'],
      ['rgba(128,236,102,0.56)', 'rgba(84,186,58,0.30)', 'rgba(42,112,34,0.0)']
    ];
    for (let k = 0; k < 3; k++) {
      const c = document.createElement('canvas');
      c.width = c.height = 128; // High-DPI crisp toxic cloud puff baked once
      const x = c.getContext('2d');
      const p = palettes[k];
      const lobes = [
        [64, 64, 56],
        [45 + k * 3, 56, 37],
        [83 - k * 3, 59, 36],
        [61, 45 + k * 2, 35],
        [69, 80 - k * 2, 33]
      ];
      for (let i = 0; i < lobes.length; i++) {
        const [lx, ly, lr] = lobes[i];
        const g = x.createRadialGradient(lx, ly, lr * 0.08, lx, ly, lr);
        g.addColorStop(0, p[0]);
        g.addColorStop(0.55, p[1]);
        g.addColorStop(1, p[2]);
        x.fillStyle = g;
        x.beginPath();
        x.arc(lx, ly, lr, 0, TAU);
        x.fill();
      }
      _gasPuffSprites.push(c);
    }
    return _gasPuffSprites;
  }

  function _bakeRadialSprite(size, stops) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const x = c.getContext('2d');
    const h = size * 0.5;
    const g = x.createRadialGradient(h, h, size * 0.04, h, h, h);
    for (let i = 0; i < stops.length; i++) g.addColorStop(stops[i][0], stops[i][1]);
    x.fillStyle = g;
    x.fillRect(0, 0, size, size);
    return c;
  }

  function getGlowSprites() {
    if (_glowSprites) return _glowSprites;
    if (typeof document === 'undefined' || !document.createElement) return null;
    _glowSprites = {
      gasBase: _bakeRadialSprite(128, [
        [0, 'rgba(156,236,78,0.40)'],
        [0.68, 'rgba(116,204,54,0.26)'],
        [1, 'rgba(66,144,36,0)']
      ]),
      elecFloor: _bakeRadialSprite(128, [
        [0, 'rgba(180,234,255,0.52)'],
        [0.6, 'rgba(88,174,255,0.26)'],
        [1, 'rgba(40,100,220,0)']
      ]),
      violetGlow: _bakeRadialSprite(128, [
        [0, 'rgba(110,162,255,0.64)'],
        [0.38, 'rgba(84,84,239,0.44)'],
        [0.72, 'rgba(102,58,220,0.24)'],
        [1, 'rgba(67,40,190,0)']
      ]),
      boltBloom: _bakeRadialSprite(128, [
        [0, 'rgba(195,238,255,0.92)'],
        [0.16, 'rgba(114,171,255,0.70)'],
        [0.54, 'rgba(82,102,255,0.32)'],
        [1, 'rgba(76,52,209,0)']
      ]),
      plasmaCore: _bakeRadialSprite(128, [
        [0, '#f8fdff'],
        [0.06, 'rgba(200,251,255,0.98)'],
        [0.18, 'rgba(73,222,255,0.80)'],
        [0.39, 'rgba(58,121,255,0.40)'],
        [0.7, 'rgba(79,59,223,0.18)'],
        [1, 'rgba(52,38,168,0)']
      ]),
      shockHalo: _bakeRadialSprite(128, [
        [0, 'rgba(66,47,190,0)'],
        [0.65, 'rgba(92,65,249,0)'],
        [0.82, 'rgba(109,98,255,0.22)'],
        [0.90, 'rgba(99,216,255,0.48)'],
        [1, 'rgba(70,152,255,0)']
      ]),
      fulgurite: _bakeRadialSprite(96, [
        [0, 'rgba(255,216,134,0.94)'],
        [0.16, 'rgba(255,142,52,0.74)'],
        [0.38, 'rgba(219,81,36,0.35)'],
        [0.54, 'rgba(104,116,211,0.16)'],
        [0.65, 'rgba(55,207,255,0.26)'],
        [1, 'rgba(58,99,207,0)']
      ])
    };
    return _glowSprites;
  }

  // Single 256x256 cached storm vignette + top storm-front shadow (replaces 2 full-screen gradients/frame!)
  function getStormVigCanvas() {
    if (_stormVigCanvas) return _stormVigCanvas;
    if (typeof document === 'undefined') return null;
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const x = c.getContext('2d');
    const vg = x.createRadialGradient(128, 133, 72, 128, 133, 182);
    vg.addColorStop(0, 'rgba(12,20,34,0.08)');
    vg.addColorStop(0.65, 'rgba(10,18,32,0.26)');
    vg.addColorStop(1, 'rgba(6,11,22,0.56)');
    x.fillStyle = vg;
    x.fillRect(0, 0, 256, 256);
    const tg = x.createLinearGradient(0, 0, 0, 62);
    tg.addColorStop(0, 'rgba(8,14,26,0.42)');
    tg.addColorStop(1, 'rgba(8,14,26,0)');
    x.fillStyle = tg;
    x.fillRect(0, 0, 256, 62);
    _stormVigCanvas = c;
    return c;
  }

  // ==================== REGISTRATION (EVENTS, INTEL, PERKS, MAPS) ====================
  function registerContent(api) {
    if (_registered || !api) return;
    _registered = true;

    if (api.EVENTS) {
      if (!api.EVENTS.gas) {
        api.EVENTS.gas = {
          name: 'CHEMICAL ASSAULT',
          tag: 'GAS',
          from: 10,
          bonus: 0.6,
          col: '154,238,92',
          sub: 'Toxic gas clouds rolling in · crews donning masks'
        };
      }
      if (!api.EVENTS.thunder) {
        api.EVENTS.thunder = {
          name: 'THUNDERSTORM',
          tag: 'THUNDER',
          from: 7,
          bonus: 0.5,
          col: '132,190,255',
          sub: 'Heavy squall & lightning strikes · drones & walkers vulnerable to EMP'
        };
      }
    }

    if (api.INTEL) {
      if (!api.INTEL.ev_gas) {
        api.INTEL.ev_gas = [
          'Chemical Assault',
          4,
          'Enemy gas shells blanket the battlefield in drifting toxic clouds. Soldiers, gun trucks and open emplacements halt fire for 2s to fit gas masks. Armored tanks, APCs, aircraft and Apex robotics are immune. Clearing the wave pays +60%.'
        ];
      }
      if (!api.INTEL.ev_thunder) {
        api.INTEL.ev_thunder = [
          'Thunderstorm',
          2,
          'A violent squall rolls over the fort with driving rain and cloud-to-ground lightning. Ground-static rings telegraph incoming bolts that blast hostiles and EMP-stun nearby drones and robotic walkers. Clearing the wave pays +50%.'
        ];
      }
    }

    if (Array.isArray(api.PERKS) && !api.PERKS.some(p => p && p.id === 'cbrn')) {
      api.PERKS.push({
        id: 'cbrn',
        ic: 'armor',
        name: 'CBRN Quick-Seal',
        desc: 'Gas-mask fitting time -40%, and Gun Trucks are sealed against chemical gas.',
        ok: () => !!(api.G && api.G.wave >= 8 && !(api.pk && api.pk('cbrn')))
      });
    }

    // Configure theater-appropriate event weights (no rainstorms on permanent-blizzard Arctic!)
    if (Array.isArray(api.MAPS)) {
      const thWeights = {
        mountain: { thunder: 1.0, gas: 1.1 },
        coastal:  { thunder: 1.4, gas: 1.0 },
        city:     { thunder: 1.1, gas: 1.35 },
        arctic:   { thunder: 0,   gas: 0.85 },
        jungle:   { thunder: 1.5, gas: 1.0 },
        island:   { thunder: 1.4, gas: 1.1 },
        capital:  { thunder: 1.2, gas: 1.4 }
      };
      for (let i = 0; i < api.MAPS.length; i++) {
        const m = api.MAPS[i];
        if (!m || !m.ev) continue; // Keep Desert's ev: null untouched
        const w = thWeights[m.id];
        if (!w) continue;
        if (m.ev.thunder === undefined) m.ev.thunder = w.thunder;
        if (m.ev.gas === undefined) m.ev.gas = w.gas;
      }
    }
  }

  // ==================== GAS SYSTEM: AUTHORITATIVE ZONES & CANISTERS ====================
  function spawnGasZone(x, y, opts) {
    const o = opts || {};
    const targetR = o.radius != null ? o.radius : (60 + hR() * 24);
    const maxLife = o.life != null ? o.life : (12.0 + hR() * 3.5);
    const driftSpd = 6 + _windObj.str * 14;
    const ang = _windObj.str > 0.08 ? _storm.windAng + (hR() - 0.5) * 0.45 : hR() * TAU;

    // Precompute deterministic lobe offsets for lush cloud silhouette
    const lobes = [];
    const lobeCount = 7;
    for (let i = 0; i < lobeCount; i++) {
      const a = (i / lobeCount) * TAU + hR() * 0.5;
      const dist = i === 0 ? 0.08 : (0.32 + hR() * 0.28);
      const scale = i === 0 ? 0.72 : (0.48 + hR() * 0.24);
      lobes.push({
        a,
        dist,
        scale,
        spin: (hR() < 0.5 ? -1 : 1) * (0.18 + hR() * 0.26),
        spr: i % 3,
        ph: hR() * TAU
      });
    }

    const zone = {
      id: _nextZoneId++,
      x: Number.isFinite(x) ? x : 0,
      y: Number.isFinite(y) ? y : 0,
      vx: Math.cos(ang) * driftSpd,
      vy: Math.sin(ang) * driftSpd,
      r: Math.min(20, targetR * 0.32),
      targetR,
      maxR: targetR,
      alpha: 0.35,
      life: maxLife,
      maxLife,
      seed: hR() * 1000,
      lobes,
      active: true
    };

    // Cap simultaneous authoritative zones to keep battlefield readable
    if (_gasZones.length >= 9) {
      _gasZones.shift();
    }
    _gasZones.push(zone);
    V2.weather.gasActive = true;

    // Toxic detonation FX + audio
    if (_api) {
      if (_api.puff) _api.puff(zone.x, zone.y, 6, 12, 1.8, '142,226,86', 24, 0.55);
      if (_api.ring) _api.ring(zone.x, zone.y, targetR * 0.85, 0.55, '164,244,96', 3);
      if (_api.light) _api.light(zone.x, zone.y, targetR * 1.4, '148,240,84', 0.4);
    }
    HazardAudio.play('gas_hiss', 0.52, zone.x, zone.y, { gap: 0.16, send: 0.35 });
    return zone;
  }

  function launchGasCanister(tx, ty, delay, opts) {
    const o = opts || {};
    const V = _api && _api.vision ? _api.vision() : 420;
    const ang = o.fromAng != null ? o.fromAng : hR() * TAU;
    const sx = Math.cos(ang) * (V + 90);
    const sy = Math.sin(ang) * (V + 90);
    const shell = {
      x: sx,
      y: sy,
      tx: Number.isFinite(tx) ? tx : 0,
      ty: Number.isFinite(ty) ? ty : 0,
      t: -(delay || 0),
      dur: o.dur || 1.45,
      h: 92,
      radius: o.radius || (62 + hR() * 20),
      life: o.life || (12.5 + hR() * 3.0),
      done: false,
      launched: false
    };
    _gasShells.push(shell);
    return shell;
  }

  function pickGasTarget() {
    const G = _api && _api.G;
    const ph = _api && _api.fortHalf ? _api.fortHalf() : 48;
    // Target soldiers, open gun trucks, or fort ramparts so the hazard creates real decisions
    const candidates = [];
    if (G && G.sold && G.sold.length) {
      const s = G.sold[(hR() * G.sold.length) | 0];
      if (s && !s.gasImmune) candidates.push([s.x, s.y]);
    }
    if (G && G.units) {
      for (let i = 0; i < G.units.length; i++) {
        const u = G.units[i];
        if (u && (u.k === 'truck' || u.k === 'turret' || u.k === 'sniper') && !isGasImmune(u, 'unit')) {
          candidates.push([u.x, u.y]);
        }
      }
    }
    if (G && G.gun && !isGasImmune(G.gun, 'arty')) {
      candidates.push([G.gun.x, G.gun.y]);
    }
    if (candidates.length && hR() < 0.78) {
      const pick = candidates[(hR() * candidates.length) | 0];
      return [pick[0] + (hR() - 0.5) * 28, pick[1] + (hR() - 0.5) * 28];
    }
    const a = hR() * TAU;
    const r = ph * (0.25 + hR() * 0.95);
    return [Math.cos(a) * r, Math.sin(a) * r];
  }

  function launchGasBarrage(count) {
    const n = count || 3;
    for (let i = 0; i < n; i++) {
      const [tx, ty] = pickGasTarget();
      launchGasCanister(tx, ty, 0.35 + i * 0.55);
    }
    const G = _api && _api.G;
    const now = G ? G.time : 0;
    if (now - _gasDir.klaxonAt > 6) {
      _gasDir.klaxonAt = now;
      HazardAudio.play('gas_klaxon', 0.42, null, null, { bus: 'ui', send: 0.18 });
    }
  }

  // ==================== GAS EXPOSURE & 2.0s MASK STATE MACHINE ====================
  function isPointInGas(x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    for (let i = 0; i < _gasZones.length; i++) {
      const z = _gasZones[i];
      if (!z.active || z.alpha < 0.22) continue;
      const dx = x - z.x;
      const dy = y - z.y;
      if (dx * dx + dy * dy <= z.r * z.r) return true;
    }
    return false;
  }

  function hasCbrnDirective() {
    return !!(_api && _api.pk && _api.pk('cbrn') > 0);
  }

  function hasApexCbrnSeal() {
    const S = _api && _api.S;
    return !!(S && S.apex && (S.apex.cbrn_seal | 0) >= 1);
  }

  function getMaskDuration() {
    let dur = MASK_BASE_DUR;
    const cbrnRanks = _api && _api.pk ? (_api.pk('cbrn') || 0) : 0;
    if (cbrnRanks > 0) {
      dur *= Math.pow(0.6, cbrnRanks); // -40% mask fitting time per rank
    }
    if (V2.expansion && typeof V2.expansion.getMaskDurationMult === 'function') {
      const mult = Number(V2.expansion.getMaskDurationMult());
      if (Number.isFinite(mult) && mult > 0) dur *= mult;
    } else if (hasApexCbrnSeal()) {
      const lv = (_api.S.apex.cbrn_seal | 0);
      dur *= lv >= 2 ? 0.35 : 0.55;
    }
    return clamp(dur, 0.45, MASK_BASE_DUR);
  }

  function isGasImmune(ent, kind) {
    if (!ent) return true;
    if (ent.gasImmune === true) return true;

    if (kind === 'unit') {
      const k = ent.k;
      // Heavy sealed vehicles, aircraft, CIWS are always immune
      if (k !== 'truck' && k !== 'turret' && k !== 'sniper') return true;
      // CBRN Quick-Seal directive seals Gun Trucks; Apex CBRN Overpressure seals trucks + emplacements
      if (k === 'truck' && (hasCbrnDirective() || hasApexCbrnSeal())) return true;
      if ((k === 'turret' || k === 'sniper') && hasApexCbrnSeal()) return true;
      return false;
    }

    if (kind === 'aa') {
      if (ent.k !== 'aagun') return true; // SAMs / Radar are sealed/remote
      if (hasApexCbrnSeal()) return true;
      return false;
    }

    if (kind === 'arty') {
      if (hasApexCbrnSeal()) return true;
      return false;
    }

    if (kind === 'air') {
      // Silo, Missile Launcher, Gunship are sealed/remote
      return true;
    }

    // 'soldier' and 'ambient': vulnerable unless ent.gasImmune === true (e.g. Robo-Soldiers, Vanguard Mech)
    return false;
  }

  function syncMaskAnim(ent, state, prog, dur) {
    if (state === 'masking') {
      ent.maskState = 'masking';
      ent.masked = false;
      ent.maskProgress = prog;
      ent.maskT = prog * dur;
      ent.maskDur = dur;
    } else if (state === 'masked') {
      ent.maskState = 'masked';
      ent.masked = true;
      ent.maskProgress = 1;
      ent.maskT = dur;
      ent.maskDur = dur;
    } else {
      ent.maskState = 'none';
      ent.masked = false;
      ent.maskProgress = 0;
      ent.maskT = 0;
      ent.maskDur = dur;
    }
  }

  function clearEntityMask(ent) {
    if (!ent) return;
    if (ent._gas) {
      ent._gas.state = 'clear';
      ent._gas.t = 0;
      ent._gas.retainT = 0;
    }
    syncMaskAnim(ent, 'clear', 0, MASK_BASE_DUR);
    if (V2.anim && typeof V2.anim.setMaskState === 'function') {
      try { V2.anim.setMaskState(ent, 'off', 0); } catch (_) {}
    }
  }

  function stepEntityGas(ent, kind, dt) {
    if (!ent) return;
    const x = ent.x;
    const y = ent.y;
    const exposed = isPointInGas(x, y);

    if (isGasImmune(ent, kind)) {
      if (exposed) _counts.immuneExposed++;
      if (ent._gas && ent._gas.state !== 'clear') {
        clearEntityMask(ent);
      }
      return;
    }

    let st = ent._gas;
    if (!st) {
      st = ent._gas = { state: 'clear', t: 0, dur: MASK_BASE_DUR, retainT: 0, kind };
    } else {
      st.kind = kind;
    }

    if (st.state === 'clear') {
      if (exposed) {
        const dur = getMaskDuration();
        st.state = 'masking';
        st.t = 0;
        st.dur = dur;
        st.retainT = MASK_RETAIN_DUR;
        // Freeze negative cooldown debt so recovery NEVER fires a catch-up burst
        if (typeof ent.cd === 'number' && ent.cd < 0) ent.cd = 0;
        syncMaskAnim(ent, 'masking', 0, dur);
        if (V2.anim && typeof V2.anim.triggerGasMask === 'function') {
          try { V2.anim.triggerGasMask(ent, dur); } catch (_) {}
        }
        _counts.masking++;
      }
      return;
    }

    if (st.state === 'masking') {
      // Overlapping gas clouds NEVER restart mask fitting; active masking always completes once started
      if (exposed) st.retainT = MASK_RETAIN_DUR;
      st.t += dt;
      if (typeof ent.cd === 'number' && ent.cd < 0) ent.cd = 0;

      if (st.t >= st.dur) {
        st.state = 'masked';
        st.t = st.dur;
        st.retainT = Math.max(st.retainT, MASK_RETAIN_DUR);
        syncMaskAnim(ent, 'masked', 1, st.dur);
        if (V2.anim && typeof V2.anim.setMaskState === 'function') {
          try { V2.anim.setMaskState(ent, 'masked', 1); } catch (_) {}
        }
        _counts.masked++;
      } else {
        const prog = clamp(st.t / Math.max(0.05, st.dur), 0, 1);
        syncMaskAnim(ent, 'masking', prog, st.dur);
        _counts.masking++;
      }
      return;
    }

    if (st.state === 'masked') {
      if (exposed) {
        // Stay sealed & keep firing through overlapping clouds without re-triggering masking
        st.retainT = MASK_RETAIN_DUR;
        syncMaskAnim(ent, 'masked', 1, st.dur);
        _counts.masked++;
      } else {
        st.retainT -= dt;
        if (st.retainT <= 0) {
          clearEntityMask(ent);
        } else {
          syncMaskAnim(ent, 'masked', 1, st.dur);
          _counts.masked++;
        }
      }
    }
  }

  function stepAllGasExposure(dt) {
    const G = _api && _api.G;
    if (!G) return;
    // Fast O(1) idle skip when no gas zones exist and no entity holds an active mask
    if (_gasZones.length === 0 && !_hadActiveMasks) {
      _counts.masking = 0;
      _counts.masked = 0;
      _counts.immuneExposed = 0;
      V2.weather.maskingCount = 0;
      return;
    }
    _counts.masking = 0;
    _counts.masked = 0;
    _counts.immuneExposed = 0;

    // 1. Soldiers (Commander + Squad)
    if (Array.isArray(G.sold)) {
      for (let i = 0; i < G.sold.length; i++) {
        stepEntityGas(G.sold[i], 'soldier', dt);
      }
    }

    // 2. Living Base Ambient Crew (visual loaders/engineers/techs)
    const amb = V2.livingBase && V2.livingBase.ambientCrew;
    if (Array.isArray(amb)) {
      for (let i = 0; i < amb.length; i++) {
        stepEntityGas(amb[i], 'ambient', dt);
      }
    }

    // 3. Units (Gun Trucks, MG Turrets, Sniper Towers; Tanks/APCs/Helis/CIWS immune)
    if (Array.isArray(G.units)) {
      for (let i = 0; i < G.units.length; i++) {
        stepEntityGas(G.units[i], 'unit', dt);
      }
    }

    // 4. Open AA Emplacements (AA Gun; SAMs/Radar immune)
    if (Array.isArray(G.aa)) {
      for (let i = 0; i < G.aa.length; i++) {
        stepEntityGas(G.aa[i], 'aa', dt);
      }
    }

    // 5. Artillery Gun emplacement
    if (G.gun) {
      stepEntityGas(G.gun, 'arty', dt);
      // Freeze negative artillery cooldown while masking
      if (G.gun._gas && G.gun._gas.state === 'masking' && G.artyT < 0) {
        G.artyT = 0;
      }
    }

    // 6. Rally / Fortify x Gas Attack Synergy: immediately snap masking units straight to masked
    applyCommanderGasSeal(G);

    _hadActiveMasks = (_counts.masking > 0 || _counts.masked > 0);
    V2.weather.maskingCount = _counts.masking;
  }

  function snapEntityMaskedByCommand(ent, fxBudget) {
    if (!ent || !ent._gas || ent._gas.state !== 'masking') return false;
    const st = ent._gas;
    st.state = 'masked';
    st.t = st.dur;
    st.retainT = Math.max(st.retainT || 0, MASK_RETAIN_DUR);
    syncMaskAnim(ent, 'masked', 1, st.dur);
    if (V2.anim && typeof V2.anim.setMaskState === 'function') {
      try { V2.anim.setMaskState(ent, 'masked', 1); } catch (_) {}
    }
    if (fxBudget > 0 && _api) {
      if (_api.ring) {
        _api.ring(ent.x, ent.y, 18, 0.42, '120,242,216', 2.4);
        _api.ring(ent.x, ent.y, 13, 0.34, '255,216,104', 1.8);
      }
      if (_api.spark) {
        _api.spark(ent.x, ent.y, 4, 55, ['#ffe38a', '#7ef4dc', '#ffffff'], 0.28, 1.3);
      }
    }
    return true;
  }

  function applyCommanderGasSeal(G) {
    const cmT = G && G.cm && G.cm.t;
    if (!cmT) return 0;
    const now = G.time || 0;
    const rallyEnd = Number(cmT.rally) || 0;
    const fortEnd = Number(cmT.fort) || 0;
    const rallyActive = rallyEnd > now;
    const fortActive = fortEnd > now;

    // Track fresh power casts (rising edge on end-timestamp) so feed fires at most once per cast
    if (rallyActive && rallyEnd > _cmSeal.rallySeen + 0.05) {
      _cmSeal.rallySeen = rallyEnd;
      _cmSeal.rallyFed = false;
    }
    if (fortActive && fortEnd > _cmSeal.fortSeen + 0.05) {
      _cmSeal.fortSeen = fortEnd;
      _cmSeal.fortFed = false;
    }

    if (!rallyActive && !fortActive) return 0;
    if (_counts.masking <= 0) return 0;

    let snapped = 0;
    let fxBudget = 12;

    if (Array.isArray(G.sold)) {
      for (let i = 0; i < G.sold.length; i++) {
        if (snapEntityMaskedByCommand(G.sold[i], fxBudget)) { snapped++; fxBudget--; }
      }
    }
    const amb = V2.livingBase && V2.livingBase.ambientCrew;
    if (Array.isArray(amb)) {
      for (let i = 0; i < amb.length; i++) {
        if (snapEntityMaskedByCommand(amb[i], fxBudget)) { snapped++; fxBudget--; }
      }
    }
    if (Array.isArray(G.units)) {
      for (let i = 0; i < G.units.length; i++) {
        if (snapEntityMaskedByCommand(G.units[i], fxBudget)) { snapped++; fxBudget--; }
      }
    }
    if (Array.isArray(G.aa)) {
      for (let i = 0; i < G.aa.length; i++) {
        if (snapEntityMaskedByCommand(G.aa[i], fxBudget)) { snapped++; fxBudget--; }
      }
    }
    if (G.gun && snapEntityMaskedByCommand(G.gun, fxBudget)) {
      snapped++;
      fxBudget--;
    }

    if (snapped > 0) {
      _counts.masking = Math.max(0, _counts.masking - snapped);
      _counts.masked += snapped;
      _cmSeal.sealCount += snapped;

      const shouldAnnounce = (rallyActive && !_cmSeal.rallyFed) || (fortActive && !_cmSeal.fortFed);
      if (shouldAnnounce) {
        if (rallyActive) _cmSeal.rallyFed = true;
        if (fortActive) _cmSeal.fortFed = true;
        if (_api && _api.feed) {
          _api.feed('MASKS SEALED · BACK IN THE FIGHT!', '128,242,214', 'star');
        }
        if (_api && _api.tone) {
          try { _api.tone(880, 0.09, 'square', 140, 0.045); } catch (_) {}
        }
      }
    }
    return snapped;
  }

  function isUnitSuppressed(ent) {
    if (!ent) return false;
    if (ent.gasImmune === true) return false;
    if (ent._gas && ent._gas.state === 'masking') return true;

    // Crew reassignment protection: if G.gun's assigned artillery crew soldier is masking,
    // artillery cannot bypass suppression by swapping crew!
    const G = _api && _api.G;
    if (G && ent === G.gun && Array.isArray(G.sold)) {
      for (let i = 1; i < G.sold.length; i++) {
        const s = G.sold[i];
        if (s && s.station === 'artillery' && s._gas && s._gas.state === 'masking' && !isGasImmune(ent, 'arty')) {
          return true;
        }
      }
    }
    return false;
  }

  function stepGasZonesAndShells(dt) {
    const G = _api && _api.G;

    // 1. Update authoritative gas zones
    for (let i = _gasZones.length - 1; i >= 0; i--) {
      const z = _gasZones[i];
      z.life -= dt;
      if (z.life <= 0) {
        _gasZones.splice(i, 1);
        continue;
      }
      const age = z.maxLife - z.life;
      // Smooth rapid expansion in first 1.6s, then slow billow
      const growK = clamp(age / 1.6, 0, 1);
      const easeOut = 1 - Math.pow(1 - growK, 3);
      z.r = lerp(Math.min(20, z.targetR * 0.32), z.targetR, easeOut) + Math.min(8, age * 0.5);

      // Drift gently with live wind + initial velocity
      const wx = _windObj.x * _windObj.str * 18;
      const wy = _windObj.y * _windObj.str * 18;
      z.x += (z.vx + wx) * dt;
      z.y += (z.vy + wy) * dt;

      // Fade in (0.45s) -> hold -> dissipate smoothly over last 2.8s
      const fadeIn = clamp(age / 0.45, 0, 1);
      const fadeOut = clamp(z.life / 2.8, 0, 1);
      z.alpha = fadeIn * fadeOut;
      z.active = z.alpha >= 0.22;
    }
    V2.weather.gasActive = _gasZones.length > 0;

    // 2. Step custom gas canister shells (EVENTS.gas barrages)
    for (let i = _gasShells.length - 1; i >= 0; i--) {
      const s = _gasShells[i];
      s.t += dt;
      if (s.t < 0) continue;
      if (!s.launched) {
        s.launched = true;
        if (_api && _api.sfx) _api.sfx('whistle');
      }
      const k = clamp(s.t / s.dur, 0, 1);
      if (k < 1) {
        const px = lerp(s.x, s.tx, k);
        const py = lerp(s.y, s.ty, k) - Math.sin(k * PI) * s.h;
        if (_api && _api.puff && hR() < 0.72) {
          _api.puff(px, py, 1, 3.2, 0.85, '156,232,92', 5, 0.45);
        }
      } else {
        s.done = true;
        spawnGasZone(s.tx, s.ty, { radius: s.radius, life: s.life });
        _gasShells.splice(i, 1);
      }
    }

    // 3. Wave 14+ Enemy Mortar / MLRS occasional gas canisters (tracked until impact in onUpdate so APS intercepts work!)
    if (G && G.wave >= 14 && Array.isArray(G.eshots) && G.eshots.length) {
      for (let i = 0; i < G.eshots.length; i++) {
        const es = G.eshots[i];
        if (!es || (es.k !== 'mortar' && es.k !== 'mlrs')) continue;
        if (!es._v2GasChecked) {
          es._v2GasChecked = 1;
          const isGasWave = G.ev === 'gas';
          const gap = isGasWave ? 3.5 : 7.5;
          const chance = isGasWave
            ? (es.k === 'mortar' ? 0.45 : 0.24)
            : (es.k === 'mortar' ? 0.14 : 0.08);
          if (G.time - _gasDir.lastMortarGasAt >= gap && hR() < chance) {
            es._gasCanister = 1;
            _gasDir.lastMortarGasAt = G.time;
            _trackedGasEshots.push(es);
          }
        }
        if (es._gasCanister && !es._gasDetonated && es.t >= 0 && _api && _api.puff && hR() < 0.65) {
          const k = clamp(es.t / Math.max(0.05, es.dur), 0, 1);
          const px = es.x + (es.tx - es.x) * k;
          const py = es.y + (es.ty - es.y) * k - Math.sin(k * PI) * (es.h || 70);
          _api.puff(px, py, 1, 2.8, 0.75, '162,238,94', 5, 0.45);
        }
      }
    }

    // 4. Ongoing gas barrages during EVENTS.gas wave
    if (G && G.ev === 'gas' && (G.spawnLeft > 0 || (G.enemies && G.enemies.length > 0))) {
      _gasDir.barrageT -= dt;
      if (_gasDir.barrageT <= 0) {
        _gasDir.barrageT = 11.5 + hR() * 3.5;
        launchGasBarrage(G.wave >= 20 ? 3 : 2);
      }
    }
  }

  // ==================== THUNDERSTORM DIRECTOR & LIGHTNING ====================
  function setStormPhase(phase, dur, eventDriven) {
    _storm.phase = phase;
    _storm.phaseT = 0;
    _storm.phaseDur = dur;
    if (eventDriven !== undefined) _storm.eventDriven = !!eventDriven;
    V2.weather.stormPhase = phase;
    V2.weather.thunderActive = phase !== 'clear';
  }

  function startStorm(initialPhase, eventDriven) {
    const ph = initialPhase || 'gathering';
    _storm.windAng = 0.28 + hR() * 0.52;
    if (ph === 'peak') {
      setStormPhase('peak', eventDriven ? 999 : (18 + hR() * 7), !!eventDriven);
      _storm.rain = Math.max(_storm.rain, 0.92);
      _storm.wetness = Math.max(_storm.wetness, 0.85);
      _storm.cloudDark = Math.max(_storm.cloudDark, 0.75);
      _windObj.str = Math.max(_windObj.str, 0.78);
      _storm.strikeT = 1.1;
      _storm.sheetT = 2.0;
    } else if (ph === 'rising') {
      setStormPhase('rising', 6.5, !!eventDriven);
      _storm.rain = Math.max(_storm.rain, 0.3);
    } else if (ph === 'trailing') {
      setStormPhase('trailing', 8.0, false);
    } else {
      setStormPhase('gathering', 5.5, !!eventDriven);
      _storm.strikeT = 4.0;
      _storm.rumbleT = 1.2;
    }
    HazardAudio.play('thunder', 0.34, 240, -180, { lp: 380, rate: 0.82, delay: 0.15, bus: 'big', send: 0.75 });
  }

  function canAutoStorm() {
    const G = _api && _api.G;
    if (!G || G.wave < 3) return false;
    const map = _api.mapCur ? _api.mapCur() : null;
    const id = map ? map.id : 'desert';
    if (id === 'arctic') return false; // Arctic has permanent blizzards
    if (G.ev === 'storm' || G.bzOn || G.fogK > 0.25) return false;
    return G.spawnLeft > 0 || (G.enemies && G.enemies.length > 0);
  }

  function nextAutoStormDelay() {
    const map = _api && _api.mapCur ? _api.mapCur() : null;
    const id = map ? map.id : 'desert';
    if (id === 'desert') return 175 + hR() * 70; // Rare dramatic desert squall
    if (id === 'coastal' || id === 'jungle' || id === 'island') return 68 + hR() * 44;
    return 90 + hR() * 52;
  }

  function pickLightningTarget() {
    const G = _api && _api.G;
    const safeMin = (_api && _api.blockHalf ? _api.blockHalf() : 46) + 40;
    const maxR = Math.max(safeMin + 80, (_api && _api.sight ? _api.sight() : 320) * 0.92);
    const min2 = safeMin * safeMin;
    const max2 = maxR * maxR;

    // Prefer robotic walkers, drones, or visible enemy clusters outside fort core (zero allocations!)
    let count = 0;
    let tot = 0;
    if (G && Array.isArray(G.enemies)) {
      const len = G.enemies.length;
      const step = len > 96 ? 2 : 1; // Cap scan cost during 150+ enemy swarms
      for (let i = 0; i < len && count < 128; i += step) {
        const e = G.enemies[i];
        if (!e || e.dead) continue;
        const d2 = e.x * e.x + e.y * e.y;
        if (d2 >= min2 && d2 <= max2) {
          const w = e.robo ? 3 : 1;
          _candX[count] = e.x;
          _candY[count] = e.y;
          _candW[count] = w;
          tot += w;
          count++;
        }
      }
    }
    if (G && Array.isArray(G.sky)) {
      for (let i = 0; i < G.sky.length && count < 128; i++) {
        const e = G.sky[i];
        if (!e || e.dead || e.type !== 'drone') continue;
        const d2 = e.x * e.x + e.y * e.y;
        if (d2 >= min2 && d2 <= max2) {
          _candX[count] = e.x;
          _candY[count] = e.y;
          _candW[count] = 2.5;
          tot += 2.5;
          count++;
        }
      }
    }
    if (count > 0 && hR() < 0.72) {
      let pick = hR() * tot;
      for (let i = 0; i < count; i++) {
        pick -= _candW[i];
        if (pick <= 0) {
          _ptOut[0] = _candX[i] + (hR() - 0.5) * 26;
          _ptOut[1] = _candY[i] + (hR() - 0.5) * 26;
          return _ptOut;
        }
      }
    }

    const a = hR() * TAU;
    const r = safeMin + hR() * Math.max(40, maxR - safeMin);
    _ptOut[0] = Math.cos(a) * r;
    _ptOut[1] = Math.sin(a) * r;
    return _ptOut;
  }

  // XY pairs, subdivided in place. A signed first displacement gives each fork
  // a long bend under the finer breaks. Only powers of two are used for segments.
  function lightningPath(x0, y0, x1, y1, segments, seed, amplitude, bend = 0) {
    const path = new Float64Array(2 * (segments + 1));
    path[0] = x0;
    path[1] = y0;
    path[segments * 2] = x1;
    path[segments * 2 + 1] = y1;
    for (let step = segments; step >= 2; step >>= 1) {
      for (let mid = step; mid < segments * 2; mid += step * 2) {
        const a = mid - step, b = mid + step;
        const dx = path[b] - path[a], dy = path[b + 1] - path[a + 1];
        const len = Math.hypot(dx, dy) || 1;
        const off = (hash2(seed, mid) * 2 - 1) * amplitude + bend;
        path[mid] = path[a] + dx * 0.5 - dy / len * off;
        path[mid + 1] = path[a + 1] + dy * 0.5 + dx / len * off;
      }
      bend = 0;
      amplitude *= 0.61;
    }
    return path;
  }

  function buildBoltGeometry(tx, ty, seed) {
    const viewH = hasViewport(_api) ? _api.VH / _api.sc : 560;
    const camY = _api && _api.G && _api.G.camY;
    const deckY = (Number.isFinite(camY) ? camY : 0) - viewH * 0.49;
    const span = Math.max(165, ty - deckY);
    const startX = tx - _windObj.x * Math.min(95, span * 0.18) + (hash2(seed, 1) - 0.5) * 96;
    const main = lightningPath(startX, ty - span, tx, ty, 32, seed, Math.min(66, span * 0.16));

    // Even junction indices stay pinned when the leader's finer steps quiver.
    const branches = [], roots = [], twigs = [];
    const count = 4 + (hash2(seed, 99) < 0.5 ? 1 : 0);
    const firstSide = hash2(seed, 97) < 0.5 ? 1 : -1;
    for (let i = 0; i < count; i++) {
      const s = seed + 251 * (i + 1);
      const root = 4 + 2 * Math.round(i * 9 / (count - 1)) + (hash2(s, 1) < 0.4 ? 2 : 0);
      const x = main[2 * root], y = main[2 * root + 1];
      const side = i % 2 ? -firstSide : firstSide;
      const angle = (20 + 35 * hash2(s, 2)) * PI / 180;
      const len = Math.min(73 + hash2(s, 3) * 92, Math.max(34, (ty - y) * 0.94));
      const fx = x + side * len * Math.sin(angle), fy = y + len * Math.cos(angle);
      const fork = lightningPath(x, y, fx, fy, 8, s, len * 0.15, -side * len * 0.078);
      roots.push(root);
      branches.push(fork);

      // Two capillaries per fork, splitting at the shoulder and near the tip.
      for (let j = 0; j < 2; j++) {
        const p = 2 * (2 + j * 3 + (hash2(s, j + 31) < 0.5 ? 1 : 0));
        const a = angle + (j ? -0.62 : 0.55) + (hash2(s, j + 33) - 0.5) * 0.4;
        const l = len * (0.22 + 0.24 * hash2(s, j + 35));
        twigs.push(lightningPath(fork[p], fork[p + 1],
          fork[p] + side * l * Math.sin(a), fork[p + 1] + l * Math.cos(a),
          4, s + 41 + j, l * 0.19));
      }
    }

    // The second stroke can take a different route through the lower channel.
    const altBranch = lightningPath(main[38], main[39], tx, ty, 16, seed + 917,
      Math.min(26, span * 0.06), firstSide * Math.min(42, span * 0.093));
    return { main, branches, roots, twigs, altBranch };
  }

  // Preserve the public main/branches point lists. Store the half-width normal
  // on each point so all three spectral passes can share the same tapered edge.
  function taperChannel(path, seed, trunk) {
    const last = path.length - 2;
    const points = [];
    for (let i = 0; i <= last; i += 2) {
      const a = Math.max(0, i - 2), b = Math.min(last, i + 2);
      const dx = path[b] - path[a], dy = path[b + 1] - path[a + 1];
      const t = i / last;
      const w = trunk
        ? 0.71 + 0.29 * hash2(seed, i) + 0.45 * Math.pow(1 - t, 6) + 0.36 * Math.pow(t, 9)
        : lerp(0.55, 0.22, t);
      const f = 0.5 * w / (Math.hypot(dx, dy) || 1);
      points.push({ x: path[i], y: path[i + 1], w, nx: -dy * f, ny: dx * f });
    }
    return points;
  }

  // The same anchored branch construction serves rising streamers and surface arcs.
  function forkedArc(x, y, tx, ty, seed) {
    const len = Math.hypot(tx - x, ty - y);
    const path = lightningPath(x, y, tx, ty, 8, seed, len * 0.16);
    const side = hash2(seed, 31) < 0.5 ? -1 : 1;
    const angle = Math.atan2(ty - y, tx - x) + side * (0.45 + hash2(seed, 33) * 0.65);
    const reach = len * (0.24 + hash2(seed, 35) * 0.18);
    const fork = lightningPath(path[8], path[9], path[8] + reach * Math.cos(angle),
      path[9] + reach * Math.sin(angle), 4, seed + 79, reach * 0.18);
    return { path, fork };
  }

  function queueLightningTelegraph(x, y, dur) {
    const tx = Number.isFinite(x) ? x : 90;
    const ty = Number.isFinite(y) ? y : -45;
    const seed = (hR() * 1e6) | 0;
    // Strike down the exact path the player saw forming, even if wind/camera moved.
    const leader = buildBoltGeometry(tx, ty, seed);
    let junction = 28;
    while (junction > 22 && ty - leader.main[junction * 2 + 1] < 54) junction -= 2;
    const streamers = [forkedArc(tx, ty, leader.main[junction * 2], leader.main[junction * 2 + 1], seed + 57)];
    const count = 3 + Math.floor(3 * hash2(seed, 81));
    for (let i = 1; i < count; i++) {
      const side = i % 2 ? -1 : 1;
      const reach = 23 + 35 * hash2(seed, 83 + i);
      streamers.push(forkedArc(tx, ty, tx + side * (9 + 30 * hash2(seed, 88 + i)),
        ty - reach, seed + 97 * i));
    }
    const motes = new Float32Array(16 * 3);
    for (let i = 0; i < motes.length; i += 3) {
      const filament = i % 12 === 0;
      motes[i] = TAU * i / motes.length + hash2(seed + 7, i) * 0.44;
      motes[i + 1] = filament ? 0.27 + hash2(seed + 9, i) * 0.17 : 0.48 + hash2(seed + 9, i) * 0.51;
      motes[i + 2] = filament ? 4.2 + hash2(seed + 11, i) * 0.65 : 3.5 + hash2(seed + 11, i) * 4.5;
    }
    const tg = {
      x: tx, y: ty, t: 0,
      dur: positive(dur) ? dur : TELEGRAPH_DUR,
      r: STRIKE_DMG_R, empR: STRIKE_EMP_R, seed,
      leader, junction, streamers, motes,
      leaderForks: hash2(seed, 94) < 0.5 ? 2 : 3
    };
    _telegraphs.push(tg);
    HazardAudio.play('static_charge', 0.28, tg.x, tg.y, { gap: 0.2, send: 0.25 });
    return tg;
  }

  function emitStrikeSparks(x, y, seed, emp) {
    const count = emp ? 4 + Math.floor(hash2(seed, 61) * 3) : 18 + Math.floor(hash2(seed, 61) * 11);
    for (let i = 0; i < count && _sparkCount < _strikeSparks.length; i++) {
      const sp = _strikeSparks[_sparkCount++];
      const a = TAU * (i + hash2(seed, 4 * i)) / count;
      const speed = (emp ? 123 : 267) * (0.68 + hash2(seed, 4 * i + 1));
      sp.x = x;
      sp.y = y;
      sp.vx = Math.cos(a) * speed;
      sp.vy = Math.sin(a) * speed * 0.78 - speed * 0.32;
      sp.color = i % 3;
      sp.life = sp.maxLife = (emp ? 0.17 : 0.27) + 0.19 * hash2(seed, 4 * i + 2)
        + (sp.color === 2 ? 0.13 : 0);
    }
  }

  function stepStrikeSparks(dt) {
    const drag = Math.exp(-3.5 * dt);
    for (let i = _sparkCount - 1; i >= 0; i--) {
      const sp = _strikeSparks[i];
      sp.life -= dt;
      if (sp.life <= 0) {
        _strikeSparks[i] = _strikeSparks[--_sparkCount];
        _strikeSparks[_sparkCount] = sp;
        continue;
      }
      sp.vx *= drag;
      sp.vy = sp.vy * drag + (sp.color === 2 ? 480 : 310) * dt;
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
    }
  }

  function buildGroundImpact(b) {
    const count = 4 + Math.floor(hash2(b.seed, 102) * 3);
    const rotation = TAU * hash2(b.seed, 103);
    for (let i = 0; i < count; i++) {
      const seed = b.seed + i * 37;
      const a = rotation + TAU * (i + 0.52 * hash2(seed, 104)) / count;
      const r = 32 + 40 * hash2(seed, 105);
      b.groundArcs.push(forkedArc(b.x, b.y, b.x + r * Math.cos(a), b.y + r * Math.sin(a), seed));
    }
    for (let i = 0; i < b.rays.length; i += 2) {
      const a = rotation + TAU * (i + 0.7 * hash2(b.seed + 11, i)) / b.rays.length;
      const r = (i % 6 ? 18 : 36) + 15 * hash2(b.seed + 12, i);
      b.rays[i] = Math.cos(a) * r;
      b.rays[i + 1] = Math.sin(a) * r;
    }
    // The inner lengths of the actual discharge tracks remain in the glass.
    _scorchGlows.push({ x: b.x, y: b.y, life: 2.6, maxLife: 2.6, r: STRIKE_DMG_R * 0.65,
      veins: b.groundArcs, phase: rotation });
    if (!isReducedMotion()) emitStrikeSparks(b.x, b.y, b.seed, false);
  }

  function recordStrikeTarget(b, e, empIndex) {
    if (!Number.isFinite(e.x) || !Number.isFinite(e.y)) return;
    const emp = empIndex > 0;
    // A local spark burst can still fit after all eight long EMP links are in use.
    if (emp && _strikeSparks.length - _sparkCount >= 4 && !isReducedMotion()) {
      emitStrikeSparks(e.x, e.y, b.seed + 630 + empIndex, true);
    }
    const list = emp ? b.empLinks : b.hitTargets;
    if (list.length >= (emp ? 8 : 6)) return;
    // An enemy can be in both lists. Draw and light it only once.
    if (emp) {
      for (let i = 0; i < b.hitTargets.length; i++) {
        const hit = b.hitTargets[i];
        if (hit.entity === e) {
          hit.emp = true;
          list.push(hit);
          return;
        }
      }
    }
    const seed = b.seed + 173 * (b.targets.length + 1);
    const r = clamp(Number.isFinite(e.r) ? e.r : 8, 6, 34) + 2;
    const d = Math.hypot(e.x - b.x, e.y - b.y);
    const cage = new Float32Array(28);
    for (let i = 0; i < cage.length; i += 2) {
      const a = TAU * i / cage.length;
      const radius = r * (0.78 + 0.44 * hash2(seed, i));
      cage[i] = Math.cos(a) * radius;
      cage[i + 1] = Math.sin(a) * radius;
    }
    const arc = lightningPath(b.x, b.y, e.x + (d < 1 ? r : 0), e.y, 8, seed, clamp(d * 0.22, 3, 14));
    const target = { x: e.x, y: e.y, r, entity: e, emp, cage, arc };
    list.push(target);
    b.targets.push(target);
  }

  function executeLightningStrike(x, y, seed, leader) {
    const G = _api && _api.G;
    const rf = isReducedFlash();
    if (!Number.isFinite(x)) x = 90;
    if (!Number.isFinite(y)) y = -45;
    seed = (seed || ((hR() * 1e6) | 0)) | 0;
    const geom = leader || buildBoltGeometry(x, y, seed);
    const bolt = {
      id: _nextBoltId++,
      x, y, seed,
      main: taperChannel(geom.main, seed, true),
      branches: [],
      twigs: geom.twigs,
      altBranch: geom.altBranch,
      groundArcs: [],
      rays: new Float32Array(24),
      life: rf ? 0.34 : 0.48,
      maxLife: rf ? 0.34 : 0.48,
      restrike: !rf && hR() < 0.65,
      targets: [],
      hitTargets: [],
      empLinks: []
    };
    for (let i = 0; i < geom.branches.length; i++) {
      bolt.branches.push(taperChannel(geom.branches[i], seed, false));
    }
    bolt.bands = bakeChannelBands(bolt);

    // Sky flash spike (strictly softened when Reduced Flash / Reduced Motion is on)
    _storm.lightning = Math.max(_storm.lightning, rf ? 0.13 : 1.0);
    _storm.lastBoltX = x;
    _storm.lastBoltY = y;

    // Keep the persistent decal and camera kick. The bolt owns its transient FX.
    if (_api) {
      if (_api.decal) _api.decal(x, y, 'scorch', 22);
      if (!rf && _api.shake && _api.S && _api.S.set && _api.S.set.shake) _api.shake(5.5);
    }
    buildGroundImpact(bolt);

    // AAA WebGL2 shockwave distortion
    if (!rf && V2.chaosgl2 && typeof V2.chaosgl2.submitShockwave === 'function') {
      try { V2.chaosgl2.submitShockwave(x, y, 72, 0.48); } catch (_) {}
    }

    // Gameplay impact: damage enemies & EMP-stun drones/robotic walkers (NEVER damages fort!)
    if (G && _api) {
      const w = G.wave || 1;
      const baseDmg = _api.waveHp ? Math.max(48, _api.waveHp(w) * 18) : 60;
      let empCount = 0;

      if (Array.isArray(G.enemies)) {
        for (let i = 0; i < G.enemies.length; i++) {
          const e = G.enemies[i];
          if (!e || e.dead) continue;
          const d = Math.hypot(e.x - x, e.y - y);
          if (d <= STRIKE_DMG_R + (e.r || 8)) {
            const dmg = e.boss || e.tb ? Math.min(baseDmg, (e.max || baseDmg) * 0.12) : baseDmg;
            recordStrikeTarget(bolt, e, 0);
            if (_api.hurtEnemy) _api.hurtEnemy(e, dmg, false);
          }
          // EMP-stun robotic walkers & mech theater bosses
          const isRobotic = !!(e.robo || e.tb === 'capital' || e.tb === 'jungle');
          if (!e.dead && isRobotic && d <= STRIKE_EMP_R + (e.r || 8)) {
            e.stun = Math.max(e.stun || 0, e.tb ? 1.2 : STRIKE_EMP_DUR);
            empCount++;
            recordStrikeTarget(bolt, e, empCount);
          }
        }
      }

      if (Array.isArray(G.sky)) {
        for (let i = 0; i < G.sky.length; i++) {
          const e = G.sky[i];
          if (!e || e.dead) continue;
          const d = Math.hypot(e.x - x, e.y - y);
          if (d <= STRIKE_DMG_R + (e.r || 8)) {
            const dmg = e.type === 'airboss' || e.tb ? Math.min(baseDmg, (e.max || baseDmg) * 0.1) : baseDmg * 0.85;
            recordStrikeTarget(bolt, e, 0);
            if (_api.hurtEnemy) _api.hurtEnemy(e, dmg, false);
          }
          if (!e.dead && e.type === 'drone' && d <= STRIKE_EMP_R + (e.r || 6)) {
            e.stun = Math.max(e.stun || 0, STRIKE_EMP_DUR);
            empCount++;
            recordStrikeTarget(bolt, e, empCount);
          }
        }
      }

      if (empCount > 0 && _api.float) {
        _api.float(x, y - 16, 'LIGHTNING EMP ×' + empCount, '#9ee4ff', 12);
      }
    }

    _bolts.push(bolt);

    // Realistic speed-of-sound delayed booming thunder clap
    const dist = Math.hypot(x, y);
    const V = Math.max(420, _api && _api.vision ? _api.vision() : 420);
    const delay = 0.08 + clamp(dist / V, 0, 1) * 0.34;
    HazardAudio.play('thunder', 0.72, x, y, { delay, bus: 'big', send: 0.65, gap: 0.18 });
    return bolt;
  }

  // Drop an expired record without splice's result array. Preserve strike order.
  function removeStormRecord(list, i) {
    for (let j = i + 1; j < list.length; j++) list[j - 1] = list[j];
    list.pop();
  }

  function stepStormDirector(dt) {
    const G = _api && _api.G;
    _storm.gustPhase += dt * (1.1 + _storm.rain * 1.4);

    // 1. Decay lightning flash smoothly
    if (_storm.lightning > 0) {
      const decayRate = isReducedFlash() ? 2.6 : 4.4;
      _storm.lightning = Math.max(0, _storm.lightning - dt * decayRate);
    }

    // 2. Step telegraphed strikes
    for (let i = _telegraphs.length - 1; i >= 0; i--) {
      const tg = _telegraphs[i];
      tg.t += dt;
      if (tg.t >= tg.dur) {
        removeStormRecord(_telegraphs, i);
        executeLightningStrike(tg.x, tg.y, tg.seed, tg.leader);
      }
    }

    // 3. Step active bolts & scorch glows
    for (let i = _bolts.length - 1; i >= 0; i--) {
      _bolts[i].life -= dt;
      if (_bolts[i].life <= 0) removeStormRecord(_bolts, i);
    }
    for (let i = _scorchGlows.length - 1; i >= 0; i--) {
      _scorchGlows[i].life -= dt;
      if (_scorchGlows[i].life <= 0) removeStormRecord(_scorchGlows, i);
    }
    if (_sparkCount) stepStrikeSparks(dt);

    // 4. Lifecycle phase transitions
    if (_storm.phase === 'clear') {
      if (canAutoStorm()) {
        _storm.nextAutoT -= dt;
        if (_storm.nextAutoT <= 0) {
          _storm.nextAutoT = nextAutoStormDelay();
          startStorm('gathering', false);
          if (_api && _api.feed) {
            _api.feed('STORM FRONT APPROACHING', '142,196,255', 'storm');
          }
        }
      }
    } else {
      _storm.phaseT += dt;
      const evActive = !!(G && G.ev === 'thunder');
      if (_storm.phase === 'gathering' && _storm.phaseT >= _storm.phaseDur) {
        setStormPhase('rising', 6.5, _storm.eventDriven);
      } else if (_storm.phase === 'rising' && _storm.phaseT >= _storm.phaseDur) {
        setStormPhase('peak', _storm.eventDriven ? 999 : (18 + hR() * 7), _storm.eventDriven);
        _storm.strikeT = 1.6 + hR() * 1.4;
      } else if (_storm.phase === 'peak') {
        const shouldEndPeak = _storm.eventDriven
          ? !evActive
          : (_storm.phaseT >= _storm.phaseDur);
        if (shouldEndPeak) {
          setStormPhase('trailing', 8.0, false);
        }
      } else if (_storm.phase === 'trailing' && _storm.phaseT >= _storm.phaseDur) {
        setStormPhase('recovery', 9.0, false);
      } else if (_storm.phase === 'recovery' && _storm.phaseT >= _storm.phaseDur) {
        setStormPhase('clear', 0, false);
        _storm.nextAutoT = nextAutoStormDelay();
      }
    }

    // 5. Compute target rain, wind, cloud darkening, and wetness
    let tgtRain = 0, tgtWind = 0, tgtDark = 0;
    const pK = _storm.phaseDur > 0 ? clamp(_storm.phaseT / _storm.phaseDur, 0, 1) : 1;
    if (_storm.phase === 'gathering') {
      tgtRain = pK * 0.16;
      tgtWind = 0.15 + pK * 0.25;
      tgtDark = pK * 0.45;
    } else if (_storm.phase === 'rising') {
      tgtRain = 0.16 + pK * 0.56;
      tgtWind = 0.4 + pK * 0.35;
      tgtDark = 0.45 + pK * 0.3;
    } else if (_storm.phase === 'peak') {
      const gust = 0.08 * Math.sin(_storm.gustPhase * 0.7) + 0.06 * Math.sin(_storm.gustPhase * 1.9);
      tgtRain = clamp(0.92 + gust * 0.5, 0.78, 1.0);
      tgtWind = clamp(0.8 + gust * 1.3, 0.55, 1.0);
      tgtDark = 0.82;
    } else if (_storm.phase === 'trailing') {
      tgtRain = lerp(0.68, 0.14, pK);
      tgtWind = lerp(0.62, 0.22, pK);
      tgtDark = lerp(0.7, 0.28, pK);
    } else if (_storm.phase === 'recovery') {
      tgtRain = lerp(0.14, 0, pK);
      tgtWind = lerp(0.22, 0, pK);
      tgtDark = lerp(0.28, 0, pK);
    }

    const rBlend = 1 - Math.exp(-2.2 * dt);
    _storm.rain += (tgtRain - _storm.rain) * rBlend;
    _storm.cloudDark += (tgtDark - _storm.cloudDark) * (1 - Math.exp(-1.5 * dt));

    const curWindStr = _windObj.str + (tgtWind - _windObj.str) * (1 - Math.exp(-1.8 * dt));
    const angOsc = _storm.windAng + Math.sin(_storm.gustPhase * 0.45) * 0.14;
    _windObj.str = curWindStr < 0.002 ? 0 : curWindStr;
    _windObj.x = Math.cos(angOsc);
    _windObj.y = Math.sin(angOsc);

    // Wetness rises quickly with rain and dries slowly so ChaosGL2 wet metallic sheen lingers
    if (_storm.rain > 0.05) {
      _storm.wetness = Math.min(1, _storm.wetness + _storm.rain * 0.16 * dt);
    } else {
      _storm.wetness = Math.max(0, _storm.wetness - 0.055 * dt);
    }

    // 6. Storm lightning & distant thunder scheduling
    if (_storm.phase === 'gathering' || _storm.phase === 'rising') {
      _storm.rumbleT -= dt;
      if (_storm.rumbleT <= 0) {
        _storm.rumbleT = 5.5 + hR() * 4.5;
        if (!isReducedFlash()) _storm.lightning = Math.max(_storm.lightning, 0.24);
        HazardAudio.play('thunder', 0.36, (hR() - 0.5) * 400, -240, _rumbleSound);
      }
    } else if (_storm.phase === 'peak') {
      _storm.strikeT -= dt;
      if (_storm.strikeT <= 0 && _telegraphs.length < 2) {
        _storm.strikeT = (_storm.eventDriven ? 3.8 : 5.4) + hR() * 2.8;
        const pt = pickLightningTarget();
        queueLightningTelegraph(pt[0], pt[1], TELEGRAPH_DUR);
      }
      _storm.sheetT -= dt;
      if (_storm.sheetT <= 0) {
        _storm.sheetT = 4.2 + hR() * 4.5;
        _storm.lightning = Math.max(_storm.lightning, isReducedFlash() ? 0.09 : 0.42);
        HazardAudio.play('thunder', 0.32, (hR() - 0.5) * 500, -280, _sheetSound);
      }
    } else if (_storm.phase === 'trailing') {
      _storm.sheetT -= dt;
      if (_storm.sheetT <= 0) {
        _storm.sheetT = 6.5 + hR() * 4.0;
        if (!isReducedFlash()) _storm.lightning = Math.max(_storm.lightning, 0.18);
        HazardAudio.play('thunder', 0.22, (hR() - 0.5) * 450, -300, _trailingSound);
      }
    }

    // 7. Ground splash ripple pool (dynamically scaled under heavy combat load)
    if (_storm.rain > 0.14 && hasViewport(_api)) {
      const tier = _api.GFX ? _api.GFX.tier : 1;
      const aq = (_api.AQ && _api.AQ.q) || 1;
      const loadK = combatFxScale();
      const rate = (tier <= 0 ? 18 : tier === 1 ? 34 : 48) * _storm.rain * aq * loadK;
      _splashAcc += rate * dt;
      const hw = (_api.VW * 0.5) / _api.sc;
      const hh = (_api.VH * 0.5) / _api.sc;
      let spawned = 0;
      while (_splashAcc >= 1 && spawned < 5) {
        _splashAcc -= 1;
        spawned++;
        const sp = _splashes[_splashCursor];
        _splashCursor = (_splashCursor + 1) % MAX_SPLASHES;
        sp.active = true;
        sp.x = (hR() * 2 - 1) * hw;
        sp.y = (hR() * 2 - 1) * hh;
        sp.t = 0;
        sp.dur = 0.28 + hR() * 0.22;
        sp.maxR = 4.2 + hR() * 4.8;
      }
    }
    for (let i = 0; i < MAX_SPLASHES; i++) {
      const sp = _splashes[i];
      if (!sp.active) continue;
      sp.t += dt;
      if (sp.t >= sp.dur) sp.active = false;
    }

    // 8. Publish shared telemetry to FORT_V2.weather
    V2.weather.rain = _storm.rain < 0.002 ? 0 : _storm.rain;
    V2.weather.wetness = _storm.wetness < 0.002 ? 0 : _storm.wetness;
    V2.weather.lightning = _storm.lightning < 0.002 ? 0 : _storm.lightning;
    V2.weather.thunderActive = _storm.phase !== 'clear';
    V2.weather.stormPhase = _storm.phase;

    // 9. Update layered rain + wind audio bed
    HazardAudio.updateAmbience(V2.weather.rain, _windObj.str, _storm.phase !== 'clear');
  }

  // ==================== CUSTOM FIELD REPORT PREVIEW ICON ====================
  function maybePaintHazardIntelPreview(dt) {
    if (typeof document === 'undefined') return;
    _intelScanAcc += dt || 0.016;
    if (_intelScanAcc < 0.15) return; // Throttled to ~6.6 Hz, cached DOM refs (0 hot-path DOM overhead)
    _intelScanAcc = 0;
    if (!_intelEl) {
      _intelEl = document.getElementById('intel');
      _intelNameEl = document.getElementById('intelName');
      _intelCvEl = document.getElementById('intelCv');
    }
    if (!_intelEl || !_intelEl.classList.contains('on')) {
      _lastIntelTitle = '';
      return;
    }
    const title = _intelNameEl ? _intelNameEl.textContent : '';
    if (!title || title === _lastIntelTitle) return;
    if (title !== 'Chemical Assault' && title !== 'Thunderstorm') {
      _lastIntelTitle = title;
      return;
    }
    _lastIntelTitle = title;
    const cv = _intelCvEl;
    if (!cv) return;
    const c = cv.getContext('2d');
    if (!c) return;
    const W = cv.width, H = cv.height;
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, W, H);
    if (title === 'Chemical Assault') {
      const g = c.createRadialGradient(W * 0.5, H * 0.5, W * 0.08, W * 0.5, H * 0.5, W * 0.52);
      g.addColorStop(0, 'rgba(176,246,94,0.85)');
      g.addColorStop(0.58, 'rgba(98,196,52,0.52)');
      g.addColorStop(1, 'rgba(34,76,24,0.0)');
      c.fillStyle = g;
      c.fillRect(0, 0, W, H);
      drawMaskGlyph(c, W * 0.5, H * 0.5, W * 0.3);
    } else {
      const g = c.createRadialGradient(W * 0.5, H * 0.42, W * 0.06, W * 0.5, H * 0.5, W * 0.54);
      g.addColorStop(0, 'rgba(190,228,255,0.65)');
      g.addColorStop(0.6, 'rgba(54,96,158,0.45)');
      g.addColorStop(1, 'rgba(16,26,44,0.0)');
      c.fillStyle = g;
      c.fillRect(0, 0, W, H);
      // Crisp thunderbolt icon
      c.fillStyle = '#e8f6ff';
      c.strokeStyle = '#68b8ff';
      c.lineWidth = 2.5;
      c.beginPath();
      c.moveTo(W * 0.56, H * 0.14);
      c.lineTo(W * 0.34, H * 0.52);
      c.lineTo(W * 0.50, H * 0.52);
      c.lineTo(W * 0.40, H * 0.86);
      c.lineTo(W * 0.68, H * 0.44);
      c.lineTo(W * 0.52, H * 0.44);
      c.closePath();
      c.fill();
      c.stroke();
    }
    c.restore();
  }

  // ==================== AAA WEBGL2 DYNAMIC LIGHT SUBMISSION ====================
  // Remaining life runs from 1 to 0. All local lighting and the visible channel
  // follow the same return stroke, cooling dip and optional second discharge.
  function restrikePulse(k) {
    if (k <= 0.26 || k >= 0.44) return 0;
    return k > 0.39 ? (0.44 - k) / 0.05 : (k - 0.26) / 0.13;
  }

  function boltPower(b, k, rf) {
    if (rf) return 0.55 * k;
    if (!b.restrike) return k * (0.58 + 0.42 * k);
    if (k >= 0.58) return 0.64 + 0.36 * (k - 0.58) / 0.42;
    if (k >= 0.44) return 0.09 + 0.55 * (k - 0.44) / 0.14;
    if (k >= 0.26) return 0.09 + 0.11 * (0.44 - k) / 0.18 + 0.81 * restrikePulse(k);
    return 0.2 * k / 0.26;
  }

  function targetX(t) { return !t.entity.dead && Number.isFinite(t.entity.x) ? t.entity.x : t.x; }
  function targetY(t) { return !t.entity.dead && Number.isFinite(t.entity.y) ? t.entity.y : t.y; }

  // Runs before ChaosGL2 harvests lights. Spend the budget across all strikes
  // in priority order, so a dense group of targets cannot starve a second bolt.
  function pushAAALights() {
    const cgl2 = V2.chaosgl2;
    if (!cgl2 || typeof cgl2.submitLight !== 'function') return false;
    let budget = 12;
    const rf = isReducedFlash();

    for (let i = _bolts.length - 1; i >= 0 && budget; i--) {
      const b = _bolts[i];
      const power = boltPower(b, clamp(b.life / b.maxLife, 0, 1), rf);
      cgl2.submitLight(b.x, b.y, 156, 0.52, 0.89, 1.18, (rf ? 2.0 : 3.65) * power, 0, 0, -2, 22);
      budget--;
    }
    for (let i = _bolts.length - 1; i >= 0 && budget; i--) {
      const b = _bolts[i];
      const power = boltPower(b, clamp(b.life / b.maxLife, 0, 1), rf);
      cgl2.submitLight(b.main[24].x, b.y - 58, 340, 0.29, 0.32, 1.08, 1.42 * power, 0, 0, -2, 95);
      budget--;
    }

    let flashes = 0;
    for (let i = _bolts.length - 1; i >= 0 && budget && flashes < 3; i--) {
      const b = _bolts[i];
      const fade = 1 - (b.maxLife - b.life) / 0.22;
      if (fade <= 0) continue;
      for (let j = 0; j < b.targets.length && budget && flashes < 3; j++) {
        const t = b.targets[j];
        cgl2.submitLight(targetX(t), targetY(t), 47 + t.r, 0.24, 0.83, 1.12,
          (rf ? 0.46 : 1.62) * fade, 0, 0, -2, 15);
        flashes++;
        budget--;
      }
    }

    for (let i = 0; i < _telegraphs.length && budget; i++) {
      const tg = _telegraphs[i];
      const k = clamp(tg.t / tg.dur, 0, 1);
      const lock = Math.max(0, (k - 0.68) / 0.32);
      const pulse = rf ? 0.58 : 0.93 + 0.07 * Math.sin(8 * k + 15 * k * k);
      cgl2.submitLight(tg.x, tg.y, 70 + 32 * k, 0.42, 0.33 + 0.42 * k, 1.16,
        (0.34 + 0.72 * k + 0.97 * lock) * pulse, 0, 0, -2, 18);
      budget--;
    }

    let gasLights = 0;
    for (let i = 0; i < _gasZones.length && budget && gasLights < 6; i++) {
      const z = _gasZones[i];
      if (z.alpha <= 0.08) continue;
      cgl2.submitLight(z.x, z.y, z.r * 1.65, 0.55, 1.25, 0.28, 1.35 * z.alpha, 0, 0, -2, 22);
      gasLights++;
      budget--;
    }

    for (let i = _scorchGlows.length - 1; i >= 0 && budget; i--) {
      const g = _scorchGlows[i];
      const k = clamp(g.life / g.maxLife, 0, 1);
      const heat = k * Math.min(1, (g.maxLife - g.life) * 2.5);
      if (heat < 0.02) continue;
      cgl2.submitLight(g.x, g.y, 52, 1.04, 0.46, 0.26 + 0.55 * k, 0.72 * heat, 0, 0, -2, 10);
      budget--;
    }
    return false;
  }

  // ==================== WORLD & SCREEN VISUAL RENDERING ====================
  function drawMaskGlyph(ctx, cx, cy, r) {
    ctx.save();
    ctx.translate(cx, cy);
    // Dark respirator faceplate silhouette
    ctx.fillStyle = '#1b241c';
    ctx.strokeStyle = '#d4f69c';
    ctx.lineWidth = Math.max(0.9, r * 0.16);
    ctx.beginPath();
    ctx.ellipse(0, -r * 0.08, r * 0.68, r * 0.76, 0, 0, TAU);
    ctx.fill();
    ctx.stroke();

    // Twin glowing cyan-tinted goggles
    ctx.fillStyle = '#7fe4ff';
    ctx.beginPath();
    ctx.ellipse(-r * 0.25, -r * 0.16, r * 0.21, r * 0.15, -0.14, 0, TAU);
    ctx.ellipse(r * 0.25, -r * 0.16, r * 0.21, r * 0.15, 0.14, 0, TAU);
    ctx.fill();

    // Twin cheek filter canisters
    ctx.fillStyle = '#384638';
    ctx.strokeStyle = '#b4e478';
    ctx.lineWidth = Math.max(0.7, r * 0.12);
    ctx.beginPath();
    ctx.arc(-r * 0.46, r * 0.36, r * 0.26, 0, TAU);
    ctx.arc(r * 0.46, r * 0.36, r * 0.26, 0, TAU);
    ctx.fill();
    ctx.stroke();

    // Central exhale valve
    ctx.fillStyle = '#9fe26a';
    ctx.beginPath();
    ctx.arc(0, r * 0.28, r * 0.14, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  function drawGasCanisterOverlays(ctx, time, px) {
    // 1. Custom incoming gas canisters
    for (let i = 0; i < _gasShells.length; i++) {
      const s = _gasShells[i];
      const rem = s.dur - s.t;
      const p = clamp(rem / 1.6, 0, 1);
      const wr = 14 + 16 * p;
      const pulse = 0.55 + 0.4 * Math.sin(time * 16 + s.tx);

      ctx.save();
      ctx.strokeStyle = `rgba(164,244,88,${pulse.toFixed(2)})`;
      ctx.lineWidth = Math.max(1.3, 1.8 * px);
      _dash2[0] = 5 * px; _dash2[1] = 4 * px;
      ctx.setLineDash(_dash2);
      ctx.beginPath();
      ctx.arc(s.tx, s.ty, wr, 0, TAU);
      ctx.stroke();
      ctx.setLineDash(_emptyDash);

      // Inner hazard fill
      ctx.fillStyle = `rgba(142,232,72,${(0.14 * pulse).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(s.tx, s.ty, wr, 0, TAU);
      ctx.fill();

      // Label
      ctx.font = _cachedFont85;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#d4ff8a';
      ctx.fillText('GAS', s.tx, s.ty - wr - 3 * px);

      // Flying green canister shell
      if (s.t >= 0) {
        const k = clamp(s.t / s.dur, 0, 1);
        const cx = lerp(s.x, s.tx, k);
        const cy = lerp(s.y, s.ty, k) - Math.sin(k * PI) * s.h;
        ctx.fillStyle = '#b4ff62';
        ctx.beginPath();
        ctx.arc(cx, cy, 3.2 * Math.max(1, px * 0.7), 0, TAU);
        ctx.fill();
        ctx.strokeStyle = '#253816';
        ctx.lineWidth = Math.max(0.8, px * 0.6);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 2. Highlight Wave 14+ tagged enemy gas mortar/MLRS shells in G.eshots
    const G = _api && _api.G;
    if (G && Array.isArray(G.eshots)) {
      for (let i = 0; i < G.eshots.length; i++) {
        const es = G.eshots[i];
        if (!es || !es._gasCanister || es.done) continue;
        const pulse = 0.55 + 0.4 * Math.sin(time * 18 + es.tx);
        const wr = 18 + 8 * clamp((es.dur - es.t) / 1.5, 0, 1);
        ctx.save();
        ctx.strokeStyle = `rgba(164,244,88,${pulse.toFixed(2)})`;
        ctx.lineWidth = Math.max(1.4, 1.8 * px);
        ctx.beginPath();
        ctx.arc(es.tx, es.ty, wr, 0, TAU);
        ctx.stroke();
        ctx.font = _cachedFont80;
        ctx.textAlign = 'center';
        ctx.fillStyle = '#d2ff82';
        ctx.fillText('GAS SHELL', es.tx, es.ty - wr - 3 * px);
        ctx.restore();
      }
    }
  }

  function drawGasZones(ctx, time, px, tier, loadK) {
    if (!_gasZones.length) return;
    const sprites = getGasPuffSprites();
    const glows = getGlowSprites();
    const gasBase = glows ? glows.gasBase : null;
    const rm = isReducedMotion();

    for (let i = 0; i < _gasZones.length; i++) {
      const z = _gasZones[i];
      if (z.alpha <= 0.02) continue;

      ctx.save();
      ctx.translate(z.x, z.y);

      // 1. Cached translucent toxic ground haze (ZERO per-frame createRadialGradient!)
      if (gasBase) {
        ctx.globalAlpha = clamp(z.alpha * 0.9, 0, 0.92);
        ctx.drawImage(gasBase, -z.r, -z.r, z.r * 2, z.r * 2);
      }

      // 2. Swirling billowing toxic cloud puffs (scaled cleanly by graphics tier & heavy-combat load)
      const baseMax = tier <= 0 ? 4 : tier === 1 ? 6 : z.lobes.length;
      const lobeMax = loadK < 0.7 ? Math.min(baseMax, 4) : baseMax;
      for (let j = 0; j < lobeMax; j++) {
        const lb = z.lobes[j];
        const ang = lb.a + (rm ? 0 : time * lb.spin);
        const dist = z.r * lb.dist * (0.92 + 0.08 * Math.sin(time * 1.4 + lb.ph));
        const lx = Math.cos(ang) * dist;
        const ly = Math.sin(ang) * dist;
        const lr = z.r * lb.scale;
        const spr = sprites[lb.spr];
        if (spr) {
          ctx.globalAlpha = clamp(z.alpha * (j === 0 ? 0.68 : 0.56), 0, 0.82);
          ctx.drawImage(spr, lx - lr, ly - lr, lr * 2, lr * 2);
        }
      }

      // 3. Readable pulsing authoritative hazard perimeter ring (exact exposure boundary!)
      const pulse = rm ? 0.72 : (0.58 + 0.3 * Math.sin(time * 4.5 + z.seed));
      ctx.globalAlpha = clamp(z.alpha * pulse, 0, 0.92);
      ctx.strokeStyle = z.active ? '#c8ff6e' : 'rgba(164,230,96,0.45)';
      ctx.lineWidth = Math.max(1.2, 1.7 * px);
      _dash2[0] = 7 * px; _dash2[1] = 5 * px;
      ctx.setLineDash(_dash2);
      ctx.lineDashOffset = rm ? 0 : -time * 16 * px;
      ctx.beginPath();
      ctx.arc(0, 0, z.r, 0, TAU);
      ctx.stroke();
      ctx.setLineDash(_emptyDash);

      // 4. Batched bio/toxic spores drifting inside cloud (1 fill call per cloud; skipped under heavy load)
      if (tier >= 1 && loadK > 0.62 && z.alpha > 0.28) {
        const nSpore = tier >= 2 ? 7 : 4;
        ctx.globalAlpha = clamp(0.55 * z.alpha, 0, 0.6);
        ctx.fillStyle = '#e2ff86';
        const spScale = Math.max(0.85, px * 0.55);
        ctx.beginPath();
        for (let s = 0; s < nSpore; s++) {
          const sa = hash2(z.id, s * 13) * TAU + (rm ? 0 : time * (0.35 + 0.25 * (s % 3)));
          const sr = z.r * (0.2 + 0.68 * hash2(z.id + 7, s * 19));
          const sx = Math.cos(sa) * sr;
          const sy = Math.sin(sa) * sr + (rm ? 0 : Math.sin(time * 2.2 + s) * 3);
          const rad = (1.1 + (s & 1) * 0.7) * spScale;
          ctx.moveTo(sx + rad, sy);
          ctx.arc(sx, sy, rad, 0, TAU);
        }
        ctx.fill();
      }

      ctx.restore();
    }
  }

  function drawMaskBadge(ctx, ent, yOff, px) {
    const st = ent && ent._gas;
    if (!st || st.state === 'clear') return;

    const bx = ent.x;
    const by = ent.y - yOff;

    if (st.state === 'masking') {
      const prog = clamp(st.t / Math.max(0.05, st.dur), 0, 1);
      const rem = Math.max(0, st.dur - st.t);
      const rad = Math.max(7.2, 10.5 * px);

      ctx.save();
      // Dark high-contrast backing disc
      ctx.fillStyle = 'rgba(12,18,12,0.88)';
      ctx.beginPath();
      ctx.arc(bx, by, rad + 1.4 * px, 0, TAU);
      ctx.fill();

      // Track ring
      ctx.strokeStyle = 'rgba(180,220,120,0.24)';
      ctx.lineWidth = Math.max(1.8, 2.5 * px);
      ctx.beginPath();
      ctx.arc(bx, by, rad, 0, TAU);
      ctx.stroke();

      // Filling vivid amber-to-emerald progress arc
      ctx.strokeStyle = prog > 0.72 ? '#8eff72' : '#ffe05a';
      ctx.lineWidth = Math.max(2.0, 2.8 * px);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(bx, by, rad, -PI * 0.5, -PI * 0.5 + TAU * prog);
      ctx.stroke();

      // Respirator mask icon inside ring
      drawMaskGlyph(ctx, bx, by, rad * 0.62);

      // Compact countdown timer above ring so player sees exact recovery time
      const label = rem.toFixed(1) + 's';
      ctx.font = _cachedFont85;
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(0,0,0,0.72)';
      ctx.fillText(label, bx + 0.7 * px, by - rad - 2.2 * px);
      ctx.fillStyle = '#ffe87c';
      ctx.fillText(label, bx, by - rad - 3.0 * px);
      ctx.restore();
    } else if (st.state === 'masked' && _gasZones.length > 0) {
      // Compact green sealed-mask indicator while gas is present
      const rad = Math.max(4.4, 6.0 * px);
      ctx.save();
      ctx.fillStyle = 'rgba(14,26,16,0.78)';
      ctx.strokeStyle = '#7dff72';
      ctx.lineWidth = Math.max(1.0, 1.3 * px);
      ctx.beginPath();
      ctx.arc(bx, by, rad, 0, TAU);
      ctx.fill();
      ctx.stroke();
      drawMaskGlyph(ctx, bx, by, rad * 0.68);
      ctx.restore();
    }
  }

  function drawAllGasMaskIndicators(ctx, px) {
    const G = _api && _api.G;
    if (!G) return;
    if (_counts.masking === 0 && _counts.masked === 0) return;

    if (Array.isArray(G.sold)) {
      for (let i = 0; i < G.sold.length; i++) {
        drawMaskBadge(ctx, G.sold[i], 13 + 8 * px, px);
      }
    }
    const amb = V2.livingBase && V2.livingBase.ambientCrew;
    if (Array.isArray(amb)) {
      for (let i = 0; i < amb.length; i++) {
        drawMaskBadge(ctx, amb[i], 11 + 6 * px, px);
      }
    }
    if (Array.isArray(G.units)) {
      for (let i = 0; i < G.units.length; i++) {
        const u = G.units[i];
        if (u && u._gas && u._gas.state !== 'clear') {
          drawMaskBadge(ctx, u, 16 + 10 * px, px);
        }
      }
    }
    if (Array.isArray(G.aa)) {
      for (let i = 0; i < G.aa.length; i++) {
        const u = G.aa[i];
        if (u && u._gas && u._gas.state !== 'clear') {
          drawMaskBadge(ctx, u, 16 + 10 * px, px);
        }
      }
    }
    if (G.gun && G.gun._gas && G.gun._gas.state !== 'clear') {
      drawMaskBadge(ctx, G.gun, 18 + 10 * px, px);
    }
  }

  // Lightning drawing primitives. Re-stroke the current path for its sheath and
  // core, and keep all sprite tint and falloff in the boot-time cache.
  function strokeCharge(ctx, color, width, alpha) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.stroke();
  }

  function glow(ctx, sprite, x, y, rx, ry, alpha) {
    ctx.globalAlpha = clamp(alpha, 0, 1);
    ctx.drawImage(sprite, x - rx, y - ry, rx * 2, ry * 2);
  }

  function chargeRing(ctx, x, y, r, color, width, alpha) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    strokeCharge(ctx, color, width, alpha);
  }

  // Reveal fractional segments of a baked path. Only the free, odd vertices
  // quiver, so every root, tip and fork junction stays physically connected.
  function traceSteps(ctx, path, steps, noise) {
    if (steps <= 0) return;
    const last = Math.min(Math.ceil(steps), path.length / 2 - 1);
    let x = path[0], y = path[1];
    ctx.moveTo(x, y);
    for (let i = 1; i <= last; i++) {
      const jitter = noise && (i & 1) ? (hash2(noise, i) - 0.5) * 3 : 0;
      const nx = path[2 * i] + jitter, ny = path[2 * i + 1];
      if (i > steps) {
        const f = steps - i + 1;
        ctx.lineTo(lerp(x, nx, f), lerp(y, ny, f));
      } else {
        ctx.lineTo(nx, ny);
      }
      x = nx;
      y = ny;
    }
  }

  function traceForkedArc(ctx, arc, steps, noise) {
    traceSteps(ctx, arc.path, steps, noise);
    if (steps > 4) traceSteps(ctx, arc.fork, steps - 4, noise);
  }

  function drawChargeVortex(ctx, tg, k, px, rm, rf, loadK) {
    const x = tg.x, y = tg.y;
    const outer = tg.r * (1.38 - 0.38 * k);
    const inner = tg.r * (0.82 - 0.69 * k * k);
    const spin = rm ? 0 : k * (1.5 + 5.4 * k * k);
    const pulse = rf ? 0.84 : 0.91 + 0.09 * Math.sin(k * (9 + 12 * k));
    if (_glowSprites) {
      glow(ctx, _glowSprites.violetGlow, x, y, outer * 1.22, outer * 1.22, 0.46 + 0.43 * k);
      glow(ctx, _glowSprites.elecFloor, x, y, inner + 12, inner + 12, pulse * (0.34 + 0.66 * k));
      const focus = 7 + k * 11;
      glow(ctx, _glowSprites.plasmaCore, x, y, focus, focus, pulse * (0.48 + 0.42 * k));
    }

    // End the outer boundary at the damage radius. Fit whole dashes around it.
    const pitch = TAU * outer / 24;
    _dash2[0] = pitch * 0.57;
    _dash2[1] = pitch * 0.43;
    ctx.setLineDash(_dash2);
    ctx.lineDashOffset = -outer * spin * 0.34;
    chargeRing(ctx, x, y, outer, '#94caff', Math.max(1.25, 1.6 * px), pulse * (0.64 + 0.33 * k));
    ctx.setLineDash(_emptyDash);
    ctx.lineDashOffset = 0;

    // Three accelerating plasma segments rotate against the boundary.
    chargeRing(ctx, x, y, inner, '#7668ff', Math.max(3, 4 * px), 0.32 + 0.24 * k);
    ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      const a = i * TAU / 3 - spin;
      ctx.moveTo(x + Math.cos(a) * inner, y + Math.sin(a) * inner);
      ctx.arc(x, y, inner, a, a + 1.62 + k * 0.26);
    }
    strokeCharge(ctx, '#adf2ff', Math.max(1.1, 1.55 * px), pulse * (0.64 + 0.36 * k));

    // Four long ion trails feed the center. Short dust streaks spiral between them.
    if (!rm) {
      const motes = tg.motes;
      const stride = loadK < 0.7 ? 6 : 3;
      const size = Math.max(1.35, 1.65 * px);
      ctx.fillStyle = '#dbfbff';
      ctx.beginPath();
      for (let i = 0; i < motes.length; i += stride) {
        const a = motes[i] + motes[i + 2] * k * (0.46 + k);
        const r = outer * motes[i + 1] * (1 - k * k);
        const dx = Math.cos(a), dy = Math.sin(a);
        const hx = x + dx * r, hy = y + dy * r;
        ctx.moveTo(hx, hy);
        if (i % 12 === 0) {
          const tail = outer * (0.94 - k * 0.28);
          ctx.quadraticCurveTo(hx + (0.41 * dx + 0.62 * dy) * tail,
            hy + (0.41 * dy - 0.62 * dx) * tail,
            x + (0.26 * dx + 0.97 * dy) * tail, y + (0.26 * dy - 0.97 * dx) * tail);
          if (_glowSprites) glow(ctx, _glowSprites.boltBloom, hx, hy, 6, 6, 0.76 * pulse);
        } else {
          const tail = r * (0.13 + 0.44 * k);
          ctx.lineTo(hx + (dy + 0.23 * dx) * tail, hy + (0.23 * dy - dx) * tail);
        }
        ctx.globalAlpha = 0.74 + 0.25 * k;
        ctx.fillRect(hx - size * 0.5, hy - size * 0.5, size, size);
      }
      strokeCharge(ctx, '#91cfff', Math.max(0.8, 1.05 * px), 0.56 + 0.32 * k);
    }
  }

  function drawLeaders(ctx, tg, k, px, rf) {
    const tick = rf ? 0 : tg.seed + Math.floor(tg.t * 22);
    const rise = (k - 0.25) / 0.75;
    ctx.beginPath();
    for (let j = 0; j < tg.streamers.length; j++) {
      const noise = rf ? 0 : tick + j * 43;
      const snap = rf ? 1 : 1 - (1 - rise) * hash2(noise, 53) * 0.34;
      traceForkedArc(ctx, tg.streamers[j], 8 * rise * (0.65 + 0.35 * rise) * snap, noise);
    }
    strokeCharge(ctx, '#6859ff', Math.max(2.4, 3.2 * px), 0.45 * rise);
    strokeCharge(ctx, '#b5efff', Math.max(0.78, 1.1 * px), 0.18 + 0.76 * rise);

    if (k <= 0.68) return;
    const leader = tg.leader;
    const lock = (k - 0.68) / 0.32;
    let end = lock * tg.junction;
    if (!rf) {
      const whole = Math.floor(end);
      end = whole + Math.min(1, (end - whole) * 2.6);
    }
    ctx.beginPath();
    traceSteps(ctx, leader.main, end, tick);
    for (let i = 0; i < tg.leaderForks; i++) {
      traceSteps(ctx, leader.branches[i], end - leader.roots[i], rf ? 0 : tick + 91 * i);
    }
    strokeCharge(ctx, '#705cff', Math.max(2.5, 3.8 * px), 0.16 + 0.23 * lock);
    strokeCharge(ctx, '#92caff', Math.max(0.76, px), 0.26 + 0.48 * lock);
    if (_glowSprites) {
      glow(ctx, _glowSprites.boltBloom, leader.main[0], leader.main[1], 88, 32, 0.37 * lock);
    }
  }

  function drawLightningTelegraphs(ctx, px, loadK) {
    if (!_telegraphs.length && !_scorchGlows.length) return;
    const rm = isReducedMotion(), rf = isReducedFlash();
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.setLineDash(_emptyDash);

    for (let i = 0; i < _scorchGlows.length; i++) {
      const g = _scorchGlows[i];
      const k = clamp(g.life / g.maxLife, 0, 1);
      const heat = k * (rf ? 0.72 : 0.89 + 0.08 * Math.sin(g.phase + 17 * g.life));
      if (_glowSprites) {
        glow(ctx, _glowSprites.elecFloor, g.x, g.y, g.r, g.r, 0.46 * k * k);
        glow(ctx, _glowSprites.fulgurite, g.x, g.y, g.r * 0.75, g.r * 0.66, heat);
      }
      ctx.beginPath();
      for (let j = 0; j < g.veins.length; j++) traceSteps(ctx, g.veins[j].path, 3.5, 0);
      strokeCharge(ctx, '#ffac59', Math.max(0.66, 0.88 * px), heat * 0.83);
    }

    for (let i = 0; i < _telegraphs.length; i++) {
      const tg = _telegraphs[i];
      const k = clamp(tg.t / tg.dur, 0, 1);
      drawChargeVortex(ctx, tg, k, px, rm, rf, loadK);
      if (k > 0.25) drawLeaders(ctx, tg, k, px, rf);
    }
    ctx.restore();
  }

  function traceRibbon(ctx, points, width) {
    const start = points[0];
    ctx.moveTo(start.x + start.nx * width, start.y + start.ny * width);
    for (let i = 1; i < points.length; i++) {
      const p = points[i];
      ctx.lineTo(p.x + p.nx * width, p.y + p.ny * width);
    }
    for (let i = points.length - 1; i >= 0; i--) {
      const p = points[i];
      ctx.lineTo(p.x - p.nx * width, p.y - p.ny * width);
    }
    ctx.closePath();
  }

  // Cache the three static silhouettes in native paths once per strike. If zoom
  // changes mid-stroke, the same point lists can be scaled without a new path.
  const _bandWidths = [12.5, 5.2, 2.35];
  function traceChannels(path, b, width) {
    traceRibbon(path, b.main, width);
    for (let i = 0; i < b.branches.length; i++) traceRibbon(path, b.branches[i], width);
  }

  function bakeChannelBands(b) {
    if (typeof Path2D !== 'function') return null;
    const unit = Math.max(0.76, 1 / Math.max(0.15, (_api && _api.sc) || 1));
    const paths = [];
    for (let i = 0; i < _bandWidths.length; i++) {
      const path = new Path2D();
      traceChannels(path, b, _bandWidths[i] * unit);
      paths.push(path);
    }
    return { unit, paths };
  }

  function fillChannels(ctx, b, index, unit, color, alpha) {
    ctx.fillStyle = color;
    ctx.globalAlpha = alpha;
    if (b.bands && b.bands.unit === unit) {
      ctx.fill(b.bands.paths[index]);
    } else {
      ctx.beginPath();
      traceChannels(ctx, b, _bandWidths[index] * unit);
      ctx.fill();
    }
  }

  function drawReturnStroke(ctx, b, px, power, second, loadK) {
    const unit = Math.max(0.76, px);
    if (_glowSprites) {
      const top = b.main[0];
      glow(ctx, _glowSprites.boltBloom, top.x, top.y, 136, 54, 0.93 * power);
      glow(ctx, _glowSprites.plasmaCore, top.x, top.y, 48, 23, 0.77 * power);
      if (loadK >= 0.7) {
        for (let i = 5; i < b.main.length - 1; i += 6) {
          const p = b.main[i];
          glow(ctx, _glowSprites.violetGlow, p.x, p.y, 29, 35, 0.43 * power);
        }
      }
    }

    // A faint, wide scattering layer softens the outside edge of the indigo band.
    ctx.beginPath();
    ctx.moveTo(b.main[0].x, b.main[0].y);
    for (let i = 1; i < b.main.length; i++) ctx.lineTo(b.main[i].x, b.main[i].y);
    strokeCharge(ctx, '#7553ff', 20 * unit, 0.105 * power);

    ctx.beginPath();
    for (let i = 0; i < b.twigs.length; i++) traceSteps(ctx, b.twigs[i], 4, 0);
    strokeCharge(ctx, '#7b68ff', 2.35 * unit, 0.42 * power);
    strokeCharge(ctx, '#b6eaff', 0.87 * unit, 0.93 * power);

    if (second > 0) {
      ctx.beginPath();
      traceSteps(ctx, b.altBranch, 16, 0);
      strokeCharge(ctx, '#7b68ff', 7.4 * unit, 0.38 * second);
      strokeCharge(ctx, '#8ee0ff', 3.1 * unit, 0.82 * second);
      strokeCharge(ctx, '#f5fbff', 1.45 * unit, second);
    }
    fillChannels(ctx, b, 0, unit, '#4a7dff', 0.28 * power);
    fillChannels(ctx, b, 1, unit, '#8ee0ff', 0.76 * power);
    fillChannels(ctx, b, 2, unit, '#f5fbff', 0.99 * power);
  }

  function drawSurfaceDischarge(ctx, b, age, power, px, rm, rf) {
    const wave = clamp(age / 0.39, 0, 1);
    if (wave < 1 && !rm) {
      const radius = STRIKE_DMG_R * 1.35 * wave * (2 - wave);
      const alpha = (1 - wave) * (rf ? 0.36 : 0.91);
      if (_glowSprites && radius > 1) {
        glow(ctx, _glowSprites.shockHalo, b.x, b.y, radius * 1.1, radius * 1.1, alpha);
      }
      chargeRing(ctx, b.x, b.y, radius, '#91eaff', Math.max(1.15, 1.6 * px), alpha);
      chargeRing(ctx, b.x, b.y, radius * 0.84, '#947bff', Math.max(0.95, 1.25 * px), alpha * 0.88);
    }

    ctx.beginPath();
    const tick = Math.floor(age * 24);
    for (let j = 0; j < b.groundArcs.length; j++) {
      const steps = rm ? 8 : Math.min(8, age * (56 + 10 * (j % 3)));
      traceForkedArc(ctx, b.groundArcs[j], steps, rf ? 0 : b.seed + tick + j * 47);
    }
    strokeCharge(ctx, '#7566ff', Math.max(2.8, 3.8 * px), 0.46 * power);
    strokeCharge(ctx, '#abf5ff', Math.max(0.9, 1.2 * px), 0.96 * power);
  }

  function drawTargetHits(ctx, b, age, power, px, rm, rf) {
    if (!b.targets.length) return;
    const tick = rf ? 0 : Math.floor(age * 21);
    ctx.beginPath();
    for (let j = 0; j < b.targets.length; j++) {
      const t = b.targets[j];
      const x = targetX(t), y = targetY(t);
      // Follow a moving body while keeping the other end anchored in the crater.
      const dx = (x - t.x) / 8, dy = (y - t.y) / 8;
      ctx.moveTo(b.x, b.y);
      for (let i = 1; i <= 8; i++) {
        const snap = rf || i === 8 ? 0 : (hash2(b.seed + j + tick, i) - 0.5) * 3;
        ctx.lineTo(t.arc[2 * i] + dx * i + snap, t.arc[2 * i + 1] + dy * i);
      }
      // Break the cage into small arcing crowns so the body remains legible.
      for (let i = 0; i < t.cage.length; i += 2) {
        const cx = x + t.cage[i], cy = y + t.cage[i + 1];
        if (i === 0 || ((i / 2 + tick) % (t.emp ? 6 : 4)) === 0) ctx.moveTo(cx, cy);
        else ctx.lineTo(cx, cy);
      }
    }
    strokeCharge(ctx, '#545fff', Math.max(2.6, 3.2 * px), 0.48 * power);
    strokeCharge(ctx, '#b1f5ff', Math.max(0.9, 1.22 * px), 0.98 * power);

    const splash = 1 - age / 0.22;
    if (splash <= 0) return;
    ctx.beginPath();
    for (let i = 0; i < b.targets.length; i++) {
      const t = b.targets[i];
      const x = targetX(t), y = targetY(t);
      const r = t.r * (rm ? 1.16 : 1.62 - 0.92 * splash);
      if (_glowSprites) {
        const radius = t.r + 10;
        glow(ctx, _glowSprites.boltBloom, x, y, radius, radius, (rf ? 0.22 : 0.59) * splash);
      }
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, TAU);
    }
    strokeCharge(ctx, '#91eaff', Math.max(1.02, 1.36 * px), (rf ? 0.44 : 0.9) * splash);
  }

  function drawImpactCore(ctx, b, age, power, px, rf) {
    const flash = Math.max(0, 1 - age / 0.14);
    if (_glowSprites) {
      const r = 36 + power * 28;
      glow(ctx, _glowSprites.plasmaCore, b.x, b.y, r, r * 0.86, 0.89 * power);
      glow(ctx, _glowSprites.plasmaCore, b.x, b.y, 19 + 13 * flash, 17 + 9 * flash, power);
    }
    if (rf || flash <= 0) return;
    const scale = 1 - flash * 0.45;
    ctx.beginPath();
    for (let i = 0; i < b.rays.length; i += 2) {
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(b.x + b.rays[i] * scale, b.y + b.rays[i + 1] * scale);
    }
    strokeCharge(ctx, '#72ccff', Math.max(2.2, 2.75 * px), 0.54 * flash);
    strokeCharge(ctx, '#f5fbff', Math.max(0.85, 1.1 * px), flash);
  }

  function drawStrikeSparks(ctx, px, rf) {
    ctx.lineCap = 'butt';
    for (let c = 0; c < _sparkColors.length; c++) {
      ctx.beginPath();
      for (let i = 0; i < _sparkCount; i++) {
        const sp = _strikeSparks[i];
        if (sp.color !== c) continue;
        const tail = Math.min(sp.maxLife - sp.life, 0.044 * sp.life / sp.maxLife);
        ctx.moveTo(sp.x - sp.vx * tail, sp.y - sp.vy * tail);
        ctx.lineTo(sp.x, sp.y);
      }
      strokeCharge(ctx, _sparkColors[c], Math.max(0.95, px * (c === 2 ? 1.65 : 1.27)), rf ? 0.43 : 0.96);
    }
  }

  function drawLightningBolts(ctx, px, loadK) {
    if (!_bolts.length && !_sparkCount) return;
    const rf = isReducedFlash(), rm = isReducedMotion();
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash(_emptyDash);
    for (let i = 0; i < _bolts.length; i++) {
      const b = _bolts[i];
      const age = b.maxLife - b.life;
      const k = clamp(b.life / b.maxLife, 0, 1);
      const power = boltPower(b, k, rf);
      const second = !rf && b.restrike ? restrikePulse(k) : 0;
      drawSurfaceDischarge(ctx, b, age, power, px, rm, rf);
      drawTargetHits(ctx, b, age, power, px, rm, rf);
      drawReturnStroke(ctx, b, px, power, second, loadK);
      drawImpactCore(ctx, b, age, power, px, rf);
    }
    if (_sparkCount && !rm) drawStrikeSparks(ctx, px, rf);
    ctx.restore();
  }

  function drawRainAndSplashes(ctx, time, px, tier, info, loadK) {
    const rain = V2.weather.rain;
    if (rain <= 0.015) return;

    const aq = (_api && _api.AQ && _api.AQ.q) || 1;
    const hw = (info.VW * 0.5) / info.sc + 24 * px;
    const hh = (info.VH * 0.5) / info.sc + 24 * px;
    const W = hw * 2;
    const H = hh * 2;

    // 1. Expanding ground splash ripples (world space, 1 batched path)
    ctx.save();
    const wetGlow = 0.25 + 0.45 * V2.weather.wetness;
    ctx.globalAlpha = clamp(wetGlow * Math.min(1, rain * 1.4), 0, 0.85);
    ctx.strokeStyle = '#c4e2fa';
    ctx.lineWidth = Math.max(0.75, 0.95 * px);
    ctx.beginPath();
    for (let i = 0; i < MAX_SPLASHES; i++) {
      const sp = _splashes[i];
      if (!sp.active) continue;
      const k = clamp(sp.t / sp.dur, 0, 1);
      const r = sp.maxR * (0.2 + 0.8 * k);
      ctx.moveTo(sp.x + r, sp.y);
      ctx.ellipse(sp.x, sp.y, r, r * 0.62, 0, 0, TAU);
    }
    ctx.stroke();

    // 2. Multi-depth wind-angled rain streaks (precomputed Float32Array table, ZERO allocs & ZERO hash2!)
    const windSlope = (_windObj.x * _windObj.str * 0.42 + 0.16);
    const layers = tier <= 0 ? _rainLayerSpec0 : (tier === 1 ? _rainLayerSpec1 : _rainLayerSpec2);
    const scaleCount = rain * aq * (0.55 + 0.45 * loadK);
    const flashBoost = V2.weather.lightning * (isReducedFlash() ? 0.2 : 0.45);
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#c4e0fc';

    for (let li = 0; li < layers.length; li++) {
      const L = layers[li];
      const n = Math.min(RAIN_POOL, Math.round(L.n * scaleCount));
      if (n < 1) continue;
      ctx.globalAlpha = clamp((L.a + flashBoost * 0.35) * Math.min(1, rain * 1.3), 0.05, 0.82);
      ctx.lineWidth = Math.max(0.7, L.w * px);
      const streakY = L.len * px;
      const streakX = streakY * windSlope;
      const vy = L.spd * px;
      const vx = vy * windSlope;
      const tbl = _rainData[li];

      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const o = i * 3;
        const spdMul = tbl[o + 2];
        const rx = (((tbl[o] * W + time * vx * spdMul) % W) + W) % W - hw;
        const ry = (((tbl[o + 1] * H + time * vy * spdMul) % H) + H) % H - hh;
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx + streakX, ry + streakY);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawStormScreenAtmosphere(ctx, info) {
    const dark = _storm.cloudDark;
    const lit = V2.weather.lightning;
    if (dark <= 0.01 && lit <= 0.005) return;

    const VW = info.VW, VH = info.VH, dpr = info.dpr || 1;
    const rf = isReducedFlash();

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 1. Cached rolling storm cloud bank vignette (1 tiny blit instead of 2 full-screen gradients!)
    if (dark > 0.01) {
      const vig = getStormVigCanvas();
      if (vig) {
        ctx.globalAlpha = clamp(dark, 0, 1);
        ctx.drawImage(vig, 0, 0, VW, VH);
      }
    }

    // ChaosGL2 already lights wet surfaces. Keep sky fill cool and local FX dominant.
    if (!rf && lit > 0.005) {
      const cap = info.aaa ? 0.12 : 0.2;
      const a = clamp(lit * cap, 0, cap);
      if (a > 0.003) {
        ctx.globalAlpha = a;
        ctx.fillStyle = '#aacaff';
        ctx.fillRect(0, 0, VW, VH);
      }
    }

    ctx.restore();
  }

  function onDrawWorldEnd(info) {
    if (!_api || !_api.ctx || !_api.G) return;
    if (_api.paused && HazardAudio.bedRunning) {
      HazardAudio.updateAmbience(0, 0, false);
    }

    // Fast O(1) early-out when battlefield is clear of all gas & storm FX
    if (
      !_gasZones.length &&
      !_gasShells.length &&
      !_telegraphs.length &&
      !_bolts.length &&
      !_sparkCount &&
      !_scorchGlows.length &&
      _counts.masking === 0 &&
      _counts.masked === 0 &&
      V2.weather.rain <= 0.015 &&
      _storm.cloudDark <= 0.01 &&
      V2.weather.lightning <= 0.005
    ) {
      return;
    }

    const ctx = _api.ctx;
    const time = Number.isFinite(_api.G.time) ? _api.G.time : 0;
    let di = info;
    if (!hasViewport(info) || !positive(info.dpr)) {
      di = _drawInfoFallback;
      const view = hasViewport(info) ? info : _api;
      di.VW = positive(view.VW) ? view.VW : 800;
      di.VH = positive(view.VH) ? view.VH : 600;
      di.sc = positive(view.sc) ? view.sc : 1;
      di.dpr = positive(_api.dpr) ? _api.dpr : 1;
      di.aaa = !!(info && info.aaa);
    }
    const px = 1 / Math.max(0.15, di.sc);
    const tier = _api.GFX ? _api.GFX.tier : 1;
    const loadK = combatFxScale();
    syncCachedFonts(px);

    // 1. Telegraphed lightning static rings & residual scorch glow
    drawLightningTelegraphs(ctx, px, loadK);

    // 2. Incoming gas canisters & Wave 14+ tagged gas shells
    drawGasCanisterOverlays(ctx, time, px);

    // 3. Authoritative swirling toxic gas clouds
    drawGasZones(ctx, time, px, tier, loadK);

    // 4. Overhead Gas-Mask Progress Rings & Icons (always readable above clouds!)
    drawAllGasMaskIndicators(ctx, px);

    // 5. Branching cloud-to-ground lightning bolts
    drawLightningBolts(ctx, px, loadK);

    // 6. Multi-depth wind-angled rain streaks & ground splash ripples
    drawRainAndSplashes(ctx, time, px, tier, di, loadK);

    // 7. Screen-space rolling dark storm cloud vignette + lightning sky flash
    drawStormScreenAtmosphere(ctx, di);
  }

  // ==================== LIFECYCLE & RESET ====================
  function clearHazards() {
    _gasZones.length = 0;
    _gasShells.length = 0;
    _trackedGasEshots.length = 0;
    _telegraphs.length = 0;
    _bolts.length = 0;
    _sparkCount = 0;
    _scorchGlows.length = 0;
    for (let i = 0; i < MAX_SPLASHES; i++) _splashes[i].active = false;
    _splashAcc = 0;

    _gasDir.barrageT = 0;
    _gasDir.lastMortarGasAt = -99;
    _gasDir.klaxonAt = -99;
    _gasDir.zoneCountWave = 0;

    _storm.phase = 'clear';
    _storm.phaseT = 0;
    _storm.phaseDur = 0;
    _storm.eventDriven = false;
    _storm.nextAutoT = nextAutoStormDelay();
    _storm.rain = 0;
    _storm.wetness = 0;
    _storm.lightning = 0;
    _storm.cloudDark = 0;
    _windObj.str = 0;

    V2.weather.rain = 0;
    V2.weather.wetness = 0;
    V2.weather.lightning = 0;
    V2.weather.thunderActive = false;
    V2.weather.stormPhase = 'clear';
    V2.weather.gasActive = false;
    V2.weather.maskingCount = 0;

    _counts.masking = 0;
    _counts.masked = 0;
    _counts.immuneExposed = 0;
    _hadActiveMasks = false;

    _cmSeal.rallySeen = 0;
    _cmSeal.fortSeen = 0;
    _cmSeal.rallyFed = false;
    _cmSeal.fortFed = false;
    _cmSeal.sealCount = 0;

    // Cleanly reset all entity masks if a run is active
    const G = _api && _api.G;
    if (G) {
      if (Array.isArray(G.sold)) for (let i = 0; i < G.sold.length; i++) clearEntityMask(G.sold[i]);
      if (Array.isArray(G.units)) for (let i = 0; i < G.units.length; i++) clearEntityMask(G.units[i]);
      if (Array.isArray(G.aa)) for (let i = 0; i < G.aa.length; i++) clearEntityMask(G.aa[i]);
      if (G.gun) clearEntityMask(G.gun);
    }
    const amb = V2.livingBase && V2.livingBase.ambientCrew;
    if (Array.isArray(amb)) {
      for (let i = 0; i < amb.length; i++) clearEntityMask(amb[i]);
    }

    HazardAudio.updateAmbience(0, 0, false);
  }

  // ==================== HOOK LISTENERS ====================
  function onBoot(api) {
    _api = api;
    getGlowSprites();
    registerContent(api);
  }

  function onStartRun() {
    clearHazards();
    _storm.nextAutoT = nextAutoStormDelay();
  }

  function onEndRun() {
    clearHazards();
    HazardAudio.stopAmbience();
  }

  function onBgPause() {
    HazardAudio.updateAmbience(0, 0, false);
  }

  function onEvStart(k) {
    if (k === 'gas') {
      _gasDir.barrageT = 11.5;
      launchGasBarrage(_api && _api.G && _api.G.wave >= 18 ? 4 : 3);
    } else if (k === 'thunder') {
      startStorm('rising', true);
    }
  }

  function onWaveClear() {
    // End event-driven thunderstorm peak gracefully into trailing showers
    if (_storm.eventDriven && _storm.phase === 'peak') {
      setStormPhase('trailing', 7.5, false);
    }
  }

  function onPreUpdate(dt) {
    if (!_api || !_api.G || !_api.running || !Number.isFinite(dt) || dt < 0) return;
    stepGasZonesAndShells(dt);
    stepAllGasExposure(dt);
    stepStormDirector(dt);
    maybePaintHazardIntelPreview(dt);
  }

  function onUpdate() {
    if (!_api || !_api.G || !_trackedGasEshots.length) return;
    const eshots = _api.G.eshots;
    for (let i = _trackedGasEshots.length - 1; i >= 0; i--) {
      const es = _trackedGasEshots[i];
      if (!es || es._gasDetonated) {
        _trackedGasEshots.splice(i, 1);
        continue;
      }
      if (es.done) {
        es._gasDetonated = 1;
        _trackedGasEshots.splice(i, 1);
        spawnGasZone(es.tx, es.ty, { radius: es.k === 'mlrs' ? 56 : 66, life: 11.5 });
      } else if (!Array.isArray(eshots) || eshots.indexOf(es) === -1) {
        // Intercepted by APS or removed before impact: no gas released
        _trackedGasEshots.splice(i, 1);
      }
    }
  }

  // ==================== PUBLIC API & DETERMINISTIC QA HOOKS ====================
  const hazardsApi = {
    version: '2.0.0',

    /**
     * Deterministically spawn an authoritative gas cloud at (x, y) (or launch a canister if opts.shell).
     * Immediately evaluates entity exposure so tests observe masking on the very next assertion.
     */
    triggerGas(x, y, opts) {
      const o = opts || {};
      const gx = x != null ? Number(x) : 0;
      const gy = y != null ? Number(y) : 0;
      if (o.shell) {
        return launchGasCanister(gx, gy, o.delay || 0, o);
      }
      const zone = spawnGasZone(gx, gy, o);
      // Expand immediately to readable core radius if requested or default test visibility
      if (o.expand !== false) {
        zone.life = Math.max(1.0, zone.maxLife - 0.85);
        zone.r = Math.max(zone.r, zone.targetR * 0.78);
        zone.alpha = Math.max(zone.alpha, 0.88);
        zone.active = true;
      }
      stepAllGasExposure(0);
      return zone;
    },

    /**
     * Deterministically start a Real Thunderstorm (defaults to 'peak' for instant QA verification).
     */
    triggerStorm(phase) {
      startStorm(phase || 'peak', false);
      V2.weather.rain = _storm.rain;
      V2.weather.wetness = _storm.wetness;
      V2.weather.lightning = _storm.lightning;
      V2.weather.thunderActive = true;
      V2.weather.stormPhase = _storm.phase;
      // Seed immediate splash ripples so first frame screenshot shows full storm density
      if (hasViewport(_api)) {
        const hw = (_api.VW * 0.5) / _api.sc;
        const hh = (_api.VH * 0.5) / _api.sc;
        for (let i = 0; i < 20; i++) {
          const sp = _splashes[i];
          sp.active = true;
          sp.x = (hR() * 2 - 1) * hw;
          sp.y = (hR() * 2 - 1) * hh;
          sp.t = hR() * 0.22;
          sp.dur = 0.35;
          sp.maxR = 6 + hR() * 4;
        }
      }
      return this.stats();
    },

    /**
     * Deterministically trigger a cloud-to-ground lightning strike at (x, y).
     * Pass opts={ telegraph: true } to test the 0.9s ground-static warning ring before impact;
     * otherwise fires an immediate branching bolt + scorch + EMP + thunder!
     */
    triggerLightning(x, y, opts) {
      const o = opts || {};
      let tx = x, ty = y;
      if (tx == null || ty == null) {
        const pt = pickLightningTarget();
        tx = pt[0];
        ty = pt[1];
      }
      if (o.telegraph) {
        return queueLightningTelegraph(tx, ty, o.dur || TELEGRAPH_DUR);
      }
      const bolt = executeLightningStrike(tx, ty, o.seed);
      V2.weather.lightning = _storm.lightning;
      return bolt;
    },

    triggerLightningTelegraph(x, y, dur) {
      return this.triggerLightning(x, y, { telegraph: true, dur });
    },

    isPointInGas,
    isGasImmune,
    isUnitSuppressed,
    getMaskDuration,
    clearHazards,

    stats() {
      return {
        gasZones: _gasZones.length,
        gasActive: V2.weather.gasActive,
        activeCanisters: _gasShells.length,
        maskingCount: _counts.masking,
        maskedCount: _counts.masked,
        immuneExposedCount: _counts.immuneExposed,
        maskDuration: getMaskDuration(),
        stormPhase: _storm.phase,
        thunderActive: V2.weather.thunderActive,
        rain: Math.round(_storm.rain * 1000) / 1000,
        wetness: Math.round(_storm.wetness * 1000) / 1000,
        lightning: Math.round(_storm.lightning * 1000) / 1000,
        wind: {
          x: Math.round(_windObj.x * 1000) / 1000,
          y: Math.round(_windObj.y * 1000) / 1000,
          str: Math.round(_windObj.str * 1000) / 1000
        },
        activeBolts: _bolts.length,
        activeTelegraphs: _telegraphs.length,
        commanderSeals: _cmSeal.sealCount,
        reducedFlash: isReducedFlash(),
        audioReady: HazardAudio.ready
      };
    }
  };

  V2.hazards = hazardsApi;

  // Wire all hooks cleanly
  V2.on('boot', onBoot, 10);
  V2.on('startRun', onStartRun, 10);
  V2.on('endRun', onEndRun, 10);
  V2.on('bgPause', onBgPause, 10);
  V2.on('evStart', onEvStart, 10);
  V2.on('waveClear', onWaveClear, 10);
  V2.on('preUpdate', onPreUpdate, -20); // Before living-base & sim firing ticks
  V2.on('update', onUpdate, 10);
  V2.on('unitSuppressed', isUnitSuppressed, 0);
  V2.on('renderWorldAAA', pushAAALights, -10);
  V2.on('drawWorldEnd', onDrawWorldEnd, 15);
})(typeof window !== 'undefined' ? window : globalThis);
