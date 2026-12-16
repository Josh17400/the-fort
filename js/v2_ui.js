/* The Fort · command interface. The game owns the views, progression and input.
 * Keep additions such as Command Dispatch independent of the game renderers. */
(function (v2) {
  'use strict';

  if (!v2 || v2.ui) return;
  const api = v2.api;
  const byId = id => document.getElementById(id);
  const DISPATCH_REMOTE = 'https://josh17400.github.io/the-fort/messages.json';
  const DISPATCH_LOCAL = './messages.json';
  const DISPATCH_SEEN_KEY = 'fort_dispatch_seen_v1';
  const DISPATCH_CACHE_KEY = 'fort_dispatch_cache_v1';
  const DISPATCH_REFRESH_MS = 15 * 60 * 1000;

  const css = `
/* Materials and type */
:root {
  --c-text:#f1f3e7; --c-text-2:#c7cec1; --c-dim:#a2ad9e; --c-mute:#7c887c;
  --c-line:rgba(198,219,192,.15); --c-line-2:rgba(193,216,194,.27);
  --c-line-3:rgba(215,234,207,.5); --c-green:#94e4a4; --c-blue-hi:#afdeff;
  --c-gold-hi:#ffd575; --c-gem-hi:#e1ceff;
  --c-bg:#0b100f; --c-bg-2:#101613; --c-s2:#161d19; --c-s3:#202924;
  --c-s4:#161e1b; --c-inset:rgba(4,9,8,.46); --c-on-green:#061d10;
  --rad-lg:12px; --rad-md:9px; --rad-sm:7px;
  --hi-top:inset 0 1px 0 rgba(255,255,255,.07);
  --v2-edge:var(--hi-top),inset 0 -1px 0 rgba(0,0,0,.26);
  --v2-lift:var(--v2-edge),0 2px 3px #0003,0 10px 22px #0002;
  --v2-steel:linear-gradient(160deg,#252e27,#19201d 48%,#141b18);
  --v2-rim:linear-gradient(180deg,#ffffff0d,transparent 52%,#0002);
  --v2-brass:inset 0 1px 0 #fff3c7,inset 0 -2px 0 #87581899,inset 0 0 0 1px #ffdf8280;
  --v2-grid:linear-gradient(#cbecd707 1px,transparent 1px) 50% 0 / 36px 36px,
    linear-gradient(90deg,#cbecd707 1px,transparent 1px) 50% 0 / 36px 36px;
  --g-card:linear-gradient(155deg,#202923,#171f1c 85%);
  --g-gold:linear-gradient(112deg,#ffdc84,#ffcb56 36%,#ffe293 51%,#f8bc45 72%,#dd982b);
  --g-green:linear-gradient(160deg,#aef3ab,#66ce8d 75%,#50bc7f);
  --glow-gold:0 4px 18px #ffb93333; --glow-green:0 4px 16px #55d88916;
  --glow-blue:0 4px 18px #78cdff16;
}
body, button, .tile b, .chip b, .buy, .rpb b, .gn, .rs-v, .vmeta b,
#bank, #rpBank, #gemBank, #pauseStats .tile b, #hud :is(b,em,kbd,span),
#pauseCtx, .dreset, .cm-v, [data-left], [data-skipc], .rtr .rc, .gshop b, .gshop .gp {
  font-variant-numeric:tabular-nums;
}
.rbt.rad small, .rs-h .eyebrow, .cm-slot i, .cm-k, .cm-lv small, #hud .rbtn.pwb b {font-size:11px}
body :is(button, summary, input, [tabindex]):focus-visible {
  outline:2px solid #ffe49b !important; outline-offset:2px;
}
body :is(.rtr, .seg, .cats, .rsc) button:focus-visible {outline-offset:-3px}
#picks, #nextUnl {display:none !important}
#home {
  background:radial-gradient(ellipse 82% 420px at 32% -8%,#eeb44b24,transparent 77%),
    radial-gradient(ellipse 62% 90% at 103% 32%,#55796420,transparent),
    var(--v2-grid),repeating-radial-gradient(ellipse 560px 405px at 93% 13%,transparent 0 45px,#b8dbbb08 46px,transparent 47px),
    linear-gradient(135deg,#121810,#0a100f 64%,#0d1513);
  scroll-padding-top:calc(var(--hdr-h) + var(--safe-t) + 10px);
  scroll-padding-bottom:calc(var(--nav-h) + var(--safe-b) + var(--dock-lift,0px) + 10px);
}
#home, .sh-body, .rsl {scrollbar-color:#546156 #101512; scrollbar-width:thin}
#home .panel, .modal>.panel {backdrop-filter:none; -webkit-backdrop-filter:none}
#home .panel:not(.aar), body.mobile #home .panel:not(.aar) {
  background:radial-gradient(ellipse 500px 175px at 0 0,rgba(var(--tint,172,196,154),.09),transparent),
    var(--v2-steel);
  box-shadow:var(--v2-lift);
}
.ticks:before, .ticks:after {width:20px; height:20px; border-color:#f6c667c9}
.ticks:before {border-radius:12px 0 0}
.ticks:after {border-radius:0 0 12px}
.eyebrow {font-weight:700;letter-spacing:.165em}
.eyebrow:before {height:3px;transform:skewX(-27deg);border-radius:0}
.vt, .deploy h2, .sh-head h2 {text-shadow:0 2px 2px #0005}
:is(.btn:not(.ghost),.icon-btn,.ico,.buy,.rbt,.chip-btn,.tag,.rsgo) {box-shadow:var(--v2-edge)}
:is(.btn.pri,.btn.pos,.btn.rd,.btn.gm,.rsgo.go,.rsgo.rf,.rbt.go) {box-shadow:inset 0 1px #fff7,inset 0 -2px #0003,0 3px 12px #0003}
.btn.sm, .gfoot button, .dqc, .adx, .cm-a .btn, #bakIn, #hdrDeploy, .c-cash .lnk {min-height:44px}
.btn.sm:after {inset:0}
.seg:not(#gfxSeg) {height:52px;box-shadow:inset 0 1px 4px #0005}
.seg:not(#gfxSeg) button:after {inset:0}
.seg:not(#gfxSeg) button[aria-pressed=true] {
  background:linear-gradient(180deg,#ffce602b,#eab14812);
  box-shadow:inset 0 0 0 1px #eabc5b88,inset 0 -2px #ffcb62;
}

/* Command strip and mobile dock */
#home .hdr, #home.scrolled .hdr, #dock {
  background:linear-gradient(180deg,#222a23,#141b18 72%,#121814);
  border-color:#c5dcc333;box-shadow:var(--hi-top),0 4px 18px #0004;
}
#home .hdr:after {
  content:"";position:absolute;bottom:-1px;left:0;right:0;height:1px;pointer-events:none;
  background:linear-gradient(90deg,transparent,#f9c86066 24%,#f9c86006 68%);
}
.logo .mark {
  background:linear-gradient(145deg,#fff1b0,#e8ad3d 50%,#ffd875 51%,#bd771d);
  box-shadow:var(--v2-brass),0 0 0 3px #0a0f0d,0 3px 12px #f8b44038;
}
.logo h1 {letter-spacing:.22em}
.nv[aria-current=page], .dk[aria-current=page] {
  background:linear-gradient(180deg,#f4bd471d,#ffcf6410);
  color:#ffda81;
}
.nv[aria-current=page] {box-shadow:inset 0 0 0 1px #f6c25e4d}
.nv[aria-current=page]:before {
  content:"";position:absolute;bottom:0;height:3px;left:24%;right:24%;
  border-radius:2px 2px 0 0;background:#ffcf68;box-shadow:0 -2px 9px #ffcf6840;
}
#dock {box-shadow:var(--hi-top),0 -4px 18px #0005}
.dk[aria-current=page]:before {background:#ffcf68;box-shadow:0 0 10px #ffcf6870}
.dk:active .ni {transform:translateY(1px)}
#home[data-view=base]~.dock #dockDeploy {animation:none}
#dockDeploy {box-shadow:var(--v2-brass),0 0 0 4px #0e1411,0 0 0 5px #d7ad5555,0 4px 18px #ffaf3040}
#dockDeploy:before {content:"";position:absolute;inset:4px;border:1px solid #94651d70;border-radius:inherit}
@media (prefers-reduced-motion:no-preference) {
  body:not(.rm) #home[data-view=base]~.dock #dockDeploy:after {
    content:"";position:absolute;inset:-4px;pointer-events:none;border:1px solid #ffdb72;
    border-radius:inherit;animation:v2Pulse 3.4s ease-out infinite;
  }
}
@keyframes v2Pulse {0%,12%{opacity:0}22%{opacity:.6}68%,100%{opacity:0;transform:scale(1.24)}}
#moneyChip {--rim:252,202,92}
#rpChip {--rim:115,198,255}
#gemChip {--rim:198,156,255}
.hdr .chip {
  min-width:44px;justify-content:center;border-radius:10px;border-color:rgba(var(--rim),.29);
  background:linear-gradient(110deg,rgba(var(--rim),.08),transparent 84%),#0d1412;
  box-shadow:var(--v2-edge);transition:transform .12s,border-color .14s,background-color .14s;
}
.hdr .chip:after {content:"";position:absolute;inset:-2px 0}
.hdr .chip [data-ic] {
  display:grid;place-items:center;flex:none;border-radius:6px;
  background:rgba(var(--rim),.13);box-shadow:0 0 0 3px rgba(var(--rim),.13);
}
.hdr .chip b {color:rgb(var(--rim))}
.hdr .chip:active {transform:translateY(1px) scale(.97);background-color:rgba(var(--rim),.1)}
#settingsBtn, #dispatchBtn {background:var(--v2-rim),#1a231e;border-color:var(--c-line-2)}
#dispatchBtn.has-unread {color:var(--c-gold-hi);border-color:#efbd60a6}
.v2-disp-dot {
  position:absolute;top:5px;right:5px;width:8px;height:8px;border-radius:50%;
  background:#ffdc78;box-shadow:0 0 0 2px #1a231e,0 0 9px #ffcf55;
}
.v2-disp-dot[hidden], #v2DispNewPill[hidden] {display:none}
@media (prefers-reduced-motion:no-preference) {
  body:not(.rm) #home.on .v2-disp-dot:not([hidden]) {animation:v2DispPulse 2.5s ease-in-out infinite}
  body:not(.rm) #v2DispRefresh[aria-busy=true] svg {animation:v2DispSpin .95s linear infinite}
}
@keyframes v2DispPulse {50%{opacity:.72;transform:scale(.85)}}
@keyframes v2DispSpin {to{transform:rotate(1turn)}}
@media (hover:hover) {
  .hdr .chip:hover {border-color:rgba(var(--rim),.74);background-color:rgba(var(--rim),.08)}
  #dispatchBtn:hover, .v2-disp-head .icon-btn:hover {color:#ffe29c;border-color:#f7cb75b3}
  .nv:hover,.dk:hover {color:#ffde94}
}
@media (min-width:900px) and (min-height:501px) and (max-width:1179px) {
  .hdr-in:has(#dispatchBtn) {gap:10px}
  .hdr-in:has(#dispatchBtn) .chip {padding-inline:9px;gap:6px}
  .hdr-in:has(#dispatchBtn) .nv {padding-inline:8px;gap:5px}
  .hdr-in:has(#dispatchBtn) #hdrDeploy {padding-inline:10px}
}
@media (max-width:899px),(max-height:500px) and (orientation:landscape) {
  .hdr .chip:after {inset:-4px 0}
  .hdr-in {grid-template-columns:auto repeat(3,minmax(44px,max-content)) minmax(0,1fr) 44px}
  .hdr-in:has(#dispatchBtn) {grid-template-columns:auto repeat(3,minmax(44px,max-content)) minmax(0,1fr) 44px 44px}
  #dispatchBtn {grid-column:6}
  .hdr-in:has(#dispatchBtn) #settingsBtn {grid-column:7}
  .hdr .chip b {min-width:0;overflow:hidden;text-overflow:ellipsis}
}
@media (max-width:430px) {
  .hdr-in:has(#dispatchBtn) {
    grid-template-columns:30px repeat(3,minmax(40px,max-content)) minmax(0,1fr) 44px 44px;
    gap:5px;padding-inline:calc(10px + var(--safe-l)) calc(10px + var(--safe-r));
  }
  .logo .mark {width:30px;height:30px}
  .logo .mark:after {inset:-7px -3px -7px -11px}
  .hdr .chip {padding:0 7px;gap:5px;min-width:40px}
  .hdr .chip:after {inset:-4px -2px;min-width:44px;min-height:44px}
  .hdr .chip b {font-size:13px}
  .hdr .chip .u {display:none}
  .hdr .chip .ic {width:14px;height:14px}
}
@media (max-height:500px) and (orientation:landscape) {
  :root {--dock-lift:0px}
  #dock {border-top:0;box-shadow:inset -1px 0 #ffffff0c,4px 0 16px #0004}
  #dock .dk {height:clamp(44px,14dvh,56px)}
  #dock .dk[aria-current=page] {background:linear-gradient(90deg,#f4bd4729,transparent)}
}
body.mobile #home :is(.hdr,.cats-bar,.rsc), body.mobile #dock,
body[data-hq="0"] :is(.modal,#hud *,#medalToast,#dock,#home .hdr) {
  backdrop-filter:none !important;-webkit-backdrop-filter:none !important;
}

/* Briefing, deployment and debrief */
#lastRun,#mission,#rdSum,#wbCard {width:100%;min-width:0}
#mission, #lastRun .first {--tint:255,201,92;border-color:#b6b78c59}
@media (max-width:899px),(max-height:500px) and (orientation:landscape) {
  #lastRun {order:0}
  #lastRun:has(.first) {order:2}
  #daily {order:3}
  .dchr .tile>span {letter-spacing:.055em;white-space:normal}
  .dchr .tile b {font-size:15px;white-space:normal}
  .aar .tiles.t4 {grid-template-columns:repeat(2,minmax(0,1fr))}
}
#mission>div:first-child {position:relative;isolation:isolate}
#mission>div:first-child:after {
  content:"";position:absolute;inset:-10px -10px -6px auto;width:47%;pointer-events:none;
  z-index:-1;opacity:.62;border-radius:6px;
  background:linear-gradient(90deg,transparent 64%,#f4d58a40 64% 64.5%,transparent 64.5%),
    linear-gradient(transparent 40%,#f4d58a40 40% 41%,transparent 41%),
    repeating-radial-gradient(circle at 64% 40%,#ffce6400 0 15px,#ffce6447 16px,transparent 17px),var(--v2-grid);
  -webkit-mask-image:linear-gradient(105deg,transparent 4%,#000 80%);mask-image:linear-gradient(105deg,transparent 4%,#000 80%);
}
#mission .eyebrow, .first>.sec-h .eyebrow, #medTile>summary .eyebrow {color:var(--c-gold-hi)}
#mission h2 {letter-spacing:.05em;color:#fff9e2}
#mission .mdesc {max-width:48ch}
#theater {
  background:linear-gradient(105deg,#e7b94a20,transparent 82%),#101612;
  box-shadow:var(--v2-edge);border-color:#ffdc803d;
}
#theater .thn {color:#f9e8bb}
#theater.one>.ic {box-sizing:content-box;padding:6px;border-radius:6px;border:1px solid #ffcd5a3d;background:#ffc35413}
.the {box-shadow:inset 0 0 0 2px #11140ea3,inset 0 1px 0 #ffefafaa,0 2px 5px #0005}
.thb-go, #theater .chev {color:#ead093}
.thc.on {box-shadow:var(--v2-edge),inset 3px 0 #edb441}
#kit {
  background:linear-gradient(100deg,#83c7ff13,transparent 90%),#101817;
  border-color:#b3e3fa33;box-shadow:var(--v2-edge);
}
#kit .eyebrow,.rdsum .eyebrow {color:var(--c-blue-hi)}
#kit .eyebrow:before, .rdsum .eyebrow:before {background:var(--c-blue)}
#kit .por, .rtc .rth, .rtr .mth {
  border-color:#d1e3d533;border-radius:8px;box-shadow:inset 0 1px 8px #0006,0 1px #ffffff0f;
  background:var(--v2-grid),radial-gradient(ellipse at 50% 43%,var(--eb),#0a0f0e 77%);
}
#kit .por:before,.rtc .rth:before {
  --hair:linear-gradient(var(--ea),var(--ea));
  content:"";position:absolute;inset:5px 5px 8px;opacity:.85;pointer-events:none;
  background:var(--hair) left top,var(--hair) left top,var(--hair) right top,var(--hair) right top,
    var(--hair) left bottom,var(--hair) left bottom,var(--hair) right bottom,var(--hair) right bottom;
  background-size:8px 1px,1px 8px;background-repeat:no-repeat;
}
#kit .por:after, .rtc .rth:after {opacity:1;box-shadow:0 0 8px var(--ea)}
#kit .chip-btn {border-radius:7px}
#loadout .tile,#pauseStats .tile,.rcmp .tile,.dchr .tile {
  background:linear-gradient(165deg,#171f1b,#0d1412);
  border-color:#d3e4d226;box-shadow:var(--hi-top),0 1px 0 #0006;
}
#loadout .tile {padding-inline:9px}
#loadout .tile span {letter-spacing:.07em}
#loadout .tile span .ic {color:#ced6bd}
#loadout .tile:first-child .ic {color:#ff9b8c}
#loadout .tile:last-child :is(b,.ic) {color:var(--c-gold-hi)}
#startSel .seg {max-width:none}
#deployBtn, #hdrDeploy, #overlay #resumeBtn {
  background:var(--g-gold);box-shadow:var(--v2-brass),0 4px 0 #0e120ec9,var(--glow-gold);
  letter-spacing:.15em;color:#211905;
}
#deployBtn .ic,#hdrDeploy .ic,#resumeBtn .ic {fill:currentColor}
#deployBtn {background:repeating-linear-gradient(-58deg,#633b090f 0 4px,transparent 4px 9px) right / 56px 100% no-repeat,var(--g-gold)}
.first .sn {background:linear-gradient(135deg,#dbaf4424,#16190f);box-shadow:var(--v2-edge)}
.first ol {gap:0}
.first li {padding-block:10px}
.first li+li {border-top:1px solid #c6d3bc1c}
.first li:last-child {padding-bottom:0}
#wbCard .wb {--tint:147,224,143}
#daily .dops {--tint:196,158,255;border-color:#bb98ff4d}
#daily .dch {--tint:255,130,74}
#cmdCard .cm-card, .cm-load {--tint:246,146,92}
.rdsum {--tint:115,196,255;border-color:#87cbf94a}
#daily :is(.dstk,.dq,.dqx), .wbi {box-shadow:var(--v2-edge);border-radius:9px}
#daily .dq:not(.done), .wbi {background:#0a100f66}
.dq.done {border-color:#be91ff80}
.dchc>span.mod {color:#ffcaaf}
#medTile, #manual {--tint:182,196,165}
#medTile .mcard {box-shadow:var(--v2-edge)}
@container medals (max-width:480px) {
  #home #medTile .mgrid {grid-template-columns:minmax(0,1fr)}
  #medTile .mgrid:not(.close) .mcard:not(.on) .md {grid-column:2/-1;white-space:normal}
  #medTile .mgrid:not(.close) .mcard:not(.on) .rwv {grid-row:1}
  #medTile .mgrid.earned .mcard {flex-direction:row}
}
#medTile .mcard.on {border-color:#ffcf6355}
#medTile .mcard.on .mi {box-shadow:var(--v2-brass),0 0 12px #fec1362b}
.manual>summary {min-height:48px}
.manual>summary .cv {color:var(--c-gold-hi);padding:5px;border-radius:6px;background:#ffffff08}
.manual[open]>summary {margin-bottom:10px;border-bottom:1px solid var(--c-line)}
#manualBody .mgrid2>div {padding:6px 0}
#manualBody .mgrid2>div+div {border-top:1px solid var(--c-line)}

/* Keep the entire report in the warm palette, including the phone panel override. */
#lastRun .panel.aar {
  --c-text:#fff3d4;--c-text-2:#ecd6a7;--c-dim:#d7bd86;--c-line:#ffd77840;
  border:1px solid #efbb45 !important;
  background:radial-gradient(ellipse 80% 285px at 15% -2%,#ffd45c47,transparent),
    linear-gradient(155deg,#664913,#442f0d 41%,#352408 82%,#51370c) !important;
  box-shadow:inset 0 1px #ffe9977a,0 0 0 1px #e4a92b40,0 7px 30px #ebae352b !important;
}
#lastRun .aar .eyebrow {color:#ffdb78 !important}
#lastRun .aar .tile,.aar .rs-h {
  background:linear-gradient(120deg,#ffc6421c,transparent),#301e06a1;
  border-color:#fbc04f57;box-shadow:inset 0 1px #ffe38521;
}
#lastRun .aar :is(.tile b,.rs-h b,.rs-v,.rs-k b) {color:#ffe290}
.aar .rs-bars {gap:12px 16px}
.aar .rs-b {background:#2d1904;box-shadow:0 1px #ffebaa24}
.aar .rs-b s {background:linear-gradient(90deg,#c68619,#ffd057 80%,#ffe989);box-shadow:inset 0 1px #fff5}
.aar .rs-h .eyebrow {letter-spacing:.1em}
.aar .rund {border-color:#ffd36e47;padding-top:2px}
.aar .rund summary {color:#ffdf91;letter-spacing:.08em}
.aar .rund .rdx {gap:14px;padding-top:6px}
.aar .rprow {background:#3a260ab3;border-color:#ffdf8d61;color:#ffeace}
.aar .rprow:not(.vrow) :is(b,.ic) {color:#ffda70}
@media (max-width:419px) {
  .aar .tiles.t4 .tile {padding-inline:10px}
  #mission>div:first-child:after {opacity:.4}
  .first li {grid-template-columns:36px minmax(0,1fr);gap:12px;padding-block:7px}
  .first .sn {width:36px;height:36px}
  .first li span {font-size:12px}
}
@media (min-width:760px) and (max-height:500px) and (orientation:landscape) {
  #home .bgrid {display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,1fr);align-items:start}
  #home .bcol {display:flex;gap:12px}
  #mission {gap:10px}
  #mission .thn {font-size:13px}
  #mission h2 {font-size:20px}
  #kit {gap:9px}
  #kit .chip-btn {font-size:11px;letter-spacing:0}
  #loadout .tile {padding-inline:6px}
}

/* Armory. All availability, ranking and counts come from the view. */
.cats-bar,.rsc {background:linear-gradient(#121916 0 83%,#12191600)}
.cat,.rch,#affBtn {border-radius:9px;box-shadow:var(--hi-top);background-color:#19211d}
#affBtn {height:44px}
.cat .n {
  display:inline-grid;place-items:center;border-radius:5px;min-width:19px;height:19px;
  padding:0 4px;font:800 11px/1 var(--f-display);color:#acfac1;
  background:#80d7951a;box-shadow:inset 0 0 0 1px #9af5aa33;
}
#tabs .cat[aria-pressed=true] {
  color:#ffdc84;border-color:#dfb051;
  background:linear-gradient(155deg,#473717,#2d2717);
  box-shadow:inset 0 -2px #ffc45e,var(--hi-top);
}
#tabs .cat[aria-pressed=true] .n {background:#b0efb6;color:#112a19}
#store .card .d {min-height:44px}
#store .card:not(.can,.rec) {background:linear-gradient(160deg,#1b221f,#151b19);border-color:#cbe1d020}
#store .card:not(.can) .nm {color:#dae2d9}
#store .card:not(.can) .buy.no:not(.deny) {background:#10151273;border-color:#b5cbba33;color:#a7b2a6}
#store .card:not(.can) .v i {color:#b6d2be}
#store .card.can {border-color:#73dca07a;box-shadow:var(--v2-lift),inset 0 2px #6ee4a15c}
#store .card.can .ico {color:#9eecb4;background:#72db9521;border-color:#70e3a547}
#store .card.rec {
  background:linear-gradient(153deg,#efbd501b,transparent 42%),var(--g-card);
  border-color:#ffcd646b;box-shadow:var(--v2-lift),0 0 20px #f3bc4210;
}
#store .rec.can {border-color:#ffce6f99;box-shadow:var(--v2-edge),0 0 22px #ffb8401f}
.rib,.gcard .ghot {background:var(--g-gold);box-shadow:var(--v2-brass),0 3px 8px #0004}
#store .card .v {border:1px solid #bfd4c118;box-shadow:inset 0 1px 3px #0005;gap:3px 6px}
#store .card .v .ar {color:#ccd8c8}
#store .card .v i {font-weight:700;color:#a1efba}
#store .pips span,.cm-lv i {border-radius:2px;box-shadow:inset 0 1px #ffffff1c,0 1px #0005}
#store .pips span.f,#store .lvbar i {background:linear-gradient(#ffe99b,#dfaa3e);box-shadow:0 0 6px #ffcc5324}
#store .can .buy.pos {box-shadow:inset 0 1px #deffe1,inset 0 -2px #28754c88,0 3px 14px #62e5942b}
#store .can .buy.pos-o {border-color:#87df9b8f;background:linear-gradient(#6ce89324,#6ce8930e);color:#a5f5b7}
@media (hover:hover) {
  #store .card:hover {border-color:#d6dfc772}
  #store .can .buy:hover {filter:brightness(1.12)}
  #theater:hover,.cm-card:hover {border-color:#ffcb69}
}
@media (max-width:899px),(max-height:500px) and (orientation:landscape) {
  #store .card .d {line-height:22px;-webkit-line-clamp:2}
  #store .card>.buy {max-width:142px;letter-spacing:.025em}
  #store .card .rdl2 {justify-self:start}
}

/* Research bay. Suppress the renderer's fallback detail if the open-line rail is empty. */
#rd .rsl:has(.rsl-empty) + .rsd, #rd .rsw.nar:not(:has(>.rsc)) > :is(.rsdh,.rtls,.rsgo) {display:none}
#rd .stp:disabled {opacity:.62}
#rd .rsb:has(.rsl-empty) {grid-template-columns:minmax(0,1fr)}
#rd .rsh, #rd .apex-subtoggle, #apexView .apex-hdr {
  background:radial-gradient(ellipse at top left,#4692bc33,transparent 68%),var(--v2-grid),linear-gradient(135deg,#192931,#121d1c);
  border-color:#79c8f562;box-shadow:var(--v2-lift);
}
.rsh .rpb .ico {box-shadow:var(--hi-top),inset 0 0 12px #7fc9ff12;border-color:#8bd7ff50}
.rsh .rpb b {color:#e8f7ff}
.lstrip {border-top-color:#87cdff42}
.labs.on {box-shadow:var(--v2-edge);background:linear-gradient(115deg,#1f4153,#132329);border-color:#74cbf46e}
.lpb {height:5px;background:#07151c;box-shadow:0 1px #ffffff17}
.lpb>i {position:relative;overflow:hidden}
@media (prefers-reduced-motion:no-preference) {
  body:not(.rm) .lpb>i:after {
    content:"";position:absolute;inset:0;pointer-events:none;transform:translateX(-105%);
    background:linear-gradient(105deg,transparent 18%,#edfeffb8 48%,transparent 72%);
    animation:v2Lab 3.6s ease-in-out infinite;
  }
}
@keyframes v2Lab {52%,100%{transform:translateX(105%)}}
.rsl,.rsdh,.rcmp {background:var(--g-card);box-shadow:var(--v2-lift)}
.rsl {background:linear-gradient(155deg,#172321,#111816)}
.rsr.on {background:linear-gradient(105deg,#3d88b644,#75caff2e 280%);box-shadow:inset 2px 0 var(--c-blue)}
.rch.on,.badge.b-act {background:var(--g-blue);color:#06141e;box-shadow:inset 0 1px #ffffff69}
.rsl h4,.rcmp .eyebrow {color:#a9c9d9}
.stepper {gap:6px}
.stp {width:34px;height:32px}
.stp:after {inset:-6px -5px}
.trk-prev,.trk-next {width:44px;height:44px}
.rtc {flex:1 0 238px;min-width:0}
.rtc,.rtr {background:linear-gradient(180deg,#101915c9,#171f1d 115px),var(--eb);box-shadow:var(--v2-edge)}
@media (min-width:900px) {
  .rsd .rsdh {display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center}
  .rsdh .callout {grid-column:1/-1}
}
.rtc:not(:first-child):before {height:2px;background:linear-gradient(90deg,#84ccff,var(--ea));box-shadow:0 0 6px #6ec3ff40}
.rtr.sel {box-shadow:inset 3px 0 var(--ea),var(--v2-lift)}
.rtr .rtl2 {flex-wrap:wrap;gap:4px}
.rtc .badge,.rtr .badge {letter-spacing:.055em}
.badge.b-own,.badge.b-lab {color:#bfebff;border-color:#81d6ff66;background:#132f40}
.badge.b-ok {color:#b6fbc3;border-color:#85e98f7d;background:#14381e}
.rtc.ok,.rtr.ok {border-color:#91e7aa94}
.rtc.lab,.rtr.lab {border-color:#81d7ffb3;box-shadow:var(--v2-edge),var(--glow-blue)}
.rcmp .tile b em {color:#a1ecb0;font-weight:700}
.rcmp .tile b .ar {color:#bad6df}
.rsgo {bottom:calc(var(--nav-h) + var(--safe-b) + var(--dock-lift,0px) + 10px)}
@media (max-width:419px) {
  .rtr>button {gap:8px;padding-right:8px}
  .rtr .badge {padding-inline:5px}
  .rtr .rtl2 {letter-spacing:.05em}
}

/* The expansion owns the tab state, branch visibility and interactions. */
#rd .apex-subtoggle {
  display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px;padding:4px;
  border:1px solid #89d3eb42;border-radius:12px;max-width:100%;
}
#rd .apex-subtoggle [data-apex-tab] {
  --signal:#9bd3ff;min-height:44px;min-width:0;justify-content:center;
  font:700 13px/1.15 var(--f-display);letter-spacing:.085em;border-radius:8px;
  background:#111c1c;color:#bdcec8;border:1px solid transparent;box-shadow:var(--hi-top);
}
#rd .apex-subtoggle [data-apex-tab="apex"] {--signal:#86f2ed}
#rd .apex-subtoggle [data-apex-tab]:is(.active,.on,[aria-pressed=true],[aria-selected=true]) {
  background:linear-gradient(135deg,#284658,#14363d);color:var(--signal);
  border-color:#85e9f486;box-shadow:inset 0 -2px var(--signal),var(--hi-top);
}
#rd .apex-subtoggle [data-apex-tab="apex"]:is(.active,.on,[aria-pressed=true],[aria-selected=true]) {
  background:linear-gradient(130deg,#1a4044 65%,#584628);
}
#rd .apex-view {--c-blue:#7debea;--c-blue-hi:#afffff;--c-gold-hi:#ffdb88;min-width:0}
#apexView .apex-hdr {
  background:linear-gradient(115deg,#0a4145c4,#142326aa 56%,#efbe5014),var(--v2-grid),#111d20;
  border-color:#65eade6b;
}
#apexView .apex-hdr-ico {box-shadow:var(--v2-edge);color:#ffda7b;border-radius:10px}
#apexView .apex-bhead {padding-block:4px;flex-wrap:wrap;gap:4px 12px}
#apexView .apex-bhead h2 {color:#e2f3f2;letter-spacing:.125em}
#apexView .apex-card {box-shadow:var(--v2-lift);min-width:0}
#apexView .apex-card.can {background:linear-gradient(130deg,#1c3332,#141d20 65%);box-shadow:var(--v2-lift),inset 0 2px #8df8d862}
#apexView .apex-card.maxed {box-shadow:var(--v2-lift),inset 0 2px #f5c76d80}
#apexView .apex-thumb-wrap {border-radius:8px;box-shadow:inset 0 1px 8px #0007,0 1px #ffffff17}
#apexView .apex-thumb {width:100%;height:100%;cursor:inherit}
#apexView .apex-pips i {height:5px;box-shadow:inset 0 1px #ffffff20}
#apexView .apex-tiers {margin-top:auto;box-shadow:inset 0 1px 5px #0005}
#apexView .apex-gate-txt {flex-wrap:wrap}
#apexView .apex-btn {min-height:46px;border-radius:9px}
#apexView :is(.apex-hdr-rp b,.apex-chip,.apex-btn,.apex-btn small,.apex-lv,.apex-gate-txt) {font-variant-numeric:tabular-nums}
#apexView .apex-btn.go {
  background:linear-gradient(145deg,#a6fff5,#6ce1ed 60%,#44b5e1);
  box-shadow:inset 0 1px #eeffff,inset 0 -2px #1762737d,0 3px 15px #53d9ed21;
}
@media (hover:hover) {
  #apexView .apex-btn.go:hover {filter:brightness(1.1)}
  #rd .apex-subtoggle button:enabled:hover {border-color:var(--signal)}
}
@media (max-width:899px) and (min-height:501px) {
  #rd .apex-subtoggle {position:sticky;top:calc(var(--hdr-h) + var(--safe-t));z-index:4}
  #apexSubToggle~.rsw .rsc {top:calc(var(--hdr-h) + var(--safe-t) + 54px);z-index:3}
}
@media (max-width:519px) {
  #rd .apex-subtoggle [data-apex-tab] {font-size:12px;letter-spacing:.04em;padding-inline:4px}
  #apexView .apex-card {padding:12px}
  #apexView .apex-bhead {display:grid}
  #apexView .apex-hdr {padding:12px 14px;gap:10px}
  #apexView .apex-hdr p {min-width:0;flex-basis:100%;font-size:12px}
  #apexView .apex-chip {letter-spacing:.035em}
}

/* Quartermaster and currency ledger */
.gshop .gmh {
  background:linear-gradient(120deg,#382950e8,#1f1e2caa 74%),var(--v2-grid),#171721;
  border-color:#c49dff66;box-shadow:var(--v2-lift);flex-wrap:wrap;
}
.gshop .gled {gap:14px}
.gshop .gled small {letter-spacing:.08em}
.gshop .gstart {
  background:linear-gradient(135deg,#5b4625 0%,#302739 51%,#211931);
  border:1px solid #ffd58199;box-shadow:inset 0 1px #ffe0aa55,0 4px 20px #a16ce81a;
}
.gshop .gstart .gsf {gap:8px;flex-wrap:wrap}
.gsa .ggrid .gcard {
  background:radial-gradient(ellipse at top,#ad7df31f,transparent 68%),#1b1c24;
  border-color:#c6acf247;box-shadow:var(--v2-lift);
}
.gsa .gcard.hot {background-color:#242030;border-color:#f3c262bf;padding-top:23px}
.gsa .gcard .gn {color:#f6edff}
.gsa .gcard .gp {background:linear-gradient(150deg,#dfc7ff,#aa80ff);box-shadow:inset 0 1px #fff7,inset 0 -2px #7450a8}
.gcard .gp {min-height:44px}
.gshop .gml li {border-radius:9px;box-shadow:var(--v2-edge)}
.gshop .gsb>.eyebrow,.gshop .gsa>.eyebrow,.gshop .gsc>.eyebrow {color:var(--c-gem-hi)}
.gshop :is(.gsb,.gsa,.gsc)>.eyebrow:before {background:var(--c-gem)}
.gshop .gsx {
  background:linear-gradient(140deg,#4b3713,#2e230d 68%,#39280b);
  border-color:#f3be51a6;box-shadow:inset 0 1px #ffdb7a50,0 6px 18px #0003;
}
.gsx .gcash,.gshop .gcx,.c-cash {
  background:linear-gradient(150deg,#ffcf692e,#ffc24b0a 80%),#241c0b;
  border-color:#f5c65880;box-shadow:inset 0 1px #fff2b52e;
}
.gsx .gcash .gn,.gsx .gcash .gl,.gsx .gcash .gw,.gshop .gcx b {color:#ffe099}
.gsx .gcash .gp:not(.short) {background:var(--g-gold);box-shadow:var(--v2-brass);color:#281b06}
.gsx .gcash .gp.short {background:#312206;color:#ffda7a;border-color:#ffd67a}
.gsx .gcash .gb {color:#ffe69c}
.gsx .gcash.arm {border-color:#ffda72;box-shadow:0 0 0 1px #edb95066,var(--hi-top)}
@media (max-width:430px),(max-height:500px) and (orientation:landscape) {
  .gshop .ggrid {grid-template-columns:repeat(2,minmax(0,1fr))}
  .gshop .gcard {padding-inline:7px}
  .gshop .gsx {padding:10px}
  .gshop .gcash .gn {font-size:19px}
  .gshop .gfoot {flex-wrap:wrap}
  .gshop .gmh .gled {flex:1 1 auto;justify-content:flex-end}
}

/* Command tree */
#cmdCard .cm-card .eyebrow,.cm-load .eyebrow,#cmdv .cm-tag {color:var(--c-valor)}
#cmdCard .cm-card .eyebrow:before,.cm-load .eyebrow:before {background:var(--c-valor)}
.cm-load,.cm-slot.on {border-color:#ffa17969}
.cm-slot {border-radius:8px;background:#0d1411b8}
.cm-slot.on {
  background:linear-gradient(160deg,#ff994727,#ffb57606),#1f1a18;
  box-shadow:var(--hi-top),inset 0 -2px #f7a567bb;
}
.cm-slot.on i {color:#ffc398;line-height:1}
.cm-chain:before {width:2px;background:linear-gradient(#fac18b,#d78b58 68%,#704325);box-shadow:0 0 8px #e279423d}
.cm-node {background:var(--g-card);box-shadow:var(--v2-edge)}
.cm-node.k-pow:not(.lk) {background:linear-gradient(120deg,#f6a2630e,transparent 40%),var(--g-card)}
.cm-node.k-pow .cm-ic {border-radius:9px;box-shadow:var(--hi-top),inset 0 0 0 3px #0e141275}
.cm-node.k-pow.own .cm-ic {border-color:#ffc59b;box-shadow:inset 0 0 0 3px #0e141299,0 0 14px #f1945433}
.cm-node.eq {box-shadow:inset 0 0 0 1px var(--c-valor),inset 4px 0 var(--c-valor),0 4px 15px #0002}
.cm-node.lk,.cm-slot.lk {opacity:.78}
.cm-lv i {height:6px;width:20px}
.cm-lv i.f {background:linear-gradient(#ffdbad,rgb(var(--bc,242,163,102)))}
.cm-tabs .cat {height:44px}
.cm-tabs .cat:after {inset:0}
.cm-tabs .cat .n {margin:0}
.v2-respec-bar {
  display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;
  margin-top:12px;padding-top:12px;border-top:1px solid var(--c-line);
}
.v2-respec-meta {
  display:flex;flex-direction:column;gap:2px;min-width:0;flex:1 1 180px;
  font:400 12px/1.35 var(--f-body);color:var(--c-text-2);
}
.v2-respec-meta b {font:700 12px/1.2 var(--f-display);letter-spacing:.1em;color:var(--c-valor)}
#v2RespecBtn {
  position:relative;overflow:hidden;min-height:44px;padding:0 14px;gap:7px;flex:none;
  font:800 12px/1 var(--f-display);letter-spacing:.085em;
  border-color:#ffa17966;background:linear-gradient(155deg,#2b201c,#191815);color:#ffd2b8;
  box-shadow:var(--v2-edge);
}
#v2RespecBtn svg {flex:none;width:15px;height:15px;color:var(--c-valor)}
#v2RespecBtn[data-arm] {
  border-color:#ffcf63;background:var(--g-gold);color:#211905;
  box-shadow:var(--v2-brass),var(--glow-gold);
}
#v2RespecBtn[data-arm] svg {color:#211905}
#v2RespecBtn i {
  position:absolute;left:0;bottom:0;height:3px;width:100%;
  background:#21190566;transform-origin:left;transform:scaleX(0);pointer-events:none;
}
#v2RespecBtn[data-arm] i {animation:drain 4s linear forwards}
#v2RespecBtn:disabled {opacity:.62;border-color:var(--c-line-2);background:#121815;color:var(--c-dim);cursor:not-allowed}
#v2RespecBtn:disabled svg {color:var(--c-dim)}
.v2-respec-ok {
  margin-top:10px;display:flex;align-items:center;gap:8px;padding:9px 12px;border-radius:9px;
  border:1px solid #81daaa66;background:linear-gradient(90deg,#163628,#101d19);
  font:600 12px/1.35 var(--f-body);color:#b7f6cc;box-shadow:var(--hi-top);
}
.v2-respec-ok b {font:800 13px var(--f-display);color:#ffdb78;letter-spacing:.04em}
@media (hover:hover) {
  #v2RespecBtn:not(:disabled,[data-arm]):hover {
    border-color:var(--c-valor);background:linear-gradient(155deg,#3a271f,#211b17);color:#fff0e6;
  }
}
@media (max-width:519px) {
  .v2-respec-bar {flex-direction:column;align-items:stretch;gap:8px}
  #v2RespecBtn {width:100%}
  #cmdv .vhead {display:grid;grid-template-columns:1fr;position:relative}
  #cmdv .cm-bank {position:absolute;top:4px;right:0}
  #cmdv .cm-tabs {gap:5px}
  #cmdv .cm-tabs .cat {font-size:11px;gap:4px;padding:0 2px;letter-spacing:.025em}
  #cmdv .cm-tabs .cat .ic {display:none}
  #cmdv .cm-tabs .cat .n {min-width:16px;padding-inline:2px}
  .cm-load {padding:12px}
  .cm-slot.on span {font-size:11px;overflow-wrap:anywhere}
  .cm-node {padding:12px 10px}
}

/* Sheets, pause, commendations. Keep the game's grab/scroll regions and timers. */
.modal {background-color:#060b09b8}
.modal.sheet-b>.panel,#overlay>.panel,#perkModal>.panel {
  border-color:#b7c8af59;background:linear-gradient(153deg,#212b24,#161e1b 44%,#121916);
  box-shadow:var(--hi-top),0 0 0 3px #0003,0 22px 60px #0009;
}
.modal .sh-head,#overlay .sh-head {
  position:relative;background:linear-gradient(100deg,#ffcf6210,#ffffff03);
  border-bottom:1px solid #d1e4cf26;
}
.modal .sh-head:after {
  content:"";position:absolute;bottom:-1px;left:20px;width:44px;height:2px;
  background:var(--accent,#f7c252);box-shadow:0 0 8px #f6c74b33;
}
#gemSheet {--accent:#c89fff}
.modal .sh-foot {background:#0a100d6e;box-shadow:var(--hi-top)}
.modal .sh-body {scroll-padding-block:12px}
#settings .set-sec {color:var(--c-gold-hi);margin-bottom:6px}
#settings .st {font-weight:600}
#settings .st small {color:#abb6ae}
#settings .sw {background-color:#39473e;box-shadow:inset 0 0 0 1px #c9e4cc36,inset 0 2px 6px #0005}
#settings .sw:after {content:"";position:absolute;inset:-8px 0}
#settings .sw:checked {background-color:#68d393}
#settings .sw:checked:before {background:#0b2518;box-shadow:inset 0 1px #fff4}
:is(#thWin,#stWin,#swWin)>.panel {border-radius:14px;box-shadow:var(--v2-edge),0 14px 40px #0008}
#thWin>.panel {border-color:#ffce69a3}
#stWin>.panel:before,#stWin>.panel:after {border-color:#d4afff}
#swWin>.panel:before,#swWin>.panel:after {border-color:#ff8d78}
.sti.now,.sti.big {box-shadow:var(--hi-top),inset 0 -2px #d6adff77}
#pauseStats .tile {box-shadow:var(--v2-edge)}
#pauseStats .tile.cash b,#pauseCtx {color:var(--c-gold-hi)}
#pauseStats .tile.rp b {color:var(--c-blue-hi)}
#overlay #abandonBtn {border-color:#f7867366;background:#f3725b0a}
#overlay #abandonBtn[data-arm] {background:linear-gradient(#762923,#511f19);border-color:#ff917c;color:#ffe3da;box-shadow:var(--v2-edge)}
#abandonBtn[data-arm] i {height:3px;background:#ffa08a}
.modal h2,.ptag,.pcard .pnm,.pcard .prk,.pcard .pk {font-family:var(--f-display)}
#perkModal>.panel {border-color:#f9ca7175}
#perkCards .pcard {
  background:radial-gradient(ellipse at top,#ffcf6815,transparent 76%),var(--g-card);
  box-shadow:var(--v2-lift);border-color:#e9cf8e52;
}
#perkCards .pcard.risk {background:linear-gradient(145deg,#3d211d,#211917);border-color:#ff8a7494}
#perkCards .pcard:is(:focus-visible,.picked) {border-color:#ffdb75;box-shadow:0 0 0 2px #ffc95573,0 5px 16px #0003}
#perkCards .pico {box-shadow:var(--v2-edge);border-radius:10px}
@media (hover:hover) {
  #perkCards .pcard:hover {border-color:var(--c-gold-hi);box-shadow:var(--hi-top),0 0 20px #ffd05a1f}
  #perkCards .risk:hover {border-color:var(--c-red-hi)}
}
@media (max-width:599px) {
  .modal.sheet-b .sh-head:before,#overlay .sh-head:before {
    content:"";position:absolute;width:44px;height:4px;border-radius:4px;top:6px;left:50%;margin-left:-22px;
    background:#9eac9f8c;box-shadow:0 1px #ffffff12;
  }
  #perkModal>.panel {padding:16px 12px}
  #perkCards .pcard {padding:9px 10px;gap:2px 10px;grid-template-columns:36px minmax(0,1fr)}
  #perkCards .pico {grid-row:1/3;height:36px;width:36px}
  #perkCards .pico .ic {width:22px;height:22px}
  #perkCards .pnm {font-size:15px;letter-spacing:.01em}
  #perkCards .prk {letter-spacing:.12em}
  #perkCards .pd {grid-column:1/-1;font-size:12px;line-height:1.35;margin-top:2px}
  #perkModal .psub {text-wrap:balance}
  #perkModal .prr {padding-inline:10px;letter-spacing:.055em}
}
@media (max-height:500px) and (orientation:landscape) {
  #perkModal {padding-block:calc(9px + var(--bsT)) calc(9px + var(--bsB))}
  #perkModal>.panel {padding:12px 14px}
  #perkModal .phold {margin:0 auto 7px;max-width:100%;overflow:auto;justify-content:flex-start}
  #perkModal .phold .pperks {flex-wrap:nowrap}
  #perkCards {gap:8px}
  #perkCards .pcard {display:grid;grid-template-columns:36px minmax(0,1fr);grid-template-rows:auto auto 1fr;
    padding:10px;gap:3px 8px;text-align:left}
  #perkCards .pico {grid-row:1/3;width:36px;height:36px}
  #perkCards .pd {grid-column:1/-1;align-self:start;margin-top:4px}
  #perkCards .pnm {margin:0;font-size:15px}
  #perkModal .psub {margin-bottom:6px;font-size:12px}
  #overlay>.panel {max-width:640px}
  #overlay .sh-head {min-height:48px}
  #overlay .sh-body {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;padding:12px 16px}
  #overlay .sh-body>* {grid-column:1/-1}
  #overlay .sh-body .prow {grid-column:1/3;gap:8px}
  #overlay .sh-body #abandonBtn {grid-area:3/3}
  #overlay .sh-body :is(.prow .btn,#abandonBtn) {padding:0 6px;font-size:12px;letter-spacing:.035em;white-space:normal}
  #overlay .sh-body #pauseAd {grid-row:4}
}

/* Command Dispatch. Only the feed scrolls, so the controls stay within the safe area. */
#v2DispatchModal {
  --disp-pad:18px;z-index:26;
  padding:calc(14px + var(--safe-t)) calc(14px + var(--safe-r)) calc(14px + var(--safe-b)) calc(14px + var(--safe-l));
  background:rgba(4,9,7,.78);
}
#v2DispatchModal>.v2-disp-panel {
  width:100%;max-width:640px;max-height:min(100%,880px);min-width:0;padding:0;overflow:hidden;
  border:1px solid #d9b56266;border-radius:14px;
  background:radial-gradient(ellipse 360px 100px at 36px 0,#ffc45b21,transparent),var(--v2-steel);
  box-shadow:var(--hi-top),0 0 0 3px #0004,0 20px 60px #000a;
}
.v2-disp-panel.ticks:before,.v2-disp-panel.ticks:after {z-index:2;border-color:#ffda84}
.v2-disp-head,.v2-disp-footer {flex:none;position:sticky;z-index:1}
.v2-disp-head {
  top:0;display:flex;align-items:center;gap:6px;padding:15px var(--disp-pad);
  border-bottom:1px solid #deb36947;background:linear-gradient(100deg,#ffdc8708,transparent);
}
.v2-disp-head:before {
  content:"";position:absolute;left:var(--disp-pad);top:0;width:52px;height:2px;
  background:#ffdc89;box-shadow:0 0 12px 2px #ffb83c66;
}
.v2-disp-heading {flex:1;min-width:0}
.v2-disp-kicker {display:flex;flex-wrap:wrap;align-items:center;gap:4px 9px}
.v2-disp-kicker .eyebrow {color:#f6ce7a;letter-spacing:.11em}
#v2DispTitle {
  margin:5px 0 0;font:800 clamp(17px,4.8vw,22px)/1.12 var(--f-display);
  letter-spacing:.06em;color:#fff7df;text-shadow:0 2px 2px #0006;
}
.v2-disp-head .icon-btn {width:44px;height:44px;color:var(--c-text-2);background:#0a100e5c;border-color:var(--c-line-2)}
#v2DispRefresh[aria-busy=true] {color:var(--c-gold-hi);cursor:progress}
.v2-disp-body {
  flex:1 1 auto;min-height:0;overflow:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;
  padding:var(--disp-pad);background:var(--v2-grid),#090f0ddd;scrollbar-color:#766641 #101512;scrollbar-width:thin;
}
.v2-disp-card {
  --signal:255,213,117;overflow-wrap:anywhere;padding:18px;border:1px solid var(--c-line-2);
  border-radius:10px;background:linear-gradient(160deg,rgba(var(--signal),.055),transparent 180px),var(--g-card);
  box-shadow:var(--v2-lift);
}
.v2-disp-card[data-accent=blue] {--signal:144,208,255}
.v2-disp-card[data-accent=green] {--signal:147,235,174}
.v2-disp-card[data-accent=red] {--signal:255,154,134}
.v2-disp-card.is-unread {border-color:#eac16d63;box-shadow:inset 3px 0 #f5c567,var(--v2-lift)}
.v2-disp-card+.v2-disp-card {margin-top:14px}
.v2-disp-bar {display:flex;align-items:center;flex-wrap:wrap;gap:7px 9px}
.v2-disp-badge,.v2-disp-new,#v2DispNewPill {
  font:800 11px/1.2 var(--f-display);letter-spacing:.07em;padding:4px 7px;border-radius:5px;
}
.v2-disp-badge {
  color:rgb(var(--signal));background:rgba(var(--signal),.1);box-shadow:inset 0 0 0 1px rgba(var(--signal),.42);
}
.v2-disp-new,#v2DispNewPill {background:#ffda7c;color:#291b04;white-space:nowrap}
#v2DispNewPill {padding:3px 7px;border-radius:20px}
.v2-disp-meta {font:500 12px/1.4 var(--f-body);color:var(--c-text-2)}
.v2-disp-title {margin:12px 0 0;font:800 20px/1.22 var(--f-display);color:#fff7df;text-wrap:balance}
.v2-disp-p,.v2-disp-empty {margin:10px 0 0;font:400 14px/1.55 var(--f-body);color:var(--c-text)}
.v2-disp-empty {margin:0;padding:28px 12px;text-align:center;text-wrap:balance}
.v2-disp-sec {margin-top:18px;padding-top:15px;border-top:1px solid var(--c-line)}
.v2-disp-sh {
  margin:0 0 9px;padding-left:9px;border-left:3px solid rgb(var(--signal));color:rgb(var(--signal));
  font:800 12px/1.35 var(--f-display);letter-spacing:.095em;text-transform:uppercase;
}
.v2-disp-list {margin:0;padding:0;list-style:none;font:400 13.5px/1.5 var(--f-body);color:var(--c-text)}
.v2-disp-list li {position:relative;padding-left:16px}
.v2-disp-list li+li {margin-top:9px}
.v2-disp-list li:before {
  content:"";position:absolute;left:1px;top:.47em;width:5px;height:5px;
  border:solid rgb(var(--signal));border-width:2px 2px 0 0;transform:rotate(45deg);
}
.v2-disp-foot {
  margin:18px 0 0;padding:11px 13px;border-radius:7px;border:1px solid rgba(var(--signal),.26);
  background:#060c0a66;color:var(--c-text-2);font:500 12.5px/1.55 var(--f-body);
}
.v2-disp-footer {bottom:0;padding:14px var(--disp-pad);border-top:1px solid var(--c-line);box-shadow:var(--hi-top)}
#v2DispAck {width:100%;min-height:48px;background:var(--g-gold);color:#251905;box-shadow:var(--v2-brass),var(--glow-gold)}
@media (max-width:599px) {
  #v2DispatchModal {
    --disp-pad:12px;align-items:flex-end;padding:calc(14px + var(--safe-t)) var(--safe-r) 0 var(--safe-l);
  }
  #v2DispatchModal>.v2-disp-panel {max-height:100%;border-radius:18px 18px 0 0;border-bottom:0}
  .v2-disp-panel.ticks:before {border-top-left-radius:18px}
  .v2-disp-panel.ticks:after {border-bottom-right-radius:0}
  .v2-disp-head {padding-block:13px;gap:5px}
  .v2-disp-kicker .eyebrow {letter-spacing:.045em;gap:5px}
  .v2-disp-card {padding:15px}
  .v2-disp-title {font-size:17px}
  .v2-disp-footer {padding-block:12px calc(12px + var(--safe-b))}
  #v2DispAck {font-size:13px;letter-spacing:.075em}
}
@media (max-height:500px) and (orientation:landscape) {
  #v2DispatchModal {--disp-pad:12px;padding-block:calc(6px + var(--safe-t)) calc(6px + var(--safe-b))}
  .v2-disp-head,.v2-disp-footer {padding-block:7px}
  #v2DispTitle {margin-top:2px;font-size:18px}
  .v2-disp-card {padding:14px}
}

/* Settings retains the original segmented control and its hidden select. */
@media (min-width:600px) {
  #settings>.panel {max-width:662px}
}
#settings .v2-gfx-row {grid-template-columns:minmax(0,1fr);gap:10px;padding-block:14px}
#gfxSeg {
  grid-template-columns:repeat(3,minmax(0,1fr));grid-auto-flow:row;grid-auto-columns:auto;
  gap:8px;min-width:0;height:auto;width:100%;background:none;border:0;padding:0;
}
#gfxSeg button {
  --tone:255,207,103;
  display:grid;grid-template-columns:1fr auto;align-content:start;align-items:center;gap:8px 4px;
  text-align:left;white-space:normal;letter-spacing:0;padding:12px;min-height:108px;
  background:var(--g-card);border:1px solid #b4c4b233;color:var(--c-text-2);
  box-shadow:var(--v2-edge);transition:background-color .15s,border-color .15s,transform .12s;
}
#gfxSeg button:after {content:none}
#gfxSeg [data-v=medium] {--tone:140,208,255}
#gfxSeg [data-v=low] {--tone:146,225,171}
#gfxSeg button[aria-pressed=true] {
  background:linear-gradient(155deg,rgba(var(--tone),.16),rgba(var(--tone),.025)),#111916;
  border-color:rgba(var(--tone),.86);color:#fff;
  box-shadow:inset 0 2px rgb(var(--tone)),0 2px 14px rgba(var(--tone),.09);
}
#gfxSeg b {display:flex;align-items:center;gap:7px;font:800 14px/1.2 var(--f-display);letter-spacing:.055em}
#gfxSeg b:before {
  content:"";flex:none;width:12px;height:12px;box-sizing:border-box;
  border:1px solid #9db2a3;border-radius:50%;background:#101811;
}
#gfxSeg [aria-pressed=true] b:before {background:rgb(var(--tone));border-color:rgb(var(--tone));box-shadow:inset 0 0 0 2px #182019}
#gfxSeg .v2-grade {
  justify-self:start;border-radius:5px;padding:4px 6px;white-space:nowrap;
  font:800 11px/1 var(--f-display);letter-spacing:.035em;color:rgb(var(--tone));
  background:rgba(var(--tone),.11);box-shadow:inset 0 0 0 1px rgba(var(--tone),.22);
}
#gfxSeg small {grid-column:1/-1;margin:0;font:400 12px/1.4 var(--f-body);color:#b4c0b9;text-wrap:pretty}
#gfxSeg [aria-pressed=true] small {color:#e7ece3}
#gfxSeg button:active {transform:translateY(1px)}
@media (hover:hover) {
  #gfxSeg button:hover {border-color:rgba(var(--tone),.75)}
}
#v2GfxStatus {
  display:flex;align-items:center;gap:8px;max-width:100%;justify-self:start;
  background:#10251b;border:1px solid #81daaa4d;color:#a5efc4;border-radius:12px;
  font:600 12px/1.35 var(--f-body);padding:5px 10px;overflow-wrap:anywhere;
}
#v2GfxStatus:before {content:"";flex:none;width:7px;height:7px;background:currentColor;border-radius:50%;box-shadow:0 0 7px currentColor}
#v2GfxStatus.warn {color:#ffda91;background:#342812;border-color:#f2b75f66}
#v2FlashRow .v2-note {display:block;font:600 11px/1.4 var(--f-body);color:var(--c-blue-hi);margin-top:3px}
#v2FlashRow .v2-note[hidden] {display:none}
@media (min-width:520px) and (max-width:619px) {
  #gfxSeg button {grid-template-columns:1fr;gap:5px;padding:10px}
}
@media (max-width:519px) {
  #gfxSeg {grid-template-columns:minmax(0,1fr);gap:6px}
  #gfxSeg button {min-height:64px;gap:4px 8px;padding:9px 12px}
  #gfxSeg [aria-pressed=true] {box-shadow:inset 3px 0 rgb(var(--tone))}
  #gfxSeg small {padding-left:19px}
}

/* HUD controls. Leave cooldown sweeps, input capture, and state classes to the game. */
#hud {
  --hb:linear-gradient(155deg,#26322ded,#0d1513eb 75%);
  --hl:#bbd9c15c;--tx2:#d8e2d7;--dm:#b7c5b9;
  --v2-ring:inset 0 1px #f1fff526,inset 0 0 0 3px #0d151385,inset 0 0 0 4px #cbf7eb13,0 3px 9px #0006;
}
#hud .sbtn,#hud .dpill,#hud .rbtn {box-shadow:var(--v2-ring);text-shadow:0 1px 2px #000}
#hud .sbtn {border-radius:10px}
#hud .dpill {border-radius:11px}
#hud[data-mode=desk] .dpill {height:44px}
#hud .qbtn {border-radius:13px}
#hud .qbtn small {letter-spacing:.035em}
#hud .rbtn b {letter-spacing:.025em}
#hud .rbtn .cdn {color:#faf1d9;font-weight:800;font-variant-numeric:tabular-nums}
#hud .rbtn.ready,#hud #aimBtn.locked,#hud #speedBtn.fast,#hud .dpill[aria-expanded=true] {
  border-color:#ffd070b3;background:linear-gradient(150deg,#49381cf2,#15150ff2);
  box-shadow:var(--v2-ring),0 0 13px #ffce5f36;
}
#hud .rbtn.armed {background:linear-gradient(#843b1ef5,#421f10f5)}
#hud .rbtn.pwb,#hud #cpL {--metal:#ffab76;--track:#ffb7892b;border-color:#eba06d80}
#hud #cpL {--metal:#ffda70;--track:#ffdc7736;border-color:#ffe39a87}
#hud .rbtn.pwb:not(.armed,.act) .rg,#hud #cpL .rg {
  background:conic-gradient(var(--metal) calc(var(--p)*360deg),var(--track) 0);
}
#hud .rbtn.pwb.ready,#hud #cpL.ready {
  border-color:var(--metal);background:linear-gradient(145deg,#4b2e1de8,#211a10f5);
  box-shadow:var(--v2-ring),0 0 12px #ff95563d;
}
#hud .rbtn.pwb.act,#hud #cpL.act {
  border-color:#ffe69f;background:linear-gradient(155deg,#75501b,#3f270a);
  box-shadow:var(--v2-ring),0 0 16px #ffca6359;color:#fff4c4;
}
#hud #cpL.act .cdn {display:block}
#hud #cpL.act>.ic {display:none}
#hud .rbtn.pwb.act .cdn,#hud #cpL.act .cdn {color:#fffce9}
#hud .rbtn.pwb b,#hud #cpL b {
  font:800 11px/1.1 var(--fd);letter-spacing:-.035em;
  position:relative;padding:1px 3px;border-radius:4px;background:#121815e8;
}
#hud .pwb.chg b {color:#e0c6ae}
#hud #armChip {border-color:#ff9d74;background:linear-gradient(135deg,#732c15f5,#37170df5);box-shadow:var(--v2-lift)}
#hud #intel,#hud #coach,#hud #dirPop,body #medalToast {
  background:linear-gradient(145deg,#253129f7,#101815f7);border-radius:10px;
  box-shadow:var(--hi-top),0 5px 16px #0006;
}
#hud #dirPop {border-color:#ffd57a70}
#hud[data-mode=land] #intel {
  top:calc(var(--intel-yl,74px) + 30px);
  max-height:calc(var(--intel-hl,160px) - 30px);
}
#hud[data-mode=land] #intel .tip {-webkit-line-clamp:max(1,calc(var(--intel-tl,6) - 2))}
#hud[data-mode=land].v2-boss #intel {
  top:var(--lane-y);width:var(--lane-w);left:0;right:0;margin:auto;
  max-height:104px;grid-template-areas:"cv tag" "cv name" "tip tip";
}
#hud[data-mode=land].v2-boss #intel .thrw {display:none}
#hud #dirPop:not(.on) {transition:none}
#hud #dirPop h4,#intel .tag2 {color:#ffda7d}
#hud #dirPop .pperks span {background:#ffd36612;color:#fff1cd}
body #medalToast {border-color:#ffd979ad}
#hud #dirBtn {max-width:calc(25vw - 20px)}
#hud:not([data-mode=desk]) #dirBtn {max-width:52px;gap:4px;padding:0 6px}
@media (max-width:1099px) {
  #hud[data-mode=desk] .dpill .dmi {display:none}
}

/* Mobile WALLS/HEALTH bars moved to top-left; pin joystick cleanly in the vacated bottom-left corner. */
#hud[data-mode=port] #v2JoyZone {left:calc(var(--bsL) + 6px);bottom:calc(var(--bsB) + 10px)}
body.lefty #hud[data-mode=port] #v2JoyZone {left:auto;right:calc(var(--bsR) + 6px)}
#hud[data-mode=land] #v2JoyZone {left:calc(var(--bsL) + 6px);bottom:calc(var(--bsB) + 8px)}
body.lefty #hud[data-mode=land] #v2JoyZone {left:auto;right:calc(var(--bsR) + 6px)}
#hud[data-mode=desk] #v2JoyZone {bottom:calc(var(--v2-joy-b,24px) - 8px)}
#hud[data-mode=port] .rbtn.pwb {--s:60px}
#hud[data-mode=land] .rbtn.pwb {--s:58px}
#hud[data-mode=land] #cpL {--s:58px}
/* Two stacked gunship warnings extend to y=240 on the short left-hand rail. */
body.lefty #hud[data-mode=land] :is(#prioBtn,#airBtn,#cpL) {--s:52px;--y:72px}
body.lefty #hud[data-mode=land] #aimBtn {--s:56px}
body.lefty #hud[data-mode=land] :is(#cp0,#cp1,#cp2,#nadeBtn) {--y:10px}
body.lefty #hud[data-mode=land] #armChip {right:calc(10px + var(--bsR));left:auto}
#hud[data-mode=land] #armChip {
  bottom:calc(148px + var(--bsB));padding:0 0 0 10px;max-width:246px;letter-spacing:.01em;
}
#hud[data-mode=port] #armChip {
  bottom:calc(168px + var(--bsB));max-width:calc(100vw - 132px - var(--bsR) - var(--bsL));
  white-space:normal;line-height:1.25;height:auto;min-height:44px;letter-spacing:.02em;border-radius:13px;
}
#hud[data-mode=port]:is(.cmd,:has(#cpL:not([hidden]))) #armChip {
  left:calc(116px + var(--bsL));right:calc(90px + var(--bsR));bottom:calc(242px + var(--bsB));
  padding:4px 0 4px 9px;font-size:11px;
}
body.lefty #hud[data-mode=port]:is(.cmd,:has(#cpL:not([hidden]))) #armChip {
  right:calc(116px + var(--bsR));left:calc(90px + var(--bsL));
}
@media (min-height:700px) {
  /* Two rows leave the full-width feed clear and keep all four powers in reach. */
  #hud[data-mode=port] :is(#cp0,#cp1) {--y:238px}
  #hud[data-mode=port] :is(#cp2,#cpL) {--y:306px}
  #hud:not(.air)[data-mode=port] #cp0 {--y:238px}
  #hud:not(.air)[data-mode=port] #cp1 {--y:238px}
  #hud:not(.air)[data-mode=port] #cp2 {--y:306px}
  #hud[data-mode=port] #cp0, #hud[data-mode=port] #cp2 {--x:18px}
  #hud[data-mode=port] #cp1, #hud[data-mode=port] #cpL {--x:96px}
  #hud[data-mode=port]:is(.cmd,:has(#cpL:not([hidden]))) #armChip {
    left:calc(12px + var(--bsL));right:calc(12px + var(--bsR));bottom:calc(172px + var(--bsB));
    max-width:none;width:max-content;margin:auto;padding:0 0 0 12px;font-size:12px;
  }
}
/* A fourth power in the original single row crossed the centred health panel. */
body:not(.mobile) #hud[data-mode=desk] :is(#cp0,#cp1,#cp2,#cpL) {--y:98px}
body:not(.mobile) #hud[data-mode=desk] #cp0 {--x:20px}
body:not(.mobile) #hud[data-mode=desk] #cp1 {--x:96px}
body:not(.mobile) #hud[data-mode=desk] #cp2 {--x:172px}
body:not(.mobile) #hud[data-mode=desk] #cpL {--x:248px}

/* Indicators stay out of the hit tree. The game publishes --lane-y after its boss stack. */
#v2HudTel {
  --v2-top:calc(var(--mt) + 98px + var(--bsT));
  position:fixed;top:var(--v2-top);right:calc(var(--m) + var(--bsR));max-width:240px;
  display:flex;flex-direction:column;align-items:flex-end;gap:4px;pointer-events:none;
  font:800 12px/1 var(--f-display);font-variant-numeric:tabular-nums;
}
#v2HudTel * {pointer-events:none}
/* The base reduced-motion rule sets a duration on every element. Never interpolate positions. */
#hud, #v2HudTel, #v2HudTel *, #v2JoyZone {transition-property:none !important}
#v2HudTel[hidden],#v2HudTel:empty,#dirPop.on~#v2HudTel {display:none}
body:not(.mobile) #hud[data-mode=desk] #dirBtn.off~#v2HudTel {--v2-top:calc(var(--mt) + 54px + var(--bsT))}
body.mobile #hud[data-mode=desk] #v2HudTel {--v2-top:calc(var(--mt) + 104px + var(--bsT))}
#hud[data-mode=port] #v2HudTel {--v2-top:calc(var(--mt) + 104px + var(--bsT));max-width:min(210px,52vw)}
#hud[data-mode=land] #v2HudTel {--v2-top:calc(var(--mt) + 102px + var(--bsT));max-width:170px}
#hud[data-mode=port] :is(#v2HudTel,#dirPop) {
  top:max(calc(var(--mt) + 104px + var(--bsT)),calc(var(--lane-y) + var(--v2-clear,0px)));
}
#hud[data-mode=port] #v2HudTel[data-side=left] {right:auto;left:calc(var(--m) + var(--bsL));align-items:flex-start}
#hud[data-mode=port] #dirPop {
  max-height:max(64px,calc(100dvh - var(--bsB) - 318px - var(--lane-y) - var(--v2-clear,0px)));
  overflow:auto;overscroll-behavior:contain;
}
#hud[data-mode=port]:has(#cp2:not([hidden])) #dirPop {right:calc(90px + var(--bsR))}
body.lefty #hud[data-mode=port]:has(#cp2:not([hidden])) #dirPop {left:calc(90px + var(--bsL));right:calc(12px + var(--bsR))}
@media (min-height:700px) {
  #hud[data-mode=port] #dirPop {
    max-height:max(46px,calc(100dvh - var(--bsB) - 372px - var(--lane-y) - var(--v2-clear,0px)));
    padding-block:8px;
  }
}
#hud[data-mode=land] #dirPop {
  max-height:calc(100dvh - var(--bsT) - var(--bsB) - 264px);overflow:auto;overscroll-behavior:contain;
}
#hud:not([data-mode=desk]) #dirPop.on {pointer-events:auto}
@media (max-width:1039px) {
  #hud[data-mode=desk] #v2HudTel {top:max(var(--v2-top),calc(var(--lane-y) + var(--v2-clear,0px)))}
}
.v2-tel {
  --ink:#a5f4bf;--key:#64e9a5;
  display:flex;align-items:center;gap:7px;max-width:100%;height:30px;position:relative;
  padding:0 9px;overflow:hidden;border:1px solid #80dea58f;border-radius:8px;
  color:var(--ink);background:linear-gradient(112deg,#123c2afa,#0e1c17fa 70%);
  box-shadow:var(--hi-top),0 2px 5px #0005;white-space:nowrap;letter-spacing:.04em;
}
.v2-tel svg {flex:none;width:18px;height:18px;color:var(--key)}
.v2-tel b {font-weight:800;overflow:hidden;text-overflow:ellipsis}
.v2-tel span {color:#e2f8e9;font-size:11px;letter-spacing:0;padding-left:7px;border-left:1px solid #b1eed645}
#v2TelGas.fitting {--ink:#ffe090;--key:#ffcc65;border-color:#ffd571a8}
#v2TelGas i {position:absolute;left:0;right:0;bottom:0;height:3px;background:var(--key);transform-origin:left}
#v2TelStorm {
  --ink:#afeaff;--key:#7edbff;border-color:#81d5fb91;
  background:linear-gradient(110deg,#193d54fa,#101f2dfa 70%);
}
#v2TelStorm span {color:#d0e8f8}
@media (prefers-reduced-motion:no-preference) {
  body:not(.rm,.rf) #v2TelStorm.bolt svg {animation:v2Bolt .48s ease-out}
}
@keyframes v2Bolt {20%{color:#fff;filter:drop-shadow(0 0 4px #86deff)}}
#hud:not([data-mode=desk]) .v2-tel {
  padding-inline:7px;height:26px;gap:5px;font-size:11px;letter-spacing:0;
}
#hud:not([data-mode=desk]) .v2-tel svg {width:16px;height:16px}
#hud:not([data-mode=desk]) .v2-tel span {padding-left:5px}
#hud[data-mode=land] .v2-tel {padding-inline:5px;gap:4px}
#v2TelMed {
  --ink:#ffd4cc;--key:#ff6e5a;border-color:#ff786499;
  background:linear-gradient(110deg,#4a1617fa,#1b0e10fa 72%);
}
#v2TelMed span {color:#ffe6e0;border-left-color:#ff9b8b4d}
#v2TelMed.healing {
  --ink:#b8f7cb;--key:#6be59a;border-color:#7be3a488;
  background:linear-gradient(110deg,#143a27fa,#0e1b16fa 72%);
}
#v2TelMed.healing span {color:#defbe8;border-left-color:#98ebb845}
#v2TelEng {
  --ink:#ffe4a6;--key:#ffbf4d;border-color:#f6ba5299;
  background:linear-gradient(110deg,#452f0ffa,#1b150cfa 72%);
}
#v2TelEng span {color:#fff1cf;border-left-color:#ffd4844d}
#v2TelEng.lost {
  --ink:#ffd4cc;--key:#ff6e5a;border-color:#ff786499;
  background:linear-gradient(110deg,#4a1617fa,#1b0e10fa 72%);
}

/* Manual Missile Silo controller: machined crimson-gold launch key + AUTO/MAN toggle */
#hud[data-mode] #v2SiloWrap {
  position:fixed;z-index:6;pointer-events:none;
  top:auto !important;transform:none !important;
  display:flex;flex-direction:column;align-items:center;gap:5px;
  right:calc(var(--m) + var(--bsR));bottom:calc(184px + var(--bsB));
  transition-property:none !important;
}
#hud[data-mode] #v2SiloWrap.off {display:none !important}
body.lefty #hud[data-mode=desk] #v2SiloWrap {right:auto;left:calc(var(--m) + var(--bsL))}
body.mobile #hud[data-mode=desk] #v2SiloWrap {right:calc(108px + var(--bsR));bottom:calc(262px + var(--bsB))}
body.mobile.lefty #hud[data-mode=desk] #v2SiloWrap {right:auto;left:calc(108px + var(--bsL))}
#hud[data-mode=port] #v2SiloWrap {right:calc(12px + var(--bsR));bottom:calc(382px + var(--bsB))}
body.lefty #hud[data-mode=port] #v2SiloWrap {right:auto;left:calc(12px + var(--bsL))}
#hud[data-mode=land] #v2SiloWrap {right:calc(10px + var(--bsR));bottom:calc(152px + var(--bsB));gap:4px}
#hud[data-mode=land]:has(#v2SiloWrap:not(.off)) #v2HudTel {right:calc(74px + var(--bsR));max-width:146px}

#hud[data-mode] #v2SiloWrap #siloBtn {
  position:relative !important;top:auto !important;right:auto !important;bottom:auto !important;left:auto !important;
  --s:62px;--silo-ring:#ef5a4f;pointer-events:auto;
  width:var(--s);height:var(--s);min-height:var(--s);aspect-ratio:1;flex:none;
  border-color:#e0685b85;color:#ffd8ce;
  background:linear-gradient(155deg,#3a1919f2,#170c0df5 76%);
  box-shadow:var(--v2-ring),0 4px 14px #0007;
}
#hud[data-mode=port] #v2SiloWrap #siloBtn {--s:56px}
#hud[data-mode=land] #v2SiloWrap #siloBtn {--s:52px}
#hud[data-mode] #v2SiloWrap #siloBtn .rg {
  background:conic-gradient(var(--silo-ring) calc(var(--p)*360deg),#ff947f22 0);
}
#hud[data-mode] #v2SiloWrap #siloBtn b {
  font:800 11px/1 var(--fd);letter-spacing:.05em;color:#ffd8ce;
}
#hud[data-mode] #v2SiloWrap #siloBtn .cdn {color:#fff3d6;font-size:15px}
#hud[data-mode] #v2SiloWrap #siloBtn.cd {color:#c5a29c;border-color:#b86b6255}
#hud[data-mode] #v2SiloWrap #siloBtn.cd b {color:#cfb1ab}
#hud[data-mode] #v2SiloWrap #siloBtn.queued {
  --silo-ring:#ffcf5a;border-color:#ffcf5aa8;
  box-shadow:var(--v2-ring),0 0 14px #ffcf5a38;
}
#hud[data-mode] #v2SiloWrap #siloBtn.ready {
  --silo-ring:#ffcf5a;border-color:#ffd46ecc;color:#ffdf8c;
  background:linear-gradient(150deg,#59211bf5,#24110ef5 75%);
  box-shadow:var(--v2-ring),0 0 18px #ff6e4a52,0 0 8px #ffcf5a38;
}
#hud[data-mode] #v2SiloWrap #siloBtn.ready b {color:#ffe6a1}
#hud[data-mode] #v2SiloWrap #siloBtn.window {
  --silo-ring:#ff7a4a;border-color:#ff945e;color:#fff0d4;
  background:linear-gradient(150deg,#7a2617f5,#33110bf5 76%);
  box-shadow:var(--v2-ring),0 0 22px #ff6e4270;
}
#hud[data-mode] #v2SiloWrap #siloBtn.window b {color:#ffdf8a}
#hud[data-mode] #v2SiloWrap #siloBtn.armed {
  --silo-ring:#ff9c5a;border-color:#ffab6b;color:#fff3dc;
  background:linear-gradient(150deg,#962918f7,#4a130bf7 76%);
  box-shadow:var(--v2-ring),0 0 26px #ff5e3a80;
}
#hud[data-mode] #v2SiloWrap #siloBtn.armed b {color:#fff3dc}
@media (prefers-reduced-motion:no-preference) {
  body:not(.rm) #hud[data-mode] #v2SiloWrap #siloBtn:is(.ready,.window) {animation:v2SiloPulse 1.3s ease-in-out infinite}
}
@keyframes v2SiloPulse {50%{box-shadow:var(--v2-ring),0 0 26px #ff6a4288,0 0 12px #ffcf5a55}}

#hud[data-mode] #v2SiloWrap #siloModeBtn {
  position:relative;pointer-events:auto;
  display:inline-flex;align-items:center;justify-content:center;gap:5px;
  min-width:54px;height:22px;padding:0 8px;border-radius:999px;
  border:1px solid #96bfa859;background:linear-gradient(160deg,#1f2c27f2,#101715f5);
  color:#d2e7da;font:800 11px/1 var(--fd);letter-spacing:.08em;
  box-shadow:var(--hi-top),0 2px 6px #0006;
  transition:transform var(--d-1,120ms),border-color var(--d-2,200ms),background-color var(--d-2,200ms),color var(--d-2,200ms);
}
#hud[data-mode] #v2SiloWrap #siloModeBtn:after {content:"";position:absolute;inset:-11px -4px}
#hud[data-mode] #v2SiloWrap #siloModeBtn:before {
  content:"";width:6px;height:6px;border-radius:50%;flex:none;
  background:#7fd35a;box-shadow:0 0 6px #7fd35a99;
}
#hud[data-mode] #v2SiloWrap #siloModeBtn[data-mode=man] {
  border-color:#ffcf6399;background:linear-gradient(160deg,#482218f5,#21110df5);color:#ffe29b;
}
#hud[data-mode] #v2SiloWrap #siloModeBtn[data-mode=man]:before {
  background:#ffcf5a;box-shadow:0 0 7px #ffcf5acc;
}
#hud[data-mode] #v2SiloWrap #siloModeBtn:active {transform:scale(.95)}
@media (hover:hover) {
  #hud[data-mode] #v2SiloWrap #siloModeBtn:hover {border-color:#ffd46ebb}
}
/* end styles */
`;

  function injectStyle() {
    if (byId('v2UiCss')) return;
    const style = document.createElement('style');
    style.id = 'v2UiCss';
    style.textContent = css;
    document.head.appendChild(style);
  }

  function node(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text) el.textContent = text;
    return el;
  }

  function setText(el, text) {
    if (el.textContent !== text) el.textContent = text;
  }

  // Command Dispatch is independent of the save. Keep acknowledgements in memory
  // even when private browsing or a storage quota prevents persistence.
  function readDispatchJson(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch (_) { return null; }
  }

  function writeDispatchJson(key, data) {
    try { localStorage.setItem(key, JSON.stringify(data)); } catch (_) {}
  }

  const seenKeys = readDispatchJson(DISPATCH_SEEN_KEY);
  const seenSet = new Set(Array.isArray(seenKeys) ? seenKeys.filter(key => typeof key === 'string') : []);
  let dispatchMessages = [];
  let dispatchSource = 'none';
  let dispatchRequest = null;
  let lastFetchAt = 0;
  let dispatchOpener = null;
  let autoPopupPending = false;
  let autoPopupTimer = 0;
  let popupBlockerObserver = null;

  function msgKey(msg) {
    return msg.rev ? (msg.id + ':' + msg.rev) : String(msg.id || '');
  }

  const isUnread = msg => !seenSet.has(msgKey(msg));

  async function fetchJsonWithTimeout(url, ms = 5000) {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    let timer;
    try {
      // Bound the body read as well, including on WebViews without AbortController.
      const timeout = new Promise(resolve => {
        timer = setTimeout(() => { controller?.abort(); resolve(null); }, ms);
      });
      const request = fetch(url, { cache: 'no-store', credentials: 'omit', signal: controller?.signal })
        .then(res => res.ok ? res.json() : null);
      const data = await Promise.race([request, timeout]);
      return Array.isArray(data?.messages) ? data : null;
    } catch (_) {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  async function loadDispatchFeed() {
    const isLocalWebPreview =
      (location.protocol === 'http:' || location.protocol === 'https:') &&
      (location.hostname === '127.0.0.1' || location.hostname === 'localhost');
    // A native shell can also serve the app on localhost.
    const preview = isLocalWebPreview && (!window.Shell || window.Shell.native === false);
    const url = preview ? DISPATCH_LOCAL : DISPATCH_REMOTE;
    const data = await fetchJsonWithTimeout(url + '?t=' + Date.now());
    if (data) {
      writeDispatchJson(DISPATCH_CACHE_KEY, data);
      return { source: preview ? 'local' : 'remote', messages: data.messages };
    }
    const cache = readDispatchJson(DISPATCH_CACHE_KEY);
    if (Array.isArray(cache?.messages)) return { source: 'cache', messages: cache.messages };
    if (!preview) {
      const bundled = await fetchJsonWithTimeout(DISPATCH_LOCAL);
      if (bundled) return { source: 'bundled', messages: bundled.messages };
    }
    return null;
  }

  function prepareDispatchMessages(messages) {
    const text = value => typeof value === 'string' ? value : '';
    const lines = value => Array.isArray(value) ? value.filter(line => text(line)) : [];
    const identifier = value => typeof value === 'number' || typeof value === 'string';
    const result = [];
    for (const msg of messages) {
      if (!identifier(msg?.id) || !msg.id) continue;
      const date = text(msg.date);
      const time = Date.parse(date);
      result.push({
        id: msg.id, rev: identifier(msg.rev) ? msg.rev : undefined,
        date, time: Number.isFinite(time) ? time : -Infinity,
        pinned: msg.pinned === true, popup: msg.popup !== false,
        accent: ['gold', 'blue', 'green', 'red'].includes(msg.accent) ? msg.accent : 'gold',
        title: text(msg.title), badge: text(msg.badge), author: text(msg.author),
        body: lines(msg.body), footer: text(msg.footer),
        sections: Array.isArray(msg.sections) ? msg.sections.map(section => ({
          heading: text(section?.heading), items: lines(section?.items)
        })) : []
      });
    }
    // Stable sort retains the publisher's order for pins, ties and undated entries.
    return result.sort((a, b) => Number(b.pinned) - Number(a.pinned) || (a.pinned ? 0 : b.time - a.time));
  }

  function getDispatchState() {
    return {
      open: !!shown('v2DispatchModal'), loaded: lastFetchAt > 0, loading: !!dispatchRequest,
      source: dispatchSource, count: dispatchMessages.length,
      unreadCount: dispatchMessages.filter(isUnread).length, lastFetchAt,
      messages: dispatchMessages.map(msg => ({
        id: msg.id, rev: msg.rev, key: msgKey(msg), title: msg.title, date: msg.date,
        author: msg.author, badge: msg.badge, accent: msg.accent, pinned: msg.pinned,
        popup: msg.popup, unread: isUnread(msg)
      }))
    };
  }

  function syncDispatchStatus() {
    const unreadCount = dispatchMessages.filter(isUnread).length;
    const button = byId('dispatchBtn');
    if (button) {
      button.classList.toggle('has-unread', unreadCount > 0);
      button.querySelector('.v2-disp-dot').hidden = !unreadCount;
      button.setAttribute('aria-description', unreadCount ? unreadCount + ' new' : '');
    }
    const pill = byId('v2DispNewPill');
    if (pill) {
      pill.hidden = !unreadCount;
      setText(pill, unreadCount ? unreadCount + ' NEW' : '');
    }
    const refreshBtn = byId('v2DispRefresh');
    if (refreshBtn) {
      refreshBtn.setAttribute('aria-busy', String(!!dispatchRequest));
      refreshBtn.setAttribute('aria-disabled', String(!!dispatchRequest));
    }
  }

  function refreshDispatch({ allowAutoPopup = false } = {}) {
    if (allowAutoPopup && !shown('v2DispatchModal')) autoPopupPending = true;
    if (dispatchRequest) return dispatchRequest;
    dispatchRequest = loadDispatchFeed().then(feed => {
      if (feed) {
        dispatchMessages = prepareDispatchMessages(feed.messages);
        dispatchSource = feed.source;
      }
      lastFetchAt = Date.now();
      dispatchRequest = null;
      syncDispatchStatus();
      if (shown('v2DispatchModal')) renderDispatchFeed();
      if (!dispatchMessages.some(msg => msg.popup !== false && isUnread(msg))) cancelDispatchPopup();
      else maybeAutoPopup();
      return getDispatchState();
    });
    syncDispatchStatus();
    return dispatchRequest;
  }

  function cancelDispatchPopup() {
    autoPopupPending = false;
    clearTimeout(autoPopupTimer);
    autoPopupTimer = 0;
    popupBlockerObserver?.disconnect();
    popupBlockerObserver = null;
  }

  function maybeAutoPopup() {
    if (!autoPopupPending || dispatchRequest || autoPopupTimer || popupBlockerObserver) return;
    autoPopupTimer = setTimeout(() => {
      autoPopupTimer = 0;
      if (!autoPopupPending || dispatchRequest || document.hidden || api.running || !shown('home')) return;
      const blocker = document.querySelector('.modal.on, #swHangar.on, #adOv.on');
      if (!blocker) {
        openDispatch();
        return;
      }
      // Some sheets close without a Home render. Watch just that sheet until it closes.
      if (typeof MutationObserver !== 'function') return;
      popupBlockerObserver = new MutationObserver(() => {
        if (blocker.classList.contains('on')) return;
        popupBlockerObserver.disconnect();
        popupBlockerObserver = null;
        maybeAutoPopup();
      });
      popupBlockerObserver.observe(blocker, { attributes: true, attributeFilter: ['class'] });
    }, 450);
  }

  function onDispatchVisibility() {
    if (document.visibilityState !== 'visible' || api.running || !shown('home')) return;
    if (Date.now() - lastFetchAt >= DISPATCH_REFRESH_MS) refreshDispatch({ allowAutoPopup: true });
    else maybeAutoPopup();
  }

  function dispatchCard(msg) {
    const card = node('article', 'v2-disp-card');
    card.dataset.accent = msg.accent;
    const bar = node('div', 'v2-disp-bar');
    if (msg.badge) bar.append(node('span', 'v2-disp-badge', msg.badge));
    if (isUnread(msg)) {
      card.classList.add('is-unread');
      bar.append(node('span', 'v2-disp-new', 'NEW'));
    }
    // Calendar dates in the feed are UTC, including on devices west of Greenwich.
    const date = Number.isFinite(msg.time) ? new Date(msg.time).toLocaleDateString('en-US', {
      month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'
    }) : msg.date;
    const meta = [date, msg.author].filter(Boolean).join(' · ');
    if (meta) bar.append(node('span', 'v2-disp-meta', meta));
    if (bar.firstChild) card.append(bar);
    card.append(node('h3', 'v2-disp-title', msg.title));
    for (const paragraph of msg.body) card.append(node('p', 'v2-disp-p', paragraph));
    for (const section of msg.sections) {
      if (!section.heading && !section.items.length) continue;
      const block = node('section', 'v2-disp-sec');
      if (section.heading) block.append(node('h4', 'v2-disp-sh', section.heading));
      if (section.items.length) {
        const list = node('ul', 'v2-disp-list');
        for (const item of section.items) list.append(node('li', '', item));
        block.append(list);
      }
      card.append(block);
    }
    if (msg.footer) card.append(node('p', 'v2-disp-foot', msg.footer));
    return card;
  }

  function renderDispatchFeed() {
    const body = byId('v2DispatchModal').querySelector('.v2-disp-body');
    if (!dispatchMessages.length) {
      const empty = node('p', 'v2-disp-empty', dispatchRequest
        ? 'Checking HQ for dispatches…'
        : 'No dispatches received yet. Tap Refresh when online to check HQ.');
      empty.setAttribute('role', 'status');
      body.replaceChildren(empty);
      return;
    }
    const cards = document.createDocumentFragment();
    for (const msg of dispatchMessages) cards.append(dispatchCard(msg));
    body.replaceChildren(cards);
  }

  function dispatchIconButton(id, label, path) {
    const button = node('button', 'icon-btn');
    button.type = 'button';
    button.id = id;
    button.title = label;
    button.setAttribute('aria-label', label);
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '20');
    svg.setAttribute('height', '20');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.9');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    const icon = document.createElementNS(ns, 'path');
    icon.setAttribute('d', path);
    svg.append(icon);
    button.append(svg);
    return button;
  }

  function ensureDispatchUi() {
    const settings = document.querySelector('#hdr .hdr-r #settingsBtn');
    if (settings && !byId('dispatchBtn')) {
      const button = dispatchIconButton('dispatchBtn', 'Command Dispatch',
        'M5.3 3.3a9.5 9.5 0 0 0 0 13.4M18.7 3.3a9.5 9.5 0 0 1 0 13.4' +
        'M8.2 6.2a5.4 5.4 0 0 0 0 7.6M15.8 6.2a5.4 5.4 0 0 1 0 7.6' +
        'M14 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0M8.5 21l3.5-9 3.5 9M10 18h4');
      button.setAttribute('aria-haspopup', 'dialog');
      button.setAttribute('aria-controls', 'v2DispatchModal');
      const dot = node('i', 'v2-disp-dot');
      dot.hidden = true;
      dot.setAttribute('aria-hidden', 'true');
      button.append(dot);
      button.addEventListener('click', openDispatch);
      settings.before(button);
    }
    if (byId('v2DispatchModal')) return;

    const modal = node('div', 'modal');
    modal.id = 'v2DispatchModal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'v2DispTitle');
    const panel = node('div', 'panel v2-disp-panel ticks');
    const head = node('header', 'v2-disp-head');
    const heading = node('div', 'v2-disp-heading');
    const kicker = node('div', 'v2-disp-kicker');
    const pill = node('span');
    pill.id = 'v2DispNewPill';
    pill.hidden = true;
    pill.setAttribute('role', 'status');
    kicker.append(node('span', 'eyebrow', 'HQ BROADCAST · LIVE FEED'), pill);
    const title = node('h2', '', 'COMMAND DISPATCH');
    title.id = 'v2DispTitle';
    heading.append(kicker, title);

    const check = dispatchIconButton('v2DispRefresh', 'Check for new messages',
      'M21 4v6h-6M3 20v-6h6M4.5 9a8 8 0 0 1 13.2-2.7L21 10M3 14l3.3 3.7A8 8 0 0 0 19.5 15');
    check.addEventListener('click', async () => {
      if (dispatchRequest) return;
      await refreshDispatch();
      if (!api.running && shown('v2DispatchModal')) api.sfx?.('buy');
    });
    const close = dispatchIconButton('v2DispClose', 'Close Command Dispatch', 'M5 5l14 14M19 5 5 19');
    close.addEventListener('click', closeDispatch);
    head.append(heading, check, close);
    const body = node('div', 'v2-disp-body');
    const footer = node('footer', 'v2-disp-footer');
    const ack = node('button', 'btn pri', 'GOT IT · ACKNOWLEDGE');
    ack.type = 'button';
    ack.id = 'v2DispAck';
    ack.addEventListener('click', closeDispatch);
    footer.append(ack);
    panel.append(head, body, footer);
    modal.append(panel);
    modal.addEventListener('click', e => { if (e.target === modal) closeDispatch(); });
    document.body.append(modal);
  }

  function onDispatchKey(e) {
    if (e.key === 'Escape' || e.code === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      closeDispatch();
    } else if (e.key === 'Tab') {
      const first = byId('v2DispRefresh');
      const last = byId('v2DispAck');
      if (document.activeElement === (e.shiftKey ? first : last) || !byId('v2DispatchModal').contains(document.activeElement)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus({ preventScroll: true });
      }
    }
  }

  function openDispatch() {
    if (api.running || !shown('home')) return false;
    if (shown('v2DispatchModal')) return true;
    ensureDispatchUi();
    cancelDispatchPopup();
    dispatchOpener = document.activeElement;
    const modal = byId('v2DispatchModal');
    modal.classList.add('on');
    if (!lastFetchAt && !dispatchRequest) refreshDispatch();
    syncDispatchStatus();
    renderDispatchFeed();
    modal.querySelector('.v2-disp-body').scrollTop = 0;
    window.addEventListener('keydown', onDispatchKey, true);
    byId('v2DispClose').focus({ preventScroll: true });
    return true;
  }

  function closeDispatch() {
    if (!shown('v2DispatchModal')) return false;
    byId('v2DispatchModal').classList.remove('on');
    window.removeEventListener('keydown', onDispatchKey, true);
    // A refresh still in flight has not replaced the displayed cards yet.
    for (const msg of dispatchMessages) seenSet.add(msgKey(msg));
    writeDispatchJson(DISPATCH_SEEN_KEY, [...seenSet]);
    syncDispatchStatus();
    const target = dispatchOpener?.isConnected && dispatchOpener !== document.body ? dispatchOpener : byId('dispatchBtn');
    dispatchOpener = null;
    if (!api.running) target?.focus({ preventScroll: true });
    return true;
  }

  function initDispatch() {
    ensureDispatchUi();
    document.addEventListener('visibilitychange', onDispatchVisibility);
    refreshDispatch({ allowAutoPopup: true });
  }

  // The selected preset and the renderer the game could actually start can differ.
  const grades = {
    high: ['NEW · AAA', 'WebGL2 2.5D PBR, dynamic lighting, HDR bloom & storm sheen'],
    medium: ['HQ 2D', 'Classic High detail terrain, HQ sprites & 2D lighting'],
    low: ['PERF', 'Classic Medium performance for older phones & battery']
  };

  function syncGraphicsPicker() {
    const seg = byId('gfxSeg');
    if (!seg) return;
    const row = seg.closest('.set');
    row.classList.add('v2-gfx-row');
    setText(row.querySelector('.st small'), 'Choose rendering detail. Lower the preset if large battles stutter.');

    const preset = api.S.set.gfx;
    const select = byId('sGfx');
    if (select && select.value !== preset) select.value = preset;
    for (const button of seg.children) {
      const key = button.dataset.v;
      if (!grades[key]) continue;
      if (!button.querySelector('.v2-grade')) {
        const [badge, description] = grades[key];
        button.replaceChildren(node('b', '', key.toUpperCase()), node('span', 'v2-grade', badge),
          node('small', '', description));
      }
      const pressed = String(key === preset);
      if (button.getAttribute('aria-pressed') !== pressed) button.setAttribute('aria-pressed', pressed);
    }

    let status = byId('v2GfxStatus');
    if (!status) {
      status = node('div');
      status.id = 'v2GfxStatus';
      status.setAttribute('role', 'status');
      seg.after(status);
    }
    const compat = v2._compatMode;
    const fallback = v2._aaaFallback && preset === 'high';
    status.classList.toggle('warn', compat || fallback);
    if (compat) setText(status, 'Compatibility mode' + (v2._compatReason ? ' · ' + v2._compatReason : ''));
    else if (fallback) setText(status, 'Fallback active: Medium 2D (' + v2._aaaFallbackReason + ')');
    else if (api.isAAA()) setText(status, 'Active: WebGL2 2.5D PBR (AAA)');
    else setText(status, api.GFX.name === 'low' ? 'Active: Canvas2D Performance' : 'Active: Canvas2D HQ');
  }

  function isReducedFlash() {
    const set = api.S.set;
    return !!(set.reduceFlash || set.reduceMotion);
  }

  function syncFlash() {
    const effective = isReducedFlash();
    document.body.classList.toggle('rf', effective);
    v2.weather.reduceFlash = effective;
    const input = byId('sNoFlash');
    if (!input) return;
    // Keep the user's independent preference when Reduce motion is toggled off.
    const set = api.S.set;
    if (input.checked !== !!set.reduceFlash) input.checked = !!set.reduceFlash;
    const note = byId('v2FlashRow').querySelector('.v2-note');
    const hidden = !set.reduceMotion || !!set.reduceFlash;
    if (note.hidden !== hidden) note.hidden = hidden;
  }

  function setReducedFlash(on) {
    const set = api.S.set;
    const changed = set.reduceFlash !== !!on;
    set.reduceFlash = !!on;
    syncFlash();
    if (changed) api.save();
    return isReducedFlash();
  }

  function syncSettings() {
    syncGraphicsPicker();
    const motion = byId('sRm');
    if (motion && !byId('v2FlashRow')) {
      const row = node('label', 'set');
      row.id = 'v2FlashRow';
      const label = node('span', 'st', 'Reduced lightning flash');
      label.append(node('small', '', 'Softens thunderstorm sky flashes without disabling storms'),
        node('span', 'v2-note', 'Already active through Reduce motion'));
      const input = node('input', 'sw');
      input.type = 'checkbox';
      input.id = 'sNoFlash';
      input.addEventListener('change', () => setReducedFlash(input.checked));
      motion.addEventListener('change', syncFlash);
      row.append(label, input);
      motion.closest('.set').after(row);
    }
    syncFlash();
  }

  v2.on('renderSettings', syncSettings);
  for (const event of ['gfxChange', 'aaaFallback', 'compatMode']) v2.on(event, syncGraphicsPicker);

  // Command Tree Respec (2-tap confirmation, 24h cooldown, zero pay-to-win)
  let respecArmTimer = 0;
  let respecNotice = null;
  let cmdObserver = null;
  let syncingCmd = false;

  const respecSvg = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>';

  function formatRespecCd(ms) {
    const mins = Math.max(1, Math.ceil(Math.max(0, ms) / 60000));
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return h > 0 ? (h + 'h ' + m + 'm') : (m + 'm');
  }

  function fmtValor(n) {
    return Math.max(0, Math.floor(Number(n) || 0)).toLocaleString('en-US');
  }

  function syncCommandRespec() {
    const cmdv = byId('cmdv');
    if (!cmdv) return;
    const load = cmdv.querySelector('.cm-load');
    if (!load) return;

    clearTimeout(respecArmTimer);
    respecArmTimer = 0;
    syncingCmd = true;
    try {
      const oldBar = load.querySelector('.v2-respec-bar');
      if (oldBar) oldBar.remove();
      const oldOk = load.querySelector('.v2-respec-ok');
      if (oldOk) oldOk.remove();

      if (respecNotice && Date.now() < respecNotice.until) {
        const okEl = node('div', 'v2-respec-ok');
        okEl.setAttribute('role', 'status');
        okEl.innerHTML = 'Tree reset · <b>+' + fmtValor(respecNotice.refunded) + ' VALOR</b> refunded to your bank.';
        load.append(okEl);
      } else {
        respecNotice = null;
      }

      const bal = v2.balance;
      const spent = bal && typeof bal.spentValor === 'function' ? (bal.spentValor() | 0) : 0;
      if (spent <= 0) return;

      const can = typeof bal.canRespec === 'function' ? !!bal.canRespec() : true;
      const leftMs = typeof bal.respecLeftMs === 'function' ? Math.max(0, Number(bal.respecLeftMs()) || 0) : 0;

      const bar = node('div', 'v2-respec-bar');
      const meta = node('div', 'v2-respec-meta');
      meta.append(
        node('b', '', 'COMMAND RESPEC'),
        node('span', '', can
          ? ('Refund ' + fmtValor(spent) + ' spent Valor · free once every 24h')
          : 'Cooldown active · free 100% Valor refund every 24h')
      );

      const btn = node('button', 'btn sm');
      btn.type = 'button';
      btn.id = 'v2RespecBtn';
      btn.dataset.v2Respec = '1';
      btn.disabled = !can;
      btn.innerHTML = respecSvg;
      const label = node('span', '', can ? 'RESPEC TREE' : ('RESPEC IN ' + formatRespecCd(leftMs)));
      const drainBar = node('i', 'anim-keep');
      btn.append(label, drainBar);

      btn.addEventListener('click', e => {
        e.stopPropagation();
        const curBal = v2.balance;
        const curSpent = curBal && typeof curBal.spentValor === 'function' ? (curBal.spentValor() | 0) : 0;
        const curCan = curBal && typeof curBal.canRespec === 'function' ? !!curBal.canRespec() : false;
        if (!curCan || curSpent <= 0) {
          syncCommandRespec();
          return;
        }
        if (!btn.dataset.arm) {
          btn.dataset.arm = '1';
          setText(label, 'CONFIRM · REFUND +' + fmtValor(curSpent) + ' VALOR?');
          try { if (api.sfx) api.sfx('buy'); } catch (_) {}
          clearTimeout(respecArmTimer);
          respecArmTimer = setTimeout(() => {
            delete btn.dataset.arm;
            if (document.contains(btn)) syncCommandRespec();
          }, 4000);
          return;
        }
        clearTimeout(respecArmTimer);
        respecArmTimer = 0;
        delete btn.dataset.arm;
        const res = typeof curBal.respecCommand === 'function' ? curBal.respecCommand() : null;
        if (res && res.ok) {
          respecNotice = { refunded: res.refunded | 0, until: Date.now() + 4500 };
          try {
            if (api.sfx) api.sfx('buy');
            if (api.hapt) api.hapt('medium', 'buy', 60);
          } catch (_) {}
          if (typeof api.renderHome === 'function') api.renderHome();
          syncCommandRespec();
          const bank = byId('cmdv')?.querySelector('.cm-bank');
          if (bank) {
            bank.classList.remove('flash');
            void bank.offsetWidth;
            bank.classList.add('flash');
          }
        } else {
          try { if (api.sfx) api.sfx('deny'); } catch (_) {}
          syncCommandRespec();
        }
      });

      bar.append(meta, btn);
      load.append(bar);
    } finally {
      syncingCmd = false;
    }
  }

  function ensureCmdObserver() {
    const cmdv = byId('cmdv');
    if (!cmdv || cmdObserver || typeof MutationObserver !== 'function') return;
    cmdObserver = new MutationObserver(() => {
      if (!syncingCmd) syncCommandRespec();
    });
    cmdObserver.observe(cmdv, { childList: true });
  }

  // Telemetry is a projection of game state. A preview replaces only this input.
  let preview = null;
  let hud, tel, gas, storm, med, eng;
  let nextSample = 0;

  const icons = {
    Gas: '<path d="M4 11V9a8 8 0 0 1 16 0v2M4 14l4 6h8l4-6"/>' +
      '<path d="M5 9l5 1v2a2.5 2.5 0 0 1-5 0zm14 0-5 1v2a2.5 2.5 0 0 0 5 0z"/>' +
      '<circle cx="12" cy="18" r="3.5"/><path d="M11 17v2m2-2v2M3 13l-2 1 2 5 2-1m16-5 2 1-2 5-2-1"/>',
    Storm: '<path d="M6.5 16H6a5 5 0 0 1-.4-10 7 7 0 0 1 13 1.8A4.2 4.2 0 0 1 18 16h-.8"/>' +
      '<path d="M12 10l-4 6h4l-1 6 5-8h-5" fill="currentColor"/>',
    Med: '<rect x="3.5" y="3.5" width="17" height="17" rx="3.5"/>' +
      '<path d="M12 7.5v9M7.5 12h9" stroke-width="2.4"/>',
    Eng: '<path d="M14.7 6.3a4.5 4.5 0 0 0-5.8 5.8L4 17a2 2 0 0 0 2.8 2.8l4.9-4.9a4.5 4.5 0 0 0 5.8-5.8l-2.6 2.6-2.8-2.8z"/>'
  };

  function makePill(name) {
    const el = node('div', 'v2-tel');
    el.id = 'v2Tel' + name;
    el.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" ' +
      'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icons[name] + '</svg>';
    const label = node('b');
    const detail = node('span');
    el.append(label, detail);
    return { el, label, detail };
  }

  function initHud() {
    hud = byId('hud');
    if (!hud || tel?.parentNode === hud) return;
    tel = byId('v2HudTel') || node('div');
    tel.id = 'v2HudTel';
    tel.hidden = true;
    tel.setAttribute('role', 'group');
    tel.setAttribute('aria-label', 'Battle conditions');
    gas = makePill('Gas');
    gas.bar = node('i');
    gas.el.append(gas.bar);
    storm = makePill('Storm');
    med = makePill('Med');
    eng = makePill('Eng');
    hud.append(tel);
  }

  const count = value => Math.max(0, Math.floor(Number(value) || 0));
  const fraction = value => Math.max(0, Math.min(1, Number(value) || 0));

  function readMask(unit, state) {
    if (!unit || unit.dead) return;
    if (unit.maskState === 'masked') {
      state.maskedCount++;
      return;
    }
    if (unit.maskState !== 'masking' && unit.maskState !== 'donning') return;
    state.maskingCount++;
    // Hazards publishes elapsed maskT. Show time until the last crew member is ready.
    const duration = unit.maskDur || 2;
    const progress = fraction(unit.maskProgress ?? (unit.maskT || 0) / duration);
    const remaining = (1 - progress) * duration;
    if (remaining >= state.maskingMaxT) {
      state.maskingMaxT = remaining;
      state.progress = progress;
    }
  }

  function readGroup(group, state) {
    if (group) for (let i = 0; i < group.length; i++) readMask(group[i], state);
  }

  function sampleTelemetry() {
    const w = preview || v2.weather;
    const game = preview || !api.running ? null : api.G;
    const zones = w.gasZones;
    const state = {
      preview: !!preview,
      gasZones: Array.isArray(zones) ? zones.length : count(zones),
      maskingCount: 0, maskedCount: 0, maskingMaxT: 0, progress: 0,
      thunderActive: !!w.thunderActive || game?.ev === 'thunder',
      rain: fraction(w.rain), wetness: fraction(w.wetness),
      wind: fraction(Math.abs(w.wind?.str ?? w.wind)), lightning: fraction(w.lightning),
      phase: w.stormPhase || w.phase || 'clear'
    };
    if (game) {
      readGroup(game.sold, state);
      readGroup(game.units, state);
      readGroup(game.aa, state);
      readMask(game.gun, state);
      readGroup(v2.livingBase?.ambientCrew, state);
    }
    if (preview) {
      state.maskingCount = count(w.maskingCount);
      state.maskedCount = count(w.maskedCount);
      state.maskingMaxT = Math.max(0, Number(w.maskingMaxT) || 0);
      state.progress = fraction(1 - state.maskingMaxT / (w.maskDuration || 2));
    }
    const ops = preview ? w : (api.running && v2.baseOps && typeof v2.baseOps.stats === 'function' ? v2.baseOps.stats() : null);
    state.downedSoldiers = count(ops?.downedSoldiers);
    state.treatingSoldiers = count(ops?.treatingSoldiers);
    state.medBayDestroyed = !!ops?.medBayDestroyed;
    state.downedEquip = count(ops?.downedEquip);
    state.repairingEquip = count(ops?.repairingEquip);
    state.engBayDestroyed = !!ops?.engBayDestroyed;

    state.gasActive = !!(state.gasZones || state.maskingCount || state.maskedCount || game?.ev === 'gas');
    state.stormActive = state.thunderActive || state.rain > .15;
    state.medActive = !!(state.downedSoldiers || state.treatingSoldiers || state.medBayDestroyed);
    state.engActive = !!(state.downedEquip || state.repairingEquip || state.engBayDestroyed);
    state.gasLabel = !state.gasActive ? '' : state.maskingCount ? 'MASKING' :
      state.maskedCount ? 'CBRN MASKED' : 'GAS ATTACK';
    state.stormLabel = !state.stormActive ? '' : state.lightning > .15 || state.phase === 'peak' ? 'LIGHTNING PEAK' :
      state.rain >= .7 ? 'HEAVY SQUALL' : state.thunderActive ? 'THUNDERSTORM' : 'SHOWERS';
    state.medLabel = !state.medActive ? '' : state.medBayDestroyed ? 'MED BAY LOST' :
      state.downedSoldiers ? 'CASUALTY' : 'MED BAY';
    state.engLabel = !state.engActive ? '' : state.engBayDestroyed ? 'ENG BAY LOST' :
      state.downedEquip ? 'EQUIP DOWN' : 'REPAIRING';
    return state;
  }

  function updatePills(s) {
    if (s.gasActive) {
      const fitting = s.maskingCount > 0;
      const seconds = (Math.ceil(s.maskingMaxT * 10) / 10).toFixed(1);
      const info = fitting ? s.maskingCount + ' · ' + seconds + 's' :
        s.maskedCount ? s.maskedCount + ' SEALED' :
        s.gasZones ? s.gasZones + (s.gasZones === 1 ? ' ZONE' : ' ZONES') : 'ALERT';
      setText(gas.label, s.gasLabel);
      setText(gas.detail, info);
      gas.el.classList.toggle('fitting', fitting);
      if (gas.bar.hidden === fitting) gas.bar.hidden = !fitting;
      if (fitting) {
        const progress = Math.round(s.progress * 100);
        if (progress !== gas.progress) {
          gas.progress = progress;
          gas.bar.style.transform = 'scaleX(' + progress / 100 + ')';
        }
      }
      if (!gas.el.parentNode) tel.prepend(gas.el);
    } else if (gas.el.parentNode) gas.el.remove();

    if (s.stormActive) {
      setText(storm.label, s.stormLabel);
      setText(storm.detail, s.wind > .66 ? 'GUST' : s.wetness > .12 || s.rain > .15 ? 'WET' : 'WIND');
      storm.el.classList.toggle('bolt', s.lightning > .15 && !isReducedFlash());
      if (!storm.el.parentNode) tel.append(storm.el);
    } else if (storm.el.parentNode) storm.el.remove();

    if (s.medActive) {
      const healingOnly = !s.medBayDestroyed && !s.downedSoldiers && s.treatingSoldiers > 0;
      const info = s.medBayDestroyed
        ? (s.downedSoldiers ? s.downedSoldiers + ' DOWN' : 'OFFLINE')
        : s.downedSoldiers
          ? (s.downedSoldiers + ' DOWN' + (s.treatingSoldiers ? ' · ' + s.treatingSoldiers + ' MED' : ''))
          : (s.treatingSoldiers + ' HEALING');
      setText(med.label, s.medLabel);
      setText(med.detail, info);
      med.el.classList.toggle('healing', healingOnly);
      if (!med.el.parentNode) tel.append(med.el);
    } else if (med.el.parentNode) med.el.remove();

    if (s.engActive) {
      const info = s.engBayDestroyed
        ? (s.downedEquip ? s.downedEquip + ' DOWN' : 'OFFLINE')
        : s.downedEquip
          ? (s.downedEquip + (s.repairingEquip ? ' · ' + s.repairingEquip + ' FIX' : ' DOWN'))
          : (s.repairingEquip + ' WELDING');
      setText(eng.label, s.engLabel);
      setText(eng.detail, info);
      eng.el.classList.toggle('lost', s.engBayDestroyed);
      if (!eng.el.parentNode) tel.append(eng.el);
    } else if (eng.el.parentNode) eng.el.remove();
  }

  const shown = id => byId(id)?.classList.contains('on');

  // No layout queries in drawHud. HL.laneY already includes the actual boss stack.
  // Reserve the maximum banner height, including two lines of subtitles and entry scale.
  function positionHud() {
    const layout = api.HL;
    const game = api.G;
    const mode = layout.mode;
    const landBoss = mode === 'land' && !!game?.bosses?.length;
    if (hud.classList.contains('v2-boss') !== landBoss) hud.classList.toggle('v2-boss', landBoss);
    const open = shown('dirPop');
    const active = !!tel.firstChild && !api.paused && !game?.choosing;
    let blocked = open;
    if (active || open) {
      const compactDesk = mode === 'desk' && api.VW < 1040;
      let gap = 0;
      if (mode === 'port' || compactDesk) {
        if (game?.bq?.cur) gap = compactDesk ? 114 : 102;
        else if (game?.wave === 1 && game.time > 2.6 && game.time < 11) gap = 48;
        if (mode === 'port' && (shown('intel') || shown('medalToast'))) gap = Math.max(gap, 104);
      }
      if (gap !== tel.gap) {
        tel.gap = gap;
        hud.style.setProperty('--v2-clear', gap + 'px');
      }

      const top = mode === 'port' || compactDesk ? layout.laneY + gap : layout.Ty + 102;
      const bottom = top + Math.max(26, tel.childElementCount * 30 - 4);
      // On short phones a boss and a banner together can push the stack down to power 3 or Silo.
      const cp2 = byId('cp2');
      const siloOn = !byId('v2SiloWrap')?.classList.contains('off');
      const flip = mode === 'port' && !layout.lefty && ((cp2 && !cp2.hidden) || siloOn) &&
        bottom > api.VH - api.HS.b - (siloOn ? 464 : 374);
      const side = flip ? 'left' : 'right';
      if (tel.dataset.side !== side) tel.dataset.side = side;

      if (shown('coach')) {
        const coach = byId('coach');
        const y = parseFloat(coach.style.top);
        const x = parseFloat(coach.style.left);
        if (y < bottom + 8 && y + 84 > top && (mode === 'port' || x > api.VW / 2)) blocked = true;
      }
    }
    const hidden = !active || blocked;
    if (tel.hidden !== hidden) tel.hidden = hidden;
  }

  function syncLegend() {
    const legend = byId('cpL');
    if (!legend || legend.hidden || !legend.classList.contains('act')) return;
    let counter = legend.querySelector('.cdn');
    if (!counter) {
      counter = node('em', 'cdn');
      legend.insertBefore(counter, legend.querySelector('b'));
    }
    const g = api.G;
    setText(counter, Math.max(0, Math.ceil(g.cm.t.leg - g.time)) + 's');
  }

  function updateHud(force) {
    if (!tel) return;
    const now = performance.now();
    if (force || now >= nextSample) {
      nextSample = now + 100;
      if (api.running || preview) updatePills(sampleTelemetry());
      else if (tel.firstChild) tel.replaceChildren();
      if (api.running) syncLegend();
    }
    if (tel.firstChild || !tel.hidden || shown('dirPop') || api.HL.mode === 'land' || hud.classList.contains('v2-boss')) positionHud();
  }

  function getTelemetryState() {
    return { ...sampleTelemetry(), visible: !!(tel && !tel.hidden && shown('hud') && !shown('dirPop')) };
  }

  function setPreviewTelemetry(data) {
    preview = { ...data };
    updateHud(true);
    return getTelemetryState();
  }

  function clearPreviewTelemetry() {
    preview = null;
    updateHud(true);
    return getTelemetryState();
  }

  // hudTheater sets a literal 10px canvas font, outside the reach of CSS. Limit the
  // adjustment to this run's main context and this exact caption. Never patch a prototype.
  let releaseCaption;
  function fitCaption() {
    const ctx = api.ctx;
    if (!ctx || releaseCaption || !Object.isExtensible(ctx) || Object.hasOwn(ctx, 'font')) return;
    const font = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(ctx), 'font');
    if (!font?.get || !font.set) return;
    function setFont(value) {
      font.set.call(this, value === '700 10px Oxanium,sans-serif' ? '700 11px Oxanium,sans-serif' : value);
    }
    Object.defineProperty(ctx, 'font', { configurable: true, get: font.get, set: setFont });
    releaseCaption = () => {
      if (Object.getOwnPropertyDescriptor(ctx, 'font')?.set === setFont) delete ctx.font;
      releaseCaption = null;
    };
  }

  function refresh() {
    injectStyle();
    initHud();
    syncSettings();
    ensureCmdObserver();
    syncCommandRespec();
    if (api.running) fitCaption();
    updateHud(true);
  }

  // QA only. Computed styles are deliberately read here, never in a render hook.
  function ownerRulesOk() {
    for (const id of ['picks', 'nextUnl']) {
      const el = byId(id);
      if (!el || el.childElementCount || getComputedStyle(el).display !== 'none') return false;
    }
    for (const selector of ['#hdr .nv', '#dock .dk']) {
      const views = Array.from(document.querySelectorAll(selector), b => b.dataset.view);
      if (views.join(',') !== 'base,armory,rd,store') return false;
    }
    const report = document.querySelector('#lastRun .panel.aar');
    if (!report) return !!byId('v2UiCss');
    const warm = value => {
      const [red, green, blue] = value.match(/[\d.]+/g)?.map(Number) || [];
      return red > 180 && green > 128 && red > green && green > blue + 35;
    };
    const style = getComputedStyle(report);
    return warm(style.borderTopColor) && style.backgroundImage.includes('gradient') &&
      ['.eyebrow', '.tile b'].every(q => {
        const el = report.querySelector(q);
        return el && warm(getComputedStyle(el).color);
      });
  }

  function stats() {
    return {
      cssInjected: !!byId('v2UiCss')?.sheet,
      gfxPreset: api.S.set.gfx,
      effectiveGfx: api.GFX.name,
      aaaFallback: v2._aaaFallback,
      compatMode: v2._compatMode,
      reduceFlash: isReducedFlash(),
      telemetryVisible: getTelemetryState().visible,
      ownerRulesOk: ownerRulesOk()
    };
  }

  v2.ui = {
    version: '2.0.0', refresh, setReducedFlash, isReducedFlash, getTelemetryState,
    setPreviewTelemetry, clearPreviewTelemetry, syncGraphicsPicker, syncCommandRespec, stats,
    openDispatch, closeDispatch, refreshDispatch, getDispatchState
  };
  v2.on('boot', refresh, 50);
  v2.on('boot', initDispatch, 50);
  for (const event of ['endRun', 'renderHome', 'renderBase']) v2.on(event, maybeAutoPopup, 50);
  v2.on('renderHome', view => {
    if (view === 'cmd') {
      ensureCmdObserver();
      syncCommandRespec();
    }
  }, 50);
  v2.on('startRun', () => {
    syncFlash();
    fitCaption();
    updateHud(true);
  }, 50);
  v2.on('endRun', () => {
    releaseCaption?.();
    if (tel) {
      tel.hidden = true;
      tel.replaceChildren();
    }
  }, 50);
  v2.on('drawHud', () => updateHud(false), 50);
  v2.on('pause', () => updateHud(true));
  v2.on('resize', () => { nextSample = 0; });
})(window.FORT_V2);
