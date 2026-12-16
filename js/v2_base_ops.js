/* The Fort v2.0 — Base Operations: Med Bay, Engineering Bay & Manual Missile Silo
 * Exclusive owner: base-ops
 *
 * Deliverables (window.FORT_V2.baseOps):
 * 1. Med Bay Building + Squad Casualties & Animated Medics Rescue Loop
 *    - Opens inside NW courtyard once L('walls') >= 3 && (L('medic') >= 1 || L('squad') >= 1).
 *    - Concrete bunker roof, glowing Red Cross helipad/triage sign, spinning HVAC fan,
 *      animated sliding bay doors, triage healing bar, and progress-scaled destructible HP.
 *    - Player Commander G.sold[0] is 100% IMMUNE and can NEVER go down.
 *    - Squad soldiers (G.sold[1..]) take splash damage on baseImpact, go down (_down = true,
 *      suppressed via unitSuppressed), and 1-4 animated Medics sprint out, pick them up on a
 *      visible stretcher, carry them into the Med Bay, heal them (~5.5s -> ~2.2s), and send
 *      them right back to the fight. Slow ~14s fallback self-recovery if Med Bay is destroyed.
 * 2. Engineering Bay Building + Interior Equipment Destruction & Animated Engineers Repair Loop
 *    - Opens inside NE courtyard once L('walls') >= 3 && (L('repair') >= 1 || any interior equip).
 *    - Corrugated industrial workshop roof, amber gear/wrench emblem, hazard chevron threshold,
 *      sliding welding bay doors, and progress-scaled destructible HP.
 *    - Interior emplacements (turret, arty, sniper, aagun, sam, mlaunch, tesla) take real HP
 *      damage on baseImpact, smoke under 50%, and go DOWN/DISABLED at 0 HP (unitSuppressed).
 *    - 1-4 animated Engineers rush out with amber hardhats & welding torches, kneel and weld
 *      with bright blue-white arc sparks + repair progress ring (~6s -> ~2.5s), bringing
 *      equipment back online with a crisp clank/chime. Slow ~25s field jury-rig if bay falls.
 * 3. Manual Missile Silo Controller (#v2SiloWrap / #siloBtn / #siloModeBtn):
 *    - Visible whenever L('silo') >= 1 in battle; charge ring, cooldown countdown, glowing
 *      crimson-gold READY/FIRE! pulse, and compact AUTO/MAN toggle pip.
 *    - AUTO mode opens a 5.0s manual-target window when charged before auto-firing; MAN mode
 *      holds ready indefinitely until target selection; tapping while cooling down queues a drop.
 *    - Integrates with v2_input.js ARMED_SILO pointer arbitration + desktop capture click & X/Esc.
 */
