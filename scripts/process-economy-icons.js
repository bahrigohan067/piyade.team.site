#!/usr/bin/env node
/**
 * ==============================================================================
 * 🎨 PIYADE WORLD — BORSA İKON GÖRSELİ ŞEFFAFLAŞTIRMA VE WEBP ÜRETİM BETİĞİ
 * ==============================================================================
 * - Kaynak: assets-source/economy-icons/{piyasa,portfoy,oyunlar,cuzdan,siralama}.jpg
 * - Sorun: JPG kaynaklarında "şeffaf" dama deseni piksel olarak gömülüdür.
 * - Sıfır yeni npm paketi: Yerleşik başsız Chrome Canvas 2D (CDP) kullanarak:
 *   1) Kenarlardan sel doldurma (flood fill) ile dış dama karolarını ve yarı şeffaf
 *      mor duman alanlarını madalyon dış siyah konturuna dokunmadan tespit eder.
 *   2) İç kapalı dama ceplerini (zincir halkaları arası) otomatik bulup temizler.
 *   3) Mor duman bölgesinde Porter-Duff renk ayrıştırma (R-G, B-G) ile dama karo
 *      parlaklığını matematiksel olarak yok eder; 1-2 px kenar yumuşatması uygular.
 *   4) Sınır kutusuna kırpar, kare tuvale ortalar ve 512/256/128/64 px şeffaf WebP
 *      dosyalarını public/img/economy/{ad}-{boyut}.webp olarak kaydeder.
 *   5) İsteğe bağlı (--verify=<yol>) siyah, koyu mor ve açık zeminlerde birleştirilmiş
 *      doğrulama görseli ve kenar dama-kalıntı piksel istatistiği üretir.
 * ==============================================================================
 */

'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const DEFAULT_SRC_DIR = path.join(ROOT_DIR, 'assets-source', 'economy-icons');
const DEFAULT_OUT_DIR = path.join(ROOT_DIR, 'public', 'img', 'economy');

const ICON_NAMES = Object.freeze(['piyasa', 'portfoy', 'oyunlar', 'cuzdan', 'siralama']);
const OUTPUT_SIZES = Object.freeze([512, 256, 128, 64]);

function findChromeBinary() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

class SimpleCdp {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve);
      this.ws.addEventListener('error', reject);
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || 'CDP error'));
        else resolve(msg.result);
      }
    });
  }

  async send(method, params = {}) {
    await this.ready;
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  close() {
    try {
      this.ws.close();
    } catch (_) {}
  }
}

/**
 * Tarayıcı içinde çalışan piksel işleme çekirdeği (saf Canvas 2D, sıfır bağımlılık).
 * - Girdi: base64 JPEG veri URL'si ve hedef boyut dizisi.
 * - Çıktı: boyut -> base64 WebP map'i + piksel kalite istatistikleri.
 */
