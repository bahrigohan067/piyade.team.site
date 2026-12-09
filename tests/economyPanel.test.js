const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

process.env.NODE_ENV = 'test';
process.env.SESSION_SECRET = 'test-session-secret-32-chars-minimum-ok';
process.env.API_SECRET = 'test-api-secret-key';
process.env.DISCORD_CLIENT_ID = '111111111111111111';
process.env.DISCORD_CLIENT_SECRET = 'test-discord-client-secret';
process.env.BASE_URL = 'http://127.0.0.1:3001';

const appConfig = require('../config/app.config');
const economyConfig = require('../config/economy.config');
const legalConfig = require('../config/legal.config');
const { ROLES } = require('../config/roles.config');
const { MemberStore, setDefaultMemberStore } = require('../services/memberStore');
const { EconomyProxyService, setEconomyProxyForTesting } = require('../services/economyProxy');
const { EconomySseBridge, setEconomySseBridgeForTesting } = require('../services/economySseBridge');
const { EconomyTermsStore, setEconomyTermsStoreForTesting } = require('../services/economyTermsStore');
const economyRouter = require('../routes/economy');
const { createServerApp } = require('../server');

const MarketChart = require('../public/js/market-chart');
const EconomyKpi = require('../public/js/economy-kpi');
const EconomyGames = require('../public/js/economy-games');
const EconomyApp = require('../public/js/economy-app');

const DISC_REG = '700000000000000001';
const DISC_UNREG = '700000000000000002';
const DISC_SUSP = '700000000000000003';

async function waitFor(fn, timeoutMs = 4000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (fn()) return true;
    await new Promise((r) => setTimeout(r, 25));
  }
  return Boolean(fn());
}

