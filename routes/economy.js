/**
 * ==============================================================================
 * 💹 PIYADE WORLD — PI_COİN BORSA & EKONOMİ PANELİ ROTALARI (/borsa)
 * ==============================================================================
 * - Özellik bayrağı: ECONOMY_ENABLED (varsayılan KAPALI; kapalıyken /borsa* 404).
 * - Erişim: Yalnızca giriş yapmış ve kayıtlı Discord üyeleri (Askıda/Yasaklı hariç)
 *   veya durumu 'active' olan Google site üyeleri. noindex + X-Robots-Tag.
 * - X-Acting-Account HER ZAMAN oturumdan üretilir (d:<id> | g:<memberId>); istemciden ASLA!
 * - İnce beyaz listeli vekil (/borsa/api/*): parametre doğrulaması, gövde şeması,
 *   CSRF (global middleware), her yazan istekte Idempotency-Key, hesap başına hız sınırı
 *   (yazan 40/dk, okuyan 240/dk) ve yerelleştirilmiş hata kodları.
 * - Canlı akış (/borsa/akis): tek bot SSE bağlantısından olay türüne göre gizlilik
 *   yalıtımlı dağıtım (kamusal -> herkese; fill/wallet/game/duel -> yalnızca ilgili hesaba).
 * ==============================================================================
 */

const crypto = require('crypto');
const express = require('express');
const router = express.Router();

const appConfig = require('../config/app.config');
const authConfig = require('../config/auth.config');
const brandConfig = require('../config/brand.config');
const economyConfig = require('../config/economy.config');
const { ROLES, hasRole, isRegisteredMember } = require('../config/roles.config');
const { LOCALES } = require('../middlewares/i18n');
const botApiClient = require('../services/botApiClient');
const { getMemberStore } = require('../services/memberStore');
const { getEconomyProxy } = require('../services/economyProxy');
const { getEconomySseBridge } = require('../services/economySseBridge');
const { getEconomyTermsStore } = require('../services/economyTermsStore');

const {
  ASSET_CODE_RE,
  ENTITY_ID_RE,
  ACTING_ACCT_RE,
  ALLOWED_TIMEFRAMES,
  ALLOWED_EQUITY_PERIODS,
  ALLOWED_ORDER_TYPES,
  ALLOWED_ORDER_TTL_HOURS,
  ALLOWED_HISTORY_CATEGORIES,
  ALLOWED_GAME_IDS,
  ALLOWED_SESSION_ACTIONS,
  ALLOWED_DUEL_ACTIONS,
  ALLOWED_LEADERBOARD_PERIODS,
  PROXY_RATE_LIMITS,
} = economyConfig;

// Birleşik kişi rehberi 60 sn önbelleği (bot Discord + aktif Google üyeleri)
const DIRECTORY_CACHE_TTL_MS = 60 * 1000;
const unifiedDirectoryCache = {
  discordItems: [],
  discordFetchedAt: 0,
};

