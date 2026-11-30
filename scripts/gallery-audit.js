#!/usr/bin/env node
/**
 * ==============================================================================
 * 🔍 PIYADE WORLD — ANILARIMIZ VİDEO DENETİM ARACI (scripts/gallery-audit.js)
 * ==============================================================================
 * Yüklü (veya verilen klasördeki) tüm galeri MP4 / WebM dosyalarını ikili düzeyde tarar:
 * - Kap türü (mp4 / webm)
 * - MP4: moov kutusu mdat'tan önce mi (faststart), parçalı (fragmented / mvex) mı, süre
 * - WebM: EBML Info/Duration var mı, Cues (atlama tablosu) var mı, süre
 * - Dosya boyutu ve olası sorun bayrakları
 *
 * Kullanım:
 *   node scripts/gallery-audit.js [galleryKlasoru]
 * ==============================================================================
 */

const fs = require('fs');
const path = require('path');

const { resolveDefaultGalleryDir } = require('../services/galleryStore');
const { parseMp4DurationMs, parseWebmDurationMs, detectGalleryMagic } = require('../utils/galleryValidator');

/**
 * MP4 top-level atomlarını tarayarak moov/mdat sırası (faststart) ve mvex (fragmented) durumunu çıkarır.
 */
function inspectMp4Buffer(buffer) {
  const atoms = [];
  let offset = 0;
  let moovOffset = -1;
  let mdatOffset = -1;
  let moovSize = 0;
  let fragmented = false;

  while (offset + 8 <= buffer.length) {
    let size = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    let headerLen = 8;

    if (size === 1) {
      if (offset + 16 > buffer.length) break;
      const big = buffer.readBigUInt64BE(offset + 8);
      size = Number(big);
      headerLen = 16;
    } else if (size === 0) {
      size = buffer.length - offset;
    }

    if (!Number.isFinite(size) || size < headerLen || offset + size > buffer.length) {
      break;
    }

    atoms.push({ type, offset, size });
    if (type === 'moov' && moovOffset === -1) {
      moovOffset = offset;
      moovSize = size;
      // moov içinde mvex (Movie Extends) veya dosya içinde moof varsa fragmented MP4
      let inner = offset + headerLen;
      const moovEnd = offset + size;
      while (inner + 8 <= moovEnd) {
        let cSize = buffer.readUInt32BE(inner);
        const cType = buffer.toString('ascii', inner + 4, inner + 8);
        if (cSize === 0) cSize = moovEnd - inner;
        if (cSize < 8 || inner + cSize > moovEnd) break;
        if (cType === 'mvex') fragmented = true;
        inner += cSize;
      }
    }
    if (type === 'mdat' && mdatOffset === -1) {
      mdatOffset = offset;
    }
    if (type === 'moof') {
      fragmented = true;
    }
    offset += size;
  }

  const durationMs = parseMp4DurationMs(buffer);
  const hasMoov = moovOffset !== -1;
  const hasMdat = mdatOffset !== -1;
  const faststart = hasMoov && (!hasMdat || moovOffset < mdatOffset);

  const issues = [];
  if (!hasMoov) issues.push('MISSING_MOOV');
  if (hasMoov && hasMdat && moovOffset > mdatOffset) issues.push('MOOV_AT_END');
  if (fragmented) issues.push('FRAGMENTED_MP4');
  if (durationMs === null) issues.push('MISSING_DURATION');

  return {
    container: 'mp4',
    bytes: buffer.length,
    durationMs,
    hasMoov,
    moovOffset,
    moovSize,
    mdatOffset,
    faststart,
    fragmented,
    atoms: atoms.map((a) => a.type),
    issues,
  };
}

/**
 * EBML VINT okuyucu (ID veya Boyut).
 */
function readEbmlVint(buffer, offset, keepMarker) {
  if (offset >= buffer.length) return null;
  const first = buffer[offset];
  if (first === 0) return null;
  let mask = 0x80;
  let length = 1;
  while (length <= 8 && (first & mask) === 0) {
    mask >>= 1;
    length += 1;
  }
  if (length > 8 || offset + length > buffer.length) return null;

  let value = keepMarker ? first : first & ~mask;
  let allOnes = (first & ~mask) === (mask - 1);
  for (let i = 1; i < length; i += 1) {
    const b = buffer[offset + i];
    value = value * 256 + b;
    if (b !== 0xff) allOnes = false;
  }
  if (!keepMarker && allOnes) {
    return { value: -1, length, unknown: true };
  }
  return { value, length, unknown: false };
}

