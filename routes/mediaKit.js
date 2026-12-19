'use strict';

const fs = require('fs');
const path = require('path');
const express = require('express');
const router = express.Router();

const brandConfig = require('../config/brand.config');
const legalConfig = require('../config/legal.config');
const socialConfig = require('../config/social.config');

const THEME_CSS_PATH = path.join(__dirname, '..', 'public', 'css', 'theme.css');
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

const BRAND_COLOR_TOKENS = Object.freeze([
  { cssVar: '--bg-body', labelKey: 'mediaKit.colorBgBody', roleKey: 'mediaKit.colorBgBodyRole' },
  { cssVar: '--bg-card-solid', labelKey: 'mediaKit.colorBgCard', roleKey: 'mediaKit.colorBgCardRole' },
  { cssVar: '--color-accent', labelKey: 'mediaKit.colorAccent', roleKey: 'mediaKit.colorAccentRole' },
  { cssVar: '--aero-accent-color', labelKey: 'mediaKit.colorAeroAccent', roleKey: 'mediaKit.colorAeroAccentRole' },
  { cssVar: '--aero-shard-color', labelKey: 'mediaKit.colorAeroShard', roleKey: 'mediaKit.colorAeroShardRole' },
  { cssVar: '--color-primary', labelKey: 'mediaKit.colorPrimary', roleKey: 'mediaKit.colorPrimaryRole' },
  { cssVar: '--color-cyan', labelKey: 'mediaKit.colorCyan', roleKey: 'mediaKit.colorCyanRole' },
  { cssVar: '--color-discord', labelKey: 'mediaKit.colorDiscord', roleKey: 'mediaKit.colorDiscordRole' },
  { cssVar: '--text-primary', labelKey: 'mediaKit.colorTextPrimary', roleKey: 'mediaKit.colorTextPrimaryRole' },
  { cssVar: '--text-secondary', labelKey: 'mediaKit.colorTextSecondary', roleKey: 'mediaKit.colorTextSecondaryRole' },
]);

const LOGO_FILES = Object.freeze([
  { key: 'logo1024', relPath: brandConfig.PATHS.logo1024, titleKey: 'mediaKit.logo1024Title', dims: '1024 × 1024 px', format: 'WEBP' },
  { key: 'logo512', relPath: brandConfig.PATHS.logo512, titleKey: 'mediaKit.logo512Title', dims: '512 × 512 px', format: 'WEBP' },
  { key: 'logo256', relPath: brandConfig.PATHS.logo256, titleKey: 'mediaKit.logo256Title', dims: '256 × 256 px', format: 'WEBP' },
  { key: 'icon512', relPath: brandConfig.PATHS.icon512, titleKey: 'mediaKit.icon512Title', dims: '512 × 512 px', format: 'PNG' },
  { key: 'icon192', relPath: brandConfig.PATHS.icon192, titleKey: 'mediaKit.icon192Title', dims: '192 × 192 px', format: 'PNG' },
  { key: 'ogImage', relPath: brandConfig.PATHS.ogImage, titleKey: 'mediaKit.ogImageTitle', dims: '1200 × 630 px', format: 'JPG', wide: true },
]);

function readThemeHexTokens() {
  let css = '';
  try {
    css = fs.readFileSync(THEME_CSS_PATH, 'utf8');
  } catch (_) {
    return {};
  }
  const map = {};
  const re = /(--[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{3,8})\s*;/g;
  let m;
  while ((m = re.exec(css)) !== null) {
    map[m[1]] = m[2].toUpperCase();
  }
  return map;
}

function formatFileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function loadBrandLogos() {
  const out = [];
  for (const item of LOGO_FILES) {
    const cleanRel = String(item.relPath || '').replace(/^\/+/, '');
    const fullPath = path.join(PUBLIC_DIR, cleanRel);
    if (!fs.existsSync(fullPath)) continue;
    let sizeText = '';
    try {
      sizeText = formatFileSize(fs.statSync(fullPath).size);
    } catch (_) {}
    out.push({
      ...item,
      downloadName: `piyade-world-${path.basename(cleanRel)}`,
      sizeText,
    });
  }
  return out;
}

router.get('/', (req, res) => {
  const hexMap = readThemeHexTokens();
  const brandColors = BRAND_COLOR_TOKENS
    .filter((tok) => Boolean(hexMap[tok.cssVar]))
    .map((tok) => ({
      ...tok,
      hex: hexMap[tok.cssVar],
    }));

  const logos = loadBrandLogos();
  const contactEmail = legalConfig.getLegalEnvValue('LEGAL_EMAIL');
  const validEmail = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(contactEmail) ? contactEmail : '';

  const introTexts = [
    { id: 'short', labelKey: 'mediaKit.introShortLabel', text: req.t('mediaKit.introShortText') },
    { id: 'medium', labelKey: 'mediaKit.introMediumLabel', text: req.t('mediaKit.introMediumText') },
    { id: 'long', labelKey: 'mediaKit.introLongLabel', text: req.t('mediaKit.introLongText') },
  ];

  return res.render('pages/media-kit', {
    title: res.locals.seo ? res.locals.seo.title : req.t('mediaKit.heading'),
    introTexts,
    logos,
    brandColors,
    mediaSocialLinks: socialConfig.SOCIAL_LINKS,
    contactEmail: validEmail,
    invitePath: '/davet?k=site',
  });
});

module.exports = router;
