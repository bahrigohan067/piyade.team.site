'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const http = require('http');

const appConfig = require('../config/app.config');
const discordAuthService = require('../services/discordAuthService');
const botApiClient = require('../services/botApiClient');
const { createServerApp } = require('../server');

class CookieJar {
  constructor() {
    this.cookies = new Map();
  }
  update(setCookieHeaders) {
    if (!setCookieHeaders) return;
    const arr = Array.isArray(setCookieHeaders) ? setCookieHeaders : [setCookieHeaders];
    for (const raw of arr) {
      const pair = String(raw).split(';')[0];
      const eq = pair.indexOf('=');
      if (eq <= 0) continue;
      const name = pair.slice(0, eq).trim();
      const val = pair.slice(eq + 1).trim();
      if (!val || val === 'deleted') this.cookies.delete(name);
      else this.cookies.set(name, val);
    }
  }
  headerValue() {
    return Array.from(this.cookies.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }
}

function httpReq(baseUrl, reqPath, { jar = null, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(reqPath, baseUrl);
    const reqHeaders = { ...headers };
    if (jar) {
      const cookieVal = jar.headerValue();
      if (cookieVal) reqHeaders.Cookie = cookieVal;
    }
    const req = http.request(
      {
        hostname: u.hostname,
        port: u.port,
        path: `${u.pathname}${u.search}`,
        method: 'GET',
        headers: reqHeaders,
      },
      (res) => {
        if (jar && res.headers['set-cookie']) {
          jar.update(res.headers['set-cookie']);
        }
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            headers: res.headers,
            location: res.headers.location || null,
            text: Buffer.concat(chunks).toString('utf8'),
          });
        });
      }
    );
    req.on('error', reject);
    req.end();
  });
}

function flattenKeys(obj, prefix = '') {
  const keys = [];
  for (const k of Object.keys(obj || {})) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (obj[k] && typeof obj[k] === 'object' && !Array.isArray(obj[k])) {
      keys.push(...flattenKeys(obj[k], full));
    } else {
      keys.push(full);
    }
  }
  return keys.sort();
}

