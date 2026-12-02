// Supabase admin client (service role — full access, backend only)
const { createClient } = require('@supabase/supabase-js');
const ws = require('ws');

if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_KEY) {
  throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_KEY in env');
}

const supabaseAdmin = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY,
  {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
    // ─── Required for Node.js < 22 ──────────────────────
    // supabase-js v2.55+ needs explicit WebSocket transport
    // because Node 20 lacks native WebSocket support.
    realtime: {
      transport: ws,
    },
  }
);

module.exports = { supabaseAdmin };
