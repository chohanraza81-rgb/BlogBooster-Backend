// backend/services/gemini.js
const { GoogleGenerativeAI } = require('@google/generative-ai');
const axios = require('axios');

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

// ============================================================
// LATEST GEMINI MODELS (December 2026)
// - 2.5 Flash retired → 3.5 Flash-Lite / 3.8 Flash
// - Pro tier is still on 3.1 Pro (preview)
// ============================================================
const MODELS = {
  flash: 'gemini-3.8-flash',             // Latest stable Flash model (recommended by Google)
  pro: 'gemini-3.1-pro-preview',         // Latest available Pro model
  flashLite: 'gemini-3.5-flash-lite',    // As suggested in the error log
};

// ─── 1. JSON Generation (For Decisions & Data) ──────────────
async function generateJSON(prompt, modelType = 'pro', temperature = 0.6) {
  const primaryModel = MODELS[modelType] || MODELS.flash;
  
  try {
    const model = genAI.getGenerativeModel({
      model: primaryModel,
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
  } catch (err) {
    // Fallback: Agar Pro fail ho jaye, toh Flash try karein
    if (modelType === 'pro') {
      console.warn(`⚠️ Pro model (${primaryModel}) failed. Falling back to Flash...`);
      return generateJSON(prompt, 'flash', temperature);
    }
    throw err;
  }
}

// ─── 2. Text Generation (For Long Content) ──────────────────
async function generateText(prompt, modelType = 'pro', temperature = 0.7) {
  const primaryModel = MODELS[modelType] || MODELS.flash;
  
  try {
    const model = genAI.getGenerativeModel({
      model: primaryModel,
      generationConfig: { temperature, responseMimeType: 'text/plain' },
    });
    const result = await model.generateContent(prompt);
    return result.response.text();
  } catch (err) {
    if (modelType === 'pro') {
      console.warn(`⚠️ Pro model (${primaryModel}) failed. Falling back to Flash...`);
      return generateText(prompt, 'flash', temperature);
    }
    throw err;
  }
}

// ─── 3. Image Generation (Imagen 3 for Pinterest) ───────────
async function generateImages(prompts) {
  const results = [];
  for (const prompt of prompts) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/imagen-3.0-generate-002:predict?key=${process.env.GEMINI_API_KEY}`;
      const { data } = await axios.post(url, {
        instances: [{ prompt }],
        parameters: { sampleCount: 1, aspectRatio: '2:3' },
      }, { timeout: 60000 });

      if (data?.predictions?.[0]?.bytesBase64Encoded) {
        results.push(data.predictions[0].bytesBase64Encoded);
      }
    } catch (err) {
      console.error('[imagen] failed:', err.response?.data || err.message);
    }
  }
  return results;
}

// ─── 4. Master Prompts ──────────────────────────────────────
const PROMPTS = {
  opportunity: (niche, keywords) => `
    You are a Senior SEO Strategist. Analyze these keywords for a new ${niche} blog.
    Keywords: ${JSON.stringify(keywords)}
    
    Rules:
    - Ignore high difficulty keywords.
    - Pick only 3 highly winnable keywords (KD < 25).
    
    Return JSON: { 
      opportunities: [
        { keyword, why_winnable, suggested_angle, ranking_probability } 
      ] 
    }
  `,

  writeArticle: (title, keyword) => `
    Write a complete, publish-ready SEO article.
    Title: ${title}
    Main Keyword: ${keyword}
    
    GEO (Generative Engine Optimization) Rules:
    - First paragraph must directly answer the title in 2 sentences (for AI Overviews).
    - Add a clear comparison table.
    - Add a 5-question FAQ section at the end.
    
    Return JSON: { 
      metaTitle, 
      metaDescription, 
      content (markdown), 
      faq: [{ q, a }], 
      imagePrompts: [3 distinct prompts for 2:3 vertical images, bright, no faces] 
    }
  `,

  pinterestKit: (articleTitle) => `
    Create a Pinterest Kit for the article: "${articleTitle}".
    
    Return JSON: { 
      pinTitles: [3 catchy options max 100 chars], 
      description: "800 chars SEO optimized", 
      boards: [3-4 board names], 
      imagePrompts: [3 prompts for vertical 2:3 images, bold text overlay] 
    }
  `,

  humanize: (content) => `
    Rewrite this article to sound 100% human. Add contractions, personal tone, remove robotic transitions.
    Return JSON: { content, aiScore, humanScore }
    ARTICLE: ${content}
  `
};

module.exports = {
  generateJSON,
  generateText,
  generateImages,
  PROMPTS,
};
