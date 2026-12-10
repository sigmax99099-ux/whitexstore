import crypto from 'crypto';
import { query } from '../../lib/db.js';
import {
  hashPassword,
  signUserToken,
  setAuthCookie,
  isDisposableEmail,
  checkRateLimit,
  recordLoginAttempt,
  getClientIp
} from '../../lib/auth.js';
import { generateUniqueReferralCode, validateReferralCode } from '../../lib/referral.js';
import { sendDiscordEmbed, DISCORD_COLORS } from '../../lib/discord.js';

const GOOGLE_CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
let _jwksCache = { keys: [], fetchedAt: 0 };
const JWKS_TTL_MS = 60 * 60 * 1000;

async function fetchGoogleJwks(forceRefresh = false) {
  if (!forceRefresh && _jwksCache.keys.length > 0 && Date.now() - _jwksCache.fetchedAt < JWKS_TTL_MS) {
    return _jwksCache.keys;
  }
  const res = await fetch(GOOGLE_CERTS_URL, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) {
    throw new Error(`Failed to load Google public keys (HTTP ${res.status})`);
  }
  const data = await res.json();
  const keys = Array.isArray(data?.keys) ? data.keys : [];
  _jwksCache = { keys, fetchedAt: Date.now() };
  return keys;
}

/**
 * Cryptographically verifies a Google ID token JWT (RS256) against Google's JWK certs.
 */
export async function verifyGoogleIdToken(idToken, expectedClientId) {
  if (!idToken || typeof idToken !== 'string') {
    throw new Error('Missing Google credential token.');
  }
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Google credential.');
  }

  const [headerB64, payloadB64, sigB64] = parts;
  let header;
  let payload;
  try {
    header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch (e) {
    throw new Error('Failed to decode Google token.');
  }

  if (header?.alg !== 'RS256' || !header?.kid) {
    throw new Error('Unsupported Google token algorithm.');
  }

  let keys = await fetchGoogleJwks(false);
  let jwk = keys.find(k => k.kid === header.kid);
  if (!jwk) {
    keys = await fetchGoogleJwks(true);
    jwk = keys.find(k => k.kid === header.kid);
  }
  if (!jwk) {
    throw new Error('Matching Google signing key not found.');
  }

  const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
  const signature = Buffer.from(sigB64, 'base64url');
  const validSig = crypto.verify('RSA-SHA256', signingInput, publicKey, signature);

  if (!validSig) {
    throw new Error('Invalid Google token signature.');
  }

  const validIssuer = payload.iss === 'https://accounts.google.com' || payload.iss === 'accounts.google.com';
  if (!validIssuer) {
    throw new Error('Invalid Google token issuer.');
  }

  if (expectedClientId && payload.aud !== expectedClientId) {
    throw new Error('Google Client ID mismatch.');
  }

  const expSec = parseInt(payload.exp, 10) || 0;
  if (expSec * 1000 <= Date.now()) {
    throw new Error('Google session expired. Please sign in again.');
  }

  const emailVerified = payload.email_verified === true || payload.email_verified === 'true';
  if (!payload.email || !emailVerified) {
    throw new Error('Google email address is not verified.');
  }

  return {
    email: String(payload.email).trim().toLowerCase(),
    name: String(payload.name || payload.given_name || payload.email.split('@')[0] || 'Client').trim(),
    sub: String(payload.sub || '')
  };
}

