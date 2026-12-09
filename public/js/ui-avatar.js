/**
 * Ortak Avatar Bileşeni (public/js/ui-avatar.js)
 *
 * Tüm sitedeki profil fotoğraflarını tek bir sabit boyutlu, taşmasız,
 * kırık görselde otomatik baş harf/ikon yedeğine düşen bileşende birleştirir.
 *
 * Boyut sınıfları: xs (24), sm (32), md (40), lg (56), xl (96).
 * Hiçbir satırda negatif margin veya akış dışı taşma oluşmaz.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.UiAvatar = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  const SIZES = Object.freeze({
    xs: 24,
    sm: 32,
    md: 40,
    lg: 56,
    xl: 96,
  });

  const FALLBACK_SVG =
    '<svg class="ui-avatar-fallback-icon" viewBox="0 0 24 24" width="60%" height="60%" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<circle cx="12" cy="8.5" r="3.5"></circle>' +
    '<path d="M5.5 19.5a6.5 6.5 0 0 1 13 0"></path>' +
    '</svg>';

  function escapeHtml(val) {
    return String(val == null ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function sanitizeUrl(src) {
    const raw = typeof src === 'string' ? src.trim() : '';
    if (!raw) return '';
    if (/^(https?:\/\/|\/(?!\/))/i.test(raw)) return raw;
    return '';
  }

  function resolveSizeKey(size) {
    if (typeof size === 'string' && SIZES[size]) return size;
    if (typeof size === 'number' && Number.isFinite(size)) {
      if (size <= 26) return 'xs';
      if (size <= 36) return 'sm';
      if (size <= 48) return 'md';
      if (size <= 72) return 'lg';
      return 'xl';
    }
    return 'md';
  }

  function extractInitial(name) {
    const clean = typeof name === 'string' ? name.trim() : '';
    if (!clean) return '';
    try {
      return clean.charAt(0).toLocaleUpperCase('tr-TR');
    } catch (_) {
      return clean.charAt(0).toUpperCase();
    }
  }

  function activateFallback(imgEl) {
    if (!imgEl || !imgEl.closest) return;
    const rootEl = imgEl.closest('[data-ui-avatar="1"]');
    if (!rootEl) return;
    imgEl.hidden = true;
    imgEl.classList.add('is-broken');
    const fb = rootEl.querySelector('.ui-avatar-fallback');
    if (fb) fb.hidden = false;
  }

  function renderHtml(opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    const sizeKey = resolveSizeKey(o.size);
    const px = Number.isFinite(Number(o.customPx)) && Number(o.customPx) >= 16
      ? Math.round(Number(o.customPx))
      : SIZES[sizeKey];
    const safeSrc = sanitizeUrl(o.src);
    const name = typeof o.name === 'string' ? o.name.trim() : '';
    const decorative = Boolean(o.decorative);
    const altText = decorative ? '' : (typeof o.alt === 'string' ? o.alt : name);
    const initial = extractInitial(name);
    const useIconFallback = Boolean(o.iconFallback) || !initial;
    const loading = o.loading === 'eager' ? 'eager' : 'lazy';

    const classes = ['ui-avatar', `ui-avatar--${sizeKey}`];
    if (o.ring) classes.push('ui-avatar--ring');
    if (o.ringAnim === 'spin') classes.push('ui-avatar--ring-spin');
    if (o.ringAnim === 'pulse') classes.push('ui-avatar--ring-pulse');
    if (o.glow) classes.push('ui-avatar--glow');
    if (typeof o.extraClass === 'string' && o.extraClass.trim()) {
      classes.push(o.extraClass.trim());
    }

    const styles = [];
    if (Number.isFinite(Number(o.customPx)) && Number(o.customPx) >= 16) {
      styles.push(`--ui-avatar-size:${px}px`);
    }
    if (typeof o.ringGradient === 'string' && o.ringGradient.trim()) {
      styles.push(`--ring-gradient:${o.ringGradient.trim()}`);
    }
    if (typeof o.ringThickness === 'string' && o.ringThickness.trim()) {
      styles.push(`--ui-avatar-ring-width:${o.ringThickness.trim()}`);
    }
    if (typeof o.extraStyle === 'string' && o.extraStyle.trim()) {
      styles.push(o.extraStyle.trim());
    }

    const styleAttr = styles.length > 0 ? ` style="${escapeHtml(styles.join(';'))}"` : '';
    const ariaAttr = decorative ? ' aria-hidden="true"' : '';
    const imgHtml = safeSrc
      ? `<img class="ui-avatar-img" src="${escapeHtml(safeSrc)}" alt="${escapeHtml(altText)}" width="${px}" height="${px}" loading="${loading}" decoding="async" referrerpolicy="no-referrer" />`
      : '';
    const fallbackContent = useIconFallback ? FALLBACK_SVG : escapeHtml(initial);
    const fallbackHiddenAttr = safeSrc ? ' hidden' : '';

    const core =
      `<span class="${escapeHtml(classes.join(' '))}" data-ui-avatar="1" data-avatar-size="${sizeKey}"${styleAttr}${ariaAttr}>` +
      `<span class="ui-avatar-core">${imgHtml}<span class="ui-avatar-fallback" aria-hidden="true"${fallbackHiddenAttr}>${fallbackContent}</span></span>` +
      `</span>`;

    if (o.statusDot) {
      return `<span class="ui-avatar-status-wrap" data-ui-avatar-wrap="1">${core}<span class="ui-avatar-status-dot" aria-hidden="true"></span></span>`;
    }
    return core;
  }

  function createElement(opts) {
    if (typeof document === 'undefined') return null;
    const tpl = document.createElement('template');
    tpl.innerHTML = renderHtml(opts).trim();
    const el = tpl.content.firstElementChild;
    if (el) bindFallbacks(el);
    return el;
  }

  function bindFallbacks(container) {
    if (typeof document === 'undefined') return;
    const scope = container && typeof container.querySelectorAll === 'function' ? container : document;
    const imgs = scope.querySelectorAll('[data-ui-avatar="1"] .ui-avatar-img');
    for (let i = 0; i < imgs.length; i += 1) {
      const img = imgs[i];
      if (img.complete && img.naturalWidth === 0) {
        activateFallback(img);
      }
    }
  }

  // Tüm sayfa genelinde kırık avatar görsellerini tek yakalayıcı ile otomatik yedeğe düşür (inline onerror YOK, CSP uyumlu)
  if (typeof document !== 'undefined' && !document.__uiAvatarBound) {
    document.__uiAvatarBound = true;
    document.addEventListener(
      'error',
      function (ev) {
        const target = ev && ev.target;
        if (target && target.tagName === 'IMG' && target.classList && target.classList.contains('ui-avatar-img')) {
          activateFallback(target);
        }
      },
      true
    );

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function () {
        bindFallbacks(document);
      });
    } else {
      bindFallbacks(document);
    }
  }

  return {
    SIZES,
    renderHtml,
    createElement,
    bindFallbacks,
    activateFallback,
    sanitizeUrl,
    extractInitial,
    resolveSizeKey,
  };
});
