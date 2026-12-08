/**
 * ==============================================================================
 * ⚔️ PIYADE WORLD — SOL MENÜ BORSA BEKLEYEN DÜELLO ROZETİ (economy-badge.js)
 * ==============================================================================
 * - Kullanıcı Borsa sayfasında OLMADIĞINDA bile sol menüdeki "Borsa" öğesinde
 *   bekleyen gelen düello teklifi sayısını küçük rozet olarak gösterir.
 * - Açık başka bir sekmedeki EconomyRealtime BroadcastChannel yayınını dinler;
 *   ayrıca sekme görünürken 45 sn'de bir hafif badgeOnly yoklaması yapar.
 * ==============================================================================
 */
(function () {
  'use strict';

  const POLL_MS = 45000;
  const CHANNEL_NAME = 'piyade_economy_sse_v1';

  function setBadgeCount(count) {
    const el = document.getElementById('sidebarEconomyDuelBadge');
    if (!el) return;
    const n = Math.max(0, Math.floor(Number(count) || 0));
    if (n > 0) {
      el.textContent = n > 99 ? '99+' : String(n);
      el.hidden = false;
    } else {
      el.textContent = '';
      el.hidden = true;
    }
  }

  async function refreshBadge() {
    if (document.visibilityState === 'hidden') return;
    if (!document.getElementById('sidebarEconomyDuelBadge')) return;
    try {
      const res = await fetch('/borsa/api/notifications/init?badgeOnly=1', {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data && data.ok) {
        setBadgeCount(data.pendingDuelCount || 0);
      }
    } catch (_) {}
  }

  function boot() {
    if (!document.getElementById('sidebarEconomyDuelBadge')) return;
    refreshBadge();
    setInterval(refreshBadge, POLL_MS);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') refreshBadge();
    });

    if (typeof BroadcastChannel === 'function') {
      try {
        const ch = new BroadcastChannel(CHANNEL_NAME);
        ch.onmessage = (ev) => {
          const msg = ev && ev.data;
          if (!msg || !msg.type) return;
          if (msg.type === 'duel.offer' || msg.type === 'duel.update' || msg.type === 'duel.result' || msg.type === 'duel') {
            refreshBadge();
          }
        };
      } catch (_) {}
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
