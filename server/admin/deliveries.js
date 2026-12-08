import { getAuthAdmin } from '../../lib/auth.js';
import { query, getClient } from '../../lib/db.js';
import { maskKey } from '../../services/supplierApi.js';
import { deliverOrder, ensureDeliverySchema } from '../../services/delivery.js';

export default async function handler(req, res) {
  const admin = await getAuthAdmin(req);
  if (!admin) {
    return res.status(401).json({ success: false, message: 'Unauthorized' });
  }

  await ensureDeliverySchema();

  // GET: List deliveries with filters
  if (req.method === 'GET') {
    try {
      const { status, search, limit = 50, offset = 0 } = req.query;
      const safeLimit = Math.max(1, Math.min(200, parseInt(limit, 10) || 50));
      const safeOffset = Math.max(0, parseInt(offset, 10) || 0);

      let whereClause = 'WHERE 1=1';
      const params = [];
      let paramIndex = 1;

      if (status && status !== 'all') {
        whereClause += ` AND d.status = $${paramIndex}`;
        params.push(status);
        paramIndex++;
      }

      if (search && String(search).trim()) {
        whereClause += ` AND (
          o.order_code ILIKE $${paramIndex}
          OR COALESCE(u.name, '') ILIKE $${paramIndex}
          OR COALESCE(u.email, '') ILIKE $${paramIndex}
          OR COALESCE(p.name, o.product_name, '') ILIKE $${paramIndex}
          OR COALESCE(pl.plan_name, o.plan_name, '') ILIKE $${paramIndex}
        )`;
        params.push(`%${String(search).trim()}%`);
        paramIndex++;
      }

      const countRes = await query(
        `SELECT COUNT(*)::int as cnt
         FROM deliveries d
         JOIN orders o ON d.order_id = o.id
         LEFT JOIN users u ON o.user_id = u.id
         LEFT JOIN products p ON o.product_id = p.id
         LEFT JOIN plans pl ON o.plan_id = pl.id
         ${whereClause}`,
        params
      );
      const total = parseInt(countRes.rows[0]?.cnt || 0, 10);

      params.push(safeLimit, safeOffset);
      const res2 = await query(
        `SELECT d.*, 
                o.order_code, o.amount_usd, o.status as order_status, o.created_at as order_created,
                COALESCE(o.quantity, 1) as quantity,
                COALESCE(u.name, 'Deleted User') as customer_name,
                COALESCE(u.email, '') as customer_email,
                COALESCE(p.name, o.product_name, 'Product') as product_name,
                COALESCE(pl.plan_name, o.plan_name, 'Standard') as plan_name, 
                COALESCE(pl.duration_type, 'days') as duration_type,
                COALESCE(pl.days, 0) as days,
                pm.supplier_product_name
         FROM deliveries d
         JOIN orders o ON d.order_id = o.id
         LEFT JOIN users u ON o.user_id = u.id
         LEFT JOIN products p ON o.product_id = p.id
         LEFT JOIN plans pl ON o.plan_id = pl.id
         LEFT JOIN product_mappings pm ON d.product_mapping_id = pm.id
         ${whereClause}
         ORDER BY d.created_at DESC
         LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`,
        params
      );

      const deliveries = res2.rows.map(d => {
        const rawKeys = Array.isArray(d.keys) ? d.keys : [];
        const hasCost = d.total_cost !== null && d.total_cost !== undefined && d.total_cost !== '';
        const hasSale = d.amount_usd !== null && d.amount_usd !== undefined && d.amount_usd !== '';
        return {
          ...d,
          keys: rawKeys.map(k => maskKey(k)),
          keys_raw: rawKeys,
          profit: hasSale ? (parseFloat(d.amount_usd) - (hasCost ? parseFloat(d.total_cost) : 0)).toFixed(2) : null
        };
      });

      return res.status(200).json({ success: true, deliveries, total, limit: safeLimit, offset: safeOffset });
    } catch (err) {
      console.error('Get deliveries error:', err);
      return res.status(500).json({ success: false, message: err.message });
    }
  }

  // POST: Admin actions (retry, refund)
  if (req.method === 'POST') {
    try {
      const { action, delivery_id } = req.body || {};

      if (!action || !delivery_id) {
        return res.status(400).json({ success: false, message: 'Action and delivery_id required' });
      }

      const dId = parseInt(delivery_id, 10);

      if (action === 'retry') {
        const dRes = await query('SELECT id, order_id, status FROM deliveries WHERE id = $1', [dId]);
        if (dRes.rows.length === 0) {
          return res.status(404).json({ success: false, message: 'Delivery record not found' });
        }
        const deliv = dRes.rows[0];
        if (deliv.status === 'delivered') {
          return res.status(400).json({ success: false, message: 'This delivery is already completed.' });
        }

        // Reset delivery state & ensure order status allows deliverOrder() execution
        await query(
          `UPDATE deliveries SET status = 'pending', attempts = 0, last_error = NULL, next_retry_at = NOW() WHERE id = $1`,
          [dId]
        );
        await query(
          `UPDATE orders SET status = 'pending' WHERE id = $1 AND status IN ('pending_delivery', 'pending', 'failed')`,
          [deliv.order_id]
        );

        const result = await deliverOrder(deliv.order_id);
        if (result?.success) {
          return res.status(200).json({
            success: true,
            delivered: true,
            message: `Delivery succeeded! ${result.keys?.length || 1} key(s) delivered.`,
            keys: result.keys || []
          });
        }
        return res.status(200).json({
          success: true,
          delivered: false,
          message: `Retry attempted: ${result?.error || 'Queued in pending state'}`
        });
      }

      if (action === 'refund') {
        const client = await getClient();
        try {
          await client.query('BEGIN');

          const deliveryRes = await client.query(
            `SELECT d.*, o.user_id, o.amount_usd, o.order_code
             FROM deliveries d
             JOIN orders o ON d.order_id = o.id
             WHERE d.id = $1`,
            [dId]
          );

          if (deliveryRes.rows.length === 0) {
            await client.query('ROLLBACK');
            return res.status(404).json({ success: false, message: 'Delivery not found' });
          }

          const delivery = deliveryRes.rows[0];

          if (delivery.status === 'delivered') {
            await client.query('ROLLBACK');
            return res.status(400).json({ success: false, message: 'Cannot refund delivered order' });
          }

          const existingRefundRes = await client.query(
            "SELECT COALESCE(SUM(amount), 0) as total_refunded FROM wallet_transactions WHERE order_id = $1 AND type = 'credit'",
            [delivery.order_id]
          );
          if (parseFloat(existingRefundRes.rows[0]?.total_refunded || 0) > 0) {
            await client.query('ROLLBACK');
            return res.status(400).json({ success: false, message: 'Order was already refunded previously' });
          }

          const ratesRes = await client.query(
            "SELECT setting_value FROM settings WHERE setting_key = 'npr_usd_rate' LIMIT 1"
          );
          const nprRate = parseFloat(ratesRes.rows[0]?.setting_value || '155.00');
          const refundNpr = parseFloat((delivery.amount_usd * nprRate).toFixed(2));

          await client.query(
            'UPDATE users SET wallet_balance = wallet_balance + $1 WHERE id = $2',
            [refundNpr, delivery.user_id]
          );

          await client.query(
            `INSERT INTO wallet_transactions (user_id, type, amount, currency, status, description, order_id)
             VALUES ($1, 'credit', $2, 'NPR', 'approved', $3, $4)`,
            [delivery.user_id, refundNpr, `Refund for failed delivery ${delivery.order_code}`, delivery.order_id]
          );

          await client.query(
            `UPDATE orders SET status = 'rejected', reject_reason = $1 WHERE id = $2`,
            ['Delivery failed permanently - wallet refunded', delivery.order_id]
          );

          await client.query(
            `UPDATE deliveries SET status = 'failed', last_error = 'Refunded by admin' WHERE id = $1`,
            [dId]
          );

          await client.query('COMMIT');

          return res.status(200).json({ success: true, message: 'Wallet refunded successfully', refunded_npr: refundNpr });
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        } finally {
          client.release && client.release();
        }
      }

      return res.status(400).json({ success: false, message: 'Invalid action' });
    } catch (err) {
      console.error('Delivery action error:', err);
      return res.status(500).json({ success: false, message: err.message });
    }
  }

  return res.status(405).json({ success: false, message: 'Method not allowed' });
}
