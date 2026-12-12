import {
  verifyWebhookSignature,
  creditWalletTransactionIfPending
} from '../../lib/autopay.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  try {
    const signature = req.headers?.['x-whitex-signature'] || req.headers?.['X-WhiteX-Signature'] || '';
    const rawForHmac = typeof req.rawBody === 'string' && req.rawBody.length > 0
      ? req.rawBody
      : (typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {}));

    if (!verifyWebhookSignature(rawForHmac, signature)) {
      return res.status(403).json({ success: false, message: 'Invalid webhook signature' });
    }

    const payload = typeof req.body === 'object' && req.body !== null
      ? req.body
      : JSON.parse(rawForHmac || '{}');

    const orderRef = String(payload.order_ref || '').trim();
    const status = String(payload.status || '').toLowerCase();

    if (!orderRef || status !== 'paid') {
      return res.status(400).json({ success: false, message: 'Invalid paid webhook payload' });
    }

    const result = await creditWalletTransactionIfPending({
      autopayRef: orderRef,
      paymentMethod: payload.payment_method || '',
      cloudRefId: payload.ref_id || '',
      sender: payload.sender || '',
      paidAmount: payload.amount,
      paidCurrency: payload.currency
    });

    if (!result.found) {
      return res.status(404).json({ success: false, message: 'Wallet transaction not found for order_ref' });
    }
    if (result.amountMismatch) {
      return res.status(400).json({ success: false, message: 'Paid amount or currency does not match pending transaction' });
    }

    return res.status(200).json({
      success: true,
      credited: Boolean(result.credited),
      already_approved: Boolean(result.alreadyApproved),
      transaction_id: result.transactionId,
      credited_npr: result.creditedNpr,
      new_balance_npr: result.newBalanceNpr
    });
  } catch (err) {
    console.error('AutoPay webhook error:', err);
    return res.status(500).json({ success: false, message: 'Webhook processing failed' });
  }
}
