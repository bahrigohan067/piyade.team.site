/**
 * ==============================================================================
 * 🎲 PIYADE WORLD — 9 ŞANS OYUNU & SORUMLU OYUN ARAYÜZÜ (economy-games.js)
 * ==============================================================================
 * - KESİN İLKE: İstemci HİÇBİR oyun sonucu üretmez (istemci RNG YOK!).
 *   Tüm sonuçlar sunucudan (/borsa/api/games/*, /lottery*, /duels*, /wheel/free)
 *   gelir; tarayıcıdaki tüm animasyonlar (roket, 48 dilimli çark, 3D para,
 *   slot makaraları, kazıma folyosu) tamamen kozmetiktir.
 * - Taç Roketi: RocketCanvas motoruyla eğri ucunda teğet roket + patlama/çekilme.
 * - Taç Çarkı: WheelCanvas 48 dilimli kalıcı tuval (kaldığı açıdan devam eder).
 * - Haftalık Piyango: 3 adımlı şerit, bilet no onay kartı, dairesel geri sayım,
 *   tek katılımcı %100 açıklaması ve /lottery/me geçmiş çekilişler.
 * - Yazı-Tura: Çift yüzlü (YAZI π / TURA taç) 3D para, sunucu face eşleşmesi,
 *   son 10 atış geçmişi.
 * - Piyade Slot: 3 makara dikey şerit (28 sembol), hareket bulanıklığı ve
 *   1.2s / 1.9s / 2.6s sıralı duruş (sahte kıl payı yavaşlatma YOK).
 * - Piyade Kazı Kazan: ScratchTicket bileşeni (temiz bilet + %55 otomatik açılış).
 * ==============================================================================
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.EconomyGames = factory();
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const SLOT_REEL_STOP_MS = Object.freeze([1200, 1900, 2600]);
  const SLOT_STRIP_LENGTH = 28;
  const LOTTERY_WEEK_MS = 7 * 24 * 60 * 60 * 1000;
  const INLINE_UI_GAME_IDS = Object.freeze(['yazitura', 'slot', 'blackjack', 'mayin', 'piyango', 'duello']);

  /**
   * Verilen oyun kimliğinin tarayıcı arayüz modülünün yüklü ve açılabilir olup olmadığını döndürür.
   * Bilinmeyen yeni bir oyun veya eksik modül sessizce gizlenmez; kart "Yeni • Güncelleniyor" gösterir.
   */
  function isGameUiAvailable(gameId, runtimeEnv) {
    const id = String(gameId || '').trim().toLowerCase();
    if (!id) return false;
    if (INLINE_UI_GAME_IDS.includes(id)) return true;
    const env = runtimeEnv || (typeof window !== 'undefined' ? window : globalThis);
    if (id === 'roket') {
      return Boolean(env && env.RocketCanvas && typeof env.RocketCanvas.createRocketCanvas === 'function');
    }
    if (id === 'cark') {
      return Boolean(env && env.WheelCanvas && typeof env.WheelCanvas.createWheelCanvas === 'function');
    }
    if (id === 'kazikazan') {
      return Boolean(env && env.ScratchTicket && typeof env.ScratchTicket.createScratchTicketController === 'function');
    }
    return false;
  }

  /**
   * Başlıktaki oyun sayısını katalogdaki gerçek kart sayısıyla birebir eşitler.
   */
  function formatGamesSubtitle(count, trFn, lang = 'tr') {
    const t = typeof trFn === 'function' ? trFn : (_k, fb) => fb;
    if (typeof count === 'number' && Number.isInteger(count) && count >= 0) {
      const tpl = t(
        'games.subtitleCount',
        lang === 'en'
          ? '{count} entertainment chance games • Server-verified fair outcomes'
          : '{count} eğlence amaçlı şans oyunu • Sunucu doğrulamalı adil sonuçlar'
      );
      return String(tpl).replace(/\{count\}/g, String(count));
    }
    return t(
      'games.subtitleLoading',
      lang === 'en'
        ? 'Entertainment chance games • Server-verified fair outcomes'
        : 'Eğlence amaçlı şans oyunları • Sunucu doğrulamalı adil sonuçlar'
    );
  }

  /**
   * Tek bir katalog oyun kaydını kart görünüm modeline dönüştürür (sabit oyun listesi YOK).
   * - İflas durumunda oyun kartları ASLA soluklaşmaz veya kilitlenmez; "Masayı Aç" normal açılır.
   */
  function buildCatalogCardModel(g, { lang = 'tr', tr, lockReason = null, runtimeEnv } = {}) {
    const t = typeof tr === 'function' ? tr : (_k, fb) => fb;
    const id = String((g && g.id) || '').trim();
    const title =
      (g && g.name && (lang === 'en' ? g.name.en || g.name.tr : g.name.tr || g.name.en)) || id;
    const desc = t(
      `games.desc.${id}`,
      (g && g.description && (lang === 'en' ? g.description.en || g.description.tr : g.description.tr || g.description.en)) ||
        t('games.unknownDesc', lang === 'en' ? 'Newly added chance game.' : 'Yeni eklenen şans oyunu.')
    );
    const hasRtp = g && g.targetRtpPct !== undefined && g.targetRtpPct !== null && Number.isFinite(Number(g.targetRtpPct));
    const rtpLabel = hasRtp ? `RTP %${Number(g.targetRtpPct).toFixed(0)}` : '';
    const minBetNum = g && Number.isFinite(Number(g.minBet)) && Number(g.minBet) > 0 ? Number(g.minBet) : null;
    let betRangeText = '';
    if (id === 'kazikazan' && g && Array.isArray(g.prices) && g.prices.length > 0) {
      const nums = g.prices.map(Number).filter((n) => Number.isFinite(n) && n > 0);
      if (nums.length > 0) {
        betRangeText = `${formatPi(Math.min(...nums), lang)} – ${formatPi(Math.max(...nums), lang)}`;
      }
    } else if (id === 'piyango') {
      const price = Number(g && (g.ticketPrice || g.minBet)) || 100;
      betRangeText = formatPi(price, lang);
    } else if (minBetNum !== null) {
      betRangeText = `${formatPi(minBetNum, lang)} • ${t('games.betUpToBalance', lang === 'en' ? 'Up to balance' : 'Bakiye kadar')}`;
    }
    const uiAvailable = isGameUiAvailable(id, runtimeEnv);
    return {
      id,
      title,
      desc,
      emoji: (g && g.emoji) || '🎲',
      rtpLabel,
      betRangeText,
      uiAvailable,
      isUpdating: !uiAvailable,
      isScratch: id === 'kazikazan',
      lockReason: uiAvailable ? lockReason : null,
    };
  }

  function buildScratchCardBadgeSvg() {
    return `
      <svg viewBox="0 0 40 40" class="eco-game-scratch-svg" width="32" height="32" aria-hidden="true">
        <rect x="4" y="8" width="32" height="24" rx="5" class="eco-scratch-ico-body" />
        <path d="M4 16 a4 4 0 0 1 0 8" class="eco-scratch-ico-notch" />
        <path d="M36 16 a4 4 0 0 0 0 8" class="eco-scratch-ico-notch" />
        <path d="M12 24 L10 15 L15.5 19 L20 12.5 L24.5 19 L30 15 L28 24 Z" class="eco-scratch-ico-crown" />
        <rect x="12" y="24" width="16" height="3" rx="1.2" class="eco-scratch-ico-crown" />
      </svg>
    `;
  }

  /**
   * Taç Roketi anlık kozmetik çarpan formülü (sunucu rules.js ile birebir; çöküş noktasını bilmez!).
   */
  function computeRocketDisplayMultiplier(startedAtMs, nowMs, growthRate = 0.065, maxMult = 1000) {
    const elapsedSec = Math.max(0, (Number(nowMs) - Number(startedAtMs)) / 1000);
    const raw = Math.exp(Number(growthRate || 0.065) * elapsedSec);
    const clamped = Math.max(1, Math.min(Number(maxMult || 1000), raw));
    return Math.floor(clamped * 100) / 100;
  }

  /**
   * Bahis üst sınırı artık doğrudan cüzdan bakiyesidir ("parası kadar").
   */
  function computeWalletBetCap(walletPi) {
    return Math.max(0, Math.floor(Number(walletPi) || 0));
  }

  /**
   * %25 / %50 / Hepsi (%100) hızlı bahis çipi değerini doğrudan cüzdan bakiyesinden hesaplar.
   */
  function computeChipBetValue(walletPi, pct, minBet = 10) {
    const w = computeWalletBetCap(walletPi);
    const min = Math.max(1, Math.floor(Number(minBet) || 10));
    if (w < min) return 0;
    const p = Number(pct);
    if (p >= 100) return w;
    const raw = Math.floor((w * p) / 100);
    return Math.max(min, Math.min(w, raw));
  }

  /**
   * Girilen bahsi cüzdan bakiyesinde kıstırır; aşıldıysa nazik ipucu bayrağını döndürür.
   */
  function clampBetToWallet(rawBet, walletPi, minBet = 10) {
    const w = computeWalletBetCap(walletPi);
    const min = Math.max(1, Math.floor(Number(minBet) || 10));
    const n = Math.floor(Number(rawBet) || 0);
    if (n > w) {
      return { value: w, exceededBalance: true };
    }
    return { value: Math.max(min, n), exceededBalance: false };
  }

  /**
   * Verilen oyun veya genel durum için iflas kontrolü.
   */
  function isAccountBankrupt({ walletPi = 0, minBet = 10, meBankrupt = false, forceBankrupt = false } = {}) {
    if (forceBankrupt || meBankrupt) return true;
    const w = computeWalletBetCap(walletPi);
    const min = Math.max(1, Math.floor(Number(minBet) || 10));
    return w < min;
  }

  /**
   * Yazı-Tura sunucu yanıtından gelen kesin yüzü ('yazi' | 'tura') çıkarır.
   */
  function resolveCoinLandingFace(res) {
    if (!res || typeof res !== 'object') return 'yazi';
    const raw = String(
      res.face ||
        (res.outcome && (res.outcome.face || res.outcome.landing || res.outcome.result)) ||
        'yazi'
    )
      .trim()
      .toLowerCase();
    return raw === 'tura' || raw === 'tails' ? 'tura' : 'yazi';
  }

  /**
   * Slot makarası için 28 sembollük deterministik dikey şerit üretir (istemci RNG YOK).
   * - İndeks 0: sunucudan gelen kesin son sembol (şerit yukarıdan aşağı kayarak indeks 0'da durur).
   * - İndeks stripLength-1: önceki görünen sembol (kesintisiz başlangıç).
   */
  function buildSlotReelStrip(symbols, finalEmoji, prevEmoji, reelIdx = 0, spinSeq = 1, stripLen = SLOT_STRIP_LENGTH) {
    const pool =
      Array.isArray(symbols) && symbols.length > 0
        ? symbols.map((s) => (typeof s === 'string' ? s : s.emoji || '🪙'))
        : ['👑', '7️⃣', '🥓', '🚂', '🔥', '🛡️', '🪙', '🍀'];
    const len = Math.max(24, Math.floor(Number(stripLen) || SLOT_STRIP_LENGTH));
    const strip = new Array(len);
    strip[0] = finalEmoji || pool[0];
    strip[len - 1] = prevEmoji || pool[reelIdx % pool.length];
    for (let i = 1; i < len - 1; i += 1) {
      const pick = (i * 5 + reelIdx * 3 + spinSeq * 7) % pool.length;
      strip[i] = pool[pick];
    }
    return strip;
  }

  /**
   * Piyango bilet numarasını okunaklı dört haneli bilet etiketine çevirir.
   */
  function formatTicketNo(raw) {
    const prefix = String.fromCharCode(35);
    if (raw === null || raw === undefined) return `${prefix}${'0'.repeat(4)}`;
    const str = typeof raw === 'object' ? String(raw.no ?? raw.ticketNo ?? raw.id ?? '') : String(raw);
    const cleaned = str.replace(/^#/, '').trim();
    if (/^\d+$/.test(cleaned)) {
      return `${prefix}${cleaned.padStart(4, '0')}`;
    }
    return cleaned ? `${prefix}${cleaned}` : `${prefix}${'0'.repeat(4)}`;
  }

  /**
   * Piyango geri sayım halkasının 7 günlük ilerleme oranını (0..1) hesaplar.
   */
  function computeLotteryRingProgress(nextDrawAtMs, nowMs = Date.now()) {
    const target = Number(nextDrawAtMs || 0);
    if (!target) return 0;
    const rem = Math.max(0, Math.min(LOTTERY_WEEK_MS, target - Number(nowMs)));
    return Math.max(0, Math.min(1, 1 - rem / LOTTERY_WEEK_MS));
  }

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

  function formatCountdown(targetMs, lang = 'tr') {
    const diff = Math.max(0, Number(targetMs || 0) - Date.now());
    if (diff <= 0) return lang === 'en' ? 'Ready' : 'Hazır';
    const totalSec = Math.ceil(diff / 1000);
    const days = Math.floor(totalSec / 86400);
    const hrs = Math.floor((totalSec % 86400) / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    if (days > 0) return `${days}${lang === 'en' ? 'd' : 'g'} ${hrs}${lang === 'en' ? 'h' : 's'}`;
    if (hrs > 0) return `${hrs}${lang === 'en' ? 'h' : 's'} ${mins}${lang === 'en' ? 'm' : 'dk'}`;
    if (mins > 0) return `${mins}${lang === 'en' ? 'm' : 'dk'} ${secs}${lang === 'en' ? 's' : 'sn'}`;
    return `${secs}${lang === 'en' ? 's' : 'sn'}`;
  }

  function prefersReducedMotion() {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function renderCardChip(card) {
    if (!card || typeof card !== 'object') return '<span class="eco-bj-card is-back">?</span>';
    const rank = escapeHtml(card.rank || card.r || '?');
    const suitRaw = String(card.suit || card.s || '');
    const suitMap = { S: '♠', H: '♥', D: '♦', C: '♣', spades: '♠', hearts: '♥', diamonds: '♦', clubs: '♣' };
    const suit = suitMap[suitRaw] || escapeHtml(suitRaw);
    const isRed = suit === '♥' || suit === '♦';
    return `<span class="eco-bj-card${isRed ? ' is-red' : ''}"><span>${rank}</span><span>${suit}</span></span>`;
  }

  function buildCoinSvgFace(side, lang = 'tr') {
    if (side === 'tura') {
      const label = lang === 'en' ? 'TAILS' : 'TURA';
      return `
        <svg viewBox="0 0 120 120" class="eco-coin-svg" aria-hidden="true">
          <circle cx="60" cy="60" r="56" class="eco-coin-rim-outer" />
          <circle cx="60" cy="60" r="49" class="eco-coin-inner-tura" />
          <circle cx="60" cy="60" r="44" class="eco-coin-dashed-ring" />
          <path d="M33 66 L26 39 L45 50 L60 28 L75 50 L94 39 L87 66 Z" class="eco-coin-crown-shape" />
          <rect x="33" y="65" width="54" height="8" rx="3" class="eco-coin-crown-band" />
          <polygon points="60,41 65,49 60,57 55,49" class="eco-coin-gem" />
          <text x="60" y="92" text-anchor="middle" class="eco-coin-face-label">${escapeHtml(label)}</text>
        </svg>
      `;
    }
    const label = lang === 'en' ? 'HEADS' : 'YAZI';
    return `
      <svg viewBox="0 0 120 120" class="eco-coin-svg" aria-hidden="true">
        <circle cx="60" cy="60" r="56" class="eco-coin-rim-outer" />
        <circle cx="60" cy="60" r="49" class="eco-coin-inner-yazi" />
        <circle cx="60" cy="60" r="44" class="eco-coin-dashed-ring" />
        <text x="60" y="34" text-anchor="middle" class="eco-coin-brand-arc">Pi_COİN</text>
        <text x="60" y="74" text-anchor="middle" class="eco-coin-pi-glyph">π</text>
        <text x="60" y="95" text-anchor="middle" class="eco-coin-face-label">${escapeHtml(label)}</text>
      </svg>
    `;
  }

  function createGamesController({
    config,
    i18n,
    apiFetch,
    onRefreshSummary,
    onShowProof,
    onToast,
    getWalletPi,
    getMe,
    onClaimDaily,
    onClaimHelp,
    onGoPortfolio,
    isBotOnline,
    playSound,
  }) {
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

    const gridEl = document.getElementById('ecoGamesGrid');
    const subtitleEl = document.getElementById('ecoGamesSubtitle');
    const bankruptHeaderChipEl = document.getElementById('ecoGamesBankruptChip');
    const settingsCollapseEl = document.getElementById('ecoGameSettingsCollapse');
    const selfLimitBadgeEl = document.getElementById('ecoSelfLimitBadge');
    const selfLimitInputEl = document.getElementById('ecoSelfLimitInput');
    const saveSelfLimitBtn = document.getElementById('ecoSaveSelfLimitBtn');
    const removeSelfLimitBtn = document.getElementById('ecoRemoveSelfLimitBtn');
    const selfLimitActiveNoteEl = document.getElementById('ecoSelfLimitActiveNote');
    const roleNoticeEl = document.getElementById('ecoGameRoleNotice');
    const stageEl = document.getElementById('ecoGameStage');
    const stageBodyEl = document.getElementById('ecoGameStageBody');
    const stageEmojiEl = document.getElementById('ecoStageEmoji');
    const stageTitleEl = document.getElementById('ecoStageTitle');
    const stageMetaEl = document.getElementById('ecoStageMeta');
    const stageCloseBtn = document.getElementById('ecoStageCloseBtn');
    const stageHelpBtn = document.getElementById('ecoStageHelpBtn');
    const crossBannerEl = document.getElementById('ecoCrossPlatformBanner');

    let catalog = null;
    let lotteryState = null;
    let lotteryMeState = null;
    let lastLotteryPurchase = null;
    let duelsList = [];
    let selectedGameId = null;
    let activeSessions = [];
    let initialLoadedSessionIds = new Set();
    let hasCompletedInitialLoad = false;
    let lastResultByGame = {};
    let selectedScratchPrice = 50;
    let forcedBankruptGameId = null;
    let lastRenderedBankruptState = null;

    // Kalıcı oyun durumları (ekran yenilenmedikçe korunur)
    let coinChoice = 'yazi';
    let coinCumAngleDeg = 0;
    let coinHistory = []; // en fazla 10 kayıt: { face: 'yazi'|'tura', won: boolean }
    let slotSpinSeq = 0;
    let slotCurrentReels = ['👑', '🪙', '🍀'];
    let slotTimers = [];
    let wheelSavedAngleDeg = 0;
    let wheelInstance = null;
    let rocketCanvasCtrl = null;
    let scratchTicketCtrl = null;
    let duelPickerInstance = null;

    // Roket yerel çizim döngüsü ve sunucu tick yoklaması
    let rocketRafId = null;
    let rocketPollTimer = null;
    let rocketServerOffsetMs = 0;
    let countdownInterval = null;

    function stopSlotTimers() {
      slotTimers.forEach((id) => {
        clearTimeout(id);
        clearInterval(id);
      });
      slotTimers = [];
    }

    function stopRocketLoops() {
      if (rocketRafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rocketRafId);
        rocketRafId = null;
      }
      if (rocketPollTimer !== null) {
        clearInterval(rocketPollTimer);
        rocketPollTimer = null;
      }
    }

    function cleanupStageHelpers() {
      stopRocketLoops();
      stopSlotTimers();
      if (rocketCanvasCtrl && typeof rocketCanvasCtrl.destroy === 'function') {
        rocketCanvasCtrl.destroy();
      }
      rocketCanvasCtrl = null;
      if (wheelInstance) {
        wheelSavedAngleDeg = wheelInstance.getCurrentAngleDeg();
        if (typeof wheelInstance.destroy === 'function') wheelInstance.destroy();
      }
      wheelInstance = null;
      if (scratchTicketCtrl && typeof scratchTicketCtrl.destroy === 'function') {
        scratchTicketCtrl.destroy();
      }
      scratchTicketCtrl = null;
      if (duelPickerInstance && typeof duelPickerInstance.destroy === 'function') {
        duelPickerInstance.destroy();
      }
      duelPickerInstance = null;
    }

    function upgradeDynamicControls(rootEl = stageBodyEl) {
      if (!rootEl) return;
      if (window.UiNumber && typeof window.UiNumber.upgradeAll === 'function') {
        window.UiNumber.upgradeAll(rootEl);
      }
      if (window.UiSelect && typeof window.UiSelect.upgradeAll === 'function') {
        window.UiSelect.upgradeAll(rootEl);
      }
      if (window.UiCollapse) {
        if (typeof window.UiCollapse.init === 'function') window.UiCollapse.init(rootEl);
        else if (typeof window.UiCollapse.initAll === 'function') window.UiCollapse.initAll(rootEl);
      }
    }

    function triggerBurst(el, kind = 'confirm') {
      if (el && window.UiFx && typeof window.UiFx.burst === 'function') {
        try {
          window.UiFx.burst(el, kind);
        } catch (_) {}
      }
    }

    function getGeneralMinBet() {
      const meObj = typeof getMe === 'function' ? getMe() : null;
      return Math.max(1, Number(meObj?.minBet || catalog?.minBet || catalog?.general?.minBet || 10));
    }

    function getGameMinBet(def) {
      if (!def) return getGeneralMinBet();
      if (def.id === 'kazikazan' && Array.isArray(def.prices) && def.prices.length > 0) {
        const mins = def.prices.map(Number).filter((n) => Number.isFinite(n) && n > 0);
        if (mins.length > 0) return Math.min(...mins);
      }
      if (def.id === 'piyango') {
        return Math.max(1, Number(lotteryState?.ticketPrice || def.ticketPrice || def.minBet || 100));
      }
      return Math.max(1, Number(def.minBet || getGeneralMinBet()));
    }

    function isGloballyBankrupt() {
      const meObj = typeof getMe === 'function' ? getMe() : null;
      const wallet = computeWalletBetCap(getWalletPi());
      const minBet = getGeneralMinBet();
      const meFlag = meObj && typeof meObj.bankrupt === 'boolean' ? meObj.bankrupt : Boolean(catalog?.bankrupt);
      return Boolean(meFlag) || wallet < minBet;
    }

    function isGameBankrupt(def) {
      const wallet = computeWalletBetCap(getWalletPi());
      const minBet = getGameMinBet(def);
      const meObj = typeof getMe === 'function' ? getMe() : null;
      const meFlag = meObj && typeof meObj.bankrupt === 'boolean' ? meObj.bankrupt : Boolean(catalog?.bankrupt);
      return isAccountBankrupt({
        walletPi: wallet,
        minBet,
        meBankrupt: Boolean(meFlag),
        forceBankrupt: Boolean(def && forcedBankruptGameId === def.id && wallet < minBet),
      });
    }

    function getLockReasonForCard(gameDef) {
      if (!isBotOnline()) return tr('offline.title', 'Piyasa kapalı');
      if (gameDef && gameDef.enabled === false) return tr('games.lockedDisabled', 'Geçici olarak kapalı');
      const cp = catalog && catalog.canPlay;
      // İflas durumunda oyun kartları ASLA soluklaşmaz veya kilitlenmez!
      if (cp && cp.ok === false && cp.reason !== 'BANKRUPT' && cp.reason !== 'SELF_LIMIT_REACHED') {
        if (cp.reason === 'ROLE_REQUIRED' || cp.reason === 'GAMES_ROLE_REQUIRED') {
          return tr('games.lockedRole', 'Oyun rolü gerekiyor');
        }
        if (cp.reason === 'ACCOUNT_FROZEN') return tr('err.ACCOUNT_FROZEN', 'Hesap dondurulmuş');
      }
      return null;
    }

    function renderBankruptHeaderChip() {
      if (!bankruptHeaderChipEl) return;
      bankruptHeaderChipEl.hidden = !isGloballyBankrupt();
    }

    function renderGameSettingsBar() {
      renderBankruptHeaderChip();
      const meObj = typeof getMe === 'function' ? getMe() : null;
      const selfLimit = catalog?.selfLimit || meObj?.selfLimit || null;

      if (settingsCollapseEl) {
        if (!selfLimit || selfLimit.enabled === false) {
          settingsCollapseEl.hidden = true;
        } else {
          settingsCollapseEl.hidden = false;
          const activeAmt = selfLimit.amount !== null && selfLimit.amount !== undefined && Number(selfLimit.amount) > 0
            ? Number(selfLimit.amount)
            : null;
          if (selfLimitInputEl && document.activeElement !== selfLimitInputEl) {
            selfLimitInputEl.value = activeAmt !== null ? String(activeAmt) : '';
          }
          if (removeSelfLimitBtn) removeSelfLimitBtn.hidden = activeAmt === null;
          if (selfLimitBadgeEl) {
            selfLimitBadgeEl.textContent = activeAmt !== null ? formatPi(activeAmt, lang) : '';
            selfLimitBadgeEl.hidden = activeAmt === null;
          }
          if (selfLimitActiveNoteEl) {
            if (activeAmt !== null) {
              const used = Number(selfLimit.usedToday || 0);
              const tpl = tr('games.selfLimitActiveNote', 'Aktif limitin: {limit} • Bugün net kayıp: {used}');
              selfLimitActiveNoteEl.textContent = String(tpl)
                .replace(/\{limit\}/g, formatPi(activeAmt, lang))
                .replace(/\{used\}/g, formatPi(used, lang));
              selfLimitActiveNoteEl.hidden = false;
            } else {
              selfLimitActiveNoteEl.textContent = '';
              selfLimitActiveNoteEl.hidden = true;
            }
          }
        }
      }

      if (roleNoticeEl) {
        const cp = catalog && catalog.canPlay;
        if (cp && cp.ok === false && (cp.reason === 'ROLE_REQUIRED' || cp.reason === 'GAMES_ROLE_REQUIRED')) {
          roleNoticeEl.textContent = `🔒 ${tr('games.roleGateHint', 'Şans oyunları için ilgili topluluk rolü gerekir.')}`;
          roleNoticeEl.hidden = false;
        } else {
          roleNoticeEl.innerHTML = '';
          roleNoticeEl.hidden = true;
        }
      }
    }

    function renderCrossPlatformBanner() {
      if (!crossBannerEl) return;
      const discordSessions = (activeSessions || []).filter((s) => s && s.platform === 'discord');
      if (discordSessions.length === 0) {
        crossBannerEl.hidden = true;
        crossBannerEl.innerHTML = '';
        return;
      }
      const first = discordSessions[0];
      crossBannerEl.hidden = false;
      crossBannerEl.innerHTML = `
        <div class="eco-cross-row">
          <div>
            <strong>💬 ${escapeHtml(tr('games.discordActiveTitle', "Discord'da devam eden oyunun var"))}</strong>
            <p>${escapeHtml(tr('games.discordActiveDesc', 'Bir oyun başladığı platformda sürer. İstersen burada otomatik sonlandırabilirsin.'))} (${escapeHtml(first.game)})</p>
          </div>
          <button type="button" class="btn btn-secondary btn-xs" id="ecoResolveDiscordGameBtn" data-sid="${escapeHtml(first.sessionId)}" data-fx="confirm">
            ${escapeHtml(tr('games.resolveCrossPlatformBtn', 'Otomatik Çöz'))}
          </button>
        </div>
      `;
      const btn = document.getElementById('ecoResolveDiscordGameBtn');
      if (btn) {
        btn.addEventListener('click', async () => {
          const res = await apiFetch(`/games/sessions/${encodeURIComponent(first.sessionId)}/action`, {
            method: 'POST',
            body: { type: 'auto_resolve', forceResolve: true },
          });
          if (res.ok) {
            onToast(tr('games.resolvedSuccess', 'Discord oyunu sonlandırıldı.'), 'success');
            await loadAll();
            onRefreshSummary();
          } else {
            onToast(res.error || tr('err.GENERIC', 'İşlem başarısız'), 'danger');
          }
        });
      }
    }

    function renderGamesGrid() {
      if (!gridEl || !catalog) return;
      const games = Array.isArray(catalog.games) ? catalog.games : [];

      // Başlıktaki oyun sayısı HER ZAMAN görünen katalog kart sayısıyla birebir aynı kaynaktan hesaplanır
      if (subtitleEl) {
        subtitleEl.textContent = formatGamesSubtitle(games.length, tr, lang);
      }

      gridEl.innerHTML = games
        .map((g) => {
          const lockReason = g.id === 'piyango' ? (!isBotOnline() ? tr('offline.title', 'Kapalı') : null) : getLockReasonForCard(g);
          const model = buildCatalogCardModel(g, {
            lang,
            tr,
            lockReason,
          });
          const isSelected = selectedGameId === model.id;
          const iconHtml = model.isScratch
            ? `<span class="eco-game-emoji eco-game-emoji--scratch" aria-hidden="true">${buildScratchCardBadgeSvg()}</span>`
            : `<span class="eco-game-emoji" aria-hidden="true">${escapeHtml(model.emoji)}</span>`;
          const topRightHtml = model.isUpdating
            ? `<span class="eco-game-updating-pill">✨ ${escapeHtml(tr('games.updatingBadge', 'Yeni • Güncelleniyor'))}</span>`
            : (model.rtpLabel ? `<span class="eco-game-rtp">${escapeHtml(model.rtpLabel)}</span>` : '');
          const footerHtml = model.isUpdating
            ? `<div class="eco-game-play-cta eco-game-play-cta--updating">${escapeHtml(tr('games.updatingCta', 'Bilgi Al'))} →</div>`
            : model.lockReason
              ? `<div class="eco-game-lock-pill">🔒 ${escapeHtml(model.lockReason)}</div>`
              : `<div class="eco-game-play-cta">${escapeHtml(tr('games.openGameBtn', 'Masayı Aç'))} →</div>`;

          return `
            <button
              type="button"
              class="glass-card eco-game-card${isSelected ? ' is-selected' : ''}${model.lockReason ? ' is-locked' : ''}${model.isUpdating ? ' is-updating' : ''}"
              data-game-open="${escapeHtml(model.id)}"
              data-game-updating="${model.isUpdating ? '1' : '0'}"
              data-fx="off"
            >
              <div class="eco-game-card-top">
                ${iconHtml}
                ${topRightHtml}
              </div>
              <h3 class="eco-game-name">${escapeHtml(model.title)}</h3>
              <p class="eco-game-desc">${escapeHtml(model.desc)}</p>
              ${model.betRangeText ? `
                <div class="eco-game-meta-row">
                  <span>${escapeHtml(tr('games.betRangeLabel', 'En az bahis'))}: ${escapeHtml(model.betRangeText)}</span>
                </div>
              ` : ''}
              ${footerHtml}
            </button>
          `;
        })
        .join('');

      gridEl.querySelectorAll('[data-game-open]').forEach((btn) => {
        btn.addEventListener('click', () => {
          openGame(btn.getAttribute('data-game-open'));
        });
      });
    }

    function getGameDef(gameId) {
      if (!catalog || !Array.isArray(catalog.games)) return null;
      return catalog.games.find((g) => g.id === gameId) || null;
    }

    function handleStartFailure(def, res) {
      if (res && res.code === 'BANKRUPT') {
        forcedBankruptGameId = def ? def.id : selectedGameId;
        if (typeof onRefreshSummary === 'function') onRefreshSummary();
        rerenderCurrentGameStage();
        return true;
      }
      return false;
    }

    function buildBankruptcyCardHtml(def) {
      const minBet = getGameMinBet(def);
      const meObj = typeof getMe === 'function' ? getMe() : null;
      const daily = meObj?.daily || {};
      const claimedToday = Boolean(daily.claimedToday);
      const nextDailyAt = Number(daily.nextDailyAt || 0);
      const titleTpl = tr('games.bankruptTitle', 'İflas ettin: oynamak için en az {minBet} gerekir.');
      const titleTxt = String(titleTpl).replace(/\{minBet\}/g, formatPi(minBet, lang));
      const dailyLabel = claimedToday && nextDailyAt > Date.now()
        ? `${escapeHtml(tr('games.bankruptDailyNext', 'Sonraki maaş'))}: <strong data-countdown="${nextDailyAt}">${escapeHtml(formatCountdown(nextDailyAt, lang))}</strong>`
        : escapeHtml(tr('games.bankruptDailyBtn', 'Günlük Maaşını Al'));

      return `
        <div class="eco-bankrupt-card" id="ecoBankruptCard" role="region" aria-live="polite" data-min-bet="${minBet}">
          <div class="eco-bankrupt-head">
            <span class="eco-bankrupt-icon" aria-hidden="true">💸</span>
            <div class="eco-bankrupt-copy">
              <strong class="eco-bankrupt-title">${escapeHtml(titleTxt)}</strong>
              <p class="eco-bankrupt-sub">${escapeHtml(tr('games.bankruptSub', 'Bakiyen tekrar yeterli olduğunda masa kendiliğinden açılır.'))}</p>
            </div>
          </div>
          <div class="eco-bankrupt-actions">
            <button type="button" class="btn btn-primary btn-sm" id="ecoBankruptDailyBtn" data-fx="confirm" ${claimedToday || !isBotOnline() ? 'disabled' : ''}>
              🎁 ${dailyLabel}
            </button>
            <button type="button" class="btn btn-secondary btn-sm" id="ecoBankruptHelpBtn" data-fx="confirm" ${!isBotOnline() ? 'disabled' : ''}>
              🛟 ${escapeHtml(tr('games.bankruptHelpBtn', 'Yardım Paketi'))}
            </button>
            <button type="button" class="btn btn-secondary btn-sm" id="ecoBankruptPortfolioBtn" data-fx="off">
              💼 ${escapeHtml(tr('games.bankruptPortfolioBtn', 'Portföyüme Git'))}
            </button>
          </div>
        </div>
      `;
    }

    function wireBankruptcyCard(rootEl = stageBodyEl) {
      if (!rootEl) return;
      const dailyBtn = rootEl.querySelector('#ecoBankruptDailyBtn');
      const helpBtn = rootEl.querySelector('#ecoBankruptHelpBtn');
      const portBtn = rootEl.querySelector('#ecoBankruptPortfolioBtn');

      if (dailyBtn) {
        dailyBtn.addEventListener('click', async () => {
          dailyBtn.disabled = true;
          if (typeof onClaimDaily === 'function') {
            await onClaimDaily();
          } else {
            const r = await apiFetch('/daily', { method: 'POST', body: {} });
            if (r && r.ok) {
              playSound('confirm');
              onToast(`+${formatPi(r.amount || r.totalReward || 0, lang)}`, 'success');
              if (typeof onRefreshSummary === 'function') await onRefreshSummary();
            } else {
              onToast(r?.error || tr('err.COOLDOWN', 'Bugünkü maaşını zaten aldın.'), 'danger');
              dailyBtn.disabled = false;
            }
          }
        });
      }

      if (helpBtn) {
        helpBtn.addEventListener('click', async () => {
          helpBtn.disabled = true;
          if (typeof onClaimHelp === 'function') {
            await onClaimHelp();
          } else {
            const r = await apiFetch('/help', { method: 'POST', body: {} });
            if (r && r.ok) {
              playSound('confirm');
              onToast(`+${formatPi(r.amount || 0, lang)}`, 'success');
              if (typeof onRefreshSummary === 'function') await onRefreshSummary();
            } else {
              onToast(r?.error || tr('err.GENERIC', 'Yardım paketi şu an alınamıyor.'), 'danger');
              helpBtn.disabled = false;
            }
          }
        });
      }

      if (portBtn) {
        portBtn.addEventListener('click', () => {
          if (typeof onGoPortfolio === 'function') onGoPortfolio();
        });
      }
    }

    function buildResultHtml(res, customLead = '') {
      if (!res) return '';
      const net = Number(res.netDelta ?? (Number(res.winAmount || 0) - Number(res.betAmount || 0)));
      const cls = net > 0 ? 'is-up' : net < 0 ? 'is-down' : 'is-flat';
      const arrow = net > 0 ? '▲' : net < 0 ? '▼' : '▸';
      const rid = res.roundId || res.duelId || '';
      return `
        <div class="eco-game-result-banner ${cls}" role="status">
          <div class="eco-game-result-main">
            ${customLead ? `<strong class="eco-result-lead">${escapeHtml(customLead)}</strong>` : `<strong>${arrow} ${escapeHtml(formatPi(net, lang, { signed: true }))}</strong>`}
            ${res.balance !== undefined ? `<span>${escapeHtml(tr('games.newBalanceLabel', 'Yeni Bakiye'))}: <strong>${escapeHtml(formatPi(res.balance, lang))}</strong></span>` : ''}
          </div>
          ${rid ? `<button type="button" class="btn btn-secondary btn-xs eco-proof-open-btn" data-proof-id="${escapeHtml(rid)}" data-fx="off">🔐 ${escapeHtml(tr('games.proofBtn', 'Kanıt'))}</button>` : ''}
        </div>
      `;
    }

    function wireProofButtons(rootEl) {
      if (!rootEl) return;
      rootEl.querySelectorAll('[data-proof-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          onShowProof(btn.getAttribute('data-proof-id'));
        });
      });
    }

    function resolvePayoutCap(gameDef) {
      const raw =
        (gameDef && gameDef.payoutCap !== undefined && gameDef.payoutCap !== null ? gameDef.payoutCap : null) ??
        (catalog && catalog.payoutCap !== undefined && catalog.payoutCap !== null ? catalog.payoutCap : null) ??
        (catalog && catalog.general && catalog.general.payoutCap !== undefined ? catalog.general.payoutCap : null);
      const n = Number(raw);
      return Number.isFinite(n) && n > 0 ? n : null;
    }

    function buildBetControlsHtml(gameDef, defaultBet = 50) {
      const wallet = computeWalletBetCap(getWalletPi());
      const minBet = getGameMinBet(gameDef);
      const clampedDefault = wallet >= minBet ? Math.max(minBet, Math.min(wallet, defaultBet)) : minBet;
      const locked = Boolean(getLockReasonForCard(gameDef));
      const payoutCap = resolvePayoutCap(gameDef);
      const capTpl = tr('games.payoutCapHint', 'Bu turda en fazla {cap} kazanabilirsin.');
      const payoutCapHtml = payoutCap
        ? `<div class="eco-payout-cap-note" id="ecoGamePayoutCapNote">${escapeHtml(String(capTpl).replace(/\{cap\}/g, formatPi(payoutCap, lang)))}</div>`
        : '';

      return `
        <div class="eco-bet-controls">
          <div class="eco-field">
            <div class="eco-bet-label-row">
              <label for="ecoGameBetInput">${escapeHtml(tr('games.betAmountLabel', 'Bahis (Pi_COİN)'))}</label>
              <span class="eco-bet-wallet-pill" data-live-wallet-balance>
                ${escapeHtml(tr('games.yourBalanceShort', 'Bakiyen'))}: <strong>${escapeHtml(formatPi(wallet, lang))}</strong>
              </span>
            </div>
            <input type="number" id="ecoGameBetInput" class="form-control" min="${minBet}" max="${Math.max(minBet, wallet)}" step="1" value="${clampedDefault}" ${locked ? 'disabled' : ''} />
          </div>
          <div class="eco-quick-pcts">
            <button type="button" class="eco-chip-btn" data-bet-pct="25" data-fx="off" ${locked ? 'disabled' : ''}>%25</button>
            <button type="button" class="eco-chip-btn" data-bet-pct="50" data-fx="off" ${locked ? 'disabled' : ''}>%50</button>
            <button type="button" class="eco-chip-btn" data-bet-pct="100" data-fx="off" ${locked ? 'disabled' : ''}>${escapeHtml(tr('games.betMaxBtn', 'Hepsi'))}</button>
          </div>
          <div class="eco-bet-balance-hint" id="ecoBetBalanceHint" role="status" hidden>${escapeHtml(tr('games.balanceCapHint', 'Bakiyen bu kadar'))}</div>
          ${payoutCapHtml}
          <div class="eco-cooldown-note" id="ecoGameCooldownNote" hidden></div>
        </div>
      `;
    }

    function wireBetQuickButtons(gameDef, rootEl = stageBodyEl) {
      upgradeDynamicControls(rootEl);
      const input = rootEl ? rootEl.querySelector('#ecoGameBetInput') : document.getElementById('ecoGameBetInput');
      const hintEl = rootEl ? rootEl.querySelector('#ecoBetBalanceHint') : document.getElementById('ecoBetBalanceHint');
      if (!input) return;
      const minBet = getGameMinBet(gameDef);

      const clampInputToLiveWallet = () => {
        const wallet = computeWalletBetCap(getWalletPi());
        input.max = String(Math.max(minBet, wallet));
        if (input.value === '') {
          if (hintEl) hintEl.hidden = true;
          return;
        }
        const raw = Number(input.value);
        if (Number.isFinite(raw) && raw > wallet && wallet >= minBet) {
          input.value = String(wallet);
          if (hintEl) hintEl.hidden = false;
        } else if (hintEl) {
          hintEl.hidden = true;
        }
      };

      input.addEventListener('input', clampInputToLiveWallet);
      input.addEventListener('change', clampInputToLiveWallet);

      rootEl.querySelectorAll('[data-bet-pct]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const wallet = computeWalletBetCap(getWalletPi());
          const pct = Number(btn.getAttribute('data-bet-pct'));
          const val = computeChipBetValue(wallet, pct, minBet);
          if (val > 0) {
            input.max = String(Math.max(minBet, wallet));
            input.value = String(val);
            if (hintEl) hintEl.hidden = true;
            input.dispatchEvent(new Event('input', { bubbles: true }));
          }
        });
      });
    }

    function rerenderCurrentGameStage() {
      if (!selectedGameId || !stageEl || stageEl.hidden) return;
      const def = getGameDef(selectedGameId);
      if (!def) return;
      openGame(selectedGameId, { skipScroll: true });
    }

    function renderUpdatingGameStage(def) {
      const title = (def && def.name && (lang === 'en' ? def.name.en || def.name.tr : def.name.tr || def.name.en)) || (def && def.id) || '';
      stageBodyEl.innerHTML = `
        <div class="eco-game-updating-stage" role="status">
          <div class="eco-game-updating-icon" aria-hidden="true">${escapeHtml((def && def.emoji) || '✨')}</div>
          <h4>${escapeHtml(tr('games.updatingStageTitle', 'Yeni Oyun — Güncelleniyor'))}</h4>
          <p>${escapeHtml(tr('games.updatingStageDesc', 'Bu oyun sunucu kataloğunda yer alıyor ancak site arayüzü henüz yüklenmedi veya güncelleniyor. Kısa süre içinde buradan oynayabilirsin.'))}</p>
          <span class="eco-game-updating-pill">✨ ${escapeHtml(title)} • ${escapeHtml(tr('games.updatingBadge', 'Yeni • Güncelleniyor'))}</span>
        </div>
      `;
    }

    function openGame(gameId, { skipScroll = false } = {}) {
      cleanupStageHelpers();
      const def = getGameDef(gameId);
      if (!def || !stageEl || !stageBodyEl) return;
      selectedGameId = gameId;
      lastRenderedBankruptState = isGameBankrupt(def);
      renderGamesGrid();

      const model = buildCatalogCardModel(def, {
        lang,
        tr,
      });
      stageEmojiEl.textContent = model.emoji;
      stageTitleEl.textContent = model.title;
      const metaParts = [];
      if (model.rtpLabel) metaParts.push(model.rtpLabel);
      if (model.betRangeText) metaParts.push(`${tr('games.betRangeLabel', 'En az bahis')}: ${model.betRangeText}`);
      stageMetaEl.textContent = metaParts.join(' • ');
      stageEl.hidden = false;

      if (!model.uiAvailable) {
        renderUpdatingGameStage(def);
      } else if (gameId === 'yazitura') {
        renderCoinFlipStage(def);
      } else if (gameId === 'slot') {
        renderSlotStage(def);
      } else if (gameId === 'blackjack') {
        renderBlackjackStage(def);
      } else if (gameId === 'roket') {
        renderRocketStage(def);
      } else if (gameId === 'mayin') {
        renderMinesStage(def);
      } else if (gameId === 'cark') {
        renderWheelStage(def);
      } else if (gameId === 'piyango') {
        renderLotteryStage(def);
      } else if (gameId === 'duello') {
        renderDuelStage(def);
      } else if (gameId === 'kazikazan') {
        renderScratchStage(def);
      } else {
        renderUpdatingGameStage(def);
      }

      if (!skipScroll && typeof stageEl.scrollIntoView === 'function') {
        stageEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }

    // =========================================================================
    // 1) YAZI-TURA — ÇİFT YÜZLÜ 3D PARA (YAZI π / TURA TAÇ) + SON 10 GEÇMİŞ
    // =========================================================================
    function buildCoinResultLead(res) {
      if (!res) return '';
      const face = resolveCoinLandingFace(res);
      const faceWord = face === 'tura' ? tr('games.coinTailsUpper', 'TURA') : tr('games.coinHeadsUpper', 'YAZI');
      const net = Number(res.netDelta ?? Number(res.winAmount || 0) - Number(res.betAmount || 0));
      const won = net > 0 || res.win === true || res.outcome?.won === true;
      if (won) {
        return `${faceWord} ${tr('games.coinLandedWin', 'geldi! Bildin')}: ${formatPi(net, lang, { signed: true })}`;
      }
      return `${faceWord} ${tr('games.coinLandedLose', 'geldi. Bilemedin')}: ${formatPi(net, lang, { signed: true })}`;
    }

    function buildCoinHistoryHtml() {
      if (coinHistory.length === 0) {
        return `<span class="eco-coin-hist-empty">${escapeHtml(tr('games.coinHistoryEmpty', 'Henüz atış yapılmadı'))}</span>`;
      }
      return coinHistory
        .slice(0, 10)
        .map((item) => {
          const isTura = item.face === 'tura';
          const shortLetter = isTura
            ? (lang === 'en' ? 'T' : 'T')
            : (lang === 'en' ? 'H' : 'Y');
          const faceLabel = isTura ? tr('games.coinTails', 'Tura') : tr('games.coinHeads', 'Yazı');
          return `<span class="eco-coin-hist-chip is-${item.face}${item.won ? ' is-win' : ' is-loss'}" title="${escapeHtml(faceLabel)}">${shortLetter}</span>`;
        })
        .join('');
    }

    function renderCoinFlipStage(def) {
      const locked = Boolean(getLockReasonForCard(def));
      const bankrupt = isGameBankrupt(def);
      const last = lastResultByGame.yazitura || null;
      const currentFace = last ? resolveCoinLandingFace(last) : (coinCumAngleDeg % 360 >= 90 && coinCumAngleDeg % 360 < 270 ? 'tura' : 'yazi');
      const faceRestDeg = currentFace === 'tura' ? 180 : 0;
      if (coinCumAngleDeg === 0) coinCumAngleDeg = faceRestDeg;

      stageBodyEl.innerHTML = `
        <div class="eco-game-split">
          <div class="eco-coin-arena">
            <div class="eco-coin-stage-3d" id="ecoCoinStage3d">
              <div class="eco-coin-3d-body" id="ecoCoin3dBody" data-face="${escapeHtml(currentFace)}" style="transform: rotateY(${coinCumAngleDeg}deg);" aria-live="polite">
                <div class="eco-coin-face eco-coin-face--yazi" aria-label="${escapeHtml(tr('games.coinHeads', 'Yazı'))}">
                  ${buildCoinSvgFace('yazi', lang)}
                </div>
                <div class="eco-coin-edge eco-coin-edge--1" aria-hidden="true"></div>
                <div class="eco-coin-edge eco-coin-edge--2" aria-hidden="true"></div>
                <div class="eco-coin-edge eco-coin-edge--3" aria-hidden="true"></div>
                <div class="eco-coin-face eco-coin-face--tura" aria-label="${escapeHtml(tr('games.coinTails', 'Tura'))}">
                  ${buildCoinSvgFace('tura', lang)}
                </div>
              </div>
              <div class="eco-coin-shadow" id="ecoCoinShadow" aria-hidden="true"></div>
            </div>
            <div class="eco-coin-caption" id="ecoCoinCaption">
              ${last ? escapeHtml(buildCoinResultLead(last)) : escapeHtml(tr('games.coinPickHint', 'Yazı veya Tura seçip parayı at'))}
            </div>
            <div class="eco-coin-history-wrap">
              <span class="eco-coin-history-lbl">${escapeHtml(tr('games.coinHistoryLabel', 'Son 10 Atış'))}:</span>
              <div class="eco-coin-history-chips" id="ecoCoinHistoryChips">${buildCoinHistoryHtml()}</div>
            </div>
          </div>

          <div class="eco-game-controls-col">
            ${bankrupt ? buildBankruptcyCardHtml(def) : `
              <div class="eco-choice-row eco-coin-choices" role="radiogroup" aria-label="${escapeHtml(tr('games.coinChoiceAria', 'Para Yüzü Seçimi'))}">
                <button type="button" class="eco-chip-btn eco-coin-choice-btn${coinChoice === 'yazi' ? ' is-active' : ''}" data-coin-choice="yazi" data-fx="confirm" aria-pressed="${coinChoice === 'yazi'}">
                  <span class="eco-coin-choice-badge">π</span> ${escapeHtml(tr('games.coinHeads', 'Yazı'))}
                </button>
                <button type="button" class="eco-chip-btn eco-coin-choice-btn${coinChoice === 'tura' ? ' is-active' : ''}" data-coin-choice="tura" data-fx="confirm" aria-pressed="${coinChoice === 'tura'}">
                  <span class="eco-coin-choice-badge">👑</span> ${escapeHtml(tr('games.coinTails', 'Tura'))}
                </button>
              </div>
              ${buildBetControlsHtml(def)}
              <button type="button" class="btn btn-primary" id="ecoCoinPlayBtn" data-fx="confirm" ${locked ? 'disabled' : ''}>
                🪙 ${escapeHtml(tr('games.coinFlipBtn', 'Parayı At'))} (2x)
              </button>
            `}
            <div id="ecoCoinResult">${buildResultHtml(last, last ? buildCoinResultLead(last) : '')}</div>
          </div>
        </div>
      `;

      if (bankrupt) {
        wireBankruptcyCard(stageBodyEl);
      } else {
        wireBetQuickButtons(def);
      }
      if (window.UiAvatar && typeof window.UiAvatar.bindFallbacks === 'function') {
        window.UiAvatar.bindFallbacks(stageBodyEl);
      }
      wireProofButtons(stageBodyEl);

      stageBodyEl.querySelectorAll('[data-coin-choice]').forEach((b) => {
        b.addEventListener('click', () => {
          coinChoice = b.getAttribute('data-coin-choice') === 'tura' ? 'tura' : 'yazi';
          stageBodyEl.querySelectorAll('[data-coin-choice]').forEach((x) => {
            const active = x === b;
            x.classList.toggle('is-active', active);
            x.setAttribute('aria-pressed', String(active));
          });
        });
      });

      const playBtn = document.getElementById('ecoCoinPlayBtn');
      if (playBtn) {
        playBtn.addEventListener('click', async () => {
          const bet = Number(document.getElementById('ecoGameBetInput')?.value || 0);
          const bodyEl = document.getElementById('ecoCoin3dBody');
          const stage3d = document.getElementById('ecoCoinStage3d');
          const captionEl = document.getElementById('ecoCoinCaption');
          const resultEl = document.getElementById('ecoCoinResult');
          const histEl = document.getElementById('ecoCoinHistoryChips');

          playBtn.disabled = true;
          playSound('coinFlip');
          if (captionEl) captionEl.textContent = tr('games.coinSpinning', 'Para havada...');

          const res = await apiFetch('/games/yazitura/start', {
            method: 'POST',
            body: { bet: String(Math.floor(bet)), options: { choice: coinChoice } },
          });

          if (!res.ok) {
            if (handleStartFailure(def, res)) return;
            playBtn.disabled = Boolean(getLockReasonForCard(def));
            if (captionEl) captionEl.textContent = tr('games.coinPickHint', 'Yazı veya Tura seçip parayı at');
            onToast(res.error || tr('err.GENERIC', 'Oyun başlatılamadı'), 'danger');
            return;
          }

          const landedFace = resolveCoinLandingFace(res);
          const targetMod = landedFace === 'tura' ? 180 : 0;
          const curMod = ((coinCumAngleDeg % 360) + 360) % 360;
          const deltaMod = (targetMod - curMod + 360) % 360;
          const reduced = prefersReducedMotion();
          // Kümülatif en az 4 tam dönüş (1440°) + hedef yüze hizalama; sıfırlanmaz!
          coinCumAngleDeg = coinCumAngleDeg + (reduced ? deltaMod : 1440 + deltaMod);

          if (bodyEl) {
            bodyEl.dataset.face = landedFace;
            if (stage3d && !reduced) {
              stage3d.classList.remove('is-tossing');
              void stage3d.offsetWidth;
              stage3d.classList.add('is-tossing');
            }
            bodyEl.style.transition = reduced ? 'none' : 'transform 1.15s cubic-bezier(0.22, 0.9, 0.28, 1)';
            bodyEl.style.transform = `rotateY(${coinCumAngleDeg}deg)`;
          }

          const settleDelay = reduced ? 40 : 1180;
          setTimeout(() => {
            if (stage3d) stage3d.classList.remove('is-tossing');
            playBtn.disabled = Boolean(getLockReasonForCard(def));
            lastResultByGame.yazitura = res;
            const net = Number(res.netDelta ?? Number(res.winAmount || 0) - Number(res.betAmount || 0));
            const won = net > 0 || res.win === true || res.outcome?.won === true;
            coinHistory = [{ face: landedFace, won }, ...coinHistory].slice(0, 10);

            playSound('coinLand');
            setTimeout(() => playSound(won ? 'win' : 'lose'), 110);

            const lead = buildCoinResultLead(res);
            if (captionEl) captionEl.textContent = lead;
            if (histEl) histEl.innerHTML = buildCoinHistoryHtml();
            if (resultEl) {
              resultEl.innerHTML = buildResultHtml(res, lead);
              wireProofButtons(resultEl);
              if (won) triggerBurst(resultEl, 'confirm');
            }
            onRefreshSummary();
          }, settleDelay);
        });
      }
    }

    // =========================================================================
    // 2) PİYADE SLOT — 3 DİKEY ŞERİT, BULANIKLIK & 1.2s / 1.9s / 2.6s SIRALI DURUŞ
    // =========================================================================
    function renderSlotStage(def) {
      stopSlotTimers();
      const locked = Boolean(getLockReasonForCard(def));
      const bankrupt = isGameBankrupt(def);
      const last = lastResultByGame.slot || null;
      const lastReels =
        last && last.outcome && Array.isArray(last.outcome.reels)
          ? last.outcome.reels.map((r) => (typeof r === 'string' ? r : r.emoji || '🪙'))
          : slotCurrentReels;
      slotCurrentReels = lastReels.slice(0, 3);
      const symbols = Array.isArray(def.symbols) ? def.symbols : [];
      const lastWon = Boolean(last && Number(last.winAmount || 0) > 0);
      const winSymId = last?.outcome?.matchedSymbolId || last?.outcome?.symbolId || null;

      stageBodyEl.innerHTML = `
        <div class="eco-game-split">
          <div class="eco-slot-machine">
            <div class="eco-slot-cabinet${lastWon ? ' is-win' : ''}" id="ecoSlotCabinet">
              <div class="eco-slot-payline" aria-hidden="true"></div>
              <div class="eco-slot-reels" id="ecoSlotReels">
                ${[0, 1, 2]
                  .map(
                    (idx) => `
                      <div class="eco-slot-window${lastWon ? ' is-winning' : ''}" data-slot-window="${idx}">
                        <div class="eco-slot-strip" data-slot-strip="${idx}">
                          <div class="eco-slot-symbol">${escapeHtml(slotCurrentReels[idx] || '🪙')}</div>
                        </div>
                        <div class="eco-slot-streak" aria-hidden="true"></div>
                      </div>
                    `
                  )
                  .join('')}
              </div>
            </div>
            ${bankrupt ? buildBankruptcyCardHtml(def) : `
              ${buildBetControlsHtml(def)}
              <button type="button" class="btn btn-primary" id="ecoSlotSpinBtn" data-fx="confirm" ${locked ? 'disabled' : ''}>
                🎰 ${escapeHtml(tr('games.slotSpinBtn', 'Makaraları Çevir'))}
              </button>
            `}
            <div id="ecoSlotResult">${buildResultHtml(last)}</div>
          </div>

          <div class="eco-slot-paytable">
            <h4>${escapeHtml(tr('games.paytableTitle', 'Ödül Tablosu'))}</h4>
            <div class="eco-paytable-rows" id="ecoSlotPaytableRows">
              ${symbols
                .map(
                  (s) => `
                    <div class="eco-paytable-row${lastWon && (winSymId === s.id || slotCurrentReels.filter((e) => e === s.emoji).length >= 2) ? ' is-winning' : ''}" data-paytable-sym="${escapeHtml(s.id)}" data-paytable-emoji="${escapeHtml(s.emoji)}">
                      <span>${escapeHtml(s.emoji)} ${escapeHtml(lang === 'en' ? s.name?.en || s.id : s.name?.tr || s.id)}</span>
                      <span>3× <strong>${s.tripleMult}x</strong> • 2× ${s.pairMult}x</span>
                    </div>
                  `
                )
                .join('')}
            </div>
          </div>
        </div>
      `;
      if (bankrupt) {
        wireBankruptcyCard(stageBodyEl);
      } else {
        wireBetQuickButtons(def);
      }
      if (window.UiAvatar && typeof window.UiAvatar.bindFallbacks === 'function') {
        window.UiAvatar.bindFallbacks(stageBodyEl);
      }
      wireProofButtons(stageBodyEl);

      const spinBtn = document.getElementById('ecoSlotSpinBtn');
      if (spinBtn) {
        spinBtn.addEventListener('click', async () => {
          stopSlotTimers();
          const bet = Number(document.getElementById('ecoGameBetInput')?.value || 0);
          const cabinetEl = document.getElementById('ecoSlotCabinet');
          const resultEl = document.getElementById('ecoSlotResult');
          const windows = Array.from(stageBodyEl.querySelectorAll('[data-slot-window]'));
          const strips = Array.from(stageBodyEl.querySelectorAll('[data-slot-strip]'));

          spinBtn.disabled = true;
          if (cabinetEl) cabinetEl.classList.remove('is-win');
          windows.forEach((w) => w.classList.remove('is-winning', 'is-settled'));
          stageBodyEl.querySelectorAll('#ecoSlotPaytableRows .eco-paytable-row').forEach((r) => r.classList.remove('is-winning'));
          if (resultEl) resultEl.innerHTML = '';

          const res = await apiFetch('/games/slot/start', {
            method: 'POST',
            body: { bet: String(Math.floor(bet)), options: {} },
          });

          if (!res.ok) {
            if (handleStartFailure(def, res)) return;
            spinBtn.disabled = Boolean(getLockReasonForCard(def));
            onToast(res.error || tr('err.GENERIC', 'Hata'), 'danger');
            return;
          }

          const rawFinal = res.outcome && Array.isArray(res.outcome.reels) ? res.outcome.reels : ['🪙', '🪙', '🪙'];
          const finalEmojis = [0, 1, 2].map((i) => {
            const item = rawFinal[i];
            return typeof item === 'string' ? item : item?.emoji || '🪙';
          });

          slotSpinSeq += 1;
          const reduced = prefersReducedMotion();

          if (reduced) {
            strips.forEach((stripEl, idx) => {
              stripEl.style.transition = 'none';
              stripEl.style.transform = 'translateY(0)';
              stripEl.innerHTML = `<div class="eco-slot-symbol">${escapeHtml(finalEmojis[idx])}</div>`;
              if (windows[idx]) windows[idx].classList.add('is-settled');
            });
            slotCurrentReels = finalEmojis.slice();
            finishSlotSpin(res, finalEmojis, cabinetEl, windows, resultEl, spinBtn, def);
            return;
          }

          // Her makara için 28 sembollük şerit oluştur ve 1.2s / 1.9s / 2.6s'de sırayla durdur
          // (Adil oyun ilkesi: son makarada yapay gerilim / kıl payı yavaşlatma YOK!)
          const tickInt = setInterval(() => playSound('slotTick'), 95);
          slotTimers.push(tickInt);

          [0, 1, 2].forEach((idx) => {
            const stripEl = strips[idx];
            const winEl = windows[idx];
            if (!stripEl || !winEl) return;

            const itemH = Math.max(68, Math.round(winEl.clientHeight || 86));
            const stripItems = buildSlotReelStrip(symbols, finalEmojis[idx], slotCurrentReels[idx], idx, slotSpinSeq, SLOT_STRIP_LENGTH);
            stripEl.style.transition = 'none';
            stripEl.innerHTML = stripItems
              .map((em) => `<div class="eco-slot-symbol" style="height:${itemH}px">${escapeHtml(em)}</div>`)
              .join('');

            const startY = -(stripItems.length - 1) * itemH;
            stripEl.style.transform = `translate3d(0, ${startY}px, 0)`;
            winEl.classList.add('is-spinning', 'is-fast-blur');

            // Reflow tetikle sonra tam hedefe yumuşak sekme (overshoot) ile kaydır
            void stripEl.offsetHeight;
            const stopMs = SLOT_REEL_STOP_MS[idx];
            stripEl.style.transition = `transform ${stopMs}ms cubic-bezier(0.16, 1.04, 0.34, 1)`;
            stripEl.style.transform = 'translate3d(0, 0, 0)';

            // Hız azalınca bulanıklığı temizle
            const blurOffId = setTimeout(() => {
              winEl.classList.remove('is-fast-blur');
            }, Math.round(stopMs * 0.72));
            slotTimers.push(blurOffId);

            // Makara durduğunda ses ve sabitleme
            const stopId = setTimeout(() => {
              winEl.classList.remove('is-spinning', 'is-fast-blur');
              winEl.classList.add('is-settled');
              playSound('slotStop', { reelIndex: idx });
              if (idx === 2) {
                clearInterval(tickInt);
                slotCurrentReels = finalEmojis.slice();
                finishSlotSpin(res, finalEmojis, cabinetEl, windows, resultEl, spinBtn, def);
              }
            }, stopMs + 25);
            slotTimers.push(stopId);
          });
        });
      }
    }

    function finishSlotSpin(res, finalEmojis, cabinetEl, windows, resultEl, spinBtn, def) {
      lastResultByGame.slot = res;
      spinBtn.disabled = Boolean(getLockReasonForCard(def));

      const winAmt = Number(res.winAmount || 0);
      const net = Number(res.netDelta ?? winAmt - Number(res.betAmount || 0));
      const isWin = winAmt > 0 && net >= 0;

      if (isWin) {
        if (cabinetEl) cabinetEl.classList.add('is-win');
        // Eşleşen makaraları ve ödül satırını vurgula
        const counts = Object.create(null);
        finalEmojis.forEach((em) => {
          counts[em] = (counts[em] || 0) + 1;
        });
        const winEmoji = Object.keys(counts).find((k) => counts[k] >= 2) || null;
        windows.forEach((w, i) => {
          if (!winEmoji || finalEmojis[i] === winEmoji) w.classList.add('is-winning');
        });
        if (winEmoji) {
          stageBodyEl.querySelectorAll(`#ecoSlotPaytableRows [data-paytable-emoji="${CSS && CSS.escape ? CSS.escape(winEmoji) : winEmoji}"]`).forEach((row) => {
            row.classList.add('is-winning');
          });
        }
        playSound('slotWin');
      } else {
        playSound('lose');
      }

      if (resultEl) {
        resultEl.innerHTML = buildResultHtml(res);
        wireProofButtons(resultEl);
        if (isWin) triggerBurst(resultEl, 'confirm');
      }
      onRefreshSummary();
    }

    // =========================================================================
    // 3) BLACKJACK (AYNEN KORUNUR)
    // =========================================================================
    function renderBlackjackStage(def) {
      const locked = Boolean(getLockReasonForCard(def));
      const active = (activeSessions || []).find((s) => s.game === 'blackjack' && s.platform === 'site');
      const last = lastResultByGame.blackjack || null;

      if (active) {
        const pCards = (active.playerHand || []).map(renderCardChip).join('');
        const dCards = `${renderCardChip(active.dealerUpCard)}<span class="eco-bj-card is-back">?</span>`;
        stageBodyEl.innerHTML = `
          <div class="eco-bj-table">
            <div class="eco-bj-row">
              <span class="eco-bj-label">${escapeHtml(tr('games.bjDealer', 'Kasa'))}</span>
              <div class="eco-bj-hand">${dCards}</div>
            </div>
            <div class="eco-bj-row">
              <span class="eco-bj-label">${escapeHtml(tr('games.bjPlayer', 'Elin'))} (<strong>${escapeHtml(active.playerTotal)}</strong>${active.playerIsSoft ? ' soft' : ''})</span>
              <div class="eco-bj-hand">${pCards}</div>
            </div>
            <div class="eco-bj-actions">
              <button type="button" class="btn btn-primary btn-sm" data-bj-act="hit" data-fx="confirm">${escapeHtml(tr('games.bjHit', 'Çek (Hit)'))}</button>
              <button type="button" class="btn btn-secondary btn-sm" data-bj-act="stand" data-fx="confirm">${escapeHtml(tr('games.bjStand', 'Dur (Stand)'))}</button>
              ${active.canDouble ? `<button type="button" class="btn btn-secondary btn-sm" data-bj-act="double" data-fx="confirm">${escapeHtml(tr('games.bjDouble', 'İkiye Katla'))}</button>` : ''}
            </div>
          </div>
        `;
        stageBodyEl.querySelectorAll('[data-bj-act]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const act = btn.getAttribute('data-bj-act');
            stageBodyEl.querySelectorAll('[data-bj-act]').forEach((b) => { b.disabled = true; });
            const res = await apiFetch(`/games/sessions/${encodeURIComponent(active.sessionId)}/action`, {
              method: 'POST',
              body: { type: act },
            });
            if (!res.ok) {
              onToast(res.error || tr('err.GENERIC', 'Hata'), 'danger');
              await loadAll();
              renderBlackjackStage(def);
              return;
            }
            if (res.status === 'active' && res.publicState) {
              activeSessions = activeSessions.map((s) => (s.sessionId === active.sessionId ? res.publicState : s));
            } else {
              activeSessions = activeSessions.filter((s) => s.sessionId !== active.sessionId);
              lastResultByGame.blackjack = res;
              playSound(Number(res.netDelta) > 0 ? 'win' : 'lose');
              onRefreshSummary();
            }
            renderBlackjackStage(def);
          });
        });
        return;
      }

      const bankrupt = isGameBankrupt(def);
      const lastDealer = (last?.outcome?.dealerHand || []).map(renderCardChip).join('');
      const lastPlayer = (last?.outcome?.playerHand || []).map(renderCardChip).join('');
      stageBodyEl.innerHTML = `
        <div class="eco-bj-table">
          ${last ? `
            <div class="eco-bj-row"><span class="eco-bj-label">${escapeHtml(tr('games.bjDealer', 'Kasa'))} (${escapeHtml(last.outcome?.dealerTotal ?? '')})</span><div class="eco-bj-hand">${lastDealer}</div></div>
            <div class="eco-bj-row"><span class="eco-bj-label">${escapeHtml(tr('games.bjPlayer', 'Elin'))} (${escapeHtml(last.outcome?.playerTotal ?? '')})</span><div class="eco-bj-hand">${lastPlayer}</div></div>
          ` : `<p class="eco-bj-empty">${escapeHtml(tr('games.bjReadyHint', 'Bahsini seç ve kartları dağıt.'))}</p>`}
        </div>
        ${bankrupt ? buildBankruptcyCardHtml(def) : `
          ${buildBetControlsHtml(def)}
          <button type="button" class="btn btn-primary" id="ecoBjDealBtn" data-fx="confirm" ${locked ? 'disabled' : ''}>
            🃏 ${escapeHtml(tr('games.bjDealBtn', 'Kartları Dağıt'))}
          </button>
        `}
        <div>${buildResultHtml(last)}</div>
      `;
      if (bankrupt) {
        wireBankruptcyCard(stageBodyEl);
      } else {
        wireBetQuickButtons(def);
      }
      if (window.UiAvatar && typeof window.UiAvatar.bindFallbacks === 'function') {
        window.UiAvatar.bindFallbacks(stageBodyEl);
      }
      wireProofButtons(stageBodyEl);

      const dealBtn = document.getElementById('ecoBjDealBtn');
      if (dealBtn) {
        dealBtn.addEventListener('click', async () => {
          const bet = Number(document.getElementById('ecoGameBetInput')?.value || 0);
          dealBtn.disabled = true;
          const res = await apiFetch('/games/blackjack/start', {
            method: 'POST',
            body: { bet: String(Math.floor(bet)), options: {} },
          });
          if (!res.ok) {
            if (handleStartFailure(def, res)) return;
            dealBtn.disabled = Boolean(getLockReasonForCard(def));
            onToast(res.error || tr('err.GENERIC', 'Başlatılamadı'), 'danger');
            return;
          }
          if (res.status === 'active' && res.publicState) {
            activeSessions = [...activeSessions.filter((s) => s.game !== 'blackjack'), res.publicState];
          } else {
            lastResultByGame.blackjack = res;
            playSound(Number(res.netDelta) > 0 ? 'win' : 'lose');
            onRefreshSummary();
          }
          renderBlackjackStage(def);
        });
      }
    }

    // =========================================================================
    // 4) TAÇ ROKETİ — EĞRİ UCUNDA ROKET + PATLAMA + ÇEKİLME (RocketCanvas)
    // =========================================================================
    function renderRocketStage(def) {
      stopRocketLoops();
      if (rocketCanvasCtrl && typeof rocketCanvasCtrl.destroy === 'function') {
        rocketCanvasCtrl.destroy();
        rocketCanvasCtrl = null;
      }

      const locked = Boolean(getLockReasonForCard(def));
      const active = (activeSessions || []).find((s) => s.game === 'roket' && s.platform === 'site');
      const last = lastResultByGame.roket || null;

      stageBodyEl.innerHTML = `
        <div class="eco-rocket-notice">
          ⚠️ ${escapeHtml(tr('games.rocketNoLagComp', 'Gecikme telafisi yoktur: ağ gecikmesi için otomatik çekme hedefi koy.'))}
        </div>
        <div class="eco-rocket-arena" id="ecoRocketArena">
          <canvas id="ecoRocketCanvas" class="eco-rocket-canvas" width="560" height="240" aria-label="${escapeHtml(tr('games.rocketChartAria', 'Taç Roketi çarpan grafiği'))}"></canvas>
          <div class="eco-rocket-hud">
            <div class="eco-rocket-mult-overlay" id="ecoRocketMultDisplay">1.00x</div>
            <div class="eco-rocket-status-badge" id="ecoRocketStatusBadge" hidden></div>
          </div>
        </div>
        <div id="ecoRocketControlsHost"></div>
      `;

      const canvasEl = document.getElementById('ecoRocketCanvas');
      if (canvasEl && window.RocketCanvas && typeof window.RocketCanvas.createRocketCanvas === 'function') {
        rocketCanvasCtrl = window.RocketCanvas.createRocketCanvas(canvasEl);
      }

      function applyMultHud(mult, modeState, statusText) {
        const multEl = document.getElementById('ecoRocketMultDisplay');
        const badgeEl = document.getElementById('ecoRocketStatusBadge');
        if (multEl) {
          multEl.textContent = `${Number(mult || 1).toFixed(2)}x`;
          multEl.classList.remove('is-crashed', 'is-cashed-out', 'is-mid', 'is-high');
          if (modeState === 'crashed') multEl.classList.add('is-crashed');
          else if (modeState === 'cashed_out') multEl.classList.add('is-cashed-out');
          else if (Number(mult) >= 5) multEl.classList.add('is-high');
          else if (Number(mult) >= 2) multEl.classList.add('is-mid');
        }
        if (badgeEl) {
          if (statusText) {
            badgeEl.hidden = false;
            badgeEl.textContent = statusText;
            badgeEl.className = `eco-rocket-status-badge ${modeState === 'crashed' ? 'is-crashed' : 'is-cashed-out'}`;
          } else {
            badgeEl.hidden = true;
            badgeEl.textContent = '';
          }
        }
      }

      function renderRocketControls(activeSess, lastRes) {
        const host = document.getElementById('ecoRocketControlsHost');
        if (!host) return;
        const isLocked = Boolean(getLockReasonForCard(def));

        if (activeSess) {
          host.innerHTML = `
            <div class="eco-rocket-active-controls">
              <button type="button" class="btn btn-primary btn-lg eco-rocket-cashout-btn" id="ecoRocketCashoutBtn" data-fx="confirm">
                🚀 ${escapeHtml(tr('games.rocketCashoutBtn', 'ŞİMDİ ÇEK'))}
              </button>
              ${activeSess.autoCashout ? `<span class="eco-muted-pill">${escapeHtml(tr('games.rocketAutoTarget', 'Oto Çek'))}: <strong>${activeSess.autoCashout}x</strong></span>` : ''}
            </div>
          `;

          const cashBtn = document.getElementById('ecoRocketCashoutBtn');
          if (cashBtn) {
            cashBtn.addEventListener('click', async () => {
              cashBtn.disabled = true;
              stopRocketLoops();
              const res = await apiFetch(`/games/sessions/${encodeURIComponent(activeSess.sessionId)}/action`, {
                method: 'POST',
                body: { type: 'cashout' },
              });
              activeSessions = activeSessions.filter((s) => s.sessionId !== activeSess.sessionId);
              if (res.ok) {
                handleRocketSettled(res);
              } else {
                onToast(res.error || tr('err.GENERIC', 'Hata'), 'danger');
                renderRocketControls(null, lastResultByGame.roket || null);
              }
            });
          }
          return;
        }

        const bankrupt = isGameBankrupt(def);
        if (bankrupt) {
          host.innerHTML = `
            ${buildBankruptcyCardHtml(def)}
            <div id="ecoRocketResult">${buildResultHtml(lastRes)}</div>
          `;
          wireBankruptcyCard(host);
          wireProofButtons(host);
          return;
        }

        host.innerHTML = `
          <div class="eco-two-col-fields">
            ${buildBetControlsHtml(def)}
            <div class="eco-field">
              <label for="ecoRocketAutoInput">${escapeHtml(tr('games.rocketAutoLabel', 'Otomatik Çekme Hedefi (opsiyonel, örn. 2.00x)'))}</label>
              <input type="number" id="ecoRocketAutoInput" class="form-control" min="1.05" max="1000" step="0.05" placeholder="2.00" ${isLocked ? 'disabled' : ''} />
            </div>
          </div>
          <button type="button" class="btn btn-primary" id="ecoRocketLaunchBtn" data-fx="confirm" ${isLocked ? 'disabled' : ''}>
            🚀 ${escapeHtml(tr('games.rocketLaunchBtn', 'Roketi Fırlat'))}
          </button>
          <div id="ecoRocketResult">${buildResultHtml(lastRes)}</div>
        `;
        wireBetQuickButtons(def, host);
        wireProofButtons(host);

        const launchBtn = document.getElementById('ecoRocketLaunchBtn');
        if (launchBtn) {
          launchBtn.addEventListener('click', async () => {
            const bet = Number(document.getElementById('ecoGameBetInput')?.value || 0);
            const autoRaw = document.getElementById('ecoRocketAutoInput')?.value;
            const options = {};
            if (autoRaw !== undefined && String(autoRaw).trim() !== '') {
              options.autoCashout = Number(autoRaw);
            }
            launchBtn.disabled = true;
            const res = await apiFetch('/games/roket/start', {
              method: 'POST',
              body: { bet: String(Math.floor(bet)), options },
            });
            if (!res.ok) {
              if (handleStartFailure(def, res)) return;
              launchBtn.disabled = Boolean(getLockReasonForCard(def));
              onToast(res.error || tr('err.GENERIC', 'Fırlatılamadı'), 'danger');
              return;
            }
            playSound('rocketLaunch');
            if (res.status === 'active' && res.publicState) {
              activeSessions = [...activeSessions.filter((s) => s.game !== 'roket'), res.publicState];
              startRocketFlight(res.publicState);
            } else {
              handleRocketSettled(res);
            }
          });
        }
      }

      function handleRocketSettled(res) {
        stopRocketLoops();
        lastResultByGame.roket = res;

        const winAmt = Number(res.winAmount || 0);
        const crashed = Boolean(res.outcome?.crashed || (winAmt <= 0 && Number(res.netDelta || 0) < 0));
        const finalMult = Number(
          crashed
            ? res.outcome?.crashPoint || res.outcome?.finalMult || 1
            : res.outcome?.cashedOutMult || res.outcome?.multiplier || res.multiplier || 1
        );

        if (crashed) {
          applyMultHud(
            finalMult,
            'crashed',
            `💥 ${tr('games.rocketCrashedWord', 'PATLADI')} ${finalMult.toFixed(2)}x`
          );
          if (rocketCanvasCtrl) rocketCanvasCtrl.triggerCrash(finalMult);
          playSound('rocketCrash');
        } else {
          applyMultHud(
            finalMult,
            'cashed_out',
            `✅ ${tr('games.rocketCashedOutWord', 'ÇEKİLDİ')} +${formatPi(winAmt, lang)}`
          );
          if (rocketCanvasCtrl) rocketCanvasCtrl.triggerCashout(finalMult);
          playSound('rocketCashout');
        }

        renderRocketControls(null, res);
        if (!crashed) {
          const resBox = document.getElementById('ecoRocketResult');
          if (resBox) triggerBurst(resBox, 'confirm');
        }
        onRefreshSummary();
      }

      function startRocketFlight(sess) {
        stopRocketLoops();
        renderRocketControls(sess, null);
        rocketServerOffsetMs = Number(sess.serverNow || Date.now()) - Date.now();
        applyMultHud(sess.currentMultiplier || 1, 'flying', '');

        const tickDraw = () => {
          const estNow = Date.now() + rocketServerOffsetMs;
          const curMult = computeRocketDisplayMultiplier(sess.startedAt, estNow, sess.growthRate, sess.maxMult);
          applyMultHud(curMult, 'flying', '');
          if (rocketCanvasCtrl) rocketCanvasCtrl.renderFlight(curMult);
          rocketRafId = requestAnimationFrame(tickDraw);
        };
        if (typeof requestAnimationFrame === 'function') {
          rocketRafId = requestAnimationFrame(tickDraw);
        }

        // Sunucudan çöküş / oto-çekme doğrulaması (her 1.1 sn)
        rocketPollTimer = setInterval(async () => {
          const pollRes = await apiFetch(`/games/sessions/${encodeURIComponent(sess.sessionId)}/action`, {
            method: 'POST',
            body: { type: 'tick' },
          });
          if (pollRes && pollRes.status && pollRes.status !== 'active') {
            activeSessions = activeSessions.filter((s) => s.sessionId !== sess.sessionId);
            handleRocketSettled(pollRes);
          }
        }, 1100);
      }

      if (active) {
        startRocketFlight(active);
      } else {
        if (last) {
          const wasCrash = Boolean(last.outcome?.crashed || Number(last.winAmount || 0) <= 0);
          const m = Number(last.outcome?.crashPoint || last.outcome?.cashedOutMult || 1.25);
          applyMultHud(
            m,
            wasCrash ? 'crashed' : 'cashed_out',
            wasCrash
              ? `💥 ${tr('games.rocketCrashedWord', 'PATLADI')} ${m.toFixed(2)}x`
              : `✅ ${tr('games.rocketCashedOutWord', 'ÇEKİLDİ')} +${formatPi(last.winAmount || 0, lang)}`
          );
          if (rocketCanvasCtrl) {
            if (wasCrash) rocketCanvasCtrl.triggerCrash(m);
            else rocketCanvasCtrl.triggerCashout(m);
          }
        } else {
          applyMultHud(1, 'idle', '');
          if (rocketCanvasCtrl) rocketCanvasCtrl.renderIdle(1.15);
        }
        renderRocketControls(null, last);
      }
    }

    // =========================================================================
    // 5) MAYIN (4x4 IZGARA — AYNEN KORUNUR)
    // =========================================================================
    function renderMinesStage(def) {
      const locked = Boolean(getLockReasonForCard(def));
      const active = (activeSessions || []).find((s) => s.game === 'mayin' && s.platform === 'site');
      const last = lastResultByGame.mayin || null;

      const revealedSet = new Set(active ? active.revealed || [] : last?.outcome?.revealed || []);
      const minesSet = new Set(!active && last?.outcome?.mines ? last.outcome.mines : []);
      const exploded = !active && last?.outcome?.explodedIndex !== undefined ? Number(last.outcome.explodedIndex) : -1;

      const tilesHtml = Array.from({ length: 16 }, (_, idx) => {
        const isRev = revealedSet.has(idx);
        const isMine = minesSet.has(idx);
        const isBoom = exploded === idx;
        let cls = 'eco-mine-tile';
        let icon = '';
        if (isBoom) {
          cls += ' is-boom';
          icon = '💥';
        } else if (isMine) {
          cls += ' is-mine';
          icon = '💣';
        } else if (isRev) {
          cls += ' is-safe';
          icon = '💎';
        }
        return `<button type="button" class="${cls}" data-mine-idx="${idx}" data-fx="off" ${!active || isRev ? 'disabled' : ''} aria-label="Tile ${idx + 1}">${icon}</button>`;
      }).join('');

      const bankrupt = !active && isGameBankrupt(def);

      stageBodyEl.innerHTML = `
        <div class="eco-game-split">
          <div class="eco-mines-grid-wrap">
            <div class="eco-mines-grid">${tilesHtml}</div>
          </div>
          <div class="eco-game-controls-col">
            ${active ? `
              <div class="eco-mines-ladder">
                <div><span>${escapeHtml(tr('games.minesCurrentMult', 'Mevcut Çarpan'))}</span><strong>${Number(active.currentMultiplier || 1).toFixed(2)}x</strong></div>
                <div><span>${escapeHtml(tr('games.minesNextMult', 'Sonraki Kare'))}</span><strong>${Number(active.nextMultiplier || 1).toFixed(2)}x</strong></div>
                <div><span>${escapeHtml(tr('games.minesPayout', 'Çekilebilir'))}</span><strong>${escapeHtml(formatPi(active.currentPayout || 0, lang))}</strong></div>
              </div>
              <button type="button" class="btn btn-primary" id="ecoMinesCashoutBtn" data-fx="confirm" ${!active.canCashout ? 'disabled' : ''}>
                💎 ${escapeHtml(tr('games.minesCashoutBtn', 'Kazancı Çek'))} (${escapeHtml(formatPi(active.currentPayout || 0, lang))})
              </button>
            ` : bankrupt ? `
              ${buildBankruptcyCardHtml(def)}
              <div>${buildResultHtml(last)}</div>
            ` : `
              <div class="eco-field">
                <label for="ecoMinesCountSelect">${escapeHtml(tr('games.minesCountLabel', 'Mayın Sayısı (2–8)'))}</label>
                <select id="ecoMinesCountSelect" class="form-control" ${locked ? 'disabled' : ''}>
                  ${[2, 3, 4, 5, 6, 7, 8].map((n) => `<option value="${n}" ${n === 3 ? 'selected' : ''}>${n} 💣</option>`).join('')}
                </select>
              </div>
              ${buildBetControlsHtml(def)}
              <button type="button" class="btn btn-primary" id="ecoMinesStartBtn" data-fx="confirm" ${locked ? 'disabled' : ''}>
                💎 ${escapeHtml(tr('games.minesStartBtn', 'Tahtayı Başlat'))}
              </button>
              <div>${buildResultHtml(last)}</div>
            `}
          </div>
        </div>
      `;
      if (bankrupt) {
        wireBankruptcyCard(stageBodyEl);
      } else {
        wireBetQuickButtons(def);
      }
      if (window.UiAvatar && typeof window.UiAvatar.bindFallbacks === 'function') {
        window.UiAvatar.bindFallbacks(stageBodyEl);
      }
      wireProofButtons(stageBodyEl);

      if (active) {
        stageBodyEl.querySelectorAll('[data-mine-idx]').forEach((tile) => {
          tile.addEventListener('click', async () => {
            const index = Number(tile.getAttribute('data-mine-idx'));
            tile.disabled = true;
            const res = await apiFetch(`/games/sessions/${encodeURIComponent(active.sessionId)}/action`, {
              method: 'POST',
              body: { type: 'reveal', index },
            });
            if (!res.ok) {
              onToast(res.error || tr('err.GENERIC', 'Hata'), 'danger');
              return;
            }
            if (res.status === 'active' && res.publicState) {
              activeSessions = activeSessions.map((s) => (s.sessionId === active.sessionId ? res.publicState : s));
              playSound('tap');
            } else {
              activeSessions = activeSessions.filter((s) => s.sessionId !== active.sessionId);
              lastResultByGame.mayin = res;
              playSound(Number(res.netDelta) > 0 ? 'win' : 'lose');
              onRefreshSummary();
            }
            renderMinesStage(def);
          });
        });

        const cashBtn = document.getElementById('ecoMinesCashoutBtn');
        if (cashBtn) {
          cashBtn.addEventListener('click', async () => {
            cashBtn.disabled = true;
            const res = await apiFetch(`/games/sessions/${encodeURIComponent(active.sessionId)}/action`, {
              method: 'POST',
              body: { type: 'cashout' },
            });
            if (res.ok) {
              activeSessions = activeSessions.filter((s) => s.sessionId !== active.sessionId);
              lastResultByGame.mayin = res;
              playSound('win');
              onRefreshSummary();
            } else {
              onToast(res.error || tr('err.GENERIC', 'Hata'), 'danger');
            }
            renderMinesStage(def);
          });
        }
      } else {
        const startBtn = document.getElementById('ecoMinesStartBtn');
        if (startBtn) {
          startBtn.addEventListener('click', async () => {
            const bet = Number(document.getElementById('ecoGameBetInput')?.value || 0);
            const mines = Number(document.getElementById('ecoMinesCountSelect')?.value || 3);
            startBtn.disabled = true;
            const res = await apiFetch('/games/mayin/start', {
              method: 'POST',
              body: { bet: String(Math.floor(bet)), options: { mines } },
            });
            if (!res.ok) {
              if (handleStartFailure(def, res)) return;
              startBtn.disabled = Boolean(getLockReasonForCard(def));
              onToast(res.error || tr('err.GENERIC', 'Başlatılamadı'), 'danger');
              return;
            }
            if (res.status === 'active' && res.publicState) {
              activeSessions = [...activeSessions.filter((s) => s.game !== 'mayin'), res.publicState];
            }
            renderMinesStage(def);
          });
        }
      }
    }

    // =========================================================================
    // 6) TAÇ ÇARKI — 48 DİLİMLİ KALICI TUVAL (KUMÜLATİF AÇI, SIFIR GERİ SARMA!)
    // =========================================================================
    function renderWheelStage(def) {
      if (wheelInstance) {
        wheelSavedAngleDeg = wheelInstance.getCurrentAngleDeg();
        if (typeof wheelInstance.destroy === 'function') wheelInstance.destroy();
        wheelInstance = null;
      }

      const locked = Boolean(getLockReasonForCard(def));
      const bankrupt = isGameBankrupt(def);
      const last = lastResultByGame.cark || null;
      const paidLayout =
        (def.wheel && Array.isArray(def.wheel.layout) && def.wheel.layout) ||
        (Array.isArray(def.layout) && def.layout) ||
        [];
      const freeLayout =
        (def.freeWheel && Array.isArray(def.freeWheel.layout) && def.freeWheel.layout) || [];
      const freeReady = Boolean(def.freeWheelAvailableToday);

      const paidDist =
        window.WheelCanvas && typeof window.WheelCanvas.countLayoutDistribution === 'function'
          ? window.WheelCanvas.countLayoutDistribution(paidLayout, 'paid')
          : {};
      const legendHtml = Object.entries(paidDist)
        .sort((a, b) => Number(a[0]) - Number(b[0]))
        .map(([multStr, count]) => `<span class="eco-wheel-dist-chip"><strong>${escapeHtml(multStr)}x</strong> ×${count}</span>`)
        .join('');

      const buildWheelResultPill = (res) => {
        if (!res) return escapeHtml(tr('games.wheelReadyHint', 'Çarkı çevir — ibrenin durduğu dilim senin!'));
        if (res.game === 'cark_bedava' || res.amount !== undefined) {
          return `🎁 ${escapeHtml(tr('games.freeWheelWinPill', 'Bedava Çark'))}: <strong>+${escapeHtml(formatPi(res.amount || res.payout || 0, lang))}</strong>`;
        }
        const m = Number(res.multiplier ?? res.outcome?.multiplier ?? res.outcome?.mult ?? 0);
        const payout = Number(res.payout ?? res.winAmount ?? 0);
        if (m <= 0) {
          return `⬛ <strong>0x</strong> — ${escapeHtml(tr('games.wheelZeroMsg', 'Bu turda çıkmadı'))}`;
        }
        return `🎡 <strong>${m}x</strong> — +${escapeHtml(formatPi(payout, lang))}`;
      };

      stageBodyEl.innerHTML = `
        <div class="eco-game-split eco-wheel-split">
          <div class="eco-wheel-arena">
            <div class="eco-wheel-mode-bar" id="ecoWheelModeBar">
              <button type="button" class="eco-chip-btn is-active" data-wheel-mode="paid" data-fx="off">
                🎡 ${escapeHtml(tr('games.wheelModePaid', 'Bahisli Çark'))} (${paidLayout.length || 48})
              </button>
              <button type="button" class="eco-chip-btn" data-wheel-mode="free" data-fx="off">
                🎁 ${escapeHtml(tr('games.wheelModeFree', 'Bedava Çark'))} (${freeLayout.length || 48})
              </button>
            </div>

            <div class="eco-wheel-canvas-wrap">
              <canvas
                id="ecoWheelCanvas"
                class="eco-wheel-canvas"
                width="360"
                height="360"
                aria-label="${escapeHtml(tr('games.wheelCanvasAria', '48 dilimli Taç Çarkı'))}"
              ></canvas>
            </div>

            <div class="eco-wheel-last-pill" id="ecoWheelLastPill" role="status">
              ${buildWheelResultPill(last)}
            </div>

            <div class="ui-collapse eco-wheel-dist-collapse" data-ui-collapse data-collapse-key="oyunlar:wheel-dist">
              <button type="button" class="ui-collapse-trigger ui-collapse-trigger--slim" data-fx="off">
                <span class="ui-collapse-left">
                  <span class="ui-collapse-icon" aria-hidden="true">📊</span>
                  <span class="ui-collapse-title">${escapeHtml(tr('games.wheelDistTitle', '48 Dilim Dağılımı'))}</span>
                </span>
                <span class="ui-collapse-right">
                  <span class="ui-collapse-chevron" aria-hidden="true">▾</span>
                </span>
              </button>
              <div class="ui-collapse-body" hidden>
                <div class="eco-wheel-dist-chips">${legendHtml}</div>
              </div>
            </div>
          </div>

          <div class="eco-game-controls-col">
            <div class="eco-free-wheel-box">
              <div>
                <strong>🎁 ${escapeHtml(tr('games.freeWheelTitle', 'Günlük Bedava Çark'))}</strong>
                <small>${escapeHtml(tr('games.freeWheelRange', 'Her gün 1 kez 50 – 500 Pi'))}</small>
              </div>
              <button type="button" class="btn btn-secondary btn-sm" id="ecoFreeWheelBtn" data-fx="confirm" ${!freeReady || !isBotOnline() ? 'disabled' : ''}>
                ${freeReady ? escapeHtml(tr('games.freeWheelBtn', 'Bedava Çevir')) : escapeHtml(tr('games.freeWheelDone', 'Bugün kullanıldı'))}
              </button>
            </div>

            ${bankrupt ? buildBankruptcyCardHtml(def) : `
              ${buildBetControlsHtml(def)}

              <button type="button" class="btn btn-primary" id="ecoWheelSpinBtn" data-fx="confirm" ${locked ? 'disabled' : ''}>
                🎡 ${escapeHtml(tr('games.wheelSpinBtn', 'Bahisli Çarkı Çevir'))}
              </button>
            `}

            <div id="ecoWheelResult">${buildResultHtml(last)}</div>
          </div>
        </div>
      `;
      if (bankrupt) {
        upgradeDynamicControls(stageBodyEl);
        wireBankruptcyCard(stageBodyEl);
      } else {
        wireBetQuickButtons(def);
      }
      wireProofButtons(stageBodyEl);

      const canvasEl = document.getElementById('ecoWheelCanvas');
      if (canvasEl && window.WheelCanvas && typeof window.WheelCanvas.createWheelCanvas === 'function') {
        wheelInstance = window.WheelCanvas.createWheelCanvas(canvasEl, {
          layout: paidLayout,
          mode: 'paid',
          initialAngleDeg: wheelSavedAngleDeg,
          onSliceTick() {
            playSound('wheelTick');
          },
        });
      }

      const modeBtns = Array.from(stageBodyEl.querySelectorAll('[data-wheel-mode]'));
      const freeBtn = document.getElementById('ecoFreeWheelBtn');
      const spinBtn = document.getElementById('ecoWheelSpinBtn');
      const pillEl = document.getElementById('ecoWheelLastPill');
      const resultEl = document.getElementById('ecoWheelResult');

      function setModeUi(nextMode) {
        if (!wheelInstance || wheelInstance.isSpinning()) return;
        const targetLayout = nextMode === 'free' && freeLayout.length ? freeLayout : paidLayout;
        wheelInstance.setModeAndLayout(nextMode, targetLayout);
        modeBtns.forEach((b) => b.classList.toggle('is-active', b.getAttribute('data-wheel-mode') === nextMode));
      }

      modeBtns.forEach((btn) => {
        btn.addEventListener('click', () => setModeUi(btn.getAttribute('data-wheel-mode')));
      });

      function setWheelButtonsBusy(busy) {
        if (spinBtn) spinBtn.disabled = busy || Boolean(getLockReasonForCard(def));
        if (freeBtn) freeBtn.disabled = busy || !def.freeWheelAvailableToday || !isBotOnline();
        modeBtns.forEach((b) => { b.disabled = busy; });
      }

      if (freeBtn) {
        freeBtn.addEventListener('click', async () => {
          if (wheelInstance && wheelInstance.isSpinning()) return;
          setModeUi('free');
          setWheelButtonsBusy(true);
          if (pillEl) pillEl.textContent = tr('games.wheelSpinning', 'Çark dönüyor...');
          if (wheelInstance) wheelInstance.startPreSpin();

          const res = await apiFetch('/wheel/free', { method: 'POST', body: {} });
          if (!res.ok) {
            if (wheelInstance) await wheelInstance.decelerateOnError();
            setWheelButtonsBusy(false);
            if (pillEl) pillEl.innerHTML = buildWheelResultPill(lastResultByGame.cark || null);
            onToast(res.error || tr('err.GENERIC', 'Hata'), 'danger');
            return;
          }

          const targetIdx = Number(res.sliceIndex ?? res.outcome?.sliceIndex ?? 0);
          if (wheelInstance) {
            await wheelInstance.spinToSlice(targetIdx, { durationMs: 4500 });
            wheelSavedAngleDeg = wheelInstance.getCurrentAngleDeg();
          }

          const wrapped = { ...res, netDelta: res.amount, betAmount: '0', winAmount: res.amount };
          lastResultByGame.cark = wrapped;
          def.freeWheelAvailableToday = false;
          if (freeBtn) freeBtn.textContent = tr('games.freeWheelDone', 'Bugün kullanıldı');
          setWheelButtonsBusy(false);

          if (pillEl) pillEl.innerHTML = buildWheelResultPill(wrapped);
          if (resultEl) {
            resultEl.innerHTML = buildResultHtml(wrapped);
            wireProofButtons(resultEl);
            triggerBurst(resultEl, 'confirm');
          }
          playSound('wheelWin');
          onToast(`🎁 +${formatPi(res.amount, lang)}`, 'success');
          onRefreshSummary();
        });
      }

      if (spinBtn) {
        spinBtn.addEventListener('click', async () => {
          if (wheelInstance && wheelInstance.isSpinning()) return;
          const bet = Number(document.getElementById('ecoGameBetInput')?.value || 0);
          setModeUi('paid');
          setWheelButtonsBusy(true);
          if (pillEl) pillEl.textContent = tr('games.wheelSpinning', 'Çark dönüyor...');
          if (wheelInstance) wheelInstance.startPreSpin();

          const res = await apiFetch('/games/cark/start', {
            method: 'POST',
            body: { bet: String(Math.floor(bet)), options: {} },
          });

          if (!res.ok) {
            if (wheelInstance) await wheelInstance.decelerateOnError();
            if (handleStartFailure(def, res)) return;
            setWheelButtonsBusy(false);
            if (pillEl) pillEl.innerHTML = buildWheelResultPill(lastResultByGame.cark || null);
            onToast(res.error || tr('err.GENERIC', 'Hata'), 'danger');
            return;
          }

          const targetIdx = Number(res.sliceIndex ?? res.outcome?.sliceIndex ?? 0);
          if (wheelInstance) {
            await wheelInstance.spinToSlice(targetIdx, { durationMs: 4500 });
            wheelSavedAngleDeg = wheelInstance.getCurrentAngleDeg();
          }

          lastResultByGame.cark = res;
          setWheelButtonsBusy(false);

          const isWin = Number(res.netDelta || 0) > 0;
          if (pillEl) pillEl.innerHTML = buildWheelResultPill(res);
          if (resultEl) {
            resultEl.innerHTML = buildResultHtml(res);
            wireProofButtons(resultEl);
            if (isWin) triggerBurst(resultEl, 'confirm');
          }
          playSound(isWin ? 'wheelWin' : 'wheelLose');
          onRefreshSummary();
        });
      }
    }

    // =========================================================================
    // 7) HAFTALIK PİYANGO — 3 ADIM ŞERİT, ONAY KARTI, BİLETLERİM & GEÇMİŞİM
    // =========================================================================
    function renderLotteryStage(def) {
      const st = lotteryState || {};
      const meLot = lotteryMeState || {};
      const locked = !isBotOnline();
      const ticketPrice = Number(st.ticketPrice || def.ticketPrice || 100);
      const minForDraw = Number(st.minTicketsForDraw || def.minTicketsForDraw || 3);
      const totalTickets = Number(st.totalTickets || 0);
      const participants = Number(st.participants || 0);
      const userTickets = Number(st.userTickets || 0);
      const maxPerWeek = Number(st.maxTicketsPerUserWeek || def.maxTicketsPerUserWeek || 20);
      const remainingQuota = Math.max(0, Number(st.remainingUserQuota ?? maxPerWeek - userTickets));
      const chancePct = Number(st.userChancePct || 0);
      const myTickets = Array.isArray(st.myTickets) && st.myTickets.length
        ? st.myTickets
        : Array.isArray(meLot.weekTickets)
          ? meLot.weekTickets
          : [];
      const pastDraws = Array.isArray(meLot.pastDraws) ? meLot.pastDraws : [];
      const winners = Array.isArray(st.lastWinners) ? st.lastWinners : [];

      // Dairesel SVG geri sayım halkası (r=44, çevre ≈ 276.46)
      const ringCircumference = 276.46;
      const ringProgress = computeLotteryRingProgress(st.nextDrawAt, Date.now());
      const ringDashOffset = (ringCircumference * (1 - ringProgress)).toFixed(2);

      const singleParticipantNote =
        participants === 1 && userTickets > 0
          ? `<div class="eco-lottery-info-pill is-solo">ℹ️ ${escapeHtml(tr('games.lotterySoloParticipantNote', 'Şu an tek katılımcı sensin — bu yüzden şansın %100 görünüyor. Yeni üyeler bilet aldıkça oran paylaşılır.'))}</div>`
          : '';

      const minTicketsNote =
        totalTickets < minForDraw
          ? `<div class="eco-lottery-info-pill is-rollover">⏳ ${escapeHtml(tr('games.lotteryMinNeededNote', `Çekilişin yapılabilmesi için en az ${minForDraw} bilet satılmalı (${minForDraw - totalTickets} bilet kaldı); dolmazsa havuz haftaya devreder.`))}</div>`
          : `<div class="eco-lottery-info-pill is-ready">✅ ${escapeHtml(tr('games.lotteryRolloverRuleShort', `En az ${minForDraw} bilet eşiği geçildi! Çekiliş Pazar 21:00'de otomatik yapılır.`))}</div>`;

      const successCardHtml = lastLotteryPurchase
        ? `
          <div class="eco-lottery-success-card" id="ecoLotterySuccessCard" role="status">
            <div class="eco-lottery-check-wrap" aria-hidden="true">
              <svg viewBox="0 0 36 36" class="eco-lottery-check-svg">
                <circle cx="18" cy="18" r="16" class="eco-lottery-check-ring" />
                <path d="M10.5 18.5 L15.5 23.5 L25.5 13" class="eco-lottery-check-tick" />
              </svg>
            </div>
            <div class="eco-lottery-success-body">
              <strong>${escapeHtml(tr('games.lotterySuccessTitle', 'Biletin alındı!'))}</strong>
              <div class="eco-lottery-ticket-nos">
                <span>${escapeHtml(tr('games.lotteryTicketNoLabel', 'Bilet no'))}:</span>
                ${(lastLotteryPurchase.tickets || []).map((tk) => `<code class="eco-ticket-chip">${escapeHtml(formatTicketNo(tk))}</code>`).join('')}
              </div>
              <p>
                ${escapeHtml(tr('games.lotterySuccessNextDraw', 'Çekiliş: Pazar 21:00'))}
                (<strong data-countdown="${lastLotteryPurchase.drawAt || st.nextDrawAt || 0}">${escapeHtml(formatCountdown(lastLotteryPurchase.drawAt || st.nextDrawAt, lang))}</strong>).
                ${escapeHtml(tr('games.lotterySuccessAutoDesc', 'Sonuç burada, bildirimlerde ve Discord komut kanalında duyurulur. Kazanırsan ödül otomatik cüzdanına yatar.'))}
              </p>
            </div>
          </div>
        `
        : '';

      const pastDrawsHtml =
        pastDraws.length === 0
          ? `<p class="eco-muted-label">${escapeHtml(tr('games.lotteryNoPastDraws', 'Henüz katıldığın tamamlanmış bir çekiliş yok.'))}</p>`
          : pastDraws
              .map((d) => {
                const isWin = d.result === 'won' || Number(d.prize || 0) > 0;
                const isRoll = d.result === 'rollover';
                const statusBadge = isWin
                  ? `<span class="eco-lot-badge is-win">🏆 ${d.place ? `${d.place}. ` : ''}+${escapeHtml(formatPi(d.prize, lang))}</span>`
                  : isRoll
                    ? `<span class="eco-lot-badge is-roll">↩️ ${escapeHtml(tr('games.lotteryRolledOver', 'Havuz Devretti'))}</span>`
                    : `<span class="eco-lot-badge is-miss">${escapeHtml(tr('games.lotteryNotWon', 'İsabet Etmedi'))}</span>`;
                const nos = Array.isArray(d.myTicketNos)
                  ? d.myTicketNos.map((n) => `<code class="eco-ticket-chip eco-ticket-chip--sm">${escapeHtml(formatTicketNo(n))}</code>`).join('')
                  : '';
                return `
                  <div class="eco-lottery-past-row">
                    <div>
                      <strong>${escapeHtml(d.weekId || d.drawId || '—')}</strong>
                      <div class="eco-lottery-past-nos">${nos}</div>
                    </div>
                    ${statusBadge}
                  </div>
                `;
              })
              .join('');

      stageBodyEl.innerHTML = `
        <div class="eco-lottery-panel">
          <!-- 3 Adımlı "Nasıl Çalışır?" Şeridi -->
          <div class="eco-lottery-steps" aria-label="${escapeHtml(tr('games.lotteryStepsAria', 'Haftalık Piyango Nasıl Çalışır'))}">
            <div class="eco-lottery-step">
              <span class="eco-lottery-step-num">1</span>
              <div>
                <strong>${escapeHtml(tr('games.lotteryStep1Title', 'Bilet al'))}</strong>
                <small>${escapeHtml(tr('games.lotteryStep1Desc', `Her bilet ${formatPi(ticketPrice, lang)}`))} </small>
              </div>
            </div>
            <div class="eco-lottery-step">
              <span class="eco-lottery-step-num">2</span>
              <div>
                <strong>${escapeHtml(tr('games.lotteryStep2Title', 'Pazar 21:00 çekiliş'))}</strong>
                <small>${escapeHtml(tr('games.lotteryStep2Desc', 'Otomatik & kanıtlanabilir adil'))}</small>
              </div>
            </div>
            <div class="eco-lottery-step">
              <span class="eco-lottery-step-num">3</span>
              <div>
                <strong>${escapeHtml(tr('games.lotteryStep3Title', 'Otomatik ödeme'))}</strong>
                <small>${escapeHtml(tr('games.lotteryStep3Desc', 'Kazanırsan ödül OTOMATİK cüzdanına yatar, bir şey yapman gerekmez'))}</small>
              </div>
            </div>
          </div>

          ${successCardHtml}

          <!-- Canlı Havuz + Dairesel Geri Sayım Halkası -->
          <div class="eco-lottery-hero eco-lottery-hero--rich">
            <div class="eco-lottery-pool-col">
              <span class="eco-muted-label">${escapeHtml(tr('games.lotteryPoolLabel', 'Canlı Ödül Havuzu'))}</span>
              <div class="eco-lottery-pool-num" id="ecoLotteryPoolNum">${escapeHtml(formatPi(st.totalPool || 0, lang))}</div>
              <div class="eco-lottery-live-counts">
                <span>👥 ${escapeHtml(tr('games.lotteryParticipantsLabel', 'Katılımcı'))}: <strong id="ecoLotteryParticipants">${participants}</strong></span>
                <span>🎟️ ${escapeHtml(tr('games.lotteryTotalTicketsLabel', 'Toplam Bilet'))}: <strong id="ecoLotteryTotalTickets">${totalTickets}</strong></span>
                <span>🎯 ${escapeHtml(tr('games.lotteryChance', 'Şansın'))}: <strong>%${chancePct.toFixed(1)}</strong></span>
              </div>
              <div class="eco-lottery-prizes">
                <span>🥇 1. (%60): <strong>${escapeHtml(formatPi(st.prizesPreview?.first || 0, lang))}</strong></span>
                <span>🥈 2. (%20): <strong>${escapeHtml(formatPi(st.prizesPreview?.second || 0, lang))}</strong></span>
                <span>🥉 3. (%5): <strong>${escapeHtml(formatPi(st.prizesPreview?.third || 0, lang))}</strong></span>
              </div>
            </div>

            <div class="eco-lottery-ring-wrap" aria-label="${escapeHtml(tr('games.lotteryCountdownAria', 'Çekilişe kalan süre'))}">
              <svg viewBox="0 0 100 100" class="eco-lottery-ring-svg">
                <circle cx="50" cy="50" r="44" class="eco-lottery-ring-track" />
                <circle
                  cx="50"
                  cy="50"
                  r="44"
                  class="eco-lottery-ring-fill"
                  stroke-dasharray="${ringCircumference}"
                  stroke-dashoffset="${ringDashOffset}"
                />
              </svg>
              <div class="eco-lottery-ring-center">
                <small>${escapeHtml(tr('games.lotteryNextDraw', 'Çekiliş'))}</small>
                <strong data-countdown="${st.nextDrawAt || 0}">${escapeHtml(formatCountdown(st.nextDrawAt, lang))}</strong>
                <span>Pazar 21:00</span>
              </div>
            </div>
          </div>

          ${minTicketsNote}
          ${singleParticipantNote}

          <!-- Bilet Satın Alma Satırı (İflas durumunda İflas Kartı görünür) -->
          ${isGameBankrupt(def) ? buildBankruptcyCardHtml(def) : `
          <div class="eco-lottery-buy-row">
            <div class="eco-lottery-my-stats">
              <span>${escapeHtml(tr('games.lotteryMyTickets', 'Bu Haftaki Biletlerim'))}: <strong>${userTickets} / ${maxPerWeek}</strong></span>
              <span class="eco-muted-label">${escapeHtml(tr('games.lotteryRolloverNote', `En az ${minForDraw} bilet satılmazsa çekiliş yapılmaz, havuz devreder.`))}</span>
            </div>
            <div class="eco-inline-input-row">
              <input
                type="number"
                id="ecoLotteryCountInput"
                class="form-control"
                min="1"
                max="${Math.max(1, remainingQuota)}"
                value="1"
                ${locked || remainingQuota <= 0 ? 'disabled' : ''}
              />
              <button
                type="button"
                class="btn btn-primary btn-sm"
                id="ecoLotteryBuyBtn"
                data-fx="confirm"
                ${locked || remainingQuota <= 0 ? 'disabled' : ''}
              >
                🎟️ ${escapeHtml(tr('games.lotteryBuyBtn', 'Bilet Al'))} (<span id="ecoLotteryCostLabel">${escapeHtml(formatPi(ticketPrice, lang))}</span>)
              </button>
            </div>
          </div>
          `}

          <!-- Bu Haftaki Biletlerim Listesi -->
          <div class="eco-lottery-my-tickets-box">
            <h4>🎟️ ${escapeHtml(tr('games.lotteryMyTicketListTitle', 'Biletlerim (Bu Hafta)'))} <small>(${myTickets.length})</small></h4>
            ${myTickets.length === 0
              ? `<p class="eco-muted-label">${escapeHtml(tr('games.lotteryNoMyTickets', 'Bu hafta henüz bilet almadın.'))}</p>`
              : `<div class="eco-lottery-ticket-grid">${myTickets.map((tk) => `<code class="eco-ticket-chip">${escapeHtml(formatTicketNo(tk))}</code>`).join('')}</div>`}
          </div>

          <!-- Geçmiş Çekilişlerim (ui-collapse) -->
          <div class="ui-collapse glass-card eco-lottery-past-collapse" data-ui-collapse data-collapse-key="oyunlar:lottery-past">
            <button type="button" class="ui-collapse-trigger" data-fx="off">
              <span class="ui-collapse-left">
                <span class="ui-collapse-icon" aria-hidden="true">📜</span>
                <span class="ui-collapse-title">${escapeHtml(tr('games.lotteryPastTitle', 'Geçmiş Çekilişlerim'))}</span>
              </span>
              <span class="ui-collapse-right">
                <span class="ui-collapse-badge">${pastDraws.length}</span>
                <span class="ui-collapse-chevron" aria-hidden="true">▾</span>
              </span>
            </button>
            <div class="ui-collapse-body" hidden>
              <div class="eco-lottery-past-list">${pastDrawsHtml}</div>
            </div>
          </div>

          <!-- Son Kazananlar -->
          ${winners.length > 0 ? `
            <div class="eco-lottery-winners">
              <h4>🏆 ${escapeHtml(tr('games.lotteryLastWinners', 'Son Kazananlar'))}</h4>
              ${winners.map((w) => `<div class="eco-winner-row"><span>${escapeHtml(w.weekKey || w.drawId || '')}</span><strong>${escapeHtml(formatPi(w.totalPool || 0, lang))}</strong></div>`).join('')}
            </div>
          ` : ''}
        </div>
      `;
      upgradeDynamicControls();
      wireBankruptcyCard(stageBodyEl);

      const countInput = document.getElementById('ecoLotteryCountInput');
      const costLabel = document.getElementById('ecoLotteryCostLabel');
      if (countInput && costLabel) {
        const updateCost = () => {
          const n = Math.max(1, Math.min(20, Math.floor(Number(countInput.value) || 1)));
          costLabel.textContent = formatPi(n * ticketPrice, lang);
        };
        countInput.addEventListener('input', updateCost);
        countInput.addEventListener('change', updateCost);
      }

      const buyBtn = document.getElementById('ecoLotteryBuyBtn');
      if (buyBtn) {
        buyBtn.addEventListener('click', async () => {
          const count = Math.max(1, Math.min(20, Math.floor(Number(countInput?.value || 1))));
          buyBtn.disabled = true;
          const res = await apiFetch('/lottery/tickets', { method: 'POST', body: { count } });
          if (res.ok) {
            playSound('lotteryBuy');
            lastLotteryPurchase = {
              tickets: Array.isArray(res.tickets) ? res.tickets : [],
              totalMine: res.totalMine,
              drawAt: res.drawAt || st.nextDrawAt,
              poolNow: res.poolNow,
            };
            onToast(tr('games.lotteryBoughtToast', 'Piyango biletin alındı!'), 'success');
            await loadLottery();
            renderLotteryStage(def);
            const card = document.getElementById('ecoLotterySuccessCard');
            if (card) triggerBurst(card, 'confirm');
            onRefreshSummary();
          } else {
            if (handleStartFailure(def, res)) return;
            buyBtn.disabled = false;
            onToast(res.error || tr('err.GENERIC', 'Bilet alınamadı'), 'danger');
          }
        });
      }
    }

    // =========================================================================
    // 8) DÜELLO (ORTAK KİŞİ SEÇİCİ İLE — AYNEN KORUNUR)
    // =========================================================================
    function renderDuelStage(def) {
      cleanupStageHelpers();
      const locked = Boolean(getLockReasonForCard(def));
      const bankrupt = isGameBankrupt(def);
      const selfAcct = config.acct;
      const pending = (duelsList || []).filter((d) => d.status === 'pending');

      stageBodyEl.innerHTML = `
        <div class="eco-game-split">
          <div class="eco-duel-create">
            <h4>⚔️ ${escapeHtml(tr('games.duelNewTitle', 'Düello Teklif Et'))}</h4>
            ${bankrupt ? buildBankruptcyCardHtml(def) : `
              <div class="eco-field">
                <label>${escapeHtml(tr('games.duelOpponentLabel', 'Rakip Üye Seç'))}</label>
                <div id="ecoDuelPeoplePickerHost"></div>
                <input type="hidden" id="ecoDuelToAcct" value="" />
              </div>
              ${buildBetControlsHtml(def, 100)}
              <button type="button" class="btn btn-primary" id="ecoDuelSendBtn" data-fx="confirm" ${locked ? 'disabled' : ''}>
                ⚔️ ${escapeHtml(tr('games.duelSendBtn', 'Düello Gönder'))}
              </button>
            `}
          </div>
          <div class="eco-duel-offers">
            <h4>📨 ${escapeHtml(tr('games.duelPendingTitle', 'Bekleyen Teklifler'))}</h4>
            ${pending.length === 0 ? `<p class="eco-muted-label">${escapeHtml(tr('games.duelNoPending', 'Aktif düello teklifi yok.'))}</p>` : pending.map((d) => {
              const isIncoming = d.opponentAcct === selfAcct;
              const otherLabel = isIncoming
                ? (d.challengerName || d.challengerDisplayName || d.challengerAcct)
                : (d.opponentName || d.opponentDisplayName || d.opponentAcct);
              const otherAvatar = isIncoming ? (d.challengerAvatarUrl || null) : (d.opponentAvatarUrl || null);
              const avatarHtml =
                window.UiAvatar && typeof window.UiAvatar.renderHtml === 'function'
                  ? window.UiAvatar.renderHtml({ src: otherAvatar, name: otherLabel, size: 'sm', ring: isIncoming, decorative: true })
                  : '';
              return `
                <div class="eco-duel-offer-row">
                  <div class="eco-duel-offer-who">
                    ${avatarHtml}
                    <div class="eco-duel-offer-meta">
                      <strong>${isIncoming ? escapeHtml(tr('games.duelIncoming', 'Gelen')) : escapeHtml(tr('games.duelOutgoing', 'Giden'))} • ${escapeHtml(formatPi(d.betAmount, lang))}</strong>
                      <small>${escapeHtml(otherLabel)}</small>
                    </div>
                  </div>
                  <div class="eco-duel-offer-btns">
                    ${isIncoming ? `
                      <button type="button" class="btn btn-primary btn-xs" data-duel-id="${escapeHtml(d.duelId)}" data-duel-act="accept" data-fx="confirm">${escapeHtml(tr('games.duelAccept', 'Kabul Et'))}</button>
                      <button type="button" class="btn btn-secondary btn-xs" data-duel-id="${escapeHtml(d.duelId)}" data-duel-act="decline" data-fx="off">${escapeHtml(tr('games.duelDecline', 'Reddet'))}</button>
                    ` : `
                      <button type="button" class="btn btn-secondary btn-xs" data-duel-id="${escapeHtml(d.duelId)}" data-duel-act="cancel" data-fx="off">${escapeHtml(tr('games.duelCancel', 'İptal'))}</button>
                    `}
                  </div>
                </div>
              `;
            }).join('')}
            <div id="ecoDuelLastResult">${buildResultHtml(lastResultByGame.duello)}</div>
          </div>
        </div>
      `;
      if (bankrupt) {
        wireBankruptcyCard(stageBodyEl);
      } else {
        wireBetQuickButtons(def);
      }
      if (window.UiAvatar && typeof window.UiAvatar.bindFallbacks === 'function') {
        window.UiAvatar.bindFallbacks(stageBodyEl);
      }
      wireProofButtons(stageBodyEl);

      const pickerHost = document.getElementById('ecoDuelPeoplePickerHost');
      const hiddenTo = document.getElementById('ecoDuelToAcct');
      let selectedPerson = null;

      if (pickerHost && window.UiPeoplePicker && typeof window.UiPeoplePicker.createPeoplePicker === 'function') {
        duelPickerInstance = window.UiPeoplePicker.createPeoplePicker({
          container: pickerHost,
          selfAcct: config.acct || '',
          lang,
          placeholder: tr('wallet.recipientPlaceholder', 'Üye adı ara...'),
          apiFetch,
          onSelect(person) {
            selectedPerson = person || null;
            if (hiddenTo) hiddenTo.value = person ? person.acct : '';
          },
        });
        if (locked) {
          const inp = pickerHost.querySelector('input');
          if (inp) inp.disabled = true;
        }
      }

      const sendBtn = document.getElementById('ecoDuelSendBtn');
      if (sendBtn) {
        sendBtn.addEventListener('click', async () => {
          const to = hiddenTo?.value || '';
          const bet = Number(document.getElementById('ecoGameBetInput')?.value || 0);
          if (!to) {
            onToast(tr('games.duelPickOpponentErr', 'Lütfen listeden bir rakip seç.'), 'danger');
            return;
          }
          sendBtn.disabled = true;
          const res = await apiFetch('/duels', { method: 'POST', body: { to, bet: String(Math.floor(bet)) } });
          if (res.ok) {
            if (selectedPerson && window.UiPeoplePicker && typeof window.UiPeoplePicker.saveRecentPerson === 'function') {
              window.UiPeoplePicker.saveRecentPerson(config.acct || '', selectedPerson);
            }
            onToast(tr('games.duelSentToast', 'Düello teklifi gönderildi!'), 'success');
            await loadDuels();
            renderDuelStage(def);
            onRefreshSummary();
          } else {
            if (handleStartFailure(def, res)) return;
            sendBtn.disabled = false;
            onToast(res.error || tr('err.GENERIC', 'Gönderilemedi'), 'danger');
          }
        });
      }

      stageBodyEl.querySelectorAll('[data-duel-act]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = btn.getAttribute('data-duel-id');
          const act = btn.getAttribute('data-duel-act');
          btn.disabled = true;
          const res = await apiFetch(`/duels/${encodeURIComponent(id)}/${act}`, { method: 'POST', body: {} });
          if (res.ok) {
            if (act === 'accept') {
              const won = res.winnerAcct === selfAcct;
              lastResultByGame.duello = {
                ...res,
                roundId: res.duelId,
                netDelta: won ? Number(res.payoutAmount || 0) - Number(res.betAmount || 0) : -Number(res.betAmount || 0),
              };
              playSound(won ? 'win' : 'lose');
            }
            await loadDuels();
            renderDuelStage(def);
            onRefreshSummary();
          } else {
            onToast(res.error || tr('err.GENERIC', 'İşlem başarısız'), 'danger');
            btn.disabled = false;
          }
        });
      });
    }

    // =========================================================================
    // 9) PİYADE KAZI KAZAN — ÖZEL SCRATCH-TICKET BİLEŞENİ
    // =========================================================================
    function renderScratchStage(def) {
      cleanupStageHelpers();
      const locked = Boolean(getLockReasonForCard(def));
      const active = (activeSessions || []).find((s) => s.game === 'kazikazan' && s.platform === 'site') || null;
      const last = !active ? lastResultByGame.kazikazan || null : null;
      const isResumed = Boolean(active && initialLoadedSessionIds.has(active.sessionId));

      if (!window.ScratchTicket || typeof window.ScratchTicket.createScratchTicketController !== 'function') {
        renderUpdatingGameStage(def);
        return;
      }

      if (!active && isGameBankrupt(def)) {
        stageBodyEl.innerHTML = `
          ${buildBankruptcyCardHtml(def)}
          <div>${buildResultHtml(last)}</div>
        `;
        wireBankruptcyCard(stageBodyEl);
        wireProofButtons(stageBodyEl);
        return;
      }

      scratchTicketCtrl = window.ScratchTicket.createScratchTicketController({
        hostEl: stageBodyEl,
        gameDef: def,
        layout: config.scratchTicketLayout || null,
        lang,
        tr,
        locked,
        initialPrice: selectedScratchPrice,
        activeSession: active,
        lastResult: last,
        isResumedSession: isResumed,
        playSound,
        onSelectPrice(p) {
          selectedScratchPrice = p;
        },
        async onBuyTicket(price) {
          const res = await apiFetch('/games/kazikazan/start', {
            method: 'POST',
            body: { bet: String(price), options: { price } },
          });
          if (!res.ok) {
            if (handleStartFailure(def, res)) return res;
            onToast(res.error || tr('err.GENERIC', 'Bilet alınamadı'), 'danger');
            return res;
          }
          if (res.status === 'active' && res.publicState) {
            activeSessions = [...activeSessions.filter((s) => s.game !== 'kazikazan'), res.publicState];
            lastResultByGame.kazikazan = null;
          } else {
            lastResultByGame.kazikazan = res;
          }
          onRefreshSummary();
          return res;
        },
        async onRevealCell(sessionId, cell) {
          const res = await apiFetch(`/games/sessions/${encodeURIComponent(sessionId)}/action`, {
            method: 'POST',
            body: { type: 'reveal', cell },
          });
          if (!res.ok) {
            if (res.code !== 'TILE_ALREADY_REVEALED') {
              onToast(res.error || tr('err.GENERIC', 'Hücre açılamadı'), 'danger');
            }
            return res;
          }
          if (res.status === 'active' && res.publicState) {
            activeSessions = activeSessions.map((s) => (s.sessionId === sessionId ? res.publicState : s));
          } else {
            activeSessions = activeSessions.filter((s) => s.sessionId !== sessionId);
            initialLoadedSessionIds.delete(sessionId);
            lastResultByGame.kazikazan = res;
            onRefreshSummary();
          }
          return res;
        },
        onShowProof,
      });
    }

    // İsteğe Bağlı Kişisel Günlük Limit (Kaydet / Kaldır — Gecikmesiz!)
    if (saveSelfLimitBtn) {
      saveSelfLimitBtn.addEventListener('click', async () => {
        const val = Math.floor(Number(selfLimitInputEl?.value || 0));
        if (!Number.isFinite(val) || val < 100) {
          onToast(tr('games.selfLimitInvalidErr', 'Lütfen geçerli bir limit tutarı gir (en az 100 Pi).'), 'danger');
          return;
        }
        saveSelfLimitBtn.disabled = true;
        const r = await apiFetch('/settings', { method: 'POST', body: { limit: String(val) } });
        saveSelfLimitBtn.disabled = false;
        if (r && r.ok) {
          playSound('confirm');
          onToast(tr('games.selfLimitSavedToast', 'Kişisel günlük limitin kaydedildi.'), 'success');
          if (typeof onRefreshSummary === 'function') await onRefreshSummary();
          await loadAll();
        } else {
          onToast(r?.error || tr('err.GENERIC', 'Limit kaydedilemedi.'), 'danger');
        }
      });
    }

    if (removeSelfLimitBtn) {
      removeSelfLimitBtn.addEventListener('click', async () => {
        removeSelfLimitBtn.disabled = true;
        const r = await apiFetch('/settings', { method: 'POST', body: { removeLimit: true } });
        removeSelfLimitBtn.disabled = false;
        if (r && r.ok) {
          playSound('confirm');
          if (selfLimitInputEl) selfLimitInputEl.value = '';
          onToast(tr('games.selfLimitRemovedToast', 'Kişisel günlük limitin kaldırıldı.'), 'success');
          if (typeof onRefreshSummary === 'function') await onRefreshSummary();
          await loadAll();
        } else {
          onToast(r?.error || tr('err.GENERIC', 'Limit kaldırılamadı.'), 'danger');
        }
      });
    }

    function syncLiveBalanceUi() {
      const wallet = computeWalletBetCap(getWalletPi());
      const minGeneral = getGeneralMinBet();
      if (wallet >= minGeneral) {
        forcedBankruptGameId = null;
        if (catalog) catalog.bankrupt = false;
      } else if (catalog) {
        catalog.bankrupt = true;
      }
      renderGameSettingsBar();

      // Açık oyundaki canlı "Bakiyen: X Pi" ve sayı kutusu üst sınırını güncelle
      if (stageBodyEl) {
        stageBodyEl.querySelectorAll('[data-live-wallet-balance] strong').forEach((el) => {
          el.textContent = formatPi(wallet, lang);
        });
        const betInp = stageBodyEl.querySelector('#ecoGameBetInput');
        if (betInp && selectedGameId) {
          const def = getGameDef(selectedGameId);
          const minBet = getGameMinBet(def);
          betInp.max = String(Math.max(minBet, wallet));
        }
      }

      // İflas <-> Yeterli Bakiye geçişi olduysa sahneyi otomatik yenile (SSE ile iflas kartı kendiliğinden kalkar!)
      if (selectedGameId && stageEl && !stageEl.hidden) {
        const def = getGameDef(selectedGameId);
        if (def) {
          const nowBankrupt = isGameBankrupt(def);
          const hasActiveInGame = activeSessions.some((s) => s.game === selectedGameId && s.platform === 'site');
          if (nowBankrupt !== lastRenderedBankruptState && !hasActiveInGame) {
            if (!wheelInstance || !wheelInstance.isSpinning()) {
              openGame(selectedGameId, { skipScroll: true });
            }
          }
        }
      }
    }

    async function loadLottery() {
      const [r, meR] = await Promise.all([apiFetch('/lottery'), apiFetch('/lottery/me')]);
      if (r && r.ok) lotteryState = r;
      if (meR && meR.ok) lotteryMeState = meR;
    }

    async function loadDuels() {
      const r = await apiFetch('/duels');
      if (r && r.ok) duelsList = Array.isArray(r.items) ? r.items : [];
    }

    async function loadAll() {
      const [catRes, lotRes, lotMeRes, duelRes] = await Promise.all([
        apiFetch('/games'),
        apiFetch('/lottery'),
        apiFetch('/lottery/me'),
        apiFetch('/duels'),
      ]);
      if (catRes && catRes.ok) {
        catalog = catRes;
        activeSessions = Array.isArray(catRes.activeSessions) ? catRes.activeSessions : [];
        if (!hasCompletedInitialLoad) {
          hasCompletedInitialLoad = true;
          activeSessions.forEach((s) => {
            if (s && s.sessionId) initialLoadedSessionIds.add(s.sessionId);
          });
        }
      }
      if (lotRes && lotRes.ok) lotteryState = lotRes;
      if (lotMeRes && lotMeRes.ok) lotteryMeState = lotMeRes;
      if (duelRes && duelRes.ok) duelsList = Array.isArray(duelRes.items) ? duelRes.items : [];

      renderGameSettingsBar();
      renderCrossPlatformBanner();
      renderGamesGrid();
      if (selectedGameId) {
        const def = getGameDef(selectedGameId);
        if (def && !stageEl.hidden) {
          if (selectedGameId === 'piyango') renderLotteryStage(def);
          else if (selectedGameId === 'duello') renderDuelStage(def);
          else if (selectedGameId === 'kazikazan') renderScratchStage(def);
        }
      }
    }

    if (stageCloseBtn) {
      stageCloseBtn.addEventListener('click', () => {
        cleanupStageHelpers();
        selectedGameId = null;
        stageEl.hidden = true;
        renderGamesGrid();
      });
    }

    if (stageHelpBtn) {
      stageHelpBtn.addEventListener('click', () => {
        if (!selectedGameId || !window.alertDialog) return;
        const def = getGameDef(selectedGameId);
        const title = (def?.name && (lang === 'en' ? def.name.en : def.name.tr)) || selectedGameId;
        window.alertDialog({
          title: `${tr('games.howToPlay', 'Nasıl Oynanır')} — ${title}`,
          message: tr(
            `games.help.${selectedGameId}`,
            tr(`games.desc.${selectedGameId}`, tr('games.updatingStageDesc', 'Bu oyunun arayüzü güncelleniyor.'))
          ),
        });
      });
    }

    if (typeof setInterval === 'function') {
      countdownInterval = setInterval(() => {
        document.querySelectorAll('[data-countdown]').forEach((el) => {
          const ts = Number(el.getAttribute('data-countdown') || 0);
          if (ts > 0) el.textContent = formatCountdown(ts, lang);
        });
      }, 1000);
    }

    return {
      loadAll,
      openGame,
      onBalanceUpdate: syncLiveBalanceUi,
      onSseLottery(data) {
        if (!data) return;
        if (lotteryState) {
          if (data.totalPool !== undefined) lotteryState.totalPool = data.totalPool;
          if (data.totalTickets !== undefined) lotteryState.totalTickets = data.totalTickets;
          if (data.participants !== undefined) lotteryState.participants = data.participants;
        }
        const poolEl = document.getElementById('ecoLotteryPoolNum');
        if (poolEl && data.totalPool !== undefined) {
          poolEl.textContent = formatPi(data.totalPool, lang);
        }
        const partEl = document.getElementById('ecoLotteryParticipants');
        if (partEl && data.participants !== undefined) partEl.textContent = String(data.participants);
        const totEl = document.getElementById('ecoLotteryTotalTickets');
        if (totEl && data.totalTickets !== undefined) totEl.textContent = String(data.totalTickets);
      },
      async onSseLotteryResult(data) {
        const won = Boolean(data && (data.won || Number(data.prize || data.amount || 0) > 0));
        if (won) {
          playSound('lotteryWin');
          onToast(
            `🎉 ${tr('games.lotteryDrawWonToast', 'Haftalık Piyango çekilişinde kazandın! Ödül cüzdanına otomatik yattı')}: +${formatPi(data.prize || data.amount || 0, lang)}`,
            'success'
          );
          if (stageEl && !stageEl.hidden) triggerBurst(stageEl, 'confirm');
        } else {
          onToast(tr('games.lotteryDrawDoneToast', 'Haftalık Piyango çekilişi tamamlandı!'), 'info');
        }
        await loadLottery();
        if (selectedGameId === 'piyango' && stageEl && !stageEl.hidden) {
          const def = getGameDef('piyango');
          if (def) renderLotteryStage(def);
        }
      },
      async onSseDuel() {
        await loadDuels();
        if (selectedGameId === 'duello') {
          const def = getGameDef('duello');
          if (def) renderDuelStage(def);
        }
      },
      destroy() {
        cleanupStageHelpers();
        if (countdownInterval) clearInterval(countdownInterval);
      },
    };
  }

  return {
    SLOT_REEL_STOP_MS,
    SLOT_STRIP_LENGTH,
    INLINE_UI_GAME_IDS,
    isGameUiAvailable,
    formatGamesSubtitle,
    buildCatalogCardModel,
    computeRocketDisplayMultiplier,
    computeWalletBetCap,
    computeChipBetValue,
    clampBetToWallet,
    isAccountBankrupt,
    resolveCoinLandingFace,
    buildSlotReelStrip,
    formatTicketNo,
    computeLotteryRingProgress,
    createGamesController,
  };
});