(function (global) {
  'use strict';

  const V2 = global.FORT_V2;
  if (!V2) return;

  // ==================== CONSTANTS ====================
  const TAU = Math.PI * 2;
  const SILO_AUTO_WINDOW = 5.0;
  const SELF_REVIVE_NO_BAY = 14.0;
  const SELF_REVIVE_EJECTED = 6.5;
  const JURY_RIG_NO_BAY = 25.0;
  const MEDIC_SPRINT_SPD = 88;
  const MEDIC_CARRY_SPD = 64;
  const ENG_SPRINT_SPD = 86;
  const EQUIP_KINDS = Object.freeze({
    turret: 'MG NEST',
    arty: 'ARTILLERY',
    sniper: 'SNIPER TOWER',
    aagun: 'AA GUN',
    sam: 'SAM SITE',
    mlaunch: 'MISSILE LAUNCHER',
    tesla: 'POINT DEFENSE'
  });
  // Era kit palettes matching v2_models_infantry.js (eraColors / coveredHelm / poweredHelm)
  const _KIT_BODY = ['#6d6f4b', '#5b7132', '#77744c', '#44533a', '#3b3f44', '#23262a'];
  const _KIT_HELM = ['#687048', '#6b8040', '#807853', '#506342', '#3a4149', '#252a30'];

  // ==================== MODULE STATE ====================
  const MAX_WELD_SPARKS = 64;
  const MAX_ONLINE_RINGS = 12;
  const MAX_IMPACT_ECHOES = 12;
  const _DASH_OFFLINE = [3.2, 2.8];
  const _DASH_EMPTY = [];
  const _dash2 = [8, 6];
  const _equipBuf = [];
  const _visEnemyBuf = [];
  const _pickOut = { target: null, kind: null };

  let _api = null;
  let _booted = false;
  let _physDrawn = false;
  let _lastPh = 0;
  let _sigWl = -1, _sigMl = -1, _sigRl = -1, _sigWantMed = -1, _sigWantEng = -1, _sigPhI = -1;
  let _lastWaveCleared = 0;
  let _lastDownFeedT = -99;
  let _lastEquipFeedT = -99;
  let _uiSyncAccum = 0;
  let _lastDomKey = '';

  // Pre-allocated zero-GC transient FX pools
  const _weldSparks = new Array(MAX_WELD_SPARKS);
  for (let i = 0; i < MAX_WELD_SPARKS; i++) _weldSparks[i] = { x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 0.35, hot: false };
  let _weldSparkN = 0;

  const _onlineRings = new Array(MAX_ONLINE_RINGS);
  for (let i = 0; i < MAX_ONLINE_RINGS; i++) _onlineRings[i] = { x: 0, y: 0, r: 10, t: 0, dur: 0.65, col: '110,235,255' };
  let _onlineRingN = 0;

  const _impactEchoes = new Array(MAX_IMPACT_ECHOES);
  for (let i = 0; i < MAX_IMPACT_ECHOES; i++) _impactEchoes[i] = { x: 0, y: 0, r: 30, t: 0, dur: 0.42 };
  let _impactEchoN = 0;

  // High-DPI static bay caches & welding glow sprite (0 steady-state cache misses)
  let _medBaySpr = null;
  let _engBaySpr = null;
  let _weldGlowSpr = null;
  let _bayCacheMisses = 0;

  const _medBay = {
    k: 'medbay',
    built: false,
    destroyed: false,
    x: 0,
    y: 0,
    w: 24,
    h: 18,
    r: 17,
    doorX: 0,
    doorY: 0,
    hp: 0,
    maxHp: 0,
    warned50: false,
    doorOpen: 0,
    fanPhase: 0,
    smokeT: 0,
    hitFlash: 0
  };

  const _engBay = {
    k: 'engbay',
    built: false,
    destroyed: false,
    x: 0,
    y: 0,
    w: 24,
    h: 18,
    r: 17,
    doorX: 0,
    doorY: 0,
    hp: 0,
    maxHp: 0,
    warned50: false,
    doorOpen: 0,
    smokeT: 0,
    hitFlash: 0
  };

  const _BAYS = [_medBay, _engBay];

  let _medics = [];
  let _engineers = [];

  const _silo = {
    mode: 'auto',          // 'auto' | 'man'
    armed: false,
    ready: false,
    windowActive: false,
    windowLeft: 0,
    cdLeft: 0,
    cdMax: 28,
    queued: null,          // { x, y }
    launches: 0,
    manualLaunches: 0,
    lastAimX: 0,
    lastAimY: -120
  };

  // DOM refs
  let _siloWrap = null;
  let _siloBtn = null;
  let _siloCdn = null;
  let _siloTxt = null;
  let _siloModeBtn = null;

  // ==================== HELPERS ====================
  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function wrapAngle(a) {
    while (a > Math.PI) a -= TAU;
    while (a < -Math.PI) a += TAU;
    return a;
  }

  function turnToward(cur, target, maxStep) {
    const d = wrapAngle(target - cur);
    if (Math.abs(d) <= maxStep) return target;
    return cur + (d > 0 ? maxStep : -maxStep);
  }

  function isTypingTarget(el) {
    if (!el || el === document.body || el === document.documentElement) return false;
    const tag = el.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    return !!el.isContentEditable;
  }

  function isModalOpen() {
    if (typeof document === 'undefined') return false;
    const ov = document.getElementById('overlay');
    if (ov && ov.classList.contains('on')) return true;
    const st = document.getElementById('settings');
    if (st && st.classList.contains('on')) return true;
    const pk = document.getElementById('perkModal');
    if (pk && pk.classList.contains('on')) return true;
    return !!document.querySelector('.modal.on');
  }

  function isBattleActive() {
    if (!_api) return false;
    const G = _api.G;
    if (!_api.running || _api.paused || !G || G.choosing || G.over) return false;
    if (isModalOpen()) return false;
    return true;
  }

  function getL(id) {
    return (_api && _api.L) ? (_api.L(id) | 0) : 0;
  }

  function getStructHp(kind) {
    if (V2.balance && typeof V2.balance.structHp === 'function') {
      const v = V2.balance.structHp(kind);
      if (v > 0) return v;
    }
    // Clean progress-scaled fallback if v2_balance.js hasn't registered structHp
    const G = _api && _api.G;
    const w = (G && G.wave) || 1;
    const wMax = (G && G.wallMax > 0) ? G.wallMax : Math.max(2500, w * 400);
    const hard = 1 + Math.min(1.4, getL('darmor') * 0.06);
    switch (kind) {
      case 'medbay': return Math.round(Math.max(450, wMax * 0.14) * hard);
      case 'engbay': return Math.round(Math.max(500, wMax * 0.16) * hard);
      case 'turret':
      case 'sniper':
      case 'aagun': return Math.round(Math.max(240, wMax * 0.055) * hard);
      case 'arty':
      case 'sam':
      case 'mlaunch':
      case 'tesla': return Math.round(Math.max(300, wMax * 0.075) * hard);
      case 'soldier': {
        const pHp = (G && G.maxHp > 0) ? G.maxHp : 100;
        return Math.round(Math.max(60, Math.max(pHp * 0.55, wMax * 0.028)));
      }
      default: return Math.round(Math.max(260, wMax * 0.06) * hard);
    }
  }

  function getDesiredMedicCount() {
    if (!_medBay.built || _medBay.destroyed) return 0;
    const ml = getL('medic');
    if (V2.balance && typeof V2.balance.medicCrewCount === 'function') {
      return clamp(V2.balance.medicCrewCount(Math.max(1, ml)), 1, 4);
    }
    return clamp(1 + Math.floor(Math.max(0, ml - 1) / 5), 1, 4);
  }

  function getDesiredEngineerCount() {
    if (!_engBay.built || _engBay.destroyed) return 0;
    const rl = getL('repair');
    if (V2.balance && typeof V2.balance.engineerCrewCount === 'function') {
      return clamp(V2.balance.engineerCrewCount(Math.max(1, rl)), 1, 4);
    }
    return clamp(1 + Math.floor(Math.max(0, rl - 1) / 4), 1, 4);
  }

  function getHealDuration() {
    const ml = getL('medic');
    return clamp(5.5 - Math.max(0, ml - 1) * 0.22, 2.2, 5.5);
  }

  function getRepairDuration() {
    const rl = getL('repair');
    return clamp(6.0 - Math.max(0, rl - 1) * 0.24, 2.5, 6.0);
  }

  function isCommander(s) {
    if (!s) return false;
    if (s.main) return true;
    const G = _api && _api.G;
    return !!(G && G.sold && G.sold[0] === s);
  }

  function safeFeed(text, col, icon, shortTxt) {
    if (_api && typeof _api.feed === 'function') {
      try { _api.feed(text, col || '', icon || '', shortTxt || text); } catch (_) {}
    }
  }

  function safeTone(freq, dur, type, delay, vol) {
    if (_api && typeof _api.tone === 'function') {
      try { _api.tone(freq, dur, type || 'triangle', delay || 0, vol || 0.045); } catch (_) {}
    }
  }

  function safePuff(x, y, n, sz, life, col, spd, a) {
    if (_api && typeof _api.puff === 'function') {
      try { _api.puff(x, y, n, sz, life, col, spd, a); } catch (_) {}
    }
  }

  function safeSpark(x, y, n, spd, cols, life, sz) {
    if (_api && typeof _api.spark === 'function') {
      try { _api.spark(x, y, n, spd, cols, life, sz); } catch (_) {}
    }
  }

  function safeLight(x, y, r, col, dur) {
    if (_api && typeof _api.light === 'function') {
      try { _api.light(x, y, r, col, dur); } catch (_) {}
    }
  }

  function safeFloat(x, y, txt, col, sz) {
    if (_api && typeof _api.float === 'function') {
      try { _api.float(x, y, txt, col, sz || 11); } catch (_) {}
    }
  }

  // ==================== TRACKED INTERIOR EQUIPMENT ====================
  // Zero-alloc: fills & returns module-level _equipBuf (callers iterate synchronously)
  function collectInteriorEquipment(G) {
    _equipBuf.length = 0;
    if (!G) return _equipBuf;
    if (G.gun && getL('arty') > 0) {
      G.gun._boKind = 'arty';
      G.gun._boR = 14;
      _equipBuf.push(G.gun);
    }
    if (G.units) {
      for (let i = 0; i < G.units.length; i++) {
        const u = G.units[i];
        if (!u) continue;
        if (u.k === 'turret' || u.k === 'sniper' || u.k === 'tesla') {
          u._boKind = u.k;
          u._boR = u.k === 'turret' ? 9 : 11.5;
          _equipBuf.push(u);
        }
      }
    }
    if (G.aa) {
      for (let i = 0; i < G.aa.length; i++) {
        const u = G.aa[i];
        if (!u) continue;
        if (u.k === 'aagun' || u.k === 'sam') {
          u._boKind = u.k;
          u._boR = u.k === 'sam' ? 11.5 : 9.5;
          _equipBuf.push(u);
        }
      }
    }
    if (G.air) {
      for (let i = 0; i < G.air.length; i++) {
        const u = G.air[i];
        if (!u) continue;
        if (u.k === 'mlaunch') {
          u._boKind = 'mlaunch';
          u._boR = 12;
          _equipBuf.push(u);
        }
      }
    }
    return _equipBuf;
  }

  function fillVisibleEnemies(G) {
    _visEnemyBuf.length = 0;
    if (!G || !G.enemies || !_api || !_api.visible) return _visEnemyBuf;
    const list = G.enemies;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e && !e.dead && _api.visible(e)) _visEnemyBuf.push(e);
    }
    return _visEnemyBuf;
  }

  function getHeavyLoadMul(G) {
    const n = (G && G.enemies) ? G.enemies.length : 0;
    return n > 75 ? 1.85 : n > 45 ? 1.35 : 1.0;
  }

  function pushOnlineRing(x, y, r, dur, col) {
    const slot = _onlineRingN < MAX_ONLINE_RINGS ? _onlineRings[_onlineRingN++] : _onlineRings[0];
    slot.x = x; slot.y = y; slot.r = r; slot.t = 0; slot.dur = dur; slot.col = col;
  }

  function pushImpactEcho(x, y, r, dur) {
    const slot = _impactEchoN < MAX_IMPACT_ECHOES ? _impactEchoes[_impactEchoN++] : _impactEchoes[0];
    slot.x = x; slot.y = y; slot.r = r; slot.t = 0; slot.dur = dur;
  }

  function pushWeldSpark(x, y, vx, vy, life, max, hot) {
    if (_weldSparkN >= MAX_WELD_SPARKS) return;
    const p = _weldSparks[_weldSparkN++];
    p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.life = life; p.max = max; p.hot = hot;
  }

  function ensureEquipmentHp(u) {
    if (!u || !u._boKind) return;
    if (!(u._boMaxHp > 0)) {
      const mx = getStructHp(u._boKind);
      u._boMaxHp = mx;
      u._boHp = mx;
      u._boDown = false;
      u._boJuryT = 0;
      u._boRepairProg = 0;
      u._boEngId = null;
      u._boSmokeT = 0;
      u._boSparkT = 0;
      u._boHitFlash = 0;
      u._boOnlineFlash = 0;
    }
  }

  function ensureSoldierHp(s) {
    if (!s || isCommander(s)) {
      // HARD RULE: Player Commander G.sold[0] is ALWAYS immune and standing
      if (s) {
        s._down = false;
        s._inMedBay = false;
        s._carriedBy = null;
      }
      return;
    }
    if (!(s._boMaxHp > 0)) {
      const mx = getStructHp('soldier');
      s._boMaxHp = mx;
      s._boHp = mx;
      s._down = false;
      s._inMedBay = false;
      s._carriedBy = null;
      s._downT = 0;
      s._healT = 0;
      s._healDur = getHealDuration();
      s._selfReviveDur = SELF_REVIVE_NO_BAY;
      s._healedFlash = 0;
    }
  }

  // ==================== BAYS PLACEMENT & LIFECYCLE ====================
  function syncBays(G, forceRebuild) {
    if (!G || !_api) return;
    const wl = getL('walls');
    const ml = getL('medic');
    const sl = getL('squad');
    const rl = getL('repair');
    const ph = _api.fortHalf ? _api.fortHalf() : 40;
    const equip = collectInteriorEquipment(G);

    const wantMed = (wl >= 3 && (ml >= 1 || sl >= 1)) ? 1 : 0;
    const wantEng = (wl >= 3 && (rl >= 1 || equip.length > 0)) ? 1 : 0;
    const phI = Math.round(ph);

    // Ensure every tracked soldier & equipment has HP initialized
    if (G.sold) {
      for (let i = 0; i < G.sold.length; i++) ensureSoldierHp(G.sold[i]);
    }
    for (let i = 0; i < equip.length; i++) ensureEquipmentHp(equip[i]);

    if (!forceRebuild &&
        wl === _sigWl && ml === _sigMl && rl === _sigRl &&
        wantMed === _sigWantMed && wantEng === _sigWantEng && phI === _sigPhI) {
      return;
    }
    _sigWl = wl; _sigMl = ml; _sigRl = rl;
    _sigWantMed = wantMed; _sigWantEng = wantEng; _sigPhI = phI;
    _lastPh = ph;

    const w = clamp(ph * 0.23, 18, 34);
    const h = clamp(ph * 0.17, 14, 25);
    const colR = Math.hypot(w * 0.5, h * 0.5) + 3;
    const wt = (_api.wallThick ? _api.wallThick() : 6);
    const maxCoordX = Math.max(18, ph - wt - w * 0.5 - 5);
    const maxCoordY = Math.max(18, ph - wt - h * 0.5 - 5);
    const bx = Math.min(ph * 0.66, maxCoordX);
    const by = Math.min(ph * 0.66, maxCoordY);

    const wasMed = _medBay.built;
    const wasEng = _engBay.built;

    // Med Bay: Bottom-Left interior corner, door facing NORTH inward toward courtyard
    _medBay.built = !!wantMed;
    _medBay.x = -bx;
    _medBay.y = by;
    _medBay.w = w;
    _medBay.h = h;
    _medBay.r = colR;
    _medBay.doorX = _medBay.x;
    _medBay.doorY = _medBay.y - h * 0.5 - 4;

    if (wantMed && !wasMed && !_medBay.destroyed) {
      const mx = getStructHp('medbay');
      _medBay.maxHp = mx;
      _medBay.hp = mx;
      _medBay.warned50 = false;
    }

    // Engineering Bay: Bottom-Right interior corner, door facing NORTH inward toward courtyard
    _engBay.built = !!wantEng;
    _engBay.x = bx;
    _engBay.y = by;
    _engBay.w = w;
    _engBay.h = h;
    _engBay.r = colR;
    _engBay.doorX = _engBay.x;
    _engBay.doorY = _engBay.y - h * 0.5 - 4;

    if (wantEng && !wasEng && !_engBay.destroyed) {
      const mx = getStructHp('engbay');
      _engBay.maxHp = mx;
      _engBay.hp = mx;
      _engBay.warned50 = false;
    }

    syncCrewRosters();

    // Inform living-base so Commander & squad route cleanly around the new bays
    if (V2.livingBase && typeof V2.livingBase.rebuild === 'function') {
      try { V2.livingBase.rebuild(); } catch (_) {}
    }
  }

  function makeMedic(idx) {
    return {
      id: 'med_' + idx,
      idx,
      state: 'idle',         // 'idle' | 'to_patient' | 'pickup' | 'to_bay' | 'to_home'
      x: _medBay.doorX,
      y: _medBay.doorY + 2,
      ang: -Math.PI / 2,
      vx: 0,
      vy: 0,
      stridePhase: idx * 1.3,
      moving: false,
      target: null,
      carrying: null,
      pickupT: 0
    };
  }

  function makeEngineer(idx) {
    return {
      id: 'eng_' + idx,
      idx,
      state: 'idle',         // 'idle' | 'to_target' | 'welding' | 'to_bay'
      x: _engBay.doorX,
      y: _engBay.doorY + 2,
      ang: -Math.PI / 2,
      vx: 0,
      vy: 0,
      stridePhase: idx * 1.7,
      moving: false,
      target: null,
      targetKind: null,      // 'equip' | 'bay'
      weldT: 0,
      weldDur: 4,
      sparkAccum: 0
    };
  }

  function syncCrewRosters() {
    const wantMedics = getDesiredMedicCount();
    while (_medics.length < wantMedics) {
      _medics.push(makeMedic(_medics.length));
    }
    if (_medics.length > wantMedics) {
      for (let i = wantMedics; i < _medics.length; i++) {
        releaseMedicTarget(_medics[i]);
      }
      _medics.length = wantMedics;
    }

    const wantEng = getDesiredEngineerCount();
    while (_engineers.length < wantEng) {
      _engineers.push(makeEngineer(_engineers.length));
    }
    if (_engineers.length > wantEng) {
      for (let i = wantEng; i < _engineers.length; i++) {
        releaseEngineerTarget(_engineers[i]);
      }
      _engineers.length = wantEng;
    }
  }

  function releaseMedicTarget(m) {
    if (!m) return;
    if (m.carrying) {
      m.carrying._carriedBy = null;
      m.carrying = null;
    }
    if (m.target && m.target._medAssigned === m.id) {
      m.target._medAssigned = null;
    }
    m.target = null;
    m.state = 'idle';
  }

  function releaseEngineerTarget(e) {
    if (!e) return;
    if (e.target && e.target._boEngId === e.id) {
      e.target._boEngId = null;
    }
    e.target = null;
    e.targetKind = null;
    e.state = 'idle';
  }

  // ==================== DAMAGE & DESTRUCTION HANDLERS ====================
  function damageBay(bay, dmg) {
    if (!bay || !bay.built || bay.destroyed || !(dmg > 0)) return false;
    if (!(bay.maxHp > 0)) {
      bay.maxHp = getStructHp(bay.k);
      bay.hp = bay.maxHp;
    }
    bay.hp = Math.max(0, bay.hp - dmg);
    bay.hitFlash = 0.25;

    if (!bay.warned50 && bay.hp > 0 && bay.hp <= bay.maxHp * 0.5) {
      bay.warned50 = true;
      if (bay.k === 'medbay') {
        safeFeed('MED BAY BELOW 50% — DEFEND COURTYARD!', '255,120,100', 'medic', 'MED BAY DAMAGED');
      } else {
        safeFeed('ENGINEERING BAY BELOW 50% — DEFEND!', '255,175,90', 'repair', 'ENG BAY DAMAGED');
      }
    }

    if (bay.hp <= 0) {
      destroyBayInternal(bay);
      return true;
    }
    return true;
  }

  function destroyBayInternal(bay) {
    if (!bay || bay.destroyed) return;
    bay.hp = 0;
    bay.destroyed = true;
    bay.doorOpen = 0;

    if (_api && typeof _api.boomFx === 'function') {
      try { _api.boomFx(bay.x, bay.y, bay.r * 0.9, false); } catch (_) {}
    }
    safePuff(bay.x, bay.y, 12, 10, 2.2, '60,54,48', 42, 0.72);
    safeSpark(bay.x, bay.y, 18, 120, ['#ffcf6a', '#ff7a3a', '#ffffff'], 0.75, 2.0);
    safeLight(bay.x, bay.y, 85, '255,140,60', 0.45);
    if (_api && typeof _api.shake === 'function') {
      try { _api.shake(4.5); } catch (_) {}
    }
    safeTone(110, 0.35, 'sawtooth', 0, 0.08);
    safeFloat(bay.x, bay.y - bay.h * 0.6, bay.k === 'medbay' ? 'MED BAY LOST!' : 'ENG BAY LOST!', '#ff7660', 12);

    if (bay.k === 'medbay') {
      safeFeed('MED BAY DESTROYED · SLOW FIELD RECOVERY', '255,96,82', 'medic', 'MED BAY LOST');
      // Drop any medics & safely eject patients currently inside Med Bay so nobody ever softlocks
      for (let i = 0; i < _medics.length; i++) {
        const m = _medics[i];
        if (m.carrying) {
          const p = m.carrying;
          p._carriedBy = null;
          p._down = true;
          p._selfReviveDur = SELF_REVIVE_NO_BAY;
          p._downT = 0;
        }
        releaseMedicTarget(m);
      }
      _medics.length = 0;
      const G = _api && _api.G;
      if (G && G.sold) {
        for (let i = 1; i < G.sold.length; i++) {
          const s = G.sold[i];
          if (s && s._inMedBay) {
            const ang = i * 1.4;
            s._inMedBay = false;
            s._down = true;
            s._downT = 0;
            s._selfReviveDur = SELF_REVIVE_EJECTED;
            s.x = bay.doorX + Math.cos(ang) * 9;
            s.y = bay.doorY + Math.sin(ang) * 9;
          }
        }
      }
    } else {
      safeFeed('ENGINEERING BAY DESTROYED · SLOW REPAIRS', '255,155,70', 'repair', 'ENG BAY LOST');
      for (let i = 0; i < _engineers.length; i++) {
        releaseEngineerTarget(_engineers[i]);
      }
      _engineers.length = 0;
    }

    if (V2.livingBase && typeof V2.livingBase.rebuild === 'function') {
      try { V2.livingBase.rebuild(); } catch (_) {}
    }
  }

  function downSquadSoldier(s, silent) {
    if (!s || isCommander(s)) return false;
    ensureSoldierHp(s);
    if (s._down || s._inMedBay || s._carriedBy) return false;

    s._boHp = 0;
    s._down = true;
    s._inMedBay = false;
    s._carriedBy = null;
    s._medAssigned = null;
    s._downT = 0;
    s._downAng = (s.ang || 0) + (Math.random() - 0.5) * 0.6;
    s._selfReviveDur = SELF_REVIVE_NO_BAY;
    s.moving = false;
    s.vx = 0;
    s.vy = 0;
    s.speed = 0;
    s.duty = 'down';
    s.carrying = null;

    safePuff(s.x, s.y, 4, 5, 0.9, '150,140,125', 22, 0.5);
    safeFloat(s.x, s.y - 12, 'MEDIC!', '#ff7272', 10);

    const now = (_api && _api.G && _api.G.time) || 0;
    if (!silent && now - _lastDownFeedT > 4.5) {
      _lastDownFeedT = now;
      if (_medBay.built && !_medBay.destroyed) {
        safeFeed('SOLDIER DOWN — MEDIC DISPATCHED!', '255,130,130', 'medic', 'SOLDIER DOWN');
      } else {
        safeFeed('SOLDIER DOWN — FIELD RECOVERY', '255,150,110', 'medic', 'SOLDIER DOWN');
      }
    }
    return true;
  }

  function disableEquipment(u, silent) {
    if (!u || !u._boKind) return false;
    ensureEquipmentHp(u);
    if (u._boDown) return false;

    u._boHp = 0;
    u._boDown = true;
    u._boJuryT = 0;
    u._boRepairProg = 0;
    u._boEngId = null;
    u._boHitFlash = 0.35;

    safePuff(u.x, u.y, 7, 7, 1.5, '55,50,46', 28, 0.65);
    safeSpark(u.x, u.y, 12, 95, ['#ffcf6a', '#ff8040', '#8fe8ff'], 0.55, 1.8);
    safeLight(u.x, u.y, 46, '255,145,70', 0.25);
    safeTone(165, 0.18, 'sawtooth', 0, 0.055);

    const label = EQUIP_KINDS[u._boKind] || u._boKind.toUpperCase();
    safeFloat(u.x, u.y - 16, label + ' DOWN!', '#ff9b54', 10);

    const now = (_api && _api.G && _api.G.time) || 0;
    if (!silent && now - _lastEquipFeedT > 4.0) {
      _lastEquipFeedT = now;
      if (_engBay.built && !_engBay.destroyed) {
        safeFeed(label + ' DISABLED — ENGINEERS DISPATCHED!', '255,175,90', 'repair', label + ' DOWN');
      } else {
        safeFeed(label + ' DISABLED — SLOW FIELD REPAIR', '255,135,85', 'repair', label + ' DOWN');
      }
    }
    return true;
  }

  function restoreEquipment(u) {
    if (!u) return;
    u._boDown = false;
    u._boHp = u._boMaxHp || getStructHp(u._boKind);
    u._boJuryT = 0;
    u._boRepairProg = 0;
    u._boEngId = null;
    u._boOnlineFlash = 1.0;

    pushOnlineRing(u.x, u.y, (u._boR || 11) + 4, 0.65, '110,235,255');
    safeSpark(u.x, u.y, 8, 70, ['#9ef4ff', '#ffe28a', '#ffffff'], 0.4, 1.5);
    safeFloat(u.x, u.y - 16, 'ONLINE', '#8ef2ff', 10);
    // Crisp mechanical clank + chime
    safeTone(420, 0.06, 'square', 0, 0.04);
    safeTone(740, 0.14, 'triangle', 0.05, 0.045);
  }

  function restoreSoldier(s, fromMedBay) {
    if (!s || isCommander(s)) return;
    s._boHp = s._boMaxHp || getStructHp('soldier');
    s._down = false;
    s._inMedBay = false;
    s._carriedBy = null;
    s._medAssigned = null;
    s._downT = 0;
    s._healT = 0;
    s._healedFlash = 1.1;
    s.duty = 'patrol';

    if (fromMedBay && _medBay.built && !_medBay.destroyed) {
      s.x = _medBay.doorX + (Math.random() - 0.5) * 6;
      s.y = _medBay.doorY - 2;
      _medBay.doorOpen = Math.max(_medBay.doorOpen, 0.9);
      pushOnlineRing(s.x, s.y, 9, 0.65, '120,255,165');
      safeFloat(s.x, s.y - 12, 'RECOVERED', '#8ef5a8', 10);
      safeTone(620, 0.09, 'sine', 0, 0.04);
      safeTone(880, 0.14, 'sine', 0.07, 0.04);
    }
  }

  // ==================== BASE IMPACT EVENT ====================
  function onBaseImpact(ev) {
    if (!ev || !_api || !_api.G || !_api.running) return;
    const G = _api.G;
    syncBays(G, false);

    const ph = _api.fortHalf ? _api.fortHalf() : 40;
    const ix = Number.isFinite(ev.x) ? ev.x : 0;
    const iy = Number.isFinite(ev.y) ? ev.y : 0;
    const baseR = Math.max(14, ev.r || 28);
    const effR = baseR * 1.05;
    const rawDmg = Math.max(1, ev.dmg || 0);
    const kind = ev.kind || 'blast';

    // Scale splash weight modestly by ordnance type so mortars/bombs/MLRS hit interior hard
    const kindMul =
      kind === 'bomb' || kind === 'airboss' || kind === 'tbRam' || kind === 'boss' ? 1.35 :
      kind === 'mortar' || kind === 'mlrs' ? 1.15 :
      kind === 'vbied' ? 1.4 :
      0.85;
    const dmg = rawDmg * kindMul;

    // 1. Damage Med Bay & Engineering Bay if within splash reach
    const hitBay = function (bay) {
      if (!bay.built || bay.destroyed) return;
      const d = Math.hypot(bay.x - ix, bay.y - iy);
      const reach = effR + bay.r;
      if (d > reach) return;
      const falloff = d <= reach * 0.45 ? 1.0 : Math.max(0.32, 1 - (d - reach * 0.45) / (reach * 0.65));
      damageBay(bay, dmg * falloff);
    };
    hitBay(_medBay);
    hitBay(_engBay);

    // 2. Damage Squad Soldiers G.sold[1..] (HARD RULE: Commander G.sold[0] is 100% IMMUNE!)
    if (G.sold && G.sold.length > 1) {
      for (let i = 1; i < G.sold.length; i++) {
        const s = G.sold[i];
        if (!s || isCommander(s) || s._down || s._inMedBay || s._carriedBy) continue;
        ensureSoldierHp(s);
        const d = Math.hypot(s.x - ix, s.y - iy);
        const reach = effR + 10;
        if (d > reach) continue;
        const falloff = d <= reach * 0.45 ? 1.0 : Math.max(0.35, 1 - (d - reach * 0.45) / (reach * 0.65));
        s._boHp = Math.max(0, s._boHp - dmg * falloff);
        if (s._boHp <= 0) {
          downSquadSoldier(s, false);
        }
      }
    }

    // 3. Damage Interior Emplacements
    const equip = collectInteriorEquipment(G);
    for (let i = 0; i < equip.length; i++) {
      const u = equip[i];
      if (!u || u._boDown) continue;
      ensureEquipmentHp(u);
      const d = Math.hypot(u.x - ix, u.y - iy);
      const reach = effR + (u._boR || 10);
      if (d > reach) continue;
      const falloff = d <= reach * 0.45 ? 1.0 : Math.max(0.35, 1 - (d - reach * 0.45) / (reach * 0.65));
      u._boHp = Math.max(0, u._boHp - dmg * falloff);
      u._boHitFlash = 0.22;
      if (u._boHp <= 0) {
        disableEquipment(u, false);
      }
    }

    // Subtle visual shock echo inside fort when something inside gets blasted
    if (Math.max(Math.abs(ix), Math.abs(iy)) <= ph + 32) {
      pushImpactEcho(ix, iy, effR, 0.42);
    }
  }

  // ==================== CREW MOVEMENT & STATE MACHINES ====================
  function moveCrewActor(actor, tx, ty, spd, dt) {
    const dx = tx - actor.x;
    const dy = ty - actor.y;
    const dist = Math.hypot(dx, dy);
    if (dist <= 1.2) {
      actor.vx = 0;
      actor.vy = 0;
      actor.moving = false;
      return dist;
    }
    const step = Math.min(dist, spd * dt);
    const nx = actor.x + (dx / dist) * step;
    const ny = actor.y + (dy / dist) * step;
    actor.vx = (nx - actor.x) / Math.max(dt, 0.001);
    actor.vy = (ny - actor.y) / Math.max(dt, 0.001);
    actor.x = nx;
    actor.y = ny;
    actor.moving = true;
    actor.stridePhase = (actor.stridePhase + step * 0.46) % TAU;
    actor.ang = turnToward(actor.ang, Math.atan2(dy, dx), 14 * dt);
    return dist - step;
  }

  function stepMedicsAndPatients(G, dt) {
    let wantDoorOpen = false;
    const medBayAlive = _medBay.built && !_medBay.destroyed;

    // 1. Tick soldiers (Commander guard, healing inside Med Bay, or fallback self-revive)
    if (G.sold && G.sold.length) {
      // HARD RULE: Ensure G.sold[0] is NEVER down/inMedBay/carried
      const cmd = G.sold[0];
      if (cmd) {
        cmd._down = false;
        cmd._inMedBay = false;
        cmd._carriedBy = null;
      }

      for (let i = 1; i < G.sold.length; i++) {
        const s = G.sold[i];
        if (!s) continue;
        ensureSoldierHp(s);
        if (s._healedFlash > 0) s._healedFlash = Math.max(0, s._healedFlash - dt);

        if (s._inMedBay) {
          s.x = _medBay.x;
          s.y = _medBay.y;
          s.moving = false;
          s.vx = 0;
          s.vy = 0;
          s._healT = (s._healT || 0) + dt;
          if (s._healT >= (s._healDur || getHealDuration())) {
            restoreSoldier(s, true);
            wantDoorOpen = true;
          }
        } else if (s._down && !s._carriedBy) {
          s._downT = (s._downT || 0) + dt;
          if (!medBayAlive) {
            if (s._downT >= (s._selfReviveDur || SELF_REVIVE_NO_BAY)) {
              restoreSoldier(s, false);
            }
          }
        }
      }
    }

    // 2. Step each Medic
    if (medBayAlive) {
      _medBay.fanPhase = (_medBay.fanPhase + dt * 3.8) % TAU;
      for (let i = 0; i < _medics.length; i++) {
        const m = _medics[i];

        if (m.state === 'idle') {
          m.x = _medBay.doorX;
          m.y = _medBay.doorY + 2;
          m.ang = -Math.PI / 2;
          m.moving = false;
          // Find nearest unassigned downed squad soldier
          let best = null;
          let bestD = 1e9;
          if (G.sold) {
            for (let j = 1; j < G.sold.length; j++) {
              const s = G.sold[j];
              if (!s || isCommander(s) || !s._down || s._inMedBay || s._carriedBy || s._medAssigned) continue;
              const d = Math.hypot(s.x - _medBay.doorX, s.y - _medBay.doorY);
              if (d < bestD) { bestD = d; best = s; }
            }
          }
          if (best) {
            best._medAssigned = m.id;
            m.target = best;
            m.state = 'to_patient';
            m.x = _medBay.doorX;
            m.y = _medBay.doorY;
            wantDoorOpen = true;
          }
        } else if (m.state === 'to_patient') {
          const p = m.target;
          if (!p || !p._down || p._inMedBay || p._carriedBy) {
            releaseMedicTarget(m);
            m.state = 'to_home';
            continue;
          }
          if (Math.hypot(m.x - _medBay.doorX, m.y - _medBay.doorY) < 14) wantDoorOpen = true;
          const d = moveCrewActor(m, p.x, p.y, MEDIC_SPRINT_SPD, dt);
          if (d <= 5.5) {
            m.state = 'pickup';
            m.pickupT = 0.35;
            m.moving = false;
          }
        } else if (m.state === 'pickup') {
          const p = m.target;
          if (!p || !p._down || p._inMedBay) {
            releaseMedicTarget(m);
            m.state = 'to_home';
            continue;
          }
          m.pickupT -= dt;
          m.ang = turnToward(m.ang, Math.atan2(p.y - m.y, p.x - m.x), 14 * dt);
          if (m.pickupT <= 0) {
            p._carriedBy = m.id;
            m.carrying = p;
            m.state = 'to_bay';
          }
        } else if (m.state === 'to_bay') {
          const p = m.carrying;
          if (!p || !p._down) {
            releaseMedicTarget(m);
            m.state = 'to_home';
            continue;
          }
          const d = moveCrewActor(m, _medBay.doorX, _medBay.doorY, MEDIC_CARRY_SPD, dt);
          // Sync patient coordinates to stretcher position right behind/beside medic
          p.x = m.x - Math.cos(m.ang) * 4.5;
          p.y = m.y - Math.sin(m.ang) * 4.5;
          if (d < 16) wantDoorOpen = true;
          if (d <= 3.5) {
            // Drop patient into Med Bay triage!
            p._carriedBy = null;
            p._medAssigned = null;
            p._inMedBay = true;
            p._healT = 0;
            p._healDur = getHealDuration();
            p.x = _medBay.x;
            p.y = _medBay.y;
            m.carrying = null;
            m.target = null;
            m.state = 'idle';
            wantDoorOpen = true;
            safeTone(520, 0.08, 'sine', 0, 0.03);
          }
        } else if (m.state === 'to_home') {
          const d = moveCrewActor(m, _medBay.doorX, _medBay.doorY, MEDIC_SPRINT_SPD, dt);
          if (d < 14) wantDoorOpen = true;
          if (d <= 3.5) {
            m.state = 'idle';
            m.moving = false;
          }
        }
      }
    }

    // Animate Med Bay doors & damage smoke
    const doorTgt = wantDoorOpen ? 1 : 0;
    _medBay.doorOpen += (doorTgt - _medBay.doorOpen) * Math.min(1, dt * 8);
    if (_medBay.hitFlash > 0) _medBay.hitFlash = Math.max(0, _medBay.hitFlash - dt);
    if (_medBay.built) {
      const smoking = _medBay.destroyed || (_medBay.maxHp > 0 && _medBay.hp < _medBay.maxHp * 0.5);
      if (smoking) {
        _medBay.smokeT -= dt;
        if (_medBay.smokeT <= 0) {
          _medBay.smokeT = (_medBay.destroyed ? 0.55 : 0.42) * getHeavyLoadMul(G);
          safePuff(_medBay.x + (Math.random() - 0.5) * 10, _medBay.y + (Math.random() - 0.5) * 6, 1, 5.5, 1.8, '48,44,40', 10, 0.48);
        }
      }
    }
  }

  // Zero-alloc target picker for idle engineers (reuses _pickOut & _BAYS)
  function pickRepairTarget(equip, ex, ey) {
    // Priority 1: Downed interior equipment
    let best = null;
    let bestD = 1e9;
    for (let i = 0; i < equip.length; i++) {
      const u = equip[i];
      if (!u._boDown || u._boEngId) continue;
      const d = Math.hypot(u.x - ex, u.y - ey);
      if (d < bestD) { bestD = d; best = u; }
    }
    if (best) {
      _pickOut.target = best;
      _pickOut.kind = 'equip';
      return _pickOut;
    }

    // Priority 2: Damaged (standing) interior equipment (< 90% HP)
    for (let i = 0; i < equip.length; i++) {
      const u = equip[i];
      if (u._boDown || u._boEngId) continue;
      if (u._boMaxHp > 0 && u._boHp < u._boMaxHp * 0.9) {
        const d = Math.hypot(u.x - ex, u.y - ey);
        if (d < bestD) { bestD = d; best = u; }
      }
    }
    if (best) {
      _pickOut.target = best;
      _pickOut.kind = 'equip';
      return _pickOut;
    }

    // Priority 3: Damaged (standing, NOT destroyed) Med Bay or Engineering Bay (< 92% HP)
    for (let i = 0; i < _BAYS.length; i++) {
      const b = _BAYS[i];
      if (!b.built || b.destroyed || b._boEngId) continue;
      if (b.maxHp > 0 && b.hp < b.maxHp * 0.92) {
        _pickOut.target = b;
        _pickOut.kind = 'bay';
        return _pickOut;
      }
    }
    return null;
  }

  function stepEngineersAndEquipment(G, dt) {
    let wantDoorOpen = false;
    const engBayAlive = _engBay.built && !_engBay.destroyed;
    const equip = collectInteriorEquipment(G);
    const heavyMul = getHeavyLoadMul(G);

    // 1. Tick equipment smoke, disabled sparks, slow fallback jury-rig
    for (let i = 0; i < equip.length; i++) {
      const u = equip[i];
      ensureEquipmentHp(u);
      if (u._boHitFlash > 0) u._boHitFlash = Math.max(0, u._boHitFlash - dt);
      if (u._boOnlineFlash > 0) u._boOnlineFlash = Math.max(0, u._boOnlineFlash - dt);

      if (u._boDown) {
        u._boSmokeT = (u._boSmokeT || 0) - dt;
        if (u._boSmokeT <= 0) {
          u._boSmokeT = (0.42 + Math.random() * 0.25) * heavyMul;
          safePuff(u.x + (Math.random() - 0.5) * 6, u.y + (Math.random() - 0.5) * 6, 1, 4.5, 1.4, '42,38,35', 10, 0.52);
        }
        u._boSparkT = (u._boSparkT || 0) - dt;
        if (u._boSparkT <= 0) {
          u._boSparkT = (0.75 + Math.random() * 0.9) * heavyMul;
          safeSpark(u.x, u.y, heavyMul > 1.5 ? 2 : 4, 55, ['#ffcf6a', '#8de8ff', '#ffffff'], 0.25, 1.3);
        }
        if (!engBayAlive) {
          u._boJuryT = (u._boJuryT || 0) + dt;
          u._boRepairProg = clamp(u._boJuryT / JURY_RIG_NO_BAY, 0, 1);
          if (u._boJuryT >= JURY_RIG_NO_BAY) {
            restoreEquipment(u);
          }
        }
      } else if (u._boMaxHp > 0 && u._boHp < u._boMaxHp * 0.5) {
        u._boSmokeT = (u._boSmokeT || 0) - dt;
        if (u._boSmokeT <= 0) {
          u._boSmokeT = 0.6 * heavyMul;
          safePuff(u.x + (Math.random() - 0.5) * 5, u.y + (Math.random() - 0.5) * 5, 1, 3.8, 1.2, '60,56,52', 8, 0.4);
        }
      }
    }

    // 2. Step each Engineer
    if (engBayAlive) {
      const sparkStep = 0.045 * heavyMul;
      for (let i = 0; i < _engineers.length; i++) {
        const e = _engineers[i];

        if (e.state === 'idle') {
          e.x = _engBay.doorX;
          e.y = _engBay.doorY + 2;
          e.ang = -Math.PI / 2;
          e.moving = false;
          const pick = pickRepairTarget(equip, _engBay.doorX, _engBay.doorY);
          if (pick) {
            e.target = pick.target;
            e.targetKind = pick.kind;
            pick.target._boEngId = e.id;
            e.state = 'to_target';
            e.x = _engBay.doorX;
            e.y = _engBay.doorY;
            wantDoorOpen = true;
          }
        } else if (e.state === 'to_target') {
          const tgt = e.target;
          const invalid = !tgt ||
            (e.targetKind === 'bay' && (tgt.destroyed || tgt.hp >= tgt.maxHp * 0.99)) ||
            (e.targetKind === 'equip' && (!tgt._boDown && tgt._boHp >= tgt._boMaxHp * 0.99));
          if (invalid) {
            releaseEngineerTarget(e);
            e.state = 'to_bay';
            continue;
          }
          if (Math.hypot(e.x - _engBay.doorX, e.y - _engBay.doorY) < 14) wantDoorOpen = true;

          // Aim for a work spot just outside the equipment/bay rim
          const rad = (e.targetKind === 'bay' ? tgt.r : (tgt._boR || 10)) + 4.5;
          const angFromTgt = Math.atan2(e.y - tgt.y, e.x - tgt.x);
          const wx = tgt.x + Math.cos(angFromTgt) * rad;
          const wy = tgt.y + Math.sin(angFromTgt) * rad;
          const d = moveCrewActor(e, wx, wy, ENG_SPRINT_SPD, dt);
          if (d <= 4.5 || Math.hypot(e.x - tgt.x, e.y - tgt.y) <= rad + 5) {
            e.state = 'welding';
            e.moving = false;
            e.weldT = 0;
            if (e.targetKind === 'equip' && tgt._boDown) {
              e.weldDur = getRepairDuration();
            } else {
              const missFrac = e.targetKind === 'bay'
                ? clamp(1 - tgt.hp / Math.max(1, tgt.maxHp), 0.15, 1)
                : clamp(1 - tgt._boHp / Math.max(1, tgt._boMaxHp), 0.15, 1);
              e.weldDur = Math.max(1.4, getRepairDuration() * 0.65 * missFrac);
            }
            e.sparkAccum = 0;
          }
        } else if (e.state === 'welding') {
          const tgt = e.target;
          if (!tgt || (e.targetKind === 'bay' && tgt.destroyed)) {
            releaseEngineerTarget(e);
            e.state = 'to_bay';
            continue;
          }
          e.ang = turnToward(e.ang, Math.atan2(tgt.y - e.y, tgt.x - e.x), 14 * dt);
          e.weldT += dt;
          const prog = clamp(e.weldT / Math.max(0.2, e.weldDur), 0, 1);
          if (e.targetKind === 'equip') {
            tgt._boRepairProg = prog;
          }

          // Emit dramatic blue-white welding arc sparks (pooled, zero-GC, load-scaled)!
          e.sparkAccum += dt;
          if (e.sparkAccum >= sparkStep) {
            e.sparkAccum = 0;
            const tipX = e.x + Math.cos(e.ang) * 5.8;
            const tipY = e.y + Math.sin(e.ang) * 5.8;
            const nSpk = heavyMul > 1.5 ? 1 : 2;
            for (let k = 0; k < nSpk; k++) {
              const sa = e.ang + Math.PI + (Math.random() - 0.5) * 2.1;
              const sp = 24 + Math.random() * 52;
              pushWeldSpark(tipX, tipY, Math.cos(sa) * sp, Math.sin(sa) * sp - 8, 0.18 + Math.random() * 0.2, 0.35, Math.random() < 0.65);
            }
            if (Math.random() < (heavyMul > 1.5 ? 0.18 : 0.35)) {
              safeLight(tipX, tipY, 26, '135,230,255', 0.09);
            }
          }

          if (e.weldT >= e.weldDur) {
            if (e.targetKind === 'equip') {
              restoreEquipment(tgt);
            } else if (e.targetKind === 'bay' && !tgt.destroyed) {
              tgt.hp = tgt.maxHp;
              tgt.warned50 = false;
              tgt._boEngId = null;
              pushOnlineRing(tgt.x, tgt.y, tgt.r + 3, 0.65, '125,240,255');
              safeTone(580, 0.1, 'triangle', 0, 0.04);
            }
            releaseEngineerTarget(e);
            // Chain to next broken target if one exists, else jog back to bay
            const next = pickRepairTarget(equip, e.x, e.y);
            if (next) {
              e.target = next.target;
              e.targetKind = next.kind;
              next.target._boEngId = e.id;
              e.state = 'to_target';
            } else {
              e.state = 'to_bay';
            }
          }
        } else if (e.state === 'to_bay') {
          const d = moveCrewActor(e, _engBay.doorX, _engBay.doorY, ENG_SPRINT_SPD, dt);
          if (d < 14) wantDoorOpen = true;
          if (d <= 3.5) {
            e.state = 'idle';
            e.moving = false;
          }
        }
      }
    }

    // Animate Eng Bay doors & damage smoke
    const doorTgt = wantDoorOpen ? 1 : 0;
    _engBay.doorOpen += (doorTgt - _engBay.doorOpen) * Math.min(1, dt * 8);
    if (_engBay.hitFlash > 0) _engBay.hitFlash = Math.max(0, _engBay.hitFlash - dt);
    if (_engBay.built) {
      const smoking = _engBay.destroyed || (_engBay.maxHp > 0 && _engBay.hp < _engBay.maxHp * 0.5);
      if (smoking) {
        _engBay.smokeT -= dt;
        if (_engBay.smokeT <= 0) {
          _engBay.smokeT = (_engBay.destroyed ? 0.55 : 0.42) * heavyMul;
          safePuff(_engBay.x + (Math.random() - 0.5) * 10, _engBay.y + (Math.random() - 0.5) * 6, 1, 5.5, 1.8, '48,44,40', 10, 0.48);
        }
      }
    }
  }

  function stepTransientFx(dt) {
    if (_weldSparkN > 0) {
      const drag = Math.exp(-3.5 * dt);
      for (let i = _weldSparkN - 1; i >= 0; i--) {
        const p = _weldSparks[i];
        p.life -= dt;
        if (p.life <= 0) {
          const last = --_weldSparkN;
          if (i !== last) {
            const tmp = _weldSparks[last];
            _weldSparks[last] = p;
            _weldSparks[i] = tmp;
          }
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= drag;
        p.vy = p.vy * drag + 45 * dt;
      }
    }
    for (let i = _onlineRingN - 1; i >= 0; i--) {
      const r = _onlineRings[i];
      r.t += dt;
      if (r.t >= r.dur) {
        const last = --_onlineRingN;
        if (i !== last) {
          const tmp = _onlineRings[last];
          _onlineRings[last] = r;
          _onlineRings[i] = tmp;
        }
      }
    }
    for (let i = _impactEchoN - 1; i >= 0; i--) {
      const e = _impactEchoes[i];
      e.t += dt;
      if (e.t >= e.dur) {
        const last = --_impactEchoN;
        if (i !== last) {
          const tmp = _impactEchoes[last];
          _impactEchoes[last] = e;
          _impactEchoes[i] = tmp;
        }
      }
    }
  }

  // ==================== MANUAL MISSILE SILO CONTROLLER ====================
  function getSiloUnit() {
    const G = _api && _api.G;
    if (!G || !G.air || !getL('silo')) return null;
    for (let i = 0; i < G.air.length; i++) {
      if (G.air[i] && G.air[i].k === 'silo') return G.air[i];
    }
    return null;
  }

  function loadSiloMode() {
    const S = _api && _api.S;
    if (S && S.set && (S.set.siloMode === 'auto' || S.set.siloMode === 'man')) {
      _silo.mode = S.set.siloMode;
    }
  }

  function setSiloMode(mode) {
    const next = mode === 'man' ? 'man' : 'auto';
    _silo.mode = next;
    const S = _api && _api.S;
    if (S && S.set) {
      S.set.siloMode = next;
      if (_api.save) {
        try { _api.save(); } catch (_) {}
      }
    }
    if (next === 'man') {
      _silo.windowActive = false;
      _silo.windowLeft = 0;
    } else if (_silo.ready && !_silo.windowActive) {
      _silo.windowActive = true;
      _silo.windowLeft = SILO_AUTO_WINDOW;
    }
    syncSiloDom(true);
    return _silo.mode;
  }

  function disarmSilo() {
    _silo.armed = false;
    if (_api && _api.G) _api.G.siloArmed = false;
    syncSiloDom(true);
  }

  function armSilo() {
    if (!isBattleActive()) return false;
    const u = getSiloUnit();
    if (!u) return false;
    const G = _api.G;

    // Cleanly cancel any competing armed weapon/power
    G.nadeArmed = false;
    G.airArmed = false;
    G.airAim = null;
    if (G.cm) G.cm.arm = null;

    _silo.armed = true;
    G.siloArmed = true;

    // Seed aim reticle nicely near cursor or best enemy cluster
    if (_api.mouse && _api.mouse.in && Number.isFinite(_api.mouse.wx)) {
      _silo.lastAimX = _api.mouse.wx;
      _silo.lastAimY = _api.mouse.wy;
    } else {
      const vis = fillVisibleEnemies(G);
      if (vis.length && _api.bestCluster) {
        const c = _api.bestCluster((_api.SILO_R || 175) * 0.8, vis);
        if (c) { _silo.lastAimX = c.x; _silo.lastAimY = c.y; }
      }
    }

    if (u.cd > 0.05) {
      safeFeed('SILO READY IN ' + Math.ceil(u.cd) + 's · TAP MAP TO QUEUE DROP', '255,195,95', 'silo', 'QUEUE SILO DROP');
    } else {
      safeFeed('SILO ARMED · TAP MAP TO LAUNCH!', '255,105,85', 'silo', 'TAP MAP TO LAUNCH');
    }
    safeTone(520, 0.06, 'triangle', 0, 0.035);
    syncSiloDom(true);
    return true;
  }

  function toggleSiloArm() {
    if (!isBattleActive()) return false;
    if (_silo.armed) {
      disarmSilo();
      return false;
    }
    return armSilo();
  }

  function launchSiloAt(wx, wy, isManual) {
    if (!_api || !_api.G || !_api.running) return false;
    const u = getSiloUnit();
    if (!u) return false;
    if (u.cd > 0.05) return false;
    u.cd = 0;

    let ok = false;
    if (typeof _api.siloLaunchAt === 'function') {
      ok = !!_api.siloLaunchAt(wx, wy);
    }
    if (ok) {
      _silo.launches++;
      if (isManual) _silo.manualLaunches++;
      _silo.armed = false;
      _silo.ready = false;
      _silo.windowActive = false;
      _silo.windowLeft = 0;
      _silo.queued = null;
      if (_api.G) _api.G.siloArmed = false;
      syncSiloDom(true);
    }
    return ok;
  }

  function confirmSiloTap(wx, wy) {
    if (!isBattleActive()) {
      disarmSilo();
      return false;
    }
    const u = getSiloUnit();
    if (!u) {
      disarmSilo();
      return false;
    }
    _silo.lastAimX = wx;
    _silo.lastAimY = wy;

    // Ready right now: launch immediately!
    if (u.cd <= 0.05 || _silo.ready) {
      return launchSiloAt(wx, wy, true);
    }

    // Still cooling down: pre-designate / queue drop target
    _silo.queued = { x: wx, y: wy };
    _silo.armed = false;
    if (_api.G) _api.G.siloArmed = false;
    safeFeed('SILO TARGET LOCKED · FIRING IN ' + Math.ceil(u.cd) + 's', '255,190,90', 'silo', 'SILO LOCKED');
    safeTone(640, 0.07, 'sine', 0, 0.04);
    syncSiloDom(true);
    return true;
  }

  function onSiloAutoFireClaim(u) {
    if (!u || u.k !== 'silo' || !_api || !_api.G) return false;
    const G = _api.G;

    // Hold cooldown pinned cleanly at 0 while ready
    u.cd = 0;
    _silo.ready = true;
    _silo.cdLeft = 0;

    // 1. Queued manual target launches the instant silo finishes charging!
    if (_silo.queued) {
      const qx = _silo.queued.x;
      const qy = _silo.queued.y;
      _silo.queued = null;
      launchSiloAt(qx, qy, true);
      return true;
    }

    // 2. Manual mode holds ready indefinitely until player taps the map
    if (_silo.mode === 'man') {
      _silo.windowActive = false;
      _silo.windowLeft = 0;
      return true;
    }

    // 3. Auto mode: open 5.0s manual-target window first
    if (!_silo.windowActive) {
      _silo.windowActive = true;
      _silo.windowLeft = SILO_AUTO_WINDOW;
      return true;
    }

    // Keep window paused while player is actively aiming the reticle
    if (_silo.armed) return true;

    if (_silo.windowLeft > 0) return true;

    // 4. 5.0s window expired -> auto-fire at best visible enemy cluster when targets exist
    const all = fillVisibleEnemies(G);
    const minTargets = (G.spawnLeft || 0) <= 0 ? 1 : 4;
    if (all.length >= minTargets) {
      const c = _api.bestCluster ? _api.bestCluster((_api.SILO_R || 175) * 0.8, all) : all[0];
      if (c) {
        launchSiloAt(c.x, c.y, false);
        return true;
      }
    }
    // Wait cleanly at READY (0s) until a worthy cluster enters vision
    return true;
  }

  function stepSilo(G, dt) {
    const u = getSiloUnit();
    if (!u) {
      _silo.ready = false;
      _silo.windowActive = false;
      _silo.windowLeft = 0;
      _silo.cdLeft = 0;
      if (_silo.armed) disarmSilo();
      return;
    }

    // Auto-disarm if player armed another tactical button
    if (_silo.armed && (G.nadeArmed || G.airArmed || (G.cm && G.cm.arm))) {
      disarmSilo();
    }

    const sl = getL('silo');
    _silo.cdMax = (_api.siloCd && sl > 0) ? _api.siloCd(sl) : 28;
    _silo.cdLeft = Math.max(0, u.cd || 0);

    if (u.cd > 0.05) {
      _silo.ready = false;
      _silo.windowActive = false;
      _silo.windowLeft = 0;
    } else {
      _silo.ready = true;
      if (_silo.mode === 'auto' && _silo.windowActive && !_silo.armed && _silo.windowLeft > 0) {
        _silo.windowLeft = Math.max(0, _silo.windowLeft - dt);
      }
    }

    if (_silo.armed && _api.mouse && _api.mouse.in && Number.isFinite(_api.mouse.wx)) {
      _silo.lastAimX = _api.mouse.wx;
      _silo.lastAimY = _api.mouse.wy;
    }
  }

  // ==================== SILO DOM & INPUT WIRING ====================
  function ensureSiloDom() {
    if (typeof document === 'undefined') return;
    if (!document.getElementById('v2BaseOpsStyle')) {
      const st = document.createElement('style');
      st.id = 'v2BaseOpsStyle';
      // Lean fallback layout CSS so #v2SiloWrap works standalone and lets v2_ui.js override cleanly
      st.textContent = `
#hud #v2SiloWrap{
  position:fixed;
  right:calc(var(--safe-r,0px) + 14px);
  top:50%;
  transform:translateY(-50%);
  z-index:6;
  display:flex;
  flex-direction:column;
  align-items:center;
  gap:6px;
  pointer-events:none;
}
body.lefty #hud #v2SiloWrap{right:auto;left:calc(var(--safe-l,0px) + 14px)}
#hud #v2SiloWrap.off{display:none}
#hud #v2SiloWrap #siloBtn{
  position:relative;
  inset:auto;
  left:auto;right:auto;top:auto;bottom:auto;
  pointer-events:auto;
  border-color:rgba(255,120,86,.55);
  background:radial-gradient(circle at 50% 30%,rgba(92,26,20,.92),rgba(32,12,11,.94));
  color:#ffe2b5;
}
#hud #v2SiloWrap #siloBtn.off{display:none}
#hud #v2SiloWrap #siloBtn.ready,
#hud #v2SiloWrap #siloBtn.window{
  border-color:#ffcf5a;
  box-shadow:0 0 18px rgba(255,88,52,.55),inset 0 0 10px rgba(255,207,90,.28);
}
#hud #v2SiloWrap #siloBtn.armed{
  border-color:#fff2a8;
  box-shadow:0 0 24px rgba(255,70,46,.82),inset 0 0 14px rgba(255,220,120,.45);
  transform:scale(1.06);
}
#hud #v2SiloWrap #siloBtn.queued{
  border-color:#ffbe55;
  box-shadow:0 0 12px rgba(255,180,70,.42);
}
#hud #v2SiloWrap #siloModeBtn{
  position:relative;
  pointer-events:auto;
  min-width:48px;
  height:24px;
  padding:0 8px;
  border-radius:999px;
  border:1px solid rgba(255,190,110,.42);
  background:rgba(18,22,19,.88);
  color:#f6d99a;
  font:800 10px/1 Oxanium,system-ui,sans-serif;
  letter-spacing:.12em;
  cursor:pointer;
}
#hud #v2SiloWrap #siloModeBtn:after{
  content:"";
  position:absolute;
  inset:-10px -6px;
}
#hud #v2SiloWrap #siloModeBtn[data-mode="man"]{
  border-color:#ff7e5f;
  background:rgba(76,20,16,.92);
  color:#ffd580;
}
`;
      document.head.appendChild(st);
    }

    const hud = document.getElementById('hud');
    if (!hud) return;

    if (!_siloWrap) {
      let wrap = document.getElementById('v2SiloWrap');
      if (!wrap) {
        wrap = document.createElement('div');
        wrap.id = 'v2SiloWrap';
        wrap.className = 'off';
        wrap.innerHTML =
          '<button class="rbtn off" id="siloBtn" type="button" title="Manual Missile Silo (X)" aria-label="Missile Silo">' +
          '<span class="rg"></span>' +
          '<svg class="ic" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
          '<path d="M12 2c2.8 2.4 4.2 5.4 4.2 9.2V16l2.3 2.5v2L15 19h-6l-3.5 1.5v-2L7.8 16v-4.8C7.8 7.4 9.2 4.4 12 2z"/>' +
          '<circle cx="12" cy="10.5" r="1.6"/>' +
          '<path d="M10 19l2 3 2-3"/>' +
          '</svg>' +
          '<em class="cdn" id="siloCdn"></em>' +
          '<b id="siloTxt">SILO</b>' +
          '<kbd>X</kbd>' +
          '</button>' +
          '<button id="siloModeBtn" type="button" data-mode="auto" title="Toggle Auto / Manual Silo launch" aria-label="Toggle Missile Silo Auto or Manual mode">AUTO</button>';
        hud.appendChild(wrap);
      }
      _siloWrap = wrap;
      _siloBtn = wrap.querySelector('#siloBtn');
      _siloCdn = wrap.querySelector('#siloCdn');
      _siloTxt = wrap.querySelector('#siloTxt');
      _siloModeBtn = wrap.querySelector('#siloModeBtn');
      bindSiloUiEvents();
    }
  }

  function bindSiloUiEvents() {
    if (_siloBtn) {
      const stop = function (e) { e.stopPropagation(); };
      _siloBtn.addEventListener('pointerdown', stop);
      _siloBtn.addEventListener('mousedown', stop);
      _siloBtn.addEventListener('touchstart', stop, { passive: true });
      _siloBtn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        toggleSiloArm();
      });
    }

    if (_siloModeBtn) {
      const stop = function (e) { e.stopPropagation(); };
      _siloModeBtn.addEventListener('pointerdown', stop);
      _siloModeBtn.addEventListener('mousedown', stop);
      _siloModeBtn.addEventListener('touchstart', stop, { passive: true });
      _siloModeBtn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        const next = _silo.mode === 'auto' ? 'man' : 'auto';
        setSiloMode(next);
        if (_api && _api.sfx) {
          try { _api.sfx('buy'); } catch (_) {}
        }
        safeFeed(
          next === 'man' ? 'SILO MODE: MANUAL HOLD' : 'SILO MODE: AUTO (5s OVERRIDE)',
          next === 'man' ? '255,155,110' : '255,207,90',
          'silo',
          next === 'man' ? 'SILO: MANUAL' : 'SILO: AUTO'
        );
      });
    }
  }

  function bindCanvasAndKeys() {
    if (typeof global === 'undefined' || typeof document === 'undefined') return;

    // Capture-phase desktop click on #cv: fires Silo cleanly without shooting/targeting Commander
    const cv = _api && _api.cv;
    if (cv) {
      cv.addEventListener('mousedown', function (e) {
        if (!_silo.armed || e.button !== 0 || !isBattleActive()) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (_api.toWorld) _api.toWorld(e);
        const m = _api.mouse;
        confirmSiloTap(m ? m.wx : 0, m ? m.wy : 0);
      }, true);
    }

    // Capture-phase keyboard: KeyX arms/disarms Silo, Escape cancels armed Silo cleanly
    global.addEventListener('keydown', function (e) {
      if (e.repeat) return;
      if (isTypingTarget(document.activeElement) || isTypingTarget(e.target)) return;
      if (!isBattleActive()) return;

      if (e.code === 'Escape' && _silo.armed) {
        e.preventDefault();
        e.stopImmediatePropagation();
        disarmSilo();
        return;
      }
      if (e.code === 'KeyX' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (getL('silo') >= 1) {
          e.preventDefault();
          toggleSiloArm();
        }
      }
    }, true);
  }

  function syncSiloDom(force) {
    if (!_siloWrap || !_siloBtn || !_api) return;
    const active = !!(_api.running && _api.G && !_api.G.over && !_api.G.choosing && getL('silo') >= 1);
    const u = active ? getSiloUnit() : null;
    const show = !!(active && u);

    const cdLeft = show ? Math.max(0, u.cd || 0) : 0;
    const cdMax = Math.max(1, _silo.cdMax || 28);
    const isWindow = show && _silo.ready && _silo.mode === 'auto' && _silo.windowActive && _silo.windowLeft > 0;
    const isReady = show && _silo.ready;
    const isCd = show && !isReady;
    const isArmed = show && _silo.armed;
    const isQueued = show && !!_silo.queued;

    let p = 1;
    let txt = 'SILO';
    let cdn = '';
    if (!show) {
      p = 0;
    } else if (isArmed) {
      p = 1;
      txt = isReady ? 'DROP' : 'QUEUE';
      cdn = isReady ? '' : Math.ceil(cdLeft) + 's';
    } else if (isWindow) {
      p = clamp(_silo.windowLeft / SILO_AUTO_WINDOW, 0, 1);
      txt = 'FIRE!';
      cdn = Math.ceil(_silo.windowLeft) + 's';
    } else if (isReady) {
      p = 1;
      txt = 'READY';
      cdn = '';
    } else if (isQueued) {
      p = clamp(1 - cdLeft / cdMax, 0, 1);
      txt = 'LOCK';
      cdn = Math.ceil(cdLeft) + 's';
    } else {
      p = clamp(1 - cdLeft / cdMax, 0, 1);
      txt = 'SILO';
      cdn = Math.ceil(cdLeft) + 's';
    }

    const key = `${show ? 1 : 0}|${isCd ? 1 : 0}|${isWindow ? 1 : 0}|${isReady ? 1 : 0}|${isArmed ? 1 : 0}|${isQueued ? 1 : 0}|${_silo.mode}|${txt}|${cdn}|${p.toFixed(2)}`;
    if (!force && key === _lastDomKey) return;
    _lastDomKey = key;

    _siloWrap.classList.toggle('off', !show);
    _siloBtn.classList.toggle('off', !show);
    _siloBtn.classList.toggle('cd', isCd);
    _siloBtn.classList.toggle('window', isWindow);
    _siloBtn.classList.toggle('ready', isReady);
    _siloBtn.classList.toggle('armed', isArmed);
    _siloBtn.classList.toggle('queued', isQueued);
    _siloBtn.style.setProperty('--p', p.toFixed(3));
    if (_siloTxt) _siloTxt.textContent = txt;
    if (_siloCdn) _siloCdn.textContent = cdn;
    if (_siloModeBtn) {
      _siloModeBtn.dataset.mode = _silo.mode;
      _siloModeBtn.textContent = _silo.mode === 'man' ? 'MAN' : 'AUTO';
    }
  }

  // ==================== HIGH-DPI STATIC CACHES (ZERO PER-FRAME GRADIENTS) ====================
  function makeOffscreen(w, h) {
    if (typeof document === 'undefined' || !document.createElement) return null;
    const c = document.createElement('canvas');
    if (!c || typeof c.getContext !== 'function') return null;
    c.width = w;
    c.height = h;
    const z = c.getContext('2d');
    return z ? { c, z } : null;
  }

  function getWeldGlowSpr() {
    if (_weldGlowSpr !== null) return _weldGlowSpr;
    const off = makeOffscreen(64, 64);
    if (!off) { _weldGlowSpr = false; return false; }
    const z = off.z;
    const g = z.createRadialGradient(32, 32, 1.5, 32, 32, 30);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.28, 'rgba(130,238,255,0.82)');
    g.addColorStop(0.65, 'rgba(56,182,255,0.28)');
    g.addColorStop(1, 'rgba(56,182,255,0)');
    z.fillStyle = g;
    z.fillRect(0, 0, 64, 64);
    _weldGlowSpr = off.c;
    return _weldGlowSpr;
  }

  function getMedBaySpr(b) {
    const wi = Math.round(b.w), hi = Math.round(b.h), dd = b.destroyed ? 1 : 0;
    if (_medBaySpr && _medBaySpr.w === wi && _medBaySpr.h === hi && _medBaySpr.dd === dd) return _medBaySpr;
    const pad = 6, ppu = 4;
    const cw = Math.min(256, Math.ceil((wi + pad * 2) * ppu));
    const ch = Math.min(256, Math.ceil((hi + pad * 2) * ppu));
    const off = makeOffscreen(cw, ch);
    if (!off) return null;
    _bayCacheMisses++;
    const z = off.z;
    const hw = b.w * 0.5, hh = b.h * 0.5;
    z.save();
    z.translate(cw * 0.5, ch * 0.5);
    z.scale(ppu, ppu);
    if (b.destroyed) {
      z.fillStyle = 'rgba(14,12,10,0.62)';
      z.beginPath(); z.ellipse(0, 1, hw * 1.15, hh * 1.15, 0, 0, TAU); z.fill();
      z.fillStyle = '#52524c'; z.fillRect(-hw * 0.9, -hh * 0.85, hw * 0.82, hh * 0.72);
      z.fillStyle = '#43433e'; z.fillRect(hw * 0.08, -hh * 0.65, hw * 0.78, hh * 0.88);
      z.fillStyle = '#5e5c55'; z.fillRect(-hw * 0.65, hh * 0.05, hw * 0.92, hh * 0.68);
      z.fillStyle = 'rgba(185,48,48,0.45)';
      z.fillRect(-3.5, -1.2, 7, 2.4); z.fillRect(-1.2, -3.5, 2.4, 7);
      z.strokeStyle = '#252422'; z.lineWidth = 0.8;
      z.beginPath();
      z.moveTo(-hw * 0.4, -hh * 0.2); z.lineTo(hw * 0.35, hh * 0.45);
      z.moveTo(hw * 0.2, -hh * 0.5); z.lineTo(-hw * 0.25, hh * 0.35);
      z.stroke();
    } else {
      z.fillStyle = 'rgba(0,0,0,0.42)';
      z.fillRect(-hw + 1.8, -hh + 1.4, b.w + 1.2, b.h + 2.4);
      // Concrete apron pad extending NORTH toward courtyard doorway
      z.fillStyle = '#6a706b';
      z.fillRect(-hw - 2, -hh - 3.0, b.w + 4, b.h + 4.5);
      z.strokeStyle = '#2e3430'; z.lineWidth = 0.7;
      z.strokeRect(-hw - 2, -hh - 3.0, b.w + 4, b.h + 4.5);

      const roofGrad = z.createLinearGradient(-hw, -hh, hw, hh);
      roofGrad.addColorStop(0, '#cfd6cf');
      roofGrad.addColorStop(0.52, '#b0b8b2');
      roofGrad.addColorStop(1, '#818a85');
      z.fillStyle = roofGrad;
      z.fillRect(-hw, -hh, b.w, b.h);

      // Crisp panel seam + beveled parapet highlight
      z.fillStyle = 'rgba(255,255,255,0.38)'; z.fillRect(-hw, -hh, b.w, 1.4);
      z.fillStyle = 'rgba(20,26,24,0.40)'; z.fillRect(-hw, hh - 1.7, b.w, 1.7);
      z.strokeStyle = 'rgba(42,50,46,0.32)'; z.lineWidth = 0.45;
      z.strokeRect(-hw + 1.5, -hh + 1.5, b.w - 3, b.h - 3);
      z.strokeStyle = '#343c38'; z.lineWidth = 0.8;
      z.strokeRect(-hw, -hh, b.w, b.h);

      z.fillStyle = '#48504c';
      z.fillRect(-hw + 1.2, -hh + 1.2, 1.6, 1.6);
      z.fillRect(hw - 2.8, -hh + 1.2, 1.6, 1.6);
      z.fillRect(-hw + 1.2, hh - 2.8, 1.6, 1.6);
      z.fillRect(hw - 2.8, hh - 2.8, 1.6, 1.6);

      // Static HVAC housing on SW roof corner (clear of North doorway; blades animated live on top)
      const fx = -hw + 4.4, fy = hh - 4.4;
      z.fillStyle = '#535b57'; z.fillRect(fx - 2.6, fy - 2.6, 5.2, 5.2);
      z.strokeStyle = '#2d3330'; z.lineWidth = 0.45; z.strokeRect(fx - 2.6, fy - 2.6, 5.2, 5.2);
      z.fillStyle = '#202624'; z.beginPath(); z.arc(fx, fy, 1.9, 0, TAU); z.fill();

      // Crisp Red Cross Helipad emblem (centered slightly south of North doorway)
      const cr = Math.min(hw, hh) * 0.62;
      z.fillStyle = '#f5f8f5'; z.beginPath(); z.arc(0.5, 0.8, cr, 0, TAU); z.fill();
      z.strokeStyle = '#c83030'; z.lineWidth = 0.95; z.stroke();
      const cw = cr * 0.44, cl = cr * 1.32;
      z.fillStyle = '#e02828';
      z.fillRect(0.5 - cl * 0.5, 0.8 - cw * 0.5, cl, cw);
      z.fillRect(0.5 - cw * 0.5, 0.8 - cl * 0.5, cw, cl);
    }
    z.restore();
    _medBaySpr = { c: off.c, w: wi, h: hi, dd, dw: cw / ppu, dh: ch / ppu };
    return _medBaySpr;
  }

  function getEngBaySpr(b) {
    const wi = Math.round(b.w), hi = Math.round(b.h), dd = b.destroyed ? 1 : 0;
    if (_engBaySpr && _engBaySpr.w === wi && _engBaySpr.h === hi && _engBaySpr.dd === dd) return _engBaySpr;
    const pad = 6, ppu = 4;
    const cw = Math.min(256, Math.ceil((wi + pad * 2) * ppu));
    const ch = Math.min(256, Math.ceil((hi + pad * 2) * ppu));
    const off = makeOffscreen(cw, ch);
    if (!off) return null;
    _bayCacheMisses++;
    const z = off.z;
    const hw = b.w * 0.5, hh = b.h * 0.5;
    z.save();
    z.translate(cw * 0.5, ch * 0.5);
    z.scale(ppu, ppu);
    if (b.destroyed) {
      z.fillStyle = 'rgba(14,12,10,0.64)';
      z.beginPath(); z.ellipse(0, 1, hw * 1.15, hh * 1.15, 0, 0, TAU); z.fill();
      z.fillStyle = '#4c463c'; z.fillRect(-hw * 0.88, -hh * 0.78, hw * 0.9, hh * 0.72);
      z.fillStyle = '#3b3730'; z.fillRect(0, -hh * 0.5, hw * 0.82, hh * 0.84);
      z.fillStyle = 'rgba(216,154,48,0.38)'; z.beginPath(); z.arc(0, 0, 4.2, 0, TAU); z.fill();
    } else {
      z.fillStyle = 'rgba(0,0,0,0.44)';
      z.fillRect(-hw + 1.8, -hh + 1.4, b.w + 1.2, b.h + 2.6);
      // Industrial concrete pad extending NORTH toward courtyard doorway
      z.fillStyle = '#5a5c56';
      z.fillRect(-hw - 2, -hh - 3.3, b.w + 4, b.h + 4.8);
      z.strokeStyle = '#282a26'; z.lineWidth = 0.7;
      z.strokeRect(-hw - 2, -hh - 3.3, b.w + 4, b.h + 4.8);

      // Yellow-black hazard chevron apron strip in front of NORTH doors (baked once!)
      z.save();
      z.beginPath(); z.rect(-hw + 2, -hh - 3.0, b.w - 4, 2.2); z.clip();
      for (let sx = -hw - 4; sx < hw + 6; sx += 3.2) {
        z.fillStyle = ((Math.round(sx) & 1) === 0) ? '#e8b028' : '#1d1d1a';
        z.beginPath();
        z.moveTo(sx, -hh - 3.0); z.lineTo(sx + 1.8, -hh - 3.0);
        z.lineTo(sx + 0.4, -hh - 0.6); z.lineTo(sx - 1.4, -hh - 0.6);
        z.closePath(); z.fill();
      }
      z.restore();

      const roofGrad = z.createLinearGradient(-hw, -hh, hw, hh);
      roofGrad.addColorStop(0, '#70776e');
      roofGrad.addColorStop(0.5, '#545b53');
      roofGrad.addColorStop(1, '#3b403a');
      z.fillStyle = roofGrad;
      z.fillRect(-hw, -hh, b.w, b.h);

      for (let rx = -hw + 2.4; rx < hw - 1; rx += 3.0) {
        z.fillStyle = 'rgba(255,255,255,0.11)'; z.fillRect(rx, -hh + 1, 1.0, b.h - 2);
        z.fillStyle = 'rgba(0,0,0,0.24)'; z.fillRect(rx + 1.0, -hh + 1, 0.9, b.h - 2);
      }

      z.fillStyle = '#868e84'; z.fillRect(-hw, -1.1, b.w, 2.2);
      z.strokeStyle = '#262a26'; z.lineWidth = 0.8; z.strokeRect(-hw, -hh, b.w, b.h);

      // Twin exhaust stacks on SE roof edge (clear of North doorway)
      z.fillStyle = '#303430';
      z.beginPath(); z.arc(hw - 3.8, hh - 3.6, 1.7, 0, TAU); z.fill();
      z.beginPath(); z.arc(hw - 3.8, hh - 8.0, 1.4, 0, TAU); z.fill();
      z.strokeStyle = '#90968d'; z.lineWidth = 0.5;
      z.beginPath(); z.arc(hw - 3.8, hh - 3.6, 1.7, 0, TAU); z.stroke();

      // Crisp Amber Gear + Steel Wrench emblem (baked once, slightly south of North doorway)
      const gr = Math.min(hw, hh) * 0.58;
      z.fillStyle = '#222521'; z.beginPath(); z.arc(-0.5, 0.8, gr + 1.0, 0, TAU); z.fill();
      z.fillStyle = '#efb434';
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * TAU;
        z.save(); z.translate(-0.5, 0.8); z.rotate(a);
        z.fillRect(gr * 0.62, -1.0, gr * 0.42, 2.0);
        z.restore();
      }
      z.beginPath(); z.arc(-0.5, 0.8, gr * 0.72, 0, TAU); z.fill();
      z.fillStyle = '#262924'; z.beginPath(); z.arc(-0.5, 0.8, gr * 0.34, 0, TAU); z.fill();
      z.save(); z.translate(-0.5, 0.8); z.rotate(-Math.PI / 4);
      z.fillStyle = '#f2f6ee'; z.fillRect(-gr * 0.72, -0.85, gr * 1.44, 1.7);
      z.restore();
    }
    z.restore();
    _engBaySpr = { c: off.c, w: wi, h: hi, dd, dw: cw / ppu, dh: ch / ppu };
    return _engBaySpr;
  }

  // ==================== VISUAL RENDERING: BUILDINGS ====================
  function drawMedBayPhysical(ctx, t) {
    if (!_medBay.built) return;
    const b = _medBay;
    const hw = b.w * 0.5;
    const hh = b.h * 0.5;

    ctx.save();
    ctx.translate(b.x, b.y);

    const spr = getMedBaySpr(b);
    if (spr) {
      ctx.drawImage(spr.c, -spr.dw * 0.5, -spr.dh * 0.5, spr.dw, spr.dh);
      if (b.destroyed) { ctx.restore(); return; }
    } else {
      // Headless VM fallback (no 2D offscreen context)
      if (b.destroyed) {
        ctx.fillStyle = 'rgba(14,12,10,0.62)';
        ctx.beginPath(); ctx.ellipse(0, 1, hw * 1.15, hh * 1.15, 0, 0, TAU); ctx.fill();
        ctx.restore(); return;
      }
      ctx.fillStyle = '#aeb5b0';
      ctx.fillRect(-hw, -hh, b.w, b.h);
    }

    // Live animated HVAC blades (SW roof corner)
    const fx = -hw + 4.4;
    const fy = hh - 4.4;
    ctx.strokeStyle = '#9aa6a0';
    ctx.lineWidth = 0.7;
    const c0 = Math.cos(b.fanPhase) * 1.6, s0 = Math.sin(b.fanPhase) * 1.6;
    ctx.beginPath();
    ctx.moveTo(fx - c0, fy - s0); ctx.lineTo(fx + c0, fy + s0);
    ctx.moveTo(fx + s0, fy - c0); ctx.lineTo(fx - s0, fy + c0);
    ctx.stroke();

    // Live animated sliding triage bay doors on NORTH facade (facing courtyard!)
    const dw = b.w * 0.44;
    const dh = 3.2;
    const dy = -hh - 2.6;
    const slide = b.doorOpen * (dw * 0.44);
    ctx.fillStyle = b.doorOpen > 0.08 ? '#aef5ff' : '#263235';
    ctx.fillRect(-dw * 0.5, dy, dw, dh);
    const leafW = Math.max(1.2, dw * 0.5 - slide);
    ctx.fillStyle = '#737d79';
    ctx.fillRect(-dw * 0.5, dy, leafW, dh);
    ctx.fillRect(dw * 0.5 - leafW, dy, leafW, dh);
    ctx.strokeStyle = '#2d3431';
    ctx.lineWidth = 0.5;
    ctx.strokeRect(-dw * 0.5, dy, leafW, dh);
    ctx.strokeRect(dw * 0.5 - leafW, dy, leafW, dh);

    if (b.maxHp > 0 && b.hp < b.maxHp * 0.6) {
      ctx.strokeStyle = 'rgba(28,24,22,0.72)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(hw * 0.3, -hh * 0.8);
      ctx.lineTo(hw * 0.1, -hh * 0.1);
      ctx.lineTo(hw * 0.55, hh * 0.35);
      ctx.stroke();
    }

    if (b.hitFlash > 0) {
      ctx.globalAlpha = clamp(b.hitFlash * 2.2, 0, 0.7);
      ctx.fillStyle = '#ffd2be';
      ctx.fillRect(-hw, -hh, b.w, b.h);
      ctx.globalAlpha = 1;
    }

    ctx.restore();
  }

  function drawEngBayPhysical(ctx, t) {
    if (!_engBay.built) return;
    const b = _engBay;
    const hw = b.w * 0.5;
    const hh = b.h * 0.5;

    ctx.save();
    ctx.translate(b.x, b.y);

    const spr = getEngBaySpr(b);
    if (spr) {
      ctx.drawImage(spr.c, -spr.dw * 0.5, -spr.dh * 0.5, spr.dw, spr.dh);
      if (b.destroyed) { ctx.restore(); return; }
    } else {
      if (b.destroyed) {
        ctx.fillStyle = 'rgba(14,12,10,0.64)';
        ctx.beginPath(); ctx.ellipse(0, 1, hw * 1.15, hh * 1.15, 0, 0, TAU); ctx.fill();
        ctx.restore(); return;
      }
      ctx.fillStyle = '#545a53';
      ctx.fillRect(-hw, -hh, b.w, b.h);
    }

    // Live animated sliding welding bay doors on NORTH facade (facing courtyard!)
    const dw = b.w * 0.46;
    const dh = 3.2;
    const dy = -hh - 2.6;
    const slide = b.doorOpen * (dw * 0.44);
    ctx.fillStyle = b.doorOpen > 0.08 ? '#ffd275' : '#26241f';
    ctx.fillRect(-dw * 0.5, dy, dw, dh);
    const leafW = Math.max(1.2, dw * 0.5 - slide);
    ctx.fillStyle = '#8b6e32';
    ctx.fillRect(-dw * 0.5, dy, leafW, dh);
    ctx.fillRect(dw * 0.5 - leafW, dy, leafW, dh);
    ctx.strokeStyle = '#2d2616';
    ctx.lineWidth = 0.5;
    ctx.strokeRect(-dw * 0.5, dy, leafW, dh);
    ctx.strokeRect(dw * 0.5 - leafW, dy, leafW, dh);

    if (b.maxHp > 0 && b.hp < b.maxHp * 0.6) {
      ctx.strokeStyle = 'rgba(24,20,16,0.75)';
      ctx.lineWidth = 0.85;
      ctx.beginPath();
      ctx.moveTo(-hw * 0.2, -hh * 0.75);
      ctx.lineTo(hw * 0.25, 0);
      ctx.lineTo(hw * 0.1, hh * 0.6);
      ctx.stroke();
    }

    if (b.hitFlash > 0) {
      ctx.globalAlpha = clamp(b.hitFlash * 2.2, 0, 0.7);
      ctx.fillStyle = '#ffdc96';
      ctx.fillRect(-hw, -hh, b.w, b.h);
      ctx.globalAlpha = 1;
    }

    ctx.restore();
  }

  // ==================== VISUAL RENDERING: DOWNED SOLDIERS, MEDICS & ENGINEERS ====================
  function drawDownedSoldier(ctx, s, t) {
    // Prefer AAA prone friendly sprite from v2_models_infantry.js on Medium HQ / High AAA
    let drewAAA = false;
    if (V2.infantry && typeof V2.infantry.drawDownedFriendly === 'function' && _api && _api.isHQ && _api.isHQ()) {
      drewAAA = !!V2.infantry.drawDownedFriendly(ctx, s, t);
    }

    ctx.save();
    ctx.translate(s.x, s.y);

    if (!drewAAA) {
      // Fallback (Low preset or if v2_models_infantry.js is unavailable)
      const kit = (_api && typeof _api.solKit === 'function') ? _api.solKit(s) : null;
      const era = kit ? clamp(kit.e | 0, 0, 5) : 1;
      const bodyCol = _KIT_BODY[era];
      const helmCol = _KIT_HELM[era];

      // Soft ground shadow
      ctx.fillStyle = 'rgba(0,0,0,0.36)';
      ctx.beginPath();
      ctx.ellipse(0.8, 1.4, 6.2, 3.6, s._downAng || 0, 0, TAU);
      ctx.fill();

      // Prone soldier torso & legs
      ctx.save();
      ctx.rotate(s._downAng || 0);
      // Dropped rifle next to soldier
      ctx.fillStyle = '#1b1d1a';
      ctx.fillRect(-2.5, 4.2, 8.2, 1.1);
      ctx.fillStyle = era >= 4 ? '#38414a' : '#5c3f24';
      ctx.fillRect(-4.2, 4.1, 2.2, 1.3);

      // Legs / boots
      ctx.fillStyle = bodyCol;
      ctx.fillRect(-5.8, -1.8, 4.2, 1.6);
      ctx.fillRect(-5.4, 0.4, 4.0, 1.6);
      // Torso
      ctx.fillStyle = bodyCol;
      ctx.beginPath();
      ctx.ellipse(0, 0, 3.8, 2.7, 0, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = '#1f2612';
      ctx.lineWidth = 0.5;
      ctx.stroke();
      // White field bandage strip
      ctx.fillStyle = '#f2f4ef';
      ctx.fillRect(-0.8, -2.3, 1.5, 4.6);
      // Tilted helmet
      ctx.fillStyle = helmCol;
      ctx.beginPath();
      ctx.arc(3.6, -0.3, 2.4, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = '#1f2612';
      ctx.lineWidth = 0.45;
      ctx.stroke();
      ctx.restore();
    }

    // Pulsing crimson triage ring (always overlaid cleanly on top of AAA or fallback prone body)
    const pulse = 0.55 + 0.45 * Math.sin(t * 7 + s.x * 0.1);
    ctx.globalAlpha = 0.45 + 0.45 * pulse;
    ctx.strokeStyle = '#ff4848';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.arc(0, 0, 8.2 + pulse * 1.8, 0, TAU);
    ctx.stroke();
    ctx.globalAlpha = 1;

    // If no Med Bay, show slow self-recovery progress arc
    if (!_medBay.built || _medBay.destroyed) {
      const frac = clamp((s._downT || 0) / (s._selfReviveDur || SELF_REVIVE_NO_BAY), 0, 1);
      ctx.strokeStyle = 'rgba(130,245,165,0.85)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, 10.6, -Math.PI / 2, -Math.PI / 2 + frac * TAU);
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawMedicFigure(ctx, m, t) {
    if (m.state === 'idle') return;
    const stride = m.moving ? Math.sin(m.stridePhase) : 0;

    ctx.save();
    ctx.translate(m.x, m.y);
    ctx.rotate(m.ang);

    // If carrying a patient on stretcher, draw the stretcher + wounded soldier tinted to their solKit era!
    if (m.carrying) {
      const kit = (_api && typeof _api.solKit === 'function') ? _api.solKit(m.carrying) : null;
      const era = kit ? clamp(kit.e | 0, 0, 5) : 1;
      const bodyCol = _KIT_BODY[era];
      const helmCol = _KIT_HELM[era];

      ctx.save();
      ctx.translate(-5.8, 0);
      // Stretcher shadow
      ctx.fillStyle = 'rgba(0,0,0,0.34)';
      ctx.fillRect(-5.8, -3.2, 12.2, 7.6);
      // Wooden/aluminum stretcher poles
      ctx.fillStyle = '#c8c4b4';
      ctx.fillRect(-6.8, -3.3, 14.0, 0.9);
      ctx.fillRect(-6.8, 2.4, 14.0, 0.9);
      // Canvas bed
      ctx.fillStyle = '#9aa188';
      ctx.fillRect(-5.2, -2.5, 10.6, 5.0);
      // Patient body on stretcher (matched to squad Infantry Kit era!)
      ctx.fillStyle = bodyCol;
      ctx.fillRect(-4.2, -1.8, 7.2, 3.6);
      // White blanket/bandage
      ctx.fillStyle = '#eef2ee';
      ctx.fillRect(-1.8, -1.8, 3.4, 3.6);
      // Patient helmet (matched to squad Infantry Kit era + exo visor on T4/T5!)
      ctx.fillStyle = helmCol;
      ctx.beginPath();
      ctx.arc(3.4, 0, 2.0, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = '#1b1f1c';
      ctx.lineWidth = 0.4;
      ctx.stroke();
      if (era >= 4) {
        ctx.fillStyle = era === 5 ? '#7ef0ff' : '#4ec4ff';
        ctx.fillRect(4.3, -1.0, 0.9, 2.0);
      }
      ctx.restore();
    }

    // Medic ground shadow
    ctx.fillStyle = 'rgba(0,0,0,0.34)';
    ctx.beginPath();
    ctx.ellipse(0.8, 1.2, 4.2, 4.9, 0, 0, TAU);
    ctx.fill();

    // Sprinting boots
    if (m.moving) {
      ctx.fillStyle = '#1f231e';
      ctx.fillRect(stride * 2.8 - 1.1, -3.4, 2.3, 1.7);
      ctx.fillRect(-stride * 2.8 - 1.1, 1.7, 2.3, 1.7);
    }

    // White medpack on back (with tiny red cross)
    if (!m.carrying) {
      ctx.fillStyle = '#eef2ee';
      ctx.fillRect(-5.2, -2.5, 2.6, 5.0);
      ctx.fillStyle = '#e03030';
      ctx.fillRect(-4.3, -1.2, 0.8, 2.4);
      ctx.fillRect(-5.0, -0.4, 2.2, 0.8);
    }

    // Torso / olive-slate medic jacket with crisp white armbands
    ctx.fillStyle = '#475c4a';
    ctx.beginPath();
    ctx.ellipse(0, 0, 3.1, 4.6, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#1d261e';
    ctx.lineWidth = 0.55;
    ctx.stroke();

    ctx.fillStyle = '#f2f5f2';
    ctx.fillRect(-0.8, -4.5, 1.8, 1.5);
    ctx.fillRect(-0.8, 3.0, 1.8, 1.5);

    // Crisp White Helmet with bold Red Cross!
    ctx.fillStyle = '#f6f8f5';
    ctx.beginPath();
    ctx.arc(0.4, 0, 2.9, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#333a35';
    ctx.lineWidth = 0.55;
    ctx.stroke();

    ctx.fillStyle = '#e42c2c';
    ctx.fillRect(-1.1, -0.55, 3.0, 1.1);
    ctx.fillRect(-0.15, -1.5, 1.1, 3.0);

    // Pickup triage pulse
    if (m.state === 'pickup') {
      const p = 0.5 + 0.5 * Math.sin(t * 20);
      ctx.strokeStyle = `rgba(120,255,175,${p.toFixed(2)})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(3.5, 0, 4.5, 0, TAU);
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawEngineerFigure(ctx, e, t) {
    if (e.state === 'idle') return;
    const stride = e.moving ? Math.sin(e.stridePhase) : 0;
    const welding = e.state === 'welding';

    ctx.save();
    ctx.translate(e.x, e.y);
    ctx.rotate(e.ang);

    // Ground shadow
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(0.8, 1.2, 4.2, 5.0, 0, 0, TAU);
    ctx.fill();

    // Sprinting boots
    if (e.moving) {
      ctx.fillStyle = '#1f201d';
      ctx.fillRect(stride * 2.8 - 1.1, -3.4, 2.3, 1.7);
      ctx.fillRect(-stride * 2.8 - 1.1, 1.7, 2.3, 1.7);
    }

    // Tool backpack
    ctx.fillStyle = '#5c4b22';
    ctx.fillRect(-5.0, -2.6, 2.6, 5.2);
    ctx.fillStyle = '#c89b32';
    ctx.fillRect(-4.6, -2.0, 1.0, 4.0);

    // Torso (charcoal utility jacket + amber high-vis safety harness)
    ctx.fillStyle = '#3c4246';
    ctx.beginPath();
    ctx.ellipse(0, 0, 3.2, 4.7, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#1c1f21';
    ctx.lineWidth = 0.55;
    ctx.stroke();

    ctx.fillStyle = '#f0ad28';
    ctx.fillRect(-1.1, -4.2, 1.3, 8.4);

    // Welding torch / wrench held forward
    const reach = welding ? 6.2 : 4.6;
    ctx.strokeStyle = '#9aa4ac';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(1.5, 2.2);
    ctx.lineTo(reach, 0.3);
    ctx.stroke();
    ctx.fillStyle = '#d69924';
    ctx.fillRect(reach - 1.4, -0.5, 2.0, 1.6);

    // Bright Amber Hardhat with specular highlight!
    ctx.fillStyle = '#f2b129';
    ctx.beginPath();
    ctx.arc(0.4, 0, 3.0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#4a3308';
    ctx.lineWidth = 0.55;
    ctx.stroke();
    // Hardhat ridge & visor sheen
    ctx.fillStyle = '#ffe599';
    ctx.fillRect(-1.0, -0.6, 2.8, 1.2);

    ctx.restore();
  }

  // ==================== BRIGHT OVERLAYS, SPARKS, BARS & SILO RETICLE ====================
  function drawMiniBar(ctx, x, y, w, h, frac, fillCol) {
    const f = clamp(frac, 0, 1);
    ctx.fillStyle = 'rgba(8,12,10,0.82)';
    ctx.fillRect(x - w * 0.5 - 1, y - 1, w + 2, h + 2);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(x - w * 0.5, y, w, h);
    ctx.fillStyle = fillCol;
    ctx.fillRect(x - w * 0.5, y, w * f, h);
  }

  function drawPhysicalLayer(ctx, G, t) {
    drawMedBayPhysical(ctx, t);
    drawEngBayPhysical(ctx, t);

    // Draw downed squad soldiers (standing ones are rendered by index.html)
    if (G && G.sold) {
      for (let i = 1; i < G.sold.length; i++) {
        const s = G.sold[i];
        if (s && s._down && !s._inMedBay && !s._carriedBy) {
          drawDownedSoldier(ctx, s, t);
        }
      }
    }

    // Draw active Medics & Engineers
    for (let i = 0; i < _medics.length; i++) {
      drawMedicFigure(ctx, _medics[i], t);
    }
    for (let i = 0; i < _engineers.length; i++) {
      drawEngineerFigure(ctx, _engineers[i], t);
    }
  }

  function drawBrightLayer(ctx, G, t, sc) {
    const invSc = Math.max(0.65, 1 / (sc || 1));

    // 1. Med Bay glowing triage beacon, HP bar, & healing progress bar
    if (_medBay.built) {
      const b = _medBay;
      let treating = 0;
      let bestHealProg = 0;
      if (G && G.sold) {
        for (let i = 1; i < G.sold.length; i++) {
          const s = G.sold[i];
          if (s && s._inMedBay) {
            treating++;
            const p = clamp((s._healT || 0) / Math.max(0.2, s._healDur || 3), 0, 1);
            if (p > bestHealProg) bestHealProg = p;
          }
        }
      }

      if (!b.destroyed) {
        // Subtle triage red-cross beacon pulse on roof
        const pulse = treating > 0 ? (0.55 + 0.45 * Math.sin(t * 9)) : (0.18 + 0.12 * Math.sin(t * 3));
        ctx.fillStyle = `rgba(255,75,75,${(pulse * 0.35).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(b.x + 0.5, b.y + 0.8, Math.min(b.w, b.h) * 0.48, 0, TAU);
        ctx.fill();

        // Bay HP bar if damaged (clear of North doorway)
        if (b.maxHp > 0 && b.hp < b.maxHp * 0.995) {
          const frac = b.hp / b.maxHp;
          drawMiniBar(ctx, b.x, b.y - b.h * 0.5 - 8.2, b.w * 0.95, 2.6, frac, frac < 0.35 ? '#ff5447' : frac < 0.65 ? '#ffbe4a' : '#7ae88c');
        }

        // Triage healing progress bar when treating wounded soldiers
        if (treating > 0) {
          const barY = b.y - b.h * 0.5 - (b.hp < b.maxHp * 0.995 ? 12.8 : 8.5);
          drawMiniBar(ctx, b.x, barY, b.w * 0.95, 3.0, bestHealProg, '#5bf2a8');
          ctx.font = `800 ${Math.max(7, Math.min(10, 8.5 * invSc)).toFixed(1)}px Oxanium,sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillStyle = '#d8ffe8';
          ctx.fillText('+' + treating, b.x, barY - 2.2);
        }
      } else {
        ctx.font = `800 ${Math.max(6.5, Math.min(9.5, 7.5 * invSc)).toFixed(1)}px Oxanium,sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(255,115,100,0.88)';
        ctx.fillText('MED LOST', b.x, b.y - b.h * 0.5 - 4);
      }
    }

    // 2. Engineering Bay glowing beacon & HP bar
    if (_engBay.built) {
      const b = _engBay;
      let activeEng = 0;
      for (let i = 0; i < _engineers.length; i++) {
        if (_engineers[i].state !== 'idle') activeEng++;
      }

      if (!b.destroyed) {
        if (activeEng > 0) {
          const pulse = 0.5 + 0.5 * Math.sin(t * 10);
          ctx.fillStyle = `rgba(255,190,65,${(0.16 + 0.22 * pulse).toFixed(2)})`;
          ctx.beginPath();
          ctx.arc(b.x - 0.5, b.y + 0.8, Math.min(b.w, b.h) * 0.48, 0, TAU);
          ctx.fill();
        }
        if (b.maxHp > 0 && b.hp < b.maxHp * 0.995) {
          const frac = b.hp / b.maxHp;
          drawMiniBar(ctx, b.x, b.y - b.h * 0.5 - 8.2, b.w * 0.95, 2.6, frac, frac < 0.35 ? '#ff5447' : frac < 0.65 ? '#ffbe4a' : '#7ae88c');
        }
      } else {
        ctx.font = `800 ${Math.max(6.5, Math.min(9.5, 7.5 * invSc)).toFixed(1)}px Oxanium,sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(255,165,85,0.88)';
        ctx.fillText('ENG LOST', b.x, b.y - b.h * 0.5 - 4);
      }
    }

    // 3. Floating red-cross icons above downed soldiers & healed flashes
    if (G && G.sold) {
      for (let i = 1; i < G.sold.length; i++) {
        const s = G.sold[i];
        if (!s) continue;
        if (s._down && !s._inMedBay && !s._carriedBy) {
          const bob = Math.sin(t * 7 + i) * 1.6;
          const iy = s.y - 10.5 + bob;
          ctx.fillStyle = 'rgba(255,255,255,0.95)';
          ctx.beginPath();
          ctx.arc(s.x, iy, 3.6, 0, TAU);
          ctx.fill();
          ctx.fillStyle = '#e62e2e';
          ctx.fillRect(s.x - 2.3, iy - 0.8, 4.6, 1.6);
          ctx.fillRect(s.x - 0.8, iy - 2.3, 1.6, 4.6);
        } else if (s._healedFlash > 0) {
          ctx.strokeStyle = `rgba(115,255,165,${(s._healedFlash * 0.75).toFixed(2)})`;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(s.x, s.y, 7 + (1 - s._healedFlash) * 7, 0, TAU);
          ctx.stroke();
        }
      }
    }

    // 4. Damaged / Disabled interior equipment overlays, HP bars & repair progress rings
    const equip = collectInteriorEquipment(G);
    for (let i = 0; i < equip.length; i++) {
      const u = equip[i];
      if (!u) continue;
      const er = u._boR || 10;

      if (u._boDown) {
        // Charred disabled halo
        ctx.fillStyle = 'rgba(18,16,14,0.48)';
        ctx.beginPath();
        ctx.arc(u.x, u.y, er * 0.95, 0, TAU);
        ctx.fill();

        // Pulsing offline warning ring
        const pulse = 0.45 + 0.55 * Math.sin(t * 8 + i);
        ctx.globalAlpha = pulse;
        ctx.strokeStyle = '#ff703e';
        ctx.lineWidth = 1.3;
        ctx.setLineDash(_DASH_OFFLINE);
        ctx.beginPath();
        ctx.arc(u.x, u.y, er + 1.5, 0, TAU);
        ctx.stroke();
        ctx.setLineDash(_DASH_EMPTY);
        ctx.globalAlpha = 1;

        // Repair progress ring (blue-cyan when engineer welding, amber when slow field jury-rig)
        const prog = clamp(u._boRepairProg || 0, 0, 1);
        if (prog > 0.01) {
          ctx.strokeStyle = u._boEngId ? '#7ceeff' : '#ffba52';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.arc(u.x, u.y, er + 4.2, -Math.PI / 2, -Math.PI / 2 + prog * TAU);
          ctx.stroke();
        }

        // Crisp mini wrench/offline pill badge above disabled emplacement
        const by = u.y - er - 4.5;
        ctx.fillStyle = 'rgba(26,14,12,0.88)';
        ctx.beginPath();
        ctx.arc(u.x, by, 3.8, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = u._boEngId ? '#7ceeff' : '#ff8a50';
        ctx.lineWidth = 0.9;
        ctx.stroke();
        ctx.fillStyle = u._boEngId ? '#b8f7ff' : '#ffd27a';
        ctx.font = '800 5.6px Oxanium,sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(u._boEngId ? '⚡' : '!', u.x, by + 0.3);
        ctx.textBaseline = 'alphabetic';
      } else if (u._boMaxHp > 0 && u._boHp < u._boMaxHp * 0.995) {
        const frac = u._boHp / u._boMaxHp;
        drawMiniBar(ctx, u.x, u.y - er - 4.5, Math.max(15, er * 1.5), 2.3, frac, frac < 0.35 ? '#ff5447' : frac < 0.65 ? '#ffbe4a' : '#7ae88c');
      }
    }

    // 5. Bright blue-white welding arc flashes (cached glow sprite, zero per-frame gradients!) & pooled sparks!
    const weldSpr = getWeldGlowSpr();
    for (let i = 0; i < _engineers.length; i++) {
      const e = _engineers[i];
      if (e.state !== 'welding') continue;
      const tipX = e.x + Math.cos(e.ang) * 6.0;
      const tipY = e.y + Math.sin(e.ang) * 6.0;
      const flk = 0.55 + 0.45 * Math.sin(t * 58 + i * 7.3);
      const gr = 8.5 + flk * 4.5;

      if (weldSpr) {
        ctx.globalAlpha = flk;
        ctx.drawImage(weldSpr, tipX - gr, tipY - gr, gr * 2, gr * 2);
        ctx.globalAlpha = 1;
      } else {
        ctx.globalAlpha = 0.65 * flk;
        ctx.fillStyle = '#78eaff';
        ctx.beginPath(); ctx.arc(tipX, tipY, gr * 0.6, 0, TAU); ctx.fill();
        ctx.globalAlpha = 1;
      }

      // Core hot white arc star
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(tipX, tipY, 1.4 + flk * 1.1, 0, TAU);
      ctx.fill();
    }

    if (_weldSparkN > 0) {
      for (let pass = 0; pass < 2; pass++) {
        const wantHot = pass === 0;
        ctx.fillStyle = wantHot ? '#b9f4ff' : '#ffd670';
        const rad = wantHot ? 1.15 : 0.95;
        for (let i = 0; i < _weldSparkN; i++) {
          const p = _weldSparks[i];
          if (p.hot !== wantHot) continue;
          ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
          ctx.beginPath();
          ctx.arc(p.x, p.y, rad, 0, TAU);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    }

    // 6. Online / recovery expansion rings & blast echoes (zero-alloc fixed pools)
    for (let i = 0; i < _onlineRingN; i++) {
      const r = _onlineRings[i];
      const k = clamp(r.t / r.dur, 0, 1);
      ctx.globalAlpha = (1 - k) * 0.85;
      ctx.strokeStyle = r.col === '120,255,165' ? '#78ffa5' : '#6eebff';
      ctx.lineWidth = 1.8 * (1 - k * 0.5);
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r + k * 14, 0, TAU);
      ctx.stroke();
    }

    if (_impactEchoN > 0) {
      ctx.strokeStyle = '#ff734b';
      ctx.lineWidth = 1.2;
      for (let i = 0; i < _impactEchoN; i++) {
        const e = _impactEchoes[i];
        const k = clamp(e.t / e.dur, 0, 1);
        ctx.globalAlpha = (1 - k) * 0.42;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r * (0.25 + k * 0.75), 0, TAU);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;

    // 7. Manual Missile Silo Reticle & Queued Drop Target Marker
    drawSiloReticles(ctx, t, sc);
  }

  function drawSiloReticles(ctx, t, sc) {
    if (!getL('silo')) return;
    const invSc = Math.max(0.7, 1 / (sc || 1));
    const R = (_api && typeof _api.siloR === 'function') ? _api.siloR() : 175;

    // Queued drop marker while silo is cooling down
    if (_silo.queued && !_silo.armed) {
      const qx = _silo.queued.x;
      const qy = _silo.queued.y;
      const pulse = 0.55 + 0.45 * Math.sin(t * 7);

      ctx.save();
      ctx.translate(qx, qy);
      ctx.fillStyle = `rgba(255,145,50,${(0.06 + 0.04 * pulse).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(0, 0, R, 0, TAU);
      ctx.fill();

      ctx.strokeStyle = '#ffba4e';
      ctx.globalAlpha = 0.65 + 0.25 * pulse;
      ctx.lineWidth = 1.8 * invSc;
      _dash2[0] = 8 * invSc; _dash2[1] = 6 * invSc;
      ctx.setLineDash(_dash2);
      ctx.lineDashOffset = -t * 16;
      ctx.beginPath();
      ctx.arc(0, 0, R, 0, TAU);
      ctx.stroke();
      ctx.setLineDash(_DASH_EMPTY);
      ctx.globalAlpha = 1;

      // Center lock cross
      const csz = 12 * invSc;
      ctx.beginPath();
      ctx.moveTo(-csz, 0); ctx.lineTo(csz, 0);
      ctx.moveTo(0, -csz); ctx.lineTo(0, csz);
      ctx.stroke();

      const lbl = 'SILO LOCK · ' + Math.ceil(_silo.cdLeft) + 's';
      drawReticleLabel(ctx, 0, -R - 12 * invSc, lbl, '#ffe090', invSc);
      ctx.restore();
    }

    // Active Manual Silo Targeting Reticle
    if (_silo.armed) {
      const ax = _silo.lastAimX;
      const ay = _silo.lastAimY;
      const pulse = 0.5 + 0.5 * Math.sin(t * 10);
      const isReady = _silo.ready || _silo.cdLeft <= 0.05;

      ctx.save();
      ctx.translate(ax, ay);

      // Dramatic crimson-gold blast zone fill (crisp layered discs, zero per-frame radial gradients!)
      ctx.fillStyle = isReady ? '#ff3a2a' : '#ff9830';
      ctx.globalAlpha = isReady ? (0.09 + 0.04 * pulse) : 0.08;
      ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.fill();
      ctx.globalAlpha = isReady ? (0.11 + 0.05 * pulse) : 0.09;
      ctx.beginPath(); ctx.arc(0, 0, R * 0.48, 0, TAU); ctx.fill();
      ctx.globalAlpha = 1;

      // Solid outer blast perimeter
      ctx.strokeStyle = isReady ? '#ff4c3a' : '#ffbc4e';
      ctx.globalAlpha = isReady ? (0.82 + 0.18 * pulse) : 0.85;
      ctx.lineWidth = 2.4 * invSc;
      ctx.beginPath();
      ctx.arc(0, 0, R, 0, TAU);
      ctx.stroke();
      ctx.globalAlpha = 1;

      // Rotating dashed tactical warning ring
      ctx.strokeStyle = isReady ? 'rgba(255,214,105,0.82)' : 'rgba(255,220,145,0.65)';
      ctx.lineWidth = 1.4 * invSc;
      _dash2[0] = 10 * invSc; _dash2[1] = 8 * invSc;
      ctx.setLineDash(_dash2);
      ctx.lineDashOffset = -t * 28;
      ctx.beginPath();
      ctx.arc(0, 0, R * 0.88, 0, TAU);
      ctx.stroke();
      ctx.setLineDash(_DASH_EMPTY);

      // Inner core lethal ring
      ctx.strokeStyle = isReady ? 'rgba(255,120,85,0.62)' : 'rgba(255,195,95,0.52)';
      ctx.lineWidth = 1.2 * invSc;
      ctx.beginPath();
      ctx.arc(0, 0, R * 0.42, 0, TAU);
      ctx.stroke();

      // Cardinal heavy crosshair ticks
      ctx.strokeStyle = '#ffdf88';
      ctx.lineWidth = 2.0 * invSc;
      const tickIn = R * 0.78;
      const tickOut = R + 12 * invSc;
      for (let k = 0; k < 4; k++) {
        const a = k * Math.PI * 0.5;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * tickIn, Math.sin(a) * tickIn);
        ctx.lineTo(Math.cos(a) * tickOut, Math.sin(a) * tickOut);
        ctx.stroke();
      }

      // Center precision crosshair + nuclear pip
      const cR = 14 * invSc;
      ctx.strokeStyle = '#fff5cc';
      ctx.lineWidth = 1.6 * invSc;
      ctx.beginPath();
      ctx.arc(0, 0, cR, 0, TAU);
      ctx.moveTo(-cR * 1.5, 0); ctx.lineTo(-cR * 0.45, 0);
      ctx.moveTo(cR * 0.45, 0); ctx.lineTo(cR * 1.5, 0);
      ctx.moveTo(0, -cR * 1.5); ctx.lineTo(0, -cR * 0.45);
      ctx.moveTo(0, cR * 0.45); ctx.lineTo(0, cR * 1.5);
      ctx.stroke();

      ctx.fillStyle = isReady ? '#ff4a3a' : '#ffbd4a';
      ctx.beginPath();
      ctx.arc(0, 0, 3.6 * invSc, 0, TAU);
      ctx.fill();

      const bannerTxt = isReady
        ? 'TAP MAP TO DROP SILO'
        : ('QUEUE SILO DROP · READY IN ' + Math.ceil(_silo.cdLeft) + 's');
      drawReticleLabel(ctx, 0, -R - 18 * invSc, bannerTxt, isReady ? '#ffdf82' : '#ffd588', invSc);

      ctx.restore();
    }
  }

  function drawReticleLabel(ctx, x, y, text, color, invSc) {
    const fz = Math.max(10, 12.5 * invSc);
    ctx.font = `800 ${fz.toFixed(1)}px Oxanium,sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(text).width;
    const padX = 9 * invSc;
    const padY = 5.5 * invSc;
    ctx.fillStyle = 'rgba(18,10,10,0.86)';
    ctx.fillRect(x - tw * 0.5 - padX, y - fz * 0.5 - padY * 0.5, tw + padX * 2, fz + padY);
    ctx.strokeStyle = 'rgba(255,110,75,0.72)';
    ctx.lineWidth = 1.1 * invSc;
    ctx.strokeRect(x - tw * 0.5 - padX, y - fz * 0.5 - padY * 0.5, tw + padX * 2, fz + padY);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
    ctx.textBaseline = 'alphabetic';
  }

  // ==================== QA / PUBLIC API ====================
  function resetRunState() {
    _sigWl = -1; _sigMl = -1; _sigRl = -1; _sigWantMed = -1; _sigWantEng = -1; _sigPhI = -1;
    _lastWaveCleared = 0;
    _lastDownFeedT = -99;
    _lastEquipFeedT = -99;
    _weldSparkN = 0;
    _onlineRingN = 0;
    _impactEchoN = 0;

    _medBay.built = false;
    _medBay.destroyed = false;
    _medBay.hp = 0;
    _medBay.maxHp = 0;
    _medBay.warned50 = false;
    _medBay.doorOpen = 0;
    _medBay.hitFlash = 0;
    _medBay._boEngId = null;

    _engBay.built = false;
    _engBay.destroyed = false;
    _engBay.hp = 0;
    _engBay.maxHp = 0;
    _engBay.warned50 = false;
    _engBay.doorOpen = 0;
    _engBay.hitFlash = 0;
    _engBay._boEngId = null;

    _medics = [];
    _engineers = [];

    _silo.armed = false;
    _silo.ready = false;
    _silo.windowActive = false;
    _silo.windowLeft = 0;
    _silo.cdLeft = 0;
    _silo.queued = null;
    _silo.launches = 0;
    _silo.manualLaunches = 0;
    if (_api && _api.G) _api.G.siloArmed = false;

    loadSiloMode();
  }

  const BaseOpsAPI = {
    getObstacles() {
      const obs = [];
      if (_medBay.built && !_medBay.destroyed) {
        obs.push({ x: _medBay.x, y: _medBay.y, r: _medBay.r, k: 'medbay' });
      }
      if (_engBay.built && !_engBay.destroyed) {
        obs.push({ x: _engBay.x, y: _engBay.y, r: _engBay.r, k: 'engbay' });
      }
      return obs;
    },

    getBays() {
      return {
        medBay: { ..._medBay },
        engBay: { ..._engBay }
      };
    },

    getMedics() {
      return _medics.map(m => ({
        id: m.id, state: m.state, x: m.x, y: m.y, carrying: !!m.carrying
      }));
    },

    getEngineers() {
      return _engineers.map(e => ({
        id: e.id, state: e.state, x: e.x, y: e.y, targetKind: e.targetKind,
        weldProg: e.state === 'welding' ? clamp(e.weldT / Math.max(0.2, e.weldDur), 0, 1) : 0
      }));
    },

    getTrackedEquipment() {
      const G = _api && _api.G;
      return collectInteriorEquipment(G).map((u, idx) => ({
        idx,
        kind: u._boKind,
        x: u.x,
        y: u.y,
        hp: u._boHp || 0,
        maxHp: u._boMaxHp || 0,
        down: !!u._boDown,
        repairing: !!u._boEngId,
        repairProg: u._boRepairProg || 0
      }));
    },

    // QA hook: down squad soldier by index (G.sold[0] Commander is ALWAYS IMMUNE!)
    downSoldier(idx) {
      const G = _api && _api.G;
      if (!G || !G.sold || !G.sold.length) return { ok: false, reason: 'no-soldiers' };
      syncBays(G, false);

      if (idx === 0) {
        return { ok: false, reason: 'commander-immune', commanderImmune: true };
      }

      let target = null;
      let targetIdx = -1;
      if (typeof idx === 'number' && idx >= 1 && idx < G.sold.length) {
        target = G.sold[idx];
        targetIdx = idx;
      } else {
        for (let i = 1; i < G.sold.length; i++) {
          const s = G.sold[i];
          if (s && !s._down && !s._inMedBay && !s._carriedBy) {
            target = s;
            targetIdx = i;
            break;
          }
        }
      }
      if (!target) return { ok: false, reason: 'no-standing-squad-soldier' };
      const ok = downSquadSoldier(target, false);
      return { ok, idx: targetIdx, x: target.x, y: target.y };
    },

    // QA hook: break interior equipment by index or kind string
    breakEquipment(idxOrKind) {
      const G = _api && _api.G;
      if (!G) return { ok: false, reason: 'no-run' };
      syncBays(G, false);
      const equip = collectInteriorEquipment(G);
      if (!equip.length) return { ok: false, reason: 'no-interior-equipment' };

      let target = null;
      let targetIdx = -1;
      if (typeof idxOrKind === 'number' && idxOrKind >= 0 && idxOrKind < equip.length) {
        target = equip[idxOrKind];
        targetIdx = idxOrKind;
      } else if (typeof idxOrKind === 'string') {
        for (let i = 0; i < equip.length; i++) {
          if (equip[i]._boKind === idxOrKind && !equip[i]._boDown) {
            target = equip[i];
            targetIdx = i;
            break;
          }
        }
      } else {
        for (let i = 0; i < equip.length; i++) {
          if (!equip[i]._boDown) {
            target = equip[i];
            targetIdx = i;
            break;
          }
        }
      }
      if (!target) return { ok: false, reason: 'no-active-equipment' };
      const ok = disableEquipment(target, false);
      return { ok, idx: targetIdx, kind: target._boKind, x: target.x, y: target.y };
    },

    // QA hook: directly damage or destroy Med Bay / Engineering Bay
    damageBay(which, amount) {
      const G = _api && _api.G;
      if (G) syncBays(G, false);
      const bay = which === 'engbay' ? _engBay : _medBay;
      if (!bay.built) return { ok: false, reason: 'bay-not-built' };
      const amt = amount != null ? amount : Math.ceil((bay.maxHp || 500) * 0.45);
      damageBay(bay, amt);
      return { ok: true, bay: bay.k, hp: bay.hp, maxHp: bay.maxHp, destroyed: bay.destroyed };
    },

    // QA hook: trigger a multi-shell courtyard bombardment (mortars/bombs)
    triggerBaseBombardment(opts) {
      const G = _api && _api.G;
      if (!G || !_api.running) return { ok: false, reason: 'not-running' };
      syncBays(G, false);
      const ph = _api.fortHalf ? _api.fortHalf() : 60;
      const count = (opts && opts.count) || 5;
      const dmg = (opts && opts.dmg) || Math.max(getStructHp('soldier') * 1.4, getStructHp('turret') * 0.75);
      const hits = [];

      // Aim impacts at squad soldiers, equipment, and bays so bombardment feels genuinely tactical
      const targets = [];
      if (G.sold && G.sold.length > 1) targets.push({ x: G.sold[1].x, y: G.sold[1].y });
      const equip = collectInteriorEquipment(G);
      if (equip.length) targets.push({ x: equip[0].x, y: equip[0].y });
      if (_medBay.built && !_medBay.destroyed) targets.push({ x: _medBay.x, y: _medBay.y });
      if (_engBay.built && !_engBay.destroyed) targets.push({ x: _engBay.x, y: _engBay.y });

      for (let i = 0; i < count; i++) {
        const tPt = i < targets.length
          ? targets[i]
          : { x: (Math.random() * 2 - 1) * ph * 0.65, y: (Math.random() * 2 - 1) * ph * 0.65 };
        const ev = { x: tPt.x, y: tPt.y, r: 34, dmg, kind: 'mortar', enemy: null };
        onBaseImpact(ev);
        if (_api.boomFx) {
          try { _api.boomFx(ev.x, ev.y, 16, false); } catch (_) {}
        }
        hits.push({ x: ev.x, y: ev.y, dmg });
      }
      return { ok: true, hits: hits.length, stats: this.stats() };
    },

    // Silo controls & v2_input.js interop
    armSilo,
    disarmSilo,
    isSiloArmed() { return !!_silo.armed; },
    confirmSiloTap,
    setSiloMode,

    setSiloReady() {
      const u = getSiloUnit();
      if (!u) return false;
      u.cd = 0;
      _silo.ready = true;
      _silo.cdLeft = 0;
      if (_silo.mode === 'auto') {
        _silo.windowActive = true;
        _silo.windowLeft = SILO_AUTO_WINDOW;
      }
      syncSiloDom(true);
      return true;
    },

    fireSiloAt(x, y) {
      const u = getSiloUnit();
      if (!u) return false;
      if (u.cd > 0.05 && !_silo.ready) {
        // Queue target if still cooling down
        return confirmSiloTap(x, y);
      }
      return launchSiloAt(x, y, true);
    },

    // Unified stats contract (consumed by v2_ui.js telemetry chips + @verifier)
    stats() {
      const G = _api && _api.G;
      let downedSoldiers = 0;
      let treatingSoldiers = 0;
      if (G && G.sold) {
        for (let i = 1; i < G.sold.length; i++) {
          const s = G.sold[i];
          if (!s) continue;
          if (s._inMedBay) treatingSoldiers++;
          else if (s._down || s._carriedBy) downedSoldiers++;
        }
      }

      const equip = collectInteriorEquipment(G);
      let downedEquip = 0;
      let repairingEquip = 0;
      for (let i = 0; i < equip.length; i++) {
        if (equip[i]._boDown) downedEquip++;
        if (equip[i]._boEngId) repairingEquip++;
      }

      let activeMedics = 0;
      for (let i = 0; i < _medics.length; i++) {
        if (_medics[i].state !== 'idle') activeMedics++;
      }
      let activeEngineers = 0;
      for (let i = 0; i < _engineers.length; i++) {
        if (_engineers[i].state !== 'idle') activeEngineers++;
      }

      const cmd = G && G.sold && G.sold[0];
      const cmdStanding = !cmd || (!cmd._down && !cmd._inMedBay && !cmd._carriedBy);

      return {
        downedSoldiers,
        treatingSoldiers,
        medBayBuilt: _medBay.built,
        medBayDestroyed: _medBay.destroyed,
        medBayHp: Math.round(_medBay.hp),
        medBayMaxHp: Math.round(_medBay.maxHp),
        medBayHpPct: _medBay.maxHp > 0 ? clamp(_medBay.hp / _medBay.maxHp, 0, 1) : 0,
        medicCount: _medics.length,
        activeMedics,
        downedEquip,
        repairingEquip,
        engBayBuilt: _engBay.built,
        engBayDestroyed: _engBay.destroyed,
        engBayHp: Math.round(_engBay.hp),
        engBayMaxHp: Math.round(_engBay.maxHp),
        engBayHpPct: _engBay.maxHp > 0 ? clamp(_engBay.hp / _engBay.maxHp, 0, 1) : 0,
        engineerCount: _engineers.length,
        activeEngineers,
        siloMode: _silo.mode,
        siloArmed: _silo.armed,
        siloReady: _silo.ready,
        siloWindowLeft: Math.round(_silo.windowLeft * 100) / 100,
        siloCdLeft: Math.round(_silo.cdLeft * 100) / 100,
        siloQueued: !!_silo.queued,
        siloLaunches: _silo.launches,
        siloManualLaunches: _silo.manualLaunches,
        commanderImmune: cmdStanding
      };
    }
  };

  V2.baseOps = BaseOpsAPI;

  // ==================== HOOK WIRING ====================
  V2.on('boot', function (api) {
    if (_booted) return;
    _booted = true;
    _api = api;
    loadSiloMode();
    ensureSiloDom();
    bindCanvasAndKeys();
    syncSiloDom(true);
  }, -5);

  V2.on('startRun', function (G) {
    resetRunState();
    ensureSiloDom();
    if (G) {
      _lastWaveCleared = (G.st && G.st.wc) || 0;
      if (G.sold) {
        for (let i = 0; i < G.sold.length; i++) {
          const s = G.sold[i];
          if (!s) continue;
          s._down = false; s._inMedBay = false; s._carriedBy = null; s._medAssigned = null;
          s._boMaxHp = 0; s._boHp = 0; s._downT = 0; s._healT = 0;
        }
      }
      const eq = collectInteriorEquipment(G);
      for (let i = 0; i < eq.length; i++) {
        const u = eq[i];
        u._boDown = false; u._boMaxHp = 0; u._boHp = 0; u._boEngId = null; u._boRepairProg = 0; u._boJuryT = 0;
      }
      syncBays(G, true);
    }
    syncSiloDom(true);
  }, 5);

  V2.on('endRun', function () {
    resetRunState();
    syncSiloDom(true);
  }, 5);

  V2.on('pause', function (p) {
    if (p && _silo.armed) disarmSilo();
    syncSiloDom(true);
  });

  V2.on('bgPause', function () {
    if (_silo.armed) disarmSilo();
    syncSiloDom(true);
  });

  V2.on('baseImpact', onBaseImpact, 0);

  V2.on('siloAutoFire', onSiloAutoFireClaim, 0);

  // Suppress downed soldiers, soldiers inside Med Bay / carried, and disabled interior equipment
  V2.on('unitSuppressed', function (ent) {
    if (!ent) return false;
    if (isCommander(ent)) return false;
    return !!(ent._down || ent._inMedBay || ent._carriedBy || ent._boDown);
  }, -5);

  // Hide default standing sprite when squad soldier is down, carried on stretcher, or inside Med Bay
  V2.on('drawSoldier', function (s) {
    if (!s || isCommander(s)) return false;
    return !!(s._down || s._inMedBay || s._carriedBy);
  }, -20);

  V2.on('update', function (dt) {
    if (!_api || !_api.G || !_api.running) return;
    const G = _api.G;
    if (!dt || dt <= 0) return;

    syncBays(G, false);

    // Wave-clear failsafe: revive downed squad soldiers (if no Med Bay) & restore disabled equip (if no Eng Bay)
    const wc = (G.st && G.st.wc) || 0;
    if (wc > _lastWaveCleared) {
      _lastWaveCleared = wc;
      if (!_medBay.built || _medBay.destroyed) {
        if (G.sold) {
          for (let i = 1; i < G.sold.length; i++) {
            if (G.sold[i] && G.sold[i]._down) restoreSoldier(G.sold[i], false);
          }
        }
      }
      if (!_engBay.built || _engBay.destroyed) {
        const eq = collectInteriorEquipment(G);
        for (let i = 0; i < eq.length; i++) {
          if (eq[i]._boDown) restoreEquipment(eq[i]);
        }
      }
    }

    stepMedicsAndPatients(G, dt);
    stepEngineersAndEquipment(G, dt);
    stepSilo(G, dt);
    stepTransientFx(dt);

    _uiSyncAccum += dt;
    if (_uiSyncAccum >= 0.08) {
      _uiSyncAccum = 0;
      syncSiloDom(false);
    }
  }, -5);

  // Canvas2D Low/Medium physical layer (runs under night lighting & fog; skips WebGL2 WREC)
  V2.on('drawUnitsPost', function (c) {
    if (!c || !_api || !_api.G || !_api.cv) return;
    if (c.canvas !== _api.cv) return;
    const t = _api.G.time || 0;
    drawPhysicalLayer(c, _api.G, t);
    _physDrawn = true;
  }, 3);

  // World-space bright layer (runs in BOTH Canvas2D AND AAA WebGL2 High mode!)
  V2.on('drawWorldEnd', function (info) {
    if (!_api || !_api.G || !_api.ctx) return;
    const c = _api.ctx;
    const t = _api.G.time || 0;
    const sc = (info && info.sc) || _api.sc || 1;
    if (!_physDrawn) {
      drawPhysicalLayer(c, _api.G, t);
    }
    drawBrightLayer(c, _api.G, t, sc);
    _physDrawn = false;
  }, 8);
})(typeof window !== 'undefined' ? window : globalThis);
