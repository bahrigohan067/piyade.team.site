/**
 * ==============================================================================
 * 📸 PIYADE WORLD — ANILARIMIZ "INFINITE MOVING CARDS" KEMER & VİDEO MOTORU
 * ==============================================================================
 * - Orijinal ve kopya (aria-hidden) video kartları eşit oynatma hakkına sahiptir.
 * - Aygıta duyarlı bütçe: masaüstü 6, tablet 4, telefon 3, düşük donanımda -1,
 *   saveData / 2g / reduced-motion durumunda 0 (yalnızca poster).
 * - Adil satırlar arası dönüşümlü (round-robin) jeton dağıtımı + histerezis
 *   (al >= 0.2, bırak < 0.05, en az 3 sn tutma) + yatay +200px ön yükleme.
 * - Tek durum makinesi VideoSlot (idle, loading, playing, stalled, poster-only):
 *   play() reddi yakalama, 3 başarısızlıkta poster + 30 sn sonra tekrar deneme,
 *   'ended' manuel döngü (loop özniteliğine güvenmez), 1.5 sn bekçi (watchdog) ile
 *   2 sn ilerlemeyen videoda seek(0.01)+play -> load()+play -> poster kurtarması.
 * - Sabit akış Web Animations API ile compositor iş parçacığında çalışır;
 *   JS fizik (hover yavaşlama, tutup fırlatma, skewX eğilme) yalnız etkileşimde devreye girer.
 * - IO ve jeton dağıtımı 200 ms toplu döngüyle çalışır.
 * - GALLERY_DEBUG=1 iken window.__galleryDebug() yardımcı tablosu açılır (üretimde kapalı).
 * ==============================================================================
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MemoriesBelt = factory();
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const SPEEDS = Object.freeze({
    slow: 26,
    normal: 44,
    fast: 74,
  });

  const PAUSE_SESSION_KEY = 'piyade_memories_paused';

  const DEFAULT_HYSTERESIS = Object.freeze({
    acquireRatio: 0.2,
    releaseRatio: 0.05,
    minHoldMs: 3000,
    batchIntervalMs: 200,
    watchdogIntervalMs: 1500,
    stallThresholdMs: 2000,
    maxFailures: 3,
    retryCooldownMs: 30000,
    rootMarginX: '200px',
  });

  const IO_THRESHOLDS = Object.freeze([0, 0.05, 0.2, 0.5]);

  function clamp(v, min, max) {
    return Math.min(max, Math.max(min, v));
  }

  function clampAspect(w, h, minRatio = 0.62, maxRatio = 1.8) {
    const nw = Number(w);
    const nh = Number(h);
    if (!Number.isFinite(nw) || !Number.isFinite(nh) || nw <= 0 || nh <= 0) return 1.333;
    return clamp(nw / nh, minRatio, maxRatio);
  }

  function isClickNotDrag(distancePx, thresholdPx = 6) {
    return Math.abs(Number(distancePx) || 0) < thresholdPx;
  }

  /**
   * Nexus UI: hız [-2400, 2400] px/sn -> eğilme [5, -5] derece (kıstırılmış).
   */
  function computeTargetLean(velocityPxPerSec) {
    const v = clamp(Number(velocityPxPerSec) || 0, -2400, 2400);
    return (-v / 2400) * 5;
  }

  /**
   * Yay fiziği adımı (stiffness: 200, damping: 22 — Nexus UI lean spring).
   */
  function stepLeanSpring(spring, target, dt) {
    const safeDt = clamp(dt, 0.001, 0.05);
    const subSteps = Math.max(1, Math.ceil(safeDt / 0.008));
    const h = safeDt / subSteps;
    const k = spring.stiffness || 200;
    const c = spring.damping || 22;
    const m = spring.mass || 1;
    for (let i = 0; i < subSteps; i += 1) {
      const f = -k * (spring.value - target) - c * spring.velocity;
      spring.velocity += (f / m) * h;
      spring.value += spring.velocity * h;
    }
    if (Math.abs(spring.velocity) < 0.001 && Math.abs(target - spring.value) < 0.001) {
      spring.value = target;
      spring.velocity = 0;
    }
    return spring.value;
  }

  /**
   * Tek karelik kemer fiziği (etkileşim / hover / fırlatma için birim test edilebilir saf fonksiyon).
   */
  function stepBeltTick(state, dt, conf) {
    const safeDt = clamp(dt, 0, 0.05);
    const setWidth = Number(state.setWidth) || 0;
    const viewWidth = Number(state.viewWidth) || 0;
    if (setWidth <= 0) return state;

    const directionSign = conf.direction === 'right' ? 1 : -1;
    const cruiseSpeed = SPEEDS[conf.speed] || SPEEDS.normal;

    if (!state.started) {
      state.started = true;
      state.pos = conf.loop && conf.direction === 'right' ? -setWidth : 0;
    }

    let velocity = 0;
    if (state.dragging) {
      velocity = state.dragVelocity || 0;
      state.pos += state.dragDeltaX || 0;
      state.dragDeltaX = 0;
    } else {
      const shouldPause = Boolean(
        conf.reducedMotion ||
          conf.userPaused ||
          conf.count < 2 ||
          (conf.pauseOnHover && state.hovered)
      );
      const want = shouldPause ? 0 : 1;
      state.factor += (want - state.factor) * (1 - Math.exp(-safeDt * 4));
      state.fling = Math.abs(state.fling) < 4 ? 0 : state.fling * Math.exp(-safeDt * 2.2);
      velocity = directionSign * cruiseSpeed * state.factor + state.fling;
      state.pos += velocity * safeDt;
    }

    if (conf.loop) {
      state.pos = (((state.pos % setWidth) + setWidth) % setWidth) - setWidth;
    } else {
      const minX = -Math.max(0, setWidth - viewWidth);
      state.pos = clamp(state.pos, minX, 0);
    }

    state.velocity = conf.reducedMotion ? 0 : velocity;
    const targetLean = conf.reducedMotion ? 0 : computeTargetLean(state.velocity);
    if (!state.leanSpring) {
      state.leanSpring = { value: 0, velocity: 0, stiffness: 200, damping: 22, mass: 1 };
    }
    state.lean = stepLeanSpring(state.leanSpring, targetLean, safeDt || 0.016);
    state.renderX = Math.round(state.pos * 100) / 100;
    return state;
  }

  /**
   * Öğe sayısına ve ekran genişliğine göre satır düzenini belirler.
   */
  function planRowDistribution(itemCount, { isMobile = false, twoRowThreshold = 8, staticThreshold = 2 } = {}) {
    const n = Math.max(0, Math.floor(Number(itemCount) || 0));
    if (n === 0) return { mode: 'empty', rows: 0 };
    if (n <= staticThreshold) return { mode: 'static', rows: 1 };
    if (!isMobile && n > twoRowThreshold) return { mode: 'dual_belt', rows: 2 };
    return { mode: 'single_belt', rows: 1 };
  }

  /**
   * Veri tasarrufu, zayıf bağlantı (2g/slow-2g), reduced-motion veya gizli sekme durumunda
   * otomatik video oynatmayı kapatır (yalnızca poster görünür).
   */
  function shouldAllowVideoAutoplay({
    reducedMotion = false,
    tabHidden = false,
    sectionVisible = true,
    connection = null,
  } = {}) {
    if (reducedMotion || tabHidden || !sectionVisible) return false;
    if (connection && typeof connection === 'object') {
      if (connection.saveData === true) return false;
      const eff = String(connection.effectiveType || '').toLowerCase();
      if (eff === 'slow-2g' || eff === '2g') return false;
    }
    return true;
  }

  /**
   * Aygıt sınıfı, donanım gücü ve ağ koşullarına göre eşzamanlı oynatma bütçesini hesaplar:
   * - saveData / 2g / slow-2g / reducedMotion / gizli sekme -> 0 (yalnızca poster)
   * - Masaüstü (>=1024px): 6, Tablet (641..1023px): 4, Telefon (<=640px): 3
   * - Düşük donanım (hardwareConcurrency <= 4 veya deviceMemory <= 4): 1 eksik (en az 1)
   */
  function computePlaybackBudget({
    viewportWidth = 1440,
    hardwareConcurrency = 8,
    deviceMemory = 8,
    reducedMotion = false,
    tabHidden = false,
    sectionVisible = true,
    connection = null,
    budgets = null,
  } = {}) {
    if (!shouldAllowVideoAutoplay({ reducedMotion, tabHidden, sectionVisible, connection })) {
      return 0;
    }
    const bCfg = Object.assign({ desktop: 6, tablet: 4, mobile: 3 }, budgets || {});
    const vw = Number(viewportWidth) || 1440;
    let base;
    if (vw >= 1024) base = bCfg.desktop;
    else if (vw > 640) base = bCfg.tablet;
    else base = bCfg.mobile;

    const cores = Number(hardwareConcurrency);
    const mem = Number(deviceMemory);
    const lowPower =
      (Number.isFinite(cores) && cores > 0 && cores <= 4) ||
      (Number.isFinite(mem) && mem > 0 && mem <= 4);

    if (lowPower) {
      return Math.max(1, base - 1);
    }
    return base;
  }

  /**
   * Satırlar arası adil (round-robin + her aktif satıra en az ceil(bütçe/2) garanti)
   * ve histerezisli (al >= 0.2, bırak < 0.05, en az 3 sn tutma) jeton dağıtıcısı.
   *
   * @param {Array} slots - { id, row, visRatio, centerScore, hasToken, tokenAcquiredAt, canAcquire(nowTs) }
   * @param {number} budget
   * @param {number} nowTs
   * @param {object} [opts]
   * @returns {Set<string>} Jeton alması gereken slot kimlikleri
   */
  function allocatePlaybackTokens(slots, budget, nowTs = Date.now(), opts = {}) {
    const chosen = new Set();
    const maxSlots = Math.max(0, Math.floor(Number(budget) || 0));
    if (maxSlots === 0 || !Array.isArray(slots) || slots.length === 0) {
      return chosen;
    }

    const acquireRatio = Number(opts.acquireRatio) || DEFAULT_HYSTERESIS.acquireRatio;
    const releaseRatio = Number(opts.releaseRatio) || DEFAULT_HYSTERESIS.releaseRatio;
    const minHoldMs = Number(opts.minHoldMs) || DEFAULT_HYSTERESIS.minHoldMs;
    const startRowIdx = Number(opts.roundRobinOffset) || 0;

    // 1) Adayları filtrele:
    //    - Zaten jetonu varsa: visRatio >= releaseRatio (0.05) ve poster-only değilse aday kalır
    //    - Jetonu yoksa: visRatio >= acquireRatio (0.2) ve canAcquire(nowTs) ise aday olur
    const byRow = new Map();
    for (const s of slots) {
      if (!s) continue;
      const canPlay = typeof s.canAcquire === 'function' ? s.canAcquire(nowTs) : s.state !== 'poster-only';
      if (!canPlay) continue;

      const vis = Number(s.visRatio) || 0;
      const eligible = s.hasToken ? vis >= releaseRatio : vis >= acquireRatio;
      if (!eligible) continue;

      const rowKey = s.row || 1;
      if (!byRow.has(rowKey)) byRow.set(rowKey, []);
      byRow.get(rowKey).push(s);
    }

    const rowKeys = Array.from(byRow.keys()).sort((a, b) => a - b);
    if (rowKeys.length === 0) return chosen;

    // 2) Her satır içindeki adayları öncelik sırasına diz:
    //    (1) Histerezis kilitli tutulanlar (minHoldMs dolmamış), (2) Mevcut jeton sahipleri,
    //    (3) Görünürlük oranı + ekran merkezine yakınlık puanı
    for (const rk of rowKeys) {
      byRow.get(rk).sort((a, b) => {
        const aHold = Boolean(a.hasToken && nowTs - (Number(a.tokenAcquiredAt) || 0) < minHoldMs);
        const bHold = Boolean(b.hasToken && nowTs - (Number(b.tokenAcquiredAt) || 0) < minHoldMs);
        if (aHold !== bHold) return aHold ? -1 : 1;

        const aHeld = Boolean(a.hasToken);
        const bHeld = Boolean(b.hasToken);
        if (aHeld !== bHeld) return aHeld ? -1 : 1;

        const scoreA = (Number(a.visRatio) || 0) * 1.4 + (Number(a.centerScore) || 0);
        const scoreB = (Number(b.visRatio) || 0) * 1.4 + (Number(b.centerScore) || 0);
        return scoreB - scoreA;
      });
    }

    // 3) Satırlar arası adil dönüşümlü (round-robin) dağıtım:
    //    Her aktif satır en az ceil(budget / rowCount) jetona hak kazanır;
    //    bir satırda yeterli aday yoksa artan bütçe diğer satıra aktarılır.
    const cursors = new Map(rowKeys.map((rk) => [rk, 0]));
    const rotatedRows = rowKeys.map((_, idx) => rowKeys[(idx + startRowIdx) % rowKeys.length]);

    let progress = true;
    while (chosen.size < maxSlots && progress) {
      progress = false;
      for (const rk of rotatedRows) {
        if (chosen.size >= maxSlots) break;
        const list = byRow.get(rk);
        const cur = cursors.get(rk);
        if (cur < list.length) {
          chosen.add(list[cur].id);
          cursors.set(rk, cur + 1);
          progress = true;
        }
      }
    }

    return chosen;
  }

  /**
   * Tek bir video kartının tüm yaşam döngüsünü yöneten tek durum makinesi:
   * Durumlar: 'idle' | 'loading' | 'playing' | 'stalled' | 'poster-only'
   */
  class VideoSlot {
    constructor({ id, el, cardEl, row = 1, isClone = false, src, hysteresis = null, nowFn = null }) {
      this.id = id;
      this.el = el;
      this.cardEl = cardEl || null;
      this.row = row;
      this.isClone = Boolean(isClone);
      this.src = src || (el && el.getAttribute ? el.getAttribute('data-src') : '') || '';
      this.cfg = Object.assign({}, DEFAULT_HYSTERESIS, hysteresis || {});
      this.nowFn = typeof nowFn === 'function' ? nowFn : () => Date.now();

      this.state = 'idle'; // 'idle' | 'loading' | 'playing' | 'stalled' | 'poster-only'
      this.hasToken = false;
      this.tokenAcquiredAt = 0;
      this.visRatio = 0;
      this.centerScore = 0;
      this.nearViewport = false;

      this.consecutiveFailures = 0;
      this.retryAfterTs = 0;
      this.recoveryStep = 0;
      this.lastCurrentTime = -1;
      this.lastProgressAt = 0;
      this.waitingSince = 0;
      this.endedCount = 0;
      this.destroyed = false;

      this._bound = {};
      if (this.el && typeof this.el.addEventListener === 'function') {
        this._bindEvents();
      }
    }

    _applySafeAttributes() {
      const v = this.el;
      if (!v) return;
      v.muted = true;
      v.defaultMuted = true;
      v.playsInline = true;
      v.loop = false; // Manuel 'ended' döngüsü: süresi bilinmeyen WebM'de takılmaz!
      try {
        v.disablePictureInPicture = true;
      } catch (_) {}
      try {
        v.disableRemotePlayback = true;
      } catch (_) {}
      if (typeof v.setAttribute === 'function') {
        v.setAttribute('muted', '');
        v.setAttribute('playsinline', '');
        v.setAttribute('disablepictureinpicture', '');
        v.setAttribute('disableremoteplayback', '');
        if (typeof v.removeAttribute === 'function') {
          v.removeAttribute('loop');
        }
      }
    }

    _ensureSrcAttached(preloadMode = 'metadata') {
      const v = this.el;
      if (!v || !this.src) return;
      this._applySafeAttributes();
      const currentSrc = typeof v.getAttribute === 'function' ? v.getAttribute('src') : v.src;
      if (!currentSrc) {
        if (typeof v.setAttribute === 'function') {
          v.setAttribute('preload', preloadMode);
          v.setAttribute('src', this.src);
        } else {
          v.preload = preloadMode;
          v.src = this.src;
        }
        if (typeof v.load === 'function') {
          try {
            v.load();
          } catch (_) {}
        }
      } else if (preloadMode === 'auto' && v.preload !== 'auto') {
        v.preload = 'auto';
      }
    }

    _bindEvents() {
      const v = this.el;

      this._bound.onPlaying = () => {
        if (this.destroyed) return;
        const now = this.nowFn();
        this.state = 'playing';
        this.consecutiveFailures = 0;
        this.recoveryStep = 0;
        this.waitingSince = 0;
        this.lastProgressAt = now;
        this.lastCurrentTime = Number(v.currentTime) || 0;
        if (this.cardEl && this.cardEl.classList) {
          this.cardEl.classList.add('is-loaded');
        }
      };

      this._bound.onTimeUpdate = () => {
        if (this.destroyed || !this.hasToken) return;
        const ct = Number(v.currentTime) || 0;
        if (Math.abs(ct - this.lastCurrentTime) > 0.005) {
          this.lastCurrentTime = ct;
          this.lastProgressAt = this.nowFn();
          this.waitingSince = 0;
          if (this.state === 'stalled' || this.state === 'loading') {
            this.state = 'playing';
          }
          this.recoveryStep = 0;
          this.consecutiveFailures = 0;
        }
      };

      this._bound.onEnded = () => {
        if (this.destroyed) return;
        this.endedCount += 1;
        if (!this.hasToken) {
          this.state = 'idle';
          return;
        }
        // Manuel döngü: currentTime = 0 + play()
        try {
          v.currentTime = 0;
        } catch (_) {}
        this.lastCurrentTime = 0;
        this.lastProgressAt = this.nowFn();
        this._attemptPlay();
      };

      this._bound.onWaiting = () => {
        if (this.destroyed || !this.hasToken) return;
        if (!this.waitingSince) this.waitingSince = this.nowFn();
      };

      this._bound.onStalled = () => {
        if (this.destroyed || !this.hasToken) return;
        if (!this.waitingSince) this.waitingSince = this.nowFn();
        if (this.state === 'playing' || this.state === 'loading') {
          this.state = 'stalled';
        }
      };

      this._bound.onError = () => {
        if (this.destroyed) return;
        this._recordFailure('MEDIA_ERROR');
      };

      v.addEventListener('playing', this._bound.onPlaying);
      v.addEventListener('timeupdate', this._bound.onTimeUpdate);
      v.addEventListener('ended', this._bound.onEnded);
      v.addEventListener('waiting', this._bound.onWaiting);
      v.addEventListener('stalled', this._bound.onStalled);
      v.addEventListener('error', this._bound.onError);
    }

    /**
     * Kenardan (+200px) yaklaşan kartı ön yükler (oynatmadan metadata hazırlar).
     */
    preloadNear() {
      if (this.destroyed || this.state === 'poster-only') return;
      this.nearViewport = true;
      this._ensureSrcAttached('metadata');
    }

    canAcquire(nowTs = this.nowFn()) {
      if (this.destroyed || !this.src) return false;
      if (this.state === 'poster-only') {
        if (nowTs >= this.retryAfterTs) {
          // 30 sn bekleme doldu -> yeniden denemeye aç
          this.state = 'idle';
          this.consecutiveFailures = 0;
          this.recoveryStep = 0;
          this.retryAfterTs = 0;
          return true;
        }
        return false;
      }
      return true;
    }

    grantToken(nowTs = this.nowFn()) {
      if (this.destroyed || !this.canAcquire(nowTs)) return;
      if (!this.hasToken) {
        this.hasToken = true;
        this.tokenAcquiredAt = nowTs;
        this.lastProgressAt = nowTs;
        this.lastCurrentTime = Number(this.el && this.el.currentTime) || 0;
        this.waitingSince = 0;
        this.recoveryStep = 0;
      }
      if (this.state === 'idle') {
        this.state = 'loading';
      }
      this._ensureSrcAttached('auto');
      this._attemptPlay();
    }

    revokeToken() {
      if (!this.hasToken && this.state === 'idle') return;
      this.hasToken = false;
      this.waitingSince = 0;
      this.recoveryStep = 0;
      if (this.state !== 'poster-only') {
        this.state = 'idle';
      }
      if (this.el && typeof this.el.pause === 'function') {
        try {
          this.el.pause();
        } catch (_) {}
      }
    }

    _attemptPlay() {
      if (this.destroyed || !this.hasToken || !this.el || typeof this.el.play !== 'function') return;
      this._applySafeAttributes();
      let promise;
      try {
        promise = this.el.play();
      } catch (err) {
        this._handlePlayReject(err);
        return;
      }
      if (promise && typeof promise.then === 'function') {
        promise
          .then(() => {
            if (this.destroyed || !this.hasToken) {
              try {
                this.el.pause();
              } catch (_) {}
              return;
            }
            this.state = 'playing';
            this.lastProgressAt = this.nowFn();
          })
          .catch((err) => {
            this._handlePlayReject(err);
          });
      } else {
        this.state = 'playing';
      }
    }

    _handlePlayReject(err) {
      if (this.destroyed || !this.hasToken) return;
      const errName = err && err.name ? String(err.name) : '';
      // Hızlı kaynak geçişinde tarayıcı AbortError atabilir; bir sonraki bekçi adımında toparlanır
      if (errName === 'AbortError') {
        this.state = 'loading';
        return;
      }
      this._recordFailure(errName || 'PLAY_REJECTED');
    }

    _recordFailure() {
      const now = this.nowFn();
      this.consecutiveFailures += 1;
      if (this.consecutiveFailures >= this.cfg.maxFailures) {
        this.dropToPosterOnly(now);
      } else {
        this.state = 'stalled';
      }
    }

    dropToPosterOnly(nowTs = this.nowFn()) {
      this.hasToken = false;
      this.state = 'poster-only';
      this.retryAfterTs = nowTs + this.cfg.retryCooldownMs;
      this.waitingSince = 0;
      this.recoveryStep = 0;
      if (this.el && typeof this.el.pause === 'function') {
        try {
          this.el.pause();
        } catch (_) {}
      }
    }

    /**
     * 1.5 sn'de bir çalışan takılma bekçisi (watchdog):
     * - Jetonlu video 2 sn boyunca currentTime ilerletmediyse (veya waiting/stalled sürüyorsa):
     *   Adım 1: seek(0.01) + play()
     *   Adım 2: load() + play()
     *   Adım 3: poster-only (30 sn sonra yeniden dene)
     */
    checkWatchdog(nowTs = this.nowFn()) {
      if (this.destroyed) return 'destroyed';
      if (this.state === 'poster-only') {
        if (nowTs >= this.retryAfterTs) {
          this.state = 'idle';
          this.consecutiveFailures = 0;
          this.recoveryStep = 0;
          this.retryAfterTs = 0;
          return 'cooldown_expired';
        }
        return 'poster-only';
      }
      if (!this.hasToken) return 'idle';

      const v = this.el;
      if (!v) return 'idle';

      const ct = Number(v.currentTime) || 0;
      if (!v.paused && Math.abs(ct - this.lastCurrentTime) > 0.005) {
        this.lastCurrentTime = ct;
        this.lastProgressAt = nowTs;
        this.waitingSince = 0;
        this.recoveryStep = 0;
        this.consecutiveFailures = 0;
        this.state = 'playing';
        return 'advancing';
      }

      // Video sona ulaşıp 'ended' kaçırdıysa hemen başa sar
      const dur = Number(v.duration);
      if (v.ended || (Number.isFinite(dur) && dur > 0.2 && ct >= dur - 0.05)) {
        this.endedCount += 1;
        try {
          v.currentTime = 0;
        } catch (_) {}
        this.lastCurrentTime = 0;
        this.lastProgressAt = nowTs;
        this._attemptPlay();
        return 'loop_restarted';
      }

      const frozenFor = nowTs - (this.lastProgressAt || this.tokenAcquiredAt || nowTs);
      const waitingFor = this.waitingSince ? nowTs - this.waitingSince : 0;
      if (frozenFor < this.cfg.stallThresholdMs && waitingFor < this.cfg.stallThresholdMs) {
        return 'ok';
      }

      this.state = 'stalled';
      this.recoveryStep += 1;

      if (this.recoveryStep === 1) {
        // Adım 1: hafif seek(0.01) + play() (yeni seek noktasını baz al ki ilerlemeden 'advancing' sanmasın!)
        try {
          v.currentTime = ct < 0.05 ? 0.01 : Math.max(0.01, ct - 0.01);
        } catch (_) {}
        this.lastCurrentTime = Number(v.currentTime) || 0;
        this.lastProgressAt = nowTs;
        this.waitingSince = 0;
        this._attemptPlay();
        return 'recover_seek';
      }

      if (this.recoveryStep === 2) {
        // Adım 2: load() + play()
        try {
          if (typeof v.load === 'function') v.load();
        } catch (_) {}
        this.lastCurrentTime = Number(v.currentTime) || 0;
        this.lastProgressAt = nowTs;
        this.waitingSince = 0;
        this._attemptPlay();
        return 'recover_load';
      }

      // Adım 3: poster-only'ye düş ve 30 sn sonra tekrar dene
      this.dropToPosterOnly(nowTs);
      return 'fallback_poster';
    }

    getDebugInfo() {
      const v = this.el;
      return {
        id: this.id,
        row: this.row,
        isClone: this.isClone,
        visRatio: Math.round((Number(this.visRatio) || 0) * 1000) / 1000,
        centerScore: Math.round((Number(this.centerScore) || 0) * 1000) / 1000,
        hasToken: this.hasToken,
        state: this.state,
        readyState: v ? v.readyState : -1,
        networkState: v ? v.networkState : -1,
        paused: v ? Boolean(v.paused) : true,
        currentTime: v ? Math.round((Number(v.currentTime) || 0) * 1000) / 1000 : 0,
        endedCount: this.endedCount,
        failures: this.consecutiveFailures,
        recoveryStep: this.recoveryStep,
      };
    }

    destroy() {
      this.destroyed = true;
      this.revokeToken();
      const v = this.el;
      if (v && typeof v.removeEventListener === 'function' && this._bound.onPlaying) {
        v.removeEventListener('playing', this._bound.onPlaying);
        v.removeEventListener('timeupdate', this._bound.onTimeUpdate);
        v.removeEventListener('ended', this._bound.onEnded);
        v.removeEventListener('waiting', this._bound.onWaiting);
        v.removeEventListener('stalled', this._bound.onStalled);
        v.removeEventListener('error', this._bound.onError);
      }
    }
  }

  /**
   * Geriye dönük uyumluluk için eski havuz yardımcısı (yeni motor allocatePlaybackTokens + VideoSlot kullanır).
   */
  function createVideoPlayPool({ maxPlaying = 6 } = {}) {
    const visibleOrder = new Set();
    const playingSet = new Set();

    function sync(allowed) {
      if (!allowed) {
        for (const v of Array.from(playingSet)) {
          if (typeof v.pause === 'function') v.pause();
          playingSet.delete(v);
        }
        return Array.from(playingSet);
      }
      for (const v of Array.from(playingSet)) {
        if (!visibleOrder.has(v)) {
          if (typeof v.pause === 'function') v.pause();
          playingSet.delete(v);
        }
      }
      for (const v of visibleOrder) {
        if (playingSet.size >= maxPlaying) break;
        if (!playingSet.has(v)) {
          if (typeof v.startPlay === 'function') v.startPlay();
          else if (typeof v.play === 'function') {
            try {
              const p = v.play();
              if (p && typeof p.catch === 'function') p.catch(() => {});
            } catch (_) {}
          }
          playingSet.add(v);
        }
      }
      return Array.from(playingSet);
    }

    return {
      setVisible(videoEntry, isVisible, allowed = true) {
        if (!videoEntry) return;
        if (isVisible) visibleOrder.add(videoEntry);
        else visibleOrder.delete(videoEntry);
        return sync(allowed);
      },
      sync,
      getPlayingCount: () => playingSet.size,
      getPlaying: () => Array.from(playingSet),
    };
  }

  function readPausedFromSession(storageObj) {
    try {
      const s = storageObj || (typeof sessionStorage !== 'undefined' ? sessionStorage : null);
      return Boolean(s && s.getItem(PAUSE_SESSION_KEY) === '1');
    } catch (_) {
      return false;
    }
  }

  function writePausedToSession(paused, storageObj) {
    try {
      const s = storageObj || (typeof sessionStorage !== 'undefined' ? sessionStorage : null);
      if (s) {
        if (paused) s.setItem(PAUSE_SESSION_KEY, '1');
        else if (typeof s.removeItem === 'function') s.removeItem(PAUSE_SESSION_KEY);
        else s.setItem(PAUSE_SESSION_KEY, '0');
      }
    } catch (_) {}
  }

  function readCurrentTranslateX(el) {
    if (!el || typeof getComputedStyle !== 'function') return 0;
    try {
      const tr = getComputedStyle(el).transform;
      if (!tr || tr === 'none') return 0;
      if (typeof DOMMatrixReadOnly === 'function') {
        const m = new DOMMatrixReadOnly(tr);
        return Number.isFinite(m.m41) ? m.m41 : 0;
      }
      const m2 = tr.match(/matrix\(([^)]+)\)/);
      if (m2) {
        const parts = m2[1].split(',').map((s) => Number(s.trim()));
        return Number.isFinite(parts[4]) ? parts[4] : 0;
      }
    } catch (_) {}
    return 0;
  }

  // ============================================================================
  // BÖLÜM BAŞLATICI (WAAPI Compositor Kemer + Adil VideoSlot Planlayıcı + Lightbox)
  // ============================================================================
  function initSection(sectionEl) {
    if (!sectionEl || sectionEl.dataset.memoriesInitialized === 'true') return null;
    sectionEl.dataset.memoriesInitialized = 'true';

    const bootScript = sectionEl.querySelector('[data-memories-bootstrap="true"]');
    let boot = { items: [], config: {}, i18n: {}, debug: false };
    if (bootScript) {
      try {
        boot = JSON.parse(bootScript.textContent || '{}');
      } catch (_) {}
    }

    const items = Array.isArray(boot.items) ? boot.items : [];
    const cfg = Object.assign(
      {
        budgets: { desktop: 6, tablet: 4, mobile: 3 },
        hysteresis: DEFAULT_HYSTERESIS,
        dragClickThresholdPx: 6,
      },
      boot.config || {}
    );
    const hysteresis = Object.assign({}, DEFAULT_HYSTERESIS, cfg.hysteresis || {});
    const i18n = boot.i18n || {};
    const debugEnabled = Boolean(boot.debug);

    const rmQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    const isReducedMotion = () => Boolean(rmQuery && rmQuery.matches);

    let userPaused = readPausedFromSession();
    let sectionVisible = true;
    let tabHidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    let lightboxOpen = false;
    let roundRobinTick = 0;

    const pauseBtn = sectionEl.querySelector('[data-memories-pause-toggle="true"]');
    const updatePauseBtnUi = () => {
      if (!pauseBtn) return;
      const pauseIcon = pauseBtn.querySelector('.memories-icon-pause');
      const playIcon = pauseBtn.querySelector('.memories-icon-play');
      pauseBtn.setAttribute('aria-pressed', userPaused ? 'true' : 'false');
      const label = userPaused
        ? i18n.playAria || 'Hareketi devam ettir'
        : i18n.pauseAria || 'Hareketi durdur';
      pauseBtn.setAttribute('aria-label', label);
      pauseBtn.setAttribute('title', label);
      if (pauseIcon) pauseIcon.hidden = userPaused;
      if (playIcon) playIcon.hidden = !userPaused;
      sectionEl.classList.toggle('is-user-paused', userPaused);
    };
    updatePauseBtnUi();

    if (pauseBtn) {
      pauseBtn.addEventListener('click', () => {
        userPaused = !userPaused;
        writePausedToSession(userPaused);
        updatePauseBtnUi();
        syncBeltMotion();
        runSchedulerBatch();
      });
    }

    // Görseller yüklenince shimmer iskeletini kaldır
    sectionEl.querySelectorAll('.memories-card').forEach((card) => {
      const media = card.querySelector('.memories-media');
      if (!media) return;
      if (media.tagName === 'IMG') {
        if (media.complete && media.naturalWidth > 0) {
          card.classList.add('is-loaded');
        } else {
          media.addEventListener('load', () => card.classList.add('is-loaded'), { once: true });
          media.addEventListener('error', () => card.classList.add('is-loaded'), { once: true });
        }
      } else {
        card.classList.add('is-loaded');
      }
    });

    function canPlayVideoSrc(videoEl, src) {
      if (!videoEl || typeof videoEl.canPlayType !== 'function' || !src) return false;
      const lower = String(src).toLowerCase();
      if (lower.endsWith('.webm')) return videoEl.canPlayType('video/webm') !== '';
      if (lower.endsWith('.mp4')) return videoEl.canPlayType('video/mp4') !== '';
      return true;
    }

    // TÜM video kartları için (orijinal VE kopya!) VideoSlot oluştur — kopyalar artık poster'da donmaz!
    const slots = [];
    const slotByEl = new Map();
    let slotCounter = 0;

    sectionEl.querySelectorAll('.memories-card video.memories-media').forEach((videoEl) => {
      const cardEl = videoEl.closest('.memories-card');
      const shellEl = videoEl.closest('[data-memories-row]');
      const src = videoEl.getAttribute('data-src');
      if (!src || !canPlayVideoSrc(videoEl, src)) return;

      slotCounter += 1;
      const rowId = shellEl ? Number(shellEl.getAttribute('data-memories-row')) || 1 : 1;
      const isClone = Boolean(cardEl && cardEl.getAttribute('data-clone') === 'true');
      const slotId = `slot-${rowId}-${slotCounter}`;
      videoEl.setAttribute('data-slot-id', slotId);

      const slot = new VideoSlot({
        id: slotId,
        el: videoEl,
        cardEl,
        row: rowId,
        isClone,
        src,
        hysteresis,
      });
      slot.shellEl = shellEl;
      slots.push(slot);
      slotByEl.set(videoEl, slot);
    });

    function getCurrentBudget() {
      const nav = typeof navigator !== 'undefined' ? navigator : {};
      return computePlaybackBudget({
        viewportWidth: typeof window !== 'undefined' ? window.innerWidth : 1440,
        hardwareConcurrency: nav.hardwareConcurrency,
        deviceMemory: nav.deviceMemory,
        reducedMotion: isReducedMotion(),
        tabHidden,
        sectionVisible: sectionVisible && !lightboxOpen,
        connection: nav.connection || null,
        budgets: cfg.budgets,
      });
    }

    // IntersectionObserver: kenardan +200px önden ön yükleme tetikler (play/pause burada çağrılmaz!)
    let preloaderIo = null;
    if (typeof IntersectionObserver === 'function' && slots.length > 0) {
      preloaderIo = new IntersectionObserver(
        (entries) => {
          const budget = getCurrentBudget();
          if (budget <= 0) return;
          for (const ioEntry of entries) {
            const slot = slotByEl.get(ioEntry.target);
            if (!slot) continue;
            if (ioEntry.isIntersecting) {
              if (!slot.shellEl || slot.shellEl.offsetParent !== null) {
                slot.preloadNear();
              }
            }
          }
        },
        {
          threshold: IO_THRESHOLDS,
          rootMargin: `0px ${hysteresis.rootMarginX || '200px'} 0px ${hysteresis.rootMarginX || '200px'}`,
        }
      );
      slots.forEach((s) => preloaderIo.observe(s.el));
    }

    /**
     * 200 ms'de bir toplu çalışan görünürlük ölçümü ve adil satırlar arası jeton dağıtıcı.
     */
    function runSchedulerBatch() {
      if (slots.length === 0) return;
      const now = Date.now();
      const budget = getCurrentBudget();

      if (budget <= 0) {
        for (const s of slots) {
          s.visRatio = 0;
          s.centerScore = 0;
          s.revokeToken();
        }
        return;
      }

      const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 900;

      // Görünür satır dikdörtgenlerini 1 kez oku (layout thrash önleme)
      const shellRectCache = new Map();
      for (const s of slots) {
        const sh = s.shellEl;
        if (!sh) continue;
        if (!shellRectCache.has(sh)) {
          if (sh.offsetParent === null) {
            shellRectCache.set(sh, null);
          } else {
            shellRectCache.set(sh, sh.getBoundingClientRect());
          }
        }
      }

      const activeSlots = [];
      for (const s of slots) {
        const shRect = s.shellEl ? shellRectCache.get(s.shellEl) : { left: 0, right: vw, top: 0, bottom: vh, width: vw };
        if (!shRect) {
          // Gizli mobil/masaüstü sırası
          s.visRatio = 0;
          s.centerScore = 0;
          s.revokeToken();
          continue;
        }
        const cr = (s.cardEl || s.el).getBoundingClientRect();
        if (cr.width <= 0 || cr.height <= 0) {
          s.visRatio = 0;
          s.centerScore = 0;
          continue;
        }
        const visLeft = Math.max(cr.left, shRect.left, 0);
        const visRight = Math.min(cr.right, shRect.right, vw);
        const visTop = Math.max(cr.top, shRect.top, 0);
        const visBottom = Math.min(cr.bottom, shRect.bottom, vh);
        const ix = Math.max(0, visRight - visLeft);
        const iy = Math.max(0, visBottom - visTop);
        s.visRatio = (ix * iy) / (cr.width * cr.height);

        const viewCenterX = (Math.max(shRect.left, 0) + Math.min(shRect.right, vw)) * 0.5;
        const cardCenterX = cr.left + cr.width * 0.5;
        const halfSpan = Math.max(1, (Math.min(shRect.right, vw) - Math.max(shRect.left, 0)) * 0.5);
        s.centerScore = clamp(1 - Math.abs(cardCenterX - viewCenterX) / halfSpan, 0, 1);

        // +200px kenar ön yükleme yedek kontrolü
        if (cr.right >= shRect.left - 200 && cr.left <= shRect.right + 200) {
          s.preloadNear();
        }
        activeSlots.push(s);
      }

      const chosenIds = allocatePlaybackTokens(activeSlots, budget, now, {
        acquireRatio: hysteresis.acquireRatio,
        releaseRatio: hysteresis.releaseRatio,
        minHoldMs: hysteresis.minHoldMs,
        roundRobinOffset: roundRobinTick % 2,
      });
      roundRobinTick += 1;

      // Önce jetonu kaybetmişleri durdur, sonra yeni kazananları başlat (bütçeyi anlık bile aşma)
      for (const s of activeSlots) {
        if (!chosenIds.has(s.id) && s.hasToken) {
          s.revokeToken();
        }
      }
      for (const s of activeSlots) {
        if (chosenIds.has(s.id)) {
          s.grantToken(now);
        }
      }
    }

    function runWatchdogSweep() {
      if (slots.length === 0 || !sectionVisible || tabHidden || lightboxOpen) return;
      const now = Date.now();
      let needReschedule = false;
      for (const s of slots) {
        const res = s.checkWatchdog(now);
        if (res === 'fallback_poster' || res === 'cooldown_expired') {
          needReschedule = true;
        }
      }
      if (needReschedule) runSchedulerBatch();
    }

    const batchTimer = setInterval(runSchedulerBatch, hysteresis.batchIntervalMs || 200);
    const watchdogTimer = setInterval(runWatchdogSweep, hysteresis.watchdogIntervalMs || 1500);

    // ========================================================================
    // LIGHTBOX (Büyütülmüş Görüntüleyici + NexusSpring + Odak Tuzağı)
    // ========================================================================
    const lbEl = sectionEl.querySelector('[data-memories-lightbox="true"]');
    const lbCard = sectionEl.querySelector('[data-memories-lb-card="true"]');
    const lbMediaWrap = sectionEl.querySelector('[data-memories-lb-media="true"]');
    const lbCloseBtn = sectionEl.querySelector('[data-memories-lb-close="true"]');
    const lbPrevBtn = sectionEl.querySelector('[data-memories-lb-prev="true"]');
    const lbNextBtn = sectionEl.querySelector('[data-memories-lb-next="true"]');
    const lbMuteBtn = sectionEl.querySelector('[data-memories-lb-mute="true"]');

    let lbIndex = 0;
    let lbActiveVideo = null;
    let lbPrevFocus = null;
    let lbSpringCtrl = null;

    function updateLightboxMuteUi(muted) {
      if (!lbMuteBtn) return;
      const mutedSvg = lbMuteBtn.querySelector('.memories-lb-muted-svg');
      const soundSvg = lbMuteBtn.querySelector('.memories-lb-sound-svg');
      const label = muted
        ? i18n.lightboxUnmuteAria || 'Sesi aç'
        : i18n.lightboxMuteAria || 'Sesi kapat';
      lbMuteBtn.setAttribute('aria-label', label);
      lbMuteBtn.setAttribute('title', label);
      if (mutedSvg) mutedSvg.hidden = !muted;
      if (soundSvg) soundSvg.hidden = muted;
    }

    function renderLightboxItem(index) {
      if (!lbMediaWrap || items.length === 0) return;
      lbIndex = ((index % items.length) + items.length) % items.length;
      const item = items[lbIndex];
      if (!item) return;

      if (lbActiveVideo) {
        try {
          lbActiveVideo.pause();
          lbActiveVideo.removeAttribute('src');
        } catch (_) {}
        lbActiveVideo = null;
      }
      lbMediaWrap.replaceChildren();

      const ariaDesc = (i18n.cardAriaTemplate || 'Piyade World topluluğundan bir anı #{index}').replace(
        '{index}',
        String(lbIndex + 1)
      );

      if (item.type === 'video') {
        const vid = document.createElement('video');
        vid.className = 'memories-lb-media';
        vid.src = item.src;
        if (item.poster) vid.poster = item.poster;
        vid.muted = true;
        vid.defaultMuted = true;
        vid.playsInline = true;
        vid.disablePictureInPicture = true;
        vid.disableRemotePlayback = true;
        vid.autoplay = true;
        vid.addEventListener('ended', () => {
          try {
            vid.currentTime = 0;
            const rp = vid.play();
            if (rp && typeof rp.catch === 'function') rp.catch(() => {});
          } catch (_) {}
        });
        vid.setAttribute('aria-label', ariaDesc);
        lbMediaWrap.appendChild(vid);
        lbActiveVideo = vid;
        if (lbMuteBtn) {
          lbMuteBtn.hidden = false;
          updateLightboxMuteUi(true);
        }
        const p = vid.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } else {
        const img = document.createElement('img');
        img.className = 'memories-lb-media';
        img.src = item.src;
        img.alt = ariaDesc;
        img.decoding = 'async';
        lbMediaWrap.appendChild(img);
        if (lbMuteBtn) lbMuteBtn.hidden = true;
      }

      if (lbPrevBtn) lbPrevBtn.hidden = items.length <= 1;
      if (lbNextBtn) lbNextBtn.hidden = items.length <= 1;
    }

    function openLightbox(index, triggerEl) {
      if (!lbEl || items.length === 0) return;
      lbPrevFocus = triggerEl || document.activeElement;
      lightboxOpen = true;
      syncBeltMotion();
      runSchedulerBatch();

      renderLightboxItem(index);
      lbEl.hidden = false;
      lbEl.setAttribute('aria-hidden', 'false');
      document.body.classList.add('memories-lightbox-open');

      if (lbSpringCtrl && typeof lbSpringCtrl.cancel === 'function') lbSpringCtrl.cancel();
      if (lbCard && window.NexusSpring && !isReducedMotion()) {
        lbCard.style.opacity = '0';
        lbCard.style.transform = 'scale(0.92) translateY(14px)';
        lbSpringCtrl = window.NexusSpring.animate({
          from: 0,
          to: 1,
          stiffness: 320,
          damping: 24,
          mass: 0.85,
          onUpdate(v) {
            const op = clamp(v, 0, 1);
            const sc = 0.92 + 0.08 * v;
            const ty = (1 - v) * 14;
            lbCard.style.opacity = op.toFixed(3);
            lbCard.style.transform = `scale(${sc.toFixed(4)}) translateY(${ty.toFixed(2)}px)`;
          },
          onComplete() {
            lbCard.style.opacity = '1';
            lbCard.style.transform = 'none';
          },
        });
      } else if (lbCard) {
        lbCard.style.opacity = '1';
        lbCard.style.transform = 'none';
      }

      if (lbCloseBtn && typeof lbCloseBtn.focus === 'function') {
        setTimeout(() => lbCloseBtn.focus(), 20);
      }
    }

    function closeLightbox() {
      if (!lbEl || !lightboxOpen) return;
      lightboxOpen = false;
      if (lbSpringCtrl && typeof lbSpringCtrl.cancel === 'function') lbSpringCtrl.cancel();
      if (lbActiveVideo) {
        try {
          lbActiveVideo.pause();
          lbActiveVideo.removeAttribute('src');
        } catch (_) {}
        lbActiveVideo = null;
      }
      lbEl.hidden = true;
      lbEl.setAttribute('aria-hidden', 'true');
      document.body.classList.remove('memories-lightbox-open');
      syncBeltMotion();
      runSchedulerBatch();
      if (lbPrevFocus && typeof lbPrevFocus.focus === 'function') {
        try {
          lbPrevFocus.focus();
        } catch (_) {}
      }
    }

    const onDocKeyDown = (ev) => {
      if (!lightboxOpen) return;
      if (ev.key === 'Escape') {
        ev.preventDefault();
        closeLightbox();
      } else if (ev.key === 'ArrowLeft' && items.length > 1) {
        ev.preventDefault();
        renderLightboxItem(lbIndex - 1);
      } else if (ev.key === 'ArrowRight' && items.length > 1) {
        ev.preventDefault();
        renderLightboxItem(lbIndex + 1);
      } else if (ev.key === 'Tab') {
        const focusables = [lbCloseBtn, lbPrevBtn, lbNextBtn, lbMuteBtn].filter((b) => b && !b.hidden);
        if (focusables.length > 0) {
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (ev.shiftKey && document.activeElement === first) {
            ev.preventDefault();
            last.focus();
          } else if (!ev.shiftKey && document.activeElement === last) {
            ev.preventDefault();
            first.focus();
          }
        }
      }
    };

    if (lbEl) {
      lbEl.addEventListener('click', (ev) => {
        if (ev.target === lbEl) closeLightbox();
      });
      if (lbCloseBtn) lbCloseBtn.addEventListener('click', closeLightbox);
      if (lbPrevBtn) lbPrevBtn.addEventListener('click', () => renderLightboxItem(lbIndex - 1));
      if (lbNextBtn) lbNextBtn.addEventListener('click', () => renderLightboxItem(lbIndex + 1));
      if (lbMuteBtn) {
        lbMuteBtn.addEventListener('click', () => {
          if (!lbActiveVideo) return;
          lbActiveVideo.muted = !lbActiveVideo.muted;
          updateLightboxMuteUi(lbActiveVideo.muted);
        });
      }
      document.addEventListener('keydown', onDocKeyDown);
    }

    // Statik kartlar (1-2 öğe) için tıklama/klavye ile Lightbox açma
    sectionEl.querySelectorAll('.memories-static-row .memories-card').forEach((card) => {
      const idx = Number(card.getAttribute('data-memory-index')) || 0;
      card.addEventListener('click', () => openLightbox(idx, card));
      card.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          openLightbox(idx, card);
        }
      });
    });

    // ========================================================================
    // KEMER ANİMASYONU: SABİT AKIŞTA WAAPI (COMPOSITOR), ETKİLEŞİMDE JS FİZİK
    // ========================================================================
    const supportsWaapi =
      typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function';
    const belts = [];
    let rafId = null;
    let lastTs = 0;

    function startWaapiCruise(b) {
      if (!supportsWaapi || b.waapiAnim || b.shellEl.offsetParent === null) return false;
      const setW = b.state.setWidth;
      if (!setW || setW <= 0) return false;
      const speedPx = SPEEDS[b.speed] || SPEEDS.normal;
      const durationMs = Math.max(1000, (setW / speedPx) * 1000);
      const fromX = b.direction === 'right' ? -setW : 0;
      const toX = b.direction === 'right' ? 0 : -setW;

      const anim = b.track.animate(
        [{ transform: `translate3d(${fromX}px, 0, 0)` }, { transform: `translate3d(${toX}px, 0, 0)` }],
        {
          duration: durationMs,
          iterations: Infinity,
          easing: 'linear',
        }
      );

      // Mevcut konumdan sıçramasız devam et
      const curPos = clamp(b.state.pos, -setW, 0);
      const frac = b.direction === 'right' ? clamp((curPos + setW) / setW, 0, 0.9999) : clamp(-curPos / setW, 0, 0.9999);
      try {
        anim.currentTime = frac * durationMs;
      } catch (_) {}

      b.track.style.transform = '';
      b.waapiAnim = anim;
      b.mode = 'waapi';
      return true;
    }

    function detachWaapiToJs(b) {
      if (b.waapiAnim) {
        const curX = readCurrentTranslateX(b.track);
        b.state.pos = curX;
        b.state.renderX = Math.round(curX * 100) / 100;
        b.state.started = true;
        b.state.factor = 1;
        try {
          b.waapiAnim.cancel();
        } catch (_) {}
        b.waapiAnim = null;
        b.track.style.transform = `translate3d(${b.state.renderX}px, 0, 0)`;
      }
      b.mode = 'js';
      ensureJsLoopRunning();
    }

    function stopWaapi(b, freezePos = true) {
      if (!b.waapiAnim) return;
      if (freezePos) {
        const curX = readCurrentTranslateX(b.track);
        b.state.pos = curX;
        b.state.renderX = Math.round(curX * 100) / 100;
      }
      try {
        b.waapiAnim.cancel();
      } catch (_) {}
      b.waapiAnim = null;
      if (freezePos && !isReducedMotion()) {
        b.track.style.transform = `translate3d(${b.state.renderX}px, 0, 0)`;
      }
      b.mode = 'paused';
    }

    function canRunMotionNow() {
      return Boolean(belts.length > 0 && !isReducedMotion() && sectionVisible && !tabHidden && !userPaused && !lightboxOpen);
    }

    function syncBeltMotion() {
      const reduced = isReducedMotion();
      sectionEl.classList.toggle('is-reduced-motion', reduced);

      if (reduced) {
        stopJsLoop();
        belts.forEach((b) => {
          stopWaapi(b, false);
          b.track.style.transform = 'none';
        });
        return;
      }

      if (!canRunMotionNow()) {
        stopJsLoop();
        belts.forEach((b) => {
          if (b.waapiAnim) {
            try {
              b.waapiAnim.pause();
            } catch (_) {}
          }
        });
        return;
      }

      let needJsLoop = false;
      belts.forEach((b) => {
        if (b.shellEl.offsetParent === null) {
          stopWaapi(b, false);
          return;
        }
        if (b.state.setWidth <= 0) {
          b.state.setWidth = b.track.scrollWidth / 2;
          b.state.viewWidth = b.viewport.clientWidth;
        }
        if (!b.state.started) {
          b.state.started = true;
          b.state.pos = b.direction === 'right' ? -b.state.setWidth : 0;
        }

        const interacting =
          b.state.hovered ||
          b.state.dragging ||
          Math.abs(b.state.fling) > 4 ||
          Math.abs(b.state.lean) > 0.02 ||
          b.state.factor < 0.99;

        if (!interacting && supportsWaapi) {
          if (b.waapiAnim) {
            try {
              b.waapiAnim.play();
            } catch (_) {}
          } else {
            startWaapiCruise(b);
          }
        } else {
          if (b.waapiAnim) detachWaapiToJs(b);
          b.mode = 'js';
          needJsLoop = true;
        }
      });

      if (needJsLoop) ensureJsLoopRunning();
      else stopJsLoop();
    }

    function jsTick(now) {
      if (!sectionVisible || tabHidden || isReducedMotion() || userPaused || lightboxOpen) {
        rafId = null;
        lastTs = 0;
        return;
      }

      const dt = lastTs ? Math.min(0.05, (now - lastTs) / 1000) : 0.016;
      lastTs = now;

      let anyNeedsJs = false;

      for (let i = 0; i < belts.length; i += 1) {
        const b = belts[i];
        if (b.shellEl.offsetParent === null || b.mode === 'waapi') continue;
        if (b.state.setWidth <= 0) {
          b.state.setWidth = b.track.scrollWidth / 2;
          b.state.viewWidth = b.viewport.clientWidth;
        }

        stepBeltTick(b.state, dt, {
          direction: b.direction,
          speed: b.speed,
          pauseOnHover: true,
          loop: true,
          reducedMotion: false,
          userPaused: userPaused || lightboxOpen,
          count: items.length,
        });
        b.track.style.transform = `translate3d(${b.state.renderX}px, 0, 0) skewX(${b.state.lean.toFixed(3)}deg)`;

        const settled =
          !b.state.hovered &&
          !b.state.dragging &&
          Math.abs(b.state.fling) < 4 &&
          Math.abs(b.state.lean) < 0.02 &&
          b.state.factor > 0.985;

        if (settled && supportsWaapi) {
          startWaapiCruise(b);
        } else {
          anyNeedsJs = true;
        }
      }

      if (anyNeedsJs) {
        rafId = requestAnimationFrame(jsTick);
      } else {
        rafId = null;
        lastTs = 0;
      }
    }

    function ensureJsLoopRunning() {
      if (!canRunMotionNow()) return;
      if (rafId === null && typeof requestAnimationFrame === 'function') {
        lastTs = 0;
        rafId = requestAnimationFrame(jsTick);
      }
    }

    function stopJsLoop() {
      if (rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      lastTs = 0;
    }

    const resizeObservers = [];
    sectionEl.querySelectorAll('[data-memories-belt="true"]').forEach((shellEl) => {
      const viewport = shellEl.querySelector('.memories-belt-viewport');
      const track = shellEl.querySelector('.memories-belt-track');
      if (!viewport || !track) return;

      const direction = shellEl.getAttribute('data-direction') === 'right' ? 'right' : 'left';
      const speed = shellEl.getAttribute('data-speed') || 'normal';

      const state = {
        setWidth: 0,
        viewWidth: 0,
        started: false,
        pos: 0,
        renderX: 0,
        factor: 1,
        fling: 0,
        velocity: 0,
        lean: 0,
        leanSpring: { value: 0, velocity: 0, stiffness: 200, damping: 22, mass: 1 },
        hovered: false,
        dragging: false,
        dragDeltaX: 0,
        dragVelocity: 0,
      };

      const belt = { shellEl, viewport, track, state, direction, speed, waapiAnim: null, mode: 'idle' };

      const measure = () => {
        const nextW = track.scrollWidth / 2;
        const changed = Math.abs(nextW - state.setWidth) > 2;
        state.setWidth = nextW;
        state.viewWidth = viewport.clientWidth;
        if (changed && belt.waapiAnim) {
          stopWaapi(belt, true);
          syncBeltMotion();
        }
      };
      measure();

      if (typeof ResizeObserver === 'function') {
        const ro = new ResizeObserver(measure);
        ro.observe(viewport);
        ro.observe(track);
        resizeObservers.push(ro);
      }

      // Hover & Focus -> compositor'dan JS fiziğine yumuşak devir
      shellEl.addEventListener('pointerenter', (ev) => {
        if (ev.pointerType === 'mouse') {
          state.hovered = true;
          detachWaapiToJs(belt);
        }
      });
      shellEl.addEventListener('pointerleave', () => {
        state.hovered = false;
        if (canRunMotionNow()) ensureJsLoopRunning();
      });
      shellEl.addEventListener('focusin', () => {
        state.hovered = true;
        detachWaapiToJs(belt);
      });
      shellEl.addEventListener('focusout', (ev) => {
        if (!shellEl.contains(ev.relatedTarget)) {
          state.hovered = false;
          if (canRunMotionNow()) ensureJsLoopRunning();
        }
      });

      // İşaretçi sürükle & fırlat + 6px sürükleme/tıklama ayrımı
      let dragSession = null;
      let suppressNextClick = false;
      const threshold = cfg.dragClickThresholdPx || 6;

      viewport.addEventListener('pointerdown', (ev) => {
        if (isReducedMotion()) return;
        if (ev.pointerType === 'mouse' && ev.button !== 0) return;
        dragSession = {
          originX: ev.clientX,
          lastX: ev.clientX,
          t: ev.timeStamp || performance.now(),
          v: 0,
          live: false,
          id: ev.pointerId,
        };
      });

      viewport.addEventListener('pointermove', (ev) => {
        if (!dragSession || dragSession.id !== ev.pointerId) return;
        const totalDx = ev.clientX - dragSession.originX;
        if (!dragSession.live) {
          if (isClickNotDrag(totalDx, threshold)) return;
          dragSession.live = true;
          detachWaapiToJs(belt);
          state.dragging = true;
          dragSession.lastX = ev.clientX;
          viewport.classList.add('is-grabbing');
          try {
            viewport.setPointerCapture(dragSession.id);
          } catch (_) {}
        }
        const nowT = ev.timeStamp || performance.now();
        const dtSec = Math.max(8, nowT - dragSession.t) / 1000;
        const stepDx = ev.clientX - dragSession.lastX;
        dragSession.v = dragSession.v * 0.5 + (stepDx / dtSec) * 0.5;
        state.dragDeltaX += stepDx;
        state.dragVelocity = dragSession.v;
        dragSession.lastX = ev.clientX;
        dragSession.t = nowT;
      });

      const endDrag = () => {
        if (!dragSession) return;
        const wasLive = dragSession.live;
        const releaseVel = dragSession.v;
        dragSession = null;
        state.dragging = false;
        state.dragVelocity = 0;
        viewport.classList.remove('is-grabbing');
        if (!wasLive) return;

        suppressNextClick = true;
        setTimeout(() => {
          suppressNextClick = false;
        }, 60);

        if (!isReducedMotion()) {
          const cruise = (direction === 'left' ? -1 : 1) * (SPEEDS[speed] || SPEEDS.normal);
          state.fling = clamp(releaseVel - cruise, -5000, 5000);
          ensureJsLoopRunning();
        }
      };

      viewport.addEventListener('pointerup', endDrag);
      viewport.addEventListener('pointercancel', endDrag);

      // Tıklama: yalnızca sürükleme değilse Lightbox aç
      viewport.addEventListener('click', (ev) => {
        if (suppressNextClick) {
          ev.preventDefault();
          ev.stopPropagation();
          return;
        }
        const card = ev.target && ev.target.closest ? ev.target.closest('.memories-card') : null;
        if (!card) return;
        const idx = Number(card.getAttribute('data-memory-index'));
        if (Number.isFinite(idx)) {
          openLightbox(idx, card);
        }
      });

      // Klavye: Ok tuşları kemeri iter; Enter/Boşluk Lightbox açar
      viewport.addEventListener('keydown', (ev) => {
        if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') {
          if (isReducedMotion()) return;
          ev.preventDefault();
          detachWaapiToJs(belt);
          state.fling += ev.key === 'ArrowLeft' ? 900 : -900;
          ensureJsLoopRunning();
        } else if (ev.key === 'Enter' || ev.key === ' ') {
          const card = ev.target && ev.target.closest ? ev.target.closest('.memories-card') : null;
          if (card) {
            ev.preventDefault();
            const idx = Number(card.getAttribute('data-memory-index')) || 0;
            openLightbox(idx, card);
          }
        }
      });

      belts.push(belt);
    });

    // Bölüm ekran dışındayken hareket + videoları durdur
    let secObserver = null;
    if (typeof IntersectionObserver === 'function') {
      secObserver = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            sectionVisible = e.isIntersecting;
          }
          syncBeltMotion();
          runSchedulerBatch();
        },
        { threshold: 0.01 }
      );
      secObserver.observe(sectionEl);
    }

    const onVisibilityChange = () => {
      tabHidden = document.visibilityState === 'hidden';
      syncBeltMotion();
      runSchedulerBatch();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    const onReducedChange = () => {
      syncBeltMotion();
      runSchedulerBatch();
    };
    if (rmQuery && typeof rmQuery.addEventListener === 'function') {
      rmQuery.addEventListener('change', onReducedChange);
    }

    // Hata ayıklama yardımcısı: YALNIZCA GALLERY_DEBUG=1 iken açılır (üretimde kapalı!)
    if (debugEnabled && typeof window !== 'undefined') {
      window.__galleryDebug = function (logTable = false) {
        const rows = {};
        const slotDetails = slots.map((s) => {
          const info = s.getDebugInfo();
          if (!rows[info.row]) rows[info.row] = { total: 0, playing: 0, token: 0 };
          rows[info.row].total += 1;
          if (info.hasToken) rows[info.row].token += 1;
          if (info.state === 'playing') rows[info.row].playing += 1;
          return info;
        });
        const report = {
          budget: getCurrentBudget(),
          activeTokens: slotDetails.filter((s) => s.hasToken).length,
          beltModes: belts.map((b) => ({ direction: b.direction, mode: b.mode })),
          rows,
          slots: slotDetails,
        };
        if (logTable && typeof console !== 'undefined' && typeof console.table === 'function') {
          console.table(slotDetails);
        }
        return report;
      };
    }

    syncBeltMotion();
    runSchedulerBatch();

    function destroy() {
      clearInterval(batchTimer);
      clearInterval(watchdogTimer);
      stopJsLoop();
      belts.forEach((b) => stopWaapi(b, false));
      if (preloaderIo) preloaderIo.disconnect();
      if (secObserver) secObserver.disconnect();
      resizeObservers.forEach((ro) => ro.disconnect());
      document.removeEventListener('visibilitychange', onVisibilityChange);
      document.removeEventListener('keydown', onDocKeyDown);
      if (rmQuery && typeof rmQuery.removeEventListener === 'function') {
        rmQuery.removeEventListener('change', onReducedChange);
      }
      slots.forEach((s) => s.destroy());
    }

    return {
      openLightbox,
      closeLightbox,
      stopLoop: destroy,
      destroy,
      ensureLoopRunning: syncBeltMotion,
      syncVideos: runSchedulerBatch,
      getSlots: () => slots,
    };
  }

  function initMemoriesBelts(rootEl) {
    const scope = rootEl || (typeof document !== 'undefined' ? document : null);
    if (!scope || typeof scope.querySelectorAll !== 'function') return [];
    const instances = [];
    scope.querySelectorAll('[data-memories-root="true"]').forEach((sec) => {
      const inst = initSection(sec);
      if (inst) instances.push(inst);
    });
    return instances;
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => initMemoriesBelts(document));
    } else {
      initMemoriesBelts(document);
    }
  }

  return {
    SPEEDS,
    PAUSE_SESSION_KEY,
    DEFAULT_HYSTERESIS,
    IO_THRESHOLDS,
    clampAspect,
    isClickNotDrag,
    computeTargetLean,
    stepLeanSpring,
    stepBeltTick,
    planRowDistribution,
    shouldAllowVideoAutoplay,
    computePlaybackBudget,
    allocatePlaybackTokens,
    VideoSlot,
    createVideoPlayPool,
    readPausedFromSession,
    writePausedToSession,
    initSection,
    initMemoriesBelts,
  };
});
