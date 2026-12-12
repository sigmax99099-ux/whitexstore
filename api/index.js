import url from 'url';
import { checkRateLimit, checkPersistentRateLimit, applySecurityHeaders } from '../lib/security.js';
import { getClientIp, extractToken } from '../lib/auth.js';

// Auth
import authRegister from '../server/auth/register.js';
import authLogin from '../server/auth/login.js';
import authLogout from '../server/auth/logout.js';
import authMe from '../server/auth/me.js';
import authUpdateProfile from '../server/auth/update-profile.js';
import authForgot from '../server/auth/forgot-password.js';
import authReset from '../server/auth/reset-password.js';
import authGoogle from '../server/auth/google.js';

// Products
import productsList from '../server/products/list.js';
import productDetail from '../server/products/[id].js';
import productImage from '../server/products/image.js';

// Orders
import ordersSubmit from '../server/orders/submit.js';
import ordersMyOrders from '../server/orders/my-orders.js';

// Wallet
import walletMethods from '../server/wallet/methods.js';
import walletSubmit from '../server/wallet/submit.js';
import walletHistory from '../server/wallet/history.js';
import walletAutopayInit from '../server/wallet/autopay-init.js';
import walletAutopayStatus from '../server/wallet/autopay-status.js';
import walletAutopayWebhook from '../server/wallet/autopay-webhook.js';
import walletImage from '../server/wallet/image.js';

// Notifications
import notifyHandler from '../server/notify.js';

// Admin
import adminLogin from '../server/admin/login.js';
import adminMe from '../server/admin/me.js';
import adminStats from '../server/admin/stats.js';
import adminProducts from '../server/admin/products.js';
import adminAddProduct from '../server/admin/add-product.js';
import adminCategories from '../server/admin/categories.js';
import adminPlans from '../server/admin/plans.js';
import adminAddPlan from '../server/admin/add-plan.js';
import adminKeys from '../server/admin/keys.js';
import adminAddKeys from '../server/admin/add-keys.js';
import adminOrders from '../server/admin/orders.js';
import adminApproveOrder from '../server/admin/approve-order.js';
import adminRejectOrder from '../server/admin/reject-order.js';
import adminWallets from '../server/admin/wallets.js';
import adminApproveWallet from '../server/admin/approve-wallet.js';
import adminRejectWallet from '../server/admin/reject-wallet.js';
import adminWalletAdjust from '../server/admin/wallet-adjust.js';
import adminUploadGatewayImage from '../server/admin/upload-gateway-image.js';
import adminDownloadLinks from '../server/admin/download-links.js';
import adminUsers from '../server/admin/users.js';
import adminSettings from '../server/admin/settings.js';
import adminResellerPrices from '../server/admin/reseller-prices.js';
import adminResets from '../server/admin/resets.js';
import adminKeyLicenseCheck from '../server/admin/keylicense-check.js';
import adminPaymentMethods from '../server/admin/payment-methods.js';
import adminSupplierApis from '../server/admin/supplier-apis.js';
import adminSupplierVariants from '../server/admin/supplier-variants.js';
import adminRetryPending from '../server/admin/retry-pending.js';
import adminSupplierSettings from '../server/admin/supplier-settings.js';
import adminProductMappings from '../server/admin/product-mappings.js';
import adminSyncProducts from '../server/admin/sync-products.js';
import adminDeliveries from '../server/admin/deliveries.js';
import adminCronRetryDeliveries from '../server/admin/cron-retry-deliveries.js';
import adminHwidReset from '../server/admin/hwid-reset.js';
import adminDiscordTest from '../server/admin/discord-check.js';
import adminChangeCredentials from '../server/admin/change-credentials.js';
import adminSocialLinks from '../server/admin/social-links.js';
import adminRedeemCodes from '../server/admin/redeem-codes.js';
import adminBanners from '../server/admin/banners.js';
import adminVerifyGate from '../server/admin/verify-gate.js';

