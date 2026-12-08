/**
 * ==============================================================================
 * 🎲 PIYADE WORLD — 9 ŞANS OYUNU & SORUMLU OYUN ARAYÜZÜ (economy-games.js)
 * ==============================================================================
 * - KESİN İLKE: İstemci HİÇBİR oyun sonucu üretmez (Math.random / crypto RNG YOK!).
 *   Tüm sonuçlar sunucudan (/borsa/api/games/*, /lottery*, /duels*, /wheel/free)
 *   gelir; tarayıcıdaki tüm animasyonlar (kazıma folyosu dahil) tamamen kozmetiktir.
 * - Taç Roketi: sunucudan gelen başlangıç zamanı (startedAt) ve büyüme katsayısı
 *   (growthRate) ile m(t) = exp(growthRate * t) eğrisi yerelde çizilir; çöküş
 *   sunucudan geldiği anda durur; GECİKME TELAFİSİ YOK uyarısı görünürdür.
 * - Düello rakip seçimi ortak UiPeoplePicker bileşenini kullanır.
 * - Kazı Kazan: 3×3 ızgara + Kraliyet Çarpanı metalik folyo katmanı; her hücre
 *   sunucu /action { type:'reveal', cell: 0..8|'mult'|'all' } cevabıyla açılır.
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
   * Efektif bahis üst sınırını hesaplar: min(oyunMax, cüzdan * %25).
   */
  function computeEffectiveMaxBet(gameMaxBet, walletPi, walletMaxPct = 25) {
    const w = Math.max(0, Math.floor(Number(walletPi) || 0));
    const pctCap = Math.floor((w * Number(walletMaxPct || 25)) / 100);
    const gCap = Number.isFinite(Number(gameMaxBet)) && Number(gameMaxBet) > 0 ? Math.floor(Number(gameMaxBet)) : pctCap;
    return Math.max(0, Math.min(gCap, pctCap));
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

  function renderCardChip(card) {
    if (!card || typeof card !== 'object') return '<span class="eco-bj-card is-back">?</span>';
    const rank = escapeHtml(card.rank || card.r || '?');
    const suitRaw = String(card.suit || card.s || '');
    const suitMap = { S: '♠', H: '♥', D: '♦', C: '♣', spades: '♠', hearts: '♥', diamonds: '♦', clubs: '♣' };
    const suit = suitMap[suitRaw] || escapeHtml(suitRaw);
    const isRed = suit === '♥' || suit === '♦';
    return `<span class="eco-bj-card${isRed ? ' is-red' : ''}"><span>${rank}</span><span>${suit}</span></span>`;
  }

  function createGamesController({
    config,
    i18n,
    apiFetch,
    onRefreshSummary,
    onShowProof,
    onToast,
    getWalletPi,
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
    const stageEl = document.getElementById('ecoGameStage');
    const stageBodyEl = document.getElementById('ecoGameStageBody');
    const stageEmojiEl = document.getElementById('ecoStageEmoji');
    const stageTitleEl = document.getElementById('ecoStageTitle');
    const stageMetaEl = document.getElementById('ecoStageMeta');
    const stageCloseBtn = document.getElementById('ecoStageCloseBtn');
    const stageHelpBtn = document.getElementById('ecoStageHelpBtn');
    const rgLossValueEl = document.getElementById('ecoRgLossValue');
    const rgLossBadgeEl = document.getElementById('ecoRgLossBadge');
    const rgMeterFillEl = document.getElementById('ecoRgMeterFill');
    const rgMeterTrackEl = document.getElementById('ecoRgMeterTrack');
    const rgBannersEl = document.getElementById('ecoRgStatusBanners');
    const crossBannerEl = document.getElementById('ecoCrossPlatformBanner');
    const replayReminderEl = document.getElementById('ecoReplayReminder');

    let catalog = null;
    let lotteryState = null;
    let duelsList = [];
    let selectedGameId = null;
    let activeSessions = [];
    let lastResultByGame = {};
    let consecutiveByGame = {};
    let selectedScratchPrice = 50;
    let duelPickerInstance = null;
    let scratchCleanupFns = [];

    // Roket yerel çizim döngüsü ve sunucu tick yoklaması
    let rocketRafId = null;
    let rocketPollTimer = null;
    let rocketServerOffsetMs = 0;
    let countdownInterval = null;

    function cleanupStageHelpers() {
      stopRocketLoops();
      if (duelPickerInstance && typeof duelPickerInstance.destroy === 'function') {
        duelPickerInstance.destroy();
      }
      duelPickerInstance = null;
      scratchCleanupFns.forEach((fn) => {
        try {
          fn();
        } catch {
          // yoksay
        }
      });
      scratchCleanupFns = [];
    }

    function upgradeDynamicControls() {
      if (!stageBodyEl) return;
      if (window.UiNumber && typeof window.UiNumber.upgradeAll === 'function') {
        window.UiNumber.upgradeAll(stageBodyEl);
      }
      if (window.UiSelect && typeof window.UiSelect.upgradeAll === 'function') {
        window.UiSelect.upgradeAll(stageBodyEl);
      }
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

    function getLockReasonForCard(gameDef) {
      if (!isBotOnline()) return tr('offline.title', 'Piyasa kapalı');
      if (gameDef && gameDef.enabled === false) return tr('games.lockedDisabled', 'Geçici olarak kapalı');
      const cp = catalog && catalog.canPlay;
      if (cp && cp.ok === false) {
        if (cp.reason === 'ON_BREAK') return tr('games.lockedBreak', 'Aktif oyun molandasın');
        if (cp.reason === 'LOSS_LIMIT_REACHED') return tr('games.lockedLossLimit', 'Günlük kayıp limitine ulaşıldı');
        if (cp.reason === 'ROLE_REQUIRED' || cp.reason === 'GAMES_ROLE_REQUIRED') {
          return tr('games.lockedRole', 'Oyun rolü gerekiyor');
        }
        if (cp.reason === 'ACCOUNT_FROZEN') return tr('err.ACCOUNT_FROZEN', 'Hesap dondurulmuş');
        return tr('games.lockedGeneric', 'Şu an kilitli');
      }
      return null;
    }

    function renderResponsibleBar() {
      if (!catalog) return;
      const resp = catalog.responsible || {};
      const loss = resp.lossStatus || resp;
      const limit = Math.max(1, Number(loss.dailyLossLimit || 10000));
      const used = Math.max(0, Number(loss.netLossToday || 0));
      const pct = Math.min(100, Math.round((used / limit) * 100));

      if (rgLossValueEl) {
        rgLossValueEl.textContent = `${formatPi(used, lang)} / ${formatPi(limit, lang)} (${pct}%)`;
      }
      if (rgLossBadgeEl) {
        rgLossBadgeEl.textContent = `${formatPi(used, lang)} / ${formatPi(limit, lang)}`;
      }
      if (rgMeterFillEl) {
        rgMeterFillEl.style.width = `${pct}%`;
        rgMeterFillEl.className = `eco-rg-meter-fill ${pct >= 90 ? 'is-danger' : pct >= 60 ? 'is-warn' : 'is-ok'}`;
      }
      if (rgMeterTrackEl) {
        rgMeterTrackEl.setAttribute('aria-valuenow', String(pct));
      }

      if (rgBannersEl) {
        const notes = [];
        const breakUntil = Number(resp.breakUntil || 0);
        if (breakUntil > Date.now()) {
          notes.push(
            `<div class="eco-rg-pill is-danger">⏸️ ${escapeHtml(tr('games.activeBreakLabel', 'Aktif mola'))}: <strong data-countdown="${breakUntil}">${escapeHtml(formatCountdown(breakUntil, lang))}</strong></div>`
          );
        }
        if (catalog.canPlay && catalog.canPlay.ok === false && (catalog.canPlay.reason === 'ROLE_REQUIRED' || catalog.canPlay.reason === 'GAMES_ROLE_REQUIRED')) {
          notes.push(`<div class="eco-rg-pill is-warn">🔒 ${escapeHtml(tr('games.roleGateHint', 'Şans oyunları için ilgili topluluk rolü gerekir.'))}</div>`);
        }
        if (resp.isNewMember) {
          notes.push(`<div class="eco-rg-pill is-info">🌱 ${escapeHtml(tr('games.newMemberHint', 'Yeni üyeler ilk 24 saat oyun başına en çok 100 Pi bahis yapabilir.'))}</div>`);
        }
        rgBannersEl.innerHTML = notes.join('');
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
      const wallet = getWalletPi();
      const maxPct = catalog.general?.walletMaxBetPct || 25;

      gridEl.innerHTML = games
        .map((g) => {
          const title = (g.name && (lang === 'en' ? g.name.en || g.name.tr : g.name.tr || g.name.en)) || g.id;
          const desc = tr(`games.desc.${g.id}`, '');
          const lockReason = g.id === 'piyango' ? (!isBotOnline() ? tr('offline.title', 'Kapalı') : null) : getLockReasonForCard(g);
          const effMax = computeEffectiveMaxBet(g.maxBet, wallet, maxPct);
          const isSelected = selectedGameId === g.id;
          return `
            <button
              type="button"
              class="glass-card eco-game-card${isSelected ? ' is-selected' : ''}${lockReason ? ' is-locked' : ''}"
              data-game-open="${escapeHtml(g.id)}"
              data-fx="off"
            >
              <div class="eco-game-card-top">
                <span class="eco-game-emoji" aria-hidden="true">${escapeHtml(g.emoji || '🎲')}</span>
                <span class="eco-game-rtp">RTP %${Number(g.targetRtpPct || 95).toFixed(0)}</span>
              </div>
              <h3 class="eco-game-name">${escapeHtml(title)}</h3>
              <p class="eco-game-desc">${escapeHtml(desc)}</p>
              <div class="eco-game-meta-row">
                <span>${escapeHtml(tr('games.betRangeLabel', 'Bahis'))}: ${escapeHtml(formatPi(g.minBet || 10, lang))} – ${escapeHtml(formatPi(g.maxBet || effMax, lang))}</span>
              </div>
              ${lockReason ? `<div class="eco-game-lock-pill">🔒 ${escapeHtml(lockReason)}</div>` : `<div class="eco-game-play-cta">${escapeHtml(tr('games.openGameBtn', 'Masayı Aç'))} →</div>`}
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

    function updateReplayReminder(gameId, replayObj) {
      if (!replayReminderEl) return;
      const count = replayObj && Number(replayObj.count) ? Number(replayObj.count) : (consecutiveByGame[gameId] || 0);
      if (count >= 3 || (replayObj && replayObj.suggestBreak)) {
        replayReminderEl.hidden = false;
        replayReminderEl.textContent = `⏸️ ${tr('games.replay3Reminder', 'Aynı oyunda 3 ardışık tur oynadın. Kısa bir mola vermek ister misin?')}`;
      } else {
        replayReminderEl.hidden = true;
      }
    }

    function buildResultHtml(res) {
      if (!res) return '';
      const net = Number(res.netDelta ?? (Number(res.winAmount || 0) - Number(res.betAmount || 0)));
      const cls = net > 0 ? 'is-up' : net < 0 ? 'is-down' : 'is-flat';
      const arrow = net > 0 ? '▲' : net < 0 ? '▼' : '▸';
      const rid = res.roundId || res.duelId || '';
      return `
        <div class="eco-game-result-banner ${cls}" role="status">
          <div class="eco-game-result-main">
            <strong>${arrow} ${escapeHtml(formatPi(net, lang, { signed: true }))}</strong>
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

    function buildBetControlsHtml(gameDef, defaultBet = 50) {
      const wallet = getWalletPi();
      const maxPct = catalog?.general?.walletMaxBetPct || 25;
      const effMax = Math.max(gameDef.minBet || 10, computeEffectiveMaxBet(gameDef.maxBet, wallet, maxPct));
      const clampedDefault = Math.max(gameDef.minBet || 10, Math.min(effMax, defaultBet));
      const locked = Boolean(getLockReasonForCard(gameDef));
      return `
        <div class="eco-bet-controls">
          <div class="eco-field">
            <label for="ecoGameBetInput">${escapeHtml(tr('games.betAmountLabel', 'Bahis Tutarı (Pi)'))} <small>(${escapeHtml(tr('games.maxAllowedShort', 'Üst sınır'))}: ${escapeHtml(formatPi(effMax, lang))})</small></label>
            <input type="number" id="ecoGameBetInput" class="form-control" min="${gameDef.minBet || 10}" max="${effMax}" step="1" value="${clampedDefault}" ${locked ? 'disabled' : ''} />
          </div>
          <div class="eco-quick-pcts">
            <button type="button" class="eco-chip-btn" data-bet-pct="25" data-fx="off" ${locked ? 'disabled' : ''}>%25</button>
            <button type="button" class="eco-chip-btn" data-bet-pct="50" data-fx="off" ${locked ? 'disabled' : ''}>%50</button>
            <button type="button" class="eco-chip-btn" data-bet-pct="100" data-fx="off" ${locked ? 'disabled' : ''}>${escapeHtml(tr('games.betMaxBtn', 'Hepsi (Sınır)'))}</button>
          </div>
          <div class="eco-cooldown-note" id="ecoGameCooldownNote" hidden></div>
        </div>
      `;
    }

    function wireBetQuickButtons(gameDef) {
      upgradeDynamicControls();
      const input = document.getElementById('ecoGameBetInput');
      if (!input) return;
      const wallet = getWalletPi();
      const maxPct = catalog?.general?.walletMaxBetPct || 25;
      const effMax = computeEffectiveMaxBet(gameDef.maxBet, wallet, maxPct);
      stageBodyEl.querySelectorAll('[data-bet-pct]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const pct = Number(btn.getAttribute('data-bet-pct'));
          const raw = Math.floor((wallet * pct) / 100);
          const clamped = Math.max(gameDef.minBet || 10, Math.min(effMax, raw));
          input.value = String(clamped);
          input.dispatchEvent(new Event('input', { bubbles: true }));
        });
      });
    }

    function openGame(gameId) {
      cleanupStageHelpers();
      const def = getGameDef(gameId);
      if (!def || !stageEl || !stageBodyEl) return;
      selectedGameId = gameId;
      renderGamesGrid();

      const title = (def.name && (lang === 'en' ? def.name.en || def.name.tr : def.name.tr || def.name.en)) || def.id;
      stageEmojiEl.textContent = def.emoji || '🎲';
      stageTitleEl.textContent = title;
      stageMetaEl.textContent = `RTP %${Number(def.targetRtpPct || 95).toFixed(0)} • ${tr('games.betRangeLabel', 'Bahis')}: ${formatPi(def.minBet || 10, lang)} – ${formatPi(def.maxBet || 0, lang)}`;
      stageEl.hidden = false;

      if (gameId === 'yazitura') renderCoinFlipStage(def);
      else if (gameId === 'slot') renderSlotStage(def);
      else if (gameId === 'blackjack') renderBlackjackStage(def);
      else if (gameId === 'roket') renderRocketStage(def);
      else if (gameId === 'mayin') renderMinesStage(def);
      else if (gameId === 'cark') renderWheelStage(def);
      else if (gameId === 'piyango') renderLotteryStage(def);
      else if (gameId === 'duello') renderDuelStage(def);
      else if (gameId === 'kazikazan') renderScratchStage(def);

      stageEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    // ---- 1) YAZI-TURA ----
    function renderCoinFlipStage(def) {
      const locked = Boolean(getLockReasonForCard(def));
      const last = lastResultByGame.yazitura || null;
      const sideLabel = last?.outcome?.result === 'tura' ? tr('games.coinTails', 'Tura') : tr('games.coinHeads', 'Yazı');
      stageBodyEl.innerHTML = `
        <div class="eco-game-split">
          <div class="eco-coin-arena">
            <div class="eco-coin-3d" id="ecoCoin3d" aria-live="polite">
              <div class="eco-coin-face">${last ? (last.outcome?.result === 'tura' ? '👑' : '🪙') : '🪙'}</div>
            </div>
            <div class="eco-coin-caption" id="ecoCoinCaption">${last ? `${escapeHtml(sideLabel)}` : escapeHtml(tr('games.coinPickHint', 'Yazı veya Tura seçip çevir'))}</div>
          </div>
          <div class="eco-game-controls-col">
            <div class="eco-choice-row" role="radiogroup">
              <button type="button" class="eco-chip-btn is-active" data-coin-choice="yazi" data-fx="off">🪙 ${escapeHtml(tr('games.coinHeads', 'Yazı'))}</button>
              <button type="button" class="eco-chip-btn" data-coin-choice="tura" data-fx="off">👑 ${escapeHtml(tr('games.coinTails', 'Tura'))}</button>
            </div>
            ${buildBetControlsHtml(def)}
            <button type="button" class="btn btn-primary" id="ecoCoinPlayBtn" data-fx="confirm" ${locked ? 'disabled' : ''}>
              ${escapeHtml(tr('games.coinFlipBtn', 'Parayı At'))} (2x)
            </button>
            <div id="ecoCoinResult">${buildResultHtml(last)}</div>
          </div>
        </div>
      `;
      wireBetQuickButtons(def);
      wireProofButtons(stageBodyEl);

      let choice = 'yazi';
      stageBodyEl.querySelectorAll('[data-coin-choice]').forEach((b) => {
        b.addEventListener('click', () => {
          choice = b.getAttribute('data-coin-choice');
          stageBodyEl.querySelectorAll('[data-coin-choice]').forEach((x) => x.classList.toggle('is-active', x === b));
        });
      });

      const playBtn = document.getElementById('ecoCoinPlayBtn');
      if (playBtn) {
        playBtn.addEventListener('click', async () => {
          const bet = Number(document.getElementById('ecoGameBetInput')?.value || 0);
          const coinEl = document.getElementById('ecoCoin3d');
          playBtn.disabled = true;
          if (coinEl) coinEl.classList.add('is-flipping');
          const res = await apiFetch('/games/yazitura/start', {
            method: 'POST',
            body: { bet: String(Math.floor(bet)), options: { choice } },
          });
          setTimeout(() => {
            if (coinEl) coinEl.classList.remove('is-flipping');
            playBtn.disabled = Boolean(getLockReasonForCard(def));
            if (!res.ok) {
              onToast(res.error || tr('err.GENERIC', 'Oyun başlatılamadı'), 'danger');
              return;
            }
            lastResultByGame.yazitura = res;
            consecutiveByGame.yazitura = (consecutiveByGame.yazitura || 0) + 1;
            updateReplayReminder('yazitura', res.replay);
            playSound(Number(res.netDelta) > 0 ? 'win' : 'tap');
            renderCoinFlipStage(def);
            onRefreshSummary();
          }, 520);
        });
      }
    }

    // ---- 2) PİYADE SLOT ----
    function renderSlotStage(def) {
      const locked = Boolean(getLockReasonForCard(def));
      const last = lastResultByGame.slot || null;
      const reels = (last && last.outcome && Array.isArray(last.outcome.reels)) ? last.outcome.reels : ['👑', '🪙', '🍀'];
      const symbols = Array.isArray(def.symbols) ? def.symbols : [];

      stageBodyEl.innerHTML = `
        <div class="eco-game-split">
          <div class="eco-slot-machine">
            <div class="eco-slot-reels" id="ecoSlotReels">
              <div class="eco-slot-reel" data-reel="0">${escapeHtml(reels[0]?.emoji || reels[0] || '👑')}</div>
              <div class="eco-slot-reel" data-reel="1">${escapeHtml(reels[1]?.emoji || reels[1] || '🪙')}</div>
              <div class="eco-slot-reel" data-reel="2">${escapeHtml(reels[2]?.emoji || reels[2] || '🍀')}</div>
            </div>
            ${buildBetControlsHtml(def)}
            <button type="button" class="btn btn-primary" id="ecoSlotSpinBtn" data-fx="confirm" ${locked ? 'disabled' : ''}>
              🎰 ${escapeHtml(tr('games.slotSpinBtn', 'Makaraları Çevir'))}
            </button>
            <div id="ecoSlotResult">${buildResultHtml(last)}</div>
          </div>
          <div class="eco-slot-paytable">
            <h4>${escapeHtml(tr('games.paytableTitle', 'Ödül Tablosu'))}</h4>
            <div class="eco-paytable-rows">
              ${symbols
                .map(
                  (s) =>
                    `<div class="eco-paytable-row"><span>${escapeHtml(s.emoji)} ${escapeHtml(lang === 'en' ? s.name?.en || s.id : s.name?.tr || s.id)}</span><span>3× <strong>${s.tripleMult}x</strong> • 2× ${s.pairMult}x</span></div>`
                )
                .join('')}
            </div>
          </div>
        </div>
      `;
      wireBetQuickButtons(def);
      wireProofButtons(stageBodyEl);

      const spinBtn = document.getElementById('ecoSlotSpinBtn');
      if (spinBtn) {
        spinBtn.addEventListener('click', async () => {
          const bet = Number(document.getElementById('ecoGameBetInput')?.value || 0);
          spinBtn.disabled = true;
          const reelEls = Array.from(stageBodyEl.querySelectorAll('.eco-slot-reel'));
          reelEls.forEach((r) => r.classList.add('is-spinning'));

          const res = await apiFetch('/games/slot/start', {
            method: 'POST',
            body: { bet: String(Math.floor(bet)), options: {} },
          });

          if (!res.ok) {
            reelEls.forEach((r) => r.classList.remove('is-spinning'));
            spinBtn.disabled = Boolean(getLockReasonForCard(def));
            onToast(res.error || tr('err.GENERIC', 'Hata'), 'danger');
            return;
          }

          const finalReels = (res.outcome && Array.isArray(res.outcome.reels)) ? res.outcome.reels : ['🪙', '🪙', '🪙'];
          // Makaralar sırayla durur (kozmetik zamanlama; sonuç sunucudan kesin geldi)
          [0, 1, 2].forEach((idx) => {
            setTimeout(() => {
              const el = reelEls[idx];
              if (el) {
                el.classList.remove('is-spinning');
                el.textContent = finalReels[idx]?.emoji || finalReels[idx] || '🪙';
              }
              if (idx === 2) {
                lastResultByGame.slot = res;
                consecutiveByGame.slot = (consecutiveByGame.slot || 0) + 1;
                updateReplayReminder('slot', res.replay);
                playSound(Number(res.netDelta) > 0 ? 'win' : 'tap');
                renderSlotStage(def);
                onRefreshSummary();
              }
            }, 280 * (idx + 1));
          });
        });
      }
    }

    // ---- 3) BLACKJACK ----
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
              consecutiveByGame.blackjack = (consecutiveByGame.blackjack || 0) + 1;
              updateReplayReminder('blackjack', res.replay);
              playSound(Number(res.netDelta) > 0 ? 'win' : 'tap');
              onRefreshSummary();
            }
            renderBlackjackStage(def);
          });
        });
        return;
      }

      const lastDealer = (last?.outcome?.dealerHand || []).map(renderCardChip).join('');
      const lastPlayer = (last?.outcome?.playerHand || []).map(renderCardChip).join('');
      stageBodyEl.innerHTML = `
        <div class="eco-bj-table">
          ${last ? `
            <div class="eco-bj-row"><span class="eco-bj-label">${escapeHtml(tr('games.bjDealer', 'Kasa'))} (${escapeHtml(last.outcome?.dealerTotal ?? '')})</span><div class="eco-bj-hand">${lastDealer}</div></div>
            <div class="eco-bj-row"><span class="eco-bj-label">${escapeHtml(tr('games.bjPlayer', 'Elin'))} (${escapeHtml(last.outcome?.playerTotal ?? '')})</span><div class="eco-bj-hand">${lastPlayer}</div></div>
          ` : `<p class="eco-bj-empty">${escapeHtml(tr('games.bjReadyHint', 'Bahsini seç ve kartları dağıt.'))}</p>`}
        </div>
        ${buildBetControlsHtml(def)}
        <button type="button" class="btn btn-primary" id="ecoBjDealBtn" data-fx="confirm" ${locked ? 'disabled' : ''}>
          🃏 ${escapeHtml(tr('games.bjDealBtn', 'Kartları Dağıt'))}
        </button>
        <div>${buildResultHtml(last)}</div>
      `;
      wireBetQuickButtons(def);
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
            dealBtn.disabled = Boolean(getLockReasonForCard(def));
            onToast(res.error || tr('err.GENERIC', 'Başlatılamadı'), 'danger');
            return;
          }
          if (res.status === 'active' && res.publicState) {
            activeSessions = [...activeSessions.filter((s) => s.game !== 'blackjack'), res.publicState];
          } else {
            lastResultByGame.blackjack = res;
            consecutiveByGame.blackjack = (consecutiveByGame.blackjack || 0) + 1;
            updateReplayReminder('blackjack', res.replay);
            playSound(Number(res.netDelta) > 0 ? 'win' : 'tap');
            onRefreshSummary();
          }
          renderBlackjackStage(def);
        });
      }
    }

    // ---- 4) TAÇ ROKETİ (GECİKME TELAFİSİ YOK — SUNUCU SAATİ KESİN) ----
    function renderRocketStage(def) {
      stopRocketLoops();
      const locked = Boolean(getLockReasonForCard(def));
      const active = (activeSessions || []).find((s) => s.game === 'roket' && s.platform === 'site');
      const last = lastResultByGame.roket || null;

      stageBodyEl.innerHTML = `
        <div class="eco-rocket-notice">
          ⚠️ ${escapeHtml(tr('games.rocketNoLagComp', 'Gecikme telafisi yoktur: ağ gecikmesi için otomatik çekme hedefi koy.'))}
        </div>
        <div class="eco-rocket-arena">
          <canvas id="ecoRocketCanvas" class="eco-rocket-canvas" width="520" height="200" aria-label="${escapeHtml(tr('games.rocketChartAria', 'Taç Roketi çarpan grafiği'))}"></canvas>
          <div class="eco-rocket-mult-overlay ${last?.outcome?.crashed && !active ? 'is-crashed' : ''}" id="ecoRocketMultDisplay">
            ${active ? `${Number(active.currentMultiplier || 1).toFixed(2)}x` : last ? `${Number(last.outcome?.crashPoint || last.outcome?.cashedOutMult || 1).toFixed(2)}x` : '1.00x'}
          </div>
        </div>
        ${active ? `
          <div class="eco-rocket-active-controls">
            <button type="button" class="btn btn-primary btn-lg eco-rocket-cashout-btn" id="ecoRocketCashoutBtn" data-fx="confirm">
              🚀 ${escapeHtml(tr('games.rocketCashoutBtn', 'ŞİMDİ ÇEK'))}
            </button>
            ${active.autoCashout ? `<span class="eco-muted-pill">${escapeHtml(tr('games.rocketAutoTarget', 'Oto Çek'))}: <strong>${active.autoCashout}x</strong></span>` : ''}
          </div>
        ` : `
          <div class="eco-two-col-fields">
            ${buildBetControlsHtml(def)}
            <div class="eco-field">
              <label for="ecoRocketAutoInput">${escapeHtml(tr('games.rocketAutoLabel', 'Otomatik Çekme Hedefi (opsiyonel, örn. 2.00x)'))}</label>
              <input type="number" id="ecoRocketAutoInput" class="form-control" min="1.05" max="1000" step="0.05" placeholder="2.00" ${locked ? 'disabled' : ''} />
            </div>
          </div>
          <button type="button" class="btn btn-primary" id="ecoRocketLaunchBtn" data-fx="confirm" ${locked ? 'disabled' : ''}>
            🚀 ${escapeHtml(tr('games.rocketLaunchBtn', 'Roketi Fırlat'))}
          </button>
          <div>${buildResultHtml(last)}</div>
        `}
      `;

      wireBetQuickButtons(def);
      wireProofButtons(stageBodyEl);

      const drawRocketCurve = (mult, crashed) => {
        const cvs = document.getElementById('ecoRocketCanvas');
        if (!cvs || typeof cvs.getContext !== 'function') return;
        const c = cvs.getContext('2d');
        if (!c) return;
        const cs = getComputedStyle(document.documentElement);
        const stroke = crashed ? cs.getPropertyValue('--market-down').trim() : cs.getPropertyValue('--market-up').trim();
        const grid = cs.getPropertyValue('--market-chart-grid').trim();
        const w = cvs.width;
        const h = cvs.height;
        c.clearRect(0, 0, w, h);
        c.strokeStyle = grid;
        c.lineWidth = 1;
        for (let i = 1; i <= 3; i += 1) {
          const gy = (h * i) / 4;
          c.beginPath();
          c.moveTo(0, gy);
          c.lineTo(w, gy);
          c.stroke();
        }
        c.strokeStyle = stroke;
        c.lineWidth = 3;
        c.beginPath();
        const normX = Math.min(1, Math.log(Math.max(1, mult)) / Math.log(10));
        const endX = 24 + normX * (w - 60);
        const endY = h - 22 - Math.min(1, (mult - 1) / Math.max(1, mult)) * (h - 44);
        c.moveTo(20, h - 20);
        c.quadraticCurveTo(endX * 0.65, h - 20, endX, endY);
        c.stroke();
      };

      if (active) {
        rocketServerOffsetMs = Number(active.serverNow || Date.now()) - Date.now();
        const multEl = document.getElementById('ecoRocketMultDisplay');
        const tickDraw = () => {
          const estNow = Date.now() + rocketServerOffsetMs;
          const curMult = computeRocketDisplayMultiplier(active.startedAt, estNow, active.growthRate, active.maxMult);
          if (multEl) multEl.textContent = `${curMult.toFixed(2)}x`;
          drawRocketCurve(curMult, false);
          rocketRafId = requestAnimationFrame(tickDraw);
        };
        if (typeof requestAnimationFrame === 'function') rocketRafId = requestAnimationFrame(tickDraw);

        // Sunucudan çöküş / oto-çekme doğrulaması (her 1.2 sn)
        rocketPollTimer = setInterval(async () => {
          const pollRes = await apiFetch(`/games/sessions/${encodeURIComponent(active.sessionId)}/action`, {
            method: 'POST',
            body: { type: 'tick' },
          });
          if (pollRes && pollRes.status && pollRes.status !== 'active') {
            stopRocketLoops();
            activeSessions = activeSessions.filter((s) => s.sessionId !== active.sessionId);
            lastResultByGame.roket = pollRes;
            consecutiveByGame.roket = (consecutiveByGame.roket || 0) + 1;
            updateReplayReminder('roket', pollRes.replay);
            playSound(Number(pollRes.netDelta) > 0 ? 'win' : 'tap');
            onRefreshSummary();
            renderRocketStage(def);
          }
        }, 1200);

        const cashBtn = document.getElementById('ecoRocketCashoutBtn');
        if (cashBtn) {
          cashBtn.addEventListener('click', async () => {
            cashBtn.disabled = true;
            stopRocketLoops();
            const res = await apiFetch(`/games/sessions/${encodeURIComponent(active.sessionId)}/action`, {
              method: 'POST',
              body: { type: 'cashout' },
            });
            activeSessions = activeSessions.filter((s) => s.sessionId !== active.sessionId);
            if (res.ok) {
              lastResultByGame.roket = res;
              consecutiveByGame.roket = (consecutiveByGame.roket || 0) + 1;
              updateReplayReminder('roket', res.replay);
              playSound(Number(res.netDelta) > 0 ? 'win' : 'tap');
              onRefreshSummary();
            } else {
              onToast(res.error || tr('err.GENERIC', 'Hata'), 'danger');
            }
            renderRocketStage(def);
          });
        }
      } else {
        drawRocketCurve(last?.outcome?.crashPoint || 1.2, Boolean(last?.outcome?.crashed));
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
              launchBtn.disabled = Boolean(getLockReasonForCard(def));
              onToast(res.error || tr('err.GENERIC', 'Fırlatılamadı'), 'danger');
              return;
            }
            if (res.status === 'active' && res.publicState) {
              activeSessions = [...activeSessions.filter((s) => s.game !== 'roket'), res.publicState];
            } else {
              lastResultByGame.roket = res;
              onRefreshSummary();
            }
            renderRocketStage(def);
          });
        }
      }
    }

    // ---- 5) MAYIN (4x4 IZGARA) ----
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
      wireBetQuickButtons(def);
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
              consecutiveByGame.mayin = (consecutiveByGame.mayin || 0) + 1;
              updateReplayReminder('mayin', res.replay);
              playSound(Number(res.netDelta) > 0 ? 'win' : 'tap');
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
              consecutiveByGame.mayin = (consecutiveByGame.mayin || 0) + 1;
              updateReplayReminder('mayin', res.replay);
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

    // ---- 6) TAÇ ÇARKI (+ BEDAVA GÜNLÜK ÇEVİRME) ----
    function renderWheelStage(def) {
      const locked = Boolean(getLockReasonForCard(def));
      const last = lastResultByGame.cark || null;
      const slices = Array.isArray(def.slices) ? def.slices : [];
      const freeReady = Boolean(def.freeWheelAvailableToday);

      stageBodyEl.innerHTML = `
        <div class="eco-game-split">
          <div class="eco-wheel-arena">
            <div class="eco-wheel-pointer" aria-hidden="true">▼</div>
            <div class="eco-wheel-disc" id="ecoWheelDisc">
              ${slices
                .map(
                  (s, i) =>
                    `<span class="eco-wheel-slice-tag" style="--slice-i:${i};--slice-n:${slices.length}">${escapeHtml(s.emoji || '')} ${escapeHtml(s.label)}</span>`
                )
                .join('')}
            </div>
            <div class="eco-wheel-last-pill">${last ? escapeHtml(last.outcome?.label || (last.amount ? `+${formatPi(last.amount, lang)}` : '')) : escapeHtml(tr('games.wheelReadyHint', 'Çarkı çevir!'))}</div>
          </div>
          <div class="eco-game-controls-col">
            <div class="eco-free-wheel-box">
              <strong>🎁 ${escapeHtml(tr('games.freeWheelTitle', 'Günlük Bedava Çark'))} (50–500 Pi)</strong>
              <button type="button" class="btn btn-secondary btn-sm" id="ecoFreeWheelBtn" data-fx="confirm" ${!freeReady || !isBotOnline() ? 'disabled' : ''}>
                ${freeReady ? escapeHtml(tr('games.freeWheelBtn', 'Bedava Çevir')) : escapeHtml(tr('games.freeWheelDone', 'Bugün kullanıldı'))}
              </button>
            </div>
            ${buildBetControlsHtml(def)}
            <button type="button" class="btn btn-primary" id="ecoWheelSpinBtn" data-fx="confirm" ${locked ? 'disabled' : ''}>
              🎡 ${escapeHtml(tr('games.wheelSpinBtn', 'Bahisli Çarkı Çevir'))}
            </button>
            <div>${buildResultHtml(last)}</div>
          </div>
        </div>
      `;
      wireBetQuickButtons(def);
      wireProofButtons(stageBodyEl);

      const spinVisual = (angleDeg, cb) => {
        const disc = document.getElementById('ecoWheelDisc');
        if (disc) {
          disc.style.transform = `rotate(${angleDeg}deg)`;
        }
        setTimeout(cb, 750);
      };

      const freeBtn = document.getElementById('ecoFreeWheelBtn');
      if (freeBtn) {
        freeBtn.addEventListener('click', async () => {
          freeBtn.disabled = true;
          const res = await apiFetch('/wheel/free', { method: 'POST', body: {} });
          if (!res.ok) {
            onToast(res.error || tr('err.GENERIC', 'Hata'), 'danger');
            return;
          }
          spinVisual(1080, () => {
            lastResultByGame.cark = { ...res, netDelta: res.amount, betAmount: '0', winAmount: res.amount };
            def.freeWheelAvailableToday = false;
            playSound('win');
            onToast(`🎁 +${formatPi(res.amount, lang)}`, 'success');
            renderWheelStage(def);
            onRefreshSummary();
          });
        });
      }

      const spinBtn = document.getElementById('ecoWheelSpinBtn');
      if (spinBtn) {
        spinBtn.addEventListener('click', async () => {
          const bet = Number(document.getElementById('ecoGameBetInput')?.value || 0);
          spinBtn.disabled = true;
          const res = await apiFetch('/games/cark/start', {
            method: 'POST',
            body: { bet: String(Math.floor(bet)), options: {} },
          });
          if (!res.ok) {
            spinBtn.disabled = Boolean(getLockReasonForCard(def));
            onToast(res.error || tr('err.GENERIC', 'Hata'), 'danger');
            return;
          }
          const idx = Number(res.outcome?.sliceIndex || 0);
          const angle = 1440 + idx * (360 / Math.max(1, slices.length));
          spinVisual(angle, () => {
            lastResultByGame.cark = res;
            consecutiveByGame.cark = (consecutiveByGame.cark || 0) + 1;
            updateReplayReminder('cark', res.replay);
            playSound(Number(res.netDelta) > 0 ? 'win' : 'tap');
            renderWheelStage(def);
            onRefreshSummary();
          });
        });
      }
    }

    // ---- 7) HAFTALIK PİYANGO ----
    function renderLotteryStage(def) {
      const st = lotteryState || {};
      const locked = !isBotOnline();
      const winners = Array.isArray(st.lastWinners) ? st.lastWinners : [];
      stageBodyEl.innerHTML = `
        <div class="eco-lottery-panel">
          <div class="eco-lottery-hero">
            <div>
              <span class="eco-muted-label">${escapeHtml(tr('games.lotteryPoolLabel', 'Canlı Ödül Havuzu'))}</span>
              <div class="eco-lottery-pool-num" id="ecoLotteryPoolNum">${escapeHtml(formatPi(st.totalPool || 0, lang))}</div>
              <span class="eco-muted-label">${escapeHtml(tr('games.lotteryNextDraw', 'Çekiliş'))}: <strong data-countdown="${st.nextDrawAt || 0}">${escapeHtml(formatCountdown(st.nextDrawAt, lang))}</strong></span>
            </div>
            <div class="eco-lottery-prizes">
              <span>🥇 1.: <strong>${escapeHtml(formatPi(st.prizesPreview?.first || 0, lang))}</strong></span>
              <span>🥈 2.: <strong>${escapeHtml(formatPi(st.prizesPreview?.second || 0, lang))}</strong></span>
              <span>🥉 3.: <strong>${escapeHtml(formatPi(st.prizesPreview?.third || 0, lang))}</strong></span>
            </div>
          </div>

          <div class="eco-lottery-buy-row">
            <div class="eco-lottery-my-stats">
              <span>${escapeHtml(tr('games.lotteryMyTickets', 'Biletlerim'))}: <strong>${Number(st.userTickets || 0)} / ${Number(st.maxTicketsPerUserWeek || 20)}</strong></span>
              <span>${escapeHtml(tr('games.lotteryChance', 'Şansın'))}: <strong>%${Number(st.userChancePct || 0).toFixed(2)}</strong></span>
            </div>
            <div class="eco-inline-input-row">
              <input type="number" id="ecoLotteryCountInput" class="form-control" min="1" max="${Math.max(1, Number(st.remainingUserQuota || 20))}" value="1" ${locked ? 'disabled' : ''} />
              <button type="button" class="btn btn-primary btn-sm" id="ecoLotteryBuyBtn" data-fx="confirm" ${locked || Number(st.remainingUserQuota || 0) <= 0 ? 'disabled' : ''}>
                🎟️ ${escapeHtml(tr('games.lotteryBuyBtn', 'Bilet Al'))} (${escapeHtml(formatPi(st.ticketPrice || 100, lang))})
              </button>
            </div>
          </div>

          <div class="eco-lottery-winners">
            <h4>${escapeHtml(tr('games.lotteryLastWinners', 'Son Kazananlar'))}</h4>
            ${winners.length === 0 ? `<p class="eco-muted-label">${escapeHtml(tr('games.lotteryNoWinnersYet', 'Henüz çekiliş yapılmadı.'))}</p>` : winners.map((w) => `<div class="eco-winner-row"><span>${escapeHtml(w.weekKey || w.drawId || '')}</span><strong>${escapeHtml(formatPi(w.totalPool || 0, lang))}</strong></div>`).join('')}
          </div>
        </div>
      `;
      upgradeDynamicControls();

      const buyBtn = document.getElementById('ecoLotteryBuyBtn');
      if (buyBtn) {
        buyBtn.addEventListener('click', async () => {
          const count = Number(document.getElementById('ecoLotteryCountInput')?.value || 1);
          buyBtn.disabled = true;
          const res = await apiFetch('/lottery/tickets', { method: 'POST', body: { count } });
          if (res.ok) {
            playSound('win');
            onToast(tr('games.lotteryBoughtToast', 'Piyango biletin alındı!'), 'success');
            await loadLottery();
            renderLotteryStage(def);
            onRefreshSummary();
          } else {
            buyBtn.disabled = false;
            onToast(res.error || tr('err.GENERIC', 'Bilet alınamadı'), 'danger');
          }
        });
      }
    }

    // ---- 8) DÜELLO (İKİ PLATFORMDAN TEKLİF — ORTAK KİŞİ SEÇİCİ İLE) ----
    function renderDuelStage(def) {
      cleanupStageHelpers();
      const locked = Boolean(getLockReasonForCard(def));
      const selfAcct = config.acct;
      const pending = (duelsList || []).filter((d) => d.status === 'pending');

      stageBodyEl.innerHTML = `
        <div class="eco-game-split">
          <div class="eco-duel-create">
            <h4>⚔️ ${escapeHtml(tr('games.duelNewTitle', 'Düello Teklif Et'))}</h4>
            <div class="eco-field">
              <label>${escapeHtml(tr('games.duelOpponentLabel', 'Rakip Üye Seç'))}</label>
              <div id="ecoDuelPeoplePickerHost"></div>
              <input type="hidden" id="ecoDuelToAcct" value="" />
            </div>
            ${buildBetControlsHtml(def, 100)}
            <button type="button" class="btn btn-primary" id="ecoDuelSendBtn" data-fx="confirm" ${locked ? 'disabled' : ''}>
              ⚔️ ${escapeHtml(tr('games.duelSendBtn', 'Düello Gönder'))}
            </button>
          </div>
          <div class="eco-duel-offers">
            <h4>📨 ${escapeHtml(tr('games.duelPendingTitle', 'Bekleyen Teklifler'))}</h4>
            ${pending.length === 0 ? `<p class="eco-muted-label">${escapeHtml(tr('games.duelNoPending', 'Aktif düello teklifi yok.'))}</p>` : pending.map((d) => {
              const isIncoming = d.opponentAcct === selfAcct;
              const otherLabel = isIncoming
                ? (d.challengerName || d.challengerDisplayName || d.challengerAcct)
                : (d.opponentName || d.opponentDisplayName || d.opponentAcct);
              return `
                <div class="eco-duel-offer-row">
                  <div>
                    <strong>${isIncoming ? escapeHtml(tr('games.duelIncoming', 'Gelen')) : escapeHtml(tr('games.duelOutgoing', 'Giden'))} • ${escapeHtml(formatPi(d.betAmount, lang))}</strong>
                    <small>${escapeHtml(otherLabel)}</small>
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
      wireBetQuickButtons(def);
      wireProofButtons(stageBodyEl);

      // Ortak UiPeoplePicker ile üye seçimi (transfer ile birebir aynı bileşen)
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
              playSound(won ? 'win' : 'tap');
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

    // ---- 9) PİYADE KAZI KAZAN (SUNUCU OTONOM — SIFIR İSTEMCİ RNG) ----
    function drawMetallicFoilCanvas(canvas, labelText) {
      if (!canvas || typeof canvas.getContext !== 'function') return;
      const rect = canvas.parentElement ? canvas.parentElement.getBoundingClientRect() : { width: 96, height: 76 };
      const w = Math.max(48, Math.round(rect.width || 96));
      const h = Math.max(44, Math.round(rect.height || 76));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalCompositeOperation = 'source-over';

      const cs = getComputedStyle(document.documentElement);
      const foilA = cs.getPropertyValue('--eco-foil-a').trim() || 'rgb(71, 85, 105)';
      const foilB = cs.getPropertyValue('--eco-foil-b').trim() || 'rgb(148, 163, 184)';
      const foilC = cs.getPropertyValue('--eco-foil-c').trim() || 'rgb(59, 38, 84)';
      const sheen = cs.getPropertyValue('--eco-foil-sheen').trim() || 'rgba(255, 255, 255, 0.14)';
      const gemTint = cs.getPropertyValue('--accent-primary').trim() || 'rgb(168, 85, 247)';
      const inkColor = cs.getPropertyValue('--bg-body').trim() || 'rgb(5, 2, 10)';

      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, foilA);
      grad.addColorStop(0.32, foilB);
      grad.addColorStop(0.62, foilC);
      grad.addColorStop(1, foilA);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Deterministik fırçalanmış metal çizgileri (Math.random YOK!)
      ctx.strokeStyle = sheen;
      ctx.lineWidth = 1;
      for (let x = -h; x < w + h; x += 6) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x - h * 0.55, h);
        ctx.stroke();
      }

      // Köşe elmas motifi
      ctx.save();
      ctx.globalAlpha = 0.28;
      ctx.fillStyle = gemTint;
      ctx.beginPath();
      ctx.moveTo(w / 2, h / 2 - 14);
      ctx.lineTo(w / 2 + 12, h / 2);
      ctx.lineTo(w / 2, h / 2 + 14);
      ctx.lineTo(w / 2 - 12, h / 2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Ortada kabartma taç / yazı
      ctx.save();
      ctx.fillStyle = inkColor;
      ctx.globalAlpha = 0.72;
      ctx.font = `800 ${w > 110 ? 13 : 16}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelText || '👑', w / 2, h / 2);
      ctx.restore();
    }

    function renderScratchStage(def) {
      cleanupStageHelpers();
      const locked = Boolean(getLockReasonForCard(def));
      const active = (activeSessions || []).find((s) => s.game === 'kazikazan' && s.platform === 'site');
      const last = !active ? lastResultByGame.kazikazan || null : null;
      const prices = Array.isArray(def.prices) && def.prices.length ? def.prices : [25, 50, 100, 250];
      if (!prices.includes(selectedScratchPrice)) selectedScratchPrice = prices[1] || prices[0] || 50;

      const currentPrice = active ? Number(active.price || active.betAmount || selectedScratchPrice) : last ? Number(last.outcome?.price || selectedScratchPrice) : selectedScratchPrice;
      const tiers = Array.isArray(def.tiers) ? def.tiers : [];
      const tierMultMap = new Map(tiers.map((t) => [t.id, t]));
      const winTierId = last?.outcome?.winTierId || null;

      const cells = active
        ? (active.cells || Array(9).fill(null))
        : last && Array.isArray(last.outcome?.cells)
          ? last.outcome.cells
          : Array(9).fill(null);
      const revealedSet = new Set(active ? active.revealedCells || [] : last ? [0, 1, 2, 3, 4, 5, 6, 7, 8] : []);
      const multRevealed = active ? Boolean(active.multRevealed) : Boolean(last);
      const multValue = active ? active.multiplier : last?.outcome?.multiplier ?? null;

      const cellsHtml = Array.from({ length: 9 }, (_, i) => {
        const isRev = revealedSet.has(i) && cells[i];
        const sym = isRev ? cells[i] : null;
        const symName = sym ? (lang === 'en' ? sym.name?.en || sym.name?.tr || sym.id : sym.name?.tr || sym.name?.en || sym.id) : '';
        const tierInfo = sym ? tierMultMap.get(sym.id) : null;
        const prizeAmt = tierInfo ? Math.floor(currentPrice * Number(tierInfo.mult || 0)) : 0;
        const isWinning = Boolean(winTierId && sym && sym.id === winTierId);
        return `
          <div class="eco-scratch-cell${isRev ? ' is-revealed' : ''}${isWinning ? ' is-winning' : ''}" data-scratch-cell="${i}">
            <div class="eco-scratch-under">
              ${sym ? `
                <span class="eco-scratch-emoji" aria-hidden="true">${escapeHtml(sym.emoji || '🪙')}</span>
                <span class="eco-scratch-sym-name">${escapeHtml(symName)}</span>
                <span class="eco-scratch-sym-prize">${escapeHtml(formatPi(prizeAmt, lang))}</span>
              ` : '<span class="eco-scratch-hidden-dot" aria-hidden="true">?</span>'}
            </div>
            ${active && !isRev ? `<canvas class="eco-scratch-foil" data-foil-cell="${i}" role="button" tabindex="0" aria-label="${escapeHtml(tr('games.scratchCellAria', 'Kazı'))} #${i + 1}"></canvas>` : ''}
          </div>
        `;
      }).join('');

      const paytableHtml = tiers
        .map((t) => {
          const name = lang === 'en' ? t.name?.en || t.name?.tr || t.id : t.name?.tr || t.name?.en || t.id;
          const basePrize = Math.min(Number(def.maxPayout || 100000), Math.floor(currentPrice * Number(t.mult || 0)));
          return `
            <div class="eco-paytable-row${winTierId === t.id ? ' is-winning' : ''}">
              <span>${escapeHtml(t.emoji || '🪙')} ${escapeHtml(name)}</span>
              <strong>${escapeHtml(formatPi(basePrize, lang))}</strong>
            </div>
          `;
        })
        .join('');

      stageBodyEl.innerHTML = `
        <div class="eco-scratch-layout">
          <div class="eco-scratch-ticket">
            <div class="eco-scratch-ticket-head">
              <img src="/img/economy/kazikazan-card.webp" alt="" class="eco-scratch-art-thumb" width="44" height="68" loading="lazy" />
              <div class="eco-scratch-head-copy">
                <span class="eco-scratch-kicker">PIYADE • ${escapeHtml(formatPi(currentPrice, lang))}</span>
                <h4>${escapeHtml(tr('games.scratchTicketTitle', 'Piyade Kazı Kazan Bileti'))}</h4>
                <p>${escapeHtml(tr('games.scratchTicketHint', '3 aynı sembolü bul, Kraliyet Çarpanı ile ödülünü katla!'))}</p>
              </div>
            </div>

            ${active || last ? `
              <div class="eco-scratch-grid" id="ecoScratchGrid">
                ${cellsHtml}
              </div>

              <div class="eco-scratch-mult-bar">
                <div>
                  <strong class="eco-scratch-mult-title">👑 ${escapeHtml(tr('games.scratchMultTitle', 'Kraliyet Çarpanı'))}</strong>
                  <small>${escapeHtml(tr('games.scratchMultSub', 'Kazancını 5x\'e kadar katla'))}</small>
                </div>
                <div class="eco-scratch-mult-box${multRevealed ? ' is-revealed' : ''}" data-scratch-cell="mult">
                  <div class="eco-scratch-mult-val">${multRevealed && multValue ? `${escapeHtml(multValue)}x` : '?'}</div>
                  ${active && !multRevealed ? `<canvas class="eco-scratch-foil" data-foil-cell="mult" role="button" tabindex="0" aria-label="${escapeHtml(tr('games.scratchMultTitle', 'Kraliyet Çarpanı'))}"></canvas>` : ''}
                </div>
              </div>
            ` : `
              <div class="eco-scratch-preview-card">
                <img src="/img/economy/kazikazan-card.webp" alt="${escapeHtml(tr('games.scratchTicketTitle', 'Piyade Kazı Kazan Bileti'))}" class="eco-scratch-art-hero" loading="lazy" />
                <div class="eco-scratch-preview-copy">
                  <p>${escapeHtml(tr('games.scratchReadyPrompt', 'Bilet tutarını seç ve metalik folyoyu parmağınla veya fareyle kazımaya başla!'))}</p>
                </div>
              </div>
            `}

            ${active ? `
              <div class="eco-scratch-actions">
                <button type="button" class="btn btn-primary btn-sm" id="ecoScratchRevealAllBtn" data-fx="confirm">
                  ✨ ${escapeHtml(tr('games.scratchRevealAllBtn', 'Hepsini Kazı'))}
                </button>
              </div>
            ` : `
              <div class="eco-scratch-buy-panel">
                <div class="eco-scratch-price-chips" role="radiogroup" aria-label="${escapeHtml(tr('games.scratchPriceLabel', 'Bilet Tutarı'))}">
                  ${prices
                    .map(
                      (p) =>
                        `<button type="button" class="eco-chip-btn${selectedScratchPrice === p ? ' is-active' : ''}" data-scratch-price="${p}" data-fx="off" ${locked ? 'disabled' : ''}>${escapeHtml(formatPi(p, lang))}</button>`
                    )
                    .join('')}
                </div>
                <button type="button" class="btn btn-primary" id="ecoScratchBuyBtn" data-fx="confirm" ${locked ? 'disabled' : ''}>
                  🎫 ${escapeHtml(tr('games.scratchBuyBtn', 'Yeni Bilet Al'))} (${escapeHtml(formatPi(selectedScratchPrice, lang))})
                </button>
              </div>
              <div id="ecoScratchResult">${buildResultHtml(last)}</div>
            `}
          </div>

          <aside class="eco-slot-paytable eco-scratch-paytable">
            <h4>${escapeHtml(tr('games.paytableTitle', 'Ödül Tablosu'))} <small>(3×)</small></h4>
            <div class="eco-paytable-rows">${paytableHtml}</div>
          </aside>
        </div>
      `;

      wireProofButtons(stageBodyEl);

      // Fiyat seçimi
      stageBodyEl.querySelectorAll('[data-scratch-price]').forEach((btn) => {
        btn.addEventListener('click', () => {
          selectedScratchPrice = Number(btn.getAttribute('data-scratch-price') || 50);
          renderScratchStage(def);
        });
      });

      // Yeni bilet satın al
      const buyBtn = document.getElementById('ecoScratchBuyBtn');
      if (buyBtn) {
        buyBtn.addEventListener('click', async () => {
          buyBtn.disabled = true;
          const res = await apiFetch('/games/kazikazan/start', {
            method: 'POST',
            body: { bet: String(selectedScratchPrice), options: { price: selectedScratchPrice } },
          });
          if (!res.ok) {
            buyBtn.disabled = Boolean(getLockReasonForCard(def));
            onToast(res.error || tr('err.GENERIC', 'Bilet alınamadı'), 'danger');
            return;
          }
          playSound('tap');
          if (res.status === 'active' && res.publicState) {
            activeSessions = [...activeSessions.filter((s) => s.game !== 'kazikazan'), res.publicState];
            lastResultByGame.kazikazan = null;
          } else {
            lastResultByGame.kazikazan = res;
          }
          onRefreshSummary();
          renderScratchStage(def);
        });
      }

      if (!active) return;

      // Aktif bilette hücre kazıma ve sunucudan açma
      const inFlightCells = new Set();
      let settled = false;

      async function revealTarget(cellKey) {
        if (settled) return;
        const keyStr = String(cellKey);
        if (inFlightCells.has(keyStr)) return;
        inFlightCells.add(keyStr);

        const bodyCell = cellKey === 'all' || cellKey === 'mult' ? cellKey : Number(cellKey);
        const res = await apiFetch(`/games/sessions/${encodeURIComponent(active.sessionId)}/action`, {
          method: 'POST',
          body: { type: 'reveal', cell: bodyCell },
        });

        if (!res.ok) {
          inFlightCells.delete(keyStr);
          if (res.code !== 'TILE_ALREADY_REVEALED') {
            onToast(res.error || tr('err.GENERIC', 'Hücre açılamadı'), 'danger');
          }
          return;
        }

        if (res.status === 'active' && res.publicState) {
          activeSessions = activeSessions.map((s) => (s.sessionId === active.sessionId ? res.publicState : s));
          playSound('tap');
          renderScratchStage(def);
        } else {
          settled = true;
          activeSessions = activeSessions.filter((s) => s.sessionId !== active.sessionId);
          lastResultByGame.kazikazan = res;
          consecutiveByGame.kazikazan = (consecutiveByGame.kazikazan || 0) + 1;
          updateReplayReminder('kazikazan', res.replay);
          playSound(Number(res.netDelta) > 0 ? 'win' : 'tap');
          onRefreshSummary();
          renderScratchStage(def);
        }
      }

      const revealAllBtn = document.getElementById('ecoScratchRevealAllBtn');
      if (revealAllBtn) {
        revealAllBtn.addEventListener('click', () => {
          revealAllBtn.disabled = true;
          revealTarget('all');
        });
      }

      // Her açılmamış hücredeki folyo tuvalini çiz ve fare/dokunmatik kazıma bağla
      stageBodyEl.querySelectorAll('canvas[data-foil-cell]').forEach((canvas) => {
        const cellKey = canvas.getAttribute('data-foil-cell');
        drawMetallicFoilCanvas(canvas, cellKey === 'mult' ? '✦ x? ✦' : '👑');

        let drawing = false;
        let scratchedSteps = 0;
        let lastPt = null;

        const scratchAt = (clientX, clientY) => {
          const ctx = canvas.getContext('2d');
          if (!ctx) return;
          const rect = canvas.getBoundingClientRect();
          const x = clientX - rect.left;
          const y = clientY - rect.top;
          ctx.globalCompositeOperation = 'destination-out';
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.lineWidth = 26;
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
          scratchedSteps += 1;
          if (scratchedSteps >= 5) {
            drawing = false;
            revealTarget(cellKey);
          }
        };

        const onPointerDown = (e) => {
          e.preventDefault();
          drawing = true;
          lastPt = null;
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
          // Tek tık / kısa dokunuş da hücreyi açar (erişilebilirlik & mobil kolaylık)
          revealTarget(cellKey);
        };
        const onKeyDown = (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            revealTarget(cellKey);
          }
        };

        canvas.addEventListener('pointerdown', onPointerDown);
        canvas.addEventListener('pointermove', onPointerMove);
        canvas.addEventListener('pointerup', onPointerUp);
        canvas.addEventListener('pointercancel', onPointerUp);
        canvas.addEventListener('keydown', onKeyDown);

        scratchCleanupFns.push(() => {
          canvas.removeEventListener('pointerdown', onPointerDown);
          canvas.removeEventListener('pointermove', onPointerMove);
          canvas.removeEventListener('pointerup', onPointerUp);
          canvas.removeEventListener('pointercancel', onPointerUp);
          canvas.removeEventListener('keydown', onKeyDown);
        });
      });
    }

    async function loadLottery() {
      const r = await apiFetch('/lottery');
      if (r && r.ok) lotteryState = r;
    }

    async function loadDuels() {
      const r = await apiFetch('/duels');
      if (r && r.ok) duelsList = Array.isArray(r.items) ? r.items : [];
    }

    async function loadAll() {
      const [catRes, lotRes, duelRes] = await Promise.all([
        apiFetch('/games'),
        apiFetch('/lottery'),
        apiFetch('/duels'),
      ]);
      if (catRes && catRes.ok) {
        catalog = catRes;
        activeSessions = Array.isArray(catRes.activeSessions) ? catRes.activeSessions : [];
      }
      if (lotRes && lotRes.ok) lotteryState = lotRes;
      if (duelRes && duelRes.ok) duelsList = Array.isArray(duelRes.items) ? duelRes.items : [];

      renderResponsibleBar();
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
          message: tr(`games.help.${selectedGameId}`, tr(`games.desc.${selectedGameId}`, '')),
        });
      });
    }

    // Canlı geri sayım güncelleyici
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
      onSseLottery(data) {
        if (!data) return;
        if (lotteryState) {
          if (data.totalPool !== undefined) lotteryState.totalPool = data.totalPool;
          if (data.totalTickets !== undefined) lotteryState.totalTickets = data.totalTickets;
        }
        const poolEl = document.getElementById('ecoLotteryPoolNum');
        if (poolEl && data.totalPool !== undefined) {
          poolEl.textContent = formatPi(data.totalPool, lang);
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
    computeRocketDisplayMultiplier,
    computeEffectiveMaxBet,
    createGamesController,
  };
});