function buildBrowserProcessorScript() {
  return `
  window.processEconomyIcon = async function(dataUrl, sizes) {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image load failed'));
      el.src = dataUrl;
    });

    const W = img.naturalWidth;
    const H = img.naturalHeight;
    const srcCanvas = document.createElement('canvas');
    srcCanvas.width = W;
    srcCanvas.height = H;
    const sctx = srcCanvas.getContext('2d', { willReadFrequently: true });
    sctx.drawImage(img, 0, 0);
    const imgData = sctx.getImageData(0, 0, W, H);
    const d = imgData.data;
    const N = W * H;

    // 0) 4 köşedeki gerçek dama karo parlaklıklarını otomatik ölç (kimi JPG'de gri karo ~150, kiminde ~204!)
    let minCornerGray = 200;
    const cornerPatch = Math.min(48, Math.floor(Math.min(W, H) * 0.08));
    const sampleCorner = (sx, sy) => {
      for (let y = sy; y < sy + cornerPatch; y++) {
        for (let x = sx; x < sx + cornerPatch; x++) {
          const p = (y * W + x) * 4;
          const r = d[p], g = d[p + 1], b = d[p + 2];
          const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
          if (mx - mn <= 16 && mn >= 115 && mn < minCornerGray) {
            minCornerGray = mn;
          }
        }
      }
    };
    sampleCorner(0, 0);
    sampleCorner(W - cornerPatch, 0);
    sampleCorner(0, H - cornerPatch);
    sampleCorner(W - cornerPatch, H - cornerPatch);
    const neutralMinFloor = Math.max(118, minCornerGray - 18);

    // 1) Piksel sınıflandırma yardımcıları (köşe kalibrasyonlu)
    const isNeutralLight = (r, g, b) => {
      const mx = Math.max(r, g, b);
      const mn = Math.min(r, g, b);
      const diff = mx - mn;
      return mn >= neutralMinFloor && diff <= 26;
    };

    // Madalyon dışı mor duman pikseli: dama üzerine binmiş mor duman, siyah kontur (mx < 86) DEĞİL.
    const isExteriorHaze = (r, g, b) => {
      const mx = Math.max(r, g, b);
      const mn = Math.min(r, g, b);
      if (mx < 86) return false; // Siyah dış çizgi bariyeri!
      if (isNeutralLight(r, g, b)) return true;
      // Mor duman (açık veya koyu gri dama karosu üzerinde): B > G + 5 ve G yeterince yüksek
      if (g >= Math.max(62, neutralMinFloor - 56) && b > g + 5 && b >= r - 22) return true;
      // Kenarlardaki koyu ama hâlâ belirgin mor geçiş dumanı
      if (g >= 46 && b - g >= 34 && r - g >= 10 && mn >= 42) return true;
      return false;
    };

    // 2) Kenarlardan başlayan sel doldurma (BFS) ile dış bölge (dama + dış mor duman)
    // state: 0 = madalyon içi (opak), 1 = dış saf dama, 2 = dış duman/geçiş
    const region = new Uint8Array(N);
    const queue = new Int32Array(N);
    let qHead = 0;
    let qTail = 0;

    const tryEnqueueExterior = (idx) => {
      if (region[idx] !== 0) return;
      const p = idx * 4;
      const r = d[p], g = d[p + 1], b = d[p + 2];
      if (isNeutralLight(r, g, b)) {
        region[idx] = 1;
        queue[qTail++] = idx;
      } else if (isExteriorHaze(r, g, b)) {
        region[idx] = 2;
        queue[qTail++] = idx;
      }
    };

    for (let x = 0; x < W; x++) {
      tryEnqueueExterior(x);
      tryEnqueueExterior((H - 1) * W + x);
    }
    for (let y = 0; y < H; y++) {
      tryEnqueueExterior(y * W);
      tryEnqueueExterior(y * W + (W - 1));
    }

    // Dış bölgeden içe doğru yürürken siyah kontur duvar gibi durur
    while (qHead < qTail) {
      const idx = queue[qHead++];
      const x = idx % W;
      const y = (idx - x) / W;
      const neighbors = [
        x > 0 ? idx - 1 : -1,
        x < W - 1 ? idx + 1 : -1,
        y > 0 ? idx - W : -1,
        y < H - 1 ? idx + W : -1,
      ];
      for (let k = 0; k < 4; k++) {
        const nIdx = neighbors[k];
        if (nIdx < 0 || region[nIdx] !== 0) continue;
        const p = nIdx * 4;
        const r = d[p], g = d[p + 1], b = d[p + 2];
        if (isNeutralLight(r, g, b)) {
          region[nIdx] = 1;
          queue[qTail++] = nIdx;
        } else if (isExteriorHaze(r, g, b)) {
          const dx = (x - W * 0.5) / (W * 0.5);
          const dy = (y - H * 0.5) / (H * 0.5);
          const dist = Math.hypot(dx, dy);
          if (dist >= 0.60 || (b - g >= 24 && g >= 88)) {
            region[nIdx] = 2;
            queue[qTail++] = nIdx;
          }
        }
      }
    }

    // 3) Kapalı dama ceplerini tespit et (zincir halkaları arası ve taç/kulp boşlukları)
    const visitedHole = new Uint8Array(N);
    const holeComp = new Int32Array(N);
    for (let i = 0; i < N; i++) {
      if (region[i] !== 0 || visitedHole[i]) continue;
      const p = i * 4;
      const r = d[p], g = d[p + 1], b = d[p + 2];
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      if (mn < neutralMinFloor || mx - mn > 18) continue;

      let hHead = 0, hTail = 0;
      let sumDist = 0;
      let minDist = 99;
      let whiteCount = 0;
      let grayCount = 0;
      visitedHole[i] = 1;
      holeComp[hTail++] = i;

      while (hHead < hTail) {
        const cur = holeComp[hHead++];
        const cx = cur % W, cy = (cur - cx) / W;
        const dist = Math.hypot((cx - W * 0.5) / (W * 0.5), (cy - H * 0.5) / (H * 0.5));
        sumDist += dist;
        if (dist < minDist) minDist = dist;
        const cp = cur * 4;
        const lum = (d[cp] + d[cp + 1] + d[cp + 2]) / 3;
        if (lum >= 232) whiteCount++;
        else if (lum >= neutralMinFloor && lum <= 224) grayCount++;

        const nbs = [
          cx > 0 ? cur - 1 : -1,
          cx < W - 1 ? cur + 1 : -1,
          cy > 0 ? cur - W : -1,
          cy < H - 1 ? cur + W : -1,
        ];
        for (let k = 0; k < 4; k++) {
          const nb = nbs[k];
          if (nb < 0 || region[nb] !== 0 || visitedHole[nb]) continue;
          const np = nb * 4;
          const nr = d[np], ng = d[np + 1], nbv = d[np + 2];
          const nmx = Math.max(nr, ng, nbv), nmn = Math.min(nr, ng, nbv);
          if (nmn >= neutralMinFloor - 4 && nmx - nmn <= 22) {
            visitedHole[nb] = 1;
            holeComp[hTail++] = nb;
          }
        }
      }

      const avgDist = sumDist / Math.max(1, hTail);
      const isCheckerPocket =
        minDist >= 0.54 &&
        avgDist >= 0.64 &&
        ((whiteCount >= 18 && grayCount >= 18) || hTail >= 220);
      if (isCheckerPocket) {
        for (let j = 0; j < hTail; j++) {
          region[holeComp[j]] = 1;
        }
      }
    }

    // 4) Alfa haritası ve Porter-Duff renk ayrıştırma (dama parlaklığını yok etme!)
    const alpha = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const p = i * 4;
      const r = d[p], g = d[p + 1], b = d[p + 2];
      if (region[i] === 0) {
        alpha[i] = 1.0;
      } else if (region[i] === 1) {
        alpha[i] = 0.0;
      } else {
        const rPure = Math.max(0, r - g);
        const bPure = Math.max(0, b - g);
        const chroma = Math.max(rPure, bPure);
        if (chroma < 18) {
          alpha[i] = 0.0;
        } else {
          const a = Math.min(1.0, Math.max(0.0, (chroma - 16) / 160));
          const smoothA = Math.pow(a, 0.92);
          alpha[i] = smoothA;
          const invA = 1 / Math.max(0.18, smoothA);
          const cleanR = Math.min(255, Math.round(rPure * invA * 0.92 + 28));
          const cleanG = Math.min(130, Math.round(Math.max(0, (g - (1 - smoothA) * 215)) * 0.30 + 10));
          const cleanB = Math.min(255, Math.round(bPure * invA * 1.05 + 48));
          d[p] = cleanR;
          d[p + 1] = cleanG;
          d[p + 2] = cleanB;
        }
      }
    }

    // 5) Opak madalyon sınırındaki 2 geçişli açık gri JPG kenar halesi temizleme + 1.5 px tüy
    let alphaCur = alpha;
    for (let pass = 0; pass < 2; pass++) {
      const nextA = new Float32Array(alphaCur);
      for (let y = 1; y < H - 1; y++) {
        for (let x = 1; x < W - 1; x++) {
          const i = y * W + x;
          const a0 = alphaCur[i];
          if (a0 <= 0.02) continue;
          let hasZeroNb = false;
          let sumA = 0;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const na = alphaCur[(y + dy) * W + (x + dx)];
              sumA += na;
              if (na < 0.05) hasZeroNb = true;
            }
          }
          if (hasZeroNb) {
            const p = i * 4;
            const r = d[p], g = d[p + 1], b = d[p + 2];
            const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
            if (mn >= neutralMinFloor - 12 && mx - mn <= 26) {
              // Kenardaki açık nötr gri JPG sıkıştırma halesi -> tamamen sil
              nextA[i] = 0;
            } else if (pass === 1) {
              // 1-2 px yumuşak tüy geçişi
              nextA[i] = a0 * 0.62 + (sumA / 9) * 0.38;
            }
          }
        }
      }
      alphaCur = nextA;
    }
    const alphaSmooth = alphaCur;

    // Çok düşük hayalet alfaları (< 0.04) tamamen sıfırla
    for (let i = 0; i < N; i++) {
      const finalA = alphaSmooth[i] < 0.045 ? 0 : Math.min(1, alphaSmooth[i]);
      d[i * 4 + 3] = Math.round(finalA * 255);
      if (finalA === 0) {
        d[i * 4] = 0;
        d[i * 4 + 1] = 0;
        d[i * 4 + 2] = 0;
      }
    }
    sctx.putImageData(imgData, 0, 0);

    // 6) Kenar dama-kalıntı piksel istatistiği (dış kenar bölgesinde düşük doygunluklu açık piksel oranı)
    let edgeNonZero = 0;
    let edgeResidue = 0;
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        const a = d[i * 4 + 3];
        if (a < 15) continue;
        // Sadece şeffaf komşusu olan sınır piksellerini ölç
        const touchesTrans =
          d[(i - 1) * 4 + 3] < 15 ||
          d[(i + 1) * 4 + 3] < 15 ||
          d[(i - W) * 4 + 3] < 15 ||
          d[(i + W) * 4 + 3] < 15;
        if (!touchesTrans) continue;
        edgeNonZero++;
        const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2];
        const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
        if (mn >= 165 && mx - mn <= 22) {
          edgeResidue++;
        }
      }
    }

    // 7) Sınır kutusuna kırp ve kare tuvale ortala (etrafta %3 güvenlik payı)
    let minX = W, minY = H, maxX = 0, maxY = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (d[(y * W + x) * 4 + 3] >= 18) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }
    const bw = Math.max(1, maxX - minX + 1);
    const bh = Math.max(1, maxY - minY + 1);
    const side = Math.ceil(Math.max(bw, bh) * 1.06);

    const sqCanvas = document.createElement('canvas');
    sqCanvas.width = side;
    sqCanvas.height = side;
    const sqCtx = sqCanvas.getContext('2d');
    const ox = Math.floor((side - bw) / 2);
    const oy = Math.floor((side - bh) / 2);
    sqCtx.drawImage(srcCanvas, minX, minY, bw, bh, ox, oy, bw, bh);

    // 8) 512 / 256 / 128 / 64 px WebP çıktıları (kademeli yüksek kaliteli küçültme)
    const outputs = {};
    for (const sz of sizes) {
      const c = document.createElement('canvas');
      c.width = sz;
      c.height = sz;
      const cx = c.getContext('2d');
      cx.imageSmoothingEnabled = true;
      cx.imageSmoothingQuality = 'high';
      cx.drawImage(sqCanvas, 0, 0, side, side, 0, 0, sz, sz);
      outputs[sz] = c.toDataURL('image/webp', 0.92);
    }

    // Şeffaf oran ve istatistikler
    let transparentPx = 0;
    for (let i = 0; i < N; i++) {
      if (d[i * 4 + 3] === 0) transparentPx++;
    }

    return {
      width: W,
      height: H,
      bbox: { minX, minY, bw, bh, side },
      transparentPct: Number(((transparentPx / N) * 100).toFixed(2)),
      edgePixels: edgeNonZero,
      edgeResiduePixels: edgeResidue,
      edgeResiduePct: edgeNonZero > 0 ? Number(((edgeResidue / edgeNonZero) * 100).toFixed(3)) : 0,
      outputs,
    };
  };

  window.renderVerifySheet = async function(iconEntries) {
    const bgs = [
      { label: 'Siyah (#05020A)', color: '#05020a', text: '#e2e8f0' },
      { label: 'Koyu Mor (#1C0D30)', color: '#1c0d30', text: '#e9d5ff' },
      { label: 'Açık Zemin (#F3F4F6)', color: '#f3f4f6', text: '#1e1b2e' },
    ];
    const cell = 210;
    const pad = 20;
    const labelH = 34;
    const W = pad * 2 + iconEntries.length * cell;
    const H = pad * 2 + bgs.length * (cell + labelH);
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#0b0814';
    ctx.fillRect(0, 0, W, H);

    const imgs = [];
    for (const item of iconEntries) {
      const im = await new Promise((res, rej) => {
        const el = new Image();
        el.onload = () => res(el);
        el.onerror = rej;
        el.src = item.dataUrl;
      });
      imgs.push({ name: item.name, im });
    }

    for (let row = 0; row < bgs.length; row++) {
      const y0 = pad + row * (cell + labelH);
      ctx.fillStyle = bgs[row].color;
      ctx.fillRect(pad, y0, iconEntries.length * cell, cell + labelH);
      ctx.fillStyle = bgs[row].text;
      ctx.font = 'bold 14px sans-serif';
      ctx.fillText(bgs[row].label, pad + 12, y0 + 22);
      for (let col = 0; col < imgs.length; col++) {
        const x0 = pad + col * cell + 15;
        ctx.drawImage(imgs[col].im, x0, y0 + labelH + 8, cell - 30, cell - 30);
        ctx.fillStyle = bgs[row].text;
        ctx.font = '12px sans-serif';
        ctx.fillText(imgs[col].name, x0 + 6, y0 + cell + labelH - 6);
      }
    }
    return c.toDataURL('image/png');
  };
  `;
}

