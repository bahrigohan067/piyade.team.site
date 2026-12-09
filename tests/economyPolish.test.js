'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const express = require('express');

process.env.NODE_ENV = 'test';
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-session-secret-32-chars-minimum-ok';
process.env.API_SECRET = process.env.API_SECRET || 'test-api-secret-key';
process.env.DISCORD_CLIENT_ID = process.env.DISCORD_CLIENT_ID || '111111111111111111';
process.env.DISCORD_CLIENT_SECRET = process.env.DISCORD_CLIENT_SECRET || 'test-discord-client-secret';
process.env.BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:3001';

const ROOT = path.join(__dirname, '..');

const economyConfig = require('../config/economy.config');
const { ROLES } = require('../config/roles.config');
const { MemberStore, setDefaultMemberStore } = require('../services/memberStore');
const { EconomyProxyService, setEconomyProxyForTesting } = require('../services/economyProxy');
const {
  EconomySseBridge,
  PRIVATE_ACCOUNT_EVENTS,
  setEconomySseBridgeForTesting,
} = require('../services/economySseBridge');
const { EconomyTermsStore, setEconomyTermsStoreForTesting } = require('../services/economyTermsStore');
const economyRouter = require('../routes/economy');
const { createServerApp } = require('../server');

const EconomyApp = require('../public/js/economy-app');
const EconomyNotifications = require('../public/js/economy-notifications');
const UiNumber = require('../public/js/ui-number');
const UiSelect = require('../public/js/ui-select');
const UiPeoplePicker = require('../public/js/ui-people-picker');
const UiCollapse = require('../public/js/ui-collapse');

function createSignedSession(app, userObj = null, identityObj = null) {
  return new Promise((resolve, reject) => {
    const sid = `ecopolish_${crypto.randomBytes(10).toString('hex')}`;
    const csrf = crypto.randomBytes(16).toString('hex');
    const sess = {
      cookie: {
        originalMaxAge: 86400000,
        expires: new Date(Date.now() + 86400000).toISOString(),
        httpOnly: true,
        path: '/',
      },
      csrfToken: csrf,
    };
    if (userObj) sess.user = userObj;
    if (identityObj) sess.identity = identityObj;
    app.locals.sessionStore.set(sid, sess, (err) => {
      if (err) return reject(err);
      const sig = crypto
        .createHmac('sha256', process.env.SESSION_SECRET)
        .update(sid)
        .digest('base64')
        .replace(/=+$/, '');
      resolve({
        cookie: `piyade.sid=${encodeURIComponent(`s:${sid}.${sig}`)}`,
        csrfToken: csrf,
      });
    });
  });
}

