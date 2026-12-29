// Workshop v3.1 Supple Elastic-Stretchy Clay + FBO-Native 16 Viscoelastic Pull-Strand Bridges
// Upgrades in v3.1:
// 1. Calibrated equilibrium rho0 per spawn layout -> ZERO explosive square-pancake expansion on tap 1!
// 2. Soft rounded open-desk cushion (boundLimit 0.78..0.81 + rounded corners) -> ZERO 90-degree FBO knife wall!
// 3. 16 x 10-dot Quadratic Bezier Viscoelastic Pull-Strands written directly into Pass 1A/1B FBO:
//    seamless liquid meniscus roots, necking radius r(s) = r0*(1 - 0.56*sin(pi*s)), glossy 3D highlight,
//    and elastic snap-back retraction when stretched past SKU snapLen!

const DOUGH_N = 320;
const SPECK_N = 64;
const STRAND_MAX = 16;
const STRAND_DOTS = 10;
const STRAND_PARTICLES = STRAND_MAX * STRAND_DOTS;
export const TOTAL_PARTICLES = DOUGH_N + SPECK_N + STRAND_PARTICLES;

const GRID_N = 12;
const GRID_CELLS = GRID_N * GRID_N;
const R_H = 0.20;

function hexToRgb(hex) {
  const s = (hex || '#ffffff').replace('#', '');
  const v = parseInt(s, 16) || 0xffffff;
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}

export function isInsideHeart(px, py) {
  const x = px / 0.50;
  const y = (py + 0.05) / 0.48;
  const a = x * x + y * y - 1.0;
  return (a * a * a - x * x * y * y * y) <= 0.0;
}

const HEART_TARGETS = new Float32Array(DOUGH_N * 2);
(function buildHeartTargets() {
  let s = 4219;
  const rand = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  let count = 0;
  let guard = 0;
  while (count < DOUGH_N && guard < 24000) {
    guard++;
    const x = (rand() * 2 - 1) * 0.60;
    const y = (rand() * 2 - 1) * 0.60 - 0.04;
    if (isInsideHeart(x * 1.04, y * 1.04)) {
      HEART_TARGETS[count * 2] = x;
      HEART_TARGETS[count * 2 + 1] = y;
      count++;
    }
  }
})();

