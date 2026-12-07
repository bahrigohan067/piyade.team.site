/**
 * ==============================================================================
 * 🔌 PIYADE WORLD — BOT EKONOMİ API VEKİL (PROXY) SERVİSİ
 * ==============================================================================
 * - Bot API'ye YALNIZCA site-service aktörüyle (Bearer + X-Actor-Type: site-service
 *   + X-Actor-Id: site) ve sunucu oturumundan gelen X-Acting-Account ile bağlanır.
 * - Her yazan (POST/DELETE) istekte benzersiz Idempotency-Key üretip iletir.
 * - Okuma uçlarında kısa bellek önbelleği (tick/piyasa 2 sn, mood 2 sn, mum ETag).
 * - Bot erişilemezse son bilinen piyasa görüntüsünü soluk gösterim için korur.
 * - Botun iç hataları kullanıcıya ASLA sızdırılmaz; tüm hata kodları yerelleştirilir.
 * ==============================================================================
 */

const crypto = require('crypto');
const appConfig = require('../config/app.config');
const economyConfig = require('../config/economy.config');

const BOT_ERROR_LOCALE_MAP = Object.freeze({
  INSUFFICIENT_FUNDS: 'economy.err.INSUFFICIENT_FUNDS',
  OPPONENT_INSUFFICIENT_FUNDS: 'economy.err.OPPONENT_INSUFFICIENT_FUNDS',
  MARKET_HALTED: 'economy.err.MARKET_HALTED',
  COOLDOWN: 'economy.err.COOLDOWN',
  LIMIT_REACHED: 'economy.err.LIMIT_REACHED',
  LOSS_LIMIT_REACHED: 'economy.err.LOSS_LIMIT_REACHED',
  ON_BREAK: 'economy.err.ON_BREAK',
  NEW_MEMBER: 'economy.err.NEW_MEMBER',
  NEW_MEMBER_MAX_BET: 'economy.err.NEW_MEMBER_MAX_BET',
  ROLE_REQUIRED: 'economy.err.ROLE_REQUIRED',
  GAMES_ROLE_REQUIRED: 'economy.err.ROLE_REQUIRED',
  ACCOUNT_FROZEN: 'economy.err.ACCOUNT_FROZEN',
  ACCOUNT_NOT_ELIGIBLE: 'economy.err.ACCOUNT_NOT_ELIGIBLE',
  ECONOMY_WRITE_LOCKED: 'economy.err.ECONOMY_WRITE_LOCKED',
  GAME_ACTIVE: 'economy.err.GAME_ACTIVE',
  WRONG_PLATFORM: 'economy.err.WRONG_PLATFORM',
  SESSION_EXPIRED: 'economy.err.SESSION_EXPIRED',
  OFFER_EXPIRED: 'economy.err.OFFER_EXPIRED',
  BET_TOO_HIGH: 'economy.err.BET_TOO_HIGH',
  BET_TOO_LOW: 'economy.err.BET_TOO_LOW',
  NO_TILES_REVEALED: 'economy.err.NO_TILES_REVEALED',
  TILE_ALREADY_REVEALED: 'economy.err.TILE_ALREADY_REVEALED',
  INVALID_ACTION: 'economy.err.INVALID_ACTION',
  INVALID_AMOUNT: 'economy.err.INVALID_AMOUNT',
  VALIDATION_ERROR: 'economy.err.VALIDATION_ERROR',
  DUPLICATE_REQUEST: 'economy.err.DUPLICATE_REQUEST',
  GAME_DISABLED: 'economy.err.GAME_DISABLED',
  UNKNOWN_GAME: 'economy.err.UNKNOWN_GAME',
  NOT_YOUR_TURN: 'economy.err.NOT_YOUR_TURN',
  NOT_FOUND: 'economy.err.NOT_FOUND',
  RATE_LIMITED: 'economy.err.RATE_LIMITED',
  BOT_UNREACHABLE: 'economy.err.BOT_UNREACHABLE',
});

// İstemciye güvenle aktarılabilen ek meta alanları (iç hata metinleri hariç!)
const SAFE_ERROR_META_KEYS = Object.freeze([
  'nextDailyAt',
  'nextAvailableAt',
  'breakUntil',
  'maxBet',
  'maxPositionPi',
  'required',
  'balance',
  'activePlatform',
  'sessionId',
  'threshold',
  'netWorth',
  'remainingToday',
  'reason',
  'minLimit',
  'maxLimit',
]);

