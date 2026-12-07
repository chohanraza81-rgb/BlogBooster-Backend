// ============================================================
// BlogBooster API — Main Server (FINAL — Phase A1)
// ============================================================
// Stack:
//   - Express (routes + middleware)
//   - Supabase (Auth + DB, JWT verification)
//   - Gemini Flash/Pro (AI, hybrid routing)
//   - Imagen 3 (Pinterest images)
//   - DataForSEO (keywords, SERP, crawl — cached)
//   - Lemon Squeezy (checkout + webhook signature verify)
//   - Resend (transactional email + retention)
//
// Auto Worker System:
//   - Job queue (content_queue table)
//   - Opportunity Engine (runs 2am daily)
//   - Poll queue every minute
//   - Concurrency: 3 jobs in parallel
//
// Layers:
//   1. Rate limiting (silent per-user)
//   2. Caching (30d keywords, 7d competitor, 24h scans)
//   3. Hybrid Gemini (Flash bulk / Pro analysis / Imagen)
//   4. Cost circuit breaker ($12 cap → silent 12s delay)
//   5. Fair use policy (ToS legal safety net)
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
const { startWorkers } = require('./workers');

// ─── Validate required env vars at boot ─────────────────────
const REQUIRED_ENV = [
  'SUPABASE_URL',
  'SUPABASE_SERVICE_KEY',
  'GEMINI_API_KEY',
  'DATAFORSEO_LOGIN',
  'DATAFORSEO_PASSWORD',
  'LEMON_WEBHOOK_SECRET',
  'LEMON_STORE_ID',
  'LEMON_PRO_VARIANT_ID',
];

const missing = REQUIRED_ENV.filter((k) => !process.env[k]);
if (missing.length) {
  console.error('❌ Missing required env vars:');
  missing.forEach((k) => console.error(`   - ${k}`));
  console.error('   Add these in Railway → Variables, then redeploy.');
  process.exit(1);
}

const app = express();

// ─── Trust proxy (Railway sits behind a proxy) ──────────────
app.set('trust proxy', 1);

// ─── Security headers ───────────────────────────────────────
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: false,
  })
);

// ─── CORS ───────────────────────────────────────────────────
const allowedOrigins = (process.env.FRONTEND_URL || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow server-to-server (no origin) and listed origins
      if (!origin) return callback(null, true);
      if (allowedOrigins.length === 0 || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error(`CORS blocked for origin: ${origin}`));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);

// ============================================================
// ⚠️ CRITICAL ORDER:
//   1. Lemon webhook with RAW body FIRST (before express.json)
//   2. Global JSON parser AFTER
//   3. All other routes after JSON parser
// ============================================================

// ─── Lemon webhook (RAW body required for HMAC verification) ─
app.use('/api/lemon', require('./routes/webhook'));

// ─── Global JSON parser ─────────────────────────────────────
app.use(express.json({ limit: '2mb' }));

// ─── Global IP rate limiter (outer shield) ──────────────────
app.use(
  rateLimit({
    windowMs: 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many requests. Please slow down.' },
  })
);

// ─── Health check ───────────────────────────────────────────
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'blogbooster-api',
    version: '1.1.0',
    phase: 'A1',
    env: process.env.NODE_ENV || 'development',
    time: new Date().toISOString(),
    routes: {
      user:           '/api/user/profile',
      dashboard:      '/api/dashboard/stats',
      adsense:        '/api/adsense/scan',
      article:        '/api/article/write',
      keywords:       '/api/keywords/find',
      competitor:     '/api/competitor/analyze',
      roadmap:        '/api/roadmap/generate',
      repurpose:      '/api/repurpose/generate',
      monetization:   '/api/monetization/generate',
      pinterest:      '/api/pinterest/generate',
      opportunities:  '/api/opportunities',
      chat:           '/api/chat',
      checkout:       '/api/lemon/checkout',
    },
    workers: {
      status: 'active',
      opportunity_engine: 'daily 2am',
      queue_poll: 'every minute',
      concurrency: 3,
    },
  });
});

// ─── Feature routes ─────────────────────────────────────────
app.use('/api/adsense',       require('./routes/adsense'));
app.use('/api/article',       require('./routes/article'));
app.use('/api/keywords',      require('./routes/keywords'));
app.use('/api/competitor',    require('./routes/competitor'));
app.use('/api/roadmap',       require('./routes/roadmap'));
app.use('/api/repurpose',     require('./routes/repurpose'));
app.use('/api/monetization',  require('./routes/monetization'));
app.use('/api/dashboard',     require('./routes/dashboard'));
app.use('/api/user',          require('./routes/user'));
app.use('/api/chat',          require('./routes/chat'));
app.use('/api/pinterest',     require('./routes/pinterest'));

// ─── Auto Worker routes (Phase A1) ──────────────────────────
app.use('/api/opportunities', require('./routes/opportunities'));

