/* The Fort v2.0 — Movable Commander Controls & Strict Pointer Ownership Arbitration
 * Exclusive owner: living-base
 *
 * Responsibilities:
 * 1. Persistent translucent lower-left safe-area virtual joystick (56–64 CSS px visual ring,
 *    larger invisible touch activation zone, 36px max thumb travel, small deadzone, smooth
 *    analog speed, body.lefty mirror support, auto-hide in menus/pause/modals).
 * 2. Strict Pointer Ownership State Machine:
 *    - Joystick pointer is 100% isolated: NEVER shoots, NEVER joins pinch-to-zoom, NEVER
 *      triggers/cancels armed grenades, airstrikes, or Command Powers.
 *    - Movement thumb + battlefield thumb operate simultaneously.
 *    - Second battlefield touch cleanly converts uncommitted tap/aim/armed-power preview
 *      into pinch-to-zoom without consuming the armed power.
 *    - Active Space Laser drag locks battlefield ownership until release.
 *    - pointercancel / blur / visibilitychange / pause / modal open immediately reset state.
 * 3. Desktop WASD + Arrow keys movement (disabled in inputs/modals, cleared on blur/pause),
 *    preserving all existing hotkeys (1-4, G, Q, F, T, P, Esc, Space).
 */
(function (global) {
  'use strict';

  const V2 = global.FORT_V2;
  if (!V2) return;

  // Claim touch handling on #cv so legacy touchstart/touchmove/touchend handlers yield cleanly.
  V2.inputOwnsTouch = true;

  // ==================== CONSTANTS ====================
  const MAX_TRAVEL = 36;        // max thumb displacement in CSS px
  const DEADZONE = 0.12;        // normalized deadzone radius
  const MOVE_CODES = {
    KeyW: [0, -1],
    ArrowUp: [0, -1],
    KeyS: [0, 1],
    ArrowDown: [0, 1],
    KeyA: [-1, 0],
    ArrowLeft: [-1, 0],
    KeyD: [1, 0],
    ArrowRight: [1, 0]
  };

  // ==================== STATE ====================
  let _api = null;
  let _booted = false;
  let _forceShowJoy = null;     // null = auto (mobile/touch), true = force on, false = force off
  let _touchSeen = false;

  // Virtual joystick state (100% isolated from battlefield pointers)
  let _joyZone = null;
  let _joyBase = null;
  let _joyThumb = null;
  let _joyPointerId = null;
  let _joyCenterX = 0;
  let _joyCenterY = 0;
  let _joyX = 0;
  let _joyY = 0;
  let _joyMag = 0;
  let _joyVisible = false;

  // Desktop keyboard state
  const _heldKeys = new Set();
  let _keyX = 0;
  let _keyY = 0;

  // Battlefield pointer arbitration state (never includes _joyPointerId)
  // Modes: 'IDLE' | 'AIM' | 'PAN' | 'LASER_DRAG' | 'ARMED_NADE' | 'ARMED_AIR' | 'ARMED_CMD' | 'ARMED_SILO' | 'PINCH' | 'PINCH_DRAIN'
  const _bfPointers = new Map();
  let _bfMode = 'IDLE';
  let _primaryBfId = null;
  let _laserPointerId = null;
  let _pinch = null;            // { id0, id1, d0, z0, midX, midY, lastT }

  // Camera pan & recenter state
  let _camWrap = null;
  let _panBtn = null;
  let _centerBtn = null;
  let _camVisible = false;
  let _panMode = false;         // optional 1-finger / left-drag pan mode
  let _mousePanActive = false;
  let _mousePanBtn = -1;
  let _panLastX = 0;
  let _panLastY = 0;
  let _panLastT = 0;
  let _panVx = 0;
  let _panVy = 0;
  let _recentering = false;
  let _camFrameT = 0;

  // Cached layout values to avoid redundant DOM writes
  let _lastJoyStyleKey = '';
  let _lastCamStyleKey = '';

  // ==================== HELPERS ====================
  function isTypingTarget(el) {
    if (!el || el === document.body || el === document.documentElement) return false;
    const tag = el.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (el.isContentEditable) return true;
    return false;
  }

  function isModalOpen() {
    if (typeof document === 'undefined') return false;
    const ov = document.getElementById('overlay');
    if (ov && ov.classList.contains('on')) return true;
    const st = document.getElementById('settings');
    if (st && st.classList.contains('on')) return true;
    const pk = document.getElementById('perkModal');
    if (pk && pk.classList.contains('on')) return true;
    if (document.querySelector('.modal.on')) return true;
    return false;
  }

  function isBattleActive() {
    if (!_api) return false;
    const G = _api.G;
    if (!_api.running || _api.paused || !G || G.choosing || G.over) return false;
    if (isModalOpen()) return false;
    return true;
  }

  function isTouchEnvironment() {
    if (_forceShowJoy === true) return true;
    if (_forceShowJoy === false) return false;
    if (_touchSeen) return true;
    if (_api && (_api.MOBILE || _api.PHONE)) return true;
    if (typeof document !== 'undefined' && document.body && document.body.classList.contains('mobile')) return true;
    try {
      if (typeof location !== 'undefined' && /[?&]joy=1\b/.test(location.search)) return true;
      if (typeof matchMedia === 'function' && matchMedia('(pointer:coarse)').matches) return true;
    } catch (_) {}
    return false;
  }

  function recomputeKeyVec() {
    let x = 0, y = 0;
    for (const code of _heldKeys) {
      const v = MOVE_CODES[code];
      if (v) {
        x += v[0];
        y += v[1];
      }
    }
    const len = Math.hypot(x, y);
    if (len > 0.001) {
      _keyX = x / len;
      _keyY = y / len;
    } else {
      _keyX = 0;
      _keyY = 0;
    }
  }

  function clearKeys() {
    if (_heldKeys.size) _heldKeys.clear();
    _keyX = 0;
    _keyY = 0;
  }

  function updateJoyVisual() {
    if (!_joyZone || !_joyThumb) return;
    const active = _joyPointerId !== null;
    _joyZone.classList.toggle('active', active);
    const tx = _joyX * _joyMag * MAX_TRAVEL;
    const ty = _joyY * _joyMag * MAX_TRAVEL;
    _joyThumb.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0)`;
  }

  function resetJoystick() {
    const pid = _joyPointerId;
    _joyPointerId = null;
    _joyX = 0;
    _joyY = 0;
    _joyMag = 0;
    if (pid !== null && _joyZone && typeof _joyZone.releasePointerCapture === 'function') {
      try {
        if (_joyZone.hasPointerCapture && _joyZone.hasPointerCapture(pid)) {
          _joyZone.releasePointerCapture(pid);
        }
      } catch (_) {}
    }
    updateJoyVisual();
  }

  function resetBattlefield() {
    _bfPointers.clear();
    _bfMode = 'IDLE';
    _primaryBfId = null;
    _laserPointerId = null;
    _pinch = null;
    _mousePanActive = false;
    _mousePanBtn = -1;
    _panVx = 0;
    _panVy = 0;
    if (typeof document !== 'undefined' && document.body) {
      document.body.classList.remove('v2-panning');
    }
    if (_api) {
      if (_api.mouse) _api.mouse.down = false;
      if (_api.G) _api.G.airAim = null;
    }
  }

  // ==================== CAMERA PAN & RECENTER HELPERS ====================
  function getCamPos() {
    const G = _api && _api.G;
    return G ? { x: G.camX || 0, y: G.camY || 0 } : { x: 0, y: 0 };
  }

  function applyPanWorld(dx, dy) {
    if (!_api || !_api.G) return;
    if (!isFinite(dx) || !isFinite(dy)) return;
    if (typeof _api.panCam === 'function') {
      _api.panCam(dx, dy);
      return;
    }
    const G = _api.G;
    const maxPan = Math.max((_api.vision ? _api.vision() : 260) * 0.9, 260);
    const nx = (G.camX || 0) + dx;
    const ny = (G.camY || 0) + dy;
    const d = Math.hypot(nx, ny);
    if (d > maxPan && d > 0.001) {
      G.camX = (nx / d) * maxPan;
      G.camY = (ny / d) * maxPan;
    } else {
      G.camX = nx;
      G.camY = ny;
    }
  }

  function applySetCam(x, y) {
    if (!_api || !_api.G) return;
    if (!isFinite(x) || !isFinite(y)) return;
    if (typeof _api.setCam === 'function') {
      _api.setCam(x, y);
      return;
    }
    const G = _api.G;
    const maxPan = Math.max((_api.vision ? _api.vision() : 260) * 0.9, 260);
    const d = Math.hypot(x, y);
    if (d > maxPan && d > 0.001) {
      G.camX = (x / d) * maxPan;
      G.camY = (y / d) * maxPan;
    } else {
      G.camX = x;
      G.camY = y;
    }
  }

  function recenterCam(instant) {
    _panVx = 0;
    _panVy = 0;
    if (instant) {
      _recentering = false;
      if (_api && typeof _api.recenterCam === 'function') _api.recenterCam();
      else applySetCam(0, 0);
    } else {
      _recentering = true;
    }
    syncCamUi();
  }

  function samplePanVelocity(dxW, dyW, now) {
    const dt = Math.max(0.008, Math.min(0.08, (now - _panLastT) / 1000));
    const vx = dxW / dt;
    const vy = dyW / dt;
    // Clamp velocity so abrupt lifts never fling violently
    const spd = Math.hypot(vx, vy);
    const maxSpd = 900;
    const s = spd > maxSpd ? maxSpd / spd : 1;
    _panVx = _panVx * 0.45 + vx * s * 0.55;
    _panVy = _panVy * 0.45 + vy * s * 0.55;
  }

  function setPanMode(on) {
    const next = !!on;
    if (next === _panMode) return;
    _panMode = next;
    if (typeof document !== 'undefined' && document.body) {
      document.body.classList.toggle('v2-pan-mode', _panMode);
    }
    syncCamUi();
  }

  function stepCameraMotion(now) {
    if (!_camFrameT) {
      _camFrameT = now;
      return;
    }
    const dt = Math.max(0, Math.min(0.05, (now - _camFrameT) / 1000));
    _camFrameT = now;
    if (!dt || !isBattleActive()) return;

    const activeDrag = _mousePanActive || _bfMode === 'PAN' || _bfMode === 'PINCH';
    if (_recentering && !activeDrag) {
      const c = getCamPos();
      const d = Math.hypot(c.x, c.y);
      if (d <= 1.2) {
        _recentering = false;
        if (_api && typeof _api.recenterCam === 'function') _api.recenterCam();
        else applySetCam(0, 0);
      } else {
        const k = 1 - Math.exp(-11 * dt);
        applySetCam(c.x * (1 - k), c.y * (1 - k));
      }
      return;
    }

    if (!activeDrag && (_panVx !== 0 || _panVy !== 0)) {
      const spd = Math.hypot(_panVx, _panVy);
      if (spd < 4) {
        _panVx = 0;
        _panVy = 0;
      } else {
        applyPanWorld(_panVx * dt, _panVy * dt);
        const decay = Math.exp(-7.5 * dt);
        _panVx *= decay;
        _panVy *= decay;
      }
    }
  }

  function resetAll() {
    resetJoystick();
    clearKeys();
    resetBattlefield();
  }

  // ==================== JOYSTICK DOM & LAYOUT ====================
  function ensureJoyDom() {
    if (typeof document === 'undefined') return;
    if (!document.getElementById('v2JoyStyle')) {
      const style = document.createElement('style');
      style.id = 'v2JoyStyle';
      style.textContent = `
#hud #v2JoyZone{
  position:fixed;
  z-index:4;
  width:108px;
  height:108px;
  display:none;
  align-items:center;
  justify-content:center;
  pointer-events:auto;
  touch-action:none;
  -webkit-user-select:none;
  user-select:none;
  -webkit-tap-highlight-color:transparent;
  left:var(--v2-joy-left, calc(var(--bsL, 12px) + 6px));
  bottom:var(--v2-joy-bottom, calc(var(--bsB, 14px) + 8px));
}
#hud #v2JoyZone.on{display:flex}
body.lefty #hud #v2JoyZone{
  left:auto;
  right:var(--v2-joy-left, calc(var(--bsR, 12px) + 6px));
}
#hud #v2JoyBase{
  position:relative;
  width:var(--v2-joy-s, 60px);
  height:var(--v2-joy-s, 60px);
  border-radius:50%;
  background:radial-gradient(circle at 50% 50%, rgba(28,34,22,.34) 0%, rgba(16,20,12,.52) 100%);
  border:1.5px solid rgba(190,210,150,.34);
  box-shadow:0 4px 16px rgba(0,0,0,.32), inset 0 0 0 1px rgba(255,255,255,.06);
  display:flex;
  align-items:center;
  justify-content:center;
  opacity:.72;
  transition:opacity 140ms ease, border-color 140ms ease, box-shadow 140ms ease;
  pointer-events:none;
}
#hud #v2JoyZone.active #v2JoyBase{
  opacity:.96;
  border-color:rgba(227,181,60,.78);
  box-shadow:0 6px 22px rgba(0,0,0,.42), 0 0 14px rgba(227,181,60,.28), inset 0 0 0 1px rgba(255,207,90,.18);
}
#hud #v2JoyBase:before,
#hud #v2JoyBase:after{
  content:"";
  position:absolute;
  background:rgba(190,210,150,.22);
  pointer-events:none;
}
#hud #v2JoyBase:before{width:68%;height:1px;left:16%;top:50%;margin-top:-0.5px}
#hud #v2JoyBase:after{height:68%;width:1px;top:16%;left:50%;margin-left:-0.5px}
#hud #v2JoyThumb{
  position:relative;
  z-index:1;
  width:28px;
  height:28px;
  border-radius:50%;
  background:radial-gradient(circle at 38% 34%, rgba(246,232,180,.92) 0%, rgba(212,168,62,.82) 55%, rgba(138,104,30,.9) 100%);
  border:1.5px solid rgba(255,235,170,.85);
  box-shadow:0 3px 10px rgba(0,0,0,.48), inset 0 1px 2px rgba(255,255,255,.45);
  will-change:transform;
  pointer-events:none;
}
#hud #v2JoyZone:not(.active) #v2JoyThumb{
  background:radial-gradient(circle at 38% 34%, rgba(215,222,202,.76) 0%, rgba(128,140,112,.68) 60%, rgba(68,76,58,.82) 100%);
  border-color:rgba(215,225,195,.52);
  transition:transform 110ms ease-out;
}
body.rm #hud #v2JoyZone:not(.active) #v2JoyThumb{transition:none}
/* Camera Pan & Recenter compact translucent pill */
body.v2-pan-mode #cv{cursor:grab}
body.v2-panning #cv{cursor:grabbing!important}
#hud #v2CamWrap{
  position:fixed;
  z-index:5;
  top:var(--v2-cam-t, calc(var(--mt) + var(--bsT)));
  right:var(--v2-cam-r, calc(var(--m) + 116px + var(--bsR)));
  display:none;
  align-items:center;
  gap:6px;
  pointer-events:none;
}
#hud #v2CamWrap.on{display:flex}
#hud #v2CamWrap .v2cam-btn{
  position:relative;
  min-width:44px;
  height:44px;
  padding:0 9px;
  border-radius:12px;
  display:inline-flex;
  flex-direction:column;
  align-items:center;
  justify-content:center;
  gap:2px;
  pointer-events:auto;
  touch-action:manipulation;
  background:rgba(18,22,14,.74);
  border:1px solid rgba(190,210,150,.26);
  color:var(--tx, #e6ead9);
  font:800 10px/1 var(--fd, Oxanium, sans-serif);
  letter-spacing:.06em;
  box-shadow:0 4px 12px rgba(0,0,0,.3);
  transition:transform 110ms ease-out, border-color 140ms ease, background-color 140ms ease, color 140ms ease, box-shadow 140ms ease;
}
#hud #v2CamWrap .v2cam-btn:active{transform:scale(.94)}
#hud #v2CamWrap .v2cam-btn svg{flex:none;display:block}
#hud #v2CamWrap .v2cam-btn.on{
  background:rgba(56,42,14,.88);
  border-color:rgba(255,207,90,.82);
  color:var(--gh, #ffcf5a);
  box-shadow:0 0 14px rgba(227,181,60,.34);
}
#hud #v2CamWrap #v2CenterBtn.amber{
  background:rgba(62,40,12,.86);
  border-color:rgba(255,179,71,.85);
  color:#ffcf5a;
  box-shadow:0 0 14px rgba(255,179,71,.3);
}
#hud #v2CamWrap #v2CenterBtn.off{
  display:none!important;
}
#hud #v2CamWrap .v2cam-btn kbd{
  top:-6px;
  right:-6px;
}
`;
      document.head.appendChild(style);
    }

    const hud = document.getElementById('hud');
    if (!hud) return;

    if (!_joyZone) {
      let zone = document.getElementById('v2JoyZone');
      if (!zone) {
        zone = document.createElement('div');
        zone.id = 'v2JoyZone';
        zone.setAttribute('role', 'application');
        zone.setAttribute('aria-label', 'Move Commander');
        zone.innerHTML = '<div id="v2JoyBase"><div id="v2JoyThumb"></div></div>';
        hud.appendChild(zone);
      }
      _joyZone = zone;
      _joyBase = zone.querySelector('#v2JoyBase');
      _joyThumb = zone.querySelector('#v2JoyThumb');
      bindJoyEvents();
    }

    if (!_camWrap) {
      let wrap = document.getElementById('v2CamWrap');
      if (!wrap) {
        wrap = document.createElement('div');
        wrap.id = 'v2CamWrap';
        wrap.setAttribute('role', 'group');
        wrap.setAttribute('aria-label', 'Camera controls');
        wrap.innerHTML =
          '<button type="button" class="v2cam-btn off" id="v2CenterBtn" title="Recenter camera (C / Home)" aria-label="Recenter camera">' +
            '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
              '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2" fill="currentColor"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>' +
            '</svg>' +
            '<b>CENTER</b><kbd>C</kbd>' +
          '</button>' +
          '<button type="button" class="v2cam-btn" id="v2PanBtn" title="Toggle 1-finger / drag camera pan" aria-label="Toggle camera pan mode" aria-pressed="false">' +
            '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
              '<path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>' +
            '</svg>' +
            '<b>PAN</b>' +
          '</button>';
        hud.appendChild(wrap);
      }
      _camWrap = wrap;
      _panBtn = wrap.querySelector('#v2PanBtn');
      _centerBtn = wrap.querySelector('#v2CenterBtn');
      bindCamUiEvents();
    }
  }

  function bindCamUiEvents() {
    if (!_camWrap) return;
    const stopLeak = function (e) { e.stopPropagation(); };
    _camWrap.addEventListener('pointerdown', stopLeak);
    _camWrap.addEventListener('mousedown', stopLeak);
    _camWrap.addEventListener('touchstart', stopLeak, { passive: true });

    if (_panBtn) {
      _panBtn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        if (!isBattleActive()) return;
        setPanMode(!_panMode);
        if (_api && _api.sfx) _api.sfx('buy');
      });
    }
    if (_centerBtn) {
      _centerBtn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        if (!isBattleActive()) return;
        recenterCam(false);
        if (_api && _api.sfx) _api.sfx('buy');
      });
    }
  }

  function syncCamUi() {
    if (!_camWrap || !_api) return;
    const show = isBattleActive();
    if (show !== _camVisible) {
      _camVisible = show;
      _camWrap.classList.toggle('on', show);
    }
    if (!show) return;

    const HL = _api.HL || {};
    const HS = _api.HS || { t: 0, r: 0, b: 0, l: 0 };
    const mode = HL.mode || 'desk';
    const m = mode === 'desk' ? 20 : mode === 'port' ? 12 : 10;
    const mt = mode === 'desk' ? 20 : mode === 'port' ? 8 : 10;

    let topPx, rightPx;
    if (mode === 'desk') {
      // Desktop Row 1: sit cleanly to the left of #speedBtn (which is at m + 52, width 56 -> ends at m + 108)
      topPx = mt + (HS.t || 0);
      rightPx = m + (HS.r || 0) + 116;
    } else {
      // Mobile Portrait / Landscape Row 2: sit cleanly to the left of #zoomBtn (and #dirBtn when active)
      topPx = mt + 52 + (HS.t || 0);
      const dirEl = document.getElementById('dirBtn');
      const dirVisible = !!(dirEl && !dirEl.classList.contains('off'));
      rightPx = m + (HS.r || 0) + (dirVisible ? 112 : 52);
    }

    const styleKey = `${Math.round(topPx)}|${Math.round(rightPx)}`;
    if (styleKey !== _lastCamStyleKey) {
      _lastCamStyleKey = styleKey;
      _camWrap.style.setProperty('--v2-cam-t', Math.round(topPx) + 'px');
      _camWrap.style.setProperty('--v2-cam-r', Math.round(rightPx) + 'px');
    }

    if (_panBtn) {
      _panBtn.classList.toggle('on', _panMode);
      _panBtn.setAttribute('aria-pressed', _panMode ? 'true' : 'false');
    }

    if (_centerBtn) {
      const c = getCamPos();
      const offCenter = Math.hypot(c.x, c.y) > 12;
      _centerBtn.classList.toggle('off', !offCenter);
      _centerBtn.classList.toggle('amber', offCenter);
    }
  }

  function syncJoyLayoutAndVisibility() {
    if (!_joyZone || !_api) return;
    const show = isBattleActive() && isTouchEnvironment();
    if (show !== _joyVisible) {
      _joyVisible = show;
      _joyZone.classList.toggle('on', show);
      if (!show) resetJoystick();
    }
    if (!show) return;

    const HL = _api.HL || {};
    const HS = _api.HS || { t: 0, r: 0, b: 0, l: 0 };
    const mode = HL.mode || 'desk';
    const lefty = !!(typeof document !== 'undefined' && document.body && document.body.classList.contains('lefty'));
    const hasArty = !!(_api.L && _api.L('arty') > 0);

    // Visual base ring: 56-64 CSS px
    const size = mode === 'land' ? 56 : mode === 'port' ? 60 : 64;
    const sideInset = lefty ? (HS.r || 0) : (HS.l || 0);
    const bottomInset = HS.b || 0;

    let leftOff, bottomOff;
    if (mode === 'port') {
      // Bottom-left safe-area corner (WALLS/HEALTH moved to top-left); mirrored to bottom-right in body.lefty
      leftOff = sideInset + 6;
      bottomOff = bottomInset + 10;
    } else if (mode === 'land') {
      // Bottom-left safe-area corner in landscape; mirrored to bottom-right in body.lefty
      leftOff = sideInset + 6;
      bottomOff = bottomInset + 8;
    } else {
      // Touch tablet / desk mode with touch active: bars are centered, so lower-left corner is open!
      leftOff = sideInset + 12;
      bottomOff = bottomInset + 14 + (hasArty ? 48 : 0);
    }

    const key = `${size}|${Math.round(leftOff)}|${Math.round(bottomOff)}`;
    if (key !== _lastJoyStyleKey) {
      _lastJoyStyleKey = key;
      _joyZone.style.setProperty('--v2-joy-s', size + 'px');
      _joyZone.style.setProperty('--v2-joy-left', Math.round(leftOff) + 'px');
      _joyZone.style.setProperty('--v2-joy-bottom', Math.round(bottomOff) + 'px');
    }
  }

  // ==================== JOYSTICK POINTER HANDLERS ====================
  function applyJoyPointer(clientX, clientY) {
    const dx = clientX - _joyCenterX;
    const dy = clientY - _joyCenterY;
    const dist = Math.hypot(dx, dy);
    const rawNorm = Math.min(1, dist / MAX_TRAVEL);

    if (rawNorm <= DEADZONE || dist < 0.001) {
      _joyX = 0;
      _joyY = 0;
      _joyMag = 0;
    } else {
      const scaled = (rawNorm - DEADZONE) / (1 - DEADZONE);
      _joyX = dx / dist;
      _joyY = dy / dist;
      _joyMag = Math.min(1, Math.max(0, scaled));
    }
    updateJoyVisual();
  }

  function bindJoyEvents() {
    if (!_joyZone) return;

    // Suppress legacy touch synthesis & scrolling strictly inside the joystick zone
    const eatTouch = function (e) {
      _touchSeen = true;
      e.preventDefault();
      e.stopPropagation();
    };
    _joyZone.addEventListener('touchstart', eatTouch, { passive: false });
    _joyZone.addEventListener('touchmove', eatTouch, { passive: false });
    _joyZone.addEventListener('touchend', eatTouch, { passive: false });
    _joyZone.addEventListener('touchcancel', eatTouch, { passive: false });

    // Prevent mouse clicks on the joystick from ever reaching #cv
    const eatMouse = function (e) {
      e.preventDefault();
      e.stopPropagation();
    };
    _joyZone.addEventListener('mousedown', eatMouse);
    _joyZone.addEventListener('mouseup', eatMouse);
    _joyZone.addEventListener('click', eatMouse);

    _joyZone.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'touch') _touchSeen = true;
      e.preventDefault();
      e.stopPropagation();
      if (!isBattleActive()) return;
      if (_joyPointerId !== null) return; // already owned by another finger

      _joyPointerId = e.pointerId;
      if (typeof _joyZone.setPointerCapture === 'function') {
        try { _joyZone.setPointerCapture(e.pointerId); } catch (_) {}
      }

      const rect = (_joyBase || _joyZone).getBoundingClientRect();
      _joyCenterX = rect.left + rect.width * 0.5;
      _joyCenterY = rect.top + rect.height * 0.5;
      applyJoyPointer(e.clientX, e.clientY);
    });

    const onJoyMove = function (e) {
      if (e.pointerId !== _joyPointerId) return;
      e.preventDefault();
      e.stopPropagation();
      if (!isBattleActive()) {
        resetJoystick();
        return;
      }
      applyJoyPointer(e.clientX, e.clientY);
    };

    const onJoyRelease = function (e) {
      if (e.pointerId !== _joyPointerId) return;
      e.preventDefault();
      e.stopPropagation();
      resetJoystick();
    };

    _joyZone.addEventListener('pointermove', onJoyMove);
    _joyZone.addEventListener('pointerup', onJoyRelease);
    _joyZone.addEventListener('pointercancel', onJoyRelease);
    _joyZone.addEventListener('lostpointercapture', onJoyRelease);
    global.addEventListener('pointermove', onJoyMove);
    global.addEventListener('pointerup', onJoyRelease);
    global.addEventListener('pointercancel', onJoyRelease);
  }

  // ==================== BATTLEFIELD POINTER ARBITRATION ====================
  function enterPinch() {
    const it = _bfPointers.values();
    const p0 = it.next().value;
    const p1 = it.next().value;
    if (!p0 || !p1) return;

    const G = _api && _api.G;
    _bfMode = 'PINCH';
    _primaryBfId = null;
    _recentering = false;
    _panVx = 0;
    _panVy = 0;
    if (_api && _api.mouse) _api.mouse.down = false;
    // Cancel uncommitted air drag aim without consuming airArmed / nadeArmed / cm.arm / siloArmed!
    if (G) G.airAim = null;

    const d0 = Math.max(12, Math.hypot(p0.x - p1.x, p0.y - p1.y));
    const midX = (p0.x + p1.x) * 0.5;
    const midY = (p0.y + p1.y) * 0.5;
    _panLastT = performance.now();
    _pinch = {
      id0: p0.id,
      id1: p1.id,
      d0,
      z0: G ? (G.uZoom || 1) : 1,
      midX,
      midY
    };
  }

  function handleBattlefieldTapOrAim(e) {
    const G = _api.G;
    const mouse = _api.mouse;
    const sc = _api.sc || 1;

    // Priority -1: Optional 1-finger Camera Pan mode — pans without shooting or wasting armed powers
    if (_panMode) {
      _bfMode = 'PAN';
      _primaryBfId = e.pointerId;
      _recentering = false;
      _panVx = 0;
      _panVy = 0;
      _panLastX = e.clientX;
      _panLastY = e.clientY;
      _panLastT = performance.now();
      mouse.down = false;
      return;
    }

    _api.toWorld(e);

    // Priority 0: Armed Manual Missile Silo (v2_base_ops.js — uncommitted until release so 2nd finger can pinch safely)
    if ((G.siloArmed || (V2.baseOps && typeof V2.baseOps.isSiloArmed === 'function' && V2.baseOps.isSiloArmed()))) {
      _bfMode = 'ARMED_SILO';
      _primaryBfId = e.pointerId;
      mouse.down = true;
      return;
    }

    // Priority 1: Armed Frag Grenade (uncommitted until release so 2nd finger can pinch safely)
    if (G.nadeArmed) {
      _bfMode = 'ARMED_NADE';
      _primaryBfId = e.pointerId;
      mouse.down = true;
      return;
    }

    // Priority 2: Armed Airstrike (uncommitted drag-to-aim until release)
    if (G.airArmed) {
      _bfMode = 'ARMED_AIR';
      _primaryBfId = e.pointerId;
      G.airAim = { x: mouse.wx, y: mouse.wy };
      mouse.down = true;
      return;
    }

    // Priority 3: Armed Command Power (uncommitted until release so 2nd finger can pinch safely)
    if (G.cm && G.cm.arm) {
      _bfMode = 'ARMED_CMD';
      _primaryBfId = e.pointerId;
      mouse.down = true;
      return;
    }

    // Priority 4: Active Space Laser drag — locks ownership until release!
    if (G.cm && G.cm.lz) {
      _bfMode = 'LASER_DRAG';
      _laserPointerId = e.pointerId;
      _primaryBfId = e.pointerId;
      mouse.down = true;
      return;
    }

    // Priority 5: Normal battlefield interaction (crates, boss weak points, enemy lock/aim)
    _bfMode = 'AIM';
    _primaryBfId = e.pointerId;
    mouse.down = true;

    const crateHitR = Math.max(14, 30 / sc);
    for (let i = 0; i < G.crates.length; i++) {
      const c = G.crates[i];
      if (Math.hypot(c.x - mouse.wx, c.y - mouse.wy) < crateHitR) {
        _api.grabCrate(c);
        return;
      }
    }
    if (_api.tbTap && _api.tbTap(mouse.wx, mouse.wy)) return;
    const t = _api.enemyAt(mouse.wx, mouse.wy, Math.max(24, 36 / sc));
    if (t && G.sold && G.sold[0]) {
      G.sold[0].tgt = t;
      if (_api.cmTapped) _api.cmTapped();
    }
  }

  function bindCanvasArbitration(cv) {
    if (!cv) return;
    cv.style.touchAction = 'none';

    // Suppress native browser gestures & compatibility mouse events from touch on #cv
    const preventTouch = function (e) {
      _touchSeen = true;
      e.preventDefault();
    };
    cv.addEventListener('touchstart', preventTouch, { passive: false });
    cv.addEventListener('touchmove', preventTouch, { passive: false });
    cv.addEventListener('touchend', preventTouch, { passive: false });
    cv.addEventListener('touchcancel', preventTouch, { passive: false });

    cv.addEventListener('pointerdown', function (e) {
      // Let desktop mouse flow through index.html's existing mousedown/mousemove/mouseup
      if (e.pointerType === 'mouse') return;
      _touchSeen = true;

      // Never claim the joystick pointer
      if (e.pointerId === _joyPointerId) return;
      e.preventDefault();

      if (!isBattleActive()) {
        resetBattlefield();
        return;
      }

      try {
        if (typeof cv.setPointerCapture === 'function') cv.setPointerCapture(e.pointerId);
      } catch (_) {}

      _bfPointers.set(e.pointerId, {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        startX: e.clientX,
        startY: e.clientY
      });

      // Space Laser drag locks ownership until release: additional fingers cannot hijack to pinch
      if (_bfMode === 'LASER_DRAG' && _laserPointerId !== null) {
        return;
      }

      if (_bfPointers.size === 1) {
        if (_bfMode === 'PINCH_DRAIN') {
          _bfMode = 'IDLE';
        }
        handleBattlefieldTapOrAim(e);
      } else if (_bfPointers.size >= 2) {
        // Second battlefield touch converts uncommitted tap/aim/armed-power into pinch-to-zoom
        if (_bfMode !== 'PINCH') {
          enterPinch();
        }
      }
    });

    const onBfMove = function (e) {
      if (e.pointerType === 'mouse') return;
      if (e.pointerId === _joyPointerId) return;
      const rec = _bfPointers.get(e.pointerId);
      if (!rec) return;

      e.preventDefault();
      rec.x = e.clientX;
      rec.y = e.clientY;

      if (!isBattleActive()) {
        resetBattlefield();
        return;
      }

      if (_bfMode === 'PINCH' && _pinch) {
        const p0 = _bfPointers.get(_pinch.id0);
        const p1 = _bfPointers.get(_pinch.id1);
        if (p0 && p1) {
          const d = Math.hypot(p0.x - p1.x, p0.y - p1.y);
          if (d > 4 && _pinch.d0 > 0) {
            _api.setZoom(_pinch.z0 * (d / _pinch.d0));
          }
          // Simultaneous 2-finger midpoint pan with inertia sampling
          const midX = (p0.x + p1.x) * 0.5;
          const midY = (p0.y + p1.y) * 0.5;
          const dmx = midX - _pinch.midX;
          const dmy = midY - _pinch.midY;
          if (Math.abs(dmx) > 0.01 || Math.abs(dmy) > 0.01) {
            const sc = _api.sc || 1;
            const dxW = -dmx / sc;
            const dyW = -dmy / sc;
            const now = performance.now();
            applyPanWorld(dxW, dyW);
            samplePanVelocity(dxW, dyW, now);
            _panLastT = now;
            _pinch.midX = midX;
            _pinch.midY = midY;
          }
        }
        return;
      }

      if (_bfMode === 'PAN' && e.pointerId === _primaryBfId) {
        const dmx = e.clientX - _panLastX;
        const dmy = e.clientY - _panLastY;
        if (Math.abs(dmx) > 0.01 || Math.abs(dmy) > 0.01) {
          const sc = _api.sc || 1;
          const dxW = -dmx / sc;
          const dyW = -dmy / sc;
          const now = performance.now();
          applyPanWorld(dxW, dyW);
          samplePanVelocity(dxW, dyW, now);
          _panLastX = e.clientX;
          _panLastY = e.clientY;
          _panLastT = now;
        }
        return;
      }

      if (e.pointerId === _primaryBfId) {
        _api.toWorld(e);
      }
    };

    const onBfEnd = function (e) {
      if (e.pointerType === 'mouse') return;
      if (e.pointerId === _joyPointerId) return;
      if (!_bfPointers.has(e.pointerId)) return;

      const isCancel = e.type === 'pointercancel';
      const rec = _bfPointers.get(e.pointerId);
      if (!isCancel && rec) {
        rec.x = e.clientX;
        rec.y = e.clientY;
      }
      _bfPointers.delete(e.pointerId);

      if (typeof cv.releasePointerCapture === 'function') {
        try {
          if (cv.hasPointerCapture && cv.hasPointerCapture(e.pointerId)) {
            cv.releasePointerCapture(e.pointerId);
          }
        } catch (_) {}
      }

      const G = _api && _api.G;
      const mouse = _api && _api.mouse;

      if (isCancel) {
        // Never commit an armed power on pointercancel
        if (mouse) mouse.down = false;
        if (G) G.airAim = null;
        if (e.pointerId === _laserPointerId) _laserPointerId = null;
        if (e.pointerId === _primaryBfId) _primaryBfId = null;
        _pinch = null;
        _bfMode = _bfPointers.size > 0 ? 'PINCH_DRAIN' : 'IDLE';
        return;
      }

      if (_bfMode === 'PINCH' || _bfMode === 'PINCH_DRAIN') {
        if (mouse) mouse.down = false;
        if (G) G.airAim = null;
        _pinch = null;
        _bfMode = _bfPointers.size > 0 ? 'PINCH_DRAIN' : 'IDLE';
        return;
      }

      if (_bfMode === 'LASER_DRAG') {
        if (e.pointerId === _laserPointerId) {
          _laserPointerId = null;
          _primaryBfId = null;
          if (mouse) mouse.down = false;
          _bfMode = _bfPointers.size > 0 ? 'PINCH_DRAIN' : 'IDLE';
        }
        return;
      }

      if (_bfMode === 'PAN') {
        if (e.pointerId === _primaryBfId) {
          _primaryBfId = null;
          _bfMode = _bfPointers.size > 0 ? 'PINCH_DRAIN' : 'IDLE';
          if (mouse) mouse.down = false;
        }
        return;
      }

      if (e.pointerId === _primaryBfId) {
        const mode = _bfMode;
        _primaryBfId = null;
        _bfMode = _bfPointers.size > 0 ? 'PINCH_DRAIN' : 'IDLE';
        if (mouse) mouse.down = false;

        if (isBattleActive() && G) {
          _api.toWorld(e);
          if (mode === 'ARMED_SILO') {
            if (V2.baseOps && typeof V2.baseOps.confirmSiloTap === 'function') {
              V2.baseOps.confirmSiloTap(mouse.wx, mouse.wy);
            } else if (V2.baseOps && typeof V2.baseOps.fireSiloAt === 'function') {
              V2.baseOps.fireSiloAt(mouse.wx, mouse.wy);
            }
          } else if (mode === 'ARMED_NADE') {
            if (_api.nadeRelease) _api.nadeRelease();
          } else if (mode === 'ARMED_AIR') {
            if (_api.airRelease) _api.airRelease();
          } else if (mode === 'ARMED_CMD') {
            if (G.cm && G.cm.arm && _api.cmTap) {
              _api.cmTap(mouse.wx, mouse.wy);
            }
          }
        } else if (G) {
          G.airAim = null;
        }
      }
    };

    cv.addEventListener('pointermove', onBfMove);
    cv.addEventListener('pointerup', onBfEnd);
    cv.addEventListener('pointercancel', onBfEnd);
    global.addEventListener('pointermove', onBfMove);
    global.addEventListener('pointerup', onBfEnd);
    global.addEventListener('pointercancel', onBfEnd);

    // Desktop Mouse Panning: Right-drag, Middle-drag, Shift + Left-drag, or Left-drag when PAN mode is active.
    // Capture phase intercepts cleanly before index.html/baseOps mousedown so panning NEVER shoots or wastes powers.
    cv.addEventListener('mousedown', function (e) {
      if (!isBattleActive()) return;
      const isPan = (e.button === 2) || (e.button === 1) || (e.button === 0 && (e.shiftKey || _panMode));
      if (!isPan) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      _mousePanActive = true;
      _mousePanBtn = e.button;
      _recentering = false;
      _panVx = 0;
      _panVy = 0;
      _panLastX = e.clientX;
      _panLastY = e.clientY;
      _panLastT = performance.now();
      if (_api && _api.mouse) _api.mouse.down = false;
      if (typeof document !== 'undefined' && document.body) {
        document.body.classList.add('v2-panning');
      }
    }, true);

    global.addEventListener('mousemove', function (e) {
      if (!_mousePanActive) return;
      if (!isBattleActive()) {
        _mousePanActive = false;
        _mousePanBtn = -1;
        if (typeof document !== 'undefined' && document.body) document.body.classList.remove('v2-panning');
        return;
      }
      e.preventDefault();
      const dmx = e.clientX - _panLastX;
      const dmy = e.clientY - _panLastY;
      if (Math.abs(dmx) > 0.01 || Math.abs(dmy) > 0.01) {
        const sc = _api.sc || 1;
        const dxW = -dmx / sc;
        const dyW = -dmy / sc;
        const now = performance.now();
        applyPanWorld(dxW, dyW);
        samplePanVelocity(dxW, dyW, now);
        _panLastX = e.clientX;
        _panLastY = e.clientY;
        _panLastT = now;
      }
    });

    global.addEventListener('contextmenu', function (e) {
      if (_mousePanActive) e.preventDefault();
    }, true);

    global.addEventListener('mouseup', function (e) {
      if (!_mousePanActive) return;
      if (_mousePanBtn !== -1 && e.button !== _mousePanBtn) return;
      _mousePanActive = false;
      _mousePanBtn = -1;
      if (typeof document !== 'undefined' && document.body) {
        document.body.classList.remove('v2-panning');
      }
      if (_api && _api.mouse) _api.mouse.down = false;
    });
  }

  // ==================== DESKTOP KEYBOARD (WASD + ARROWS + CAMERA HOTKEYS) ====================
  function bindKeyboard() {
    // Capture-phase Escape cancels active 1-finger PAN mode before index.html pauses the run
    global.addEventListener('keydown', function (e) {
      if (e.code !== 'Escape' || !_panMode) return;
      if (isTypingTarget(document.activeElement) || isTypingTarget(e.target)) return;
      if (!isBattleActive()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setPanMode(false);
    }, true);

    global.addEventListener('keydown', function (e) {
      // Do not hijack typing or modals or menus
      if (isTypingTarget(document.activeElement) || isTypingTarget(e.target)) return;
      if (!isBattleActive()) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      // KeyC / Home: smoothly recenter battlefield camera to (0, 0)
      if ((e.code === 'KeyC' || e.code === 'Home') && !e.repeat) {
        e.preventDefault();
        recenterCam(false);
        return;
      }

      if (!MOVE_CODES[e.code]) return;

      if (e.code.startsWith('Arrow')) {
        e.preventDefault();
      }
      if (!_heldKeys.has(e.code)) {
        _heldKeys.add(e.code);
        recomputeKeyVec();
      }
    });

    global.addEventListener('keyup', function (e) {
      if (!MOVE_CODES[e.code]) return;
      if (_heldKeys.delete(e.code)) {
        recomputeKeyVec();
      }
    });

    global.addEventListener('blur', resetAll);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) resetAll();
    });
  }

  // ==================== PUBLIC MODULE CONTRACT ====================
  const InputAPI = {
    getMove() {
      if (!isBattleActive()) {
        return { x: 0, y: 0, mag: 0, active: false, source: 'none' };
      }
      if (_joyPointerId !== null && _joyMag > 0) {
        return { x: _joyX, y: _joyY, mag: _joyMag, active: true, source: 'joy' };
      }
      if (_keyX !== 0 || _keyY !== 0) {
        return { x: _keyX, y: _keyY, mag: 1, active: true, source: 'keys' };
      }
      return { x: 0, y: 0, mag: 0, active: false, source: 'none' };
    },

    reset: resetAll,
    resetJoystick,
    resetBattlefield,

    setShowJoystick(forceBool) {
      _forceShowJoy = forceBool === null || forceBool === undefined ? null : !!forceBool;
      syncJoyLayoutAndVisibility();
    },

    panCam: applyPanWorld,
    setCam: applySetCam,
    recenterCam,
    setPanMode,
    getPanMode() { return _panMode; },

    get state() {
      const c = getCamPos();
      return {
        joyPointerId: _joyPointerId,
        joyX: _joyX,
        joyY: _joyY,
        joyMag: _joyMag,
        joyActive: _joyPointerId !== null,
        joyVisible: _joyVisible,
        heldKeys: Array.from(_heldKeys),
        keyX: _keyX,
        keyY: _keyY,
        bfMode: _bfMode,
        bfPointerCount: _bfPointers.size,
        primaryBfId: _primaryBfId,
        laserPointerId: _laserPointerId,
        pinchActive: _bfMode === 'PINCH',
        panMode: _panMode,
        mousePanActive: _mousePanActive,
        recentering: _recentering,
        camX: c.x,
        camY: c.y,
        camVisible: _camVisible,
        inputOwnsTouch: !!V2.inputOwnsTouch
      };
    }
  };

  V2.input = InputAPI;

  // ==================== HOOK WIRING ====================
  V2.on('boot', function (api) {
    if (_booted) return;
    _booted = true;
    _api = api;
    V2.inputOwnsTouch = true;
    ensureJoyDom();
    bindCanvasArbitration(api.cv);
    bindKeyboard();
    syncJoyLayoutAndVisibility();
    syncCamUi();
  }, -20);

  V2.on('startRun', function () {
    resetAll();
    setPanMode(false);
    recenterCam(true);
    ensureJoyDom();
    syncJoyLayoutAndVisibility();
    syncCamUi();
  }, -20);

  V2.on('endRun', function () {
    resetAll();
    setPanMode(false);
    recenterCam(true);
    syncJoyLayoutAndVisibility();
    syncCamUi();
  }, -20);

  V2.on('pause', function () {
    resetAll();
    syncJoyLayoutAndVisibility();
    syncCamUi();
  }, -20);

  V2.on('bgPause', function () {
    resetAll();
    syncJoyLayoutAndVisibility();
    syncCamUi();
  }, -20);

  V2.on('resize', function () {
    _lastJoyStyleKey = '';
    _lastCamStyleKey = '';
    syncJoyLayoutAndVisibility();
    syncCamUi();
  });

  V2.on('preUpdate', function () {
    // Auto-clear if perk selection or modal interrupted live play
    if (!isBattleActive()) {
      if (_joyPointerId !== null || _heldKeys.size || _bfPointers.size || _mousePanActive) {
        resetAll();
      }
      return;
    }
    // If Space Laser expired mid-drag, release laser lock cleanly
    const G = _api && _api.G;
    if (_bfMode === 'LASER_DRAG' && !(G && G.cm && G.cm.lz)) {
      _laserPointerId = null;
      _bfMode = _primaryBfId !== null ? 'AIM' : 'IDLE';
    }
  }, -20);

  V2.on('drawHud', function () {
    stepCameraMotion(performance.now());
    syncJoyLayoutAndVisibility();
    syncCamUi();
  }, 10);
})(typeof window !== 'undefined' ? window : globalThis);
