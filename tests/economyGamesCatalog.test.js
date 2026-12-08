/**
 * ==============================================================================
 * 🧪 PIYADE WORLD — OYUN KATALOĞU & KAZI KAZAN KART TESTLERİ (economyGamesCatalog.test.js)
 * ==============================================================================
 * - Kartlar HER ZAMAN bot kataloğundan üretilir (N oyun = N kart, sabit liste YOK).
 * - Başlıktaki oyun sayısı görünen kart sayısıyla birebir eşittir (8 -> 8, 9 -> 9, 10 -> 10).
 * - Kataloğa kazikazan eklenince Taç/bilet temalı kart çıkar ve bilet açılır.
 * - Kataloğa bilinmeyen yeni bir oyun (id:'test') eklenince "Yeni • Güncelleniyor"
 *   kartı görünür, tıklanınca nazik bilgi verir (hata/çökme yok).
 * - Arayüz modülü (ör. ScratchTicket) yüklü değilse sessizce gizlenmez ve çökmez.
 * ==============================================================================
 */

'use strict';

const fs = require('fs');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert/strict');

const ROOT = path.resolve(__dirname, '..');
const EconomyGames = require('../public/js/economy-games');
const trLocale = JSON.parse(fs.readFileSync(path.join(ROOT, 'locales/tr.json'), 'utf8'));
const enLocale = JSON.parse(fs.readFileSync(path.join(ROOT, 'locales/en.json'), 'utf8'));

function makeSampleCatalog(gameIds) {
  const catalogMeta = {
    yazitura: { id: 'yazitura', enabled: true, emoji: '🪙', name: { tr: 'Yazı-Tura', en: 'Coin Flip' }, minBet: 10, maxBet: 25000, targetRtpPct: 95 },
    slot: { id: 'slot', enabled: true, emoji: '🎰', name: { tr: 'Piyade Slot', en: 'Piyade Slot' }, minBet: 10, maxBet: 10000, targetRtpPct: 93 },
    blackjack: { id: 'blackjack', enabled: true, emoji: '🃏', name: { tr: 'Blackjack', en: 'Blackjack' }, minBet: 10, maxBet: 25000, targetRtpPct: 95 },
    roket: { id: 'roket', enabled: true, emoji: '🚀', name: { tr: 'Taç Roketi', en: 'Crown Rocket' }, minBet: 10, maxBet: 25000, targetRtpPct: 95 },
    mayin: { id: 'mayin', enabled: true, emoji: '💎', name: { tr: 'Mayın', en: 'Mines' }, minBet: 10, maxBet: 15000, targetRtpPct: 95 },
    cark: { id: 'cark', enabled: true, emoji: '🎡', name: { tr: 'Taç Çarkı', en: 'Crown Wheel' }, minBet: 10, maxBet: 10000, targetRtpPct: 92 },
    piyango: { id: 'piyango', enabled: true, emoji: '🎟️', name: { tr: 'Haftalık Piyango', en: 'Weekly Lottery' }, minBet: 100, maxBet: 2000, targetRtpPct: 85 },
    duello: { id: 'duello', enabled: true, emoji: '⚔️', name: { tr: 'Düello', en: 'Duel' }, minBet: 10, maxBet: 5000, targetRtpPct: 95 },
    kazikazan: { id: 'kazikazan', enabled: true, emoji: '🎫', name: { tr: 'Piyade Kazı Kazan', en: 'Piyade Scratch' }, minBet: 25, maxBet: 250, targetRtpPct: 91, prices: [25, 50, 100, 250], tiers: [], multipliers: [] },
    test: { id: 'test', enabled: true, emoji: '🧪', name: { tr: 'Test Oyunu', en: 'Test Game' }, minBet: 10, maxBet: 500, targetRtpPct: 94 },
  };
  return {
    ok: true,
    general: { minBet: 10, walletMaxBetPct: 25 },
    responsible: { dailyLossLimit: 10000, netLossToday: 0 },
    canPlay: { ok: true },
    activeSessions: [],
    games: gameIds.map((id) => catalogMeta[id] || { id, enabled: true, name: { tr: id, en: id } }),
  };
}

