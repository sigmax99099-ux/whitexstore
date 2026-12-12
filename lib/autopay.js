import crypto from 'crypto';
import { query, getClient } from './db.js';
import { sendDiscordEmbed, DISCORD_COLORS } from './discord.js';

export const AUTOPAY_BASE_URL = (process.env.WHITEX_AUTOPAY_URL || 'https://whitesir.alwaysdata.net').replace(/\/+$/, '');
export const AUTOPAY_API_KEY = String(process.env.WHITEX_AUTOPAY_API_KEY || '').trim();
export const AUTOPAY_WEBHOOK_SECRET = String(process.env.WHITEX_AUTOPAY_WEBHOOK_SECRET || '').trim();

let autopaySchemaEnsured = false;

/**
 * Ensures wallet_transactions has idempotency & auto-verification tracking columns.
 */
export async function ensureAutoPayWalletSchema() {
  if (autopaySchemaEnsured) return;
  try {
    await query('ALTER TABLE wallet_transactions ADD COLUMN IF NOT EXISTS autopay_ref TEXT;').catch(() => {});
    await query('ALTER TABLE wallet_transactions ADD COLUMN IF NOT EXISTS credited_npr NUMERIC;').catch(() => {});
    await query('ALTER TABLE wallet_transactions ADD COLUMN IF NOT EXISTS verified_by TEXT;').catch(() => {});
    await query('ALTER TABLE wallet_transactions ADD COLUMN IF NOT EXISTS cloud_ref_id TEXT;').catch(() => {});
    await query('CREATE UNIQUE INDEX IF NOT EXISTS idx_wallet_transactions_autopay_ref ON wallet_transactions(autopay_ref) WHERE autopay_ref IS NOT NULL;').catch(() => {});
    autopaySchemaEnsured = true;
  } catch (err) {
    console.warn('[AutoPay Schema Notice]:', err.message);
  }
}

/**
 * Computes NPR wallet credit using active currency conversion rates in settings.
 * Mirrors server/admin/approve-wallet.js conversion logic accurately.
 */
export async function computeNprCredit(rawAmount, currency, dbQuery = query) {
  const ratesRes = await dbQuery(
    "SELECT setting_key, setting_value FROM settings WHERE setting_key IN ('npr_usd_rate', 'inr_usd_rate', 'npr_inr_rate')"
  );
  const ratesMap = {};
  (ratesRes.rows || []).forEach(r => {
    ratesMap[r.setting_key] = r.setting_value;
  });

  const nprRate = parseFloat(ratesMap.npr_usd_rate || '155.00');
  const inrRate = parseFloat(ratesMap.inr_usd_rate || '100.00');
  const nprInrRate = parseFloat(ratesMap.npr_inr_rate || '1.60');
  const amt = parseFloat(rawAmount);
  const cur = String(currency || 'NPR').toUpperCase();

  let creditNpr = amt;
  if (cur === 'USD' || cur === 'USDT') {
    creditNpr = amt * nprRate;
  } else if (cur === 'INR') {
    creditNpr = nprInrRate > 0 ? (amt * nprInrRate) : ((amt / inrRate) * nprRate);
  }

  return {
    creditNpr: parseFloat(creditNpr.toFixed(2)),
    nprRate,
    inrRate,
    nprInrRate,
    currency: cur,
    originalAmount: amt
  };
}

/**
 * Builds public callback URL for cloud payment webhook notifications.
 */
export function buildCallbackUrl(req) {
  const host = req?.headers?.['x-forwarded-host'] || req?.headers?.host || '';
  const proto = req?.headers?.['x-forwarded-proto'] || (host.includes('localhost') || host.startsWith('127.') ? 'http' : 'https');
  if (host && !host.includes('localhost') && !host.startsWith('127.')) {
    return `${proto}://${host}/api/wallet/autopay-webhook`;
  }
  if (process.env.SITE_URL) {
    return `${process.env.SITE_URL.replace(/\/+$/, '')}/api/wallet/autopay-webhook`;
  }
  return '';
}

/**
 * Registers a pending payment intent in AlwaysData cloud verification hub.
 */
