#!/usr/bin/env node
/**
 * ==============================================================================
 * 🎫 PIYADE WORLD — KAZI KAZAN BİLET GÖRSELİ TEMİZLEME VE KOORDİNAT ÖLÇÜM BETİĞİ
 * ==============================================================================
 * - Kaynak: assets-source/kazi-kazan/bilet.webp
 * - Sıfır yeni npm paketi: Yerleşik başsız Chrome Canvas 2D (CDP) kullanarak:
 *   1) Sol kenardaki dikey barkodu (588276 967829) sağdaki simetrik gümüş zincir
 *      ve koyu obsidyen kenarlığı yumuşak geçişle aynalayarak tamamen siler.
 *   2) Alt bölgedeki (y >= ~82%) bozuk "Pi-Coin" yazısını, "18+" rozetini,
 *      alt barkodu, "PRİZE 1 (18SBIKOP)" ve "SERIALN7789" damgalarını tamamen
 *      temizler; yerine üst köşedeki orijinal gotik köşe kalkanları ve zincir
 *      çerçevesiyle simetrik, temiz bir obsidyen alt panel (canlı Pi_COİN +
 *      Kraliyet Çarpanı için) yerleştirir.
 *   3) 3×3 gümüş folyo hücrelerinin piksel parlaklığından tam yüzde (%) iç
 *      koordinatlarını ölçer ve orta hücreden temiz folyo dokusunu kırpar.
 *   4) Çıktılar:
 *      - public/img/economy/kazikazan/ticket-bg.webp (1x: 571×1024)
 *      - public/img/economy/kazikazan/ticket-bg-2x.webp (2x: 768×1376)
 *      - public/img/economy/kazikazan/foil-cell.webp (256×256 folyo dokusu)
 *   5) Temizlik doğrulaması: eski barkod / 18+ / PRIZE / SERIAL bölgelerinde
 *      beyaz veya parlak kırmızı kalıntı piksel kalmadığını raporlar.
 * ==============================================================================
 */

'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const DEFAULT_SRC = path.join(ROOT_DIR, 'assets-source', 'kazi-kazan', 'bilet.webp');
const DEFAULT_OUT_DIR = path.join(ROOT_DIR, 'public', 'img', 'economy', 'kazikazan');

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

