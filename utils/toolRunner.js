// Shared guard runner for all tool routes.
// Chain: proOnly → rateLimit → costGuard → credits → handler
const { supabaseAdmin } = require('../config/supabase');
const { rateLimited } = require('../middleware/rateLimiter');
const { costGuard, recordCost } = require('../middleware/costGuard');
const { CREDIT_COSTS, FREE_CREDIT_LIMIT, FREE_TOOLS_BLOCKED, MODEL_ROUTING } = require('../config/constants');
const { estimateCost } = require('../services/gemini');

async function checkCredits(req, res, next) {
  try {
    const { profile } = req;
    const tool = req._toolName;
    const isPro = profile.plan === 'pro' && profile.is_paid;

    // Pro-only tools
    if (req._proOnly && !isPro) {
      return res.status(403).json({ error: 'Pro plan required', code: 'PRO_REQUIRED' });
    }

    // Free users blocked from premium tools
    if (FREE_TOOLS_BLOCKED.includes(tool) && !isPro) {
      return res.status(403).json({ error: 'Upgrade to Pro to access this tool', code: 'PRO_REQUIRED' });
    }

    // Pro = unlimited, skip credits
    if (isPro) { req.creditCost = 0; return next(); }

    // Free user: deduct credit
    const cost = CREDIT_COSTS[tool] || 1;
    const used = profile.credits_used || 0;
    if (used + cost > FREE_CREDIT_LIMIT) {
      return res.status(402).json({
        error: 'Out of credits', code: 'OUT_OF_CREDITS',
        creditsUsed: used, creditsLimit: FREE_CREDIT_LIMIT, upgrade: true,
      });
    }

    await supabaseAdmin.from('profiles')
      .update({ credits_used: used + cost }).eq('id', profile.id);
    await supabaseAdmin.from('credit_logs').insert({
      user_id: profile.id, tool_name: tool, credits_spent: cost,
    });
    req.creditCost = cost;
    next();
  } catch (err) {
    console.error('[checkCredits]', err);
    res.status(500).json({ error: 'Credit check failed' });
  }
}

// Returns array of middleware to apply to a route
function toolGuards(toolName, { proOnly = false } = {}) {
  return [
    (req, res, next) => { req._toolName = toolName; req._proOnly = proOnly; next(); },
    rateLimited(toolName),
    costGuard,
    checkCredits,
  ];
}

// Record cost + credit log after tool runs
async function recordToolUsage(userId, toolName, { cached = false } = {}) {
  const tier = MODEL_ROUTING[toolName] || 'flash';
  const cost = cached ? 0 : estimateCost(toolName);
  await recordCost(userId, cost);
  await supabaseAdmin.from('credit_logs').insert({
    user_id: userId, tool_name: toolName, credits_spent: 0,
    estimated_cost_usd: cost, model_used: tier, cached,
  });
  return cost;
}

module.exports = { toolGuards, recordToolUsage };
