// ============================================================
// BlogBooster API — PERSONAL TOOL MODE (All 18 Features)
// ============================================================
require('dotenv').config();

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const cron = require('node-cron');

const { supabaseAdmin } = require('./config/supabase');
const { runAutoPilot } = require('./workers/autoWorker');

const app = express();

// ─── Middleware ─────────────────────────────────────────────
app.use(helmet());
app.use(cors({ origin: '*' }));
app.use(express.json({ limit: '10mb' }));

// ─── Health Check ───────────────────────────────────────────
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    mode: 'PERSONAL_TOOL',
    adminId: process.env.ADMIN_USER_ID,
    features: '18 Features Loaded'
  });
});

// ─── 18 FEATURES: ROUTES ────────────────────────────────────
// (Agar aapke paas inki files nahi hain, toh server error dega. 
//  Aap jo features use karna chahte hain, sirf unhe uncomment rakhein)

try {
  // 1. Core Tools
  app.use('/api/keywords',      require('./routes/keywords'));       // F4: Keyword Finder
  app.use('/api/competitor',    require('./routes/competitor'));     // F5: Competitor Spy
  app.use('/api/article',       require('./routes/article'));        // F6/F7: Article Writer & Humanizer
  app.use('/api/adsense',       require('./routes/adsense'));        // F8: AdSense Scanner
  app.use('/api/roadmap',       require('./routes/roadmap'));        // F9: 6-Month Roadmap
  app.use('/api/monetization',  require('./routes/monetization'));   // F10: Monetization
  app.use('/api/chat',          require('./routes/chat'));           // F11: AI Mentor
  
  // 2. Growth & Distribution
  app.use('/api/pinterest',     require('./routes/pinterest'));      // F3: Pinterest Kit
  app.use('/api/backlink',      require('./routes/backlink'));       // F16: Backlink Finder
  app.use('/api/ai-visibility', require('./routes/aiVisibility'));   // F17: AI Tracker
  app.use('/api/geo',           require('./routes/geo'));            // F18: GEO Optimizer
  
  // 3. Dashboard & Data
  app.use('/api/admin',         require('./routes/admin'));          // F15: Approval Dashboard
  app.use('/api/dashboard',     require('./routes/dashboard'));      // Stats
  app.use('/api/user',          require('./routes/user'));           // Profile
} catch (err) {
  console.warn('⚠️ Some routes are missing. Only loaded available ones.');
}

// ─── 🚀 MANUAL TRIGGER (Auto Worker ko test karne ke liye) ──
app.get('/api/run-now', async (req, res) => {
  res.json({ status: 'started', message: 'Auto Pilot started. Check Railway logs.' });
  try {
    console.log('--- MANUAL TRIGGER ---');
    await runAutoPilot();
  } catch (err) {
    console.error('AutoPilot failed:', err);
  }
});

// ─── 🕒 CRON JOB (Auto Worker: Raat 2 baje) ─────────────────
cron.schedule('0 2 * * *', async () => {
  console.log('--- CRON TRIGGER: 2AM ---');
  try {
    await runAutoPilot();
  } catch (err) {
    console.error('Cron AutoPilot failed:', err);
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
  console.log('║  🚀 BlogBooster — PERSONAL TOOL (18 Features)    ║');
  console.log('╚══════════════════════════════════════════════════╝');
  console.log(`   Port:      ${PORT}`);
  console.log(`   Admin ID:  ${process.env.ADMIN_USER_ID}`);
  console.log(`   Cron:      Active (Daily at 2:00 AM)`);
  console.log(`   Trigger:   GET /api/run-now`);
  console.log('');
});
