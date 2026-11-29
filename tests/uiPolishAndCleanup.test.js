const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const express = require('express');
const session = require('express-session');

const ROOT = path.resolve(__dirname, '..');
const socialConfig = require('../config/social.config');
const siteConfig = require('../config/site.config');
const menuConfig = require('../config/menu.config');
const nexusConfig = require('../config/nexus.config');
const chatConfig = require('../config/chat.config');
const uiFxConfig = require('../config/ui-fx.config');
const { ChatStore } = require('../services/chatStore');
const { runCheck: runNativeControlCheck } = require('../scripts/check-native-controls');
const UiFile = require('../public/js/ui-file');
const UiDialog = require('../public/js/ui-dialog');
const UiFx = require('../public/js/ui-fx');

// ============================================================================
// HAFİF SAHTE DOM YARDIMCISI (ui-file, ui-dialog ve ui-fx birim testleri için)
// ============================================================================
function createMockDom({ lang = 'tr', hardwareConcurrency = 8, reducedMotion = false } = {}) {
  const docListeners = new Map();
  const winListeners = new Map();

  class MockClassList {
    constructor(el) {
      this._el = el;
      this._set = new Set();
    }
    _syncFromAttr(val) {
      this._set = new Set(String(val || '').split(/\s+/).filter(Boolean));
    }
    add(...names) {
      names.forEach((n) => n && this._set.add(n));
    }
    remove(...names) {
      names.forEach((n) => this._set.delete(n));
    }
    contains(n) {
      return this._set.has(n);
    }
    toggle(n, force) {
      if (force === undefined) {
        if (this._set.has(n)) {
          this._set.delete(n);
          return false;
        }
        this._set.add(n);
        return true;
      }
      if (force) {
        this._set.add(n);
        return true;
      }
      this._set.delete(n);
      return false;
    }
    toString() {
      return Array.from(this._set).join(' ');
    }
  }

  class MockElement {
    constructor(tagName) {
      this.tagName = String(tagName || 'DIV').toUpperCase();
      this.nodeType = 1;
      this.attrs = new Map();
      this.dataset = {};
      this.style = {
        _vars: {},
        setProperty(k, v) {
          this._vars[k] = v;
        },
        getPropertyValue(k) {
          return this._vars[k] || '';
        },
      };
      this.classList = new MockClassList(this);
      this.children = [];
      this.parentNode = null;
      this.hidden = false;
      this.disabled = false;
      this.multiple = false;
      this.type = '';
      this.value = '';
      this.files = [];
      this.textContent = '';
      this.innerHTML = '';
      this._listeners = new Map();
      this._rect = { left: 100, top: 200, width: 140, height: 42 };
    }
    get id() {
      return this.attrs.get('id') || '';
    }
    set id(v) {
      this.attrs.set('id', String(v));
    }
    get className() {
      return this.classList.toString();
    }
    set className(v) {
      this.classList._syncFromAttr(v);
    }
    setAttribute(k, v) {
      const key = String(k);
      const val = String(v);
      this.attrs.set(key, val);
      if (key === 'class') this.classList._syncFromAttr(val);
      if (key === 'type') this.type = val;
      if (key === 'disabled') this.disabled = true;
      if (key.startsWith('data-')) {
        const camel = key.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        this.dataset[camel] = val;
      }
    }
    getAttribute(k) {
      const key = String(k);
      if (key === 'class') return this.className;
      if (key === 'type' && this.type) return this.type;
      return this.attrs.has(key) ? this.attrs.get(key) : null;
    }
    hasAttribute(k) {
      return this.attrs.has(String(k));
    }
    appendChild(child) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    append(...nodes) {
      nodes.forEach((n) => this.appendChild(n));
    }
    insertBefore(newNode, refNode) {
      if (newNode.parentNode) newNode.parentNode.removeChild(newNode);
      const idx = this.children.indexOf(refNode);
      newNode.parentNode = this;
      if (idx === -1) this.children.push(newNode);
      else this.children.splice(idx, 0, newNode);
      return newNode;
    }
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx !== -1) this.children.splice(idx, 1);
      child.parentNode = null;
      return child;
    }
    contains(node) {
      let cur = node;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    }
    matches(selector) {
      return selector
        .split(',')
        .map((s) => s.trim())
        .some((part) => {
          if (part === 'button') return this.tagName === 'BUTTON';
          if (part === '[data-fx]') return this.hasAttribute('data-fx');
          if (part === '[data-fx="off"]') return this.getAttribute('data-fx') === 'off';
          if (part === '[lang], [data-lang]' || part === '[lang]') return this.hasAttribute('lang') || this.hasAttribute('data-lang');
          if (part === '[data-lang]') return this.hasAttribute('data-lang');
          if (part.startsWith('.')) return this.classList.contains(part.slice(1));
          return false;
        });
    }
    closest(selector) {
      let cur = this;
      while (cur) {
        if (typeof cur.matches === 'function' && cur.matches(selector)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
    querySelectorAll(selector) {
      const results = [];
      const walk = (node) => {
        for (const c of node.children) {
          if (selector === 'input[type="file"]:not([data-ui-file="off"])') {
            if (c.tagName === 'INPUT' && c.type === 'file' && c.getAttribute('data-ui-file') !== 'off') {
              results.push(c);
            }
          } else if (selector.startsWith('.') && c.classList.contains(selector.slice(1))) {
            results.push(c);
          }
          walk(c);
        }
      };
      walk(this);
      return results;
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(fn);
    }
    dispatchEvent(ev) {
      const eventObj = Object.assign({ target: this, preventDefaultCalled: false, preventDefault() { this.preventDefaultCalled = true; } }, ev);
      const list = this._listeners.get(eventObj.type) || [];
      list.forEach((fn) => fn(eventObj));
      return !eventObj.preventDefaultCalled;
    }
    click() {
      this.dispatchEvent({ type: 'click', detail: 1, clientX: 120, clientY: 220 });
    }
    focus() {
      mockDoc.activeElement = this;
    }
    getBoundingClientRect() {
      return this._rect;
    }
  }

  const htmlEl = new MockElement('html');
  htmlEl.setAttribute('lang', lang);
  const bodyEl = new MockElement('body');
  bodyEl.setAttribute('data-lang', lang);
  htmlEl.appendChild(bodyEl);

  const mockDoc = {
    documentElement: htmlEl,
    body: bodyEl,
    activeElement: bodyEl,
    createElement: (tag) => new MockElement(tag),
    querySelectorAll: (sel) => bodyEl.querySelectorAll(sel),
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = docListeners.get(type) || [];
      const idx = list.indexOf(fn);
      if (idx !== -1) list.splice(idx, 1);
    },
    emit(type, ev) {
      const list = (docListeners.get(type) || []).slice();
      list.forEach((fn) => fn(ev));
    },
  };

  let soundPlays = 0;
  const storage = new Map();
  const mockWin = {
    document: mockDoc,
    performance: { now: () => Date.now() },
    requestAnimationFrame: (fn) => setTimeout(() => fn(Date.now()), 10),
    cancelAnimationFrame: (id) => clearTimeout(id),
    setTimeout,
    clearTimeout,
    getComputedStyle: () => ({ borderRadius: '10px' }),
    matchMedia: (q) => ({ matches: q.includes('reduced-motion') ? reducedMotion : false }),
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
      removeItem: (k) => storage.delete(k),
    },
    NexusSound: {
      createClient: () => ({
        playTap() {
          soundPlays += 1;
        },
      }),
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    emit(type, ev) {
      const list = (winListeners.get(type) || []).slice();
      list.forEach((fn) => fn(ev));
    },
    getSoundPlays: () => soundPlays,
  };

  return {
    win: mockWin,
    doc: mockDoc,
    nav: { hardwareConcurrency },
    MockElement,
  };
}

