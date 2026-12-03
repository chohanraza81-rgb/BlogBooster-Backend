// ============================================================
// Tool guards + credit/refund pipeline
// ============================================================
const { supabaseAdmin } = require('../config/supabase');
const { rateLimited } = require('../middleware/rateLimiter');
const { costGuard, recordCost } = require('../middleware/costGuard');
const {
  CREDIT_COSTS,
  FREE_CREDIT_LIMIT,
  FREE_TOOLS_BLOCKED,
  MODEL_ROUTING,
} = require('../config/constants');
const { estimateCost } = require('../services/gemini');

async function checkCredits(req, res, next) {
  try {
    const { profile } = req;
    const tool = req._toolName;
    const isPro = profile.plan === 'pro' && profile.is_paid;

    if (req._proOnly && !isPro) {
      return res.status(403).json({ error: 'Pro plan required', code: 'PRO_REQUIRED' });
    }
    if (FREE_TOOLS_BLOCKED.includes(tool) && !isPro) {
      return res.status(403).json({ error: 'Upgrade to Pro to access this tool', code: 'PRO_REQUIRED' });
    }

    // Pro = unlimited, no credit deduction
    if (isPro) {
      req.creditCost = 0;
      return next();
    }

    // Free user — check limit
    const cost = CREDIT_COSTS[tool] || 1;
    const usedBefore = profile.credits_used || 0;

    if (usedBefore + cost > FREE_CREDIT_LIMIT) {
      return res.status(402).json({
        error: 'Out of credits',
        code: 'OUT_OF_CREDITS',
        creditsUsed: usedBefore,
        creditsLimit: FREE_CREDIT_LIMIT,
        upgrade: true,
      });
    }

    // Deduct
    const usedAfter = usedBefore + cost;
    await supabaseAdmin.from('profiles')
      .update({ credits_used: usedAfter })
      .eq('id', profile.id);

    await supabaseAdmin.from('credit_logs').insert({
      user_id: profile.id,
      tool_name: tool,
      credits_spent: cost,
    });

    req.creditCost = cost;

    // ═══════════════════════════════════════════════════════
    // AUTO-REFUND: if handler responds with 4xx/5xx (except 402),
    // give the credits back and log a negative refund entry.
    // ═══════════════════════════════════════════════════════
    const originalJson = res.json.bind(res);
    let refunded = false;

    res.json = async (body) => {
      const status = res.statusCode || 200;
      if (!refunded && status >= 400 && status !== 402) {
        refunded = true;
        try {
          await supabaseAdmin
            .from('profiles')
            .update({ credits_used: Math.max(0, usedBefore) })
            .eq('id', profile.id);
          await supabaseAdmin.from('credit_logs').insert({
            user_id: profile.id,
            tool_name: tool,
            credits_spent: -cost,
            estimated_cost_usd: 0,
            model_used: null,
            cached: false,
          });
          console.log(`[credits] refunded ${cost} credits to ${profile.id} (status ${status})`);
        } catch (e) {
          console.error('[credits] refund failed:', e.message);
        }
      }
      return originalJson(body);
    };

    next();
  } catch (err) {
    console.error('[checkCredits]', err);
    res.status(500).json({ error: 'Credit check failed' });
  }
}

function toolGuards(toolName, { proOnly = false } = {}) {
  return [
    (req, res, next) => { req._toolName = toolName; req._proOnly = proOnly; next(); },
    rateLimited(toolName),
    costGuard,
    checkCredits,
  ];
}

async function recordToolUsage(userId, toolName, { cached = false } = {}) {
  const tier = MODEL_ROUTING[toolName] || 'flash';
  const cost = cached ? 0 : estimateCost(toolName);
  await recordCost(userId, cost);
  await supabaseAdmin.from('credit_logs').insert({
    user_id: userId,
    tool_name: toolName,
    credits_spent: 0,
    estimated_cost_usd: cost,
    model_used: tier,
    cached,
  });
  return cost;
}

module.exports = { toolGuards, recordToolUsage };
