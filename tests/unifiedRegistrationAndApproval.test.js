'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

const appConfig = require('../config/app.config');
const brandConfig = require('../config/brand.config');
const botApiClient = require('../services/botApiClient');
const { MemberStore, setDefaultMemberStore, generateApplicationId } = require('../services/memberStore');
const { SiteApplicationSyncService, buildBotApplicationPayload, resetSiteApplicationSyncForTests } = require('../services/siteApplicationSync');
const { ChatStore, setDefaultChatStore } = require('../services/chatStore');
const { ChatModStore, setDefaultChatModStore } = require('../services/chatModStore');
const { createServerApp } = require('../server');

const SESSION_SECRET = 'test-unified-reg-secret-32-chars-min!!';
const API_SECRET = 'test-unified-api-secret-32-chars-min!!';
const DEV_ROLE_ID = '1561777507223601353';
const REG_ROLE_ID = '1559604702143062016';

function signSessionId(sid, secret) {
  const sig = crypto.createHmac('sha256', secret).update(sid).digest('base64').replace(/=+$/, '');
  return `piyade.sid=s%3A${encodeURIComponent(`${sid}.${sig}`)}`;
}

async function seedSession(app, sid, sessionObj) {
  await new Promise((resolve, reject) => {
    app.locals.sessionStore.set(
      sid,
      {
        cookie: { originalMaxAge: 86400000, httpOnly: true, path: '/' },
        ...sessionObj,
      },
      (err) => (err ? reject(err) : resolve())
    );
  });
  return signSessionId(sid, SESSION_SECRET);
}

class SimpleCookieJar {
  constructor(initialCookieHeader = '') {
    this.map = new Map();
    if (initialCookieHeader) {
      for (const part of initialCookieHeader.split(';')) {
        const idx = part.indexOf('=');
        if (idx > 0) this.map.set(part.slice(0, idx).trim(), part.slice(idx + 1).trim());
      }
    }
  }
  applySetCookie(headers) {
    const list = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
    for (const raw of list) {
      const pair = raw.split(';')[0];
      const idx = pair.indexOf('=');
      if (idx <= 0) continue;
      const k = pair.slice(0, idx).trim();
      const v = pair.slice(idx + 1).trim();
      if (!v || /max-age=0/i.test(raw)) this.map.delete(k);
      else this.map.set(k, v);
    }
  }
  header() {
    return [...this.map.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  }
}

async function reqSite(baseUrl, reqPath, { method = 'GET', jar = null, headers = {}, body = null, ip = '10.20.30.40' } = {}) {
  const h = {
    Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
    'X-Forwarded-For': ip,
    ...headers,
  };
  if (jar && jar.header()) h.Cookie = jar.header();
  const res = await fetch(`${baseUrl}${reqPath}`, {
    method,
    headers: h,
    body,
    redirect: 'manual',
  });
  if (jar) jar.applySetCookie(res.headers);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch (_) {}
  return {
    status: res.status,
    location: res.headers.get('location') || '',
    headers: res.headers,
    text,
    json,
  };
}

function extractHidden(html, name) {
  const re = new RegExp(`name="${name}"[^>]*value="([^"]*)"`, 'i');
  const m = String(html || '').match(re);
  return m ? m[1] : '';
}

function createControllableBotServer() {
  const state = {
    offline: false,
    capabilitiesStatus: 200,
    capabilitiesFeatures: ['games', 'roblox-lookup', 'roblox-avatars', 'roblox-site-claims', 'directory', 'site-applications'],
    gamesStatus: 200,
    gamesList: [
      { id: 'roblox', emoji: '🧱', name: { tr: 'Roblox', en: 'Roblox' }, validate: { min: 3, max: 100, regex: null }, verifier: 'roblox' },
      { id: 'cs2', emoji: '🔫', name: { tr: 'CS2', en: 'CS2' }, validate: { min: 2, max: 32, regex: null }, verifier: null },
      { id: 'zula', emoji: '🪖', name: { tr: 'Zula', en: 'Zula' }, validate: { min: 2, max: 32, regex: null }, verifier: null },
      { id: 'minecraft', emoji: '⛏️', name: { tr: 'Minecraft', en: 'Minecraft' }, validate: { min: 3, max: 16, regex: '^[A-Za-z0-9_]{3,16}$' }, verifier: null },
    ],
    registerStatuses: new Map(), // discordId -> { status, ... }
    siteApplications: new Map(), // appId -> { id, status, decidedAt, reason, payload, expiresAt }
    siteAppPostStatus: 201,
    siteAppPostErrorCode: null,
    siteClaims: new Map(), // robloxId -> ownerRef
    calls: [],
  };

  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      let body = {};
      try {
        if (chunks.length) body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch (_) {}

      state.calls.push({
        method: req.method,
        path: u.pathname,
        query: u.search,
        actorType: req.headers['x-actor-type'] || '',
        actorId: req.headers['x-actor-id'] || '',
        body,
      });

      const sendJson = (code, data) => {
        res.writeHead(code, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(data));
      };

      if (state.offline) {
        return sendJson(503, { error: 'Service Unavailable', code: 'OFFLINE' });
      }

      if (u.pathname === '/api/health') {
        return sendJson(200, { status: 'ok' });
      }

      if (u.pathname === '/api/stats/summary') {
        return sendJson(200, { activeThisMonth: 15, playingNow: 4, computedAt: Date.now(), families: [] });
      }

      if (u.pathname === '/api/capabilities') {
        if (state.capabilitiesStatus !== 200) {
          return sendJson(state.capabilitiesStatus, {
            error: `Caps error ${state.capabilitiesStatus}`,
            code: state.capabilitiesStatus === 403 ? 'ACTOR_NOT_ALLOWED' : 'NOT_FOUND',
          });
        }
        return sendJson(200, {
          version: '2.0.0',
          features: [...state.capabilitiesFeatures],
          disabledReasons: {},
          time: Date.now(),
        });
      }

      if (u.pathname === '/api/games') {
        if (state.gamesStatus !== 200) {
          return sendJson(state.gamesStatus, { error: 'Games failure', code: 'GAMES_ERR' });
        }
        return sendJson(200, { games: state.gamesList });
      }

      if (u.pathname.startsWith('/api/member/') && u.pathname.endsWith('/roles')) {
        const id = decodeURIComponent(u.pathname.split('/')[3]);
        const regRec = state.registerStatuses.get(id);
        if (regRec && regRec.status === 'approved') {
          return sendJson(200, {
            id,
            displayName: (regRec.registration && regRec.registration.displayName) || 'ApprovedUser',
            roles: [REG_ROLE_ID],
            level: 'registered',
            registered: true,
            highestRolePosition: 10,
          });
        }
        return sendJson(200, { id, displayName: 'Unreg', roles: [], level: 'unregistered', registered: false, highestRolePosition: 0 });
      }

      if (u.pathname.startsWith('/api/register/status/')) {
        const id = decodeURIComponent(u.pathname.split('/').pop());
        const rec = state.registerStatuses.get(id) || {
          userId: id,
          inGuild: true,
          status: 'unregistered',
          message: 'Kayıt başvurusu bulunmuyor.',
        };
        return sendJson(200, rec);
      }

      if (u.pathname === '/api/register' && req.method === 'POST') {
        const did = String(body.discordId || '');
        state.registerStatuses.set(did, {
          userId: did,
          inGuild: true,
          status: 'pending',
          message: 'Kayıt başvurunuz yetkili onayında bekliyor.',
          application: {
            displayName: body.name,
            realName: body.name,
            gender: body.gender,
            games: body.games || [],
            createdAt: Date.now(),
          },
        });
        return sendJson(201, { ok: true, status: 'pending' });
      }

      if (u.pathname === '/api/roblox/lookup') {
        const q = String(u.searchParams.get('query') || '').trim().toLowerCase();
        if (q === 'validrb') {
          return sendJson(200, {
            status: 'FOUND',
            user: {
              id: '777001',
              name: 'ValidRb',
              displayName: 'ValidRb',
              profileUrl: 'https://www.roblox.com/users/777001/profile',
              avatarUrl: 'https://tr.rbxcdn.com/validrb.png',
            },
            alreadyRegistered: false,
          });
        }
        return sendJson(200, { status: 'NOT_FOUND', user: null, alreadyRegistered: false });
      }

      if (u.pathname.startsWith('/api/roblox/site-claims/')) {
        const rbId = decodeURIComponent(u.pathname.split('/').pop());
        if (req.method === 'PUT') {
          const ownerRef = String(body.ownerRef || '');
          if (state.siteClaims.has(rbId) && state.siteClaims.get(rbId) !== ownerRef) {
            return sendJson(409, { ok: false, code: 'ROBLOX_ALREADY_REGISTERED' });
          }
          state.siteClaims.set(rbId, ownerRef);
          return sendJson(200, { ok: true });
        }
        if (req.method === 'DELETE') {
          state.siteClaims.delete(rbId);
          return sendJson(200, { ok: true, released: true });
        }
      }

      if (u.pathname === '/api/site-applications' && req.method === 'POST') {
        if (state.siteAppPostStatus !== 201 && state.siteAppPostStatus !== 200) {
          return sendJson(state.siteAppPostStatus, {
            error: 'Bot site-app error',
            code: state.siteAppPostErrorCode || 'STAFF_CHANNEL_UNAVAILABLE',
          });
        }
        const appId = String(body.applicationId || '');
        if (state.siteApplications.has(appId)) {
          const existing = state.siteApplications.get(appId);
          return sendJson(200, {
            applicationId: existing.id,
            status: existing.status,
            createdAt: existing.createdAt,
            decidedAt: existing.decidedAt,
            reason: existing.reason,
            expiresAt: existing.expiresAt,
          });
        }
        const now = Date.now();
        const rec = {
          id: appId,
          status: 'pending',
          createdAt: now,
          decidedAt: null,
          reason: null,
          expiresAt: now + 30 * 24 * 60 * 60 * 1000,
          payload: body,
        };
        state.siteApplications.set(appId, rec);
        return sendJson(201, {
          applicationId: rec.id,
          status: 'pending',
          createdAt: rec.createdAt,
          expiresAt: rec.expiresAt,
        });
      }

      if (u.pathname === '/api/site-applications' && req.method === 'GET') {
        const rawIds = String(u.searchParams.get('ids') || '')
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean);
        const applications = [];
        const missing = [];
        for (const id of rawIds) {
          const app = state.siteApplications.get(id);
          if (app) {
            applications.push({
              id: app.id,
              status: app.status,
              decidedAt: app.decidedAt,
              reason: app.status === 'rejected' ? app.reason : null,
              expiresAt: app.expiresAt,
            });
          } else {
            missing.push(id);
          }
        }
        return sendJson(200, { applications, missing });
      }

      if (u.pathname.startsWith('/api/site-applications/') && u.pathname.endsWith('/withdraw') && req.method === 'POST') {
        const appId = u.pathname.split('/')[3];
        const app = state.siteApplications.get(appId);
        if (!app) return sendJson(404, { code: 'UNKNOWN_APPLICATION', error: 'Not found' });
        app.status = 'withdrawn';
        app.decidedAt = Date.now();
        return sendJson(200, { id: app.id, status: 'withdrawn', decidedAt: app.decidedAt, reason: null });
      }

      if (u.pathname.startsWith('/api/site-applications/') && req.method === 'GET') {
        const appId = u.pathname.split('/')[3];
        const app = state.siteApplications.get(appId);
        if (!app) return sendJson(404, { code: 'UNKNOWN_APPLICATION', error: 'Not found' });
        return sendJson(200, {
          id: app.id,
          status: app.status,
          decidedAt: app.decidedAt,
          reason: app.status === 'rejected' ? app.reason : null,
          expiresAt: app.expiresAt,
        });
      }

      if (u.pathname === '/api/directory') {
        return sendJson(200, { items: [], nextCursor: null, hasMore: false });
      }

      return sendJson(404, { error: 'Not found', code: 'NOT_FOUND' });
    });
  });

  return {
    state,
    start() {
      return new Promise((resolve) => {
        server.listen(0, '127.0.0.1', () => {
          resolve({ url: `http://127.0.0.1:${server.address().port}` });
        });
      });
    },
    close() {
      return new Promise((resolve) => server.close(resolve));
    },
  };
}

