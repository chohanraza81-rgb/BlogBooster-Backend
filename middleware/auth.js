const { supabaseAdmin } = require('../config/supabase');

async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Missing auth token' });

    const { data: { user }, error } = await supabaseAdmin.auth.getUser(token);
    if (error || !user) return res.status(401).json({ error: 'Invalid token' });

    const { data: profile, error: pErr } = await supabaseAdmin
      .from('profiles').select('*').eq('id', user.id).single();

    if (pErr || !profile) return res.status(404).json({ error: 'Profile not found' });

    req.user = user;
    req.profile = profile;
    next();
  } catch (err) {
    console.error('[auth]', err);
    res.status(500).json({ error: 'Auth check failed' });
  }
}

function requirePro(req, res, next) {
  if (req.profile?.plan !== 'pro' || !req.profile?.is_paid) {
    return res.status(403).json({
      error: 'Pro plan required',
      code: 'PRO_REQUIRED',
      upgrade: 'https://blogbooster.app/pricing',
    });
  }
  next();
}

module.exports = { requireAuth, requirePro };
