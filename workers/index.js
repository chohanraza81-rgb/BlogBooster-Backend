// ============================================================
// Worker Orchestrator
// Polls content_queue every minute → dispatches jobs.
// Cron triggers:
//   2am daily  → enqueue opportunity_engine for all active users
//   3am daily  → enqueue article_generation for approved opportunities
//   4am daily  → enqueue pinterest_kit for new articles
//   Monday 5am → enqueue backlink_finder
// ============================================================
const cron = require('node-cron');
const { supabaseAdmin } = require('../config/supabase');
const jobQueue = require('../services/jobQueue');
const opportunityEngine = require('./opportunityEngine');
const { WORKERS } = require('../config/constants');

// ─── Job dispatcher ────────────────────────────────────────
const HANDLERS = {
  opportunity_engine: async (job) => {
    const projectId = job.input?.projectId || job.project_id;
    const result = await opportunityEngine.runForUser(job.user_id, projectId);
    return { outputId: null, result };
  },
  // article_generation, pinterest_kit, backlink_finder
  // will be added in Phase A2/A3
};

let isPolling = false;
let activeJobs = 0;

async function pollQueue() {
  if (isPolling) return;
  isPolling = true;
  try {
    while (activeJobs < WORKERS.WORKER_CONCURRENCY) {
      const job = await jobQueue.claimNextJob();
      if (!job) break;

      activeJobs++;
      const handler = HANDLERS[job.job_type];

      if (!handler) {
        await jobQueue.markFailed(job.id, `No handler for job_type=${job.job_type}`);
        activeJobs--;
        continue;
      }

      // Fire-and-forget (track completion in background)
      (async () => {
        try {
          const { outputId } = (await handler(job)) || {};
          await jobQueue.markComplete(job.id, outputId);
        } catch (err) {
          console.error(`[worker] job ${job.id} failed:`, err.message);
          await jobQueue.markFailed(job.id, err.message);
        } finally {
          activeJobs--;
        }
      })();
    }
  } catch (err) {
    console.error('[worker] poll error:', err.message);
  } finally {
    isPolling = false;
  }
}

// ─── Enqueue helpers ──────────────────────────────────────

async function enqueueOpportunitiesForAllUsers() {
  try {
    const { data: users } = await supabaseAdmin
      .from('profiles')
      .select('id, plan, is_paid')
      .eq('onboarding_completed', true);

    let enqueued = 0;
    for (const user of users || []) {
      // Skip free users — workers are Pro-only (can be relaxed later)
      if (user.plan !== 'pro' && !user.is_paid) continue;

      // Skip if already queued today
      const has = await jobQueue.hasRecentJob(user.id, 'opportunity_engine', 20);
      if (has) continue;

      const { data: projects } = await supabaseAdmin
        .from('projects')
        .select('id')
        .eq('user_id', user.id)
        .limit(1);

      const projectId = projects?.[0]?.id;
      if (!projectId) continue;

      await jobQueue.enqueue({
        userId: user.id,
        projectId,
        jobType: 'opportunity_engine',
        input: { projectId },
      });
      enqueued++;
    }
    console.log(`[cron] enqueued opportunity_engine for ${enqueued} users`);
  } catch (err) {
    console.error('[cron] opportunity enqueue failed:', err.message);
  }
}

// ─── Start workers ────────────────────────────────────────

function startWorkers() {
  console.log('[workers] starting auto worker system');

  // 1. Poll queue every minute
  cron.schedule('* * * * *', () => {
    pollQueue().catch((e) => console.error('[worker] poll wrapper:', e.message));
  });

  // 2. Nightly: enqueue opportunities at 2am
  cron.schedule('0 2 * * *', async () => {
    console.log('[cron] 2am opportunity enqueue started');
    await enqueueOpportunitiesForAllUsers();
  });

  // 3. Article generation: will be added in Phase A2 at 3am
  // 4. Pinterest: will be added in Phase A2 at 4am
  // 5. Backlink: will be added in Phase A3 at Monday 5am

  // 4. Cleanup completed jobs older than 7 days
  cron.schedule('0 5 * * *', async () => {
    try {
      const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
      await supabaseAdmin
        .from('content_queue')
        .delete()
        .in('status', ['completed', 'failed'])
        .lt('completed_at', cutoff);
      console.log('[cron] old jobs cleaned');
    } catch (e) {
      console.error('[cron] job cleanup failed:', e.message);
    }
  });

  console.log('[workers] crons registered:');
  console.log('  ✓ every minute: poll queue');
  console.log('  ✓ 2am daily: opportunity engine');
  console.log('  ✓ 5am daily: job cleanup');
}

module.exports = { startWorkers, pollQueue, enqueueOpportunitiesForAllUsers };