export async function createCloudOrder({ orderRef, amount, currency, customerName, callbackUrl }) {
  if (!AUTOPAY_API_KEY) {
    return { ok: false, error: 'WHITEX_AUTOPAY_API_KEY not configured' };
  }
  try {
    const res = await fetch(`${AUTOPAY_BASE_URL}/api/orders.php?action=create`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': AUTOPAY_API_KEY
      },
      body: JSON.stringify({
        order_id: orderRef,
        amount: parseFloat(amount),
        currency: String(currency || 'NPR').toUpperCase(),
        customer_name: String(customerName || '').trim(),
        callback_url: callbackUrl || ''
      }),
      signal: AbortSignal.timeout(7000)
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok && Boolean(data.success), data };
  } catch (err) {
    console.warn('[AutoPay] createCloudOrder warning:', err.message);
    return { ok: false, error: err.message };
  }
}

/**
 * Queries authoritative order payment status from AlwaysData cloud hub.
 */
export async function checkCloudOrderStatus(orderRef) {
  if (!orderRef || !AUTOPAY_API_KEY) return { ok: false, error: 'Missing order_ref or API key' };
  try {
    const res = await fetch(
      `${AUTOPAY_BASE_URL}/api/orders.php?action=status&order_ref=${encodeURIComponent(orderRef)}`,
      {
        method: 'GET',
        headers: { 'X-API-Key': AUTOPAY_API_KEY },
        signal: AbortSignal.timeout(7000)
      }
    );
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok && Boolean(data.success), statusCode: res.status, data };
  } catch (err) {
    console.warn('[AutoPay] checkCloudOrderStatus warning:', err.message);
    return { ok: false, error: err.message };
  }
}

/**
 * Timing-safe verification of X-WhiteX-Signature HMAC-SHA256 webhook header.
 */
export function verifyWebhookSignature(rawBody, signatureHeader) {
  if (!AUTOPAY_WEBHOOK_SECRET || !signatureHeader || !rawBody) return false;
  try {
    const expected = crypto
      .createHmac('sha256', AUTOPAY_WEBHOOK_SECRET)
      .update(typeof rawBody === 'string' ? rawBody : JSON.stringify(rawBody))
      .digest('hex');
    const actual = String(signatureHeader).trim().toLowerCase();
    if (expected.length !== actual.length) return false;
    return crypto.timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(actual, 'utf8'));
  } catch {
    return false;
  }
}

/**
 * Atomically approves a pending wallet_transactions record and credits user's NPR wallet balance.
 * Guarded by SQL transaction + FOR UPDATE + WHERE status = 'pending' to prevent double credits.
 */
