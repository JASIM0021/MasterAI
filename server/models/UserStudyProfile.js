const mongoose = require('mongoose');

const savedReelSchema = new mongoose.Schema(
  {
    reelId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'StudyReel',
      required: true,
    },
    personalNote: {
      type: String,
      default: '',
      maxlength: 1500,
    },
    savedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const watchedHistorySchema = new mongoose.Schema(
  {
    reelId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'StudyReel',
      required: true,
    },
    watchedSeconds: {
      type: Number,
      default: 0,
    },
    watchedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false }
);

const userStudyProfileSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
    },
    selectedNiches: {
      type: [String],
      default: [],
    },
    dailyGoalMinutes: {
      type: Number,
      default: 20,
      min: 5,
      max: 240,
    },
    distractionShieldEnabled: {
      type: Boolean,
      default: true,
    },
    currentStreakDays: {
      type: Number,
      default: 0,
    },
    longestStreakDays: {
      type: Number,
      default: 0,
    },
    lastStudyDate: {
      type: String, // YYYY-MM-DD (UTC)
      default: null,
    },
    todayWatchDate: {
      type: String, // YYYY-MM-DD (UTC)
      default: null,
    },
    todayWatchSeconds: {
      type: Number,
      default: 0,
    },
    totalWatchSeconds: {
      type: Number,
      default: 0,
    },
    totalReelsWatched: {
      type: Number,
      default: 0,
    },
    xpPoints: {
      type: Number,
      default: 0,
    },
    lastWatchCreditRewardDate: {
      type: String,
      default: null,
    },
    dailyCompanionFreeCount: {
      date: { type: String, default: null },
      count: { type: Number, default: 0 },
    },
    likedReelIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'StudyReel' }],
      default: [],
    },
    savedReels: {
      type: [savedReelSchema],
      default: [],
    },
    watchedHistory: {
      type: [watchedHistorySchema],
      default: [],
    },
  },
  { timestamps: true }
);

userStudyProfileSchema.statics.findOrCreateForUser = async function (userId) {
  let profile = await this.findOne({ userId });
  if (!profile) {
    profile = await this.create({ userId });
  }
  return profile;
};

module.exports =
  mongoose.models.UserStudyProfile ||
  mongoose.model('UserStudyProfile', userStudyProfileSchema);
