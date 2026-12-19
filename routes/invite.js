'use strict';
const express = require('express');
const stats = require('../services/inviteStats');

const router = express.Router();

// Basit bellek içi hız sınırı: IP başına dakikada en çok 60 istek (IP saklanmaz, sayaç dakikada silinir)
const hits = new Map();
setInterval(() => hits.clear(), 60 * 1000).unref();
function limited(req) {
  const ip = req.ip || 'x';
  const n = (hits.get(ip) || 0) + 1;
  hits.set(ip, n);
  return n > 60;
}

const inviteUrl = () => {
  const u = process.env.DISCORD_INVITE_URL || 'https://discord.gg/CK2davUCPp';
  return /^https:\/\/(discord\.gg|discord\.com\/invite)\//.test(u) ? u : 'https://discord.gg/CK2davUCPp';
};

// Davet sayfası: tema uyumlu tanıtım + "Discord'a Katıl" düğmesi
router.get('/davet', (req, res) => {
  const source = stats.normalizeSource(req.query.k);
  if (!limited(req)) stats.record(source, 'view', req.get('user-agent'));
  res.set('Cache-Control', 'no-store');
  res.set('X-Robots-Tag', 'noindex, follow');
  res.render('pages/invite', { source, joinUrl: `/davet/git?k=${encodeURIComponent(source)}` });
});

// Düğmeye basılınca sayılır ve Discord'a yönlendirir
router.get('/davet/git', (req, res) => {
  const source = stats.normalizeSource(req.query.k);
  if (!limited(req)) stats.record(source, 'click', req.get('user-agent'));
  res.set('Cache-Control', 'no-store');
  res.redirect(302, inviteUrl());
});

module.exports = router;
