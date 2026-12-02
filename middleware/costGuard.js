// Layer 4: Circuit breaker — if a user's monthly API cost > cap,
// add silent delays (never block, never show error).
const { supabaseAdmin } = require('../config/supabase');
const { USER_MONTHLY_COST_CAP, CIRCUIT_BREAKER_DELAY_MS } = require('../config/constants');

async function costGuard(req, res, next) {
  try {
    const profile = req.profile;
    if (!profile) return next();

    // Reset if past reset date
    if (new Date(profile.cost_reset_at) <= new Date()) {
      await supabaseAdmin.from('profiles')
        .update({
          monthly_cost_usd: 0,
          cost_reset_at: new Date(new Date().getFullYear(), new Date().getMonth() + 1, 1).toISOString(),
        }).eq('id', profile.id);
      profile.monthly_cost_usd = 0;
    }

    const currentCost = parseFloat(profile.monthly_cost_usd || 0);
    req.isThrottled = currentCost >= USER_MONTHLY_COST_CAP;

    if (req.isThrottled) {
      // Silent delay — user thinks it's "high demand"
      console.log(`[costGuard] Throttling user ${profile.id} (cost=$${currentCost})`);
      await new Promise(r => setTimeout(r, CIRCUIT_BREAKER_DELAY_MS));
    }

    next();
  } catch (err) {
    console.error('[costGuard]', err);
    next();
  }
}

// Track actual cost after a call
async function recordCost(userId, estimatedCost) {
  try {
    const { data: profile } = await supabaseAdmin
      .from('profiles').select('monthly_cost_usd').eq('id', userId).single();
    const newCost = parseFloat(profile?.monthly_cost_usd || 0) + estimatedCost;
    await supabaseAdmin.from('profiles')
      .update({ monthly_cost_usd: newCost }).eq('id', userId);
  } catch (err) {
    console.error('[recordCost]', err);
  }
}

module.exports = { costGuard, recordCost };