function createSignedSession(app, userObj = null, identityObj = null) {
  return new Promise((resolve, reject) => {
    const sid = `ecotest_${crypto.randomBytes(12).toString('hex')}`;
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

function startMockEconomyBotServer() {
  const capturedRequests = [];
  const lifecycleCalls = [];
  let forceOffline = false;
  let forceInternalErrorCode = null;
  let sseClients = [];
  let sseConnectCount = 0;
  const sseLastEventIds = [];

  const sampleAssets = [
    {
      code: 'PYDH',
      nameTr: 'Piyade Holding',
      nameEn: 'Piyade Holdings',
      sector: 'holding',
      tier: 1,
      pinned: true,
      priceMilli: '125500',
      changePct: 3.42,
      volume24hPi: '48200',
      sparkline: [120000, 121500, 123000, 124200, 125500],
      haltedUntil: 0,
    },
    {
      code: 'TACM',
      nameTr: 'Taç Madencilik',
      nameEn: 'Crown Mining',
      sector: 'energy',
      tier: 1,
      pinned: true,
      priceMilli: '88200',
      changePct: -1.15,
      volume24hPi: '31000',
      sparkline: [90000, 89500, 88800, 88200],
      haltedUntil: 0,
    },
    {
      code: 'BCNG',
      nameTr: 'Bakanlık Enerji',
      nameEn: 'Ministry Energy',
      sector: 'energy',
      tier: 1,
      pinned: true,
      priceMilli: '64000',
      changePct: 0.0,
      volume24hPi: '19500',
      sparkline: [64000, 64000, 64000],
      haltedUntil: 0,
    },
  ];

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');

    if (url.pathname === '/api/economy/stream') {
      sseConnectCount += 1;
      sseLastEventIds.push(req.headers['last-event-id'] || null);
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      res.write(`id: 1\nevent: snapshot\ndata: ${JSON.stringify({ mood: { score: 62, label: 'Optimistic' } })}\n\n`);
      sseClients.push(res);
      req.on('close', () => {
        sseClients = sseClients.filter((c) => c !== res);
      });
      return;
    }

    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      let body = null;
      try {
        body = rawBody ? JSON.parse(rawBody) : null;
      } catch (_) {}

      capturedRequests.push({
        method: req.method,
        pathname: url.pathname,
        search: url.search,
        headers: { ...req.headers },
        body,
      });

      const sendJson = (status, data) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(data));
      };

      if (url.pathname.startsWith('/api/member/') && url.pathname.endsWith('/roles')) {
        const id = url.pathname.split('/')[3];
        if (id === DISC_UNREG) {
          return sendJson(200, { id, displayName: 'Kayitsiz', roles: [], level: 'unregistered', registered: false });
        }
        if (id === DISC_SUSP) {
          return sendJson(200, {
            id,
            displayName: 'AskidaUye',
            roles: [ROLES.REGISTERED, ROLES.SUSPENDED],
            level: 'registered',
            registered: true,
          });
        }
        return sendJson(200, {
          id,
          displayName: `Uye_${id.slice(-2)}`,
          roles: [ROLES.REGISTERED],
          level: 'registered',
          registered: true,
        });
      }

      if (url.pathname === '/api/members/directory') {
        return sendJson(200, {
          ok: true,
          members: [{ discordId: DISC_REG, displayName: 'PiyadeKaptan', avatarUrl: null }],
        });
      }

      if (forceOffline && url.pathname.startsWith('/api/economy/')) {
        return sendJson(503, { ok: false, code: 'ECONOMY_WRITE_LOCKED', error: 'SQLITE_BUSY internal secret path /var/db' });
      }

      if (forceInternalErrorCode && url.pathname.startsWith('/api/economy/')) {
        return sendJson(400, {
          ok: false,
          code: forceInternalErrorCode,
          error: 'INTERNAL_SECRET_STACK_TRACE: /srv/bot/db.sqlite failed at line 999',
        });
      }

      if (url.pathname.startsWith('/api/economy/accounts/') && url.pathname.endsWith('/status')) {
        lifecycleCalls.push({ pathname: url.pathname, body, headers: { ...req.headers } });
        return sendJson(200, { ok: true, status: body?.status });
      }

      if (url.pathname === '/api/economy/me') {
        return sendJson(200, {
          ok: true,
          acct: req.headers['x-acting-account'],
          walletPi: '12500',
          portfolioValuePi: '8400',
          netWorthPi: '20900',
          todayPnlPi: '650',
          streak: 4,
          dailyClaimedToday: false,
          privacyHidden: false,
          gamesEligible: true,
          responsibleGaming: { dailyLossLimitPi: '5000', todayLossPi: '400', breakUntil: 0 },
        });
      }

      if (url.pathname === '/api/economy/markets') {
        return sendJson(200, {
          ok: true,
          assets: sampleAssets,
          mood: { score: 62, labelTr: 'İyimser', labelEn: 'Optimistic' },
        });
      }

      if (url.pathname === '/api/economy/daily') {
        return sendJson(200, { ok: true, rewardPi: '500', newBalancePi: '13000', streak: 5 });
      }

      if (url.pathname.startsWith('/api/economy/markets/') && url.pathname.endsWith('/buy')) {
        const code = url.pathname.split('/')[4];
        return sendJson(200, {
          ok: true,
          code,
          spendPi: body?.spendPi,
          microUnits: '7928286',
          feePi: '5',
          newBalancePi: '11500',
        });
      }

      if (url.pathname === '/api/economy/leaderboard') {
        return sendJson(200, {
          ok: true,
          period: url.searchParams.get('period') || 'week',
          items: [
            { rank: 1, acct: `d:${DISC_REG}`, label: 'PiyadeKaptan', netWorth: '20900', privacyHidden: false, isStaff: false, rewardEligible: true },
          ],
          myRank: 1,
          totalAccounts: 12,
        });
      }

      return sendJson(200, { ok: true, items: [] });
    });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        server,
        url: `http://127.0.0.1:${server.address().port}`,
        capturedRequests,
        lifecycleCalls,
        setOffline(v) {
          forceOffline = Boolean(v);
        },
        setInternalError(code) {
          forceInternalErrorCode = code;
        },
        getSseStats() {
          return { connectCount: sseConnectCount, activeClients: sseClients.length, lastEventIds: [...sseLastEventIds] };
        },
        pushSse(id, eventName, payload) {
          const frame = `id: ${id}\nevent: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
          for (const c of [...sseClients]) {
            try {
              c.write(frame);
            } catch (_) {}
          }
        },
        dropAllSse() {
          for (const c of [...sseClients]) {
            try {
              c.end();
            } catch (_) {}
          }
          sseClients = [];
        },
      });
    });
  });
}

// ============================================================================
// 1) ERİŞİM KONTROLÜ, ÖZELLİK BAYRAĞI, SEO VE VEKİL GÜVENLİĞİ (E2E)
// ============================================================================
test('Borsa paneli: özellik bayrağı, erişim kapısı, vekil beyaz listesi, spoofing koruması, CSRF, hız sınırı, yaşam döngüsü', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'piyade-eco-test-'));
  const prevEcoEnabled = process.env.ECONOMY_ENABLED;
  const prevBotUrl = appConfig.BOT_API_URL;

  const botSrv = await startMockEconomyBotServer();
  appConfig.BOT_API_URL = botSrv.url;

  const memberStore = new MemberStore({ baseDir: path.join(tmpDir, 'members'), silentWarning: true });
  setDefaultMemberStore(memberStore);

  const termsStore = new EconomyTermsStore({ dataDir: path.join(tmpDir, 'eco-ui') });
  setEconomyTermsStoreForTesting(termsStore);

  const proxy = new EconomyProxyService({ baseUrl: botSrv.url, apiSecret: process.env.API_SECRET });
  setEconomyProxyForTesting(proxy);

  const sseBridge = new EconomySseBridge({ baseUrl: botSrv.url, apiSecret: process.env.API_SECRET, proxy });
  setEconomySseBridgeForTesting(sseBridge);

  economyRouter.resetRateLimiters();

  // Google test üyeleri oluştur
  const activeGoogle = memberStore.createMember({
    googleSub: 'gsub-eco-active-1',
    email: 'active.eco@example.com',
    emailVerified: true,
    googleName: 'Active Real Name',
    nickname: 'AktifGoogleUye',
    ageGroup: '18_plus',
    status: 'active',
  }).member;

  const pendingGoogle = memberStore.createMember({
    googleSub: 'gsub-eco-pending-1',
    email: 'pending.eco@example.com',
    emailVerified: true,
    googleName: 'Pending Real Name',
    nickname: 'BekleyenGoogle',
    ageGroup: '18_plus',
    status: 'pending',
  }).member;

  const suspendedGoogle = memberStore.createMember({
    googleSub: 'gsub-eco-susp-1',
    email: 'susp.eco@example.com',
    emailVerified: true,
    googleName: 'Susp Real Name',
    nickname: 'AskidaGoogle',
    ageGroup: '18_plus',
    status: 'suspended',
  }).member;

  // Varsayılan (ECONOMY_ENABLED=false) testi için önce kapalı başlat
  delete process.env.ECONOMY_ENABLED;
  const app = createServerApp();
  const webSrv = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () =>
      resolve({ server: s, url: `http://127.0.0.1:${s.address().port}` })
    );
  });

  t.after(async () => {
    sseBridge.stop();
    await new Promise((r) => webSrv.server.close(r));
    await new Promise((r) => botSrv.server.close(r));
    appConfig.BOT_API_URL = prevBotUrl;
    if (prevEcoEnabled === undefined) delete process.env.ECONOMY_ENABLED;
    else process.env.ECONOMY_ENABLED = prevEcoEnabled;
    setDefaultMemberStore(null);
    setEconomyProxyForTesting(null);
    setEconomySseBridgeForTesting(null);
    setEconomyTermsStoreForTesting(null);
    economyRouter.resetRateLimiters();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const guestSess = await createSignedSession(app, null);
  const discRegSess = await createSignedSession(app, {
    id: DISC_REG,
    identity: 'discord',
    username: 'kaptan',
    displayName: 'PiyadeKaptan',
    roles: [ROLES.REGISTERED],
    level: 'registered',
    registered: true,
    inGuild: true,
    rolesSyncedAt: Date.now(),
  });
  const discUnregSess = await createSignedSession(app, {
    id: DISC_UNREG,
    identity: 'discord',
    username: 'kayitsiz',
    displayName: 'Kayitsiz',
    roles: [],
    level: 'unregistered',
    registered: false,
    inGuild: true,
    rolesSyncedAt: Date.now(),
  });
  const discSuspSess = await createSignedSession(app, {
    id: DISC_SUSP,
    identity: 'discord',
    username: 'askida',
    displayName: 'AskidaUye',
    roles: [ROLES.REGISTERED, ROLES.SUSPENDED],
    level: 'registered',
    registered: true,
    inGuild: true,
    rolesSyncedAt: Date.now(),
  });
  const googleActiveSess = await createSignedSession(
    app,
    {
      id: `g:${activeGoogle.id}`,
      memberId: activeGoogle.id,
      kind: 'google',
      displayName: activeGoogle.displayName,
      status: 'active',
      registered: true,
    },
    { kind: 'google', memberId: activeGoogle.id }
  );
  const googlePendingSess = await createSignedSession(
    app,
    {
      id: `g:${pendingGoogle.id}`,
      memberId: pendingGoogle.id,
      kind: 'google',
      displayName: pendingGoogle.displayName,
      status: 'pending',
      registered: false,
    },
    { kind: 'google', memberId: pendingGoogle.id }
  );
  const googleSuspSess = await createSignedSession(
    app,
    {
      id: `g:${suspendedGoogle.id}`,
      memberId: suspendedGoogle.id,
      kind: 'google',
      displayName: suspendedGoogle.displayName,
      status: 'suspended',
      registered: false,
    },
    { kind: 'google', memberId: suspendedGoogle.id }
  );

  // A) ECONOMY_ENABLED=false iken /borsa* kesin 404 ve sol menüde GİZLİ
  assert.equal((await fetch(`${webSrv.url}/borsa`, { headers: { Cookie: discRegSess.cookie } })).status, 404);
  assert.equal((await fetch(`${webSrv.url}/en/borsa`, { headers: { Cookie: discRegSess.cookie } })).status, 404);
  assert.equal((await fetch(`${webSrv.url}/borsa/api/me`, { headers: { Cookie: discRegSess.cookie } })).status, 404);
  const homeOffHtml = await (await fetch(`${webSrv.url}/`, { headers: { Cookie: discRegSess.cookie } })).text();
  assert.ok(!homeOffHtml.includes('href="/borsa"'), 'ECONOMY_ENABLED=false iken sol menüde /borsa görünmemeli');

  // B) ECONOMY_ENABLED=true aç
  process.env.ECONOMY_ENABLED = 'true';

  // Sol menüde YALNIZCA tek /borsa öğesi görünür
  const homeOnHtml = await (await fetch(`${webSrv.url}/`, { headers: { Cookie: discRegSess.cookie } })).text();
  const borsaMenuMatches = homeOnHtml.match(/href="\/borsa"/g) || [];
  assert.equal(borsaMenuMatches.length, 1, 'Sol menüde tam olarak 1 adet /borsa öğesi olmalı');

  // robots.txt & sitemap.xml
  const robotsTxt = await (await fetch(`${webSrv.url}/robots.txt`)).text();
  assert.ok(robotsTxt.includes('Disallow: /borsa'), 'robots.txt Disallow: /borsa içermeli');
  const sitemapXml = await (await fetch(`${webSrv.url}/sitemap.xml`)).text();
  assert.ok(!sitemapXml.includes('/borsa'), 'sitemap.xml /borsa içermemeli');

  // Ziyaretçi -> kapı ekranı + API 401
  const guestPage = await fetch(`${webSrv.url}/borsa`, { headers: { Cookie: guestSess.cookie } });
  assert.equal(guestPage.headers.get('x-robots-tag'), 'noindex, nofollow');
  const guestHtml = await guestPage.text();
  assert.ok(guestHtml.includes('noindex, nofollow'));
  assert.ok(guestHtml.includes('eco-gate'), 'Ziyaretçiye kibar giriş kapısı gösterilmeli');
  assert.equal((await fetch(`${webSrv.url}/borsa/api/me`, { headers: { Cookie: guestSess.cookie } })).status, 401);

  // Kayıtsız / Askıda Discord ve Bekleyen / Askıda Google -> API 403
  for (const [lbl, sess, expectRedirect] of [
    ['Kayıtsız Discord', discUnregSess, null],
    ['Askıda Discord', discSuspSess, null],
    ['Bekleyen Google', googlePendingSess, '/basvuru-durumu'],
    ['Askıda Google', googleSuspSess, '/giris/askida'],
  ]) {
    const apiRes = await fetch(`${webSrv.url}/borsa/api/me`, { headers: { Cookie: sess.cookie } });
    assert.equal(apiRes.status, 403, `${lbl} için /borsa/api/me 403 dönmeli`);
    const pageRes = await fetch(`${webSrv.url}/borsa`, { headers: { Cookie: sess.cookie }, redirect: 'manual' });
    if (expectRedirect) {
      assert.equal(pageRes.status, 302, `${lbl} ${expectRedirect} sayfasına yönlenmeli`);
      assert.equal(pageRes.headers.get('location'), expectRedirect);
    } else {
      const pageHtml = await pageRes.text();
      assert.ok(pageHtml.includes('eco-gate'), `${lbl} için /borsa kapı ekranını göstermeli`);
    }
  }

  // Kayıtlı Discord & Aktif Google -> tam SPA 200 + doğru X-Acting-Account
  const discPageRes = await fetch(`${webSrv.url}/borsa`, { headers: { Cookie: discRegSess.cookie } });
  assert.equal(discPageRes.status, 200);
  assert.equal(discPageRes.headers.get('x-robots-tag'), 'noindex, nofollow');
  const discPageHtml = await discPageRes.text();
  assert.ok(discPageHtml.includes('id="ecoRoot"'));
  assert.ok(discPageHtml.includes('/yasal/ekonomi-kurallari'));

  const gPageRes = await fetch(`${webSrv.url}/en/borsa`, { headers: { Cookie: googleActiveSess.cookie } });
  assert.equal(gPageRes.status, 200);
  const gPageHtml = await gPageRes.text();
  assert.ok(gPageHtml.includes('id="ecoRoot"'));
  assert.ok(gPageHtml.includes('/en/yasal/ekonomi-kurallari'));

  // C) X-Acting-Account SAHTECİLİK (SPOOFING) TESTİ: İstemci başka hesap başlığı gönderse bile oturum hesabı kullanılır!
  botSrv.capturedRequests.length = 0;
  const spoofMeRes = await fetch(`${webSrv.url}/borsa/api/me`, {
    headers: {
      Cookie: discRegSess.cookie,
      'X-Acting-Account': 'd:999999999999999999',
    },
  });
  assert.equal(spoofMeRes.status, 200);
  const spoofMeJson = await spoofMeRes.json();
  assert.equal(spoofMeJson.acct, `d:${DISC_REG}`, 'İstemcinin gönderdiği sahte X-Acting-Account ASLA kullanılmamalı');
  const lastBotReq = botSrv.capturedRequests.find((r) => r.pathname === '/api/economy/me');
  assert.equal(lastBotReq.headers['x-acting-account'], `d:${DISC_REG}`);
  assert.equal(lastBotReq.headers['x-actor-type'], 'site-service');
  assert.equal(lastBotReq.headers['x-actor-id'], 'site');

  // Aktif Google üyesi -> g:<memberId>
  const gMeRes = await fetch(`${webSrv.url}/borsa/api/me`, {
    headers: { Cookie: googleActiveSess.cookie, 'X-Acting-Account': 'd:123456' },
  });
  assert.equal(gMeRes.status, 200);
  const gMeJson = await gMeRes.json();
  assert.equal(gMeJson.acct, `g:${activeGoogle.id}`);

  // D) Beyaz liste dışı uçlar 404; path-injection 400/404 (bota hiç ulaşmaz)
  assert.equal((await fetch(`${webSrv.url}/borsa/api/evil-endpoint`, { headers: { Cookie: discRegSess.cookie } })).status, 404);
  botSrv.capturedRequests.length = 0;
  const injRes = await fetch(`${webSrv.url}/borsa/api/markets/..%2F..%2Fadmin`, {
    headers: { Cookie: discRegSess.cookie },
  });
  assert.ok([400, 404].includes(injRes.status), 'Path traversal 400 veya 404 ile engellenmeli');
  const badParamRes = await fetch(`${webSrv.url}/borsa/api/markets/BAD!CODE`, {
    headers: { Cookie: discRegSess.cookie },
  });
  assert.equal(badParamRes.status, 400, 'Geçersiz varlık kodu 400 dönmeli');
  assert.equal(botSrv.capturedRequests.length, 0, 'Path injection bota hiç iletilmemeli');

  const badCodeBuy = await fetch(`${webSrv.url}/borsa/api/markets/BAD!CODE/buy`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: discRegSess.cookie,
      'X-CSRF-Token': discRegSess.csrfToken,
    },
    body: JSON.stringify({ amountPi: '100' }),
  });
  assert.equal(badCodeBuy.status, 400);

  // E) CSRF koruması: X-CSRF-Token olmadan POST 403
  const noCsrfRes = await fetch(`${webSrv.url}/borsa/api/daily`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: discRegSess.cookie },
    body: '{}',
  });
  assert.equal(noCsrfRes.status, 403);

  // F) Yazan istekte Idempotency-Key iletimi
  botSrv.capturedRequests.length = 0;
  const dailyRes = await fetch(`${webSrv.url}/borsa/api/daily`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: discRegSess.cookie,
      'X-CSRF-Token': discRegSess.csrfToken,
    },
    body: '{}',
  });
  assert.equal(dailyRes.status, 200);
  const botDaily = botSrv.capturedRequests.find((r) => r.pathname === '/api/economy/daily');
  assert.ok(botDaily && typeof botDaily.headers['idempotency-key'] === 'string' && botDaily.headers['idempotency-key'].length >= 8);

  // G) Bot iç hata metinleri ASLA sızdırılmaz; yerelleştirilmiş hata döner
  botSrv.setInternalError('INSUFFICIENT_FUNDS');
  const errTrRes = await fetch(`${webSrv.url}/borsa/api/markets/PYDH/buy`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: discRegSess.cookie,
      'X-CSRF-Token': discRegSess.csrfToken,
    },
    body: JSON.stringify({ amountPi: '500' }),
  });
  assert.equal(errTrRes.status, 400);
  const errTrText = await errTrRes.text();
  assert.ok(!errTrText.includes('INTERNAL_SECRET_STACK_TRACE'), 'Botun iç hata metni kullanıcıya ASLA sızmamalı');
  assert.ok(!errTrText.includes('/srv/bot/db.sqlite'));
  assert.ok(errTrText.includes('Bakiyen bu bahis için yeterli değil'), `TR yerelleştirilmiş hata mesajı dönmeli: ${errTrText}`);
  botSrv.setInternalError(null);

  // H) Bot çevrimdışıyken son bilinen piyasa görüntüsü stale:true olarak döner
  const mktOk = await fetch(`${webSrv.url}/borsa/api/markets`, { headers: { Cookie: discRegSess.cookie } });
  assert.equal(mktOk.status, 200);
  proxy.clearCaches();
  botSrv.setOffline(true);
  const mktStale = await fetch(`${webSrv.url}/borsa/api/markets`, { headers: { Cookie: discRegSess.cookie } });
  assert.equal(mktStale.status, 200);
  const mktStaleJson = await mktStale.json();
  assert.equal(mktStaleJson.stale, true, 'Bot kapalıyken son bilinen piyasa görüntüsü stale:true dönmeli');
  assert.equal(mktStaleJson.assets.length, 3);
  botSrv.setOffline(false);

  // I) Sürümlü ilk kullanım kuralları kabulü
  assert.equal(termsStore.hasAccepted(`d:${DISC_REG}`), false);
  const acceptRes = await fetch(`${webSrv.url}/borsa/api/terms/accept`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: discRegSess.cookie,
      'X-CSRF-Token': discRegSess.csrfToken,
    },
    body: '{}',
  });
  assert.equal(acceptRes.status, 200);
  assert.equal(termsStore.hasAccepted(`d:${DISC_REG}`, economyConfig.ECONOMY_TERMS_VERSION), true);
  assert.equal(termsStore.hasAccepted(`d:${DISC_REG}`, '2.0'), false, 'Sürüm yükseldiğinde yeniden kabul istenmeli');

  // J) Hesap başına yazma hız sınırı (40/dk -> 41. istekte 429)
  economyRouter.resetRateLimiters();
  for (let i = 0; i < 40; i += 1) {
    const r = await fetch(`${webSrv.url}/borsa/api/terms/accept`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: googleActiveSess.cookie,
        'X-CSRF-Token': googleActiveSess.csrfToken,
      },
      body: '{}',
    });
    assert.equal(r.status, 200, `Yazma #${i + 1} başarılı olmalı`);
  }
  const r41 = await fetch(`${webSrv.url}/borsa/api/terms/accept`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: googleActiveSess.cookie,
      'X-CSRF-Token': googleActiveSess.csrfToken,
    },
    body: '{}',
  });
  assert.equal(r41.status, 429, '41. yazma isteği hesap bazlı hız sınırından 429 dönmeli');
  assert.ok(Number(r41.headers.get('retry-after')) >= 1);

  // K) Google üyesi yaşam döngüsü senkronu: suspended -> frozen, active -> active, delete -> deleted + terms temizliği
  termsStore.recordAcceptance(`g:${activeGoogle.id}`);
  botSrv.lifecycleCalls.length = 0;
  memberStore.updateMember(activeGoogle.id, { status: 'suspended', suspensionReason: 'Test' });
  await waitFor(() => botSrv.lifecycleCalls.length > 0);
  assert.ok(
    botSrv.lifecycleCalls.some((c) => c.pathname === `/api/economy/accounts/${encodeURIComponent(`g:${activeGoogle.id}`)}/status` && c.body?.status === 'frozen'),
    'Google üyesi askıya alınınca bot ekonomi hesabı frozen yapılmalı'
  );

  memberStore.updateMember(activeGoogle.id, { status: 'active' });
  await waitFor(() => botSrv.lifecycleCalls.some((c) => c.body?.status === 'active'));
  assert.ok(
    botSrv.lifecycleCalls.some((c) => c.body?.status === 'active'),
    'Google üyesi aktifleştirilince bot ekonomi hesabı active yapılmalı'
  );

  memberStore.deleteMember(activeGoogle.id);
  await waitFor(() => botSrv.lifecycleCalls.some((c) => c.body?.status === 'deleted'));
  assert.ok(
    botSrv.lifecycleCalls.some((c) => c.body?.status === 'deleted'),
    'Google üyesi silinince bot ekonomi hesabı deleted/anonimleştirilmeli'
  );
  assert.equal(termsStore.hasAccepted(`g:${activeGoogle.id}`), false, 'Hesap silinince kural kabul kaydı da silinmeli');
});