async function startFullSiteWithMockBot() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'piyade-polish-'));
  const memberStore = new MemberStore({ baseDir: path.join(tmpDir, 'members'), silentWarning: true });
  const termsStore = new EconomyTermsStore({ dataDir: path.join(tmpDir, 'eco-ui') });

  // Aktif Google üyesi ekle (kişi seçicide çıkmalı; gizli e-posta/name/googleAvatar ASLA sızmamalı!)
  const createRes = memberStore.createMember({
    googleSub: 'g-active-01',
    email: 'gizli.uyemiz@example.com',
    name: 'Gizli Gerçek Ad',
    displayName: 'Özgür SiteÜyesi',
    googleAvatar: 'https://lh3.googleusercontent.com/secret-photo.jpg',
    robloxUsername: 'OzgurRbx',
    status: 'active',
  });
  const gm = createRes.member;

  // Bekleyen Google üyesi ekle (kişi seçicide ÇIKMAMALI!)
  memberStore.createMember({
    googleSub: 'g-pending-02',
    email: 'bekleyen@example.com',
    name: 'Bekleyen Kişi',
    displayName: 'Bekleyen Kişi',
    status: 'pending',
  });

  setDefaultMemberStore(memberStore);
  setEconomyTermsStoreForTesting(termsStore);

  const botApp = express();
  botApp.use(express.json());

  botApp.get('/api/economy/directory', (_req, res) => {
    res.json({
      ok: true,
      items: [
        {
          acct: 'd:111111111111111111',
          displayName: 'Çınar Şahin',
          avatarUrl: 'https://cdn.discordapp.com/avatars/111/a.png',
          kind: 'discord',
          eligible: true,
        },
        {
          acct: 'd:222222222222222222',
          displayName: 'Self User',
          avatarUrl: null,
          kind: 'discord',
          eligible: true,
        },
        {
          acct: 'd:333333333333333333',
          displayName: 'Frozen User',
          avatarUrl: null,
          kind: 'discord',
          eligible: false,
        },
      ],
      total: 3,
      hasMore: false,
    });
  });

  botApp.post('/api/economy/directory/lookup', (req, res) => {
    const accts = Array.isArray(req.body?.accts) ? req.body.accts : [];
    const items = accts
      .filter((a) => a === 'd:111111111111111111')
      .map((acct) => ({
        acct,
        displayName: 'Çınar Şahin',
        avatarUrl: 'https://cdn.discordapp.com/avatars/111/a.png',
        kind: 'discord',
        eligible: true,
      }));
    res.json({ ok: true, items });
  });

  botApp.get('/api/economy/duels', (req, res) => {
    res.json({
      ok: true,
      items: [
        {
          duelId: 'duel_101',
          status: 'pending',
          challengerAcct: 'd:111111111111111111',
          challengerName: 'Çınar Şahin',
          opponentAcct: req.query.acct || 'd:222222222222222222',
          betAmount: '250',
          createdAt: Date.now() - 5000,
        },
      ],
    });
  });

  botApp.get('/api/economy/history', (_req, res) => {
    res.json({
      ok: true,
      items: [
        {
          id: 'tx_1',
          type: 'transfer_in',
          amount: '150',
          balanceAfter: '2150',
          ref: 'Çınar Şahin',
          ts: Date.now() - 3000,
        },
        {
          id: 'tx_2',
          type: 'market_buy',
          amount: '-320',
          balanceAfter: '2000',
          ref: 'PYDH',
          ts: Date.now() - 2000,
        },
      ],
    });
  });

  botApp.get('/api/economy/lottery/me', (_req, res) => {
    res.json({
      ok: true,
      recentDraws: [
        {
          drawId: 'lot_w49',
          won: true,
          prizeAmount: '1200',
          settledAt: Date.now() - 1000,
        },
      ],
    });
  });

  botApp.get('/api/economy/stream', (_req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.write(': ok\n\n');
  });

  const botServer = http.createServer(botApp);
  await new Promise((resolve) => botServer.listen(0, '127.0.0.1', resolve));
  const botPort = botServer.address().port;

  const proxy = new EconomyProxyService({
    baseUrl: `http://127.0.0.1:${botPort}`,
    apiSecret: process.env.API_SECRET,
  });
  setEconomyProxyForTesting(proxy);
  const sseBridge = new EconomySseBridge({
    baseUrl: `http://127.0.0.1:${botPort}`,
    apiSecret: process.env.API_SECRET,
  });
  setEconomySseBridgeForTesting(sseBridge);

  if (typeof economyRouter.clearDirectoryCache === 'function') {
    economyRouter.clearDirectoryCache();
  }

  const prevEcoEnabled = process.env.ECONOMY_ENABLED;
  process.env.ECONOMY_ENABLED = 'true';

  const app = createServerApp();
  const siteServer = http.createServer(app);
  await new Promise((resolve) => siteServer.listen(0, '127.0.0.1', resolve));
  const sitePort = siteServer.address().port;

  const { cookie, csrfToken } = await createSignedSession(
    app,
    {
      id: '222222222222222222',
      username: 'Self User',
      displayName: 'Self User',
      roleLevel: ROLES.REGISTERED,
      registered: true,
    },
    {
      provider: 'discord',
      discordId: '222222222222222222',
      displayName: 'Self User',
      status: 'active',
    }
  );

  return {
    siteUrl: `http://127.0.0.1:${sitePort}`,
    cookie,
    csrfToken,
    activeGoogleMemberId: gm.id,
    async close() {
      sseBridge.stop();
      setEconomySseBridgeForTesting(null);
      setEconomyProxyForTesting(null);
      setEconomyTermsStoreForTesting(null);
      setDefaultMemberStore(null);
      if (typeof siteServer.closeAllConnections === 'function') siteServer.closeAllConnections();
      if (typeof botServer.closeAllConnections === 'function') botServer.closeAllConnections();
      await new Promise((r) => siteServer.close(r));
      await new Promise((r) => botServer.close(r));
      if (prevEcoEnabled === undefined) delete process.env.ECONOMY_ENABLED;
      else process.env.ECONOMY_ENABLED = prevEcoEnabled;
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch (_) {}
    },
  };
}

