/**
 * ==============================================================================
 * 🎫 PIYADE WORLD — PİYADE KAZI KAZAN BİLET BİLEŞENİ (scratch-ticket.js)
 * ==============================================================================
 * - Temizlenmiş bilet görseli (ticket-bg.webp / ticket-bg-2x.webp) ve ölçülmüş
 *   yüzde (%) hücre koordinatları üzerinde çalışan gerçek kazıma deneyimi.
 * - KESİN GÜVENLİK:
 *   1) Açılmamış hiçbir hücrenin sembolü istemci belleğinde / DOM'da bulunmaz!
 *   2) İlk kazıma fırçasında ilgili hücre için sunucuya POST /action {type:'reveal', cell}
 *      isteği gider; sembol yalnızca sunucu cevabıyla hücre altına yazılır.
 *   3) İstemci rastgeleliği KESİNLİKLE YOKTUR (folyo tozu deterministik sayaçla dağılır).
 *   4) 18+, barkod, seri no veya "PRIZE" metni kesinlikle yer almaz.
 * - Kazıma motoru:
 *   * Hücre genişliğinin ~%14'ü yarıçapında destination-out fırçası.
 *   * 16×16 ucuz ızgara örneklemesi ile >= %55 kazındığında hücre otomatik tam açılır.
 *   * touch-action: none YALNIZCA kazıma tuvalleri üzerindedir (sayfa kaydırması korunur).
 * ==============================================================================
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ScratchTicket = factory();
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const DEFAULT_LAYOUT = Object.freeze({
    width: 571,
    height: 1024,
    aspectRatio: '571 / 1024',
    bg1x: '/img/economy/kazikazan/ticket-bg.webp',
    bg2x: '/img/economy/kazikazan/ticket-bg-2x.webp',
    foilCell: '/img/economy/kazikazan/foil-cell.webp',
    cells: Object.freeze([
      { index: 0, row: 0, col: 0, leftPct: 14.361, topPct: 44.824, widthPct: 18.389, heightPct: 9.961 },
      { index: 1, row: 0, col: 1, leftPct: 40.455, topPct: 44.922, widthPct: 18.739, heightPct: 9.863 },
      { index: 2, row: 0, col: 2, leftPct: 67.426, topPct: 44.727, widthPct: 19.44, heightPct: 9.57 },
      { index: 3, row: 1, col: 0, leftPct: 14.361, topPct: 57.715, widthPct: 18.564, heightPct: 10.059 },
      { index: 4, row: 1, col: 1, leftPct: 40.806, topPct: 57.813, widthPct: 18.389, heightPct: 9.961 },
      { index: 5, row: 1, col: 2, leftPct: 67.426, topPct: 57.129, widthPct: 19.44, heightPct: 10.645 },
      { index: 6, row: 2, col: 0, leftPct: 14.186, topPct: 70.801, widthPct: 19.79, heightPct: 9.961 },
      { index: 7, row: 2, col: 1, leftPct: 40.981, topPct: 70.996, widthPct: 18.564, heightPct: 9.766 },
      { index: 8, row: 2, col: 2, leftPct: 67.426, topPct: 70.215, widthPct: 19.44, heightPct: 10.547 },
    ]),
    footer: Object.freeze({
      leftPct: 9.807,
      topPct: 84.18,
      widthPct: 80.385,
      heightPct: 11.621,
    }),
  });

  const AUTO_REVEAL_THRESHOLD_PCT = 55;

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatPi(val, lang = 'tr', { signed = false } = {}) {
    const n = Number(val);
    if (!Number.isFinite(n)) return '—';
    const sign = signed && n > 0 ? '+' : n < 0 ? '−' : '';
    return `${sign}${Math.round(Math.abs(n)).toLocaleString(lang === 'en' ? 'en-US' : 'tr-TR')} Pi`;
  }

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
   * 16×16 ızgara örneklemesi ile RGBA piksel verisindeki kazınmış (saydam) alan yüzdesini hesaplar.
   */
  function computeScratchedPct(rgbaData, width, height, gridSamples = 16) {
    if (!rgbaData || !width || !height) return 0;
    const steps = Math.max(4, Math.min(32, Math.floor(Number(gridSamples) || 16)));
    let cleared = 0;
    let total = 0;
    for (let gy = 0; gy < steps; gy += 1) {
      const y = Math.min(height - 1, Math.floor(((gy + 0.5) / steps) * height));
      for (let gx = 0; gx < steps; gx += 1) {
        const x = Math.min(width - 1, Math.floor(((gx + 0.5) / steps) * width));
        const alpha = rgbaData[(y * width + x) * 4 + 3];
        total += 1;
        if (alpha < 128) cleared += 1;
      }
    }
    return total > 0 ? Math.round((cleared / total) * 1000) / 10 : 0;
  }

  /**
   * Bot kataloğundan ödül tablosu satırlarını ve isabet sıklığını hesaplar.
   */
  function computePaytableData(gameDef, ticketPrice, lang = 'tr') {
    const price = Math.max(1, Math.floor(Number(ticketPrice) || 50));
    const maxPayout = Number(gameDef && gameDef.maxPayout) || 100000;
    const tiers = Array.isArray(gameDef && gameDef.tiers) ? gameDef.tiers : [];
    const multipliers = Array.isArray(gameDef && gameDef.multipliers) ? gameDef.multipliers : [];
    const hitFrequencyPct = tiers.reduce((sum, t) => sum + (Number(t && t.probabilityPct) || 0), 0);

    const rows = tiers.map((t) => {
      const rawBase = Math.floor(price * Number(t.mult || 0));
      const basePayout = Math.min(maxPayout, rawBase);
      const name =
        (t.name && (lang === 'en' ? t.name.en || t.name.tr : t.name.tr || t.name.en)) || t.id;
      return {
        id: t.id,
        emoji: t.emoji || '🪙',
        name,
        mult: Number(t.mult || 0),
        basePayout,
        probabilityPct: Number(t.probabilityPct || 0),
        multiplierExempt: Boolean(t.multiplierExempt),
      };
    });

    return {
      price,
      maxPayout,
      targetRtpPct: Number((gameDef && gameDef.targetRtpPct) || 91),
      hitFrequencyPct: Math.round(hitFrequencyPct * 100) / 100,
      sessionTtlMin: Number((gameDef && gameDef.sessionTtlMin) || 10),
      rows,
      multipliers,
    };
  }

  function normalizeLayout(rawLayout) {
    if (
      rawLayout &&
      Array.isArray(rawLayout.cells) &&
      rawLayout.cells.length === 9 &&
      rawLayout.footer
    ) {
      return rawLayout;
    }
    return DEFAULT_LAYOUT;
  }

  function createScratchTicketController({
    hostEl,
    gameDef,
    layout: rawLayout,
    lang = 'tr',
    tr,
    locked = false,
    initialPrice = 50,
    activeSession = null,
    lastResult = null,
    isResumedSession = false,
    onSelectPrice,
    onBuyTicket,
    onRevealCell,
    onShowProof,
    playSound = () => {},
  }) {
    const layout = normalizeLayout(rawLayout);
    const prices =
      Array.isArray(gameDef && gameDef.prices) && gameDef.prices.length
        ? gameDef.prices
        : [25, 50, 100, 250];
    let selectedPrice = prices.includes(Number(initialPrice)) ? Number(initialPrice) : prices[1] || prices[0] || 50;
    let active = activeSession || null;
    let settledRes = !active ? lastResult || null : null;
    let busyBuying = false;
    let dustRafId = null;
    let dustCounter = 0;
    const dustParticles = [];
    const cleanupFns = [];
    const requestedKeys = new Set();
    const fullyRevealedKeys = new Set();

    // Folyo dokusunu tek sefer ön-yükle (tüm 9 hücre + çarpan hızlıca çizer)
    let foilImg = null;
    if (typeof Image === 'function') {
      foilImg = new Image();
      foilImg.decoding = 'async';
      foilImg.src = layout.foilCell || DEFAULT_LAYOUT.foilCell;
    }

    function t(key, fallback) {
      return typeof tr === 'function' ? tr(key, fallback) : fallback;
    }

    function getCurrentPrice() {
      if (active) return Number(active.price || active.betAmount || selectedPrice);
      if (settledRes) return Number(settledRes.outcome?.price || settledRes.betAmount || selectedPrice);
      return selectedPrice;
    }

    function getTierMap() {
      const tiers = Array.isArray(gameDef && gameDef.tiers) ? gameDef.tiers : [];
      return new Map(tiers.map((item) => [item.id, item]));
    }

    function stopDustLoop() {
      if (dustRafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(dustRafId);
        dustRafId = null;
      }
      dustParticles.length = 0;
    }

    function cleanupListeners() {
      stopDustLoop();
      cleanupFns.forEach((fn) => {
        try {
          fn();
        } catch (_) {}
      });
      cleanupFns.length = 0;
    }

    function spawnFoilDust(boardEl, clientX, clientY) {
      if (prefersReducedMotion() || !boardEl) return;
      const fxCanvas = boardEl.querySelector('#ecoScratchFxCanvas');
      if (!fxCanvas) return;
      const rect = boardEl.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;

      for (let i = 0; i < 4; i += 1) {
        dustCounter += 1;
        const angle = ((dustCounter * 137) % 360) * (Math.PI / 180);
        const speed = 0.8 + ((dustCounter * 23) % 8) * 0.35;
        dustParticles.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 0.7,
          life: 1,
          size: 1.8 + (dustCounter % 3) * 0.9,
          isPurple: dustCounter % 3 === 0,
        });
      }
      if (dustParticles.length > 72) dustParticles.splice(0, dustParticles.length - 72);

      if (dustRafId === null && typeof requestAnimationFrame === 'function') {
        const step = () => {
          const r = boardEl.getBoundingClientRect();
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          const w = Math.max(100, Math.round(r.width));
          const h = Math.max(100, Math.round(r.height));
          if (fxCanvas.width !== Math.round(w * dpr) || fxCanvas.height !== Math.round(h * dpr)) {
            fxCanvas.width = Math.round(w * dpr);
            fxCanvas.height = Math.round(h * dpr);
          }
          const ctx = fxCanvas.getContext('2d');
          if (!ctx) {
            dustRafId = null;
            return;
          }
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, w, h);

          const silver = readToken('--scratch-dust-silver', 'rgb(226, 232, 240)');
          const purple = readToken('--scratch-dust-purple', 'rgb(192, 132, 252)');

          for (let i = dustParticles.length - 1; i >= 0; i -= 1) {
            const p = dustParticles[i];
            p.x += p.vx;
            p.y += p.vy;
            p.vy += 0.08;
            p.life -= 0.045;
            if (p.life <= 0) {
              dustParticles.splice(i, 1);
              continue;
            }
            ctx.save();
            ctx.globalAlpha = Math.max(0, p.life);
            ctx.fillStyle = p.isPurple ? purple : silver;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }

          if (dustParticles.length > 0) {
            dustRafId = requestAnimationFrame(step);
          } else {
            ctx.clearRect(0, 0, w, h);
            dustRafId = null;
          }
        };
        dustRafId = requestAnimationFrame(step);
      }
    }

    function drawCellFoil(canvas, isMultiplier) {
      if (!canvas || typeof canvas.getContext !== 'function') return;
      const parent = canvas.parentElement;
      const rect = parent && parent.getBoundingClientRect ? parent.getBoundingClientRect() : null;
      const w = Math.max(44, Math.round((rect && rect.width) || (isMultiplier ? 110 : 74)));
      const h = Math.max(36, Math.round((rect && rect.height) || (isMultiplier ? 44 : 74)));
      const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalCompositeOperation = 'source-over';

      const foilA = readToken('--eco-foil-a', 'rgb(71, 85, 105)');
      const foilB = readToken('--eco-foil-b', 'rgb(186, 198, 214)');
      const foilC = readToken('--eco-foil-c', 'rgb(88, 60, 122)');
      const sheen = readToken('--eco-foil-sheen', 'rgba(255, 255, 255, 0.16)');
      const watermarkCol = readToken('--scratch-watermark', 'rgba(15, 10, 26, 0.42)');

      if (!isMultiplier && foilImg && foilImg.complete && foilImg.naturalWidth > 0) {
        ctx.drawImage(foilImg, 0, 0, w, h);
      } else {
        const grad = ctx.createLinearGradient(0, 0, w, h);
        grad.addColorStop(0, foilA);
        grad.addColorStop(0.35, foilB);
        grad.addColorStop(0.68, foilC);
        grad.addColorStop(1, foilA);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);

        ctx.strokeStyle = sheen;
        ctx.lineWidth = 1;
        for (let sx = -h; sx < w + h; sx += 5) {
          ctx.beginPath();
          ctx.moveTo(sx, 0);
          ctx.lineTo(sx - h * 0.5, h);
          ctx.stroke();
        }
      }

      // Hafif PİYADE / ÇARPAN filigranı
      ctx.save();
      ctx.fillStyle = watermarkCol;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `800 ${isMultiplier ? Math.max(9, Math.round(h * 0.3)) : Math.max(8, Math.round(w * 0.14))}px Inter, system-ui, sans-serif`;
      ctx.fillText(isMultiplier ? t('games.scratchMultFoil', 'ÇARPAN') : 'PİYADE', w / 2, isMultiplier ? h / 2 : h * 0.84);
      ctx.restore();
    }

    function buildCellUnderHtml(sym, price, tierMap, isLoading) {
      if (sym) {
        const symName =
          (sym.name && (lang === 'en' ? sym.name.en || sym.name.tr : sym.name.tr || sym.name.en)) ||
          sym.id ||
          '';
        const tierInfo = tierMap.get(sym.id);
        const maxPay = Number((gameDef && gameDef.maxPayout) || 100000);
        const prizeAmt = tierInfo ? Math.min(maxPay, Math.floor(price * Number(tierInfo.mult || 0))) : 0;
        return `
          <span class="eco-st-emoji" aria-hidden="true">${escapeHtml(sym.emoji || '🪙')}</span>
          <span class="eco-st-name">${escapeHtml(symName)}</span>
          ${prizeAmt > 0 ? `<span class="eco-st-prize">${escapeHtml(formatPi(prizeAmt, lang))}</span>` : ''}
        `;
      }
      if (isLoading) {
        return `<span class="eco-st-loading" aria-hidden="true">✦</span>`;
      }
      return `<span class="eco-st-hidden-dot" aria-hidden="true"></span>`;
    }

    function buildResultBannerHtml(res) {
      if (!res) return '';
      const net = Number(res.netDelta ?? Number(res.winAmount || 0) - Number(res.betAmount || 0));
      const winAmt = Number(res.winAmount || 0);
      const outcome = res.outcome || {};
      const winTierId = outcome.winTierId || null;
      const tierMap = getTierMap();
      const winTier = winTierId ? tierMap.get(winTierId) : null;
      const mult = Number(outcome.multiplier || 1);
      const price = Number(outcome.price || res.betAmount || selectedPrice);
      const baseAmt = winTier ? Math.min(Number(gameDef?.maxPayout || 100000), Math.floor(price * Number(winTier.mult || 0))) : 0;

      const isWin = winAmt > 0;
      const cls = net > 0 ? 'is-up' : net < 0 ? 'is-down' : 'is-flat';
      let headline = '';
      let subline = '';
      if (isWin && winTier) {
        const tName = (winTier.name && (lang === 'en' ? winTier.name.en : winTier.name.tr)) || winTier.id;
        headline = `${winTier.emoji || '🎉'} ${t('games.scratchWinHeadline', 'Tebrikler! Kazandın')}: +${formatPi(winAmt, lang)}`;
        subline = winTier.multiplierExempt
          ? `3× ${tName} (${t('games.scratchJackpotNoMult', 'Taç büyük ödülü çarpandan etkilenmez')})`
          : `3× ${tName} (${formatPi(baseAmt, lang)} × ${mult}x)`;
      } else {
        headline = t('games.scratchLoseHeadline', 'Bu bilette 3 eşleşme çıkmadı.');
        subline = `${t('games.scratchNetLabel', 'Net')}: ${formatPi(net, lang, { signed: true })}`;
      }

      const rid = res.roundId || '';
      return `
        <div class="eco-game-result-banner eco-st-result-banner ${cls}" role="status">
          <div class="eco-game-result-main">
            <strong>${escapeHtml(headline)}</strong>
            <span class="eco-st-result-sub">${escapeHtml(subline)}</span>
            ${res.balance !== undefined ? `<span>${escapeHtml(t('games.newBalanceLabel', 'Yeni Bakiye'))}: <strong>${escapeHtml(formatPi(res.balance, lang))}</strong></span>` : ''}
          </div>
          ${rid ? `<button type="button" class="btn btn-secondary btn-xs eco-proof-open-btn" data-proof-id="${escapeHtml(rid)}" data-fx="off">🔐 ${escapeHtml(t('games.proofBtn', 'Kanıt'))}</button>` : ''}
        </div>
      `;
    }

    function buildPaytableCollapseHtml() {
      const price = getCurrentPrice();
      const pt = computePaytableData(gameDef, price, lang);
      const winTierId = settledRes?.outcome?.winTierId || null;

      const rowsHtml = pt.rows
        .map(
          (r) => `
            <div class="eco-paytable-row${winTierId === r.id ? ' is-winning' : ''}">
              <span>
                ${escapeHtml(r.emoji)} ${escapeHtml(r.name)}
                <small class="eco-st-pt-mult">(${r.mult}x${r.multiplierExempt ? ' • ' + escapeHtml(t('games.scratchExemptShort', 'çarpan hariç')) : ''})</small>
              </span>
              <strong>${escapeHtml(formatPi(r.basePayout, lang))}</strong>
            </div>
          `
        )
        .join('');

      const multChips = pt.multipliers
        .map((m) => `<span class="eco-st-mult-chip"><strong>${m.mult}x</strong> %${m.weightPct}</span>`)
        .join('');

      return `
        <div class="ui-collapse glass-card eco-st-paytable-collapse" data-ui-collapse data-collapse-key="oyunlar:scratch-paytable">
          <button type="button" class="ui-collapse-trigger" data-fx="off">
            <span class="ui-collapse-left">
              <span class="ui-collapse-icon" aria-hidden="true">🏆</span>
              <span class="ui-collapse-title">${escapeHtml(t('games.paytableTitle', 'Ödül Tablosu'))} (${escapeHtml(formatPi(price, lang))})</span>
            </span>
            <span class="ui-collapse-right">
              <span class="ui-collapse-badge">RTP %${pt.targetRtpPct}</span>
              <span class="ui-collapse-chevron" aria-hidden="true">▾</span>
            </span>
          </button>
          <div class="ui-collapse-body" hidden>
            <div class="eco-paytable-rows">${rowsHtml}</div>
            <div class="eco-st-pt-meta">
              <div class="eco-st-pt-mults">
                <span class="eco-st-pt-lbl">${escapeHtml(t('games.scratchMultDistLabel', 'Kraliyet Çarpanı Dağılımı'))}:</span>
                <div class="eco-st-mult-chips">${multChips}</div>
              </div>
              <p class="eco-st-pt-note">👑 ${escapeHtml(t('games.scratchJackpotNoMult', 'Taç büyük ödülü çarpandan etkilenmez'))}.</p>
              <div class="eco-st-pt-stats">
                <span>${escapeHtml(t('games.scratchMaxPayoutLabel', 'Üst Ödül'))}: <strong>${escapeHtml(formatPi(pt.maxPayout, lang))}</strong></span>
                <span>${escapeHtml(t('games.scratchHitFreqLabel', 'İsabet Oranı'))}: <strong>%${pt.hitFrequencyPct.toFixed(1)}</strong></span>
                <span>RTP: <strong>%${pt.targetRtpPct}</strong></span>
              </div>
            </div>
          </div>
        </div>
      `;
    }

    function updateCellDomInPlace(cellKey, sym, multVal) {
      if (!hostEl) return;
      const tierMap = getTierMap();
      const price = getCurrentPrice();
      if (cellKey === 'mult') {
        const box = hostEl.querySelector('[data-st-cell="mult"]');
        if (!box) return;
        box.classList.remove('is-loading');
        const valEl = box.querySelector('.eco-st-mult-val');
        if (valEl && multVal != null) valEl.textContent = `${multVal}x`;
        return;
      }
      const cellEl = hostEl.querySelector(`[data-st-cell="${cellKey}"]`);
      if (!cellEl) return;
      cellEl.classList.remove('is-loading');
      const under = cellEl.querySelector('.eco-st-under');
      if (under && sym) {
        under.innerHTML = buildCellUnderHtml(sym, price, tierMap, false);
      }
    }

    function completeFoilReveal(canvas, cellEl) {
      if (!canvas || canvas.dataset.faded === '1') return;
      canvas.dataset.faded = '1';
      canvas.classList.add('is-fading');
      if (cellEl) cellEl.classList.add('is-revealed');
      playSound('scratchReveal');
      const delay = prefersReducedMotion() ? 0 : 230;
      setTimeout(() => {
        try {
          canvas.remove();
        } catch (_) {}
      }, delay);
    }

    function bindActiveScratchCanvases() {
      if (!hostEl || !active) return;
      const boardEl = hostEl.querySelector('#ecoScratchTicketBoard');
      const canvases = hostEl.querySelectorAll('canvas[data-st-foil]');

      canvases.forEach((canvas) => {
        const key = canvas.getAttribute('data-st-foil');
        const isMult = key === 'mult';
        const cellEl = canvas.parentElement;

        const repaint = () => drawCellFoil(canvas, isMult);
        repaint();
        if (foilImg && !foilImg.complete) {
          const onImgLoad = () => {
            if (canvas.dataset.touched !== '1' && canvas.isConnected) repaint();
          };
          foilImg.addEventListener('load', onImgLoad, { once: true });
          cleanupFns.push(() => foilImg.removeEventListener('load', onImgLoad));
        }

        let drawing = false;
        let lastPt = null;
        let strokeTick = 0;

        const triggerServerReveal = async () => {
          if (requestedKeys.has(key)) return;
          requestedKeys.add(key);
          if (cellEl) cellEl.classList.add('is-loading');
          const res = await onRevealCell(active.sessionId, isMult ? 'mult' : Number(key));
          if (!res || !res.ok) {
            requestedKeys.delete(key);
            if (cellEl) cellEl.classList.remove('is-loading');
            return;
          }
          if (res.status === 'active' && res.publicState) {
            active = res.publicState;
            if (isMult) {
              updateCellDomInPlace('mult', null, active.multiplier);
            } else {
              const idx = Number(key);
              updateCellDomInPlace(idx, active.cells ? active.cells[idx] : null, null);
            }
          } else {
            // Bilet tamamlandı!
            active = null;
            settledRes = res;
            if (Number(res.winAmount || 0) > 0) {
              playSound('scratchFanfare');
            } else {
              playSound('lose');
            }
            render();
            if (Number(res.winAmount || 0) > 0 && window.UiFx && typeof window.UiFx.burst === 'function') {
              const target = hostEl.querySelector('.eco-st-result-banner') || hostEl.querySelector('#ecoScratchTicketBoard');
              if (target) window.UiFx.burst(target, 'confirm');
            }
          }
        };

        const checkAutoReveal = () => {
          if (fullyRevealedKeys.has(key)) return;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (!ctx) return;
          try {
            const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const pct = computeScratchedPct(imgData.data, canvas.width, canvas.height, 16);
            if (pct >= AUTO_REVEAL_THRESHOLD_PCT) {
              fullyRevealedKeys.add(key);
              drawing = false;
              completeFoilReveal(canvas, cellEl);
              triggerServerReveal();
            }
          } catch (_) {}
        };

        const scratchAt = (clientX, clientY) => {
          const ctx = canvas.getContext('2d');
          if (!ctx) return;
          canvas.dataset.touched = '1';
          const rect = canvas.getBoundingClientRect();
          const x = clientX - rect.left;
          const y = clientY - rect.top;
          const brushRadius = Math.max(9, Math.round(rect.width * 0.14));

          ctx.globalCompositeOperation = 'destination-out';
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.lineWidth = brushRadius * 2;
          ctx.beginPath();
          if (lastPt) {
            ctx.moveTo(lastPt.x, lastPt.y);
            ctx.lineTo(x, y);
          } else {
            ctx.moveTo(x, y);
            ctx.lineTo(x + 0.5, y + 0.5);
          }
          ctx.stroke();
          lastPt = { x, y };

          playSound('scratchRub');
          spawnFoilDust(boardEl, clientX, clientY);

          // İlk kazıma darbesinde sunucudan hücre sembolünü iste (hücre açılmadan önce istemcide YOK!)
          if (!requestedKeys.has(key)) {
            triggerServerReveal();
          }

          strokeTick += 1;
          if (strokeTick % 3 === 0) {
            checkAutoReveal();
          }
        };

        const onPointerDown = (e) => {
          e.preventDefault();
          drawing = true;
          lastPt = null;
          if (typeof canvas.setPointerCapture === 'function' && e.pointerId !== undefined) {
            try {
              canvas.setPointerCapture(e.pointerId);
            } catch (_) {}
          }
          scratchAt(e.clientX, e.clientY);
        };

        const onPointerMove = (e) => {
          if (!drawing) return;
          e.preventDefault();
          scratchAt(e.clientX, e.clientY);
        };

        const onPointerUp = () => {
          if (!drawing) return;
          drawing = false;
          lastPt = null;
          checkAutoReveal();
        };

        const onKeyDown = (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            fullyRevealedKeys.add(key);
            completeFoilReveal(canvas, cellEl);
            triggerServerReveal();
          }
        };

        canvas.addEventListener('pointerdown', onPointerDown);
        canvas.addEventListener('pointermove', onPointerMove);
        canvas.addEventListener('pointerup', onPointerUp);
        canvas.addEventListener('pointercancel', onPointerUp);
        canvas.addEventListener('keydown', onKeyDown);

        cleanupFns.push(() => {
          canvas.removeEventListener('pointerdown', onPointerDown);
          canvas.removeEventListener('pointermove', onPointerMove);
          canvas.removeEventListener('pointerup', onPointerUp);
          canvas.removeEventListener('pointercancel', onPointerUp);
          canvas.removeEventListener('keydown', onKeyDown);
        });
      });
    }

    function render() {
      cleanupListeners();
      if (!hostEl) return;

      const price = getCurrentPrice();
      const tierMap = getTierMap();
      const winTierId = settledRes?.outcome?.winTierId || null;
      const cellsData = active
        ? active.cells || Array(9).fill(null)
        : settledRes && Array.isArray(settledRes.outcome?.cells)
          ? settledRes.outcome.cells
          : Array(9).fill(null);

      const revealedSet = new Set(
        active
          ? active.revealedCells || []
          : settledRes
            ? [0, 1, 2, 3, 4, 5, 6, 7, 8]
            : []
      );
      const multRevealed = active ? Boolean(active.multRevealed) : Boolean(settledRes);
      const multVal = active ? active.multiplier : settledRes?.outcome?.multiplier ?? null;

      // Aktif oturumda sunucudan zaten açılmış hücreleri senkronize et
      requestedKeys.clear();
      fullyRevealedKeys.clear();
      revealedSet.forEach((idx) => {
        requestedKeys.add(String(idx));
        fullyRevealedKeys.add(String(idx));
      });
      if (multRevealed) {
        requestedKeys.add('mult');
        fullyRevealedKeys.add('mult');
      }

      const cellsOverlayHtml = layout.cells
        .map((rect, idx) => {
          const isRev = revealedSet.has(idx) && Boolean(cellsData[idx]);
          const sym = isRev ? cellsData[idx] : null;
          const isWinning = Boolean(winTierId && sym && sym.id === winTierId);
          const showActiveLayer = Boolean(active || settledRes);
          return `
            <div
              class="eco-st-cell${isRev ? ' is-revealed' : ''}${isWinning ? ' is-winning' : ''}${!showActiveLayer ? ' is-preview' : ''}"
              data-st-cell="${idx}"
              style="left:${rect.leftPct}%;top:${rect.topPct}%;width:${rect.widthPct}%;height:${rect.heightPct}%;"
            >
              ${showActiveLayer ? `
                <div class="eco-st-under">
                  ${buildCellUnderHtml(sym, price, tierMap, false)}
                </div>
              ` : ''}
              ${active && !isRev ? `
                <canvas
                  class="eco-st-foil"
                  data-st-foil="${idx}"
                  role="button"
                  tabindex="0"
                  aria-label="${escapeHtml(t('games.scratchCellAria', 'Kazı'))} #${idx + 1}"
                ></canvas>
              ` : ''}
            </div>
          `;
        })
        .join('');

      const footerRect = layout.footer;
      const ttlMin = Number((gameDef && gameDef.sessionTtlMin) || 10);

      hostEl.innerHTML = `
        <div class="eco-st-layout">
          <div class="eco-st-ticket-col">
            ${active && isResumedSession ? `
              <div class="eco-st-resume-banner" role="status">
                🎫 <strong>${escapeHtml(t('games.scratchResumeTitle', 'Açık biletin var!'))}</strong>
                <span>${escapeHtml(t('games.scratchResumeDesc', `Kaldığın yerden kazımaya devam edebilirsin (${ttlMin} dk içinde bitmezse otomatik açılır).`))}</span>
              </div>
            ` : ''}

            <div
              class="eco-st-board"
              id="ecoScratchTicketBoard"
              style="aspect-ratio:${escapeHtml(layout.aspectRatio)};"
            >
              <img
                src="${escapeHtml(layout.bg1x)}"
                srcset="${escapeHtml(layout.bg1x)} 571w, ${escapeHtml(layout.bg2x)} 768w"
                sizes="(max-width: 480px) 92vw, 410px"
                alt="${escapeHtml(t('games.scratchTicketTitle', 'Piyade Kazı Kazan Bileti'))}"
                class="eco-st-bg-img"
                width="571"
                height="1024"
                decoding="async"
                draggable="false"
              />

              <div class="eco-st-cells-layer">${cellsOverlayHtml}</div>

              <div
                class="eco-st-footer-panel"
                style="left:${footerRect.leftPct}%;top:${footerRect.topPct}%;width:${footerRect.widthPct}%;height:${footerRect.heightPct}%;"
              >
                <div class="eco-st-footer-brand">
                  <span class="eco-st-pi-seal" aria-hidden="true">π</span>
                  <div class="eco-st-footer-copy">
                    <strong class="eco-st-brand-name">Pi_COİN</strong>
                    <span class="eco-st-price-tag">${escapeHtml(formatPi(price, lang))}</span>
                  </div>
                </div>

                <div class="eco-st-mult-wrap">
                  <span class="eco-st-mult-lbl">👑 ${escapeHtml(t('games.scratchMultTitle', 'ÇARPAN'))}</span>
                  <div class="eco-st-mult-box${multRevealed ? ' is-revealed' : ''}" data-st-cell="mult">
                    <span class="eco-st-mult-val">${multRevealed && multVal ? `${escapeHtml(multVal)}x` : (active ? '' : '1x–5x')}</span>
                    ${active && !multRevealed ? `
                      <canvas
                        class="eco-st-foil eco-st-foil--mult"
                        data-st-foil="mult"
                        role="button"
                        tabindex="0"
                        aria-label="${escapeHtml(t('games.scratchMultAria', 'Kraliyet Çarpanını Kazı'))}"
                      ></canvas>
                    ` : ''}
                  </div>
                </div>
              </div>

              <canvas class="eco-st-fx-canvas" id="ecoScratchFxCanvas" aria-hidden="true"></canvas>
            </div>
          </div>

          <div class="eco-st-side-col">
            <div class="glass-card eco-st-controls-card">
              <p class="eco-st-short-hint">
                ${active
                  ? escapeHtml(t('games.scratchActiveHint', 'Gümüş kareleri ve alttaki Çarpan şeridini parmağınla veya fareyle kazı.'))
                  : escapeHtml(t('games.scratchReadyPrompt', 'Bilet tutarını seç ve 3 aynı sembolü bulmak için kazımaya başla!'))}
              </p>

              ${active ? `
                <div class="eco-st-action-row">
                  <button type="button" class="btn btn-primary" id="ecoScratchRevealAllBtn" data-fx="confirm">
                    ✨ ${escapeHtml(t('games.scratchRevealAllBtn', 'Hepsini Aç'))}
                  </button>
                </div>
                <small class="eco-st-ttl-note">⏱️ ${escapeHtml(t('games.scratchTtlHint', `Bilet ${ttlMin} dakika içinde tamamlanmazsa sunucu otomatik açıp kazancını yatırır.`))}</small>
              ` : `
                <div class="eco-st-price-row">
                  <span class="eco-st-price-lbl">${escapeHtml(t('games.scratchPriceLabel', 'Bilet Tutarı'))}</span>
                  <div class="eco-scratch-price-chips" role="radiogroup" aria-label="${escapeHtml(t('games.scratchPriceLabel', 'Bilet Tutarı'))}">
                    ${prices
                      .map(
                        (p) =>
                          `<button type="button" class="eco-chip-btn${selectedPrice === p ? ' is-active' : ''}" data-st-price="${p}" data-fx="off" ${locked || busyBuying ? 'disabled' : ''}>${escapeHtml(formatPi(p, lang))}</button>`
                      )
                      .join('')}
                  </div>
                </div>

                <button type="button" class="btn btn-primary eco-st-buy-btn" id="ecoScratchBuyBtn" data-fx="confirm" ${locked || busyBuying ? 'disabled' : ''}>
                  🎫 ${escapeHtml(settledRes ? t('games.scratchNewTicketBtn', 'Yeni Bilet Al') : t('games.scratchBuyBtn', 'Bilet Al'))} (${escapeHtml(formatPi(selectedPrice, lang))})
                </button>
              `}

              <div id="ecoScratchResultWrap">${buildResultBannerHtml(settledRes)}</div>
            </div>

            ${buildPaytableCollapseHtml()}
          </div>
        </div>
      `;

      // Açılır ödül tablosunu ui-collapse ile başlat
      if (window.UiCollapse) {
        if (typeof window.UiCollapse.init === 'function') window.UiCollapse.init(hostEl);
        else if (typeof window.UiCollapse.initAll === 'function') window.UiCollapse.initAll(hostEl);
      }

      // Kanıt düğmeleri
      hostEl.querySelectorAll('[data-proof-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (typeof onShowProof === 'function') onShowProof(btn.getAttribute('data-proof-id'));
        });
      });

      // Fiyat seçimi
      hostEl.querySelectorAll('[data-st-price]').forEach((btn) => {
        btn.addEventListener('click', () => {
          selectedPrice = Number(btn.getAttribute('data-st-price') || 50);
          if (typeof onSelectPrice === 'function') onSelectPrice(selectedPrice);
          render();
        });
      });

      // Bilet satın alma
      const buyBtn = hostEl.querySelector('#ecoScratchBuyBtn');
      if (buyBtn) {
        buyBtn.addEventListener('click', async () => {
          if (busyBuying) return;
          busyBuying = true;
          buyBtn.disabled = true;
          const res = await onBuyTicket(selectedPrice);
          busyBuying = false;
          if (!res || !res.ok) {
            buyBtn.disabled = Boolean(locked);
            return;
          }
          playSound('confirm');
          isResumedSession = false;
          if (res.status === 'active' && res.publicState) {
            active = res.publicState;
            settledRes = null;
          } else {
            active = null;
            settledRes = res;
          }
          render();
        });
      }

      // Hepsini Aç
      const revealAllBtn = hostEl.querySelector('#ecoScratchRevealAllBtn');
      if (revealAllBtn && active) {
        revealAllBtn.addEventListener('click', async () => {
          revealAllBtn.disabled = true;
          const res = await onRevealCell(active.sessionId, 'all');
          if (!res || !res.ok) {
            revealAllBtn.disabled = false;
            return;
          }
          if (res.status === 'active' && res.publicState) {
            active = res.publicState;
          } else {
            active = null;
            settledRes = res;
            playSound(Number(res.winAmount || 0) > 0 ? 'scratchFanfare' : 'lose');
          }
          render();
          if (settledRes && Number(settledRes.winAmount || 0) > 0 && window.UiFx && typeof window.UiFx.burst === 'function') {
            const target = hostEl.querySelector('.eco-st-result-banner') || hostEl.querySelector('#ecoScratchTicketBoard');
            if (target) window.UiFx.burst(target, 'confirm');
          }
        });
      }

      if (active) {
        bindActiveScratchCanvases();
      }
    }

    render();

    return {
      render,
      destroy() {
        cleanupListeners();
      },
    };
  }

  return {
    DEFAULT_LAYOUT,
    AUTO_REVEAL_THRESHOLD_PCT,
    computeScratchedPct,
    computePaytableData,
    normalizeLayout,
    createScratchTicketController,
  };
});
