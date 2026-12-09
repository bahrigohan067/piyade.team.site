/**
 * ==============================================================================
 * 💬 PIYADE WORLD — BİREBİR ÖZEL SOHBET İSTEMCİ MOTORU (Saf Vanilla JS)
 * ==============================================================================
 * - Sıfır harici kütüphane (React / Tailwind / framer-motion / CDN YOK)
 * - Tüm kullanıcı metinleri textContent ile işlenir (XSS korumalı)
 * - NexusSpring (POP & MORPH) yay animasyonları yalnızca canlı yeni mesajlarda çalışır
 * - 44+ profil halkası + özel 2-4 hex renk üretici + IntersectionObserver optimizasyonu
 * - 855 yerel emoji + desteklenmeyen glif tespiti + son kullanılanlar (localStorage)
 * - SSE gerçek zamanlı akış + üstel geri çekilme + kopma sonrası yakalama (catch-up)
 * ==============================================================================
 */
(function () {
  'use strict';

  const bootEl = document.getElementById('chatBootstrapData');
  if (!bootEl) return;

  let boot;
  try {
    boot = JSON.parse(bootEl.textContent || '{}');
  } catch (_) {
    return;
  }

  const i18n = boot.i18n || {};
  const lang = boot.lang === 'en' ? 'en' : 'tr';
  const localeTag = lang === 'en' ? 'en-US' : 'tr-TR';
  const csrfToken = boot.csrfToken || '';
  const selfId = String(boot.selfId || '');
  const HEX_RE = /^#[0-9a-fA-F]{6}$/;
  const URL_RE = /(https?:\/\/[^\s<>"'`]+)/gi;

  const prefersReducedMotion = () =>
    Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const supportsAtProperty =
    typeof window.CSS !== 'undefined' && typeof window.CSS.registerProperty === 'function';

  // ==========================================================================
  // 1) İLK KULLANIM ONAY EKRANI
  // ==========================================================================
  if (boot.needsConsent) {
    const form = document.getElementById('chatConsentForm');
    const cb = document.getElementById('chatConsentCheckbox');
    const errBox = document.getElementById('chatConsentError');
    const submitBtn = document.getElementById('chatConsentSubmitBtn');

    if (form && cb) {
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        if (errBox) {
          errBox.hidden = true;
          errBox.textContent = '';
        }
        if (!cb.checked) {
          if (errBox) {
            errBox.textContent = i18n.errConsentCheckbox || 'Onay kutusunu işaretlemelisiniz.';
            errBox.hidden = false;
          }
          cb.focus();
          return;
        }
        if (submitBtn) submitBtn.disabled = true;
        try {
          const resp = await fetch('/sohbet/api/onay', {
            method: 'POST',
            credentials: 'same-origin',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              'X-CSRF-Token': csrfToken,
            },
            body: JSON.stringify({ accepted: true }),
          });
          const data = await resp.json().catch(() => ({}));
          if (!resp.ok || !data.ok) {
            throw new Error(data.error || 'Onay kaydedilemedi.');
          }
          window.location.reload();
        } catch (err) {
          if (errBox) {
            errBox.textContent = err.message || 'Bir hata oluştu.';
            errBox.hidden = false;
          }
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    }
    return;
  }

  // ==========================================================================
  // 2) ANA SOHBET DURUMU VE DOM REFERANSLARI
  // ==========================================================================
  const appEl = document.getElementById('chatApp');
  if (!appEl) return;

  const els = {
    offlineIndicatorSlot: document.getElementById('chatOfflineIndicatorSlot'),
    jumpToBottomBtn: document.getElementById('chatJumpToBottomBtn'),
    jumpBottomCount: document.getElementById('chatJumpBottomCount'),
    devDiagBox: document.getElementById('chatDevDiagBox'),
    searchInput: document.getElementById('chatDirectorySearch'),
    searchClearBtn: document.getElementById('chatSearchClearBtn'),
    groupsSection: document.getElementById('chatGroupsSection'),
    groupsList: document.getElementById('chatGroupsList'),
    directorySection: document.getElementById('chatDirectorySection'),
    directoryList: document.getElementById('chatDirectoryList'),
    conversationsList: document.getElementById('chatConversationsList'),
    threadEmpty: document.getElementById('chatThreadEmpty'),
    threadActive: document.getElementById('chatThreadActive'),
    mobileBackBtn: document.getElementById('chatMobileBackBtn'),
    headerProfileBtn: document.getElementById('chatHeaderProfileBtn'),
    headerAvatarSlot: document.getElementById('chatHeaderAvatarSlot'),
    headerName: document.getElementById('chatHeaderName'),
    headerSub: document.getElementById('chatHeaderSub'),
    retentionInfoBtn: document.getElementById('chatRetentionInfoBtn'),
    retentionPopover: document.getElementById('chatRetentionPopover'),
    retentionPopoverBody: document.getElementById('chatRetentionPopoverBody'),
    headerMenuBtn: document.getElementById('chatHeaderMenuBtn'),
    headerMenu: document.getElementById('chatHeaderMenu'),
    menuMuteGroupBtn: document.getElementById('chatMenuMuteGroupBtn'),
    menuMuteGroupIcon: document.getElementById('chatMenuMuteGroupIcon'),
    menuMuteGroupLabel: document.getElementById('chatMenuMuteGroupLabel'),
    menuBlockBtn: document.getElementById('chatMenuBlockBtn'),
    menuBlockLabel: document.getElementById('chatMenuBlockLabel'),
    menuReportBtn: document.getElementById('chatMenuReportBtn'),
    muteBar: document.getElementById('chatMuteBar'),
    muteBarText: document.getElementById('chatMuteBarText'),
    reportModal: document.getElementById('chatReportModal'),
    reportForm: document.getElementById('chatReportForm'),
    reportCategory: document.getElementById('chatReportCategory'),
    reportNote: document.getElementById('chatReportNote'),
    reportError: document.getElementById('chatReportError'),
    reportCloseBtn: document.getElementById('chatReportCloseBtn'),
    reportCancelBtn: document.getElementById('chatReportCancelBtn'),
    reportSubmitBtn: document.getElementById('chatReportSubmitBtn'),
    setShowGames: document.getElementById('chatSetShowGames'),
    messagesScroll: document.getElementById('chatMessagesScroll'),
    loadOlderWrap: document.getElementById('chatLoadOlderWrap'),
    loadOlderBtn: document.getElementById('chatLoadOlderBtn'),
    messagesList: document.getElementById('chatMessagesList'),
    typingRow: document.getElementById('chatTypingRow'),
    blockedBar: document.getElementById('chatBlockedBar'),
    blockedBarText: document.getElementById('chatBlockedBarText'),
    quickUnblockBtn: document.getElementById('chatQuickUnblockBtn'),
    composerShell: document.getElementById('chatComposerShell'),
    composerForm: document.getElementById('chatComposerForm'),
    messageInput: document.getElementById('chatMessageInput'),
    charCounter: document.getElementById('chatCharCounter'),
    sendBtn: document.getElementById('chatSendBtn'),
    emojiToggleBtn: document.getElementById('chatEmojiToggleBtn'),
    emojiPopover: document.getElementById('chatEmojiPopover'),
    emojiSearch: document.getElementById('chatEmojiSearch'),
    emojiCloseBtn: document.getElementById('chatEmojiCloseBtn'),
    emojiTabs: document.getElementById('chatEmojiTabs'),
    emojiGrid: document.getElementById('chatEmojiGrid'),
    openSettingsBtn: document.getElementById('chatOpenSettingsBtn'),
    settingsModal: document.getElementById('chatSettingsModal'),
    settingsCloseBtn: document.getElementById('chatSettingsCloseBtn'),
    settingsCancelBtn: document.getElementById('chatSettingsCancelBtn'),
    settingsSaveBtn: document.getElementById('chatSettingsSaveBtn'),
    ringLivePreviewSlot: document.getElementById('chatRingLivePreviewSlot'),
    ringPreviewName: document.getElementById('chatRingPreviewName'),
    ringCategoryTabs: document.getElementById('chatRingCategoryTabs'),
    ringPresetGrid: document.getElementById('chatRingPresetGrid'),
    customColorsRow: document.getElementById('chatCustomColorsRow'),
    customAddColorBtn: document.getElementById('chatCustomAddColorBtn'),
    customSpinCheck: document.getElementById('chatCustomSpinCheck'),
    customApplyBtn: document.getElementById('chatCustomApplyBtn'),
    setReadReceipts: document.getElementById('chatSetReadReceipts'),
    setWhoCanMessage: document.getElementById('chatSetWhoCanMessage'),
    enableBrowserNotifyBtn: document.getElementById('chatEnableBrowserNotifyBtn'),
    browserNotifyStatus: document.getElementById('chatBrowserNotifyStatus'),
    setNotifyPreview: document.getElementById('chatSetNotifyPreview'),
    setNotifySound: document.getElementById('chatSetNotifySound'),
    setMsgSizeRange: document.getElementById('chatSetMsgSizeRange'),
    setMsgSizeValue: document.getElementById('chatSetMsgSizeValue'),
    msgSizePreview: document.getElementById('chatMsgSizePreview'),
    resetMsgSizeBtn: document.getElementById('chatResetMsgSizeBtn'),
    blockedListContainer: document.getElementById('chatBlockedListContainer'),
    confirmModal: document.getElementById('chatConfirmModal'),
    confirmTitle: document.getElementById('chatConfirmTitle'),
    confirmText: document.getElementById('chatConfirmText'),
    confirmCancelBtn: document.getElementById('chatConfirmCancelBtn'),
    confirmOkBtn: document.getElementById('chatConfirmOkBtn'),
    toastStack: document.getElementById('chatToastStack'),
  };

  const DEFAULT_PRESET =
    (Array.isArray(boot.ringPresets) && boot.ringPresets[0]) || { id: 'classic-google', type: 'static', colors: [] };
  const DEFAULT_CUSTOM_COLORS =
    Array.isArray(DEFAULT_PRESET.colors) && DEFAULT_PRESET.colors.length >= 2
      ? DEFAULT_PRESET.colors.slice(0, 3)
      : [];

  const state = {
    profile: Object.assign(
      {
        ringId: DEFAULT_PRESET.id,
        ring: null,
        effectiveRing: { id: DEFAULT_PRESET.id, type: DEFAULT_PRESET.type, colors: DEFAULT_PRESET.colors },
        readReceipts: true,
        showGamesInChat: true,
        mutedGroups: [],
        notify: { browser: false, sound: false, preview: false },
        whoCanMessage: 'everyone',
        ui: { msgSize: 13.5 },
        blocked: [],
      },
      boot.profile || {}
    ),
    groups: Array.isArray(boot.groups) ? boot.groups.slice() : [],
    conversations: [],
    directoryItems: [],
    activeMode: null, // 'group' | 'dm'
    activeGroupId: null,
    activeGroup: null,
    groupSenders: {},
    activeOtherId: null,
    activeConvId: null,
    activeOther: null,
    messages: [],
    hasMoreOlder: false,
    loadingOlder: false,
    canSeeOtherRead: true,
    otherLastRead: 0,
    otherLastDelivered: 0,
    myInitialLastRead: 0,
    blockedState: { byMe: false, byOther: false, any: false },
    whoCanMessageOther: 'everyone',
    isGroupAdmin: Boolean(boot.isGroupAdmin),
    activeSanction: boot.activeSanction || null,
    reportTarget: { otherId: null, groupId: null, msgId: null },
    drafts: new Map(),
    typingTimer: null,
    lastTypingSentAt: 0,
    totalUnread: 0,
    missedBelowCount: 0,
    outbox: [],
    outboxFlushing: false,
    openMsgMenuWrap: null,
    offlineIndicator: null,
    // Ayarlar geçici durumu
    settingsDraft: {
      ringId: DEFAULT_PRESET.id,
      customColors: DEFAULT_CUSTOM_COLORS.slice(),
      customSpin: false,
      activeRingCat: 'classic',
      msgSize: 13.5,
    },
    // Emoji durumu
    emojiData: null,
    emojiLoading: false,
    emojiActiveCat: 'recent',
    emojiSearchQuery: '',
    emojiSupportCache: new Map(),
    // Mesaj okuma takipçisi
    readDebounceTimer: null,
    pendingReadTs: 0,
  };

  function openMemberProfileCard(userId, triggerEl, hintMember = null) {
    if (!userId) return;
    if (window.PiyadeChatProfileCard && typeof window.PiyadeChatProfileCard.open === 'function') {
      window.PiyadeChatProfileCard.open(userId, triggerEl, hintMember);
    }
  }

  function createIdentityBadgeEl(kind) {
    const span = document.createElement('span');
    if (kind === 'google') {
      span.className = 'chat-identity-badge chat-identity-badge--site';
      span.textContent = i18n.identityBadgeSite || 'Site Üyesi';
    } else {
      span.className = 'chat-identity-badge chat-identity-badge--discord';
      span.textContent = i18n.identityBadgeDiscord || 'Discord Üyesi';
    }
    return span;
  }

  function createGroupAdminBadgeEl() {
    const span = document.createElement('span');
    span.className = 'chat-identity-badge chat-identity-badge--admin';
    span.textContent = i18n.groupAdminBadgeFull || `👑 ${i18n.groupAdminBadge || 'Yönetici'}`;
    return span;
  }

  // Ses istemcisi (kullanıcı etkileşiminden sonra çalar)
  const soundClient =
    window.NexusSound && typeof window.NexusSound.createClient === 'function'
      ? window.NexusSound.createClient({ soundEnabled: true })
      : null;

  function playChatSound(kind) {
    if (!soundClient || !state.profile.notify || !state.profile.notify.sound) return;
    if (kind === 'send' && typeof soundClient.playWhoosh === 'function') {
      soundClient.playWhoosh();
    } else if (kind === 'receive' && typeof soundClient.playPing === 'function') {
      soundClient.playPing();
    } else if (kind === 'pop' && typeof soundClient.playPop === 'function') {
      soundClient.playPop();
    }
  }

  // ==========================================================================
  // 3) YARDIMCI FONKSİYONLAR (TARİH, METİN, BİLDİRİM, HTTP)
  // ==========================================================================
  async function apiJson(url, { method = 'GET', body = null } = {}) {
    const headers = { Accept: 'application/json' };
    if (method !== 'GET' && method !== 'HEAD') {
      headers['X-CSRF-Token'] = csrfToken;
    }
    const opts = { method, credentials: 'same-origin', headers };
    if (body !== null) {
      headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    let resp;
    try {
      resp = await fetch(url, opts);
    } catch (networkErr) {
      const err = new Error(networkErr && networkErr.message ? networkErr.message : 'Network error');
      err.status = 0;
      err.code = 'NETWORK_ERROR';
      err.isNetworkError = true;
      err.isTransient = true;
      throw err;
    }
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      if (resp.status === 401 && window.PiyadeRealtime && typeof window.PiyadeRealtime.handleHttpFailure === 'function') {
        window.PiyadeRealtime.handleHttpFailure(401);
      }
      const err = new Error(data.error || `HTTP ${resp.status}`);
      err.status = resp.status;
      err.code = data.code || 'API_ERROR';
      err.isTransient = resp.status >= 500 || resp.status === 408;
      throw err;
    }
    return data;
  }

  function formatTimeHHMM(ts) {
    if (!ts) return '';
    try {
      return new Date(ts).toLocaleTimeString(localeTag, { hour: '2-digit', minute: '2-digit' });
    } catch (_) {
      return '';
    }
  }

  function formatListTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    const now = new Date();
    const sameDay =
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate();
    if (sameDay) return formatTimeHHMM(ts);
    const yesterday = new Date(now.getTime() - 86400000);
    const isYesterday =
      d.getFullYear() === yesterday.getFullYear() &&
      d.getMonth() === yesterday.getMonth() &&
      d.getDate() === yesterday.getDate();
    if (isYesterday) return i18n.dateYesterday || 'Dün';
    try {
      return d.toLocaleDateString(localeTag, { day: '2-digit', month: '2-digit' });
    } catch (_) {
      return '';
    }
  }

  function getDateDividerLabel(ts) {
    const d = new Date(ts);
    const now = new Date();
    const keyOf = (dt) => `${dt.getFullYear()}-${dt.getMonth()}-${dt.getDate()}`;
    if (keyOf(d) === keyOf(now)) return i18n.dateToday || 'Bugün';
    const yest = new Date(now.getTime() - 86400000);
    if (keyOf(d) === keyOf(yest)) return i18n.dateYesterday || 'Dün';
    try {
      return d.toLocaleDateString(localeTag, { day: 'numeric', month: 'long', year: 'numeric' });
    } catch (_) {
      return d.toISOString().slice(0, 10);
    }
  }

  function formatDaysUntilExpiry(msgTs) {
    const retentionDays = (boot.limits && boot.limits.retentionDays) || 30;
    const expireAt = msgTs + retentionDays * 86400000;
    const diffDays = Math.ceil((expireAt - Date.now()) / 86400000);
    if (diffDays <= 0) return i18n.expiresToday || 'Bugün otomatik silinecek';
    return (i18n.expiresInDays || '{days} gün sonra silinecek').replace('{days}', String(diffDays));
  }

  function showToast(title, body, { onClick = null, variant = 'info' } = {}) {
    if (!els.toastStack) return;
    const toast = document.createElement('div');
    toast.className = `chat-toast chat-toast--${variant}`;
    if (typeof onClick === 'function') {
      toast.classList.add('is-clickable');
      toast.addEventListener('click', () => {
        onClick();
        toast.remove();
      });
    }
    const tEl = document.createElement('strong');
    tEl.className = 'chat-toast-title';
    tEl.textContent = title;
    toast.appendChild(tEl);
    if (body) {
      const bEl = document.createElement('div');
      bEl.className = 'chat-toast-body';
      bEl.textContent = body;
      toast.appendChild(bEl);
    }
    els.toastStack.appendChild(toast);
    setTimeout(() => {
      toast.classList.add('is-leaving');
      setTimeout(() => toast.remove(), 220);
    }, 4200);
  }

  function showConfirmModal(title, message) {
    return new Promise((resolve) => {
      if (!els.confirmModal) return resolve(false);
      els.confirmTitle.textContent = title;
      els.confirmText.textContent = message;
      els.confirmModal.hidden = false;
      els.confirmModal.setAttribute('aria-hidden', 'false');

      const cleanup = (val) => {
        els.confirmModal.hidden = true;
        els.confirmModal.setAttribute('aria-hidden', 'true');
        els.confirmOkBtn.removeEventListener('click', onOk);
        els.confirmCancelBtn.removeEventListener('click', onCancel);
        els.confirmModal.removeEventListener('click', onBackdrop);
        document.removeEventListener('keydown', onKey);
        resolve(val);
      };
      const onOk = () => cleanup(true);
      const onCancel = () => cleanup(false);
      const onBackdrop = (e) => {
        if (e.target === els.confirmModal) cleanup(false);
      };
      const onKey = (e) => {
        if (e.key === 'Escape') cleanup(false);
      };

      els.confirmOkBtn.addEventListener('click', onOk);
      els.confirmCancelBtn.addEventListener('click', onCancel);
      els.confirmModal.addEventListener('click', onBackdrop);
      document.addEventListener('keydown', onKey);
      els.confirmOkBtn.focus();
    });
  }

  function emitUnreadGlobal(count) {
    state.totalUnread = Math.max(0, Number(count) || 0);
    window.dispatchEvent(new CustomEvent('piyade:chat-unread', { detail: { unread: state.totalUnread } }));
  }

  function isJumboEmojiOnly(text) {
    if (!text) return false;
    const stripped = text.replace(/\s+/g, '');
    if (!stripped || stripped.length > 24) return false;
    // Harf veya rakam içeriyorsa jumbo değil
    if (/[a-zA-Z0-9ğüşöçıİĞÜŞÖÇ]/.test(stripped)) return false;
    // En fazla 3 emoji kümesi
    try {
      const seg = typeof Intl !== 'undefined' && Intl.Segmenter
        ? [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(stripped)].map((s) => s.segment)
        : [...stripped];
      if (seg.length === 0 || seg.length > 3) return false;
      return seg.every((g) => /\p{Extended_Pictographic}/u.test(g));
    } catch (_) {
      return false;
    }
  }

  /**
   * Metni textContent ile güvenli biçimde ekler; yalnızca http:// ve https:// URL'leri linkleştirir.
   */
  function appendSafeLinkedText(container, text) {
    const raw = String(text || '');
    URL_RE.lastIndex = 0;
    let lastIdx = 0;
    let match;
    while ((match = URL_RE.exec(raw)) !== null) {
      const start = match.index;
      if (start > lastIdx) {
        container.appendChild(document.createTextNode(raw.slice(lastIdx, start)));
      }
      let urlStr = match[0];
      let trailing = '';
      while (urlStr.length > 0 && /[.,!?;:)\]]$/.test(urlStr)) {
        trailing = urlStr.slice(-1) + trailing;
        urlStr = urlStr.slice(0, -1);
      }
      let validHref = null;
      try {
        const u = new URL(urlStr);
        if (u.protocol === 'http:' || u.protocol === 'https:') {
          validHref = u.href;
        }
      } catch (_) {}

      if (validHref) {
        const a = document.createElement('a');
        a.href = validHref;
        a.target = '_blank';
        a.rel = 'noopener noreferrer nofollow ugc';
        a.className = 'chat-msg-link';
        a.textContent = urlStr;
        container.appendChild(a);
      } else {
        container.appendChild(document.createTextNode(urlStr));
      }
      if (trailing) {
        container.appendChild(document.createTextNode(trailing));
      }
      lastIdx = URL_RE.lastIndex;
    }
    if (lastIdx < raw.length) {
      container.appendChild(document.createTextNode(raw.slice(lastIdx)));
    }
  }

  // ==========================================================================
  // 4) PROFİL HALKALARI (CONIC GRADIENT + INTERSECTION OBSERVER OPTİMİZASYONU)
  // ==========================================================================
  const ringObserver =
    typeof window.IntersectionObserver === 'function'
      ? new IntersectionObserver(
          (entries) => {
            for (const entry of entries) {
              entry.target.classList.toggle('is-offscreen', !entry.isIntersecting);
            }
          },
          { rootMargin: '60px' }
        )
      : null;

  function buildConicGradient(colors) {
    const clean = (Array.isArray(colors) ? colors : []).filter((c) => typeof c === 'string' && HEX_RE.test(c.trim()));
    const list = clean.length >= 2 ? clean : DEFAULT_PRESET.colors;
    const closed = list.concat([list[0]]);
    return `conic-gradient(from var(--ring-angle, 0deg), ${closed.join(', ')})`;
  }

  function applyRingStylesToEl(ringEl, ring, { allowAnimated = true } = {}) {
    if (!ringEl || !ring) return;
    ringEl.style.setProperty('--ring-gradient', buildConicGradient(ring.colors));
    ringEl.classList.remove('chat-ring--spin', 'chat-ring--pulse', 'chat-ring--fallback-rotate');
    if (allowAnimated && !prefersReducedMotion()) {
      if (ring.type === 'spin') {
        ringEl.classList.add('chat-ring--spin');
        if (!supportsAtProperty) ringEl.classList.add('chat-ring--fallback-rotate');
        if (ringObserver) ringObserver.observe(ringEl);
      } else if (ring.type === 'pulse') {
        ringEl.classList.add('chat-ring--pulse');
        if (ringObserver) ringObserver.observe(ringEl);
      }
    }
  }

  function createRingAvatarEl({
    userId = '',
    avatarUrl = null,
    displayName = '?',
    ring = null,
    sizePx = 42,
    thicknessPx = 2,
    allowAnimated = true,
  }) {
    const px = Math.max(20, Math.round(Number(sizePx) || 40));
    const sizeKey = px <= 26 ? 'xs' : px <= 36 ? 'sm' : px <= 48 ? 'md' : px <= 72 ? 'lg' : 'xl';

    const wrap = document.createElement('span');
    wrap.className = `ui-avatar ui-avatar--${sizeKey} ui-avatar--ring chat-ring`;
    wrap.dataset.uiAvatar = '1';
    wrap.dataset.avatarSize = sizeKey;
    wrap.style.setProperty('--ui-avatar-size', `${px}px`);
    wrap.style.setProperty('--ui-avatar-ring-width', `${thicknessPx}px`);
    wrap.style.setProperty('--ring-size', `${px}px`);
    wrap.style.setProperty('--ring-thickness', `${thicknessPx}px`);
    if (userId) {
      wrap.dataset.ringUserId = String(userId);
      wrap.dataset.ringAllowAnim = allowAnimated ? '1' : '0';
    }

    const effectiveRing = ring || {
      id: DEFAULT_PRESET.id,
      type: DEFAULT_PRESET.type,
      colors: DEFAULT_PRESET.colors,
    };
    applyRingStylesToEl(wrap, effectiveRing, { allowAnimated });

    const inner = document.createElement('span');
    inner.className = 'ui-avatar-core chat-ring-inner';

    const cleanName = String(displayName || '?').trim();
    const initialLetter = cleanName ? cleanName.charAt(0).toLocaleUpperCase('tr-TR') : '?';
    const fb = document.createElement('span');
    fb.className = 'ui-avatar-fallback chat-avatar-fallback';
    fb.setAttribute('aria-hidden', 'true');
    fb.textContent = initialLetter;

    const safeSrc =
      typeof avatarUrl === 'string' && /^(https?:\/\/|\/(?!\/))/i.test(avatarUrl.trim()) ? avatarUrl.trim() : '';

    if (safeSrc) {
      const img = document.createElement('img');
      img.className = 'ui-avatar-img chat-avatar-img';
      img.src = safeSrc;
      img.alt = cleanName;
      img.width = px;
      img.height = px;
      img.loading = 'lazy';
      img.decoding = 'async';
      img.referrerPolicy = 'no-referrer';
      fb.hidden = true;
      img.addEventListener('error', () => {
        img.hidden = true;
        img.classList.add('is-broken');
        fb.hidden = false;
      });
      inner.append(img, fb);
    } else {
      inner.appendChild(fb);
    }

    wrap.appendChild(inner);
    return wrap;
  }

  function updateAllVisibleRingsForUser(userId, ring) {
    const uid = String(userId || '');
    if (!uid || !ring) return;
    document.querySelectorAll(`.chat-ring[data-ring-user-id="${CSS.escape(uid)}"]`).forEach((el) => {
      const allowAnim = el.dataset.ringAllowAnim !== '0';
      applyRingStylesToEl(el, ring, { allowAnimated: allowAnim });
    });
    for (const c of state.conversations) {
      if (c.other && c.other.id === uid) c.other.ring = ring;
    }
    if (state.activeOther && state.activeOther.id === uid) {
      state.activeOther.ring = ring;
    }
    if (state.groupSenders && state.groupSenders[uid]) {
      state.groupSenders[uid].ring = ring;
    }
  }

  // ==========================================================================
  // 5) NEXUS UI YAY ANİMASYONLARI (POP & MORPH — Yalnızca Canlı Mesajlar)
  // ==========================================================================
  const SPRING_POP = { stiffness: 520, damping: 24, mass: 0.8 };
  const SPRING_MORPH = { stiffness: 380, damping: 30, mass: 1 };

  function animateBubblePop(bubbleEl, isSelf, { fromTyping = false } = {}) {
    if (!bubbleEl || prefersReducedMotion()) return;
    const Spring = window.NexusSpring;
    const origin = isSelf ? 'bottom right' : 'bottom left';
    bubbleEl.style.transformOrigin = origin;

    if (!Spring || typeof Spring.animate !== 'function') {
      bubbleEl.animate(
        [
          { opacity: 0, transform: 'translate3d(0, 12px, 0) scale(0.88)' },
          { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
        ],
        { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
      );
      return;
    }

    const cfg = fromTyping ? SPRING_MORPH : SPRING_POP;
    const startScale = fromTyping ? 0.72 : 0.56;
    const startY = fromTyping ? 6 : 14;
    bubbleEl.style.opacity = '0';
    bubbleEl.style.transform = `translate3d(0, ${startY}px, 0) scale(${startScale})`;

    Spring.animate({
      from: 0,
      to: 1,
      stiffness: cfg.stiffness,
      damping: cfg.damping,
      mass: cfg.mass,
      onUpdate: (v) => {
        const clampedOpacity = Math.max(0, Math.min(1, v * 1.25));
        const sc = startScale + (1 - startScale) * v;
        const ty = startY * (1 - v);
        bubbleEl.style.opacity = String(clampedOpacity);
        bubbleEl.style.transform = `translate3d(0, ${ty.toFixed(2)}px, 0) scale(${sc.toFixed(4)})`;
      },
      onComplete: () => {
        bubbleEl.style.opacity = '';
        bubbleEl.style.transform = '';
      },
    });
  }

  // ==========================================================================
  // 6) SOHBET LİSTESİ (SABİT GRUP + BİREBİR SOHBETLER) VE REHBER ARAMASI
  // ==========================================================================
  function createGroupBrandAvatarEl(avatarUrl, sizePx = 42) {
    const px = Math.max(24, Math.round(Number(sizePx) || 42));
    const src = avatarUrl || boot.brandIconUrl || '/img/brand/icon-192.png?v=1';
    if (window.UiAvatar && typeof window.UiAvatar.createElement === 'function') {
      return window.UiAvatar.createElement({
        src,
        name: 'Genel Sohbet',
        alt: 'Genel Sohbet',
        size: 'md',
        customPx: px,
        extraClass: 'chat-group-avatar',
      });
    }
    const wrap = document.createElement('span');
    wrap.className = 'ui-avatar ui-avatar--md chat-group-avatar';
    wrap.dataset.uiAvatar = '1';
    wrap.dataset.avatarSize = 'md';
    wrap.style.setProperty('--ui-avatar-size', `${px}px`);
    const core = document.createElement('span');
    core.className = 'ui-avatar-core';
    const img = document.createElement('img');
    img.className = 'ui-avatar-img chat-avatar-img';
    img.src = src;
    img.alt = 'Genel Sohbet';
    img.width = px;
    img.height = px;
    img.loading = 'lazy';
    img.decoding = 'async';
    core.appendChild(img);
    wrap.appendChild(core);
    return wrap;
  }

  function renderGroupsList() {
    const container = els.groupsList;
    if (!container) return;
    container.replaceChildren();

    const groups = Array.isArray(state.groups) && state.groups.length > 0 ? state.groups : [];
    if (els.groupsSection) {
      els.groupsSection.hidden = groups.length === 0;
    }

    for (const grp of groups) {
      const isActive = state.activeMode === 'group' && state.activeGroupId === grp.id;
      const hasUnread = Number(grp.unreadCount) > 0;
      const isMuted = Boolean(grp.muted);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `chat-conv-item chat-conv-item--group${isActive ? ' is-active' : ''}${hasUnread && !isMuted ? ' has-unread' : ''}`;
      btn.dataset.groupId = grp.id;

      const avatarEl = createGroupBrandAvatarEl(grp.avatarUrl, 42);

      const body = document.createElement('div');
      body.className = 'chat-conv-body';

      const topRow = document.createElement('div');
      topRow.className = 'chat-conv-top';
      const nameWrap = document.createElement('span');
      nameWrap.className = 'chat-conv-name chat-conv-name--group';
      nameWrap.textContent = `${grp.icon || '🌐'} ${grp.name}`;
      if (isMuted) {
        const muteIcon = document.createElement('span');
        muteIcon.className = 'chat-group-muted-icon';
        muteIcon.title = i18n.groupMutedBadge || 'Sessizde';
        muteIcon.textContent = ' 🔕';
        nameWrap.appendChild(muteIcon);
      }

      const timeEl = document.createElement('span');
      timeEl.className = 'chat-conv-time';
      timeEl.textContent = grp.lastActivityAt ? formatListTime(grp.lastActivityAt) : '';
      topRow.append(nameWrap, timeEl);

      const botRow = document.createElement('div');
      botRow.className = 'chat-conv-bottom';
      const previewEl = document.createElement('span');
      previewEl.className = 'chat-conv-preview';
      if (grp.lastMessage) {
        if (grp.lastMessage.deleted) {
          previewEl.classList.add('is-italic');
          previewEl.textContent = grp.lastMessage.text || i18n.msgDeleted;
        } else {
          const senderPrefix = grp.lastMessage.from === selfId
            ? '✓ '
            : grp.lastMessage.senderName
              ? `${grp.lastMessage.senderName}: `
              : '';
          const attNote =
            grp.lastMessage.attachmentCount > 0 && !grp.lastMessage.text
              ? `📎 (${grp.lastMessage.attachmentCount})`
              : '';
          previewEl.textContent = `${senderPrefix}${grp.lastMessage.text || attNote}`;
        }
      } else {
        previewEl.textContent = grp.description || i18n.groupEmptyMsg || '';
      }
      botRow.appendChild(previewEl);

      if (hasUnread) {
        const badge = document.createElement('span');
        badge.className = `chat-unread-badge${isMuted ? ' chat-unread-badge--muted' : ''}`;
        badge.textContent = grp.unreadCount > 99 ? '99+' : String(grp.unreadCount);
        botRow.appendChild(badge);
      }

      body.append(topRow, botRow);
      btn.append(avatarEl, body);
      btn.addEventListener('click', () => openGroup(grp.id, grp));
      container.appendChild(btn);
    }
  }

  async function loadConversations() {
    try {
      const data = await apiJson('/sohbet/api/sohbetler');
      if (Array.isArray(data.groups)) {
        state.groups = data.groups;
      }
      state.conversations = Array.isArray(data.conversations) ? data.conversations : [];
      if (data.retentionInfo) boot.retentionInfo = data.retentionInfo;
      emitUnreadGlobal(data.totalUnread || 0);
      renderGroupsList();
      renderConversationsList();
    } catch (_) {
      renderGroupsList();
      renderConversationsList(true);
    }
  }

  function renderConversationsList(hasError = false) {
    const container = els.conversationsList;
    if (!container) return;
    container.replaceChildren();

    if (hasError) {
      const errWrap = document.createElement('div');
      errWrap.className = 'chat-empty-card';
      const p = document.createElement('p');
      p.textContent = i18n.directoryError || 'Sohbet listesi yüklenemedi.';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-secondary btn-xs';
      btn.textContent = i18n.retryBtn || 'Tekrar Dene';
      btn.addEventListener('click', loadConversations);
      errWrap.append(p, btn);
      container.appendChild(errWrap);
      return;
    }

    if (state.conversations.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'chat-empty-card';
      const title = document.createElement('strong');
      title.className = 'chat-empty-card-title';
      title.textContent = i18n.noConversationsTitle || 'Bir arkadaşını bul 👋';
      const desc = document.createElement('p');
      desc.className = 'chat-empty-card-desc';
      desc.textContent = i18n.noConversationsDesc || '';
      empty.append(title, desc);
      container.appendChild(empty);
      return;
    }

    let animCount = 0;
    const maxAnim = (boot.limits && boot.limits.maxAnimatedDirectoryRings) || 12;

    for (const conv of state.conversations) {
      const other = conv.other || { id: conv.otherId, displayName: conv.otherId };
      const isActive = state.activeMode === 'dm' && state.activeOtherId === other.id;
      const hasUnread = Number(conv.unreadCount) > 0;
      const isAnimRing = other.ring && (other.ring.type === 'spin' || other.ring.type === 'pulse');
      const allowAnim = !isAnimRing || animCount < maxAnim;
      if (isAnimRing && allowAnim) animCount += 1;

      const rowWrap = document.createElement('div');
      rowWrap.className = `chat-conv-item${isActive ? ' is-active' : ''}${hasUnread ? ' has-unread' : ''}`;
      rowWrap.dataset.otherId = other.id;
      rowWrap.setAttribute('role', 'button');
      rowWrap.tabIndex = 0;

      const avatarBtn = document.createElement('button');
      avatarBtn.type = 'button';
      avatarBtn.className = 'chat-avatar-card-trigger';
      avatarBtn.setAttribute('aria-label', other.displayName);
      avatarBtn.appendChild(
        createRingAvatarEl({
          userId: other.id,
          avatarUrl: other.avatarUrl,
          displayName: other.displayName,
          ring: other.ring,
          sizePx: 42,
          thicknessPx: 2,
          allowAnimated: allowAnim,
        })
      );
      avatarBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        openMemberProfileCard(other.id, avatarBtn, other);
      });

      const body = document.createElement('div');
      body.className = 'chat-conv-body';

      const topRow = document.createElement('div');
      topRow.className = 'chat-conv-top';
      const nameEl = document.createElement('span');
      nameEl.className = 'chat-conv-name';
      nameEl.textContent = other.displayName;
      const timeEl = document.createElement('span');
      timeEl.className = 'chat-conv-time';
      timeEl.textContent = formatListTime(conv.lastActivityAt);
      topRow.append(nameEl, timeEl);

      const botRow = document.createElement('div');
      botRow.className = 'chat-conv-bottom';
      const previewEl = document.createElement('span');
      previewEl.className = 'chat-conv-preview';
      if (conv.lastMessage) {
        if (conv.lastMessage.deleted) {
          previewEl.classList.add('is-italic');
          previewEl.textContent = conv.lastMessage.text || i18n.msgDeleted;
        } else {
          const prefix = conv.lastMessage.from === selfId ? '✓ ' : '';
          const attNote =
            conv.lastMessage.attachmentCount > 0 && !conv.lastMessage.text
              ? `📎 (${conv.lastMessage.attachmentCount})`
              : '';
          previewEl.textContent = `${prefix}${conv.lastMessage.text || attNote}`;
        }
      }
      botRow.appendChild(previewEl);

      if (hasUnread) {
        const badge = document.createElement('span');
        badge.className = 'chat-unread-badge';
        badge.textContent = conv.unreadCount > 99 ? '99+' : String(conv.unreadCount);
        botRow.appendChild(badge);
      }

      body.append(topRow, botRow);
      rowWrap.append(avatarBtn, body);
      rowWrap.addEventListener('click', () => openConversation(other.id, other));
      rowWrap.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          openConversation(other.id, other);
        }
      });
      container.appendChild(rowWrap);
    }
  }

  let dirSearchTimer = null;
  async function searchDirectory(query) {
    const q = String(query || '').trim();
    if (!q) {
      if (els.directorySection) els.directorySection.hidden = true;
      if (els.searchClearBtn) els.searchClearBtn.hidden = true;
      return;
    }
    if (els.searchClearBtn) els.searchClearBtn.hidden = false;
    if (els.directorySection) els.directorySection.hidden = false;
    els.directoryList.replaceChildren();

    const loading = document.createElement('div');
    loading.className = 'chat-dir-status';
    loading.textContent = '…';
    els.directoryList.appendChild(loading);

    try {
      const data = await apiJson(`/sohbet/api/rehber?q=${encodeURIComponent(q)}&limit=40`);
      state.directoryItems = Array.isArray(data.items) ? data.items : [];
      renderDirectoryItems();
    } catch (_) {
      els.directoryList.replaceChildren();
      const errEl = document.createElement('div');
      errEl.className = 'chat-dir-status is-error';
      errEl.textContent = i18n.directoryError || 'Rehber yüklenemedi.';
      els.directoryList.appendChild(errEl);
    }
  }

  function renderDirectoryItems() {
    els.directoryList.replaceChildren();
    if (state.directoryItems.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'chat-dir-status';
      empty.textContent = i18n.noDirectoryResults || 'Kişi bulunamadı.';
      els.directoryList.appendChild(empty);
      return;
    }

    let animatedCount = 0;
    const maxAnim = (boot.limits && boot.limits.maxAnimatedDirectoryRings) || 12;

    for (const member of state.directoryItems) {
      const isAnim = member.ring && (member.ring.type === 'spin' || member.ring.type === 'pulse');
      const allowAnim = !isAnim || animatedCount < maxAnim;
      if (isAnim && allowAnim) animatedCount += 1;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chat-conv-item chat-dir-item';

      const rowWrap = document.createElement('div');
      rowWrap.className = 'chat-conv-item chat-dir-item';
      rowWrap.setAttribute('role', 'button');
      rowWrap.tabIndex = 0;

      const avatarBtn = document.createElement('button');
      avatarBtn.type = 'button';
      avatarBtn.className = 'chat-avatar-card-trigger';
      avatarBtn.setAttribute('aria-label', member.displayName);
      avatarBtn.appendChild(
        createRingAvatarEl({
          userId: member.id,
          avatarUrl: member.avatarUrl,
          displayName: member.displayName,
          ring: member.ring,
          sizePx: 42,
          thicknessPx: 2,
          allowAnimated: allowAnim,
        })
      );
      avatarBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        openMemberProfileCard(member.id, avatarBtn, member);
      });

      const body = document.createElement('div');
      body.className = 'chat-conv-body';
      const nameRow = document.createElement('div');
      nameRow.className = 'chat-dir-name-row';
      const nameEl = document.createElement('span');
      nameEl.className = 'chat-conv-name';
      nameEl.textContent = member.displayName;
      nameRow.append(nameEl, createIdentityBadgeEl(member.kind));
      body.appendChild(nameRow);

      if (member.robloxUsername) {
        const subEl = document.createElement('div');
        subEl.className = 'chat-conv-preview';
        subEl.textContent = `${i18n.robloxLabel || 'Roblox'}: ${member.robloxUsername}`;
        body.appendChild(subEl);
      }

      rowWrap.append(avatarBtn, body);
      const selectMember = () => {
        els.searchInput.value = '';
        els.directorySection.hidden = true;
        els.searchClearBtn.hidden = true;
        openConversation(member.id, member);
      };
      rowWrap.addEventListener('click', selectMember);
      rowWrap.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          selectMember();
        }
      });
      els.directoryList.appendChild(rowWrap);
    }
  }

  // ==========================================================================
  // 7) KONUŞMA / GRUP AÇMA, MESAJ AKIŞI, GÖRÜLDÜ VE SAYFALAMA
  // ==========================================================================
  function getActiveDraftKey() {
    if (state.activeMode === 'group' && state.activeGroupId) {
      return `group_${state.activeGroupId}`;
    }
    if (state.activeMode === 'dm' && state.activeOtherId) {
      return state.activeOtherId;
    }
    return null;
  }

  function saveCurrentDraft() {
    const key = getActiveDraftKey();
    if (!key || !els.messageInput) return;
    const val = els.messageInput.value;
    state.drafts.set(key, val);
    try {
      sessionStorage.setItem(`piyade_chat_draft_${key}`, val);
    } catch (_) {}
  }

  function restoreDraft(key) {
    if (!key) return;
    let draft = state.drafts.get(key);
    if (draft === undefined) {
      try {
        draft = sessionStorage.getItem(`piyade_chat_draft_${key}`) || '';
      } catch (_) {
        draft = '';
      }
    }
    els.messageInput.value = draft;
    autoResizeTextarea();
    updateComposerControls();
  }

  function renderMuteBannerIfNeeded() {
    const activeMute =
      state.activeSanction &&
      state.activeSanction.type === 'mute' &&
      (!state.activeSanction.expiresAt || state.activeSanction.expiresAt > Date.now());

    if (els.muteBar) {
      if (activeMute) {
        const untilStr = state.activeSanction.expiresAt
          ? new Date(state.activeSanction.expiresAt).toLocaleString(localeTag, {
              dateStyle: 'short',
              timeStyle: 'short',
            })
          : '—';
        const customReason =
          state.activeSanction.reasonText && String(state.activeSanction.reasonText).trim()
            ? (state.activeSanction.ruleCode
                ? `${state.activeSanction.ruleCode} — ${state.activeSanction.reasonText}`
                : state.activeSanction.reasonText)
            : '';
        const reasonLbl =
          customReason ||
          (i18n.reportCatLabels && i18n.reportCatLabels[state.activeSanction.reasonCategory]) ||
          state.activeSanction.reasonCategory ||
          '—';
        els.muteBarText.textContent = (i18n.muteBannerText || '')
          .replace('{until}', untilStr)
          .replace('{reason}', reasonLbl);
        els.muteBar.hidden = false;
      } else {
        els.muteBar.hidden = true;
      }
    }
    return Boolean(activeMute);
  }

  function renderThreadHeader() {
    const activeMute = renderMuteBannerIfNeeded();

    if (state.activeMode === 'group' && state.activeGroup) {
      const grp = state.activeGroup;
      els.headerAvatarSlot.replaceChildren(createGroupBrandAvatarEl(grp.avatarUrl, 40));
      els.headerName.replaceChildren();
      const titleSpan = document.createElement('span');
      titleSpan.textContent = `${grp.icon || '🌐'} ${grp.name}`;
      els.headerName.appendChild(titleSpan);
      if (state.isGroupAdmin) {
        els.headerName.appendChild(createGroupAdminBadgeEl());
      }
      const isMuted = Boolean(grp.muted);
      els.headerSub.textContent = isMuted
        ? `🔕 ${i18n.groupMutedBadge || 'Bildirimler sessizde'} • ${grp.description || ''}`
        : grp.description || '';
      els.headerSub.hidden = !els.headerSub.textContent;
      if (els.headerProfileBtn) {
        els.headerProfileBtn.classList.remove('is-clickable');
        els.headerProfileBtn.disabled = true;
      }
      if (els.menuMuteGroupBtn) {
        els.menuMuteGroupBtn.hidden = false;
        if (els.menuMuteGroupIcon) els.menuMuteGroupIcon.textContent = isMuted ? '🔔' : '🔕';
        if (els.menuMuteGroupLabel) {
          els.menuMuteGroupLabel.textContent = isMuted
            ? i18n.groupUnmuteBtn || 'Bildirimleri aç'
            : i18n.groupMuteBtn || 'Bildirimleri sessize al';
        }
      }
      if (els.menuBlockBtn) els.menuBlockBtn.hidden = true;
      if (els.menuReportBtn) els.menuReportBtn.hidden = true;

      els.blockedBar.hidden = true;
      els.composerShell.hidden = activeMute;
      return;
    }

    const other = state.activeOther;
    if (!other) return;
    els.headerAvatarSlot.replaceChildren(
      createRingAvatarEl({
        userId: other.id,
        avatarUrl: other.avatarUrl,
        displayName: other.displayName,
        ring: other.ring,
        sizePx: 40,
        thicknessPx: 3,
        allowAnimated: true,
      })
    );
    els.headerName.replaceChildren();
    const otherNameSpan = document.createElement('span');
    otherNameSpan.textContent = other.displayName || other.id;
    els.headerName.appendChild(otherNameSpan);
    if (other.isAdmin || other.isGroupAdmin) {
      els.headerName.appendChild(createGroupAdminBadgeEl());
    }
    els.headerSub.textContent = other.robloxUsername
      ? `${i18n.robloxLabel || 'Roblox'}: ${other.robloxUsername}`
      : other.kind === 'google'
        ? i18n.identityBadgeSite || 'Site Üyesi'
        : i18n.identityBadgeDiscord || 'Discord Üyesi';
    els.headerSub.hidden = !els.headerSub.textContent;
    if (els.headerProfileBtn) {
      els.headerProfileBtn.classList.add('is-clickable');
      els.headerProfileBtn.disabled = false;
    }
    if (els.menuMuteGroupBtn) els.menuMuteGroupBtn.hidden = true;
    if (els.menuBlockBtn) els.menuBlockBtn.hidden = false;
    if (els.menuReportBtn) els.menuReportBtn.hidden = false;

    if (els.menuBlockLabel) {
      els.menuBlockLabel.textContent = state.blockedState.byMe
        ? i18n.unblockUser || 'Engeli Kaldır'
        : i18n.blockUser || 'Üyeyi Engelle';
    }

    // Engel, susturma veya kapalı DM durumu
    if (activeMute) {
      els.blockedBar.hidden = true;
      els.composerShell.hidden = true;
    } else if (state.blockedState.byMe) {
      els.blockedBarText.textContent = i18n.blockedBannerMe || '';
      els.quickUnblockBtn.hidden = false;
      els.blockedBar.hidden = false;
      els.composerShell.hidden = true;
    } else if (state.blockedState.byOther) {
      els.blockedBarText.textContent = i18n.blockedBannerOther || '';
      els.quickUnblockBtn.hidden = true;
      els.blockedBar.hidden = false;
      els.composerShell.hidden = true;
    } else if (state.whoCanMessageOther === 'nobody') {
      els.blockedBarText.textContent = i18n.closedDmBanner || '';
      els.quickUnblockBtn.hidden = true;
      els.blockedBar.hidden = false;
      els.composerShell.hidden = true;
    } else {
      els.blockedBar.hidden = true;
      els.composerShell.hidden = false;
    }
  }

  async function openGroup(groupId, hintGroup = null) {
    const cleanGid = String(groupId || boot.defaultGroupId || 'genel').trim();
    if (!cleanGid) return;
    saveCurrentDraft();

    state.activeMode = 'group';
    state.activeGroupId = cleanGid;
    state.activeOtherId = null;
    state.activeOther = null;
    state.activeConvId = `group:${cleanGid}`;
    const existing = state.groups.find((g) => g.id === cleanGid);
    state.activeGroup = hintGroup || existing || { id: cleanGid, name: 'Genel Sohbet', icon: '🌐', avatarUrl: boot.brandIconUrl };
    state.messages = [];
    state.groupSenders = {};
    state.hasMoreOlder = false;
    state.pendingReadTs = 0;
    hideTypingIndicator();

    appEl.classList.add('is-thread-open');
    els.threadEmpty.hidden = true;
    els.threadActive.hidden = false;
    els.retentionPopover.hidden = true;
    closeHeaderMenu();
    closeEmojiPicker();
    renderThreadHeader();
    renderGroupsList();
    renderConversationsList();
    restoreDraft(`group_${cleanGid}`);

    try {
      const data = await apiJson(`/sohbet/api/grup/${encodeURIComponent(cleanGid)}/mesajlar?limit=40`);
      if (state.activeMode !== 'group' || state.activeGroupId !== cleanGid) return;
      state.activeConvId = data.convId;
      state.activeGroup = Object.assign({}, data.group || state.activeGroup, { muted: Boolean(data.muted) });
      state.isGroupAdmin = Boolean(data.isGroupAdmin);
      state.messages = Array.isArray(data.messages) ? data.messages : [];
      state.groupSenders = data.senders && typeof data.senders === 'object' ? data.senders : {};
      state.hasMoreOlder = Boolean(data.hasMore);
      state.myInitialLastRead = Number(data.state && data.state.myLastRead) || 0;
      state.canSeeOtherRead = false;
      state.otherLastRead = 0;
      state.otherLastDelivered = 0;
      state.missedBelowCount = 0;

      reconcileOutboxWithServerMessages('group', cleanGid, state.messages);
      mergeActiveOutboxIntoMessages();

      const listEntry = state.groups.find((g) => g.id === cleanGid);
      if (listEntry) listEntry.muted = Boolean(data.muted);

      renderThreadHeader();
      renderGroupsList();
      renderMessageThread({ animateLast: false, scrollToBottom: true });
      updateJumpToBottomButton();
      scheduleMarkVisibleMessagesRead();

      try {
        const url = new URL(window.location.href);
        url.searchParams.delete('kisi');
        window.history.replaceState({}, '', url.pathname + url.search);
      } catch (_) {}
    } catch (err) {
      if (!err || (!err.isNetworkError && !err.isTransient)) {
        showToast('Hata', (err && err.message) || 'Grup mesajları yüklenemedi.', { variant: 'danger' });
      }
    }
  }

  async function openConversation(otherId, hintMember = null) {
    if (!otherId || otherId === selfId) return;
    saveCurrentDraft();

    state.activeMode = 'dm';
    state.activeGroupId = null;
    state.activeGroup = null;
    state.activeOtherId = otherId;
    state.activeOther = hintMember || { id: otherId, displayName: otherId };
    state.messages = [];
    state.hasMoreOlder = false;
    state.pendingReadTs = 0;
    hideTypingIndicator();

    appEl.classList.add('is-thread-open');
    els.threadEmpty.hidden = true;
    els.threadActive.hidden = false;
    els.retentionPopover.hidden = true;
    closeHeaderMenu();
    closeEmojiPicker();
    renderThreadHeader();
    renderGroupsList();
    renderConversationsList();
    restoreDraft(otherId);

    try {
      const data = await apiJson(`/sohbet/api/sohbet/${encodeURIComponent(otherId)}/mesajlar?limit=40`);
      if (state.activeMode !== 'dm' || state.activeOtherId !== otherId) return;
      state.activeConvId = data.convId;
      state.activeOther = data.other || state.activeOther;
      state.messages = Array.isArray(data.messages) ? data.messages : [];
      state.hasMoreOlder = Boolean(data.hasMore);
      state.canSeeOtherRead = Boolean(data.canSeeOtherRead);
      state.otherLastRead = Number(data.state && data.state.otherLastRead) || 0;
      state.otherLastDelivered = Number(data.state && data.state.otherLastDelivered) || 0;
      state.myInitialLastRead = Number(data.state && data.state.myLastRead) || 0;
      state.blockedState = data.blocked || { byMe: false, byOther: false, any: false };
      state.whoCanMessageOther = data.whoCanMessageOther || 'everyone';
      state.missedBelowCount = 0;

      reconcileOutboxWithServerMessages('dm', otherId, state.messages);
      mergeActiveOutboxIntoMessages();

      renderThreadHeader();
      renderMessageThread({ animateLast: false, scrollToBottom: true });
      updateJumpToBottomButton();
      scheduleMarkVisibleMessagesRead();

      try {
        const url = new URL(window.location.href);
        url.searchParams.set('kisi', otherId);
        window.history.replaceState({}, '', url.pathname + url.search);
      } catch (_) {}
    } catch (err) {
      if (!err || (!err.isNetworkError && !err.isTransient)) {
        showToast('Hata', (err && err.message) || 'Mesajlar yüklenemedi.', { variant: 'danger' });
      }
    }
  }

  async function loadOlderMessages() {
    const isGroup = state.activeMode === 'group' && state.activeGroupId;
    const isDm = state.activeMode === 'dm' && state.activeOtherId;
    if ((!isGroup && !isDm) || !state.hasMoreOlder || state.loadingOlder || state.messages.length === 0) return;
    state.loadingOlder = true;
    els.loadOlderBtn.disabled = true;
    els.loadOlderBtn.textContent = i18n.loadingOlder || 'Yükleniyor…';

    const firstId = state.messages[0].id;
    const prevScrollHeight = els.messagesScroll.scrollHeight;
    const url = isGroup
      ? `/sohbet/api/grup/${encodeURIComponent(state.activeGroupId)}/mesajlar?before=${encodeURIComponent(firstId)}&limit=40`
      : `/sohbet/api/sohbet/${encodeURIComponent(state.activeOtherId)}/mesajlar?before=${encodeURIComponent(firstId)}&limit=40`;

    try {
      const data = await apiJson(url);
      if (isGroup && data.senders && typeof data.senders === 'object') {
        Object.assign(state.groupSenders, data.senders);
      }
      const older = Array.isArray(data.messages) ? data.messages : [];
      state.hasMoreOlder = Boolean(data.hasMore);
      if (older.length > 0) {
        const existingIds = new Set(state.messages.map((m) => m.id));
        const uniqueOlder = older.filter((m) => !existingIds.has(m.id));
        state.messages = uniqueOlder.concat(state.messages);
        renderMessageThread({ animateLast: false, scrollToBottom: false });
        const delta = els.messagesScroll.scrollHeight - prevScrollHeight;
        els.messagesScroll.scrollTop = Math.max(0, delta);
      }
    } catch (_) {}

    state.loadingOlder = false;
    els.loadOlderBtn.disabled = false;
    els.loadOlderBtn.textContent = i18n.loadOlderBtn || 'Daha eski mesajları yükle';
    els.loadOlderWrap.hidden = !state.hasMoreOlder;
  }

  // Mesaj okuma IntersectionObserver
  const msgReadObserver =
    typeof window.IntersectionObserver === 'function'
      ? new IntersectionObserver(
          (entries) => {
            if (document.visibilityState !== 'visible') return;
            let maxVisibleTs = 0;
            for (const entry of entries) {
              if (!entry.isIntersecting) continue;
              const ts = Number(entry.target.dataset.msgTs) || 0;
              if (ts > maxVisibleTs) maxVisibleTs = ts;
            }
            if (maxVisibleTs > 0) {
              queueMarkRead(maxVisibleTs);
            }
          },
          { root: els.messagesScroll, threshold: 0.45 }
        )
      : null;

  function queueMarkRead(upToTs) {
    const isGroup = state.activeMode === 'group' && state.activeGroupId;
    const isDm = state.activeMode === 'dm' && state.activeOtherId;
    if ((!isGroup && !isDm) || !upToTs || document.visibilityState !== 'visible') return;
    if (upToTs <= state.pendingReadTs) return;
    state.pendingReadTs = upToTs;
    clearTimeout(state.readDebounceTimer);
    state.readDebounceTimer = setTimeout(async () => {
      const modeSnap = state.activeMode;
      const targetGroup = state.activeGroupId;
      const targetOther = state.activeOtherId;
      const tsToSend = state.pendingReadTs;
      if (!tsToSend) return;
      try {
        if (modeSnap === 'group' && targetGroup) {
          const res = await apiJson(`/sohbet/api/grup/${encodeURIComponent(targetGroup)}/okundu`, {
            method: 'POST',
            body: { upTo: tsToSend },
          });
          emitUnreadGlobal(res.unread || 0);
          const grp = state.groups.find((g) => g.id === targetGroup);
          if (grp) {
            grp.unreadCount = 0;
            renderGroupsList();
          }
        } else if (modeSnap === 'dm' && targetOther) {
          const res = await apiJson(`/sohbet/api/sohbet/${encodeURIComponent(targetOther)}/okundu`, {
            method: 'POST',
            body: { upTo: tsToSend },
          });
          emitUnreadGlobal(res.unread || 0);
          const conv = state.conversations.find((c) => c.other && c.other.id === targetOther);
          if (conv) {
            conv.unreadCount = 0;
            renderConversationsList();
          }
        }
      } catch (_) {}
    }, 220);
  }

  function scheduleMarkVisibleMessagesRead() {
    if (document.visibilityState !== 'visible') return;
    if (!state.activeOtherId && !state.activeGroupId) return;
    const latestOther = [...state.messages].reverse().find((m) => m.from !== selfId && !m.deleted);
    if (latestOther && !msgReadObserver) {
      queueMarkRead(latestOther.ts);
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && (state.activeOtherId || state.activeGroupId)) {
      const latestOther = [...state.messages].reverse().find((m) => m.from !== selfId && !m.deleted);
      if (latestOther) {
        queueMarkRead(latestOther.ts);
      }
    }
  });

  function getLastOwnMessageId() {
    for (let i = state.messages.length - 1; i >= 0; i -= 1) {
      const m = state.messages[i];
      if (m.from === selfId && !m.deleted && !m.system) return m.id;
    }
    return null;
  }

  function closeActiveMessageMenu() {
    if (!state.openMsgMenuWrap) return;
    const { wrap, btn, popover } = state.openMsgMenuWrap;
    if (wrap) wrap.classList.remove('is-menu-open');
    if (btn) btn.setAttribute('aria-expanded', 'false');
    if (popover) popover.hidden = true;
    state.openMsgMenuWrap = null;
  }

  function resolveMessageSender(msg) {
    if (msg.from === selfId) {
      const serverAdmin = typeof msg.isAdmin === 'boolean' ? msg.isAdmin : state.isGroupAdmin;
      return {
        id: selfId,
        kind: boot.selfKind || 'discord',
        isAdmin: Boolean(serverAdmin),
        isGroupAdmin: Boolean(serverAdmin),
        displayName: boot.selfName || selfId,
        avatarUrl: boot.selfAvatarUrl || null,
        ring: state.profile.effectiveRing,
      };
    }
    if (state.activeMode === 'group') {
      const fromMap = (state.groupSenders && state.groupSenders[msg.from]) || null;
      const resolvedAdmin =
        typeof msg.isAdmin === 'boolean'
          ? msg.isAdmin
          : Boolean(fromMap && (fromMap.isAdmin || fromMap.isGroupAdmin));
      return Object.assign(
        {
          id: msg.from,
          kind: String(msg.from || '').startsWith('g_m_') ? 'google' : 'discord',
          displayName: msg.from,
          avatarUrl: null,
          ring: null,
        },
        fromMap || {},
        {
          isAdmin: resolvedAdmin,
          isGroupAdmin: resolvedAdmin,
        }
      );
    }
    const other = state.activeOther || { id: msg.from, displayName: msg.from, avatarUrl: null, ring: null };
    const resolvedOtherAdmin =
      typeof msg.isAdmin === 'boolean' ? msg.isAdmin : Boolean(other.isAdmin || other.isGroupAdmin);
    return Object.assign({}, other, {
      isAdmin: resolvedOtherAdmin,
      isGroupAdmin: resolvedOtherAdmin,
    });
  }

  function buildMessageActionMenu({ msg, isSelf, isGroupMode }) {
    const items = [];
    if (isSelf) {
      items.push({
        icon: '🗑️',
        label: i18n.deleteMsgBtn || 'Mesajı sil',
        danger: true,
        action: () => handleDeleteMessage(msg.id, false),
      });
    } else {
      if (isGroupMode && state.isGroupAdmin) {
        items.push({
          icon: '🗑️',
          label: i18n.deleteMsgBtn || 'Mesajı sil',
          danger: true,
          action: () => handleDeleteMessage(msg.id, true),
        });
      }
      items.push({
        icon: '🚩',
        label: i18n.reportBtn || 'Raporla',
        danger: false,
        action: () => {
          if (isGroupMode) {
            openReportModal({ groupId: state.activeGroupId, otherId: msg.from, msgId: msg.id });
          } else {
            openReportModal({ otherId: state.activeOtherId, msgId: msg.id });
          }
        },
      });
    }

    if (items.length === 0) return null;

    const actions = document.createElement('div');
    actions.className = 'chat-msg-actions';

    const menuBtn = document.createElement('button');
    menuBtn.type = 'button';
    menuBtn.className = 'chat-msg-menu-btn';
    menuBtn.textContent = '⋯';
    menuBtn.title = i18n.msgMenuBtn || 'Mesaj seçenekleri';
    menuBtn.setAttribute('aria-label', i18n.msgMenuBtn || 'Mesaj seçenekleri');
    menuBtn.setAttribute('aria-haspopup', 'menu');
    menuBtn.setAttribute('aria-expanded', 'false');

    const popover = document.createElement('div');
    popover.className = 'chat-msg-popover';
    popover.setAttribute('role', 'menu');
    popover.hidden = true;

    for (const it of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `chat-msg-popover-item${it.danger ? ' chat-msg-popover-item--danger' : ''}`;
      btn.setAttribute('role', 'menuitem');
      btn.textContent = `${it.icon} ${it.label}`;
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        closeActiveMessageMenu();
        it.action();
      });
      popover.appendChild(btn);
    }

    const openThisMenu = () => {
      const alreadyOpen = !popover.hidden;
      closeActiveMessageMenu();
      if (!alreadyOpen) {
        popover.hidden = false;
        menuBtn.setAttribute('aria-expanded', 'true');
        actions.classList.add('is-menu-open');
        state.openMsgMenuWrap = { wrap: actions, btn: menuBtn, popover };
      }
    };

    menuBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      openThisMenu();
    });

    actions.append(menuBtn, popover);
    return { actions, openMenu: openThisMenu };
  }

  function buildMessageRowEl(msg, { isGroupStart, isGroupEnd, isLastOwn, animate = false, fromTyping = false }) {
    const isSelf = msg.from === selfId;
    const isGroupMode = state.activeMode === 'group';
    const sender = resolveMessageSender(msg);

    const row = document.createElement('div');
    row.className = `chat-msg-row ${isSelf ? 'is-self' : 'is-other'}${isGroupMode ? ' is-in-group' : ''}${isGroupStart ? ' is-group-start' : ' is-group-mid'}${isGroupEnd ? ' is-group-end' : ''}`;
    row.dataset.msgId = msg.id;
    row.dataset.msgTs = String(msg.ts || 0);

    if (!isSelf && !msg.deleted && msgReadObserver) {
      msgReadObserver.observe(row);
    }

    // Sol tarafta karşı tarafın halkalı avatarı (tıklanınca Nebula Profil Kartı açılır)
    if (!isSelf) {
      const avSlot = document.createElement('div');
      avSlot.className = 'chat-msg-avatar-slot';
      const showAvatar = isGroupMode ? isGroupStart : isGroupEnd;
      if (showAvatar && sender && sender.id && !msg.system) {
        const avBtn = document.createElement('button');
        avBtn.type = 'button';
        avBtn.className = 'chat-avatar-card-trigger';
        avBtn.setAttribute('aria-label', sender.displayName || sender.id);
        avBtn.appendChild(
          createRingAvatarEl({
            userId: sender.id,
            avatarUrl: sender.avatarUrl,
            displayName: sender.displayName,
            ring: sender.ring,
            sizePx: isGroupMode ? 32 : 28,
            thicknessPx: 2,
            allowAnimated: false,
          })
        );
        avBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          openMemberProfileCard(sender.id, avBtn, sender);
        });
        avSlot.appendChild(avBtn);
      }
      row.appendChild(avSlot);
    }

    const col = document.createElement('div');
    col.className = 'chat-msg-col';

    // Grup sohbetinde her gönderen kümesinin üstünde: Ad + 👑 Yönetici (ÖNCE!) + Kimlik Rozeti
    if (isGroupMode && isGroupStart && !msg.system && sender && sender.id) {
      const senderHead = document.createElement('div');
      senderHead.className = `chat-group-sender-head${isSelf ? ' is-self' : ''}`;

      const nameBtn = document.createElement('button');
      nameBtn.type = 'button';
      nameBtn.className = 'chat-msg-sender-btn';
      nameBtn.textContent = sender.displayName || sender.id;
      nameBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        openMemberProfileCard(sender.id, nameBtn, sender);
      });

      senderHead.appendChild(nameBtn);
      if (sender.isAdmin) {
        senderHead.appendChild(createGroupAdminBadgeEl());
      }
      senderHead.appendChild(createIdentityBadgeEl(sender.kind));
      col.appendChild(senderHead);
    }

    const bubbleWrap = document.createElement('div');
    bubbleWrap.className = 'chat-bubble-wrap';

    const canShowMenu = !msg.deleted && !msg.pending && !msg.system && msg.outboxStatus !== 'failed';
    const menuBundle = canShowMenu ? buildMessageActionMenu({ msg, isSelf, isGroupMode }) : null;

    if (isSelf && menuBundle) {
      bubbleWrap.appendChild(menuBundle.actions);
    }

    const isFailedOutbox = msg.outboxStatus === 'failed';
    const bubble = document.createElement('div');
    bubble.className = `chat-bubble${isSelf ? ' chat-bubble--self' : ' chat-bubble--other'}${msg.deleted ? ' chat-bubble--deleted' : ''}${msg.system ? ' chat-bubble--system' : ''}${isFailedOutbox ? ' chat-bubble--failed' : ''}`;

    // Mobilde uzun basma ile "⋯" eylem menüsünü aç
    if (menuBundle) {
      let longPressTimer = null;
      const cancelLongPress = () => {
        if (longPressTimer !== null) {
          clearTimeout(longPressTimer);
          longPressTimer = null;
        }
      };
      bubble.addEventListener(
        'touchstart',
        () => {
          cancelLongPress();
          longPressTimer = setTimeout(() => {
            longPressTimer = null;
            menuBundle.openMenu();
          }, 450);
        },
        { passive: true }
      );
      bubble.addEventListener('touchmove', cancelLongPress, { passive: true });
      bubble.addEventListener('touchend', cancelLongPress, { passive: true });
      bubble.addEventListener('touchcancel', cancelLongPress, { passive: true });
    }

    if (msg.deleted) {
      const delText = document.createElement('span');
      delText.className = 'chat-msg-deleted-text';
      delText.textContent = msg.modRemoved
        ? i18n.msgModRemoved
        : msg.adminRemoved
          ? i18n.msgAdminRemoved
          : i18n.msgDeleted;
      bubble.appendChild(delText);
    } else {
      if (msg.text) {
        const textEl = document.createElement('div');
        textEl.className = `chat-msg-text${isJumboEmojiOnly(msg.text) ? ' chat-msg-text--jumbo' : ''}`;
        appendSafeLinkedText(textEl, msg.text);
        bubble.appendChild(textEl);
      }

      if (
        Array.isArray(msg.attachments) &&
        msg.attachments.length > 0 &&
        window.PiyadeChatAttachments &&
        typeof window.PiyadeChatAttachments.renderBubbleAttachments === 'function'
      ) {
        window.PiyadeChatAttachments.renderBubbleAttachments(bubble, msg);
      }
    }

    // Zaman damgası + durum tiki (grupta teslim/görüldü tiki YOKTUR)
    const meta = document.createElement('div');
    meta.className = 'chat-msg-meta';
    const timeSpan = document.createElement('span');
    timeSpan.className = 'chat-msg-time';
    timeSpan.textContent = formatTimeHHMM(msg.ts);
    timeSpan.title = formatDaysUntilExpiry(msg.ts);
    meta.appendChild(timeSpan);

    if (isSelf && !msg.deleted) {
      if (isFailedOutbox) {
        const failSpan = document.createElement('span');
        failSpan.className = 'chat-msg-tick chat-msg-tick--failed';
        failSpan.textContent = `⚠️ ${i18n.outboxFailed || 'Gönderilemedi'}`;
        meta.appendChild(failSpan);
      } else if (msg.pending) {
        const tickSpan = document.createElement('span');
        tickSpan.className = 'chat-msg-tick chat-msg-tick--sending';
        tickSpan.textContent = i18n.outboxSending || i18n.statusSending || '⏳ gönderiliyor';
        meta.appendChild(tickSpan);
      } else if (!isGroupMode) {
        const tickSpan = document.createElement('span');
        tickSpan.className = 'chat-msg-tick';
        tickSpan.textContent =
          state.otherLastDelivered >= msg.ts ? i18n.statusDelivered || '✓✓' : i18n.statusSent || '✓';
        meta.appendChild(tickSpan);
      }
    }

    bubble.appendChild(meta);
    bubbleWrap.appendChild(bubble);

    if (!isSelf && menuBundle) {
      bubbleWrap.appendChild(menuBundle.actions);
    }

    col.appendChild(bubbleWrap);

    // Kalıcı 4xx hatasında balonun altında satır içi "Tekrar dene / Sil" eylemleri
    if (isSelf && isFailedOutbox && msg.clientId) {
      const outboxRow = document.createElement('div');
      outboxRow.className = 'chat-msg-outbox-actions';

      if (msg.outboxError) {
        const errSpan = document.createElement('span');
        errSpan.className = 'chat-msg-outbox-err';
        errSpan.textContent = msg.outboxError;
        outboxRow.appendChild(errSpan);
      }

      const retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.className = 'chat-outbox-btn';
      retryBtn.textContent = `↻ ${i18n.outboxRetry || 'Tekrar dene'}`;
      retryBtn.addEventListener('click', () => retryOutboxItem(msg.clientId));

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'chat-outbox-btn chat-outbox-btn--danger';
      delBtn.textContent = `🗑️ ${i18n.outboxDelete || 'Sil'}`;
      delBtn.addEventListener('click', () => removeOutboxItem(msg.clientId));

      outboxRow.append(retryBtn, delBtn);
      col.appendChild(outboxRow);
    }

    // Instagram tarzı: "Görüldü ✓ HH:MM" yalnızca DM'de ve gönderenin EN SON mesajının altında (grupta YOK)
    if (!isGroupMode && isSelf && isLastOwn && state.canSeeOtherRead && state.otherLastRead >= msg.ts && !msg.pending && !isFailedOutbox) {
      const seenEl = document.createElement('div');
      seenEl.className = 'chat-msg-seen';
      seenEl.textContent = (i18n.statusSeen || 'Görüldü ✓ {time}').replace(
        '{time}',
        formatTimeHHMM(state.otherLastRead)
      );
      col.appendChild(seenEl);
    }

    row.appendChild(col);

    if (animate) {
      requestAnimationFrame(() => animateBubblePop(bubble, isSelf, { fromTyping }));
    }

    return row;
  }

  function renderMessageThread({ animateLast = false, fromTyping = false, scrollToBottom = false } = {}) {
    if (msgReadObserver) msgReadObserver.disconnect();
    els.messagesList.replaceChildren();
    els.loadOlderWrap.hidden = !state.hasMoreOlder;

    const lastOwnId = getLastOwnMessageId();
    let lastDateKey = '';
    let unreadDividerInserted = false;

    for (let i = 0; i < state.messages.length; i += 1) {
      const msg = state.messages[i];
      const prev = i > 0 ? state.messages[i - 1] : null;
      const next = i < state.messages.length - 1 ? state.messages[i + 1] : null;

      // Gün ayırıcısı
      const d = new Date(msg.ts);
      const dateKey = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
      if (dateKey !== lastDateKey) {
        lastDateKey = dateKey;
        const divEl = document.createElement('div');
        divEl.className = 'chat-date-divider';
        const span = document.createElement('span');
        span.textContent = getDateDividerLabel(msg.ts);
        divEl.appendChild(span);
        els.messagesList.appendChild(divEl);
      }

      // Okunmamış ayırıcısı (yalnızca sohbet ilk açıldığında varsa)
      if (
        !unreadDividerInserted &&
        state.myInitialLastRead > 0 &&
        msg.from !== selfId &&
        !msg.deleted &&
        msg.ts > state.myInitialLastRead
      ) {
        unreadDividerInserted = true;
        const uDiv = document.createElement('div');
        uDiv.className = 'chat-unread-divider';
        const uSpan = document.createElement('span');
        uSpan.textContent = i18n.unreadDivider || 'Okunmamış mesajlar';
        uDiv.appendChild(uSpan);
        els.messagesList.appendChild(uDiv);
      }

      const sameAsPrev =
        prev &&
        prev.from === msg.from &&
        !prev.deleted &&
        !msg.deleted &&
        msg.ts - prev.ts < 180000 &&
        new Date(prev.ts).getDate() === d.getDate();
      const sameAsNext =
        next &&
        next.from === msg.from &&
        !next.deleted &&
        !msg.deleted &&
        next.ts - msg.ts < 180000 &&
        new Date(next.ts).getDate() === d.getDate();

      const isLastMsg = i === state.messages.length - 1;
      const rowEl = buildMessageRowEl(msg, {
        isGroupStart: !sameAsPrev,
        isGroupEnd: !sameAsNext,
        isLastOwn: msg.id === lastOwnId,
        animate: animateLast && isLastMsg,
        fromTyping: animateLast && isLastMsg && fromTyping,
      });

      els.messagesList.appendChild(rowEl);
    }

    if (scrollToBottom) {
      scrollThreadToBottom(animateLast);
    }
  }

  function scrollThreadToBottom(smooth = false) {
    if (!els.messagesScroll) return;
    state.missedBelowCount = 0;
    const behavior = smooth && !prefersReducedMotion() ? 'smooth' : 'auto';
    try {
      els.messagesScroll.scrollTo({ top: els.messagesScroll.scrollHeight, behavior });
    } catch (_) {
      els.messagesScroll.scrollTop = els.messagesScroll.scrollHeight;
    }
    updateJumpToBottomButton();
  }

  function isScrolledNearBottom() {
    if (!els.messagesScroll) return true;
    const { scrollTop, scrollHeight, clientHeight } = els.messagesScroll;
    return scrollHeight - scrollTop - clientHeight < 140;
  }

  function updateJumpToBottomButton() {
    if (!els.jumpToBottomBtn || !els.messagesScroll) return;
    const { scrollTop, scrollHeight, clientHeight } = els.messagesScroll;
    const distFromBottom = scrollHeight - scrollTop - clientHeight;
    const shouldShow = distFromBottom > 180;
    if (!shouldShow) {
      state.missedBelowCount = 0;
    }
    els.jumpToBottomBtn.hidden = !shouldShow;
    if (els.jumpBottomCount) {
      if (state.missedBelowCount > 0) {
        els.jumpBottomCount.textContent = state.missedBelowCount > 99 ? '99+' : String(state.missedBelowCount);
        els.jumpBottomCount.hidden = false;
      } else {
        els.jumpBottomCount.hidden = true;
      }
    }
  }

  // ==========================================================================
  // 8) ÇEVRİMDIŞI KUYRUK (OUTBOX — sessionStorage), MESAJ GÖNDERME VE SİLME
  // ==========================================================================
  const OUTBOX_STORAGE_KEY = `piyade_chat_outbox_v1_${selfId || 'anon'}`;

  function loadOutboxFromStorage() {
    try {
      const raw = JSON.parse(sessionStorage.getItem(OUTBOX_STORAGE_KEY) || '[]');
      if (Array.isArray(raw)) {
        state.outbox = raw
          .filter((x) => x && typeof x.clientId === 'string' && typeof x.text === 'string' && x.targetId)
          .slice(0, 50)
          .map((x) => ({
            clientId: String(x.clientId),
            mode: x.mode === 'group' ? 'group' : 'dm',
            targetId: String(x.targetId),
            text: String(x.text),
            ts: Number(x.ts) || Date.now(),
            status: x.status === 'failed' ? 'failed' : 'queued',
            error: typeof x.error === 'string' ? x.error : '',
          }));
      }
    } catch (_) {
      state.outbox = [];
    }
    syncOfflineQueuedBadge();
  }

  function saveOutboxToStorage() {
    try {
      const clean = state.outbox.slice(0, 50).map((x) => ({
        clientId: x.clientId,
        mode: x.mode,
        targetId: x.targetId,
        text: x.text,
        ts: x.ts,
        status: x.status === 'failed' ? 'failed' : 'queued',
        error: x.error || '',
      }));
      sessionStorage.setItem(OUTBOX_STORAGE_KEY, JSON.stringify(clean));
    } catch (_) {}
    syncOfflineQueuedBadge();
  }

  function syncOfflineQueuedBadge() {
    const queuedCount = state.outbox.filter((x) => x.status !== 'failed').length;
    if (state.offlineIndicator && typeof state.offlineIndicator.setQueuedCount === 'function') {
      state.offlineIndicator.setQueuedCount(queuedCount);
    }
  }

  function outboxItemToBubbleMsg(item) {
    return {
      id: `tmp_${item.clientId}`,
      from: selfId,
      ts: item.ts,
      text: item.text,
      attachments: [],
      clientId: item.clientId,
      pending: item.status !== 'failed',
      outboxStatus: item.status,
      outboxError: item.error || '',
      isAdmin: state.isGroupAdmin,
      deleted: false,
    };
  }

  function reconcileOutboxWithServerMessages(mode, targetId, serverMessages) {
    if (!Array.isArray(serverMessages) || state.outbox.length === 0) return;
    const serverClientIds = new Set(serverMessages.map((m) => m && m.clientId).filter(Boolean));
    const beforeLen = state.outbox.length;
    state.outbox = state.outbox.filter(
      (item) => !(item.mode === mode && item.targetId === targetId && serverClientIds.has(item.clientId))
    );
    if (state.outbox.length !== beforeLen) {
      saveOutboxToStorage();
    }
  }

  function mergeActiveOutboxIntoMessages() {
    const mode = state.activeMode;
    const targetId = mode === 'group' ? state.activeGroupId : mode === 'dm' ? state.activeOtherId : null;
    if (!mode || !targetId) return;

    const existingClientIds = new Set(state.messages.map((m) => m && m.clientId).filter(Boolean));
    let changed = false;
    for (const item of state.outbox) {
      if (item.mode === mode && item.targetId === targetId && !existingClientIds.has(item.clientId)) {
        state.messages.push(outboxItemToBubbleMsg(item));
        existingClientIds.add(item.clientId);
        changed = true;
      }
    }
    if (changed) {
      state.messages.sort((a, b) => (Number(a.ts) || 0) - (Number(b.ts) || 0));
    }
  }

  function syncOutboxItemIntoActiveThread(item, serverMsg = null) {
    const isSameThread =
      (item.mode === 'group' && state.activeMode === 'group' && state.activeGroupId === item.targetId) ||
      (item.mode === 'dm' && state.activeMode === 'dm' && state.activeOtherId === item.targetId);
    if (!isSameThread) return;

    const idx = state.messages.findIndex(
      (m) => m.id === `tmp_${item.clientId}` || (m.clientId && m.clientId === item.clientId)
    );
    if (serverMsg) {
      if (idx >= 0) {
        state.messages[idx] = serverMsg;
      } else {
        state.messages.push(serverMsg);
      }
    } else if (idx >= 0) {
      state.messages[idx] = outboxItemToBubbleMsg(item);
    }
    renderMessageThread({ animateLast: false, scrollToBottom: false });
  }

  async function flushOutboxQueue() {
    if (state.outboxFlushing) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const pendingList = state.outbox.filter((x) => x.status === 'queued');
    if (pendingList.length === 0) return;

    state.outboxFlushing = true;
    try {
      // Sıralı (FIFO) gönderim — aynı clientId ile tekilleştirme korunur
      for (const item of pendingList) {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) break;
        const liveItem = state.outbox.find((x) => x.clientId === item.clientId);
        if (!liveItem || liveItem.status !== 'queued') continue;

        const isGroup = liveItem.mode === 'group';
        const endpoint = isGroup
          ? `/sohbet/api/grup/${encodeURIComponent(liveItem.targetId)}/mesaj`
          : `/sohbet/api/sohbet/${encodeURIComponent(liveItem.targetId)}/mesaj`;

        try {
          const data = await apiJson(endpoint, {
            method: 'POST',
            body: { text: liveItem.text, clientId: liveItem.clientId },
          });

          state.outbox = state.outbox.filter((x) => x.clientId !== liveItem.clientId);
          saveOutboxToStorage();

          if (isGroup && data.sender && data.sender.id) {
            state.groupSenders[data.sender.id] = data.sender;
          }
          if (!isGroup && data.delivered && data.message && state.activeMode === 'dm' && state.activeOtherId === liveItem.targetId) {
            state.otherLastDelivered = Math.max(state.otherLastDelivered, data.message.ts);
          }
          if (data.message) {
            syncOutboxItemIntoActiveThread(liveItem, data.message);
          }
          loadConversations();
        } catch (err) {
          if (err && err.status === 401) {
            break;
          }
          if (!err || err.isNetworkError || err.isTransient) {
            // Ağ kopuk / geçici 5xx: kuyrukta sessizce tut, sırayı bozma
            break;
          }
          // Kalıcı 4xx: balonun altında Tekrar dene / Sil göster
          liveItem.status = 'failed';
          liveItem.error = err.message || i18n.outboxFailed || 'Gönderilemedi';
          saveOutboxToStorage();
          syncOutboxItemIntoActiveThread(liveItem, null);
        }
      }
    } finally {
      state.outboxFlushing = false;
      syncOfflineQueuedBadge();
    }
  }

  function retryOutboxItem(clientId) {
    const item = state.outbox.find((x) => x.clientId === clientId);
    if (!item) return;
    item.status = 'queued';
    item.error = '';
    saveOutboxToStorage();
    syncOutboxItemIntoActiveThread(item, null);
    flushOutboxQueue();
  }

  function removeOutboxItem(clientId) {
    state.outbox = state.outbox.filter((x) => x.clientId !== clientId);
    saveOutboxToStorage();
    state.messages = state.messages.filter((m) => m.id !== `tmp_${clientId}` && m.clientId !== clientId);
    renderMessageThread({ animateLast: false, scrollToBottom: false });
  }
  function generateClientId() {
    return `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  }

  function autoResizeTextarea() {
    const ta = els.messageInput;
    if (!ta) return;
    ta.style.height = 'auto';
    const maxHeight = 144; // ~6 satır
    ta.style.height = `${Math.min(maxHeight, Math.max(40, ta.scrollHeight))}px`;
  }

  function updateComposerControls() {
    const val = els.messageInput ? els.messageInput.value : '';
    const trimmed = val.trim();
    const maxLen = (boot.limits && boot.limits.maxMessageLength) || 4000;
    const hasPendingAttachments =
      window.PiyadeChatAttachments &&
      typeof window.PiyadeChatAttachments.hasPendingFiles === 'function' &&
      window.PiyadeChatAttachments.hasPendingFiles();
    if (els.sendBtn) {
      els.sendBtn.disabled = (!trimmed && !hasPendingAttachments) || val.length > maxLen;
    }
    if (els.charCounter) {
      if (val.length >= maxLen - 400) {
        els.charCounter.textContent = `${val.length}/${maxLen}`;
        els.charCounter.hidden = false;
      } else {
        els.charCounter.hidden = true;
      }
    }
  }

  async function handleSendMessage(ev) {
    if (ev) ev.preventDefault();
    const isGroup = state.activeMode === 'group' && Boolean(state.activeGroupId);
    const isDm = state.activeMode === 'dm' && Boolean(state.activeOtherId);
    if (!isGroup && !isDm) return;

    const targetGroupId = isGroup ? state.activeGroupId : null;
    const targetOtherId = isDm ? state.activeOtherId : null;
    const draftKey = getActiveDraftKey();
    const text = els.messageInput.value.trim();
    const maxLen = (boot.limits && boot.limits.maxMessageLength) || 4000;
    const attHelper = window.PiyadeChatAttachments || null;
    if (attHelper && typeof attHelper.isUploading === 'function' && attHelper.isUploading()) {
      return;
    }
    const readyFiles =
      attHelper && typeof attHelper.getReadyFiles === 'function' ? attHelper.getReadyFiles() : [];
    const attachmentIds = readyFiles.map((f) => f.id);

    if (!text && attachmentIds.length === 0) return;
    if (text.length > maxLen) {
      showToast('Uyarı', i18n.errTextTooLong || 'Mesaj çok uzun.', { variant: 'warning' });
      return;
    }

    const clientId = generateClientId();
    const tempId = `tmp_${clientId}`;
    const nowTs = Date.now();
    const isTextOnly = attachmentIds.length === 0;

    els.messageInput.value = '';
    if (attHelper && typeof attHelper.clearAll === 'function' && !isTextOnly) {
      attHelper.clearAll();
    }
    if (draftKey) {
      state.drafts.set(draftKey, '');
      try {
        sessionStorage.removeItem(`piyade_chat_draft_${draftKey}`);
      } catch (_) {}
    }
    autoResizeTextarea();
    updateComposerControls();
    closeEmojiPicker();

    // Salt metin mesajları: kalıcı sessionStorage kuyruğuna yaz ve çevrimdışıyken bile "⏳ gönderiliyor" olarak göster
    if (isTextOnly) {
      const outboxEntry = {
        clientId,
        mode: isGroup ? 'group' : 'dm',
        targetId: isGroup ? targetGroupId : targetOtherId,
        text,
        ts: nowTs,
        status: 'queued',
        error: '',
      };
      state.outbox.push(outboxEntry);
      saveOutboxToStorage();

      state.messages.push(outboxItemToBubbleMsg(outboxEntry));
      playChatSound('send');
      renderMessageThread({ animateLast: true, scrollToBottom: true });

      const rtSnap = window.PiyadeRealtime && typeof window.PiyadeRealtime.getState === 'function'
        ? window.PiyadeRealtime.getState()
        : null;
      const isCurrentlyOffline =
        (typeof navigator !== 'undefined' && navigator.onLine === false) ||
        (rtSnap && rtSnap.status === 'offline');

      if (!isCurrentlyOffline) {
        flushOutboxQueue();
      }
      return;
    }

    // Dosya ekli mesajlar (dosyalar sessionStorage'a yazılmaz)
    const tempMsg = {
      id: tempId,
      from: selfId,
      ts: nowTs,
      text,
      attachments: readyFiles.slice(),
      clientId,
      pending: true,
      isAdmin: state.isGroupAdmin,
      deleted: false,
    };
    state.messages.push(tempMsg);
    playChatSound('send');
    renderMessageThread({ animateLast: true, scrollToBottom: true });

    try {
      const payload = { text, clientId, attachmentIds };
      const endpoint = isGroup
        ? `/sohbet/api/grup/${encodeURIComponent(targetGroupId)}/mesaj`
        : `/sohbet/api/sohbet/${encodeURIComponent(targetOtherId)}/mesaj`;
      const data = await apiJson(endpoint, {
        method: 'POST',
        body: payload,
      });

      const idx = state.messages.findIndex((m) => m.id === tempId || (m.clientId && m.clientId === clientId));
      if (idx >= 0 && data.message) {
        state.messages[idx] = data.message;
      }
      if (isGroup && data.sender && data.sender.id) {
        state.groupSenders[data.sender.id] = data.sender;
      }
      if (!isGroup && data.delivered && data.message) {
        state.otherLastDelivered = Math.max(state.otherLastDelivered, data.message.ts);
      }
      const stillSame = isGroup
        ? state.activeMode === 'group' && state.activeGroupId === targetGroupId
        : state.activeMode === 'dm' && state.activeOtherId === targetOtherId;
      if (stillSame) {
        renderMessageThread({ animateLast: false, scrollToBottom: false });
      }
      loadConversations();
    } catch (err) {
      state.messages = state.messages.filter((m) => m.id !== tempId);
      const stillSame = isGroup
        ? state.activeMode === 'group' && state.activeGroupId === targetGroupId
        : state.activeMode === 'dm' && state.activeOtherId === targetOtherId;
      if (stillSame) {
        els.messageInput.value = text;
        autoResizeTextarea();
        updateComposerControls();
        renderMessageThread({ animateLast: false, scrollToBottom: false });
      }
      if (!err || err.status !== 401) {
        showToast('Hata', (err && err.message) || i18n.errSendFailed, { variant: 'danger' });
      }
    }
  }

  async function handleDeleteMessage(msgId, asAdmin = false) {
    const isGroup = state.activeMode === 'group' && state.activeGroupId;
    const isDm = state.activeMode === 'dm' && state.activeOtherId;
    if ((!isGroup && !isDm) || !msgId) return;
    const confirmText = asAdmin
      ? i18n.adminDeleteConfirm || i18n.deleteConfirm || ''
      : i18n.deleteConfirm || '';
    const ok = await showConfirmModal(i18n.deleteMsgBtn || 'Mesajı sil', confirmText);
    if (!ok) return;
    try {
      const endpoint = isGroup
        ? `/sohbet/api/grup/${encodeURIComponent(state.activeGroupId)}/mesaj/${encodeURIComponent(msgId)}`
        : `/sohbet/api/sohbet/${encodeURIComponent(state.activeOtherId)}/mesaj/${encodeURIComponent(msgId)}`;
      const res = await apiJson(endpoint, { method: 'DELETE' });
      const target = state.messages.find((m) => m.id === msgId);
      if (target) {
        target.deleted = true;
        target.adminRemoved = Boolean(res && res.adminRemoved);
        target.text = '';
        target.attachments = [];
      }
      renderMessageThread({ animateLast: false, scrollToBottom: false });
      loadConversations();
    } catch (err) {
      showToast('Hata', err.message || 'Mesaj silinemedi.', { variant: 'danger' });
    }
  }

  async function handleToggleGroupMute() {
    if (state.activeMode !== 'group' || !state.activeGroupId || !state.activeGroup) return;
    const nextMuted = !Boolean(state.activeGroup.muted);
    try {
      const res = await apiJson(`/sohbet/api/grup/${encodeURIComponent(state.activeGroupId)}/sessize-al`, {
        method: 'POST',
        body: { muted: nextMuted },
      });
      state.activeGroup.muted = Boolean(res.muted);
      state.profile.mutedGroups = Array.isArray(res.mutedGroups) ? res.mutedGroups : state.profile.mutedGroups;
      const listEntry = state.groups.find((g) => g.id === state.activeGroupId);
      if (listEntry) listEntry.muted = Boolean(res.muted);
      if (typeof res.unread === 'number') emitUnreadGlobal(res.unread);
      closeHeaderMenu();
      renderThreadHeader();
      renderGroupsList();
    } catch (err) {
      showToast('Hata', err.message || 'İşlem başarısız.', { variant: 'danger' });
    }
  }

  async function handleToggleBlock() {
    if (!state.activeOtherId) return;
    const targetId = state.activeOtherId;
    const isUnblocking = Boolean(state.blockedState.byMe);

    if (!isUnblocking) {
      const ok = await showConfirmModal(i18n.blockUser || 'Engelle', i18n.blockConfirm || '');
      if (!ok) return;
    }

    try {
      const endpoint = isUnblocking ? '/sohbet/api/engeli-kaldir' : '/sohbet/api/engelle';
      const data = await apiJson(endpoint, { method: 'POST', body: { targetId } });
      state.profile.blocked = Array.isArray(data.blocked) ? data.blocked : [];
      state.blockedState.byMe = !isUnblocking;
      state.blockedState.any = state.blockedState.byMe || state.blockedState.byOther;
      closeHeaderMenu();
      renderThreadHeader();
      loadConversations();
    } catch (err) {
      showToast('Hata', err.message || 'İşlem başarısız.', { variant: 'danger' });
    }
  }

  function showTypingIndicator() {
    if (!els.typingRow) return;
    const wasHidden = els.typingRow.hidden;
    els.typingRow.hidden = false;
    if (wasHidden) {
      const bubble = els.typingRow.querySelector('.chat-typing-bubble');
      animateBubblePop(bubble, false, { fromTyping: true });
      if (isScrolledNearBottom()) scrollThreadToBottom(true);
    }
    clearTimeout(state.typingTimer);
    state.typingTimer = setTimeout(hideTypingIndicator, 4500);
  }

  function hideTypingIndicator() {
    clearTimeout(state.typingTimer);
    if (els.typingRow) els.typingRow.hidden = true;
  }

  function maybeNotifyTyping() {
    if (state.activeMode !== 'dm' || !state.activeOtherId || state.blockedState.any) return;
    const now = Date.now();
    if (now - state.lastTypingSentAt < 3000) return;
    state.lastTypingSentAt = now;
    apiJson(`/sohbet/api/sohbet/${encodeURIComponent(state.activeOtherId)}/yaziyor`, {
      method: 'POST',
      body: {},
    }).catch(() => {});
  }

  // ==========================================================================
  // 9) EMOJİ PANELİ (855 YEREL EMOJİ + GLİF DESTEK TESTİ + SON KULLANILANLAR)
  // ==========================================================================
  const RECENT_EMOJIS_KEY = 'piyade_chat_recent_emojis';
  let emojiTestCanvas = null;
  let emojiTofuData = null;

  function isEmojiSupported(emojiChar) {
    if (state.emojiSupportCache.has(emojiChar)) {
      return state.emojiSupportCache.get(emojiChar);
    }
    try {
      if (!emojiTestCanvas) {
        emojiTestCanvas = document.createElement('canvas');
        emojiTestCanvas.width = 20;
        emojiTestCanvas.height = 20;
      }
      const ctx = emojiTestCanvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return true;
      ctx.textBaseline = 'top';
      ctx.font = '16px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';

      if (!emojiTofuData) {
        ctx.clearRect(0, 0, 20, 20);
        ctx.fillText('\uFFFF', 0, 0);
        emojiTofuData = ctx.getImageData(0, 0, 20, 20).data.join(',');
      }

      ctx.clearRect(0, 0, 20, 20);
      ctx.fillText(emojiChar, 0, 0);
      const pixels = ctx.getImageData(0, 0, 20, 20).data;
      let nonEmpty = false;
      for (let i = 3; i < pixels.length; i += 4) {
        if (pixels[i] > 0) {
          nonEmpty = true;
          break;
        }
      }
      const supported = nonEmpty && pixels.join(',') !== emojiTofuData;
      state.emojiSupportCache.set(emojiChar, supported);
      return supported;
    } catch (_) {
      return true;
    }
  }

  function getRecentEmojis() {
    try {
      const raw = JSON.parse(localStorage.getItem(RECENT_EMOJIS_KEY) || '[]');
      return Array.isArray(raw) ? raw.slice(0, 24) : [];
    } catch (_) {
      return [];
    }
  }

  function pushRecentEmoji(ch) {
    const list = getRecentEmojis().filter((x) => x !== ch);
    list.unshift(ch);
    try {
      localStorage.setItem(RECENT_EMOJIS_KEY, JSON.stringify(list.slice(0, 24)));
    } catch (_) {}
  }

  async function ensureEmojiDataLoaded() {
    if (state.emojiData || state.emojiLoading) return;
    state.emojiLoading = true;
    try {
      const resp = await fetch('/data/emoji.json', { credentials: 'same-origin' });
      const data = await resp.json();
      if (data && Array.isArray(data.categories)) {
        state.emojiData = data;
      }
    } catch (_) {}
    state.emojiLoading = false;
    renderEmojiTabs();
    renderEmojiGrid();
  }

  function renderEmojiTabs() {
    if (!els.emojiTabs || !state.emojiData) return;
    els.emojiTabs.replaceChildren();

    const recents = getRecentEmojis();
    if (state.emojiActiveCat === 'recent' && recents.length === 0) {
      state.emojiActiveCat = state.emojiData.categories[0].id;
    }

    const tabs = [
      { id: 'recent', icon: '🕒', label: i18n.emojiRecentTitle || 'Son kullanılanlar' },
      ...state.emojiData.categories.map((c) => ({
        id: c.id,
        icon: c.icon,
        label: (c.name && c.name[lang]) || c.id,
      })),
    ];

    for (const tab of tabs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `chat-emoji-tab${state.emojiActiveCat === tab.id ? ' active' : ''}`;
      btn.role = 'tab';
      btn.setAttribute('aria-selected', state.emojiActiveCat === tab.id ? 'true' : 'false');
      btn.title = tab.label;
      btn.setAttribute('aria-label', tab.label);
      btn.textContent = tab.icon;
      btn.addEventListener('click', () => {
        state.emojiActiveCat = tab.id;
        state.emojiSearchQuery = '';
        if (els.emojiSearch) els.emojiSearch.value = '';
        renderEmojiTabs();
        renderEmojiGrid();
      });
      els.emojiTabs.appendChild(btn);
    }
  }

  function insertEmojiAtCursor(ch) {
    const ta = els.messageInput;
    if (!ta) return;
    const start = ta.selectionStart ?? ta.value.length;
    const end = ta.selectionEnd ?? ta.value.length;
    ta.value = ta.value.slice(0, start) + ch + ta.value.slice(end);
    const nextPos = start + ch.length;
    ta.focus();
    ta.setSelectionRange(nextPos, nextPos);
    autoResizeTextarea();
    updateComposerControls();
    pushRecentEmoji(ch);
  }

  function renderEmojiGrid() {
    if (!els.emojiGrid || !state.emojiData) return;
    els.emojiGrid.replaceChildren();
    const q = state.emojiSearchQuery.trim().toLowerCase();
    let list = [];

    if (q) {
      for (const cat of state.emojiData.categories) {
        for (const item of cat.items) {
          if ((item.tr && item.tr.toLowerCase().includes(q)) || (item.en && item.en.toLowerCase().includes(q))) {
            list.push(item);
          }
        }
      }
    } else if (state.emojiActiveCat === 'recent') {
      list = getRecentEmojis().map((c) => ({ c, tr: c, en: c }));
    } else {
      const cat = state.emojiData.categories.find((x) => x.id === state.emojiActiveCat);
      list = cat ? cat.items : [];
    }

    const visible = list.filter((it) => isEmojiSupported(it.c));
    if (visible.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'chat-emoji-empty';
      empty.textContent = i18n.emojiEmpty || 'Emoji bulunamadı.';
      els.emojiGrid.appendChild(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    for (const item of visible) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chat-emoji-cell';
      btn.textContent = item.c;
      btn.title = item[lang] || item.en || item.c;
      btn.addEventListener('click', () => insertEmojiAtCursor(item.c));
      frag.appendChild(btn);
    }
    els.emojiGrid.appendChild(frag);
  }

  function toggleEmojiPicker(forceState = null) {
    if (!els.emojiPopover) return;
    const nextOpen = forceState !== null ? forceState : els.emojiPopover.hidden;
    els.emojiPopover.hidden = !nextOpen;
    if (els.emojiToggleBtn) els.emojiToggleBtn.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
    if (nextOpen) {
      ensureEmojiDataLoaded();
      if (state.emojiData) {
        renderEmojiTabs();
        renderEmojiGrid();
      }
      if (els.emojiSearch) els.emojiSearch.focus();
    }
  }

  function closeEmojiPicker() {
    toggleEmojiPicker(false);
  }

  // ==========================================================================
  // 10) AYARLAR MODALI VE PROFİL HALKASI SEÇİCİ
  // ==========================================================================
  function getSelectedDraftRing() {
    if (state.settingsDraft.ringId === 'custom') {
      return {
        id: 'custom',
        type: state.settingsDraft.customSpin ? 'spin' : 'static',
        colors: state.settingsDraft.customColors.slice(0, 4),
      };
    }
    const preset = (boot.ringPresets || []).find((p) => p.id === state.settingsDraft.ringId) || boot.ringPresets[0];
    return preset
      ? { id: preset.id, type: preset.type, colors: preset.colors }
      : { id: DEFAULT_PRESET.id, type: DEFAULT_PRESET.type, colors: DEFAULT_PRESET.colors };
  }

  function renderRingLivePreview() {
    const ring = getSelectedDraftRing();
    els.ringLivePreviewSlot.replaceChildren(
      createRingAvatarEl({
        userId: '',
        avatarUrl: boot.selfAvatarUrl,
        displayName: boot.selfName || '?',
        ring,
        sizePx: 68,
        thicknessPx: 4,
        allowAnimated: true,
      })
    );
    const preset = (boot.ringPresets || []).find((p) => p.id === ring.id);
    els.ringPreviewName.textContent = preset
      ? (preset.name && preset.name[lang]) || preset.id
      : lang === 'en'
        ? 'Custom Ring'
        : 'Özel Halka';
  }

  function renderRingCategoryTabs() {
    els.ringCategoryTabs.replaceChildren();
    for (const cat of boot.ringCategories || []) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `chat-ring-cat-tab${state.settingsDraft.activeRingCat === cat.id ? ' active' : ''}`;
      btn.textContent = (cat.name && cat.name[lang]) || cat.id;
      btn.addEventListener('click', () => {
        state.settingsDraft.activeRingCat = cat.id;
        renderRingCategoryTabs();
        renderRingPresetGrid();
      });
      els.ringCategoryTabs.appendChild(btn);
    }
  }

  function renderRingPresetGrid() {
    els.ringPresetGrid.replaceChildren();
    const presets = (boot.ringPresets || []).filter((p) => p.category === state.settingsDraft.activeRingCat);
    for (const p of presets) {
      const selected = state.settingsDraft.ringId === p.id;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `chat-ring-preset-card${selected ? ' is-selected' : ''}`;

      const av = createRingAvatarEl({
        avatarUrl: boot.selfAvatarUrl,
        displayName: boot.selfName || '?',
        ring: p,
        sizePx: 46,
        thicknessPx: 3,
        allowAnimated: true,
      });

      const lbl = document.createElement('span');
      lbl.className = 'chat-ring-preset-name';
      lbl.textContent = (p.name && p.name[lang]) || p.id;

      card.append(av, lbl);
      card.addEventListener('click', () => {
        state.settingsDraft.ringId = p.id;
        renderRingLivePreview();
        renderRingPresetGrid();
      });
      els.ringPresetGrid.appendChild(card);
    }
  }

  function renderCustomColorsBuilder() {
    els.customColorsRow.replaceChildren();
    const colors = state.settingsDraft.customColors;
    colors.forEach((hex, idx) => {
      const item = document.createElement('div');
      item.className = 'chat-custom-color-item';

      const input = document.createElement('input');
      input.type = 'color';
      input.className = 'chat-color-input';
      input.value = HEX_RE.test(hex) ? hex : DEFAULT_PRESET.colors[0];
      input.addEventListener('input', () => {
        state.settingsDraft.customColors[idx] = input.value.toUpperCase();
        if (state.settingsDraft.ringId === 'custom') renderRingLivePreview();
      });

      item.appendChild(input);
      if (colors.length > 2) {
        const rmBtn = document.createElement('button');
        rmBtn.type = 'button';
        rmBtn.className = 'chat-color-remove-btn';
        rmBtn.textContent = '✕';
        rmBtn.title = i18n.ringRemoveColor || 'Kaldır';
        rmBtn.addEventListener('click', () => {
          state.settingsDraft.customColors.splice(idx, 1);
          renderCustomColorsBuilder();
          if (state.settingsDraft.ringId === 'custom') renderRingLivePreview();
        });
        item.appendChild(rmBtn);
      }
      els.customColorsRow.appendChild(item);
    });
    if (els.customAddColorBtn) {
      els.customAddColorBtn.disabled = colors.length >= 4;
    }
    if (els.customSpinCheck) {
      els.customSpinCheck.checked = Boolean(state.settingsDraft.customSpin);
    }
  }

  function updateBrowserNotifyStatusUI() {
    if (!els.browserNotifyStatus || !els.enableBrowserNotifyBtn) return;
    if (typeof window.Notification === 'undefined') {
      els.browserNotifyStatus.textContent = i18n.notifyBrowserUnsupported || '';
      els.enableBrowserNotifyBtn.disabled = true;
      return;
    }
    if (Notification.permission === 'granted') {
      els.browserNotifyStatus.textContent = i18n.notifyBrowserEnabled || 'Açık';
      els.enableBrowserNotifyBtn.textContent = `✅ ${i18n.notifyBrowserEnabled || 'Açık'}`;
    } else if (Notification.permission === 'denied') {
      els.browserNotifyStatus.textContent = i18n.notifyBrowserDenied || '';
    } else {
      els.browserNotifyStatus.textContent = '';
      els.enableBrowserNotifyBtn.textContent = i18n.notifyBrowserBtn || 'Tarayıcı Bildirimlerini Aç';
    }
  }

  function renderBlockedSettingsList() {
    if (!els.blockedListContainer) return;
    els.blockedListContainer.replaceChildren();
    const blockedIds = Array.isArray(state.profile.blocked) ? state.profile.blocked : [];
    if (blockedIds.length === 0) {
      const p = document.createElement('p');
      p.className = 'chat-blocked-empty';
      p.textContent = i18n.blockedEmpty || 'Engellediğiniz kimse yok.';
      els.blockedListContainer.appendChild(p);
      return;
    }

    for (const bid of blockedIds) {
      const conv = state.conversations.find((c) => c.other && c.other.id === bid);
      const label = (conv && conv.other && conv.other.displayName) || bid;
      const row = document.createElement('div');
      row.className = 'chat-blocked-row';
      const nameSpan = document.createElement('span');
      nameSpan.textContent = label;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-secondary btn-xs';
      btn.textContent = i18n.unblockUser || 'Engeli Kaldır';
      btn.addEventListener('click', async () => {
        try {
          const data = await apiJson('/sohbet/api/engeli-kaldir', { method: 'POST', body: { targetId: bid } });
          state.profile.blocked = Array.isArray(data.blocked) ? data.blocked : [];
          renderBlockedSettingsList();
          if (state.activeOtherId === bid) {
            state.blockedState.byMe = false;
            state.blockedState.any = state.blockedState.byOther;
            renderThreadHeader();
          }
          loadConversations();
        } catch (_) {}
      });
      row.append(nameSpan, btn);
      els.blockedListContainer.appendChild(row);
    }
  }

  async function refreshDeveloperDiagnostics() {
    if (!boot.isFreshDeveloper || !els.devDiagBox) return;
    try {
      const data = await apiJson('/sohbet/api/diagnostik');
      if (!data || !data.ok || !data.diagnostics) return;
      const d = data.diagnostics;
      const codeEl = document.getElementById('chatDevDiagCode');
      const sumEl = document.getElementById('chatDevDiagSummary');
      const countEl = document.getElementById('chatDevDiagCount');
      const sessEl = document.getElementById('chatDevDiagSessionLast4');
      const cfgEl = document.getElementById('chatDevDiagConfiguredLast4');
      const actEl = document.getElementById('chatDevDiagActive');
      const recEl = document.getElementById('chatDevDiagReconnects');
      const toEl = document.getElementById('chatDevDiagTimeout');
      const otEl = document.getElementById('chatDevDiagOtherTab');
      const erEl = document.getElementById('chatDevDiagError');

      if (codeEl) {
        codeEl.textContent = d.code || '—';
        codeEl.className = `chat-dev-diag-badge ${d.isMatch ? 'chat-dev-diag-badge--ok' : 'chat-dev-diag-badge--warn'}`;
      }
      if (sumEl) {
        sumEl.textContent = (i18n.devDiagCodes && i18n.devDiagCodes[d.code]) || d.code || '';
      }
      if (countEl) countEl.textContent = String(d.configuredCount ?? 0);
      if (sessEl) sessEl.textContent = d.sessionLast4 ? `…${d.sessionLast4}` : '—';
      if (cfgEl) {
        cfgEl.textContent =
          Array.isArray(d.configuredLast4List) && d.configuredLast4List.length > 0
            ? d.configuredLast4List.map((x) => `…${x}`).join(', ')
            : '—';
      }
      if (d.realtime) {
        if (actEl) actEl.textContent = String(d.realtime.activeConnections ?? 0);
        if (recEl) recEl.textContent = String(d.realtime.reconnectsLastHour ?? 0);
        const rb = d.realtime.reasonBreakdown || {};
        if (toEl) toEl.textContent = String(rb.timeout ?? 0);
        if (otEl) otEl.textContent = String(rb.other_tab ?? 0);
        if (erEl) erEl.textContent = String(rb.error ?? 0);
      }
    } catch (_) {}
  }

  const MSG_SIZE_STORAGE_KEY = 'piyade_chat_msg_size';
  const MSG_SIZE_DEFAULT = 13.5;
  const MSG_SIZE_MIN = 12;
  const MSG_SIZE_MAX = 20;

  function normalizeMsgSize(raw) {
    const n = typeof raw === 'number' ? raw : parseFloat(String(raw));
    if (!Number.isFinite(n)) return MSG_SIZE_DEFAULT;
    const clamped = Math.min(MSG_SIZE_MAX, Math.max(MSG_SIZE_MIN, n));
    return Math.round(clamped * 10) / 10;
  }

  function applyChatMsgSize(sizePx, { persistLocal = true } = {}) {
    const val = normalizeMsgSize(sizePx);
    document.documentElement.style.setProperty('--chat-msg-size', `${val}px`);
    if (persistLocal) {
      try {
        window.localStorage.setItem(MSG_SIZE_STORAGE_KEY, String(val));
      } catch (_) {}
    }
    return val;
  }

  function syncAppearanceControls(sizePx) {
    const val = normalizeMsgSize(sizePx);
    const pct = ((val - MSG_SIZE_MIN) / (MSG_SIZE_MAX - MSG_SIZE_MIN)) * 100;
    const unit = i18n.appearancePixelUnit || 'piksel';
    const isDef = Math.abs(val - MSG_SIZE_DEFAULT) < 0.05;
    const defTag = isDef && i18n.appearanceDefaultTag ? ` (${i18n.appearanceDefaultTag})` : '';

    if (els.setMsgSizeRange) {
      els.setMsgSizeRange.value = String(Math.round(val));
      els.setMsgSizeRange.style.setProperty('--range-pct', `${pct.toFixed(1)}%`);
      els.setMsgSizeRange.setAttribute('aria-valuenow', String(val));
      els.setMsgSizeRange.setAttribute('aria-valuetext', `${val} ${unit}`);
    }
    if (els.setMsgSizeValue) {
      els.setMsgSizeValue.textContent = `${val} px${defTag}`;
    }
    if (els.msgSizePreview) {
      els.msgSizePreview.style.setProperty('--chat-msg-size', `${val}px`);
    }
    document.querySelectorAll('[data-msg-size-preset]').forEach((btn) => {
      const targetVal = parseFloat(btn.getAttribute('data-msg-size-preset'));
      const active = Number.isFinite(targetVal) && Math.abs(targetVal - val) < 0.35;
      btn.classList.toggle('is-active', active);
    });
  }

  // Sayfa açılışında sunucu profilindeki ui.msgSize değerini uygula ve localStorage ile eşitle
  applyChatMsgSize(
    state.profile && state.profile.ui && state.profile.ui.msgSize !== undefined
      ? state.profile.ui.msgSize
      : MSG_SIZE_DEFAULT,
    { persistLocal: true }
  );

  function openSettingsModal() {
    const prof = state.profile;
    state.settingsDraft.ringId = prof.ringId || 'classic-google';
    state.settingsDraft.msgSize = normalizeMsgSize(prof.ui && prof.ui.msgSize);
    if (prof.ring && Array.isArray(prof.ring.colors) && prof.ring.colors.length >= 2) {
      state.settingsDraft.customColors = prof.ring.colors.slice(0, 4);
      state.settingsDraft.customSpin = prof.ring.type === 'spin';
    }
    const preset = (boot.ringPresets || []).find((p) => p.id === state.settingsDraft.ringId);
    state.settingsDraft.activeRingCat = (preset && preset.category) || 'classic';

    if (els.setReadReceipts) els.setReadReceipts.checked = prof.readReceipts !== false;
    if (els.setWhoCanMessage) els.setWhoCanMessage.value = prof.whoCanMessage === 'nobody' ? 'nobody' : 'everyone';
    if (els.setShowGames) els.setShowGames.checked = prof.showGamesInChat !== false;
    if (els.setNotifyPreview) els.setNotifyPreview.checked = Boolean(prof.notify && prof.notify.preview);
    if (els.setNotifySound) els.setNotifySound.checked = Boolean(prof.notify && prof.notify.sound);

    syncAppearanceControls(state.settingsDraft.msgSize);
    renderRingCategoryTabs();
    renderRingPresetGrid();
    renderCustomColorsBuilder();
    renderRingLivePreview();
    updateBrowserNotifyStatusUI();
    renderBlockedSettingsList();
    refreshDeveloperDiagnostics();

    els.settingsModal.hidden = false;
    els.settingsModal.setAttribute('aria-hidden', 'false');
  }

  function closeSettingsModal({ revertPreview = true } = {}) {
    if (revertPreview) {
      applyChatMsgSize(state.profile && state.profile.ui ? state.profile.ui.msgSize : MSG_SIZE_DEFAULT, {
        persistLocal: false,
      });
    }
    els.settingsModal.hidden = true;
    els.settingsModal.setAttribute('aria-hidden', 'true');
  }

  async function saveSettingsModal() {
    const draftMsgSize = normalizeMsgSize(state.settingsDraft.msgSize);
    const payload = {
      ringId: state.settingsDraft.ringId,
      readReceipts: els.setReadReceipts ? els.setReadReceipts.checked : true,
      whoCanMessage: els.setWhoCanMessage ? els.setWhoCanMessage.value : 'everyone',
      showGamesInChat: els.setShowGames ? els.setShowGames.checked : true,
      ui: {
        msgSize: draftMsgSize,
      },
      notify: {
        browser: typeof window.Notification !== 'undefined' && Notification.permission === 'granted' && state.profile.notify.browser,
        preview: els.setNotifyPreview ? els.setNotifyPreview.checked : false,
        sound: els.setNotifySound ? els.setNotifySound.checked : false,
      },
    };
    if (state.settingsDraft.ringId === 'custom') {
      payload.ring = {
        colors: state.settingsDraft.customColors.slice(0, 4),
        type: state.settingsDraft.customSpin ? 'spin' : 'static',
      };
    }

    if (els.settingsSaveBtn) els.settingsSaveBtn.disabled = true;
    try {
      const res = await apiJson('/sohbet/api/profil', { method: 'POST', body: payload });
      if (res.profile) {
        state.profile = Object.assign(state.profile, res.profile);
        updateAllVisibleRingsForUser(selfId, res.profile.effectiveRing);
        if (res.profile.ui && res.profile.ui.msgSize !== undefined) {
          applyChatMsgSize(res.profile.ui.msgSize, { persistLocal: true });
        }
      }
      closeSettingsModal({ revertPreview: false });
      showToast('✓', i18n.ringSavedToast || 'Kaydedildi.', { variant: 'success' });
      // Karşılıklı görüldü ayarı değiştiyse mevcut konuşmayı yenile
      if (state.activeOtherId) {
        openConversation(state.activeOtherId, state.activeOther);
      }
    } catch (err) {
      showToast('Hata', err.message || 'Kaydedilemedi.', { variant: 'danger' });
    } finally {
      if (els.settingsSaveBtn) els.settingsSaveBtn.disabled = false;
    }
  }

  // ==========================================================================
  // 11) SSE BAĞLANTISI, ÜSTEL GERİ ÇEKİLME VE BİLDİRİMLER
  // ==========================================================================
  function maybeShowBrowserNotification(payload) {
    if (typeof window.Notification === 'undefined' || Notification.permission !== 'granted') return;
    if (!state.profile.notify || !state.profile.notify.browser) return;
    if (payload.muted) return;
    if (payload.groupId && document.visibilityState === 'visible' && state.activeMode === 'group' && state.activeGroupId === payload.groupId) return;
    if (payload.otherId && document.visibilityState === 'visible' && state.activeMode === 'dm' && state.activeOtherId === payload.otherId) return;

    const title = payload.groupId
      ? `🌐 ${(state.groups.find((g) => g.id === payload.groupId) || {}).name || 'Genel Sohbet'}`
      : (payload.sender && payload.sender.displayName) || i18n.newMsgToastTitle || 'Yeni mesaj';
    const allowPreview = Boolean(state.profile.notify.preview && payload.notifyPreview);
    const bodyText = allowPreview && payload.message && payload.message.text
      ? (payload.groupId && payload.sender && payload.sender.displayName
          ? `${payload.sender.displayName}: ${payload.message.text.slice(0, 90)}`
          : payload.message.text.slice(0, 100))
      : i18n.newMsgBrowserBody || 'Yeni bir mesajın var.';

    try {
      const n = new Notification(title, { body: bodyText, tag: `chat-${payload.convId}` });
      n.onclick = () => {
        window.focus();
        if (payload.groupId) openGroup(payload.groupId);
        else if (payload.otherId) openConversation(payload.otherId, payload.sender);
        n.close();
      };
    } catch (_) {}
  }

  async function catchUpAfterReconnect() {
    await loadConversations();
    const isGroup = state.activeMode === 'group' && Boolean(state.activeGroupId);
    const isDm = state.activeMode === 'dm' && Boolean(state.activeOtherId);
    if (!isGroup && !isDm) return;

    // Kuyruktaki yerel geçici balonları saymadan sunucudan gelen en son mesaj zamanını bul
    let lastServerTs = 0;
    for (const m of state.messages) {
      if (!m.pending && m.outboxStatus !== 'failed' && Number(m.ts) > lastServerTs) {
        lastServerTs = Number(m.ts);
      }
    }
    if (!lastServerTs) return;

    const url = isGroup
      ? `/sohbet/api/grup/${encodeURIComponent(state.activeGroupId)}/mesajlar?after=${encodeURIComponent(String(lastServerTs))}&limit=60`
      : `/sohbet/api/sohbet/${encodeURIComponent(state.activeOtherId)}/mesajlar?after=${encodeURIComponent(String(lastServerTs))}&limit=60`;

    try {
      const data = await apiJson(url);
      if (isGroup && data.senders && typeof data.senders === 'object') {
        Object.assign(state.groupSenders, data.senders);
      }
      const newer = Array.isArray(data.messages) ? data.messages : [];
      if (newer.length > 0) {
        const mode = isGroup ? 'group' : 'dm';
        const targetId = isGroup ? state.activeGroupId : state.activeOtherId;
        reconcileOutboxWithServerMessages(mode, targetId, newer);

        const nearBottom = isScrolledNearBottom();
        const prevScrollTop = els.messagesScroll ? els.messagesScroll.scrollTop : 0;
        let added = 0;
        for (const m of newer) {
          const existingIdx = state.messages.findIndex(
            (ex) => ex.id === m.id || (m.clientId && ex.clientId === m.clientId)
          );
          if (existingIdx >= 0) {
            state.messages[existingIdx] = m;
          } else {
            state.messages.push(m);
            added += 1;
          }
        }
        state.messages.sort((a, b) => (Number(a.ts) || 0) - (Number(b.ts) || 0));
        if (added > 0 && !nearBottom) {
          state.missedBelowCount += added;
        }
        renderMessageThread({ animateLast: false, scrollToBottom: nearBottom });
        if (!nearBottom && els.messagesScroll) {
          els.messagesScroll.scrollTop = prevScrollTop;
        }
        updateJumpToBottomButton();
      }
    } catch (_) {}
  }

  function connectRealtime() {
    // Uzun kopuş yükleyici bileşenini (3sn hap + 12sn tıklamayı engellemeyen katman) bağla
    if (
      els.offlineIndicatorSlot &&
      window.PiyadeOfflineIndicator &&
      typeof window.PiyadeOfflineIndicator.createOfflineIndicator === 'function'
    ) {
      state.offlineIndicator = window.PiyadeOfflineIndicator.createOfflineIndicator({
        mountEl: els.offlineIndicatorSlot,
        i18n: {
          reconnecting: i18n.offlineReconnecting || 'Yeniden bağlanıyor…',
          waitingTitle: i18n.offlineWaitingTitle || 'Bağlantı bekleniyor…',
          waitingDesc:
            i18n.offlineWaitingDesc ||
            'Mesajların güvende; yazdıkların bağlantı gelince gönderilecek.',
          queuedCount: i18n.offlineQueuedCount || '{count} mesaj sırada',
          connected: i18n.offlineConnected || 'Bağlandı',
        },
      });
      syncOfflineQueuedBadge();
    }

    const rt = window.PiyadeRealtime;
    if (!rt || typeof rt.start !== 'function') return;

    rt.start({
      url: '/sohbet/akis',
      authCheckUrl: '/sohbet/api/okunmamis',
      priority: 2,
    });

    if (state.offlineIndicator && typeof state.offlineIndicator.bindToRealtime === 'function') {
      state.offlineIndicator.bindToRealtime(rt);
    }

    rt.on('connected', (d) => {
      if (d && typeof d.unread === 'number') {
        emitUnreadGlobal(d.unread);
      }
      flushOutboxQueue();
    });

    rt.on('reconnected', async () => {
      await catchUpAfterReconnect();
      await flushOutboxQueue();
    });

    rt.on('unread', (d) => {
      if (d && typeof d.unread === 'number') {
        emitUnreadGlobal(d.unread);
      }
    });

    rt.on('message', (d) => {
      if (!d || !d.message) return;

      const isForActive = state.activeMode === 'dm' && d.otherId && d.otherId === state.activeOtherId;
      if (isForActive) {
        const wasTyping = els.typingRow && !els.typingRow.hidden;
        hideTypingIndicator();

        const existsIdx = state.messages.findIndex(
          (m) => m.id === d.message.id || (d.message.clientId && m.clientId === d.message.clientId)
        );
        if (d.message.clientId) {
          reconcileOutboxWithServerMessages('dm', state.activeOtherId, [d.message]);
        }
        if (existsIdx >= 0) {
          state.messages[existsIdx] = d.message;
          renderMessageThread({ animateLast: false, scrollToBottom: false });
        } else {
          const nearBottom = isScrolledNearBottom();
          state.messages.push(d.message);
          if (!d.selfEcho) playChatSound('receive');
          if (!nearBottom && !d.selfEcho) {
            state.missedBelowCount += 1;
          }
          renderMessageThread({ animateLast: true, fromTyping: wasTyping, scrollToBottom: nearBottom });
          updateJumpToBottomButton();
          if (!d.selfEcho && document.visibilityState === 'visible') {
            queueMarkRead(d.message.ts);
          }
        }
      } else if (!d.selfEcho) {
        playChatSound('receive');
        const senderName = (d.sender && d.sender.displayName) || i18n.newMsgToastTitle;
        const preview = state.profile.notify && state.profile.notify.preview && d.message.text
          ? d.message.text.slice(0, 70)
          : i18n.newMsgBrowserBody || 'Yeni mesaj';
        showToast(senderName, preview, {
          onClick: () => openConversation(d.otherId, d.sender),
        });
      }

      if (!d.selfEcho) {
        maybeShowBrowserNotification(d);
      }
      loadConversations();
    });

    rt.on('group_message', (d) => {
      if (!d || !d.message || !d.groupId) return;

      if (d.sender && d.sender.id) {
        state.groupSenders[d.sender.id] = d.sender;
      }

      const isForActive = state.activeMode === 'group' && state.activeGroupId === d.groupId;
      if (isForActive) {
        const existsIdx = state.messages.findIndex(
          (m) => m.id === d.message.id || (d.message.clientId && m.clientId === d.message.clientId)
        );
        if (d.message.clientId) {
          reconcileOutboxWithServerMessages('group', state.activeGroupId, [d.message]);
        }
        if (existsIdx >= 0) {
          state.messages[existsIdx] = d.message;
          renderMessageThread({ animateLast: false, scrollToBottom: false });
        } else {
          const nearBottom = isScrolledNearBottom();
          state.messages.push(d.message);
          if (!d.selfEcho && !d.muted) playChatSound('receive');
          if (!nearBottom && !d.selfEcho) {
            state.missedBelowCount += 1;
          }
          renderMessageThread({ animateLast: true, scrollToBottom: nearBottom });
          updateJumpToBottomButton();
          if (!d.selfEcho && document.visibilityState === 'visible') {
            queueMarkRead(d.message.ts);
          }
        }
      } else if (!d.selfEcho && !d.muted) {
        playChatSound('receive');
        const grpObj = state.groups.find((g) => g.id === d.groupId);
        const title = `🌐 ${(grpObj && grpObj.name) || 'Genel Sohbet'}`;
        const senderPrefix = d.sender && d.sender.displayName ? `${d.sender.displayName}: ` : '';
        const preview = state.profile.notify && state.profile.notify.preview && d.message.text
          ? `${senderPrefix}${d.message.text.slice(0, 60)}`
          : `${senderPrefix}${i18n.newMsgBrowserBody || 'Yeni mesaj'}`;
        showToast(title, preview, {
          onClick: () => openGroup(d.groupId, grpObj),
        });
      }

      if (!d.selfEcho && !d.muted) {
        maybeShowBrowserNotification(d);
      }
      loadConversations();
    });

    rt.on('group_deleted', (d) => {
      if (!d) return;
      if (d.convId === state.activeConvId) {
        const target = state.messages.find((m) => m.id === d.msgId);
        if (target) {
          target.deleted = true;
          target.modRemoved = Boolean(d.modRemoved);
          target.adminRemoved = Boolean(d.adminRemoved);
          target.text = '';
          target.attachments = [];
          renderMessageThread({ animateLast: false, scrollToBottom: false });
        }
      }
      loadConversations();
    });

    rt.on('delivered', (d) => {
      if (d && d.convId === state.activeConvId && d.by === state.activeOtherId) {
        state.otherLastDelivered = Math.max(state.otherLastDelivered, Number(d.upTo) || 0);
        renderMessageThread({ animateLast: false, scrollToBottom: false });
      }
    });

    rt.on('read', (d) => {
      if (d && d.convId === state.activeConvId && d.by === state.activeOtherId && state.canSeeOtherRead) {
        state.otherLastRead = Math.max(state.otherLastRead, Number(d.upTo) || 0);
        state.otherLastDelivered = Math.max(state.otherLastDelivered, state.otherLastRead);
        renderMessageThread({ animateLast: false, scrollToBottom: false });
      }
    });

    rt.on('deleted', (d) => {
      if (!d) return;
      if (d.convId === state.activeConvId) {
        const target = state.messages.find((m) => m.id === d.msgId);
        if (target) {
          target.deleted = true;
          target.modRemoved = Boolean(d.modRemoved);
          target.text = '';
          target.attachments = [];
          renderMessageThread({ animateLast: false, scrollToBottom: false });
        }
      }
      loadConversations();
    });

    rt.on('typing', (d) => {
      if (d && d.convId === state.activeConvId && d.from === state.activeOtherId) {
        showTypingIndicator();
      }
    });

    rt.on('profile', (d) => {
      if (d && d.userId && d.ring) {
        updateAllVisibleRingsForUser(d.userId, d.ring);
      }
    });

    rt.on('settings', (d) => {
      if (!d) return;
      state.profile = Object.assign(state.profile, d);
      if (d.effectiveRing) updateAllVisibleRingsForUser(selfId, d.effectiveRing);
      if (d.ui && d.ui.msgSize !== undefined) {
        applyChatMsgSize(d.ui.msgSize, { persistLocal: true });
      }
    });

    rt.on('sanction', (d) => {
      if (!d) return;
      state.activeSanction = d.sanction || null;
      if (state.activeSanction && state.activeSanction.type === 'ban') {
        window.location.reload();
        return;
      }
      renderThreadHeader();
    });

    rt.on('sanction_updated', (d) => {
      state.activeSanction = d && d.type && d.type !== 'none' ? d : null;
      renderThreadHeader();
    });

    rt.on('site_warning', (d) => {
      window.dispatchEvent(new CustomEvent('piyade:site-warning', { detail: d || {} }));
    });

    rt.on('account_suspended', (d) => {
      window.dispatchEvent(new CustomEvent('piyade:account-suspended', { detail: d || {} }));
    });

    rt.on('report_update', (d) => {
      if (!d) return;
      const msg =
        d.outcome === 'action_taken'
          ? i18n.reportResolvedAction
          : i18n.reportResolvedNoAction;
      showToast('🛡️', msg || '', { variant: 'info' });
    });

    window.addEventListener('online', () => {
      flushOutboxQueue();
    });
  }

  // ==========================================================================
  // 12) ETKİNLİK BAĞLANTILARI VE MOBİL VISUALVIEWPORT
  // ==========================================================================
  function closeHeaderMenu() {
    if (els.headerMenu) els.headerMenu.hidden = true;
    if (els.headerMenuBtn) els.headerMenuBtn.setAttribute('aria-expanded', 'false');
  }

  if (els.searchInput) {
    els.searchInput.addEventListener('input', () => {
      clearTimeout(dirSearchTimer);
      const val = els.searchInput.value;
      dirSearchTimer = setTimeout(() => searchDirectory(val), 240);
    });
  }

  if (els.searchClearBtn) {
    els.searchClearBtn.addEventListener('click', () => {
      els.searchInput.value = '';
      els.directorySection.hidden = true;
      els.searchClearBtn.hidden = true;
      els.searchInput.focus();
    });
  }

  if (els.mobileBackBtn) {
    els.mobileBackBtn.addEventListener('click', () => {
      appEl.classList.remove('is-thread-open');
      closeEmojiPicker();
      closeHeaderMenu();
    });
  }

  if (els.retentionInfoBtn) {
    els.retentionInfoBtn.addEventListener('click', () => {
      const nextStr =
        boot.retentionInfo && boot.retentionInfo.nextCleanupAt
          ? new Date(boot.retentionInfo.nextCleanupAt).toLocaleString(localeTag, {
              timeZone: 'Europe/Istanbul',
              dateStyle: 'short',
              timeStyle: 'short',
            })
          : '03:00';
      els.retentionPopoverBody.textContent = (i18n.retentionTooltipDesc || '').replace('{next}', nextStr);
      els.retentionPopover.hidden = !els.retentionPopover.hidden;
    });
  }

  if (els.headerMenuBtn) {
    els.headerMenuBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const willOpen = els.headerMenu.hidden;
      els.headerMenu.hidden = !willOpen;
      els.headerMenuBtn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    });
  }

  if (els.headerProfileBtn) {
    els.headerProfileBtn.addEventListener('click', () => {
      if (state.activeMode === 'dm' && state.activeOtherId && state.activeOther) {
        openMemberProfileCard(state.activeOtherId, els.headerProfileBtn, state.activeOther);
      }
    });
  }
  if (els.menuMuteGroupBtn) els.menuMuteGroupBtn.addEventListener('click', handleToggleGroupMute);
  if (els.menuBlockBtn) els.menuBlockBtn.addEventListener('click', handleToggleBlock);
  if (els.quickUnblockBtn) els.quickUnblockBtn.addEventListener('click', handleToggleBlock);
  if (els.loadOlderBtn) els.loadOlderBtn.addEventListener('click', loadOlderMessages);

  if (els.messagesScroll) {
    els.messagesScroll.addEventListener('scroll', () => {
      if (els.messagesScroll.scrollTop < 60 && state.hasMoreOlder && !state.loadingOlder) {
        loadOlderMessages();
      }
      updateJumpToBottomButton();
    });
  }

  if (els.jumpToBottomBtn) {
    els.jumpToBottomBtn.addEventListener('click', () => {
      scrollThreadToBottom(true);
    });
  }

  if (els.composerForm) {
    els.composerForm.addEventListener('submit', handleSendMessage);
  }

  if (els.messageInput) {
    els.messageInput.addEventListener('input', () => {
      autoResizeTextarea();
      updateComposerControls();
      maybeNotifyTyping();
    });
    els.messageInput.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' && !ev.shiftKey) {
        ev.preventDefault();
        if (!els.sendBtn.disabled) handleSendMessage();
      }
    });
  }

  if (els.emojiToggleBtn) {
    els.emojiToggleBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      toggleEmojiPicker();
    });
  }
  if (els.emojiCloseBtn) els.emojiCloseBtn.addEventListener('click', closeEmojiPicker);
  if (els.emojiSearch) {
    els.emojiSearch.addEventListener('input', () => {
      state.emojiSearchQuery = els.emojiSearch.value;
      renderEmojiGrid();
    });
  }

  if (els.openSettingsBtn) els.openSettingsBtn.addEventListener('click', openSettingsModal);
  if (els.settingsCloseBtn) els.settingsCloseBtn.addEventListener('click', () => closeSettingsModal({ revertPreview: true }));
  if (els.settingsCancelBtn) els.settingsCancelBtn.addEventListener('click', () => closeSettingsModal({ revertPreview: true }));
  if (els.settingsSaveBtn) els.settingsSaveBtn.addEventListener('click', saveSettingsModal);

  if (els.setMsgSizeRange) {
    els.setMsgSizeRange.addEventListener('input', () => {
      const nextVal = normalizeMsgSize(parseFloat(els.setMsgSizeRange.value));
      state.settingsDraft.msgSize = nextVal;
      syncAppearanceControls(nextVal);
      applyChatMsgSize(nextVal, { persistLocal: false });
    });
  }

  document.querySelectorAll('[data-msg-size-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetVal = normalizeMsgSize(parseFloat(btn.getAttribute('data-msg-size-preset')));
      state.settingsDraft.msgSize = targetVal;
      syncAppearanceControls(targetVal);
      applyChatMsgSize(targetVal, { persistLocal: false });
    });
  });

  if (els.resetMsgSizeBtn) {
    els.resetMsgSizeBtn.addEventListener('click', () => {
      state.settingsDraft.msgSize = MSG_SIZE_DEFAULT;
      syncAppearanceControls(MSG_SIZE_DEFAULT);
      applyChatMsgSize(MSG_SIZE_DEFAULT, { persistLocal: false });
    });
  }

  document.querySelectorAll('[data-settings-tab]').forEach((tabBtn) => {
    tabBtn.addEventListener('click', () => {
      const target = tabBtn.dataset.settingsTab;
      document.querySelectorAll('[data-settings-tab]').forEach((b) => {
        const active = b.dataset.settingsTab === target;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      const pRing = document.getElementById('chatSettingsPanelRing');
      const pApp = document.getElementById('chatSettingsPanelAppearance');
      const pPriv = document.getElementById('chatSettingsPanelPrivacy');
      const pBlk = document.getElementById('chatSettingsPanelBlocked');
      if (pRing) pRing.hidden = target !== 'ring';
      if (pApp) pApp.hidden = target !== 'appearance';
      if (pPriv) pPriv.hidden = target !== 'privacy';
      if (pBlk) pBlk.hidden = target !== 'blocked';
    });
  });

  if (els.customAddColorBtn) {
    els.customAddColorBtn.addEventListener('click', () => {
      if (state.settingsDraft.customColors.length < 4) {
        const nextSample = DEFAULT_PRESET.colors[state.settingsDraft.customColors.length % DEFAULT_PRESET.colors.length];
        state.settingsDraft.customColors.push(nextSample);
        renderCustomColorsBuilder();
        if (state.settingsDraft.ringId === 'custom') renderRingLivePreview();
      }
    });
  }
  if (els.customSpinCheck) {
    els.customSpinCheck.addEventListener('change', () => {
      state.settingsDraft.customSpin = els.customSpinCheck.checked;
      if (state.settingsDraft.ringId === 'custom') renderRingLivePreview();
    });
  }
  if (els.customApplyBtn) {
    els.customApplyBtn.addEventListener('click', () => {
      state.settingsDraft.ringId = 'custom';
      renderRingLivePreview();
      renderRingPresetGrid();
    });
  }

  if (els.enableBrowserNotifyBtn) {
    els.enableBrowserNotifyBtn.addEventListener('click', async () => {
      if (typeof window.Notification === 'undefined') return;
      try {
        const perm = await Notification.requestPermission();
        if (perm === 'granted') {
          state.profile.notify.browser = true;
        }
        updateBrowserNotifyStatusUI();
      } catch (_) {}
    });
  }

  document.addEventListener('click', (ev) => {
    if (
      state.openMsgMenuWrap &&
      state.openMsgMenuWrap.wrap &&
      !state.openMsgMenuWrap.wrap.contains(ev.target)
    ) {
      closeActiveMessageMenu();
    }
    if (els.headerMenu && !els.headerMenu.hidden && !els.headerMenu.contains(ev.target)) {
      closeHeaderMenu();
    }
    if (
      els.emojiPopover &&
      !els.emojiPopover.hidden &&
      !els.emojiPopover.contains(ev.target) &&
      ev.target !== els.emojiToggleBtn
    ) {
      closeEmojiPicker();
    }
    if (
      els.retentionPopover &&
      !els.retentionPopover.hidden &&
      !els.retentionPopover.contains(ev.target) &&
      !els.retentionInfoBtn.contains(ev.target)
    ) {
      els.retentionPopover.hidden = true;
    }
  });

  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      closeActiveMessageMenu();
      closeEmojiPicker();
      closeHeaderMenu();
      if (els.retentionPopover) els.retentionPopover.hidden = true;
      if (els.settingsModal && !els.settingsModal.hidden) closeSettingsModal();
    }
  });

  // Composer yüksekliğini canlı takip et (çerez çubuğu ve "Yeni mesajlara git" çakışmasın)
  if (els.composerShell) {
    const syncComposerHeight = () => {
      const h = els.composerShell.hidden ? 0 : Math.round(els.composerShell.offsetHeight || 74);
      document.documentElement.style.setProperty('--chat-composer-h', `${h}px`);
    };
    syncComposerHeight();
    if (typeof window.ResizeObserver === 'function') {
      try {
        const cro = new ResizeObserver(syncComposerHeight);
        cro.observe(els.composerShell);
      } catch (_) {}
    }
  }

  // Mobil sanal klavye yüksekliği takibi (visualViewport)
  if (window.visualViewport) {
    const syncViewportHeight = () => {
      document.documentElement.style.setProperty('--chat-vh', `${Math.round(window.visualViewport.height)}px`);
    };
    syncViewportHeight();
    window.visualViewport.addEventListener('resize', syncViewportHeight);
  }

  window.addEventListener('beforeunload', () => {
    saveCurrentDraft();
  });

  // Parça 3, 4 & Profil Kartı genişletme arayüzü
  window.PiyadeChatApp = {
    boot,
    state,
    els,
    apiJson,
    showToast,
    showConfirmModal,
    openGroup,
    openConversation,
    loadConversations,
    renderThreadHeader,
    renderMessageThread,
    updateComposerControls,
    playChatSound,
    createRingAvatarEl,
    scrollThreadToBottom,
    flushOutboxQueue,
    retryOutboxItem,
    removeOutboxItem,
    getOfflineIndicator: () => state.offlineIndicator,
    openProfileCard: openMemberProfileCard,
    openReportForMember: (targetUserId) => {
      if (state.activeMode === 'group' && state.activeGroupId) {
        openReportModal({ groupId: state.activeGroupId, otherId: targetUserId, msgId: null });
      } else {
        openReportModal({ otherId: targetUserId, msgId: null });
      }
    },
  };

  // Parça 4: Raporlama İşleyicileri (DM ve Genel Sohbet grubu)
  function openReportModal(opts = null) {
    if (!els.reportModal) return;
    let target = { otherId: null, groupId: null, msgId: null };
    if (typeof opts === 'string') {
      target = { otherId: state.activeOtherId, groupId: state.activeGroupId, msgId: opts };
    } else if (opts && typeof opts === 'object') {
      target = {
        otherId: opts.otherId || (opts.groupId ? null : state.activeOtherId),
        groupId: opts.groupId || null,
        msgId: opts.msgId || null,
      };
    } else {
      target = { otherId: state.activeOtherId, groupId: state.activeGroupId, msgId: null };
    }
    if (!target.otherId && !target.groupId) return;
    state.reportTarget = target;
    if (els.reportNote) els.reportNote.value = '';
    if (els.reportError) {
      els.reportError.hidden = true;
      els.reportError.textContent = '';
    }
    closeHeaderMenu();
    els.reportModal.hidden = false;
    els.reportModal.setAttribute('aria-hidden', 'false');
    if (els.reportCategory) els.reportCategory.focus();
  }

  function closeReportModal() {
    if (!els.reportModal) return;
    els.reportModal.hidden = true;
    els.reportModal.setAttribute('aria-hidden', 'true');
    state.reportTarget = { otherId: null, groupId: null, msgId: null };
  }

  if (els.menuReportBtn) {
    els.menuReportBtn.addEventListener('click', () => openReportModal({ otherId: state.activeOtherId, msgId: null }));
  }
  if (els.reportCloseBtn) els.reportCloseBtn.addEventListener('click', closeReportModal);
  if (els.reportCancelBtn) els.reportCancelBtn.addEventListener('click', closeReportModal);

  if (els.reportForm) {
    els.reportForm.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const rt = state.reportTarget || {};
      if (!rt.otherId && !rt.groupId) return;
      if (els.reportError) els.reportError.hidden = true;
      if (els.reportSubmitBtn) els.reportSubmitBtn.disabled = true;
      try {
        const body = {
          category: els.reportCategory ? els.reportCategory.value : 'other',
          note: els.reportNote ? els.reportNote.value : '',
        };
        if (rt.groupId) body.groupId = rt.groupId;
        if (rt.otherId) body.otherId = rt.otherId;
        if (rt.msgId) body.msgId = rt.msgId;

        const res = await apiJson('/sohbet/api/raporla', {
          method: 'POST',
          body,
        });
        closeReportModal();
        showToast('🛡️', res.message || i18n.reportReceivedToast || 'Raporun alındı.', { variant: 'success' });
      } catch (err) {
        if (els.reportError) {
          els.reportError.textContent = err.message || 'Rapor gönderilemedi.';
          els.reportError.hidden = false;
        }
      } finally {
        if (els.reportSubmitBtn) els.reportSubmitBtn.disabled = false;
      }
    });
  }

  // Okunmamış rapor sonuç bildirimlerini göster
  if (Array.isArray(boot.unreadNotices) && boot.unreadNotices.length > 0) {
    for (const n of boot.unreadNotices) {
      if (n.type === 'report_resolved') {
        const text = n.outcome === 'action_taken' ? i18n.reportResolvedAction : i18n.reportResolvedNoAction;
        showToast('🛡️', text || '', { variant: 'info' });
      } else if (n.type === 'mod_warning' && n.text) {
        showToast('⚠️', n.text, { variant: 'warning' });
      }
    }
  }

  // İlk yükleme: bekleyen outbox kuyruğunu oku, sohbetleri yükle ve merkezi canlı bağlantıyı başlat
  loadOutboxFromStorage();
  loadConversations().then(() => {
    if (boot.requestedOtherId) {
      openConversation(boot.requestedOtherId);
    } else if (boot.defaultGroupId) {
      openGroup(boot.defaultGroupId);
    }
  });
  connectRealtime();
})();