const TR_FOLD_MAP = {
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

function normalizeTrSearch(str) {
  return String(str || '')
    .replace(/[ıİIğĞüÜşŞöÖçÇ]/g, (ch) => TR_FOLD_MAP[ch] || ch)
    .toLowerCase()
    .trim();
}

// ============================================================================
// HESAP BAZLI HIZ SINIRLAYICILAR (Yazan: 40/dk, Okuyan: 240/dk)
// ============================================================================
function createAccountRateLimiter({ max, windowMs }) {
  const buckets = new Map(); // key -> { count, resetAt }

  function middleware(req, res, next) {
    const key = req.economyAcct || req.ip || 'anon';
    const now = Date.now();
    let rec = buckets.get(key);
    if (!rec || rec.resetAt <= now) {
      rec = { count: 0, resetAt: now + windowMs };
      buckets.set(key, rec);
    }
    rec.count += 1;
    if (rec.count > max) {
      const retryAfterSec = Math.max(1, Math.ceil((rec.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        ok: false,
        code: 'RATE_LIMITED',
        error: req.t
          ? req.t('economy.err.RATE_LIMITED')
          : 'Çok fazla istek gönderdin. Lütfen kısa süre sonra tekrar dene.',
        retryAfterSec,
      });
    }
    // Bellek şişmesini önle
    if (buckets.size > 5000) {
      for (const [k, v] of buckets.entries()) {
        if (v.resetAt <= now) buckets.delete(k);
      }
    }
    return next();
  }

  middleware.reset = () => buckets.clear();
  return middleware;
}

const economyReadLimiter = createAccountRateLimiter({
  max: PROXY_RATE_LIMITS.READ_PER_MIN,
  windowMs: PROXY_RATE_LIMITS.WINDOW_MS,
});

const economyWriteLimiter = createAccountRateLimiter({
  max: PROXY_RATE_LIMITS.WRITE_PER_MIN,
  windowMs: PROXY_RATE_LIMITS.WINDOW_MS,
});

function wantsJsonOrApi(req) {
  return Boolean(
    req &&
      (req.path.startsWith('/api/') ||
        req.path === '/akis' ||
        req.xhr ||
        (req.headers.accept && req.headers.accept.includes('application/json')))
  );
}

function markEconomyNoIndex(req, res) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  if (req && typeof req.applySeo === 'function') {
    req.applySeo({ noindex: true, isPublic: false });
  }
}

// 1) Özellik Bayrağı Kapısı: ECONOMY_ENABLED kapalıyken /borsa* kesin 404
router.use((req, res, next) => {
  if (!appConfig.isEconomyEnabled()) {
    return next('router');
  }
  markEconomyNoIndex(req, res);
  return next();
});

// 2) Sıkı Üye Erişim Kapısı (Ziyaretçi, Kayıtsız, Askıda/Yasaklı/Bekleyen Google reddi)
function requireEconomyMember(req, res, next) {
  const isApi = wantsJsonOrApi(req);
  const user = req.session && req.session.user;

  if (!user || !user.id) {
    if (isApi) {
      return res.status(401).json({
        ok: false,
        code: 'AUTH_REQUIRED',
        error: req.t ? req.t('economy.gate.loginRequired') : 'Oturum açmanız gerekiyor.',
      });
    }
    const siteName = brandConfig.getSiteName ? brandConfig.getSiteName() : 'Piyade World';
    return res.status(403).render('pages/economy-gate', {
      title: `${req.t ? req.t('economy.pageTitle') : 'Borsa'} — ${siteName}`,
      gateReason: 'visitor',
      googleEnabled: authConfig.isGoogleEnabled(),
      discordInviteUrl: brandConfig.getDiscordInviteUrl(),
    });
  }

  const isGoogle =
    (req.session.identity && req.session.identity.kind === 'google') || user.kind === 'google';

  if (isGoogle) {
    const memberId = String(
      (req.session.identity && req.session.identity.memberId) || user.memberId || ''
    ).trim();
    const freshMember = memberId ? getMemberStore().findById(memberId) : null;
    const status = freshMember ? freshMember.status : user.status || 'pending';

    if (status !== 'active') {
      const code =
        status === 'suspended' || status === 'banned'
          ? 'ACCOUNT_NOT_ELIGIBLE'
          : 'APPLICATION_NOT_ACTIVE';
      if (isApi) {
        return res.status(403).json({
          ok: false,
          code,
          status,
          error: req.t
            ? req.t(
                status === 'suspended' || status === 'banned'
                  ? 'economy.gate.suspendedDesc'
                  : 'economy.gate.pendingDesc'
              )
            : 'Bu bölüme erişim yetkiniz bulunmuyor.',
        });
      }
      if (['pending', 'rejected', 'expired', 'withdrawn'].includes(status)) {
        return res.redirect('/basvuru-durumu');
      }
      const siteName = brandConfig.getSiteName ? brandConfig.getSiteName() : 'Piyade World';
      return res.status(403).render('pages/economy-gate', {
        title: `${req.t ? req.t('economy.pageTitle') : 'Borsa'} — ${siteName}`,
        gateReason: 'suspended',
        googleEnabled: authConfig.isGoogleEnabled(),
        discordInviteUrl: brandConfig.getDiscordInviteUrl(),
      });
    }
  } else {
    // Discord üyesi: kayıtlı olmalı VE Askıda (SUSPENDED) / Yasaklı olmamalı
    const roles = Array.isArray(user.roles) ? user.roles : [];
    const registered = isRegisteredMember(roles, user.level, user.registered);
    const isSuspended =
      hasRole(roles, ROLES.SUSPENDED) ||
      user.status === 'suspended' ||
      user.status === 'banned';

    if (!registered || isSuspended) {
      if (isApi) {
        return res.status(403).json({
          ok: false,
          code: isSuspended ? 'ACCOUNT_NOT_ELIGIBLE' : 'NOT_REGISTERED',
          error: req.t
            ? req.t(isSuspended ? 'economy.gate.suspendedDesc' : 'economy.gate.registerRequired')
            : 'Bu bölüme erişmek için kayıtlı aktif üye olmalısın.',
        });
      }
      const siteName = brandConfig.getSiteName ? brandConfig.getSiteName() : 'Piyade World';
      return res.status(403).render('pages/economy-gate', {
        title: `${req.t ? req.t('economy.pageTitle') : 'Borsa'} — ${siteName}`,
        gateReason: isSuspended ? 'suspended' : 'unregistered',
        inGuild: Boolean(user.inGuild),
        googleEnabled: authConfig.isGoogleEnabled(),
        discordInviteUrl: brandConfig.getDiscordInviteUrl(),
      });
    }
  }

  const actingAcct = economyConfig.resolveActingAccountFromSession(req);
  if (!actingAcct) {
    return res.status(403).json({
      ok: false,
      code: 'ACCOUNT_NOT_ELIGIBLE',
      error: req.t ? req.t('economy.err.ACCOUNT_NOT_ELIGIBLE') : 'Geçersiz oturum.',
    });
  }

  req.economyAcct = actingAcct;
  req.economyIsGoogle = isGoogle;
  return next();
}

router.use(requireEconomyMember);

// İstek başına benzersiz Idempotency-Key (istemci isteğe bağlı X-Idempotency-Key verirse doğrulanıp kapsamlandırılır)
function deriveWriteIdempotencyKey(req) {
  const clientRaw =
    typeof req.headers['x-idempotency-key'] === 'string'
      ? req.headers['x-idempotency-key'].trim()
      : '';
  if (clientRaw && /^[A-Za-z0-9_.:-]{8,80}$/.test(clientRaw)) {
    return `cl_${clientRaw}`;
  }
  return `srv_${crypto.randomBytes(16).toString('hex')}`;
}

function sendProxyResult(res, result) {
  if (result.notModified) {
    if (result.etag) res.setHeader('ETag', result.etag);
    return res.status(304).end();
  }
  if (!result.ok) {
    return res.status(result.status || 503).json({
      ok: false,
      code: result.code || 'BOT_UNREACHABLE',
      error: result.error,
      ...(result.botUnreachable ? { botUnreachable: true } : {}),
      ...(result.meta && typeof result.meta === 'object' ? result.meta : {}),
    });
  }
  if (result.etag) res.setHeader('ETag', result.etag);
  return res.status(result.status || 200).json(result.data);
}

function isPositiveIntLike(val) {
  if (typeof val === 'number') return Number.isSafeInteger(val) && val > 0;
  if (typeof val === 'string') return /^\d{1,18}$/.test(val.trim()) && val.trim() !== '0';
  return false;
}

// ============================================================================
// 3) ANA PANEL SAYFASI: GET /borsa
// ============================================================================
router.get('/', (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const siteName = brandConfig.getSiteName ? brandConfig.getSiteName() : 'Piyade World';
  const termsStore = getEconomyTermsStore();
  const termsAccepted = termsStore.hasAccepted(req.economyAcct, economyConfig.ECONOMY_TERMS_VERSION);

  const sessionUser = (req.session && req.session.user) || {};
  const displayName = sessionUser.displayName || sessionUser.nickname || sessionUser.username || 'Üye';
  const accountDisplayNo = economyConfig.generateVanityAccountNo(req.economyAcct);

  const clientConfig = {
    acct: req.economyAcct,
    isGoogle: Boolean(req.economyIsGoogle),
    displayName,
    accountDisplayNo,
    lang,
    langPrefix: req.langPrefix ? `/${req.langPrefix}` : '',
    csrfToken: res.locals.csrfToken || '',
    termsVersion: economyConfig.ECONOMY_TERMS_VERSION,
    termsAccepted,
    largeTradeConfirmPi: economyConfig.TRADE_MATH.LARGE_TRADE_CONFIRM_PI,
    minTradePi: Number(economyConfig.TRADE_MATH.MIN_TRADE),
    buyFeePct: 0.5,
    sellFeePct: 0.5,
    taxProfitPct: 2,
    transferFeePct: economyConfig.TRADE_MATH.TRANSFER_FEE_PCT,
    transferMinFee: economyConfig.TRADE_MATH.TRANSFER_MIN_FEE,
    transferMin: economyConfig.TRADE_MATH.TRANSFER_MIN,
    avatarUrl: sessionUser.avatarUrl || null,
    factCardsPreview: economyConfig.LORE_FACT_CARDS_PREVIEW,
    scratchTicketLayout: economyConfig.SCRATCH_TICKET_LAYOUT,
    chartTimeframes: economyConfig.CHART_TIMEFRAME_MAP,
    kpiPeriods: economyConfig.KPI_PERIOD_MAP,
    streamUrl: '/borsa/akis',
    apiBase: '/borsa/api',
    legalRulesUrl: `${req.langPrefix ? `/${req.langPrefix}` : ''}/yasal/ekonomi-kurallari`,
  };

  const economyI18n =
    (LOCALES && LOCALES[lang] && LOCALES[lang].economy) ||
    (LOCALES && LOCALES.tr && LOCALES.tr.economy) ||
    {};

  return res.render('pages/economy', {
    title: `${req.t('economy.pageTitle')} — ${siteName}`,
    isEconomyPage: true,
    economyClientConfig: clientConfig,
    economyI18n,
    termsAccepted,
  });
});

// ============================================================================
// 4) CANLI SSE AKIŞI: GET /borsa/akis (Tarayıcı tek lider sekme bağlantısı)
// ============================================================================
router.get('/akis', (req, res) => {
  const bridge = getEconomySseBridge();
  return bridge.subscribeBrowser(req.economyAcct, req, res);
});

// ============================================================================
// 5) İLK KULLANIM BİLGİLENDİRME VE KURAL KABULÜ
// ============================================================================
router.post('/api/terms/accept', economyWriteLimiter, (req, res) => {
  const rec = getEconomyTermsStore().recordAcceptance(
    req.economyAcct,
    economyConfig.ECONOMY_TERMS_VERSION
  );
  return res.json({
    ok: true,
    accepted: true,
    version: rec.version,
    acceptedAt: rec.acceptedAt,
  });
});

// ============================================================================
// 6) İLK YÜKLEME ÖZETİ: GET /borsa/api/bootstrap
// ============================================================================
router.get('/api/bootstrap', economyReadLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const proxy = getEconomyProxy();
  const bridge = getEconomySseBridge();
  const acct = req.economyAcct;
  const termsAccepted = getEconomyTermsStore().hasAccepted(acct, economyConfig.ECONOMY_TERMS_VERSION);

  const [meRes, marketsRes, portfolioRes, ordersRes, newsRes, factRes, equityRes] = await Promise.all([
    proxy.request({ method: 'GET', subPath: '/me', query: { lang }, actingAcct: acct, t: req.t, lang }),
    proxy.getMarkets({ lang, t: req.t }),
    proxy.request({ method: 'GET', subPath: '/portfolio', query: { lang }, actingAcct: acct, t: req.t, lang }),
    proxy.request({ method: 'GET', subPath: '/orders', query: { lang }, actingAcct: acct, t: req.t, lang }),
    proxy.request({ method: 'GET', subPath: '/news', query: { lang, limit: 25 }, t: req.t, lang }),
    proxy.request({ method: 'GET', subPath: '/facts/random', query: { lang }, t: req.t, lang }),
    proxy.request({ method: 'GET', subPath: '/equity', query: { lang, period: '7d' }, actingAcct: acct, t: req.t, lang }),
  ]);

  const botOnline = Boolean(
    meRes.ok || (marketsRes.ok && !marketsRes.stale) || bridge.isUpstreamOnline()
  );

  return res.json({
    ok: true,
    botOnline,
    stale: !botOnline,
    termsAccepted,
    termsVersion: economyConfig.ECONOMY_TERMS_VERSION,
    me: meRes.ok ? meRes.data : null,
    markets: marketsRes.ok ? marketsRes.data : proxy.getLastKnownMarketSnapshot().markets,
    portfolio: portfolioRes.ok ? portfolioRes.data : null,
    orders: ordersRes.ok ? ordersRes.data : null,
    news: newsRes.ok ? newsRes.data : null,
    fact: factRes.ok && factRes.data ? factRes.data.fact || null : null,
    equity: equityRes.ok ? equityRes.data : null,
  });
});

