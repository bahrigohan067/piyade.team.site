/**
 * ==============================================================================
 * 💹 PIYADE WORLD — PI_COİN BORSA & EKONOMİ PANELİ MERKEZİ YAPILANDIRMASI
 * ==============================================================================
 * - Bot ekonomi motorunun (1-3. parçalar) site tarafı sözleşme sabitleri,
 *   beyaz liste parametre kuralları, hız sınırları, önbellek süreleri ve
 *   birebir eşleşen tam sayı (BigInt) önizleme matematiği.
 * - KESİN İLKE: Pi_COİN sanal oyun parasıdır; gerçek değeri yoktur.
 * ==============================================================================
 */

const crypto = require('crypto');
const path = require('path');
const appConfig = require('./app.config');

const ECONOMY_TERMS_VERSION = '1.0';

const PROXY_RATE_LIMITS = Object.freeze({
  WRITE_PER_MIN: 40, // Yazan istekler hesap başına dakikada 40
  READ_PER_MIN: 240, // Okuyan istekler hesap başına dakikada 240
  WINDOW_MS: 60 * 1000,
});

const CACHE_TTL_MS = Object.freeze({
  MARKETS_TICK: 2000, // Tick/piyasa listesi önbelleği 2 sn
  MOOD: 2000,
  NEWS: 5000,
  LEADERBOARD: 15000,
  FACT: 5000,
  GAMES_CATALOG: 10000,
});

const ALLOWED_TIMEFRAMES = Object.freeze(['1m', '5m', '15m', '1h', '1d']);
const ALLOWED_EQUITY_PERIODS = Object.freeze(['24h', '7d', '30d', '90d']);
const ALLOWED_ORDER_TYPES = Object.freeze(['limit_buy', 'limit_sell', 'stop_loss', 'take_profit']);
const ALLOWED_GAME_IDS = Object.freeze([
  'yazitura',
  'slot',
  'blackjack',
  'roket',
  'mayin',
  'cark',
  'piyango',
  'duello',
  'kazikazan',
]);
const ALLOWED_HISTORY_CATEGORIES = Object.freeze(['odul', 'transfer', 'borsa', 'oyun', 'ucret']);
const ALLOWED_ORDER_TTL_HOURS = Object.freeze([24, 168]);
const ALLOWED_SESSION_ACTIONS = Object.freeze([
  'hit',
  'stand',
  'double',
  'cashout',
  'tick',
  'reveal',
  'auto_resolve',
]);
const ALLOWED_DUEL_ACTIONS = Object.freeze(['accept', 'decline', 'cancel']);
const ALLOWED_BREAK_HOURS = Object.freeze([1, 24, 168, 720]);
const ALLOWED_LEADERBOARD_PERIODS = Object.freeze(['week', 'month']);

const ASSET_CODE_RE = /^[A-Z0-9]{2,8}$/;
const ENTITY_ID_RE = /^[A-Za-z0-9_-]{3,80}$/;
const ACTING_ACCT_RE = /^(?:d:\d{1,21}|g:[A-Za-z0-9_-]{1,64})$/;

const CHART_TIMEFRAME_MAP = Object.freeze({
  '1S': { tf: '1m', limit: 60 },
  '6S': { tf: '5m', limit: 72 },
  '1G': { tf: '15m', limit: 96 },
  '7G': { tf: '1h', limit: 168 },
  '30G': { tf: '1d', limit: 30 },
  ALL: { tf: '1d', limit: 500 },
});

const KPI_PERIOD_MAP = Object.freeze({
  '1G': '24h',
  '7G': '7d',
  '30G': '30d',
  ALL: '90d',
});

// Bot market.config.js ile birebir ücret/vergi sabitleri (önizleme için)
const TRADE_MATH = Object.freeze({
  MILLI_PER_PI: 1000n,
  MICRO_PER_SHARE: 1_000_000n,
  VALUE_DIVISOR: 1_000_000_000n,
  BUY_BPS: 50n,
  SELL_BPS: 50n,
  MIN_FEE: 1n,
  TAX_PROFIT_PCT: 2n,
  MIN_TRADE: 10n,
  LARGE_TRADE_CONFIRM_PI: 5000,
  TRANSFER_FEE_PCT: 5,
  TRANSFER_MIN_FEE: 1,
  TRANSFER_MIN: 10,
});

