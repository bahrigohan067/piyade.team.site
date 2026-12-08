/**
 * ==============================================================================
 * 📡 PIYADE WORLD — EKONOMİ TARAYICI CANLI AKIŞ YÖNETİCİSİ (economy-realtime.js)
 * ==============================================================================
 * - Mevcut realtime.js ilkeleriyle: tarayıcı genelinde TEK SSE bağlantısı
 *   (navigator.locks lider sekme + BroadcastChannel dağıtımı).
 * - Sessiz üstel geri çekilme (250ms..15sn + jitter), 45 sn bekçi (watchdog),
 *   online/visibility/focus olaylarında anında yenileme.
 * - Ağ kopması veya 5xx hatasında kullanıcıyı ASLA oturumdan atmaz; yalnızca
 *   bot_status { online: false } bildirerek paneli soluk/güvenli moda geçirir.
 * ==============================================================================
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.EconomyRealtime = factory();
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const BACKOFF_MS = [250, 500, 1000, 2000, 4000, 8000, 15000];
  const WATCHDOG_MS = 45000;
  const LOCK_NAME = 'piyade_economy_sse_leader_v1';
  const CHANNEL_NAME = 'piyade_economy_sse_v1';

  const ECONOMY_EVENTS = [
    'connected',
    'ping',
    'snapshot',
    'tick',
    'candle',
    'news',
    'event',
    'halt',
    'resume',
    'mood',
    'lottery',
    'lottery.result',
    'fill',
    'wallet',
    'game',
    'transfer.received',
    'duel',
    'duel.offer',
    'duel.update',
    'duel.result',
    'bot_status',
    'disconnect',
  ];

  function createEconomyRealtime(options = {}) {
    const streamUrl = options.streamUrl || '/borsa/akis';
    const win = options.win || (typeof window !== 'undefined' ? window : null);
    const nav = options.nav || (typeof navigator !== 'undefined' ? navigator : null);
    const doc = options.doc || (typeof document !== 'undefined' ? document : null);
    const EventSourceCtor = options.EventSourceCtor || (typeof EventSource !== 'undefined' ? EventSource : null);
    const BroadcastChannelCtor =
      options.BroadcastChannelCtor || (typeof BroadcastChannel !== 'undefined' ? BroadcastChannel : null);

    const tabId = `eco_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e9).toString(36)}`;
    const listeners = new Map();

    let started = false;
    let destroyed = false;
    let isLeader = false;
    let lockRelease = null;
    let channel = null;
    let sse = null;
    let attempt = 0;
    let lastEventId = 0;
    let reconnectTimer = null;
    let watchdogTimer = null;
    let botOnline = true;
    let status = 'idle';

    function emit(type, payload) {
      const set = listeners.get(type);
      if (!set) return;
      for (const fn of [...set]) {
        try {
          fn(payload);
        } catch (_) {}
      }
    }

    function on(type, fn) {
      if (!type || typeof fn !== 'function') return () => {};
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
      return () => {
        const s = listeners.get(type);
        if (s) s.delete(fn);
      };
    }

    function postChannel(msg) {
      if (!channel) return;
      try {
        channel.postMessage(Object.assign({ senderTabId: tabId }, msg));
      } catch (_) {}
    }

    function clearTimers() {
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (watchdogTimer) {
        clearTimeout(watchdogTimer);
        watchdogTimer = null;
      }
    }

    function teardownSse() {
      if (watchdogTimer) {
        clearTimeout(watchdogTimer);
        watchdogTimer = null;
      }
      if (sse) {
        try {
          sse.close();
        } catch (_) {}
        sse = null;
      }
    }

    function resetWatchdog() {
      if (watchdogTimer) clearTimeout(watchdogTimer);
      if (destroyed || !isLeader || !sse) return;
      watchdogTimer = setTimeout(() => {
        if (destroyed || !isLeader) return;
        teardownSse();
        setStatus('reconnecting');
        scheduleReconnect(true);
      }, WATCHDOG_MS);
    }

    function setStatus(nextStatus) {
      status = nextStatus;
      emit('status', { status, botOnline, isLeader });
      if (isLeader) {
        postChannel({ kind: 'status', status, botOnline });
      }
    }

    function scheduleReconnect(immediate) {
      if (destroyed || !isLeader || reconnectTimer) return;
      const cap = BACKOFF_MS[Math.min(BACKOFF_MS.length - 1, attempt)];
      attempt += 1;
      const delay = immediate ? 100 : Math.max(150, Math.floor(Math.random() * cap));
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        if (!destroyed && isLeader) connectNow();
      }, delay);
    }

    function connectNow() {
      if (destroyed || !isLeader || !EventSourceCtor) return;
      teardownSse();
      setStatus('connecting');

      const sep = streamUrl.includes('?') ? '&' : '?';
      const url = lastEventId > 0 ? `${streamUrl}${sep}lastEventId=${lastEventId}` : streamUrl;

      try {
        sse = new EventSourceCtor(url, { withCredentials: true });
      } catch (_) {
        scheduleReconnect(false);
        return;
      }

      resetWatchdog();

      sse.onopen = () => {
        attempt = 0;
        setStatus('connected');
        resetWatchdog();
      };

      sse.onerror = () => {
        if (destroyed) return;
        teardownSse();
        setStatus('reconnecting');
        scheduleReconnect(false);
      };

      ECONOMY_EVENTS.forEach((evName) => {
        sse.addEventListener(evName, (ev) => {
          resetWatchdog();
          if (ev && ev.lastEventId && /^\d+$/.test(String(ev.lastEventId))) {
            lastEventId = Number(ev.lastEventId);
          }
          if (evName === 'ping') return;
          let data = {};
          if (ev && typeof ev.data === 'string' && ev.data) {
            try {
              data = JSON.parse(ev.data);
            } catch (_) {
              data = {};
            }
          }
          if (evName === 'connected' && typeof data.botOnline === 'boolean') {
            botOnline = data.botOnline;
            setStatus('connected');
          } else if (evName === 'bot_status' && typeof data.online === 'boolean') {
            botOnline = data.online;
            setStatus(status);
          } else if (evName === 'disconnect' && data.reason === 'replaced_by_other_tab') {
            teardownSse();
            return;
          }
          emit(evName, data);
          if (isLeader) {
            postChannel({ kind: 'event', evName, data, lastEventId });
          }
        });
      });
    }

    function setupChannel() {
      if (!BroadcastChannelCtor) return;
      try {
        channel = new BroadcastChannelCtor(CHANNEL_NAME);
        channel.onmessage = (ev) => {
          const msg = ev && ev.data;
          if (!msg || msg.senderTabId === tabId) return;
          if (msg.kind === 'event' && msg.evName) {
            if (msg.lastEventId) lastEventId = Math.max(lastEventId, Number(msg.lastEventId) || 0);
            if (msg.evName === 'bot_status' && typeof msg.data?.online === 'boolean') {
              botOnline = msg.data.online;
            }
            emit(msg.evName, msg.data || {});
          } else if (msg.kind === 'status') {
            status = msg.status || status;
            if (typeof msg.botOnline === 'boolean') botOnline = msg.botOnline;
            emit('status', { status, botOnline, isLeader });
          } else if (msg.kind === 'request_reconnect' && isLeader) {
            attempt = 0;
            connectNow();
          }
        };
      } catch (_) {
        channel = null;
      }
    }

    function acquireLeadership() {
      if (nav && nav.locks && typeof nav.locks.request === 'function') {
        try {
          nav.locks
            .request(LOCK_NAME, () => {
              return new Promise((resolve) => {
                if (destroyed) {
                  resolve();
                  return;
                }
                lockRelease = resolve;
                isLeader = true;
                connectNow();
              });
            })
            .catch(() => {
              if (!destroyed && !isLeader) {
                isLeader = true;
                connectNow();
              }
            });
          return;
        } catch (_) {}
      }
      isLeader = true;
      connectNow();
    }

    function handleResumeTrigger() {
      if (destroyed) return;
      if (isLeader && status !== 'connected') {
        clearTimers();
        attempt = 0;
        connectNow();
      } else if (!isLeader && status !== 'connected') {
        postChannel({ kind: 'request_reconnect' });
      }
    }

    function start() {
      if (started || destroyed) return;
      started = true;
      setupChannel();
      acquireLeadership();
      if (win && typeof win.addEventListener === 'function') {
        win.addEventListener('online', handleResumeTrigger);
        win.addEventListener('focus', handleResumeTrigger);
      }
      if (doc && typeof doc.addEventListener === 'function') {
        doc.addEventListener('visibilitychange', () => {
          if (doc.visibilityState === 'visible') handleResumeTrigger();
        });
      }
    }

    function forceReconnect() {
      attempt = 0;
      if (isLeader) {
        clearTimers();
        connectNow();
      } else {
        postChannel({ kind: 'request_reconnect' });
      }
    }

    function destroy() {
      destroyed = true;
      clearTimers();
      teardownSse();
      if (channel) {
        try {
          channel.close();
        } catch (_) {}
        channel = null;
      }
      if (lockRelease) {
        try {
          lockRelease();
        } catch (_) {}
        lockRelease = null;
      }
    }

    return {
      start,
      on,
      forceReconnect,
      destroy,
      getState: () => ({ status, botOnline, isLeader, lastEventId }),
    };
  }

  return { createEconomyRealtime, ECONOMY_EVENTS };
});
