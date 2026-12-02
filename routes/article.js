const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const { toolGuards, recordToolUsage } = require('../utils/toolRunner');
const { generateJSON, PROMPTS, sanitize } = require('../services/gemini');
const { supabaseAdmin } = require('../config/supabase');
const { checkMilestones } = require('../services/milestones');

// ─── GET /api/article/list ──────────────────────────────────
router.get('/list', requireAuth, async (req, res) => {
  const { data, error } = await supabaseAdmin
    .from('articles').select('id, title, word_count, ai_score, human_score, is_humanized, created_at')
    .eq('user_id', req.profile.id)
    .order('created_at', { ascending: false }).limit(50);
  if (error) return res.status(500).json({ error: error.message });
  res.json({ articles: data });
});

// ─── POST /api/article/write ────────────────────────────────
router.post('/write', requireAuth, toolGuards('write_article'), async (req, res, next) => {
  try {
    const { title, keyword, secondaries = [], tone = 'Professional', words = 1500, projectId } = req.body;
    if (!title || !keyword) return res.status(400).json({ error: 'Title and keyword required' });

    const cleanTitle = sanitize(title, 300);
    const cleanKeyword = sanitize(keyword, 100);
    const cleanSecondaries = secondaries.map(s => sanitize(s, 100)).filter(Boolean).slice(0, 6);
    const validWords = [1000, 1500, 2000, 3000].includes(words) ? words : 1500;
    const validTone = ['Professional', 'Casual', 'Storytelling'].includes(tone) ? tone : 'Professional';

    const ai = await generateJSON(
      PROMPTS.write_article({
        title: cleanTitle, keyword: cleanKeyword,
        secondaries: cleanSecondaries, tone: validTone, words: validWords,
      }),
      'write_article', { temperature: 0.7 }
    );

    const content = ai.content || '';
    const wordCount = content.split(/\s+/).filter(Boolean).length;
    // Simple AI/human score heuristic (backend-owned)
    const aiScore = Math.max(20, Math.min(85, 100 - Math.round(wordCount / 40)));
    const humanScore = 100 - aiScore;

    const { data: saved, error: dbErr } = await supabaseAdmin.from('articles').insert({
      user_id: req.profile.id, project_id: projectId || null,
      title: cleanTitle, keywords: [cleanKeyword, ...cleanSecondaries],
      content, meta_title: ai.metaTitle, meta_description: ai.metaDescription,
      word_count: wordCount, ai_score: aiScore, human_score: humanScore,
      is_humanized: false,
    }).select().single();

    if (dbErr) throw dbErr;

    await recordToolUsage(req.profile.id, 'write_article');

    if (projectId) {
      const { count } = await supabaseAdmin.from('articles')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', req.profile.id).eq('project_id', projectId);
      await checkMilestones(req.profile.id, projectId, { articles: count || 1, adsenseScore: 0, month: 1 }).catch(() => {});
    }

    res.json({ article: saved, aiScore, humanScore, wordCount });
  } catch (err) { next(err); }
});

// ─── POST /api/article/:id/humanize (Pro only) ──────────────
router.post('/:id/humanize', requireAuth, toolGuards('humanize', { proOnly: true }), async (req, res, next) => {
  try {
    const { id } = req.params;
    const { data: article, error } = await supabaseAdmin
      .from('articles').select('*').eq('id', id).eq('user_id', req.profile.id).single();
    if (error || !article) return res.status(404).json({ error: 'Article not found' });

    const ai = await generateJSON(
      PROMPTS.humanize({ content: article.content }),
      'humanize', { temperature: 0.75 }
    );

    const wordCount = (ai.content || '').split(/\s+/).filter(Boolean).length;
    const { data: updated } = await supabaseAdmin.from('articles').update({
      content: ai.content || article.content,
      word_count: wordCount,
      is_humanized: true,
      ai_score: Math.min(ai.aiScore ?? 30, 40),
      human_score: Math.max(ai.humanScore ?? 70, 60),
    }).eq('id', id).select().single();

    await recordToolUsage(req.profile.id, 'humanize');
    res.json({ article: updated });
  } catch (err) { next(err); }
});

// ─── DELETE /api/article/:id ────────────────────────────────
router.delete('/:id', requireAuth, async (req, res) => {
  const { error } = await supabaseAdmin.from('articles')
    .delete().eq('id', req.params.id).eq('user_id', req.profile.id);
  if (error) return res.status(500).json({ error: error.message });
  res.json({ ok: true });
});

module.exports = router;
