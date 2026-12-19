const path = require('path');
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');

const appConfig = require('./config/app.config');
const authConfig = require('./config/auth.config');
const brandConfig = require('./config/brand.config');
const chatConfig = require('./config/chat.config');
const siteConfig = require('./config/site.config');
const PersistentSessionStore = require('./services/sessionStore');
const botApiClient = require('./services/botApiClient');
const { compressionMiddleware } = require('./middlewares/compression');
const { globalLimiter } = require('./middlewares/rateLimiter');
const { i18nMiddleware, handleLanguageSwitch } = require('./middlewares/i18n');
const { csrfProtection } = require('./middlewares/csrf');
const { syncRolesMiddleware } = require('./middlewares/auth');
const { notFoundHandler, globalErrorHandler } = require('./middlewares/errorHandler');

// Rotalar
const publicRoutes = require('./routes/public');
const authRoutes = require('./routes/auth');
const googleAuthRoutes = require('./routes/googleAuth');
const googleSignupRoutes = require('./routes/googleSignup');
const memberRoutes = require('./routes/member');
const adminRoutes = require('./routes/admin');
const feedbackRoutes = require('./routes/feedback');
const chatRoutes = require('./routes/chat');
const chatModRoutes = require('./routes/chatMod');
const legalRoutes = require('./routes/legal');
const guidesRoutes = require('./routes/guides');
const mediaKitRoutes = require('./routes/mediaKit');
const reportRoutes = require('./routes/reports');
const legalAdminRoutes = require('./routes/legalAdmin');
const inviteAdminRoutes = require('./routes/inviteAdmin');
const siteWarningsRoutes = require('./routes/siteWarnings');
const serversRoutes = require('./routes/servers');
const serversAdminRoutes = require('./routes/serversAdmin');
const galleryRoutes = require('./routes/gallery');
const galleryAdminRoutes = require('./routes/galleryAdmin');
const economyRoutes = require('./routes/economy');
const { getChatStore } = require('./services/chatStore');
const { getChatModStore } = require('./services/chatModStore');
const { getLegalStore } = require('./services/legalStore');
const { getReportStore } = require('./services/reportStore');
const { getMemberStore } = require('./services/memberStore');
const { getSiteApplicationSync } = require('./services/siteApplicationSync');
const { getSiteWarningStore } = require('./services/siteWarningStore');
const { getServerDirectory } = require('./services/serverDirectory');
const { getGalleryStore } = require('./services/galleryStore');
const { chatSseHub } = require('./services/chatSseHub');
const { getEconomyProxy } = require('./services/economyProxy');
const { getEconomySseBridge } = require('./services/economySseBridge');
const { getEconomyTermsStore } = require('./services/economyTermsStore');

