import crypto from 'crypto';

const _imgCache = new Map();
const MAX_CACHE_ENTRIES = 80;
const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif']);

function setCachedMedia(key, entry) {
  if (_imgCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = _imgCache.keys().next().value;
    if (oldestKey) _imgCache.delete(oldestKey);
  }
  _imgCache.set(key, entry);
}

/**
 * Decodes data:image/...;base64,... or redirects external URLs with aggressive HTTP caching.
 */
export function serveStoredImage(req, res, rawValue, cacheKey) {
  if (!rawValue || typeof rawValue !== 'string') {
    res.statusCode = 404;
    res.end('Image not found');
    return;
  }

  const trimmed = rawValue.trim();

  if (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('/')) {
    res.statusCode = 302;
    res.setHeader('Location', trimmed);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.end();
    return;
  }

  let entry = cacheKey ? _imgCache.get(cacheKey) : null;
  if (!entry || entry.sourceHash !== md5Short(trimmed)) {
    const match = trimmed.match(/^data:([^;]+);base64,(.+)$/s);
    if (!match) {
      res.statusCode = 404;
      res.end('Invalid image format');
      return;
    }
    const contentType = String(match[1] || '').toLowerCase().trim();
    if (!ALLOWED_IMAGE_MIMES.has(contentType)) {
      res.statusCode = 400;
      res.end('Unsupported image format');
      return;
    }
    const buf = Buffer.from(match[2], 'base64');
    const etag = `"${md5Short(trimmed)}"`;
    entry = { contentType, buf, etag, sourceHash: etag.slice(1, -1) };
    if (cacheKey) setCachedMedia(cacheKey, entry);
  }

  if (req?.headers?.['if-none-match'] === entry.etag) {
    res.statusCode = 304;
    res.setHeader('ETag', entry.etag);
    res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
    res.end();
    return;
  }

  res.statusCode = 200;
  res.setHeader('Content-Type', entry.contentType);
  res.setHeader('Content-Length', String(entry.buf.length));
  res.setHeader('Content-Disposition', 'inline');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('ETag', entry.etag);
  res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
  res.end(entry.buf);
}

export function tryServeCachedMedia(req, res, cacheKey) {
  if (!cacheKey) return false;
  const cached = _imgCache.get(cacheKey);
  if (!cached) return false;
  if (req?.headers?.['if-none-match'] === cached.etag) {
    res.statusCode = 304;
    res.setHeader('ETag', cached.etag);
    res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
    res.end();
    return true;
  }
  res.statusCode = 200;
  res.setHeader('Content-Type', cached.contentType);
  res.setHeader('Content-Length', String(cached.buf.length));
  res.setHeader('Content-Disposition', 'inline');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.setHeader('ETag', cached.etag);
  res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
  res.end(cached.buf);
  return true;
}

export function md5Short(str) {
  return crypto.createHash('md5').update(String(str || '')).digest('hex').slice(0, 10);
}

/**
 * Converts heavy inline data:image URLs into light cacheable endpoint URLs,
 * preserving normal HTTPS URLs untouched.
 */
export function buildCompactImageUrl(externalUrl, hashValue, endpointBase) {
  if (externalUrl && typeof externalUrl === 'string' && externalUrl.trim()) {
    return externalUrl.trim();
  }
  const cleanHash = String(hashValue || '').trim();
  // md5('') === d41d8cd98f00b204e9800998ecf8427e -> empty image
  if (!cleanHash || cleanHash.startsWith('d41d8cd98f')) {
    return null;
  }
  const sep = endpointBase.includes('?') ? '&' : '?';
  return `${endpointBase}${sep}v=${cleanHash.slice(0, 10)}`;
}
