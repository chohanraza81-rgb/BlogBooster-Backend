// ============================================================
// BlogBooster — Central Configuration
// All 18 features configured here
// ============================================================
module.exports = {
  // ══════════════════════════════════════════════════════════
  // PLANS
  // ══════════════════════════════════════════════════════════
  FREE_CREDIT_LIMIT: 3,

  FREE_TOOLS_BLOCKED: [
    'competitor_spy',
    'chat_mentor',
    'humanize',
    'opportunity_engine',
    'backlink_finder',
    'ai_visibility',
    'geo_optimizer',
  ],

  PLAN_LIMITS: {
    free: {
      max_projects: 1,
      max_articles_per_month: 3,
      max_pinterest_per_month: 1,
      max_backlinks_per_week: 0,
      max_ai_visibility_scans: 0,
      can_humanize: false,
      can_use_competitor: false,
      can_use_chat: false,
      can_use_workers: false,
      image_model: null,
    },
    pro: {
      max_projects: 5,
      max_articles_per_month: 20,
      max_pinterest_per_month: 15,
      max_backlinks_per_week: 3,
      max_ai_visibility_scans: 10,
      can_humanize: true,
      can_use_competitor: true,
      can_use_chat: true,
      can_use_workers: true,
      image_model: 'fast',
    },
    premium: {
      max_projects: 10,
      max_articles_per_month: 50,
      max_pinterest_per_month: 30,
      max_backlinks_per_week: 5,
      max_ai_visibility_scans: 50,
      can_humanize: true,
      can_use_competitor: true,
      can_use_chat: true,
      can_use_workers: true,
      image_model: 'standard',
    },
  },

  // ══════════════════════════════════════════════════════════
  // CREDIT COSTS (Free users only)
  // ══════════════════════════════════════════════════════════
  CREDIT_COSTS: {
    find_keywords:       1,
    monetization_plan:   1,
    repurpose_ideas:     1,
    chat_mentor:         1,
    adsense_scan:        2,
    humanize:            2,
    write_article:       3,
    pinterest_kit:       3,
    competitor_spy:      5,
    ai_visibility:       3,
    geo_optimizer:       2,
    backlink_finder:     3,
  },

  // ══════════════════════════════════════════════════════════
  // LAYER 1: Rate limits (silent per-user)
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
    pinterest_kit:      { hour: 3,  day: 10,   minute: 1 },
    backlink_finder:    { hour: 2,  day: 5,    minute: 1 },
    ai_visibility:      { hour: 5,  day: 20,   minute: 2 },
    geo_optimizer:      { hour: 5,  day: 20,   minute: 2 },
  },

  // ══════════════════════════════════════════════════════════
  // LAYER 2: Cache TTL (seconds)
  // ══════════════════════════════════════════════════════════
  CACHE_TTL: {
    keywords:      30 * 24 * 60 * 60,
    competitor:     7 * 24 * 60 * 60,
    adsense:        1 * 24 * 60 * 60,
    roadmap:      365 * 24 * 60 * 60,
    monetization:  30 * 24 * 60 * 60,
    pinterest:      7 * 24 * 60 * 60,
    opportunities:  6 * 60 * 60,
    backlinks:     24 * 60 * 60,
    ai_visibility:  6 * 60 * 60,
    geo:            7 * 24 * 60 * 60,
  },

  // ══════════════════════════════════════════════════════════
  // LAYER 3: Hybrid AI model routing
  // ══════════════════════════════════════════════════════════
  MODEL_ROUTING: {
    write_article:      'flash',
    humanize:           'flash',
    chat_mentor:        'flash',
    find_keywords:      'flash',
    repurpose_ideas:    'flash',
    adsense_scan:       'flash',
    competitor_spy:     'pro',
    roadmap:            'pro',
    monetization_plan:  'pro',
    pinterest_kit:      'pro',
    opportunity_engine: 'pro',
    backlink_finder:    'pro',
    outreach_email:     'pro',
    ai_visibility:      'pro',
    geo_optimizer:      'pro',
  },

  COST_PER_CALL: {
    write_article:      { flash: 0.003,  pro: 0.05 },
    humanize:           { flash: 0.002,  pro: 0.03 },
    chat_mentor:        { flash: 0.001,  pro: 0.01 },
    find_keywords:      { flash: 0.0001, pro: 0.001 },
    competitor_spy:     { flash: 0.01,   pro: 0.08 },
    adsense_scan:       { flash: 0.001,  pro: 0.005 },
    roadmap:            { flash: 0.01,   pro: 0.10 },
    repurpose_ideas:    { flash: 0.002,  pro: 0.02 },
    monetization_plan:  { flash: 0.01,   pro: 0.05 },
    pinterest_kit:      { flash: 0.10,   pro: 0.12 },
    opportunity_engine: { flash: 0.08,   pro: 0.15 },
    backlink_finder:    { flash: 0.10,   pro: 0.15 },
    outreach_email:     { flash: 0.01,   pro: 0.02 },
    ai_visibility:      { flash: 0.05,   pro: 0.10 },
    geo_optimizer:      { flash: 0.02,   pro: 0.05 },
  },

  // ══════════════════════════════════════════════════════════
  // LAYER 4: Circuit breaker
  // ══════════════════════════════════════════════════════════
  USER_MONTHLY_COST_CAP: parseFloat(process.env.USER_MONTHLY_COST_CAP || '12'),
  CIRCUIT_BREAKER_DELAY_MS: 12000,

  // ══════════════════════════════════════════════════════════
  // PINTEREST
  // ══════════════════════════════════════════════════════════
  PINTEREST: {
    CREDIT_COST: 3,
    IMAGES_PER_KIT: 3,
    IMAGE_ASPECT_RATIO: '2:3',
    IMAGE_MODEL: 'imagen-3.0-generate-002',
    COST_PER_IMAGE: 0.03,
    STORAGE_BUCKET: 'pinterest-images',
    MAX_TITLE_LENGTH: 100,
    MAX_DESCRIPTION_LENGTH: 800,
  },

  // ══════════════════════════════════════════════════════════
  // AUTO WORKERS
  // ══════════════════════════════════════════════════════════
  WORKERS: {
    OPPORTUNITIES_PER_DAY: 3,
    ARTICLES_PER_DAY: 3,
    PINTEREST_PER_ARTICLE: 3,
    BACKLINK_OPPS_PER_WEEK: 3,
    AI_VISIBILITY_PROMPTS: 10,
    MAX_DAILY_COST_PER_USER: 0.50,
    JOB_POLL_INTERVAL_MS: 60 * 1000,
    WORKER_CONCURRENCY: 3,
    OPPORTUNITY_MIN_VOLUME: 100,
    OPPORTUNITY_MAX_VOLUME: 1000,
    OPPORTUNITY_MAX_DIFFICULTY: 25,
    OPPORTUNITY_EXPIRY_DAYS: 7,
    ENABLE_OPPORTUNITY_ENGINE: true,
    ENABLE_CONTENT_ENGINE: true,
    ENABLE_DISTRIBUTION_ENGINE: true,
    ENABLE_BACKLINK_ENGINE: true,
    ENABLE_AI_VISIBILITY_ENGINE: true,
  },

  // ══════════════════════════════════════════════════════════
  // AI VISIBILITY (Feature 17)
  // ══════════════════════════════════════════════════════════
  AI_VISIBILITY: {
    PLATFORMS: ['chatgpt', 'perplexity', 'google_ai_overview'],
    SCAN_COST_PER_PROMPT: 0.001,
    CACHE_TTL: 6 * 60 * 60,
    MAX_PROMPTS_PER_SCAN: 10,
    TRACKING_PERIOD_DAYS: 30,
  },

  // ══════════════════════════════════════════════════════════
  // GEO OPTIMIZER (Feature 18)
  // ══════════════════════════════════════════════════════════
  GEO: {
    MIN_WORD_COUNT: 1500,
    TARGET_GEO_SCORE: 80,
    CACHE_TTL: 7 * 24 * 60 * 60,
    SCHEMA_TYPES: ['FAQPage', 'HowTo', 'Article', 'Product'],
    REQUIRE_ANSWER_FIRST: true,
    REQUIRE_CITATIONS: true,
    GENERATE_LLMS_TXT: true,
  },

  // ══════════════════════════════════════════════════════════
  // RETENTION
  // ══════════════════════════════════════════════════════════
  WEEKLY_EMAIL_DAY: 1,
  CHURN_RISK_DAYS: 7,
};