test('1) Düzen & Yapışkan Sekmeler: büyük KPI barı ve kalıcı Biliyor muydun kartı YOK, Feedback Pill açık', () => {
  const ejs = fs.readFileSync(path.join(ROOT, 'views', 'pages', 'economy.ejs'), 'utf8');
  const routeSrc = fs.readFileSync(path.join(ROOT, 'routes', 'economy.js'), 'utf8');

  assert.ok(ejs.includes('eco-top-header'), 'Kompakt üst başlık bulunmalı');
  assert.ok(ejs.includes('eco-tabs-bar--sticky'), 'Yapışkan 5 sekmeli çubuk bulunmalı');
  assert.ok(!ejs.includes('id="ecoKpiStrip"'), 'Eski büyük 5 KPI şeridi kaldırılmış olmalı');
  assert.ok(!ejs.includes('id="ecoFactCard"'), 'Kalıcı Biliyor muydun kartı kaldırılmış olmalı');
  assert.ok(ejs.includes('id="ecoLoadingOverlay"'), 'Yükleme katmanı bulunmalı');
  assert.ok(ejs.includes('id="ecoLoaderTip"'), 'Biliyor muydun yalnızca yükleme ekranında (#ecoLoaderTip) olmalı');

  // Haber bandı yalnızca Piyasa sekmesi içinde olmalı
  const marketStart = ejs.indexOf('id="ecoTabPiyasa"');
  const portfolioStart = ejs.indexOf('id="ecoTabPortfoy"');
  const tickerPos = ejs.indexOf('id="ecoTickerBar"');
  assert.ok(tickerPos > marketStart && tickerPos < portfolioStart, 'Haber bandı yalnızca Piyasa sekmesi içinde olmalı');

  // Feedback Pill kapatılmamalı
  assert.ok(!routeSrc.includes('disableFeedbackPill: true'), 'Feedback Pill /borsa sayfasında açık kalmalı');
});

test('2) KPI & Bugünkü K/Z Düzeltmesi: ekran görüntüsü fixture (netWorth=2805, wallet=1812, portfolio=993, dailyLoss=-3310) +%100 GÖSTERMEZ', () => {
  const fixtureMe = {
    wallet: '1812',
    portfolio: '993',
    netWorth: '2805',
    equityStartOfDay: '0',
    pnl: {
      today: { net: '-3310' },
      todayPct: null,
    },
  };

  const m = EconomyApp.computeHeaderSummaryMetrics(fixtureMe);
  assert.equal(m.wallet, 1812);
  assert.equal(m.portfolio, 993);
  assert.equal(m.netWorth, 2805);
  assert.equal(m.todayPnl, -3310, 'Bugünkü K/Z net serveti değil gerçek günlük K/Z değerini göstermeli');
  assert.equal(m.todayPct, null, 'Gün başı tabanı 0 veya null ise yüzde gizlenmeli (+%100 olmamalı!)');
  assert.equal(m.showTodayPct, false);
  assert.equal(m.todayTone, 'down');

  // Pozitif gün başı tabanı olan hesapta doğru yüzde hesaplanır
  const mPos = EconomyApp.computeHeaderSummaryMetrics({
    wallet: '4000',
    portfolio: '1500',
    netWorth: '5500',
    equityStartOfDay: '5000',
    pnl: { today: { net: '500' }, todayPct: 10 },
  });
  assert.equal(mPos.todayPnl, 500);
  assert.equal(mPos.todayPct, 10);
  assert.equal(mPos.showTodayPct, true);
  assert.equal(mPos.todayTone, 'up');

  // Günlük K/Z 0 ise nötr (flat)
  const mFlat = EconomyApp.computeHeaderSummaryMetrics({
    wallet: '1000',
    netWorth: '1000',
    equityStartOfDay: '1000',
    pnl: { today: { net: '0' }, todayPct: 0 },
  });
  assert.equal(mFlat.todayTone, 'flat');
});

