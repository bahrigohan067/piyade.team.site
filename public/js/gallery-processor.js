/**
 * ==============================================================================
 * 🎞️ PIYADE WORLD — İSTEMCİ MEDYA İŞLEYİCİ & TARAYICI VİDEO KIRPICI (gallery-processor.js)
 * ==============================================================================
 * Sıfır dış npm paketi (FFmpeg / React / Tailwind YOK):
 * - Fotoğraf: HEIC/GIF engelleme, createImageBitmap({ imageOrientation: 'from-image' }),
 *   en-boy oranını koruyarak uzun kenarı en çok 1280px'e küçültme, WebP 0.82 (yedek JPEG 0.85)
 *   yeniden kodlama (EXIF meta verisini temizler).
 * - Video: Süre & boyut ölçümü, <=10 sn ve <=12 MB MP4/WebM için "Olduğu gibi kullan" kontrolü,
 *   1-10 sn aralığında çift tutamaçlı kırpma matematiği, ~12 karelik film şeridi çıkarımı,
 *   seçili kareden <=640px <=300 KB kapak karesi üretimi,
 *   gizli <video> -> <canvas> (en çok 1280x720) -> canvas.captureStream(30) -> MediaRecorder (sessiz),
 *   >12 MB olursa 1 kalite kademesi düşürüp 1 kez otomatik yeniden deneme!
 * ==============================================================================
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.GalleryProcessor = factory();
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const LIMITS = Object.freeze({
    MAX_IMAGE_EDGE_PX: 1280,
    MAX_POSTER_EDGE_PX: 640,
    MAX_IMAGE_BYTES: 3 * 1024 * 1024,
    MAX_VIDEO_BYTES: 12 * 1024 * 1024,
    MAX_POSTER_BYTES: 300 * 1024,
    MAX_CLIENT_VIDEO_INPUT_BYTES: 500 * 1024 * 1024,
    MIN_TRIM_SEC: 1,
    MAX_TRIM_SEC: 10,
    MAX_VIDEO_WIDTH: 1280,
    MAX_VIDEO_HEIGHT: 720,
    EXPORT_FPS: 30,
  });

  const QUALITY_PRESETS = Object.freeze({
    low: { id: 'low', bitrate: 1_200_000, mbps: 1.2 },
    medium: { id: 'medium', bitrate: 2_500_000, mbps: 2.5 },
    high: { id: 'high', bitrate: 4_000_000, mbps: 4.0 },
  });

  const VIDEO_MIME_CANDIDATES = Object.freeze([
    { mime: 'video/mp4;codecs=avc1.42E01E', ext: 'mp4' },
    { mime: 'video/mp4;codecs=avc1', ext: 'mp4' },
    { mime: 'video/mp4', ext: 'mp4' },
    { mime: 'video/webm;codecs=vp9', ext: 'webm' },
    { mime: 'video/webm;codecs=vp8', ext: 'webm' },
    { mime: 'video/webm', ext: 'webm' },
  ]);

  // ============================================================================
  // 1) SAF, TEST EDİLEBİLİR MATEMATİK VE DOĞRULAMA YARDIMCILARI
  // ============================================================================

  /**
   * Uzun kenarı maxEdgePx ile sınırlarken en-boy oranını korur (büyütme yapmaz).
   */
  function computeResizedDimensions(width, height, maxEdgePx = LIMITS.MAX_IMAGE_EDGE_PX) {
    const w = Math.max(1, Math.round(Number(width) || 0));
    const h = Math.max(1, Math.round(Number(height) || 0));
    const limit = Math.max(16, Math.round(Number(maxEdgePx) || LIMITS.MAX_IMAGE_EDGE_PX));
    const longest = Math.max(w, h);
    if (longest <= limit) {
      return { w, h, scale: 1 };
    }
    const scale = limit / longest;
    return {
      w: Math.max(1, Math.round(w * scale)),
      h: Math.max(1, Math.round(h * scale)),
      scale,
    };
  }

  /**
   * Video dışa aktarımında en-boy oranını koruyarak en çok 1280x720 (ve çift sayı) boyut hesaplar.
   */
  function computeVideoExportDimensions(width, height, maxW = LIMITS.MAX_VIDEO_WIDTH, maxH = LIMITS.MAX_VIDEO_HEIGHT) {
    const srcW = Math.max(2, Math.round(Number(width) || 1280));
    const srcH = Math.max(2, Math.round(Number(height) || 720));
    const scale = Math.min(1, maxW / srcW, maxH / srcH);
    // Video kodekleri çift piksel boyutları tercih eder
    const even = (n) => Math.max(2, Math.floor(n / 2) * 2);
    return {
      w: even(Math.round(srcW * scale)),
      h: even(Math.round(srcH * scale)),
      scale,
    };
  }

  /**
   * Kırpma penceresini [0, totalSec] sınırları ve [minSec, maxSec] süre kuralına sıkıştırır.
   * movedHandle: 'start' | 'end' | 'window' | 'init'
   */
  function clampTrimWindow(startSec, endSec, totalSec, opts = {}) {
    const total = Number.isFinite(Number(totalSec)) && Number(totalSec) > 0 ? Number(totalSec) : 0;
    const minSec = Math.max(0.5, Number(opts.minSec) || LIMITS.MIN_TRIM_SEC);
    const maxSec = Math.max(minSec, Number(opts.maxSec) || LIMITS.MAX_TRIM_SEC);
    const moved = opts.movedHandle || 'init';

    if (total <= 0) {
      return { start: 0, end: 0, duration: 0 };
    }
    if (total <= minSec) {
      return { start: 0, end: round3(total), duration: round3(total) };
    }

    const effMax = Math.min(maxSec, total);
    let s = Number.isFinite(Number(startSec)) ? Number(startSec) : 0;
    let e = Number.isFinite(Number(endSec)) ? Number(endSec) : Math.min(total, effMax);

    if (moved === 'window') {
      const span = Math.min(effMax, Math.max(minSec, e - s));
      s = Math.max(0, Math.min(total - span, s));
      e = s + span;
      return { start: round3(s), end: round3(e), duration: round3(e - s) };
    }

    s = Math.max(0, Math.min(total, s));
    e = Math.max(0, Math.min(total, e));

    if (moved === 'start') {
      if (e - s < minSec) {
        s = Math.max(0, e - minSec);
        if (e - s < minSec) e = Math.min(total, s + minSec);
      }
      if (e - s > effMax) {
        e = Math.min(total, s + effMax);
      }
    } else if (moved === 'end') {
      if (e - s < minSec) {
        e = Math.min(total, s + minSec);
        if (e - s < minSec) s = Math.max(0, e - minSec);
      }
      if (e - s > effMax) {
        s = Math.max(0, e - effMax);
      }
    } else {
      if (e <= s) e = Math.min(total, s + effMax);
      if (e - s > effMax) e = Math.min(total, s + effMax);
      if (e - s < minSec) {
        e = Math.min(total, s + minSec);
        if (e - s < minSec) s = Math.max(0, e - minSec);
      }
    }

    return {
      start: round3(s),
      end: round3(e),
      duration: round3(Math.max(0, e - s)),
    };
  }

  function round3(n) {
    return Math.round(n * 1000) / 1000;
  }

  function mapQualityToBitrate(qualityId) {
    const key = String(qualityId || 'medium').toLowerCase();
    return (QUALITY_PRESETS[key] || QUALITY_PRESETS.medium).bitrate;
  }

  function stepDownQuality(qualityId) {
    const key = String(qualityId || 'medium').toLowerCase();
    if (key === 'high') return 'medium';
    if (key === 'medium') return 'low';
    return null;
  }

  function estimateVideoBytes(durationSec, qualityId) {
    const dur = Math.max(0, Number(durationSec) || 0);
    const bps = mapQualityToBitrate(qualityId);
    // Konteyner ek yükü (~%8) dahil yaklaşık tahmin
    return Math.round(((dur * bps) / 8) * 1.08);
  }

  /**
   * Video doğrudan yeniden kodlamadan yüklenebilir mi?
   * Koşul: <= 10 sn VE <= 12 MB VE (MP4 veya WebM).
   */
  function canUseRawVideo(fileLike, durationSec) {
    if (!fileLike) return false;
    const size = Number(fileLike.size) || 0;
    const name = String(fileLike.name || '').toLowerCase();
    const mime = String(fileLike.type || '').toLowerCase();
    const dur = Number(durationSec);
    if (!Number.isFinite(dur) || dur <= 0 || dur > LIMITS.MAX_TRIM_SEC + 0.05) return false;
    if (size <= 0 || size > LIMITS.MAX_VIDEO_BYTES) return false;
    const isMp4 = mime === 'video/mp4' || name.endsWith('.mp4');
    const isWebm = mime === 'video/webm' || name.endsWith('.webm');
    return isMp4 || isWebm;
  }

  /**
   * Desteklenmeyen fotoğraf türlerini (HEIC/HEIF/GIF/SVG) erkenden ayırt eder.
   */
  function classifyInputFile(fileLike) {
    if (!fileLike) return { kind: 'unsupported', reason: 'EMPTY' };
    const name = String(fileLike.name || '').toLowerCase();
    const mime = String(fileLike.type || '').toLowerCase();
    const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : '';

    if (ext === 'heic' || ext === 'heif' || mime === 'image/heic' || mime === 'image/heif') {
      return { kind: 'unsupported', reason: 'HEIC_UNSUPPORTED' };
    }
    if (ext === 'gif' || mime === 'image/gif') {
      return { kind: 'unsupported', reason: 'GIF_UNSUPPORTED' };
    }
    if (ext === 'svg' || mime === 'image/svg+xml') {
      return { kind: 'unsupported', reason: 'UNSUPPORTED_TYPE' };
    }
    if (
      ['jpg', 'jpeg', 'png', 'webp'].includes(ext) ||
      ['image/jpeg', 'image/png', 'image/webp'].includes(mime)
    ) {
      return { kind: 'image', ext: ext || 'jpg' };
    }
    if (
      ['mp4', 'webm', 'mov'].includes(ext) ||
      ['video/mp4', 'video/webm', 'video/quicktime'].includes(mime)
    ) {
      if (Number(fileLike.size) > LIMITS.MAX_CLIENT_VIDEO_INPUT_BYTES) {
        return { kind: 'unsupported', reason: 'VIDEO_INPUT_TOO_LARGE' };
      }
      return { kind: 'video', ext: ext || (mime === 'video/quicktime' ? 'mov' : 'mp4') };
    }
    return { kind: 'unsupported', reason: 'UNSUPPORTED_TYPE' };
  }

  /**
   * MediaRecorder için desteklenen en iyi video MIME türünü sırayla seçer.
   */
  function pickSupportedVideoMime(isTypeSupportedFn) {
    const fn =
      typeof isTypeSupportedFn === 'function'
        ? isTypeSupportedFn
        : typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function'
          ? (m) => MediaRecorder.isTypeSupported(m)
          : null;
    if (!fn) return null;
    for (const cand of VIDEO_MIME_CANDIDATES) {
      try {
        if (fn(cand.mime)) return cand;
      } catch (_) {}
    }
    return null;
  }

  function isBrowserVideoEditSupported() {
    if (typeof window === 'undefined' || typeof document === 'undefined') return false;
    if (typeof window.MediaRecorder !== 'function') return false;
    try {
      const testCanvas = document.createElement('canvas');
      if (typeof testCanvas.captureStream !== 'function') return false;
    } catch (_) {
      return false;
    }
    return Boolean(pickSupportedVideoMime());
  }

  function formatSeconds(sec) {
    const s = Math.max(0, Number(sec) || 0);
    const mins = Math.floor(s / 60);
    const rem = s - mins * 60;
    const whole = Math.floor(rem);
    const tenths = Math.floor((rem - whole) * 10);
    return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${tenths}`;
  }

  function formatBytes(bytes) {
    const n = Math.max(0, Number(bytes) || 0);
    if (n < 1024) return `${Math.round(n)} B`;
    if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  }

  // ============================================================================
  // 2) TARAYICI FOTOĞRAF & VİDEO İŞLEME BORU HATTI
  // ============================================================================

  function canvasToBlob(canvas, mime, quality) {
    return new Promise((resolve) => {
      if (!canvas || typeof canvas.toBlob !== 'function') {
        resolve(null);
        return;
      }
      try {
        canvas.toBlob((blob) => resolve(blob || null), mime, quality);
      } catch (_) {
        resolve(null);
      }
    });
  }

  async function encodeCanvasBestImage(canvas, opts = {}) {
    const maxBytes = Number(opts.maxBytes) || LIMITS.MAX_IMAGE_BYTES;
    const webpStartQ = Number(opts.webpQuality) || 0.82;
    const jpegStartQ = Number(opts.jpegQuality) || 0.85;

    // 1) WebP dene
    let blob = await canvasToBlob(canvas, 'image/webp', webpStartQ);
    if (blob && blob.type === 'image/webp') {
      let q = webpStartQ;
      while (blob.size > maxBytes && q > 0.45) {
        q = Math.round((q - 0.1) * 100) / 100;
        const nextBlob = await canvasToBlob(canvas, 'image/webp', q);
        if (!nextBlob) break;
        blob = nextBlob;
      }
      if (blob.size <= maxBytes) {
        return { blob, ext: 'webp', mime: 'image/webp' };
      }
    }

    // 2) Yedek: JPEG
    let jpegBlob = await canvasToBlob(canvas, 'image/jpeg', jpegStartQ);
    let jq = jpegStartQ;
    while (jpegBlob && jpegBlob.size > maxBytes && jq > 0.45) {
      jq = Math.round((jq - 0.1) * 100) / 100;
      const nextJpeg = await canvasToBlob(canvas, 'image/jpeg', jq);
      if (!nextJpeg) break;
      jpegBlob = nextJpeg;
    }
    if (!jpegBlob) {
      throw new Error('IMAGE_ENCODE_FAILED');
    }
    return { blob: jpegBlob, ext: 'jpg', mime: 'image/jpeg' };
  }

  function loadImageViaElement(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('IMAGE_DECODE_FAILED'));
      };
      img.src = url;
    });
  }

  /**
   * Fotoğrafı yön düzelterek (createImageBitmap imageOrientation: 'from-image'),
   * uzun kenarı <=1280px olacak şekilde boyutlandırır ve WebP 0.82 (yedek JPEG 0.85) kodlar.
   */
  async function processImageFile(file) {
    let source = null;
    let closeBitmap = false;
    let srcW = 0;
    let srcH = 0;

    if (typeof createImageBitmap === 'function') {
      try {
        source = await createImageBitmap(file, { imageOrientation: 'from-image' });
        closeBitmap = true;
        srcW = source.width;
        srcH = source.height;
      } catch (_) {
        source = null;
      }
    }
    if (!source) {
      source = await loadImageViaElement(file);
      srcW = source.naturalWidth || source.width;
      srcH = source.naturalHeight || source.height;
    }

    try {
      const dims = computeResizedDimensions(srcW, srcH, LIMITS.MAX_IMAGE_EDGE_PX);
      const canvas = document.createElement('canvas');
      canvas.width = dims.w;
      canvas.height = dims.h;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(source, 0, 0, dims.w, dims.h);

      const encoded = await encodeCanvasBestImage(canvas, {
        maxBytes: LIMITS.MAX_IMAGE_BYTES,
        webpQuality: 0.82,
        jpegQuality: 0.85,
      });
      if (encoded.blob.size > LIMITS.MAX_IMAGE_BYTES) {
        throw new Error('IMAGE_TOO_LARGE');
      }

      return {
        blob: encoded.blob,
        ext: encoded.ext,
        mime: encoded.mime,
        w: dims.w,
        h: dims.h,
        bytes: encoded.blob.size,
        originalBytes: Number(file.size) || 0,
      };
    } finally {
      if (closeBitmap && source && typeof source.close === 'function') {
        try {
          source.close();
        } catch (_) {}
      }
    }
  }

  /**
   * Video dosyasının süre ve piksel boyutlarını tarayıcıda okur.
   */
  function readVideoMetadata(fileOrUrl) {
    return new Promise((resolve, reject) => {
      const isBlob = typeof fileOrUrl !== 'string';
      const url = isBlob ? URL.createObjectURL(fileOrUrl) : fileOrUrl;
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      video.playsInline = true;

      let settled = false;
      const cleanup = () => {
        video.removeAttribute('src');
        try {
          video.load();
        } catch (_) {}
        if (isBlob) {
          URL.revokeObjectURL(url);
        }
      };

      const finish = () => {
        if (settled) return;
        settled = true;
        const duration = Number(video.duration);
        const w = Number(video.videoWidth) || 0;
        const h = Number(video.videoHeight) || 0;
        cleanup();
        if (!Number.isFinite(duration) || duration <= 0 || w <= 0 || h <= 0) {
          reject(new Error('VIDEO_METADATA_INVALID'));
          return;
        }
        resolve({ duration, w, h });
      };

      video.addEventListener('loadedmetadata', () => {
        // Bazı WebM dosyalarında başlangıçta duration Infinity olabilir; kısa seek ile çözeriz
        if (video.duration === Infinity) {
          video.currentTime = 1e6;
          video.addEventListener(
            'timeupdate',
            () => {
              video.currentTime = 0;
              finish();
            },
            { once: true }
          );
        } else {
          finish();
        }
      });

      video.addEventListener('error', () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error('VIDEO_METADATA_ERROR'));
      });

      video.src = url;
    });
  }

  function seekVideo(video, targetSec) {
    return new Promise((resolve) => {
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : targetSec;
      const safeTarget = Math.max(0, Math.min(Math.max(0, dur - 0.04), targetSec));
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        resolve();
      };
      const timer = setTimeout(finish, 1800);
      video.addEventListener(
        'seeked',
        () => {
          clearTimeout(timer);
          finish();
        },
        { once: true }
      );
      try {
        video.currentTime = safeTarget;
      } catch (_) {
        clearTimeout(timer);
        finish();
      }
    });
  }

  /**
   * Mevcut video karesinden <=640px ve <=300 KB kapak karesi (WebP / yedek JPEG) üretir.
   */
  async function captureVideoFrameAsPoster(videoEl, opts = {}) {
    const srcW = Number(videoEl && videoEl.videoWidth) || 640;
    const srcH = Number(videoEl && videoEl.videoHeight) || 360;
    const maxEdge = Number(opts.maxEdge) || LIMITS.MAX_POSTER_EDGE_PX;
    const dims = computeResizedDimensions(srcW, srcH, maxEdge);

    const canvas = document.createElement('canvas');
    canvas.width = dims.w;
    canvas.height = dims.h;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(videoEl, 0, 0, dims.w, dims.h);

    const encoded = await encodeCanvasBestImage(canvas, {
      maxBytes: LIMITS.MAX_POSTER_BYTES,
      webpQuality: 0.8,
      jpegQuality: 0.82,
    });
    return {
      blob: encoded.blob,
      ext: encoded.ext,
      mime: encoded.mime,
      w: dims.w,
      h: dims.h,
      bytes: encoded.blob.size,
      dataUrl: canvas.toDataURL('image/jpeg', 0.72),
    };
  }

  /**
   * Verilen video URL'sinden belirli zaman noktasında kapak karesi çıkarır.
   */
  async function extractPosterAtTime(videoUrl, timeSec = 0) {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.src = videoUrl;

    await new Promise((resolve, reject) => {
      video.addEventListener('loadeddata', () => resolve(), { once: true });
      video.addEventListener('error', () => reject(new Error('POSTER_VIDEO_LOAD_FAILED')), { once: true });
    });

    await seekVideo(video, Math.max(0.05, Number(timeSec) || 0));
    const result = await captureVideoFrameAsPoster(video);
    video.removeAttribute('src');
    try {
      video.load();
    } catch (_) {}
    return result;
  }

  /**
   * Kırpma çubuğu arkasına ~12 küçük kareden oluşan film şeridi üretir.
   */
  async function extractVideoFilmstrip(videoUrl, durationSec, frameCount = 12, signal = null) {
    const count = Math.max(4, Math.min(16, Math.round(frameCount)));
    const frames = [];
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.src = videoUrl;

    try {
      await new Promise((resolve, reject) => {
        video.addEventListener('loadeddata', () => resolve(), { once: true });
        video.addEventListener('error', () => reject(new Error('FILMSTRIP_LOAD_FAILED')), { once: true });
      });

      const canvas = document.createElement('canvas');
      const ratio = (video.videoWidth || 16) / (video.videoHeight || 9);
      canvas.height = 56;
      canvas.width = Math.max(44, Math.min(110, Math.round(56 * ratio)));
      const ctx = canvas.getContext('2d');
      const total = Math.max(0.2, Number(durationSec) || Number(video.duration) || 1);

      for (let i = 0; i < count; i += 1) {
        if (signal && signal.aborted) break;
        const t = ((i + 0.5) / count) * total;
        await seekVideo(video, t);
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        frames.push(canvas.toDataURL('image/jpeg', 0.55));
      }
      return frames;
    } finally {
      video.removeAttribute('src');
      try {
        video.load();
      } catch (_) {}
    }
  }

  /**
   * Tek geçişli tarayıcı içi video kırpma & yeniden kodlama.
   */
  async function runSingleVideoExportPass({
    videoUrl,
    startSec,
    endSec,
    videoW,
    videoH,
    qualityId,
    onProgress,
    signal,
  }) {
    const mimePick = pickSupportedVideoMime();
    if (!mimePick) {
      throw new Error('MEDIARECORDER_UNSUPPORTED');
    }

    const dims = computeVideoExportDimensions(videoW, videoH);
    const bitrate = mapQualityToBitrate(qualityId);
    const clipDuration = Math.max(0.5, endSec - startSec);

    const video = document.createElement('video');
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.src = videoUrl;

    const canvas = document.createElement('canvas');
    canvas.width = dims.w;
    canvas.height = dims.h;
    const ctx = canvas.getContext('2d');

    const cleanupMedia = (stream) => {
      try {
        video.pause();
      } catch (_) {}
      video.removeAttribute('src');
      try {
        video.load();
      } catch (_) {}
      if (stream && typeof stream.getTracks === 'function') {
        stream.getTracks().forEach((tr) => {
          try {
            tr.stop();
          } catch (_) {}
        });
      }
    };

    await new Promise((resolve, reject) => {
      video.addEventListener('loadeddata', () => resolve(), { once: true });
      video.addEventListener('error', () => reject(new Error('EXPORT_VIDEO_LOAD_FAILED')), { once: true });
    });

    if (signal && signal.aborted) {
      cleanupMedia(null);
      throw new Error('ABORTED');
    }

    await seekVideo(video, startSec);
    ctx.drawImage(video, 0, 0, dims.w, dims.h);

    const stream = canvas.captureStream(LIMITS.EXPORT_FPS);
    const chunks = [];
    let recorder;
    try {
      recorder = new MediaRecorder(stream, {
        mimeType: mimePick.mime,
        videoBitsPerSecond: bitrate,
      });
    } catch (_) {
      recorder = new MediaRecorder(stream, { videoBitsPerSecond: bitrate });
    }

    return new Promise((resolve, reject) => {
      let stopped = false;
      let rafId = null;
      let rvfcId = null;
      const startedWall = performance.now();

      const stopRecording = (reasonErr = null) => {
        if (stopped) return;
        stopped = true;
        if (rafId !== null) cancelAnimationFrame(rafId);
        if (rvfcId !== null && typeof video.cancelVideoFrameCallback === 'function') {
          try {
            video.cancelVideoFrameCallback(rvfcId);
          } catch (_) {}
        }
        try {
          video.pause();
        } catch (_) {}

        if (reasonErr) {
          try {
            if (recorder.state !== 'inactive') recorder.stop();
          } catch (_) {}
          cleanupMedia(stream);
          reject(reasonErr);
          return;
        }
        try {
          if (recorder.state !== 'inactive') {
            recorder.stop();
          } else {
            cleanupMedia(stream);
            const blob = new Blob(chunks, { type: mimePick.mime.split(';')[0] });
            resolve({
              blob,
              ext: mimePick.ext,
              mime: mimePick.mime.split(';')[0],
              w: dims.w,
              h: dims.h,
              durationMs: Math.round(clipDuration * 1000),
              qualityId,
            });
          }
        } catch (err) {
          cleanupMedia(stream);
          reject(err);
        }
      };

      const onAbort = () => stopRecording(new Error('ABORTED'));
      if (signal) {
        if (signal.aborted) {
          onAbort();
          return;
        }
        signal.addEventListener('abort', onAbort, { once: true });
      }

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      recorder.onerror = () => {
        if (signal) signal.removeEventListener('abort', onAbort);
        stopRecording(new Error('MEDIARECORDER_ERROR'));
      };

      recorder.onstop = async () => {
        if (signal) signal.removeEventListener('abort', onAbort);
        cleanupMedia(stream);
        if (signal && signal.aborted) return;
        const baseMime = (recorder.mimeType || mimePick.mime || 'video/webm').split(';')[0];
        const ext = baseMime.includes('mp4') ? 'mp4' : 'webm';
        const durationMs = Math.round(clipDuration * 1000);
        let blob = new Blob(chunks, { type: baseMime });

        // WebM çıktısında eksik EBML Duration + Cues bilgisini istemcide yama ile yaz
        if (ext === 'webm' && typeof window !== 'undefined' && window.WebmDurationFix && typeof window.WebmDurationFix.patchWebmDuration === 'function') {
          try {
            const arr = await blob.arrayBuffer();
            const patched = window.WebmDurationFix.patchWebmDuration(new Uint8Array(arr), durationMs);
            if (patched && patched.patched && patched.buffer) {
              blob = new Blob([patched.buffer], { type: baseMime });
            }
          } catch (_) {}
        }

        resolve({
          blob,
          ext,
          mime: baseMime,
          w: dims.w,
          h: dims.h,
          durationMs,
          qualityId,
        });
      };

      const drawAndCheck = () => {
        if (stopped) return;
        ctx.drawImage(video, 0, 0, dims.w, dims.h);
        const elapsedClip = Math.max(0, video.currentTime - startSec);
        const pct = Math.min(99, Math.round((elapsedClip / clipDuration) * 100));
        const remainingSec = Math.max(0, Math.ceil(clipDuration - elapsedClip));
        if (typeof onProgress === 'function') {
          onProgress({ percent: pct, remainingSec, qualityId });
        }

        const wallElapsed = (performance.now() - startedWall) / 1000;
        if (video.currentTime >= endSec - 0.02 || video.ended || wallElapsed > clipDuration + 4) {
          stopRecording(null);
          return;
        }

        if (typeof video.requestVideoFrameCallback === 'function') {
          rvfcId = video.requestVideoFrameCallback(drawAndCheck);
        } else {
          rafId = requestAnimationFrame(drawAndCheck);
        }
      };

      recorder.start(250);
      const playPromise = video.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            drawAndCheck();
          })
          .catch(() => {
            stopRecording(new Error('VIDEO_PLAY_BLOCKED'));
          });
      } else {
        drawAndCheck();
      }
    });
  }

  /**
   * Kırpılmış videoyu dışa aktarır. Çıktı >12 MB olursa kaliteyi 1 kademe düşürüp
   * 1 kez otomatik yeniden dener; yine aşarsa VIDEO_OUTPUT_TOO_LARGE fırlatır.
   */
  async function exportTrimmedVideo(params) {
    const first = await runSingleVideoExportPass(params);
    if (first.blob.size <= LIMITS.MAX_VIDEO_BYTES) {
      return { ...first, retriedLowerQuality: false };
    }

    const lowerQuality = stepDownQuality(params.qualityId || 'medium');
    if (!lowerQuality) {
      throw new Error('VIDEO_OUTPUT_TOO_LARGE');
    }

    if (typeof params.onRetryLowerQuality === 'function') {
      params.onRetryLowerQuality(lowerQuality);
    }

    const second = await runSingleVideoExportPass({
      ...params,
      qualityId: lowerQuality,
    });
    if (second.blob.size > LIMITS.MAX_VIDEO_BYTES) {
      throw new Error('VIDEO_OUTPUT_TOO_LARGE');
    }
    return { ...second, retriedLowerQuality: true };
  }

  return {
    LIMITS,
    QUALITY_PRESETS,
    computeResizedDimensions,
    computeVideoExportDimensions,
    clampTrimWindow,
    mapQualityToBitrate,
    stepDownQuality,
    estimateVideoBytes,
    canUseRawVideo,
    classifyInputFile,
    pickSupportedVideoMime,
    isBrowserVideoEditSupported,
    formatSeconds,
    formatBytes,
    processImageFile,
    readVideoMetadata,
    captureVideoFrameAsPoster,
    extractPosterAtTime,
    extractVideoFilmstrip,
    exportTrimmedVideo,
  };
});
