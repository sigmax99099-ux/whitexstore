import { query } from '../../lib/db.js';
import { getAuthUser } from '../../lib/auth.js';
import {
  ensureAutoPayWalletSchema,
  buildCallbackUrl,
  createCloudOrder,
  computeNprCredit
} from '../../lib/autopay.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  const user = await getAuthUser(req);
  if (!user) {
    return res.status(401).json({ success: false, message: 'Unauthorized. Please log in.' });
  }

  try {
    await ensureAutoPayWalletSchema();

    const { tracking_code, amount, currency, payment_method_id, sender_name } = req.body || {};
    const numAmount = parseFloat(amount);

    if (!tracking_code || isNaN(numAmount) || numAmount <= 0 || !payment_method_id) {
      return res.status(400).json({ success: false, message: 'Tracking code, valid amount, and payment method are required.' });
    }

    const methodRes = await query(
      'SELECT id, method_name, currency, min_amount FROM payment_methods WHERE id = $1 AND status = $2',
      [payment_method_id, 'active']
    );
    if (methodRes.rows.length === 0) {
      return res.status(400).json({ success: false, message: 'Invalid or inactive payment method.' });
    }

    const method = methodRes.rows[0];
    const cleanRef = String(tracking_code).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    const activeCur = String(currency || method.currency || 'NPR').toUpperCase();
    const callbackUrl = buildCallbackUrl(req);

    const cloudRes = await createCloudOrder({
      orderRef: cleanRef,
      amount: numAmount,
      currency: activeCur,
      customerName: sender_name || user.name || '',
      callbackUrl
    });

    const conversion = await computeNprCredit(numAmount, activeCur);

    return res.status(200).json({
      success: true,
      autopay_ready: Boolean(cloudRes.ok),
      autopay_ref: cleanRef,
      currency: activeCur,
      amount: numAmount,
      estimated_npr: conversion.creditNpr,
      rates: { npr_usd_rate: conversion.nprRate, inr_usd_rate: conversion.inrRate }
    });
  } catch (err) {
    console.error('AutoPay init error:', err);
    return res.status(500).json({ success: false, message: 'Failed to initialize auto-payment session.' });
  }
}
