// ============================================================
// BlogBooster API — Main Server (FINAL)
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
  'LEMON_STORE_ID',
  'LEMON_PRO_VARIANT_ID',
];

const missing = REQUIRED_ENV.filter((k) => !process.env[k]);
if (missing.length) {
  console.error('❌ Missing required env vars:');
  missing.forEach((k) => console.error(`   - ${k}`));
  process.exit(1);
}

const app = express();

app.set('trust proxy', 1);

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
// CRITICAL ORDER:
//   1. Lemon webhook with RAW body FIRST
//   2. Global JSON parser AFTER
// ============================================================

app.use('/api/lemon', require('./routes/webhook'));

app.use(express.json({ limit: '2mb' }));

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
    version: '1.0.0',
    env: process.env.NODE_ENV || 'development',
    time: new Date().toISOString(),
    routes: {
      user: '/api/user/profile',
      dashboard: '/api/dashboard/stats',
      adsense: '/api/adsense/scan',
      article: '/api/article/write',
      keywords: '/api/keywords/find',
      competitor: '/api/competitor/analyze',
      roadmap: '/api/roadmap/generate',
      repurpose: '/api/repurpose/generate',
      monetization: '/api/monetization/generate',
      chat: '/api/chat',
      checkout: '/api/lemon/checkout',
    },
  });
});

// ─── Feature routes (ALL mounted) ───────────────────────────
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
  });

  if (err.code === 'OUT_OF_CREDITS')
    return res.status(402).json({ error: err.message, code: 'OUT_OF_CREDITS' });
  if (err.code === 'PRO_REQUIRED')
    return res.status(403).json({ error: err.message, code: 'PRO_REQUIRED' });
  if (err.code === 'RATE_LIMITED')
    return res.status(429).json({ error: err.message, code: 'RATE_LIMITED' });
  if (err.code === '22P02' || err.name === 'CastError')
    return res.status(400).json({ error: 'Invalid request parameters' });

  res.status(err.status || 500).json({
    error: process.env.NODE_ENV === 'production' ? 'Something went wrong' : err.message,
    code: err.code,
  });
});

// ============================================================
// CRON JOBS
// ============================================================
cron.schedule('0 * * * *', async () => {
  try { await cleanupOldBuckets(); } catch (e) { console.error('[cron]', e.message); }
});
cron.schedule('0 3 * * *', async () => {
  try { await cache.cleanup(); } catch (e) { console.error('[cron]', e.message); }
});
cron.schedule('5 0 1 * *', async () => {
  try { await supabaseAdmin.rpc('reset_monthly_costs'); } catch (e) { console.error('[cron]', e.message); }
});
cron.schedule('0 9 * * 1', async () => {
  try {
    const { data: profiles } = await supabaseAdmin
      .from('profiles')
      .select('id, email, full_name, credits_used, plan')
      .eq('onboarding_completed', true);
    let sent = 0;
    for (const p of profiles || []) {
      const { data: project } = await supabaseAdmin
        .from('projects').select('id, project_name')
        .eq('user_id', p.id).limit(1).maybeSingle();
      if (!project) continue;
      const { data: tasks } = await supabaseAdmin
        .from('roadmap_progress').select('month, is_completed')
        .eq('project_id', project.id);
      const tasksDone = (tasks || []).filter((t) => t.is_completed).length;
      const tasksTotal = (tasks || []).length || 1;
      const result = await email.send({
        to: p.email,
        subject: `Your week on ${project.project_name} — ${tasksDone}/${tasksTotal} tasks done`,
        html: email.weeklyProgressEmail({
          fullName: p.full_name,
          project,
          month: 1,
          tasksDone,
          tasksTotal,
          creditsLeft: p.plan === 'pro' ? 'unlimited' : Math.max(0, 3 - (p.credits_used || 0)),
          ctaUrl: `${process.env.FRONTEND_URL}/dashboard`,
        }),
        userId: p.id,
        type: 'weekly_progress',
      });
      if (result.ok) sent++;
    }
    console.log(`[cron] weekly emails: ${sent}`);
  } catch (e) { console.error('[cron] weekly:', e.message); }
});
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
        .from('projects').select('project_name')
        .eq('user_id', p.id).limit(1).maybeSingle();
      await email.send({
        to: p.email,
        subject: 'We miss you — a quick win is waiting',
        html: email.churnRiskEmail({
          fullName: p.full_name,
          project,
          ctaUrl: `${process.env.FRONTEND_URL}/dashboard`,
        }),
        userId: p.id,
        type: 'churn_risk',
      });
    }
  } catch (e) { console.error('[cron] churn:', e.message); }
});

// ============================================================
// START
// ============================================================
const PORT = parseInt(process.env.PORT, 10) || 5000;

const server = app.listen(PORT, () => {
  console.log(`✅ BlogBooster API running on port ${PORT}`);
  console.log(`   Env: ${process.env.NODE_ENV || 'development'}`);
  console.log(`   CORS: ${allowedOrigins.join(', ') || '(all)'}`);
  console.log(`   Routes: 12 mounted`);
});

process.on('SIGTERM', () => {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10000);
});
process.on('unhandledRejection', (r) => console.error('[unhandledRejection]', r));
process.on('uncaughtException', (e) => {
  console.error('[uncaughtException]', e);
  if (process.env.NODE_ENV === 'production') setTimeout(() => process.exit(1), 1000);
});

module.exports = app;
