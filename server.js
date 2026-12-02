// ============================================================
// BlogBooster API — Main Server (Final)
// Layers: rateLimit → cache → hybrid AI → circuit breaker → fair-use
// ============================================================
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

// ─── Validate required env vars at boot ─────────────────────
const REQUIRED_ENV = [
  'SUPABASE_URL',
  'SUPABASE_SERVICE_KEY',
  'GEMINI_API_KEY',
  'DATAFORSEO_LOGIN',
  'DATAFORSEO_PASSWORD',
  'LEMON_WEBHOOK_SECRET',
];
const missing = REQUIRED_ENV.filter(k => !process.env[k]);
if (missing.length) {
  console.error('❌ Missing required env vars:', missing.join(', '));
  process.exit(1);
}

const app = express();

// ─── Trust proxy (Railway sits behind a proxy) ──────────────
app.set('trust proxy', 1);

// ─── Security headers ───────────────────────────────────────
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));

// ─── CORS ───────────────────────────────────────────────────
const allowedOrigins = (process.env.FRONTEND_URL || '')
  .split(',')
  .map(s => s.trim())
  .filter(Boolean);

app.use(cors({
  origin: (origin, callback) => {
    // Allow server-to-server (no origin) and allowed list
    if (!origin) return callback(null, true);
    if (allowedOrigins.length === 0 || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    return callback(new Error(`CORS blocked for origin: ${origin}`));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

// ============================================================
// ⚠️ CRITICAL ORDER:
// 1. Webhook route with RAW body FIRST (before express.json)
// 2. Global JSON parser AFTER
// ============================================================

// ─── Lemon Squeezy webhook (RAW body required for HMAC) ─────
app.use('/api/lemon', require('./routes/webhook'));

// ─── Global JSON parser (for all other routes) ──────────────
app.use(express.json({ limit: '2mb' }));

// ─── Global IP rate limiter (outer shield) ──────────────────
app.use(rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Slow down.' },
}));

// ─── Health check (no auth, no rate-limit layer) ────────────
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'blogbooster-api',
    version: '1.0.0',
    env: process.env.NODE_ENV || 'development',
    time: new Date().toISOString(),
  });
});

// ─── Feature routes (all verify JWT + layers internally) ────
app.use('/api/adsense',       require('./routes/adsense'));
app.use('/api/article',       require('./routes/article'));
app.use('/api/keywords',      require('./routes/keywords'));
app.use('/api/competitor',    require('./routes/competitor'));
app.use('/api/roadmap',       require('./routes/roadmap'));
app.use('/api/repurpose',     require('./routes/repurpose'));
app.use('/api/monetization',  require('./routes/monetization'));
app.use('/api/dashboard',     require('./routes/dashboard'));
app.use('/api/user',          require('./routes/user'));

// ─── 404 handler ────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({ error: 'Route not found', path: req.originalUrl });
});

// ─── Central error handler ──────────────────────────────────
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error('[error]', {
    message: err.message,
    path: req.originalUrl,
    method: req.method,
    userId: req.profile?.id,
  });

  // Known error shapes
  if (err.code === 'OUT_OF_CREDITS') {
    return res.status(402).json({ error: err.message, code: 'OUT_OF_CREDITS' });
  }
  if (err.code === 'PRO_REQUIRED') {
    return res.status(403).json({ error: err.message, code: 'PRO_REQUIRED' });
  }
  if (err.code === 'RATE_LIMITED') {
    return res.status(429).json({ error: err.message, code: 'RATE_LIMITED' });
  }
  if (err.code === '22P02' || err.name === 'CastError') {
    return res.status(400).json({ error: 'Invalid request parameters' });
  }

  res.status(err.status || 500).json({
    error: process.env.NODE_ENV === 'production'
      ? 'Something went wrong'
      : err.message,
    code: err.code,
  });
});

// ============================================================
// CRON JOBS
// ============================================================

// 1. Cleanup stale rate-limit buckets — hourly
cron.schedule('0 * * * *', async () => {
  try {
    await cleanupOldBuckets();
    console.log('[cron] rate-limit buckets cleaned');
  } catch (e) {
    console.error('[cron] bucket cleanup failed:', e.message);
  }
});

// 2. Cleanup expired cache entries — daily 3am
cron.schedule('0 3 * * *', async () => {
  try {
    await cache.cleanup();
    console.log('[cron] cache entries cleaned');
  } catch (e) {
    console.error('[cron] cache cleanup failed:', e.message);
  }
});

