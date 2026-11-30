/**
 * ==============================================================================
 * 📸 PIYADE WORLD — ANILARIMIZ HALKA AÇIK ROTALAR (/anilar)
 * ==============================================================================
 * - GET /anilar/api/liste        : Yalnızca güvenli görüntüleme alanları (ETag / 304)
 * - GET/HEAD /anilar/dosya/:ad   : Katı regex + yol gezinmesi engeli + nosniff +
 *   immutable + ETag + Last-Modified + RFC 9110 uyumlu HTTP Range (206 / 416) + If-Range
 * ==============================================================================
 */

const fs = require('fs');
const path = require('path');
const express = require('express');
const router = express.Router();

const galleryConfig = require('../config/gallery.config');
const { getGalleryStore } = require('../services/galleryStore');

/**
 * RFC 9110 §14.1.2 uyumlu tek bayt aralığı ayrıştırıcısı.
 * - bytes=start-end  : end >= totalSize ise totalSize - 1'e kıstırılır (206).
 * - bytes=start-     : start >= totalSize ise 416, aksi halde [start, totalSize - 1].
 * - bytes=-suffix    : son suffix bayt (totalSize'dan büyükse [0, totalSize - 1]).
 * - Çoklu/hatalı/ters aralıklar geçersiz sayılır (416).
 */
function parseByteRange(rangeHeader, totalSize) {
  if (typeof rangeHeader !== 'string') return { kind: 'none' };
  const trimmed = rangeHeader.trim();
  if (!trimmed.toLowerCase().startsWith('bytes=')) return { kind: 'none' };

  if (!Number.isFinite(totalSize) || totalSize <= 0) {
    return { kind: 'unsatisfiable' };
  }

  const spec = trimmed.slice(6).trim();
  // Yalnızca tek aralık (video oynatıcılar tek aralık ister); virgüllü çoklu aralıkta ilk geçerliyi veya 416
  if (!spec || spec.includes(',')) {
    return { kind: 'unsatisfiable' };
  }

  const match = /^(\d*)-(\d*)$/.exec(spec);
  if (!match || (match[1] === '' && match[2] === '')) {
    return { kind: 'unsatisfiable' };
  }

  let start;
  let end;
  if (match[1] === '' && match[2] !== '') {
    // suffix-byte-range-spec: bytes=-500
    const suffixLen = Number.parseInt(match[2], 10);
    if (!Number.isFinite(suffixLen) || suffixLen <= 0) {
      return { kind: 'unsatisfiable' };
    }
    start = Math.max(0, totalSize - suffixLen);
    end = totalSize - 1;
  } else {
    start = Number.parseInt(match[1], 10);
    if (!Number.isFinite(start) || start < 0 || start >= totalSize) {
      return { kind: 'unsatisfiable' };
    }
    if (match[2] === '') {
      end = totalSize - 1;
    } else {
      const parsedEnd = Number.parseInt(match[2], 10);
      if (!Number.isFinite(parsedEnd) || parsedEnd < start) {
        return { kind: 'unsatisfiable' };
      }
      // RFC 9110 §14.1.2: last-pos >= totalSize ise totalSize - 1'e kıstır!
      end = Math.min(totalSize - 1, parsedEnd);
    }
  }

  return { kind: 'valid', start, end, length: end - start + 1 };
}

/**
 * RFC 9110 §13.1.5 If-Range doğrulaması (güçlü ETag veya Last-Modified HTTP tarihi).
 */
function matchesIfRange(ifRangeHeader, strongEtag, mtimeMs) {
  if (typeof ifRangeHeader !== 'string' || !ifRangeHeader.trim()) return true;
  const val = ifRangeHeader.trim();
  // Zayıf ETag (W/...) If-Range için RFC 9110'a göre ASLA eşleşmez
  if (val.startsWith('W/') || val.startsWith('w/')) return false;
  if (val.startsWith('"')) {
    return val === strongEtag;
  }
  const parsedDate = Date.parse(val);
  if (Number.isNaN(parsedDate)) return false;
  const mtimeSecMs = Math.floor(mtimeMs / 1000) * 1000;
  return parsedDate === mtimeSecMs;
}

