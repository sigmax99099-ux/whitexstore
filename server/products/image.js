import { query } from '../../lib/db.js';
import { serveStoredImage, tryServeCachedMedia } from '../../lib/image-serve.js';

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  const productId = parseInt(req.query?.id || '0', 10);
  if (!productId || isNaN(productId)) {
    res.statusCode = 400;
    return res.end('Invalid product ID');
  }

  const v = String(req.query?.v || '').slice(0, 16);
  const cacheKey = `prod:${productId}:${v}`;
  if (v && tryServeCachedMedia(req, res, cacheKey)) return;

  try {
    const r = await query('SELECT image FROM products WHERE id = $1 LIMIT 1', [productId]);
    const raw = r.rows[0]?.image || null;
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
