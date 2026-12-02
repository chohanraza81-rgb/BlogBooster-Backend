const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const { toolGuards, recordToolUsage } = require('../utils/toolRunner');
const { generateJSON, PROMPTS, sanitize } = require('../services/gemini');
const { supabaseAdmin } = require('../config/supabase');

router.post('/generate', requireAuth, toolGuards('monetization_plan'), async (req, res, next) => {
  try {
    const { traffic = 0, niche = 'general', country = 'USA', projectId } = req.body;

    const trafficLevel =
      traffic < 5000 ? '0-5K' :
      traffic < 20000 ? '5K-20K' :
      traffic < 50000 ? '20K-50K' : '50K+';

    const ai = await generateJSON(
      PROMPTS.monetization_plan({
        traffic: trafficLevel,
        niche: sanitize(niche, 100),
        country: sanitize(country, 60),
      }),
      'monetization_plan', { temperature: 0.5 }
    );

    const plan = {
      level: ai.level || trafficLevel,
      primaryMethods: ai.primaryMethods || [],
      timelineWeeks: ai.timelineWeeks || 12,
      expectedMonthlyUSD: ai.expectedMonthlyUSD || 0,
    };

    await supabaseAdmin.from('monetization_plans').insert({
      user_id: req.profile.id, project_id: projectId || null,
      traffic_level: trafficLevel, niche: sanitize(niche, 100), plan,
    });

    await recordToolUsage(req.profile.id, 'monetization_plan');
    res.json({ plan });
  } catch (err) { next(err); }
});

router.get('/history', requireAuth, async (req, res) => {
  const { data, error } = await supabaseAdmin
    .from('monetization_plans').select('id, traffic_level, niche, created_at')
    .eq('user_id', req.profile.id)
    .order('created_at', { ascending: false }).limit(20);
  if (error) return res.status(500).json({ error: error.message });
  res.json({ history: data });
});

module.exports = router;
