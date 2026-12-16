/* The Fort v2.0 — Gameplay Audit Fixes, Bigger Base & Expanded Fleet Scale
 * Owned exclusively by `gameplay-audit`.
 *
 * Addresses all scaling/economy/Valor/boss imbalances identified in the 8-theater audit
 * while strictly preserving Desert Outpost early-curve parity and all Owner Rules:
 *  1. Bigger Base: smooth wallHalfAt(l) growth past Lv 20 (194 -> ~268 at Lv 71) with zero
 *     clipping against Watchtower camera, lanes, runway, shoreline, fortBake, or baseFoot.
 *  2. Larger Garrison & Fleet Caps: up to 16 visible squad soldiers (balanced squadMult),
 *     5 Gun Trucks, 4 APCs, 5 Tanks, 4 Attack Helicopters (distinct courtyard pads),
 *     6 Fighter Jets (spaced runway apron), and 6-8 MG Nests (clear of flame bunkers/gate).
 *  3. Non-late capped upgrade cost explosion fix (medic/scav/crit/squad/bounty/dcap apply
 *     LATE_G knee past their T1 Desert cap — 0% change in Desert, clean scaling in T2-T8).
 *  4. Heavy hardware DPS calibration (RLINES tier multipliers + CAPS +3/theater parity so
 *     Tanks, Helis, Fighters, CIWS, Missile Launcher, Silo, and AC-130 Gunship matter late).
 *  5. Field Medic percentage-of-maxHp regen component (+0.12%/s per level, capped 3%/s)
 *     on top of flat 0.4*l HP/s so Medic stays relevant from Desert through Capital.
 *  6. Theater transition smoothing (City Ruins hp0/dmg0 spike & Jungle/Island dmgMul spike).
 *  7. Enemy vehicle thinning floor (VEH_THIN >= 0.25 past wave 54 so MBTs stay armored).
 *  8. Owner-Rule-faithful RP depth bonus (T2-T8), one-time Theater Boss trophy RP, lab-time
 *     gate-25 cliff smoothing, and Bounty Hunter HVT Valor cap fix.
 */
