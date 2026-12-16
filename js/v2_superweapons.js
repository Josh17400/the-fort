/* The Fort v2.0 — Skunkworks Super Weapons: Data, Progression, Save Persistence & Combat Engine
 * Exclusive owner: superw-core
 * ZERO UI/DOM creation in this file — js/v2_superweapons_ui.js owns all DOM & Hangar UI.
 *
 * Exports: window.FORT_V2.superw
 *   CATALOG, TRACKS, ensureSave, isUnlocked, canUnlock, unlock, equip, getEquipped,
 *   getUpgrades, getTotalLevel, getMark, getPowerRating, getUpgradeCost, buyUpgrade,
 *   getStats, deploy, getBattleState, isFeatureOpen, openHangar
 */
(function (global) {
  'use strict';

  const V2 = global.FORT_V2;
  if (!V2) return;

  const { PI, cos, sin, atan2, hypot, sqrt, abs, min, max, floor, ceil } = Math;
  const TAU = PI * 2;

  // ==================== CONSTANTS & CATALOG ====================
  const TRACKS = ['fire', 'sec', 'hull', 'mod', 'omega'];
  const MAX_TRACK_LV = 10;
  const FEATURE_GATE_WAVE = 35;
  const RECHARGE_WAVES = 25;
  const ENTER_DURATION = 1.8;

  // Deterministic cash progression curve (Lv 0->1 .. Lv 9->10) so costs stay consistent across theaters
  const CASH_CURVE = [1, 2.2, 4.8, 10.5, 24, 55, 130, 320, 820, 2200];

  const CATALOG = [
    {
      id: 'behemoth',
      name: 'BEHEMOTH',
      shortName: 'BEHEMOTH',
      role: 'AT-AT Quad-Legged Siege Walker',
      classLabel: 'GROUND SIEGE WALKER',
      layer: 'ground',
      gateWave: 35,
      unlockRp: 12,
      accent: '#f59e0b',
      rgb: '245,158,11',
      baseCash: 25000,
      baseHp: 2600,
      tagline: 'Quad-legged armored siege colossus firing piercing twin chin rail-cannons and earth-shaking seismic stomps.',
      tracks: {
        fire:  { name: 'Twin Chin Rail-Cannons', desc: 'Piercing hyper-velocity rail lines shredding columns and heavy armor.' },
        sec:   { name: 'Dorsal Flak & Missile Rack', desc: 'Lv 2: Dorsal AA flak battery · Lv 6: 12-tube homing missile salvo.' },
        hull:  { name: 'Siege Chassis & Endurance', desc: '26s→76s field duration, 3× hull armor & Lv 8+ 25-wave recharge.' },
        mod:   { name: 'Seismic Stomp Resonator', desc: 'Crushing shockwave footfalls stun and smash nearby ground hostiles.' },
        omega: { name: 'Siege Breaker Beam', desc: 'Mk III OMEGA: Sweeping mega-thermal beam across the densest sector.' }
      }
    },
    {
      id: 'valkyrie',
      name: 'VALKYRIE',
      shortName: 'VALKYRIE',
      role: 'Aerial Dreadnought Helicarrier',
      classLabel: 'AERIAL HELICARRIER',
      layer: 'air',
      gateWave: 45,
      unlockRp: 16,
      accent: '#38bdf8',
      rgb: '56,189,248',
      baseCash: 45000,
      baseHp: 2400,
      tagline: 'Quad-rotor airborne fortress orbiting overhead with heavy broadsides, laser PD dome and deck interceptors.',
      tracks: {
        fire:  { name: 'Ventral 40mm Autocannons', desc: 'Rapid stabilized ventral cannon bursts ripping through ground & air.' },
        sec:   { name: '105mm Broadside & Air Wing', desc: 'Lv 2: Twin 105mm explosive broadsides · Lv 4: 2–6 deck interceptor drones.' },
        hull:  { name: 'Flight Deck & Endurance', desc: '26s→76s loiter duration, 3× airframe durability & Lv 8+ 25-wave recharge.' },
        mod:   { name: 'Aegis Laser PD Dome', desc: 'Continuously zaps enemy rockets, SAMs, mortars, bombs & enemy drones.' },
        omega: { name: 'Skyfire Barrage', desc: 'Mk III OMEGA: Rolling thermobaric carpet-bombing run across enemy columns.' }
      }
    },
    {
      id: 'ratte',
      name: 'RATTE',
      shortName: 'RATTE',
      role: 'Super-Heavy Rolling Landship',
      classLabel: 'SUPER-HEAVY LANDSHIP',
      layer: 'ground',
      gateWave: 55,
      unlockRp: 20,
      accent: '#ef4444',
      rgb: '239,68,68',
      baseCash: 80000,
      baseHp: 3800,
      tagline: 'Colossal rolling fortress outside the wire crushing light units under its treads while firing twin 280mm cannons.',
      tracks: {
        fire:  { name: 'Twin 280mm Siege Turret', desc: 'Recoil-rocking battleship shells with massive armor-cracking blasts.' },
        sec:   { name: 'Sponson Flamers & VLS Rack', desc: 'Lv 2: Side sponson flamethrowers · Lv 6: Rear VLS missile battery.' },
        hull:  { name: 'Dreadnought Armor & Endurance', desc: '26s→76s patrol duration, 3× reactive hull & Lv 8+ 25-wave recharge.' },
        mod:   { name: 'Aegis Plow & Aggro Draw', desc: 'Bulldozes infantry & technicals under treads while absorbing nearby fire.' },
        omega: { name: 'Fortress Lockdown', desc: 'Mk III OMEGA: Deploys seismic anchors & blasts hyper-rail siege shells.' }
      }
    },
    {
      id: 'archangel',
      name: 'ARCHANGEL',
      shortName: 'ARCHANGEL',
      role: 'Orbital Weapons Platform',
      classLabel: 'ORBITAL SATELLITE',
      layer: 'air',
      gateWave: 70,
      unlockRp: 24,
      accent: '#a855f7',
      rgb: '168,85,247',
      baseCash: 150000,
      baseHp: Infinity,
      untargetable: true,
      tagline: 'Untargetable orbital strike director dropping tungsten Rods from God, scorching ion beams & gas-clearing EMP.',
      tracks: {
        fire:  { name: 'Rods from God Kinetic Array', desc: 'Drops 1–6 tungsten kinetic penetrator salvos onto dense clusters.' },
        sec:   { name: 'Orbital Ion Beam', desc: 'Lv 2+: Continuous scorching ion laser tracking bosses & heavy armor.' },
        hull:  { name: 'Orbital Window & Uplink', desc: '26s→76s pass window, faster retargeting & Lv 8+ 25-wave recharge.' },
        mod:   { name: 'EMP & Recon Paint Matrix', desc: 'Stuns drones/walkers, clears Gas Clouds & paints hostiles (+40% DMG).' },
        omega: { name: 'Nova Convergence', desc: 'Mk III OMEGA: 4-beam converging orbital detonation vaporizing the field.' }
      }
    },
    {
      id: 'titanx',
      name: 'TITAN-X',
      shortName: 'TITAN-X',
      role: 'Giant Bipedal Apex Assault Mech',
      classLabel: 'APEX ASSAULT MECH',
      layer: 'ground',
      gateWave: 85,
      unlockRp: 28,
      accent: '#22d3ee',
      rgb: '34,211,238',
      baseCash: 280000,
      baseHp: 3200,
      tagline: 'Orbital drop-pod apex mech with Jet-Leap slams, twin plasma gatlings, thermal arc blade & Aegis Hex-Shield.',
      tracks: {
        fire:  { name: 'Twin Plasma Gatlings', desc: 'Blistering hyper-cycling twin plasma cannons tearing apart waves.' },
        sec:   { name: 'Shoulder Rail-Pods', desc: 'Lv 2+: Twin shoulder rail-cannons · Lv 6+: Heavy piercing rail volleys.' },
        hull:  { name: 'Exo-Frame & Endurance', desc: '26s→76s deployment window, 3× reactor armor & Lv 8+ 25-wave recharge.' },
        mod:   { name: 'Hex-Shield, Jet-Leap & Blade', desc: 'Lv 1: -45% fort dmg Hex-Shield · Lv 2: Jet-Leap Slam · Lv 5: Arc Blade.' },
        omega: { name: 'Reactor Overdrive', desc: 'Mk III OMEGA: 24-missile spiraling barrage + 2.5× fire-rate overdrive.' }
      }
    },
    {
      id: 'hivemind',
      name: 'HIVE-MIND',
      shortName: 'HIVE-MIND',
      role: 'Autonomous Drone & Nanite Carrier',
      classLabel: 'NANITE DRONE CARRIER',
      layer: 'air',
      gateWave: 100,
      unlockRp: 32,
      accent: '#10b981',
      rgb: '16,185,129',
      baseCash: 480000,
      baseHp: 2800,
      tagline: 'Autonomous mothership unleashing up to 60 glowing drones, wall-healing nanite clouds & Tesla lightning chains.',
      tracks: {
        fire:  { name: 'Autonomous Drone Swarm', desc: 'Launches 8→40 (60 in Mk III) plasma drones shredding ground & sky.' },
        sec:   { name: 'Kamikaze Arc-Drones', desc: 'Lv 4+: High-speed seeker arc-drones hunt HVTs, VBIEDs & bosses.' },
        hull:  { name: 'Carrier Matrix & Endurance', desc: '26s→76s swarm window, 3× shield matrix & Lv 8+ 25-wave recharge.' },
        mod:   { name: 'Repair Nanites & Tesla Links', desc: 'Lv 1: Heals walls/vehicles & revives squad · Lv 4: Chaining Tesla arcs.' },
        omega: { name: 'Swarm Apocalypse', desc: 'Mk III OMEGA: Full-map synchronized plasma lightning storm!' }
      }
    }
  ];

  const DEF_BY_ID = Object.create(null);
  const INDEX_BY_ID = Object.create(null);
  for (let i = 0; i < CATALOG.length; i++) {
    DEF_BY_ID[CATALOG[i].id] = CATALOG[i];
    INDEX_BY_ID[CATALOG[i].id] = i;
  }

  // ==================== RUNTIME MODULE STATE ====================
  let _api = null;
  let _booted = false;
  let _heavyLoad = false;

  // Reusable scratch buffers & bounded transient combat FX
  const _visBuf = [];
  const _chainHit = new Set();
  const _fx = {
    bolts: [],       // { x0, y0, x1, y1, col, core, w, life, max }
    beams: [],       // { x0, y0, x1, y1, col, core, w, life, max, glow }
    rings: [],       // { x, y, r0, r1, r, col, w, life, max, fill }
    projectiles: [], // { kind, x, y, z, sx, sy, tx, ty, tgt, ang, t, dur, apexZ, startZ, dmg, rad, col, rgb, hitAir, stun, spiral, phase, trail }
    rods: [],        // { x, y, t, dur, dmg, rad, col, hit }
    flames: [],      // { x, y, ang, len, spread, life, max }
    slashes: [],     // { x, y, ang, arc, r, life, max, col }
    chains: []       // { pts, col, life, max }
  };

  // ==================== UTILITY HELPERS ====================
  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function wrapAng(a) {
    while (a > PI) a -= TAU;
    while (a < -PI) a += TAU;
    return a;
  }
  function turnToward(cur, target, maxStep) {
    const d = wrapAng(target - cur);
    return abs(d) <= maxStep ? target : cur + (d > 0 ? maxStep : -maxStep);
  }
  function getApi() {
    if (!_api && V2.api) _api = V2.api;
    return _api;
  }
  function getSaveObj(saveObj) {
    if (saveObj && typeof saveObj === 'object') return saveObj;
    const api = getApi();
    return (api && api.S) || null;
  }
  function getProg() {
    const api = getApi();
    if (!api) return 0;
    if (typeof api.rsProg === 'function') return api.rsProg() | 0;
    return (api.S && (api.S.best | 0)) || 0;
  }
  function getCmdState() {
    const api = getApi();
    if (!api) return null;
    if (typeof api.cmdS === 'function') return api.cmdS();
    const S = api.S;
    if (!S) return null;
    if (!S.cmd || typeof S.cmd !== 'object' || Array.isArray(S.cmd)) S.cmd = { v: 0, lv: {}, eq: [] };
    S.cmd.v = max(0, floor(Number(S.cmd.v) || 0));
    return S.cmd;
  }
  function getFortHalf() {
    const api = getApi();
    if (!api) return 42;
    const wlv = api.L ? api.L('walls') : 0;
    return wlv > 0 && api.wallHalfAt ? api.wallHalfAt(wlv) : (api.fortHalf ? api.fortHalf() : 28);
  }
  function getWireOut(ph) {
    const api = getApi();
    if (api && typeof api.wireOut === 'function') return ph + api.wireOut();
    return ph + 28;
  }
  function getVision() {
    const api = getApi();
    return (api && typeof api.vision === 'function') ? max(200, api.vision()) : 260;
  }
  function keepRunwayClear(x, y, ph) {
    const api = getApi();
    if (!api || !api.L || !api.L('airstrip') || !api.L('walls')) return y;
    const ry = api.runwayY ? api.runwayY() : (ph + 42);
    if (y > ry - 18 && y < ry + 58 && abs(x) < max(ph * 1.45, 118)) {
      return y < ry + 20 ? ry - 20 : ry + 60;
    }
    return y;
  }
  function submitLight(x, y, r, col, intensity, height) {
    const api = getApi();
    if (!api) return;
    if (api.isAAA && api.isAAA() && typeof api.addChaosLight === 'function') {
      api.addChaosLight({ x, y, r, col, intensity: intensity != null ? intensity : 1.0, height: height || 26 });
    } else if (typeof api.light === 'function') {
      api.light(x, y, r, col, min(0.65, (intensity != null ? intensity : 0.35) * 0.45));
    }
  }
  function isTargetVisible(e) {
    if (!e || e.dead) return false;
    const api = getApi();
    if (api && typeof api.visible === 'function') return api.visible(e);
    const v = getVision();
    return e.x * e.x + e.y * e.y <= v * v;
  }
  function getRefHp() {
    const api = getApi();
    const G = api && api.G;
    const w = (G && G.wave) || 1;
    const base = (api && typeof api.waveHp === 'function') ? api.waveHp(w) : (30 * Math.pow(1.14, w));
    return max(40, base);
  }
  function isHeavyCombat() {
    const api = getApi();
    const G = api && api.G;
    if (!G) return false;
    const n = (G.enemies ? G.enemies.length : 0) + (G.sky ? G.sky.length : 0);
    return n >= 55;
  }

  // ==================== SAVE PERSISTENCE & SANITIZATION ====================
  function makeEmptyUpgrades() {
    return { fire: 0, sec: 0, hull: 0, mod: 0, omega: 0 };
  }

  function sanitizeTrackObj(raw) {
    const out = makeEmptyUpgrades();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    for (let i = 0; i < TRACKS.length; i++) {
      const k = TRACKS[i];
      const v = floor(Number(raw[k]) || 0);
      out[k] = clamp(isFinite(v) ? v : 0, 0, MAX_TRACK_LV);
    }
    return out;
  }

  /**
   * Sanitizes S.sw in place: { eq: null|id, own: {}, up: {} }.
   * Compatible with FORT1: backup codes, iCloud sync, and RESET.
   */
  function ensureSave(saveObj) {
    const S = getSaveObj(saveObj);
    if (!S) return { eq: null, own: {}, up: {} };
    let sw = S.sw;
    if (!sw || typeof sw !== 'object' || Array.isArray(sw)) {
      sw = S.sw = { eq: null, own: {}, up: {} };
    }
    const rawOwn = (sw.own && typeof sw.own === 'object' && !Array.isArray(sw.own)) ? sw.own : {};
    const rawUp = (sw.up && typeof sw.up === 'object' && !Array.isArray(sw.up)) ? sw.up : {};

    const cleanOwn = {};
    const cleanUp = {};
    for (let i = 0; i < CATALOG.length; i++) {
      const id = CATALOG[i].id;
      if (rawOwn[id]) {
        cleanOwn[id] = 1;
        cleanUp[id] = sanitizeTrackObj(rawUp[id]);
      } else if (rawUp[id] && typeof rawUp[id] === 'object') {
        const sanitized = sanitizeTrackObj(rawUp[id]);
        const sum = sanitized.fire + sanitized.sec + sanitized.hull + sanitized.mod + sanitized.omega;
        if (sum > 0) cleanUp[id] = sanitized;
      }
    }

    sw.own = cleanOwn;
    sw.up = cleanUp;
    sw.eq = (typeof sw.eq === 'string' && DEF_BY_ID[sw.eq] && cleanOwn[sw.eq]) ? sw.eq : null;
    return sw;
  }

  // ==================== PROGRESSION & ECONOMY ====================
  function isUnlocked(id) {
    if (!DEF_BY_ID[id]) return false;
    const sw = ensureSave();
    return !!sw.own[id];
  }

  function hasAnyOwned() {
    const sw = ensureSave();
    for (let i = 0; i < CATALOG.length; i++) {
      if (sw.own[CATALOG[i].id]) return true;
    }
    return false;
  }

  function isFeatureOpen() {
    return getProg() >= FEATURE_GATE_WAVE || hasAnyOwned();
  }

  function canUnlock(id) {
    const def = DEF_BY_ID[id];
    const S = getSaveObj();
    if (!def || !S) return false;
    if (isUnlocked(id)) return false;
    return getProg() >= def.gateWave && ((S.rp | 0) >= def.unlockRp);
  }

  function unlock(id) {
    const def = DEF_BY_ID[id];
    const api = getApi();
    const S = getSaveObj();
    if (!def || !S || !canUnlock(id)) return false;

    const sw = ensureSave(S);
    S.rp = max(0, (S.rp | 0) - def.unlockRp);
    sw.own[id] = 1;
    sw.up[id] = sanitizeTrackObj(sw.up[id]);
    if (!sw.eq) sw.eq = id;

    if (api && typeof api.save === 'function') api.save();
    V2.emit('superwChanged', { type: 'unlock', id });
    return true;
  }

  function equip(id) {
    const api = getApi();
    if (api && api.running) return false; // Strictly 1 equipped per run; refuse mid-run swap
    const S = getSaveObj();
    if (!S) return false;
    const sw = ensureSave(S);
    if (id === null || id === '') {
      sw.eq = null;
      if (api && typeof api.save === 'function') api.save();
      V2.emit('superwChanged', { type: 'equip', id: null });
      return true;
    }
    if (!DEF_BY_ID[id] || !sw.own[id]) return false;
    sw.eq = id;
    if (api && typeof api.save === 'function') api.save();
    V2.emit('superwChanged', { type: 'equip', id });
    return true;
  }

  function getEquipped() {
    const sw = ensureSave();
    return sw.eq && sw.own[sw.eq] ? sw.eq : null;
  }

  function getUpgrades(id) {
    if (!DEF_BY_ID[id]) return makeEmptyUpgrades();
    const sw = ensureSave();
    return sanitizeTrackObj(sw.up[id]);
  }

  function getTotalLevel(id) {
    const u = getUpgrades(id);
    return u.fire + u.sec + u.hull + u.mod + u.omega;
  }

  function getMark(id) {
    const u = getUpgrades(id);
    const total = u.fire + u.sec + u.hull + u.mod + u.omega;
    if (total < 13) return 1;
    if (total >= 29 && u.omega >= 3) return 3;
    return 2;
  }

  function computeDpsMult(u, mark) {
    // Humble Mk I (Lv 0 = 1.0x) -> Strong Mk II (~3.2x at Lv 15-25) -> Mind-Blowing Mk III OMEGA (7.5x-11.0x at Lv 35-50)
    const raw = 1 + u.fire * 0.18 + u.sec * 0.11 + u.mod * 0.06 + u.hull * 0.03 + u.omega * 0.14;
    let markBonus = 1.0;
    if (mark === 2) {
      markBonus = 1.12;
    } else if (mark === 3) {
      markBonus = 1.56 + max(0, u.omega - 3) * 0.0315; // 1.56 at omega 3 -> ~1.78 at omega 10
    }
    return raw * markBonus;
  }

  function getPowerRating(id) {
    const def = DEF_BY_ID[id];
    if (!def) return 0;
    const u = getUpgrades(id);
    const mark = getMark(id);
    const mult = computeDpsMult(u, mark);
    const idx = INDEX_BY_ID[id] || 0;
    return Math.round(1000 * mult * (1 + idx * 0.16));
  }

  function stepUpgradeCost(def, track, curLv) {
    if (track === 'omega') {
      return {
        cash: 0,
        rp: 1 + floor(curLv / 2),
        valor: 4 + curLv * 2
      };
    }
    const mult = CASH_CURVE[curLv] || CASH_CURVE[CASH_CURVE.length - 1];
    const cash = Math.round(def.baseCash * mult);
    const nextLv = curLv + 1;
    const rp = nextLv === 5 ? 2 : nextLv === 10 ? 4 : 0;
    return { cash, rp, valor: 0 };
  }

  function describeNextEffect(id, track, nextLv) {
    if (nextLv >= MAX_TRACK_LV && track === 'hull') {
      return (26 + nextLv * 5) + 's Duration · 3.0× Hull · 25-Wave Recharge';
    }
    if (track === 'fire') {
      const m = (1 + nextLv * 0.22).toFixed(2);
      if (id === 'behemoth') return 'Rail DMG ×' + m + ' · ' + (3 + floor(nextLv / 3)) + '× Pierce';
      if (id === 'valkyrie') return '40mm Autocannons ×' + m + ' DPS';
      if (id === 'ratte') return '280mm Siege ×' + m + ' · ' + (58 + nextLv * 3) + 'm Blast';
      if (id === 'archangel') return clamp(1 + floor(nextLv / 2), 1, 6) + '× Tungsten Rods · ×' + m;
      if (id === 'titanx') return 'Twin Plasma Gatlings ×' + m + ' DPS';
      if (id === 'hivemind') return min(40, 8 + nextLv * 3 + (nextLv >= 10 ? 2 : 0)) + ' Attack Drones';
    }
    if (track === 'sec') {
      if (id === 'behemoth') return nextLv >= 6 ? '12-Tube Homing Missiles + Flak Lv ' + nextLv : nextLv >= 2 ? 'Dorsal AA Flak Online (Lv 6: Missiles)' : 'Lv 2 unlocks Dorsal Flak';
      if (id === 'valkyrie') return nextLv >= 4 ? min(6, 2 + floor((nextLv - 4) / 1.5)) + ' Interceptors + Twin 105mm' : nextLv >= 2 ? 'Twin 105mm Broadside (Lv 4: Interceptors)' : 'Lv 2 unlocks 105mm Broadside';
      if (id === 'ratte') return nextLv >= 6 ? 'Rear VLS Missiles + Flamers Lv ' + nextLv : nextLv >= 2 ? 'Side Sponson Flamers (Lv 6: VLS)' : 'Lv 2 unlocks Sponson Flamers';
      if (id === 'archangel') return nextLv >= 6 ? 'Thermal Splash Ion Beam Lv ' + nextLv : nextLv >= 2 ? 'Orbital Ion Beam Online' : 'Lv 2 unlocks Orbital Ion Beam';
      if (id === 'titanx') return nextLv >= 6 ? 'Twin Piercing Rail-Pods Lv ' + nextLv : nextLv >= 2 ? 'Shoulder Rail-Pods Online' : 'Lv 2 unlocks Shoulder Rail-Pods';
      if (id === 'hivemind') return nextLv >= 4 ? (2 + floor((nextLv - 4) / 2)) + '× Kamikaze Arc-Drones' : 'Lv 4 unlocks Kamikaze Arc-Drones';
    }
    if (track === 'hull') {
      return (26 + nextLv * 5) + 's Duration · ' + (1 + nextLv * 0.2).toFixed(1) + '× Hull' + (nextLv >= 8 ? ' · 25-Wave Recharge' : '');
    }
    if (track === 'mod') {
      if (id === 'behemoth') return 'Seismic Stomp ' + (98 + nextLv * 9) + 'm · ' + (1.15 + nextLv * 0.15).toFixed(1) + 's Stun';
      if (id === 'valkyrie') return 'Laser PD ' + (195 + nextLv * 20) + 'm · ' + (1 + floor(nextLv / 3)) + '× Zaps';
      if (id === 'ratte') return 'Ram Plow ' + Math.round(38 + nextLv * 2.6) + 'm + Reactive Aggro Soak';
      if (id === 'archangel') return 'EMP ' + (1.6 + nextLv * 0.22).toFixed(1) + 's Stun · Gas Purge · +40% Paint';
      if (id === 'titanx') return '-' + Math.round(min(45, 15 + nextLv * 3)) + '% Fort DMG' + (nextLv >= 5 ? ' · Leap + Arc Blade' : nextLv >= 2 ? ' · Jet-Leap Slam' : '');
      if (id === 'hivemind') return ((0.022 + nextLv * 0.0065) * 100).toFixed(1) + '%/s Nanite Heal' + (nextLv >= 4 ? ' · ' + (3 + floor(nextLv / 2)) + '-Hop Tesla' : nextLv >= 3 ? ' · Squad Revive' : '');
    }
    if (track === 'omega') {
      return nextLv >= 3 ? 'Mk III OMEGA Overdrive Lv ' + nextLv : 'Lv 3 + Total 29 unlocks Mk III OMEGA';
    }
    return '';
  }

  function getUpgradeCost(id, trackKey, count) {
    const def = DEF_BY_ID[id];
    if (!def || TRACKS.indexOf(trackKey) === -1) return null;
    const u = getUpgrades(id);
    const lv = u[trackKey] | 0;
    const maxLv = MAX_TRACK_LV;
    const maxed = lv >= maxLv;
    const want = Math.max(1, count == null ? 1 : (count | 0));
    const steps = maxed ? 0 : min(want, maxLv - lv);

    let cash = 0, rp = 0, valor = 0;
    for (let i = 0; i < steps; i++) {
      const s = stepUpgradeCost(def, trackKey, lv + i);
      cash += s.cash;
      rp += s.rp;
      valor += s.valor;
    }

    const nextLv = lv + steps;
    const S = getSaveObj();
    let canAfford = false;
    if (!maxed && steps > 0 && isUnlocked(id) && S) {
      canAfford = true;
      if (cash > 0 && (Number(S.bank) || 0) < cash) canAfford = false;
      if (rp > 0 && (S.rp | 0) < rp) canAfford = false;
      if (valor > 0) {
        const cmd = getCmdState();
        if (!cmd || (cmd.v | 0) < valor) canAfford = false;
      }
    }

    const nextEffect = maxed ? 'MAX LEVEL' : describeNextEffect(id, trackKey, nextLv);
    return { cash, rp, valor, steps, lv, nextLv, max: maxLv, maxed, canAfford, nextEffect };
  }

  function canAffordUpgrade(id, trackKey, count) {
    const cost = getUpgradeCost(id, trackKey, count);
    return !!(cost && !cost.maxed && cost.canAfford);
  }

  function buyUpgrade(id, trackKey, count) {
    const oldMark = DEF_BY_ID[id] ? getMark(id) : 1;
    const curLv = DEF_BY_ID[id] && TRACKS.indexOf(trackKey) !== -1 ? (getUpgrades(id)[trackKey] | 0) : 0;
    const cost = getUpgradeCost(id, trackKey, count);
    const S = getSaveObj();
    const api = getApi();
    if (!cost || cost.maxed || !cost.canAfford || !S || cost.steps <= 0) {
      return { ok: false, steps: 0, newLv: curLv, oldMark, newMark: oldMark };
    }

    const sw = ensureSave(S);
    if (!sw.up[id]) sw.up[id] = makeEmptyUpgrades();

    if (cost.cash > 0) S.bank = max(0, (Number(S.bank) || 0) - cost.cash);
    if (cost.rp > 0) S.rp = max(0, (S.rp | 0) - cost.rp);
    if (cost.valor > 0) {
      const cmd = getCmdState();
      if (cmd) cmd.v = max(0, (cmd.v | 0) - cost.valor);
    }

    const newLv = clamp(curLv + cost.steps, 0, MAX_TRACK_LV);
    sw.up[id][trackKey] = newLv;
    const newMark = getMark(id);

    if (api && typeof api.save === 'function') api.save();
    V2.emit('superwChanged', {
      type: 'upgrade',
      id,
      track: trackKey,
      steps: cost.steps,
      lv: newLv,
      oldMark,
      newMark,
      markUp: newMark > oldMark ? newMark : 0
    });
    return { ok: true, steps: cost.steps, newLv, oldMark, newMark };
  }

  function getStats(id) {
    const def = DEF_BY_ID[id];
    if (!def) return null;
    const up = getUpgrades(id);
    const totalLv = up.fire + up.sec + up.hull + up.mod + up.omega;
    const mark = getMark(id);
    const dpsMult = computeDpsMult(up, mark);
    const duration = 26 + up.hull * 5; // 26s (Lv 0) -> 76s (Lv 10)
    const hp = def.untargetable ? Infinity : Math.round(def.baseHp * (1 + up.hull * 0.2)); // 1x -> 3x durability
    const speedMult = 1 + up.hull * 0.055;
    const fireMult = 1 + up.fire * 0.22;
    const secTier = up.sec >= 6 ? 2 : up.sec >= 2 ? 1 : 0;
    const rechargeWaves = up.hull >= 8 ? RECHARGE_WAVES : 0;
    const powerRating = getPowerRating(id);
    const markLabel = mark === 3 ? 'MK III OMEGA' : mark === 2 ? 'MK II' : 'MK I';
    const fortDmgReduction = id === 'titanx' && up.mod >= 1 ? min(0.45, 0.15 + up.mod * 0.03) : 0;
    const hiveDrones = id === 'hivemind'
      ? (mark === 3 ? 60 : min(40, 8 + up.fire * 3 + (up.fire >= 10 ? 2 : 0)))
      : 0;

    return {
      id,
      def,
      up,
      totalLv,
      mark,
      markLabel,
      duration,
      hp,
      untargetable: !!def.untargetable,
      speedMult,
      dpsMult,
      fireMult,
      secTier,
      modLv: up.mod,
      omegaLv: up.omega,
      omegaActive: mark === 3,
      rechargeWaves,
      powerRating,
      fortDmgReduction,
      hiveDrones
    };
  }

  function openHangar() {
    if (V2.superwUI && typeof V2.superwUI.openHangar === 'function') {
      return V2.superwUI.openHangar();
    }
    V2.emit('openSuperwHangar');
    return false;
  }

  // ==================== COMBAT DAMAGE & TARGETING ====================
  function dealSwDamage(e, dmg, opts) {
    const api = getApi();
    if (!api || !e || e.dead || !(dmg > 0)) return false;
    const o = opts || {};
    let d = dmg;

    if (e.arm && o.pen !== undefined && o.pen < 1) {
      d *= 1 - e.arm * (1 - clamp(o.pen, 0, 1));
    }
    if (o.armorBonus && (e.veh || e.boss || e.robo || e.mech || e.sh > 0)) {
      d *= (1 + o.armorBonus);
    }
    if (o.airBonus && e.air) {
      d *= (1 + o.airBonus);
    }
    if (o.stripShield && e.sh > 0) {
      e.sh = max(0, e.sh - d * o.stripShield);
    }

    const wasDead = !!e.dead;
    const applyHit = () => {
      if (typeof api.hurtEnemy === 'function') {
        api.hurtEnemy(e, d, !!o.crit);
      } else {
        e.hp -= d;
        if (e.hp <= 0 && typeof api.kill === 'function') api.kill(e);
      }
    };

    if (typeof api.withDmgSrc === 'function') {
      api.withDmgSrc('superw', applyHit);
    } else {
      applyHit();
    }

    if (!wasDead && e.dead && api.G && api.G.sw && api.G.sw.active) {
      api.G.sw.active.kills = (api.G.sw.active.kills || 0) + 1;
    }
    return !wasDead && !!e.dead;
  }

  function swSplash(x, y, r, dmg, opts) {
    const api = getApi();
    const G = api && api.G;
    if (!G) return 0;
    const o = opts || {};
    let hits = 0;

    if (Array.isArray(G.enemies)) {
      const list = G.enemies;
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (!e || e.dead) continue;
        const dx = e.x - x, dy = e.y - y;
        const er = r + (e.r || 6);
        if (dx * dx + dy * dy <= er * er) {
          const dist = hypot(dx, dy);
          const fall = dist <= r * 0.45 ? 1 : max(0.4, 1 - (dist / max(1, er)) * 0.55);
          dealSwDamage(e, dmg * fall, o);
          if (o.stun && !e.dead) e.stun = max(e.stun || 0, o.stun);
          if (o.burn && !e.dead) applyBurn(e, dmg * 0.35, o.burn);
          hits++;
        }
      }
    }
    if (o.hitAir && Array.isArray(G.sky)) {
      const sky = G.sky;
      for (let i = 0; i < sky.length; i++) {
        const e = sky[i];
        if (!e || e.dead) continue;
        const dx = e.x - x, dy = e.y - y;
        const er = r + (e.r || 10);
        if (dx * dx + dy * dy <= er * er) {
          dealSwDamage(e, dmg, o);
          if (o.stun && !e.dead) e.stun = max(e.stun || 0, o.stun);
          hits++;
        }
      }
    }
    return hits;
  }

  function applyBurn(e, dps, dur) {
    if (!e || e.dead || !(dps > 0) || !(dur > 0)) return;
    if (!e.burn) {
      e.burn = { d: dps, t: dur, k: 0.2 };
    } else {
      e.burn.d = max(e.burn.d || 0, dps);
      e.burn.t = max(e.burn.t || 0, dur);
    }
  }

  function pickTarget(ox, oy, range, opts) {
    const api = getApi();
    const G = api && api.G;
    if (!G) return null;
    const o = opts || {};
    const maxR = range || getVision() * 1.15;
    const maxR2 = maxR * maxR;
    let best = null, bestScore = -1e18;

    if (!o.airOnly && Array.isArray(G.enemies)) {
      const list = G.enemies;
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (!e || e.dead || !isTargetVisible(e)) continue;
        const dx = e.x - ox, dy = e.y - oy;
        const d2 = dx * dx + dy * dy;
        if (d2 > maxR2) continue;
        const d = sqrt(d2);
        let sc = -d;
        if (o.preferHeavy) {
          sc = (e.tb ? 18000 : e.boss ? 11000 : (e.robo || e.mech) ? 6800 : e.vbied ? 6200 : e.veh ? 4200 : e.sh > 0 ? 3500 : 0) + (e.hp || 0) * 0.02 - d * 1.1;
        } else if (o.preferHvt) {
          sc = (e.vbied ? 16000 : e.tb ? 15000 : e.boss ? 12000 : (e.robo || e.mech) ? 8000 : (e.type === 'mortar' || e.type === 'mlrs' || e.type === 'rpg') ? 5500 : e.veh ? 3500 : 0) - d;
        }
        if (sc > bestScore) { bestScore = sc; best = e; }
      }
    }
    if ((o.canAir || o.airOnly) && Array.isArray(G.sky)) {
      const sky = G.sky;
      for (let i = 0; i < sky.length; i++) {
        const e = sky[i];
        if (!e || e.dead || !isTargetVisible(e)) continue;
        const dx = e.x - ox, dy = e.y - oy;
        const d2 = dx * dx + dy * dy;
        if (d2 > maxR2) continue;
        const d = sqrt(d2);
        let sc = -d + (o.airPriority ? 4000 : 0);
        if (o.preferHeavy || o.preferHvt) {
          sc += (e.boss ? 11000 : 3800) + (e.hp || 0) * 0.02;
        }
        if (sc > bestScore) { bestScore = sc; best = e; }
      }
    }
    return best;
  }

  function pickCluster(radius, includeAir) {
    const api = getApi();
    const G = api && api.G;
    if (!G) return null;
    _visBuf.length = 0;
    if (Array.isArray(G.enemies)) {
      for (let i = 0; i < G.enemies.length; i++) {
        const e = G.enemies[i];
        if (e && !e.dead && isTargetVisible(e)) _visBuf.push(e);
      }
    }
    if (includeAir && Array.isArray(G.sky)) {
      for (let i = 0; i < G.sky.length; i++) {
        const e = G.sky[i];
        if (e && !e.dead && isTargetVisible(e)) _visBuf.push(e);
      }
    }
    const len = _visBuf.length;
    if (!len) return null;
    const r2 = radius * radius;
    const cStride = max(1, floor(len / 20));
    const jStride = max(1, floor(len / 36));
    let best = _visBuf[0], bestW = -1;
    for (let i = 0; i < len; i += cStride) {
      const c = _visBuf[i];
      let w = 0;
      for (let j = 0; j < len; j += jStride) {
        const o = _visBuf[j];
        const dx = o.x - c.x, dy = o.y - c.y;
        if (dx * dx + dy * dy <= r2) {
          w += o.tb ? 10 : o.boss ? 7 : (o.robo || o.mech) ? 4 : o.veh ? 3 : 1;
        }
      }
      if (w > bestW) { bestW = w; best = c; }
    }
    _visBuf.length = 0;
    return best;
  }

  function pickDensestAngle() {
    const c = pickCluster(85, false);
    if (!c) return null;
    return atan2(c.y, c.x);
  }

  function pierceLine(x0, y0, x1, y1, width, maxHits, dmg, opts) {
    const api = getApi();
    const G = api && api.G;
    if (!G) return 0;
    const dx = x1 - x0, dy = y1 - y0;
    const len2 = max(1, dx * dx + dy * dy);
    let hits = 0;
    const lists = opts && opts.hitAir ? [G.enemies, G.sky] : [G.enemies];
    for (let li = 0; li < lists.length; li++) {
      const list = lists[li];
      if (!Array.isArray(list)) continue;
      for (let i = 0; i < list.length && hits < maxHits; i++) {
        const e = list[i];
        if (!e || e.dead || !isTargetVisible(e)) continue;
        const t = clamp(((e.x - x0) * dx + (e.y - y0) * dy) / len2, 0, 1);
        const px = x0 + dx * t, py = y0 + dy * t;
        const rad = width + (e.r || 7);
        const ddx = e.x - px, ddy = e.y - py;
        if (ddx * ddx + ddy * ddy <= rad * rad) {
          dealSwDamage(e, dmg * (hits === 0 ? 1 : 0.85), opts);
          if (opts && opts.stun && !e.dead) e.stun = max(e.stun || 0, opts.stun);
          hits++;
        }
      }
    }
    return hits;
  }

  // ==================== FX PUSHERS (BOUNDED FOR 60FPS) ====================
  function clearFx() {
    _fx.bolts.length = 0;
    _fx.beams.length = 0;
    _fx.rings.length = 0;
    _fx.projectiles.length = 0;
    _fx.rods.length = 0;
    _fx.flames.length = 0;
    _fx.slashes.length = 0;
    _fx.chains.length = 0;
  }

  function pushBolt(x0, y0, x1, y1, col, core, w, life) {
    const cap = _heavyLoad ? 36 : 72;
    if (_fx.bolts.length >= cap) _fx.bolts.shift();
    _fx.bolts.push({ x0, y0, x1, y1, col, core: core || '#ffffff', w: w || 2, life, max: life });
  }

  function pushBeam(x0, y0, x1, y1, col, core, w, life) {
    const cap = _heavyLoad ? 14 : 28;
    if (_fx.beams.length >= cap) _fx.beams.shift();
    _fx.beams.push({ x0, y0, x1, y1, col, core: core || '#ffffff', w: w || 6, life, max: life });
  }

  function pushRing(x, y, r0, r1, col, w, life, fill) {
    const cap = _heavyLoad ? 14 : 28;
    if (_fx.rings.length >= cap) _fx.rings.shift();
    _fx.rings.push({ x, y, r0, r1, r: r0, col, w: w || 3, life, max: life, fill: !!fill });
  }

  function pushProjectile(p) {
    const cap = _heavyLoad ? 42 : 76;
    if (_fx.projectiles.length >= cap) _fx.projectiles.shift();
    p.t = 0;
    p.trail = [];
    _fx.projectiles.push(p);
  }

  function pushRod(x, y, dur, dmg, rad, col) {
    if (_fx.rods.length >= 16) _fx.rods.shift();
    _fx.rods.push({ x, y, t: 0, dur, dmg, rad, col: col || '#c084fc', hit: false });
  }

  function pushFlame(x, y, ang, len, spread, life) {
    if (_fx.flames.length >= 12) _fx.flames.shift();
    _fx.flames.push({ x, y, ang, len, spread, life, max: life });
  }

  function pushSlash(x, y, ang, arc, r, life, col) {
    if (_fx.slashes.length >= 8) _fx.slashes.shift();
    _fx.slashes.push({ x, y, ang, arc, r, life, max: life, col: col || '#22d3ee' });
  }

  function pushChain(pts, col, life) {
    const cap = _heavyLoad ? 14 : 28;
    if (_fx.chains.length >= cap) _fx.chains.shift();
    _fx.chains.push({ pts, col: col || '#34d399', life, max: life });
  }

  // ==================== IN-BATTLE STATE & DEPLOYMENT ====================
  function initBattleSw(G) {
    if (!G) return;
    clearFx();
    ensureSave();
    const eq = getEquipped();
    if (!eq || !isUnlocked(eq)) {
      G.sw = null;
      return;
    }
    const stats = getStats(eq);
    G.sw = {
      equippedId: eq,
      charges: 1,
      maxCharges: 1,
      wavesHeld: 0,
      hullLv: stats.up.hull,
      rechargeWaves: stats.rechargeWaves,
      mark: stats.mark,
      active: null
    };
  }

  function cleanupBattleSw() {
    clearFx();
    const api = getApi();
    if (api && api.G) api.G.sw = null;
  }

  function getBattleState() {
    const api = getApi();
    const G = api && api.G;
    if (!api || !api.running || !G || !G.sw || !G.sw.equippedId) {
      return {
        equippedId: getEquipped(),
        def: getEquipped() ? DEF_BY_ID[getEquipped()] : null,
        charges: 0,
        maxCharges: 0,
        wavesHeld: 0,
        rechargeWaves: 0,
        canDeploy: false,
        active: null
      };
    }
    const gsw = G.sw;
    const def = DEF_BY_ID[gsw.equippedId];
    const stats = getStats(gsw.equippedId);
    const act = gsw.active;
    const canDeploy = !!(
      api.running && !api.paused && !G.choosing && !G.over &&
      gsw.charges > 0 && !act
    );

    return {
      equippedId: gsw.equippedId,
      def,
      mark: stats ? stats.mark : 1,
      markLabel: stats ? stats.markLabel : 'MK I',
      charges: gsw.charges | 0,
      maxCharges: gsw.maxCharges | 0,
      wavesHeld: gsw.wavesHeld | 0,
      rechargeWaves: gsw.rechargeWaves | 0,
      canDeploy,
      active: act ? {
        id: act.id,
        name: act.name,
        shortName: act.shortName,
        mark: act.mark,
        markLabel: act.markLabel,
        accent: act.accent,
        rgb: act.rgb,
        life: max(0, act.life),
        maxLife: act.maxLife,
        pct: clamp(act.life / max(0.01, act.maxLife), 0, 1),
        hp: act.hp,
        maxHp: act.maxHp,
        hpPct: act.untargetable ? 1 : clamp(act.hp / max(1, act.maxHp), 0, 1),
        untargetable: !!act.untargetable,
        enterK: act.enterK,
        omegaActive: !!act.omegaActive,
        omegaBursting: act.omegaActiveT > 0,
        omegaCd: max(0, act.omegaCd),
        omegaMaxCd: act.omegaMaxCd || 10,
        lockedDown: !!act.lockedDown,
        kills: act.kills | 0,
        droneCount: act.drones ? act.drones.length : 0
      } : null
    };
  }

  function createActiveInstance(id, stats) {
    const def = DEF_BY_ID[id];
    const api = getApi();
    const G = api && api.G;
    const ph = getFortHalf();
    const wire = getWireOut(ph);
    const vis = getVision();

    // Compute live screen viewport bounds in world space (portrait-phone friendly!)
    const VW = (api && api.VW) || 0;
    const VH = (api && api.VH) || 0;
    const sc = max(0.25, (api && api.sc) || 1);
    const camX = (G && Number.isFinite(G.camX)) ? G.camX : 0;
    const camY = (G && Number.isFinite(G.camY)) ? G.camY : 0;
    const hasView = VW > 0 && VH > 0;
    const isPortrait = hasView && VW < VH;
    const halfW = hasView ? (VW * 0.5) / sc : 320;
    const halfH = hasView ? (VH * 0.5) / sc : 320;
    const safeX = max(36, halfW - 36);
    const safeYTop = max(44, halfH - 52);
    const safeYBot = max(44, halfH - 64);

    // Desired spawn radius by chassis
    let baseR = max(ph + 56, wire + 18);
    if (id === 'behemoth') baseR = max(ph + 62, wire + 26);
    else if (id === 'titanx') baseR = max(ph + 50, wire + 14);
    else if (id === 'valkyrie') baseR = max(ph + 115, vis * 0.56);
    else if (id === 'archangel') baseR = ph + 95;
    else if (id === 'hivemind') baseR = max(ph + 34, 68);

    // On narrow portrait phones (VW < VH), bias toward North (-PI/2 ± 0.55) or South (+PI/2 ± 0.55)
    // whenever no close on-screen cluster dictates otherwise so the Super Weapon ALWAYS appears in view!
    const cl = pickCluster(90, false);
    const threatAng = cl ? atan2(cl.y, cl.x) : null;
    let startAng = threatAng != null ? threatAng : (isPortrait ? -PI * 0.5 + 0.22 : -PI * 0.35);
    if (isPortrait) {
      const candX = cos(startAng) * baseR;
      const candY = sin(startAng) * baseR;
      const onScreen = abs(candX - camX) <= safeX && (candY - camY) >= -safeYTop && (candY - camY) <= safeYBot;
      if (!onScreen) {
        const useSouth = threatAng != null && sin(threatAng) > 0.25;
        const basePole = useSouth ? PI * 0.5 : -PI * 0.5;
        const rel = threatAng != null ? clamp(wrapAng(threatAng - basePole), -0.55, 0.55) : 0.22;
        startAng = basePole + rel;
      }
    }

    // Clamp spawn radius to stay visibly inside the current viewport (while remaining outside fort walls for ground units)
    const minGroundR = id === 'hivemind' ? max(ph + 26, 56) : (ph + 34);
    const maxVisR = isPortrait ? max(minGroundR, safeYTop - 8) : max(minGroundR, min(safeX, safeYTop) - 8);
    const spawnR = hasView ? clamp(baseR, minGroundR, max(minGroundR, maxVisR)) : baseR;

    let sx = 0, sy = 0, z = 0;
    if (id === 'behemoth' || id === 'ratte') {
      sx = cos(startAng) * spawnR;
      sy = keepRunwayClear(sx, sin(startAng) * spawnR, ph);
    } else if (id === 'titanx') {
      sx = cos(startAng) * spawnR;
      sy = keepRunwayClear(sx, sin(startAng) * spawnR, ph);
      z = 220; // Orbital drop-pod descent!
    } else if (id === 'valkyrie') {
      sx = cos(startAng) * spawnR;
      sy = sin(startAng) * spawnR;
      z = 54;
    } else if (id === 'archangel') {
      sx = cl ? cl.x : cos(startAng) * spawnR;
      sy = cl ? cl.y : sin(startAng) * spawnR;
      z = 96;
    } else if (id === 'hivemind') {
      sx = cos(startAng) * spawnR;
      sy = sin(startAng) * spawnR;
      z = 40;
    }

    // Final hard clamp inside live viewport rect so no Super Weapon ever spawns off-screen on iPhone Portrait!
    if (hasView) {
      sx = clamp(sx, camX - safeX, camX + safeX);
      sy = clamp(sy, camY - safeYTop, camY + safeYBot);
      // Keep ground chassis outside the fort wall box if camera is centered on fort
      if (def.layer === 'ground') {
        const dFromFort = hypot(sx, sy);
        if (dFromFort < ph + 28) {
          const pushA = dFromFort > 1 ? atan2(sy, sx) : -PI * 0.5;
          sx = clamp(cos(pushA) * (ph + 32), camX - safeX, camX + safeX);
          sy = clamp(sin(pushA) * (ph + 32), camY - safeYTop, camY + safeYBot);
        }
        sy = clamp(keepRunwayClear(sx, sy, ph), camY - safeYTop, camY + safeYBot);
      }
      startAng = atan2(sy, sx);
    }

    const omegaBaseCd = max(5.2, 10.0 - max(0, stats.omegaLv - 3) * 0.48);

    const sw = {
      id,
      name: def.name,
      shortName: def.shortName,
      layer: def.layer,
      accent: def.accent,
      rgb: def.rgb,
      gasImmune: true, // All 6 Super Weapons are 100% gas-immune!
      untargetable: !!def.untargetable,
      mark: stats.mark,
      markLabel: stats.markLabel,
      up: Object.assign({}, stats.up),
      stats,
      x: sx,
      y: sy,
      z,
      vx: 0,
      vy: 0,
      orb: startAng,
      ang: (id === 'valkyrie' || id === 'hivemind') ? startAng + PI * 0.5 : startAng,
      legAng: (id === 'behemoth' || id === 'titanx') ? startAng : startAng + PI * 0.5,
      turretAng: startAng,
      secAng: startAng,
      torsoAng: startAng,
      bank: 0,
      scale: 1,
      speed: 0,
      stridePhase: 0,
      trackL: 0,
      trackR: 0,
      lastStepIdx: 0,
      treadDustDist: 0,
      time: 0,
      life: stats.duration,
      maxLife: stats.duration,
      hp: stats.hp,
      maxHp: stats.hp,
      enterT: 0,
      enterDur: ENTER_DURATION,
      enterK: 0,
      enterImpacted: false,
      recoil: 0,
      recoilL: 0,
      recoilR: 0,
      altSide: 0,
      fl: 0,
      shieldFlash: 0,
      shieldR: id === 'titanx' && stats.up.mod >= 1 ? max(ph + 26, 66) : (id === 'ratte' && stats.up.mod >= 1 ? 44 : 0),
      kills: 0,

      // Weapon & module timers
      priCd: 0.35,
      secCd: 1.2,
      sec2Cd: 2.4,
      modCd: 1.5,
      pdCd: 0.12,
      omegaActive: stats.mark === 3,
      omegaCd: stats.mark === 3 ? 2.4 : 999,
      omegaMaxCd: omegaBaseCd,
      omegaActiveT: 0,
      omegaPhase: 0,
      omegaData: null,

      // Chassis-specific dynamic visuals (read by v2_models_superweapons.js)
      mk: stats.mark,
      lockedDown: false,
      lockK: 0,
      lockAnchorThud: false,
      bombBayK: 0,
      vlsFlash: 0,
      launchFlash: 0,
      leaping: false,
      leapK: 0,
      leapFromX: sx,
      leapFromY: sy,
      leapToX: sx,
      leapToY: sy,
      bladeT: 0,
      overdriveT: 0,
      ionTarget: null,
      ionBeam: null,
      rods: [],
      nanites: [],
      reticle: id === 'archangel' ? { x: sx, y: sy, r: (21 + 2 * stats.mark) * 1.25, alpha: 1, lockK: 0.45 } : null,
      drones: [],
      pdBeams: [],
      sweepBeam: null,
      novaBeams: null,
      nanitePulse: 0,
      aggroAbsorbed: 0
    };

    // Pre-seed Valkyrie deck interceptors or Hive-Mind drone swarm
    if (id === 'valkyrie' && stats.up.sec >= 4) {
      const count = min(6, 2 + floor((stats.up.sec - 4) / 1.5));
      for (let i = 0; i < count; i++) {
        const a = (i / count) * TAU;
        sw.drones.push({
          kind: 'interceptor',
          x: sx + cos(a) * 18,
          y: sy + sin(a) * 18,
          vx: cos(a) * 170,
          vy: sin(a) * 170,
          ang: a,
          bank: 0,
          orb: a,
          state: 'approach',
          stateT: 0,
          breakSide: (i % 2) ? 1 : -1,
          cd: 0.25 + i * 0.1,
          tgt: null,
          fl: 0,
          firing: false,
          targetX: sx + cos(a) * 60,
          targetY: sy + sin(a) * 60
        });
      }
    } else if (id === 'hivemind') {
      const count = stats.hiveDrones || 8;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * TAU;
        const rr = 14 + (i % 5) * 7;
        const spd = 145 + (i % 4) * 22;
        const initAng = a + PI * 0.5;
        sw.drones.push({
          kind: 'swarm',
          x: sx + cos(a) * rr,
          y: sy + sin(a) * rr,
          vx: cos(initAng) * spd * 0.7,
          vy: sin(initAng) * spd * 0.7,
          ang: initAng,
          bank: 0,
          orb: a,
          phase: i * 1.37,
          ring: 24 + (i % 6) * 12,
          spd,
          cd: 0.15 + (i % 10) * 0.06,
          tgt: null,
          fl: 0,
          firing: false,
          targetX: sx + cos(initAng) * 40,
          targetY: sy + sin(initAng) * 40
        });
      }
    }

    return sw;
  }

  function focusActive() {
    const api = getApi();
    const G = api && api.G;
    if (!api || !G || !G.sw || !G.sw.active) return false;
    const sw = G.sw.active;
    if (typeof api.setCam === 'function') {
      api.setCam(sw.x, sw.y);
      return true;
    }
    return false;
  }

  function deploy() {
    const api = getApi();
    const G = api && api.G;
    if (!api || !api.running || api.paused || !G || G.choosing || G.over) return false;
    if (!G.sw || !G.sw.equippedId || G.sw.charges <= 0 || G.sw.active) return false;

    const id = G.sw.equippedId;
    const def = DEF_BY_ID[id];
    const stats = getStats(id);
    if (!def || !stats) return false;

    G.sw.charges = max(0, (G.sw.charges | 0) - 1);
    G.sw.wavesHeld = 0;
    G.sw.active = createActiveInstance(id, stats);

    const sw = G.sw.active;

    // Auto-focus camera if the Super Weapon isn't comfortably inside the inner 70% of the live viewport
    if (api.VW > 0 && api.VH > 0) {
      const scNow = max(0.25, api.sc || 1);
      const camX = Number.isFinite(G.camX) ? G.camX : 0;
      const camY = Number.isFinite(G.camY) ? G.camY : 0;
      const halfW = (api.VW * 0.5) / scNow;
      const halfH = (api.VH * 0.5) / scNow;
      if (abs(sw.x - camX) > halfW * 0.70 || abs(sw.y - camY) > halfH * 0.70) {
        focusActive();
      }
    }

    // Dramatic deployment klaxon, slow-mo, shake, haptic & banner!
    if (typeof api.sfx === 'function') api.sfx('tbin');
    if (typeof api.slowMo === 'function') api.slowMo(0.65, 0.42);
    if (typeof api.shake === 'function') api.shake(12);
    if (typeof api.hapt === 'function') api.hapt('heavy', 'sw_deploy', 500);
    if (typeof api.banner === 'function') {
      const title = def.shortName + ' DEPLOYED · ' + stats.markLabel;
      api.banner(title, def.role.toUpperCase(), def.rgb);
    }
    if (typeof api.feed === 'function') {
      api.feed(def.shortName + ' ONLINE · ' + stats.markLabel + ' (' + stats.duration + 's)', def.rgb, 'star');
    }

    pushRing(sw.x, sw.y, 12, 115, def.accent, 4, 0.65, false);
    submitLight(sw.x, sw.y, 160, def.rgb, 1.35, 36);
    if (V2.chaosgl2 && typeof V2.chaosgl2.submitShockwave === 'function') {
      V2.chaosgl2.submitShockwave(sw.x, sw.y, 110, 0.85);
    }

    V2.emit('superwDeployed', sw);
    return true;
  }

  function finishDeployment(sw, reason) {
    const api = getApi();
    const G = api && api.G;
    if (!G || !G.sw) return;

    pushRing(sw.x, sw.y, 16, 90, sw.accent, 3, 0.45, false);
    if (api.puff) api.puff(sw.x, sw.y, 8, 12, 0.9, '190,200,210', 36, 0.45);
    if (api.feed) {
      const msg = reason === 'destroyed'
        ? sw.shortName + ' CRITICAL · EMERGENCY EXTRACTION'
        : sw.shortName + ' RTB · ' + (sw.kills | 0) + ' KILLS';
      api.feed(msg, sw.rgb, 'star');
    }
    if (api.tone) api.tone(320, 0.25, 'triangle', -160, 0.035);

    if (sw.rods) sw.rods.length = 0;
    if (sw.nanites) sw.nanites.length = 0;
    sw.reticle = null;
    sw.ionBeam = null;
    sw.novaBeams = null;
    sw.lockK = 0;
    sw.bombBayK = 0;
    sw.vlsFlash = 0;
    sw.launchFlash = 0;

    G.sw.active = null;
    V2.emit('superwEnded', { id: sw.id, reason, kills: sw.kills | 0 });
  }

  // ==================== INDIVIDUAL SUPER WEAPON COMBAT LOOPS ====================

  // ---- 1. BEHEMOTH (AT-AT Quad-Legged Siege Walker) ----
  function updateBehemoth(sw, dt, ph, refHp) {
    const api = getApi();
    const G = api.G;
    const up = sw.up;
    const mult = sw.stats.dpsMult;
    const wire = getWireOut(ph);
    const patrolR = max(ph + 62, wire + 26);

    // Arrival drop-in shockwave (stride stays ground-locked to real motion — zero foot sliding!)
    if (sw.enterK < 1) {
      if (!sw.enterImpacted && sw.enterK >= 0.6) {
        sw.enterImpacted = true;
        pushRing(sw.x, sw.y, 14, 105, '#f59e0b', 4, 0.5, false);
        if (api.shake) api.shake(7);
        if (api.sfx) api.sfx('boom', sw.x, sw.y, 0.9);
        swSplash(sw.x, sw.y, 95, refHp * 1.4 * mult, { pen: 1, stun: 1.4 });
      }
    }

    // Commanding outer-perimeter arc patrolling toward the heaviest threat (smooth lookahead tangent — zero stutter!)
    const tgt = pickTarget(sw.x, sw.y, max(340, getVision() * 1.25), { preferHeavy: true, canAir: false });
    const sweeping = sw.omegaActiveT > 0;
    const curOrb = atan2(sw.y, sw.x);
    const curR = hypot(sw.x, sw.y);
    sw.orb = curOrb;

    let needWalk = false;
    let goalOrb = curOrb + 0.34;
    if (tgt) {
      const threatOrb = atan2(tgt.y, tgt.x);
      const orbDiff = wrapAng(threatOrb - curOrb);
      if (abs(orbDiff) > 0.16 || abs(curR - patrolR) > 10) {
        needWalk = true;
        goalOrb = curOrb + clamp(orbDiff, -0.38, 0.38);
      }
    } else {
      needWalk = true;
    }

    const gx = cos(goalOrb) * patrolR;
    const gy = keepRunwayClear(gx, sin(goalOrb) * patrolR, ph);
    const dx = gx - sw.x, dy = gy - sw.y, dist = hypot(dx, dy);
    const maxSpd = (sweeping ? 12 : 34) * sw.stats.speedMult;

    let movedDist = 0;
    if (needWalk && dist > 2.5) {
      const desiredHeading = atan2(dy, dx);
      // Weighty 150-ton turning (1.2 rad/s); throttle forward push during sharp turns to prevent crab-sliding
      sw.legAng = turnToward(sw.legAng, desiredHeading, 1.2 * dt);
      const alignErr = abs(wrapAng(desiredHeading - sw.legAng));
      const turnThrottle = alignErr > 1.05 ? 0 : clamp(1 - max(0, alignErr - 0.18) / 0.95, 0, 1);
      const moveStep = min(dist * max(0, cos(alignErr)), maxSpd * turnThrottle * dt);
      if (moveStep > 0.0001) {
        const prevX = sw.x, prevY = sw.y;
        sw.x += cos(sw.legAng) * moveStep;
        sw.y += sin(sw.legAng) * moveStep;
        movedDist = hypot(sw.x - prevX, sw.y - prevY);
      }
    } else if (tgt) {
      // Gently square chassis toward active target when holding position so ±55° head tracks cleanly
      const tgtAng = atan2(tgt.y - sw.y, tgt.x - sw.x);
      sw.legAng = turnToward(sw.legAng, tgtAng, 0.9 * dt);
    }

    // Lock stridePhase 1:1 to real world distance moved (TAU / 26 matches ±6.0u planted foot travel)
    if (movedDist > 0) {
      sw.stridePhase += movedDist * (TAU / 26);
      const stepIdx = floor(sw.stridePhase / (PI * 0.5)); // Heavy 4-beat AT-AT footfalls
      if (stepIdx !== sw.lastStepIdx) {
        sw.lastStepIdx = stepIdx;
        const beat = ((stepIdx % 4) + 4) % 4;
        const side = (beat === 0 || beat === 3) ? 1 : -1;
        const fore = (beat === 0 || beat === 2) ? 10 : -10;
        const fx = sw.x + cos(sw.legAng) * fore - sin(sw.legAng) * 10 * side;
        const fy = sw.y + sin(sw.legAng) * fore + cos(sw.legAng) * 10 * side;
        if (api.puff && !_heavyLoad) api.puff(fx, fy, 4, 6.5, 0.58, '175,155,125', 16, 0.42);
        if (api.tone) api.tone(54, 0.09, 'sine', -20, 0.03);
      }
    }

    // Smoothly ease sw.speed (0..1) so idle stance settles solidly onto all 4 feet
    const targetSpeed = maxSpd > 0.01 ? clamp(movedDist / max(0.001, maxSpd * dt), 0, 1) : 0;
    sw.speed += (targetSpeed - sw.speed) * min(1, dt * 6.5);
    if (sw.speed < 0.005) sw.speed = 0;

    // Clamp armored AT-AT command head cleanly within ±55° (±0.96 rad) relative to chassis heading
    const desiredHead = tgt ? atan2(tgt.y - sw.y, tgt.x - sw.x) : sw.legAng;
    const clampedRelHead = clamp(wrapAng(desiredHead - sw.legAng), -0.96, 0.96);
    const clampedHead = sw.legAng + clampedRelHead;
    sw.turretAng = turnToward(sw.turretAng, clampedHead, 3.6 * dt);
    sw.turretAng = sw.legAng + clamp(wrapAng(sw.turretAng - sw.legAng), -0.96, 0.96);
    sw.ang = sw.legAng;

    // Dorsal AA/Flak turret stays free 360° (sw.secAng)
    const airTrack = up.sec >= 2 ? pickTarget(sw.x, sw.y, max(360, getVision() * 1.3), { airOnly: true, preferHeavy: true }) : null;
    const desiredSec = airTrack ? atan2(airTrack.y - sw.y, airTrack.x - sw.x) : (tgt ? atan2(tgt.y - sw.y, tgt.x - sw.x) : sw.legAng);
    sw.secAng = turnToward(sw.secAng != null ? sw.secAng : sw.legAng, desiredSec, 7.5 * dt);

    // Primary: Twin Chin Rail-Cannons (piercing line hits)
    sw.priCd -= dt;
    if (tgt && sw.priCd <= 0 && !sweeping) {
      sw.priCd = max(0.32, 0.88 - up.fire * 0.045);
      sw.altSide = 1 - sw.altSide;
      const side = sw.altSide ? 1 : -1;
      if (side < 0) sw.recoilL = 1; else sw.recoilR = 1;
      sw.recoil = 1;
      sw.fl = 1;

      const a = sw.turretAng;
      const mx = sw.x + cos(a) * 24 - sin(a) * 7 * side;
      const my = sw.y + sin(a) * 24 + cos(a) * 7 * side;
      const aimA = atan2(tgt.y - my, tgt.x - mx);
      const beamLen = min(440, hypot(tgt.x - mx, tgt.y - my) + 115);
      const bx = mx + cos(aimA) * beamLen;
      const by = my + sin(aimA) * beamLen;

      const pierceCount = 3 + floor(up.fire / 3);
      const dmg = refHp * (0.95 + up.fire * 0.12) * mult;
      pierceLine(mx, my, bx, by, 14, pierceCount, dmg, { pen: 0.96, armorBonus: 0.3, crit: up.fire >= 6 });
      pushBeam(mx, my, bx, by, '#f59e0b', '#fef3c7', 4.5 + up.fire * 0.2, 0.2);
      if (api.spark && !_heavyLoad) api.spark(tgt.x, tgt.y, 6, 120, ['#f59e0b', '#fef3c7', '#ffffff'], 0.25, 1.8);
      submitLight(mx, my, 75, '245,158,11', 0.9, 26);
      if (api.tone) api.tone(1180, 0.11, 'sawtooth', -780, 0.032);
    }

    // Secondary Tier 1 (sec >= 2): Dorsal Flak at G.sky & incoming enemy missiles
    sw.secCd -= dt;
    if (up.sec >= 2 && sw.secCd <= 0) {
      const airTgt = pickTarget(sw.x, sw.y, max(360, getVision() * 1.3), { airOnly: true, preferHeavy: true });
      if (airTgt) {
        sw.secCd = max(0.32, 0.85 - up.sec * 0.045);
        const dmg = refHp * (0.85 + up.sec * 0.1) * mult;
        pushBolt(sw.x, sw.y - 10, airTgt.x, airTgt.y, '#fbbf24', '#fffbeb', 2.4, 0.14);
        swSplash(airTgt.x, airTgt.y, 44, dmg, { pen: 1, hitAir: true, airBonus: 0.45 });
        if (api.boomFx) api.boomFx(airTgt.x, airTgt.y, 28, false);
        if (api.sfx) api.sfx('cannon', sw.x, sw.y, 0.65);
      } else {
        // Also intercept high-threat incoming G.skyShots / G.eshots
        const shot = interceptNearestShot(sw.x, sw.y, 220);
        if (shot) {
          sw.secCd = 0.45;
          pushBolt(sw.x, sw.y - 10, shot.x, shot.y, '#fbbf24', '#ffffff', 2.2, 0.14);
          if (api.spark && !_heavyLoad) api.spark(shot.x, shot.y, 5, 90, ['#fbbf24', '#ffffff'], 0.22, 1.6);
        } else {
          sw.secCd = 0.22;
        }
      }
    }

    // Secondary Tier 2 (sec >= 6): 12-Tube Homing Missile Salvo
    sw.sec2Cd -= dt;
    if (up.sec >= 6 && sw.sec2Cd <= 0) {
      const cl = pickCluster(70, true);
      if (cl) {
        sw.sec2Cd = max(3.0, 5.2 - (up.sec - 6) * 0.4);
        const tubes = min(12, 6 + (up.sec - 5) * 1.2) | 0; // up to 12 tubes
        const count = up.sec >= 10 ? 12 : max(8, tubes);
        const dmg = refHp * (0.55 + up.sec * 0.06) * mult;
        const pool = collectVisibleTargets(14, true);
        for (let i = 0; i < count; i++) {
          const pick = pool.length ? pool[i % pool.length] : cl;
          const side = (i % 2) ? 1 : -1;
          const sx = sw.x - sin(sw.turretAng) * 11 * side;
          const sy = sw.y + cos(sw.turretAng) * 11 * side;
          const d = hypot(pick.x - sx, pick.y - sy);
          pushProjectile({
            kind: 'homing',
            x: sx, y: sy, z: 16, sx, sy,
            tx: pick.x + (Math.random() - 0.5) * 18,
            ty: pick.y + (Math.random() - 0.5) * 18,
            tgt: pick,
            ang: sw.turretAng + side * (0.4 + (i % 3) * 0.18),
            dur: clamp(d / 230 + i * 0.045, 0.38, 1.35),
            apexZ: 38 + (i % 4) * 10, startZ: 16,
            dmg, rad: 34, col: '#f59e0b', rgb: '245,158,11', hitAir: true
          });
        }
        if (api.sfx) api.sfx('nade', sw.x, sw.y);
      } else {
        sw.sec2Cd = 0.4;
      }
    }

    // Tactical Module (mod >= 1): Seismic Stomp Rings (stun & crush)
    sw.modCd -= dt;
    if (up.mod >= 1 && sw.modCd <= 0) {
      const stompR = 98 + up.mod * 9;
      let nearby = 0;
      if (Array.isArray(G.enemies)) {
        for (let i = 0; i < G.enemies.length; i++) {
          const e = G.enemies[i];
          if (e && !e.dead && hypot(e.x - sw.x, e.y - sw.y) <= stompR + 30) { nearby++; break; }
        }
      }
      if (nearby > 0) {
        sw.modCd = max(1.8, 3.5 - up.mod * 0.16);
        const stunDur = 1.15 + up.mod * 0.15;
        const dmg = refHp * (0.65 + up.mod * 0.09) * mult;
        swSplash(sw.x, sw.y, stompR, dmg, { pen: 1, stun: stunDur, armorBonus: 0.2 });
        pushRing(sw.x, sw.y, 14, stompR, '#f59e0b', 4.5, 0.48, true);
        if (api.shake) api.shake(5);
        if (api.puff && !_heavyLoad) api.puff(sw.x, sw.y, 8, 10, 0.75, '195,165,120', 34, 0.48);
        submitLight(sw.x, sw.y, stompR * 1.1, '245,158,11', 0.9, 14);
        if (api.sfx) api.sfx('boom', sw.x, sw.y, 0.75);
      } else {
        sw.modCd = 0.35;
      }
    }

    // Mk III OMEGA: Siege Breaker Beam (sweeping mega-beam across densest sector!)
    if (sw.omegaActive) {
      if (sw.omegaActiveT > 0) {
        sw.omegaActiveT -= dt;
        const d = sw.omegaData;
        if (d) {
          const p = clamp(1 - sw.omegaActiveT / d.dur, 0, 1);
          const curA = lerp(d.startA, d.endA, p);
          // Gently pivot chassis toward beam sector when holding position, always keeping head within ±55° (±0.96 rad)
          if (movedDist < 0.0001) {
            sw.legAng = turnToward(sw.legAng, curA, 1.2 * dt);
            sw.ang = sw.legAng;
          }
          sw.turretAng = sw.legAng + clamp(wrapAng(curA - sw.legAng), -0.96, 0.96);
          const beamA = sw.turretAng;
          const mx = sw.x + cos(beamA) * 24;
          const my = sw.y + sin(beamA) * 24;
          const len = max(380, getVision() * 1.2);
          const bx = mx + cos(beamA) * len;
          const by = my + sin(beamA) * len;
          sw.sweepBeam = { x0: mx, y0: my, x1: bx, y1: by, w: 16 + up.omega * 0.8, col: '#f59e0b', core: '#ffffff' };

          d.tick -= dt;
          if (d.tick <= 0) {
            d.tick = 0.11;
            const beamDmg = refHp * (0.72 + up.omega * 0.08) * mult;
            pierceLine(mx, my, bx, by, 24, 18, beamDmg, { pen: 1, armorBonus: 0.45, crit: true, hitAir: true, burn: 2.5 });
            if (api.shake) api.shake(2.8);
            submitLight(mx + cos(beamA) * 140, my + sin(beamA) * 140, 140, '255,180,45', 1.25, 22);
          }
        }
        if (sw.omegaActiveT <= 0) {
          sw.sweepBeam = null;
          sw.omegaData = null;
        }
      } else {
        sw.omegaCd -= dt;
        if (sw.omegaCd <= 0) {
          const cl = pickCluster(100, false);
          if (cl) {
            sw.omegaCd = sw.omegaMaxCd;
            const centerA = atan2(cl.y - sw.y, cl.x - sw.x);
            const halfSweep = 0.52;
            const dur = 2.2 + (up.omega - 3) * 0.12;
            sw.omegaActiveT = dur;
            sw.omegaData = { startA: centerA - halfSweep, endA: centerA + halfSweep, dur, tick: 0 };
            if (api.feed) api.feed('BEHEMOTH · SIEGE BREAKER BEAM!', '245,158,11', 'star');
            if (api.shake) api.shake(8);
            if (api.sfx) api.sfx('tbin');
          } else {
            sw.omegaCd = 0.5;
          }
        }
      }
    }
  }

  // ---- 2. VALKYRIE (Aerial Dreadnought Helicarrier) ----
  function updateValkyrie(sw, dt, ph, refHp) {
    const api = getApi();
    const G = api.G;
    const up = sw.up;
    const mult = sw.stats.dpsMult;
    const orbitR = max(ph + 110, getVision() * 0.56);

    // Nose-aligned heavy aircraft kinematics along wide figure-8/elliptical patrol orbit (ZERO sideways slide!)
    const prevAng = sw.ang;
    sw.orb = wrapAng(sw.orb + (0.28 * sw.stats.speedMult) * dt);
    const leadOrb = sw.orb + 0.45;
    const rad = orbitR + sin(leadOrb * 2) * 32;
    const wx = cos(leadOrb) * rad;
    const wy = sin(leadOrb) * rad;
    const desiredAng = atan2(wy - sw.y, wx - sw.x);
    sw.ang = turnToward(sw.ang, desiredAng, 1.35 * sw.stats.speedMult * dt);

    const cruiseSpd = max(58, orbitR * 0.34) * sw.stats.speedMult;
    sw.x += cos(sw.ang) * cruiseSpd * dt;
    sw.y += sin(sw.ang) * cruiseSpd * dt;
    sw.speed = 1;
    sw.turretAng = sw.ang;

    // Smooth roll bank directly proportional to real yaw turn rate
    const yawRate = wrapAng(sw.ang - prevAng) / max(0.001, dt);
    const targetBank = clamp(yawRate * 0.58, -0.85, 0.85);
    sw.bank += (targetBank - sw.bank) * min(1, dt * 4.8);

    // Smooth bomb-bay door open/close during Skyfire Barrage
    if (sw.omegaActiveT > 0) {
      sw.bombBayK = min(1, (sw.bombBayK || 0) + dt * 3.5);
    } else {
      sw.bombBayK = max(0, (sw.bombBayK || 0) - dt * 2.2);
    }

    // Decay PD laser beams
    for (let i = sw.pdBeams.length - 1; i >= 0; i--) {
      sw.pdBeams[i].life -= dt;
      if (sw.pdBeams[i].life <= 0) sw.pdBeams.splice(i, 1);
    }

    // Primary: Ventral 40mm Autocannons
    sw.priCd -= dt;
    if (sw.priCd <= 0) {
      const tgt = pickTarget(sw.x, sw.y, max(380, getVision() * 1.4), { canAir: true });
      if (tgt) {
        sw.priCd = max(0.10, 0.26 - up.fire * 0.015);
        sw.altSide = 1 - sw.altSide;
        const side = sw.altSide ? 1 : -1;
        if (side < 0) sw.recoilL = max(sw.recoilL, 0.45); else sw.recoilR = max(sw.recoilR, 0.45);
        sw.fl = 0.8;
        const mx = sw.x - sin(sw.ang) * 14 * side;
        const my = sw.y + cos(sw.ang) * 14 * side;
        const dmg = refHp * (0.34 + up.fire * 0.045) * mult;
        pushBolt(mx, my, tgt.x + (Math.random() - 0.5) * 6, tgt.y + (Math.random() - 0.5) * 6, '#38bdf8', '#e0f2fe', 2.2, 0.11);
        dealSwDamage(tgt, dmg, { pen: 0.85, airBonus: 0.35 });
        swSplash(tgt.x, tgt.y, 18, dmg * 0.38, { pen: 0.85, hitAir: !!tgt.air });
        if (api.sfx && sw.altSide) api.sfx('mg', mx, my);
      } else {
        sw.priCd = 0.16;
      }
    }

    // Secondary Tier 1 (sec >= 2): Twin 105mm Port/Starboard Wing Broadside Explosions
    sw.secCd -= dt;
    if (up.sec >= 2 && sw.secCd <= 0) {
      const cl = pickCluster(65, false);
      if (cl) {
        sw.secCd = max(1.05, 2.35 - up.sec * 0.12);
        sw.recoilL = 1;
        sw.recoilR = 1;
        sw.recoil = 1;
        const dmg = refHp * (1.15 + up.sec * 0.14) * mult;
        const ca = cos(sw.ang), sa = sin(sw.ang);
        for (let b = 0; b < 2; b++) {
          const wingSide = b === 0 ? -1 : 1;
          const bx0 = sw.x + ca * 6 - sa * 26 * wingSide;
          const by0 = sw.y + sa * 6 + ca * 26 * wingSide;
          const tx = cl.x + (b ? 14 : -14) + (Math.random() - 0.5) * 14;
          const ty = cl.y + (Math.random() - 0.5) * 16;
          pushBolt(bx0, by0, tx, ty, '#7dd3fc', '#ffffff', 3.4, 0.18);
          swSplash(tx, ty, 54 + up.sec * 3, dmg, { pen: 1, armorBonus: 0.25 });
          if (api.boomFx) api.boomFx(tx, ty, 44, true);
          submitLight(tx, ty, 88, '56,189,248', 0.95, 24);
        }
        if (api.shake) api.shake(4.5);
        if (api.sfx) api.sfx('boom', cl.x, cl.y, 0.8);
      } else {
        sw.secCd = 0.35;
      }
    }

    // Secondary Tier 2 (sec >= 4): Autonomous Banking Fighter Jet Swoop-and-Strafe Interceptors (2..6)
    if (sw.drones && sw.drones.length) {
      const drDmg = refHp * (0.28 + up.sec * 0.04) * mult;
      const jetSpd = 215 * sw.stats.speedMult;
      for (let i = 0; i < sw.drones.length; i++) {
        const dr = sw.drones[i];
        dr.fl = max(0, dr.fl - dt * 5);
        dr.cd -= dt;
        if (!dr.tgt || dr.tgt.dead || !isTargetVisible(dr.tgt)) {
          dr.tgt = pickTarget(dr.x, dr.y, max(360, getVision() * 1.3), { canAir: true, airPriority: true, preferHeavy: true });
          dr.state = 'approach';
          dr.stateT = 0;
        }

        const prevDrAng = dr.ang || 0;
        let steerAng = prevDrAng;
        if (dr.tgt) {
          const distT = hypot(dr.tgt.x - dr.x, dr.tgt.y - dr.y);
          const toTgt = atan2(dr.tgt.y - dr.y, dr.tgt.x - dr.x);
          if (dr.state === 'breakaway') {
            dr.stateT -= dt;
            // Wide banking breakaway turn away from target before re-engaging
            const breakAng = toTgt + PI + (dr.breakSide || 1) * 0.85;
            steerAng = turnToward(prevDrAng, breakAng, 3.8 * dt);
            if (dr.stateT <= 0 || distT > 165) {
              dr.state = 'approach';
              dr.breakSide = -(dr.breakSide || 1);
            }
          } else {
            // Diving swoop-and-strafe pass onto target
            steerAng = turnToward(prevDrAng, toTgt, 4.8 * dt);
            if (distT < 56) {
              dr.state = 'breakaway';
              dr.stateT = 0.95 + (i % 3) * 0.12;
            }
          }
          dr.targetX = dr.tgt.x;
          dr.targetY = dr.tgt.y;
        } else {
          // Smooth banking escort patrol flanking Valkyrie
          dr.orb += 1.25 * dt;
          const flankX = sw.x + cos(dr.orb + i * 1.1) * 74;
          const flankY = sw.y + sin(dr.orb + i * 1.1) * 74;
          steerAng = turnToward(prevDrAng, atan2(flankY - dr.y, flankX - dr.x), 3.6 * dt);
          dr.targetX = flankX;
          dr.targetY = flankY;
        }

        dr.ang = steerAng;
        dr.vx = cos(dr.ang) * jetSpd;
        dr.vy = sin(dr.ang) * jetSpd;
        dr.x += dr.vx * dt;
        dr.y += dr.vy * dt;

        const drYaw = wrapAng(dr.ang - prevDrAng) / max(0.001, dt);
        dr.bank = lerp(dr.bank || 0, clamp(drYaw * 0.24, -0.85, 0.85), min(1, dt * 6.5));

        if (dr.tgt && dr.cd <= 0 && dr.state !== 'breakaway' && hypot(dr.tgt.x - dr.x, dr.tgt.y - dr.y) < 170) {
          const aimErr = abs(wrapAng(atan2(dr.tgt.y - dr.y, dr.tgt.x - dr.x) - dr.ang));
          if (aimErr < 0.55) {
            dr.cd = 0.30;
            dr.fl = 1;
            pushBolt(dr.x, dr.y, dr.tgt.x, dr.tgt.y, '#38bdf8', '#ffffff', 1.8, 0.1);
            dealSwDamage(dr.tgt, drDmg, { pen: 0.9, airBonus: 0.5 });
          }
        }
        dr.firing = dr.fl > 0.1;
      }
    }

    // Tactical Module (mod >= 1): Laser PD Dome zapping enemy rockets/SAMs/mortars/drones!
    sw.pdCd -= dt;
    if (up.mod >= 1 && sw.pdCd <= 0) {
      const pdRange = 195 + up.mod * 20;
      const maxZaps = 1 + floor(up.mod / 3);
      let zapped = 0;
      for (let z = 0; z < maxZaps; z++) {
        const hit = interceptNearestShot(sw.x, sw.y, pdRange);
        if (!hit) break;
        zapped++;
        sw.pdBeams.push({ x0: sw.x, y0: sw.y, x1: hit.x, y1: hit.y, life: 0.16, max: 0.16 });
        pushBolt(sw.x, sw.y, hit.x, hit.y, '#38bdf8', '#ffffff', 2.2, 0.15);
        if (api.spark && !_heavyLoad) api.spark(hit.x, hit.y, 6, 100, ['#38bdf8', '#e0f2fe'], 0.25, 1.7);
      }
      // Also zap enemy UAV/drones in G.sky if any PD budget remains
      if (zapped < maxZaps && Array.isArray(G.sky)) {
        for (let i = 0; i < G.sky.length && zapped < maxZaps; i++) {
          const e = G.sky[i];
          if (!e || e.dead || !isTargetVisible(e)) continue;
          if (hypot(e.x - sw.x, e.y - sw.y) <= pdRange && (e.type === 'uav' || e.type === 'drone' || e.hp < refHp * 2.5)) {
            zapped++;
            sw.pdBeams.push({ x0: sw.x, y0: sw.y, x1: e.x, y1: e.y, life: 0.18, max: 0.18 });
            pushBolt(sw.x, sw.y, e.x, e.y, '#38bdf8', '#ffffff', 2.4, 0.16);
            dealSwDamage(e, refHp * (0.9 + up.mod * 0.15) * mult, { pen: 1, airBonus: 0.6 });
          }
        }
      }
      if (zapped > 0) {
        sw.shieldFlash = 0.8;
        if (api.tone) api.tone(1680, 0.055, 'sine', -540, 0.02);
        sw.pdCd = max(0.08, 0.24 - up.mod * 0.015);
      } else {
        sw.pdCd = 0.12;
      }
    }

    // Mk III OMEGA: Skyfire Barrage (rolling thermobaric carpet-bombing!)
    if (sw.omegaActive) {
      if (sw.omegaActiveT > 0) {
        sw.omegaActiveT -= dt;
        const d = sw.omegaData;
        if (d) {
          d.dropT -= dt;
          while (d.dropT <= 0 && d.idx < d.count) {
            d.dropT += d.stepT;
            const frac = d.count > 1 ? d.idx / (d.count - 1) : 0.5;
            const bx = lerp(d.x0, d.x1, frac) + (Math.random() - 0.5) * 26;
            const by = lerp(d.y0, d.y1, frac) + (Math.random() - 0.5) * 26;
            d.idx++;
            const bombDmg = refHp * (1.85 + up.omega * 0.18) * mult;
            swSplash(bx, by, 78 + up.omega * 4, bombDmg, { pen: 1, armorBonus: 0.35, burn: 3.0, hitAir: true });
            pushRing(bx, by, 10, 86, '#38bdf8', 4, 0.45, true);
            if (api.boomFx) api.boomFx(bx, by, 68, true);
            if (api.fireball) api.fireball(bx, by, 34, 0.45);
            if (api.decal) api.decal(bx, by, 'scorch', 22);
            submitLight(bx, by, 130, '255,145,45', 1.25, 22);
            if (api.shake) api.shake(5.5);
            if (api.sfx) api.sfx('boom', bx, by, 0.9);
          }
        }
        if (sw.omegaActiveT <= 0) sw.omegaData = null;
      } else {
        sw.omegaCd -= dt;
        if (sw.omegaCd <= 0) {
          const cl = pickCluster(90, false);
          if (cl) {
            sw.omegaCd = sw.omegaMaxCd;
            const a = atan2(cl.y, cl.x) + PI * 0.5;
            const span = 145;
            const count = 8 + up.omega; // 11..18 rolling thermobaric bombs
            const dur = count * 0.14;
            sw.omegaActiveT = dur + 0.15;
            sw.omegaData = {
              x0: cl.x - cos(a) * span, y0: cl.y - sin(a) * span,
              x1: cl.x + cos(a) * span, y1: cl.y + sin(a) * span,
              count, idx: 0, dropT: 0, stepT: 0.14
            };
            if (api.feed) api.feed('VALKYRIE · SKYFIRE THERMOBARIC BARRAGE!', '56,189,248', 'star');
            if (api.sfx) api.sfx('tbin');
          } else {
            sw.omegaCd = 0.5;
          }
        }
      }
    }
  }

  // ---- 3. RATTE (Super-Heavy Rolling Landship) ----
  function updateRatte(sw, dt, ph, refHp) {
    const api = getApi();
    const G = api.G;
    const up = sw.up;
    const mult = sw.stats.dpsMult;
    const wire = getWireOut(ph);
    const patrolR = max(ph + 56, wire + 18);

    // Smooth hydraulic Fortress Lockdown anchor deployment/retraction (0..1)
    if (sw.lockedDown) {
      sw.lockK = min(1, (sw.lockK || 0) + dt * 2.6);
      if (sw.lockK >= 0.98 && !sw.lockAnchorThud) {
        sw.lockAnchorThud = true;
        pushRing(sw.x, sw.y, 16, 76, '#ef4444', 4.2, 0.44, false);
        if (api.puff && !_heavyLoad) api.puff(sw.x, sw.y, 10, 9, 0.72, '180,165,140', 30, 0.45);
        if (api.shake) api.shake(5.5);
        if (api.tone) api.tone(48, 0.16, 'sine', -20, 0.045);
      }
    } else {
      sw.lockK = max(0, (sw.lockK || 0) - dt * 2.0);
      sw.lockAnchorThud = false;
    }

    const locked = sw.lockedDown || sw.lockK >= 0.15;
    const tgt = pickTarget(sw.x, sw.y, max(360, getVision() * 1.25), { preferHeavy: true, canAir: false });

    // Heavy tracked-vehicle kinematics: pivot turn + forward-only throttle (ZERO crab-sliding!) + differential tracks
    const maxSpd = 34 * sw.stats.speedMult;
    let movedDist = 0;
    let dAng = 0;

    if (!locked) {
      const curOrb = atan2(sw.y, sw.x);
      const curR = hypot(sw.x, sw.y);
      sw.orb = curOrb;

      let needDrive = false;
      let goalOrb = curOrb + 0.34;
      if (tgt) {
        const threatOrb = atan2(tgt.y, tgt.x);
        const orbDiff = wrapAng(threatOrb - curOrb);
        if (abs(orbDiff) > 0.16 || abs(curR - patrolR) > 10) {
          needDrive = true;
          goalOrb = curOrb + clamp(orbDiff, -0.38, 0.38);
        }
      } else {
        needDrive = true;
      }

      const gx = cos(goalOrb) * patrolR;
      const gy = keepRunwayClear(gx, sin(goalOrb) * patrolR, ph);
      const dx = gx - sw.x, dy = gy - sw.y, dist = hypot(dx, dy);
      const prevAng = sw.ang;

      if (needDrive && dist > 2.5) {
        const desiredHeading = atan2(dy, dx);
        sw.ang = turnToward(sw.ang, desiredHeading, 1.15 * sw.stats.speedMult * dt);
        dAng = wrapAng(sw.ang - prevAng);
        const alignErr = abs(wrapAng(desiredHeading - sw.ang));
        const turnThrottle = alignErr > 0.95 ? 0 : clamp(1 - max(0, alignErr - 0.12) / 0.83, 0, 1);
        const moveStep = min(dist * max(0, cos(alignErr)), maxSpd * turnThrottle * dt);
        if (moveStep > 0.0001) {
          const prevX = sw.x, prevY = sw.y;
          sw.x += cos(sw.ang) * moveStep;
          sw.y += sin(sw.ang) * moveStep;
          movedDist = hypot(sw.x - prevX, sw.y - prevY);
        }
      } else if (tgt) {
        const tgtAng = atan2(tgt.y - sw.y, tgt.x - sw.x);
        sw.ang = turnToward(sw.ang, tgtAng, 0.75 * dt);
        dAng = wrapAng(sw.ang - prevAng);
      }

      // 1:1 ground-locked + differential left/right tracks (counter-rotate visibly when pivoting!)
      sw.trackL = (sw.trackL || 0) + movedDist - dAng * 14;
      sw.trackR = (sw.trackR || 0) + movedDist + dAng * 14;
      sw.stridePhase = 0.5 * (sw.trackL + sw.trackR);

      if (movedDist > 0) {
        sw.treadDustDist = (sw.treadDustDist || 0) + movedDist;
        if (sw.treadDustDist >= 22) {
          sw.treadDustDist -= 22;
          if (api.puff && !_heavyLoad) {
            const rx = sw.x - cos(sw.ang) * 20;
            const ry = sw.y - sin(sw.ang) * 20;
            api.puff(rx, ry, 3, 5.5, 0.55, '165,152,130', 14, 0.36);
          }
        }
      }
    }

    const targetSpd = (!locked && maxSpd > 0.01) ? clamp(movedDist / max(0.001, maxSpd * dt), 0, 1) : 0;
    sw.speed += (targetSpd - sw.speed) * min(1, dt * 6.0);
    if (sw.speed < 0.005) sw.speed = 0;

    if (!sw.lockedDown) {
      const desiredTurret = tgt ? atan2(tgt.y - sw.y, tgt.x - sw.x) : sw.ang;
      sw.turretAng = turnToward(sw.turretAng, desiredTurret, 3.8 * dt);
    }

    // Primary: Twin 280mm Siege Turret (staggered battleship shells with independent left/right barrel recoil!)
    sw.priCd -= dt;
    if (tgt && sw.priCd <= 0 && !locked) {
      sw.priCd = max(0.62, 1.48 - up.fire * 0.075);
      sw.altSide = 1 - sw.altSide;
      const side = sw.altSide ? 1 : -1;
      if (side < 0) sw.recoilL = 1; else sw.recoilR = 1;
      sw.recoil = 0.75;
      sw.fl = 1;

      const a = sw.turretAng;
      const mx = sw.x + cos(a) * 26 - sin(a) * 6 * side;
      const my = sw.y + sin(a) * 26 + cos(a) * 6 * side;
      const dmg = refHp * (1.6 + up.fire * 0.2) * mult;
      const rad = 58 + up.fire * 3;
      pushBolt(mx, my, tgt.x, tgt.y, '#ef4444', '#fef08a', 4.4, 0.16);
      swSplash(tgt.x, tgt.y, rad, dmg, { pen: 1, armorBonus: 0.4, crit: up.fire >= 5 });
      pushRing(tgt.x, tgt.y, 8, rad, '#ef4444', 3.5, 0.36, false);
      if (api.boomFx) api.boomFx(tgt.x, tgt.y, rad * 0.85, true);
      if (api.decal) api.decal(tgt.x, tgt.y, 'scorch', 18);
      if (api.shake) api.shake(5);
      submitLight(mx, my, 85, '255,120,50', 1.0, 20);
      submitLight(tgt.x, tgt.y, 110, '255,95,45', 1.05, 18);
      if (api.sfx) api.sfx('tank', sw.x, sw.y);
    }

    // Secondary Tier 1 (sec >= 2): Side Sponson Flamethrowers
    sw.secCd -= dt;
    if (up.sec >= 2 && sw.secCd <= 0 && Array.isArray(G.enemies)) {
      const flRange = 112 + up.sec * 7;
      let firedFlame = false;
      for (const side of [-1, 1]) {
        const coneAng = sw.ang + side * PI * 0.5;
        let hitAny = false;
        for (let i = 0; i < G.enemies.length; i++) {
          const e = G.enemies[i];
          if (!e || e.dead) continue;
          const d = hypot(e.x - sw.x, e.y - sw.y);
          if (d > flRange) continue;
          const ea = atan2(e.y - sw.y, e.x - sw.x);
          if (abs(wrapAng(ea - coneAng)) <= 0.65) {
            const fdmg = refHp * (0.36 + up.sec * 0.045) * mult;
            dealSwDamage(e, fdmg, { pen: 0.75 });
            applyBurn(e, fdmg * 0.6, 2.8);
            hitAny = true;
          }
        }
        if (hitAny) {
          firedFlame = true;
          const fx = sw.x - sin(sw.ang) * 14 * side;
          const fy = sw.y + cos(sw.ang) * 14 * side;
          pushFlame(fx, fy, coneAng, flRange * 0.92, 0.55, 0.28);
          submitLight(fx + cos(coneAng) * 45, fy + sin(coneAng) * 45, 78, '255,115,35', 0.85, 16);
        }
      }
      sw.secCd = firedFlame ? 0.24 : 0.3;
    }

    // Secondary Tier 2 (sec >= 6): Rear VLS Missile Battery
    sw.sec2Cd -= dt;
    if (up.sec >= 6 && sw.sec2Cd <= 0) {
      const pool = collectVisibleTargets(10, true);
      if (pool.length) {
        sw.sec2Cd = max(2.8, 4.8 - (up.sec - 6) * 0.35);
        sw.vlsFlash = 1.0;
        const count = min(10, 6 + floor((up.sec - 6) * 1.1));
        const dmg = refHp * (0.85 + up.sec * 0.09) * mult;
        for (let i = 0; i < count; i++) {
          const pick = pool[i % pool.length];
          const sx = sw.x - cos(sw.ang) * 18 + (Math.random() - 0.5) * 12;
          const sy = sw.y - sin(sw.ang) * 18 + (Math.random() - 0.5) * 12;
          const d = hypot(pick.x - sx, pick.y - sy);
          pushProjectile({
            kind: 'vls',
            x: sx, y: sy, z: 12, sx, sy,
            tx: pick.x, ty: pick.y, tgt: pick,
            ang: atan2(pick.y - sy, pick.x - sx),
            dur: clamp(d / 210 + i * 0.06, 0.45, 1.45),
            apexZ: 68 + (i % 3) * 14, startZ: 12,
            dmg, rad: 40, col: '#ef4444', rgb: '239,68,68', hitAir: true
          });
        }
        if (api.sfx) api.sfx('nade', sw.x, sw.y);
      } else {
        sw.sec2Cd = 0.45;
      }
    }

    // Tactical Module (mod >= 1): Ram Plow Crush + Reactive Aegis Armor Aggro Absorption
    if (up.mod >= 1) {
      const crushR = 38 + up.mod * 2.6;
      if (Array.isArray(G.enemies)) {
        for (let i = 0; i < G.enemies.length; i++) {
          const e = G.enemies[i];
          if (!e || e.dead) continue;
          const d = hypot(e.x - sw.x, e.y - sw.y);
          if (d <= crushR + (e.r || 6)) {
            const isLight = !e.boss && !e.tb && !e.robo && !e.mech && (e.type === 'technical' || !e.veh);
            const crushDmg = isLight ? max(e.hp * 2.5, refHp * 2.5 * mult) : refHp * (1.2 + up.mod * 0.15) * mult * dt * 4;
            dealSwDamage(e, crushDmg, { pen: 1 });
            if (!e.dead) e.stun = max(e.stun || 0, 0.5);
          }
        }
      }
      // Absorb nearby enemy projectiles heading toward the fort (aggro soak onto Ratte's massive hull)
      sw.pdCd -= dt;
      if (sw.pdCd <= 0) {
        sw.pdCd = 0.14;
        const soakR = 92 + up.mod * 10;
        const shot = interceptNearestShot(sw.x, sw.y, soakR);
        if (shot) {
          sw.shieldFlash = 1.0;
          sw.aggroAbsorbed++;
          // Reactive armor mitigates 75% of absorbed shell damage
          sw.hp = max(1, sw.hp - max(10, (shot.dmg || 20) * 0.25));
          pushRing(sw.x, sw.y, 20, 48, '#ef4444', 3, 0.25, false);
          if (api.spark && !_heavyLoad) api.spark(shot.x, shot.y, 6, 95, ['#ef4444', '#fbbf24'], 0.22, 1.6);
        }
      }
    }

    // Mk III OMEGA: Fortress Lockdown (deploys hydraulic anchors & smoothly slews hyper-rail turret!)
    if (sw.omegaActive) {
      if (sw.omegaActiveT > 0) {
        sw.omegaActiveT -= dt;
        sw.lockedDown = true;
        const d = sw.omegaData;
        if (d) {
          if (!d.tgt || d.tgt.dead || !isTargetVisible(d.tgt)) {
            d.tgt = pickTarget(sw.x, sw.y, max(460, getVision() * 1.45), { preferHeavy: true, canAir: true });
          }
          d.shotT -= dt;
          if (d.tgt) {
            const desiredLockAng = atan2(d.tgt.y - sw.y, d.tgt.x - sw.x);
            // Smooth 4.2 rad/s turret slew — ZERO instant turret teleport!
            sw.turretAng = turnToward(sw.turretAng, desiredLockAng, 4.2 * dt);
            const aimErr = abs(wrapAng(desiredLockAng - sw.turretAng));
            if (d.shotT <= 0 && d.shotsLeft > 0 && sw.lockK >= 0.85 && aimErr < 0.22) {
              const t2 = d.tgt;
              d.shotsLeft--;
              d.shotT = 0.48;
              sw.recoilL = sw.recoilR = sw.recoil = 1;
              const mx = sw.x + cos(sw.turretAng) * 28;
              const my = sw.y + sin(sw.turretAng) * 28;
              const bx = mx + cos(sw.turretAng) * min(520, hypot(t2.x - mx, t2.y - my) + 120);
              const by = my + sin(sw.turretAng) * min(520, hypot(t2.x - mx, t2.y - my) + 120);
              const hyperDmg = refHp * (2.6 + up.omega * 0.25) * mult;
              pierceLine(mx, my, bx, by, 22, 10, hyperDmg, { pen: 1, armorBonus: 0.5, crit: true, hitAir: true });
              swSplash(t2.x, t2.y, 82, hyperDmg * 0.72, { pen: 1, armorBonus: 0.4, stun: 1.5, hitAir: true });
              pushBeam(mx, my, bx, by, '#ef4444', '#ffffff', 9, 0.26);
              pushRing(t2.x, t2.y, 12, 92, '#ef4444', 5, 0.42, true);
              if (api.boomFx) api.boomFx(t2.x, t2.y, 72, true);
              if (api.shake) api.shake(8.5);
              submitLight(t2.x, t2.y, 145, '255,60,40', 1.35, 22);
              if (api.sfx) api.sfx('boom', t2.x, t2.y, 1.0);
              if (t2.dead) d.tgt = null;
            }
          }
        }
        if (sw.omegaActiveT <= 0) {
          sw.lockedDown = false;
          sw.omegaData = null;
        }
      } else {
        sw.omegaCd -= dt;
        if (sw.omegaCd <= 0 && tgt) {
          sw.omegaCd = sw.omegaMaxCd;
          const shots = 4 + floor((up.omega - 3) * 0.5);
          sw.omegaActiveT = shots * 0.62 + 0.55;
          sw.lockedDown = true;
          sw.omegaData = { shotsLeft: shots, shotT: 0.22, tgt };
          pushRing(sw.x, sw.y, 18, 86, '#ef4444', 4.5, 0.5, false);
          if (api.feed) api.feed('RATTE · FORTRESS LOCKDOWN · HYPER-RAIL ONLINE!', '239,68,68', 'star');
          if (api.shake) api.shake(7);
          if (api.sfx) api.sfx('tbin');
        }
      }
    }
  }

  // ---- 4. ARCHANGEL (Untargetable Orbital Weapons Platform) ----
  function updateArchangel(sw, dt, ph, refHp) {
    const api = getApi();
    const G = api.G;
    const up = sw.up;
    const mult = sw.stats.dpsMult;

    // Deliberate, surgical military orbital targeting director with cluster-hold hysteresis & speed cap (never sprints!)
    sw._archHoldT = max(0, (sw._archHoldT || 0) - dt);
    const hasHold = Number.isFinite(sw._archGx) && Number.isFinite(sw._archGy);
    let holdAlive = false;
    if (hasHold && sw._archHoldT > 0 && Array.isArray(G.enemies)) {
      for (let i = 0; i < G.enemies.length; i++) {
        const e = G.enemies[i];
        if (e && !e.dead && isTargetVisible(e) && hypot(e.x - sw._archGx, e.y - sw._archGy) <= 115) {
          holdAlive = true;
          break;
        }
      }
    }
    let hasCluster = holdAlive;
    if (!holdAlive) {
      const cl = pickCluster(95, false);
      if (cl) {
        sw._archGx = cl.x;
        sw._archGy = cl.y;
        sw._archHoldT = 2.0;
        hasCluster = true;
      } else {
        sw._archGx = NaN;
        sw._archGy = NaN;
        sw._archHoldT = 0;
      }
    }
    const gx = hasCluster ? sw._archGx : cos(sw.time * 0.18) * (ph + 92);
    const gy = hasCluster ? sw._archGy : sin(sw.time * 0.18) * (ph + 92);
    const dxG = gx - sw.x, dyG = gy - sw.y, distToGoal = hypot(dxG, dyG);
    const maxSlew = 74 * Math.sqrt(max(0.5, sw.stats.speedMult));
    if (distToGoal > 0.5) {
      // Smooth ease-out approach with strict max velocity so reticle glides with orbital weight
      const desiredSpd = min(maxSlew, distToGoal * 1.35);
      const step = min(distToGoal, desiredSpd * dt);
      sw.x += (dxG / distToGoal) * step;
      sw.y += (dyG / distToGoal) * step;
    }
    sw.ang += 0.28 * dt;

    const remDist = hypot(gx - sw.x, gy - sw.y);
    const targetLock = hasCluster
      ? (remDist <= 34 ? 1.0 : clamp(1 - (remDist - 34) / 150, 0.25, 0.78))
      : 0.35;
    sw.lockK = lerp(sw.lockK || 0, targetLock, min(1, dt * (targetLock > (sw.lockK || 0) ? 2.8 : 3.4)));
    if (!sw.reticle) {
      sw.reticle = { x: sw.x, y: sw.y, r: (21 + 2 * sw.mark) * 1.25, alpha: 1, lockK: sw.lockK };
    } else {
      sw.reticle.x = sw.x;
      sw.reticle.y = sw.y;
      sw.reticle.r = (21 + 2 * sw.mark) * 1.25;
      sw.reticle.alpha = 1;
      sw.reticle.lockK = sw.lockK;
    }

    // Primary: Rods from God (1..6 tungsten kinetic penetrator salvos)
    sw.priCd -= dt;
    if (sw.priCd <= 0) {
      const targetCl = pickCluster(85, false);
      if (targetCl) {
        sw.priCd = max(1.35, 2.85 - up.fire * 0.13);
        const salvos = clamp(1 + floor(up.fire / 2), 1, 6);
        const rodDmg = refHp * (1.7 + up.fire * 0.22) * mult / Math.pow(salvos, 0.28);
        const rodRad = 56 + up.fire * 3;
        for (let i = 0; i < salvos; i++) {
          const a = (i / max(1, salvos)) * TAU + sw.time;
          const off = i === 0 ? 0 : (24 + (i % 3) * 16);
          pushRod(
            targetCl.x + cos(a) * off,
            targetCl.y + sin(a) * off,
            0.34 + i * 0.08,
            rodDmg, rodRad, '#a855f7'
          );
        }
        if (api.tone) api.tone(1600, 0.16, 'sine', -1200, 0.03);
      } else {
        sw.priCd = 0.3;
      }
    }

    // Sync sw.rods in place (zero GC churn) for AAA orbital rendering in v2_models_superweapons.js
    const rLen = _fx.rods.length;
    if (!sw.rods) sw.rods = [];
    for (let i = 0; i < rLen; i++) {
      const r = _fx.rods[i];
      let dst = sw.rods[i];
      if (!dst) dst = sw.rods[i] = { x: 0, y: 0, progress: 0, rad: 40, hit: false, alpha: 1 };
      dst.x = r.x;
      dst.y = r.y;
      dst.progress = clamp(r.t / max(0.05, r.dur), 0, 1);
      dst.rad = r.rad;
      dst.hit = !!r.hit;
      dst.alpha = r.hit ? clamp(1 - (r.t - r.dur) / 0.25, 0, 1) : 1;
    }
    sw.rods.length = rLen;

    // Secondary (sec >= 2): Continuous Scorching Orbital Ion Beam smoothly sweeping across targets!
    if (up.sec >= 2) {
      if (!sw.ionTarget || sw.ionTarget.dead || !isTargetVisible(sw.ionTarget)) {
        sw.ionTarget = pickTarget(sw.x, sw.y, max(450, getVision() * 1.5), { preferHeavy: true, canAir: true });
      }
      if (sw.ionTarget) {
        const it = sw.ionTarget;
        const beamW = 7 + up.sec * 0.9;
        if (!sw.ionBeam) {
          sw.ionBeam = { x: it.x, y: it.y, w: beamW, col: '#a855f7', core: '#f5d0fe' };
        } else {
          const bdx = it.x - sw.ionBeam.x, bdy = it.y - sw.ionBeam.y, bd = hypot(bdx, bdy);
          const maxBeamSpd = 145 * Math.sqrt(max(0.5, sw.stats.speedMult));
          if (bd > 0.5) {
            const bStep = min(bd, min(maxBeamSpd, bd * 4.5) * dt);
            sw.ionBeam.x += (bdx / bd) * bStep;
            sw.ionBeam.y += (bdy / bd) * bStep;
          }
          sw.ionBeam.w = beamW;
        }
        sw.secCd -= dt;
        if (sw.secCd <= 0) {
          sw.secCd = 0.14;
          const tickDmg = refHp * (0.48 + up.sec * 0.08) * mult;
          dealSwDamage(it, tickDmg, { pen: 1, armorBonus: 0.45, stripShield: 0.65, crit: up.sec >= 6 });
          if (up.sec >= 6) {
            swSplash(sw.ionBeam.x, sw.ionBeam.y, 44, tickDmg * 0.55, { pen: 1, burn: 2.2, hitAir: !!it.air });
          }
          if (api.spark && !_heavyLoad) api.spark(sw.ionBeam.x, sw.ionBeam.y, 4, 85, ['#c084fc', '#ffffff'], 0.2, 1.7);
          submitLight(sw.ionBeam.x, sw.ionBeam.y, 90, '168,85,247', 1.0, 20);
        }
      } else {
        sw.ionBeam = null;
      }
    }

    // Tactical Module (mod >= 1): EMP Shockwave + Gas Zone Clearing + Recon +40% Vulnerability Paint!
    sw.modCd -= dt;
    if (up.mod >= 1 && sw.modCd <= 0) {
      sw.modCd = max(2.8, 5.8 - up.mod * 0.28);
      const empR = max(240, getVision() * 1.08);
      const stunDur = 1.6 + up.mod * 0.22;
      const paintDur = 5.5 + up.mod * 0.55;
      const empDmg = refHp * (0.55 + up.mod * 0.08) * mult;
      let hitCount = 0;

      const applyEmpList = (list) => {
        if (!Array.isArray(list)) return;
        for (let i = 0; i < list.length; i++) {
          const e = list[i];
          if (!e || e.dead || !isTargetVisible(e)) continue;
          // Recon +40% vulnerability paint (native index.html hurtEnemy e.mkT / e.mkB!)
          e.mkB = max(e.mkT > G.time ? (e.mkB || 0) : 0, 0.40);
          e.mkT = max(e.mkT || 0, G.time + paintDur);
          e.rev = max(e.rev || 0, paintDur);
          if (e.robo || e.mech || e.air || e.veh || e.sh > 0) {
            e.stun = max(e.stun || 0, stunDur);
            if (e.sh > 0) e.sh = max(0, e.sh - empDmg * 1.4);
            dealSwDamage(e, empDmg, { pen: 1, armorBonus: 0.35 });
          }
          hitCount++;
        }
      };
      applyEmpList(G.enemies);
      applyEmpList(G.sky);

      // Clear / shrink FORT_V2.weather.gasZones!
      let gasPurged = 0;
      const zones = V2.weather && V2.weather.gasZones;
      if (Array.isArray(zones) && zones.length > 0) {
        for (let i = zones.length - 1; i >= 0; i--) {
          const z = zones[i];
          if (!z) continue;
          if (up.mod >= 4) {
            zones.splice(i, 1);
            gasPurged++;
          } else {
            z.life = min(z.life, 0.4);
            z.r *= 0.45;
            z.targetR *= 0.45;
            z.alpha *= 0.35;
            if (z.life <= 0.45) {
              zones.splice(i, 1);
              gasPurged++;
            }
          }
        }
        V2.weather.gasActive = zones.length > 0;
      }

      if (hitCount > 0 || gasPurged > 0) {
        pushRing(0, 0, 20, empR, '#a855f7', 4.5, 0.58, false);
        submitLight(sw.x, sw.y, empR * 0.85, '168,85,247', 1.15, 45);
        if (api.tone) api.tone(280, 0.26, 'sawtooth', 520, 0.035);
        if (gasPurged > 0 && api.feed) {
          api.feed('ARCHANGEL EMP · GAS CLOUDS PURGED & HOSTILES PAINTED +40%!', '168,85,247', 'star');
        }
      }
    }

    // Mk III OMEGA: Nova Convergence (4-beam converging orbital detonation!)
    if (sw.omegaActive) {
      if (sw.omegaActiveT > 0) {
        sw.omegaActiveT -= dt;
        const d = sw.omegaData;
        if (d) {
          const p = clamp(1 - sw.omegaActiveT / d.dur, 0, 1);
          const spread = (1 - p * p) * 240;
          const beams = [];
          for (let i = 0; i < 4; i++) {
            const a = d.spin + i * (PI * 0.5) + p * 1.4;
            beams.push({ x: d.tx + cos(a) * spread, y: d.ty + sin(a) * spread });
          }
          sw.novaBeams = { tx: d.tx, ty: d.ty, p, beams };

          if (p >= 1 && !d.detonated) {
            d.detonated = true;
            const novaR = 175 + up.omega * 10;
            const novaDmg = refHp * (5.2 + up.omega * 0.55) * mult;
            swSplash(d.tx, d.ty, novaR, novaDmg, { pen: 1, armorBonus: 0.5, crit: true, stun: 2.4, hitAir: true });
            pushRing(d.tx, d.ty, 14, novaR, '#e879f9', 7, 0.68, true);
            pushRing(d.tx, d.ty, 8, novaR * 0.65, '#ffffff', 4, 0.45, false);
            if (api.boomFx) api.boomFx(d.tx, d.ty, novaR * 0.85, true);
            if (api.shake) api.shake(12);
            if (api.hapt) api.hapt('heavy');
            submitLight(d.tx, d.ty, novaR * 1.4, '216,120,255', 1.6, 36);
            if (V2.chaosgl2 && typeof V2.chaosgl2.submitShockwave === 'function') {
              V2.chaosgl2.submitShockwave(d.tx, d.ty, novaR, 1.0);
            }
            if (api.sfx) api.sfx('boom', d.tx, d.ty, 1.2);
          }
        }
        if (sw.omegaActiveT <= 0) {
          sw.novaBeams = null;
          sw.omegaData = null;
        }
      } else {
        sw.omegaCd -= dt;
        if (sw.omegaCd <= 0) {
          const targetCl = pickCluster(120, true);
          if (targetCl) {
            sw.omegaCd = sw.omegaMaxCd;
            const dur = 1.15;
            sw.omegaActiveT = dur;
            sw.omegaData = { tx: targetCl.x, ty: targetCl.y, dur, spin: sw.time, detonated: false };
            if (api.feed) api.feed('ARCHANGEL · NOVA CONVERGENCE INITIATED!', '168,85,247', 'star');
            if (api.sfx) api.sfx('tbin');
          } else {
            sw.omegaCd = 0.5;
          }
        }
      }
    }
  }

  // ---- 5. TITAN-X (Giant Bipedal Apex Assault Mech) ----
  function updateTitanX(sw, dt, ph, refHp) {
    const api = getApi();
    const G = api.G;
    const up = sw.up;
    const mult = sw.stats.dpsMult;
    const wire = getWireOut(ph);
    const patrolR = max(ph + 50, wire + 14);

    sw.bladeT = max(0, sw.bladeT - dt * 3.4);
    sw.overdriveT = max(0, sw.overdriveT - dt);
    const rateBoost = sw.overdriveT > 0 ? 2.5 : 1.0;

    // Phase 1: Orbital Drop-Pod Crater Impact during enterK (0 -> 0.55)
    if (!sw.enterImpacted) {
      sw.speed = 0;
      const k = clamp(sw.enterK / 0.55, 0, 1);
      sw.z = (1 - k * k) * 220;
      if (sw.enterK >= 0.55) {
        sw.enterImpacted = true;
        sw.z = 0;
        pushRing(sw.x, sw.y, 12, 128, '#22d3ee', 5.5, 0.55, true);
        if (api.boomFx) api.boomFx(sw.x, sw.y, 76, true);
        if (api.decal) api.decal(sw.x, sw.y, 'scorch', 30);
        if (api.puff) api.puff(sw.x, sw.y, 14, 12, 0.9, '155,190,205', 48, 0.55);
        if (api.shake) api.shake(11);
        if (api.sfx) api.sfx('boom', sw.x, sw.y, 1.1);
        if (V2.chaosgl2 && typeof V2.chaosgl2.submitShockwave === 'function') {
          V2.chaosgl2.submitShockwave(sw.x, sw.y, 118, 1.0);
        }
        swSplash(sw.x, sw.y, 120, refHp * 2.4 * mult, { pen: 1, armorBonus: 0.4, stun: 1.8 });
      }
      return;
    }

    // Jet-Leap Slam parabolic jump kinematics!
    if (sw.leaping) {
      sw.speed = 0;
      sw.leapK += dt * 1.95;
      const p = clamp(sw.leapK, 0, 1);
      sw.x = lerp(sw.leapFromX, sw.leapToX, p);
      sw.y = lerp(sw.leapFromY, sw.leapToY, p);
      sw.z = sin(p * PI) * 86;
      sw.ang = atan2(sw.leapToY - sw.leapFromY, sw.leapToX - sw.leapFromX);
      sw.legAng = sw.ang;
      sw.torsoAng = sw.ang;
      sw.turretAng = sw.ang;
      if (p >= 1) {
        sw.leaping = false;
        sw.z = 0;
        sw.orb = atan2(sw.y, sw.x);
        const slamR = 105 + up.mod * 8;
        const slamDmg = refHp * (2.1 + up.mod * 0.22) * mult;
        swSplash(sw.x, sw.y, slamR, slamDmg, { pen: 1, armorBonus: 0.45, stun: 1.8 + up.mod * 0.14 });
        pushRing(sw.x, sw.y, 14, slamR, '#22d3ee', 5, 0.48, true);
        if (api.boomFx) api.boomFx(sw.x, sw.y, 64, true);
        if (api.decal) api.decal(sw.x, sw.y, 'scorch', 22);
        if (api.shake) api.shake(8);
        submitLight(sw.x, sw.y, 140, '34,211,238', 1.3, 24);
        if (api.sfx) api.sfx('boom', sw.x, sw.y, 0.95);
      }
      return;
    }

    // Aggressive bipedal patrol gravitating toward armored clusters (smooth lookahead tangent — zero stutter!)
    const tgt = pickTarget(sw.x, sw.y, max(350, getVision() * 1.25), { preferHeavy: true, canAir: true });
    const curOrb = atan2(sw.y, sw.x);
    const curR = hypot(sw.x, sw.y);
    sw.orb = curOrb;

    let needWalk = false;
    let goalOrb = curOrb + 0.36;
    if (tgt) {
      const threatOrb = atan2(tgt.y, tgt.x);
      const orbDiff = wrapAng(threatOrb - curOrb);
      if (abs(orbDiff) > 0.16 || abs(curR - patrolR) > 10) {
        needWalk = true;
        goalOrb = curOrb + clamp(orbDiff, -0.40, 0.40);
      }
    } else {
      needWalk = true;
    }

    const gx = cos(goalOrb) * patrolR;
    const gy = keepRunwayClear(gx, sin(goalOrb) * patrolR, ph);
    const dx = gx - sw.x, dy = gy - sw.y, dist = hypot(dx, dy);
    const maxSpd = 50 * sw.stats.speedMult;

    let movedDist = 0;
    if (needWalk && dist > 2.5) {
      const desiredHeading = atan2(dy, dx);
      // Clean bipedal pivoting (2.6 rad/s); dampen forward push during big turns to prevent sideways sliding
      sw.legAng = turnToward(sw.legAng, desiredHeading, 2.6 * dt);
      const alignErr = abs(wrapAng(desiredHeading - sw.legAng));
      const turnThrottle = alignErr > 1.05 ? 0 : clamp(1 - max(0, alignErr - 0.15) / 0.95, 0, 1);
      const moveStep = min(dist * max(0, cos(alignErr)), maxSpd * turnThrottle * dt);
      if (moveStep > 0.0001) {
        const prevX = sw.x, prevY = sw.y;
        sw.x += cos(sw.legAng) * moveStep;
        sw.y += sin(sw.legAng) * moveStep;
        movedDist = hypot(sw.x - prevX, sw.y - prevY);
      }
    } else if (tgt) {
      const tgtAng = atan2(tgt.y - sw.y, tgt.x - sw.x);
      sw.legAng = turnToward(sw.legAng, tgtAng, 1.4 * dt);
    }

    // Lock stridePhase 1:1 to real world distance moved (TAU / 30 matches 16u bipedal stride)
    if (movedDist > 0) {
      sw.stridePhase += movedDist * (TAU / 30);
      const stepIdx = floor(sw.stridePhase / PI);
      if (stepIdx !== sw.lastStepIdx) {
        sw.lastStepIdx = stepIdx;
        const side = (stepIdx % 2) ? 1 : -1;
        const fx = sw.x - sin(sw.legAng) * 8 * side;
        const fy = sw.y + cos(sw.legAng) * 8 * side;
        if (api.puff && !_heavyLoad) api.puff(fx, fy, 4, 6, 0.55, '165,160,145', 16, 0.4);
        if (api.tone) api.tone(64, 0.08, 'sine', -26, 0.03);
      }
    }

    // Smoothly ease sw.speed (0..1) so Titan-X settles into a solid planted combat stance when idle
    const targetSpeed = maxSpd > 0.01 ? clamp(movedDist / max(0.001, maxSpd * dt), 0, 1) : 0;
    sw.speed += (targetSpeed - sw.speed) * min(1, dt * 7.5);
    if (sw.speed < 0.005) sw.speed = 0;

    // Independent upper torso slew (5.4 rad/s)
    const desiredTorso = tgt ? atan2(tgt.y - sw.y, tgt.x - sw.x) : sw.legAng;
    sw.torsoAng = turnToward(sw.torsoAng, desiredTorso, 5.4 * dt);
    sw.turretAng = sw.torsoAng;
    sw.ang = sw.legAng;

    // Primary: Twin Plasma Gatlings (2.5x fire rate during Reactor Overdrive!)
    sw.priCd -= dt * rateBoost;
    if (tgt && sw.priCd <= 0) {
      sw.priCd = max(0.085, 0.22 - up.fire * 0.013);
      sw.altSide = 1 - sw.altSide;
      const side = sw.altSide ? 1 : -1;
      if (side < 0) sw.recoilL = 1; else sw.recoilR = 1;
      sw.fl = 0.85;
      const a = sw.torsoAng;
      const mx = sw.x + cos(a) * 20 - sin(a) * 12 * side;
      const my = sw.y + sin(a) * 20 + cos(a) * 12 * side;
      const dmg = refHp * (0.42 + up.fire * 0.055) * mult;
      pushBolt(mx, my, tgt.x + (Math.random() - 0.5) * 6, tgt.y + (Math.random() - 0.5) * 6, '#22d3ee', '#ecfeff', 2.6, 0.1);
      dealSwDamage(tgt, dmg, { pen: 0.92, armorBonus: 0.2, crit: sw.overdriveT > 0 });
      swSplash(tgt.x, tgt.y, 20, dmg * 0.35, { pen: 0.9, hitAir: !!tgt.air });
      if (sw.altSide && api.tone) api.tone(720 + (sw.overdriveT > 0 ? 220 : 0), 0.045, 'sawtooth', -240, 0.02);
    }

    // Secondary (sec >= 2): Shoulder Rail-Pods
    sw.secCd -= dt * rateBoost;
    if (up.sec >= 2 && sw.secCd <= 0) {
      const hvt = pickTarget(sw.x, sw.y, max(400, getVision() * 1.35), { preferHeavy: true, canAir: true });
      if (hvt) {
        sw.secCd = max(1.05, 2.35 - up.sec * 0.12);
        const volleys = up.sec >= 6 ? 2 : 1;
        const dmg = refHp * (1.25 + up.sec * 0.15) * mult;
        for (let v = 0; v < volleys; v++) {
          const side = v === 0 ? -1 : 1;
          const sx = sw.x - sin(sw.torsoAng) * 14 * side;
          const sy = sw.y + cos(sw.torsoAng) * 14 * side;
          const aimA = atan2(hvt.y - sy, hvt.x - sx);
          const len = min(440, hypot(hvt.x - sx, hvt.y - sy) + 95);
          const bx = sx + cos(aimA) * len;
          const by = sy + sin(aimA) * len;
          pierceLine(sx, sy, bx, by, 13, 4 + floor(up.sec / 3), dmg, { pen: 1, armorBonus: 0.4, crit: true, hitAir: true });
          pushBeam(sx, sy, bx, by, '#22d3ee', '#ffffff', 4.5, 0.18);
        }
        submitLight(sw.x, sw.y, 90, '34,211,238', 1.0, 26);
        if (api.tone) api.tone(1380, 0.1, 'sawtooth', -900, 0.03);
      } else {
        sw.secCd = 0.25;
      }
    }

    // Tactical Module:
    // - mod >= 1: Aegis Hex-Shield (reduces fort/unit damage by up to 45% via fortPress + baseImpact hooks, plus shell intercept)
    if (up.mod >= 1) {
      sw.shieldR = max(ph + 26, 68);
      sw.pdCd -= dt;
      if (sw.pdCd <= 0) {
        sw.pdCd = 0.28;
        const shot = interceptNearestShot(sw.x, sw.y, 95 + up.mod * 6);
        if (shot) {
          sw.shieldFlash = 1.0;
          if (api.spark && !_heavyLoad) api.spark(shot.x, shot.y, 6, 95, ['#22d3ee', '#ffffff'], 0.24, 1.7);
        }
      }
    }

    // - mod >= 2: Jet-Leap Slam onto armored clusters/bosses
    sw.modCd -= dt;
    if (up.mod >= 2 && sw.modCd <= 0) {
      const leapTgt = pickTarget(sw.x, sw.y, max(280, getVision() * 0.92), { preferHeavy: true, canAir: false });
      if (leapTgt && hypot(leapTgt.x - sw.x, leapTgt.y - sw.y) > 70) {
        sw.modCd = max(3.6, 6.5 - up.mod * 0.26);
        sw.leaping = true;
        sw.leapK = 0;
        sw.leapFromX = sw.x;
        sw.leapFromY = sw.y;
        const clampR = max(ph + 34, min(getVision() * 0.82, hypot(leapTgt.x, leapTgt.y)));
        const la = atan2(leapTgt.y, leapTgt.x);
        sw.leapToX = cos(la) * clampR;
        sw.leapToY = keepRunwayClear(sw.leapToX, sin(la) * clampR, ph);
        pushRing(sw.x, sw.y, 8, 52, '#22d3ee', 3, 0.3, false);
        if (api.tone) api.tone(420, 0.22, 'sawtooth', 520, 0.032);
        return;
      } else {
        sw.modCd = 0.45;
      }
    }

    // - mod >= 5: Thermal Arc Blade melee cleave when swarms crowd Titan-X
    sw.sec2Cd -= dt * rateBoost;
    if (up.mod >= 5 && sw.sec2Cd <= 0 && Array.isArray(G.enemies)) {
      const bladeR = 72 + up.mod * 4.5;
      let closest = null, bestD = bladeR;
      for (let i = 0; i < G.enemies.length; i++) {
        const e = G.enemies[i];
        if (!e || e.dead) continue;
        const d = hypot(e.x - sw.x, e.y - sw.y);
        if (d < bestD) { bestD = d; closest = e; }
      }
      if (closest) {
        sw.sec2Cd = max(0.85, 1.8 - (up.mod - 5) * 0.14);
        sw.bladeT = 1.0;
        const slashAng = atan2(closest.y - sw.y, closest.x - sw.x);
        sw.torsoAng = slashAng;
        const cleaveDmg = refHp * (1.85 + up.mod * 0.2) * mult;
        for (let i = 0; i < G.enemies.length; i++) {
          const e = G.enemies[i];
          if (!e || e.dead) continue;
          const d = hypot(e.x - sw.x, e.y - sw.y);
          if (d <= bladeR + (e.r || 6)) {
            const ea = atan2(e.y - sw.y, e.x - sw.x);
            if (abs(wrapAng(ea - slashAng)) <= 1.25) {
              dealSwDamage(e, cleaveDmg, { pen: 1, armorBonus: 0.4, crit: true });
            }
          }
        }
        pushSlash(sw.x, sw.y, slashAng, 2.4, bladeR, 0.3, '#22d3ee');
        submitLight(sw.x + cos(slashAng) * 32, sw.y + sin(slashAng) * 32, 105, '34,211,238', 1.2, 20);
        if (api.tone) api.tone(860, 0.14, 'triangle', -640, 0.035);
      } else {
        sw.sec2Cd = 0.22;
      }
    }

    // Mk III OMEGA: Reactor Overdrive (24-missile spiraling barrage + 2.5x fire rate!)
    if (sw.omegaActive) {
      sw.omegaCd -= dt;
      if (sw.omegaActiveT > 0) sw.omegaActiveT -= dt;
      if (sw.omegaCd <= 0) {
        const pool = collectVisibleTargets(18, true);
        if (pool.length) {
          sw.omegaCd = sw.omegaMaxCd;
          sw.overdriveT = 4.2 + (up.omega - 3) * 0.2;
          sw.omegaActiveT = sw.overdriveT;
          const missiles = 24;
          const mDmg = refHp * (0.68 + up.omega * 0.08) * mult;
          for (let i = 0; i < missiles; i++) {
            const pick = pool[i % pool.length];
            const launchA = (i / missiles) * TAU;
            const d = hypot(pick.x - sw.x, pick.y - sw.y);
            pushProjectile({
              kind: 'spiral',
              x: sw.x, y: sw.y, z: 22, sx: sw.x, sy: sw.y,
              tx: pick.x, ty: pick.y, tgt: pick,
              ang: launchA,
              dur: clamp(d / 250 + i * 0.032, 0.42, 1.35),
              apexZ: 44 + (i % 4) * 10, startZ: 22,
              dmg: mDmg, rad: 38, col: '#22d3ee', rgb: '34,211,238',
              hitAir: true, spiral: (i % 2 ? 1 : -1) * (18 + (i % 3) * 8), phase: i * 0.65
            });
          }
          pushRing(sw.x, sw.y, 14, 130, '#22d3ee', 5, 0.55, false);
          if (api.feed) api.feed('TITAN-X · REACTOR OVERDRIVE · 24-MISSILE BARRAGE!', '34,211,238', 'star');
          if (api.shake) api.shake(8);
          if (api.sfx) api.sfx('tbin');
        } else {
          sw.omegaCd = 0.5;
        }
      }
    }
  }

  // ---- 6. HIVE-MIND (Autonomous Drone & Nanite Carrier) ----
  function updateHivemind(sw, dt, ph, refHp) {
    const api = getApi();
    const G = api.G;
    const up = sw.up;
    const mult = sw.stats.dpsMult;
    const orbitR = max(ph + 34, 68);

    // Stable defensive hover orbit over/outside the fort (ZERO double-spin; internal model rings spin independently!)
    const prevX = sw.x, prevY = sw.y, prevAng = sw.ang;
    sw.orb = wrapAng(sw.orb + (0.34 * sw.stats.speedMult) * dt);
    const goalX = cos(sw.orb) * orbitR;
    const goalY = sin(sw.orb) * orbitR;
    sw.x = lerp(sw.x, goalX, min(1, dt * 4));
    sw.y = lerp(sw.y, goalY, min(1, dt * 4));
    const vx = (sw.x - prevX) / max(0.001, dt);
    const vy = (sw.y - prevY) / max(0.001, dt);
    sw.vx = vx;
    sw.vy = vy;
    const spdMag = hypot(vx, vy);
    const tangentAng = spdMag > 1 ? atan2(vy, vx) : (sw.orb + PI * 0.5);
    sw.ang = turnToward(sw.ang, tangentAng, 0.85 * dt);
    sw.turretAng = sw.ang;
    const yawRate = wrapAng(sw.ang - prevAng) / max(0.001, dt);
    const targetBank = clamp(yawRate * 0.45, -0.45, 0.45);
    sw.bank += (targetBank - sw.bank) * min(1, dt * 4.5);
    sw.speed = clamp(spdMag / max(1, orbitR * 0.34), 0, 1);

    // Primary: 8 -> 40 (60 in Mk III OMEGA!) Fluid Inertial Boid / Flocking Hunter-Killer Drones
    const drones = sw.drones;
    const nDrones = drones.length;
    const perDroneDmg = refHp * (0.20 + up.fire * 0.025) * mult / Math.pow(max(1, nDrones / 8), 0.42);
    const visR = max(360, getVision() * 1.25);

    for (let i = 0; i < nDrones; i++) {
      const dr = drones[i];
      dr.fl = max(0, dr.fl - dt * 5.5);
      dr.cd -= dt;

      // Stagger target scans across frames for zero-lag 60-drone swarms
      if ((!dr.tgt || dr.tgt.dead || !isTargetVisible(dr.tgt)) && ((i + floor(sw.time * 20)) % 3 === 0 || nDrones <= 24)) {
        dr.tgt = pickTarget(dr.x, dr.y, visR, { canAir: true });
      }

      const phOff = dr.phase != null ? dr.phase : (dr.phase = i * 1.37);
      dr.orb += (1.75 + (i % 5) * 0.24) * dt * (i % 2 ? 1 : -1);
      let gx, gy;
      if (dr.tgt && !dr.tgt.dead) {
        const hoverR = 26 + (i % 4) * 10 + sin(sw.time * 2.6 + phOff) * 12;
        gx = dr.tgt.x + cos(dr.orb) * hoverR;
        gy = dr.tgt.y + sin(dr.orb) * hoverR;
      } else {
        const escortR = dr.ring + sin(sw.time * 2.1 + phOff) * 10;
        gx = sw.x + cos(dr.orb) * escortR;
        gy = sw.y + sin(dr.orb) * escortR;
      }

      // Real inertial boid velocity steering + banking (zero per-frame allocs!)
      const dx = gx - dr.x, dy = gy - dr.y, dd = hypot(dx, dy);
      const spd = dr.spd * sw.stats.speedMult;
      const desiredSpd = dd > 12 ? spd : spd * 0.72;
      let desVx = dd > 1 ? (dx / dd) * desiredSpd : cos(dr.ang) * desiredSpd;
      let desVy = dd > 1 ? (dy / dd) * desiredSpd : sin(dr.ang) * desiredSpd;
      // Subtle organic lateral weave so 60 drones form an alive swirling predator cloud
      const weave = sin(sw.time * 4.2 + phOff) * 28;
      desVx += -sin(dr.ang) * weave;
      desVy += cos(dr.ang) * weave;

      const steerK = min(1, dt * 5.2);
      dr.vx = lerp(dr.vx || 0, desVx, steerK);
      dr.vy = lerp(dr.vy || 0, desVy, steerK);
      const curSpd = hypot(dr.vx, dr.vy);
      if (curSpd > 0.01) {
        const clampedSpd = clamp(curSpd, spd * 0.65, spd * 1.15);
        dr.vx = (dr.vx / curSpd) * clampedSpd;
        dr.vy = (dr.vy / curSpd) * clampedSpd;
      }
      dr.x += dr.vx * dt;
      dr.y += dr.vy * dt;

      const prevDrAng = dr.ang || 0;
      const newAng = (dr.vx * dr.vx + dr.vy * dr.vy) > 1 ? atan2(dr.vy, dr.vx) : prevDrAng;
      const drYaw = wrapAng(newAng - prevDrAng) / max(0.001, dt);
      dr.ang = newAng;
      dr.bank = lerp(dr.bank || 0, clamp(drYaw * 0.22, -0.75, 0.75), min(1, dt * 7.0));

      if (dr.tgt && !dr.tgt.dead && dr.cd <= 0 && hypot(dr.tgt.x - dr.x, dr.tgt.y - dr.y) < 120) {
        dr.cd = max(0.28, 0.56 - up.fire * 0.022);
        dr.fl = 1;
        if (!_heavyLoad || (i % 2 === 0)) {
          pushBolt(dr.x, dr.y, dr.tgt.x, dr.tgt.y, '#10b981', '#d1fae5', 1.6, 0.09);
        }
        dealSwDamage(dr.tgt, perDroneDmg, { pen: 0.92, airBonus: 0.35 });
      }
      dr.firing = dr.fl > 0.1;
      if (dr.tgt && !dr.tgt.dead) {
        dr.targetX = dr.tgt.x;
        dr.targetY = dr.tgt.y;
      } else {
        dr.targetX = dr.x + cos(dr.ang) * 28;
        dr.targetY = dr.y + sin(dr.ang) * 28;
      }
    }

    // Secondary (sec >= 4): Kamikaze Arc-Drones targeting HVTs, VBIEDs & bosses
    sw.secCd -= dt;
    if (up.sec >= 4 && sw.secCd <= 0) {
      const hvt = pickTarget(sw.x, sw.y, max(420, getVision() * 1.4), { preferHvt: true, canAir: true });
      if (hvt) {
        sw.secCd = max(1.6, 3.4 - (up.sec - 4) * 0.25);
        sw.launchFlash = 1.0;
        const count = 2 + floor((up.sec - 4) / 2); // 2..5 kamikaze arc-drones
        const dmg = refHp * (1.25 + up.sec * 0.14) * mult;
        for (let i = 0; i < count; i++) {
          const a = (i / count) * TAU + sw.time;
          const sx = sw.x + cos(a) * 18;
          const sy = sw.y + sin(a) * 18;
          const d = hypot(hvt.x - sx, hvt.y - sy);
          pushProjectile({
            kind: 'kamikaze',
            x: sx, y: sy, z: 32, sx, sy,
            tx: hvt.x, ty: hvt.y, tgt: hvt,
            ang: a,
            dur: clamp(d / 280 + i * 0.07, 0.35, 1.1),
            apexZ: 22, startZ: 32,
            dmg, rad: 44, col: '#34d399', rgb: '16,185,129',
            hitAir: true, stun: 1.4
          });
        }
        if (api.tone) api.tone(1120, 0.09, 'triangle', 480, 0.025);
      } else {
        sw.secCd = 0.35;
      }
    }

    // Tactical Module (mod >= 1): Repair Nanite Cloud + Live Repair Nanite Streams (sw.nanites)
    if (up.mod >= 1) {
      sw.nanitePulse += dt * 3;
      const healRate = 0.022 + up.mod * 0.0065; // 2.85%/s -> 8.7%/s wall & vehicle regen!
      if (!sw.nanites) sw.nanites = [];
      let nanCount = 0;
      const addNaniteTarget = (tx, ty, alpha) => {
        if (nanCount >= 3) return;
        let slot = sw.nanites[nanCount];
        if (!slot) slot = sw.nanites[nanCount] = { x0: 0, y0: 0, x1: 0, y1: 0, alpha: 0.8 };
        slot.x0 = sw.x;
        slot.y0 = sw.y;
        slot.x1 = tx;
        slot.y1 = ty;
        slot.alpha = alpha;
        nanCount++;
      };

      if (G.wallMax > 0) {
        if (G.wallHp > 0 && G.wallHp < G.wallMax) {
          G.wallHp = min(G.wallMax, G.wallHp + G.wallMax * healRate * dt);
          addNaniteTarget(cos(sw.orb) * ph, sin(sw.orb) * ph, 0.92);
        } else if (G.wallHp <= 0 && up.mod >= 5) {
          G.wallHp = min(G.wallMax * 0.35, G.wallHp + G.wallMax * healRate * 0.45 * dt);
          addNaniteTarget(cos(sw.orb) * ph, sin(sw.orb) * ph, 0.95);
        }
      }
      if (G.hp > 0 && G.hp < G.maxHp) {
        G.hp = min(G.maxHp, G.hp + G.maxHp * healRate * 0.65 * dt);
        addNaniteTarget(0, 0, 0.9);
      }
      // Heal friendly vehicles & aircraft
      const healList = (list) => {
        if (!Array.isArray(list)) return;
        for (let i = 0; i < list.length; i++) {
          const u = list[i];
          if (!u || u.dead) continue;
          if (u.max > 0 && u.hp != null && u.hp < u.max) {
            u.hp = min(u.max, u.hp + u.max * healRate * 1.4 * dt);
            if (u.hp < u.max * 0.98) addNaniteTarget(u.x || 0, u.y || 0, 0.88);
          }
          // Speed up baseOps interior equipment repair & heal _boHp
          if (u._boMaxHp > 0 && u._boHp < u._boMaxHp && !u._boDown) {
            u._boHp = min(u._boMaxHp, u._boHp + u._boMaxHp * healRate * 1.6 * dt);
            addNaniteTarget(u.x || 0, u.y || 0, 0.88);
          }
          if (u._boDown) {
            u._boRepairProg = (u._boRepairProg || 0) + dt * (0.28 + up.mod * 0.06);
            u._boJuryT = (u._boJuryT || 0) + dt * (1.2 + up.mod * 0.35);
            addNaniteTarget(u.x || 0, u.y || 0, 1.0);
            if (u._boRepairProg >= 1) {
              u._boDown = false;
              u._boHp = u._boMaxHp || 100;
              u._boRepairProg = 0;
              u._boEngId = null;
              u._boOnlineFlash = 1.0;
            }
          }
        }
      };
      healList(G.units);
      healList(G.fleet);
      healList(G.air);
      healList(G.aa);
      if (G.gun && G.gun._boDown) {
        G.gun._boRepairProg = (G.gun._boRepairProg || 0) + dt * (0.28 + up.mod * 0.06);
        addNaniteTarget(G.gun.x || 0, G.gun.y || 0, 1.0);
        if (G.gun._boRepairProg >= 1) {
          G.gun._boDown = false;
          G.gun._boHp = G.gun._boMaxHp || 100;
          G.gun._boRepairProg = 0;
          G.gun._boEngId = null;
          G.gun._boOnlineFlash = 1.0;
        }
      }

      // Speed Med Bay & revive downed baseOps squad soldiers!
      if (Array.isArray(G.sold)) {
        for (let i = 1; i < G.sold.length; i++) {
          const s = G.sold[i];
          if (!s) continue;
          if (s._inMedBay) {
            s._healT = (s._healT || 0) + dt * (1.5 + up.mod * 0.35);
            addNaniteTarget(s.x || 0, s.y || 0, 0.95);
          } else if (s._down) {
            s._downT = (s._downT || 0) + dt * (1.5 + up.mod * 0.45);
            addNaniteTarget(s.x || 0, s.y || 0, 1.0);
            if (up.mod >= 3 && s._downT >= max(1.2, 4.0 - up.mod * 0.25)) {
              s._down = false;
              s._inMedBay = false;
              s._carriedBy = null;
              s._medAssigned = null;
              s._boHp = s._boMaxHp || 100;
              s._downT = 0;
              s._healedFlash = 1.0;
              pushRing(s.x, s.y, 4, 18, '#10b981', 2, 0.35, false);
            }
          } else if (s._boMaxHp > 0 && s._boHp < s._boMaxHp) {
            s._boHp = min(s._boMaxHp, s._boHp + s._boMaxHp * healRate * 2 * dt);
            addNaniteTarget(s.x || 0, s.y || 0, 0.82);
          }
        }
      }
      // Fallback maintenance stream to fort center (0,0) when healthy
      if (nanCount === 0) {
        addNaniteTarget(0, 0, 0.55 + 0.15 * sin(sw.nanitePulse));
      }
      sw.nanites.length = nanCount;
    } else if (sw.nanites && sw.nanites.length) {
      sw.nanites.length = 0;
    }

    // Tactical Module (mod >= 4): Tesla Relay Links chaining lightning between drones & hostiles
    sw.modCd -= dt;
    if (up.mod >= 4 && sw.modCd <= 0) {
      const startTgt = pickTarget(sw.x, sw.y, visR, { preferHeavy: true, canAir: true });
      if (startTgt) {
        sw.modCd = max(0.65, 1.55 - (up.mod - 4) * 0.12);
        const hops = 3 + floor(up.mod / 2);
        const chainDmg = refHp * (0.85 + up.mod * 0.12) * mult;
        _chainHit.clear();
        const pts = [{ x: sw.x, y: sw.y }];
        // Route through nearest drone for visual relay!
        if (nDrones > 0) {
          const relay = drones[floor(sw.time * 7) % nDrones];
          pts.push({ x: relay.x, y: relay.y });
        }
        let cur = startTgt;
        for (let h = 0; h < hops && cur; h++) {
          _chainHit.add(cur);
          pts.push({ x: cur.x, y: cur.y });
          dealSwDamage(cur, chainDmg * Math.pow(0.86, h), { pen: 1, stripShield: 0.65, armorBonus: 0.3 });
          const cx = cur.x, cy = cur.y;
          cur = pickNextChainTarget(cx, cy, 135, _chainHit);
        }
        _chainHit.clear();
        pushChain(pts, '#34d399', 0.32);
        submitLight(startTgt.x, startTgt.y, 85, '16,185,129', 1.0, 22);
        if (api.tone) api.tone(620, 0.1, 'sawtooth', 380, 0.028);
      } else {
        sw.modCd = 0.25;
      }
    }

    // Mk III OMEGA: Swarm Apocalypse (full-map plasma lightning storm!)
    if (sw.omegaActive) {
      if (sw.omegaActiveT > 0) {
        sw.omegaActiveT -= dt;
        const d = sw.omegaData;
        if (d) {
          d.tick -= dt;
          if (d.tick <= 0) {
            d.tick = 0.22;
            const pool = collectVisibleTargets(16, true);
            const stormDmg = refHp * (1.15 + up.omega * 0.13) * mult;
            const strikes = min(pool.length, 6 + floor(up.omega / 2));
            for (let i = 0; i < strikes; i++) {
              const e = pool[(i + d.wave * 3) % pool.length];
              if (!e || e.dead) continue;
              const dr = nDrones ? drones[(i * 7 + d.wave) % nDrones] : sw;
              pushChain([{ x: dr.x, y: dr.y }, { x: e.x, y: e.y }], '#6ee7b7', 0.24);
              dealSwDamage(e, stormDmg, { pen: 1, armorBonus: 0.4, stripShield: 0.8, crit: true });
              if (!e.dead) e.stun = max(e.stun || 0, 0.6);
              if (i < 3) submitLight(e.x, e.y, 110, '16,235,145', 1.2, 26);
            }
            d.wave++;
            if (strikes > 0 && api.shake) api.shake(3.5);
            if (strikes > 0 && api.tone) api.tone(480 + (d.wave % 4) * 90, 0.12, 'sawtooth', 340, 0.032);
          }
        }
        if (sw.omegaActiveT <= 0) sw.omegaData = null;
      } else {
        sw.omegaCd -= dt;
        if (sw.omegaCd <= 0) {
          const pool = collectVisibleTargets(6, true);
          if (pool.length) {
            sw.omegaCd = sw.omegaMaxCd;
            sw.omegaActiveT = 2.2 + (up.omega - 3) * 0.15;
            sw.omegaData = { tick: 0, wave: 0 };
            pushRing(sw.x, sw.y, 18, max(220, getVision()), '#10b981', 5, 0.6, false);
            if (api.feed) api.feed('HIVE-MIND · SWARM APOCALYPSE STORM!', '16,185,129', 'star');
            if (api.shake) api.shake(7);
            if (api.sfx) api.sfx('tbin');
          } else {
            sw.omegaCd = 0.5;
          }
        }
      }
    }
  }

  // ==================== SHARED COMBAT SUPPORT HELPERS ====================
  function collectVisibleTargets(limit, includeAir) {
    const api = getApi();
    const G = api && api.G;
    const out = [];
    if (!G) return out;
    if (Array.isArray(G.enemies)) {
      for (let i = 0; i < G.enemies.length && out.length < limit; i++) {
        const e = G.enemies[i];
        if (e && !e.dead && isTargetVisible(e)) out.push(e);
      }
    }
    if (includeAir && Array.isArray(G.sky)) {
      for (let i = 0; i < G.sky.length && out.length < limit; i++) {
        const e = G.sky[i];
        if (e && !e.dead && isTargetVisible(e)) out.push(e);
      }
    }
    return out;
  }

  function pickNextChainTarget(x, y, range, hitSet) {
    const api = getApi();
    const G = api && api.G;
    if (!G) return null;
    let best = null, bestD2 = range * range;
    const lists = [G.enemies, G.sky];
    for (let li = 0; li < lists.length; li++) {
      const list = lists[li];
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

  function interceptNearestShot(ox, oy, range) {
    const api = getApi();
    const G = api && api.G;
    if (!G) return null;
    const r2 = range * range;
    const arrays = [G.eshots, G.skyShots, G.es];
    for (let ai = 0; ai < arrays.length; ai++) {
      const arr = arrays[ai];
      if (!Array.isArray(arr) || !arr.length) continue;
      let bestIdx = -1, bestD2 = r2, bx = 0, by = 0;
      for (let i = arr.length - 1; i >= 0; i--) {
        const s = arr[i];
        if (!s || s.done || (s.t != null && s.t < 0)) continue;
        let sx = s.x, sy = s.y;
        if (s.tx != null && s.dur > 0 && s.t != null) {
          const k = clamp(s.t / s.dur, 0, 1);
          sx = lerp(s.x, s.tx, k);
          sy = lerp(s.y, s.ty, k);
        }
        const dx = sx - ox, dy = sy - oy;
        const d2 = dx * dx + dy * dy;
        if (d2 <= bestD2) {
          bestD2 = d2; bestIdx = i; bx = sx; by = sy;
        }
      }
      if (bestIdx >= 0) {
        const removed = arr.splice(bestIdx, 1)[0];
        return { x: bx, y: by, dmg: removed.dmg || 20, k: removed.k || 'shot' };
      }
    }
    return null;
  }

  // ==================== FX SIMULATION STEP ====================
  function updateFx(dt) {
    const api = getApi();

    for (let i = _fx.bolts.length - 1; i >= 0; i--) {
      _fx.bolts[i].life -= dt;
      if (_fx.bolts[i].life <= 0) _fx.bolts.splice(i, 1);
    }
    for (let i = _fx.beams.length - 1; i >= 0; i--) {
      _fx.beams[i].life -= dt;
      if (_fx.beams[i].life <= 0) _fx.beams.splice(i, 1);
    }
    for (let i = _fx.flames.length - 1; i >= 0; i--) {
      _fx.flames[i].life -= dt;
      if (_fx.flames[i].life <= 0) _fx.flames.splice(i, 1);
    }
    for (let i = _fx.slashes.length - 1; i >= 0; i--) {
      _fx.slashes[i].life -= dt;
      if (_fx.slashes[i].life <= 0) _fx.slashes.splice(i, 1);
    }
    for (let i = _fx.chains.length - 1; i >= 0; i--) {
      _fx.chains[i].life -= dt;
      if (_fx.chains[i].life <= 0) _fx.chains.splice(i, 1);
    }
    for (let i = _fx.rings.length - 1; i >= 0; i--) {
      const r = _fx.rings[i];
      r.life -= dt;
      const p = clamp(1 - r.life / max(0.01, r.max), 0, 1);
      r.r = r.r0 + (r.r1 - r.r0) * (1 - (1 - p) * (1 - p));
      if (r.life <= 0) _fx.rings.splice(i, 1);
    }

    // Rods from God orbital kinetic strikes
    for (let i = _fx.rods.length - 1; i >= 0; i--) {
      const rod = _fx.rods[i];
      rod.t += dt;
      if (rod.t >= rod.dur && !rod.hit) {
        rod.hit = true;
        swSplash(rod.x, rod.y, rod.rad, rod.dmg, { pen: 1, armorBonus: 0.45, crit: true });
        pushRing(rod.x, rod.y, 10, rod.rad, rod.col, 4.5, 0.48, true);
        if (api && api.boomFx) api.boomFx(rod.x, rod.y, rod.rad * 0.85, true);
        if (api && api.decal) api.decal(rod.x, rod.y, 'scorch', 20);
        if (api && api.shake) api.shake(6);
        submitLight(rod.x, rod.y, rod.rad * 1.5, '168,85,247', 1.3, 24);
        if (api && api.sfx) api.sfx('boom', rod.x, rod.y, 0.9);
      }
      if (rod.t >= rod.dur + 0.25) _fx.rods.splice(i, 1);
    }

    // Homing / VLS / Spiral / Kamikaze projectiles
    for (let i = _fx.projectiles.length - 1; i >= 0; i--) {
      const p = _fx.projectiles[i];
      p.t += dt;
      const k = clamp(p.t / max(0.05, p.dur), 0, 1);
      if (p.tgt && !p.tgt.dead) {
        p.tx = p.tgt.x;
        p.ty = p.tgt.y;
      }
      const prevX = p.x, prevY = p.y, prevZ = p.z;
      let bx = lerp(p.sx, p.tx, k);
      let by = lerp(p.sy, p.ty, k);
      if (p.spiral) {
        const perpA = atan2(p.ty - p.sy, p.tx - p.sx) + PI * 0.5;
        const env = sin(k * PI);
        const off = sin(k * PI * 3 + (p.phase || 0)) * p.spiral * env;
        bx += cos(perpA) * off;
        by += sin(perpA) * off;
      }
      p.x = bx;
      p.y = by;
      p.z = (p.startZ || 10) * (1 - k) + sin(k * PI) * (p.apexZ || 34);
      p.ang = atan2((p.y - p.z) - (prevY - prevZ), p.x - prevX);

      p.trail.push({ x: p.x, y: p.y - p.z * 0.65 });
      if (p.trail.length > 8) p.trail.shift();

      if (k >= 1) {
        swSplash(p.tx, p.ty, p.rad, p.dmg, {
          pen: 1,
          hitAir: !!p.hitAir,
          armorBonus: 0.25,
          stun: p.stun || 0
        });
        if (api && api.boomFx) api.boomFx(p.tx, p.ty, p.rad * 0.78, p.kind === 'vls');
        if (p.kind === 'kamikaze') {
          pushRing(p.tx, p.ty, 6, p.rad, p.col, 3, 0.34, false);
        }
        submitLight(p.tx, p.ty, p.rad * 1.4, p.rgb || '255,180,80', 0.9, 18);
        _fx.projectiles.splice(i, 1);
      }
    }
  }

  // ==================== MAIN UPDATE LOOP ====================
  function onUpdate(dt) {
    const api = getApi();
    if (!api || !api.running || api.paused || !api.G || api.G.choosing || api.G.over) return;
    if (!(dt > 0)) return;

    const G = api.G;
    _heavyLoad = isHeavyCombat();
    updateFx(dt);

    if (!G.sw || !G.sw.active) return;
    const sw = G.sw.active;
    sw.time += dt;
    sw.life -= dt;

    // 1.8s arrival interpolation
    if (sw.enterK < 1) {
      sw.enterT += dt;
      sw.enterK = clamp(sw.enterT / sw.enterDur, 0, 1);
    }

    // Decay common visual feedback channels
    sw.recoil = max(0, sw.recoil - dt * 4.5);
    sw.recoilL = max(0, sw.recoilL - dt * 4.8);
    sw.recoilR = max(0, sw.recoilR - dt * 4.8);
    sw.fl = max(0, sw.fl - dt * 5.0);
    sw.shieldFlash = max(0, sw.shieldFlash - dt * 3.2);
    sw.vlsFlash = max(0, (sw.vlsFlash || 0) - dt * 2.5);
    sw.launchFlash = max(0, (sw.launchFlash || 0) - dt * 2.4);

    const ph = getFortHalf();
    const refHp = getRefHp();

    // Step chassis-specific combat engine
    if (sw.id === 'behemoth') updateBehemoth(sw, dt, ph, refHp);
    else if (sw.id === 'valkyrie') updateValkyrie(sw, dt, ph, refHp);
    else if (sw.id === 'ratte') updateRatte(sw, dt, ph, refHp);
    else if (sw.id === 'archangel') updateArchangel(sw, dt, ph, refHp);
    else if (sw.id === 'titanx') updateTitanX(sw, dt, ph, refHp);
    else if (sw.id === 'hivemind') updateHivemind(sw, dt, ph, refHp);

    // Check expiry or critical hull failure
    if (!sw.untargetable && sw.hp <= 0) {
      finishDeployment(sw, 'destroyed');
    } else if (sw.life <= 0) {
      finishDeployment(sw, 'expired');
    }
  }

  // ==================== WORLD RENDERING & CHAOSGL2 INTEGRATION ====================
  function drawFallbackChassis(ctx, sw) {
    ctx.save();
    ctx.translate(sw.x, sw.y - (sw.z || 0) * 0.45);
    ctx.rotate(sw.ang || 0);
    ctx.fillStyle = 'rgba(10,16,22,0.85)';
    ctx.strokeStyle = sw.accent;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, 22, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = sw.accent;
    ctx.beginPath();
    ctx.moveTo(16, 0);
    ctx.lineTo(-10, -10);
    ctx.lineTo(-6, 0);
    ctx.lineTo(-10, 10);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawCombatUnderlay(ctx, sw, isNight) {
    // Titan-X Aegis Hex-Shield dome over fort
    if (sw.id === 'titanx' && sw.up.mod >= 1 && sw.enterImpacted) {
      const r = sw.shieldR || 72;
      const pulse = 0.22 + 0.08 * sin(sw.time * 4) + sw.shieldFlash * 0.25;
      ctx.save();
      ctx.strokeStyle = `rgba(34,211,238,${(pulse + 0.25).toFixed(2)})`;
      ctx.fillStyle = `rgba(34,211,238,${(pulse * 0.35).toFixed(2)})`;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = sw.time * 0.25 + (i / 6) * TAU;
        const px = cos(a) * r, py = sin(a) * r;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Hive-Mind Repair Nanite Cloud over fort
    if (sw.id === 'hivemind' && sw.up.mod >= 1) {
      const r = getFortHalf() + 34;
      const a = 0.14 + 0.06 * sin(sw.nanitePulse);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = `rgba(16,185,129,${(a + 0.22).toFixed(2)})`;
      ctx.fillStyle = `rgba(16,185,129,${a.toFixed(2)})`;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Expanding shockwave / stomp / EMP rings
    for (let i = 0; i < _fx.rings.length; i++) {
      const rg = _fx.rings[i];
      const a = clamp(rg.life / max(0.01, rg.max), 0, 1);
      ctx.save();
      ctx.globalAlpha = a * 0.85;
      ctx.strokeStyle = rg.col;
      ctx.lineWidth = rg.w * (0.4 + 0.6 * a);
      ctx.beginPath();
      ctx.arc(rg.x, rg.y, rg.r, 0, TAU);
      ctx.stroke();
      if (rg.fill) {
        ctx.globalAlpha = a * 0.16;
        ctx.fillStyle = rg.col;
        ctx.fill();
      }
      ctx.restore();
    }

    // Ratte sponson flames
    for (let i = 0; i < _fx.flames.length; i++) {
      const f = _fx.flames[i];
      const a = clamp(f.life / max(0.01, f.max), 0, 1);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = a * 0.72;
      ctx.fillStyle = '#ff6b1a';
      ctx.beginPath();
      ctx.moveTo(f.x, f.y);
      ctx.arc(f.x, f.y, f.len, f.ang - f.spread, f.ang + f.spread);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.moveTo(f.x, f.y);
      ctx.arc(f.x, f.y, f.len * 0.55, f.ang - f.spread * 0.6, f.ang + f.spread * 0.6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  function drawCombatOverlay(ctx, sw, isNight) {
    // 1. Active drones (Valkyrie interceptors / Hive-Mind swarm) unless models already drew them
    if (sw && sw.drones && sw.drones.length && !sw._modelsDrewDrones) {
      const col = sw.accent;
      ctx.save();
      for (let i = 0; i < sw.drones.length; i++) {
        const dr = sw.drones[i];
        ctx.save();
        ctx.translate(dr.x, dr.y - 16);
        ctx.rotate(dr.ang || 0);
        ctx.fillStyle = '#0f172a';
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(6, 0);
        ctx.lineTo(-4, -3.8);
        ctx.lineTo(-2, 0);
        ctx.lineTo(-4, 3.8);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        if (dr.fl > 0.1 || isNight) {
          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(1.5, 0, 1.4, 0, TAU);
          ctx.fill();
        }
        ctx.restore();
      }
      ctx.restore();
    }

    // 2. Behemoth Siege Breaker Beam
    if (sw && sw.sweepBeam) {
      const b = sw.sweepBeam;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(245,158,11,0.38)';
      ctx.lineWidth = b.w * 2.1;
      ctx.beginPath(); ctx.moveTo(b.x0, b.y0); ctx.lineTo(b.x1, b.y1); ctx.stroke();
      ctx.strokeStyle = b.col;
      ctx.lineWidth = b.w;
      ctx.beginPath(); ctx.moveTo(b.x0, b.y0); ctx.lineTo(b.x1, b.y1); ctx.stroke();
      ctx.strokeStyle = b.core;
      ctx.lineWidth = b.w * 0.36;
      ctx.beginPath(); ctx.moveTo(b.x0, b.y0); ctx.lineTo(b.x1, b.y1); ctx.stroke();
      ctx.restore();
    }

    // 3. Archangel Continuous Orbital Ion Beam & Nova Convergence Beams (skip fallback when models drew AAA orbital FX)
    if (sw && !sw._modelsDrewOrbital) {
      if (sw.ionBeam) {
        const ib = sw.ionBeam;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = 'rgba(168,85,247,0.38)';
        ctx.lineWidth = ib.w * 2.1;
        ctx.beginPath(); ctx.moveTo(ib.x, ib.y - 460); ctx.lineTo(ib.x, ib.y); ctx.stroke();
        ctx.strokeStyle = ib.col;
        ctx.lineWidth = ib.w;
        ctx.beginPath(); ctx.moveTo(ib.x, ib.y - 460); ctx.lineTo(ib.x, ib.y); ctx.stroke();
        ctx.strokeStyle = ib.core;
        ctx.lineWidth = ib.w * 0.35;
        ctx.beginPath(); ctx.moveTo(ib.x, ib.y - 460); ctx.lineTo(ib.x, ib.y); ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(ib.x, ib.y, ib.w * 0.7, 0, TAU); ctx.fill();
        ctx.restore();
      }
      if (sw.novaBeams) {
        const nb = sw.novaBeams;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (let i = 0; i < nb.beams.length; i++) {
          const pt = nb.beams[i];
          ctx.strokeStyle = '#c084fc';
          ctx.lineWidth = 7 + nb.p * 8;
          ctx.beginPath(); ctx.moveTo(pt.x, pt.y - 480); ctx.lineTo(pt.x, pt.y); ctx.stroke();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2.5 + nb.p * 3;
          ctx.beginPath(); ctx.moveTo(pt.x, pt.y - 480); ctx.lineTo(pt.x, pt.y); ctx.stroke();
        }
        ctx.strokeStyle = 'rgba(232,121,249,0.75)';
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(nb.tx, nb.ty, 12 + (1 - nb.p) * 110, 0, TAU); ctx.stroke();
        ctx.restore();
      }
    }

    // 4. Rods from God descending tungsten streaks (skip fallback when models drew AAA orbital FX)
    if (!sw || !sw._modelsDrewOrbital) {
      for (let i = 0; i < _fx.rods.length; i++) {
        const rod = _fx.rods[i];
        const p = clamp(rod.t / max(0.05, rod.dur), 0, 1);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        if (!rod.hit) {
          ctx.strokeStyle = 'rgba(192,132,252,0.55)';
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(rod.x, rod.y, rod.rad * (1 - p * 0.7), 0, TAU); ctx.stroke();
          const topY = rod.y - (1 - p) * 440;
          ctx.strokeStyle = '#e879f9';
          ctx.lineWidth = 5;
          ctx.beginPath(); ctx.moveTo(rod.x, topY - 85); ctx.lineTo(rod.x, topY); ctx.stroke();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(rod.x, topY - 55); ctx.lineTo(rod.x, topY); ctx.stroke();
        } else {
          const fade = clamp(1 - (rod.t - rod.dur) / 0.25, 0, 1);
          ctx.globalAlpha = fade;
          ctx.strokeStyle = '#f5d0fe';
          ctx.lineWidth = 10 * fade;
          ctx.beginPath(); ctx.moveTo(rod.x, rod.y - 460); ctx.lineTo(rod.x, rod.y); ctx.stroke();
        }
        ctx.restore();
      }
    }

    // 5. Thermal Arc Blade slashes
    for (let i = 0; i < _fx.slashes.length; i++) {
      const sl = _fx.slashes[i];
      const a = clamp(sl.life / max(0.01, sl.max), 0, 1);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = a;
      ctx.strokeStyle = sl.col;
      ctx.lineWidth = 10 * a;
      ctx.beginPath();
      ctx.arc(sl.x, sl.y, sl.r * 0.88, sl.ang - sl.arc * 0.5, sl.ang + sl.arc * 0.5);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3.5 * a;
      ctx.stroke();
      ctx.restore();
    }

    // 6. Rail / Hyper-rail beams
    for (let i = 0; i < _fx.beams.length; i++) {
      const b = _fx.beams[i];
      const a = clamp(b.life / max(0.01, b.max), 0, 1);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = a;
      ctx.lineCap = 'round';
      ctx.strokeStyle = b.col;
      ctx.lineWidth = b.w * (0.4 + 0.6 * a);
      ctx.beginPath(); ctx.moveTo(b.x0, b.y0); ctx.lineTo(b.x1, b.y1); ctx.stroke();
      ctx.strokeStyle = b.core;
      ctx.lineWidth = b.w * 0.35 * a;
      ctx.beginPath(); ctx.moveTo(b.x0, b.y0); ctx.lineTo(b.x1, b.y1); ctx.stroke();
      ctx.restore();
    }

    // 7. Fast tracers & PD laser bolts
    for (let i = 0; i < _fx.bolts.length; i++) {
      const b = _fx.bolts[i];
      const a = clamp(b.life / max(0.01, b.max), 0, 1);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = a;
      ctx.strokeStyle = b.col;
      ctx.lineWidth = b.w;
      ctx.beginPath(); ctx.moveTo(b.x0, b.y0); ctx.lineTo(b.x1, b.y1); ctx.stroke();
      ctx.strokeStyle = b.core;
      ctx.lineWidth = max(0.8, b.w * 0.42);
      ctx.beginPath(); ctx.moveTo(b.x0, b.y0); ctx.lineTo(b.x1, b.y1); ctx.stroke();
      ctx.restore();
    }

    // 8. Tesla Relay & Swarm Apocalypse lightning chains
    for (let i = 0; i < _fx.chains.length; i++) {
      const ch = _fx.chains[i];
      const a = clamp(ch.life / max(0.01, ch.max), 0, 1);
      if (ch.pts.length < 2) continue;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = a;
      ctx.strokeStyle = ch.col;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(ch.pts[0].x, ch.pts[0].y);
      for (let j = 1; j < ch.pts.length; j++) {
        const p0 = ch.pts[j - 1], p1 = ch.pts[j];
        const mx = (p0.x + p1.x) * 0.5 + (Math.random() - 0.5) * 12;
        const my = (p0.y + p1.y) * 0.5 + (Math.random() - 0.5) * 12;
        ctx.lineTo(mx, my);
        ctx.lineTo(p1.x, p1.y);
      }
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
    }

    // 9. Missiles, VLS, Spiral Barrage & Kamikaze Arc-Drones
    for (let i = 0; i < _fx.projectiles.length; i++) {
      const p = _fx.projectiles[i];
      const py = p.y - p.z * 0.65;
      ctx.save();
      if (p.trail.length > 1) {
        ctx.strokeStyle = p.col;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.moveTo(p.trail[0].x, p.trail[0].y);
        for (let t = 1; t < p.trail.length; t++) ctx.lineTo(p.trail[t].x, p.trail[t].y);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.translate(p.x, py);
      ctx.rotate(p.ang || 0);
      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = p.col;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(5.5, 0);
      ctx.lineTo(-3.5, -2.6);
      ctx.lineTo(-3.5, 2.6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
  }

  function renderSuperWeaponLayer(ctx, wantLayer) {
    const api = getApi();
    const G = api && api.G;
    if (!ctx || !G || !G.sw) return;

    const sw = G.sw.active;
    const isNight = (G.nightK || 0) > 0.35;

    // Even briefly after active ends, keep finishing residual combat FX on ground layer
    if (!sw) {
      if (wantLayer === 'ground') drawCombatOverlay(ctx, null, isNight);
      return;
    }
    if (sw.layer !== wantLayer) return;

    drawCombatUnderlay(ctx, sw, isNight);

    if (V2.superwModels && typeof V2.superwModels.drawWorldFX === 'function') {
      V2.superwModels.drawWorldFX(ctx, sw, isNight);
    } else {
      drawFallbackChassis(ctx, sw);
    }

    drawCombatOverlay(ctx, sw, isNight);

    // Ambient ChaosGL2 beacon light on active Super Weapon
    if (api.isAAA && api.isAAA()) {
      submitLight(sw.x, sw.y, sw.mark === 3 ? 135 : 95, sw.rgb, sw.mark === 3 ? 1.0 : 0.65, max(24, sw.z || 24));
    }
  }

  function fillRoundRect(ctx, x, y, w, h, r) {
    const rr = min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    ctx.closePath();
  }

  function drawWorldNameplateAndBeacon(info) {
    const api = getApi();
    const G = api && api.G;
    const ctx = api && api.ctx;
    if (!ctx || !G || !G.sw || !G.sw.active) return;

    const sw = G.sw.active;
    const sc = max(0.3, (info && info.sc) || api.sc || 1);
    const px = 1 / sc;
    const liftY = (sw.z || 0) * 0.45;
    const pulse = 0.5 + 0.5 * sin(sw.time * 7);

    // 1. Glowing pulsing ground arrival beacon ring (enterK < 1)
    if (sw.enterK < 1) {
      const ek = clamp(sw.enterK, 0, 1);
      const ringR = 38 + (1 - ek) * 52;
      const alpha = (1 - ek * 0.72) * (0.65 + 0.35 * pulse);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = sw.accent;
      ctx.lineWidth = max(2.2, 3 * px);
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, ringR, 0, TAU);
      ctx.stroke();

      // Rotating 4-bracket orbital drop reticle
      const spin = sw.time * 2.2;
      ctx.lineWidth = max(2.6, 3.4 * px);
      for (let i = 0; i < 4; i++) {
        const a0 = spin + i * (PI * 0.5) - 0.28;
        const a1 = a0 + 0.56;
        ctx.beginPath();
        ctx.arc(sw.x, sw.y, ringR + 8 * px, a0, a1);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 2. Crisp tactical nameplate + HP/Time bar right above the active Super Weapon
    const mkShort = sw.mark === 3 ? 'MK III' : sw.mark === 2 ? 'MK II' : 'MK I';
    const label = '\u2605 ' + sw.shortName + ' \u00b7 ' + mkShort;
    const fs = clamp(11 * px, 7.5, 16);
    const padX = 7 * px;
    const barH = 3.2 * px;
    const pillH = fs + padX * 1.15 + barH + 3.5 * px;

    ctx.save();
    ctx.font = '800 ' + fs.toFixed(1) + 'px Oxanium, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const textW = ctx.measureText(label).width;
    const pillW = max(72 * px, textW + padX * 2.2);
    const nx = sw.x;
    const ny = sw.y - liftY - max(38, 44 * px) - pillH * 0.5;
    const bx = nx - pillW * 0.5;
    const by = ny - pillH * 0.5;

    // Pill backdrop & accent rim
    fillRoundRect(ctx, bx, by, pillW, pillH, 5 * px);
    ctx.fillStyle = 'rgba(7,12,18,0.84)';
    ctx.fill();
    ctx.strokeStyle = sw.accent;
    ctx.lineWidth = max(1.2, 1.5 * px);
    ctx.stroke();

    // Label text
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(label, nx, by + fs * 0.65 + 2.5 * px);

    // Bottom progress strip: time remaining (left/top accent) + HP (if mortal)
    const barX = bx + 5 * px;
    const barW = pillW - 10 * px;
    const barY = by + pillH - barH - 3.2 * px;
    const timePct = clamp(sw.life / max(0.01, sw.maxLife), 0, 1);

    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(barX, barY, barW, barH);
    ctx.fillStyle = sw.accent;
    ctx.fillRect(barX, barY, barW * timePct, barH);

    if (!sw.untargetable && Number.isFinite(sw.hp) && sw.maxHp > 0) {
      const hpPct = clamp(sw.hp / sw.maxHp, 0, 1);
      const hpH = max(1.2 * px, barH * 0.45);
      ctx.fillStyle = hpPct > 0.35 ? '#4ade80' : '#f87171';
      ctx.fillRect(barX, barY - hpH - 1.2 * px, barW * hpPct, hpH);
    }
    ctx.restore();
  }

  function drawOffscreenIndicator(info) {
    const api = getApi();
    const G = api && api.G;
    if (!info || !info.ctx || !G || !G.sw || !G.sw.active) return;

    const sw = G.sw.active;
    const ctx = info.ctx;
    const VW = info.VW || api.VW || 0;
    const VH = info.VH || api.VH || 0;
    const sc = max(0.25, info.sc || api.sc || 1);
    if (VW <= 0 || VH <= 0) return;

    const camX = Number.isFinite(G.camX) ? G.camX : 0;
    const camY = Number.isFinite(G.camY) ? G.camY : 0;
    const sx = VW * 0.5 + (sw.x - camX) * sc;
    const sy = VH * 0.5 + (sw.y - (sw.z || 0) * 0.45 - camY) * sc;

    // Only draw edge arrow when active Super Weapon is outside the comfortable live viewport
    if (sx >= 24 && sx <= VW - 24 && sy >= 58 && sy <= VH - 74) return;

    const cx = VW * 0.5;
    const cy = VH * 0.5;
    const dx = sx - cx;
    const dy = sy - cy;
    const ang = atan2(dy, dx);
    const ux = cos(ang);
    const uy = sin(ang);

    const padL = 46, padR = 46, padT = 80, padB = 110;
    const limX = max(24, cx - (ux < 0 ? padL : padR));
    const limY = max(24, cy - (uy < 0 ? padT : padB));
    const tx = abs(ux) > 1e-4 ? limX / abs(ux) : 1e9;
    const ty = abs(uy) > 1e-4 ? limY / abs(uy) : 1e9;
    const t = min(tx, ty);
    const ex = clamp(cx + ux * t, padL, VW - padR);
    const ey = clamp(cy + uy * t, padT, VH - padB);
    const pulse = 0.55 + 0.45 * sin(sw.time * 8);

    ctx.save();
    // Pulsing directional chevron arrow at edge pointing straight toward the Super Weapon
    ctx.save();
    ctx.translate(ex, ey);
    ctx.rotate(ang);
    ctx.globalAlpha = 0.35 + 0.35 * pulse;
    ctx.strokeStyle = sw.accent;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, 14 + pulse * 4, 0, TAU);
    ctx.stroke();

    ctx.globalAlpha = 0.96;
    ctx.fillStyle = sw.accent;
    ctx.strokeStyle = '#070c12';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(14, 0);
    ctx.lineTo(-8, -9);
    ctx.lineTo(-4, 0);
    ctx.lineTo(-8, 9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Compact tactical pill inset slightly toward center so it never clips
    const label = '\u2605 ' + sw.shortName;
    ctx.font = '800 11px Oxanium, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(label).width;
    const pw = max(72, tw + 16);
    const ph = 22;
    const px = clamp(ex - ux * (pw * 0.5 + 16), 12 + pw * 0.5, VW - 12 - pw * 0.5);
    const py = clamp(ey - uy * 24, 62 + ph * 0.5, VH - 90 - ph * 0.5);

    fillRoundRect(ctx, px - pw * 0.5, py - ph * 0.5, pw, ph, 6);
    ctx.fillStyle = 'rgba(7,12,18,0.88)';
    ctx.fill();
    ctx.strokeStyle = sw.accent;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(label, px, py + 0.5);
    ctx.restore();
  }

  // ==================== TITAN-X AEGIS HEX-SHIELD DAMAGE REDUCTION ====================
  function getActiveFortDmgMult() {
    const api = getApi();
    const G = api && api.G;
    if (!G || !G.sw || !G.sw.active) return 1.0;
    const sw = G.sw.active;
    if (sw.id === 'titanx' && sw.up.mod >= 1 && sw.enterImpacted) {
      const red = min(0.45, 0.15 + sw.up.mod * 0.03);
      return 1 - red;
    }
    return 1.0;
  }

  // ==================== HOOK REGISTRATION ====================
  V2.on('boot', (api) => {
    if (_booted) return;
    _booted = true;
    _api = api;
    ensureSave(api.S);

    // Register Titan-X Aegis Hex-Shield fortPress override (chains any previous override cleanly)
    const prevFortPress = V2.overrides && V2.overrides.fortPress;
    V2.override('fortPress', (fallback, wave) => {
      let v = fallback;
      if (typeof prevFortPress === 'function') {
        const res = prevFortPress(fallback, wave);
        if (res !== undefined) v = res;
      }
      const m = getActiveFortDmgMult();
      if (m < 1 && _api && _api.G && _api.G.sw && _api.G.sw.active) {
        _api.G.sw.active.shieldFlash = max(_api.G.sw.active.shieldFlash, 0.55);
      }
      return v * m;
    });
  }, 10);

  V2.on('save', (S) => {
    ensureSave(S);
  }, -10);

  V2.on('renderHome', () => {
    ensureSave();
  }, 5);

  V2.on('renderBase', () => {
    ensureSave();
  }, 5);

  V2.on('renderResearch', () => {
    ensureSave();
  }, 5);

  V2.on('startRun', (G) => {
    ensureSave();
    initBattleSw(G || (getApi() && getApi().G));
  }, 15);

  V2.on('endRun', () => {
    cleanupBattleSw();
  }, 15);

  V2.on('waveClear', () => {
    const api = getApi();
    const G = api && api.G;
    if (!G || !G.sw || !G.sw.equippedId) return;
    if (G.sw.charges < G.sw.maxCharges) {
      G.sw.wavesHeld = (G.sw.wavesHeld | 0) + 1;
      if ((G.sw.hullLv | 0) >= 8 && G.sw.charges === 0 && G.sw.wavesHeld >= RECHARGE_WAVES) {
        G.sw.charges = 1;
        G.sw.wavesHeld = 0;
        if (typeof api.feed === 'function') api.feed('SUPER WEAPON RECHARGED!', '255,215,90', 'star');
        if (typeof api.sfx === 'function') api.sfx('clear');
        V2.emit('superwRecharged', G.sw);
      }
    }
  }, 15);

  // Reduce interior baseImpact damage when Titan-X Aegis Hex-Shield is active (runs before v2_base_ops prio 0)
  V2.on('baseImpact', (ev) => {
    if (!ev || !(ev.dmg > 0)) return;
    const m = getActiveFortDmgMult();
    if (m < 1) {
      ev.dmg *= m;
      const api = getApi();
      if (api && api.G && api.G.sw && api.G.sw.active) {
        api.G.sw.active.shieldFlash = 0.85;
      }
    }
  }, -10);

  V2.on('update', (dt) => {
    onUpdate(dt);
  }, 25);

  V2.on('drawUnitsPost', (ctx) => {
    renderSuperWeaponLayer(ctx, 'ground');
  }, 45);

  V2.on('drawPlanesPost', (_planes, ctx) => {
    renderSuperWeaponLayer(ctx, 'air');
  }, 45);

  V2.on('drawWorldEnd', (info) => {
    drawWorldNameplateAndBeacon(info);
  }, 48);

  V2.on('drawHud', (info) => {
    drawOffscreenIndicator(info);
  }, 48);

  // ==================== PUBLIC API EXPORT ====================
  V2.superw = {
    CATALOG,
    TRACKS,
    ensureSave,
    isUnlocked,
    canUnlock,
    unlock,
    equip,
    getEquipped,
    getUpgrades,
    getTotalLevel,
    getMark,
    getPowerRating,
    getUpgradeCost,
    canAffordUpgrade,
    buyUpgrade,
    getStats,
    deploy,
    focusActive,
    getBattleState,
    isFeatureOpen,
    openHangar
  };
})(typeof window !== 'undefined' ? window : globalThis);
