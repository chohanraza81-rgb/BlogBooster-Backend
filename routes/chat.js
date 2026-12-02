// AI Mentor chat — Pro only, personalized from user's projects + articles
const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const { toolGuards, recordToolUsage } = require('../utils/toolRunner');
const { generateText, PROMPTS, sanitize } = require('../services/gemini');
const { supabaseAdmin } = require('../config/supabase');

router.post('/', requireAuth, toolGuards('chat_mentor', { proOnly: true }), async (req, res, next) => {
  try {
    const { message } = req.body;
    if (!message || typeof message !== 'string') {
      return res.status(400).json({ error: 'Message required' });
    }
    const cleanMessage = sanitize(message, 1500);
    if (cleanMessage.length < 2) {
      return res.status(400).json({ error: 'Message too short' });
    }

    // Build personalized context from user's data
    const [projectsRes, articlesRes, adsenseRes, roadmapRes] = await Promise.all([
      supabaseAdmin.from('projects').select('project_name, niche, country, website_url')
        .eq('user_id', req.profile.id).limit(3),
      supabaseAdmin.from('articles').select('title, word_count, ai_score, human_score')
        .eq('user_id', req.profile.id).order('created_at', { ascending: false }).limit(5),
      supabaseAdmin.from('adsense_scans').select('score, created_at')
        .eq('user_id', req.profile.id).order('created_at', { ascending: false }).limit(1).maybeSingle(),
      supabaseAdmin.from('roadmap_progress').select('is_completed')
        .eq('user_id', req.profile.id),
    ]);

    const tasks = roadmapRes.data || [];
    const context = {
      plan: req.profile.plan,
      projects: projectsRes.data || [],
      recentArticles: articlesRes.data || [],
      adsenseScore: adsenseRes.data?.score || 0,
      roadmap: {
        tasksDone: tasks.filter((t) => t.is_completed).length,
        tasksTotal: tasks.length,
      },
    };

    const answer = await generateText(
      PROMPTS.chat_mentor({ question: cleanMessage, context }),
      'chat_mentor',
      { temperature: 0.65 }
    );

    await recordToolUsage(req.profile.id, 'chat_mentor');

    res.json({ reply: answer.trim() });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
