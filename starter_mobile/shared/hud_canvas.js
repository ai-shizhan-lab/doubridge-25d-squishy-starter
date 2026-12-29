// Minimalist Open-Source HUD Manager
// - Feed: Clean top title + lightweight hint pill (zero self-drawn CTA, uses native Douyin detail button!)
// - Detail: Clean top title + single bottom pill button ([重淋脆壳])

import * as THREE from 'three';
import {
  centeredBand,
  drawFittedText,
  isPointInteractive,
  placeCenteredHitbox,
  resolveSafeRegions,
} from '../safe-layout.js';

function drawRoundRect(ctx, x, y, w, h, r, fill, stroke = null, lw = 1.5) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, rad);
  } else {
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
}

export function createHudManager() {
  const labelCanvas = document.createElement('canvas');
  labelCanvas.width = 512;
  labelCanvas.height = 256;
  const labelCtx = labelCanvas.getContext('2d');
  const labelTex = new THREE.CanvasTexture(labelCanvas);
  labelTex.colorSpace = THREE.SRGBColorSpace;
  labelTex.generateMipmaps = false;
  labelTex.minFilter = THREE.LinearFilter;
  labelTex.magFilter = THREE.LinearFilter;

  const hudCanvas = document.createElement('canvas');
  hudCanvas.width = 540;
  hudCanvas.height = 960;
  const hudCtx = hudCanvas.getContext('2d');

  function makeHudTex(cv) {
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.generateMipmaps = false;
    t.minFilter = THREE.LinearFilter;
    t.magFilter = THREE.LinearFilter;
    return t;
  }

  let hudTex = makeHudTex(hudCanvas);
  let width = 390;
  let height = 844;
  let dpr = 1.5;
  let font = 'sans-serif';
  let sceneName = 'feed';
  let regions = null;
  let hitboxes = [];
  let lastHudKey = '';

  function setFont(f) {
    font = f || 'sans-serif';
    lastHudKey = '';
  }

  function resize(w, h, snapshot, scene) {
    width = Math.max(1, w);
    height = Math.max(1, h);
    sceneName = scene || 'feed';
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pw = Math.max(1, Math.round(width * dpr));
    const ph = Math.max(1, Math.round(height * dpr));
    let texChanged = false;
    if (hudCanvas.width !== pw || hudCanvas.height !== ph) {
      hudCanvas.width = pw;
      hudCanvas.height = ph;
      hudTex.dispose();
      hudTex = makeHudTex(hudCanvas);
      texChanged = true;
    }
    regions = resolveSafeRegions(width, height, snapshot, sceneName);
    lastHudKey = '';
    return { texChanged, hudTex };
  }

  function renderBagLabel(sku) {
    labelCtx.clearRect(0, 0, 512, 256);
    labelCtx.save();
    labelCtx.textAlign = 'center';
    labelCtx.textBaseline = 'middle';
    labelCtx.fillStyle = 'rgba(255, 252, 246, 0.88)';
    labelCtx.font = `700 18px ${font}`;
    labelCtx.fillText(`• ${sku.en || 'STARTER'} •`, 256, 86);
    labelCtx.font = `700 32px ${font}`;
    labelCtx.fillText(sku.title || '脆皮演示', 256, 134);
    labelCtx.restore();
    labelTex.needsUpdate = true;
    return labelTex;
  }

  function draw(state) {
    if (!regions) return;
    const sku = state.sku;
    const key = [sceneName, width, height, font, sku?.id || '', state.feedTapStage || 0, state.pressedBtn || ''].join('|');
    if (key === lastHudKey) return;
    lastHudKey = key;

    hitboxes = [];
    const ctx = hudCtx;
    ctx.setTransform(hudCanvas.width / width, 0, 0, hudCanvas.height / height, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const safe = regions.safe;
    const cx = Math.round(width / 2);

    if (sceneName === 'feed') {
      const topBand = centeredBand(safe.top, safe.top + 64, regions);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      ctx.fillStyle = 'rgba(110, 82, 58, 0.85)';
      ctx.font = `600 13px ${font}`;
      ctx.fillText('2.5D 脆皮捏捏骨架模板', topBand.cx, topBand.top + 16);

      ctx.fillStyle = '#3A2314';
      drawFittedText(ctx, sku?.title || '焦糖脆壳演示饼', topBand.cx, topBand.top + 42, topBand.width - 20, 30, {
        fontSize: 22,
        minFontSize: 16,
        fontWeight: '700',
        fontFamily: font,
        maxLines: 1,
      });

      const hint = (state.feedTapStage || 0) >= 2
        ? '已破壳露馅 · 点下方原生按钮进详情揉捏'
        : '轻点脆壳 · 体验 Voronoi 碎裂与 2.5D 形变';
      const tipY = Math.min(safe.bottom - 18, Math.round(height * 0.78));
      const tipBand = centeredBand(tipY - 16, tipY + 16, regions);
      const pillW = Math.min(tipBand.width - 8, 256);
      const pillH = 30;
      drawRoundRect(
        ctx,
        Math.round(tipBand.cx - pillW / 2),
        Math.round(tipY - pillH / 2),
        pillW,
        pillH,
        15,
        'rgba(255, 250, 242, 0.84)',
        'rgba(130, 92, 60, 0.28)',
        1.1,
      );
      ctx.fillStyle = '#5B3D26';
      drawFittedText(ctx, hint, tipBand.cx, tipY, pillW - 18, 18, {
        fontSize: 11,
        minFontSize: 9,
        fontWeight: '600',
        fontFamily: font,
        maxLines: 1,
      });
    } else {
      const topY = Math.round(safe.top + 10);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      ctx.fillStyle = 'rgba(110, 82, 58, 0.82)';
      ctx.font = `600 12px ${font}`;
      ctx.fillText(sku?.indexLabel || 'DEMO', cx, topY + 12);

      ctx.fillStyle = '#3A2314';
      drawFittedText(ctx, sku?.title || '焦糖脆壳演示饼', cx, topY + 35, width - 120, 28, {
        fontSize: 20,
        minFontSize: 15,
        fontWeight: '700',
        fontFamily: font,
        maxLines: 1,
      });

      const btnW = 156;
      const btnH = 44;
      const bottomMargin = Math.max(22, Math.round(width * 34 / 720));
      const box = placeCenteredHitbox({
        width: btnW,
        height: btnH,
        preferredY: safe.bottom - btnH / 2 - bottomMargin,
        hardMinWidth: 132,
        minHeight: btnH,
        bottomGap: bottomMargin,
      }, regions);
      const isPressed = state.pressedBtn === 'redip';
      drawRoundRect(
        ctx,
        box.x,
        box.y,
        box.width,
        box.height,
        22,
        isPressed ? '#E4CEB2' : 'rgba(255, 250, 242, 0.94)',
        'rgba(122, 76, 40, 0.36)',
        1.5,
      );
      ctx.fillStyle = '#4B2B15';
      drawFittedText(ctx, '重淋脆壳 · 复原', box.x + box.width / 2, box.y + box.height / 2, box.width - 20, 22, {
        fontSize: 14,
        minFontSize: 11,
        fontWeight: '700',
        fontFamily: font,
        maxLines: 1,
      });
      hitboxes.push({ id: 'redip', x: box.x, y: box.y, w: box.width, h: box.height });
    }

    hudTex.needsUpdate = true;
  }

  function hitTest(x, y) {
    for (let i = hitboxes.length - 1; i >= 0; i--) {
      const b = hitboxes[i];
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b;
    }
    return null;
  }

  function isInteractivePoint(x, y) {
    return regions ? isPointInteractive({ x, y }, regions) : true;
  }

  return {
    get hudTex() { return hudTex; },
    setFont,
    resize,
    renderBagLabel,
    draw,
    hitTest,
    isInteractivePoint,
  };
}
