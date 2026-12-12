import { query } from '../../lib/db.js';
import { getAuthUser } from '../../lib/auth.js';
import {
  ensureAutoPayWalletSchema,
  checkCloudOrderStatus,
  creditWalletTransactionIfPending
} from '../../lib/autopay.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  const user = await getAuthUser(req);
  if (!user) {
    return res.status(401).json({ success: false, message: 'Unauthorized' });
  }

  try {
    await ensureAutoPayWalletSchema();

    const txId = parseInt(req.query?.tx_id || '0', 10);
    const refParam = String(req.query?.ref || '').trim();

    if (!txId && !refParam) {
      return res.status(400).json({ success: false, message: 'tx_id or ref is required.' });
    }

    const txRes = txId
      ? await query(
          `SELECT id, user_id, amount, currency, status, autopay_ref, credited_npr, cloud_ref_id, created_at
           FROM wallet_transactions WHERE id = $1 AND user_id = $2 LIMIT 1`,
          [txId, user.id]
        )
      : await query(
          `SELECT id, user_id, amount, currency, status, autopay_ref, credited_npr, cloud_ref_id, created_at
           FROM wallet_transactions WHERE autopay_ref = $1 AND user_id = $2 LIMIT 1`,
          [refParam, user.id]
        );

    if (txRes.rows.length === 0) {
      return res.status(404).json({ success: false, message: 'Deposit transaction not found.' });
    }

    const tx = txRes.rows[0];

    if (tx.status === 'approved') {
      return res.status(200).json({
        success: true,
        status: 'approved',
        auto_verified: true,
        transaction_id: tx.id,
        autopay_ref: tx.autopay_ref,
        credited_npr: Number(tx.credited_npr || tx.amount),
        new_balance_npr: Number(user.wallet_balance || 0),
        cloud_ref_id: tx.cloud_ref_id || null
      });
    }

    if (tx.status === 'rejected') {
      return res.status(200).json({
        success: true,
        status: 'rejected',
        auto_verified: false,
        transaction_id: tx.id,
        autopay_ref: tx.autopay_ref
      });
    }

    // Query AlwaysData cloud hub for live payment confirmation
    if (tx.autopay_ref) {
      const cloudRes = await checkCloudOrderStatus(tx.autopay_ref);
      if (cloudRes.ok && cloudRes.data?.status === 'paid') {
        const creditResult = await creditWalletTransactionIfPending({
          txId: tx.id,
          paymentMethod: cloudRes.data.payment_method || '',
          cloudRefId: cloudRes.data.ref_id || '',
          paidAmount: cloudRes.data.amount,
          paidCurrency: cloudRes.data.currency
        });

        if (creditResult.found && (creditResult.credited || creditResult.alreadyApproved)) {
          return res.status(200).json({
            success: true,
            status: 'approved',
            auto_verified: true,
            transaction_id: tx.id,
            autopay_ref: tx.autopay_ref,
            credited_npr: creditResult.creditedNpr,
            new_balance_npr: creditResult.newBalanceNpr,
            payment_method: cloudRes.data.payment_method || null,
            cloud_ref_id: cloudRes.data.ref_id || null
          });
        }
      }
    }

    return res.status(200).json({
      success: true,
      status: 'pending',
      auto_verified: false,
      transaction_id: tx.id,
      autopay_ref: tx.autopay_ref || null,
      balance_npr: Number(user.wallet_balance || 0)
    });
  } catch (err) {
    console.error('AutoPay status error:', err);
    return res.status(500).json({ success: false, message: 'Failed to check auto-verification status.' });
  }
}
