// Voronoi Photo-Textured Crust Tessellation & Particle-Bound Shatter Engine
// Uses ISC-licensed d3-delaunay (v6.0.4) + earcut (v2.2.4)
// Unbroken cells stitch with ZERO seam (100% photographic fidelity on frame 0!)
// Once struck/squished, broken cells detach onto underlying viscoelastic carrier particles,
// rotate smoothly with local shear, and shrink into crispy crumbs as you keep rubbing.

import * as THREE from 'three';
import { Delaunay } from '../vendor/d3-delaunay.mjs';
import { earcut } from '../vendor/earcut.mjs';

const EXTENT = 0.78; // Crust square extent inside pouch space [-1, 1]

export function createVoronoiCrust() {
  let shards = []; // { restX, restY, currX, currY, angle, angVel, scale, broken, carrier, offsetX, offsetY, vStart, vCount }
  let geometry = null;
  let currCenterAttr = null;
  let shardStateAttr = null;
  let totalShards = 0;
  let brokenCount = 0;

  function seededRand(seedInit) {
    let s = seedInit | 0 || 42;
    return () => {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };
  }

  function buildForSku(sku, solver) {
    if (geometry) {
      geometry.dispose();
      geometry = null;
    }
    shards = [];
    totalShards = 0;
    brokenCount = 0;

    if (!sku.crustTex || !sku.voronoiCount || sku.voronoiCount <= 0) {
      return null;
    }

    const n = sku.voronoiCount;
    const rnd = seededRand(sku.title.charCodeAt(0) * 131 + n);
    const pts = [];
    // Stratified jittered seeds inside [-EXTENT, EXTENT]^2 for natural crisp Voronoi shards
    const grid = Math.ceil(Math.sqrt(n));
    const step = (EXTENT * 2) / grid;
    for (let gy = 0; gy < grid && pts.length < n; gy++) {
      for (let gx = 0; gx < grid && pts.length < n; gx++) {
        const x = -EXTENT + (gx + 0.18 + rnd() * 0.64) * step;
        const y = -EXTENT + (gy + 0.18 + rnd() * 0.64) * step;
        pts.push([x, y]);
      }
    }

    const delaunay = Delaunay.from(pts);
    const voronoi = delaunay.voronoi([-EXTENT, -EXTENT, EXTENT, EXTENT]);

    const localPos = [];
    const restCenter = [];
    const currCenter = [];
    const crustUv = [];
    const shardState = [];
    const edgeDist = [];
    const indices = [];

    let vCursor = 0;
    for (let i = 0; i < pts.length; i++) {
      const poly = voronoi.cellPolygon(i);
      if (!poly || poly.length < 4) continue;
      // Remove duplicate closing point
      const ring = poly.slice(0, poly.length - 1);
      if (ring.length < 3) continue;

      let cx = 0;
      let cy = 0;
      for (let k = 0; k < ring.length; k++) {
        cx += ring[k][0];
        cy += ring[k][1];
      }
      cx /= ring.length;
      cy /= ring.length;

      // Fan-triangulate via centroid + earcut fallback for clean edgeDist interpolation (centroid=1, boundary=0)
      const vStart = vCursor;
      const flat = [];
      for (let k = 0; k < ring.length; k++) {
        flat.push(ring[k][0], ring[k][1]);
      }
      const tris = earcut(flat);
      if (!tris || tris.length < 3) continue;

      // Add centroid vertex first (edgeDist = 1.0) + boundary vertices (edgeDist = 0.0)
      const pushVert = (wx, wy, eDist) => {
        localPos.push(wx - cx, wy - cy);
        restCenter.push(cx, cy);
        currCenter.push(cx, cy);
        // Map [-EXTENT, EXTENT] -> [0, 1] UV (flip Y because Three.js Texture flipY = true)
        const u = (wx + EXTENT) / (EXTENT * 2);
        const v = (wy + EXTENT) / (EXTENT * 2);
        crustUv.push(u, v);
        shardState.push(0, 1.0, 0.0);
        edgeDist.push(eDist);
        vCursor++;
      };

      const centerVIdx = vCursor;
      pushVert(cx, cy, 1.0);
      for (let k = 0; k < ring.length; k++) {
        pushVert(ring[k][0], ring[k][1], 0.0);
      }
      // Convex Voronoi cell fan from centroid -> guarantees exact 1->0 edgeDist gradient & zero seams!
      for (let k = 0; k < ring.length; k++) {
        const a = centerVIdx + 1 + k;
        const b = centerVIdx + 1 + ((k + 1) % ring.length);
        indices.push(centerVIdx, a, b);
      }

      const vCount = vCursor - vStart;
      const carrier = solver.findNearestDough(cx, cy);
      shards.push({
        restX: cx,
        restY: cy,
        currX: cx,
        currY: cy,
        angle: 0,
        angVel: 0,
        scale: 1.0,
        broken: false,
        carrier,
        offX: cx - solver.pos[carrier * 2],
        offY: cy - solver.pos[carrier * 2 + 1],
        vStart,
        vCount,
      });
    }

    totalShards = shards.length;

    geometry = new THREE.BufferGeometry();
    // Dummy 3D position required by Three.js r160 bounding / draw calls
    const dummyPos = new Float32Array(vCursor * 3);
    geometry.setAttribute('position', new THREE.BufferAttribute(dummyPos, 3));
    geometry.setAttribute('aLocalPos', new THREE.BufferAttribute(new Float32Array(localPos), 2));
    geometry.setAttribute('aRestCenter', new THREE.BufferAttribute(new Float32Array(restCenter), 2));
    currCenterAttr = new THREE.BufferAttribute(new Float32Array(currCenter), 2).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aCurrCenter', currCenterAttr);
    geometry.setAttribute('aCrustUv', new THREE.BufferAttribute(new Float32Array(crustUv), 2));
    shardStateAttr = new THREE.BufferAttribute(new Float32Array(shardState), 3).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aShardState', shardStateAttr);
    geometry.setAttribute('aEdgeDist', new THREE.BufferAttribute(new Float32Array(edgeDist), 1));
    geometry.setIndex(indices);
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 4);
    return geometry;
  }

  function fractureAt(px, py, radius, solver) {
    if (!shards.length) return 0;
    const r2 = radius * radius;
    let newlyBroken = 0;
    for (let i = 0; i < shards.length; i++) {
      const sh = shards[i];
      const dx = sh.currX - px;
      const dy = sh.currY - py;
      const d2 = dx * dx + dy * dy;
      if (d2 >= r2) continue;
      if (!sh.broken) {
        sh.broken = true;
        brokenCount++;
        newlyBroken++;
        // Re-anchor to nearest carrier particle & nudge slightly outward so plump filling immediately peeks through!
        sh.carrier = solver.findNearestDough(sh.currX, sh.currY);
        const dist = Math.sqrt(d2) + 1e-4;
        const kick = 0.065;
        sh.offX = (sh.currX - solver.pos[sh.carrier * 2]) * 0.5 + (dx / dist) * kick;
        sh.offY = (sh.currY - solver.pos[sh.carrier * 2 + 1]) * 0.5 + (dy / dist) * kick;
        sh.angVel = (Math.random() - 0.5) * 5.2;
        sh.scale = 0.86;
      } else {
        sh.scale = Math.max(0.36, sh.scale - 0.04);
        sh.angVel += (Math.random() - 0.5) * 2.4;
      }
    }
    return newlyBroken;
  }

  function sync(dt, solver, fingers = []) {
    if (!geometry || !shards.length) return 0;
    let newlyBroken = 0;
    const impactR = 0.25;
    for (let fi = 0; fi < fingers.length; fi++) {
      const f = fingers[fi];
      newlyBroken += fractureAt(f.x, f.y, impactR, solver);
    }

    const ccArr = currCenterAttr.array;
    const stArr = shardStateAttr.array;
    const pPos = solver.pos;
    const pVel = solver.vel;
    let dirty = false;

    for (let i = 0; i < shards.length; i++) {
      const sh = shards[i];
      if (!sh.broken) continue;
      dirty = true;
      const ci = sh.carrier * 2;
      // Gently pull broken crumbs snug onto their carrier dough particle so ZERO chunks float over bare tabletop!
      const offDecay = Math.exp(-3.2 * dt);
      sh.offX *= offDecay;
      sh.offY *= offDecay;
      const tx = pPos[ci] + sh.offX;
      const ty = pPos[ci + 1] + sh.offY;
      sh.currX += (tx - sh.currX) * Math.min(1, dt * 18);
      sh.currY += (ty - sh.currY) * Math.min(1, dt * 18);

      // Gentle vorticity spin from carrier velocity
      const spd = Math.hypot(pVel[ci], pVel[ci + 1]);
      if (spd > 0.08) {
        sh.angVel += (pVel[ci] - pVel[ci + 1]) * 0.35 * dt;
        sh.scale = Math.max(0.36, sh.scale - spd * 0.015 * dt);
      }
      sh.angle += sh.angVel * dt;
      sh.angVel *= Math.exp(-3.5 * dt);

      const vEnd = sh.vStart + sh.vCount;
      for (let v = sh.vStart; v < vEnd; v++) {
        ccArr[v * 2] = sh.currX;
        ccArr[v * 2 + 1] = sh.currY;
        stArr[v * 3] = sh.angle;
        stArr[v * 3 + 1] = sh.scale;
        stArr[v * 3 + 2] = 1.0;
      }
    }

    if (dirty) {
      currCenterAttr.needsUpdate = true;
      shardStateAttr.needsUpdate = true;
    }
    return newlyBroken;
  }

  function dispose() {
    if (geometry) {
      geometry.dispose();
      geometry = null;
    }
    shards = [];
  }

  return {
    buildForSku,
    fractureAt,
    sync,
    dispose,
    getCrackRatio() { return totalShards ? brokenCount / totalShards : 0; },
    hasCrust() { return totalShards > 0; },
    isAnyBroken() { return brokenCount > 0; },
  };
}
