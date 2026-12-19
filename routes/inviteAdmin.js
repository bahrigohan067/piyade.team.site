const express = require('express');
const router = express.Router();

const inviteStats = require('../services/inviteStats');
const { requireFreshDeveloper } = require('../middlewares/auth');
const { chatModLimiter } = require('../middlewares/rateLimiter');

const ALLOWED_DAYS = Object.freeze([7, 30, 90]);
const DEFAULT_DAYS = 30;

function formatRate(clicks, views, lang) {
  if (!views || views <= 0) return '-';
  const pct = ((clicks / views) * 100).toFixed(1);
  return `${lang === 'en' ? pct : pct.replace('.', ',')}%`;
}

// ============================================================================
// DAVET İSTATİSTİKLERİ (/yonetim/davet-istatistik — YALNIZCA DEVELOPER, TAZE ROL, DİĞERLERİNE 404)
// Yetki kontrolü routes/legalAdmin.js içindeki /yonetim/kvkk rotasından aynen alınmıştır.
// ============================================================================
const statsRouter = express.Router();
statsRouter.use(chatModLimiter);
statsRouter.use(requireFreshDeveloper);
statsRouter.use((req, res, next) => {
  res.locals.disableFeedbackPill = true;
  return next();
});

statsRouter.get('/', (req, res) => {
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const requestedDays = Number.parseInt(String(req.query.g || ''), 10);
  const days = ALLOWED_DAYS.includes(requestedDays) ? requestedDays : DEFAULT_DAYS;

  const rawSummary = inviteStats.summary(days) || {};
  let totalViews = 0;
  let totalClicks = 0;

  const rows = Object.entries(rawSummary)
    .map(([source, counts]) => {
      const view = Number(counts && counts.view) || 0;
      const click = Number(counts && counts.click) || 0;
      totalViews += view;
      totalClicks += click;
      return {
        source,
        view,
        click,
        rate: formatRate(click, view, lang),
      };
    })
    .filter((row) => row.view > 0 || row.click > 0)
    .sort((a, b) => b.click - a.click || b.view - a.view || a.source.localeCompare(b.source));

  const totals = {
    view: totalViews,
    click: totalClicks,
    rate: formatRate(totalClicks, totalViews, lang),
  };

  if (typeof req.applySeo === 'function') {
    req.applySeo({
      title: req.t('adminInviteStats.pageTitle'),
      noindex: true,
    });
  }

  return res.render('pages/admin-invite-stats', {
    title: req.t('adminInviteStats.pageTitle'),
    days,
    dayOptions: ALLOWED_DAYS,
    rows,
    totals,
    supportedSources: Array.from(inviteStats.SOURCES),
  });
});

router.use('/davet-istatistik', statsRouter);

module.exports = router;
