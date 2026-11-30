#!/usr/bin/env node
/**
 * ==============================================================================
 * 🔬 PIYADE WORLD — ANILARIMIZ GERÇEK TARAYICI ÖLÇÜM BETİĞİ (scripts/gallery-probe.js)
 * ==============================================================================
 * - Gerçek başsız Chromium (Edge/Chrome) ile:
 *   1) Canvas + MediaRecorder kullanarak sentetik (gerçek kişi görüntüsü YOK!)
 *      14 video (6 MP4 + 6 WebM + 2 süre/cues eksik MediaRecorder varyantı) ve 10 görsel üretir.
 *   2) Sunucu HTTP Range uyumluluk testlerini (bytes=0-, 100-, -500, 0-0, aşırı uç,
 *      416 geçersiz, HEAD, If-Range, Content-Type, immutable) gerçek HTTP ile ölçer.
 *   3) scripts/gallery-audit.js ile üretilen 14 videonun kapsayıcı yapısını raporlar.
 *   4) Anasayfayı (/) açıp 60 saniye boyunca her 500 ms'de TÜM kartların durumunu,
 *      currentTime ilerlemesini, readyState/networkState/paused/buffered/droppedFrames,
 *      waiting/stalled/ended/error olaylarını ve ana iş parçacığı Long Tasks (>50ms)
 *      süresini ölçer.
 *   5) Şüpheler (a)-(g) için kanıta dayalı rapor ve 3 sn'lik pencere başarı tablosu basar.
 *
 * Kullanım:
 *   node scripts/gallery-probe.js [--duration=60] [--mode=desktop|mobile|saveData|reducedMotion] [--out=dosya.json]
 * ==============================================================================
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const rootDir = path.resolve(__dirname, '..');

process.env.NODE_ENV = 'test';
process.env.SESSION_SECRET = 'probe-memories-session-secret-1234567890';
process.env.API_SECRET = 'probe-memories-api-secret-1234567890';
process.env.DISCORD_CLIENT_ID = '111111111111111111';
process.env.DISCORD_CLIENT_SECRET = 'probe-discord-secret';
process.env.CHAT_ENABLED = 'false';
process.env.GALLERY_DEBUG = '1';

const botApiClient = require(path.join(rootDir, 'services', 'botApiClient'));
const galleryValidator = require(path.join(rootDir, 'utils', 'galleryValidator'));
const { setDiskCheckOverrideForTests } = require(path.join(rootDir, 'utils', 'chatFileValidator'));
const { GalleryStore, setDefaultGalleryStore } = require(path.join(rootDir, 'services', 'galleryStore'));
const { createServerApp } = require(path.join(rootDir, 'server'));
const { auditGalleryDirectory, formatAuditReport } = require(path.join(__dirname, 'gallery-audit'));

function parseArgs(argv) {
  const opts = { durationSec: 60, mode: 'desktop', outJson: '', applyWebmFix: false };
  for (const arg of argv.slice(2)) {
    if (arg.startsWith('--duration=')) {
      const n = Number(arg.split('=')[1]);
      if (Number.isFinite(n) && n >= 5 && n <= 120) opts.durationSec = n;
    } else if (arg.startsWith('--mode=')) {
      opts.mode = arg.split('=')[1] || 'desktop';
    } else if (arg.startsWith('--out=')) {
      opts.outJson = arg.split('=')[1] || '';
    } else if (arg === '--apply-webm-fix') {
      opts.applyWebmFix = true;
    }
  }
  return opts;
}

function findBrowserPath() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p));
}

async function waitForJson(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return await r.json();
    } catch (_) {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timeout waiting for ${url}`);
}

class CdpSession {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.seq = 0;
    this.pending = new Map();
    this.eventHandlers = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve);
      this.ws.addEventListener('error', reject);
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method && this.eventHandlers.has(msg.method)) {
        for (const fn of this.eventHandlers.get(msg.method)) {
          try {
            fn(msg.params);
          } catch (_) {}
        }
      }
    });
  }
  on(method, fn) {
    if (!this.eventHandlers.has(method)) this.eventHandlers.set(method, []);
    this.eventHandlers.get(method).push(fn);
  }
  async send(method, params = {}) {
    await this.ready;
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression, awaitPromise = true) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise,
    });
    if (res && res.exceptionDetails) {
      throw new Error(res.exceptionDetails.text || JSON.stringify(res.exceptionDetails));
    }
    return res && res.result ? res.result.value : undefined;
  }
  close() {
    try {
      this.ws.close();
    } catch (_) {}
  }
}

function rawHttpRequest(port, reqPath, opts = {}) {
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
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const buf = Buffer.concat(chunks);
          resolve({
            status: res.statusCode,
            headers: res.headers,
            length: buf.length,
            buffer: buf,
          });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

async function runRangeTests(port, mp4File, webmFile) {
  const results = [];
  const check = async (name, file, opts, assertFn) => {
    const res = await rawHttpRequest(port, `/anilar/dosya/${file}`, opts);
    const verdict = assertFn(res);
    results.push({
      name,
      file,
      status: res.status,
      contentType: res.headers['content-type'] || '',
      contentLength: res.headers['content-length'] || '',
      contentRange: res.headers['content-range'] || '',
      acceptRanges: res.headers['accept-ranges'] || '',
      cacheControl: res.headers['cache-control'] || '',
      etag: res.headers.etag || '',
      bodyBytes: res.length,
      ok: verdict.ok,
      detail: verdict.detail,
    });
    return res;
  };

  const fullMp4 = await check(
    'GET full MP4 + immutable + Accept-Ranges',
    mp4File,
    { method: 'GET' },
    (r) => ({
      ok:
        r.status === 200 &&
        r.headers['content-type'] === 'video/mp4' &&
        r.headers['accept-ranges'] === 'bytes' &&
        String(r.headers['cache-control'] || '').includes('immutable') &&
        r.headers['x-content-type-options'] === 'nosniff' &&
        Number(r.headers['content-length']) === r.length,
      detail: `len=${r.length}, ct=${r.headers['content-type']}`,
    })
  );
  const totalMp4 = fullMp4.length;

  await check(
    'GET full WebM Content-Type',
    webmFile,
    { method: 'GET' },
    (r) => ({
      ok:
        r.status === 200 &&
        r.headers['content-type'] === 'video/webm' &&
        String(r.headers['cache-control'] || '').includes('immutable'),
      detail: `len=${r.length}, ct=${r.headers['content-type']}`,
    })
  );

  await check(
    'HEAD /anilar/dosya/:ad (body empty + Content-Length)',
    mp4File,
    { method: 'HEAD' },
    (r) => ({
      ok:
        r.status === 200 &&
        r.length === 0 &&
        Number(r.headers['content-length']) === totalMp4 &&
        r.headers['accept-ranges'] === 'bytes',
      detail: `status=${r.status}, body=${r.length}, cl=${r.headers['content-length']}`,
    })
  );

  await check(
    'Range bytes=0- (open-ended from 0)',
    mp4File,
    { method: 'GET', headers: { Range: 'bytes=0-' } },
    (r) => ({
      ok:
        r.status === 206 &&
        r.headers['content-range'] === `bytes 0-${totalMp4 - 1}/${totalMp4}` &&
        Number(r.headers['content-length']) === totalMp4 &&
        r.length === totalMp4,
      detail: `cr=${r.headers['content-range']}`,
    })
  );

  await check(
    'Range bytes=100- (open-ended from 100)',
    mp4File,
    { method: 'GET', headers: { Range: 'bytes=100-' } },
    (r) => ({
      ok:
        r.status === 206 &&
        r.headers['content-range'] === `bytes 100-${totalMp4 - 1}/${totalMp4}` &&
        r.length === totalMp4 - 100,
      detail: `cr=${r.headers['content-range']}, got=${r.length}`,
    })
  );

  await check(
    'Range bytes=-500 (suffix 500)',
    mp4File,
    { method: 'GET', headers: { Range: 'bytes=-500' } },
    (r) => {
      const expLen = Math.min(500, totalMp4);
      const expStart = totalMp4 - expLen;
      return {
        ok:
          r.status === 206 &&
          r.headers['content-range'] === `bytes ${expStart}-${totalMp4 - 1}/${totalMp4}` &&
          r.length === expLen,
        detail: `cr=${r.headers['content-range']}, got=${r.length}`,
      };
    }
  );

  await check(
    'Range bytes=0-0 (first single byte)',
    mp4File,
    { method: 'GET', headers: { Range: 'bytes=0-0' } },
    (r) => ({
      ok:
        r.status === 206 &&
        r.headers['content-range'] === `bytes 0-0/${totalMp4}` &&
        r.length === 1,
      detail: `cr=${r.headers['content-range']}, got=${r.length}`,
    })
  );

  await check(
    'Range bytes=0-99999999 (end > size -> RFC 9110 clamp to 206)',
    mp4File,
    { method: 'GET', headers: { Range: 'bytes=0-99999999' } },
    (r) => ({
      ok:
        r.status === 206 &&
        r.headers['content-range'] === `bytes 0-${totalMp4 - 1}/${totalMp4}` &&
        r.length === totalMp4,
      detail: `status=${r.status}, cr=${r.headers['content-range']}`,
    })
  );

  await check(
    'Range bytes=99999999- (invalid -> 416)',
    mp4File,
    { method: 'GET', headers: { Range: 'bytes=99999999-' } },
    (r) => ({
      ok: r.status === 416 && r.headers['content-range'] === `bytes */${totalMp4}`,
      detail: `status=${r.status}, cr=${r.headers['content-range']}`,
    })
  );

  await check(
    'If-Range matching ETag -> 206',
    mp4File,
    {
      method: 'GET',
      headers: {
        Range: 'bytes=0-99',
        'If-Range': fullMp4.headers.etag || '"missing-etag"',
      },
    },
    (r) => ({
      ok: Boolean(fullMp4.headers.etag) && r.status === 206 && r.length === 100,
      detail: `etag=${fullMp4.headers.etag || 'YOK'}, status=${r.status}`,
    })
  );

  await check(
    'If-Range mismatched ETag -> full 200',
    mp4File,
    {
      method: 'GET',
      headers: {
        Range: 'bytes=0-99',
        'If-Range': '"definitely-stale-etag"',
      },
    },
    (r) => ({
      ok: r.status === 200 && r.length === totalMp4,
      detail: `status=${r.status}, got=${r.length} (expected 200/${totalMp4})`,
    })
  );

  return results;
}

async function main() {
  const opts = parseArgs(process.argv);
  const browserPath = findBrowserPath();
  if (!browserPath) throw new Error('Chrome/Edge bulunamadı!');

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'piyade-gallery-probe-'));
  const galleryDir = path.join(tmpRoot, 'gallery');
  const profileDir = path.join(tmpRoot, 'browser-profile');

  setDiskCheckOverrideForTests(() => ({ blocks: 100000, bavail: 80000, bsize: 4096 }));
  const galleryStore = new GalleryStore({ baseDir: galleryDir });
  setDefaultGalleryStore(galleryStore);

  botApiClient.getLastKnownActiveStats = () => ({
    activeThisMonth: 120,
    playingNow: 15,
    totalMembers: 350,
    updatedAt: Date.now(),
  });
  botApiClient.getTopGamesMonthly = async () => ({
    month: '2026-11',
    families: [{ id: 'roblox', name: 'Roblox', totalSeconds: 300000, uniquePlayers: 40 }],
    games: [],
  });

  const app = createServerApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  process.env.BASE_URL = baseUrl;

  const debugPort = 9241 + Math.floor(Math.random() * 40);
  const browserProc = spawn(
    browserPath,
    [
      '--headless=new',
      `--remote-debugging-port=${debugPort}`,
      `--user-data-dir=${profileDir}`,
      '--no-first-run',
      '--disable-gpu-sandbox',
      '--autoplay-policy=no-user-gesture-required',
      '--window-size=1440,900',
      'about:blank',
    ],
    { stdio: 'ignore' }
  );

  let cdp = null;
  try {
    const targets = await waitForJson(`http://127.0.0.1:${debugPort}/json/list`);
    const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
    cdp = new CdpSession(pageTarget.webSocketDebuggerUrl);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');

    const consoleErrors = [];
    cdp.on('Runtime.consoleAPICalled', (p) => {
      if (p.type === 'error' || p.type === 'warning') {
        const text = (p.args || []).map((a) => a.value || a.description || '').join(' ');
        consoleErrors.push({ type: p.type, text });
      }
    });
    cdp.on('Runtime.exceptionThrown', (p) => {
      consoleErrors.push({ type: 'exception', text: p.exceptionDetails?.text || 'exception' });
    });

    await cdp.send('Page.navigate', { url: `${baseUrl}/` });
    await new Promise((r) => setTimeout(r, 800));

    // =========================================================================
    // 1) GERÇEK TARAYICIDA SENTETİK 14 VİDEO (6 MP4 + 6 WebM + 2 Uzun/Poster-Varyant) + 10 GÖRSEL ÜRET
    // =========================================================================
    console.log('1) Tarayıcıda sentetik medya üretiliyor (14 video + 10 görsel)...');
    const mediaGen = await cdp.eval(`(async () => {
      const mp4Mime = ['video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/mp4']
        .find((m) => typeof MediaRecorder === 'function' && MediaRecorder.isTypeSupported(m)) || null;
      const webmMime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']
        .find((m) => typeof MediaRecorder === 'function' && MediaRecorder.isTypeSupported(m)) || null;

      async function recordSyntheticClip(mime, durationMs, palette, labelIdx) {
        const c = document.createElement('canvas');
        c.width = 480;
        c.height = 320;
        const ctx = c.getContext('2d');
        const stream = c.captureStream(24);
        const chunks = [];
        const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 750000 });
        rec.ondataavailable = (ev) => { if (ev.data && ev.data.size > 0) chunks.push(ev.data); };
        const stopped = new Promise((r) => { rec.onstop = r; });
        rec.start(250);
        const t0 = performance.now();
        let posterB64 = '';
        while (performance.now() - t0 < durationMs) {
          const p = Math.min(1, (performance.now() - t0) / durationMs);
          const g = ctx.createLinearGradient(0, 0, c.width, c.height);
          g.addColorStop(0, palette[0]);
          g.addColorStop(0.55, palette[1]);
          g.addColorStop(1, palette[2]);
          ctx.fillStyle = g;
          ctx.fillRect(0, 0, c.width, c.height);

          // Hareketli parlak top + dalga (görsel ilerleme kanıtı)
          const cx = 60 + p * (c.width - 120);
          const cy = c.height * 0.5 + Math.sin(p * Math.PI * 6 + labelIdx) * 75;
          ctx.fillStyle = 'rgba(255,255,255,0.92)';
          ctx.beginPath();
          ctx.arc(cx, cy, 26, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = 'rgba(255,255,255,0.35)';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.arc(c.width * 0.5, c.height * 0.5, 45 + p * 90, 0, Math.PI * 2);
          ctx.stroke();

          if (!posterB64 && p >= 0.25) {
            posterB64 = c.toDataURL('image/png').split(',')[1];
          }
          await new Promise((r) => setTimeout(r, 40));
        }
        rec.stop();
        await stopped;
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: mime.split(';')[0] });
        const arrBuf = await blob.arrayBuffer();
        const u8 = new Uint8Array(arrBuf);
        let bin = '';
        for (let i = 0; i < u8.length; i += 8192) {
          bin += String.fromCharCode(...u8.subarray(i, i + 8192));
        }
        return {
          b64: btoa(bin),
          posterB64,
          w: c.width,
          h: c.height,
          durationMs,
          mime: mime.split(';')[0],
          ext: mime.includes('mp4') ? 'mp4' : 'webm',
        };
      }

      const palettes = [
        ['#1e1b4b', '#7c3aed', '#38bdf8'],
        ['#0f172a', '#ec4899', '#a855f7'],
        ['#052e16', '#10b981', '#22d3ee'],
        ['#1c1917', '#f97316', '#facc15'],
        ['#172554', '#3b82f6', '#818cf8'],
        ['#450a0a', '#ef4444', '#fb923c'],
      ];

      // 6 MP4 (tarayıcı destekliyorsa), 6 WebM, 2 uzun (~6 sn) MediaRecorder WebM varyantı
      // Not: Hızlı üretmek için aynı 3 benzersiz klibi farklı süre/renk varyasyonlarıyla kaydediyoruz
      const clips = [];
      for (let i = 0; i < 6; i++) {
        const useMime = mp4Mime || webmMime;
        clips.push({
          tag: mp4Mime ? 'mp4' : 'webm-fallback-for-mp4',
          ...(await recordSyntheticClip(useMime, 2200 + (i % 3) * 500, palettes[i % palettes.length], i)),
        });
      }
      for (let i = 0; i < 6; i++) {
        clips.push({
          tag: 'webm',
          ...(await recordSyntheticClip(webmMime, 2400 + (i % 3) * 500, palettes[(i + 2) % palettes.length], i + 10)),
        });
      }
      for (let i = 0; i < 2; i++) {
        clips.push({
          tag: 'webm-long-variant',
          ...(await recordSyntheticClip(webmMime, 4200 + i * 600, palettes[(i + 4) % palettes.length], i + 20)),
        });
      }

      // 10 sentetik görsel
      const images = [];
      for (let i = 0; i < 10; i++) {
        const c = document.createElement('canvas');
        c.width = i % 2 === 0 ? 720 : 520;
        c.height = i % 2 === 0 ? 480 : 680;
        const ctx = c.getContext('2d');
        const p = palettes[i % palettes.length];
        const g = ctx.createLinearGradient(0, 0, c.width, c.height);
        g.addColorStop(0, p[0]);
        g.addColorStop(0.5, p[1]);
        g.addColorStop(1, p[2]);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, c.width, c.height);
        images.push({ w: c.width, h: c.height, b64: c.toDataURL('image/png').split(',')[1] });
      }

      return { mp4Mime, webmMime, clips, images };
    })()`);

    console.log(`   Tarayıcı MediaRecorder desteği -> MP4: ${mediaGen.mp4Mime || 'YOK'}, WebM: ${mediaGen.webmMime || 'YOK'}`);

    // İsteğe bağlı olarak (sonra düzeltme ölçümünde) WebM süre yamasını uygulayabilsin
    let patchWebmFn = null;
    if (opts.applyWebmFix) {
      const webmFixerPath = path.join(rootDir, 'public', 'js', 'webm-duration-fix.js');
      if (fs.existsSync(webmFixerPath)) {
        const mod = require(webmFixerPath);
        if (typeof mod.patchWebmDuration === 'function') patchWebmFn = mod.patchWebmDuration;
      }
    }

    // 14 video ve 10 görseli HER İKİ SIRAYA DA EŞİT (satır başına 7 video + 5 görsel, tüm şerit boyu dengeli) dağıt!
    const row1Items = [];
    const row2Items = [];
    const vList = [...mediaGen.clips]; // 14 video: 0..6 -> Row 1, 7..13 -> Row 2
    const iList = [...mediaGen.images]; // 10 görsel: 0..4 -> Row 1, 5..9 -> Row 2
    for (let k = 0; k < 7; k += 1) {
      row1Items.push({ kind: 'video', data: vList[k] });
      row2Items.push({ kind: 'video', data: vList[k + 7] });
      if (k < 5) {
        row1Items.push({ kind: 'image', data: iList[k] });
        row2Items.push({ kind: 'image', data: iList[k + 5] });
      }
    }
    // memories-belt.ejs çift indeksleri 1. sıraya, tek indeksleri 2. sıraya koyar
    const mixed = [];
    const maxLen = Math.max(row1Items.length, row2Items.length);
    for (let k = 0; k < maxLen; k += 1) {
      if (row1Items[k]) mixed.push(row1Items[k]);
      if (row2Items[k]) mixed.push(row2Items[k]);
    }

    let sampleMp4File = null;
    let sampleWebmFile = null;

    for (let i = 0; i < mixed.length; i += 1) {
      const entry = mixed[i];
      if (entry.kind === 'video') {
        let vBuf = Buffer.from(entry.data.b64, 'base64');
        if (entry.data.ext === 'webm' && patchWebmFn) {
          const patched = patchWebmFn(vBuf, entry.data.durationMs);
          if (patched && patched.buffer) vBuf = Buffer.from(patched.buffer);
        }
        const pBuf = Buffer.from(entry.data.posterB64, 'base64');
        const vVal = galleryValidator.validateGalleryMediaBuffer(vBuf, `clip-${i}.${entry.data.ext}`, {
          w: entry.data.w,
          h: entry.data.h,
          durationMs: entry.data.durationMs,
        });
        const pVal = galleryValidator.validateGalleryPosterBuffer(pBuf, `poster-${i}.png`);
        if (!vVal.ok || !pVal.ok) {
          throw new Error(`Video seed hatası (#${i}): ${vVal.error || pVal.error}`);
        }
        const added = await galleryStore.addItem({ media: vVal, poster: pVal, actorId: 'probe' });
        if (!added.ok) throw new Error(`Store ekleme hatası: ${added.error}`);
        if (entry.data.ext === 'mp4' && !sampleMp4File) sampleMp4File = added.item.file;
        if (entry.data.ext === 'webm' && !sampleWebmFile) sampleWebmFile = added.item.file;
      } else {
        const iBuf = Buffer.from(entry.data.b64, 'base64');
        const iVal = galleryValidator.validateGalleryMediaBuffer(iBuf, `img-${i}.png`);
        if (!iVal.ok) throw new Error(`Image seed hatası: ${iVal.error}`);
        await galleryStore.addItem({ media: iVal, actorId: 'probe' });
      }
    }

    // 2) gallery-audit.js ile tüm üretilen videoları denetle
    const auditReport = auditGalleryDirectory(galleryDir);
    console.log('\n' + formatAuditReport(auditReport));

    // 3) Sunucu HTTP Range testleri
    const rangeTargetA = sampleMp4File || sampleWebmFile;
    const rangeTargetB = sampleWebmFile || sampleMp4File;
    const rangeResults = await runRangeTests(port, rangeTargetA, rangeTargetB);
    console.log('\n=== SUNUCU HTTP RANGE TESTLERİ ===');
    for (const r of rangeResults) {
      console.log(`${r.ok ? 'PASS' : 'FAIL'} | ${r.name} | HTTP ${r.status} | ${r.detail}`);
    }

    // 4) Tarayıcı senaryosunu ayarla (desktop | mobile | saveData | reducedMotion)
    if (opts.mode === 'mobile') {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 390,
        height: 844,
        deviceScaleFactor: 2,
        mobile: true,
      });
    } else {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 1440,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
    }

    if (opts.mode === 'reducedMotion') {
      await cdp.send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
      });
    }

    if (opts.mode === 'saveData') {
      await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
        source: `
          Object.defineProperty(navigator, 'connection', {
            configurable: true,
            get() { return { saveData: true, effectiveType: '4g' }; }
          });
        `,
      });
    }

    consoleErrors.length = 0;

    // Sayfayı yeniden aç ve 60 sn ölçümü başlat
    await cdp.send('Page.navigate', { url: `${baseUrl}/` });
    await new Promise((r) => setTimeout(r, 900));
    await cdp.eval(`new Promise(r => document.readyState === 'complete' ? r(true) : window.addEventListener('load', () => r(true), {once:true}))`);
    await new Promise((r) => setTimeout(r, 400));

    console.log(`\n4) Gerçek tarayıcıda ${opts.durationSec} sn ölçüm başlıyor (mod: ${opts.mode}, her 500 ms)...`);

    const probeResult = await cdp.eval(`(async () => {
      const DURATION_MS = ${opts.durationSec * 1000};
      const STEP_MS = 500;
      const sec = document.getElementById('homeMemoriesSection');
      if (!sec) return { error: 'homeMemoriesSection bulunamadı' };
      sec.scrollIntoView({ behavior: 'instant', block: 'center' });
      await new Promise((r) => setTimeout(r, 400));

      // Long Task gözlemcisi (> 50ms)
      const longTasks = [];
      try {
        const po = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) {
            longTasks.push({ start: Math.round(entry.startTime), duration: Math.round(entry.duration) });
          }
        });
        po.observe({ type: 'longtask', buffered: true });
      } catch (_) {}

      // Tüm video-türü kartları (orijinal + kopya; masaüstü/mobil görünür satırlar) bul
      const visibleShells = Array.from(sec.querySelectorAll('.memories-belt-shell'))
        .filter((sh) => getComputedStyle(sh).display !== 'none');

      const cardRecords = [];
      visibleShells.forEach((shell, rowIdx) => {
        const rowNum = rowIdx + 1;
        const cards = Array.from(shell.querySelectorAll('.memories-card[data-memory-type="video"]'));
        cards.forEach((card, cardLocalIdx) => {
          const vid = card.querySelector('video.memories-media');
          const rec = {
            key: 'R' + rowNum + '-C' + cardLocalIdx,
            row: rowNum,
            memIndex: Number(card.getAttribute('data-memory-index')),
            isClone: card.getAttribute('data-clone') === 'true',
            hasVideoTag: Boolean(vid),
            el: card,
            vid: vid || null,
            events: { waiting: 0, stalled: 0, ended: 0, error: 0, playing: 0, pause: 0 },
            samples: [],
          };
          if (vid) {
            ['waiting', 'stalled', 'ended', 'error', 'playing', 'pause'].forEach((evName) => {
              vid.addEventListener(evName, () => { rec.events[evName] += 1; });
            });
          }
          cardRecords.push(rec);
        });
      });

      function computeVisRatio(card, shell) {
        const cr = card.getBoundingClientRect();
        const sr = shell.getBoundingClientRect();
        if (cr.width <= 0 || cr.height <= 0) return 0;
        const ix = Math.max(0, Math.min(cr.right, sr.right, window.innerWidth) - Math.max(cr.left, sr.left, 0));
        const iy = Math.max(0, Math.min(cr.bottom, sr.bottom, window.innerHeight) - Math.max(cr.top, sr.top, 0));
        return Math.round(((ix * iy) / (cr.width * cr.height)) * 1000) / 1000;
      }

      const startWall = performance.now();
      const totalTicks = Math.floor(DURATION_MS / STEP_MS);

      for (let tick = 0; tick < totalTicks; tick++) {
        const elapsedMs = Math.round(performance.now() - startWall);
        const debugSnap = typeof window.__galleryDebug === 'function' ? window.__galleryDebug() : null;
        const tokenMap = new Map();
        if (debugSnap && Array.isArray(debugSnap.slots)) {
          for (const s of debugSnap.slots) {
            tokenMap.set(s.id, s);
          }
        }

        for (const rec of cardRecords) {
          const shell = visibleShells[rec.row - 1];
          const vis = computeVisRatio(rec.el, shell);
          const v = rec.vid;
          let bufferedLen = 0;
          if (v && v.buffered && v.buffered.length > 0) {
            bufferedLen = Math.round((v.buffered.end(v.buffered.length - 1) - v.buffered.start(0)) * 100) / 100;
          }
          const q = v && typeof v.getVideoPlaybackQuality === 'function' ? v.getVideoPlaybackQuality() : null;
          const slotId = v ? v.getAttribute('data-slot-id') : null;
          const dbg = slotId ? tokenMap.get(slotId) : null;
          const hasToken = dbg ? Boolean(dbg.hasToken) : Boolean(v && !v.paused && v.getAttribute('src'));

          rec.samples.push({
            t: elapsedMs,
            vis,
            hasToken,
            state: dbg ? dbg.state : (v ? (v.paused ? 'paused' : 'playing') : 'img-poster'),
            readyState: v ? v.readyState : -1,
            networkState: v ? v.networkState : -1,
            paused: v ? v.paused : true,
            ct: v ? Math.round((Number(v.currentTime) || 0) * 1000) / 1000 : 0,
            err: v && v.error ? v.error.code : 0,
            buf: bufferedLen,
            dropped: q ? q.droppedVideoFrames : 0,
          });
        }
        await new Promise((r) => setTimeout(r, STEP_MS));
      }

      // Özet metrikleri hesapla
      const rowsSummary = {};
      for (const rNum of [1, 2]) {
        const rowCards = cardRecords.filter((c) => c.row === rNum);
        if (!rowCards.length) continue;

        let visibleCardTicks = 0;
        let visibleOriginalTicks = 0;
        let visibleCloneTicks = 0;
        let visibleAdvancingTicks = 0;
        let visibleCloneAdvancingTicks = 0;
        let visibleTokenTicks = 0;
        let visibleTokenAdvancingTicks = 0;
        let maxFreezeMsVisibleToken = 0;
        let maxFreezeMsVisibleAny = 0;
        let totalEnded = 0;
        let totalWaiting = 0;
        let totalStalled = 0;
        let totalErrors = 0;
        let maxDropped = 0;

        // 3 sn'lik ardışık pencereler (her 6 tik = 3 sn)
        let windowsTotalVisibleBudgeted = 0;
        let windowsAdvancingBudgeted = 0;

        for (const rec of rowCards) {
          totalEnded += rec.events.ended;
          totalWaiting += rec.events.waiting;
          totalStalled += rec.events.stalled;
          totalErrors += rec.events.error;
          const lastS = rec.samples[rec.samples.length - 1];
          if (lastS && lastS.dropped > maxDropped) maxDropped = lastS.dropped;

          let consecFreezeAny = 0;
          let consecFreezeToken = 0;
          for (let i = 1; i < rec.samples.length; i++) {
            const prev = rec.samples[i - 1];
            const cur = rec.samples[i];
            const advanced = !cur.paused && (cur.ct > prev.ct + 0.001 || (prev.ct > 0.5 && cur.ct < prev.ct));
            if (cur.vis >= 0.2) {
              visibleCardTicks += 1;
              if (rec.isClone) visibleCloneTicks += 1;
              else visibleOriginalTicks += 1;

              if (advanced) {
                visibleAdvancingTicks += 1;
                if (rec.isClone) visibleCloneAdvancingTicks += 1;
                consecFreezeAny = 0;
              } else {
                consecFreezeAny += STEP_MS;
                if (consecFreezeAny > maxFreezeMsVisibleAny) maxFreezeMsVisibleAny = consecFreezeAny;
              }

              if (cur.hasToken) {
                visibleTokenTicks += 1;
                if (advanced) {
                  visibleTokenAdvancingTicks += 1;
                  consecFreezeToken = 0;
                } else {
                  consecFreezeToken += STEP_MS;
                  if (consecFreezeToken > maxFreezeMsVisibleToken) maxFreezeMsVisibleToken = consecFreezeToken;
                }
              } else {
                consecFreezeToken = 0;
              }
            } else {
              consecFreezeAny = 0;
              consecFreezeToken = 0;
            }
          }

          // Ardışık 3 sn'lik pencereler (6 tik)
          for (let wStart = 0; wStart + 6 <= rec.samples.length; wStart += 6) {
            const slice = rec.samples.slice(wStart, wStart + 6);
            const allVis = slice.every((s) => s.vis >= 0.2);
            const allToken = slice.every((s) => s.hasToken);
            if (allVis && allToken) {
              windowsTotalVisibleBudgeted += 1;
              let progressed = false;
              for (let k = 1; k < slice.length; k++) {
                if (slice[k].ct !== slice[k - 1].ct) {
                  progressed = true;
                  break;
                }
              }
              if (progressed) windowsAdvancingBudgeted += 1;
            }
          }
        }

        const uniquePlayingCards = rowCards.filter((rec) => {
          for (let i = 1; i < rec.samples.length; i++) {
            if (rec.samples[i].ct > rec.samples[i - 1].ct + 0.01) return true;
          }
          return false;
        }).length;

        // Satır başına eşzamanlı aktif oynayan / jetonlu kart dağılımı (açlık / starvation ölçümü)
        const activePerTick = [];
        for (let tIdx = 0; tIdx < totalTicks; tIdx++) {
          let activeCount = 0;
          let visCount = 0;
          for (const rec of rowCards) {
            const s = rec.samples[tIdx];
            if (!s) continue;
            if (s.vis >= 0.2) visCount += 1;
            if (s.hasToken) activeCount += 1;
          }
          activePerTick.push({ visCount, activeCount });
        }
        const avgVisibleVideoCards = Math.round((activePerTick.reduce((a, b) => a + b.visCount, 0) / Math.max(1, totalTicks)) * 100) / 100;
        const avgTokenCards = Math.round((activePerTick.reduce((a, b) => a + b.activeCount, 0) / Math.max(1, totalTicks)) * 100) / 100;
        const zeroTokenTicksWhileVisible = activePerTick.filter((x) => x.visCount > 0 && x.activeCount === 0).length;

        rowsSummary['row' + rNum] = {
          totalVideoCards: rowCards.length,
          cardsWithVideoTag: rowCards.filter((c) => c.hasVideoTag).length,
          cloneCardsWithVideoTag: rowCards.filter((c) => c.isClone && c.hasVideoTag).length,
          uniqueCardsThatAdvanced: uniquePlayingCards,
          avgVisibleVideoCards,
          avgTokenCards,
          zeroTokenTicksWhileVisible,
          visibleCardTicks,
          visibleOriginalTicks,
          visibleCloneTicks,
          visibleAdvancingTicks,
          visibleAdvancingPct: visibleCardTicks ? Math.round((visibleAdvancingTicks / visibleCardTicks) * 1000) / 10 : 0,
          visibleCloneAdvancingPct: visibleCloneTicks ? Math.round((visibleCloneAdvancingTicks / visibleCloneTicks) * 1000) / 10 : 0,
          visibleTokenTicks,
          visibleTokenAdvancingPct: visibleTokenTicks ? Math.round((visibleTokenAdvancingTicks / visibleTokenTicks) * 1000) / 10 : 0,
          windowsTotalVisibleBudgeted,
          windowsAdvancingBudgeted,
          windows3sAdvancePct: windowsTotalVisibleBudgeted ? Math.round((windowsAdvancingBudgeted / windowsTotalVisibleBudgeted) * 1000) / 10 : 0,
          maxFreezeMsVisibleToken,
          maxFreezeMsVisibleAny,
          totalEnded,
          totalWaiting,
          totalStalled,
          totalErrors,
          maxDropped,
        };
      }

      const totalLongTaskMs = longTasks.reduce((a, b) => a + b.duration, 0);
      const longTaskMsPer10s = Math.round((totalLongTaskMs / (DURATION_MS / 10000)));
      const debugFinal = typeof window.__galleryDebug === 'function' ? window.__galleryDebug() : null;

      return {
        mode: '${opts.mode}',
        durationMs: DURATION_MS,
        viewport: { w: window.innerWidth, h: window.innerHeight },
        rowsSummary,
        longTasksCount: longTasks.length,
        totalLongTaskMs,
        longTaskMsPer10s,
        debugFinal,
      };
    })()`);

    console.log('\n=== 60 SN GERÇEK TARAYICI ÖLÇÜM SONUÇLARI ===');
    console.log(JSON.stringify(probeResult, null, 2));
    console.log('\nKonsol Hata/Uyarı Sayısı:', consoleErrors.length);
    if (consoleErrors.length > 0) {
      console.log('Konsol Hataları (ilk 10):', consoleErrors.slice(0, 10));
    }

    if (opts.outJson) {
      fs.writeFileSync(
        opts.outJson,
        JSON.stringify({ auditReport, rangeResults, probeResult, consoleErrors }, null, 2),
        'utf8'
      );
      console.log('JSON rapor kaydedildi:', opts.outJson);
    }
  } finally {
    if (cdp) cdp.close();
    try {
      browserProc.kill();
    } catch (_) {}
    await new Promise((resolve) => server.close(resolve));
    setDiskCheckOverrideForTests(null);
    setDefaultGalleryStore(null);
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    } catch (_) {}
  }
}

main().catch((err) => {
  console.error('PROBE ERROR:', err);
  process.exit(1);
});
