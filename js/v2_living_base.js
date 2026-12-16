/* The Fort v2.0 — Movable Commander Gameplay & Living Fort Garrison
 * Exclusive owner: living-base
 *
 * Responsibilities:
 * 1. Movable Commander (G.sold[0]):
 *    - Pre-walls (L('walls') < 1): free battlefield roam within vision() * 0.78, kiting,
 *      flanking, and running over supply crates to auto-collect them.
 *    - With walls (L('walls') >= 1): free roam inside fort courtyard/ramparts bounded safely
 *      inside fortHalf() - wallThick()/2 - 6 while avoiding solid emplacement cores. Smoothly
 *      sprints back inside if walls are built/upgraded while outside (never trapped).
 *    - Optional tactical aura (~64 world units): grants nearby squad soldiers and crewed
 *      emplacements +15% fire/reload readiness with subtle ground visual feedback.
 * 2. Living Fort Garrison (Authoritative Station-Assignment System):
 *    - Builds live station table from active fort structures: Artillery crew (fetch shell ->
 *      load breech -> step back on recoil), SAM / Missile Launcher crew (reload canisters &
 *      track telemetry), MG Nest & Sniper support, Radar operator, and dynamic Wall Patrols
 *      (patrol sectors, sprint to reinforce flanks under heavy attack/breach, duck during
 *      nearby mortar/MLRS impact rings, celebrate briefly on wave clears).
 *    - Lightweight ambient base crew (technicians/loaders/runners on bigger forts walls >= 6)
 *      kept separate from G.sold so combat balance is untouched.
 * 3. Uniform soldier pose contract exposed on every soldier (G.sold + ambientCrew):
 *    moving, vx, vy, speed, station, duty, facing, moveAng, maskState, stridePhase, duck,
 *    celebrate, inspired, carrying — consumed seamlessly by js/v2_anim.js & js/v2_chaosgl2.js.
 */