export async function creditWalletTransactionIfPending({
  txId = null,
  autopayRef = null,
  paymentMethod = '',
  cloudRefId = '',
  sender = '',
  paidAmount = null,
  paidCurrency = ''
}) {
  await ensureAutoPayWalletSchema();
  const client = await getClient();

  try {
    try { await client.query('BEGIN'); } catch (e) {}

    let txRes;
    if (txId) {
      txRes = await client.query(
        `SELECT wt.id, wt.user_id, wt.amount, wt.currency, wt.status, wt.autopay_ref, wt.credited_npr, wt.cloud_ref_id,
                u.name as user_name, u.email as user_email, u.wallet_balance
         FROM wallet_transactions wt
         JOIN users u ON wt.user_id = u.id
         WHERE wt.id = $1 FOR UPDATE OF wt`,
        [txId]
      );
    } else if (autopayRef) {
      txRes = await client.query(
        `SELECT wt.id, wt.user_id, wt.amount, wt.currency, wt.status, wt.autopay_ref, wt.credited_npr, wt.cloud_ref_id,
                u.name as user_name, u.email as user_email, u.wallet_balance
         FROM wallet_transactions wt
         JOIN users u ON wt.user_id = u.id
         WHERE wt.autopay_ref = $1 FOR UPDATE OF wt`,
        [autopayRef]
      );
    } else {
      try { await client.query('ROLLBACK'); } catch (e) {}
      client.release && client.release();
      return { found: false };
    }

    if (!txRes.rows || txRes.rows.length === 0) {
      try { await client.query('ROLLBACK'); } catch (e) {}
      client.release && client.release();
      return { found: false };
    }

    const tx = txRes.rows[0];

    if (tx.status === 'approved') {
      try { await client.query('COMMIT'); } catch (e) {}
      client.release && client.release();
      return {
        found: true,
        alreadyApproved: true,
        transactionId: tx.id,
        autopayRef: tx.autopay_ref,
        creditedNpr: Number(tx.credited_npr || tx.amount),
        newBalanceNpr: Number(tx.wallet_balance || 0)
      };
    }

    if (tx.status !== 'pending') {
      try { await client.query('ROLLBACK'); } catch (e) {}
      client.release && client.release();
      return {
        found: true,
        rejected: true,
        status: tx.status,
        transactionId: tx.id
      };
    }

    // Verify paid amount/currency from AutoPay hub matches the pending transaction amount
    if (paidAmount !== null && paidAmount !== undefined && paidAmount !== '') {
      const numPaid = parseFloat(paidAmount);
      const expectedAmt = parseFloat(tx.amount);
      const pCur = String(paidCurrency || tx.currency || 'NPR').toUpperCase();
      const tCur = String(tx.currency || 'NPR').toUpperCase();
      if (isNaN(numPaid) || numPaid <= 0 || pCur !== tCur || numPaid + 0.01 < expectedAmt) {
        try { await client.query('ROLLBACK'); } catch (e) {}
        client.release && client.release();
        return {
          found: true,
          amountMismatch: true,
          transactionId: tx.id,
          expectedAmount: expectedAmt,
          paidAmount: numPaid
        };
      }
    }

    const conversion = await computeNprCredit(tx.amount, tx.currency, client.query.bind(client));
    const creditNpr = conversion.creditNpr;
    const tagParts = [];
    if (paymentMethod) tagParts.push(String(paymentMethod).toUpperCase());
    if (sender) tagParts.push(`From: ${String(sender).slice(0, 60)}`);
    if (cloudRefId) tagParts.push(`AutoRef: ${String(cloudRefId).slice(0, 60)}`);
    const autoNote = tagParts.length > 0 ? `Auto-Verified (${tagParts.join(', ')})` : 'Auto-Verified';

    const updTx = await client.query(
      `UPDATE wallet_transactions
       SET status = 'approved',
           credited_npr = $1,
           verified_by = 'autopay',
           cloud_ref_id = COALESCE(NULLIF($2, ''), cloud_ref_id),
           description = description || ' [' || $3 || ']'
       WHERE id = $4 AND status = 'pending'
       RETURNING id, autopay_ref, status`,
      [creditNpr, String(cloudRefId || ''), autoNote, tx.id]
    );

    if (!updTx.rows || updTx.rows.length === 0) {
      try { await client.query('ROLLBACK'); } catch (e) {}
      client.release && client.release();
      return { found: true, alreadyApproved: true, transactionId: tx.id };
    }

    const updUser = await client.query(
      'UPDATE users SET wallet_balance = wallet_balance + $1 WHERE id = $2 RETURNING wallet_balance',
      [creditNpr, tx.user_id]
    );

    try { await client.query('COMMIT'); } catch (e) {}
    client.release && client.release();

    const newBalanceNpr = Number(updUser.rows[0]?.wallet_balance || (Number(tx.wallet_balance || 0) + creditNpr));

    sendDiscordEmbed({
      title: 'Wallet Deposit Auto-Verified',
      description: `Instant auto-payment verified for **${tx.user_name}** (${tx.user_email}). **NPR ${creditNpr.toLocaleString()}** added to wallet.`,
      color: DISCORD_COLORS.SUCCESS,
      fields: [
        { name: 'Paid Amount', value: `${tx.amount} ${tx.currency}`, inline: true },
        { name: 'Credited Balance', value: `NPR ${creditNpr.toLocaleString()}`, inline: true },
        { name: 'New Wallet Balance', value: `NPR ${newBalanceNpr.toLocaleString()}`, inline: true },
        { name: 'Tracking ID', value: String(tx.autopay_ref || `#${tx.id}`), inline: true },
        { name: 'Gateway / Sender', value: `${paymentMethod || 'AutoPay'}${sender ? ` (${sender})` : ''}`, inline: true },
        { name: 'Cloud Ref', value: String(cloudRefId || 'Verified'), inline: true }
      ]
    }).catch(err => console.warn('[AutoPay Discord notice]:', err.message));

    return {
      found: true,
      alreadyApproved: false,
      credited: true,
      transactionId: tx.id,
      autopayRef: tx.autopay_ref,
      originalAmount: conversion.originalAmount,
      currency: conversion.currency,
      creditedNpr: creditNpr,
      newBalanceNpr
    };
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch (e) {}
    client.release && client.release();
    throw err;
  }
}