// 10 Bilgi Kartı koleksiyonu önizlemesi (bot knowledge/lore/facts.json ile birebir)
const LORE_FACT_CARDS_PREVIEW = Object.freeze([
  { id: 'fact_01', rarity: 'common', icon: '🪙' },
  { id: 'fact_02', rarity: 'uncommon', icon: '🛡️' },
  { id: 'fact_03', rarity: 'rare', icon: '⚡' },
  { id: 'fact_04', rarity: 'common', icon: '🤖' },
  { id: 'fact_05', rarity: 'uncommon', icon: '🥓' },
  { id: 'fact_06', rarity: 'rare', icon: '👑' },
  { id: 'fact_07', rarity: 'epic', icon: '🚂' },
  { id: 'fact_08', rarity: 'common', icon: '🔥' },
  { id: 'fact_09', rarity: 'common', icon: '☀️' },
  { id: 'fact_10', rarity: 'common', icon: '🤝' },
]);

// Kazı Kazan bileti ölçülmüş yüzde (%) hücre yerleşimi (scripts/process-ticket.js çıktısı; 571×1024 ~ 768×1376)
const SCRATCH_TICKET_LAYOUT = Object.freeze({
  width: 571,
  height: 1024,
  aspectRatio: '571 / 1024',
  bg1x: '/img/economy/kazikazan/ticket-bg.webp',
  bg2x: '/img/economy/kazikazan/ticket-bg-2x.webp',
  foilCell: '/img/economy/kazikazan/foil-cell.webp',
  cells: Object.freeze([
    Object.freeze({ index: 0, row: 0, col: 0, leftPct: 14.361, topPct: 44.824, widthPct: 18.389, heightPct: 9.961 }),
    Object.freeze({ index: 1, row: 0, col: 1, leftPct: 40.455, topPct: 44.922, widthPct: 18.739, heightPct: 9.863 }),
    Object.freeze({ index: 2, row: 0, col: 2, leftPct: 67.426, topPct: 44.727, widthPct: 19.44, heightPct: 9.57 }),
    Object.freeze({ index: 3, row: 1, col: 0, leftPct: 14.361, topPct: 57.715, widthPct: 18.564, heightPct: 10.059 }),
    Object.freeze({ index: 4, row: 1, col: 1, leftPct: 40.806, topPct: 57.813, widthPct: 18.389, heightPct: 9.961 }),
    Object.freeze({ index: 5, row: 1, col: 2, leftPct: 67.426, topPct: 57.129, widthPct: 19.44, heightPct: 10.645 }),
    Object.freeze({ index: 6, row: 2, col: 0, leftPct: 14.186, topPct: 70.801, widthPct: 19.79, heightPct: 9.961 }),
    Object.freeze({ index: 7, row: 2, col: 1, leftPct: 40.981, topPct: 70.996, widthPct: 18.564, heightPct: 9.766 }),
    Object.freeze({ index: 8, row: 2, col: 2, leftPct: 67.426, topPct: 70.215, widthPct: 19.44, heightPct: 10.547 }),
  ]),
  footer: Object.freeze({
    leftPct: 9.807,
    topPct: 84.18,
    widthPct: 80.385,
    heightPct: 11.621,
  }),
});

/**
 * Hesap önizlemesi: botun src/economy/market/math.js formülüyle BİREBİR tam sayı (BigInt) alım hesabı.
 */
function computeBuyPreview({ spendPi, priceMilli, buyBps = TRADE_MATH.BUY_BPS, minFee = TRADE_MATH.MIN_FEE }) {
  try {
    const spend = BigInt(String(spendPi).trim());
    const price = BigInt(String(priceMilli).trim());
    if (spend <= 0n || price <= 0n) return null;
    const pctFee = (spend * BigInt(buyBps)) / 10000n;
    const fee = pctFee < BigInt(minFee) ? BigInt(minFee) : pctFee;
    if (spend <= fee) return null;
    const principal = spend - fee;
    const microUnits = (principal * TRADE_MATH.VALUE_DIVISOR) / price;
    if (microUnits <= 0n) return null;
    return {
      spendPi: spend.toString(),
      feePi: fee.toString(),
      principalPi: principal.toString(),
      microUnits: microUnits.toString(),
      priceMilli: price.toString(),
    };
  } catch (_) {
    return null;
  }
}

/**
 * Hesap önizlemesi: botun src/economy/market/math.js formülüyle BİREBİR tam sayı (BigInt) satım hesabı.
 */