// ============================================================================
// 7) ÇEKİRDEK CÜZDAN, GEÇMİŞ, AYARLAR, SIRALAMA VE BİLGİ KARTI
// ============================================================================
router.get('/api/me', economyReadLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const r = await getEconomyProxy().request({
    method: 'GET',
    subPath: '/me',
    query: { lang },
    actingAcct: req.economyAcct,
    t: req.t,
    lang,
  });
  return sendProxyResult(res, r);
});

router.post('/api/daily', economyWriteLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const r = await getEconomyProxy().request({
    method: 'POST',
    subPath: '/daily',
    body: { lang },
    actingAcct: req.economyAcct,
    idempotencyKey: deriveWriteIdempotencyKey(req),
    t: req.t,
    lang,
  });
  return sendProxyResult(res, r);
});

router.post('/api/help', economyWriteLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const r = await getEconomyProxy().request({
    method: 'POST',
    subPath: '/help',
    body: { lang },
    actingAcct: req.economyAcct,
    idempotencyKey: deriveWriteIdempotencyKey(req),
    t: req.t,
    lang,
  });
  return sendProxyResult(res, r);
});

router.post('/api/transfer', economyWriteLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const to = typeof req.body?.to === 'string' ? req.body.to.trim() : '';
  const amount = req.body?.amount;

  if (!ACTING_ACCT_RE.test(to) || !isPositiveIntLike(amount)) {
    return res.status(400).json({
      ok: false,
      code: 'VALIDATION_ERROR',
      error: getEconomyProxy().localizeBotError('VALIDATION_ERROR', req.t, lang),
    });
  }

  const r = await getEconomyProxy().request({
    method: 'POST',
    subPath: '/transfer',
    body: { to, amount: String(amount).trim(), lang },
    actingAcct: req.economyAcct,
    idempotencyKey: deriveWriteIdempotencyKey(req),
    t: req.t,
    lang,
  });
  return sendProxyResult(res, r);
});

router.get('/api/history', economyReadLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const cursor = req.query.cursor ? String(req.query.cursor).trim() : '';
  const type = req.query.type ? String(req.query.type).trim() : '';
  const limitRaw = req.query.limit ? Number(req.query.limit) : 20;

  if (cursor && !/^\d{1,18}$/.test(cursor)) {
    return res.status(400).json({
      ok: false,
      code: 'VALIDATION_ERROR',
      error: getEconomyProxy().localizeBotError('VALIDATION_ERROR', req.t, lang),
    });
  }
  if (type && !/^[a-z0-9._-]{1,32}$/i.test(type)) {
    return res.status(400).json({
      ok: false,
      code: 'VALIDATION_ERROR',
      error: getEconomyProxy().localizeBotError('VALIDATION_ERROR', req.t, lang),
    });
  }
  const category = req.query.category ? String(req.query.category).trim().toLowerCase() : '';
  if (category && !ALLOWED_HISTORY_CATEGORIES.includes(category)) {
    return res.status(400).json({
      ok: false,
      code: 'VALIDATION_ERROR',
      error: getEconomyProxy().localizeBotError('VALIDATION_ERROR', req.t, lang),
    });
  }
  const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(50, Math.floor(limitRaw))) : 20;

  const r = await getEconomyProxy().request({
    method: 'GET',
    subPath: '/history',
    query: {
      lang,
      cursor: cursor || undefined,
      type: type || undefined,
      category: category || undefined,
      limit,
    },
    actingAcct: req.economyAcct,
    t: req.t,
    lang,
  });
  return sendProxyResult(res, r);
});

router.get('/api/leaderboard', economyReadLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const period = String(req.query.period || 'week').trim().toLowerCase();
  if (!ALLOWED_LEADERBOARD_PERIODS.includes(period)) {
    return res.status(400).json({
      ok: false,
      code: 'VALIDATION_ERROR',
      error: getEconomyProxy().localizeBotError('VALIDATION_ERROR', req.t, lang),
    });
  }
  const r = await getEconomyProxy().request({
    method: 'GET',
    subPath: '/leaderboard',
    query: { scope: 'networth', period, lang },
    t: req.t,
    lang,
  });
  if (r.ok && r.data && Array.isArray(r.data.items)) {
    try {
      const avatarMap = await getDirectoryAvatarMap({ t: req.t, lang });
      r.data.items = r.data.items.map((row) => {
        if (!row || row.anonymous || row.isAnonymous || !row.acct) return row;
        const av = row.avatarUrl || avatarMap.get(String(row.acct)) || null;
        return av ? { ...row, avatarUrl: av } : row;
      });
    } catch (_) {}
  }
  return sendProxyResult(res, r);
});

