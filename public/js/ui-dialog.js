/**
 * ==============================================================================
 * 💬 PIYADE WORLD — TEMA UYUMLU ERİŞİLEBİLİR ONAY / BİLGİ PENCERESİ (ui-dialog.js)
 * ==============================================================================
 * - Tarayıcı varsayılanı alert/confirm/prompt yerine Promise döndüren özel modal sunar.
 * - Klavye odak tuzağı (Tab / Shift+Tab), Escape ile iptal, geri odaklama (focus restore).
 * - Yıkıcı onaylarda 'danger' kırmızı varyant; onay düğmesi data-fx ile D bölümü efektini kullanır.
 * ==============================================================================
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    const api = factory();
    root.UiDialog = api;
    root.confirmDialog = api.confirmDialog;
    root.alertDialog = api.alertDialog;
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  function detectLang() {
    if (typeof document !== 'undefined') {
      const l =
        (document.body && document.body.getAttribute('data-lang')) ||
        (document.documentElement && document.documentElement.getAttribute('lang')) ||
        'tr';
      if (String(l).toLowerCase().startsWith('en')) return 'en';
    }
    return 'tr';
  }

  function getDefaults(lang, variant) {
    if (lang === 'en') {
      return {
        title: variant === 'danger' ? 'Confirm Action' : 'Confirmation',
        alertTitle: 'Notice',
        confirmText: variant === 'danger' ? 'Confirm' : 'Continue',
        cancelText: 'Cancel',
        okText: 'OK',
      };
    }
    return {
      title: variant === 'danger' ? 'İşlemi Onayla' : 'Onay Gerekli',
      alertTitle: 'Bilgilendirme',
      confirmText: variant === 'danger' ? 'Onayla' : 'Devam Et',
      cancelText: 'Vazgeç',
      okText: 'Tamam',
    };
  }

  let activeResolver = null;
  let activeCleanup = null;

  function openDialog({
    mode = 'confirm',
    title = '',
    message = '',
    confirmText = '',
    cancelText = '',
    variant = 'default',
  } = {}) {
    if (typeof document === 'undefined' || !document.body) {
      return Promise.resolve(mode === 'confirm' ? false : undefined);
    }

    // Açık başka diyalog varsa nazikçe kapat
    if (typeof activeCleanup === 'function') {
      activeCleanup(mode === 'confirm' ? false : undefined);
    }

    const lang = detectLang();
    const defs = getDefaults(lang, variant);
    const isDanger = variant === 'danger';
    const prevFocus = document.activeElement;

    return new Promise((resolve) => {
      activeResolver = resolve;

      const backdrop = document.createElement('div');
      backdrop.className = 'ui-dialog-backdrop';
      backdrop.setAttribute('data-ui-dialog', 'true');

      const card = document.createElement('div');
      card.className = `ui-dialog-card${isDanger ? ' is-danger' : ''}`;
      card.setAttribute('role', 'alertdialog');
      card.setAttribute('aria-modal', 'true');
      const uid = `ui-dlg-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      card.setAttribute('aria-labelledby', `${uid}-title`);
      card.setAttribute('aria-describedby', `${uid}-msg`);

      const header = document.createElement('div');
      header.className = 'ui-dialog-header';

      const iconEl = document.createElement('span');
      iconEl.className = `ui-dialog-icon${isDanger ? ' is-danger' : ''}`;
      iconEl.setAttribute('aria-hidden', 'true');
      iconEl.textContent = isDanger ? '⚠️' : '✨';

      const titleEl = document.createElement('h3');
      titleEl.id = `${uid}-title`;
      titleEl.className = 'ui-dialog-title';
      titleEl.textContent = title || (mode === 'alert' ? defs.alertTitle : defs.title);

      header.append(iconEl, titleEl);

      const bodyEl = document.createElement('p');
      bodyEl.id = `${uid}-msg`;
      bodyEl.className = 'ui-dialog-message';
      bodyEl.textContent = String(message || '');

      const actions = document.createElement('div');
      actions.className = 'ui-dialog-actions';

      let cancelBtn = null;
      if (mode === 'confirm') {
        cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'btn btn-secondary btn-sm ui-dialog-cancel';
        cancelBtn.setAttribute('data-fx', 'off');
        cancelBtn.textContent = cancelText || defs.cancelText;
        actions.appendChild(cancelBtn);
      }

      const confirmBtn = document.createElement('button');
      confirmBtn.type = 'button';
      confirmBtn.className = `btn ${isDanger ? 'btn-danger' : 'btn-primary'} btn-sm ui-dialog-confirm`;
      confirmBtn.setAttribute('data-fx', isDanger ? 'danger' : 'confirm');
      confirmBtn.textContent =
        confirmText || (mode === 'alert' ? defs.okText : defs.confirmText);
      actions.appendChild(confirmBtn);

      card.append(header, bodyEl, actions);
      backdrop.appendChild(card);
      document.body.appendChild(backdrop);

      const focusables = [cancelBtn, confirmBtn].filter(Boolean);

      let closed = false;
      function closeWith(result) {
        if (closed) return;
        closed = true;
        document.removeEventListener('keydown', onKeyDown, true);
        if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
        activeCleanup = null;
        activeResolver = null;
        if (prevFocus && typeof prevFocus.focus === 'function') {
          try {
            prevFocus.focus();
          } catch (_) {}
        }
        resolve(result);
      }
      activeCleanup = closeWith;

      function onKeyDown(ev) {
        if (ev.key === 'Escape') {
          ev.preventDefault();
          closeWith(mode === 'confirm' ? false : undefined);
          return;
        }
        if (ev.key === 'Tab' && focusables.length > 0) {
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (ev.shiftKey) {
            if (document.activeElement === first || !card.contains(document.activeElement)) {
              ev.preventDefault();
              last.focus();
            }
          } else if (document.activeElement === last || !card.contains(document.activeElement)) {
            ev.preventDefault();
            first.focus();
          }
        }
      }

      document.addEventListener('keydown', onKeyDown, true);

      backdrop.addEventListener('click', (ev) => {
        if (ev.target === backdrop) {
          closeWith(mode === 'confirm' ? false : undefined);
        }
      });

      if (cancelBtn) {
        cancelBtn.addEventListener('click', () => closeWith(false));
      }
      confirmBtn.addEventListener('click', () => closeWith(mode === 'confirm' ? true : undefined));

      // Yıkıcı onaylarda güvenli varsayılan olarak iptale, diğerlerinde onaya odaklan
      const initialFocusTarget = isDanger && cancelBtn ? cancelBtn : confirmBtn;
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => {
          backdrop.classList.add('is-open');
          if (initialFocusTarget && typeof initialFocusTarget.focus === 'function') {
            initialFocusTarget.focus();
          }
        });
      } else {
        backdrop.classList.add('is-open');
        if (initialFocusTarget && typeof initialFocusTarget.focus === 'function') {
          initialFocusTarget.focus();
        }
      }
    });
  }

  function confirmDialog(optionsOrMessage) {
    if (typeof optionsOrMessage === 'string') {
      return openDialog({ mode: 'confirm', message: optionsOrMessage });
    }
    return openDialog(Object.assign({ mode: 'confirm' }, optionsOrMessage || {}));
  }

  function alertDialog(optionsOrMessage) {
    if (typeof optionsOrMessage === 'string') {
      return openDialog({ mode: 'alert', message: optionsOrMessage });
    }
    return openDialog(Object.assign({ mode: 'alert' }, optionsOrMessage || {}));
  }

  return {
    confirmDialog,
    alertDialog,
  };
});
