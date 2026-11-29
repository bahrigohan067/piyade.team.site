/**
 * ==============================================================================
 * 🛡️ PIYADE WORLD — ANILARIMIZ SUNUCU TARAFI MEDYA DOĞRULAYICI (galleryValidator.js)
 * ==============================================================================
 * - İstemci MIME/uzantısına ASLA güvenmez; gerçek bayt imzalarını (magic-byte) doğrular.
 * - Görsel boyutlarını (PNG / JPEG / WebP) doğrudan ikili başlıklardan okur (<= 4096px).
 * - JPEG dosyalarında APP1 (EXIF/GPS) ve APP13 segmentlerini bayt düzeyinde siler.
 * - MP4 (moov -> mvhd) ve WebM (EBML Segment -> Info -> TimecodeScale + Duration)
 *   süre ayrıştırıcılarıyla 10 sn + 500 ms toleransı aşan videoları sunucuda reddeder.
 * - SVG, GIF, HTML, PDF, EXE ve uzantı-içerik uyuşmazlıklarını kesinlikle reddeder.
 * ==============================================================================
 */

const crypto = require('crypto');
const galleryConfig = require('../config/gallery.config');
const { stripJpegMetadata } = require('./chatFileValidator');

const ALLOWED_IMAGE_EXTS = new Set(['webp', 'jpg', 'png']);
const ALLOWED_VIDEO_EXTS = new Set(['mp4', 'webm']);
const ALLOWED_ALL_EXTS = new Set(['webp', 'jpg', 'png', 'mp4', 'webm']);

function extractDeclaredExt(rawName) {
  if (typeof rawName !== 'string' || !rawName.trim()) return '';
  const base = rawName.replace(/\\/g, '/').split('/').pop() || '';
  const idx = base.lastIndexOf('.');
  if (idx <= 0 || idx === base.length - 1) return '';
  const raw = base.slice(idx + 1).toLowerCase().trim();
  if (raw === 'jpeg') return 'jpg';
  return raw;
}

/**
 * Magic-byte imzalarıyla gerçek medya biçimini tespit eder.
 * Yalnızca webp, jpg, png, mp4, webm döner; GIF/SVG/EXE/PDF vb. için null (veya forbidden) döner.
 */
function detectGalleryMagic(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 4) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png';
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpg';
  }

  // WEBP: RIFF....WEBP
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }

  // MP4: ISO BMFF ftyp kutusu (offset 4..7 === 'ftyp')
  if (buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    const boxSize = buffer.readUInt32BE(0);
    if (boxSize >= 12 && boxSize <= buffer.length + 1024) {
      return 'mp4';
    }
  }

  // WebM: EBML 1A 45 DF A3
  if (
    buffer[0] === 0x1a &&
    buffer[1] === 0x45 &&
    buffer[2] === 0xdf &&
    buffer[3] === 0xa3
  ) {
    return 'webm';
  }

  return null;
}

function hasForbiddenTextHeader(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) return false;
  const sample = buffer.subarray(0, Math.min(buffer.length, 512)).toString('utf8').toLowerCase();
  return (
    sample.includes('<svg') ||
    sample.includes('<!doctype svg') ||
    sample.includes('<!doctype html') ||
    sample.includes('<html') ||
    sample.includes('<script')
  );
}

/**
 * PNG, JPEG ve WebP (VP8 / VP8L / VP8X) ikili başlıklarından piksel genişlik ve yüksekliğini okur.
 */
