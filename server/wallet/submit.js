import crypto from 'crypto';
import { query } from '../../lib/db.js';
import { getAuthUser } from '../../lib/auth.js';
import { uploadImage } from '../../lib/cloudinary.js';
import { notifyWalletTopup } from '../../lib/discord.js';
import { requireTurnstileIfEnabled } from '../security/verify.js';
import {
  ensureAutoPayWalletSchema,
  buildCallbackUrl,
  createCloudOrder,
  checkCloudOrderStatus,
  creditWalletTransactionIfPending,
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

  if (!(await requireTurnstileIfEnabled(req, res))) return;

  try {
    await ensureAutoPayWalletSchema();

    const maintCheck = await query("SELECT setting_value FROM settings WHERE setting_key = 'maintenance_mode' LIMIT 1");
    if (maintCheck.rows[0]?.setting_value === 'true') {
      return res.status(503).json({
        success: false,
        message: 'Wallet top-ups are paused during scheduled maintenance. Please try again shortly!'
      });
    }

    const {
      amount,
      currency,
      payment_method_id,
      screenshot,
      transaction_ref,
      tracking_code,
      sender_account_name
    } = req.body || {};

    if (!amount || !currency || !payment_method_id) {
      return res.status(400).json({ success: false, message: 'Amount, currency, and payment method are required.' });
    }

    const numAmount = parseFloat(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      return res.status(400).json({ success: false, message: 'Please enter a valid positive amount.' });
    }

    // Verify payment method
    const methodRes = await query(
      'SELECT id, method_name, currency, min_amount FROM payment_methods WHERE id = $1 AND status = $2',
      [payment_method_id, 'active']
    );

    if (methodRes.rows.length === 0) {
      return res.status(400).json({ success: false, message: 'Invalid or inactive payment method.' });
    }

    const method = methodRes.rows[0];
    const activeCurrency = String(method.currency || currency || 'NPR').toUpperCase();

    // Get exchange rates to convert to NPR
    const ratesRes = await query(
      "SELECT setting_key, setting_value FROM settings WHERE setting_key IN ('npr_usd_rate', 'inr_usd_rate', 'npr_inr_rate', 'min_topup_npr')"
    );
    const ratesMap = {};
    ratesRes.rows.forEach(r => {
      ratesMap[r.setting_key] = r.setting_value;
    });

    const nprRate = parseFloat(ratesMap.npr_usd_rate || '155.00');
    const inrRate = parseFloat(ratesMap.inr_usd_rate || '100.00');
    const nprInrRate = parseFloat(ratesMap.npr_inr_rate || '1.60');
    const globalMinTopupNpr = parseFloat(ratesMap.min_topup_npr || '200');

    const methodMin = parseFloat(method.min_amount);
    if (!isNaN(methodMin) && methodMin > 0) {
      if (numAmount < methodMin) {
        return res.status(400).json({
          success: false,
          message: `Minimum balance deposit for ${method.method_name} is ${method.currency} ${methodMin.toLocaleString()}.`
        });
      }
    } else {
      let equivalentNpr = numAmount;
      if (activeCurrency === 'USD' || activeCurrency === 'USDT') {
        equivalentNpr = numAmount * nprRate;
      } else if (activeCurrency === 'INR') {
        equivalentNpr = nprInrRate > 0 ? (numAmount * nprInrRate) : ((numAmount / inrRate) * nprRate);
      }
      if (equivalentNpr < globalMinTopupNpr) {
        return res.status(400).json({
          success: false,
          message: `Minimum add balance amount is NPR ${globalMinTopupNpr} equivalent.`
        });
      }
    }

    // Upload screenshot if provided (optional when Auto-Verify is active)
    let screenshotUrl = null;
    if (screenshot) {
      try {
        screenshotUrl = await uploadImage(screenshot, 'white-x-store/wallet-proofs');
      } catch (uploadErr) {
        console.warn('Screenshot upload warning:', uploadErr.message);
        screenshotUrl = screenshot.length < 5000 ? screenshot : null;
      }
    }

    // Generate or validate unique AutoPay reference code
    let autopayRef = tracking_code
      ? String(tracking_code).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48)
      : `WXS${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

    const dupCheck = await query('SELECT id FROM wallet_transactions WHERE autopay_ref = $1 LIMIT 1', [autopayRef]);
    if (dupCheck.rows.length > 0) {
      autopayRef = `${autopayRef}_${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    }

    const safeRef = transaction_ref ? String(transaction_ref).slice(0, 100).replace(/[<>{}\\]/g, '').trim() : '';
    const safeSender = sender_account_name ? String(sender_account_name).slice(0, 80).replace(/[<>{}\\]/g, '').trim() : '';
    const description = `Topup via ${method.method_name} (${numAmount} ${activeCurrency}${safeRef ? ` - Ref: ${safeRef}` : ''}) [Track: ${autopayRef}]`;

    // Insert wallet transaction with status 'pending'
    const insertRes = await query(
      `INSERT INTO wallet_transactions 
        (user_id, type, amount, currency, payment_method_id, screenshot, status, description, autopay_ref)
       VALUES ($1, 'credit', $2, $3, $4, $5, 'pending', $6, $7)
       RETURNING id, user_id, type, amount, currency, status, description, autopay_ref, created_at`,
      [user.id, numAmount, activeCurrency, payment_method_id, screenshotUrl, description, autopayRef]
    );

    const tx = insertRes.rows[0];

    // Ensure order exists on AlwaysData cloud hub & check if payment already arrived while on checkout
    let cloudStatus = await checkCloudOrderStatus(autopayRef);
    if (!cloudStatus.ok) {
      const callbackUrl = buildCallbackUrl(req);
      await createCloudOrder({
        orderRef: autopayRef,
        amount: numAmount,
        currency: activeCurrency,
        customerName: safeSender || user.name || '',
        callbackUrl
      });
      cloudStatus = await checkCloudOrderStatus(autopayRef);
    }

    if (cloudStatus.ok && cloudStatus.data?.status === 'paid') {
      const creditResult = await creditWalletTransactionIfPending({
        txId: tx.id,
        paymentMethod: cloudStatus.data.payment_method || method.method_name,
        cloudRefId: cloudStatus.data.ref_id || ''
      });

      if (creditResult.found && (creditResult.credited || creditResult.alreadyApproved)) {
        return res.status(200).json({
          success: true,
          auto_verified: true,
          status: 'approved',
          credited_npr: creditResult.creditedNpr,
          new_balance_npr: creditResult.newBalanceNpr,
          autopay_ref: autopayRef,
          message: `Payment Auto-Verified! NPR ${creditResult.creditedNpr.toLocaleString()} added to your wallet.`,
          transaction: { ...tx, status: 'approved', credited_npr: creditResult.creditedNpr }
        });
      }
    }

    const conversion = await computeNprCredit(numAmount, activeCurrency);

    // Notify Discord for visibility while auto-verification polls
    try {
      await notifyWalletTopup({
        username: user.name || 'Client',
        email: user.email || 'N/A',
        amount: numAmount,
        currency: activeCurrency,
        method: method.method_name,
        txId: tx.id,
        screenshot: screenshotUrl,
        time: new Date().toLocaleString('en-US', { timeZone: 'Asia/Kathmandu' }),
        refNumber: `${autopayRef}${safeRef ? ' | ' + safeRef : ''}`,
        paymentMethodId: method.id,
        userId: user.id
      });
    } catch (discordErr) {
      console.error('[Wallet Submit] Discord notification error:', discordErr);
    }

    return res.status(201).json({
      success: true,
      auto_verified: false,
      status: 'pending',
      autopay_ref: autopayRef,
      estimated_npr: conversion.creditNpr,
      message: 'Payment submitted! Auto-verification is checking your transaction now...',
      transaction: tx
    });
  } catch (err) {
    console.error('Wallet submit error:', err);
    return res.status(500).json({ success: false, message: 'Failed to submit wallet topup: ' + err.message });
  }
}