// ============================================================================
// BÖLÜM 1: MADDE A & B — KAYIT KARAR SIRASI, YETENEK, SWR ÖNBELLEK VE DISCORD DAVET
// ============================================================================

test('Madde A & B: Karar sırası, yetenek kontrolü, oyun listesi SWR önbelleği ve Discord davet bağlantısı', async (t) => {
  const prevEnv = { ...process.env };
  const prevBotUrl = appConfig.BOT_API_URL;
  const prevApiSecret = appConfig.API_SECRET;
  const prevSessionSecret = appConfig.SESSION_SECRET;
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'piyade-reg-ab-'));

  const memberStore = new MemberStore({ baseDir: path.join(tmpRoot, 'members') });
  const chatStore = new ChatStore({ baseDir: path.join(tmpRoot, 'chat'), silentWarning: true });
  const chatModStore = new ChatModStore({ baseDir: path.join(tmpRoot, 'chat') });
  setDefaultMemberStore(memberStore);
  setDefaultChatStore(chatStore);
  setDefaultChatModStore(chatModStore);
  resetSiteApplicationSyncForTests();

  const bot = createControllableBotServer();
  const botInfo = await bot.start();

  process.env.NODE_ENV = 'test';
  process.env.CHAT_ENABLED = 'true';
  process.env.GOOGLE_CLIENT_ID = 'test-cid';
  process.env.GOOGLE_CLIENT_SECRET = 'test-csec';
  process.env.SESSION_SECRET = SESSION_SECRET;
  delete process.env.DISCORD_INVITE_URL;
  appConfig.BOT_API_URL = botInfo.url;
  appConfig.API_SECRET = API_SECRET;
  appConfig.SESSION_SECRET = SESSION_SECRET;

  botApiClient.clearGamesCache();
  botApiClient.clearCapabilitiesCache();

  const app = createServerApp();
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  t.after(async () => {
    await new Promise((r) => server.close(r));
    await bot.close();
    resetSiteApplicationSyncForTests();
    appConfig.BOT_API_URL = prevBotUrl;
    appConfig.API_SECRET = prevApiSecret;
    appConfig.SESSION_SECRET = prevSessionSecret;
    for (const k of Object.keys(process.env)) {
      if (!(k in prevEnv)) delete process.env[k];
    }
    Object.assign(process.env, prevEnv);
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  await t.test('A1) Kayıtlı Discord üyesi (Developer) bot 500/404/403/offline iken bile "Zaten kayıtlısın" görür ve nav/footer /kayit gizlidir', async () => {
    const devCookie = await seedSession(app, 'sid-dev-reg', {
      identity: { kind: 'discord', discordId: '100000000000000001' },
      user: {
        id: '100000000000000001',
        kind: 'discord',
        username: 'devman',
        displayName: 'Dev | Roblox',
        roles: [DEV_ROLE_ID, REG_ROLE_ID],
        level: 'developer',
        registered: true,
        inGuild: true,
        rolesSyncedAt: Date.now(),
      },
    });

    for (const scenario of [
      () => { bot.state.offline = true; },
      () => { bot.state.offline = false; bot.state.gamesStatus = 500; bot.state.capabilitiesStatus = 404; },
      () => { bot.state.offline = false; bot.state.gamesStatus = 403; bot.state.capabilitiesStatus = 403; },
    ]) {
      botApiClient.clearCapabilitiesCache();
      botApiClient.clearGamesCache();
      bot.state.calls.length = 0;
      scenario();

      const res = await reqSite(baseUrl, '/kayit', { jar: new SimpleCookieJar(devCookie) });
      assert.equal(res.status, 200);
      assert.match(res.text, /Zaten Kayıtlısın|Zaten kayıtlısın/i);
      assert.equal(res.text.includes('Bot Güncelleniyor'), false);
      assert.match(res.text, /href="\/profil"/);
      assert.match(res.text, /href="\/sohbet"/);
      // Kayıtlı üyede footer ve sol menüde /kayit gizlidir
      const footerMatch = res.text.match(/<footer[\s\S]*?<\/footer>/i);
      assert.ok(footerMatch);
      assert.equal(footerMatch[0].includes('href="/kayit"'), false, 'Kayıtlı üyede footer /kayit linkini göstermemeli');
      assert.equal(
        bot.state.calls.filter((c) => c.path === '/api/games' || c.path === '/api/capabilities').length,
        0,
        'Kayıtlı üyede /api/games veya /api/capabilities çağrılmamalı'
      );
    }
    bot.state.offline = false;
    bot.state.gamesStatus = 200;
    bot.state.capabilitiesStatus = 200;
  });

  await t.test('A2) Girişsiz ziyaretçi ve aktif Google üyesi /kayit isteğinde sıfır bot çağrısı yapılır', async () => {
    bot.state.calls.length = 0;
    const guestRes = await reqSite(baseUrl, '/kayit');
    assert.equal(guestRes.status, 200);
    assert.match(guestRes.text, /\/auth\/discord/);
    assert.match(guestRes.text, /\/auth\/google/);
    assert.equal(
      bot.state.calls.filter((c) => c.path === '/api/games' || c.path === '/api/capabilities' || c.path.startsWith('/api/register')).length,
      0
    );

    const activeGoogle = memberStore.createMember({
      googleSub: 'g-active-check-1',
      email: 'act@example.com',
      nickname: 'AktifUye',
      games: [{ id: 'cs2', username: 'AktifCS' }],
      ageGroup: '18_plus',
      status: 'active',
    }).member;

    const gCookie = await seedSession(app, 'sid-g-active', {
      identity: { kind: 'google', memberId: activeGoogle.id },
      user: {
        id: `g_${activeGoogle.id}`,
        memberId: activeGoogle.id,
        kind: 'google',
        displayName: activeGoogle.displayName,
        status: 'active',
        registered: true,
      },
    });
    bot.state.calls.length = 0;
    const gRes = await reqSite(baseUrl, '/kayit', { jar: new SimpleCookieJar(gCookie) });
    assert.equal(gRes.status, 200);
    assert.match(gRes.text, /Zaten üyesin/i);
    assert.equal(bot.state.calls.filter((c) => c.path === '/api/games').length, 0);
  });

  await t.test('A3) Kayıtsız Discord üyesi: bot normal -> birleşik sihirbaz; games eksik -> güncelleniyor; kapalı -> ulaşılamıyor; 401/403 -> yapılandırma hatası', async () => {
    const unregCookie = await seedSession(app, 'sid-unreg-1', {
      identity: { kind: 'discord', discordId: '200000000000000099' },
      user: {
        id: '200000000000000099',
        kind: 'discord',
        username: 'newbie',
        displayName: 'Newbie',
        roles: [],
        level: 'unregistered',
        registered: false,
        inGuild: true,
        rolesSyncedAt: Date.now(),
      },
    });

    // 1) Normal bot -> ortak sihirbaz (Discord varyantı: cinsiyet var, onay adımı yok)
    botApiClient.clearCapabilitiesCache();
    botApiClient.clearGamesCache();
    let res = await reqSite(baseUrl, '/kayit', { jar: new SimpleCookieJar(unregCookie) });
    assert.equal(res.status, 200);
    assert.match(res.text, /id="unifiedRegisterWizardRoot"/);
    assert.match(res.text, /data-wizard-mode="discord"/);
    assert.match(res.text, /id="step2-gender"/);
    assert.equal(res.text.includes('id="wizStepConsents"'), false);

    // 2) Bot ulaşılabilir ama 'games' yeteneği eksik -> "Bot Güncelleniyor"
    bot.state.capabilitiesFeatures = ['directory'];
    botApiClient.clearCapabilitiesCache();
    res = await reqSite(baseUrl, '/kayit', { jar: new SimpleCookieJar(unregCookie) });
    assert.equal(res.status, 503);
    assert.match(res.text, /Bot Güncelleniyor|Kayıt Şu An Kullanılamıyor/);
    assert.match(res.text, /BOT_CAP_GAMES_MISSING/);
    assert.match(res.text, /\?check=1/);

    // 3) Bot kapalı -> "Kayıt sistemine şu an ulaşılamıyor" (güncelleniyor DEĞİL!)
    bot.state.offline = true;
    botApiClient.clearCapabilitiesCache();
    res = await reqSite(baseUrl, '/kayit', { jar: new SimpleCookieJar(unregCookie) });
    assert.equal(res.status, 503);
    assert.match(res.text, /Kayıt sistemine şu an ulaşılamıyor/);
    assert.equal(res.text.includes('Bot Güncelleniyor'), false);
    assert.match(res.text, /BOT_UNREACHABLE/);

    // 4) Bot 401/403 -> yapılandırma hatası (normal kullanıcıya staff ipucu gösterilmez)
    bot.state.offline = false;
    bot.state.capabilitiesStatus = 403;
    botApiClient.clearCapabilitiesCache();
    res = await reqSite(baseUrl, '/kayit', { jar: new SimpleCookieJar(unregCookie) });
    assert.equal(res.status, 503);
    assert.match(res.text, /BOT_AUTH_403/);
    assert.equal(res.text.includes('API_SECRET'), false, 'Normal kullanıcıya API_SECRET ipucu gösterilmemeli');

    // 5) Oyun listesi hatası -> yedek listeyle form YİNE de açılır + küçük bilgilendirme notu!
    bot.state.capabilitiesStatus = 200;
    bot.state.capabilitiesFeatures = ['games', 'roblox-lookup', 'site-applications'];
    bot.state.gamesStatus = 500;
    botApiClient.clearCapabilitiesCache();
    botApiClient.clearGamesCache();
    res = await reqSite(baseUrl, '/kayit', { jar: new SimpleCookieJar(unregCookie) });
    assert.equal(res.status, 200);
    assert.match(res.text, /id="unifiedRegisterForm"/);
    assert.match(res.text, /Güncel oyun listesi şu an alınamadı/);

    bot.state.gamesStatus = 200;
  });

  await t.test('A4) Oyun listesi SWR önbelleği (5 dk taze, 24 sa bayat, max 15 sn negatif önbellek)', async () => {
    botApiClient.clearGamesCache();
    bot.state.gamesStatus = 200;
    bot.state.calls.length = 0;

    const t0 = 1_750_000_000_000;
    const r1 = await botApiClient.getGames({ nowMs: t0 });
    assert.equal(r1.source, 'bot');
    assert.equal(r1.cached, false);

    // 4 dk sonra -> taze önbellek (ek HTTP yok)
    const r2 = await botApiClient.getGames({ nowMs: t0 + 4 * 60 * 1000 });
    assert.equal(r2.source, 'bot');
    assert.equal(r2.cached, true);
    assert.equal(bot.state.calls.filter((c) => c.path === '/api/games').length, 1);

    // 10 dk sonra -> bayat (<24sa) hemen döner ve arka planda yeniler
    const r3 = await botApiClient.getGames({ nowMs: t0 + 10 * 60 * 1000 });
    assert.equal(r3.source, 'stale');
    assert.equal(r3.stale, true);
    await new Promise((r) => setTimeout(r, 40));
    assert.ok(bot.state.calls.filter((c) => c.path === '/api/games').length >= 2);

    // Negatif önbellek: hata sonrası 10 sn içinde tekrar istek atmaz, 16 sn sonra tekrar dener
    botApiClient.clearGamesCache();
    bot.state.gamesStatus = 500;
    bot.state.calls.length = 0;
    const f1 = await botApiClient.getGames({ nowMs: t0 });
    assert.equal(f1.fallback, true);
    assert.equal(bot.state.calls.filter((c) => c.path === '/api/games').length, 1);

    const f2 = await botApiClient.getGames({ nowMs: t0 + 10 * 1000 });
    assert.equal(f2.fallback, true);
    assert.equal(f2.cached, true);
    assert.equal(bot.state.calls.filter((c) => c.path === '/api/games').length, 1, '15 sn negatif önbellek aktif olmalı');

    bot.state.gamesStatus = 200;
    const f3 = await botApiClient.getGames({ nowMs: t0 + 16 * 1000 });
    assert.equal(f3.source, 'bot');
    assert.equal(f3.fallback, false);
    assert.equal(bot.state.calls.filter((c) => c.path === '/api/games').length, 2, '15 sn sonrası yenilenmeli');
  });

  await t.test('B) Discord Sunucusu bağlantısı sitede /davet?k=site üzerinden gider, /davet/git ve sameAs gerçek davet adresini kullanır', async () => {
    delete process.env.DISCORD_INVITE_URL;
    assert.equal(brandConfig.getDiscordInviteUrl({}), 'https://discord.gg/CK2davUCPp');
    assert.equal(brandConfig.getDiscordInviteUrl({ DISCORD_INVITE_URL: 'https://www.instagram.com/piyadeworld/' }, { warnOnInvalid: false }), 'https://discord.gg/CK2davUCPp');
    assert.equal(brandConfig.getDiscordInviteUrl({ DISCORD_INVITE_URL: 'javascript:alert(1)' }, { warnOnInvalid: false }), 'https://discord.gg/CK2davUCPp');
    assert.equal(brandConfig.getDiscordInviteUrl({ DISCORD_INVITE_URL: 'https://discord.gg/OzelDavet1' }, { warnOnInvalid: false }), 'https://discord.gg/OzelDavet1');
    assert.equal(brandConfig.getDiscordInviteUrl({ DISCORD_INVITE_URL: 'https://discord.com/invite/OzelDavet2' }, { warnOnInvalid: false }), 'https://discord.com/invite/OzelDavet2');

    const homeRes = await reqSite(baseUrl, '/');
    assert.equal(homeRes.status, 200);
    // Footer Discord linki /davet?k=site olmalı
    const footerDiscord = homeRes.text.match(/<a[^>]+href="([^"]+)"[^>]*>Discord Sunucusu<\/a>/i);
    assert.ok(footerDiscord, 'Footer Discord Sunucusu bağlantısı bulunmalı');
    assert.equal(footerDiscord[1], '/davet?k=site');

    // Hero Discord butonu da /davet?k=site olmalı
    assert.ok(homeRes.text.includes('href="/davet?k=site"'));
    // Sosyal medya bağlantıları bozulmamış
    assert.ok(homeRes.text.includes('https://www.instagram.com/piyadeworld/'));
    assert.ok(homeRes.text.includes('https://www.youtube.com/channel/UC-EPl_1ZtyhpGoseS404sPw'));
    assert.ok(homeRes.text.includes('https://www.shopier.com/piyade_world'));
    // JSON-LD Organization.sameAs içinde doğrudan Discord bağlantısı kalır
    assert.match(homeRes.text, /"sameAs":\[[^\]]*"https:\/\/discord\.gg\/CK2davUCPp"/);

    // /davet/git varsayılan davet adresine 302 yönlendirir
    const goRes = await reqSite(baseUrl, '/davet/git?k=site');
    assert.equal(goRes.status, 302);
    assert.equal(goRes.headers.get('location'), 'https://discord.gg/CK2davUCPp');

    // Özel geçerli env verilince /davet/git ve sameAs onu kullanır
    process.env.DISCORD_INVITE_URL = 'https://discord.gg/TestEnvDavet';
    const customGo = await reqSite(baseUrl, '/davet/git?k=site');
    assert.equal(customGo.status, 302);
    assert.equal(customGo.headers.get('location'), 'https://discord.gg/TestEnvDavet');
    const customRes = await reqSite(baseUrl, '/');
    assert.match(customRes.text, /"sameAs":\[[^\]]*"https:\/\/discord\.gg\/TestEnvDavet"/);
    delete process.env.DISCORD_INVITE_URL;
  });

  await t.test('C4) Discord üyesi siteden ortak sihirbazla başvurur ve onaylanınca /kayit/durum -> Zaten kayıtlısın olur', async () => {
    const discordId = '300000000000000055';
    const cookie = await seedSession(app, 'sid-disc-apply', {
      identity: { kind: 'discord', discordId },
      user: {
        id: discordId,
        kind: 'discord',
        username: 'discnew',
        displayName: 'DiscNew',
        roles: [],
        level: 'unregistered',
        registered: false,
        inGuild: true,
        rolesSyncedAt: Date.now(),
      },
    });
    const jar = new SimpleCookieJar(cookie);
    const getPage = await reqSite(baseUrl, '/kayit', { jar });
    assert.equal(getPage.status, 200);
    const csrf = extractHidden(getPage.text, '_csrf');
    const idem = extractHidden(getPage.text, '_idempotencyKey');

    const form = new URLSearchParams();
    form.set('_csrf', csrf);
    form.set('_idempotencyKey', idem);
    form.append('games', 'cs2');
    form.set('gender', 'male');
    form.set('name', 'Ahmet');
    form.set('usernames[cs2]', 'AhmetCS');

    const postRes = await reqSite(baseUrl, '/kayit', {
      method: 'POST',
      jar,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    assert.equal(postRes.status, 303);

    // Durum yoklaması önce pending döner
    let poll = await reqSite(baseUrl, '/kayit/durum', { jar, headers: { Accept: 'application/json' } });
    assert.equal(poll.status, 200);
    assert.equal(poll.json.state, 'pending');

    // Bot üzerinde onaylanır
    bot.state.registerStatuses.set(discordId, {
      userId: discordId,
      inGuild: true,
      status: 'approved',
      registration: { discordId, displayName: 'Ahmet', games: [{ id: 'cs2', username: 'AhmetCS' }] },
    });

    poll = await reqSite(baseUrl, '/kayit/durum', { jar, headers: { Accept: 'application/json' } });
    assert.equal(poll.status, 200);
    assert.equal(poll.json.registered, true);
    assert.equal(poll.json.state, 'approved');

    // /kayit artık Zaten kayıtlısın gösterir
    const afterRes = await reqSite(baseUrl, '/kayit', { jar });
    assert.equal(afterRes.status, 200);
    assert.match(afterRes.text, /Zaten Kayıtlısın|Zaten kayıtlısın/i);
  });
});

// ============================================================================
// BÖLÜM 2: MADDE C — GOOGLE ONAY AKIŞI, OUTBOX, SENKRON, ERİŞİM KAPISI, GRANDFATHER
// ============================================================================

test('Madde C: Google başvuru yaşam döngüsü, outbox, senkron, erişim kapısı, cinsiyet bayrağı ve grandfather geçişi', async (t) => {
  const prevEnv = { ...process.env };
  const prevBotUrl = appConfig.BOT_API_URL;
  const prevApiSecret = appConfig.API_SECRET;
  const prevSessionSecret = appConfig.SESSION_SECRET;
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'piyade-reg-c-'));

  const memberStore = new MemberStore({ baseDir: path.join(tmpRoot, 'members') });
  const chatStore = new ChatStore({ baseDir: path.join(tmpRoot, 'chat'), silentWarning: true });
  const chatModStore = new ChatModStore({ baseDir: path.join(tmpRoot, 'chat') });
  setDefaultMemberStore(memberStore);
  setDefaultChatStore(chatStore);
  setDefaultChatModStore(chatModStore);
  resetSiteApplicationSyncForTests();

  const bot = createControllableBotServer();
  const botInfo = await bot.start();

  process.env.NODE_ENV = 'test';
  process.env.CHAT_ENABLED = 'true';
  process.env.GOOGLE_CLIENT_ID = 'test-cid';
  process.env.GOOGLE_CLIENT_SECRET = 'test-csec';
  process.env.GOOGLE_SIGNUP_ASK_GENDER = 'false';
  process.env.SESSION_SECRET = SESSION_SECRET;
  appConfig.BOT_API_URL = botInfo.url;
  appConfig.API_SECRET = API_SECRET;
  appConfig.SESSION_SECRET = SESSION_SECRET;

  botApiClient.clearGamesCache();
  botApiClient.clearCapabilitiesCache();

  const app = createServerApp();
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  t.after(async () => {
    await new Promise((r) => server.close(r));
    await bot.close();
    resetSiteApplicationSyncForTests();
    appConfig.BOT_API_URL = prevBotUrl;
    appConfig.API_SECRET = prevApiSecret;
    appConfig.SESSION_SECRET = prevSessionSecret;
    for (const k of Object.keys(process.env)) {
      if (!(k in prevEnv)) delete process.env[k];
    }
    Object.assign(process.env, prevEnv);
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  await t.test('C1) GOOGLE_SIGNUP_ASK_GENDER bayrağı (false varsayılan -> gizli; true -> zorunlu)', async () => {
    const cookie = await seedSession(app, 'sid-g-gender', {
      pendingGoogle: {
        sub: 'sub-gender-test',
        email: 'gender@example.com',
        emailVerified: true,
        googleName: 'Gender Test',
        createdAt: Date.now(),
      },
    });
    const jar = new SimpleCookieJar(cookie);

    process.env.GOOGLE_SIGNUP_ASK_GENDER = 'false';
    let page = await reqSite(baseUrl, '/uye-ol', { jar });
    assert.equal(page.status, 200);
    assert.match(page.text, /data-wizard-mode="google"/);
    assert.equal(page.text.includes('id="step2-gender"'), false);

    process.env.GOOGLE_SIGNUP_ASK_GENDER = 'true';
    page = await reqSite(baseUrl, '/uye-ol', { jar });
    assert.equal(page.status, 200);
    assert.match(page.text, /id="step2-gender"/);

    // Cinsiyet gönderilmezse 400
    const csrf = extractHidden(page.text, '_csrf');
    const idem = extractHidden(page.text, '_idempotencyKey');
    const form = new URLSearchParams({
      _csrf: csrf,
      _idempotencyKey: idem,
      ageGroup: '18_plus',
      consent_kvkk_notice: '1',
      consent_international_data_transfer: '1',
      consent_google_application_staff_review: '1',
      consent_general_rules: '1',
      games: 'cs2',
      nickname: 'CinsiyetTest',
      'usernames[cs2]': 'CinsCS',
    });
    const bad = await reqSite(baseUrl, '/uye-ol', {
      method: 'POST',
      jar,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
      ip: '10.30.1.1',
    });
    assert.equal(bad.status, 400);
    process.env.GOOGLE_SIGNUP_ASK_GENDER = 'false';
  });

  await t.test('C2 & C3) Outbox kuyruğu (503 STAFF_CHANNEL_UNAVAILABLE), 30s üstel geri çekilme, 24sa sonu hata, 404 tek sefer yeniden gönderim, erişim kapısı ve onay', async () => {
    const cookie = await seedSession(app, 'sid-g-outbox', {
      pendingGoogle: {
        sub: 'sub-outbox-1',
        email: 'secret.email@example.com',
        emailVerified: true,
        googleName: 'Gizli Gercek Ad',
        createdAt: Date.now(),
      },
    });
    const jar = new SimpleCookieJar(cookie);

    // Bot 503 STAFF_CHANNEL_UNAVAILABLE dönsün -> başvuru outbox.jsonl kuyruğuna alınır!
    bot.state.siteAppPostStatus = 503;
    bot.state.siteAppPostErrorCode = 'STAFF_CHANNEL_UNAVAILABLE';

    const page = await reqSite(baseUrl, '/uye-ol', { jar, ip: '10.30.2.1' });
    const csrf = extractHidden(page.text, '_csrf');
    const idem = extractHidden(page.text, '_idempotencyKey');
    const form = new URLSearchParams({
      _csrf: csrf,
      _idempotencyKey: idem,
      ageGroup: '13_17',
      parentConsent: '1',
      consent_kvkk_notice: '1',
      consent_international_data_transfer: '1',
      consent_google_application_staff_review: '1',
      consent_general_rules: '1',
      games: 'cs2',
      nickname: 'KuyrukOyuncu',
      'usernames[cs2]': 'KuyrukCS',
    });

    const postRes = await reqSite(baseUrl, '/uye-ol', {
      method: 'POST',
      jar,
      ip: '10.30.2.1',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    assert.equal(postRes.status, 303);
    assert.equal(postRes.location, '/basvuru-durumu');

    // Outbox dosyasında kayıt var ve e-posta/googleName ASLA yok!
    const syncSvc = new SiteApplicationSyncService({ memberStore, botApiClient });
    const outboxList = syncSvc.listOutbox();
    assert.equal(outboxList.length, 1);
    const queuedPayload = outboxList[0].payload;
    assert.equal(queuedPayload.ageGroup, '13-17', 'Site 13_17 -> bot 13-17 eşleşmeli');
    assert.equal(queuedPayload.parentConsent, true);
    assert.equal(JSON.stringify(queuedPayload).includes('secret.email@example.com'), false, 'E-posta bota ASLA gitmemeli');
    assert.equal(JSON.stringify(queuedPayload).includes('Gizli Gercek Ad'), false, 'Google adı bota ASLA gitmemeli');

    // Durum sayfasında "Başvurun alındı, yetkililere iletiliyor" görünür
    const statusHtml = await reqSite(baseUrl, '/basvuru-durumu', { jar });
    assert.equal(statusHtml.status, 200);
    assert.match(statusHtml.text, /Başvurun alındı, yetkililere iletiliyor/);
    assert.match(statusHtml.text, /Başvurun inceleniyor/);

    // ERİŞİM KAPISI: pending üye /, /kurallar, /yasal/*, /bildir erişebilir; /profil, /sunucular, /sohbet ve SSE 403/redirect!
    assert.equal((await reqSite(baseUrl, '/', { jar })).status, 200);
    assert.equal((await reqSite(baseUrl, '/kurallar', { jar })).status, 200);
    assert.equal((await reqSite(baseUrl, '/yasal/gizlilik-politikasi', { jar })).status, 200);
    assert.equal((await reqSite(baseUrl, '/bildir', { jar })).status, 200);

    const profBlocked = await reqSite(baseUrl, '/profil', { jar });
    assert.equal(profBlocked.status, 302);
    assert.equal(profBlocked.location, '/basvuru-durumu');

    const srvBlocked = await reqSite(baseUrl, '/sunucular', { jar });
    assert.equal(srvBlocked.status, 302);
    assert.equal(srvBlocked.location, '/basvuru-durumu');

    const chatHtmlBlocked = await reqSite(baseUrl, '/sohbet', { jar });
    assert.equal(chatHtmlBlocked.status, 302);
    assert.equal(chatHtmlBlocked.location, '/basvuru-durumu');

    const chatApiBlocked = await reqSite(baseUrl, '/sohbet/api/sohbetler', { jar, headers: { Accept: 'application/json' } });
    assert.equal(chatApiBlocked.status, 403);
    assert.equal(chatApiBlocked.json.code, 'APPLICATION_NOT_ACTIVE');

    const sseBlocked = await reqSite(baseUrl, '/sohbet/akis', { jar, headers: { Accept: 'text/event-stream' } });
    assert.equal(sseBlocked.status, 403);
    assert.equal(sseBlocked.json.code, 'APPLICATION_NOT_ACTIVE');

    // Sohbet rehberinde pending üye GÖRÜNMEZ
    assert.equal(memberStore.listActiveMembers().some((m) => m.nickname === 'KuyrukOyuncu'), false);

    // Outbox üstel geri çekilme + bot düzelince teslimat
    const now0 = outboxList[0].enqueuedAt;
    const retryStillFail = await syncSvc.processOutboxOnce({ nowMs: now0 + 35_000 });
    assert.equal(retryStillFail.processed, 1);
    assert.equal(retryStillFail.remaining, 1);
    assert.equal(syncSvc.listOutbox()[0].attempts, 1);

    bot.state.siteAppPostStatus = 201;
    const retryDeliver = await syncSvc.processOutboxOnce({ nowMs: now0 + 120_000 });
    assert.equal(retryDeliver.sent, 1);
    assert.equal(syncSvc.listOutbox().length, 0);

    const memberAfterSend = memberStore.findByGoogleSub('sub-outbox-1');
    assert.equal(memberAfterSend.outboxState, 'sent');
    assert.ok(bot.state.siteApplications.has(memberAfterSend.applicationId));

    // Bot verisi sıfırlandı simülasyonu (missing / 404 UNKNOWN_APPLICATION) -> TEK KEZ otomatik yeniden gönderilir!
    bot.state.siteApplications.delete(memberAfterSend.applicationId);
    const syncRes1 = await syncSvc.syncPendingApplicationsOnce({ nowMs: now0 + 140_000 });
    assert.equal(syncRes1.resent, 1);
    assert.ok(bot.state.siteApplications.has(memberAfterSend.applicationId), '404 UNKNOWN_APPLICATION sonrası tek kez yeniden gönderilmeli');

    // İkinci kez silinse bile tekrar yeniden gönderilmez (sonsuz döngü koruması)
    bot.state.siteApplications.delete(memberAfterSend.applicationId);
    const syncRes2 = await syncSvc.syncPendingApplicationsOnce({ nowMs: now0 + 160_000 });
    assert.equal(syncRes2.resent, 0);
    assert.equal(bot.state.siteApplications.has(memberAfterSend.applicationId), false);

    // Bot onaylayınca durum senkronu active yapar ve /api/basvuru-durumu pw_remember + redirectUrl döner
    bot.state.siteApplications.set(memberAfterSend.applicationId, {
      id: memberAfterSend.applicationId,
      status: 'approved',
      decidedAt: Date.now(),
      reason: null,
      expiresAt: Date.now() + 100000,
    });
    const pollApproved = await reqSite(baseUrl, '/api/basvuru-durumu', { jar, headers: { Accept: 'application/json' } });
    assert.equal(pollApproved.status, 200);
    assert.equal(pollApproved.json.status, 'active');
    assert.equal(pollApproved.json.redirectUrl, '/');
    assert.ok(jar.map.has('pw_remember'), 'Onaylanınca pw_remember çerezi verilmeli');
    assert.equal(memberStore.findById(memberAfterSend.id).approvedVia, 'discord_staff');
  });

  await t.test('C2-24sa) Outbox 24 saat boyunca başarısızsa kullanıcıya açık hata ve yeniden gönderme düğmesi çıkar', async () => {
    const m = memberStore.createMember({
      googleSub: 'sub-outbox-24h',
      email: 'out24@example.com',
      nickname: 'YirmidortSaat',
      games: [{ id: 'zula', username: 'Zula24' }],
      ageGroup: '18_plus',
      status: 'pending',
    }).member;

    const syncSvc = new SiteApplicationSyncService({ memberStore, botApiClient });
    const t0 = 1_750_000_000_000;
    syncSvc.enqueue(m, { errorCode: 'BOT_UNREACHABLE', nowMs: t0 });
    const expired = await syncSvc.processOutboxOnce({ nowMs: t0 + 25 * 60 * 60 * 1000 });
    assert.equal(expired.failed, 1);
    assert.equal(syncSvc.listOutbox().length, 0);

    const updated = memberStore.findById(m.id);
    assert.equal(updated.outboxState, 'failed');

    const cookie = await seedSession(app, 'sid-outbox-failed', {
      identity: { kind: 'google', memberId: m.id },
      user: { id: `g_${m.id}`, memberId: m.id, kind: 'google', status: 'pending', displayName: m.displayName },
    });
    const html = await reqSite(baseUrl, '/basvuru-durumu', { jar: new SimpleCookieJar(cookie) });
    assert.equal(html.status, 200);
    assert.match(html.text, /Başvuruyu Yeniden Gönder/);
    assert.match(html.text, /action="\/basvuru-durumu\/tekrar-gonder"/);
  });

  await t.test('C3) Reddedilme (Yetkili notu, 24sa bekleme, ön dolu yeniden başvuru, 3. redde engel), Geri çekme ve Süre dolumu', async () => {
    const rbMember = memberStore.createMember({
      googleSub: 'sub-reject-flow',
      email: 'rej@example.com',
      nickname: 'RedAdayi',
      games: [{ id: 'roblox', username: 'ValidRb', robloxId: '777001' }],
      ageGroup: '18_plus',
      status: 'pending',
    }).member;
    bot.state.siteClaims.set('777001', rbMember.id);
    bot.state.siteApplications.set(rbMember.applicationId, {
      id: rbMember.applicationId,
      status: 'pending',
      createdAt: Date.now(),
      decidedAt: null,
      reason: null,
      expiresAt: Date.now() + 100000,
    });

    const cookie = await seedSession(app, 'sid-rej-flow', {
      identity: { kind: 'google', memberId: rbMember.id },
      user: { id: `g_${rbMember.id}`, memberId: rbMember.id, kind: 'google', status: 'pending', displayName: rbMember.displayName },
    });
    const jar = new SimpleCookieJar(cookie);

    // 1) Geri çekme -> bot withdraw + claim bırakma + status='withdrawn'
    let statusPage = await reqSite(baseUrl, '/basvuru-durumu', { jar });
    let csrf = extractHidden(statusPage.text, '_csrf');
    const wdRes = await reqSite(baseUrl, '/basvuru-durumu/geri-cek', {
      method: 'POST',
      jar,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: csrf }).toString(),
    });
    assert.equal(wdRes.status, 303);
    assert.equal(memberStore.findById(rbMember.id).status, 'withdrawn');
    assert.equal(bot.state.siteClaims.has('777001'), false, 'Geri çekmede Roblox claim bırakılmalı');
    assert.equal(memberStore.findByRobloxId('777001'), null, 'Withdrawn üye Roblox kilidi tutmamalı');

    // 2) Reddedilme -> Yetkili notu + 24sa bekleme
    const decidedAt = Date.now();
    memberStore.updateMember(rbMember.id, { status: 'pending' });
    memberStore.applyApplicationDecision(rbMember.id, {
      status: 'rejected',
      decidedAt,
      reason: 'Oyun kullanıcı adın hatalı görünüyor, lütfen düzelt.',
    });
    statusPage = await reqSite(baseUrl, '/basvuru-durumu', { jar });
    assert.equal(statusPage.status, 200);
    assert.match(statusPage.text, /Yetkili notu/i);
    assert.match(statusPage.text, /Oyun kullanıcı adın hatalı görünüyor/);
    assert.match(statusPage.text, /disabled aria-disabled="true"/, '24 saat dolmadan Yeniden Başvur pasif olmalı');

    // 24 saat geçmiş gibi güncelle -> Yeniden Başvur ön dolu açılır!
    const rawMem = memberStore._loadState().members[rbMember.id];
    rawMem.nextApplyAt = Date.now() - 1000;
    memberStore._saveState();

    const reapplyForm = await reqSite(baseUrl, '/basvuru-durumu/yeniden-basvur', { jar });
    assert.equal(reapplyForm.status, 200);
    assert.match(reapplyForm.text, /value="RedAdayi"/, 'Önceki takma ad ön dolu olmalı');

    // 3. redde ulaşınca (rejectCount >= 3) doğrudan yeniden başvuru kapanır -> /bildir & /yasal/kvkk-basvuru
    rawMem.rejectCount = 3;
    memberStore._saveState();
    statusPage = await reqSite(baseUrl, '/basvuru-durumu', { jar });
    assert.match(statusPage.text, /href="\/bildir"/);
    assert.match(statusPage.text, /href="\/yasal\/kvkk-basvuru"/);
    const blockedReapply = await reqSite(baseUrl, '/basvuru-durumu/yeniden-basvur', { jar });
    assert.equal(blockedReapply.status, 303);
    assert.equal(blockedReapply.location, '/basvuru-durumu');

    // 4) Süresi dolmuş (expired) durum ekranı
    rawMem.rejectCount = 0;
    memberStore.applyApplicationDecision(rbMember.id, { status: 'expired', decidedAt: Date.now() });
    statusPage = await reqSite(baseUrl, '/basvuru-durumu', { jar });
    assert.equal(statusPage.status, 200);
    assert.match(statusPage.text, /süresi doldu/i);
    assert.match(statusPage.text, /href="\/basvuru-durumu\/yeniden-basvur"/);
  });

  await t.test('C3-Grandfather) Eski aktif Google üyeleri approvedVia="legacy" ile korunur ve geçiş geri alınabilir', async () => {
    const legacyDir = path.join(tmpRoot, 'legacy-mig');
    fs.mkdirSync(legacyDir, { recursive: true });
    // Bu sürümden önce kaydedilmiş (approvedVia alanı olmayan) aktif Google üye dosyası
    fs.writeFileSync(
      path.join(legacyDir, 'members.json'),
      JSON.stringify(
        {
          version: 1,
          members: {
            m_legacy0001: {
              id: 'm_legacy0001',
              googleSub: 'legacy-sub-1',
              email: 'old@example.com',
              emailVerified: true,
              nickname: 'EskiUye',
              displayName: 'EskiUye',
              games: [{ id: 'cs2', username: 'EskiCS' }],
              ageGroup: '18_plus',
              consents: [],
              privacy: { showGamesInChat: true },
              status: 'active',
              createdAt: 1700000000000,
              lastLoginAt: 1700000000000,
            },
          },
          googleDiscordLinks: {},
          bannedSubHashes: {},
        },
        null,
        2
      )
    );

    const migStore = new MemberStore({ baseDir: legacyDir });
    const migRes = migStore.migrateLegacyActiveMembers();
    assert.equal(migRes.ok, true);
    assert.equal(migRes.migratedCount, 1);

    // İkinci çalıştırma idempotent
    const migRes2 = migStore.migrateLegacyActiveMembers();
    assert.equal(migRes2.migratedCount, 0);
    assert.equal(migRes2.alreadyUpToDate, true);

    const loaded = JSON.parse(fs.readFileSync(path.join(legacyDir, 'members.json'), 'utf8'));
    assert.equal(loaded.members.m_legacy0001.status, 'active');
    assert.equal(loaded.members.m_legacy0001.approvedVia, 'legacy');

    // Geri alma (rollback) önceki halini birebir geri getirir
    const rbRes = migStore.rollbackLegacyMigration();
    assert.equal(rbRes.ok, true);
    assert.equal(rbRes.restoredCount, 1);
    const restored = JSON.parse(fs.readFileSync(path.join(legacyDir, 'members.json'), 'utf8'));
    assert.equal(restored.members.m_legacy0001.status, 'active');
    assert.equal('approvedVia' in restored.members.m_legacy0001, false);
  });
});

// ============================================================================
// BÖLÜM 3: GERÇEK BOT API KODUYLA UÇTAN UCA ENTEGRASYON (../tsb.piyade.bot)
// ============================================================================

const realBotServerPath = path.resolve(__dirname, '..', '..', 'tsb.piyade.bot', 'src', 'api', 'server.js');
const hasLocalBotRepo = fs.existsSync(realBotServerPath);

test('Gerçek Bot API + Gerçek Site Uçtan Uca Entegrasyon (tsb.piyade.bot)', { skip: !hasLocalBotRepo }, async (t) => {
  const prevEnv = { ...process.env };
  const prevBotUrl = appConfig.BOT_API_URL;
  const prevApiSecret = appConfig.API_SECRET;
  const prevSessionSecret = appConfig.SESSION_SECRET;
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'piyade-realbot-e2e-'));

  const botConfig = require(path.resolve(__dirname, '..', '..', 'tsb.piyade.bot', 'config.js'));
  const botDb = require(path.resolve(__dirname, '..', '..', 'tsb.piyade.bot', 'src', 'utils', 'database.js'));
  const siteAppService = require(path.resolve(__dirname, '..', '..', 'tsb.piyade.bot', 'src', 'services', 'siteApplicationService.js'));
  const { createApp: createRealBotApp } = require(realBotServerPath);

  const prevBotSecret = botConfig.API_SECRET;
  const prevBotGuildId = botConfig.GUILD_ID;
  const prevStaffChannelId = botConfig.CHANNELS && botConfig.CHANNELS.STAFF_APPROVAL;
  const prevStaffRegChannelId = botConfig.STAFF_CHANNELS && botConfig.STAFF_CHANNELS.REGISTRATION_APPLICATIONS;
  const prevGetReg = botDb.getRegistrationByDiscordId;
  const prevSave = botDb.save;

  botConfig.API_SECRET = API_SECRET;
  botConfig.GUILD_ID = '999888777666555444';
  if (!botConfig.CHANNELS) botConfig.CHANNELS = {};
  botConfig.CHANNELS.STAFF_APPROVAL = '888777666555444333';
  if (!botConfig.STAFF_CHANNELS) botConfig.STAFF_CHANNELS = {};
  botConfig.STAFF_CHANNELS.REGISTRATION_APPLICATIONS = '888777666555444333';
  botDb.save = () => {}; // Gerçek bot database.json dosyasına yazmasın!

  const DEV_ID = '444444444444444444';
  const UNREG_ID = '555555555555555555';
  botDb.getRegistrationByDiscordId = (id) =>
    id === DEV_ID
      ? { discordId: DEV_ID, displayName: 'RealDev | Rb', realName: 'RealDev', games: [{ id: 'cs2', username: 'DevCS' }] }
      : null;

  const sentStaffCards = [];
  const mockStaffChannel = {
    id: '888777666555444333',
    isTextBased: () => true,
    permissionsFor: () => ({ has: () => true }),
    send: async (msgPayload) => {
      sentStaffCards.push(msgPayload);
      return {
        id: `msg-${sentStaffCards.length}`,
        embeds: msgPayload.embeds || [],
        edit: async () => ({}),
      };
    },
    messages: {
      fetch: async () => ({
        embeds: sentStaffCards[0]?.embeds || [],
        edit: async () => ({}),
      }),
    },
  };

  const rolesMap = new Map([
    [DEV_ROLE_ID, { id: DEV_ROLE_ID, name: 'Developer', position: 50 }],
    [REG_ROLE_ID, { id: REG_ROLE_ID, name: 'Kayıtlı', position: 10 }],
  ]);
  const devMember = {
    id: DEV_ID,
    displayName: 'RealDev',
    user: { id: DEV_ID, username: 'realdev', displayAvatarURL: () => 'https://cdn.discordapp.com/embed/avatars/0.png' },
    roles: {
      cache: { has: (r) => rolesMap.has(r), map: (fn) => [...rolesMap.values()].map(fn) },
      highest: { position: 50 },
    },
  };
  const unregMember = {
    id: UNREG_ID,
    displayName: 'UnregUser',
    user: { id: UNREG_ID, username: 'unreg', displayAvatarURL: () => 'https://cdn.discordapp.com/embed/avatars/1.png' },
    roles: { cache: { has: () => false, map: () => [] }, highest: { position: 1 } },
  };
  const mockGuild = {
    id: '999888777666555444',
    members: {
      me: { id: '111' },
      cache: new Map([[DEV_ID, devMember], [UNREG_ID, unregMember]]),
      fetch: async (id) => (id === DEV_ID ? devMember : id === UNREG_ID ? unregMember : null),
    },
    channels: {
      cache: new Map([['888777666555444333', mockStaffChannel]]),
      fetch: async (cid) => (cid === '888777666555444333' ? mockStaffChannel : null),
    },
  };
  const mockClient = {
    isReady: () => true,
    user: { tag: 'RealBot#1234' },
    guilds: { cache: { get: () => mockGuild, first: () => mockGuild } },
    channels: { fetch: async (cid) => (cid === '888777666555444333' ? mockStaffChannel : null) },
  };
  siteAppService.guild = mockGuild;
  siteAppService.client = mockClient;

  const botApp = createRealBotApp(mockClient);
  const botServer = http.createServer(botApp);
  await new Promise((r) => botServer.listen(0, '127.0.0.1', r));
  const realBotUrl = `http://127.0.0.1:${botServer.address().port}`;

  const memberStore = new MemberStore({ baseDir: path.join(tmpRoot, 'members') });
  setDefaultMemberStore(memberStore);
  resetSiteApplicationSyncForTests();

  process.env.NODE_ENV = 'test';
  process.env.GOOGLE_CLIENT_ID = 'real-cid';
  process.env.GOOGLE_CLIENT_SECRET = 'real-csec';
  process.env.SESSION_SECRET = SESSION_SECRET;
  appConfig.BOT_API_URL = realBotUrl;
  appConfig.API_SECRET = API_SECRET;
  appConfig.SESSION_SECRET = SESSION_SECRET;
  botApiClient.clearCapabilitiesCache();
  botApiClient.clearGamesCache();

  const siteApp = createServerApp();
  const siteServer = http.createServer(siteApp);
  await new Promise((r) => siteServer.listen(0, '127.0.0.1', r));
  const siteUrl = `http://127.0.0.1:${siteServer.address().port}`;

  t.after(async () => {
    await new Promise((r) => siteServer.close(r));
    await new Promise((r) => botServer.close(r));
    botConfig.API_SECRET = prevBotSecret;
    botConfig.GUILD_ID = prevBotGuildId;
    if (botConfig.CHANNELS) botConfig.CHANNELS.STAFF_APPROVAL = prevStaffChannelId;
    if (botConfig.STAFF_CHANNELS) botConfig.STAFF_CHANNELS.REGISTRATION_APPLICATIONS = prevStaffRegChannelId;
    botDb.getRegistrationByDiscordId = prevGetReg;
    botDb.save = prevSave;
    appConfig.BOT_API_URL = prevBotUrl;
    appConfig.API_SECRET = prevApiSecret;
    appConfig.SESSION_SECRET = prevSessionSecret;
    for (const k of Object.keys(process.env)) {
      if (!(k in prevEnv)) delete process.env[k];
    }
    Object.assign(process.env, prevEnv);
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  // 1) Kayıtlı Developer GET /kayit -> "Zaten kayıtlısın" (ESKİ "Bot Güncelleniyor" HATASI ARTIK YOK!)
  const devCookie = await seedSession(siteApp, 'sid-real-dev', {
    identity: { kind: 'discord', discordId: DEV_ID },
    user: {
      id: DEV_ID,
      kind: 'discord',
      username: 'realdev',
      displayName: 'RealDev',
      roles: [DEV_ROLE_ID, REG_ROLE_ID],
      level: 'developer',
      registered: true,
      inGuild: true,
      rolesSyncedAt: Date.now(),
    },
  });
  const devRes = await reqSite(siteUrl, '/kayit', { jar: new SimpleCookieJar(devCookie) });
  assert.equal(devRes.status, 200);
  assert.match(devRes.text, /Zaten Kayıtlısın|Zaten kayıtlısın/i);
  assert.equal(devRes.text.includes('Bot Güncelleniyor'), false);

  // 2) Kayıtsız Discord üyesi GET /kayit -> gerçek bot capabilities + status ('unregistered') -> birleşik sihirbaz!
  const unregCookie = await seedSession(siteApp, 'sid-real-unreg', {
    identity: { kind: 'discord', discordId: UNREG_ID },
    user: {
      id: UNREG_ID,
      kind: 'discord',
      username: 'unreg',
      displayName: 'Unreg',
      roles: [],
      level: 'unregistered',
      registered: false,
      inGuild: true,
      rolesSyncedAt: Date.now(),
    },
  });
  const unregRes = await reqSite(siteUrl, '/kayit', { jar: new SimpleCookieJar(unregCookie) });
  assert.equal(unregRes.status, 200);
  assert.match(unregRes.text, /id="unifiedRegisterWizardRoot"/);
  assert.equal(unregRes.text.includes('Bot Güncelleniyor'), false);

  // 3) Google başvurusu -> gerçek bot POST /api/site-applications -> yetkili kartı ("Google ile giriş yaptı", e-posta YOK!)
  const gCookie = await seedSession(siteApp, 'sid-real-google', {
    pendingGoogle: {
      sub: 'real-bot-g-sub-1',
      email: 'private.user@gmail.com',
      emailVerified: true,
      googleName: 'Private Real Name',
      createdAt: Date.now(),
    },
  });
  const gJar = new SimpleCookieJar(gCookie);
  const uyePage = await reqSite(siteUrl, '/uye-ol', { jar: gJar, ip: '10.40.1.1' });
  const csrf = extractHidden(uyePage.text, '_csrf');
  const idem = extractHidden(uyePage.text, '_idempotencyKey');

  const gForm = new URLSearchParams({
    _csrf: csrf,
    _idempotencyKey: idem,
    ageGroup: '18_plus',
    consent_kvkk_notice: '1',
    consent_international_data_transfer: '1',
    consent_google_application_staff_review: '1',
    consent_general_rules: '1',
    games: 'cs2',
    nickname: 'GercekBotAday',
    'usernames[cs2]': 'GercekCS2',
  });
  const gPost = await reqSite(siteUrl, '/uye-ol', {
    method: 'POST',
    jar: gJar,
    ip: '10.40.1.1',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: gForm.toString(),
  });
  assert.equal(gPost.status, 303);
  assert.equal(gPost.location, '/basvuru-durumu');
  assert.equal(sentStaffCards.length, 1, 'Gerçek bot yetkili onay kanalına kart göndermiş olmalı');

  const cardJson = JSON.stringify(sentStaffCards[0].embeds[0].toJSON());
  assert.match(cardJson, /Google ile Giriş|Google ile giriş/i);
  assert.match(cardJson, /GercekBotAday/);
  assert.equal(cardJson.includes('private.user@gmail.com'), false, 'Discord yetkili kartında e-posta ASLA olmamalı');
  assert.equal(cardJson.includes('Private Real Name'), false, 'Discord yetkili kartında Google adı ASLA olmamalı');

  // 4) Gerçek bot toplu durum sorgusu + geri çekme
  const created = memberStore.findByGoogleSub('real-bot-g-sub-1');
  assert.ok(created && created.applicationId);
  const batch = await botApiClient.getSiteApplicationsBatch([created.applicationId]);
  assert.equal(batch.ok, true);
  assert.equal(batch.applications.length, 1);
  assert.equal(batch.applications[0].status, 'pending');

  const wd = await botApiClient.withdrawSiteApplication(created.applicationId, created.id);
  assert.equal(wd.ok, true);
  assert.equal(wd.data.status, 'withdrawn');

  // Gerçek bot DB belleğinden test kaydını temizle
  botDb.deleteSiteApplication(created.applicationId, { immediate: false });
});

// ============================================================================
// BÖLÜM 4: STATİK GÜVENLİK VE TEMA / LOCALE DENETİMİ
// ============================================================================

test('Statik denetim: yeni dosyalarda sabit #hex yok, native alert/confirm yok, TR/EN anahtarları %100 eşit', () => {
  const newFiles = [
    'public/js/register-wizard.js',
    'public/js/application-status.js',
    'views/partials/register-wizard.ejs',
    'views/pages/application-status.ejs',
    'views/pages/register.ejs',
    'views/pages/google-signup.ejs',
  ];
  for (const rel of newFiles) {
    const content = fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
    assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(content), false, `${rel} içinde sabit #hex renk olmamalı`);
    assert.equal(/(?:^|[^.\w])(?:alert|confirm|prompt)\s*\(/.test(content), false, `${rel} içinde native dialog olmamalı`);
  }

  const tr = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'locales', 'tr.json'), 'utf8'));
  const en = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'locales', 'en.json'), 'utf8'));
  const flatten = (o, p = '') =>
    Object.entries(o).flatMap(([k, v]) =>
      v && typeof v === 'object' && !Array.isArray(v) ? flatten(v, p ? `${p}.${k}` : k) : [p ? `${p}.${k}` : k]
    );
  assert.deepEqual(flatten(tr).sort(), flatten(en).sort(), 'TR ve EN locale anahtarları birebir eşit olmalı');
});
