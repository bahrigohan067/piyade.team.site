/**
 * ==============================================================================
 * 📸 PIYADE WORLD — ANILARIMIZ (GALERİ) MERKEZİ YAPILANDIRMASI
 * ==============================================================================
 * - Tüm sınırlar, kemer (Infinite Moving Cards) hız/boşluk parametreleri ve
 *   yetkili rolleri tek kaynaktan yönetilir.
 * - Görsel renkler yalnızca public/css/theme.css değişkenlerinden okunur.
 * ==============================================================================
 */

const { ROLES, hasRole } = require('./roles.config');

const GALLERY_MANAGER_ROLES = Object.freeze([
  ROLES.DEVELOPER,
  ROLES.YONETMENLIK,
]);

const LIMITS = Object.freeze({
  MAX_ITEMS: 50,
  MAX_IMAGE_BYTES: 3 * 1024 * 1024,          // 3 MB sunucu üst sınırı (hedef <= 1.5 MB)
  TARGET_IMAGE_BYTES: Math.round(1.5 * 1024 * 1024),
  MAX_VIDEO_BYTES: 12 * 1024 * 1024,         // 12 MB sunucu üst sınırı (hedef <= 8 MB)
  TARGET_VIDEO_BYTES: 8 * 1024 * 1024,
  MAX_POSTER_BYTES: 300 * 1024,              // 300 KB
  MAX_CLIENT_RAW_VIDEO_BYTES: 500 * 1024 * 1024, // 500 MB tarayıcı bellek koruması
  MAX_IMAGE_DIM_PX: 4096,                    // Sunucu üst piksel sınırı
  CLIENT_IMAGE_MAX_EDGE_PX: 1280,            // İstemci yeniden boyutlandırma hedefi
  CLIENT_VIDEO_MAX_WIDTH: 1280,
  CLIENT_VIDEO_MAX_HEIGHT: 720,
  CLIENT_POSTER_MAX_EDGE_PX: 640,
  VIDEO_MIN_MS: 1000,                        // Kırpma alt sınırı: 1 sn
  VIDEO_MAX_MS: 10000,                       // Kırpma üst sınırı: 10 sn
  VIDEO_TOLERANCE_MS: 500,                   // +500 ms sunucu toleransı
  TOTAL_QUOTA_BYTES: 400 * 1024 * 1024,      // 400 MB toplam galeri kotası
  DISK_USAGE_THRESHOLD: 0.9,                 // Volume %90 doluluk eşiği
  MAX_UPLOADS_PER_HOUR: 40,                  // Saatte en çok 40 yükleme
  AUDIT_RETENTION_DAYS: 365,                 // Denetim kaydı 1 yıl saklanır
  PUBLIC_LIST_CACHE_SEC: 60,                 // GET /anilar/api/liste önbelleği
});

// Nexus UI Infinite Moving Cards davranış sabitleri
const BELT_CONFIG = Object.freeze({
  speeds: Object.freeze({
    slow: 26,    // px/sn
    normal: 44,  // px/sn
    fast: 74,    // px/sn
  }),
  defaultSpeed: 'normal',
  gapPx: 16,
  desktopCardHeightPx: 320,
  mobileCardHeightPx: 220,
  minAspectRatio: 0.62,
  maxAspectRatio: 1.8,
  twoRowThreshold: 8,        // <= 8 tek sıra, > 8 iki zıt yönlü sıra
  staticThreshold: 2,        // 1-2 öğede kemer yok, ortalı statik
  budgets: Object.freeze({
    desktop: 6,              // >= 1024px: 6 eşzamanlı video
    tablet: 4,               // 641..1023px: 4 eşzamanlı video
    mobile: 3,               // <= 640px: 3 eşzamanlı video
  }),
  hysteresis: Object.freeze({
    acquireRatio: 0.2,       // Jeton alma görünürlük eşiği
    releaseRatio: 0.05,      // Jeton bırakma görünürlük eşiği
    minHoldMs: 3000,         // En az 3 sn elde tutma (churn önleme)
    batchIntervalMs: 200,    // Toplu değerlendirme aralığı
    watchdogIntervalMs: 1500, // Takılma bekçi kontrol aralığı
    stallThresholdMs: 2000,  // 2 sn ilerleme yoksa kurtarma adımı
    maxFailures: 3,          // 3 ardışık başarısızlıkta poster'a düş
    retryCooldownMs: 30000,  // Poster'dan 30 sn sonra tekrar dene
    rootMarginX: '200px',    // Kenardan giren kartları önceden hazırla
  }),
  dragClickThresholdPx: 6,   // Sürükleme vs tıklama eşiği
  showGradientMask: true,
  autoplay: false,
  loop: true,
  pauseOnHover: true,
  draggable: true,
});

// İstemci video dışa aktarma kalite profilleri
const VIDEO_QUALITIES = Object.freeze({
  low: Object.freeze({ id: 'low', bps: 1_200_000 }),
  medium: Object.freeze({ id: 'medium', bps: 2_500_000 }),
  high: Object.freeze({ id: 'high', bps: 4_000_000 }),
});

const FILENAME_REGEX = /^[a-f0-9]{32}\.(webp|jpg|png|mp4|webm)$/;

const MIME_BY_EXT = Object.freeze({
  webp: 'image/webp',
  jpg: 'image/jpeg',
  png: 'image/png',
  mp4: 'video/mp4',
  webm: 'video/webm',
});

function isGalleryManager(roles, userLevel) {
  if (userLevel === 'developer' || userLevel === 'yonetmenlik') return true;
  return GALLERY_MANAGER_ROLES.some((roleId) => hasRole(roles, roleId));
}

function clampFocus(rawFocus) {
  const xRaw = rawFocus && rawFocus.x !== undefined ? Number(rawFocus.x) : 0.5;
  const yRaw = rawFocus && rawFocus.y !== undefined ? Number(rawFocus.y) : 0.5;
  const x = Number.isFinite(xRaw) ? Math.round(Math.min(1, Math.max(0, xRaw)) * 1000) / 1000 : 0.5;
  const y = Number.isFinite(yRaw) ? Math.round(Math.min(1, Math.max(0, yRaw)) * 1000) / 1000 : 0.5;
  return { x, y };
}

function clampAspectRatio(w, h) {
  const nw = Number(w);
  const nh = Number(h);
  if (!Number.isFinite(nw) || !Number.isFinite(nh) || nw <= 0 || nh <= 0) {
    return 1.333;
  }
  const raw = nw / nh;
  return Math.min(BELT_CONFIG.maxAspectRatio, Math.max(BELT_CONFIG.minAspectRatio, raw));
}

function isGalleryDebugEnabled(envObj = process.env) {
  return String((envObj && envObj.GALLERY_DEBUG) || '').trim() === '1';
}

module.exports = {
  GALLERY_MANAGER_ROLES,
  LIMITS,
  BELT_CONFIG,
  VIDEO_QUALITIES,
  FILENAME_REGEX,
  MIME_BY_EXT,
  isGalleryManager,
  isGalleryDebugEnabled,
  clampFocus,
  clampAspectRatio,
};