router.post('/api/settings', economyWriteLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const payload = { lang };
  let hasField = false;

  if (req.body && Object.prototype.hasOwnProperty.call(req.body, 'limit') && req.body.limit !== undefined && req.body.limit !== '') {
    if (!isPositiveIntLike(req.body.limit)) {
      return res.status(400).json({
        ok: false,
        code: 'INVALID_AMOUNT',
        error: getEconomyProxy().localizeBotError('INVALID_AMOUNT', req.t, lang),
      });
    }
    payload.limit = String(req.body.limit).trim();
    hasField = true;
  }
  if (req.body && (req.body.removeLimit === true || req.body.resetLimit === true)) {
    payload.removeLimit = true;
    hasField = true;
  }
  if (req.body && typeof req.body.privacyHidden === 'boolean') {
    payload.privacyHidden = req.body.privacyHidden;
    hasField = true;
  }

  if (!hasField) {
    return res.status(400).json({
      ok: false,
      code: 'VALIDATION_ERROR',
      error: getEconomyProxy().localizeBotError('VALIDATION_ERROR', req.t, lang),
    });
  }

  const r = await getEconomyProxy().request({
    method: 'POST',
    subPath: '/settings',
    body: payload,
    actingAcct: req.economyAcct,
    idempotencyKey: deriveWriteIdempotencyKey(req),
    t: req.t,
    lang,
  });

  // Google üyesi sıralama görünürlüğünü değiştirdiyse ilgili açık rıza kaydını da senkronize et
  if (r.ok && req.economyIsGoogle && typeof payload.privacyHidden === 'boolean') {
    const memberId = String(
      (req.session.identity && req.session.identity.memberId) || req.session.user?.memberId || ''
    ).trim();
    if (memberId) {
      try {
        const ms = getMemberStore();
        if (payload.privacyHidden) {
          ms.withdrawConsent(memberId, 'economy_leaderboard_visibility');
        } else {
          ms.grantConsent(memberId, 'economy_leaderboard_visibility', '1.0');
        }
      } catch (_) {}
    }
  }

  return sendProxyResult(res, r);
});

router.get('/api/facts/random', economyReadLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const excludeId =
    typeof req.query.excludeId === 'string' && ENTITY_ID_RE.test(req.query.excludeId.trim())
      ? req.query.excludeId.trim()
      : undefined;
  const r = await getEconomyProxy().request({
    method: 'GET',
    subPath: '/facts/random',
    query: { lang, excludeId },
    t: req.t,
    lang,
  });
  return sendProxyResult(res, r);
});

// ============================================================================
// 8) BORSA: PİYASALAR, MUMLAR, AL/SAT, PORTFÖY, EMİRLER, HABERLER, DENGE EĞRİSİ
// ============================================================================
router.get('/api/markets', economyReadLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const r = await getEconomyProxy().getMarkets({ lang, t: req.t });
  return sendProxyResult(res, r);
});

router.get('/api/markets/:code', economyReadLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const code = String(req.params.code || '').trim().toUpperCase();
  if (!ASSET_CODE_RE.test(code)) {
    return res.status(400).json({
      ok: false,
      code: 'VALIDATION_ERROR',
      error: getEconomyProxy().localizeBotError('VALIDATION_ERROR', req.t, lang),
    });
  }
  const r = await getEconomyProxy().request({
    method: 'GET',
    subPath: `/markets/${encodeURIComponent(code)}`,
    query: { lang },
    t: req.t,
    lang,
  });
  return sendProxyResult(res, r);
});

router.get('/api/markets/:code/candles', economyReadLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const code = String(req.params.code || '').trim().toUpperCase();
  const tf = String(req.query.tf || '5m').trim().toLowerCase();
  const limitRaw = req.query.limit ? Number(req.query.limit) : 120;

  if (!ASSET_CODE_RE.test(code) || !ALLOWED_TIMEFRAMES.includes(tf)) {
    return res.status(400).json({
      ok: false,
      code: 'VALIDATION_ERROR',
      error: getEconomyProxy().localizeBotError('VALIDATION_ERROR', req.t, lang),
    });
  }
  const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(500, Math.floor(limitRaw))) : 120;
  const ifNoneMatch = typeof req.headers['if-none-match'] === 'string' ? req.headers['if-none-match'] : null;

  const r = await getEconomyProxy().request({
    method: 'GET',
    subPath: `/markets/${encodeURIComponent(code)}/candles`,
    query: { tf, limit, lang },
    ifNoneMatch,
    t: req.t,
    lang,
  });
  return sendProxyResult(res, r);
});

router.post('/api/markets/:code/buy', economyWriteLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const code = String(req.params.code || '').trim().toUpperCase();
  if (!ASSET_CODE_RE.test(code)) {
    return res.status(400).json({
      ok: false,
      code: 'VALIDATION_ERROR',
      error: getEconomyProxy().localizeBotError('VALIDATION_ERROR', req.t, lang),
    });
  }

  const amountPi = req.body?.amountPi;
  const pct = req.body?.pct;
  const payload = { lang };

  if (pct !== undefined && pct !== null && pct !== '') {
    const pNum = Number(pct);
    if (!Number.isFinite(pNum) || pNum <= 0 || pNum > 100) {
      return res.status(400).json({
        ok: false,
        code: 'INVALID_AMOUNT',
        error: getEconomyProxy().localizeBotError('INVALID_AMOUNT', req.t, lang),
      });
    }
    payload.pct = Math.floor(pNum);
  } else if (isPositiveIntLike(amountPi)) {
    payload.amountPi = String(amountPi).trim();
  } else {
    return res.status(400).json({
      ok: false,
      code: 'INVALID_AMOUNT',
      error: getEconomyProxy().localizeBotError('INVALID_AMOUNT', req.t, lang),
    });
  }

  const r = await getEconomyProxy().request({
    method: 'POST',
    subPath: `/markets/${encodeURIComponent(code)}/buy`,
    body: payload,
    actingAcct: req.economyAcct,
    idempotencyKey: deriveWriteIdempotencyKey(req),
    t: req.t,
    lang,
  });
  return sendProxyResult(res, r);
});

router.post('/api/markets/:code/sell', economyWriteLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const code = String(req.params.code || '').trim().toUpperCase();
  if (!ASSET_CODE_RE.test(code)) {
    return res.status(400).json({
      ok: false,
      code: 'VALIDATION_ERROR',
      error: getEconomyProxy().localizeBotError('VALIDATION_ERROR', req.t, lang),
    });
  }

  const payload = { lang };
  if (req.body?.all === true) {
    payload.all = true;
  } else if (req.body?.pct !== undefined && req.body?.pct !== null && req.body?.pct !== '') {
    const pNum = Number(req.body.pct);
    if (!Number.isFinite(pNum) || pNum <= 0 || pNum > 100) {
      return res.status(400).json({
        ok: false,
        code: 'INVALID_AMOUNT',
        error: getEconomyProxy().localizeBotError('INVALID_AMOUNT', req.t, lang),
      });
    }
    payload.pct = Math.floor(pNum);
  } else if (isPositiveIntLike(req.body?.microUnits)) {
    payload.microUnits = String(req.body.microUnits).trim();
  } else {
    return res.status(400).json({
      ok: false,
      code: 'INVALID_AMOUNT',
      error: getEconomyProxy().localizeBotError('INVALID_AMOUNT', req.t, lang),
    });
  }

  const r = await getEconomyProxy().request({
    method: 'POST',
    subPath: `/markets/${encodeURIComponent(code)}/sell`,
    body: payload,
    actingAcct: req.economyAcct,
    idempotencyKey: deriveWriteIdempotencyKey(req),
    t: req.t,
    lang,
  });
  return sendProxyResult(res, r);
});

