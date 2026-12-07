import { query } from '../../lib/db.js';
import { getAuthUser } from '../../lib/auth.js';
import { computeKeyExpiryDate } from '../../services/delivery.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  const user = await getAuthUser(req);
  if (!user) {
    return res.status(401).json({ success: false, message: 'Unauthorized' });
  }

  try {
    await query('ALTER TABLE orders ADD COLUMN IF NOT EXISTS quantity INT DEFAULT 1').catch(() => { });

    const [ordersRes, allDownloadsRes] = await Promise.all([
      query(
        `SELECT 
          o.id,
          o.order_code,
          o.amount_usd,
          COALESCE(o.quantity, 1) as quantity,
          o.status,
          o.reject_reason,
          o.created_at,
          COALESCE(p.id, o.product_id) as product_id,
          COALESCE(p.name, o.product_name, 'Product') as product_name,
          p.image as product_image,
          p.category as product_category,
          COALESCE(pl.plan_name, o.plan_name, 'Standard') as plan_name,
          COALESCE(pl.duration_type, 'days') as duration_type,
          COALESCE(pl.days, 0) as days,
          ARRAY(
            SELECT lk.key_code FROM license_keys lk
            WHERE lk.assigned_order_id = o.id AND lk.status = 'sold'
            ORDER BY lk.id ASC
          ) as sold_key_codes,
          -- Delivery info
          d.id as delivery_id,
          d.status as delivery_status,
          d.keys as delivery_keys,
          d.unit_price as delivery_unit_price,
          d.total_cost as delivery_total_cost,
          d.balance_left as delivery_balance_left,
          d.expires_at as delivery_expires_at,
          d.attempts as delivery_attempts,
          d.max_attempts as delivery_max_attempts,
          d.last_error as delivery_last_error,
          d.next_retry_at as delivery_next_retry_at,
          d.created_at as delivery_created_at,
          d.delivered_at as delivery_delivered_at
        FROM orders o
        LEFT JOIN products p ON o.product_id = p.id
        LEFT JOIN plans pl ON o.plan_id = pl.id
        LEFT JOIN deliveries d ON d.order_id = o.id
        WHERE o.user_id = $1
        ORDER BY o.created_at DESC`,
        [user.id]
      ),
      query(
        `SELECT id, name, link, category_name, product_id
         FROM download_links
         WHERE is_active = true`
      ).catch(() => ({ rows: [] }))
    ]);

    const allLinks = allDownloadsRes?.rows || [];
    const orders = ordersRes.rows;
    const nowMs = Date.now();

    for (const order of orders) {
      if (order.status === 'approved' && order.product_category) {
        order.download_links = allLinks
          .filter(dl => dl.category_name === order.product_category && (dl.product_id === order.product_id || dl.product_id == null))
          .map(dl => ({ id: dl.id, name: dl.name, link: dl.link }));
      } else {
        order.download_links = [];
      }

      // Normalize delivery keys array (supporting multiple keys cleanly without duplicates)
      if (Array.isArray(order.delivery_keys) && order.delivery_keys.length > 0) {
        order.license_keys = order.delivery_keys;
      } else if (Array.isArray(order.sold_key_codes) && order.sold_key_codes.length > 0) {
        order.license_keys = order.sold_key_codes;
      } else {
        order.license_keys = [];
      }
      order.key_code = order.license_keys[0] || null;

      // Determine display status for dashboard
      if (order.delivery_status) {
        order.delivery_display_status = order.delivery_status; // 'pending', 'delivered', 'failed', 'flagged'
        order.delivery_can_retry = order.delivery_status === 'failed' && order.delivery_attempts < order.delivery_max_attempts;
      } else if (order.status === 'pending') {
        order.delivery_display_status = 'pending';
      } else if (order.status === 'approved' && order.license_keys.length > 0) {
        order.delivery_display_status = 'delivered';
      } else if (order.status === 'pending_delivery') {
        order.delivery_display_status = 'pending';
      } else if (order.status === 'rejected') {
        order.delivery_display_status = 'failed';
      }

      // Key creation time & expiration time for live dashboard countdown timer
      const keyCreatedAt = order.delivery_delivered_at || order.delivery_created_at || order.created_at || null;
      let expiresAt = order.delivery_expires_at ? new Date(order.delivery_expires_at) : null;
      if (!expiresAt && order.license_keys.length > 0 && parseFloat(order.days) > 0 && keyCreatedAt) {
        expiresAt = computeKeyExpiryDate(keyCreatedAt, order.days, order.duration_type);
      }

      order.key_created_at = keyCreatedAt ? new Date(keyCreatedAt).toISOString() : null;
      order.expires_at = expiresAt ? expiresAt.toISOString() : null;
      order.delivery_expires_at = order.expires_at;
      order.is_expired = Boolean(expiresAt && expiresAt.getTime() <= nowMs);
      order.remaining_ms = expiresAt ? Math.max(0, expiresAt.getTime() - nowMs) : null;
    }

    return res.status(200).json({
      success: true,
      orders
    });
  } catch (err) {
    console.error('My orders error:', err);
    return res.status(500).json({ success: false, message: 'Failed to load order history.' });
  }
}
