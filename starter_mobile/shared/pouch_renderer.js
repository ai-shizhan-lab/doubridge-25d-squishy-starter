// 4-Pass 2.5D Pouch Squishy Renderer (Three.js r160, RGBA8 UnsignedByteType, zero OES_standard_derivatives)
// Pass 1A/1B: SPH clay thickness + color splats
// Pass 2: Screen-space normal reconstruction + warm matte wrap lighting + finger indentation
// Pass 3: Voronoi crispy crust shards with edge crumb darkening
// Pass 4: Cavity-clipped Re-Dip glaze curtain + translucent cellophane pouch + HUD overlay

import * as THREE from 'three';
import { TOTAL_PARTICLES } from './visco_particles.js';
import { PASS4_STARTER_FRAG, StarterFxSystem } from './starter_fx.js';

const PASS1_VERT = `
precision highp float;
attribute vec2 aInstPos;
attribute vec2 aInstVel;
attribute vec2 aInstRadius;
attribute vec3 aInstColor;
uniform float uStretchGain;
varying vec2 vLocal;
varying vec3 vColor;
varying float vIsSpeck;

void main() {
  vLocal = position.xy;
  vColor = aInstColor;
  vIsSpeck = aInstRadius.y;
  float speed = length(aInstVel);
  vec2 dir = speed > 0.0005 ? (aInstVel / speed) : vec2(1.0, 0.0);
  vec2 nrm = vec2(-dir.y, dir.x);
  float stretch = (vIsSpeck > 0.5) ? 1.0 : (1.0 + min(speed * uStretchGain, 1.25));
  float squash = 1.0 / sqrt(stretch);
  vec2 worldOffset = (dir * (position.x * stretch) + nrm * (position.y * squash)) * aInstRadius.x;
  gl_Position = vec4(aInstPos + worldOffset, 0.0, 1.0);
}
`;

const PASS1A_FRAG = `
precision mediump float;
varying vec2 vLocal;
varying float vIsSpeck;
uniform vec2 uMatProps;

void main() {
  if (vIsSpeck > 0.5) discard;
  float r2 = dot(vLocal, vLocal);
  if (r2 >= 1.0) discard;
  float t = 1.0 - r2;
  float w = t * t;
  gl_FragColor = vec4(w * 0.068, w * uMatProps.x * 0.068, w * uMatProps.y * 0.068, 1.0);
}
`;

const PASS1B_FRAG = `
precision mediump float;
varying vec2 vLocal;
varying vec3 vColor;
varying float vIsSpeck;

void main() {
  float r2 = dot(vLocal, vLocal);
  if (r2 >= 1.0) discard;
  float t = 1.0 - r2;
  float alpha = (vIsSpeck > 0.5) ? smoothstep(1.0, 0.25, r2) * 0.94 : (t * t * 0.90);
  gl_FragColor = vec4(vColor, alpha);
}
`;

const QUAD_VERT = `
precision highp float;
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const PASS2_FRAG = `
precision highp float;
varying vec2 vUv;

uniform sampler2D tWoodBg;
uniform sampler2D tThickness;
uniform sampler2D tColor;
uniform sampler2D tClayGrain;
uniform vec2 uTexel;
uniform vec2 uPouchCenter;
uniform vec2 uPouchHalf;
uniform float uShininess;
uniform vec3 uSubsurfaceTint;
uniform vec3 uGrainParams;
uniform vec4 uFingers[2];

vec2 toPouchUv(vec2 uv) {
  return (uv - uPouchCenter) / (uPouchHalf * 2.0) + 0.5;
}

