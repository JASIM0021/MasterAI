const StudyNiche = require('../models/StudyNiche');
const StudyReel = require('../models/StudyReel');
const { evaluateEducationalBatch } = require('./geminiReelFilterService');

const RSS_HEADERS = {
  'User-Agent': 'MasterAI-StudyReels/1.0 (+https://masterai-api.todayintech.in)',
  Accept: 'application/atom+xml,application/xml,text/xml;q=0.9,*/*;q=0.8',
};

async function fetchXmlText(url) {
  const response = await fetch(url, {
    headers: RSS_HEADERS,
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  return response.text();
}

function decodeXmlEntities(str = '') {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .trim();
}

function extractTag(xml, tag) {
  const match = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
  return match ? decodeXmlEntities(match[1]) : '';
}

function extractAttr(xml, tag, attr) {
  const match = xml.match(new RegExp(`<${tag}[^>]*\\s${attr}=["']([^"']+)["'][^>]*\\/?>`, 'i'));
  return match ? decodeXmlEntities(match[1]) : '';
}

/**
 * Parse YouTube Atom XML feed (zero API quota).
 */
function parseYouTubeAtomFeed(xmlText, fallbackChannelId) {
  if (!xmlText || !xmlText.includes('<entry>')) return [];

  const channelTitle = extractTag(xmlText.split('<entry>')[0], 'title') || 'Educational Creator';
  const entryMatches = xmlText.match(/<entry>[\s\S]*?<\/entry>/gi) || [];

  return entryMatches
    .map((entry) => {
      const videoId = extractTag(entry, 'yt:videoId');
      if (!videoId) return null;

      const title = extractTag(entry, 'title') || 'Study Short';
      const alternateHref = extractAttr(entry, 'link', 'href');
      const authorBlock = extractTag(entry, 'author');
      const creatorName = extractTag(authorBlock, 'name') || channelTitle;
      const channelId = extractTag(entry, 'yt:channelId') || fallbackChannelId || '';
      const publishedRaw = extractTag(entry, 'published');
      const description = extractTag(entry, 'media:description') || '';
      const thumbnailUrl =
        extractAttr(entry, 'media:thumbnail', 'url') ||
        `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
      const viewsRaw = extractAttr(entry, 'media:statistics', 'views');

      const isExplicitShort =
        alternateHref.includes('/shorts/') ||
        /#shorts\b/i.test(title) ||
        /#shorts\b/i.test(description);

      return {
        externalId: videoId,
        platform: 'youtube',
        title: title.slice(0, 280),
        description: description.slice(0, 2000),
        creatorName,
        creatorHandle: `@${creatorName.replace(/\s+/g, '')}`,
        channelId,
        thumbnailUrl,
        embedUrl: `https://www.youtube.com/embed/${videoId}?playsinline=1&rel=0&modestbranding=1`,
        sourceUrl: isExplicitShort
          ? `https://www.youtube.com/shorts/${videoId}`
          : alternateHref || `https://www.youtube.com/watch?v=${videoId}`,
        durationSec: isExplicitShort ? 58 : 60,
        isExplicitShort,
        publishedAt: publishedRaw ? new Date(publishedRaw) : new Date(),
        views: Number(viewsRaw || 0),
      };
    })
    .filter(Boolean);
}

/**
 * Tier 1: Fetch zero-quota YouTube Shorts RSS (UUSH<channelBody>) with channel fallback.
 */
async function fetchChannelShortsRss(channelId) {
  if (!channelId || !channelId.startsWith('UC')) return [];

  const shortsPlaylistId = `UUSH${channelId.slice(2)}`;
  const shortsFeedUrl = `https://www.youtube.com/feeds/videos.xml?playlist_id=${shortsPlaylistId}`;

  try {
    const xml = await fetchXmlText(shortsFeedUrl);
    const parsed = parseYouTubeAtomFeed(xml, channelId);
    if (parsed.length > 0) return parsed;
  } catch {
    // Some channels have no UUSH playlist yet — fall back to standard channel Atom feed.
  }

  try {
    const channelFeedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`;
    const xml = await fetchXmlText(channelFeedUrl);
    const parsed = parseYouTubeAtomFeed(xml, channelId);
    // Keep only Shorts-tagged entries on non-UUSH fallback to avoid long lectures in Reels
    const shortsOnly = parsed.filter((item) => item.isExplicitShort);
    return shortsOnly.length > 0 ? shortsOnly : parsed.slice(0, 3);
  } catch (err) {
    console.warn(`[ReelIngestion] RSS failed for ${channelId}:`, err.message);
    return [];
  }
}

/**
 * Ingest fresh Tier 1 reels for a single StudyNiche.
 */
async function ingestNicheFromRss(niche, maxPerChannel = 8) {
  const channelIds = Array.isArray(niche.seedChannelIds) ? niche.seedChannelIds : [];
  if (channelIds.length === 0) return { fetched: 0, saved: 0, rejected: 0 };

  const rawLists = await Promise.all(channelIds.map((id) => fetchChannelShortsRss(id)));
  const dedupedMap = new Map();

  for (const list of rawLists) {
    for (const item of list.slice(0, maxPerChannel)) {
      if (!dedupedMap.has(item.externalId)) {
        dedupedMap.set(item.externalId, item);
      }
    }
  }

  const candidates = Array.from(dedupedMap.values());
  if (candidates.length === 0) return { fetched: 0, saved: 0, rejected: 0 };

  // Skip already stored externalIds to avoid redundant Gemini evaluations
  const existing = await StudyReel.find({
    platform: 'youtube',
    externalId: { $in: candidates.map((c) => c.externalId) },
  }).select('externalId niches');

  const existingSet = new Set();
  for (const doc of existing) {
    existingSet.add(doc.externalId);
    if (!doc.niches.includes(niche.slug)) {
      await StudyReel.updateOne(
        { _id: doc._id },
        { $addToSet: { niches: niche.slug } }
      );
    }
  }

  const fresh = candidates.filter((c) => !existingSet.has(c.externalId));
  if (fresh.length === 0) {
    return { fetched: candidates.length, saved: 0, rejected: 0 };
  }

  const evaluations = await evaluateEducationalBatch(fresh, niche.slug);
  const evalMap = new Map(evaluations.map((e) => [e.externalId, e]));

  let saved = 0;
  let rejected = 0;

  for (const item of fresh) {
    const verdict = evalMap.get(item.externalId) || {
      isEducational: true,
      educationalScore: 8,
      assignedNiches: [niche.slug],
      distractionReason: null,
    };

    const status = verdict.isEducational ? 'approved' : 'rejected';
    if (status === 'approved') saved += 1;
    else rejected += 1;

    await StudyReel.updateOne(
      { platform: item.platform, externalId: item.externalId },
      {
        $setOnInsert: {
          externalId: item.externalId,
          platform: item.platform,
          title: item.title,
          description: item.description,
          creatorName: item.creatorName,
          creatorHandle: item.creatorHandle,
          channelId: item.channelId,
          thumbnailUrl: item.thumbnailUrl,
          embedUrl: item.embedUrl,
          sourceUrl: item.sourceUrl,
          durationSec: item.durationSec,
          publishedAt: item.publishedAt,
          'metrics.views': item.views,
        },
        $addToSet: { niches: niche.slug },
        $set: {
          status,
          fetchedAt: new Date(),
          'aiAnalysis.isEducational': verdict.isEducational,
          'aiAnalysis.educationalScore': verdict.educationalScore,
          'aiAnalysis.distractionReason': verdict.distractionReason,
          'aiAnalysis.analyzedAt': new Date(),
        },
      },
      { upsert: true }
    );
  }

  return { fetched: candidates.length, saved, rejected };
}

/**
 * Refresh all active niches (used by cron & initial bootstrap).
 */
async function refreshAllNiches({ onlyIfLow = false, minInventory = 10 } = {}) {
  const niches = await StudyNiche.ensureSeeded();
  const summary = [];

  for (const niche of niches) {
    if (onlyIfLow) {
      const count = await StudyReel.countDocuments({
        status: 'approved',
        niches: niche.slug,
      });
      if (count >= minInventory) {
        summary.push({ niche: niche.slug, skipped: true, existing: count });
        continue;
      }
    }
    const res = await ingestNicheFromRss(niche);
    summary.push({ niche: niche.slug, ...res });
  }

  return summary;
}

/**
 * Extract YouTube videoId or Instagram shortcode from a curated URL.
 */
function parseCuratedReelUrl(url, platformHint) {
  const trimmed = (url || '').trim();
  if (!trimmed) throw new Error('Video URL is required');

  const ytMatch = trimmed.match(
    /(?:youtube\.com\/(?:shorts\/|watch\?v=|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i
  );
  if (ytMatch) {
    const id = ytMatch[1];
    return {
      platform: 'youtube',
      externalId: id,
      embedUrl: `https://www.youtube.com/embed/${id}?playsinline=1&rel=0&modestbranding=1`,
      sourceUrl: `https://www.youtube.com/shorts/${id}`,
      thumbnailUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    };
  }

  const igMatch = trimmed.match(/instagram\.com\/(?:reel|reels|p)\/([A-Za-z0-9_-]+)/i);
  if (igMatch) {
    const code = igMatch[1];
    return {
      platform: 'instagram',
      externalId: code,
      embedUrl: `https://www.instagram.com/reel/${code}/embed/captioned/`,
      sourceUrl: `https://www.instagram.com/reel/${code}/`,
      thumbnailUrl: '',
    };
  }

  if (platformHint === 'direct_mp4' || /\.mp4(\?|$)/i.test(trimmed)) {
    return {
      platform: 'direct_mp4',
      externalId: `mp4_${Buffer.from(trimmed).toString('base64').slice(0, 24)}`,
      videoUrl: trimmed,
      sourceUrl: trimmed,
      thumbnailUrl: '',
    };
  }

  throw new Error('Unsupported URL. Provide a YouTube Shorts, Instagram Reel, or direct .mp4 URL.');
}

