const { supabaseAdmin } = require('../config/supabase');
const email = require('./email');

const MILESTONES = [
  { key: 'first_article',   label: 'First Article Published',         check: (s) => s.articles >= 1 },
  { key: 'ten_articles',    label: '10 Articles Published',           check: (s) => s.articles >= 10 },
  { key: 'thirty_articles', label: '30 Articles — Content Machine!',  check: (s) => s.articles >= 30 },
  { key: 'adsense_ready',   label: 'AdSense Score 80+',               check: (s) => s.adsenseScore >= 80 },
  { key: 'roadmap_month_3', label: 'Halfway Through Roadmap (Month 3)', check: (s) => s.month >= 3 },
  { key: 'roadmap_month_6', label: '6-Month Roadmap Complete!',       check: (s) => s.month >= 6 },
];

async function checkMilestones(userId, projectId, stats) {
  const { data: existing } = await supabaseAdmin
    .from('milestones').select('milestone_key')
    .eq('user_id', userId).eq('project_id', projectId);
  const achieved = new Set((existing || []).map(m => m.milestone_key));

  for (const m of MILESTONES) {
    if (achieved.has(m.key)) continue;
    if (!m.check(stats)) continue;

    await supabaseAdmin.from('milestones').insert({
      user_id: userId, project_id: projectId,
      milestone_key: m.key, milestone_label: m.label,
    });

    const { data: profile } = await supabaseAdmin
      .from('profiles').select('email, full_name').eq('id', userId).single();

    if (profile?.email) {
      await email.send({
        to: profile.email,
        subject: `🎉 ${m.label}`,
        html: email.milestoneEmail({
          fullName: profile.full_name,
          milestoneLabel: m.label,
          ctaUrl: `${process.env.FRONTEND_URL}/dashboard`,
        }),
        userId, type: 'milestone',
      });
    }
  }
}

module.exports = { checkMilestones, MILESTONES };
