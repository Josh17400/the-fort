/* The Fort · Skunkworks. Progression and deployment belong to superw.
 * Keep the hangar, its preview clock and the battle HUD independent. */
(function (v2) {
  'use strict';

  if (!v2 || v2.superwUI || typeof document === 'undefined') return;
  const api = v2.api;
  const byId = id => document.getElementById(id);
  const roman = ['', 'I', 'II', 'III'];
  const era = ['', 'PROTOTYPE', 'HEAVY', 'OMEGA'];
  const tracks = {
    fire: 'Primary Firepower',
    sec: 'Secondary Hardpoints',
    hull: 'Chassis & Field Duration',
    mod: 'Tactical Module',
    omega: 'OMEGA OVERDRIVE'
  };
  const keys = Object.keys(tracks);
  const fallback = {
    behemoth:  ['Behemoth', 'Siege walker', 'Seismic stomp stuns nearby units.', '#f59e0b'],
    valkyrie:  ['Valkyrie', 'Aerial carrier', 'Aegis dome intercepts incoming attacks.', '#38bdf8'],
    ratte:     ['Ratte', 'Heavy landship', 'Aegis plow draws enemy fire.', '#ef4444'],
    archangel: ['Archangel', 'Orbital platform', 'EMP clears gas and marks hostiles.', '#a855f7'],
    titanx:    ['Titan-X', 'Assault mech', 'Hex-shield reduces fort damage.', '#22d3ee'],
    hivemind:  ['Hive-Mind', 'Drone carrier', 'Nanites repair walls and revive the squad.', '#10b981']
  };
  const ids = Object.keys(fallback);
  const priceKeys = ['cash', 'rp', 'valor'];
  const ok = result => result === true || !!result?.ok;
  const clamp = (n, max = 1) => Math.min(max, Math.max(0, Number(n) || 0));
  const dpr = () => Math.min(2, window.devicePixelRatio || 1);
  const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const reduced = () => motion?.matches || document.body.classList.contains('rm');
  const available = () => !!v2.superw?.isFeatureOpen?.();
  const number = n => Math.round(n).toLocaleString('en-US');
  const compact = n => (api.fmtN || api.fmt || number)(n);
  const price = (key, n) => key === 'cash' ? '$' + number(n) : number(n) + ' ' + key.toUpperCase();

  function setText(el, value) {
    if (el.textContent !== value) el.textContent = value;
  }

  function definition(id) {
    const catalog = v2.superw?.CATALOG;
    const def = (Array.isArray(catalog) ? catalog.find(d => d.id === id) : catalog?.[id]) || {};
    const [name, role, mod, accent] = fallback[id];
    return {
      ...def, id, name: def.name || name, shortName: (def.shortName || name).toUpperCase(),
      role: def.role || def.subtitle || def.desc || role,
      mod: def.tracks?.mod?.desc || def.tracks?.mod?.name || def.modName || mod,
      accent: def.accent || accent
    };
  }

  function progress(id) {
    const sw = v2.superw;
    const lv = sw?.getUpgrades?.(id) || {};
    const total = sw?.getTotalLevel?.(id) ?? keys.reduce((n, key) => n + (lv[key] || 0), 0);
    const mk = sw?.getMark?.(id) || (total >= 29 && lv.omega >= 3 ? 3 : total >= 13 ? 2 : 1);
    return { lv, total, mk };
  }

  function wallet() {
    const s = api.S;
    return { cash: s?.bank || 0, rp: s?.rp || 0, valor: s?.cmd?.v ?? api.cmdS?.()?.v ?? 0 };
  }

  function unlockState(def, funds) {
    const result = v2.superw?.canUnlock?.(def.id);
    const wave = api.rsProg?.() ?? api.S?.best ?? 0;
    const cost = def.unlockRp;
    const can = ok(result) && funds.rp >= (cost || 0) && !!v2.superw?.unlock;
    if (!can && wave < def.gateWave) return { text: 'REACH WAVE ' + def.gateWave + ' TO UNLOCK' };
    if (funds.rp < cost) return { text: 'NEED ' + price('rp', cost - funds.rp) };
    if (!can) return { text: result?.why || 'CHASSIS LOCKED' };
    return { can, text: 'UNLOCK CHASSIS · ' + price('rp', cost || 0) };
  }

  function readiness(funds) {
    const sw = v2.superw;
    for (const id of ids) {
      if (!sw?.isUnlocked?.(id)) {
        if (unlockState(definition(id), funds).can) return 'unlock';
      } else {
        for (const key of keys) {
          const cost = sw.getUpgradeCost?.(id, key);
          if (cost && !cost.maxed && cost.canAfford !== false && priceKeys.every(k => (cost[k] || 0) <= funds[k])) return 'upgrade';
        }
      }
    }
    return '';
  }

  const css = `
/* Entry points */
#swCard[hidden], #swHangar:not(.on), #swHangar [hidden], #v2SwWrap.off {display:none !important}
#swCard {min-width:0;align-self:stretch}
@media (max-width:899px),(max-height:500px) and (orientation:landscape) {#swCard {order:2}}
.sw-entry, #swHangar, #v2SwWrap {font-variant-numeric:tabular-nums}
.sw-entry {
  position:relative;display:grid;grid-template-columns:44px minmax(0,1fr) auto;
  align-items:center;gap:10px 12px;padding:15px;width:100%;text-align:left;
  border:1px solid #f8c56766;border-radius:var(--rad-lg);box-shadow:var(--v2-lift);
  background:linear-gradient(120deg,#dfa43d1f,transparent 55%),var(--v2-grid),var(--v2-steel);
  color:var(--c-text);font:700 13px/1.2 var(--f-display);cursor:pointer;touch-action:manipulation;
}
.sw-entry .eyebrow {grid-column:1/-1;letter-spacing:.125em;color:var(--c-gold-hi)}
.sw-entry .sw-dot {width:8px;height:8px;border-radius:50%;flex:none;margin-left:auto}
.sw-entry [data-ready=upgrade] {background:var(--c-green);box-shadow:0 0 10px #72e191a6}
.sw-entry [data-ready=unlock] {background:var(--c-gold-hi);box-shadow:0 0 10px #ffc24fbb}
.sw-entry canvas, #swRoster canvas, #swBtn canvas {pointer-events:none;cursor:inherit;flex:none}
.sw-entry canvas {
  background:radial-gradient(ellipse,#323934,#0c120f);border-radius:9px;
  box-shadow:0 0 0 1px var(--c-line-2),inset 0 2px 6px #0009;
}
.sw-id {min-width:0;display:grid;gap:5px}
.sw-id strong {font-size:16px;text-transform:uppercase;overflow-wrap:anywhere}
.sw-id small {display:flex;flex-wrap:wrap;gap:4px 8px;align-items:center;color:var(--c-text-2);font-size:12px}
.sw-mk {font:800 11px/1 var(--f-display);letter-spacing:.04em;border-radius:4px;color:var(--c-gold-hi);
  padding:4px 6px;border:1px solid #fcce6959;background:#251e10}
.sw-link {display:flex;align-items:center;justify-content:center;gap:6px;min-height:44px;
  color:var(--c-gold-hi);letter-spacing:.08em;font-size:12px;white-space:nowrap}
.sw-link b {font-size:18px}
#swApexBanner {padding:13px 16px;background:linear-gradient(122deg,#4b3a1e77,transparent 70%),var(--v2-grid),#15201f}
#swApexBanner .sw-link {padding:0 15px;color:var(--c-on-gold);background:var(--g-gold);
  border-radius:var(--rad-md);box-shadow:var(--v2-brass)}
@media (max-width:540px) {
  #swApexBanner {grid-template-columns:44px minmax(0,1fr)}
  #swApexBanner .sw-link {grid-column:1/-1}
  .sw-entry {padding:12px;gap:9px}
  .sw-entry .eyebrow {letter-spacing:.07em}
  .sw-id strong {font-size:14px}
  .sw-id small, .sw-link {font-size:11px}
}
@media (max-width:359px) {
  #swCard .sw-entry {grid-template-columns:44px minmax(0,1fr)}
  #swCard .sw-link {grid-column:1/-1;min-height:auto;justify-self:end}
}

/* Titanium frame and the fixed resource rail */
#swHangar {
  --sw-pad:clamp(12px,2vw,24px);--sw-gap:14px;
  position:fixed;inset:0;z-index:24;width:100%;height:100%;max-width:none;max-height:none;
  padding:0;margin:0;border:0;overflow:hidden;color:var(--c-text);font:500 13px/1.35 var(--f-body);
  background:radial-gradient(ellipse 75% 460px at 26% 0%,#dfac4920,transparent),var(--v2-grid),var(--c-bg);
  -webkit-backdrop-filter:none;backdrop-filter:none;animation:none;
}
#swHangar.on {display:flex;flex-direction:column;align-items:stretch;justify-content:flex-start}
#swHangar::backdrop {background:var(--c-bg)}
#swHangar button {
  min-height:44px;min-width:44px;cursor:pointer;padding:0 13px;border-radius:var(--rad-md);
  background:var(--v2-rim),var(--c-s3);color:var(--c-text);border:1px solid var(--c-line-2);
  box-shadow:var(--v2-edge);font:800 12px/1.25 var(--f-display);letter-spacing:.06em;
  font-variant-numeric:tabular-nums;touch-action:manipulation;
}
#swHangar button:disabled {cursor:default}
#swHangar button.sw-primary:enabled {
  color:var(--c-on-gold);border-color:#ffe49a;background:var(--g-gold);box-shadow:var(--v2-brass),var(--glow-gold);
}
#swHangar .sw-primary:disabled {color:var(--c-text-2);border-color:var(--c-line);background:#111715}
#swHangar .sw-primary[data-short=true] {color:var(--c-red-hi);border-color:#f381624d;background:#241815}
#swHangar .sw-rail {
  position:sticky;top:0;flex:none;z-index:2;padding:var(--safe-t) var(--safe-r) 0 var(--safe-l);
  background:linear-gradient(176deg,#26302a,#121815);border-bottom:1px solid #e9bb5955;
  box-shadow:var(--v2-edge),0 6px 18px #0006;
}
.sw-limit {max-width:var(--maxw,1180px);margin:auto;padding-inline:var(--sw-pad)}
.sw-rail .sw-limit {display:flex;align-items:center;padding-block:10px;gap:14px}
#swHangar h1 {margin:0;font:800 clamp(16px,1.65vw,22px)/1.15 var(--f-display);letter-spacing:.055em}
#swHangar h1 span {color:var(--c-gold-hi);display:block;font:700 11px/1.4 var(--f-display);letter-spacing:.21em}
.sw-funds {display:flex;align-items:center;justify-content:flex-end;gap:8px;flex-wrap:wrap;margin-left:auto}
.sw-funds span, .sw-cost span {
  display:inline-flex;align-items:center;gap:6px;padding:7px 10px;background:#0b100fc9;
  border:1px solid var(--c-line-2);border-radius:7px;font:800 13px/1.2 var(--f-display);
  font-variant-numeric:tabular-nums;white-space:nowrap;box-shadow:var(--v2-edge);
}
.sw-funds span:before {content:"";width:5px;height:12px;transform:skewX(-18deg);background:currentColor}
.sw-cash {color:var(--c-gold-hi)}
.sw-rp {color:var(--c-blue)}
.sw-valor {color:var(--c-valor)}
#swHangar .sw-scroll {
  flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;scrollbar-color:#546156 #101512;scrollbar-width:thin;
  padding:0 var(--safe-r) var(--safe-b) var(--safe-l);scroll-padding-block:14px;-webkit-overflow-scrolling:touch;
}
.sw-scroll>.sw-limit {display:grid;grid-template-columns:minmax(0,1fr);gap:var(--sw-gap);padding-block:16px 26px}

/* Preview glass. The model renderer gets the full surface in CSS pixels. */
#swStageWrap {
  --mark:#ffdb88;--rim:#cb9f4f;position:relative;isolation:isolate;
  height:clamp(270px,35vh,310px);border:1px solid #f3c36869;border-radius:var(--rad-lg);
  background:radial-gradient(ellipse 58% 105% at 50% 64%,#34474494,transparent),var(--v2-grid),#0d1515;
  box-shadow:var(--v2-lift),inset 0 0 65px #0008;
}
#swStageWrap[data-mk="2"] {--mark:#91f4ff;--rim:#2299c7}
#swStageWrap[data-mk="3"] {--mark:#ffdf75;--rim:#ff6641}
#swStageWrap.ticks:before, #swStageWrap.ticks:after {z-index:1;border-color:var(--mark)}
#swStageCv {position:absolute;inset:0;width:100%;height:100%;border-radius:inherit;touch-action:pan-y;cursor:grab}
#swStageCv:active {cursor:grabbing}
.sw-instruments, .sw-console {
  position:absolute;inset:0 0 auto;display:flex;pointer-events:none;justify-content:space-between;
  align-items:flex-start;gap:8px;padding:16px 18px;border-radius:inherit;
  background:linear-gradient(#030706c9,transparent);text-shadow:0 1px 4px #000;
}
.sw-instruments {padding-bottom:30px}
.sw-platform {min-width:0}
#swHangar .sw-platform h2 {
  margin:0;color:#fff9e8;text-transform:uppercase;font:800 clamp(19px,2vw,28px)/1.07 var(--f-display);
  letter-spacing:.04em;overflow-wrap:anywhere;text-wrap:balance;
}
#swRole {display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;
  color:#d8e2d8;margin:4px 0 8px;font:600 13px/1.25 var(--f-body)}
#swEra, #swLocked {
  background:#0c1212eb;color:var(--mark);border:1px solid var(--rim);border-left-width:4px;
  font:800 11px/1.1 var(--f-display);padding:5px 8px;display:inline-block;letter-spacing:.08em;border-radius:5px;
}
#swStageWrap[data-mk="3"] #swEra {background:linear-gradient(115deg,#751f18,#270f09);box-shadow:0 0 14px #ff6d2e45}
.sw-rating {flex:none;max-width:44%;text-align:right;color:#e9f1eb;font:700 12px/1.25 var(--f-display);
  font-variant-numeric:tabular-nums}
.sw-rating>span {display:inline-flex;gap:10px;align-items:center;padding:5px 10px;background:#0a110ff0;
  border:1px solid #e8c26a61;color:var(--c-gold-hi);font-size:11px;border-radius:6px;letter-spacing:.08em}
#swPower {font-size:18px;letter-spacing:0;line-height:1}
.sw-level {display:flex;justify-content:flex-end;align-items:center;gap:8px;margin:8px 0 4px}
.sw-level i {display:block;flex:1;height:6px;background:#040807cc;border-radius:3px;
  overflow:hidden;box-shadow:0 0 0 1px #ffffff38}
.sw-level u {display:block;height:100%;background:linear-gradient(90deg,var(--rim),var(--mark));transform-origin:left}
.sw-console {inset:auto 0 0;align-items:flex-end;padding-top:30px;background:linear-gradient(transparent,#020606cc)}
.sw-console button {pointer-events:auto}
.sw-inspect {display:flex;align-items:center;gap:10px;font:700 11px var(--f-display);letter-spacing:.08em}
.sw-toggle {display:flex;background:#0a100fee;border:1px solid var(--c-line-2);border-radius:9px}
#swHangar .sw-toggle button {padding:0;width:46px;color:#d5dfde;font-size:14px;border:0;background:none;box-shadow:none}
#swHangar .sw-toggle [aria-pressed=true] {color:var(--mark);background:#f4e3ad1c;
  box-shadow:inset 0 0 0 1px var(--rim),inset 0 -3px var(--mark)}
#swLocked {color:var(--c-gold-hi);border-color:#f9bb4c;background:#261a0c}
#swHangar #swFire {display:flex;align-items:center;justify-content:center;gap:9px;border:1px solid var(--mark);
  color:var(--mark);background:linear-gradient(135deg,#383327,#111615);min-width:134px}
#swHangar #swFire:before {content:"";width:11px;height:11px;border:2px solid;border-radius:50%;
  background:radial-gradient(circle,currentColor 0 2px,transparent 3px)}
#swEvolveBanner {
  position:absolute;top:50%;left:0;right:0;transform:translateY(-50%);padding:16px 10px;pointer-events:none;
  text-align:center;font:800 clamp(16px,2.2vw,26px)/1.2 var(--f-display);letter-spacing:.07em;
  border-block:2px solid var(--mark);color:var(--mark);text-shadow:0 2px 4px #000;
  background:linear-gradient(105deg,#08100dbb,#101513fa 35% 65%,#08100dbb);box-shadow:0 0 24px var(--rim);
}

/* Selection rack, capability strip and modular upgrades */
#swRoster {display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:8px}
#swHangar .sw-slot {
  position:relative;display:flex;align-items:center;justify-content:center;gap:7px;padding:11px 6px;
  color:var(--c-text-2);background:var(--g-card);border-color:var(--c-line);letter-spacing:.015em;
}
#swHangar .sw-slot[aria-pressed=true] {
  border-color:var(--accent);color:var(--c-text);box-shadow:inset 0 -3px var(--accent),var(--v2-lift);
  background:linear-gradient(145deg,#ffffff0e,transparent),var(--c-s3);
}
.sw-slot span {display:flex;flex-direction:column;align-items:flex-start;gap:5px}
.sw-slot small {color:var(--accent);background:#0b1211;border-radius:4px;padding:4px 5px;font:700 11px/1.1 var(--f-display);
  font-variant-numeric:tabular-nums;letter-spacing:0}
.sw-slot[data-status=locked] small {color:#bac5c0}
.sw-slot[data-status=locked] canvas {filter:grayscale(.6);opacity:.72}
.sw-slot[data-status=equipped] small {color:var(--c-green);background:#0d2819}
#swActionBar {
  display:flex;align-items:center;gap:12px;padding:12px;background:var(--v2-steel);
  border:1px solid var(--c-line-2);border-radius:var(--rad-lg);box-shadow:var(--v2-lift);
}
.sw-stats {display:grid;flex:1;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}
.sw-stats span {display:flex;flex-direction:column;gap:3px;padding:4px 8px;border-left:2px solid var(--c-line-2);
  font:700 11px/1.15 var(--f-display);letter-spacing:.055em;color:var(--c-text-2)}
.sw-stats b {color:var(--c-text);font:800 17px/1.1 var(--f-display);font-variant-numeric:tabular-nums}
#swHangar #swPrimary {min-height:48px;min-width:254px;padding-block:7px;font-size:13px}
#swHangar #swPrimary[data-equipped=true] {
  color:#acf7c7;border-color:#6edb8e80;background:linear-gradient(115deg,#14422a,#172a22);
  box-shadow:var(--v2-edge),inset 3px 0 var(--c-gold-hi);
}
.sw-tracks-head {display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin:5px 0 0}
.sw-section {display:flex;align-items:center;gap:12px;margin:0;flex:1 1 180px;color:var(--c-gold-hi)}
.sw-section:after {content:"";height:1px;background:var(--c-line-2);flex:1}
.sw-bulk {
  display:inline-flex;align-items:center;gap:3px;padding:3px;border-radius:10px;
  background:#0b110fee;border:1px solid var(--c-line-2);box-shadow:inset 0 1px 4px #0006;flex:none;
}
#swHangar .sw-bulk button {
  min-width:48px;min-height:44px;padding:0 11px;border:0;border-radius:7px;
  background:transparent;box-shadow:none;color:var(--c-text-2);font:800 13px/1 var(--f-display);letter-spacing:.04em;
}
#swHangar .sw-bulk button[aria-pressed=true] {
  color:var(--c-on-gold);background:var(--g-gold);box-shadow:var(--v2-brass);
}
#swTracks {display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px}
.sw-track {
  --ink:var(--c-gold-hi);display:flex;flex-direction:column;gap:10px;padding:15px;min-width:0;
  background:var(--g-card);border:1px solid var(--c-line-2);border-radius:var(--rad-lg);box-shadow:var(--v2-lift);
}
.sw-track[data-track=omega] {
  --ink:var(--c-valor);border-color:#ff98645e;
  background:linear-gradient(135deg,#51251b99,#32131340 85%),var(--v2-grid),var(--c-s2);
}
.sw-track[data-track=omega] h3 {color:var(--c-gold-hi);letter-spacing:.05em}
.sw-track h3 {display:flex;align-items:center;gap:8px;margin:0;font:800 15px/1.15 var(--f-display)}
.sw-track svg {width:22px;height:22px;flex:none;color:var(--ink)}
.sw-track h3 b {margin-left:auto;flex:none;color:var(--ink);font-size:11px;font-variant-numeric:tabular-nums}
.sw-pips {display:grid;grid-template-columns:repeat(10,minmax(0,1fr));gap:4px}
.sw-pips i {height:6px;border-radius:2px;background:#070d0c;box-shadow:0 1px #ffffff1c}
.sw-pips .sw-lit {background:var(--ink);box-shadow:inset 0 1px #fff6,0 0 6px #ffc65526}
.sw-track p {margin:0;color:var(--c-text-2);font:500 13px/1.4 var(--f-body);text-wrap:pretty}
.sw-cost {margin-top:auto;display:flex;flex-wrap:wrap;align-items:center;gap:5px;padding-top:3px}
.sw-cost:empty {display:none}
.sw-cost span {padding:5px 7px;font-size:12px;border-color:var(--c-line)}
.sw-cost .sw-short {border-color:var(--c-red-hi);background:#371a14}
#swHangar .sw-track button {padding:6px;overflow-wrap:anywhere}
#swHangar .sw-track [data-max=true] {color:var(--ink);border-color:currentColor}
@media (max-width:1119px) {
  #swHangar .sw-slot {flex-direction:column;gap:3px;padding:7px 4px 10px}
  .sw-slot span {align-items:center}
  .sw-stats span {letter-spacing:.025em}
}
@media (max-width:899px) {
  #swHangar {--sw-gap:10px}
  #swRoster {
    display:flex;overflow-x:auto;scroll-snap-type:x mandatory;overscroll-behavior-x:contain;scrollbar-width:thin;
    scrollbar-color:#8d794a transparent;margin-inline:-4px;padding:4px;
  }
  #swHangar .sw-slot {flex:1 0 112px;scroll-snap-align:center}
  #swHangar #swPrimary {min-width:210px;max-width:40%;font-size:12px}
  .sw-rail .sw-limit {gap:8px;flex-wrap:wrap;padding-block:7px}
  .sw-funds {gap:5px}
  .sw-funds span {font-size:12px;padding:6px 8px}
  .sw-scroll>.sw-limit {padding-top:10px}
  .sw-stats span {padding:3px 6px}
  .sw-stats b {font-size:15px}
  #swTracks {gap:10px}
  .sw-track {padding:12px}
}
@media (max-width:719px) {
  .sw-funds {flex:1 1 100%;justify-content:stretch}
  .sw-funds span {flex:auto;justify-content:center;padding:5px;gap:5px}
  .sw-funds span:before {width:4px;height:10px}
  #swHangar h1 {flex:1;font-size:15px}
  #swActionBar {flex-direction:column;align-items:stretch;gap:10px;padding:10px}
  #swHangar #swPrimary {width:100%;min-width:0;max-width:none}
  .sw-stats {grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
  .sw-stats span {background:var(--c-inset);border-radius:5px;padding:6px 8px}
  .sw-instruments,.sw-console {padding:10px;gap:4px}
  #swHangar .sw-platform h2 {font-size:16px;letter-spacing:.015em}
  .sw-rating {font-size:11px;max-width:45%}
  .sw-rating>span {padding:4px 6px;gap:4px;flex-wrap:wrap;justify-content:flex-end;letter-spacing:0}
  #swPower {font-size:14px}
  #swRole {font-size:11px;margin:3px 0 5px}
  .sw-level {margin:5px 0 3px}
  #swEra, #swLocked {font-size:11px;padding:4px 5px;letter-spacing:.015em}
  .sw-inspect {flex-direction:column;align-items:flex-start;gap:3px}
  #swLocked {position:absolute;bottom:60px;right:10px}
  #swHangar #swFire {padding:0 8px;min-width:112px;gap:6px}
  #swHangar .sw-toggle button {width:44px}
  #swEvolveBanner {font-size:15px;padding:9px 6px}
}
@media (max-width:639px) and (orientation:portrait) {
  #swStageWrap {height:clamp(210px,29vh,230px)}
  #swTracks {grid-template-columns:minmax(0,1fr)}
}
@media (max-height:500px) and (orientation:landscape) {
  #swStageWrap {height:clamp(170px,47vh,195px)}
  .sw-instruments,.sw-console {padding:8px 10px}
  #swHangar .sw-platform h2 {font-size:17px}
  #swRole {font-size:11px;margin:2px 0 5px;max-width:215px}
  .sw-rating {font-size:11px}
  .sw-rail .sw-limit {padding-block:4px}
  .sw-funds {flex:1;flex-wrap:nowrap}
  .sw-funds span {padding:5px;font-size:11px}
  .sw-funds span:before {display:none}
  #swHangar h1 {flex:0 1 auto;max-width:32%;font-size:14px}
  .sw-inspect {flex-direction:row;align-items:center}
  #swLocked {position:static}
  #swTracks {grid-template-columns:repeat(2,minmax(0,1fr))}
}

/* Keep the thumb-side anchors in sync with v2_ui's Silo and joystick rails. */
#hud[data-mode] #v2SwWrap {
  position:fixed;z-index:22;pointer-events:none;top:auto;display:flex;
  right:calc(var(--m) + var(--bsR));bottom:calc(292px + var(--bsB));transition-property:none !important;
}
body.lefty #hud[data-mode=desk] #v2SwWrap {right:auto;left:calc(var(--m) + var(--bsL))}
body.mobile #hud[data-mode=desk] #v2SwWrap {right:calc(108px + var(--bsR));bottom:calc(356px + var(--bsB))}
body.mobile.lefty #hud[data-mode=desk] #v2SwWrap {right:auto;left:calc(108px + var(--bsL))}
#hud[data-mode=port] #v2SwWrap {right:auto;left:calc(16px + var(--bsL));bottom:calc(156px + var(--bsB))}
body.lefty #hud[data-mode=port] #v2SwWrap {left:auto;right:calc(16px + var(--bsR))}
#hud[data-mode=land] #v2SwWrap {right:auto;left:calc(var(--bsL) + 126px);bottom:calc(var(--bsB) + 10px)}
body.lefty #hud[data-mode=land] #v2SwWrap {left:auto;right:calc(var(--bsR) + 126px)}
/* The telemetry rail flips when a banner pushes it down past the Silo.
   Leave 8px beside the trigger on that side, including in left-handed mode. */
#hud[data-mode=port]:has(#v2SwWrap:not(.off)) #v2HudTel[data-side=left] {
  left:calc(98px + var(--bsL));max-width:min(210px,52vw,calc(100vw - 184px - var(--bsL) - var(--bsR)));
}
body.lefty #hud[data-mode=port]:has(#v2SwWrap:not(.off)) #v2HudTel[data-side=right] {
  right:calc(98px + var(--bsR));max-width:min(210px,52vw,calc(100vw - 184px - var(--bsL) - var(--bsR)));
}
body.lefty #hud[data-mode=land]:has(#v2SwWrap:not(.off)) #v2HudTel {
  right:calc(10px + var(--bsR));max-width:var(--gw,176px);
}
@media (max-height:700px),(max-width:1039px) {
  body:not(.lefty) #hud[data-mode=desk]:has(#v2SwWrap:not(.off)) #v2HudTel {
    right:calc(var(--m) + 90px + var(--bsR));
  }
  body.mobile:not(.lefty) #hud[data-mode=desk]:has(#v2SwWrap:not(.off)) #v2HudTel {
    right:calc(198px + var(--bsR));
  }
}
#hud[data-mode] #v2SwWrap #swBtn {
  position:relative !important;top:auto !important;right:auto !important;bottom:auto !important;left:auto !important;
  --s:82px;--ink:#afbdc2;--metal:#70818c;--glint:#859aa031;
  width:var(--s);height:var(--s);min-height:var(--s);aspect-ratio:1;flex:none;pointer-events:auto;
  touch-action:manipulation;-webkit-tap-highlight-color:transparent;-webkit-user-select:none;user-select:none;
  gap:1px;border:1px solid var(--metal);border-radius:19px;color:var(--ink);
  background:linear-gradient(155deg,#29322ff5,#0d1516fa);box-shadow:var(--v2-ring),0 0 14px var(--glint);
  font:800 11px/1.1 var(--f-display);font-variant-numeric:tabular-nums;
}
#hud[data-mode=port] #v2SwWrap #swBtn, #hud[data-mode=land] #v2SwWrap #swBtn {--s:78px}
#hud[data-mode] #v2SwWrap #swBtn.ready {
  --metal:#ffcd55;--ink:#ffe69d;--glint:#ffc13c69;
  background:repeating-linear-gradient(125deg,#fcca4926 0 5px,transparent 5px 10px) center top/100% 9px no-repeat,
    linear-gradient(155deg,#70450fe8,#221c0efc 65%,#44300ff7);
}
#hud[data-mode] #v2SwWrap #swBtn.active {
  --metal:#67f5ff;--ink:#ffe080;--glint:#6ceaff62;background:linear-gradient(155deg,#17545bfa,#07171af7 75%);
}
#hud[data-mode] #v2SwWrap #swBtn.recharging {--metal:#81c8ff;--ink:#b4dcff;--glint:#6e9cc337}
#hud[data-mode] #v2SwWrap #swBtn.expended canvas {filter:grayscale(1);opacity:.65}
#hud[data-mode] #v2SwWrap #swBtn:is(:disabled,[aria-disabled=true]) {opacity:1;cursor:default;transform:none}
#hud #v2SwWrap #swBtn .rg {
  inset:-1px;padding:3px;background:conic-gradient(var(--metal) calc(var(--p)*360deg),#c8d4ec20 0);
  -webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);
  mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);
  -webkit-mask-composite:xor;mask-composite:exclude;
}
#hud #swBtn .sw-unit, #hud #swBtn b {font:800 11px/1.1 var(--f-display);color:inherit;
  font-variant-numeric:tabular-nums;letter-spacing:-.02em;white-space:nowrap}
#hud #swBtn .sw-unit {font-weight:700;color:#edf2ea;letter-spacing:-.035em}
#hud #swBtn.active b {font-size:13px;color:var(--metal)}
#swBtn .sw-integrity {position:absolute;bottom:5px;left:14px;right:14px;height:3px;border-radius:2px;
  background:#fff3;overflow:hidden;display:none}
#swBtn.active .sw-integrity {display:block}
#swBtn .sw-integrity i {display:block;height:100%;background:var(--ink);transform-origin:left}
#hud #swBtn:not(.ready) kbd, body.mobile #hud #swBtn kbd {display:none}
@media (hover:hover) {
  .sw-entry:hover, #swHangar button:enabled:hover {filter:brightness(1.13);border-color:var(--c-gold-hi)}
}
@media (prefers-reduced-motion:no-preference) {
  body:not(.rm) :is(#swRoster,.sw-scroll) {scroll-behavior:smooth}
  body:not(.rm) :is(.sw-entry,#swHangar button) {transition:transform .12s,border-color .14s,filter .14s}
  body:not(.rm) :is(.sw-entry,#swHangar button):enabled:active {transform:scale(.975)}
  body:not(.rm,.rf) #swStageWrap.sw-firing {animation:swMuzzle .8s ease-out 4}
  body:not(.rm,.rf) #swEvolveBanner {animation:swEvolve 3.2s ease-out both}
  body:not(.rm,.rf) #hud[data-mode] #v2SwWrap #swBtn.ready {animation:swPulse 1.9s ease-in-out infinite}
}
@keyframes swPulse {50% {box-shadow:var(--v2-ring),0 0 23px #ffb62e99}}
@keyframes swMuzzle {12% {box-shadow:0 0 17px var(--rim),inset 0 0 29px var(--rim);border-color:var(--mark)}}
@keyframes swEvolve {
  0%,100% {opacity:0;transform:translateY(-50%) scaleY(.2)}
  10%,86% {opacity:1;transform:translateY(-50%) scaleY(1)}
}
`;

  function injectStyle() {
    if (byId('v2SuperwUiCss')) return;
    const style = document.createElement('style');
    style.id = 'v2SuperwUiCss';
    style.textContent = css;
    document.head.appendChild(style);
  }

  // A missing renderer must not leave a blank button. Use a stamped monogram
  // until the model script publishes its draw functions.
  const iconCache = new WeakMap();
  function emblem(ctx, id, size) {
    const def = definition(id);
    const r = size * .43;
    ctx.save();
    ctx.translate(size / 2, size / 2);
    ctx.beginPath();
    for (let i = 0; i <= 6; i++) {
      const a = i * Math.PI / 3 - Math.PI / 2;
      ctx.lineTo(r * Math.cos(a), r * Math.sin(a));
    }
    ctx.fillStyle = '#101917';
    ctx.fill();
    ctx.strokeStyle = def.accent;
    ctx.lineWidth = Math.max(1, size / 28);
    ctx.stroke();
    ctx.fillStyle = def.accent;
    ctx.font = '800 ' + Math.max(11, size * .31) + 'px system-ui';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(def.shortName.slice(0, 2), 0, 0);
    ctx.restore();
  }

  function icon(cv, id, mk, size) {
    const scale = dpr();
    const draw = v2.superwModels?.drawIcon;
    const last = iconCache.get(cv);
    if (last && last.id === id && last.mk === mk && last.draw === draw && last.scale === scale) return;
    cv.width = cv.height = Math.round(size * scale);
    cv.style.width = cv.style.height = size + 'px';
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.save();
    try {
      ctx.scale(scale, scale);
      if (draw) v2.superwModels.drawIcon(ctx, id, mk, size);
      else emblem(ctx, id, size);
    } finally {
      ctx.restore();
    }
    iconCache.set(cv, { id, mk, draw, scale });
  }

  function makeEntry(apex) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'sw-entry ticks';
    button.setAttribute('aria-haspopup', 'dialog');
    button.innerHTML = (apex ? '' :
      '<span class="eyebrow">SKUNKWORKS · SUPER WEAPON<i class="sw-dot"></i></span>') +
      '<canvas aria-hidden="true"></canvas><span class="sw-id"><strong></strong><small></small></span>' +
      '<span class="sw-link">' + (apex ? 'OPEN HANGAR' : 'HANGAR') + ' <b>→</b></span>';
    button.addEventListener('click', event => {
      event.stopPropagation();
      open();
    });
    return button;
  }

  function updateEntry(button, apex) {
    const sw = v2.superw;
    const equipped = sw?.getEquipped?.();
    const id = ids.includes(equipped) ? equipped : ids[0];
    const mk = progress(id).mk;
    const name = definition(id).name;
    icon(button.querySelector('canvas'), id, mk, 44);
    const status = button.querySelector('small');
    setText(button.querySelector('strong'), apex ? 'SUPER WEAPON HANGAR' : equipped ? name : 'SELECT CHASSIS');
    if (apex) {
      const owned = ids.filter(key => sw?.isUnlocked?.(key)).length;
      setText(status, owned + '/6 PLATFORMS' + (equipped ? ' · MK ' + roman[mk] + ' · ' + name : ' · NONE EQUIPPED'));
    } else {
      const ready = readiness(wallet());
      const dot = button.querySelector('.sw-dot');
      dot.dataset.ready = ready;
      dot.title = ready === 'unlock' ? 'Chassis available' : ready ? 'Upgrade available' : '';
      if (equipped) {
        const badge = document.createElement('b');
        badge.className = 'sw-mk';
        badge.textContent = 'MK ' + roman[mk];
        status.replaceChildren(badge, 'POWER RATING ' + number(sw.getPowerRating?.(id) ?? 0));
      } else setText(status, '6 Experimental Platforms');
    }
  }

  function renderBase() {
    const cmd = document.querySelector('#home .view[data-v="base"] #cmdCard');
    if (!cmd) return;
    let card = byId('swCard');
    if (!card) {
      card = document.createElement('div');
      card.id = 'swCard';
    }
    if (cmd.nextElementSibling !== card) cmd.after(card);
    card.hidden = !available();
    if (card.hidden) {
      if (card.firstChild) card.replaceChildren();
      return;
    }
    if (!card.firstChild) card.append(makeEntry(false));
    updateEntry(card.firstElementChild, false);
  }

  let researchRoot, researchObserver;
  function renderResearch() {
    const rd = byId('rd');
    if (rd !== researchRoot) {
      researchObserver?.disconnect();
      researchRoot = rd;
      if (rd && window.MutationObserver) {
        // Apex tab switches bypass renderResearch. Ignore our banner and text changes.
        researchObserver = new MutationObserver(records => {
          if (records.some(r => r.target === rd || r.target.id === 'apexView')) mountBanner();
        });
        researchObserver.observe(rd, { childList: true, subtree: true });
      }
    }
    mountBanner();
  }

  function mountBanner() {
    const hdr = researchRoot?.querySelector('#apexView > .apex-hdr');
    let banner = byId('swApexBanner');
    if (!hdr || !available()) {
      banner?.remove();
      return;
    }
    if (!banner) {
      banner = makeEntry(true);
      banner.id = 'swApexBanner';
    }
    if (hdr.nextElementSibling !== banner) hdr.after(banner);
    updateEntry(banner, true);
  }

  // The permanent controls are updated in place to preserve focus and scroll.
  let hangar, stage, stageCtx, stageObserver, opener;
  let selected, inspectMk, bulkQty = 1, raf = 0, width = 0, height = 0;
  let fireEnd = 0, evolutionEnd = 0, dirty = true, nextCheck = 0;
  let lastFunds, lastModels, drag;
  const preview = { testFireT: 0, evolveFlashT: 0, inspectAngle: 0, lockedPreview: false };
  const glyphs = {
    fire: 'M3 12h5m8 0h5M12 3v5m0 8v5M4 12a8 8 0 1 0 16 0 8 8 0 1 0-16 0',
    sec: 'M3 5h6v6H3zM15 5h6v6h-6zM6 11v4h12v-4M12 15v5',
    hull: 'M12 2l8 3v6q0 6-8 11-8-5-8-11V5zM8 10l4 4 4-4',
    mod: 'M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3',
    omega: 'M3 16v4h7v-2a7.7 7.7 0 1 1 4 0v2h7v-4'
  };
  function trackMarkup(key) {
    return `<article class="sw-track" data-track="${key}">
      <h3><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"
        aria-hidden="true"><path d="${glyphs[key]}"/></svg>${tracks[key]}<b></b></h3>
      <div class="sw-pips" aria-hidden="true">${'<i></i>'.repeat(10)}</div>
      <p></p><div class="sw-cost"></div>
      <button type="button" class="sw-primary" data-buy="${key}"></button>
    </article>`;
  }

  function buildHangar() {
    hangar = document.createElement('dialog');
    hangar.id = 'swHangar';
    hangar.className = 'modal';
    hangar.setAttribute('aria-labelledby', 'swTitle');
    hangar.setAttribute('aria-modal', 'true');
    hangar.innerHTML = `
      <header class="sw-rail"><div class="sw-limit">
        <button type="button" id="swBack" autofocus>← BACK</button>
        <h1 id="swTitle"><span>SKUNKWORKS ·</span> SUPER WEAPON HANGAR</h1>
        <div class="sw-funds" aria-label="Resources">
          <span class="sw-cash"></span><span class="sw-rp"></span><span class="sw-valor"></span>
        </div>
      </div></header>
      <div class="sw-scroll"><div class="sw-limit">
        <section id="swStageWrap" class="ticks" aria-label="Chassis preview">
          <canvas id="swStageCv" aria-label="Drag horizontally to inspect"></canvas>
          <div class="sw-instruments">
            <div class="sw-platform"><h2 id="swName"></h2><div id="swRole"></div><span id="swEra"></span></div>
            <div class="sw-rating"><span>POWER RATING <b id="swPower"></b></span>
              <div class="sw-level"><i><u id="swFill"></u></i><b id="swLevel"></b></div>
              <div id="swNext"></div>
            </div>
          </div>
          <div class="sw-console">
            <div class="sw-inspect">PREVIEW MARK
              <div class="sw-toggle" role="group" aria-label="Preview Mark">
                ${[1, 2, 3].map(m => `<button type="button" data-mk="${m}" aria-label="Preview Mk ${roman[m]}">${roman[m]}</button>`).join('')}
              </div>
              <span id="swLocked" hidden>LOCKED PREVIEW</span>
            </div>
            <button type="button" id="swFire">TEST FIRE</button>
          </div>
          <div id="swEvolveBanner" role="status" hidden></div>
        </section>
        <div id="swRoster" role="group" aria-label="Select chassis">
          ${ids.map(id => `<button type="button" class="sw-slot" data-id="${id}">
            <canvas aria-hidden="true"></canvas><span><b></b><small></small></span></button>`).join('')}
        </div>
        <section id="swActionBar" aria-label="Chassis capabilities">
          <div class="sw-stats">
            <span>FIELD DURATION<b id="swDuration"></b></span><span>WAVE RECHARGE<b id="swRecharge"></b></span>
            <span>COMBAT POWER<b id="swCombat"></b></span><span>ACTIVE HARDPOINTS<b id="swPoints"></b></span>
          </div>
          <button type="button" class="sw-primary" id="swPrimary"></button>
        </section>
        <div class="sw-tracks-head">
          <div class="eyebrow sw-section">MODULAR UPGRADES</div>
          <div class="sw-bulk" id="swBulkSeg" role="group" aria-label="Upgrade quantity">
            <button type="button" data-bulk="1" aria-pressed="true">+1</button>
            <button type="button" data-bulk="5" aria-pressed="false">+5</button>
            <button type="button" data-bulk="10" aria-pressed="false">+10</button>
          </div>
        </div>
        <div id="swTracks">${keys.map(trackMarkup).join('')}</div>
        <div class="sr-only" role="status" id="swNotice"></div>
      </div></div>`;
    document.body.append(hangar);
    hangar.addEventListener('click', onHangarClick);
    hangar.addEventListener('cancel', event => { event.preventDefault(); close(); });
    stage = byId('swStageCv');
    stageCtx = stage.getContext('2d');
    if (window.ResizeObserver) stageObserver = new ResizeObserver(sizeStage);
    stage.addEventListener('pointerdown', e => {
      if (!e.isPrimary || e.button !== 0) return;
      stage.setPointerCapture?.(e.pointerId);
      drag = { id: e.pointerId, x: e.clientX, angle: preview.inspectAngle };
    });
    stage.addEventListener('pointermove', e => {
      if (drag?.id !== e.pointerId) return;
      preview.inspectAngle = drag.angle + (e.clientX - drag.x) * Math.PI * 2 / Math.max(1, width);
      dirty = true;
    });
    stage.addEventListener('lostpointercapture', () => { drag = null; });
  }

  function trackDetail(def, key, lv, stats, next) {
    const track = def.tracks?.[key];
    switch (key) {
      case 'fire': {
        if (next) return 'Next · ' + next;
        const power = stats.fireMult ? ' · ' + stats.fireMult.toFixed(2) + '× firepower' : '';
        return (track?.name || 'Primary weapon damage') + power;
      }
      case 'sec':
        if (lv < 2) return 'Lv 2 unlocks the 2nd weapon · Lv 6 unlocks heavy salvo / 3rd weapon.';
        if (lv < 6) return '2nd weapon online · Lv 6 unlocks heavy salvo / 3rd weapon.';
        return (track?.name || 'Secondary array') + ' · All hardpoints online';
      case 'hull':
        return '26s → 76s duration · ' + (lv < 8 ? 'Lv 8 unlocks 25-wave recharge.' : '25-wave recharge online.');
      case 'mod': return next ? 'Next · ' + next : def.mod;
      case 'omega':
        return (track?.name ? track.name + ' · ' : '') +
          (stats.omegaActive ? 'Mk III OMEGA online' : 'Lv 3 + total Lv 29 unlocks Mk III OMEGA.');
    }
  }

  function renderTrack(card, def, level, owned, funds, stats) {
    const key = card.dataset.track;
    const max = level >= 10;
    const cost = !max && v2.superw?.getUpgradeCost?.(def.id, key, bulkQty);
    const steps = cost && !cost.maxed ? Math.max(1, cost.steps || Math.min(bulkQty, 10 - level)) : 0;
    const hitsMax = !max && steps > 0 && level + steps >= 10;
    setText(card.querySelector('h3 b'), 'LV ' + level + ' / 10');
    card.querySelectorAll('.sw-pips i').forEach((pip, i) => pip.classList.toggle('sw-lit', i < level));
    setText(card.querySelector('p'), trackDetail(def, key, level, stats, cost?.nextEffect));
    const row = card.querySelector('.sw-cost');
    const short = [];
    const pills = [];
    for (const currency of priceKeys) {
      const amount = cost?.[currency];
      if (!(amount > 0)) continue;
      const pill = document.createElement('span');
      pill.className = 'sw-' + currency;
      pill.textContent = price(currency, amount);
      if (amount > funds[currency]) {
        short.push(price(currency, Math.ceil(amount - funds[currency])));
        pill.classList.add('sw-short');
      }
      pills.push(pill);
    }
    row.replaceChildren(...pills);
    const button = card.querySelector('button');
    const blocked = !owned || max || !cost || cost.maxed || !v2.superw?.buyUpgrade || (!short.length && cost.canAfford === false);
    const buyLabel = steps > 1 ? (hitsMax ? 'MAX +' + steps : 'UPGRADE +' + steps) : 'UPGRADE';
    const label = max ? 'MAXED' : !owned ? 'CHASSIS LOCKED' : blocked ? 'UNAVAILABLE'
      : short.length ? 'NEED ' + short.join(' · ') : buyLabel;
    button.disabled = !!(blocked || short.length);
    button.dataset.max = max;
    button.dataset.short = !blocked && short.length > 0;
    button.setAttribute('aria-label', label + ' · ' + tracks[key]);
    setText(button, label);
  }

  function renderPreview(mk) {
    preview.lockedPreview = inspectMk > mk;
    byId('swStageWrap').dataset.mk = inspectMk;
    setText(byId('swEra'), 'MK ' + roman[inspectMk] + ' · ' + era[inspectMk]);
    byId('swLocked').hidden = !preview.lockedPreview;
    for (const button of hangar.querySelectorAll('button[data-mk]')) {
      button.setAttribute('aria-pressed', String(+button.dataset.mk === inspectMk));
    }
    dirty = true;
  }

  function renderHangar() {
    if (!isOpen()) return;
    if (!available() || api.running) return close();
    const sw = v2.superw;
    const equipped = sw.getEquipped?.();
    const funds = lastFunds = wallet();
    lastModels = v2.superwModels;
    for (const currency of priceKeys) {
      const pill = hangar.querySelector('.sw-funds .sw-' + currency);
      const value = compact(funds[currency]);
      pill.title = price(currency, funds[currency]);
      setText(pill, currency === 'cash' ? '$' + value : value + ' ' + currency.toUpperCase());
    }
    for (const slot of byId('swRoster').children) {
      const id = slot.dataset.id;
      const def = definition(id);
      const mk = progress(id).mk;
      const owned = sw.isUnlocked?.(id);
      slot.dataset.status = id === equipped ? 'equipped' : owned ? 'owned' : 'locked';
      slot.style.setProperty('--accent', def.accent);
      slot.setAttribute('aria-pressed', String(id === selected));
      setText(slot.querySelector('b'), def.shortName);
      setText(slot.querySelector('small'), id === equipped ? 'EQUIPPED' : owned ? 'MK ' + roman[mk]
        : def.gateWave ? 'LOCKED · W' + def.gateWave + '+' : 'LOCKED');
      icon(slot.querySelector('canvas'), id, mk, 44);
    }

    const def = definition(selected);
    const owned = !!sw.isUnlocked?.(selected);
    const { lv, total, mk } = progress(selected);
    const stats = sw.getStats?.(selected) || {};
    const rating = sw.getPowerRating?.(selected) ?? stats.powerRating ?? 0;
    setText(byId('swName'), def.name);
    setText(byId('swRole'), def.role);
    setText(byId('swPower'), number(rating));
    setText(byId('swLevel'), 'LV ' + total + ' / 50');
    byId('swFill').style.transform = 'scaleX(' + clamp(total / 50) + ')';
    setText(byId('swNext'), mk === 3 ? 'APEX MAX EVOLUTION'
      : mk === 2 ? 'Next: Mk III at Lv 29 + Omega Lv 3' : 'Next: Mk II at Lv 13');
    renderPreview(mk);

    const recharge = stats.rechargeWaves || (lv.hull >= 8 ? 25 : 0);
    const points = stats.activeHardpoints ?? stats.hardpoints ?? (1 + (stats.secTier ?? (lv.sec >= 6 ? 2 : lv.sec >= 2 ? 1 : 0)));
    setText(byId('swDuration'), (stats.duration ?? (26 + (lv.hull || 0) * 5)) + 's');
    setText(byId('swRecharge'), recharge ? recharge + 'w' : 'Lv 8 Hull');
    setText(byId('swCombat'), stats.dpsMult != null ? stats.dpsMult.toFixed(2) + '×'
      : compact(stats.dps ?? stats.power ?? rating));
    setText(byId('swPoints'), String(Array.isArray(points) ? points.length : points));
    const primary = byId('swPrimary');
    const action = owned ? { can: equipped !== selected && !!sw.equip,
      text: equipped === selected ? '✓ EQUIPPED FOR DEPLOYMENT' : 'EQUIP FOR RUN' } : unlockState(def, funds);
    setText(primary, action.text);
    primary.disabled = !action.can;
    primary.dataset.equipped = selected === equipped;
    primary.dataset.short = action.text.startsWith('NEED ');
    const savedBulk = api.S?.set?.swBulk;
    if (savedBulk === 1 || savedBulk === 5 || savedBulk === 10) bulkQty = savedBulk;
    const bulkSeg = byId('swBulkSeg');
    if (bulkSeg) {
      for (const b of bulkSeg.children) b.setAttribute('aria-pressed', String(+b.dataset.bulk === bulkQty));
    }
    for (const card of byId('swTracks').children) {
      renderTrack(card, def, lv[card.dataset.track] || 0, owned, funds, stats);
    }
  }

  function sizeStage() {
    if (!isOpen()) return;
    const scale = dpr();
    width = stage.clientWidth;
    height = stage.clientHeight;
    if (!width || !height) return;
    const w = Math.round(width * scale), h = Math.round(height * scale);
    if (stage.width !== w) stage.width = w;
    if (stage.height !== h) stage.height = h;
    dirty = true;
  }

  function paintStage(t) {
    const ctx = stageCtx;
    if (!ctx || !width || !height) return;
    ctx.save();
    try {
      ctx.setTransform(stage.width / width, 0, 0, stage.height / height, 0, 0);
      ctx.clearRect(0, 0, width, height);
      if (v2.superwModels?.drawHangarPreview) {
        v2.superwModels.drawHangarPreview(ctx, selected, inspectMk, preview, width, height, t);
      } else {
        const size = Math.min(height * .42, width * .25);
        ctx.translate((width - size) / 2, (height - size) / 2);
        emblem(ctx, selected, size);
      }
    } finally {
      ctx.restore();
    }
  }

  function frame(now) {
    if (!isOpen()) return;
    if (api.running) return close();
    if (now >= nextCheck) {
      nextCheck = now + 500;
      const funds = wallet();
      if (lastModels !== v2.superwModels || priceKeys.some(k => funds[k] !== lastFunds?.[k])) {
        renderHangar();
        if (!isOpen()) return;
      }
    }
    if (fireEnd && now >= fireEnd) {
      fireEnd = 0;
      byId('swStageWrap').classList.remove('sw-firing');
      dirty = true;
    }
    if (evolutionEnd && now >= evolutionEnd) {
      evolutionEnd = 0;
      byId('swEvolveBanner').hidden = true;
      dirty = true;
    }
    const still = reduced();
    if (dirty || !still) {
      preview.testFireT = clamp((fireEnd - now) / 1000, 3.2);
      preview.evolveFlashT = still || document.body.classList.contains('rf') ? 0 : clamp((evolutionEnd - now) / 1000, 3.2);
      paintStage(still ? 0 : now / 1000);
      dirty = false;
    }
    if (isOpen()) raf = requestAnimationFrame(frame);
  }

  function resetEffects() {
    fireEnd = evolutionEnd = preview.testFireT = preview.evolveFlashT = 0;
    byId('swEvolveBanner').hidden = true;
    byId('swStageWrap').classList.remove('sw-firing');
  }

  function triggerTestFire() {
    if (!isOpen() || api.running) return false;
    preview.testFireT = 3.2;
    fireEnd = performance.now() + 3200;
    dirty = true;
    const wrap = byId('swStageWrap');
    if (wrap.classList.contains('sw-firing')) {
      for (const a of wrap.getAnimations?.() || []) if (a.animationName === 'swMuzzle') a.currentTime = 0;
    }
    wrap.classList.add('sw-firing');
    const sounds = { behemoth: 'cannon', valkyrie: 'jet', ratte: 'tank', archangel: 'laser', titanx: 'zap', hivemind: 'swarm' };
    api.sfx?.(sounds[selected]);
    return true;
  }

  function flash(el) {
    if (!reduced() && !document.body.classList.contains('rf')) {
      el.animate?.([{ boxShadow: '0 0 20px #ffca6580, inset 0 0 0 2px #ffce69' }, { boxShadow: 'none' }], 500);
    }
  }

  function celebrate(mk) {
    inspectMk = mk;
    const banner = byId('swEvolveBanner');
    setText(banner, mk === 3 ? 'OMEGA PROTOCOL ONLINE — MK III!' : 'EVOLVED TO MK II HEAVY!');
    banner.hidden = false;
    evolutionEnd = performance.now() + 3200;
    hangar.querySelector('.sw-scroll').scrollTo({ top: 0, behavior: reduced() ? 'instant' : 'smooth' });
    triggerTestFire();
  }

  let transacting = false;
  function purchase(button) {
    const sw = v2.superw;
    if (!sw || api.running || transacting || button.disabled || !available()) return;
    const key = button.dataset.buy;
    const before = progress(selected);
    const owned = sw.isUnlocked?.(selected);
    let result;
    // Some versions emit superwChanged synchronously, others just return a bool.
    transacting = true;
    try {
      if (key) result = owned && sw.buyUpgrade?.(selected, key, bulkQty);
      else result = owned ? sw.equip?.(selected) : sw.unlock?.(selected);
    } finally {
      transacting = false;
    }
    const after = progress(selected);
    const success = ok(result) && (!key || !sw.getUpgrades || after.lv[key] > (before.lv[key] || 0));
    if (success) {
      api.sfx?.('buy');
      api.hapt?.('medium', 'buy', 60);
      if (key) flash(button.closest('.sw-track'));
      if (after.mk > before.mk) celebrate(after.mk);
      else flash(byId('swStageWrap'));
      setText(byId('swNotice'), key ? tracks[key] + ' level ' + after.lv[key]
        : definition(selected).name + (owned ? ' equipped' : ' unlocked'));
      api.renderHome?.();
    } else {
      api.sfx?.('deny');
      setText(byId('swNotice'), result?.why || 'Purchase unavailable');
    }
    renderBase();
    mountBanner();
    renderHangar();
  }

  function select(id) {
    selected = id;
    inspectMk = progress(id).mk;
    preview.inspectAngle = 0;
    resetEffects();
    renderHangar();
    byId('swRoster').querySelector('[aria-pressed=true]')?.scrollIntoView({
      block: 'nearest', inline: 'nearest', behavior: reduced() ? 'instant' : 'smooth'
    });
  }

  function onHangarClick(event) {
    const button = event.target.closest('button');
    if (!button || button.disabled || !isOpen()) return;
    event.stopPropagation();
    if (button.id === 'swBack') return close();
    if (button.id === 'swFire') return triggerTestFire();
    if (button.dataset.id) return select(button.dataset.id);
    if (button.dataset.bulk) {
      const next = +button.dataset.bulk;
      if (next === 1 || next === 5 || next === 10) {
        bulkQty = next;
        if (api.S?.set) {
          api.S.set.swBulk = bulkQty;
          api.save?.();
        }
        api.sfx?.('buy');
        renderHangar();
      }
      return;
    }
    if (button.dataset.mk) {
      resetEffects();
      inspectMk = +button.dataset.mk;
      renderPreview(progress(selected).mk);
    } else if (button.id === 'swPrimary' || button.dataset.buy) purchase(button);
  }

  function isOpen() {
    return !!hangar?.classList.contains('on');
  }

  function open() {
    if (api.running || !available()) return false;
    if (isOpen()) {
      renderHangar();
      return true;
    }
    injectStyle();
    if (!hangar) buildHangar();
    opener = document.activeElement;
    hangar.classList.add('on');
    if (hangar.showModal) hangar.showModal();
    else hangar.setAttribute('open', '');
    const equipped = v2.superw?.getEquipped?.();
    select(ids.includes(equipped) ? equipped : ids.find(id => v2.superw?.isUnlocked?.(id)) || ids[0]);
    hangar.querySelector('.sw-scroll').scrollTop = 0;
    byId('swBack').focus({ preventScroll: true });
    stageObserver?.observe(stage);
    sizeStage();
    nextCheck = 0;
    raf = requestAnimationFrame(frame);
    return true;
  }

  function close() {
    if (!isOpen()) return;
    cancelAnimationFrame(raf);
    raf = 0;
    stageObserver?.disconnect();
    drag = null;
    resetEffects();
    hangar.classList.remove('on');
    if (hangar.close) hangar.close();
    else hangar.removeAttribute('open');
    if (!api.running) {
      const target = opener?.isConnected ? opener : byId('swApexBanner');
      target?.focus({ preventScroll: true });
    }
    opener = null;
  }

  // Battle trigger. The frame hook only samples state every 100ms. No geometry
  // reads, selector scans, canvas redraws or repeated style writes on idle frames.
  let hud, nextHud = 0, lastTapAt = 0;
  function mountHud() {
    const root = byId('hud');
    if (!root || hud?.wrap.parentNode === root) return;
    const wrap = document.createElement('div');
    wrap.id = 'v2SwWrap';
    wrap.className = 'off';
    wrap.innerHTML = `<button id="swBtn" class="rbtn" type="button" aria-keyshortcuts="Z" aria-disabled="true">
      <span class="rg" aria-hidden="true"></span><canvas aria-hidden="true"></canvas>
      <span class="sw-unit"></span><b></b><span class="sw-integrity" aria-hidden="true"><i></i></span><kbd>Z</kbd>
    </button>`;
    root.append(wrap);
    const button = wrap.firstElementChild;
    hud = { wrap, button, name: button.querySelector('.sw-unit'), label: button.querySelector('b'),
      hp: button.querySelector('i'), cv: button.querySelector('canvas') };
    // Instant 0ms trigger on iOS WKWebView (never dropped by multi-touch or thumb drift).
    button.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      lastTapAt = performance.now();
      deploy(true);
    }, { passive: false });
    for (const event of ['mousedown', 'touchstart']) {
      button.addEventListener(event, e => e.stopPropagation(), { passive: true });
    }
    button.addEventListener('click', e => {
      e.preventDefault();
      e.stopPropagation();
      if (performance.now() - lastTapAt < 350) return;
      deploy(true);
    });
  }

  function hideHud() {
    if (hud && !hud.wrap.classList.contains('off')) hud.wrap.classList.add('off');
    nextHud = 0;
  }

  function inBattle() {
    return api.running && !api.paused && !api.G?.choosing && !api.G?.over;
  }

  function updateHud(force) {
    if (!hud || !inBattle()) return hideHud();
    const now = performance.now();
    if (!force && now < nextHud) return;
    nextHud = now + 100;
    const sw = v2.superw;
    const equipped = sw?.getEquipped?.();
    const state = equipped && sw.getBattleState?.();
    if (!state || state.equipped === false || state.maxCharges === 0) {
      hideHud();
      nextHud = now + 100;
      return;
    }
    const id = state.id || state.equippedId || equipped;
    const mk = state.mk || state.mark || sw.getMark?.(id) || 1;
    const active = state.active;
    const ready = !active && (state.ready ?? state.canDeploy ?? (state.charges > 0));
    const recharge = state.rechargeWaves || 25;
    const held = state.wavesHeld || 0;
    let mode = 'expended', label = 'EXPENDED', p = 0;
    if (active) {
      const time = active.timeLeft ?? active.life ?? 0;
      p = active.pct ?? time / (active.duration || active.maxLife || 1);
      const hp = clamp(active.hpFrac ?? active.hpPct ?? (active.maxHp ? active.hp / active.maxHp : 1)).toFixed(3);
      if (hp !== hud.integrity) {
        hud.integrity = hp;
        hud.hp.style.transform = 'scaleX(' + hp + ')';
      }
      mode = 'active';
      label = Math.max(0, Math.ceil(time)) + 's';
    } else if (ready) {
      mode = 'ready';
      label = 'UNLEASH';
      p = 1;
    } else if (state.canRecharge ?? (state.rechargeWaves > 0 && !state.expended)) {
      mode = 'recharging';
      p = held / recharge;
      label = 'RECH · ' + Math.max(0, Math.ceil(recharge - held)) + 'W';
    }
    const { wrap, button } = hud;
    if (wrap.classList.contains('off')) wrap.classList.remove('off');
    if (id !== hud.id || mk !== hud.mk || hud.draw !== v2.superwModels?.drawIcon) {
      hud.id = id;
      hud.mk = mk;
      hud.draw = v2.superwModels?.drawIcon;
      const name = definition(id).shortName;
      setText(hud.name, name);
      button.title = name + ' · MK ' + roman[mk];
      icon(hud.cv, id, mk, 34);
    }
    if (mode !== hud.mode) {
      hud.mode = mode;
      button.className = 'rbtn ' + mode;
      button.setAttribute('aria-disabled', String(!ready && mode !== 'active'));
    }
    setText(hud.label, label);
    const ring = clamp(p).toFixed(3);
    if (hud.ring !== ring) {
      hud.ring = ring;
      button.style.setProperty('--p', ring);
    }
  }

  function feedbackBusy() {
    const state = v2.superw?.getBattleState?.();
    const id = state?.equippedId || state?.id || hud?.id;
    const name = id ? definition(id).shortName : 'SUPER WEAPON';
    if (state?.active) {
      v2.superw?.focusActive?.();
      api.hapt?.('light', 'sw_locate', 200);
      api.sfx?.('buy');
      api.feed?.('LOCATING · ' + name, '103,245,255', 'cmd');
      return;
    }
    api.hapt?.('light', 'sw_busy', 250);
    api.sfx?.('deny');
    if (state && (state.canRecharge ?? (state.rechargeWaves > 0 && !state.expended))) {
      const rem = Math.max(1, Math.ceil((state.rechargeWaves || 25) - (state.wavesHeld || 0)));
      api.feed?.(name + ' RECHARGING · ' + rem + 'W LEFT', '129,200,255', 'cmd');
    } else {
      api.feed?.(name + ' EXPENDED THIS RUN', '255,157,138', 'cmd');
    }
  }

  function deploy(fromTap) {
    if (!inBattle() || isOpen() || document.querySelector('#overlay.on,#settings.on,#perkModal.on,#adOv.on')) return;
    updateHud(true);
    if (!hud || hud.wrap.classList.contains('off')) return;
    if (hud.mode !== 'ready') {
      if (fromTap) feedbackBusy();
      return;
    }
    if (ok(v2.superw?.deploy?.())) updateHud(true);
    else if (fromTap) feedbackBusy();
  }

  function typing(target) {
    return target?.isContentEditable || target?.closest?.('input,textarea,select,[role="textbox"]');
  }

  function onKey(event) {
    if (event.defaultPrevented || event.repeat || event.isComposing) return;
    if (isOpen()) {
      if (event.key === 'Escape' || event.code === 'Escape') {
        event.preventDefault();
        close();
      }
      return;
    }
    if (event.code !== 'KeyZ' || !inBattle() || api.MOBILE || document.body.classList.contains('mobile') ||
        event.metaKey || event.ctrlKey || event.altKey || typing(event.target) || typing(document.activeElement)) return;
    deploy();
  }

  function refresh() {
    injectStyle();
    renderBase();
    renderResearch();
    renderHangar();
    mountHud();
    updateHud(true);
  }

  v2.superwUI = { open, close, isOpen, refresh, triggerTestFire };
  v2.on('boot', () => {
    refresh();
    window.addEventListener('keydown', onKey);
  }, 60);
  v2.on('renderBase', renderBase, 60);
  v2.on('renderResearch', renderResearch, 60);
  v2.on('openSuperwHangar', open);
  v2.on('superwChanged', () => { if (!transacting) refresh(); });
  v2.on('startRun', () => { close(); mountHud(); updateHud(true); }, 60);
  v2.on('endRun', hideHud, 60);
  v2.on('drawHud', () => updateHud(false), 60);
  v2.on('pause', () => updateHud(true), 60);
  v2.on('resize', () => { sizeStage(); updateHud(true); }, 60);
})(window.FORT_V2);
