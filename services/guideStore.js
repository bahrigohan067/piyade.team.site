'use strict';

const fs = require('fs');
const path = require('path');
const { parseFrontmatter, renderMarkdown } = require('../utils/markdownRenderer');

const DEFAULT_GUIDES_DIR = path.join(__dirname, '..', 'content', 'rehber', 'tr');
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const HTML_COMMENT_RE = /<!--[\s\S]*?-->/g;
const VERIFY_COMMENT_RE = /<!--\s*doğrulanacak\s*:\s*([\s\S]*?)-->/gi;

let activeGuidesDir = DEFAULT_GUIDES_DIR;

function setGuidesDirForTests(dirPath) {
  activeGuidesDir = dirPath || DEFAULT_GUIDES_DIR;
}

function getGuidesDir() {
  return activeGuidesDir;
}

function isValidSlug(slug) {
  return typeof slug === 'string' && SLUG_RE.test(slug);
}

function stripInlineMarkdown(text) {
  return String(text || '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/_{1,2}([^_]+)_{1,2}/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractFaqItems(markdownBody) {
  const lines = String(markdownBody || '').replace(/\r\n?/g, '\n').split('\n');
  let inFaq = false;
  let currentQ = '';
  let currentAns = [];
  const items = [];

  const flush = () => {
    const q = stripInlineMarkdown(currentQ);
    const a = stripInlineMarkdown(currentAns.join(' '));
    if (q && a) {
      items.push({ question: q, answer: a });
    }
    currentQ = '';
    currentAns = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^##\s+/.test(trimmed)) {
      if (inFaq) {
        flush();
        break;
      }
      if (/sıkça sorulan sorular|\bsss\b/i.test(trimmed)) {
        inFaq = true;
      }
      continue;
    }
    if (!inFaq) continue;

    const h3 = trimmed.match(/^###\s+(.+)$/);
    if (h3) {
      flush();
      currentQ = h3[1];
      continue;
    }
    if (/^---\s*$/.test(trimmed)) {
      flush();
      continue;
    }
    if (currentQ && trimmed) {
      currentAns.push(trimmed.replace(/^[-*+]\s+/, '').replace(/^>\s?/, ''));
    }
  }
  if (inFaq) flush();
  return items;
}

function countWords(text) {
  const plain = stripInlineMarkdown(String(text || '').replace(/^#{1,6}\s+/gm, '').replace(/^[-*+>]+\s+/gm, ''));
  const tokens = plain.split(/\s+/).filter((w) => /[a-zA-Z0-9çğıöşüÇĞİÖŞÜ]/.test(w));
  return tokens.length;
}

function parseGuideFile(slug) {
  if (!isValidSlug(slug)) return null;
  const root = path.resolve(activeGuidesDir);
  const fullPath = path.resolve(root, `${slug}.md`);
  if (!fullPath.startsWith(root + path.sep)) return null;
  if (!fs.existsSync(fullPath)) return null;

  const raw = fs.readFileSync(fullPath, 'utf8');
  const verifyNotes = [];
  let match;
  VERIFY_COMMENT_RE.lastIndex = 0;
  while ((match = VERIFY_COMMENT_RE.exec(raw)) !== null) {
    const note = String(match[1] || '').trim();
    if (note) verifyNotes.push(note);
  }

  const parsedFm = parseFrontmatter(raw);
  const meta = parsedFm.meta || {};
  const cleanBody = String(parsedFm.body || '').replace(HTML_COMMENT_RE, '').trim();
  const rendered = renderMarkdown(cleanBody);
  const faqItems = extractFaqItems(cleanBody);
  const wordCount = countWords(cleanBody);
  const readingMinutes = Math.max(2, Math.round(wordCount / 190));

  const title = String(meta.title || slug).trim();
  const description = String(meta.description || '').trim();
  const date = String(meta.date || '').trim();
  const updated = String(meta.updated || date || '').trim();

  return {
    slug,
    title,
    description,
    date,
    updated,
    html: rendered.html,
    toc: (rendered.toc || []).filter((entry) => entry.level === 2 || entry.level === 3),
    faqItems,
    wordCount,
    readingMinutes,
    verifyNotes,
  };
}

function hasGuideSlug(slug) {
  if (!isValidSlug(slug)) return false;
  const root = path.resolve(activeGuidesDir);
  const fullPath = path.resolve(root, `${slug}.md`);
  if (!fullPath.startsWith(root + path.sep)) return false;
  return fs.existsSync(fullPath);
}

function listGuides() {
  const root = path.resolve(activeGuidesDir);
  if (!fs.existsSync(root)) return [];
  const entries = fs.readdirSync(root, { withFileTypes: true });
  const guides = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
    const slug = entry.name.slice(0, -3);
    if (!isValidSlug(slug)) continue;
    const doc = parseGuideFile(slug);
    if (doc) {
      guides.push({
        slug: doc.slug,
        title: doc.title,
        description: doc.description,
        date: doc.date,
        updated: doc.updated,
        readingMinutes: doc.readingMinutes,
        wordCount: doc.wordCount,
      });
    }
  }
  guides.sort((a, b) => {
    const cmpDate = String(b.updated || b.date || '').localeCompare(String(a.updated || a.date || ''));
    if (cmpDate !== 0) return cmpDate;
    return a.title.localeCompare(b.title, 'tr');
  });
  return guides;
}

function getGuideBySlug(slug) {
  return parseGuideFile(slug);
}

function getRelatedGuides(slug, limit = 3) {
  return listGuides()
    .filter((g) => g.slug !== slug)
    .slice(0, Math.max(0, Number(limit) || 3));
}

module.exports = {
  SLUG_RE,
  isValidSlug,
  hasGuideSlug,
  listGuides,
  getGuideBySlug,
  getRelatedGuides,
  getGuidesDir,
  setGuidesDirForTests,
};
