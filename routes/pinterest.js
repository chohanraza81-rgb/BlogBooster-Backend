// ══════════════════════════════════════════════════════════════
// Pinterest Publishing Kit
// - Generates optimized pin titles, description, boards, best time
// - Generates 3 Pinterest-ready images (2:3 ratio) via Imagen
// - Uploads images to Supabase Storage
// - Returns complete "publishing kit"
// ══════════════════════════════════════════════════════════════
const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const { toolGuards, recordToolUsage } = require('../utils/toolRunner');
const { generateJSON, generateImages, sanitize } = require('../services/gemini');
const { supabaseAdmin } = require('../config/supabase');
const { PINTEREST, CREDIT_COSTS } = require('../config/constants');

// ─── GET /api/pinterest/history ─────────────────────────────
router.get('/history', requireAuth, async (req, res) => {
  const { data, error } = await supabaseAdmin
    .from('pinterest_kits')
    .select('id, article_title, status, created_at')
    .eq('user_id', req.profile.id)
    .order('created_at', { ascending: false })
    .limit(20);
  if (error) return res.status(500).json({ error: error.message });
  res.json({ history: data });
});

// ─── POST /api/pinterest/generate ───────────────────────────
router.post(
  '/generate',
  requireAuth,
  toolGuards('pinterest_kit'),
  async (req, res, next) => {
    try {
      const { articleTitle, articleUrl, niche = 'general', isAffiliate = false, projectId } = req.body;

      if (!articleTitle || articleTitle.trim().length < 5) {
        return res.status(400).json({ error: 'Article title required (min 5 chars)' });
      }

      const cleanTitle = sanitize(articleTitle, 300);
      const cleanUrl = articleUrl ? sanitize(articleUrl, 500) : '';
      const cleanNiche = sanitize(niche, 60);

      // ─── Step 1: Generate text assets via Gemini Pro ─────
      const textPrompt = `You are a Pinterest marketing expert. Create a complete Pinterest publishing kit.

Article: "${cleanTitle}"
Niche: ${cleanNiche}
${isAffiliate ? 'This is an affiliate/paid promotion.' : ''}

Return JSON only:
{
  "pin_titles": ["<100-char title option 1>", "<option 2>", "<option 3>"],
  "description": "<800-char SEO description with 2-3 relevant keywords naturally integrated>",
  "boards": ["<board name 1>", "<board name 2>", "<board name 3>", "<board name 4>"],
  "best_time": "<e.g. 'Tue & Thu, 8-11 PM US Eastern'>",
  "affiliate_disclosure": ${isAffiliate ? '"#ad #affiliate"' : '""'},
  "image_prompts": [
    "<detailed visual prompt 1 for a Pinterest pin: vertical 2:3, bold headline text overlay, bright colors>",
    "<detailed visual prompt 2: different angle/style>",
    "<detailed visual prompt 3: another variation>"
  ]
}

Rules:
- pin_titles: max 100 chars each, SEO-optimized, include numbers or power words
- description: 500-800 chars, natural keywords, no hashtag spam
- image_prompts: each prompt must specify aspect ratio "2:3 vertical", text overlay with the article topic, bright high-contrast colors, lifestyle/product photography, no faces (to avoid generation issues)`;

      const ai = await generateJSON(
        textPrompt,
        'pinterest_kit',
        { temperature: 0.7 }
      );

      const pinTitles = (ai.pin_titles || []).slice(0, 3);
      const description = ai.description || '';
      const boards = (ai.boards || []).slice(0, 5);
      const bestTime = ai.best_time || '';
      const disclosure = ai.affiliate_disclosure || '';
      const imagePrompts = (ai.image_prompts || []).slice(0, PINTEREST.IMAGES_PER_KIT);

      if (pinTitles.length === 0 || imagePrompts.length === 0) {
        return res.status(500).json({ error: 'AI generation failed' });
      }

      // ─── Step 2: Insert "generating" row ─────────────────
      const { data: kit, error: insertErr } = await supabaseAdmin
        .from('pinterest_kits')
        .insert({
          user_id: req.profile.id,
          project_id: projectId || null,
          article_title: cleanTitle,
          article_url: cleanUrl,
          pin_titles: pinTitles,
          description,
          boards,
          best_time: bestTime,
          affiliate_disclosure: disclosure,
          image_prompts: imagePrompts,
          image_model: PINTEREST.IMAGE_MODEL,
          status: 'generating',
        })
        .select()
        .single();

      if (insertErr) throw insertErr;

      // ─── Step 3: Generate images ─────────────────────────
      const imageResults = await generateImages(imagePrompts, {
        model: PINTEREST.IMAGE_MODEL,
        aspectRatio: PINTEREST.IMAGE_ASPECT_RATIO,
      });

      // ─── Step 4: Upload to Supabase Storage ──────────────
      const uploadedUrls = [];
      for (let i = 0; i < imageResults.length; i++) {
        const result = imageResults[i];
        if (!result.base64) continue;

        const buffer = Buffer.from(result.base64, 'base64');
        const fileName = `${req.profile.id}/${kit.id}-${i + 1}.png`;

        const { error: upErr } = await supabaseAdmin.storage
          .from(PINTEREST.STORAGE_BUCKET)
          .upload(fileName, buffer, {
            contentType: 'image/png',
            upsert: true,
          });

        if (upErr) {
          console.error('[pinterest] upload failed:', upErr.message);
          continue;
        }

        const { data: pub } = supabaseAdmin.storage
          .from(PINTEREST.STORAGE_BUCKET)
          .getPublicUrl(fileName);

        uploadedUrls.push(pub.publicUrl);
      }

      // ─── Step 5: Update row with URLs + ready status ─────
      const finalStatus = uploadedUrls.length > 0 ? 'ready' : 'failed';
      const { data: updated } = await supabaseAdmin
        .from('pinterest_kits')
        .update({
          image_urls: uploadedUrls,
          status: finalStatus,
        })
        .eq('id', kit.id)
        .select()
        .single();

      await recordToolUsage(req.profile.id, 'pinterest_kit');

      if (finalStatus === 'failed') {
        return res.status(500).json({
          error: 'Image generation failed. Please try again.',
          kit: updated,
        });
      }

      res.json({ kit: updated });
    } catch (err) {
      console.error('[pinterest] error:', err);
      next(err);
    }
  }
);

// ─── GET /api/pinterest/:id ─────────────────────────────────
router.get('/:id', requireAuth, async (req, res) => {
  const { data, error } = await supabaseAdmin
    .from('pinterest_kits')
    .select('*')
    .eq('id', req.params.id)
    .eq('user_id', req.profile.id)
    .single();
  if (error || !data) return res.status(404).json({ error: 'Kit not found' });
  res.json({ kit: data });
});

// ─── DELETE /api/pinterest/:id ──────────────────────────────
router.delete('/:id', requireAuth, async (req, res) => {
  const { error } = await supabaseAdmin
    .from('pinterest_kits')
    .delete()
    .eq('id', req.params.id)
    .eq('user_id', req.profile.id);
  if (error) return res.status(500).json({ error: error.message });
  res.json({ ok: true });
});

module.exports = router;
