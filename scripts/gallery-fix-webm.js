#!/usr/bin/env node
/**
 * ==============================================================================
 * 🛠️ PIYADE WORLD — MEVCUT WEBM ANILARINI ONARMA BETİĞİ (scripts/gallery-fix-webm.js)
 * ==============================================================================
 * - Yüklü galeri klasöründeki (.webm) dosyalarını tarar.
 * - Duration / Cues / Segment boyutu eksik olanların önce yedek kopyasını alır,
 *   ardından dosya adını DEĞİŞTİRMEDEN atomik (tmp + rename) olarak yamalar ve
 *   index.json dosya boyutu/süresini günceller.
 *
 * Kullanım:
 *   node scripts/gallery-fix-webm.js [galleryKlasoru]
 * ==============================================================================
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const { resolveDefaultGalleryDir } = require('../services/galleryStore');
const { inspectWebmBuffer } = require('./gallery-audit');
const { patchWebmDuration } = require('../public/js/webm-duration-fix');

function atomicWriteFile(targetPath, buf) {
  const tmpPath = `${targetPath}.tmp.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}`;
  fs.writeFileSync(tmpPath, buf);
  fs.renameSync(tmpPath, targetPath);
}

function fixWebmDirectory(galleryDir) {
  const filesDir = path.join(galleryDir, 'files');
  const indexPath = path.join(galleryDir, 'index.json');
  const summary = {
    galleryDir,
    scanned: 0,
    fixed: 0,
    skipped: 0,
    failed: 0,
    backupDir: null,
    details: [],
  };

  if (!fs.existsSync(filesDir)) {
    return summary;
  }

  let indexObj = null;
  if (fs.existsSync(indexPath)) {
    try {
      indexObj = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
    } catch (_) {
      indexObj = null;
    }
  }
  const indexByFile = new Map();
  if (indexObj && Array.isArray(indexObj.items)) {
    for (const it of indexObj.items) {
      if (it && it.file) indexByFile.set(it.file, it);
    }
  }

  const webmFiles = fs
    .readdirSync(filesDir)
    .filter((f) => f.toLowerCase().endsWith('.webm'))
    .sort();

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  let indexDirty = false;

  for (const filename of webmFiles) {
    summary.scanned += 1;
    const fullPath = path.join(filesDir, filename);
    try {
      const rawBuf = fs.readFileSync(fullPath);
      const before = inspectWebmBuffer(rawBuf);
      if (before.issues.length === 0) {
        summary.skipped += 1;
        summary.details.push({ file: filename, status: 'skipped', reason: 'SORUN_YOK' });
        continue;
      }

      const itemMeta = indexByFile.get(filename);
      const hintMs = itemMeta && Number.isFinite(Number(itemMeta.durationMs)) && Number(itemMeta.durationMs) > 0
        ? Number(itemMeta.durationMs)
        : null;

      const patched = patchWebmDuration(rawBuf, hintMs);
      if (!patched.patched) {
        summary.skipped += 1;
        summary.details.push({ file: filename, status: 'skipped', reason: patched.reason || 'NO_CHANGE' });
        continue;
      }

      const patchedBuf = Buffer.from(patched.buffer);
      const after = inspectWebmBuffer(patchedBuf);
      if (!after.hasDuration) {
        summary.failed += 1;
        summary.details.push({ file: filename, status: 'failed', reason: 'POST_CHECK_FAILED' });
        continue;
      }

      if (!summary.backupDir) {
        summary.backupDir = path.join(galleryDir, 'backups', `webm-fix-${stamp}`);
        fs.mkdirSync(summary.backupDir, { recursive: true });
      }
      fs.copyFileSync(fullPath, path.join(summary.backupDir, filename));
      atomicWriteFile(fullPath, patchedBuf);

      if (itemMeta) {
        itemMeta.bytes = patchedBuf.length;
        if (patched.durationMs) itemMeta.durationMs = patched.durationMs;
        indexDirty = true;
      }

      summary.fixed += 1;
      summary.details.push({
        file: filename,
        status: 'fixed',
        beforeIssues: before.issues,
        afterIssues: after.issues,
        durationMs: patched.durationMs,
        cuesCount: patched.cuesCount,
      });
    } catch (err) {
      summary.failed += 1;
      summary.details.push({ file: filename, status: 'failed', error: err.message });
    }
  }

  if (indexDirty && indexObj) {
    if (fs.existsSync(indexPath)) {
      try {
        fs.copyFileSync(indexPath, `${indexPath}.bak`);
      } catch (_) {}
    }
    indexObj.updatedAt = Date.now();
    atomicWriteFile(indexPath, Buffer.from(JSON.stringify(indexObj, null, 2), 'utf8'));
  }

  return summary;
}

if (require.main === module) {
  const targetArg = process.argv[2];
  const targetDir = targetArg ? path.resolve(targetArg) : resolveDefaultGalleryDir();
  const res = fixWebmDirectory(targetDir);
  console.log(`WebM Onarım Özeti (${res.galleryDir}): taranan=${res.scanned}, onarılan=${res.fixed}, atlanan=${res.skipped}, hatalı=${res.failed}`);
  if (res.backupDir) console.log(`Yedek klasörü: ${res.backupDir}`);
  for (const d of res.details) {
    console.log(` - ${d.file}: ${d.status} ${d.durationMs ? `(${d.durationMs}ms, cues=${d.cuesCount})` : d.reason || d.error || ''}`);
  }
}

module.exports = {
  fixWebmDirectory,
};