async function getGoogleAuthConfig() {
  const envId = String(process.env.GOOGLE_CLIENT_ID || '').trim();
  if (envId) return { enabled: true, clientId: envId };

  try {
    const res = await query(
      "SELECT setting_key, setting_value FROM settings WHERE setting_key IN ('google_auth_enabled', 'google_client_id')"
    );
    const map = {};
    res.rows.forEach(r => {
      map[r.setting_key] = String(r.setting_value || '').trim();
    });
    const clientId = map.google_client_id || '';
    const enabled = map.google_auth_enabled === 'true' && Boolean(clientId);
    return { enabled, clientId };
  } catch (e) {
    return { enabled: false, clientId: '' };
  }
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  const ip = getClientIp(req);
  const isAllowed = await checkRateLimit(ip, 'google_auth', 10, 15);
  if (!isAllowed) {
    return res.status(429).json({
      success: false,
      message: 'Too many Google sign-in attempts. Please wait a few minutes.'
    });
  }

  try {
    const cfg = await getGoogleAuthConfig();
    if (!cfg.enabled || !cfg.clientId) {
      return res.status(503).json({
        success: false,
        message: 'Google Sign-In is not enabled or configured yet.'
      });
    }

    const { credential, referral_code } = req.body || {};
    const profile = await verifyGoogleIdToken(credential, cfg.clientId);

    if (isDisposableEmail(profile.email)) {
      await recordLoginAttempt(ip, profile.email, 'google_login', 0);
      return res.status(400).json({
        success: false,
        message: 'Disposable email addresses are not permitted.'
      });
    }

    // Check if user already exists
    const existingRes = await query(
      `SELECT id, name, email, phone, user_type, reseller_discount, wallet_balance, status, referral_code
       FROM users
       WHERE LOWER(email) = $1
       LIMIT 1`,
      [profile.email]
    );

    if (existingRes.rows.length > 0) {
      const user = existingRes.rows[0];
      if (user.status === 'blocked') {
        await recordLoginAttempt(ip, profile.email, 'google_login', 0);
        return res.status(403).json({
          success: false,
          message: 'Your account has been suspended. Contact support.'
        });
      }

      await recordLoginAttempt(ip, profile.email, 'google_login', 1);
      const token = signUserToken(user);
      setAuthCookie(res, token);

      return res.status(200).json({
        success: true,
        is_new_user: false,
        message: 'Signed in with Google successfully!',
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          phone: user.phone,
          user_type: user.user_type,
          reseller_discount: parseFloat(user.reseller_discount || 0),
          wallet_balance: parseFloat(user.wallet_balance || 0),
          referral_code: user.referral_code
        },
        token
      });
    }

    // Register a new client account seamlessly via Google
    let validReferral = null;
    if (referral_code && String(referral_code).trim()) {
      const refCheck = await validateReferralCode(String(referral_code).trim().toUpperCase());
      if (refCheck && refCheck.valid) {
        validReferral = refCheck;
      }
    }

    const randomPassHash = await hashPassword(crypto.randomBytes(24).toString('hex'));
    const newReferralCode = await generateUniqueReferralCode();
    const refereeBonus = validReferral ? parseFloat(validReferral.reward_referee_npr || 0) : 0;
    const referrerBonus = validReferral ? parseFloat(validReferral.reward_referrer_npr || 0) : 0;
    const referrerId = validReferral ? validReferral.referrer.id : null;

    const insertRes = await query(
      `INSERT INTO users (name, email, phone, password_hash, user_type, reseller_discount, wallet_balance, status, referral_code, referred_by)
       VALUES ($1, $2, '', $3, 'customer', 0, 0, 'active', $4, $5)
       RETURNING id, name, email, phone, user_type, reseller_discount, wallet_balance, status, referral_code`,
      [profile.name, profile.email, randomPassHash, newReferralCode, referrerId]
    );

    const newUser = insertRes.rows[0];

    if (validReferral && referrerId) {
      await query(
        `INSERT INTO referrals (referrer_id, referred_user_id, referral_code, reward_referrer_npr, reward_referee_npr, status)
         VALUES ($1, $2, $3, $4, $5, 'pending')`,
        [referrerId, newUser.id, validReferral.referrer.referral_code, referrerBonus, refereeBonus]
      ).catch(() => {});

      sendDiscordEmbed({
        title: '👥 New Referral Registered via Google!',
        description: `**${newUser.name}** joined via Google using referral code **${validReferral.referrer.referral_code}**.`,
        color: DISCORD_COLORS.INFO
      }).catch(() => {});
    }

    await recordLoginAttempt(ip, profile.email, 'google_register', 1);
    const token = signUserToken(newUser);
    setAuthCookie(res, token);

    return res.status(201).json({
      success: true,
      is_new_user: true,
      message: validReferral
        ? `Account created with Google! Purchase a product to unlock your NPR ${refereeBonus} referral bonus.`
        : 'Account created with Google successfully!',
      user: {
        id: newUser.id,
        name: newUser.name,
        email: newUser.email,
        phone: newUser.phone,
        user_type: newUser.user_type,
        reseller_discount: 0,
        wallet_balance: 0,
        referral_code: newUser.referral_code
      },
      token
    });
  } catch (err) {
    console.error('[Google Auth Error]:', err.message);
    return res.status(401).json({
      success: false,
      message: err.message || 'Google authentication failed. Please try again.'
    });
  }
}
