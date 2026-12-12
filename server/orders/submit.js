import crypto from 'crypto';
import { query, getClient } from '../../lib/db.js';
import { getAuthUser } from '../../lib/auth.js';
import { callSupplierForKey } from '../../lib/keylicense.js';
import { notifyNewOrder, notifyOrderDelivered } from '../../lib/discord.js';
import { deliverOrder } from '../../services/delivery.js';
import { processReferralRewardOnPurchase } from '../../lib/referral.js';
import { ensureRedeemCodesTable } from '../admin/redeem-codes.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  // Verify JWT user
  const user = await getAuthUser(req);
  if (!user) {
    return res.status(401).json({ success: false, message: 'Unauthorized. Please log in first.' });
  }

  const { product_id, plan_id, redeem_code, quantity } = req.body || {};
  const requestedQty = Math.max(1, Math.min(50, parseInt(quantity || '1', 10) || 1));

  // Check maintenance mode
  try {
    const maintCheck = await query("SELECT setting_value FROM settings WHERE setting_key = 'maintenance_mode' LIMIT 1");
    if (maintCheck.rows[0]?.setting_value === 'true') {
      return res.status(503).json({
        success: false,
        message: 'Store is temporarily under maintenance. Checkouts will resume shortly.'
      });
    }
  } catch (mErr) {}

  if (!product_id || !plan_id) {
    return res.status(400).json({ success: false, message: 'Product ID and Plan ID are required.' });
  }

  const client = await getClient();

  try {
    try { await client.query('BEGIN'); } catch (e) { /* mock: no-op */ }

    let effectivePlanId = parseInt(plan_id, 10);
    let orderQty = requestedQty;
    let appliedCoupon = null;
    let isFreePlan = false;
    let couponDiscountUsd = 0;

    if (redeem_code && String(redeem_code).trim()) {
      await ensureRedeemCodesTable();
      const cleanCoupon = String(redeem_code).trim().toUpperCase();
      const couponRes = await client.query(
        `SELECT rc.id, rc.code, rc.discount_type, rc.discount_value, rc.valid_until, rc.max_uses, rc.used_count, rc.status,
                rc.product_id, rc.plan_id, COALESCE(rc.reward_mode, 'discount') as reward_mode,
                tp.name as target_product_name, tpl.plan_name as target_plan_name
         FROM redeem_codes rc
         LEFT JOIN products tp ON rc.product_id = tp.id
         LEFT JOIN plans tpl ON rc.plan_id = tpl.id
         WHERE UPPER(rc.code) = $1
         LIMIT 1
         FOR UPDATE OF rc`,
        [cleanCoupon]
      );

      if (couponRes.rows.length === 0) {
        try { await client.query('ROLLBACK'); } catch (e) {}
        client.release && client.release();
        return res.status(400).json({ success: false, message: `Invalid redeem code "${cleanCoupon}".` });
      }

      const coupon = couponRes.rows[0];
      if (coupon.status !== 'active') {
        try { await client.query('ROLLBACK'); } catch (e) {}
        client.release && client.release();
        return res.status(400).json({ success: false, message: `Redeem code "${cleanCoupon}" is inactive or disabled.` });
      }
      if (new Date(coupon.valid_until) <= new Date()) {
        try { await client.query('ROLLBACK'); } catch (e) {}
        client.release && client.release();
        return res.status(400).json({ success: false, message: `Redeem code "${cleanCoupon}" has expired.` });
      }
      const maxU = parseInt(coupon.max_uses, 10);
      const usedC = parseInt(coupon.used_count, 10);
      if (maxU > 0 && usedC >= maxU) {
        try { await client.query('ROLLBACK'); } catch (e) {}
        client.release && client.release();
        return res.status(400).json({ success: false, message: `Redeem code "${cleanCoupon}" has reached maximum usage limit.` });
      }

      if (coupon.product_id && parseInt(product_id, 10) !== parseInt(coupon.product_id, 10)) {
        try { await client.query('ROLLBACK'); } catch (e) {}
        client.release && client.release();
        return res.status(400).json({
          success: false,
          message: `Redeem code "${cleanCoupon}" is only valid for "${coupon.target_product_name || 'its assigned product'}".`
        });
      }

      isFreePlan = coupon.reward_mode === 'free_plan' || (coupon.discount_type === 'percent' && parseFloat(coupon.discount_value) >= 100 && Boolean(coupon.product_id));
      if (isFreePlan) {
        if (coupon.plan_id) effectivePlanId = parseInt(coupon.plan_id, 10);
        orderQty = 1;
      } else if (coupon.plan_id && parseInt(plan_id, 10) !== parseInt(coupon.plan_id, 10)) {
        try { await client.query('ROLLBACK'); } catch (e) {}
        client.release && client.release();
        return res.status(400).json({
          success: false,
          message: `Redeem code "${cleanCoupon}" is only valid for plan "${coupon.target_plan_name || 'its assigned plan'}".`
        });
      }
      appliedCoupon = coupon;
    }

    // 1. Fetch Product & Plan details
    const planRes = await client.query(
      `SELECT pl.id as plan_id, pl.plan_name, pl.duration_type, pl.days, pl.price_usd, pl.discount_percent,
              p.id as product_id, p.name as product_name, p.status as product_status,
              COALESCE(p.fulfillment_mode, 'auto') as fulfillment_mode,
              COALESCE(p.is_in_stock, TRUE) as is_in_stock,
              COALESCE(p.is_maintenance, FALSE) as is_maintenance
       FROM plans pl
       JOIN products p ON pl.product_id = p.id
       WHERE pl.id = $1 AND p.id = $2`,
      [effectivePlanId, product_id]
    );

    if (planRes.rows.length === 0) {
      client.release && client.release();
      return res.status(404).json({ success: false, message: 'Product or plan not found.' });
    }

    const item = planRes.rows[0];

    if (item.product_status !== 'active') {
      client.release && client.release();
      return res.status(400).json({ success: false, message: 'This product is currently inactive.' });
    }

    if (item.is_maintenance === true) {
      client.release && client.release();
      return res.status(400).json({ success: false, message: 'This product is currently under maintenance. Please check back shortly.' });
    }

    if (item.is_in_stock === false) {
      client.release && client.release();
      return res.status(400).json({ success: false, message: 'This product is currently out of stock. Please check back later.' });
    }

    // If product uses local bulk stock only, ensure sufficient stock exists for requested quantity before debiting
    if (String(item.fulfillment_mode || 'auto').toLowerCase() === 'bulk_keys') {
      const stkRes = await client.query(
        `SELECT COUNT(*)::int as cnt FROM license_keys
         WHERE product_id = $1 AND status = 'available'
           AND (plan_id = $2 OR days = $3 OR days IS NULL OR days = 0)`,
        [product_id, effectivePlanId, parseInt(item.days, 10) || 0]
      );
      const availCnt = stkRes.rows[0]?.cnt || 0;
      if (availCnt < orderQty) {
        client.release && client.release();
        return res.status(400).json({
          success: false,
          message: availCnt === 0
            ? 'Out of stock for this plan.'
            : `Only ${availCnt} key(s) available in stock for this plan.`
        });
      }
    }

    // 2. Fetch NPR exchange rate
    const rateRes = await client.query(
      "SELECT setting_value FROM settings WHERE setting_key = 'npr_usd_rate' LIMIT 1"
    );
    const nprRate = parseFloat(rateRes.rows[0]?.setting_value || '155.00');

    // 3. Compute final price USD taking into account reseller discounts and quantity
    let unitFinalUsd = parseFloat(item.price_usd) * (1 - parseFloat(item.discount_percent || 0) / 100);

    if (user.user_type === 'reseller') {
      // Check custom reseller pricing
      const customPriceRes = await client.query(
        'SELECT custom_price_usd FROM reseller_prices WHERE user_id = $1 AND plan_id = $2',
        [user.id, effectivePlanId]
      );
      if (customPriceRes.rows.length > 0) {
        unitFinalUsd = parseFloat(customPriceRes.rows[0].custom_price_usd);
      } else if (parseFloat(user.reseller_discount) > 0) {
        unitFinalUsd = unitFinalUsd * (1 - parseFloat(user.reseller_discount) / 100);
      }
    }

    unitFinalUsd = parseFloat(unitFinalUsd.toFixed(2));
    let finalPriceUsd = parseFloat((unitFinalUsd * orderQty).toFixed(2));

    // 3b. Apply Validated Admin Redeem Code
    if (appliedCoupon) {
      if (isFreePlan) {
        couponDiscountUsd = finalPriceUsd;
        finalPriceUsd = 0;
      } else {
        const discVal = parseFloat(appliedCoupon.discount_value);
        if (appliedCoupon.discount_type === 'percent') {
          couponDiscountUsd = (finalPriceUsd * discVal) / 100;
        } else {
          couponDiscountUsd = discVal;
        }
        couponDiscountUsd = Math.min(couponDiscountUsd, finalPriceUsd);
        couponDiscountUsd = parseFloat(couponDiscountUsd.toFixed(2));
        finalPriceUsd = parseFloat(Math.max(0, finalPriceUsd - couponDiscountUsd).toFixed(2));
      }
    }

    const finalPriceNpr = isFreePlan ? 0 : parseFloat((finalPriceUsd * nprRate).toFixed(2));

    // 4. Lock user row for update inside active transaction and check balance in NPR
    const lockUserRes = await client.query(
      'SELECT id, wallet_balance, status FROM users WHERE id = $1 FOR UPDATE',
      [user.id]
    );

    // If no rows (mock fallback): re-fetch without FOR UPDATE
    let currentUser = lockUserRes.rows[0];
    if (!currentUser) {
      const fallbackRes = await client.query('SELECT id, wallet_balance, status FROM users WHERE id = $1', [user.id]);
      currentUser = fallbackRes.rows[0];
    }

    if (!currentUser) {
      try { await client.query('ROLLBACK'); } catch(e) {}
      client.release && client.release();
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    const currentBalance = parseFloat(currentUser.wallet_balance || 0);

    if (currentUser.status === 'blocked') {
      try { await client.query('ROLLBACK'); } catch(e) {}
      client.release && client.release();
      return res.status(403).json({ success: false, message: 'Account is blocked.' });
    }

    if (currentBalance < finalPriceNpr) {
      try { await client.query('ROLLBACK'); } catch(e) {}
      client.release && client.release();
      return res.status(400).json({
        success: false,
        insufficient_funds: true,
        message: `Insufficient wallet balance. Required: NPR ${finalPriceNpr}, Available: NPR ${currentBalance}. Please top up your wallet.`,
        required_npr: finalPriceNpr,
        current_npr: currentBalance
      });
    }

    // 5. Deduct Wallet Balance (NPR)
    const newBalance = parseFloat((currentBalance - finalPriceNpr).toFixed(2));
    await client.query(
      'UPDATE users SET wallet_balance = $1 WHERE id = $2',
      [newBalance, user.id]
    );

    // 6. Create Order with status 'pending' (safely add quantity column if missing)
    try { await client.query('ALTER TABLE orders ADD COLUMN IF NOT EXISTS quantity INT DEFAULT 1'); } catch (e) {}
    const orderCode = 'WX-' + crypto.randomBytes(4).toString('hex').toUpperCase();
    let orderRes;
    try {
      orderRes = await client.query(
        `INSERT INTO orders (order_code, user_id, product_id, plan_id, amount_usd, status, product_name, plan_name, quantity)
         VALUES ($1, $2, $3, $4, $5, 'pending', $6, $7, $8)
         RETURNING id, order_code, user_id, product_id, plan_id, amount_usd, status, created_at, product_name, plan_name, quantity`,
        [orderCode, user.id, product_id, effectivePlanId, finalPriceUsd, item.product_name, item.plan_name, orderQty]
      );
    } catch (insertErr) {
      if (insertErr.message && (insertErr.message.includes('product_name') || insertErr.message.includes('column'))) {
        orderRes = await client.query(
          `INSERT INTO orders (order_code, user_id, product_id, plan_id, amount_usd, status)
           VALUES ($1, $2, $3, $4, $5, 'pending')
           RETURNING id, order_code, user_id, product_id, plan_id, amount_usd, status, created_at`,
          [orderCode, user.id, product_id, effectivePlanId, finalPriceUsd]
        );
      } else {
        throw insertErr;
      }
    }
    const order = orderRes.rows[0];

    // Record wallet transaction (Debit)
    const qtyLabel = orderQty > 1 ? ` x${orderQty}` : '';
    const txDescription = `Payment for Order ${orderCode} (${item.product_name} - ${item.plan_name}${qtyLabel})${appliedCoupon ? ` [Redeem: ${appliedCoupon.code} - Saved $${couponDiscountUsd}]` : ''}`;
    await client.query(
      `INSERT INTO wallet_transactions (user_id, type, amount, currency, status, description, order_id)
       VALUES ($1, 'debit', $2, 'NPR', 'approved', $3, $4)`,
      [
        user.id,
        finalPriceNpr,
        txDescription,
        order.id
      ]
    );

    // Atomically increment redeem code usage count inside transaction
    if (appliedCoupon) {
      const couponUpd = await client.query(
        'UPDATE redeem_codes SET used_count = used_count + 1, updated_at = NOW() WHERE id = $1 AND (max_uses = 0 OR used_count < max_uses) RETURNING id',
        [appliedCoupon.id]
      );
      if (couponUpd.rows.length === 0) {
        try { await client.query('ROLLBACK'); } catch (e) {}
        client.release && client.release();
        return res.status(400).json({ success: false, message: `Redeem code "${appliedCoupon.code}" has reached maximum usage limit.` });
      }
    }

    // Commit wallet deduction and order creation
    try { await client.query('COMMIT'); } catch(e) { /* mock: no-op */ }
    client.release && client.release();

    // 6.5. Process referral bonus for first store purchase
    // Both Referrer and Buyer get their bonus when buyer purchases/claims a product!
    let refReward = null;
    let finalWalletBalance = newBalance;
    try {
      refReward = await processReferralRewardOnPurchase({
        userId: user.id,
        orderId: order.id,
        orderCode: order.order_code
      });
      if (refReward && refReward.awarded && refReward.reward_referee_npr > 0) {
        finalWalletBalance = parseFloat((newBalance + refReward.reward_referee_npr).toFixed(2));
      }
    } catch (refErr) {
      console.warn('[Referral] Notice processing referral on purchase:', refErr.message);
    }

    // 7. Attempt Auto-Delivery of Key using new delivery service
    // This handles:
    // - Idempotency via UNIQUE delivery record per order_id
    // - Supplier API with typed errors and retry logic
    // - Delivery status tracking in deliveries table
    // - Admin notifications on failure
    const deliveryResult = await deliverOrder(order.id);

    // 8. Fetch download links for this product
    let downloadLinks = [];
    try {
      const productRes = await query(
        `SELECT p.category FROM products p WHERE p.id = $1`,
        [product_id]
      );
      const productCategory = productRes.rows[0]?.category;

      if (productCategory) {
        const dlRes = await query(
          `SELECT id, name, link FROM download_links 
           WHERE is_active = true 
           AND category_name = $1 
           AND (product_id = $2 OR product_id IS NULL)`,
          [productCategory, product_id]
        );
        downloadLinks = dlRes.rows;
      }
    } catch (e) {
      console.error('Failed to fetch download links:', e);
    }

    // 9. Handle Delivery Outcomes
    if (deliveryResult.success) {
      // Notify Discord (Success)
      await notifyOrderDelivered({
        orderCode: order.order_code,
        username: user.name,
        productName: item.product_name,
        planName: item.plan_name,
        keyCode: deliveryResult.keys[0], // First key
        auto: true
      });

      let successMsg = deliveryResult.alreadyDelivered 
        ? 'Order already processed. Key delivered previously.' 
        : 'Order completed and key delivered instantly!';
      if (refReward && refReward.awarded && refReward.reward_referee_npr > 0) {
        successMsg += ` 🎁 Referral Bonus: NPR ${refReward.reward_referee_npr} added to your wallet for your first store purchase!`;
      }

      return res.status(200).json({
        success: true,
        order_status: 'approved',
        order_code: order.order_code,
        product_name: item.product_name,
        plan_name: item.plan_name,
        quantity: orderQty,
        days: item.days,
        duration_type: item.duration_type,
        delivered_at: deliveryResult.deliveredAt || new Date().toISOString(),
        expires_at: deliveryResult.expiresAt || null,
        license_key: deliveryResult.keys[0], // First key for immediate display
        license_keys: deliveryResult.keys, // All keys for dashboard
        delivery_id: deliveryResult.deliveryId,
        amount_usd: finalPriceUsd,
        amount_npr: finalPriceNpr,
        new_wallet_balance: finalWalletBalance,
        referral_reward_awarded: refReward?.awarded || false,
        referral_reward_npr: refReward?.reward_referee_npr || 0,
        discount_usd: couponDiscountUsd,
        redeem_code: appliedCoupon ? appliedCoupon.code : null,
        is_free_redeem: Boolean(isFreePlan),
        message: successMsg,
        download_links: downloadLinks,
        supplier_cost: deliveryResult.supplierCost,
        balance_left: deliveryResult.balanceLeft
      });
    } else {
      // Delivery failed or pending - order stays pending
      // Dashboard will poll /api/orders/my-orders for delivery status
      await notifyNewOrder({
        orderCode: order.order_code,
        username: user.name,
        email: user.email,
        productName: item.product_name,
        planName: item.plan_name,
        amountUsd: finalPriceUsd
      });

      const isRetryable = deliveryResult.retryable === true;
      const isTimeout = deliveryResult.code === 'TIMEOUT';
      const isFlagged = deliveryResult.code === 'FLAGGED';
      const isNoMapping = deliveryResult.code === 'NO_MAPPING';
      const isDisabled = deliveryResult.code === 'AUTO_DELIVERY_DISABLED';

      let message = 'Your key is being prepared...';
      if (isTimeout || isFlagged) {
        message = 'Delivery timed out. Admin has been notified and will review shortly.';
      } else if (isNoMapping) {
        message = 'No supplier mapping configured for this product. Contact support.';
      } else if (isDisabled) {
        message = 'Auto-delivery is currently disabled. Contact support.';
      } else if (!isRetryable) {
        message = 'Delivery failed permanently. Contact support for refund.';
      }

      if (refReward && refReward.awarded && refReward.reward_referee_npr > 0) {
        message += ` 🎁 Referral Bonus: NPR ${refReward.reward_referee_npr} added to your wallet for your first store purchase!`;
      }

      return res.status(200).json({
        success: true,
        order_status: 'pending_delivery',
        order_code: order.order_code,
        product_name: item.product_name,
        plan_name: item.plan_name,
        quantity: orderQty,
        days: item.days,
        duration_type: item.duration_type,
        license_key: null,
        license_keys: [],
        delivery_id: deliveryResult.deliveryId,
        delivery_error: deliveryResult.error,
        delivery_code: deliveryResult.code,
        delivery_retryable: isRetryable,
        amount_usd: finalPriceUsd,
        amount_npr: finalPriceNpr,
        new_wallet_balance: finalWalletBalance,
        referral_reward_awarded: refReward?.awarded || false,
        referral_reward_npr: refReward?.reward_referee_npr || 0,
        discount_usd: couponDiscountUsd,
        redeem_code: appliedCoupon ? appliedCoupon.code : null,
        is_free_redeem: Boolean(isFreePlan),
        message,
        download_links: []
      });
    }

  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (rbErr) {}
    client.release && client.release();
    console.error('Submit order error:', err);
    return res.status(500).json({ success: false, message: 'Failed to process order: ' + err.message });
  }
}