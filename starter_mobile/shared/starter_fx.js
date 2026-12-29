// Minimal Open-Source Pass 4 Composite & Re-Dip Glaze Effect
// Keeps pure pouch highlight + tight cavity-clipped glaze curtain (zero proprietary retention/gacha logic).

import * as THREE from 'three';

export const PASS4_STARTER_FRAG = `
precision mediump float;
varying vec2 vUv;

uniform sampler2D tSceneUnder;
uniform sampler2D tPouchFg;
uniform sampler2D tBagLabel;
uniform vec4 uPouchRect;
uniform float uReDipProgress;
uniform vec3 uReDipColor;

void main() {
  vec2 pUv = (vUv - uPouchRect.xy) / (uPouchRect.zw * 2.0) + 0.5;
  vec3 col = texture2D(tSceneUnder, vUv).rgb;

  // Optional Re-Dip glaze curtain clipped strictly inside sealed dessert cavity
  if (uReDipProgress >= 0.0 && uReDipProgress <= 1.0 && pUv.x > 0.0 && pUv.x < 1.0 && pUv.y > 0.0 && pUv.y < 1.0) {
    vec2 pLoc = pUv * 2.0 - 1.0;
    vec2 q = abs(pLoc) - vec2(0.75, 0.71) + 0.14;
    float cavitySdf = min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - 0.14;
    float cavityMask = 1.0 - smoothstep(-0.04, 0.012, cavitySdf);

    float wave = sin(pUv.x * 16.0) * 0.030 + sin(pUv.x * 29.0) * 0.014;
    float frontY = 1.16 - uReDipProgress * 1.40 + wave;
    float curtain = smoothstep(frontY - 0.045, frontY + 0.015, pUv.y) * cavityMask;
    if (curtain > 0.01) {
      float sheen = smoothstep(0.0, 0.09, pUv.y - frontY) * (1.0 - smoothstep(0.09, 0.22, pUv.y - frontY));
      vec3 glazeCol = uReDipColor * 0.88 + vec3(0.32, 0.24, 0.16) * sheen;
      col = mix(col, glazeCol, curtain * 0.90);
    }
  }

  // Translucent cellophane pouch & bag stamp
  if (pUv.x > 0.0 && pUv.x < 1.0 && pUv.y > 0.0 && pUv.y < 1.0) {
    vec4 pf = texture2D(tPouchFg, pUv);
    col = mix(col, pf.rgb, pf.a * 0.30);

    vec2 lUv = vec2((pUv.x - 0.20) / 0.60, (pUv.y - 0.34) / 0.32);
    if (lUv.x > 0.0 && lUv.x < 1.0 && lUv.y > 0.0 && lUv.y < 1.0) {
      vec4 lbl = texture2D(tBagLabel, lUv);
      col = mix(col, lbl.rgb, lbl.a * 0.48);
    }
  }

  gl_FragColor = vec4(col, 1.0);
}
`;

export class StarterFxSystem {
  constructor() {
    this.reDipProgress = -1;
    this.reDipColor = new THREE.Color(0x6b3516);
    this.reDipCallback = null;
    this.reDipSwapped = false;
  }

  setPalette(crustHex) {
    this.reDipColor.setHex(crustHex ?? 0x6b3516);
  }

  reset() {
    this.reDipProgress = -1;
    this.reDipCallback = null;
    this.reDipSwapped = false;
  }

  triggerReDip(onSwap) {
    if (this.reDipProgress >= 0) return;
    this.reDipProgress = 0;
    this.reDipCallback = onSwap || null;
    this.reDipSwapped = false;
  }

  update(dt) {
    if (this.reDipProgress < 0) return;
    this.reDipProgress += dt * 1.65;
    if (this.reDipProgress >= 0.52 && !this.reDipSwapped) {
      this.reDipSwapped = true;
      if (this.reDipCallback) this.reDipCallback();
    }
    if (this.reDipProgress >= 1.0) {
      this.reDipProgress = -1;
      this.reDipCallback = null;
      this.reDipSwapped = false;
    }
  }

  syncUniforms(uniforms, rect) {
    uniforms.uPouchRect.value.set(rect.cx, rect.cy, rect.hw, rect.hh);
    uniforms.uReDipProgress.value = this.reDipProgress;
    uniforms.uReDipColor.value.copy(this.reDipColor);
  }
}
