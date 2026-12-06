// ============================================================
// Credit Cost Map — Single Source of Truth
// Used by legacy middleware (middleware/credits.js)
// and toolRunner.js for free-tier deduction
// ============================================================

const CREDIT_COSTS = {
  // ─── Free-tier tool costs (Free plan = 3 credits total) ───
  find_keywords:       1,   // Keyword Finder
  monetization_plan:   1,   // Monetization Matchmaker
  repurpose_ideas:     1,   // Traffic & Repurpose Engine
  chat_mentor:         1,   // AI Mentor chat
  adsense_scan:        2,   // AdSense Scanner
  humanize:            2,   // Humanizer rewrite
  write_article:       3,   // Full article generation
  pinterest_kit:       3,   // Pinterest Kit (3 images + copy) ← NEW
  competitor_spy:      5,   // Competitor Spy Pro (heavy)
};

// Free plan lifetime cap
const FREE_CREDIT_LIMIT = 3;

module.exports = { CREDIT_COSTS, FREE_CREDIT_LIMIT };