// ─── Lemon checkout (JSON route, AFTER express.json) ────────
app.use('/api/lemon', require('./routes/checkout'));

// ─── 404 handler ────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({
    error: 'Route not found',
    path: req.originalUrl,
    method: req.method,
  });
});

// ─── Central error handler ──────────────────────────────────
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  console.error('[error]', {
    message: err.message,
    path: req.originalUrl,
    method: req.method,
    userId: req.profile?.id,
    stack: process.env.NODE_ENV !== 'production' ? err.stack : undefined,
  });

  // Known error codes
  if (err.code === 'OUT_OF_CREDITS')
    return res.status(402).json({ error: err.message, code: 'OUT_OF_CREDITS' });
  if (err.code === 'PRO_REQUIRED')
    return res.status(403).json({ error: err.message, code: 'PRO_REQUIRED' });
  if (err.code === 'RATE_LIMITED')
    return res.status(429).json({ error: err.message, code: 'RATE_LIMITED' });
  if (err.code === '22P02' || err.name === 'CastError')
    return res.status(400).json({ error: 'Invalid request parameters' });
  if (err.message?.includes('CORS blocked'))
    return res.status(403).json({ error: 'Origin not allowed' });

  res.status(err.status || 500).json({
    error:
      process.env.NODE_ENV === 'production'
        ? 'Something went wrong'
        : err.message,
    code: err.code,
  });
});

// ============================================================
// CRON JOBS (System-level — separate from worker crons)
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

      const tasksDone = (tasks || []).filter((t) => t.is_completed).length;
      const tasksTotal = (tasks || []).length || 1;
      const currentMonth = tasks?.length
        ? Math.max(1, ...(tasks || []).map((t) => t.month))
        : 1;

      const result = await email.send({
        to: p.email,
        subject: `Your week on ${project.project_name} — ${tasksDone}/${tasksTotal} tasks done`,
        html: email.weeklyProgressEmail({
          fullName: p.full_name,
          project,
          month: currentMonth,
          tasksDone,
          tasksTotal,
          creditsLeft:
            p.plan === 'pro'
              ? 'unlimited'
              : Math.max(0, 3 - (p.credits_used || 0)),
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
    const sevenDaysAgo = new Date(
      Date.now() - 7 * 24 * 60 * 60 * 1000
    ).toISOString();

    const { data: profiles } = await supabaseAdmin
      .from('profiles')
      .select('id, email, full_name, last_weekly_email_at')
      .eq('plan', 'pro')
      .lt('last_weekly_email_at', sevenDaysAgo);

    let sent = 0;
    for (const p of profiles || []) {
      // Skip if churn email sent in last 7 days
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
  console.log('');
  console.log('╔══════════════════════════════════════════════════╗');
  console.log('║  ✅ BlogBooster API — Phase A1 (Auto Workers)    ║');
  console.log('╚══════════════════════════════════════════════════╝');
  console.log(`   Port:        ${PORT}`);
  console.log(`   Env:         ${process.env.NODE_ENV || 'development'}`);
  console.log(`   CORS:        ${allowedOrigins.join(', ') || '(all)'}`);
  console.log(`   Cost cap:    $${process.env.USER_MONTHLY_COST_CAP || 12}/user/month`);
  console.log('');
  console.log('   Layers active:');
  console.log('     ✓ Rate limiting (silent per-user)');
  console.log('     ✓ Caching (30d kw, 7d comp, 24h scan)');
  console.log('     ✓ Hybrid AI (Flash + Pro + Imagen)');
  console.log('     ✓ Cost circuit breaker (silent delay)');
  console.log('     ✓ Fair use policy (ToS backed)');
  console.log('');
  console.log('   Routes: 14 mounted');
  console.log('     • /api/user, /api/dashboard, /api/adsense');
  console.log('     • /api/article, /api/keywords, /api/competitor');
  console.log('     • /api/roadmap, /api/repurpose, /api/monetization');
  console.log('     • /api/pinterest, /api/chat');
  console.log('     • /api/opportunities ← NEW (Phase A1)');
  console.log('     • /api/lemon (webhook + checkout)');
  console.log('');

  // ─── Start auto worker system ─────────────────────────────
  // This registers worker crons (queue poll + nightly jobs)
  startWorkers();
});

// ─── Graceful shutdown (Railway sends SIGTERM) ──────────────
process.on('SIGTERM', () => {
  console.log('[shutdown] SIGTERM received — closing server gracefully');
  server.close(() => {
    console.log('[shutdown] server closed');
    process.exit(0);
  });
  setTimeout(() => {
    console.error('[shutdown] forcing exit after timeout');
    process.exit(1);
  }, 10000);
});

process.on('SIGINT', () => {
  console.log('[shutdown] SIGINT received');
  server.close(() => process.exit(0));
});

process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection]', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[uncaughtException]', err);
  if (process.env.NODE_ENV === 'production') {
    setTimeout(() => process.exit(1), 1000);
  }
});

module.exports = app;