float sampleH(vec2 pUv) {
  if (pUv.x < 0.0 || pUv.x > 1.0 || pUv.y < 0.0 || pUv.y > 1.0) return 0.0;
  float h = texture2D(tThickness, pUv).r;
  vec2 pouchLocal = pUv * 2.0 - 1.0;
  vec2 q = abs(pouchLocal) - vec2(0.76, 0.72) + 0.14;
  float sealSdf = min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - 0.14;
  float sealedMask = 1.0 - smoothstep(-0.04, 0.015, sealSdf);
  h *= sealedMask;

  for (int i = 0; i < 2; i++) {
    if (uFingers[i].w > 0.5) {
      vec2 fPouch = toPouchUv(uFingers[i].xy);
      float d2 = dot(pUv - fPouch, pUv - fPouch);
      h -= uFingers[i].z * 0.22 * exp(-d2 / 0.0055);
    }
  }
  return max(h, 0.0);
}

void main() {
  vec3 wood = texture2D(tWoodBg, vUv).rgb;
  vec2 pUv = toPouchUv(vUv);

  float shadowH = sampleH(pUv + vec2(-0.020, 0.026));
  float contactShadow = smoothstep(0.06, 0.34, shadowH) * 0.28;
  vec3 bgLit = wood * (1.0 - contactShadow);

  float hC = sampleH(pUv);
  float mask = smoothstep(0.085, 0.155, hC);
  if (mask <= 0.002) {
    gl_FragColor = vec4(bgLit, 1.0);
    return;
  }

  float hL = sampleH(pUv - vec2(uTexel.x * 2.2, 0.0));
  float hR = sampleH(pUv + vec2(uTexel.x * 2.2, 0.0));
  float hB = sampleH(pUv - vec2(0.0, uTexel.y * 2.2));
  float hT = sampleH(pUv + vec2(0.0, uTexel.y * 2.2));

  vec3 grain = texture2D(tClayGrain, pUv * uGrainParams.z).rgb;
  vec2 gNorm = (grain.gb - 0.5) * uGrainParams.x;
  float gMicro = (grain.r - 0.5) * uGrainParams.y;

  vec3 N = normalize(vec3((hL - hR) * 8.2 + gNorm.x, (hB - hT) * 8.2 + gNorm.y, 1.0));
  vec3 baseCol = texture2D(tColor, pUv).rgb * (1.0 + gMicro);

  vec3 L1 = normalize(vec3(-0.44, 0.58, 0.68));
  vec3 L2 = normalize(vec3(0.50, -0.34, 0.79));
  vec3 V  = vec3(0.0, 0.0, 1.0);

  float ndl = max(dot(N, L1), 0.0);
  float wrap = max(dot(N, L1) * 0.52 + 0.48, 0.0);
  float dome = smoothstep(0.10, 0.68, hC);
  float thinness = 1.0 - smoothstep(0.16, 0.52, hC);
  vec3 sss = uSubsurfaceTint * thinness * 0.16;

  vec3 H1 = normalize(L1 + V);
  vec3 H2 = normalize(L2 + V);
  float spec1 = pow(max(dot(N, H1), 0.0), max(14.0, uShininess * 1.1)) * (0.28 + uShininess * 0.005);
  float spec2 = pow(max(dot(N, H2), 0.0), max(10.0, uShininess * 0.7)) * 0.12;
  float fresnel = pow(1.0 - max(N.z, 0.0), 2.2) * 0.15;

  float rimAO = mix(0.78, 1.0, smoothstep(0.10, 0.36, hC));
  vec3 shadowTint = mix(vec3(0.78, 0.71, 0.66), vec3(1.0), smoothstep(0.14, 0.76, wrap));
  vec3 doughLit = baseCol * shadowTint * (0.62 + 0.30 * ndl + 0.10 * dome)
                + sss
                + vec3(1.0, 0.99, 0.95) * (spec1 + spec2 + fresnel);
  doughLit *= mix(vec3(0.88, 0.79, 0.72), vec3(1.0), rimAO);

  float peak = max(doughLit.r, max(doughLit.g, doughLit.b));
  doughLit *= (1.0 / (0.89 + 0.18 * peak));
  gl_FragColor = vec4(mix(bgLit, doughLit, mask), 1.0);
}
`;

const PASS3_VERT = `
precision highp float;
attribute vec2 aLocalPos;
attribute vec2 aRestCenter;
attribute vec2 aCurrCenter;
attribute vec2 aCrustUv;
attribute vec3 aShardState;
attribute float aEdgeDist;

