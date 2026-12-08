/**
 * ==============================================================================
 * 💹 PIYADE WORLD — PI_COİN BORSA & EKONOMİ ANA PANEL DENETLEYİCİSİ (economy-app.js)
 * ==============================================================================
 * - Sade, eğlence odaklı 5 sekmeli tek sayfa paneli (#piyasa, #portfoy, #oyunlar,
 *   #cuzdan, #siralama) — üstte yapışkan sekme çubuğu, büyük KPI şeridi YOK.
 * - Doğru K/Z ve yüzde hesabı (bot pnl.today, equityStartOfDay, pnl.todayPct;
 *   taban 0 veya null ise yüzde GİZLENİR).
 * - Ekranın ortasında yaylanarak açılan Varlık Penceresi (odak yakalama, Esc, mobil).
 * - 4 kartlı Otomatik Emir Sihirbazı (canlı cümle önizlemesi, ham terim YOK).
 * - Banka arayüzlü Cüzdan (sanal kart, süs hesap no, 7 günlük SVG grafik, gün gruplu
 *   ekstre, balanceAfter, kişi seçicili havale).
 * - Canlı bildirim zili + toast yığını + "Biliyor muydun?" YALNIZCA yükleme ekranında.
 * ==============================================================================
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.EconomyApp = factory();
    if (typeof document !== 'undefined') {
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => root.EconomyApp.boot());
      } else {
        root.EconomyApp.boot();
      }
    }
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const VALID_TABS = ['piyasa', 'portfoy', 'oyunlar', 'cuzdan', 'siralama'];
  const VALUE_DIVISOR = 1_000_000_000n;

  const DEFAULT_SECTOR_LABELS = Object.freeze({
    holding: { tr: 'Holding', en: 'Holding' },
    precious: { tr: 'Değerli Maden', en: 'Precious Metals' },
    food_logistics: { tr: 'Gıda ve Lojistik', en: 'Food & Logistics' },
    tech: { tr: 'Teknoloji', en: 'Technology' },
    energy: { tr: 'Enerji', en: 'Energy' },
    insurance: { tr: 'Sigorta', en: 'Insurance' },
    defense: { tr: 'Savunma', en: 'Defense' },
    construction: { tr: 'İnşaat', en: 'Construction' },
    consumer_tech: { tr: 'Tüketici Teknolojisi', en: 'Consumer Tech' },
    media: { tr: 'Medya', en: 'Media' },
    logistics: { tr: 'Lojistik', en: 'Logistics' },
    defensive_food: { tr: 'Gıda', en: 'Food' },
    aviation: { tr: 'Ulaşım', en: 'Aviation' },
    sports: { tr: 'Spor', en: 'Sports' },
    digital: { tr: 'Dijital Varlık', en: 'Digital Assets' },
    viral: { tr: 'Topluluk', en: 'Community' },
    startup: { tr: 'Girişim', en: 'Startup' },
    experimental: { tr: 'Deneysel Teknoloji', en: 'Experimental Tech' },
    entertainment: { tr: 'Eğlence', en: 'Entertainment' },
    commodity: { tr: 'Emtia', en: 'Commodities' },
    index: { tr: 'Endeks Fonu', en: 'Index Fund' },
    bond: { tr: 'Tahvil', en: 'Government Bond' },
  });

  const HISTORY_TYPE_META = Object.freeze({
    start_balance: { icon: '🎉', key: 'start_balance', tr: 'Hoş Geldin Bakiyesi', en: 'Starter Balance' },
    daily: { icon: '🎁', key: 'daily', tr: 'Günlük Maaş', en: 'Daily Salary' },
    help: { icon: '🛟', key: 'help', tr: 'Yardım Paketi', en: 'Support Pack' },
    transfer_in: { icon: '📥', key: 'transfer_in', tr: 'Havale (Gelen)', en: 'Incoming Transfer', withDashRef: true },
    transfer_out: { icon: '📤', key: 'transfer_out', tr: 'Havale (Giden)', en: 'Outgoing Transfer', withDashRef: true },
    transfer_fee: { icon: '🧾', key: 'transfer_fee', tr: 'Havale Ücreti', en: 'Transfer Fee' },
    market_buy: { icon: '📈', key: 'market_buy', tr: 'Hisse Alımı', en: 'Asset Purchase', withColonRef: true },
    market_sell: { icon: '📉', key: 'market_sell', tr: 'Hisse Satımı', en: 'Asset Sale', withColonRef: true },
    market_fee: { icon: '🧾', key: 'market_fee', tr: 'İşlem Ücreti', en: 'Trade Fee', withColonRef: true },
    market_tax: { icon: '🏛️', key: 'market_tax', tr: 'Kâr Vergisi', en: 'Profit Tax', withColonRef: true },
    dividend: { icon: '💰', key: 'dividend', tr: 'Temettü Ödemesi', en: 'Dividend Payout', withColonRef: true },
    game_coinflip: { icon: '🪙', key: 'game_coinflip', tr: 'Yazı-Tura', en: 'Coin Flip' },
    game_slot: { icon: '🎰', key: 'game_slot', tr: 'Piyade Slot', en: 'Piyade Slot' },
    game_blackjack: { icon: '🃏', key: 'game_blackjack', tr: 'Blackjack', en: 'Blackjack' },
    game_rocket: { icon: '🚀', key: 'game_rocket', tr: 'Taç Roketi', en: 'Crown Rocket' },
    game_mines: { icon: '💎', key: 'game_mines', tr: 'Mayın', en: 'Mines' },
    game_wheel: { icon: '🎡', key: 'game_wheel', tr: 'Taç Çarkı', en: 'Crown Wheel' },
    game_wheel_free: { icon: '🎁', key: 'game_wheel_free', tr: 'Ücretsiz Günlük Çark', en: 'Free Daily Wheel' },
    game_lottery: { icon: '🎟️', key: 'game_lottery', tr: 'Piyango Bileti', en: 'Lottery Ticket' },
    game_scratch: { icon: '🎫', key: 'game_scratch', tr: 'Kazı Kazan', en: 'Scratch Card' },
    game_duel: { icon: '⚔️', key: 'game_duel', tr: 'Düello', en: 'Duel', withDashRef: true },
    game_other: { icon: '🎲', key: 'game_other', tr: 'Şans Oyunu', en: 'Chance Game' },
    admin_adjust: { icon: '⚖️', key: 'admin_adjust', tr: 'Hesap Düzeltmesi', en: 'Account Adjustment' },
    admin_break_reset: { icon: '🔓', key: 'admin_break_reset', tr: 'Mola Sıfırlama', en: 'Break Reset' },
    account_delete: { icon: '🗑️', key: 'account_delete', tr: 'Hesap Kapanışı', en: 'Account Closure' },
    other: { icon: '📌', key: 'other', tr: 'Diğer İşlem', en: 'Other Transaction' },
  });

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function resolveAssetName(asset, lang = 'tr') {
    if (!asset) return '';
    const isEn = lang === 'en';
    if (asset.name && typeof asset.name === 'object') {
      const v = isEn ? asset.name.en || asset.name.tr : asset.name.tr || asset.name.en;
      if (v) return String(v);
    }
    const flat = isEn ? asset.nameEn || asset.nameTr : asset.nameTr || asset.nameEn;
    if (flat) return String(flat);
    if (typeof asset.name === 'string' && asset.name.trim()) return asset.name.trim();
    return String(asset.code || '');
  }

  function formatPi(val, lang = 'tr', { signed = false } = {}) {
    const n = Number(val);
    if (!Number.isFinite(n)) return '—';
    const sign = signed && n > 0 ? '+' : n < 0 ? '−' : '';
    return `${sign}${Math.round(Math.abs(n)).toLocaleString(lang === 'en' ? 'en-US' : 'tr-TR')} Pi`;
  }

  function formatPriceMilli(priceMilli, lang = 'tr', { includeUnit = true } = {}) {
    const n = Number(priceMilli);
    if (!Number.isFinite(n)) return '—';
    const pi = n / 1000;
    const isEn = lang === 'en';
    const parts = pi.toFixed(2).split('.');
    const intFmt = Number(parts[0]).toLocaleString(isEn ? 'en-US' : 'tr-TR');
    const sep = isEn ? '.' : ',';
    return `${intFmt}${sep}${parts[1]}${includeUnit ? ' Pi' : ''}`;
  }

  function formatMicroUnits(microUnits, lang = 'tr') {
    const n = Number(microUnits);
    if (!Number.isFinite(n)) return '0';
    const shares = n / 1_000_000;
    const isEn = lang === 'en';
    const str = shares.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
    return isEn ? str : str.replace('.', ',');
  }

  function formatPct(pct, lang = 'tr') {
    const val = Number(pct);
    if (!Number.isFinite(val) || Math.abs(val) < 0.005) {
      return { text: lang === 'en' ? '▸ 0.00%' : '▸ %0,00', tone: 'flat', arrow: '▸' };
    }
    const up = val > 0;
    const abs = Math.abs(val).toFixed(2);
    const numStr = lang === 'en' ? `${abs}%` : `%${abs.replace('.', ',')}`;
    return {
      text: `${up ? '▲ +' : '▼ −'}${numStr}`,
      tone: up ? 'up' : 'down',
      arrow: up ? '▲' : '▼',
    };
  }

  function translateSector(sectorKey, lang = 'tr', i18n = null) {
    const clean = String(sectorKey || '').trim().toLowerCase();
    if (!clean) return lang === 'en' ? 'General' : 'Genel';
    const fromI18n = i18n && i18n.sectors && i18n.sectors[clean];
    if (typeof fromI18n === 'string' && fromI18n.trim()) return fromI18n.trim();
    const fromMap = DEFAULT_SECTOR_LABELS[clean];
    if (fromMap) return lang === 'en' ? fromMap.en : fromMap.tr;
    if (typeof console !== 'undefined' && typeof console.warn === 'function') {
      console.warn('[Borsa] Eksik sektör çevirisi:', clean);
    }
    return lang === 'en' ? 'Other' : 'Diğer';
  }

  function translateTier(tier, lang = 'tr', i18n = null) {
    const n = Number(tier);
    const map = {
      1: (i18n && i18n.tiers && i18n.tiers['1']) || (lang === 'en' ? 'Low Risk' : 'Düşük Risk'),
      2: (i18n && i18n.tiers && i18n.tiers['2']) || (lang === 'en' ? 'Medium Risk' : 'Orta Risk'),
      3: (i18n && i18n.tiers && i18n.tiers['3']) || (lang === 'en' ? 'High Risk' : 'Yüksek Risk'),
    };
    return map[n] || (lang === 'en' ? 'Medium Risk' : 'Orta Risk');
  }

  function translateOrderTypeFriendly(type, lang = 'tr', i18n = null) {
    const clean = String(type || '').trim().toLowerCase();
    const ao = (i18n && i18n.autoOrder) || {};
    if (clean === 'limit_buy') return ao.cardBuyDipTitle || (lang === 'en' ? 'Buy on Dip' : 'Fiyat Düşünce Al');
    if (clean === 'limit_sell') return ao.cardSellHighTitle || (lang === 'en' ? 'Sell on Rise' : 'Fiyat Çıkınca Sat');
    if (clean === 'stop_loss') return ao.cardStopTitle || (lang === 'en' ? 'Limit Loss' : 'Zararı Durdur');
    if (clean === 'take_profit') return ao.cardProfitTitle || (lang === 'en' ? 'Lock Profit' : 'Kârı Al');
    return lang === 'en' ? 'Auto Order' : 'Otomatik Emir';
  }

  /**
   * Bot hareket kaydını %100 Türkçe/İngilizce banka ekstresi başlığına çevirir.
   * Ham kodlar (market.buy, faucet.daily vb.) ASLA ekrana basılmaz; bilinmeyen türler
   * "Diğer İşlem" olur ve geliştirici konsoluna uyarı yazar.
   */
  function translateHistoryEntry(item, lang = 'tr', i18n = null) {
    const rawType = String(item?.type || '').trim().toLowerCase();
    const meta = HISTORY_TYPE_META[rawType];
    const ref = item?.ref ? String(item.ref).trim() : '';

    if (!meta) {
      if (rawType && typeof console !== 'undefined' && typeof console.warn === 'function') {
        console.warn('[Borsa] Bilinmeyen hareket türü kodu:', rawType);
      }
      return {
        icon: '📌',
        title: (i18n?.historyTypes?.other) || (lang === 'en' ? 'Other Transaction' : 'Diğer İşlem'),
      };
    }

    const baseTitle =
      (i18n && i18n.historyTypes && i18n.historyTypes[meta.key]) || (lang === 'en' ? meta.en : meta.tr);
    let title = baseTitle;
    if (ref && meta.withColonRef) {
      title = `${baseTitle}: ${ref}`;
    } else if (ref && meta.withDashRef) {
      title = `${baseTitle} — ${ref}`;
    }
    return { icon: meta.icon, title };
  }

  /**
   * Üst özet çipleri ve Bugünkü K/Z hesaplayıcısı (saf, test edilebilir).
   * - KESİN KURAL: Botun pnl.today.net, equityStartOfDay ve pnl.todayPct değerlerini kullanır.
   * - equityStartOfDay <= 0 veya todayPct === null/undefined ise yüzde GİZLENİR (yapay +%100 YOK!).
   */
  function computeHeaderSummaryMetrics(me, portfolioFallback = null) {
    const m = me && typeof me === 'object' ? me : {};
    const wallet = Number(m.wallet ?? portfolioFallback?.walletPi ?? 0) || 0;
    const portfolio = Number(m.portfolio ?? portfolioFallback?.portfolioValuePi ?? 0) || 0;
    const netWorth =
      m.netWorth !== undefined && m.netWorth !== null && Number.isFinite(Number(m.netWorth))
        ? Number(m.netWorth)
        : wallet + portfolio;

    const todayNetRaw = m.pnl?.today?.net;
    const todayPnl = Number.isFinite(Number(todayNetRaw)) ? Number(todayNetRaw) : 0;

    const eqStartRaw = m.equityStartOfDay;
    const equityStartOfDay = Number.isFinite(Number(eqStartRaw)) ? Number(eqStartRaw) : 0;

    let todayPct = null;
    if (m.pnl && m.pnl.todayPct !== undefined && m.pnl.todayPct !== null && Number.isFinite(Number(m.pnl.todayPct))) {
      if (equityStartOfDay > 0) {
        todayPct = Number(m.pnl.todayPct);
      }
    } else if (equityStartOfDay > 0) {
      todayPct = Math.round(((todayPnl / equityStartOfDay) * 100) * 100) / 100;
    }

    const todayTone = todayPnl > 0 ? 'up' : todayPnl < 0 ? 'down' : 'flat';

    return {
      wallet,
      portfolio,
      netWorth,
      todayPnl,
      equityStartOfDay,
      todayPct,
      showTodayPct: todayPct !== null,
      todayTone,
    };
  }

  /**
   * Bot src/economy/market/math.js ile BİREBİR tam sayı (BigInt) alım önizlemesi.
   */
  function computeBuyPreviewClient({ spendPi, priceMilli, buyBps = 50, minFee = 1 }) {
    try {
      const spend = BigInt(Math.floor(Number(spendPi)));
      const price = BigInt(String(priceMilli).trim());
      if (spend <= 0n || price <= 0n) return null;
      const pctFee = (spend * BigInt(buyBps)) / 10000n;
      const fee = pctFee < BigInt(minFee) ? BigInt(minFee) : pctFee;
      if (spend <= fee) return null;
      const principal = spend - fee;
      const microUnits = (principal * VALUE_DIVISOR) / price;
      if (microUnits <= 0n) return null;
      return {
        spendPi: spend.toString(),
        feePi: fee.toString(),
        principalPi: principal.toString(),
        microUnits: microUnits.toString(),
      };
    } catch (_) {
      return null;
    }
  }

  /**
   * Bot src/economy/market/math.js ile BİREBİR tam sayı (BigInt) satım önizlemesi.
   */
  function computeSellPreviewClient({
    sellMicroUnits,
    totalMicroUnits,
    totalCostBasisPi,
    priceMilli,
    sellBps = 50,
    minFee = 1,
    taxProfitPct = 2,
  }) {
    try {
      const sellUnits = BigInt(String(sellMicroUnits).trim());
      const totalUnits = BigInt(String(totalMicroUnits).trim());
      const totalCost = BigInt(String(totalCostBasisPi || '0').trim());
      const price = BigInt(String(priceMilli).trim());
      if (sellUnits <= 0n || totalUnits <= 0n || sellUnits > totalUnits || price <= 0n) return null;
      const grossValue = (sellUnits * price) / VALUE_DIVISOR;
      const costShare = sellUnits === totalUnits ? totalCost : (totalCost * sellUnits) / totalUnits;
      let fee = 0n;
      if (grossValue > 0n) {
        const pctFee = (grossValue * BigInt(sellBps)) / 10000n;
        fee = pctFee < BigInt(minFee) ? BigInt(minFee) : pctFee;
        if (fee > grossValue) fee = grossValue;
      }
      const realizedPnl = grossValue - costShare;
      let tax = 0n;
      if (realizedPnl > 0n && taxProfitPct > 0) {
        tax = (realizedPnl * BigInt(taxProfitPct)) / 100n;
        const afterFee = grossValue - fee;
        if (tax > afterFee) tax = afterFee;
      }
      const netPayout = grossValue - fee - tax;
      return {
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

  /**
   * Otomatik Emir Sihirbazı canlı Türkçe/İngilizce cümle önizlemesi & doğrulama (saf, test edilebilir).
   */
  function evaluateAutoOrderWizard({
    type,
    code,
    currentPriceMilli,
    triggerPricePi,
    amountVal,
    sellAll = false,
    positionMicroUnits = '0',
    walletPi = 0,
    ttlHours = 24,
    lang = 'tr',
  }) {
    const isEn = lang === 'en';
    const curPi = Number(currentPriceMilli || 0) / 1000;
    const trig = Number(triggerPricePi);
    const amt = Number(amountVal);
    const posShares = Number(positionMicroUnits || 0) / 1_000_000;
    const curFmt = formatPriceMilli(currentPriceMilli || 0, lang);
    const trigFmt = Number.isFinite(trig) && trig > 0 ? formatPriceMilli(Math.round(trig * 1000), lang) : '—';
    const ttlLbl = ttlHours === 168 ? (isEn ? '7 days' : '7 gün') : isEn ? '24 hours' : '24 saat';

    let error = null;
    if (!Number.isFinite(trig) || trig <= 0) {
      error = isEn ? 'Enter a valid target price.' : 'Geçerli bir hedef fiyat gir.';
    } else if (type === 'limit_buy') {
      if (curPi > 0 && trig >= curPi) {
        error = isEn
          ? 'Buy-on-dip target price must be below the current price.'
          : 'Fiyat düşünce al hedefi şu anki fiyatın altında olmalı.';
      } else if (!Number.isFinite(amt) || amt < 10) {
        error = isEn ? 'Minimum order amount is 10 Pi.' : 'En az 10 Pi tutar girmelisin.';
      } else if (amt > walletPi) {
        error = isEn ? 'Order amount exceeds your available balance.' : 'Tutar kullanılabilir bakiyeni aşıyor.';
      }
    } else {
      if (posShares <= 0) {
        error = isEn ? 'You need an open position in this asset first.' : 'Bu varlıkta önce açık pozisyonun olmalı.';
      } else if (type === 'stop_loss' && curPi > 0 && trig >= curPi) {
        error = isEn
          ? 'Stop price must be below the current price.'
          : 'Zararı durdur fiyatı şu anki fiyatın altında olmalı.';
      } else if ((type === 'limit_sell' || type === 'take_profit') && curPi > 0 && trig <= curPi) {
        error = isEn
          ? 'Target sell price must be above the current price.'
          : 'Hedef satış fiyatı şu anki fiyatın üstünde olmalı.';
      } else if (!sellAll && (!Number.isFinite(amt) || amt <= 0 || amt > posShares + 1e-6)) {
        error = isEn ? 'Enter a valid share quantity within your position.' : 'Pozisyonun içinde geçerli bir adet gir.';
      }
    }

    let sentence = '';
    if (type === 'limit_buy') {
      const spendTxt = Number.isFinite(amt) && amt > 0 ? formatPi(amt, lang) : '—';
      sentence = isEn
        ? `If price drops to ${trigFmt}, automatically buy ${spendTxt} worth of ${code} (valid ${ttlLbl}). Current price: ${curFmt}.`
        : `Fiyat ${trigFmt} seviyesine düşerse ${spendTxt} tutarında ${code} otomatik alınacak (süre: ${ttlLbl}). Şu an fiyat: ${curFmt}.`;
    } else {
      const qtyTxt = sellAll
        ? isEn
          ? `all of your ${code}`
          : `tüm ${code} pozisyonun`
        : Number.isFinite(amt) && amt > 0
          ? `${String(Number(amt.toFixed(4))).replace('.', isEn ? '.' : ',')} ${isEn ? 'shares of' : 'adet'} ${code}`
          : `— ${code}`;
      const verb =
        type === 'stop_loss'
          ? isEn
            ? `drops to ${trigFmt} or below`
            : `${trigFmt} altına inerse`
          : isEn
            ? `reaches ${trigFmt}`
            : `${trigFmt} seviyesine ulaşırsa`;
      sentence = isEn
        ? `If price ${verb}, ${qtyTxt} will be sold automatically (valid ${ttlLbl}). Current price: ${curFmt}.`
        : `Fiyat ${verb} ${qtyTxt} otomatik satılacak (süre: ${ttlLbl}). Şu an fiyat: ${curFmt}.`;
    }

    return { ok: !error, error, sentence };
  }

  /**
   * Son 7 gün gelir/gider mini SVG çubuk grafiği üreticisi (hafif, saf SVG, theme.css renkleri).
   */
  function buildSevenDayBarChartSvg(historyItems, lang = 'tr') {
    const days = [];
    const now = new Date();
    for (let i = 6; i >= 0; i -= 1) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const label = d.toLocaleDateString(lang === 'en' ? 'en-US' : 'tr-TR', { weekday: 'short' });
      days.push({ key, label, income: 0, expense: 0 });
    }
    const map = new Map(days.map((d) => [d.key, d]));

    for (const row of Array.isArray(historyItems) ? historyItems : []) {
      if (!row || !row.ts) continue;
      if (row.type === 'start_balance') continue;
      const d = new Date(Number(row.ts));
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const bucket = map.get(key);
      if (!bucket) continue;
      const amt = Number(row.amount || 0);
      if (!Number.isFinite(amt)) continue;
      if (amt > 0) bucket.income += amt;
      else if (amt < 0) bucket.expense += Math.abs(amt);
    }

    const maxVal = Math.max(100, ...days.map((d) => Math.max(d.income, d.expense)));
    const W = 280;
    const H = 96;
    const barMaxH = 62;
    const step = W / 7;

    const bars = days
      .map((d, idx) => {
        const cx = idx * step + step / 2;
        const incH = d.income > 0 ? Math.max(4, Math.round((d.income / maxVal) * barMaxH)) : 2;
        const expH = d.expense > 0 ? Math.max(4, Math.round((d.expense / maxVal) * barMaxH)) : 2;
        const incY = 68 - incH;
        const expY = 68 - expH;
        const tip = `${d.label}: +${formatPi(d.income, lang)} / −${formatPi(d.expense, lang)}`;
        return `
          <g class="eco-bar-day">
            <title>${escapeHtml(tip)}</title>
            <rect x="${(cx - 9).toFixed(1)}" y="${incY}" width="8" height="${incH}" rx="2.5" fill="var(--market-up)" opacity="${d.income > 0 ? '0.9' : '0.2'}" />
            <rect x="${(cx + 1).toFixed(1)}" y="${expY}" width="8" height="${expH}" rx="2.5" fill="var(--market-down)" opacity="${d.expense > 0 ? '0.88' : '0.2'}" />
            <text x="${cx.toFixed(1)}" y="88" text-anchor="middle" fill="var(--text-muted)" font-size="9.5">${escapeHtml(d.label)}</text>
          </g>
        `;
      })
      .join('');

    return `<svg viewBox="0 0 ${W} ${H}" class="eco-bar-svg" role="img" aria-label="${escapeHtml(
      lang === 'en' ? 'Last 7 days income and expenses' : 'Son 7 gün gelir ve gider grafiği'
    )}">${bars}</svg>`;
  }

  /**
   * Hareket listesini gün gruplarına ayırır ("Bugün", "Dün", tarih).
   */
  function groupHistoryByDay(items, lang = 'tr', nowMs = Date.now()) {
    const now = new Date(nowMs);
    const todayKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
    const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    const yestKey = `${yest.getFullYear()}-${yest.getMonth()}-${yest.getDate()}`;

    const groups = [];
    const byKey = new Map();
    for (const row of Array.isArray(items) ? items : []) {
      const dt = new Date(Number(row.ts || nowMs));
      const key = `${dt.getFullYear()}-${dt.getMonth()}-${dt.getDate()}`;
      let grp = byKey.get(key);
      if (!grp) {
        let label;
        if (key === todayKey) label = lang === 'en' ? 'Today' : 'Bugün';
        else if (key === yestKey) label = lang === 'en' ? 'Yesterday' : 'Dün';
        else label = dt.toLocaleDateString(lang === 'en' ? 'en-US' : 'tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
        grp = { key, label, rows: [] };
        byKey.set(key, grp);
        groups.push(grp);
      }
      grp.rows.push(row);
    }
    return groups;
  }

  function renderEmptyStateHtml(iconName, fallbackEmoji, message, actionHtml = '') {
    return `
      <div class="eco-empty-state">
        <span class="eco-empty-icon-float">
          <img
            src="/img/economy/${iconName}-128.webp"
            srcset="/img/economy/${iconName}-128.webp 128w, /img/economy/${iconName}-256.webp 256w"
            sizes="96px"
            alt=""
            width="96"
            height="96"
            loading="lazy"
            decoding="async"
            onerror="this.style.display='none';this.nextElementSibling.style.display='inline-flex';"
          />
          <span class="eco-empty-emoji-fallback" style="display:none" aria-hidden="true">${fallbackEmoji}</span>
        </span>
        <p class="eco-empty-msg">${escapeHtml(message)}</p>
        ${actionHtml}
      </div>
    `;
  }

  // ===========================================================================
  // ANA UYGULAMA BAŞLATICISI
  // ===========================================================================
  function boot() {
    const rootEl = document.getElementById('ecoRoot');
    if (!rootEl) return;

    let config = {};
    let i18n = {};
    try {
      config = JSON.parse(rootEl.getAttribute('data-config') || '{}');
    } catch (_) {}
    try {
      const i18nEl = document.getElementById('ecoI18nData');
      i18n = JSON.parse((i18nEl && i18nEl.getAttribute('data-i18n')) || '{}');
    } catch (_) {}

    const lang = config.lang === 'en' ? 'en' : 'tr';
    const apiBase = config.apiBase || '/borsa/api';
    const csrfToken = config.csrfToken || document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') || '';

    const tr = (key, fallback) => {
      const parts = key.split('.');
      let cur = i18n;
      for (const p of parts) {
        if (cur && typeof cur === 'object' && p in cur) cur = cur[p];
        else return fallback;
      }
      return typeof cur === 'string' ? cur : fallback;
    };

    const state = {
      botOnline: true,
      activeTab: 'piyasa',
      marketView: 'grid',
      me: null,
      markets: [],
      mood: { score: 50, labelTr: 'Nötr', labelEn: 'Neutral' },
      portfolio: null,
      orders: [],
      news: [],
      recentNewsCodes: new Set(),
      equityPoints: [],
      equityPeriod: '7d',
      historyItems: [],
      historyNextCursor: null,
      historyFilter: 'all',
      leaderboardPeriod: 'week',
      leaderboard: null,
      selectedAssetCode: null,
      assetDetail: null,
      assetCandles: [],
      assetTf: '1G',
      assetChartMode: 'line',
      assetShowSma: false,
      assetShowEma: false,
      assetCompareCode: '',
      tradeSide: 'buy',
      wizardType: 'limit_buy',
      wizardTtlHours: 24,
      wizardSellAll: false,
      factId: null,
      transferSelected: null,
      modalReturnFocusEl: null,
      soundsEnabled: localStorage.getItem('piyade_eco_sounds') !== '0',
      loadedTabs: new Set(['piyasa']),
    };

    function playSound(kind, opts) {
      if (!state.soundsEnabled) return;
      if (window.GameSound && typeof window.GameSound.play === 'function') {
        try {
          window.GameSound.play(kind, opts);
          return;
        } catch (_) {}
      }
      if (window.NexusSound && typeof window.NexusSound.play === 'function') {
        try {
          window.NexusSound.play(kind);
        } catch (_) {}
      }
    }

    function prefersReducedMotion() {
      return typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }

    // -------------------------------------------------------------------------
    // API VEKİL YARDIMCISI
    // -------------------------------------------------------------------------
    async function apiFetch(subPath, { method = 'GET', body = null } = {}) {
      const headers = { Accept: 'application/json' };
      if (method !== 'GET') {
        headers['Content-Type'] = 'application/json';
        if (csrfToken) headers['X-CSRF-Token'] = csrfToken;
        headers['X-Idempotency-Key'] = `web_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      }
      try {
        const res = await fetch(`${apiBase}${subPath}`, {
          method,
          headers,
          credentials: 'same-origin',
          body: body !== null ? JSON.stringify(body) : undefined,
        });
        const data = await res.json().catch(() => ({ ok: false, code: 'GENERIC' }));
        if (res.status === 503 || data.botUnreachable) setBotOnline(false);
        return data;
      } catch (_) {
        setBotOnline(false);
        return { ok: false, code: 'BOT_UNREACHABLE', error: tr('err.BOT_UNREACHABLE', 'Bot bağlantısı kurulamadı.') };
      }
    }

    function setBotOnline(online) {
      state.botOnline = Boolean(online);
      rootEl.classList.toggle('is-bot-offline', !state.botOnline);
      const banner = document.getElementById('ecoOfflineBanner');
      if (banner) banner.hidden = state.botOnline;
      const dot = document.getElementById('ecoLiveDot');
      if (dot) dot.classList.toggle('is-offline', !state.botOnline);
    }

    // -------------------------------------------------------------------------
    // YÜKLEME EKRANI & "BİLİYOR MUYDUN?" (YALNIZCA YÜKLENİRKEN!)
    // -------------------------------------------------------------------------
    const loadingEl = document.getElementById('ecoLoadingOverlay');
    const loaderTipEl = document.getElementById('ecoLoaderTip');
    const loaderSlowEl = document.getElementById('ecoLoaderSlowNote');
    let loaderDelayTimer = null;
    let loaderSlowTimer = null;
    let loaderFactTimer = null;
    let loaderActive = false;

    async function fetchNextLoaderFact() {
      const q = state.factId ? `?excludeId=${encodeURIComponent(state.factId)}` : '';
      const r = await apiFetch(`/facts/random${q}`);
      if (r && r.ok && r.fact && loaderTipEl) {
        state.factId = r.fact.id;
        const txt = lang === 'en' ? r.fact.en || r.fact.text : r.fact.tr || r.fact.text;
        loaderTipEl.classList.add('is-fading');
        setTimeout(() => {
          loaderTipEl.textContent = txt || '';
          loaderTipEl.classList.remove('is-fading');
        }, 160);
      }
    }

    function showLoading({ immediate = false } = {}) {
      if (loaderActive) return;
      const reveal = () => {
        loaderActive = true;
        if (loadingEl) {
          loadingEl.hidden = false;
          loadingEl.classList.add('is-visible');
        }
        if (loaderSlowEl) loaderSlowEl.hidden = true;
        fetchNextLoaderFact();
        clearInterval(loaderFactTimer);
        loaderFactTimer = setInterval(fetchNextLoaderFact, 4000);
        clearTimeout(loaderSlowTimer);
        loaderSlowTimer = setTimeout(() => {
          if (loaderActive && loaderSlowEl) loaderSlowEl.hidden = false;
        }, 3000);
      };

      clearTimeout(loaderDelayTimer);
      if (immediate) reveal();
      else loaderDelayTimer = setTimeout(reveal, 300);
    }

    function hideLoading() {
      clearTimeout(loaderDelayTimer);
      clearTimeout(loaderSlowTimer);
      clearInterval(loaderFactTimer);
      loaderDelayTimer = null;
      loaderSlowTimer = null;
      loaderFactTimer = null;
      loaderActive = false;
      if (loadingEl) {
        loadingEl.classList.remove('is-visible');
        loadingEl.hidden = true;
      }
      if (loaderSlowEl) loaderSlowEl.hidden = true;
    }

    // -------------------------------------------------------------------------
    // BİLDİRİM ZİLİ & TOAST YÖNETİCİSİ
    // -------------------------------------------------------------------------
    const notifCtrl =
      window.EconomyNotifications &&
      window.EconomyNotifications.createNotificationsController({
        acct: config.acct || '',
        lang,
        i18n,
        bellBtn: document.getElementById('ecoNotifBellBtn'),
        badgeEl: document.getElementById('ecoNotifBadge'),
        panelEl: document.getElementById('ecoNotifPanel'),
        listEl: document.getElementById('ecoNotifList'),
        markAllBtn: document.getElementById('ecoNotifMarkAllBtn'),
        toastStackEl: document.getElementById('ecoToastStack'),
        apiFetch,
        playSound,
        onNavigate({ tab, assetCode }) {
          if (tab && VALID_TABS.includes(tab)) switchTab(tab);
          if (assetCode) openAssetModal(assetCode);
        },
        onDuelActioned() {
          refreshUserData();
          if (gamesCtrl && state.activeTab === 'oyunlar') gamesCtrl.loadAll();
        },
      });

    function showToast(msg, tone = 'info', navOpts = null) {
      if (notifCtrl) {
        notifCtrl.pushToast({
          title: msg,
          tone,
          targetTab: navOpts?.tab || null,
          targetAsset: navOpts?.assetCode || null,
        });
      }
    }

    // -------------------------------------------------------------------------
    // ÜST ÖZET ÇİPLERİ & KÜÇÜK PİYASA HAVASI GÖSTERGESİ
    // -------------------------------------------------------------------------
    function renderHeaderSummaryAndMood() {
      const m = computeHeaderSummaryMetrics(state.me, state.portfolio);
      const wEl = document.getElementById('ecoSumWallet');
      const nwEl = document.getElementById('ecoSumNetWorth');
      const tdEl = document.getElementById('ecoSumTodayPnl');
      const pctEl = document.getElementById('ecoSumTodayPct');
      const chipEl = document.getElementById('ecoSumTodayChip');

      if (wEl) wEl.textContent = formatPi(m.wallet, lang);
      if (nwEl) nwEl.textContent = formatPi(m.netWorth, lang);
      if (tdEl) {
        tdEl.textContent = formatPi(m.todayPnl, lang, { signed: true });
        tdEl.className = `eco-sum-val is-${m.todayTone}`;
      }
      if (pctEl) {
        if (m.showTodayPct) {
          const p = formatPct(m.todayPct, lang);
          pctEl.textContent = p.text;
          pctEl.className = `eco-sum-pct is-${p.tone}`;
          pctEl.hidden = false;
        } else {
          pctEl.textContent = '';
          pctEl.hidden = true;
        }
      }
      if (chipEl) {
        chipEl.title =
          m.equityStartOfDay > 0
            ? `${tr('header.dayStartBaseHint', lang === 'en' ? 'Compared to start of day' : 'Gün başına göre')}: ${formatPi(m.equityStartOfDay, lang)}`
            : tr('header.todayChip', lang === 'en' ? 'Today' : 'Bugün');
      }

      // Küçük Piyasa Havası göstergesi (Piyasa sekmesinde)
      const moodScore = Number(state.mood?.score ?? 50);
      const moodLabel =
        lang === 'en' ? state.mood?.labelEn || 'Neutral' : state.mood?.labelTr || 'Nötr';
      const angle = window.EconomyKpi ? window.EconomyKpi.moodScoreToAngle(moodScore) : -90 + (moodScore / 100) * 180;
      const needleEl = document.getElementById('ecoMiniMoodNeedle');
      const scoreEl = document.getElementById('ecoMiniMoodScore');
      const lblEl = document.getElementById('ecoMiniMoodLabel');
      if (needleEl) needleEl.setAttribute('transform', `translate(40 40) rotate(${angle.toFixed(1)})`);
      if (scoreEl) scoreEl.textContent = `${Math.round(moodScore)} / 100`;
      if (lblEl) {
        lblEl.textContent = moodLabel;
        lblEl.className = `eco-mini-mood-badge is-${moodScore >= 60 ? 'up' : moodScore <= 40 ? 'down' : 'flat'}`;
      }
    }

    // -------------------------------------------------------------------------
    // YAPIŞKAN SEKMELER (#piyasa, #portfoy, #oyunlar, #cuzdan, #siralama)
    // -------------------------------------------------------------------------
    const tabBtns = Array.from(document.querySelectorAll('[data-eco-tab]'));
    const tabIndicator = document.getElementById('ecoTabIndicator');

    function positionTabIndicator(btn) {
      if (!tabIndicator || !btn) return;
      tabIndicator.style.transform = `translateX(${btn.offsetLeft}px)`;
      tabIndicator.style.width = `${btn.offsetWidth}px`;
    }

    async function switchTab(tabKey, { updateHash = true, scrollToTop = true } = {}) {
      const clean = VALID_TABS.includes(tabKey) ? tabKey : 'piyasa';
      const prevTab = state.activeTab;
      state.activeTab = clean;

      if (updateHash && window.location.hash !== `#${clean}`) {
        window.history.replaceState(null, '', `#${clean}`);
      }

      tabBtns.forEach((btn) => {
        const active = btn.getAttribute('data-eco-tab') === clean;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
        if (active) {
          positionTabIndicator(btn);
          if (typeof btn.scrollIntoView === 'function' && window.innerWidth <= 768) {
            btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
          }
        }
      });

      const panelMap = {
        piyasa: 'ecoTabPiyasa',
        portfoy: 'ecoTabPortfoy',
        oyunlar: 'ecoTabOyunlar',
        cuzdan: 'ecoTabCuzdan',
        siralama: 'ecoTabSiralama',
      };
      for (const [k, id] of Object.entries(panelMap)) {
        const el = document.getElementById(id);
        if (!el) continue;
        const show = k === clean;
        el.hidden = !show;
        el.classList.toggle('is-active', show);
      }

      if (scrollToTop && prevTab !== clean) {
        const anchor = document.getElementById('ecoTabContentAnchor');
        if (anchor && typeof anchor.scrollIntoView === 'function') {
          anchor.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
        }
      }

      const firstLoad = !state.loadedTabs.has(clean);
      if (firstLoad) showLoading({ immediate: false });
      try {
        if (clean === 'portfoy') {
          renderPortfolioTab();
          if (equityChart) equityChart.resize();
        } else if (clean === 'oyunlar' && gamesCtrl) {
          await gamesCtrl.loadAll();
        } else if (clean === 'cuzdan') {
          renderWalletTab();
          await loadHistory({ reset: true });
        } else if (clean === 'siralama') {
          await loadLeaderboard();
        }
        state.loadedTabs.add(clean);
      } finally {
        if (firstLoad) hideLoading();
      }
    }

    tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.getAttribute('data-eco-tab')));
    });
    document.querySelectorAll('[data-jump-tab]').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.getAttribute('data-jump-tab')));
    });

    window.addEventListener('hashchange', () => {
      const h = window.location.hash.replace(/^#/, '').toLowerCase();
      if (VALID_TABS.includes(h) && h !== state.activeTab) {
        switchTab(h, { updateHash: false });
      }
    });

    // -------------------------------------------------------------------------
    // HABER BANDI (Soldan Kesilme Düzeltildi: Kenar Maskesi + Taşarsa Döngü)
    // -------------------------------------------------------------------------
    function buildNewsRowHtml(n) {
      const text = lang === 'en' ? n.en || n.tr : n.tr || n.en;
      const codes = (n.codes || []).map((c) => `<span class="eco-news-code">${escapeHtml(c)}</span>`).join('');
      const dt = n.ts ? new Date(n.ts).toLocaleTimeString(lang === 'en' ? 'en-US' : 'tr-TR', { hour: '2-digit', minute: '2-digit' }) : '';
      return `
        <div class="eco-news-row">
          <div class="eco-news-row-top">
            <div class="eco-news-codes">${codes}</div>
            <span class="eco-news-time">${escapeHtml(dt)}</span>
          </div>
          <p class="eco-news-text">${escapeHtml(text)}</p>
        </div>
      `;
    }

    function renderNewsTickerAndLists() {
      const items = state.news || [];
      const track = document.getElementById('ecoTickerTrack');
      const viewport = document.getElementById('ecoTickerViewport');
      const top6 = items.slice(0, 6);
      state.recentNewsCodes = new Set();
      top6.forEach((n) => (n.codes || []).forEach((c) => state.recentNewsCodes.add(c)));

      if (track) {
        if (top6.length === 0) {
          track.classList.remove('is-scrolling');
          track.innerHTML = `<span class="eco-ticker-placeholder">${escapeHtml(tr('news.empty', 'Henüz piyasa haberi yok.'))}</span>`;
        } else {
          const buildSpan = (n) => {
            const text = lang === 'en' ? n.en || n.tr : n.tr || n.en;
            const codes = (n.codes || []).map((c) => `<span class="eco-news-code">${escapeHtml(c)}</span>`).join('');
            return `<span class="eco-ticker-item">${codes} ${escapeHtml(text)}</span>`;
          };
          const singleHtml = `<span class="eco-ticker-group">${top6.map(buildSpan).join('<span class="eco-ticker-sep">•</span>')}</span>`;
          track.classList.remove('is-scrolling');
          track.innerHTML = singleHtml;

          // Sığmıyorsa sorunsuz çift kopyalı döngü; sığıyorsa soldan kesilmeden sabit dur
          requestAnimationFrame(() => {
            const vpW = viewport ? viewport.clientWidth : 0;
            const grp = track.firstElementChild;
            if (vpW > 0 && grp && grp.scrollWidth > vpW - 12) {
              track.innerHTML = `${singleHtml}<span class="eco-ticker-sep">•</span>${singleHtml}`;
              const dur = Math.max(22, Math.min(70, Math.round(grp.scrollWidth / 48)));
              track.style.setProperty('--eco-ticker-dur', `${dur}s`);
              track.classList.add('is-scrolling');
            }
          });
        }
      }

      const inlineEl = document.getElementById('ecoNewsInlineList');
      if (inlineEl) {
        inlineEl.innerHTML =
          items.length === 0
            ? `<p class="eco-muted-label">${escapeHtml(tr('news.empty', 'Henüz haber yok.'))}</p>`
            : items.slice(0, 8).map(buildNewsRowHtml).join('');
      }
      if (window.UiCollapse) {
        window.UiCollapse.setBadge('ecoMarketNewsCollapse', items.length > 0 ? String(items.length) : '');
      }

      const drawerList = document.getElementById('ecoNewsDrawerList');
      if (drawerList) {
        const assetFilter = document.getElementById('ecoNewsAssetFilter')?.value || '';
        const filtered = assetFilter ? items.filter((n) => Array.isArray(n.codes) && n.codes.includes(assetFilter)) : items;
        drawerList.innerHTML =
          filtered.length === 0
            ? `<p class="eco-muted-label">${escapeHtml(tr('news.empty', 'Eşleşen haber bulunamadı.'))}</p>`
            : filtered.map(buildNewsRowHtml).join('');
      }
    }

    // -------------------------------------------------------------------------
    // SEKME 1: PİYASA (Tamamen Türkçe Sektör ve Risk Seviyeleri)
    // -------------------------------------------------------------------------
    function buildMiniSparkSvg(points, tone) {
      if (!Array.isArray(points) || points.length < 2) {
        return `<svg class="eco-mini-spark is-flat" viewBox="0 0 88 26" width="88" height="26"><line x1="2" y1="13" x2="86" y2="13" stroke="currentColor" stroke-dasharray="3 3" opacity="0.4"/></svg>`;
      }
      const nums = points.map(Number).filter(Number.isFinite);
      if (nums.length < 2) return '';
      const min = Math.min(...nums);
      const max = Math.max(...nums);
      const span = Math.max(1e-6, max - min);
      const coords = nums
        .map((v, i) => {
          const x = 2 + (i / (nums.length - 1)) * 84;
          const y = 23 - ((v - min) / span) * 19;
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' ');
      return `<svg class="eco-mini-spark is-${tone}" viewBox="0 0 88 26" width="88" height="26" aria-hidden="true"><polyline fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" points="${coords}"/></svg>`;
    }

    function populateAssetSelects() {
      const sectorSel = document.getElementById('ecoSectorFilter');
      const newsSel = document.getElementById('ecoNewsAssetFilter');
      const compareSel = document.getElementById('ecoChartCompareSelect');

      const sectors = Array.from(new Set(state.markets.map((a) => a.sector).filter(Boolean))).sort((a, b) =>
        translateSector(a, lang, i18n).localeCompare(translateSector(b, lang, i18n), lang)
      );

      if (sectorSel) {
        const cur = sectorSel.value;
        sectorSel.innerHTML =
          `<option value="all">${escapeHtml(tr('market.sectorAll', 'Tüm sektörler'))}</option>` +
          sectors.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(translateSector(s, lang, i18n))}</option>`).join('');
        sectorSel.value = sectors.includes(cur) ? cur : 'all';
        if (window.UiSelect) window.UiSelect.refresh(sectorSel);
      }

      const assetOpts = state.markets
        .map((a) => `<option value="${escapeHtml(a.code)}">${escapeHtml(a.code)} — ${escapeHtml(resolveAssetName(a, lang))}</option>`)
        .join('');

      if (newsSel) {
        const cur = newsSel.value;
        newsSel.innerHTML = `<option value="">${escapeHtml(tr('news.allAssetsOption', 'Tüm varlıklar'))}</option>${assetOpts}`;
        newsSel.value = cur;
        if (window.UiSelect) window.UiSelect.refresh(newsSel);
      }

      if (compareSel) {
        const cur = compareSel.value;
        compareSel.innerHTML = `<option value="">${escapeHtml(tr('chart.compareNone', 'Karşılaştır…'))}</option>${assetOpts}`;
        compareSel.value = cur;
        if (window.UiSelect) window.UiSelect.refresh(compareSel);
      }
    }

    function renderMarketTab() {
      const heroEl = document.getElementById('ecoHeroAssetsGrid');
      const gridEl = document.getElementById('ecoAssetsGrid');
      const heatEl = document.getElementById('ecoHeatmapGrid');
      if (!gridEl || !heroEl) return;

      const pinned = state.markets.filter((a) => a.pinned).slice(0, 3);
      heroEl.innerHTML = pinned
        .map((a) => {
          const name = resolveAssetName(a, lang);
          const delta = formatPct(a.change24hPct, lang);
          const halted = Boolean(a.halted);
          const sectorTxt = translateSector(a.sector, lang, i18n);
          const tierTxt = translateTier(a.tier, lang, i18n);
          return `
            <button type="button" class="glass-card eco-hero-asset-card is-${delta.tone}" data-open-asset="${escapeHtml(a.code)}" data-fx="off">
              <div class="eco-hero-asset-top">
                <div>
                  <span class="eco-asset-code-badge">${escapeHtml(a.code)}</span>
                  <span class="eco-tier-pill eco-tier-pill--${Number(a.tier) || 1}">${escapeHtml(tierTxt)}</span>
                </div>
                <span class="eco-delta-chip is-${delta.tone}">${escapeHtml(delta.text)}</span>
              </div>
              <div class="eco-hero-asset-name">${escapeHtml(name)}</div>
              <div class="eco-hero-asset-mid">
                <strong class="eco-hero-asset-price">${escapeHtml(formatPriceMilli(a.priceMilli, lang))}</strong>
                ${buildMiniSparkSvg(a.sparkline, delta.tone)}
              </div>
              <div class="eco-hero-asset-foot">
                <span>${escapeHtml(sectorTxt)}</span>
                <span>${escapeHtml(tr('market.volShort', 'Hacim'))}: ${escapeHtml(formatPi(a.volume24hPi || 0, lang))}</span>
                ${halted ? `<span class="eco-badge-halted">⚠️ ${escapeHtml(tr('market.badgeHalted', 'Durduruldu'))}</span>` : ''}
              </div>
            </button>
          `;
        })
        .join('');

      const q = (document.getElementById('ecoMarketSearch')?.value || '').trim().toLowerCase();
      const sectorF = document.getElementById('ecoSectorFilter')?.value || 'all';
      const tierF = document.getElementById('ecoTierFilter')?.value || 'all';
      const sortBy = document.getElementById('ecoSortSelect')?.value || 'featured';

      let list = state.markets.filter((a) => {
        if (sectorF !== 'all' && a.sector !== sectorF) return false;
        if (tierF !== 'all' && String(a.tier) !== String(tierF)) return false;
        if (q) {
          const hay = `${a.code} ${resolveAssetName(a, 'tr')} ${resolveAssetName(a, 'en')} ${translateSector(a.sector, lang, i18n)}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      list = [...list].sort((a, b) => {
        if (sortBy === 'change_desc') return Number(b.change24hPct || 0) - Number(a.change24hPct || 0);
        if (sortBy === 'change_asc') return Number(a.change24hPct || 0) - Number(b.change24hPct || 0);
        if (sortBy === 'price_desc') return Number(b.priceMilli || 0) - Number(a.priceMilli || 0);
        if (sortBy === 'volume_desc') return Number(b.volume24hPi || 0) - Number(a.volume24hPi || 0);
        if (sortBy === 'vol_desc') return Math.abs(Number(b.change24hPct || 0)) - Math.abs(Number(a.change24hPct || 0));
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return Number(a.tier || 2) - Number(b.tier || 2);
      });

      if (list.length === 0) {
        gridEl.innerHTML = renderEmptyStateHtml('piyasa', '📈', tr('market.noMatches', 'Filtreye uygun varlık bulunamadı.'));
      } else {
        gridEl.innerHTML = list
          .map((a) => {
            const name = resolveAssetName(a, lang);
            const delta = formatPct(a.change24hPct, lang);
            const hasNews = state.recentNewsCodes.has(a.code);
            const isVolatile = Math.abs(Number(a.change24hPct || 0)) >= 8;
            const sectorTxt = translateSector(a.sector, lang, i18n);
            const tierTxt = translateTier(a.tier, lang, i18n);
            return `
              <button type="button" class="glass-card eco-asset-row-card" data-open-asset="${escapeHtml(a.code)}" data-fx="off">
                <div class="eco-asset-row-head">
                  <div class="eco-asset-id">
                    <span class="eco-asset-code-badge">${escapeHtml(a.code)}</span>
                    <strong class="eco-asset-name">${escapeHtml(name)}</strong>
                  </div>
                  <span class="eco-delta-chip is-${delta.tone}">${escapeHtml(delta.text)}</span>
                </div>
                <div class="eco-asset-row-mid">
                  <span class="eco-asset-price">${escapeHtml(formatPriceMilli(a.priceMilli, lang))}</span>
                  ${buildMiniSparkSvg(a.sparkline, delta.tone)}
                </div>
                <div class="eco-asset-row-foot">
                  <span class="eco-tier-pill eco-tier-pill--${Number(a.tier) || 2}">${escapeHtml(tierTxt)}</span>
                  <span class="eco-asset-sector">${escapeHtml(sectorTxt)}</span>
                  <div class="eco-asset-badges">
                    ${a.halted ? `<span class="eco-mini-badge is-halt">⚠️ ${escapeHtml(tr('market.badgeHalted', 'Durduruldu'))}</span>` : ''}
                    ${hasNews ? `<span class="eco-mini-badge is-news">📰</span>` : ''}
                    ${isVolatile ? `<span class="eco-mini-badge is-vol">🔥</span>` : ''}
                  </div>
                </div>
              </button>
            `;
          })
          .join('');
      }

      if (heatEl) {
        heatEl.innerHTML = list
          .map((a) => {
            const pct = Number(a.change24hPct || 0);
            const delta = formatPct(pct, lang);
            const heatCls =
              pct >= 6 ? 'is-up-strong' : pct > 0.2 ? 'is-up' : pct <= -6 ? 'is-down-strong' : pct < -0.2 ? 'is-down' : 'is-flat';
            const weight = a.pinned ? 2 : 1;
            return `
              <button type="button" class="eco-heat-cell ${heatCls} eco-heat-w${weight}" data-open-asset="${escapeHtml(a.code)}" data-fx="off">
                <strong>${escapeHtml(a.code)}</strong>
                <span>${escapeHtml(delta.text)}</span>
                <small>${escapeHtml(formatPriceMilli(a.priceMilli, lang, { includeUnit: false }))}</small>
              </button>
            `;
          })
          .join('');
      }

      gridEl.hidden = state.marketView !== 'grid';
      if (heatEl) heatEl.hidden = state.marketView !== 'heatmap';

      rootEl.querySelectorAll('[data-open-asset]').forEach((el) => {
        el.onclick = () => openAssetModal(el.getAttribute('data-open-asset'), el);
      });
    }

    // -------------------------------------------------------------------------
    // ORTALI VARLIK DETAY PENCERESİ (MODAL, NexusSpring, Focus Trap, Esc)
    // -------------------------------------------------------------------------
    let detailChart = null;
    let equityChart = null;
    const modalBackdrop = document.getElementById('ecoAssetModalBackdrop');
    const modalEl = document.getElementById('ecoAssetModal');

    function ensureDetailChart() {
      const host = document.getElementById('ecoAssetChartHost');
      if (!host || !window.MarketChart) return null;
      if (!detailChart) {
        detailChart = window.MarketChart.createMarketChart(host, {
          lang,
          mode: state.assetChartMode,
          showVolume: true,
          showSma: state.assetShowSma,
          showEma: state.assetShowEma,
          unit: 'Pi',
        });
      }
      return detailChart;
    }

    function ensureEquityChart() {
      const host = document.getElementById('ecoEquityChartHost');
      if (!host || !window.MarketChart) return null;
      if (!equityChart) {
        equityChart = window.MarketChart.createMarketChart(host, {
          lang,
          mode: 'line',
          showVolume: false,
          unit: 'Pi',
        });
      }
      return equityChart;
    }

    async function loadAssetCandles(code, tfKey) {
      const map = (config.chartTimeframes && config.chartTimeframes[tfKey]) || { tf: '15m', limit: 96 };
      const r = await apiFetch(`/markets/${encodeURIComponent(code)}/candles?tf=${map.tf}&limit=${map.limit}`);
      if (r && r.ok && Array.isArray(r.candles)) {
        state.assetCandles = r.candles.map((c) => ({
          t: Number(c.t),
          o: Number(c.o),
          h: Number(c.h),
          l: Number(c.l),
          c: Number(c.c),
          v: Number(c.v || 0),
        }));
        const chart = ensureDetailChart();
        if (chart) {
          chart.setData(state.assetCandles, { animateMorph: true });
          const assetNews = state.news.filter((n) => Array.isArray(n.codes) && n.codes.includes(code));
          chart.setOverlays({
            news: assetNews.map((n) => ({ ts: n.ts, headline: lang === 'en' ? n.en || n.tr : n.tr || n.en })),
            isHalted: Boolean(state.assetDetail?.halted),
          });
        }
      }
      if (state.assetCompareCode && state.assetCompareCode !== code) {
        const cr = await apiFetch(`/markets/${encodeURIComponent(state.assetCompareCode)}/candles?tf=${map.tf}&limit=${map.limit}`);
        if (cr && cr.ok && Array.isArray(cr.candles) && detailChart) {
          detailChart.setCompare(
            state.assetCompareCode,
            cr.candles.map((c) => ({ t: Number(c.t), c: Number(c.c) }))
          );
        }
      } else if (detailChart) {
        detailChart.setCompare('', []);
      }
    }

    async function openAssetModal(code, triggerEl = null) {
      const clean = String(code || '').trim().toUpperCase();
      if (!clean) return;
      state.selectedAssetCode = clean;
      state.modalReturnFocusEl = triggerEl || document.activeElement;
      state.assetDetail = state.markets.find((a) => a.code === clean) || null;
      state.wizardType = 'limit_buy';
      state.wizardSellAll = false;

      if (modalBackdrop && modalEl) {
        modalBackdrop.hidden = false;
        document.body.classList.add('eco-modal-open');
        if (!prefersReducedMotion() && window.NexusSpring && typeof window.NexusSpring.animate === 'function') {
          modalEl.style.transform = 'scale(0.94)';
          modalEl.style.opacity = '0';
          window.NexusSpring.animate({
            from: 0,
            to: 1,
            stiffness: 320,
            damping: 26,
            onUpdate: (p) => {
              const s = 0.94 + 0.06 * p;
              modalEl.style.transform = `scale(${s.toFixed(4)})`;
              modalEl.style.opacity = String(Math.max(0, Math.min(1, p * 1.15)));
            },
            onComplete: () => {
              modalEl.style.transform = '';
              modalEl.style.opacity = '';
            },
          });
        }
        document.getElementById('ecoAssetModalCloseBtn')?.focus();
      }

      renderAssetModalContent();
      showLoading({ immediate: false });
      try {
        const [detRes] = await Promise.all([apiFetch(`/markets/${encodeURIComponent(clean)}`), loadAssetCandles(clean, state.assetTf)]);
        if (detRes && detRes.ok && detRes.asset) {
          state.assetDetail = detRes.asset;
          renderAssetModalContent();
        }
      } finally {
        hideLoading();
      }
    }

    function closeAssetModal() {
      if (!modalBackdrop || modalBackdrop.hidden) return;
      modalBackdrop.hidden = true;
      document.body.classList.remove('eco-modal-open');
      state.selectedAssetCode = null;
      if (state.modalReturnFocusEl && typeof state.modalReturnFocusEl.focus === 'function') {
        try {
          state.modalReturnFocusEl.focus();
        } catch (_) {}
      }
      state.modalReturnFocusEl = null;
    }

    function getMyPosition(code) {
      const positions = state.portfolio?.positions || [];
      return positions.find((p) => p.code === code) || null;
    }

    function renderAssetModalContent() {
      const a = state.assetDetail || state.markets.find((x) => x.code === state.selectedAssetCode);
      if (!a) return;

      const name = resolveAssetName(a, lang);
      const delta = formatPct(a.change24hPct, lang);

      document.getElementById('ecoModalAssetCode').textContent = a.code;
      document.getElementById('ecoModalAssetTitle').textContent = name;
      document.getElementById('ecoModalAssetPrice').textContent = formatPriceMilli(a.priceMilli, lang);
      const dEl = document.getElementById('ecoModalAssetDelta');
      dEl.textContent = delta.text;
      dEl.className = `eco-delta-chip is-${delta.tone}`;
      const secEl = document.getElementById('ecoModalAssetSector');
      if (secEl) {
        secEl.textContent = `${translateSector(a.sector, lang, i18n)} • ${translateTier(a.tier, lang, i18n)}`;
      }

      const statusEl = document.getElementById('ecoModalAssetStatus');
      const haltAlert = document.getElementById('ecoTradeHaltAlert');
      if (a.halted) {
        const remainSec = a.haltUntil ? Math.max(0, Math.ceil((Number(a.haltUntil) - Date.now()) / 1000)) : 0;
        const remainTxt = remainSec > 0 ? ` (${Math.floor(remainSec / 60)}dk ${remainSec % 60}sn)` : '';
        statusEl.hidden = false;
        statusEl.textContent = `⚠️ ${tr('market.badgeHalted', 'İşlem Durdu')}${remainTxt}`;
        if (haltAlert) {
          haltAlert.hidden = false;
          haltAlert.textContent = `⚠️ ${tr('market.haltedTitle', 'Bu varlıkta işlemler geçici olarak durduruldu.')}${remainTxt}`;
        }
      } else {
        statusEl.hidden = true;
        if (haltAlert) haltAlert.hidden = true;
      }

      // Şirket Hakkında (Hikâye + İstatistikler)
      const loreText = lang === 'en' ? a.loreEn || a.lore?.en || a.lore : a.loreTr || a.lore?.tr || a.lore;
      const loreEl = document.getElementById('ecoModalLore');
      if (loreEl) loreEl.textContent = loreText || tr('detail.noLore', 'Bu kurgusal varlık için hikâye özeti yakında eklenecek.');

      const statsEl = document.getElementById('ecoModalStatsGrid');
      if (statsEl) {
        const divPct = a.dividend?.weeklyYieldPct ? `%${Number(a.dividend.weeklyYieldPct).toFixed(2)}` : '—';
        statsEl.innerHTML = `
          <div class="eco-stat-cell"><span>${escapeHtml(tr('detail.high24', '24s En Yüksek'))}</span><strong>${escapeHtml(formatPriceMilli(a.high24hMilli || a.priceMilli, lang))}</strong></div>
          <div class="eco-stat-cell"><span>${escapeHtml(tr('detail.low24', '24s En Düşük'))}</span><strong>${escapeHtml(formatPriceMilli(a.low24hMilli || a.priceMilli, lang))}</strong></div>
          <div class="eco-stat-cell"><span>${escapeHtml(tr('detail.ath', 'En Yüksek (Tüm Zamanlar)'))}</span><strong>${escapeHtml(formatPriceMilli(a.athMilli || a.priceMilli, lang))}</strong></div>
          <div class="eco-stat-cell"><span>${escapeHtml(tr('detail.atl', 'En Düşük (Tüm Zamanlar)'))}</span><strong>${escapeHtml(formatPriceMilli(a.atlMilli || a.priceMilli, lang))}</strong></div>
          <div class="eco-stat-cell"><span>${escapeHtml(tr('detail.volume24', '24s Hacim'))}</span><strong>${escapeHtml(formatPi(a.volume24hPi || 0, lang))}</strong></div>
          <div class="eco-stat-cell"><span>${escapeHtml(tr('detail.dividend', 'Haftalık Temettü'))}</span><strong>${escapeHtml(divPct)}</strong></div>
        `;
      }

      // Pozisyonum kutusu
      const pos = getMyPosition(a.code);
      const posEl = document.getElementById('ecoModalMyPosition');
      if (posEl) {
        if (!pos) {
          posEl.innerHTML = `<p class="eco-muted-label">${escapeHtml(tr('detail.noPosition', 'Bu varlıkta henüz açık pozisyonun yok.'))}</p>`;
        } else {
          const valPi = pos.valuePi ?? pos.currentValuePi;
          const pnlPct = pos.unrealizedPct ?? pos.unrealizedPnlPct;
          const pnl = formatPct(pnlPct, lang);
          posEl.innerHTML = `
            <div class="eco-pos-summary-grid">
              <div><span>${escapeHtml(tr('portfolio.colQty', 'Adet'))}</span><strong>${escapeHtml(formatMicroUnits(pos.microUnits, lang))}</strong></div>
              <div><span>${escapeHtml(tr('portfolio.colAvgCost', 'Ort. Alış'))}</span><strong>${escapeHtml(formatPriceMilli(pos.avgCostMilli, lang))}</strong></div>
              <div><span>${escapeHtml(tr('portfolio.colValue', 'Güncel Değer'))}</span><strong>${escapeHtml(formatPi(valPi, lang))}</strong></div>
              <div><span>${escapeHtml(tr('portfolio.colPnl', 'Kâr / Zarar'))}</span><strong class="is-${pnl.tone}">${escapeHtml(formatPi(pos.unrealizedPnlPi, lang, { signed: true }))} (${escapeHtml(pnl.text)})</strong></div>
            </div>
          `;
        }
      }

      // Varlık haberleri
      const aNews = state.news.filter((n) => Array.isArray(n.codes) && n.codes.includes(a.code));
      const aNewsEl = document.getElementById('ecoModalAssetNews');
      if (aNewsEl) {
        aNewsEl.innerHTML =
          aNews.length === 0
            ? `<p class="eco-muted-label">${escapeHtml(tr('news.empty', 'Bu varlığa ait yakın tarihli haber yok.'))}</p>`
            : aNews.slice(0, 6).map(buildNewsRowHtml).join('');
      }
      if (window.UiCollapse) {
        const badgeEl = document.getElementById('ecoModalNewsBadge');
        if (badgeEl) {
          badgeEl.textContent = aNews.length > 0 ? String(aNews.length) : '';
          badgeEl.hidden = aNews.length === 0;
        }
      }

      // Varlığa ait açık emirler
      const aOrders = state.orders.filter((o) => o.code === a.code);
      const aOrdEl = document.getElementById('ecoModalAssetOrders');
      if (aOrdEl) {
        aOrdEl.innerHTML =
          aOrders.length === 0
            ? `<p class="eco-muted-label">${escapeHtml(tr('portfolio.noOpenOrders', 'Bu varlıkta açık otomatik emrin yok.'))}</p>`
            : aOrders.map(buildOrderRowHtml).join('');
        bindOrderCancelButtons(aOrdEl);
      }
      const ordBadge = document.getElementById('ecoModalOrderCountBadge');
      if (ordBadge) {
        ordBadge.textContent = aOrders.length > 0 ? String(aOrders.length) : '';
        ordBadge.hidden = aOrders.length === 0;
      }

      // Otomatik Emir hedef fiyatını ilk açılışta mantıklı bir varsayılanla doldur
      const trigInput = document.getElementById('ecoOrderTriggerInput');
      if (trigInput && (!trigInput.value || trigInput.dataset.forCode !== a.code)) {
        const curPi = Number(a.priceMilli || 0) / 1000;
        const factor = state.wizardType === 'limit_buy' || state.wizardType === 'stop_loss' ? 0.95 : 1.05;
        trigInput.value = curPi > 0 ? (curPi * factor).toFixed(2) : '';
        trigInput.dataset.forCode = a.code;
      }

      updateTradePreview();
      updateAutoOrderWizardUi();
    }

    function updateTradePreview() {
      const a = state.assetDetail || state.markets.find((x) => x.code === state.selectedAssetCode);
      const previewEl = document.getElementById('ecoTradePreview');
      const submitBtn = document.getElementById('ecoTradeSubmitBtn');
      const amtInput = document.getElementById('ecoTradeAmountInput');
      if (!a || !previewEl || !submitBtn) return;

      const walletPi = Number(state.me?.wallet ?? state.portfolio?.walletPi ?? 0);
      const pos = getMyPosition(a.code);
      const rawVal = Number(amtInput?.value || 0);

      if (state.tradeSide === 'buy') {
        document.getElementById('ecoTradeAmountLabel').textContent = tr('trade.amountPiLabel', 'Harcama Tutarı (Pi_COİN)');
        submitBtn.textContent = tr('trade.confirmBuyBtn', 'Alımı Onayla');
        submitBtn.className = 'btn btn-primary eco-trade-submit is-buy';
        const q = computeBuyPreviewClient({ spendPi: rawVal, priceMilli: a.priceMilli });
        if (!q || rawVal < (config.minTradePi || 10)) {
          previewEl.innerHTML = `<span class="eco-muted-label">${escapeHtml(tr('trade.previewEnterBuy', 'En az 10 Pi tutar girerek canlı önizlemeyi gör.'))}</span>`;
          submitBtn.disabled = true;
          return;
        }
        const afterWallet = walletPi - Number(q.spendPi);
        previewEl.innerHTML = `
          <div class="eco-prev-row"><span>${escapeHtml(tr('trade.estQty', 'Tahmini Adet'))}</span><strong>${escapeHtml(formatMicroUnits(q.microUnits, lang))} ${escapeHtml(a.code)}</strong></div>
          <div class="eco-prev-row"><span>${escapeHtml(tr('trade.feeLabel', 'İşlem Ücreti (%0,5)'))}</span><strong>${escapeHtml(formatPi(q.feePi, lang))}</strong></div>
          <div class="eco-prev-row"><span>${escapeHtml(tr('trade.afterBalance', 'İşlem Sonrası Bakiye'))}</span><strong class="${afterWallet < 0 ? 'is-down' : ''}">${escapeHtml(formatPi(afterWallet, lang))}</strong></div>
        `;
        submitBtn.disabled = Boolean(a.halted || !state.botOnline || afterWallet < 0);
      } else {
        document.getElementById('ecoTradeAmountLabel').textContent = tr('trade.sellPctLabel', 'Satış Oranı (%)');
        submitBtn.textContent = tr('trade.confirmSellBtn', 'Satışı Onayla');
        submitBtn.className = 'btn btn-danger eco-trade-submit is-sell';
        if (!pos || Number(pos.microUnits || 0) <= 0) {
          previewEl.innerHTML = `<span class="eco-muted-label">${escapeHtml(tr('detail.noPosition', 'Satılacak açık pozisyonun bulunmuyor.'))}</span>`;
          submitBtn.disabled = true;
          return;
        }
        const pct = Math.max(1, Math.min(100, Math.floor(rawVal || 0)));
        if (!rawVal || rawVal < 1) {
          previewEl.innerHTML = `<span class="eco-muted-label">${escapeHtml(tr('trade.previewEnterSell', 'Satmak istediğin yüzdeyi seç (%1–%100).'))}</span>`;
          submitBtn.disabled = true;
          return;
        }
        const totalU = BigInt(pos.microUnits);
        const sellU = pct >= 100 ? totalU : (totalU * BigInt(pct)) / 100n;
        const q = computeSellPreviewClient({
          sellMicroUnits: sellU.toString(),
          totalMicroUnits: pos.microUnits,
          totalCostBasisPi: pos.costBasisPi,
          priceMilli: a.priceMilli,
        });
        if (!q) {
          submitBtn.disabled = true;
          return;
        }
        previewEl.innerHTML = `
          <div class="eco-prev-row"><span>${escapeHtml(tr('trade.grossLabel', 'Brüt Değer'))}</span><strong>${escapeHtml(formatPi(q.grossValuePi, lang))}</strong></div>
          <div class="eco-prev-row"><span>${escapeHtml(tr('trade.feeLabel', 'İşlem Ücreti (%0,5)'))}</span><strong>−${escapeHtml(formatPi(q.feePi, lang))}</strong></div>
          <div class="eco-prev-row"><span>${escapeHtml(tr('trade.taxLabel', 'Kâr Vergisi (%2)'))}</span><strong>−${escapeHtml(formatPi(q.taxPi, lang))}</strong></div>
          <div class="eco-prev-row is-total"><span>${escapeHtml(tr('trade.netPayout', 'Tahmini Net'))}</span><strong>${escapeHtml(formatPi(q.netPayoutPi, lang))}</strong></div>
        `;
        submitBtn.disabled = Boolean(a.halted || !state.botOnline);
      }
    }

    function updateAutoOrderWizardUi() {
      const a = state.assetDetail || state.markets.find((x) => x.code === state.selectedAssetCode);
      if (!a) return;
      const isBuy = state.wizardType === 'limit_buy';
      const amtLbl = document.getElementById('ecoOrderAmountLabel');
      const amtInput = document.getElementById('ecoOrderAmountInput');
      const sellChips = document.getElementById('ecoWizardSellPctChips');
      const sentEl = document.getElementById('ecoWizardSentence');
      const valEl = document.getElementById('ecoWizardValidation');
      const submitBtn = document.getElementById('ecoOrderSubmitBtn');

      document.querySelectorAll('[data-wizard-type]').forEach((card) => {
        const active = card.getAttribute('data-wizard-type') === state.wizardType;
        card.classList.toggle('is-selected', active);
        card.setAttribute('aria-checked', active ? 'true' : 'false');
      });

      if (amtLbl) {
        amtLbl.textContent = isBuy
          ? tr('orders.amountPiLabel', 'Alım Tutarı (Pi_COİN)')
          : tr('autoOrder.sellSharesLabel', 'Satılacak Adet');
      }
      if (amtInput) {
        amtInput.step = isBuy ? '1' : '0.01';
        amtInput.min = isBuy ? '10' : '0.0001';
      }
      if (sellChips) sellChips.hidden = isBuy;

      const pos = getMyPosition(a.code);
      const evalRes = evaluateAutoOrderWizard({
        type: state.wizardType,
        code: a.code,
        currentPriceMilli: a.priceMilli,
        triggerPricePi: document.getElementById('ecoOrderTriggerInput')?.value,
        amountVal: amtInput?.value,
        sellAll: state.wizardSellAll,
        positionMicroUnits: pos ? pos.microUnits : '0',
        walletPi: Number(state.me?.wallet ?? 0),
        ttlHours: state.wizardTtlHours,
        lang,
      });

      if (sentEl) sentEl.textContent = evalRes.sentence;
      if (valEl) {
        valEl.hidden = evalRes.ok;
        valEl.textContent = evalRes.error || '';
      }
      if (submitBtn) {
        submitBtn.disabled = !evalRes.ok || Boolean(a.halted) || !state.botOnline;
      }
    }

    function buildOrderRowHtml(o) {
      const friendly = translateOrderTypeFriendly(o.type, lang, i18n);
      const qtyTxt = o.type === 'limit_buy' ? formatPi(o.amountPi, lang) : `${formatMicroUnits(o.microUnits, lang)} ${o.code}`;
      return `
        <div class="eco-order-row">
          <div class="eco-order-info">
            <span class="eco-asset-code-badge">${escapeHtml(o.code)}</span>
            <strong>${escapeHtml(friendly)}</strong>
            <span>${escapeHtml(tr('orders.targetShort', 'Hedef'))}: ${escapeHtml(formatPriceMilli(o.triggerPriceMilli, lang))}</span>
            <span>• ${escapeHtml(qtyTxt)}</span>
          </div>
          <button type="button" class="btn btn-secondary btn-xs" data-cancel-order="${escapeHtml(o.id)}" data-fx="off">
            ${escapeHtml(tr('orders.cancelBtn', 'İptal Et'))}
          </button>
        </div>
      `;
    }

    function bindOrderCancelButtons(scopeEl) {
      if (!scopeEl) return;
      scopeEl.querySelectorAll('[data-cancel-order]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = btn.getAttribute('data-cancel-order');
          btn.disabled = true;
          const r = await apiFetch(`/orders/${encodeURIComponent(id)}`, { method: 'DELETE' });
          if (r && r.ok) {
            showToast(tr('orders.cancelledToast', 'Otomatik emir iptal edildi.'), 'success');
            await refreshUserData();
          } else {
            btn.disabled = false;
            showToast(r?.error || tr('err.GENERIC', 'Emir iptal edilemedi.'), 'error');
          }
        });
      });
    }

    // -------------------------------------------------------------------------
    // SEKME 2: PORTFÖY (Sade, Tamamen Türkçe)
    // -------------------------------------------------------------------------
    function renderPortfolioTab() {
      const p = state.portfolio;
      const statsRow = document.getElementById('ecoPortfolioStatsRow');
      const posWrap = document.getElementById('ecoPositionsWrap');
      const donutWrap = document.getElementById('ecoDonutWrap');
      const ordWrap = document.getElementById('ecoOpenOrdersWrap');
      const sellAllBtn = document.getElementById('ecoSellAllBtn');
      if (!posWrap || !statsRow) return;

      const positions = Array.isArray(p?.positions) ? p.positions : [];
      if (sellAllBtn) sellAllBtn.hidden = positions.length === 0;

      const totalVal = Number(p?.portfolioValuePi || 0);
      const unreal = Number(p?.unrealizedPnlPi || 0);
      const unrealTone = unreal > 0 ? 'up' : unreal < 0 ? 'down' : 'flat';

      statsRow.innerHTML = `
        <div class="glass-card eco-port-chip"><span>${escapeHtml(tr('portfolio.totalValue', 'Portföy Değeri'))}</span><strong>${escapeHtml(formatPi(totalVal, lang))}</strong></div>
        <div class="glass-card eco-port-chip"><span>${escapeHtml(tr('portfolio.totalPnlChip', 'Toplam Kâr / Zarar'))}</span><strong class="is-${unrealTone}">${escapeHtml(formatPi(unreal, lang, { signed: true }))}</strong></div>
        <div class="glass-card eco-port-chip"><span>${escapeHtml(tr('portfolio.openOrdersCount', 'Açık Emir'))}</span><strong>${state.orders.length}</strong></div>
      `;

      if (positions.length === 0) {
        posWrap.innerHTML = renderEmptyStateHtml(
          'portfoy',
          '💼',
          tr('portfolio.emptyMsg', 'Henüz hiç hissen yok. Piyasa sekmesinden ilk kurgusal yatırımını yapabilirsin.'),
          `<button type="button" class="btn btn-primary btn-sm" id="ecoEmptyGoMarketBtn" data-fx="confirm">${escapeHtml(tr('portfolio.firstInvestBtn', 'Piyasaya Git'))}</button>`
        );
        document.getElementById('ecoEmptyGoMarketBtn')?.addEventListener('click', () => switchTab('piyasa'));
      } else {
        posWrap.innerHTML = `
          <div class="eco-table-scroll">
            <table class="eco-table">
              <thead>
                <tr>
                  <th>${escapeHtml(tr('portfolio.colAsset', 'Varlık'))}</th>
                  <th>${escapeHtml(tr('portfolio.colQty', 'Adet'))}</th>
                  <th>${escapeHtml(tr('portfolio.colAvgCost', 'Ort. Alış'))}</th>
                  <th>${escapeHtml(tr('portfolio.colValue', 'Güncel Değer'))}</th>
                  <th>${escapeHtml(tr('portfolio.colPnl', 'Kâr / Zarar'))}</th>
                  <th>${escapeHtml(tr('portfolio.colTrend', 'Eğilim'))}</th>
                </tr>
              </thead>
              <tbody>
                ${positions
                  .map((pos) => {
                    const mkt = state.markets.find((m) => m.code === pos.code);
                    const valPi = pos.valuePi ?? pos.currentValuePi;
                    const pnlPct = pos.unrealizedPct ?? pos.unrealizedPnlPct;
                    const delta = formatPct(pnlPct, lang);
                    const assetName = resolveAssetName(mkt || pos, lang);
                    return `
                      <tr class="eco-table-row-click" data-open-asset="${escapeHtml(pos.code)}">
                        <td><span class="eco-asset-code-badge">${escapeHtml(pos.code)}</span> <span class="eco-table-name">${escapeHtml(assetName || pos.code)}</span></td>
                        <td>${escapeHtml(formatMicroUnits(pos.microUnits, lang))}</td>
                        <td>${escapeHtml(formatPriceMilli(pos.avgCostMilli, lang))}</td>
                        <td><strong>${escapeHtml(formatPi(valPi, lang))}</strong></td>
                        <td class="is-${delta.tone}"><strong>${escapeHtml(formatPi(pos.unrealizedPnlPi, lang, { signed: true }))}</strong> <small>(${escapeHtml(delta.text)})</small></td>
                        <td>${buildMiniSparkSvg(mkt?.sparkline, delta.tone)}</td>
                      </tr>
                    `;
                  })
                  .join('')}
              </tbody>
            </table>
          </div>
        `;
        posWrap.querySelectorAll('[data-open-asset]').forEach((row) => {
          row.addEventListener('click', () => openAssetModal(row.getAttribute('data-open-asset'), row));
        });
      }

      if (donutWrap) {
        if (positions.length === 0 || totalVal <= 0) {
          donutWrap.innerHTML = `<p class="eco-muted-label">${escapeHtml(tr('portfolio.emptyShort', 'Açık pozisyon yok'))}</p>`;
        } else {
          const r = 56;
          const circ = 2 * Math.PI * r;
          let acc = 0;
          const colors = [
            'var(--market-donut-1)',
            'var(--market-donut-2)',
            'var(--market-donut-3)',
            'var(--market-donut-4)',
            'var(--market-donut-5)',
            'var(--market-donut-6)',
          ];
          const segs = positions.map((pos, idx) => {
            const posVal = Number(pos.valuePi ?? pos.currentValuePi ?? 0);
            const share = totalVal > 0 ? Math.max(0, posVal / totalVal) : 0;
            const dash = share * circ;
            const offset = -acc * circ;
            acc += share;
            return { pos, share, dash, offset, color: colors[idx % colors.length] };
          });
          donutWrap.innerHTML = `
            <div class="eco-donut-flex">
              <svg class="eco-donut-svg" viewBox="0 0 148 148" width="144" height="144" role="img" aria-label="${escapeHtml(tr('portfolio.allocationTitle', 'Portföy Dağılımı'))}">
                <circle cx="74" cy="74" r="${r}" fill="none" stroke="var(--market-gauge-track)" stroke-width="18"/>
                ${segs
                  .map(
                    (s) =>
                      `<circle cx="74" cy="74" r="${r}" fill="none" stroke="${s.color}" stroke-width="18" stroke-dasharray="${s.dash.toFixed(1)} ${circ.toFixed(1)}" stroke-dashoffset="${s.offset.toFixed(1)}" transform="rotate(-90 74 74)" />`
                  )
                  .join('')}
                <text x="74" y="70" text-anchor="middle" fill="var(--text-primary)" font-size="13" font-weight="800">${positions.length}</text>
                <text x="74" y="86" text-anchor="middle" fill="var(--text-muted)" font-size="9">${escapeHtml(tr('portfolio.assetsCountLbl', 'Varlık'))}</text>
              </svg>
              <div class="eco-donut-legend">
                ${segs
                  .map(
                    (s) =>
                      `<div class="eco-legend-row"><span class="eco-legend-dot" style="background:${s.color}"></span><strong>${escapeHtml(s.pos.code)}</strong><span>%${(s.share * 100).toFixed(1)}</span></div>`
                  )
                  .join('')}
              </div>
            </div>
          `;
        }
      }

      if (ordWrap) {
        ordWrap.innerHTML =
          state.orders.length === 0
            ? `<p class="eco-muted-label">${escapeHtml(tr('portfolio.noOpenOrders', 'Açık otomatik emrin bulunmuyor.'))}</p>`
            : state.orders.map(buildOrderRowHtml).join('');
        bindOrderCancelButtons(ordWrap);
      }
      if (window.UiCollapse) {
        window.UiCollapse.setBadge('ecoPortfoyOrdersCollapse', String(state.orders.length));
      }

      const eqChart = ensureEquityChart();
      if (eqChart && state.equityPoints.length > 0) {
        eqChart.setData(
          state.equityPoints.map((pt) => ({ t: pt.ts, c: Number(pt.netWorth) * 1000 })),
          { animateMorph: false }
        );
      }

      const tradesWrap = document.getElementById('ecoRecentTradesWrap');
      if (tradesWrap) {
        apiFetch('/history?category=borsa&limit=10').then((r) => {
          if (!r || !r.ok || !Array.isArray(r.items) || r.items.length === 0) {
            tradesWrap.innerHTML = `<p class="eco-muted-label">${escapeHtml(tr('portfolio.noRecentTrades', 'Henüz borsa işlemin yok.'))}</p>`;
            return;
          }
          if (window.UiCollapse) window.UiCollapse.setBadge('ecoPortfoyTradesCollapse', String(r.items.length));
          tradesWrap.innerHTML = r.items
            .map((item) => {
              const info = translateHistoryEntry(item, lang, i18n);
              const amt = Number(item.amount || 0);
              const tone = amt >= 0 ? 'up' : 'down';
              return `
                <div class="eco-hist-row">
                  <div class="eco-hist-left"><span class="eco-hist-icon">${info.icon}</span><strong>${escapeHtml(info.title)}</strong></div>
                  <strong class="is-${tone}">${escapeHtml(formatPi(amt, lang, { signed: true }))}</strong>
                </div>
              `;
            })
            .join('');
        });
      }
    }

    // -------------------------------------------------------------------------
    // SEKME 4: BANKA CÜZDANI + EKSTRE + KİŞİ SEÇİCİLİ HAVALE
    // -------------------------------------------------------------------------
    let transferPicker = null;

    function ensureTransferPicker() {
      if (transferPicker || !window.UiPeoplePicker) return transferPicker;
      const host = document.getElementById('ecoTransferPeoplePicker');
      if (!host) return null;
      transferPicker = window.UiPeoplePicker.createPeoplePicker({
        container: host,
        selfAcct: config.acct || '',
        lang,
        placeholder: tr('wallet.recipientPlaceholder', 'Üye adı ara (Discord veya Site)…'),
        apiFetch,
        onSelect(person) {
          state.transferSelected = person;
          updateTransferPreview();
        },
        onClear() {
          state.transferSelected = null;
          updateTransferPreview();
        },
        onRecentRender(recents) {
          renderRecentRecipientChips(recents);
        },
      });
      return transferPicker;
    }

    function renderRecentRecipientChips(recents) {
      const wrap = document.getElementById('ecoTransferRecentWrap');
      const chipsEl = document.getElementById('ecoTransferRecentChips');
      if (!wrap || !chipsEl) return;
      const list = Array.isArray(recents) ? recents.slice(0, 5) : [];
      wrap.hidden = list.length === 0;
      chipsEl.innerHTML = list
        .map(
          (p) =>
            `<button type="button" class="eco-recent-person-chip" data-recent-acct="${escapeHtml(p.acct)}" data-fx="off">${escapeHtml(p.displayName)}</button>`
        )
        .join('');
      chipsEl.querySelectorAll('[data-recent-acct]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const found = list.find((x) => x.acct === btn.getAttribute('data-recent-acct'));
          if (found && transferPicker) transferPicker.selectPerson(found);
        });
      });
    }

    function renderWalletTab() {
      ensureTransferPicker();
      const me = state.me || {};
      const wallet = Number(me.wallet ?? state.portfolio?.walletPi ?? 0);
      const netWorth = Number(me.netWorth ?? wallet + Number(state.portfolio?.portfolioValuePi || 0));

      const balEl = document.getElementById('ecoWalletBalanceVal');
      const nwEl = document.getElementById('ecoWalletNetWorthVal');
      const streakEl = document.getElementById('ecoWalletStreakBadge');
      const dailyBtn = document.getElementById('ecoClaimDailyBtn');
      const dailyCd = document.getElementById('ecoDailyCountdownText');

      if (balEl) balEl.textContent = formatPi(wallet, lang);
      if (nwEl) nwEl.textContent = formatPi(netWorth, lang);
      if (streakEl) streakEl.textContent = `🔥 ${me.daily?.streak || 0} ${tr('wallet.streakDays', 'günlük seri')}`;
      if (dailyBtn) dailyBtn.disabled = Boolean(me.daily?.claimedToday || !state.botOnline);
      if (dailyCd) {
        if (me.daily?.claimedToday && me.daily?.nextDailyAt) {
          const diff = Math.max(0, Number(me.daily.nextDailyAt) - Date.now());
          const hrs = Math.floor(diff / 3600000);
          const mins = Math.floor((diff % 3600000) / 60000);
          dailyCd.textContent = `${tr('wallet.nextDailyIn', 'Sonraki maaş')}: ${hrs}s ${mins}dk`;
        } else {
          dailyCd.textContent = tr('wallet.dailyReady', 'Alınmaya hazır!');
        }
      }

      // Bugün / 7 Gün / Toplam Kâr-Zarar Özeti
      const pnlEl = document.getElementById('ecoWalletPnlCols');
      if (pnlEl && me.pnl) {
        const eqStart = Number(me.equityStartOfDay || 0);
        const todayPctTxt =
          eqStart > 0 && me.pnl.todayPct !== null && me.pnl.todayPct !== undefined
            ? ` (${formatPct(me.pnl.todayPct, lang).text})`
            : '';
        const periodHintEl = document.getElementById('ecoBankPeriodHint');
        if (periodHintEl) {
          periodHintEl.textContent =
            eqStart > 0 ? `${tr('header.dayStartBaseHint', 'Gün başına göre')}: ${formatPi(eqStart, lang)}` : '';
        }

        const winList = [
          { label: `${tr('wallet.pnlToday', 'Bugün')}${todayPctTxt}`, data: me.pnl.today },
          { label: tr('wallet.pnl7d', 'Son 7 Gün'), data: me.pnl.week || me.pnl.week7 },
          { label: tr('wallet.pnlTotal', 'Toplam'), data: me.pnl.total },
        ];
        pnlEl.innerHTML = winList
          .map((w) => {
            const d = w.data || {};
            const net = Number(d.net || 0);
            const tone = net > 0 ? 'up' : net < 0 ? 'down' : 'flat';
            return `
              <div class="eco-pnl-box">
                <span class="eco-pnl-lbl">${escapeHtml(w.label)}</span>
                <strong class="eco-pnl-val is-${tone}">${escapeHtml(formatPi(net, lang, { signed: true }))}</strong>
                <div class="eco-pnl-cats">
                  <span>${escapeHtml(tr('wallet.pnlCatGames', 'Oyunlar'))}: <b>${escapeHtml(formatPi(d.games || 0, lang, { signed: true }))}</b></span>
                  <span>${escapeHtml(tr('wallet.pnlCatMarket', 'Borsa'))}: <b>${escapeHtml(formatPi(d.market || 0, lang, { signed: true }))}</b></span>
                  <span>${escapeHtml(tr('wallet.pnlCatRewards', 'Ödüller'))}: <b>${escapeHtml(formatPi(d.rewards || 0, lang, { signed: true }))}</b></span>
                  <span>${escapeHtml(tr('wallet.pnlCatFees', 'Ücretler'))}: <b>−${escapeHtml(formatPi(Math.abs(Number(d.fees || 0)), lang))}</b></span>
                </div>
              </div>
            `;
          })
          .join('');
      }

      // Ayarlar (Hem Cüzdan hem Oyunlar senkron)
      const lossVal = me.responsible?.dailyLossLimit || '';
      const lossInput = document.getElementById('ecoDailyLossInput');
      const gamesLossInput = document.getElementById('ecoGamesLimitInput');
      if (lossInput && document.activeElement !== lossInput) lossInput.value = lossVal;
      if (gamesLossInput && document.activeElement !== gamesLossInput) gamesLossInput.value = lossVal;
      const privToggle = document.getElementById('ecoPrivacyToggle');
      if (privToggle) privToggle.checked = Boolean(me.privacyHidden);
      const sndToggle = document.getElementById('ecoSoundsToggle');
      if (sndToggle) sndToggle.checked = state.soundsEnabled;

      renderBankChart();
      updateTransferPreview();
    }

    function renderBankChart() {
      const host = document.getElementById('ecoBankBarChart');
      if (!host) return;
      host.innerHTML = buildSevenDayBarChartSvg(state.historyItems, lang);
    }

    function updateTransferPreview() {
      const previewEl = document.getElementById('ecoTransferPreview');
      const amt = Math.floor(Number(document.getElementById('ecoTransferAmount')?.value || 0));
      if (!previewEl) return;
      if (!amt || amt < (config.transferMin || 10)) {
        previewEl.innerHTML = `<span class="eco-muted-label">${escapeHtml(tr('wallet.transferPreviewHint', 'Alıcı seçip en az 10 Pi tutar girerek kesinti önizlemesini gör.'))}</span>`;
        return;
      }
      const feePct = Number(config.transferFeePct || 5);
      const fee = Math.max(Number(config.transferMinFee || 1), Math.floor((amt * feePct) / 100));
      const recipientGets = amt;
      const totalCost = amt + fee;
      previewEl.innerHTML = `
        <div class="eco-prev-row"><span>${escapeHtml(tr('wallet.recipientReceives', 'Alıcıya Geçen'))}</span><strong>${escapeHtml(formatPi(recipientGets, lang))}</strong></div>
        <div class="eco-prev-row"><span>${escapeHtml(tr('wallet.transferFeeLabel', 'Havale Ücreti (%5)'))}</span><strong>${escapeHtml(formatPi(fee, lang))}</strong></div>
        <div class="eco-prev-row is-total"><span>${escapeHtml(tr('wallet.totalDeduct', 'Hesabından Çıkacak'))}</span><strong>${escapeHtml(formatPi(totalCost, lang))}</strong></div>
      `;
    }

    async function loadHistory({ reset = false } = {}) {
      const listEl = document.getElementById('ecoHistoryList');
      const moreBtn = document.getElementById('ecoHistoryMoreBtn');
      if (!listEl) return;
      if (reset) {
        state.historyItems = [];
        state.historyNextCursor = null;
      }
      const params = new URLSearchParams({ limit: '25' });
      const f = state.historyFilter;
      if (['oyun', 'borsa', 'transfer', 'odul', 'ucret'].includes(f)) {
        params.set('category', f);
      }
      if (!reset && state.historyNextCursor) params.set('cursor', state.historyNextCursor);

      const r = await apiFetch(`/history?${params.toString()}`);
      if (r && r.ok && Array.isArray(r.items)) {
        state.historyItems = reset ? r.items : [...state.historyItems, ...r.items];
        state.historyNextCursor = r.hasMore ? r.nextCursor : null;
      }

      // Gelen / Giden yerel yön filtresi
      const visible = state.historyItems.filter((item) => {
        const amt = Number(item.amount || 0);
        if (f === 'in') return amt > 0;
        if (f === 'out') return amt < 0;
        return true;
      });

      if (visible.length === 0) {
        listEl.innerHTML = renderEmptyStateHtml('cuzdan', '🏦', tr('wallet.historyEmpty', 'Bu filtrede henüz hesap hareketi yok.'));
      } else {
        const groups = groupHistoryByDay(visible, lang);
        listEl.innerHTML = groups
          .map(
            (g) => `
            <div class="eco-stmt-day-group">
              <div class="eco-stmt-day-heading">${escapeHtml(g.label)}</div>
              ${g.rows
                .map((item) => {
                  const info = translateHistoryEntry(item, lang, i18n);
                  const amt = Number(item.amount || 0);
                  const tone = amt > 0 ? 'up' : amt < 0 ? 'down' : 'flat';
                  const timeStr = item.ts
                    ? new Date(item.ts).toLocaleTimeString(lang === 'en' ? 'en-US' : 'tr-TR', { hour: '2-digit', minute: '2-digit' })
                    : '';
                  const balAfter =
                    item.balanceAfter !== undefined && item.balanceAfter !== null
                      ? `${tr('bank.balanceAfterLabel', lang === 'en' ? 'Balance' : 'Bakiye')}: ${formatPi(item.balanceAfter, lang)}`
                      : '';
                  return `
                    <div class="eco-stmt-row">
                      <div class="eco-stmt-left">
                        <span class="eco-stmt-icon" aria-hidden="true">${info.icon}</span>
                        <div class="eco-stmt-meta">
                          <strong>${escapeHtml(info.title)}</strong>
                          <small>${escapeHtml(timeStr)}</small>
                        </div>
                      </div>
                      <div class="eco-stmt-right">
                        <strong class="eco-stmt-amt is-${tone}">${escapeHtml(formatPi(amt, lang, { signed: true }))}</strong>
                        ${balAfter ? `<small class="eco-stmt-bal">${escapeHtml(balAfter)}</small>` : ''}
                      </div>
                    </div>
                  `;
                })
                .join('')}
            </div>
          `
          )
          .join('');
      }
      if (moreBtn) moreBtn.hidden = !state.historyNextCursor;
      renderBankChart();
    }

    // -------------------------------------------------------------------------
    // SEKME 5: SIRALAMA (Sade: İlk 20'ye kadar, Taç Kralı, Haftanın Yatırımcısı)
    // -------------------------------------------------------------------------
    async function loadLeaderboard() {
      const r = await apiFetch(`/leaderboard?period=${encodeURIComponent(state.leaderboardPeriod)}`);
      if (r && r.ok) {
        state.leaderboard = r;
        renderLeaderboardTab();
      }
    }

    function renderLeaderboardTab() {
      const lb = state.leaderboard;
      const hiEl = document.getElementById('ecoLeaderboardHighlights');
      const wrapEl = document.getElementById('ecoLeaderboardTableWrap');
      const myRankEl = document.getElementById('ecoMyRankBadge');
      if (!wrapEl || !hiEl) return;

      const items = (Array.isArray(lb?.items) ? lb.items : []).slice(0, 20);
      const crownKing = items.find((i) => i.rewardEligible) || items[0] || null;
      const myItem = items.find((i) => i.acct && i.acct === config.acct);

      if (myRankEl) {
        myRankEl.textContent = myItem
          ? `${tr('leaderboard.myRank', 'Senin Sıran')}: #${myItem.rank}`
          : `${tr('leaderboard.totalAccounts', 'Toplam Üye')}: ${lb?.totalRankedAccounts || items.length}`;
      }

      hiEl.innerHTML = `
        <div class="glass-card eco-lb-highlight">
          <span class="eco-lb-hi-icon">👑</span>
          <div>
            <span class="eco-lb-hi-lbl">${escapeHtml(tr('leaderboard.crownKingTitle', 'Taç Kralı'))}</span>
            <strong>${escapeHtml(crownKing ? crownKing.label : '—')}</strong>
            <small>${escapeHtml(crownKing ? formatPi(crownKing.netWorth, lang) : '')}</small>
          </div>
        </div>
        <div class="glass-card eco-lb-highlight">
          <span class="eco-lb-hi-icon">📈</span>
          <div>
            <span class="eco-lb-hi-lbl">${escapeHtml(tr('leaderboard.investorWeekTitle', 'Haftanın Yatırımcısı'))}</span>
            <strong>${escapeHtml(items[0] ? items[0].label : '—')}</strong>
            <small>${escapeHtml(tr('leaderboard.investorWeekSub', 'Net servet lideri'))}</small>
          </div>
        </div>
      `;

      if (items.length === 0) {
        wrapEl.innerHTML = renderEmptyStateHtml('siralama', '🏆', tr('leaderboard.empty', 'Henüz sıralama verisi oluşmadı.'));
        return;
      }

      wrapEl.innerHTML = `
        <div class="eco-table-scroll">
          <table class="eco-table">
            <thead>
              <tr>
                <th>#</th>
                <th>${escapeHtml(tr('leaderboard.colMember', 'Üye'))}</th>
                <th>${escapeHtml(tr('leaderboard.colNetWorth', 'Net Servet'))}</th>
              </tr>
            </thead>
            <tbody>
              ${items
                .map((row) => {
                  const medal = row.rank === 1 ? '🥇' : row.rank === 2 ? '🥈' : row.rank === 3 ? '🥉' : `#${row.rank}`;
                  const isMe = row.acct && row.acct === config.acct;
                  return `
                    <tr class="${isMe ? 'is-me' : ''}">
                      <td><strong>${medal}</strong></td>
                      <td>
                        <span>${escapeHtml(row.label)}</span>
                        ${row.isStaff ? `<span class="eco-mini-badge">${escapeHtml(tr('leaderboard.staffTag', 'Yetkili'))}</span>` : ''}
                      </td>
                      <td><strong>${escapeHtml(formatPi(row.netWorth, lang))}</strong></td>
                    </tr>
                  `;
                })
                .join('')}
            </tbody>
          </table>
        </div>
      `;
    }

    // -------------------------------------------------------------------------
    // DOĞRULANABİLİR RASTGELELİK KANIT PENCERESİ
    // -------------------------------------------------------------------------
    async function showProofModal(roundId) {
      const backdrop = document.getElementById('ecoProofModalBackdrop');
      const body = document.getElementById('ecoProofModalBody');
      if (!backdrop || !body) return;
      backdrop.hidden = false;
      body.innerHTML = `<p class="eco-muted-label">${escapeHtml(tr('loading.panel', 'Kanıt yükleniyor…'))}</p>`;

      const r = await apiFetch(`/games/rounds/${encodeURIComponent(roundId)}/proof`);
      if (!r || !r.ok || !r.proof) {
        body.innerHTML = `<p class="eco-muted-label">${escapeHtml(r?.error || tr('err.NOT_FOUND', 'Tur kanıtı bulunamadı.'))}</p>`;
        return;
      }
      const p = r.proof;
      body.innerHTML = `
        <div class="eco-proof-rows">
          <div class="eco-proof-row"><span>Tur Kodu</span><code>${escapeHtml(p.roundId)}</code></div>
          <div class="eco-proof-row"><span>Oyun</span><strong>${escapeHtml(p.game)}</strong></div>
          <div class="eco-proof-row"><span>Sayaç (Nonce)</span><code>${escapeHtml(String(p.nonce ?? '—'))}</code></div>
          <div class="eco-proof-row"><span>Önceden Taahhüt (SHA-256)</span><code class="eco-code-wrap">${escapeHtml(p.commitHash || '—')}</code></div>
          <div class="eco-proof-row"><span>Sunucu Tohumu</span><code class="eco-code-wrap">${escapeHtml(p.serverSeed || tr('games.proofPending', 'Tur bitince açıklanır'))}</code></div>
          <div class="eco-proof-row"><span>Doğrulama</span><strong class="${p.verified ? 'is-up' : ''}">${p.verified ? `✅ ${escapeHtml(tr('games.proofVerified', 'Eşleşti — Adil Sonuç'))}` : '⏳'}</strong></div>
        </div>
      `;
    }

    // -------------------------------------------------------------------------
    // OYUNLAR DENETLEYİCİSİ
    // -------------------------------------------------------------------------
    const gamesCtrl =
      window.EconomyGames &&
      window.EconomyGames.createGamesController({
        config,
        i18n,
        apiFetch,
        onRefreshSummary: () => refreshUserData(),
        onShowProof: (roundId) => showProofModal(roundId),
        onToast: (msg, tone) => showToast(msg, tone),
        getWalletPi: () => Number(state.me?.wallet ?? 0),
        isBotOnline: () => state.botOnline,
        playSound,
      });

    // -------------------------------------------------------------------------
    // VERİ TAZELEME & İLK BOOTSTRAP
    // -------------------------------------------------------------------------
    async function refreshUserData() {
      const [meR, portR, ordR] = await Promise.all([apiFetch('/me'), apiFetch('/portfolio'), apiFetch('/orders')]);
      if (meR && meR.ok) state.me = meR;
      if (portR && portR.ok) state.portfolio = portR;
      if (ordR && ordR.ok) state.orders = Array.isArray(ordR.items) ? ordR.items : [];

      renderHeaderSummaryAndMood();
      if (state.selectedAssetCode) renderAssetModalContent();
      if (state.activeTab === 'portfoy') renderPortfolioTab();
      if (state.activeTab === 'cuzdan') renderWalletTab();
    }

    async function loadEquityForPeriod(periodKey) {
      const apiPeriod = (config.kpiPeriods && config.kpiPeriods[periodKey]) || periodKey || '7d';
      const r = await apiFetch(`/equity?period=${encodeURIComponent(apiPeriod)}`);
      if (r && r.ok && Array.isArray(r.points)) {
        state.equityPoints = r.points;
        if (equityChart) {
          equityChart.setData(
            state.equityPoints.map((pt) => ({ t: pt.ts, c: Number(pt.netWorth) * 1000 })),
            { animateMorph: true }
          );
        }
      }
    }

    async function loadBootstrap() {
      showLoading({ immediate: true });
      try {
        const r = await apiFetch('/bootstrap');
        if (!r || !r.ok) {
          setBotOnline(false);
          return;
        }
        setBotOnline(Boolean(r.botOnline));
        if (r.me) state.me = r.me;
        if (r.markets && Array.isArray(r.markets.items)) {
          state.markets = r.markets.items;
          if (r.markets.mood) state.mood = r.markets.mood;
          populateAssetSelects();
        }
        if (r.portfolio) state.portfolio = r.portfolio;
        if (r.orders && Array.isArray(r.orders.items)) state.orders = r.orders.items;
        if (r.news && Array.isArray(r.news.items)) state.news = r.news.items;
        if (r.equity && Array.isArray(r.equity.points)) state.equityPoints = r.equity.points;
        if (r.fact) state.factId = r.fact.id;

        renderHeaderSummaryAndMood();
        renderNewsTickerAndLists();
        renderMarketTab();

        if (state.activeTab === 'portfoy') renderPortfolioTab();
        if (state.activeTab === 'cuzdan') {
          renderWalletTab();
          loadHistory({ reset: true });
        }
        if (state.activeTab === 'siralama') loadLeaderboard();
        if (state.activeTab === 'oyunlar' && gamesCtrl) gamesCtrl.loadAll();

        if (notifCtrl) notifCtrl.loadInitial();
      } finally {
        hideLoading();
      }
    }

    // -------------------------------------------------------------------------
    // OLAY DİNLEYİCİLERİ (FORMLAR, MODAL, SİHİRBAZ, BANKA, AYARLAR)
    // -------------------------------------------------------------------------
    document.getElementById('ecoAcceptTermsBtn')?.addEventListener('click', async () => {
      const r = await apiFetch('/terms/accept', { method: 'POST', body: {} });
      if (r && r.ok) {
        const modal = document.getElementById('ecoTermsModalBackdrop');
        if (modal) modal.hidden = true;
        playSound('confirm');
      }
    });

    document.getElementById('ecoMarketSearch')?.addEventListener('input', () => renderMarketTab());
    document.getElementById('ecoSectorFilter')?.addEventListener('change', () => renderMarketTab());
    document.getElementById('ecoTierFilter')?.addEventListener('change', () => renderMarketTab());
    document.getElementById('ecoSortSelect')?.addEventListener('change', () => renderMarketTab());

    document.querySelectorAll('[data-market-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.marketView = btn.getAttribute('data-market-view');
        document.querySelectorAll('[data-market-view]').forEach((b) => b.classList.toggle('is-active', b === btn));
        renderMarketTab();
      });
    });

    // Haber çekmecesi
    const newsBackdrop = document.getElementById('ecoNewsDrawerBackdrop');
    const openNewsDrawer = () => {
      if (newsBackdrop) newsBackdrop.hidden = false;
      renderNewsTickerAndLists();
    };
    const closeNewsDrawer = () => {
      if (newsBackdrop) newsBackdrop.hidden = true;
    };
    document.getElementById('ecoOpenNewsDrawerBtn')?.addEventListener('click', openNewsDrawer);
    document.getElementById('ecoNewsDrawerCloseBtn')?.addEventListener('click', closeNewsDrawer);
    newsBackdrop?.addEventListener('click', (ev) => {
      if (ev.target === newsBackdrop) closeNewsDrawer();
    });
    document.getElementById('ecoNewsAssetFilter')?.addEventListener('change', () => renderNewsTickerAndLists());

    // Varlık Penceresi (Modal) kapatma + Focus Trap + Esc
    document.getElementById('ecoAssetModalCloseBtn')?.addEventListener('click', closeAssetModal);
    modalBackdrop?.addEventListener('click', (ev) => {
      if (ev.target === modalBackdrop) closeAssetModal();
    });
    document.getElementById('ecoProofModalCloseBtn')?.addEventListener('click', () => {
      const el = document.getElementById('ecoProofModalBackdrop');
      if (el) el.hidden = true;
    });

    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        if (modalBackdrop && !modalBackdrop.hidden) {
          ev.preventDefault();
          closeAssetModal();
          return;
        }
        closeNewsDrawer();
        const pm = document.getElementById('ecoProofModalBackdrop');
        if (pm) pm.hidden = true;
      } else if (ev.key === 'Tab' && modalBackdrop && !modalBackdrop.hidden && modalEl) {
        const focusables = Array.from(
          modalEl.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])')
        ).filter((el) => !el.hidden && el.offsetParent !== null);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (ev.shiftKey && document.activeElement === first) {
          ev.preventDefault();
          last.focus();
        } else if (!ev.shiftKey && document.activeElement === last) {
          ev.preventDefault();
          first.focus();
        }
      }
    });

    // Grafik araç çubuğu
    document.querySelectorAll('[data-chart-tf]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.assetTf = btn.getAttribute('data-chart-tf');
        document.querySelectorAll('[data-chart-tf]').forEach((b) => b.classList.toggle('is-active', b === btn));
        if (state.selectedAssetCode) loadAssetCandles(state.selectedAssetCode, state.assetTf);
      });
    });
    document.querySelectorAll('[data-chart-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.assetChartMode = btn.getAttribute('data-chart-mode');
        document.querySelectorAll('[data-chart-mode]').forEach((b) => b.classList.toggle('is-active', b === btn));
        if (detailChart) detailChart.setMode(state.assetChartMode);
      });
    });
    document.getElementById('ecoChartSmaToggle')?.addEventListener('click', (ev) => {
      state.assetShowSma = !state.assetShowSma;
      ev.currentTarget.classList.toggle('is-active', state.assetShowSma);
      if (detailChart) detailChart.setIndicators({ sma: state.assetShowSma });
    });
    document.getElementById('ecoChartEmaToggle')?.addEventListener('click', (ev) => {
      state.assetShowEma = !state.assetShowEma;
      ev.currentTarget.classList.toggle('is-active', state.assetShowEma);
      if (detailChart) detailChart.setIndicators({ ema: state.assetShowEma });
    });
    document.getElementById('ecoChartCompareSelect')?.addEventListener('change', (ev) => {
      state.assetCompareCode = ev.target.value;
      if (state.selectedAssetCode) loadAssetCandles(state.selectedAssetCode, state.assetTf);
    });
    document.getElementById('ecoChartResetZoomBtn')?.addEventListener('click', () => {
      if (detailChart) detailChart.resetZoom();
    });

    // Al / Sat sekmesi
    document.querySelectorAll('[data-trade-side]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.tradeSide = btn.getAttribute('data-trade-side');
        document.querySelectorAll('[data-trade-side]').forEach((b) => b.classList.toggle('is-active', b === btn));
        const input = document.getElementById('ecoTradeAmountInput');
        if (input) input.value = state.tradeSide === 'sell' ? '100' : '';
        updateTradePreview();
      });
    });
    document.getElementById('ecoTradeAmountInput')?.addEventListener('input', () => updateTradePreview());
    document.querySelectorAll('[data-trade-pct]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pct = Number(btn.getAttribute('data-trade-pct'));
        const input = document.getElementById('ecoTradeAmountInput');
        if (!input) return;
        if (state.tradeSide === 'buy') {
          const walletPi = Number(state.me?.wallet ?? 0);
          input.value = String(Math.max(10, Math.floor((walletPi * pct) / 100)));
        } else {
          input.value = String(pct);
        }
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
    });

    document.getElementById('ecoTradeForm')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (!state.selectedAssetCode) return;
      const val = Math.floor(Number(document.getElementById('ecoTradeAmountInput')?.value || 0));
      if (!val || val <= 0) return;

      const body = state.tradeSide === 'buy' ? { amountPi: String(val) } : { pct: val };
      const largeThreshold = Number(config.largeTradeConfirmPi || 5000);
      const isLarge = state.tradeSide === 'buy' ? val >= largeThreshold : val === 100;
      if (isLarge && window.UiDialog) {
        const ok = await window.UiDialog.confirmDialog({
          title: tr('trade.largeConfirmTitle', 'Büyük İşlem Onayı'),
          message: `${state.selectedAssetCode} — ${tr('trade.largeConfirmMsg', 'Bu sanal borsa işlemini onaylıyor musun?')}`,
          confirmText: state.tradeSide === 'buy' ? tr('trade.confirmBuyBtn', 'Alımı Onayla') : tr('trade.confirmSellBtn', 'Satışı Onayla'),
        });
        if (!ok) return;
      }

      const r = await apiFetch(`/markets/${encodeURIComponent(state.selectedAssetCode)}/${state.tradeSide}`, {
        method: 'POST',
        body,
      });
      if (r && r.ok) {
        playSound('confirm');
        showToast(
          state.tradeSide === 'buy'
            ? `${state.selectedAssetCode} ${tr('trade.boughtToast', 'alımı tamamlandı!')}`
            : `${state.selectedAssetCode} ${tr('trade.soldToast', 'satışı tamamlandı!')}`,
          'success'
        );
        await refreshUserData();
      } else {
        showToast(r?.error || tr('err.GENERIC', 'İşlem başarısız.'), 'error');
      }
    });

    // Otomatik Emir Sihirbazı
    document.querySelectorAll('[data-wizard-type]').forEach((card) => {
      card.addEventListener('click', () => {
        state.wizardType = card.getAttribute('data-wizard-type');
        state.wizardSellAll = false;
        const a = state.assetDetail || state.markets.find((x) => x.code === state.selectedAssetCode);
        const trigInput = document.getElementById('ecoOrderTriggerInput');
        if (a && trigInput) {
          const curPi = Number(a.priceMilli || 0) / 1000;
          const factor = state.wizardType === 'limit_buy' || state.wizardType === 'stop_loss' ? 0.95 : 1.05;
          trigInput.value = curPi > 0 ? (curPi * factor).toFixed(2) : '';
        }
        const amtInput = document.getElementById('ecoOrderAmountInput');
        if (amtInput) {
          const pos = a ? getMyPosition(a.code) : null;
          if (state.wizardType === 'limit_buy') amtInput.value = '250';
          else if (pos) amtInput.value = String(Number((Number(pos.microUnits) / 1_000_000).toFixed(4)));
          else amtInput.value = '';
        }
        updateAutoOrderWizardUi();
      });
    });

    document.querySelectorAll('[data-price-pct]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const a = state.assetDetail || state.markets.find((x) => x.code === state.selectedAssetCode);
        const trigInput = document.getElementById('ecoOrderTriggerInput');
        if (!a || !trigInput) return;
        const pct = Number(btn.getAttribute('data-price-pct'));
        const nextPi = (Number(a.priceMilli || 0) / 1000) * (1 + pct / 100);
        trigInput.value = Math.max(0.01, nextPi).toFixed(2);
        updateAutoOrderWizardUi();
      });
    });

    document.querySelectorAll('[data-order-sell-pct]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const a = state.assetDetail || state.markets.find((x) => x.code === state.selectedAssetCode);
        const pos = a ? getMyPosition(a.code) : null;
        const amtInput = document.getElementById('ecoOrderAmountInput');
        if (!pos || !amtInput) return;
        const pct = Number(btn.getAttribute('data-order-sell-pct'));
        state.wizardSellAll = pct === 100;
        const shares = (Number(pos.microUnits) / 1_000_000) * (pct / 100);
        amtInput.value = String(Number(shares.toFixed(4)));
        updateAutoOrderWizardUi();
      });
    });

    document.querySelectorAll('[data-order-ttl]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.wizardTtlHours = Number(btn.getAttribute('data-order-ttl')) === 168 ? 168 : 24;
        document.querySelectorAll('[data-order-ttl]').forEach((b) => b.classList.toggle('is-active', b === btn));
        updateAutoOrderWizardUi();
      });
    });

    document.getElementById('ecoOrderTriggerInput')?.addEventListener('input', () => updateAutoOrderWizardUi());
    document.getElementById('ecoOrderAmountInput')?.addEventListener('input', () => {
      state.wizardSellAll = false;
      updateAutoOrderWizardUi();
    });

    document.getElementById('ecoOrderForm')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (!state.selectedAssetCode) return;
      const trigPi = Number(document.getElementById('ecoOrderTriggerInput')?.value || 0);
      const amtVal = Number(document.getElementById('ecoOrderAmountInput')?.value || 0);
      if (!Number.isFinite(trigPi) || trigPi <= 0) return;

      const body = {
        code: state.selectedAssetCode,
        type: state.wizardType,
        triggerPriceMilli: String(Math.round(trigPi * 1000)),
        ttlHours: state.wizardTtlHours,
      };
      if (state.wizardType === 'limit_buy') {
        body.amountPi = String(Math.floor(amtVal));
      } else if (state.wizardSellAll) {
        body.all = true;
      } else {
        body.microUnits = String(Math.max(1, Math.round(amtVal * 1_000_000)));
      }

      const r = await apiFetch('/orders', { method: 'POST', body });
      if (r && r.ok) {
        playSound('confirm');
        showToast(tr('orders.createdToast', 'Otomatik emir oluşturuldu!'), 'success');
        await refreshUserData();
      } else {
        showToast(r?.error || tr('err.GENERIC', 'Emir oluşturulamadı.'), 'error');
      }
    });

    // Portföy: Hepsini Sat & Varlık Eğrisi
    document.getElementById('ecoSellAllBtn')?.addEventListener('click', async () => {
      if (window.UiDialog) {
        const ok = await window.UiDialog.confirmDialog({
          title: tr('portfolio.sellAllConfirmTitle', 'Tüm Varlıkları Sat'),
          message: tr('portfolio.sellAllConfirmMsg', 'Portföyündeki tüm açık pozisyonlar güncel fiyattan satılacak. Onaylıyor musun?'),
          danger: true,
        });
        if (!ok) return;
      }
      const r = await apiFetch('/portfolio/sell-all', { method: 'POST', body: {} });
      if (r && r.ok) {
        playSound('confirm');
        showToast(`${r.soldCount || 0} ${tr('portfolio.soldAllToast', 'pozisyon satıldı.')}`, 'success');
        await refreshUserData();
      } else {
        showToast(r?.error || tr('err.GENERIC', 'Satış başarısız.'), 'error');
      }
    });

    document.querySelectorAll('[data-eq-period]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.equityPeriod = btn.getAttribute('data-eq-period');
        document.querySelectorAll('[data-eq-period]').forEach((b) => b.classList.toggle('is-active', b === btn));
        loadEquityForPeriod(state.equityPeriod);
      });
    });

    // Banka Hızlı İşlemler
    document.getElementById('ecoQuickTransferBtn')?.addEventListener('click', () => {
      document.getElementById('ecoBankTransferSection')?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' });
      document.querySelector('#ecoTransferPeoplePicker .ui-pp-input')?.focus();
    });
    document.getElementById('ecoQuickSummaryBtn')?.addEventListener('click', () => {
      document.getElementById('ecoBankSummarySection')?.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' });
    });

    document.getElementById('ecoClaimDailyBtn')?.addEventListener('click', async () => {
      const r = await apiFetch('/daily', { method: 'POST', body: {} });
      if (r && r.ok) {
        playSound('confirm');
        showToast(`+${formatPi(r.amount || r.totalReward || 0, lang)} ${tr('bank.dailyClaimedToast', 'Günlük maaşın yattı!')}`, 'success');
        await refreshUserData();
        loadHistory({ reset: true });
      } else {
        showToast(r?.error || tr('err.COOLDOWN', 'Bugünkü maaşını zaten aldın.'), 'error');
      }
    });

    document.getElementById('ecoClaimHelpBtn')?.addEventListener('click', async () => {
      const r = await apiFetch('/help', { method: 'POST', body: {} });
      if (r && r.ok) {
        playSound('confirm');
        showToast(`+${formatPi(r.amount || 0, lang)} ${tr('bank.helpClaimedToast', 'Yardım paketi hesabına yattı!')}`, 'success');
        await refreshUserData();
        loadHistory({ reset: true });
      } else {
        showToast(r?.error || tr('err.GENERIC', 'Yardım paketi şu an alınamıyor.'), 'error');
      }
    });

    // Havale Formu
    document.getElementById('ecoTransferAmount')?.addEventListener('input', () => updateTransferPreview());
    document.getElementById('ecoTransferForm')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const picked = transferPicker ? transferPicker.getSelected() : state.transferSelected;
      const amount = Math.floor(Number(document.getElementById('ecoTransferAmount')?.value || 0));
      if (!picked || !picked.acct || !amount || amount < (config.transferMin || 10)) {
        showToast(tr('wallet.transferInvalidErr', 'Lütfen listeden bir alıcı seç ve geçerli bir tutar gir.'), 'error');
        return;
      }
      if (window.UiDialog) {
        const ok = await window.UiDialog.confirmDialog({
          title: tr('wallet.transferConfirmTitle', 'Havale Onayı'),
          message: `${picked.displayName} → ${formatPi(amount, lang)} (+%${config.transferFeePct || 5} ${tr('wallet.feeShort', 'ücret')}). ${tr('wallet.transferConfirmMsg', 'Göndermeyi onaylıyor musun?')}`,
        });
        if (!ok) return;
      }
      const r = await apiFetch('/transfer', { method: 'POST', body: { to: picked.acct, amount: String(amount) } });
      if (r && r.ok) {
        playSound('confirm');
        showToast(tr('wallet.transferSuccess', 'Havale başarıyla gönderildi!'), 'success');
        document.getElementById('ecoTransferAmount').value = '';
        if (transferPicker) transferPicker.clear();
        await refreshUserData();
        loadHistory({ reset: true });
      } else {
        showToast(r?.error || tr('err.GENERIC', 'Havale gönderilemedi.'), 'error');
      }
    });

    // Ekstre filtre çipleri & Daha fazla göster
    document.querySelectorAll('[data-stmt-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.historyFilter = btn.getAttribute('data-stmt-filter');
        document.querySelectorAll('[data-stmt-filter]').forEach((b) => b.classList.toggle('is-active', b === btn));
        loadHistory({ reset: true });
      });
    });
    document.getElementById('ecoHistoryMoreBtn')?.addEventListener('click', () => loadHistory({ reset: false }));

    // Limit kaydetme & Mola başlatma (Hem Cüzdan hem Oyunlar ortak işleyici!)
    async function saveDailyLossLimit(inputId) {
      const limit = Math.floor(Number(document.getElementById(inputId)?.value || 0));
      if (!limit || limit < 100) return;
      const r = await apiFetch('/settings', { method: 'POST', body: { limit: String(limit) } });
      if (r && r.ok) {
        playSound('confirm');
        showToast(
          r.pendingIncrease
            ? tr('wallet.limitDelayedToast', 'Limit artırma 24 saat sonra yürürlüğe girecek.')
            : tr('wallet.limitSavedToast', 'Günlük kayıp limiti güncellendi.'),
          'success'
        );
        await refreshUserData();
        if (gamesCtrl && state.activeTab === 'oyunlar') gamesCtrl.loadAll();
      } else {
        showToast(r?.error || tr('err.GENERIC', 'Limit kaydedilemedi.'), 'error');
      }
    }
    document.getElementById('ecoSaveLimitBtn')?.addEventListener('click', () => saveDailyLossLimit('ecoDailyLossInput'));
    document.getElementById('ecoGamesSaveLimitBtn')?.addEventListener('click', () => saveDailyLossLimit('ecoGamesLimitInput'));

    document.querySelectorAll('#ecoWalletBreakBtns [data-break-hours], #ecoGamesBreakBtns [data-break-hours]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const hours = Number(btn.getAttribute('data-break-hours'));
        if (window.UiDialog) {
          const ok = await window.UiDialog.confirmDialog({
            title: tr('games.breakConfirmTitle', 'Oyun Molası Başlat'),
            message: `${hours} ${tr('wallet.hoursWord', 'saat')} — ${tr('games.breakConfirmMsg', 'Bu mola geri alınamaz ve kısaltılamaz. Onaylıyor musun?')}`,
            danger: true,
          });
          if (!ok) return;
        }
        const r = await apiFetch('/break', { method: 'POST', body: { hours } });
        if (r && r.ok) {
          showToast(tr('games.breakStartedToast', 'Oyun molası başlatıldı.'), 'success');
          await refreshUserData();
          if (gamesCtrl && state.activeTab === 'oyunlar') gamesCtrl.loadAll();
        } else {
          showToast(r?.error || tr('err.GENERIC', 'Mola başlatılamadı.'), 'error');
        }
      });
    });

    document.getElementById('ecoPrivacyToggle')?.addEventListener('change', async (ev) => {
      const privacyHidden = Boolean(ev.target.checked);
      const r = await apiFetch('/settings', { method: 'POST', body: { privacyHidden } });
      if (r && r.ok) {
        showToast(tr('wallet.privacySavedToast', 'Sıralama gizlilik tercihin güncellendi.'), 'success');
        await refreshUserData();
      } else {
        ev.target.checked = !privacyHidden;
        showToast(r?.error || tr('err.GENERIC', 'Ayar kaydedilemedi.'), 'error');
      }
    });

    document.getElementById('ecoSoundsToggle')?.addEventListener('change', (ev) => {
      state.soundsEnabled = Boolean(ev.target.checked);
      try {
        localStorage.setItem('piyade_eco_sounds', state.soundsEnabled ? '1' : '0');
      } catch (_) {}
    });

    document.querySelectorAll('[data-lb-period]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.leaderboardPeriod = btn.getAttribute('data-lb-period');
        document.querySelectorAll('[data-lb-period]').forEach((b) => b.classList.toggle('is-active', b === btn));
        loadLeaderboard();
      });
    });

    document.getElementById('ecoRetryConnectBtn')?.addEventListener('click', () => loadBootstrap());

    // -------------------------------------------------------------------------
    // CANLI SSE AKIŞI (Ekonomi + Bildirimler)
    // -------------------------------------------------------------------------
    const realtime =
      window.EconomyRealtime &&
      window.EconomyRealtime.createEconomyRealtime({
        streamUrl: config.streamUrl || '/borsa/akis',
      });

    if (realtime) {
      realtime.on('bot_status', (d) => {
        setBotOnline(Boolean(d && d.online));
        if (d && d.online) loadBootstrap();
      });
      realtime.on('tick', (d) => {
        if (!d || !Array.isArray(d.prices)) return;
        const map = new Map(d.prices.map((p) => [p.code, p]));
        for (const a of state.markets) {
          const upd = map.get(a.code);
          if (!upd) continue;
          a.priceMilli = upd.priceMilli;
          if (upd.change24hPct !== undefined) a.change24hPct = upd.change24hPct;
          if (Array.isArray(a.sparkline)) {
            a.sparkline = [...a.sparkline.slice(-23), Number(upd.priceMilli)];
          }
        }
        if (d.mood) state.mood = d.mood;
        renderHeaderSummaryAndMood();
        if (state.activeTab === 'piyasa') renderMarketTab();
        if (state.selectedAssetCode && map.has(state.selectedAssetCode)) {
          const upd = map.get(state.selectedAssetCode);
          if (state.assetDetail) state.assetDetail.priceMilli = upd.priceMilli;
          if (detailChart) detailChart.pushTick(Number(upd.priceMilli) / 1000, d.ts || Date.now());
          renderAssetModalContent();
        }
      });
      realtime.on('mood', (m) => {
        if (m) state.mood = m;
        renderHeaderSummaryAndMood();
      });
      realtime.on('news', (n) => {
        if (!n) return;
        state.news = [n, ...state.news].slice(0, 40);
        renderNewsTickerAndLists();
        if (state.selectedAssetCode) renderAssetModalContent();
      });
      realtime.on('wallet', () => refreshUserData());
      realtime.on('fill', (d) => {
        if (notifCtrl) notifCtrl.handleSseEvent('fill', d);
        refreshUserData();
      });
      realtime.on('transfer.received', (d) => {
        if (notifCtrl) notifCtrl.handleSseEvent('transfer.received', d);
        refreshUserData();
        if (state.activeTab === 'cuzdan') loadHistory({ reset: true });
      });
      realtime.on('lottery', (d) => {
        if (gamesCtrl && typeof gamesCtrl.onSseLottery === 'function') gamesCtrl.onSseLottery(d);
      });
      realtime.on('lottery.pool', (d) => {
        if (gamesCtrl && typeof gamesCtrl.onSseLottery === 'function') gamesCtrl.onSseLottery(d);
      });
      realtime.on('lottery.result', (d) => {
        if (notifCtrl) notifCtrl.handleSseEvent('lottery.result', d);
        if (gamesCtrl && typeof gamesCtrl.onSseLotteryResult === 'function') gamesCtrl.onSseLotteryResult(d);
        refreshUserData();
      });
      realtime.on('duel.offer', (d) => {
        if (notifCtrl) notifCtrl.handleSseEvent('duel.offer', d);
        if (gamesCtrl && state.activeTab === 'oyunlar') gamesCtrl.loadAll();
      });
      realtime.on('duel.update', (d) => {
        if (notifCtrl) notifCtrl.handleSseEvent('duel.update', d);
        refreshUserData();
        if (gamesCtrl && state.activeTab === 'oyunlar') gamesCtrl.loadAll();
      });
      realtime.on('duel.result', (d) => {
        if (notifCtrl) notifCtrl.handleSseEvent('duel.result', d);
        refreshUserData();
        if (gamesCtrl && state.activeTab === 'oyunlar') gamesCtrl.loadAll();
      });
      realtime.on('duel', () => {
        if (gamesCtrl && state.activeTab === 'oyunlar') gamesCtrl.loadAll();
      });
      realtime.on('game', () => refreshUserData());
      realtime.start();
    }

    // Başlangıç sekmesi (#hash) + Bootstrap
    const initHash = window.location.hash.replace(/^#/, '').toLowerCase();
    const startTab = VALID_TABS.includes(initHash) ? initHash : 'piyasa';
    switchTab(startTab, { updateHash: false, scrollToTop: false });
    window.addEventListener('resize', () => {
      const activeBtn = tabBtns.find((b) => b.classList.contains('is-active'));
      if (activeBtn) positionTabIndicator(activeBtn);
    });

    loadBootstrap();
  }

  return {
    boot,
    computeBuyPreviewClient,
    computeSellPreviewClient,
    computeHeaderSummaryMetrics,
    translateSector,
    translateTier,
    translateHistoryEntry,
    translateOrderTypeFriendly,
    evaluateAutoOrderWizard,
    buildSevenDayBarChartSvg,
    groupHistoryByDay,
    formatPi,
    formatPriceMilli,
    formatMicroUnits,
    formatPct,
  };
});
