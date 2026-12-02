const { GoogleGenerativeAI } = require('@google/generative-ai');
const { MODEL_ROUTING, COST_PER_CALL } = require('../config/constants');

if (!process.env.GEMINI_API_KEY) throw new Error('Missing GEMINI_API_KEY');

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

const MODELS = {
  flash: process.env.GEMINI_MODEL_FLASH || 'gemini-2.5-flash',
  pro:   process.env.GEMINI_MODEL_PRO   || 'gemini-2.5-pro',
};

// Layer 3: route by tool → automatic Flash vs Pro
function pickModel(toolName) {
  return MODEL_ROUTING[toolName] || 'flash';
}

function estimateCost(toolName) {
  const tier = pickModel(toolName);
  return COST_PER_CALL[toolName]?.[tier] ?? 0.002;
}

async function generateJSON(prompt, toolName, { temperature = 0.5 } = {}) {
  const tier = pickModel(toolName);
  const model = genAI.getGenerativeModel({
    model: MODELS[tier],
    generationConfig: { temperature, responseMimeType: 'application/json' },
  });
  const result = await model.generateContent(prompt);
  const raw = result.response.text();
  try { return JSON.parse(raw); }
  catch {
    const m = raw.match(/[\[{][\s\S]*[\]}]/);
    if (m) return JSON.parse(m[0]);
    throw new Error('Gemini returned invalid JSON');
  }
}

async function generateText(prompt, toolName, { temperature = 0.7 } = {}) {
  const tier = pickModel(toolName);
  const model = genAI.getGenerativeModel({
    model: MODELS[tier],
    generationConfig: { temperature, responseMimeType: 'text/plain' },
  });
  const result = await model.generateContent(prompt);
  return result.response.text();
}

// Sanitize untrusted input before embedding in prompt
function sanitize(text, maxLen = 2000) {
  if (!text) return '';
  return String(text)
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/```/g, "'''")
    .slice(0, maxLen).trim();
}

// ─── All prompts live here, never in frontend ───────────────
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
};

module.exports = {
  generateJSON, generateText, sanitize, PROMPTS,
  pickModel, estimateCost,
};
