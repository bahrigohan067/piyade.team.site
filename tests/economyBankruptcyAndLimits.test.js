'use strict';

/**
 * Borsa > Oyunlar: Mola Kaldırma, İflas Kuralı, Parası Kadar Bahis & Yasal Güncelleme Testleri
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const express = require('express');
const session = require('express-session');

const ROOT = path.join(__dirname, '..');
const { i18nMiddleware } = require('../middlewares/i18n');
const EconomyGames = require('../public/js/economy-games');
const { EconomyProxyService } = require('../services/economyProxy');
const { runAvatarCheck } = require('../scripts/check-avatars');

const trLocale = JSON.parse(fs.readFileSync(path.join(ROOT, 'locales', 'tr.json'), 'utf8'));
const enLocale = JSON.parse(fs.readFileSync(path.join(ROOT, 'locales', 'en.json'), 'utf8'));

function flattenKeys(obj, prefix = '') {
  const out = [];
  for (const [k, v] of Object.entries(obj || {})) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      out.push(...flattenKeys(v, key));
    } else {
      out.push(key);
    }
  }
  return out.sort();
}

function getByPath(obj, dotPath) {
  return dotPath.split('.').reduce((acc, part) => (acc && acc[part] !== undefined ? acc[part] : undefined), obj);
}

// ============================================================================
// 1) MOLA & VARSAYILAN GÜNLÜK LİMİT ÇUBUĞU HİÇBİR YERDE KALMADI (DOM + LOCALE)
// ============================================================================
test('1) Mola, ON_BREAK, LOSS_LIMIT_REACHED ve varsayılan günlük kayıp çubuğu tamamen kaldırıldı', () => {
  // Locale taraması
  const forbiddenKeys = [
    'economy.err.ON_BREAK',
    'economy.err.LOSS_LIMIT_REACHED',
    'economy.err.BET_TOO_HIGH',
    'economy.err.NEW_MEMBER_MAX_BET',
    'economy.history.types.admin_break_reset',
    'economy.games.limitsCollapseTitle',
    'economy.games.rgTitle',
    'economy.games.breakStartBtn',
    'economy.games.breakActive',
    'economy.games.breakConfirmTitle',
    'economy.games.breakConfirmBody',
    'economy.games.lossLimitLbl',
    'economy.games.lossLimitLeft',
    'economy.games.replay3Reminder',
    'economy.games.maxAllowedShort',
    'economy.wallet.breakTitle',
    'economy.wallet.breakHint',
  ];

  for (const key of forbiddenKeys) {
    assert.equal(getByPath(trLocale, key), undefined, `TR locale içinde kaldırılmış anahtar kaldı: ${key}`);
    assert.equal(getByPath(enLocale, key), undefined, `EN locale içinde kaldırılmış anahtar kaldı: ${key}`);
  }

  // Yeni gerekli TR/EN anahtarları mevcut ve boş değil
  const requiredKeys = [
    'economy.err.BANKRUPT',
    'economy.err.INSUFFICIENT_FUNDS',
    'economy.err.SELF_LIMIT_REACHED',
    'economy.err.SELF_LIMIT_DISABLED',
    'economy.games.settingsCollapseTitle',
    'economy.games.selfLimitLabel',
    'economy.games.selfLimitRemoveBtn',
    'economy.games.bankruptChip',
    'economy.games.bankruptTitle',
    'economy.games.bankruptDailyBtn',
    'economy.games.bankruptHelpBtn',
    'economy.games.bankruptPortfolioBtn',
    'economy.games.yourBalanceShort',
    'economy.games.balanceCapHint',
    'economy.games.betMaxBtn',
    'economy.games.payoutCapHint',
  ];
  for (const key of requiredKeys) {
    assert.ok(String(getByPath(trLocale, key) || '').trim().length > 0, `TR anahtar eksik: ${key}`);
    assert.ok(String(getByPath(enLocale, key) || '').trim().length > 0, `EN anahtar eksik: ${key}`);
  }

  // Tam TR/EN anahtar eşliği
  assert.deepEqual(flattenKeys(trLocale), flattenKeys(enLocale), 'TR ve EN locale anahtarları %100 eşit olmalı');

  // View ve JS dosyalarında eski mola/limit kalıntısı yok
  const economyEjs = fs.readFileSync(path.join(ROOT, 'views', 'pages', 'economy.ejs'), 'utf8');
  assert.ok(!economyEjs.includes('ecoRgCollapse'), 'economy.ejs içinde ecoRgCollapse kalmamalı');
  assert.ok(!economyEjs.includes('ecoRgMeter'), 'economy.ejs içinde günlük kayıp çubuğu kalmamalı');
  assert.ok(!economyEjs.includes('ecoWalletBreakBtns'), 'economy.ejs içinde cüzdan mola düğmeleri kalmamalı');
  assert.ok(!economyEjs.includes('ecoGamesBreakBtns'), 'economy.ejs içinde oyun mola düğmeleri kalmamalı');
  assert.ok(!economyEjs.includes('ecoReplayReminder'), 'economy.ejs içinde 3 tur mola hatırlatması kalmamalı');
  assert.ok(economyEjs.includes('ecoGameSettingsCollapse'), 'economy.ejs içinde Oyun Ayarlarım açılır alanı olmalı');
  assert.ok(economyEjs.includes('ecoGamesBankruptChip'), 'economy.ejs içinde İflas çipi olmalı');

  const gamesJs = fs.readFileSync(path.join(ROOT, 'public', 'js', 'economy-games.js'), 'utf8');
  assert.ok(!gamesJs.includes('computeEffectiveMaxBet'), 'economy-games.js içinde %25 üst sınır hesabı kalmamalı');
  assert.ok(!gamesJs.includes('ON_BREAK'), 'economy-games.js içinde ON_BREAK kalmamalı');
  assert.ok(!gamesJs.includes('LOSS_LIMIT_REACHED'), 'economy-games.js içinde LOSS_LIMIT_REACHED kalmamalı');
  assert.ok(!gamesJs.includes('Üst sınır:'), 'economy-games.js içinde "Üst sınır:" yazısı kalmamalı');
  assert.ok(!gamesJs.includes('renderResponsibleBar'), 'economy-games.js içinde eski mola çubuğu kalmamalı');

  const appJs = fs.readFileSync(path.join(ROOT, 'public', 'js', 'economy-app.js'), 'utf8');
  assert.ok(!appJs.includes('/break'), 'economy-app.js içinde /break çağrısı kalmamalı');
  assert.ok(!appJs.includes('admin_break_reset'), 'economy-app.js içinde admin_break_reset kalmamalı');

  const routeJs = fs.readFileSync(path.join(ROOT, 'routes', 'economy.js'), 'utf8');
  assert.ok(!routeJs.includes("'/api/break'"), 'routes/economy.js içinde POST /api/break kalmamalı');
});

// ============================================================================
// 2) PARASI KADAR BAHİS, ÇİPLER, KISTIRMA VE İFLAS MANTIĞI (SAF BİRİM TESTLERİ)
// ============================================================================
test('2) Parası kadar bahis: max = bakiye, %25/%50/Hepsi, kıstırma ipucu ve iflas tespiti', () => {
  // Üst sınır tamamen cüzdan bakiyesidir (%25 kuralı yok!)
  assert.equal(EconomyGames.computeWalletBetCap(1812), 1812);
  assert.equal(EconomyGames.computeWalletBetCap(50000), 50000);
  assert.equal(EconomyGames.computeWalletBetCap(0), 0);
  assert.equal(EconomyGames.computeWalletBetCap(-50), 0);

  // Çipler: %25, %50, Hepsi (100)
  assert.equal(EconomyGames.computeChipBetValue(1000, 25, 10), 250);
  assert.equal(EconomyGames.computeChipBetValue(1000, 50, 10), 500);
  assert.equal(EconomyGames.computeChipBetValue(1000, 100, 10), 1000);
  assert.equal(EconomyGames.computeChipBetValue(1812, 100, 10), 1812);
  // Küçük bakiye (15 Pi): %25 = 3 -> minBet (10) altına düşmez ama bakiyeyi de aşmaz
  assert.equal(EconomyGames.computeChipBetValue(15, 25, 10), 10);
  assert.equal(EconomyGames.computeChipBetValue(15, 100, 10), 15);

  // Kıstırma (clamping) + ipucu bayrağı
  const okVal = EconomyGames.clampBetToWallet(400, 1812);
  assert.deepEqual(okVal, { value: 400, exceededBalance: false });

  const overVal = EconomyGames.clampBetToWallet(5000, 1812);
  assert.deepEqual(overVal, { value: 1812, exceededBalance: true });

  const emptyWallet = EconomyGames.clampBetToWallet(100, 0);
  assert.deepEqual(emptyWallet, { value: 0, exceededBalance: true });

  // İflas tespiti (me.bankrupt veya wallet < minBet)
  assert.equal(EconomyGames.isAccountBankrupt({ walletPi: 5, minBet: 10, meBankrupt: false }), true);
  assert.equal(EconomyGames.isAccountBankrupt({ walletPi: 9, minBet: 10, meBankrupt: false }), true);
  assert.equal(EconomyGames.isAccountBankrupt({ walletPi: 10, minBet: 10, meBankrupt: false }), false);
  assert.equal(EconomyGames.isAccountBankrupt({ walletPi: 20, minBet: 25, meBankrupt: false }), true);
  assert.equal(EconomyGames.isAccountBankrupt({ walletPi: 50, minBet: 10, meBankrupt: true }), true);
  assert.equal(EconomyGames.isAccountBankrupt({ walletPi: 100, minBet: 10, meBankrupt: false }), false);
});

// ============================================================================
// 3) HATA KODU EŞLEMELERİ (economyProxy.localizeBotError)
// ============================================================================
test('3) Bot hata kodu eşlemeleri: BANKRUPT, INSUFFICIENT_FUNDS, SELF_LIMIT_REACHED; ON_BREAK yok', () => {
  const proxy = new EconomyProxyService({
    baseUrl: 'http://127.0.0.1:1',
    apiSecret: 'test-secret',
  });
  const tTr = (key) => getByPath(trLocale, key) || key;
  const tEn = (key) => getByPath(enLocale, key) || key;

  const bankrTr = proxy.localizeBotError('BANKRUPT', tTr, 'tr', { minBet: 10 });
  assert.ok(bankrTr.includes('İflas') && bankrTr.includes('10'), `TR BANKRUPT hatalı: ${bankrTr}`);

  const insTr = proxy.localizeBotError('INSUFFICIENT_FUNDS', tTr, 'tr');
  assert.equal(insTr, 'Bakiyen bu bahis için yeterli değil.');

  const insEn = proxy.localizeBotError('INSUFFICIENT_FUNDS', tEn, 'en');
  assert.ok(/balance is not enough/i.test(insEn), `EN INSUFFICIENT_FUNDS hatalı: ${insEn}`);

  const selfTr = proxy.localizeBotError('SELF_LIMIT_REACHED', tTr, 'tr');
  assert.ok(selfTr.includes('Oyun Ayarlarım'), `TR SELF_LIMIT_REACHED hatalı: ${selfTr}`);

  // ON_BREAK ve LOSS_LIMIT_REACHED artık bilinmeyen kod gibi genel hataya düşmeli
  const oldBreak = proxy.localizeBotError('ON_BREAK', tTr, 'tr');
  assert.equal(oldBreak, getByPath(trLocale, 'economy.err.GENERIC'), 'ON_BREAK artık genel hataya düşmeli');

  const oldLoss = proxy.localizeBotError('LOSS_LIMIT_REACHED', tTr, 'tr');
  assert.equal(oldLoss, getByPath(trLocale, 'economy.err.GENERIC'), 'LOSS_LIMIT_REACHED artık genel hataya düşmeli');

  const unknown = proxy.localizeBotError('SOME_FUTURE_CODE_999', tTr, 'tr');
  assert.equal(unknown, getByPath(trLocale, 'economy.err.GENERIC'), 'Bilinmeyen kod genel hataya düşmeli');
});

// ============================================================================
// 4) SUNUCU ROTALARI: POST /borsa/api/break -> 404, POST /borsa/api/settings (limit & removeLimit)
// ============================================================================
test('4) POST /borsa/api/break 404 döner; POST /borsa/api/settings limit kaydet & anında kaldır çalışır', async () => {
  const botRequests = [];
  const botSrv = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const bodyStr = Buffer.concat(chunks).toString('utf8');
      let body = null;
      try {
        body = bodyStr ? JSON.parse(bodyStr) : null;
      } catch (_) {}
      botRequests.push({ method: req.method, url: req.url, body });

      if (req.url.startsWith('/api/economy/settings') && req.method === 'POST') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(
          JSON.stringify({
            ok: true,
            selfLimit: {
              enabled: true,
              amount: body?.removeLimit ? null : body?.limit || null,
              usedToday: 0,
              remainingBudget: body?.removeLimit ? null : body?.limit || null,
              limitReached: false,
            },
          })
        );
      }
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, code: 'NOT_FOUND' }));
    });
  });

  await new Promise((r) => botSrv.listen(0, '127.0.0.1', r));
  const botPort = botSrv.address().port;

  const tmpVol = fs.mkdtempSync(path.join(os.tmpdir(), 'eco-bankr-'));
  const origEnv = {
    ECONOMY_ENABLED: process.env.ECONOMY_ENABLED,
    BOT_API_URL: process.env.BOT_API_URL,
    API_SECRET: process.env.API_SECRET,
    RAILWAY_VOLUME_MOUNT_PATH: process.env.RAILWAY_VOLUME_MOUNT_PATH,
  };
  process.env.ECONOMY_ENABLED = 'true';
  process.env.BOT_API_URL = `http://127.0.0.1:${botPort}`;
  process.env.API_SECRET = 'test-secret-32-chars-minimum-1234';
  process.env.RAILWAY_VOLUME_MOUNT_PATH = tmpVol;

  // Taze economy route & proxy yükle
  delete require.cache[require.resolve('../services/economyProxy')];
  delete require.cache[require.resolve('../routes/economy')];
  const { setEconomyProxyForTesting } = require('../services/economyProxy');
  setEconomyProxyForTesting(
    new EconomyProxyService({
      baseUrl: `http://127.0.0.1:${botPort}`,
      apiSecret: 'test-secret-32-chars-minimum-1234',
    })
  );
  const economyRouter = require('../routes/economy');

  const app = express();
  app.use(express.json());
  app.use(
    session({
      secret: 'test-session-secret-1234567890',
      resave: false,
      saveUninitialized: false,
    })
  );
  app.use(i18nMiddleware);
  app.use((req, res, next) => {
    req.session.csrfToken = 'test-csrf-token-123';
    req.session.user = {
      id: '940100000000000001',
      provider: 'discord',
      displayName: 'TestÜye',
      username: 'testuye',
      registered: true,
      inGuild: true,
    };
    next();
  });
  app.use('/borsa', economyRouter);

  const webSrv = http.createServer(app);
  await new Promise((r) => webSrv.listen(0, '127.0.0.1', r));
  const webPort = webSrv.address().port;

  try {
    // 1) POST /borsa/api/break artık YOK (404)
    const breakRes = await fetch(`http://127.0.0.1:${webPort}/borsa/api/break`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'test-csrf-token-123' },
      body: JSON.stringify({ hours: 24 }),
    });
    assert.equal(breakRes.status, 404, 'POST /borsa/api/break 404 dönmeli');

    // 2) POST /borsa/api/settings -> limit kaydet
    const saveRes = await fetch(`http://127.0.0.1:${webPort}/borsa/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'test-csrf-token-123' },
      body: JSON.stringify({ limit: 5000 }),
    });
    assert.equal(saveRes.status, 200);
    const saveJson = await saveRes.json();
    assert.equal(saveJson.selfLimit.amount, '5000');

    // 3) POST /borsa/api/settings -> anında kaldır (removeLimit: true)
    const remRes = await fetch(`http://127.0.0.1:${webPort}/borsa/api/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': 'test-csrf-token-123' },
      body: JSON.stringify({ removeLimit: true }),
    });
    assert.equal(remRes.status, 200);
    const remJson = await remRes.json();
    assert.equal(remJson.selfLimit.amount, null);

    const lastBot = botRequests[botRequests.length - 1];
    assert.equal(lastBot.body.removeLimit, true, 'Bot /settings çağrısında removeLimit:true iletilmeli');
  } finally {
    setEconomyProxyForTesting(null);
    webSrv.closeAllConnections?.();
    botSrv.closeAllConnections?.();
    await new Promise((r) => webSrv.close(r));
    await new Promise((r) => botSrv.close(r));
    try {
      fs.rmSync(tmpVol, { recursive: true, force: true });
    } catch (_) {}
    for (const [k, v] of Object.entries(origEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    delete require.cache[require.resolve('../services/economyProxy')];
    delete require.cache[require.resolve('../routes/economy')];
  }
});

// ============================================================================
// 5) YASAL BELGELER v1.2 / v1.7, STATİK DENETİM VE AVATAR CHECK
// ============================================================================
test('5) Yasal içerik v1.2/v1.7 (iflas + parası kadar bahis + isteğe bağlı limit) ve check-avatars temiz', () => {
  const ecoTr = fs.readFileSync(path.join(ROOT, 'content', 'legal', 'tr', 'ekonomi-kurallari.md'), 'utf8');
  const ecoEn = fs.readFileSync(path.join(ROOT, 'content', 'legal', 'en', 'ekonomi-kurallari.md'), 'utf8');
  assert.ok(ecoTr.includes('version: 1.2'));
  assert.ok(ecoTr.includes('iflas') && ecoTr.includes('5.000.000 Pi') && ecoTr.includes('100.000 Pi'));
  assert.ok(!ecoTr.includes('Geri Alınamaz Mola'), 'ekonomi-kurallari.md içinde eski geri alınamaz mola kalmamalı');
  assert.ok(!ecoTr.includes('24 saat bekleme süresi'), 'ekonomi-kurallari.md içinde 24 saat limit artırma beklemesi kalmamalı');
  assert.ok(ecoTr.includes('13 yaş ve üzeri'), 'Yaş bilgisi yasal belgede korunmalı');

  assert.ok(ecoEn.includes('version: 1.2'));
  assert.ok(ecoEn.includes('bankruptcy') && ecoEn.includes('5,000,000 Pi') && ecoEn.includes('100,000 Pi'));
  assert.ok(!ecoEn.includes('Irreversible Breaks'), 'EN ekonomi-kurallari.md içinde eski Irreversible Breaks kalmamalı');

  const privTr = fs.readFileSync(path.join(ROOT, 'content', 'legal', 'tr', 'gizlilik-politikasi.md'), 'utf8');
  const privEn = fs.readFileSync(path.join(ROOT, 'content', 'legal', 'en', 'gizlilik-politikasi.md'), 'utf8');
  const kvkkTr = fs.readFileSync(path.join(ROOT, 'content', 'legal', 'tr', 'kvkk-aydinlatma.md'), 'utf8');
  const kvkkEn = fs.readFileSync(path.join(ROOT, 'content', 'legal', 'en', 'kvkk-aydinlatma.md'), 'utf8');

  assert.ok(privTr.includes('version: 1.7') && !privTr.includes('geri alınamaz mola'));
  assert.ok(privEn.includes('version: 1.7') && !privEn.includes('irreversible break'));
  assert.ok(kvkkTr.includes('version: 1.7') && !kvkkTr.includes('kendi kendine mola'));
  assert.ok(kvkkEn.includes('version: 1.7') && !kvkkEn.includes('self-exclusion breaks'));

  // Avatar guardrail betiği temiz geçmeli
  const avRes = runAvatarCheck(ROOT);
  assert.equal(avRes.ok, true, `check-avatars sorun buldu: ${avRes.issues.join('; ')}`);

  // Yeni ui-avatar.js içinde sabit #hex renk ve native dialog yok
  const uiAvatarJs = fs.readFileSync(path.join(ROOT, 'public', 'js', 'ui-avatar.js'), 'utf8');
  const cleanUiAv = uiAvatarJs.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.ok(!/['"`]#[0-9a-fA-F]{3,6}['"`]/.test(cleanUiAv), 'ui-avatar.js içinde sabit #hex renk yasak!');
  assert.ok(!/\b(?:window\.)?(?:alert|confirm|prompt)\s*\(/.test(cleanUiAv), 'ui-avatar.js içinde native dialog yasak!');
});
