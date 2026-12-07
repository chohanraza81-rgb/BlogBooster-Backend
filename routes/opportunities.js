// ============================================================
// Opportunities API
// Exposes the Opportunity Engine output to the frontend.
// ============================================================
const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const { supabaseAdmin } = require('../config/supabase');
const jobQueue = require('../services/jobQueue');

// ─── GET /api/opportunities — list pending + recent ───────
router.get('/', requireAuth, async (req, res) => {
  const { data, error } = await supabaseAdmin
    .from('opportunities')
    .select('*')
    .eq('user_id', req.profile.id)
    .order('created_at', { ascending: false })
    .limit(50);

  if (error) return res.status(500).json({ error: error.message });
  res.json({ opportunities: data });
});

// ─── GET /api/opportunities/pending — only pending ────────
router.get('/pending', requireAuth, async (req, res) => {
  const { data, error } = await supabaseAdmin
    .from('opportunities')
    .select('*')
    .eq('user_id', req.profile.id)
    .eq('status', 'pending')
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false });

  if (error) return res.status(500).json({ error: error.message });
  res.json({ opportunities: data });
});

// ─── PATCH /api/opportunities/:id — approve/reject ────────
router.patch('/:id', requireAuth, async (req, res) => {
  const { status } = req.body;
  if (!['approved', 'rejected'].includes(status)) {
    return res.status(400).json({ error: 'Status must be approved or rejected' });
  }

  const { data, error } = await supabaseAdmin
    .from('opportunities')
    .update({ status })
    .eq('id', req.params.id)
    .eq('user_id', req.profile.id)
    .select()
    .single();

  if (error) return res.status(500).json({ error: error.message });

  // If approved, enqueue article generation (Phase A2 will handle job type)
  if (status === 'approved') {
    await jobQueue.enqueue({
      userId: req.profile.id,
      projectId: data.project_id,
      jobType: 'article',
      input: {
        opportunityId: data.id,
        keyword: data.keyword,
        outline: data.serp_insight?.outline || [],
        angle: data.suggested_angle,
      },
    });
  }

  res.json({ opportunity: data });
});

// ─── POST /api/opportunities/trigger — manual trigger (testing) ─
router.post('/trigger', requireAuth, async (req, res) => {
  const { data: projects } = await supabaseAdmin
    .from('projects')
    .select('id')
    .eq('user_id', req.profile.id)
    .limit(1);

  const projectId = req.body?.projectId || projects?.[0]?.id;
  if (!projectId) {
    return res.status(400).json({ error: 'No project found. Complete onboarding first.' });
  }

  await jobQueue.enqueue({
    userId: req.profile.id,
    projectId,
    jobType: 'opportunity_engine',
    input: { projectId },
  });

  res.json({ ok: true, message: 'Opportunity engine triggered. Check back in 2-3 minutes.' });
});

module.exports = router;