function computeSellPreview({
  sellMicroUnits,
  totalMicroUnits,
  totalCostBasisPi,
  priceMilli,
  sellBps = TRADE_MATH.SELL_BPS,
  minFee = TRADE_MATH.MIN_FEE,
  taxProfitPct = TRADE_MATH.TAX_PROFIT_PCT,
}) {
  try {
    const sellUnits = BigInt(String(sellMicroUnits).trim());
    const totalUnits = BigInt(String(totalMicroUnits).trim());
    const totalCost = BigInt(String(totalCostBasisPi || '0').trim());
    const price = BigInt(String(priceMilli).trim());
    if (sellUnits <= 0n || totalUnits <= 0n || sellUnits > totalUnits || price <= 0n) return null;

    const grossValue = (sellUnits * price) / TRADE_MATH.VALUE_DIVISOR;
    const costShare = sellUnits === totalUnits ? totalCost : (totalCost * sellUnits) / totalUnits;

    let fee = 0n;
    if (grossValue > 0n) {
      const pctFee = (grossValue * BigInt(sellBps)) / 10000n;
      fee = pctFee < BigInt(minFee) ? BigInt(minFee) : pctFee;
      if (fee > grossValue) fee = grossValue;
    }

    const realizedPnl = grossValue - costShare;
    let tax = 0n;
    if (realizedPnl > 0n && BigInt(taxProfitPct) > 0n) {
      tax = (realizedPnl * BigInt(taxProfitPct)) / 100n;
      const afterFee = grossValue - fee;
      if (tax > afterFee) tax = afterFee;
    }

    const netPayout = grossValue - fee - tax;
    return {
      sellMicroUnits: sellUnits.toString(),
      grossValuePi: grossValue.toString(),
      costSharePi: costShare.toString(),
      realizedPnlPi: realizedPnl.toString(),
      feePi: fee.toString(),
      taxPi: tax.toString(),
      netPayoutPi: netPayout.toString(),
    };
  } catch (_) {
    return null;
  }
}

function resolveEconomyUiDataDir(envObj = process.env) {
  const vol = String((envObj && envObj.RAILWAY_VOLUME_MOUNT_PATH) || '').trim();
  if (vol) {
    return path.join(path.resolve(vol), 'economy-ui');
  }
  return path.join(__dirname, '..', '.data', 'economy-ui');
}

function isEconomyEnabled(envObj = process.env) {
  return appConfig.isEconomyEnabled(envObj);
}

/**
 * Oturumdaki doğrulanmış kullanıcı nesnesinden X-Acting-Account değerini üretir.
 * ASLA istemciden gelen bir değerle üretilmez.
 */
function resolveActingAccountFromSession(req) {
  if (!req || !req.session || !req.session.user || !req.session.user.id) return null;
  const user = req.session.user;
  const isGoogle =
    (req.session.identity && req.session.identity.kind === 'google') || user.kind === 'google';
  if (isGoogle) {
    const memberId = String(
      (req.session.identity && req.session.identity.memberId) || user.memberId || ''
    ).trim();
    if (!memberId) return null;
    const acct = `g:${memberId}`;
    return ACTING_ACCT_RE.test(acct) ? acct : null;
  }
  const discordId = String(user.id || '').trim();
  if (!discordId) return null;
  const acct = `d:${discordId}`;
  return ACTING_ACCT_RE.test(acct) ? acct : null;
}

/**
 * Hesap kimliğinden (d:<id> | g:<memberId>) deterministik süs sanal hesap numarası üretir.
 * Gerçek kart (16 hane) veya IBAN (TR...) biçimi ASLA değildir: "PYD 4821 7730 1956".
 */
function generateVanityAccountNo(acct) {
  const clean = String(acct || '').trim();
  if (!clean) return 'PYD 0000 0000 0000';
  const digest = crypto.createHash('sha256').update(`piyade-virtual-bank:${clean}`).digest();
  let digits = '';
  for (let i = 0; i < digest.length && digits.length < 12; i += 1) {
    digits += String(digest[i] % 10);
  }
  digits = digits.padEnd(12, '0').slice(0, 12);
  return `PYD ${digits.slice(0, 4)} ${digits.slice(4, 8)} ${digits.slice(8, 12)}`;
}

module.exports = {
  ECONOMY_TERMS_VERSION,
  PROXY_RATE_LIMITS,
  CACHE_TTL_MS,
  ALLOWED_TIMEFRAMES,
  ALLOWED_EQUITY_PERIODS,
  ALLOWED_ORDER_TYPES,
  ALLOWED_ORDER_TTL_HOURS,
  ALLOWED_HISTORY_CATEGORIES,
  ALLOWED_GAME_IDS,
  ALLOWED_SESSION_ACTIONS,
  ALLOWED_DUEL_ACTIONS,
  ALLOWED_BREAK_HOURS,
  ALLOWED_LEADERBOARD_PERIODS,
  ASSET_CODE_RE,
  ENTITY_ID_RE,
  ACTING_ACCT_RE,
  CHART_TIMEFRAME_MAP,
  KPI_PERIOD_MAP,
  TRADE_MATH,
  LORE_FACT_CARDS_PREVIEW,
  SCRATCH_TICKET_LAYOUT,
  computeBuyPreview,
  computeSellPreview,
  resolveEconomyUiDataDir,
  isEconomyEnabled,
  resolveActingAccountFromSession,
  generateVanityAccountNo,
};
