// Layer 1: Silent per-user rate limiting.
// Never returns "limit reached" for Pro users — returns wait time instead.
const { supabaseAdmin } = require('../config/supabase');
const { RATE_LIMITS } = require('../config/constants');

function getWindowKeys() {
  const now = new Date();
  return {
    minute: `min:${now.toISOString().slice(0, 16)}`,
    hour:   `hr:${now.toISOString().slice(0, 13)}`,
    day:    `day:${now.toISOString().slice(0, 10)}`,
  };
}

async function checkAndIncrement(userId, tool) {
  const limits = RATE_LIMITS[tool];
  if (!limits) return { allowed: true }; // no limit configured

  const keys = getWindowKeys();
  const isPro = true; // we'll override below

  for (const [window, limit] of Object.entries(limits)) {
    const windowKey = keys[window];
    const { data, error } = await supabaseAdmin
      .from('rate_limit_buckets')
      .select('id, hit_count')
      .eq('user_id', userId)
      .eq('tool_name', tool)
      .eq('window_key', windowKey)
      .maybeSingle();

    if (error) throw error;

    if (data && data.hit_count >= limit) {
      return { allowed: false, window, limit, windowKey };
    }

    if (data) {
      await supabaseAdmin.from('rate_limit_buckets')
        .update({ hit_count: data.hit_count + 1, updated_at: new Date().toISOString() })
        .eq('id', data.id);
    } else {
      await supabaseAdmin.from('rate_limit_buckets')
        .insert({ user_id: userId, tool_name: tool, window_key: windowKey, hit_count: 1 });
    }
  }
  return { allowed: true };
}

function rateLimited(tool) {
  return async (req, res, next) => {
    try {
      const result = await checkAndIncrement(req.profile.id, tool);
      if (result.allowed) return next();

      // Pro users: silent delay, not rejection
      if (req.profile.plan === 'pro') {
        const waitMs = result.window === 'minute' ? 2000 : 10000;
        await new Promise(r => setTimeout(r, waitMs));
        return next();
      }

      // Free users: friendly upgrade prompt
      return res.status(429).json({
        error: 'Please slow down a bit',
        code: 'RATE_LIMITED',
        retryAfter: result.window === 'minute' ? 60 : 3600,
        message: 'You are moving fast! Take a short break, or upgrade for priority access.',
      });
    } catch (err) {
      console.error('[rateLimiter]', err);
      next(); // fail-open (don't block on DB issues)
    }
  };
}

// Cleanup old buckets every hour
async function cleanupOldBuckets() {
  const cutoff = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
  await supabaseAdmin.from('rate_limit_buckets')
    .delete().lt('updated_at', cutoff);
}

module.exports = { rateLimited, cleanupOldBuckets };