test('3) Varlık Detay Modalı (ekranın ortasında max 980px × 90vh) ve Otomatik Emir 4 Kartlı Sihirbaz', () => {
  const ejs = fs.readFileSync(path.join(ROOT, 'views', 'pages', 'economy.ejs'), 'utf8');
  const css = fs.readFileSync(path.join(ROOT, 'public', 'css', 'style.css'), 'utf8');

  assert.ok(ejs.includes('id="ecoAssetModalBackdrop"'), 'Merkezi modal arkaplanı bulunmalı');
  assert.ok(ejs.includes('id="ecoAssetModal"'), 'Merkezi varlık modalı bulunmalı');
  assert.ok(!ejs.includes('id="ecoAssetDrawer"'), 'Eski yandan çekmece kaldırılmış olmalı');
  assert.ok(css.includes('width: min(980px, 100%)'), 'Modal genişliği max 980px olmalı');
  assert.ok(css.includes('max-height: 90vh'), 'Modal yüksekliği max 90vh olmalı');
  assert.ok(css.includes('body.eco-modal-open'), 'Arka plan kaydırma kilidi olmalı');

  // Jargon yasağı: Stop-Loss / Take-Profit / Limit Alım ham başlıkları EJS'de olmamalı
  assert.ok(!/Stop-Loss|Take-Profit|Limit Alım|Limit Satım/i.test(ejs), 'EJS içinde ham finans jargonu olmamalı');

  // Otomatik Emir sihirbazı 4 kart doğrulaması
  const buyDipOk = EconomyApp.evaluateAutoOrderWizard({
    type: 'limit_buy',
    code: 'PYDH',
    currentPriceMilli: 100_000,
    triggerPricePi: 90,
    amountVal: 500,
    walletPi: 1000,
    ttlHours: 24,
    lang: 'tr',
  });
  assert.equal(buyDipOk.ok, true);
  assert.ok(buyDipOk.sentence.includes('PYDH') && buyDipOk.sentence.includes('90'));

  // Geçersiz: fiyat düşmeden al (mevcut fiyattan yüksek hedef)
  const buyDipBad = EconomyApp.evaluateAutoOrderWizard({
    type: 'limit_buy',
    code: 'PYDH',
    currentPriceMilli: 100_000,
    triggerPricePi: 120,
    amountVal: 500,
    walletPi: 1000,
    lang: 'tr',
  });
  assert.equal(buyDipBad.ok, false);
  assert.ok(buyDipBad.error.length > 0);

  // Zararı Durdur: hisse yoksa geçersiz
  const stopNoShares = EconomyApp.evaluateAutoOrderWizard({
    type: 'stop_loss',
    code: 'PYDH',
    currentPriceMilli: 100_000,
    triggerPricePi: 85,
    amountVal: 5,
    positionMicroUnits: '0',
    walletPi: 1000,
    lang: 'tr',
  });
  assert.equal(stopNoShares.ok, false);

  // Kârı Al: geçerli senaryo
  const profitOk = EconomyApp.evaluateAutoOrderWizard({
    type: 'take_profit',
    code: 'TACM',
    currentPriceMilli: 200_000,
    triggerPricePi: 240,
    amountVal: 3,
    positionMicroUnits: '10000000',
    walletPi: 1000,
    ttlHours: 168,
    lang: 'tr',
  });
  assert.equal(profitOk.ok, true);
  assert.ok(profitOk.sentence.includes('TACM') && profitOk.sentence.includes('7 gün'));
});