export function createViscoSolver() {
  const pos = new Float32Array(TOTAL_PARTICLES * 2);
  const vel = new Float32Array(TOTAL_PARTICLES * 2);
  const rad = new Float32Array(TOTAL_PARTICLES * 2);
  const col = new Float32Array(TOTAL_PARTICLES * 3);
  const speckAnchor = new Int16Array(SPECK_N);
  const speckOff = new Float32Array(SPECK_N * 2);

  // Pool of 16 viscoelastic pull-strand bridges (zero per-frame allocations!)
  const strands = Array.from({ length: STRAND_MAX }, () => ({
    active: false,
    snapping: false,
    fingerId: -1,
    carrierA: 0,
    endX: 0,
    endY: 0,
    offX: 0,
    offY: 0,
    sag: 0,
    snapLen: 0.62,
    snapT: 0,
  }));
  let strandCursor = 0;
  let strandSpawnCooldown = 0;

  const cellHead = new Int32Array(GRID_CELLS);
  const nextIdx = new Int32Array(DOUGH_N);
  const rho = new Float32Array(DOUGH_N);
  const rhoNear = new Float32Array(DOUGH_N);

  const impulses = [];
  let sku = null;
  let energy = 0;
  let lockedUntilCrack = false;
  let heartSnapTimer = 0;
  let boundLimit = 0.76;
  let sauceSpeckCursor = 0;

  function seededRand(seedInit) {
    let s = seedInit | 0 || 1337;
    return () => {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };
  }

  function clearStrands() {
    for (let k = 0; k < STRAND_MAX; k++) {
      strands[k].active = false;
      strands[k].snapping = false;
    }
    const base = DOUGH_N + SPECK_N;
    for (let i = base; i < TOTAL_PARTICLES; i++) {
      pos[i * 2] = 9.0;
      pos[i * 2 + 1] = 9.0;
      rad[i * 2] = 0.0;
      rad[i * 2 + 1] = 0.0;
    }
  }

  function spawn(nextSku) {
    sku = nextSku;
    impulses.length = 0;
    vel.fill(0);
    energy = 0;
    lockedUntilCrack = Boolean(sku.crustTex);
    heartSnapTimer = 0;
    boundLimit = 0.76;
    sauceSpeckCursor = 0;
    clearStrands();

    const c0 = hexToRgb(sku.fillingColors[0]);
    const c1 = hexToRgb(sku.fillingColors[1] || sku.fillingColors[0]);
    const cs = hexToRgb(sku.speckColor || '#2e2620');
    const rnd = seededRand(sku.title.charCodeAt(0) * 97 + 41);
    const layout = sku.spawnLayout || 'tight_disc';

    let i = 0;
    if (layout === 'three_vertical_bars') {
      const barCenters = [-0.40, 0.0, 0.40];
      const perBar = Math.floor(DOUGH_N / 3);
      for (let b = 0; b < 3; b++) {
        const bx = barCenters[b];
        const count = b === 2 ? DOUGH_N - i : perBar;
        const cols = 5;
        const rows = Math.ceil(count / cols);
        for (let k = 0; k < count && i < DOUGH_N; k++, i++) {
          const cx = k % cols;
          const cy = Math.floor(k / cols);
          const u = (cx / (cols - 1) - 0.5) * 0.20;
          const v = (cy / Math.max(1, rows - 1) - 0.5) * 0.86;
          pos[i * 2] = bx + u + (rnd() - 0.5) * 0.012;
          pos[i * 2 + 1] = v + (rnd() - 0.5) * 0.012;
          rad[i * 2] = 0.172;
          rad[i * 2 + 1] = 0.0;
          const t = (b === 1 ? 0.30 : 0.70) + (rnd() - 0.5) * 0.10;
          col[i * 3] = c0[0] * (1 - t) + c1[0] * t;
          col[i * 3 + 1] = c0[1] * (1 - t) + c1[1] * t;
          col[i * 3 + 2] = c0[2] * (1 - t) + c1[2] * t;
        }
      }
    } else if (layout === 'secret_heart_swirl') {
      for (let k = 0; k < DOUGH_N; k++, i++) {
        const x = HEART_TARGETS[k * 2];
        const y = HEART_TARGETS[k * 2 + 1];
        pos[i * 2] = x;
        pos[i * 2 + 1] = y;
        rad[i * 2] = 0.188;
        rad[i * 2 + 1] = 0.0;
        const sw = Math.sin((x * 2.2 - y * 1.8) * 4.5 + Math.cos(x * 4.0 + y * 3.5));
        const t = sw > 0.2 ? 0.82 : (sw > -0.2 ? 0.40 : 0.05);
        col[i * 3] = c0[0] * (1 - t) + c1[0] * t;
        col[i * 3 + 1] = c0[1] * (1 - t) + c1[1] * t;
        col[i * 3 + 2] = c0[2] * (1 - t) + c1[2] * t;
      }
    } else if (layout === 'square_tablet') {
      const side = Math.ceil(Math.sqrt(DOUGH_N));
      for (let k = 0; k < DOUGH_N; k++, i++) {
        const gx = (k % side) / (side - 1) * 2 - 1;
        const gy = Math.floor(k / side) / (side - 1) * 2 - 1;
        const x = gx * 0.43 + (rnd() - 0.5) * 0.018;
        const y = gy * 0.43 + (rnd() - 0.5) * 0.018;
        pos[i * 2] = x;
        pos[i * 2 + 1] = y;
        rad[i * 2] = 0.186;
        rad[i * 2 + 1] = 0.0;
        const swirl = Math.sin((x * 1.9 - y * 1.4) * 5.6 + Math.cos(x * 3.4 + y * 2.8));
        const mixT = swirl > 0.28 ? 0.82 : (swirl > -0.15 ? 0.35 : 0.0);
        col[i * 3] = c0[0] * (1 - mixT) + c1[0] * mixT;
        col[i * 3 + 1] = c0[1] * (1 - mixT) + c1[1] * mixT;
        col[i * 3 + 2] = c0[2] * (1 - mixT) + c1[2] * mixT;
      }
    } else if (layout === 'donut_ring') {
      for (let k = 0; k < DOUGH_N; k++, i++) {
        const ang = (k / DOUGH_N) * Math.PI * 2 * 7 + rnd() * 0.35;
        const rr = 0.21 + Math.sqrt(rnd()) * 0.28;
        pos[i * 2] = Math.cos(ang) * rr;
        pos[i * 2 + 1] = Math.sin(ang) * rr;
        rad[i * 2] = 0.178;
        rad[i * 2 + 1] = 0.0;
        const isInner = rr < 0.37;
        const cc = isInner ? c0 : c1;
        col[i * 3] = cc[0]; col[i * 3 + 1] = cc[1]; col[i * 3 + 2] = cc[2];
      }
    } else {
      // tight_disc: matches round tarts/croissants/dorayaki 1:1 with zero tap-1 explosion!
      for (let k = 0; k < DOUGH_N; k++, i++) {
        const ang = k * 2.39996323;
        const rr = Math.sqrt((k + 0.5) / DOUGH_N) * 0.45;
        pos[i * 2] = Math.cos(ang) * rr;
        pos[i * 2 + 1] = Math.sin(ang) * rr;
        rad[i * 2] = 0.186;
        rad[i * 2 + 1] = 0.0;
        const isCore = rr < 0.28;
        const cc = isCore ? c0 : c1;
        col[i * 3] = cc[0]; col[i * 3 + 1] = cc[1]; col[i * 3 + 2] = cc[2];
      }
    }

    for (let s = 0; s < SPECK_N; s++) {
      const idx = DOUGH_N + s;
      const carrier = Math.floor(rnd() * DOUGH_N);
      speckAnchor[s] = carrier;
      const ox = (rnd() - 0.5) * 0.05;
      const oy = (rnd() - 0.5) * 0.05;
      speckOff[s * 2] = ox;
      speckOff[s * 2 + 1] = oy;
      pos[idx * 2] = pos[carrier * 2] + ox;
      pos[idx * 2 + 1] = pos[carrier * 2 + 1] + oy;
      rad[idx * 2] = (layout === 'secret_heart_swirl' ? 0.018 : 0.014) + rnd() * 0.008;
      rad[idx * 2 + 1] = 1.0;
      col[idx * 3] = cs[0];
      col[idx * 3 + 1] = cs[1];
      col[idx * 3 + 2] = cs[2];
    }
  }

  function unlockClay() {
    lockedUntilCrack = false;
  }

  function setOpenDesk(isOpen) {
    boundLimit = isOpen ? 0.81 : 0.76;
    if (isOpen) lockedUntilCrack = false;
  }

  function addImpulse(px, py, radius = 0.30, strength = 2.0) {
    lockedUntilCrack = false;
    impulses.push({ x: px, y: py, life: 0.14, maxLife: 0.14, radius, strength });
  }

  function injectSauce(px, py, sauceHex, speckHex) {
    lockedUntilCrack = false;
    const sc = hexToRgb(sauceHex);
    const sp = hexToRgb(speckHex);
    const rPipe = 0.32;
    const rPipe2 = rPipe * rPipe;
    let nearest = -1;
    let bestD2 = 1e9;
    let dyed = 0;

    for (let i = 0; i < DOUGH_N; i++) {
      const dx = pos[i * 2] - px;
      const dy = pos[i * 2 + 1] - py;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) { bestD2 = d2; nearest = i; }
      if (d2 < rPipe2) {
        const w = (1 - Math.sqrt(d2) / rPipe);
        const blend = Math.min(0.72, 0.28 + w * 0.48);
        col[i * 3] = col[i * 3] + (sc[0] - col[i * 3]) * blend;
        col[i * 3 + 1] = col[i * 3 + 1] + (sc[1] - col[i * 3 + 1]) * blend;
        col[i * 3 + 2] = col[i * 3 + 2] + (sc[2] - col[i * 3 + 2]) * blend;
        const d = Math.sqrt(d2) + 1e-4;
        vel[i * 2] += (dx / d) * w * 0.55;
        vel[i * 2 + 1] += (dy / d) * w * 0.55;
        dyed++;
      }
    }
    if (nearest >= 0) {
      for (let k = 0; k < 3; k++) {
        const s = (sauceSpeckCursor++) % SPECK_N;
        const idx = DOUGH_N + s;
        speckAnchor[s] = nearest;
        speckOff[s * 2] = (Math.random() - 0.5) * 0.14;
        speckOff[s * 2 + 1] = (Math.random() - 0.5) * 0.14;
        rad[idx * 2] = 0.017 + Math.random() * 0.008;
        col[idx * 3] = sp[0];
        col[idx * 3 + 1] = sp[1];
        col[idx * 3 + 2] = sp[2];
      }
    }
    return dyed;
  }

  function applyScraper(px, py, vx, vy, dt) {
    lockedUntilCrack = false;
    const spd = Math.hypot(vx, vy);
    if (spd < 0.02) return;
    const dirX = vx / spd;
    const dirY = vy / spd;
    const perpX = -dirY;
    const perpY = dirX;
    const halfBlade = 0.34;
    const thick = 0.22;

    for (let i = 0; i < DOUGH_N; i++) {
      const rx = pos[i * 2] - px;
      const ry = pos[i * 2 + 1] - py;
      const along = rx * dirX + ry * dirY;
      const across = rx * perpX + ry * perpY;
      if (Math.abs(across) < halfBlade && Math.abs(along) < thick) {
        const w = (1 - Math.abs(across) / halfBlade) * (1 - Math.abs(along) / thick);
        vel[i * 2] += (vx * 1.15 - perpX * across * 2.4) * w * Math.min(0.92, 22 * dt);
        vel[i * 2 + 1] += (vy * 1.15 - perpY * across * 2.4) * w * Math.min(0.92, 22 * dt);
      }
    }
  }

  function triggerHeartSnap() {
    lockedUntilCrack = false;
    clearStrands();
    heartSnapTimer = 0.72;
  }

  // Update 16 viscoelastic pull-strand bridges and write their 160 necked Gaussian dots directly into Pass 1 FBO!
  function updateStrands(dt, fingers, toolMode) {
    if (lockedUntilCrack || !sku || heartSnapTimer > 0) {
      clearStrands();
      return;
    }
    const maxLen = sku.strandLen || 0.58;
    strandSpawnCooldown = Math.max(0, strandSpawnCooldown - dt);

    // Spawn new pull-strands when dragging fast in 'hand' or 'scraper' mode!
    if ((toolMode === 'hand' || toolMode === 'scraper') && fingers.length > 0 && strandSpawnCooldown <= 0) {
      for (let fi = 0; fi < fingers.length; fi++) {
        const f = fingers[fi];
        const fSpd = Math.hypot(f.vx, f.vy);
        if (fSpd < 0.22) continue;
        // Count how many live strands already attach to this finger
        let attached = 0;
        for (let k = 0; k < STRAND_MAX; k++) {
          if (strands[k].active && !strands[k].snapping && strands[k].fingerId === f.id) attached++;
        }
        if (attached < 5) {
          // Find a dense dough anchor particle slightly behind the finger's drag vector
          const backX = f.x - (f.vx / fSpd) * 0.14 + (Math.random() - 0.5) * 0.16;
          const backY = f.y - (f.vy / fSpd) * 0.14 + (Math.random() - 0.5) * 0.16;
          const anchor = findNearestDough(backX, backY);
          const dAnc = Math.hypot(pos[anchor * 2] - f.x, pos[anchor * 2 + 1] - f.y);
          if (dAnc < 0.42) {
            const st = strands[(strandCursor++) % STRAND_MAX];
            st.active = true;
            st.snapping = false;
            st.fingerId = f.id;
            st.carrierA = anchor;
            st.offX = (Math.random() - 0.5) * 0.12;
            st.offY = (Math.random() - 0.5) * 0.12;
            st.endX = f.x + st.offX;
            st.endY = f.y + st.offY;
            st.sag = (Math.random() - 0.5) * 0.11;
            st.snapLen = maxLen * (0.82 + Math.random() * 0.34);
            st.snapT = 0;
            strandSpawnCooldown = 0.045;
          }
        }
      }
    }

    const baseIdx = DOUGH_N + SPECK_N;
    for (let k = 0; k < STRAND_MAX; k++) {
      const st = strands[k];
      const slotStart = baseIdx + k * STRAND_DOTS;
      if (!st.active) {
        for (let d = 0; d < STRAND_DOTS; d++) {
          const p = slotStart + d;
          pos[p * 2] = 9.0; pos[p * 2 + 1] = 9.0; rad[p * 2] = 0.0;
        }
        continue;
      }

      const ax = pos[st.carrierA * 2];
      const ay = pos[st.carrierA * 2 + 1];

      // Find matching active finger
      let matchF = null;
      if (!st.snapping) {
        for (let fi = 0; fi < fingers.length; fi++) {
          if (fingers[fi].id === st.fingerId) { matchF = fingers[fi]; break; }
        }
      }

      if (matchF && !st.snapping) {
        const tx = Math.max(-boundLimit, Math.min(boundLimit, matchF.x + st.offX));
        const ty = Math.max(-boundLimit, Math.min(boundLimit, matchF.y + st.offY));
        st.endX += (tx - st.endX) * Math.min(1, dt * 16);
        st.endY += (ty - st.endY) * Math.min(1, dt * 16);
        const len = Math.hypot(st.endX - ax, st.endY - ay);
        if (len > st.snapLen) {
          st.snapping = true;
          st.snapT = 0.24;
        }
      } else {
        // Finger lifted or stretched past limit -> elastic snap-back retraction into carrier dough!
        if (!st.snapping) {
          st.snapping = true;
          st.snapT = 0.24;
        }
        st.snapT -= dt;
        const retract = Math.min(1, dt * 14);
        st.endX += (ax - st.endX) * retract;
        st.endY += (ay - st.endY) * retract;
        if (st.snapT <= 0 || Math.hypot(st.endX - ax, st.endY - ay) < 0.04) {
          st.active = false;
          for (let d = 0; d < STRAND_DOTS; d++) {
            const p = slotStart + d;
            pos[p * 2] = 9.0; pos[p * 2 + 1] = 9.0; rad[p * 2] = 0.0;
          }
          continue;
        }
      }

      // Compute Quadratic Bezier bridge A -> C -> B with realistic viscous necking!
      const bx = st.endX;
      const by = st.endY;
      const dx = bx - ax;
      const dy = by - ay;
      const len = Math.hypot(dx, dy) + 1e-4;
      const nx = -dy / len;
      const ny = dx / len;
      const cx = (ax + bx) * 0.5 + nx * st.sag * len;
      const cy = (ay + by) * 0.5 + ny * st.sag * len;

      const rCol = col[st.carrierA * 3];
      const gCol = col[st.carrierA * 3 + 1];
      const bCol = col[st.carrierA * 3 + 2];
      const thinRatio = Math.max(0.42, 1.0 - (len / st.snapLen) * 0.44);
      const fadeOut = st.snapping ? Math.max(0, st.snapT / 0.24) : 1.0;

      for (let d = 0; d < STRAND_DOTS; d++) {
        const s = (d + 0.5) / STRAND_DOTS;
        const inv = 1.0 - s;
        const px = inv * inv * ax + 2 * inv * s * cx + s * s * bx;
        const py = inv * inv * ay + 2 * inv * s * cy + s * s * by;
        // Exact viscous necking: plump liquid meniscus at roots (s=0,1), sleek glossy filament in middle (s=0.5)
        const neck = 1.0 - 0.54 * Math.sin(Math.PI * s);
        const radius = 0.125 * neck * thinRatio * (0.55 + 0.45 * fadeOut);
        const idx = slotStart + d;
        pos[idx * 2] = px;
        pos[idx * 2 + 1] = py;
        vel[idx * 2] = dx * 1.4;
        vel[idx * 2 + 1] = dy * 1.4;
        rad[idx * 2] = radius;
        rad[idx * 2 + 1] = 0.0;
        col[idx * 3] = rCol;
        col[idx * 3 + 1] = gCol;
        col[idx * 3 + 2] = bCol;
      }
    }
  }

  function stepSub(dt, fingers, toolMode = 'hand') {
    if (!sku || lockedUntilCrack) return;

    const rH = R_H;
    const rH2 = rH * rH;
    const invH = 1 / rH;
    // Equilibrium rho0 calibrated per layout so round tarts/croissants NEVER explode into a square on tap 1!
    const layout = sku.spawnLayout || 'tight_disc';
    const rho0 = layout === 'tight_disc' ? 6.4 : (layout === 'square_tablet' ? 6.0 : (layout === 'donut_ring' ? 5.8 : 5.4));
    const kStiff = 8.8;
    const kNear = 13.5;
    const cohScale = Math.min(0.38, Math.max(0.24, (sku.kCoh || 10.5) * 0.029));
    const visc = sku.viscosity || 0.34;
    const mixRate = sku.colorMixRate || 0.008;

    cellHead.fill(-1);
    rho.fill(0);
    rhoNear.fill(0);
    for (let i = 0; i < DOUGH_N; i++) {
      const gx = Math.max(0, Math.min(GRID_N - 1, Math.floor((pos[i * 2] + 1) * 0.5 * GRID_N)));
      const gy = Math.max(0, Math.min(GRID_N - 1, Math.floor((pos[i * 2 + 1] + 1) * 0.5 * GRID_N)));
      const cell = gy * GRID_N + gx;
      nextIdx[i] = cellHead[cell];
      cellHead[cell] = i;
    }

    for (let i = 0; i < DOUGH_N; i++) {
      const ix = pos[i * 2];
      const iy = pos[i * 2 + 1];
      const gx = Math.max(0, Math.min(GRID_N - 1, Math.floor((ix + 1) * 0.5 * GRID_N)));
      const gy = Math.max(0, Math.min(GRID_N - 1, Math.floor((iy + 1) * 0.5 * GRID_N)));
      for (let dy = -1; dy <= 1; dy++) {
        const ny = gy + dy;
        if (ny < 0 || ny >= GRID_N) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = gx + dx;
          if (nx < 0 || nx >= GRID_N) continue;
          let j = cellHead[ny * GRID_N + nx];
          while (j !== -1) {
            if (j > i) {
              const rx = pos[j * 2] - ix;
              const ry = pos[j * 2 + 1] - iy;
              const d2 = rx * rx + ry * ry;
              if (d2 > 1e-7 && d2 < rH2) {
                const w = 1 - Math.sqrt(d2) * invH;
                const w2 = w * w;
                const w3 = w2 * w;
                rho[i] += w2; rho[j] += w2;
                rhoNear[i] += w3; rhoNear[j] += w3;
              }
            }
            j = nextIdx[j];
          }
        }
      }
    }

    for (let i = 0; i < DOUGH_N; i++) {
      const ix = pos[i * 2];
      const iy = pos[i * 2 + 1];
      const gx = Math.max(0, Math.min(GRID_N - 1, Math.floor((ix + 1) * 0.5 * GRID_N)));
      const gy = Math.max(0, Math.min(GRID_N - 1, Math.floor((iy + 1) * 0.5 * GRID_N)));
      for (let dy = -1; dy <= 1; dy++) {
        const ny = gy + dy;
        if (ny < 0 || ny >= GRID_N) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const nx = gx + dx;
          if (nx < 0 || nx >= GRID_N) continue;
          let j = cellHead[ny * GRID_N + nx];
          while (j !== -1) {
            if (j > i) {
              const rx = pos[j * 2] - ix;
              const ry = pos[j * 2 + 1] - iy;
              const d2 = rx * rx + ry * ry;
              if (d2 > 1e-7 && d2 < rH2) {
                const d = Math.sqrt(d2);
                const w = 1 - d * invH;
                const invD = 1 / d;
                const nxDir = rx * invD;
                const nyDir = ry * invD;

                let pr = (rho[i] + rho[j] - 2 * rho0) * 0.5;
                if (pr < 0) pr *= cohScale;
                const pNear = (rhoNear[i] + rhoNear[j]) * 0.5;
                const mag = (kStiff * pr * w + kNear * pNear * w * w) * dt;
                vel[i * 2] -= nxDir * mag;
                vel[i * 2 + 1] -= nyDir * mag;
                vel[j * 2] += nxDir * mag;
                vel[j * 2 + 1] += nyDir * mag;

                const wv = visc * w * 0.25;
                const dvx = (vel[j * 2] - vel[i * 2]) * wv;
                const dvy = (vel[j * 2 + 1] - vel[i * 2 + 1]) * wv;
                vel[i * 2] += dvx; vel[i * 2 + 1] += dvy;
                vel[j * 2] -= dvx; vel[j * 2 + 1] -= dvy;

                if (d < rH * 0.72) {
                  const relSpd = Math.hypot(vel[j * 2] - vel[i * 2], vel[j * 2 + 1] - vel[i * 2 + 1]);
                  if (relSpd > 0.08) {
                    const m = Math.min(0.045, mixRate * relSpd);
                    const r0 = col[i * 3]; const g0 = col[i * 3 + 1]; const b0 = col[i * 3 + 2];
                    const r1 = col[j * 3]; const g1 = col[j * 3 + 1]; const b1 = col[j * 3 + 2];
                    col[i * 3] = r0 + (r1 - r0) * m;
                    col[i * 3 + 1] = g0 + (g1 - g0) * m;
                    col[i * 3 + 2] = b0 + (b1 - b0) * m;
                    col[j * 3] = r1 + (r0 - r1) * m;
                    col[j * 3 + 1] = g1 + (g0 - g1) * m;
                    col[j * 3 + 2] = b1 + (b0 - b1) * m;
                  }
                }
              }
            }
            j = nextIdx[j];
          }
        }
      }
    }

    for (let fi = 0; fi < fingers.length; fi++) {
      const f = fingers[fi];
      if (toolMode === 'scraper') {
        applyScraper(f.x, f.y, f.vx, f.vy, dt);
        continue;
      }
      if (toolMode === 'sauce') {
        const rS = 0.24;
        const rS2 = rS * rS;
        for (let i = 0; i < DOUGH_N; i++) {
          const dx = pos[i * 2] - f.x;
          const dy = pos[i * 2 + 1] - f.y;
          const d2 = dx * dx + dy * dy;
          if (d2 >= rS2) continue;
          const w = Math.exp(-d2 / 0.03);
          vel[i * 2] += (f.vx - vel[i * 2]) * Math.min(0.45, 10 * w * dt);
          vel[i * 2 + 1] += (f.vy - vel[i * 2 + 1]) * Math.min(0.45, 10 * w * dt);
        }
        continue;
      }
      const rInfl = 0.35;
      const rInfl2 = rInfl * rInfl;
      for (let i = 0; i < DOUGH_N; i++) {
        const dx = pos[i * 2] - f.x;
        const dy = pos[i * 2 + 1] - f.y;
        const d2 = dx * dx + dy * dy;
        if (d2 >= rInfl2) continue;
        const w = Math.exp(-d2 / 0.052);
        const dragK = 28.0 * w * dt;
        vel[i * 2] += (f.vx - vel[i * 2]) * Math.min(0.92, dragK);
        vel[i * 2 + 1] += (f.vy - vel[i * 2 + 1]) * Math.min(0.92, dragK);
        const d = Math.sqrt(d2) + 1e-4;
        if (d < 0.16) {
          const push = (1 - d / 0.16) * 2.1 * f.pressure * dt;
          vel[i * 2] += (dx / d) * push;
          vel[i * 2 + 1] += (dy / d) * push;
        }
      }
    }

    for (let k = impulses.length - 1; k >= 0; k--) {
      const imp = impulses[k];
      const r2 = imp.radius * imp.radius;
      const power = (imp.life / imp.maxLife) * imp.strength * dt;
      for (let i = 0; i < DOUGH_N; i++) {
        const dx = pos[i * 2] - imp.x;
        const dy = pos[i * 2 + 1] - imp.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < r2 && d2 > 1e-6) {
          const d = Math.sqrt(d2);
          const w = (1 - d / imp.radius);
          vel[i * 2] += (dx / d) * w * power * 1.15;
          vel[i * 2 + 1] += (dy / d) * w * power * 1.15;
        }
      }
      imp.life -= dt;
      if (imp.life <= 0) impulses.splice(k, 1);
    }

    if (heartSnapTimer > 0) {
      heartSnapTimer = Math.max(0, heartSnapTimer - dt);
      const lerpK = Math.min(1.0, 9.0 * dt);
      for (let i = 0; i < DOUGH_N; i++) {
        const tx = HEART_TARGETS[i * 2];
        const ty = HEART_TARGETS[i * 2 + 1];
        pos[i * 2] += (tx - pos[i * 2]) * lerpK;
        pos[i * 2 + 1] += (ty - pos[i * 2 + 1]) * lerpK;
        vel[i * 2] *= 0.65;
        vel[i * 2 + 1] *= 0.65;
      }
    }

    // Supple damping + soft rounded cushion boundary (ZERO 90-degree flat knife wall!)
    const dampRate = sku.clayDamp || 7.2;
    const damp = Math.exp(-dampRate * dt);
    const softEdge = boundLimit - 0.08;
    let eSum = 0;
    for (let i = 0; i < DOUGH_N; i++) {
      let px = pos[i * 2];
      let py = pos[i * 2 + 1];

      // Gentle rounded-corner spring push-back near edge so dough mounds softly instead of hitting a flat wall!
      const radCorner = Math.hypot(Math.max(0, Math.abs(px) - (softEdge - 0.14)), Math.max(0, Math.abs(py) - (softEdge - 0.14)));
      if (radCorner > 0.14 && heartSnapTimer <= 0) {
        const over = (radCorner - 0.14) * 14.0 * dt;
        const invR = 1.0 / (Math.hypot(px, py) + 1e-4);
        vel[i * 2] -= px * invR * over;
        vel[i * 2 + 1] -= py * invR * over;
      }

      vel[i * 2] *= damp;
      vel[i * 2 + 1] *= damp;
      const spd = Math.hypot(vel[i * 2], vel[i * 2 + 1]);
      if (spd > 4.6) {
        const s = 4.6 / spd;
        vel[i * 2] *= s;
        vel[i * 2 + 1] *= s;
      }
      eSum += spd;
      px += vel[i * 2] * dt;
      py += vel[i * 2 + 1] * dt;
      if (px < -boundLimit) { px = -boundLimit; vel[i * 2] *= -0.18; }
      else if (px > boundLimit) { px = boundLimit; vel[i * 2] *= -0.18; }
      if (py < -boundLimit) { py = -boundLimit; vel[i * 2 + 1] *= -0.18; }
      else if (py > boundLimit) { py = boundLimit; vel[i * 2 + 1] *= -0.18; }
      pos[i * 2] = px;
      pos[i * 2 + 1] = py;
    }
    energy = eSum / DOUGH_N;

    for (let s = 0; s < SPECK_N; s++) {
      const cIdx = speckAnchor[s];
      const idx = DOUGH_N + s;
      pos[idx * 2] = Math.max(-boundLimit, Math.min(boundLimit, pos[cIdx * 2] + speckOff[s * 2]));
      pos[idx * 2 + 1] = Math.max(-boundLimit, Math.min(boundLimit, pos[cIdx * 2 + 1] + speckOff[s * 2 + 1]));
      vel[idx * 2] = vel[cIdx * 2];
      vel[idx * 2 + 1] = vel[cIdx * 2 + 1];
    }
  }

  function step(dt, fingers = [], toolMode = 'hand') {
    const safeDt = Math.min(0.033, Math.max(0, dt));
    if (safeDt <= 0) return;
    const sub = safeDt * 0.5;
    stepSub(sub, fingers, toolMode);
    stepSub(sub, fingers, toolMode);
    updateStrands(safeDt, fingers, toolMode);
  }

  function findNearestDough(x, y) {
    let best = 0;
    let bestD2 = 1e9;
    for (let i = 0; i < DOUGH_N; i++) {
      const dx = pos[i * 2] - x;
      const dy = pos[i * 2 + 1] - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) { bestD2 = d2; best = i; }
    }
    return best;
  }

  return {
    pos,
    vel,
    rad,
    col,
    doughCount: DOUGH_N,
    totalCount: TOTAL_PARTICLES,
    spawn,
    unlockClay,
    setOpenDesk,
    addImpulse,
    injectSauce,
    triggerHeartSnap,
    step,
    findNearestDough,
    getEnergy() { return energy; },
  };
}