/**
 * WebM/Matroska üst düzey Segment öğelerini tarayarak Duration, Cues ve Cluster bilgilerini çıkarır.
 */
function inspectWebmBuffer(buffer) {
  let hasSegment = false;
  let hasInfo = false;
  let hasCues = false;
  let hasSeekHead = false;
  let clusterCount = 0;
  let maxClusterTimecode = -1;
  let timecodeScale = 1_000_000;
  let unknownSegmentSize = false;
  let infoHasDuration = false;

  const durationMs = parseWebmDurationMs(buffer);

  try {
    let offset = 0;
    while (offset < buffer.length) {
      const id = readEbmlVint(buffer, offset, true);
      if (!id) break;
      offset += id.length;
      const sz = readEbmlVint(buffer, offset, false);
      if (!sz) break;
      offset += sz.length;

      if (id.value === 0x18538067) {
        hasSegment = true;
        unknownSegmentSize = Boolean(sz.unknown);
        const segEnd = sz.value >= 0 ? Math.min(buffer.length, offset + sz.value) : buffer.length;
        let inner = offset;
        while (inner < segEnd) {
          const cid = readEbmlVint(buffer, inner, true);
          if (!cid) break;
          inner += cid.length;
          const csz = readEbmlVint(buffer, inner, false);
          if (!csz) break;
          inner += csz.length;

          const childEnd = csz.value >= 0 ? Math.min(segEnd, inner + csz.value) : segEnd;

          if (cid.value === 0x114d9b74) {
            hasSeekHead = true;
          } else if (cid.value === 0x1549a966) {
            hasInfo = true;
            // Info içinde TimecodeScale & Duration tara
            let p = inner;
            while (p < childEnd) {
              const iid = readEbmlVint(buffer, p, true);
              if (!iid) break;
              p += iid.length;
              const isz = readEbmlVint(buffer, p, false);
              if (!isz || isz.value < 0) break;
              p += isz.length;
              if (p + isz.value > childEnd) break;
              if (iid.value === 0x2ad7b1 && isz.value >= 1 && isz.value <= 8) {
                let val = 0;
                for (let k = 0; k < isz.value; k += 1) val = val * 256 + buffer[p + k];
                if (val > 0) timecodeScale = val;
              } else if (iid.value === 0x4489) {
                infoHasDuration = true;
              }
              p += isz.value;
            }
          } else if (cid.value === 0x1c53bb6b) {
            hasCues = true;
          } else if (cid.value === 0x1f43b675) {
            clusterCount += 1;
            // Cluster'ın ilk elemanı genellikle Timecode (0xE7)
            let cp = inner;
            const scanLimit = Math.min(childEnd, inner + 32);
            while (cp < scanLimit) {
              const subId = readEbmlVint(buffer, cp, true);
              if (!subId) break;
              cp += subId.length;
              const subSz = readEbmlVint(buffer, cp, false);
              if (!subSz || subSz.value < 0) break;
              cp += subSz.length;
              if (cp + subSz.value > childEnd) break;
              if (subId.value === 0xe7 && subSz.value >= 1 && subSz.value <= 8) {
                let tc = 0;
                for (let k = 0; k < subSz.value; k += 1) tc = tc * 256 + buffer[cp + k];
                if (tc > maxClusterTimecode) maxClusterTimecode = tc;
                break;
              }
              cp += subSz.value;
            }
            if (csz.value < 0) {
              // Bilinmeyen boyutlu Cluster (MediaRecorder akışı): bir sonraki Cluster/Cues ID'sini ara
              let nextPos = inner;
              let foundNext = false;
              for (let s = inner + 1; s + 4 <= segEnd; s += 1) {
                if (
                  (buffer[s] === 0x1f && buffer[s + 1] === 0x43 && buffer[s + 2] === 0xb6 && buffer[s + 3] === 0x75) ||
                  (buffer[s] === 0x1c && buffer[s + 1] === 0x53 && buffer[s + 2] === 0xbb && buffer[s + 3] === 0x6b)
                ) {
                  nextPos = s;
                  foundNext = true;
                  break;
                }
              }
              if (!foundNext) break;
              inner = nextPos;
              continue;
            }
          }

          if (csz.value < 0) break;
          inner = childEnd;
        }
        break;
      }

      if (sz.value < 0) break;
      offset += sz.value;
    }
  } catch (_) {}

  const issues = [];
  if (!hasSegment) issues.push('MISSING_SEGMENT');
  if (!hasInfo) issues.push('MISSING_INFO');
  if (!infoHasDuration || durationMs === null) issues.push('MISSING_DURATION');
  if (!hasCues) issues.push('MISSING_CUES');
  if (unknownSegmentSize) issues.push('UNKNOWN_SEGMENT_SIZE');

  return {
    container: 'webm',
    bytes: buffer.length,
    durationMs,
    hasSegment,
    hasInfo,
    hasDuration: infoHasDuration && durationMs !== null,
    hasCues,
    hasSeekHead,
    clusterCount,
    maxClusterTimecodeMs: maxClusterTimecode >= 0 ? Math.round((maxClusterTimecode * timecodeScale) / 1_000_000) : null,
    unknownSegmentSize,
    issues,
  };
}