// ============================================================================
// HAFİF HTTP TEST SUNUCUSU (Public + Chat profil uçları)
// ============================================================================
function createTestServer() {
  const { i18nMiddleware } = require('../middlewares/i18n');
  const csrfProtection = require('../middlewares/csrf');
  const publicRoutes = require('../routes/public');
  const chatRoutes = require('../routes/chat');

  const app = express();
  app.set('view engine', 'ejs');
  app.set('views', path.join(ROOT, 'views'));
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  app.use(
    session({
      secret: 'test_ui_polish_secret_123456',
      resave: false,
      saveUninitialized: true,
    })
  );

  // Test oturum enjeksiyonu
  app.post('/__test/login', (req, res) => {
    const { kind = 'discord', id = '111222333444555666', displayName = 'Tester' } = req.body || {};
    req.session.user =
      kind === 'google'
        ? {
            id,
            kind: 'google',
            memberId: id.replace(/^g_/, ''),
            username: displayName,
            displayName,
            registered: true,
            inGuild: false,
            roles: [],
            level: 'registered',
          }
        : {
            id,
            kind: 'discord',
            username: displayName,
            displayName,
            registered: true,
            inGuild: true,
            roles: ['1559604702143062016'],
            level: 'registered',
          };
    return res.json({ ok: true });
  });

  app.use(i18nMiddleware);
  app.use((req, res, next) => {
    res.locals.currentUser = req.session.user || null;
    res.locals.isGoogleMember = Boolean(req.session.user && req.session.user.kind === 'google');
    res.locals.isRegistered = Boolean(req.session.user && req.session.user.registered);
    res.locals.chatEnabled = true;
    res.locals.chatGoogleMembersEnabled = true;
    res.locals.menuItems = menuConfig.getVisibleMenuItems(req.session.user || null, req.lang);
    res.locals.currentPath = req.canonicalRoutePath || req.path;
    next();
  });
  app.use(csrfProtection);
  app.use('/', publicRoutes);
  app.use('/sohbet', chatRoutes);

  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, port: server.address().port });
    });
  });
}

