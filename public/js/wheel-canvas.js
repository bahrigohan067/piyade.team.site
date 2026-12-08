/**
 * ==============================================================================
 * 🎡 PIYADE WORLD — TAÇ ÇARKI 48 DİLİMLİ TUVAL MOTORU (wheel-canvas.js)
 * ==============================================================================
 * - Sunucu kataloğundaki kesin 48 dilimli dizilimi (wheel.layout veya
 *   freeWheel.layout) birebir çizer; sabit 8 çip/etiket dizilimi KULLANMAZ.
 * - Kümülatif açı: currentAngleDeg HER dönüşte saat yönünde artarak devam eder,
 *   bitince durduğu açıda KALIR, asla başa (0°) sarmaz veya geri zıplamaz.
 * - Doğru dilim hizalaması:
 *   * 0° konumunda i. dilim, 12 yönünden (üst ibre) saat yönünde
 *     [i * (360/N), (i + 1) * (360/N)) aralığındadır; merkezi (i + 0.5) * sliceArc.
 *   * Çark saat yönünde angleDeg döndüğünde üst ibrenin altında kalan yerel açı:
 *     pointerLocalDeg = (360 - ((angleDeg % 360 + 360) % 360)) % 360.
 *   * Dolayısıyla i. dilimin merkezini üst ibre altına getiren hedef kalıntı:
 *     desiredMod = (360 - (i + 0.5) * sliceArc + jitterDeg) mod 360,
 *     |jitterDeg| <= 0.30 * sliceArc (asla dilim sınırını aşmaz).
 * - KESİN KURALLAR:
 *   1) İstemci rastgeleliği YOK (kozmetik ±%30 dilim içi sapma ve tam tur sayısı
 *      deterministik sayaç/çarpım ile üretilir; sonuç %100 sunucudandır).
 *   2) Tüm renkler theme.css değişkenlerinden okunur (sabit hex yok).
 *   3) Her dilim geçişinde ibre sekmesi + onSliceTick ("tık") sesi tetiklenir.
 *   4) Sunucu hatasında geri sarmadan yumuşakça yavaşlayıp durur.
 * ==============================================================================
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.WheelCanvas = factory();
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  function readToken(name, fallback) {
    if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') return fallback;
    try {
      const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
      return v || fallback;
    } catch (_) {
      return fallback;
    }
  }

  function prefersReducedMotion() {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function normalizeDeg(deg) {
    const m = Number(deg || 0) % 360;
    return m < 0 ? m + 360 : m;
  }

  /**
   * Verilen kümülatif çark açısında (saat yönü derece) üstteki sabit ibrenin
   * hangi dilimin (0..sliceCount-1) üzerinde durduğunu kesin olarak hesaplar.
   */
  function resolveSliceAtAngle(wheelAngleDeg, sliceCount) {
    const n = Math.max(1, Math.floor(Number(sliceCount) || 48));
    const sliceArc = 360 / n;
    const norm = normalizeDeg(wheelAngleDeg);
    const pointerLocalDeg = (360 - norm) % 360;
    const idx = Math.floor(pointerLocalDeg / sliceArc) % n;
    return idx < 0 ? idx + n : idx;
  }

  /**
   * Dilim indeksinin merkezini üst ibre altına getiren temel çark açısını (0..360) döndürür.
   */
  function computeSliceCenterAngle(sliceIndex, sliceCount) {
    const n = Math.max(1, Math.floor(Number(sliceCount) || 48));
    const idx = ((Math.floor(Number(sliceIndex) || 0) % n) + n) % n;
    const sliceArc = 360 / n;
    return normalizeDeg(360 - (idx + 0.5) * sliceArc);
  }

  /**
   * Kümülatif hedef açıyı hesaplar:
   * - currentAngleDeg'den başlar, ASLA geri dönmez (en az minTurns tam saat yönü turu).
   * - jitterRatio: [-0.30, +0.30] aralığına sıkıştırılır (dilim sınırını aşması imkânsız).
   * - extraTurns: 5..7 tam tur.
   */
  function computeWheelSpinTarget({
    currentAngleDeg = 0,
    sliceIndex = 0,
    sliceCount = 48,
    extraTurns = 6,
    jitterRatio = 0,
  }) {
    const n = Math.max(1, Math.floor(Number(sliceCount) || 48));
    const idx = ((Math.floor(Number(sliceIndex) || 0) % n) + n) % n;
    const sliceArc = 360 / n;
    const clampedJitterRatio = Math.max(-0.3, Math.min(0.3, Number(jitterRatio) || 0));
    const jitterDeg = clampedJitterRatio * sliceArc;
    const turns = Math.max(5, Math.min(7, Math.floor(Number(extraTurns) || 6)));

    const desiredMod = normalizeDeg(360 - (idx + 0.5) * sliceArc + jitterDeg);
    const current = Number(currentAngleDeg) || 0;
    const currentMod = normalizeDeg(current);
    const forwardDelta = (desiredMod - currentMod + 360) % 360;
    const targetAngleDeg = current + turns * 360 + forwardDelta;

    return {
      targetAngleDeg,
      desiredMod,
      jitterDeg,
      sliceArc,
      turns,
      landedSlice: resolveSliceAtAngle(targetAngleDeg, n),
    };
  }

  /**
   * Katalog yerleşimi ile çizilecek dilimlerin birebir dağılım eşliğini hesaplar.
   */
  function countLayoutDistribution(layout, mode = 'paid') {
    const counts = {};
    const list = Array.isArray(layout) ? layout : [];
    for (let i = 0; i < list.length; i += 1) {
      const item = list[i];
      const key = mode === 'free' ? String(item && item.amount !== undefined ? item.amount : item) : String(item && item.mult !== undefined ? item.mult : item);
      counts[key] = (counts[key] || 0) + 1;
    }
    return counts;
  }

  /**
   * Deterministik kozmetik dilim içi sapma (-0.28 .. +0.28) ve tur sayısı (5..7) üretir.
   * Sonucu ETKİLEMEZ, istemci rastgeleliği KULLANMAZ.
   */
  function computeCosmeticSpinParams(spinSeq, sliceIndex) {
    const seed = ((Number(spinSeq) || 1) * 73 + (Number(sliceIndex) || 0) * 31 + 17) % 100;
    const jitterRatio = ((seed / 99) * 2 - 1) * 0.27; // [-0.27, +0.27] ⊂ [-0.30, +0.30]
    const extraTurns = 5 + ((Number(spinSeq) || 0) % 3); // 5, 6 veya 7 tam tur
    return { jitterRatio, extraTurns };
  }

  function resolveSliceStyle(slice, mode) {
    if (mode === 'free') {
      const amt = Number(slice && slice.amount !== undefined ? slice.amount : slice || 0);
      if (amt >= 500) {
        return { bgToken: '--wheel-slice-25x', fgToken: '--wheel-text-dark', label: `👑${amt}` };
      }
      if (amt >= 300) {
        return { bgToken: '--wheel-slice-10x', fgToken: '--wheel-text-light', label: String(amt) };
      }
      if (amt >= 200) {
        return { bgToken: '--wheel-slice-5x', fgToken: '--wheel-text-light', label: String(amt) };
      }
      if (amt >= 125) {
        return { bgToken: '--wheel-slice-mid', fgToken: '--wheel-text-light', label: String(amt) };
      }
      if (amt >= 75) {
        return { bgToken: '--wheel-slice-low', fgToken: '--wheel-text-light', label: String(amt) };
      }
      return { bgToken: '--wheel-slice-05x', fgToken: '--wheel-text-light', label: String(amt) };
    }

    const mult = Number(slice && slice.mult !== undefined ? slice.mult : slice || 0);
    if (mult >= 25) {
      return { bgToken: '--wheel-slice-25x', fgToken: '--wheel-text-dark', label: `👑${mult}x` };
    }
    if (mult >= 10) {
      return { bgToken: '--wheel-slice-10x', fgToken: '--wheel-text-light', label: `${mult}x` };
    }
    if (mult >= 5) {
      return { bgToken: '--wheel-slice-5x', fgToken: '--wheel-text-light', label: `${mult}x` };
    }
    if (mult >= 2) {
      return { bgToken: '--wheel-slice-mid', fgToken: '--wheel-text-light', label: `${mult}x` };
    }
    if (mult >= 1.2) {
      return { bgToken: '--wheel-slice-low', fgToken: '--wheel-text-light', label: `${mult}x` };
    }
    if (mult > 0) {
      return { bgToken: '--wheel-slice-05x', fgToken: '--wheel-text-light', label: `${mult}x` };
    }
    return { bgToken: '--wheel-slice-0x', fgToken: '--wheel-text-muted', label: '0x' };
  }

  function easeOutQuart(t) {
    const inv = 1 - Math.max(0, Math.min(1, t));
    return 1 - inv * inv * inv * inv;
  }

  function createWheelCanvas(canvas, opts = {}) {
    let layout = Array.isArray(opts.layout) ? opts.layout : [];
    let mode = opts.mode === 'free' ? 'free' : 'paid';
    let currentAngleDeg = Number(opts.initialAngleDeg || 0);
    let highlightedSlice = -1;
    let isSpinning = false;
    let spinSeq = 0;
    let rafId = null;
    let preSpinMode = false;
    let preSpinLastTs = 0;
    let preSpinVelDegPerSec = 360;
    let pointerDeflectionDeg = 0;
    let lastPegBucket = Math.floor(currentAngleDeg / (360 / Math.max(1, layout.length || 48)));
    let activeRejectOrDone = null;

    const onSliceTick = typeof opts.onSliceTick === 'function' ? opts.onSliceTick : () => {};

    function getThemeColors() {
      return {
        rimOuter: readToken('--wheel-rim-outer', 'rgb(30, 22, 48)'),
        rimInner: readToken('--wheel-rim-inner', 'rgb(168, 85, 247)'),
        pin: readToken('--wheel-pin', 'rgb(241, 245, 249)'),
        divider: readToken('--wheel-divider', 'rgba(7, 8, 12, 0.72)'),
        hubBg: readToken('--wheel-hub-bg', 'rgb(16, 11, 28)'),
        hubRing: readToken('--wheel-hub-ring', 'rgb(250, 204, 21)'),
        hubText: readToken('--wheel-text-light', 'rgb(248, 250, 252)'),
        winGlow: readToken('--wheel-win-glow', 'rgb(250, 204, 21)'),
        pointerFill: readToken('--wheel-pointer-fill', 'rgb(250, 204, 21)'),
        pointerStroke: readToken('--wheel-pointer-stroke', 'rgb(15, 10, 26)'),
        pointerGem: readToken('--accent-primary', 'rgb(168, 85, 247)'),
        textLight: readToken('--wheel-text-light', 'rgb(248, 250, 252)'),
        textDark: readToken('--wheel-text-dark', 'rgb(15, 10, 26)'),
        textMuted: readToken('--wheel-text-muted', 'rgb(148, 163, 184)'),
      };
    }

    function syncSize() {
      if (!canvas) return { size: 360, dpr: 1 };
      const rect = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : null;
      const cssW = Math.round((rect && rect.width) || canvas.width || 360);
      const size = Math.max(240, Math.min(440, cssW || 360));
      const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
      const targetPx = Math.round(size * dpr);
      if (canvas.width !== targetPx || canvas.height !== targetPx) {
        canvas.width = targetPx;
        canvas.height = targetPx;
      }
      return { size, dpr };
    }

    function draw() {
      if (!canvas || typeof canvas.getContext !== 'function') return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const { size, dpr } = syncSize();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);

      const colors = getThemeColors();
      const cx = size / 2;
      const cy = size / 2 + 6; // Üst ibreye ferah alan bırak
      const outerR = size * 0.455;
      const rimWidth = Math.max(8, size * 0.032);
      const wheelR = outerR - rimWidth;
      const hubR = Math.max(24, wheelR * 0.21);
      const n = Math.max(1, layout.length);
      const sliceRad = (Math.PI * 2) / n;

      // 1) Dış çerçeve ve hafif gölge
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
      ctx.fillStyle = colors.rimOuter;
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = colors.rimInner;
      ctx.stroke();
      ctx.restore();

      // 2) Dönen 48 dilimli çark gövdesi
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate((currentAngleDeg * Math.PI) / 180);

      for (let i = 0; i < n; i += 1) {
        const startA = -Math.PI / 2 + i * sliceRad;
        const endA = startA + sliceRad;
        const midA = startA + sliceRad / 2;
        const style = resolveSliceStyle(layout[i], mode);
        const bgColor = readToken(style.bgToken, colors.rimOuter);
        const fgColor = readToken(style.fgToken, colors.textLight);
        const isWinSlice = highlightedSlice === i && !isSpinning;

        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, wheelR, startA, endA);
        ctx.closePath();
        ctx.fillStyle = bgColor;
        ctx.fill();

        // Kazanan dilime parlak iç çerçeve
        if (isWinSlice) {
          ctx.save();
          ctx.strokeStyle = colors.winGlow;
          ctx.lineWidth = 3;
          ctx.stroke();
          ctx.fillStyle = colors.winGlow;
          ctx.globalAlpha = 0.2;
          ctx.fill();
          ctx.restore();
        } else {
          ctx.strokeStyle = colors.divider;
          ctx.lineWidth = 0.85;
          ctx.stroke();
        }

        // Dilim içi etiket (dış kenara hizalı, 48 dilimde bile net okunur)
        ctx.save();
        ctx.rotate(midA);
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = fgColor;
        const fontSize = Math.max(7.5, Math.min(11, wheelR * 0.068));
        ctx.font = `700 ${fontSize.toFixed(1)}px Inter, system-ui, sans-serif`;
        ctx.fillText(style.label, wheelR - 7, 0.5);
        ctx.restore();
      }

      // Dilim sınırlarındaki 48 metal pim
      const pinR = wheelR + rimWidth * 0.42;
      ctx.fillStyle = colors.pin;
      for (let i = 0; i < n; i += 1) {
        const a = -Math.PI / 2 + i * sliceRad;
        const px = Math.cos(a) * pinR;
        const py = Math.sin(a) * pinR;
        ctx.beginPath();
        ctx.arc(px, py, 2.1, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();

      // 3) Merkez taç mührü (sabit)
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, hubR, 0, Math.PI * 2);
      ctx.fillStyle = colors.hubBg;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = colors.hubRing;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, hubR - 5, 0, Math.PI * 2);
      ctx.lineWidth = 1;
      ctx.strokeStyle = colors.rimInner;
      ctx.stroke();

      ctx.fillStyle = colors.hubText;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `700 ${Math.round(hubR * 0.72)}px sans-serif`;
      ctx.fillText('👑', cx, cy - 2);
      ctx.font = `800 ${Math.max(7, Math.round(hubR * 0.24))}px Inter, system-ui, sans-serif`;
      ctx.fillText(mode === 'free' ? 'FREE' : 'PIYADE', cx, cy + hubR * 0.52);
      ctx.restore();

      // 4) Üstteki sabit ibre (pim geçtikçe sola doğru hafifçe sekip yaylanır)
      ctx.save();
      const tipY = cy - wheelR + 8;
      const pivotY = cy - outerR - 8;
      ctx.translate(cx, pivotY);
      ctx.rotate((-pointerDeflectionDeg * Math.PI) / 180);

      const ptrLen = tipY - pivotY;
      ctx.beginPath();
      ctx.moveTo(0, ptrLen);
      ctx.lineTo(-10, 2);
      ctx.lineTo(0, -4);
      ctx.lineTo(10, 2);
      ctx.closePath();
      ctx.fillStyle = colors.pointerFill;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = colors.pointerStroke;
      ctx.stroke();

      // İbre elmas perçini
      ctx.beginPath();
      ctx.arc(0, 3, 3.5, 0, Math.PI * 2);
      ctx.fillStyle = colors.pointerGem;
      ctx.fill();
      ctx.restore();
    }

    function stopRaf() {
      if (rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    }

    function checkPegCrossings(angleDeg, kickStrength) {
      const sliceArc = 360 / Math.max(1, layout.length || 48);
      const bucket = Math.floor(angleDeg / sliceArc);
      if (bucket > lastPegBucket) {
        lastPegBucket = bucket;
        pointerDeflectionDeg = Math.min(24, Math.max(6, kickStrength));
        onSliceTick(bucket);
      }
    }

    /**
     * Sunucu yanıtı beklenirken çarkı bulunduğu açıdan saat yönünde yumuşakça başlatır.
     */
    function startPreSpin() {
      if (isSpinning) return;
      highlightedSlice = -1;
      isSpinning = true;
      preSpinMode = true;
      preSpinVelDegPerSec = 320;
      preSpinLastTs = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
      if (prefersReducedMotion() || typeof requestAnimationFrame !== 'function') {
        draw();
        return;
      }
      const step = (now) => {
        if (!preSpinMode) return;
        const dt = Math.min(0.05, Math.max(0.004, (now - preSpinLastTs) / 1000));
        preSpinLastTs = now;
        currentAngleDeg += preSpinVelDegPerSec * dt;
        checkPegCrossings(currentAngleDeg, 16);
        pointerDeflectionDeg *= 0.82;
        draw();
        rafId = requestAnimationFrame(step);
      };
      rafId = requestAnimationFrame(step);
    }

    /**
     * Sunucudan hata geldiğinde geri sarmadan bulunduğu yerden yumuşakça yavaşlayıp durur.
     */
    function decelerateOnError() {
      preSpinMode = false;
      stopRaf();
      if (!isSpinning) return Promise.resolve();
      if (prefersReducedMotion() || typeof requestAnimationFrame !== 'function') {
        isSpinning = false;
        pointerDeflectionDeg = 0;
        draw();
        return Promise.resolve();
      }
      const startAngle = currentAngleDeg;
      const coastDeg = 140;
      const durationMs = 680;
      const t0 = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
      return new Promise((resolve) => {
        const step = (now) => {
          const p = Math.min(1, (now - t0) / durationMs);
          currentAngleDeg = startAngle + coastDeg * easeOutQuart(p);
          checkPegCrossings(currentAngleDeg, 12 * (1 - p));
          pointerDeflectionDeg *= 0.84;
          draw();
          if (p < 1) {
            rafId = requestAnimationFrame(step);
          } else {
            isSpinning = false;
            pointerDeflectionDeg = 0;
            draw();
            resolve();
          }
        };
        rafId = requestAnimationFrame(step);
      });
    }

    /**
     * Çarkı mevcut açısından (ASLA sıfırlamadan!) kesin olarak sunucunun döndüğü
     * sliceIndex dilimine doğru ~4.5 saniyede saat yönünde döndürüp durdurur.
     */
    function spinToSlice(sliceIndex, { durationMs = 4500 } = {}) {
      preSpinMode = false;
      stopRaf();
      isSpinning = true;
      highlightedSlice = -1;
      spinSeq += 1;

      const sliceCount = Math.max(1, layout.length || 48);
      const { jitterRatio, extraTurns } = computeCosmeticSpinParams(spinSeq, sliceIndex);
      const plan = computeWheelSpinTarget({
        currentAngleDeg,
        sliceIndex,
        sliceCount,
        extraTurns,
        jitterRatio,
      });

      const startAngle = currentAngleDeg;
      const totalDelta = plan.targetAngleDeg - startAngle;
      const reduced = prefersReducedMotion();

      if (reduced || typeof requestAnimationFrame !== 'function') {
        currentAngleDeg = plan.targetAngleDeg;
        lastPegBucket = Math.floor(currentAngleDeg / plan.sliceArc);
        pointerDeflectionDeg = 0;
        isSpinning = false;
        highlightedSlice = plan.landedSlice;
        draw();
        return Promise.resolve({
          finalAngleDeg: currentAngleDeg,
          targetAngleDeg: plan.targetAngleDeg,
          landedSlice: plan.landedSlice,
        });
      }

      const startTs = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
      return new Promise((resolve) => {
        activeRejectOrDone = resolve;
        const step = (now) => {
          const elapsed = now - startTs;
          const p = Math.min(1, elapsed / durationMs);
          const eased = easeOutQuart(p);
          const nextAngle = startAngle + totalDelta * eased;
          const speedFactor = Math.max(0.2, 1 - p);
          currentAngleDeg = nextAngle;
          checkPegCrossings(currentAngleDeg, 22 * speedFactor);
          pointerDeflectionDeg *= 0.8;
          draw();

          if (p < 1) {
            rafId = requestAnimationFrame(step);
          } else {
            currentAngleDeg = plan.targetAngleDeg;
            pointerDeflectionDeg = 0;
            isSpinning = false;
            highlightedSlice = plan.landedSlice;
            draw();
            activeRejectOrDone = null;
            resolve({
              finalAngleDeg: currentAngleDeg,
              targetAngleDeg: plan.targetAngleDeg,
              landedSlice: plan.landedSlice,
            });
          }
        };
        rafId = requestAnimationFrame(step);
      });
    }

    function setModeAndLayout(nextMode, nextLayout) {
      if (isSpinning) return false;
      const normalizedMode = nextMode === 'free' ? 'free' : 'paid';
      const changed = normalizedMode !== mode || nextLayout !== layout;
      mode = normalizedMode;
      if (Array.isArray(nextLayout) && nextLayout.length > 0) {
        layout = nextLayout;
      }
      if (changed) {
        highlightedSlice = -1;
        lastPegBucket = Math.floor(currentAngleDeg / (360 / Math.max(1, layout.length || 48)));
      }
      draw();
      return true;
    }

    draw();

    return {
      draw,
      startPreSpin,
      spinToSlice,
      decelerateOnError,
      setModeAndLayout,
      getCurrentAngleDeg: () => currentAngleDeg,
      getLandedSlice: () => resolveSliceAtAngle(currentAngleDeg, layout.length || 48),
      getMode: () => mode,
      getLayout: () => layout,
      isSpinning: () => isSpinning,
      destroy() {
        preSpinMode = false;
        stopRaf();
        if (activeRejectOrDone) {
          const fn = activeRejectOrDone;
          activeRejectOrDone = null;
          fn({ finalAngleDeg: currentAngleDeg, landedSlice: resolveSliceAtAngle(currentAngleDeg, layout.length || 48) });
        }
      },
    };
  }

  return {
    normalizeDeg,
    resolveSliceAtAngle,
    computeSliceCenterAngle,
    computeWheelSpinTarget,
    countLayoutDistribution,
    computeCosmeticSpinParams,
    resolveSliceStyle,
    createWheelCanvas,
  };
});
