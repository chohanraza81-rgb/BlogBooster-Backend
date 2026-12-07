// ============================================================
// BlogBooster API — PERSONAL TOOL MODE (Manual Control)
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

// ─── Dashboard Data (Frontend ke liye) ──────────────────────
app.get('/api/admin/results', async (req, res) => {
  try {
    const ADMIN_ID = process.env.ADMIN_USER_ID;
    
    const [opps, arts, pins] = await Promise.all([
      supabaseAdmin.from('opportunities').select('*').eq('user_id', ADMIN_ID).order('created_at', { ascending: false }).limit(10),
      supabaseAdmin.from('articles').select('*').eq('user_id', ADMIN_ID).order('created_at', { ascending: false }).limit(10),
      supabaseAdmin.from('pinterest_kits').select('*').eq('user_id', ADMIN_ID).order('created_at', { ascending: false }).limit(10)
    ]);

    res.json({
      opportunities: opps.data || [],
      articles: arts.data || [],
      pinterest: pins.data || []
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── 18 FEATURES: ROUTES ────────────────────────────────────
try {
  app.use('/api/keywords',      require('./routes/keywords'));
  app.use('/api/competitor',    require('./routes/competitor'));
  app.use('/api/article',       require('./routes/article'));
  app.use('/api/adsense',       require('./routes/adsense'));
  app.use('/api/roadmap',       require('./routes/roadmap'));
  app.use('/api/monetization',  require('./routes/monetization'));
  app.use('/api/chat',          require('./routes/chat'));
  app.use('/api/pinterest',     require('./routes/pinterest'));
} catch (err) {
  console.warn('⚠️ Some feature routes are missing. Skipping them.');
}

// ─── 🚀 MANUAL TRIGGER (Frontend se Niche & Topic receive karega) ──
app.post('/api/run-now', async (req, res) => {
  const { niche, topic } = req.body;
  
  res.json({ status: 'started', message: 'Auto Pilot started. Check Railway logs.' });
  
  try {
    console.log('--- MANUAL TRIGGER RECEIVED ---');
    // Worker ko custom niche aur topic bhej rahe hain
    await runAutoPilot(niche, topic);
  } catch (err) {
    console.error('AutoPilot failed:', err);
  }
});

// ─── 🕒 CRON JOB (Auto Worker: Raat 2 baje bina niche ke chalega) ──
cron.schedule('0 2 * * *', async () => {
  console.log('--- CRON TRIGGER: 2AM ---');
  try {
    await runAutoPilot(); // Khali bhej rahe hain taake DB se uthaye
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
  console.log('║  🚀 BlogBooster — PERSONAL TOOL (Command Center) ║');
  console.log('╚══════════════════════════════════════════════════╝');
  console.log(`   Port:      ${PORT}`);
  console.log(`   Admin ID:  ${process.env.ADMIN_USER_ID}`);
  console.log(`   Trigger:   POST /api/run-now`);
  console.log('');
});
