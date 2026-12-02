let GoogleGenerativeAI = null;
try {
  ({ GoogleGenerativeAI } = require('@google/generative-ai'));
} catch {
  GoogleGenerativeAI = null;
}
const config = require('../src/config/config');

const MODEL_NAME = process.env.GIMINI_MODEL || 'gemini-2.5-flash';

const DISTRACTION_KEYWORDS = [
  'prank',
  'roast',
  'drama',
  'gossip',
  'reaction meme',
  'tiktok dance',
  'unboxing',
  'haul',
  'vlog',
  'giveaway',
  'clickbait',
];

let cachedGenAI = null;
function getModel() {
  if (!config.apiKey || !GoogleGenerativeAI) return null;
  if (!cachedGenAI) {
    cachedGenAI = new GoogleGenerativeAI(config.apiKey);
  }
  return cachedGenAI.getGenerativeModel({ model: MODEL_NAME });
}

function safeParseJson(text) {
  if (!text) return null;
  const cleaned = text
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/(\{[\s\S]*\}|\[[\s\S]*\])/);
    if (!match) return null;
    try {
      return JSON.parse(match[1]);
    } catch {
      return null;
    }
  }
}

/**
 * Deterministic fallback filter when Gemini API key is missing or rate-limited.
 */
function heuristicEvaluate(video, targetNicheSlug) {
  const haystack = `${video.title || ''} ${video.description || ''}`.toLowerCase();
  const hit = DISTRACTION_KEYWORDS.find((kw) => haystack.includes(kw));
  if (hit) {
    return {
      isEducational: false,
      educationalScore: 3,
      assignedNiches: [targetNicheSlug],
      distractionReason: `Matched distraction filter keyword: "${hit}"`,
    };
  }
  return {
    isEducational: true,
    educationalScore: 8,
    assignedNiches: [targetNicheSlug],
    distractionReason: null,
  };
}

/**
 * Evaluate a batch of candidate videos using Gemini to strip non-educational distractions.
 * @param {Array} videos
 * @param {string} targetNicheSlug
 */
async function evaluateEducationalBatch(videos, targetNicheSlug) {
  if (!Array.isArray(videos) || videos.length === 0) return [];

  const model = getModel();
  if (!model) {
    return videos.map((v) => ({
      externalId: v.externalId,
      ...heuristicEvaluate(v, targetNicheSlug),
    }));
  }

  try {
    const compactItems = videos.map((v, idx) => ({
      idx,
      externalId: v.externalId,
      title: (v.title || '').slice(0, 140),
      creator: (v.creatorName || '').slice(0, 60),
      description: (v.description || '').slice(0, 240),
    }));

    const prompt = `You are a strict educational Distraction Shield for students.
Target study/earning niche: "${targetNicheSlug}".
Evaluate each short video below. Approve ONLY genuinely educational, skill-building, financial literacy, or study-value videos. Reject pure entertainment, drama, pranks, clickbait, or off-topic filler.

Return ONLY a JSON array (no markdown) with objects matching:
{ "idx": number, "isEducational": boolean, "educationalScore": number (0-10), "distractionReason": string|null }

Items:
${JSON.stringify(compactItems)}`;

    const result = await model.generateContent(prompt);
    const rawText = result?.response?.text?.();
    const parsed = safeParseJson(rawText);

    if (!Array.isArray(parsed)) {
      return videos.map((v) => ({
        externalId: v.externalId,
        ...heuristicEvaluate(v, targetNicheSlug),
      }));
    }

    const byIdx = new Map(parsed.map((item) => [item.idx, item]));
    return videos.map((v, idx) => {
      const judged = byIdx.get(idx);
      if (!judged || typeof judged.educationalScore !== 'number') {
        return { externalId: v.externalId, ...heuristicEvaluate(v, targetNicheSlug) };
      }
      const score = Math.max(0, Math.min(10, Number(judged.educationalScore)));
      return {
        externalId: v.externalId,
        isEducational: Boolean(judged.isEducational) && score >= 7,
        educationalScore: score,
        assignedNiches: [targetNicheSlug],
        distractionReason: judged.distractionReason || null,
      };
    });
  } catch (err) {
    console.warn('[GeminiReelFilter] Falling back to heuristic filter:', err.message);
    return videos.map((v) => ({
      externalId: v.externalId,
      ...heuristicEvaluate(v, targetNicheSlug),
    }));
  }
}

/**
 * Generate AI Study Companion notes & 1-question quiz for a StudyReel.
 */
async function generateStudyCompanion(reel) {
  const model = getModel();
  if (!model) {
    return {
      summary: `${reel.title} — focused micro-lesson by ${reel.creatorName}.`,
      keyTakeaways: [
        `Core concept from "${reel.title}"`,
        'Review this topic in your Study Hub notes for long-term retention.',
      ],
      quizQuestion: {
        question: `What is the main focus of "${reel.title}"?`,
        options: [
          reel.niches?.[0] ? `Applied ${reel.niches[0]} skill` : 'Core study concept',
          'Unrelated entertainment',
          'Random trivia',
          'None of the above',
        ],
        correctIndex: 0,
        explanation: 'This reel is curated for focused skill and concept mastery.',
      },
    };
  }

  const prompt = `Create concise student study notes for this educational short video.
Title: ${reel.title}
Creator: ${reel.creatorName}
Niches: ${(reel.niches || []).join(', ')}
Description: ${(reel.description || '').slice(0, 600)}

Return ONLY valid JSON (no markdown):
{
  "summary": "2-sentence clear summary of the concept",
  "keyTakeaways": ["bullet 1", "bullet 2", "bullet 3"],
  "quizQuestion": {
    "question": "1 practical concept-check MCQ question",
    "options": ["Option A", "Option B", "Option C", "Option D"],
    "correctIndex": 0,
    "explanation": "Short explanation of why the answer is correct"
  }
}`;

  const result = await model.generateContent(prompt);
  const parsed = safeParseJson(result?.response?.text?.());
  if (!parsed || !parsed.summary) {
    throw new Error('Could not generate structured study notes');
  }

  return {
    summary: String(parsed.summary).slice(0, 600),
    keyTakeaways: Array.isArray(parsed.keyTakeaways)
      ? parsed.keyTakeaways.slice(0, 5).map((t) => String(t))
      : [],
    quizQuestion: {
      question: String(parsed.quizQuestion?.question || ''),
      options: Array.isArray(parsed.quizQuestion?.options)
        ? parsed.quizQuestion.options.slice(0, 4).map((o) => String(o))
        : [],
      correctIndex: Number(parsed.quizQuestion?.correctIndex || 0),
      explanation: String(parsed.quizQuestion?.explanation || ''),
    },
  };
}

/**
 * Answer a student's follow-up question about a specific reel.
 */
async function answerReelQuestion(reel, userQuestion) {
  const model = getModel();
  if (!model) {
    return `Here is a quick tip on "${reel.title}": focus on breaking the core idea into one small daily practice step.`;
  }

  const prompt = `You are MasterAI Study Tutor helping a student understand an educational reel.
Reel Title: ${reel.title}
Creator: ${reel.creatorName}
Summary: ${reel.aiAnalysis?.summary || reel.description?.slice(0, 300) || ''}
Takeaways: ${(reel.aiAnalysis?.keyTakeaways || []).join(' | ')}

Student Question: ${userQuestion}

Give a clear, encouraging, accurate answer in under 120 words.`;

  const result = await model.generateContent(prompt);
  return result?.response?.text?.()?.trim() || 'Please try rephrasing your question.';
}

module.exports = {
  evaluateEducationalBatch,
  generateStudyCompanion,
  answerReelQuestion,
};
