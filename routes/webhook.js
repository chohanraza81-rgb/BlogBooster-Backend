const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const { supabaseAdmin } = require('../config/supabase');

// NOTE: this route must receive RAW body for signature verification.
// We use express.raw() here, not express.json().

router.post('/webhook',
  express.raw({ type: 'application/json' }),
  async (req, res) => {
    try {
      const signature = req.headers['x-signature'] || '';
      const secret = process.env.LEMON_WEBHOOK_SECRET;

      if (!secret) {
        console.error('[webhook] LEMON_WEBHOOK_SECRET missing');
        return res.status(500).json({ error: 'Webhook secret not configured' });
      }

      const hmac = crypto.createHmac('sha256', secret);
      const digest = Buffer.from(hmac.update(req.body).digest('hex'), 'utf8');
      const sigBuffer = Buffer.from(signature, 'utf8');

      if (digest.length !== sigBuffer.length || !crypto.timingSafeEqual(digest, sigBuffer)) {
        console.warn('[webhook] Invalid signature');
        return res.status(401).json({ error: 'Invalid signature' });
      }

      const payload = JSON.parse(req.body.toString());
      const eventName = payload?.meta?.event_name;
      const data = payload?.data?.attributes;

      console.log(`[webhook] ${eventName}`, payload?.data?.id);

      // Extract user ID from custom data
      const userId = payload?.meta?.custom_data?.user_id
                  || data?.first_order_item?.product_options?.user_id;

      if (!userId) {
        console.warn('[webhook] No user_id in webhook');
        return res.status(200).json({ ok: true, note: 'no user_id' });
      }

      switch (eventName) {
        case 'order_created':
        case 'subscription_created': {
          await supabaseAdmin.from('profiles').update({
            plan: 'pro',
            is_paid: true,
            monthly_cost_usd: 0,
          }).eq('id', userId);
          console.log(`[webhook] User ${userId} upgraded to Pro`);
          break;
        }
        case 'subscription_cancelled':
        case 'subscription_expired': {
          await supabaseAdmin.from('profiles').update({
            plan: 'free',
            is_paid: false,
          }).eq('id', userId);
          console.log(`[webhook] User ${userId} downgraded to Free`);
          break;
        }
        case 'subscription_payment_failed': {
          await supabaseAdmin.from('profiles').update({
            plan: 'free',
            is_paid: false,
          }).eq('id', userId);
          console.log(`[webhook] User ${userId} payment failed — downgraded`);
          break;
        }
        default:
          console.log(`[webhook] Unhandled event: ${eventName}`);
      }

      res.json({ ok: true, received: true });
    } catch (err) {
      console.error('[webhook] error:', err);
      res.status(500).json({ error: err.message });
    }
  }
);

module.exports = router;