// ============================================================================
// 2) SSE KÖPRÜSÜ: TEK BOT BAĞLANTISI, GİZLİLİK YALITIMI VE LAST-EVENT-ID
// ============================================================================
test('EconomySseBridge: tek upstream bağlantısı, kesin olay gizliliği (wallet/fill/game/duel) ve Last-Event-ID yenileme', async (t) => {
  const botSrv = await startMockEconomyBotServer();
  const bridge = new EconomySseBridge({
    baseUrl: botSrv.url,
    apiSecret: process.env.API_SECRET,
    heartbeatMs: 60000,
    rng: () => 0.1,
  });

  t.after(async () => {
    bridge.stop();
    await new Promise((r) => botSrv.server.close(r));
  });

  const makeMockClient = () => {
    const writes = [];
    const handlers = {};
    const res = {
      writableEnded: false,
      status() {
        return this;
      },
      setHeader() {},
      flushHeaders() {},
      on(ev, fn) {
        handlers[`res:${ev}`] = fn;
      },
      write(chunk) {
        writes.push(String(chunk));
        return true;
      },
      end() {
        this.writableEnded = true;
      },
    };
    const req = {
      headers: {},
      on(ev, fn) {
        handlers[ev] = fn;
      },
    };
    return { req, res, writes, close: () => handlers.close && handlers.close() };
  };

  const clientA = makeMockClient();
  const clientB = makeMockClient();
  const clientC = makeMockClient();

  bridge.subscribeBrowser('d:1001', clientA.req, clientA.res);
  bridge.subscribeBrowser('d:2002', clientB.req, clientB.res);
  bridge.subscribeBrowser('g:mem_3003', clientC.req, clientC.res);

  await waitFor(() => botSrv.getSseStats().connectCount >= 1 && botSrv.getSseStats().activeClients >= 1);

  // 3 farklı hesap bağlansa da bota YALNIZCA 1 kalıcı SSE bağlantısı açılır!
  const botStats = botSrv.getSseStats();
  assert.equal(botStats.connectCount, 1, 'Çoklu tarayıcı abonesine rağmen bota yalnızca TEK SSE bağlantısı açılmalı');

  clientA.writes.length = 0;
  clientB.writes.length = 0;
  clientC.writes.length = 0;

  // 1) Kamusal tick olayı -> HERKESE ulaşır
  botSrv.pushSse('10', 'tick', { code: 'PYDH', priceMilli: '126000' });
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(clientA.writes.join('').includes('event: tick'));
  assert.ok(clientB.writes.join('').includes('event: tick'));
  assert.ok(clientC.writes.join('').includes('event: tick'));

  clientA.writes.length = 0;
  clientB.writes.length = 0;
  clientC.writes.length = 0;

  // 2) Kişiye özel wallet / fill / game olayı -> YALNIZCA d:1001'e! d:2002 ve g:mem_3003 ASLA göremez!
  botSrv.pushSse('11', 'wallet', { acct: 'd:1001', balancePi: '99999', secretTag: 'ONLY_A_WALLET' });
  botSrv.pushSse('12', 'fill', { acct: 'd:1001', code: 'PYDH', orderId: 'ord_secret_A' });
  botSrv.pushSse('13', 'game', { acct: 'd:1001', sessionId: 'sess_secret_A' });
  await new Promise((r) => setTimeout(r, 60));

  const outA = clientA.writes.join('');
  const outB = clientB.writes.join('');
  const outC = clientC.writes.join('');
  assert.ok(outA.includes('ONLY_A_WALLET'), 'Sahibi d:1001 wallet olayını almalı');
  assert.ok(outA.includes('ord_secret_A'), 'Sahibi d:1001 fill olayını almalı');
  assert.ok(outA.includes('sess_secret_A'), 'Sahibi d:1001 game olayını almalı');
  assert.ok(!outB.includes('ONLY_A_WALLET') && !outB.includes('ord_secret_A') && !outB.includes('sess_secret_A'), 'd:2002 başka hesabın özel olaylarını ASLA almamalı');
  assert.ok(!outC.includes('ONLY_A_WALLET') && !outC.includes('ord_secret_A') && !outC.includes('sess_secret_A'), 'g:mem_3003 başka hesabın özel olaylarını ASLA almamalı');

  clientA.writes.length = 0;
  clientB.writes.length = 0;
  clientC.writes.length = 0;

  // 3) Düello olayı -> YALNIZCA challengerAcct (d:1001) ve opponentAcct (g:mem_3003) alır; d:2002 ASLA göremez!
  botSrv.pushSse('14', 'duel', {
    kind: 'offered',
    duelId: 'duel_priv_99',
    challengerAcct: 'd:1001',
    opponentAcct: 'g:mem_3003',
    betPi: '500',
  });
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(clientA.writes.join('').includes('duel_priv_99'), 'Meydan okuyan d:1001 düello olayını almalı');
  assert.ok(clientC.writes.join('').includes('duel_priv_99'), 'Rakip g:mem_3003 düello olayını almalı');
  assert.ok(!clientB.writes.join('').includes('duel_priv_99'), 'Üçüncü şahıs d:2002 düello olayını ASLA almamalı');

  // 4) Upstream bağlantısı kopunca Last-Event-ID: 14 ile yeniden bağlanır
  botSrv.dropAllSse();
  await waitFor(() => botSrv.getSseStats().connectCount >= 2, 6000);
  const statsAfter = botSrv.getSseStats();
  assert.ok(statsAfter.connectCount >= 2, 'Bağlantı kopunca otomatik yeniden bağlanmalı');
  assert.equal(statsAfter.lastEventIds[1], '14', 'Yeniden bağlanırken Last-Event-ID gönderilmeli');
});