test('4) Tam Türkçeleştirme Denetimi: 22 bot sektörü, risk kademeleri ve 26 historyMapper kodu (bilinmeyende uyarı)', () => {
  let botSectors = [
    'holding', 'precious', 'food_logistics', 'tech', 'energy', 'insurance',
    'defense', 'construction', 'consumer_tech', 'media', 'logistics',
    'defensive_food', 'aviation', 'sports', 'digital', 'viral', 'startup',
    'experimental', 'entertainment', 'commodity', 'index', 'bond',
  ];
  const botAssetsPath = path.join(ROOT, '..', 'tsb.piyade.bot', 'src', 'economy', 'market', 'assets.js');
  if (fs.existsSync(botAssetsPath)) {
    const botAssets = require(botAssetsPath);
    const list = Array.isArray(botAssets) ? botAssets : (botAssets.ASSETS || botAssets.MARKET_ASSETS || []);
    if (Array.isArray(list) && list.length > 0) {
      botSectors = [...new Set(list.map((a) => a.sector).filter(Boolean))];
    }
  }

  let unexpectedSectorWarn = false;
  const origWarn = console.warn;
  console.warn = () => { unexpectedSectorWarn = true; };
  try {
    for (const s of botSectors) {
      const label = EconomyApp.translateSector(s, 'tr');
      assert.ok(label && label !== 'Diğer', `Bot sektörü "${s}" Türkçeleştirilmiş olmalı (gelen: ${label})`);
    }
    assert.equal(unexpectedSectorWarn, false, 'Tanımlı 22 bot sektörü için uyarı üretilmemeli');
  } finally {
    console.warn = origWarn;
  }

  assert.equal(EconomyApp.translateTier(1, 'tr'), 'Düşük Risk');
  assert.equal(EconomyApp.translateTier(2, 'tr'), 'Orta Risk');
  assert.equal(EconomyApp.translateTier(3, 'tr'), 'Yüksek Risk');

  // Bot historyMapper.js'in tüm 26 stabil türü
  const historyCodes = [
    'start_balance', 'daily', 'help', 'transfer_in', 'transfer_out', 'transfer_fee',
    'market_buy', 'market_sell', 'market_fee', 'market_tax', 'dividend',
    'game_coinflip', 'game_slot', 'game_blackjack', 'game_rocket', 'game_mines',
    'game_wheel', 'game_wheel_free', 'game_lottery', 'game_scratch', 'game_duel',
    'game_other', 'admin_adjust', 'admin_break_reset', 'account_delete', 'other',
  ];
  for (const code of historyCodes) {
    const res = EconomyApp.translateHistoryEntry({ type: code, ref: 'PYDH' }, 'tr');
    assert.ok(res.title && !res.title.includes('_') && !res.title.includes('.'), `"${code}" ham kod içermemeli: ${res.title}`);
  }

  // Bilinmeyen kod -> "Diğer İşlem" + console.warn
  let warned = false;
  console.warn = () => { warned = true; };
  try {
    const unk = EconomyApp.translateHistoryEntry({ type: 'weird.unknown_code_xyz' }, 'tr');
    assert.equal(unk.title, 'Diğer İşlem');
    assert.equal(warned, true, 'Bilinmeyen işlem kodunda geliştirici konsol uyarısı üretilmeli');
  } finally {
    console.warn = origWarn;
  }
});

