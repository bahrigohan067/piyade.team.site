/**
 * ==============================================================================
 * 📎 PIYADE WORLD — KUTUSUZ TEMA UYUMLU DOSYA SEÇİMİ (ui-file.js)
 * ==============================================================================
 * - Sayfadaki ve sonradan eklenen (MutationObserver) tüm <input type="file">
 *   öğelerini otomatik olarak kutusuz, çerçevesiz, tema uyumlu yazı görünümüne çevirir.
 * - Özel arayüzü olan alanlar (ör. sohbet 📎 düğmesi) data-ui-file="off" ile hariç tutulur.
 * - Yerel input görsel olarak gizli (.ui-file-native) fakat klavye ve ekran okuyucu
 *   erişimine açık kalır; seçim değişiklikleri aria-live="polite" ile duyurulur.
 * - Mevcut Orbital Loader, XHR, FormData ve magic-byte doğrulaması aynen çalışır.
 * ==============================================================================
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.UiFile = factory();
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  let idCounter = 0;

  function detectLang(el) {
    if (el && typeof el.closest === 'function') {
      const langHost = el.closest('[lang], [data-lang]');
      const l = langHost && (langHost.getAttribute('data-lang') || langHost.getAttribute('lang'));
      if (l && String(l).toLowerCase().startsWith('en')) return 'en';
    }
    if (typeof document !== 'undefined') {
      const bodyLang = document.body && document.body.getAttribute('data-lang');
      const htmlLang = document.documentElement && document.documentElement.getAttribute('lang');
      const picked = bodyLang || htmlLang || 'tr';
      if (String(picked).toLowerCase().startsWith('en')) return 'en';
    }
    return 'tr';
  }

  function getStrings(lang) {
    if (lang === 'en') {
      return {
        choose: 'Choose file',
        chooseMultiple: 'Choose files',
        empty: 'No file selected',
        clear: 'Remove',
        clearAria: 'Clear selected file',
        multipleSummary: '{count} files selected',
        maxSizePrefix: 'max',
      };
    }
    return {
      choose: 'Dosya seç',
      chooseMultiple: 'Dosya seç',
      empty: 'Dosya seçilmedi',
      clear: 'Kaldır',
      clearAria: 'Seçili dosyayı kaldır',
      multipleSummary: '{count} dosya seçildi',
      maxSizePrefix: 'en çok',
    };
  }

  function formatFileSize(bytes) {
    const n = Number(bytes);
    if (!Number.isFinite(n) || n < 0) return '0 B';
    if (n < 1024) return `${Math.round(n)} B`;
    if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
    return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  }

  function buildAcceptHint(acceptAttr, maxMbAttr, lang = 'tr') {
    const parts = [];
    if (typeof acceptAttr === 'string' && acceptAttr.trim()) {
      const tokens = acceptAttr
        .split(',')
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean);
      const exts = [];
      const pushExt = (label) => {
        if (!exts.includes(label)) exts.push(label);
      };
      for (const tok of tokens) {
        if (tok === 'image/png' || tok === '.png') pushExt('PNG');
        else if (tok === 'image/jpeg' || tok === '.jpg' || tok === '.jpeg') pushExt('JPG');
        else if (tok === 'image/webp' || tok === '.webp') pushExt('WEBP');
        else if (tok === 'image/gif' || tok === '.gif') pushExt('GIF');
        else if (tok === 'application/pdf' || tok === '.pdf') pushExt('PDF');
        else if (tok === 'text/plain' || tok === '.txt') pushExt('TXT');
        else if (tok === 'video/mp4' || tok === '.mp4') pushExt('MP4');
        else if (tok === 'video/webm' || tok === '.webm') pushExt('WEBM');
        else if (tok.startsWith('.')) pushExt(tok.slice(1).toUpperCase());
      }
      if (exts.length > 0) parts.push(exts.join(', '));
    }
    const maxMb = Number(maxMbAttr);
    if (Number.isFinite(maxMb) && maxMb > 0) {
      const s = getStrings(lang);
      parts.push(`${s.maxSizePrefix} ${maxMb} MB`);
    }
    return parts.join(' • ');
  }

  function summarizeFiles(filesList, lang = 'tr') {
    const s = getStrings(lang);
    const files = Array.from(filesList || []);
    if (files.length === 0) {
      return { hasFiles: false, text: s.empty };
    }
    if (files.length === 1) {
      const f = files[0];
      return {
        hasFiles: true,
        text: `${f.name || 'file'} (${formatFileSize(f.size)})`,
      };
    }
    const totalBytes = files.reduce((acc, f) => acc + (Number(f.size) || 0), 0);
    const label = s.multipleSummary.replace('{count}', String(files.length));
    return {
      hasFiles: true,
      text: `${label} (${formatFileSize(totalBytes)})`,
    };
  }

  function shouldEnhance(input) {
    if (!input || input.tagName !== 'INPUT') return false;
    if (String(input.type || '').toLowerCase() !== 'file') return false;
    if (input.getAttribute('data-ui-file') === 'off') return false;
    if (input.dataset && input.dataset.uiFileEnhanced === 'true') return false;
    return true;
  }

  function updateWidgetState(input) {
    if (!input || !input._uiFileRefs) return;
    const { statusEl, clearBtn, wrapper, lang } = input._uiFileRefs;
    const summary = summarizeFiles(input.files, lang);
    statusEl.textContent = summary.text;
    statusEl.classList.toggle('has-file', summary.hasFiles);
    clearBtn.hidden = !summary.hasFiles || Boolean(input.disabled);
    wrapper.classList.toggle('has-file', summary.hasFiles);
    wrapper.classList.toggle('is-disabled', Boolean(input.disabled));
  }

  function enhanceFileInput(input) {
    if (!shouldEnhance(input) || typeof document === 'undefined') return null;

    const lang = detectLang(input);
    const s = getStrings(lang);
    const isMultiple = Boolean(input.multiple);

    if (!input.id) {
      idCounter += 1;
      input.id = `ui-file-input-${idCounter}`;
    }

    input.dataset.uiFileEnhanced = 'true';
    // Yerel kutu görünümü veren .form-control sınıfı varsa temizle
    if (input.classList) {
      input.classList.remove('form-control');
      input.classList.add('ui-file-native');
    }

    const wrapper = document.createElement('div');
    wrapper.className = 'ui-file';
    wrapper.setAttribute('data-ui-file-widget', 'true');

    const trigger = document.createElement('label');
    trigger.className = 'ui-file-trigger';
    trigger.setAttribute('for', input.id);

    const iconSpan = document.createElement('span');
    iconSpan.className = 'ui-file-icon';
    iconSpan.setAttribute('aria-hidden', 'true');
    iconSpan.textContent = '📎';

    const labelSpan = document.createElement('span');
    labelSpan.className = 'ui-file-trigger-text';
    labelSpan.textContent =
      input.getAttribute('data-ui-file-label') || (isMultiple ? s.chooseMultiple : s.choose);

    trigger.append(iconSpan, labelSpan);

    const statusEl = document.createElement('span');
    statusEl.className = 'ui-file-status';
    statusEl.setAttribute('aria-live', 'polite');
    statusEl.textContent = s.empty;

    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'ui-file-clear';
    clearBtn.setAttribute('data-fx', 'off');
    clearBtn.setAttribute('aria-label', s.clearAria);
    clearBtn.textContent = `✕ ${s.clear}`;
    clearBtn.hidden = true;

    const customHint = input.getAttribute('data-ui-file-hint');
    const maxMbAttr = input.getAttribute('data-ui-file-max-mb');
    const hintText =
      customHint !== null
        ? customHint.trim()
        : buildAcceptHint(input.getAttribute('accept') || '', maxMbAttr || '5', lang);

    const parent = input.parentNode;
    if (parent) {
      parent.insertBefore(wrapper, input);
    }

    wrapper.appendChild(input);
    wrapper.appendChild(trigger);
    wrapper.appendChild(statusEl);
    wrapper.appendChild(clearBtn);

    if (hintText) {
      const hintEl = document.createElement('span');
      hintEl.className = 'ui-file-hint';
      hintEl.textContent = hintText;
      wrapper.appendChild(hintEl);
    }

    input._uiFileRefs = { wrapper, trigger, statusEl, clearBtn, lang };

    input.addEventListener('change', () => {
      updateWidgetState(input);
    });

    clearBtn.addEventListener('click', (ev) => {
      ev.preventDefault();
      if (input.disabled) return;
      input.value = '';
      updateWidgetState(input);
      input.dispatchEvent(new Event('change', { bubbles: true }));
      input.focus();
    });

    if (input.form) {
      input.form.addEventListener('reset', () => {
        setTimeout(() => updateWidgetState(input), 0);
      });
    }

    updateWidgetState(input);
    return wrapper;
  }

  function scanContainer(rootEl) {
    if (!rootEl || typeof rootEl.querySelectorAll !== 'function') return 0;
    let count = 0;
    if (shouldEnhance(rootEl)) {
      enhanceFileInput(rootEl);
      count += 1;
    }
    const inputs = rootEl.querySelectorAll('input[type="file"]:not([data-ui-file="off"])');
    inputs.forEach((inp) => {
      if (shouldEnhance(inp)) {
        enhanceFileInput(inp);
        count += 1;
      }
    });
    return count;
  }

  let observerStarted = false;
  function initUiFiles() {
    if (typeof document === 'undefined') return;
    scanContainer(document);

    if (!observerStarted && typeof MutationObserver === 'function' && document.body) {
      observerStarted = true;
      const obs = new MutationObserver((mutations) => {
        for (const m of mutations) {
          for (const node of m.addedNodes || []) {
            if (node && node.nodeType === 1) {
              scanContainer(node);
            }
          }
        }
      });
      obs.observe(document.body, { childList: true, subtree: true });
    }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initUiFiles);
    } else {
      initUiFiles();
    }
  }

  return {
    formatFileSize,
    buildAcceptHint,
    summarizeFiles,
    enhanceFileInput,
    refresh: updateWidgetState,
    scanContainer,
    init: initUiFiles,
  };
});
