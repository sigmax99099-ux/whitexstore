import { query } from '../../lib/db.js';
import { serveStoredImage, tryServeCachedMedia } from '../../lib/image-serve.js';

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  const methodId = parseInt(req.query?.id || '0', 10);
  const col = req.query?.field === 'logo' ? 'logo_url' : 'qr_image';
  if (!methodId || isNaN(methodId)) {
    res.statusCode = 400;
    return res.end('Invalid method ID');
  }

  const v = String(req.query?.v || '').slice(0, 16);
  const cacheKey = `pm:${methodId}:${col}:${v}`;
  if (v && tryServeCachedMedia(req, res, cacheKey)) return;

  try {
    const r = await query(`SELECT ${col} as img FROM payment_methods WHERE id = $1 LIMIT 1`, [methodId]);
    const raw = r.rows[0]?.img || null;
    if (!raw) {
      res.statusCode = 404;
      return res.end('Image not found');
    }
    serveStoredImage(req, res, raw, cacheKey);
  } catch (err) {
    res.statusCode = 500;
    res.end('Image fetch error');
  }
}
