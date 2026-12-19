'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'piyade-mkt-test-'));
process.env.RAILWAY_VOLUME_MOUNT_PATH = tmpDir;

const appConfig = require('../config/app.config');
const botApiClient = require('../services/botApiClient');
const videosStore = require('../services/videosStore');
const { createServerApp } = require('../server');

async function reqSite(baseUrl, reqPath, headers = {}) {
  const res = await fetch(`${baseUrl}${reqPath}`, {
    method: 'GET',
    headers: {
      Accept: 'text/html,application/xhtml+xml,text/plain,application/xml,*/*;q=0.8',
      'X-Forwarded-For': '10.91.1.1',
      ...headers,
    },
    redirect: 'manual',
  });
  return {
    status: res.status,
    headers: res.headers,
    text: await res.text(),
  };
}

test('Pazarlama, içerik ve SEO özellikleri', async (t) => {
  const prevSecret = appConfig.SESSION_SECRET;
  const prevGetActiveStats = botApiClient.getActiveStats;
  const prevGetTopGames = botApiClient.getTopGames;
  appConfig.SESSION_SECRET = 'test-marketing-seo-secret-32-chars-!!';
  botApiClient.getActiveStats = async () => ({ activeThisMonth: 12, playingNow: 3, botOnline: true });
  botApiClient.getTopGames = async () => ({ items: [] });

  const app = createServerApp();
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    appConfig.SESSION_SECRET = prevSecret;
    botApiClient.getActiveStats = prevGetActiveStats;
    botApiClient.getTopGames = prevGetTopGames;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  await t.test('ADIM 2: /llms.txt 200, doğru başlıklar, birebir içerik ve sitemap dışında', async () => {
    const expected = fs.readFileSync(path.join(__dirname, '..', 'content', 'llms.txt'), 'utf8');
    const res = await reqSite(baseUrl, '/llms.txt');
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /^text\/plain;\s*charset=utf-8$/i);
    assert.equal(res.headers.get('cache-control'), 'public, max-age=3600');
    assert.equal(res.headers.get('x-robots-tag'), null);
    assert.equal(res.headers.get('set-cookie'), null);
    assert.equal(res.text, expected);
    assert.ok(res.text.includes('# Piyade World (Piyade Dünyası)'));
    assert.ok(res.text.includes('https://www.youtube.com/@Piyade_world'));

    const sitemap = await reqSite(baseUrl, '/sitemap.xml');
    assert.equal(sitemap.status, 200);
    assert.ok(!sitemap.text.includes('/llms.txt'));
  });

  await t.test('ADIM 3: videos.json boşken Videolarımız yok; doluyken en yeni 6 kart, iframe yok, VideoObject ve CSP doğru', async () => {
    // Varsayılan content/videos.json boş []
    const emptyRes = await reqSite(baseUrl, '/');
    assert.equal(emptyRes.status, 200);
    assert.ok(!emptyRes.text.includes('id="homeVideosSection"'));
    assert.ok(!emptyRes.text.includes('"@type":"VideoObject"'));

    // CSP kontrolü: img-src yalnızca i.ytimg.com ekli; script-src / connect-src genişletilmemiş
    const csp = emptyRes.headers.get('content-security-policy') || '';
    const imgSrcMatch = csp.match(/img-src ([^;]+)/);
    assert.ok(imgSrcMatch && imgSrcMatch[1].includes('https://i.ytimg.com'));
    const scriptSrcMatch = csp.match(/script-src ([^;]+)/);
    assert.ok(scriptSrcMatch && !scriptSrcMatch[1].includes('ytimg') && !scriptSrcMatch[1].includes('youtube'));
    const connectSrcMatch = csp.match(/connect-src ([^;]+)/);
    assert.equal(connectSrcMatch && connectSrcMatch[1].trim(), "'self'");
    assert.ok(!csp.includes('frame-src'));

    // Dolu liste testi (8 geçerli + 1 geçersiz kimlik)
    const sampleFile = path.join(tmpDir, 'videos.json');
    const sample = [];
    for (let i = 1; i <= 8; i += 1) {
      sample.push({
        id: `dQw4w9Wg00${i}`,
        title: `Örnek Video ${i}`,
        uploadDate: `2026-12-0${i}`,
        description: `Açıklama ${i}`,
      });
    }
    sample.push({ id: '../bad!', title: 'Geçersiz', uploadDate: '2026-12-19', description: 'X' });
    fs.writeFileSync(sampleFile, JSON.stringify(sample));

    videosStore.setVideosFilePathForTests(sampleFile);
    try {
      const fullRes = await reqSite(baseUrl, '/');
      assert.equal(fullRes.status, 200);
      assert.ok(fullRes.text.includes('id="homeVideosSection"'));
      const cardCount = (fullRes.text.match(/class="glass-card home-video-card"/g) || []).length;
      assert.equal(cardCount, 6);
      // En yeni 6 (8..3) görünür, 1 ve 2 görünmez
      assert.ok(fullRes.text.includes('Örnek Video 8'));
      assert.ok(fullRes.text.includes('Örnek Video 3'));
      assert.ok(!fullRes.text.includes('Örnek Video 2'));
      assert.ok(!fullRes.text.includes('Örnek Video 1'));
      assert.ok(!fullRes.text.includes('Geçersiz'));
      assert.ok(fullRes.text.includes('https://i.ytimg.com/vi/dQw4w9Wg008/hqdefault.jpg'));
      assert.ok(fullRes.text.includes('width="480"'));
      assert.ok(fullRes.text.includes('height="360"'));
      assert.ok(fullRes.text.includes('loading="lazy"'));
      assert.ok(!/<iframe/i.test(fullRes.text), 'YouTube iframe olmamalı');

      // Bölüm sırası: Videolarımız, #homeTopGamesSection'dan önce olmalı
      assert.ok(fullRes.text.indexOf('id="homeVideosSection"') < fullRes.text.indexOf('id="homeTopGamesSection"'));

      // JSON-LD VideoObject kontrolü
      const ldMatch = fullRes.text.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
      assert.ok(ldMatch);
      const ld = JSON.parse(ldMatch[1]);
      const videoNodes = ld['@graph'].filter((n) => n['@type'] === 'VideoObject');
      assert.equal(videoNodes.length, 6);
      assert.equal(videoNodes[0].name, 'Örnek Video 8');
      assert.equal(videoNodes[0].description, 'Açıklama 8');
      assert.equal(videoNodes[0].thumbnailUrl, 'https://i.ytimg.com/vi/dQw4w9Wg008/hqdefault.jpg');
      assert.equal(videoNodes[0].uploadDate, '2026-12-08');
      assert.equal(videoNodes[0].contentUrl, 'https://www.youtube.com/watch?v=dQw4w9Wg008');
    } finally {
      videosStore.setVideosFilePathForTests(null);
    }
  });
});
