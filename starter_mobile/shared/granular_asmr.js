// Lightweight Sample-Based Audio Trigger (Zero OscillatorNode / BiquadFilter / Convolver)
// Replace assets/audio/crack.mp3 & squish.mp3 with your own studio recordings!

import * as THREE from 'three';

const CLIPS = {
  crack: 'assets/audio/crack.mp3',
  squish: 'assets/audio/squish.mp3',
};

export function createGranularAsmr() {
  let ctx = null;
  let masterGain = null;
  let paused = false;
  let loadStarted = false;
  let moveAccumPx = 0;
  let lastMoveAt = 0;

  const buffers = {};
  const pools = {};
  const poolIdx = {};
  const loader = new THREE.AudioLoader();

  function initPools() {
    if (Object.keys(pools).length) return;
    for (const k of Object.keys(CLIPS)) {
      const arr = [];
      for (let i = 0; i < 2; i++) {
        try {
          const a = new Audio(CLIPS[k]);
          a.preload = 'auto';
          arr.push(a);
        } catch (_) {}
      }
      pools[k] = arr;
      poolIdx[k] = 0;
    }
  }

  function wake() {
    if (!ctx) {
      const AC = typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null;
      if (AC) {
        try {
          ctx = new AC();
          masterGain = ctx.createGain();
          masterGain.gain.value = paused ? 0 : 1;
          masterGain.connect(ctx.destination);
        } catch (_) {
          ctx = null;
        }
      }
    }
    if (ctx && ctx.state === 'suspended' && !paused) {
      try { ctx.resume(); } catch (_) {}
    }
    if (!loadStarted) {
      loadStarted = true;
      initPools();
      if (ctx) {
        for (const k of Object.keys(CLIPS)) {
          loader.load(CLIPS[k], (buf) => { buffers[k] = buf; }, undefined, () => {});
        }
      }
    }
  }

  function playPool(key, vol) {
    const arr = pools[key];
    if (!arr || !arr.length) return;
    const i = (poolIdx[key] || 0) % arr.length;
    poolIdx[key] = i + 1;
    const a = arr[i];
    try {
      a.volume = Math.max(0, Math.min(1, vol));
      a.currentTime = 0;
      const p = a.play();
      if (p && p.catch) p.catch(() => {});
    } catch (_) {}
  }

  function play(key, rate = 1.0, vol = 0.65, maxDur = 0.36) {
    if (paused || !CLIPS[key]) return;
    wake();
    const buf = buffers[key];
    if (!buf || !ctx || !masterGain) {
      playPool(key, vol * 0.85);
      return;
    }
    try {
      const src = ctx.createBufferSource();
      const g = ctx.createGain();
      src.buffer = buf;
      const safeRate = Math.max(0.6, Math.min(1.8, rate || 1.0));
      const t = ctx.currentTime;
      const dur = Math.min(maxDur, (buf.duration || 0.24) / safeRate);
      src.playbackRate.setValueAtTime(safeRate, t);
      g.gain.setValueAtTime(Math.max(0.03, Math.min(1.0, vol)), t);
      g.gain.linearRampToValueAtTime(0.0001, t + dur);
      src.connect(g);
      g.connect(masterGain);
      src.start(t);
    } catch (_) {}
  }

  return {
    wake,
    pause() {
      paused = true;
      moveAccumPx = 0;
      if (masterGain && ctx) {
        try { masterGain.gain.setValueAtTime(0, ctx.currentTime); } catch (_) {}
      }
      if (ctx && ctx.state === 'running') {
        try { ctx.suspend(); } catch (_) {}
      }
    },
    resume() {
      paused = false;
      if (masterGain && ctx) {
        try { masterGain.gain.setValueAtTime(1, ctx.currentTime); } catch (_) {}
      }
      if (ctx && ctx.state === 'suspended') {
        try { ctx.resume(); } catch (_) {}
      }
    },
    onCrack(strength = 1) {
      play('crack', 0.94 + Math.random() * 0.22, Math.min(0.85, 0.58 + strength * 0.12), 0.24);
    },
    onKneadMove(distPx, speedNorm) {
      if (paused) return;
      moveAccumPx += distPx;
      if (moveAccumPx < 54) return;
      moveAccumPx = 0;
      const now = performance.now();
      if (now - lastMoveAt < 180) return;
      lastMoveAt = now;
      play('squish', 0.88 + Math.random() * 0.18, 0.22 + speedNorm * 0.22, 0.24);
    },
    onReDip() {
      play('squish', 1.12, 0.52, 0.28);
    },
  };
}
