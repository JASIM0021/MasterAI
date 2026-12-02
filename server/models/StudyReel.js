const mongoose = require('mongoose');

const studyReelSchema = new mongoose.Schema(
  {
    externalId: {
      type: String,
      required: true,
      trim: true,
    },
    platform: {
      type: String,
      enum: ['youtube', 'instagram', 'direct_mp4', 'ted_rss'],
      required: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 300,
    },
    description: {
      type: String,
      default: '',
      maxlength: 2500,
    },
    creatorName: {
      type: String,
      default: 'Educational Creator',
      trim: true,
    },
    creatorHandle: {
      type: String,
      default: '',
      trim: true,
    },
    channelId: {
      type: String,
      default: '',
      trim: true,
    },
    thumbnailUrl: {
      type: String,
      default: '',
    },
    videoUrl: {
      type: String,
      default: '',
    },
    embedUrl: {
      type: String,
      default: '',
    },
    sourceUrl: {
      type: String,
      default: '',
    },
    durationSec: {
      type: Number,
      default: 60,
    },
    niches: {
      type: [String],
      required: true,
      index: true,
    },
    tags: {
      type: [String],
      default: [],
    },
    aiAnalysis: {
      isEducational: {
        type: Boolean,
        default: true,
      },
      educationalScore: {
        type: Number,
        default: 8,
        min: 0,
        max: 10,
      },
      distractionReason: {
        type: String,
        default: null,
      },
      summary: {
        type: String,
        default: '',
      },
      keyTakeaways: {
        type: [String],
        default: [],
      },
      quizQuestion: {
        question: { type: String, default: '' },
        options: { type: [String], default: [] },
        correctIndex: { type: Number, default: 0 },
        explanation: { type: String, default: '' },
      },
      analyzedAt: {
        type: Date,
        default: null,
      },
    },
    metrics: {
      views: { type: Number, default: 0 },
      likes: { type: Number, default: 0 },
      saves: { type: Number, default: 0 },
      avgWatchSec: { type: Number, default: 0 },
    },
    status: {
      type: String,
      enum: ['approved', 'rejected', 'pending_review'],
      default: 'approved',
    },
    publishedAt: {
      type: Date,
      default: Date.now,
    },
    fetchedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true }
);

studyReelSchema.index({ platform: 1, externalId: 1 }, { unique: true });
studyReelSchema.index({
  status: 1,
  niches: 1,
  'aiAnalysis.educationalScore': -1,
  publishedAt: -1,
});

module.exports = mongoose.models.StudyReel || mongoose.model('StudyReel', studyReelSchema);