function request(port, method, urlPath, { cookie = '', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body !== null && typeof body === 'object' ? JSON.stringify(body) : body;
    const reqHeaders = Object.assign({}, headers);
    if (cookie) reqHeaders.Cookie = cookie;
    if (payload !== null && !reqHeaders['Content-Type']) {
      reqHeaders['Content-Type'] = 'application/json';
    }
    const req = http.request(
      { hostname: '127.0.0.1', port, path: urlPath, method, headers: reqHeaders },
      (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          const setCookies = res.headers['set-cookie'] || [];
          const nextCookie = setCookies.map((c) => c.split(';')[0]).join('; ');
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: data,
            cookie: nextCookie || cookie,
          });
        });
      }
    );
    req.on('error', reject);
    if (payload !== null) req.write(payload);
    req.end();
  });
}

// ============================================================================
// TEST 1: BÖLÜM A — ALT BİLGİ SOSYAL ŞERİT & SEO JSON-LD sameAs
// ============================================================================
test('A) Alt bilgi sosyal şeridi (Instagram, YouTube, Mağaza), ziyaretçi açıklaması ve SEO sameAs', async () => {
  assert.equal(socialConfig.SOCIAL_LINKS.length, 3);
  assert.deepEqual(
    socialConfig.SOCIAL_LINKS.map((s) => s.id),
    ['instagram', 'youtube', 'shop']
  );
  assert.equal(socialConfig.SOCIAL_LINKS[0].url, 'https://www.instagram.com/piyadeworld/');
  assert.equal(socialConfig.SOCIAL_LINKS[0].handle, '@piyadeworld');
  assert.equal(
    socialConfig.SOCIAL_LINKS[1].url,
    'https://www.youtube.com/channel/UC-EPl_1ZtyhpGoseS404sPw'
  );
  assert.equal(socialConfig.SOCIAL_LINKS[2].url, 'https://www.shopier.com/piyade_world');

  // JSON-LD sameAs listesi Instagram & YouTube içermeli, mağazayı İÇERMEMELİ
  const sameAs = siteConfig.getSocialLinks();
  assert.ok(sameAs.includes('https://www.instagram.com/piyadeworld/'));
  assert.ok(sameAs.includes('https://www.youtube.com/channel/UC-EPl_1ZtyhpGoseS404sPw'));
  assert.ok(!sameAs.some((u) => u.includes('shopier.com')));

  const { server, port } = await createTestServer();
  try {
    const trRes = await request(port, 'GET', '/');
    assert.equal(trRes.status, 200);
    assert.ok(trRes.body.includes('footer-social-strip'));
    assert.ok(trRes.body.includes('Bizi Takip Et'));
    assert.ok(trRes.body.includes('Instagram'));
    assert.ok(trRes.body.includes('YouTube'));
    assert.ok(trRes.body.includes('Mağazamız'));
    assert.ok(trRes.body.includes('rel="noopener noreferrer"'));
    assert.ok(trRes.body.includes('target="_blank"'));
    assert.ok(trRes.body.includes('↗'));
    // Sosyal şerit yasal satırın ÜSTÜNDE olmalı
    assert.ok(trRes.body.indexOf('footer-social-strip') < trRes.body.indexOf('footer-legal-bar'));
    // Teknik REST API cümlesi kaldırılmış olmalı
    assert.ok(!trRes.body.includes('REST API senkronu'));

    // JSON-LD Organization.sameAs kontrolü
    const ldMatch = trRes.body.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    assert.ok(ldMatch, 'JSON-LD blok bulunmalı');
    const jsonLd = JSON.parse(ldMatch[1]);
    const org = jsonLd['@graph'].find((n) => n['@type'] === 'Organization');
    assert.ok(org && Array.isArray(org.sameAs));
    assert.ok(org.sameAs.includes('https://www.instagram.com/piyadeworld/'));
    assert.ok(org.sameAs.includes('https://www.youtube.com/channel/UC-EPl_1ZtyhpGoseS404sPw'));
    assert.ok(!org.sameAs.some((u) => u.includes('shopier.com')));

    // EN kontrolü
    const enRes = await request(port, 'GET', '/en');
    assert.equal(enRes.status, 200);
    assert.ok(enRes.body.includes('Follow Us'));
    assert.ok(enRes.body.includes('Our Store'));
    assert.ok(!enRes.body.includes('REST API synchronization'));
  } finally {
    server.close();
  }
});

