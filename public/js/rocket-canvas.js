/**
 * ==============================================================================
 * 🚀 PIYADE WORLD — TAÇ ROKETİ CANLI TUVAL MOTORU (rocket-canvas.js)
 * ==============================================================================
 * - Grafik çizgisinin ucunda gümüş-mor taç motifli roket gövdesi + teğet açısında
 *   dönüş + alev ve duman parçacık izi + paralaks yıldız tozu arka planı.
 * - Eğri rengi çarpan yükseldikçe yeşil -> turuncu -> kırmızı tonlarına geçer.
 * - Çöküş (crash): parlama + şok halkası + kıvılcım saçılması + sönük kırmızı eğri.
 * - Çekilme (cashout): roket yeşil iz bırakarak yukarı fırlar.
 * - KESİN KURALLAR:
 *   1) İstemci rastgeleliği kullanılmaz (parçacıklar deterministik sin/LCG).
 *   2) Tüm renkler theme.css değişkenlerinden okunur (sabit hex yok).
 *   3) prefers-reduced-motion: reduce altında statik roket, parçacık/paralaks kapalı.
 * ==============================================================================
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.RocketCanvas = factory();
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

  /**
   * Çarpan ve durumdan kullanılacak theme.css renk değişkenini seçer.
   */
  function resolveRocketColorToken(mult, state) {
    if (state === 'crashed') return '--rocket-crash';
    if (state === 'cashed_out') return '--rocket-cashout';
    const m = Number(mult || 1);
    if (m >= 5) return '--rocket-high';
    if (m >= 2) return '--rocket-mid';
    return '--rocket-low';
  }

  /**
   * İkinci derece Bézier eğrisinin uç noktasını (P2) ve uçtaki kesin teğet açısını hesaplar.
   * B'(1) = 2 * (P2 - P1) olduğundan roket ucu eğriye tam teğet hizalanır.
   */
  function computeRocketCurveGeometry(mult, width, height) {
    const w = Math.max(200, Number(width || 560));
    const h = Math.max(140, Number(height || 240));
    const m = Math.max(1, Number(mult || 1));

    const padL = Math.round(w * 0.065);
    const padR = Math.round(w * 0.13);
    const padT = Math.round(h * 0.17);
    const padB = Math.round(h * 0.13);

    const usableW = Math.max(60, w - padL - padR);
    const usableH = Math.max(50, h - padT - padB);

    // Logaritmik yatay ilerleme ve doygunluğa yumuşak yaklaşan dikey yükselme
    const normX = Math.min(1, Math.log(m) / Math.log(12));
    const normY = Math.min(1, 1 - 1 / Math.pow(m, 0.72));

    const p0 = { x: padL, y: h - padB };
    const p2 = {
      x: padL + Math.max(0.04, normX) * usableW,
      y: h - padB - Math.max(0.03, normY) * usableH,
    };
    const p1 = {
      x: p0.x + (p2.x - p0.x) * 0.66,
      y: p0.y - (p0.y - p2.y) * 0.08,
    };

    const dx = 2 * (p2.x - p1.x);
    const dy = 2 * (p2.y - p1.y);
    const angleRad = Math.atan2(dy, dx);

    return {
      p0,
      p1,
      p2,
      angleRad,
      progress: Math.max(normX, normY),
    };
  }

  /**
   * 36 deterministik paralaks yıldız tozu noktası üretir.
   */
  function buildStarField(count) {
    const stars = [];
    for (let i = 0; i < count; i += 1) {
      const a = ((i * 73 + 19) % 997) / 997;
      const b = ((i * 151 + 43) % 991) / 991;
      const depth = 0.35 + ((i * 29) % 10) / 14;
      const radius = 0.7 + ((i * 17) % 5) * 0.28;
      stars.push({ x: a, y: b, depth, radius });
    }
    return stars;
  }

  function createRocketCanvas(canvas, opts = {}) {
    const stars = buildStarField(36);
    const trail = [];
    const sparks = [];
    let state = 'idle'; // 'idle' | 'flying' | 'crashed' | 'cashed_out'
    let currentMult = 1;
    let phaseTime = 0;
    let eventStartedAt = 0;
    let effectRafId = null;
    let emitCounter = 0;
    let lastWidth = 560;
    let lastHeight = 240;

    function getColors() {
      return {
        bgTop: readToken('--rocket-bg-top', 'rgb(11, 10, 22)'),
        bgBottom: readToken('--rocket-bg-bottom', 'rgb(7, 8, 15)'),
        grid: readToken('--market-chart-grid', 'rgba(255,255,255,0.08)'),
        star: readToken('--rocket-star', 'rgba(216, 180, 254, 0.55)'),
        low: readToken('--rocket-low', 'rgb(16, 185, 129)'),
        mid: readToken('--rocket-mid', 'rgb(245, 158, 11)'),
        high: readToken('--rocket-high', 'rgb(239, 68, 68)'),
        crash: readToken('--rocket-crash', 'rgba(239, 68, 68, 0.72)'),
        cashout: readToken('--rocket-cashout', 'rgb(16, 185, 129)'),
        bodyLight: readToken('--rocket-body-light', 'rgb(241, 245, 249)'),
        bodyDark: readToken('--rocket-body-dark', 'rgb(100, 116, 139)'),
        accent: readToken('--rocket-accent', 'rgb(168, 85, 247)'),
        crown: readToken('--rocket-crown', 'rgb(250, 204, 21)'),
        flameOuter: readToken('--rocket-flame-outer', 'rgb(249, 115, 22)'),
        flameInner: readToken('--rocket-flame-inner', 'rgb(254, 240, 138)'),
        smoke: readToken('--rocket-smoke', 'rgba(196, 181, 253, 0.34)'),
        flash: readToken('--rocket-flash', 'rgba(254, 240, 138, 0.92)'),
      };
    }

    function syncSize() {
      if (!canvas) return { w: 560, h: 240, dpr: 1 };
      const rect = canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : null;
      const w = Math.max(260, Math.round((rect && rect.width) || canvas.width || 560));
      const h = Math.max(180, Math.round((rect && rect.height) || canvas.height || 240));
      const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      lastWidth = w;
      lastHeight = h;
      return { w, h, dpr };
    }

    function emitTrailParticles(x, y, angleRad) {
      if (prefersReducedMotion()) return;
      emitCounter += 1;
      const backX = x - Math.cos(angleRad) * 20;
      const backY = y - Math.sin(angleRad) * 20;
      const spread = (((emitCounter * 37) % 11) - 5) * 0.06;
      const spd = 1.6 + ((emitCounter * 13) % 7) * 0.25;
      trail.push({
        x: backX,
        y: backY,
        vx: -Math.cos(angleRad + spread) * spd,
        vy: -Math.sin(angleRad + spread) * spd,
        life: 1,
        kind: emitCounter % 3 === 0 ? 'smoke' : 'flame',
        size: emitCounter % 3 === 0 ? 5.5 : 3.2,
      });
      if (trail.length > 42) trail.shift();
    }

    function seedCrashSparks(x, y) {
      sparks.length = 0;
      const count = 28;
      for (let i = 0; i < count; i += 1) {
        const theta = (Math.PI * 2 * i) / count + ((i % 3) - 1) * 0.08;
        const speed = 1.8 + ((i * 19) % 10) * 0.42;
        sparks.push({
          x,
          y,
          vx: Math.cos(theta) * speed,
          vy: Math.sin(theta) * speed,
          life: 1,
          size: 2 + (i % 4),
          isCrownShard: i % 5 === 0,
        });
      }
    }

    function drawRocketSprite(ctx, x, y, angleRad, colors, showFlame, tSec) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angleRad);

      // Alev jeti (uçuş veya çekilme esnasında)
      if (showFlame) {
        const flicker = prefersReducedMotion() ? 1 : 0.85 + 0.25 * Math.sin(tSec * 28);
        const flameLen = 20 * flicker;
        // Dış turuncu alev
        ctx.beginPath();
        ctx.moveTo(-16, -5.5);
        ctx.quadraticCurveTo(-16 - flameLen * 0.7, 0, -16 - flameLen, 0);
        ctx.quadraticCurveTo(-16 - flameLen * 0.7, 0, -16, 5.5);
        ctx.closePath();
        ctx.fillStyle = colors.flameOuter;
        ctx.fill();

        // İç parlak çekirdek alev
        ctx.beginPath();
        ctx.moveTo(-15, -3);
        ctx.lineTo(-15 - flameLen * 0.58, 0);
        ctx.lineTo(-15, 3);
        ctx.closePath();
        ctx.fillStyle = colors.flameInner;
        ctx.fill();
      }

      // Üst ve alt mor kanatçıklar
      ctx.fillStyle = colors.accent;
      ctx.beginPath();
      ctx.moveTo(-14, -7);
      ctx.lineTo(-21, -14);
      ctx.lineTo(-6, -8);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(-14, 7);
      ctx.lineTo(-21, 14);
      ctx.lineTo(-6, 8);
      ctx.closePath();
      ctx.fill();

      // Egzoz halkası
      ctx.fillStyle = colors.bodyDark;
      ctx.fillRect(-17, -5.5, 4, 11);

      // Ana gümüş-mor roket gövdesi
      const hullGrad = ctx.createLinearGradient(0, -9, 0, 9);
      hullGrad.addColorStop(0, colors.bodyLight);
      hullGrad.addColorStop(0.55, colors.bodyLight);
      hullGrad.addColorStop(1, colors.bodyDark);
      ctx.fillStyle = hullGrad;
      ctx.beginPath();
      ctx.moveTo(22, 0);
      ctx.quadraticCurveTo(13, -9.5, -14, -8);
      ctx.lineTo(-14, 8);
      ctx.quadraticCurveTo(13, 9.5, 22, 0);
      ctx.closePath();
      ctx.fill();

      // Mor burun konisi
      ctx.fillStyle = colors.accent;
      ctx.beginPath();
      ctx.moveTo(22, 0);
      ctx.quadraticCurveTo(17, -5.2, 11, -6.2);
      ctx.lineTo(11, 6.2);
      ctx.quadraticCurveTo(17, 5.2, 22, 0);
      ctx.closePath();
      ctx.fill();

      // Küçük altın taç amblemi (gövde ortası)
      ctx.fillStyle = colors.crown;
      ctx.beginPath();
      ctx.moveTo(-6, 3.5);
      ctx.lineTo(-7, -2.5);
      ctx.lineTo(-3, 0.5);
      ctx.lineTo(0, -3.5);
      ctx.lineTo(3, 0.5);
      ctx.lineTo(7, -2.5);
      ctx.lineTo(6, 3.5);
      ctx.closePath();
      ctx.fill();

      // Parlayan pencere
      ctx.beginPath();
      ctx.arc(6.5, 0, 2.7, 0, Math.PI * 2);
      ctx.fillStyle = colors.flameInner;
      ctx.fill();
      ctx.strokeStyle = colors.accent;
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.restore();
    }

    function drawFrame(mult, nextState, nowMs) {
      if (!canvas || typeof canvas.getContext !== 'function') return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const { w, h, dpr } = syncSize();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      if (mult !== undefined) currentMult = Math.max(1, Number(mult || 1));
      if (nextState) state = nextState;

      const tSec = (nowMs || Date.now()) / 1000;
      const reduced = prefersReducedMotion();
      const colors = getColors();

      // 1) Derin uzay arka planı
      const bgGrad = ctx.createLinearGradient(0, 0, 0, h);
      bgGrad.addColorStop(0, colors.bgTop);
      bgGrad.addColorStop(1, colors.bgBottom);
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);

      // 2) Paralaks yıldız tozu
      const drift = !reduced && state === 'flying' ? phaseTime * 22 : 0;
      ctx.fillStyle = colors.star;
      for (let i = 0; i < stars.length; i += 1) {
        const s = stars[i];
        const sx = (((s.x * w - drift * s.depth) % w) + w) % w;
        const sy = (((s.y * h + drift * 0.25 * s.depth) % h) + h) % h;
        ctx.globalAlpha = 0.25 + s.depth * 0.45;
        ctx.beginPath();
        ctx.arc(sx, sy, s.radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // 3) Yatay referans ızgarası
      ctx.strokeStyle = colors.grid;
      ctx.lineWidth = 1;
      for (let i = 1; i <= 3; i += 1) {
        const gy = Math.round((h * i) / 4) + 0.5;
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
        ctx.stroke();
      }

      // 4) Eğri geometrisi
      const geom = computeRocketCurveGeometry(currentMult, w, h);
      const { p0, p1, p2, angleRad } = geom;

      // Çarpana göre yumuşak yeşil -> turuncu -> kırmızı geçişli fırça
      let curveStroke;
      if (state === 'crashed') {
        curveStroke = colors.crash;
      } else if (state === 'cashed_out') {
        curveStroke = colors.cashout;
      } else {
        const g = ctx.createLinearGradient(p0.x, p0.y, p2.x, p2.y);
        g.addColorStop(0, colors.low);
        if (currentMult >= 2) {
          g.addColorStop(currentMult >= 5 ? 0.55 : 0.92, colors.mid);
        }
        if (currentMult >= 5) {
          g.addColorStop(1, colors.high);
        }
        curveStroke = g;
      }

      // Eğri altı hafif ışıma dolgusu
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.quadraticCurveTo(p1.x, p1.y, p2.x, p2.y);
      ctx.lineTo(p2.x, p0.y);
      ctx.closePath();
      const fillGrad = ctx.createLinearGradient(0, p2.y, 0, p0.y);
      const activeColor = readToken(resolveRocketColorToken(currentMult, state), colors.low);
      fillGrad.addColorStop(0, activeColor);
      fillGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.globalAlpha = state === 'crashed' ? 0.14 : 0.22;
      ctx.fillStyle = fillGrad;
      ctx.fill();
      ctx.restore();

      // Eğri çizgisi (parlak dış hale + keskin iç hat)
      ctx.save();
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.quadraticCurveTo(p1.x, p1.y, p2.x, p2.y);
      ctx.strokeStyle = activeColor;
      ctx.globalAlpha = state === 'crashed' ? 0.25 : 0.35;
      ctx.lineWidth = 8;
      ctx.stroke();

      ctx.globalAlpha = 1;
      ctx.strokeStyle = curveStroke;
      ctx.lineWidth = 3.5;
      ctx.stroke();
      ctx.restore();

      // 5) Parçacık izi (uçuşta)
      if (!reduced && state === 'flying') {
        phaseTime += 0.016;
        emitTrailParticles(p2.x, p2.y, angleRad);
      }

      for (let i = trail.length - 1; i >= 0; i -= 1) {
        const pt = trail[i];
        pt.x += pt.vx;
        pt.y += pt.vy;
        pt.life -= 0.036;
        if (pt.life <= 0) {
          trail.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.globalAlpha = Math.max(0, pt.life * (pt.kind === 'smoke' ? 0.45 : 0.85));
        ctx.fillStyle = pt.kind === 'smoke' ? colors.smoke : colors.flameOuter;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.size * (pt.kind === 'smoke' ? 1.5 - pt.life * 0.5 : pt.life), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 6) Roket gövdesi / Patlama / Çekilme çıkışı
      if (state === 'crashed') {
        const elapsed = Math.max(0, (nowMs || Date.now()) - eventStartedAt);
        const progress = Math.min(1, elapsed / 850);

        if (!reduced && progress < 1) {
          // Parlama flaşı
          if (progress < 0.25) {
            ctx.save();
            ctx.globalAlpha = (1 - progress / 0.25) * 0.85;
            ctx.fillStyle = colors.flash;
            ctx.beginPath();
            ctx.arc(p2.x, p2.y, 12 + progress * 90, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }

          // Genişleyen şok halkası
          ctx.save();
          ctx.globalAlpha = (1 - progress) * 0.9;
          ctx.strokeStyle = colors.high;
          ctx.lineWidth = Math.max(1, 4 * (1 - progress));
          ctx.beginPath();
          ctx.arc(p2.x, p2.y, 8 + progress * 68, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();

          // Kıvılcım ve parçalar
          for (let i = 0; i < sparks.length; i += 1) {
            const sp = sparks[i];
            const px = sp.x + sp.vx * (elapsed / 16);
            const py = sp.y + sp.vy * (elapsed / 16) + 0.025 * Math.pow(elapsed / 16, 2);
            ctx.save();
            ctx.globalAlpha = Math.max(0, 1 - progress);
            ctx.fillStyle = sp.isCrownShard ? colors.crown : i % 2 === 0 ? colors.flameOuter : colors.high;
            ctx.beginPath();
            ctx.arc(px, py, sp.size * (1 - progress * 0.45), 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        }

        // Çarpışma halkası (statik kalır)
        ctx.save();
        ctx.strokeStyle = colors.high;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(p2.x, p2.y, 8, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = colors.crash;
        ctx.beginPath();
        ctx.arc(p2.x, p2.y, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (state === 'cashed_out') {
        const elapsed = Math.max(0, (nowMs || Date.now()) - eventStartedAt);
        const progress = reduced ? 1 : Math.min(1, elapsed / 680);
        const zoomDist = progress * progress * Math.max(w, h) * 0.55;
        const rx = p2.x + Math.cos(angleRad) * zoomDist;
        const ry = p2.y + Math.sin(angleRad) * zoomDist;

        // Yeşil kaçış izi
        ctx.save();
        ctx.strokeStyle = colors.cashout;
        ctx.lineWidth = 4;
        ctx.globalAlpha = Math.max(0.25, 1 - progress * 0.65);
        ctx.beginPath();
        ctx.moveTo(p2.x, p2.y);
        ctx.lineTo(rx, ry);
        ctx.stroke();
        ctx.restore();

        if (!reduced && progress < 0.96) {
          drawRocketSprite(ctx, rx, ry, angleRad, colors, true, tSec);
        } else {
          // Çekilme noktasında parlak yeşil yıldız işareti
          ctx.save();
          ctx.fillStyle = colors.cashout;
          ctx.beginPath();
          ctx.arc(p2.x, p2.y, 6, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      } else {
        // Bekleme veya aktif uçuş: roket tam eğri ucunda!
        drawRocketSprite(ctx, p2.x, p2.y, angleRad, colors, state === 'flying', tSec);
      }
    }

    function stopEffectLoop() {
      if (effectRafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(effectRafId);
        effectRafId = null;
      }
    }

    function runOneShotEffect(durationMs) {
      stopEffectLoop();
      if (prefersReducedMotion() || typeof requestAnimationFrame !== 'function') {
        drawFrame(currentMult, state, Date.now());
        return;
      }
      const step = () => {
        const now = Date.now();
        drawFrame(currentMult, state, now);
        if (now - eventStartedAt < durationMs) {
          effectRafId = requestAnimationFrame(step);
        } else {
          effectRafId = null;
          drawFrame(currentMult, state, eventStartedAt + durationMs + 50);
        }
      };
      effectRafId = requestAnimationFrame(step);
    }

    return {
      renderFlight(mult) {
        stopEffectLoop();
        drawFrame(mult, 'flying', Date.now());
      },
      renderIdle(mult = 1) {
        stopEffectLoop();
        trail.length = 0;
        drawFrame(mult, 'idle', Date.now());
      },
      triggerCrash(crashMult) {
        currentMult = Math.max(1, Number(crashMult || currentMult || 1));
        state = 'crashed';
        eventStartedAt = Date.now();
        const geom = computeRocketCurveGeometry(currentMult, lastWidth, lastHeight);
        seedCrashSparks(geom.p2.x, geom.p2.y);
        runOneShotEffect(900);
      },
      triggerCashout(cashoutMult) {
        currentMult = Math.max(1, Number(cashoutMult || currentMult || 1));
        state = 'cashed_out';
        eventStartedAt = Date.now();
        runOneShotEffect(720);
      },
      destroy() {
        stopEffectLoop();
        trail.length = 0;
        sparks.length = 0;
      },
    };
  }

  return {
    computeRocketCurveGeometry,
    resolveRocketColorToken,
    createRocketCanvas,
  };
});
