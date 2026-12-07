/**
 * ==============================================================================
 * 📜 PIYADE WORLD — EKONOMİ İLK KULLANIM BİLGİLENDİRME VE KABUL DEPOSU
 * ==============================================================================
 * - Her ekonomi hesabı (d:<id> | g:<memberId>) için kabul edilen sürümlü
 *   ekonomi bilgilendirme / kural kabulünü atomik JSON dosyasında saklar.
 * - Sürüm yükseldiğinde kullanıcıdan yeniden kabul istenir.
 * - Hesap silindiğinde kayıt temizlenir.
 * ==============================================================================
 */

const fs = require('fs');
const path = require('path');
const economyConfig = require('../config/economy.config');

class EconomyTermsStore {
  constructor({ dataDir = null } = {}) {
    this.dataDir = dataDir ? path.resolve(dataDir) : economyConfig.resolveEconomyUiDataDir();
    this.filePath = path.join(this.dataDir, 'terms-acceptance.json');
    this.state = null;
  }

  _load() {
    if (this.state) return this.state;
    const tryRead = (p) => {
      if (!fs.existsSync(p)) return null;
      try {
        const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
        if (parsed && typeof parsed === 'object' && parsed.accepted && typeof parsed.accepted === 'object') {
          return parsed;
        }
      } catch (_) {}
      return null;
    };
    this.state = tryRead(this.filePath) || tryRead(`${this.filePath}.bak`) || { schemaVersion: 1, accepted: {} };
    return this.state;
  }

  _save() {
    if (!this.state) return;
    fs.mkdirSync(this.dataDir, { recursive: true });
    const tmpPath = `${this.filePath}.tmp.${process.pid}.${Date.now()}`;
    const bakPath = `${this.filePath}.bak`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.state, null, 2), 'utf8');
    if (fs.existsSync(this.filePath)) {
      try {
        fs.copyFileSync(this.filePath, bakPath);
      } catch (_) {}
    }
    fs.renameSync(tmpPath, this.filePath);
  }

  hasAccepted(acct, requiredVersion = economyConfig.ECONOMY_TERMS_VERSION) {
    const clean = String(acct || '').trim();
    if (!clean) return false;
    const st = this._load();
    const rec = st.accepted[clean];
    return Boolean(rec && rec.version === String(requiredVersion));
  }

  getRecord(acct) {
    const clean = String(acct || '').trim();
    if (!clean) return null;
    const st = this._load();
    return st.accepted[clean] ? { ...st.accepted[clean] } : null;
  }

  recordAcceptance(acct, version = economyConfig.ECONOMY_TERMS_VERSION) {
    const clean = String(acct || '').trim();
    if (!clean) return null;
    const st = this._load();
    const rec = {
      version: String(version || economyConfig.ECONOMY_TERMS_VERSION),
      acceptedAt: Date.now(),
    };
    st.accepted[clean] = rec;
    this._save();
    return { ...rec };
  }

  deleteAccount(acct) {
    const clean = String(acct || '').trim();
    if (!clean) return false;
    const st = this._load();
    if (!st.accepted[clean]) return false;
    delete st.accepted[clean];
    this._save();
    return true;
  }

  flush() {
    if (this.state) {
      try {
        this._save();
      } catch (_) {}
    }
  }
}

let singletonStore = null;

function getEconomyTermsStore(opts = null) {
  if (opts && opts.dataDir) {
    return new EconomyTermsStore(opts);
  }
  if (!singletonStore) {
    singletonStore = new EconomyTermsStore();
  }
  return singletonStore;
}

function resetEconomyTermsStore() {
  singletonStore = null;
}

function setEconomyTermsStoreForTesting(instance) {
  singletonStore = instance || null;
}

module.exports = {
  EconomyTermsStore,
  getEconomyTermsStore,
  resetEconomyTermsStore,
  setEconomyTermsStoreForTesting,
};
