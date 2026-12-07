// ============================================================
// BlogBooster API — PERSONAL TOOL MODE
// No Auth, No Limits, Pure Auto-Pilot Results
// ============================================================
require('dotenv').config();

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const cron = require('node-cron');

const { runAutoPilot } = require('./workers/autoWorker');
const { supabaseAdmin } = require('./config/supabase');

// ─── Validate required env vars ─────────────────────────────
const REQUIRED_ENV = [
  'SUPABASE_URL',
  'SUPABASE_SERVICE_KEY',
  'GEMINI_API_KEY',
  'DATAFORSEO_LOGIN',
  'DATAFORSEO_PASSWORD',
  'ADMIN_USER_ID',
];

const missing = REQUIRED_ENV.filter((k) => !process.env[k]);
if (missing.length) {
  console.error('❌ Missing required env vars:');
  missing.forEach((k) => console.error(`   - ${k}`));
  console.error('   Add these in Railway → Variables, then redeploy.');
  process.exit(1);
}

const app = express();

// ─── Middleware ─────────────────────────────────────────────
app.use(helmet());
app.use(cors({ origin: '*' })); // Open CORS for personal testing
app.use(express.json({ limit: '10mb' }));

// ─── Health Check ───────────────────────────────────────────
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    mode: 'PERSONAL_TOOL',
    time: new Date().toISOString(),
    adminId: process.env.ADMIN_USER_ID,
    message: 'Auto Pilot is ready. Trigger it at /api/run-now',
  });
});

// ─── 🚀 MANUAL TRIGGER (Test karne ke liye) ─────────────────
app.get('/api/run-now', async (req, res) => {
  // 1. Respond immediately so browser doesn't timeout
  res.json({
    status: 'started',
    message: '🚀 Auto Pilot started in background. Check Railway logs for live progress. Isme 2-3 minute lag sakte hain.',
  });

  // 2. Run the worker in background (Fire & Forget)
  try {
    console.log('--- MANUAL TRIGGER RECEIVED ---');
    await runAutoPilot();
  } catch (err) {
    console.error('[AutoPilot] Manual run failed:', err);
  }
});

// ─── 🕒 CRON JOB (Raat 2 baje khud chalega) ─────────────────
cron.schedule('0 2 * * *', async () => {
  console.log('--- CRON TRIGGER: 2AM ---');
  try {
    await runAutoPilot();
  } catch (err) {
    console.error('[AutoPilot] Cron run failed:', err);
  }
});

// ─── Error Handler ──────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({ error: 'Route not found' });
});

app.use((err, req, res, next) => {
  console.error('[error]', err.message);
  res.status(500).json({ error: err.message });
});

// ─── Start Server ───────────────────────────────────────────
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log('');
  console.log('╔══════════════════════════════════════════════════╗');
  console.log('║  🚀 BlogBooster — PERSONAL TOOL MODE             ║');
  console.log('╚══════════════════════════════════════════════════╝');
  console.log(`   Port:      ${PORT}`);
  console.log(`   Admin ID:  ${process.env.ADMIN_USER_ID}`);
  console.log(`   Cron:      Active (Daily at 2:00 AM)`);
  console.log(`   Trigger:   GET /api/run-now`);
  console.log('');
});
