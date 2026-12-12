import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { query } from '../../lib/db.js';
import { getClientIp } from '../../lib/auth.js';

/**
 * White X Security + Cloudflare Turnstile — Stateless Server-side Verification Endpoint
 * Validates Cloudflare Turnstile tokens (when enabled) or White X Security tokens,
 * issues signed JWT session-bound verification tokens, and verifies X-WX-Verify headers.
 *
 * POST /api/security/verify
 *   Body: { cf_turnstile_token?: "<turnstile_token>", token?: "<wxsec_token>" }
 *   Returns: { success: true, verified: true, provider: "turnstile"|"wxsec", session_token: "..." }
 *
 * GET /api/security/verify
 *   Returns: { success: true, verified: boolean, turnstile_enabled: boolean }
 */

const BASE_SECRET = String(process.env.JWT_SECRET || '').trim();
if (process.env.NODE_ENV === 'production' && !BASE_SECRET) {
  throw new Error('[Security] JWT_SECRET must be set in production.');
}
const VERIFY_SECRET = crypto
  .createHash('sha256')
  .update(`${BASE_SECRET || 'dev_only_jwt_secret_white_x_store_local'}:wx_verify_scope`)
  .digest('hex');
const TOKEN_TTL_MS = 5 * 60 * 1000;
const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

let _turnstileCfgCache = { data: null, ts: 0 };
const CFG_CACHE_TTL_MS = 10000;

export function invalidateTurnstileCache() {
  _turnstileCfgCache = { data: null, ts: 0 };
}

/**
 * Resolve Turnstile configuration from env vars and DB settings.
 */
export async function getTurnstileConfig() {
  const envSite = String(process.env.TURNSTILE_SITE_KEY || '').trim();
  const envSecret = String(process.env.TURNSTILE_SECRET_KEY || '').trim();
  if (envSite && envSecret) {
    return { enabled: true, siteKey: envSite, secretKey: envSecret };
  }

  if (_turnstileCfgCache.data && Date.now() - _turnstileCfgCache.ts < CFG_CACHE_TTL_MS) {
    return _turnstileCfgCache.data;
  }

  try {
    const res = await query(
      "SELECT setting_key, setting_value FROM settings WHERE setting_key IN ('turnstile_enabled', 'turnstile_site_key', 'turnstile_secret_key')"
    );
    const map = {};
    res.rows.forEach(r => {
      map[r.setting_key] = String(r.setting_value || '').trim();
    });
    const siteKey = envSite || map.turnstile_site_key || '';
    const secretKey = envSecret || map.turnstile_secret_key || '';
    const enabled = map.turnstile_enabled === 'true' && Boolean(siteKey) && Boolean(secretKey);
    const cfg = { enabled, siteKey, secretKey };
    _turnstileCfgCache = { data: cfg, ts: Date.now() };
    return cfg;
  } catch (err) {
    return { enabled: false, siteKey: '', secretKey: '' };
  }
}

/**
 * Verify a Cloudflare Turnstile response token against Cloudflare siteverify API.
 */
export async function verifyCloudflareTurnstileToken(cfToken, secretKey, remoteIp) {
  if (!cfToken || typeof cfToken !== 'string' || !secretKey) {
    return { success: false, error: 'Missing Cloudflare Turnstile verification token.' };
  }
  try {
    const form = new URLSearchParams();
    form.append('secret', secretKey);
    form.append('response', cfToken);
    if (remoteIp && remoteIp !== '127.0.0.1' && remoteIp !== '::1') {
      form.append('remoteip', remoteIp);
    }

    const verifyRes = await fetch(TURNSTILE_VERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString()
    });
    const data = await verifyRes.json();
    if (!data?.success) {
      const codes = Array.isArray(data?.['error-codes']) ? data['error-codes'].join(', ') : '';
      return {
        success: false,
        error: codes ? `Cloudflare verification failed (${codes}).` : 'Cloudflare verification failed.'
      };
    }
    return { success: true, hostname: data.hostname || '' };
  } catch (err) {
    console.error('[Turnstile] siteverify request error:', err.message);
    return { success: false, error: 'Could not reach Cloudflare verification server. Please retry.' };
  }
}

