const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const { supabaseAdmin } = require('../config/supabase');
const { FREE_CREDIT_LIMIT } = require('../config/constants');

router.get('/stats', requireAuth, async (req, res) => {
  try {
    const userId = req.profile.id;

    const [
      { count: articlesCount },
      { count: projectsCount },
      { data: latestAdsense },
      { data: milestones },
      { data: tasks },
    ] = await Promise.all([
      supabaseAdmin.from('articles').select('*', { count: 'exact', head: true }).eq('user_id', userId),
      supabaseAdmin.from('projects').select('*', { count: 'exact', head: true }).eq('user_id', userId),
      supabaseAdmin.from('adsense_scans').select('score, created_at')
        .eq('user_id', userId).order('created_at', { ascending: false }).limit(1).maybeSingle(),
      supabaseAdmin.from('milestones').select('*').eq('user_id', userId)
        .order('achieved_at', { ascending: false }).limit(5),
      supabaseAdmin.from('roadmap_progress').select('is_completed').eq('user_id', userId),
    ]);

    const tasksDone = (tasks || []).filter(t => t.is_completed).length;
    const tasksTotal = (tasks || []).length;

    const isPro = req.profile.plan === 'pro';
    const creditsLeft = isPro ? 'unlimited' : Math.max(0, FREE_CREDIT_LIMIT - (req.profile.credits_used || 0));

    res.json({
      user: {
        plan: req.profile.plan,
        creditsLeft,
        creditsUsed: req.profile.credits_used || 0,
        onboardingCompleted: req.profile.onboarding_completed,
      },
      stats: {
        articlesCount: articlesCount || 0,
        projectsCount: projectsCount || 0,
        adsenseScore: latestAdsense?.score || 0,
        adsenseLastScan: latestAdsense?.created_at || null,
        roadmap: { tasksDone, tasksTotal },
      },
      milestones: milestones || [],
    });
  } catch (err) {
    console.error('[dashboard]', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
