/**
 * ==============================================================================
 * 📈 PIYADE WORLD — KÜTÜPHANESİZ CANVAS BORSA GRAFİK MOTORU (market-chart.js)
 * ==============================================================================
 * - Saf Canvas 2D + Vanilla JS (sıfır harici paket; renkler yalnızca theme.css).
 * - Çizgi/Alan (gradyan dolgu) ve Mum (Candlestick) modları, hacim çubukları,
 *   SMA/EMA göstergeleri, alım/satım işaretleri (▲▼), haber bayrakları (🚩),
 *   iki varlık normalize karşılaştırma, fırça ile yakınlaştırma/kaydırma,
 *   çift tık/çift dokunma sıfırlama, devre kesici kırmızı bandı.
 * - Performans: DPR duyarlı, IntersectionObserver + visibilitychange ile yalnızca
 *   görünürken çizim, düşük donanımda azaltılmış animasyon, LTTB indirgeme.
 * - Erişilebilirlik: gizli veri tablosu + özet, klavye ok tuşlarıyla imleç,
 *   prefers-reduced-motion'da anlık geçiş.
 * ==============================================================================
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MarketChart = factory();
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  /**
   * Büyük seriler için Largest-Triangle-Three-Buckets (LTTB) görsel indirgeme.
   * İlk ve son noktayı korur, her kovada en büyük üçgen alanlı noktayı seçer.
   */
  function lttbDownsample(points, threshold) {
    if (!Array.isArray(points)) return [];
    const maxPts = Math.floor(Number(threshold) || 0);
    if (maxPts < 3 || points.length <= maxPts) return points.slice();

    const sampled = [points[0]];
    const bucketSize = (points.length - 2) / (maxPts - 2);
    let a = 0;

    for (let i = 0; i < maxPts - 2; i += 1) {
      const avgRangeStart = Math.floor((i + 1) * bucketSize) + 1;
      const avgRangeEnd = Math.min(points.length, Math.floor((i + 2) * bucketSize) + 1);
      const avgRangeLen = Math.max(1, avgRangeEnd - avgRangeStart);
      let avgX = 0;
      let avgY = 0;
      for (let j = avgRangeStart; j < avgRangeEnd; j += 1) {
        avgX += Number(points[j].t ?? j);
        avgY += Number(points[j].c ?? points[j].v ?? 0);
      }
      avgX /= avgRangeLen;
      avgY /= avgRangeLen;

      const rangeOffs = Math.floor(i * bucketSize) + 1;
      const rangeTo = Math.min(points.length - 1, Math.floor((i + 1) * bucketSize) + 1);

      const pointAx = Number(points[a].t ?? a);
      const pointAy = Number(points[a].c ?? points[a].v ?? 0);

      let maxArea = -1;
      let nextA = rangeOffs;
      for (let j = rangeOffs; j < rangeTo; j += 1) {
        const px = Number(points[j].t ?? j);
        const py = Number(points[j].c ?? points[j].v ?? 0);
        const area = Math.abs((pointAx - avgX) * (py - pointAy) - (pointAx - px) * (avgY - pointAy)) * 0.5;
        if (area > maxArea) {
          maxArea = area;
          nextA = j;
        }
      }
      sampled.push(points[nextA]);
      a = nextA;
    }

    sampled.push(points[points.length - 1]);
    return sampled;
  }

  /**
   * OHLCV mum dizisini daha büyük bir zaman aralığına (saniye) toplar.
   */
  function aggregateCandles(candles, bucketSec) {
    if (!Array.isArray(candles) || candles.length === 0) return [];
    const stepMs = Math.max(1, Math.floor(Number(bucketSec) || 60)) * 1000;
    const map = new Map();

    for (const raw of candles) {
      const t = Number(raw.t);
      if (!Number.isFinite(t)) continue;
      const bucketTs = Math.floor(t / stepMs) * stepMs;
      const o = Number(raw.o ?? raw.c ?? 0);
      const h = Number(raw.h ?? raw.c ?? 0);
      const l = Number(raw.l ?? raw.c ?? 0);
      const c = Number(raw.c ?? o);
      const v = Number(raw.v ?? 0);

      const existing = map.get(bucketTs);
      if (!existing) {
        map.set(bucketTs, { t: bucketTs, o, h, l, c, v });
      } else {
        existing.h = Math.max(existing.h, h);
        existing.l = Math.min(existing.l, l);
        existing.c = c;
        existing.v += v;
      }
    }

    return Array.from(map.values()).sort((a, b) => a.t - b.t);
  }

  /**
   * Basit Hareketli Ortalama (SMA).
   */
  function computeSMA(values, period = 7) {
    const p = Math.max(1, Math.floor(Number(period) || 7));
    const out = new Array(values.length).fill(null);
    let sum = 0;
    for (let i = 0; i < values.length; i += 1) {
      const v = Number(values[i]);
      if (!Number.isFinite(v)) continue;
      sum += v;
      if (i >= p) sum -= Number(values[i - p]) || 0;
      if (i >= p - 1) out[i] = sum / p;
    }
    return out;
  }

  /**
   * Üstel Hareketli Ortalama (EMA).
   */
  function computeEMA(values, period = 12) {
    const p = Math.max(1, Math.floor(Number(period) || 12));
    const k = 2 / (p + 1);
    const out = new Array(values.length).fill(null);
    let prev = null;
    for (let i = 0; i < values.length; i += 1) {
      const v = Number(values[i]);
      if (!Number.isFinite(v)) continue;
      prev = prev === null ? v : v * k + prev * (1 - k);
      out[i] = prev;
    }
    return out;
  }

  /**
   * İki varlığı başlangıç değerine göre yüzde değişim (%0 tabanlı) cinsine normalize eder.
   */
  function normalizeCompareSeries(series) {
    if (!Array.isArray(series) || series.length === 0) return [];
    const base = Number(series[0].c ?? series[0].v ?? 0);
    if (!Number.isFinite(base) || base <= 0) return series.map((p) => ({ ...p, pct: 0 }));
    return series.map((p) => {
      const val = Number(p.c ?? p.v ?? base);
      return { ...p, pct: ((val - base) / base) * 100 };
    });
  }

  /**
   * Veri / zaman dilimi değişiminde çizgiyi düğüm düğüm morf etmek için enterpolasyon.
   */
  function interpolateSeries(fromVals, toVals, t) {
    const clampedT = Math.max(0, Math.min(1, Number(t) || 0));
    const len = toVals.length;
    if (len === 0) return [];
    if (!Array.isArray(fromVals) || fromVals.length === 0) return toVals.slice();

    const out = new Array(len);
    const lastFrom = fromVals.length - 1;
    for (let i = 0; i < len; i += 1) {
      const pos = len > 1 ? (i * lastFrom) / (len - 1) : 0;
      const lo = Math.floor(pos);
      const hi = Math.min(lastFrom, Math.ceil(pos));
      const frac = pos - lo;
      const startVal = fromVals[lo] + (fromVals[hi] - fromVals[lo]) * frac;
      out[i] = startVal + (toVals[i] - startVal) * clampedT;
    }
    return out;
  }

  /**
   * Yakınlaştırma / kaydırma penceresini güvenli aralığa [0, total-1] sıkıştırır.
   */
  function clampViewport(startIdx, endIdx, totalCount, minSpan = 6) {
    if (totalCount <= 1) return { start: 0, end: Math.max(0, totalCount - 1) };
    const safeMin = Math.min(totalCount, Math.max(2, minSpan));
    let s = Math.max(0, Math.floor(Number(startIdx) || 0));
    let e = Math.min(totalCount - 1, Math.ceil(Number(endIdx) ?? totalCount - 1));
    if (e - s + 1 < safeMin) {
      const mid = Math.floor((s + e) / 2);
      s = Math.max(0, mid - Math.floor(safeMin / 2));
      e = Math.min(totalCount - 1, s + safeMin - 1);
      s = Math.max(0, e - safeMin + 1);
    }
    return { start: s, end: e };
  }

  /**
   * Değer -> Y piksel ve İndeks -> X piksel dönüşüm matematiği (test edilebilir saf fonksiyon).
   */
  function createCoordinateMapper({ width, height, padLeft = 14, padRight = 66, padTop = 18, padBottom = 26, minVal, maxVal, count }) {
    const plotW = Math.max(10, width - padLeft - padRight);
    const plotH = Math.max(10, height - padTop - padBottom);
    const span = Math.max(1e-6, maxVal - minVal);
    const safeCount = Math.max(1, count);

    return {
      plotLeft: padLeft,
      plotRight: padLeft + plotW,
      plotTop: padTop,
      plotBottom: padTop + plotH,
      plotW,
      plotH,
      indexToX(idx) {
        if (safeCount <= 1) return padLeft + plotW / 2;
        return padLeft + (idx / (safeCount - 1)) * plotW;
      },
      xToIndex(px) {
        if (safeCount <= 1) return 0;
        const ratio = (px - padLeft) / plotW;
        return Math.max(0, Math.min(safeCount - 1, Math.round(ratio * (safeCount - 1))));
      },
      valueToY(val) {
        const norm = (val - minVal) / span;
        return padTop + plotH - norm * plotH;
      },
    };
  }

  function readThemePalette() {
    if (typeof window === 'undefined' || typeof document === 'undefined' || typeof getComputedStyle !== 'function') {
      return {};
    }
    const cs = getComputedStyle(document.documentElement);
    const get = (varName) => cs.getPropertyValue(varName).trim();
    return {
      up: get('--market-up'),
      upBright: get('--market-up-bright'),
      upAreaTop: get('--market-up-area-top'),
      upAreaBottom: get('--market-up-area-bottom'),
      down: get('--market-down'),
      downBright: get('--market-down-bright'),
      downAreaTop: get('--market-down-area-top'),
      downAreaBottom: get('--market-down-area-bottom'),
      accent: get('--color-accent'),
      accentAreaTop: get('--market-accent-area-top'),
      accentAreaBottom: get('--market-accent-area-bottom'),
      bg: get('--market-chart-bg'),
      grid: get('--market-chart-grid'),
      axis: get('--market-chart-axis'),
      crosshair: get('--market-chart-crosshair'),
      sma: get('--market-chart-sma'),
      ema: get('--market-chart-ema'),
      compare: get('--market-chart-compare'),
      halt: get('--market-chart-halt'),
      volUp: get('--market-chart-vol-up'),
      volDown: get('--market-chart-vol-down'),
      textPrimary: get('--text-primary'),
      surfaceStrong: get('--market-surface-strong'),
      borderLight: get('--border-light'),
      gold: get('--market-gold'),
      mono: get('--font-mono') || 'monospace',
    };
  }

  function formatChartValue(val, { lang = 'tr', unit = 'Pi', isCompare = false, isMilli = true } = {}) {
    const num = Number(val);
    if (!Number.isFinite(num)) return '—';
    const isEn = lang === 'en';
    if (isCompare) {
      const sign = num > 0.005 ? '+' : num < -0.005 ? '−' : '';
      const s = Math.abs(num).toFixed(2);
      return isEn ? `${sign}${s}%` : `${sign}%${s.replace('.', ',')}`;
    }
    const display = isMilli ? num / 1000 : num;
    const fixed = display >= 1000 ? Math.round(display).toLocaleString(isEn ? 'en-US' : 'tr-TR') : display.toFixed(2);
    const formatted = isEn ? fixed : String(fixed).replace('.', ',');
    return unit ? `${formatted} ${unit}` : formatted;
  }

  function formatTimestamp(ts, lang = 'tr') {
    if (!Number.isFinite(Number(ts))) return '';
    try {
      return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'tr-TR', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(Number(ts)));
    } catch (_) {
      return '';
    }
  }

  /**
   * Canvas Grafik Örneği Oluşturucu.
   */
  function createMarketChart(hostEl, options = {}) {
    const cfg = Object.assign(
      {
        mode: 'line', // 'line' | 'candle'
        lang: 'tr',
        isMilli: true,
        unit: 'Pi',
        showVolume: true,
        showSma: false,
        showEma: false,
        title: '',
        prefersReducedMotion: null,
        maxPointsBeforeDownsample: 360,
      },
      options || {}
    );

    const lowPower =
      typeof navigator !== 'undefined' &&
      Number.isFinite(Number(navigator.hardwareConcurrency)) &&
      Number(navigator.hardwareConcurrency) <= 4;

    const isReduced = () => {
      if (typeof cfg.prefersReducedMotion === 'function') return Boolean(cfg.prefersReducedMotion());
      if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
        return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      }
      return false;
    };

    let candles = [];
    let compareCandles = [];
    let compareLabel = '';
    let markers = []; // [{ ts, side: 'buy'|'sell', label }]
    let newsFlags = []; // [{ ts, headline }]
    let halted = false;

    let viewport = { start: 0, end: 0 };
    let crosshairIdx = null;
    let brushStartX = null;
    let brushCurrentX = null;
    let isPanning = false;
    let panStartX = 0;
    let panStartViewport = null;

    // Animasyon durumu
    let visibleInViewport = true;
    let docVisible = typeof document === 'undefined' ? true : document.visibilityState !== 'hidden';
    let morphProgress = 1;
    let morphFromClose = [];
    let candleBirthScale = 1;
    let pulsePhase = 0;
    let priceTagY = null;
    let rafId = null;
    let dirty = true;
    let lastDrawCount = 0;
    let destroyed = false;

    // DOM Kurulumu
    let canvas = null;
    let ctx = null;
    let tooltipEl = null;
    let srSummaryEl = null;
    let srTableBody = null;
    let resizeObserver = null;
    let intersectionObserver = null;

    if (hostEl && typeof document !== 'undefined') {
      hostEl.innerHTML = '';
      hostEl.classList.add('eco-chart-container');

      canvas = document.createElement('canvas');
      canvas.className = 'eco-chart-canvas';
      canvas.setAttribute('tabindex', '0');
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', cfg.title || (cfg.lang === 'en' ? 'Interactive price chart' : 'Etkileşimli fiyat grafiği'));

      tooltipEl = document.createElement('div');
      tooltipEl.className = 'eco-chart-tooltip';
      tooltipEl.hidden = true;

      srSummaryEl = document.createElement('p');
      srSummaryEl.className = 'sr-only';

      const srTable = document.createElement('table');
      srTable.className = 'sr-only';
      srTable.innerHTML = `<caption>${cfg.title || 'Chart data'}</caption><thead><tr><th>Time</th><th>Open</th><th>High</th><th>Low</th><th>Close</th></tr></thead><tbody></tbody>`;
      srTableBody = srTable.querySelector('tbody');

      hostEl.append(canvas, tooltipEl, srSummaryEl, srTable);
      ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
    }

    function canRenderNow() {
      return !destroyed && visibleInViewport && docVisible;
    }

    function requestDraw() {
      dirty = true;
      if (!canRenderNow()) return;
      if (rafId !== null) return;
      if (typeof requestAnimationFrame === 'function') {
        rafId = requestAnimationFrame(loop);
      } else {
        drawFrame();
      }
    }

    function stopLoop() {
      if (rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    }

    function resizeCanvas() {
      if (!canvas || !hostEl) return;
      const rect = hostEl.getBoundingClientRect();
      const w = Math.max(200, Math.floor(rect.width || 600));
      const h = Math.max(160, Math.floor(rect.height || 260));
      const rawDpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
      const dpr = Math.min(lowPower ? 1.5 : 2, Math.max(1, rawDpr));
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      requestDraw();
    }

    function getVisibleSlice() {
      if (candles.length === 0) return [];
      const vp = clampViewport(viewport.start, viewport.end, candles.length);
      const sliced = candles.slice(vp.start, vp.end + 1);
      const limit = lowPower ? Math.min(180, cfg.maxPointsBeforeDownsample) : cfg.maxPointsBeforeDownsample;
      if (cfg.mode === 'line' && sliced.length > limit) {
        return lttbDownsample(sliced, limit);
      }
      return sliced;
    }

    function syncA11yTable() {
      if (!srSummaryEl || !srTableBody) return;
      if (candles.length === 0) {
        srSummaryEl.textContent = cfg.lang === 'en' ? 'No chart data yet.' : 'Henüz grafik verisi yok.';
        srTableBody.innerHTML = '';
        return;
      }
      const first = candles[0];
      const last = candles[candles.length - 1];
      const diffPct = first.c > 0 ? ((last.c - first.c) / first.c) * 100 : 0;
      const arrow = diffPct > 0.005 ? '▲' : diffPct < -0.005 ? '▼' : '▸';
      srSummaryEl.textContent = `${cfg.title || ''} ${formatChartValue(last.c, cfg)} (${arrow} ${diffPct.toFixed(2)}%)`;

      // En son 12 örneği erişilebilir tabloda tut
      const tail = candles.slice(-12);
      srTableBody.innerHTML = tail
        .map(
          (b) =>
            `<tr><td>${formatTimestamp(b.t, cfg.lang)}</td><td>${formatChartValue(b.o, cfg)}</td><td>${formatChartValue(b.h, cfg)}</td><td>${formatChartValue(b.l, cfg)}</td><td>${formatChartValue(b.c, cfg)}</td></tr>`
        )
        .join('');
    }

    function drawFrame() {
      rafId = null;
      if (!canRenderNow()) return;
      if (!ctx || !canvas) {
        lastDrawCount += 1;
        dirty = false;
        return;
      }

      const dpr = Math.min(lowPower ? 1.5 : 2, Math.max(1, (typeof window !== 'undefined' && window.devicePixelRatio) || 1));
      const width = canvas.width / dpr;
      const height = canvas.height / dpr;
      const palette = readThemePalette();
      const reduced = isReduced();

      ctx.clearRect(0, 0, width, height);

      const slice = getVisibleSlice();
      if (slice.length === 0) {
        ctx.fillStyle = palette.axis || 'rgba(156,163,175,0.8)';
        ctx.font = `13px ${palette.mono}`;
        ctx.textAlign = 'center';
        ctx.fillText(cfg.lang === 'en' ? 'Accumulating market data...' : 'Grafik verisi birikiyor...', width / 2, height / 2);
        dirty = false;
        lastDrawCount += 1;
        return;
      }

      const isCompare = Array.isArray(compareCandles) && compareCandles.length >= 2;
      const mainNorm = isCompare ? normalizeCompareSeries(slice) : slice;
      const compNorm = isCompare ? normalizeCompareSeries(compareCandles.slice(-slice.length)) : [];

      const rawCloseVals = mainNorm.map((b) => (isCompare ? b.pct : b.c));
      const activeVals =
        !reduced && morphProgress < 1 && morphFromClose.length > 0 && cfg.mode === 'line'
          ? interpolateSeries(morphFromClose, rawCloseVals, morphProgress)
          : rawCloseVals;

      // Y aralığını hesapla
      let minVal = Infinity;
      let maxVal = -Infinity;
      for (let i = 0; i < mainNorm.length; i += 1) {
        if (isCompare) {
          minVal = Math.min(minVal, activeVals[i]);
          maxVal = Math.max(maxVal, activeVals[i]);
        } else if (cfg.mode === 'candle') {
          minVal = Math.min(minVal, mainNorm[i].l);
          maxVal = Math.max(maxVal, mainNorm[i].h);
        } else {
          minVal = Math.min(minVal, activeVals[i]);
          maxVal = Math.max(maxVal, activeVals[i]);
        }
      }
      if (isCompare) {
        for (const cb of compNorm) {
          minVal = Math.min(minVal, cb.pct);
          maxVal = Math.max(maxVal, cb.pct);
        }
      }
      const padSpan = Math.max((maxVal - minVal) * 0.12, Math.abs(maxVal) * 0.01 || 1);
      minVal -= padSpan;
      maxVal += padSpan;

      const volBandH = cfg.showVolume && !isCompare ? Math.round(height * 0.18) : 0;
      const mapper = createCoordinateMapper({
        width,
        height: height - volBandH,
        padLeft: 14,
        padRight: 72,
        padTop: 18,
        padBottom: 22,
        minVal,
        maxVal,
        count: mainNorm.length,
      });

      // 1) Devre kesici kırmızı gölgeli bant
      if (halted) {
        ctx.fillStyle = palette.halt;
        ctx.fillRect(mapper.plotLeft, mapper.plotTop, mapper.plotW, mapper.plotH + volBandH);
      }

      // 2) Yatay ızgara ve fiyat ekseni
      ctx.strokeStyle = palette.grid;
      ctx.lineWidth = 1;
      ctx.fillStyle = palette.axis;
      ctx.font = `11px ${palette.mono}`;
      ctx.textAlign = 'left';
      const gridRows = 4;
      for (let i = 0; i <= gridRows; i += 1) {
        const y = mapper.plotTop + (mapper.plotH * i) / gridRows;
        const val = maxVal - ((maxVal - minVal) * i) / gridRows;
        ctx.beginPath();
        ctx.moveTo(mapper.plotLeft, Math.round(y) + 0.5);
        ctx.lineTo(mapper.plotRight, Math.round(y) + 0.5);
        ctx.stroke();
        ctx.fillText(
          formatChartValue(val, { lang: cfg.lang, unit: '', isCompare, isMilli: cfg.isMilli }),
          mapper.plotRight + 6,
          y + 4
        );
      }

      // 3) Hacim çubukları
      if (volBandH > 0) {
        let maxVol = 1;
        for (const b of mainNorm) maxVol = Math.max(maxVol, Number(b.v || 0));
        const barW = Math.max(2, Math.min(12, (mapper.plotW / Math.max(1, mainNorm.length)) * 0.65));
        const volBottom = height - 18;
        for (let i = 0; i < mainNorm.length; i += 1) {
          const b = mainNorm[i];
          const vh = (Number(b.v || 0) / maxVol) * (volBandH - 6);
          const x = mapper.indexToX(i) - barW / 2;
          ctx.fillStyle = b.c >= b.o ? palette.volUp : palette.volDown;
          ctx.fillRect(x, volBottom - vh, barW, vh);
        }
      }

      // 4) Ana seri: Çizgi/Alan veya Mum (Candlestick)
      const isUpTrend = activeVals[activeVals.length - 1] >= activeVals[0];
      const strokeColor = isUpTrend ? palette.up : palette.down;

      if (cfg.mode === 'candle' && !isCompare) {
        const cw = Math.max(3, Math.min(14, (mapper.plotW / Math.max(1, mainNorm.length)) * 0.68));
        for (let i = 0; i < mainNorm.length; i += 1) {
          const b = mainNorm[i];
          const x = mapper.indexToX(i);
          const isLast = i === mainNorm.length - 1;
          const scale = isLast && !reduced ? candleBirthScale : 1;
          const oY = mapper.valueToY(b.o);
          const cY = mapper.valueToY(b.c);
          const hY = mapper.valueToY(b.h);
          const lY = mapper.valueToY(b.l);
          const up = b.c >= b.o;
          const col = up ? palette.up : palette.down;

          ctx.strokeStyle = col;
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.moveTo(x, hY);
          ctx.lineTo(x, lY);
          ctx.stroke();

          const bodyTop = Math.min(oY, cY);
          const bodyH = Math.max(2, Math.abs(cY - oY) * scale);
          ctx.fillStyle = col;
          ctx.fillRect(x - cw / 2, bodyTop, cw, bodyH);
        }
      } else {
        // Gradyan alan dolgusu + çizgi
        ctx.beginPath();
        for (let i = 0; i < activeVals.length; i += 1) {
          const x = mapper.indexToX(i);
          const y = mapper.valueToY(activeVals[i]);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        const grad = ctx.createLinearGradient(0, mapper.plotTop, 0, mapper.plotBottom);
        grad.addColorStop(0, isUpTrend ? palette.upAreaTop : palette.downAreaTop);
        grad.addColorStop(1, isUpTrend ? palette.upAreaBottom : palette.downAreaBottom);

        ctx.save();
        ctx.lineTo(mapper.indexToX(activeVals.length - 1), mapper.plotBottom);
        ctx.lineTo(mapper.indexToX(0), mapper.plotBottom);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.restore();

        ctx.beginPath();
        for (let i = 0; i < activeVals.length; i += 1) {
          const x = mapper.indexToX(i);
          const y = mapper.valueToY(activeVals[i]);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 2.2;
        ctx.lineJoin = 'round';
        ctx.stroke();
      }

      // 5) İkinci varlık karşılaştırma çizgisi
      if (isCompare && compNorm.length > 1) {
        ctx.beginPath();
        for (let i = 0; i < compNorm.length; i += 1) {
          const x = mapper.indexToX(Math.min(mainNorm.length - 1, i));
          const y = mapper.valueToY(compNorm[i].pct);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = palette.compare;
        ctx.lineWidth = 1.8;
        ctx.setLineDash([5, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // 6) SMA ve EMA teknik göstergeleri
      const drawOverlay = (arr, color) => {
        ctx.beginPath();
        let started = false;
        for (let i = 0; i < arr.length; i += 1) {
          if (arr[i] === null) continue;
          const x = mapper.indexToX(i);
          const y = mapper.valueToY(arr[i]);
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      };
      if (cfg.showSma && !isCompare) drawOverlay(computeSMA(rawCloseVals, 7), palette.sma);
      if (cfg.showEma && !isCompare) drawOverlay(computeEMA(rawCloseVals, 12), palette.ema);

      // 7) Kullanıcının alım/satım işaretleri (▲▼) ve haber bayrakları (🚩)
      const findNearestIndex = (ts) => {
        let bestIdx = -1;
        let bestDist = Infinity;
        for (let i = 0; i < mainNorm.length; i += 1) {
          const d = Math.abs(mainNorm[i].t - ts);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = i;
          }
        }
        return bestIdx;
      };

      ctx.font = `12px ${palette.mono}`;
      ctx.textAlign = 'center';
      for (const mk of markers) {
        const idx = findNearestIndex(mk.ts);
        if (idx < 0) continue;
        const x = mapper.indexToX(idx);
        const y = mapper.valueToY(activeVals[idx]);
        ctx.fillStyle = mk.side === 'buy' ? palette.upBright : palette.downBright;
        ctx.fillText(mk.side === 'buy' ? '▲' : '▼', x, mk.side === 'buy' ? y + 14 : y - 8);
      }

      for (const nf of newsFlags) {
        const idx = findNearestIndex(nf.ts);
        if (idx < 0) continue;
        const x = mapper.indexToX(idx);
        ctx.fillStyle = palette.gold;
        ctx.fillText('🚩', x, mapper.plotTop + 12);
      }

      // 8) Son nokta nabız halkası + yaylı fiyat etiketi
      const lastX = mapper.indexToX(activeVals.length - 1);
      const targetLastY = mapper.valueToY(activeVals[activeVals.length - 1]);
      if (priceTagY === null || reduced) {
        priceTagY = targetLastY;
      } else {
        priceTagY += (targetLastY - priceTagY) * 0.25;
      }

      if (!reduced) {
        const ringR = 4 + ((pulsePhase % 1) * 10);
        const ringAlpha = Math.max(0, 1 - (pulsePhase % 1));
        ctx.save();
        ctx.globalAlpha = ringAlpha * 0.65;
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(lastX, targetLastY, ringR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      ctx.fillStyle = strokeColor;
      ctx.beginPath();
      ctx.arc(lastX, targetLastY, 3.6, 0, Math.PI * 2);
      ctx.fill();

      // Sağ kenarda canlı fiyat hapı
      const tagH = 18;
      const tagY = Math.max(mapper.plotTop, Math.min(mapper.plotBottom - tagH, priceTagY - tagH / 2));
      ctx.fillStyle = strokeColor;
      ctx.fillRect(mapper.plotRight + 2, tagY, 68, tagH);
      ctx.fillStyle = palette.textPrimary;
      ctx.font = `bold 10.5px ${palette.mono}`;
      ctx.textAlign = 'left';
      ctx.fillText(
        formatChartValue(activeVals[activeVals.length - 1], { lang: cfg.lang, unit: '', isCompare, isMilli: cfg.isMilli }),
        mapper.plotRight + 6,
        tagY + 12.5
      );

      // 9) Fırça ile yakınlaştırma seçimi
      if (brushStartX !== null && brushCurrentX !== null && Math.abs(brushCurrentX - brushStartX) > 6) {
        const bx = Math.min(brushStartX, brushCurrentX);
        const bw = Math.abs(brushCurrentX - brushStartX);
        ctx.fillStyle = palette.accentAreaTop;
        ctx.fillRect(bx, mapper.plotTop, bw, mapper.plotH);
        ctx.strokeStyle = palette.crosshair;
        ctx.strokeRect(bx, mapper.plotTop, bw, mapper.plotH);
      }

      // 10) Çapraz imleç (Crosshair)
      if (crosshairIdx !== null && crosshairIdx >= 0 && crosshairIdx < mainNorm.length) {
        const cx = mapper.indexToX(crosshairIdx);
        const cy = mapper.valueToY(activeVals[crosshairIdx]);
        ctx.save();
        ctx.strokeStyle = palette.crosshair;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(cx, mapper.plotTop);
        ctx.lineTo(cx, mapper.plotBottom);
        ctx.moveTo(mapper.plotLeft, cy);
        ctx.lineTo(mapper.plotRight, cy);
        ctx.stroke();
        ctx.restore();

        ctx.fillStyle = palette.textPrimary;
        ctx.beginPath();
        ctx.arc(cx, cy, 4, 0, Math.PI * 2);
        ctx.fill();

        if (tooltipEl) {
          const pt = mainNorm[crosshairIdx];
          const firstVal = activeVals[0];
          const curVal = activeVals[crosshairIdx];
          const deltaPct = isCompare ? curVal : firstVal > 0 ? ((curVal - firstVal) / firstVal) * 100 : 0;
          const arrow = deltaPct > 0.005 ? '▲' : deltaPct < -0.005 ? '▼' : '▸';
          const lines = [
            `<strong>${formatChartValue(curVal, { lang: cfg.lang, unit: isCompare ? '' : cfg.unit, isCompare, isMilli: cfg.isMilli })}</strong> (${arrow} ${deltaPct.toFixed(2)}%)`,
            `<span class="eco-chart-tip-time">${formatTimestamp(pt.t, cfg.lang)}</span>`,
          ];
          if (cfg.mode === 'candle' && !isCompare) {
            lines.push(
              `<span class="eco-chart-tip-ohlc">O:${formatChartValue(pt.o, { lang: cfg.lang, unit: '', isMilli: cfg.isMilli })} H:${formatChartValue(pt.h, { lang: cfg.lang, unit: '', isMilli: cfg.isMilli })} L:${formatChartValue(pt.l, { lang: cfg.lang, unit: '', isMilli: cfg.isMilli })}</span>`
            );
          }
          if (isCompare && compNorm[crosshairIdx]) {
            lines.push(`<span class="eco-chart-tip-comp">${compareLabel}: ${formatChartValue(compNorm[crosshairIdx].pct, { lang: cfg.lang, isCompare: true })}</span>`);
          }
          tooltipEl.innerHTML = lines.join('<br>');
          tooltipEl.hidden = false;
          const tipLeft = Math.min(Math.max(8, cx + 12), Math.max(8, width - 190));
          tooltipEl.style.left = `${tipLeft}px`;
          tooltipEl.style.top = `${Math.max(8, cy - 36)}px`;
        }
      } else if (tooltipEl) {
        tooltipEl.hidden = true;
      }

      lastDrawCount += 1;
      dirty = false;
    }

    function loop() {
      rafId = null;
      if (!canRenderNow()) return;

      const reduced = isReduced();
      let keepGoing = false;

      if (!reduced) {
        if (morphProgress < 1) {
          morphProgress = Math.min(1, morphProgress + 0.12);
          dirty = true;
          keepGoing = true;
        }
        if (candleBirthScale < 1) {
          candleBirthScale = Math.min(1, candleBirthScale + 0.14);
          dirty = true;
          keepGoing = true;
        }
        if (candles.length > 0 && !lowPower) {
          pulsePhase += 0.018;
          dirty = true;
          keepGoing = true;
        }
      }

      if (dirty) drawFrame();
      if (keepGoing && canRenderNow() && typeof requestAnimationFrame === 'function') {
        rafId = requestAnimationFrame(loop);
      }
    }

    // Etkileşim olayları (çapraz imleç, fırça yakınlaştırma, kaydırma, çift tık sıfırlama, klavye)
    if (canvas) {
      const getLocalPos = (ev) => {
        const rect = canvas.getBoundingClientRect();
        return { x: ev.clientX - rect.left, y: ev.clientY - rect.top, width: rect.width, height: rect.height };
      };

      canvas.addEventListener('pointerdown', (ev) => {
        const pos = getLocalPos(ev);
        if (ev.shiftKey) {
          isPanning = true;
          panStartX = pos.x;
          panStartViewport = { ...viewport };
        } else {
          brushStartX = pos.x;
          brushCurrentX = pos.x;
        }
      });

      canvas.addEventListener('pointermove', (ev) => {
        const slice = getVisibleSlice();
        if (slice.length === 0) return;
        const pos = getLocalPos(ev);
        const mapper = createCoordinateMapper({
          width: pos.width,
          height: pos.height,
          padLeft: 14,
          padRight: 72,
          minVal: 0,
          maxVal: 1,
          count: slice.length,
        });
        crosshairIdx = mapper.xToIndex(pos.x);

        if (isPanning && panStartViewport) {
          const span = Math.max(1, panStartViewport.end - panStartViewport.start);
          const dxRatio = (pos.x - panStartX) / Math.max(10, mapper.plotW);
          const shift = Math.round(-dxRatio * span);
          const nextStart = Math.max(0, Math.min(candles.length - 1 - span, panStartViewport.start + shift));
          viewport = clampViewport(nextStart, nextStart + span, candles.length);
        } else if (brushStartX !== null) {
          brushCurrentX = pos.x;
        }
        requestDraw();
      });

      const finishPointer = () => {
        if (brushStartX !== null && brushCurrentX !== null && Math.abs(brushCurrentX - brushStartX) > 18) {
          const slice = getVisibleSlice();
          const rect = canvas.getBoundingClientRect();
          const mapper = createCoordinateMapper({
            width: rect.width,
            height: rect.height,
            padLeft: 14,
            padRight: 72,
            minVal: 0,
            maxVal: 1,
            count: slice.length,
          });
          const i1 = mapper.xToIndex(Math.min(brushStartX, brushCurrentX));
          const i2 = mapper.xToIndex(Math.max(brushStartX, brushCurrentX));
          if (i2 - i1 >= 3) {
            const curVp = clampViewport(viewport.start, viewport.end, candles.length);
            const scale = (curVp.end - curVp.start) / Math.max(1, slice.length - 1);
            viewport = clampViewport(curVp.start + Math.round(i1 * scale), curVp.start + Math.round(i2 * scale), candles.length);
          }
        }
        brushStartX = null;
        brushCurrentX = null;
        isPanning = false;
        panStartViewport = null;
        requestDraw();
      };

      canvas.addEventListener('pointerup', finishPointer);
      canvas.addEventListener('pointerleave', () => {
        crosshairIdx = null;
        finishPointer();
      });

      canvas.addEventListener('dblclick', () => {
        viewport = { start: 0, end: Math.max(0, candles.length - 1) };
        requestDraw();
      });

      canvas.addEventListener(
        'wheel',
        (ev) => {
          if (candles.length < 8) return;
          ev.preventDefault();
          const cur = clampViewport(viewport.start, viewport.end, candles.length);
          const span = cur.end - cur.start;
          const delta = ev.deltaY > 0 ? Math.max(2, Math.round(span * 0.15)) : -Math.max(2, Math.round(span * 0.15));
          viewport = clampViewport(cur.start - Math.floor(delta / 2), cur.end + Math.ceil(delta / 2), candles.length);
          requestDraw();
        },
        { passive: false }
      );

      // Klavye ok tuşlarıyla imleç hareketi
      canvas.addEventListener('keydown', (ev) => {
        const slice = getVisibleSlice();
        if (slice.length === 0) return;
        if (ev.key === 'ArrowLeft') {
          ev.preventDefault();
          crosshairIdx = crosshairIdx === null ? slice.length - 1 : Math.max(0, crosshairIdx - 1);
          requestDraw();
        } else if (ev.key === 'ArrowRight') {
          ev.preventDefault();
          crosshairIdx = crosshairIdx === null ? 0 : Math.min(slice.length - 1, crosshairIdx + 1);
          requestDraw();
        } else if (ev.key === 'Home') {
          ev.preventDefault();
          crosshairIdx = 0;
          requestDraw();
        } else if (ev.key === 'End') {
          ev.preventDefault();
          crosshairIdx = slice.length - 1;
          requestDraw();
        } else if (ev.key === 'Escape') {
          crosshairIdx = null;
          viewport = { start: 0, end: Math.max(0, candles.length - 1) };
          requestDraw();
        }
      });
    }

    // Görünürlük gözcüleri: görünmezken çizim KESİNLİKLE yapılmaz
    if (hostEl && typeof IntersectionObserver === 'function') {
      intersectionObserver = new IntersectionObserver((entries) => {
        const entry = entries[0];
        visibleInViewport = Boolean(entry && entry.isIntersecting);
        if (visibleInViewport) requestDraw();
        else stopLoop();
      });
      intersectionObserver.observe(hostEl);
    }

    if (hostEl && typeof ResizeObserver === 'function') {
      resizeObserver = new ResizeObserver(() => resizeCanvas());
      resizeObserver.observe(hostEl);
    }

    const onVisChange = () => {
      docVisible = typeof document === 'undefined' ? true : document.visibilityState !== 'hidden';
      if (docVisible) requestDraw();
      else stopLoop();
    };
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', onVisChange);
    }

    resizeCanvas();

    return {
      setData(newCandles, { animateMorph = true, title = null } = {}) {
        const normalized = (Array.isArray(newCandles) ? newCandles : [])
          .map((b) => ({
            t: Number(b.t ?? b.ts ?? Date.now()),
            o: Number(b.o ?? b.c ?? b.v ?? 0),
            h: Number(b.h ?? b.c ?? b.v ?? 0),
            l: Number(b.l ?? b.c ?? b.v ?? 0),
            c: Number(b.c ?? b.v ?? b.netWorth ?? 0),
            v: Number(b.v ?? 0),
          }))
          .filter((b) => Number.isFinite(b.c));

        if (title !== null) {
          cfg.title = title;
          if (canvas) canvas.setAttribute('aria-label', title);
        }

        if (animateMorph && !isReduced() && candles.length > 1 && normalized.length > 1) {
          morphFromClose = candles.map((c) => c.c);
          morphProgress = 0;
        } else {
          morphFromClose = [];
          morphProgress = 1;
        }

        candles = normalized;
        viewport = { start: 0, end: Math.max(0, candles.length - 1) };
        crosshairIdx = null;
        syncA11yTable();
        requestDraw();
      },

      appendTick(priceVal, ts = Date.now()) {
        const p = Number(priceVal);
        if (!Number.isFinite(p)) return;
        const last = candles[candles.length - 1];
        if (last && ts - last.t < 45000) {
          last.c = p;
          last.h = Math.max(last.h, p);
          last.l = Math.min(last.l, p);
        } else {
          const prevC = last ? last.c : p;
          candles.push({ t: ts, o: prevC, h: Math.max(prevC, p), l: Math.min(prevC, p), c: p, v: 0 });
          if (candles.length > 500) candles.shift();
          candleBirthScale = isReduced() ? 1 : 0.2;
          viewport = { start: 0, end: Math.max(0, candles.length - 1) };
        }
        syncA11yTable();
        requestDraw();
      },

      setCompare(otherCandles, label = '') {
        compareCandles = (Array.isArray(otherCandles) ? otherCandles : []).map((b) => ({
          t: Number(b.t ?? Date.now()),
          c: Number(b.c ?? 0),
        }));
        compareLabel = String(label || '');
        requestDraw();
      },

      setOverlays({ tradeMarkers = null, news = null, isHalted = null } = {}) {
        if (Array.isArray(tradeMarkers)) markers = tradeMarkers;
        if (Array.isArray(news)) newsFlags = news;
        if (typeof isHalted === 'boolean') halted = isHalted;
        requestDraw();
      },

      setMode(nextMode) {
        cfg.mode = nextMode === 'candle' ? 'candle' : 'line';
        requestDraw();
      },

      setIndicators({ sma, ema } = {}) {
        if (typeof sma === 'boolean') cfg.showSma = sma;
        if (typeof ema === 'boolean') cfg.showEma = ema;
        requestDraw();
      },

      resetZoom() {
        viewport = { start: 0, end: Math.max(0, candles.length - 1) };
        requestDraw();
      },

      setVisible(flag) {
        visibleInViewport = Boolean(flag);
        if (visibleInViewport) requestDraw();
        else stopLoop();
      },

      resize: resizeCanvas,
      isRenderActive: () => canRenderNow(),
      getDrawCount: () => lastDrawCount,
      getViewport: () => ({ ...viewport }),

      destroy() {
        destroyed = true;
        stopLoop();
        if (intersectionObserver) intersectionObserver.disconnect();
        if (resizeObserver) resizeObserver.disconnect();
        if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
          document.removeEventListener('visibilitychange', onVisChange);
        }
      },
    };
  }

  return {
    lttbDownsample,
    aggregateCandles,
    computeSMA,
    computeEMA,
    normalizeCompareSeries,
    interpolateSeries,
    clampViewport,
    createCoordinateMapper,
    formatChartValue,
    createMarketChart,
  };
});
