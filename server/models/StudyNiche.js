const mongoose = require('mongoose');

const studyNicheSchema = new mongoose.Schema(
  {
    slug: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    category: {
      type: String,
      enum: ['education', 'earning', 'skill'],
      required: true,
    },
    icon: {
      type: String,
      default: 'school-outline',
    },
    accentColor: {
      type: String,
      default: '#6366F1',
    },
    description: {
      type: String,
      required: true,
    },
    // Verified YouTube Channel IDs for zero-quota UUSH Shorts RSS ingestion
    seedChannelIds: {
      type: [String],
      default: [],
    },
    // Optional search queries for Tier 2/3 discovery
    searchQueries: {
      type: [String],
      default: [],
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    sortOrder: {
      type: Number,
      default: 0,
    },
  },
  { timestamps: true }
);

studyNicheSchema.index({ isActive: 1, sortOrder: 1 });

const DEFAULT_NICHES = [
  {
    slug: 'ai-coding',
    title: 'AI & Coding',
    category: 'skill',
    icon: 'code-tags',
    accentColor: '#6366F1',
    description: 'Programming tips, AI tools, system design & dev workflows',
    seedChannelIds: [
      'UCsBjURrPoezykLs9EqgamOA', // Fireship
      'UC8butISFwT-Wl7EV0hUK0BQ', // freeCodeCamp
      'UC29ju8bIPH5as8OGnQzwJyA', // Traversy Media
    ],
    searchQueries: ['coding shorts tutorial', 'ai tools developers shorts'],
    sortOrder: 1,
  },
  {
    slug: 'science-math',
    title: 'Science & Math',
    category: 'education',
    icon: 'atom',
    accentColor: '#0EA5E9',
    description: 'Visual math, physics concepts & scientific breakthroughs',
    seedChannelIds: [
      'UCYO_jab_esuFRV4b17AJtAw', // 3Blue1Brown
      'UCHnyfMqiRRG1u-2MsSQLbXA', // Veritasium
      'UCsXVk37bltHxD1rDPwtNM8Q', // Kurzgesagt
    ],
    searchQueries: ['math trick visual shorts', 'physics science explained shorts'],
    sortOrder: 2,
  },
  {
    slug: 'competitive-exams',
    title: 'Exams & GK',
    category: 'education',
    icon: 'school',
    accentColor: '#8B5CF6',
    description: 'History, general knowledge, quick revision & concept clarity',
    seedChannelIds: [
      'UCsooa4yRKGN_zEE8iknghZA', // TED-Ed
      'UC4a-Gbdw7vOaccHmFo40b9g', // Khan Academy
      'UCX6b17PVsYBQ0ip5gyeme-Q', // CrashCourse
    ],
    searchQueries: ['ted ed educational shorts', 'general knowledge facts shorts'],
    sortOrder: 3,
  },
  {
    slug: 'english-communication',
    title: 'English & Speaking',
    category: 'skill',
    icon: 'translate',
    accentColor: '#14B8A6',
    description: 'Vocabulary, pronunciation, fluency & interview communication',
    seedChannelIds: [
      'UCz4tgANd4yy8Oe0iXCdSWfA', // English with Lucy
      'UCsooa4yRKGN_zEE8iknghZA', // TED-Ed
    ],
    searchQueries: ['english vocabulary speaking shorts', 'communication skills shorts'],
    sortOrder: 4,
  },
  {
    slug: 'finance-investing',
    title: 'Finance & Investing',
    category: 'earning',
    icon: 'chart-line',
    accentColor: '#10B981',
    description: 'Money management, investing basics, economics & wealth habits',
    seedChannelIds: [
      'UCASM0cgfkJxQ1ICmRilfHLw', // Patrick Boyle
      'UCoOae5nYA7VqaXzerajD0lg', // Ali Abdaal
    ],
    searchQueries: ['personal finance investing students shorts', 'economics explained shorts'],
    sortOrder: 5,
  },
  {
    slug: 'freelancing-earning',
    title: 'Freelancing & Income',
    category: 'earning',
    icon: 'cash-multiple',
    accentColor: '#F59E0B',
    description: 'Digital skills, side income, creator monetization & client growth',
    seedChannelIds: [
      'UCdOPzgbosSnbfwd9-iXP2NA', // Vanessa Lau
      'UCoOae5nYA7VqaXzerajD0lg', // Ali Abdaal
    ],
    searchQueries: ['freelancing skills earn online shorts', 'creator business tips shorts'],
    sortOrder: 6,
  },
  {
    slug: 'startups-business',
    title: 'Startups & Business',
    category: 'earning',
    icon: 'rocket-launch',
    accentColor: '#EC4899',
    description: 'Entrepreneurship, marketing, sales & building real products',
    seedChannelIds: [
      'UCUyDOdBWhC1MCxEjC46d-zw', // Alex Hormozi
      'UCctXZhXmG-kf3tlIXgVZUlw', // GaryVee
    ],
    searchQueries: ['startup business lessons shorts', 'marketing strategy shorts'],
    sortOrder: 7,
  },
  {
    slug: 'study-hacks',
    title: 'Focus & Study Hacks',
    category: 'education',
    icon: 'brain',
    accentColor: '#F97316',
    description: 'Memory techniques, exam focus, deep work & habit building',
    seedChannelIds: [
      'UCoOae5nYA7VqaXzerajD0lg', // Ali Abdaal
      'UCX6b17PVsYBQ0ip5gyeme-Q', // CrashCourse
    ],
    searchQueries: ['study tips memory techniques shorts', 'productivity focus students shorts'],
    sortOrder: 8,
  },
];

studyNicheSchema.statics.ensureSeeded = async function () {
  const existingCount = await this.countDocuments();
  if (existingCount > 0) {
    return this.find({ isActive: true }).sort({ sortOrder: 1 });
  }
  await this.insertMany(DEFAULT_NICHES, { ordered: false }).catch(() => {});
  return this.find({ isActive: true }).sort({ sortOrder: 1 });
};

module.exports = mongoose.models.StudyNiche || mongoose.model('StudyNiche', studyNicheSchema);
module.exports.DEFAULT_NICHES = DEFAULT_NICHES;
