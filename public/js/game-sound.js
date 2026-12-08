/**
 * ==============================================================================
 * 🔊 PIYADE WORLD — OYUN SES EFEKTLERİ SENTEZLEYİCİSİ (game-sound.js)
 * ==============================================================================
 * - Harici ses dosyası gerektirmez; saf Web Audio API ile sesleri üretir.
 * - localStorage["ui-sounds"] === "off" VE localStorage["piyade_eco_sounds"] === "0"
 *   ayarlarına kesin olarak uyar; sekme gizliyse veya kullanıcı etkileşimi yoksa
 *   ses üretmez.
 * - KESİN KURAL: İstemci rastgeleliği kullanmaz; gürültü tamponu deterministik
 *   LCG (Lehmer) üreteci ile üretilir (tamamen kozmetik ses dokusu).
 * ==============================================================================
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(root);
  } else {
    root.GameSound = factory(root);
  }
})(typeof window !== 'undefined' ? window : globalThis, function (global) {
  'use strict';

  let audioCtx = null;
  let masterGain = null;
  let compressor = null;
  let userGestured = false;
  let lcgState = 0x13579bdf;
  const lastPlayedAt = Object.create(null);

  function markGesture() {
    userGestured = true;
  }

  if (typeof global.addEventListener === 'function') {
    global.addEventListener('pointerdown', markGesture, { passive: true });
    global.addEventListener('keydown', markGesture, { passive: true });
  }

  function nextNoiseSample() {
    lcgState = (Math.imul(lcgState, 1664525) + 1013904223) >>> 0;
    return (lcgState / 0x7fffffff) - 1;
  }

  function isSoundEnabled(storageObj) {
    const store = storageObj || (typeof global.localStorage !== 'undefined' ? global.localStorage : null);
    try {
      if (store) {
        if (store.getItem('ui-sounds') === 'off') return false;
        if (store.getItem('piyade_eco_sounds') === '0') return false;
      }
    } catch (_) {}
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      return false;
    }
    return true;
  }

  function throttled(name, minMs) {
    const now = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
    const prev = lastPlayedAt[name] || 0;
    if (now - prev < minMs) return false;
    lastPlayedAt[name] = now;
    return true;
  }

  function ensureAudio() {
    if (!userGestured) return null;
    const Ctor = global.AudioContext || global.webkitAudioContext;
    if (!Ctor) return null;
    if (!audioCtx) {
      try {
        audioCtx = new Ctor();
        compressor = audioCtx.createDynamicsCompressor();
        masterGain = audioCtx.createGain();
        masterGain.gain.value = 0.45;
        masterGain.connect(compressor);
        compressor.connect(audioCtx.destination);
      } catch (_) {
        audioCtx = null;
        return null;
      }
    }
    if (audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function disconnectLater(nodes, sec) {
    const ms = Math.max(40, Math.ceil((sec + 0.05) * 1000));
    if (typeof global.setTimeout === 'function') {
      global.setTimeout(() => {
        nodes.forEach((n) => {
          try {
            if (n && typeof n.disconnect === 'function') n.disconnect();
          } catch (_) {}
        });
      }, ms);
    }
  }

  function tone({ type = 'sine', startHz, endHz = startHz, dur = 0.12, delay = 0, gain = 0.22 }) {
    const ctx = ensureAudio();
    if (!ctx || !masterGain) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, startHz), t0);
    if (endHz !== startHz) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endHz), t0 + dur);
    }
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, gain), t0 + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(masterGain);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
    disconnectLater([osc, g], delay + dur);
  }

  function filteredNoise({ filterType = 'bandpass', freq = 2600, q = 1.6, dur = 0.05, delay = 0, gain = 0.14 }) {
    const ctx = ensureAudio();
    if (!ctx || !masterGain) return;
    const count = Math.max(128, Math.floor(ctx.sampleRate * (dur + 0.01)));
    const buf = ctx.createBuffer(1, count, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < count; i += 1) {
      ch[i] = nextNoiseSample();
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = freq;
    if (filterType === 'bandpass') filter.Q.value = q;
    const g = ctx.createGain();
    const t0 = ctx.currentTime + delay;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(Math.max(0.0002, gain), t0 + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(masterGain);
    src.start(t0);
    src.stop(t0 + dur + 0.015);
    disconnectLater([src, filter, g], delay + dur);
  }

  function play(kind, opts = {}) {
    if (!isSoundEnabled()) return false;
    if (!userGestured) return false;

    switch (kind) {
      case 'tap':
        if (!throttled('tap', 35)) return false;
        tone({ type: 'sine', startHz: 420, endHz: 640, dur: 0.055, gain: 0.14 });
        return true;

      case 'confirm':
        if (!throttled('confirm', 60)) return false;
        tone({ type: 'triangle', startHz: 523.25, endHz: 659.25, dur: 0.1, gain: 0.18 });
        tone({ type: 'triangle', startHz: 783.99, dur: 0.13, delay: 0.06, gain: 0.16 });
        return true;

      case 'win':
      case 'wheelWin':
      case 'slotWin':
      case 'lotteryWin':
        if (!throttled('win', 120)) return false;
        [523.25, 659.25, 783.99, 1046.5].forEach((hz, idx) => {
          tone({ type: 'triangle', startHz: hz, dur: 0.22, delay: idx * 0.075, gain: 0.2 });
        });
        return true;

      case 'lose':
      case 'wheelLose':
        if (!throttled('lose', 120)) return false;
        tone({ type: 'sine', startHz: 280, endHz: 180, dur: 0.22, gain: 0.14 });
        return true;

      case 'rocketLaunch':
        if (!throttled('rocketLaunch', 180)) return false;
        filteredNoise({ filterType: 'bandpass', freq: 520, q: 0.9, dur: 0.32, gain: 0.22 });
        tone({ type: 'sawtooth', startHz: 140, endHz: 520, dur: 0.28, gain: 0.12 });
        return true;

      case 'rocketCrash':
        if (!throttled('rocketCrash', 200)) return false;
        tone({ type: 'sawtooth', startHz: 170, endHz: 38, dur: 0.42, gain: 0.26 });
        filteredNoise({ filterType: 'lowpass', freq: 720, dur: 0.45, gain: 0.3 });
        filteredNoise({ filterType: 'bandpass', freq: 1900, q: 1.2, dur: 0.18, delay: 0.04, gain: 0.16 });
        return true;

      case 'rocketCashout':
        if (!throttled('rocketCashout', 120)) return false;
        [587.33, 783.99, 1174.66].forEach((hz, idx) => {
          tone({ type: 'triangle', startHz: hz, dur: 0.2, delay: idx * 0.065, gain: 0.2 });
        });
        return true;

      case 'wheelTick':
        if (!throttled('wheelTick', 28)) return false;
        tone({ type: 'triangle', startHz: 920, endHz: 460, dur: 0.028, gain: 0.16 });
        filteredNoise({ filterType: 'highpass', freq: 3800, dur: 0.015, gain: 0.09 });
        return true;

      case 'coinFlip':
        if (!throttled('coinFlip', 140)) return false;
        tone({ type: 'sine', startHz: 1680, endHz: 2420, dur: 0.11, gain: 0.16 });
        tone({ type: 'sine', startHz: 2420, endHz: 1960, dur: 0.14, delay: 0.09, gain: 0.12 });
        return true;

      case 'coinLand':
        if (!throttled('coinLand', 80)) return false;
        tone({ type: 'triangle', startHz: 1320, endHz: 880, dur: 0.08, gain: 0.18 });
        return true;

      case 'slotTick':
        if (!throttled('slotTick', 42)) return false;
        tone({ type: 'square', startHz: 540, endHz: 320, dur: 0.02, gain: 0.06 });
        return true;

      case 'slotStop': {
        const reelIdx = Math.max(0, Math.min(2, Number(opts.reelIndex || 0)));
        const baseHz = 190 + reelIdx * 36;
        tone({ type: 'triangle', startHz: baseHz * 1.4, endHz: baseHz, dur: 0.09, gain: 0.22 });
        filteredNoise({ filterType: 'lowpass', freq: 900, dur: 0.04, gain: 0.12 });
        return true;
      }

      case 'scratchRub':
        if (!throttled('scratchRub', 55)) return false;
        filteredNoise({
          filterType: 'bandpass',
          freq: 2400 + ((lcgState % 9) * 140),
          q: 1.8,
          dur: 0.042,
          gain: 0.11,
        });
        return true;

      case 'scratchReveal':
        if (!throttled('scratchReveal', 60)) return false;
        tone({ type: 'triangle', startHz: 659.25, endHz: 987.77, dur: 0.14, gain: 0.16 });
        return true;

      case 'scratchFanfare':
        if (!throttled('scratchFanfare', 150)) return false;
        [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((hz, idx) => {
          tone({ type: 'triangle', startHz: hz, dur: 0.28, delay: idx * 0.085, gain: 0.22 });
        });
        return true;

      case 'lotteryBuy':
        if (!throttled('lotteryBuy', 120)) return false;
        tone({ type: 'triangle', startHz: 587.33, dur: 0.12, gain: 0.18 });
        tone({ type: 'triangle', startHz: 880, dur: 0.2, delay: 0.08, gain: 0.2 });
        return true;

      default:
        return false;
    }
  }

  return {
    play,
    isSoundEnabled,
    markGesture,
  };
});
