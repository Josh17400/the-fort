/* The Fort 2.0 | Animation
 * World units, seconds, +X forward, angles in radians. Pose x/y include local
 * motion. prevX/prevY always sample the unmodified simulation. All buffers
 * expose a dense live prefix [0, count). Renderers should borrow, never copy
 * back, pose and effect data. No gameplay random numbers are consumed here.
 */
(function (global) {
  'use strict';

  const fort = global.FORT_V2;
  if (!fort || fort.anim) return;
  const api = fort.api;
  const PI = Math.PI, TAU = PI * 2;
  const { sin, cos, abs, max, min, sqrt, exp, atan2 } = Math;
  const GROUND = -1, ENEMY = 0, UNIT = 1, SKY = 2, SOLDIER = 3, LATE = 4, DEAD = 5;
  const EMPTY = [];
  // Leave headroom for products, squared distances and velocities even if
  // a corrupt save contains a finite value near Number.MAX_VALUE.
  const validNumber = x => Number.isFinite(x) && abs(x) < 1e30;
  const num = (x, fallback = 0) => validNumber(x) ? x : fallback;
  const optional = x => validNumber(x) ? x : undefined;
  const clamp = (x, lo, hi) => max(lo, min(hi, num(x)));
  const sat = x => clamp(x, 0, 1);
  const mix = (a, b, t) => a + (b - a) * t;
  const decay = (lambda, dt) => 1 - exp(-lambda * dt);
  function smooth(a, b, x) {
    const t = sat((x - a) / (b - a));
    return t * t * (3 - 2 * t);
  }
  function wrapAngle(a) {
    a = num(a) % TAU;
    return a > PI ? a - TAU : a < -PI ? a + TAU : a;
  }
  const lerpAngle = (a, b, t) => num(a) + wrapAngle(b - a) * num(t);
  const dampAngle = (a, b, lambda, dt) => lerpAngle(a, b, decay(lambda, dt));

  // Exact critical damping for a target held constant over the step.
  function spring(p, key, velocity, target, omega, dt) {
    const x = p[key] - target, v = p[velocity], w = v + omega * x, k = exp(-omega * dt);
    p[key] = target + (x + w * dt) * k;
    p[velocity] = (v - omega * w * dt) * k;
  }

  // Exact underdamped solution, including the velocity term. No Euler-step
  // instability on a missed frame or when the game changes simulation speed.
  function springDamped(p, key, vel, target, omega, zeta, dt) {
    if (!(dt > 0)) return;
    const x = p[key] - target, v = p[vel], d = omega * zeta;
    const w = omega * sqrt(max(1e-6, 1 - zeta * zeta));
    const k = exp(-d * dt), c = cos(w * dt), s = sin(w * dt) / w;
    p[key] = target + k * (x * c + (v + d * x) * s);
    p[vel] = k * (v * c - (omega * omega * x + d * v) * s);
  }

  function slew(p, key, vel, aim, omega, zeta, dt) {
    const goal = p[key] + wrapAngle(aim - p[key]);
    springDamped(p, key, vel, goal, omega, zeta, dt);
    if (abs(p[key] - goal) < 0.0004 && abs(p[vel]) < 0.005) {
      p[key] = goal; p[vel] = 0;
    }
    p[key] = wrapAngle(p[key]);
    return p[key];
  }

  let run = null, time = 0, order = 0, reduced = false, quality = 1, crowd = 1, fxQuality = 1;
  let customMounts = false, customTroops = false, customBosses = false, etTable = null;
  let motion = 1, sight = 1e6, vision = 1e6, wall = 0, dust = '#c3a578', soil = '#4b3826';
  const counters = { entities: 0, soldiers: 0, units: 0, enemies: 0, aircraft: 0,
    bosses: 0, telegraphs: 0, tracks: 0, contrails: 0, downwash: 0, vents: 0, falls: 0 };
  const visible = e => !api.visible || api.visible(e);
  const waterAt = (x, y) => !!api.seaIn && api.seaIn(x, y) > 0;
  const heading = e => num(e.ang, num(e.hd, atan2(-num(e.y), -num(e.x))));
  const vehicle = e => !!(e.veh || e.boss || e.type === 'boss' || etTable?.[e.type]?.veh);
  const mobile = k => k === 'tank' || k === 'truck' || k === 'apc';
  const rotor = e => e.k === 'heli' || e.type === 'gunheli' || e.tb === 'mountain';
  const groundHeading = e => api.eHd ? num(api.eHd(e, e.x, e.y), heading(e)) : heading(e);
  const stepTime = dt => dt > 1e-7 ? min(4, num(dt)) : 0;
  const radius = (e, fallback = 7) => clamp(num(e.r, fallback), 0.1, 500);

  // Circular overwrite under saturation, swap-remove on expiry. All item
  // shapes, including the independent short-lived puffs, are allocated once.
  function pool(cap, fields) {
    const items = new Array(cap);
    for (let i = 0; i < cap; ++i) {
      items[i] = Object.assign({ alpha: 0, opacity: 0, life: 0, maxLife: 1, color: '' }, fields);
    }
    return { items, count: 0, cap, limit: cap, cursor: 0 };
  }
  const tracks = pool(320, { x1:0, y1:0, x2:0, y2:0, w:0, sep:0, kind:'', nx:0, ny:0, px:0, py:0 });
  const trails = pool(360, { x1:0, y1:0, x2:0, y2:0, w:0, alt:0, kind:'' });
  const wreckTrails = pool(192, { x1:0, y1:0, x2:0, y2:0, w:0, heat:0, kind:'wreck' });
  const wash = pool(48, { x:0, y:0, r:0, maxR:0, phase:0, water:false, intensity:0, kind:'', layer:GROUND });
  const puffFields = { x:0, y:0, vx:0, vy:0, r:0, size:0, angle:0, spin:0, kind:'', air:false,
    z:0, vz:0, bounces:0, owner:0, layer:UNIT, rim:false, gravity:0, energyLife:0 };
  const vents = pool(64, puffFields), bursts = pool(224, puffFields);
  const falls = pool(24, { x:0, y:0, x0:0, y0:0, a:0, dir:0, spin:0, angle:0, r:0, lift:0, hit:false });
  const energyImpacts = pool(48, { x:0, y:0, r:0, normal:0, seed:0, delay:0, electric:false, hot:'' });
  const buffers = [tracks, trails, wreckTrails, wash, vents, bursts, falls, energyImpacts];
  let energySparks = 0, energyLights = 0, energyLightLimit = 0, prelit = false, nativeBoltStart = -1;

  function reserve(b, life, alpha, color) {
    let i = b.count;
    if (i < b.limit) ++b.count;
    else {
      if (b.cursor >= b.limit) b.cursor = 0;
      i = b.cursor++;
    }
    const f = b.items[i];
    f.life = f.maxLife = life;
    f.alpha = f.opacity = alpha;
    f.color = color;
    return f;
  }

  function tickBuffer(b, dt) {
    if (b.count > b.limit) b.count = b.limit;
    for (let i = b.count - 1; i >= 0; --i) {
      const f = b.items[i];
      if ((f.life -= dt) <= 0) {
        b.items[i] = b.items[--b.count];
        b.items[b.count] = f;
        continue;
      }
      const k = f.life / f.maxLife, t = 1 - k;
      f.alpha = f.opacity * k;
      if (b === wash) f.r = f.maxR * (1 - 0.82 * k * k);
      else if (b === falls) {
        // Travel stays monotonic through impact. Only the height bounces.
        const u = sat(t / 0.64), slide = 1 - k * k * k;
        f.angle = f.a + f.spin * (u * (2 - u) + 0.035 * smooth(0.64, 0.8, t));
        f.lift = f.r * (3.4 * u * (1 - u) + 0.15 * sin(PI * smooth(0.64, 0.88, t)));
        f.x = f.x0 + cos(f.dir) * slide * f.r * 1.56;
        f.y = f.y0 + sin(f.dir) * slide * f.r * 1.56 - f.lift;
        f.alpha = f.opacity * min(1, k * 3.2);
        if (u === 1 && !f.hit) {
          f.hit = true;
          scatter(f.x, f.y, f.r * 0.9, 3, f.dir, 0.48);
        }
      } else if (b === bursts || b === vents) {
        // A hitscan event arrives before the pilot thread has finished charging.
        // Integrate only the part of this step after the discharge.
        let step = dt;
        if (f.energyLife > 0) {
          if (f.life > f.energyLife) { f.alpha = 0; continue; }
          step = min(dt, f.energyLife - f.life);
          f.alpha = f.opacity * f.life / f.energyLife;
        }
        f.x += f.vx * step;
        f.y += f.vy * step;
        f.angle += f.spin * step;
        if (f.kind === 'brass') {
          f.z += (f.vz - 93 * dt) * dt;
          f.vz -= 186 * dt;
          if (f.z <= 0) {
            f.z = 0;
            f.vz = f.bounces++ < 2 ? -f.vz * 0.39 : 0;
            f.vx *= 0.53; f.vy *= 0.53; f.spin *= 0.49;
          }
          f.alpha = f.opacity * min(1, 3.5 * k);
        } else if (f.kind === 'spark') f.vy += f.gravity * step;
        else if (f.kind === 'plate') f.vy += 115 * dt;
        else if (f.kind === 'flare') {
          const drag = exp(-1.85 * dt);
          f.vx *= drag; f.vy = f.vy * drag + 24 * dt;
        } else f.r = f.size * (f.rim ? 0.34 + 2.2 * t * (2 - t) : 0.55 + 1.65 * t);
      }
    }
  }

  function puff(kind, x, y, vx, vy, size, life, color, alpha, layer = UNIT) {
    const b = kind === 'vent' ? vents : bursts;
    if (!b.limit) return;
    const f = reserve(b, life, alpha, color);
    f.kind = kind;
    f.x = x; f.y = y; f.vx = vx; f.vy = vy;
    f.layer = layer; f.air = layer === SKY; f.rim = false;
    f.r = f.size = size;
    f.owner = f.z = f.vz = f.bounces = f.gravity = f.energyLife = 0;
    f.angle = atan2(vy, vx);
    f.spin = kind === 'plate' ? (vx < 0 ? -9 : 9) : 0;
    return f;
  }

  function scatter(x, y, r, count, phase, force, layer = UNIT) {
    if (reduced) return;
    const water = waterAt(x, y), n = Math.ceil(count * fxQuality);
    for (let i = 0; i < n; ++i) {
      const a = phase + TAU * i / n, c = cos(a), s = sin(a);
      const v = r * (1.25 + 0.46 * sin(3.1 * a + phase));
      puff('dust', x + c * r * 0.34, y + s * r * 0.34, c * v, s * v - 4,
        r * (0.19 + 0.07 * cos(a * 5)), 0.48 + 0.12 * sin(i * 5), water ? '#ccf5fc' : dust, force, layer);
    }
  }

  function ring(x, y, radius, power, water, kind, life, layer = GROUND) {
    if (!wash.limit) return;
    const color = kind === 'shock' ? '#fff2b2' : water ? '#cbf7ff' : dust;
    const f = reserve(wash, life, power * (reduced ? 0.17 : 0.48), color);
    f.x = x; f.y = y; f.r = radius * 0.18; f.maxR = radius;
    f.phase = (time * 3.2 + x * 0.13 + y * 0.053) % TAU;
    f.water = water; f.intensity = power; f.kind = kind; f.layer = layer;
  }

  function setQuality() {
    reduced = !!api.S?.set?.reduceMotion;
    motion = reduced ? 0.2 : 1;
    etTable = api.ET || null;
    const detailed = (api.GFX?.tier ?? api.gfxTier?.() ?? (api.isHQ?.() ? 1 : 0)) >= 1;
    customMounts = detailed && !!fort.emplacements?.enabled;
    customTroops = detailed && !!fort.infantry?.enabled;
    customBosses = detailed && !!fort.bosses?.enabled;
    const caps = api.FXCAP, aq = api.AQ;
    quality = clamp(num(aq?.q, 1 - 0.2 * num(aq?.lv)) * min(1, num(api.GFX?.fx, 1)), 0.22, 1);
    const load = (run?.enemies?.length || 0) + (run?.sky?.length || 0);
    crowd = clamp(1 - (load - 36) / 100, 0.25, 1);
    fxQuality = clamp(quality * crowd, 0.2, 1);
    const budget = fxQuality * (reduced ? 0.42 : 1);
    const decals = max(0, num(caps?.decals, 160) | 0), smoke = max(0, num(caps?.smoke, 260) | 0);
    const sig = max(0, num(caps?.sig, 180) | 0), parts = max(0, num(caps?.parts, 700) | 0);
    tracks.limit = min(decals * 2, max(48, Math.ceil(tracks.cap * fxQuality)));
    trails.limit = min(sig * 2, max(64, Math.ceil(trails.cap * budget)));
    wreckTrails.limit = min(smoke, max(32, Math.ceil(wreckTrails.cap * budget)));
    wash.limit = min(max(12, Math.ceil(wash.cap * budget)), smoke);
    vents.limit = min(max(20, Math.ceil(vents.cap * budget)), smoke);
    bursts.limit = min(max(64, Math.ceil(bursts.cap * budget)), parts, smoke);
    falls.limit = reduced ? 0 : Math.ceil(falls.cap * crowd);
    energyImpacts.limit = energyActive() ? Math.ceil(energyImpacts.cap * budget) : 0;
    energySparks = reduced ? 0 : min(bursts.limit >> 2, Math.ceil(36 * fxQuality));
    energyLightLimit = reduced ? 0 : Math.ceil(14 * fxQuality);
    sight = api.sight ? num(api.sight(), 1e6) : 1e6;
    vision = api.vision ? num(api.vision(), sight) : sight;
    wall = api.blockHalf ? num(api.blockHalf()) : 0;
    switch (api.S?.map) {
      case 'arctic': dust = '#e6f5ff'; soil = '#607682'; break;
      case 'jungle': dust = '#91866a'; soil = '#2f281b'; break;
      case 'island': case 'coastal': dust = '#e5c899'; soil = '#785637'; break;
      case 'desert': dust = '#e7b571'; soil = '#854f2e'; break;
      case 'mountain': dust = '#b3ada1'; soil = '#453930'; break;
      default: dust = '#b4a794'; soil = '#312a24';
    }
  }

  function classify(e) {
    if (e.tb) return 'boss';
    if (e.alt0 != null && e.dur != null) return 'wreck';
    if (e.S0 != null) return 'transport';
    if (e.id && e.r && e.a != null && e.t != null) return 'death';
    if (e.air || api.SKY?.[e.type] || (e.type && e.alt != null)) return 'sky';
    if (e.type || e.veh || e.boss) return 'enemy';
    if (e.k) return e.k === 'gunship' ? 'gunship' : 'unit';
    if (e.spot || e.thr != null || e.alt != null) return 'jet';
    if (e.o != null && e.a != null) return 'cap';
    if (e.dx != null && e.dy != null) return 'plane';
    return 'soldier';
  }

  // Reuse records only after their owner has missed two complete updates.
  // Rebuilt G.jets entries borrow their fleet record. Any ordinary enemy
  // can spawn as a quadruped. Keep its joints in the same reusable slot.
  function blankPose() {
    return {
      role:'', id:0, seed:0, kind:'', frame:-10, projected:false, fell:false, veh:false,
      x:0, y:0, prevX:0, prevY:0, vx:0, vy:0, speed:0, acceleration:0, dist:0, odo:0,
      angle:0, heading:0, prevAng:0, turnRate:0, aimAngle:0, turretAngle:0, turret2:0,
      turretV:0, turret2V:0, turretAng:0, lastArty:0, lastMG:0, secondary:0, mainFire:false,
      scale:1, scaleX:1, scaleY:1, pitch:0, pitchV:0, roll:0, rollV:0, bank:0,
      bounce:0, bounceV:0, heave:0, heaveV:0, barrelRecoil:0, barrelV:0, recoil:0,
      sideRecoilL:0, sideRecoilR:0, lastGunRecoil:0, lastCd:0, barrelSpin:0, barrelPhase:0,
      heat:0, doorOpen:0, sweepAngle:0, blip:0, blipX:0, blipY:0, muzzle:0, tier:0, ventT:0, chargeCd:0,
      strobePhase:0, cableSway:0, cableV:0, cableTension:0, hooked:false, equipment:null, chargeCd:0,
      steerAngle:0, wheelAngle:0, drive:0, laneOffset:0, lanePhase:0, speedScale:1,
      lastFl:undefined, lastAtk:0, lastFlash:0, fired:false, firing:false,
      trackX:0, trackY:0, trackNX:0, trackNY:0, trackReady:false, tread:false,
      dustT:0, smokeT:0, sparkT:0, washT:0, damage:0, lowFuel:false,
      alt:0, lastFS:undefined, spin:0, rotorAngle:0, rotorRadius:0, driftX:0, driftY:0,
      throttle:0, exhaust:0, glint:0, span:0, tip:0, shadowX:0, shadowY:0, dash:0,
      trail:false, trailX:0, trailY:0, trailA:0, trailW:0, trailT:0, trailPower:0,
      chassisRock:0, chassisRoll:0, wheelSteer:0, steerV:0, afterburner:0, rotorPhase:0, downwash:0,
      brake:0, forward:0, lateral:0, flareT:0, skidT:0, touchdown:0, nozzle:0, sweep:0, load:0, glintV:0,
      stridePhase:0, walkAngle:0, moving:false, pose:'idle', breath:0, sway:0,
      quadPhase:0, leanAmt:1, shieldBrace:0, deflect:0, crouch:0, stance:0,
      chuteSway:0, chuteRoll:0, canopyBillow:0, wasChute:false, lastLand:0, landRoll:0,
      leanX:0, leanY:0, step:0, kick:0, rise:0, stagger:0, shots:0, quiet:0, reload:0,
      footLX:0, footLY:0, footRX:0, footRY:0, leftLift:0, rightLift:0, feetReady:false, brass:0,
      duck:0, cheer:0, station:null, duty:null, masked:false, maskProgress:0, maskState:'off',
      maskMode:0, maskDuration:2, maskPhase:0, maskLift:0, maskFit:0, seal:0,
      maskTimer:undefined, countDown:false, sourceState:undefined, sourceMasked:undefined,
      sourceProgress:undefined, sourceTimer:undefined,
      handLX:7.6, handLY:0.4, handRX:3, handRY:2, maskX:0, maskY:0, sling:0, flinch:0,
      telegraph:0, windup:0, special:'', specialT:0, rush:0, pod:0, lastRocket:0, lamp:0, joints:EMPTY, legs:EMPTY, legIK:EMPTY,
      stage:0, progress:0, list:0, shock:0, deathBeat:-1, exploded:false,
      // Intrusive lists for temporary draws and neighboring chassis.
      next:null, saved:null, neighbor:null, sx:0, sy:0, sa:0, st:0, sg:0, sw:0, sm:false, so:0, sh:0, sk:null
    };
  }

  const defaults = blankPose();
  const joint = { hx:0, hy:0, kx:0, ky:0, fx:0, fy:0, lift:0, phase:0, plant:false,
    wx:0, wy:0, planted:false, absorb:0, swingX:0, swingY:0 };
  let frame = 0;
  function posePool(cap, count) {
    const items = new Array(cap), owners = new Array(cap).fill(null);
    for (let i = 0; i < cap; ++i) {
      const p = items[i] = blankPose();
      if (count) {
        p.joints = new Array(count);
        for (let j = 0; j < count; ++j) p.joints[j] = Object.assign({}, joint);
      }
    }
    return { items, owners, cursor:0 };
  }
  const actors = posePool(2048, 4), titans = posePool(8, 2), stalkers = posePool(8, 6);

  function sync(p) {
    p.chassisRock = p.pitch;
    p.chassisRoll = p.roll;
    p.wheelSteer = p.steerAngle;
    p.turretAng = p.turretAngle;
    p.afterburner = p.exhaust;
    p.rotorPhase = p.rotorAngle;
    p.legIK = p.legs;
    p.windup = p.telegraph;
    return p;
  }

  function initPose(e, role) {
    const pool = e.tb === 'capital' ? titans : e.tb === 'jungle' ? stalkers : actors;
    const nSlots = pool.items.length;
    let slot = pool.cursor, oldest = -1;
    for (let i = 0; i < nSlots; ++i) {
      const candidate = pool.items[slot];
      if (!candidate.saved && (oldest < 0 || candidate.frame < pool.items[oldest].frame)) {
        oldest = slot;
        if (candidate.frame < frame - 2) break;
      }
      slot = (slot + 1) % nSlots;
    }
    // Never recycle a pending presentation transaction. Beyond capacity,
    // excess enemies keep their stock pose instead of displacing live actors.
    if (oldest < 0 || (role === 'enemy' && pool.items[oldest].frame === frame)) return null;
    slot = oldest;
    const p = pool.items[slot], old = pool.owners[slot];
    if (old && old._anim === p) old._anim = null;
    pool.cursor = (slot + 1) % nSlots;
    pool.owners[slot] = e;
    const joints = p.joints;
    Object.assign(p, defaults);
    p.joints = joints;
    if (pool !== actors || e.robo) {
      p.legs = joints;
      for (let i = 0; i < joints.length; ++i) Object.assign(joints[i], joint);
    }
    const x = num(e.x), y = num(e.y), id = ++order;
    let n = Math.imul(id, 0x9e3779b1) ^ Math.imul(x * 17 | 0, 73856093) ^ Math.imul(y * 17 | 0, 19349663);
    n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
    const seed = ((n ^ (n >>> 16)) >>> 0) * (TAU / 4294967296);
    const a = e.ang ?? e.hd ?? e.a ?? (e.dx != null ? atan2(num(e.dy), num(e.dx)) :
      role === 'enemy' || role === 'boss' ? atan2(-y, -x) : num(e.facing));
    const angle = num(a), aim = num(e.tur, num(e.gun, num(e.aaA, angle)));
    p.id = id; p.frame = frame; p.role = role; p.seed = p.stridePhase = seed;
    p.quadPhase = seed;
    p.kind = e.tb || e.k || e.type || role;
    p.x = p.prevX = p.trackX = p.trailX = p.shadowX = x;
    p.y = p.prevY = p.trackY = p.trailY = p.shadowY = y;
    p.angle = p.heading = p.prevAng = p.trailA = p.walkAngle = angle;
    p.aimAngle = p.turretAngle = p.turret2 = aim;
    p.lastCd = num(e.cd);
    p.alt = max(0, num(e.alt)); p.lastFS = e.fs; p.lastAtk = num(e.atk);
    e._anim = p;
    if (role === 'plane') planePath(e, p);
    return sync(p);
  }

  function pose(e, role) {
    if (!e) return null;
    const p = e._anim;
    if (p?.saved) return p;
    if (!p || (e.tb && p.kind !== e.tb) || (!e.tb && !!e.robo !== (p.legs.length === 4)))
      return initPose(e, role || classify(e));
    p.frame = frame;
    return p;
  }
  function getPose(e) { return pose(e); }
  function getSoldierPose(e) { return pose(e, 'soldier'); }
  function getUnitPose(e) { return pose(e, 'unit'); }
  function getEnemyPose(e) { return pose(e, e?.tb ? 'boss' : 'enemy'); }
  function getSkyPose(e) { return pose(e, e?.tb ? 'boss' : 'sky'); }
  function getJetPose(e) { return pose(e, 'jet'); }
  function getPlanePose(e) { return pose(e, 'plane'); }
  function getBossPose(e) { return pose(e, 'boss'); }
  function getGunPose() { return pose(api.G?.gun, 'gun'); }
  function getEmplacementPose(u) { return pose(u, 'unit'); }
  function getCrewPose(c) { return pose(c, 'crew'); }

  function sample(e, p, x, y, a, dt) {
    x = num(x); y = num(y); a = num(a);
    const dx = x - p.prevX, dy = y - p.prevY, dist = sqrt(dx * dx + dy * dy);
    const reset = !Number.isFinite(dist) || dist > 64 + dt * 900 || dt <= 0;
    const inv = reset ? 0 : 1 / dt;
    const old = p.speed;
    p.x = p.prevX = x; p.y = p.prevY = y;
    p.vx = reset ? 0 : dx * inv; p.vy = reset ? 0 : dy * inv;
    p.dist = reset ? 0 : dist;
    p.odo += p.dist;
    p.speed = p.dist * inv;
    p.acceleration = clamp((p.speed - old) * inv, -450, 450);
    p.turnRate = clamp(wrapAngle(a - p.prevAng) * inv, -12, 12);
    p.angle = p.heading = p.prevAng = a;
    if (reset) p.trail = p.trackReady = p.feetReady = false;
    const hot = e.fl === true || (Number.isFinite(e.fl) && e.fl > 0 && time >= e.fl && time - e.fl < 0.18);
    p.fired = dt > 0 && ((hot && p.lastFl !== e.fl) || (e.atk > p.lastAtk && e.atk > 0 && !e.moving));
    p.firing = p.fired || (hot && (e.fl === true || time - e.fl < 0.06));
    p.lastFl = e.fl === true || Number.isFinite(e.fl) ? e.fl : undefined;
    p.lastAtk = num(e.atk);
  }


  // Mask modes are 0 for a live field, 1 for a pinned pose and 2 for our clock.
  // Keep all timing and seal state cosmetic, including when the caller drives it.
  function applyMask(p, state, value) {
    const sealed = state === true || state === 'masked' || state === 'on' ||
      state === 'sealed' || state === 'protected' || state === 'ready';
    const fitting = state === 'donning' || state === 'masking' || state === 'fitting' || state === 'puttingOn';
    const u = sealed ? 1 : fitting ? sat(num(value)) : 0;
    p.masked = u >= 1;
    p.maskProgress = u;
    p.maskState = p.masked ? 'masked' : fitting ? 'donning' : 'off';
    p.maskPhase = u < 0.18 ? 0 : u < 0.45 ? 1 : u < 0.8 ? 2 : 3;
    // Startle and sling, collect the pouch, seat the lenses and pull both
    // straps back, then squeeze the seal before returning to the grips.
    p.maskLift = smooth(0.32, 0.64, u);
    p.maskFit = smooth(0.52, 0.78, u);
    p.sling = smooth(0, 0.18, u) * (1 - smooth(0.8, 1, u));
    p.seal = sin(PI * smooth(0.79, 0.97, u));
    p.flinch = sin(PI * smooth(0, 0.21, u)) * motion;
    p.maskX = mix(-3.8, 3.35, p.maskLift) + sin(PI * p.maskLift) * 1.4 - p.seal * 0.45;
    p.maskY = mix(4, 0, p.maskLift);
    if (p.masked) p.pose = 'masked';
    else if (fitting) p.pose = 'masking';
    else if (p.pose === 'masking' || p.pose === 'masked') p.pose = 'idle';
    hands(p);
  }

  function hands(p) {
    const m = p.maskProgress;
    const reach = smooth(0.12, 0.32, m) * (1 - smooth(0.9, 1, m));
    const strap = smooth(0.58, 0.74, m) * (1 - smooth(0.74, 0.84, m));
    const reload = sin(PI * p.reload);
    const mx = p.maskX - 5.2 * strap, spread = 1.4 + 1.1 * p.maskLift + strap * 1.8 - p.seal * 0.56;
    p.handLX = mix(7.6 - p.kick - 4 * reload, mx, reach);
    p.handLY = mix(0.35 - p.rise + 2.6 * reload - p.sling * 2, p.maskY - spread, reach);
    p.handRX = mix(3.1 - p.kick, mx, reach);
    p.handRY = mix(2.1 + p.sling * 1.5, p.maskY + spread, reach);
  }

  function setMaskState(e, state, progress) {
    const p = pose(e);
    if (!p) return null;
    p.sourceState = e.maskState; p.sourceMasked = e.masked;
    p.sourceProgress = optional(e.maskProgress); p.sourceTimer = optional(e.maskT);
    p.maskMode = state === 'auto' ? 0 : 1;
    applyMask(p, state, progress);
    return p;
  }

  function triggerGasMask(e, duration = 2) {
    const p = setMaskState(e, 'donning', 0);
    if (!p) return null;
    p.maskDuration = duration > 0 ? num(duration, 2) : 2;
    p.maskMode = 2;
    return p;
  }

  function maskTick(e, p, dt) {
    // An explicit drive wins until a hazard publishes a new field value.
    const progress = optional(e.maskProgress), timer = optional(e.maskT);
    if (p.maskMode && (e.maskState !== p.sourceState || e.masked !== p.sourceMasked ||
      progress !== p.sourceProgress || timer !== p.sourceTimer)) p.maskMode = 0;
    if (p.maskMode === 2) {
      const value = p.maskProgress + dt / p.maskDuration;
      applyMask(p, 'donning', value > 1 - 1e-9 ? 1 : value);
      if (p.masked) p.maskMode = 1;
    } else if (!p.maskMode) {
      const t = timer ?? 0, d = num(e.maskDur) > 0 ? e.maskDur : 2;
      // A timer may be elapsed (starts near zero) or remaining (starts at duration).
      if (timer != null && (p.maskTimer == null || (t > 0 && !p.maskTimer))) p.countDown = t > d / 2;
      p.maskTimer = timer;
      const m = progress ?? (p.countDown ? 1 - t / d : t / d);
      const active = t > 0 || progress > 0 || (p.countDown && t === 0 && timer != null);
      const state = e.masked ? 'masked' : active && (!e.maskState || e.maskState === 'none')
        ? 'donning' : e.maskState;
      applyMask(p, state, m);
    } else {
      p.pose = p.masked ? 'masked' : p.maskState === 'donning' ? 'masking' : p.pose;
      hands(p);
    }
  }

  // Cache the world point of each heel through stance, including while the
  // torso pivots. During swing the toe clears the ground and passes the hip.
  function stepFoot(p, side, distance, stride, dustStep, heavy, layer) {
    const left = side < 0, stance = stride === 13 ? 0.44 : heavy ? 0.67 : 0.58;
    const u = (p.stridePhase / TAU + (left ? 0 : 0.5)) % 1, swing = u >= stance;
    const c = cos(p.walkAngle), s = sin(p.walkAngle);
    const t = smooth(stance, 1, u), lift = sin(PI * t);
    const lock = !swing && (!p.feetReady || u * stride < distance);
    let x = left ? p.footLX : p.footRX, y = left ? p.footLY : p.footRY;
    const reach = stride * (0.5 * stance - u + t) - 1.25;
    const off = side * (3.9 + lift * 0.86);
    if (lock || swing || !p.feetReady) {
      x = p.prevX + c * reach - s * off;
      y = p.prevY + s * reach + c * off;
    }
    if (left) { p.footLX = x; p.footLY = y; p.leftLift = lift; }
    else { p.footRX = x; p.footRY = y; p.rightLift = lift; }
    if (lock && dustStep && p.feetReady && p.dustT <= 0) {
      p.dustT = (stride === 13 ? 0.049 : 0.085) / fxQuality;
      puff('step', x, y, -c * 12, -s * 12 - 3, heavy ? 2.4 : 1.45, heavy ? 0.34 : 0.25, dust, 0.46, layer);
      if (fxQuality > 0.72) puff('step', x, y, -c * 21 - s * side * 9, -s * 21 + c * side * 9, 0.83, 0.19, dust, 0.64, layer);
    }
  }

  function casing(p, x, y, a, back, lateral, size) {
    if (reduced) return;
    const c = cos(a), s = sin(a), q = sin(p.seed + time * 39 + lateral);
    const f = puff('brass', x, y, -c * back - s * lateral, -s * back + c * lateral,
      size, 0.62 + 0.12 * size, '#efb442', 1);
    if (!f) return;
    f.owner = p.id; f.z = size; f.vz = 20 + size * 4 + q * 5;
    f.spin = (lateral < 0 ? -1 : 1) * (31 + q * 9) / sqrt(size);
    p.brass = f.life;
  }

  function eject(p) {
    const a = p.angle, c = cos(a), s = sin(a), q = sin(p.seed + time * 31);
    casing(p, p.x + p.leanX + 4 * c - s * 2, p.y + p.leanY + 4 * s + c * 2, a, 9 + q * 7, 34 + 6 * q, 1.25);
  }

  function shockVent(x, y, vx, vy, size, life, color, layer) {
    const f = puff('vent', x, y, vx, vy, size, life, color, reduced ? 0.28 : 0.92, layer);
    if (f) { f.rim = true; f.r = size * 0.34; }
  }

  function sparks(x, y, a, n, layer) {
    if (reduced) return;
    const count = Math.ceil(n * fxQuality);
    for (let i = 0; i < count; ++i) {
      const q = a + 1.17 * sin(2.3 * i + time * 11), v = 38 + 27 * cos(i * 4 + time * 8);
      const f = puff('spark', x, y, cos(q) * v, sin(q) * v - 19, i ? 0.82 : 1.2,
        0.24 + 0.07 * sin(q), i & 1 ? '#ffbf56' : '#c5faff', 0.95, layer);
      if (f) f.gravity = 162;
    }
  }

  function backblast(p, a, offset, layer) {
    const big = layer === UNIT, c = cos(a), s = sin(a);
    const x = p.x - c * offset, y = p.y - s * offset, size = big ? 6 : 3;
    if (big) ring(x, y, 25, 0.95, waterAt(x, y), 'blast', 0.46, UNIT);
    puff('vent', x, y, -c * 85, -s * 85, size, 0.17, '#ff832d', reduced ? 0.27 : 0.93, layer);
    const n = reduced ? 1 : Math.ceil((big ? 5 : 3) * fxQuality);
    for (let i = 0; i < n; ++i) {
      const v = 19 + i * 11, drift = 14 * sin(p.seed + 2.4 * i);
      puff('smoke', x - 2 * i * c, y - 2 * i * s, -v * c - drift * s, -v * s + drift * c - 10,
        size * (0.87 + i * 0.14), 0.78 - i * 0.065, i & 1 ? '#a6a29c' : '#e4dfd5', reduced ? 0.2 : 0.52, layer);
    }
    if (!reduced) {
      puff('vent', x, y, -c * 51, -s * 51, size * 0.62, 0.13, '#ffe78e', 1, layer);
      sparks(x - c * 5, y - s * 5, a + PI, big ? 5 : 3, layer);
    }
  }

  function infantryFire(e, p) {
    if (e.type === 'rpg' || e.type === 'manpads') backblast(p, p.angle, radius(e) * 0.94, ENEMY);
    else if (e.type === 'mortar') {
      const tip = radius(e) / 6 * (e.robo ? -2.6 : customTroops ? 13.31 : 12);
      const x = p.x + cos(p.angle) * tip, y = p.y + sin(p.angle) * tip;
      shockVent(x, y, 0, -22, 5.4, 0.37, '#f3fbff', ENEMY);
      puff('smoke', x, y, 4, -16, 3.4, 0.65, '#e0e6e8', reduced ? 0.17 : 0.46, ENEMY);
    }
  }

  function infantry(e, p, dt, friendly) {
    p.veh = false;
    const a = friendly ? num(e.ang, num(e.facing)) : groundHeading(e);
    const shield = !friendly && e.el === 'shd' && e.shd !== 0;
    const heavy = shield || e.type === 'brute', runner = e.type === 'runner';
    const ranged = !friendly && (e.type === 'shooter' || e.type === 'rpg' || e.type === 'manpads' || e.type === 'mortar');
    const stride = runner ? 13 : heavy ? 21 : 17;
    sample(e, p, num(e.x), num(e.y), a, dt);
    // Stand-off crews also reset atk on setup. Only their actual shot sets fl.
    if (e.stand && p.moving && !e.moving && e.fl !== time) p.fired = p.firing = false;
    const k = decay(13, dt);
    // Velocity hints affect lean/start anticipation only. Boot travel always
    // comes from measured displacement, including slow, knockback and wire.
    if (friendly && !p.dist) {
      p.vx = num(e.vx); p.vy = num(e.vy);
    }
    const speed = sqrt(p.vx * p.vx + p.vy * p.vy);
    if (friendly) p.speed = speed;
    const airborne = e.chute > 0;
    p.moving = !airborne && (p.dist > 0.0001 || (friendly && !!e.moving));
    if (p.moving) p.stridePhase = (p.stridePhase + p.dist * TAU / stride) % TAU;
    if (speed > 0.1) p.walkAngle = atan2(p.vy, p.vx);
    p.dustT -= dt;
    const seen = friendly || (!e._cull && visible(e));
    if (!friendly && !seen) {
      // Off-screen / fog-culled enemy: keep stride & pose synced with zero wasted micro-trig.
      p.drive = mix(p.drive, p.moving ? 0.7 : 0, k);
      p.aimAngle = p.angle;
      p.lastFlash = max(0, num(e.flash));
      p.pose = p.moving ? (runner || speed > 38 ? 'run' : 'walk') : 'idle';
      sync(p);
      return;
    }
    if (p.dist > 0 && !airborne) {
      const wantDust = (runner || heavy || (speed > 55 && crowd > 0.5)) && !reduced && seen && p.dustT <= 0 && !waterAt(p.x, p.y);
      if (friendly || wantDust) {
        const layer = friendly ? UNIT : ENEMY;
        stepFoot(p, -1, p.dist, stride, wantDust, heavy, layer);
        stepFoot(p, 1, p.dist, stride, wantDust, heavy, layer);
        p.feetReady = true;
      }
    } else if (!p.moving && p.drive < 0.03) p.feetReady = false;
    p.drive = mix(p.drive, p.moving ? sat(0.45 + speed / 70) : 0, k);
    p.step = sin(p.stridePhase) * p.drive;
    p.brass = max(0, p.brass - dt);
    const idle = (1 - p.drive) * motion;
    p.breath = (0.84 * sin(time * 2.55 + p.seed) + 0.16 * sin(time * 4.9 + p.seed * 2)) * idle;
    p.leanAmt = runner ? 1.45 : heavy ? 0.77 : 1;
    const lean = p.leanAmt * motion;
    p.leanX = mix(p.leanX, clamp(p.vx * 0.027, -1.7, 1.7) * lean, k);
    p.leanY = mix(p.leanY, clamp(p.vy * 0.027, -1.7, 1.7) * lean, k);
    p.station = e.station ?? null; p.duty = e.duty ?? null;
    p.duck = mix(p.duck, e.ducking ? 1 : sat(num(e.duck)), k);
    p.cheer = mix(p.cheer, e.celebrating ? 1 : sat(num(e.celebrate)), k);
    p.quiet += dt;
    if (p.fired) {
      p.shots = p.quiet > 1.3 ? 1 : p.shots + 1;
      p.quiet = p.reload = 0;
      p.recoil = 1;
    } else {
      p.recoil *= exp(-16 * dt);
      if (p.reload > 0) {
        p.reload += dt / 0.49;
        if (p.reload >= 1) p.reload = 0;
      } else if (p.shots >= 3 && p.quiet > 0.16 && (e.cd <= 0 || e.cd > 0.24 || p.quiet > 0.36)) {
        p.reload = 0.001;
        p.shots = 0;
      }
    }
    const struck = e.flash > 0 && e.flash > p.lastFlash;
    if (struck) p.stagger = 1;
    else p.stagger *= exp(-12 * dt);
    p.lastFlash = max(0, num(e.flash));
    p.kick = p.recoil * 1.75 * motion;
    p.rise = p.recoil * 0.8 * motion;
    const bracing = shield && e.flash > 0;
    p.shieldBrace = mix(p.shieldBrace, bracing ? 1 : 0, decay(bracing ? 49 : 7, dt));
    p.deflect = struck && shield ? 1 : max(0, p.deflect - dt * 3.8);
    p.stance = mix(p.stance, ranged && !airborne && (!p.moving || p.firing) ? 1 : 0, k);
    p.crouch = max(p.stance, p.duck);
    const hit = p.stagger * (shield ? 0.78 : 2.6) * motion;
    const dir = atan2(p.y, p.x) + sin(p.seed * 2.3) * 0.32;
    p.x += cos(dir) * hit;
    p.y += sin(dir) * hit;
    const target = e.tgt;
    const aiming = target && !target.dead && validNumber(target.x) && validNumber(target.y);
    const aim = aiming ? atan2(target.y - p.prevY, target.x - p.prevX)
      : friendly && !p.firing && p.quiet > 0.34 ? num(e.facing, a) : num(e.face, a);
    p.aimAngle = dampAngle(p.aimAngle, aim, p.firing ? 65 : aiming ? 19 : 13, dt);
    const twist = p.step * (heavy ? 0.176 : aiming || p.firing ? 0.038 : 0.104);
    const scan = aiming || p.quiet < 0.5 || airborne ? 0 : idle * (1 - p.crouch) *
      (sin(p.seed + time * 0.83) * 0.068 + sin(time * 0.39 + p.seed * 2.7) * 0.047);
    p.sway = scan - twist * motion;
    p.angle = p.aimAngle + p.sway + hit * 0.055 * sin(p.seed * 3);
    p.barrelRecoil = p.recoil;
    p.scaleX = 1 - p.crouch * 0.2;
    p.scaleY = 1 - p.crouch * 0.11;
    if (!friendly && !airborne) {
      const brace = p.shieldBrace * motion * 1.35 - (ranged ? p.kick : 0);
      p.x += p.leanX + cos(p.angle) * brace;
      p.y += p.leanY + sin(p.angle) * brace + (heavy ? abs(p.step) * 0.8 * motion : 0);
      if (dt && (struck && shield || p.fired && ranged) && seen) {
        if (struck && shield) {
          const front = radius(e) + 5;
          sparks(p.x + cos(p.angle) * front, p.y + sin(p.angle) * front, p.angle, 6, ENEMY);
        }
        if (p.fired) infantryFire(e, p);
      }
    }
    p.pose = p.reload ? 'reload' : hit > 0.35 ? 'stagger' : p.duck > 0.5 ? 'duck' :
      p.cheer > 0.5 ? 'celebrate' : p.moving ? runner || speed > 38 ? 'run' : 'walk' : aiming || p.firing ? 'aim' : 'idle';
    if (friendly || e.maskState != null || e.masked || e.maskT != null || p.maskMode || p.masked) maskTick(e, p, dt);
    if (friendly && p.fired && !reduced && quality >= 0.55 && num(api.AQ?.lv) < 2 && (e.main || crowd >= 0.45)) eject(p);
    sync(p);
  }

  function chuteTick(e, p, dt) {
    const land = max(0, num(e.landT)), r = radius(e);
    if (e.chute > 0) {
      const height = sat(num(e.chute) / max(0.01, num(e.chuteMax, 2.1)));
      const phase = time * 2.85 + p.seed, swing = motion * smooth(0, 0.38, height);
      p.chuteSway = r * 0.75 * sin(phase) * swing;
      p.chuteRoll = (0.18 * sin(phase - 0.48) + 0.046 * sin(phase * 2)) * swing;
      p.canopyBillow = 1 + (0.039 * sin(phase * 2.4) + 0.018 * cos(phase * 4.1)) * swing;
      p.wasChute = true; p.lastLand = p.landRoll = 0; p.feetReady = false;
      p.pose = 'descent';
      return;
    }
    if (p.wasChute || (land > 0 && !p.lastLand)) {
      p.wasChute = false; p.landRoll = 1;
      p.chuteSway = p.chuteRoll = p.canopyBillow = 0;
      if (visible(e)) {
        ring(p.prevX, p.prevY, r * 2.4, 0.96, waterAt(p.prevX, p.prevY), 'step', 0.46, ENEMY);
        scatter(p.prevX, p.prevY, r * 1.48, 8, p.seed, 0.64, ENEMY);
      }
    } else p.landRoll = max(0, p.landRoll - dt / 0.52);
    p.lastLand = land;
    if (p.landRoll > 0) {
      const tuck = smooth(0, 0.86, p.landRoll), roll = sin(PI * p.landRoll) * motion;
      p.crouch = max(p.crouch, tuck);
      p.scaleX = 1 - p.crouch * 0.28; p.scaleY = 1 - p.crouch * 0.15;
      p.x += cos(p.angle) * roll * r * 0.42;
      p.y += sin(p.angle) * roll * r * 0.42;
      p.angle += roll * 0.53 * (p.seed < PI ? -1 : 1);
      p.pose = 'landing';
    }
  }

  // Keep references across keepAlive(), not indices into a compacted list.
  const infantryBefore = new Array(1024);
  let watched = 0;
  function collectFalls() {
    for (let i = 0; i < watched; ++i) {
      const e = infantryBefore[i];
      infantryBefore[i] = null;
      if (!e.dead || e.rout || !falls.limit || e._anim?.fell || !visible(e)) continue;
      const p = getEnemyPose(e);
      if (!p) continue;
      p.fell = true;
      const f = reserve(falls, 0.59, 0.95, e.col || '#857655');
      f.x = f.x0 = num(e.x); f.y = f.y0 = num(e.y);
      f.angle = f.a = p.angle;
      f.dir = atan2(f.y, f.x) + sin(p.seed) * 0.46;
      f.spin = (sin(p.seed * 4) < 0 ? -1 : 1) * (2.1 + abs(sin(p.seed)) * 2.2);
      f.lift = 0; f.r = radius(e); f.hit = false;
    }
    watched = 0;
  }

  // Integrate a raised-cosine heading slope. Offset, slope and curvature
  // all reach zero at both edges of the 16-bomb release corridor.
  function planePath(e, p) {
    const a = atan2(num(e.dy), num(e.dx, 1)), c = cos(a), s = sin(a);
    const z = -800 + 500 * clamp(num(e.t), 0, 3.5), enter = z < 0, length = enter ? 610 : 760;
    const u = sat((abs(z) - 190) / length), q = PI * u;
    const h = (enter ? 254 : -516) * (p.seed < PI ? 1 : -1) * (reduced ? 0.25 : 1);
    const lateral = h * (u - sin(q) / PI), slope = (enter ? -1 : 1) * h * (1 - cos(q)) / length;
    const norm = 1 + slope * slope, bend = PI * h * sin(q) / (length * length * norm);
    p.x = num(e.x) + c * z - s * lateral;
    p.y = num(e.y) + s * z + c * lateral;
    p.heading = p.angle = a + Math.atan(slope);
    p.turnRate = bend * 500;
    p.bank = p.roll = clamp(bend * 432, -1, 1);
    p.alt = 1 + (enter ? 0.56 : 1.65) * u * u * (2 - u) * motion;
    p.pitch = (enter ? -0.22 : 0.48) * u * (4 - 3 * u) * motion;
    p.scaleX = 1 - p.pitch * p.pitch * 0.21;
    p.scaleY = cos(p.bank * 0.98);
    const swept = api.tierOf && api.tierOf('air') >= 2;
    p.span = swept ? 30 : 35; p.tip = swept ? -11 : 2;
    p.shadowX = p.x + 34 * p.alt; p.shadowY = p.y + 34 * p.alt;
    p.throttle = 0.71 + 0.29 * smooth(-220, 258, z);
    p.exhaust = p.throttle * (1 + motion * 0.085 * sin(time * 51 + p.seed));
    p.vx = (c - s * slope) * 500; p.vy = (s + c * slope) * 500;
    p.speed = 500 * sqrt(norm);
    p.load = sat(0.22 + abs(p.bank) * 0.84);
    wingLight(p);
    sync(p);
  }

  function wingLight(p) {
    // A signed sun angle moves a narrow highlight along the rising wing.
    // Both sides fade through level flight instead of flipping at bank = 0.
    p.sweep = sat(0.48 + 0.38 * p.bank + 0.23 * sin(p.angle - 0.84 + time * 2.45 + p.seed) * motion);
    const shine = sin(PI * p.sweep);
    p.glint = sat((0.23 + abs(p.bank) * 0.86) * shine * shine * motion);
  }

  function ribbon(p, dt, active, strength, kind = 'vortex') {
    if (!dt) return;
    if (!active || !trails.limit) { p.trail = false; return; }
    const hover = kind === 'wake';
    const c = cos(p.angle), s = sin(p.angle), w = p.span * p.scaleY;
    const x = p.x + c * p.tip * p.scaleX, y = p.y + s * p.tip * p.scaleX;
    p.trailPower = mix(p.trailPower, sat(strength), decay(14, dt));
    const dx = x - p.trailX, dy = y - p.trailY;
    p.trailT += dt;
    if (p.trail && dx * dx + dy * dy < 25000) {
      const cadence = hover ? 0.08 : 0.048 - 0.024 * p.load;
      if (p.trailT < cadence / fxQuality || dx * dx + dy * dy < 0.25) return;
      const ox = sin(p.trailA) * p.trailW, oy = cos(p.trailA) * p.trailW;
      for (let side = -1; side <= 1; side += 2) {
        const f = reserve(trails, hover ? 1.32 : 0.53 + 0.48 * p.trailPower, p.trailPower * (reduced ? 0.22 : 1),
          hover ? waterAt(x, y) ? '#dffbff' : dust : '#d9f2ff');
        f.kind = kind; f.alt = p.alt;
        f.w = hover ? 3.6 * p.scale : 0.72 + p.trailPower * 2.08 + 0.56 * abs(p.bank);
        f.x1 = p.trailX - side * ox; f.y1 = p.trailY + side * oy;
        f.x2 = x - side * s * w; f.y2 = y + side * c * w;
      }
    }
    p.trailX = x; p.trailY = y; p.trailA = p.angle;
    p.trailW = w; p.trail = true; p.trailT = 0;
  }

  function downwash(p, dt, intensity, r, hover) {
    p.downwash = sat(intensity);
    if (!dt) return;
    p.washT -= dt;
    if (intensity <= 0.25 || p.washT > 0) return;
    const water = waterAt(p.x, p.y);
    p.washT = (0.2 - 0.075 * intensity) / fxQuality * (reduced ? 2 : 1);
    ring(p.x, p.y, r * (1 + 0.45 * intensity), intensity, water, hover ? 'skirt' : 'rotor', 0.92);
    const n = reduced ? 0 : Math.ceil(fxQuality * (hover ? 4 : 3));
    for (let i = 0; i < n; ++i) {
      const a = hover ? p.angle + PI + sin(i * 4 + time * 6) * 0.56 : time * 3 + i * TAU / n;
      const c = cos(a), s = sin(a);
      const spin = (i & 1 ? -0.46 : 0.46) * r;
      puff('spray', p.x + c * r * 0.68, p.y + s * r * 0.68,
        c * r * 0.75 - s * spin, s * r * 0.75 + c * spin, r * 0.13, 0.68,
        water ? '#e7fbff' : dust, 0.37 * intensity);
    }
  }


  function runway(p, fs, a, speed, alt, dt) {
    p.touchdown = max(0, p.touchdown - dt);
    const roll = fs === 'rollout' && alt <= 0.001;
    if (!roll || !dt) { p.skidT = 0; p.trackReady = false; return; }
    const c = cos(a), s = sin(a), x = p.x - 7 * c, y = p.y - 7 * s;
    if (p.lastFS !== 'rollout' || p.alt > 0) {
      p.pitchV -= 7.4 * motion; p.bounceV = -36 * motion;
      p.touchdown = 0.48; p.skidT = 0.63;
      p.trackX = x; p.trackY = y; p.trackReady = true;
      for (let side = -1; side <= 1; side += 2) {
        const wx = x - side * 6 * s, wy = y + side * 6 * c;
        puff('tire', wx, wy, -23 * c - side * s * 11, -23 * s + side * c * 11 - 4,
          5.5, 0.86, '#e3e4e4', reduced ? 0.17 : 0.69);
        if (!reduced) puff('tire', wx, wy, -42 * c - side * s * 17, -42 * s + side * c * 17,
          3.6, 0.52, '#aeb4ba', 0.74);
      }
    }
    if (p.skidT > 0 && p.trackReady && tracks.limit && speed > 15) {
      const dx = x - p.trackX, dy = y - p.trackY;
      if (dx * dx + dy * dy > 6) {
        const f = reserve(tracks, 14, 0.62 * sat(p.skidT * 2.3), '#17191d');
        f.kind = 'skid'; f.x1 = p.trackX; f.y1 = p.trackY; f.x2 = x; f.y2 = y;
        f.px = f.nx = -s; f.py = f.ny = c; f.w = 1.86; f.sep = 12;
        p.trackX = x; p.trackY = y;
      }
    }
    p.skidT = max(0, p.skidT - dt);
  }

  function aircraft(e, role, dt) {
    const p = pose(e, role);
    let a = heading(e), x = num(e.x), y = num(e.y);
    const cap = role === 'cap', trans = role === 'transport', enemy = role === 'sky' || role === 'boss';
    const heli = rotor(e), jet = role === 'jet', type = e.type;
    if (trans || cap) {
      a = num(e.a);
      const z = trans ? 150 * num(e.t) - num(e.S0) : 800 * num(e.t) - 950;
      x = cos(a) * z - sin(a) * num(e.o);
      y = sin(a) * z + cos(a) * num(e.o);
    } else if (role === 'pass') {
      a = atan2(num(e.dy), num(e.dx, 1));
      const z = 700 * num(e.t, 900 / 700) - 900;
      x += z * cos(a); y += z * sin(a);
    }
    sample(e, p, x, y, a, dt);
    const speed = max(0, p.speed || num(e.spd));
    const alt = max(0, num(e.alt, trans ? 90 : 1)), airborne = sat(alt);
    const seen = enemy ? visible(e) : !trans || e.t >= 0;
    const dive = e.fs === 'strafe' || e.leg === 'in' || e.dive || e.burst > 0 || p.firing;
    const boost = e.fs === 'dog' || dive || e.fs === 'climb' || e.fs === 'roll';
    const dash = sat((num(e.tbS?.dashT) - time) / 2.5);
    p.dash = dash;
    const side = -p.vx * sin(a) + p.vy * cos(a);
    const thrust = p.vx * cos(a) + p.vy * sin(a);
    const tilt = p.turnRate * (e.tb ? 1.75 : heli ? 0.36 : 0.56) + (heli ? side / 97 : 0);
    const banking = clamp(tilt + (num(e.dir) || 1) * sin(dash * PI) * 1.35, -1, 1);
    springDamped(p, 'roll', 'rollV', banking * airborne * motion, heli ? 13 : 15, 0.76, dt);
    p.bank = p.roll = clamp(p.roll, -1, 1);
    let pitch = dive ? -0.25 : clamp(p.acceleration * 0.00048, -0.12, 0.12);
    p.scale = e.tb ? bossScale(e) : enemy && api.craftK ? clamp(num(api.craftK(e), 1), 0.05, 30) : 1;
    p.downwash = 0;
    if (heli) {
      p.spin = sat(num(e.spin, e.fs === 'parked' ? 0 : 1));
      p.rotorAngle = num(e.rot, time * 26 + (e.tb ? 0 : num(e.wob)));
      const hover = (e.fs === 'parked' ? 0 : p.spin * airborne);
      const q = time + p.seed, k = decay(6, dt), sway = hover * motion * (1 - 0.7 * sat(speed / 95));
      p.driftX = mix(p.driftX, (sin(q * 1.84) + 0.41 * sin(q * 5.2)) * 1.42 * sway, k);
      p.driftY = mix(p.driftY, (cos(q * 1.56) + 0.38 * sin(q * 4.7)) * 1.59 * sway, k);
      p.x += p.driftX; p.y += p.driftY;
      // The low-pass velocity is still moving forward as the craft arrests.
      // This creates a short flare even when the sim stops in a single tick.
      p.brake = mix(p.brake, clamp((p.forward - thrust) / 74, -1, 1), decay(16, dt));
      p.forward = mix(p.forward, thrust, decay(4.4, dt));
      pitch = hover * clamp(-thrust / 221 + p.brake * 0.72 - (dive ? 0.13 : 0)
        + 0.04 * sin(q * 3.8) + (e.fs === 'descend' ? 0.13 : 0), -0.68, 0.51);
      p.rotorRadius = e.tb ? 31 * p.scale : enemy ? 20 * p.scale : 34 * (0.84 + 0.16 * airborne);
      p.turretAngle = dampAngle(p.turretAngle, num(e.gun, a), 10, dt);
      if (seen) downwash(p, dt, p.spin, p.rotorRadius, false);
    } else if (jet) {
      runway(p, e.fs, a, speed, alt, dt);
      if (e.fs === 'roll') pitch = 0.34 * smooth(96, 165, speed);
      else if (e.fs === 'climb') pitch = 0.34 * (1 - smooth(0.45, 1, alt));
      else if (e.fs === 'final') pitch = -0.11 + 0.43 * (1 - smooth(0, 0.29, alt));
      else if (e.fs === 'rollout') pitch = -0.14 * sat(speed / 120);
      else if (!airborne) pitch = 0;
      springDamped(p, 'bounce', 'bounceV', 0, 31, 0.43, dt);
      p.y -= p.bounce;
    }
    p.alt = alt; p.lastFS = e.fs;
    springDamped(p, 'pitch', 'pitchV', pitch * motion, jet && p.touchdown ? 25 : 16, 0.71, dt);
    p.scaleX = 1 - 0.23 * p.pitch * p.pitch;
    p.scaleY = cos(p.bank * (heli ? 0.71 : 0.99)) * (1 + p.bounce * 0.065);
    p.angle = a + (heli ? p.bank * 0.112 : e.tb ? p.bank * 0.072 : 0);
    const throttle = heli ? p.spin : boost ? 1 : sat(num(e.thr, airborne * (0.38 + speed / 600)));
    p.throttle = mix(p.throttle, throttle, decay(boost ? 14 : 9, dt));
    p.exhaust = p.throttle * (1 + motion * (sin(time * 46 + p.seed) * 0.094 + sin(time * 71) * 0.05));
    p.shadowX = p.x + (enemy || trans ? alt * 0.55 : heli ? 20 * airborne : 3 + 37 * airborne);
    p.shadowY = p.y + (enemy || trans ? alt * 0.7 : heli ? 24 * airborne : 4 + 41 * airborne);
    wingLight(p);
    if (!heli && type !== 'drone') {
      p.span = trans ? 49.5 : cap ? 24 : role === 'gunship' ? 70 :
        !enemy ? 23.1 + 4.4 * airborne : p.scale * (e.tb ? 60 : type === 'heavybomber' ? 46 :
          type === 'airboss' ? 56 : type === 'uav' ? 20 : type === 'efighter' ? 13.6 : 16);
      p.tip = trans ? 5 : role === 'gunship' ? -8 : !enemy ? -11 :
        p.scale * (type === 'heavybomber' ? -19 : type === 'airboss' || type === 'uav' ? -2 : -7);
      const fast = sat(speed / (enemy ? 164 : 245));
      p.load = sat(0.14 * fast + abs(p.bank) * (0.57 + 0.44 * fast) + (boost ? 0.38 : 0));
      const strength = sat(0.09 + fast * 0.23 + p.load * 0.52 + (boost || cap ? 0.1 : 0));
      ribbon(p, dt, seen && alt > 0.12 && (speed > 18 || cap || trans), strength);
    }
    if (e.tb) boss(e, p, dt, seen);
    return sync(p);
  }

  // Sample the tumbling hull itself, including friendly crash records. The
  // smoke ribbon remains in world space after the sim removes the wreck.
  function wreck(e, dt) {
    const p = pose(e, 'wreck'), a = heading(e), r = radius(e, e.k === 'gunship' ? 33 : 17);
    sample(e, p, num(e.x), num(e.y), a, dt);
    const u = sat(num(e.t) / max(0.01, num(e.dur, 1)));
    p.alt = max(0, num(e.alt)); p.progress = u;
    p.bank = p.roll = sin(a * 2 + u * 8) * 0.87 * motion;
    p.pitch = -u * 0.69 * motion; p.scaleY = cos(p.bank); p.scaleX = cos(p.pitch);
    p.shadowX = p.x + p.alt * 0.55; p.shadowY = p.y + p.alt * 0.7;
    sync(p);
    if (!dt || !wreckTrails.limit || e.done) return;
    const q = p.seed + a + u * TAU * (num(e.spin) < 0 ? -2.7 : 2.7);
    const amp = r * (0.29 + 0.17 * u) * motion;
    const x = p.x - cos(a) * r * 0.38 + cos(q) * amp;
    const y = p.y - sin(a) * r * 0.38 + sin(q) * amp;
    p.trailT -= dt;
    if (p.trailT > 0) return;
    p.trailT = (reduced ? 0.12 : 0.033) / fxQuality;
    const f = reserve(wreckTrails, 1.06 + 0.29 * u, reduced ? 0.32 : 0.81, '#2a2729');
    f.x1 = p.trail ? p.trailX : p.x; f.y1 = p.trail ? p.trailY : p.y;
    f.x2 = p.trailX = x; f.y2 = p.trailY = y; p.trail = true;
    f.w = r * (0.28 + 0.11 * sin(q) + u * 0.19); f.heat = 0.73 + 0.26 * cos(q);
    if (!reduced) {
      puff('spark', x, y, cos(q) * 51, sin(q) * 51 - 19, r * 0.071, 0.37, '#ffba4c', 1, SKY);
      if (fxQuality > 0.6 && cos(q * 2) > 0) puff('flame', x, y, -cos(a) * 17, -24, r * 0.2, 0.24, '#ff5822', 0.83, SKY);
    }
  }

  // Project avoidance onto the visual route. Lane phase is a bounded lead/lag
  // in world units. No edits to pathfinding, slots, fuel, standoff or hitboxes.
  const traffic = new Array(256);
  const cell = (x, y) => ((x * 31) ^ (y * 113)) & 255;
  function planTraffic(list) {
    traffic.fill(null);
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (e.dead || e._cull || e.robo || e.lc || !vehicle(e)) continue;
      const p = getEnemyPose(e), key = cell(Math.floor(e.x / 48), Math.floor(e.y / 48));
      if (!p) continue;
      p.neighbor = traffic[key];
      traffic[key] = e;
    }
  }

  function convoy(e, p, list, dt) {
    if (list.length <= 1 && !p.lanePhase && !p.laneOffset) { p.speedScale = 1; return; }
    const patrol = !e.fs || e.fs === 'patrol', roaming = e.fs === 'roam';
    const active = (patrol || roaming) && !e.slot && !(e.stun > 0) && e.fuel !== 0;
    const c = cos(p.angle), s = sin(p.angle);
    let lateral = 0, phase = 0;
    for (let i = 0; active && i < list.length; ++i) {
      const o = list[i];
      if (o === e || !mobile(o.k) || o.dead || (!roaming && o.fs !== 'roam' && o.k !== e.k)) continue;
      const dx = num(o.x) - p.x, dy = num(o.y) - p.y, r2 = dx * dx + dy * dy;
      if (r2 >= 3600) continue;
      const ahead = dx * c + dy * s, cross = dy * c - dx * s;
      const weight = 1 - sqrt(r2) / 60;
      const oid = o._anim ? o._anim.id : getUnitPose(o).id;
      const sign = p.id < oid ? -1 : 1;
      phase += (abs(ahead) < 0.2 ? sign : ahead > 0 ? -1 : 1) * weight * 9;
      lateral += (abs(cross) < 1 ? sign : cross > 0 ? -1 : 1) * weight * 4.5;
    }
    const old = p.lanePhase;
    const cap = active ? 0.32 * p.dist : 21 * dt;
    p.lanePhase += clamp((clamp(phase, -8, 8) - old) * decay(active ? 2.2 : 6, dt), -cap, cap);
    p.speedScale = active && p.dist > 1e-6 ? 1 + (p.lanePhase - old) / p.dist : 1;
    p.laneOffset = mix(p.laneOffset, clamp(lateral, -4, 4), decay(3.4, dt));
    let dx = c * p.lanePhase - s * p.laneOffset, dy = s * p.lanePhase + c * p.laneOffset;
    if (patrol && api.laneHalf) {
      const h = num(api.laneHalf(e.k === 'truck' ? 0 : e.k === 'tank' ? 1 : 2));
      dx = clamp(dx, min(0, -h - 4 - p.x), max(0, h + 4 - p.x));
      dy = clamp(dy, min(0, -h - 4 - p.y), max(0, h + num(api.laneSouth?.()) + 4 - p.y));
    }
    const space = smooth(12, 23, max(abs(p.x), abs(p.y)) - wall);
    p.x += dx * space; p.y += dy * space;
  }

  function flank(e, p, dt, seen) {
    const x = p.x, y = p.y, d = sqrt(x * x + y * y);
    const gap = max(abs(x), abs(y)) - wall - num(e.r) - num(e.range);
    const room = min(gap, e.stand ? d - (sight + e.stand) : gap);
    const active = seen && !e.rout && !e.dep && !e.fsite && !e.vt && !(e.stun > 0) && e.pfF !== time && p.dist && d > 1;
    let avoid = 0;
    if (active && room > 0) {
      const cx = Math.floor(x / 48), cy = Math.floor(y / 48);
      for (let i = cx - 1; i <= cx + 1; ++i) for (let j = cy - 1; j <= cy + 1; ++j) {
        let o = traffic[cell(i, j)], budget = 12;
        while (o?._anim && budget-- > 0) {
          if (o !== e) {
            const dx = o.x - x, dy = o.y - y, r2 = dx * dx + dy * dy;
            if (r2 < 1936) {
              const cross = (dx * y - dy * x) / d;
              avoid += (abs(cross) < 1 ? p.id < o._anim.id ? 1 : -1 : cross < 0 ? 1 : -1) * (1 - sqrt(r2) / 44);
            }
          }
          o = o._anim.neighbor;
        }
      }
    }
    const sway = 4.6 * sin(p.odo * 0.024 + p.seed) + 5 * avoid;
    const old = p.laneOffset;
    const desired = active ? clamp(sway, -7, 7) * smooth(0, 23, room) : 0;
    p.laneOffset = mix(old, desired, decay(3.6, dt));
    p.lateral = mix(p.lateral, clamp((p.laneOffset - old) / max(0.5, p.dist), -0.17, 0.17), decay(8, dt));
    if (d < 1 || !p.laneOffset) return;
    // A small arc about the fort conserves range even at the fog boundary.
    const da = p.laneOffset / d, c = cos(da), s = sin(da);
    p.x = c * x + s * y; p.y = c * y - s * x;
    p.angle += p.lateral * motion;
  }

  function layTracks(p, heavy) {
    if (!tracks.limit || !p.dist || waterAt(p.x, p.y)) { p.trackReady = false; return; }
    const offset = (heavy ? 15 : 4.7) * p.scale;
    const x = p.x - cos(p.angle) * offset, y = p.y - sin(p.angle) * offset;
    const dx = x - p.trackX, dy = y - p.trackY, d2 = dx * dx + dy * dy;
    const gap = (heavy ? 6 : p.tread ? 4.5 : 6.5) / fxQuality;
    if (p.trackReady && d2 < gap * gap) return;
    const nx = -sin(p.angle), ny = cos(p.angle);
    if (p.trackReady && d2 < 2304 && nx * p.trackNX + ny * p.trackNY > 0.35) {
      const f = reserve(tracks, heavy ? 21 : 14, heavy ? 0.48 : p.tread ? 0.37 : 0.29, soil);
      f.x1 = p.trackX; f.y1 = p.trackY; f.x2 = x; f.y2 = y;
      f.nx = nx; f.ny = ny; f.px = p.trackNX; f.py = p.trackNY;
      f.kind = p.tread ? 'tread' : 'tire';
      f.w = (heavy ? 6.2 : p.tread ? 2.95 : 1.65) * p.scale;
      f.sep = (heavy ? 36 : p.kind === 'apc' ? 13 : p.tread ? 12 : 9.4) * p.scale;
    }
    p.trackX = x; p.trackY = y; p.trackNX = nx; p.trackNY = ny; p.trackReady = true;
  }

  function engine(e, p, dt, heavy, seen) {
    const hp = num(e.hp, 1) / max(0.001, num(e.max, num(e.maxHp, 1)));
    p.lowFuel = e.fuel != null && e.fuel < 0.25;
    p.damage = hp < 0.3 ? 2 : hp < 0.55 || e.stun > 0 || p.lowFuel ? 1 : 0;
    if (!seen || !dt) return;
    const c = cos(p.angle), s = sin(p.angle), rear = p.scale * (heavy ? 28 : 8);
    const x = p.x - c * rear, y = p.y - s * rear;
    const wave = sin(p.seed + time * 14), effort = sat(p.speed / 32);
    p.dustT -= dt; p.smokeT -= dt; p.sparkT -= dt;
    if (p.dustT <= 0 && p.speed > 4 && !reduced && !waterAt(x, y)) {
      p.dustT = (0.24 - effort * 0.164) / fxQuality;
      const w = p.scale * (heavy ? 17 : 5);
      for (let i = -1; i <= 1; i += 2) {
        puff('dust', x - i * s * w, y + i * c * w, -c * 26 * effort - s * i * (5 + 7 * effort),
          -s * 26 * effort + c * i * (5 + 7 * effort), (heavy ? 7 : 2) + effort * 3.6, 0.39 + effort * 0.42, dust, 0.13 + 0.26 * effort);
      }
    }
    if ((heavy || p.damage) && p.smokeT <= 0) {
      p.smokeT = (p.damage ? 0.125 : 0.26 - 0.135 * effort) / fxQuality * (reduced ? 2 : 1);
      const v = heavy ? 14 + 19 * effort : 9, w = heavy ? 9 * p.scale : 0;
      puff('smoke', x + s * w, y - c * w, -c * v + wave * 5, -s * v - 11, heavy ? 7.3 : 4,
        1.35, p.damage ? '#272728' : '#383839', p.damage ? 0.58 : 0.32 + effort * 0.17);
      if (heavy && fxQuality > 0.56 && !reduced) puff('smoke', x - s * w, y + c * w,
        -c * v - wave * 4, -s * v - 9, 6.2, 1.15, '#323134', 0.29 + 0.2 * effort);
    }
    if (p.damage === 2 && p.sparkT <= 0 && !reduced) {
      p.sparkT = (0.34 + 0.19 * wave) / fxQuality;
      const nSparks = fxQuality > 0.55 ? 3 : 2;
      for (let i = 0; i < nSparks; ++i) {
        const q = p.angle + PI + 1.4 * sin(wave + i * 2);
        puff('spark', x, y, 48 * cos(q), 48 * sin(q), 1.3, 0.22, i ? '#ffbd61' : '#bbf7ff', 1);
      }
    }
  }

  function chassis(e, p, dt, friends) {
    p.veh = true;
    const friendly = !!friends, id = e.tb, k = p.kind;
    const a = friendly ? num(e.ang) : groundHeading(e);
    sample(e, p, num(e.x), num(e.y), a, dt);
    const heavy = !!id, seen = friendly || (!e._cull && visible(e));
    p.scale = heavy ? bossScale(e) : friendly ? clamp(num(api.US?.[k], 2), 0.1, 10) : radius(e, 14) / 6;
    if (friendly) convoy(e, p, friends, dt);
    else if (!heavy) flank(e, p, dt, seen);
    p.tread = heavy || k === 'tank' || k === 'mbt' || k === 'ifv' || k === 'boss' || k === 'spaag';
    p.wheelAngle = p.odo / max(0.1, p.scale * (heavy ? 3.8 : 1.8));
    const drive = sat(p.speed / 24), wave = p.odo * 0.64 + p.seed;
    p.drive = mix(p.drive, drive, decay(8, dt));
    const steer = clamp(p.turnRate * 0.33 + p.laneOffset * 0.025 + p.lateral, -0.52, 0.52);
    springDamped(p, 'steerAngle', 'steerV', steer * motion, 14, 0.79, dt);
    const aim = num(e.tur, num(e.gun, num(e.aaA, num(e.face, atan2(-p.y, -p.x)))));
    const cannon = heavy || k === 'tank' || k === 'apc' || k === 'ifv' || k === 'mbt' || k === 'boss';
    const main = heavy || k === 'tank' || k === 'mbt' || k === 'boss';
    p.aimAngle = slew(p, 'turretAngle', 'turretV', aim, heavy ? 10 : main ? 13 : 18, reduced ? 0.96 : 0.74, dt);
    const state = e.tbS, rush = state?.rushT > time ? 1 : 0;
    const rough = (sin(wave) + 0.55 * sin(wave * 2.36)) * p.drive;
    const arty = num(state?.a?.arty), mg = num(state?.mg);
    // A short burst uses the secondary mount. Only the main round should
    // move the entire vehicle or throw a full ring of ground dust.
    const salvo = heavy && p.lastArty > 0 && arty > p.lastArty + 0.5;
    const burst = heavy && p.fired && (mg > 0 || p.lastMG > 0);
    p.mainFire = salvo || (p.fired && !burst && cannon);
    p.lastArty = arty; p.lastMG = mg;
    p.secondary = burst ? 1 : p.secondary * exp(-18 * dt);
    if (p.mainFire || (p.fired && !burst)) {
      p.barrelRecoil = cannon ? 1 : 0.42;
      p.barrelV = 0;
      p.pitchV += (main ? 7.2 : cannon ? 3.6 : 0.9) * motion;
      p.bounceV -= (main ? 22 : cannon ? 11 : 3) * motion;
    } else spring(p, 'barrelRecoil', 'barrelV', 0, heavy ? 14 : 20, dt);
    if (rush !== p.rush) p.pitchV += (rush ? 4.1 : -6.4) * motion;
    p.rush = rush;
    p.brake = mix(p.brake, clamp(p.acceleration * 0.0035, -0.32, 0.21), decay(9, dt));
    const surge = p.brake + 0.12 * rush + (id === 'coastal' ? sin(time * 2.7 + p.seed) * 0.063 : 0);
    springDamped(p, 'pitch', 'pitchV', surge * motion, heavy ? 11.5 : 14.5, 0.58, dt);
    springDamped(p, 'roll', 'rollV', (clamp(p.turnRate * 0.094, -0.27, 0.27) + 0.035 * rough) * motion, 12, 0.68, dt);
    springDamped(p, 'bounce', 'bounceV', (rough * (0.65 + rush * 1.15) +
      (p.damage === 2 ? 1.15 * sin(wave * 0.43) : 0)) * motion, 20, 0.62, dt);
    p.barrelRecoil = p.recoil = sat(p.barrelRecoil);
    const back = p.barrelRecoil * (heavy ? 2.45 : cannon ? 1.42 : 0.48) * motion;
    const rock = p.pitch * (main ? 7.8 : 5.5);
    p.x -= cos(p.turretAngle) * back + cos(p.angle) * rock;
    p.y -= sin(p.turretAngle) * back + sin(p.angle) * rock + p.bounce;
    p.angle += p.roll * 0.26 + rough * 0.009 * motion;
    if (heavy) boss(e, p, dt, seen);
    if (p.mainFire && seen && dt) muzzle(p, heavy, main);
    if (!p.legs.length && id !== 'coastal') {
      engine(e, p, dt, heavy, seen);
      if (seen && dt) layTracks(p, heavy);
      else if (!seen) p.trackReady = false;
    }
    sync(p);
  }

  function muzzle(p, heavy, main) {
    const c = cos(p.turretAngle), s = sin(p.turretAngle);
    const len = (heavy ? p.kind === 'arctic' ? 47 : 37 : p.kind === 'apc' ? 11 : 16) * p.scale;
    const x = p.x + c * len, y = p.y + s * len, speed = heavy ? 84 : 59;
    for (let i = -1; i <= 1; i += 2) {
      puff('vent', x - i * s * 3, y + i * c * 3, -s * speed * i - c * 17, c * speed * i - s * 17,
        heavy ? 5.4 : 3.5, 0.31, '#ffad52', reduced ? 0.24 : 0.91);
    }
    if (!main || reduced) return;
    const r = heavy ? 42 * p.scale : 13 * p.scale, water = waterAt(p.x, p.y);
    ring(p.x, p.y, r * 1.33, 0.86, water, 'blast', 0.47);
    ring(x, y, r * 0.68, 0.61, water, 'blast', 0.31);
    scatter(p.x, p.y, r * 0.84, heavy ? 10 : 7, p.turretAngle, 0.44);
    scatter(x, y, r * 0.49, 4, p.turretAngle + PI / 2, 0.54);
  }

  const specials = ['laser', 'stomp', 'rush', 'rkt', 'arty', 'dash', 'shd', 'call', 'para', 'drn'];
  function bossScale(e) {
    const base = max(0.1, num(api.TBOSS?.[e.tb]?.r, radius(e, 1)));
    return clamp(radius(e, base) / base, 0.05, 10);
  }
  function telegraph(e, p, seen) {
    const timers = e.tbS?.a;
    let key = '', best = 1.25;
    if (timers && seen && !e.dead && !e.rout && p.x * p.x + p.y * p.y < (vision + 20) ** 2) {
      const near = e.air ? p.x * p.x + p.y * p.y < (sight + 40) ** 2 :
        max(abs(e.x), abs(e.y)) <= wall + num(e.range) + num(e.r) + 140;
      for (let i = 0; i < specials.length; ++i) {
        const name = specials[i], t = timers[name];
        if (t > 0 && t <= best && (i > 2 || near) && !(name === 'rush' && e.tbS.close)) {
          key = name; best = t;
        }
      }
    }
    p.special = key; p.specialT = key ? best : 0;
    p.windup = p.telegraph = key ? 0.08 + 0.92 * (1 - best / 1.25) : 0;
  }

  // Analytic intersection of hip/knee and foot/knee circles in body space.
  function legIK(l, hx, hy, fx, fy, upper, lower, bend) {
    const dx = fx - hx, dy = fy - hy, d = max(0.0001, sqrt(dx * dx + dy * dy));
    const r = clamp(d, abs(upper - lower) + 0.001, upper + lower - 0.001);
    const along = (upper * upper - lower * lower + r * r) / (2 * r);
    const out = sqrt(max(0, upper * upper - along * along)) * bend;
    l.hx = hx; l.hy = hy;
    l.kx = hx + (dx * along - dy * out) / d;
    l.ky = hy + (dy * along + dx * out) / d;
    l.fx = hx + dx * r / d; l.fy = hy + dy * r / d;
  }

  // The two diagonal pairs share a phase. Positive cosine lifts the foot
  // forward, negative cosine locks it on the ground through chassis bob.
  function roboWalker(e, p, dt) {
    p.veh = false;
    const heavy = e.robo === 2, a = groundHeading(e);
    sample(e, p, num(e.x), num(e.y), a, dt);
    const k = p.scale = radius(e) / 6 * (heavy ? 0.82 * 1.55 : 1);
    p.moving = !(e.chute > 0) && p.dist > 0.0001;
    p.drive = mix(p.drive, p.moving ? 1 : 0, decay(14, dt));
    const advance = p.moving ? p.dist * TAU / (9 * k) : 0;
    p.stridePhase = p.quadPhase = (p.quadPhase + advance) % TAU;
    const ph = p.quadPhase, weight = p.drive * motion;
    p.step = sin(ph) * weight;
    p.leftLift = max(0, cos(ph)) * weight; p.rightLift = max(0, -cos(ph)) * weight;
    p.turretAngle = p.aimAngle = num(e.aaA, num(e.face, a));
    p.recoil = p.barrelRecoil = p.fired ? 1 : p.recoil * exp((heavy ? -10 : -17) * dt);
    p.kick = p.recoil * motion * k * (heavy ? 1.12 : 0.74);
    springDamped(p, 'heave', 'heaveV', cos(2 * ph) * weight * (heavy ? 0.6 : 0.4), 27, 0.68, dt);
    p.x -= cos(p.aimAngle) * p.kick; p.y -= sin(p.aimAngle) * p.kick + p.heave * k;
    p.angle += p.step * 0.035;
    p.pose = p.moving ? 'trot' : 'idle';
    p.crouch = 0; p.scaleX = p.scaleY = 1;
    const seen = !e._cull && visible(e);
    p.dustT -= dt;
    if (seen) {
      const c = cos(p.angle), s = sin(p.angle);
      let planted = false;
      for (let i = 0; i < 4; ++i) {
        const l = p.legs[i], fore = i < 2 ? -1 : 1, side = i & 1 ? 1 : -1;
        const q = ph + (fore === side ? PI : 0), lift = cos(q) > 0;
        l.phase = (q % TAU) / TAU;
        l.lift = max(0, cos(q)) * weight;
        l.plant = !lift && !l.planted && p.feetReady && p.moving;
        l.absorb = l.plant ? 1 : l.absorb * exp(-17 * dt);
        let fx = fore * 7.6 + sin(q) * 2.2 * weight, fy = side * (5.9 + 0.55 * l.lift);
        if (!lift && l.planted && p.moving && p.feetReady) {
          const dx = l.wx - p.x, dy = l.wy - p.y;
          fx = (c * dx + s * dy) / k; fy = (c * dy - s * dx) / k;
        } else {
          l.wx = p.x + k * (c * fx - s * fy); l.wy = p.y + k * (s * fx + c * fy);
        }
        l.planted = !lift;
        legIK(l, fore * 3.6, side * (2.9 + 0.28 * l.absorb), fx, fy, 5.3, 3.8, side * fore);
        if (!l.plant || !heavy || reduced || p.dustT > 0) continue;
        planted = true;
        puff('step', l.wx, l.wy, -c * 9, -s * 9 - 4, min(3.1, k * 1.35), 0.26, '#b8afa1', 0.47, ENEMY);
      }
      if (planted) { p.dustT = 0.11 / fxQuality; p.heaveV -= 3.8; }
      if (p.fired) infantryFire(e, p);
    }
    p.feetReady = p.moving;
    sync(p);
  }

  function walker(p, dt, seen) {
    const titan = p.legs.length === 2, span = titan ? 21 : 6.5, stance = titan ? 0.63 : 0.61;
    const stride = p.odo * stance / (2 * span * p.scale), ph = stride * TAU;
    p.stridePhase = ph;
    const weight = min(1, p.drive * 2.5) * motion;
    const high = sin(PI * smooth(stance, 1, 0.5 + 0.5 * ((2 * stride) % 1)));
    const crouch = p.special === 'stomp' ? p.windup * p.windup * 2.7 * motion : 0;
    springDamped(p, 'heave', 'heaveV', high * weight * (titan ? 3.15 : 1.4) - crouch, 18, 0.61, dt);
    p.angle += sin(ph) * (titan ? 0.061 : 0.034) * weight;
    p.y -= p.heave * p.scale;
    const c = cos(p.angle), s = sin(p.angle), k = p.scale;
    for (let i = 0; i < p.legs.length; ++i) {
      const l = p.legs[i], side = i < p.legs.length / 2 ? -1 : 1;
      const phase = (stride + (i % 2) * 0.5) % 1, swing = phase >= stance;
      l.plant = l.phase > phase && p.dist > 0;
      l.phase = phase;
      const t = smooth(stance, 1, phase);
      l.lift = sin(PI * t) * weight;
      l.absorb = l.plant ? 1 : l.absorb * exp(-11 * dt);
      const anchor = titan ? -2 : 10 - 10 * (i % 3);
      const sideY = side * (titan ? 21 : 27);
      const target = anchor + span * (1 - 2 * (phase - t) / stance);
      let fx = target, fy = sideY;
      if (swing) {
        if (l.planted) {
          l.swingX = l.fx; l.swingY = l.fy; l.planted = false;
        }
        fx = mix(l.swingX, anchor + span, t) + l.lift * span * 0.15;
        fy = mix(l.swingY, sideY, t) + side * l.lift * (titan ? 2 : 1.3);
      } else if (!l.planted || l.plant || !p.dist && !p.drive) {
        l.wx = p.x + k * (c * fx - s * fy); l.wy = p.y + k * (s * fx + c * fy);
        l.planted = true;
      } else {
        // Inverse transform the planted world point through body sway and yaw.
        const dx = l.wx - p.x, dy = l.wy - p.y;
        fx = (dx * c + dy * s) / k;
        fy = (dy * c - dx * s) / k;
      }
      const absorb = l.absorb * motion;
      legIK(l, titan ? -4 : anchor, side * ((titan ? 13 : 10) + absorb * 1.6), fx, fy,
        titan ? 16 : 10, titan ? 16 : 11, side * (titan || i % 3 === 2 ? 1 : -1));
      if (!l.plant || !seen || reduced) continue;
      ring(l.wx, l.wy, k * (titan ? 27 : 10), titan ? 0.97 : 0.47, waterAt(l.wx, l.wy), 'step', 0.47);
      scatter(l.wx, l.wy, k * (titan ? 17 : 7), titan ? 8 : 3, p.angle + side, 0.61);
      p.heaveV -= titan ? 28 : 3.2;
    }
  }

  function boss(e, p, dt, seen) {
    const id = e.tb, state = e.tbS;
    telegraph(e, p, seen);
    if (p.legs.length) walker(p, dt, seen);
    else if (id === 'coastal') {
      const q = time * 2.7 + p.seed;
      spring(p, 'heave', 'heaveV', sin(q) * 1.5 + sin(q * 2.7) * 0.34, 9, dt);
      p.bank = clamp(p.roll * 2.5 + cos(q) * 0.085 * motion, -1, 1);
      p.angle += p.bank * 0.09; p.y += p.heave * motion;
      p.span = 16 * p.scale; p.tip = -34 * p.scale;
      if (seen) downwash(p, dt, 0.77 + 0.23 * p.drive, 36 * p.scale, true);
      ribbon(p, dt, seen && p.dist > 0, 0.35 + 0.38 * p.drive, 'wake');
    } else if (id === 'mountain' || id === 'island') {
      const center = atan2(-p.y, -p.x);
      if (id === 'island') {
        p.lamp = center + sin(time * 0.94 + p.seed) * 0.59 * motion;
        slew(p, 'turretAngle', 'turretV', center, 13, 0.76, dt);
      }
      p.flareT -= dt;
      if (p.dash > 0 && p.flareT <= 0 && seen && !reduced && dt) {
        p.flareT = (0.13 + (1 - p.dash) * 0.22) / fxQuality;
        const r = radius(e) * 0.62;
        for (let i = -1; i <= 1; i += 2) {
          const a = p.angle + PI + i * (0.54 + sin(time * 8) * 0.21);
          puff('flare', p.x + cos(a) * r, p.y + sin(a) * r, cos(a) * 119, sin(a) * 119,
            2.7, 1.13, '#ff883e', 0.97, SKY);
        }
      }
    } else {
      const t = num(state?.a?.rkt);
      if (p.lastRocket > 0 && t > p.lastRocket + 0.5) p.pod = 1.4;
      p.lastRocket = t;
      p.pod = max(0, p.pod - dt);
      const scan = sin(time * 1.7) * 0.4 * motion;
      slew(p, 'turret2', 'turret2V', atan2(-p.y, -p.x) + scan, 9.3, 0.68, dt);
      p.angle += 0.026 * sin(p.wheelAngle + p.seed) * p.drive * motion;
    }
  }

  function deathTick(d, dt) {
    const p = pose(d, 'death'), duration = num(d.T) > 0 ? d.T : d.big ? 1.7 : 1.35;
    const u = p.progress = sat(num(d.t) / duration), r = radius(d, 40);
    p.stage = u < 0.3 ? 0 : u < 0.65 ? 1 : 2;
    p.list = (smooth(0.27, 0.71, u) * 0.25 + sin(u * 44) * (1 - u) * 0.024) * motion;
    p.roll = p.bank = p.list * 2; p.scaleY = cos(p.roll);
    p.angle = num(d.a) + p.list; p.alt = num(d.alt);
    p.x = num(d.x); p.y = num(d.y) + p.list * r * 0.35;
    p.shock = smooth(0.865, 1, u);
    sync(p);
    if (u >= 0.87 && !p.exploded && dt) {
      p.exploded = true;
      ring(p.x, p.y, r * 4.6, 1, false, 'shock', 0.88);
      if (!reduced) {
        ring(p.x, p.y, r * 3.4, 0.83, false, 'shock', 1.06);
        scatter(p.x, p.y, r * 1.6, 12, p.angle, 0.73);
      }
    }
    const beat = Math.floor(u * 25);
    if (!dt || beat === p.deathBeat) return;
    p.deathBeat = beat;
    const a = beat * 2.4 + p.seed, c = cos(a), s = sin(a), layer = d.air ? SKY : ENEMY;
    if (p.stage === 0) {
      puff('plasma', p.x + c * r * 0.5, p.y + s * r * 0.5, c * 35, s * 35, r * 0.1,
        0.24, '#83f5ff', 0.82 * motion, layer);
    } else if (p.stage === 1 && !reduced) {
      puff('plate', p.x, p.y, c * r * 2.2, s * r * 2.2 - 45, r * 0.09, 0.74, '#43494a', 1, layer);
      for (let i = -1; i <= 1; i += 2) {
        const q = p.angle + 0.53 + (i < 0 ? PI : 0);
        puff('flame', p.x + cos(q) * r * 0.51, p.y + sin(q) * r * 0.51,
          cos(q) * 54 + c * 21, sin(q) * 54 - 35, r * 0.19, 0.44, '#ff7225', 0.72, layer);
      }
    } else if (p.stage === 2) {
      puff('smoke', p.x + c * r * 0.24, p.y, 12 * c, -39 - beat, r * 0.39, 1.82, '#343134', 0.58, layer);
      if (p.exploded && !reduced) puff('smoke', p.x, p.y + r * 0.14, s * 19, -27, r * 0.61, 2.3, '#534b43', 0.42, layer);
    }
  }

  // Sprite-local offsets by tier. Only the fixed towers grow with the fort.
  const flakTip = [14.4, 14.4, 14.6, 13.8, 10.4, 8.4, 6.4];
  const flakSep = [2.6, 2.6, 2.6, 0, 1.25, 0, 0];
  const ciwsTip = [14.6, 14.6, 5.9, 3.8, 7.3];
  const sniperTip = [16, 18.6, 17.4, 15.8, 16.4, 19.6];
  const flameTip = [8.6, 8.6, 7.3, 6.3, 4];
  // Wave 4 models have their own barrel lengths, in the same local units.
  const modelFlak = [13.17, 13.38, 14.2, 12.61, 8.5, 7.38, 5.2];
  const modelCiws = [11.16, 11.16, 5.1, 5.01, 5.99];
  const modelSniper = [12.52, 14.1, 13.86, 13.67, 12.73, 15.47];
  const modelFlame = [7.43, 7.43, 6.65, 6.18, 5.6];
  const turretTip = [12.6, 12.6, 14.6, 12.8, 13.2, 15.8];
  const modelTurret = [9.81, 10.07, 11.62, 10.75, 11.3, 12.28];
  const modelArty = [8, 21.67, 12.36, 14.54, 25.8, 26.6, 25.4];
  const tankBarrel = [17.5, 18.8, 19, 19.2, 20, 21];
  const truckTip = [9.3, 9.3, 8.8, 10.9, 3.9, 10.9, 8.6];
  const chinTip = [4, 6.87, 6.87, 4.4, 4.6];
  const tier = k => num(api.tierOf?.(k)) | 0;

  function gunTick(g, dt) {
    const p = getGunPose(), a = num(g.ang);
    sample(g, p, num(g.x), num(g.y), a, dt);
    p.kind = 'arty'; p.turretAngle = p.aimAngle = a;
    p.fired = dt > 0 && validNumber(g.recoil) && g.recoil > p.lastGunRecoil + 0.08;
    p.lastGunRecoil = num(g.recoil);
    p.firing = p.fired || p.lastGunRecoil > 0.8;
    if (p.fired) {
      p.barrelRecoil = 1; p.barrelV = 0; p.bounceV -= 42 * motion;
      const c = cos(a), s = sin(a), x = p.x - c * 9, y = p.y - s * 9;
      ring(p.x, p.y, 29, 0.54, waterAt(p.x, p.y), 'blast', 0.56, UNIT);
      const n = reduced ? 1 : Math.ceil(5 * fxQuality);
      for (let i = 0; i < n; ++i) {
        const side = sin(i * 2.4 + p.seed) * 17, v = 18 + 6 * i;
        puff('smoke', x, y, -c * v - s * side, -s * v + c * side - 13,
          4.8 + i * 0.7, 1.06 - i * 0.12, i & 1 ? '#c1b9a9' : '#ebe6dc', reduced ? 0.17 : 0.46);
      }
      casing(p, x - s * 3, y + c * 3, a, 49, 29, 3.65);
    } else spring(p, 'barrelRecoil', 'barrelV', 0, 12, dt);
    springDamped(p, 'bounce', 'bounceV', 0, 24, 0.43, dt);
    p.recoil = sat(p.barrelRecoil);
    sync(p);
  }

  function radarTick(p, dt) {
    p.sweepAngle = time * 1.6 % TAU;
    p.blip *= exp(-3.9 * dt);
    const sky = run.sky || EMPTY, range = max(0, num(api.skyVision?.(), vision));
    if (!range || !dt) return;
    // A single fading contact on the miniature scope. Radar range is measured
    // from the fort, even though the physical scanner is offset in the yard.
    for (let i = 0; i < sky.length; ++i) {
      const e = sky[i], x = num(e.x), y = num(e.y);
      if (e.dead || x * x + y * y > range * range) continue;
      const a = atan2(y, x), lag = wrapAngle(p.sweepAngle - a);
      if (lag < 0 || lag > 1.6 * dt + 0.025) continue;
      const d = (10 + 13 * sqrt(x * x + y * y) / range) * p.scale;
      p.blipX = cos(a) * d; p.blipY = sin(a) * d; p.blip = 1;
      break;
    }
  }

  function siloTick(u, p, dt) {
    // Base Ops pins cd to zero for both manual ready and the auto-fire window.
    const launching = run.nukes?.length > 0;
    const open = launching || u.cd < 3 || fort.baseOps?.isSiloArmed?.();
    p.doorOpen = sat(mix(p.doorOpen, open ? 1 : 0, decay(launching ? 14 : open ? 4 : 2.5, dt)));
    p.ventT -= dt;
    if (!dt || !(launching || p.doorOpen > 0.2) || p.ventT > 0) return;
    p.ventT = (launching ? 0.064 : 0.19) * (reduced ? 2.5 : 1) / fxQuality;
    const k = p.scale, side = sin(p.seed + time * 12) < 0 ? -1 : 1;
    for (let i = 0; i < (launching && !reduced ? 2 : 1); ++i) {
      const s = i ? -side : side;
      puff('smoke', p.x + s * k * 3.9, p.y - k, s * (6 + 4 * cos(time * 8)),
        launching ? -32 : -18, k * (launching ? 2.6 : 1.55), 0.94,
        s < 0 ? '#c3f2ff' : '#f2fcff', (launching ? 0.58 : 0.37) * (reduced ? 0.43 : 1));
    }
  }

  function ciwsTick(u, p, dt) {
    p.firing = !u._boDown && (p.firing || u.burst?.length > 0);
    const firing = p.firing;
    p.barrelSpin = sat(mix(p.barrelSpin, firing ? 1 : 0, decay(firing ? 12 : 2.8, dt)));
    p.barrelPhase = (p.barrelPhase + 87 * p.barrelSpin * dt * motion) % TAU;
    p.heat = sat(p.heat + (firing ? 0.93 : -1 / 3) * dt);
    p.muzzle = (customMounts ? modelCiws : ciwsTip)[p.tier] || ciwsTip[0];
    p.ventT -= dt;
    if (!firing || !dt || reduced || p.ventT > 0) return;
    p.ventT = 0.038 / fxQuality;
    const a = p.turretAngle, c = cos(a), s = sin(a), k = p.scale;
    const q = sin(p.seed + time * 44);
    casing(p, p.x + (2 * c - 4 * s) * k, p.y + (2 * s + 4 * c) * k, a, 16 + 9 * q, 51 + 13 * q, 1.29);
  }

  function emplacementTick(u, dt) {
    const k = u.k, p = getEmplacementPose(u), a = num(u.ang);
    sample(u, p, num(u.x), num(u.y), a, dt);
    const launcher = k === 'sam' || k === 'mlaunch';
    if (launcher && dt && validNumber(u.cd) && u.cd > p.lastCd + 0.08) p.fired = p.firing = true;
    p.lastCd = num(u.cd);
    p.tier = tier(k);
    const size = k === 'turret' ? 1 : num(api.bS?.(), 1);
    const base = k === 'mlaunch' ? 2.4 : k === 'silo' ? 1.7 : k === 'turret' ? 1.8 : 1.6;
    p.scale = clamp(num(api.US?.[k], base) * size, 0.1, 8);
    p.aimAngle = a;
    const slews = k === 'turret' || k === 'sniper';
    p.turretAngle = slews ? dampAngle(p.turretAngle, a, p.firing ? 90 : 16, dt) : a;
    p.angle = p.turretAngle;
    p.brass = max(0, p.brass - dt);
    if (p.fired) { p.barrelRecoil = 1; p.barrelV = 0; }
    else spring(p, 'barrelRecoil', 'barrelV', 0, launcher ? 12 : k === 'sniper' ? 18 : 32, dt);
    p.recoil = sat(p.barrelRecoil);
    if (k === 'radar') radarTick(p, dt);
    else if (k === 'silo') siloTick(u, p, dt);
    else if (k === 'tesla') ciwsTick(u, p, dt);
    else if (launcher && p.fired) backblast(p, a, (k === 'sam' ? 7 : 6) * p.scale, UNIT);
    else if (k === 'aagun') {
      const fade = exp(-16 * dt);
      // The simulation toggles side after emission. A set bit means left fired.
      p.sideRecoilL = p.fired && u.side ? 1 : p.sideRecoilL * fade;
      p.sideRecoilR = p.fired && !u.side ? 1 : p.sideRecoilR * fade;
      if (p.fired) {
        const c = cos(a), s = sin(a), side = u.side ? -1 : 1;
        const tip = ((customMounts ? modelFlak : flakTip)[p.tier] || flakTip[0]) * p.scale;
        const sep = customMounts ? (p.tier === 0 ? 2.14 : p.tier < 3 ? 3.43 : 0) : num(flakSep[p.tier], 2.6);
        const off = sep * side * p.scale;
        shockVent(p.x + c * tip - s * off, p.y + s * tip + c * off,
          c * 24, s * 24, 3.9, 0.145, '#ffcf89', UNIT);
        for (let i = -1; i <= 1; i += 2) {
          const ejection = i * 3.4 * p.scale;
          casing(p, p.x - s * ejection, p.y + c * ejection, a, 21 + side * i * 6, 47 * i, 1.88);
        }
      }
    } else if (slews && p.fired) {
      const c = cos(p.angle), s = sin(p.angle);
      if (k === 'turret') casing(p, p.x - s * 3, p.y + c * 3, p.angle, 14, 41, 1.32);
      else {
        const tip = ((customMounts ? modelSniper : sniperTip)[p.tier] || sniperTip[0]) * p.scale;
        shockVent(p.x + c * tip, p.y + s * tip, c * 78, s * 78, 4.4, 0.155, '#ddf6ff', UNIT);
      }
    }
    sync(p);
  }


  // The wall ports are implicit geometry, with one shared firing clock.
  const portAngles = [-PI / 2, 0, PI];
  let flameBase = 0, flameLength = 0, flameHel = false, emberT = 0;
  function flameTick(dt) {
    flameLength = 0;
    if (!(run.flameT > 0)) return;
    const fl = num(api.L?.('flame')), wl = num(api.L?.('walls'));
    if (fl <= 0 || wl <= 0) return;
    const reach = wall + min(60, 26 + 4 * fl), list = run.enemies || EMPTY;
    const helRange = !reduced && energyActive() && api.sg?.('flame', 'instant') ? 90 : 0;
    for (let i = 0; i < list.length; ++i) {
      const e = list[i];
      if (e.dead || !(max(abs(e.x), abs(e.y)) <= reach + helRange)) continue;
      const tip = (customMounts ? modelFlame : flameTip)[tier('flame')] || flameTip[0];
      flameBase = num(api.wallHalfAt?.(wl), wall) + 1.6 * tip;
      flameLength = clamp(reach - flameBase, 12, 60);
      flameHel = !!helRange || !!api.sg?.('flame', 'instant');
      break;
    }
    emberT -= dt;
    if (!flameLength || flameHel || reduced || !dt || emberT > 0) return;
    emberT = 0.069 / fxQuality;
    for (let i = 0; i < 3; ++i) {
      const a = portAngles[i], c = cos(a), s = sin(a), flick = sin(49 * time + i * 7);
      const r = flameBase + flameLength * (0.44 + flick * 0.29);
      puff('spark', c * r, s * r, c * 29 - s * 15 * flick, s * 29 + c * 15 * flick - 29,
        1.05, 0.36, '#ffb139', 0.94);
    }
  }

  function crewTick(c, air, dt) {
    const p = getCrewPose(c), a = num(c.ang);
    sample(c, p, num(c.x), num(c.y), a, dt);
    const active = c.st !== 'home', towing = c.st === 'back';
    const hooked = !!c.w && (towing || c.st === 'hook');
    p.moving = active && p.speed > 1;
    p.strobePhase = (time * 3 * PI + num(c.i) * PI) % TAU;
    p.drive = mix(p.drive, p.moving ? sat(p.speed / 48) : 0, decay(7, dt));
    p.cableTension = mix(p.cableTension, hooked ? towing ? 0.61 + p.drive * 0.39 : 0.22 : 0, decay(9, dt));
    if (hooked && !p.hooked) p.cableV = 21 * motion;
    p.hooked = hooked;
    const pull = sin(p.odo * 0.16 + time * 4.8 + p.seed) * (1.8 - p.cableTension) - p.turnRate * 0.9;
    springDamped(p, 'cableSway', 'cableV', hooked ? clamp(pull, -4, 4) * motion : 0, 12, 0.36, dt);
    p.smokeT -= dt;
    if (dt && p.moving && p.smokeT <= 0 && !reduced) {
      p.smokeT = (0.28 - 0.12 * p.drive) / fxQuality;
      const rear = air ? 8 : 19, side = air ? 3.4 : 7.7;
      puff('smoke', p.x - cos(a) * rear - sin(a) * side, p.y - sin(a) * rear + cos(a) * side,
        -cos(a) * 12, -sin(a) * 12 - 11, air ? 1.55 : 2.6, 0.72, '#646161', 0.32);
    }
    sync(p);
  }

  function damageTick(e, p, dt) {
    const state = e._boMaxHp > 0 || e.max > 0 || e.maxHp > 0 || !p.equipment ? e : p.equipment;
    const hp = num(state._boHp, num(state.hp)), limit = num(state._boMaxHp, num(state.maxHp, num(state.max)));
    const down = e._boDown || state.down || e.dead || (limit > 0 && hp <= 0);
    p.damage = down ? 2 : limit > 0 && hp < 0.6 * limit ? 1 : 0;
    if (!p.damage || !dt) return;
    p.smokeT -= dt; p.sparkT -= dt;
    const x = num(e.x), y = num(e.y), r = clamp(num(e._boR, p.role === 'yard' ? 19 : 9), 1, 32);
    if (p.smokeT <= 0) {
      const q = p.seed + time * 4.7;
      p.smokeT = ((down ? 0.18 : 0.37) + 0.06 * sin(q)) * (reduced ? 2.8 : 1) / fxQuality;
      puff('smoke', x + r * 0.42 * cos(q), y - r * 0.25, 4 + sin(q) * 6, down ? -24 : -16,
        r * (down ? 0.52 : 0.34), 1.34, down ? '#252529' : '#484441', reduced ? 0.2 : down ? 0.56 : 0.4);
    }
    if (p.sparkT <= 0 && !reduced && fxQuality > 0.35) {
      const q = p.seed + time * 7.4;
      p.sparkT = ((down ? 0.52 : 1.19) + 0.27 * cos(q)) / fxQuality;
      sparks(x + r * 0.46 * cos(q), y + r * 0.38 * sin(q), -PI / 2 + cos(q), down ? 4 : 2, UNIT);
    }
  }

  function yardTick(site, air, dt) {
    if (!site) return;
    damageTick(site, pose(site, 'yard'), dt);
    const crews = site.crews || EMPTY;
    for (let i = 0; i < crews.length; ++i) crewTick(crews[i], air, dt);
  }

  // Base Ops builds an allocated diagnostic snapshot. Read it once per run
  // and use the underlying live HP on subsequent ticks, including repairs.
  let equipmentBound = false;
  function bindEquipment() {
    if (!fort.baseOps?.getTrackedEquipment) return;
    const list = fort.baseOps.getTrackedEquipment() || EMPTY;
    equipmentBound = true;
    for (let i = 0; i < list.length; ++i) {
      const rec = list[i], k = rec.kind;
      if (k === 'arty' && run.gun) { getGunPose().equipment = rec; continue; }
      const group = (k === 'sam' || k === 'aagun' || k === 'radar' ? run.aa :
        k === 'mlaunch' || k === 'silo' ? run.air : run.units) || EMPTY;
      for (let j = 0; j < group.length; ++j) {
        const u = group[j];
        if (u.k === k && u.x === rec.x && u.y === rec.y) {
          getEmplacementPose(u).equipment = rec;
          break;
        }
      }
    }
  }

  function equipmentTick(dt) {
    if (!equipmentBound) bindEquipment();
    if (run.gun) damageTick(run.gun, getGunPose(), dt);
    for (let i = 0; i < 3; ++i) {
      const list = (i === 0 ? run.units : i === 1 ? run.aa : run.air) || EMPTY;
      for (let j = 0; j < list.length; ++j) {
        const u = list[j];
        if (mobile(u.k) || u.k === 'heli' || u.k === 'gunship') continue;
        damageTick(u, getEmplacementPose(u), dt);
      }
    }
    yardTick(run.depot, false, dt);
    yardTick(run.mp, false, dt);
    yardTick(run.hg, true, dt);
  }


  // The sub-updates happen after their respective sim loops. The final pass
  // samples soldiers after Living Base, enemies after separation, and planes
  // after bomb timing. The flags also permit a standalone update(dt) driver.
  let unitTick = false, airTick = false, skyTick = false;
  function begin(game) {
    restoreAll();
    resetEnergyFrame();
    run = game || null;
    order = 0; frame += 3;
    prepared = false;
    time = num(run?.time);
    equipmentBound = false; flameLength = emberT = 0;
    unitTick = airTick = skyTick = false;
    traffic.fill(null);
    infantryBefore.fill(null); watched = 0;
    for (let i = 0; i < buffers.length; ++i) buffers[i].count = buffers[i].cursor = 0;
    resetEnergyFrame();
    if (!run) return;
    setQuality();
    bindEquipment();
    // Prime cooldowns before a first-frame launch can replace them.
    const aa = run.aa || EMPTY, air = run.air || EMPTY;
    for (let i = 0; i < aa.length; ++i) getEmplacementPose(aa[i]);
    for (let i = 0; i < air.length; ++i) if (air[i].k !== 'gunship') getEmplacementPose(air[i]);
    const soldiers = run.sold || EMPTY;
    for (let i = 0; i < soldiers.length; ++i) getSoldierPose(soldiers[i]);
  }

  function preUpdate(dt) {
    restoreAll();
    resetEnergyFrame();
    if (api.G !== run) begin(api.G);
    if (!run) return;
    dt = stepTime(dt);
    ++frame;
    time = num(run.time, time + dt);
    setQuality();
    for (let i = 0; i < buffers.length; ++i) tickBuffer(buffers[i], dt);
    unitTick = airTick = skyTick = false;
    const list = run.enemies || EMPTY;
    watched = 0;
    for (let i = 0; i < list.length; ++i) {
      const e = list[i];
      if (!e.dead && !e.veh && !e.tb && !e.robo && !e.lc && !e.boss && watched < infantryBefore.length)
        infantryBefore[watched++] = e;
    }
  }

  function units(dt) {
    const list = run.units || EMPTY;
    for (let i = 0; i < list.length; ++i) {
      const u = list[i];
      if (u.k === 'heli') aircraft(u, 'unit', dt);
      else if (mobile(u.k)) chassis(u, getUnitPose(u), dt, list);
      else emplacementTick(u, dt);
    }
    unitTick = true;
  }

  function air(dt) {
    const fleet = run.fleet || EMPTY, jets = run.jets || EMPTY, list = run.air || EMPTY;
    let j = 0;
    for (let i = 0; i < fleet.length; ++i) {
      const f = fleet[i], p = aircraft(f, 'jet', dt);
      if (f.alt >= 1 && j < jets.length) jets[j++]._anim = p;
    }
    for (; j < jets.length; ++j) aircraft(jets[j], 'pass', dt);
    for (let i = 0; i < list.length; ++i) {
      if (list[i].k === 'gunship') aircraft(list[i], 'gunship', dt);
      else emplacementTick(list[i], dt);
    }
    airTick = true;
  }

  function sky(dt) {
    const list = run.sky || EMPTY, caps = run.caps || EMPTY, transports = run.transports || EMPTY;
    const aa = run.aa || EMPTY;
    for (let i = 0; i < aa.length; ++i) emplacementTick(aa[i], dt);
    for (let i = 0; i < list.length; ++i) {
      const e = list[i];
      if (!e.dead) aircraft(e, e.tb ? 'boss' : 'sky', dt);
    }
    for (let i = 0; i < caps.length; ++i) aircraft(caps[i], 'cap', dt);
    for (let i = 0; i < transports.length; ++i) aircraft(transports[i], 'transport', dt);
    const wrecks = run.wrecks || EMPTY, crashes = run.crash || EMPTY;
    for (let i = 0; i < wrecks.length; ++i) wreck(wrecks[i], dt);
    for (let i = 0; i < crashes.length; ++i) wreck(crashes[i], dt);
    skyTick = true;
  }

  let prepared = false;
  function prepare(dt) {
    preUpdate(dt);
    prepared = true;
  }

  function ensure(dt) {
    if (!prepared || run !== api.G) prepare(dt);
    return !!run;
  }

  function update(dt) {
    if (!ensure(dt)) return;
    dt = stepTime(dt);
    if (!unitTick) units(dt);
    if (!airTick) air(dt);
    if (!skyTick) sky(dt);
    // Artillery and repair crews advance after the unit/air sub-updates.
    if (run.gun) gunTick(run.gun, dt);
    flameTick(dt);
    equipmentTick(dt);
    const soldiers = run.sold || EMPTY, enemies = run.enemies || EMPTY, planes = run.planes || EMPTY;
    for (let i = 0; i < soldiers.length; ++i) infantry(soldiers[i], getSoldierPose(soldiers[i]), dt, true);
    planTraffic(enemies);
    for (let i = 0; i < enemies.length; ++i) {
      const e = enemies[i];
      if (e.dead) continue;
      const p = getEnemyPose(e);
      if (!p) continue;
      if (e.robo && !e.tb) roboWalker(e, p, dt);
      else if (e.tb || (!e.lc && vehicle(e))) chassis(e, p, dt, null);
      else infantry(e, p, dt, false);
      if (e.chute > 0 || e.landT > 0 || p.wasChute || p.lastLand || p.landRoll) chuteTick(e, p, dt);
    }
    // Only unlink when every chassis has had the same view of its neighbors.
    for (let i = 0; i < enemies.length; ++i) {
      const p = enemies[i]._anim;
      if (p) p.neighbor = null;
    }
    traffic.fill(null);
    collectFalls();
    for (let i = 0; i < planes.length; ++i) {
      const e = planes[i], p = getPlanePose(e);
      planePath(e, p);
      ribbon(p, dt, true, 0.41 + 0.47 * p.load);
    }
    if (run.tbD) deathTick(run.tbD, dt);
    prepared = false;
  }


  // Local primitives work on the world Canvas and ChaosGL2's native recorder.
  // Neither renderer needs a readback or a second world-space overlay pass.
  function oval(c, x, y, rx, ry, color) {
    c.fillStyle = color; c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, TAU); c.fill();
  }
  function rect(c, x, y, w, h, color) {
    c.fillStyle = color; c.fillRect(x, y, w, h);
  }
  function line(c, x, y, u, v, w, color) {
    c.strokeStyle = color; c.lineWidth = w;
    c.beginPath(); c.moveTo(x, y); c.lineTo(u, v); c.stroke();
  }
  function arc(c, x, y, r, a, b, w, color) {
    c.strokeStyle = color; c.lineWidth = w;
    c.beginPath(); c.arc(x, y, r, a, b); c.stroke();
  }
  function local(c, p) {
    c.translate(p.x, p.y); c.rotate(p.angle);
  }
  function lines(c, ground) {
    const b = ground ? tracks : trails;
    if (!b.count) return;
    const minA = crowd < 0.6 ? 0.055 : 0.021;
    c.save();
    try {
      c.lineCap = ground ? 'butt' : 'round';
      for (let i = 0; i < b.count; ++i) {
        const f = b.items[i];
        if (f.alpha < minA) continue;
        if (!ground && f.kind === 'wake') continue;
        c.globalAlpha = f.alpha;
        c.lineWidth = f.w; c.strokeStyle = f.color;
        c.beginPath();
        if (ground) {
          const h = f.sep * 0.5;
          c.moveTo(f.x1 + h * f.px, f.y1 + h * f.py); c.lineTo(f.x2 + h * f.nx, f.y2 + h * f.ny);
          c.moveTo(f.x1 - h * f.px, f.y1 - h * f.py); c.lineTo(f.x2 - h * f.nx, f.y2 - h * f.ny);
        } else {
          c.moveTo(f.x1, f.y1); c.lineTo(f.x2, f.y2);
        }
        c.stroke();
      }
    } finally { c.restore(); }
  }

  function wreckRibbon(c) {
    if (!wreckTrails.count) return;
    c.save();
    try {
      c.lineCap = 'round';
      let anyHot = false;
      for (let i = 0; i < wreckTrails.count; ++i) {
        const f = wreckTrails.items[i];
        if (f.alpha < 0.025) continue;
        const k = f.life / f.maxLife;
        c.globalAlpha = f.alpha * 0.85;
        line(c, f.x1, f.y1, f.x2, f.y2, f.w * (1.55 - 0.55 * k), '#262326');
        if (f.heat > 0.25 && k > 0.35) anyHot = true;
      }
      if (anyHot) {
        c.globalCompositeOperation = 'lighter';
        for (let i = 0; i < wreckTrails.count; ++i) {
          const f = wreckTrails.items[i];
          if (f.alpha < 0.025 || !(f.heat > 0.25)) continue;
          const k = f.life / f.maxLife;
          if (k <= 0.35) continue;
          c.globalAlpha = f.alpha * f.heat * (k - 0.3) * 1.1;
          line(c, f.x1, f.y1, f.x2, f.y2, f.w * 0.42, '#ff7326');
          if (k > 0.6) {
            c.globalAlpha = f.alpha * f.heat * (k - 0.6) * 1.4;
            line(c, f.x1, f.y1, f.x2, f.y2, f.w * 0.18, '#ffe99c');
          }
        }
      }
    } finally { c.restore(); }
  }

  function groundMarks(c) {
    lines(c, true);
    c.save();
    try {
      for (let i = 0; i < trails.count; ++i) {
        const f = trails.items[i];
        if (f.kind !== 'wake') continue;
        c.globalAlpha = f.alpha;
        line(c, f.x1, f.y1, f.x2, f.y2, f.w, f.color);
      }
      // Never draw flat-vector tumbling stick-figures over Wave 4 AAA/HQ custom corpses.
      const customCorpse = !!(fort.has?.('drawCorpseCustom') &&
        ((api.GFX?.tier ?? api.gfxTier?.() ?? (api.isHQ?.() ? 1 : 0)) >= 1) &&
        (!fort.infantry || fort.infantry.enabled));
      if (!customCorpse) {
        for (let i = 0; i < falls.count; ++i) {
          const f = falls.items[i], k = f.r / 7;
          c.globalAlpha = f.alpha;
          c.save();
          try {
            c.translate(f.x, f.y); c.rotate(f.angle); c.scale(k, k);
            line(c, -8, -3, 1, -1, 2.4, '#342c22'); line(c, -7, 5, 1, 1, 2.3, '#342c22');
            line(c, 0, -6, 3, 6, 2.1, f.color);
            oval(c, 0, 0, 5.4, 3.8, f.color); oval(c, 4, 0, 2.9, 2.8, '#413c2c');
          } finally { c.restore(); }
        }
      }
    } finally { c.restore(); }
    rings(c, GROUND);
  }

  function rings(c, layer) {
    if (!wash.count) return;
    c.save();
    try {
      const swirls = fxQuality >= 0.45, inner = fxQuality > 0.78;
      for (let i = 0; i < wash.count; ++i) {
        const f = wash.items[i];
        if (f.layer !== layer) continue;
        const q = f.phase + (f.maxLife - f.life) * (f.kind === 'rotor' ? 5.2 : 2.6);
        c.globalAlpha = f.alpha;
        const lw = f.kind === 'shock' ? 4.6 : f.kind === 'blast' ? 2.4 : 1.1 + f.intensity;
        arc(c, f.x, f.y, f.r, 0, TAU, lw, f.color);
        if (!swirls || f.kind === 'step' || (f.kind !== 'rotor' && fxQuality < 0.55)) continue;
        c.globalAlpha = f.alpha * (f.kind === 'rotor' ? 0.6 : 0.46);
        const count = 3;
        for (let j = 0; j < count; ++j) {
          const a = q + j * TAU / count;
          arc(c, f.x, f.y, f.r * 0.88, a, a + 0.74, f.water ? 2.8 : 3.6, f.color);
          if (f.kind === 'rotor' && inner && j < 2) {
            arc(c, f.x, f.y, f.r * 0.62, -a, -a + 0.54, f.water ? 1.8 : 2.2, f.color);
          }
        }
      }
    } finally { c.restore(); }
  }

  function particles(c, b, layer) {
    if (!b.count) return;
    const minA = crowd < 0.6 ? 0.055 : 0.02;
    c.save();
    try {
      let hasAdd = false;
      if (b === vents) {
        for (let i = 0; i < b.count; ++i) {
          const f = b.items[i];
          if (f.layer === layer && f.alpha >= minA) { hasAdd = true; break; }
        }
      } else {
        const dblSmoke = fxQuality > 0.78;
        for (let i = 0; i < b.count; ++i) {
          const f = b.items[i], r = f.r;
          if (f.layer !== layer || f.alpha < minA) continue;
          if (f.rim || f.kind === 'vent') { hasAdd = true; continue; }
          c.globalAlpha = f.alpha;
          if (f.kind === 'brass') {
            if (f.z > 0.2) {
              c.globalAlpha = f.alpha * 0.35;
              oval(c, f.x + 0.6, f.y + 0.8, r * 0.78, r * 0.43, '#0b0d0a');
              c.globalAlpha = f.alpha;
            }
            c.save();
            try {
              c.translate(f.x, f.y - f.z * 0.65);
              c.rotate(f.angle);
              rect(c, -r, -r * 0.37, r * 2, r * 0.74, f.color);
              rect(c, -0.66 * r, -0.3 * r, 1.44 * r, 0.27 * r, '#fff2b0');
              if (r > 1.5) {
                rect(c, -r, -0.47 * r, 0.21 * r, 0.94 * r, '#a56829');
                rect(c, 0.87 * r, -0.33 * r, 0.19 * r, 0.66 * r, '#703415');
                if (f.z > 1 && r > 3) hasAdd = true;
              }
            } finally { c.restore(); }
          } else if (f.kind === 'flare') {
            line(c, f.x, f.y, f.x - 0.14 * f.vx, f.y - 0.14 * f.vy, r * 0.85, '#ff8e3c');
            hasAdd = true;
          } else if (f.kind === 'spark') {
            if (f.energyLife > 0 && (!energyActive() || reduced)) continue;
            line(c, f.x, f.y, f.x - 0.09 * f.vx, f.y - 0.09 * f.vy, r, f.color);
          } else if (f.kind === 'plate') {
            c.save();
            try {
              c.translate(f.x, f.y); c.rotate(f.angle);
              rect(c, -r, -r * 0.64, r * 2, r * 1.28, f.color);
              rect(c, -r, -r * 0.64, r * 2, 1, '#c1b797');
            } finally { c.restore(); }
          } else {
            oval(c, f.x, f.y, r, r * 0.83, f.color);
            if (f.kind === 'plasma' || f.kind === 'flame') {
              oval(c, f.x, f.y, r * 0.64, r * 0.59, '#fff7da');
            } else if (dblSmoke && r > 2.5 && (f.kind === 'smoke' || f.kind === 'tire')) {
              c.globalAlpha = f.alpha * 0.36;
              oval(c, f.x + 0.45 * r, f.y - 0.38 * r, 0.9 * r, 0.88 * r, f.color);
            }
          }
        }
      }
      if (hasAdd) {
        c.globalCompositeOperation = 'lighter';
        for (let i = 0; i < b.count; ++i) {
          const f = b.items[i], r = f.r;
          if (f.layer !== layer || f.alpha < minA) continue;
          if (f.rim) {
            c.globalAlpha = f.alpha;
            arc(c, f.x, f.y, r, 0, TAU, 0.55 + f.alpha, f.color);
            c.globalAlpha = 0.21 * f.alpha;
            arc(c, f.x, f.y, r * 0.84, 0, TAU, 2.2, f.color);
          } else if (f.kind === 'vent') {
            c.globalAlpha = f.alpha;
            line(c, f.x, f.y, f.x - f.vx * 0.085, f.y - f.vy * 0.085, r, f.color);
            oval(c, f.x, f.y, r, r * 0.83, f.color);
            oval(c, f.x, f.y, r * 0.64, r * 0.59, '#fff7da');
          } else if (f.kind === 'flare') {
            c.globalAlpha = f.alpha;
            oval(c, f.x, f.y, r * 1.4, r * 1.4, 'rgba(255,165,70,0.48)');
            oval(c, f.x, f.y, r * 0.72, r * 0.72, '#fff8d4');
          } else if (f.kind === 'brass' && f.z > 1 && r > 3) {
            c.save();
            try {
              c.translate(f.x, f.y - f.z * 0.65); c.rotate(f.angle);
              c.globalAlpha = f.alpha * sat(f.z / 18) * 0.43;
              oval(c, r, 0, r, r * 0.74, '#ff761b');
            } finally { c.restore(); }
          }
        }
      }
    } finally { c.restore(); }
  }

  // Tight concentric fills keep glows crisp in Canvas2D and batched in WREC.
  function halo(c, x, y, rx, ry, color, power) {
    if (crowd < 0.55) {
      c.globalAlpha = power * 0.34;
      oval(c, x, y, rx * 0.58, ry * 0.58, color);
      return;
    }
    c.globalAlpha = power * 0.17;
    oval(c, x, y, rx * 0.8, ry * 0.8, color);
    c.globalAlpha = power * 0.42;
    oval(c, x, y, rx * 0.43, ry * 0.43, color);
  }

  // Energy FX. Compile the complete sgBeam/sigChain palette once. Even a
  // foreign CSV can use the nearest baked inks without building CSS mid-frame.
  const energyColors = Object.create(null), swatches = [], extraColors = [];
  let nextColor = 0;
  function energyInk(r, g, b) {
    return 'rgb(' + Math.round(r) + ',' + Math.round(g) + ',' + Math.round(b) + ')';
  }
  function pigment(r, g, b) {
    const rgb = { r, g, b, nr:r / 255, ng:g / 255, nb:b / 255,
      core:energyInk(240 + r / 17, 240 + g / 17, 240 + b / 17),
      mid:energyInk(r, g, b), outer:energyInk(r * r / 255, g * g / 255, b * b / 255),
      hot:energyInk(153 + 0.4 * r, 153 + 0.4 * g, 153 + 0.4 * b) };
    energyColors[r + ',' + g + ',' + b] = rgb;
    swatches.push(rgb);
    return rgb;
  }
  const ion = pigment(150,225,255), electric = pigment(120,200,255), boltBlue = pigment(90,170,255);
  const hel = pigment(255,110,80), rail = pigment(200,230,255), amber = pigment(255,200,150);
  const marksman = pigment(190,235,255), pulseRed = pigment(255,120,100);
  pigment(255,140,110); pigment(255,120,90); pigment(255,215,170); pigment(255,240,220);
  pigment(200,235,255); pigment(214,236,255); pigment(255,210,150); pigment(255,210,140);
  pigment(170,230,255); pigment(255,230,190);
  for (let i = 0; i < 8; ++i) {
    pigment(i & 1 ? 255 : 0, i & 2 ? 255 : 0, i & 4 ? 255 : 0);
    extraColors.push({ csv:'', r:0, g:0, b:0, nr:0, ng:0, nb:0, core:'', mid:'', outer:'', hot:'' });
  }
  pigment(40,155,255); pigment(130,70,255); pigment(255,85,180); pigment(85,255,175);
  function parseRgb(csv) {
    if (typeof csv !== 'string' || !csv || csv.length > 32) return ion;
    const known = energyColors[csv];
    if (known) return known;
    for (let i = 0; i < extraColors.length; ++i) if (extraColors[i].csv === csv) return extraColors[i];
    let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < csv.length; ++i) {
      const ch = csv.charCodeAt(i);
      if (ch === 44) { r = g; g = b; b = 0; ++n; }
      else if (ch >= 48 && ch <= 57) b = min(255, b * 10 + ch - 48);
      else if (ch !== 32) return ion;
    }
    if (n !== 2) return ion;
    let best = ion, dist = Infinity;
    for (let i = 0; i < swatches.length; ++i) {
      const s = swatches[i], dr = r - s.r, dg = g - s.g, db = b - s.b;
      const d = dr * dr + dg * dg + db * db;
      if (d < dist) { dist = d; best = s; }
    }
    const out = extraColors[nextColor++ & 7];
    out.csv = csv; out.r = r; out.g = g; out.b = b;
    out.nr = r / 255; out.ng = g / 255; out.nb = b / 255;
    out.core = best.core; out.mid = best.mid; out.outer = best.outer; out.hot = best.hot;
    return out;
  }

  function energyActive() {
    return !(api.GFX?.fx < 0.5) && (api.isAAA?.() || (api.GFX?.tier ?? api.gfxTier?.() ?? 0) >= 2);
  }
  function energyNoise(n) {
    n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
    n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }
  const beamWidth = f => clamp(num(f.w, 1), 0.4, 6);
  const beamValid = f => validNumber(f?.x) && validNumber(f.y) && validNumber(f.x2) && validNumber(f.y2);
  const nodeValid = p => validNumber(p?.[0]) && validNumber(p[1]);
  const chainValid = pts => pts?.length >= 2 && nodeValid(pts[0]) && nodeValid(pts[1]);
  const chainColor = (f, bolt) => f.c ? parseRgb(f.c) : bolt ? boltBlue : electric;

  function resetEnergyFrame() {
    energyLights = 0;
    prelit = false;
    nativeBoltStart = -1;
  }
  function submitEnergyLight(x, y, r, cr, cg, cb, inten) {
    if (energyLights >= energyLightLimit) return;
    const gl = fort.chaosgl2;
    inten = clamp(inten, 0.45, 1.35);
    if (typeof gl?.submitLight === 'function') gl.submitLight(x, y, r, cr, cg, cb, inten);
    else if (typeof api.addChaosLight === 'function') api.addChaosLight(x, y, r, cr, cg, cb, inten);
    else return;
    ++energyLights;
  }
  function beamLights(f, k, rgb, w) {
    if (energyLights >= energyLightLimit || k < 0.035) return;
    const age = 1 - k, u = sat(age / 0.22), p = sat((age - 0.22) / 0.46), d = sat((age - 0.68) / 0.32);
    const power = u * u * (1 - d), snap = (1 - p) * (1 - p);
    if (d < 0.7) submitEnergyLight(f.x, f.y, (17 + w * 14) * (0.52 + 0.65 * power),
      rgb.nr, rgb.ng, rgb.nb, 0.45 + power * (0.38 + 0.47 * snap));
    if (age < 0.22) return;
    submitEnergyLight(f.x2, f.y2, (25 + 15 * w) * (1.12 - 0.69 * d),
      mix(rgb.nr, 1, d), mix(rgb.ng, 0.37, d), mix(rgb.nb, 0.09, d), 0.45 + power * (0.55 + 0.35 * snap));
    const dx = f.x2 - f.x, dy = f.y2 - f.y;
    if (!d && fxQuality > 0.55 && (w >= 1.6 || dx * dx + dy * dy > 160 * 160))
      submitEnergyLight(f.x + dx * 0.5, f.y + dy * 0.5, 41 + w * 16, rgb.nr, rgb.ng, rgb.nb, 0.5 + 0.2 * snap);
  }
  function chainLights(pts, k, rgb) {
    if (k < 0.1) return;
    for (let i = 0; i < pts.length && energyLights < energyLightLimit; ++i) {
      const q = pts[i];
      if (nodeValid(q)) submitEnergyLight(q[0], q[1], (i ? 19 : 24) + k * 13,
        rgb.nr, rgb.ng, rgb.nb, 0.45 + k * (i ? 0.59 : 0.77));
    }
  }

  // ChaosGL2 harvests lights BEFORE WREC draws, and drawWorldStart follows
  // recording. Supply this frame's lights here, once, even on paused frames.
  function prepareEnergyLights() {
    resetEnergyFrame();
    if (!run || !energyActive()) return false;
    const sig = run.sgfx || EMPTY, fx = run.fx || EMPTY;
    for (let i = 0; i < sig.length && energyLights < energyLightLimit; ++i) {
      const f = sig[i], k = sat(f.life / f.max);
      if (f.k === 'beam' && beamValid(f)) beamLights(f, k, parseRgb(f.c), beamWidth(f));
      else if (f.k === 'arc' && chainValid(f.pts)) chainLights(f.pts, k, chainColor(f, false));
    }
    // The native renderer draws legacy bolts as straight ribbons, bypassing
    // drawFx. Remember where to add their leaders in the world additive pass.
    for (let i = 0; i < fx.length; ++i) {
      const f = fx[i];
      if (f.k !== 'bolt' || !chainValid(f.pts)) continue;
      if (nativeBoltStart < 0) nativeBoltStart = i;
      if (energyLights >= energyLightLimit) break;
      chainLights(f.pts, sat(f.life / f.max), chainColor(f, true));
    }
    prelit = true;
    return false;
  }

  function energyImpact(x, y, normal, r, seed, rgb, delay, life, zap) {
    const spot = reserve(energyImpacts, life, reduced ? 0.38 : 1, rgb.outer);
    spot.x = x; spot.y = y; spot.r = r; spot.normal = normal; spot.seed = seed;
    spot.hot = rgb.hot; spot.delay = delay; spot.electric = zap;
    const count = min(energySparks, zap ? (fxQuality > 0.7 ? 3 : 2) : 3 + (2.9 * fxQuality | 0));
    energySparks -= count;
    for (let j = 0; j < count; ++j) {
      const h = seed + j * 17, z = energyNoise(h);
      const a = normal + ((j + z) / count - 0.5) * (zap ? 3.9 : 2.32);
      const v = (zap ? 44 : 66) + energyNoise(h + 1) * (zap ? 54 : 76);
      const ttl = (zap ? 0.12 : 0.22) + 0.13 * energyNoise(h + 2);
      const spark = puff('spark', x, y, cos(a) * v, sin(a) * v, 0.57 + z * 0.69, ttl + delay,
        j & 1 ? (zap ? rgb.mid : '#ffab46') : rgb.hot, 0.96, ENEMY);
      if (spark) {
        spark.energyLife = ttl; spark.gravity = zap ? 48 : 174;
        if (delay) spark.alpha = 0;
      }
    }
  }
  function onEnergyBeam(f) {
    if (!run || !energyImpacts.limit || !energyActive() || !beamValid(f)) return;
    const life = clamp(num(f.max, 0.16), 0.01, 1);
    energyImpact(f.x2, f.y2, atan2(f.y2 - f.y, f.x2 - f.x) + PI, 2.4 + 1.45 * beamWidth(f),
      num(f.seed) * 65536 | 0, parseRgb(f.c), life * 0.22, max(0.42, life + 0.18), false);
  }
  function onEnergyArc(f) {
    if (!run || !energyImpacts.limit || !energyActive() || !chainValid(f?.pts)) return;
    const pts = f.pts, rgb = chainColor(f, false), seed = num(f.seed) * 65536 | 0;
    const n = min(pts.length - 1, 12, energyImpacts.limit);
    for (let i = 1; i <= n; ++i) {
      const a = pts[i - 1], b = pts[i];
      if (nodeValid(a) && nodeValid(b)) energyImpact(b[0], b[1], atan2(a[1] - b[1], a[0] - b[0]),
        3.1, seed + 101 * i, rgb, 0, 0.34, true);
    }
  }
  function drawEnergyImpacts(c) {
    for (let i = 0; i < energyImpacts.count; ++i) {
      const f = energyImpacts.items[i], age = f.maxLife - f.life - f.delay;
      if (age < 0 || f.alpha < 0.04) continue;
      const d = age / (f.maxLife - f.delay), k = f.opacity * (1 - d);
      const zap = f.electric, r = f.r, x = f.x, y = f.y;
      const heat = reduced ? 0.64 : 0.84 + 0.16 * sin(time * 45 + f.seed);
      const col = zap ? f.color : '#ff631d';
      c.globalAlpha = 0.22 * k * heat;
      oval(c, x, y, r * (2.3 - d), r * (1.9 - d), col);
      c.globalAlpha = 0.7 * k;
      oval(c, x, y, r * (0.88 - 0.49 * d), r * (0.74 - 0.42 * d), zap ? f.hot : '#ff9d39');
      if (reduced || fxQuality < 0.45) continue;
      c.globalAlpha = 0.34 * k * k;
      arc(c, x, y, r * (1.4 + 4.3 * sqrt(d)), 0, TAU, 0.64 + k * 0.64, col);
      c.globalAlpha = k * heat;
      oval(c, x + cos(f.normal) * r * 0.38, y + sin(f.normal) * r * 0.38,
        r * 0.47 * heat, r * 0.32 * heat, f.hot);
    }
  }

  // One hop or one winding of a shaft at a time. Stroke the same path for
  // every layer so the white filament never slips off its coloured sheath.
  const _lx = new Float32Array(33), _ly = new Float32Array(33);
  const _bx = new Float32Array(5), _by = new Float32Array(5);
  function traceEnergy(c, n) {
    c.beginPath(); c.moveTo(_lx[0], _ly[0]);
    for (let j = 1; j <= n; ++j) c.lineTo(_lx[j], _ly[j]);
  }
  function energyStroke(c, w, col, alpha) {
    c.globalAlpha = alpha; c.lineWidth = w; c.strokeStyle = col; c.stroke();
  }
  function plasmaCore(c, x, y, r, rgb, power, star) {
    halo(c, x, y, r * 3.55, r * 3.27, rgb.outer, power);
    c.globalAlpha = power * 0.69;
    oval(c, x, y, r, r * 0.93, rgb.mid);
    if (star && !reduced && fxQuality >= 0.45) {
      c.globalAlpha = power * 0.53;
      oval(c, x, y, r * 3.18, r * 0.14, rgb.hot);
      oval(c, x, y, r * 0.12, r * 2.31, rgb.hot);
    }
    c.globalAlpha = power;
    oval(c, x, y, r * 0.53, r * 0.49, rgb.core);
  }
  function capacitor(c, x, y, r, u, seed, rgb, full) {
    const pull = 1 - u, power = 0.24 + 0.76 * u * u;
    const radius = r * (0.22 + 1.24 * pull * pull);
    if (!reduced) {
      const n = fxQuality < 0.55 ? (full ? 3 : 2) :
        full ? 4 + (energyNoise(seed) * 3 | 0) : 3 + (seed & 1);
      const spin = TAU * energyNoise(seed + 1) + u * 1.16;
      c.beginPath();
      for (let j = 0; j < n; ++j) {
        const h = seed + j * 23, a = spin + (j + 0.36 * energyNoise(h + 2)) * TAU / n;
        const dx = cos(a), dy = sin(a), reach = r * (0.33 + pull * (1.68 + energyNoise(h + 3)));
        const bend = reach * (0.12 + energyNoise(h ^ (time * 24 | 0)) * 0.19);
        c.moveTo(x + dx * reach, y + dy * reach);
        c.lineTo(x + dx * reach * 0.64 - dy * bend, y + dy * reach * 0.64 + dx * bend);
        c.lineTo(x + dx * reach * 0.4 + dy * bend * 0.18, y + dy * reach * 0.4 - dx * bend * 0.18);
        c.lineTo(x + dx * radius * 0.36, y + dy * radius * 0.36);
      }
      if (full && fxQuality > 0.55) energyStroke(c, 1.92, rgb.outer, 0.22 + power * 0.16);
      energyStroke(c, full ? 0.81 : 0.59, rgb.hot, 0.23 + power * 0.54);
      c.globalAlpha = 0.29 + 0.64 * power;
      arc(c, x, y, radius, 0, TAU, 0.59 + 0.68 * power, rgb.mid);
    }
    plasmaCore(c, x, y, r * (0.22 + 0.55 * power), rgb, reduced ? 0.45 : power, full || u > 0.72);
  }
  function pilot(c, len, w, px, seed, rgb, u) {
    capacitor(c, 0, 0, 4.2 + 1.56 * w, u, seed, rgb, true);
    c.globalAlpha = 0.28 + 0.43 * u;
    line(c, 0, 0, len, 0, max(0.44, min(0.91, px * 0.72)), rgb.hot);
    if (!reduced && len > 12) {
      const n = fxQuality < 0.55 ? 1 : 3, step = seed ^ (time * 24 | 0);
      const span = min(7, len * 0.08);
      c.beginPath();
      for (let i = 0; i < n; ++i) {
        const h = step + i * 7, x = span + (len - 2 * span) * (i + energyNoise(h)) / n;
        const y = (energyNoise(h + 1) - 0.5) * 3.8;
        c.moveTo(x - span, 0); c.lineTo(x - span * 0.2, y);
        c.lineTo(x + span * 0.32, -y * 0.62); c.lineTo(x + span, 0);
      }
      energyStroke(c, 0.56, rgb.mid, 0.61);
    }
    plasmaCore(c, len, 0, 0.98 + u * 0.85, rgb, 0.51 + 0.41 * u, true);
  }

  // Local +X follows the beam. A compressed full arc records as a single
  // instanced ring in WREC, including the backwards recoil front.
  function pressureRing(c, x, radius, width, alpha, color) {
    c.save();
    try {
      c.translate(x, 0); c.scale(0.32, 1);
      c.globalAlpha = alpha;
      arc(c, 0, 0, radius, 0, TAU, width, color);
    } finally { c.restore(); }
  }
  function beamWave(c, len, w, rgb, phase, alpha, cooling) {
    if (len < 4 || reduced) return;
    const n = min(32, max(6, Math.ceil((7 + len / 9) * fxQuality)));
    const turns = min(n * 0.25, 1.18 + len * 0.014) * TAU;
    const amplitude = cooling ? 0.51 + w * 0.36 : 1.23 + w * 0.94;
    _lx[0] = _ly[0] = _ly[n] = 0; _lx[n] = len;
    for (let j = 1; j < n; ++j) {
      const q = j / n;
      _lx[j] = len * q;
      _ly[j] = sin(q * turns - phase) * (4 * q * (1 - q)) * amplitude;
    }
    traceEnergy(c, n);
    energyStroke(c, max(0.62, w * (cooling ? 1.18 : 0.74)), rgb.mid, alpha);
    if (!cooling && fxQuality > 0.74 && len > 48) {
      for (let j = 1; j < n; ++j) _ly[j] = -_ly[j];
      traceEnergy(c, n);
      energyStroke(c, max(0.47, w * 0.45), rgb.hot, alpha * 0.61);
    }
  }
  function impactSpray(c, x, y, normal, r, seed, rgb, t, power, zap) {
    if (reduced || power < 0.06) return;
    const n = Math.ceil((zap ? 4 : 8) * fxQuality), travel = t * (2 - t);
    for (let j = 0; j < n; ++j) {
      const h = seed + 31 * j;
      const a = normal + ((j + energyNoise(h)) / n - 0.5) * (zap ? 4.8 : 2.65);
      const dx = cos(a), dy = sin(a);
      const d = r * (0.71 + travel * (1.7 + 3.35 * energyNoise(h + 3)));
      const l = r * (0.5 + energyNoise(h + 4)) * (1 - 0.49 * t);
      const tx = x + dx * d, ty = y + dy * d;
      c.globalAlpha = power * (0.64 + 0.36 * energyNoise(h + 5));
      line(c, tx, ty, tx + dx * l, ty + dy * l, 0.62 + (j & 1) * 0.36, j & 1 ? rgb.hot : rgb.core);
      if (!zap && !(j & 1) && fxQuality > 0.52)
        oval(c, tx + dx * l, ty + dy * l, 0.96, 0.8, '#ffd383');
    }
  }
  function discharge(c, len, w, seed, rgb, p) {
    const tail = 1 - p, snap = reduced ? 0 : tail * tail * tail;
    const r = 2.4 + w * 1.45, power = reduced ? 0.64 : 0.76 + 0.24 * tail;
    const phase = TAU * energyNoise(seed) + p * 12;
    c.globalAlpha = (0.18 + snap * 0.13) * power;
    line(c, 0, 0, len, 0, w * (5.2 + 2.4 * snap), rgb.outer);
    beamWave(c, len, w, rgb, phase, power * 0.74, false);
    c.globalAlpha = 0.66 * power;
    line(c, 0, 0, len, 0, w * (2.1 + 0.8 * snap), rgb.mid);
    c.globalAlpha = power;
    line(c, 0, 0, len, 0, max(0.7, w * 0.72), rgb.core);

    if (!reduced) {
      const blast = r * (0.88 + 1.36 * snap);
      c.globalAlpha = 0.26 + 0.23 * snap;
      oval(c, blast, 0, 1.36 * blast, 0.78 * blast, rgb.outer);
      oval(c, blast * 0.68, 0, 1.12 * blast, 0.36 * blast, rgb.hot);
      pressureRing(c, -r * p, r * (1.09 + 2.68 * sqrt(p)), 0.79 + snap, 0.68 * tail, rgb.mid);
      const count = len < 18 ? 0 : fxQuality < 0.55 ? 1 : fxQuality < 0.8 || len < 115 ? 2 : 3;
      for (let j = 0; j < count; ++j) {
        const q = p * (1 + (count - 1) * 0.21) - j * 0.21;
        if (q <= 0 || q >= 1) continue;
        const x = q * len, size = r * (0.61 + 0.55 * q);
        pressureRing(c, x, size, 0.72 + 0.56 * q, 0.42 + q * 0.47, rgb.hot);
        c.globalAlpha = 0.27 + q * 0.48;
        oval(c, x - size, 0, size * 1.8, size * 0.35, rgb.mid);
      }
    }
    plasmaCore(c, 0, 0, r * (0.8 + 0.59 * snap), rgb, power, true);

    const boil = reduced ? 1 : 1 + 0.13 * sin(phase * 1.7);
    const hit = r * (1 + 0.58 * snap) * boil;
    if (!reduced) {
      c.globalAlpha = 0.68 * tail;
      arc(c, len, 0, r * (1.18 + 3.6 * sqrt(p)), 0, TAU, 0.72 + 0.9 * tail, rgb.hot);
      impactSpray(c, len, 0, PI, r, seed, rgb, p, tail, false);
    }
    c.globalAlpha = 0.16 + 0.18 * p;
    oval(c, len, 0, 1.39 * hit, 1.61 * hit, '#ff7125');
    plasmaCore(c, len, 0, hit, rgb, power, true);
  }
  function dissipate(c, len, w, seed, rgb, d) {
    const k = 1 - d, r = 2.4 + 1.45 * w, power = k * (reduced ? 0.56 : 0.76);
    c.globalAlpha = power * k * 0.29;
    line(c, 0, 0, len, 0, w * (1.2 + k), rgb.outer);
    beamWave(c, len, w, rgb, TAU * energyNoise(seed) + 12 + d * 4, power * 0.6, true);
    c.globalAlpha = power * k;
    line(c, 0, 0, len, 0, max(0.38, max(0.7, w * 0.72) * k), rgb.hot);
    halo(c, 0, 0, r * 2.38, r * 1.86, '#ff9336', power);
    c.globalAlpha = power;
    oval(c, 0, 0, r * (0.3 + k * 0.44), r * 0.52, rgb.hot);
    halo(c, len, 0, r * 3.1, r * 2.58, '#ff6622', k);
    plasmaCore(c, len, 0, r * (0.55 + 0.45 * k), rgb, power * k, false);
  }
  function drawEnergyBeam(f, k, lo, px, c) {
    if (!enabled(c) || lo || !energyActive() || !beamValid(f)) return false;
    k = sat(k);
    if (!k) return true;
    const age = 1 - k, dx = f.x2 - f.x, dy = f.y2 - f.y, len = sqrt(dx * dx + dy * dy);
    const rgb = parseRgb(f.c), seed = num(f.seed) * 65536 | 0, w = beamWidth(f);
    if (!prelit) beamLights(f, k, rgb, w);
    c.save();
    try {
      c.globalCompositeOperation = 'lighter';
      c.translate(f.x, f.y); c.rotate(atan2(dy, dx));
      if (age < 0.22) pilot(c, len, w, num(px, 1), seed, rgb, sat(age / 0.22));
      else if (age < 0.68) discharge(c, len, w, seed, rgb, sat((age - 0.22) / 0.46));
      else dissipate(c, len, w, seed, rgb, sat((age - 0.68) / 0.32));
    } finally { c.restore(); }
    return true;
  }

  function fork(c, vertex, dx, dy, len, side, h, rgb, scale, k) {
    const a = side * (25 + 20 * energyNoise(h)) * (PI / 180);
    const co = cos(a), si = sin(a), reach = min(34 * scale, len * (0.22 + 0.22 * energyNoise(h + 1)));
    const ux = dx * co - dy * si, uy = dy * co + dx * si;
    const n = fxQuality > 0.65 && (h & 1) ? 4 : 3;
    const x = _bx[0] = _lx[vertex], y = _by[0] = _ly[vertex];
    for (let j = 1; j <= n; ++j) {
      const off = j === n ? 0 : (energyNoise(h + 5 * j) - 0.5) * reach * 0.27;
      const along = reach * j / n;
      _bx[j] = x + ux * along - uy * off;
      _by[j] = y + uy * along + ux * off;
    }
    for (let j = 1; j <= n; ++j) {
      const w = 2 * scale * (1 - 0.6 * (j - 1) / (n - 1));
      c.beginPath(); c.moveTo(_bx[j - 1], _by[j - 1]); c.lineTo(_bx[j], _by[j]);
      energyStroke(c, 0.52 * w, rgb.mid, 0.72 * k);
      energyStroke(c, 0.28 * w, rgb.core, 0.75 * k);
    }
    if (fxQuality > 0.68 && energyNoise(h + 2) < 0.39) {
      const q = reach * 0.34;
      c.beginPath(); c.moveTo(_bx[2], _by[2]);
      c.lineTo(_bx[2] + (ux - uy * side) * q * 0.45, _by[2] + (uy + ux * side) * q * 0.45);
      c.lineTo(_bx[2] + (ux - uy * side * 0.32) * q, _by[2] + (uy + ux * side * 0.32) * q);
      energyStroke(c, 0.43 * scale, rgb.hot, 0.61 * k);
    }
  }
  function electricNode(c, x, y, normal, h, k, rgb, scale, origin) {
    const r = (origin ? 4.1 : 3.44) * scale, t = 1 - k;
    plasmaCore(c, x, y, r * (0.73 + 0.27 * k), rgb, reduced ? k * 0.54 : k, origin || k > 0.64);
    if (reduced) return;
    if (!origin) {
      c.globalAlpha = 0.66 * k * k;
      arc(c, x, y, r * (1.09 + 3.63 * sqrt(t)), 0, TAU, scale * (0.59 + 0.53 * k), rgb.mid);
      impactSpray(c, x, y, normal, r, h, rgb, t, k, true);
    }
    // Corona fingers strike out radially. At a contact they crawl sideways
    // around the struck surface, all in a single stroked path per node.
    const count = fxQuality < 0.55 ? 1 : origin ? 3 : 2 + (h & 1);
    c.beginPath();
    for (let j = 0; j < count; ++j) {
      const s = h + j * 41, a = TAU * (j + 0.6 * energyNoise(s)) / count;
      const dx = cos(a) * r, dy = sin(a) * r;
      const span = 1.65 + 0.83 * energyNoise(s + 1), bend = 0.36 + 0.36 * energyNoise(s + 2);
      if (origin) {
        c.moveTo(x + dx * 0.55, y + dy * 0.55);
        c.lineTo(x + dx * 1.14 - dy * bend, y + dy * 1.14 + dx * bend);
        c.lineTo(x + dx * 1.46, y + dy * 1.46);
        c.lineTo(x + dx * span - dy * 0.28, y + dy * span + dx * 0.28);
      } else {
        c.moveTo(x + dx * 0.69, y + dy * 0.69);
        c.lineTo(x + dx * span - dy * bend, y + dy * span + dx * bend);
        c.lineTo(x + dx * 0.91 - dy * 1.05, y + dy * 0.91 + dx * 1.05);
        c.lineTo(x + dx * bend - dy * span, y + dy * bend + dx * span);
      }
    }
    if (fxQuality > 0.6) energyStroke(c, 1.64 * scale, rgb.outer, 0.4 * k);
    energyStroke(c, 0.63 * scale, rgb.hot, 0.89 * k);
  }
  function drawForkedLightning(c, pts, seed, k, rgb, scale, isBolt) {
    if (k <= 0) return;
    if (!prelit) chainLights(pts, k, rgb);
    seed = num(seed, pts[0][0] * 0.73 + pts[0][1] * 0.37);
    const step = reduced ? 0 : Math.floor(time * 24 + seed * 0.17);
    const key = (seed * 65536 | 0) ^ Math.imul(step, 0x9e3779b1);
    const busy = crowd < 0.55 || fxQuality < 0.55;
    const n = busy || reduced ? 6 : isBolt || fxQuality > 0.78 ? 8 : 7;
    electricNode(c, pts[0][0], pts[0][1], 0, key, k, rgb, scale, true);
    for (let i = 1; i < pts.length; ++i) {
      const a = pts[i - 1], b = pts[i];
      if (!nodeValid(a) || !nodeValid(b)) continue;
      const x = a[0], y = a[1], dx = b[0] - x, dy = b[1] - y;
      const len = sqrt(dx * dx + dy * dy), h = key ^ Math.imul(i, 0x85ebca6b);
      if (len > 0.01) {
        const ux = dx / len, uy = dy / len;
        const span = min(len * 0.135, (isBolt ? 9.6 : 7.4) * scale) * motion;
        _lx[0] = x; _ly[0] = y; _lx[n] = b[0]; _ly[n] = b[1];
        for (let j = 1; j < n; ++j) {
          const q = (j + (energyNoise(h + j) - 0.5) * 0.61) / n;
          const off = (energyNoise(h - j) * 2 - 1) * span * (0.63 + 1.48 * q * (1 - q));
          _lx[j] = x + dx * q - uy * off;
          _ly[j] = y + dy * q + ux * off;
        }
        traceEnergy(c, n);
        energyStroke(c, 5.4 * scale, rgb.outer, 0.28 * k);
        energyStroke(c, 2.0 * scale, rgb.mid, 0.80 * k);
        energyStroke(c, 0.78 * scale, rgb.core, 0.96 * k);
        const branches = reduced || len < 3 ? 0 : busy ? 1 + (energyNoise(h) < fxQuality ? 1 : 0) : 2 + (h & 1);
        for (let j = 0; j < branches; ++j) {
          const s = h + 71 * (j + 1);
          const v = 1 + ((j + 0.2 + 0.6 * energyNoise(s)) * (n - 2) / branches | 0);
          fork(c, v, ux, uy, len, (h + j) & 1 ? -1 : 1, s, rgb, scale, k);
        }
      }
      electricNode(c, b[0], b[1], atan2(-dy, -dx), h, k, rgb, scale, false);
    }
  }
  function drawEnergyArc(f, k, lo, px, c) {
    if (!enabled(c) || lo || !energyActive() || !chainValid(f?.pts)) return false;
    c.save();
    try {
      c.globalCompositeOperation = 'lighter';
      drawForkedLightning(c, f.pts, f.seed, sat(k), chainColor(f, false), clamp(num(px, 1), 1, 1.35), false);
    } finally { c.restore(); }
    return true;
  }
  function drawEnergyBolt(f, k, t, c) {
    if (!enabled(c) || !energyActive() || !chainValid(f?.pts)) return false;
    const cap = c.lineCap, join = c.lineJoin;
    c.save();
    try {
      c.globalCompositeOperation = 'lighter';
      c.lineCap = c.lineJoin = 'round';
      drawForkedLightning(c, f.pts, f.seed, sat(k), chainColor(f, true), 1.14, true);
    } finally {
      // WREC's transform stack does not track these two plain properties.
      c.lineCap = cap; c.lineJoin = join;
      c.restore();
    }
    return true;
  }

  function canSpool() {
    if (reduced || !energyActive()) return false;
    for (let j = 0; j < 2; ++j) {
      const list = (j ? run.sky : run.enemies) || EMPTY;
      for (let i = 0; i < list.length; ++i) {
        const e = list[i];
        if (e && !e.dead && !(e.hp <= 0)) return true;
      }
    }
    return false;
  }
  function chargeClock(u, kind) {
    if (u._boDown || u.dead || u.stun > 0 || u.svc) return 0;
    let cd = u.cd;
    if (kind === 'arty') cd = num(cd, run.artyT);
    else if (kind === 'gunship') {
      // cd covers deployment. Subsequent HEL rotations reload on gr.l.
      if (u.gs || u.gk === 'l') return 0;
      if (!(cd > 0)) cd = u.gr?.l;
    }
    if (!(cd > 0 && cd <= 0.28)) return 0;
    if (kind === 'tesla') return cd;
    if (kind !== 'sniper' && kind !== 'turret' && kind !== 'tank' && kind !== 'truck' &&
        kind !== 'heli' && kind !== 'gunship' && kind !== 'arty') return 0;
    if (u.fuel != null && (kind === 'heli' ? !(u.alt > 0.6) : u.fuel <= 0)) return 0;
    return api.sg?.(kind, 'instant') ? cd : 0;
  }
  function chargeMount(c, u, kind, cd) {
    const p = u._anim, seed = num(p?.seed) * 65536 | 0, q = 1 - cd / 0.28;
    const x = num(p?.x, u.x), y = num(p?.y, u.y), a = num(p?.angle, num(u.ang));
    const t = kind === 'sniper' || kind === 'tesla' || kind === 'turret' ? p.tier : tier(kind);
    let length, pivot = 0, sep = 0, ang = a, rgb = ion, r = 5.2;
    if (kind === 'tesla') {
      length = p.muzzle * p.scale;
      if (t === 3) sep = (customMounts ? 3.48 : 3.6) * p.scale;
      rgb = api.sg?.('tesla', 'instant') ? hel : electric;
    } else if (kind === 'sniper') {
      length = ((customMounts ? modelSniper : sniperTip)[t] || sniperTip[0]) * p.scale;
      rgb = marksman;
    } else if (kind === 'turret') {
      length = ((customMounts ? modelTurret : turretTip)[t] || turretTip[0]) * p.scale;
      if (t === 1) sep = 1.22 * p.scale;
    } else if (kind === 'arty') {
      const stage = t >= 3 ? t : max(t, min(2, num(api.artyTier?.(), 1) - 1));
      length = customMounts ? modelArty[stage] || 25.4 : stage >= 4 ? 32 : 16;
      rgb = rail; r = 7.1;
    } else {
      const model = !!fort.models?.enabled;
      ang = p.turretAngle;
      if (kind === 'tank') {
        length = ((tankBarrel[t] || 17.5) + (model ? 1 : 1.4) - 2.16 * p.recoil) * p.scale;
        if (model && !t) length *= 0.91;
        rgb = amber; r = 6.8;
      } else if (kind === 'truck') {
        pivot = (t >= 3 ? -2 : -3.5) * p.scale;
        length = ((truckTip[t] || 9.3) - 0.43 * p.recoil) * p.scale;
        rgb = pulseRed;
      } else {
        const size = num(api.US?.heli, 2);
        pivot = (t === 4 ? 9 : t === 3 ? 10.8 : t ? 8.61 : 6.78) * size;
        length = ((chinTip[t] || 4) - 0.53 * p.recoil) * size;
        if (model) {
          const rel = ang - a;
          const lx = (pivot + length * cos(rel)) * p.scaleX, ly = length * sin(rel) * p.scaleY;
          capacitor(c, x + lx * cos(a) - ly * sin(a), y + lx * sin(a) + ly * cos(a), r, q, seed, rgb, false);
          return;
        }
      }
    }
    const dx = cos(ang), dy = sin(ang);
    const tx = x + pivot * cos(a) + length * dx, ty = y + pivot * sin(a) + length * dy;
    capacitor(c, tx - dy * sep, ty + dx * sep, r, q, seed, rgb, false);
    if (sep) capacitor(c, tx + dy * sep, ty - dx * sep, r, q, seed + 17, rgb, false);
  }
  function chargeGunship(c, p, banked) {
    const wing = tier('gunship') === 4, scale = num(api.US?.gunship, 2.2);
    const x = (wing ? 12.8 : 6.3) * scale, y = (wing ? 0 : -1.6) * scale;
    capacitor(c, banked ? x * p.scaleX : x, banked ? y * p.scaleY : y, 6.7,
      1 - p.chargeCd / 0.28, p.seed * 65536 | 0, hel, false);
  }

  function radarArt(c, p, batched) {
    const a = p.sweepAngle, r = 25 * p.scale;
    c.save();
    try {
      c.translate(p.x, p.y);
      if (!batched) c.globalCompositeOperation = 'lighter';
      // Swept concentric arc strokes stay 100% inside WREC's instanced batch (zero polygon flushes).
      c.lineCap = 'butt';
      c.globalAlpha = 0.095 * motion;
      arc(c, 0, 0, r * 0.80, a - 0.65, a, r * 0.34, '#28ee91');
      c.globalAlpha = 0.075 * motion;
      arc(c, 0, 0, r * 0.48, a - 0.65, a, r * 0.30, '#28ee91');
      c.globalAlpha = 0.055 * motion;
      arc(c, 0, 0, r * 0.20, a - 0.65, a, r * 0.26, '#28ee91');
      c.lineCap = 'round';
      c.globalAlpha = 0.2 * motion;
      arc(c, 0, 0, r, a - 1.13, a + 0.04, 0.85, '#76ffc2');
      arc(c, 0, 0, r * 0.68, a - 0.6, a, 0.65, '#76ffc2');
      const x = r * cos(a), y = r * sin(a);
      line(c, 0, 0, x, y, 2.8, '#35ed8a');
      c.globalAlpha = 0.78 * motion;
      line(c, 0, 0, x, y, 0.92, '#98ffd4');
      if (p.blip > 0.025) {
        c.globalAlpha = p.blip * motion;
        oval(c, p.blipX, p.blipY, 1.5, 1.5, '#b5ffdf');
        arc(c, p.blipX, p.blipY, 2 + 4 * (1 - p.blip), 0, TAU, 1.1, '#49ffa7');
      }
    } finally { c.restore(); }
  }

  function ciwsArt(c, p, batched) {
    const spin = p.barrelSpin * motion, heat = p.heat;
    if (spin < 0.024 && heat < 0.025) return;
    c.save();
    try {
      local(c, p); c.scale(p.scale, p.scale);
      if (!batched) c.globalCompositeOperation = 'lighter';
      const x = p.muzzle, twin = p.tier === 3, bars = crowd < 0.55 ? 3 : 4;
      for (let j = 0; j < (twin ? 2 : 1); ++j) {
        const y = twin ? (j ? 1 : -1) * (customMounts ? 3.48 : 3.6) : 0;
        if (heat > 0.02) {
          halo(c, x - 1.7, y, 5.8, 3.0, '#ff651a', heat * 0.84);
          c.globalAlpha = heat * 0.61;
          line(c, x * 0.53, y, x, y, 1.48, '#ff7337');
          c.globalAlpha = heat * heat * 0.82;
          oval(c, x, y, 1.16, 0.78, '#fff2c7');
        }
        if (spin < 0.024) continue;
        for (let i = 0; i < bars; ++i) {
          const a = p.barrelPhase + i * TAU / bars, offset = sin(a) * 1.21;
          c.globalAlpha = spin * (0.26 + 0.18 * cos(a));
          line(c, x * 0.49, y + offset * 0.8, x, y + offset, 0.54, '#f6e7ca');
          arc(c, x, y, 1.52, a, a + spin * 1.24, 0.62, '#ffdc96');
        }
      }
    } finally { c.restore(); }
  }

  // Tapered multi-ellipse flame plume stays 100% in WREC's instanced batch (zero polygon flushes).
  function flameJet(c, length, y, w, bend, color, power) {
    c.globalAlpha = power;
    oval(c, length * 0.28, y + bend * 0.25, length * 0.34, w * 0.62, color);
    oval(c, length * 0.58, y + bend * 0.65, length * 0.38, w * 0.48, color);
    oval(c, length * 0.84, y + bend * 0.62, length * 0.22, w * 0.26, color);
  }

  function bunkerArt(c, batched) {
    if (!flameLength) return;
    const charge = flameHel && !reduced && energyActive();
    const cd = num(run.lzT, 0.1) - 0.1 + num(run.flameT);
    for (let i = 0; i < 3; ++i) {
      const a = portAngles[i], q = time * 28 + i * 4.3, pulse = sin(q) * motion;
      const len = flameLength * (0.94 + pulse * 0.09);
      c.save();
      try {
        c.translate(cos(a) * flameBase, sin(a) * flameBase); c.rotate(a);
        if (!batched) c.globalCompositeOperation = 'lighter';
        if (flameHel) {
          halo(c, 0, 0, 11, 9, '#805fff', 0.72 + 0.18 * pulse);
          halo(c, 1.6, 0, 7.2, 5.0, '#32dbff', 0.8);
          c.globalAlpha = 0.64 + 0.17 * pulse;
          line(c, -1, 0, 7 + 1.6 * pulse, 0, 1.3, '#a4f8ff');
          oval(c, 0, 0, 2.2, 1.4, '#eeffff');
          arc(c, 0, 0, 3.8 + 0.56 * pulse, -1.18, 1.18, 0.83, '#84ecff');
          arc(c, 0, 0, 5.1 - 0.56 * pulse, -0.86, 0.86, 0.58, '#db9dff');
          if (charge) capacitor(c, 0, 0, 5.8, sat(1 - cd / 0.2), 311 + i * 47, ion, false);
        } else {
          const w = 3.6 + len * 0.12, bend = 2.4 * cos(q * 0.78) * motion;
          halo(c, len * 0.32, 0, len * 0.78, w * 2.2, '#ff5e11', 0.5 + pulse * 0.1);
          flameJet(c, len, 0, w, bend, '#ff4613', 0.54);
          if (fxQuality > 0.45) {
            for (let j = -1; j <= 1; j += 2) {
              const flick = sin(q * 1.65 + 2.1 * j) * motion;
              flameJet(c, len * (0.69 + 0.22 * flick), j * 0.92, w * 0.56,
                bend + j * w * 0.6, '#ff8d19', 0.46);
            }
          }
          flameJet(c, len * (0.72 - 0.09 * pulse), 0, w * 0.56, bend * 0.78, '#ffbb38', 0.77);
          flameJet(c, len * (0.38 + 0.08 * pulse), 0, w * 0.31, bend * 0.4, '#fff1ad', 0.85);
        }
      } finally { c.restore(); }
    }
  }

  function towCable(c, p, w, air) {
    const dx = num(w.x, p.x) - p.x, dy = num(w.y, p.y) - p.y;
    const d = sqrt(dx * dx + dy * dy);
    if (!(d > 1 && d < 400)) return;
    const hitch = min(air ? 10 : 24, d * 0.49);
    const x = p.x - cos(p.angle) * hitch, y = p.y - sin(p.angle) * hitch;
    const u = p.x + dx * 0.84, v = p.y + dy * 0.84;
    const sag = min(9, d * 0.15) * (1 - p.cableTension * 0.86);
    const mx = (x + u) * 0.5 - dy / d * p.cableSway * 2;
    const my = (y + v) * 0.5 + dx / d * p.cableSway * 2 + sag * 2;
    // Quadratic approximation to a shallow catenary. Keep both ends fixed.
    c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(mx, my, u, v);
    c.strokeStyle = '#191b1b'; c.lineWidth = 2.05; c.stroke();
    c.strokeStyle = '#aca891'; c.lineWidth = 0.73; c.stroke();
    oval(c, u, v, 1.56, 1.56, '#eab453');
  }

  function crewCables(c, site, air) {
    const list = site?.crews || EMPTY;
    for (let i = 0; i < list.length; ++i) {
      const crew = list[i], p = crew._anim;
      if (!p || crew.st === 'home' || !p.hooked || !crew.w) continue;
      towCable(c, p, crew.w, air);
    }
  }

  function crewStrobes(c, site, air, batched) {
    const list = site?.crews || EMPTY;
    for (let i = 0; i < list.length; ++i) {
      const crew = list[i], p = crew._anim;
      if (!p || crew.st === 'home') continue;
      c.save();
      try {
        local(c, p);
        if (!batched) c.globalCompositeOperation = 'lighter';
        for (let j = 0; j < (air ? 1 : 2); ++j) {
          const x = air ? (customMounts ? -1.68 : 0) : 10.2;
          const y = air ? (customMounts ? -5.42 : -5.8) : j ? 8.82 : -8.82;
          const a = p.strobePhase + j * PI, f = max(0, sin(a));
          const power = reduced ? 0.45 : 0.21 + f * f * f * 0.78;
          halo(c, x, y, 7.8, 6.8, '#ff8d16', power);
          c.globalAlpha = power;
          oval(c, x, y, 1.54, 1.35, '#ffd169');
          if (!reduced) line(c, x, y, x + 6 * cos(a), y + 6 * sin(a), 1.05, '#ffb735');
        }
      } finally { c.restore(); }
    }
  }

  function enemyAccent(c, e, p, batched) {
    const robot = !!e.robo, pulse = p.deflect;
    if (!robot && pulse <= 0) return;
    c.save();
    try {
      if (!batched) c.globalCompositeOperation = 'lighter';
      if (robot) {
        local(c, p);
        const k = p.scale, scan = sin(time * 5.7 + p.seed) * motion;
        const center = e.type === 'shooter' || e.type === 'technical' || e.type === 'apc' ||
          e.type === 'ifv' || e.type === 'mbt' || e.type === 'boss';
        const x = k * (7.61 + (p.moving ? 0.15 * sin(2 * p.quadPhase) : 0));
        if (customTroops && center) c.translate(0, -1.36 * k);
        const glow = 0.42 + 0.42 * scan * scan;
        // Custom Wave 4 walkers already paint the red optical glow; add crisp scanner sweep only.
        if (!customTroops) halo(c, x, 0, k * 2.5, k * 1.6, '#ff1a09', glow);
        c.globalAlpha = glow;
        line(c, x - k * 0.4, -k * 1.65 + scan * k, x + k * 0.4, k * 1.65 + scan * k, 0.6 * k, '#ff4332');
        if (!customTroops || crowd >= 0.45 || e.robo === 2) {
          oval(c, x, scan * k * 0.37, k * 0.48, k * 0.44, '#ffafa1');
        }
      } else {
        const r = radius(e) + 5 + p.shieldBrace * 1.4, q = (1 - pulse) * motion;
        c.translate(p.x, p.y); c.rotate(p.angle);
        c.globalAlpha = pulse * motion;
        arc(c, 0, 0, r, -0.5 - q, 0.5 + q, 1.74, '#e3faff');
        c.globalAlpha = pulse * 0.57 * motion;
        arc(c, 0, 0, r + q * 9, -0.42 - q * 0.8, 0.42 + q * 0.8, 2.1, '#62bfff');
      }
    } finally { c.restore(); }
  }


  function boots(c, p) {
    if (p.drive < 0.03) return;
    c.save();
    try {
      c.lineCap = 'round';
      if (p.feetReady) {
        const ca = cos(p.walkAngle), sa = sin(p.walkAngle);
        for (let side = -1; side <= 1; side += 2) {
          const left = side < 0;
          const fx = left ? p.footLX : p.footRX, fy = left ? p.footLY : p.footRY;
          const lift = left ? p.leftLift : p.rightLift;
          const hx = p.x - sa * side * 2.3, hy = p.y + ca * side * 2.3;
          const lx = fx - ca * 0.4, ly = fy - sa * 0.4 - lift * 0.9;
          line(c, hx, hy, lx, ly, 2.7, '#354027');
          line(c, lx - ca * 0.9, ly - sa * 0.9, lx + ca * 1.5, ly + sa * 1.5, 2.4 + lift * 0.35, '#191f16');
          line(c, lx + ca * 0.5, ly + sa * 0.5, lx + ca * 1.5, ly + sa * 1.5, 0.65, '#8a8062');
        }
      } else {
        c.translate(p.x, p.y); c.rotate(p.walkAngle);
        for (let side = -1; side <= 1; side += 2) {
          const x = (side * p.step * 5.2 - 2.6), y = side * 3.7;
          line(c, 0, side * 2.3, x, y, 2.8, '#354027');
          line(c, x - 0.8, y, x + 1.4, y, 2.5, '#191f16');
          line(c, x + 0.6, y - 0.6, x + 1.5, y - 0.6, 0.6, '#786f53');
        }
      }
    } finally { c.restore(); }
  }

  function visor(c, p) {
    const fit = p.maskFit, x = p.maskX, y = p.maskY;
    if (p.maskProgress < 0.26) return;
    c.save();
    try {
      c.translate(x, y); c.scale(0.68 + fit * 0.32, 0.68 + fit * 0.32);
      c.lineCap = 'round';
      oval(c, 0, 0, 2.75, 4.35, '#10191a');
      for (let side = -1; side <= 1; side += 2) {
        if (fit > 0) line(c, -0.5, side * 2.5, -4.8 * fit, side * 3, 1.15, '#172128');
        oval(c, 0.14 - (1 - fit), side * 1.72, 1.46, 1.4, fit > 0.5 ? '#61f5eb' : '#35778b');
        oval(c, 0.63, side * 1.8 - 0.36, 0.55, 0.72, '#deffff');
        oval(c, 1.3, side * 3.96, 1.88, 1.78, '#111b1c');
        oval(c, 1.45, side * 3.96, 1.22, 1.22, '#697672');
        rect(c, 1.3, side * 3.96 - 1, 0.56, 2, '#121f20');
      }
      oval(c, 2.15, 0, 1.48, 1.66, '#172326');
      oval(c, 2.26, 0, 0.76, 0.84, '#85a49e');
      if (p.seal > 0.01) {
        c.globalAlpha = p.seal * motion;
        arc(c, -2, 0, 7 + p.seal * 3, 0, TAU, 1, '#60ffdc');
      }
    } finally { c.restore(); }
  }

  const uniforms = ['#6d6f4b', '#5b7132', '#77744c', '#44533a', '#3b3f44', '#23262a'];
  // Additive high-detail overlays drawn ON TOP of the baked drawSoldierHQ / tier sprite
  // so the Commander and squad NEVER downgrade to a flat vector silhouette during reload, duck, or masking.
  function reloadOverlay(c, e, p) {
    const u = p.reload;
    if (!(u > 0.01 && u < 0.99)) return;
    const kit = e.main ? 'dmg' : 'squad';
    const tier = api.tierOf ? api.tierOf(kit) : 1;
    const era = api.eraOf ? api.eraOf(kit, tier) : 1;
    const uni = uniforms[era] || uniforms[1];
    const glove = era >= 4 ? '#23282e' : '#3a422b';
    const pulse = sin(PI * u);
    c.save();
    try {
      c.lineCap = 'round';
      // Magazine drop / fresh mag insertion beside receiver
      const magY = 1.6 + pulse * 3.1;
      rect(c, 3.8, magY, 1.5, 2.2, '#181c1d');
      rect(c, 4.0, magY + 0.2, 0.55, 1.6, era >= 4 ? '#7fd6ff' : '#8d9489');
      // Support hand sliding from mag pouch to receiver/charging handle
      const hx = 4.6 - pulse * 1.4, hy = 1.9 + pulse * 2.4;
      line(c, 1.2, 3.8, hx, hy, 2.1, uni);
      oval(c, hx, hy, 1.15, 1.1, glove);
      // Subtle metallic bolt-rack glint near end of reload
      if (u > 0.65) {
        c.globalAlpha = sin(PI * (u - 0.65) / 0.35) * 0.75;
        oval(c, 3.4, -0.5, 1.4, 0.7, era >= 4 ? '#b8f0ff' : '#fff4cf');
      }
    } finally { c.restore(); }
  }

  function maskingOverlay(c, e, p) {
    const kit = e.main ? 'dmg' : 'squad';
    const tier = api.tierOf ? api.tierOf(kit) : 1;
    const era = api.eraOf ? api.eraOf(kit, tier) : 1;
    const uni = uniforms[era] || uniforms[1];
    const sleeve = era >= 4 ? '#1b1e24' : era === 0 ? '#494933' : '#354225';
    const glove = era >= 4 ? '#252a30' : '#c9976d';
    const sling = p.sling;
    c.save();
    try {
      c.lineCap = 'round';
      if (p.maskProgress < 0.8) {
        c.globalAlpha = 0.45 + 0.2 * motion * sin(time * 12);
        arc(c, 0, 0, 9.8, 0, TAU, 1.25, '#ffb842');
        c.globalAlpha = 1;
      }
      // Two hands reaching from shoulders to lift and strap the respirator over the HQ helmet
      for (let side = -1; side <= 1; side += 2) {
        const hx = side < 0 ? p.handLX : p.handRX, hy = side < 0 ? p.handLY : p.handRY;
        const ex = hx * 0.42 - sling * 0.8, ey = side * (5.1 + sling * 1.4);
        line(c, 0, side * 4.2, ex, ey, 2.8, sleeve);
        line(c, ex, ey, hx, hy, 2.35, uni);
      }
      visor(c, p);
      oval(c, p.handLX, p.handLY, 1.3, 1.25, glove);
      oval(c, p.handRX, p.handRY, 1.3, 1.25, glove);
    } finally { c.restore(); }
  }

  // Chassis details follow the original tier-specific sprites.
  function runningGear(c, p) {
    c.save();
    try {
      local(c, p); c.scale(p.scale, p.scale);
      if (!p.tread) {
        const apc = p.kind === 'apc', x = apc ? 8.55 : p.kind === 'mlrs' || p.kind === 'samtel' ? 7 : 5.15;
        for (let i = -1; i <= 1; i += 2) {
          c.save();
          try {
            c.translate(x, (apc ? 6.5 : 4.93) * i); c.rotate(p.steerAngle);
            rect(c, -2.08, -1.06, 4.16, 2.12, '#131715');
            const spoke = cos(p.wheelAngle * 3) * 1.23;
            rect(c, spoke, -0.85, 0.55, 1.7, '#545750');
            rect(c, -1.5, -0.92, 3, 0.34, '#7a7b66');
          } finally { c.restore(); }
        }
      }
      if (p.barrelRecoil > 0.025 && p.kind !== 'mlrs' && p.kind !== 'samtel' && p.kind !== 'truck') {
        c.rotate(wrapAngle(p.turretAngle - p.angle));
        const len = p.kind === 'apc' ? 10.6 : p.kind === 'ifv' ? 15 : 17;
        const x = len - p.barrelRecoil * 3.2;
        rect(c, x - 3.5, -1.03, 3.9, 2.06, '#434736');
        rect(c, x - 0.8, -1.55, 1.68, 3.1, '#181c17');
        rect(c, x - 3.35, -0.77, 2.5, 0.42, '#b5b29a');
      }
    } finally { c.restore(); }
  }

  function legs(c, p) {
    c.save();
    try {
      local(c, p); c.scale(p.scale, p.scale); c.lineCap = 'round';
      const big = p.legs.length === 2, w = big ? 6.4 : 2.7;
      for (let i = 0; i < p.legs.length; ++i) {
        const l = p.legs[i], k = 1 + 0.18 * l.lift;
        oval(c, l.fx + 1 + l.lift * 2, l.fy + 2, w * 1.5, w, 'rgba(0,0,0,.34)');
        line(c, l.hx, l.hy, l.kx, l.ky, w * 1.42, '#212729');
        line(c, l.hx, l.hy, l.kx, l.ky, w, big ? '#586169' : '#555d40');
        line(c, l.kx, l.ky, l.fx, l.fy, w * 0.96, '#20262a');
        line(c, l.kx, l.ky, l.fx, l.fy, w * 0.48, '#a0a694');
        oval(c, l.kx, l.ky, w * 0.76, w * 0.76, '#262d31');
        oval(c, l.kx, l.ky, w * 0.52, w * 0.52, '#697778');
        oval(c, l.kx - 0.38, l.ky - 0.38, w * 0.2, w * 0.2, '#bac9c4');
        rect(c, l.fx - w * k, l.fy - w * 0.64, w * 2.1 * k, w * 1.28, '#323a3b');
      }
    } finally { c.restore(); }
  }

  function warningOuter(c, p, r) {
    const u = p.telegraph;
    if (!u) return;
    const cold = p.special === 'shd' || p.special === 'laser' || p.special === 'drn';
    const color = cold ? '#7ceaff' : '#ffad43';
    c.save();
    try {
      c.translate(p.x, p.y);
      c.globalAlpha = 0.34 + 0.62 * u;
      arc(c, 0, 0, r * 1.41, 0, TAU, 1.35, color);
      const q = time * motion * (1.2 + u * 2.4);
      const n = crowd < 0.55 ? 4 : 6;
      for (let i = 0; i < n; ++i) {
        const a = q + i * TAU / n, inner = r * (1.58 - 0.85 * u);
        arc(c, 0, 0, r * (1.68 - 0.5 * u), a, a + 0.24 + u * 0.56, 1.6 + u * 1.9, color);
        // Converging charge filaments pulling into the core
        line(c, cos(a) * r * 1.41, sin(a) * r * 1.41, cos(a) * inner, sin(a) * inner, 1.2 + u * 1.2, color);
      }
    } finally { c.restore(); }
  }

  function warningCore(c, p, r, batched) {
    const u = p.telegraph;
    if (!u) return;
    const cold = p.special === 'shd' || p.special === 'laser' || p.special === 'drn';
    const color = cold ? '#7ceaff' : '#ffad43';
    const pulse = 0.72 + motion * 0.25 * sin(time * (11 + u * 15));
    c.save();
    try {
      c.translate(p.x, p.y);
      if (!batched) c.globalCompositeOperation = 'lighter';
      c.globalAlpha = pulse * (0.28 + 0.54 * u);
      oval(c, 0, 0, r * (0.36 + 0.14 * u), r * (0.36 + 0.14 * u), color);
      oval(c, 0, 0, r * 0.2, r * 0.2, '#fff5cb');
      if (p.special === 'arty' || p.special === 'rkt' || p.special === 'laser') {
        c.rotate(p.turretAngle);
        line(c, r * 0.53, 0, r * 1.24, 0, 2 + u * 3.4, color);
        oval(c, r * 1.18, 0, r * (0.12 + 0.08 * u), r * (0.12 + 0.08 * u), '#ffffde');
      }
    } finally { c.restore(); }
  }

  function armor(c, p) {
    const city = p.kind === 'city', arctic = p.kind === 'arctic';
    c.save();
    try {
      local(c, p); c.scale(p.scale, p.scale);
      const trackY = city ? 20.4 : arctic ? 22.7 : 12.4;
      for (let side = -1; side <= 1; side += 2) {
        const y = trackY * side;
        if (city || arctic) {
          for (let x = -32 + p.odo / p.scale % 4; x < 30; x += 4) {
            if (arctic && abs(x) < 13) continue;
            rect(c, x, y - 1.2, 1.5, 2.4, '#666965');
          }
        }
        for (let x = -25; x <= 25; x += 10) {
          if (arctic && abs(x) < 13) continue;
          const r = city || arctic ? 1.5 : 2.5;
          oval(c, x, y, r, r, '#242824');
          line(c, x - cos(p.wheelAngle) * r, y - sin(p.wheelAngle) * r,
            x + cos(p.wheelAngle) * r, y + sin(p.wheelAngle) * r, 0.75, '#929285');
        }
        if (!city && p.pod > 0) {
          const pulse = max(0, sin(p.pod * 22 + side * PI / 2));
          const x = arctic ? -12 : -20;
          rect(c, x - pulse * 2, side * 8 - 1.2, 7, 2.4, '#4b4d41');
          oval(c, x + 6 - pulse * 2, side * 8, 0.9 + pulse, 1.25, pulse > 0.6 ? '#ffc266' : '#261e19');
        }
      }
      if (city) {
        c.save();
        try {
          c.translate(20, -6); c.rotate(p.turret2 - p.angle);
          line(c, 0, 0, 9.5 - p.recoil * 1.8, 0, 1.9, '#15191a');
          oval(c, 0, 0, 2.8, 2.7, '#686e73'); rect(c, 1, -0.55, 6, 0.55, '#93999e');
        } finally { c.restore(); }
      }
    } finally { c.restore(); }
  }


  function deathArt(c, d, batched) {
    const p = d._anim;
    if (!p) return;
    c.save();
    try {
      local(c, p);
      const r = radius(d, 40), u = p.progress;
      c.globalAlpha = reduced ? 0.35 : 0.9;
      if (!batched) c.globalCompositeOperation = 'lighter';
      if (p.stage === 0) {
        for (let i = 0; i < 5; ++i) {
          const a = i * TAU / 5 + time * motion * 4, b = a + sin(i * 3 + time * 25) * 0.66;
          const x = r * 0.45 * cos(b), y = r * 0.45 * sin(b);
          line(c, 0, 0, x, y, 1.45, '#a0edff');
          line(c, x, y, r * cos(a), r * sin(a), 1.2, '#78bbff');
        }
      } else if (p.stage === 1) {
        c.lineCap = 'round';
        for (let i = -1; i <= 1; i += 2) {
          const x = r * 0.46 * i, y = r * 0.27 * i;
          const tx = x * (2.9 + sin(time * 47 + i) * 0.5), ty = y - 12;
          line(c, x, y, tx, ty, r * 0.3, '#ff5932');
          oval(c, x * 1.4, y - 3, r * 0.22, r * 0.16, '#ff7338');
          line(c, x, y, x * 2.1, y - 7, r * 0.15, '#fff49c');
        }
      } else {
        const size = r * (0.1 + (1 - smooth(0.65, 0.87, u)) * 0.88 + p.shock * 1.25);
        arc(c, 0, 0, size, 0, TAU, 3.1, '#ffcd82');
        c.globalAlpha *= 0.58;
        oval(c, 0, 0, size * 0.8, size * 0.8, '#fff4ce');
        arc(c, 0, 0, r * p.shock * 2.7 + 0.2, 0, TAU, 4.2, '#ffb555');
      }
    } finally { c.restore(); }
  }

  function rotorBody(c, p) {
    if (p.spin < 0.05) return;
    c.save();
    try {
      local(c, p);
      const r = p.rotorRadius;
      c.scale(1 - 0.33 * abs(p.pitch), p.scaleY);
      c.globalAlpha = 0.09 * p.spin;
      oval(c, 0, 0, r, r, '#98acb3');
      c.globalAlpha = 0.34 * p.spin;
      const base = p.rotorAngle * (reduced ? 0.1 : 1);
      const blades = crowd < 0.5 ? 2 : 3;
      for (let i = 0; i < blades; ++i) {
        const a = base + i * TAU / blades;
        arc(c, 0, 0, r, a, a + 0.84, 0.95, '#f3f7f9');
        arc(c, 0, 0, r * 0.78, a - 0.58, a, 2.55, '#2b3431');
      }
    } finally { c.restore(); }
  }

  function rotorStrobes(c, p, batched) {
    if (p.spin <= 0.45 || reduced) return;
    c.save();
    try {
      local(c, p);
      const r = p.rotorRadius;
      c.scale(1 - 0.33 * abs(p.pitch), p.scaleY);
      if (!batched) c.globalCompositeOperation = 'lighter';
      const base = p.rotorAngle;
      const strobe = sat(0.45 + 0.55 * sin(time * 22 + p.seed));
      c.globalAlpha = strobe * 0.68 * p.spin;
      for (let i = 0; i < 2; ++i) {
        const a = base + i * PI;
        oval(c, cos(a) * r * 0.97, sin(a) * r * 0.97, 1.55, 1.55, i ? '#ffdf8a' : '#8ef7c0');
      }
    } finally { c.restore(); }
  }

  // Tapered aerodynamic multi-ellipse exhaust plumes stay 100% inside WREC's instanced batch (0 poly flushes).
  function afterburners(c, p, x, sep, size, batched) {
    if (p.exhaust < 0.03) return;
    if (!batched) c.globalCompositeOperation = 'lighter';
    const len = (3.4 + 10.6 * p.exhaust) * size;
    const pulse = 0.92 + 0.14 * motion * sin(time * 58 + p.seed);
    const diamonds = crowd < 0.55 ? 2 : 3;
    for (let side = -1; side <= 1; side += 2) {
      const y = side * sep;
      // Outer crimson-orange shear plume
      c.globalAlpha = 0.46 * p.throttle;
      oval(c, x - len * 0.72 * pulse, y, len * 0.88 * pulse, size * 1.48, '#ff4d1c');
      // Mid incandescent amber cone
      c.globalAlpha = 0.84 * p.throttle;
      oval(c, x - len * 0.46, y, len * 0.56, size * 0.98, '#ffc874');
      // Inner cyan-white nozzle core
      c.globalAlpha = 0.92 * p.throttle;
      oval(c, x - size * 0.9, y, size * 2.4, size * 0.88, '#c6f0ff');
      // Pulsing Mach shock-diamonds along the exhaust axis
      if (p.throttle > 0.45 && !reduced) {
        for (let d = 1; d <= diamonds; ++d) {
          const dx = x - len * (0.24 * d) * pulse;
          const ds = size * (0.98 - 0.18 * d);
          c.globalAlpha = (0.88 - 0.19 * d) * p.throttle;
          oval(c, dx, y, ds * 1.35, ds * 0.62, d === 1 ? '#ffffff' : '#d6f5ff');
        }
      }
      if ((p.lastFS === 'roll' || p.lastFS === 'climb') && !reduced && crowd >= 0.45) {
        for (let i = 0; i < 2; ++i) {
          const q = (i + (time * 17 % 1)) / 2;
          c.globalAlpha = (1 - q) * 0.26;
          arc(c, x - len * (1 + q), y, 2.8 + q * 2.2, PI - 0.85, PI + 0.85, 1, '#ffeece');
        }
      }
    }
    if (!batched) { c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; }
  }

  function glint(c, p, batched) {
    if (p.glint < 0.04 || !(p.span > 0)) return;
    const w = p.span, side = p.bank >= 0 ? 1 : -1;
    const frac = 0.25 + 0.68 * p.sweep, y = w * frac * side;
    const x = p.tip * frac + 2.5;
    if (!batched) c.globalCompositeOperation = 'lighter';
    c.globalAlpha = p.glint * 0.62;
    oval(c, x, y, 1.35, w * 0.17, '#fffbd4');
    c.globalAlpha = p.glint * 0.92;
    oval(c, x, y, 2.2, 0.82, '#ffffff');
    if (!batched) { c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; }
  }

  function drawPlanes(planes, c) {
    if (!enabled(c) || !api.drawPlane) return false;
    for (let i = 0; i < planes.length; ++i) {
      const e = planes[i], p = getPlanePose(e);
      if (!p) continue;
      for (let pass = 0; pass < 2; ++pass) {
        c.save();
        try {
          c.translate(pass ? p.x : p.shadowX, pass ? p.y : p.shadowY);
          c.rotate(p.heading); c.scale(p.scaleX, p.scaleY);
          if (pass) afterburners(c, p, -23, 7.8, 1.58);
          else c.globalAlpha = clamp(1.17 - p.alt * 0.24, 0.25, 1);
          c.fillStyle = pass ? '#8a9a7a' : 'rgba(0, 0, 0, 0.35)';
          c.save();
          try { api.drawPlane(); } finally { c.restore(); }
          if (pass) glint(c, p);
        } finally { c.restore(); }
      }
    }
    return true;
  }

  // Project the wings and tail about the longitudinal axis. Sky aircraft
  // already have a shadow from drawSkyGround. Retain the stock radar-contact
  // sprites outside vision and the stock tier art for unbanked flights.
  function projectedAirframe(c, p, e, shadow) {
    const friendly = p.role === 'jet' || p.role === 'pass', type = p.kind;
    const broad = type === 'heavybomber' || type === 'airboss' || type === 'gunship' || type === 'uav';
    const w = p.span, len = friendly ? 35 : p.scale * (type === 'heavybomber' ? 44 :
      type === 'airboss' ? 40 : type === 'gunship' ? 51 : type === 'uav' ? 10 : 21);
    const h = len * (broad ? 0.142 : 0.163);
    const metal = shadow ? '#131617' : e.col || (broad ? '#606a6c' : '#858f9a');
    c.save();
    try {
      c.translate(shadow ? p.shadowX : p.x, shadow ? p.shadowY : p.y);
      c.rotate(p.angle); c.scale(p.scaleX, p.scaleY);
      if (shadow) c.globalAlpha = 0.31;
      for (let side = -1; side <= 1; side += 2) {
        const y = side * w, tip = p.tip;
        c.fillStyle = metal; c.beginPath();
        c.moveTo(len * (broad ? 0.32 : 0.54), 0); c.lineTo(tip + len * 0.1, y);
        c.lineTo(tip - len * 0.1, y); c.lineTo(-len * (broad ? 0.18 : 0.56), 0); c.fill();
        c.beginPath(); c.moveTo(-len * 0.42, 0); c.lineTo(-len * 0.82, y * 0.4);
        c.lineTo(-len, y * 0.4); c.lineTo(-len * 0.86, 0); c.fill();
        if (shadow) continue;
        line(c, len * (broad ? 0.26 : 0.44), side * h, tip + len * 0.09, y, 1.13,
          side * p.bank > 0 ? '#d0d2c6' : '#50565a');
        line(c, tip - len * 0.08, y, tip + len * 0.1, y, 1.3, friendly ? '#b6dbef' : '#bf4436');
        if (broad && type !== 'uav') {
          for (let i = 1; i <= 2; ++i) {
            const ey = y * i * 0.34, ex = tip * i * 0.34;
            oval(c, ex, ey, h * 1.08, h * 0.42, '#343b40');
            oval(c, ex + h, ey, 0.95, h * 0.38, '#141e22');
            if (type !== 'heavybomber') oval(c, ex + h * 1.16, ey, 1.46, h * 1.32, 'rgba(215,232,226,.32)');
          }
        } else rect(c, -len * 0.93, side * h - h * 0.37, len * 0.63, h * 0.74, '#3b444d');
      }
      oval(c, 0, 0, len, h, metal);
      if (!shadow) {
        oval(c, 0, -h * 0.33, len * 0.91, h * 0.41, 'rgba(255,251,235,.23)');
        oval(c, -len * 0.04, h * 0.49, len * 0.86, h * 0.33, 'rgba(0,0,0,.2)');
        oval(c, len * 0.59, 0, len * 0.19, h * 0.68, '#172b37');
        oval(c, len * 0.64, -h * 0.22, len * 0.09, h * 0.2, '#a9d8ed');
        if (!broad) afterburners(c, p, -len * 0.94, h * 0.83, len / 26);
        if (p.firing) oval(c, len, 0, 3.2, 1.8, '#fff0aa');
        if (e.flash > 0) oval(c, 0, 0, len, h, 'rgba(255,255,255,.54)');
        glint(c, p);
      }
    } finally { c.restore(); }
  }

  function skyArtOuter(c, e, p) {
    const r = radius(e, 14);
    if (p.projected) {
      projectedAirframe(c, p, e, false);
      if (e.hp < e.max) {
        const w = max(14, r * 2.3), y = p.y - max(p.span, r) - 6;
        rect(c, p.x - w / 2, y, w, 2.8, '#101316');
        rect(c, p.x - w / 2, y, w * sat(e.hp / e.max), 2.8, e.boss ? '#f44' : '#6c4');
      }
    } else if (rotor(e)) rotorBody(c, p);
    if (e.tb === 'island' && (e.tbS?.ph || run.nightK > 0.1)) {
      c.save();
      try {
        c.translate(p.x, p.y); c.rotate(p.lamp);
        const range = r * 3.6;
        oval(c, range * 0.36, 0, range * 0.32, range * 0.075, 'rgba(210,240,255,.09)');
        oval(c, range * 0.72, 0, range * 0.34, range * 0.12, 'rgba(210,240,255,.11)');
        oval(c, range, 0, range * 0.2, range * 0.145, 'rgba(220,241,255,.16)');
      } finally { c.restore(); }
    }
    if (p.dash > 0) {
      c.save();
      try {
        local(c, p);
        for (let i = 0; i < 3; ++i) {
          const q = (1 - p.dash) * 2 + 0.2 * i;
          c.globalAlpha = p.dash * motion;
          arc(c, -r, num(e.dir, 1) * r * q, r * (1 + q), 2.4, 3.66, 1.8, '#ffc276');
          oval(c, -r * (2 + q), r * q * num(e.dir, 1), 3.4, 2.5, '#fff3b5');
        }
      } finally { c.restore(); }
    }
    if (e.tb) warningOuter(c, p, r);
  }

  function skyArtAdd(c, e, p) {
    if (!p.projected) {
      if (rotor(e)) rotorStrobes(c, p, true);
      else if (p.span > 0) {
        c.save();
        try {
          local(c, p); c.scale(p.scaleX, p.scaleY);
          if (e.type === 'efighter' || e.type === 'strikejet') afterburners(c, p, -20 * p.scale, 2.6 * p.scale, p.scale, true);
          glint(c, p, true);
        } finally { c.restore(); }
      }
    }
    if (e.tb && p.telegraph) warningCore(c, p, radius(e, 14), true);
  }


  // All presentation transactions have a matching post hook. Use the original
  // references for unwinding even if a listener has compacted the world lists.
  // Late air sprites have no individual hook. Their pass starts at drawPlanesPost
  // and ends at drawWorldEnd (Canvas) or drawWorldStart (after GL recording).
  const heads = [null, null, null, null, null, null];
  let savedSky = null, savedJets = null, worldCanvas = false;
  const skyList = [];
  function enabled(c) {
    if (!c || !run) return false;
    // The recorder draws into cvGL before drawWorldStart. In the event of
    // an AAA failure the engine deliberately runs a normal Canvas frame.
    return !!(api.cvGL && c.canvas === api.cvGL) || worldCanvas || !api.isAAA?.();
  }

  function savePose(e, p, layer) {
    if (p.saved) return;
    p.next = heads[layer]; heads[layer] = p;
    p.saved = e; p.sx = e.x; p.sy = e.y;
    if ('x' in e) e.x = p.x;
    if ('y' in e) e.y = p.y;
    if (layer === ENEMY) {
      p.sh = e.hd; p.sw = e.wob; p.sm = e.moving; p.so = e.odo;
      if ('hd' in e) e.hd = p.angle;
      if (e.robo && !e.tb) {
        if ('wob' in e) e.wob = p.quadPhase * (e.robo === 2 ? 2 : 1);
        if ('moving' in e) e.moving = p.moving;
      } else if (p.legs.length) {
        // Align the original feet with the piecewise planted gait. Keep
        // the built-in shoulder, hull, weak-point and damage art in front.
        const l = p.legs[0], big = p.legs.length === 2;
        const q = big ? (l.fx + 2) / 27 : (l.fx - 10) / 7;
        if ('odo' in e) e.odo = (TAU + Math.asin(clamp(q, -1, 1))) / (big ? 0.075 : 0.11);
        if ('moving' in e) e.moving = true;
      } else if (!e.tb && !vehicle(e)) {
        if ('wob' in e) e.wob = p.stridePhase;
        if ('moving' in e) e.moving = p.moving;
      } else if (!e.tb && 'wob' in e && (e.boss || e.type === 'mbt')) e.wob = p.odo / 3;
      if ('aaA' in e && e.aaA != null) { p.sa = e.aaA; e.aaA = p.turretAngle; }
    } else if (layer === DEAD) {
      p.sa = e.a;
      if ('a' in e) e.a = p.angle;
    } else {
      p.sa = e.ang;
      if ('ang' in e) e.ang = p.angle;
      if (layer === UNIT || layer === LATE) {
        p.st = e.tur; p.sg = e.gun;
        if ('tur' in e) e.tur = p.turretAngle;
        if ('gun' in e) e.gun = p.turretAngle;
      }
    }
  }

  function restore(layer) {
    let p = heads[layer];
    heads[layer] = null;
    while (p) {
      const e = p.saved;
      if ('x' in e) e.x = p.sx;
      if ('y' in e) e.y = p.sy;
      if (layer === ENEMY) {
        if ('hd' in e) e.hd = p.sh;
        if ('wob' in e) e.wob = p.sw;
        if ('moving' in e) e.moving = p.sm;
        if ('odo' in e) e.odo = p.so;
        if (e.aaA != null) e.aaA = p.sa;
      } else if (layer === DEAD) {
        if ('a' in e) e.a = p.sa;
      } else {
        if ('ang' in e) e.ang = p.sa;
        if (layer === UNIT || layer === LATE) {
          if ('tur' in e) e.tur = p.st;
          if ('gun' in e) e.gun = p.sg;
          if (p.sk !== null) { e.k = p.sk; p.sk = null; }
        }
      }
      const next = p.next;
      p.sx = p.sy = p.sa = p.sh = p.so = p.sw = p.st = p.sg = 0;
      p.saved = p.next = null;
      p = next;
    }
    if (layer === SKY && savedSky) {
      run.sky = savedSky; savedSky = null;
      skyList.fill(null);
    }
    if (layer === LATE && savedJets) {
      run.jets = savedJets; savedJets = null;
    }
  }

  function restoreAll() {
    for (let i = heads.length - 1; i >= 0; --i) restore(i);
  }

  function drawEnemies(c) {
    restore(ENEMY); restore(DEAD);
    if (!enabled(c)) return false;
    groundMarks(c);
    const list = run.enemies || EMPTY;
    for (let i = 0; i < list.length; ++i) {
      const e = list[i], p = e._anim;
      if (!p || e.dead || e.lc || e.chute > 0) continue;
      if (e.tb && !customBosses && p.legs.length && !e._cull && visible(e)) legs(c, p);
      savePose(e, p, ENEMY);
    }
    const d = run.tbD;
    if (d?._anim && !d.air) savePose(d, d._anim, DEAD);
    return false;
  }

  function enemiesPost(c) {
    restore(ENEMY); restore(DEAD);
    if (!enabled(c)) return;
    rings(c, ENEMY);
    const list = run.enemies || EMPTY;
    let anyAdd = !!(run.tbD && !run.tbD.air) || energyImpacts.count > 0;
    for (let i = 0; i < list.length; ++i) {
      const e = list[i], p = e._anim;
      if (!p || e.dead || e._cull || e.chute > 0 || e.lc) continue;
      if (e.robo || p.deflect) { anyAdd = true; continue; }
      if (e.tb) {
        if (!visible(e)) continue;
        if (!customBosses && !p.legs.length && e.tb !== 'coastal') armor(c, p);
        if (p.telegraph) { warningOuter(c, p, radius(e, 40)); anyAdd = true; }
      } else if (p.veh && visible(e)) {
        runningGear(c, p);
      }
    }
    if (anyAdd) {
      c.save();
      try {
        c.globalCompositeOperation = 'lighter';
        for (let i = 0; i < list.length; ++i) {
          const e = list[i], p = e._anim;
          if (!p || e.dead || e._cull || e.chute > 0 || e.lc) continue;
          if ((e.robo || p.deflect) && visible(e)) enemyAccent(c, e, p, true);
          else if (e.tb && p.telegraph && visible(e)) warningCore(c, p, radius(e, 40), true);
        }
        if (energyImpacts.count) drawEnergyImpacts(c);
        if (run.tbD && !run.tbD.air) deathArt(c, run.tbD, true);
      } finally { c.restore(); }
    }
    particles(c, bursts, ENEMY); particles(c, vents, ENEMY);
  }

  function drawUnits(c) {
    restore(UNIT);
    if (!enabled(c)) return false;
    const list = run.units || EMPTY;
    for (let i = 0; i < list.length; ++i) {
      const e = list[i];
      if (e._anim && (mobile(e.k) || e.k === 'turret' || e.k === 'sniper')) savePose(e, e._anim, UNIT);
    }
    return false;
  }

  function unitsPost(c) {
    restore(UNIT);
    if (!enabled(c)) return;
    rings(c, UNIT);
    const list = run.units || EMPTY, aa = run.aa || EMPTY;
    const spool = canSpool();
    const gunCd = spool && run.gun?._anim ? chargeClock(run.gun, 'arty') : 0;
    const nativeBolts = nativeBoltStart >= 0 && !!(api.cvGL && c.canvas === api.cvGL) && energyActive();
    let anyAdd = flameLength > 0 || gunCd > 0 || nativeBolts;
    for (let i = 0; i < list.length; ++i) {
      const u = list[i];
      if (!u._anim) continue;
      const cd = spool ? chargeClock(u, u.k) : 0;
      u._anim.chargeCd = cd;
      if (cd > 0) anyAdd = true;
      if (mobile(u.k)) runningGear(c, u._anim);
      else if (u.k === 'tesla' && (u._anim.barrelSpin * motion >= 0.024 || u._anim.heat >= 0.025)) anyAdd = true;
    }
    crewCables(c, run.mp, false); crewCables(c, run.hg, true);
    if (!anyAdd) {
      for (let i = 0; i < aa.length; ++i) {
        if (aa[i].k === 'radar' && aa[i]._anim && !aa[i]._boDown) { anyAdd = true; break; }
      }
    }
    if (!anyAdd) {
      const mc = run.mp?.crews || EMPTY, hc = run.hg?.crews || EMPTY;
      for (let i = 0; i < mc.length; ++i) if (mc[i]._anim && mc[i].st !== 'home') { anyAdd = true; break; }
      for (let i = 0; !anyAdd && i < hc.length; ++i) if (hc[i]._anim && hc[i].st !== 'home') { anyAdd = true; break; }
    }
    if (anyAdd) {
      const cap = c.lineCap, join = c.lineJoin;
      c.save();
      try {
        c.globalCompositeOperation = 'lighter';
        if (gunCd > 0) chargeMount(c, run.gun, 'arty', gunCd);
        for (let i = 0; i < list.length; ++i) {
          const u = list[i], p = u._anim;
          if (!p) continue;
          if (u.k === 'tesla') ciwsArt(c, p, true);
          if (p.chargeCd > 0) chargeMount(c, u, u.k, p.chargeCd);
        }
        for (let i = 0; i < aa.length; ++i) {
          const u = aa[i];
          if (u.k === 'radar' && u._anim && !u._boDown) radarArt(c, u._anim, true);
        }
        bunkerArt(c, true);
        crewStrobes(c, run.mp, false, true); crewStrobes(c, run.hg, true, true);
        if (nativeBolts) {
          c.lineCap = c.lineJoin = 'round';
          const fx = run.fx || EMPTY;
          for (let i = nativeBoltStart; i < fx.length; ++i) {
            const f = fx[i];
            if (f.k === 'bolt' && chainValid(f.pts)) {
              drawForkedLightning(c, f.pts, f.seed, sat(f.life / f.max), chainColor(f, true), 1.14, true);
            }
          }
        }
      } finally {
        c.lineCap = cap; c.lineJoin = join;
        c.restore();
      }
    }
    particles(c, bursts, UNIT); particles(c, vents, UNIT);
  }

  function drawSoldier(e, c) {
    restore(SOLDIER);
    if (!enabled(c) || !e) return false;
    const p = getSoldierPose(e);
    if (!p) return false;
    boots(c, p);
    const reloadCant = p.pose === 'reload' ? sin(PI * p.reload) * 0.16 * motion : 0;
    const maskTwist = p.pose === 'masking' ? -p.sling * 0.18 * motion : 0;
    const a = p.angle - p.rise * 0.057 - p.cheer * 0.24 * motion + reloadCant + maskTwist;
    const back = p.kick + (p.pose === 'masking' ? p.flinch * 1.15 : 0);
    const x = p.x + p.leanX - back * cos(a);
    const y = p.y + p.leanY - back * sin(a) - (p.breath * 0.34 + p.cheer * 1.35 * motion);
    // Never claim/replace drawSoldierHQ with a flat vector dummy: always preserve the
    // full-detail baked era/tier soldier sprite and layer procedural overlays in soldierPost.
    savePose(e, p, SOLDIER);
    if ('x' in e) e.x = x;
    if ('y' in e) e.y = y;
    if ('ang' in e) e.ang = a;
    return false;
  }

  function soldierPost(e, c) {
    const x = num(e?.x), y = num(e?.y), a = num(e?.ang);
    restore(SOLDIER);
    const p = e?._anim;
    if (!enabled(c) || !p) return;
    if (p.pose === 'masking') {
      c.save();
      try { c.translate(x, y); c.rotate(num(a)); maskingOverlay(c, e, p); } finally { c.restore(); }
    } else {
      if (p.pose === 'reload') {
        c.save();
        try { c.translate(x, y); c.rotate(num(a)); reloadOverlay(c, e, p); } finally { c.restore(); }
      }
      if (p.masked) {
        c.save();
        try { c.translate(x, y); c.rotate(num(a)); visor(c, p); } finally { c.restore(); }
      }
    }
  }

  function drawSky(c) {
    restore(SKY); restore(DEAD);
    if (!enabled(c)) return false;
    lines(c, false);
    wreckRibbon(c);
    const list = run.sky || EMPTY;
    const customAir = fort.has?.('drawEnemyAirCustom');
    let n = 0;
    for (let i = 0; i < list.length; ++i) {
      const e = list[i], p = e._anim;
      if (p && !e.dead) {
        p.projected = !customAir && !e.tb && p.span > 0 && abs(p.bank) > 0.08 &&
          p.x * p.x + p.y * p.y < vision * vision && visible(e);
        if (p.projected) continue;
        if (rotor(e) || e.tb) savePose(e, p, SKY);
      }
      if (!customAir) skyList[n++] = e;
    }
    if (!customAir && n < list.length) {
      savedSky = list; skyList.length = n; run.sky = skyList;
    }
    const d = run.tbD;
    if (d?._anim && d.air) savePose(d, d._anim, DEAD);
    return false;
  }

  function skyPost(c) {
    restore(SKY); restore(DEAD);
    if (!enabled(c)) return;
    const list = run.sky || EMPTY, caps = run.caps || EMPTY;
    let anyAdd = caps.length > 0 || !!run.tbD?.air;
    for (let i = 0; i < list.length; ++i) {
      const e = list[i];
      if (!e.dead && e._anim && visible(e)) {
        skyArtOuter(c, e, e._anim);
        anyAdd = true;
      }
    }
    if (anyAdd) {
      c.save();
      try {
        c.globalCompositeOperation = 'lighter';
        for (let i = 0; i < list.length; ++i) {
          const e = list[i];
          if (!e.dead && e._anim && visible(e)) skyArtAdd(c, e, e._anim);
        }
        for (let i = 0; i < caps.length; ++i) {
          const p = caps[i]._anim;
          if (!p) continue;
          c.save();
          try { local(c, p); afterburners(c, p, -28, 2.4, 1.25, true); glint(c, p, true); } finally { c.restore(); }
        }
        if (run.tbD?.air) deathArt(c, run.tbD, true);
      } finally { c.restore(); }
    }
    particles(c, bursts, SKY);
  }

  // There is no per-fighter hook. Isolate one full-altitude aircraft in
  // the exported painter so its tier art, escorts, lights and shadow bank
  // together. The other parts of drawAirTop run once in the normal pass.
  const singleAirframe = [null];
  function bankedFriendly(c, e, p, ship) {
    if (!api.drawAirTopHQ || !run.missiles || !run.nukes || !run.air || !run.jets ||
        !('flashT' in run) || api.ctx !== c) return false;
    const missiles = run.missiles, nukes = run.nukes, flash = run.flashT;
    const jets = run.jets, air = run.air;
    c.save();
    try {
      singleAirframe[0] = e;
      run.missiles = run.nukes = EMPTY;
      run.flashT = 0;
      run.jets = ship ? EMPTY : singleAirframe;
      run.air = ship ? singleAirframe : EMPTY;
      c.translate(p.x, p.y); c.rotate(p.angle); c.scale(p.scaleX, p.scaleY);
      c.rotate(-p.angle); c.translate(-p.x, -p.y);
      api.drawAirTopHQ();
      c.translate(p.x, p.y); c.rotate(p.angle);
      c.globalCompositeOperation = 'lighter';
      if (!ship) afterburners(c, p, -33, 3.2, 1.55, true);
      else if (p.chargeCd > 0) chargeGunship(c, p, true);
      glint(c, p, true);
    } finally {
      run.missiles = missiles; run.nukes = nukes; run.flashT = flash;
      run.jets = jets; run.air = air; singleAirframe[0] = null;
      c.restore();
    }
    return true;
  }

  function lateAir(planes, c) {
    restore(LATE);
    if (!enabled(c)) return;
    const jets = run.jets || EMPTY, fleet = run.fleet || EMPTY, units = run.units || EMPTY;
    const air = run.air || EMPTY, trans = run.transports || EMPTY;
    const spool = canSpool();
    let anyAdd = trans.length > 0;
    // Pass 1: normal-blend bodies, rotors, props, and banked projections.
    for (let i = 0; i < units.length; ++i) {
      const u = units[i], p = u._anim;
      if (!p || u.k !== 'heli') continue;
      rotorBody(c, p);
      if (p.spin > 0.45 && !reduced) anyAdd = true;
      savePose(u, p, LATE);
    }
    for (let i = 0; i < fleet.length; ++i) {
      const e = fleet[i], p = e._anim;
      if (!p || e.alt >= 1 || !p.throttle) continue;
      anyAdd = true;
      if (e.alt <= 0.02 && abs(p.pitch) > 0.025) {
        c.save();
        try {
          local(c, p);
          c.globalAlpha = 0.3 + abs(p.pitch);
          oval(c, 18 + p.pitch * 11, -1.3, 3.3, 1.1, p.pitch > 0 ? '#ffefd1' : '#364452');
        } finally { c.restore(); }
      }
    }
    for (let i = 0; i < air.length; ++i) {
      const e = air[i], p = e._anim;
      if (!p || e.k !== 'gunship') continue;
      p.chargeCd = spool ? chargeClock(e, 'gunship') : 0;
      if (abs(p.bank) > 0.045 && bankedFriendly(c, e, p, true)) {
        // Keep the craft in the list for the subsequent HP and fuel UI.
        savePose(e, p, LATE);
        p.sk = e.k; e.k = 'projected';
        continue;
      }
      anyAdd = true;
      c.save();
      try {
        local(c, p); c.scale(1, p.scaleY);
        for (let side = -1; side <= 1; side += 2)
          oval(c, 27, side * 53, 2.4, 10, 'rgba(219,243,255,.24)');
      } finally { c.restore(); }
    }
    let project = false;
    const customJet = fort.has?.('drawJetCustom');
    for (let i = 0; i < jets.length; ++i) {
      const p = jets[i]._anim;
      if (p && abs(p.bank) > 0.06) project = true;
    }
    let projectedAll = project, drawJetAdd = false;
    for (let i = 0; i < jets.length; ++i) {
      const e = jets[i], p = e._anim;
      if (!p) continue;
      if (project) {
        if (!bankedFriendly(c, e, p, false)) {
          if (customJet) {
            projectedAll = false; drawJetAdd = anyAdd = true;
          } else {
            projectedAirframe(c, p, e, true);
            projectedAirframe(c, p, e, false);
          }
        }
      } else {
        drawJetAdd = anyAdd = true;
      }
    }
    // Pass 2: single grouped additive pass for strobes, afterburners, and specular wing glints.
    if (anyAdd) {
      c.save();
      try {
        c.globalCompositeOperation = 'lighter';
        for (let i = 0; i < trans.length; ++i) {
          const p = trans[i]._anim;
          if (!p || trans[i].t < 0) continue;
          c.save();
          try { local(c, p); glint(c, p, true); } finally { c.restore(); }
        }
        for (let i = 0; i < units.length; ++i) {
          const u = units[i], p = u._anim;
          if (p && u.k === 'heli') rotorStrobes(c, p, true);
        }
        for (let i = 0; i < fleet.length; ++i) {
          const e = fleet[i], p = e._anim;
          if (!p || e.alt >= 1 || !p.throttle) continue;
          c.save();
          try { local(c, p); afterburners(c, p, -27 - 6 * p.alt, 2.4, 1.3, true); } finally { c.restore(); }
        }
        for (let i = 0; i < air.length; ++i) {
          const e = air[i], p = e._anim;
          if (!p || e.k !== 'gunship') continue;
          c.save();
          try {
            local(c, p); c.scale(1, p.scaleY);
            if (p.chargeCd > 0) chargeGunship(c, p, false);
            glint(c, p, true);
          } finally { c.restore(); }
        }
        if (drawJetAdd) {
          for (let i = 0; i < jets.length; ++i) {
            const p = jets[i]._anim;
            if (!p) continue;
            c.save();
            try { local(c, p); afterburners(c, p, -33, 3.2, 1.55, true); glint(c, p, true); } finally { c.restore(); }
          }
        }
      } finally { c.restore(); }
    }
    if (projectedAll) { savedJets = jets; run.jets = EMPTY; }
  }

  function stats() {
    const g = api.G;
    const es = g?.enemies || EMPTY, sky = g?.sky || EMPTY;
    counters.soldiers = g?.sold?.length || 0;
    counters.units = g?.units?.length || 0;
    counters.enemies = es.length;
    counters.aircraft = sky.length + (g?.fleet?.length || g?.jets?.length || 0) +
      (g?.planes?.length || 0) + (g?.caps?.length || 0) + (g?.transports?.length || 0);
    counters.bosses = counters.telegraphs = 0;
    for (let j = 0; j < 2; ++j) {
      const list = j ? sky : es;
      for (let i = 0; i < list.length; ++i) {
        const e = list[i];
        if (e.tb && !e.dead) {
          ++counters.bosses;
          if (e._anim?.telegraph) ++counters.telegraphs;
        }
      }
    }
    const air = g?.air || EMPTY;
    for (let i = 0; i < air.length; ++i) if (air[i].k === 'gunship') ++counters.aircraft;
    counters.entities = counters.soldiers + counters.units + counters.enemies + counters.aircraft;
    counters.tracks = tracks.count; counters.contrails = trails.count;
    counters.downwash = wash.count; counters.vents = vents.count; counters.falls = falls.count;
    return counters;
  }

  fort.anim = {
    version:'2.0.0', getPose, getSoldierPose, getUnitPose, getEnemyPose, getSkyPose,
    getJetPose, getPlanePose, getBossPose, getGunPose, getEmplacementPose, getCrewPose,
    setMaskState, triggerGasMask, stats,
    getTracks: () => tracks, getContrails: () => trails, getWreckTrails: () => wreckTrails,
    getDownwash: () => wash, getMuzzleVents: () => vents, getBursts: () => bursts,
    getFalls: () => falls, getEnergyImpacts: () => energyImpacts,
    getDeathPose: () => run?.tbD?._anim || null,
    wrapAngle, lerpAngle, dampAngle
  };

  fort.on('startRun', begin, 10);
  fort.on('endRun', restoreAll, -10000);
  fort.on('preUpdate', prepare, -10000);
  fort.on('updateBoss', e => { if (e?.tb) getBossPose(e); });
  fort.on('updateUnits', dt => { if (ensure(dt)) units(stepTime(dt)); }, 20);
  fort.on('updateAir', dt => { if (ensure(dt)) air(stepTime(dt)); }, 20);
  fort.on('updateSky', dt => { if (ensure(dt)) sky(stepTime(dt)); }, 20);
  fort.on('update', update, 90);
  fort.on('energyBeam', onEnergyBeam);
  fort.on('energyArc', onEnergyArc);
  fort.on('renderWorldAAA', prepareEnergyLights, -10000);
  fort.on('drawEnergyBeam', drawEnergyBeam, -10);
  fort.on('drawEnergyArc', drawEnergyArc, -10);
  fort.on('drawEnergyBolt', drawEnergyBolt, -10);
  fort.on('drawWorldStart', info => {
    restoreAll();
    worldCanvas = info?.aaa === false;
    if (worldCanvas) resetEnergyFrame();
  }, -10000);
  // Run last on claim so an earlier override never leaves a pending swap.
  fort.on('drawEnemies', drawEnemies, 10000);
  fort.on('drawEnemiesPost', enemiesPost, -10000);
  fort.on('drawUnits', drawUnits, 10000);
  fort.on('drawUnitsPost', unitsPost, -10000);
  fort.on('drawSoldier', drawSoldier, 10000);
  fort.on('afterDrawSoldier', soldierPost, -10000);
  fort.on('drawSky', drawSky, 10000);
  fort.on('drawSkyPost', skyPost, -10000);
  fort.on('drawPlanes', drawPlanes);
  fort.on('drawPlanesPost', lateAir, 10000);
  fort.on('drawWorldEnd', info => {
    restoreAll();
    resetEnergyFrame();
    worldCanvas = false;
    if (info?.aaa) return;
    // World effects already ran below fog and world UI in their own layers.
  }, -10000);
  if (api.G) begin(api.G);
})(typeof window !== 'undefined' ? window : globalThis);
