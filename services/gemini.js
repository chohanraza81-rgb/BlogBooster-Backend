const { GoogleGenerativeAI } = require('@google/generative-ai');
const axios = require('axios');

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
const MODELS = {
  flash: 'gemini-2.5-flash',
  pro: 'gemini-2.5-pro',
};

// ─── AI Text Generation (JSON) ──────────────────────────────
async function generateJSON(prompt, modelType = 'flash', temperature = 0.5) {
  const model = genAI.getGenerativeModel({
    model: MODELS[modelType],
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

// ─── AI Image Generation (Imagen 3 for Pinterest) ───────────
async function generateImages(prompts) {
  const results = [];
  for (const prompt of prompts) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/imagen-3.0-generate-002:predict?key=${process.env.GEMINI_API_KEY}`;
      const { data } = await axios.post(url, {
        instances: [{ prompt }],
        parameters: { sampleCount: 1, aspectRatio: '2:3' },
      });
      if (data?.predictions?.[0]?.bytesBase64Encoded) {
        results.push(data.predictions[0].bytesBase64Encoded);
      }
    } catch (err) {
      console.error('[imagen] failed:', err.message);
    }
  }
  return results;
}

// ─── PROMPTS (Decision Engines) ─────────────────────────────
const PROMPTS = {
  opportunity: (niche, keywords) => `
    You are an SEO expert. Analyze these keywords for a new ${niche} blog.
    Keywords: ${JSON.stringify(keywords)}
    Return JSON: { opportunities: [{ keyword, why_winnable, suggested_angle, ranking_probability }] }
    Only return 3 highly winnable keywords.
  `,
  
  writeArticle: (title, keyword, geoOptimize = false) => `
    Write a complete SEO article.
    Title: ${title}, Keyword: ${keyword}
    ${geoOptimize ? 'IMPORTANT: Format for AI Search (GEO). First paragraph must directly answer the title. Include FAQ schema structure.' : ''}
    Return JSON: { metaTitle, metaDescription, content, faq: [{q, a}], imagePrompts: [3 prompts] }
  `,

  pinterestKit: (articleTitle) => `
    Create a Pinterest Kit for: "${articleTitle}".
    Return JSON: { pinTitles: [3 options], description, boards: [3], imagePrompts: [3 prompts for Imagen] }
  `,

  aiVisibility: (brand, prompt) => `
    Simulate how ChatGPT would answer: "${prompt}".
    Does it mention "${brand}"? Return JSON: { mentioned: boolean, competitors: [array], citationUrl: string }
  `
};

module.exports = { generateJSON, generateImages, PROMPTS };