class EconomyProxyService {
  constructor({
    baseUrl = null,
    apiSecret = null,
    timeoutMs = 8000,
    fetchFn = null,
  } = {}) {
    this._customBaseUrl = baseUrl;
    this._customApiSecret = apiSecret;
    this.timeoutMs = timeoutMs;
    this._fetchFn = fetchFn;

    // Kısa okuma önbellekleri ve son bilinen piyasa görüntüsü
    this._marketsCache = { data: null, expiresAt: 0, fetchedAt: 0 };
    this._moodCache = { data: null, expiresAt: 0 };
    this._newsCache = { data: null, expiresAt: 0 };
    this._lastKnownMarkets = null;
    this._lastKnownMood = null;
    this._lastBotSuccessAt = 0;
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

  _getFetch() {
    return this._fetchFn || globalThis.fetch;
  }

  clearCaches() {
    this._marketsCache = { data: null, expiresAt: 0, fetchedAt: 0 };
    this._moodCache = { data: null, expiresAt: 0 };
    this._newsCache = { data: null, expiresAt: 0 };
  }

  resetAllForTesting() {
    this.clearCaches();
    this._lastKnownMarkets = null;
    this._lastKnownMood = null;
    this._lastBotSuccessAt = 0;
  }

  getLastKnownMarketSnapshot() {
    return {
      markets: this._lastKnownMarkets,
      mood: this._lastKnownMood,
      lastBotSuccessAt: this._lastBotSuccessAt,
    };
  }

  updateSnapshotFromSse(eventType, data) {
    if (!data || typeof data !== 'object') return;
    if (eventType === 'snapshot' && Array.isArray(data.markets)) {
      this._lastKnownMarkets = {
        ok: true,
        paused: Boolean(data.paused),
        mood: data.mood || this._lastKnownMood,
        items: data.markets,
      };
      if (data.mood) this._lastKnownMood = data.mood;
      this._marketsCache = {
        data: this._lastKnownMarkets,
        expiresAt: Date.now() + economyConfig.CACHE_TTL_MS.MARKETS_TICK,
        fetchedAt: Date.now(),
      };
      this._lastBotSuccessAt = Date.now();
    } else if (eventType === 'mood' && typeof data.score === 'number') {
      this._lastKnownMood = data;
      this._moodCache = {
        data: { ok: true, mood: data },
        expiresAt: Date.now() + economyConfig.CACHE_TTL_MS.MOOD,
      };
      if (this._lastKnownMarkets) {
        this._lastKnownMarkets = { ...this._lastKnownMarkets, mood: data };
      }
      this._lastBotSuccessAt = Date.now();
    } else if (eventType === 'tick' && data.prices && this._lastKnownMarkets && Array.isArray(this._lastKnownMarkets.items)) {
      // Son bilinen önbelleği canlı tick fiyatlarıyla güncel tut
      const prices = data.prices;
      this._lastKnownMarkets.items = this._lastKnownMarkets.items.map((item) => {
        const nextPrice = prices[item.code];
        if (!nextPrice) return item;
        const pStr = typeof nextPrice === 'object' ? String(nextPrice.priceMilli || item.priceMilli) : String(nextPrice);
        const spark = Array.isArray(item.sparkline) ? [...item.sparkline, pStr].slice(-48) : [pStr];
        return {
          ...item,
          priceMilli: pStr,
          ...(typeof nextPrice === 'object' && typeof nextPrice.change24hPct === 'number'
            ? { change24hPct: nextPrice.change24hPct }
            : {}),
          sparkline: spark,
        };
      });
      this._lastBotSuccessAt = Date.now();
    }
  }

  /**
   * Bot hata kodunu kullanıcı dostu yerelleştirilmiş mesaja çevirir.
   * Botun ham iç hata mesajı veya yığın izi ASLA dışarı sızmaz.
   */
  localizeBotError(code, tFn, fallbackLang = 'tr') {
    const cleanCode = String(code || 'INTERNAL_ERROR').trim().toUpperCase();
    const localeKey = BOT_ERROR_LOCALE_MAP[cleanCode] || 'economy.err.GENERIC';
    if (typeof tFn === 'function') {
      const translated = tFn(localeKey);
      if (translated && translated !== localeKey) {
        return translated;
      }
    }
    if (fallbackLang === 'en') {
      return cleanCode === 'BOT_UNREACHABLE'
        ? 'Market service is currently unreachable. Please try again shortly.'
        : 'Economy request could not be completed. Please try again.';
    }
    return cleanCode === 'BOT_UNREACHABLE'
      ? 'Piyasa servisine şu an ulaşılamıyor. Lütfen kısa süre sonra tekrar dene.'
      : 'Ekonomi işlemi tamamlanamadı. Lütfen tekrar dene.';
  }

  /**
   * İzinli bir bot ekonomi ucuna güvenli istek atar.
   */
  async request({
    method = 'GET',
    subPath,
    query = null,
    body = null,
    actingAcct = null,
    idempotencyKey = null,
    ifNoneMatch = null,
    t = null,
    lang = 'tr',
  }) {
    const cleanMethod = String(method || 'GET').toUpperCase();
    const cleanSubPath = String(subPath || '').trim();
    // Yol enjeksiyonu savunması: mutlaka '/' ile başlamalı, '..' veya şema içermemeli
    if (!cleanSubPath.startsWith('/') || cleanSubPath.includes('..') || cleanSubPath.includes('\\') || /\s/.test(cleanSubPath)) {
      return {
        ok: false,
        status: 400,
        code: 'VALIDATION_ERROR',
        error: this.localizeBotError('VALIDATION_ERROR', t, lang),
      };
    }

    const url = new URL(`${this._getBaseUrl()}/api/economy${cleanSubPath}`);
    if (query && typeof query === 'object') {
      for (const [k, v] of Object.entries(query)) {
        if (v !== undefined && v !== null && v !== '') {
          url.searchParams.set(k, String(v));
        }
      }
    }

    const headers = {
      Accept: 'application/json',
      Authorization: `Bearer ${this._getApiSecret()}`,
      'X-Actor-Type': 'site-service',
      'X-Actor-Id': 'site',
    };

    if (actingAcct) {
      if (!economyConfig.ACTING_ACCT_RE.test(String(actingAcct))) {
        return {
          ok: false,
          status: 400,
          code: 'VALIDATION_ERROR',
          error: this.localizeBotError('VALIDATION_ERROR', t, lang),
        };
      }
      headers['X-Acting-Account'] = String(actingAcct);
    }

    if (ifNoneMatch) {
      headers['If-None-Match'] = String(ifNoneMatch);
    }

    const isWrite = cleanMethod === 'POST' || cleanMethod === 'DELETE' || cleanMethod === 'PUT' || cleanMethod === 'PATCH';
    if (isWrite) {
      const idem =
        typeof idempotencyKey === 'string' && idempotencyKey.trim() && idempotencyKey.trim().length <= 120
          ? idempotencyKey.trim()
          : `site_${crypto.randomBytes(16).toString('hex')}`;
      headers['Idempotency-Key'] = idem;
    }

    const init = { method: cleanMethod, headers };
    if (body !== null && body !== undefined && cleanMethod !== 'GET' && cleanMethod !== 'HEAD') {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    if (timer.unref) timer.unref();
    init.signal = controller.signal;

    try {
      const fetchFn = this._getFetch();
      const resp = await fetchFn(url.toString(), init);
      clearTimeout(timer);

      if (resp.status === 304) {
        this._lastBotSuccessAt = Date.now();
        return {
          ok: true,
          notModified: true,
          status: 304,
          etag: resp.headers.get('etag') || null,
          data: null,
        };
      }

      let parsed = null;
      try {
        parsed = await resp.json();
      } catch (_) {
        parsed = null;
      }

      if (resp.ok && parsed && typeof parsed === 'object') {
        this._lastBotSuccessAt = Date.now();
        return {
          ok: true,
          status: resp.status,
          etag: resp.headers.get('etag') || null,
          data: parsed,
        };
      }

      // Hata yanıtı: bot iç detayını sızdırma, koddan yerelleştir
      const rawCode =
        parsed && typeof parsed.code === 'string' && parsed.code.trim()
          ? parsed.code.trim().toUpperCase()
          : resp.status >= 500
            ? 'BOT_UNREACHABLE'
            : 'VALIDATION_ERROR';

      const safeMeta = {};
      if (parsed && typeof parsed === 'object') {
        for (const key of SAFE_ERROR_META_KEYS) {
          if (parsed[key] !== undefined) safeMeta[key] = parsed[key];
        }
      }

      const clientStatus = resp.status >= 400 && resp.status < 500 ? resp.status : 503;
      return {
        ok: false,
        status: clientStatus,
        code: rawCode,
        error: this.localizeBotError(rawCode, t, lang),
        meta: safeMeta,
      };
    } catch (_) {
      clearTimeout(timer);
      return {
        ok: false,
        status: 503,
        code: 'BOT_UNREACHABLE',
        error: this.localizeBotError('BOT_UNREACHABLE', t, lang),
        botUnreachable: true,
        meta: {},
      };
    }
  }

  /**
   * 2 sn kısa önbellekli piyasa listesi (bot kapalıysa son bilinen veriyle nazik bayat yanıt döner).
   */
  async getMarkets({ lang = 'tr', t = null, forceFresh = false } = {}) {
    const now = Date.now();
    if (!forceFresh && this._marketsCache.data && this._marketsCache.expiresAt > now) {
      return { ok: true, status: 200, data: this._marketsCache.data, cached: true };
    }
    const res = await this.request({ method: 'GET', subPath: '/markets', query: { lang }, t, lang });
    if (res.ok && res.data) {
      this._marketsCache = {
        data: res.data,
        expiresAt: now + economyConfig.CACHE_TTL_MS.MARKETS_TICK,
        fetchedAt: now,
      };
      this._lastKnownMarkets = res.data;
      if (res.data.mood) this._lastKnownMood = res.data.mood;
      return res;
    }
    if (this._lastKnownMarkets) {
      return {
        ok: true,
        status: 200,
        stale: true,
        botOnline: false,
        data: { ...this._lastKnownMarkets, stale: true, botOnline: false },
      };
    }
    return res;
  }

  async getMood({ lang = 'tr', t = null } = {}) {
    const now = Date.now();
    if (this._moodCache.data && this._moodCache.expiresAt > now) {
      return { ok: true, status: 200, data: this._moodCache.data, cached: true };
    }
    const res = await this.request({ method: 'GET', subPath: '/market/mood', query: { lang }, t, lang });
    if (res.ok && res.data) {
      this._moodCache = { data: res.data, expiresAt: now + economyConfig.CACHE_TTL_MS.MOOD };
      if (res.data.mood) this._lastKnownMood = res.data.mood;
      return res;
    }
    if (this._lastKnownMood) {
      return { ok: true, status: 200, stale: true, data: { ok: true, mood: this._lastKnownMood, stale: true } };
    }
    return res;
  }

  /**
   * Google üyesinin ekonomi hesap durumunu (frozen | active | deleted) bota senkronize eder.
   * ECONOMY_ENABLED kapalıysa veya bot ulaşılamazsa üye akışını asla engellemez.
   */
  async syncGoogleAccountStatus(memberId, status, reason = 'SITE_LIFECYCLE') {
    if (!appConfig.isEconomyEnabled()) {
      return { skipped: true, reason: 'ECONOMY_DISABLED' };
    }
    const cleanId = String(memberId || '').trim();
    const cleanStatus = String(status || '').trim().toLowerCase();
    if (!cleanId || !['active', 'frozen', 'deleted'].includes(cleanStatus)) {
      return { ok: false, code: 'VALIDATION_ERROR' };
    }
    const acct = `g:${cleanId}`;
    if (!economyConfig.ACTING_ACCT_RE.test(acct)) {
      return { ok: false, code: 'VALIDATION_ERROR' };
    }
    const idem = `life:${acct}:${cleanStatus}:${Math.floor(Date.now() / 5000)}`;
    try {
      return await this.request({
        method: 'POST',
        subPath: `/accounts/${encodeURIComponent(acct)}/status`,
        body: { status: cleanStatus, reason: String(reason || 'SITE_LIFECYCLE').slice(0, 80) },
        idempotencyKey: idem,
      });
    } catch (_) {
      return { ok: false, code: 'BOT_UNREACHABLE' };
    }
  }
}

let singletonProxy = null;

function getEconomyProxy() {
  if (!singletonProxy) {
    singletonProxy = new EconomyProxyService();
  }
  return singletonProxy;
}

function setEconomyProxyForTesting(instance) {
  singletonProxy = instance || null;
}

module.exports = {
  EconomyProxyService,
  BOT_ERROR_LOCALE_MAP,
  getEconomyProxy,
  setEconomyProxyForTesting,
};