test('Discord OAuth callback: bot daveti 200 bilgi sayfası, state uyuşmazlığı 403 metinleri ve normal giriş', async (t) => {
  const prevEnv = { ...process.env };
  const prevExchange = discordAuthService.exchangeCodeForToken;
  const prevFetchUser = discordAuthService.fetchDiscordUser;
  const prevGetRoles = botApiClient.getMemberRoles;

  process.env.NODE_ENV = 'test';
  process.env.SESSION_SECRET = 'test-session-secret-callback-auth-32chars';

  let tokenCalls = 0;
  let userCalls = 0;
  discordAuthService.exchangeCodeForToken = async (code) => {
    tokenCalls += 1;
    return { access_token: `tok_${code}` };
  };
  discordAuthService.fetchDiscordUser = async () => {
    userCalls += 1;
    return {
      id: '200000000000000009',
      username: 'normaluye',
      global_name: 'Normal Üye',
      avatar: null,
    };
  };
  botApiClient.getMemberRoles = async () => ({
    id: '200000000000000009',
    displayName: 'Normal Üye',
    roles: ['1559604702143062016'],
    level: 'registered',
    registered: true,
    highestRolePosition: 10,
  });

  const app = createServerApp();
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const prevBaseUrl = appConfig.BASE_URL;
  appConfig.BASE_URL = baseUrl;

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    appConfig.BASE_URL = prevBaseUrl;
    discordAuthService.exchangeCodeForToken = prevExchange;
    discordAuthService.fetchDiscordUser = prevFetchUser;
    botApiClient.getMemberRoles = prevGetRoles;
    for (const k of Object.keys(process.env)) {
      if (!(k in prevEnv)) delete process.env[k];
    }
    Object.assign(process.env, prevEnv);
  });

  await t.test('1) guild_id + permissions ile gelen kodsuz istek 200 bilgi sayfası döner ve token işlemi yapılmaz', async () => {
    tokenCalls = 0;
    userCalls = 0;
    const jar = new CookieJar();
    const res = await httpReq(baseUrl, '/auth/discord/callback?guild_id=1559313292651008040&permissions=8', { jar });

    assert.equal(res.status, 200);
    assert.equal(tokenCalls, 0, 'Discord token endpoint çağrılmamalı');
    assert.equal(userCalls, 0, 'Discord kullanıcı endpoint çağrılmamalı');
    assert.ok(res.text.includes('Bot başarıyla eklendi'));
    assert.ok(res.text.includes('Botu sunucuya eklediniz. Bu sayfayı kapatabilirsiniz.'));
    assert.ok(res.text.includes('href="/"'));
    assert.ok(res.text.includes('Anasayfa'));
    assert.ok(res.text.includes('badge-success'), 'Başarı/bilgi tonu kullanılmalı');
    assert.ok(!res.text.includes('badge-danger'), 'Kırmızı hata tonu gösterilmemeli');
    const cardBody = res.text.split('error-card-body')[1]?.split('</section>')[0]?.split('<footer')[0] || res.text;
    assert.ok(!cardBody.includes('btn-discord'), 'Bot kurulum kartında Discord Giriş Yap butonu çıkmamalı');
    assert.ok(!res.text.includes('1559313292651008040'), 'Sorgu parametresi ekrana yazılmamalı');
  });

  await t.test('2) Bot daveti dönüşünde code gelse bile oturumda state yoksa token alınmaz ve 200 gösterilir', async () => {
    tokenCalls = 0;
    userCalls = 0;
    const res = await httpReq(baseUrl, '/auth/discord/callback?code=bot_invite_secret_code&guild_id=987654321&permissions=268435456');

    assert.equal(res.status, 200);
    assert.equal(tokenCalls, 0, 'Kod ASLA Discord token servisine gönderilmemeli');
    assert.equal(userCalls, 0);
    assert.ok(res.text.includes('Bot başarıyla eklendi'));
    assert.ok(!res.text.includes('bot_invite_secret_code'));
    assert.ok(!res.text.includes('987654321'));

    // Tek başına permissions parametresiyle de çalışmalı
    const permOnly = await httpReq(baseUrl, '/auth/discord/callback?permissions=0');
    assert.equal(permOnly.status, 200);
    assert.equal(tokenCalls, 0);
  });

  await t.test('3) Gerçek state uyuşmazlığı 403 döner, teknik OAuth2 state ifadesi içermez ve /giris ana butonunu gösterir', async () => {
    tokenCalls = 0;
    const secretState = 'gizli_yanlis_state_degeri_123';
    // Oturumsuz yanlış/süresi dolmuş state
    const noSessRes = await httpReq(baseUrl, `/auth/discord/callback?code=abc&state=${secretState}`);
    assert.equal(noSessRes.status, 403);
    assert.equal(tokenCalls, 0);
    assert.ok(
      noSessRes.text.includes('Giriş oturumun zaman aşımına uğradı veya farklı bir tarayıcıda açıldı.'),
      'Yeni kullanıcı dostu TR hata mesajı görünmeli'
    );
    assert.ok(noSessRes.text.includes("&#39;Discord ile giriş&#39;") || noSessRes.text.includes("'Discord ile giriş'"));
    assert.ok(!/OAuth2\s*state/i.test(noSessRes.text), 'Metinde teknik OAuth2 state ifadesi geçmemeli');
    assert.ok(!noSessRes.text.includes(secretState), 'State değeri ekrana yazılmamalı');
    assert.ok(noSessRes.text.includes('href="/giris"'), 'Ana buton /giris sayfasına gitmeli');
    assert.ok(noSessRes.text.includes('Tekrar Giriş Yap'), 'Ana buton Tekrar Giriş Yap yazmalı');

    // Oturumda geçerli oauthState varken hem yanlış state hem guild_id verilse bile atlatma olmamalı -> 403
    const jar = new CookieJar();
    await httpReq(baseUrl, '/auth/discord', { jar });
    const bypassAttempt = await httpReq(
      baseUrl,
      `/auth/discord/callback?code=abc&state=${secretState}&guild_id=12345&permissions=8`,
      { jar }
    );
    assert.equal(bypassAttempt.status, 403);
    assert.equal(tokenCalls, 0);

    // EN dilinde karşılık kontrolü
    const enRes = await httpReq(baseUrl, `/auth/discord/callback?code=abc&state=${secretState}&lang=en`);
    assert.equal(enRes.status, 403);
    assert.ok(enRes.text.includes('Your sign-in session expired or was opened in a different browser.'));
    assert.ok(enRes.text.includes('Sign In Again'));
  });

  await t.test('4) Doğru state ile normal Discord giriş akışı AYNEN çalışır', async () => {
    tokenCalls = 0;
    userCalls = 0;
    const jar = new CookieJar();

    const startRes = await httpReq(baseUrl, '/auth/discord', { jar });
    assert.equal(startRes.status, 302);
    const state = new URL(startRes.location).searchParams.get('state');
    assert.ok(state && state.length >= 16);

    const cbRes = await httpReq(baseUrl, `/auth/discord/callback?code=valid_code&state=${encodeURIComponent(state)}`, { jar });
    assert.equal(cbRes.status, 302);
    assert.equal(cbRes.location, '/');
    assert.equal(tokenCalls, 1);
    assert.equal(userCalls, 1);

    // Tek kullanımlık state tüketilmiş olmalı: aynı state tekrar kullanılırsa 403
    const replayRes = await httpReq(baseUrl, `/auth/discord/callback?code=valid_code&state=${encodeURIComponent(state)}`, { jar });
    assert.equal(replayRes.status, 403);
    assert.equal(tokenCalls, 1);
  });

  await t.test('5) TR ve EN locale anahtarları eşit ve 403.ejs sabit #hex renk içermez', () => {
    const root = path.resolve(__dirname, '..');
    const tr = JSON.parse(fs.readFileSync(path.join(root, 'locales', 'tr.json'), 'utf8'));
    const en = JSON.parse(fs.readFileSync(path.join(root, 'locales', 'en.json'), 'utf8'));

    assert.deepEqual(flattenKeys(tr), flattenKeys(en), 'TR ve EN locale anahtarları birebir eşit olmalı');

    const tpl = fs.readFileSync(path.join(root, 'views', 'errors', '403.ejs'), 'utf8');
    const hexMatches = tpl.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
    assert.equal(hexMatches.length, 0, `403.ejs içinde sabit #hex renk olmamalı: ${hexMatches.join(', ')}`);
  });
});