// Public Settings, Social Links, Redeem Codes & Banners
import publicSettings from '../server/settings.js';
import publicSocialLinks from '../server/social-links.js';
import redeemValidate from '../server/redeem/validate.js';
import publicBanners from '../server/banners.js';

// Referrals
import referralValidate from '../server/referrals/validate.js';
import referralMyInfo from '../server/referrals/my-info.js';
import adminReferrals from '../server/admin/referrals.js';

// Reseller API System
import resellerMe from '../server/reseller/me.js';
import resellerProducts from '../server/reseller/products.js';
import resellerCreateKey from '../server/reseller/create-key.js';
import resellerOrders from '../server/reseller/orders.js';
import resellerPortal from '../server/reseller/portal.js';
import adminResellerApi from '../server/admin/reseller-api.js';

// Security Verification
import securityVerify from '../server/security/verify.js';

const routes = {
  // Public Settings, Social Links & Banners
  '/api/settings': publicSettings,
  '/api/banners': publicBanners,
  '/api/social-links': publicSocialLinks,
  '/api/redeem/validate': redeemValidate,
  '/api/security/verify': securityVerify,

  // Referrals (Public & Client)
  '/api/referrals/validate': referralValidate,
  '/api/referrals/my-info': referralMyInfo,

  // Auth
  '/api/auth/register': authRegister,
  '/api/auth/login': authLogin,
  '/api/auth/logout': authLogout,
  '/api/auth/me': authMe,
  '/api/auth/update-profile': authUpdateProfile,
  '/api/auth/forgot-password': authForgot,
  '/api/auth/reset-password': authReset,
  '/api/auth/google': authGoogle,

  // Products
  '/api/products/list': productsList,
  '/api/products/image': productImage,

  // Categories (Public)
  '/api/categories': adminCategories,

  // Download Links (Admin)
  '/api/admin/download-links': adminDownloadLinks,

  // Orders
  '/api/orders/submit': ordersSubmit,
  '/api/orders/my-orders': ordersMyOrders,

  // Wallet
  '/api/wallet/methods': walletMethods,
  '/api/wallet/image': walletImage,
  '/api/wallet/submit': walletSubmit,
  '/api/wallet/history': walletHistory,
  '/api/wallet/autopay-init': walletAutopayInit,
  '/api/wallet/autopay-status': walletAutopayStatus,
  '/api/wallet/autopay-webhook': walletAutopayWebhook,

  // Notify
  '/api/notify': notifyHandler,

  // Admin
  '/api/admin/login': adminLogin,
  '/api/admin/logout': authLogout,
  '/api/admin/verify-gate': adminVerifyGate,
  '/api/admin/me': adminMe,
  '/api/admin/stats': adminStats,
  '/api/admin/products': adminProducts,
  '/api/admin/add-product': adminAddProduct,
  '/api/admin/categories': adminCategories,
  '/api/admin/plans': adminPlans,
  '/api/admin/add-plan': adminAddPlan,
  '/api/admin/keys': adminKeys,
  '/api/admin/add-keys': adminAddKeys,
  '/api/admin/orders': adminOrders,
  '/api/admin/approve-order': adminApproveOrder,
  '/api/admin/reject-order': adminRejectOrder,
  '/api/admin/wallets': adminWallets,
  '/api/admin/approve-wallet': adminApproveWallet,
  '/api/admin/reject-wallet': adminRejectWallet,
  '/api/admin/wallet/adjust': adminWalletAdjust,
  '/api/admin/upload/gateway-image': adminUploadGatewayImage,
  '/api/admin/download-links': adminDownloadLinks,
  '/api/admin/users': adminUsers,
  '/api/admin/settings': adminSettings,
  '/api/admin/reseller-prices': adminResellerPrices,
  '/api/admin/resets': adminResets,
  '/api/admin/keylicense-check': adminKeyLicenseCheck,
  '/api/admin/payment-methods': adminPaymentMethods,
  '/api/admin/supplier-apis': adminSupplierApis,
  '/api/admin/supplier-variants': adminSupplierVariants,
  '/api/admin/retry-pending': adminRetryPending,
  '/api/admin/supplier-settings': adminSupplierSettings,
  '/api/admin/product-mappings': adminProductMappings,
  '/api/admin/sync-products': adminSyncProducts,
  '/api/admin/deliveries': adminDeliveries,
  '/api/admin/cron/retry-deliveries': adminCronRetryDeliveries,
  '/api/admin/hwid-reset': adminHwidReset,
  '/api/admin/discord-test': adminDiscordTest,
  '/api/admin/change-credentials': adminChangeCredentials,
  '/api/admin/social-links': adminSocialLinks,
  '/api/admin/redeem-codes': adminRedeemCodes,
  '/api/admin/banners': adminBanners,
  '/api/admin/referrals': adminReferrals,
  '/api/admin/referrals/settings': adminReferrals,

  // Reseller Programmatic API (v1 & direct)
  '/api/v1/reseller/me': resellerMe,
  '/api/v1/reseller/balance': resellerMe,
  '/api/v1/reseller/products': resellerProducts,
  '/api/v1/reseller/create-key': resellerCreateKey,
  '/api/v1/reseller/orders': resellerOrders,
  '/api/v1/reseller/keys': resellerOrders,

  '/api/reseller/me': resellerMe,
  '/api/reseller/balance': resellerMe,
  '/api/reseller/products': resellerProducts,
  '/api/reseller/create-key': resellerCreateKey,
  '/api/reseller/orders': resellerOrders,
  '/api/reseller/keys': resellerOrders,

  // Reseller Dashboard Portal
  '/api/reseller/portal-info': resellerPortal,
  '/api/reseller/regenerate-key': resellerPortal,

  // Admin Reseller API Management
  '/api/admin/reseller-api': adminResellerApi,
  '/api/admin/reseller-api/overview': adminResellerApi,
  '/api/admin/reseller-api/toggle-global': adminResellerApi,
  '/api/admin/reseller-api/toggle-user': adminResellerApi,
  '/api/admin/reseller-api/regenerate-key': adminResellerApi,
};

