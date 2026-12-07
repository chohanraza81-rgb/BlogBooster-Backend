// backend/middleware/auth.js (Personal Mode Bypass)
const { supabaseAdmin } = require('../config/supabase');

async function requireAuth(req, res, next) {
  try {
    // 🚀 AUTO-INJECT ADMIN ID (No token needed)
    const adminId = process.env.ADMIN_USER_ID;
    
    const { data: profile } = await supabaseAdmin
      .from('profiles').select('*').eq('id', adminId).single();

    req.user = { id: adminId };
    req.profile = profile || { id: adminId, plan: 'premium', is_paid: true };
    next();
  } catch (err) {
    res.status(500).json({ error: 'Admin Auth Failed' });
  }
}

function requirePro(req, res, next) {
  next(); // Sab Pro features aapke liye unlocked hain
}

module.exports = { requireAuth, requirePro };
