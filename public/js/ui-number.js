/**
 * ==============================================================================
 * 🔢 PIYADE WORLD — TEMA UYUMLU SAYI KUTUSU BİLEŞENİ (ui-number.js)
 * ==============================================================================
 * - Sitedeki TÜM <input type="number"> öğelerini (ve sonradan eklenenleri
 *   MutationObserver ile) otomatik olarak yükseltir.
 * - Tarayıcının yerel yukarı/aşağı iğne okları CSS ile gizlenir; yerine kutunun
 *   sağında tema uyumlu "−" ve "+" cam düğmeler yerleştirilir.
 * - min / max / step uyumu, hassas ondalık yuvarlama, basılı tutunca hızlanan
 *   tekrar, Shift ile x10 adım, klavye Yukarı/Aşağı, sınır kıstırma ve isteğe
 *   bağlı binlik ayraç önizlemesi.
 * - Hariç tutmak için: data-ui="off" veya data-ui-number="off".
 * ==============================================================================
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.UiNumber = factory();
    if (typeof document !== 'undefined') {
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => root.UiNumber.init(document));
      } else {
        root.UiNumber.init(document);
      }
    }
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  let observerStarted = false;

  function getPrecision(step) {
    const str = String(step || '1');
    const idx = str.indexOf('.');
    return idx >= 0 ? Math.min(6, str.length - idx - 1) : 0;
  }

  function parseNumericAttr(el, name) {
    if (!el || !el.hasAttribute(name)) return null;
    const raw = el.getAttribute(name);
    if (raw === null || raw === '' || raw === 'any') return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  }

  function clampAndRound(val, { min = null, max = null, step = 1 } = {}) {
    let n = Number(val);
    if (!Number.isFinite(n)) n = min !== null ? min : 0;
    if (min !== null && n < min) n = min;
    if (max !== null && n > max) n = max;
    const prec = getPrecision(step);
    const factor = Math.pow(10, prec);
    return Math.round(n * factor) / factor;
  }

  function computeNextValue(currentRaw, deltaDir, { min = null, max = null, step = 1, shift = false } = {}) {
    const baseStep = Number.isFinite(Number(step)) && Number(step) > 0 ? Number(step) : 1;
    const mult = shift ? 10 : 1;
    const hasCurrent = currentRaw !== '' && currentRaw !== null && currentRaw !== undefined && Number.isFinite(Number(currentRaw));
    let cur = hasCurrent ? Number(currentRaw) : min !== null ? min : 0;
    if (!hasCurrent && deltaDir > 0 && min !== null) {
      // Boş alandan "+" basıldığında alt sınırdan başlat
      return clampAndRound(min, { min, max, step: baseStep });
    }
    const next = cur + deltaDir * baseStep * mult;
    return clampAndRound(next, { min, max, step: baseStep });
  }

  function formatDisplayValue(val, lang = 'tr') {
    const n = Number(val);
    if (!Number.isFinite(n)) return '';
    return n.toLocaleString(lang === 'en' ? 'en-US' : 'tr-TR', { maximumFractionDigits: 4 });
  }

  function shouldSkip(input) {
    if (!input || input.tagName !== 'INPUT') return true;
    if (String(input.type || '').toLowerCase() !== 'number') return true;
    if (input.getAttribute('data-ui') === 'off' || input.getAttribute('data-ui-number') === 'off') return true;
    if (input.dataset.uiNumberReady === '1') return true;
    return false;
  }

  function detectLang() {
    if (typeof document === 'undefined') return 'tr';
    const l = (document.documentElement.getAttribute('lang') || document.body?.getAttribute('data-lang') || 'tr').toLowerCase();
    return l.startsWith('en') ? 'en' : 'tr';
  }

  function syncButtonStates(input, decBtn, incBtn, fmtHintEl) {
    const min = parseNumericAttr(input, 'min');
    const max = parseNumericAttr(input, 'max');
    const cur = input.value === '' ? null : Number(input.value);
    const disabled = Boolean(input.disabled || input.readOnly);

    decBtn.disabled = disabled || (cur !== null && min !== null && cur <= min);
    incBtn.disabled = disabled || (cur !== null && max !== null && cur >= max);

    if (fmtHintEl) {
      const hasFmt = input.getAttribute('data-format') === 'thousands' && cur !== null && Number.isFinite(cur);
      fmtHintEl.textContent = hasFmt ? formatDisplayValue(cur, detectLang()) : '';
      fmtHintEl.hidden = !hasFmt;
    }
  }

  function enhanceInput(input) {
    if (shouldSkip(input) || !input.parentNode) return null;
    input.dataset.uiNumberReady = '1';
    input.classList.add('ui-number-input');

    const lang = detectLang();
    const wrap = document.createElement('div');
    wrap.className = 'ui-number-wrap';
    if (input.classList.contains('form-control-sm') || input.classList.contains('eco-input--sm')) {
      wrap.classList.add('ui-number-wrap--sm');
    }

    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);

    const fmtHint = document.createElement('span');
    fmtHint.className = 'ui-number-formatted';
    fmtHint.hidden = true;
    fmtHint.setAttribute('aria-hidden', 'true');
    wrap.appendChild(fmtHint);

    const controls = document.createElement('div');
    controls.className = 'ui-number-controls';

    const decBtn = document.createElement('button');
    decBtn.type = 'button';
    decBtn.className = 'ui-number-btn ui-number-btn--dec';
    decBtn.setAttribute('data-fx', 'off');
    decBtn.setAttribute('tabindex', '-1');
    decBtn.setAttribute('aria-label', lang === 'en' ? 'Decrease value' : 'Değeri azalt');
    decBtn.textContent = '−';

    const incBtn = document.createElement('button');
    incBtn.type = 'button';
    incBtn.className = 'ui-number-btn ui-number-btn--inc';
    incBtn.setAttribute('data-fx', 'off');
    incBtn.setAttribute('tabindex', '-1');
    incBtn.setAttribute('aria-label', lang === 'en' ? 'Increase value' : 'Değeri artır');
    incBtn.textContent = '+';

    controls.appendChild(decBtn);
    controls.appendChild(incBtn);
    wrap.appendChild(controls);

    const stepOnce = (dir, shiftKey) => {
      if (input.disabled || input.readOnly) return;
      const min = parseNumericAttr(input, 'min');
      const max = parseNumericAttr(input, 'max');
      const step = parseNumericAttr(input, 'step') || 1;
      const next = computeNextValue(input.value, dir, { min, max, step, shift: Boolean(shiftKey) });
      const prec = getPrecision(step);
      const nextStr = prec > 0 ? next.toFixed(prec).replace(/\.?0+$/, '') || '0' : String(next);
      if (input.value !== nextStr) {
        input.value = nextStr;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
      syncButtonStates(input, decBtn, incBtn, fmtHint);
    };

    const bindHold = (btn, dir) => {
      let holdTimer = null;
      let repeatTimer = null;
      let ticks = 0;

      const stop = () => {
        if (holdTimer) {
          clearTimeout(holdTimer);
          holdTimer = null;
        }
        if (repeatTimer) {
          clearTimeout(repeatTimer);
          repeatTimer = null;
        }
        ticks = 0;
      };

      const scheduleNext = (shiftKey) => {
        ticks += 1;
        // Basılı tutunca hızlanan tekrar (120ms -> 36ms)
        const delay = Math.max(36, 125 - ticks * 9);
        repeatTimer = setTimeout(() => {
          stepOnce(dir, shiftKey);
          if (!btn.disabled) scheduleNext(shiftKey);
          else stop();
        }, delay);
      };

      btn.addEventListener('pointerdown', (ev) => {
        if (ev.button !== 0 && ev.pointerType === 'mouse') return;
        ev.preventDefault();
        stop();
        const shiftKey = ev.shiftKey;
        stepOnce(dir, shiftKey);
        holdTimer = setTimeout(() => {
          scheduleNext(shiftKey);
        }, 360);
      });

      btn.addEventListener('pointerup', stop);
      btn.addEventListener('pointerleave', stop);
      btn.addEventListener('pointercancel', stop);
      btn.addEventListener('click', (ev) => {
        // Klavyeden veya sentetik .click() çağrısından gelirse adım at
        if (ev.detail === 0) {
          stepOnce(dir, ev.shiftKey);
        }
      });
    };

    bindHold(decBtn, -1);
    bindHold(incBtn, 1);

    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowUp') {
        ev.preventDefault();
        stepOnce(1, ev.shiftKey);
      } else if (ev.key === 'ArrowDown') {
        ev.preventDefault();
        stepOnce(-1, ev.shiftKey);
      }
    });

    input.addEventListener('blur', () => {
      if (input.value === '') {
        syncButtonStates(input, decBtn, incBtn, fmtHint);
        return;
      }
      const min = parseNumericAttr(input, 'min');
      const max = parseNumericAttr(input, 'max');
      const step = parseNumericAttr(input, 'step') || 1;
      const clamped = clampAndRound(input.value, { min, max, step });
      const prec = getPrecision(step);
      const nextStr = prec > 0 ? clamped.toFixed(prec).replace(/\.?0+$/, '') || '0' : String(clamped);
      if (input.value !== nextStr) {
        input.value = nextStr;
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
      syncButtonStates(input, decBtn, incBtn, fmtHint);
    });

    input.addEventListener('input', () => syncButtonStates(input, decBtn, incBtn, fmtHint));
    input.addEventListener('change', () => syncButtonStates(input, decBtn, incBtn, fmtHint));

    if (typeof MutationObserver === 'function') {
      const attrObs = new MutationObserver(() => syncButtonStates(input, decBtn, incBtn, fmtHint));
      attrObs.observe(input, { attributes: true, attributeFilter: ['disabled', 'readonly', 'min', 'max', 'step'] });
    }

    syncButtonStates(input, decBtn, incBtn, fmtHint);
    return wrap;
  }

  function init(scope) {
    const rootNode = scope || (typeof document !== 'undefined' ? document : null);
    if (!rootNode || typeof rootNode.querySelectorAll !== 'function') return 0;
    const list = rootNode.querySelectorAll('input[type="number"]');
    let count = 0;
    list.forEach((el) => {
      if (enhanceInput(el)) count += 1;
    });

    if (!observerStarted && typeof document !== 'undefined' && typeof MutationObserver === 'function' && document.body) {
      observerStarted = true;
      const mo = new MutationObserver((mutations) => {
        for (const m of mutations) {
          for (const node of m.addedNodes) {
            if (!node || node.nodeType !== 1) continue;
            if (node.matches && node.matches('input[type="number"]')) {
              enhanceInput(node);
            } else if (node.querySelectorAll) {
              node.querySelectorAll('input[type="number"]').forEach(enhanceInput);
            }
          }
        }
      });
      mo.observe(document.body, { childList: true, subtree: true });
    }

    return count;
  }

  return {
    init,
    enhanceInput,
    computeNextValue,
    clampAndRound,
    formatDisplayValue,
  };
});