function parseImageDimensions(buffer, ext) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;

  try {
    if (ext === 'png') {
      if (buffer.length < 24 || buffer.subarray(12, 16).toString('ascii') !== 'IHDR') return null;
      const w = buffer.readUInt32BE(16);
      const h = buffer.readUInt32BE(20);
      return w > 0 && h > 0 ? { w, h } : null;
    }

    if (ext === 'jpg') {
      let offset = 2;
      while (offset + 4 < buffer.length) {
        if (buffer[offset] !== 0xff) break;
        while (offset < buffer.length && buffer[offset] === 0xff) offset += 1;
        if (offset >= buffer.length) break;
        const marker = buffer[offset];
        offset += 1;
        if (marker === 0xd9 || marker === 0xda) break;
        if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
        if (offset + 2 > buffer.length) break;
        const segLen = buffer.readUInt16BE(offset);
        if (segLen < 2 || offset + segLen > buffer.length) break;
        // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
        const isSof =
          (marker >= 0xc0 && marker <= 0xc3) ||
          (marker >= 0xc5 && marker <= 0xc7) ||
          (marker >= 0xc9 && marker <= 0xcb) ||
          (marker >= 0xcd && marker <= 0xcf);
        if (isSof && segLen >= 7) {
          const h = buffer.readUInt16BE(offset + 3);
          const w = buffer.readUInt16BE(offset + 5);
          return w > 0 && h > 0 ? { w, h } : null;
        }
        offset += segLen;
      }
      return null;
    }

    if (ext === 'webp') {
      if (buffer.length < 30) return null;
      const chunk = buffer.subarray(12, 16).toString('ascii');
      if (chunk === 'VP8X') {
        const w = 1 + (buffer[24] | (buffer[25] << 8) | (buffer[26] << 16));
        const h = 1 + (buffer[27] | (buffer[28] << 8) | (buffer[29] << 16));
        return w > 0 && h > 0 ? { w, h } : null;
      }
      if (chunk === 'VP8 ') {
        // Keyframe başlangıç kodu: 9D 01 2A (offset 23..25)
        if (buffer.length >= 30 && buffer[23] === 0x9d && buffer[24] === 0x01 && buffer[25] === 0x2a) {
          const w = buffer.readUInt16LE(26) & 0x3fff;
          const h = buffer.readUInt16LE(28) & 0x3fff;
          return w > 0 && h > 0 ? { w, h } : null;
        }
      }
      if (chunk === 'VP8L') {
        if (buffer.length >= 25 && buffer[20] === 0x2f) {
          const b0 = buffer[21];
          const b1 = buffer[22];
          const b2 = buffer[23];
          const b3 = buffer[24];
          const w = 1 + (((b1 & 0x3f) << 8) | b0);
          const h = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
          return w > 0 && h > 0 ? { w, h } : null;
        }
      }
      return null;
    }
  } catch (_) {
    return null;
  }

  return null;
}

/**
 * MP4 ISO-BMFF kutu gezgini: moov -> mvhd (sürüm 0 veya 1) içinden süreyi milisaniye olarak çıkarır.
 * Okunamazsa null döner.
 */
function parseMp4DurationMs(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 16) return null;

  function scanBoxes(start, end, depth = 0) {
    if (depth > 4) return null;
    let offset = start;
    while (offset + 8 <= end) {
      let boxSize = buffer.readUInt32BE(offset);
      const boxType = buffer.subarray(offset + 4, offset + 8).toString('ascii');
      let headerLen = 8;

      if (boxSize === 1) {
        if (offset + 16 > end) break;
        const hi = buffer.readUInt32BE(offset + 8);
        const lo = buffer.readUInt32BE(offset + 12);
        boxSize = hi * 4294967296 + lo;
        headerLen = 16;
      } else if (boxSize === 0) {
        boxSize = end - offset;
      }

      if (boxSize < headerLen || offset + boxSize > end) break;
      const bodyStart = offset + headerLen;
      const bodyEnd = offset + boxSize;

      if (boxType === 'moov') {
        const inner = scanBoxes(bodyStart, bodyEnd, depth + 1);
        if (inner !== null) return inner;
      } else if (boxType === 'mvhd') {
        if (bodyStart + 20 <= bodyEnd) {
          const version = buffer[bodyStart];
          if (version === 0 && bodyStart + 20 <= bodyEnd) {
            const timescale = buffer.readUInt32BE(bodyStart + 12);
            const duration = buffer.readUInt32BE(bodyStart + 16);
            if (timescale > 0 && duration > 0 && duration !== 0xffffffff) {
              return Math.round((duration / timescale) * 1000);
            }
          } else if (version === 1 && bodyStart + 32 <= bodyEnd) {
            const timescale = buffer.readUInt32BE(bodyStart + 20);
            const durHi = buffer.readUInt32BE(bodyStart + 24);
            const durLo = buffer.readUInt32BE(bodyStart + 28);
            const duration = durHi * 4294967296 + durLo;
            if (timescale > 0 && Number.isFinite(duration) && duration > 0) {
              return Math.round((duration / timescale) * 1000);
            }
          }
        }
      }

      offset += boxSize;
    }
    return null;
  }

  try {
    return scanBoxes(0, buffer.length, 0);
  } catch (_) {
    return null;
  }
}

