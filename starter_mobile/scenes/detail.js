// Detail Scene (scenes/detail.js)
// - Full multi-finger SPH viscoelastic kneading + Voronoi crust fracture + Re-Dip glaze restore
// - Real-device safe dy.onTouchStart coordinate resolution (screenX/screenY fallback guaranteed by Krypton)

export function createDetailScene(ctxApp) {
  const fingers = new Map();
  let pressedBtn = null;
  let boundDyCleanups = [];

  function clearAllTouches() {
    fingers.clear();
    pressedBtn = null;
    ctxApp.renderer.setFingers([]);
  }

  function unbindDyTouch() {
    for (let i = 0; i < boundDyCleanups.length; i++) {
      try { boundDyCleanups[i](); } catch (_) {}
    }
    boundDyCleanups = [];
  }

  function bindDyTouchIfAvailable() {
    unbindDyTouch();
    const g = (typeof globalThis !== 'undefined') ? globalThis : window;
    const hostDy = g.dy;
    if (!hostDy || typeof hostDy.onTouchStart !== 'function') return;

    const toNorm = (t) => {
      const w = Math.max(1, window.innerWidth);
      const h = Math.max(1, window.innerHeight);
      const cx = t.clientX !== undefined ? t.clientX : (t.pageX !== undefined ? t.pageX : (t.screenX || 0));
      const cy = t.clientY !== undefined ? t.clientY : (t.pageY !== undefined ? t.pageY : (t.screenY || 0));
      return { x: cx, y: cy, uv: { x: Math.min(1, Math.max(0, cx / w)), y: Math.min(1, Math.max(0, cy / h)) } };
    };

    const onStart = (e) => {
      const list = (e && e.changedTouches) || (e && e.touches) || [];
      for (let i = 0; i < list.length; i++) {
        const t = list[i];
        const id = 'dy_' + (t.identifier !== undefined ? t.identifier : i);
        if (fingers.has(id)) continue;
        const { x, y, uv } = toNorm(t);
        handlePointerDown(id, uv, x, y, x, y);
      }
    };
    const onMove = (e) => {
      const list = (e && e.changedTouches) || (e && e.touches) || [];
      for (let i = 0; i < list.length; i++) {
        const t = list[i];
        const id = 'dy_' + (t.identifier !== undefined ? t.identifier : i);
        if (!fingers.has(id)) continue;
        const { x, y, uv } = toNorm(t);
        handlePointerMove(id, uv, x, y);
      }
    };
    const onEnd = (e) => {
      const list = (e && e.changedTouches) || [];
      for (let i = 0; i < list.length; i++) {
        const t = list[i];
        const id = 'dy_' + (t.identifier !== undefined ? t.identifier : i);
        const { x, y } = toNorm(t);
        handlePointerUp(id, x, y, false);
      }
      if (e && e.touches && e.touches.length === 0) clearAllTouches();
    };

    hostDy.onTouchStart(onStart);
    hostDy.onTouchMove(onMove);
    hostDy.onTouchEnd(onEnd);
    if (typeof hostDy.onTouchCancel === 'function') hostDy.onTouchCancel(onEnd);

    boundDyCleanups.push(() => {
      if (typeof hostDy.offTouchStart === 'function') hostDy.offTouchStart(onStart);
      if (typeof hostDy.offTouchMove === 'function') hostDy.offTouchMove(onMove);
      if (typeof hostDy.offTouchEnd === 'function') hostDy.offTouchEnd(onEnd);
      if (typeof hostDy.offTouchCancel === 'function') hostDy.offTouchCancel(onEnd);
    });
  }

  function mount() {
    clearAllTouches();
    ctxApp.loadSkuIndex(0);
    ctxApp.renderer.fx.reset();
    bindDyTouchIfAvailable();
    ctxApp.refreshHud();
  }

  function unmount() {
    unbindDyTouch();
    clearAllTouches();
  }

  function cancel() {
    clearAllTouches();
  }

  function triggerReDip() {
    clearAllTouches();
    ctxApp.audio.onReDip();
    ctxApp.renderer.fx.triggerReDip(() => {
      ctxApp.loadSkuIndex(0);
    });
    ctxApp.refreshHud();
  }

  function handlePointerDown(id, uv, x, y, clientX, clientY) {
    if (x > window.innerWidth - 44) return;
    ctxApp.audio.wake();
    const hitBtn = ctxApp.hud.hitTest(x, y);
    if (hitBtn) {
      pressedBtn = hitBtn.id;
      ctxApp.refreshHud();
      return;
    }
    if (!ctxApp.hud.isInteractivePoint(x, y)) return;

    const screenU = uv.x;
    const screenV = 1 - uv.y;
    const p = ctxApp.renderer.screenUvToPouch(screenU, screenV);

    fingers.set(id, {
      id,
      x: p.x,
      y: p.y,
      vx: 0,
      vy: 0,
      screenU,
      screenV,
      lastClientX: clientX,
      lastClientY: clientY,
      pressure: 1.0,
    });

    const sku = ctxApp.getCurrentSku();
    if (p.inside) {
      const newlyBroken = ctxApp.crust.fractureAt(p.x, p.y, sku.impactRadius || 0.28, ctxApp.solver);
      if (newlyBroken > 0) {
        ctxApp.solver.unlockClay();
        ctxApp.audio.onCrack(2);
      } else {
        ctxApp.solver.unlockClay();
        ctxApp.audio.onCrack(1);
      }
    }
  }

  function handlePointerMove(id, uv, clientX, clientY) {
    if (pressedBtn) return;
    const f = fingers.get(id);
    if (!f) return;

    const screenU = uv.x;
    const screenV = 1 - uv.y;
    const p = ctxApp.renderer.screenUvToPouch(screenU, screenV);
    const dxP = p.x - f.x;
    const dyP = p.y - f.y;
    const distPx = Math.hypot(clientX - f.lastClientX, clientY - f.lastClientY);

    f.lastClientX = clientX;
    f.lastClientY = clientY;
    f.vx = Math.max(-5.2, Math.min(5.2, dxP * 44));
    f.vy = Math.max(-5.2, Math.min(5.2, dyP * 44));
    f.x = Math.max(-0.92, Math.min(0.92, p.x));
    f.y = Math.max(-0.92, Math.min(0.92, p.y));
    f.screenU = screenU;
    f.screenV = screenV;

    ctxApp.audio.onKneadMove(distPx, Math.min(1, distPx / 26));
  }

  function handlePointerUp(id, x, y, isCancel) {
    if (pressedBtn) {
      const btnId = pressedBtn;
      pressedBtn = null;
      const hitBtn = ctxApp.hud.hitTest(x, y);
      if (!isCancel && hitBtn?.id === btnId && btnId === 'redip') {
        triggerReDip();
      } else {
        ctxApp.refreshHud();
      }
      return;
    }
    fingers.delete(id);
  }

  function onPointer(type, uv, x, y, event) {
    const id = 'p_' + (event.pointerId !== undefined ? event.pointerId : 0);
    if (type === 'pointerdown') {
      if (boundDyCleanups.length > 0 && event.pointerType === 'touch') return null;
      handlePointerDown(id, uv, x, y, event.clientX, event.clientY);
      return null;
    }
    if (type === 'pointermove') {
      if (boundDyCleanups.length > 0 && event.pointerType === 'touch') return null;
      handlePointerMove(id, uv, event.clientX, event.clientY);
      return null;
    }
    if (type === 'pointerup' || type === 'pointercancel') {
      if (boundDyCleanups.length > 0 && event.pointerType === 'touch') return null;
      handlePointerUp(id, x, y, type === 'pointercancel');
    }
    return null;
  }

  function update(dt) {
    const activeFingers = [];
    for (const f of fingers.values()) {
      f.vx *= 0.85;
      f.vy *= 0.85;
      activeFingers.push(f);
    }
    ctxApp.renderer.setFingers(activeFingers);
    ctxApp.solver.step(dt, activeFingers, 'hand');
    ctxApp.crust.sync(dt, ctxApp.solver, activeFingers);
    ctxApp.renderer.fx.update(dt);
    ctxApp.refreshHud();
  }

  function getHudState() {
    return {
      sku: ctxApp.getCurrentSku(),
      pressedBtn,
    };
  }

  return { mount, unmount, cancel, onPointer, update, getHudState };
}