test('5) Banka Cüzdanı: dekoratif Hesap No (IBAN/kart değil), gün gruplama ve saf SVG 7 günlük grafik', () => {
  const no1 = economyConfig.generateVanityAccountNo('d:123456789012345678');
  const no2 = economyConfig.generateVanityAccountNo('d:123456789012345678');
  const no3 = economyConfig.generateVanityAccountNo('g:abc12345');

  assert.equal(no1, no2, 'Aynı hesap için deterministik olmalı');
  assert.notEqual(no1, no3, 'Farklı hesaplar farklı numara almalı');
  assert.match(no1, /^PYD \d{4} \d{4} \d{4}$/, 'Biçim PYD XXXX XXXX XXXX olmalı (16 haneli kart/IBAN değil)');
  assert.ok(!no1.startsWith('TR'), 'IBAN biçiminde olmamalı');

  // Günlere ayırma
  const now = Date.now();
  const grouped = EconomyApp.groupHistoryByDay(
    [
      { id: '1', ts: now, amount: '100', balanceAfter: '1100' },
      { id: '2', ts: now - 86400_000, amount: '-50', balanceAfter: '1000' },
    ],
    'tr'
  );
  assert.equal(grouped.length, 2);
  assert.equal(grouped[0].label, 'Bugün');
  assert.equal(grouped[1].label, 'Dün');

  // 7 günlük saf SVG grafik (#hex YOK!)
  const svg = EconomyApp.buildSevenDayBarChartSvg(
    [
      { ts: now, type: 'daily', amount: '400' },
      { ts: now, type: 'market_buy', amount: '-150' },
    ],
    'tr'
  );
  assert.ok(svg.includes('<svg') && svg.includes('var(--market-up)') && svg.includes('var(--market-down)'));
  assert.ok(!/#[0-9a-fA-F]{3,6}\b/.test(svg), 'SVG grafikte sabit #hex renk olmamalı');
});

test('6) Kişi Seçici API & Bildirim Boot API: Discord+Google birleşik, kendi/uygunsuz hariç, e-posta sızmaz', async () => {
  const env = await startFullSiteWithMockBot();
  try {
    // Directory listeleme — tümü (Discord + aktif Google birlikte)
    const allRes = await fetch(`${env.siteUrl}/borsa/api/directory`, {
      headers: { Cookie: env.cookie },
    });
    assert.equal(allRes.status, 200);
    const allJson = await allRes.json();
    assert.equal(allJson.ok, true);
    assert.ok(allJson.items.some((x) => x.acct === 'd:111111111111111111' && x.badge === 'discord'));
    assert.ok(
      allJson.items.some((x) => x.acct === `g:${env.activeGoogleMemberId}` && x.badge === 'site'),
      'Aktif Google üyesi rehberde görünmeli'
    );
    assert.ok(!allJson.items.some((x) => x.acct === 'd:222222222222222222'), 'Kendi hesabı listede olmamalı');
    assert.ok(!allJson.items.some((x) => x.acct === 'd:333333333333333333'), 'Uygunsuz/donuk hesap listede olmamalı');
    assert.ok(!allJson.items.some((x) => x.displayName === 'Bekleyen Kişi'), 'Bekleyen Google üyesi listede olmamalı');

    // Gizlilik: Google email/fullName/googlePhoto ASLA sızmamalı
    const bodyStr = JSON.stringify(allJson);
    assert.ok(!bodyStr.includes('gizli.uyemiz@example.com'));
    assert.ok(!bodyStr.includes('Gizli Gerçek Ad'));
    assert.ok(!bodyStr.includes('secret-photo.jpg'));

    // Türkçe harf duyarsız arama ("cinar" -> "Çınar Şahin", "ozgur" -> "Özgür SiteÜyesi")
    const dirRes = await fetch(`${env.siteUrl}/borsa/api/directory?q=cinar`, {
      headers: { Cookie: env.cookie },
    });
    const dirJson = await dirRes.json();
    assert.equal(dirJson.items.length, 1);
    assert.equal(dirJson.items[0].acct, 'd:111111111111111111');

    // Lookup API
    const lookRes = await fetch(`${env.siteUrl}/borsa/api/directory/lookup`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: env.cookie,
        'X-CSRF-Token': env.csrfToken,
      },
      body: JSON.stringify({ accts: ['d:111111111111111111', `g:${env.activeGoogleMemberId}`] }),
    });
    assert.equal(lookRes.status, 200);
    const lookJson = await lookRes.json();
    assert.equal(lookJson.ok, true);
    assert.equal(lookJson.items.length, 2);

    // Notifications init (full)
    const initRes = await fetch(`${env.siteUrl}/borsa/api/notifications/init`, {
      headers: { Cookie: env.cookie },
    });
    assert.equal(initRes.status, 200);
    const initJson = await initRes.json();
    assert.equal(initJson.ok, true);
    assert.equal(initJson.pendingDuelCount, 1);
    assert.ok(Array.isArray(initJson.incomingDuels) && initJson.incomingDuels.some((d) => d.duelId === 'duel_101'));
    assert.ok(Array.isArray(initJson.incomingTransfers) && initJson.incomingTransfers.length === 1);
    assert.ok(Array.isArray(initJson.recentLotteryDraws) && initJson.recentLotteryDraws.length === 1);

    // Notifications badgeOnly
    const badgeRes = await fetch(`${env.siteUrl}/borsa/api/notifications/init?badgeOnly=1`, {
      headers: { Cookie: env.cookie },
    });
    assert.equal(badgeRes.status, 200);
    const badgeJson = await badgeRes.json();
    assert.equal(badgeJson.ok, true);
    assert.equal(badgeJson.pendingDuelCount, 1);
  } finally {
    await env.close();
  }
});