router.get('/api/portfolio', economyReadLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const r = await getEconomyProxy().request({
    method: 'GET',
    subPath: '/portfolio',
    query: { lang },
    actingAcct: req.economyAcct,
    t: req.t,
    lang,
  });
  return sendProxyResult(res, r);
});

router.post('/api/portfolio/sell-all', economyWriteLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const proxy = getEconomyProxy();
  const portRes = await proxy.request({
    method: 'GET',
    subPath: '/portfolio',
    query: { lang },
    actingAcct: req.economyAcct,
    t: req.t,
    lang,
  });
  if (!portRes.ok) return sendProxyResult(res, portRes);

  const positions = Array.isArray(portRes.data?.positions) ? portRes.data.positions : [];
  if (positions.length === 0) {
    return res.json({ ok: true, soldCount: 0, failed: [], results: [] });
  }

  const baseIdem = deriveWriteIdempotencyKey(req);
  const results = [];
  const failed = [];
  for (const pos of positions) {
    if (!pos || !ASSET_CODE_RE.test(String(pos.code || ''))) continue;
    const sellRes = await proxy.request({
      method: 'POST',
      subPath: `/markets/${encodeURIComponent(pos.code)}/sell`,
      body: { all: true, lang },
      actingAcct: req.economyAcct,
      idempotencyKey: `${baseIdem}:${pos.code}`,
      t: req.t,
      lang,
    });
    if (sellRes.ok) {
      results.push({ code: pos.code, netPayoutPi: sellRes.data?.netPayoutPi || '0' });
    } else {
      failed.push({ code: pos.code, codeErr: sellRes.code, error: sellRes.error });
    }
  }
  return res.json({ ok: true, soldCount: results.length, results, failed });
});

router.get('/api/orders', economyReadLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const r = await getEconomyProxy().request({
    method: 'GET',
    subPath: '/orders',
    query: { lang },
    actingAcct: req.economyAcct,
    t: req.t,
    lang,
  });
  return sendProxyResult(res, r);
});

router.post('/api/orders', economyWriteLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const code = String(req.body?.code || '').trim().toUpperCase();
  const type = String(req.body?.type || '').trim().toLowerCase();
  const triggerPriceMilli = req.body?.triggerPriceMilli;

  if (!ASSET_CODE_RE.test(code) || !ALLOWED_ORDER_TYPES.includes(type) || !isPositiveIntLike(triggerPriceMilli)) {
    return res.status(400).json({
      ok: false,
      code: 'VALIDATION_ERROR',
      error: getEconomyProxy().localizeBotError('VALIDATION_ERROR', req.t, lang),
    });
  }

  const payload = {
    code,
    type,
    triggerPriceMilli: String(triggerPriceMilli).trim(),
    lang,
  };
  if (req.body?.ttlHours !== undefined && req.body?.ttlHours !== null && req.body?.ttlHours !== '') {
    const ttlH = Number(req.body.ttlHours);
    if (!Number.isInteger(ttlH) || !ALLOWED_ORDER_TTL_HOURS.includes(ttlH)) {
      return res.status(400).json({
        ok: false,
        code: 'VALIDATION_ERROR',
        error: getEconomyProxy().localizeBotError('VALIDATION_ERROR', req.t, lang),
      });
    }
    payload.ttlHours = ttlH;
  }
  if (type === 'limit_buy') {
    if (!isPositiveIntLike(req.body?.amountPi)) {
      return res.status(400).json({
        ok: false,
        code: 'INVALID_AMOUNT',
        error: getEconomyProxy().localizeBotError('INVALID_AMOUNT', req.t, lang),
      });
    }
    payload.amountPi = String(req.body.amountPi).trim();
  } else if (req.body?.all === true) {
    payload.all = true;
  } else if (isPositiveIntLike(req.body?.microUnits)) {
    payload.microUnits = String(req.body.microUnits).trim();
  } else {
    return res.status(400).json({
      ok: false,
      code: 'INVALID_AMOUNT',
      error: getEconomyProxy().localizeBotError('INVALID_AMOUNT', req.t, lang),
    });
  }

  const r = await getEconomyProxy().request({
    method: 'POST',
    subPath: '/orders',
    body: payload,
    actingAcct: req.economyAcct,
    idempotencyKey: deriveWriteIdempotencyKey(req),
    t: req.t,
    lang,
  });
  return sendProxyResult(res, r);
});

router.delete('/api/orders/:id', economyWriteLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const orderId = String(req.params.id || '').trim();
  if (!ENTITY_ID_RE.test(orderId)) {
    return res.status(400).json({
      ok: false,
      code: 'VALIDATION_ERROR',
      error: getEconomyProxy().localizeBotError('VALIDATION_ERROR', req.t, lang),
    });
  }
  const r = await getEconomyProxy().request({
    method: 'DELETE',
    subPath: `/orders/${encodeURIComponent(orderId)}`,
    query: { lang },
    actingAcct: req.economyAcct,
    idempotencyKey: deriveWriteIdempotencyKey(req),
    t: req.t,
    lang,
  });
  return sendProxyResult(res, r);
});

router.get('/api/news', economyReadLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const cursor = req.query.cursor ? String(req.query.cursor).trim() : '';
  const limitRaw = req.query.limit ? Number(req.query.limit) : 25;
  if (cursor && !ENTITY_ID_RE.test(cursor) && !/^\d{1,18}$/.test(cursor)) {
    return res.status(400).json({
      ok: false,
      code: 'VALIDATION_ERROR',
      error: getEconomyProxy().localizeBotError('VALIDATION_ERROR', req.t, lang),
    });
  }
  const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(50, Math.floor(limitRaw))) : 25;
  const r = await getEconomyProxy().request({
    method: 'GET',
    subPath: '/news',
    query: { lang, cursor: cursor || undefined, limit },
    t: req.t,
    lang,
  });
  return sendProxyResult(res, r);
});

router.get('/api/market/mood', economyReadLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const r = await getEconomyProxy().getMood({ lang, t: req.t });
  return sendProxyResult(res, r);
});

router.get('/api/equity', economyReadLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const period = String(req.query.period || '7d').trim().toLowerCase();
  if (!ALLOWED_EQUITY_PERIODS.includes(period)) {
    return res.status(400).json({
      ok: false,
      code: 'VALIDATION_ERROR',
      error: getEconomyProxy().localizeBotError('VALIDATION_ERROR', req.t, lang),
    });
  }
  const r = await getEconomyProxy().request({
    method: 'GET',
    subPath: '/equity',
    query: { period, lang },
    actingAcct: req.economyAcct,
    t: req.t,
    lang,
  });
  return sendProxyResult(res, r);
});

// ============================================================================
// 9) 8 ŞANS OYUNU, PİYANGO, DÜELLO VE KANIT DOĞRULAMA
// ============================================================================
router.get('/api/games', economyReadLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const r = await getEconomyProxy().request({
    method: 'GET',
    subPath: '/games',
    query: { lang },
    actingAcct: req.economyAcct,
    t: req.t,
    lang,
  });
  return sendProxyResult(res, r);
});

router.get('/api/games/sessions/active', economyReadLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const r = await getEconomyProxy().request({
    method: 'GET',
    subPath: '/games/sessions/active',
    query: { lang },
    actingAcct: req.economyAcct,
    t: req.t,
    lang,
  });
  return sendProxyResult(res, r);
});

