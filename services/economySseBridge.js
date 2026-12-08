/**
 * ==============================================================================
 * 📡 PIYADE WORLD — EKONOMİ TEK BAĞLANTILI BOT SSE KÖPRÜSÜ VE DAĞITIM MERKEZİ
 * ==============================================================================
 * - Site sunucusu bota YALNIZCA TEK kalıcı SSE bağlantısı açar:
 *   GET /api/economy/stream (Authorization + X-Actor-Type: site-service + Last-Event-ID).
 * - Kopunca üstel geri çekilme + full jitter (500ms..15sn) ile yeniden bağlanır ve
 *   Last-Event-ID ile kaçırılan olayları yakalar (catch-up).
 * - Olay gizliliği (KESİN YALITIM):
 *   • Herkese açık olaylar (snapshot, tick, candle, news, event, halt, resume, mood,
 *     lottery, bot_status) -> tüm bağlı ekonomi üyelerine yayınlanır.
 *   • Hesap etiketli olaylar (fill, wallet, game) -> YALNIZCA data.acct oturumuna!
 *   • Düello olayları (duel) -> YALNIZCA taraf olan hesaplara (acct, challengerAcct,
 *     opponentAcct) — başka hiçbir üyeye ASLA sızmaz!
 * ==============================================================================
 */

const http = require('http');
const https = require('https');
const appConfig = require('../config/app.config');
const { getEconomyProxy } = require('./economyProxy');

const PUBLIC_EVENTS = new Set([
  'snapshot',
  'tick',
  'candle',
  'news',
  'event',
  'halt',
  'resume',
  'mood',
  'lottery',
  'bot_status',
]);

const PRIVATE_ACCOUNT_EVENTS = new Set([
  'fill',
  'wallet',
  'game',
  'transfer.received',
  'lottery.result',
  'duel.offer',
  'duel.update',
  'duel.result',
]);
const DUEL_EVENTS = new Set(['duel']);

const BACKOFF_STEPS_MS = [500, 1000, 2000, 4000, 8000, 15000];
const MAX_CONN_PER_ACCOUNT = 8;
const MAX_BUFFER_PER_ACCOUNT = 100;
const HEARTBEAT_MS = 15000;

class EconomySseBridge {
  constructor({
    baseUrl = null,
    apiSecret = null,
    proxy = null,
    heartbeatMs = HEARTBEAT_MS,
    rng = Math.random,
  } = {}) {
    this._customBaseUrl = baseUrl;
    this._customApiSecret = apiSecret;
    this._proxy = proxy;
    this.heartbeatMs = heartbeatMs;
    this._rng = rng;

    // Tarayıcı aboneleri: acct -> Set<ClientRecord>
    this.clientsByAcct = new Map();
    this.eventBufferByAcct = new Map();
    this.clientEventSeq = 0;

    // Bot upstream SSE durumu (TEK kalıcı bağlantı)
    this._started = false;
    this._upstreamReq = null;
    this._upstreamRes = null;
    this._upstreamConnected = false;
    this._upstreamReconnectTimer = null;
    this._upstreamAttempt = 0;
    this._lastUpstreamEventId = null;
    this._upstreamConnectCount = 0;

    // Son bilinen snapshot (yeni bağlanan tarayıcılara anlık ilk veri)
    this._lastSnapshot = null;
    this._lastMood = null;
  }

  _getBaseUrl() {
    const raw =
      this._customBaseUrl ||
      (process.env.BOT_API_URL ? process.env.BOT_API_URL.trim() : '') ||
      appConfig.BOT_API_URL ||
      'http://localhost:3000';
    return raw.replace(/\/+$/, '');
  }

  _getApiSecret() {
    return (
      this._customApiSecret ||
      (process.env.API_SECRET ? process.env.API_SECRET.trim() : '') ||
      appConfig.API_SECRET ||
      ''
    );
  }

  _getProxy() {
    return this._proxy || getEconomyProxy();
  }

  isUpstreamOnline() {
    return Boolean(this._upstreamConnected);
  }

  getStats() {
    let totalClients = 0;
    for (const set of this.clientsByAcct.values()) {
      totalClients += set ? set.size : 0;
    }
    return {
      started: this._started,
      upstreamConnected: this._upstreamConnected,
      upstreamConnectCount: this._upstreamConnectCount,
      lastUpstreamEventId: this._lastUpstreamEventId,
      connectedAccounts: this.clientsByAcct.size,
      totalBrowserConnections: totalClients,
    };
  }