function buildBrowserScript() {
  return `
  window.processScratchTicket = async function(dataUrl) {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image load failed'));
      el.src = dataUrl;
    });

    const W = img.naturalWidth;
    const H = img.naturalHeight;

    // 1) Orijinal görüntüyü çalışma tuvaline al
    const origCanvas = document.createElement('canvas');
    origCanvas.width = W;
    origCanvas.height = H;
    const octx = origCanvas.getContext('2d', { willReadFrequently: true });
    octx.drawImage(img, 0, 0);
    const origData = octx.getImageData(0, 0, W, H);
    const od = origData.data;

    // 2) 3x3 gümüş folyo hücrelerinin tam piksel sınırlarını ölç
    // Hücre içi (parlak gümüş + içindeki mor taç/elmas) koyu boşluktan (lum < 65) keskin biçimde ayrılır.
    const isCellInterior = (x, y) => {
      const p = (y * W + x) * 4;
      const r = od[p], g = od[p + 1], b = od[p + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      return lum >= 112 || (b >= 115 && r >= 85 && lum >= 78);
    };

    // Grid tarama bölgesi: x [10%..90%], y [42.5%..82%]
    const gx0 = Math.floor(W * 0.10);
    const gx1 = Math.ceil(W * 0.90);
    const gy0 = Math.floor(H * 0.425);
    const gy1 = Math.ceil(H * 0.82);

    // Yatay ve dikey projeksiyonlardan 3 sütun ve 3 satır aralığını bul
    const colCounts = new Int32Array(W);
    const rowCounts = new Int32Array(H);
    for (let y = gy0; y < gy1; y++) {
      for (let x = gx0; x < gx1; x++) {
        if (isCellInterior(x, y)) {
          colCounts[x]++;
          rowCounts[y]++;
        }
      }
    }

    function findSegments(arr, start, end, threshold, minWidth, mergeGap) {
      const raw = [];
      let inSeg = false;
      let segStart = 0;
      for (let i = start; i < end; i++) {
        if (arr[i] >= threshold) {
          if (!inSeg) { inSeg = true; segStart = i; }
        } else if (inSeg) {
          raw.push([segStart, i - 1]);
          inSeg = false;
        }
      }
      if (inSeg) raw.push([segStart, end - 1]);

      // Küçük boşlukları birleştir (mor taç/elmas kesintileri için)
      const merged = [];
      for (const seg of raw) {
        if (merged.length && seg[0] - merged[merged.length - 1][1] <= mergeGap) {
          merged[merged.length - 1][1] = seg[1];
        } else {
          merged.push([seg[0], seg[1]]);
        }
      }
      return merged.filter((s) => s[1] - s[0] + 1 >= minWidth);
    }

    const colSegs = findSegments(colCounts, gx0, gx1, Math.floor((gy1 - gy0) * 0.40), Math.floor(W * 0.14), 16);
    const rowSegs = findSegments(rowCounts, gy0, gy1, Math.floor((gx1 - gx0) * 0.40), Math.floor(H * 0.075), 16);

    // Her hücrenin kendi iç sınırlarını rafine et (süslü koyu dış çerçevenin hemen içi)
    const cellsPx = [];
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const [cx0, cx1] = colSegs[c] || [Math.round(W * (0.14 + c * 0.265)), Math.round(W * (0.335 + c * 0.265))];
        const [ry0, ry1] = rowSegs[r] || [Math.round(H * (0.448 + r * 0.128)), Math.round(H * (0.548 + r * 0.128))];

        const localW = cx1 - cx0 + 1;
        const localH = ry1 - ry0 + 1;
        let xMin = cx0, xMax = cx1, yMin = ry0, yMax = ry1;

        for (let x = cx0; x <= cx1; x++) {
          let cnt = 0;
          for (let y = ry0; y <= ry1; y++) if (isCellInterior(x, y)) cnt++;
          if (cnt >= localH * 0.62) { xMin = x; break; }
        }
        for (let x = cx1; x >= cx0; x--) {
          let cnt = 0;
          for (let y = ry0; y <= ry1; y++) if (isCellInterior(x, y)) cnt++;
          if (cnt >= localH * 0.62) { xMax = x; break; }
        }
        for (let y = ry0; y <= ry1; y++) {
          let cnt = 0;
          for (let x = cx0; x <= cx1; x++) if (isCellInterior(x, y)) cnt++;
          if (cnt >= localW * 0.62) { yMin = y; break; }
        }
        for (let y = ry1; y >= ry0; y--) {
          let cnt = 0;
          for (let x = cx0; x <= cx1; x++) if (isCellInterior(x, y)) cnt++;
          if (cnt >= localW * 0.62) { yMax = y; break; }
        }

        // Süslü metal çerçevenin iç köşe dişlerini örtmeden tam iç alana oturt (+2px içe)
        const inset = 2;
        cellsPx.push({
          index: r * 3 + c,
          row: r,
          col: c,
          x: xMin + inset,
          y: yMin + inset,
          w: Math.max(24, xMax - xMin + 1 - inset * 2),
          h: Math.max(24, yMax - yMin + 1 - inset * 2),
        });
      }
    }

    // 3) Temiz folyo dokusunu orta hücreden (index 4) kırp -> 256×256 WebP
    const midCell = cellsPx[4];
    const foilCanvas = document.createElement('canvas');
    foilCanvas.width = 256;
    foilCanvas.height = 256;
    const fctx = foilCanvas.getContext('2d');
    fctx.imageSmoothingEnabled = true;
    fctx.imageSmoothingQuality = 'high';
    fctx.drawImage(
      origCanvas,
      midCell.x,
      midCell.y,
      midCell.w,
      midCell.h,
      0,
      0,
      256,
      256
    );
    const foilWebp = foilCanvas.toDataURL('image/webp', 0.92);

    // 4) Temiz bilet tuvalini oluştur
    const workCanvas = document.createElement('canvas');
    workCanvas.width = W;
    workCanvas.height = H;
    const ctx = workCanvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(origCanvas, 0, 0);

    // 4a) SOL DİKEY BARKODU TEMİZLE
    // Önce sol şeritte (x < 11%, y 58%..84%) parlak beyaz kutu sınırlarını otomatik tespit et
    let bcX0 = W, bcX1 = 0, bcY0 = H, bcY1 = 0;
    const scanMaxX = Math.floor(W * 0.11);
    const scanMinY = Math.floor(H * 0.58);
    const scanMaxY = Math.ceil(H * 0.84);
    for (let y = scanMinY; y < scanMaxY; y++) {
      for (let x = 0; x < scanMaxX; x++) {
        const p = (y * W + x) * 4;
        const r = od[p], g = od[p + 1], b = od[p + 2];
        if (Math.min(r, g, b) >= 195 && Math.max(r, g, b) - Math.min(r, g, b) <= 25) {
          if (x < bcX0) bcX0 = x;
          if (x > bcX1) bcX1 = x;
          if (y < bcY0) bcY0 = y;
          if (y > bcY1) bcY1 = y;
        }
      }
    }

    // Barkod bulunduysa, 1. hücre sütununun dış çerçevesine (row 2 col 0) dokunmadan sol şeridi
    // sağ kenarın yatay aynası ile kusursuz değiştir (yumuşak tüy geçişli)
    const leftCellOuterX = Math.max(0, cellsPx[6].x - Math.round(W * 0.032));
    const patchX0 = 0;
    const patchX1 = Math.min(leftCellOuterX, Math.max(bcX1 + 10, Math.round(W * 0.098)));
    const patchY0 = Math.max(0, (bcY0 < H ? bcY0 : Math.round(H * 0.64)) - 14);
    const patchY1 = Math.min(H - 1, (bcY1 > 0 ? bcY1 : Math.round(H * 0.805)) + 14);

    // Sağ kenardan (W - 1 - x) yatay aynalı şerit kopyala + 8px yumuşak kenar geçişi
    const wData = ctx.getImageData(0, 0, W, H);
    const wd = wData.data;
    const featherY = 12;
    const featherRight = 8;
    for (let y = patchY0; y <= patchY1; y++) {
      let wy = 1;
      if (y - patchY0 < featherY) wy = (y - patchY0) / featherY;
      else if (patchY1 - y < featherY) wy = (patchY1 - y) / featherY;
      for (let x = patchX0; x <= patchX1; x++) {
        let wx = 1;
        if (patchX1 - x < featherRight) wx = (patchX1 - x) / featherRight;
        const alpha = Math.max(0, Math.min(1, wx * wy));
        const srcX = W - 1 - x;
        const dp = (y * W + x) * 4;
        const sp = (y * W + srcX) * 4;
        wd[dp] = Math.round(wd[dp] * (1 - alpha) + od[sp] * alpha);
        wd[dp + 1] = Math.round(wd[dp + 1] * (1 - alpha) + od[sp + 1] * alpha);
        wd[dp + 2] = Math.round(wd[dp + 2] * (1 - alpha) + od[sp + 2] * alpha);
        wd[dp + 3] = 255;
      }
    }
    ctx.putImageData(wData, 0, 0);

    // 4b) ALT BÖLGEYİ TAMAMEN TEMİZLE VE SİMETRİK OBSİDYEN ÇERÇEVE OLUŞTUR
    // 3. satır hücre dış çerçevesinin hemen altı: cellsPx[6].y + cellsPx[6].h + ~14px
    const row3Bottom = Math.max(
      cellsPx[6].y + cellsPx[6].h,
      cellsPx[7].y + cellsPx[7].h,
      cellsPx[8].y + cellsPx[8].h
    );
    const bottomCleanStartY = Math.min(Math.round(H * 0.822), row3Bottom + Math.round(H * 0.017));

    // Önce alt bölgeyi derin obsidyen + yumuşak mor parlama ile temizle (18+, alt barkod, PRIZE, SERIAL, Pi-Coin hepsi silinir)
    ctx.save();
    const bgGrad = ctx.createLinearGradient(0, bottomCleanStartY, 0, H);
    bgGrad.addColorStop(0, '#090412');
    bgGrad.addColorStop(0.5, '#07030f');
    bgGrad.addColorStop(1, '#05020b');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, bottomCleanStartY, W, H - bottomCleanStartY);

    // Üst sınırda 12px yumuşak kaynaşma (3. satırın hemen altındaki doğal mor dumanla bütünleşir)
    const topFade = ctx.createLinearGradient(0, bottomCleanStartY - 10, 0, bottomCleanStartY + 14);
    topFade.addColorStop(0, 'rgba(9, 4, 18, 0)');
    topFade.addColorStop(0.65, 'rgba(9, 4, 18, 0.88)');
    topFade.addColorStop(1, 'rgba(9, 4, 18, 1)');
    ctx.fillStyle = topFade;
    ctx.fillRect(0, bottomCleanStartY - 10, W, 24);
    ctx.restore();

    // Sol ve sağ dikey gümüş zincir kenarlıklarını (temiz y = 48%..62% aralığından) aşağı doğru uzat
    const chainSrcY = Math.round(H * 0.48);
    const chainSrcH = Math.round(H * 0.13);
    const chainEdgeW = Math.round(W * 0.062);
    const cornerH = Math.round(H * 0.094);
    const cornerW = Math.round(W * 0.165);
    const chainDestEndY = H - Math.round(cornerH * 0.62);

    for (let dy = bottomCleanStartY - 4; dy < chainDestEndY; dy += chainSrcH) {
      const sliceH = Math.min(chainSrcH, chainDestEndY - dy);
      ctx.drawImage(origCanvas, W - chainEdgeW, chainSrcY, chainEdgeW, sliceH, W - chainEdgeW, dy, chainEdgeW, sliceH);
      ctx.save();
      ctx.translate(chainEdgeW, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(origCanvas, W - chainEdgeW, chainSrcY, chainEdgeW, sliceH, 0, dy, chainEdgeW, sliceH);
      ctx.restore();
    }

    // Dikey zincirlerin iç kenarını obsidyene yumuşakça erit (sert dikiş izi kalmaz)
    ctx.save();
    const leftEdgeFade = ctx.createLinearGradient(chainEdgeW - 10, 0, chainEdgeW + 2, 0);
    leftEdgeFade.addColorStop(0, 'rgba(8, 4, 16, 0)');
    leftEdgeFade.addColorStop(1, 'rgba(8, 4, 16, 1)');
    ctx.fillStyle = leftEdgeFade;
    ctx.fillRect(chainEdgeW - 10, bottomCleanStartY, 14, chainDestEndY - bottomCleanStartY);

    const rightEdgeFade = ctx.createLinearGradient(W - chainEdgeW - 2, 0, W - chainEdgeW + 10, 0);
    rightEdgeFade.addColorStop(0, 'rgba(8, 4, 16, 1)');
    rightEdgeFade.addColorStop(1, 'rgba(8, 4, 16, 0)');
    ctx.fillStyle = rightEdgeFade;
    ctx.fillRect(W - chainEdgeW - 2, bottomCleanStartY, 14, chainDestEndY - bottomCleanStartY);
    ctx.restore();

    // Alt yatay zincir şeridi (yalnızca saf yatay zincir bölgesi: x = 19.5%..34%, y = 0..2.4%)
    const hChainSrcX = Math.round(W * 0.195);
    const hChainSrcW = Math.round(W * 0.145);
    const hChainH = Math.round(H * 0.025);
    ctx.save();
    ctx.translate(0, H);
    ctx.scale(1, -1);
    for (let dx = cornerW - 18; dx < W - cornerW + 18; dx += hChainSrcW) {
      const segW = Math.min(hChainSrcW, W - cornerW + 18 - dx);
      ctx.drawImage(origCanvas, hChainSrcX, 0, segW, hChainH, dx, 0, segW, hChainH);
    }
    // Sol ve sağ alt köşe kalkanlarını orijinal üst köşe kalkanlarının dikey aynası olarak yerleştir
    ctx.drawImage(origCanvas, 0, 0, cornerW, cornerH, 0, 0, cornerW, cornerH);
    ctx.drawImage(origCanvas, W - cornerW, 0, cornerW, cornerH, W - cornerW, 0, cornerW, cornerH);
    ctx.restore();

    // Alt iç panel için zarif, sade gotik çerçeve yuvası (içine kodla Pi_COİN + Çarpan yerleşecek)
    const footerBox = {
      x: Math.round(W * 0.088),
      y: bottomCleanStartY + Math.round(H * 0.014),
      w: Math.round(W * 0.824),
      h: H - (bottomCleanStartY + Math.round(H * 0.014)) - Math.round(H * 0.036),
    };

    ctx.save();
    // Hafif mor iç ışıma
    const glow = ctx.createRadialGradient(
      W / 2,
      footerBox.y + footerBox.h / 2,
      10,
      W / 2,
      footerBox.y + footerBox.h / 2,
      footerBox.w * 0.58
    );
    glow.addColorStop(0, 'rgba(139, 92, 246, 0.22)');
    glow.addColorStop(0.65, 'rgba(30, 14, 54, 0.35)');
    glow.addColorStop(1, 'rgba(7, 4, 14, 0.92)');

    const drawRoundedRect = (x, y, w, h, r) => {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + w - r, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + r);
      ctx.lineTo(x + w, y + h - r);
      ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      ctx.lineTo(x + r, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - r);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
      ctx.closePath();
    };

    drawRoundedRect(footerBox.x, footerBox.y, footerBox.w, footerBox.h, 12);
    ctx.fillStyle = '#0c0717';
    ctx.fill();
    ctx.fillStyle = glow;
    ctx.fill();

    // Dış gümüş-mor çerçeve çizgisi
    const borderGrad = ctx.createLinearGradient(footerBox.x, footerBox.y, footerBox.x + footerBox.w, footerBox.y + footerBox.h);
    borderGrad.addColorStop(0, 'rgba(203, 213, 225, 0.45)');
    borderGrad.addColorStop(0.5, 'rgba(168, 85, 247, 0.65)');
    borderGrad.addColorStop(1, 'rgba(203, 213, 225, 0.45)');
    ctx.strokeStyle = borderGrad;
    ctx.lineWidth = 2;
    ctx.stroke();

    // İnce iç çerçeve
    drawRoundedRect(footerBox.x + 4, footerBox.y + 4, footerBox.w - 8, footerBox.h - 8, 9);
    ctx.strokeStyle = 'rgba(216, 180, 254, 0.18)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Üst orta küçük mor elmas süsü
    const mx = footerBox.x + footerBox.w / 2;
    const my = footerBox.y;
    ctx.beginPath();
    ctx.moveTo(mx, my - 6);
    ctx.lineTo(mx + 8, my);
    ctx.lineTo(mx, my + 6);
    ctx.lineTo(mx - 8, my);
    ctx.closePath();
    ctx.fillStyle = '#a855f7';
    ctx.fill();
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();

    // 5) Temizlik piksel doğrulaması (eski kirli bölgelerde beyaz barkod / kırmızı 18+ kalmamalı!)
    const finalImg = ctx.getImageData(0, 0, W, H).data;
    const checkZone = (name, rx0, ry0, rx1, ry1) => {
      const x0 = Math.floor(W * rx0), x1 = Math.ceil(W * rx1);
      const y0 = Math.floor(H * ry0), y1 = Math.ceil(H * ry1);
      let brightWhite = 0;
      let brightRed = 0;
      let total = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const p = (y * W + x) * 4;
          const r = finalImg[p], g = finalImg[p + 1], b = finalImg[p + 2];
          total++;
          if (r > 215 && g > 215 && b > 215) brightWhite++;
          if (r > 180 && g < 70 && b < 70) brightRed++;
        }
      }
      return { name, total, brightWhite, brightRed };
    };

    const audit = [
      checkZone('leftBarcode', 0.015, 0.645, 0.085, 0.798),
      checkZone('badge18Plus', 0.070, 0.900, 0.145, 0.948),
      checkZone('bottomBarcode', 0.060, 0.945, 0.320, 0.990),
      checkZone('prizeStamp', 0.810, 0.915, 0.955, 0.952),
      checkZone('serialBox', 0.750, 0.950, 0.985, 0.990),
    ];

    // 6) 1x (571×1024) ve 2x (768×1376) WebP çıktılarını üret
    const bg1x = workCanvas.toDataURL('image/webp', 0.90);

    const canvas2x = document.createElement('canvas');
    canvas2x.width = 768;
    canvas2x.height = 1376;
    const ctx2 = canvas2x.getContext('2d');
    ctx2.imageSmoothingEnabled = true;
    ctx2.imageSmoothingQuality = 'high';
    ctx2.drawImage(workCanvas, 0, 0, 768, 1376);
    const bg2x = canvas2x.toDataURL('image/webp', 0.92);

    // Yüzde (%) koordinatlarını 3 ondalık hassasiyetle hesapla
    const pct = (val, base) => Math.round((val / base) * 100000) / 1000;
    const cellsPct = cellsPx.map((c) => ({
      index: c.index,
      row: c.row,
      col: c.col,
      leftPct: pct(c.x, W),
      topPct: pct(c.y, H),
      widthPct: pct(c.w, W),
      heightPct: pct(c.h, H),
    }));

    const footerPct = {
      leftPct: pct(footerBox.x + 6, W),
      topPct: pct(footerBox.y + 6, H),
      widthPct: pct(footerBox.w - 12, W),
      heightPct: pct(footerBox.h - 12, H),
    };

    return {
      width: W,
      height: H,
      aspectRatio: W + ' / ' + H,
      detectedLeftBarcodePx: { x0: bcX0, x1: bcX1, y0: bcY0, y1: bcY1 },
      cellsPx,
      cellsPct,
      footerPct,
      audit,
      bg1x,
      bg2x,
      foilWebp,
    };
  };
  `;
}

