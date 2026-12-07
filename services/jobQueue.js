// ============================================================
// Auto Worker Job Queue
// Central queue for background jobs:
//   - opportunity_engine
//   - article_generation
//   - pinterest_kit
//   - backlink_finder
//   - adsense_scan
// ============================================================
const { supabaseAdmin } = require('../config/supabase');
const { WORKERS } = require('../config/constants');

/**
 * Enqueue a new job.
 */
async function enqueue({
  userId,
  projectId,
  jobType,
  input = {},
  scheduledFor = null,
}) {
  const { data, error } = await supabaseAdmin
    .from('content_queue')
    .insert({
      user_id: userId,
      project_id: projectId,
      job_type: jobType,
      input,
      status: 'queued',
      scheduled_for: scheduledFor || new Date().toISOString(),
    })
    .select()
    .single();

  if (error) throw error;
  return data;
}

/**
 * Atomically claim the next available job.
 * Uses `select for update` skip locked pattern via Supabase RPC.
 * For simplicity, we use a two-step claim: select → update with status check.
 */
async function claimNextJob(workerId = 'default') {
  const { data: candidates, error } = await supabaseAdmin
    .from('content_queue')
    .select('*')
    .eq('status', 'queued')
    .lte('scheduled_for', new Date().toISOString())
    .order('created_at', { ascending: true })
    .limit(5);

  if (error || !candidates || candidates.length === 0) return null;

  for (const job of candidates) {
    const { data: claimed, error: claimErr } = await supabaseAdmin
      .from('content_queue')
      .update({
        status: 'running',
        started_at: new Date().toISOString(),
      })
      .eq('id', job.id)
      .eq('status', 'queued')
      .select()
      .maybeSingle();

    if (!claimErr && claimed) {
      console.log(`[queue] claimed job ${job.id} (${job.job_type}) for user ${job.user_id}`);
      return claimed;
    }
  }

  return null;
}

/**
 * Mark job completed with output.
 */
async function markComplete(jobId, outputId = null) {
  await supabaseAdmin
    .from('content_queue')
    .update({
      status: 'completed',
      output_id: outputId,
      completed_at: new Date().toISOString(),
    })
    .eq('id', jobId);
}

/**
 * Mark job failed.
 */
async function markFailed(jobId, errorMessage) {
  await supabaseAdmin
    .from('content_queue')
    .update({
      status: 'failed',
      error: String(errorMessage).slice(0, 1000),
      completed_at: new Date().toISOString(),
    })
    .eq('id', jobId);
}

/**
 * Get queue stats for a user.
 */
async function getQueueStats(userId) {
  const { data } = await supabaseAdmin
    .from('content_queue')
    .select('status')
    .eq('user_id', userId);

  const stats = { queued: 0, running: 0, completed: 0, failed: 0 };
  for (const row of data || []) {
    if (stats[row.status] !== undefined) stats[row.status]++;
  }
  return stats;
}

/**
 * Check if a job of this type already queued/running for user today.
 */
async function hasRecentJob(userId, jobType, hours = 24) {
  const since = new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();
  const { count } = await supabaseAdmin
    .from('content_queue')
    .select('*', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('job_type', jobType)
    .gte('created_at', since)
    .in('status', ['queued', 'running', 'completed']);
  return (count || 0) > 0;
}

module.exports = {
  enqueue,
  claimNextJob,
  markComplete,
  markFailed,
  getQueueStats,
  hasRecentJob,
};
