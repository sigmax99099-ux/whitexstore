import { query } from '../../lib/db.js';
import { getAuthAdmin } from '../../lib/auth.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  const admin = await getAuthAdmin(req);
  if (!admin) {
    return res.status(401).json({ success: false, message: 'Unauthorized' });
  }

  try {
    const { product_id, plan_name, duration_type, days, price_usd, discount_percent, supplier_variant_id } = req.body || {};

    if (!product_id || !plan_name || !days || price_usd === undefined) {
      return res.status(400).json({ success: false, message: 'Product ID, plan name, days, and price are required.' });
    }

    const insertRes = await query(
      `INSERT INTO plans (product_id, plan_name, duration_type, days, price_usd, discount_percent)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, product_id, plan_name, duration_type, days, price_usd, discount_percent, created_at`,
      [
        parseInt(product_id, 10),
        String(plan_name).trim(),
        duration_type || 'days',
        parseInt(days, 10),
        parseFloat(price_usd),
        parseFloat(discount_percent || 0)
      ]
    );

    const plan = insertRes.rows[0];

    // Optional supplier variant link (atomic upsert)
    if (supplier_variant_id && String(supplier_variant_id).trim()) {
      await query(
        `INSERT INTO supplier_variants (product_id, plan_id, supplier_variant_id, supplier_product_id, supplier_product_name, supplier_plan_days, supplier_plan_label)
         VALUES ($1, $2, $3, 0, $4, $5, $4)
         ON CONFLICT (product_id, plan_id) DO UPDATE SET
           supplier_variant_id = EXCLUDED.supplier_variant_id,
           is_active = true,
           updated_at = NOW()`,
        [plan.product_id, plan.id, String(supplier_variant_id).trim(), plan.plan_name || `${plan.days} Days`, parseInt(plan.days, 10) || 1]
      );
    }

    return res.status(201).json({
      success: true,
      message: 'Plan added successfully!',
      plan
    });
  } catch (err) {
    console.error('Add plan error:', err);
    return res.status(500).json({ success: false, message: 'Failed to add plan: ' + err.message });
  }
}
