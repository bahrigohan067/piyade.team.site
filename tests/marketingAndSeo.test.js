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
const guideStore = require('../services/guideStore');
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

  await t.test('ADIM 4: /rehber 6 makale (600-900 kelime, desc<=160), geçersiz slug 404, JSON-LD ve sitemap', async () => {
    const guides = guideStore.listGuides();
    const expectedSlugs = [
      'piyade-world-nedir',
      'turkce-roblox-discord-sunucusu',
      'cs2-takim-arkadasi-bulma',
      'zula-ve-minecraft-oyuncu-toplulugu',
      'discord-oyun-sunucusu-guvenlik',
      'oyun-algilayan-discord-botu',
    ];
    assert.equal(guides.length, 6);
    for (const slug of expectedSlugs) {
      const full = guideStore.getGuideBySlug(slug);
      assert.ok(full, `Makale bulunamadı: ${slug}`);
      assert.ok(full.wordCount >= 600 && full.wordCount <= 900, `${slug} kelime sayısı 600-900 dışında: ${full.wordCount}`);
      assert.ok(full.description.length > 0 && full.description.length <= 160, `${slug} description <= 160 olmalı: ${full.description.length}`);
      assert.equal(full.faqItems.length, 3, `${slug} 3 SSS sorusu içermeli`);
      assert.ok(!full.html.includes('doğrulanacak'), `${slug} HTML yorumu sayfaya sızmamalı`);
      assert.ok(full.html.includes('13'), `${slug} 13+ notu içermeli`);
      assert.ok(!/\b(en iyi|1 numara|bir numara|garanti)\b/i.test(full.html), `${slug} yasaklı iddia ifadesi içermemeli`);
    }

    const listRes = await reqSite(baseUrl, '/rehber');
    assert.equal(listRes.status, 200);
    assert.equal(listRes.headers.get('x-robots-tag'), null);
    assert.match(listRes.text, /<meta name="robots" content="index, follow/i);
    assert.ok(listRes.text.includes('Piyade World Nedir?'));

    const enList = await reqSite(baseUrl, '/en/rehber');
    assert.equal(enList.status, 200);
    assert.ok(enList.text.includes('Turkish only'));

    const artRes = await reqSite(baseUrl, '/rehber/piyade-world-nedir');
    assert.equal(artRes.status, 200);
    assert.equal(artRes.headers.get('x-robots-tag'), null);
    assert.match(artRes.text, /<meta property="og:type" content="article">/i);
    assert.ok(artRes.text.includes('href="/davet?k=site"'));
    assert.ok(!artRes.text.includes('doğrulanacak'));

    const ldMatch = artRes.text.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    assert.ok(ldMatch);
    const ld = JSON.parse(ldMatch[1]);
    const articleNode = ld['@graph'].find((n) => n['@type'] === 'Article');
    const breadcrumbNode = ld['@graph'].find((n) => n['@type'] === 'BreadcrumbList');
    const faqNode = ld['@graph'].find((n) => n['@type'] === 'FAQPage');
    assert.ok(articleNode);
    assert.equal(articleNode.headline, 'Piyade World Nedir?');
    assert.equal(articleNode.datePublished, '2026-12-19');
    assert.equal(articleNode.dateModified, '2026-12-19');
    assert.equal(articleNode.author.name, 'Piyade World');
    assert.equal(articleNode.publisher.name, 'Piyade World');
    assert.ok(breadcrumbNode && breadcrumbNode.itemListElement.length === 3);
    assert.ok(faqNode && faqNode.mainEntity.length === 3);

    // Geçersiz slug'lar 404
    for (const bad of ['/rehber/yok-boyle-bir-yazi', '/rehber/BUYUK-HARF', '/rehber/test_alt', '/rehber/a%2e%2eb']) {
      const r = await reqSite(baseUrl, bad);
      assert.equal(r.status, 404, `Beklenen 404: ${bad}`);
    }

    // Sitemap kontrolü
    const sitemap = await reqSite(baseUrl, '/sitemap.xml');
    assert.equal(sitemap.status, 200);
    assert.ok(sitemap.text.includes('/rehber</loc>'));
    assert.ok(sitemap.text.includes('/rehber/piyade-world-nedir</loc>'));
    assert.ok(sitemap.text.includes('<lastmod>2026-12-19</lastmod>'));
  });

  await t.test('ADIM 5: /medya-kiti indekslenebilir, logolar, theme.css HEX renkleri, LEGAL_EMAIL koşulu ve sitemap', async () => {
    const prevEmail = process.env.LEGAL_EMAIL;
    delete process.env.LEGAL_EMAIL;
    try {
      const res = await reqSite(baseUrl, '/medya-kiti');
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('x-robots-tag'), null);
      assert.match(res.text, /<meta name="robots" content="index, follow/i);
      assert.ok(res.text.includes('Medya Kiti'));
      assert.ok(res.text.includes('/img/brand/logo-1024.webp'));
      assert.ok(res.text.includes('download="piyade-world-logo-1024.webp"'));
      assert.ok(res.text.includes('#07080C'));
      assert.ok(res.text.includes('#8B5CF6'));
      assert.ok(res.text.includes('href="/davet?k=site"'));
      assert.ok(res.text.includes('https://www.instagram.com/piyadeworld/'));
      assert.ok(!res.text.includes('mailto:'), 'LEGAL_EMAIL boşken e-posta gösterilmemeli');

      process.env.LEGAL_EMAIL = 'basin@piyade.example';
      const withEmail = await reqSite(baseUrl, '/medya-kiti');
      assert.equal(withEmail.status, 200);
      assert.ok(withEmail.text.includes('mailto:basin@piyade.example'));

      const enRes = await reqSite(baseUrl, '/en/medya-kiti');
      assert.equal(enRes.status, 200);
      assert.ok(enRes.text.includes('Media Kit'));

      const sitemap = await reqSite(baseUrl, '/sitemap.xml');
      assert.ok(sitemap.text.includes('/medya-kiti</loc>'));
    } finally {
      if (prevEmail === undefined) delete process.env.LEGAL_EMAIL;
      else process.env.LEGAL_EMAIL = prevEmail;
    }
  });

  await t.test('ADIM 6: robots.txt tarayıcı izinleri, Google/Bing doğrulama etiketleri, sameAs, potentialAction yok ve anasayfa SSS', async () => {
    const robots = await reqSite(baseUrl, '/robots.txt');
    assert.equal(robots.status, 200);
    const crawlers = [
      'Googlebot', 'Bingbot', 'GPTBot', 'OAI-SearchBot', 'ChatGPT-User',
      'ClaudeBot', 'Claude-User', 'PerplexityBot', 'Applebot', 'Google-Extended',
    ];
    for (const bot of crawlers) {
      assert.ok(!new RegExp(`User-agent:\\s*${bot}[\\s\\S]*?Disallow:\\s*/\\s*$`, 'im').test(robots.text), `${bot} engellenmemeli`);
    }
    assert.ok(robots.text.includes('Allow: /rehber'));
    assert.ok(robots.text.includes('Allow: /medya-kiti'));
    for (const priv of ['/yonetim', '/profil', '/auth', '/sohbet', '/borsa', '/davet/git']) {
      assert.ok(robots.text.includes(`Disallow: ${priv}`), `Kapalı olmalı: ${priv}`);
    }
    assert.match(robots.text, /^Sitemap:\s*https?:\/\/\S+\/sitemap\.xml$/m);

    const prevG = process.env.GOOGLE_SITE_VERIFICATION;
    const prevB = process.env.BING_SITE_VERIFICATION;
    process.env.GOOGLE_SITE_VERIFICATION = 'gsc-test-token-123';
    process.env.BING_SITE_VERIFICATION = 'bing-test-token-456';
    try {
      const home = await reqSite(baseUrl, '/');
      assert.equal(home.status, 200);
      assert.ok(home.text.includes('<meta name="google-site-verification" content="gsc-test-token-123">'));
      assert.ok(home.text.includes('<meta name="msvalidate.01" content="bing-test-token-456">'));

      // noindex sayfasında doğrulama etiketi olmamalı
      const davet = await reqSite(baseUrl, '/davet');
      assert.ok(!davet.text.includes('gsc-test-token-123'));
      assert.ok(!davet.text.includes('bing-test-token-456'));

      const ldMatch = home.text.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
      assert.ok(ldMatch);
      const ld = JSON.parse(ldMatch[1]);
      const org = ld['@graph'].find((n) => n['@type'] === 'Organization');
      const web = ld['@graph'].find((n) => n['@type'] === 'WebSite');
      const faq = ld['@graph'].find((n) => n['@type'] === 'FAQPage');
      assert.ok(org && Array.isArray(org.sameAs));
      assert.ok(org.sameAs.some((u) => u.includes('instagram.com/piyadeworld')));
      assert.ok(org.sameAs.some((u) => u.includes('youtube.com')));
      assert.ok(org.sameAs.some((u) => u.includes('discord.gg/')));
      assert.ok(web && !('potentialAction' in web), 'WebSite potentialAction içermemeli');
      assert.ok(faq && faq.mainEntity.length === 6);
      const questions = faq.mainEntity.map((q) => q.name).join(' | ');
      assert.ok(questions.includes('ücretsiz mi') && questions.includes('kaç yaş'));
      assert.ok(questions.includes('Oyun botu'));
      assert.ok(questions.includes('Discord hesabım yoksa'));
    } finally {
      if (prevG === undefined) delete process.env.GOOGLE_SITE_VERIFICATION;
      else process.env.GOOGLE_SITE_VERIFICATION = prevG;
      if (prevB === undefined) delete process.env.BING_SITE_VERIFICATION;
      else process.env.BING_SITE_VERIFICATION = prevB;
    }

    const sitemap = await reqSite(baseUrl, '/sitemap.xml');
    assert.ok(sitemap.text.includes('/rehber</loc>'));
    assert.ok(sitemap.text.includes('/rehber/oyun-algilayan-discord-botu</loc>'));
    assert.ok(sitemap.text.includes('/medya-kiti</loc>'));
    assert.ok(!sitemap.text.includes('/davet'));
    assert.ok(!sitemap.text.includes('/llms.txt'));
  });

  await t.test('ADIM 7: Gizlilik ve KVKK v1.8 güncellemeleri (davet sayacı, i.ytimg.com) ve LEGAL_REVIEWED davranışı', async () => {
    const prevRev = process.env.LEGAL_REVIEWED;
    process.env.LEGAL_REVIEWED = 'false';
    try {
      for (const p of ['/yasal/gizlilik-politikasi', '/yasal/kvkk-aydinlatma', '/en/yasal/gizlilik-politikasi', '/en/yasal/kvkk-aydinlatma']) {
        const r = await reqSite(baseUrl, p);
        assert.equal(r.status, 200);
        assert.ok(r.text.includes('v1.8'), `${p} v1.8 içermeli`);
        assert.ok(r.text.includes('invite-stats.json'), `${p} invite-stats.json açıklamalı`);
        assert.ok(r.text.includes('i.ytimg.com'), `${p} i.ytimg.com açıklamalı`);
        assert.ok(r.text.includes('data-draft-banner="true"'), `${p} taslak uyarısı korunmalı`);
      }
    } finally {
      if (prevRev === undefined) delete process.env.LEGAL_REVIEWED;
      else process.env.LEGAL_REVIEWED = prevRev;
    }
  });

  await t.test('ADIM 8: Yeni CSS/EJS/JS dosyalarında sabit #hex renk yok ve TR/EN locale anahtarları %100 eşit', () => {
    const styleCss = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'style.css'), 'utf8');
    const markerIdx = styleCss.indexOf('DAVET SAYFASI (/davet)');
    assert.ok(markerIdx > 0);
    const addedCss = styleCss.slice(markerIdx);
    assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(addedCss), 'Yeni CSS bloğunda sabit #hex renk bulunmamalı');

    const newViews = ['invite.ejs', 'admin-invite-stats.ejs', 'guides-index.ejs', 'guide-article.ejs', 'media-kit.ejs'];
    for (const v of newViews) {
      const content = fs.readFileSync(path.join(__dirname, '..', 'views', 'pages', v), 'utf8');
      assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(content), `${v} içinde sabit #hex renk bulunmamalı`);
    }

    const flatten = (obj, prefix = '') => {
      const out = [];
      for (const [k, val] of Object.entries(obj || {})) {
        const key = prefix ? `${prefix}.${k}` : k;
        if (val && typeof val === 'object' && !Array.isArray(val)) out.push(...flatten(val, key));
        else out.push(key);
      }
      return out.sort();
    };
    const tr = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'locales', 'tr.json'), 'utf8'));
    const en = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'locales', 'en.json'), 'utf8'));
    assert.deepEqual(flatten(tr), flatten(en), 'TR ve EN locale anahtarları birebir eşit olmalı');
  });
});
