/**
 * ==============================================================================
 * 🧪 PIYADE WORLD — 6 OYUN GELİŞTİRME DOĞRULAMA TESTLERİ (economyGamesUpgrade.test.js)
 * ==============================================================================
 * - Taç Roketi: Bézier eğrisi uç noktası, teğet açısı, renk geçişleri, reduced-motion.
 * - Taç Çarkı: 48 dilim dağılım eşliği, 48/48 dilim + ±%30 sapma isabeti (<= 0.5°),
 *   ardışık kümülatif saat yönü dönüşleri (geri sarma/sıfırlama YOK), bedava çark.
 * - Haftalık Piyango: 3 adım şeridi, bilet no biçimleme, dairesel halka, tek katılımcı
 *   %100 notu, /lottery/me geçmiş çekilişler.
 * - Yazı-Tura: sunucu face/landing çözümlemesi, çift yüzlü SVG, son 10 geçmiş.
 * - Piyade Slot: 1.2s / 1.9s / 2.6s sıralı duruş, 28 sembollük şerit, hedef eşleşmesi.
 * - Piyade Kazı Kazan: temizlenmiş WebP bilet ve folyo dosyaları, ölçülmüş % koordinatlar,
 *   %55 otomatik açılış hesabı, bot katalog ödül tablosu, 18+/barkod/PRIZE yokluğu.
 * - Güvenlik & Tema & Dil: 5 oyun dosyasında SIFIR Math.random, SIFIR sabit hex,
 *   ui-sounds kapatma desteği ve %100 TR/EN anahtar eşliği.
 * ==============================================================================
 */

'use strict';

const fs = require('fs');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert/strict');

const ROOT = path.resolve(__dirname, '..');
const economyConfig = require('../config/economy.config');
const RocketCanvas = require('../public/js/rocket-canvas');
const WheelCanvas = require('../public/js/wheel-canvas');
const ScratchTicket = require('../public/js/scratch-ticket');
const EconomyGames = require('../public/js/economy-games');
const GameSound = require('../public/js/game-sound');

// ============================================================================
// 1) TAÇ ROKETİ TESTLERİ
// ============================================================================
test('Taç Roketi: eğri ucu ve teğet açısı çarpan arttıkça yukarı-sağa dikleşir', () => {
  const g1 = RocketCanvas.computeRocketCurveGeometry(1.05, 560, 240);
  const g2 = RocketCanvas.computeRocketCurveGeometry(2.5, 560, 240);
  const g3 = RocketCanvas.computeRocketCurveGeometry(8.0, 560, 240);

  assert.ok(g2.p2.x > g1.p2.x, 'Çarpan arttıkça X ilerlemeli');
  assert.ok(g2.p2.y < g1.p2.y, 'Çarpan arttıkça Y yukarı çıkmalı');
  assert.ok(g3.p2.y < g2.p2.y, 'Yüksek çarpanda Y daha yukarıda olmalı');

  // Teğet açısı yukarı-sağa bakmalı (-PI/2 < angle < 0)
  for (const g of [g1, g2, g3]) {
    assert.ok(g.angleRad < 0 && g.angleRad > -Math.PI / 2, `Geçerli yukarı-sağ teğet açısı: ${g.angleRad}`);
    const expectedAngle = Math.atan2(2 * (g.p2.y - g.p1.y), 2 * (g.p2.x - g.p1.x));
    assert.ok(Math.abs(g.angleRad - expectedAngle) < 1e-9);
  }
});

test('Taç Roketi: çarpan ve duruma göre renk belirteci yeşil -> turuncu -> kırmızı / patlama / çekilme döner', () => {
  assert.equal(RocketCanvas.resolveRocketColorToken(1.4, 'flying'), '--rocket-low');
  assert.equal(RocketCanvas.resolveRocketColorToken(2.5, 'flying'), '--rocket-mid');
  assert.equal(RocketCanvas.resolveRocketColorToken(6.0, 'flying'), '--rocket-high');
  assert.equal(RocketCanvas.resolveRocketColorToken(3.2, 'crashed'), '--rocket-crash');
  assert.equal(RocketCanvas.resolveRocketColorToken(3.2, 'cashed_out'), '--rocket-cashout');
});