function makeMockEl(id = '') {
  const listeners = new Map();
  let _innerHTML = '';
  const el = {
    id,
    hidden: false,
    textContent: '',
    className: '',
    style: {},
    attrs: {},
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k] || null; },
    addEventListener(ev, fn) {
      if (!listeners.has(ev)) listeners.set(ev, []);
      listeners.get(ev).push(fn);
    },
    click() {
      (listeners.get('click') || []).forEach((fn) => fn());
    },
    scrollIntoView() {},
    get innerHTML() { return _innerHTML; },
    set innerHTML(val) {
      _innerHTML = String(val);
      // data-game-open kartlarını hafif düğmeler olarak ayrıştır
      const cards = [];
      const re = /data-game-open="([^"]+)"[^>]*data-game-updating="([^"]+)"/g;
      let m;
      while ((m = re.exec(_innerHTML)) !== null) {
        const btn = makeMockEl('');
        btn.setAttribute('data-game-open', m[1]);
        btn.setAttribute('data-game-updating', m[2]);
        cards.push(btn);
      }
      this._parsedCards = cards;
    },
    _parsedCards: [],
    querySelectorAll(sel) {
      if (sel === '[data-game-open]') return this._parsedCards;
      return [];
    },
  };
  return el;
}

function withMockDom(envOverrides, fn) {
  const prevWindow = global.window;
  const prevDoc = global.document;
  const elements = new Map();
  for (const id of [
    'ecoGamesGrid',
    'ecoGamesSubtitle',
    'ecoGameStage',
    'ecoGameStageBody',
    'ecoStageEmoji',
    'ecoStageTitle',
    'ecoStageMeta',
    'ecoStageCloseBtn',
    'ecoStageHelpBtn',
    'ecoRgLossValue',
    'ecoRgLossBadge',
    'ecoRgMeterFill',
    'ecoRgMeterTrack',
    'ecoRgStatusBanners',
    'ecoCrossPlatformBanner',
    'ecoReplayReminder',
  ]) {
    elements.set(id, makeMockEl(id));
  }
  elements.get('ecoGameStage').hidden = true;

  global.document = {
    getElementById: (id) => elements.get(id) || null,
    querySelectorAll: () => [],
  };
  global.window = {
    matchMedia: () => ({ matches: false }),
    ...envOverrides,
  };

  return Promise.resolve()
    .then(() => fn({ elements }))
    .finally(() => {
      global.window = prevWindow;
      global.document = prevDoc;
    });
}

test('Oyun sayısı başlığı: katalogda 8, 9 veya 10 oyun varsa başlık her zaman aynı sayıyı üretir', () => {
  const trFn = (key, fb) => {
    const parts = key.split('.');
    let cur = trLocale.economy;
    for (const p of parts) cur = cur && cur[p];
    return typeof cur === 'string' ? cur : fb;
  };
  const enFn = (key, fb) => {
    const parts = key.split('.');
    let cur = enLocale.economy;
    for (const p of parts) cur = cur && cur[p];
    return typeof cur === 'string' ? cur : fb;
  };

  assert.ok(EconomyGames.formatGamesSubtitle(8, trFn, 'tr').startsWith('8 eğlence amaçlı şans oyunu'));
  assert.ok(EconomyGames.formatGamesSubtitle(9, trFn, 'tr').startsWith('9 eğlence amaçlı şans oyunu'));
  assert.ok(EconomyGames.formatGamesSubtitle(10, trFn, 'tr').startsWith('10 eğlence amaçlı şans oyunu'));
  assert.ok(EconomyGames.formatGamesSubtitle(9, enFn, 'en').startsWith('9 entertainment chance games'));
  assert.ok(!/\b9\b/.test(EconomyGames.formatGamesSubtitle(null, trFn, 'tr')), 'Yükleme başlığında sabit 9 olmamalı');
});

