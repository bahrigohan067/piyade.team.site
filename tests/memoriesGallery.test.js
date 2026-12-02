const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const galleryConfig = require('../config/gallery.config');
const galleryValidator = require('../utils/galleryValidator');
const { setDiskCheckOverrideForTests } = require('../utils/chatFileValidator');
const {
  GalleryStore,
  setDefaultGalleryStore,
} = require('../services/galleryStore');
const galleryProcessor = require('../public/js/gallery-processor');
const memoriesBelt = require('../public/js/memories-belt');
const webmDurationFix = require('../public/js/webm-duration-fix');
const galleryAudit = require('../scripts/gallery-audit');
const galleryFixWebm = require('../scripts/gallery-fix-webm');
const galleryRoute = require('../routes/gallery');
const menuConfig = require('../config/menu.config');
const { ROLES } = require('../config/roles.config');
const botApiClient = require('../services/botApiClient');
const discordAuthService = require('../services/discordAuthService');
const { MemberStore, setDefaultMemberStore } = require('../services/memberStore');
const { createServerApp } = require('../server');

// ============================================================================
// SENTETİK MEDYA ÜRETİCİLERİ (Gerçek kişi fotoğrafı yok; saf ikili başlıklar)
// ============================================================================

function makeTempDir(prefix = 'piyade-gallery-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeMinimalPng(w = 640, h = 480) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrLen = Buffer.alloc(4);
  ihdrLen.writeUInt32BE(13, 0);
  const ihdrType = Buffer.from('IHDR', 'ascii');
  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(w, 0);
  ihdrData.writeUInt32BE(h, 4);
  ihdrData[8] = 8; // bit depth
  ihdrData[9] = 2; // color type RGB
  const ihdrCrc = Buffer.alloc(4);
  const iend = Buffer.from([0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
  return Buffer.concat([sig, ihdrLen, ihdrType, ihdrData, ihdrCrc, iend]);
}

function makeMinimalJpegWithExif(w = 800, h = 600) {
  const soi = Buffer.from([0xff, 0xd8]);
  // APP1 EXIF segmenti (sunucu tarafından otomatik temizlenmelidir!)
  const exifPayload = Buffer.from('Exif\0\0FAKE_GPS_CAMERA_SECRET_DATA', 'ascii');
  const app1Len = Buffer.alloc(2);
  app1Len.writeUInt16BE(exifPayload.length + 2, 0);
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1]), app1Len, exifPayload]);

  // SOF0 segmenti (genişlik & yükseklik)
  const sof0 = Buffer.alloc(19);
  sof0[0] = 0xff;
  sof0[1] = 0xc0;
  sof0.writeUInt16BE(17, 2);
  sof0[4] = 8;
  sof0.writeUInt16BE(h, 5);
  sof0.writeUInt16BE(w, 7);
  sof0[9] = 3;
  // SOS + veri + EOI
  const sos = Buffer.from([0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0xaa, 0xbb]);
  const eoi = Buffer.from([0xff, 0xd9]);
  return Buffer.concat([soi, app1, sof0, sos, eoi]);
}

function makeMinimalWebpVp8x(w = 1000, h = 620) {
  const header = Buffer.alloc(30);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(22, 4);
  header.write('WEBP', 8, 'ascii');
  header.write('VP8X', 12, 'ascii');
  header.writeUInt32LE(10, 16);
  // 24-bit width-1 @ 24, height-1 @ 27
  const wm1 = w - 1;
  const hm1 = h - 1;
  header[24] = wm1 & 0xff;
  header[25] = (wm1 >> 8) & 0xff;
  header[26] = (wm1 >> 16) & 0xff;
  header[27] = hm1 & 0xff;
  header[28] = (hm1 >> 8) & 0xff;
  header[29] = (hm1 >> 16) & 0xff;
  return header;
}

function makeSyntheticMp4(durationSec = 6.5, version = 0) {
  const ftyp = Buffer.alloc(20);
  ftyp.writeUInt32BE(20, 0);
  ftyp.write('ftyp', 4, 'ascii');
  ftyp.write('isom', 8, 'ascii');

  let mvhd;
  if (version === 0) {
    mvhd = Buffer.alloc(36);
    mvhd.writeUInt32BE(36, 0);
    mvhd.write('mvhd', 4, 'ascii');
    mvhd[8] = 0; // version 0
    mvhd.writeUInt32BE(1000, 20); // timescale = 1000
    mvhd.writeUInt32BE(Math.round(durationSec * 1000), 24); // duration
  } else {
    mvhd = Buffer.alloc(48);
    mvhd.writeUInt32BE(48, 0);
    mvhd.write('mvhd', 4, 'ascii');
    mvhd[8] = 1; // version 1 (64-bit)
    mvhd.writeUInt32BE(1000, 28); // timescale
    mvhd.writeBigUInt64BE(BigInt(Math.round(durationSec * 1000)), 32);
  }

  const moov = Buffer.alloc(8 + mvhd.length);
  moov.writeUInt32BE(moov.length, 0);
  moov.write('moov', 4, 'ascii');
  mvhd.copy(moov, 8);

  return Buffer.concat([ftyp, moov]);
}

function makeSyntheticWebm(durationSec = 8.0, includeDuration = true) {
  // EBML header: 1A 45 DF A3 + 1-byte vint size 0x84 + 4 zero bytes
  const ebml = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x84, 0x42, 0x86, 0x81, 0x01]);
  // TimecodeScale (2A D7 B1), size 3 (0x83), 1_000_000 (0x0F4240)
  const tsScale = Buffer.from([0x2a, 0xd7, 0xb1, 0x83, 0x0f, 0x42, 0x40]);
  let infoPayload = tsScale;
  if (includeDuration) {
    // Duration (44 89), size 4 (0x84), float32BE ms
    const durBuf = Buffer.alloc(7);
    durBuf[0] = 0x44;
    durBuf[1] = 0x89;
    durBuf[2] = 0x84;
    durBuf.writeFloatBE(durationSec * 1000, 3);
    infoPayload = Buffer.concat([tsScale, durBuf]);
  }
  const info = Buffer.concat([Buffer.from([0x15, 0x49, 0xa9, 0x66, 0x80 | infoPayload.length]), infoPayload]);
  const segment = Buffer.concat([Buffer.from([0x18, 0x53, 0x80, 0x67, 0x80 | info.length]), info]);
  return Buffer.concat([ebml, segment]);
}

function buildMultipartBody({ fields = {}, files = [] }) {
  const boundary = `----PiyadeTestBoundary${Date.now().toString(16)}`;
  const chunks = [];
  for (const [k, v] of Object.entries(fields)) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${String(v)}\r\n`,
        'utf8'
      )
    );
  }
  for (const f of files) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${f.field}"; filename="${f.filename}"\r\nContent-Type: ${f.contentType || 'application/octet-stream'}\r\n\r\n`,
        'utf8'
      )
    );
    chunks.push(f.buffer);
    chunks.push(Buffer.from('\r\n', 'utf8'));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    body: Buffer.concat(chunks),
  };
}

function makeHttpRequest(port, reqPath, opts = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: reqPath,
        method: opts.method || 'GET',
        headers: opts.headers || {},
      },
      (res) => {
        const bufs = [];
        res.on('data', (c) => bufs.push(c));
        res.on('end', () => {
          const buf = Buffer.concat(bufs);
          resolve({
            status: res.statusCode,
            headers: res.headers,
            bodyBuffer: buf,
            text: buf.toString('utf8'),
            json() {
              try {
                return JSON.parse(buf.toString('utf8'));
              } catch (_) {
                return null;
              }
            },
          });
        });
      }
    );
    req.on('error', reject);
    if (opts.body) req.write(opts.body);
    req.end();
  });
}

