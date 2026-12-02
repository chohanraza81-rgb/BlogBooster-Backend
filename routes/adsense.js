const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const { toolGuards, recordToolUsage } = require('../utils/toolRunner');
const { crawlPage } = require('../services/dataforseo');
const { generateJSON, PROMPTS, sanitize } = require('../services/gemini');
const { supabaseAdmin } = require('../config/supabase');
const { checkMilestones } = require('../services/milestones');
const { CACHE_TTL } = require('../config/constants');
const cache = require('../services/cache');

// ─── GET /api/adsense/history ───────────────────────────────
router.get('/history', requireAuth, async (req, res) => {
  const { data, error } = await supabaseAdmin
    .from('adsense_scans').select('*')
    .eq('user_id', req.profile.id)
    .order('created_at', { ascending: false }).limit(20);
  if (error) return res.status(500).json({ error: error.message });
  res.json({ scans: data });
});

// ─── POST /api/adsense/scan ─────────────────────────────────
router.post('/scan', requireAuth, toolGuards('adsense_scan'), async (req, res, next) => {
  try {
    const { url, projectId } = req.body;
    if (!url || !/^https?:\/\//.test(url)) {
      return res.status(400).json({ error: 'Valid URL required (http/https)' });
    }
    const cleanUrl = sanitize(url, 500);

    // Cache check (24h)
    const cacheKey = `adsense:${cleanUrl}`;
    const cached = await cache.get(cacheKey);
    if (cached) {
      await recordToolUsage(req.profile.id, 'adsense_scan', { cached: true });
      return res.json({ ...cached, cached: true });
    }

    // Fetch main page + key trust pages
    const main = await crawlPage(cleanUrl);
    const domain = new URL(cleanUrl).hostname.replace(/^www\./, '');

    const trustPages = ['about', 'contact', 'privacy-policy', 'terms', 'disclaimer'];
    const trustResults = {};
    for (const slug of trustPages) {
      try {
        const r = await crawlPage(`${cleanUrl.replace(/\/$/, '')}/${slug}`);
        trustResults[slug] = r.statusCode && r.statusCode < 400;
      } catch { trustResults[slug] = false; }
    }

    // Compute checks
    const checks = {
      has_ssl: main.hasSsl,
      has_title: !!main.title && main.title.length >= 15,
      has_meta_description: !!main.description && main.description.length >= 50,
      has_h1: !!main.h1,
      sufficient_content: main.wordCount >= 500,
      has_internal_links: main.internalLinks >= 3,
      images_have_alt: main.imagesWithoutAlt === 0 || (main.imagesWithoutAlt < 5),
      has_about_page: trustResults.about,
      has_contact_page: trustResults.contact,
      has_privacy_policy: trustResults['privacy-policy'],
      has_terms: trustResults.terms,
    };

    const weights = {
      has_ssl: 15, has_title: 8, has_meta_description: 8, has_h1: 8,
      sufficient_content: 12, has_internal_links: 8, images_have_alt: 8,
      has_about_page: 8, has_contact_page: 8, has_privacy_policy: 10, has_terms: 7,
    };
    let score = 0;
    for (const [k, v] of Object.entries(checks)) if (v) score += weights[k];

    // Gemini generates fixes for failures
    const failing = Object.entries(checks).filter(([, v]) => !v).map(([k]) => k);
    let fixes = [];
    if (failing.length > 0) {
      try {
        const ai = await generateJSON(
          PROMPTS.adsense_scan({ url: cleanUrl, checks: failing }),
          'adsense_scan'
        );
        fixes = ai.fixes || [];
      } catch (e) { console.warn('[adsense] AI fixes failed', e.message); }
    }

    const result = {
      url: cleanUrl, domain, score,
      checks, fixes,
      crawlSummary: {
        title: main.title, h1: main.h1, wordCount: main.wordCount,
        internalLinks: main.internalLinks, imagesWithoutAlt: main.imagesWithoutAlt,
      },
    };

    await cache.set(cacheKey, result, CACHE_TTL.adsense);

    // Persist
    await supabaseAdmin.from('adsense_scans').insert({
      user_id: req.profile.id, project_id: projectId || null,
      url: cleanUrl, domain, score, checks: result,
    });

    await recordToolUsage(req.profile.id, 'adsense_scan');

    // Milestone: AdSense ready
    if (score >= 80 && projectId) {
      await checkMilestones(req.profile.id, projectId, {
        articles: 0, adsenseScore: score, month: 1,
      }).catch(() => {});
    }

    res.json(result);
  } catch (err) { next(err); }
});

module.exports = router;
