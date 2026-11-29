/**
 * ==============================================================================
 * 📸 PIYADE WORLD — ANILARIMIZ "INFINITE MOVING CARDS" KEMER MOTORU (Saf Vanilla JS)
 * ==============================================================================
 * - Nexus UI InfiniteMovingCards hareket sabitlerini (slow 26 / normal 44 / fast 74 px/sn,
 *   hover yumuşak duruş exp(-dt*4), fırlatma ataleti exp(-dt*2.2), hıza göre eğilme skewX
 *   [-2400..2400 -> 5°..-5°] yay sönümü stiffness:200 damping:22) sıfır harici kütüphaneyle uygular.
 * - Kesintisiz modüler döngü (sıçrama/atlama yok), sürükleme-vs-tıklama ayrımı (6px),
 *   dikey sayfa kaydırmasını bozmaz (touch-action: pan-y).
 * - Video havuzu: yalnızca görünür + kopya olmayan en çok 3 video; sekme gizliyken,
 *   kemer ekran dışındayken, prefers-reduced-motion veya saveData/2g durumunda yalnız poster.
 * - WCAG 2.2.2 Durdur/Oynat düğmesi (sessionStorage'da oturum boyu hatırlanır).
 * - NexusSpring ile açılan odak tuzaklı Lightbox görüntüleyici.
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
   * Tek karelik kemer fiziği (birim test edilebilir saf fonksiyon).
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
      state.fling =
        Math.abs(state.fling) < 4 ? 0 : state.fling * Math.exp(-safeDt * 2.2);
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
   * Aynı anda en fazla N (varsayılan 3) görünür videonun oynamasını sağlayan saf havuz yöneticisi.
   */
  function createVideoPlayPool({ maxPlaying = 3 } = {}) {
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

      // Görünür olmayanları durdur
      for (const v of Array.from(playingSet)) {
        if (!visibleOrder.has(v)) {
          if (typeof v.pause === 'function') v.pause();
          playingSet.delete(v);
        }
      }

      // En fazla maxPlaying kadar görünür videoyu başlat
      for (const v of visibleOrder) {
        if (playingSet.size >= maxPlaying) break;
        if (!playingSet.has(v)) {
          if (typeof v.startPlay === 'function') {
            v.startPlay();
          } else if (typeof v.play === 'function') {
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

  function initSection(sectionEl) {
    if (!sectionEl || sectionEl.dataset.memoriesInitialized === 'true') return null;
    sectionEl.dataset.memoriesInitialized = 'true';

    const bootScript = sectionEl.querySelector('[data-memories-bootstrap="true"]');
    let boot = { items: [], config: {}, i18n: {} };
    if (bootScript) {
      try {
        boot = JSON.parse(bootScript.textContent || '{}');
      } catch (_) {}
    }

    const items = Array.isArray(boot.items) ? boot.items : [];
    const cfg = Object.assign(
      {
        maxPlayingVideos: 3,
        dragClickThresholdPx: 6,
      },
      boot.config || {}
    );
    const i18n = boot.i18n || {};

    const rmQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    const isReducedMotion = () => Boolean(rmQuery && rmQuery.matches);

    let userPaused = readPausedFromSession();
    let sectionVisible = true;
    let tabHidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
    let lightboxOpen = false;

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
        syncVideos();
      });
    }

    // Görseller ve posterler yüklenince shimmer iskeletini yumuşakça kaldır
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

    // Video oynatma havuzu (en fazla 3 görünür ve kopya olmayan video)
    const videoPool = createVideoPlayPool({ maxPlaying: cfg.maxPlayingVideos || 3 });
    const videoEntries = [];

    function canPlayVideoSrc(videoEl, src) {
      if (!videoEl || typeof videoEl.canPlayType !== 'function' || !src) return false;
      const lower = String(src).toLowerCase();
      if (lower.endsWith('.webm')) return videoEl.canPlayType('video/webm') !== '';
      if (lower.endsWith('.mp4')) return videoEl.canPlayType('video/mp4') !== '';
      return true;
    }

    function allowAutoplayNow() {
      return shouldAllowVideoAutoplay({
        reducedMotion: isReducedMotion(),
        tabHidden,
        sectionVisible: sectionVisible && !lightboxOpen,
        connection: typeof navigator !== 'undefined' ? navigator.connection : null,
      });
    }

    function syncVideos() {
      videoPool.sync(allowAutoplayNow());
    }

    sectionEl.querySelectorAll('.memories-card:not([data-clone="true"]) video.memories-media').forEach((videoEl) => {
      const src = videoEl.getAttribute('data-src');
      if (!src || !canPlayVideoSrc(videoEl, src)) return;

      const entry = {
        el: videoEl,
        startPlay() {
          if (!videoEl.getAttribute('src')) {
            videoEl.setAttribute('src', src);
            videoEl.load();
          }
          const p = videoEl.play();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        },
        pause() {
          try {
            videoEl.pause();
          } catch (_) {}
        },
      };
      videoEntries.push(entry);
    });

    let videoObserver = null;
    if (typeof IntersectionObserver === 'function' && videoEntries.length > 0) {
      videoObserver = new IntersectionObserver(
        (entries) => {
          const allowed = allowAutoplayNow();
          for (const ioEntry of entries) {
            const found = videoEntries.find((v) => v.el === ioEntry.target);
            if (found) {
              videoPool.setVisible(found, ioEntry.isIntersecting && ioEntry.intersectionRatio >= 0.2, allowed);
            }
          }
        },
        { threshold: [0, 0.2, 0.5] }
      );
      videoEntries.forEach((v) => videoObserver.observe(v.el));
    }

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
        vid.loop = true;
        vid.playsInline = true;
        vid.autoplay = true;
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
      syncVideos();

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
      syncVideos();
      if (lbPrevFocus && typeof lbPrevFocus.focus === 'function') {
        try {
          lbPrevFocus.focus();
        } catch (_) {}
      }
    }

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
      document.addEventListener('keydown', (ev) => {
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
          const focusables = [lbCloseBtn, lbPrevBtn, lbNextBtn, lbMuteBtn].filter(
            (b) => b && !b.hidden
          );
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
      });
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
    // KEMER (INFINITE MOVING CARDS) FİZİK DÖNGÜSÜ
    // ========================================================================
    const belts = [];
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

      const measure = () => {
        state.setWidth = track.scrollWidth / 2;
        state.viewWidth = viewport.clientWidth;
      };
      measure();

      if (typeof ResizeObserver === 'function') {
        const ro = new ResizeObserver(measure);
        ro.observe(viewport);
        ro.observe(track);
      }

      // Hover & Focus yumuşak duruş
      shellEl.addEventListener('pointerenter', (ev) => {
        if (ev.pointerType === 'mouse') state.hovered = true;
      });
      shellEl.addEventListener('pointerleave', () => {
        state.hovered = false;
      });
      shellEl.addEventListener('focusin', () => {
        state.hovered = true;
      });
      shellEl.addEventListener('focusout', (ev) => {
        if (!shellEl.contains(ev.relatedTarget)) state.hovered = false;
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

      // Klavye: Ok tuşları kemeri iter; Enter/Boşluk odaklanan kartı Lightbox'ta açar
      viewport.addEventListener('keydown', (ev) => {
        if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') {
          if (isReducedMotion()) return;
          ev.preventDefault();
          state.fling += ev.key === 'ArrowLeft' ? 900 : -900;
        } else if (ev.key === 'Enter' || ev.key === ' ') {
          const card = ev.target && ev.target.closest ? ev.target.closest('.memories-card') : null;
          if (card) {
            ev.preventDefault();
            const idx = Number(card.getAttribute('data-memory-index')) || 0;
            openLightbox(idx, card);
          }
        }
      });

      belts.push({ shellEl, viewport, track, state, direction, speed });
    });

    // Ortak requestAnimationFrame döngüsü (ekran dışı & sekme gizliyken otomatik durur)
    let rafId = null;
    let lastTs = 0;

    function applyReducedMotionLayout() {
      const reduced = isReducedMotion();
      sectionEl.classList.toggle('is-reduced-motion', reduced);
      if (reduced) {
        belts.forEach((b) => {
          b.track.style.transform = 'none';
        });
      }
    }
    applyReducedMotionLayout();

    function tick(now) {
      if (!sectionVisible || tabHidden || isReducedMotion()) {
        rafId = null;
        lastTs = 0;
        return;
      }

      const dt = lastTs ? Math.min(0.05, (now - lastTs) / 1000) : 0.016;
      lastTs = now;

      for (let i = 0; i < belts.length; i += 1) {
        const b = belts[i];
        // Gizli mobil/masaüstü sırası için boşuna hesap yapma
        if (b.shellEl.offsetParent === null) continue;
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
      }

      rafId = requestAnimationFrame(tick);
    }

    function ensureLoopRunning() {
      if (belts.length === 0 || isReducedMotion() || !sectionVisible || tabHidden) return;
      if (rafId === null && typeof requestAnimationFrame === 'function') {
        lastTs = 0;
        rafId = requestAnimationFrame(tick);
      }
    }

    function stopLoop() {
      if (rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      lastTs = 0;
    }

    // Bölüm ekran dışındayken rAF + videoları tamamen durdur
    if (typeof IntersectionObserver === 'function') {
      const secObserver = new IntersectionObserver(
        (entries) => {
          for (const e of entries) {
            sectionVisible = e.isIntersecting;
          }
          if (sectionVisible && !tabHidden) {
            ensureLoopRunning();
          } else {
            stopLoop();
          }
          syncVideos();
        },
        { threshold: 0.01 }
      );
      secObserver.observe(sectionEl);
    }

    document.addEventListener('visibilitychange', () => {
      tabHidden = document.visibilityState === 'hidden';
      if (tabHidden) {
        stopLoop();
      } else {
        ensureLoopRunning();
      }
      syncVideos();
    });

    if (rmQuery && typeof rmQuery.addEventListener === 'function') {
      rmQuery.addEventListener('change', () => {
        applyReducedMotionLayout();
        if (isReducedMotion()) stopLoop();
        else ensureLoopRunning();
        syncVideos();
      });
    }

    ensureLoopRunning();
    return {
      openLightbox,
      closeLightbox,
      stopLoop,
      destroy: stopLoop,
      ensureLoopRunning,
      syncVideos,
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
    clampAspect,
    isClickNotDrag,
    computeTargetLean,
    stepLeanSpring,
    stepBeltTick,
    planRowDistribution,
    shouldAllowVideoAutoplay,
    createVideoPlayPool,
    readPausedFromSession,
    writePausedToSession,
    initSection,
    initMemoriesBelts,
  };
});
