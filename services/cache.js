// Layer 2: Generic cache using Supabase cache_entries table.
const { supabaseAdmin } = require('../config/supabase');

async function get(cacheKey) {
  try {
    const { data } = await supabaseAdmin
      .from('cache_entries')
      .select('value, expires_at')
      .eq('cache_key', cacheKey)
      .maybeSingle();

    if (!data) return null;
    if (new Date(data.expires_at) < new Date()) {
      // expired — delete async
      supabaseAdmin.from('cache_entries').delete().eq('cache_key', cacheKey).then();
      return null;
    }
    return data.value;
  } catch (err) {
    console.error('[cache.get]', err);
    return null;
  }
}

async function set(cacheKey, value, ttlSeconds) {
  try {
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();
    await supabaseAdmin.from('cache_entries').upsert({
      cache_key: cacheKey,
      value,
      expires_at: expiresAt,
    }, { onConflict: 'cache_key' });
  } catch (err) {
    console.error('[cache.set]', err);
  }
}

async function cleanup() {
  await supabaseAdmin.from('cache_entries')
    .delete().lt('expires_at', new Date().toISOString());
}

module.exports = { get, set, cleanup };