(function (global) {
  'use strict';

  const V2 = global.FORT_V2;
  if (!V2) return;

  // Parity constants matching index.html RWC[4] / HPC[4]
  const LATE_G = Math.exp(2.5 * Math.log(1.075)); // 1.1981693...
  const VEH_THIN_BASE = 0.965;
  const VEH_THIN_W0 = 15;
  const VEH_THIN_FLOOR = 0.25;
  const MEDIC_PCT_PER_LV = 0.0012; // +0.12% maxHp/s per level
  const MEDIC_PCT_CAP = 0.03;      // 3.0% maxHp/s cap

  // Non-`late` Armory lines whose caps grow per theater: apply LATE_G knee AT their T1 Desert cap
  // so Desert Outpost prices are 100% bit-for-bit identical while T2-T8 stop exploding to $608B.
  const NON_LATE_KNEE = Object.freeze({
    medic: 22,
    scav: 25,
    crit: 28,
    squad: 15,
    bounty: 20,
    dcap: 16
  });

  // Smoothed MAP_DIFT rows (Theaters 2..8): [hpMul, dmgMul, rewMul, hp0, dmg0]
  // Desert (T1), Mountain (T2), Coastal (T3), Capital (T8) untouched; smooths T4 City Wave-1
  // wall (hp0 30->20, dmg0 10.6->8.2), T5 Arctic (hp0 60->50, dmg0 17.1->15.2), and T6/T7
  // Jungle/Island dmgMul wall-oneshot spikes (226->195, 462->415) while keeping rewMul intact.
  const MAP_DIFT_PATCH = Object.freeze({
    3: [140,   30.7, 30.7, 20,  8.2],  // T4 City Ruins
    4: [550,   79.3, 79.3, 50, 15.2],  // T5 Arctic Station
    5: [2500, 195,  226,   80, 20.8],  // T6 Jungle Airstrip
    6: [7000, 415,  462,   90, 22.6]   // T7 Island Night-Ops
  });

  // Heavy hardware CAPS per-theater step alignment (+2 -> +3) so late theaters stay on curve
  // alongside Weapon Damage & Fort Walls (+3/theater). Desert T1 caps are 100% unchanged!
  const CAPS_STEP3 = [
    'truck', 'apc', 'tank', 'flame', 'heli', 'tesla',
    'sam', 'mlaunch', 'fighter', 'silo', 'gunship', 'ddef'
  ];

  // Calibrated RLINES tier multipliers (`t[k].mul`):
  // - Early Desert lines (dmg, squad, walls, nade, mines, truck, turret, apc, sniper, arty, aagun)
  //   keep Tier 0 `mul === 1.0` for 100% Desert early parity.
  // - Turret mid/late tiers trimmed slightly to account for 6-8 MG Nests on expanded forts.
  // - Late-unlock heavy hardware (tank, flame, mlaunch, heli, fighter, tesla, silo, gunship)
  //   calibrated so unlocking them feels impactful and stays relevant through Wave 100 Capital
  //   while accounting for larger fleet sizes (5 trucks, 4 APCs, 5 tanks, 4 helis, 6 fighters).
  const RLINES_MUL_V2 = Object.freeze({
    turret:  [1, 3.8, 14, 28, 36, 44],
    sniper:  [1, 8, 50, 140, 220, 340],
    truck:   [1, 2.2, 14, 70, 180, 300, 460],
    apc:     [1, 16, 110, 380, 620, 950],
    tank:    [4, 40, 260, 850, 1500, 2400],
    flame:   [12, 180, 750, 1500, 2400],
    heli:    [18, 220, 900, 1900, 3000],
    arty:    [1, 2.5, 10, 45, 85, 140, 210],
    tesla:   [50, 380, 1200, 2200, 3600],
    mlaunch: [25, 320, 1200, 2600, 4200],
    fighter: [80, 480, 1800, 4000, 6500],
    silo:    [60, 650, 3000, 7200, 13000],
    gunship: [450, 2400, 10000, 28000, 56000]
  });

  // Smooth the 10x lab-time cliff at gate 25 (was 3m at g=24 -> 30m at g=25)
  function smoothLabMinutes(gate, origMs) {
    if (!(gate >= 12 && gate <= 30)) return origMs;
    // Smooth exponential ramp from ~5 min at g=12 to ~32 min at g=30 (in 5-min steps past 10m)
    const raw = 5 * Math.pow(32 / 5, (gate - 12) / 18);
    const mins = raw < 10 ? Math.round(raw) : Math.round(raw / 5) * 5;
    return mins * 60e3;
  }

  // ==================== BIGGER BASE & EXPANDED FLEET FORMULAS ====================

  /**
   * Expanded fort half-width:
   *  - Lv 0: 10 (exact vanilla)
   *  - Lv 1..20: 14 + l*9 (23..194, exact vanilla Desert early/mid parity)
   *  - Lv 21..71+: smooth diminishing growth 194 + 86 * (1 - exp(-(l-20)/26))
   *    (Lv30: 221, Lv40: 240, Lv50: 253, Lv60: 262, Lv71: 268, asymptote: 280)
   */
  function wallHalfAtV2(l) {
    l = l | 0;
    if (l <= 0) return 10;
    if (l <= 20) return 14 + l * 9;
    return Math.round(194 + 86 * (1 - Math.exp(-(l - 20) / 26)));
  }

  /** Up to 16 visible squad soldiers (was hardcoded 8). */
  function squadVisCountV2(l) {
    return Math.min(16, Math.max(0, l | 0));
  }

  /**
   * Balanced per-soldier damage multiplier:
   *  - Lv 1..8: exact 0.7 (100% vanilla parity)
   *  - Lv 9..22: smoothly tracks vanilla total squad DPS (5.6 + 0.672*(l-8)) with a modest
   *    garrison cohesion edge (5.6 + 0.72*(l-8)) distributed across squadVisCountV2(l) soldiers,
   *    so doubling visible soldiers never doubles unintended DPS.
   */
  function squadMultV2(l) {
    l = l | 0;
    if (l <= 8) return 0.7;
    const vis = squadVisCountV2(l) || 1;
    const targetTotal = 5.6 + 0.72 * (l - 8);
    return targetTotal / vis;
  }

  /** Expanded vehicle, aircraft & emplacement unit counts (exact vanilla at low levels). */
  function truckCount(l) {
    l = l | 0;
    if (l <= 0) return 0;
    if (l <= 6) return Math.min(3, Math.ceil(l / 2));
    if (l < 10) return 3;
    if (l < 18) return 4;
    return 5;
  }

  function apcCount(l) {
    l = l | 0;
    if (l <= 0) return 0;
    if (l < 4) return 1;
    if (l < 10) return 2;
    if (l < 18) return 3;
    return 4;
  }

  function tankCount(l) {
    l = l | 0;
    if (l <= 0) return 0;
    if (l <= 6) return Math.min(3, Math.ceil(l / 2));
    if (l < 10) return 3;
    if (l < 18) return 4;
    return 5;
  }

  function heliCount(l) {
    l = l | 0;
    if (l <= 0) return 0;
    if (l < 4) return 1;
    if (l < 10) return 2;
    if (l < 18) return 3;
    return 4;
  }

  function fighterCount(l) {
    l = l | 0;
    if (l <= 0) return 0;
    if (l < 6) return Math.min(4, 1 + Math.floor(l / 2));
    if (l < 10) return 4;
    if (l < 16) return 5;
    return 6;
  }

  function turretCount(l, wallsLv) {
    l = l | 0;
    if (l <= 0) return 0;
    if (l <= 4) return l;
    const wl = wallsLv != null ? (wallsLv | 0) : (V2.api && V2.api.L ? (V2.api.L('walls') | 0) : 0);
    if (l >= 16 && wl >= 22) return 8;
    if (l >= 8 && wl >= 12) return 6;
    return 4;
  }

  function medicPctPerSec(l) {
    l = l | 0;
    return l > 0 ? Math.min(MEDIC_PCT_CAP, l * MEDIC_PCT_PER_LV) : 0;
  }

  /** Hired Medic crew count for Med Bay rescue loop (1 base with Med Bay, up to 4). */
  function medicCrewCount(l) {
    l = l | 0;
    if (l <= 0) return 0;
    return Math.min(4, 1 + Math.floor(l / 5));
  }

  /** Hired Engineer crew count for Engineering Bay repair loop (1 base, up to 4). */
  function engineerCrewCount(l) {
    l = l | 0;
    if (l <= 0) return 0;
    return Math.min(4, 1 + Math.floor(l / 4));
  }

  // ==================== BUILDING STRENGTH & DESTRUCTIBILITY REBALANCE ====================
  // In v1.1.2, RAID.hp=0.18 + RAID.hard=0.20 (8.2x at cap) + mp 1.4x / hangar 2.0x gave
  // the Fuel Depot 1.48x, Motor Pool 2.07x, and Airbase Hangar 2.95x the fort walls' HP!
  // Rebalanced so outer yards & interior bays/emplacements scale cleanly with player progress
  // and genuinely take heavy damage & fall when undefended (at W25, W35, W50, W75, W100),
  // while Depot Hardening + active defense let them survive intense pressure.
  const STRUCT_CFG = Object.freeze({
    raidHp: 0.11,         // Depot base = 11% of wall HP (was 18%)
    raidHard: 0.075,      // Max hardening = 3.7x at cap (was 8.2x -> depot stays <= 0.41x wall HP)
    raidArty: 0.28,       // Mortar/MLRS strike share on outer structures (was 0.20)
    raidMult: 1.25,       // +25% raider pick weight so outer yards draw real heat
    mpMul: 1.15,          // Motor Pool = 1.15x Depot (was 1.4x -> <= 0.47x wall HP)
    hgMul: 1.35,          // Maintenance Hangar / Airbase = 1.35x Depot (was 2.0x -> <= 0.55x wall HP)
    medBayWallFrac: 0.14, // Med Bay = 14% wall HP * bayHard (<= 0.32x wall HP)
    engBayWallFrac: 0.16, // Engineering Bay = 16% wall HP * bayHard (<= 0.36x wall HP)
    bayHardStep: 0.035,   // +3.5% per normalized darmor level (up to 2.26x)
    lightEquipFrac: 0.055,// MG Nest / Sniper / AA Gun = 5.5% wall HP * equipHard
    heavyEquipFrac: 0.075,// Artillery / SAM / Missile Launcher / CIWS = 7.5% wall HP * equipHard
    equipHardStep: 0.02,  // +2.0% per normalized darmor level
    soldierWallFrac: 0.028// Squad soldier casualty HP (~3-5 mortar/bomb splash hits across W15-W100)
  });

  function _wallRefHp(api) {
    const G = api && api.G;
    if (G && G.wallMax > 0) return G.wallMax;
    const L = api && api.L;
    const wl = L ? (L('walls') | 0) : 0;
    if (wl <= 0) return Math.max(800, G && G.maxHp ? G.maxHp * 4 : 800);
    if (api && typeof api.wallMaxAt === 'function') {
      return Math.max(800, api.wallMaxAt(wl));
    }
    const LATE_M = Math.exp(2.5 * Math.log(1.11));
    const lateW = Math.pow(LATE_M / 1.3, Math.max(0, wl - 3));
    const rW = api && typeof api.rMult === 'function' ? api.rMult('walls', 'hp') : 1;
    return Math.max(800, Math.round(60 * wl * Math.pow(1.3, wl - 1) * lateW * Math.pow(0.95, Math.max(0, wl - 12)) * rW));
  }

  function _darmorNorm(api, lvOverride) {
    const L = api && api.L;
    const da = lvOverride != null ? (lvOverride | 0) : (L ? (L('darmor') | 0) : 0);
    if (da <= 0) return 0;
    const ord = api && api.mapCur ? (api.mapCur().ord || 1) : 1;
    const cap0 = api && api.CAPS && api.CAPS.darmor ? api.CAPS.darmor[0] : 36;
    const step = api && api.CAPS && api.CAPS.darmor ? api.CAPS.darmor[1] : 3;
    const capNow = Math.max(cap0, cap0 + step * (ord - 1));
    return da * cap0 / capNow;
  }

  /**
   * Authoritative progress-scaled HP for outer yards, interior bays, emplacements & squad soldiers.
   * Kinds: 'depot', 'rfac'|'motorpool', 'hangar'|'airbase', 'medbay', 'engbay',
   *        'turret', 'sniper', 'aagun', 'arty', 'sam', 'mlaunch', 'tesla', 'soldier'.
   */
  function structHp(kind, opts) {
    const api = V2.api;
    const wRef = opts && opts.wallHp > 0 ? opts.wallHp : _wallRefHp(api);
    const daN = opts && opts.darmorNorm != null ? opts.darmorNorm : _darmorNorm(api);
    const depot = Math.round(Math.max(450, wRef * STRUCT_CFG.raidHp) * (1 + STRUCT_CFG.raidHard * daN));
    const bayHard = 1 + STRUCT_CFG.bayHardStep * daN;
    const eqHard = 1 + STRUCT_CFG.equipHardStep * daN;

    switch (kind) {
      case 'depot':
        return depot;
      case 'rfac':
      case 'motorpool':
        return Math.round(depot * STRUCT_CFG.mpMul);
      case 'hangar':
      case 'airbase':
        return Math.round(depot * STRUCT_CFG.hgMul);
      case 'medbay':
        return Math.round(Math.max(450, wRef * STRUCT_CFG.medBayWallFrac) * bayHard);
      case 'engbay':
        return Math.round(Math.max(500, wRef * STRUCT_CFG.engBayWallFrac) * bayHard);
      case 'turret':
      case 'sniper':
      case 'aagun':
        return Math.round(Math.max(240, wRef * STRUCT_CFG.lightEquipFrac) * eqHard);
      case 'arty':
      case 'sam':
      case 'mlaunch':
      case 'tesla':
        return Math.round(Math.max(300, wRef * STRUCT_CFG.heavyEquipFrac) * eqHard);
      case 'soldier': {
        const G = api && api.G;
        const pHp = opts && opts.maxHp > 0 ? opts.maxHp : (G && G.maxHp > 0 ? G.maxHp : 100);
        return Math.round(Math.max(60, Math.max(pHp * 0.55, wRef * STRUCT_CFG.soldierWallFrac)));
      }
      default:
        return Math.round(Math.max(300, wRef * STRUCT_CFG.lightEquipFrac) * eqHard);
    }
  }

  function pl(n, one, many) {
    return n === 1 ? one : (many || one + 's');
  }

  // ==================== OVERRIDES ====================

  V2.override('wallHalfAt', function (_base, l) {
    return wallHalfAtV2(l);
  });

  V2.override('squadVisCount', function (_base, l) {
    return squadVisCountV2(l);
  });

  V2.override('squadMult', function (_base, l) {
    return squadMultV2(l);
  });

  V2.override('costOf', function (_base, u, l) {
    if (!u || u.late) return undefined;
    const k0 = NON_LATE_KNEE[u.id];
    if (k0 == null || l <= k0) return undefined; // 100% vanilla in Desert Outpost!
    const api = V2.api;
    const m = api && api.mapCur ? api.mapCur() : null;
    const rewMul = m && m.rewMul ? m.rewMul : 1;
    const baseAtKnee = u.cost * Math.pow(u.g, k0);
    return Math.round(rewMul * baseAtKnee * Math.pow(LATE_G, l - k0));
  });

  V2.override('depotHpAt', function (_base, l) {
    const api = V2.api;
    return structHp('depot', { darmorNorm: _darmorNorm(api, l) });
  });

  V2.override('siteHpAt', function (_base, id, l) {
    const api = V2.api;
    const kind = id === 'hangar' ? 'hangar' : 'rfac';
    return structHp(kind, { darmorNorm: _darmorNorm(api, l != null ? l : undefined) });
  });

  // ==================== ONE-TIME BOOT PATCHES ====================

  let _patched = false;
  const _origVals = Object.create(null);

  function applyStaticPatches(api) {
    if (_patched || !api) return;
    _patched = true;

    // 1. Smooth MAP_DIFT & MAPS theater transition spikes (City, Arctic, Jungle, Island)
    if (api.MAP_DIFT && api.MAPS) {
      for (const idxStr in MAP_DIFT_PATCH) {
        const idx = +idxStr;
        const row = MAP_DIFT_PATCH[idx];
        if (api.MAP_DIFT[idx]) {
          for (let j = 0; j < 5; j++) api.MAP_DIFT[idx][j] = row[j];
        }
        const m = api.MAPS[idx];
        if (m) {
          m.hpMul = row[0];
          m.dmgMul = row[1];
          m.rewMul = row[2];
          m.hp0 = row[3];
          m.dmg0 = row[4];
        }
      }
    }

    // 2. Align heavy hardware CAPS per-theater growth (+3/theater, T1 Desert caps untouched)
    if (api.CAPS) {
      for (let i = 0; i < CAPS_STEP3.length; i++) {
        const id = CAPS_STEP3[i];
        if (api.CAPS[id] && api.CAPS[id].length >= 2) {
          api.CAPS[id][1] = 3;
        }
      }
    }

    // Re-sync MAPM and u.max caps cleanly
    if (typeof api.mapSync === 'function') api.mapSync();
    else if (typeof api.capSync === 'function') api.capSync();

    // 3. Calibrate RLINES tier multipliers + smooth gate-25 lab-time cliff
    if (api.RLINES) {
      for (const id in RLINES_MUL_V2) {
        const line = api.RLINES[id];
        const muls = RLINES_MUL_V2[id];
        if (!line || !line.t) continue;
        for (let i = 0; i < line.t.length && i < muls.length; i++) {
          line.t[i].mul = muls[i];
          line.t[i].mult = muls[i];
        }
      }
      if (Array.isArray(api.RLINES.lines)) {
        for (let i = 0; i < api.RLINES.lines.length; i++) {
          const line = api.RLINES.lines[i];
          if (!line || !line.t) continue;
          for (let k = 1; k < line.t.length; k++) {
            const t = line.t[k];
            if (t.gate >= 12 && t.gate <= 30 && t.ms > 0) {
              const nextMs = smoothLabMinutes(t.gate, t.cm != null ? t.cm : t.ms);
              if (t.cm != null) {
                const delta = nextMs - t.cm;
                t.cm = nextMs;
                t.ms = Math.max(60e3, t.ms + delta);
              } else {
                t.ms = nextMs;
              }
            }
          }
        }
      }
    }

    // 4. Smoother T1/early Ultimate Valor pacing + Bounty Hunter description sync
    if (Array.isArray(api.CMD)) {
      for (let i = 0; i < api.CMD.length; i++) {
        const q = api.CMD[i];
        if (!q) continue;
        if (q.id === 'slot2') {
          q.cost = [15];
        } else if (q.id === 'legend') {
          q.cost = [100];
        } else if (q.id === 'hunter') {
          q.d = function (l) {
            return 'Your aimed kills pay +' + (25 * l) + '% cash; high-value kills pay bonus Valor (up to +' + (4 * l) + ' more per battle).';
          };
        }
      }
    }

    // 4b. Rebalance RAID constants so outer yards (Depot, Motor Pool, Airbase Hangar) are genuinely
    //     destructible when undefended (instead of 1.5x-2.95x tougher than the fort walls!)
    if (api.RAID) {
      api.RAID.hp = STRUCT_CFG.raidHp;
      api.RAID.hard = STRUCT_CFG.raidHard;
      api.RAID.arty = STRUCT_CFG.raidArty;
      if (api.RAID.raid && typeof api.RAID.raid === 'object') {
        for (const rk in api.RAID.raid) {
          api.RAID.raid[rk] = Math.min(0.65, Math.round(api.RAID.raid[rk] * STRUCT_CFG.raidMult * 1000) / 1000);
        }
      }
    }

    // 5. Wrap Armory `.val` (and turret/darmor `.desc`) so UI always displays exact expanded counts & crews
    if (api.UB) {
      wrapCountVal(api.UB.truck, truckCount, 'truck', 'trucks');
      wrapCountVal(api.UB.apc, apcCount, 'APC', 'APCs');
      wrapCountVal(api.UB.tank, tankCount, 'tank', 'tanks');
      wrapCountVal(api.UB.heli, heliCount, 'heli', 'helis');
      wrapCountVal(api.UB.fighter, fighterCount, 'jet', 'jets');

      if (api.UB.darmor) {
        api.UB.darmor.desc = 'Blast berms and armored tanks: strengthens the fuel depot, repair yards, Med Bay and Engineering Bay (up to 3.7x at cap). Raiders, car bombs and mortars target them, and a destroyed structure stays lost for the run.';
      }

      if (api.UB.turret && typeof api.UB.turret.val === 'function') {
        const origT = api.UB.turret.val;
        _origVals.turret = origT;
        api.UB.turret.desc = 'Machine-gun nests on the fort corners (up to 4, expanding to 6–8 bastions on large forts), then heavier guns. They can hit aircraft.';
        api.UB.turret.val = function (l) {
          if (!l) return 'none';
          const n = turretCount(l);
          return origT(l).replace(/^\d+\s+nests?/, n + ' ' + pl(n, 'nest'));
        };
      }

      if (api.UB.medic && typeof api.UB.medic.val === 'function') {
        const origM = api.UB.medic.val;
        _origVals.medic = origM;
        api.UB.medic.val = function (l) {
          if (!l) return origM(l);
          const pctStr = (medicPctPerSec(l) * 100).toFixed(2).replace(/0$/, '');
          const crew = V2.baseOps ? ' · ' + medicCrewCount(l) + ' ' + pl(medicCrewCount(l), 'medic') : '';
          return origM(l) + ' + ' + pctStr + '%/s' + crew;
        };
      }

      if (api.UB.repair && typeof api.UB.repair.val === 'function') {
        const origR = api.UB.repair.val;
        _origVals.repair = origR;
        api.UB.repair.val = function (l) {
          if (!l) return origR(l);
          const crew = V2.baseOps ? ' · ' + engineerCrewCount(l) + ' ' + pl(engineerCrewCount(l), 'engineer') : '';
          return origR(l) + crew;
        };
      }

      if (api.UB.squad && typeof api.UB.squad.val === 'function') {
        _origVals.squad = api.UB.squad.val;
        api.UB.squad.val = function (l) {
          const n = squadVisCountV2(l);
          const mult = squadMultV2(l);
          const extra = l > 16 ? ' · ' + Math.round(mult * 100) + '% dmg each' : '';
          return n + ' extra ' + pl(n, 'soldier') + extra;
        };
      }
    }
  }

  function wrapCountVal(u, countFn, singular, plural) {
    if (!u || typeof u.val !== 'function') return;
    const orig = u.val;
    _origVals[u.id] = orig;
    const rx = new RegExp('^\\d+\\s+(?:' + plural + '|' + singular + ')');
    u.val = function (l) {
      if (!l) return 'none';
      const n = countFn(l);
      return orig(l).replace(rx, n + ' ' + (n === 1 ? singular : plural));
    };
  }

  // ==================== EXPANDED FLEET & GARRISON HOOKS ====================

  // Extra MG Nest wall positions: offset from corners (±1,±1), south gate (0,1), and flame bunkers (0,-1 / ±1,0)
  const EXTRA_TURRET_SLOTS = [
    [1, -0.46],
    [-1, -0.46],
    [1, 0.46],
    [-1, 0.46]
  ];

  // Expand units built inside buildUnits() (runs BEFORE initLogi() and fcInit()!)
  V2.on('buildUnits', function (u, ph) {
    const api = V2.api;
    if (!api || !Array.isArray(u)) return;
    const L = api.L;
    const TAU = api.TAU || (Math.PI * 2);

    // 1. Extra MG Nests (up to 6 on Walls>=12 / Turret>=8, up to 8 on Walls>=22 / Turret>=16)
    const wantTur = turretCount(L('turret'), L('walls'));
    const curTur = u.filter(function (x) { return x.k === 'turret'; }).length;
    if (wantTur > curTur) {
      const add = Math.min(EXTRA_TURRET_SLOTS.length, wantTur - curTur);
      for (let i = 0; i < add; i++) {
        const slot = EXTRA_TURRET_SLOTS[i];
        u.push({
          k: 'turret',
          x: slot[0] * ph,
          y: slot[1] * ph,
          cd: Math.random(),
          ang: Math.atan2(slot[1], slot[0])
        });
      }
    }

    // 2. Extra Gun Trucks (up to 5), re-spaced evenly on lane 0
    expandMobileGroup(u, 'truck', truckCount(L('truck')), function (i, n) {
      return { k: 'truck', orb: (i / n) * TAU + 1, x: 0, y: 0, cd: Math.random(), ang: 0, gun: 0, tr: 0 };
    }, 1);

    // 3. Extra APCs (up to 4), re-spaced evenly on lane 2
    expandMobileGroup(u, 'apc', apcCount(L('apc')), function (i, n) {
      return { k: 'apc', orb: (i / n) * TAU + 2, x: 0, y: 0, cd: 1, ang: 0, tur: 0, burst: 0, tr: 0 };
    }, 2);

    // 4. Extra Tanks (up to 5), re-spaced evenly on lane 1
    expandMobileGroup(u, 'tank', tankCount(L('tank')), function (i, n) {
      return { k: 'tank', orb: (i / n) * TAU, x: 0, y: 0, cd: 1 + Math.random(), ang: 0, tur: 0, tr: 0 };
    }, 0);

    // 5. Extra Attack Helicopters (up to 4), re-spaced evenly on orbit
    expandMobileGroup(u, 'heli', heliCount(L('heli')), function (i, n) {
      return { k: 'heli', orb: (i / n) * TAU, x: 0, y: 0, cd: 0, rk: 2 + i, ang: 0, gun: 0, rot: 0 };
    }, 0);
  }, -10);

  function expandMobileGroup(u, kind, wantN, makeFn, orbOffset) {
    const existing = [];
    for (let i = 0; i < u.length; i++) {
      if (u[i].k === kind) existing.push(u[i]);
    }
    if (wantN <= existing.length) return;
    const TAU = Math.PI * 2;
    for (let i = existing.length; i < wantN; i++) {
      const unit = makeFn(i, wantN);
      u.push(unit);
      existing.push(unit);
    }
    // Evenly distribute starting orbit positions so vehicles never overlap
    for (let i = 0; i < existing.length; i++) {
      existing[i].orb = (i / existing.length) * TAU + orbOffset;
    }
  }

  // Distinct helipads (for 3-4 helis) + expanded Fighter Jet fleet (up to 6 jets) on startRun
  V2.on('startRun', function (G) {
    _pendingAarBonus = null;
    const api = V2.api;
    if (!api || !G) return;
    const L = api.L;
    const ph = api.wallHalfAt(L('walls'));

    // 1. Reposition Helicopter pads cleanly when 3+ helis are active so pads never stack
    const helis = G.units ? G.units.filter(function (u) { return u.k === 'heli'; }) : [];
    if (helis.length > 2 && Array.isArray(G.pads)) {
      const H = api.laneHalf(L('apc') ? 2 : L('tank') ? 1 : 0);
      const interiorSlots = [
        [0.28, 0.34],
        [-0.28, 0.34],
        [-0.30, -0.34],
        [0.30, -0.34]
      ];
      G.pads.length = 0;
      for (let i = 0; i < helis.length; i++) {
        const pad = ph >= 120 && i < interiorSlots.length
          ? { x: ph * interiorSlots[i][0], y: ph * interiorSlots[i][1] }
          : { x: -(H + 40), y: -86 + i * 56 };
        G.pads.push(pad);
        const h = helis[i];
        h.pad = pad;
        h.x = pad.x;
        h.y = pad.y;
      }
    }

    // 2. Expand Fighter Jets up to 6 on the runway apron (matching fcInit fields cleanly)
    const fl = L('fighter');
    if (fl && L('airstrip') && L('walls') && Array.isArray(G.fleet) && G.fleet.length > 0) {
      const wantN = fighterCount(fl);
      if (wantN > G.fleet.length) {
        const rwyW = Math.max(ph * 2.8, 200);
        const ry = api.runwayY();
        const am = ry + 56 + 4 + 29; // RWY_H=56, gap=4, APRON_H/2=29 (matches rwyGeo().am)
        const sp = Math.min(50, (rwyW - 30) / wantN);
        const tpl = G.fleet[0];

        for (let i = G.fleet.length; i < wantN; i++) {
          const sx = (i - (wantN - 1) / 2) * sp;
          const jet = {
            i: i,
            spot: { x: sx, y: am },
            x: sx,
            y: am,
            ang: -Math.PI / 2,
            spd: 0,
            alt: 0,
            fuel: 1,
            fs: 'parked',
            cd: 2 + i * 1.5,
            path: null,
            thr: 0
          };
          if (tpl.ck != null) {
            jet.ck = tpl.ck;
            jet.max = tpl.max;
            jet.hp = tpl.max;
            jet.arm = tpl.arm;
            jet.hitT = -9;
            jet.dead = false;
          }
          G.fleet.push(jet);
        }

        // Re-space all parked jets evenly across the apron
        for (let i = 0; i < G.fleet.length; i++) {
          const sx = (i - (wantN - 1) / 2) * sp;
          G.fleet[i].i = i;
          G.fleet[i].spot.x = sx;
          G.fleet[i].spot.y = am;
          G.fleet[i].x = sx;
          G.fleet[i].y = am;
        }
      }
    }

    // 3. Enforce rebalanced outer structure HP (Fuel Depot, Motor Pool, Maintenance Hangar)
    //    so Airbase/Hangar & Repair Yards never exceed fort walls and stay destructible when undefended.
    if (G.depot && !G.depot.dead) {
      const mx = structHp('depot');
      G.depot.max = mx;
      G.depot.hp = mx;
    }
    if (G.mp && !G.mp.dead) {
      const mx = structHp('rfac');
      G.mp.max = mx;
      G.mp.hp = mx;
    }
    if (G.hg && !G.hg.dead) {
      const mx = structHp('hangar');
      G.hg.max = mx;
      G.hg.hp = mx;
    }
  }, -5);

  // ==================== RUNTIME SIMULATION FIXES ====================

  // 1. Floor VEH_THIN at 0.25 past wave 54 so late-wave MBTs/APCs stay armored (not squishier than grunts)
  V2.on('preUpdate', function () {
    const api = V2.api;
    const G = api && api.G;
    if (!G || !G.enemies || G.wave < 55) return;
    const rawThin = Math.pow(VEH_THIN_BASE, G.wave - VEH_THIN_W0);
    if (rawThin >= VEH_THIN_FLOOR) return;
    const boost = VEH_THIN_FLOOR / rawThin;
    const enemies = G.enemies;
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e || e.dead || !e.veh || e.tb || e._v2VehFloor) continue;
      e._v2VehFloor = 1;
      e.max *= boost;
      e.hp *= boost;
    }
  });

  // 2. Field Medic % maxHp regen + One-time Theater Boss Trophy RP check
  V2.on('update', function (dt) {
    const api = V2.api;
    const G = api && api.G;
    const S = api && api.S;
    if (!G || G.over) return;

    // Field Medic percentage regen (complements vanilla flat 0.4*l HP/s)
    if (G.hp > 0 && G.hp < G.maxHp && G.maxHp > 0) {
      const ml = api.L('medic');
      if (ml > 0) {
        const pctRate = medicPctPerSec(ml);
        G.hp = Math.min(G.maxHp, G.hp + G.maxHp * pctRate * dt);
      }
    }

    // One-time Theater Boss Trophy RP (non-farmable, respects Owner Rule: RP stays earned/meaningful)
    if (G.tbD && !G.tbD._v2RpDone && !G.dc && S) {
      G.tbD._v2RpDone = 1;
      const w = G.wave;
      const form = w === 100 ? 2 : w === 50 ? 1 : w === 75 ? 0 : -1;
      if (form >= 0) {
        const key = G.tbD.id + '_' + w;
        const bag = S.v2TbRp || (S.v2TbRp = {});
        if (!bag[key]) {
          bag[key] = 1;
          const m = api.mapCur ? api.mapCur() : null;
          const ord = m && m.ord ? m.ord : 1;
          const base = form === 2 ? 30 : form === 1 ? 15 : 20;
          const bonus = base + (ord - 1) * (form === 2 ? 10 : 5);
          if (typeof api.rpGain === 'function') api.rpGain(bonus);
          if (typeof api.feed === 'function') {
            api.feed('THEATER BOSS TROPHY · +' + bonus + ' RP', '110,195,255', 'research', 'BOSS +' + bonus + ' RP');
          }
        }
      }
    }
  });

  // 3. Modest Theater Depth RP Bonus in Theaters 2-8 on every 5th wave (w >= 10)
  //    Desert (T1) gets +0 (exact parity); T8 Capital gains ~+160 RP over a full 100-wave clear
  //    (still requires ~38 full runs for Capital's 25,250 RP tree — hard & meaningful!).
  V2.on('waveClear', function (w) {
    const api = V2.api;
    const G = api && api.G;
    if (!G || G.dc || w < 10 || w % 5 !== 0) return;
    const m = api.mapCur ? api.mapCur() : null;
    const ord = m && m.ord ? m.ord : 1;
    if (ord <= 1) return;
    const bonus = Math.max(1, Math.round((ord - 1) * (w >= 50 ? 1.5 : 1)));
    if (typeof api.rpGain === 'function') api.rpGain(bonus);
  });

  // 4. Valor pacing + Bounty Hunter fix + AAR display sync on endRun & renderAAR:
  //    - Desert (T1, ord===1): +2 bonus Valor per new 10-wave milestone (100 milestone + 10 welcome = 110).
  //    - Bounty Hunter pays real bonus Valor for HVTs killed (up to +3*hl beyond base trickle).
  //    - Late theaters (City+ holding 20+ waves) grant +1/+2 Veteran Valor headroom.
  //    - Syncs lastAAR.vl (n, mv, tr) & gold AAR DOM row strictly once per run so displayed +N VALOR
  //      always matches the exact Valor credited to S.cmd.v.
  let _pendingAarBonus = null;

  function fmtValorInt(n) {
    if (!isFinite(n)) return '0';
    return Math.round(n).toLocaleString('en-US');
  }

  V2.on('endRun', function (G) {
    const api = V2.api;
    const S = api && api.S;
    if (!G || !G.cm || G.dc || !S || !S.cmd || G._v2ValPaid) return;
    G._v2ValPaid = 1;
    const m = G.cm;
    const hl = (m.lv && m.lv.hunter) | 0;
    const el = m.el | 0;
    const held = Math.max(0, (G.wave | 0) - (G.startWave || 1));
    const curMap = api.mapCur ? api.mapCur() : null;
    const ord = curMap && curMap.ord ? curMap.ord : 1;

    // Desert T1 milestone bonus: +2 Valor per new 10-wave milestone reached
    const ms = Math.max(
      0,
      Math.floor(Math.min(G.wave | 0, 100) / 10) - Math.floor(Math.min((G.startBest || 0) | 0, 100) / 10)
    );
    const extraMs = ord === 1 && ms > 0 ? ms * 2 : 0;

    let extraTr = 0;
    if (hl > 0 && el > 0) {
      extraTr += Math.min(3 * hl, el);
    }
    if (ord >= 4 && held >= 20) {
      extraTr += ord >= 7 ? 2 : 1;
    }

    const extra = extraMs + extraTr;
    if (extra > 0) {
      S.cmd.v = Math.max(0, (S.cmd.v | 0) + extra);
      S.cmd.tot = Math.max(0, (S.cmd.tot | 0) + extra);
      _pendingAarBonus = { extra: extra, extraMs: extraMs, extraTr: extraTr };
      if (typeof api.save === 'function') api.save();
    } else {
      _pendingAarBonus = null;
    }
  }, -10);

  V2.on('renderAAR', function (a) {
    if (!a || !a.vl || !_pendingAarBonus) return;
    if (a.vl._v2Synced) {
      _pendingAarBonus = null;
      return;
    }
    const b = _pendingAarBonus;
    _pendingAarBonus = null;
    a.vl._v2Synced = true;
    a.vl.n = (a.vl.n | 0) + b.extra;
    a.vl.mv = (a.vl.mv | 0) + b.extraMs;
    a.vl.tr = (a.vl.tr | 0) + b.extraTr;

    // Immediately sync the freshly-rendered gold AAR Valor row so first paint matches S.cmd.v
    if (typeof document !== 'undefined') {
      const root = document.getElementById('lastRun');
      const vrow = root && typeof root.querySelector === 'function'
        ? root.querySelector('.rprow.vrow')
        : null;
      if (vrow) {
        const bold = vrow.querySelector('b');
        if (bold) bold.textContent = '+' + fmtValorInt(a.vl.n) + ' VALOR';
      }
    }
  }, -20);

  // ==================== COMMAND TREE RESPEC API ====================

  const RESPEC_CD_MS = 24 * 3600 * 1000;

  function spentValor() {
    const api = V2.api;
    const S = api && api.S;
    const cmdList = api && api.CMD;
    if (!S || !S.cmd || !S.cmd.lv || !Array.isArray(cmdList)) return 0;
    const lvMap = S.cmd.lv;
    let sum = 0;
    for (let i = 0; i < cmdList.length; i++) {
      const q = cmdList[i];
      if (!q || !Array.isArray(q.cost)) continue;
      const lv = Math.max(0, Math.min(q.cost.length, (lvMap[q.id] | 0)));
      for (let k = 0; k < lv; k++) sum += q.cost[k] | 0;
    }
    return sum;
  }

  function respecLeftMs() {
    const api = V2.api;
    const S = api && api.S;
    const at = S && S.cmd && typeof S.cmd.respecAt === 'number' && isFinite(S.cmd.respecAt) ? S.cmd.respecAt : 0;
    if (at <= 0) return 0;
    const now = Date.now();
    const left = at + RESPEC_CD_MS - now;
    if (left <= 0) return 0;
    return Math.min(RESPEC_CD_MS, left);
  }

  function canRespec() {
    const api = V2.api;
    if (api && api.running) return false;
    return spentValor() > 0 && respecLeftMs() <= 0;
  }

  function respecCommand() {
    const api = V2.api;
    const S = api && api.S;
    if (!S) return { ok: false, refunded: 0, reason: 'no-save', leftMs: 0 };
    if (api && api.running) return { ok: false, refunded: 0, reason: 'in-run', leftMs: respecLeftMs() };
    const refund = spentValor();
    if (refund <= 0) return { ok: false, refunded: 0, reason: 'nothing-spent', leftMs: 0 };
    const left = respecLeftMs();
    if (left > 0) return { ok: false, refunded: 0, reason: 'cooldown', leftMs: left };

    if (!S.cmd || typeof S.cmd !== 'object' || Array.isArray(S.cmd)) S.cmd = {};
    S.cmd.v = Math.max(0, (S.cmd.v | 0) + refund);
    S.cmd.lv = {};
    S.cmd.eq = [];
    S.cmd.respecAt = Date.now();
    if (typeof api.save === 'function') api.save();
    return {
      ok: true,
      refunded: refund,
      valor: S.cmd.v,
      respecAt: S.cmd.respecAt,
      leftMs: RESPEC_CD_MS
    };
  }

  // ==================== BOOTSTRAP & PUBLIC API ====================

  V2.on('boot', function (api) {
    applyStaticPatches(api);
  }, -20);

  // If boot already happened or API is already bound, patch immediately
  if (V2.booted || (V2.api && V2.api.MAPS && V2.api.CAPS)) {
    applyStaticPatches(V2.api);
  }

  V2.balance = {
    version: '2.0.0',
    LATE_G: LATE_G,
    VEH_THIN_FLOOR: VEH_THIN_FLOOR,
    wallHalfAt: wallHalfAtV2,
    squadVisCount: squadVisCountV2,
    squadMult: squadMultV2,
    truckCount: truckCount,
    apcCount: apcCount,
    tankCount: tankCount,
    heliCount: heliCount,
    fighterCount: fighterCount,
    turretCount: turretCount,
    medicPctPerSec: medicPctPerSec,
    medicCrewCount: medicCrewCount,
    engineerCrewCount: engineerCrewCount,
    STRUCT_CFG: STRUCT_CFG,
    structHp: structHp,
    RESPEC_CD_MS: RESPEC_CD_MS,
    spentValor: spentValor,
    canRespec: canRespec,
    respecLeftMs: respecLeftMs,
    respecCommand: respecCommand,
    fleetCounts: function (Lfn) {
      const L = Lfn || (V2.api && V2.api.L) || function () { return 0; };
      return {
        squad: squadVisCountV2(L('squad')),
        truck: truckCount(L('truck')),
        apc: apcCount(L('apc')),
        tank: tankCount(L('tank')),
        heli: heliCount(L('heli')),
        fighter: fighterCount(L('fighter')),
        turret: turretCount(L('turret'), L('walls'))
      };
    },
    auditSummary: function () {
      return {
        patched: _patched,
        maxWallHalfAt71: wallHalfAtV2(71),
        maxCaps: {
          squad: 16,
          truck: 5,
          apc: 4,
          tank: 5,
          heli: 4,
          fighter: 6,
          turret: 8
        },
        nonLateKnees: Object.assign({}, NON_LATE_KNEE),
        mapDiftPatches: Object.keys(MAP_DIFT_PATCH).map(Number),
        vehThinFloor: VEH_THIN_FLOOR,
        medicPctCap: MEDIC_PCT_CAP
      };
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
