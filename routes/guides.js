'use strict';

const express = require('express');
const router = express.Router();

const siteConfig = require('../config/site.config');
const guideStore = require('../services/guideStore');

function resolvePrefix(req) {
  return req.langPrefix ? `/${req.langPrefix}` : '';
}

router.get('/', (req, res) => {
  const guides = guideStore.listGuides();
  return res.render('pages/guides-index', {
    title: res.locals.seo ? res.locals.seo.title : req.t('guides.indexHeading'),
    guides,
    langPrefixPath: resolvePrefix(req),
  });
});

router.get('/:slug', (req, res, next) => {
  const rawSlug = String(req.params.slug || '');
  if (!guideStore.isValidSlug(rawSlug)) {
    return next();
  }
  const guide = guideStore.getGuideBySlug(rawSlug);
  if (!guide) {
    return next();
  }

  const baseUrl = siteConfig.getBaseUrl();
  const lang = req.lang === 'en' ? 'en' : 'tr';
  const langPrefixPath = resolvePrefix(req);
  const canonicalUrl = `${baseUrl}/rehber/${guide.slug}`;
  const homeUrl = lang === 'en' ? `${baseUrl}/en` : `${baseUrl}/`;
  const guidesListUrl = lang === 'en' ? `${baseUrl}/en/rehber` : `${baseUrl}/rehber`;
  const ogImageUrl = `${baseUrl}${(res.locals.brandConfig && res.locals.brandConfig.ASSETS && res.locals.brandConfig.ASSETS.ogImage) || '/img/brand/og-image.jpg'}`;

  const breadcrumbItems = [
    {
      '@type': 'ListItem',
      position: 1,
      name: req.t('nav.home'),
      item: homeUrl,
    },
    {
      '@type': 'ListItem',
      position: 2,
      name: req.t('nav.guides'),
      item: guidesListUrl,
    },
    {
      '@type': 'ListItem',
      position: 3,
      name: guide.title,
      item: canonicalUrl,
    },
  ];

  const articleNode = {
    '@type': 'Article',
    '@id': `${canonicalUrl}#article`,
    headline: guide.title,
    description: guide.description,
    inLanguage: 'tr-TR',
    image: ogImageUrl,
    datePublished: guide.date || guide.updated,
    dateModified: guide.updated || guide.date,
    author: {
      '@type': 'Organization',
      '@id': `${baseUrl}/#organization`,
      name: 'Piyade World',
      url: baseUrl,
    },
    publisher: {
      '@type': 'Organization',
      '@id': `${baseUrl}/#organization`,
      name: 'Piyade World',
      url: baseUrl,
      logo: {
        '@type': 'ImageObject',
        url: `${baseUrl}${(res.locals.brandConfig && res.locals.brandConfig.ASSETS && res.locals.brandConfig.ASSETS.icon512) || '/img/brand/icon-512.png'}`,
      },
    },
    mainEntityOfPage: {
      '@id': `${canonicalUrl}#webpage`,
    },
  };

  if (typeof req.applySeo === 'function') {
    req.applySeo({
      routePath: `/rehber/${guide.slug}`,
      title: `${guide.title} | Piyade World`,
      description: guide.description,
      isPublic: true,
      noindex: false,
      ogType: 'article',
      canonicalUrl,
      breadcrumbItems,
      faqItems: guide.faqItems,
      extraGraph: [articleNode],
    });
  }

  const relatedGuides = guideStore.getRelatedGuides(guide.slug, 3);
  return res.render('pages/guide-article', {
    title: `${guide.title} | Piyade World`,
    guide,
    relatedGuides,
    langPrefixPath,
  });
});

module.exports = router;
