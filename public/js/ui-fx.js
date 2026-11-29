/**
 * ==============================================================================
 * ✨ PIYADE WORLD — ONAY BUTONLARI PARLAMA VE CAM KIRIĞI EFEKTİ (ui-fx.js)
 * ==============================================================================
 * - Olay delegasyonuyla tek noktadan bağlanır; tıklama / submit akışını ASLA
 *   geciktirmez veya engellemez (preventDefault YOKTUR).
 * - Efekt body'ye eklenen position:fixed, pointer-events:none, z-index:99999
 *   geçici katmanında çizilir ve bitince DOM'dan tamamen temizlenir.
 * - Aynı anda en çok 3 efekt; düşük donanımda (hardwareConcurrency <= 4) 6 kırık;
 *   yalnızca transform/opacity + requestAnimationFrame; disabled/aria-disabled yok;
 *   prefers-reduced-motion'da kırık/dalga yerine yalnızca kısa parlama.
 * - Opsiyonel kısa tık sesi NexusSound + localStorage["ui-sounds"] ayarına uyar;
 *   hover üzerinde kesinlikle ses çalmaz.
 * ==============================================================================
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.UiFx = factory();
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const SHARD_POLYGONS = [
    'polygon(50% 0%, 100% 78%, 12% 100%)',
    'polygon(15% 5%, 96% 24%, 64% 100%, 0% 72%)',
    'polygon(52% 0%, 94% 48%, 42% 100%, 6% 52%)',
    'polygon(0% 18%, 100% 0%, 72% 100%)',
    'polygon(24% 0%, 100% 35%, 80% 100%, 0% 82%)',
    'polygon(50% 4%, 100% 62%, 48% 96%, 0% 58%)',
  ];

  const DEFAULT_CONFIG = {
    shardCount: 12,
    lowPowerShardCount: 6,
    duration: 650,
    maxConcurrent: 3,
    glow: true,
    enableSound: true,
  };

  function readRuntimeConfig(doc) {
    const cfg = Object.assign({}, DEFAULT_CONFIG);
    if (doc && doc.body) {
      const raw = doc.body.getAttribute('data-ui-fx-config');
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            if (Number.isFinite(Number(parsed.shardCount))) {
              cfg.shardCount = Math.min(16, Math.max(10, Math.round(Number(parsed.shardCount))));
            }
            if (Number.isFinite(Number(parsed.lowPowerShardCount))) {
              cfg.lowPowerShardCount = Math.min(10, Math.max(4, Math.round(Number(parsed.lowPowerShardCount))));
            }
            if (Number.isFinite(Number(parsed.duration))) {
              cfg.duration = Math.min(1200, Math.max(250, Math.round(Number(parsed.duration))));
            }
            if (Number.isFinite(Number(parsed.maxConcurrent))) {
              cfg.maxConcurrent = Math.min(6, Math.max(1, Math.round(Number(parsed.maxConcurrent))));
            }
            if (typeof parsed.glow === 'boolean') cfg.glow = parsed.glow;
            if (typeof parsed.enableSound === 'boolean') cfg.enableSound = parsed.enableSound;
          }
        } catch (_) {}
      }
    }
    return cfg;
  }

  function isButtonDisabled(el) {
    if (!el) return true;
    if (el.disabled === true) return true;
    if (typeof el.getAttribute === 'function') {
      if (el.getAttribute('aria-disabled') === 'true') return true;
      if (el.hasAttribute && el.hasAttribute('disabled')) return true;
    }
    return false;
  }

  function resolveFxTarget(rawEl) {
    if (!rawEl || typeof rawEl.closest !== 'function') return null;
    const el = rawEl.closest('button, [data-fx]');
    if (!el) return null;

    if (isButtonDisabled(el)) return null;

    const explicit = el.getAttribute('data-fx');
    if (explicit === 'off') return null;
    if (el.closest && el.closest('[data-fx="off"]')) return null;

    // Sohbet gönder oku ve kutusuz dosya kaldır düğmesi hariç
    if (el.classList && (el.classList.contains('chat-send-btn') || el.classList.contains('ui-file-clear'))) {
      return null;
    }

    if (explicit === 'danger') {
      return { el, variant: 'danger' };
    }
    if (explicit === 'confirm') {
      return { el, variant: 'confirm' };
    }

    // Yalnızca gerçek <button> öğelerindeki birincil / tehlike sınıfları otomatik kapsanır
    if (String(el.tagName || '').toUpperCase() !== 'BUTTON') {
      return null;
    }
    if (!el.classList) return null;
    if (el.classList.contains('btn-secondary') || el.classList.contains('btn-blur')) {
      return null;
    }
    if (el.classList.contains('btn-danger')) {
      return { el, variant: 'danger' };
    }
    if (el.classList.contains('btn-primary') || el.classList.contains('btn-success')) {
      return { el, variant: 'confirm' };
    }
    return null;
  }

  function computeShardCount(cfg, navObj, reducedMotion) {
    if (reducedMotion) return 0;
    const cores = navObj && Number(navObj.hardwareConcurrency);
    if (Number.isFinite(cores) && cores > 0 && cores <= 4) {
      return Math.max(4, Math.min(10, Number(cfg.lowPowerShardCount) || 6));
    }
    const base = Number(cfg.shardCount) || 12;
    return Math.max(10, Math.min(16, Math.round(base)));
  }

  function createEngine(env = {}) {
    const win = env.window || (typeof window !== 'undefined' ? window : null);
    const doc = env.document || (typeof document !== 'undefined' ? document : null);
    const nav = env.navigator || (typeof navigator !== 'undefined' ? navigator : null);
    const cfg = Object.assign({}, readRuntimeConfig(doc), env.config || {});

    const activeBursts = new Set();
    const lastTriggerMap = typeof WeakMap === 'function' ? new WeakMap() : null;
    let soundClient = null;

    function prefersReducedMotion() {
      if (typeof env.prefersReducedMotion === 'function') {
        return Boolean(env.prefersReducedMotion());
      }
      if (win && typeof win.matchMedia === 'function') {
        return Boolean(win.matchMedia('(prefers-reduced-motion: reduce)').matches);
      }
      return false;
    }

    function playConfirmTick() {
      if (!cfg.enableSound || !win || !win.NexusSound || typeof win.NexusSound.createClient !== 'function') {
        return;
      }
      try {
        if (win.localStorage && win.localStorage.getItem('ui-sounds') === 'off') return;
      } catch (_) {}
      if (!soundClient) {
        soundClient = win.NexusSound.createClient({ soundEnabled: true });
      }
      if (soundClient && typeof soundClient.playTap === 'function') {
        soundClient.playTap();
      }
    }

    function spawnRipple(el, variant, clientX, clientY) {
      if (!doc || !doc.body || prefersReducedMotion()) return null;
      const rect = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null;
      if (!rect || rect.width <= 0 || rect.height <= 0) return null;

      const clipLayer = doc.createElement('div');
      clipLayer.className = 'ui-fx-ripple-clip';
      clipLayer.setAttribute('aria-hidden', 'true');
      clipLayer.style.left = `${rect.left}px`;
      clipLayer.style.top = `${rect.top}px`;
      clipLayer.style.width = `${rect.width}px`;
      clipLayer.style.height = `${rect.height}px`;

      const cs = win && typeof win.getComputedStyle === 'function' ? win.getComputedStyle(el) : null;
      if (cs && cs.borderRadius) {
        clipLayer.style.borderRadius = cs.borderRadius;
      }

      const relX = Number.isFinite(clientX) && clientX > 0 ? clientX - rect.left : rect.width / 2;
      const relY = Number.isFinite(clientY) && clientY > 0 ? clientY - rect.top : rect.height / 2;
      const diameter = Math.max(rect.width, rect.height) * 2.15;

      const wave = doc.createElement('span');
      wave.className = `ui-fx-ripple-wave${variant === 'danger' ? ' is-danger' : ''}`;
      wave.style.width = `${diameter}px`;
      wave.style.height = `${diameter}px`;
      wave.style.left = `${relX - diameter / 2}px`;
      wave.style.top = `${relY - diameter / 2}px`;

      clipLayer.appendChild(wave);
      doc.body.appendChild(clipLayer);

      const timer = (win && win.setTimeout ? win.setTimeout : setTimeout)(() => {
        if (clipLayer.parentNode) clipLayer.parentNode.removeChild(clipLayer);
      }, 460);

      return { clipLayer, timer };
    }

    function triggerConfirmBurst(el, variant, origin) {
      if (!doc || !doc.body || !el) return null;
      if (isButtonDisabled(el)) return null;

      // Aynı düğmede klavye + click çift tetiklenmesini engelle
      const nowMs = Date.now();
      if (lastTriggerMap) {
        const prev = lastTriggerMap.get(el) || 0;
        if (nowMs - prev < 80) return null;
        lastTriggerMap.set(el, nowMs);
      }

      // Opsiyonel kısa tık sesi (hover'da çalmaz, sadece onayda)
      playConfirmTick();

      const reduced = prefersReducedMotion();
      if (reduced) {
        if (el.classList) {
          el.classList.remove('ui-fx-reduced-glow', 'is-danger');
          void el.offsetWidth;
          el.classList.add('ui-fx-reduced-glow');
          if (variant === 'danger') el.classList.add('is-danger');
          const t = (win && win.setTimeout ? win.setTimeout : setTimeout)(() => {
            if (el.classList) el.classList.remove('ui-fx-reduced-glow', 'is-danger');
          }, 280);
          return { reduced: true, shardCount: 0, timer: t };
        }
        return { reduced: true, shardCount: 0 };
      }

      if (activeBursts.size >= cfg.maxConcurrent) {
        return { skipped: true, reason: 'max_concurrent', shardCount: 0 };
      }

      const rect = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null;
      if (!rect || (rect.width <= 0 && rect.height <= 0)) {
        return null;
      }

      const cx =
        origin && Number.isFinite(origin.x) && origin.x > 0
          ? origin.x
          : rect.left + rect.width / 2;
      const cy =
        origin && Number.isFinite(origin.y) && origin.y > 0
          ? origin.y
          : rect.top + rect.height / 2;

      const shardCount = computeShardCount(cfg, nav, false);
      const durationMs = cfg.duration;

      // Etiket kısa parlaması
      if (el.classList) {
        el.classList.add('ui-fx-flash');
        (win && win.setTimeout ? win.setTimeout : setTimeout)(() => {
          if (el.classList) el.classList.remove('ui-fx-flash');
        }, 280);
      }

      // Sabit geçici efekt katmanı (modal üstü, pointer-events: none)
      const layer = doc.createElement('div');
      layer.className = `ui-fx-layer${variant === 'danger' ? ' is-danger' : ''}`;
      layer.setAttribute('aria-hidden', 'true');
      layer.setAttribute('data-ui-fx-variant', variant);

      // Genişleyen ışık halkası
      const ringEl = doc.createElement('span');
      ringEl.className = `ui-fx-ring${variant === 'danger' ? ' is-danger' : ''}`;
      ringEl.style.left = `${rect.left}px`;
      ringEl.style.top = `${rect.top}px`;
      ringEl.style.width = `${rect.width}px`;
      ringEl.style.height = `${rect.height}px`;
      layer.appendChild(ringEl);

      // Tehlike (danger) varyantında buton üstünde ince çatlak çizgisi
      if (variant === 'danger') {
        const crackWrap = doc.createElement('span');
        crackWrap.className = 'ui-fx-crack';
        crackWrap.style.left = `${rect.left}px`;
        crackWrap.style.top = `${rect.top}px`;
        crackWrap.style.width = `${rect.width}px`;
        crackWrap.style.height = `${rect.height}px`;
        crackWrap.innerHTML =
          '<svg viewBox="0 0 120 44" preserveAspectRatio="none" aria-hidden="true">' +
          '<path d="M18 4 L44 19 L36 27 L62 22 L81 36 L104 40" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>' +
          '<path d="M44 19 L55 8 M62 22 L74 11 M81 36 L69 42" fill="none" stroke="currentColor" stroke-width="1.15" stroke-linecap="round"/>' +
          '</svg>';
        layer.appendChild(crackWrap);
      }

      // Cam kırıkları (Aero Shards çokgenleri)
      const shards = [];
      for (let i = 0; i < shardCount; i += 1) {
        const angle = ((Math.PI * 2) / shardCount) * i + (Math.random() - 0.5) * 0.45;
        const speed = 135 + Math.random() * 145; // px/s
        const size = 6 + Math.random() * 7;
        const startOffsetX = (Math.random() - 0.5) * Math.min(rect.width * 0.6, 56);
        const startOffsetY = (Math.random() - 0.5) * Math.min(rect.height * 0.5, 18);

        const node = doc.createElement('span');
        node.className = `ui-fx-shard ui-fx-shard--${(i % 3) + 1}${variant === 'danger' ? ' is-danger' : ''}`;
        node.style.width = `${size.toFixed(1)}px`;
        node.style.height = `${size.toFixed(1)}px`;
        node.style.left = `${(cx + startOffsetX - size / 2).toFixed(1)}px`;
        node.style.top = `${(cy + startOffsetY - size / 2).toFixed(1)}px`;
        node.style.clipPath = SHARD_POLYGONS[i % SHARD_POLYGONS.length];
        node.style.transform = 'translate3d(0px, 0px, 0px) rotate(0deg) scale(1)';
        node.style.opacity = '1';

        layer.appendChild(node);
        shards.push({
          node,
          x: 0,
          y: 0,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 22,
          rot: (Math.random() - 0.5) * 40,
          vrot: (Math.random() - 0.5) * 520,
          scaleStart: 0.9 + Math.random() * 0.35,
        });
      }

      doc.body.appendChild(layer);

      const burst = {
        layer,
        variant,
        shardCount,
        rafId: null,
        fallbackTimer: null,
        cleaned: false,
      };
      activeBursts.add(burst);

      function cleanupBurst() {
        if (burst.cleaned) return;
        burst.cleaned = true;
        if (burst.rafId !== null && win && typeof win.cancelAnimationFrame === 'function') {
          win.cancelAnimationFrame(burst.rafId);
        }
        if (burst.fallbackTimer !== null) {
          (win && win.clearTimeout ? win.clearTimeout : clearTimeout)(burst.fallbackTimer);
        }
        if (layer.parentNode) {
          layer.parentNode.removeChild(layer);
        }
        activeBursts.delete(burst);
      }

      burst.cleanup = cleanupBurst;
      // Arka plan sekmesinde rAF dursa bile katman kesin temizlenir
      burst.fallbackTimer = (win && win.setTimeout ? win.setTimeout : setTimeout)(
        cleanupBurst,
        durationMs + 160
      );

      const perfNow = () =>
        win && win.performance && typeof win.performance.now === 'function'
          ? win.performance.now()
          : Date.now();
      const startTs = perfNow();
      let lastTs = startTs;
      const raf =
        win && typeof win.requestAnimationFrame === 'function'
          ? win.requestAnimationFrame.bind(win)
          : (fn) => setTimeout(() => fn(perfNow()), 16);

      function step(now) {
        if (burst.cleaned) return;
        const elapsed = now - startTs;
        const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
        lastTs = now;
        const progress = Math.min(1, elapsed / durationMs);

        // NexusSpring benzeri sönümleme + yumuşak yerçekimi
        const drag = Math.exp(-3.6 * dt);
        for (let i = 0; i < shards.length; i += 1) {
          const s = shards[i];
          s.vx *= drag;
          s.vy = s.vy * drag + 165 * dt;
          s.x += s.vx * dt;
          s.y += s.vy * dt;
          s.rot += s.vrot * dt * drag;
          const sc = s.scaleStart * (1 - progress * 0.62);
          const alpha = Math.max(0, 1 - Math.pow(progress, 1.55));
          s.node.style.transform = `translate3d(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px, 0) rotate(${s.rot.toFixed(1)}deg) scale(${sc.toFixed(3)})`;
          s.node.style.opacity = alpha.toFixed(3);
        }

        const ringScale = 1 + progress * 0.28;
        const ringAlpha = Math.max(0, (1 - progress) * 0.9);
        ringEl.style.transform = `scale(${ringScale.toFixed(3)})`;
        ringEl.style.opacity = ringAlpha.toFixed(3);

        if (progress < 1) {
          burst.rafId = raf(step);
        } else {
          cleanupBurst();
        }
      }

      burst.rafId = raf(step);
      return burst;
    }

    function cleanupAll() {
      Array.from(activeBursts).forEach((b) => {
        if (b && typeof b.cleanup === 'function') b.cleanup();
      });
      activeBursts.clear();
    }

    let bound = false;
    function bindDelegatedEvents() {
      if (bound || !doc) return;
      bound = true;

      if (doc.documentElement && cfg.glow === false) {
        doc.documentElement.setAttribute('data-ui-fx-glow', 'off');
      }

      doc.addEventListener(
        'pointerdown',
        (ev) => {
          if (ev.button !== undefined && ev.button !== 0) return;
          const resolved = resolveFxTarget(ev.target);
          if (!resolved) return;
          spawnRipple(resolved.el, resolved.variant, ev.clientX, ev.clientY);
        },
        { passive: true }
      );

      doc.addEventListener(
        'click',
        (ev) => {
          const resolved = resolveFxTarget(ev.target);
          if (!resolved) return;
          // ASLA preventDefault() yok — gerçek işlem anında çalışır
          const hasPoint = ev.detail > 0 && (ev.clientX > 0 || ev.clientY > 0);
          triggerConfirmBurst(
            resolved.el,
            resolved.variant,
            hasPoint ? { x: ev.clientX, y: ev.clientY } : null
          );
        },
        { passive: true }
      );

      doc.addEventListener(
        'keydown',
        (ev) => {
          if (ev.key !== 'Enter' && ev.key !== ' ') return;
          const resolved = resolveFxTarget(ev.target);
          if (!resolved) return;
          // Yerel <button> Enter/Space'te zaten click üretir; yalnız özel role="button" veya <a> için tetikle
          if (String(resolved.el.tagName || '').toUpperCase() === 'BUTTON') return;
          triggerConfirmBurst(resolved.el, resolved.variant, null);
        },
        { passive: true }
      );

      if (win && typeof win.addEventListener === 'function') {
        win.addEventListener('pagehide', cleanupAll, { passive: true });
      }
    }

    return {
      config: cfg,
      resolveFxTarget,
      computeShardCount: (reduced) => computeShardCount(cfg, nav, reduced),
      triggerConfirmBurst,
      spawnRipple,
      getActiveCount: () => activeBursts.size,
      cleanupAll,
      bindDelegatedEvents,
    };
  }

  let defaultEngine = null;
  if (typeof document !== 'undefined' && typeof window !== 'undefined') {
    defaultEngine = createEngine({ window, document, navigator });
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => defaultEngine.bindDelegatedEvents());
    } else {
      defaultEngine.bindDelegatedEvents();
    }
  }

  return {
    DEFAULT_CONFIG,
    resolveFxTarget,
    computeShardCount,
    createEngine,
    trigger: (el, variant, origin) =>
      defaultEngine ? defaultEngine.triggerConfirmBurst(el, variant || 'confirm', origin || null) : null,
    getActiveCount: () => (defaultEngine ? defaultEngine.getActiveCount() : 0),
    cleanupAll: () => (defaultEngine ? defaultEngine.cleanupAll() : undefined),
  };
});
