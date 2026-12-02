const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const StudyNiche = require('../models/StudyNiche');
const StudyReel = require('../models/StudyReel');
const UserStudyProfile = require('../models/UserStudyProfile');
const User = require('../models/User');
const Credit = require('../models/Credit');
const { verifyToken } = require('./auth');
const {
  ingestNicheFromRss,
  ingestCuratedReel,
} = require('../services/reelIngestionService');
const {
  generateStudyCompanion,
  answerReelQuestion,
} = require('../services/geminiReelFilterService');

const router = express.Router();

const DAILY_FREE_AI_COMPANIONS = 3;
const DAILY_STUDY_MILESTONE_SECONDS = 180; // 3 minutes of active study watch time
const DAILY_STUDY_MILESTONE_CREDITS = 3;

function getUtcDateKey(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

function getYesterdayUtcKey() {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - 1);
  return getUtcDateKey(d);
}

async function optionalAuth(req, _res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.substring(7);
      const decoded = jwt.verify(token, process.env.JWT_SECRET || 'your-secret-key');
      const user = await User.findById(decoded.userId);
      if (user) req.user = user;
    }
  } catch {
    // Guest access allowed for public feed/niches
  }
  next();
}

const requireAdmin = (req, res, next) => {
  if (!req.user || (req.user.role !== 'admin' && req.user.subscription?.plan !== 'admin')) {
    return res.status(403).json({ success: false, message: 'Admin access required' });
  }
  next();
};

/**
 * GET /api/reels/niches
 * Returns all active educational & earning niches (seeds defaults on first call).
 */
router.get('/niches', async (_req, res) => {
  try {
    const niches = await StudyNiche.ensureSeeded();
    res.json({
      success: true,
      niches,
    });
  } catch (error) {
    console.error('Get niches error:', error);
    res.status(500).json({ success: false, message: 'Failed to load study niches' });
  }
});

/**
 * GET /api/reels/feed
 * Fetch distraction-filtered Study Reels for chosen niches.
 */
router.get('/feed', optionalAuth, async (req, res) => {
  try {
    const nichesParam = String(req.query.niches || '').trim();
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 10, 1), 25);
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const excludeParam = String(req.query.excludeIds || '').trim();

    const allNiches = await StudyNiche.ensureSeeded();
    const validSlugs = new Set(allNiches.map((n) => n.slug));

    let requestedNiches = nichesParam
      ? nichesParam
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter((s) => validSlugs.has(s))
      : [];

    if (requestedNiches.length === 0 && req.user) {
      const profile = await UserStudyProfile.findOne({ userId: req.user._id });
      if (profile?.selectedNiches?.length) {
        requestedNiches = profile.selectedNiches;
      }
    }

    if (requestedNiches.length === 0) {
      requestedNiches = allNiches.slice(0, 3).map((n) => n.slug);
    }

    // On-demand Tier 1 zero-quota RSS bootstrap if any requested niche is low on inventory
    for (const slug of requestedNiches) {
      const existingCount = await StudyReel.countDocuments({
        status: 'approved',
        niches: slug,
      });
      if (existingCount < 6) {
        const nicheDoc = allNiches.find((n) => n.slug === slug);
        if (nicheDoc) {
          await ingestNicheFromRss(nicheDoc, 8).catch((err) =>
            console.warn(`[ReelsFeed] On-demand RSS ingest error (${slug}):`, err.message)
          );
        }
      }
    }

    const excludeObjectIds = excludeParam
      ? excludeParam
          .split(',')
          .map((id) => id.trim())
          .filter((id) => mongoose.Types.ObjectId.isValid(id))
          .map((id) => new mongoose.Types.ObjectId(id))
      : [];

    const query = {
      status: 'approved',
      niches: { $in: requestedNiches },
      'aiAnalysis.educationalScore': { $gte: 7 },
    };

    if (excludeObjectIds.length > 0) {
      query._id = { $nin: excludeObjectIds };
    }

    const skip = excludeObjectIds.length > 0 ? 0 : (page - 1) * limit;
    const reels = await StudyReel.find(query)
      .sort({ publishedAt: -1, 'aiAnalysis.educationalScore': -1 })
      .skip(skip)
      .limit(limit + 1)
      .lean();

    const hasMore = reels.length > limit;
    const sliced = hasMore ? reels.slice(0, limit) : reels;

    let likedSet = new Set();
    let savedMap = new Map();
    if (req.user) {
      const profile = await UserStudyProfile.findOne({ userId: req.user._id }).lean();
      if (profile) {
        likedSet = new Set((profile.likedReelIds || []).map((id) => String(id)));
        savedMap = new Map(
          (profile.savedReels || []).map((s) => [String(s.reelId), s.personalNote || ''])
        );
      }
    }

    const items = sliced.map((r) => ({
      ...r,
      likedByMe: likedSet.has(String(r._id)),
      savedByMe: savedMap.has(String(r._id)),
      personalNote: savedMap.get(String(r._id)) || '',
    }));

    res.json({
      success: true,
      niches: requestedNiches,
      page,
      hasMore,
      reels: items,
    });
  } catch (error) {
    console.error('Get reels feed error:', error);
    res.status(500).json({ success: false, message: 'Failed to load study reels feed' });
  }
});