router.get('/api/games/sessions/:sid/state', economyReadLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const sid = String(req.params.sid || '').trim();
  if (!ENTITY_ID_RE.test(sid)) {
    return res.status(400).json({
      ok: false,
      code: 'VALIDATION_ERROR',
      error: getEconomyProxy().localizeBotError('VALIDATION_ERROR', req.t, lang),
    });
  }
  const r = await getEconomyProxy().request({
    method: 'GET',
    subPath: `/games/sessions/${encodeURIComponent(sid)}/state`,
    query: { lang },
    actingAcct: req.economyAcct,
    t: req.t,
    lang,
  });
  return sendProxyResult(res, r);
});

router.get('/api/games/rounds/:turId/proof', economyReadLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const turId = String(req.params.turId || '').trim();
  if (!ENTITY_ID_RE.test(turId)) {
    return res.status(400).json({
      ok: false,
      code: 'VALIDATION_ERROR',
      error: getEconomyProxy().localizeBotError('VALIDATION_ERROR', req.t, lang),
    });
  }
  const r = await getEconomyProxy().request({
    method: 'GET',
    subPath: `/games/rounds/${encodeURIComponent(turId)}/proof`,
    query: { lang },
    t: req.t,
    lang,
  });
  return sendProxyResult(res, r);
});

router.post('/api/games/:id/start', economyWriteLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const gameId = String(req.params.id || '').trim().toLowerCase();
  if (!ALLOWED_GAME_IDS.includes(gameId) || gameId === 'piyango' || gameId === 'duello') {
    return res.status(400).json({
      ok: false,
      code: 'UNKNOWN_GAME',
      error: getEconomyProxy().localizeBotError('UNKNOWN_GAME', req.t, lang),
    });
  }

  const bet = req.body?.bet;
  if (!isPositiveIntLike(bet)) {
    return res.status(400).json({
      ok: false,
      code: 'INVALID_AMOUNT',
      error: getEconomyProxy().localizeBotError('INVALID_AMOUNT', req.t, lang),
    });
  }

  // Seçenekleri oyun bazında beyaz listeden geçir
  const rawOpts = req.body?.options && typeof req.body.options === 'object' ? req.body.options : {};
  const cleanOptions = {};
  if (gameId === 'yazitura') {
    cleanOptions.choice = String(rawOpts.choice || 'yazi').toLowerCase() === 'tura' ? 'tura' : 'yazi';
  } else if (gameId === 'mayin' && rawOpts.mines !== undefined && rawOpts.mines !== '') {
    const mines = Math.floor(Number(rawOpts.mines));
    if (!Number.isInteger(mines) || mines < 2 || mines > 8) {
      return res.status(400).json({
        ok: false,
        code: 'VALIDATION_ERROR',
        error: getEconomyProxy().localizeBotError('VALIDATION_ERROR', req.t, lang),
      });
    }
    cleanOptions.mines = mines;
  } else if (gameId === 'roket' && rawOpts.autoCashout !== undefined && rawOpts.autoCashout !== null && rawOpts.autoCashout !== '') {
    const ac = Number(rawOpts.autoCashout);
    if (!Number.isFinite(ac) || ac < 1.05 || ac > 1000) {
      return res.status(400).json({
        ok: false,
        code: 'VALIDATION_ERROR',
        error: getEconomyProxy().localizeBotError('VALIDATION_ERROR', req.t, lang),
      });
    }
    cleanOptions.autoCashout = Math.round(ac * 100) / 100;
  }

  const r = await getEconomyProxy().request({
    method: 'POST',
    subPath: `/games/${encodeURIComponent(gameId)}/start`,
    body: { bet: String(bet).trim(), options: cleanOptions, lang },
    actingAcct: req.economyAcct,
    idempotencyKey: deriveWriteIdempotencyKey(req),
    t: req.t,
    lang,
  });
  return sendProxyResult(res, r);
});

router.post('/api/games/sessions/:sid/action', economyWriteLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const sid = String(req.params.sid || '').trim();
  const type = String(req.body?.type || '').trim().toLowerCase();

  if (!ENTITY_ID_RE.test(sid) || !ALLOWED_SESSION_ACTIONS.includes(type)) {
    return res.status(400).json({
      ok: false,
      code: 'INVALID_ACTION',
      error: getEconomyProxy().localizeBotError('INVALID_ACTION', req.t, lang),
    });
  }

  const payload = {
    type,
    lang,
    forceResolve: Boolean(req.body?.forceResolve),
  };
  if (type === 'reveal') {
    const rawCell = req.body?.cell;
    if (rawCell !== undefined && rawCell !== null && rawCell !== '') {
      const cellStr = String(rawCell).trim().toLowerCase();
      if (cellStr === 'all' || cellStr === 'mult') {
        payload.cell = cellStr;
      } else {
        const cellNum = Math.floor(Number(rawCell));
        if (!Number.isInteger(cellNum) || cellNum < 0 || cellNum > 8) {
          return res.status(400).json({
            ok: false,
            code: 'VALIDATION_ERROR',
            error: getEconomyProxy().localizeBotError('VALIDATION_ERROR', req.t, lang),
          });
        }
        payload.cell = cellNum;
      }
    } else {
      const idx = Math.floor(Number(req.body?.index));
      if (!Number.isInteger(idx) || idx < 0 || idx > 15) {
        return res.status(400).json({
          ok: false,
          code: 'VALIDATION_ERROR',
          error: getEconomyProxy().localizeBotError('VALIDATION_ERROR', req.t, lang),
        });
      }
      payload.index = idx;
    }
  }

  const r = await getEconomyProxy().request({
    method: 'POST',
    subPath: `/games/sessions/${encodeURIComponent(sid)}/action`,
    body: payload,
    actingAcct: req.economyAcct,
    idempotencyKey: deriveWriteIdempotencyKey(req),
    t: req.t,
    lang,
  });
  return sendProxyResult(res, r);
});

router.post('/api/wheel/free', economyWriteLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const r = await getEconomyProxy().request({
    method: 'POST',
    subPath: '/wheel/free',
    body: { lang },
    actingAcct: req.economyAcct,
    idempotencyKey: deriveWriteIdempotencyKey(req),
    t: req.t,
    lang,
  });
  return sendProxyResult(res, r);
});

router.get('/api/lottery', economyReadLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const r = await getEconomyProxy().request({
    method: 'GET',
    subPath: '/lottery',
    query: { lang },
    actingAcct: req.economyAcct,
    t: req.t,
    lang,
  });
  return sendProxyResult(res, r);
});

router.get('/api/lottery/me', economyReadLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const r = await getEconomyProxy().request({
    method: 'GET',
    subPath: '/lottery/me',
    query: { lang },
    actingAcct: req.economyAcct,
    t: req.t,
    lang,
  });
  return sendProxyResult(res, r);
});

router.post('/api/lottery/tickets', economyWriteLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const count = Math.floor(Number(req.body?.count));
  if (!Number.isInteger(count) || count < 1 || count > 20) {
    return res.status(400).json({
      ok: false,
      code: 'VALIDATION_ERROR',
      error: getEconomyProxy().localizeBotError('VALIDATION_ERROR', req.t, lang),
    });
  }
  const r = await getEconomyProxy().request({
    method: 'POST',
    subPath: '/lottery/tickets',
    body: { count, lang },
    actingAcct: req.economyAcct,
    idempotencyKey: deriveWriteIdempotencyKey(req),
    t: req.t,
    lang,
  });
  return sendProxyResult(res, r);
});