// ============================================================================
// 3) SAF CANVAS GRAFİK MOTORU (market-chart.js) BİRİM TESTLERİ
// ============================================================================
test('MarketChart: koordinat haritalama, LTTB küçültme, mum birleştirme, SMA/EMA, karşılaştırma, brush zoom, gizliyken çizmeme', () => {
  // Koordinat haritalayıcı
  const mapper = MarketChart.createCoordinateMapper({
    width: 600,
    height: 300,
    padLeft: 20,
    padRight: 80,
    padTop: 20,
    padBottom: 40,
    minVal: 100,
    maxVal: 200,
    count: 11,
  });
  assert.equal(mapper.indexToX(0), 20);
  assert.equal(mapper.indexToX(10), 520);
  assert.equal(mapper.xToIndex(270), 5);
  assert.equal(mapper.valueToY(200), 20);
  assert.equal(mapper.valueToY(100), 260);
  assert.equal(mapper.valueToY(150), 140);

  // LTTB küçültme: 2000 nokta -> 120 nokta, uç noktalar korunur
  const bigSeries = Array.from({ length: 2000 }, (_, i) => ({
    ts: 1700000000000 + i * 60000,
    o: 100000 + Math.sin(i / 25) * 5000,
    h: 102000 + Math.sin(i / 25) * 5000,
    l: 98000 + Math.sin(i / 25) * 5000,
    c: 100000 + Math.sin(i / 25) * 5000,
    v: 100,
  }));
  const reduced = MarketChart.lttbDownsample(bigSeries, 120);
  assert.equal(reduced.length, 120);
  assert.equal(reduced[0].ts, bigSeries[0].ts);
  assert.equal(reduced[reduced.length - 1].ts, bigSeries[bigSeries.length - 1].ts);

  // Mum birleştirme (aggregateCandles: t milisaniye, bucketSec saniye)
  const agg = MarketChart.aggregateCandles(
    [
      { t: 0, o: 10, h: 15, l: 8, c: 12, v: 50 },
      { t: 60_000, o: 12, h: 20, l: 11, c: 18, v: 70 },
      { t: 120_000, o: 18, h: 19, l: 14, c: 15, v: 30 },
      { t: 180_000, o: 15, h: 22, l: 15, c: 21, v: 90 },
    ],
    120
  );
  assert.equal(agg.length, 2);
  assert.equal(agg[0].o, 10);
  assert.equal(agg[0].h, 20);
  assert.equal(agg[0].l, 8);
  assert.equal(agg[0].c, 18);
  assert.equal(agg[0].v, 120);

  // SMA & EMA
  const sma = MarketChart.computeSMA([10, 20, 30, 40, 50], 3);
  assert.equal(sma[0], null);
  assert.equal(sma[1], null);
  assert.equal(sma[2], 20);
  assert.equal(sma[3], 30);
  assert.equal(sma[4], 40);

  const ema = MarketChart.computeEMA([10, 20, 30, 40], 3);
  assert.equal(ema[0], 10);
  assert.ok(ema[3] > 25 && ema[3] < 40);

  // 2 varlık %0 normalize karşılaştırma
  const norm = MarketChart.normalizeCompareSeries([{ c: 100 }, { c: 110 }, { c: 95 }]);
  assert.equal(norm[0].pct, 0);
  assert.ok(Math.abs(norm[1].pct - 10) < 0.0001);
  assert.ok(Math.abs(norm[2].pct - -5) < 0.0001);

  // Brush zoom penceresi sınır koruma
  const vp = MarketChart.clampViewport(-10, 500, 100);
  assert.deepEqual(vp, { start: 0, end: 99 });
  const tiny = MarketChart.clampViewport(50, 51, 100, 5);
  assert.ok(tiny.end - tiny.start >= 4);

  // Seriler arası geçiş (morph)
  const morphed = MarketChart.interpolateSeries([0, 100], [100, 0], 0.5);
  assert.deepEqual(morphed, [50, 50]);

  // Görünmez durumda çizim yapmaz (headless instance testi)
  const chart = MarketChart.createMarketChart(null, { reducedMotion: true });
  chart.setVisible(false);
  assert.equal(chart.isRenderActive(), false);
  const drawsBefore = chart.getDrawCount();
  chart.setData(bigSeries.slice(0, 20));
  assert.equal(chart.getDrawCount(), drawsBefore, 'Gizliyken hiç çizim yapılmamalı');
  chart.destroy();
});

