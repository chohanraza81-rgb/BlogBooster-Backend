const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const { supabaseAdmin } = require('../config/supabase');
const { sanitize } = require('../services/gemini');
const { FREE_CREDIT_LIMIT } = require('../config/constants');

// ─── GET /api/user/profile ──────────────────────────────────
router.get('/profile', requireAuth, async (req, res) => {
  res.json({
    profile: {
      id: req.profile.id,
      email: req.profile.email,
      fullName: req.profile.full_name,
      avatarUrl: req.profile.avatar_url,
      plan: req.profile.plan,
      isPaid: req.profile.is_paid,
      creditsUsed: req.profile.credits_used,
      creditsLeft: req.profile.plan === 'pro' ? 'unlimited' : Math.max(0, FREE_CREDIT_LIMIT - req.profile.credits_used),
      onboardingCompleted: req.profile.onboarding_completed,
    },
  });
});

// ─── POST /api/user/onboarding ──────────────────────────────
router.post('/onboarding', requireAuth, async (req, res) => {
  try {
    const { projectName, websiteUrl, niche, country, blogAge, currentTraffic, targetTraffic } = req.body;
    if (!projectName || !niche) {
      return res.status(400).json({ error: 'Project name and niche required' });
    }

    const { data: project, error } = await supabaseAdmin.from('projects').insert({
      user_id: req.profile.id,
      project_name: sanitize(projectName, 200),
      website_url: sanitize(websiteUrl || '', 500),
      niche: sanitize(niche, 100),
      country: sanitize(country || 'USA', 60),
      target_traffic: parseInt(targetTraffic) || 0,
    }).select().single();

    if (error) throw error;

    await supabaseAdmin.from('profiles')
      .update({ onboarding_completed: true }).eq('id', req.profile.id);

    res.json({ project });
  } catch (err) {
    console.error('[onboarding]', err);
    res.status(500).json({ error: err.message });
  }
});

// ─── GET /api/user/projects ─────────────────────────────────
router.get('/projects', requireAuth, async (req, res) => {
  const { data, error } = await supabaseAdmin.from('projects')
    .select('*').eq('user_id', req.profile.id)
    .order('created_at', { ascending: false });
  if (error) return res.status(500).json({ error: error.message });
  res.json({ projects: data });
});

// ─── DELETE /api/user/account ───────────────────────────────
router.delete('/account', requireAuth, async (req, res) => {
  try {
    await supabaseAdmin.auth.admin.deleteUser(req.profile.id);
    res.json({ ok: true, message: 'Account deleted' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