router.get('/api/duels', economyReadLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const rawScope = req.query.scope ? String(req.query.scope).trim().toLowerCase() : '';
  const scope = rawScope === 'pending' ? 'pending' : undefined;
  const r = await getEconomyProxy().request({
    method: 'GET',
    subPath: '/duels',
    query: { lang, scope },
    actingAcct: req.economyAcct,
    t: req.t,
    lang,
  });
  if (r.ok && r.data && Array.isArray(r.data.items) && r.data.items.length > 0) {
    try {
      const avatarMap = await getDirectoryAvatarMap({ t: req.t, lang });
      r.data.items = r.data.items.map((d) => {
        if (!d) return d;
        return {
          ...d,
          challengerAvatarUrl: d.challengerAvatarUrl || (d.challengerAcct ? avatarMap.get(String(d.challengerAcct)) || null : null),
          opponentAvatarUrl: d.opponentAvatarUrl || (d.opponentAcct ? avatarMap.get(String(d.opponentAcct)) || null : null),
        };
      });
    } catch (_) {}
  }
  return sendProxyResult(res, r);
});

router.post('/api/duels', economyWriteLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const to = typeof req.body?.to === 'string' ? req.body.to.trim() : '';
  const bet = req.body?.bet;
  if (!ACTING_ACCT_RE.test(to) || !isPositiveIntLike(bet)) {
    return res.status(400).json({
      ok: false,
      code: 'VALIDATION_ERROR',
      error: getEconomyProxy().localizeBotError('VALIDATION_ERROR', req.t, lang),
    });
  }
  const r = await getEconomyProxy().request({
    method: 'POST',
    subPath: '/duels',
    body: { to, bet: String(bet).trim(), lang },
    actingAcct: req.economyAcct,
    idempotencyKey: deriveWriteIdempotencyKey(req),
    t: req.t,
    lang,
  });
  return sendProxyResult(res, r);
});

router.post('/api/duels/:id/:act', economyWriteLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const duelId = String(req.params.id || '').trim();
  const act = String(req.params.act || '').trim().toLowerCase();
  if (!ENTITY_ID_RE.test(duelId) || !ALLOWED_DUEL_ACTIONS.includes(act)) {
    return res.status(400).json({
      ok: false,
      code: 'VALIDATION_ERROR',
      error: getEconomyProxy().localizeBotError('VALIDATION_ERROR', req.t, lang),
    });
  }
  const r = await getEconomyProxy().request({
    method: 'POST',
    subPath: `/duels/${encodeURIComponent(duelId)}/${act}`,
    body: { lang },
    actingAcct: req.economyAcct,
    idempotencyKey: deriveWriteIdempotencyKey(req),
    t: req.t,
    lang,
  });
  return sendProxyResult(res, r);
});

// ============================================================================
// 10) BİRLEŞİK KİŞİ REHBERİ (Transfer ve Düello kişi seçici: Discord + Aktif Google, 60 sn önbellek)
// ============================================================================
async function fetchCachedDiscordDirectory({ t, lang }) {
  const now = Date.now();
  if (
    unifiedDirectoryCache.discordFetchedAt > 0 &&
    now - unifiedDirectoryCache.discordFetchedAt < DIRECTORY_CACHE_TTL_MS
  ) {
    return unifiedDirectoryCache.discordItems;
  }
  const collected = [];
  let cursor = null;
  const proxy = getEconomyProxy();
  try {
    // En çok 10 sayfa (300 kayıt) çek; tek sunucu rehberi için fazlasıyla yeterli
    for (let page = 0; page < 10; page += 1) {
      const r = await proxy.request({
        method: 'GET',
        subPath: '/directory',
        query: { limit: 30, cursor: cursor || undefined },
        t,
        lang,
      });
      if (!r.ok || !r.data || !Array.isArray(r.data.items)) break;
      for (const item of r.data.items) {
        if (!item || !ACTING_ACCT_RE.test(String(item.acct || ''))) continue;
        if (item.eligible === false) continue;
        collected.push({
          acct: String(item.acct),
          displayName: String(item.displayName || 'Discord Üyesi'),
          avatarUrl: item.avatarUrl || null,
          badge: 'discord',
          _norm: normalizeTrSearch(item.displayName || ''),
        });
      }
      if (!r.data.hasMore || !r.data.nextCursor) break;
      cursor = String(r.data.nextCursor);
    }
    unifiedDirectoryCache.discordItems = collected;
    unifiedDirectoryCache.discordFetchedAt = now;
  } catch (_) {
    // Bot geçici erişilemezse varsa son bilinen önbelleği koru
  }
  return unifiedDirectoryCache.discordItems;
}

function listActiveGoogleDirectory() {
  const out = [];
  try {
    const ms = getMemberStore();
    const gList = typeof ms.listActiveMembers === 'function' ? ms.listActiveMembers() : [];
    for (const m of (Array.isArray(gList) ? gList : []).slice(0, 250)) {
      if (!m || m.status !== 'active' || !m.id) continue;
      const acct = `g:${m.id}`;
      if (!ACTING_ACCT_RE.test(acct)) continue;
      const rbGame = Array.isArray(m.games) ? m.games.find((g) => g && g.id === 'roblox') : null;
      const displayName = String(m.displayName || m.nickname || 'Site Üyesi');
      // KESİN GİZLİLİK: Google e-postası, Google gerçek adı ve Google profil fotoğrafı ASLA dönmez!
      out.push({
        acct,
        displayName,
        avatarUrl: (rbGame && rbGame.robloxAvatarUrl) || m.robloxAvatarUrl || null,
        badge: 'site',
        _norm: normalizeTrSearch(`${displayName} ${m.nickname || ''}`),
      });
    }
  } catch (_) {}
  return out;
}

async function getDirectoryAvatarMap({ t, lang }) {
  const map = new Map();
  try {
    const [discordList, googleList] = await Promise.all([
      fetchCachedDiscordDirectory({ t, lang }),
      Promise.resolve(listActiveGoogleDirectory()),
    ]);
    for (const row of [...discordList, ...googleList]) {
      if (row && row.acct && row.avatarUrl) {
        map.set(String(row.acct), String(row.avatarUrl));
      }
    }
  } catch (_) {}
  return map;
}

async function queryUnifiedDirectory({ q = '', selfAcct = '', limit = 25, offset = 0, t, lang }) {
  const cleanQ = normalizeTrSearch(String(q || '').slice(0, 40));
  const [discordList, googleList] = await Promise.all([
    fetchCachedDiscordDirectory({ t, lang }),
    Promise.resolve(listActiveGoogleDirectory()),
  ]);

  const seen = new Set();
  const merged = [];
  for (const row of [...discordList, ...googleList]) {
    if (!row || !row.acct || row.acct === selfAcct) continue;
    if (seen.has(row.acct)) continue;
    seen.add(row.acct);
    if (cleanQ && !row._norm.includes(cleanQ)) continue;
    merged.push(row);
  }

  merged.sort((a, b) => a.displayName.localeCompare(b.displayName, 'tr', { sensitivity: 'base' }));

  const safeOffset = Math.max(0, Math.floor(Number(offset) || 0));
  const safeLimit = Math.max(1, Math.min(50, Math.floor(Number(limit) || 25)));
  const slice = merged.slice(safeOffset, safeOffset + safeLimit).map((r) => ({
    acct: r.acct,
    displayName: r.displayName,
    avatarUrl: r.avatarUrl,
    badge: r.badge,
  }));

  return {
    ok: true,
    items: slice,
    total: merged.length,
    offset: safeOffset,
    nextOffset: safeOffset + slice.length < merged.length ? safeOffset + slice.length : null,
    hasMore: safeOffset + slice.length < merged.length,
  };
}