/**
 * POST /api/reels/preferences
 * Persist selected niches, daily study goal, and Distraction Shield toggle.
 */
router.post('/preferences', verifyToken, async (req, res) => {
  try {
    const { selectedNiches, dailyGoalMinutes, distractionShieldEnabled } = req.body;
    const profile = await UserStudyProfile.findOrCreateForUser(req.user._id);

    if (Array.isArray(selectedNiches) && selectedNiches.length > 0) {
      profile.selectedNiches = selectedNiches.map((s) => String(s).trim().toLowerCase());
    }
    if (typeof dailyGoalMinutes === 'number' && dailyGoalMinutes >= 5 && dailyGoalMinutes <= 240) {
      profile.dailyGoalMinutes = dailyGoalMinutes;
    }
    if (typeof distractionShieldEnabled === 'boolean') {
      profile.distractionShieldEnabled = distractionShieldEnabled;
    }

    await profile.save();
    res.json({ success: true, profile });
  } catch (error) {
    console.error('Save study preferences error:', error);
    res.status(500).json({ success: false, message: 'Failed to save preferences' });
  }
});

/**
 * GET /api/reels/profile
 * Get student's study streak, watch time, XP, credits & saved reels.
 */
router.get('/profile', verifyToken, async (req, res) => {
  try {
    const profile = await UserStudyProfile.findOrCreateForUser(req.user._id);
    const todayKey = getUtcDateKey();

    if (profile.todayWatchDate !== todayKey) {
      profile.todayWatchDate = todayKey;
      profile.todayWatchSeconds = 0;
      await profile.save();
    }

    await profile.populate({
      path: 'savedReels.reelId',
      model: 'StudyReel',
    });

    const credits = await Credit.findOrCreateForUser(req.user._id);

    res.json({
      success: true,
      profile: {
        selectedNiches: profile.selectedNiches,
        dailyGoalMinutes: profile.dailyGoalMinutes,
        distractionShieldEnabled: profile.distractionShieldEnabled,
        currentStreakDays: profile.currentStreakDays,
        longestStreakDays: profile.longestStreakDays,
        todayWatchSeconds: profile.todayWatchSeconds,
        totalWatchSeconds: profile.totalWatchSeconds,
        totalReelsWatched: profile.totalReelsWatched,
        xpPoints: profile.xpPoints,
        creditBalance: credits.globalCredits?.balance || 0,
        savedReels: (profile.savedReels || [])
          .filter((item) => item.reelId)
          .sort((a, b) => new Date(b.savedAt) - new Date(a.savedAt)),
      },
    });
  } catch (error) {
    console.error('Get study profile error:', error);
    res.status(500).json({ success: false, message: 'Failed to load study profile' });
  }
});

/**
 * POST /api/reels/:id/interact
 * Record like, save/note, unsave, watch heartbeat, or quiz completion.
 */
