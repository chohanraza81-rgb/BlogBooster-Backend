const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const { toolGuards, recordToolUsage } = require('../utils/toolRunner');
const { getCompetitorKeywords, crawlPage } = require('../services/dataforseo');
const { generateJSON, PROMPTS, sanitize } = require('../services/gemini');
const { supabaseAdmin } = require('../config/supabase');
const { CACHE_TTL } = require('../config/constants');
const cache = require('../services/cache');

// ─── GET /api/competitor/history ────────────────────────────
router.get('/history', requireAuth, async (req, res) => {
  const { data, error } = await supabaseAdmin
    .from('competitor_analyses').select('id, competitor_url, created_at')
    .eq('user_id', req.profile.id)
    .order('created_at', { ascending: false }).limit(20);
  if (error) return res.status(500).json({ error: error.message });
  res.json({ history: data });
});

// ─── POST /api/competitor/analyze (Pro only) ────────────────
router.post('/analyze', requireAuth, toolGuards('competitor_spy', { proOnly: true }), async (req, res, next) => {
  try {
    const { competitorUrl, projectId } = req.body;
    if (!competitorUrl || !/^https?:\/\//.test(competitorUrl)) {
      return res.status(400).json({ error: 'Valid competitor URL required' });
    }
    const cleanUrl = sanitize(competitorUrl, 500);
    const domain = new URL(cleanUrl).hostname.replace(/^www\./, '');

    // Cache check (7d)
    const cacheKey = `competitor:${domain}`;
    const cached = await cache.get(cacheKey);
    if (cached) {
      await recordToolUsage(req.profile.id, 'competitor_spy', { cached: true });
      return res.json({ ...cached, cached: true });
    }

    // 1. Get competitor keywords (weak positions)
    const kw = await getCompetitorKeywords({ domain, limit: 100 });
    const weakPages = [...new Set(kw.items.slice(0, 10).map(i => i.url))].filter(Boolean);

    // 2. Crawl top pages for weaknesses
    const pageAnalyses = [];
    for (const url of weakPages.slice(0, 5)) {
      try {
        const p = await crawlPage(url);
        pageAnalyses.push({
          url, wordCount: p.wordCount, hasH1: !!p.h1,
          imagesWithoutAlt: p.imagesWithoutAlt, statusCode: p.statusCode,
        });
      } catch {}
    }

    // 3. Detect monetization signals
    const hasAds = false; // simplified — full detection would parse HTML
    const monetizationData = { hasAds, hasAffiliate: pageAnalyses.length > 0 };

    // 4. Gemini insights (Pro model)
    const ai = await generateJSON(
      PROMPTS.competitor_spy({
        competitorUrl: cleanUrl,
        data: { keywords: kw.items.slice(0, 30), pages: pageAnalyses, monetization: monetizationData },
      }),
      'competitor_spy', { temperature: 0.6 }
    );

    // 5. Combine
    const result = {
      competitorUrl: cleanUrl, domain,
      stealKeywords: kw.items.slice(0, 10).map(k => ({
        keyword: k.keyword, volume: k.volume, position: k.position, cpc: k.cpc,
      })),
      pageAnalyses,
      insights: {
        summary: ai.summary,
        contentGaps: ai.contentGaps || [],
        weakPages: ai.weakPages || [],
        monetizationGaps: ai.monetizationGaps || [],
        aiVisibilityGaps: ai.aiVisibilityGaps || [],
        youVsThem: ai.youVsThem || {},
      },
    };

    await cache.set(cacheKey, result, CACHE_TTL.competitor);

    await supabaseAdmin.from('competitor_analyses').insert({
      user_id: req.profile.id, project_id: projectId || null,
      competitor_url: cleanUrl, domain, analysis: result,
    });

    await recordToolUsage(req.profile.id, 'competitor_spy');
    res.json(result);
  } catch (err) { next(err); }
});

module.exports = router;