// 3. Reset monthly API cost counters — 1st of month, 00:05
cron.schedule('5 0 1 * *', async () => {
  try {
    await supabaseAdmin.rpc('reset_monthly_costs');
    console.log('[cron] monthly cost counters reset');
  } catch (e) {
    console.error('[cron] monthly cost reset failed:', e.message);
  }
});

// 4. Weekly progress email — every Monday 9am
cron.schedule('0 9 * * 1', async () => {
  try {
    const { data: profiles } = await supabaseAdmin
      .from('profiles')
      .select('id, email, full_name, credits_used, plan')
      .eq('onboarding_completed', true);

    let sent = 0;
    for (const p of profiles || []) {
      const { data: project } = await supabaseAdmin
        .from('projects')
        .select('id, project_name')
        .eq('user_id', p.id)
        .limit(1)
        .maybeSingle();
      if (!project) continue;

      const { data: tasks } = await supabaseAdmin
        .from('roadmap_progress')
        .select('month, is_completed')
        .eq('project_id', project.id);

      const tasksDone = (tasks || []).filter(t => t.is_completed).length;
      const tasksTotal = (tasks || []).length || 1;
      const currentMonth = Math.max(1, ...(tasks || []).map(t => t.month));

      const result = await email.send({
        to: p.email,
        subject: `Your week on ${project.project_name} — ${tasksDone}/${tasksTotal} tasks done`,
        html: email.weeklyProgressEmail({
          fullName: p.full_name,
          project,
          month: currentMonth,
          tasksDone,
          tasksTotal,
          creditsLeft: p.plan === 'pro' ? 'unlimited' : Math.max(0, 3 - (p.credits_used || 0)),
          ctaUrl: `${process.env.FRONTEND_URL}/dashboard`,
        }),
        userId: p.id,
        type: 'weekly_progress',
      });

      if (result.ok) {
        sent++;
        await supabaseAdmin
          .from('profiles')
          .update({ last_weekly_email_at: new Date().toISOString() })
          .eq('id', p.id);
      }
    }
    console.log(`[cron] weekly emails sent: ${sent}`);
  } catch (e) {
    console.error('[cron] weekly email failed:', e.message);
  }
});

// 5. Churn-risk email — daily 10am
cron.schedule('0 10 * * *', async () => {
  try {
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const { data: profiles } = await supabaseAdmin
      .from('profiles')
      .select('id, email, full_name, last_weekly_email_at')
      .eq('plan', 'pro')
      .lt('last_weekly_email_at', sevenDaysAgo);

    let sent = 0;
    for (const p of profiles || []) {
      // Skip if we already sent a churn email in the last 7 days
      const { data: recent } = await supabaseAdmin
        .from('email_logs')
        .select('id')
        .eq('user_id', p.id)
        .eq('email_type', 'churn_risk')
        .gte('sent_at', sevenDaysAgo)
        .limit(1);
      if (recent && recent.length > 0) continue;

      const { data: project } = await supabaseAdmin
        .from('projects')
        .select('project_name')
        .eq('user_id', p.id)
        .limit(1)
        .maybeSingle();

      const result = await email.send({
        to: p.email,
        subject: 'We miss you — a quick win is waiting in your dashboard',
        html: email.churnRiskEmail({
          fullName: p.full_name,
          project,
          ctaUrl: `${process.env.FRONTEND_URL}/dashboard`,
        }),
        userId: p.id,
        type: 'churn_risk',
      });
      if (result.ok) sent++;
    }
    console.log(`[cron] churn emails sent: ${sent}`);
  } catch (e) {
    console.error('[cron] churn email failed:', e.message);
  }
});

// ============================================================
// START SERVER
// ============================================================
const PORT = parseInt(process.env.PORT, 10) || 5000;

const server = app.listen(PORT, () => {
  console.log(`✅ BlogBooster API running on port ${PORT}`);
  console.log(`   ENV: ${process.env.NODE_ENV || 'development'}`);
  console.log(`   CORS origins: ${allowedOrigins.join(', ') || '(all)'}`);
  console.log(`   Layers: rateLimit ✓ cache ✓ hybrid-AI ✓ circuitBreaker ✓ fairUse ✓`);
  console.log(`   Cron: buckets/hour ✓ cache/day ✓ costs/month ✓ emails/week ✓ churn/day ✓`);
});

// ─── Graceful shutdown (Railway sends SIGTERM) ──────────────
process.on('SIGTERM', () => {
  console.log('[shutdown] SIGTERM received — closing server');
  server.close(() => {
    console.log('[shutdown] server closed');
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000);
});

process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection]', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[uncaughtException]', err);
});

module.exports = app;
