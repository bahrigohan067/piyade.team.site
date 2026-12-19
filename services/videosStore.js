'use strict';

const fs = require('fs');
const path = require('path');

const DEFAULT_VIDEOS_PATH = path.join(__dirname, '..', 'content', 'videos.json');
const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{6,20}$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?)?$/;
const MAX_HOME_VIDEOS = 6;

let activeVideosPath = DEFAULT_VIDEOS_PATH;

function setVideosFilePathForTests(filePath) {
  activeVideosPath = filePath || DEFAULT_VIDEOS_PATH;
}

function getVideosFilePath() {
  return activeVideosPath;
}

function sanitizeVideoEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  const title = typeof raw.title === 'string' ? raw.title.trim() : '';
  const uploadDate = typeof raw.uploadDate === 'string' ? raw.uploadDate.trim() : '';
  const description = typeof raw.description === 'string' ? raw.description.trim() : '';

  if (!YOUTUBE_ID_RE.test(id)) return null;
  if (!title) return null;
  if (!ISO_DATE_RE.test(uploadDate)) return null;
  const parsedTime = Date.parse(uploadDate);
  if (!Number.isFinite(parsedTime)) return null;

  return {
    id,
    title: title.slice(0, 180),
    uploadDate,
    description: description.slice(0, 400),
    thumbnailUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    watchUrl: `https://www.youtube.com/watch?v=${id}`,
    _ts: parsedTime,
  };
}

function getHomeVideos(limit = MAX_HOME_VIDEOS) {
  const max = Math.min(Math.max(Number(limit) || MAX_HOME_VIDEOS, 0), MAX_HOME_VIDEOS);
  if (max === 0) return [];
  try {
    const rawText = fs.readFileSync(activeVideosPath, 'utf8');
    const parsed = JSON.parse(rawText);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set();
    const cleaned = [];
    for (const item of parsed) {
      const safe = sanitizeVideoEntry(item);
      if (!safe || seen.has(safe.id)) continue;
      seen.add(safe.id);
      cleaned.push(safe);
    }
    cleaned.sort((a, b) => b._ts - a._ts);
    return cleaned.slice(0, max).map(({ _ts, ...rest }) => rest);
  } catch (_) {
    return [];
  }
}

function buildVideoJsonLd(videos, canonicalUrl) {
  if (!Array.isArray(videos) || videos.length === 0) return [];
  return videos.map((v) => ({
    '@type': 'VideoObject',
    '@id': `${canonicalUrl}#video-${v.id}`,
    name: v.title,
    description: v.description || v.title,
    thumbnailUrl: v.thumbnailUrl,
    uploadDate: v.uploadDate,
    contentUrl: v.watchUrl,
  }));
}

module.exports = {
  MAX_HOME_VIDEOS,
  getHomeVideos,
  buildVideoJsonLd,
  getVideosFilePath,
  setVideosFilePathForTests,
};