router.post('/:id/interact', verifyToken, async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid reel ID' });
    }

    const { action, watchedSeconds = 0, personalNote } = req.body;
    const reel = await StudyReel.findById(id);
    if (!reel) {
      return res.status(404).json({ success: false, message: 'Reel not found' });
    }

    const profile = await UserStudyProfile.findOrCreateForUser(req.user._id);
    const todayKey = getUtcDateKey();
    const yesterdayKey = getYesterdayUtcKey();
    let creditsAwarded = 0;
    let xpAwarded = 0;

    if (profile.todayWatchDate !== todayKey) {
      profile.todayWatchDate = todayKey;
      profile.todayWatchSeconds = 0;
    }

    if (action === 'like') {
      const idx = profile.likedReelIds.findIndex((rId) => String(rId) === id);
      if (idx === -1) {
        profile.likedReelIds.push(reel._id);
        reel.metrics.likes = (reel.metrics.likes || 0) + 1;
      } else {
        profile.likedReelIds.splice(idx, 1);
        reel.metrics.likes = Math.max(0, (reel.metrics.likes || 0) - 1);
      }
      await reel.save();
    } else if (action === 'save') {
      const existing = profile.savedReels.find((s) => String(s.reelId) === id);
      if (existing) {
        if (typeof personalNote === 'string') {
          existing.personalNote = personalNote.slice(0, 1500);
        }
        existing.savedAt = new Date();
      } else {
        profile.savedReels.push({
          reelId: reel._id,
          personalNote: typeof personalNote === 'string' ? personalNote.slice(0, 1500) : '',
          savedAt: new Date(),
        });
        reel.metrics.saves = (reel.metrics.saves || 0) + 1;
        await reel.save();
      }
    } else if (action === 'unsave') {
      const before = profile.savedReels.length;
      profile.savedReels = profile.savedReels.filter((s) => String(s.reelId) !== id);
      if (profile.savedReels.length < before) {
        reel.metrics.saves = Math.max(0, (reel.metrics.saves || 0) - 1);
        await reel.save();
      }
    } else if (action === 'watch') {
      const safeSeconds = Math.min(Math.max(Number(watchedSeconds) || 0, 1), 180);
      profile.todayWatchSeconds += safeSeconds;
      profile.totalWatchSeconds += safeSeconds;
      profile.totalReelsWatched += 1;

      if (profile.lastStudyDate !== todayKey) {
        profile.currentStreakDays =
          profile.lastStudyDate === yesterdayKey ? profile.currentStreakDays + 1 : 1;
        profile.longestStreakDays = Math.max(
          profile.longestStreakDays,
          profile.currentStreakDays
        );
        profile.lastStudyDate = todayKey;
      }

      if (safeSeconds >= 8) {
        xpAwarded = 10;
        profile.xpPoints += xpAwarded;
      }

      profile.watchedHistory.push({
        reelId: reel._id,
        watchedSeconds: safeSeconds,
        watchedAt: new Date(),
      });
      if (profile.watchedHistory.length > 200) {
        profile.watchedHistory = profile.watchedHistory.slice(-200);
      }

      // Daily milestone watch-time credit reward (1x per UTC day)
      if (
        profile.todayWatchSeconds >= DAILY_STUDY_MILESTONE_SECONDS &&
        profile.lastWatchCreditRewardDate !== todayKey
      ) {
        const credit = await Credit.findOrCreateForUser(req.user._id);
        credit.globalCredits.balance += DAILY_STUDY_MILESTONE_CREDITS;
        await credit.save();
        profile.lastWatchCreditRewardDate = todayKey;
        creditsAwarded = DAILY_STUDY_MILESTONE_CREDITS;
      }
    } else if (action === 'quiz_correct') {
      xpAwarded = 20;
      profile.xpPoints += xpAwarded;
    }

    await profile.save();

    res.json({
      success: true,
      likedByMe: profile.likedReelIds.some((rId) => String(rId) === id),
      savedByMe: profile.savedReels.some((s) => String(s.reelId) === id),
      currentStreakDays: profile.currentStreakDays,
      todayWatchSeconds: profile.todayWatchSeconds,
      xpPoints: profile.xpPoints,
      xpAwarded,
      creditsAwarded,
    });
  } catch (error) {
    console.error('Reel interaction error:', error);
    res.status(500).json({ success: false, message: 'Failed to record interaction' });
  }
});