uniform vec2 uPouchCenter;
uniform vec2 uPouchHalf;

varying vec2 vCrustUv;
varying float vBroken;
varying float vEdgeDist;

void main() {
  vCrustUv = aCrustUv;
  vBroken = aShardState.z;
  vEdgeDist = aEdgeDist;

  vec2 local = aLocalPos;
  vec2 center = aRestCenter;
  if (vBroken > 0.5) {
    float c = cos(aShardState.x);
    float s = sin(aShardState.x);
    local = mat2(c, -s, s, c) * (aLocalPos * aShardState.y);
    center = aCurrCenter;
  }

  vec2 pouchPos = center + local;
  vec2 screenUv = uPouchCenter + pouchPos * uPouchHalf;
  vec2 ndc = screenUv * 2.0 - 1.0;
  gl_Position = vec4(ndc, 0.0, 1.0);
}
`;

const PASS3_FRAG = `
precision mediump float;
varying vec2 vCrustUv;
varying float vBroken;
varying float vEdgeDist;

uniform sampler2D tCrustPhoto;
uniform vec3 uCrumbEdgeColor;

void main() {
  vec4 tex = texture2D(tCrustPhoto, vCrustUv);
  if (tex.a < 0.08) discard;
  vec3 col = tex.rgb;
  if (vBroken > 0.5) {
    float fractureRim = 1.0 - smoothstep(0.0, 0.20, vEdgeDist);
    col = mix(col, uCrumbEdgeColor, fractureRim * 0.68);
  }
  gl_FragColor = vec4(col, tex.a);
}
`;

const HUD_PASS_FRAG = `
precision mediump float;
varying vec2 vUv;
uniform sampler2D tHud;
void main() {
  gl_FragColor = texture2D(tHud, vUv);
}
`;

function makeRT(w, h) {
  return new THREE.WebGLRenderTarget(w, h, {
    type: THREE.UnsignedByteType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    generateMipmaps: false,
    depthBuffer: false,
    stencilBuffer: false,
    samples: 0,
  });
}

function makeSolidTex(rgba) {
  const d = new Uint8Array(rgba);
  const t = new THREE.DataTexture(d, 1, 1, THREE.RGBAFormat);
  t.needsUpdate = true;
  return t;
}

export function createPouchRenderer(canvas, solver) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false });
  renderer.autoClear = false;
  renderer.setClearColor(0x000000, 0);

  const orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  const rtThickness = makeRT(256, 256);
  const rtColor = makeRT(384, 384);
  let rtScene = makeRT(540, 960);

  const fallbackWood = makeSolidTex([247, 243, 236, 255]);
  const fallbackClear = makeSolidTex([0, 0, 0, 0]);
  const fallbackGrain = makeSolidTex([128, 128, 128, 255]);
  const texLoader = new THREE.TextureLoader();
  const fx = new StarterFxSystem();

  function loadImgTex(url, onLoad, repeat = false) {
    texLoader.load(
      url,
      (tex) => {
        tex.colorSpace = repeat ? THREE.NoColorSpace : THREE.SRGBColorSpace;
        tex.generateMipmaps = false;
        tex.minFilter = THREE.LinearFilter;
        tex.magFilter = THREE.LinearFilter;
        if (repeat) {
          tex.wrapS = THREE.RepeatWrapping;
          tex.wrapT = THREE.RepeatWrapping;
        }
        tex.needsUpdate = true;
        onLoad(tex);
      },
      undefined,
      () => {}
    );
  }

  const baseQuad = new THREE.PlaneGeometry(2, 2);
  const instGeo = new THREE.InstancedBufferGeometry();
  instGeo.index = baseQuad.index;
  instGeo.attributes.position = baseQuad.attributes.position;
  instGeo.instanceCount = TOTAL_PARTICLES;

  const posAttr = new THREE.InstancedBufferAttribute(solver.pos, 2).setUsage(THREE.DynamicDrawUsage);
  const velAttr = new THREE.InstancedBufferAttribute(solver.vel, 2).setUsage(THREE.DynamicDrawUsage);
  const radAttr = new THREE.InstancedBufferAttribute(solver.rad, 2).setUsage(THREE.DynamicDrawUsage);
  const colAttr = new THREE.InstancedBufferAttribute(solver.col, 3).setUsage(THREE.DynamicDrawUsage);
  instGeo.setAttribute('aInstPos', posAttr);
  instGeo.setAttribute('aInstVel', velAttr);
  instGeo.setAttribute('aInstRadius', radAttr);
  instGeo.setAttribute('aInstColor', colAttr);

  const pass1AMat = new THREE.ShaderMaterial({
    vertexShader: PASS1_VERT,
    fragmentShader: PASS1A_FRAG,
    uniforms: {
      uStretchGain: { value: 1.4 },
      uMatProps: { value: new THREE.Vector2(0.5, 0.5) },
    },
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthTest: false,
    depthWrite: false,
  });

  const pass1BMat = new THREE.ShaderMaterial({
    vertexShader: PASS1_VERT,
    fragmentShader: PASS1B_FRAG,
    uniforms: { uStretchGain: pass1AMat.uniforms.uStretchGain },
    transparent: true,
    blending: THREE.NormalBlending,
    depthTest: false,
    depthWrite: false,
  });

  const scene1A = new THREE.Scene();
  scene1A.add(new THREE.Mesh(instGeo, pass1AMat));
  const scene1B = new THREE.Scene();
  scene1B.add(new THREE.Mesh(instGeo, pass1BMat));

  const fsGeo = new THREE.PlaneGeometry(2, 2);
  const fingerUniforms = [new THREE.Vector4(0.5, 0.5, 0, 0), new THREE.Vector4(0.5, 0.5, 0, 0)];
  const pouchCenter = new THREE.Vector2(0.5, 0.51);
  const pouchHalf = new THREE.Vector2(0.46, 0.28);
  const grainParams = new THREE.Vector3(0.5, 0.14, 3.0);

  const pass2Mat = new THREE.ShaderMaterial({
    vertexShader: QUAD_VERT,
    fragmentShader: PASS2_FRAG,
    uniforms: {
      tWoodBg: { value: fallbackWood },
      tThickness: { value: rtThickness.texture },
      tColor: { value: rtColor.texture },
      tClayGrain: { value: fallbackGrain },
      uTexel: { value: new THREE.Vector2(1 / 256, 1 / 256) },
      uPouchCenter: { value: pouchCenter },
      uPouchHalf: { value: pouchHalf },
      uShininess: { value: 36.0 },
      uSubsurfaceTint: { value: new THREE.Color('#E5A84B') },
      uGrainParams: { value: grainParams },
      uFingers: { value: fingerUniforms },
    },
    depthTest: false,
    depthWrite: false,
  });
  const scene2 = new THREE.Scene();
  scene2.add(new THREE.Mesh(fsGeo, pass2Mat));

  const pass3Mat = new THREE.ShaderMaterial({
    vertexShader: PASS3_VERT,
    fragmentShader: PASS3_FRAG,
    uniforms: {
      tCrustPhoto: { value: fallbackClear },
      uCrumbEdgeColor: { value: new THREE.Color('#5A2C12') },
      uPouchCenter: { value: pouchCenter },
      uPouchHalf: { value: pouchHalf },
    },
    transparent: true,
    blending: THREE.NormalBlending,
    depthTest: false,
    depthWrite: false,
  });
  const scene3 = new THREE.Scene();
  const crustMesh = new THREE.Mesh(new THREE.BufferGeometry(), pass3Mat);
  crustMesh.visible = false;
  crustMesh.frustumCulled = false;
  scene3.add(crustMesh);

  const pass4Mat = new THREE.ShaderMaterial({
    vertexShader: QUAD_VERT,
    fragmentShader: PASS4_STARTER_FRAG,
    uniforms: {
      tSceneUnder: { value: rtScene.texture },
      tPouchFg: { value: fallbackClear },
      tBagLabel: { value: fallbackClear },
      uPouchRect: { value: new THREE.Vector4(0.5, 0.51, 0.46, 0.28) },
      uReDipProgress: { value: -1 },
      uReDipColor: { value: new THREE.Color(0x6b3516) },
    },
    depthTest: false,
    depthWrite: false,
  });
  const scene4 = new THREE.Scene();
  scene4.add(new THREE.Mesh(fsGeo, pass4Mat));

  const hudMat = new THREE.ShaderMaterial({
    vertexShader: QUAD_VERT,
    fragmentShader: HUD_PASS_FRAG,
    uniforms: { tHud: { value: fallbackClear } },
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const sceneHud = new THREE.Scene();
  sceneHud.add(new THREE.Mesh(fsGeo, hudMat));

  const loadedTexCache = {};
  loadImgTex('assets/common/bg_mat.jpg', (tex) => {
    loadedTexCache.__wood = tex;
    pass2Mat.uniforms.tWoodBg.value = tex;
  });
  loadImgTex('assets/common/pouch_fg.png', (tex) => {
    loadedTexCache.__pouch = tex;
    pass4Mat.uniforms.tPouchFg.value = tex;
  });
  loadImgTex('assets/common/clay_grain.jpg', (tex) => {
    loadedTexCache.__grain = tex;
    pass2Mat.uniforms.tClayGrain.value = tex;
  }, true);

  let width = 0;
  let height = 0;
  let pixelRatio = 1;
  let contextLost = false;

  const onContextLost = (e) => { e?.preventDefault?.(); contextLost = true; };
  const onContextRestored = () => { contextLost = false; render(); };
  canvas.addEventListener('webglcontextlost', onContextLost, false);
  canvas.addEventListener('webglcontextrestored', onContextRestored, false);

  function setSize(w, h) {
    const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
    if (width === w && height === h && pixelRatio === ratio) return;
    width = Math.max(1, w);
    height = Math.max(1, h);
    pixelRatio = ratio;
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);

    const aspect = width / height;
    const hw = Math.min(0.46, 0.41 / Math.max(0.45, Math.min(1.0, aspect)));
    const hh = Math.min(0.31, hw * aspect * 1.06);
    pouchHalf.set(hw, hh);
    pouchCenter.set(0.5, 0.51);

    const rw = Math.min(720, Math.max(256, Math.round(width * pixelRatio)));
    const rh = Math.min(1440, Math.max(256, Math.round(height * pixelRatio)));
    if (rtScene.width !== rw || rtScene.height !== rh) {
      rtScene.dispose();
      rtScene = makeRT(rw, rh);
      pass4Mat.uniforms.tSceneUnder.value = rtScene.texture;
    }
  }

  function applySku(sku, crustGeo) {
    pass1AMat.uniforms.uStretchGain.value = sku.stretchGain || 1.4;
    pass1AMat.uniforms.uMatProps.value.set(Math.min(1, (sku.shininess || 34) / 80), Math.min(1, (sku.shininess || 34) / 70));
    pass2Mat.uniforms.uShininess.value = sku.shininess || 34.0;
    pass2Mat.uniforms.uSubsurfaceTint.value.set(sku.subsurfaceTint || '#E5A84B');
    grainParams.set(sku.grainBump ?? 0.5, sku.grainColor ?? 0.14, sku.grainScale ?? 3.0);
    pass3Mat.uniforms.uCrumbEdgeColor.value.set(sku.crumbEdgeColor || '#5A2C12');
    fx.setPalette(sku.crustHex ?? 0x6b3516);

    if (crustGeo && sku.crustTex) {
      crustMesh.geometry = crustGeo;
      crustMesh.visible = true;
      if (loadedTexCache[sku.crustTex]) {
        pass3Mat.uniforms.tCrustPhoto.value = loadedTexCache[sku.crustTex];
      } else {
        pass3Mat.uniforms.tCrustPhoto.value = fallbackClear;
        const key = sku.crustTex;
        loadImgTex(key, (tex) => {
          loadedTexCache[key] = tex;
          if (pass3Mat.uniforms.tCrustPhoto.value === fallbackClear || crustMesh.geometry === crustGeo) {
            pass3Mat.uniforms.tCrustPhoto.value = tex;
          }
        });
      }
    } else {
      crustMesh.visible = false;
    }
  }

  function setBagLabelTexture(tex) {
    pass4Mat.uniforms.tBagLabel.value = tex || fallbackClear;
  }

  function setHudTexture(tex) {
    hudMat.uniforms.tHud.value = tex || fallbackClear;
  }

  function setFingers(activeFingers) {
    for (let i = 0; i < 2; i++) {
      const f = activeFingers[i];
      if (f) fingerUniforms[i].set(f.screenU, f.screenV, f.pressure || 1.0, 1.0);
      else fingerUniforms[i].set(0.5, 0.5, 0.0, 0.0);
    }
  }

  function screenUvToPouch(u, v) {
    const px = (u - pouchCenter.x) / pouchHalf.x;
    const py = (v - pouchCenter.y) / pouchHalf.y;
    return { x: px, y: py, inside: Math.abs(px) <= 1.05 && Math.abs(py) <= 1.05 };
  }

  function render() {
    if (contextLost || !width || !height) return;
    posAttr.needsUpdate = true;
    velAttr.needsUpdate = true;
    radAttr.needsUpdate = true;
    colAttr.needsUpdate = true;

    renderer.setRenderTarget(rtThickness);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene1A, orthoCam);

    renderer.setRenderTarget(rtColor);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene1B, orthoCam);

    renderer.setRenderTarget(rtScene);
    renderer.setClearColor(0xf7f3ec, 1);
    renderer.clear();
    renderer.render(scene2, orthoCam);
    if (crustMesh.visible) renderer.render(scene3, orthoCam);

    fx.syncUniforms(pass4Mat.uniforms, {
      cx: pouchCenter.x, cy: pouchCenter.y, hw: pouchHalf.x, hh: pouchHalf.y,
    });

    renderer.setRenderTarget(null);
    renderer.clear();
    renderer.render(scene4, orthoCam);
    renderer.render(sceneHud, orthoCam);
  }

  function dispose() {
    canvas.removeEventListener('webglcontextlost', onContextLost, false);
    canvas.removeEventListener('webglcontextrestored', onContextRestored, false);
    rtThickness.dispose();
    rtColor.dispose();
    rtScene.dispose();
    baseQuad.dispose();
    instGeo.dispose();
    fsGeo.dispose();
    pass1AMat.dispose();
    pass1BMat.dispose();
    pass2Mat.dispose();
    pass3Mat.dispose();
    pass4Mat.dispose();
    hudMat.dispose();
    fallbackWood.dispose();
    fallbackClear.dispose();
    fallbackGrain.dispose();
    for (const k of Object.keys(loadedTexCache)) {
      loadedTexCache[k]?.dispose?.();
      delete loadedTexCache[k];
    }
    renderer.dispose();
  }

  return {
    renderer,
    fx,
    setSize,
    applySku,
    setBagLabelTexture,
    setHudTexture,
    setFingers,
    screenUvToPouch,
    render,
    dispose,
  };
}