router.get('/api/directory', economyReadLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const q = String(req.query.q || '').trim().slice(0, 40);
  const limit = req.query.limit ? Number(req.query.limit) : 25;
  const offset = req.query.offset ? Number(req.query.offset) : 0;
  const result = await queryUnifiedDirectory({
    q,
    selfAcct: req.economyAcct,
    limit,
    offset,
    t: req.t,
    lang,
  });
  return res.json(result);
});

router.post('/api/directory/lookup', economyReadLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const rawAccts = req.body?.accts;
  if (!Array.isArray(rawAccts) || rawAccts.length === 0 || rawAccts.length > 50) {
    return res.status(400).json({
      ok: false,
      code: 'VALIDATION_ERROR',
      error: getEconomyProxy().localizeBotError('VALIDATION_ERROR', req.t, lang),
    });
  }

  const discordAccts = [];
  const googleIds = [];
  const cleanOrder = [];
  const seen = new Set();
  for (const raw of rawAccts) {
    const s = String(raw || '').trim();
    if (!ACTING_ACCT_RE.test(s) || seen.has(s) || s === req.economyAcct) continue;
    seen.add(s);
    cleanOrder.push(s);
    if (s.startsWith('d:')) discordAccts.push(s);
    else if (s.startsWith('g:')) googleIds.push(s.slice(2));
  }

  const byAcct = new Map();

  // Aktif Google üyeleri
  if (googleIds.length > 0) {
    try {
      const ms = getMemberStore();
      for (const id of googleIds) {
        const m = ms.findById(id);
        if (!m || m.status !== 'active') continue;
        const rbGame = Array.isArray(m.games) ? m.games.find((g) => g && g.id === 'roblox') : null;
        byAcct.set(`g:${m.id}`, {
          acct: `g:${m.id}`,
          displayName: String(m.displayName || m.nickname || 'Site Üyesi'),
          avatarUrl: (rbGame && rbGame.robloxAvatarUrl) || m.robloxAvatarUrl || null,
          badge: 'site',
        });
      }
    } catch (_) {}
  }

  // Discord hesapları (bot /directory/lookup)
  if (discordAccts.length > 0) {
    const r = await getEconomyProxy().request({
      method: 'POST',
      subPath: '/directory/lookup',
      body: { accts: discordAccts },
      t: req.t,
      lang,
    });
    if (r.ok && r.data && Array.isArray(r.data.items)) {
      for (const item of r.data.items) {
        if (item && item.acct) {
          byAcct.set(String(item.acct), {
            acct: String(item.acct),
            displayName: String(item.displayName || 'Discord Üyesi'),
            avatarUrl: item.avatarUrl || null,
            badge: 'discord',
          });
        }
      }
    }
  }

  const items = cleanOrder.map((a) => byAcct.get(a)).filter(Boolean);
  return res.json({ ok: true, items });
});

// Geriye dönük uyumlu arama ucu
router.get('/api/members/search', economyReadLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const q = String(req.query.q || '').trim().slice(0, 40);
  const result = await queryUnifiedDirectory({
    q,
    selfAcct: req.economyAcct,
    limit: 20,
    offset: 0,
    t: req.t,
    lang,
  });
  return res.json({
    ok: true,
    items: result.items.map((x) => ({
      acct: x.acct,
      kind: x.badge === 'site' ? 'google' : 'discord',
      badge: x.badge,
      label: x.displayName,
      displayName: x.displayName,
      avatarUrl: x.avatarUrl,
    })),
  });
});

// ============================================================================
// 11) BİLDİRİM BAŞLATMA & SOL MENÜ BEKLEYEN DÜELLO ROZETİ
// ============================================================================
router.get('/api/notifications/init', economyReadLimiter, async (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const acct = req.economyAcct;
  const proxy = getEconomyProxy();
  const badgeOnly = req.query.badgeOnly === '1';

  const duelsRes = await proxy.request({
    method: 'GET',
    subPath: '/duels',
    query: { lang, scope: 'pending' },
    actingAcct: acct,
    t: req.t,
    lang,
  });

  const allPendingDuels = duelsRes.ok && Array.isArray(duelsRes.data?.items) ? duelsRes.data.items : [];
  let incomingPendingDuels = allPendingDuels.filter(
    (d) => d && d.status === 'pending' && d.opponentAcct === acct
  );

  if (badgeOnly) {
    return res.json({
      ok: true,
      pendingDuelCount: incomingPendingDuels.length,
    });
  }

  try {
    if (incomingPendingDuels.length > 0) {
      const avatarMap = await getDirectoryAvatarMap({ t: req.t, lang });
      incomingPendingDuels = incomingPendingDuels.map((d) => ({
        ...d,
        challengerAvatarUrl: d.challengerAvatarUrl || (d.challengerAcct ? avatarMap.get(String(d.challengerAcct)) || null : null),
      }));
    }
  } catch (_) {}

  const [histRes, lotMeRes] = await Promise.all([
    proxy.request({
      method: 'GET',
      subPath: '/history',
      query: { lang, category: 'transfer', limit: 15 },
      actingAcct: acct,
      t: req.t,
      lang,
    }),
    proxy.request({
      method: 'GET',
      subPath: '/lottery/me',
      query: { lang },
      actingAcct: acct,
      t: req.t,
      lang,
    }),
  ]);

  const incomingTransfers =
    histRes.ok && Array.isArray(histRes.data?.items)
      ? histRes.data.items.filter((x) => x && x.type === 'transfer_in').slice(0, 10)
      : [];

  const recentLotteryDraws =
    lotMeRes.ok && Array.isArray(lotMeRes.data?.pastDraws)
      ? lotMeRes.data.pastDraws.slice(0, 5)
      : lotMeRes.ok && Array.isArray(lotMeRes.data?.recentDraws)
        ? lotMeRes.data.recentDraws.slice(0, 5)
        : lotMeRes.ok && Array.isArray(lotMeRes.data?.history)
          ? lotMeRes.data.history.slice(0, 5)
          : [];

  return res.json({
    ok: true,
    pendingDuelCount: incomingPendingDuels.length,
    incomingDuels: incomingPendingDuels,
    incomingTransfers,
    recentLotteryDraws,
  });
});

// Bilinmeyen /borsa/api/* isteklerini kesin reddet (beyaz liste dışı 404)
router.use('/api', (req, res) => {
  return res.status(404).json({
    ok: false,
    code: 'NOT_FOUND',
    error: req.t ? req.t('economy.err.NOT_FOUND') : 'İstek ucu bulunamadı.',
  });
});

module.exports = router;
module.exports.resetRateLimiters = () => {
  economyReadLimiter.reset();
  economyWriteLimiter.reset();
};
module.exports.clearDirectoryCache = () => {
  unifiedDirectoryCache.discordItems = [];
  unifiedDirectoryCache.discordFetchedAt = 0;
};
