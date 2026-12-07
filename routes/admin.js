const express = require('express');
const router = express.Router();
const { supabaseAdmin } = require('../config/supabase');

router.get('/results', async (req, res) => {
  try {
    const ADMIN_ID = process.env.ADMIN_USER_ID;
    
    const [opps, arts, pins] = await Promise.all([
      supabaseAdmin.from('opportunities').select('*').eq('user_id', ADMIN_ID).order('created_at', { ascending: false }).limit(10),
      supabaseAdmin.from('articles').select('*').eq('user_id', ADMIN_ID).order('created_at', { ascending: false }).limit(10),
      supabaseAdmin.from('pinterest_kits').select('*').eq('user_id', ADMIN_ID).order('created_at', { ascending: false }).limit(10)
    ]);

    res.json({
      opportunities: opps.data || [],
      articles: arts.data || [],
      pinterest: pins.data || []
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
