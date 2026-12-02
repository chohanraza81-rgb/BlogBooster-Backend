// ============================================================
// All limits, costs, and caps live here.
// Change one number → everything updates.
// ============================================================

module.exports = {
  // ─── Free plan ────────────────────────────────────────
  FREE_CREDIT_LIMIT: 3,
  FREE_TOOLS_BLOCKED: ['competitor_spy', 'chat_mentor', 'humanize'],

  // ─── Credit cost (for free users; Pro = unlimited via layers) ──
  CREDIT_COSTS: {
    find_keywords:      1,
    monetization_plan:  1,
    repurpose_ideas:    1,
    adsense_scan:       2,
    humanize:           2,
    write_article:      3,
    competitor_spy:     5,
    chat_mentor:        1,
  },

  // ─── Layer 1: Rate limits (silent, per user) ──────────
  RATE_LIMITS: {
    write_article:  { hour: 10, day: 30,   minute: 2 },
    humanize:       { hour: 15, day: 40,   minute: 3 },
    find_keywords:  { hour: 30, day: 100,  minute: 5 },
    competitor_spy: { hour: 3,  day: 10,   minute: 1 },
    adsense_scan:   { hour: 10, day: 30,   minute: 2 },
    chat_mentor:    { hour: 60, day: 200,  minute: 10 },
    roadmap:        { hour: 5,  day: 10,   minute: 1 },
    repurpose_ideas:{ hour: 20, day: 50,   minute: 3 },
    monetization_plan: { hour: 5, day: 15, minute: 2 },
  },

  // ─── Layer 2: Cache TTL (seconds) ─────────────────────
  CACHE_TTL: {
    keywords:     30 * 24 * 60 * 60,  // 30 days
    competitor:    7 * 24 * 60 * 60,  // 7 days
    adsense:       1 * 24 * 60 * 60,  // 24 hours
    roadmap:     365 * 24 * 60 * 60,  // 1 year (per project)
    monetization: 30 * 24 * 60 * 60,
  },

  // ─── Layer 3: Hybrid model routing ────────────────────
  MODEL_ROUTING: {
    write_article:      'flash',
    humanize:           'flash',
    chat_mentor:        'flash',
    find_keywords:      'flash', // validation only
    repurpose_ideas:    'flash',
    adsense_scan:       'flash',
    competitor_spy:     'pro',   // complex reasoning
    roadmap:            'pro',
    monetization_plan:  'pro',
  },

  // ─── Layer 3: Cost per call (USD, estimated) ──────────
  COST_PER_CALL: {
    write_article:     { flash: 0.003,  pro: 0.05 },
    humanize:          { flash: 0.002,  pro: 0.03 },
    chat_mentor:       { flash: 0.001,  pro: 0.01 },
    find_keywords:     { flash: 0.0001, pro: 0.001 }, // DataForSEO extra
    competitor_spy:    { flash: 0.01,   pro: 0.08 },  // DataForSEO extra
    adsense_scan:      { flash: 0.001,  pro: 0.005 }, // DataForSEO extra
    roadmap:           { flash: 0.01,   pro: 0.10 },
    repurpose_ideas:   { flash: 0.002,  pro: 0.02 },
    monetization_plan: { flash: 0.01,   pro: 0.05 },
  },

  // ─── Layer 4: Circuit breaker ─────────────────────────
  USER_MONTHLY_COST_CAP: parseFloat(process.env.USER_MONTHLY_COST_CAP || '12'),
  CIRCUIT_BREAKER_DELAY_MS: 12000, // silent 12s delay when over cap

  // ─── Retention ────────────────────────────────────────
  WEEKLY_EMAIL_DAY: 1, // Monday
  CHURN_RISK_DAYS: 7,  // no activity for 7 days → churn email
};