async function ingestCuratedReel({
  url,
  platform,
  title,
  description = '',
  creatorName = 'Curated Mentor',
  niches = [],
  thumbnailUrl = '',
}) {
  const parsed = parseCuratedReelUrl(url, platform);
  if (!Array.isArray(niches) || niches.length === 0) {
    throw new Error('At least one niche slug is required');
  }

  const reel = await StudyReel.findOneAndUpdate(
    { platform: parsed.platform, externalId: parsed.externalId },
    {
      $set: {
        title: title || 'Curated Study Reel',
        description,
        creatorName,
        creatorHandle: `@${creatorName.replace(/\s+/g, '')}`,
        thumbnailUrl: thumbnailUrl || parsed.thumbnailUrl,
        videoUrl: parsed.videoUrl || '',
        embedUrl: parsed.embedUrl || '',
        sourceUrl: parsed.sourceUrl || url,
        status: 'approved',
        fetchedAt: new Date(),
        'aiAnalysis.isEducational': true,
        'aiAnalysis.educationalScore': 9,
      },
      $addToSet: { niches: { $each: niches } },
    },
    { upsert: true, new: true }
  );

  return reel;
}

module.exports = {
  parseYouTubeAtomFeed,
  fetchChannelShortsRss,
  ingestNicheFromRss,
  refreshAllNiches,
  ingestCuratedReel,
  parseCuratedReelUrl,
};