// ============================================================================
// 4) GELİŞMİŞ PULSE KPI ŞERİDİ (economy-kpi.js) BİRİM TESTLERİ
// ============================================================================
test('EconomyKpi: kompakt sayı biçimlendirme (TR/EN), delta yönü, sparkline morph, ibre açısı', () => {
  const trMil = EconomyKpi.formatCompactNumber(1_250_000, 'tr', { suffix: ' Pi' });
  assert.ok(trMil.short.includes('1,3 Mn Pi') || trMil.short.includes('1,2 Mn Pi') || trMil.short.includes('1,25'));
  assert.ok(trMil.full.includes('1.250.000'));

  const enMil = EconomyKpi.formatCompactNumber(1_200_000, 'en', { suffix: ' Pi' });
  assert.equal(enMil.short, '1.2 M Pi');

  // Delta yönü + lowerIsBetter
  assert.equal(EconomyKpi.classifyDelta(4.5).tone, 'up');
  assert.equal(EconomyKpi.classifyDelta(4.5).arrow, '▲');
  assert.equal(EconomyKpi.classifyDelta(4.5).direction, 'up');
  assert.equal(EconomyKpi.classifyDelta(-2.1).tone, 'down');
  assert.equal(EconomyKpi.classifyDelta(-2.1).arrow, '▼');
  assert.equal(EconomyKpi.classifyDelta(0).tone, 'flat');
  assert.equal(EconomyKpi.classifyDelta(0).arrow, '▸');
  assert.equal(EconomyKpi.classifyDelta(-3.0, { lowerIsBetter: true }).tone, 'up');
  assert.equal(EconomyKpi.classifyDelta(3.0, { lowerIsBetter: true }).tone, 'down');

  // Sparkline yeniden örnekleme + morph + SVG yol üretimi
  const resampled = EconomyKpi.resampleSeries([10, 50, 30, 80], 36);
  assert.equal(resampled.length, 36);
  const normA = EconomyKpi.normalizeSeries(resampled);
  const normB = EconomyKpi.normalizeSeries(EconomyKpi.resampleSeries([80, 20, 60, 10], 36));
  const mid = EconomyKpi.interpolateNodes(normA, normB, 0.5);
  assert.equal(mid.length, 36);
  const { linePath, areaPath, points } = EconomyKpi.buildSparklinePaths(mid);
  assert.ok(linePath.startsWith('M '));
  assert.ok(areaPath.endsWith('Z'));
  assert.equal(points.length, 36);

  // Korku-Açgözlülük yarım daire ibre açısı
  assert.equal(EconomyKpi.moodScoreToAngle(0), -90);
  assert.equal(EconomyKpi.moodScoreToAngle(50), 0);
  assert.equal(EconomyKpi.moodScoreToAngle(100), 90);
});

