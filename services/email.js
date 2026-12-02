const { Resend } = require('resend');
const { supabaseAdmin } = require('../config/supabase');

if (!process.env.RESEND_API_KEY) {
  console.warn('[email] RESEND_API_KEY missing — email disabled');
}
const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null;
const FROM = process.env.EMAIL_FROM || 'noreply@blogbooster.app';

async function send({ to, subject, html, userId, type }) {
  if (!resend) return { ok: false, reason: 'email_disabled' };
  try {
    await resend.emails.send({ from: FROM, to, subject, html });
    await supabaseAdmin.from('email_logs').insert({
      user_id: userId, email_type: type, subject,
    });
    return { ok: true };
  } catch (err) {
    console.error('[email.send]', err);
    return { ok: false, error: err.message };
  }
}

function weeklyProgressEmail({ fullName, project, month, tasksDone, tasksTotal, creditsLeft, ctaUrl }) {
  return `
    <div style="font-family:Inter,sans-serif;max-width:560px;margin:auto">
      <h2>Hey ${fullName || 'there'} 👋</h2>
      <p>Here's your weekly progress on <b>${project.project_name}</b>:</p>
      <ul>
        <li><b>Month ${month} of 6</b> — ${tasksDone}/${tasksTotal} tasks complete</li>
        <li><b>${creditsLeft}</b> free credits left</li>
      </ul>
      <p>Keep the momentum going. Your next task is waiting in your dashboard.</p>
      <a href="${ctaUrl}" style="display:inline-block;background:#10B981;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:600">Open Dashboard →</a>
      <p style="color:#94a3b8;font-size:12px;margin-top:32px">
        You're receiving this because you signed up for BlogBooster.
        <a href="${ctaUrl}/settings">Manage emails</a>
      </p>
    </div>
  `;
}

function milestoneEmail({ fullName, milestoneLabel, ctaUrl }) {
  return `
    <div style="font-family:Inter,sans-serif;max-width:560px;margin:auto">
      <h2>🎉 Milestone unlocked: ${milestoneLabel}</h2>
      <p>Nice work, ${fullName || 'there'}! You've reached an important step on your blog journey.</p>
      <a href="${ctaUrl}" style="display:inline-block;background:#10B981;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:600">See what's next →</a>
    </div>
  `;
}

function churnRiskEmail({ fullName, project, ctaUrl }) {
  return `
    <div style="font-family:Inter,sans-serif;max-width:560px;margin:auto">
      <h2>We miss you, ${fullName || 'there'} 👀</h2>
      <p>Your blog <b>${project?.project_name || 'project'}</b> hasn't had activity in 7 days. Every blog needs a little momentum.</p>
      <p>Here's a quick win: write one article today and keep the streak alive.</p>
      <a href="${ctaUrl}" style="display:inline-block;background:#10B981;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:600">Resume where I left off →</a>
    </div>
  `;
}

module.exports = { send, weeklyProgressEmail, milestoneEmail, churnRiskEmail };
