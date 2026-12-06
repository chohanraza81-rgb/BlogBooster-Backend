// ══════════════════════════════════════════════════════════════
// Gemini + Imagen Service
// All AI prompts live here (NEVER in frontend).
// - Flash for bulk, Pro for analysis (hybrid routing)
// - Imagen 3 for Pinterest images
// ══════════════════════════════════════════════════════════════
const { GoogleGenerativeAI } = require('@google/generative-ai');
const axios = require('axios');
const { MODEL_ROUTING, COST_PER_CALL, PINTEREST } = require('../config/constants');

if (!process.env.GEMINI_API_KEY) throw new Error('Missing GEMINI_API_KEY');

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

const MODELS = {
  flash: process.env.GEMINI_MODEL_FLASH || 'gemini-2.5-flash',
  pro:   process.env.GEMINI_MODEL_PRO   || 'gemini-2.5-pro',
};

// ─── Model & cost selection ────────────────────────────────
function pickModel(toolName) {
  return MODEL_ROUTING[toolName] || 'flash';
}

function estimateCost(toolName) {
  const tier = pickModel(toolName);
  return COST_PER_CALL[toolName]?.[tier] ?? 0.002;
}

// ─── Text generation (JSON) ─────────────────────────────────
async function generateJSON(prompt, toolName, { temperature = 0.5 } = {}) {
  const tier = pickModel(toolName);
  const model = genAI.getGenerativeModel({
    model: MODELS[tier],
    generationConfig: { temperature, responseMimeType: 'application/json' },
  });
  const result = await model.generateContent(prompt);
  const raw = result.response.text();
  try {
    return JSON.parse(raw);
  } catch {
    const m = raw.match(/[\[{][\s\S]*[\]}]/);
    if (m) return JSON.parse(m[0]);
    throw new Error('Gemini returned invalid JSON');
  }
}

// ─── Text generation (plain) ────────────────────────────────
async function generateText(prompt, toolName, { temperature = 0.7 } = {}) {
  const tier = pickModel(toolName);
  const model = genAI.getGenerativeModel({
    model: MODELS[tier],
    generationConfig: { temperature, responseMimeType: 'text/plain' },
  });
  const result = await model.generateContent(prompt);
  return result.response.text();
}

// ─── Image generation (Imagen 3) ────────────────────────────
/**
 * Generate images via Google Imagen 3 REST API.
 * Returns array of { prompt, base64, mimeType, error? }.
 *
 * @param {string[]} prompts - List of visual prompts
 * @param {object} opts      - { model, aspectRatio, sampleCount }
 */
async function generateImages(prompts, {
  model = PINTEREST.IMAGE_MODEL,
  aspectRatio = PINTEREST.IMAGE_ASPECT_RATIO,
  sampleCount = 1,
} = {}) {
  if (!Array.isArray(prompts) || prompts.length === 0) {
    throw new Error('prompts array required');
  }

  const results = [];

  for (const prompt of prompts) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:predict?key=${process.env.GEMINI_API_KEY}`;
      const { data } = await axios.post(
        url,
        {
          instances: [{ prompt }],
          parameters: {
            sampleCount,
            aspectRatio,
            personGeneration: 'allow_adult',
          },
        },
        { timeout: 120000 }
      );

      const predictions = data?.predictions || [];
      if (predictions.length === 0) {
        results.push({ prompt, base64: null, error: 'No image returned' });
        continue;
      }

      results.push({
        prompt,
        base64: predictions[0].bytesBase64Encoded,
        mimeType: predictions[0].mimeType || 'image/png',
      });
    } catch (err) {
      console.error('[imagen] failed:', err.response?.data || err.message);
      results.push({ prompt, base64: null, error: err.message });
    }
  }

  return results;
}

// ─── Sanitize untrusted user input ──────────────────────────
function sanitize(text, maxLen = 2000) {
  if (!text) return '';
  return String(text)
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/```/g, "'''")
    .slice(0, maxLen)
    .trim();
}

// ══════════════════════════════════════════════════════════════
// PROMPT TEMPLATES — all prompts live here, NEVER in frontend
// ══════════════════════════════════════════════════════════════
const GUARD = `You are BlogBooster, a senior SEO consultant for beginner bloggers.
Return ONLY the requested JSON/text. No markdown fences, no commentary.`;

