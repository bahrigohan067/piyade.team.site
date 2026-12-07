/**
 * ==============================================================================
 * ⚡ PIYADE WORLD — GELİŞMİŞ NEXUS PULSE DASHBOARD KPI ŞERİDİ (economy-kpi.js)
 * ==============================================================================
 * - Saf Vanilla JS + SVG (harici grafik/animasyon kütüphanesi YOK).
 * - Nexus Pulse Dashboard KPIs çekirdeği + canlı borsa geliştirmeleri:
 *   1) Dönem değişiminde her sparkline düğüm düğüm YAY (spring) ile morf olur.
 *   2) Her sayı yeni değerine odometre / count-up ile yuvarlanır (TR biçimi + 1,2 Mn kısaltma + tam değer ipucu).
 *   3) Delta çipleri yön + lowerIsBetter desteği taşır (renk körü için ▲▼▸ zorunlu).
 *   4) İlk görünümde SVG çizim (draw-in); canlı SSE tick'te son noktada nabız halkası + 600ms yeşil/kırmızı parlama.
 *   5) 5. kart: Korku-Açgözlülük yarım daire göstergesi (yaylı iğne).
 *   6) Kart üstünde mini çapraz çizgi ve nokta değeri ipucu; kartlar tıklanınca ilgili sekmeye gider.
 *   7) Boş veride iskelet + "Geçmiş birikiyor"; ekran okuyucu özeti + en çok 10 sn'de bir aria-live duyuru.
 *   8) prefers-reduced-motion'da yay ve nabız kapalı, anlık geçiş.
 * ==============================================================================
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.EconomyKpi = factory();
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const SAMPLE_NODES = 36;
  const SVG_NS = 'http://www.w3.org/2000/svg';

  /**
   * Sayıyı TR/EN biçiminde kısaltmalı (1,2 Mn / 45,6 B) ve tam biçimde döndürür.
   */
  function formatCompactNumber(rawVal, lang = 'tr', { signed = false, suffix = ' Pi' } = {}) {
    const num = Number(rawVal);
    if (!Number.isFinite(num)) return { short: '—', full: '—' };
    const isEn = lang === 'en';
    const locale = isEn ? 'en-US' : 'tr-TR';
    const sign = num > 0 && signed ? '+' : num < 0 ? '−' : '';
    const abs = Math.abs(num);
    const fullNum = Math.round(abs).toLocaleString(locale);
    const full = `${sign}${fullNum}${suffix}`;

    let shortCore;
    if (abs >= 1e9) {
      const scaled = (abs / 1e9).toFixed(abs >= 1e10 ? 1 : 2).replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1');
      shortCore = `${isEn ? scaled : scaled.replace('.', ',')} ${isEn ? 'B' : 'Ml'}`;
    } else if (abs >= 1e6) {
      const scaled = (abs / 1e6).toFixed(abs >= 1e7 ? 1 : 2).replace(/\.0+$/, '').replace(/(\.\d*[1-9])0+$/, '$1');
      shortCore = `${isEn ? scaled : scaled.replace('.', ',')} ${isEn ? 'M' : 'Mn'}`;
    } else if (abs >= 10000) {
      const scaled = (abs / 1e3).toFixed(1).replace(/\.0$/, '');
      shortCore = `${isEn ? scaled : scaled.replace('.', ',')} ${isEn ? 'K' : 'B'}`;
    } else {
      shortCore = fullNum;
    }

    return { short: `${sign}${shortCore}${suffix}`, full };
  }

  /**
   * Delta yüzdesini renk, simge ve lowerIsBetter politikasına göre sınıflandırır.
   */
  function classifyDelta(deltaPct, { lowerIsBetter = false } = {}) {
    const val = Number(deltaPct);
    if (!Number.isFinite(val) || Math.abs(val) < 0.005) {
      return { direction: 'flat', tone: 'flat', arrow: '▸', value: 0 };
    }
    const isUp = val > 0;
    const isGood = lowerIsBetter ? !isUp : isUp;
    return {
      direction: isUp ? 'up' : 'down',
      tone: isGood ? 'up' : 'down',
      arrow: isUp ? '▲' : '▼',
      value: val,
    };
  }

  /**
   * Herhangi bir uzunluktaki sayı dizisini sabit N düğüme (lineer enterpolasyonla) yeniden örnekler.
   * Böylece sparkline morf animasyonu düğüm düğüm pürüzsüz çalışır.
   */
  function resampleSeries(series, targetCount = SAMPLE_NODES) {
    const clean = (Array.isArray(series) ? series : [])
      .map((v) => Number(v))
      .filter((n) => Number.isFinite(n));
    if (clean.length === 0) return [];
    if (clean.length === 1) return Array.from({ length: targetCount }, () => clean[0]);

    const out = new Array(targetCount);
    const lastIdx = clean.length - 1;
    for (let i = 0; i < targetCount; i += 1) {
      const pos = (i * lastIdx) / (targetCount - 1);
      const lo = Math.floor(pos);
      const hi = Math.min(lastIdx, Math.ceil(pos));
      const frac = pos - lo;
      out[i] = clean[lo] + (clean[hi] - clean[lo]) * frac;
    }
    return out;
  }

  /**
   * Düğüm dizisini normalize [0..1] Y koordinatlarına çevirir (0 = alt, 1 = üst).
   */
  function normalizeSeries(values) {
    if (!Array.isArray(values) || values.length === 0) return [];
    let min = values[0];
    let max = values[0];
    for (let i = 1; i < values.length; i += 1) {
      if (values[i] < min) min = values[i];
      if (values[i] > max) max = values[i];
    }
    const span = max - min;
    if (span <= 1e-9) return values.map(() => 0.5);
    return values.map((v) => (v - min) / span);
  }

  /**
   * İki normalize düğüm dizisi arasında t∈[0..1] oranında düğüm düğüm enterpolasyon yapar.
   */
  function interpolateNodes(fromNorm, toNorm, t) {
    const len = Math.max(fromNorm.length, toNorm.length);
    if (len === 0) return [];
    const out = new Array(len);
    for (let i = 0; i < len; i += 1) {
      const a = fromNorm[i] !== undefined ? fromNorm[i] : 0.5;
      const b = toNorm[i] !== undefined ? toNorm[i] : 0.5;
      out[i] = a + (b - a) * t;
    }
    return out;
  }

  /**
   * Normalize düğümlerden pürüzsüz SVG polyline/path ve alan dolgu yolu üretir.
   */
  function buildSparklinePaths(normNodes, width = 160, height = 44, padY = 5) {
    if (!Array.isArray(normNodes) || normNodes.length === 0) {
      return { linePath: '', areaPath: '', points: [] };
    }
    const usableH = Math.max(8, height - padY * 2);
    const stepX = normNodes.length > 1 ? width / (normNodes.length - 1) : 0;
    const pts = normNodes.map((n, idx) => ({
      x: Number((idx * stepX).toFixed(2)),
      y: Number((height - padY - Math.max(0, Math.min(1, n)) * usableH).toFixed(2)),
    }));

    let linePath = `M ${pts[0].x} ${pts[0].y}`;
    for (let i = 1; i < pts.length; i += 1) {
      const prev = pts[i - 1];
      const cur = pts[i];
      const cx = ((prev.x + cur.x) / 2).toFixed(2);
      linePath += ` Q ${prev.x} ${prev.y}, ${cx} ${((prev.y + cur.y) / 2).toFixed(2)}`;
    }
    const last = pts[pts.length - 1];
    linePath += ` L ${last.x} ${last.y}`;
    const areaPath = `${linePath} L ${last.x} ${height} L ${pts[0].x} ${height} Z`;
    return { linePath, areaPath, points: pts };
  }

  /**
   * Korku-Açgözlülük skoru (0..100) için yarım daire iğne açısını (-90..+90 derece) hesaplar.
   */
  function moodScoreToAngle(score) {
    const n = Number(score);
    const clamped = Math.max(0, Math.min(100, Number.isFinite(n) ? n : 50));
    return -90 + (clamped / 100) * 180;
  }

  /**
   * 5 kartlı KPI Şeridi denetleyicisi.
   */
  function createKpiStripController({
    container,
    liveRegion = null,
    lang = 'tr',
    i18n = {},
    onCardClick = null,
    prefersReducedMotion = null,
  } = {}) {
    const isReduced = () => {
      if (typeof prefersReducedMotion === 'function') return Boolean(prefersReducedMotion());
      if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
        return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      }
      return false;
    };

    const cardState = new Map(); // id -> { currentValue, normNodes, rawSeries, gaugeAngle, hasDrawn, rafId, flashTimer }
    let lastAnnounceAt = 0;

    function tr(key, fallback) {
      const parts = key.split('.');
      let cur = i18n;
      for (const p of parts) {
        if (cur && typeof cur === 'object' && p in cur) cur = cur[p];
        else return fallback;
      }
      return typeof cur === 'string' ? cur : fallback;
    }

    function announceThrottled(text) {
      if (!liveRegion || !text) return;
      const now = Date.now();
      if (now - lastAnnounceAt < 10000) return;
      lastAnnounceAt = now;
      liveRegion.textContent = text;
    }

    function buildCardDom(def) {
      const card = document.createElement('div');
      card.className = 'eco-kpi-card';
      card.setAttribute('data-kpi-id', def.id);
      card.setAttribute('tabindex', '0');
      card.setAttribute('role', 'button');
      card.setAttribute('data-target-tab', def.targetTab || 'piyasa');

      const head = document.createElement('div');
      head.className = 'eco-kpi-head';
      const labelEl = document.createElement('span');
      labelEl.className = 'eco-kpi-label';
      labelEl.textContent = def.label;
      const deltaEl = document.createElement('span');
      deltaEl.className = 'eco-delta-chip is-flat';
      deltaEl.textContent = '▸ %0,00';
      head.append(labelEl, deltaEl);

      const valueEl = document.createElement('div');
      valueEl.className = 'eco-kpi-value';
      valueEl.textContent = '—';

      const visualWrap = document.createElement('div');
      visualWrap.className = 'eco-kpi-visual';

      const srSummary = document.createElement('span');
      srSummary.className = 'sr-only';

      if (def.kind === 'gauge') {
        const svg = document.createElementNS(SVG_NS, 'svg');
        svg.setAttribute('viewBox', '0 0 160 72');
        svg.setAttribute('class', 'eco-gauge-svg');
        svg.setAttribute('aria-hidden', 'true');

        // Arka plan yarım daire arkı
        const trackArc = document.createElementNS(SVG_NS, 'path');
        trackArc.setAttribute('d', 'M 20 62 A 60 60 0 0 1 140 62');
        trackArc.setAttribute('class', 'eco-gauge-track');

        // Renkli bölgeler (Korku -> Nötr -> Açgözlülük)
        const fearArc = document.createElementNS(SVG_NS, 'path');
        fearArc.setAttribute('d', 'M 20 62 A 60 60 0 0 1 56 8');
        fearArc.setAttribute('class', 'eco-gauge-seg eco-gauge-seg--fear');

        const midArc = document.createElementNS(SVG_NS, 'path');
        midArc.setAttribute('d', 'M 58 7 A 60 60 0 0 1 102 7');
        midArc.setAttribute('class', 'eco-gauge-seg eco-gauge-seg--neutral');

        const greedArc = document.createElementNS(SVG_NS, 'path');
        greedArc.setAttribute('d', 'M 104 8 A 60 60 0 0 1 140 62');
        greedArc.setAttribute('class', 'eco-gauge-seg eco-gauge-seg--greed');

        const needleGroup = document.createElementNS(SVG_NS, 'g');
        needleGroup.setAttribute('class', 'eco-gauge-needle-group');
        needleGroup.setAttribute('transform', 'rotate(0 80 62)');

        const needleLine = document.createElementNS(SVG_NS, 'line');
        needleLine.setAttribute('x1', '80');
        needleLine.setAttribute('y1', '62');
        needleLine.setAttribute('x2', '80');
        needleLine.setAttribute('y2', '16');
        needleLine.setAttribute('class', 'eco-gauge-needle');

        const hub = document.createElementNS(SVG_NS, 'circle');
        hub.setAttribute('cx', '80');
        hub.setAttribute('cy', '62');
        hub.setAttribute('r', '5');
        hub.setAttribute('class', 'eco-gauge-hub');

        needleGroup.append(needleLine);
        svg.append(trackArc, fearArc, midArc, greedArc, needleGroup, hub);
        visualWrap.append(svg);

        card._refs = { labelEl, deltaEl, valueEl, visualWrap, srSummary, needleGroup };
      } else {
        const svg = document.createElementNS(SVG_NS, 'svg');
        svg.setAttribute('viewBox', '0 0 160 44');
        svg.setAttribute('preserveAspectRatio', 'none');
        svg.setAttribute('class', 'eco-spark-svg');
        svg.setAttribute('aria-hidden', 'true');

        const defs = document.createElementNS(SVG_NS, 'defs');
        const grad = document.createElementNS(SVG_NS, 'linearGradient');
        const gradId = `ecoSparkGrad_${def.id}`;
        grad.setAttribute('id', gradId);
        grad.setAttribute('x1', '0');
        grad.setAttribute('y1', '0');
        grad.setAttribute('x2', '0');
        grad.setAttribute('y2', '1');
        const s1 = document.createElementNS(SVG_NS, 'stop');
        s1.setAttribute('offset', '0%');
        s1.setAttribute('class', 'eco-spark-stop-top');
        const s2 = document.createElementNS(SVG_NS, 'stop');
        s2.setAttribute('offset', '100%');
        s2.setAttribute('class', 'eco-spark-stop-bottom');
        grad.append(s1, s2);
        defs.append(grad);

        const areaPath = document.createElementNS(SVG_NS, 'path');
        areaPath.setAttribute('class', 'eco-spark-area');
        areaPath.setAttribute('fill', `url(#${gradId})`);

        const linePath = document.createElementNS(SVG_NS, 'path');
        linePath.setAttribute('class', 'eco-spark-line');

        const pulseRing = document.createElementNS(SVG_NS, 'circle');
        pulseRing.setAttribute('class', 'eco-spark-pulse-ring');
        pulseRing.setAttribute('r', '4');

        const endDot = document.createElementNS(SVG_NS, 'circle');
        endDot.setAttribute('class', 'eco-spark-end-dot');
        endDot.setAttribute('r', '3');

        const hoverLine = document.createElementNS(SVG_NS, 'line');
        hoverLine.setAttribute('class', 'eco-spark-hover-line');
        hoverLine.setAttribute('y1', '0');
        hoverLine.setAttribute('y2', '44');
        hoverLine.setAttribute('hidden', '');

        const hoverDot = document.createElementNS(SVG_NS, 'circle');
        hoverDot.setAttribute('class', 'eco-spark-hover-dot');
        hoverDot.setAttribute('r', '3.5');
        hoverDot.setAttribute('hidden', '');

        svg.append(defs, areaPath, linePath, pulseRing, endDot, hoverLine, hoverDot);

        const hoverTip = document.createElement('div');
        hoverTip.className = 'eco-spark-tip';
        hoverTip.hidden = true;

        const emptyNote = document.createElement('div');
        emptyNote.className = 'eco-spark-empty';
        emptyNote.textContent = tr('kpi.historyAccumulating', lang === 'en' ? 'History accumulating...' : 'Geçmiş birikiyor...');
        emptyNote.hidden = true;

        visualWrap.append(svg, hoverTip, emptyNote);

        // Hover mini çapraz çizgi ve o noktanın değeri
        visualWrap.addEventListener('pointermove', (ev) => {
          const st = cardState.get(def.id);
          if (!st || !st.rawSeries || st.rawSeries.length < 2) return;
          const rect = svg.getBoundingClientRect();
          if (rect.width <= 0) return;
          const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
          const idx = Math.round(ratio * (st.rawSeries.length - 1));
          const val = st.rawSeries[idx];
          const normIdx = Math.round(ratio * (st.currentNorm.length - 1));
          const pts = buildSparklinePaths(st.currentNorm).points;
          const pt = pts[normIdx] || pts[pts.length - 1];
          if (!pt) return;
          hoverLine.setAttribute('x1', String(pt.x));
          hoverLine.setAttribute('x2', String(pt.x));
          hoverLine.removeAttribute('hidden');
          hoverDot.setAttribute('cx', String(pt.x));
          hoverDot.setAttribute('cy', String(pt.y));
          hoverDot.removeAttribute('hidden');
          const fmt = formatCompactNumber(val, lang, { signed: Boolean(def.signed) });
          hoverTip.textContent = fmt.full;
          hoverTip.hidden = false;
        });

        visualWrap.addEventListener('pointerleave', () => {
          hoverLine.setAttribute('hidden', '');
          hoverDot.setAttribute('hidden', '');
          hoverTip.hidden = true;
        });

        card._refs = {
          labelEl,
          deltaEl,
          valueEl,
          visualWrap,
          srSummary,
          svg,
          areaPath,
          linePath,
          pulseRing,
          endDot,
          emptyNote,
        };
      }

      card.append(head, valueEl, visualWrap, srSummary);

      const activate = () => {
        if (typeof onCardClick === 'function') {
          onCardClick(def.id, def.targetTab || 'piyasa');
        }
      };
      card.addEventListener('click', activate);
      card.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          activate();
        }
      });

      return card;
    }

    function ensureInitialized(cards) {
      if (!container) return;
      if (container.getAttribute('data-kpi-built') === '1') return;
      container.innerHTML = '';
      for (const def of cards) {
        container.appendChild(buildCardDom(def));
      }
      container.setAttribute('data-kpi-built', '1');
    }

    function flashCard(card, direction) {
      if (!card || isReduced() || (direction !== 'up' && direction !== 'down')) return;
      const cls = direction === 'up' ? 'is-flash-up' : 'is-flash-down';
      card.classList.remove('is-flash-up', 'is-flash-down');
      void card.offsetWidth;
      card.classList.add(cls);
      const st = cardState.get(card.getAttribute('data-kpi-id'));
      if (st) {
        if (st.flashTimer) clearTimeout(st.flashTimer);
        st.flashTimer = setTimeout(() => {
          card.classList.remove('is-flash-up', 'is-flash-down');
        }, 620);
      }
    }

    function updateCards(cards, { isLiveTick = false } = {}) {
      if (!container || !Array.isArray(cards)) return;
      ensureInitialized(cards);
      const reduced = isReduced();
      const summaryParts = [];

      for (const def of cards) {
        const card = container.querySelector(`[data-kpi-id="${def.id}"]`);
        if (!card || !card._refs) continue;
        const refs = card._refs;
        refs.labelEl.textContent = def.label;

        let st = cardState.get(def.id);
        if (!st) {
          st = {
            currentValue: null,
            currentNorm: [],
            rawSeries: [],
            gaugeAngle: 0,
            hasDrawn: false,
            animHandle: null,
            flashTimer: null,
          };
          cardState.set(def.id, st);
        }

        const prevVal = st.currentValue;
        const targetVal = Number(def.value);
        const hasVal = Number.isFinite(targetVal);

        // 5. kart: Korku-Açgözlülük göstergesi
        if (def.kind === 'gauge') {
          const score = hasVal ? Math.max(0, Math.min(100, Math.round(targetVal))) : 50;
          const moodLabel = def.moodLabel || '—';
          refs.valueEl.textContent = `${score} / 100`;
          refs.valueEl.title = `${moodLabel} (${score}/100)`;
          refs.deltaEl.textContent = moodLabel;
          const tone = score >= 60 ? 'up' : score <= 40 ? 'down' : 'flat';
          refs.deltaEl.className = `eco-delta-chip is-${tone}`;
          card.setAttribute('data-tone', tone);

          const fromAngle = st.gaugeAngle;
          const toAngle = moodScoreToAngle(score);
          if (reduced || !st.hasDrawn || !window.NexusSpring) {
            refs.needleGroup.setAttribute('transform', `rotate(${toAngle.toFixed(1)} 80 62)`);
            st.gaugeAngle = toAngle;
          } else {
            if (st.animHandle) st.animHandle.cancel();
            st.animHandle = window.NexusSpring.animate({
              from: fromAngle,
              to: toAngle,
              stiffness: 220,
              damping: 20,
              onUpdate: (ang) => {
                st.gaugeAngle = ang;
                refs.needleGroup.setAttribute('transform', `rotate(${ang.toFixed(1)} 80 62)`);
              },
            });
          }
          st.currentValue = score;
          st.hasDrawn = true;
          refs.srSummary.textContent = `${def.label}: ${score}/100 (${moodLabel})`;
          summaryParts.push(`${def.label} ${score} ${moodLabel}`);
          continue;
        }

        // Sayısal sparkline kartları
        const deltaInfo = classifyDelta(def.deltaPct, { lowerIsBetter: Boolean(def.lowerIsBetter) });
        const absPct = Math.abs(deltaInfo.value).toFixed(2);
        const fmtPct = lang === 'en' ? `${absPct}%` : `%${absPct.replace('.', ',')}`;
        const pctSign = deltaInfo.value > 0.005 ? '+' : deltaInfo.value < -0.005 ? '−' : '';
        refs.deltaEl.textContent = def.deltaText || `${deltaInfo.arrow} ${pctSign}${fmtPct}`;
        refs.deltaEl.className = `eco-delta-chip is-${deltaInfo.tone}`;
        card.setAttribute('data-tone', deltaInfo.tone);

        if (isLiveTick && prevVal !== null && hasVal && targetVal !== prevVal) {
          flashCard(card, targetVal > prevVal ? 'up' : 'down');
        }

        const fmtTarget = hasVal
          ? formatCompactNumber(targetVal, lang, { signed: Boolean(def.signed), suffix: def.suffix ?? ' Pi' })
          : { short: '—', full: '—' };
        refs.valueEl.title = fmtTarget.full;

        // Odometre / count-up sayı yuvarlama
        if (!hasVal || reduced || prevVal === null || !window.NexusSpring) {
          refs.valueEl.textContent = fmtTarget.short;
        } else if (prevVal !== targetVal) {
          const fromNum = prevVal;
          const toNum = targetVal;
          window.NexusSpring.animate({
            from: 0,
            to: 1,
            stiffness: 260,
            damping: 26,
            onUpdate: (t) => {
              const cur = fromNum + (toNum - fromNum) * Math.max(0, Math.min(1, t));
              refs.valueEl.textContent = formatCompactNumber(cur, lang, {
                signed: Boolean(def.signed),
                suffix: def.suffix ?? ' Pi',
              }).short;
            },
            onComplete: () => {
              refs.valueEl.textContent = fmtTarget.short;
            },
          });
        }

        // Sparkline verisi boşsa iskelet / "Geçmiş birikiyor"
        const resampled = resampleSeries(def.series, SAMPLE_NODES);
        const hasSeries = Array.isArray(def.series) && def.series.length >= 2;
        st.rawSeries = Array.isArray(def.series) ? def.series.map(Number).filter(Number.isFinite) : [];

        if (!hasSeries) {
          refs.svg.setAttribute('hidden', '');
          refs.emptyNote.hidden = false;
        } else {
          refs.svg.removeAttribute('hidden');
          refs.emptyNote.hidden = true;

          const targetNorm = normalizeSeries(resampled);
          const prevNorm = st.currentNorm.length === targetNorm.length ? st.currentNorm : targetNorm;

          const renderAt = (nodes) => {
            const { linePath, areaPath, points } = buildSparklinePaths(nodes);
            refs.linePath.setAttribute('d', linePath);
            refs.areaPath.setAttribute('d', areaPath);
            const lastPt = points[points.length - 1];
            if (lastPt) {
              refs.endDot.setAttribute('cx', String(lastPt.x));
              refs.endDot.setAttribute('cy', String(lastPt.y));
              refs.pulseRing.setAttribute('cx', String(lastPt.x));
              refs.pulseRing.setAttribute('cy', String(lastPt.y));
            }
          };

          if (!st.hasDrawn) {
            st.currentNorm = targetNorm;
            renderAt(targetNorm);
            if (!reduced && typeof refs.linePath.getTotalLength === 'function') {
              try {
                const len = refs.linePath.getTotalLength();
                refs.linePath.style.strokeDasharray = `${len}`;
                refs.linePath.style.strokeDashoffset = `${len}`;
                window.NexusSpring &&
                  window.NexusSpring.animate({
                    from: len,
                    to: 0,
                    stiffness: 170,
                    damping: 22,
                    onUpdate: (v) => {
                      refs.linePath.style.strokeDashoffset = `${Math.max(0, v)}`;
                    },
                    onComplete: () => {
                      refs.linePath.style.strokeDasharray = '';
                      refs.linePath.style.strokeDashoffset = '';
                    },
                  });
              } catch (_) {}
            }
          } else if (reduced || !window.NexusSpring) {
            st.currentNorm = targetNorm;
            renderAt(targetNorm);
          } else {
            if (st.animHandle) st.animHandle.cancel();
            const startNodes = [...prevNorm];
            st.animHandle = window.NexusSpring.animate({
              from: 0,
              to: 1,
              stiffness: 240,
              damping: 24,
              onUpdate: (t) => {
                const blended = interpolateNodes(startNodes, targetNorm, t);
                st.currentNorm = blended;
                renderAt(blended);
              },
              onComplete: () => {
                st.currentNorm = targetNorm;
                renderAt(targetNorm);
              },
            });
          }

          if (isLiveTick && !reduced) {
            refs.pulseRing.classList.remove('is-pulsing');
            void refs.pulseRing.offsetWidth;
            refs.pulseRing.classList.add('is-pulsing');
          }
        }

        st.currentValue = hasVal ? targetVal : null;
        st.hasDrawn = true;
        refs.srSummary.textContent = `${def.label}: ${fmtTarget.full} (${refs.deltaEl.textContent})`;
        summaryParts.push(`${def.label}: ${fmtTarget.short}`);
      }

      if (isLiveTick && summaryParts.length > 0) {
        announceThrottled(summaryParts.slice(0, 3).join(', '));
      }
    }

    return { updateCards };
  }

  return {
    formatCompactNumber,
    classifyDelta,
    resampleSeries,
    normalizeSeries,
    interpolateNodes,
    buildSparklinePaths,
    moodScoreToAngle,
    createKpiStripController,
  };
});
