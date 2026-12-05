export { getClientIp } from './auth.js';
import { getClientIp } from './auth.js';
import { query } from './db.js';

// In-memory rate limiting store: Map<key, { count: number, resetAt: number, lockedUntil: number }>
const rateLimitStore = new Map();
let rateLimitsTableEnsured = false;

async function ensureRateLimitsTable() {
  if (rateLimitsTableEnsured) return;
  try {
    await query(`
      CREATE TABLE IF NOT EXISTS rate_limits (
        rate_key TEXT PRIMARY KEY,
        hit_count INT NOT NULL DEFAULT 1,
        reset_at TIMESTAMP WITH TIME ZONE NOT NULL,
        locked_until TIMESTAMP WITH TIME ZONE,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      )
    `);
    await query(`CREATE INDEX IF NOT EXISTS idx_rate_limits_reset_at ON rate_limits (reset_at)`);
    rateLimitsTableEnsured = true;
  } catch (err) {
    // Allow fallback to in-memory limiter if DB schema creation fails
  }
}

// Periodic cleanup of expired rate limit entries every 5 minutes
const cleanupInterval = setInterval(() => {
  const now = Date.now();
  for (const [key, data] of rateLimitStore.entries()) {
    if (now > data.resetAt && (!data.lockedUntil || now > data.lockedUntil)) {
      rateLimitStore.delete(key);
    }
  }
}, 5 * 60 * 1000);
if (cleanupInterval.unref) cleanupInterval.unref();

/**
 * Check and enforce sliding-window rate limit
 * @param {string} key Identifier (e.g. IP + endpoint)
 * @param {number} maxRequests Maximum requests allowed within window
 * @param {number} windowMs Window size in milliseconds
 * @param {number} lockDurationMs Lockout duration after threshold exceeded
 * @returns {{ allowed: boolean, remaining: number, resetInSeconds: number, locked: boolean }}
 */
export function checkRateLimit(key, maxRequests = 60, windowMs = 60 * 1000, lockDurationMs = 0) {
  const now = Date.now();
  let entry = rateLimitStore.get(key);

  if (!entry) {
    entry = { count: 1, resetAt: now + windowMs, lockedUntil: 0 };
    rateLimitStore.set(key, entry);
    return { allowed: true, remaining: maxRequests - 1, resetInSeconds: Math.ceil(windowMs / 1000), locked: false };
  }

  // Check if actively locked out
  if (entry.lockedUntil && now < entry.lockedUntil) {
    const lockRemainingSec = Math.ceil((entry.lockedUntil - now) / 1000);
    return { allowed: false, remaining: 0, resetInSeconds: lockRemainingSec, locked: true };
  }

  // If window expired, reset counter
  if (now > entry.resetAt) {
    entry.count = 1;
    entry.resetAt = now + windowMs;
    entry.lockedUntil = 0;
    return { allowed: true, remaining: maxRequests - 1, resetInSeconds: Math.ceil(windowMs / 1000), locked: false };
  }

  // Increment counter
  entry.count++;

  if (entry.count > maxRequests) {
    if (lockDurationMs > 0 && !entry.lockedUntil) {
      entry.lockedUntil = now + lockDurationMs;
    }
    const resetInSeconds = Math.ceil(((entry.lockedUntil || entry.resetAt) - now) / 1000);
    return { allowed: false, remaining: 0, resetInSeconds, locked: !!entry.lockedUntil };
  }

  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - entry.count),
    resetInSeconds: Math.ceil((entry.resetAt - now) / 1000),
    locked: false
  };
}

/**
 * Track failed login attempt for brute force lockout
 */
export function recordFailedAuth(key, maxFails = 5, lockDurationMs = 15 * 60 * 1000) {
  return checkRateLimit(`auth_fail_${key}`, maxFails, lockDurationMs, lockDurationMs);
}

/**
 * Clear failed auth count on successful login
 */
export function clearFailedAuth(key) {
  rateLimitStore.delete(`auth_fail_${key}`);
}

/**
 * Atomic PostgreSQL-backed sliding-window rate limiter for Vercel serverless instances.
 * Falls back to in-memory checkRateLimit if DB is unavailable.
 */
