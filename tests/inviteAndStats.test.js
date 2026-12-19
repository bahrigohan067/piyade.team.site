'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'piyade-invite-test-'));
process.env.RAILWAY_VOLUME_MOUNT_PATH = tmpDir;

const SESSION_SECRET = 'test-invite-stats-secret-32-chars-min!';
const DEV_ROLE_ID = '1561777507223601353';
const MGMT_ROLE_ID = '1561777600000000001';
const REG_ROLE_ID = '1559604702143062016';

const appConfig = require('../config/app.config');
const botApiClient = require('../services/botApiClient');
const menuConfig = require('../config/menu.config');
const inviteStats = require('../services/inviteStats');
const { createServerApp } = require('../server');

const HUMAN_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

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

async function reqSite(baseUrl, reqPath, { headers = {}, ip = '10.90.1.1' } = {}) {
  const res = await fetch(`${baseUrl}${reqPath}`, {
    method: 'GET',
    headers: {
      Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
      'User-Agent': HUMAN_UA,
      'X-Forwarded-For': ip,
      ...headers,
    },
    redirect: 'manual',
  });
  const text = await res.text();
  return {
    status: res.status,
    headers: res.headers,
    location: res.headers.get('location') || '',
    text,
  };
}

test('ADIM 1: Davet sayfası, kaynak bazlı sayaç ve Developer istatistik paneli', async (t) => {
  const prevSecret = appConfig.SESSION_SECRET;
  const prevInvite = process.env.DISCORD_INVITE_URL;
  const prevGetMemberRoles = botApiClient.getMemberRoles;
  const prevGetActiveStats = botApiClient.getActiveStats;
  const prevGetTopGames = botApiClient.getTopGames;

  appConfig.SESSION_SECRET = SESSION_SECRET;
  delete process.env.DISCORD_INVITE_URL;

  const freshRoleMap = new Map([
    ['1001', { roles: [DEV_ROLE_ID, REG_ROLE_ID], level: 'developer', registered: true }],
    ['1002', { roles: [MGMT_ROLE_ID, REG_ROLE_ID], level: 'yonetmenlik', registered: true }],
    ['1003', { roles: [REG_ROLE_ID], level: 'registered', registered: true }],
    ['1004', { roles: [], level: 'unregistered', registered: false }],
  ]);

  botApiClient.getMemberRoles = async (actorId) => {
    const found = freshRoleMap.get(String(actorId));
    if (!found) {
      const err = new Error('not found');
      err.statusCode = 404;
      throw err;
    }
    return found;
  };
  botApiClient.getActiveStats = async () => ({ activeThisMonth: 10, playingNow: 2, botOnline: true });
  botApiClient.getTopGames = async () => ({ items: [] });

  const app = createServerApp();
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    appConfig.SESSION_SECRET = prevSecret;
    if (prevInvite === undefined) delete process.env.DISCORD_INVITE_URL;
    else process.env.DISCORD_INVITE_URL = prevInvite;
    botApiClient.getMemberRoles = prevGetMemberRoles;
    botApiClient.getActiveStats = prevGetActiveStats;
    botApiClient.getTopGames = prevGetTopGames;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  await t.test('/davet 200, noindex, çerezsiz ve harici betik/görselsiz döner (TR/EN)', async () => {
    const res = await reqSite(baseUrl, '/davet?k=youtube', { ip: '10.90.1.10' });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('x-robots-tag'), 'noindex, follow');
    assert.match(res.text, /<meta name="robots" content="noindex, follow">/i);
    assert.equal(res.headers.get('set-cookie'), null, 'Normal /davet isteği çerez yazmamalı');
    assert.doesNotMatch(res.text, /<script[^>]+src="https?:/i, 'Harici betik olmamalı');
    assert.doesNotMatch(res.text, /<img[^>]+src="https?:/i, 'Harici görsel olmamalı');
    assert.ok(res.text.includes('Piyade World\'e Katıl') || res.text.includes('Piyade World&#39;e Katıl'));
    assert.ok(res.text.includes('href="/davet/git?k=youtube"'));
    assert.match(res.text, /href="\/davet\/git\?k=youtube"[^>]*target="_blank"[^>]*rel="noopener"/);
    assert.ok(res.text.includes('13 yaş ve üzeri'));
    assert.ok(res.text.includes('href="/"'));
    assert.ok(res.text.includes('href="/kurallar"'));

    const enRes = await reqSite(baseUrl, '/en/davet?k=instagram', { ip: '10.90.1.11' });
    assert.equal(enRes.status, 200);
    assert.ok(enRes.text.includes('Join Piyade World'));
    assert.ok(enRes.text.includes('href="/davet/git?k=instagram"'));
  });

  await t.test('/davet/git 302 ile doğru adrese gider ve geçersiz DISCORD_INVITE_URL varsayılana düşer', async () => {
    delete process.env.DISCORD_INVITE_URL;
    const defRes = await reqSite(baseUrl, '/davet/git?k=youtube', { ip: '10.90.1.12' });
    assert.equal(defRes.status, 302);
    assert.equal(defRes.headers.get('cache-control'), 'no-store');
    assert.equal(defRes.location, 'https://discord.gg/CK2davUCPp');

    process.env.DISCORD_INVITE_URL = 'https://evil.example.com/phish';
    const badRes1 = await reqSite(baseUrl, '/davet/git?k=youtube', { ip: '10.90.1.12' });
    assert.equal(badRes1.status, 302);
    assert.equal(badRes1.location, 'https://discord.gg/CK2davUCPp');

    process.env.DISCORD_INVITE_URL = 'javascript:alert(1)';
    const badRes2 = await reqSite(baseUrl, '/davet/git?k=youtube', { ip: '10.90.1.12' });
    assert.equal(badRes2.location, 'https://discord.gg/CK2davUCPp');

    process.env.DISCORD_INVITE_URL = 'https://discord.com/invite/OzelKod99';
    const okRes = await reqSite(baseUrl, '/davet/git?k=reddit', { ip: '10.90.1.12' });
    assert.equal(okRes.status, 302);
    assert.equal(okRes.location, 'https://discord.com/invite/OzelKod99');

    delete process.env.DISCORD_INVITE_URL;
  });

  await t.test('bilinmeyen kaynak diger olur ve bot/önizleme istekleri sayılmaz', async () => {
    assert.equal(inviteStats.normalizeSource('bilinmeyen!!kaynak'), 'diger');
    assert.equal(inviteStats.normalizeSource('YouTube'), 'youtube');
    assert.equal(inviteStats.normalizeSource(''), 'diger');

    const beforeDiger = (inviteStats.summary(7).diger || { view: 0, click: 0 }).view;
    const unkRes = await reqSite(baseUrl, '/davet?k=rastgele-abc', { ip: '10.90.1.20' });
    assert.equal(unkRes.status, 200);
    assert.ok(unkRes.text.includes('href="/davet/git?k=diger"'));
    assert.equal(inviteStats.summary(7).diger.view, beforeDiger + 1);

    const beforeTiktok = (inviteStats.summary(7).tiktok || { view: 0, click: 0 }).view;
    const botUas = [
      'Googlebot/2.1 (+http://www.google.com/bot.html)',
      'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)',
      'WhatsApp/2.23',
      'TelegramBot (like TwitterBot)',
      'facebookexternalhit/1.1',
      'curl/8.5.0',
      'Mozilla/5.0 HeadlessChrome/131.0.0.0',
    ];
    for (const ua of botUas) {
      const r = await reqSite(baseUrl, '/davet?k=tiktok', { headers: { 'User-Agent': ua }, ip: '10.90.1.21' });
      assert.equal(r.status, 200);
    }
    const afterTiktok = (inviteStats.summary(7).tiktok || { view: 0, click: 0 }).view;
    assert.equal(afterTiktok, beforeTiktok, 'Bot ve önizleme istekleri sayılmamalı');
  });

  await t.test('hız sınırı: aynı IP dakikada 60 üstünde sayımı durdurur', async () => {
    const before = (inviteStats.summary(7).forum || { view: 0 }).view;
    for (let i = 0; i < 65; i += 1) {
      const r = await reqSite(baseUrl, '/davet/git?k=forum', { ip: '10.90.2.55' });
      assert.equal(r.status, 302);
    }
    const after = (inviteStats.summary(7).forum || { click: 0 }).click;
    assert.equal(after, 60, 'Dakikada aynı IP için en fazla 60 istek sayılmalı');
    assert.equal((inviteStats.summary(7).forum || { view: 0 }).view, before);
  });

  await t.test('/yonetim/davet-istatistik yalnızca Developer erişebilir; diğerlerine 404 döner', async () => {
    const guest = await reqSite(baseUrl, '/yonetim/davet-istatistik');
    assert.equal(guest.status, 404);

    const googleCookie = await seedSession(app, 'sid-inv-google', {
      identity: { kind: 'google', memberId: 'gm_1' },
      user: { id: 'gm_1', kind: 'google', level: 'registered', roles: [] },
    });
    const googleRes = await reqSite(baseUrl, '/yonetim/davet-istatistik', { headers: { Cookie: googleCookie } });
    assert.equal(googleRes.status, 404);

    const memberCookie = await seedSession(app, 'sid-inv-member', {
      user: { id: '1003', kind: 'discord', level: 'registered', roles: [REG_ROLE_ID], inGuild: true },
    });
    const memberRes = await reqSite(baseUrl, '/yonetim/davet-istatistik', { headers: { Cookie: memberCookie } });
    assert.equal(memberRes.status, 404);

    const mgmtCookie = await seedSession(app, 'sid-inv-mgmt', {
      user: { id: '1002', kind: 'discord', level: 'yonetmenlik', roles: [MGMT_ROLE_ID, REG_ROLE_ID], inGuild: true },
    });
    const mgmtRes = await reqSite(baseUrl, '/yonetim/davet-istatistik', { headers: { Cookie: mgmtCookie } });
    assert.equal(mgmtRes.status, 404);

    // Eski oturumda developer görünüp taze Bot API yanıtında yetkisi düşmüş kişi -> 404
    const staleDevCookie = await seedSession(app, 'sid-inv-stale', {
      user: { id: '1004', kind: 'discord', level: 'developer', roles: [DEV_ROLE_ID], inGuild: true },
    });
    const staleRes = await reqSite(baseUrl, '/yonetim/davet-istatistik', { headers: { Cookie: staleDevCookie } });
    assert.equal(staleRes.status, 404);

    const devCookie = await seedSession(app, 'sid-inv-dev', {
      user: { id: '1001', kind: 'discord', level: 'developer', roles: [DEV_ROLE_ID, REG_ROLE_ID], inGuild: true },
    });
    const devRes = await reqSite(baseUrl, '/yonetim/davet-istatistik?g=7', { headers: { Cookie: devCookie } });
    assert.equal(devRes.status, 200);
    assert.match(devRes.headers.get('x-robots-tag') || '', /noindex/i);
    assert.ok(devRes.text.includes('kişisel veri içermez'));
    assert.ok(devRes.text.includes('youtube'));
    assert.ok(devRes.text.includes('reddit'));
    // reddit yalnızca tıklama (0 görüntüleme) -> "-" dönüşüm
    assert.match(devRes.text, /reddit[\s\S]*?>-<\/span>/);
    assert.ok(devRes.text.includes('?g=7'));
    assert.ok(devRes.text.includes('?g=30'));
    assert.ok(devRes.text.includes('?g=90'));
    assert.ok(devRes.text.includes('Toplam'));

    const dev90 = await reqSite(baseUrl, '/yonetim/davet-istatistik?g=90', { headers: { Cookie: devCookie } });
    assert.equal(dev90.status, 200);
    assert.ok(dev90.text.includes('Son 90 gün'));

    // Menü kontrolü
    const devMenus = menuConfig.getVisibleMenuItems({ id: '1001', kind: 'discord', level: 'developer', roles: [DEV_ROLE_ID], inGuild: true }, 'tr');
    assert.ok(devMenus.some((m) => m.path === '/yonetim/davet-istatistik'));
    const memMenus = menuConfig.getVisibleMenuItems({ id: '1003', kind: 'discord', level: 'registered', roles: [REG_ROLE_ID], inGuild: true }, 'tr');
    assert.ok(!memMenus.some((m) => m.path === '/yonetim/davet-istatistik'));
  });

  await t.test('robots.txt /davet/git kuralını içerir ve sitemap.xml /davet içermez', async () => {
    const robots = await reqSite(baseUrl, '/robots.txt');
    assert.equal(robots.status, 200);
    assert.ok(robots.text.includes('Disallow: /davet/git'));

    const sitemap = await reqSite(baseUrl, '/sitemap.xml');
    assert.equal(sitemap.status, 200);
    assert.ok(!sitemap.text.includes('/davet'));
  });

  await t.test('dosya yazılamıyorsa inviteStats çökmez', () => {
    const blockingFile = path.join(tmpDir, 'not-a-dir');
    fs.writeFileSync(blockingFile, 'x');
    const prevMount = process.env.RAILWAY_VOLUME_MOUNT_PATH;
    const prevErr = console.error;
    const errors = [];
    console.error = (...args) => errors.push(args.join(' '));
    try {
      process.env.RAILWAY_VOLUME_MOUNT_PATH = blockingFile;
      const modPath = require.resolve('../services/inviteStats');
      const cached = require.cache[modPath];
      delete require.cache[modPath];
      try {
        const isolated = require('../services/inviteStats');
        assert.equal(isolated.record('google', 'view', HUMAN_UA), true);
        assert.doesNotThrow(() => isolated._flush());
        assert.ok(errors.some((e) => e.includes('DAVET İSTATİSTİK')));
      } finally {
        delete require.cache[modPath];
        if (cached) require.cache[modPath] = cached;
      }
    } finally {
      console.error = prevErr;
      process.env.RAILWAY_VOLUME_MOUNT_PATH = prevMount;
    }
  });
});