function createServerApp() {
  const app = express();

  // Madde 2: Railway ve Reverse Proxy arkasında güvenli çerezlerin (secure cookie) ve IP rate limit'in çalışması için
  app.set('trust proxy', 1);

  // EJS Şablon Motoru Ayarları
  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, 'views'));

  // Madde 10: Güvenlik Başlıkları (Helmet CSP — img-src sadece Discord CDN ve Roblox Avatar CDN)
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
          imgSrc: [
            "'self'",
            'data:',
            'blob:',
            'https://cdn.discordapp.com',
            'https://tr.rbxcdn.com',
            'https://t0.rbxcdn.com',
            'https://t1.rbxcdn.com',
            'https://t2.rbxcdn.com',
            'https://t3.rbxcdn.com',
            'https://t4.rbxcdn.com',
            'https://t5.rbxcdn.com',
            'https://t6.rbxcdn.com',
            'https://t7.rbxcdn.com',
            'https://t8.rbxcdn.com',
            'https://t9.rbxcdn.com',
            'https://*.rbxcdn.com',
            'https://i.ytimg.com',
          ],
          mediaSrc: ["'self'", 'blob:'],
          scriptSrc: ["'self'", "'unsafe-inline'"],
          scriptSrcAttr: ["'unsafe-inline'"],
          connectSrc: ["'self'"],
        },
      },
    })
  );

  // Gzip / Brotli Yanıt Sıkıştırması (Core Web Vitals / Hız)
  app.use(compressionMiddleware);

  // Statik Dosyalar (CSS, JS, Görseller — uzun süreli önbellek başlıkları ile)
  app.use(
    express.static(path.join(__dirname, 'public'), {
      etag: true,
      lastModified: true,
      setHeaders(res, filePath) {
        const reqUrl = (res.req && res.req.originalUrl) || '';
        const normalizedFile = String(filePath || '').replace(/\\/g, '/');
        if (
          reqUrl.includes('?v=') ||
          normalizedFile.includes('/public/vendor/') ||
          normalizedFile.includes('/public/images/') ||
          normalizedFile.includes('/public/img/brand/')
        ) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else {
          res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
        }
      },
    })
  );

  // Gövde Ayrıştırıcılar (Form & JSON)
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));
  app.use(express.json({ limit: '2mb' }));

  // Global Rate Limiter
  app.use(globalLimiter);

  // Madde 3: Kalıcı Oturum Deposu (PersistentSessionStore — Production'da MemoryStore kullanılmaz)
  const sessionStore = new PersistentSessionStore({
    ttlMs: 24 * 60 * 60 * 1000,
  });
  app.locals.sessionStore = sessionStore;

  // Oturum Yönetimi (express-session: httpOnly + secure cookie)
  app.use(
    session({
      name: 'piyade.sid',
      store: sessionStore,
      secret: appConfig.SESSION_SECRET || 'dev-fallback-session-secret-min-16-chars',
      resave: false,
      saveUninitialized: false,
      proxy: true,
      cookie: {
        httpOnly: true,
        secure: appConfig.IS_PROD,
        sameSite: 'lax',
        maxAge: 24 * 60 * 60 * 1000, // 24 Saat
      },
    })
  );

  // Çok Dilli (TR / EN) Dil Algılama ve Çerez Middleware'i
  app.use(i18nMiddleware);

  // Dil Değiştirme Uç Noktası (Tercihi 1 yıl çerezde saklar)
  app.get('/lang/:code', handleLanguageSwitch);

  // CSRF Koruması
  app.use(csrfProtection);

  // Her İstek İçin Oturum & 60 Saniyelik Bot API Rol Senkronizasyonu
  app.use(syncRolesMiddleware);

  // Madde 2: Sağlık Kontrolü (/health) — Sunucunun ayakta olduğunu ve BOT_API_URL erişim durumunu gösterir (Secret içermez)
  app.get('/health', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    // İstemci yeniden bağlanma yoklamaları için hafif ve anlık yanıt (Bot API'yi beklemez)
    if (req.headers['x-health-probe'] === 'light' || req.query.light === '1') {
      return res.json({
        ok: true,
        light: true,
        status: 'ok',
        service: 'piyade-team-web',
        sunucu: 'ayakta',
        timestamp: Date.now(),
      });
    }
    const botProbe = await botApiClient.probeBotApiStatus();
    const storeCheck = sessionStore.testWriteAccess();

    return res.json({
      status: 'ok',
      service: 'piyade-team-web',
      sunucu: 'ayakta',
      botApi: botProbe.statusText, // "ulaşıldı" | "ulaşılamadı" | "yetki hatası (API_SECRET uyuşmuyor)"
      botApiSebepSinifi: botProbe.category,
      botApiAciklama: botProbe.explanation,
      oturumDeposu: storeCheck.writable ? 'yazılabilir' : 'yazılamıyor',
      oturumDeposuAciklama: storeCheck.writable ? 'Oturum klasörüne başarıyla yazılabiliyor.' : storeCheck.reason,
      timestamp: Date.now(),
    });
  });

  // Sayfa Rotaları
  app.use('/auth', (req, res, next) => {
    res.locals.disableFeedbackPill = true;
    next();
  }, authRoutes);
  app.use('/', googleAuthRoutes);
  app.use('/', googleSignupRoutes);
  app.use('/', publicRoutes);
  app.use('/davet', (req, res, next) => {
    res.locals.disableFeedbackPill = true;
    next();
  });
  app.use(require('./routes/invite'));
  app.use('/anilar', galleryRoutes);
  app.use('/yasal', legalRoutes);
  app.use('/rehber', guidesRoutes);
  app.use('/medya-kiti', mediaKitRoutes);
  app.use('/bildir', reportRoutes);
  app.use('/', memberRoutes);
  app.use('/sunucular', serversRoutes);
  app.use('/', siteWarningsRoutes);
  app.use('/yonetim/sunucular', serversAdminRoutes);
  app.use('/yonetim/anilar', galleryAdminRoutes);
  app.use('/yonetim', legalAdminRoutes);
  app.use('/yonetim', inviteAdminRoutes);
  app.use('/yonetim', adminRoutes);
  app.use('/geri-bildirim', feedbackRoutes);
  app.use('/sohbet/moderasyon', chatModRoutes);
  app.use('/sohbet', chatRoutes);
  app.use('/borsa', economyRoutes);

  // Google üye yaşam döngüsü -> bot ekonomi hesabı (askı/yasak -> frozen, aktif -> active, sil -> deleted)
  const memberStoreRef = getMemberStore();
  if (!memberStoreRef._economyLifecycleBound) {
    memberStoreRef._economyLifecycleBound = true;
    memberStoreRef.addLifecycleListener((ev) => {
      if (!ev || !ev.memberId) return;
      if (ev.type === 'deleted') {
        try {
          getEconomyTermsStore().deleteAccount(`g:${ev.memberId}`);
        } catch (_) {}
        getEconomyProxy().syncGoogleAccountStatus(ev.memberId, 'deleted', ev.reason || 'SITE_ACCOUNT_DELETED');
      } else if (ev.type === 'status_change') {
        if (ev.nextStatus === 'suspended' || ev.nextStatus === 'banned') {
          getEconomyProxy().syncGoogleAccountStatus(ev.memberId, 'frozen', ev.reason || `SITE_${ev.nextStatus.toUpperCase()}`);
        } else if (
          ev.nextStatus === 'active' &&
          (ev.prevStatus === 'suspended' || ev.prevStatus === 'banned')
        ) {
          getEconomyProxy().syncGoogleAccountStatus(ev.memberId, 'active', 'SITE_UNFROZEN');
        }
      }
    });
  }

  // 404 ve Global Hata Yakalayıcılar
  app.use(notFoundHandler);
  app.use(globalErrorHandler);

  return app;
}