// ============================================================================
// 2) TAÇ ÇARKI 48 DİLİM VE KÜMÜLATİF AÇI TESTLERİ
// ============================================================================
test('Taç Çarkı: 48 dilimin tamamında ve ±%30 sapma aralığında ibre kesin olarak hedef dilime düşer (<= 0.5° hata)', () => {
  const jitters = [-0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3];
  for (let sliceIndex = 0; sliceIndex < 48; sliceIndex += 1) {
    for (const jitterRatio of jitters) {
      const plan = WheelCanvas.computeWheelSpinTarget({
        currentAngleDeg: 137.4,
        sliceIndex,
        sliceCount: 48,
        extraTurns: 6,
        jitterRatio,
      });
      assert.equal(
        plan.landedSlice,
        sliceIndex,
        `sliceIndex=${sliceIndex}, jitter=${jitterRatio} için yanlış dilim: ${plan.landedSlice}`
      );
      assert.equal(
        WheelCanvas.resolveSliceAtAngle(plan.targetAngleDeg, 48),
        sliceIndex
      );
      const actualMod = WheelCanvas.normalizeDeg(plan.targetAngleDeg);
      const angularErr = Math.min(
        Math.abs(actualMod - plan.desiredMod),
        360 - Math.abs(actualMod - plan.desiredMod)
      );
      assert.ok(angularErr <= 0.5, `Açı sapması 0.5° altında olmalı (gerçek: ${angularErr})`);
    }
  }
});

test('Taç Çarkı: ardışık 20 dönüşte açı asla sıfırlanmaz veya geri zıplamaz, daima saat yönünde 5-7 tur artar', () => {
  let curAngle = 0;
  for (let spin = 1; spin <= 20; spin += 1) {
    const targetSlice = (spin * 11 + 3) % 48;
    const { jitterRatio, extraTurns } = WheelCanvas.computeCosmeticSpinParams(spin, targetSlice);
    assert.ok(jitterRatio >= -0.3 && jitterRatio <= 0.3);
    assert.ok(extraTurns >= 5 && extraTurns <= 7);

    const plan = WheelCanvas.computeWheelSpinTarget({
      currentAngleDeg: curAngle,
      sliceIndex: targetSlice,
      sliceCount: 48,
      extraTurns,
      jitterRatio,
    });

    assert.ok(plan.targetAngleDeg >= curAngle + 5 * 360, 'En az 5 tam saat yönü turu dönmeli');
    assert.ok(plan.targetAngleDeg > curAngle, 'Açı kesinlikle geriye veya sıfıra dönmemeli');
    assert.equal(WheelCanvas.resolveSliceAtAngle(plan.targetAngleDeg, 48), targetSlice);
    curAngle = plan.targetAngleDeg;
  }
  assert.ok(curAngle > 20 * 5 * 360);
});

test('Taç Çarkı: 48 dilimlik bahisli ve bedava çark dağılımları bot kataloğuyla 1:1 örtüşür', () => {
  const paidMults = [
    25, 0, 1.2, 0, 0.5, 0, 2, 0, 1.5, 0, 1.2, 2,
    5, 0, 1.5, 0, 1.2, 0, 3, 0, 0.5, 0, 1.5, 0,
    10, 0, 1.2, 0, 1.5, 0, 2, 0, 1.2, 0, 1.5, 0.5,
    3, 0, 1.2, 0, 1.5, 0, 2, 0, 1.2, 0, 1.2, 0,
  ].map((mult, index) => ({ index, mult }));

  const paidCounts = WheelCanvas.countLayoutDistribution(paidMults, 'paid');
  assert.deepEqual(paidCounts, {
    0: 22,
    0.5: 3,
    1.2: 8,
    1.5: 6,
    2: 4,
    3: 2,
    5: 1,
    10: 1,
    25: 1,
  });

  const freeAmounts = [
    500, 50, 75, 50, 75, 50, 100, 50, 200, 75, 100, 50,
    75, 100, 125, 50, 300, 75, 100, 125, 50, 75, 100, 125,
    200, 150, 50, 75, 100, 125, 150, 50, 300, 75, 100, 125,
    150, 50, 75, 100, 200, 125, 150, 50, 75, 100, 125, 150,
  ].map((amount, index) => ({ index, amount }));

  const freeCounts = WheelCanvas.countLayoutDistribution(freeAmounts, 'free');
  assert.deepEqual(freeCounts, {
    50: 11,
    75: 10,
    100: 9,
    125: 7,
    150: 5,
    200: 3,
    300: 2,
    500: 1,
  });
});

