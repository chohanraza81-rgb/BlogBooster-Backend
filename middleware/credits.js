// ============================================================
// Legacy credit middleware (still used by some routes).
// Kept for backward compatibility — toolRunner.js is the
// primary pipeline, this is a fallback.
// Includes auto-refund on handler error.
// ============================================================
const { supabaseAdmin } = require('../config/supabase');
const { CREDIT_COSTS, FREE_CREDIT_LIMIT } = require('../utils/creditCosts');

async function spendCredits(toolName) {
  return async (req, res, next) => {
    try {
      const cost = CREDIT_COSTS[toolName];
      if (!cost) return res.status(400).json({ error: `Unknown tool: ${toolName}` });

      const profile = req.profile;

      // Pro = unlimited
      if (profile.plan === 'pro' && profile.is_paid) {
        req.creditCost = 0;
        return next();
      }

      const usedBefore = profile.credits_used || 0;
      if (usedBefore + cost > FREE_CREDIT_LIMIT) {
        return res.status(402).json({
          error: 'Not enough credits',
          code: 'OUT_OF_CREDITS',
          creditsUsed: usedBefore,
          creditsLimit: FREE_CREDIT_LIMIT,
        });
      }

      await supabaseAdmin.from('profiles')
        .update({ credits_used: usedBefore + cost })
        .eq('id', profile.id);

      await supabaseAdmin.from('credit_logs').insert({
        user_id: profile.id,
        tool_name: toolName,
        credits_spent: cost,
      });

      req.creditCost = cost;

      // Auto-refund on 4xx/5xx
      const originalJson = res.json.bind(res);
      let refunded = false;
      res.json = async (body) => {
        const status = res.statusCode || 200;
        if (!refunded && status >= 400 && status !== 402) {
          refunded = true;
          try {
            await supabaseAdmin.from('profiles')
              .update({ credits_used: Math.max(0, usedBefore) })
              .eq('id', profile.id);
            await supabaseAdmin.from('credit_logs').insert({
              user_id: profile.id,
              tool_name: toolName,
              credits_spent: -cost,
            });
          } catch (e) {
            console.error('[credits] refund failed:', e.message);
          }
        }
        return originalJson(body);
      };

      next();
    } catch (err) {
      console.error('[credits]', err);
      res.status(500).json({ error: 'Credit check failed' });
    }
  };
}

module.exports = { spendCredits };