/**
 * EBML VINT okuyucu (WebM / Matroska kimlik ve boyut alanları için).
 */
function readEbmlVint(buffer, offset, keepMarker = false) {
  if (offset >= buffer.length) return null;
  const first = buffer[offset];
  if (first === 0) return null;
  let length = 1;
  let mask = 0x80;
  while (length <= 8 && (first & mask) === 0) {
    mask >>= 1;
    length += 1;
  }
  if (length > 8 || offset + length > buffer.length) return null;

  let value = keepMarker ? first : first & (mask - 1);
  let allOnes = !keepMarker && value === mask - 1;
  for (let i = 1; i < length; i += 1) {
    const b = buffer[offset + i];
    if (b !== 0xff) allOnes = false;
    value = value * 256 + b;
  }
  return {
    value: allOnes ? -1 : value, // -1: bilinmeyen (akış) boyutu
    length,
  };
}

/**
 * WebM (EBML) Segment -> Info -> TimecodeScale (0x2AD7B1) + Duration (0x4489) ayrıştırıcısı.
 * MediaRecorder akış çıktısında Duration öğesi bulunmayabilir; bu durumda null döner.
 */
function parseWebmDurationMs(buffer) {
  if (
    !Buffer.isBuffer(buffer) ||
    buffer.length < 16 ||
    buffer[0] !== 0x1a ||
    buffer[1] !== 0x45 ||
    buffer[2] !== 0xdf ||
    buffer[3] !== 0xa3
  ) {
    return null;
  }

  const MAX_SCAN = Math.min(buffer.length, 512 * 1024);

  function parseInfoBlock(start, end) {
    let offset = start;
    let timecodeScale = 1_000_000; // Matroska/WebM varsayılanı: 1.000.000 ns (1 ms)
    let rawDuration = null;

    while (offset < end) {
      const id = readEbmlVint(buffer, offset, true);
      if (!id) break;
      offset += id.length;
      const sz = readEbmlVint(buffer, offset, false);
      if (!sz || sz.value < 0) break;
      offset += sz.length;
      if (offset + sz.value > end) break;

      if (id.value === 0x2ad7b1 && sz.value >= 1 && sz.value <= 8) {
        let val = 0;
        for (let i = 0; i < sz.value; i += 1) {
          val = val * 256 + buffer[offset + i];
        }
        if (val > 0) timecodeScale = val;
      } else if (id.value === 0x4489) {
        if (sz.value === 4) {
          rawDuration = buffer.readFloatBE(offset);
        } else if (sz.value === 8) {
          rawDuration = buffer.readDoubleBE(offset);
        }
      }
      offset += sz.value;
    }

    if (rawDuration !== null && Number.isFinite(rawDuration) && rawDuration > 0) {
      const ms = (rawDuration * timecodeScale) / 1_000_000;
      return Number.isFinite(ms) && ms > 0 ? Math.round(ms) : null;
    }
    return null;
  }

  try {
    let offset = 0;
    while (offset < MAX_SCAN) {
      const id = readEbmlVint(buffer, offset, true);
      if (!id) break;
      offset += id.length;
      const sz = readEbmlVint(buffer, offset, false);
      if (!sz) break;
      offset += sz.length;

      // Segment (0x18538067): içine gir ve Info (0x1549A966) ara
      if (id.value === 0x18538067) {
        const segEnd = sz.value >= 0 ? Math.min(buffer.length, offset + sz.value) : MAX_SCAN;
        let inner = offset;
        while (inner < Math.min(segEnd, MAX_SCAN)) {
          const cid = readEbmlVint(buffer, inner, true);
          if (!cid) break;
          inner += cid.length;
          const csz = readEbmlVint(buffer, inner, false);
          if (!csz) break;
          inner += csz.length;

          if (cid.value === 0x1549a966) {
            const infoEnd = csz.value >= 0 ? Math.min(segEnd, inner + csz.value) : Math.min(segEnd, MAX_SCAN);
            return parseInfoBlock(inner, infoEnd);
          }
          if (csz.value < 0) break;
          inner += csz.value;
        }
        break;
      }

      if (sz.value < 0) break;
      offset += sz.value;
    }
  } catch (_) {
    return null;
  }
  return null;
}

