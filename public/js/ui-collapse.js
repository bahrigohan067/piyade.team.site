/**
 * ==============================================================================
 * 📂 PIYADE WORLD — ANİMASYONLU AÇILIR BÖLÜM BİLEŞENİ (ui-collapse.js)
 * ==============================================================================
 * - Saf Vanilla JS + CSS; sitenin her yerinde (Borsa, Portföy, Oyunlar, Cüzdan,
 *   Varlık penceresi vb.) yeniden kullanılabilir.
 * - Özellikler:
 *   • Başlık düğmesi: ikon, başlık, sağda canlı sayı rozeti (.ui-collapse-badge)
 *     ve dönen ok/artı simgesi; basınca hafif dalga efekti.
 *   • İçerik yay animasyonuyla (yükseklik + opaklık) açılır/kapanır.
 *   • Klavye erişimi (Enter / Boşluk), aria-expanded, aria-controls.
 *   • prefers-reduced-motion'da animasyonsuz anlık geçiş.
 *   • Sekme/anahtar başına açık/kapalı durumunu sessionStorage'da hatırlar.
 * ==============================================================================
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.UiCollapse = factory();
    if (typeof document !== 'undefined') {
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => root.UiCollapse.init(document));
      } else {
        root.UiCollapse.init(document);
      }
    }
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const STORAGE_PREFIX = 'piyade_collapse_v1:';
  let uidCounter = 0;

  function prefersReducedMotion() {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    try {
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch (_) {
      return false;
    }
  }

  function readSavedState(key) {
    if (!key) return null;
    try {
      const store = typeof sessionStorage !== 'undefined' ? sessionStorage : null;
      if (!store) return null;
      const v = store.getItem(`${STORAGE_PREFIX}${key}`);
      if (v === '1') return true;
      if (v === '0') return false;
    } catch (_) {}
    return null;
  }

  function writeSavedState(key, isOpen) {
    if (!key) return;
    try {
      const store = typeof sessionStorage !== 'undefined' ? sessionStorage : null;
      if (!store) return;
      store.setItem(`${STORAGE_PREFIX}${key}`, isOpen ? '1' : '0');
    } catch (_) {}
  }

  function clearSavedState(key) {
    if (!key) return;
    try {
      const store = typeof sessionStorage !== 'undefined' ? sessionStorage : null;
      if (!store) return;
      store.removeItem(`${STORAGE_PREFIX}${key}`);
    } catch (_) {}
  }

  function applyBodyVisual(rootEl, bodyEl, open, { instant = false } = {}) {
    if (!bodyEl) return;
    if (bodyEl._collapseAnim && typeof bodyEl._collapseAnim.cancel === 'function') {
      bodyEl._collapseAnim.cancel();
      bodyEl._collapseAnim = null;
    }

    const reduced = instant || prefersReducedMotion();
    if (reduced) {
      bodyEl.hidden = !open;
      bodyEl.style.height = '';
      bodyEl.style.opacity = '';
      bodyEl.style.overflow = '';
      bodyEl.style.transition = '';
      rootEl.classList.toggle('is-open', open);
      return;
    }

    const spring = typeof window !== 'undefined' ? window.NexusSpring : null;
    if (open) {
      bodyEl.hidden = false;
      bodyEl.style.overflow = 'hidden';
      bodyEl.style.height = 'auto';
      const targetH = bodyEl.scrollHeight || 0;
      bodyEl.style.height = '0px';
      bodyEl.style.opacity = '0';
      rootEl.classList.add('is-open');

      if (spring && typeof spring.animate === 'function' && targetH > 0) {
        bodyEl._collapseAnim = spring.animate({
          from: 0,
          to: 1,
          stiffness: 290,
          damping: 28,
          onUpdate: (p) => {
            const clamped = Math.max(0, Math.min(1.04, p));
            bodyEl.style.height = `${Math.max(0, Math.round(targetH * clamped))}px`;
            bodyEl.style.opacity = String(Math.max(0, Math.min(1, p * 1.15)));
          },
          onComplete: () => {
            bodyEl.style.height = '';
            bodyEl.style.opacity = '';
            bodyEl.style.overflow = '';
            bodyEl._collapseAnim = null;
          },
        });
      } else {
        bodyEl.style.transition = 'height 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 200ms ease';
        void bodyEl.offsetHeight;
        bodyEl.style.height = `${targetH}px`;
        bodyEl.style.opacity = '1';
        const timer = setTimeout(() => {
          bodyEl.style.height = '';
          bodyEl.style.opacity = '';
          bodyEl.style.overflow = '';
          bodyEl.style.transition = '';
        }, 240);
        bodyEl._collapseAnim = { cancel: () => clearTimeout(timer) };
      }
    } else {
      const startH = bodyEl.scrollHeight || bodyEl.offsetHeight || 0;
      bodyEl.style.overflow = 'hidden';
      bodyEl.style.height = `${startH}px`;
      bodyEl.style.opacity = '1';
      rootEl.classList.remove('is-open');

      if (spring && typeof spring.animate === 'function' && startH > 0) {
        bodyEl._collapseAnim = spring.animate({
          from: 1,
          to: 0,
          stiffness: 320,
          damping: 30,
          onUpdate: (p) => {
            const clamped = Math.max(0, Math.min(1, p));
            bodyEl.style.height = `${Math.round(startH * clamped)}px`;
            bodyEl.style.opacity = String(clamped);
          },
          onComplete: () => {
            bodyEl.hidden = true;
            bodyEl.style.height = '';
            bodyEl.style.opacity = '';
            bodyEl.style.overflow = '';
            bodyEl._collapseAnim = null;
          },
        });
      } else {
        bodyEl.style.transition = 'height 200ms ease, opacity 160ms ease';
        void bodyEl.offsetHeight;
        bodyEl.style.height = '0px';
        bodyEl.style.opacity = '0';
        const timer = setTimeout(() => {
          bodyEl.hidden = true;
          bodyEl.style.height = '';
          bodyEl.style.opacity = '';
          bodyEl.style.overflow = '';
          bodyEl.style.transition = '';
        }, 215);
        bodyEl._collapseAnim = { cancel: () => clearTimeout(timer) };
      }
    }
  }

  function triggerWave(btn) {
    if (!btn || prefersReducedMotion()) return;
    btn.classList.remove('is-waving');
    void btn.offsetWidth;
    btn.classList.add('is-waving');
    setTimeout(() => btn.classList.remove('is-waving'), 360);
  }

  function setOpen(rootEl, open, { persist = true, instant = false, silent = false } = {}) {
    if (!rootEl) return false;
    const trigger = rootEl.querySelector(':scope > .ui-collapse-trigger, :scope > .ui-collapse-head > .ui-collapse-trigger');
    const body = rootEl.querySelector(':scope > .ui-collapse-body');
    const nextOpen = Boolean(open);
    const key = rootEl.getAttribute('data-collapse-key') || '';

    if (trigger) {
      trigger.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
    }
    rootEl.setAttribute('data-collapse-open', nextOpen ? 'true' : 'false');
    applyBodyVisual(rootEl, body, nextOpen, { instant });

    if (persist && key) {
      writeSavedState(key, nextOpen);
    }
    if (!silent && typeof CustomEvent === 'function') {
      rootEl.dispatchEvent(new CustomEvent('ui-collapse:change', { bubbles: true, detail: { open: nextOpen, key } }));
    }
    return nextOpen;
  }

  function toggle(target, forceOpen) {
    const rootEl =
      target && target.hasAttribute && target.hasAttribute('data-ui-collapse')
        ? target
        : target && typeof target.closest === 'function'
          ? target.closest('[data-ui-collapse]')
          : null;
    if (!rootEl) return false;
    const curOpen = rootEl.getAttribute('data-collapse-open') === 'true';
    const nextOpen = typeof forceOpen === 'boolean' ? forceOpen : !curOpen;
    return setOpen(rootEl, nextOpen, { persist: true, instant: false });
  }

  function enhanceOne(rootEl) {
    if (!rootEl || rootEl.dataset.uiCollapseBound === '1') return;
    const trigger = rootEl.querySelector(':scope > .ui-collapse-trigger, :scope > .ui-collapse-head > .ui-collapse-trigger');
    const body = rootEl.querySelector(':scope > .ui-collapse-body');
    if (!trigger || !body) return;

    rootEl.dataset.uiCollapseBound = '1';
    if (!body.id) {
      uidCounter += 1;
      body.id = `uiCollapseBody_${uidCounter}`;
    }
    trigger.setAttribute('aria-controls', body.id);
    if (trigger.tagName !== 'BUTTON') {
      trigger.setAttribute('role', 'button');
      if (!trigger.hasAttribute('tabindex')) trigger.setAttribute('tabindex', '0');
    }

    const key = rootEl.getAttribute('data-collapse-key') || '';
    const saved = readSavedState(key);
    const defaultOpen = rootEl.getAttribute('data-collapse-default') === 'open';
    const initialOpen = saved !== null ? saved : defaultOpen;

    setOpen(rootEl, initialOpen, { persist: false, instant: true, silent: true });

    trigger.addEventListener('click', (ev) => {
      if (ev.target && ev.target.closest && ev.target.closest('[data-collapse-stop]')) return;
      triggerWave(trigger);
      toggle(rootEl);
    });

    trigger.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        if (trigger.tagName !== 'BUTTON') {
          ev.preventDefault();
          triggerWave(trigger);
          toggle(rootEl);
        }
      }
    });
  }

  function init(scope) {
    const container = scope || (typeof document !== 'undefined' ? document : null);
    if (!container || typeof container.querySelectorAll !== 'function') return 0;
    const nodes = container.querySelectorAll('[data-ui-collapse]');
    nodes.forEach(enhanceOne);
    return nodes.length;
  }

  function setBadge(targetOrId, value) {
    const rootEl =
      typeof targetOrId === 'string' && typeof document !== 'undefined'
        ? document.getElementById(targetOrId) || document.querySelector(`[data-collapse-key="${targetOrId}"]`)
        : targetOrId;
    if (!rootEl) return;
    const badge = rootEl.querySelector('.ui-collapse-badge');
    if (!badge) return;
    const str = value === null || value === undefined ? '' : String(value).trim();
    badge.textContent = str;
    badge.hidden = str === '';
  }

  return {
    init,
    enhanceOne,
    toggle,
    setOpen,
    setBadge,
    readSavedState,
    writeSavedState,
    clearSavedState,
  };
});