const PROMPTS = {
  write_article: ({ title, keyword, secondaries, tone, words }) => `${GUARD}
Write a complete, publish-ready SEO article.
Title: ${title}
Main keyword: ${keyword}
Secondary: ${secondaries.join(', ')}
Tone: ${tone} | Length: ${words} words
Structure: meta title (≤60), meta desc (≤155), H1, answer-first intro (2-3 sentences), TOC, 4-6 H2 sections with H3s + comparison table, FAQ (5 Q&A), conclusion with CTA.
Return JSON: { metaTitle, metaDescription, content }`,

  humanize: ({ content }) => `${GUARD}
Rewrite this article to sound fully human-written:
- add contractions, break long sentences, vary rhythm
- add 1-2 short personal anecdotes
- remove "Furthermore/Moreover/In conclusion"
- keep facts, headings, keywords, length (±10%)
Return JSON: { content, aiScore (0-100 AI-likeness), humanScore (0-100) }

ARTICLE:
${content}`,

  competitor_spy: ({ competitorUrl, data }) => `${GUARD}
Analyze competitor, return actionable insights for a beginner blogger.
Competitor: ${competitorUrl}
Data: ${JSON.stringify(data).slice(0, 8000)}
Return JSON: {
  summary,
  stealKeywords: [{keyword, reason}] x5,
  contentGaps: [question] x5,
  weakPages: [{url, weakness}] x5,
  monetizationGaps: [observation] x3,
  aiVisibilityGaps: [observation] x3,
  youVsThem: { metric: {you, them} }
}`,

  adsense_scan: ({ url, checks }) => `${GUARD}
Provide concrete fixes for failing AdSense checks.
URL: ${url}
Checks: ${JSON.stringify(checks).slice(0, 4000)}
Return JSON: { score, fixes: [{checkKey, title, fixSummary, codeOrText}] }`,

  roadmap: ({ niche, country }) => `${GUARD}
Create a 6-month earning roadmap for a new ${niche} blog in ${country}.
Return JSON: { months: [{ month, theme, tasks: [{taskKey, title, description}] x4-6 }] }
Month 1-2: content + technical. Month 3-4: AdSense + email. Month 5-6: monetize + optimize.`,

  repurpose_ideas: ({ articleTitle, niche }) => `${GUARD}
For "${articleTitle}" (niche: ${niche}) generate repurposing ideas.
Return JSON: { pinterest:[5], twitter:[5], newsletter:[3], video:[3], leadMagnet:{title,description} }`,

  monetization_plan: ({ traffic, niche, country }) => `${GUARD}
Suggest monetization plan for ${traffic} pageviews/month, niche ${niche}, ${country}.
Return JSON: { level, primaryMethods:[{method, why, steps:[3-5]}], timelineWeeks, expectedMonthlyUSD }`,

  chat_mentor: ({ question, context }) => `${GUARD}
You are a personal blog-growth mentor. Answer in 4-6 sentences, actionable.
Context: ${JSON.stringify(context).slice(0, 3000)}
Question: ${question}`,

  find_keywords: ({ seed, country }) => `${GUARD}
Given seed "${seed}" (${country}), suggest 10 realistic long-tail keyword opportunities
for a brand-new blog. Focus on low competition, clear intent.
Return JSON: [{keyword, intent, whyItFitsNewBlog}]`,

  // ─── NEW: Pinterest Kit copy ─────────────────────────────
  pinterest_kit: ({ articleTitle, niche, isAffiliate }) => `${GUARD}
You are a Pinterest marketing expert. Create a complete Pinterest publishing kit.

Article: "${articleTitle}"
Niche: ${niche}
${isAffiliate ? 'This is an affiliate/paid promotion.' : ''}

Return JSON only:
{
  "pin_titles": ["<100-char option 1>", "<option 2>", "<option 3>"],
  "description": "<800-char SEO description with 2-3 relevant keywords naturally integrated>",
  "boards": ["<board 1>", "<board 2>", "<board 3>", "<board 4>"],
  "best_time": "<e.g. 'Tue & Thu, 8-11 PM US Eastern'>",
  "affiliate_disclosure": ${isAffiliate ? '"#ad #affiliate"' : '""'},
  "image_prompts": [
    "<visual prompt 1: vertical 2:3, bold headline text overlay with article topic, bright high-contrast colors, lifestyle/product photography, no faces>",
    "<visual prompt 2: different angle/style, same constraints>",
    "<visual prompt 3: another variation, same constraints>"
  ]
}

Rules:
- pin_titles: max 100 chars, SEO-optimized, include numbers or power words
- description: 500-800 chars, natural keywords, no hashtag spam
- image_prompts: each must specify "2:3 vertical aspect ratio", text overlay with article topic, bright colors, no faces`,
};

// ─── Exports ───────────────────────────────────────────────
module.exports = {
  generateJSON,
  generateText,
  generateImages,   // NEW
  sanitize,
  PROMPTS,
  pickModel,
  estimateCost,
};