function inspectVideoFile(filePath) {
  const buf = fs.readFileSync(filePath);
  const detected = detectGalleryMagic(buf);
  const ext = path.extname(filePath).slice(1).toLowerCase();
  const base = {
    file: path.basename(filePath),
    ext,
    detectedMagic: detected,
  };
  if (detected === 'mp4') {
    return { ...base, ...inspectMp4Buffer(buf) };
  }
  if (detected === 'webm') {
    return { ...base, ...inspectWebmBuffer(buf) };
  }
  return {
    ...base,
    container: detected || 'unknown',
    bytes: buf.length,
    durationMs: null,
    issues: ['NOT_A_VIDEO'],
  };
}

function auditGalleryDirectory(galleryDir) {
  const filesDir = path.join(galleryDir, 'files');
  const results = [];
  if (!fs.existsSync(filesDir)) {
    return { galleryDir, filesDir, exists: false, totalVideos: 0, problematicCount: 0, results };
  }

  const entries = fs.readdirSync(filesDir).sort();
  for (const name of entries) {
    const ext = path.extname(name).slice(1).toLowerCase();
    if (ext !== 'mp4' && ext !== 'webm') continue;
    const full = path.join(filesDir, name);
    try {
      if (!fs.statSync(full).isFile()) continue;
      results.push(inspectVideoFile(full));
    } catch (err) {
      results.push({ file: name, ext, error: err.message, issues: ['READ_ERROR'] });
    }
  }

  const problematicCount = results.filter((r) => Array.isArray(r.issues) && r.issues.length > 0).length;
  return {
    galleryDir,
    filesDir,
    exists: true,
    totalVideos: results.length,
    problematicCount,
    results,
  };
}

function formatAuditReport(report) {
  const lines = [];
  lines.push(`=== GALLERY VIDEO AUDIT: ${report.galleryDir} ===`);
  if (!report.exists) {
    lines.push('Klasör bulunamadı (henüz yüklenmiş dosya yok).');
    return lines.join('\n');
  }
  if (report.totalVideos === 0) {
    lines.push('Yüklü video dosyası yok (sorun yok).');
    return lines.join('\n');
  }
  lines.push(`Toplam video: ${report.totalVideos} | Sorunlu: ${report.problematicCount}`);
  lines.push('Dosya | Kap | Boyut | Süre | Detay | Sorunlar');
  lines.push('---|---|---|---|---|---');
  for (const r of report.results) {
    const kb = `${Math.round((r.bytes || 0) / 1024)} KB`;
    const dur = r.durationMs !== null && r.durationMs !== undefined ? `${(r.durationMs / 1000).toFixed(2)}s` : 'YOK';
    let detail = '';
    if (r.container === 'mp4') {
      detail = `faststart=${r.faststart ? 'evet' : 'hayır'}, fragmented=${r.fragmented ? 'evet' : 'hayır'}`;
    } else if (r.container === 'webm') {
      detail = `Duration=${r.hasDuration ? 'var' : 'YOK'}, Cues=${r.hasCues ? 'var' : 'YOK'}, clusters=${r.clusterCount}`;
    }
    const iss = r.issues && r.issues.length > 0 ? r.issues.join(', ') : 'SORUN YOK';
    lines.push(`${r.file} | ${r.container} | ${kb} | ${dur} | ${detail} | ${iss}`);
  }
  return lines.join('\n');
}

if (require.main === module) {
  const targetArg = process.argv[2];
  const targetDir = targetArg ? path.resolve(targetArg) : resolveDefaultGalleryDir();
  const report = auditGalleryDirectory(targetDir);
  console.log(formatAuditReport(report));
}

module.exports = {
  inspectMp4Buffer,
  inspectWebmBuffer,
  inspectVideoFile,
  auditGalleryDirectory,
  formatAuditReport,
};