function parseVideoDurationMs(buffer, ext) {
  if (ext === 'mp4') return parseMp4DurationMs(buffer);
  if (ext === 'webm') return parseWebmDurationMs(buffer);
  return null;
}

/**
 * Ana galeri dosyasını (görsel veya video) tüm sunucu güvenlik kurallarıyla doğrular.
 */
function validateGalleryMediaBuffer(buffer, originalName = '', meta = {}) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { ok: false, code: 'EMPTY_FILE', error: 'Boş dosya yüklenemez.' };
  }

  if (hasForbiddenTextHeader(buffer)) {
    return {
      ok: false,
      code: 'DISALLOWED_TYPE',
      error: 'Güvenlik nedeniyle SVG veya HTML dosyaları kabul edilmez.',
    };
  }

  const declaredExt = extractDeclaredExt(originalName);
  if (!declaredExt || !ALLOWED_ALL_EXTS.has(declaredExt)) {
    return {
      ok: false,
      code: 'DISALLOWED_TYPE',
      error: 'Desteklenmeyen dosya türü. Yalnızca WebP, JPG, PNG, MP4 veya WebM kabul edilir.',
    };
  }

  const detected = detectGalleryMagic(buffer);
  if (!detected) {
    return {
      ok: false,
      code: 'INVALID_MAGIC',
      error: 'Dosya bayt imzası doğrulanamadı veya izin verilmeyen bir format (ör. GIF/EXE/PDF).',
    };
  }

  if (detected !== declaredExt) {
    return {
      ok: false,
      code: 'EXT_CONTENT_MISMATCH',
      error: 'Dosya uzantısı ile gerçek dosya içeriği birbiriyle uyuşmuyor.',
    };
  }

  const isImage = ALLOWED_IMAGE_EXTS.has(detected);
  const isVideo = ALLOWED_VIDEO_EXTS.has(detected);
  const maxBytes = isImage ? galleryConfig.LIMITS.MAX_IMAGE_BYTES : galleryConfig.LIMITS.MAX_VIDEO_BYTES;

  if (buffer.length > maxBytes) {
    const mb = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;
    return {
      ok: false,
      code: 'FILE_TOO_LARGE',
      error: isImage
        ? `Görsel boyutu en fazla ${mb} MB olabilir.`
        : `Video boyutu en fazla ${mb} MB olabilir.`,
    };
  }

  let finalBuffer = buffer;
  let w = Number(meta && meta.w);
  let h = Number(meta && meta.h);
  let durationMs = null;

  if (isImage) {
    if (detected === 'jpg') {
      const stripped = stripJpegMetadata(buffer);
      if (!stripped.ok) {
        return { ok: false, code: 'CORRUPT_IMAGE', error: stripped.error || 'Bozuk JPEG dosyası.' };
      }
      finalBuffer = stripped.buffer;
    }

    const parsedDims = parseImageDimensions(finalBuffer, detected);
    if (!parsedDims) {
      return {
        ok: false,
        code: 'CORRUPT_IMAGE',
        error: 'Görsel boyutları okunamadı; dosya bozuk olabilir.',
      };
    }
    if (
      parsedDims.w > galleryConfig.LIMITS.MAX_IMAGE_DIM_PX ||
      parsedDims.h > galleryConfig.LIMITS.MAX_IMAGE_DIM_PX
    ) {
      return {
        ok: false,
        code: 'IMAGE_DIMENSIONS_TOO_LARGE',
        error: `Görsel en fazla ${galleryConfig.LIMITS.MAX_IMAGE_DIM_PX}×${galleryConfig.LIMITS.MAX_IMAGE_DIM_PX} piksel olabilir.`,
      };
    }
    w = parsedDims.w;
    h = parsedDims.h;
  } else if (isVideo) {
    const maxAllowedMs = galleryConfig.LIMITS.VIDEO_MAX_MS + galleryConfig.LIMITS.VIDEO_TOLERANCE_MS;
    const parsedDuration = parseVideoDurationMs(buffer, detected);
    if (parsedDuration !== null && parsedDuration > maxAllowedMs) {
      return {
        ok: false,
        code: 'VIDEO_TOO_LONG',
        error: 'Video süresi en fazla 10 saniye olabilir.',
      };
    }

    const clientDur = Number(meta && meta.durationMs);
    if (Number.isFinite(clientDur) && clientDur > maxAllowedMs) {
      return {
        ok: false,
        code: 'VIDEO_TOO_LONG',
        error: 'Video süresi en fazla 10 saniye olabilir.',
      };
    }
    durationMs =
      parsedDuration !== null
        ? parsedDuration
        : Number.isFinite(clientDur) && clientDur > 0
          ? Math.round(clientDur)
          : null;

    if (!Number.isFinite(w) || w <= 0 || w > galleryConfig.LIMITS.MAX_IMAGE_DIM_PX) {
      w = 1280;
    } else {
      w = Math.round(w);
    }
    if (!Number.isFinite(h) || h <= 0 || h > galleryConfig.LIMITS.MAX_IMAGE_DIM_PX) {
      h = 720;
    } else {
      h = Math.round(h);
    }
  }

  const fileId = crypto.randomBytes(16).toString('hex');
  const storedName = `${fileId}.${detected}`;

  return {
    ok: true,
    type: isVideo ? 'video' : 'image',
    ext: detected,
    mimeType: galleryConfig.MIME_BY_EXT[detected],
    storedName,
    buffer: finalBuffer,
    bytes: finalBuffer.length,
    w,
    h,
    durationMs,
  };
}

