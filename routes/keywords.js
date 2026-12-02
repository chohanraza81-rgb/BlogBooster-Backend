const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const { toolGuards, recordToolUsage } = require('../utils/toolRunner');
const { findKeywords } = require('../services/dataforseo');
const { generateJSON, PROMPTS, sanitize } = require('../services/gemini');
const { supabaseAdmin } = require('../config/supabase');

// ─── GET /api/keywords/history ──────────────────────────────
router.get('/history', requireAuth, async (req, res) => {
  const { data, error } = await supabaseAdmin
    .from('keywords_data').select('id, seed_keyword, country, created_at')
    .eq('user_id', req.profile.id)
    .order('created_at', { ascending: false }).limit(20);
  if (error) return res.status(500).json({ error: error.message });
  res.json({ history: data });
});

// ─── POST /api/keywords/find ────────────────────────────────
router.post('/find', requireAuth, toolGuards('find_keywords'), async (req, res, next) => {
  try {
    const { seed, country = 'us', projectId } = req.body;
    if (!seed) return res.status(400).json({ error: 'Seed keyword required' });

    const cleanSeed = sanitize(seed, 150).toLowerCase();
    const cleanCountry = sanitize(country, 10).toLowerCase();

    const data = await findKeywords({ seed: cleanSeed, country: cleanCountry });

    // Optional AI enrichment (only if DataForSEO returned nothing new)
    let aiSupplement = [];
    if (data.keywords.length < 5 && !data.cached) {
      try {
        const ai = await generateJSON(
          PROMPTS.find_keywords({ seed: cleanSeed, country: cleanCountry }),
          'find_keywords'
        );
        aiSupplement = Array.isArray(ai) ? ai : (ai.keywords || []);
      } catch (e) { console.warn('[keywords] AI supplement failed', e.message); }
    }

    const result = { seed: cleanSeed, country: cleanCountry, keywords: data.keywords, aiSupplement, cached: data.cached };

    if (!data.cached) {
      await supabaseAdmin.from('keywords_data').insert({
        user_id: req.profile.id, project_id: projectId || null,
        seed_keyword: cleanSeed, country: cleanCountry, results: result,
      });
      await recordToolUsage(req.profile.id, 'find_keywords');
    } else {
      await recordToolUsage(req.profile.id, 'find_keywords', { cached: true });
    }

    res.json(result);
  } catch (err) { next(err); }
});

module.exports = router;