/**
 * Decode & validate X-WX-Verify JWT payload.
 */
export function decodeVerifiedSession(req) {
  const sessionToken = req?.headers?.['x-wx-verify'] || '';
  if (!sessionToken || typeof sessionToken !== 'string') return null;
  try {
    const decoded = jwt.verify(sessionToken, VERIFY_SECRET);
    if (decoded?.scope === 'wx_verify') return decoded;
    return null;
  } catch (err) {
    return null;
  }
}

/**
 * Legacy helper preserved: checks if request carries a valid X-WX-Verify JWT.
 */
export function isVerifiedSession(req) {
  return Boolean(decodeVerifiedSession(req));
}

/**
 * Middleware helper for protected forms (login, register, forgot/reset password, checkout, add balance, admin login):
 * When Cloudflare Turnstile is enabled in settings/env, requires either a Turnstile-issued X-WX-Verify JWT
 * or an inline cf_turnstile_token in req.body.
 * Returns true if allowed; sends HTTP 403 and returns false if blocked.
 */
export async function requireTurnstileIfEnabled(req, res) {
  const cfg = await getTurnstileConfig();
  if (!cfg.enabled) return true;

  const decoded = decodeVerifiedSession(req);
  if (decoded && decoded.provider === 'turnstile') {
    return true;
  }

  const inlineCfToken = req?.body?.cf_turnstile_token || req?.body?.['cf-turnstile-response'];
  if (inlineCfToken) {
    const check = await verifyCloudflareTurnstileToken(inlineCfToken, cfg.secretKey, getClientIp(req));
    if (check.success) return true;
  }

  res.status(403).json({
    success: false,
    message: 'Cloudflare human verification required. Please complete the Cloudflare check and try again.'
  });
  return false;
}

export default async function handler(req, res) {
  if (req.method === 'GET') {
    const cfg = await getTurnstileConfig();
    return res.status(200).json({
      success: true,
      verified: isVerifiedSession(req),
      turnstile_enabled: cfg.enabled
    });
  }

  if (req.method === 'POST') {
    const cfg = await getTurnstileConfig();
    const { cf_turnstile_token, token } = req.body || {};
    const ip = getClientIp(req);

    // Enforce Cloudflare Turnstile whenever enabled & configured
    if (cfg.enabled) {
      const cfCheck = await verifyCloudflareTurnstileToken(cf_turnstile_token, cfg.secretKey, ip);
      if (!cfCheck.success) {
        return res.status(400).json({
          success: false,
          error: cfCheck.error || 'Cloudflare verification failed.'
        });
      }

      const sessionToken = jwt.sign(
        { scope: 'wx_verify', provider: 'turnstile', ip },
        VERIFY_SECRET,
        { expiresIn: '15m' }
      );

      return res.status(200).json({
        success: true,
        verified: true,
        provider: 'turnstile',
        session_token: sessionToken
      });
    }

    // Standard White X Security fallback when Turnstile is not configured/enabled
    if (!token || typeof token !== 'string' || token.length < 10) {
      return res.status(400).json({
        success: false,
        error: 'Invalid verification token.'
      });
    }

    try {
      const decoded = Buffer.from(token, 'base64').toString('utf-8');
      const parts = decoded.split(':');
      if (parts.length < 3 || parts[1] !== 'wxsec') {
        return res.status(400).json({ success: false, error: 'Malformed token.' });
      }

      const tokenTs = parseInt(parts[0], 10);
      const age = Date.now() - tokenTs;

      if (isNaN(tokenTs) || age > TOKEN_TTL_MS || age < -30000) {
        return res.status(400).json({ success: false, error: 'Token expired or invalid.' });
      }
    } catch (e) {
      return res.status(400).json({ success: false, error: 'Token decode failed.' });
    }

    const sessionToken = jwt.sign(
      { scope: 'wx_verify', provider: 'wxsec', ip },
      VERIFY_SECRET,
      { expiresIn: '15m' }
    );

    return res.status(200).json({
      success: true,
      verified: true,
      provider: 'wxsec',
      session_token: sessionToken
    });
  }

  return res.status(405).json({ success: false, error: 'Method not allowed' });
}