test('Katalog model doğrulaması: kazikazan modül varken açılır, modül yokken veya id:"test" için Güncelleniyor olur', () => {
  const fullEnv = {
    RocketCanvas: { createRocketCanvas: () => ({}) },
    WheelCanvas: { createWheelCanvas: () => ({}) },
    ScratchTicket: { createScratchTicketController: () => ({}) },
  };
  const noScratchEnv = {
    RocketCanvas: { createRocketCanvas: () => ({}) },
    WheelCanvas: { createWheelCanvas: () => ({}) },
  };

  const cat9 = makeSampleCatalog(['yazitura', 'slot', 'blackjack', 'roket', 'mayin', 'cark', 'piyango', 'duello', 'kazikazan']);
  const scratchDef = cat9.games.find((g) => g.id === 'kazikazan');

  const readyCard = EconomyGames.buildCatalogCardModel(scratchDef, { lang: 'tr', runtimeEnv: fullEnv });
  assert.equal(readyCard.isScratch, true);
  assert.equal(readyCard.uiAvailable, true);
  assert.equal(readyCard.isUpdating, false);
  assert.equal(readyCard.rtpLabel, 'RTP %91');
  assert.ok(readyCard.betRangeText.includes('25 Pi') && readyCard.betRangeText.includes('250 Pi'));

  const missingModCard = EconomyGames.buildCatalogCardModel(scratchDef, { lang: 'tr', runtimeEnv: noScratchEnv });
  assert.equal(missingModCard.uiAvailable, false);
  assert.equal(missingModCard.isUpdating, true);

  const testGameCard = EconomyGames.buildCatalogCardModel(
    { id: 'test', enabled: true, emoji: '🧪', name: { tr: 'Test Oyunu', en: 'Test Game' } },
    { lang: 'tr', runtimeEnv: fullEnv }
  );
  assert.equal(testGameCard.uiAvailable, false);
  assert.equal(testGameCard.isUpdating, true);
  assert.equal(testGameCard.title, 'Test Oyunu');
});

test('Denetleyici uçtan uca: 9 oyun (kazikazan dahil) -> 9 kart & başlık 9; kazikazan tıklanınca ScratchTicket açılır', async () => {
  let scratchOpened = false;
  await withMockDom(
    {
      RocketCanvas: { createRocketCanvas: () => ({ destroy() {} }) },
      WheelCanvas: { createWheelCanvas: () => ({ getCurrentAngleDeg: () => 0, destroy() {} }) },
      ScratchTicket: {
        createScratchTicketController(opts) {
          scratchOpened = opts.gameDef && opts.gameDef.id === 'kazikazan';
          return { destroy() {} };
        },
      },
    },
    async ({ elements }) => {
      const cat9 = makeSampleCatalog(['yazitura', 'slot', 'blackjack', 'roket', 'mayin', 'cark', 'piyango', 'duello', 'kazikazan']);
      const ctrl = EconomyGames.createGamesController({
        config: { lang: 'tr', acct: 'd:1' },
        i18n: trLocale.economy,
        apiFetch: async (url) => (url === '/games' ? cat9 : { ok: true, items: [] }),
        onRefreshSummary: () => {},
        onShowProof: () => {},
        onToast: () => {},
        getWalletPi: () => 1000,
        isBotOnline: () => true,
        playSound: () => {},
      });

      await ctrl.loadAll();

      const grid = elements.get('ecoGamesGrid');
      const sub = elements.get('ecoGamesSubtitle');
      assert.equal(grid._parsedCards.length, 9, 'Katalogda 9 oyun varsa tam 9 kart çıkmalı');
      assert.ok(sub.textContent.startsWith('9 eğlence amaçlı şans oyunu'), `Başlık 9 demeli: ${sub.textContent}`);
      assert.ok(grid.innerHTML.includes('data-game-open="kazikazan"'));
      assert.ok(grid.innerHTML.includes('eco-game-emoji--scratch'), 'Kazı Kazan taç/bilet ikonu görünmeli');

      const scratchBtn = grid._parsedCards.find((b) => b.getAttribute('data-game-open') === 'kazikazan');
      assert.equal(scratchBtn.getAttribute('data-game-updating'), '0');
      scratchBtn.click();
      assert.equal(scratchOpened, true, 'Kazı Kazan tıklanınca ScratchTicket açılmalı');
      ctrl.destroy();
    }
  );
});