// ============================================================================
// TEST 2: BÖLÜM B — SOHBET YAZI BOYUTU, SINIRLAR, KAYIT & İLK BOYA ZIPLAMASIZLIK
// ============================================================================
test('B) Sohbet --chat-msg-size varsayılanı (13.5px), 12-20px sınırı, Discord+Google kaydı, CSS yayılımı ve mobil 16px', async () => {
  // 1) Varsayılan ve sınır doğrulama
  assert.equal(chatConfig.UI.DEFAULT_MSG_SIZE, 13.5);
  assert.equal(chatConfig.UI.MIN_MSG_SIZE, 12);
  assert.equal(chatConfig.UI.MAX_MSG_SIZE, 20);
  assert.equal(chatConfig.validateUiSettings(undefined).ui.msgSize, 13.5);
  assert.equal(chatConfig.validateUiSettings({ msgSize: 12 }).valid, true);
  assert.equal(chatConfig.validateUiSettings({ msgSize: 20 }).valid, true);
  assert.equal(chatConfig.validateUiSettings({ msgSize: 11.9 }).valid, false);
  assert.equal(chatConfig.validateUiSettings({ msgSize: 20.1 }).valid, false);
  assert.equal(chatConfig.validateUiSettings({ msgSize: NaN }).valid, false);
  assert.equal(chatConfig.validateUiSettings({ msgSize: '15' }).valid, false);

  // 2) Depo kalıcılığı (yeniden yükleme) — hem Discord hem Google üyesi
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'piyade-chat-ui-'));
  try {
    const store1 = new ChatStore({ baseDir: tmpDir });
    const googleUid = 'g_m_abcdef1234567890';
    assert.equal(store1.getProfile('111222333444555666').ui.msgSize, 13.5);
    assert.equal(store1.getProfile(googleUid).ui.msgSize, 13.5);

    store1.setProfile('111222333444555666', { ui: { msgSize: 16 } });
    store1.setProfile(googleUid, { ui: { msgSize: 18 } });

    assert.throws(
      () => store1.setProfile('111222333444555666', { ui: { msgSize: 25 } }),
      (err) => err && err.code === 'INVALID_UI'
    );

    // Yeni ChatStore örneği ile yeniden yükleme doğrulaması
    const store2 = new ChatStore({ baseDir: tmpDir });
    assert.equal(store2.getProfile('111222333444555666').ui.msgSize, 16);
    assert.equal(store2.getProfile(googleUid).ui.msgSize, 18);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // 3) CSS değişkeni yayılımı, mobil composer 16px ve <head> zero-flicker betiği
  const themeCss = fs.readFileSync(path.join(ROOT, 'public', 'css', 'theme.css'), 'utf8');
  const styleCss = fs.readFileSync(path.join(ROOT, 'public', 'css', 'style.css'), 'utf8');
  const headerEjs = fs.readFileSync(path.join(ROOT, 'views', 'layouts', 'header.ejs'), 'utf8');
  const chatEjs = fs.readFileSync(path.join(ROOT, 'views', 'pages', 'chat.ejs'), 'utf8');

  assert.ok(themeCss.includes('--chat-msg-size: 13.5px;'));
  assert.ok(styleCss.includes('font-size: var(--chat-msg-size, 13.5px);'));
  assert.ok(styleCss.includes('calc(var(--chat-msg-size, 13.5px) * 0.926)'));
  assert.ok(styleCss.includes('calc(var(--chat-msg-size, 13.5px) * 0.778)'));
  assert.ok(styleCss.includes('calc(var(--chat-msg-size, 13.5px) * 0.852)'));
  assert.ok(styleCss.includes('calc(var(--chat-msg-size, 13.5px) * 2.15)'));
  assert.match(
    styleCss,
    /@media\s*\(pointer:\s*coarse\),\s*\(max-width:\s*900px\)\s*\{\s*\.chat-message-input\s*\{\s*font-size:\s*16px;/
  );

  // <head> içinde stil dosyasından ÖNCE piyade_chat_msg_size uygulanmalı (zıplamasız)
  const headScriptPos = headerEjs.indexOf('piyade_chat_msg_size');
  const cssLinkPos = headerEjs.indexOf('/css/style.css');
  assert.ok(headScriptPos > 0 && headScriptPos < cssLinkPos, 'Zero-flicker script <link> öncesinde olmalı');

  // Görünüm sekmesi + önizleme (2 balon) + varsayılana dön düğmesi
  assert.ok(chatEjs.includes('data-settings-tab="appearance"'));
  assert.ok(chatEjs.includes('id="chatSetMsgSizeRange"'));
  assert.ok(chatEjs.includes('id="chatMsgSizePreview"'));
  assert.ok(chatEjs.includes('chat-bubble--other'));
  assert.ok(chatEjs.includes('chat-bubble--self'));
  assert.ok(chatEjs.includes('id="chatResetMsgSizeBtn"'));
});

// ============================================================================
// TEST 3: BÖLÜM C — FORM KONTROLLERİ, KUTUSUZ ui-file.js & ÖZEL ui-dialog.js
// ============================================================================
test('C) check-native-controls temiz, ui-file kutusuz dönüştürür (opt-out dahil) ve ui-dialog Promise döndürür', async () => {
  // 1) Statik tarayıcı: 0 sorun
  const check = runNativeControlCheck(ROOT);
  assert.equal(check.ok, true, `Sorunlar: ${check.issues.join('; ')}`);

  // 2) ui-file.js birim testleri
  assert.equal(UiFile.formatFileSize(512), '512 B');
  assert.equal(UiFile.formatFileSize(2048), '2 KB');
  assert.equal(UiFile.formatFileSize(2.5 * 1024 * 1024), '2.5 MB');
  assert.equal(
    UiFile.buildAcceptHint('image/png,image/jpeg,image/webp', 5, 'tr'),
    'PNG, JPG, WEBP • en çok 5 MB'
  );
  assert.equal(UiFile.summarizeFiles([], 'tr').text, 'Dosya seçilmedi');
  assert.equal(
    UiFile.summarizeFiles([{ name: 'kanit.png', size: 12000 }], 'tr').text,
    'kanit.png (12 KB)'
  );
  assert.equal(
    UiFile.summarizeFiles(
      [
        { name: 'a.png', size: 1024 },
        { name: 'b.png', size: 2048 },
        { name: 'c.png', size: 1024 },
      ],
      'tr'
    ).text,
    '3 dosya seçildi (4 KB)'
  );

  // Mock DOM üzerinde enhanceFileInput ve data-ui-file="off" testi
  const { doc } = createMockDom({ lang: 'tr' });
  const prevDocument = global.document;
  const prevEvent = global.Event;
  global.document = doc;
  global.Event = class FakeEvent {
    constructor(type, opts) {
      this.type = type;
      this.bubbles = Boolean(opts && opts.bubbles);
    }
  };
  try {
    const fileInput = doc.createElement('input');
    fileInput.setAttribute('type', 'file');
    fileInput.setAttribute('id', 'testEvFile');
    fileInput.setAttribute('class', 'form-control');
    fileInput.setAttribute('accept', 'image/png,image/webp');
    doc.body.appendChild(fileInput);

    const optOutInput = doc.createElement('input');
    optOutInput.setAttribute('type', 'file');
    optOutInput.setAttribute('id', 'chatFileInput');
    optOutInput.setAttribute('data-ui-file', 'off');
    doc.body.appendChild(optOutInput);

    const enhancedCount = UiFile.scanContainer(doc.body);
    assert.equal(enhancedCount, 1, 'Yalnızca opt-out olmayan file input dönüştürülmeli');
    assert.equal(fileInput.classList.contains('form-control'), false);
    assert.equal(fileInput.classList.contains('ui-file-native'), true);
    assert.equal(optOutInput.dataset.uiFileEnhanced, undefined);

    // Dosya seçildiğinde durum ve kaldır düğmesi güncellenmeli
    fileInput.files = [{ name: 'ekran.webp', size: 4096 }];
    fileInput.dispatchEvent({ type: 'change' });
    assert.equal(fileInput._uiFileRefs.statusEl.textContent, 'ekran.webp (4 KB)');
    assert.equal(fileInput._uiFileRefs.clearBtn.hidden, false);

    // Kaldır düğmesi seçimi temizlemeli
    fileInput.files = [];
    fileInput._uiFileRefs.clearBtn.click();
    assert.equal(fileInput._uiFileRefs.statusEl.textContent, 'Dosya seçilmedi');
    assert.equal(fileInput._uiFileRefs.clearBtn.hidden, true);

    // 3) ui-dialog.js Promise & danger varyantı & Escape testi
    const pConfirm = UiDialog.confirmDialog({
      message: 'Kalıcı olarak silinsin mi?',
      variant: 'danger',
    });
    const backdrop = doc.body.children.find((c) => c.getAttribute('data-ui-dialog') === 'true');
    assert.ok(backdrop, 'Diyalog backdrop DOM’a eklenmeli');
    const card = backdrop.children[0];
    assert.equal(card.getAttribute('role'), 'alertdialog');
    assert.equal(card.getAttribute('aria-modal'), 'true');
    assert.equal(card.classList.contains('is-danger'), true);
    const confirmBtn = card.querySelectorAll('.ui-dialog-confirm')[0];
    assert.equal(confirmBtn.getAttribute('data-fx'), 'danger');
    confirmBtn.click();
    assert.equal(await pConfirm, true);
    assert.equal(doc.body.children.some((c) => c.getAttribute('data-ui-dialog') === 'true'), false);

    // Escape ile iptal -> false
    const pEsc = UiDialog.confirmDialog('İptal denemesi');
    doc.emit('keydown', { key: 'Escape', preventDefault() {} });
    assert.equal(await pEsc, false);
  } finally {
    global.document = prevDocument;
    global.Event = prevEvent;
  }
});

// ============================================================================
// TEST 4: BÖLÜM D — ONAY BUTONLARI PARLAMA VE CAM KIRIĞI EFEKTİ (ui-fx.js)
// ============================================================================
test('D) ui-fx.js gecikmesiz çalışma, kırık sayısı/temizlik, max 3 sınırı, disabled, reduced-motion, klavye ve danger', () => {
  const { win, doc, nav } = createMockDom({ hardwareConcurrency: 8, reducedMotion: false });
  const engine = UiFx.createEngine({
    window: win,
    document: doc,
    navigator: nav,
    config: { shardCount: 12, lowPowerShardCount: 6, duration: 400, maxConcurrent: 3, enableSound: true },
  });
  engine.bindDelegatedEvents();

  // 1) Kapsam doğrulaması
  const primaryBtn = doc.createElement('button');
  primaryBtn.setAttribute('class', 'btn btn-primary');
  const dangerBtn = doc.createElement('button');
  dangerBtn.setAttribute('class', 'btn btn-danger');
  const secondaryBtn = doc.createElement('button');
  secondaryBtn.setAttribute('class', 'btn btn-secondary');
  const chatSendBtn = doc.createElement('button');
  chatSendBtn.setAttribute('class', 'btn btn-primary chat-send-btn');
  const optOutBtn = doc.createElement('button');
  optOutBtn.setAttribute('class', 'btn btn-primary');
  optOutBtn.setAttribute('data-fx', 'off');
  const disabledBtn = doc.createElement('button');
  disabledBtn.setAttribute('class', 'btn btn-primary');
  disabledBtn.disabled = true;
  const ariaDisabledBtn = doc.createElement('button');
  ariaDisabledBtn.setAttribute('class', 'btn btn-primary');
  ariaDisabledBtn.setAttribute('aria-disabled', 'true');

  doc.body.append(primaryBtn, dangerBtn, secondaryBtn, chatSendBtn, optOutBtn, disabledBtn, ariaDisabledBtn);

  assert.equal(engine.resolveFxTarget(primaryBtn).variant, 'confirm');
  assert.equal(engine.resolveFxTarget(dangerBtn).variant, 'danger');
  assert.equal(engine.resolveFxTarget(secondaryBtn), null);
  assert.equal(engine.resolveFxTarget(chatSendBtn), null);
  assert.equal(engine.resolveFxTarget(optOutBtn), null);
  assert.equal(engine.resolveFxTarget(disabledBtn), null);
  assert.equal(engine.resolveFxTarget(ariaDisabledBtn), null);

  // 2) Tıklama işleyicisi efektten bağımsız ve gecikmesiz çalışır (preventDefault YOK)
  let handlerRan = false;
  primaryBtn.addEventListener('click', () => {
    handlerRan = true;
  });
  const clickEv = {
    type: 'click',
    target: primaryBtn,
    detail: 1,
    clientX: 120,
    clientY: 220,
    preventDefaultCalled: false,
    preventDefault() {
      this.preventDefaultCalled = true;
    },
  };
  primaryBtn.dispatchEvent(clickEv);
  doc.emit('click', clickEv);
  assert.equal(handlerRan, true);
  assert.equal(clickEv.preventDefaultCalled, false);
  assert.equal(engine.getActiveCount(), 1);
  assert.equal(win.getSoundPlays(), 1);

  // Kırık sayısı normal donanımda 12
  const layer1 = doc.body.children.find((c) => c.classList.contains('ui-fx-layer'));
  assert.ok(layer1);
  assert.equal(layer1.querySelectorAll('.ui-fx-shard').length, 12);

  // 3) Danger varyantı kırmızı kırıklar + çatlak çizgisi
  const burstDanger = engine.triggerConfirmBurst(dangerBtn, 'danger', { x: 150, y: 240 });
  assert.equal(burstDanger.variant, 'danger');
  assert.equal(burstDanger.layer.querySelectorAll('.ui-fx-crack').length, 1);
  assert.equal(engine.getActiveCount(), 2);

  // 4) Eşzamanlı en çok 3 efekt sınırı
  const btn3 = doc.createElement('button');
  btn3.setAttribute('class', 'btn btn-primary');
  const btn4 = doc.createElement('button');
  btn4.setAttribute('class', 'btn btn-primary');
  doc.body.append(btn3, btn4);
  const b3 = engine.triggerConfirmBurst(btn3, 'confirm', null);
  assert.equal(b3.shardCount, 12);
  assert.equal(engine.getActiveCount(), 3);
  const b4 = engine.triggerConfirmBurst(btn4, 'confirm', null);
  assert.equal(b4.skipped, true);
  assert.equal(b4.reason, 'max_concurrent');
  assert.equal(engine.getActiveCount(), 3);

  // 5) Sayfa gezinmesi (pagehide) sırasında temizlik hatasız ve katmanlar silinmiş
  win.emit('pagehide', {});
  assert.equal(engine.getActiveCount(), 0);
  assert.equal(doc.body.querySelectorAll('.ui-fx-layer').length, 0);

  // 6) Klavye etkinleştirmesi (Enter / Space) özel [role="button"][data-fx="confirm"]
  const customKeyBtn = doc.createElement('div');
  customKeyBtn.setAttribute('role', 'button');
  customKeyBtn.setAttribute('data-fx', 'confirm');
  doc.body.appendChild(customKeyBtn);
  doc.emit('keydown', { key: 'Enter', target: customKeyBtn });
  assert.equal(engine.getActiveCount(), 1);
  engine.cleanupAll();

  // 7) Düşük donanım (hardwareConcurrency <= 4) -> 6 kırık
  assert.equal(UiFx.computeShardCount({ shardCount: 12, lowPowerShardCount: 6 }, { hardwareConcurrency: 4 }, false), 6);
  assert.equal(UiFx.computeShardCount({ shardCount: 12, lowPowerShardCount: 6 }, { hardwareConcurrency: 8 }, false), 12);

  // 8) prefers-reduced-motion -> 0 kırık, yalnızca kısa parlama
  const rmEnv = createMockDom({ hardwareConcurrency: 8, reducedMotion: true });
  const rmEngine = UiFx.createEngine({
    window: rmEnv.win,
    document: rmEnv.doc,
    navigator: rmEnv.nav,
  });
  const rmBtn = rmEnv.doc.createElement('button');
  rmBtn.setAttribute('class', 'btn btn-primary');
  rmEnv.doc.body.appendChild(rmBtn);
  const rmRes = rmEngine.triggerConfirmBurst(rmBtn, 'confirm', null);
  assert.equal(rmRes.reduced, true);
  assert.equal(rmRes.shardCount, 0);
  assert.equal(rmBtn.classList.contains('ui-fx-reduced-glow'), true);
  assert.equal(rmEnv.doc.body.querySelectorAll('.ui-fx-layer').length, 0);
  if (rmRes.timer) clearTimeout(rmRes.timer);

  // 9) ui-sounds === 'off' iken ses çalmaz
  win.localStorage.setItem('ui-sounds', 'off');
  const beforeSounds = win.getSoundPlays();
  const btnMuted = doc.createElement('button');
  btnMuted.setAttribute('class', 'btn btn-primary');
  doc.body.appendChild(btnMuted);
  engine.triggerConfirmBurst(btnMuted, 'confirm', null);
  assert.equal(win.getSoundPlays(), beforeSounds);
  engine.cleanupAll();
});

// ============================================================================
// TEST 5: BÖLÜM E — /etkilesim TAMAMEN KALDIRILDI (410 Gone, SEO, HEX, TR/EN)
// ============================================================================
test('E) /etkilesim 410 Gone + noindex, menü/SEO/robots/sitemap temiz, TR/EN eşit ve sabit #hex yok', async () => {
  // 1) Silinen dosya ve config temizliği
  assert.equal(fs.existsSync(path.join(ROOT, 'views', 'pages', 'interactive.ejs')), false);
  assert.equal(menuConfig.MENU_ITEMS.some((m) => m.path === '/etkilesim' || m.id === 'interactive'), false);
  assert.equal(siteConfig.PUBLIC_ROUTE_PATHS.includes('/etkilesim'), false);
  assert.equal(nexusConfig.meteors, undefined);
  assert.equal(nexusConfig.dartRating, undefined);
  assert.ok(nexusConfig.floatingDock && nexusConfig.orbitalLoader);

  // 2) HTTP 410 Gone ve robots/sitemap temizliği
  const { server, port } = await createTestServer();
  try {
    for (const p of ['/etkilesim', '/tr/etkilesim', '/en/etkilesim', '/etkilesim/alt']) {
      const res = await request(port, 'GET', p);
      assert.equal(res.status, 410, `${p} için 410 bekleniyordu`);
      assert.ok(
        String(res.headers['x-robots-tag'] || '').toLowerCase().includes('noindex'),
        `${p} X-Robots-Tag noindex içermeli`
      );
      assert.ok(res.body.includes('href="/"'), `${p} 410 sayfasında Anasayfa bağlantısı olmalı`);
    }

    const robots = await request(port, 'GET', '/robots.txt');
    assert.equal(robots.status, 200);
    assert.ok(!robots.body.includes('/etkilesim'));

    const sitemap = await request(port, 'GET', '/sitemap.xml');
    assert.equal(sitemap.status, 200);
    assert.ok(!sitemap.body.includes('/etkilesim'));
  } finally {
    server.close();
  }

  // 3) TR/EN locale anahtarları %100 eşit
  const tr = JSON.parse(fs.readFileSync(path.join(ROOT, 'locales', 'tr.json'), 'utf8'));
  const en = JSON.parse(fs.readFileSync(path.join(ROOT, 'locales', 'en.json'), 'utf8'));
  function flattenKeys(obj, prefix = '') {
    let keys = [];
    for (const k of Object.keys(obj)) {
      const full = prefix ? `${prefix}.${k}` : k;
      if (obj[k] && typeof obj[k] === 'object' && !Array.isArray(obj[k])) {
        keys = keys.concat(flattenKeys(obj[k], full));
      } else {
        keys.push(full);
      }
    }
    return keys.sort();
  }
  assert.deepEqual(flattenKeys(tr), flattenKeys(en), 'TR ve EN locale anahtarları birebir eşit olmalı');
  assert.equal(tr.interactive, undefined);
  assert.equal(en.interactive, undefined);

  // 4) Yeni ve güncellenmiş stil/JS/EJS dosyalarında sabit #hex renk yasağı
  const hexForbiddenFiles = [
    'public/css/style.css',
    'public/js/ui-file.js',
    'public/js/ui-dialog.js',
    'public/js/ui-fx.js',
    'views/errors/410.ejs',
  ];
  for (const rel of hexForbiddenFiles) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const matches = content.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
    assert.equal(matches.length, 0, `${rel} içinde sabit #hex renk bulundu: ${matches.join(', ')}`);
  }
});
