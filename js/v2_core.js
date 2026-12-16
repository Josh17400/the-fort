/* The Fort v2.0 — Core Foundation: Plugin/Hook Registry, Graphics Tier Contract & Perf Profiler
 * Loaded right before the main game script in index.html so window.FORT_V2 and window.FORT_PERF
 * are available from boot onward. All hooks are safe no-ops when no listener is registered.
 */
(function (global) {
  'use strict';

  // ==================== GRAPHICS TIER PRESETS (v2.0) ====================
  // Tier shift from v1.x:
  //   low    (tier  0) = previous Medium (hq: false, aaa: false)
  //   medium (tier  1) = previous High   (hq: true,  aaa: false)
  //   high   (tier  2) = NEW AAA WebGL2 2.5D mode (hq: true, aaa: true)
  //   compat (tier -1) = hidden internal recovery fallback (= previous Low)
  const GFX_PRESET_V2 = {
    low:    { name: 'low',    tier: 0,  hq: false, aaa: false, dpr: 1.5,  fx: 0.65, smoke: 0.5,  lights: true,  vig: true,  lod: 1.6 },
    medium: { name: 'medium', tier: 1,  hq: true,  aaa: false, dpr: 2.25, fx: 1,    smoke: 1,    lights: true,  vig: true,  lod: 0   },
    high:   { name: 'high',   tier: 2,  hq: true,  aaa: true,  dpr: 3,    fx: 1.35, smoke: 1.25, lights: true,  vig: true,  lod: 0   },
    compat: { name: 'compat', tier: -1, hq: false, aaa: false, dpr: 1,    fx: 0.35, smoke: 0.3,  lights: false, vig: false, lod: 2.4 }
  };

  const VALID_USER_GFX = ['high', 'medium', 'low'];

  /**
   * Migrates pre-v2 saves (S.set.gfxv < 2) so existing players preserve their exact v1 performance:
   *   old low    -> low
   *   old medium -> low
   *   old high   -> medium
   * Brand-new installs (no prior progress and no pre-v2 gfx setting) default to 'high' (new AAA tier).
   * Returns true if the save was modified by migration.
   */
  function migrateGfx(saveObj, rawSet) {
    if (!saveObj || typeof saveObj !== 'object') return false;
    if (!saveObj.set || typeof saveObj.set !== 'object') saveObj.set = {};
    const raw = rawSet && typeof rawSet === 'object' ? rawSet : {};
    const prevVer = raw.gfxv | 0;
    const rawGfx = typeof raw.gfx === 'string' ? raw.gfx : null;
    const isExisting =
      (saveObj.best | 0) > 0 ||
      (saveObj.runs | 0) > 0 ||
      (saveObj.tkills | 0) > 0 ||
      (saveObj.lv && Object.keys(saveObj.lv).length > 0) ||
      !!rawGfx;

    if (prevVer >= 2) {
      if (!VALID_USER_GFX.includes(saveObj.set.gfx)) saveObj.set.gfx = 'high';
      saveObj.set.gfxv = 2;
      return false;
    }

    if (!isExisting) {
      saveObj.set.gfx = 'high';
      saveObj.set.gfxv = 2;
      return false;
    }

    // Existing pre-v2 player save: shift down one tier to preserve exact v1 perf profile.
    if (rawGfx === 'low' || rawGfx === 'medium') {
      saveObj.set.gfx = 'low';
    } else {
      // Old 'high' (or unset on a v1 save, where v1 default was 'high') -> new 'medium'
      saveObj.set.gfx = 'medium';
    }
    saveObj.set.gfxv = 2;
    return true;
  }

  // ==================== ROLLING PERFORMANCE PROFILER ====================
  const PERF_WIN = 120;
  const _ft = new Float64Array(PERF_WIN);
  const _st = new Float64Array(PERF_WIN);
  const _dt = new Float64Array(PERF_WIN);
  const _sorted = new Float64Array(PERF_WIN);
  let _idx = 0, _count = 0, _lastNow = 0, _lastHudAt = 0, _lastStatsAt = 0;
  let _hudEl = null, _hudEnabled = false;
  let _lastAAA = false, _totalFrames = 0;

  function quantile(arr, n, q) {
    if (!n) return 0;
    for (let i = 0; i < n; i++) _sorted[i] = arr[i];
    // Insertion sort on <=120 floats is fast and allocates zero garbage
    for (let i = 1; i < n; i++) {
      const v = _sorted[i];
      let j = i - 1;
      while (j >= 0 && _sorted[j] > v) {
        _sorted[j + 1] = _sorted[j];
        j--;
      }
      _sorted[j + 1] = v;
    }
    const pos = Math.min(n - 1, Math.max(0, Math.floor((n - 1) * q)));
    return _sorted[pos];
  }

  function round2(v) { return Math.round(v * 100) / 100; }

  const FORT_PERF = {
    p50: 0,
    p95: 0,
    p99: 0,
    simMs: 0,
    drawMs: 0,
    fps: 0,
    aaa: false,
    frames: 0,
    cgl: null,

    reset() {
      _idx = 0;
      _count = 0;
      _lastNow = 0;
      _totalFrames = 0;
      this.p50 = this.p95 = this.p99 = this.simMs = this.drawMs = this.fps = 0;
      this.frames = 0;
    },

    frame(now) {
      if (_lastNow > 0) {
        const delta = now - _lastNow;
        if (delta > 0 && delta < 500) {
          _ft[_idx] = delta;
          _idx = (_idx + 1) % PERF_WIN;
          if (_count < PERF_WIN) _count++;
          _totalFrames++;
          this.frames = _totalFrames;
        }
      }
      _lastNow = now;
    },

    sim(ms) {
      const slot = (_idx + PERF_WIN - 1) % PERF_WIN;
      _st[slot] = ms >= 0 ? ms : 0;
    },

    draw(ms, isAAARender) {
      const slot = (_idx + PERF_WIN - 1) % PERF_WIN;
      _dt[slot] = ms >= 0 ? ms : 0;
      _lastAAA = !!isAAARender;
      this.aaa = _lastAAA;
      const now = performance.now();
      if (now - _lastStatsAt >= 250) {
        _lastStatsAt = now;
        this.stats();
      }
      if (_hudEnabled && now - _lastHudAt >= 250) {
        _lastHudAt = now;
        this._renderHud();
      }
    },

    stats() {
      const n = _count;
      let sumF = 0, sumS = 0, sumD = 0;
      for (let i = 0; i < n; i++) {
        sumF += _ft[i];
        sumS += _st[i];
        sumD += _dt[i];
      }
      const meanF = n ? sumF / n : 0;
      this.p50 = round2(quantile(_ft, n, 0.50));
      this.p95 = round2(quantile(_ft, n, 0.95));
      this.p99 = round2(quantile(_ft, n, 0.99));
      this.simMs = round2(n ? sumS / n : 0);
      this.drawMs = round2(n ? sumD / n : 0);
      this.fps = meanF > 0 ? Math.round((1000 / meanF) * 10) / 10 : 0;
      this.aaa = _lastAAA;
      this.frames = _totalFrames;

      let cglStats = null;
      const api = global.FORT_V2 && global.FORT_V2.api;
      if (global.FORT_V2 && global.FORT_V2.chaosgl2 && typeof global.FORT_V2.chaosgl2.stats === 'function') {
        try { cglStats = global.FORT_V2.chaosgl2.stats(); } catch (_) {}
      } else if (api && api.CGL && typeof api.CGL.status === 'function') {
        try { cglStats = api.CGL.status(); } catch (_) {}
      }
      this.cgl = cglStats;

      return {
        fps: this.fps,
        p50: this.p50,
        p95: this.p95,
        p99: this.p99,
        simMs: this.simMs,
        drawMs: this.drawMs,
        aaa: this.aaa,
        tier: api && api.GFX ? api.GFX.tier : null,
        preset: api && api.GFX ? api.GFX.name : null,
        frames: this.frames,
        cgl: this.cgl
      };
    },

    showHud(on) {
      _hudEnabled = !!on;
      if (!_hudEnabled && _hudEl) {
        _hudEl.remove();
        _hudEl = null;
      } else if (_hudEnabled) {
        this._renderHud();
      }
    },

    _renderHud() {
      if (typeof document === 'undefined' || !document.body) return;
      if (!_hudEl) {
        _hudEl = document.createElement('div');
        _hudEl.id = 'fortPerfHud';
        _hudEl.style.cssText =
          'position:fixed;left:8px;top:8px;z-index:9990;pointer-events:none;' +
          'background:rgba(10,14,10,.82);color:#cfe8a8;border:1px solid rgba(180,210,140,.32);' +
          'border-radius:6px;padding:4px 7px;font:600 11px/1.35 ui-monospace,SFMono-Regular,Menlo,monospace;' +
          'white-space:pre;text-shadow:0 1px 1px #000';
        document.body.appendChild(_hudEl);
      }
      const st = this.stats();
      const cgl = st.cgl;
      const cglLine = cgl
        ? (cgl.mode
            ? `GL:${cgl.mode} dc:${cgl.draws ?? 0} inst:${cgl.inst ?? 0} lt:${cgl.lights ?? 0} rb:${cgl.readbacks ?? 0}`
            : `CGL:${cgl.ok ? 'v' + cgl.webgl : cgl.why} dc:${(cgl.last && cgl.last.draws) || 0}`)
        : 'GL:2d';
      _hudEl.textContent =
        `FPS ${st.fps.toFixed(1)} | p50 ${st.p50} p95 ${st.p95} p99 ${st.p99}ms\n` +
        `sim ${st.simMs}ms draw ${st.drawMs}ms | ${(st.preset || '?').toUpperCase()}(T${st.tier ?? '?'})${st.aaa ? ' AAA' : ''}\n` +
        cglLine;
    }
  };

  try {
    if (typeof location !== 'undefined' && /[?&]perf=1\b/.test(location.search)) {
      _hudEnabled = true;
    }
  } catch (_) {}

  // ==================== HOOK BUS & PLUGIN REGISTRY ====================
  const _errCounts = Object.create(null);

  function reportHookError(hookName, err) {
    _errCounts[hookName] = (_errCounts[hookName] || 0) + 1;
    if (_errCounts[hookName] <= 5) {
      try {
        console.warn('[FORT_V2:' + hookName + ']', err);
      } catch (_) {}
    }
  }

  const hooks = Object.create(null);
  const overrides = Object.create(null);
  const api = {};

  const FORT_V2 = {
    version: '2.0.0',
    hooks,
    overrides,
    api,
    perf: FORT_PERF,
    GFX_PRESET: GFX_PRESET_V2,
    migrateGfx,

    // Shared cross-module slots (populated by v2_*.js modules)
    anim: null,
    input: null,
    livingBase: null,
    chaosgl2: null,
    ui: null,
    balance: null,
    hazards: null,
    expansion: null,
    models: null,
    emplacements: null,
    infantry: null,
    bosses: null,
    baseOps: null,
    superw: null,
    superwModels: null,
    superwUI: null,

    // Shared weather/hazard telemetry (read by chaosgl2 & anim; driven by Wave 2 hazards)
    weather: {
      rain: 0,
      wind: 0,
      wetness: 0,
      lightning: 0,
      gasZones: []
    },

    // Internal runtime state flags
    booted: false,
    inputOwnsTouch: false,
    _aaaFallback: false,
    _aaaFallbackReason: '',
    _compatMode: false,
    _compatReason: '',

    /**
     * Register a hook listener. Lower prio runs first (default 0).
     * Returns an unsubscribe function.
     */
    on(name, fn, prio) {
      if (typeof name !== 'string' || typeof fn !== 'function') return function () {};
      const list = hooks[name] || (hooks[name] = []);
      const entry = { fn, prio: prio || 0 };
      list.push(entry);
      if (list.length > 1) list.sort((a, b) => a.prio - b.prio);
      if (name === 'boot' && this.booted) {
        try { fn(api); } catch (e) { reportHookError('boot', e); }
      }
      return () => this.off(name, fn);
    },

    off(name, fn) {
      const list = hooks[name];
      if (!list) return;
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i].fn === fn) list.splice(i, 1);
      }
    },

    once(name, fn, prio) {
      const self = this;
      function wrapped() {
        self.off(name, wrapped);
        return fn.apply(this, arguments);
      }
      return this.on(name, wrapped, prio);
    },

    has(name) {
      const list = hooks[name];
      return !!(list && list.length > 0);
    },

    emit(name) {
      const list = hooks[name];
      if (!list || !list.length) return;
      const argc = arguments.length - 1;
      const a0 = arguments[1], a1 = arguments[2], a2 = arguments[3], a3 = arguments[4],
        a4 = arguments[5], a5 = arguments[6], a6 = arguments[7], a7 = arguments[8];
      let rest = null;
      if (argc > 8) {
        rest = new Array(argc);
        for (let k = 0; k < argc; k++) rest[k] = arguments[k + 1];
      }
      for (let i = 0; i < list.length; i++) {
        try {
          const fn = list[i].fn;
          if (argc === 0) fn();
          else if (argc === 1) fn(a0);
          else if (argc === 2) fn(a0, a1);
          else if (argc === 3) fn(a0, a1, a2);
          else if (argc === 4) fn(a0, a1, a2, a3);
          else if (argc === 5) fn(a0, a1, a2, a3, a4);
          else if (argc === 6) fn(a0, a1, a2, a3, a4, a5);
          else if (argc === 7) fn(a0, a1, a2, a3, a4, a5, a6);
          else if (argc === 8) fn(a0, a1, a2, a3, a4, a5, a6, a7);
          else fn.apply(null, rest);
        } catch (err) {
          reportHookError(name, err);
        }
      }
    },

    /**
     * Exclusive/override hook dispatch. Calls listeners in priority order; returns
     * the first truthy result (short-circuiting remaining listeners) or false.
     */
    claim(name) {
      const list = hooks[name];
      if (!list || !list.length) return false;
      const argc = arguments.length - 1;
      const a0 = arguments[1], a1 = arguments[2], a2 = arguments[3], a3 = arguments[4],
        a4 = arguments[5], a5 = arguments[6], a6 = arguments[7], a7 = arguments[8];
      let rest = null;
      if (argc > 8) {
        rest = new Array(argc);
        for (let k = 0; k < argc; k++) rest[k] = arguments[k + 1];
      }
      for (let i = 0; i < list.length; i++) {
        try {
          const fn = list[i].fn;
          let res;
          if (argc === 0) res = fn();
          else if (argc === 1) res = fn(a0);
          else if (argc === 2) res = fn(a0, a1);
          else if (argc === 3) res = fn(a0, a1, a2);
          else if (argc === 4) res = fn(a0, a1, a2, a3);
          else if (argc === 5) res = fn(a0, a1, a2, a3, a4);
          else if (argc === 6) res = fn(a0, a1, a2, a3, a4, a5);
          else if (argc === 7) res = fn(a0, a1, a2, a3, a4, a5, a6);
          else if (argc === 8) res = fn(a0, a1, a2, a3, a4, a5, a6, a7);
          else res = fn.apply(null, rest);
          if (res) return res;
        } catch (err) {
          reportHookError(name, err);
        }
      }
      return false;
    },

    /**
     * Register a named value/curve override (e.g. 'wallHalfAt', 'squadVisCount', 'costOf').
     * fn receives (fallbackValue, ...args) and returns the overridden value (or undefined to keep fallback).
     * Passing null/undefined clears the override. Returns an unregister function.
     */
    override(key, fn) {
      if (typeof key !== 'string') return function () {};
      if (fn == null) {
        delete overrides[key];
        return function () {};
      }
      overrides[key] = fn;
      return () => {
        if (overrides[key] === fn) delete overrides[key];
      };
    },

    /**
     * Evaluate a named override if registered, otherwise return fallback.
     */
    val(key, fallback) {
      const ov = overrides[key];
      if (ov === undefined) return fallback;
      if (typeof ov !== 'function') return ov;
      try {
        const argc = arguments.length - 2;
        let res;
        if (argc <= 0) res = ov(fallback);
        else if (argc === 1) res = ov(fallback, arguments[2]);
        else if (argc === 2) res = ov(fallback, arguments[2], arguments[3]);
        else if (argc === 3) res = ov(fallback, arguments[2], arguments[3], arguments[4]);
        else if (argc === 4) res = ov(fallback, arguments[2], arguments[3], arguments[4], arguments[5]);
        else if (argc === 5) res = ov(fallback, arguments[2], arguments[3], arguments[4], arguments[5], arguments[6]);
        else {
          const rest = new Array(argc + 1);
          rest[0] = fallback;
          for (let k = 0; k < argc; k++) rest[k + 1] = arguments[k + 2];
          res = ov.apply(null, rest);
        }
        return res !== undefined ? res : fallback;
      } catch (err) {
        reportHookError('val:' + key, err);
        return fallback;
      }
    },

    /**
     * Called once from index.html to bind live getters/functions to FORT_V2.api.
     */
    _bindApi(descriptors) {
      if (!descriptors || typeof descriptors !== 'object') return;
      Object.defineProperties(api, descriptors);
    },

    /**
     * Called once after index.html and Wave 1 scripts have loaded.
     */
    boot() {
      if (this.booted) return;
      this.booted = true;
      this.emit('boot', api);
      if (_hudEnabled) FORT_PERF._renderHud();
    },

    /**
     * Graceful WebGL2 AAA runtime fallback (drops to Medium Canvas2D without modifying S.set.gfx).
     */
    setAAAFallback(active, reason) {
      const next = !!active;
      const changed = next !== this._aaaFallback;
      this._aaaFallback = next;
      this._aaaFallbackReason = next ? String(reason || 'webgl2-unavailable') : '';
      if (changed && typeof api.applyGfx === 'function') {
        api.applyGfx();
      }
      if (changed) this.emit('aaaFallback', next, this._aaaFallbackReason);
    },

    /**
     * Internal compatibility recovery path (= old Low preset) for severe rendering failure.
     */
    setCompatMode(active, reason) {
      const next = !!active;
      const changed = next !== this._compatMode;
      this._compatMode = next;
      this._compatReason = next ? String(reason || 'compat-recovery') : '';
      if (changed && typeof api.applyGfx === 'function') {
        api.applyGfx();
      }
      if (changed) this.emit('compatMode', next, this._compatReason);
    }
  };

  global.FORT_PERF = FORT_PERF;
  global.FORT_V2 = FORT_V2;
})(typeof window !== 'undefined' ? window : globalThis);
