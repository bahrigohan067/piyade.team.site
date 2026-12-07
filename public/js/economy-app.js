/**
 * ==============================================================================
 * 💹 PIYADE WORLD — PI_COİN BORSA & EKONOMİ ANA PANEL DENETLEYİCİSİ (economy-app.js)
 * ==============================================================================
 * - Tek sayfada 5 sekme (#piyasa, #portfoy, #oyunlar, #cuzdan, #siralama) —
 *   sayfa yenilemeden NexusSpring geçişleri.
 * - Canlı SSE akışı (EconomyRealtime), Gelişmiş KPI Şeridi (EconomyKpi),
 *   Canvas Grafik Motoru (MarketChart), 8 Şans Oyunu (EconomyGames).
 * - İşlem önizlemesi botun BigInt formülüyle birebir eşleşir; büyük işlemlerde
 *   ve yıkıcı eylemlerde UiDialog (alert/confirm YASAK) + UiFx kullanılır.
 * ==============================================================================
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.EconomyApp = factory();
    if (typeof document !== 'undefined') {
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => root.EconomyApp.boot());
      } else {
        root.EconomyApp.boot();
      }
    }
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const VALID_TABS = ['piyasa', 'portfoy', 'oyunlar', 'cuzdan', 'siralama'];
  const VALUE_DIVISOR = 1_000_000_000n;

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

  function formatPriceMilli(priceMilli, lang = 'tr', { includeUnit = true } = {}) {
    const n = Number(priceMilli);
    if (!Number.isFinite(n)) return '—';
    const pi = n / 1000;
    const isEn = lang === 'en';
    const parts = pi.toFixed(2).split('.');
    const intFmt = Number(parts[0]).toLocaleString(isEn ? 'en-US' : 'tr-TR');
    const sep = isEn ? '.' : ',';
    return `${intFmt}${sep}${parts[1]}${includeUnit ? ' Pi' : ''}`;
  }

  function formatMicroUnits(microUnits, lang = 'tr') {
    const n = Number(microUnits);
    if (!Number.isFinite(n)) return '0';
    const shares = n / 1_000_000;
    const isEn = lang === 'en';
    const str = shares.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
    return isEn ? str : str.replace('.', ',');
  }

  function formatPct(pct, lang = 'tr') {
    const val = Number(pct);
    if (!Number.isFinite(val) || Math.abs(val) < 0.005) {
      return { text: lang === 'en' ? '▸ 0.00%' : '▸ %0,00', tone: 'flat', arrow: '▸' };
    }
    const up = val > 0;
    const abs = Math.abs(val).toFixed(2);
    const numStr = lang === 'en' ? `${abs}%` : `%${abs.replace('.', ',')}`;
    return {
      text: `${up ? '▲ +' : '▼ −'}${numStr}`,
      tone: up ? 'up' : 'down',
      arrow: up ? '▲' : '▼',
    };
  }

  /**
   * Bot src/economy/market/math.js ile BİREBİR tam sayı (BigInt) alım önizlemesi.
   */
  function computeBuyPreviewClient({ spendPi, priceMilli, buyBps = 50, minFee = 1 }) {
    try {
      const spend = BigInt(Math.floor(Number(spendPi)));
      const price = BigInt(String(priceMilli).trim());
      if (spend <= 0n || price <= 0n) return null;
      const pctFee = (spend * BigInt(buyBps)) / 10000n;
      const fee = pctFee < BigInt(minFee) ? BigInt(minFee) : pctFee;
      if (spend <= fee) return null;
      const principal = spend - fee;
      const microUnits = (principal * VALUE_DIVISOR) / price;
      if (microUnits <= 0n) return null;
      return {
        spendPi: spend.toString(),
        feePi: fee.toString(),
        principalPi: principal.toString(),
        microUnits: microUnits.toString(),
      };
    } catch (_) {
      return null;
    }
  }

  /**
   * Bot src/economy/market/math.js ile BİREBİR tam sayı (BigInt) satım önizlemesi.
   */
  function computeSellPreviewClient({ sellMicroUnits, totalMicroUnits, totalCostBasisPi, priceMilli, sellBps = 50, minFee = 1, taxProfitPct = 2 }) {
    try {
      const sellUnits = BigInt(String(sellMicroUnits).trim());
      const totalUnits = BigInt(String(totalMicroUnits).trim());
      const totalCost = BigInt(String(totalCostBasisPi || '0').trim());
      const price = BigInt(String(priceMilli).trim());
      if (sellUnits <= 0n || totalUnits <= 0n || sellUnits > totalUnits || price <= 0n) return null;
      const grossValue = (sellUnits * price) / VALUE_DIVISOR;
      const costShare = sellUnits === totalUnits ? totalCost : (totalCost * sellUnits) / totalUnits;
      let fee = 0n;
      if (grossValue > 0n) {
        const pctFee = (grossValue * BigInt(sellBps)) / 10000n;
        fee = pctFee < BigInt(minFee) ? BigInt(minFee) : pctFee;
        if (fee > grossValue) fee = grossValue;
      }
      const realizedPnl = grossValue - costShare;
      let tax = 0n;
      if (realizedPnl > 0n && taxProfitPct > 0) {
        tax = (realizedPnl * BigInt(taxProfitPct)) / 100n;
        const afterFee = grossValue - fee;
        if (tax > afterFee) tax = afterFee;
      }
      return {
        grossValuePi: grossValue.toString(),
        feePi: fee.toString(),
        taxPi: tax.toString(),
        realizedPnlPi: realizedPnl.toString(),
        netPayoutPi: (grossValue - fee - tax).toString(),
      };
    } catch (_) {
      return null;
    }
  }

  /**
   * Bot economyService transfer ücreti formülü (%5, min 1 Pi, aşağı yuvarlanır).
   */
  function computeTransferFeeClient(amountPi, feePct = 5, minFee = 1) {
    const amt = Math.floor(Number(amountPi) || 0);
    if (amt <= 0) return null;
    const fee = Math.max(minFee, Math.floor((amt * feePct) / 100));
    return { amount: amt, fee, totalDeduction: amt + fee };
  }

  function buildMiniSparkSvg(values, tone = 'flat') {
    const nums = (Array.isArray(values) ? values : []).map(Number).filter(Number.isFinite);
    if (nums.length < 2) return '<span class="eco-mini-spark-empty">—</span>';
    let min = nums[0];
    let max = nums[0];
    for (const v of nums) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
    const span = Math.max(1e-6, max - min);
    const w = 104;
    const h = 30;
    const pts = nums
      .map((v, i) => {
        const x = ((i / (nums.length - 1)) * w).toFixed(1);
        const y = (h - 3 - ((v - min) / span) * (h - 6)).toFixed(1);
        return `${x},${y}`;
      })
      .join(' ');
    return `<svg class="eco-mini-spark is-${tone}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><polyline fill="none" stroke-width="2" points="${pts}" /></svg>`;
  }

  function boot() {
    const rootEl = document.getElementById('ecoRoot');
    if (!rootEl) return;

    let config = {};
    try {
      config = JSON.parse(rootEl.getAttribute('data-config') || '{}');
    } catch (_) {}

    let i18n = {};
    try {
      const i18nEl = document.getElementById('ecoI18nData');
      i18n = JSON.parse((i18nEl && i18nEl.getAttribute('data-i18n')) || '{}');
    } catch (_) {}

    const lang = config.lang === 'en' ? 'en' : 'tr';
    const tr = (pathKey, fallback) => {
      const parts = pathKey.split('.');
      let cur = i18n;
      for (const p of parts) {
        if (cur && typeof cur === 'object' && p in cur) cur = cur[p];
        else return fallback;
      }
      return typeof cur === 'string' ? cur : fallback;
    };

    // Uygulama durumu
    const state = {
      activeTab: 'piyasa',
      botOnline: true,
      me: null,
      markets: [],
      mood: { score: 50, labelTr: 'Nötr', labelEn: 'Neutral' },
      portfolio: null,
      orders: [],
      news: [],
      equityPoints: [],
      kpiPeriod: '7G',
      marketView: 'grid',
      selectedAssetCode: null,
      assetDetail: null,
      assetChartTf: '1G',
      assetChartMode: 'line',
      assetCompareCode: '',
      tradeSide: 'buy',
      pnlWindow: 'today',
      historyItems: [],
      historyCursor: null,
      historyType: '',
      leaderboardPeriod: 'week',
      leaderboardData: null,
      factId: null,
      recentNewsCodes: new Set(),
    };

    let soundClient = null;
    function playSound(kind) {
      try {
        if (window.localStorage && window.localStorage.getItem('ui-sounds') === 'off') return;
        if (!window.NexusSound || typeof window.NexusSound.createClient !== 'function') return;
        if (!soundClient) soundClient = window.NexusSound.createClient({ soundEnabled: true });
        if (kind === 'win' && typeof soundClient.playSuccess === 'function') soundClient.playSuccess();
        else if (typeof soundClient.playTap === 'function') soundClient.playTap();
      } catch (_) {}
    }

    function showToast(msg, tone = 'info') {
      const stack = document.getElementById('ecoToastStack');
      if (!stack || !msg) return;
      const el = document.createElement('div');
      el.className = `eco-toast is-${tone}`;
      el.textContent = msg;
      stack.appendChild(el);
      setTimeout(() => {
        el.classList.add('is-leaving');
        setTimeout(() => el.remove(), 220);
      }, 3600);
    }

    async function apiFetch(subPath, { method = 'GET', body = null } = {}) {
      const headers = { Accept: 'application/json' };
      const init = { method, credentials: 'same-origin', headers };
      if (method !== 'GET' && method !== 'HEAD') {
        headers['Content-Type'] = 'application/json';
        if (config.csrfToken) headers['X-CSRF-Token'] = config.csrfToken;
        init.body = JSON.stringify(body || {});
      }
      try {
        const resp = await fetch(`${config.apiBase || '/borsa/api'}${subPath}`, init);
        const data = await resp.json().catch(() => ({ ok: false, error: tr('err.GENERIC', 'Hata') }));
        if (!resp.ok) {
          if (resp.status === 503 && data && data.botUnreachable) setBotOnline(false);
          return { ok: false, status: resp.status, ...data };
        }
        return data;
      } catch (_) {
        setBotOnline(false);
        return { ok: false, code: 'BOT_UNREACHABLE', error: tr('err.BOT_UNREACHABLE', 'Bağlantı yok'), botUnreachable: true };
      }
    }

    function setBotOnline(online) {
      state.botOnline = Boolean(online);
      rootEl.classList.toggle('is-bot-offline', !state.botOnline);
      const banner = document.getElementById('ecoOfflineBanner');
      if (banner) banner.hidden = state.botOnline;
      const dot = document.getElementById('ecoLiveDot');
      if (dot) dot.classList.toggle('is-offline', !state.botOnline);
      // Bot kapalıyken işlem düğmelerini devre dışı tut
      const tradeBtn = document.getElementById('ecoTradeSubmitBtn');
      const orderBtn = document.getElementById('ecoOrderSubmitBtn');
      const transferBtn = document.getElementById('ecoTransferSubmitBtn');
      if (tradeBtn && !state.botOnline) tradeBtn.disabled = true;
      if (orderBtn && !state.botOnline) orderBtn.disabled = true;
      if (transferBtn && !state.botOnline) transferBtn.disabled = true;
    }

    // =========================================================================
    // KPI ŞERİDİ DENETLEYİCİSİ
    // =========================================================================
    const kpiController =
      window.EconomyKpi &&
      window.EconomyKpi.createKpiStripController({
        container: document.getElementById('ecoKpiStrip'),
        liveRegion: document.getElementById('ecoKpiLiveRegion'),
        lang,
        i18n,
        onCardClick(_id, targetTab) {
          switchTab(targetTab);
        },
      });

    function renderKpiStrip({ isLiveTick = false } = {}) {
      if (!kpiController) return;
      const me = state.me || {};
      const wallet = Number(me.wallet ?? state.portfolio?.walletPi ?? 0);
      const portfolio = Number(me.portfolio ?? state.portfolio?.portfolioValuePi ?? 0);
      const netWorth = Number(me.netWorth ?? wallet + portfolio);
      const todayPnl = Number(me.pnl?.today?.net ?? me.pnl?.today?.total ?? 0);

      const nwSeries = state.equityPoints.map((p) => Number(p.netWorth)).filter(Number.isFinite);
      const wSeries = state.equityPoints.map((p) => Number(p.wallet)).filter(Number.isFinite);
      const pSeries = state.equityPoints.map((p) => Number(p.portfolio)).filter(Number.isFinite);

      const calcDelta = (arr) => {
        if (arr.length < 2 || arr[0] <= 0) return 0;
        return ((arr[arr.length - 1] - arr[0]) / arr[0]) * 100;
      };

      const moodScore = Number(state.mood?.score ?? 50);
      const moodLabel = lang === 'en' ? state.mood?.labelEn || 'Neutral' : state.mood?.labelTr || 'Nötr';

      kpiController.updateCards(
        [
          {
            id: 'netWorth',
            label: tr('kpi.netWorth', 'Net Servet'),
            value: netWorth,
            deltaPct: calcDelta(nwSeries),
            series: nwSeries,
            targetTab: 'portfoy',
          },
          {
            id: 'wallet',
            label: tr('kpi.wallet', 'Cüzdan'),
            value: wallet,
            deltaPct: calcDelta(wSeries),
            series: wSeries,
            targetTab: 'cuzdan',
          },
          {
            id: 'portfolio',
            label: tr('kpi.portfolio', 'Portföy Değeri'),
            value: portfolio,
            deltaPct: calcDelta(pSeries),
            series: pSeries,
            targetTab: 'portfoy',
          },
          {
            id: 'todayPnl',
            label: tr('kpi.todayPnl', 'Bugünkü K/Z'),
            value: todayPnl,
            signed: true,
            deltaPct: wallet + portfolio > 0 ? (todayPnl / (wallet + portfolio)) * 100 : 0,
            series: nwSeries,
            targetTab: 'cuzdan',
          },
          {
            id: 'mood',
            kind: 'gauge',
            label: tr('kpi.marketMood', 'Piyasa Havası'),
            value: moodScore,
            moodLabel,
            targetTab: 'piyasa',
          },
        ],
        { isLiveTick }
      );
    }

    // =========================================================================
    // SEKME GEÇİŞİ (#piyasa, #portfoy, #oyunlar, #cuzdan, #siralama)
    // =========================================================================
    const tabBtns = Array.from(document.querySelectorAll('[data-eco-tab]'));
    const tabIndicator = document.getElementById('ecoTabIndicator');

    function positionTabIndicator(btn) {
      if (!tabIndicator || !btn) return;
      const bar = document.getElementById('ecoTabsBar');
      if (!bar) return;
      const left = btn.offsetLeft;
      const width = btn.offsetWidth;
      tabIndicator.style.transform = `translateX(${left}px)`;
      tabIndicator.style.width = `${width}px`;
    }

    function switchTab(tabKey, { updateHash = true } = {}) {
      const clean = VALID_TABS.includes(tabKey) ? tabKey : 'piyasa';
      state.activeTab = clean;
      if (updateHash && window.location.hash !== `#${clean}`) {
        window.history.replaceState(null, '', `#${clean}`);
      }

      tabBtns.forEach((btn) => {
        const active = btn.getAttribute('data-eco-tab') === clean;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
        if (active) positionTabIndicator(btn);
      });

      const panelMap = {
        piyasa: 'ecoTabPiyasa',
        portfoy: 'ecoTabPortfoy',
        oyunlar: 'ecoTabOyunlar',
        cuzdan: 'ecoTabCuzdan',
        siralama: 'ecoTabSiralama',
      };
      for (const [k, id] of Object.entries(panelMap)) {
        const el = document.getElementById(id);
        if (!el) continue;
        const show = k === clean;
        el.hidden = !show;
        el.classList.toggle('is-active', show);
      }

      if (clean === 'portfoy') {
        renderPortfolioTab();
        if (equityChart) equityChart.resize();
      } else if (clean === 'oyunlar' && gamesCtrl) {
        gamesCtrl.loadAll();
      } else if (clean === 'cuzdan') {
        renderWalletTab();
        loadHistory({ reset: true });
      } else if (clean === 'siralama') {
        loadLeaderboard();
      }
    }

    tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.getAttribute('data-eco-tab')));
    });

    window.addEventListener('hashchange', () => {
      const h = window.location.hash.replace(/^#/, '').toLowerCase();
      if (VALID_TABS.includes(h) && h !== state.activeTab) {
        switchTab(h, { updateHash: false });
      }
    });

    // =========================================================================
    // HABER BANDI & ÇEKMECESİ + "BİLİYOR MUYDUN?"
    // =========================================================================
    function renderNewsTickerAndLists() {
      const items = state.news || [];
      const track = document.getElementById('ecoTickerTrack');
      const top6 = items.slice(0, 6);
      state.recentNewsCodes = new Set();
      top6.forEach((n) => (n.codes || []).forEach((c) => state.recentNewsCodes.add(c)));

      if (track) {
        if (top6.length === 0) {
          track.innerHTML = `<span class="eco-ticker-placeholder">${escapeHtml(tr('news.empty', 'Henüz piyasa haberi yok.'))}</span>`;
        } else {
          const buildSpan = (n) => {
            const text = lang === 'en' ? n.en || n.tr : n.tr || n.en;
            const codes = (n.codes || []).map((c) => `<span class="eco-news-code">${escapeHtml(c)}</span>`).join('');
            return `<span class="eco-ticker-item">${codes} ${escapeHtml(text)}</span>`;
          };
          const rowHtml = top6.map(buildSpan).join('<span class="eco-ticker-sep">•</span>');
          track.innerHTML = `${rowHtml}<span class="eco-ticker-sep">•</span>${rowHtml}`;
        }
      }

      const inlineEl = document.getElementById('ecoNewsInlineList');
      if (inlineEl) {
        inlineEl.innerHTML =
          items.length === 0
            ? `<p class="eco-muted-label">${escapeHtml(tr('news.empty', 'Henüz haber yok.'))}</p>`
            : items.slice(0, 5).map(buildNewsRowHtml).join('');
      }
      renderNewsDrawerList();
    }

    function buildNewsRowHtml(n) {
      const text = lang === 'en' ? n.en || n.tr : n.tr || n.en;
      const sev = Number(n.severity || 1);
      const sevCls = sev >= 3 ? 'is-high' : sev === 2 ? 'is-med' : 'is-low';
      const sentCls = n.sentiment === 'positive' ? 'is-up' : n.sentiment === 'negative' ? 'is-down' : 'is-flat';
      const codes = (n.codes || []).map((c) => `<span class="eco-news-code">${escapeHtml(c)}</span>`).join('');
      const timeStr = n.ts ? new Date(n.ts).toLocaleTimeString(lang === 'en' ? 'en-GB' : 'tr-TR', { hour: '2-digit', minute: '2-digit' }) : '';
      return `
        <article class="eco-news-row ${sevCls} ${sentCls}">
          <div class="eco-news-meta">${codes}<span class="eco-news-time">${escapeHtml(timeStr)}</span></div>
          <p class="eco-news-text">${escapeHtml(text)}</p>
        </article>
      `;
    }

    function renderNewsDrawerList() {
      const listEl = document.getElementById('ecoNewsDrawerList');
      const filterCode = document.getElementById('ecoNewsAssetFilter')?.value || '';
      if (!listEl) return;
      const filtered = filterCode ? state.news.filter((n) => (n.codes || []).includes(filterCode)) : state.news;
      listEl.innerHTML =
        filtered.length === 0
          ? `<p class="eco-muted-label">${escapeHtml(tr('news.empty', 'Bu filtrede haber yok.'))}</p>`
          : filtered.map(buildNewsRowHtml).join('');
    }

    async function loadRandomFact() {
      const q = state.factId ? `?excludeId=${encodeURIComponent(state.factId)}` : '';
      const r = await apiFetch(`/facts/random${q}`);
      if (r && r.ok && r.fact) {
        state.factId = r.fact.id;
        const text = lang === 'en' ? r.fact.en || r.fact.text : r.fact.tr || r.fact.text;
        const factEl = document.getElementById('ecoFactText');
        const tipEl = document.getElementById('ecoLoaderTip');
        if (factEl) factEl.textContent = text;
        if (tipEl) tipEl.textContent = text;
      }
    }

    // =========================================================================
    // PİYASA SEKMESİ (İlk 3 Amiral Kart + 24 Varlık Izgarası + Isı Haritası)
    // =========================================================================
    function populateSectorFilter() {
      const sel = document.getElementById('ecoSectorFilter');
      const newsSel = document.getElementById('ecoNewsAssetFilter');
      const compSel = document.getElementById('ecoChartCompareSelect');
      if (sel && sel.options.length <= 1) {
        const sectors = [...new Set(state.markets.map((a) => a.sector).filter(Boolean))].sort();
        for (const s of sectors) {
          const opt = document.createElement('option');
          opt.value = s;
          opt.textContent = tr(`sectors.${s}`, s);
          sel.appendChild(opt);
        }
      }
      if (newsSel && newsSel.options.length <= 1) {
        state.markets.forEach((a) => {
          const opt = document.createElement('option');
          opt.value = a.code;
          opt.textContent = `${a.code} — ${(a.name && (lang === 'en' ? a.name.en : a.name.tr)) || a.code}`;
          newsSel.appendChild(opt);
        });
      }
      if (compSel && compSel.options.length <= 1) {
        state.markets.forEach((a) => {
          const opt = document.createElement('option');
          opt.value = a.code;
          opt.textContent = a.code;
          compSel.appendChild(opt);
        });
      }
    }

    function getAssetBadgesHtml(a) {
      const badges = [];
      if (a.status === 'halted' || a.status === 'paused') {
        badges.push(`<span class="eco-mini-badge is-halt" title="${escapeHtml(tr('market.badgeHalted', 'İşlem durdu'))}">⏸</span>`);
      }
      if (state.recentNewsCodes.has(a.code)) {
        badges.push(`<span class="eco-mini-badge is-news" title="${escapeHtml(tr('market.badgeNews', 'Yeni haber'))}">🆕</span>`);
      }
      if (Math.abs(Number(a.change24hPct || 0)) >= 8) {
        badges.push(`<span class="eco-mini-badge is-hot" title="${escapeHtml(tr('market.badgeVolatile', 'Yüksek oynaklık'))}">🔥</span>`);
      }
      return badges.join('');
    }

    function renderMarketTab() {
      populateSectorFilter();
      const heroEl = document.getElementById('ecoHeroAssetsGrid');
      const gridEl = document.getElementById('ecoAssetsGrid');
      const heatEl = document.getElementById('ecoHeatmapGrid');

      // İlk 3 amiral varlık (bot pinned: true -> PYDH, TACM, BCNG)
      const heroes = state.markets.filter((a) => a.pinned).slice(0, 3);
      const heroList = heroes.length > 0 ? heroes : state.markets.slice(0, 3);

      if (heroEl) {
        heroEl.innerHTML = heroList
          .map((a) => {
            const name = (a.name && (lang === 'en' ? a.name.en || a.name.tr : a.name.tr || a.name.en)) || a.code;
            const delta = formatPct(a.change24hPct, lang);
            return `
              <button type="button" class="glass-card eco-hero-asset-card is-${delta.tone}" data-open-asset="${escapeHtml(a.code)}" data-fx="off">
                <div class="eco-hero-asset-top">
                  <div>
                    <span class="eco-asset-code-badge">${escapeHtml(a.code)}</span>
                    <span class="eco-tier-tag">Tier ${a.tier || 1}</span>
                    ${getAssetBadgesHtml(a)}
                  </div>
                  <span class="eco-delta-chip is-${delta.tone}">${escapeHtml(delta.text)}</span>
                </div>
                <h3 class="eco-hero-asset-name">${escapeHtml(name)}</h3>
                <div class="eco-hero-asset-mid">
                  <strong class="eco-hero-asset-price">${escapeHtml(formatPriceMilli(a.priceMilli, lang))}</strong>
                  <div class="eco-hero-asset-spark">${buildMiniSparkSvg(a.sparkline, delta.tone)}</div>
                </div>
                <div class="eco-hero-asset-foot">
                  <span>${escapeHtml(tr(`sectors.${a.sector}`, a.sector || ''))}</span>
                  <span>${escapeHtml(tr('market.volShort', 'Hacim'))}: ${escapeHtml(formatPi(a.volume24hPi || 0, lang))}</span>
                </div>
              </button>
            `;
          })
          .join('');
      }

      // Filtreleme ve sıralama
      const q = String(document.getElementById('ecoMarketSearch')?.value || '').trim().toLowerCase();
      const sector = document.getElementById('ecoSectorFilter')?.value || 'all';
      const tier = document.getElementById('ecoTierFilter')?.value || 'all';
      const sort = document.getElementById('ecoSortSelect')?.value || 'pinned';

      let list = state.markets.filter((a) => {
        if (sector !== 'all' && a.sector !== sector) return false;
        if (tier !== 'all' && String(a.tier) !== tier) return false;
        if (q) {
          const trName = String(a.name?.tr || '').toLowerCase();
          const enName = String(a.name?.en || '').toLowerCase();
          if (!a.code.toLowerCase().includes(q) && !trName.includes(q) && !enName.includes(q)) return false;
        }
        return true;
      });

      list = [...list].sort((a, b) => {
        if (sort === 'change_desc') return Number(b.change24hPct || 0) - Number(a.change24hPct || 0);
        if (sort === 'change_asc') return Number(a.change24hPct || 0) - Number(b.change24hPct || 0);
        if (sort === 'price_desc') return Number(b.priceMilli || 0) - Number(a.priceMilli || 0);
        if (sort === 'volume_desc') return Number(b.volume24hPi || 0) - Number(a.volume24hPi || 0);
        if (sort === 'volatility_desc') return Math.abs(Number(b.change24hPct || 0)) - Math.abs(Number(a.change24hPct || 0));
        return (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (a.tier || 9) - (b.tier || 9);
      });

      if (gridEl) {
        gridEl.hidden = state.marketView !== 'grid';
        gridEl.innerHTML =
          list.length === 0
            ? `<div class="glass-card eco-empty-box">${escapeHtml(tr('market.noMatches', 'Aramaya uygun varlık bulunamadı.'))}</div>`
            : list
                .map((a) => {
                  const name = (a.name && (lang === 'en' ? a.name.en || a.name.tr : a.name.tr || a.name.en)) || a.code;
                  const delta = formatPct(a.change24hPct, lang);
                  return `
                    <button type="button" class="glass-card eco-asset-row-card" data-open-asset="${escapeHtml(a.code)}" data-fx="off">
                      <div class="eco-asset-row-head">
                        <span class="eco-asset-code-badge">${escapeHtml(a.code)}</span>
                        <span class="eco-asset-badges">${getAssetBadgesHtml(a)}</span>
                        <span class="eco-delta-chip is-${delta.tone}">${escapeHtml(delta.text)}</span>
                      </div>
                      <div class="eco-asset-row-name">${escapeHtml(name)}</div>
                      <div class="eco-asset-row-mid">
                        <strong class="eco-asset-row-price">${escapeHtml(formatPriceMilli(a.priceMilli, lang))}</strong>
                        ${buildMiniSparkSvg(a.sparkline, delta.tone)}
                      </div>
                      <div class="eco-asset-row-foot">
                        <span>T${a.tier || 1} • ${escapeHtml(tr(`sectors.${a.sector}`, a.sector || ''))}</span>
                        <span>${escapeHtml(formatPi(a.volume24hPi || 0, lang))}</span>
                      </div>
                    </button>
                  `;
                })
                .join('');
      }

      if (heatEl) {
        heatEl.hidden = state.marketView !== 'heatmap';
        heatEl.innerHTML = list
          .map((a) => {
            const pct = Number(a.change24hPct || 0);
            const delta = formatPct(pct, lang);
            const weight = a.tier === 1 ? 3 : a.tier === 2 ? 2 : 1;
            const heatCls =
              pct >= 4 ? 'is-strong-up' : pct > 0.3 ? 'is-up' : pct <= -4 ? 'is-strong-down' : pct < -0.3 ? 'is-down' : 'is-flat';
            return `
              <button type="button" class="eco-heat-cell ${heatCls} eco-heat-w${weight}" data-open-asset="${escapeHtml(a.code)}" data-fx="off">
                <strong>${escapeHtml(a.code)}</strong>
                <span>${escapeHtml(delta.text)}</span>
                <small>${escapeHtml(formatPriceMilli(a.priceMilli, lang, { includeUnit: false }))}</small>
              </button>
            `;
          })
          .join('');
      }

      document.querySelectorAll('[data-open-asset]').forEach((btn) => {
        btn.addEventListener('click', () => openAssetDrawer(btn.getAttribute('data-open-asset')));
      });
    }

    // =========================================================================
    // VARLIK AYRINTISI ÇEKMECESİ + GRAFİK + İŞLEM KUTUSU + EMİRLER
    // =========================================================================
    let detailChart = null;
    let equityChart = null;

    async function loadAssetCandles(code, tfKey) {
      const map = (config.chartTimeframes && config.chartTimeframes[tfKey]) || { tf: '15m', limit: 96 };
      const r = await apiFetch(`/markets/${encodeURIComponent(code)}/candles?tf=${map.tf}&limit=${map.limit}`);
      if (r && r.ok && Array.isArray(r.candles)) {
        if (!detailChart && window.MarketChart) {
          detailChart = window.MarketChart.createMarketChart(document.getElementById('ecoAssetChartHost'), {
            mode: state.assetChartMode,
            lang,
            isMilli: true,
            title: code,
          });
        }
        if (detailChart) {
          detailChart.setMode(state.assetChartMode);
          detailChart.setData(r.candles, { animateMorph: true, title: code });
          const assetNews = (state.assetDetail?.recentNews || []).map((n) => ({ ts: n.ts, headline: n.tr }));
          detailChart.setOverlays({
            news: assetNews,
            isHalted: state.assetDetail?.status === 'halted' || state.assetDetail?.status === 'paused',
          });
        }
      }
      if (state.assetCompareCode && state.assetCompareCode !== code) {
        const cr = await apiFetch(`/markets/${encodeURIComponent(state.assetCompareCode)}/candles?tf=${map.tf}&limit=${map.limit}`);
        if (detailChart && cr && cr.ok && Array.isArray(cr.candles)) {
          detailChart.setCompare(cr.candles, state.assetCompareCode);
        }
      } else if (detailChart) {
        detailChart.setCompare([], '');
      }
    }

    async function openAssetDrawer(code) {
      const clean = String(code || '').toUpperCase();
      state.selectedAssetCode = clean;
      const backdrop = document.getElementById('ecoAssetDrawerBackdrop');
      if (backdrop) backdrop.hidden = false;
      document.body.classList.add('eco-drawer-open');

      const [detRes] = await Promise.all([
        apiFetch(`/markets/${encodeURIComponent(clean)}`),
        loadAssetCandles(clean, state.assetChartTf),
      ]);

      const fallback = state.markets.find((a) => a.code === clean) || { code: clean };
      state.assetDetail = detRes && detRes.ok && detRes.asset ? detRes.asset : fallback;
      renderAssetDrawerContent();
      if (detailChart) detailChart.resize();
    }

    function closeAssetDrawer() {
      const backdrop = document.getElementById('ecoAssetDrawerBackdrop');
      if (backdrop) backdrop.hidden = true;
      document.body.classList.remove('eco-drawer-open');
      state.selectedAssetCode = null;
    }

    function renderAssetDrawerContent() {
      const a = state.assetDetail;
      if (!a) return;
      const name = (a.name && (lang === 'en' ? a.name.en || a.name.tr : a.name.tr || a.name.en)) || a.code;
      const delta = formatPct(a.change24hPct, lang);

      document.getElementById('ecoDrawerAssetCode').textContent = a.code;
      document.getElementById('ecoDrawerAssetTitle').textContent = name;
      document.getElementById('ecoDrawerAssetPrice').textContent = formatPriceMilli(a.priceMilli, lang);
      const deltaEl = document.getElementById('ecoDrawerAssetDelta');
      deltaEl.textContent = delta.text;
      deltaEl.className = `eco-delta-chip is-${delta.tone}`;

      const isHalted = a.status === 'halted' || a.status === 'paused';
      const haltBanner = document.getElementById('ecoDrawerHaltBanner');
      if (haltBanner) {
        haltBanner.hidden = !isHalted;
        haltBanner.innerHTML = isHalted
          ? `⏸️ <strong>${escapeHtml(tr('market.haltedTitle', 'İşlem geçici olarak durduruldu'))}</strong> ${a.haltedUntil ? `(<span data-countdown="${a.haltedUntil}"></span>)` : ''}`
          : '';
      }
      const tradeBtn = document.getElementById('ecoTradeSubmitBtn');
      if (tradeBtn) tradeBtn.disabled = isHalted || !state.botOnline;

      const loreObj = a.lore || {};
      document.getElementById('ecoDrawerAssetLore').textContent =
        (lang === 'en' ? loreObj.en || loreObj.tr : loreObj.tr || loreObj.en) || tr('detail.noLore', 'Kurgusal Piyade topluluk varlığı.');

      const statsEl = document.getElementById('ecoDrawerAssetStats');
      if (statsEl) {
        statsEl.innerHTML = `
          <div><span>${escapeHtml(tr('detail.high24', '24s En Yüksek'))}</span><strong>${escapeHtml(formatPriceMilli(a.high24hMilli, lang))}</strong></div>
          <div><span>${escapeHtml(tr('detail.low24', '24s En Düşük'))}</span><strong>${escapeHtml(formatPriceMilli(a.low24hMilli, lang))}</strong></div>
          <div><span>${escapeHtml(tr('detail.ath', 'Tüm Zamanlar En Yüksek'))}</span><strong>${escapeHtml(formatPriceMilli(a.allTimeHighMilli, lang))}</strong></div>
          <div><span>${escapeHtml(tr('detail.atl', 'Tüm Zamanlar En Düşük'))}</span><strong>${escapeHtml(formatPriceMilli(a.allTimeLowMilli, lang))}</strong></div>
          <div><span>${escapeHtml(tr('detail.volume24', '24s Hacim'))}</span><strong>${escapeHtml(formatPi(a.volume24hPi || 0, lang))}</strong></div>
          <div><span>${escapeHtml(tr('detail.dividend', 'Haftalık Temettü'))}</span><strong>%${Number(a.dividendWeeklyPct || a.dividend?.weeklyYieldPct || 0).toFixed(2)}</strong></div>
        `;
      }

      // Kullanıcının bu varlıktaki pozisyonu
      const pos = (state.portfolio?.positions || []).find((p) => p.code === a.code) || null;
      const posEl = document.getElementById('ecoDrawerUserPosBody');
      if (posEl) {
        if (!pos) {
          posEl.innerHTML = `<p class="eco-muted-label">${escapeHtml(tr('detail.noPosition', 'Bu varlıkta açık pozisyonun yok.'))}</p>`;
        } else {
          const pDelta = formatPct(pos.unrealizedPct, lang);
          posEl.innerHTML = `
            <div class="eco-stats-grid">
              <div><span>${escapeHtml(tr('portfolio.colQty', 'Adet'))}</span><strong>${escapeHtml(formatMicroUnits(pos.microUnits, lang))}</strong></div>
              <div><span>${escapeHtml(tr('portfolio.colAvgCost', 'Ort. Maliyet'))}</span><strong>${escapeHtml(formatPriceMilli(pos.avgCostMilli, lang))}</strong></div>
              <div><span>${escapeHtml(tr('portfolio.colValue', 'Değer'))}</span><strong>${escapeHtml(formatPi(pos.valuePi, lang))}</strong></div>
              <div><span>${escapeHtml(tr('portfolio.colPnl', 'K/Z'))}</span><strong class="eco-val-${pDelta.tone}">${escapeHtml(formatPi(pos.unrealizedPnlPi, lang, { signed: true }))} (${escapeHtml(pDelta.text)})</strong></div>
            </div>
          `;
        }
      }

      // Varlığa ait son haberler
      const assetNewsEl = document.getElementById('ecoDrawerAssetNews');
      if (assetNewsEl) {
        const list = Array.isArray(a.recentNews) ? a.recentNews : state.news.filter((n) => (n.codes || []).includes(a.code)).slice(0, 5);
        assetNewsEl.innerHTML =
          list.length === 0
            ? `<p class="eco-muted-label">${escapeHtml(tr('news.empty', 'Bu varlığa ait yakın haber yok.'))}</p>`
            : list.map(buildNewsRowHtml).join('');
      }

      // Bu varlığa ait aktif emirler
      const ordersEl = document.getElementById('ecoDrawerAssetOrders');
      if (ordersEl) {
        const assetOrders = (state.orders || []).filter((o) => o.code === a.code);
        ordersEl.innerHTML =
          assetOrders.length === 0
            ? ''
            : `<h5>${escapeHtml(tr('orders.activeForAsset', 'Aktif Emirlerin'))}</h5>` + assetOrders.map(buildOrderRowHtml).join('');
        wireCancelOrderButtons(ordersEl);
      }

      // Emir varsayılan hedef fiyatı
      const trigInput = document.getElementById('ecoOrderTriggerInput');
      if (trigInput && !trigInput.value && a.priceMilli) {
        trigInput.value = (Number(a.priceMilli) / 1000).toFixed(2);
      }

      updateTradePreview();
    }

    function updateTradePreview() {
      const box = document.getElementById('ecoTradePreviewBox');
      const a = state.assetDetail;
      if (!box || !a) return;
      const rawVal = Number(document.getElementById('ecoTradeAmountInput')?.value || 0);
      const wallet = Number(state.me?.wallet ?? state.portfolio?.walletPi ?? 0);
      const pos = (state.portfolio?.positions || []).find((p) => p.code === a.code) || null;

      if (state.tradeSide === 'buy') {
        const q = computeBuyPreviewClient({ spendPi: rawVal, priceMilli: a.priceMilli });
        if (!q) {
          box.innerHTML = `<span>${escapeHtml(tr('trade.previewEnterBuy', 'En az 10 Pi tutar girerek canlı önizlemeyi gör.'))}</span>`;
          return;
        }
        const afterBal = wallet - Number(q.spendPi);
        box.innerHTML = `
          <div class="eco-preview-row"><span>${escapeHtml(tr('trade.estQty', 'Tahmini Adet'))}</span><strong>${escapeHtml(formatMicroUnits(q.microUnits, lang))} ${escapeHtml(a.code)}</strong></div>
          <div class="eco-preview-row"><span>${escapeHtml(tr('trade.feeLabel', 'Ücret (%0,5)'))}</span><strong>${escapeHtml(formatPi(q.feePi, lang))}</strong></div>
          <div class="eco-preview-row"><span>${escapeHtml(tr('trade.afterBalance', 'İşlem Sonrası Bakiye'))}</span><strong class="${afterBal < 0 ? 'eco-val-down' : ''}">${escapeHtml(formatPi(afterBal, lang))}</strong></div>
        `;
      } else {
        if (!pos) {
          box.innerHTML = `<span>${escapeHtml(tr('detail.noPosition', 'Satılacak pozisyonun yok.'))}</span>`;
          return;
        }
        const sellPct = Math.max(0, Math.min(100, rawVal));
        const sellMicro = sellPct >= 100 ? pos.microUnits : String((BigInt(pos.microUnits) * BigInt(Math.floor(sellPct))) / 100n);
        const q = computeSellPreviewClient({
          sellMicroUnits: sellMicro,
          totalMicroUnits: pos.microUnits,
          totalCostBasisPi: pos.costBasisPi,
          priceMilli: a.priceMilli,
        });
        if (!q) {
          box.innerHTML = `<span>${escapeHtml(tr('trade.previewEnterSell', 'Satış yüzdesi (%1–100) gir veya hızlı düğmeleri kullan.'))}</span>`;
          return;
        }
        box.innerHTML = `
          <div class="eco-preview-row"><span>${escapeHtml(tr('trade.grossLabel', 'Brüt Değer'))}</span><strong>${escapeHtml(formatPi(q.grossValuePi, lang))}</strong></div>
          <div class="eco-preview-row"><span>${escapeHtml(tr('trade.feeLabel', 'Ücret (%0,5)'))}</span><strong>−${escapeHtml(formatPi(q.feePi, lang))}</strong></div>
          <div class="eco-preview-row"><span>${escapeHtml(tr('trade.taxLabel', 'Kâr Vergisi (%2)'))}</span><strong>−${escapeHtml(formatPi(q.taxPi, lang))}</strong></div>
          <div class="eco-preview-row"><span>${escapeHtml(tr('trade.netPayout', 'Net Alınacak'))}</span><strong class="eco-val-up">${escapeHtml(formatPi(q.netPayoutPi, lang))}</strong></div>
          <div class="eco-preview-row"><span>${escapeHtml(tr('trade.afterBalance', 'İşlem Sonrası Bakiye'))}</span><strong>${escapeHtml(formatPi(wallet + Number(q.netPayoutPi), lang))}</strong></div>
        `;
      }
    }

    function buildOrderRowHtml(o) {
      return `
        <div class="eco-order-row">
          <div>
            <strong>${escapeHtml(o.code)} • ${escapeHtml(tr(`orders.type_${o.type}`, o.type))}</strong>
            <small>${escapeHtml(tr('orders.targetShort', 'Hedef'))}: ${escapeHtml(formatPriceMilli(o.triggerPriceMilli, lang))}</small>
          </div>
          <button type="button" class="btn btn-secondary btn-xs" data-cancel-order="${escapeHtml(o.id)}" data-fx="danger">
            ${escapeHtml(tr('orders.cancelBtn', 'İptal'))}
          </button>
        </div>
      `;
    }

    function wireCancelOrderButtons(container) {
      if (!container) return;
      container.querySelectorAll('[data-cancel-order]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = btn.getAttribute('data-cancel-order');
          btn.disabled = true;
          const r = await apiFetch(`/orders/${encodeURIComponent(id)}`, { method: 'DELETE' });
          if (r.ok) {
            showToast(tr('orders.cancelledToast', 'Emir iptal edildi.'), 'success');
            await refreshUserData();
          } else {
            showToast(r.error || tr('err.GENERIC', 'İptal edilemedi'), 'danger');
            btn.disabled = false;
          }
        });
      });
    }

    // =========================================================================
    // PORTFÖY SEKMESİ (Pozisyonlar, Donut, Net Servet Grafiği, Hepsini Sat)
    // =========================================================================
    function renderDonut(positions) {
      const wrap = document.getElementById('ecoDonutWrap');
      if (!wrap) return;
      if (!positions || positions.length === 0) {
        wrap.innerHTML = `<p class="eco-muted-label">${escapeHtml(tr('portfolio.emptyShort', 'Henüz varlık dağılımı yok.'))}</p>`;
        return;
      }
      const total = positions.reduce((s, p) => s + Math.max(0, Number(p.valuePi || 0)), 0) || 1;
      const r = 56;
      const circ = 2 * Math.PI * r;
      let offset = 0;
      const segs = positions.map((p, idx) => {
        const share = Math.max(0, Number(p.valuePi || 0)) / total;
        const dash = share * circ;
        const colorVar = `var(--market-donut-${(idx % 8) + 1})`;
        const circle = `<circle cx="75" cy="75" r="${r}" fill="none" stroke="${colorVar}" stroke-width="18" stroke-dasharray="${dash.toFixed(2)} ${circ.toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" class="eco-donut-seg" />`;
        offset += dash;
        return { circle, colorVar, code: p.code, pct: (share * 100).toFixed(1) };
      });

      wrap.innerHTML = `
        <svg class="eco-donut-svg" viewBox="0 0 150 150" aria-label="${escapeHtml(tr('portfolio.allocationTitle', 'Portföy Dağılımı'))}">
          <g transform="rotate(-90 75 75)">${segs.map((s) => s.circle).join('')}</g>
          <text x="75" y="72" text-anchor="middle" class="eco-donut-center-num">${positions.length}</text>
          <text x="75" y="90" text-anchor="middle" class="eco-donut-center-lbl">${escapeHtml(tr('portfolio.assetsCountLbl', 'Varlık'))}</text>
        </svg>
        <div class="eco-donut-legend">
          ${segs.map((s) => `<div class="eco-donut-leg-row"><span class="eco-donut-dot" style="background:${s.colorVar}"></span><strong>${escapeHtml(s.code)}</strong><span>%${s.pct}</span></div>`).join('')}
        </div>
      `;
    }

    function renderPortfolioTab() {
      const port = state.portfolio || { positions: [] };
      const positions = Array.isArray(port.positions) ? port.positions : [];
      const realized = Number(state.me?.pnl?.total?.marketRealized ?? 0);
      const unrealized = Number(port.unrealizedPnlPi ?? 0);

      const sumEl = document.getElementById('ecoPortfolioSummary');
      if (sumEl) {
        sumEl.innerHTML = `
          <div class="glass-card eco-mini-stat"><span>${escapeHtml(tr('portfolio.totalValue', 'Portföy Değeri'))}</span><strong>${escapeHtml(formatPi(port.portfolioValuePi || 0, lang))}</strong></div>
          <div class="glass-card eco-mini-stat"><span>${escapeHtml(tr('portfolio.unrealizedPnl', 'Gerçekleşmemiş K/Z'))}</span><strong class="${unrealized >= 0 ? 'eco-val-up' : 'eco-val-down'}">${escapeHtml(formatPi(unrealized, lang, { signed: true }))}</strong></div>
          <div class="glass-card eco-mini-stat"><span>${escapeHtml(tr('portfolio.realizedPnl', 'Gerçekleşen K/Z'))}</span><strong class="${realized >= 0 ? 'eco-val-up' : 'eco-val-down'}">${escapeHtml(formatPi(realized, lang, { signed: true }))}</strong></div>
          <div class="glass-card eco-mini-stat"><span>${escapeHtml(tr('portfolio.openOrdersCount', 'Açık Emir'))}</span><strong>${state.orders.length} / 10</strong></div>
        `;
      }

      const sellAllBtn = document.getElementById('ecoSellAllBtn');
      if (sellAllBtn) sellAllBtn.hidden = positions.length === 0;

      const posBody = document.getElementById('ecoPositionsBody');
      if (posBody) {
        if (positions.length === 0) {
          posBody.innerHTML = `
            <div class="eco-empty-state">
              <p>${escapeHtml(tr('portfolio.emptyMsg', 'Henüz bir kurgusal varlık pozisyonun yok.'))}</p>
              <button type="button" class="btn btn-primary btn-sm" id="ecoFirstInvestBtn" data-fx="confirm">${escapeHtml(tr('portfolio.firstInvestBtn', 'İlk Yatırımını Yap'))} →</button>
            </div>
          `;
          document.getElementById('ecoFirstInvestBtn')?.addEventListener('click', () => switchTab('piyasa'));
        } else {
          posBody.innerHTML = `
            <div class="eco-table-scroll">
              <table class="eco-table">
                <thead>
                  <tr>
                    <th>${escapeHtml(tr('portfolio.colAsset', 'Varlık'))}</th>
                    <th>${escapeHtml(tr('portfolio.colQty', 'Adet'))}</th>
                    <th>${escapeHtml(tr('portfolio.colAvgCost', 'Ort. Maliyet'))}</th>
                    <th>${escapeHtml(tr('portfolio.colValue', 'Güncel Değer'))}</th>
                    <th>${escapeHtml(tr('portfolio.colPnl', 'K/Z'))}</th>
                    <th>${escapeHtml(tr('portfolio.colTrend', 'Trend'))}</th>
                  </tr>
                </thead>
                <tbody>
                  ${positions
                    .map((p) => {
                      const mkt = state.markets.find((x) => x.code === p.code);
                      const d = formatPct(p.unrealizedPct, lang);
                      return `
                        <tr class="eco-table-row-click" data-open-asset="${escapeHtml(p.code)}">
                          <td><strong>${escapeHtml(p.code)}</strong></td>
                          <td>${escapeHtml(formatMicroUnits(p.microUnits, lang))}</td>
                          <td>${escapeHtml(formatPriceMilli(p.avgCostMilli, lang))}</td>
                          <td>${escapeHtml(formatPi(p.valuePi, lang))}</td>
                          <td class="eco-val-${d.tone}">${escapeHtml(formatPi(p.unrealizedPnlPi, lang, { signed: true }))} (${escapeHtml(d.text)})</td>
                          <td>${buildMiniSparkSvg(mkt?.sparkline, d.tone)}</td>
                        </tr>
                      `;
                    })
                    .join('')}
                </tbody>
              </table>
            </div>
          `;
          posBody.querySelectorAll('[data-open-asset]').forEach((row) => {
            row.addEventListener('click', () => openAssetDrawer(row.getAttribute('data-open-asset')));
          });
        }
      }

      renderDonut(positions);

      const ordersBody = document.getElementById('ecoOpenOrdersBody');
      if (ordersBody) {
        ordersBody.innerHTML =
          state.orders.length === 0
            ? `<p class="eco-muted-label">${escapeHtml(tr('portfolio.noOpenOrders', 'Açık emrin yok.'))}</p>`
            : state.orders.map(buildOrderRowHtml).join('');
        wireCancelOrderButtons(ordersBody);
      }

      // Equity grafiği
      if (!equityChart && window.MarketChart) {
        const host = document.getElementById('ecoEquityChartHost');
        if (host) {
          equityChart = window.MarketChart.createMarketChart(host, {
            mode: 'line',
            lang,
            isMilli: false,
            showVolume: false,
            title: tr('portfolio.equityTitle', 'Net Servet Eğrisi'),
          });
        }
      }
      if (equityChart) {
        equityChart.setData(
          state.equityPoints.map((p) => ({ t: p.ts, c: Number(p.netWorth) })),
          { animateMorph: true }
        );
      }

      // Son borsa işlemleri (geçmişten süz)
      apiFetch('/history?type=market&limit=10').then((r) => {
        const fillsEl = document.getElementById('ecoRecentTradesBody');
        if (!fillsEl) return;
        const items = Array.isArray(r?.items) ? r.items : [];
        fillsEl.innerHTML =
          items.length === 0
            ? `<p class="eco-muted-label">${escapeHtml(tr('portfolio.noRecentTrades', 'Henüz borsa işlemi yok.'))}</p>`
            : items.map(buildHistoryRowHtml).join('');
      });
    }

    // =========================================================================
    // CÜZDAN SEKMESİ
    // =========================================================================
    function buildHistoryRowHtml(item) {
      const incoming = item.to === config.acct;
      const amt = Number(item.amount || 0);
      const signed = incoming ? amt : -amt;
      const cls = incoming ? 'is-up' : 'is-down';
      const tsStr = item.ts ? new Date(item.ts).toLocaleString(lang === 'en' ? 'en-GB' : 'tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
      return `
        <div class="eco-history-row ${cls}">
          <div>
            <strong>${escapeHtml(item.type || 'tx')}</strong>
            <small>${escapeHtml(tsStr)}${item.meta?.asset ? ` • ${escapeHtml(item.meta.asset)}` : ''}${item.meta?.game ? ` • ${escapeHtml(item.meta.game)}` : ''}</small>
          </div>
          <strong class="eco-val-${incoming ? 'up' : 'down'}">${escapeHtml(formatPi(signed, lang, { signed: true }))}</strong>
        </div>
      `;
    }

    function renderWalletTab() {
      const me = state.me || {};
      const balEl = document.getElementById('ecoWalletBigBalance');
      const nwEl = document.getElementById('ecoWalletNetWorth');
      if (balEl) balEl.textContent = formatPi(me.wallet || 0, lang);
      if (nwEl) nwEl.textContent = formatPi(me.netWorth || 0, lang);

      const daily = me.daily || {};
      const streakEl = document.getElementById('ecoStreakCount');
      const cdEl = document.getElementById('ecoDailyCountdown');
      const dailyBtn = document.getElementById('ecoClaimDailyBtn');
      if (streakEl) streakEl.textContent = `${Number(daily.streak || 0)} ${tr('wallet.streakDays', 'gün seri')}`;
      if (cdEl) {
        if (daily.claimedToday && daily.nextDailyAt) {
          cdEl.innerHTML = `${escapeHtml(tr('wallet.nextDailyIn', 'Sonraki ödül'))}: <strong data-countdown="${daily.nextDailyAt}"></strong>`;
        } else {
          cdEl.textContent = tr('wallet.dailyReady', 'Bugünkü ödülün hazır!');
        }
      }
      if (dailyBtn) dailyBtn.disabled = Boolean(daily.claimedToday) || !state.botOnline;

      // PnL Dökümü
      const winObj = (me.pnl && me.pnl[state.pnlWindow]) || {};
      const pnlEl = document.getElementById('ecoPnlBreakdown');
      if (pnlEl) {
        const rows = [
          { k: tr('wallet.pnlCatGames', 'Oyunlar'), v: Number(winObj.games || 0) },
          { k: tr('wallet.pnlCatMarket', 'Borsa'), v: Number(winObj.marketRealized || 0) },
          { k: tr('wallet.pnlCatRewards', 'Ödüller'), v: Number(winObj.rewards || 0) },
          { k: tr('wallet.pnlCatFees', 'Ücret / Vergi'), v: -Math.abs(Number(winObj.fees || 0)) },
        ];
        pnlEl.innerHTML = rows
          .map(
            (r) =>
              `<div class="eco-pnl-cell"><span>${escapeHtml(r.k)}</span><strong class="${r.v > 0 ? 'eco-val-up' : r.v < 0 ? 'eco-val-down' : ''}">${escapeHtml(formatPi(r.v, lang, { signed: true }))}</strong></div>`
          )
          .join('');
      }

      // Ayarlar
      const limitIn = document.getElementById('ecoDailyLossInput');
      const resp = me.responsible || {};
      const loss = resp.lossStatus || resp;
      if (limitIn && !limitIn.value && loss.dailyLossLimit) {
        limitIn.value = String(loss.dailyLossLimit);
      }
      const privToggle = document.getElementById('ecoPrivacyToggle');
      if (privToggle) privToggle.checked = Boolean(me.privacyHidden);
      const soundToggle = document.getElementById('ecoSoundsToggle');
      if (soundToggle) {
        try {
          soundToggle.checked = window.localStorage.getItem('ui-sounds') !== 'off';
        } catch (_) {
          soundToggle.checked = true;
        }
      }

      // 10 Bilgi Kartı Koleksiyon Önizlemesi
      const loreGrid = document.getElementById('ecoLoreCollectionGrid');
      if (loreGrid && loreGrid.children.length === 0) {
        const cards = Array.isArray(config.factCardsPreview) ? config.factCardsPreview : [];
        loreGrid.innerHTML = cards
          .map(
            (c, i) =>
              `<div class="eco-lore-slot is-${escapeHtml(c.rarity)}"><span aria-hidden="true">${escapeHtml(c.icon)}</span><small>#${i + 1}</small></div>`
          )
          .join('');
      }
    }

    async function loadHistory({ reset = false } = {}) {
      if (reset) {
        state.historyItems = [];
        state.historyCursor = null;
      }
      const params = new URLSearchParams({ limit: '15' });
      if (state.historyType) params.set('type', state.historyType);
      if (state.historyCursor) params.set('cursor', state.historyCursor);
      const r = await apiFetch(`/history?${params.toString()}`);
      if (r && r.ok) {
        const nextItems = Array.isArray(r.items) ? r.items : [];
        state.historyItems = reset ? nextItems : [...state.historyItems, ...nextItems];
        state.historyCursor = r.nextCursor || null;
      }
      const listEl = document.getElementById('ecoHistoryList');
      const moreBtn = document.getElementById('ecoHistoryLoadMoreBtn');
      if (listEl) {
        listEl.innerHTML =
          state.historyItems.length === 0
            ? `<p class="eco-muted-label">${escapeHtml(tr('wallet.historyEmpty', 'Bu filtrede hareket yok.'))}</p>`
            : state.historyItems.map(buildHistoryRowHtml).join('');
      }
      if (moreBtn) moreBtn.hidden = !state.historyCursor;
    }

    // =========================================================================
    // SIRALAMA SEKMESİ
    // =========================================================================
    async function loadLeaderboard() {
      const r = await apiFetch(`/leaderboard?period=${encodeURIComponent(state.leaderboardPeriod)}`);
      if (r && r.ok) state.leaderboardData = r;
      renderLeaderboardTab();
    }

    function renderLeaderboardTab() {
      const data = state.leaderboardData || {};
      const items = Array.isArray(data.items) ? data.items : [];
      const crownWinner = items.find((it) => it.rewardEligible) || items[0] || null;

      const hlEl = document.getElementById('ecoLeaderboardHighlights');
      if (hlEl) {
        hlEl.innerHTML = `
          <div class="glass-card eco-lb-highlight-card is-crown">
            <span class="eco-lb-hl-icon" aria-hidden="true">👑</span>
            <div>
              <span class="eco-muted-label">${escapeHtml(tr('leaderboard.crownKingTitle', 'Taç Kralı'))}</span>
              <strong>${crownWinner ? escapeHtml(crownWinner.label) : '—'}</strong>
              <small>${crownWinner ? escapeHtml(formatPi(crownWinner.netWorth, lang)) : ''}</small>
            </div>
          </div>
          <div class="glass-card eco-lb-highlight-card">
            <span class="eco-lb-hl-icon" aria-hidden="true">📈</span>
            <div>
              <span class="eco-muted-label">${escapeHtml(tr('leaderboard.investorWeekTitle', 'Haftanın Yatırımcısı'))}</span>
              <strong>${escapeHtml(tr('leaderboard.investorWeekSub', 'Net servet liderliği canlı izleniyor'))}</strong>
              <small>${escapeHtml(tr('leaderboard.noGamblingRankNote', 'Kumar kazancı sıralaması yoktur.'))}</small>
            </div>
          </div>
        `;
      }

      const myRow = items.find((it) => it.acct && it.acct === config.acct);
      const myRankEl = document.getElementById('ecoMyRankBadge');
      if (myRankEl) {
        myRankEl.textContent = myRow
          ? `${tr('leaderboard.myRank', 'Sıran')}: #${myRow.rank}`
          : `${tr('leaderboard.totalAccounts', 'Sıralanan hesap')}: ${Number(data.totalRankedAccounts || items.length)}`;
      }

      const wrap = document.getElementById('ecoLeaderboardTableWrap');
      if (wrap) {
        if (items.length === 0) {
          wrap.innerHTML = `<p class="eco-muted-label">${escapeHtml(tr('leaderboard.empty', 'Henüz sıralama verisi oluşmadı.'))}</p>`;
        } else {
          wrap.innerHTML = `
            <table class="eco-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>${escapeHtml(tr('leaderboard.colMember', 'Üye'))}</th>
                  <th>${escapeHtml(tr('leaderboard.colNetWorth', 'Net Servet'))}</th>
                </tr>
              </thead>
              <tbody>
                ${items
                  .map(
                    (it) => `
                  <tr class="${it.acct === config.acct ? 'is-self' : ''}">
                    <td><strong>${it.rank === 1 ? '👑 #1' : `#${it.rank}`}</strong></td>
                    <td>${escapeHtml(it.label)}${it.isStaff ? ` <span class="eco-mini-tag">${escapeHtml(tr('leaderboard.staffTag', 'Yönetim • Ödül Dışı'))}</span>` : ''}</td>
                    <td><strong>${escapeHtml(formatPi(it.netWorth, lang))}</strong></td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
            </table>
          `;
        }
      }
    }

    // =========================================================================
    // KANIT PENCERESİ (PROVABLY FAIR)
    // =========================================================================
    async function showProofModal(roundId) {
      const backdrop = document.getElementById('ecoProofModalBackdrop');
      const body = document.getElementById('ecoProofModalBody');
      if (!backdrop || !body) return;
      backdrop.hidden = false;
      body.innerHTML = `<p class="eco-muted-label">${escapeHtml(tr('loading.panel', 'Yükleniyor...'))}</p>`;
      const r = await apiFetch(`/games/rounds/${encodeURIComponent(roundId)}/proof`);
      if (!r || !r.ok) {
        body.innerHTML = `<p class="eco-val-down">${escapeHtml(r?.error || tr('err.NOT_FOUND', 'Kanıt bulunamadı'))}</p>`;
        return;
      }
      const round = r.round || r;
      const valid = Boolean(r.verification && r.verification.valid);
      body.innerHTML = `
        <div class="eco-proof-status ${valid ? 'is-up' : 'is-flat'}">
          ${valid ? `✅ ${escapeHtml(tr('games.proofVerified', 'HMAC-SHA256 Kanıtı Doğrulandı'))}` : escapeHtml(r.note || tr('games.proofPending', 'Tur aktif — tohum bitince açıklanır.'))}
        </div>
        <dl class="eco-proof-dl">
          <dt>Tur ID</dt><dd><code>${escapeHtml(round.roundId || roundId)}</code></dd>
          <dt>Commit Hash (SHA-256)</dt><dd><code>${escapeHtml(round.commitHash || '—')}</code></dd>
          <dt>Server Seed</dt><dd><code>${escapeHtml(round.serverSeed || '—')}</code></dd>
          <dt>Nonce</dt><dd><code>${escapeHtml(round.nonce ?? '—')}</code></dd>
        </dl>
      `;
    }

    // =========================================================================
    // OYUN DENETLEYİCİSİ BAĞLANTISI
    // =========================================================================
    const gamesCtrl =
      window.EconomyGames &&
      window.EconomyGames.createGamesController({
        config,
        i18n,
        apiFetch,
        onRefreshSummary: () => refreshUserData(),
        onShowProof: (rid) => showProofModal(rid),
        onToast: (m, t) => showToast(m, t),
        getWalletPi: () => Number(state.me?.wallet ?? state.portfolio?.walletPi ?? 0),
        isBotOnline: () => state.botOnline,
        playSound,
      });

    // =========================================================================
    // KULLANICI VERİLERİNİ TAZELE & İLK BOOTSTRAP
    // =========================================================================
    async function refreshUserData() {
      const [meR, portR, ordR] = await Promise.all([
        apiFetch('/me'),
        apiFetch('/portfolio'),
        apiFetch('/orders'),
      ]);
      if (meR && meR.ok) state.me = meR;
      if (portR && portR.ok) state.portfolio = portR;
      if (ordR && ordR.ok) state.orders = Array.isArray(ordR.items) ? ordR.items : [];

      renderKpiStrip({ isLiveTick: true });
      if (state.selectedAssetCode) renderAssetDrawerContent();
      if (state.activeTab === 'portfoy') renderPortfolioTab();
      if (state.activeTab === 'cuzdan') renderWalletTab();
    }

    async function loadEquityForPeriod(periodKey) {
      const apiPeriod = (config.kpiPeriods && config.kpiPeriods[periodKey]) || periodKey || '7d';
      const r = await apiFetch(`/equity?period=${encodeURIComponent(apiPeriod)}`);
      if (r && r.ok && Array.isArray(r.points)) {
        state.equityPoints = r.points;
        renderKpiStrip({ isLiveTick: false });
        if (equityChart) {
          equityChart.setData(
            state.equityPoints.map((p) => ({ t: p.ts, c: Number(p.netWorth) })),
            { animateMorph: true }
          );
        }
      }
    }

    async function loadBootstrap() {
      const r = await apiFetch('/bootstrap');
      const loader = document.getElementById('ecoInitialLoader');
      if (loader) loader.hidden = true;

      if (!r || !r.ok) {
        setBotOnline(false);
        return;
      }
      setBotOnline(Boolean(r.botOnline));
      if (r.me) state.me = r.me;
      if (r.markets && Array.isArray(r.markets.items)) {
        state.markets = r.markets.items;
        if (r.markets.mood) state.mood = r.markets.mood;
      }
      if (r.portfolio) state.portfolio = r.portfolio;
      if (r.orders && Array.isArray(r.orders.items)) state.orders = r.orders.items;
      if (r.news && Array.isArray(r.news.items)) state.news = r.news.items;
      if (r.equity && Array.isArray(r.equity.points)) state.equityPoints = r.equity.points;
      if (r.fact) {
        state.factId = r.fact.id;
        const factEl = document.getElementById('ecoFactText');
        if (factEl) factEl.textContent = lang === 'en' ? r.fact.en || r.fact.text : r.fact.tr || r.fact.text;
      }

      renderNewsTickerAndLists();
      renderKpiStrip({ isLiveTick: false });
      renderMarketTab();
      if (state.activeTab === 'portfoy') renderPortfolioTab();
      if (state.activeTab === 'cuzdan') renderWalletTab();
      if (state.activeTab === 'siralama') loadLeaderboard();
      if (state.activeTab === 'oyunlar' && gamesCtrl) gamesCtrl.loadAll();
    }

    // =========================================================================
    // OLAY DİNLEYİCİLERİ (FORMLAR, ÇEKMECELER, AYARLAR)
    // =========================================================================
    document.getElementById('ecoAcceptTermsBtn')?.addEventListener('click', async () => {
      const r = await apiFetch('/terms/accept', { method: 'POST', body: {} });
      if (r && r.ok) {
        const modal = document.getElementById('ecoTermsModalBackdrop');
        if (modal) modal.hidden = true;
        playSound('win');
      }
    });

    // KPI Dönem Anahtarı
    document.querySelectorAll('[data-kpi-period]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = btn.getAttribute('data-kpi-period');
        state.kpiPeriod = p;
        document.querySelectorAll('[data-kpi-period]').forEach((b) => {
          const active = b === btn;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
        loadEquityForPeriod(p);
      });
    });

    // Biliyor muydun?
    document.getElementById('ecoFactNextBtn')?.addEventListener('click', () => loadRandomFact());
    document.getElementById('ecoFactDismissBtn')?.addEventListener('click', () => {
      const card = document.getElementById('ecoFactCard');
      if (card) card.hidden = true;
    });
    setInterval(() => {
      const card = document.getElementById('ecoFactCard');
      if (card && !card.hidden && document.visibilityState === 'visible') loadRandomFact();
    }, 60000);

    // Piyasa görünüm & filtreler
    document.querySelectorAll('[data-market-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.marketView = btn.getAttribute('data-market-view');
        document.querySelectorAll('[data-market-view]').forEach((b) => b.classList.toggle('is-active', b === btn));
        renderMarketTab();
      });
    });
    ['ecoMarketSearch', 'ecoSectorFilter', 'ecoTierFilter', 'ecoSortSelect'].forEach((id) => {
      document.getElementById(id)?.addEventListener('input', () => renderMarketTab());
      document.getElementById(id)?.addEventListener('change', () => renderMarketTab());
    });

    // Haber çekmecesi
    const openNewsDrawer = () => {
      const bd = document.getElementById('ecoNewsDrawerBackdrop');
      if (bd) bd.hidden = false;
      renderNewsDrawerList();
    };
    const closeNewsDrawer = () => {
      const bd = document.getElementById('ecoNewsDrawerBackdrop');
      if (bd) bd.hidden = true;
    };
    document.getElementById('ecoTickerOpenBtn')?.addEventListener('click', openNewsDrawer);
    document.getElementById('ecoOpenNewsDrawerBtn')?.addEventListener('click', openNewsDrawer);
    document.getElementById('ecoNewsOpenAllBtn')?.addEventListener('click', openNewsDrawer);
    document.getElementById('ecoNewsDrawerCloseBtn')?.addEventListener('click', closeNewsDrawer);
    document.getElementById('ecoNewsAssetFilter')?.addEventListener('change', renderNewsDrawerList);
    document.querySelector('[data-news-filter="all"]')?.addEventListener('click', () => {
      const s = document.getElementById('ecoNewsAssetFilter');
      if (s) s.value = '';
      renderNewsDrawerList();
    });

    // Varlık ayrıntı çekmecesi ve grafik kontrolleri
    document.getElementById('ecoAssetDrawerCloseBtn')?.addEventListener('click', closeAssetDrawer);
    document.getElementById('ecoAssetDrawerBackdrop')?.addEventListener('click', (ev) => {
      if (ev.target === ev.currentTarget) closeAssetDrawer();
    });
    document.getElementById('ecoProofModalCloseBtn')?.addEventListener('click', () => {
      document.getElementById('ecoProofModalBackdrop').hidden = true;
    });

    document.querySelectorAll('[data-chart-tf]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.assetChartTf = btn.getAttribute('data-chart-tf');
        document.querySelectorAll('[data-chart-tf]').forEach((b) => b.classList.toggle('is-active', b === btn));
        if (state.selectedAssetCode) loadAssetCandles(state.selectedAssetCode, state.assetChartTf);
      });
    });
    document.querySelectorAll('[data-chart-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.assetChartMode = btn.getAttribute('data-chart-mode');
        document.querySelectorAll('[data-chart-mode]').forEach((b) => b.classList.toggle('is-active', b === btn));
        if (detailChart) detailChart.setMode(state.assetChartMode);
      });
    });
    let smaOn = false;
    let emaOn = false;
    document.getElementById('ecoChartSmaToggle')?.addEventListener('click', (ev) => {
      smaOn = !smaOn;
      ev.currentTarget.classList.toggle('is-active', smaOn);
      if (detailChart) detailChart.setIndicators({ sma: smaOn });
    });
    document.getElementById('ecoChartEmaToggle')?.addEventListener('click', (ev) => {
      emaOn = !emaOn;
      ev.currentTarget.classList.toggle('is-active', emaOn);
      if (detailChart) detailChart.setIndicators({ ema: emaOn });
    });
    document.getElementById('ecoChartCompareSelect')?.addEventListener('change', (ev) => {
      state.assetCompareCode = ev.target.value;
      if (state.selectedAssetCode) loadAssetCandles(state.selectedAssetCode, state.assetChartTf);
    });
    document.getElementById('ecoChartResetZoomBtn')?.addEventListener('click', () => {
      if (detailChart) detailChart.resetZoom();
    });

    // Al / Sat sekmesi ve formu
    document.querySelectorAll('[data-trade-side]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.tradeSide = btn.getAttribute('data-trade-side');
        document.querySelectorAll('[data-trade-side]').forEach((b) => b.classList.toggle('is-active', b === btn));
        const lbl = document.getElementById('ecoTradeAmountLabel');
        const sub = document.getElementById('ecoTradeSubmitBtn');
        const inp = document.getElementById('ecoTradeAmountInput');
        if (state.tradeSide === 'buy') {
          if (lbl) lbl.textContent = tr('trade.amountPiLabel', 'Tutar (Pi)');
          if (sub) sub.textContent = tr('trade.confirmBuyBtn', 'Alımı Onayla');
          if (inp) { inp.min = '10'; inp.max = ''; inp.value = ''; }
        } else {
          if (lbl) lbl.textContent = tr('trade.sellPctLabel', 'Satış Yüzdesi (%)');
          if (sub) sub.textContent = tr('trade.confirmSellBtn', 'Satışı Onayla');
          if (inp) { inp.min = '1'; inp.max = '100'; inp.value = '100'; }
        }
        updateTradePreview();
      });
    });

    document.getElementById('ecoTradeAmountInput')?.addEventListener('input', updateTradePreview);
    document.querySelectorAll('[data-trade-pct]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pct = Number(btn.getAttribute('data-trade-pct'));
        const inp = document.getElementById('ecoTradeAmountInput');
        if (!inp) return;
        if (state.tradeSide === 'buy') {
          const wallet = Number(state.me?.wallet ?? state.portfolio?.walletPi ?? 0);
          inp.value = String(Math.max(10, Math.floor((wallet * pct) / 100)));
        } else {
          inp.value = String(pct);
        }
        updateTradePreview();
      });
    });

    document.getElementById('ecoTradeForm')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (!state.selectedAssetCode || !state.botOnline) return;
      const fb = document.getElementById('ecoTradeFeedback');
      const val = Number(document.getElementById('ecoTradeAmountInput')?.value || 0);
      if (state.tradeSide === 'buy' && val >= (config.largeTradeConfirmPi || 5000) && window.confirmDialog) {
        const ok = await window.confirmDialog({
          title: tr('trade.largeConfirmTitle', 'Büyük İşlem Onayı'),
          message: `${state.selectedAssetCode} — ${formatPi(val, lang)}. ${tr('trade.largeConfirmMsg', 'Bu sanal borsa işlemini onaylıyor musun?')}`,
        });
        if (!ok) return;
      }

      const subBtn = document.getElementById('ecoTradeSubmitBtn');
      if (subBtn) subBtn.disabled = true;
      const body =
        state.tradeSide === 'buy'
          ? { amountPi: String(Math.floor(val)) }
          : val >= 100
            ? { all: true }
            : { pct: Math.floor(val) };
      const r = await apiFetch(`/markets/${encodeURIComponent(state.selectedAssetCode)}/${state.tradeSide}`, {
        method: 'POST',
        body,
      });
      if (subBtn) subBtn.disabled = false;
      if (!r.ok) {
        if (fb) {
          fb.hidden = false;
          fb.textContent = r.error || tr('err.GENERIC', 'İşlem başarısız');
        }
        return;
      }
      if (fb) fb.hidden = true;
      playSound('win');
      showToast(
        state.tradeSide === 'buy'
          ? `${state.selectedAssetCode} ${tr('trade.boughtToast', 'alımı tamamlandı!')}`
          : `${state.selectedAssetCode} ${tr('trade.soldToast', 'satışı tamamlandı!')}`,
        'success'
      );
      await refreshUserData();
    });

    // Emir formu
    document.getElementById('ecoOrderTypeSelect')?.addEventListener('change', (ev) => {
      const isBuy = ev.target.value === 'limit_buy';
      const allWrap = document.getElementById('ecoOrderSellAllWrap');
      const amtLbl = document.getElementById('ecoOrderAmountLabel');
      if (allWrap) allWrap.hidden = isBuy;
      if (amtLbl) amtLbl.textContent = isBuy ? tr('orders.amountPiLabel', 'Tutar (Pi)') : tr('orders.microUnitsLabel', 'Mikro Adet');
    });

    document.getElementById('ecoOrderForm')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (!state.selectedAssetCode || !state.botOnline) return;
      const type = document.getElementById('ecoOrderTypeSelect')?.value;
      const pricePi = Number(document.getElementById('ecoOrderTriggerInput')?.value || 0);
      const triggerPriceMilli = String(Math.round(pricePi * 1000));
      const amtVal = document.getElementById('ecoOrderAmountInput')?.value;
      const sellAll = Boolean(document.getElementById('ecoOrderSellAllCheck')?.checked);
      const fb = document.getElementById('ecoOrderFeedback');

      const body = { code: state.selectedAssetCode, type, triggerPriceMilli };
      if (type === 'limit_buy') body.amountPi = String(Math.floor(Number(amtVal || 0)));
      else if (sellAll) body.all = true;
      else body.microUnits = String(Math.floor(Number(amtVal || 0)));

      const r = await apiFetch('/orders', { method: 'POST', body });
      if (!r.ok) {
        if (fb) {
          fb.hidden = false;
          fb.textContent = r.error || tr('err.GENERIC', 'Emir oluşturulamadı');
        }
        return;
      }
      if (fb) fb.hidden = true;
      showToast(tr('orders.createdToast', 'Emir oluşturuldu!'), 'success');
      await refreshUserData();
    });

    // Portföy Hepsini Sat & Equity Dönem
    document.getElementById('ecoSellAllBtn')?.addEventListener('click', async () => {
      const ok = window.confirmDialog
        ? await window.confirmDialog({
            title: tr('portfolio.sellAllConfirmTitle', 'Tüm Pozisyonları Sat'),
            message: tr('portfolio.sellAllConfirmMsg', 'Portföyündeki tüm açık pozisyonlar güncel piyasa fiyatından satılacak. Onaylıyor musun?'),
            variant: 'danger',
          })
        : false;
      if (!ok) return;
      const r = await apiFetch('/portfolio/sell-all', { method: 'POST', body: {} });
      if (r.ok) {
        showToast(`${r.soldCount || 0} ${tr('portfolio.soldAllToast', 'pozisyon satıldı.')}`, 'success');
        await refreshUserData();
      } else {
        showToast(r.error || tr('err.GENERIC', 'Satılamadı'), 'danger');
      }
    });

    document.querySelectorAll('[data-eq-period]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-eq-period]').forEach((b) => b.classList.toggle('is-active', b === btn));
        loadEquityForPeriod(btn.getAttribute('data-eq-period'));
      });
    });

    // Cüzdan: Günlük, Yardım, Transfer, Geçmiş, PnL, Ayarlar
    document.getElementById('ecoClaimDailyBtn')?.addEventListener('click', async () => {
      const r = await apiFetch('/daily', { method: 'POST', body: {} });
      if (r.ok) {
        playSound('win');
        showToast(`🎁 +${formatPi(r.amount, lang)} (${r.streak} ${tr('wallet.streakDays', 'gün')})`, 'success');
        await refreshUserData();
      } else {
        showToast(r.error || tr('err.GENERIC', 'Alınamadı'), 'danger');
      }
    });

    document.getElementById('ecoClaimHelpBtn')?.addEventListener('click', async () => {
      const r = await apiFetch('/help', { method: 'POST', body: {} });
      if (r.ok) {
        playSound('win');
        showToast(`🆘 +${formatPi(r.amount, lang)}`, 'success');
        await refreshUserData();
      } else {
        showToast(r.error || tr('err.GENERIC', 'Alınamadı'), 'danger');
      }
    });

    // Transfer rehber araması ve ücret önizlemesi
    const trSearch = document.getElementById('ecoTransferSearch');
    const trPicker = document.getElementById('ecoTransferPickerList');
    const trSel = document.getElementById('ecoTransferSelected');
    const trToHidden = document.getElementById('ecoTransferToAcct');
    let trSearchTimer = null;
    trSearch?.addEventListener('input', () => {
      clearTimeout(trSearchTimer);
      const q = trSearch.value.trim();
      trSearchTimer = setTimeout(async () => {
        const r = await apiFetch(`/members/search?q=${encodeURIComponent(q)}`);
        const items = Array.isArray(r?.items) ? r.items : [];
        if (items.length === 0) {
          if (trPicker) trPicker.hidden = true;
          return;
        }
        trPicker.hidden = false;
        trPicker.innerHTML = items
          .map(
            (m) =>
              `<button type="button" class="eco-member-pick-item" data-tr-acct="${escapeHtml(m.acct)}" data-tr-label="${escapeHtml(m.label)}" data-fx="off"><span>${escapeHtml(m.label)}</span><small>${m.kind === 'google' ? 'Site' : 'Discord'}</small></button>`
          )
          .join('');
        trPicker.querySelectorAll('[data-tr-acct]').forEach((it) => {
          it.addEventListener('click', () => {
            trToHidden.value = it.getAttribute('data-tr-acct');
            trSel.hidden = false;
            trSel.textContent = `✓ ${it.getAttribute('data-tr-label')}`;
            trPicker.hidden = true;
            trSearch.value = '';
          });
        });
      }, 220);
    });

    document.getElementById('ecoTransferAmount')?.addEventListener('input', (ev) => {
      const box = document.getElementById('ecoTransferPreview');
      if (!box) return;
      const calc = computeTransferFeeClient(ev.target.value, config.transferFeePct, config.transferMinFee);
      if (!calc || calc.amount < (config.transferMin || 10)) {
        box.innerHTML = `<span>${escapeHtml(tr('wallet.transferPreviewHint', 'En az 10 Pi gir. %5 ücret gönderenden düşülür.'))}</span>`;
        return;
      }
      box.innerHTML = `
        <div class="eco-preview-row"><span>${escapeHtml(tr('wallet.recipientReceives', 'Alıcıya Geçen'))}</span><strong>${escapeHtml(formatPi(calc.amount, lang))}</strong></div>
        <div class="eco-preview-row"><span>${escapeHtml(tr('wallet.transferFeeLabel', 'Transfer Ücreti (%5)'))}</span><strong>${escapeHtml(formatPi(calc.fee, lang))}</strong></div>
        <div class="eco-preview-row"><span>${escapeHtml(tr('wallet.totalDeduct', 'Toplam Kesinti'))}</span><strong>${escapeHtml(formatPi(calc.totalDeduction, lang))}</strong></div>
      `;
    });

    document.getElementById('ecoTransferForm')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const to = trToHidden?.value || '';
      const amount = Math.floor(Number(document.getElementById('ecoTransferAmount')?.value || 0));
      const calc = computeTransferFeeClient(amount, config.transferFeePct, config.transferMinFee);
      if (!to || !calc || amount < 10) {
        showToast(tr('wallet.transferInvalidErr', 'Lütfen alıcı ve geçerli bir tutar seç.'), 'danger');
        return;
      }
      const ok = window.confirmDialog
        ? await window.confirmDialog({
            title: tr('wallet.transferConfirmTitle', 'Transfer Onayı'),
            message: `${trSel?.textContent || to} → ${formatPi(calc.amount, lang)} (+${formatPi(calc.fee, lang)} ${tr('wallet.feeShort', 'ücret')}). ${tr('wallet.transferConfirmMsg', 'Göndermeyi onaylıyor musun?')}`,
          })
        : true;
      if (!ok) return;
      const r = await apiFetch('/transfer', { method: 'POST', body: { to, amount: String(amount) } });
      if (r.ok) {
        playSound('win');
        showToast(tr('wallet.transferSuccess', 'Transfer tamamlandı!'), 'success');
        document.getElementById('ecoTransferAmount').value = '';
        await refreshUserData();
        loadHistory({ reset: true });
      } else {
        showToast(r.error || tr('err.GENERIC', 'Gönderilemedi'), 'danger');
      }
    });

    document.querySelectorAll('[data-pnl-win]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.pnlWindow = btn.getAttribute('data-pnl-win');
        document.querySelectorAll('[data-pnl-win]').forEach((b) => b.classList.toggle('is-active', b === btn));
        renderWalletTab();
      });
    });

    document.getElementById('ecoHistoryTypeFilter')?.addEventListener('change', (ev) => {
      state.historyType = ev.target.value;
      loadHistory({ reset: true });
    });
    document.getElementById('ecoHistoryLoadMoreBtn')?.addEventListener('click', () => loadHistory({ reset: false }));

    document.getElementById('ecoSaveLimitBtn')?.addEventListener('click', async () => {
      const limit = Math.floor(Number(document.getElementById('ecoDailyLossInput')?.value || 0));
      const r = await apiFetch('/settings', { method: 'POST', body: { limit: String(limit) } });
      if (r.ok) {
        showToast(
          r.limitMode === 'delayed_increase'
            ? tr('wallet.limitDelayedToast', 'Limit artırma talebi 24 saat sonra yürürlüğe girecek.')
            : tr('wallet.limitSavedToast', 'Günlük kayıp limiti güncellendi.'),
          'success'
        );
        await refreshUserData();
      } else {
        showToast(r.error || tr('err.GENERIC', 'Kaydedilemedi'), 'danger');
      }
    });

    document.querySelectorAll('[data-break-hours]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const hours = Number(btn.getAttribute('data-break-hours'));
        const ok = window.confirmDialog
          ? await window.confirmDialog({
              title: tr('games.breakConfirmTitle', 'Oyun Molası Başlat'),
              message: `${hours} ${tr('wallet.hoursWord', 'saat')} — ${tr('games.breakConfirmMsg', 'Bu mola geri alınamaz ve kısaltılamaz. Onaylıyor musun?')}`,
              variant: 'danger',
            })
          : false;
        if (!ok) return;
        const r = await apiFetch('/break', { method: 'POST', body: { hours } });
        if (r.ok) {
          showToast(tr('games.breakStartedToast', 'Oyun molası başlatıldı.'), 'success');
          await refreshUserData();
        } else {
          showToast(r.error || tr('err.GENERIC', 'Başlatılamadı'), 'danger');
        }
      });
    });

    document.getElementById('ecoPrivacyToggle')?.addEventListener('change', async (ev) => {
      const privacyHidden = Boolean(ev.target.checked);
      const r = await apiFetch('/settings', { method: 'POST', body: { privacyHidden } });
      if (r.ok) {
        showToast(tr('wallet.privacySavedToast', 'Sıralama gizlilik tercihin güncellendi.'), 'success');
        await refreshUserData();
      } else {
        ev.target.checked = !privacyHidden;
        showToast(r.error || tr('err.GENERIC', 'Güncellenemedi'), 'danger');
      }
    });

    document.getElementById('ecoSoundsToggle')?.addEventListener('change', (ev) => {
      try {
        window.localStorage.setItem('ui-sounds', ev.target.checked ? 'on' : 'off');
      } catch (_) {}
    });

    document.querySelectorAll('[data-lb-period]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.leaderboardPeriod = btn.getAttribute('data-lb-period');
        document.querySelectorAll('[data-lb-period]').forEach((b) => b.classList.toggle('is-active', b === btn));
        loadLeaderboard();
      });
    });

    // =========================================================================
    // CANLI SSE ABONELİĞİ (EconomyRealtime)
    // =========================================================================
    const rt =
      window.EconomyRealtime &&
      window.EconomyRealtime.createEconomyRealtime({ streamUrl: config.streamUrl || '/borsa/akis' });

    if (rt) {
      rt.on('bot_status', (d) => setBotOnline(Boolean(d && d.online)));
      rt.on('snapshot', (d) => {
        if (d && Array.isArray(d.markets)) {
          state.markets = d.markets;
          if (d.mood) state.mood = d.mood;
          setBotOnline(true);
          renderMarketTab();
          renderKpiStrip({ isLiveTick: true });
        }
      });
      rt.on('tick', (d) => {
        if (!d || !d.prices) return;
        setBotOnline(true);
        state.markets = state.markets.map((a) => {
          const nxt = d.prices[a.code];
          if (!nxt) return a;
          const pStr = typeof nxt === 'object' ? String(nxt.priceMilli || a.priceMilli) : String(nxt);
          const chg = typeof nxt === 'object' && typeof nxt.change24hPct === 'number' ? nxt.change24hPct : a.change24hPct;
          const spark = [...(Array.isArray(a.sparkline) ? a.sparkline : []), pStr].slice(-48);
          return { ...a, priceMilli: pStr, change24hPct: chg, sparkline: spark };
        });
        if (state.selectedAssetCode && d.prices[state.selectedAssetCode]) {
          const nxt = d.prices[state.selectedAssetCode];
          const pStr = typeof nxt === 'object' ? String(nxt.priceMilli) : String(nxt);
          if (state.assetDetail) {
            state.assetDetail.priceMilli = pStr;
            document.getElementById('ecoDrawerAssetPrice').textContent = formatPriceMilli(pStr, lang);
            updateTradePreview();
          }
          if (detailChart) detailChart.appendTick(Number(pStr), d.ts || Date.now());
        }
        renderMarketTab();
        renderKpiStrip({ isLiveTick: true });
      });
      rt.on('mood', (m) => {
        if (m && typeof m.score === 'number') {
          state.mood = m;
          renderKpiStrip({ isLiveTick: true });
        }
      });
      rt.on('news', (nw) => {
        if (nw) {
          state.news = [nw, ...state.news].slice(0, 50);
          renderNewsTickerAndLists();
          renderMarketTab();
        }
      });
      rt.on('halt', (h) => {
        if (h && h.code) {
          state.markets = state.markets.map((a) => (a.code === h.code ? { ...a, status: 'halted', haltedUntil: h.haltedUntil } : a));
          renderMarketTab();
          if (state.selectedAssetCode === h.code && state.assetDetail) {
            state.assetDetail.status = 'halted';
            state.assetDetail.haltedUntil = h.haltedUntil;
            renderAssetDrawerContent();
            if (detailChart) detailChart.setOverlays({ isHalted: true });
          }
        }
      });
      rt.on('resume', (r) => {
        if (r && r.code) {
          state.markets = state.markets.map((a) => (a.code === r.code ? { ...a, status: 'open', haltedUntil: null } : a));
          renderMarketTab();
          if (state.selectedAssetCode === r.code && state.assetDetail) {
            state.assetDetail.status = 'open';
            state.assetDetail.haltedUntil = null;
            renderAssetDrawerContent();
            if (detailChart) detailChart.setOverlays({ isHalted: false });
          }
        }
      });
      rt.on('wallet', () => refreshUserData());
      rt.on('fill', (f) => {
        showToast(`${f.code || ''} ${tr('orders.filledToast', 'emrin gerçekleşti!')}`, 'success');
        refreshUserData();
      });
      rt.on('lottery', (d) => gamesCtrl && gamesCtrl.onSseLottery(d));
      rt.on('duel', () => gamesCtrl && gamesCtrl.onSseDuel());
      rt.start();

      document.getElementById('ecoRetryConnectBtn')?.addEventListener('click', () => {
        rt.forceReconnect();
        loadBootstrap();
      });
    }

    // Başlangıç sekmesini hash'ten oku ve başlat
    const initHash = window.location.hash.replace(/^#/, '').toLowerCase();
    switchTab(VALID_TABS.includes(initHash) ? initHash : 'piyasa', { updateHash: false });
    loadBootstrap();
  }

  return {
    boot,
    formatPi,
    formatPriceMilli,
    formatMicroUnits,
    formatPct,
    computeBuyPreviewClient,
    computeSellPreviewClient,
    computeTransferFeeClient,
  };
});