/**
 * Video için zorunlu poster görselini doğrular (WebP / JPG / PNG, <= 300 KB).
 */
function validateGalleryPosterBuffer(buffer, originalName = '') {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { ok: false, code: 'POSTER_REQUIRED', error: 'Videolar için kapak (poster) görseli zorunludur.' };
  }
  if (buffer.length > galleryConfig.LIMITS.MAX_POSTER_BYTES) {
    return {
      ok: false,
      code: 'POSTER_TOO_LARGE',
      error: 'Video kapak görseli en fazla 300 KB olabilir.',
    };
  }
  if (hasForbiddenTextHeader(buffer)) {
    return {
      ok: false,
      code: 'INVALID_POSTER',
      error: 'Geçersiz kapak görseli formatı.',
    };
  }

  const declaredExt = extractDeclaredExt(originalName);
  const detected = detectGalleryMagic(buffer);
  if (!detected || !ALLOWED_IMAGE_EXTS.has(detected)) {
    return {
      ok: false,
      code: 'INVALID_POSTER',
      error: 'Kapak görseli yalnızca WebP, JPG veya PNG olabilir.',
    };
  }
  if (declaredExt && declaredExt !== detected) {
    return {
      ok: false,
      code: 'EXT_CONTENT_MISMATCH',
      error: 'Kapak görseli uzantısı içeriğiyle uyuşmuyor.',
    };
  }

  let finalBuffer = buffer;
  if (detected === 'jpg') {
    const stripped = stripJpegMetadata(buffer);
    if (!stripped.ok) {
      return { ok: false, code: 'INVALID_POSTER', error: 'Kapak görseli bozuk.' };
    }
    finalBuffer = stripped.buffer;
  }

  const dims = parseImageDimensions(finalBuffer, detected);
  if (
    !dims ||
    dims.w > galleryConfig.LIMITS.MAX_IMAGE_DIM_PX ||
    dims.h > galleryConfig.LIMITS.MAX_IMAGE_DIM_PX
  ) {
    return { ok: false, code: 'INVALID_POSTER', error: 'Kapak görseli boyutları geçersiz.' };
  }

  const posterId = crypto.randomBytes(16).toString('hex');
  return {
    ok: true,
    ext: detected,
    mimeType: galleryConfig.MIME_BY_EXT[detected],
    storedName: `${posterId}.${detected}`,
    buffer: finalBuffer,
    bytes: finalBuffer.length,
    w: dims.w,
    h: dims.h,
  };
}

module.exports = {
  extractDeclaredExt,
  detectGalleryMagic,
  parseImageDimensions,
  parseMp4DurationMs,
  parseWebmDurationMs,
  parseVideoDurationMs,
  validateGalleryMediaBuffer,
  validateGalleryPosterBuffer,
};