test('7) SSE Bildirim Yalıtımı: transfer.received, duel.*, lottery.result, fill YALNIZCA hedef hesaba gider (3. hesaba SIZMAZ)', () => {
  assert.ok(PRIVATE_ACCOUNT_EVENTS.has('transfer.received'));
  assert.ok(PRIVATE_ACCOUNT_EVENTS.has('duel.offer'));
  assert.ok(PRIVATE_ACCOUNT_EVENTS.has('duel.update'));
  assert.ok(PRIVATE_ACCOUNT_EVENTS.has('duel.result'));
  assert.ok(PRIVATE_ACCOUNT_EVENTS.has('lottery.result'));
  assert.ok(PRIVATE_ACCOUNT_EVENTS.has('fill'));

  const bridge = new EconomySseBridge({ baseUrl: 'http://127.0.0.1:9', apiSecret: 'x' });
  const receivedA = [];
  const receivedB = [];
  const makeFakeStream = (bucket) => {
    const listeners = {};
    return {
      req: {
        headers: {},
        on(ev, fn) { listeners[ev] = fn; },
      },
      res: {
        writableEnded: false,
        status() { return this; },
        setHeader() {},
        flushHeaders() {},
        write(chunk) { bucket.push(String(chunk)); },
        end() { this.writableEnded = true; },
        on() {},
      },
    };
  };

  const sA = makeFakeStream(receivedA);
  const sB = makeFakeStream(receivedB);
  bridge.subscribeBrowser('d:1001', sA.req, sA.res);
  bridge.subscribeBrowser('d:9999', sB.req, sB.res);

  try {
    bridge._parseAndRouteFrame(
      `event: duel.offer\ndata: ${JSON.stringify({ acct: 'd:1001', duelId: 'duel_priv_1', challengerName: 'Test', betAmount: '100' })}`
    );
    bridge._parseAndRouteFrame(
      `event: transfer.received\ndata: ${JSON.stringify({ acct: 'd:1001', amount: '250', fromName: 'Dost' })}`
    );
    bridge._parseAndRouteFrame(
      `event: lottery.result\ndata: ${JSON.stringify({ acct: 'd:1001', won: true, prizeAmount: '900' })}`
    );

    const aStr = receivedA.join('');
    const bStr = receivedB.join('');
    assert.ok(aStr.includes('event: duel.offer'), 'Hedef A duel.offer almalı');
    assert.ok(aStr.includes('event: transfer.received'), 'Hedef A transfer.received almalı');
    assert.ok(aStr.includes('event: lottery.result'), 'Hedef A lottery.result almalı');

    assert.ok(!bStr.includes('duel_priv_1'), '3. hesap B başka hesabın düello teklifini ASLA görmemeli');
    assert.ok(!bStr.includes('transfer.received'), '3. hesap B başka hesabın havalesini ASLA görmemeli');
    assert.ok(!bStr.includes('lottery.result'), '3. hesap B başka hesabın piyango sonucunu ASLA görmemeli');
  } finally {
    bridge.closeAllBrowserClients();
    bridge.stop();
  }
});

test('8) Site Geneli ui-number, ui-select, ui-collapse, ui-people-picker ve bildirim yardımcıları', () => {
  // ui-number
  assert.equal(UiNumber.computeNextValue(10, 1, { step: 1, min: 0, max: 100, shift: false }), 11);
  assert.equal(UiNumber.computeNextValue(10, 1, { step: 1, min: 0, max: 100, shift: true }), 20, 'Shift ile 10x artmalı');
  assert.equal(UiNumber.computeNextValue(98, 1, { step: 5, min: 0, max: 100, shift: false }), 100, 'max sınırına kenetlenmeli');
  assert.equal(UiNumber.computeNextValue(1.05, 1, { step: 0.05, min: 1.05, max: 1000, shift: false }), 1.1, 'Ondalık adım doğru yuvarlanmalı');
  assert.equal(UiNumber.clampAndRound(-50, { min: 0, max: 100, step: 1 }), 0);

  // ui-select Türkçe arama
  assert.equal(UiSelect.normalizeText('ŞİRKET Çağrı ĞÜÖ'), 'sirket cagri guo');

  // ui-people-picker Türkçe arama
  assert.equal(UiPeoplePicker.normalizeTr('Çınar Şahin'), 'cinar sahin');

  // ui-collapse modül API kontrolü
  assert.equal(typeof UiCollapse.init, 'function');
  assert.equal(typeof UiCollapse.toggle, 'function');
  assert.equal(typeof UiCollapse.setOpen, 'function');

  // economy-notifications API kontrolü
  assert.equal(typeof EconomyNotifications.createNotificationsController, 'function');
  assert.equal(typeof EconomyNotifications.updateSidebarDuelBadge, 'function');
});

