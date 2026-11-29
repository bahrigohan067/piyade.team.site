/**
 * ==============================================================================
 * 📸 PIYADE WORLD — ANILARIMIZ HALKA AÇIK ROTALAR (/anilar)
 * ==============================================================================
 * - GET /anilar/api/liste  : Yalnızca güvenli görüntüleme alanları (ETag / 304, 60 sn önbellek)
 * - GET /anilar/dosya/:ad  : Katı regex + yol gezinmesi engeli + nosniff + immutable + HTTP Range
 * ==============================================================================
 */

const fs = require('fs');
const path = require('path');
const express = require('express');
const router = express.Router();

const galleryConfig = require('../config/gallery.config');
const { getGalleryStore } = require('../services/galleryStore');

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
 * GET /anilar/dosya/:ad
 * Ad yalnızca ^[a-f0-9]{32}\.(webp|jpg|png|mp4|webm)$ olabilir; aksi her şey 404.
 */
router.get('/dosya/:ad', (req, res) => {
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
  res.setHeader('Content-Type', mimeType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.setHeader('Accept-Ranges', 'bytes');

  const rangeHeader = req.headers.range;
  if (rangeHeader && typeof rangeHeader === 'string' && rangeHeader.startsWith('bytes=')) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
    if (!match) {
      res.setHeader('Content-Range', `bytes */${totalSize}`);
      return res.status(416).end();
    }

    let start;
    let end;
    if (match[1] === '' && match[2] !== '') {
      // suffix-byte-range-spec: bytes=-500
      const suffixLen = Number.parseInt(match[2], 10);
      if (!Number.isFinite(suffixLen) || suffixLen <= 0) {
        res.setHeader('Content-Range', `bytes */${totalSize}`);
        return res.status(416).end();
      }
      start = Math.max(0, totalSize - suffixLen);
      end = totalSize - 1;
    } else {
      start = match[1] === '' ? 0 : Number.parseInt(match[1], 10);
      end = match[2] === '' ? totalSize - 1 : Number.parseInt(match[2], 10);
    }

    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end >= totalSize || start > end) {
      res.setHeader('Content-Range', `bytes */${totalSize}`);
      return res.status(416).end();
    }

    const chunkSize = end - start + 1;
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
    res.setHeader('Content-Length', String(chunkSize));

    const stream = fs.createReadStream(fullPath, { start, end });
    stream.on('error', () => {
      if (!res.headersSent) res.status(500).end();
      else res.end();
    });
    return stream.pipe(res);
  }

  res.setHeader('Content-Length', String(totalSize));
  const stream = fs.createReadStream(fullPath);
  stream.on('error', () => {
    if (!res.headersSent) res.status(500).end();
    else res.end();
  });
  return stream.pipe(res);
});

module.exports = router;
