import { query } from '../../lib/db.js';
import { getAuthUser } from '../../lib/auth.js';
import { ensureRedeemCodesTable } from '../admin/redeem-codes.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  req.headers = req.headers || {};

  try {
    await ensureRedeemCodesTable();

    const { code, product_id, plan_id } = req.body || {};

    if (!code || !String(code).trim()) {
      return res.status(400).json({ success: false, message: 'Please enter a redeem code.' });
    }

    const cleanCode = String(code).trim().toUpperCase();

    // 1. Fetch code record with optional target product/plan
    const codeRes = await query(
      `SELECT rc.id, rc.code, rc.discount_type, rc.discount_value, rc.valid_from, rc.valid_until,
              rc.max_uses, rc.used_count, rc.status, rc.notes,
              rc.product_id, rc.plan_id, COALESCE(rc.reward_mode, 'discount') as reward_mode,
              tp.name as target_product_name,
              tpl.plan_name as target_plan_name, tpl.days as target_plan_days, tpl.duration_type as target_plan_duration_type
       FROM redeem_codes rc
       LEFT JOIN products tp ON rc.product_id = tp.id
       LEFT JOIN plans tpl ON rc.plan_id = tpl.id
       WHERE UPPER(rc.code) = $1
       LIMIT 1`,
      [cleanCode]
    );

    if (codeRes.rows.length === 0) {
      return res.status(404).json({
        success: false,
        valid: false,
        message: `Invalid redeem code "${cleanCode}". Please check and try again.`
      });
    }

    const redeem = codeRes.rows[0];

    // 2. Check active status
    if (redeem.status !== 'active') {
      return res.status(400).json({
        success: false,
        valid: false,
        message: `Redeem code "${cleanCode}" is currently disabled or inactive.`
      });
    }

    // 3. Check expiration timestamp
    const now = new Date();
    const expiryDate = new Date(redeem.valid_until);
    if (expiryDate <= now) {
      const formattedExpiry = expiryDate.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric'
      });
      return res.status(400).json({
        success: false,
        valid: false,
        expired: true,
        message: `Redeem code "${cleanCode}" expired on ${formattedExpiry}.`
      });
    }

    // 4. Check usage limits
    const maxUses = parseInt(redeem.max_uses, 10);
    const usedCount = parseInt(redeem.used_count, 10);
    if (maxUses > 0 && usedCount >= maxUses) {
      return res.status(400).json({
        success: false,
        valid: false,
        exhausted: true,
        message: `Redeem code "${cleanCode}" has reached its maximum redemption limit (${maxUses}/${maxUses}).`
      });
    }

    const discountType = redeem.discount_type; // 'percent' or 'fixed'
    const discountValue = parseFloat(redeem.discount_value);
    const isFreePlan = redeem.reward_mode === 'free_plan' || (discountType === 'percent' && discountValue >= 100 && Boolean(redeem.product_id));

    if (redeem.product_id && product_id && parseInt(product_id, 10) !== parseInt(redeem.product_id, 10)) {
      return res.status(400).json({
        success: false,
        valid: false,
        message: `This redeem code is only valid for "${redeem.target_product_name || 'a specific product'}".`
      });
    }

    const reqProductId = product_id ? parseInt(product_id, 10) : (redeem.product_id ? parseInt(redeem.product_id, 10) : null);
    let effectivePlanId = plan_id ? parseInt(plan_id, 10) : null;

    if (isFreePlan) {
      effectivePlanId = redeem.plan_id ? parseInt(redeem.plan_id, 10) : effectivePlanId;
    } else if (redeem.plan_id && plan_id && parseInt(plan_id, 10) !== parseInt(redeem.plan_id, 10)) {
      return res.status(400).json({
        success: false,
        valid: false,
        message: `This redeem code is only valid for plan "${redeem.target_plan_name || 'assigned plan'}".`
      });
    } else if (!effectivePlanId && redeem.plan_id) {
      effectivePlanId = parseInt(redeem.plan_id, 10);
    }

    // 5. If product & plan are provided/resolved, compute exact cart totals
    let priceDetails = null;

    if (reqProductId && effectivePlanId) {
      const planRes = await query(
        `SELECT pl.id as plan_id, pl.plan_name, pl.days, pl.duration_type, pl.price_usd, pl.discount_percent,
                p.id as product_id, p.name as product_name
         FROM plans pl
         JOIN products p ON pl.product_id = p.id
         WHERE pl.id = $1 AND p.id = $2`,
        [effectivePlanId, reqProductId]
      );

      if (planRes.rows.length > 0) {
        const item = planRes.rows[0];

        // Fetch user for reseller discount
        const user = await getAuthUser(req);
        let baseUsd = parseFloat(item.price_usd) * (1 - parseFloat(item.discount_percent || 0) / 100);

        if (user && user.user_type === 'reseller') {
          const customPriceRes = await query(
            'SELECT custom_price_usd FROM reseller_prices WHERE user_id = $1 AND plan_id = $2',
            [user.id, effectivePlanId]
          );
          if (customPriceRes.rows.length > 0) {
            baseUsd = parseFloat(customPriceRes.rows[0].custom_price_usd);
          } else if (parseFloat(user.reseller_discount) > 0) {
            baseUsd = baseUsd * (1 - parseFloat(user.reseller_discount) / 100);
          }
        }

        baseUsd = parseFloat(baseUsd.toFixed(2));
        const qty = isFreePlan ? 1 : Math.max(1, Math.min(50, parseInt(req.body?.quantity || '1', 10) || 1));
        const subtotalUsd = parseFloat((baseUsd * qty).toFixed(2));

        // Fetch NPR exchange rate
        const rateRes = await query(
          "SELECT setting_value FROM settings WHERE setting_key = 'npr_usd_rate' LIMIT 1"
        );
        const nprRate = parseFloat(rateRes.rows[0]?.setting_value || '155.00');

        let discountUsd = 0;
        if (isFreePlan) {
          discountUsd = subtotalUsd;
        } else if (discountType === 'percent') {
          discountUsd = (subtotalUsd * discountValue) / 100;
        } else {
          discountUsd = discountValue;
        }

        // Clamp discount: cannot exceed subtotalUsd
        discountUsd = Math.min(discountUsd, subtotalUsd);
        discountUsd = parseFloat(discountUsd.toFixed(2));

        const finalPriceUsd = isFreePlan ? 0 : parseFloat(Math.max(0, subtotalUsd - discountUsd).toFixed(2));
        const originalPriceNpr = parseFloat((subtotalUsd * nprRate).toFixed(2));
        const finalPriceNpr = isFreePlan ? 0 : parseFloat((finalPriceUsd * nprRate).toFixed(2));
        const discountNpr = parseFloat((originalPriceNpr - finalPriceNpr).toFixed(2));

        priceDetails = {
          product_name: item.product_name,
          plan_name: item.plan_name,
          days: item.days,
          duration_type: item.duration_type,
          quantity: qty,
          original_price_usd: subtotalUsd,
          discount_usd: discountUsd,
          final_price_usd: finalPriceUsd,
          original_price_npr: originalPriceNpr,
          discount_npr: discountNpr,
          final_price_npr: finalPriceNpr,
          npr_rate: nprRate
        };
      }
    }

    return res.status(200).json({
      success: true,
      valid: true,
      code: redeem.code,
      reward_mode: isFreePlan ? 'free_plan' : 'discount',
      is_free_plan: isFreePlan,
      target_product_id: redeem.product_id ? parseInt(redeem.product_id, 10) : null,
      target_product_name: redeem.target_product_name || null,
      granted_plan_id: effectivePlanId,
      granted_plan_name: priceDetails?.plan_name || redeem.target_plan_name || null,
      granted_plan_days: priceDetails?.days || redeem.target_plan_days || null,
      granted_plan_duration_type: priceDetails?.duration_type || redeem.target_plan_duration_type || null,
      discount_type: discountType,
      discount_value: isFreePlan ? 100 : discountValue,
      discount_label: isFreePlan ? 'FREE KEY (100% OFF)' : (discountType === 'percent' ? `${discountValue}% OFF` : `$${discountValue.toFixed(2)} OFF`),
      valid_until: redeem.valid_until,
      notes: redeem.notes,
      price_details: priceDetails
    });
  } catch (err) {
    console.error('[Redeem Validate] Error:', err);
    return res.status(500).json({
      success: false,
      message: 'Failed to validate redeem code: ' + err.message
    });
  }
}