const PERSISTENT_RATE_POLICIES = [
  { match: (p, m) => p === '/api/admin/login' && m === 'POST', max: 10, windowMs: 15 * 60 * 1000, lockMs: 15 * 60 * 1000, keySuffix: 'admin_login' },
  { match: (p, m) => p === '/api/admin/verify-gate' && m === 'POST', max: 6, windowMs: 10 * 60 * 1000, lockMs: 10 * 60 * 1000, keySuffix: 'gate_verify' },
  { match: (p, m) => (p === '/api/auth/forgot-password' || p === '/api/auth/reset-password') && m === 'POST', max: 5, windowMs: 10 * 60 * 1000, lockMs: 10 * 60 * 1000, keySuffix: 'auth_reset' },
  { match: (p, m) => (p === '/api/auth/login' || p === '/api/auth/register' || p === '/api/auth/google') && m === 'POST', max: 10, windowMs: 60 * 1000, lockMs: 2 * 60 * 1000, keySuffix: 'auth_entry' },
  { match: (p, m) => p === '/api/redeem/validate' && m === 'POST', max: 10, windowMs: 60 * 1000, lockMs: 2 * 60 * 1000, keySuffix: 'redeem' },
  { match: (p, m) => (p === '/api/orders/submit' || p === '/api/wallet/submit' || p === '/api/wallet/autopay-init') && m === 'POST', max: 12, windowMs: 60 * 1000, lockMs: 2 * 60 * 1000, keySuffix: 'checkout' },
  { match: (p, m) => (p === '/api/v1/reseller/create-key' || p === '/api/reseller/create-key') && m === 'POST', max: 30, windowMs: 60 * 1000, lockMs: 60 * 1000, keySuffix: 'reseller_create', includeApiKey: true },
  { match: (p, m) => (p === '/api/notify' || p === '/api/security/verify') && m === 'POST', max: 15, windowMs: 60 * 1000, lockMs: 2 * 60 * 1000, keySuffix: 'public_post' }
];

