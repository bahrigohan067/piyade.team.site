const express = require('express');
const multer = require('multer');

const router = express.Router();

const galleryConfig = require('../config/gallery.config');
const { getGalleryStore } = require('../services/galleryStore');
const {
  validateGalleryMediaBuffer,
  validateGalleryPosterBuffer,
} = require('../utils/galleryValidator');
const { requireFreshGalleryManager } = require('../middlewares/auth');
const { galleryUploadLimiter } = require('../middlewares/rateLimiter');
const {
  generateIdempotencyKey,
  beginIdempotentOperation,
  commitIdempotentOperation,
  rollbackIdempotentOperation,
} = require('../middlewares/idempotency');

// Multer bellek içi ayrıştırıcı (tek medya <= 13 MB, opsiyonel poster <= 1 MB — kesin boyut sınırları validator'da denetlenir)
const galleryMulter = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 13 * 1024 * 1024,
    files: 2,
    fields: 10,
    fieldSize: 32 * 1024,
  },
});

const uploadFields = galleryMulter.fields([
  { name: 'file', maxCount: 1 },
  { name: 'poster', maxCount: 1 },
]);

function applyNoIndex(req, res) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-store');
  if (req && typeof req.applySeo === 'function') {
    req.applySeo({ noindex: true, isPublic: false });
  }
}

function getActorId(req) {
  return (req.session && req.session.user && req.session.user.id) || 'staff';
}

function mapGalleryError(req, code, fallbackMsg) {
  const keyMap = {
    MAX_ITEMS_REACHED: 'adminGallery.errMaxItems',
    QUOTA_EXCEEDED: 'adminGallery.errQuotaExceeded',
    DISK_FULL: 'adminGallery.errDiskFull',
    FILE_TOO_LARGE: 'adminGallery.errFileTooLarge',
    VIDEO_TOO_LONG: 'adminGallery.errDurationExceeded',
    POSTER_REQUIRED: 'adminGallery.errPosterRequired',
    POSTER_TOO_LARGE: 'adminGallery.errInvalidPoster',
    INVALID_POSTER: 'adminGallery.errInvalidPoster',
    IMAGE_DIMENSIONS_TOO_LARGE: 'adminGallery.errInvalidDimensions',
    CORRUPT_IMAGE: 'adminGallery.errInvalidDimensions',
    DISALLOWED_TYPE: 'adminGallery.errUnsupportedType',
    INVALID_MAGIC: 'adminGallery.errUnsupportedType',
    EXT_CONTENT_MISMATCH: 'adminGallery.errUnsupportedType',
    EMPTY_FILE: 'adminGallery.errUnsupportedType',
    NOT_FOUND: 'adminGallery.errNotFound',
    INVALID_ORDER: 'adminGallery.errInvalidOrder',
    DUPLICATE_SUBMIT: 'adminGallery.errDuplicateSubmit',
    MISSING_IDEMPOTENCY: 'adminGallery.errMissingIdempotency',
    RATE_LIMITED: 'adminGallery.errRateLimited',
  };
  const key = keyMap[code];
  if (key && req.t) return req.t(key);
  if (fallbackMsg) return fallbackMsg;
  return req.t ? req.t('adminGallery.errGeneric') : 'İşlem başarısız oldu.';
}

function statusForCode(code) {
  if (code === 'NOT_FOUND') return 404;
  if (code === 'FILE_TOO_LARGE' || code === 'POSTER_TOO_LARGE') return 413;
  if (code === 'DUPLICATE_SUBMIT') return 409;
  if (code === 'RATE_LIMITED') return 429;
  if (code === 'DISK_FULL' || code === 'QUOTA_EXCEEDED') return 507;
  return 400;
}

function runMulterUpload(req, res, next) {
  uploadFields(req, res, (err) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      const code = err.code === 'LIMIT_FILE_SIZE' ? 'FILE_TOO_LARGE' : 'DISALLOWED_TYPE';
      return res.status(statusForCode(code)).json({
        ok: false,
        code,
        error: mapGalleryError(req, code),
        nextIdempotencyKey: generateIdempotencyKey(req),
      });
    }
    return res.status(400).json({
      ok: false,
      code: 'UPLOAD_PARSE_ERROR',
      error: mapGalleryError(req, 'UPLOAD_PARSE_ERROR'),
      nextIdempotencyKey: generateIdempotencyKey(req),
    });
  });
}

// Tüm /yonetim/anilar rotaları YALNIZCA taze doğrulanmış Discord Developer veya Yönetmenlik rolüne açıktır (diğer herkese 404).
router.use(requireFreshGalleryManager);

/**
 * GET /yonetim/anilar — Anılarımız Yönetim Paneli
 */
