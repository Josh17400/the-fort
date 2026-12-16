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
  // Modes: 'IDLE' | 'AIM' | 'LASER_DRAG' | 'ARMED_NADE' | 'ARMED_AIR' | 'ARMED_CMD' | 'PINCH' | 'PINCH_DRAIN'
  const _bfPointers = new Map();
  let _bfMode = 'IDLE';
  let _primaryBfId = null;
  let _laserPointerId = null;
  let _pinch = null;            // { id0, id1, d0, z0 }

  // Cached layout values to avoid redundant DOM writes
  let _lastJoyStyleKey = '';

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
    if (_api) {
      if (_api.mouse) _api.mouse.down = false;
      if (_api.G) _api.G.airAim = null;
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
  left:calc(var(--v2-joy-x, 12px) - 24px);
  bottom:calc(var(--v2-joy-b, 108px) - 24px);
}
#hud #v2JoyZone.on{display:flex}
body.lefty #hud #v2JoyZone{
  left:auto;
  right:calc(var(--v2-joy-x, 12px) - 24px);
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
    const G = _api.G;
    const mode = HL.mode || 'desk';
    const lefty = !!(typeof document !== 'undefined' && document.body && document.body.classList.contains('lefty'));
    const hasWalls = !!(G && G.wallMax > 0);
    const hasArty = !!(_api.L && _api.L('arty') > 0);

    // Visual base ring: 56-64 CSS px
    const size = mode === 'land' ? 56 : mode === 'port' ? 60 : 64;
    const bh = mode === 'desk' ? (hasWalls ? 68 : 40) : (hasWalls ? 76 : 42);
    const sideInset = lefty ? (HS.r || 0) : (HS.l || 0);
    const bottomInset = HS.b || 0;

    let xOff, bOff;
    if (mode === 'port') {
      // Lower-left (or lower-right in lefty) above the health/walls bars + optional artillery bar
      xOff = sideInset + 16;
      bOff = bottomInset + 12 + bh + (hasArty ? 50 : 14);
    } else if (mode === 'land') {
      // Compact landscape: sit just above bars, or shift beside the 132px artillery chip so it stays low
      if (hasArty) {
        xOff = sideInset + 10 + 144;
        bOff = bottomInset + 10 + bh + 8;
      } else {
        xOff = sideInset + 18;
        bOff = bottomInset + 10 + bh + 12;
      }
    } else {
      // Touch tablet / desk mode with touch active: bars are centered, so lower-left corner is open!
      xOff = sideInset + 24;
      bOff = bottomInset + 24 + (hasArty ? 48 : 0);
    }

    const key = `${size}|${Math.round(xOff)}|${Math.round(bOff)}`;
    if (key !== _lastJoyStyleKey) {
      _lastJoyStyleKey = key;
      _joyZone.style.setProperty('--v2-joy-s', size + 'px');
      _joyZone.style.setProperty('--v2-joy-x', Math.round(xOff) + 'px');
      _joyZone.style.setProperty('--v2-joy-b', Math.round(bOff) + 'px');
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
    if (_api && _api.mouse) _api.mouse.down = false;
    // Cancel uncommitted air drag aim without consuming airArmed / nadeArmed / cm.arm!
    if (G) G.airAim = null;

    const d0 = Math.max(12, Math.hypot(p0.x - p1.x, p0.y - p1.y));
    _pinch = {
      id0: p0.id,
      id1: p1.id,
      d0,
      z0: G ? (G.uZoom || 1) : 1
    };
  }

  function handleBattlefieldTapOrAim(e) {
    const G = _api.G;
    const mouse = _api.mouse;
    const sc = _api.sc || 1;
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
  }

  // ==================== DESKTOP KEYBOARD (WASD + ARROWS) ====================
  function bindKeyboard() {
    global.addEventListener('keydown', function (e) {
      if (!MOVE_CODES[e.code]) return;
      // Do not hijack typing or modals or menus
      if (isTypingTarget(document.activeElement) || isTypingTarget(e.target)) return;
      if (!isBattleActive()) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;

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

    get state() {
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
  }, -20);

  V2.on('startRun', function () {
    resetAll();
    ensureJoyDom();
    syncJoyLayoutAndVisibility();
  }, -20);

  V2.on('endRun', function () {
    resetAll();
    syncJoyLayoutAndVisibility();
  }, -20);

  V2.on('pause', function () {
    resetAll();
    syncJoyLayoutAndVisibility();
  }, -20);

  V2.on('bgPause', function () {
    resetAll();
    syncJoyLayoutAndVisibility();
  }, -20);

  V2.on('resize', function () {
    _lastJoyStyleKey = '';
    syncJoyLayoutAndVisibility();
  });

  V2.on('preUpdate', function () {
    // Auto-clear if perk selection or modal interrupted live play
    if (!isBattleActive()) {
      if (_joyPointerId !== null || _heldKeys.size || _bfPointers.size) {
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
    syncJoyLayoutAndVisibility();
  }, 10);
})(typeof window !== 'undefined' ? window : globalThis);