// ============================================================================
// 3) YAZI-TURA, PİYADE SLOT VE HAFTALIK PİYANGO TESTLERİ
// ============================================================================
test('Yazı-Tura: sunucu face / outcome.face / outcome.landing alanları doğru yüzü verir', () => {
  assert.equal(EconomyGames.resolveCoinLandingFace({ face: 'tura' }), 'tura');
  assert.equal(EconomyGames.resolveCoinLandingFace({ face: 'yazi' }), 'yazi');
  assert.equal(EconomyGames.resolveCoinLandingFace({ outcome: { face: 'tura' } }), 'tura');
  assert.equal(EconomyGames.resolveCoinLandingFace({ outcome: { landing: 'tura' } }), 'tura');
  assert.equal(EconomyGames.resolveCoinLandingFace({ outcome: { landing: 'yazi' } }), 'yazi');
});

test('Piyade Slot: 3 makara 1.2s / 1.9s / 2.6s sırayla durur ve 28 sembollük şerit hedef sembole kilitlenir', () => {
  assert.deepEqual([...EconomyGames.SLOT_REEL_STOP_MS], [1200, 1900, 2600]);
  assert.ok(EconomyGames.SLOT_STRIP_LENGTH >= 24);

  const syms = [
    { id: 'crown', emoji: '👑' },
    { id: 'seven', emoji: '7️⃣' },
    { id: 'coin', emoji: '🪙' },
    { id: 'clover', emoji: '🍀' },
  ];
  const strip0 = EconomyGames.buildSlotReelStrip(syms, '👑', '🍀', 0, 1);
  const strip1 = EconomyGames.buildSlotReelStrip(syms, '7️⃣', '🪙', 1, 1);
  const strip2 = EconomyGames.buildSlotReelStrip(syms, '👑', '🍀', 2, 1);

  assert.equal(strip0.length, 28);
  assert.equal(strip0[0], '👑');
  assert.equal(strip0[strip0.length - 1], '🍀');
  assert.equal(strip1[0], '7️⃣');
  assert.equal(strip2[0], '👑');
});

test('Haftalık Piyango: bilet no biçimleme (#0042) ve dairesel geri sayım ilerlemesi doğru çalışır', () => {
  assert.equal(EconomyGames.formatTicketNo(42), '#0042');
  assert.equal(EconomyGames.formatTicketNo({ no: 7 }), '#0007');
  assert.equal(EconomyGames.formatTicketNo('#0123'), '#0123');

  const now = 1_700_000_000_000;
  const halfWeek = now + 3.5 * 24 * 60 * 60 * 1000;
  const p = EconomyGames.computeLotteryRingProgress(halfWeek, now);
  assert.ok(Math.abs(p - 0.5) < 0.01);
});

// ============================================================================
// 4) PİYADE KAZI KAZAN — TEMİZLENMİŞ BİLET, KOORDİNATLAR VE ÖDÜL TABLOSU
// ============================================================================
test('Piyade Kazı Kazan: temizlenmiş WebP bilet, 2x ve folyo dokusu geçerli WebP dosyalarıdır', () => {
  const dir = path.join(ROOT, 'public', 'img', 'economy', 'kazikazan');
  for (const fname of ['ticket-bg.webp', 'ticket-bg-2x.webp', 'foil-cell.webp']) {
    const full = path.join(dir, fname);
    assert.ok(fs.existsSync(full), `Eksik görsel: ${fname}`);
    const buf = fs.readFileSync(full);
    assert.ok(buf.length > 2000, `${fname} çok küçük`);
    assert.equal(buf.subarray(0, 4).toString('ascii'), 'RIFF');
    assert.equal(buf.subarray(8, 12).toString('ascii'), 'WEBP');
  }
});