const RATE_LIMIT_EXEMPT_PATHS = new Set([
  '/api/wallet/autopay-webhook',
  '/api/admin/cron/retry-deliveries',
  '/api/products/image',
  '/api/wallet/image'
]);

function rejectRateLimited(res, rateCheck, maxRequests) {
  res.setHeader('X-RateLimit-Limit', maxRequests);
  res.setHeader('X-RateLimit-Remaining', 0);
  res.setHeader('X-RateLimit-Reset', rateCheck.resetInSeconds);
  res.setHeader('Retry-After', rateCheck.resetInSeconds);
  return res.status(429).json({
    success: false,
    rate_limited: true,
    message: rateCheck.locked
      ? `Security lockout active. Too many requests. Please wait ${rateCheck.resetInSeconds}s before retrying.`
      : `Too many requests. Please wait ${rateCheck.resetInSeconds}s and try again.`,
    retry_after_seconds: rateCheck.resetInSeconds
  });
}

export default async function handler(req, res) {
  // 1. CORS & Response helper headers (strict origin allowlist)
  const reqOrigin = String(req.headers.origin || '').trim();
  const allowedOrigins = new Set([
    'https://whitexmods.shop',
    'https://www.whitexmods.shop',
    'https://whitexsttore.vercel.app'
  ]);
  if (process.env.SITE_URL) {
    allowedOrigins.add(String(process.env.SITE_URL).replace(/\/+$/, ''));
  }
  const isLocalDevOrigin = process.env.NODE_ENV !== 'production'
    && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(reqOrigin);

  if (reqOrigin && (allowedOrigins.has(reqOrigin) || isLocalDevOrigin)) {
    res.setHeader('Access-Control-Allow-Origin', reqOrigin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, Cookie, X-API-Key, x-api-key, X-WX-Verify, x-wx-verify');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  // Ensure helper methods on res for environments where they may be missing
  if (!res.status) {
    res.status = (code) => {
      res.statusCode = code;
      return res;
    };
  }
  if (!res.json) {
    res.json = (data) => {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify(data));
      return res;
    };
  }

  req.headers = req.headers || {};

  const parsedUrl = url.parse(req.url, true);

  // Attach and merge query params
  req.query = { ...parsedUrl.query, ...(req.query || {}) };

  // Parse body if it came as a raw string
  if (typeof req.body === 'string' && req.body.trim()) {
    req.rawBody = req.body;
    try {
      req.body = JSON.parse(req.body);
    } catch (e) {}
  }

  // Resolve target pathname using multiple strategies
  let pathname = '';

  // Strategy A: Vercel catch-all [...path] param (array or string)
  if (req.query.path) {
    const pathSegments = Array.isArray(req.query.path) ? req.query.path.join('/') : req.query.path;
    pathname = '/api/' + pathSegments;
  }
  // Strategy B: Rewrite query param (__path)
  else if (req.query.__path !== undefined && req.query.__path !== '') {
    pathname = '/api/' + req.query.__path;
  }
  // Strategy C: Vercel x-matched-path header (when not matching dynamic pattern literally)
  else if (req.headers['x-matched-path'] && !req.headers['x-matched-path'].includes('[...path]') && req.headers['x-matched-path'] !== '/api/index') {
    pathname = req.headers['x-matched-path'];
  }
  // Strategy D: Direct URL path
  else {
    pathname = parsedUrl.pathname || '/api';
  }

  // Clean trailing slashes, duplicate slashes, and query remnants
  pathname = pathname.split('?')[0].replace(/\/+/g, '/');
  if (pathname.length > 1 && pathname.endsWith('/')) {
    pathname = pathname.slice(0, -1);
  }

  // 1. Enforce HTTP security response headers
  applySecurityHeaders(res);

  // 2. Multi-tier sliding window rate limiting (global flood cap + persistent route limits)
  const clientIp = getClientIp(req);
  const method = String(req.method || 'GET').toUpperCase();

  if (!RATE_LIMIT_EXEMPT_PATHS.has(pathname)) {
    // Global per-IP burst shield across all API endpoints combined
    const globalLimit = 180;
    const globalCheck = checkRateLimit(`${clientIp}__global`, globalLimit, 60 * 1000, 60 * 1000);
    if (!globalCheck.allowed) {
      return rejectRateLimited(res, globalCheck, globalLimit);
    }

    const persistentPolicy = PERSISTENT_RATE_POLICIES.find(pol => pol.match(pathname, method));
    let routeMax;
    let routeCheck;

    if (persistentPolicy) {
      routeMax = persistentPolicy.max;
      let rateKey = `${clientIp}_${persistentPolicy.keySuffix}`;
      if (persistentPolicy.includeApiKey) {
        const rawApiKey = String(req.headers['x-api-key'] || '').trim();
        if (rawApiKey) rateKey += `_${rawApiKey.slice(0, 12)}`;
      }
      routeCheck = await checkPersistentRateLimit(rateKey, routeMax, persistentPolicy.windowMs, persistentPolicy.lockMs);
      req._rateLimitChecked = true;
    } else {
      const isWrite = method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE';
      routeMax = pathname.startsWith('/api/admin/') ? 120 : (isWrite ? 30 : 120);
      routeCheck = checkRateLimit(`${clientIp}_${pathname}`, routeMax, 60 * 1000, 0);
    }

    res.setHeader('X-RateLimit-Limit', routeMax);
    res.setHeader('X-RateLimit-Remaining', routeCheck.remaining);
    res.setHeader('X-RateLimit-Reset', routeCheck.resetInSeconds);

    if (!routeCheck.allowed) {
      return rejectRateLimited(res, routeCheck, routeMax);
    }
  }

  // 3. Early Admin Authentication Gatekeeper (protects all /api/admin/* endpoints from unauthorized probing)
  if (pathname.startsWith('/api/admin/') && pathname !== '/api/admin/login' && pathname !== '/api/admin/logout' && pathname !== '/api/admin/verify-gate' && pathname !== '/api/admin/cron/retry-deliveries') {
    const adminToken = extractToken(req, 'admin_token');
    if (!adminToken) {
      return res.status(401).json({
        success: false,
        authenticated: false,
        message: 'Access denied. Administrator token required.'
      });
    }
  }

  // Health check
  if (pathname === '/api' || pathname === '/api/index' || pathname === '/api/index.js' || pathname === '/api/[...path]') {
    return res.status(200).json({
      status: 'online',
      service: 'White X Store API',
      functions: 'consolidated-single-lambda',
      timestamp: new Date().toISOString()
    });
  }

  // Check static route match
  const matchedHandler = routes[pathname];
  if (matchedHandler) {
    try {
      return await matchedHandler(req, res);
    } catch (err) {
      console.error(`Handler error for ${pathname}:`, err);
      return res.status(500).json({ success: false, message: err.message || 'Internal Server Error' });
    }
  }

  // Check dynamic route: /api/products/:id
  const productMatch = pathname.match(/^\/api\/products\/([^/]+)$/);
  if (productMatch) {
    req.query.id = productMatch[1];
    try {
      return await productDetail(req, res);
    } catch (err) {
      console.error(`Product detail error for ${pathname}:`, err);
      return res.status(500).json({ success: false, message: err.message || 'Failed to load product' });
    }
  }

  return res.status(404).json({
    success: false,
    message: `API endpoint not found: ${pathname}`
  });
}
