// ============================================================
// Opportunity Engine
// Runs nightly. Generates 3 winnable keywords per user.
// Data sources: DataForSEO (keywords) + SerpAPI (SERP intent)
// Reasoning: Gemini Pro
// ============================================================
const { supabaseAdmin } = require('../config/supabase');
const { findKeywords, getSerp } = require('../services/dataforseo');
const { generateJSON, PROMPTS, sanitize } = require('../services/gemini');
const { WORKERS } = require('../config/constants');

/**
 * Build a smart prompt for opportunity reasoning.
 */
function buildOpportunityPrompt({ project, keywords, serpData }) {
  const keywordSummary = keywords.map((k, i) => {
    const serp = serpData[i] || {};
    return `${i + 1}. "${k.keyword}" — Volume: ${k.volume}, KD: ${k.difficulty}, CPC: $${k.cpc}
   Top results: ${(serp.topResults || []).slice(0, 3).map((r) => `#${r.position} ${r.title?.slice(0, 60)} (${r.wordCount || '?'} words, ${r.hasFaq ? 'has FAQ' : 'no FAQ'})`).join(' | ') || 'N/A'}
   PAA questions: ${(serp.paa || []).slice(0, 3).join(' | ') || 'none'}`;
  }).join('\n\n');

  return `You are a senior SEO strategist. Analyze these keyword opportunities for a NEW blog in niche "${project.niche}" targeting ${project.country}.

${keywordSummary}

For each keyword, decide:
- Is this winnable for a brand-new blog? (KD < 25, SERP has gaps)
- What specific angle/format should the article use?
- What's the ranking probability (high/medium/low)?
- Why exactly will this rank?

Return JSON:
{
  "opportunities": [
    {
      "keyword": "the keyword text",
      "intent": "informational|commercial|transactional",
      "why_winnable": "2-3 sentence explanation referencing SERP data",
      "suggested_angle": "specific format: comparison table, listicle, how-to, etc.",
      "ranking_probability": "high|medium|low",
      "content_outline": ["H2 1", "H2 2", "H2 3", "H2 4"]
    }
  ]
}

Only return opportunities with HIGH or MEDIUM probability. Max 3.`;
}

/**
 * Run for one user.
 */
async function runForUser(userId, projectId) {
  try {
    // 1. Get project
    const { data: project } = await supabaseAdmin
      .from('projects')
      .select('*')
      .eq('id', projectId)
      .eq('user_id', userId)
      .single();

    if (!project || !project.niche) {
      console.log(`[opportunity] skip user ${userId} — no project or niche`);
      return { ok: false, reason: 'no_project' };
    }

    // 2. Get seed keywords from DataForSEO
    const seed = project.niche.replace(/_/g, ' ');
    const kwResult = await findKeywords({
      seed,
      country: project.country || 'us',
      limit: 30,
    });

    const candidates = (kwResult.keywords || [])
      .filter(
        (k) =>
          k.volume >= WORKERS.OPPORTUNITY_MIN_VOLUME &&
          k.volume <= WORKERS.OPPORTUNITY_MAX_VOLUME &&
          k.difficulty <= WORKERS.OPPORTUNITY_MAX_DIFFICULTY
      )
      .sort((a, b) => a.difficulty - b.difficulty)
      .slice(0, 6); // top 6 → Gemini picks best 3

    if (candidates.length === 0) {
      console.log(`[opportunity] no candidates for user ${userId}`);
      return { ok: false, reason: 'no_candidates' };
    }

    // 3. Get SERP data for each candidate
    const serpData = [];
    for (const kw of candidates.slice(0, 6)) {
      try {
        const serp = await getSerp({
          keyword: kw.keyword,
          country: project.country || 'us',
        });
        serpData.push({
          topResults: (serp.items || []).slice(0, 3).map((r, i) => ({
            position: i + 1,
            title: r.title,
            wordCount: r.word_count,
            hasFaq: (serp.paa || []).length > 0,
          })),
          paa: serp.paa || [],
        });
      } catch (e) {
        console.warn('[opportunity] SERP fetch failed:', e.message);
        serpData.push({ topResults: [], paa: [] });
      }
    }

    // 4. Ask Gemini to reason and pick top 3
    const prompt = buildOpportunityPrompt({ project, keywords: candidates, serpData });
    const ai = await generateJSON(prompt, 'opportunity_engine', { temperature: 0.6 });

    const opportunities = (ai.opportunities || []).slice(0, WORKERS.OPPORTUNITIES_PER_DAY);
    if (opportunities.length === 0) {
      return { ok: false, reason: 'ai_returned_none' };
    }

    // 5. Save to DB
    const expiresAt = new Date(
      Date.now() + WORKERS.OPPORTUNITY_EXPIRY_DAYS * 24 * 60 * 60 * 1000
    ).toISOString();

    const rows = opportunities.map((opp) => {
      const kw = candidates.find((c) => c.keyword === opp.keyword) || {};
      const serp = serpData[candidates.indexOf(kw)] || {};
      return {
        user_id: userId,
        project_id: projectId,
        keyword: sanitize(opp.keyword, 200),
        search_volume: kw.volume || 0,
        keyword_difficulty: kw.difficulty || 0,
        cpc: kw.cpc || 0,
        intent: opp.intent || 'informational',
        serp_insight: {
          topResults: serp.topResults || [],
          paa: serp.paa || [],
          outline: opp.content_outline || [],
        },
        why_winnable: sanitize(opp.why_winnable, 500),
        suggested_angle: sanitize(opp.suggested_angle, 300),
        ranking_probability: opp.ranking_probability || 'medium',
        status: 'pending',
        expires_at: expiresAt,
      };
    });

    const { error: insertErr } = await supabaseAdmin
      .from('opportunities')
      .insert(rows);

    if (insertErr) throw insertErr;

    // 6. Create notification
    await supabaseAdmin.from('notifications').insert({
      user_id: userId,
      type: 'opportunity_ready',
      title: `${rows.length} new winnable opportunities`,
      message: `Your Opportunity Engine found ${rows.length} keywords you can rank for. Review them now.`,
      action_url: '/review',
    });

    console.log(`[opportunity] generated ${rows.length} opportunities for user ${userId}`);
    return { ok: true, count: rows.length, opportunityIds: rows.map((r) => r.id) };
  } catch (err) {
    console.error(`[opportunity] user ${userId} failed:`, err.message);
    return { ok: false, error: err.message };
  }
}

module.exports = { runForUser };
