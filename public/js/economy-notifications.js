/**
 * ==============================================================================
 * 🔔 PIYADE WORLD — BORSA CANLI BİLDİRİM ZİLİ & TOAST YÖNETİCİSİ (economy-notifications.js)
 * ==============================================================================
 * - Başlıktaki 🔔 bildirim zili (okunmamış sayı rozeti) ve açılır liste (en çok 30):
 *   • Düello teklifi (satır içi [Kabul] [Reddet] düğmeleri, Discord/site senkron)
 *   • Düello sonucu, gelen havale, piyango sonucu, otomatik emir dolumu
 *   • Okundu işaretle / tümünü okundu yap
 * - Sağ altta Geri Bildirim düğmesinin üstünde yüzen toast yığını (en çok 3, 6 sn,
 *   tıklayınca ilgili sekmeye/varlığa gider).
 * - Sayfa açılışında /borsa/api/notifications/init ile kaçırılan bildirimleri
 *   localStorage'daki son görülme zamanına göre yeniden kurar.
 * - Sol menüdeki "Borsa" bekleyen düello rozetini (#sidebarEconomyDuelBadge) canlı günceller.
 * ==============================================================================
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.EconomyNotifications = factory();
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const MAX_ITEMS = 30;
  const MAX_TOASTS = 3;
  const TOAST_TTL_MS = 6000;
  const LAST_SEEN_PREFIX = 'piyade_eco_notif_seen_v1:';

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatPi(val, lang = 'tr') {
    const n = Number(val);
    if (!Number.isFinite(n)) return '0 Pi';
    return `${Math.round(Math.abs(n)).toLocaleString(lang === 'en' ? 'en-US' : 'tr-TR')} Pi`;
  }

  function formatRelTime(ts, lang = 'tr') {
    const diffSec = Math.max(0, Math.floor((Date.now() - Number(ts || Date.now())) / 1000));
    if (diffSec < 60) return lang === 'en' ? 'just now' : 'şimdi';
    const m = Math.floor(diffSec / 60);
    if (m < 60) return lang === 'en' ? `${m}m ago` : `${m} dk önce`;
    const h = Math.floor(m / 60);
    if (h < 24) return lang === 'en' ? `${h}h ago` : `${h} sa önce`;
    const d = Math.floor(h / 24);
    return lang === 'en' ? `${d}d ago` : `${d} gün önce`;
  }

  function updateSidebarDuelBadge(count) {
    if (typeof document === 'undefined') return;
    const badge = document.getElementById('sidebarEconomyDuelBadge');
    if (!badge) return;
    const n = Math.max(0, Math.floor(Number(count) || 0));
    if (n > 0) {
      badge.textContent = n > 99 ? '99+' : String(n);
      badge.hidden = false;
    } else {
      badge.textContent = '';
      badge.hidden = true;
    }
  }

  function createNotificationsController({
    acct = '',
    lang = 'tr',
    i18n = {},
    bellBtn,
    badgeEl,
    panelEl,
    listEl,
    markAllBtn,
    toastStackEl,
    apiFetch,
    onNavigate = null,
    onDuelActioned = null,
    playSound = null,
  }) {
    const isEn = lang === 'en';
    const tr = (key, fallback) => {
      const parts = key.split('.');
      let cur = i18n;
      for (const p of parts) {
        if (cur && typeof cur === 'object' && p in cur) cur = cur[p];
        else return fallback;
      }
      return typeof cur === 'string' ? cur : fallback;
    };

    const seenKey = `${LAST_SEEN_PREFIX}${acct || 'anon'}`;
    let lastSeenAt = 0;
    try {
      lastSeenAt = Number(localStorage.getItem(seenKey) || '0') || 0;
    } catch (_) {}

    let items = []; // { id, kind, title, body, ts, read, targetTab, targetAsset, duelId, duelStatus }
    let panelOpen = false;
    let pendingDuelIds = new Set();

    function saveLastSeen(ts) {
      lastSeenAt = Math.max(lastSeenAt, Number(ts || Date.now()));
      try {
        localStorage.setItem(seenKey, String(lastSeenAt));
      } catch (_) {}
    }

    function syncBadges() {
      const unread = items.filter((x) => !x.read).length;
      if (badgeEl) {
        badgeEl.textContent = unread > 99 ? '99+' : String(unread);
        badgeEl.hidden = unread <= 0;
      }
      if (bellBtn) {
        bellBtn.classList.toggle('has-unread', unread > 0);
      }
      updateSidebarDuelBadge(pendingDuelIds.size);
    }

    function pushToast({ title, body = '', tone = 'info', targetTab = null, targetAsset = null }) {
      if (!toastStackEl) return;
      while (toastStackEl.children.length >= MAX_TOASTS) {
        toastStackEl.firstElementChild?.remove();
      }
      const el = document.createElement('div');
      el.className = `eco-toast eco-toast--${tone}${targetTab ? ' is-clickable' : ''}`;
      el.setAttribute('role', 'status');
      el.innerHTML = `
        <div class="eco-toast-content">
          <strong class="eco-toast-title">${escapeHtml(title)}</strong>
          ${body ? `<span class="eco-toast-body">${escapeHtml(body)}</span>` : ''}
        </div>
        <button type="button" class="eco-toast-close" data-fx="off" aria-label="${escapeHtml(isEn ? 'Close' : 'Kapat')}">✕</button>
      `;

      const dismiss = () => {
        el.classList.add('is-leaving');
        setTimeout(() => el.remove(), 220);
      };
      const timer = setTimeout(dismiss, TOAST_TTL_MS);

      el.querySelector('.eco-toast-close')?.addEventListener('click', (ev) => {
        ev.stopPropagation();
        clearTimeout(timer);
        dismiss();
      });

      if (targetTab && typeof onNavigate === 'function') {
        el.addEventListener('click', () => {
          clearTimeout(timer);
          dismiss();
          onNavigate({ tab: targetTab, assetCode: targetAsset });
        });
      }

      toastStackEl.appendChild(el);
    }

    function renderPanel() {
      syncBadges();
      if (!listEl) return;
      if (items.length === 0) {
        listEl.innerHTML = `<div class="eco-notif-empty">${escapeHtml(
          tr('notifications.empty', isEn ? 'No notifications yet.' : 'Henüz bildirim yok.')
        )}</div>`;
        return;
      }

      listEl.innerHTML = items
        .map((n) => {
          const iconMap = {
            duel_offer: '⚔️',
            duel_result: '🏆',
            duel_update: '⚔️',
            transfer_in: '💸',
            lottery_result: '🎟️',
            order_fill: '📈',
          };
          const icon = iconMap[n.kind] || '🔔';
          const showDuelActions = n.kind === 'duel_offer' && n.duelId && n.duelStatus === 'pending';
          const hasActor = Boolean(n.avatarUrl || n.actorName);
          const leadingHtml =
            hasActor && typeof window !== 'undefined' && window.UiAvatar && typeof window.UiAvatar.renderHtml === 'function'
              ? window.UiAvatar.renderHtml({
                  src: n.avatarUrl || '',
                  name: n.actorName || n.title || 'Ü',
                  size: 'sm',
                  ring: n.kind === 'duel_offer',
                  decorative: true,
                })
              : `<div class="eco-notif-icon" aria-hidden="true">${icon}</div>`;
          return `
            <div class="eco-notif-item${n.read ? '' : ' is-unread'}" data-notif-id="${escapeHtml(n.id)}">
              ${leadingHtml}
              <div class="eco-notif-body">
                <div class="eco-notif-top">
                  <strong>${escapeHtml(n.title)}</strong>
                  <span class="eco-notif-time">${escapeHtml(formatRelTime(n.ts, lang))}</span>
                </div>
                <p class="eco-notif-desc">${escapeHtml(n.body)}</p>
                ${
                  showDuelActions
                    ? `<div class="eco-notif-actions">
                         <button type="button" class="btn btn-primary btn-xs" data-notif-duel-act="accept" data-duel-id="${escapeHtml(n.duelId)}" data-fx="confirm">${escapeHtml(tr('games.duelAccept', isEn ? 'Accept' : 'Kabul Et'))}</button>
                         <button type="button" class="btn btn-secondary btn-xs" data-notif-duel-act="decline" data-duel-id="${escapeHtml(n.duelId)}" data-fx="off">${escapeHtml(tr('games.duelDecline', isEn ? 'Decline' : 'Reddet'))}</button>
                       </div>`
                    : ''
                }
              </div>
            </div>
          `;
        })
        .join('');

      if (typeof window !== 'undefined' && window.UiAvatar && typeof window.UiAvatar.bindFallbacks === 'function') {
        window.UiAvatar.bindFallbacks(listEl);
      }

      listEl.querySelectorAll('.eco-notif-item').forEach((row) => {
        row.addEventListener('click', (ev) => {
          if (ev.target.closest('[data-notif-duel-act]')) return;
          const id = row.getAttribute('data-notif-id');
          const found = items.find((x) => x.id === id);
          if (!found) return;
          found.read = true;
          renderPanel();
          if (found.targetTab && typeof onNavigate === 'function') {
            setPanelOpen(false);
            onNavigate({ tab: found.targetTab, assetCode: found.targetAsset });
          }
        });
      });

      listEl.querySelectorAll('[data-notif-duel-act]').forEach((btn) => {
        btn.addEventListener('click', async (ev) => {
          ev.stopPropagation();
          const act = btn.getAttribute('data-notif-duel-act');
          const duelId = btn.getAttribute('data-duel-id');
          if (!duelId || !act || typeof apiFetch !== 'function') return;
          btn.disabled = true;
          const r = await apiFetch(`/duels/${encodeURIComponent(duelId)}/${act}`, { method: 'POST', body: {} });
          if (r && r.ok) {
            markDuelResolved(duelId, act === 'accept' ? 'settled' : 'declined');
            if (typeof onDuelActioned === 'function') onDuelActioned(r, act);
          } else {
            btn.disabled = false;
            pushToast({ title: r?.error || tr('err.GENERIC', 'İşlem başarısız'), tone: 'error' });
          }
        });
      });
    }

    function addItem(entry, { showToast = false, toastTone = 'info' } = {}) {
      if (!entry || !entry.id) return;
      const existingIdx = items.findIndex((x) => x.id === entry.id);
      if (existingIdx >= 0) {
        items[existingIdx] = { ...items[existingIdx], ...entry };
      } else {
        items.unshift(entry);
        items.sort((a, b) => Number(b.ts || 0) - Number(a.ts || 0));
        items = items.slice(0, MAX_ITEMS);
      }
      renderPanel();
      if (showToast) {
        pushToast({
          title: entry.title,
          body: entry.body,
          tone: toastTone,
          targetTab: entry.targetTab,
          targetAsset: entry.targetAsset,
        });
        if (typeof playSound === 'function') playSound('notification');
      }
    }

    function markDuelResolved(duelId, status) {
      pendingDuelIds.delete(duelId);
      for (const n of items) {
        if (n.duelId === duelId) {
          n.duelStatus = status || 'resolved';
          n.read = true;
        }
      }
      renderPanel();
    }

    function markAllRead() {
      items.forEach((x) => {
        x.read = true;
      });
      saveLastSeen(Date.now());
      renderPanel();
    }

    function setPanelOpen(open) {
      panelOpen = Boolean(open);
      if (panelEl) panelEl.hidden = !panelOpen;
      if (bellBtn) bellBtn.setAttribute('aria-expanded', panelOpen ? 'true' : 'false');
      if (panelOpen) {
        saveLastSeen(Date.now());
        renderPanel();
      }
    }

    // -------------------------------------------------------------------------
    // CANLI SSE OLAY İŞLEYİCİLERİ (Gizlilik yalıtımlı: yalnızca bu hesap!)
    // -------------------------------------------------------------------------
    function handleSseEvent(type, payload) {
      if (!payload || typeof payload !== 'object') return;
      // Ek güvenlik: hesap etiketi varsa başka hesabın olayı ASLA işlenmez!
      if (payload.acct && acct && payload.acct !== acct) return;

      const ts = Number(payload.ts || Date.now());
      if (type === 'duel.offer') {
        const duelId = payload.duelId || payload.duel?.duelId;
        if (!duelId) return;
        pendingDuelIds.add(duelId);
        const sender = payload.challengerName || payload.duel?.challengerName || (isEn ? 'A member' : 'Bir üye');
        const bet = formatPi(payload.betAmount || payload.bet || payload.duel?.betAmount, lang);
        addItem(
          {
            id: `duel_offer:${duelId}`,
            kind: 'duel_offer',
            title: tr('notifications.duelOfferTitle', isEn ? 'Duel Challenge!' : 'Yeni Düello Teklifi!'),
            body: isEn ? `${sender} challenged you for ${bet}.` : `${sender} sana ${bet} bahisli düello teklif etti.`,
            ts,
            read: false,
            targetTab: 'oyunlar',
            duelId,
            duelStatus: 'pending',
            actorName: sender,
            avatarUrl: payload.challengerAvatarUrl || payload.duel?.challengerAvatarUrl || null,
          },
          { showToast: true, toastTone: 'info' }
        );
      } else if (type === 'duel.update') {
        const duelId = payload.duelId;
        if (duelId) markDuelResolved(duelId, payload.status || 'updated');
      } else if (type === 'duel.result') {
        const duelId = payload.duelId || `res_${ts}`;
        markDuelResolved(duelId, 'settled');
        const won = payload.winnerAcct === acct;
        const payout = formatPi(payload.payout || payload.betAmount || 0, lang);
        addItem(
          {
            id: `duel_result:${duelId}`,
            kind: 'duel_result',
            title: won
              ? tr('notifications.duelWonTitle', isEn ? 'You won the duel!' : 'Düelloyu kazandın!')
              : tr('notifications.duelLostTitle', isEn ? 'Duel completed' : 'Düello sonuçlandı'),
            body: won
              ? isEn
                ? `Prize credited: +${payout}`
                : `Kazancın hesabına geçti: +${payout}`
              : isEn
                ? 'Better luck next round!'
                : 'Bir sonraki turda bol şans!',
            ts,
            read: false,
            targetTab: 'oyunlar',
            duelId,
            duelStatus: 'settled',
          },
          { showToast: true, toastTone: won ? 'success' : 'info' }
        );
      } else if (type === 'transfer.received') {
        const sender = payload.fromName || payload.senderName || (isEn ? 'A member' : 'Bir üye');
        const amt = formatPi(payload.amount || payload.netAmount || 0, lang);
        addItem(
          {
            id: `transfer_in:${payload.txId || ts}`,
            kind: 'transfer_in',
            title: tr('notifications.transferInTitle', isEn ? 'Incoming Transfer' : 'Gelen Havale'),
            body: isEn ? `${sender} sent you +${amt}.` : `${sender} hesabına +${amt} gönderdi.`,
            ts,
            read: false,
            targetTab: 'cuzdan',
            actorName: sender,
            avatarUrl: payload.fromAvatarUrl || payload.senderAvatarUrl || null,
          },
          { showToast: true, toastTone: 'success' }
        );
      } else if (type === 'lottery.result') {
        const won = payload.result === 'won';
        const prize = formatPi(payload.prize || payload.payout || 0, lang);
        addItem(
          {
            id: `lottery:${payload.drawId || payload.weekId || ts}`,
            kind: 'lottery_result',
            title: won
              ? tr('notifications.lotteryWonTitle', isEn ? 'Lottery Winner!' : 'Piyango Kazandın!')
              : tr('notifications.lotteryDrawTitle', isEn ? 'Weekly Lottery Drawn' : 'Haftalık Piyango Çekildi'),
            body: won
              ? isEn
                ? `You won ${prize} in the weekly draw!`
                : `Haftalık çekilişte ${prize} kazandın!`
              : isEn
                ? 'The weekly draw has completed. Check results in Games.'
                : 'Haftalık çekiliş tamamlandı; sonuçları Oyunlar sekmesinde görebilirsin.',
            ts,
            read: false,
            targetTab: 'oyunlar',
          },
          { showToast: true, toastTone: won ? 'success' : 'info' }
        );
      } else if (type === 'fill') {
        const code = payload.code || '';
        const sideLbl = payload.type === 'limit_buy' ? (isEn ? 'buy' : 'alım') : isEn ? 'sell' : 'satış';
        addItem(
          {
            id: `fill:${payload.orderId || `${code}_${ts}`}`,
            kind: 'order_fill',
            title: tr('notifications.orderFilledTitle', isEn ? 'Auto-Order Executed' : 'Otomatik Emrin Gerçekleşti'),
            body: isEn
              ? `Your ${code} automatic ${sideLbl} order has filled.`
              : `${code} otomatik ${sideLbl} emrin hedef fiyattan gerçekleşti.`,
            ts,
            read: false,
            targetTab: 'portfoy',
            targetAsset: code || null,
          },
          { showToast: true, toastTone: 'success' }
        );
      }
    }

    async function loadInitial() {
      if (typeof apiFetch !== 'function') return;
      const r = await apiFetch('/notifications/init');
      if (!r || !r.ok) return;

      pendingDuelIds = new Set();
      const duels = Array.isArray(r.incomingDuels) ? r.incomingDuels : [];
      for (const d of duels) {
        if (!d || !d.duelId) continue;
        pendingDuelIds.add(d.duelId);
        const ts = Number(d.createdAt || Date.now());
        addItem({
          id: `duel_offer:${d.duelId}`,
          kind: 'duel_offer',
          title: tr('notifications.duelOfferTitle', isEn ? 'Duel Challenge!' : 'Yeni Düello Teklifi!'),
          body: isEn
            ? `${d.challengerName || 'Member'} challenged you for ${formatPi(d.betAmount, lang)}.`
            : `${d.challengerName || 'Bir üye'} sana ${formatPi(d.betAmount, lang)} bahisli düello teklif etti.`,
          ts,
          read: false,
          targetTab: 'oyunlar',
          duelId: d.duelId,
          duelStatus: 'pending',
          actorName: d.challengerName || '',
          avatarUrl: d.challengerAvatarUrl || null,
        });
      }

      const transfers = Array.isArray(r.incomingTransfers) ? r.incomingTransfers : [];
      for (const tx of transfers) {
        const ts = Number(tx.ts || 0);
        addItem({
          id: `transfer_in:${tx.id || ts}`,
          kind: 'transfer_in',
          title: tr('notifications.transferInTitle', isEn ? 'Incoming Transfer' : 'Gelen Havale'),
          body: isEn
            ? `${tx.ref || 'Member'} sent you +${formatPi(tx.amount, lang)}.`
            : `${tx.ref || 'Bir üye'} hesabına +${formatPi(tx.amount, lang)} gönderdi.`,
          ts,
          read: ts <= lastSeenAt,
          targetTab: 'cuzdan',
          actorName: tx.counterpartyName || tx.ref || '',
          avatarUrl: tx.counterpartyAvatarUrl || null,
        });
      }

      const draws = Array.isArray(r.recentLotteryDraws) ? r.recentLotteryDraws : [];
      for (const dr of draws) {
        const ts = Number(dr.drawnAt || dr.ts || 0);
        if (!ts) continue;
        const won = Number(dr.payout || dr.prize || 0) > 0 || dr.won === true;
        addItem({
          id: `lottery:${dr.drawId || dr.weekId || ts}`,
          kind: 'lottery_result',
          title: won
            ? tr('notifications.lotteryWonTitle', isEn ? 'Lottery Winner!' : 'Piyango Kazandın!')
            : tr('notifications.lotteryDrawTitle', isEn ? 'Weekly Lottery Drawn' : 'Haftalık Piyango Çekildi'),
          body: won
            ? isEn
              ? `Prize won: ${formatPi(dr.payout || dr.prize, lang)}`
              : `Kazanılan ödül: ${formatPi(dr.payout || dr.prize, lang)}`
            : isEn
              ? 'Weekly draw completed.'
              : 'Haftalık çekiliş tamamlandı.',
          ts,
          read: ts <= lastSeenAt,
          targetTab: 'oyunlar',
        });
      }

      syncBadges();
    }

    if (bellBtn) {
      bellBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        setPanelOpen(!panelOpen);
      });
    }
    if (markAllBtn) {
      markAllBtn.addEventListener('click', () => markAllRead());
    }

    const onOutside = (ev) => {
      if (!panelOpen) return;
      if (panelEl && panelEl.contains(ev.target)) return;
      if (bellBtn && bellBtn.contains(ev.target)) return;
      setPanelOpen(false);
    };
    const onKey = (ev) => {
      if (panelOpen && ev.key === 'Escape') setPanelOpen(false);
    };
    document.addEventListener('pointerdown', onOutside);
    document.addEventListener('keydown', onKey);

    renderPanel();

    return {
      loadInitial,
      handleSseEvent,
      pushToast,
      markDuelResolved,
      markAllRead,
      getItems: () => [...items],
      getPendingDuelCount: () => pendingDuelIds.size,
      destroy() {
        document.removeEventListener('pointerdown', onOutside);
        document.removeEventListener('keydown', onKey);
      },
    };
  }

  return {
    createNotificationsController,
    updateSidebarDuelBadge,
  };
});