if (require.main === module) {
  // Madde 14: Açılışta zorunlu ortam değişkenlerini doğrula (eksik/hatalı varsa secret loglamadan durdur)
  appConfig.assertValidEnvOnStartup();

  const app = createServerApp();
  app.listen(appConfig.PORT, () => {
    console.log('====================================================');
    console.log(`🌐 ${siteConfig.BRAND_NAME} Web Sitesi Aktif!`);
    console.log(`📍 Adres: http://localhost:${appConfig.PORT}`);
    console.log('====================================================');

    // Madde 5: Oturum deposunun (Railway Volume veya yerel klasör) yazılabilirliğini açılışta test et ve logla
    if (app.locals.sessionStore) {
      app.locals.sessionStore.logStartupWriteCheck();
    }

    // Google OAuth env yoksa tek satır uyarı yaz (düğme gizli kalır)
    authConfig.logGoogleStartupStatus();

    // DISCORD_INVITE_URL geçersizse tek satır uyarı yaz ve varsayılana düş
    brandConfig.logDiscordInviteStartupCheck();

    // Grandfather geçişi: eski aktif Google üyelerini approvedVia='legacy' olarak koru (idempotent)
    try {
      getMemberStore().migrateLegacyActiveMembers();
    } catch (_) {}

    // Bekleyen Google başvuruları outbox + 15 sn'lik toplu durum senkronizasyonunu başlat
    try {
      getSiteApplicationSync().startScheduler();
    } catch (_) {}

    // Madde 3: Açılışta BOT_API_URL'e bir kez test isteği at ve sonucu (başarılı/başarısız + sebep sınıfı) loga yaz
    botApiClient.runStartupConnectivityTest().catch(() => null);

    // Sohbet etkinse 30 günlük saklama + moderasyon vaka temizliği zamanlayıcısını başlat
    if (appConfig.isChatEnabled()) {
      chatConfig.logChatGroupAdminStartupStatus();
      const chatStore = getChatStore();
      chatStore.startCleanupScheduler({
        onAfterCleanup: () => {
          try {
            getChatModStore(chatStore).runModRetentionCleanup({ chatStore });
          } catch (_) {}
        },
      });
    }
    // Site (Google) üyeleri uyarı sistemi: açılışta eksik kontrol + günlük otomatik af / askı bitişi / saklama temizliği
    try {
      const chatModForMaint = appConfig.isChatEnabled() ? getChatModStore(getChatStore()) : null;
      getSiteWarningStore().startMaintenanceScheduler({
        memberStore: getMemberStore(),
        chatModStore: chatModForMaint,
      });
    } catch (_) {}

    // Sunucularımız: açılışta 20 sn sonra ilk tazeleme, sonra SERVERS_REFRESH_MIN dakikada bir
    try {
      getServerDirectory().startRefreshScheduler();
    } catch (_) {}

    // Pi_COİN Borsa canlı SSE köprüsü (yalnızca ECONOMY_ENABLED açıkken tek bot bağlantısı)
    if (appConfig.isEconomyEnabled()) {
      try {
        getEconomySseBridge().start();
      } catch (_) {}
    }
  });

  // SIGTERM / SIGINT kapanışında sohbet ve moderasyon depolarını güvenle boşalt ve SSE bağlantılarını kapat
  const handleGracefulShutdown = () => {
    try {
      chatSseHub.closeAll();
      getEconomySseBridge().stop();
      getEconomyTermsStore().flush();
      if (appConfig.isChatEnabled()) {
        const cs = getChatStore();
        cs.flush();
        getChatModStore(cs).flush();
      }
      getLegalStore().flush();
      getReportStore().flush();
      getMemberStore().flush();
      getSiteApplicationSync().stopScheduler();
      getSiteWarningStore().stopMaintenanceScheduler();
      getSiteWarningStore().flush();
      getServerDirectory().stopRefreshScheduler();
      getServerDirectory().flush();
      getGalleryStore().flush();
    } catch (_) {}
    process.exit(0);
  };
  process.once('SIGTERM', handleGracefulShutdown);
  process.once('SIGINT', handleGracefulShutdown);
}

module.exports = { createServerApp };