/**
 * POST /api/reels/:id/ai-companion
 * Generate Study Summary/Takeaways/Quiz or answer a student question on a reel.
 */
router.post('/:id/ai-companion', verifyToken, async (req, res) => {
  try {
    const { id } = req.params;
    const { question } = req.body || {};

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid reel ID' });
    }

    const reel = await StudyReel.findById(id);
    if (!reel) {
      return res.status(404).json({ success: false, message: 'Reel not found' });
    }

    const profile = await UserStudyProfile.findOrCreateForUser(req.user._id);
    const todayKey = getUtcDateKey();
    if (profile.dailyCompanionFreeCount?.date !== todayKey) {
      profile.dailyCompanionFreeCount = { date: todayKey, count: 0 };
    }

    const hasCachedNotes = Boolean(reel.aiAnalysis?.summary);
    const needsCreditCharge =
      Boolean(question) || !hasCachedNotes;

    if (needsCreditCharge && profile.dailyCompanionFreeCount.count >= DAILY_FREE_AI_COMPANIONS) {
      const credit = await Credit.findOrCreateForUser(req.user._id);
      const cost = 1;
      if ((credit.globalCredits?.balance || 0) < cost) {
        return res.status(402).json({
          success: false,
          errorCode: 'INSUFFICIENT_CREDITS',
          message: 'Daily free AI Study Notes used. Watch a short rewarded ad to earn +5 credits!',
          creditsNeeded: cost,
          creditsAvailable: credit.globalCredits?.balance || 0,
        });
      }
      credit.globalCredits.balance -= cost;
      credit.globalCredits.totalUsed = (credit.globalCredits.totalUsed || 0) + cost;
      await credit.save();
    }

    if (needsCreditCharge) {
      profile.dailyCompanionFreeCount.count += 1;
      await profile.save();
    }

    if (!hasCachedNotes) {
      const notes = await generateStudyCompanion(reel);
      reel.aiAnalysis.summary = notes.summary;
      reel.aiAnalysis.keyTakeaways = notes.keyTakeaways;
      reel.aiAnalysis.quizQuestion = notes.quizQuestion;
      reel.aiAnalysis.analyzedAt = new Date();
      await reel.save();
    }

    let answer = null;
    if (question && String(question).trim()) {
      answer = await answerReelQuestion(reel, String(question).trim());
    }

    res.json({
      success: true,
      companion: {
        summary: reel.aiAnalysis.summary,
        keyTakeaways: reel.aiAnalysis.keyTakeaways,
        quizQuestion: reel.aiAnalysis.quizQuestion,
        answer,
        freeRemainingToday: Math.max(
          0,
          DAILY_FREE_AI_COMPANIONS - profile.dailyCompanionFreeCount.count
        ),
      },
    });
  } catch (error) {
    console.error('AI Study Companion error:', error);
    res.status(500).json({ success: false, message: 'Failed to generate AI study notes' });
  }
});

/**
 * POST /api/reels/curated (Admin)
 * Add curated Instagram Reel embeds, YouTube Shorts, or direct Cloudinary MP4s.
 */
router.post('/curated', verifyToken, requireAdmin, async (req, res) => {
  try {
    const reel = await ingestCuratedReel(req.body || {});
    res.status(201).json({ success: true, reel });
  } catch (error) {
    res.status(400).json({ success: false, message: error.message });
  }
});

/**
 * POST /api/reels/refresh (Admin)
 * Manually trigger Tier 1 RSS refresh across niches.
 */
router.post('/refresh', verifyToken, requireAdmin, async (_req, res) => {
  try {
    const { refreshAllNiches } = require('../services/reelIngestionService');
    const summary = await refreshAllNiches({ onlyIfLow: false });
    res.json({ success: true, summary });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;