  start() {
    if (this._started) return;
    this._started = true;
    this._connectUpstream();
  }

  stop() {
    this._started = false;
    this._clearReconnectTimer();
    this._destroyUpstream();
    this.closeAllBrowserClients();
  }

  _clearReconnectTimer() {
    if (this._upstreamReconnectTimer) {
      clearTimeout(this._upstreamReconnectTimer);
      this._upstreamReconnectTimer = null;
    }
  }

  _destroyUpstream() {
    if (this._upstreamReq) {
      try {
        this._upstreamReq.destroy();
      } catch (_) {}
      this._upstreamReq = null;
    }
    if (this._upstreamRes) {
      try {
        this._upstreamRes.destroy();
      } catch (_) {}
      this._upstreamRes = null;
    }
    this._upstreamConnected = false;
  }

  _scheduleUpstreamReconnect() {
    if (!this._started || this._upstreamReconnectTimer) return;
    const idx = Math.min(BACKOFF_STEPS_MS.length - 1, this._upstreamAttempt);
    const cap = BACKOFF_STEPS_MS[idx];
    this._upstreamAttempt += 1;
    const jitter = Math.max(100, Math.floor(this._rng() * cap));
    this._upstreamReconnectTimer = setTimeout(() => {
      this._upstreamReconnectTimer = null;
      if (this._started) {
        this._connectUpstream();
      }
    }, jitter);
    if (this._upstreamReconnectTimer.unref) {
      this._upstreamReconnectTimer.unref();
    }
  }

