import crypto from 'crypto';
import { query } from '../../lib/db.js';
import { checkRateLimit, recordLoginAttempt, getClientIp } from '../../lib/auth.js';
import { notifyPasswordReset } from '../../lib/discord.js';
import { requireTurnstileIfEnabled } from '../security/verify.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  const ip = getClientIp(req);

  // Rate Limiting: 5 attempts per 15 min per IP
  const isAllowed = await checkRateLimit(ip, 'forgot', 5, 15);
  if (!isAllowed) {
    return res.status(429).json({
      success: false,
      message: 'Too many requests. Please wait 15 minutes before requesting another reset.'
    });
  }

  try {
    if (!(await requireTurnstileIfEnabled(req, res))) return;
    const { email } = req.body || {};
    if (!email) {
      return res.status(400).json({ success: false, message: 'Email address is required.' });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const genericMsg = 'If an account exists with this email, a reset token has been dispatched. Contact store support or check your dispatch channel.';

    // Check if user exists
    const userRes = await query('SELECT id, name FROM users WHERE LOWER(TRIM(email)) = $1 LIMIT 1', [cleanEmail]);
    if (userRes.rows.length === 0) {
      return res.status(200).json({
        success: true,
        message: genericMsg
      });
    }

    // Generate high-entropy 32-character uppercase token (128-bit)
    const token = crypto.randomBytes(16).toString('hex').toUpperCase();

    // Insert into password_resets table (expires in 1 hour)
    await query(
      `INSERT INTO password_resets (email, token, status, expires_at)
       VALUES ($1, $2, 'pending', NOW() + INTERVAL '1 hour')`,
      [cleanEmail, token]
    );

    // Record attempt
    await recordLoginAttempt(ip, cleanEmail, 'forgot', 1);

    // Send Discord notification to admin
    await notifyPasswordReset({ email: cleanEmail, token });

    return res.status(200).json({
      success: true,
      message: genericMsg
    });
  } catch (err) {
    console.error('Forgot password error:', err);
    return res.status(500).json({ success: false, message: 'Internal server error.' });
  }
}
