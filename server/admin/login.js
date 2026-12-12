import { query } from '../../lib/db.js';
import { comparePassword, hashPassword, signAdminToken, setAuthCookie, getClientIp } from '../../lib/auth.js';
import { recordFailedAuthPersistent, clearFailedAuthPersistent } from '../../lib/security.js';
import { requireTurnstileIfEnabled } from '../security/verify.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  try {
    if (!(await requireTurnstileIfEnabled(req, res))) return;
    const { username, password } = req.body || {};

    if (!username || !password) {
      return res.status(400).json({ success: false, message: 'Username and password are required' });
    }

    const cleanUser = String(username).trim();
    const cleanPass = String(password);

    // Ensure admins table exists
    try {
      await query(`
        CREATE TABLE IF NOT EXISTS admins (
          id SERIAL PRIMARY KEY,
          username TEXT NOT NULL UNIQUE,
          password_hash TEXT NOT NULL
        )
      `);
    } catch (tblErr) {
      // Non-blocking
    }

    let adminRes = await query(
      'SELECT id, username, password_hash FROM admins WHERE LOWER(username) = LOWER($1) LIMIT 1',
      [cleanUser]
    );

    if (adminRes.rows.length === 0) {
      const ip = getClientIp(req);
      const failCheck = await recordFailedAuthPersistent(`${ip}_${cleanUser}`);
      if (failCheck.locked) res.setHeader('Retry-After', failCheck.resetInSeconds);
      return res.status(failCheck.locked ? 429 : 401).json({
        success: false,
        message: failCheck.locked
          ? `Console locked due to too many failed login attempts. Please wait ${failCheck.resetInSeconds}s.`
          : `Invalid admin credentials. (${failCheck.remaining} attempts remaining before temporary lockout)`,
        retry_after_seconds: failCheck.resetInSeconds
      });
    }

    const admin = adminRes.rows[0];
    const isMatch = await comparePassword(cleanPass, admin.password_hash);

    if (!isMatch) {
      const ip = getClientIp(req);
      const failCheck = await recordFailedAuthPersistent(`${ip}_${cleanUser}`);
      if (failCheck.locked) res.setHeader('Retry-After', failCheck.resetInSeconds);
      return res.status(failCheck.locked ? 429 : 401).json({
        success: false,
        message: failCheck.locked
          ? `Console locked due to too many failed login attempts. Please wait ${failCheck.resetInSeconds}s.`
          : `Invalid admin credentials. (${failCheck.remaining} attempts remaining before temporary lockout)`,
        retry_after_seconds: failCheck.resetInSeconds
      });
    }

    const ip = getClientIp(req);
    await clearFailedAuthPersistent(`${ip}_${cleanUser}`);

    const token = signAdminToken(admin);
    setAuthCookie(res, token, 'admin_token', 2 * 24 * 3600 * 1000);

    return res.status(200).json({
      success: true,
      message: 'Admin authenticated',
      admin: {
        id: admin.id,
        username: admin.username
      },
      token
    });
  } catch (err) {
    console.error('Admin login error:', err);
    return res.status(500).json({ success: false, message: 'Internal server error: ' + err.message });
  }
}
