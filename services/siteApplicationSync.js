const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const authConfig = require('../config/auth.config');
const botApiClient = require('./botApiClient');
const { getMemberStore, APPLICATION_ID_RE } = require('./memberStore');

/**
 * Atomik JSONL yazımı: geçici dosya + .bak + rename ile yarım yazılmış satır riskini sıfırlar.
 */
function atomicWriteJsonl(filePath, items) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}.${crypto.randomBytes(3).toString('hex')}`;
  const bakPath = `${filePath}.bak`;
  const lines = (Array.isArray(items) ? items : [])
    .filter(Boolean)
    .map((item) => JSON.stringify(item))
    .join('\n');
  const content = lines ? `${lines}\n` : '';
  fs.writeFileSync(tmpPath, content, { encoding: 'utf8', mode: 0o600 });
  if (fs.existsSync(filePath)) {
    try {
      fs.copyFileSync(filePath, bakPath);
    } catch (_) {}
  }
  fs.renameSync(tmpPath, filePath);
}

function safeReadJsonl(filePath) {
  for (const candidate of [filePath, `${filePath}.bak`]) {
    if (!fs.existsSync(candidate)) continue;
    try {
      const raw = fs.readFileSync(candidate, 'utf8');
      if (!raw.trim()) return [];
      const out = [];
      for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          out.push(JSON.parse(trimmed));
        } catch (_) {}
      }
      return out;
    } catch (_) {}
  }
  return [];
}

/**
 * Üye kaydını botun POST /api/site-applications sözleşmesine uygun,
 * kişisel veri azaltılmış (e-posta, Google adı, googleSub, IP ASLA yok) gövdeye dönüştürür.
 */
function buildBotApplicationPayload(member) {
  if (!member || typeof member !== 'object') return null;
  const ageGroupBot = authConfig.mapSiteAgeGroupToBot(member.ageGroup);
  const games = (Array.isArray(member.games) ? member.games : [])
    .filter((g) => g && g.id && g.username)
    .map((g) => ({
      id: String(g.id).trim().toLowerCase(),
      username: String(g.username).trim(),
    }));

  const payload = {
    applicationId: String(member.applicationId || '').trim(),
    ownerRef: String(member.id || '').trim(),
    nickname: String(member.nickname || '').trim(),
    accountName: String(member.displayName || member.nickname || '').trim(),
    ageGroup: ageGroupBot || '18+',
    parentConsent: ageGroupBot === '13-17' ? Boolean(member.parentConsent) : false,
    games,
    lang: member.applicationLang === 'en' ? 'en' : 'tr',
    submittedAt: Number(member.submittedAt) || Number(member.createdAt) || Date.now(),
  };

  if (member.gender === 'male' || member.gender === 'female') {
    payload.gender = member.gender;
  }

  return payload;
}

/**
 * Google Site Başvurusu Outbox (atomik ${VOLUME}/members/outbox.jsonl) ve
 * 15 sn'lik Toplu Durum Senkronizasyonu (GET /api/site-applications?ids=...).
 */
class SiteApplicationSyncService {
  constructor(options = {}) {
    this._memberStoreOverride = options.memberStore || null;
    this._botClient = options.botApiClient || botApiClient;
    this._intervalMs = Number(options.intervalMs) || authConfig.APPLICATION_SYNC_INTERVAL_MS;
    this._outboxBaseRetryMs = Number(options.outboxBaseRetryMs) || authConfig.OUTBOX_BASE_RETRY_MS;
    this._outboxMaxRetryMs = Number(options.outboxMaxRetryMs) || authConfig.OUTBOX_MAX_RETRY_MS;
    this._outboxMaxAgeMs = Number(options.outboxMaxAgeMs) || authConfig.OUTBOX_MAX_AGE_MS;
    this._singleSyncMinIntervalMs = Number(options.singleSyncMinIntervalMs) || 5000;

    this._timer = null;
    this._tickInFlight = false;
    this._lastSingleCheckByMember = new Map();
  }

  getMemberStore() {
    return this._memberStoreOverride || getMemberStore();
  }

  getOutboxFilePath() {
    const store = this.getMemberStore();
    return path.join(store.baseDir, 'outbox.jsonl');
  }

  listOutbox() {
    return safeReadJsonl(this.getOutboxFilePath());
  }

  _saveOutbox(entries) {
    atomicWriteJsonl(this.getOutboxFilePath(), entries);
  }

  findOutboxEntry(applicationId) {
    const cleanId = String(applicationId || '').trim();
    if (!cleanId) return null;
    return this.listOutbox().find((e) => e && e.applicationId === cleanId) || null;
  }

  /**
   * Bota iletilemeyen (offline / 503 STAFF_CHANNEL_UNAVAILABLE) başvuruyu outbox.jsonl kuyruğuna alır.
   */
  enqueue(member, { errorCode = 'BOT_UNREACHABLE', nowMs = Date.now(), payload = null } = {}) {
    if (!member || !member.id || !member.applicationId) return null;
    const builtPayload = payload || buildBotApplicationPayload(member);
    if (!builtPayload) return null;

    const entries = this.listOutbox().filter(
      (e) => e && e.applicationId !== member.applicationId && e.memberId !== member.id
    );

    const entry = {
      applicationId: member.applicationId,
      memberId: member.id,
      payload: builtPayload,
      enqueuedAt: nowMs,
      attempts: 0,
      nextRetryAt: nowMs + this._outboxBaseRetryMs,
      lastAttemptAt: nowMs,
      lastErrorCode: String(errorCode || 'BOT_UNREACHABLE'),
    };
    entries.push(entry);
    this._saveOutbox(entries);

    this.getMemberStore().updateMember(member.id, {
      outboxState: 'queued',
      outboxFailedAt: null,
      outboxErrorCode: null,
    });
    return entry;
  }

  removeFromOutbox(applicationId) {
    const cleanId = String(applicationId || '').trim();
    if (!cleanId) return false;
    const entries = this.listOutbox();
    const filtered = entries.filter((e) => e && e.applicationId !== cleanId);
    if (filtered.length === entries.length) return false;
    this._saveOutbox(filtered);
    return true;
  }

  removeOutboxForMember(memberId) {
    const cleanId = String(memberId || '').trim();
    if (!cleanId) return false;
    const entries = this.listOutbox();
    const filtered = entries.filter((e) => e && e.memberId !== cleanId);
    if (filtered.length === entries.length) return false;
    this._saveOutbox(filtered);
    return true;
  }

  /**
   * Başvuruyu bota hemen göndermeyi dener; geçici hatada outbox kuyruğuna alır.
   */
  async submitOrEnqueue(member, { nowMs = Date.now() } = {}) {
    const payload = buildBotApplicationPayload(member);
    const res = await this._botClient.submitSiteApplication(payload);

    if (res.ok || res.code === 'PENDING_EXISTS') {
      this.removeFromOutbox(member.applicationId);
      this.getMemberStore().updateMember(member.id, {
        outboxState: 'sent',
        outboxFailedAt: null,
        outboxErrorCode: null,
      });
      return { ok: true, queued: false, res };
    }

    if (res.retryable) {
      this.enqueue(member, { errorCode: res.code, nowMs, payload });
      return { ok: true, queued: true, code: res.code, res };
    }

    return { ok: false, queued: false, code: res.code || 'VALIDATION_ERROR', res };
  }

  /**
   * Kuyruktaki vadesi gelmiş başvuruları üstel geri çekilmeyle (30s -> 60s -> 120s ... <= 15dk, max 24sa) dener.
   */
  async processOutboxOnce({ nowMs = Date.now() } = {}) {
    const entries = this.listOutbox();
    if (entries.length === 0) {
      return { processed: 0, sent: 0, failed: 0, remaining: 0 };
    }

    const store = this.getMemberStore();
    const nextEntries = [];
    let processed = 0;
    let sent = 0;
    let failed = 0;
    let changed = false;

    for (const entry of entries) {
      if (!entry || !entry.applicationId || !entry.memberId) {
        changed = true;
        continue;
      }

      const member = store.findById(entry.memberId);
      if (!member || member.status !== 'pending' || member.applicationId !== entry.applicationId) {
        changed = true;
        continue;
      }

      if (nowMs - (Number(entry.enqueuedAt) || nowMs) >= this._outboxMaxAgeMs) {
        changed = true;
        failed += 1;
        store.updateMember(member.id, {
          outboxState: 'failed',
          outboxFailedAt: nowMs,
          outboxErrorCode: entry.lastErrorCode || 'OUTBOX_EXPIRED',
        });
        store.appendAudit({ action: 'google_outbox_expired' });
        continue;
      }

      if ((Number(entry.nextRetryAt) || 0) > nowMs) {
        nextEntries.push(entry);
        continue;
      }

      processed += 1;
      changed = true;
      const res = await this._botClient.submitSiteApplication(entry.payload);

      if (res.ok || res.code === 'PENDING_EXISTS') {
        sent += 1;
        store.updateMember(member.id, {
          outboxState: 'sent',
          outboxFailedAt: null,
          outboxErrorCode: null,
        });
        store.appendAudit({ action: 'google_outbox_delivered' });
        continue;
      }

      if (!res.retryable) {
        failed += 1;
        store.updateMember(member.id, {
          outboxState: 'failed',
          outboxFailedAt: nowMs,
          outboxErrorCode: res.code || 'PERMANENT_ERROR',
        });
        store.appendAudit({ action: 'google_outbox_permanent_error', detail: String(res.code || '') });
        continue;
      }

      const nextAttempts = (Number(entry.attempts) || 0) + 1;
      const delay = Math.min(
        this._outboxMaxRetryMs,
        this._outboxBaseRetryMs * Math.pow(2, Math.max(0, nextAttempts - 1))
      );
      nextEntries.push({
        ...entry,
        attempts: nextAttempts,
        lastAttemptAt: nowMs,
        nextRetryAt: nowMs + delay,
        lastErrorCode: res.code || 'BOT_UNREACHABLE',
      });
    }

    if (changed) {
      this._saveOutbox(nextEntries);
    }

    return {
      processed,
      sent,
      failed,
      remaining: nextEntries.length,
    };
  }

  /**
   * 404 UNKNOWN_APPLICATION (veya toplu sorguda missing) dönen bekleyen başvuruyu
   * TEK KEZ otomatik yeniden gönderir (örn. bot verisi sıfırlandıysa).
   */
  async _maybeAutoResendUnknown(member, { nowMs = Date.now() } = {}) {
    const store = this.getMemberStore();
    if (!member || member.status !== 'pending' || !member.applicationId) return false;
    if (member.unknownResentForAppId === member.applicationId) {
      return false;
    }

    store.updateMember(member.id, {
      unknownResentForAppId: member.applicationId,
    });

    const fresh = store.findById(member.id) || member;
    const outcome = await this.submitOrEnqueue(fresh, { nowMs });
    if (!outcome.ok) {
      store.updateMember(member.id, {
        outboxState: 'failed',
        outboxFailedAt: nowMs,
        outboxErrorCode: outcome.code || 'RESEND_FAILED',
      });
      return false;
    }
    store.appendAudit({ action: 'google_application_unknown_auto_resent' });
    return true;
  }

  /**
   * Bekleyen başvuruları en fazla 50'lik paketlerle bota sorar (GET /api/site-applications?ids=...).
   */
  async syncPendingApplicationsOnce({ nowMs = Date.now() } = {}) {
    const store = this.getMemberStore();
    const pendingMembers = store.listPendingMembers();
    if (pendingMembers.length === 0) {
      return { checked: 0, updated: 0, resent: 0 };
    }

    const outboxIds = new Set(this.listOutbox().map((e) => e && e.applicationId).filter(Boolean));
    const syncable = pendingMembers.filter(
      (m) =>
        m &&
        m.applicationId &&
        APPLICATION_ID_RE.test(m.applicationId) &&
        !outboxIds.has(m.applicationId) &&
        m.outboxState !== 'failed'
    );

    if (syncable.length === 0) {
      return { checked: 0, updated: 0, resent: 0 };
    }

    const byAppId = new Map(syncable.map((m) => [m.applicationId, m]));
    let updated = 0;
    let resent = 0;
    let checked = 0;

    for (let i = 0; i < syncable.length; i += 50) {
      const chunk = syncable.slice(i, i + 50);
      const ids = chunk.map((m) => m.applicationId);
      checked += ids.length;

      const batchRes = await this._botClient.getSiteApplicationsBatch(ids);
      if (!batchRes.ok) {
        // Bot geçici ulaşılamazsa sessizce sonraki döngüyü bekle
        continue;
      }

      for (const app of batchRes.applications || []) {
        if (!app || !app.id) continue;
        const member = byAppId.get(String(app.id));
        if (!member) continue;
        const st = String(app.status || '').toLowerCase();
        if (['approved', 'rejected', 'expired', 'withdrawn'].includes(st)) {
          const applied = store.applyApplicationDecision(member.id, {
            status: st,
            decidedAt: app.decidedAt || nowMs,
            reason: app.reason || null,
            nowMs,
          });
          if (applied.ok && applied.changed) {
            updated += 1;
          }
        }
      }

      for (const missingId of batchRes.missing || []) {
        const member = byAppId.get(String(missingId));
        if (!member) continue;
        const didResend = await this._maybeAutoResendUnknown(member, { nowMs });
        if (didResend) resent += 1;
      }
    }

    return { checked, updated, resent };
  }

  /**
   * Durum sayfası (/api/basvuru-durumu) 10 sn'lik yoklama yaptığında tek üye için güncel durumu teyit eder.
   */
  async syncSingleMemberStatus(memberId, { nowMs = Date.now(), force = false } = {}) {
    const store = this.getMemberStore();
    const member = store.findById(memberId);
    if (!member || member.status !== 'pending' || !member.applicationId) {
      return member;
    }

    if (this.findOutboxEntry(member.applicationId)) {
      await this.processOutboxOnce({ nowMs });
      return store.findById(memberId);
    }

    if (member.outboxState === 'failed') {
      return member;
    }

    const lastCheck = this._lastSingleCheckByMember.get(memberId) || 0;
    if (!force && nowMs - lastCheck < this._singleSyncMinIntervalMs) {
      return member;
    }
    this._lastSingleCheckByMember.set(memberId, nowMs);

    const res = await this._botClient.getSiteApplicationStatus(member.applicationId);
    if (res.ok && res.data && res.data.status) {
      const st = String(res.data.status).toLowerCase();
      if (['approved', 'rejected', 'expired', 'withdrawn'].includes(st)) {
        store.applyApplicationDecision(member.id, {
          status: st,
          decidedAt: res.data.decidedAt || nowMs,
          reason: res.data.reason || null,
          nowMs,
        });
      }
      return store.findById(memberId);
    }

    if (res.unknown) {
      await this._maybeAutoResendUnknown(member, { nowMs });
      return store.findById(memberId);
    }

    return member;
  }

  async runTick({ nowMs = Date.now() } = {}) {
    if (this._tickInFlight) return { skipped: true };
    this._tickInFlight = true;
    try {
      const outbox = await this.processOutboxOnce({ nowMs });
      const sync = await this.syncPendingApplicationsOnce({ nowMs });
      return { skipped: false, outbox, sync };
    } finally {
      this._tickInFlight = false;
    }
  }

  startScheduler() {
    if (this._timer) return;
    this._timer = setInterval(() => {
      this.runTick().catch(() => null);
    }, this._intervalMs);
    if (typeof this._timer.unref === 'function') {
      this._timer.unref();
    }
  }

  stopScheduler() {
    if (this._timer) {
      clearInterval(this._timer);
      this._timer = null;
    }
  }
}

let singletonSync = null;

function getSiteApplicationSync(options) {
  if (options && (options.memberStore || options.botApiClient)) {
    return new SiteApplicationSyncService(options);
  }
  if (!singletonSync) {
    singletonSync = new SiteApplicationSyncService();
  }
  return singletonSync;
}

function resetSiteApplicationSyncForTests() {
  if (singletonSync) {
    singletonSync.stopScheduler();
    singletonSync = null;
  }
}

module.exports = {
  SiteApplicationSyncService,
  buildBotApplicationPayload,
  getSiteApplicationSync,
  resetSiteApplicationSyncForTests,
};