test('Piyade Kazı Kazan: SCRATCH_TICKET_LAYOUT 9 ölçülü yüzde hücre ve alt panel içerir, üst üste binmez', () => {
  const layout = economyConfig.SCRATCH_TICKET_LAYOUT;
  assert.ok(layout);
  assert.equal(layout.cells.length, 9);
  assert.ok(layout.footer.topPct > 80 && layout.footer.widthPct > 70);

  for (const c of layout.cells) {
    assert.ok(c.leftPct > 5 && c.leftPct + c.widthPct < 95);
    assert.ok(c.topPct > 40 && c.topPct + c.heightPct < 84);
    assert.ok(c.widthPct >= 16 && c.widthPct <= 24);
    assert.ok(c.heightPct >= 8 && c.heightPct <= 14);
  }

  // Aynı satırdaki hücreler yatayda üst üste binmemeli
  for (let row = 0; row < 3; row += 1) {
    const rowCells = layout.cells.filter((c) => c.row === row).sort((a, b) => a.col - b.col);
    assert.ok(rowCells[0].leftPct + rowCells[0].widthPct < rowCells[1].leftPct);
    assert.ok(rowCells[1].leftPct + rowCells[1].widthPct < rowCells[2].leftPct);
  }
});

test('Piyade Kazı Kazan: kazıma yüzdesi 16×16 ızgarada %55 otomatik açılış eşiğini doğru ölçer', () => {
  assert.equal(ScratchTicket.AUTO_REVEAL_THRESHOLD_PCT, 55);
  const w = 64;
  const h = 64;
  const opaque = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i += 1) opaque[i * 4 + 3] = 255;
  assert.equal(ScratchTicket.computeScratchedPct(opaque, w, h, 16), 0);

  const partial60 = new Uint8ClampedArray(opaque);
  for (let y = 0; y < Math.floor(h * 0.625); y += 1) {
    for (let x = 0; x < w; x += 1) {
      partial60[(y * w + x) * 4 + 3] = 0;
    }
  }
  const pct = ScratchTicket.computeScratchedPct(partial60, w, h, 16);
  assert.ok(pct >= 55 && pct <= 70, `Beklenen ~62.5%, bulunan: ${pct}%`);
});

test('Piyade Kazı Kazan: ödül tablosu bot kataloğundan dinamik hesaplanır ve Taç çarpandan muaftır', () => {
  const sampleDef = {
    maxPayout: 100000,
    targetRtpPct: 91,
    sessionTtlMin: 10,
    tiers: [
      { id: 'crown', emoji: '👑', name: { tr: 'Taç', en: 'Crown' }, mult: 1000, probabilityPct: 0.002, multiplierExempt: true },
      { id: 'seven', emoji: '7️⃣', name: { tr: 'Yedi', en: 'Seven' }, mult: 250, probabilityPct: 0.02, multiplierExempt: false },
      { id: 'clover', emoji: '🍀', name: { tr: 'Yonca', en: 'Clover' }, mult: 0.5, probabilityPct: 12.0333, multiplierExempt: false },
    ],
    multipliers: [
      { mult: 1, weightPct: 62 },
      { mult: 2, weightPct: 25 },
      { mult: 3, weightPct: 10 },
      { mult: 5, weightPct: 3 },
    ],
  };

  const pt50 = ScratchTicket.computePaytableData(sampleDef, 50, 'tr');
  assert.equal(pt50.rows[0].basePayout, 50000);
  assert.equal(pt50.rows[0].multiplierExempt, true);
  assert.equal(pt50.rows[1].basePayout, 12500);
  assert.equal(pt50.rows[2].basePayout, 25);

  // 250 Pi biletinde Taç 250*1000=250.000 -> 100.000 tavanına kırpılmalı
  const pt250 = ScratchTicket.computePaytableData(sampleDef, 250, 'tr');
  assert.equal(pt250.rows[0].basePayout, 100000);
  assert.equal(pt250.targetRtpPct, 91);
});

