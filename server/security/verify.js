import jwt from 'jsonwebtoken';

/**
 * White X Security — Stateless Server-side Verification Endpoint
 * Validates client tokens, issues signed JWT session-bound verification
 * tokens, and verifies X-WX-Verify headers across restarts/serverless.
 *
 * POST /api/security/verify
 *   Body: { token: "<client_token>" }
 *   Returns: { success: true, verified: true, session_token: "..." }
 *
 * GET /api/security/verify
 *   Returns: { success: true, verified: boolean }
 */

const VERIFY_SECRET = process.env.JWT_SECRET || 'super_secret_jwt_key_white_x_store_2025_secure';
const TOKEN_TTL_MS = 5 * 60 * 1000;

/**
 * Verify whether the incoming request carries a valid X-WX-Verify JWT.
 */
export function isVerifiedSession(req) {
  const sessionToken = req?.headers?.['x-wx-verify'] || '';
  if (!sessionToken || typeof sessionToken !== 'string') return false;
  try {
    const decoded = jwt.verify(sessionToken, VERIFY_SECRET);
    return decoded?.scope === 'wx_verify';
  } catch (err) {
    return false;
  }
}

export default async function handler(req, res) {
  if (req.method === 'GET') {
    return res.status(200).json({
      success: true,
      verified: isVerifiedSession(req)
    });
  }

  if (req.method === 'POST') {
    const { token } = req.body || {};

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

      // Allow minor client clock skew up to 30s ahead, max 5 min old
      if (isNaN(tokenTs) || age > TOKEN_TTL_MS || age < -30000) {
        return res.status(400).json({ success: false, error: 'Token expired or invalid.' });
      }
    } catch (e) {
      return res.status(400).json({ success: false, error: 'Token decode failed.' });
    }

    const ip = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown';
    const sessionToken = jwt.sign(
      { scope: 'wx_verify', ip },
      VERIFY_SECRET,
      { expiresIn: '15m' }
    );

    return res.status(200).json({
      success: true,
      verified: true,
      session_token: sessionToken
    });
  }

  return res.status(405).json({ success: false, error: 'Method not allowed' });
}
