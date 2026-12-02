const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const { toolGuards, recordToolUsage } = require('../utils/toolRunner');
const { generateJSON, PROMPTS, sanitize } = require('../services/gemini');
const { supabaseAdmin } = require('../config/supabase');

router.post('/generate', requireAuth, toolGuards('repurpose_ideas'), async (req, res, next) => {
  try {
    const { articleTitle, niche = 'general', projectId } = req.body;
    if (!articleTitle) return res.status(400).json({ error: 'articleTitle required' });

    const cleanTitle = sanitize(articleTitle, 300);
    const cleanNiche = sanitize(niche, 100);

    const ai = await generateJSON(
      PROMPTS.repurpose_ideas({ articleTitle: cleanTitle, niche: cleanNiche }),
      'repurpose_ideas', { temperature: 0.7 }
    );

    const ideas = {
      pinterest: ai.pinterest || [],
      twitter: ai.twitter || [],
      newsletter: ai.newsletter || [],
      video: ai.video || [],
      leadMagnet: ai.leadMagnet || {},
    };

    await supabaseAdmin.from('repurpose_ideas').insert({
      user_id: req.profile.id, project_id: projectId || null,
      article_title: cleanTitle, ideas,
    });

    await recordToolUsage(req.profile.id, 'repurpose_ideas');
    res.json({ ideas });
  } catch (err) { next(err); }
});

router.get('/history', requireAuth, async (req, res) => {
  const { data, error } = await supabaseAdmin
    .from('repurpose_ideas').select('id, article_title, created_at')
    .eq('user_id', req.profile.id)
    .order('created_at', { ascending: false }).limit(20);
  if (error) return res.status(500).json({ error: error.message });
  res.json({ history: data });
});

module.exports = router;