router.get('/', (req, res) => {
  applyNoIndex(req, res);

  const store = getGalleryStore();
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const adminData = store.getAdminList();
  const publicItems = store.getPublicList();
  const auditLogs = store.getAuditLogs(30);

  return res.render('pages/admin-gallery', {
    title: req.t('adminGallery.pageTitle'),
    isAdminGalleryPage: true,
    adminData,
    galleryItems: publicItems,
    galleryBeltConfig: galleryConfig.BELT_CONFIG,
    galleryLimits: galleryConfig.LIMITS,
    galleryQualities: galleryConfig.VIDEO_QUALITIES,
    auditLogs,
    idempotencyKey: generateIdempotencyKey(req),
    lang,
  });
});

/**
 * GET /yonetim/anilar/api/idempotency-key — Tek kullanımlık yeni anahtar üretir
 */
router.get('/api/idempotency-key', (req, res) => {
  applyNoIndex(req, res);
  return res.json({
    ok: true,
    idempotencyKey: generateIdempotencyKey(req),
  });
});

/**
 * GET /yonetim/anilar/api/liste — Güncel yönetim listesi, halka açık öğeler ve denetim kaydı
 */
router.get('/api/liste', (req, res) => {
  applyNoIndex(req, res);
  const store = getGalleryStore();
  return res.json({
    ok: true,
    adminData: store.getAdminList(),
    publicItems: store.getPublicList(),
    auditLogs: store.getAuditLogs(30),
  });
});

/**
 * POST /yonetim/anilar/api/yukle — Yeni fotoğraf veya kısa video yükleme
 * - Hız sınırı: saatte en çok 40 yükleme
 * - CSRF (global middleware, X-CSRF-Token başlığı) + tek kullanımlık idempotency anahtarı
 * - Multipart: file (zorunlu), poster (video için zorunlu), meta (JSON: w, h, durationMs, focus)
 */
router.post('/api/yukle', galleryUploadLimiter, runMulterUpload, async (req, res) => {
  applyNoIndex(req, res);

  const idem = beginIdempotentOperation(req);
  if (!idem.valid) {
    const code = idem.reason === 'DUPLICATE' ? 'DUPLICATE_SUBMIT' : 'MISSING_IDEMPOTENCY';
    return res.status(statusForCode(code)).json({
      ok: false,
      code,
      error: mapGalleryError(req, code),
      nextIdempotencyKey: generateIdempotencyKey(req),
    });
  }

  let parsedMeta = {};
  if (req.body && typeof req.body.meta === 'string' && req.body.meta.trim()) {
    try {
      const obj = JSON.parse(req.body.meta);
      if (obj && typeof obj === 'object') parsedMeta = obj;
    } catch (_) {
      parsedMeta = {};
    }
  } else if (req.body && typeof req.body.meta === 'object' && req.body.meta !== null) {
    parsedMeta = req.body.meta;
  }

  const filesObj = req.files && typeof req.files === 'object' ? req.files : {};
  const mediaFile = Array.isArray(filesObj.file) && filesObj.file[0] ? filesObj.file[0] : null;
  const posterFile = Array.isArray(filesObj.poster) && filesObj.poster[0] ? filesObj.poster[0] : null;

  if (!mediaFile || !Buffer.isBuffer(mediaFile.buffer)) {
    rollbackIdempotentOperation(idem.key);
    return res.status(400).json({
      ok: false,
      code: 'EMPTY_FILE',
      error: mapGalleryError(req, 'EMPTY_FILE'),
      nextIdempotencyKey: generateIdempotencyKey(req),
    });
  }

  const mediaValidation = validateGalleryMediaBuffer(mediaFile.buffer, mediaFile.originalname || '', parsedMeta);
  if (!mediaValidation.ok) {
    rollbackIdempotentOperation(idem.key);
    return res.status(statusForCode(mediaValidation.code)).json({
      ok: false,
      code: mediaValidation.code,
      error: mapGalleryError(req, mediaValidation.code, mediaValidation.error),
      nextIdempotencyKey: generateIdempotencyKey(req),
    });
  }

  let posterValidation = null;
  if (mediaValidation.type === 'video') {
    if (!posterFile || !Buffer.isBuffer(posterFile.buffer)) {
      rollbackIdempotentOperation(idem.key);
      return res.status(400).json({
        ok: false,
        code: 'POSTER_REQUIRED',
        error: mapGalleryError(req, 'POSTER_REQUIRED'),
        nextIdempotencyKey: generateIdempotencyKey(req),
      });
    }
    posterValidation = validateGalleryPosterBuffer(posterFile.buffer, posterFile.originalname || '');
    if (!posterValidation.ok) {
      rollbackIdempotentOperation(idem.key);
      return res.status(statusForCode(posterValidation.code)).json({
        ok: false,
        code: posterValidation.code,
        error: mapGalleryError(req, posterValidation.code, posterValidation.error),
        nextIdempotencyKey: generateIdempotencyKey(req),
      });
    }
  }

  try {
    const store = getGalleryStore();
    const result = await store.addItem({
      media: mediaValidation,
      poster: posterValidation,
      focus: parsedMeta.focus,
      actorId: getActorId(req),
    });

    if (!result.ok) {
      rollbackIdempotentOperation(idem.key);
      return res.status(statusForCode(result.code)).json({
        ok: false,
        code: result.code,
        error: mapGalleryError(req, result.code, result.error),
        nextIdempotencyKey: generateIdempotencyKey(req),
      });
    }

    commitIdempotentOperation(req, idem.key);
    return res.status(201).json({
      ok: true,
      item: result.item,
      stats: result.stats,
      adminData: store.getAdminList(),
      publicItems: store.getPublicList(),
      auditLogs: store.getAuditLogs(30),
      nextIdempotencyKey: generateIdempotencyKey(req),
    });
  } catch (err) {
    rollbackIdempotentOperation(idem.key);
    console.error('[YONETIM-ANILAR] Yükleme hatası:', err && err.message ? err.message : err);
    return res.status(500).json({
      ok: false,
      code: 'UPLOAD_FAILED',
      error: mapGalleryError(req, 'UPLOAD_FAILED'),
      nextIdempotencyKey: generateIdempotencyKey(req),
    });
  }
});