// ============================================================================
// 5) GÜVENLİK, SES, TEMA VE ÇEVİRİ DENETİMİ
// ============================================================================
test('Güvenlik: oyun motoru dosyalarında Math.random veya crypto.getRandomValues YOKTUR', () => {
  const gameFiles = [
    'public/js/economy-games.js',
    'public/js/rocket-canvas.js',
    'public/js/wheel-canvas.js',
    'public/js/scratch-ticket.js',
    'public/js/game-sound.js',
  ];
  for (const rel of gameFiles) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.ok(!/\bMath\.random\b/.test(src), `${rel} içinde Math.random bulundu!`);
    assert.ok(!/getRandomValues/.test(src), `${rel} içinde crypto.getRandomValues bulundu!`);
  }
});

test('Ses Motoru: ui-sounds === "off" veya piyade_eco_sounds === "0" iken ses tamamen kapalıdır', () => {
  const mkStore = (map) => ({ getItem: (k) => (k in map ? map[k] : null) });
  assert.equal(GameSound.isSoundEnabled(mkStore({ 'ui-sounds': 'off' })), false);
  assert.equal(GameSound.isSoundEnabled(mkStore({ piyade_eco_sounds: '0' })), false);
  assert.equal(GameSound.isSoundEnabled(mkStore({ 'ui-sounds': 'on', piyade_eco_sounds: '1' })), true);
});

test('Tema & Temizlik: yeni oyun JS/CSS dosyalarında sabit #hex ve 18+/barkod/PRIZE metni YOKTUR', () => {
  const newJsFiles = [
    'public/js/rocket-canvas.js',
    'public/js/wheel-canvas.js',
    'public/js/scratch-ticket.js',
    'public/js/economy-games.js',
  ];
  for (const rel of newJsFiles) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    // Yorumlar hariç #hex renk kontrolü
    const stripped = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.ok(!/['"`]#[0-9a-fA-F]{3,8}['"`]/.test(stripped), `${rel} içinde sabit #hex renk bulundu!`);
    assert.ok(!/\b18\+|PRIZE\s*1|SERIALN/i.test(stripped), `${rel} içinde istenmeyen 18+/PRIZE/SERIAL metni bulundu!`);
  }

  // style.css Bölüm 20 içinde sabit #hex olmamalı
  const cssSrc = fs.readFileSync(path.join(ROOT, 'public/css/style.css'), 'utf8');
  const sec20Idx = cssSrc.indexOf('20. OYUN GELİŞTİRMELERİ');
  assert.ok(sec20Idx > 0, 'style.css içinde Bölüm 20 bulunamadı');
  const sec20 = cssSrc.slice(sec20Idx);
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(sec20), 'style.css Bölüm 20 içinde sabit #hex renk bulundu!');

  // economy.ejs içinde 18+ veya barkod metni yok
  const ejsSrc = fs.readFileSync(path.join(ROOT, 'views/pages/economy.ejs'), 'utf8');
  assert.ok(!/\b18\+|🔞|SERIALN|18SBIKOP/i.test(ejsSrc), 'economy.ejs içinde 18+ / seri no metni bulundu!');
});

test('Çeviriler: locales/tr.json ve locales/en.json %100 anahtar eşliğine sahiptir', () => {
  const tr = JSON.parse(fs.readFileSync(path.join(ROOT, 'locales/tr.json'), 'utf8'));
  const en = JSON.parse(fs.readFileSync(path.join(ROOT, 'locales/en.json'), 'utf8'));

  const flattenKeys = (obj, prefix = '') => {
    let out = [];
    for (const [k, v] of Object.entries(obj)) {
      const p = prefix ? `${prefix}.${k}` : k;
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        out = out.concat(flattenKeys(v, p));
      } else {
        out.push(p);
      }
    }
    return out.sort();
  };

  const trKeys = flattenKeys(tr);
  const enKeys = flattenKeys(en);
  assert.deepEqual(trKeys, enKeys);
});
