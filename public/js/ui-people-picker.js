/**
 * ==============================================================================
 * 👥 PIYADE WORLD — KİŞİ SEÇİCİ BİLEŞENİ (ui-people-picker.js)
 * ==============================================================================
 * - Havale (Transfer) ve Düello ekranlarında ortak kullanılır.
 * - Özellikler:
 *   • Alana odaklanınca açılır liste: üstte "Son kullandıklarım" (en çok 5),
 *     altında alfabetik/arama sonuçları (Discord Üyesi + Site Üyesi).
 *   • Her satır: halkalı avatar (Roblox > Discord > baş harf), görünen ad ve rozet.
 *   • Türkçe harf toleranslı arama (150 ms debounce), kaydırarak sayfalama.
 *   • Klavye: Yukarı/Aşağı/Enter/Esc.
 *   • Seçilince alan avatar + ad + ✕ çipine dönüşür.
 *   • Kendin ve uygun olmayan hesaplar sunucuda zaten hariç tutulur.
 * ==============================================================================
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.UiPeoplePicker = factory();
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const RECENT_KEY_PREFIX = 'piyade_eco_recent_people_v1:';
  const MAX_RECENT = 5;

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

  function normalizeTr(str) {
    return String(str || '')
      .replace(/[ıİIğĞüÜşŞöÖçÇ]/g, (ch) => TR_FOLD[ch] || ch)
      .toLowerCase()
      .trim();
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getRecentStorageKey(selfAcct) {
    return `${RECENT_KEY_PREFIX}${String(selfAcct || 'default')}`;
  }

  function loadRecentList(selfAcct) {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(getRecentStorageKey(selfAcct)) : null;
      if (!raw) return [];
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr.filter((x) => x && x.acct).slice(0, MAX_RECENT) : [];
    } catch (_) {
      return [];
    }
  }

  function saveRecentPerson(selfAcct, person) {
    if (!person || !person.acct) return [];
    const cur = loadRecentList(selfAcct).filter((x) => x.acct !== person.acct);
    const next = [
      {
        acct: String(person.acct),
        displayName: String(person.displayName || person.label || person.acct),
        avatarUrl: person.avatarUrl || null,
        badge: person.badge === 'site' ? 'site' : 'discord',
      },
      ...cur,
    ].slice(0, MAX_RECENT);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(getRecentStorageKey(selfAcct), JSON.stringify(next));
      }
    } catch (_) {}
    return next;
  }

  function renderAvatarHtml(person, { size = 'sm', ring = true } = {}) {
    const src = person && person.avatarUrl ? String(person.avatarUrl) : '';
    const name = person && person.displayName ? String(person.displayName) : 'Ü';
    if (typeof window !== 'undefined' && window.UiAvatar && typeof window.UiAvatar.renderHtml === 'function') {
      return window.UiAvatar.renderHtml({
        src,
        name,
        size,
        ring,
        decorative: true,
      });
    }
    const px = size === 'xs' ? 24 : 32;
    const initial = escapeHtml((name.trim().charAt(0) || 'Ü').toUpperCase());
    const ringCls = ring ? ' ui-avatar--ring' : '';
    const safeSrc = /^(https?:\/\/|\/(?!\/))/i.test(src.trim()) ? src.trim() : '';
    const imgPart = safeSrc
      ? `<img class="ui-avatar-img" src="${escapeHtml(safeSrc)}" alt="" width="${px}" height="${px}" loading="lazy" decoding="async" referrerpolicy="no-referrer" />`
      : '';
    return `<span class="ui-avatar ui-avatar--${size}${ringCls}" data-ui-avatar="1" data-avatar-size="${size}" aria-hidden="true"><span class="ui-avatar-core">${imgPart}<span class="ui-avatar-fallback" aria-hidden="true"${safeSrc ? ' hidden' : ''}>${initial}</span></span></span>`;
  }

  function createPeoplePicker({
    container,
    selfAcct = '',
    lang = 'tr',
    placeholder = '',
    apiFetch,
    onSelect = null,
    onClear = null,
    onRecentRender = null,
  }) {
    if (!container) return null;
    const isEn = lang === 'en';
    const labels = {
      placeholder: placeholder || (isEn ? 'Search member…' : 'Üye ara (Discord veya Site)…'),
      recentHeading: isEn ? 'Recently used' : 'Son kullandıklarım',
      allHeading: isEn ? 'Members' : 'Üyeler',
      discordBadge: isEn ? 'Discord Member' : 'Discord Üyesi',
      siteBadge: isEn ? 'Site Member' : 'Site Üyesi',
      loading: isEn ? 'Searching members…' : 'Üyeler aranıyor…',
      empty: isEn ? 'No matching members found.' : 'Eşleşen üye bulunamadı.',
      clearAria: isEn ? 'Clear selection' : 'Seçimi temizle',
    };

    container.innerHTML = `
      <div class="ui-pp-root">
        <div class="ui-pp-control">
          <div class="ui-pp-chip" hidden></div>
          <input
            type="text"
            class="form-control ui-pp-input"
            autocomplete="off"
            spellcheck="false"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded="false"
            placeholder="${escapeHtml(labels.placeholder)}"
          />
        </div>
        <div class="ui-pp-dropdown" role="listbox" hidden></div>
      </div>
    `;

    const rootEl = container.querySelector('.ui-pp-root');
    const chipEl = container.querySelector('.ui-pp-chip');
    const inputEl = container.querySelector('.ui-pp-input');
    const dropdownEl = container.querySelector('.ui-pp-dropdown');

    let selected = null;
    let isOpen = false;
    let items = [];
    let recentItems = loadRecentList(selfAcct);
    let offset = 0;
    let hasMore = false;
    let loading = false;
    let debounceTimer = null;
    let highlightedIdx = -1;
    let flatVisible = [];
    let recentHydrated = false;

    async function hydrateRecents() {
      if (recentHydrated || recentItems.length === 0 || typeof apiFetch !== 'function') return;
      recentHydrated = true;
      try {
        const r = await apiFetch('/directory/lookup', {
          method: 'POST',
          body: { accts: recentItems.map((x) => x.acct) },
        });
        if (r && r.ok && Array.isArray(r.items)) {
          const map = new Map(r.items.map((x) => [x.acct, x]));
          recentItems = recentItems.map((old) => map.get(old.acct) || old);
          try {
            localStorage.setItem(getRecentStorageKey(selfAcct), JSON.stringify(recentItems));
          } catch (_) {}
          if (typeof onRecentRender === 'function') onRecentRender(recentItems);
        }
      } catch (_) {}
    }

    function renderRowHtml(person, flatIdx) {
      const badgeText = person.badge === 'site' ? labels.siteBadge : labels.discordBadge;
      const badgeCls = person.badge === 'site' ? 'is-site' : 'is-discord';
      const activeCls = flatIdx === highlightedIdx ? ' is-highlighted' : '';
      return `
        <button
          type="button"
          class="ui-pp-row${activeCls}"
          role="option"
          aria-selected="${selected && selected.acct === person.acct ? 'true' : 'false'}"
          data-pp-idx="${flatIdx}"
          data-fx="off"
        >
          ${renderAvatarHtml(person)}
          <span class="ui-pp-row-name">${escapeHtml(person.displayName)}</span>
          <span class="ui-pp-badge ${badgeCls}">${escapeHtml(badgeText)}</span>
        </button>
      `;
    }

    function renderDropdown() {
      const qNorm = normalizeTr(inputEl.value);
      flatVisible = [];
      let html = '';

      // 1) Son kullandıklarım (arama yoksa veya aramayla eşleşenler)
      const matchedRecents = recentItems.filter(
        (p) => p.acct !== selfAcct && (!qNorm || normalizeTr(p.displayName).includes(qNorm))
      );
      const recentSet = new Set(matchedRecents.map((p) => p.acct));

      if (matchedRecents.length > 0) {
        html += `<div class="ui-pp-group-title">${escapeHtml(labels.recentHeading)}</div>`;
        for (const p of matchedRecents) {
          const idx = flatVisible.length;
          flatVisible.push(p);
          html += renderRowHtml(p, idx);
        }
      }

      // 2) Alfabetik / arama sonuçları
      const filteredMain = items.filter((p) => p && p.acct !== selfAcct && !recentSet.has(p.acct));
      if (filteredMain.length > 0) {
        html += `<div class="ui-pp-group-title">${escapeHtml(labels.allHeading)}</div>`;
        for (const p of filteredMain) {
          const idx = flatVisible.length;
          flatVisible.push(p);
          html += renderRowHtml(p, idx);
        }
      }

      if (loading && flatVisible.length === 0) {
        html = `<div class="ui-pp-state">${escapeHtml(labels.loading)}</div>`;
      } else if (!loading && flatVisible.length === 0) {
        html = `<div class="ui-pp-state">${escapeHtml(labels.empty)}</div>`;
      } else if (loading && hasMore) {
        html += `<div class="ui-pp-state">${escapeHtml(labels.loading)}</div>`;
      }

      dropdownEl.innerHTML = html;
      if (typeof window !== 'undefined' && window.UiAvatar && typeof window.UiAvatar.bindFallbacks === 'function') {
        window.UiAvatar.bindFallbacks(dropdownEl);
      }
      dropdownEl.querySelectorAll('.ui-pp-row').forEach((btn) => {
        btn.addEventListener('pointerdown', (ev) => {
          ev.preventDefault();
          const idx = Number(btn.getAttribute('data-pp-idx'));
          if (flatVisible[idx]) pick(flatVisible[idx]);
        });
      });
    }

    async function fetchPage({ reset = false } = {}) {
      if (loading || typeof apiFetch !== 'function') return;
      if (!reset && !hasMore) return;
      loading = true;
      if (reset) {
        offset = 0;
        items = [];
        highlightedIdx = -1;
      }
      renderDropdown();
      try {
        const q = String(inputEl.value || '').trim();
        const r = await apiFetch(`/directory?q=${encodeURIComponent(q)}&limit=25&offset=${offset}`);
        if (r && r.ok && Array.isArray(r.items)) {
          items = reset ? r.items : [...items, ...r.items];
          hasMore = Boolean(r.hasMore);
          offset = r.nextOffset !== null && r.nextOffset !== undefined ? Number(r.nextOffset) : items.length;
        }
      } catch (_) {
      } finally {
        loading = false;
        renderDropdown();
      }
    }

    function open() {
      if (selected) return;
      isOpen = true;
      dropdownEl.hidden = false;
      inputEl.setAttribute('aria-expanded', 'true');
      hydrateRecents();
      if (items.length === 0 && !loading) {
        fetchPage({ reset: true });
      } else {
        renderDropdown();
      }
    }

    function close() {
      isOpen = false;
      dropdownEl.hidden = true;
      inputEl.setAttribute('aria-expanded', 'false');
      highlightedIdx = -1;
    }

    function pick(person) {
      if (!person || !person.acct) return;
      selected = {
        acct: String(person.acct),
        displayName: String(person.displayName || person.label || person.acct),
        avatarUrl: person.avatarUrl || null,
        badge: person.badge === 'site' ? 'site' : 'discord',
      };
      recentItems = saveRecentPerson(selfAcct, selected);
      if (typeof onRecentRender === 'function') onRecentRender(recentItems);

      const badgeText = selected.badge === 'site' ? labels.siteBadge : labels.discordBadge;
      chipEl.innerHTML = `
        ${renderAvatarHtml(selected, { size: 'xs', ring: false })}
        <span class="ui-pp-chip-name">${escapeHtml(selected.displayName)}</span>
        <span class="ui-pp-badge ${selected.badge === 'site' ? 'is-site' : 'is-discord'}">${escapeHtml(badgeText)}</span>
        <button type="button" class="ui-pp-chip-clear" data-fx="off" aria-label="${escapeHtml(labels.clearAria)}">✕</button>
      `;
      if (typeof window !== 'undefined' && window.UiAvatar && typeof window.UiAvatar.bindFallbacks === 'function') {
        window.UiAvatar.bindFallbacks(chipEl);
      }
      chipEl.hidden = false;
      inputEl.hidden = true;
      inputEl.value = '';
      close();

      chipEl.querySelector('.ui-pp-chip-clear')?.addEventListener('click', () => clear({ focusInput: true }));
      if (typeof onSelect === 'function') onSelect(selected);
    }

    function clear({ focusInput = false } = {}) {
      selected = null;
      chipEl.hidden = true;
      chipEl.innerHTML = '';
      inputEl.hidden = false;
      inputEl.value = '';
      if (focusInput) {
        try {
          inputEl.focus();
        } catch (_) {}
      }
      if (typeof onClear === 'function') onClear();
    }

    inputEl.addEventListener('focus', () => open());
    inputEl.addEventListener('input', () => {
      if (!isOpen) open();
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => fetchPage({ reset: true }), 150);
    });

    inputEl.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        close();
        return;
      }
      if (!isOpen && (ev.key === 'ArrowDown' || ev.key === 'ArrowUp')) {
        ev.preventDefault();
        open();
        return;
      }
      if (ev.key === 'ArrowDown') {
        ev.preventDefault();
        if (flatVisible.length === 0) return;
        highlightedIdx = (highlightedIdx + 1) % flatVisible.length;
        renderDropdown();
        dropdownEl.querySelector('.ui-pp-row.is-highlighted')?.scrollIntoView({ block: 'nearest' });
      } else if (ev.key === 'ArrowUp') {
        ev.preventDefault();
        if (flatVisible.length === 0) return;
        highlightedIdx = highlightedIdx <= 0 ? flatVisible.length - 1 : highlightedIdx - 1;
        renderDropdown();
        dropdownEl.querySelector('.ui-pp-row.is-highlighted')?.scrollIntoView({ block: 'nearest' });
      } else if (ev.key === 'Enter' && isOpen) {
        if (highlightedIdx >= 0 && flatVisible[highlightedIdx]) {
          ev.preventDefault();
          pick(flatVisible[highlightedIdx]);
        } else if (flatVisible.length === 1) {
          ev.preventDefault();
          pick(flatVisible[0]);
        }
      }
    });

    // Kaydırarak sayfalama
    dropdownEl.addEventListener('scroll', () => {
      if (!hasMore || loading) return;
      if (dropdownEl.scrollTop + dropdownEl.clientHeight >= dropdownEl.scrollHeight - 40) {
        fetchPage({ reset: false });
      }
    });

    const onOutsideClick = (ev) => {
      if (!rootEl.contains(ev.target)) close();
    };
    document.addEventListener('pointerdown', onOutsideClick);

    if (typeof onRecentRender === 'function') onRecentRender(recentItems);

    return {
      getSelected: () => (selected ? { ...selected } : null),
      getRecents: () => [...recentItems],
      selectPerson: pick,
      clear,
      open,
      close,
      destroy() {
        clearTimeout(debounceTimer);
        document.removeEventListener('pointerdown', onOutsideClick);
      },
    };
  }

  return {
    createPeoplePicker,
    loadRecentList,
    saveRecentPerson,
    normalizeTr,
  };
});
