// ============================================================
// BlogBooster — Central Configuration
// ALL limits, costs, caps, and routing live here.
// Change one value → everything updates.
// ============================================================

module.exports = {
  // ══════════════════════════════════════════════════════════
  // FREE PLAN
  // ══════════════════════════════════════════════════════════
  FREE_CREDIT_LIMIT: 3,
  FREE_TOOLS_BLOCKED: ['competitor_spy', 'chat_mentor', 'humanize'],

  // ══════════════════════════════════════════════════════════
  // CREDIT COSTS (Free users only — Pro/Premium = unlimited*)
  // ══════════════════════════════════════════════════════════
  CREDIT_COSTS: {
    find_keywords:       1,
    monetization_plan:   1,
    repurpose_ideas:     1,
    chat_mentor:         1,
    adsense_scan:        2,
    humanize:            2,
    write_article:       3,
    pinterest_kit:       3,   // NEW
    competitor_spy:      5,
  },

  // ══════════════════════════════════════════════════════════
  // LAYER 1: Rate Limits (silent, per user)
  // Pro/Premium users get a silent delay, not an error.
  // ══════════════════════════════════════════════════════════
  RATE_LIMITS: {
    write_article:      { hour: 10, day: 30,   minute: 2 },
    humanize:           { hour: 15, day: 40,   minute: 3 },
    find_keywords:      { hour: 30, day: 100,  minute: 5 },
    competitor_spy:     { hour: 3,  day: 10,   minute: 1 },
    adsense_scan:       { hour: 10, day: 30,   minute: 2 },
    chat_mentor:        { hour: 60, day: 200,  minute: 10 },
    roadmap:            { hour: 5,  day: 10,   minute: 1 },
    repurpose_ideas:    { hour: 20, day: 50,   minute: 3 },
    monetization_plan:  { hour: 5,  day: 15,   minute: 2 },
    pinterest_kit:      { hour: 3,  day: 10,   minute: 1 },   // NEW
  },

  // ══════════════════════════════════════════════════════════
  // LAYER 2: Cache TTL (seconds)
  // ══════════════════════════════════════════════════════════
  CACHE_TTL: {
    keywords:      30 * 24 * 60 * 60,   // 30 days
    competitor:     7 * 24 * 60 * 60,   // 7 days
    adsense:        1 * 24 * 60 * 60,   // 24 hours
    roadmap:      365 * 24 * 60 * 60,   // 1 year (per project)
    monetization:  30 * 24 * 60 * 60,   // 30 days
    pinterest:      7 * 24 * 60 * 60,   // 7 days (image prompts cacheable)
  },

  // ══════════════════════════════════════════════════════════
  // LAYER 3: Hybrid Model Routing
  // flash  = gemini-2.5-flash  (cheap, fast)
  // pro    = gemini-2.5-pro    (reasoning, long-context)
  // ══════════════════════════════════════════════════════════
  MODEL_ROUTING: {
    write_article:      'flash',   // Long output but Flash is enough
    humanize:           'flash',
    chat_mentor:        'flash',
    find_keywords:      'flash',
    repurpose_ideas:    'flash',
    adsense_scan:       'flash',
    competitor_spy:     'pro',     // Complex reasoning
    roadmap:            'pro',
    monetization_plan:  'pro',
    pinterest_kit:      'pro',     // Copy quality matters, images separate
  },

  // ══════════════════════════════════════════════════════════
  // LAYER 3b: Estimated Cost Per Call (USD)
  // Used for monthly circuit-breaker tracking.
  // ══════════════════════════════════════════════════════════
  COST_PER_CALL: {
    write_article:     { flash: 0.003,  pro: 0.05 },
    humanize:          { flash: 0.002,  pro: 0.03 },
    chat_mentor:       { flash: 0.001,  pro: 0.01 },
    find_keywords:     { flash: 0.0001, pro: 0.001 },
    competitor_spy:    { flash: 0.01,   pro: 0.08 },
    adsense_scan:      { flash: 0.001,  pro: 0.005 },
    roadmap:           { flash: 0.01,   pro: 0.10 },
    repurpose_ideas:   { flash: 0.002,  pro: 0.02 },
    monetization_plan: { flash: 0.01,   pro: 0.05 },
    pinterest_kit:     { flash: 0.10,   pro: 0.12 },   // Includes 3×Imagen @ $0.03
  },

  // ══════════════════════════════════════════════════════════
  // LAYER 4: Circuit Breaker (silent delay when over cap)
  // ══════════════════════════════════════════════════════════
  USER_MONTHLY_COST_CAP: parseFloat(process.env.USER_MONTHLY_COST_CAP || '12'),
  CIRCUIT_BREAKER_DELAY_MS: 12000,

  // ══════════════════════════════════════════════════════════
  // PINTEREST KIT CONFIG (NEW)
  // ══════════════════════════════════════════════════════════
  PINTEREST: {
    CREDIT_COST: 3,
    IMAGES_PER_KIT: 3,
    IMAGE_ASPECT_RATIO: '2:3',                        // Pinterest standard
    IMAGE_MODEL: 'imagen-3.0-generate-002',           // Google Imagen 3
    COST_PER_IMAGE: 0.03,                             // ≈$0.03/image
    STORAGE_BUCKET: 'pinterest-images',
    MAX_TITLE_LENGTH: 100,                            // Pinterest limit
    MAX_DESCRIPTION_LENGTH: 800,
  },

  // ══════════════════════════════════════════════════════════
  // RETENTION
  // ══════════════════════════════════════════════════════════
  WEEKLY_EMAIL_DAY: 1,       // Monday
  CHURN_RISK_DAYS: 7,        // 7 days inactive → churn email

  // ══════════════════════════════════════════════════════════
  // PLAN TIER LIMITS (used by tier-gating checks)
  // ══════════════════════════════════════════════════════════
  PLAN_LIMITS: {
    free: {
      max_projects: 1,
      max_articles_per_month: 3,
      max_pinterest_per_month: 1,
      can_humanize: false,
      can_use_competitor: false,
      can_use_chat: false,
      image_model: null,
    },
    pro: {
      max_projects: 5,
      max_articles_per_month: 20,
      max_pinterest_per_month: 15,
      can_humanize: true,
      can_use_competitor: true,
      can_use_chat: true,
      image_model: 'fast',
    },
    premium: {
      max_projects: 10,
      max_articles_per_month: 50,
      max_pinterest_per_month: 30,
      can_humanize: true,
      can_use_competitor: true,
      can_use_chat: true,
      image_model: 'standard',
    },
  },
};