test('Denetleyici uçtan uca: bilinmeyen yeni oyun (id:"test") eklenince 10 kart + Güncelleniyor etiketi + çökmesiz bilgi ekranı', async () => {
  await withMockDom(
    {
      RocketCanvas: { createRocketCanvas: () => ({ destroy() {} }) },
      WheelCanvas: { createWheelCanvas: () => ({ getCurrentAngleDeg: () => 0, destroy() {} }) },
      ScratchTicket: { createScratchTicketController: () => ({ destroy() {} }) },
    },
    async ({ elements }) => {
      const cat10 = makeSampleCatalog(['yazitura', 'slot', 'blackjack', 'roket', 'mayin', 'cark', 'piyango', 'duello', 'kazikazan', 'test']);
      const ctrl = EconomyGames.createGamesController({
        config: { lang: 'tr', acct: 'd:1' },
        i18n: trLocale.economy,
        apiFetch: async (url) => (url === '/games' ? cat10 : { ok: true, items: [] }),
        onRefreshSummary: () => {},
        onShowProof: () => {},
        onToast: () => {},
        getWalletPi: () => 1000,
        isBotOnline: () => true,
        playSound: () => {},
      });

      await ctrl.loadAll();

      const grid = elements.get('ecoGamesGrid');
      const sub = elements.get('ecoGamesSubtitle');
      assert.equal(grid._parsedCards.length, 10, '10 oyunlu katalog = 10 kart');
      assert.ok(sub.textContent.startsWith('10 eğlence amaçlı şans oyunu'), `Başlık 10 demeli: ${sub.textContent}`);
      assert.ok(grid.innerHTML.includes('Yeni • Güncelleniyor'));

      const testBtn = grid._parsedCards.find((b) => b.getAttribute('data-game-open') === 'test');
      assert.ok(testBtn, 'id:"test" kartı gizlenmemeli');
      assert.equal(testBtn.getAttribute('data-game-updating'), '1');
      assert.doesNotThrow(() => testBtn.click());

      const stageBody = elements.get('ecoGameStageBody');
      assert.ok(stageBody.innerHTML.includes('eco-game-updating-stage'), 'Nazik bilgilendirme paneli açılmalı');
      assert.ok(stageBody.innerHTML.includes('Güncelleniyor'));
      ctrl.destroy();
    }
  );
});

test('Denetleyici uçtan uca: ScratchTicket modülü yüklü değilken kazikazan gizlenmez, çökmez ve Güncelleniyor gösterir', async () => {
  await withMockDom(
    {
      RocketCanvas: { createRocketCanvas: () => ({ destroy() {} }) },
      WheelCanvas: { createWheelCanvas: () => ({ getCurrentAngleDeg: () => 0, destroy() {} }) },
      // ScratchTicket kasten tanımsız!
    },
    async ({ elements }) => {
      const cat9 = makeSampleCatalog(['yazitura', 'slot', 'blackjack', 'roket', 'mayin', 'cark', 'piyango', 'duello', 'kazikazan']);
      const ctrl = EconomyGames.createGamesController({
        config: { lang: 'tr', acct: 'd:1' },
        i18n: trLocale.economy,
        apiFetch: async (url) => (url === '/games' ? cat9 : { ok: true, items: [] }),
        onRefreshSummary: () => {},
        onShowProof: () => {},
        onToast: () => {},
        getWalletPi: () => 1000,
        isBotOnline: () => true,
        playSound: () => {},
      });

      await ctrl.loadAll();

      const grid = elements.get('ecoGamesGrid');
      assert.equal(grid._parsedCards.length, 9);
      const scratchBtn = grid._parsedCards.find((b) => b.getAttribute('data-game-open') === 'kazikazan');
      assert.ok(scratchBtn, 'Modül yoksa bile kazikazan kartı gizlenmemeli');
      assert.equal(scratchBtn.getAttribute('data-game-updating'), '1');
      assert.doesNotThrow(() => scratchBtn.click());
      assert.ok(elements.get('ecoGameStageBody').innerHTML.includes('eco-game-updating-stage'));
      ctrl.destroy();
    }
  );
});

test('EJS ve Çeviriler: economy.ejs içinde sabit "9" yok, #ecoGamesSubtitle ve nesne economyI18n mevcut', () => {
  const ejs = fs.readFileSync(path.join(ROOT, 'views/pages/economy.ejs'), 'utf8');
  const routeSrc = fs.readFileSync(path.join(ROOT, 'routes/economy.js'), 'utf8');
  assert.ok(ejs.includes('id="ecoGamesSubtitle"'));
  assert.ok(ejs.includes('economyI18n'), 'data-i18n gerçek economyI18n sözlük nesnesini kullanmalı');
  assert.ok(routeSrc.includes('economyI18n'), 'routes/economy.js economyI18n nesnesini şablona geçmeli');
  assert.ok(!/9 eğlence amaçlı/i.test(trLocale.economy.games.subtitle));
  assert.ok(!/9 entertainment/i.test(enLocale.economy.games.subtitle));
});