/**
 * POST /yonetim/anilar/api/sirala — Anıların görünme sırasını günceller
 */
router.post('/api/sirala', async (req, res) => {
  applyNoIndex(req, res);
  const orderedIds = req.body && Array.isArray(req.body.orderedIds) ? req.body.orderedIds : null;
  if (!orderedIds) {
    return res.status(400).json({
      ok: false,
      code: 'INVALID_ORDER',
      error: mapGalleryError(req, 'INVALID_ORDER'),
    });
  }
  try {
    const store = getGalleryStore();
    const result = await store.reorderItems(orderedIds, { actorId: getActorId(req) });
    if (!result.ok) {
      return res.status(statusForCode(result.code)).json({
        ok: false,
        code: result.code,
        error: mapGalleryError(req, result.code, result.error),
      });
    }
    return res.json({
      ok: true,
      stats: result.stats,
      adminData: store.getAdminList(),
      publicItems: store.getPublicList(),
      auditLogs: store.getAuditLogs(30),
    });
  } catch (err) {
    console.error('[YONETIM-ANILAR] Sıralama hatası:', err && err.message ? err.message : err);
    return res.status(500).json({
      ok: false,
      code: 'REORDER_FAILED',
      error: mapGalleryError(req, 'REORDER_FAILED'),
    });
  }
});

/**
 * POST /yonetim/anilar/api/oge/:id/odak — Görsel veya videonun odak noktasını (0..1) günceller
 */
router.post('/api/oge/:id/odak', async (req, res) => {
  applyNoIndex(req, res);
  const itemId = String(req.params.id || '').trim();
  const focus = {
    x: req.body && req.body.x,
    y: req.body && req.body.y,
  };
  try {
    const store = getGalleryStore();
    const result = await store.updateFocus(itemId, focus, { actorId: getActorId(req) });
    if (!result.ok) {
      return res.status(statusForCode(result.code)).json({
        ok: false,
        code: result.code,
        error: mapGalleryError(req, result.code, result.error),
      });
    }
    return res.json({
      ok: true,
      item: result.item,
      stats: result.stats,
      adminData: store.getAdminList(),
      publicItems: store.getPublicList(),
      auditLogs: store.getAuditLogs(30),
    });
  } catch (err) {
    console.error('[YONETIM-ANILAR] Odak güncelleme hatası:', err && err.message ? err.message : err);
    return res.status(500).json({
      ok: false,
      code: 'FOCUS_FAILED',
      error: mapGalleryError(req, 'FOCUS_FAILED'),
    });
  }
});

/**
 * DELETE /yonetim/anilar/api/oge/:id & POST /yonetim/anilar/api/oge/:id/sil — Kalıcı silme
 */
async function handleDeleteItem(req, res) {
  applyNoIndex(req, res);
  const itemId = String(req.params.id || '').trim();
  try {
    const store = getGalleryStore();
    const result = await store.deleteItem(itemId, { actorId: getActorId(req) });
    if (!result.ok) {
      return res.status(statusForCode(result.code)).json({
        ok: false,
        code: result.code,
        error: mapGalleryError(req, result.code, result.error),
      });
    }
    return res.json({
      ok: true,
      id: result.id,
      stats: result.stats,
      adminData: store.getAdminList(),
      publicItems: store.getPublicList(),
      auditLogs: store.getAuditLogs(30),
    });
  } catch (err) {
    console.error('[YONETIM-ANILAR] Silme hatası:', err && err.message ? err.message : err);
    return res.status(500).json({
      ok: false,
      code: 'DELETE_FAILED',
      error: mapGalleryError(req, 'DELETE_FAILED'),
    });
  }
}

router.delete('/api/oge/:id', handleDeleteItem);
router.post('/api/oge/:id/sil', handleDeleteItem);

module.exports = router;
