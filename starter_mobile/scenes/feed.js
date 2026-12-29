// Feed Scene (scenes/feed.js)
// - Pure single-tap ASMR preview (strictly obeys DouBridge Feed contract: no drag/long-press/combo required)
// - Uses native platform entry button (openplay.json customDetailEntryButton: false), ZERO dy.enterDetail() calls!

const TAP_SLOP = 22;
const TAP_TIME = 750;

export function createFeedScene(ctxApp) {
  let press = null;
  let tapStage = 0;
  let lastTapWallMs = 0;

  function mount() {
    press = null;
    tapStage = 0;
    lastTapWallMs = 0;
    ctxApp.loadSkuIndex(0);
    ctxApp.renderer.fx.reset();
    ctxApp.renderer.setFingers([]);
    ctxApp.refreshHud();
  }

  function unmount() {
    press = null;
    ctxApp.renderer.setFingers([]);
  }

  function cancel() {
    press = null;
  }

  function triggerTapAt(uv) {
    const nowMs = Date.now();
    if (nowMs - lastTapWallMs < 60) return;
    lastTapWallMs = nowMs;

    ctxApp.audio.wake();
    const screenU = uv.x;
    const screenV = 1 - uv.y;
    const p = ctxApp.renderer.screenUvToPouch(screenU, screenV);
    const sku = ctxApp.getCurrentSku();

    tapStage += 1;
    if (p.inside) {
      const impactR = tapStage === 2 ? (sku.impactRadius || 0.28) * 1.25 : (sku.impactRadius || 0.28);
      ctxApp.crust.fractureAt(p.x, p.y, impactR, ctxApp.solver);
      ctxApp.solver.unlockClay();
      ctxApp.solver.addImpulse(p.x, p.y, 0.36, tapStage === 2 ? 2.6 : 2.0);
    }
    ctxApp.audio.onCrack(tapStage);
    ctxApp.refreshHud();
  }

  function onPointer(type, uv, x, y, event) {
    if (type === 'pointerdown') {
      ctxApp.audio.wake();
      if (!ctxApp.hud.isInteractivePoint(x, y)) return null;
      press = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        time: event.timeStamp,
        moved: false,
      };
      return null;
    }

    if (type === 'pointermove') {
      if (!press || event.pointerId !== press.id) return null;
      if (!press.moved && Math.hypot(event.clientX - press.x, event.clientY - press.y) > TAP_SLOP) {
        press.moved = true;
      }
      return null;
    }

    if (type === 'pointerup' || type === 'pointercancel') {
      if (!press || event.pointerId !== press.id) return null;
      const cur = press;
      press = null;
      if (type === 'pointercancel' || cur.moved || event.timeStamp - cur.time > TAP_TIME) {
        return null;
      }
      if (ctxApp.hud.isInteractivePoint(x, y)) {
        triggerTapAt(uv);
      }
    }
    return null;
  }

  function update(dt) {
    ctxApp.solver.step(dt, [], 'hand');
    ctxApp.crust.sync(dt, ctxApp.solver, []);
    ctxApp.renderer.fx.update(dt);
    ctxApp.refreshHud();
  }

  function getHudState() {
    return {
      sku: ctxApp.getCurrentSku(),
      feedTapStage: tapStage,
    };
  }

  return { mount, unmount, cancel, onPointer, update, getHudState };
}