async function run() {
  const srcPath = process.argv[2] ? path.resolve(process.argv[2]) : DEFAULT_SRC;
  const outDir = process.argv[3] ? path.resolve(process.argv[3]) : DEFAULT_OUT_DIR;

  if (!fs.existsSync(srcPath)) {
    throw new Error(`Kaynak bilet görseli bulunamadı: ${srcPath}`);
  }
  const chromeBin = findChromeBinary();
  if (!chromeBin) {
    throw new Error('Başsız Chrome/Edge ikilisi bulunamadı (CHROME_PATH ayarlanabilir).');
  }

  fs.mkdirSync(outDir, { recursive: true });
  const srcBuf = fs.readFileSync(srcPath);
  const dataUrl = `data:image/webp;base64,${srcBuf.toString('base64')}`;

  const port = 9421 + Math.floor(Math.random() * 200);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'piyade-ticket-clean-'));
  const chrome = spawn(
    chromeBin,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ],
    { stdio: 'ignore' }
  );

  let cdp = null;
  try {
    let wsUrl = null;
    for (let i = 0; i < 40; i++) {
      try {
        const listRes = await fetch(`http://127.0.0.1:${port}/json/list`);
        const pages = await listRes.json();
        const page = pages.find((p) => p.type === 'page' && p.webSocketDebuggerUrl);
        if (page) {
          wsUrl = page.webSocketDebuggerUrl;
          break;
        }
      } catch (_) {}
      await new Promise((r) => setTimeout(r, 150));
    }
    if (!wsUrl) throw new Error('Chrome CDP bağlantısı kurulamadı.');

    cdp = new SimpleCdp(wsUrl);
    await cdp.send('Runtime.enable');
    await cdp.send('Runtime.evaluate', { expression: buildBrowserScript() });

    const evalRes = await cdp.send('Runtime.evaluate', {
      expression: `window.processScratchTicket(${JSON.stringify(dataUrl)})`,
      awaitPromise: true,
      returnByValue: true,
    });
    if (evalRes.exceptionDetails) {
      throw new Error(`Tarayıcı işleme hatası: ${JSON.stringify(evalRes.exceptionDetails)}`);
    }

    const out = evalRes.result.value;
    const writeDataUrl = (filePath, url) => {
      const b64 = String(url).replace(/^data:image\/[a-z0-9+.-]+;base64,/i, '');
      fs.writeFileSync(filePath, Buffer.from(b64, 'base64'));
    };

    const bg1xPath = path.join(outDir, 'ticket-bg.webp');
    const bg2xPath = path.join(outDir, 'ticket-bg-2x.webp');
    const foilPath = path.join(outDir, 'foil-cell.webp');

    writeDataUrl(bg1xPath, out.bg1x);
    writeDataUrl(bg2xPath, out.bg2x);
    writeDataUrl(foilPath, out.foilWebp);

    console.log('✅ Bilet görseli temizlendi ve dışa aktarıldı:');
    console.log(`   - ${bg1xPath} (${fs.statSync(bg1xPath).size} bayt, ${out.width}×${out.height})`);
    console.log(`   - ${bg2xPath} (${fs.statSync(bg2xPath).size} bayt, 768×1376)`);
    console.log(`   - ${foilPath} (${fs.statSync(foilPath).size} bayt, 256×256)`);
    console.log('\n🔍 Sol barkod tespit bölgesi (px):', JSON.stringify(out.detectedLeftBarcodePx));
    console.log('\n🧪 Temizlik piksel denetimi (beyaz barkod & kırmızı 18+ = 0 olmalı):');
    for (const z of out.audit) {
      console.log(`   - ${z.name}: brightWhite=${z.brightWhite}, brightRed=${z.brightRed} / ${z.total}`);
    }
    console.log('\n📐 Ölçülen 3×3 hücre yüzde (%) koordinatları:');
    console.log(JSON.stringify({ aspectRatio: out.aspectRatio, cells: out.cellsPct, footer: out.footerPct }, null, 2));
  } finally {
    if (cdp) cdp.close();
    try {
      chrome.kill();
    } catch (_) {}
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch (_) {}
  }
}

if (require.main === module) {
  run().catch((err) => {
    console.error('❌ process-ticket hatası:', err.message || err);
    process.exit(1);
  });
}

module.exports = { run };
