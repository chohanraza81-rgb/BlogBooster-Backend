const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const { toolGuards, recordToolUsage } = require('../utils/toolRunner');
const { generateJSON, PROMPTS, sanitize } = require('../services/gemini');
const { supabaseAdmin } = require('../config/supabase');
const { CACHE_TTL } = require('../config/constants');
const cache = require('../services/cache');

// ─── GET /api/roadmap/:projectId ────────────────────────────
router.get('/:projectId', requireAuth, async (req, res) => {
  const { data, error } = await supabaseAdmin
    .from('roadmap_progress').select('*')
    .eq('user_id', req.profile.id).eq('project_id', req.params.projectId)
    .order('month', { ascending: true });
  if (error) return res.status(500).json({ error: error.message });
  res.json({ roadmap: data });
});

// ─── POST /api/roadmap/generate ─────────────────────────────
router.post('/generate', requireAuth, toolGuards('roadmap'), async (req, res, next) => {
  try {
    const { projectId, niche, country } = req.body;
    if (!projectId || !niche) return res.status(400).json({ error: 'projectId and niche required' });

    // Idempotent: if roadmap already exists, return it
    const { data: existing } = await supabaseAdmin
      .from('roadmap_progress').select('*')
      .eq('user_id', req.profile.id).eq('project_id', projectId).limit(1);
    if (existing && existing.length > 0) {
      return res.json({ roadmap: existing, cached: true });
    }

    const cleanNiche = sanitize(niche, 100);
    const cleanCountry = sanitize(country || 'USA', 60);

    const ai = await generateJSON(
      PROMPTS.roadmap({ niche: cleanNiche, country: cleanCountry }),
      'roadmap', { temperature: 0.6 }
    );

    const rows = [];
    for (const m of ai.months || []) {
      for (const t of m.tasks || []) {
        rows.push({
          user_id: req.profile.id, project_id: projectId,
          month: m.month, task_key: t.taskKey, task_title: t.title,
          task_description: t.description || '',
        });
      }
    }

    if (rows.length) {
      await supabaseAdmin.from('roadmap_progress').insert(rows);
    }

    await recordToolUsage(req.profile.id, 'roadmap');

    const { data: saved } = await supabaseAdmin
      .from('roadmap_progress').select('*')
      .eq('user_id', req.profile.id).eq('project_id', projectId)
      .order('month', { ascending: true });

    res.json({ roadmap: saved });
  } catch (err) { next(err); }
});

// ─── PATCH /api/roadmap/:taskId ─────────────────────────────
router.patch('/:taskId', requireAuth, async (req, res) => {
  const { isCompleted } = req.body;
  const { data, error } = await supabaseAdmin
    .from('roadmap_progress').update({
      is_completed: !!isCompleted,
      completed_at: isCompleted ? new Date().toISOString() : null,
    }).eq('id', req.params.taskId).eq('user_id', req.profile.id).select().single();
  if (error) return res.status(500).json({ error: error.message });
  res.json({ task: data });
});

module.exports = router;