function mergeCookies(prevCookie, setCookieHeaders) {
  const map = new Map();
  if (prevCookie) {
    prevCookie.split(';').forEach((part) => {
      const idx = part.indexOf('=');
      if (idx > 0) map.set(part.slice(0, idx).trim(), part.slice(idx + 1).trim());
    });
  }
  const arr = Array.isArray(setCookieHeaders) ? setCookieHeaders : setCookieHeaders ? [setCookieHeaders] : [];
  for (const h of arr) {
    const first = String(h).split(';')[0];
    const idx = first.indexOf('=');
    if (idx > 0) map.set(first.slice(0, idx).trim(), first.slice(idx + 1).trim());
  }
  return Array.from(map.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

// ============================================================================
// 1) SUNUCU DOĞRULAMA TESTLERİ (Magic-Byte, EXIF, Boyut, MP4/WebM Süre Savunması)
// ============================================================================

test('galleryValidator accepts valid WebP/JPG/PNG/MP4/WebM, strips JPEG EXIF, and rejects dangerous/invalid files', () => {
  // 1) Geçerli PNG & WebP
  const pngRes = galleryValidator.validateGalleryMediaBuffer(makeMinimalPng(900, 600), 'shot.png');
  assert.equal(pngRes.ok, true);
  assert.equal(pngRes.type, 'image');
  assert.equal(pngRes.ext, 'png');
  assert.equal(pngRes.w, 900);
  assert.equal(pngRes.h, 600);

  const webpRes = galleryValidator.validateGalleryMediaBuffer(makeMinimalWebpVp8x(1280, 720), 'photo.webp');
  assert.equal(webpRes.ok, true);
  assert.equal(webpRes.ext, 'webp');
  assert.equal(webpRes.w, 1280);
  assert.equal(webpRes.h, 720);

  // 2) Geçerli JPEG + EXIF APP1 temizleme
  const jpegWithExif = makeMinimalJpegWithExif(1024, 768);
  assert.ok(jpegWithExif.includes(Buffer.from('FAKE_GPS_CAMERA_SECRET_DATA')));
  const jpgRes = galleryValidator.validateGalleryMediaBuffer(jpegWithExif, 'camera.jpg');
  assert.equal(jpgRes.ok, true);
  assert.equal(jpgRes.ext, 'jpg');
  assert.equal(jpgRes.w, 1024);
  assert.equal(jpgRes.h, 768);
  assert.equal(jpgRes.buffer.includes(Buffer.from('FAKE_GPS_CAMERA_SECRET_DATA')), false);

  // 3) SVG, HTML, GIF, EXE ve uzantı-içerik uyuşmazlığı reddedilir
  assert.equal(
    galleryValidator.validateGalleryMediaBuffer(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'), 'x.svg').ok,
    false
  );
  assert.equal(
    galleryValidator.validateGalleryMediaBuffer(Buffer.from('<html><script>alert(1)</script></html>'), 'x.webp').ok,
    false
  );
  assert.equal(
    galleryValidator.validateGalleryMediaBuffer(Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00;', 'binary'), 'anim.gif').ok,
    false
  );
  assert.equal(
    galleryValidator.validateGalleryMediaBuffer(Buffer.from('MZ\x90\x00\x03\x00\x00\x00', 'binary'), 'app.mp4').ok,
    false
  );
  const mismatch = galleryValidator.validateGalleryMediaBuffer(makeMinimalPng(100, 100), 'fake.webp');
  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.code, 'EXT_CONTENT_MISMATCH');

  // 4) Boyut ve çözünürlük sınırları (>3MB görsel, >4096px görsel, >300KB poster)
  const hugeDimPng = makeMinimalPng(5000, 2000);
  const dimRes = galleryValidator.validateGalleryMediaBuffer(hugeDimPng, 'big.png');
  assert.equal(dimRes.ok, false);
  assert.equal(dimRes.code, 'IMAGE_DIMENSIONS_TOO_LARGE');

  const over3MbPng = Buffer.concat([makeMinimalPng(600, 400), Buffer.alloc(3 * 1024 * 1024 + 100)]);
  assert.equal(galleryValidator.validateGalleryMediaBuffer(over3MbPng, 'heavy.png').code, 'FILE_TOO_LARGE');

  const over300KbPoster = Buffer.concat([makeMinimalPng(320, 200), Buffer.alloc(301 * 1024)]);
  assert.equal(galleryValidator.validateGalleryPosterBuffer(over300KbPoster, 'poster.png').code, 'POSTER_TOO_LARGE');

  // 5) MP4 mvhd v0 & v1 süre savunması (<=10.5s kabul, >10.5s ret)
  const mp4Ok = galleryValidator.validateGalleryMediaBuffer(makeSyntheticMp4(9.8, 0), 'clip.mp4', { w: 1280, h: 720 });
  assert.equal(mp4Ok.ok, true);
  assert.equal(mp4Ok.type, 'video');
  assert.equal(mp4Ok.durationMs, 9800);

  const mp4V1Ok = galleryValidator.validateGalleryMediaBuffer(makeSyntheticMp4(5.2, 1), 'clip64.mp4', { w: 1280, h: 720 });
  assert.equal(mp4V1Ok.ok, true);
  assert.equal(mp4V1Ok.durationMs, 5200);

  const mp4Long = galleryValidator.validateGalleryMediaBuffer(makeSyntheticMp4(12.0, 0), 'long.mp4', { w: 1280, h: 720 });
  assert.equal(mp4Long.ok, false);
  assert.equal(mp4Long.code, 'VIDEO_TOO_LONG');

  // 6) WebM EBML Info/Duration savunması + süre etiketi olmayan MediaRecorder WebM yedek kabulü
  const webmOk = galleryValidator.validateGalleryMediaBuffer(makeSyntheticWebm(8.5, true), 'clip.webm', { w: 1280, h: 720 });
  assert.equal(webmOk.ok, true);
  assert.equal(webmOk.durationMs, 8500);

  const webmLong = galleryValidator.validateGalleryMediaBuffer(makeSyntheticWebm(14.0, true), 'long.webm', { w: 1280, h: 720 });
  assert.equal(webmLong.ok, false);
  assert.equal(webmLong.code, 'VIDEO_TOO_LONG');

  const webmNoDur = galleryValidator.validateGalleryMediaBuffer(makeSyntheticWebm(0, false), 'stream.webm', {
    w: 1280,
    h: 720,
    durationMs: 7400,
  });
  assert.equal(webmNoDur.ok, true);
  assert.equal(webmNoDur.durationMs, 7400);

  const webmClientOver = galleryValidator.validateGalleryMediaBuffer(makeSyntheticWebm(0, false), 'stream.webm', {
    w: 1280,
    h: 720,
    durationMs: 11200,
  });
  assert.equal(webmClientOver.ok, false);
  assert.equal(webmClientOver.code, 'VIDEO_TOO_LONG');
});

// ============================================================================
// 2) DEPO TESTLERİ (50 öğe, 400 MB kota, %90 disk, eşzamanlı kilit, .bak, silme)
// ============================================================================

test('GalleryStore enforces 50-item concurrency lock, 400 MB quota, 90% disk threshold, .bak recovery, and file cleanup', async () => {
  const dir = makeTempDir();
  try {
    setDiskCheckOverrideForTests(() => ({ blocks: 100000, bavail: 80000, bsize: 4096 }));
    const store = new GalleryStore({ baseDir: dir });

    // Video poster zorunlu
    const vidNoPoster = await store.addItem({
      media: galleryValidator.validateGalleryMediaBuffer(makeSyntheticMp4(5, 0), 'v.mp4', { w: 1280, h: 720 }),
      poster: null,
      actorId: 'dev1',
    });
    assert.equal(vidNoPoster.ok, false);
    assert.equal(vidNoPoster.code, 'POSTER_REQUIRED');

    // 48 fotoğraf ekle
    for (let i = 0; i < 48; i += 1) {
      const m = galleryValidator.validateGalleryMediaBuffer(makeMinimalPng(640, 480), `p${i}.png`);
      const added = await store.addItem({ media: m, actorId: 'dev1' });
      assert.equal(added.ok, true);
    }
    assert.equal(store.getPublicList().length, 48);

    // Eşzamanlı yarış testi: 48 öğedeyken 5 paralel istek -> tam 2 başarılı, 3 MAX_ITEMS_REACHED!
    const parallelResults = await Promise.all(
      [1, 2, 3, 4, 5].map((n) => {
        const m = galleryValidator.validateGalleryMediaBuffer(makeMinimalPng(640, 480), `race${n}.png`);
        return store.addItem({ media: m, actorId: 'dev1' });
      })
    );
    const okCount = parallelResults.filter((r) => r.ok).length;
    const maxErrCount = parallelResults.filter((r) => !r.ok && r.code === 'MAX_ITEMS_REACHED').length;
    assert.equal(okCount, 2);
    assert.equal(maxErrCount, 3);
    assert.equal(store.getPublicList().length, 50);

    // Halka açık listede yalnızca izinli alanlar bulunur (addedBy, bytes, addedAt, order YOK!)
    const pubItem = store.getPublicList()[0];
    assert.deepEqual(Object.keys(pubItem).sort(), ['focus', 'h', 'id', 'poster', 'src', 'type', 'w']);
    assert.equal('addedBy' in pubItem, false);
    assert.equal('bytes' in pubItem, false);
    assert.equal('addedAt' in pubItem, false);
    assert.equal('order' in pubItem, false);

    // Silme: dosya diskten gerçekten silinir
    const targetAdmin = store.getAdminList().items[0];
    const targetFilename = store.items[0].file;
    const targetFilePath = path.join(dir, 'files', targetFilename);
    assert.equal(fs.existsSync(targetFilePath), true);
    const delRes = await store.deleteItem(targetAdmin.id, { actorId: 'dev1' });
    assert.equal(delRes.ok, true);
    assert.equal(fs.existsSync(targetFilePath), false);
    assert.equal(store.getPublicList().length, 49);

    // %90 disk doluluk eşiği testi (yalnızca %5 boş -> %95 dolu -> DISK_FULL)
    setDiskCheckOverrideForTests(() => ({ blocks: 100000, bavail: 5000, bsize: 4096 }));
    const diskFail = await store.addItem({
      media: galleryValidator.validateGalleryMediaBuffer(makeMinimalPng(640, 480), 'full.png'),
      actorId: 'dev1',
    });
    assert.equal(diskFail.ok, false);
    assert.equal(diskFail.code, 'DISK_FULL');
    setDiskCheckOverrideForTests(() => ({ blocks: 100000, bavail: 80000, bsize: 4096 }));

    // 400 MB kota testi (toplam bytes'ı 399.9 MB simüle edip 500 KB yükleme dene)
    store.items[0].bytes = galleryConfig.LIMITS.TOTAL_QUOTA_BYTES - 1000;
    const bigPng = Buffer.concat([makeMinimalPng(640, 480), Buffer.alloc(2000)]);
    const quotaFail = await store.addItem({
      media: galleryValidator.validateGalleryMediaBuffer(bigPng, 'q.png'),
      actorId: 'dev1',
    });
    assert.equal(quotaFail.ok, false);
    assert.equal(quotaFail.code, 'QUOTA_EXCEEDED');
    store.items[0].bytes = 100;
    store.flush();

    // .bak kurtarma testi: index.json'u boz, yeni instance .bak'tan kurtarsın!
    const indexPath = path.join(dir, 'index.json');
    const bakPath = path.join(dir, 'index.json.bak');
    assert.equal(fs.existsSync(bakPath), true);
    fs.writeFileSync(indexPath, '{BROKEN_JSON!!!', 'utf8');
    const recovered = new GalleryStore({ baseDir: dir });
    assert.ok(recovered.getPublicList().length >= 48);

    // İçeriksiz denetim kaydı ve 1 yıllık temizlik testi
    const oldAt = Date.now() - 400 * 24 * 60 * 60 * 1000;
    const recentAt = Date.now();
    fs.writeFileSync(
      path.join(dir, 'audit.jsonl'),
      `${JSON.stringify({ at: oldAt, actorId: 'old', action: 'add', itemType: 'image' })}\n${JSON.stringify({ at: recentAt, actorId: 'new', action: 'delete', itemType: 'video' })}\n`,
      'utf8'
    );
    recovered.pruneAuditLogs();
    const audits = recovered.getAuditLogs(10);
    assert.equal(audits.length, 1);
    assert.equal(audits[0].actorId, 'new');
  } finally {
    setDiskCheckOverrideForTests(null);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ============================================================================
// 3) İSTEMCİ İŞLEYİCİ & INFINITE MOVING CARDS MOTORU TESTLERİ
// ============================================================================

test('gallery-processor enforces trim 1-10s clamps, resize math, quality presets, and file classification', () => {
  // Kırpma penceresi 1-10 sn sınırları
  const w1 = galleryProcessor.clampTrimWindow(0, 25, 60, { movedHandle: 'init' });
  assert.equal(w1.start, 0);
  assert.equal(w1.end, 10);
  assert.equal(w1.duration, 10);

  const w2 = galleryProcessor.clampTrimWindow(5, 5.2, 30, { movedHandle: 'end' });
  assert.equal(w2.duration, 1);

  const w3 = galleryProcessor.clampTrimWindow(2, 18, 30, { movedHandle: 'end' });
  assert.equal(w3.end, 18);
  assert.equal(w3.start, 8);
  assert.equal(w3.duration, 10);

  const w4 = galleryProcessor.clampTrimWindow(26, 36, 30, { movedHandle: 'window' });
  assert.equal(w4.end, 30);
  assert.equal(w4.start, 20);

  // Fotoğraf & video boyutlandırma
  assert.deepEqual(galleryProcessor.computeResizedDimensions(2560, 1440, 1280), { w: 1280, h: 720, scale: 0.5 });
  assert.deepEqual(galleryProcessor.computeResizedDimensions(800, 600, 1280), { w: 800, h: 600, scale: 1 });
  const vDims = galleryProcessor.computeVideoExportDimensions(1920, 1080);
  assert.equal(vDims.w, 1280);
  assert.equal(vDims.h, 720);

  // Kalite -> bitrate & otomatik düşürme
  assert.equal(galleryProcessor.mapQualityToBitrate('low'), 1_200_000);
  assert.equal(galleryProcessor.mapQualityToBitrate('medium'), 2_500_000);
  assert.equal(galleryProcessor.mapQualityToBitrate('high'), 4_000_000);
  assert.equal(galleryProcessor.stepDownQuality('high'), 'medium');
  assert.equal(galleryProcessor.stepDownQuality('medium'), 'low');
  assert.equal(galleryProcessor.stepDownQuality('low'), null);
  assert.ok(galleryProcessor.estimateVideoBytes(10, 'medium') > 3_000_000);

  // Doğrudan yükleme (<=10s, <=12MB, MP4/WebM) vs editör gerektirenler
  assert.equal(galleryProcessor.canUseRawVideo({ name: 'a.mp4', type: 'video/mp4', size: 5 * 1024 * 1024 }, 8), true);
  assert.equal(galleryProcessor.canUseRawVideo({ name: 'a.mp4', type: 'video/mp4', size: 5 * 1024 * 1024 }, 11), false);
  assert.equal(galleryProcessor.canUseRawVideo({ name: 'a.mp4', type: 'video/mp4', size: 13 * 1024 * 1024 }, 6), false);
  assert.equal(galleryProcessor.canUseRawVideo({ name: 'a.mov', type: 'video/quicktime', size: 4 * 1024 * 1024 }, 6), false);

  // HEIC / GIF / >500MB reddi
  assert.equal(galleryProcessor.classifyInputFile({ name: 'iphone.HEIC', type: 'image/heic', size: 1000 }).reason, 'HEIC_UNSUPPORTED');
  assert.equal(galleryProcessor.classifyInputFile({ name: 'meme.gif', type: 'image/gif', size: 1000 }).reason, 'GIF_UNSUPPORTED');
  assert.equal(
    galleryProcessor.classifyInputFile({ name: 'huge.mp4', type: 'video/mp4', size: 501 * 1024 * 1024 }).reason,
    'VIDEO_INPUT_TOO_LARGE'
  );

  // MIME seçimi sırası
  assert.equal(
    galleryProcessor.pickSupportedVideoMime((m) => m === 'video/webm;codecs=vp9').ext,
    'webm'
  );
  assert.equal(
    galleryProcessor.pickSupportedVideoMime((m) => m === 'video/mp4;codecs=avc1').ext,
    'mp4'
  );
  assert.equal(galleryProcessor.pickSupportedVideoMime(() => false), null);
});

test('memories-belt engine covers layout rows (0/1/2/3/8/9/50), physics/lean/wrap, click-vs-drag, max-3 video pool, and saveData', () => {
  // Sıra planı (0, 1, 2, 3, 8, 9, 50 — masaüstü ve mobil)
  assert.equal(memoriesBelt.planRowDistribution(0).mode, 'empty');
  assert.equal(memoriesBelt.planRowDistribution(1).mode, 'static');
  assert.equal(memoriesBelt.planRowDistribution(2).mode, 'static');
  assert.equal(memoriesBelt.planRowDistribution(3).mode, 'single_belt');
  assert.equal(memoriesBelt.planRowDistribution(8).mode, 'single_belt');
  assert.equal(memoriesBelt.planRowDistribution(9, { isMobile: false }).mode, 'dual_belt');
  assert.equal(memoriesBelt.planRowDistribution(9, { isMobile: true }).mode, 'single_belt');
  assert.equal(memoriesBelt.planRowDistribution(50, { isMobile: false }).mode, 'dual_belt');

  // Fizik: hover yavaşça durur, fling sönümlenir, skewX hızla eğilip 0'a döner, kesintisiz modülo sarma
  const st = {
    setWidth: 1000,
    viewWidth: 800,
    started: false,
    pos: 0,
    renderX: 0,
    factor: 1,
    fling: 0,
    velocity: 0,
    lean: 0,
    leanSpring: { value: 0, velocity: 0, stiffness: 200, damping: 22, mass: 1 },
    hovered: false,
    dragging: false,
    dragDeltaX: 0,
    dragVelocity: 0,
  };
  const conf = { direction: 'left', speed: 'normal', loop: true, pauseOnHover: true, reducedMotion: false, userPaused: false, count: 6 };

  for (let i = 0; i < 20; i += 1) {
    memoriesBelt.stepBeltTick(st, 0.016, conf);
  }
  assert.ok(st.pos >= -1000 && st.pos <= 0, 'kesintisiz modülo [-setWidth, 0] aralığında kalmalı');
  assert.ok(Math.abs(st.velocity) > 30);

  // Hover yumuşakça 0'a yaklaşır
  st.hovered = true;
  for (let i = 0; i < 80; i += 1) {
    memoriesBelt.stepBeltTick(st, 0.016, conf);
  }
  assert.ok(st.factor < 0.05, 'hover hız faktörü yumuşakça 0a yaklaşmalı');

  // Fling eylemsizliği ve skewX eğimi
  st.hovered = false;
  st.fling = 1800;
  memoriesBelt.stepBeltTick(st, 0.016, conf);
  assert.ok(Math.abs(st.lean) > 0.05, 'hızlı sürüklemede skewX eğilmeli');
  assert.equal(memoriesBelt.computeTargetLean(2400), -5);
  assert.equal(memoriesBelt.computeTargetLean(-2400), 5);
  for (let i = 0; i < 180; i += 1) {
    memoriesBelt.stepBeltTick(st, 0.016, conf);
  }
  assert.equal(st.fling, 0, 'fling zamanla tamamen sönümlenmeli');

  // Sürükleme vs tıklama (6px eşiği)
  assert.equal(memoriesBelt.isClickNotDrag(4.5, 6), true);
  assert.equal(memoriesBelt.isClickNotDrag(6.5, 6), false);

  // Video oynatma kuralları (reduced-motion, saveData, 2g/slow-2g, sekme gizli, ekran dışı)
  assert.equal(
    memoriesBelt.shouldAllowVideoAutoplay({
      reducedMotion: false,
      tabHidden: false,
      sectionVisible: true,
      connection: { saveData: false, effectiveType: '4g' },
    }),
    true
  );
  assert.equal(memoriesBelt.shouldAllowVideoAutoplay({ reducedMotion: true, sectionVisible: true }), false);
  assert.equal(memoriesBelt.shouldAllowVideoAutoplay({ tabHidden: true, sectionVisible: true }), false);
  assert.equal(memoriesBelt.shouldAllowVideoAutoplay({ sectionVisible: false }), false);
  assert.equal(memoriesBelt.shouldAllowVideoAutoplay({ connection: { saveData: true } }), false);
  assert.equal(memoriesBelt.shouldAllowVideoAutoplay({ connection: { effectiveType: '2g' } }), false);
  assert.equal(memoriesBelt.shouldAllowVideoAutoplay({ connection: { effectiveType: 'slow-2g' } }), false);

  // Aynı anda en fazla 3 görünür video havuzu + ekran dışına çıkınca pause!
  const pool = memoriesBelt.createVideoPlayPool({ maxPlaying: 3 });
  const mkVid = (id) => ({
    id,
    playing: false,
    startPlay() { this.playing = true; },
    pause() { this.playing = false; },
  });
  const vids = [mkVid(1), mkVid(2), mkVid(3), mkVid(4)];
  vids.forEach((v) => pool.setVisible(v, true, true));
  assert.equal(pool.getPlayingCount(), 3);
  assert.equal(vids[0].playing, true);
  assert.equal(vids[3].playing, false);
  // 1. video ekran dışına çıkınca durur ve 4. video başlar!
  pool.setVisible(vids[0], false, true);
  assert.equal(vids[0].playing, false);
  assert.equal(vids[3].playing, true);
  assert.equal(pool.getPlayingCount(), 3);
  // İzin kapanınca (sekme gizli / reduced-motion) tümü durur
  pool.sync(false);
  assert.equal(pool.getPlayingCount(), 0);
  assert.equal(vids.every((v) => !v.playing), true);

  // WCAG 2.2.2 sessionStorage duraklatma tercihi
  const memStorage = new Map();
  const fakeStorage = {
    getItem: (k) => (memStorage.has(k) ? memStorage.get(k) : null),
    setItem: (k, v) => memStorage.set(k, String(v)),
    removeItem: (k) => memStorage.delete(k),
  };
  assert.equal(memoriesBelt.readPausedFromSession(fakeStorage), false);
  memoriesBelt.writePausedToSession(true, fakeStorage);
  assert.equal(memoriesBelt.readPausedFromSession(fakeStorage), true);
  memoriesBelt.writePausedToSession(false, fakeStorage);
  assert.equal(memoriesBelt.readPausedFromSession(fakeStorage), false);
});

// ============================================================================
// 4) TAM HTTP ENTEGRASYON TESTİ (Anasayfa, /anilar/*, Yetki, Yükleme, Range, ETag, Rate Limit)
// ============================================================================

test('Full HTTP flow: homepage belt, /anilar/* headers/Range/ETag, role auth 404/200, upload/reorder/focus/delete, and rate limit', async () => {
  const dir = makeTempDir('piyade-gal-http-');
  const memberDir = makeTempDir('piyade-gal-mem-');
  const galleryStore = new GalleryStore({ baseDir: dir });
  const memberStore = new MemberStore({ baseDir: memberDir });

  setDiskCheckOverrideForTests(() => ({ blocks: 100000, bavail: 80000, bsize: 4096 }));
  setDefaultGalleryStore(galleryStore);
  setDefaultMemberStore(memberStore);

  const origGetMemberRoles = botApiClient.getMemberRoles;
  const origGetExchange = discordAuthService.exchangeCodeForToken;
  const origFetchDiscordUser = discordAuthService.fetchDiscordUser;

  const userProfiles = {
    '2001': { inGuild: true, registered: true, level: 'registered', roles: [ROLES.REGISTERED] },
    '2002': { inGuild: true, registered: true, level: 'yonetmenlik', roles: [ROLES.REGISTERED, ROLES.YONETMENLIK] },
    '2003': { inGuild: true, registered: true, level: 'registered', roles: [ROLES.REGISTERED, ROLES.COMMUNITY_OFFICIAL] },
    '2004': { inGuild: true, registered: true, level: 'developer', roles: [ROLES.REGISTERED, ROLES.DEVELOPER] },
  };
  let activeLoginId = '2001';

  botApiClient.getMemberRoles = async (id) => {
    const p = userProfiles[String(id)];
    if (!p) {
      const err = new Error('Not Found');
      err.statusCode = 404;
      throw err;
    }
    return {
      discordId: String(id),
      inGuild: p.inGuild,
      registered: p.registered,
      level: p.level,
      roles: p.roles,
      highestRolePosition: p.level === 'developer' ? 100 : p.level === 'yonetmenlik' ? 60 : 10,
      displayName: `User${id}`,
    };
  };
  discordAuthService.exchangeCodeForToken = async () => ({ access_token: 'fake_tok' });
  discordAuthService.fetchDiscordUser = async () => ({
    id: activeLoginId,
    username: `user${activeLoginId}`,
    global_name: `User${activeLoginId}`,
    avatar: null,
  });

  // Google üyesi oluştur
  const gCreated = memberStore.createMember({
    googleSub: 'google-sub-gal-1',
    googleEmail: 'gal@example.com',
    googleName: 'Gal Google User',
    nickname: 'GalGoogle',
    ageGroup: '18plus',
    parentConsent: false,
    games: [],
    consents: [
      { id: 'kvkk_notice_read', version: '1.2', at: Date.now() },
      { id: 'rules_accepted', version: '1.0', at: Date.now() },
      { id: 'cross_border_transfer', version: '1.0', at: Date.now() },
      { id: 'chat_processing', version: '1.0', at: Date.now() },
    ],
  });
  assert.equal(gCreated.ok, true);
  const gRemember = memberStore.createRememberToken(gCreated.member.id, { userAgent: 'TestAgent' });

  const app = createServerApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;

  async function loginAsDiscord(id) {
    activeLoginId = String(id);
    const start = await makeHttpRequest(port, '/auth/discord');
    const cookie1 = mergeCookies('', start.headers['set-cookie']);
    const loc = start.headers.location || '';
    const stateMatch = loc.match(/state=([^&]+)/);
    assert.ok(stateMatch, 'OAuth state bulunmalı');
    const cb = await makeHttpRequest(port, `/auth/discord/callback?code=fake&state=${stateMatch[1]}`, {
      headers: { Cookie: cookie1 },
    });
    return mergeCookies(cookie1, cb.headers['set-cookie']);
  }

  try {
    // 1) Boş galeri: anasayfada #homeMemoriesSection HİÇ görünmez (0 boşluk) + CSP blob kontrolü + robots.txt
    const homeEmpty = await makeHttpRequest(port, '/');
    assert.equal(homeEmpty.status, 200);
    assert.equal(homeEmpty.text.includes('id="homeMemoriesSection"'), false);
    const csp = String(homeEmpty.headers['content-security-policy'] || '');
    assert.ok(csp.includes('blob:'), 'CSP blob: içermeli');
    assert.ok(csp.includes('media-src'), 'CSP media-src içermeli');

    const robots = await makeHttpRequest(port, '/robots.txt');
    assert.equal(robots.status, 200);
    assert.ok(robots.text.includes('Disallow: /anilar/'));

    // 2) Menü görünürlüğü kontrolü (Yalnızca Developer & Yönetmenlik)
    assert.equal(menuConfig.getVisibleMenuItems(null, 'tr').some((m) => m.id === 'admin-gallery'), false);
    assert.equal(
      menuConfig.getVisibleMenuItems({ id: '2001', kind: 'discord', roles: [ROLES.REGISTERED], level: 'registered' }, 'tr').some((m) => m.id === 'admin-gallery'),
      false
    );
    assert.equal(
      menuConfig.getVisibleMenuItems({ id: 'g_1', kind: 'google', roles: [], level: 'site_member' }, 'tr').some((m) => m.id === 'admin-gallery'),
      false
    );
    assert.equal(
      menuConfig.getVisibleMenuItems({ id: '2003', kind: 'discord', roles: [ROLES.REGISTERED, ROLES.COMMUNITY_OFFICIAL], level: 'registered' }, 'tr').some((m) => m.id === 'admin-gallery'),
      false
    );
    assert.equal(
      menuConfig.getVisibleMenuItems({ id: '2002', kind: 'discord', roles: [ROLES.REGISTERED, ROLES.YONETMENLIK], level: 'yonetmenlik' }, 'tr').some((m) => m.id === 'admin-gallery'),
      true
    );
    assert.equal(
      menuConfig.getVisibleMenuItems({ id: '2004', kind: 'discord', roles: [ROLES.REGISTERED, ROLES.DEVELOPER], level: 'developer' }, 'tr').some((m) => m.id === 'admin-gallery'),
      true
    );

    // 3) Yetki matrisi: Ziyaretçi, Kayıtlı Üye, Google Üye, Community Official -> 404
    assert.equal((await makeHttpRequest(port, '/yonetim/anilar')).status, 404);
    const regCookie = await loginAsDiscord('2001');
    assert.equal((await makeHttpRequest(port, '/yonetim/anilar', { headers: { Cookie: regCookie } })).status, 404);
    const coCookie = await loginAsDiscord('2003');
    assert.equal((await makeHttpRequest(port, '/yonetim/anilar', { headers: { Cookie: coCookie } })).status, 404);
    const googleRes = await makeHttpRequest(port, '/yonetim/anilar', {
      headers: { Cookie: `pw_remember=${encodeURIComponent(gRemember.cookieValue)}` },
    });
    assert.equal(googleRes.status, 404);

    // 4) Yönetmenlik ve Developer -> 200 + noindex
    const yonCookie = await loginAsDiscord('2002');
    const yonGet = await makeHttpRequest(port, '/yonetim/anilar', { headers: { Cookie: yonCookie } });
    assert.equal(yonGet.status, 200);
    assert.ok(String(yonGet.headers['x-robots-tag'] || '').includes('noindex'));

    // Taze rol doğrulaması: Yönetmenlik rolü alınınca HEMEN 404!
    userProfiles['2002'].roles = [ROLES.REGISTERED];
    userProfiles['2002'].level = 'registered';
    const yonRevoked = await makeHttpRequest(port, '/yonetim/anilar', { headers: { Cookie: yonCookie } });
    assert.equal(yonRevoked.status, 404);

    // 5) Developer oturumuyla yükleme + CSRF + idempotency + sıralama + odak + silme
    const devCookie = await loginAsDiscord('2004');
    const devPage = await makeHttpRequest(port, '/yonetim/anilar', { headers: { Cookie: devCookie } });
    assert.equal(devPage.status, 200);
    const bootMatch = devPage.text.match(/id="adminGalleryBootstrap">([\s\S]*?)<\/script>/);
    assert.ok(bootMatch, 'Bootstrap JSON bulunmalı');
    const boot = JSON.parse(bootMatch[1]);
    const csrfToken = boot.csrfToken;
    let idemKey = boot.idempotencyKey;

    // CSRF eksik -> 403
    const mpNoCsrf = buildMultipartBody({
      fields: { _idempotencyKey: idemKey, meta: JSON.stringify({ w: 640, h: 480 }) },
      files: [{ field: 'file', filename: 'a.png', contentType: 'image/png', buffer: makeMinimalPng(640, 480) }],
    });
    const noCsrfRes = await makeHttpRequest(port, '/yonetim/anilar/api/yukle', {
      method: 'POST',
      headers: { Cookie: devCookie, 'Content-Type': mpNoCsrf.contentType, Accept: 'application/json' },
      body: mpNoCsrf.body,
    });
    assert.equal(noCsrfRes.status, 403);

    // Geçerli PNG yükleme -> 201
    const pngBuf = makeMinimalPng(800, 500);
    const mpPng = buildMultipartBody({
      fields: { _idempotencyKey: idemKey, meta: JSON.stringify({ w: 800, h: 500, focus: { x: 0.3, y: 0.4 } }) },
      files: [{ field: 'file', filename: 'first.png', contentType: 'image/png', buffer: pngBuf }],
    });
    const up1 = await makeHttpRequest(port, '/yonetim/anilar/api/yukle', {
      method: 'POST',
      headers: {
        Cookie: devCookie,
        'Content-Type': mpPng.contentType,
        'X-CSRF-Token': csrfToken,
        'X-Idempotency-Key': idemKey,
        Accept: 'application/json',
      },
      body: mpPng.body,
    });
    assert.equal(up1.status, 201);
    const up1Json = up1.json();
    assert.equal(up1Json.ok, true);
    const firstId = up1Json.item.id;
    const firstFile = up1Json.item.file;

    // Aynı idempotency anahtarıyla tekrar gönderim -> 409 DUPLICATE_SUBMIT
    const dupRes = await makeHttpRequest(port, '/yonetim/anilar/api/yukle', {
      method: 'POST',
      headers: {
        Cookie: devCookie,
        'Content-Type': mpPng.contentType,
        'X-CSRF-Token': csrfToken,
        'X-Idempotency-Key': idemKey,
        Accept: 'application/json',
      },
      body: mpPng.body,
    });
    assert.equal(dupRes.status, 409);
    idemKey = dupRes.json().nextIdempotencyKey;

    // Video yükleme: postersiz -> 400 POSTER_REQUIRED; posterli -> 201
    const mp4Buf = makeSyntheticMp4(6.0, 0);
    const mpVidNoPoster = buildMultipartBody({
      fields: { _idempotencyKey: idemKey, meta: JSON.stringify({ w: 1280, h: 720, durationMs: 6000 }) },
      files: [{ field: 'file', filename: 'clip.mp4', contentType: 'video/mp4', buffer: mp4Buf }],
    });
    const vidNoPRes = await makeHttpRequest(port, '/yonetim/anilar/api/yukle', {
      method: 'POST',
      headers: {
        Cookie: devCookie,
        'Content-Type': mpVidNoPoster.contentType,
        'X-CSRF-Token': csrfToken,
        'X-Idempotency-Key': idemKey,
        Accept: 'application/json',
      },
      body: mpVidNoPoster.body,
    });
    assert.equal(vidNoPRes.status, 400);
    assert.equal(vidNoPRes.json().code, 'POSTER_REQUIRED');
    idemKey = vidNoPRes.json().nextIdempotencyKey;

    const mpVidOk = buildMultipartBody({
      fields: { _idempotencyKey: idemKey, meta: JSON.stringify({ w: 1280, h: 720, durationMs: 6000 }) },
      files: [
        { field: 'file', filename: 'clip.mp4', contentType: 'video/mp4', buffer: mp4Buf },
        { field: 'poster', filename: 'poster.png', contentType: 'image/png', buffer: makeMinimalPng(320, 180) },
      ],
    });
    const vidOkRes = await makeHttpRequest(port, '/yonetim/anilar/api/yukle', {
      method: 'POST',
      headers: {
        Cookie: devCookie,
        'Content-Type': mpVidOk.contentType,
        'X-CSRF-Token': csrfToken,
        'X-Idempotency-Key': idemKey,
        Accept: 'application/json',
      },
      body: mpVidOk.body,
    });
    assert.equal(vidOkRes.status, 201);
    const vidItem = vidOkRes.json().item;
    idemKey = vidOkRes.json().nextIdempotencyKey;

    // 6) Halka açık uç noktalar: /anilar/api/liste (ETag + 304) ve /anilar/dosya/:ad (headers + Range 206 + traversal 404)
    const pubList1 = await makeHttpRequest(port, '/anilar/api/liste');
    assert.equal(pubList1.status, 200);
    const etag = pubList1.headers.etag;
    assert.ok(etag, 'ETag başlığı olmalı');
    assert.ok(String(pubList1.headers['x-robots-tag'] || '').includes('noindex'));
    const pubJson = pubList1.json();
    assert.equal(pubJson.items.length, 2);
    assert.equal('addedBy' in pubJson.items[0], false);
    assert.equal('bytes' in pubJson.items[0], false);

    const pubList304 = await makeHttpRequest(port, '/anilar/api/liste', {
      headers: { 'If-None-Match': etag },
    });
    assert.equal(pubList304.status, 304);

    // Dosya servisi: başlıklar + Range 206 + traversal 404
    const fileRes = await makeHttpRequest(port, `/anilar/dosya/${firstFile}`);
    assert.equal(fileRes.status, 200);
    assert.equal(fileRes.headers['x-content-type-options'], 'nosniff');
    assert.equal(fileRes.headers['cache-control'], 'public, max-age=31536000, immutable');
    assert.equal(fileRes.headers['content-type'], 'image/png');

    const rangeRes = await makeHttpRequest(port, `/anilar/dosya/${vidItem.file}`, {
      headers: { Range: 'bytes=0-15' },
    });
    assert.equal(rangeRes.status, 206);
    assert.equal(rangeRes.headers['accept-ranges'], 'bytes');
    assert.ok(String(rangeRes.headers['content-range'] || '').startsWith('bytes 0-15/'));
    assert.equal(rangeRes.bodyBuffer.length, 16);
    assert.ok(rangeRes.headers.etag, 'Dosya yanıtında güçlü ETag olmalı');
    assert.ok(rangeRes.headers['last-modified'], 'Dosya yanıtında Last-Modified olmalı');

    // RFC 9110 Range uç durumları: bytes=0-, bytes=10-, bytes=-12, bytes=0-0, end>size clamp, HEAD, If-Range
    const vidFull = await makeHttpRequest(port, `/anilar/dosya/${vidItem.file}`);
    const vidLen = vidFull.bodyBuffer.length;
    const vidEtag = vidFull.headers.etag;

    const rOpen0 = await makeHttpRequest(port, `/anilar/dosya/${vidItem.file}`, { headers: { Range: 'bytes=0-' } });
    assert.equal(rOpen0.status, 206);
    assert.equal(rOpen0.headers['content-range'], `bytes 0-${vidLen - 1}/${vidLen}`);
    assert.equal(rOpen0.bodyBuffer.length, vidLen);

    const rOpen10 = await makeHttpRequest(port, `/anilar/dosya/${vidItem.file}`, { headers: { Range: 'bytes=10-' } });
    assert.equal(rOpen10.status, 206);
    assert.equal(rOpen10.bodyBuffer.length, vidLen - 10);

    const rSuffix = await makeHttpRequest(port, `/anilar/dosya/${vidItem.file}`, { headers: { Range: 'bytes=-12' } });
    assert.equal(rSuffix.status, 206);
    assert.equal(rSuffix.bodyBuffer.length, 12);

    const rSingle = await makeHttpRequest(port, `/anilar/dosya/${vidItem.file}`, { headers: { Range: 'bytes=0-0' } });
    assert.equal(rSingle.status, 206);
    assert.equal(rSingle.bodyBuffer.length, 1);

    const rClamp = await makeHttpRequest(port, `/anilar/dosya/${vidItem.file}`, { headers: { Range: 'bytes=0-99999999' } });
    assert.equal(rClamp.status, 206);
    assert.equal(rClamp.headers['content-range'], `bytes 0-${vidLen - 1}/${vidLen}`);
    assert.equal(rClamp.bodyBuffer.length, vidLen);

    const rHead = await makeHttpRequest(port, `/anilar/dosya/${vidItem.file}`, { method: 'HEAD' });
    assert.equal(rHead.status, 200);
    assert.equal(rHead.bodyBuffer.length, 0);
    assert.equal(Number(rHead.headers['content-length']), vidLen);
    assert.equal(rHead.headers['accept-ranges'], 'bytes');

    const rIfMatch = await makeHttpRequest(port, `/anilar/dosya/${vidItem.file}`, {
      headers: { Range: 'bytes=0-9', 'If-Range': vidEtag },
    });
    assert.equal(rIfMatch.status, 206);
    assert.equal(rIfMatch.bodyBuffer.length, 10);

    const rIfMismatch = await makeHttpRequest(port, `/anilar/dosya/${vidItem.file}`, {
      headers: { Range: 'bytes=0-9', 'If-Range': '"eski-etag"' },
    });
    assert.equal(rIfMismatch.status, 200);
    assert.equal(rIfMismatch.bodyBuffer.length, vidLen);

    const rIfWeak = await makeHttpRequest(port, `/anilar/dosya/${vidItem.file}`, {
      headers: { Range: 'bytes=0-9', 'If-Range': `W/${vidEtag}` },
    });
    assert.equal(rIfWeak.status, 200);

    const badRangeRes = await makeHttpRequest(port, `/anilar/dosya/${vidItem.file}`, {
      headers: { Range: 'bytes=999999-1000000' },
    });
    assert.equal(badRangeRes.status, 416);
    assert.equal(badRangeRes.headers['content-range'], `bytes */${vidLen}`);

    assert.equal((await makeHttpRequest(port, '/anilar/dosya/..%2Findex.json')).status, 404);
    assert.equal((await makeHttpRequest(port, '/anilar/dosya/evil.svg')).status, 404);

    // 7) Sıralama & Odak Güncelleme
    const reorderRes = await makeHttpRequest(port, '/yonetim/anilar/api/sirala', {
      method: 'POST',
      headers: { Cookie: devCookie, 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
      body: JSON.stringify({ orderedIds: [vidItem.id, firstId] }),
    });
    assert.equal(reorderRes.status, 200);
    assert.equal(reorderRes.json().publicItems[0].id, vidItem.id);

    const focusRes = await makeHttpRequest(port, `/yonetim/anilar/api/oge/${firstId}/odak`, {
      method: 'POST',
      headers: { Cookie: devCookie, 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
      body: JSON.stringify({ x: 0.75, y: 0.25 }),
    });
    assert.equal(focusRes.status, 200);
    assert.deepEqual(focusRes.json().item.focus, { x: 0.75, y: 0.25 });

    // 8) Anasayfada 10 öğeyle 2 zıt şerit + #homeTopGamesSection hemen üstünde + kart içi SIFIR metin!
    for (let i = 0; i < 8; i += 1) {
      await galleryStore.addItem({
        media: galleryValidator.validateGalleryMediaBuffer(makeMinimalPng(960, 540), `seed${i}.png`),
        actorId: '2004',
      });
    }
    const home10 = await makeHttpRequest(port, '/');
    assert.equal(home10.status, 200);
    const memIdx = home10.text.indexOf('id="homeMemoriesSection"');
    const gamesIdx = home10.text.indexOf('id="homeTopGamesSection"');
    assert.ok(memIdx > 0 && gamesIdx > memIdx, 'Anılarımız bölümü Sunucuda En Çok Oynanan Oyunlar bölümünün HEMEN ÜSTÜNDE olmalı!');
    assert.ok(home10.text.includes('data-direction="left"'));
    assert.ok(home10.text.includes('data-direction="right"'));
    assert.ok(home10.text.includes('/yasal/kvkk-basvuru'));

    // Kartların içinde sıfır metin düğümü olduğunu ve kopya video kartlarının da <video> (loop'suz) taşıdığını doğrula
    const cardMatches = home10.text.match(/<div\s+class="memories-card"[\s\S]*?<\/div>/g) || [];
    assert.ok(cardMatches.length >= 10);
    let cloneVideoTagCount = 0;
    for (const cardHtml of cardMatches) {
      const textOnly = cardHtml.replace(/<[^>]+>/g, '').trim();
      assert.equal(textOnly, '', 'Anılar kartlarının içinde HİÇ metin olmamalı!');
      if (cardHtml.includes('data-memory-type="video"')) {
        assert.ok(cardHtml.includes('<video'), 'Hem orijinal hem kopya video kartları <video> etiketi taşımalı');
        assert.equal(/\sloop(\s|>|=)/.test(cardHtml), false, 'Kemer videolarında loop özniteliği olmamalı (manuel ended döngüsü)');
        if (cardHtml.includes('data-clone="true"')) cloneVideoTagCount += 1;
      }
    }
    assert.ok(cloneVideoTagCount >= 1, 'Kopya video kartları da <video> etiketiyle render edilmeli');
    assert.ok(home10.text.includes('"debug":false'), 'GALLERY_DEBUG kapalıyken üretimde debug false olmalı');

    // 9) Silme: video + poster dosyaları diskten silinir (404 döner)
    const delRes = await makeHttpRequest(port, `/yonetim/anilar/api/oge/${vidItem.id}`, {
      method: 'DELETE',
      headers: { Cookie: devCookie, 'X-CSRF-Token': csrfToken },
    });
    assert.equal(delRes.status, 200);
    assert.equal((await makeHttpRequest(port, `/anilar/dosya/${vidItem.file}`)).status, 404);
    assert.equal((await makeHttpRequest(port, `/anilar/dosya/${vidItem.poster}`)).status, 404);

    // 10) Hız sınırı (saatte 40 yükleme -> 41. istek 429 RATE_LIMITED)
    // Önceki 4 yükleme isteği zaten sayıldı; toplam 41. istekte 429 görmeliyiz
    let saw429 = false;
    for (let i = 0; i < 42; i += 1) {
      const tinyMp = buildMultipartBody({
        fields: { _idempotencyKey: 'short' },
        files: [],
      });
      const r = await makeHttpRequest(port, '/yonetim/anilar/api/yukle', {
        method: 'POST',
        headers: {
          Cookie: devCookie,
          'Content-Type': tinyMp.contentType,
          'X-CSRF-Token': csrfToken,
          Accept: 'application/json',
        },
        body: tinyMp.body,
      });
      if (r.status === 429) {
        saw429 = true;
        assert.equal(r.json().code, 'RATE_LIMITED');
        break;
      }
    }
    assert.equal(saw429, true, '40 yükleme/saat sınırında 429 RATE_LIMITED dönmeli');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    botApiClient.getMemberRoles = origGetMemberRoles;
    discordAuthService.exchangeCodeForToken = origGetExchange;
    discordAuthService.fetchDiscordUser = origFetchDiscordUser;
    setDiskCheckOverrideForTests(null);
    setDefaultGalleryStore(null);
    setDefaultMemberStore(null);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(memberDir, { recursive: true, force: true });
  }
});

// ============================================================================
// 5) STATİK HİJYEN: SIFIR #HEX, TR/EN EŞİTLİĞİ VE YASAL BELGELER v1.3
// ============================================================================

test('Static hygiene: zero hardcoded #hex outside theme.css, TR/EN parity, and legal docs v1.3', () => {
  const rootDir = path.join(__dirname, '..');
  const hexRe = /#[0-9a-fA-F]{3,8}\b/;

  for (const rel of [
    'public/js/memories-belt.js',
    'public/js/webm-duration-fix.js',
    'public/js/gallery-processor.js',
    'public/js/admin-gallery.js',
    'public/css/style.css',
  ]) {
    const content = fs.readFileSync(path.join(rootDir, rel), 'utf8');
    assert.equal(hexRe.test(content), false, `${rel} dosyasında sabit #hex renk olmamalı!`);
  }

  const tr = JSON.parse(fs.readFileSync(path.join(rootDir, 'locales/tr.json'), 'utf8'));
  const en = JSON.parse(fs.readFileSync(path.join(rootDir, 'locales/en.json'), 'utf8'));
  assert.deepEqual(Object.keys(tr.memories).sort(), Object.keys(en.memories).sort());
  assert.deepEqual(Object.keys(tr.adminGallery).sort(), Object.keys(en.adminGallery).sort());

  for (const rel of [
    'content/legal/tr/gizlilik-politikasi.md',
    'content/legal/en/gizlilik-politikasi.md',
    'content/legal/tr/kvkk-aydinlatma.md',
    'content/legal/en/kvkk-aydinlatma.md',
  ]) {
    const md = fs.readFileSync(path.join(rootDir, rel), 'utf8');
    assert.match(md, /version:\s*1\.[3-9]/, `${rel} v1.3+ olmalı`);
    assert.ok(md.includes('kvkk-basvuru'), `${rel} kaldırma bağlantısını içermeli`);
  }
});

// ============================================================================
// 6) YENİ VİDEO MOTORU: VideoSlot DURUM MAKİNESİ, ADİL BÜTÇE, HİSTEREZİS, WEBM YAMASI & DENETİM
// ============================================================================

test('computePlaybackBudget & allocatePlaybackTokens enforce device budgets, low-power -1, round-robin fairness, hysteresis, and clone equality', () => {
  // Cihaz bütçeleri: masaüstü 6, tablet 4, telefon 3, düşük donanım -1, saveData/2g/reducedMotion -> 0
  assert.equal(memoriesBelt.computePlaybackBudget({ viewportWidth: 1440, hardwareConcurrency: 8, deviceMemory: 8 }), 6);
  assert.equal(memoriesBelt.computePlaybackBudget({ viewportWidth: 800, hardwareConcurrency: 8, deviceMemory: 8 }), 4);
  assert.equal(memoriesBelt.computePlaybackBudget({ viewportWidth: 390, hardwareConcurrency: 8, deviceMemory: 8 }), 3);
  assert.equal(memoriesBelt.computePlaybackBudget({ viewportWidth: 1440, hardwareConcurrency: 4, deviceMemory: 8 }), 5);
  assert.equal(memoriesBelt.computePlaybackBudget({ viewportWidth: 390, hardwareConcurrency: 8, deviceMemory: 4 }), 2);
  assert.equal(memoriesBelt.computePlaybackBudget({ viewportWidth: 1440, connection: { saveData: true } }), 0);
  assert.equal(memoriesBelt.computePlaybackBudget({ viewportWidth: 1440, connection: { effectiveType: '2g' } }), 0);
  assert.equal(memoriesBelt.computePlaybackBudget({ viewportWidth: 1440, reducedMotion: true }), 0);

  // IO eşikleri kontrolü
  assert.deepEqual(Array.from(memoriesBelt.IO_THRESHOLDS), [0, 0.05, 0.2, 0.5]);

  // Adil round-robin dağıtım: iki sırada 4'er görünür video (orijinal + kopya) ve bütçe 6 -> her sıraya 3 jeton!
  const mkSlot = (id, row, visRatio, centerScore, extra = {}) => ({
    id,
    row,
    isClone: Boolean(extra.isClone),
    visRatio,
    centerScore,
    hasToken: Boolean(extra.hasToken),
    tokenAcquiredAt: extra.tokenAcquiredAt || 0,
    state: extra.state || 'idle',
    canAcquire: () => extra.state !== 'poster-only',
  });

  const twoRowSlots = [
    mkSlot('r1-1', 1, 0.9, 0.9),
    mkSlot('r1-2', 1, 0.85, 0.8, { isClone: true }),
    mkSlot('r1-3', 1, 0.8, 0.7),
    mkSlot('r1-4', 1, 0.75, 0.6),
    mkSlot('r2-1', 2, 0.9, 0.9, { isClone: true }),
    mkSlot('r2-2', 2, 0.85, 0.8, { isClone: true }),
    mkSlot('r2-3', 2, 0.8, 0.7),
    mkSlot('r2-4', 2, 0.75, 0.6),
  ];

  const picked6 = memoriesBelt.allocatePlaybackTokens(twoRowSlots, 6, 10000);
  const r1Count6 = Array.from(picked6).filter((id) => id.startsWith('r1-')).length;
  const r2Count6 = Array.from(picked6).filter((id) => id.startsWith('r2-')).length;
  assert.equal(picked6.size, 6);
  assert.equal(r1Count6, 3, 'Bütçe 6da 1. sıra tam 3 jeton almalı');
  assert.equal(r2Count6, 3, 'Bütçe 6da 2. sıra tam 3 jeton almalı (kopyalar dahil!)');
  assert.equal(picked6.has('r2-1'), true, 'Kopya kart da görünürse jeton almalı');

  // Bütçe 3 (telefon/düşük bütçe): 2+1 ve 1+2 adil dönüşüm
  const picked3a = memoriesBelt.allocatePlaybackTokens(twoRowSlots, 3, 10000, { roundRobinOffset: 0 });
  const picked3b = memoriesBelt.allocatePlaybackTokens(twoRowSlots, 3, 10000, { roundRobinOffset: 1 });
  assert.equal(picked3a.size, 3);
  assert.equal(Array.from(picked3a).filter((id) => id.startsWith('r1-')).length, 2);
  assert.equal(Array.from(picked3a).filter((id) => id.startsWith('r2-')).length, 1);
  assert.equal(Array.from(picked3b).filter((id) => id.startsWith('r1-')).length, 1);
  assert.equal(Array.from(picked3b).filter((id) => id.startsWith('r2-')).length, 2);

  // Histerezis testi:
  // - Jetonu OLAN ve visRatio=0.10 (>0.05) + 3 sn dolmamış kart jetonunu KORUR;
  // - Jetonu OLMAYAN ve visRatio=0.15 (<0.20) kart jeton ALAMAZ;
  // - Jetonu OLAN ve visRatio=0.02 (<0.05) kart jetonu BIRAKIR!
  const hystSlots = [
    mkSlot('held-mid', 1, 0.1, 0.2, { hasToken: true, tokenAcquiredAt: 9000 }),
    mkSlot('new-low', 1, 0.15, 0.9, { hasToken: false }),
    mkSlot('held-gone', 1, 0.02, 0.1, { hasToken: true, tokenAcquiredAt: 9500 }),
    mkSlot('new-strong', 1, 0.95, 0.95, { hasToken: false }),
  ];
  const hystPicked = memoriesBelt.allocatePlaybackTokens(hystSlots, 1, 10000);
  assert.equal(hystPicked.has('held-mid'), true, '3 sn dolmadan ve >=0.05 görünürken histerezis jetonu korumalı');
  assert.equal(hystPicked.has('new-low'), false, '<0.20 görünürlükte yeni jeton alınmamalı');
  assert.equal(hystPicked.has('held-gone'), false, '<0.05 altına inen kart jetonu bırakmalı');

  // 3 sn dolduktan sonra daha güçlü yeni kart jetonu devralabilir
  const hystAfterHold = memoriesBelt.allocatePlaybackTokens(
    [
      mkSlot('held-mid', 1, 0.1, 0.2, { hasToken: true, tokenAcquiredAt: 5000 }),
      mkSlot('new-strong', 1, 0.95, 0.95, { hasToken: false }),
    ],
    2,
    10000
  );
  assert.equal(hystAfterHold.has('new-strong'), true);
});

test('VideoSlot state machine handles play rejection (3x -> poster-only + 30s retry), ended manual loop, and 3-step watchdog recovery', async () => {
  function makeMockVideoEl() {
    const listeners = new Map();
    const attrs = new Map();
    let playImpl = () => Promise.resolve();
    const el = {
      muted: false,
      defaultMuted: false,
      playsInline: false,
      loop: true,
      disablePictureInPicture: false,
      disableRemotePlayback: false,
      preload: 'none',
      paused: true,
      ended: false,
      currentTime: 0,
      duration: 5,
      readyState: 4,
      networkState: 1,
      loadCalls: 0,
      playCalls: 0,
      pauseCalls: 0,
      setPlayImpl(fn) { playImpl = fn; },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      removeAttribute(k) { attrs.delete(k); },
      addEventListener(ev, fn) {
        if (!listeners.has(ev)) listeners.set(ev, []);
        listeners.get(ev).push(fn);
      },
      removeEventListener(ev, fn) {
        if (!listeners.has(ev)) return;
        listeners.set(ev, listeners.get(ev).filter((f) => f !== fn));
      },
      emit(ev) {
        for (const fn of listeners.get(ev) || []) fn();
      },
      load() { this.loadCalls += 1; this.currentTime = 0; },
      play() {
        this.playCalls += 1;
        this.paused = false;
        return playImpl();
      },
      pause() {
        this.pauseCalls += 1;
        this.paused = true;
      },
    };
    return el;
  }

  let fakeNow = 1000;
  const v = makeMockVideoEl();
  const slot = new memoriesBelt.VideoSlot({
    id: 'test-slot-1',
    el: v,
    row: 2,
    isClone: true,
    src: '/anilar/dosya/0123456789abcdef0123456789abcdef.mp4',
    nowFn: () => fakeNow,
  });

  // 1) grantToken güvenli öznitelikleri play'den önce ayarlar ve playing'e geçer
  slot.grantToken(fakeNow);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(v.muted, true);
  assert.equal(v.playsInline, true);
  assert.equal(v.loop, false);
  assert.equal(v.disablePictureInPicture, true);
  assert.equal(v.disableRemotePlayback, true);
  assert.equal(slot.state, 'playing');

  // 2) Manuel 'ended' döngüsü: currentTime=0 ve yeniden play()
  v.currentTime = 4.9;
  const playsBeforeEnd = v.playCalls;
  v.emit('ended');
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(slot.endedCount, 1);
  assert.equal(v.currentTime, 0);
  assert.equal(v.playCalls, playsBeforeEnd + 1);

  // 3) Watchdog 3 adımlı takılma kurtarması (currentTime 2 sn ilerlemezse):
  // Adım 1: seek(0.01) + play
  fakeNow += 2200;
  assert.equal(slot.checkWatchdog(fakeNow), 'recover_seek');
  assert.equal(v.currentTime, 0.01);
  assert.equal(slot.recoveryStep, 1);

  // Adım 2: load() + play
  fakeNow += 2200;
  const loadsBefore = v.loadCalls;
  assert.equal(slot.checkWatchdog(fakeNow), 'recover_load');
  assert.equal(v.loadCalls, loadsBefore + 1);
  assert.equal(slot.recoveryStep, 2);

  // Adım 3: poster-only + 30 sn bekleme
  fakeNow += 2200;
  assert.equal(slot.checkWatchdog(fakeNow), 'fallback_poster');
  assert.equal(slot.state, 'poster-only');
  assert.equal(slot.hasToken, false);
  assert.equal(slot.canAcquire(fakeNow + 10000), false);

  // 30 sn dolunca tekrar denemeye açılır!
  fakeNow += 31000;
  assert.equal(slot.canAcquire(fakeNow), true);
  assert.equal(slot.state, 'idle');

  // 4) play() reddi (NotAllowedError 3 kez ardışık -> poster-only; AbortError zehirlemez)
  const v2 = makeMockVideoEl();
  const notAllowedErr = new Error('Autoplay blocked');
  notAllowedErr.name = 'NotAllowedError';
  v2.setPlayImpl(() => Promise.reject(notAllowedErr));

  const slot2 = new memoriesBelt.VideoSlot({
    id: 'test-slot-2',
    el: v2,
    row: 1,
    src: '/anilar/dosya/0123456789abcdef0123456789abcdef.webm',
    nowFn: () => fakeNow,
  });
  slot2.grantToken(fakeNow);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(slot2.consecutiveFailures, 1);
  assert.equal(slot2.state, 'stalled');

  slot2.grantToken(fakeNow + 100);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(slot2.consecutiveFailures, 2);

  slot2.grantToken(fakeNow + 200);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(slot2.consecutiveFailures, 3);
  assert.equal(slot2.state, 'poster-only');
  assert.equal(slot2.hasToken, false);
  assert.equal(slot2.canAcquire(fakeNow + 5000), false);
  assert.equal(slot2.canAcquire(fakeNow + 31000), true);
});

test('webm-duration-fix, gallery-audit, gallery-fix-webm, and Range parser helpers work cleanly', () => {
  // 1) Range ayrıştırıcı birim testleri
  const { parseByteRange, matchesIfRange } = galleryRoute._helpers;
  assert.deepEqual(parseByteRange('bytes=0-', 1000), { kind: 'valid', start: 0, end: 999, length: 1000 });
  assert.deepEqual(parseByteRange('bytes=100-', 1000), { kind: 'valid', start: 100, end: 999, length: 900 });
  assert.deepEqual(parseByteRange('bytes=-500', 1000), { kind: 'valid', start: 500, end: 999, length: 500 });
  assert.deepEqual(parseByteRange('bytes=0-0', 1000), { kind: 'valid', start: 0, end: 0, length: 1 });
  assert.deepEqual(parseByteRange('bytes=0-99999', 1000), { kind: 'valid', start: 0, end: 999, length: 1000 });
  assert.equal(parseByteRange('bytes=1000-', 1000).kind, 'unsatisfiable');
  assert.equal(parseByteRange('bytes=50-10', 1000).kind, 'unsatisfiable');
  assert.equal(matchesIfRange('"gal-1-2"', '"gal-1-2"', 10000), true);
  assert.equal(matchesIfRange('"gal-other"', '"gal-1-2"', 10000), false);
  assert.equal(matchesIfRange('W/"gal-1-2"', '"gal-1-2"', 10000), false);

  // 2) WebM Duration + Cues yazma ve geri okuma (bilinmeyen boyutlu MediaRecorder WebM örneği)
  const ebml = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x84, 0x42, 0x86, 0x81, 0x01]);
  const ts = Buffer.from([0x2a, 0xd7, 0xb1, 0x83, 0x0f, 0x42, 0x40]);
  const info = Buffer.concat([Buffer.from([0x15, 0x49, 0xa9, 0x66, 0x80 | ts.length]), ts]);
  const clusterBody = Buffer.from([0xe7, 0x82, 0x07, 0xd0, 0xa3, 0x85, 0x81, 0x01, 0xf4, 0x80, 0x00]); // timecode=2000, blockRel=500
  const cluster = Buffer.concat([
    Buffer.from([0x1f, 0x43, 0xb6, 0x75, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]),
    clusterBody,
  ]);
  const seg = Buffer.concat([
    Buffer.from([0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]),
    info,
    cluster,
  ]);
  const rawWebm = Buffer.concat([ebml, seg]);

  const beforeAudit = galleryAudit.inspectWebmBuffer(rawWebm);
  assert.equal(beforeAudit.hasDuration, false);
  assert.equal(beforeAudit.hasCues, false);
  assert.equal(beforeAudit.unknownSegmentSize, true);

  // İpucu olmadan Cluster zaman kodundan tahmin edip yamalar
  const patchedAuto = webmDurationFix.patchWebmDuration(rawWebm, null);
  assert.equal(patchedAuto.patched, true);
  assert.equal(patchedAuto.durationMs, 2540);
  assert.equal(patchedAuto.cuesCount, 1);

  const afterAudit = galleryAudit.inspectWebmBuffer(Buffer.from(patchedAuto.buffer));
  assert.equal(afterAudit.hasDuration, true);
  assert.equal(afterAudit.hasCues, true);
  assert.equal(afterAudit.unknownSegmentSize, false);
  assert.equal(afterAudit.durationMs, 2540);
  assert.deepEqual(afterAudit.issues, []);

  // galleryValidator da yamanmış süreyi doğru okur!
  assert.equal(galleryValidator.parseWebmDurationMs(Buffer.from(patchedAuto.buffer)), 2540);

  // 3) scripts/gallery-fix-webm.js yedek alarak, dosya adını değiştirmeden atomik onarır!
  const tmpDir = makeTempDir('piyade-fixwebm-');
  try {
    const filesDir = path.join(tmpDir, 'files');
    fs.mkdirSync(filesDir, { recursive: true });
    const fname = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.webm';
    fs.writeFileSync(path.join(filesDir, fname), rawWebm);
    fs.writeFileSync(
      path.join(tmpDir, 'index.json'),
      JSON.stringify({ version: 1, updatedAt: Date.now(), items: [{ id: 'x1', type: 'video', file: fname, bytes: rawWebm.length, durationMs: null }] }),
      'utf8'
    );

    const fixRes = galleryFixWebm.fixWebmDirectory(tmpDir);
    assert.equal(fixRes.scanned, 1);
    assert.equal(fixRes.fixed, 1);
    assert.equal(fixRes.failed, 0);
    assert.ok(fixRes.backupDir && fs.existsSync(path.join(fixRes.backupDir, fname)), 'Yedek dosya alınmalı');
    assert.equal(fs.existsSync(path.join(filesDir, fname)), true, 'Dosya adı değişmemeli');

    const auditAfterFix = galleryAudit.auditGalleryDirectory(tmpDir);
    assert.equal(auditAfterFix.totalVideos, 1);
    assert.equal(auditAfterFix.problematicCount, 0, 'Onarım sonrası sorun kalmamalı');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
