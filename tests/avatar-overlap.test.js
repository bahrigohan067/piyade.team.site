'use strict';

/**
 * Ortak Avatar Bileşeni & Çakışma Koruması — Gerçek Başsız Chrome (CDP) Testi
 *
 * Test edilen yüzeyler (uzun/kısa adlar, görselsiz, kırık 404 görsel, halkalı/halkasız, 50 satır):
 *  - Kişi seçici (Cüzdan Havale + Oyunlar Düello, kaydırılmamış ve kaydırılmış durum)
 *  - Sohbet rehberi, konuşma listesi, mesaj başı avatarları ve Nebula Profil Kartı
 *  - Bekleyen düello teklifleri, Bildirim listesi, Sıralama (50 satır), Banka kartı
 *  - Sol menü kullanıcı kartı, Profil sayfası ve Yönetim Üye Listesi (50 satır)
 *  - Ayrıca: İflas kartı (3 buton + SSE ile kalkma), "Oyun Ayarlarım" selfLimit.enabled=false gizliliği,
 *    parası kadar bahis + "Hepsi" + kıstırma ipucu + payoutCap satırı tarayıcı doğrulaması!
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const crypto = require('crypto');
const { spawn } = require('child_process');

const ROOT = path.join(__dirname, '..');
const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium-browser',
  '/usr/bin/chromium',
].filter(Boolean);

function findChromeBinary() {
  for (const p of CHROME_CANDIDATES) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve);
      this.ws.addEventListener('error', reject);
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      }
    });
  }
  async send(method, params = {}) {
    await this.ready;
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close() {
    try {
      this.ws.close();
    } catch (_) {}
  }
}

async function launchChrome() {
  const bin = findChromeBinary();
  if (!bin) return null;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'piyade-chrome-av-'));
  const proc = spawn(
    bin,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      '--window-size=1440,900',
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] }
  );

  const wsUrl = await new Promise((resolve, reject) => {
    let stderr = '';
    const timer = setTimeout(() => reject(new Error('Chrome başlatma zaman aşımı')), 15000);
    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
      const m = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    });
    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome erken kapandı (${code})`));
    });
  });

  const debugBase = wsUrl.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*$/, '');
  const targets = await (await fetch(`${debugBase}/json/list`)).json();
  const pageTarget = targets.find((t) => t.type === 'page') || targets[0];
  const cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Network.enable');

  return {
    cdp,
    async evalJs(expr) {
      const res = await cdp.send('Runtime.evaluate', {
        expression: expr,
        awaitPromise: true,
        returnByValue: true,
      });
      if (res.exceptionDetails) {
        throw new Error(`Tarayıcı JS hatası: ${res.exceptionDetails.text || JSON.stringify(res.exceptionDetails)}`);
      }
      return res.result ? res.result.value : undefined;
    },
    async waitFor(condExpr, timeoutMs = 10000) {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        try {
          const ok = await this.evalJs(`Boolean(${condExpr})`);
          if (ok) return true;
        } catch (_) {}
        await sleep(100);
      }
      return false;
    },
    async close() {
      cdp.close();
      try {
        proc.kill('SIGTERM');
      } catch (_) {}
      await sleep(150);
      try {
        fs.rmSync(userDataDir, { recursive: true, force: true });
      } catch (_) {}
    },
  };
}

// 50 zengin sahte üye üretici (uzun/kısa ad, görselsiz, kırık 404 görsel, geçerli görsel)
function buildMockMembers(siteBaseUrl) {
  const validImg = `${siteBaseUrl}/img/brand/icon-192.png`;
  const brokenImg = `${siteBaseUrl}/img/nonexistent-broken-avatar-404.png`;
  const list = [];
  for (let i = 1; i <= 50; i += 1) {
    const id = String(950100000000000000n + BigInt(i));
    let name;
    if (i === 1) name = 'Aslan Komutan';
    else if (i === 2) name = 'Çınar Şahin';
    else if (i === 3) name = 'Kartal (Görselsiz)';
    else if (i === 4) name = 'Bozkurt Kırık Görsel';
    else if (i === 5) name = 'Çok Uzun İsimli Piyade World Topluluk Üyesi Deneme Adı 2026';
    else if (i % 7 === 0) name = `Alperen_${i}`;
    else if (i % 5 === 0) name = `Üye ${i} Uzun İsim Denemesi Topluluk`;
    else name = `Oyuncu ${String(i).padStart(2, '0')}`;

    let avatarUrl = validImg;
    if (i % 4 === 3) avatarUrl = '';
    else if (i % 4 === 0) avatarUrl = brokenImg;

    list.push({
      id,
      acct: `d:${id}`,
      displayName: name,
      username: `oyuncu_${i}`,
      avatarUrl,
      badge: 'discord',
      level: i <= 2 ? 'developer' : 'member',
      registered: true,
    });
  }
  return list;
}

// Ortak tarayıcı içi avatar geometrisi ve çakışma ölçüm fonksiyonu
const AUDIT_EXPRESSION = `(function (rowSelector, headerSelector, scrollContainerSelector) {
  function rect(el) {
    const r = el.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, w: r.width, h: r.height };
  }
  function intersects(a, b, tol) {
    return !(a.right <= b.left + tol || b.right <= a.left + tol || a.bottom <= b.top + tol || b.bottom <= a.top + tol);
  }
  const avatars = Array.from(document.querySelectorAll('[data-ui-avatar="1"]')).filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  });

  const issues = [];
  for (const av of avatars) {
    const ar = rect(av);
    // 1) Kare ve sabit boyut kontrolü
    if (Math.abs(ar.w - ar.h) > 1.5) {
      issues.push({ kind: 'NON_SQUARE', w: ar.w, h: ar.h, cls: av.className });
    }
    const img = av.querySelector('.ui-avatar-img');
    const fb = av.querySelector('.ui-avatar-fallback');
    const imgVis = img && !img.hidden && getComputedStyle(img).display !== 'none';
    const fbVis = fb && !fb.hidden && getComputedStyle(fb).display !== 'none';
    // 2) Hem img hem fallback aynı anda görünür OLAMAZ
    if (imgVis && fbVis) {
      issues.push({ kind: 'DUAL_IMG_AND_FALLBACK', cls: av.className });
    }
    // 3) Kırık img yedeğe düşmüş olmalı
    if (img && img.complete && img.naturalWidth === 0 && imgVis) {
      issues.push({ kind: 'BROKEN_IMG_STILL_VISIBLE', src: img.src });
    }
    // 4) Çocuk öğe avatar kapsayıcısından taşmamalı
    const child = imgVis ? img : (fbVis ? fb : null);
    if (child) {
      const cr = rect(child);
      if (cr.top < ar.top - 1.5 || cr.bottom > ar.bottom + 1.5 || cr.left < ar.left - 1.5 || cr.right > ar.right + 1.5) {
        issues.push({ kind: 'CHILD_OVERFLOW', ar, cr });
      }
    }
  }

  // 5) Kardeş satırlar arası avatar çakışması
  if (rowSelector) {
    const rows = Array.from(document.querySelectorAll(rowSelector)).filter((el) => el.getBoundingClientRect().height > 0);
    const rowBoxes = rows.map((row) => ({
      row,
      rr: rect(row),
      avs: Array.from(row.querySelectorAll('[data-ui-avatar="1"]')).map((a) => rect(a)),
    }));
    for (let i = 0; i < rowBoxes.length; i += 1) {
      for (const ar of rowBoxes[i].avs) {
        // Kendi satırından dikey taşma yok
        if (ar.top < rowBoxes[i].rr.top - 1.5 || ar.bottom > rowBoxes[i].rr.bottom + 1.5) {
          issues.push({ kind: 'AVATAR_EXCEEDS_OWN_ROW', rowIdx: i, ar, rr: rowBoxes[i].rr });
        }
        // Bir sonraki kardeş satırla kesişme yok
        if (i + 1 < rowBoxes.length && intersects(ar, rowBoxes[i + 1].rr, 1.0)) {
          issues.push({ kind: 'AVATAR_HITS_SIBLING_ROW', rowIdx: i, ar, nextRr: rowBoxes[i + 1].rr });
        }
      }
    }
  }

  // 6) Grup başlıkları kontrolü
  if (headerSelector) {
    const scroller = scrollContainerSelector ? document.querySelector(scrollContainerSelector) : null;
    const isScrolled = scroller ? scroller.scrollTop > 2 : false;
    const headers = Array.from(document.querySelectorAll(headerSelector)).filter((el) => el.getBoundingClientRect().height > 0);
    for (const h of headers) {
      const hs = getComputedStyle(h);
      const hr = rect(h);
      const zIdx = parseInt(hs.zIndex, 10) || 0;
      if (hs.position !== 'sticky') {
        issues.push({ kind: 'HEADER_NOT_STICKY', text: h.textContent.trim(), pos: hs.position });
      }
      if (zIdx < 2) {
        issues.push({ kind: 'HEADER_LOW_ZINDEX', text: h.textContent.trim(), zIdx });
      }
      if (hs.backgroundColor === 'rgba(0, 0, 0, 0)' || hs.backgroundColor === 'transparent') {
        issues.push({ kind: 'HEADER_TRANSPARENT_BG', text: h.textContent.trim() });
      }
      if (!isScrolled && rowSelector) {
        const rows = Array.from(document.querySelectorAll(rowSelector));
        for (const r of rows) {
          for (const av of r.querySelectorAll('[data-ui-avatar="1"]')) {
            const ar = rect(av);
            if (ar.w > 0 && intersects(ar, hr, 1.0)) {
              issues.push({ kind: 'UNSCROLLED_AVATAR_HITS_HEADER', header: h.textContent.trim(), ar, hr });
            }
          }
        }
      }
    }
  }

  return { avatarCount: avatars.length, issueCount: issues.length, issues: issues.slice(0, 10) };
})`;

test('Başsız Chrome: Tüm yüzeylerde 0 avatar çakışması + İflas kartı & Parası kadar bahis canlı doğrulaması', async (t) => {
  const chromeBin = findChromeBinary();
  if (!chromeBin) {
    t.skip('Başsız Chrome ikilisi bu ortamda bulunamadı.');
    return;
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'piyade-av-test-'));
  const SELF_ID = '940100000000000001';
  const SELF_ACCT = `d:${SELF_ID}`;
  const SECRET = 'avatar-test-secret-32-chars-min!!';
  const SESS_SECRET = 'avatar-sess-secret-32-chars-min!!';

  // Dinamik test durumu (bot tarafı simülasyonu)
  let mockMembers = [];
  const botState = {
    wallet: 1812,
    bankrupt: false,
    selfLimitEnabled: true,
    selfLimitAmount: null,
    sseClients: new Set(),
  };

  // Sahte Bot API sunucusu (sıfır dış bağımlılık)
  const botSrv = http.createServer((req, res) => {
    const parsed = new URL(req.url, 'http://127.0.0.1');
    const p = parsed.pathname;
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      let body = null;
      try {
        body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null;
      } catch (_) {}

      const json = (obj, code = 200) => {
        res.writeHead(code, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(obj));
      };

      if (p === '/api/health') return json({ ok: true });
      if (p === '/api/capabilities') return json({ ok: true, features: ['games', 'economy', 'site-applications'] });
      if (p === '/api/stats') return json({ ok: true, totalMembers: 51, onlineMembers: 12, registeredMembers: 51 });
      if (p === `/api/members/${SELF_ID}`) {
        return json({
          ok: true,
          member: {
            discord: {
              id: SELF_ID,
              username: 'piyadekaptan',
              displayName: 'PiyadeKaptan',
              avatarUrl: mockMembers[0]?.avatarUrl || '',
              level: 'developer',
              inGuild: true,
              registered: true,
            },
            registration: {
              registered: true,
              name: 'PiyadeKaptan',
              games: [{ id: 'roblox', label: 'Roblox', emoji: '🧱', username: 'PiyadeKaptanRBX' }],
            },
            warnings: { totalPoints: 0, activeWarnings: 0, history: [] },
          },
        });
      }
      if (p === '/api/members' || p === '/api/admin/members') {
        return json({
          ok: true,
          members: mockMembers.map((m) => ({
            id: m.id,
            username: m.username,
            displayName: m.displayName,
            avatarUrl: m.avatarUrl,
            level: m.level,
            registration: { registered: true, name: m.displayName, games: [] },
            warnings: { totalPoints: 0 },
          })),
          total: mockMembers.length,
        });
      }
      if (p === '/api/directory') {
        return json({
          ok: true,
          items: mockMembers.map((m) => ({
            id: m.id,
            username: m.username,
            displayName: m.displayName,
            avatarUrl: m.avatarUrl || null,
            level: m.level,
            registered: true,
          })),
          total: mockMembers.length,
          hasMore: false,
          nextCursor: null,
        });
      }
      if (p === '/api/directory/lookup') {
        const wanted = new Set(Array.isArray(body?.ids) ? body.ids.map(String) : []);
        return json({
          ok: true,
          items: mockMembers
            .filter((m) => wanted.has(m.id))
            .map((m) => ({
              id: m.id,
              username: m.username,
              displayName: m.displayName,
              avatarUrl: m.avatarUrl || null,
              level: m.level,
              registered: true,
              games: [{ id: 'roblox', label: 'Roblox', emoji: '🧱', username: `RBX_${m.username}` }],
            })),
        });
      }
      if (p === '/api/economy/stream') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        });
        res.write('event: hello\ndata: {"ok":true}\n\n');
        botState.sseClients.add(res);
        req.on('close', () => botState.sseClients.delete(res));
        return;
      }
      if (p === '/api/economy/me') {
        const bankrupt = botState.bankrupt || botState.wallet < 10;
        return json({
          ok: true,
          acct: SELF_ACCT,
          wallet: botState.wallet,
          netWorth: botState.wallet + 993,
          portfolioValue: 993,
          bankrupt,
          minBet: 10,
          equityStartOfDay: botState.wallet + 993,
          pnl: { today: 0, todayPct: null, week: 120, weekPct: 4.5, total: 500, totalPct: 20, dailySeries: [] },
          daily: { claimedToday: false, streak: 3, nextAt: null },
          help: { eligible: bankrupt, amount: 500, cooldownRemainingMs: 0 },
          selfLimit: {
            enabled: botState.selfLimitEnabled,
            amount: botState.selfLimitAmount,
            usedToday: 0,
            remainingBudget: botState.selfLimitAmount,
            limitReached: false,
          },
          privacyHidden: false,
        });
      }
      if (p === '/api/economy/markets') {
        return json({
          ok: true,
          items: [
            { code: 'PYD', name: 'Piyade Holding', sector: 'tech', tier: 'bluechip', priceMilli: 125000, change24hPct: 3.4, volume24h: 12000, spark: [120, 122, 125] },
          ],
          mood: { index: 58, label: 'Dengeli' },
        });
      }
      if (p === '/api/economy/portfolio') return json({ ok: true, walletPi: botState.wallet, portfolioValuePi: 993, positions: [] });
      if (p === '/api/economy/orders') return json({ ok: true, items: [] });
      if (p === '/api/economy/news') return json({ ok: true, items: [] });
      if (p === '/api/economy/facts/random') return json({ ok: true, fact: { id: 'f1', text: 'Pi_COİN sanaldır.' } });
      if (p === '/api/economy/equity') return json({ ok: true, points: [] });
      if (p === '/api/economy/history') return json({ ok: true, items: [], nextCursor: null });
      if (p === '/api/economy/directory') {
        return json({
          ok: true,
          items: mockMembers.map((m) => ({
            acct: m.acct,
            displayName: m.displayName,
            avatarUrl: m.avatarUrl || null,
            badge: 'discord',
          })),
        });
      }
      if (p === '/api/economy/directory/lookup') {
        const wanted = new Set(Array.isArray(body?.accts) ? body.accts : []);
        return json({
          ok: true,
          items: mockMembers
            .filter((m) => wanted.has(m.acct))
            .map((m) => ({ acct: m.acct, displayName: m.displayName, avatarUrl: m.avatarUrl || null, badge: 'discord' })),
        });
      }
      if (p === '/api/economy/leaderboard') {
        const rows = mockMembers.map((m, idx) => ({
          rank: idx + 1,
          acct: idx === 5 ? null : m.acct,
          label: idx === 5 ? 'Anonim #6' : m.displayName,
          anonymous: idx === 5,
          netWorth: 50000 - idx * 750,
          isStaff: idx === 0,
        }));
        return json({ ok: true, items: rows });
      }
      if (p === '/api/economy/duels') {
        return json({
          ok: true,
          items: [
            {
              duelId: 'duel_1',
              status: 'pending',
              challengerAcct: mockMembers[0].acct,
              challengerName: mockMembers[0].displayName,
              opponentAcct: SELF_ACCT,
              opponentName: 'PiyadeKaptan',
              betAmount: 100,
              createdAt: Date.now() - 60000,
            },
            {
              duelId: 'duel_2',
              status: 'pending',
              challengerAcct: mockMembers[3].acct, // kırık görsel!
              challengerName: mockMembers[3].displayName,
              opponentAcct: SELF_ACCT,
              opponentName: 'PiyadeKaptan',
              betAmount: 250,
              createdAt: Date.now() - 120000,
            },
            {
              duelId: 'duel_3',
              status: 'pending',
              challengerAcct: SELF_ACCT,
              challengerName: 'PiyadeKaptan',
              opponentAcct: mockMembers[2].acct, // görselsiz!
              opponentName: mockMembers[2].displayName,
              betAmount: 50,
              createdAt: Date.now() - 180000,
            },
          ],
        });
      }
      if (p === '/api/economy/lottery' || p === '/api/economy/lottery/me') {
        return json({ ok: true, pool: 500, ticketPrice: 100, participantsCount: 2, totalTickets: 5, myTickets: [], recentDraws: [] });
      }
      if (p === '/api/economy/games') {
        const bankrupt = botState.bankrupt || botState.wallet < 10;
        const baseGame = { betRule: 'balance', minBet: 10, payoutCap: 5000000, targetRtp: 95 };
        return json({
          ok: true,
          general: { betRule: 'balance', minBet: 10, payoutCap: 5000000 },
          payoutCap: 5000000,
          minBet: 10,
          bankrupt,
          selfLimit: { enabled: botState.selfLimitEnabled, amount: botState.selfLimitAmount, usedToday: 0, remainingBudget: botState.selfLimitAmount, limitReached: false },
          canPlay: { allowed: !bankrupt, reason: bankrupt ? 'BANKRUPT' : null, roleMissing: false },
          activeSessions: [],
          games: [
            { id: 'yazitura', enabled: true, emoji: '🪙', name: 'Yazı-Tura', ...baseGame },
            { id: 'slot', enabled: true, emoji: '🎰', name: 'Piyade Slot', ...baseGame, targetRtp: 93 },
            { id: 'blackjack', enabled: true, emoji: '🃏', name: 'Blackjack', ...baseGame },
            { id: 'roket', enabled: true, emoji: '🚀', name: 'Taç Roketi', ...baseGame },
            { id: 'mayin', enabled: true, emoji: '💣', name: 'Mayın', ...baseGame },
            { id: 'cark', enabled: true, emoji: '🎡', name: 'Taç Çarkı', ...baseGame, targetRtp: 92, freeDailyAvailable: true, layout: Array.from({ length: 48 }, (_, i) => ({ index: i, mult: i % 2 === 0 ? 0 : 1.5 })) },
            { id: 'piyango', enabled: true, emoji: '🎟️', name: 'Haftalık Piyango', minBet: 100, ticketPrice: 100, payoutCap: 5000000, targetRtp: 85 },
            { id: 'duello', enabled: true, emoji: '⚔️', name: 'Düello', ...baseGame },
            { id: 'kazikazan', enabled: true, emoji: '🎫', name: 'Piyade Kazı Kazan', minBet: 25, prices: [25, 50, 100, 250], payoutCap: 100000, targetRtp: 91 },
          ],
        });
      }
      if (p === '/api/economy/daily' && req.method === 'POST') {
        botState.wallet += 1000;
        botState.bankrupt = false;
        return json({ ok: true, amount: 1000, totalReward: 1000, wallet: botState.wallet });
      }
      if (p === '/api/economy/settings' && req.method === 'POST') {
        botState.selfLimitAmount = body?.removeLimit ? null : (body?.limit ? Number(body.limit) : botState.selfLimitAmount);
        return json({
          ok: true,
          selfLimit: { enabled: botState.selfLimitEnabled, amount: botState.selfLimitAmount, usedToday: 0, remainingBudget: botState.selfLimitAmount, limitReached: false },
        });
      }

      json({ ok: true });
    });
  });

  await new Promise((r) => botSrv.listen(0, '127.0.0.1', r));
  const botPort = botSrv.address().port;

  // Site ortamını ayarla ve gerçek Express uygulamasını ayağa kaldır
  const envBackup = {};
  const setEnv = (k, v) => {
    envBackup[k] = process.env[k];
    process.env[k] = v;
  };
  setEnv('NODE_ENV', 'test');
  setEnv('BOT_API_URL', `http://127.0.0.1:${botPort}`);
  setEnv('API_SECRET', SECRET);
  setEnv('SESSION_SECRET', SESS_SECRET);
  setEnv('DISCORD_CLIENT_ID', '111111111111111111');
  setEnv('DISCORD_CLIENT_SECRET', 'test-client-secret');
  setEnv('ECONOMY_ENABLED', 'true');
  setEnv('CHAT_ENABLED', 'true');
  setEnv('CHAT_GOOGLE_MEMBERS_ENABLED', 'true');
  setEnv('RAILWAY_VOLUME_MOUNT_PATH', path.join(tmpDir, 'vol'));
  setEnv('BASE_URL', 'http://127.0.0.1:0');

  // Önbellekteki modülleri temizleyip taze site uygulamasını yükle
  const reloadIds = [
    '../config/app.config',
    '../config/economy.config',
    '../services/economyProxy',
    '../services/economyTermsStore',
    '../services/economySseBridge',
    '../services/chatStore',
    '../services/memberStore',
    '../services/botApiClient',
    '../services/sessionStore',
    '../routes/economy',
    '../routes/chat',
    '../routes/admin',
    '../routes/public',
    '../server',
  ];
  for (const rel of reloadIds) {
    try {
      delete require.cache[require.resolve(rel)];
    } catch (_) {}
  }

  const appConfig = require('../config/app.config');
  appConfig.BOT_API_URL = `http://127.0.0.1:${botPort}`;
  appConfig.API_SECRET = SECRET;

  const { MemberStore, setDefaultMemberStore } = require('../services/memberStore');
  const ms = new MemberStore({ baseDir: path.join(tmpDir, 'members'), silentWarning: true });
  setDefaultMemberStore(ms);

  const { ChatStore, setDefaultChatStore, makeConvId } = require('../services/chatStore');
  const chatStore = new ChatStore({ baseDir: path.join(tmpDir, 'chat') });
  setDefaultChatStore(chatStore);

  const { createServerApp } = require('../server');
  const { getEconomyTermsStore } = require('../services/economyTermsStore');
  const { getEconomySseBridge } = require('../services/economySseBridge');
  const chatSseHub = require('../services/chatSseHub');

  const app = createServerApp();
  const sessionStore = app.locals.sessionStore;
  const webSrv = http.createServer(app);
  await new Promise((r) => webSrv.listen(0, '127.0.0.1', r));
  const webPort = webSrv.address().port;
  const siteBase = `http://127.0.0.1:${webPort}`;
  mockMembers = buildMockMembers(siteBase);

  // Aktif Google üyeleri ekle (kişi seçicide "Site Üyesi" rozeti de test edilsin)
  ms.createMember({
    googleSub: 'g_av_1',
    email: 'hidden1@example.com',
    name: 'Hidden Google 1',
    displayName: 'Özgür Site',
    status: 'active',
    robloxAvatarUrl: mockMembers[0].avatarUrl,
  });
  ms.createMember({
    googleSub: 'g_av_2',
    email: 'hidden2@example.com',
    name: 'Hidden Google 2',
    displayName: 'Zeynep Site Görselsiz',
    status: 'active',
  });

  // İlk kullanım kurallarını kabul et + Sohbet onayı ve 6 konuşma + mesaj ekle
  getEconomyTermsStore().recordAcceptance(SELF_ACCT);
  chatStore.recordConsent(SELF_ID);
  for (let i = 0; i < 6; i += 1) {
    const other = mockMembers[i];
    const convId = makeConvId(SELF_ID, other.id);
    chatStore.appendMessage(convId, { from: other.id, text: `Merhaba test mesajı #${i + 1}` });
    chatStore.appendMessage(convId, { from: SELF_ID, text: `Selam yanıt #${i + 1}` });
  }

  // Oturum çerezi oluştur (imzalı piyade.sid)
  const sid = 'avtest-' + crypto.randomBytes(8).toString('hex');
  await new Promise((resolve, reject) => {
    sessionStore.set(
      sid,
      {
        cookie: { originalMaxAge: 86400000, httpOnly: true, path: '/' },
        csrfToken: 'csrf-av-test-123',
        identity: { kind: 'discord', discordId: SELF_ID },
        user: {
          id: SELF_ID,
          kind: 'discord',
          provider: 'discord',
          username: 'piyadekaptan',
          displayName: 'PiyadeKaptan',
          avatarUrl: mockMembers[0].avatarUrl,
          level: 'developer',
          inGuild: true,
          registered: true,
          rolesSyncedAt: Date.now(),
        },
      },
      (err) => (err ? reject(err) : resolve())
    );
  });
  const sig = crypto.createHmac('sha256', SESS_SECRET).update(sid).digest('base64').replace(/=+$/, '');
  const cookieVal = `s:${sid}.${sig}`;

  const chrome = await launchChrome();
  assert.ok(chrome, 'Chrome başlatılamadı');

  try {
    await chrome.cdp.send('Network.setCookie', {
      name: 'piyade.sid',
      value: encodeURIComponent(cookieVal),
      domain: '127.0.0.1',
      path: '/',
    });

    // =========================================================================
    // A) BORSA PANELİ (1440x900): KİŞİ SEÇİCİ (HAVALE & DÜELLO), SIRALAMA, BANKA KARTI, BİLDİRİM, OYUNLAR
    // =========================================================================
    await chrome.cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await chrome.cdp.send('Page.navigate', { url: `${siteBase}/borsa#cuzdan` });
    await chrome.waitFor(`document.querySelector('#ecoTransferPeoplePicker .ui-pp-input') && document.getElementById('ecoWalletBalanceVal')?.textContent?.trim() !== '—'`, 12000);

    // Kişi seçiciye 5 son kullanılan ekle ve aç (Havale)
    const ppTransferAudit = await chrome.evalJs(`(async () => {
      const recents = ${JSON.stringify(mockMembers.slice(0, 5).map((m) => ({ acct: m.acct, displayName: m.displayName, avatarUrl: m.avatarUrl || null, badge: 'discord' })))};
      localStorage.setItem('piyade_eco_recent_people_v1:${SELF_ACCT}', JSON.stringify(recents));
      const inp = document.querySelector('#ecoTransferPeoplePicker .ui-pp-input');
      inp.click(); inp.focus(); inp.dispatchEvent(new FocusEvent('focus', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 700));
      const unscrolled = (${AUDIT_EXPRESSION})('.ui-pp-row', '.ui-pp-group-title', '.ui-pp-dropdown');
      // Aşağı kaydırıp yapışkan başlık altında da ölç
      const dd = document.querySelector('#ecoTransferPeoplePicker .ui-pp-dropdown');
      dd.scrollTop = 180;
      await new Promise((r) => setTimeout(r, 200));
      const scrolled = (${AUDIT_EXPRESSION})('.ui-pp-row', '.ui-pp-group-title', '.ui-pp-dropdown');
      return { unscrolled, scrolled, rowCount: dd.querySelectorAll('.ui-pp-row').length };
    })()`);
    assert.ok(ppTransferAudit.rowCount >= 25, `Kişi seçici en az 25 satır göstermeli (${ppTransferAudit.rowCount})`);
    assert.equal(ppTransferAudit.unscrolled.issueCount, 0, `Havale Kişi Seçici çakışma: ${JSON.stringify(ppTransferAudit.unscrolled.issues)}`);
    assert.equal(ppTransferAudit.scrolled.issueCount, 0, `Havale Kişi Seçici (kaydırılmış) çakışma: ${JSON.stringify(ppTransferAudit.scrolled.issues)}`);

    // Banka kartı + Sol menü kullanıcı kartı avatarı
    const bankSidebarAudit = await chrome.evalJs(`(${AUDIT_EXPRESSION})('.eco-bank-holder-row, .sidebar-user-card', null, null)`);
    assert.ok(bankSidebarAudit.avatarCount >= 2, 'Banka kartı ve sol menü avatarları bulunmalı');
    assert.equal(bankSidebarAudit.issueCount, 0, `Banka/Sol menü avatar sorunu: ${JSON.stringify(bankSidebarAudit.issues)}`);

    // Bildirim paneli aç ve ölç
    const notifAudit = await chrome.evalJs(`(async () => {
      document.getElementById('ecoNotifBellBtn')?.click();
      await new Promise((r) => setTimeout(r, 500));
      const res = (${AUDIT_EXPRESSION})('.eco-notif-item', null, '#ecoNotifList');
      document.getElementById('ecoNotifBellBtn')?.click();
      return res;
    })()`);
    assert.equal(notifAudit.issueCount, 0, `Bildirim listesi avatar sorunu: ${JSON.stringify(notifAudit.issues)}`);

    // Sıralama sekmesi (20+ satır!)
    const lbAudit = await chrome.evalJs(`(async () => {
      document.querySelector('[data-eco-tab="siralama"]')?.click();
      await new Promise((r) => setTimeout(r, 700));
      return (${AUDIT_EXPRESSION})('#ecoLeaderboardWrap tbody tr', null, null);
    })()`);
    assert.ok(lbAudit.avatarCount >= 20, `Sıralama üye avatarları çizilmeli (${lbAudit.avatarCount})`);
    assert.equal(lbAudit.issueCount, 0, `Sıralama avatar sorunu: ${JSON.stringify(lbAudit.issues)}`);

    // Oyunlar sekmesi: Parası kadar bahis, Hepsi, kıstırma ipucu, payoutCap, Düello kişi seçici + Bekleyen teklifler
    const gamesNormalCheck = await chrome.evalJs(`(async () => {
      document.querySelector('[data-eco-tab="oyunlar"]')?.click();
      await new Promise((r) => setTimeout(r, 700));
      const settingsWrap = document.getElementById('ecoGameSettingsCollapse');
      const settingsVisible = settingsWrap && !settingsWrap.hidden;
      const settingsClosedByDefault = settingsWrap && !settingsWrap.classList.contains('is-open');
      const bankruptChipHidden = document.getElementById('ecoGamesBankruptChip')?.hidden === true;

      // Yazı-Tura aç: Bakiyen: 1.812 Pi, max=1812, Hepsi=1812, kıstırma ipucu, payoutCap satırı, "Üst sınır" YOK
      document.querySelector('[data-game-open="yazitura"]')?.click();
      await new Promise((r) => setTimeout(r, 400));
      const stageText = document.getElementById('ecoGameStageBody')?.textContent || '';
      const betInp = document.getElementById('ecoGameBetInput');
      const maxAttr = Number(betInp?.getAttribute('max'));
      // "Hepsi" çipine tıkla -> 1812 olmalı
      const allChip = document.querySelector('[data-bet-pct="100"]');
      allChip?.click();
      const afterAll = Number(betInp?.value);
      // Bakiyeyi aşan değer gir -> 1812'ye kıstırılır ve "Bakiyen bu kadar" ipucu görünür
      betInp.value = '99999';
      betInp.dispatchEvent(new Event('input', { bubbles: true }));
      const afterClamp = Number(betInp?.value);
      const hintVisible = document.getElementById('ecoBetBalanceHint')?.hidden === false;
      const payoutNotePresent = Boolean(document.querySelector('.eco-payout-cap-note'));

      // Düello aç: Kişi seçici + bekleyen teklifler avatar çakışmasız
      document.querySelector('[data-game-open="duello"]')?.click();
      await new Promise((r) => setTimeout(r, 500));
      const duelOffersAudit = (${AUDIT_EXPRESSION})('.eco-duel-offer-row', null, null);
      const duelInp = document.querySelector('#ecoDuelPeoplePickerHost .ui-pp-input');
      duelInp.click(); duelInp.focus(); duelInp.dispatchEvent(new FocusEvent('focus', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 500));
      const duelPickerAudit = (${AUDIT_EXPRESSION})('#ecoDuelPeoplePickerHost .ui-pp-row', '#ecoDuelPeoplePickerHost .ui-pp-group-title', '#ecoDuelPeoplePickerHost .ui-pp-dropdown');

      return {
        settingsVisible,
        settingsClosedByDefault,
        bankruptChipHidden,
        hasUpperCapText: stageText.includes('Üst sınır'),
        maxAttr,
        afterAll,
        afterClamp,
        hintVisible,
        payoutNotePresent,
        duelOffersAudit,
        duelPickerAudit,
      };
    })()`);

    assert.equal(gamesNormalCheck.settingsVisible, true, 'selfLimit.enabled=true iken Oyun Ayarlarım görünmeli');
    assert.equal(gamesNormalCheck.settingsClosedByDefault, true, 'Oyun Ayarlarım varsayılan kapalı gelmeli');
    assert.equal(gamesNormalCheck.bankruptChipHidden, true, 'Bakiye yeterliyken İflas çipi gizli olmalı');
    assert.equal(gamesNormalCheck.hasUpperCapText, false, '"Üst sınır" yazısı görünmemeli');
    assert.equal(gamesNormalCheck.maxAttr, 1812, 'Bahis kutusu max değeri cüzdan bakiyesi olmalı');
    assert.equal(gamesNormalCheck.afterAll, 1812, '"Hepsi" çipi tüm bakiyeyi koymalı');
    assert.equal(gamesNormalCheck.afterClamp, 1812, 'Bakiyeyi aşan bahis cüzdana kıstırılmalı');
    assert.equal(gamesNormalCheck.hintVisible, true, 'Kıstırmada "Bakiyen bu kadar" ipucu görünmeli');
    assert.equal(gamesNormalCheck.payoutNotePresent, true, 'payoutCap satırı görünmeli');
    assert.equal(gamesNormalCheck.duelOffersAudit.issueCount, 0, `Bekleyen düellolar avatar sorunu: ${JSON.stringify(gamesNormalCheck.duelOffersAudit.issues)}`);
    assert.equal(gamesNormalCheck.duelPickerAudit.issueCount, 0, `Düello Kişi Seçici avatar sorunu: ${JSON.stringify(gamesNormalCheck.duelPickerAudit.issues)}`);

    // İFLAS DURUMU + selfLimit.enabled=false GİZLİLİĞİ + SSE İLE OTOMATİK KALKMA
    botState.wallet = 5;
    botState.bankrupt = true;
    botState.selfLimitEnabled = false;
    await chrome.cdp.send('Page.reload', { ignoreCache: true });
    await chrome.waitFor(`document.querySelector('[data-game-open="yazitura"]') && document.getElementById('ecoGamesBankruptChip')?.hidden === false`, 12000);

    const bankruptCheck = await chrome.evalJs(`(async () => {
      const settingsHidden = document.getElementById('ecoGameSettingsCollapse')?.hidden === true;
      const chipVisible = document.getElementById('ecoGamesBankruptChip')?.hidden === false;
      const anyDimmedCard = Array.from(document.querySelectorAll('.eco-game-card')).some((c) => {
        return c.classList.contains('is-locked') || parseFloat(getComputedStyle(c).opacity) < 0.95;
      });
      document.querySelector('[data-game-open="yazitura"]')?.click();
      await new Promise((r) => setTimeout(r, 350));
      const card = document.getElementById('ecoBankruptCard');
      const btns = ['#ecoBankruptDailyBtn', '#ecoBankruptHelpBtn', '#ecoBankruptPortfolioBtn'].filter((s) => Boolean(document.querySelector(s)));
      return { settingsHidden, chipVisible, anyDimmedCard, hasBankruptCard: Boolean(card), btns };
    })()`);
    assert.equal(bankruptCheck.settingsHidden, true, 'selfLimit.enabled=false iken Oyun Ayarlarım HİÇ görünmemeli');
    assert.equal(bankruptCheck.chipVisible, true, 'İflas durumunda Oyunlar başlığında İflas çipi görünmeli');
    assert.equal(bankruptCheck.anyDimmedCard, false, 'İflas durumunda oyun kartları SOLUKLAŞMAMALI');
    assert.equal(bankruptCheck.hasBankruptCard, true, 'İflas durumunda masa içinde İflas Kartı açılmalı');
    assert.equal(bankruptCheck.btns.length, 3, 'İflas kartında 3 kurtarma düğmesi olmalı');

    // Günlük maaş al -> bakiye 1005 Pi olur -> İflas kartı ve çipi kendiliğinden kalkar!
    await chrome.evalJs(`document.getElementById('ecoBankruptDailyBtn')?.click()`);
    await chrome.waitFor(`Boolean(document.getElementById('ecoGameBetInput')) && document.getElementById('ecoGamesBankruptChip')?.hidden === true`, 10000);
    const recoveredCheck = await chrome.evalJs(`({
      hasBankruptCard: Boolean(document.getElementById('ecoBankruptCard')),
      hasBetInput: Boolean(document.getElementById('ecoGameBetInput')),
      chipHidden: document.getElementById('ecoGamesBankruptChip')?.hidden === true,
    })`);
    assert.equal(recoveredCheck.hasBankruptCard, false, 'Bakiye yetince İflas kartı kalkmalı');
    assert.equal(recoveredCheck.hasBetInput, true, 'Bakiye yetince normal bahis kutusu açılmalı');
    assert.equal(recoveredCheck.chipHidden, true, 'Bakiye yetince İflas çipi gizlenmeli');

    // =========================================================================
    // B) SOHBET: REHBER, KONUŞMA LİSTESİ, MESAJLAR VE NEBULA PROFİL KARTI
    // =========================================================================
    await chrome.cdp.send('Page.navigate', { url: `${siteBase}/sohbet` });
    await chrome.waitFor(`document.querySelector('#chatConversationsList .chat-conv-item')`, 12000);

    const chatAudit = await chrome.evalJs(`(async () => {
      const convAudit = (${AUDIT_EXPRESSION})('.chat-conv-item', '.chat-list-section-title', '.chat-sidebar-scroll');
      // İlk DM'i aç -> mesaj başı avatarları + başlık avatarı
      const firstDm = document.querySelector('#chatConversationsList .chat-conv-item');
      firstDm?.click();
      await new Promise((r) => setTimeout(r, 600));
      const threadAudit = (${AUDIT_EXPRESSION})('.chat-msg-row', null, null);
      // Rehber aramasını aç (50 üye!)
      const searchInp = document.getElementById('chatSearchInput');
      if (searchInp) {
        searchInp.value = 'Oyuncu';
        searchInp.dispatchEvent(new Event('input', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 600));
      }
      const dirAudit = (${AUDIT_EXPRESSION})('#chatDirectoryList .chat-conv-item', '.chat-list-section-title', '.chat-sidebar-scroll');
      // Nebula Profil Kartını aç (avatar butonuna tıkla)
      document.querySelector('.chat-thread-header .chat-avatar-btn, #chatHeaderAvatarSlot button')?.click();
      await new Promise((r) => setTimeout(r, 500));
      const nebulaAudit = (${AUDIT_EXPRESSION})(null, null, null);
      return { convAudit, threadAudit, dirAudit, nebulaAudit };
    })()`);
    assert.equal(chatAudit.convAudit.issueCount, 0, `Sohbet konuşma listesi avatar sorunu: ${JSON.stringify(chatAudit.convAudit.issues)}`);
    assert.equal(chatAudit.threadAudit.issueCount, 0, `Sohbet mesaj başı avatar sorunu: ${JSON.stringify(chatAudit.threadAudit.issues)}`);
    assert.equal(chatAudit.dirAudit.issueCount, 0, `Sohbet rehberi avatar sorunu: ${JSON.stringify(chatAudit.dirAudit.issues)}`);
    assert.equal(chatAudit.nebulaAudit.issueCount, 0, `Nebula profil kartı avatar sorunu: ${JSON.stringify(chatAudit.nebulaAudit.issues)}`);

    // =========================================================================
    // C) PROFİL VE YÖNETİM ÜYE LİSTESİ (50 SATIR)
    // =========================================================================
    await chrome.cdp.send('Page.navigate', { url: `${siteBase}/profil` });
    await chrome.waitFor(`document.querySelectorAll('[data-ui-avatar="1"]').length >= 2`, 10000);
    const profAudit = await chrome.evalJs(`(${AUDIT_EXPRESSION})(null, null, null)`);
    assert.ok(profAudit.avatarCount >= 2, 'Profil hero + sol menü avatarı bulunmalı');
    assert.equal(profAudit.issueCount, 0, `Profil sayfası avatar sorunu: ${JSON.stringify(profAudit.issues)}`);

    await chrome.cdp.send('Page.navigate', { url: `${siteBase}/yonetim/uyeler` });
    await chrome.waitFor(`document.querySelectorAll('table tbody tr [data-ui-avatar="1"]').length >= 50`, 10000);
    const adminAudit = await chrome.evalJs(`(${AUDIT_EXPRESSION})('table tbody tr', null, null)`);
    assert.ok(adminAudit.avatarCount >= 50, `Yönetim üye listesi 50 avatar göstermeli (${adminAudit.avatarCount})`);
    assert.equal(adminAudit.issueCount, 0, `Yönetim üye listesi avatar sorunu: ${JSON.stringify(adminAudit.issues)}`);

    // =========================================================================
    // D) MOBİL (390x844): KİŞİ SEÇİCİ & YATAY TAŞMA KONTROLÜ
    // =========================================================================
    await chrome.cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await chrome.cdp.send('Page.navigate', { url: `${siteBase}/borsa#cuzdan` });
    await chrome.waitFor(`document.querySelector('#ecoTransferPeoplePicker .ui-pp-input')`, 10000);
    const mobAudit = await chrome.evalJs(`(async () => {
      const inp = document.querySelector('#ecoTransferPeoplePicker .ui-pp-input');
      inp?.click(); inp?.focus(); inp?.dispatchEvent(new FocusEvent('focus', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 600));
      const pp = (${AUDIT_EXPRESSION})('.ui-pp-row', '.ui-pp-group-title', '.ui-pp-dropdown');
      const overflowX = document.documentElement.scrollWidth - window.innerWidth;
      return { pp, overflowX };
    })()`);
    assert.equal(mobAudit.pp.issueCount, 0, `Mobil 390 Kişi Seçici avatar sorunu: ${JSON.stringify(mobAudit.pp.issues)}`);
    assert.ok(mobAudit.overflowX <= 2, `Mobil 390 yatay taşma olmamalı (${mobAudit.overflowX}px)`);
  } finally {
    await chrome.close();
    try {
      chatSseHub.closeAll();
    } catch (_) {}
    try {
      getEconomySseBridge().stop();
    } catch (_) {}
    for (const res of botState.sseClients) {
      try {
        res.end();
      } catch (_) {}
    }
    webSrv.closeAllConnections?.();
    botSrv.closeAllConnections?.();
    await new Promise((r) => webSrv.close(r));
    await new Promise((r) => botSrv.close(r));
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch (_) {}
    for (const [k, v] of Object.entries(envBackup)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});
