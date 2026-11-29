/**
 * ==============================================================================
 * 📸 PIYADE WORLD — ANILARIMIZ (GALERİ) KALICI DEPO SERVİSİ (galleryStore.js)
 * ==============================================================================
 * - Depo: ${VOLUME}/gallery/index.json (atomik yazma + .bak kurtarma)
 *         ${VOLUME}/gallery/files/ (rastgele 32 hex adlı medya + poster dosyaları)
 *         ${VOLUME}/gallery/audit.jsonl (içeriksiz denetim kaydı, 1 yıl saklama)
 * - Yarış koşuluna karşı bellek içi sıra kilidi (mutex) ile 50 öğe ve 400 MB kota
 *   sınırını kesin korur; yarıda kalan yükleme dosyalarını hata halinde temizler.
 * - İleride veritabanı adaptörüne geçilebilecek temiz depolama arayüzü sunar.
 * ==============================================================================
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const galleryConfig = require('../config/gallery.config');
const { checkVolumeDiskSpace } = require('../utils/chatFileValidator');

const DAY_MS = 24 * 60 * 60 * 1000;

function resolveDefaultGalleryDir(envObj = process.env) {
  const vol =
    envObj && typeof envObj.RAILWAY_VOLUME_MOUNT_PATH === 'string'
      ? envObj.RAILWAY_VOLUME_MOUNT_PATH.trim()
      : '';
  if (vol) {
    return path.join(vol, 'gallery');
  }
  return path.join(process.cwd(), '.gallery-data');
}

function atomicWriteJson(filePath, dataObj) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const payload = JSON.stringify(dataObj, null, 2);
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}`;
  const bakPath = `${filePath}.bak`;

  fs.writeFileSync(tmpPath, payload, 'utf8');
  if (fs.existsSync(filePath)) {
    try {
      fs.copyFileSync(filePath, bakPath);
    } catch (_) {}
  }
  fs.renameSync(tmpPath, filePath);
}

function atomicWriteBuffer(filePath, buf) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}`;
  fs.writeFileSync(tmpPath, buf);
  fs.renameSync(tmpPath, filePath);
}

function safeReadJson(filePath) {
  const candidates = [filePath, `${filePath}.bak`];
  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    try {
      const raw = fs.readFileSync(candidate, 'utf8');
      if (!raw.trim()) continue;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return { data: parsed, recoveredFromBackup: candidate.endsWith('.bak') };
      }
    } catch (_) {}
  }
  return { data: null, recoveredFromBackup: false };
}

function safeUnlink(filePath) {
  if (!filePath) return;
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch (_) {}
}

function normalizeItem(raw, fallbackOrder = 0) {
  if (!raw || typeof raw !== 'object') return null;
  const id = typeof raw.id === 'string' && /^[a-f0-9]{16,32}$/.test(raw.id) ? raw.id : null;
  const type = raw.type === 'video' ? 'video' : raw.type === 'image' ? 'image' : null;
  const file = typeof raw.file === 'string' && galleryConfig.FILENAME_REGEX.test(raw.file) ? raw.file : null;
  const poster =
    typeof raw.poster === 'string' && galleryConfig.FILENAME_REGEX.test(raw.poster) ? raw.poster : null;

  if (!id || !type || !file) return null;
  if (type === 'video' && !poster) return null;

  const w = Number.isFinite(Number(raw.w)) && Number(raw.w) > 0 ? Math.round(Number(raw.w)) : 1280;
  const h = Number.isFinite(Number(raw.h)) && Number(raw.h) > 0 ? Math.round(Number(raw.h)) : 720;
  const bytes = Number.isFinite(Number(raw.bytes)) && Number(raw.bytes) >= 0 ? Math.round(Number(raw.bytes)) : 0;
  const posterBytes =
    Number.isFinite(Number(raw.posterBytes)) && Number(raw.posterBytes) >= 0
      ? Math.round(Number(raw.posterBytes))
      : 0;
  const durationMs =
    type === 'video' && Number.isFinite(Number(raw.durationMs)) && Number(raw.durationMs) > 0
      ? Math.round(Number(raw.durationMs))
      : null;
  const order = Number.isFinite(Number(raw.order)) ? Math.round(Number(raw.order)) : fallbackOrder;
  const addedAt = Number.isFinite(Number(raw.addedAt)) ? Number(raw.addedAt) : Date.now();
  const addedBy = typeof raw.addedBy === 'string' ? raw.addedBy.slice(0, 40) : '';

  return {
    id,
    type,
    file,
    poster,
    w,
    h,
    durationMs,
    bytes,
    posterBytes,
    focus: galleryConfig.clampFocus(raw.focus),
    order,
    addedBy,
    addedAt,
  };
}

class GalleryStore {
  constructor(options = {}) {
    this.baseDir = options.baseDir || resolveDefaultGalleryDir(options.env || process.env);
    this.filesDir = path.join(this.baseDir, 'files');
    this.indexPath = path.join(this.baseDir, 'index.json');
    this.auditPath = path.join(this.baseDir, 'audit.jsonl');
    this.items = [];
    this.updatedAt = 0;
    this.etag = '';
    this._lockChain = Promise.resolve();

    fs.mkdirSync(this.filesDir, { recursive: true });
    this._loadSync();
  }

  _runExclusive(fn) {
    const next = this._lockChain.then(() => fn());
    this._lockChain = next.catch(() => {});
    return next;
  }

  _recomputeEtag() {
    const payload = JSON.stringify(
      this.items.map((it) => [it.id, it.type, it.file, it.poster, it.w, it.h, it.focus.x, it.focus.y, it.order])
    );
    const digest = crypto.createHash('sha1').update(payload).digest('hex').slice(0, 16);
    this.etag = `W/"gal-${digest}"`;
  }

  _normalizeOrderInPlace() {
    this.items.sort((a, b) => a.order - b.order || a.addedAt - b.addedAt);
    this.items.forEach((it, idx) => {
      it.order = idx;
    });
  }

  _loadSync() {
    const { data, recoveredFromBackup } = safeReadJson(this.indexPath);
    if (data && Array.isArray(data.items)) {
      this.items = data.items
        .map((raw, idx) => normalizeItem(raw, idx))
        .filter(Boolean);
      this._normalizeOrderInPlace();
      this.updatedAt = Number(data.updatedAt) || Date.now();
      if (recoveredFromBackup) {
        try {
          this._saveSync();
        } catch (_) {}
      }
    } else {
      this.items = [];
      this.updatedAt = Date.now();
    }
    this._recomputeEtag();
  }

  _saveSync() {
    this._normalizeOrderInPlace();
    this.updatedAt = Date.now();
    atomicWriteJson(this.indexPath, {
      version: 1,
      updatedAt: this.updatedAt,
      items: this.items,
    });
    this._recomputeEtag();
  }

  flush() {
    if (fs.existsSync(this.indexPath) || this.items.length > 0) {
      try {
        this._saveSync();
      } catch (_) {}
    }
  }

  _appendAudit(entry) {
    try {
      fs.mkdirSync(path.dirname(this.auditPath), { recursive: true });
      const clean = {
        at: Date.now(),
        actorId: String(entry.actorId || '').slice(0, 40),
        action: String(entry.action || '').slice(0, 32),
        itemId: entry.itemId ? String(entry.itemId).slice(0, 40) : null,
        itemType: entry.itemType ? String(entry.itemType).slice(0, 16) : null,
        count: Number.isFinite(Number(entry.count)) ? Number(entry.count) : undefined,
      };
      fs.appendFileSync(this.auditPath, `${JSON.stringify(clean)}\n`, 'utf8');
    } catch (_) {}
  }

  pruneAuditLogs(nowTs = Date.now()) {
    if (!fs.existsSync(this.auditPath)) return 0;
    const cutoff = nowTs - galleryConfig.LIMITS.AUDIT_RETENTION_DAYS * DAY_MS;
    try {
      const raw = fs.readFileSync(this.auditPath, 'utf8');
      if (!raw.trim()) return 0;
      const lines = raw.split('\n').filter(Boolean);
      const kept = [];
      let removed = 0;
      for (const line of lines) {
        try {
          const parsed = JSON.parse(line);
          if (parsed && Number(parsed.at) >= cutoff) {
            kept.push(JSON.stringify(parsed));
          } else {
            removed += 1;
          }
        } catch (_) {
          removed += 1;
        }
      }
      if (removed > 0) {
        const tmp = `${this.auditPath}.tmp.${process.pid}.${Date.now()}`;
        fs.writeFileSync(tmp, kept.length > 0 ? `${kept.join('\n')}\n` : '', 'utf8');
        fs.renameSync(tmp, this.auditPath);
      }
      return removed;
    } catch (_) {
      return 0;
    }
  }

  getAuditLogs(limit = 30) {
    if (!fs.existsSync(this.auditPath)) return [];
    try {
      const raw = fs.readFileSync(this.auditPath, 'utf8');
      if (!raw.trim()) return [];
      const out = [];
      for (const line of raw.split('\n')) {
        const t = line.trim();
        if (!t) continue;
        try {
          out.push(JSON.parse(t));
        } catch (_) {}
      }
      return out.slice(-Math.max(1, limit)).reverse();
    } catch (_) {
      return [];
    }
  }

  getTotalBytes() {
    return this.items.reduce((acc, it) => acc + (Number(it.bytes) || 0) + (Number(it.posterBytes) || 0), 0);
  }

  getStats() {
    const totalBytes = this.getTotalBytes();
    const maxBytes = galleryConfig.LIMITS.TOTAL_QUOTA_BYTES;
    return {
      count: this.items.length,
      maxItems: galleryConfig.LIMITS.MAX_ITEMS,
      totalBytes,
      maxBytes,
      usagePercent: maxBytes > 0 ? Math.min(100, Math.round((totalBytes / maxBytes) * 1000) / 10) : 0,
      etag: this.etag,
      updatedAt: this.updatedAt,
    };
  }

  /**
   * Halka açık liste: YALNIZCA güvenli görüntüleme alanları döner (ekleyen ID, boyut vb. DÖNMEZ).
   */
  getPublicList() {
    return this.items.map((it) => ({
      id: it.id,
      type: it.type,
      src: `/anilar/dosya/${it.file}`,
      poster: it.poster ? `/anilar/dosya/${it.poster}` : null,
      w: it.w,
      h: it.h,
      focus: { x: it.focus.x, y: it.focus.y },
    }));
  }

  getAdminList() {
    const stats = this.getStats();
    return {
      items: this.items.map((it) => ({
        id: it.id,
        type: it.type,
        src: `/anilar/dosya/${it.file}`,
        poster: it.poster ? `/anilar/dosya/${it.poster}` : null,
        posterUrl: it.poster ? `/anilar/dosya/${it.poster}` : null,
        w: it.w,
        h: it.h,
        durationMs: it.durationMs,
        bytes: it.bytes + (it.posterBytes || 0),
        focus: { x: it.focus.x, y: it.focus.y },
        order: it.order,
        addedBy: it.addedBy,
        addedAt: it.addedAt,
      })),
      stats,
      count: stats.count,
      maxItems: stats.maxItems,
      totalBytes: stats.totalBytes,
      maxBytes: stats.maxBytes,
    };
  }

  resolveSafeFilePath(filename) {
    if (typeof filename !== 'string' || !galleryConfig.FILENAME_REGEX.test(filename)) {
      return null;
    }
    const baseDirResolved = path.resolve(this.filesDir);
    const fullPath = path.resolve(baseDirResolved, filename);
    if (!fullPath.startsWith(baseDirResolved + path.sep)) {
      return null;
    }
    if (!fs.existsSync(fullPath)) {
      return null;
    }
    return fullPath;
  }

  /**
   * Atomik ve kilitli (yarış koşuluna kapalı) medya ekleme işlemi.
   * Hata oluşursa yarım yazılmış dosyalar diskten temizlenir.
   */
  async addItem({ media, poster = null, focus = null, actorId = '' }) {
    return this._runExclusive(async () => {
      if (this.items.length >= galleryConfig.LIMITS.MAX_ITEMS) {
        return {
          ok: false,
          code: 'MAX_ITEMS_REACHED',
          error: `En fazla ${galleryConfig.LIMITS.MAX_ITEMS} anı eklenebilir.`,
        };
      }

      if (!media || !media.ok || !Buffer.isBuffer(media.buffer)) {
        return { ok: false, code: 'INVALID_MEDIA', error: 'Geçersiz medya dosyası.' };
      }

      if (media.type === 'video' && (!poster || !poster.ok || !Buffer.isBuffer(poster.buffer))) {
        return {
          ok: false,
          code: 'POSTER_REQUIRED',
          error: 'Videolar için kapak (poster) görseli zorunludur.',
        };
      }

      const incomingBytes = media.bytes + (poster ? poster.bytes : 0);
      if (this.getTotalBytes() + incomingBytes > galleryConfig.LIMITS.TOTAL_QUOTA_BYTES) {
        return {
          ok: false,
          code: 'QUOTA_EXCEEDED',
          error: 'Anılarımız toplam 400 MB depolama kotası doldu.',
        };
      }

      const diskCheck = checkVolumeDiskSpace(
        this.filesDir,
        incomingBytes,
        galleryConfig.LIMITS.DISK_USAGE_THRESHOLD
      );
      if (!diskCheck.ok) {
        return {
          ok: false,
          code: 'DISK_FULL',
          error: diskCheck.error || 'Sunucu disk alanı doluluk sınırına (%90) ulaştı.',
        };
      }

      const writtenPaths = [];
      try {
        const mediaPath = path.join(this.filesDir, media.storedName);
        atomicWriteBuffer(mediaPath, media.buffer);
        writtenPaths.push(mediaPath);

        let posterName = null;
        let posterBytes = 0;
        if (poster && poster.buffer) {
          const posterPath = path.join(this.filesDir, poster.storedName);
          atomicWriteBuffer(posterPath, poster.buffer);
          writtenPaths.push(posterPath);
          posterName = poster.storedName;
          posterBytes = poster.bytes;
        }

        const item = {
          id: crypto.randomBytes(12).toString('hex'),
          type: media.type,
          file: media.storedName,
          poster: posterName,
          w: media.w,
          h: media.h,
          durationMs: media.type === 'video' ? media.durationMs : null,
          bytes: media.bytes,
          posterBytes,
          focus: galleryConfig.clampFocus(focus),
          order: this.items.length,
          addedBy: String(actorId || '').slice(0, 40),
          addedAt: Date.now(),
        };

        this.items.push(item);
        this._saveSync();
        this._appendAudit({
          actorId,
          action: 'add',
          itemId: item.id,
          itemType: item.type,
        });
        this.pruneAuditLogs();

        return {
          ok: true,
          item: {
            ...item,
            src: `/anilar/dosya/${item.file}`,
            posterUrl: item.poster ? `/anilar/dosya/${item.poster}` : null,
          },
          stats: this.getStats(),
        };
      } catch (err) {
        for (const p of writtenPaths) {
          safeUnlink(p);
        }
        throw err;
      }
    });
  }

  async deleteItem(itemId, { actorId = '' } = {}) {
    return this._runExclusive(async () => {
      const idx = this.items.findIndex((it) => it.id === itemId);
      if (idx === -1) {
        return { ok: false, code: 'NOT_FOUND', error: 'Anı bulunamadı.' };
      }
      const [removed] = this.items.splice(idx, 1);
      this._saveSync();

      safeUnlink(path.join(this.filesDir, removed.file));
      if (removed.poster) {
        safeUnlink(path.join(this.filesDir, removed.poster));
      }

      this._appendAudit({
        actorId,
        action: 'delete',
        itemId: removed.id,
        itemType: removed.type,
      });

      return { ok: true, id: removed.id, stats: this.getStats() };
    });
  }

  async reorderItems(orderedIds, { actorId = '' } = {}) {
    return this._runExclusive(async () => {
      if (!Array.isArray(orderedIds) || orderedIds.length !== this.items.length) {
        return { ok: false, code: 'INVALID_ORDER', error: 'Sıralama listesi mevcut öğelerle uyuşmuyor.' };
      }
      const byId = new Map(this.items.map((it) => [it.id, it]));
      const seen = new Set();
      const nextItems = [];
      for (const rawId of orderedIds) {
        const id = String(rawId || '').trim();
        if (!byId.has(id) || seen.has(id)) {
          return { ok: false, code: 'INVALID_ORDER', error: 'Sıralama listesi geçersiz.' };
        }
        seen.add(id);
        nextItems.push(byId.get(id));
      }
      nextItems.forEach((it, idx) => {
        it.order = idx;
      });
      this.items = nextItems;
      this._saveSync();
      this._appendAudit({
        actorId,
        action: 'reorder',
        count: this.items.length,
      });
      return { ok: true, stats: this.getStats() };
    });
  }

  async updateFocus(itemId, focus, { actorId = '' } = {}) {
    return this._runExclusive(async () => {
      const target = this.items.find((it) => it.id === itemId);
      if (!target) {
        return { ok: false, code: 'NOT_FOUND', error: 'Anı bulunamadı.' };
      }
      target.focus = galleryConfig.clampFocus(focus);
      this._saveSync();
      this._appendAudit({
        actorId,
        action: 'focus',
        itemId: target.id,
        itemType: target.type,
      });
      return { ok: true, item: { id: target.id, focus: target.focus }, stats: this.getStats() };
    });
  }
}

let defaultStore = null;

function getGalleryStore() {
  if (!defaultStore) {
    defaultStore = new GalleryStore();
  }
  return defaultStore;
}

function setDefaultGalleryStore(storeInstance) {
  defaultStore = storeInstance || null;
}

module.exports = {
  GalleryStore,
  resolveDefaultGalleryDir,
  getGalleryStore,
  setDefaultGalleryStore,
};