function buildStrongFileEtag(stat) {
  const sizeHex = Number(stat.size || 0).toString(16);
  const mtimeHex = Math.floor(Number(stat.mtimeMs || 0)).toString(16);
  return `"gal-${sizeHex}-${mtimeHex}"`;
}

/**
 * GET /anilar/api/liste
 * İç alanlar (ekleyen kimlik, dosya boyutu, denetim bilgisi vb.) KESİNLİKLE dönmez.
 */
router.get('/api/liste', (req, res) => {
  const store = getGalleryStore();
  const etag = store.etag;

  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', `public, max-age=${galleryConfig.LIMITS.PUBLIC_LIST_CACHE_SEC}`);
  res.setHeader('ETag', etag);

  const clientEtag = req.headers['if-none-match'];
  if (typeof clientEtag === 'string' && clientEtag.trim() === etag) {
    return res.status(304).end();
  }

  return res.json({
    ok: true,
    items: store.getPublicList(),
  });
});

/**
 * GET / HEAD /anilar/dosya/:ad
 * Ad yalnızca ^[a-f0-9]{32}\.(webp|jpg|png|mp4|webm)$ olabilir; aksi her şey 404.
 */
function serveGalleryFile(req, res) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');

  const rawName = String(req.params.ad || '');
  if (!galleryConfig.FILENAME_REGEX.test(rawName)) {
    return res.status(404).end();
  }

  const store = getGalleryStore();
  const fullPath = store.resolveSafeFilePath(rawName);
  if (!fullPath) {
    return res.status(404).end();
  }

  const ext = path.extname(rawName).slice(1).toLowerCase();
  const mimeType = galleryConfig.MIME_BY_EXT[ext];
  if (!mimeType) {
    return res.status(404).end();
  }

  let stat;
  try {
    stat = fs.statSync(fullPath);
    if (!stat.isFile()) return res.status(404).end();
  } catch (_) {
    return res.status(404).end();
  }

  const totalSize = stat.size;
  const strongEtag = buildStrongFileEtag(stat);
  const lastModified = stat.mtime.toUTCString();
  const isHead = req.method === 'HEAD';

  res.setHeader('Content-Type', mimeType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('ETag', strongEtag);
  res.setHeader('Last-Modified', lastModified);

  const rangeHeader = req.headers.range;
  const ifNoneMatch = req.headers['if-none-match'];
  if (!rangeHeader && typeof ifNoneMatch === 'string' && ifNoneMatch.trim() === strongEtag) {
    return res.status(304).end();
  }

  // If-Range uyuşmazsa Range yoksayılır ve tam dosya (200) döner
  const allowRange = matchesIfRange(req.headers['if-range'], strongEtag, stat.mtimeMs);
  if (rangeHeader && allowRange) {
    const parsed = parseByteRange(rangeHeader, totalSize);
    if (parsed.kind === 'unsatisfiable') {
      res.setHeader('Content-Range', `bytes */${totalSize}`);
      return res.status(416).end();
    }
    if (parsed.kind === 'valid') {
      res.status(206);
      res.setHeader('Content-Range', `bytes ${parsed.start}-${parsed.end}/${totalSize}`);
      res.setHeader('Content-Length', String(parsed.length));
      if (isHead) {
        return res.end();
      }
      const stream = fs.createReadStream(fullPath, { start: parsed.start, end: parsed.end });
      stream.on('error', () => {
        if (!res.headersSent) res.status(500).end();
        else res.end();
      });
      return stream.pipe(res);
    }
  }

  res.status(200);
  res.setHeader('Content-Length', String(totalSize));
  if (isHead) {
    return res.end();
  }
  const stream = fs.createReadStream(fullPath);
  stream.on('error', () => {
    if (!res.headersSent) res.status(500).end();
    else res.end();
  });
  return stream.pipe(res);
}

router.head('/dosya/:ad', serveGalleryFile);
router.get('/dosya/:ad', serveGalleryFile);

router._helpers = {
  parseByteRange,
  matchesIfRange,
  buildStrongFileEtag,
};

module.exports = router;