// ============================================================================
// 5) ALIM-SATIM ÖNİZLEME MATEMATİĞİ ↔ GERÇEK BOT MATH.JS BİREBİR EŞLEŞME
// ============================================================================
test('İşlem önizlemesi (BigInt): site sunucusu, istemci ve gerçek bot math.js birebir eşleşir', () => {
  const botMathPath = path.resolve(__dirname, '..', '..', 'tsb.piyade.bot', 'src', 'economy', 'market', 'math.js');
  const hasBotRepo = fs.existsSync(botMathPath);
  const botMath = hasBotRepo ? require(botMathPath) : null;

  const buyCases = [
    { spendPi: 10, priceMilli: '100000' },
    { spendPi: 500, priceMilli: '125500' },
    { spendPi: 100000, priceMilli: '88250' },
    { spendPi: 1337, priceMilli: '4275' },
  ];

  for (const c of buyCases) {
    const srv = economyConfig.computeBuyPreview(c);
    const cli = EconomyApp.computeBuyPreviewClient(c);
    assert.ok(srv && cli);
    assert.equal(cli.feePi, srv.feePi);
    assert.equal(cli.principalPi, srv.principalPi);
    assert.equal(cli.microUnits, srv.microUnits);
    if (botMath) {
      const botQ = botMath.computeBuyQuote({ spendPi: String(c.spendPi), priceMilli: c.priceMilli });
      assert.equal(botQ.ok, true);
      assert.equal(cli.feePi, botQ.fee.toString(), `Alım komisyonu bot ile birebir eşleşmeli (${c.spendPi})`);
      assert.equal(cli.principalPi, botQ.principal.toString());
      assert.equal(cli.microUnits, botQ.microUnits.toString(), `Mikro adet bot ile birebir eşleşmeli (${c.spendPi})`);
    }
  }

  const sellCases = [
    { sellMicroUnits: '5000000', totalMicroUnits: '10000000', totalCostBasisPi: '1000', priceMilli: '250000' }, // kâr
    { sellMicroUnits: '10000000', totalMicroUnits: '10000000', totalCostBasisPi: '1000', priceMilli: '80000' }, // zarar
    { sellMicroUnits: '3333333', totalMicroUnits: '9999999', totalCostBasisPi: '750', priceMilli: '195000' }, // kısmi kâr
  ];

  for (const c of sellCases) {
    const srv = economyConfig.computeSellPreview(c);
    const cli = EconomyApp.computeSellPreviewClient(c);
    assert.ok(srv && cli);
    assert.equal(cli.grossValuePi, srv.grossValuePi);
    assert.equal(cli.feePi, srv.feePi);
    assert.equal(cli.taxPi, srv.taxPi);
    assert.equal(cli.netPayoutPi, srv.netPayoutPi);
    if (botMath) {
      const botQ = botMath.computeSellQuote(c);
      assert.equal(botQ.ok, true);
      assert.equal(cli.grossValuePi, botQ.grossValue.toString());
      assert.equal(cli.feePi, botQ.fee.toString());
      assert.equal(cli.taxPi, botQ.tax.toString());
      assert.equal(cli.netPayoutPi, botQ.netPayout.toString());
    }
  }

  // Taç Roketi çarpan & cüzdan tabanlı bahis yardımcıları (parası kadar bahis; %25 sınırı kaldırıldı)
  const r0 = EconomyGames.computeRocketDisplayMultiplier(1000, 1000, 0.065);
  const r10 = EconomyGames.computeRocketDisplayMultiplier(1000, 11000, 0.065);
  assert.equal(r0, 1);
  assert.ok(r10 > 1.8 && r10 < 2.0);
  assert.equal(EconomyGames.computeWalletBetCap(5000), 5000);
  assert.equal(EconomyGames.computeChipBetValue(5000, 100, 10), 5000);
  assert.equal(EconomyGames.computeChipBetValue(5000, 25, 10), 1250);
  assert.equal(EconomyGames.clampBetToWallet(9000, 5000).value, 5000);
  assert.equal(EconomyGames.clampBetToWallet(9000, 5000).exceededBalance, true);
});

