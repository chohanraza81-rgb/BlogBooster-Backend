require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const cron = require('node-cron');

const { supabaseAdmin } = require('./config/supabase');
const { cleanupOldBuckets } = require('./middleware/rateLimiter');
const cache = require('./services/cache');
const email = require('./services/email');

const app = express();

// ─── Security ────────────────────────────────────────────
app.use(helmet());
app.use(cors({
  origin: process.env.FRONTEND_URL?.split(',') || '*',
  credentials: true,
}));
app.use(express.json({ limit: '2mb' }));

// Global IP rate limit (outer shield)
app.use(rateLimit({
  windowMs: 60 * 1000, max: 60,
  standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many requests' },
}));

// ─── Health ──────────────────────────────────────────────
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'blogbooster-api', version: '1.0.0', time: new Date().toISOString() });
});

// ─── Routes ──────────────────────────────────────────────
app.use('/api/adsense',       require('./routes/adsense'));
app.use('/api/article',       require('./routes/article'));
app.use('/api/keywords',      require('./routes/keywords'));
app.use('/api/competitor',    require('./routes/competitor'));
app.use('/api/roadmap',       require('./routes/roadmap'));
app.use('/api/repurpose',     require('./routes/repurpose'));
app.use('/api/monetization',  require('./routes/monetization'));
app.use('/api/dashboard',     require('./routes/dashboard'));
app.use('/api/user',          require('./routes/user'));
app.use('/api/lemon',         require('./routes/webhook'));

// ─── Error handlers ──────────────────────────────────────
app.use((req, res) => res.status(404).json({ error: 'Route not found' }));
app.use((err, req, res, next) => {
  console.error('[error]', err);
  res.status(err.status || 500).json({ error: err.message || 'Internal server error' });
});

// ─── Cron jobs ───────────────────────────────────────────
// Cleanup stale rate-limit buckets every hour
cron.schedule('0 * * * *', async () => {
  try { await cleanupOldBuckets(); console.log('[cron] rate buckets cleaned'); }
  catch (e) { console.error('[cron] bucket cleanup failed', e.message); }
});

// Cleanup expired cache daily at 3am
cron.schedule('0 3 * * *', async () => {
  try { await cache.cleanup(); console.log('[cron] cache cleaned'); }
  catch (e) { console.error('[cron] cache cleanup failed', e.message); }
});

// Reset monthly costs at 00:05 on 1st
cron.schedule('5 0 1 * *', async () => {
  try {
    await supabaseAdmin.rpc('reset_monthly_costs');
    console.log('[cron] monthly costs reset');
  } catch (e) { console.error('[cron] cost reset failed', e.message); }
});

// Weekly progress email — every Monday 9am
cron.schedule('0 9 * * 1', async () => {
  try {
    const { data: profiles } = await supabaseAdmin
      .from('profiles')
      .select('id, email, full_name, credits_used, plan')
      .eq('onboarding_completed', true);

    for (const p of profiles || []) {
      const { data: project } = await supabaseAdmin
        .from('projects').select('*').eq('user_id', p.id).limit(1).maybeSingle();
      if (!project) continue;

      const { data: tasks } = await supabaseAdmin
        .from('roadmap_progress').select('is_completed').eq('project_id', project.id);
      const tasksDone = (tasks || []).filter(t => t.is_completed).length;
      const tasksTotal = (tasks || []).length || 1;

      await email.send({
        to: p.email,
        subject: `Your week on ${project.project_name} — ${tasksDone}/${tasksTotal} done`,
        html: email.weeklyProgressEmail({
          fullName: p.full_name,
          project,
          month: 1,
          tasksDone,
          tasksTotal,
          creditsLeft: Math.max(0, 3 - (p.credits_used || 0)),
          ctaUrl: `${process.env.FRONTEND_URL}/dashboard`,
        }),
        userId: p.id, type: 'weekly_progress',
      });
      await supabaseAdmin.from('profiles')
        .update({ last_weekly_email_at: new Date().toISOString() }).eq('id', p.id);
    }
    console.log('[cron] weekly emails sent');
  } catch (e) { console.error('[cron] weekly email failed', e.message); }
});

// Churn-risk email — daily 10am
cron.schedule('0 10 * * *', async () => {
  try {
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const { data: profiles } = await supabaseAdmin
      .from('profiles')
      .select('id, email, full_name, last_weekly_email_at')
      .eq('plan', 'pro')
      .lt('last_weekly_email_at', sevenDaysAgo);

    for (const p of profiles || []) {
      const { data: project } = await supabaseAdmin
        .from('projects').select('*').eq('user_id', p.id).limit(1).maybeSingle();
      await email.send({
        to: p.email,
        subject: 'We miss you — quick win waiting in your dashboard',
        html: email.churnRiskEmail({
          fullName: p.full_name,
          project,
          ctaUrl: `${process.env.FRONTEND_URL}/dashboard`,
        }),
        userId: p.id, type: 'churn_risk',
      });
    }
    console.log('[cron] churn emails sent');
  } catch (e) { console.error('[cron] churn email failed', e.message); }
});

// ─── Start ───────────────────────────────────────────────
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`✅ BlogBooster API running on port ${PORT}`);
  console.log(`   ENV: ${process.env.NODE_ENV || 'development'}`);
  console.log(`   Layers: rateLimit ✓ cache ✓ hybrid ✓ circuitBreaker ✓ fairUse(ToS) ✓`);
});

module.exports = app;
