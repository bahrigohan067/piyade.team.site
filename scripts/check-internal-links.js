#!/usr/bin/env node
/**
 * İç Bağlantı Tarayıcısı (check-internal-links.js)
 *
 * Herkese açık sayfaları yerel Express sunucusu üzerinden açar, sayfalardaki tüm iç
 * <a href="..."> bağlantılarını tarar ve kırık (404 / 410 / 500+) bağlantı varsa
 * detaylı raporla çıkış kodu 1 döner.
 * Ayrıca kaldırılan /etkilesim ve /en/etkilesim adreslerinin 410 Gone + noindex döndüğünü doğrular.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const { spawn } = require('child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const SERVER_PATH = path.join(ROOT_DIR, 'server.js');
const TEST_PORT = Number(process.env.LINK_CHECK_PORT || 3198);

function httpGet(urlPath) {
  return new Promise((resolve, reject) => {
    const req = http.get(`http://127.0.0.1:${TEST_PORT}${urlPath}`, (res) => {
      let body = '';
      res.on('data', (chunk) => {
        body += chunk.toString();
      });
      res.on('end', () => {
        resolve({
          statusCode: res.statusCode,
          headers: res.headers,
          body,
        });
      });
    });
    req.on('error', reject);
    req.setTimeout(6000, () => req.destroy(new Error(`Zaman aşımı: ${urlPath}`)));
  });
}

function extractInternalLinks(html) {
  const links = new Set();
  const hrefRegex = /<a\b[^>]*\bhref\s*=\s*["']([^"']+)["']/gi;
  let match;
  while ((match = hrefRegex.exec(html)) !== null) {
    const raw = (match[1] || '').trim();
    if (!raw) continue;
    if (
      raw.startsWith('#') ||
      raw.startsWith('mailto:') ||
      raw.startsWith('tel:') ||
      raw.startsWith('javascript:')
    ) {
      continue;
    }
    let pathname = null;
    if (raw.startsWith('/')) {
      pathname = raw.split('#')[0];
    } else if (raw.startsWith(`http://127.0.0.1:${TEST_PORT}`) || raw.startsWith(`http://localhost:${TEST_PORT}`)) {
      try {
        const u = new URL(raw);
        pathname = u.pathname + u.search;
      } catch (_) {
        continue;
      }
    } else {
      continue;
    }
    if (pathname) {
      links.add(pathname);
    }
  }
  return Array.from(links);
}

async function run() {
  const siteConfig = require(path.join(ROOT_DIR, 'config', 'site.config'));
  const tempVolumeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'piyade-links-'));

  const fakeEnv = {
    PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot,
    NODE_ENV: 'production',
    PORT: String(TEST_PORT),
    BASE_URL: `http://127.0.0.1:${TEST_PORT}`,
    BOT_API_URL: 'http://127.0.0.1:3197',
    DISCORD_CLIENT_ID: '123456789012345678',
    DISCORD_CLIENT_SECRET: 'fake_discord_secret_for_link_check',
    SESSION_SECRET: 'fake_session_secret_minimum_16_chars',
    API_SECRET: 'fake_api_secret_for_link_check',
    RAILWAY_VOLUME_MOUNT_PATH: tempVolumeDir,
  };

  const serverProc = spawn(process.execPath, [SERVER_PATH], {
    cwd: ROOT_DIR,
    env: fakeEnv,
  });

  const cleanup = () => {
    try {
      serverProc.kill('SIGTERM');
    } catch (_) {}
    try {
      fs.rmSync(tempVolumeDir, { recursive: true, force: true });
    } catch (_) {}
  };

  let stdout = '';
  let stderr = '';

  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`Sunucu açılamadı.\nSTDOUT:\n${stdout}\nSTDERR:\n${stderr}`));
      }, 10000);

      serverProc.stdout.on('data', (chunk) => {
        stdout += chunk.toString();
        if (stdout.includes(`:${TEST_PORT}`)) {
          clearTimeout(timer);
          resolve();
        }
      });

      serverProc.stderr.on('data', (chunk) => {
        stderr += chunk.toString();
      });

      serverProc.on('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`Sunucu erken kapandı (${code}).\nSTDERR:\n${stderr}`));
      });
    });

    // 1) Kaldırılan /etkilesim adresleri 410 Gone + noindex dönmeli
    const removedChecks = ['/etkilesim', '/tr/etkilesim', '/en/etkilesim', '/etkilesim/alt'];
    for (const removedUrl of removedChecks) {
      const res = await httpGet(removedUrl);
      const robotsHeader = String(res.headers['x-robots-tag'] || '').toLowerCase();
      if (res.statusCode !== 410) {
        throw new Error(`${removedUrl} için beklenen HTTP 410, alınan: ${res.statusCode}`);
      }
      if (!robotsHeader.includes('noindex')) {
        throw new Error(`${removedUrl} yanıtında X-Robots-Tag noindex eksik: "${robotsHeader}"`);
      }
    }

    // 2) Herkese açık sayfaların tamamını (TR + EN) tara
    const seedPages = new Set();
    for (const p of siteConfig.PUBLIC_ROUTE_PATHS) {
      seedPages.add(p);
      seedPages.add(p === '/' ? '/en' : `/en${p}`);
    }
    seedPages.add('/giris');

    const discoveredFrom = new Map(); // target -> Set<source>
    const broken = [];

    for (const pagePath of seedPages) {
      const res = await httpGet(pagePath);
      if (res.statusCode >= 400) {
        broken.push({ source: '(seed)', target: pagePath, status: res.statusCode });
        continue;
      }
      const links = extractInternalLinks(res.body);
      for (const link of links) {
        if (!discoveredFrom.has(link)) discoveredFrom.set(link, new Set());
        discoveredFrom.get(link).add(pagePath);
      }
    }

    // 3) Bulunan tüm benzersiz iç bağlantıları doğrula (auth redirect 302 kabul, 404/410/500+ hata)
    const checkedStatus = new Map();
    for (const [target, sources] of discoveredFrom.entries()) {
      // Kaldırılan /etkilesim sayfasına herhangi bir iç bağlantı kalmamalı
      if (/^\/(?:(tr|en)\/)?etkilesim(?:\/|$|\?)/i.test(target)) {
        broken.push({
          source: Array.from(sources).join(', '),
          target,
          status: 'FORBIDDEN_REMOVED_LINK',
        });
        continue;
      }

      if (checkedStatus.has(target)) continue;
      const res = await httpGet(target);
      checkedStatus.set(target, res.statusCode);
      if (res.statusCode === 404 || res.statusCode === 410 || res.statusCode >= 500) {
        broken.push({
          source: Array.from(sources).join(', '),
          target,
          status: res.statusCode,
        });
      }
    }

    if (broken.length > 0) {
      console.error('❌ Kırık veya yasaklı iç bağlantılar bulundu:');
      for (const b of broken) {
        console.error(`  - [${b.status}] ${b.target} (kaynak: ${b.source})`);
      }
      process.exitCode = 1;
    } else {
      console.log(
        `✅ İç bağlantı taraması temiz: ${seedPages.size} sayfa, ${discoveredFrom.size} benzersiz iç bağlantı doğrulandı; /etkilesim 410 Gone doğrulandı.`
      );
    }
  } finally {
    cleanup();
  }
}

run().catch((err) => {
  console.error('❌ [check-internal-links] Hata:', err.message || err);
  process.exit(1);
});