  _connectUpstream() {
    if (!this._started) return;
    this._clearReconnectTimer();
    this._destroyUpstream();

    let urlObj;
    try {
      urlObj = new URL(`${this._getBaseUrl()}/api/economy/stream`);
    } catch (_) {
      this._scheduleUpstreamReconnect();
      return;
    }

    const transport = urlObj.protocol === 'https:' ? https : http;
    const headers = {
      Accept: 'text/event-stream',
      'Cache-Control': 'no-cache',
      Authorization: `Bearer ${this._getApiSecret()}`,
      'X-Actor-Type': 'site-service',
      'X-Actor-Id': 'site',
    };
    if (this._lastUpstreamEventId !== null) {
      headers['Last-Event-ID'] = String(this._lastUpstreamEventId);
    }

    this._upstreamConnectCount += 1;

    const req = transport.request(
      {
        protocol: urlObj.protocol,
        hostname: urlObj.hostname,
        port: urlObj.port || (urlObj.protocol === 'https:' ? 443 : 80),
        path: `${urlObj.pathname}${urlObj.search}`,
        method: 'GET',
        headers,
      },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          this._handleUpstreamDrop();
          return;
        }

        this._upstreamRes = res;
        this._upstreamConnected = true;
        this._upstreamAttempt = 0;
        this.broadcastPublic('bot_status', { online: true, ts: Date.now() }, { buffer: false });

        let rawBuf = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          rawBuf += chunk;
          const frames = rawBuf.split(/\r?\n\r?\n/);
          rawBuf = frames.pop() || '';
          for (const frame of frames) {
            this._parseAndRouteFrame(frame);
          }
        });

        res.on('end', () => this._handleUpstreamDrop());
        res.on('close', () => this._handleUpstreamDrop());
        res.on('error', () => this._handleUpstreamDrop());
      }
    );

    req.on('error', () => this._handleUpstreamDrop());
    req.setTimeout(45000, () => {
      // Bot 15 sn'de bir heartbeat yollar; 45 sn sessizlik kopma demektir
      try {
        req.destroy();
      } catch (_) {}
      this._handleUpstreamDrop();
    });

    this._upstreamReq = req;
    req.end();
  }

  _handleUpstreamDrop() {
    const wasOnline = this._upstreamConnected;
    this._destroyUpstream();
    if (wasOnline) {
      this.broadcastPublic('bot_status', { online: false, ts: Date.now() }, { buffer: false });
    }
    this._scheduleUpstreamReconnect();
  }

  /**
   * Tek bir SSE çerçevesini ayrıştırır ve gizlilik kurallarına göre dağıtır.
   */
  _parseAndRouteFrame(rawFrame) {
    if (!rawFrame || !rawFrame.trim()) return;
    const lines = rawFrame.split(/\r?\n/);
    let eventId = null;
    let eventType = 'message';
    const dataLines = [];

    for (const line of lines) {
      if (!line || line.startsWith(':')) continue; // heartbeat / yorum satırı
      const colonIdx = line.indexOf(':');
      const field = colonIdx === -1 ? line : line.slice(0, colonIdx);
      let value = colonIdx === -1 ? '' : line.slice(colonIdx + 1);
      if (value.startsWith(' ')) value = value.slice(1);

      if (field === 'id') eventId = value.trim();
      else if (field === 'event') eventType = value.trim();
      else if (field === 'data') dataLines.push(value);
    }

    if (eventId && /^\d+$/.test(eventId)) {
      this._lastUpstreamEventId = Number(eventId);
    }

    if (dataLines.length === 0) return;
    let payload;
    try {
      payload = JSON.parse(dataLines.join('\n'));
    } catch (_) {
      return;
    }

    this.routeUpstreamEvent(eventType, payload);
  }

  /**
   * Bot SSE olayını türüne göre ya herkese (kamusal) ya da YALNIZCA ilgili hesaplara iletir.
   * Testler tarafından doğrudan da çağrılabilir.
   */
  routeUpstreamEvent(eventType, payload) {
    const type = String(eventType || '').trim();
    if (!type || !payload || typeof payload !== 'object') return 0;

    // 1) Kamusal piyasa/piyango olayları -> tüm bağlı ekonomi üyelerine
    if (PUBLIC_EVENTS.has(type)) {
      if (type === 'snapshot') {
        this._lastSnapshot = payload;
        if (payload.mood) this._lastMood = payload.mood;
      } else if (type === 'mood') {
        this._lastMood = payload;
      }
      try {
        this._getProxy().updateSnapshotFromSse(type, payload);
      } catch (_) {}
      return this.broadcastPublic(type, payload, { buffer: type !== 'snapshot' });
    }

    // 2) Hesap etiketli özel olaylar (fill, wallet, game) -> YALNIZCA sahibine!
    if (PRIVATE_ACCOUNT_EVENTS.has(type)) {
      const targetAcct = typeof payload.acct === 'string' ? payload.acct.trim() : '';
      if (!targetAcct) return 0;
      return this.sendToAccount(targetAcct, type, payload, { buffer: true });
    }

    // 3) Düello olayları -> YALNIZCA teklif eden ve rakip hesaba!
    if (DUEL_EVENTS.has(type)) {
      const targets = new Set();
      if (typeof payload.acct === 'string' && payload.acct.trim()) targets.add(payload.acct.trim());
      if (typeof payload.challengerAcct === 'string' && payload.challengerAcct.trim()) {
        targets.add(payload.challengerAcct.trim());
      }
      if (typeof payload.opponentAcct === 'string' && payload.opponentAcct.trim()) {
        targets.add(payload.opponentAcct.trim());
      }
      let totalSent = 0;
      for (const acct of targets) {
        totalSent += this.sendToAccount(acct, type, payload, { buffer: true });
      }
      return totalSent;
    }

    // Bilinmeyen olay türleri asla yayınlanmaz
    return 0;
  }

  _nextClientEventId() {
    this.clientEventSeq += 1;
    return this.clientEventSeq;
  }

  _bufferForAcct(acct, record) {
    let list = this.eventBufferByAcct.get(acct);
    if (!list) {
      list = [];
      this.eventBufferByAcct.set(acct, list);
    }
    list.push(record);
    if (list.length > MAX_BUFFER_PER_ACCOUNT) {
      list.splice(0, list.length - MAX_BUFFER_PER_ACCOUNT);
    }
  }

  _formatClientFrame(record) {
    return `id: ${record.id}\nevent: ${record.type}\ndata: ${JSON.stringify(record.data)}\n\n`;
  }

  _safeWrite(client, chunk) {
    if (!client || client.closed || client.res.writableEnded || client.res.destroyed) {
      this._removeClient(client);
      return false;
    }
    try {
      client.res.write(chunk);
      if (typeof client.res.flush === 'function') {
        client.res.flush();
      }
      return true;
    } catch (_) {
      this._removeClient(client);
      return false;
    }
  }

  _removeClient(client) {
    if (!client || client.closed) return;
    client.closed = true;
    if (client.heartbeatTimer) {
      clearInterval(client.heartbeatTimer);
      client.heartbeatTimer = null;
    }
    const set = this.clientsByAcct.get(client.acct);
    if (set) {
      set.delete(client);
      if (set.size === 0) {
        this.clientsByAcct.delete(client.acct);
      }
    }
    try {
      if (!client.res.writableEnded) client.res.end();
    } catch (_) {}
  }

  /**
   * Bir tarayıcı SSE istemcisini (GET /borsa/akis) kendi hesap kimliğiyle abone eder.
   */
  subscribeBrowser(acct, req, res) {
    const cleanAcct = String(acct || '').trim();
    if (!cleanAcct) return null;

    // İlk tarayıcı bağlandığında bota tek upstream SSE bağlantısını otomatik başlat
    if (!this._started) {
      this.start();
    }

    let acctSet = this.clientsByAcct.get(cleanAcct);
    if (acctSet && acctSet.size >= MAX_CONN_PER_ACCOUNT) {
      let oldest = null;
      for (const c of acctSet) {
        if (!oldest || c.connectedAt < oldest.connectedAt) oldest = c;
      }
      if (oldest) {
        this._safeWrite(
          oldest,
          `event: disconnect\ndata: ${JSON.stringify({ reason: 'replaced_by_other_tab' })}\n\n`
        );
        this._removeClient(oldest);
      }
      acctSet = this.clientsByAcct.get(cleanAcct);
    }

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }

    if (!acctSet) {
      acctSet = new Set();
      this.clientsByAcct.set(cleanAcct, acctSet);
    }

    const client = {
      acct: cleanAcct,
      res,
      connectedAt: Date.now(),
      closed: false,
      heartbeatTimer: null,
    };
    acctSet.add(client);

    this._safeWrite(client, `retry: 3000\n\n`);
    this._safeWrite(
      client,
      this._formatClientFrame({
        id: this._nextClientEventId(),
        type: 'connected',
        data: { botOnline: this._upstreamConnected, ts: Date.now() },
      })
    );

    // Last-Event-ID catch-up veya taze snapshot
    const rawLastId = req.headers['last-event-id'] || (req.query && req.query.lastEventId) || '';
    const lastIdNum = Number.parseInt(String(rawLastId).trim(), 10);
    if (Number.isFinite(lastIdNum) && lastIdNum > 0) {
      const buffered = this.eventBufferByAcct.get(cleanAcct) || [];
      for (const item of buffered) {
        if (item.id > lastIdNum) {
          this._safeWrite(client, this._formatClientFrame(item));
        }
      }
    } else if (this._lastSnapshot) {
      this._safeWrite(
        client,
        `event: snapshot\ndata: ${JSON.stringify(this._lastSnapshot)}\n\n`
      );
    }

    client.heartbeatTimer = setInterval(() => {
      if (client.closed) return;
      this._safeWrite(client, `: ping\n\nevent: ping\ndata: {}\n\n`);
    }, this.heartbeatMs);
    if (client.heartbeatTimer.unref) {
      client.heartbeatTimer.unref();
    }

    const cleanup = () => this._removeClient(client);
    req.on('close', cleanup);
    req.on('aborted', cleanup);
    res.on('close', cleanup);
    res.on('error', cleanup);

    return client;
  }

  sendToAccount(acct, type, data = {}, { buffer = true } = {}) {
    const cleanAcct = String(acct || '').trim();
    if (!cleanAcct) return 0;
    const record = {
      id: this._nextClientEventId(),
      type,
      data,
      ts: Date.now(),
    };
    if (buffer) {
      this._bufferForAcct(cleanAcct, record);
    }
    const set = this.clientsByAcct.get(cleanAcct);
    if (!set || set.size === 0) return 0;
    const frame = this._formatClientFrame(record);
    let sent = 0;
    for (const c of [...set]) {
      if (this._safeWrite(c, frame)) sent += 1;
    }
    return sent;
  }

  broadcastPublic(type, data = {}, { buffer = true } = {}) {
    let totalSent = 0;
    for (const acct of [...this.clientsByAcct.keys()]) {
      totalSent += this.sendToAccount(acct, type, data, { buffer });
    }
    return totalSent;
  }

  closeAllBrowserClients() {
    for (const set of [...this.clientsByAcct.values()]) {
      for (const c of [...set]) {
        this._removeClient(c);
      }
    }
    this.clientsByAcct.clear();
  }
}

let singletonBridge = null;

function getEconomySseBridge() {
  if (!singletonBridge) {
    singletonBridge = new EconomySseBridge();
  }
  return singletonBridge;
}

function setEconomySseBridgeForTesting(instance) {
  if (singletonBridge && singletonBridge !== instance) {
    try {
      singletonBridge.stop();
    } catch (_) {}
  }
  singletonBridge = instance || null;
}

module.exports = {
  EconomySseBridge,
  PUBLIC_EVENTS,
  PRIVATE_ACCOUNT_EVENTS,
  DUEL_EVENTS,
  getEconomySseBridge,
  setEconomySseBridgeForTesting,
};