test('9) 5 Özel İkon (20 şeffaf WebP) + Kazı Kazan görseli + Yasal v1.1 + Statik güvenlik/renk/locale kontrolleri', () => {
  const icons = ['piyasa', 'portfoy', 'oyunlar', 'cuzdan', 'siralama'];
  const sizes = [512, 256, 128, 64];
  const imgDir = path.join(ROOT, 'public', 'img', 'economy');

  for (const name of icons) {
    for (const sz of sizes) {
      const fp = path.join(imgDir, `${name}-${sz}.webp`);
      assert.ok(fs.existsSync(fp), `Eksik ikon dosyası: ${name}-${sz}.webp`);
      const buf = fs.readFileSync(fp);
      assert.ok(buf.length > 200, `İkon çok küçük/bozuk: ${name}-${sz}.webp`);
      assert.equal(buf.slice(0, 4).toString('ascii'), 'RIFF', `RIFF başlığı eksik: ${name}-${sz}.webp`);
      assert.equal(buf.slice(8, 12).toString('ascii'), 'WEBP', `WEBP imzası eksik: ${name}-${sz}.webp`);
    }
  }
  assert.ok(fs.existsSync(path.join(imgDir, 'kazikazan-card.webp')), 'kazikazan-card.webp bulunmalı');

  // Yasal ekonomi kuralları v1.2 (TR & EN)
  const legalTr = fs.readFileSync(path.join(ROOT, 'content', 'legal', 'tr', 'ekonomi-kurallari.md'), 'utf8');
  const legalEn = fs.readFileSync(path.join(ROOT, 'content', 'legal', 'en', 'ekonomi-kurallari.md'), 'utf8');
  assert.ok(legalTr.includes('version: 1.2') && legalTr.includes('Kazı Kazan'), 'TR ekonomi-kurallari v1.2 + Kazı Kazan içermeli');
  assert.ok(legalEn.includes('version: 1.2') && legalEn.includes('Piyade Scratch'), 'EN ekonomi-kurallari v1.2 + Piyade Scratch içermeli');

  // Yeni JS dosyalarında native alert/confirm/prompt ve sabit #hex renk YOK
  const newJsFiles = [
    'public/js/ui-collapse.js',
    'public/js/ui-number.js',
    'public/js/ui-select.js',
    'public/js/ui-people-picker.js',
    'public/js/economy-notifications.js',
    'public/js/economy-badge.js',
    'public/js/economy-app.js',
    'public/js/economy-games.js',
  ];
  for (const rel of newJsFiles) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const clean = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.ok(!/\b(?:window\.)?(?:alert|confirm|prompt)\s*\(/.test(clean), `${rel} içinde native alert/confirm/prompt yasak!`);
    assert.ok(!/['"`]#[0-9a-fA-F]{6}['"`]/.test(clean), `${rel} içinde sabit #hex renk yasak!`);
  }

  // Kazı Kazan config izni & oyunlarda istemci RNG YOK
  const allowedGames = economyConfig.ALLOWED_GAME_IDS;
  assert.ok(
    Array.isArray(allowedGames) ? allowedGames.includes('kazikazan') : allowedGames.has('kazikazan'),
    'kazikazan ALLOWED_GAME_IDS içinde olmalı'
  );
  const gamesClean = fs
    .readFileSync(path.join(ROOT, 'public/js/economy-games.js'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
  assert.ok(!/\bMath\.random\b|\bgetRandomValues\b/.test(gamesClean), 'economy-games.js içinde istemci RNG ASLA olmamalı');

  // TR & EN anahtar eşliği %100
  const tr = JSON.parse(fs.readFileSync(path.join(ROOT, 'locales', 'tr.json'), 'utf8'));
  const en = JSON.parse(fs.readFileSync(path.join(ROOT, 'locales', 'en.json'), 'utf8'));
  const flatten = (o, p = '') =>
    Object.entries(o || {}).flatMap(([k, v]) =>
      v && typeof v === 'object' && !Array.isArray(v) ? flatten(v, p ? `${p}.${k}` : k) : [p ? `${p}.${k}` : k]
    );
  const trKeys = flatten(tr).sort();
  const enKeys = flatten(en).sort();
  assert.deepEqual(trKeys, enKeys, 'TR ve EN locale anahtarları birebir eşit olmalı');
});
