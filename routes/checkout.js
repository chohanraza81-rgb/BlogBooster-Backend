// Lemon Squeezy checkout URL generator
const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');

router.post('/checkout', requireAuth, async (req, res) => {
  try {
    const { cycle = 'monthly' } = req.body;

    const variantId = cycle === 'yearly'
      ? process.env.LEMON_YEARLY_VARIANT_ID
      : process.env.LEMON_PRO_VARIANT_ID;

    if (!variantId || !process.env.LEMON_STORE_ID) {
      return res.status(500).json({ error: 'Billing not configured' });
    }

    // Lemon Squeezy checkout URL with prefilled user data
    const params = new URLSearchParams({
      'checkout[email]': req.profile.email,
      'checkout[custom][user_id]': req.profile.id,
      'checkout[success_url]': `${process.env.FRONTEND_URL}/dashboard?upgraded=1`,
    });

    const url = `https://${process.env.LEMON_STORE_ID}.lemonsqueezy.com/checkout/buy/${variantId}?${params.toString()}`;

    res.json({ url });
  } catch (err) {
    console.error('[checkout]', err);
    res.status(500).json({ error: 'Checkout failed' });
  }
});

module.exports = router;
