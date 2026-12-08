/**
 * ==============================================================================
 * 🔽 PIYADE WORLD — TEMA UYUMLU ÖZEL AÇILIR LİSTE BİLEŞENİ (ui-select.js)
 * ==============================================================================
 * - Sitedeki TÜM <select> öğelerini (data-ui="off" / data-ui-select="off" hariç)
 *   ve sonradan eklenenleri MutationObserver ile otomatik yükseltir.
 * - Tarayıcının yerel açılır penceresi (mavi vurgu vb.) yerine cam zeminli,
 *   parlayan seçili satırlı, yay animasyonlu özel liste sunar.
 * - Mobilde (<= 640px) alttan açılan sayfa (bottom sheet) olarak görünür.
 * - Klavye (Yukarı/Aşağı/Home/End/Enter/Boşluk/Esc) ve Türkçe harf toleranslı
 *   yazarak arama, role="listbox" / role="option" / aria-selected erişilebilirliği.
 * - Yerel <select> DOM'da kalır ve her seçimde değeri + change olayı birebir
 *   senkronize edilir; form gönderimleri ve mevcut script'ler bozulmaz.
 * ==============================================================================
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.UiSelect = factory();
    if (typeof document !== 'undefined') {
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => root.UiSelect.init(document));
      } else {
        root.UiSelect.init(document);
      }
    }
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  let uidCounter = 0;
  let observerStarted = false;
  let activeInstance = null;
  let globalListenersBound = false;

  const TR_FOLD = {
    ı: 'i',
    İ: 'i',
    I: 'i',
    ğ: 'g',
    Ğ: 'g',
    ü: 'u',
    Ü: 'u',
    ş: 's',
    Ş: 's',
    ö: 'o',
    Ö: 'o',
    ç: 'c',
    Ç: 'c',
  };

  function normalizeText(str) {
    return String(str || '')
      .replace(/[ıİIğĞüÜşŞöÖçÇ]/g, (ch) => TR_FOLD[ch] || ch)
      .toLowerCase()
      .trim();
  }

  function isMobileViewport() {
    if (typeof window === 'undefined') return false;
    return window.innerWidth <= 640;
  }

  function shouldSkip(select) {
    if (!select || select.tagName !== 'SELECT') return true;
    if (select.multiple || (select.size && Number(select.size) > 1)) return true;
    if (select.getAttribute('data-ui') === 'off' || select.getAttribute('data-ui-select') === 'off') return true;
    if (select.dataset.uiSelectReady === '1') return true;
    return false;
  }

  function detectLang() {
    if (typeof document === 'undefined') return 'tr';
    const l = (document.documentElement.getAttribute('lang') || document.body?.getAttribute('data-lang') || 'tr').toLowerCase();
    return l.startsWith('en') ? 'en' : 'tr';
  }

  function closeActive({ focusTrigger = false } = {}) {
    if (activeInstance) {
      activeInstance.close({ focusTrigger });
    }
  }

  function ensureGlobalListeners() {
    if (globalListenersBound || typeof document === 'undefined') return;
    globalListenersBound = true;

    document.addEventListener('pointerdown', (ev) => {
      if (!activeInstance) return;
      const t = ev.target;
      if (activeInstance.wrap.contains(t) || activeInstance.menu.contains(t)) return;
      activeInstance.close({ focusTrigger: false });
    });

    document.addEventListener('keydown', (ev) => {
      if (!activeInstance) return;
      if (ev.key === 'Escape') {
        ev.preventDefault();
        activeInstance.close({ focusTrigger: true });
      }
    });

    window.addEventListener(
      'resize',
      () => {
        if (activeInstance && activeInstance.isOpen) {
          activeInstance.positionMenu();
        }
      },
      { passive: true }
    );
  }

  function createSelectController(select) {
    select.dataset.uiSelectReady = '1';
    uidCounter += 1;
    const menuId = `uiSelectList_${uidCounter}`;

    const wrap = document.createElement('div');
    wrap.className = 'ui-select-wrap';
    // Önemli boyut/genişlik yardımcı sınıflarını sarmalayıcıya taşı
    for (const cls of ['eco-select', 'eco-select--sm', 'eco-select--xs', 'form-select']) {
      if (select.classList.contains(cls)) wrap.classList.add(cls);
    }

    select.parentNode.insertBefore(wrap, select);
    wrap.appendChild(select);
    select.classList.add('ui-select-native');
    select.setAttribute('tabindex', '-1');
    select.setAttribute('aria-hidden', 'true');

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'ui-select-trigger';
    trigger.setAttribute('data-fx', 'off');
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-controls', menuId);
    const ariaLbl = select.getAttribute('aria-label');
    if (ariaLbl) trigger.setAttribute('aria-label', ariaLbl);

    const labelSpan = document.createElement('span');
    labelSpan.className = 'ui-select-label';

    const chevronSpan = document.createElement('span');
    chevronSpan.className = 'ui-select-chevron';
    chevronSpan.setAttribute('aria-hidden', 'true');
    chevronSpan.innerHTML =
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"></polyline></svg>';

    trigger.appendChild(labelSpan);
    trigger.appendChild(chevronSpan);
    wrap.appendChild(trigger);

    // Mobil arka perde + liste kapsayıcısı (portal olarak document.body'ye takılır ki overflow:hidden kesmesin!)
    const backdrop = document.createElement('div');
    backdrop.className = 'ui-select-backdrop';
    backdrop.hidden = true;

    const menu = document.createElement('div');
    menu.className = 'ui-select-menu';
    menu.id = menuId;
    menu.setAttribute('role', 'listbox');
    menu.setAttribute('tabindex', '-1');
    menu.hidden = true;

    const sheetHead = document.createElement('div');
    sheetHead.className = 'ui-select-sheet-head';
    const sheetTitle = document.createElement('strong');
    sheetTitle.className = 'ui-select-sheet-title';
    const sheetClose = document.createElement('button');
    sheetClose.type = 'button';
    sheetClose.className = 'ui-select-sheet-close';
    sheetClose.setAttribute('data-fx', 'off');
    sheetClose.setAttribute('aria-label', detectLang() === 'en' ? 'Close' : 'Kapat');
    sheetClose.textContent = '✕';
    sheetHead.appendChild(sheetTitle);
    sheetHead.appendChild(sheetClose);

    const optionsList = document.createElement('div');
    optionsList.className = 'ui-select-options';

    menu.appendChild(sheetHead);
    menu.appendChild(optionsList);

    const portalHost = document.body || wrap;
    portalHost.appendChild(backdrop);
    portalHost.appendChild(menu);

    let isOpen = false;
    let highlightedIdx = -1;
    let typeBuffer = '';
    let typeTimer = null;
    let optionEls = [];

    function getEnabledOptions() {
      return optionEls.filter((el) => el.getAttribute('aria-disabled') !== 'true');
    }

    function syncTriggerLabel() {
      const selOpt = select.options && select.selectedIndex >= 0 ? select.options[select.selectedIndex] : null;
      labelSpan.textContent = selOpt ? selOpt.textContent.trim() : '';
      trigger.disabled = Boolean(select.disabled);
      wrap.classList.toggle('is-disabled', Boolean(select.disabled));
      const lbl =
        select.getAttribute('aria-label') ||
        (select.id && document.querySelector(`label[for="${select.id}"]`)?.textContent?.trim()) ||
        (detectLang() === 'en' ? 'Select option' : 'Seçim yap');
      sheetTitle.textContent = lbl;
    }

    function rebuildOptions() {
      optionsList.innerHTML = '';
      optionEls = [];
      const curVal = select.value;

      const appendOption = (opt) => {
        const item = document.createElement('div');
        item.className = 'ui-select-option';
        item.setAttribute('role', 'option');
        item.dataset.value = opt.value;
        item.dataset.search = normalizeText(opt.textContent);
        const isSel = opt.value === curVal;
        item.setAttribute('aria-selected', isSel ? 'true' : 'false');
        item.classList.toggle('is-selected', isSel);
        if (opt.disabled) {
          item.setAttribute('aria-disabled', 'true');
          item.classList.add('is-disabled');
        }
        item.innerHTML = `<span class="ui-select-option-text"></span><span class="ui-select-option-check" aria-hidden="true">${isSel ? '✓' : ''}</span>`;
        item.querySelector('.ui-select-option-text').textContent = opt.textContent.trim();

        item.addEventListener('click', (ev) => {
          ev.stopPropagation();
          if (opt.disabled) return;
          selectValue(opt.value, { closeAfter: true });
        });
        item.addEventListener('pointerenter', () => {
          if (opt.disabled) return;
          const idx = optionEls.indexOf(item);
          if (idx >= 0) setHighlight(idx);
        });

        optionsList.appendChild(item);
        optionEls.push(item);
      };

      Array.from(select.children).forEach((child) => {
        if (child.tagName === 'OPTGROUP') {
          const groupEl = document.createElement('div');
          groupEl.className = 'ui-select-group-label';
          groupEl.textContent = child.label || '';
          optionsList.appendChild(groupEl);
          Array.from(child.children).forEach((opt) => {
            if (opt.tagName === 'OPTION') appendOption(opt);
          });
        } else if (child.tagName === 'OPTION') {
          appendOption(child);
        }
      });

      syncTriggerLabel();
    }

    function setHighlight(idx) {
      optionEls.forEach((el, i) => {
        el.classList.toggle('is-highlighted', i === idx);
      });
      highlightedIdx = idx;
      const target = optionEls[idx];
      if (target && typeof target.scrollIntoView === 'function') {
        target.scrollIntoView({ block: 'nearest' });
      }
    }

    function selectValue(val, { closeAfter = true } = {}) {
      const changed = select.value !== val;
      select.value = val;
      rebuildOptions();
      if (changed) {
        select.dispatchEvent(new Event('input', { bubbles: true }));
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
      if (closeAfter) {
        controller.close({ focusTrigger: true });
      }
    }

    function positionMenu() {
      const mobile = isMobileViewport();
      menu.classList.toggle('is-mobile-sheet', mobile);
      backdrop.hidden = !mobile || !isOpen;
      if (mobile) {
        menu.style.left = '';
        menu.style.top = '';
        menu.style.width = '';
        menu.style.minWidth = '';
        return;
      }

      const rect = trigger.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const desiredW = Math.max(rect.width, 168);
      const maxLeft = Math.max(8, vw - desiredW - 10);
      const left = Math.max(8, Math.min(rect.left, maxLeft));

      menu.style.minWidth = `${Math.round(desiredW)}px`;
      menu.style.width = `${Math.round(desiredW)}px`;
      menu.style.left = `${Math.round(left)}px`;

      const menuH = Math.min(300, menu.scrollHeight || 220);
      const spaceBelow = vh - rect.bottom - 12;
      const spaceAbove = rect.top - 12;
      const openUp = spaceBelow < menuH && spaceAbove > spaceBelow;

      menu.classList.toggle('is-above', openUp);
      if (openUp) {
        menu.style.top = `${Math.max(8, Math.round(rect.top - menuH - 6))}px`;
      } else {
        menu.style.top = `${Math.round(rect.bottom + 6)}px`;
      }
    }

    function moveHighlight(step) {
      const enabled = getEnabledOptions();
      if (enabled.length === 0) return;
      const curEl = optionEls[highlightedIdx];
      let pos = enabled.indexOf(curEl);
      if (pos < 0) pos = step > 0 ? 0 : enabled.length - 1;
      else pos = (pos + step + enabled.length) % enabled.length;
      const nextIdx = optionEls.indexOf(enabled[pos]);
      setHighlight(nextIdx);
    }

    function handleTypeAhead(key) {
      if (!key || key.length !== 1 || key === ' ') return;
      typeBuffer += normalizeText(key);
      clearTimeout(typeTimer);
      typeTimer = setTimeout(() => {
        typeBuffer = '';
      }, 650);

      const enabled = getEnabledOptions();
      const match =
        enabled.find((el) => (el.dataset.search || '').startsWith(typeBuffer)) ||
        enabled.find((el) => (el.dataset.search || '').includes(typeBuffer));
      if (match) {
        setHighlight(optionEls.indexOf(match));
      }
    }

    const controller = {
      select,
      wrap,
      trigger,
      menu,
      get isOpen() {
        return isOpen;
      },
      refresh() {
        rebuildOptions();
      },
      positionMenu,
      open() {
        if (isOpen || select.disabled) return;
        if (activeInstance && activeInstance !== controller) {
          activeInstance.close({ focusTrigger: false });
        }
        rebuildOptions();
        isOpen = true;
        activeInstance = controller;
        menu.hidden = false;
        wrap.classList.add('is-open');
        trigger.setAttribute('aria-expanded', 'true');
        positionMenu();

        const selIdx = optionEls.findIndex((el) => el.getAttribute('aria-selected') === 'true');
        setHighlight(selIdx >= 0 ? selIdx : 0);
        requestAnimationFrame(() => menu.classList.add('is-visible'));
      },
      close({ focusTrigger = false } = {}) {
        if (!isOpen) return;
        isOpen = false;
        if (activeInstance === controller) activeInstance = null;
        menu.classList.remove('is-visible');
        menu.hidden = true;
        backdrop.hidden = true;
        wrap.classList.remove('is-open');
        trigger.setAttribute('aria-expanded', 'false');
        if (focusTrigger) {
          try {
            trigger.focus();
          } catch (_) {}
        }
      },
      destroy() {
        controller.close({ focusTrigger: false });
        backdrop.remove();
        menu.remove();
      },
    };

    trigger.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (isOpen) controller.close({ focusTrigger: false });
      else controller.open();
    });

    trigger.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowDown') {
        ev.preventDefault();
        if (!isOpen) controller.open();
        else moveHighlight(1);
      } else if (ev.key === 'ArrowUp') {
        ev.preventDefault();
        if (!isOpen) controller.open();
        else moveHighlight(-1);
      } else if (ev.key === 'Home' && isOpen) {
        ev.preventDefault();
        const enabled = getEnabledOptions();
        if (enabled[0]) setHighlight(optionEls.indexOf(enabled[0]));
      } else if (ev.key === 'End' && isOpen) {
        ev.preventDefault();
        const enabled = getEnabledOptions();
        if (enabled.length) setHighlight(optionEls.indexOf(enabled[enabled.length - 1]));
      } else if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        if (!isOpen) {
          controller.open();
        } else if (highlightedIdx >= 0 && optionEls[highlightedIdx]) {
          const el = optionEls[highlightedIdx];
          if (el.getAttribute('aria-disabled') !== 'true') {
            selectValue(el.dataset.value, { closeAfter: true });
          }
        }
      } else if (ev.key === 'Tab' && isOpen) {
        controller.close({ focusTrigger: false });
      } else if (ev.key.length === 1 && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
        if (!isOpen) controller.open();
        handleTypeAhead(ev.key);
      }
    });

    backdrop.addEventListener('click', () => controller.close({ focusTrigger: true }));
    sheetClose.addEventListener('click', () => controller.close({ focusTrigger: true }));

    // Yerel select dışarıdan programatik değiştirilirse etiketi güncelle
    select.addEventListener('change', () => rebuildOptions());

    // <option> öğeleri dinamik eklenir/silinirse otomatik yenile
    if (typeof MutationObserver === 'function') {
      const optObs = new MutationObserver(() => rebuildOptions());
      optObs.observe(select, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'selected'] });
    }

    select._uiSelectController = controller;
    rebuildOptions();
    return controller;
  }

  function enhanceSelect(select) {
    if (shouldSkip(select) || !select.parentNode) return null;
    ensureGlobalListeners();
    return createSelectController(select);
  }

  function refresh(select) {
    if (select && select._uiSelectController) {
      select._uiSelectController.refresh();
    }
  }

  function init(scope) {
    const rootNode = scope || (typeof document !== 'undefined' ? document : null);
    if (!rootNode || typeof rootNode.querySelectorAll !== 'function') return 0;
    ensureGlobalListeners();
    const list = rootNode.querySelectorAll('select');
    let count = 0;
    list.forEach((el) => {
      if (enhanceSelect(el)) count += 1;
    });

    if (!observerStarted && typeof document !== 'undefined' && typeof MutationObserver === 'function' && document.body) {
      observerStarted = true;
      const mo = new MutationObserver((mutations) => {
        for (const m of mutations) {
          for (const node of m.addedNodes) {
            if (!node || node.nodeType !== 1) continue;
            if (node.matches && node.matches('select')) {
              enhanceSelect(node);
            } else if (node.querySelectorAll) {
              node.querySelectorAll('select').forEach(enhanceSelect);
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
    enhanceSelect,
    refresh,
    closeActive,
    normalizeText,
  };
});
