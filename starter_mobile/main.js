/// <reference path="./.dy/dy.d.ts" />
// DouBridge 2.5D Squishy Starter Entry (main.js)
// Feed -> Native Platform Detail Button (customDetailEntryButton: false) -> Detail Multi-Touch Kneading

import { pointerToCanvasUV } from './pointer-coordinates.js';
import { SKUS } from './shared/skus.js';
import { createViscoSolver } from './shared/visco_particles.js';
import { createVoronoiCrust } from './shared/voronoi_crust.js';
import { createPouchRenderer } from './shared/pouch_renderer.js';
import { createGranularAsmr } from './shared/granular_asmr.js';
import { createHudManager } from './shared/hud_canvas.js';
import { createFeedScene } from './scenes/feed.js';

const ready = dy.deferFeedReady();
if (typeof dy.setPreferredFramesPerSecond === 'function') dy.setPreferredFramesPerSecond(60);

const canvas = document.getElementById('stage');
const solver = createViscoSolver();
const crust = createVoronoiCrust();
const audio = createGranularAsmr();
const hud = createHudManager();
const renderer = createPouchRenderer(canvas, solver);

let active = null;
let activeName = '';
let currentSkuIdx = 0;
let wanted = '';
let detail = null;
let detailRequest = null;
let loadFailed = false;
let paused = true;
let readySent = false;
let detailPreloaded = false;
let snapshot = null;
let safeAreaSub = null;
let frameId = null;
let last = performance.now();

function getCurrentSku() {
  return SKUS[currentSkuIdx] || SKUS[0];
}

function loadSkuIndex(idx) {
  currentSkuIdx = ((idx % SKUS.length) + SKUS.length) % SKUS.length;
  const sku = getCurrentSku();
  solver.spawn(sku);
  const crustGeo = crust.buildForSku(sku, solver);
  renderer.applySku(sku, crustGeo);
  renderer.setBagLabelTexture(hud.renderBagLabel(sku));
}

function refreshHud() {
  if (paused || !active) return;
  hud.draw(active.getHudState());
  renderer.setHudTexture(hud.hudTex);
}

const ctxApp = {
  solver,
  crust,
  renderer,
  audio,
  hud,
  getCurrentSku,
  loadSkuIndex,
  refreshHud,
};

const feed = createFeedScene(ctxApp);
loadSkuIndex(0);

function loadDetailModule() {
  return import('./scenes/detail.js');
}

function prefetchDetailIfFeed() {
  if (detailPreloaded || paused || activeName !== 'feed' || wanted !== 'feed') return;
  detailPreloaded = true;
  loadDetailModule().catch(() => { detailPreloaded = false; });
}

function unmountActive() {
  if (!active) return;
  const prev = active;
  prev.cancel?.();
  prev.unmount?.();
  if (prev === detail && typeof dy !== 'undefined') {
    dy.disposePlatform?.({ sceneOnly: true });
  }
  active = null;
  activeName = '';
}

function mountScene(sceneObj) {
  if (active === sceneObj) return;
  unmountActive();
  active = sceneObj;
  activeName = wanted;
  active.mount?.();
  refreshHud();
}

function syncScene() {
  if (wanted === 'feed') {
    mountScene(feed);
    return;
  }
  if (detail) {
    mountScene(detail);
    return;
  }
  if (active && activeName !== wanted) unmountActive();
  if (detail || detailRequest || loadFailed) return;
  detailRequest = loadDetailModule()
    .then((mod) => mod.createDetailScene(ctxApp))
    .then((sceneObj) => { detail = sceneObj; })
    .catch((err) => {
      console.warn('[DouBridgeStarter] detail load failed', err);
      loadFailed = wanted === 'detail';
    })
    .finally(() => {
      detailRequest = null;
      if (wanted === 'detail' && detail) syncScene();
    });
}

function layout(deferHud = false) {
  active?.cancel?.();
  const w = Math.max(1, window.innerWidth);
  const h = Math.max(1, window.innerHeight);
  renderer.setSize(w, h);
  const { texChanged, hudTex } = hud.resize(w, h, snapshot, wanted || 'feed');
  if (texChanged) renderer.setHudTexture(hudTex);
  if (!deferHud) refreshHud();
}

for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
  canvas.addEventListener(type, (event) => {
    if (paused) return;
    if (wanted === 'detail' && loadFailed && type === 'pointerup') {
      loadFailed = false;
      syncScene();
      return;
    }
    if (!active || activeName !== wanted) return;
    const uv = pointerToCanvasUV(event, canvas);
    if (!uv) return;
    const x = uv.x * window.innerWidth;
    const y = uv.y * window.innerHeight;
    active.onPointer(type, uv, x, y, event);
  });
}

safeAreaSub = dy.watchSafeArea((next) => {
  snapshot = next;
  if (wanted) layout(false);
});

dy.onLifecycleChange((st) => {
  const wasPaused = paused;
  paused = !st.visible;
  const next = st.scene ?? 'feed';
  const sceneChanged = next !== wanted;
  if (sceneChanged) {
    wanted = next;
    loadFailed = false;
  }
  if (paused) {
    active?.cancel?.();
    audio.pause();
    if (frameId !== null) { cancelAnimationFrame(frameId); frameId = null; }
    return;
  }
  audio.resume();
  if (wasPaused) last = performance.now();
  if (sceneChanged || activeName !== wanted) {
    layout(true);
    syncScene();
  } else if (wasPaused) {
    refreshHud();
  }
  if (readySent && st.type === 'show') setTimeout(prefetchDetailIfFeed, 0);
  scheduleFrame();
});

window.addEventListener('resize', () => {
  if (!safeAreaSub?.supportsChanges) snapshot = dy.refreshSafeArea?.() || snapshot;
  if (wanted) layout(false);
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) audio.pause();
  else if (!paused) { last = performance.now(); audio.resume(); }
});

async function loadFont() {
  const path = 'fonts/NotoSansSC-Subset.ttf';
  let family = dy.loadFont?.(path);
  if (!family && typeof FontFace === 'function' && document.fonts) {
    const face = await new FontFace('StarterUI', 'url(' + path + ')').load();
    document.fonts.add(face);
    family = face.family;
  }
  if (family) {
    hud.setFont(JSON.stringify(family) + ', sans-serif');
    renderer.setBagLabelTexture(hud.renderBagLabel(getCurrentSku()));
    refreshHud();
  }
}

function scheduleFrame() {
  if (!paused && frameId === null) frameId = requestAnimationFrame(frame);
}

function frame(now) {
  frameId = null;
  if (paused) return;
  const dt = Math.min(0.033, Math.max(0, (now - last) / 1000));
  last = now;
  active?.update?.(dt);
  renderer.render();
  if (!readySent && active && activeName === wanted) {
    readySent = true;
    ready();
    setTimeout(() => {
      loadFont().catch(() => {});
      prefetchDetailIfFeed();
    }, 0);
  }
  scheduleFrame();
}

let disposed = false;
function dispose() {
  if (disposed) return;
  disposed = true;
  if (frameId !== null) { cancelAnimationFrame(frameId); frameId = null; }
  paused = true;
  audio.pause();
  unmountActive();
  safeAreaSub?.stop?.();
  renderer.dispose();
}

window.addEventListener('pagehide', dispose);
window.addEventListener('beforeunload', dispose);
