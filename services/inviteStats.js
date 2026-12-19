'use strict';
/**
 * Davet bağlantısı sayaçları. Kişisel veri YOK: IP, çerez, kullanıcı kimliği saklanmaz.
 * Yalnızca gün + kaynak başına "sayfa görüntüleme" ve "katıl tıklaması" sayısı tutulur.
 */
const fs = require('fs');
const path = require('path');

const FILE = path.join(process.env.RAILWAY_VOLUME_MOUNT_PATH || path.join(process.cwd(), '.data'), 'invite-stats.json');
const SOURCES = new Set([
  'youtube', 'instagram', 'tiktok', 'reddit', 'x', 'disboard', 'topgg', 'discordscom',
  'google', 'bing', 'site', 'shopier', 'roblox', 'steam', 'forum', 'arkadas', 'diger',
]);
const BOT_UA = /bot|crawl|spider|preview|facebookexternalhit|slurp|embedly|whatsapp|telegram|discord|curl|wget|python-requests|headless/i;

let data = { days: {} };
let dirty = false;

function load() {
  try {
    const d = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    if (d && typeof d.days === 'object') data = d;
  } catch (_) {
    /* dosya yok: sıfırdan başla */
  }
}

function save() {
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    const tmp = FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, FILE);
    dirty = false;
  } catch (e) {
    console.error('[DAVET İSTATİSTİK] yazılamadı:', e.message);
  }
}

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date());

function normalizeSource(s) {
  const k = String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 20);
  return SOURCES.has(k) ? k : 'diger';
}

/** kind: 'view' (davet sayfası açıldı) | 'click' (Discord'a Katıl'a basıldı). Bot/önizleme isteği sayılmaz. */
function record(source, kind, userAgent) {
  if (BOT_UA.test(String(userAgent || ''))) return false;
  const day = today();
  const s = normalizeSource(source);
  data.days[day] = data.days[day] || {};
  data.days[day][s] = data.days[day][s] || { view: 0, click: 0 };
  data.days[day][s][kind === 'click' ? 'click' : 'view']++;
  dirty = true;
  return true;
}

/** Son N günün kaynak bazlı toplamı. */
function summary(days) {
  const n = Math.min(Math.max(Number(days) || 30, 1), 365);
  const limit = Date.now() - n * 86400000;
  const out = {};
  for (const [day, srcs] of Object.entries(data.days)) {
    if (new Date(day + 'T12:00:00Z').getTime() < limit) continue;
    for (const [s, v] of Object.entries(srcs)) {
      out[s] = out[s] || { view: 0, click: 0 };
      out[s].view += v.view;
      out[s].click += v.click;
    }
  }
  return out;
}

function prune() {
  const keys = Object.keys(data.days).sort();
  while (keys.length > 400) delete data.days[keys.shift()];
}

load();
const timer = setInterval(() => {
  if (dirty) {
    prune();
    save();
  }
}, 30 * 1000);
if (timer.unref) timer.unref();
process.on('SIGTERM', () => {
  if (dirty) save();
});

module.exports = { record, summary, normalizeSource, SOURCES, _flush: save };