// ============================================================================
// 6) STATİK GÜVENLİK, SIFIR İSTEMCİ RNG, SIFIR #HEX, SIFIR NATIVE DIALOG, YASAL
// ============================================================================
test('Statik denetimler: oyunlarda istemci RNG YOK, yeni dosyalarda #hex/alert/confirm/prompt YOK, yasal bağlantı kuralı', () => {
  const gamesCode = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'economy-games.js'), 'utf8');
  // Yorumları çıkararak kontrol et (yorumlarda "Math.random YOK" açıklaması geçebilir)
  const gamesNoComments = gamesCode.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.ok(!/\bMath\.random\b/.test(gamesNoComments), 'economy-games.js içinde Math.random ASLA kullanılmamalı!');
  assert.ok(!/\bgetRandomValues\b/.test(gamesNoComments), 'economy-games.js içinde istemci RNG ASLA kullanılmamalı!');

  const newEconomyFiles = [
    'public/js/market-chart.js',
    'public/js/economy-kpi.js',
    'public/js/economy-realtime.js',
    'public/js/economy-games.js',
    'public/js/economy-app.js',
    'views/pages/economy.ejs',
    'views/pages/economy-gate.ejs',
  ];
  const hexRe = /#[0-9a-fA-F]{3,8}\b/g;
  const nativeDialogRe = /\b(?:window\.)?(?:alert|confirm|prompt)\s*\(/;

  for (const rel of newEconomyFiles) {
    const raw = fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
    const clean = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.equal(clean.match(hexRe), null, `${rel} içinde sabit #hex renk olmamalı`);
    assert.ok(!nativeDialogRe.test(clean), `${rel} içinde tarayıcı varsayılan alert/confirm/prompt olmamalı`);
  }

  // style.css yeni Borsa bölümünde sıfır #hex
  const cssAll = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'style.css'), 'utf8');
  const ecoCssIdx = cssAll.indexOf('💹 PI_COİN BORSA & EKONOMİ PANELİ');
  assert.ok(ecoCssIdx > 0, 'style.css içinde Borsa CSS bölümü bulunmalı');
  assert.equal(cssAll.slice(ecoCssIdx).match(hexRe), null, 'Borsa CSS bölümünde sabit #hex renk olmamalı');

  // ekonomi-kurallari yasal belgelerde VAR ama FOOTER_LEGAL_LINKS içinde YOK
  assert.ok(legalConfig.LEGAL_DOCS.some((d) => d.slug === 'ekonomi-kurallari'));
  assert.ok(!legalConfig.FOOTER_LEGAL_LINKS.some((l) => l.path.includes('ekonomi-kurallari')), 'ekonomi-kurallari alt bilgiye eklenmemeli');
});