async function processEconomyIcons({
  srcDir = DEFAULT_SRC_DIR,
  outDir = DEFAULT_OUT_DIR,
  verifyOutPath = null,
  sizes = OUTPUT_SIZES,
} = {}) {
  const chromeBin = findChromeBinary();
  if (!chromeBin) {
    throw new Error('Başsız Chrome/Edge bulunamadı; CHROME_PATH ortam değişkenini ayarlayın.');
  }

  for (const name of ICON_NAMES) {
    const srcPath = path.join(srcDir, `${name}.jpg`);
    if (!fs.existsSync(srcPath)) {
      throw new Error(`Kaynak ikon eksik: ${srcPath}`);
    }
  }

  fs.mkdirSync(outDir, { recursive: true });
  const tmpProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'eco-icons-chrome-'));
  const port = 9550 + Math.floor(Math.random() * 350);

  const chrome = spawn(
    chromeBin,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${tmpProfile}`,
      'about:blank',
    ],
    { stdio: 'ignore' }
  );

  let cdp = null;
  try {
    let wsUrl = null;
    for (let i = 0; i < 45 && !wsUrl; i++) {
      await new Promise((r) => setTimeout(r, 180));
      try {
        const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
        const target = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (target) wsUrl = target.webSocketDebuggerUrl;
      } catch (_) {}
    }
    if (!wsUrl) throw new Error('Başsız Chrome CDP bağlantısı kurulamadı.');

    cdp = new SimpleCdp(wsUrl);
    await cdp.send('Runtime.enable');
    await cdp.send('Runtime.evaluate', { expression: buildBrowserProcessorScript() });

    const report = [];
    const verifyEntries = [];

    for (const name of ICON_NAMES) {
      const srcPath = path.join(srcDir, `${name}.jpg`);
      const b64 = fs.readFileSync(srcPath).toString('base64');
      const dataUrl = `data:image/jpeg;base64,${b64}`;
      const evalRes = await cdp.send('Runtime.evaluate', {
        expression: `window.processEconomyIcon(${JSON.stringify(dataUrl)}, ${JSON.stringify(sizes)})`,
        awaitPromise: true,
        returnByValue: true,
      });
      if (evalRes.exceptionDetails) {
        throw new Error(`İkon işleme hatası (${name}): ${evalRes.exceptionDetails.text}`);
      }
      const res = evalRes.result.value;
      const files = [];
      for (const sz of sizes) {
        const outUrl = res.outputs[sz];
        const rawB64 = String(outUrl || '').replace(/^data:image\/webp;base64,/, '');
        const buf = Buffer.from(rawB64, 'base64');
        const outFile = path.join(outDir, `${name}-${sz}.webp`);
        fs.writeFileSync(outFile, buf);
        files.push({ size: sz, file: outFile, bytes: buf.length });
      }
      verifyEntries.push({ name, dataUrl: res.outputs[256] || res.outputs[sizes[0]] });
      report.push({
        name,
        transparentPct: res.transparentPct,
        edgePixels: res.edgePixels,
        edgeResiduePixels: res.edgeResiduePixels,
        edgeResiduePct: res.edgeResiduePct,
        bbox: res.bbox,
        files,
      });
    }

    if (verifyOutPath) {
      const vEval = await cdp.send('Runtime.evaluate', {
        expression: `window.renderVerifySheet(${JSON.stringify(verifyEntries)})`,
        awaitPromise: true,
        returnByValue: true,
      });
      const pngB64 = String(vEval.result.value || '').replace(/^data:image\/png;base64,/, '');
      fs.mkdirSync(path.dirname(verifyOutPath), { recursive: true });
      fs.writeFileSync(verifyOutPath, Buffer.from(pngB64, 'base64'));
    }

    return report;
  } finally {
    if (cdp) cdp.close();
    try {
      chrome.kill();
    } catch (_) {}
    try {
      fs.rmSync(tmpProfile, { recursive: true, force: true });
    } catch (_) {}
  }
}

if (require.main === module) {
  const verifyArg = process.argv.find((a) => a.startsWith('--verify='));
  const verifyOutPath = verifyArg ? verifyArg.slice('--verify='.length) : null;
  processEconomyIcons({ verifyOutPath })
    .then((report) => {
      console.log('=== PIYADE BORSA İKON İŞLEME RAPORU ===');
      for (const item of report) {
        const sizeSummary = item.files.map((f) => `${f.size}px:${(f.bytes / 1024).toFixed(1)}KB`).join(', ');
        console.log(
          `✅ ${item.name.padEnd(9)} | şeffaf: %${item.transparentPct} | kenar kalıntı: %${item.edgeResiduePct} (${item.edgeResiduePixels}/${item.edgePixels}) | ${sizeSummary}`
        );
      }
      if (verifyOutPath) {
        console.log(`🖼️ Doğrulama tablosu kaydedildi: ${verifyOutPath}`);
      }
      process.exit(0);
    })
    .catch((err) => {
      console.error('❌ İkon işleme başarısız:', err.message);
      process.exit(1);
    });
}

module.exports = {
  ICON_NAMES,
  OUTPUT_SIZES,
  processEconomyIcons,
};
