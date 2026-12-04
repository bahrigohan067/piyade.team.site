(function initApplicationStatusPage(global) {
  'use strict';

  document.addEventListener('DOMContentLoaded', () => {
    const root = document.getElementById('applicationStatusRoot');
    if (!root) return;

    let cfg = {};
    try {
      cfg = JSON.parse(root.getAttribute('data-status-config') || '{}');
    } catch (_) {
      cfg = {};
    }
    const i18n = cfg.i18n || {};

    // 1) Başvuruyu Geri Çek — özel PiyadeDialog onay penceresi (native confirm ASLA kullanılmaz)
    const withdrawBtn = document.getElementById('btnWithdrawApplication');
    const withdrawForm = document.getElementById('appWithdrawForm');
    if (withdrawBtn && withdrawForm) {
      withdrawBtn.addEventListener('click', async () => {
        let confirmed = false;
        if (global.PiyadeDialog && typeof global.PiyadeDialog.confirm === 'function') {
          confirmed = await global.PiyadeDialog.confirm({
            title: i18n.withdrawConfirmTitle || 'Başvuruyu geri çek',
            message: i18n.withdrawConfirmMessage || 'Başvurunu geri çekmek istediğine emin misin?',
            confirmLabel: i18n.withdrawConfirmBtn || 'Geri Çek',
            cancelLabel: i18n.cancelBtn || 'Vazgeç',
            variant: 'danger',
          });
        } else {
          confirmed = true;
        }
        if (confirmed) {
          withdrawBtn.disabled = true;
          withdrawForm.submit();
        }
      });
    }

    // 2) Reddedildikten sonra 24 saatlik geri sayım göstergesi
    const cooldownEl = document.getElementById('appStatusCooldownLive');
    if (cooldownEl && cfg.nextApplyAt) {
      const targetTs = Number(cfg.nextApplyAt);
      const updateCooldown = () => {
        const diff = targetTs - Date.now();
        if (diff <= 0) {
          global.location.reload();
          return;
        }
        const totalMin = Math.ceil(diff / 60000);
        const hrs = Math.floor(totalMin / 60);
        const mins = totalMin % 60;
        const parts = [];
        if (hrs > 0) parts.push(hrs + ' sa');
        parts.push(mins + ' dk');
        cooldownEl.textContent = ' (' + (i18n.countdownPrefix ? i18n.countdownPrefix + ' ' : '') + parts.join(' ') + ')';
      };
      updateCooldown();
      global.setInterval(updateCooldown, 30000);
    }

    // 3) Bekleyen başvuru için 10 sn'de bir durum yoklaması (SSE gerekmez)
    if (cfg.status !== 'pending') return;

    const pollUrl = cfg.pollUrl || '/api/basvuru-durumu';
    const pollMs = Math.max(4000, Number(cfg.pollMs) || 10000);
    let timerId = null;

    async function pollOnce() {
      if (document.hidden) return;
      try {
        const res = await fetch(pollUrl, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          credentials: 'same-origin',
        });
        if (!res.ok) return;
        const data = await res.json().catch(() => null);
        if (!data || !data.ok) return;

        if (data.status === 'active') {
          if (timerId) global.clearInterval(timerId);
          const pendingCard = document.getElementById('appStatusPendingCard');
          const approvedCard = document.getElementById('appStatusApprovedCard');
          const titleEl = document.getElementById('appStatusApprovedTitle');
          if (pendingCard) pendingCard.hidden = true;
          if (titleEl && data.displayName && i18n.approvedTitle) {
            titleEl.textContent = i18n.approvedTitle.replace('{name}', data.displayName);
          }
          if (approvedCard) approvedCard.hidden = false;
          global.setTimeout(() => {
            global.location.href = data.redirectUrl || '/';
          }, 1800);
          return;
        }

        if (data.status && data.status !== 'pending') {
          if (timerId) global.clearInterval(timerId);
          global.location.reload();
          return;
        }

        if (data.outboxState && cfg.outboxState && data.outboxState !== cfg.outboxState) {
          global.location.reload();
        }
      } catch (_) {}
    }

    timerId = global.setInterval(pollOnce, pollMs);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) pollOnce();
    });
  });
})(window);