export async function checkPersistentRateLimit(key, maxRequests = 10, windowMs = 60 * 1000, lockDurationMs = 0) {
  const safeMax = Math.max(1, parseInt(maxRequests, 10) || 10);
  const safeWindowMs = Math.max(1000, parseInt(windowMs, 10) || 60000);
  const safeLockMs = Math.max(0, parseInt(lockDurationMs, 10) || 0);
  const now = Date.now();

  // Fast-reject in-memory if this instance already observed an active lockout
  const cached = rateLimitStore.get(`persist_lock_${key}`);
  if (cached && cached.lockedUntil && now < cached.lockedUntil) {
    return {
      allowed: false,
      remaining: 0,
      resetInSeconds: Math.max(1, Math.ceil((cached.lockedUntil - now) / 1000)),
      locked: true
    };
  }

  try {
    await ensureRateLimitsTable();

    const res = await query(
      `INSERT INTO rate_limits (rate_key, hit_count, reset_at, locked_until, updated_at)
       VALUES ($1, 1, NOW() + ($2::double precision * interval '1 millisecond'), NULL, NOW())
       ON CONFLICT (rate_key) DO UPDATE SET
         hit_count = CASE
           WHEN rate_limits.locked_until IS NOT NULL AND rate_limits.locked_until > NOW() THEN rate_limits.hit_count
           WHEN (rate_limits.locked_until IS NOT NULL AND rate_limits.locked_until <= NOW()) OR rate_limits.reset_at <= NOW() THEN 1
           ELSE rate_limits.hit_count + 1
         END,
         reset_at = CASE
           WHEN rate_limits.locked_until IS NOT NULL AND rate_limits.locked_until > NOW() THEN rate_limits.reset_at
           WHEN (rate_limits.locked_until IS NOT NULL AND rate_limits.locked_until <= NOW()) OR rate_limits.reset_at <= NOW()
             THEN NOW() + ($2::double precision * interval '1 millisecond')
           ELSE rate_limits.reset_at
         END,
         locked_until = CASE
           WHEN rate_limits.locked_until IS NOT NULL AND rate_limits.locked_until > NOW() THEN rate_limits.locked_until
           WHEN (rate_limits.locked_until IS NOT NULL AND rate_limits.locked_until <= NOW()) OR rate_limits.reset_at <= NOW() THEN NULL
           WHEN rate_limits.hit_count + 1 > $3 AND $4 > 0
             THEN NOW() + ($4::double precision * interval '1 millisecond')
           ELSE NULL
         END,
         updated_at = NOW()
       RETURNING
         hit_count,
         locked_until,
         GREATEST(1, CEIL(EXTRACT(EPOCH FROM (COALESCE(locked_until, reset_at) - NOW()))))::int AS reset_in_seconds,
         (locked_until IS NOT NULL AND locked_until > NOW()) AS is_locked`,
      [String(key), safeWindowMs, safeMax, safeLockMs]
    );

    // Opportunistic cleanup of stale expired keys (~2% of calls)
    if (Math.random() < 0.02) {
      query('DELETE FROM rate_limits WHERE reset_at < NOW() AND (locked_until IS NULL OR locked_until < NOW())').catch(() => {});
    }

    const row = res?.rows?.[0];
    if (!row) {
      return checkRateLimit(key, safeMax, safeWindowMs, safeLockMs);
    }

    const hitCount = parseInt(row.hit_count, 10) || 1;
    const isLocked = row.is_locked === true || row.is_locked === 't';
    const resetInSeconds = Math.max(1, parseInt(row.reset_in_seconds, 10) || 1);
    const allowed = hitCount <= safeMax && !isLocked;

    if (!allowed && isLocked && row.locked_until) {
      rateLimitStore.set(`persist_lock_${key}`, {
        count: hitCount,
        resetAt: new Date(row.locked_until).getTime(),
        lockedUntil: new Date(row.locked_until).getTime()
      });
    } else if (allowed) {
      rateLimitStore.delete(`persist_lock_${key}`);
    }

    return {
      allowed,
      remaining: allowed ? Math.max(0, safeMax - hitCount) : 0,
      resetInSeconds,
      locked: isLocked
    };
  } catch (err) {
    // Graceful fallback to in-memory checkRateLimit if DB error occurs
    return checkRateLimit(key, safeMax, safeWindowMs, safeLockMs);
  }
}

export async function recordFailedAuthPersistent(key, maxFails = 5, lockDurationMs = 15 * 60 * 1000) {
  return checkPersistentRateLimit(`auth_fail_${key}`, maxFails, lockDurationMs, lockDurationMs);
}

export async function clearFailedAuthPersistent(key) {
  const fullKey = `auth_fail_${key}`;
  rateLimitStore.delete(fullKey);
  rateLimitStore.delete(`persist_lock_${fullKey}`);
  try {
    await query('DELETE FROM rate_limits WHERE rate_key = $1', [fullKey]);
  } catch (err) {
    // Non-blocking
  }
}

/**
 * Detect common SQL Injection patterns in input strings
 */
export function containsSqlInjection(str) {
  if (typeof str !== 'string') return false;
  const sqlPatterns = [
    /\b(UNION\s+ALL\s+SELECT|UNION\s+SELECT|SELECT\s+.*\s+FROM)\b/i,
    /\b(INSERT\s+INTO|UPDATE\s+.*\s+SET|DELETE\s+FROM)\b/i,
    /\b(DROP\s+TABLE|ALTER\s+TABLE|EXEC(\s|\+)+(s|x)p_)\b/i,
    /\b(OR|AND)\s+["']?\d+["']?\s*=\s*["']?\d+["']?/i
  ];
  return sqlPatterns.some(pattern => pattern.test(str));
}

/**
 * Sanitize text to prevent Cross-Site Scripting (XSS)
 */
export function sanitizeXss(str) {
  if (typeof str !== 'string') return str;
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;')
    .replace(/\//g, '&#x2F;');
}

/**
 * Standard Security Headers to attach to all HTTP responses
 */
export function applySecurityHeaders(res) {
  if (!res || !res.setHeader) return;
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
}