(function (global) {
  'use strict';

  const V2 = global.FORT_V2;
  if (!V2) return;

  // ==================== CONSTANTS ====================
  const TAU = Math.PI * 2;
  const AURA_R = 64;             // Commander tactical inspiration radius (55-70 world units)
  const AURA_BONUS = 0.15;       // +15% fire/reload readiness
  const CRATE_PICKUP_R = 24;     // Commander auto-collect crate radius
  const MORTAR_DUCK_R = 36;      // Distance from incoming mortar/MLRS impact ring to duck
  const ARTY_R_BY_TIER = [0, 8, 14, 17];
  const SECTOR_ANGLES = [-Math.PI / 2, 0, Math.PI / 2, Math.PI]; // N, E, S, W

  // ==================== MODULE STATE ====================
  let _api = null;
  let _booted = false;
  let _obstacles = [];           // [{ x, y, r, k }]
  let _stations = [];            // authoritative station records
  let _ambientCrew = [];         // visual-only technicians/loaders/runners
  let _layoutSig = '';
  let _threatTimer = 0;
  let _sectorThreat = [0, 0, 0, 0];
  let _hotSector = -1;
  let _lastWaveCleared = 0;
  let _wasWalls = false;
  let _inspiredCount = 0;
  let _commanderReturning = false;

  // ==================== MATH HELPERS ====================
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

  function artyTierOf() {
    if (!_api || !_api.tierOf) return 1;
    const t = _api.tierOf('arty');
    return t <= 0 ? 1 : t === 1 ? 2 : 3;
  }

  function fortInnerHalf() {
    if (!_api) return 12;
    const ph = _api.fortHalf();
    const wt = _api.wallThick();
    return Math.max(10, ph - wt * 0.5 - 6);
  }

  function ensurePoseFields(s, defaultStation) {
    if (s.moving === undefined) s.moving = false;
    if (s.vx === undefined) s.vx = 0;
    if (s.vy === undefined) s.vy = 0;
    if (s.speed === undefined) s.speed = 0;
    if (s.station === undefined) s.station = defaultStation || 'wall_patrol';
    if (s.duty === undefined) s.duty = s.main ? 'command' : 'patrol';
    if (s.facing === undefined) s.facing = s.ang || -Math.PI / 2;
    if (s.moveAng === undefined) s.moveAng = s.facing;
    if (s.maskState === undefined) s.maskState = 'none';
    if (s.stridePhase === undefined) s.stridePhase = (Math.abs(s.x * 0.37 + s.y * 0.21) % TAU);
    if (s.duck === undefined) s.duck = 0;
    if (s.celebrate === undefined) s.celebrate = 0;
    if (s.inspired === undefined) s.inspired = false;
    if (s.carrying === undefined) s.carrying = null;
    if (!s._lb) {
      s._lb = {
        stationId: null,
        homeSector: 0,
        curSector: 0,
        tx: s.x || 0,
        ty: s.y || 0,
        patrolPhase: Math.random() * TAU,
        pauseT: 0.4 + Math.random() * 1.4,
        duckT: 0,
        celebrateT: 0,
        artyPhase: 'fetch',
        artyHoldT: 0,
        workPhase: Math.random() * TAU,
        seed: Math.random() * 100
      };
    }
    return s._lb;
  }

  // ==================== OBSTACLES & STATION TABLE ====================
  function computeLayoutSignature(G) {
    const wl = _api.L('walls');
    const al = _api.L('arty');
    const sn = _api.L('sniper');
    const ts = _api.L('tesla');
    const ml = _api.L('mlaunch');
    const sl = _api.L('silo');
    const aa = _api.L('aagun');
    const sm = _api.L('sam');
    const rd = _api.L('radar');
    const nSold = G.sold ? G.sold.length : 0;
    const nUnits = G.units ? G.units.length : 0;
    const nAir = G.air ? G.air.length : 0;
    const nAA = G.aa ? G.aa.length : 0;
    return `${wl}|${al}|${sn}|${ts}|${ml}|${sl}|${aa}|${sm}|${rd}|${nSold}|${nUnits}|${nAir}|${nAA}`;
  }

  function rebuildObstaclesAndStations(G) {
    _obstacles = [];
    _stations = [];
    const wl = _api.L('walls');
    const ph = _api.fortHalf();
    const bs = _api.bS ? _api.bS() : 1;

    // 1. Collect solid emplacement cores inside the fort
    if (G.gun) {
      const ar = (ARTY_R_BY_TIER[artyTierOf()] || 10) + 2.5;
      _obstacles.push({ x: G.gun.x, y: G.gun.y, r: ar, k: 'arty' });
      _stations.push({
        id: 'arty',
        kind: 'arty',
        ref: G.gun,
        x: G.gun.x,
        y: G.gun.y,
        r: ar,
        priority: 10
      });
    }

    if (G.aa) {
      for (let i = 0; i < G.aa.length; i++) {
        const u = G.aa[i];
        const r = u.k === 'sam' ? 11 * bs : u.k === 'radar' ? 10 * bs : 9 * bs;
        _obstacles.push({ x: u.x, y: u.y, r, k: u.k });
        if (u.k === 'sam') {
          _stations.push({ id: 'sam_' + i, kind: 'sam', ref: u, x: u.x, y: u.y, r, priority: 9 });
        } else if (u.k === 'radar') {
          _stations.push({ id: 'radar_' + i, kind: 'radar', ref: u, x: u.x, y: u.y, r, priority: 7 });
        }
      }
    }

    if (G.air) {
      for (let i = 0; i < G.air.length; i++) {
        const u = G.air[i];
        if (u.k === 'mlaunch') {
          const r = 11.5 * bs;
          _obstacles.push({ x: u.x, y: u.y, r, k: 'mlaunch' });
          _stations.push({ id: 'mlaunch_' + i, kind: 'mlaunch', ref: u, x: u.x, y: u.y, r, priority: 8 });
        } else if (u.k === 'silo') {
          const r = 13.5 * bs;
          _obstacles.push({ x: u.x, y: u.y, r, k: 'silo' });
        }
      }
    }

    if (G.units) {
      for (let i = 0; i < G.units.length; i++) {
        const u = G.units[i];
        if (u.k === 'sniper') {
          const r = 11.5 * bs;
          _obstacles.push({ x: u.x, y: u.y, r, k: 'sniper' });
          _stations.push({ id: 'sniper_' + i, kind: 'sniper', ref: u, x: u.x, y: u.y, r, priority: 6 });
        } else if (u.k === 'tesla') {
          const r = 10.5 * bs;
          _obstacles.push({ x: u.x, y: u.y, r, k: 'tesla' });
        } else if (u.k === 'turret') {
          const r = 8.5 * bs;
          _obstacles.push({ x: u.x, y: u.y, r, k: 'turret' });
          if (i < 2) {
            _stations.push({ id: 'turret_' + i, kind: 'turret', ref: u, x: u.x, y: u.y, r, priority: 5 });
          }
        }
      }
    }

    // Optional interior bay footprints (Med Bay / Engineering Bay from v2_base_ops.js)
    if (V2.baseOps && typeof V2.baseOps.getObstacles === 'function') {
      const extraObs = V2.baseOps.getObstacles();
      if (extraObs && extraObs.length) {
        for (let i = 0; i < extraObs.length; i++) {
          const o = extraObs[i];
          if (o && isFinite(o.x) && isFinite(o.y) && o.r > 0) {
            _obstacles.push({ x: o.x, y: o.y, r: o.r, k: o.k || 'bay' });
          }
        }
      }
    }

    // 2. Always include 4 wall patrol sectors (N, E, S, W)
    const inner = wl >= 6 ? (ph - _api.wallThick() * 0.22) : wl >= 2 ? fortInnerHalf() : (ph + 8);
    const span = Math.max(8, inner * 0.62);
    for (let sec = 0; sec < 4; sec++) {
      const ang = SECTOR_ANGLES[sec];
      const nx = Math.cos(ang), ny = Math.sin(ang);
      _stations.push({
        id: 'wall_' + sec,
        kind: 'wall_patrol',
        sector: sec,
        ang,
        nx,
        ny,
        tx: -ny,
        ty: nx,
        inset: inner,
        span,
        x: nx * inner,
        y: ny * inner,
        priority: 4
      });
    }

    assignSquadToStations(G);
    rebuildAmbientCrew(G, wl, ph);
  }

  function assignSquadToStations(G) {
    if (!G.sold || G.sold.length <= 1) return;
    const sq = G.sold.slice(1);
    const n = sq.length;

    // Reserve at least half of the squad (min 1) for dynamic wall patrols
    const wallSlots = Math.max(1, Math.ceil(n * 0.55));
    const crewSlots = n - wallSlots;

    const crewStations = _stations
      .filter(st => st.kind !== 'wall_patrol')
      .sort((a, b) => b.priority - a.priority);

    const assignedCrewIds = new Set();
    let crewAssigned = 0;

    for (let i = 0; i < n; i++) {
      const s = sq[i];
      const lb = ensurePoseFields(s, 'wall_patrol');
      lb.escortIdx = i;
      lb.escortTotal = n;
      if (crewAssigned < crewSlots && crewAssigned < crewStations.length) {
        const st = crewStations[crewAssigned++];
        s.station = st.kind;
        lb.stationId = st.id;
        assignedCrewIds.add(st.id);
      } else {
        const wallIdx = (i - crewAssigned);
        const sec = [0, 1, 3, 2][((wallIdx % 4) + 4) % 4];
        s.station = 'wall_patrol';
        lb.stationId = 'wall_' + sec;
        lb.homeSector = sec;
        lb.curSector = sec;
        lb.patrolPhase = ((wallIdx * 1.7) % TAU);
      }
    }

    // Track which structure stations already have a squad soldier so ambient crew fills gaps
    G._lbAssignedStations = assignedCrewIds;
  }

  function makeAmbientMember(id, role, stationKind, stationId, x, y, color) {
    const m = {
      id,
      ambient: true,
      role,
      color,
      x,
      y,
      ang: -Math.PI / 2,
      vx: 0,
      vy: 0,
      speed: 0,
      moving: false,
      facing: -Math.PI / 2,
      moveAng: -Math.PI / 2,
      station: stationKind,
      duty: 'patrol',
      maskState: 'none',
      stridePhase: Math.random() * TAU,
      duck: 0,
      celebrate: 0,
      inspired: false,
      carrying: null
    };
    const lb = ensurePoseFields(m, stationKind);
    lb.stationId = stationId;
    return m;
  }

  function rebuildAmbientCrew(G, wl, ph) {
    _ambientCrew = [];
    const assigned = G._lbAssignedStations || new Set();
    const inner = Math.max(12, fortInnerHalf() * 0.72);

    // Dedicated visual loader on Artillery whenever arty exists & no squad member is crewing it
    if (G.gun && !assigned.has('arty')) {
      const a = (G.gun.ang || -Math.PI / 2) + Math.PI;
      _ambientCrew.push(makeAmbientMember(
        'amb_arty', 'loader', 'arty', 'arty',
        G.gun.x + Math.cos(a) * 12, G.gun.y + Math.sin(a) * 12, '#627639'
      ));
    }

    // Bigger forts (walls >= 6): add lightweight visual technicians & base runners
    if (wl < 6) return;

    const maxAmbient = wl >= 14 ? 6 : wl >= 10 ? 5 : 4;
    const structureOrder = _stations.filter(st => st.kind !== 'wall_patrol' && st.id !== 'arty' && !assigned.has(st.id));

    for (let i = 0; i < structureOrder.length && _ambientCrew.length < maxAmbient - 1; i++) {
      const st = structureOrder[i];
      const col = st.kind === 'radar' ? '#4f6c78' : st.kind === 'sam' || st.kind === 'mlaunch' ? '#5e6d44' : '#536634';
      _ambientCrew.push(makeAmbientMember(
        'amb_' + st.id, st.kind + '_tech', st.kind, st.id,
        st.x * 0.75, st.y * 0.75, col
      ));
    }

    // Fill remaining slots with base runners & a rampart engineer so courtyard feels genuinely alive
    let runnerIdx = 0;
    while (_ambientCrew.length < Math.min(maxAmbient, 2 + Math.floor((wl - 4) / 3))) {
      const isEng = runnerIdx === 0 && _api.L('repair') > 0;
      const a = (runnerIdx * 2.1) % TAU;
      const r = inner * 0.55;
      const m = makeAmbientMember(
        'amb_run_' + runnerIdx,
        isEng ? 'engineer' : 'runner',
        'runner',
        'runner_' + runnerIdx,
        Math.cos(a) * r,
        Math.sin(a) * r,
        isEng ? '#7c6c3c' : '#4e6030'
      );
      m._lb.homeSector = runnerIdx % 4;
      m._lb.curSector = runnerIdx % 4;
      _ambientCrew.push(m);
      runnerIdx++;
    }
  }

  function findStation(id) {
    for (let i = 0; i < _stations.length; i++) {
      if (_stations[i].id === id) return _stations[i];
    }
    return null;
  }

  // ==================== COLLISION & BOUNDARY HELPERS ====================
  function pushOutOfObstacles(x, y, pad, skipKind) {
    let rx = x, ry = y;
    for (let i = 0; i < _obstacles.length; i++) {
      const o = _obstacles[i];
      if (skipKind && o.k === skipKind) continue;
      const minD = o.r + pad;
      const dx = rx - o.x;
      const dy = ry - o.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < minD * minD) {
        const d = Math.sqrt(d2);
        if (d > 0.001) {
          rx = o.x + (dx / d) * minD;
          ry = o.y + (dy / d) * minD;
        } else {
          rx = o.x + minD;
        }
      }
    }
    return [rx, ry];
  }

  function moveActorToward(s, tx, ty, maxSpeed, dt, avoidObs, skipObsKind) {
    const dx = tx - s.x;
    const dy = ty - s.y;
    const dist = Math.hypot(dx, dy);

    // Gas-mask donning slows locomotion sharply so the 2s mask animation reads cleanly
    const isMasking = s.maskState === 'donning' || s.maskState === 'masking';
    const maskMul = isMasking ? 0.15 : 1;
    const effSpeed = maxSpeed * maskMul;

    let wantVx = 0, wantVy = 0;
    if (dist > 1.2) {
      const stepSpd = Math.min(effSpeed, dist / Math.max(dt, 0.016));
      wantVx = (dx / dist) * stepSpd;
      wantVy = (dy / dist) * stepSpd;
    }

    const blend = 1 - Math.exp(-12 * dt);
    s.vx = (s.vx || 0) + (wantVx - (s.vx || 0)) * blend;
    s.vy = (s.vy || 0) + (wantVy - (s.vy || 0)) * blend;

    let nx = s.x + s.vx * dt;
    let ny = s.y + s.vy * dt;

    if (avoidObs) {
      const p = pushOutOfObstacles(nx, ny, 4.5, skipObsKind);
      nx = p[0];
      ny = p[1];
    }

    const wl = _api.L('walls');
    if (wl >= 1) {
      const maxH = wl >= 6 && s.station === 'wall_patrol'
        ? (_api.fortHalf() - _api.wallThick() * 0.12)
        : fortInnerHalf();
      nx = clamp(nx, -maxH, maxH);
      ny = clamp(ny, -maxH, maxH);
    }

    const moved = Math.hypot(nx - s.x, ny - s.y);
    s.x = nx;
    s.y = ny;
    s.speed = dt > 0 ? moved / dt : 0;
    s.moving = s.speed > 4.5;
    if (s.moving) {
      s.moveAng = Math.atan2(s.vy, s.vx);
      s.stridePhase = (s.stridePhase + moved * 0.42) % TAU;
    }
    return dist;
  }

  // ==================== MOVABLE COMMANDER ====================
  function updateCommander(G, dt) {
    if (!G.sold || !G.sold.length) return;
    const cmd = G.sold[0];
    const lb = ensurePoseFields(cmd, 'commander');
    cmd.station = 'commander';
    cmd.inspired = false;

    const wl = _api.L('walls');
    const hasWalls = wl >= 1;
    const inner = hasWalls ? fortInnerHalf() : 0;
    const move = V2.input ? V2.input.getMove() : { x: 0, y: 0, mag: 0, active: false };

    // Detect wall construction / upgrade while Commander is outside the inner perimeter
    const outsideWall = hasWalls && (Math.abs(cmd.x) > inner + 1 || Math.abs(cmd.y) > inner + 1);
    if (outsideWall) {
      _commanderReturning = true;
    } else if (!hasWalls) {
      _commanderReturning = false;
    }
    _wasWalls = hasWalls;

    const ph = _api.fortHalf();
    // Pre-walls speed (62 u/s) outpaces Grunts (24) & Bombers (34) for responsive kiting/crate grabs
    // while keeping fast Runners (54+) & Shooters (range 150) genuinely dangerous.
    const baseSpeed = hasWalls
      ? clamp(84 + ph * 0.24, 88, 156)
      : 62;
    const isMasking = cmd.maskState === 'donning' || cmd.maskState === 'masking';
    const maskMul = isMasking ? 0.25 : 1;

    let wantVx = 0, wantVy = 0;

    if (_commanderReturning && hasWalls) {
      const safeTargetX = clamp(cmd.x, -inner + 3, inner - 3);
      const safeTargetY = clamp(cmd.y, -inner + 3, inner - 3);
      const dx = safeTargetX - cmd.x;
      const dy = safeTargetY - cmd.y;
      const d = Math.hypot(dx, dy);
      if (d <= 2.5) {
        _commanderReturning = false;
      } else {
        const spd = baseSpeed * 1.45 * maskMul;
        wantVx = (dx / d) * spd;
        wantVy = (dy / d) * spd;
        cmd.duty = 'return_fort';
      }
    } else if (move.active && move.mag > 0.01) {
      const spd = baseSpeed * move.mag * maskMul;
      wantVx = move.x * spd;
      wantVy = move.y * spd;
      cmd.duty = hasWalls ? 'command' : 'roam';
    } else {
      cmd.duty = lb.celebrateT > 0 ? 'celebrate' : 'command';
    }

    const rate = (wantVx !== 0 || wantVy !== 0) ? 16 : 18;
    const blend = 1 - Math.exp(-rate * dt);
    cmd.vx += (wantVx - cmd.vx) * blend;
    cmd.vy += (wantVy - cmd.vy) * blend;
    if (Math.hypot(cmd.vx, cmd.vy) < 0.8 && wantVx === 0 && wantVy === 0) {
      cmd.vx = 0;
      cmd.vy = 0;
    }

    let nx = cmd.x + cmd.vx * dt;
    let ny = cmd.y + cmd.vy * dt;

    if (!hasWalls) {
      // Pre-walls: free battlefield roam within playable combat range (vision() * 0.78)
      const maxR = Math.max(70, _api.vision() * 0.78);
      const d = Math.hypot(nx, ny);
      if (d > maxR) {
        nx = (nx / d) * maxR;
        ny = (ny / d) * maxR;
      }
      // Gently stay clear of solid theater buildings when a flow field is present
      if (_api.pfSnap) {
        const probe = { x: nx, y: ny };
        _api.pfSnap(probe, false);
        const pd = Math.hypot(probe.x - nx, probe.y - ny);
        if (pd > 0.5 && pd < 40) {
          const push = Math.min(1, dt * 10);
          nx += (probe.x - nx) * push;
          ny += (probe.y - ny) * push;
        }
      }
    } else if (!_commanderReturning) {
      // Inside fort walls: avoid solid emplacement cores & clamp strictly inside inner wall margin
      const pushed = pushOutOfObstacles(nx, ny, 5.5, null);
      nx = clamp(pushed[0], -inner, inner);
      ny = clamp(pushed[1], -inner, inner);
    }

    const moved = Math.hypot(nx - cmd.x, ny - cmd.y);
    cmd.x = nx;
    cmd.y = ny;
    cmd.speed = dt > 0 ? moved / dt : 0;
    cmd.moving = cmd.speed > 4.5;
    if (cmd.moving) {
      cmd.moveAng = Math.atan2(cmd.vy, cmd.vx);
      cmd.stridePhase = (cmd.stridePhase + moved * 0.42) % TAU;
    }

    // Smooth facing: face movement when roaming without an active shot/target; face target while shooting
    const recentlyFired = (G.time - (cmd.fl || -9)) < 0.35;
    if (cmd.moving && !recentlyFired && !cmd.tgt) {
      cmd.ang = turnToward(cmd.ang || 0, cmd.moveAng, 12 * dt);
    }
    cmd.facing = cmd.ang;

    // Celebration & mortar duck decay
    updateDuckAndCelebrate(G, cmd, lb, dt);

    // Auto-collect nearby supply crates by running over them
    if (G.crates && G.crates.length && _api.grabCrate) {
      for (let i = 0; i < G.crates.length; i++) {
        const c = G.crates[i];
        if (!c || c.life <= 0) continue;
        if (Math.hypot(c.x - cmd.x, c.y - cmd.y) <= CRATE_PICKUP_R) {
          _api.grabCrate(c);
        }
      }
    }

    // Commander Tactical Aura: +15% fire/reload readiness to nearby squad & crewed emplacements
    applyCommanderAura(G, cmd, dt);
  }

  function applyCommanderAura(G, cmd, dt) {
    const r2 = AURA_R * AURA_R;
    const bonusDt = dt * AURA_BONUS;
    const isSuppressed = function (ent) {
      return !!(V2.has('unitSuppressed') && V2.claim('unitSuppressed', ent));
    };
    let count = 0;

    // Nearby squad soldiers
    if (G.sold) {
      for (let i = 1; i < G.sold.length; i++) {
        const s = G.sold[i];
        if (s._down || s._inMedBay) {
          s.inspired = false;
          continue;
        }
        const dx = s.x - cmd.x, dy = s.y - cmd.y;
        const near = (dx * dx + dy * dy) <= r2;
        s.inspired = near;
        if (near) {
          count++;
          if (s.cd > 0.02 && !isSuppressed(s)) s.cd = Math.max(0.01, s.cd - bonusDt);
        }
      }
    }

    // Fixed emplacements in G.units (turret, sniper, tesla)
    if (G.units) {
      for (let i = 0; i < G.units.length; i++) {
        const u = G.units[i];
        if (u.k !== 'turret' && u.k !== 'sniper' && u.k !== 'tesla') {
          u._inspired = false;
          continue;
        }
        const dx = u.x - cmd.x, dy = u.y - cmd.y;
        const near = (dx * dx + dy * dy) <= r2 && !(u.stun > 0);
        u._inspired = near;
        if (near) {
          count++;
          if (u.cd > 0.02 && !isSuppressed(u)) u.cd = Math.max(0.01, u.cd - bonusDt);
        }
      }
    }

    // Air-defense emplacements in G.aa (aagun, sam)
    if (G.aa) {
      for (let i = 0; i < G.aa.length; i++) {
        const u = G.aa[i];
        if (u.k !== 'aagun' && u.k !== 'sam') {
          u._inspired = false;
          continue;
        }
        const dx = u.x - cmd.x, dy = u.y - cmd.y;
        const near = (dx * dx + dy * dy) <= r2;
        u._inspired = near;
        if (near) {
          count++;
          if (u.cd > 0.02 && !isSuppressed(u)) u.cd = Math.max(0.01, u.cd - bonusDt);
        }
      }
    }

    // Missile launcher in G.air
    if (G.air) {
      for (let i = 0; i < G.air.length; i++) {
        const u = G.air[i];
        if (u.k !== 'mlaunch') {
          u._inspired = false;
          continue;
        }
        const dx = u.x - cmd.x, dy = u.y - cmd.y;
        const near = (dx * dx + dy * dy) <= r2;
        u._inspired = near;
        if (near) {
          count++;
          if (u.cd > 0.02 && !isSuppressed(u)) u.cd = Math.max(0.01, u.cd - bonusDt);
        }
      }
    }

    // Artillery gun emplacement
    if (G.gun) {
      const dx = G.gun.x - cmd.x, dy = G.gun.y - cmd.y;
      const near = (dx * dx + dy * dy) <= r2;
      G.gun._inspired = near;
      if (near) {
        count++;
        if (G.artyT > 0.05 && !isSuppressed(G.gun)) G.artyT = Math.max(0.03, G.artyT - bonusDt);
      }
    }

    _inspiredCount = count;
  }

  // ==================== THREAT & WAVE CLEAR SIGNALS ====================
  function updateSectorThreat(G, dt) {
    _threatTimer -= dt;
    if (_threatTimer > 0) return;
    _threatTimer = 0.35;

    _sectorThreat[0] = 0;
    _sectorThreat[1] = 0;
    _sectorThreat[2] = 0;
    _sectorThreat[3] = 0;

    const breached = G.wallMax > 0 && G.wallHp <= 0;
    const wl = _api.L('walls');
    const ph = _api.fortHalf();
    const cmd = (wl < 1 && G.sold && G.sold[0]) ? G.sold[0] : null;
    const ax = cmd ? cmd.x : 0;
    const ay = cmd ? cmd.y : 0;

    if (G.enemies) {
      for (let i = 0; i < G.enemies.length; i++) {
        const e = G.enemies[i];
        if (!e || e.dead) continue;
        if (!_api.visible(e)) continue;
        const ex = e.x - ax;
        const ey = e.y - ay;
        // Cardinal sector: 0=N, 1=E, 2=S, 3=W
        const sec = Math.abs(ex) >= Math.abs(ey)
          ? (ex >= 0 ? 1 : 3)
          : (ey >= 0 ? 2 : 0);
        const d = Math.hypot(ex, ey);
        const closeBoost = d < ph + 90 ? 2.2 : d < ph + 180 ? 1.3 : 0.7;
        const weight = (e.boss || e.tb ? 6 : e.veh ? 3 : 1) * closeBoost * (breached ? 1.5 : 1);
        _sectorThreat[sec] += weight;
      }
    }

    let bestSec = -1;
    let bestVal = 3.5;
    for (let s = 0; s < 4; s++) {
      if (_sectorThreat[s] > bestVal) {
        bestVal = _sectorThreat[s];
        bestSec = s;
      }
    }
    _hotSector = bestSec;
  }

  function checkWaveClearCelebration(G) {
    const wc = (G.st && G.st.wc) || 0;
    if (wc > _lastWaveCleared) {
      _lastWaveCleared = wc;
      if (G.sold) {
        for (let i = 0; i < G.sold.length; i++) {
          const lb = ensurePoseFields(G.sold[i], i === 0 ? 'commander' : 'wall_patrol');
          lb.celebrateT = 1.65;
        }
      }
      for (let i = 0; i < _ambientCrew.length; i++) {
        _ambientCrew[i]._lb.celebrateT = 1.5;
      }
    }
  }

  function updateDuckAndCelebrate(G, s, lb, dt) {
    // Check incoming mortar / MLRS warning rings nearby
    if (G.eshots && G.eshots.length) {
      for (let i = 0; i < G.eshots.length; i++) {
        const sh = G.eshots[i];
        if (!sh || !sh.warn || sh.done) continue;
        if (sh.k !== 'mortar' && sh.k !== 'mlrs') continue;
        if (sh.t < -0.65 || sh.t > sh.dur) continue;
        const dx = s.x - sh.tx;
        const dy = s.y - sh.ty;
        if (dx * dx + dy * dy <= MORTAR_DUCK_R * MORTAR_DUCK_R) {
          lb.duckT = Math.max(lb.duckT, 0.7);
          lb.duckFromX = sh.tx;
          lb.duckFromY = sh.ty;
          break;
        }
      }
    }

    if (lb.duckT > 0) {
      lb.duckT = Math.max(0, lb.duckT - dt);
      s.duck = Math.min(1, lb.duckT * 2.5);
    } else {
      s.duck = 0;
    }

    if (lb.celebrateT > 0) {
      lb.celebrateT = Math.max(0, lb.celebrateT - dt);
      s.celebrate = Math.sin((1.65 - lb.celebrateT) * 14) * 0.5 + 0.5;
    } else {
      s.celebrate = 0;
    }
  }

  // ==================== STATION BEHAVIORS ====================
  function stepStationMember(G, s, dt, isAmbient) {
    const lb = ensurePoseFields(s, s.station);
    // Yield completely if soldier is downed, being carried by a medic, or healing inside Med Bay (v2_base_ops.js)
    if (s._down || s._inMedBay || s._carriedBy) {
      s.moving = false;
      s.vx = 0;
      s.vy = 0;
      s.speed = 0;
      s.duty = s._inMedBay ? 'healing' : 'down';
      return;
    }
    updateDuckAndCelebrate(G, s, lb, dt);
    lb.workPhase += dt;

    // Incoming mortar duck takes brief visual priority (sidestep slightly away from impact)
    if (lb.duckT > 0.05) {
      s.duty = 'duck';
      const ax = s.x - (lb.duckFromX || 0);
      const ay = s.y - (lb.duckFromY || 0);
      const d = Math.hypot(ax, ay) || 1;
      moveActorToward(s, s.x + (ax / d) * 10, s.y + (ay / d) * 10, 52, dt, true, null);
      s.facing = s.ang;
      return;
    }

    const st = findStation(lb.stationId);
    const recentlyFired = !isAmbient && (G.time - (s.fl || -9)) < 0.35;

    // 1. Artillery Crew: fetch shell -> sprint to breech -> step back on recoil
    if (s.station === 'arty' && st && st.ref) {
      const g = st.ref;
      const gAng = g.ang || -Math.PI / 2;
      const backA = gAng + Math.PI;
      const pitR = st.r || 12;

      const recoilX = g.x + Math.cos(backA) * (pitR + 10);
      const recoilY = g.y + Math.sin(backA) * (pitR + 10);
      const breechX = g.x + Math.cos(backA) * (pitR * 0.78 + 3);
      const breechY = g.y + Math.sin(backA) * (pitR * 0.78 + 3);
      const rackA = backA + 0.9;
      const rackX = g.x + Math.cos(rackA) * (pitR + 9);
      const rackY = g.y + Math.sin(rackA) * (pitR + 9);

      if (g.recoil > 0.22) {
        lb.artyPhase = 'recoil';
        s.carrying = null;
        s.duty = 'recoil_clear';
        moveActorToward(s, recoilX, recoilY, 82, dt, false, 'arty');
        if (!recentlyFired) s.ang = turnToward(s.ang, gAng, 10 * dt);
      } else if (lb.artyPhase === 'recoil') {
        lb.artyPhase = 'fetch';
      }

      if (lb.artyPhase === 'fetch') {
        s.duty = 'load_fetch';
        const d = moveActorToward(s, rackX, rackY, 64, dt, false, 'arty');
        if (!recentlyFired) s.ang = turnToward(s.ang, s.moving ? s.moveAng : Math.atan2(rackY - g.y, rackX - g.x), 10 * dt);
        if (d < 3.5) {
          s.carrying = 'shell';
          lb.artyPhase = 'breech';
          lb.artyHoldT = 0.55;
        }
      } else if (lb.artyPhase === 'breech') {
        s.duty = 'load_breech';
        const d = moveActorToward(s, breechX, breechY, 68, dt, false, 'arty');
        if (!recentlyFired) s.ang = turnToward(s.ang, s.moving ? s.moveAng : gAng, 10 * dt);
        if (d < 3.2) {
          lb.artyHoldT -= dt;
          if (lb.artyHoldT <= 0) {
            s.carrying = null;
            if (G.artyT > 1.2) lb.artyPhase = 'fetch';
          }
        }
      }
      if (lb.celebrateT > 0 && !s.moving) s.duty = 'celebrate';
      s.facing = s.ang;
      return;
    }

    // 2. SAM / Missile Launcher Crew: reload canisters & track telemetry
    if ((s.station === 'sam' || s.station === 'mlaunch') && st && st.ref) {
      const u = st.ref;
      const uAng = u.ang || -Math.PI / 2;
      const reloadNeeded = u.cd > 1.3;
      const baseR = (st.r || 11) + 4.5;
      const consoleA = uAng + Math.PI * 0.72;
      const rackA = uAng - Math.PI * 0.72;

      if (reloadNeeded) {
        const cycle = Math.sin(lb.workPhase * 2.2) > 0;
        const targetA = cycle ? rackA : consoleA;
        const tx = u.x + Math.cos(targetA) * baseR;
        const ty = u.y + Math.sin(targetA) * baseR;
        s.duty = 'reload_canister';
        s.carrying = cycle ? null : 'canister';
        moveActorToward(s, tx, ty, 58, dt, true, u.k);
        if (!recentlyFired) s.ang = turnToward(s.ang, s.moving ? s.moveAng : Math.atan2(u.y - s.y, u.x - s.x), 9 * dt);
      } else {
        const tx = u.x + Math.cos(consoleA) * baseR;
        const ty = u.y + Math.sin(consoleA) * baseR;
        s.duty = lb.celebrateT > 0 ? 'celebrate' : 'track_telemetry';
        s.carrying = null;
        moveActorToward(s, tx, ty, 52, dt, true, u.k);
        if (!recentlyFired) s.ang = turnToward(s.ang, uAng, 8 * dt);
      }
      s.facing = s.ang;
      return;
    }

    // 3. Radar Operator: console ops & sweep checks
    if (s.station === 'radar' && st && st.ref) {
      const u = st.ref;
      const orbitA = Math.sin(lb.workPhase * 0.55 + lb.seed) * 0.9 + Math.PI * 0.35;
      const r = (st.r || 10) + 4.5;
      const tx = u.x + Math.cos(orbitA) * r;
      const ty = u.y + Math.sin(orbitA) * r;
      s.duty = lb.celebrateT > 0 ? 'celebrate' : 'radar_ops';
      s.carrying = null;
      moveActorToward(s, tx, ty, 40, dt, true, 'radar');
      if (!recentlyFired) s.ang = turnToward(s.ang, s.moving ? s.moveAng : Math.atan2(u.y - s.y, u.x - s.x), 7 * dt);
      s.facing = s.ang;
      return;
    }

    // 4. Sniper Spotter & MG Nest Ammo Bearer
    if ((s.station === 'sniper' || s.station === 'turret') && st && st.ref) {
      const u = st.ref;
      const uAng = u.ang || -Math.PI / 2;
      const side = (lb.seed % 2) > 1 ? 1 : -1;
      const offA = uAng + side * (s.station === 'sniper' ? 1.9 : 2.3);
      const r = (st.r || 10) + 4.5;
      const shuttle = s.station === 'turret' && Math.sin(lb.workPhase * 1.4 + lb.seed) > 0.35;
      const tx = shuttle ? (u.x * 0.72) : (u.x + Math.cos(offA) * r);
      const ty = shuttle ? (u.y * 0.72) : (u.y + Math.sin(offA) * r);
      s.duty = lb.celebrateT > 0 ? 'celebrate' : (s.station === 'sniper' ? 'spotter' : 'feed_ammo');
      s.carrying = (s.station === 'turret' && shuttle) ? 'ammo' : null;
      moveActorToward(s, tx, ty, 54, dt, true, u.k);
      if (!recentlyFired) s.ang = turnToward(s.ang, s.moving ? s.moveAng : uAng, 9 * dt);
      s.facing = s.ang;
      return;
    }

    // 5. Ambient Base Runners & Rampart Engineers
    if (s.station === 'runner') {
      const wl = _api.L('walls');
      const inner = fortInnerHalf() * 0.84;
      const wallsRepairing = wl >= 1 && G.wallHp > 0 && G.wallHp < G.wallMax * 0.99;

      if (s.role === 'engineer' && wallsRepairing) {
        s.duty = 'repair_run';
        s.carrying = 'toolkit';
        const sec = _hotSector >= 0 ? _hotSector : lb.homeSector;
        const wst = findStation('wall_' + sec);
        if (wst) {
          const slide = Math.sin(lb.workPhase * 0.9 + lb.seed) * wst.span * 0.65;
          const tx = wst.nx * (wst.inset - 5) + wst.tx * slide;
          const ty = wst.ny * (wst.inset - 5) + wst.ty * slide;
          moveActorToward(s, tx, ty, 56, dt, true, null);
          s.ang = turnToward(s.ang, s.moving ? s.moveAng : wst.ang, 8 * dt);
        }
        s.facing = s.ang;
        return;
      }

      // Base runner: jogs smoothly between HQ waypoints and emplacements
      lb.pauseT -= dt;
      if (lb.pauseT <= 0) {
        lb.pauseT = 1.8 + Math.random() * 2.4;
        if (_stations.length > 0 && Math.random() < 0.65) {
          const pick = _stations[Math.floor(Math.random() * _stations.length)];
          const a = Math.random() * TAU;
          const rr = (pick.r || 6) + 7;
          lb.tx = clamp(pick.x + Math.cos(a) * rr, -inner, inner);
          lb.ty = clamp(pick.y + Math.sin(a) * rr, -inner, inner);
          s.carrying = pick.kind === 'arty' ? 'shell' : pick.kind === 'turret' ? 'ammo' : null;
        } else {
          lb.tx = (Math.random() * 2 - 1) * inner * 0.7;
          lb.ty = (Math.random() * 2 - 1) * inner * 0.7;
          s.carrying = null;
        }
      }
      s.duty = lb.celebrateT > 0 ? 'celebrate' : 'patrol';
      moveActorToward(s, lb.tx, lb.ty, 52, dt, true, null);
      if (s.moving) s.ang = turnToward(s.ang, s.moveAng, 9 * dt);
      s.facing = s.ang;
      return;
    }

    // 6. Dynamic Wall Patrols (Squad Riflemen)
    let targetSector = lb.homeSector;
    let reinforcing = false;

    // Reinforce hot flank if our own home sector is quiet
    if (_hotSector >= 0 && _hotSector !== lb.homeSector) {
      const homePressure = _sectorThreat[lb.homeSector] || 0;
      const hotPressure = _sectorThreat[_hotSector] || 0;
      if (hotPressure > Math.max(5, homePressure * 2.2)) {
        targetSector = _hotSector;
        reinforcing = true;
      }
    }
    lb.curSector = targetSector;

    const wst = findStation('wall_' + targetSector);
    if (!wst) {
      s.facing = s.ang;
      return;
    }

    const calm = !G.enemies || G.enemies.length === 0;
    const wl = _api.L('walls');

    if (wl < 1 && !isAmbient && G.sold && G.sold[0]) {
      // Pre-walls: squad soldiers escort and flank around the movable Commander instead of orbiting (0,0)
      const cmd = G.sold[0];
      const idx = lb.escortIdx || 0;
      const tot = Math.max(1, lb.escortTotal || (G.sold.length - 1));
      const ringIdx = Math.floor(idx / 6);
      const ringCount = Math.min(6, tot - ringIdx * 6);
      const slotInRing = idx % 6;
      const biasA = _hotSector >= 0 ? SECTOR_ANGLES[_hotSector] : (cmd.facing || -Math.PI / 2);
      const baseA = biasA + (slotInRing / Math.max(1, ringCount)) * TAU + Math.sin(lb.workPhase * 0.65 + lb.seed) * 0.22;
      const r = 18 + ringIdx * 8;
      let tx = cmd.x + Math.cos(baseA) * r;
      let ty = cmd.y + Math.sin(baseA) * r;
      const maxR = Math.max(70, _api.vision() * 0.78);
      const td = Math.hypot(tx, ty);
      if (td > maxR) {
        tx = (tx / td) * maxR;
        ty = (ty / td) * maxR;
      }
      s.duty = lb.celebrateT > 0 ? 'celebrate' : (cmd.moving ? 'escort' : (calm ? 'patrol' : 'combat'));
      moveActorToward(s, tx, ty, cmd.moving ? 78 : 54, dt, false, null);
      if (!recentlyFired) {
        s.ang = turnToward(s.ang, s.moving ? s.moveAng : baseA, 10 * dt);
      }
      s.facing = s.ang;
      return;
    }

    if (wl < 2) {
      // Lv 1 wall perimeter orbit
      lb.patrolPhase += dt * (reinforcing ? 1.1 : 0.45);
      const baseA = wst.ang + Math.sin(lb.patrolPhase) * 0.55;
      const r = _api.fortHalf() + 8;
      const tx = Math.cos(baseA) * r;
      const ty = Math.sin(baseA) * r;
      s.duty = lb.celebrateT > 0 ? 'celebrate' : reinforcing ? 'reinforce' : (calm ? 'patrol' : 'combat');
      moveActorToward(s, tx, ty, reinforcing ? 64 : 44, dt, false, null);
      if (!recentlyFired) {
        s.ang = turnToward(s.ang, s.moving ? s.moveAng : baseA, 9 * dt);
      }
      s.facing = s.ang;
      return;
    }

    // Rampart / courtyard wall patrol with organic pauses & flank sprinting
    if (reinforcing) {
      const offset = Math.sin(lb.seed + lb.workPhase * 0.7) * wst.span * 0.65;
      lb.tx = wst.nx * wst.inset + wst.tx * offset;
      lb.ty = wst.ny * wst.inset + wst.ty * offset;
      s.duty = 'reinforce';
      moveActorToward(s, lb.tx, lb.ty, 74, dt, true, null);
    } else {
      lb.pauseT -= dt;
      if (lb.pauseT <= 0) {
        lb.pauseT = calm ? (1.6 + Math.random() * 2.0) : (2.2 + Math.random() * 2.4);
        lb.patrolPhase = (lb.patrolPhase + 1.1 + Math.random() * 1.4) % TAU;
      }
      const along = Math.sin(lb.patrolPhase) * wst.span * 0.72;
      lb.tx = wst.nx * wst.inset + wst.tx * along;
      lb.ty = wst.ny * wst.inset + wst.ty * along;
      s.duty = lb.celebrateT > 0 ? 'celebrate' : (calm ? 'patrol' : 'combat');
      moveActorToward(s, lb.tx, lb.ty, calm ? 44 : 52, dt, true, null);
    }

    if (!recentlyFired) {
      const lookAng = s.moving ? s.moveAng : (wst.ang + Math.sin(lb.workPhase * 0.9 + lb.seed) * 0.25);
      s.ang = turnToward(s.ang, lookAng, 9 * dt);
    }
    s.facing = s.ang;
  }

  // ==================== VISUAL RENDERING ====================
  function drawAmbientCrewMember(ctx, m, time) {
    const stride = m.moving ? Math.sin(m.stridePhase) : 0;
    const bounce = m.celebrate > 0 ? m.celebrate * 1.4 : 0;
    const duckScale = m.duck > 0 ? (1 - m.duck * 0.16) : 1;

    ctx.save();
    ctx.translate(m.x, m.y - bounce);
    ctx.rotate(m.ang);
    ctx.scale(0.82 * duckScale, 0.82 * duckScale);

    // Ground shadow
    ctx.fillStyle = 'rgba(0,0,0,0.34)';
    ctx.beginPath();
    ctx.ellipse(1, 1.4, 4.4, 5.2, 0, 0, TAU);
    ctx.fill();

    // Animated boots/stride
    if (m.moving) {
      ctx.fillStyle = '#22261a';
      ctx.fillRect(stride * 2.6 - 1.2, -3.5, 2.4, 1.8);
      ctx.fillRect(-stride * 2.6 - 1.2, 1.7, 2.4, 1.8);
    }

    // Shoulders / torso
    ctx.fillStyle = m.color || '#536634';
    ctx.beginPath();
    ctx.ellipse(0, 0, 3.2, 4.8, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#1f2612';
    ctx.lineWidth = 0.55;
    ctx.stroke();

    // Carried prop (artillery shell / missile canister / ammo / toolkit)
    if (m.carrying === 'shell') {
      ctx.fillStyle = '#d4a63a';
      ctx.fillRect(2.4, -1.1, 6.2, 2.2);
      ctx.fillStyle = '#f6df96';
      ctx.fillRect(7.4, -0.8, 1.8, 1.6);
    } else if (m.carrying === 'canister') {
      ctx.fillStyle = '#6f844e';
      ctx.fillRect(2.2, -1.6, 5.8, 3.2);
      ctx.fillStyle = '#d9b54a';
      ctx.fillRect(5.6, -1.6, 1.1, 3.2);
    } else if (m.carrying === 'ammo' || m.carrying === 'toolkit') {
      ctx.fillStyle = m.carrying === 'toolkit' ? '#c89b32' : '#4a5528';
      ctx.fillRect(2.4, -2.0, 3.6, 4.0);
    }

    // Helmet
    ctx.fillStyle = m.role === 'engineer' ? '#b8963c' : m.role === 'radar_tech' ? '#5e7e8c' : '#738849';
    ctx.beginPath();
    ctx.arc(0.3, 0, 2.8, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#212914';
    ctx.lineWidth = 0.5;
    ctx.stroke();

    // Subtle weld spark for engineers repairing walls
    if (m.duty === 'repair_run' && Math.sin(time * 24 + m._lb.seed) > 0.72) {
      ctx.fillStyle = '#ffe999';
      ctx.beginPath();
      ctx.arc(4.8, 0, 1.6, 0, TAU);
      ctx.fill();
    }

    ctx.restore();
  }

  function drawAllAmbientCrew(ctx) {
    if (!_ambientCrew.length || !_api || !_api.G) return;
    const t = _api.G.time || 0;
    for (let i = 0; i < _ambientCrew.length; i++) {
      drawAmbientCrewMember(ctx, _ambientCrew[i], t);
    }
  }

  function drawSoldierOverlays(s, ctx) {
    if (!s) return;
    const t = (_api && _api.G && _api.G.time) || 0;

    // Carried station props on squad soldiers
    if (s.carrying) {
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.ang || 0);
      if (s.carrying === 'shell') {
        ctx.fillStyle = '#d9ac3e';
        ctx.fillRect(3.2, -1.2, 6.4, 2.4);
        ctx.fillStyle = '#fff0b8';
        ctx.fillRect(8.4, -0.8, 1.8, 1.6);
      } else if (s.carrying === 'canister') {
        ctx.fillStyle = '#6c8248';
        ctx.fillRect(2.8, -1.7, 5.8, 3.4);
        ctx.fillStyle = '#e3b53c';
        ctx.fillRect(6.2, -1.7, 1.1, 3.4);
      } else if (s.carrying === 'ammo') {
        ctx.fillStyle = '#4f5d2c';
        ctx.fillRect(3.0, -2.0, 3.8, 4.0);
        ctx.strokeStyle = '#c9a227';
        ctx.lineWidth = 0.5;
        ctx.strokeRect(3.0, -2.0, 3.8, 4.0);
      }
      ctx.restore();
    }

    // Subtle mortar-duck brace ring
    if (s.duck > 0.1) {
      ctx.save();
      ctx.strokeStyle = `rgba(255,155,95,${(0.45 * s.duck).toFixed(2)})`;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(s.x, s.y, 7.5 + (1 - s.duck) * 2, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }

    // Wave-clear celebration golden glint
    if (s.celebrate > 0.15) {
      ctx.save();
      ctx.fillStyle = `rgba(255,215,100,${(0.7 * s.celebrate).toFixed(2)})`;
      const yOff = -8 - s.celebrate * 4;
      ctx.beginPath();
      ctx.arc(s.x, s.y + yOff, 1.5, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    // Subtle inspired chevron tick under inspired squad soldiers
    if (s.inspired && !s.main) {
      const pulse = 0.35 + 0.2 * Math.sin(t * 5 + s.x * 0.2);
      ctx.save();
      ctx.strokeStyle = `rgba(255,207,90,${pulse.toFixed(2)})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(s.x, s.y, 7.2, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawCommanderAuraAndMarkers(info) {
    if (!_api || !_api.G || !_api.G.sold || !_api.G.sold.length) return;
    const G = _api.G;
    const ctx = _api.ctx;
    const cmd = G.sold[0];
    const t = G.time || 0;
    const sc = (info && info.sc) || _api.sc || 1;
    const invSc = Math.max(0.7, 1 / sc);

    ctx.save();

    // 1. Subtle Commander ground ring so player always spots their movable hero
    const activePulse = cmd.moving ? 0.52 : 0.32;
    ctx.strokeStyle = `rgba(255,212,96,${activePulse})`;
    ctx.lineWidth = Math.max(1.0, 1.3 * invSc);
    ctx.beginPath();
    ctx.arc(cmd.x, cmd.y, 9.5, 0, TAU);
    ctx.stroke();

    // Hit/damage feedback ring synced to Commander's live position when exposed (no walls or breached)
    const exposed = !_api.L('walls') || (G.wallMax > 0 && G.wallHp <= 0);
    if (exposed && G.hurtT > 0) {
      const k = Math.min(1, G.hurtT / 0.3);
      ctx.strokeStyle = `rgba(255,90,70,${(0.85 * k).toFixed(2)})`;
      ctx.lineWidth = Math.max(1.6, 2.2 * invSc);
      ctx.beginPath();
      ctx.arc(cmd.x, cmd.y, 11 + (1 - k) * 14, 0, TAU);
      ctx.stroke();
    }

    // Small heading chevron when Commander is moving
    if (cmd.moving) {
      const a = cmd.moveAng;
      const cx = cmd.x + Math.cos(a) * 12.5;
      const cy = cmd.y + Math.sin(a) * 12.5;
      ctx.fillStyle = 'rgba(255,218,112,0.72)';
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 3.2, cy + Math.sin(a) * 3.2);
      ctx.lineTo(cx + Math.cos(a + 2.3) * 2.8, cy + Math.sin(a + 2.3) * 2.8);
      ctx.lineTo(cx + Math.cos(a - 2.3) * 2.8, cy + Math.sin(a - 2.3) * 2.8);
      ctx.closePath();
      ctx.fill();
    }

    // 2. Subtle Commander tactical aura ring (~64 world units)
    const auraAlpha = _inspiredCount > 0
      ? (0.24 + 0.07 * Math.sin(t * 3.5))
      : 0.13;

    // Faint warm radial fill when actively inspiring crew/emplacements
    if (_inspiredCount > 0) {
      ctx.fillStyle = 'rgba(227,181,60,0.035)';
      ctx.beginPath();
      ctx.arc(cmd.x, cmd.y, AURA_R, 0, TAU);
      ctx.fill();
    }

    ctx.strokeStyle = `rgba(235,192,72,${auraAlpha.toFixed(3)})`;
    ctx.lineWidth = Math.max(0.9, 1.15 * invSc);
    ctx.setLineDash([7 * invSc, 7 * invSc]);
    ctx.lineDashOffset = -t * 10;
    ctx.beginPath();
    ctx.arc(cmd.x, cmd.y, AURA_R, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);

    // Subtle golden ticks on inspired emplacements so tactical value is visible
    if (_inspiredCount > 0) {
      const tickA = (0.34 + 0.14 * Math.sin(t * 4.5)).toFixed(2);
      ctx.strokeStyle = `rgba(255,207,90,${tickA})`;
      ctx.lineWidth = Math.max(0.9, 1.1 * invSc);
      const mark = function (u, r) {
        if (!u || !u._inspired) return;
        ctx.beginPath();
        ctx.arc(u.x, u.y, r, -Math.PI * 0.75, -Math.PI * 0.25);
        ctx.stroke();
      };
      if (G.gun) mark(G.gun, (ARTY_R_BY_TIER[artyTierOf()] || 10) + 4);
      if (G.units) {
        for (let i = 0; i < G.units.length; i++) mark(G.units[i], 13);
      }
      if (G.aa) {
        for (let i = 0; i < G.aa.length; i++) mark(G.aa[i], 13);
      }
      if (G.air) {
        for (let i = 0; i < G.air.length; i++) mark(G.air[i], 14);
      }
    }

    ctx.restore();
  }

  // ==================== PUBLIC MODULE CONTRACT ====================
  const LivingBaseAPI = {
    AURA_R,
    AURA_BONUS,
    CRATE_PICKUP_R,

    get ambientCrew() { return _ambientCrew; },
    get stations() { return _stations; },
    get obstacles() { return _obstacles; },
    get inspiredCount() { return _inspiredCount; },
    get hotSector() { return _hotSector; },
    get commanderReturning() { return _commanderReturning; },

    getCommanderState() {
      const G = _api && _api.G;
      const cmd = G && G.sold && G.sold[0];
      if (!cmd) return null;
      return {
        x: cmd.x,
        y: cmd.y,
        vx: cmd.vx || 0,
        vy: cmd.vy || 0,
        speed: cmd.speed || 0,
        moving: !!cmd.moving,
        facing: cmd.facing ?? cmd.ang ?? 0,
        station: cmd.station || 'commander',
        duty: cmd.duty || 'command',
        maskState: cmd.maskState || 'none',
        returning: _commanderReturning,
        inspiredCount: _inspiredCount
      };
    },

    getGarrisonSummary() {
      const G = _api && _api.G;
      const sold = (G && G.sold) || [];
      return {
        commander: this.getCommanderState(),
        squad: sold.slice(1).map(s => ({
          x: s.x, y: s.y, moving: !!s.moving, station: s.station, duty: s.duty,
          inspired: !!s.inspired, carrying: s.carrying || null, maskState: s.maskState || 'none'
        })),
        ambientCount: _ambientCrew.length,
        stationCount: _stations.length,
        hotSector: _hotSector
      };
    },

    rebuild() {
      if (_api && _api.G) {
        _layoutSig = '';
        rebuildObstaclesAndStations(_api.G);
        _layoutSig = computeLayoutSignature(_api.G);
      }
    }
  };

  V2.livingBase = LivingBaseAPI;

  // ==================== HOOK WIRING ====================
  V2.on('boot', function (api) {
    if (_booted) return;
    _booted = true;
    _api = api;
  }, -10);

  V2.on('startRun', function (G) {
    if (!G) return;
    _layoutSig = '';
    _threatTimer = 0;
    _sectorThreat = [0, 0, 0, 0];
    _hotSector = -1;
    _lastWaveCleared = (G.st && G.st.wc) || 0;
    _wasWalls = _api ? _api.L('walls') >= 1 : false;
    _inspiredCount = 0;
    _commanderReturning = false;

    if (G.sold) {
      for (let i = 0; i < G.sold.length; i++) {
        ensurePoseFields(G.sold[i], i === 0 ? 'commander' : 'wall_patrol');
      }
    }
    rebuildObstaclesAndStations(G);
    _layoutSig = computeLayoutSignature(G);
  }, -5);

  V2.on('endRun', function () {
    _ambientCrew = [];
    _stations = [];
    _obstacles = [];
    _inspiredCount = 0;
    _commanderReturning = false;
  });

  // Run Commander & Living Garrison right inside sim update so poses are live before render
  V2.on('update', function (dt) {
    if (!_api || !_api.G || !_api.running) return;
    const G = _api.G;
    if (!dt || dt <= 0) return;

    const sig = computeLayoutSignature(G);
    if (sig !== _layoutSig) {
      _layoutSig = sig;
      rebuildObstaclesAndStations(G);
    }

    checkWaveClearCelebration(G);
    updateSectorThreat(G, dt);
    updateCommander(G, dt);

    // Step living squad garrison (G.sold[1..])
    if (G.sold && G.sold.length > 1) {
      for (let i = 1; i < G.sold.length; i++) {
        stepStationMember(G, G.sold[i], dt, false);
      }
    }

    // Step lightweight ambient base crew
    for (let i = 0; i < _ambientCrew.length; i++) {
      stepStationMember(G, _ambientCrew[i], dt, true);
    }
  }, -10);

  // Canvas2D Low/Medium: draw ambient base crew right alongside units (under day/night light pass)
  V2.on('drawUnitsPost', function (ctx) {
    if (!ctx) return;
    drawAllAmbientCrew(ctx);
  }, 5);

  // Canvas2D Low/Medium: draw carried props, duck rings, celebration sparks & inspired markers
  V2.on('afterDrawSoldier', function (s, ctx) {
    if (!ctx || !s) return;
    drawSoldierOverlays(s, ctx);
  }, 5);

  // World-space overlay (runs in BOTH Canvas2D AND AAA WebGL2 High mode!)
  V2.on('drawWorldEnd', function (info) {
    if (!_api || !_api.ctx) return;
    // In AAA WebGL2 mode, if chaosgl2 doesn't render ambient crew directly, render them cleanly on #cv
    if (info && info.aaa && !(V2.chaosgl2 && V2.chaosgl2.rendersAmbientCrew)) {
      drawAllAmbientCrew(_api.ctx);
    }
    drawCommanderAuraAndMarkers(info);
  }, 5);
})(typeof window !== 'undefined' ? window : globalThis);
