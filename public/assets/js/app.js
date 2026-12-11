// Client Security Console Warning
try {
  console.log('%cWHITE X STORE SECURITY PROTOCOL', 'color: #f43f5e; font-size: 16px; font-weight: 800;');
  console.log('%cClient session protected. Never share authentication tokens or execute untrusted scripts in this console.', 'color: #94a3b8; font-size: 12px;');
} catch (e) { }

// Bulletproof client fetch interceptor: injects Authorization Bearer and handles unauthorized redirects
if (!window._wxFetchWrapped) {
  window._wxFetchWrapped = true;
  const _clientOriginalFetch = window.fetch;
  const setReqHeader = (headersObj, name, value) => {
    if (headersObj instanceof Headers) {
      if (!headersObj.has(name)) headersObj.set(name, value);
    } else if (Array.isArray(headersObj)) {
      if (!headersObj.some(pair => String(pair[0]).toLowerCase() === name.toLowerCase())) {
        headersObj.push([name, value]);
      }
    } else {
      const lower = name.toLowerCase();
      if (!headersObj[name] && !headersObj[lower]) {
        headersObj[name] = value;
      }
    }
  };

  window.fetch = async function (input, init) {
    init = init || {};
    init.credentials = init.credentials || 'include';
    const userToken = localStorage.getItem('wx_token');
    const urlStr = typeof input === 'string' ? input : (input && input.url ? input.url : '');

    if (userToken && urlStr.includes('/api/') && !urlStr.includes('/api/admin/')) {
      init.headers = init.headers || {};
      setReqHeader(init.headers, 'Authorization', 'Bearer ' + userToken);
    }

    // Inject White X Security session token when available (memory or recent entry gate session)
    let verifyToken = (typeof Store !== 'undefined' && Store.wxSessionToken) ? Store.wxSessionToken : '';
    if (!verifyToken) {
      try {
        const storedTok = sessionStorage.getItem('wx_cf_session_token');
        const storedTs = parseInt(sessionStorage.getItem('wx_cf_session_ts') || '0', 10);
        if (storedTok && storedTs && (Date.now() - storedTs) < 12 * 60 * 1000) {
          verifyToken = storedTok;
          if (typeof Store !== 'undefined') Store.wxSessionToken = storedTok;
        }
      } catch (e) { }
    }
    if (verifyToken && urlStr.includes('/api/')) {
      init.headers = init.headers || {};
      setReqHeader(init.headers, 'X-WX-Verify', verifyToken);
    }

    const response = await _clientOriginalFetch.call(this, input, init);

    // If unauthorized on protected client pages, clear token and redirect to login
    if (response.status === 401 && (location.pathname.endsWith('/dashboard.html') || location.pathname.endsWith('/wallet.html'))) {
      localStorage.removeItem('wx_token');
      if (urlStr.includes('/api/auth/me') || urlStr.includes('/api/orders/') || urlStr.includes('/api/wallet/')) {
        const redirect = encodeURIComponent(window.location.pathname + window.location.search);
        window.location.href = `/login.html?redirect=${redirect}`;
      }
    }

    return response;
  };
}

const Store = {
  theme: localStorage.getItem('wx_theme') || 'dark',
  currency: localStorage.getItem('wx_currency') || 'NPR',
  rates: { USD: 1, NPR: 155.00, INR: 100.00, NPR_INR: 1.60, PKR: 278.00, BDT: 119.50 },
  user: null,
  isCaptchaPassed: false,
  wxVerifyToken: null,
  wxSessionToken: null,
  turnstile: {
    enabled: false,
    siteKey: '',
    entryGate: false
  },
  googleAuth: {
    enabled: false,
    clientId: ''
  },
  siteSettings: {
    whatsapp_number: '+9779800000000',
    site_notice: '',
    min_topup_npr: 200,
    show_currency_rates_card: true
  },
  announcementPopup: null
};

// Apply initial theme immediately before DOM to avoid flicker
document.documentElement.setAttribute('data-theme', Store.theme);
if (document.body) document.body.setAttribute('data-theme', Store.theme);

// Overlap network fetches with HTML/DOM parsing for instant page loads
window._earlySettingsPromise = fetch('/api/settings').catch(() => null);
if ((location.pathname === '/' || location.pathname.includes('index') || location.pathname.includes('products')) &&
    !location.pathname.includes('/white')) {
  setTimeout(() => {
    if (typeof fetchProductsListCached === 'function') fetchProductsListCached();
  }, 0);
}

// Initialize Application (parallel auth + settings fetch for faster load)
document.addEventListener('DOMContentLoaded', async () => {
  initThemeToggle();
  initIntroScreen();
  try {
    const cachedRaw = localStorage.getItem('wx_cache_settings_v1');
    if (cachedRaw) {
      const cached = JSON.parse(cachedRaw);
      if (cached?.turnstile?.enabled && cached?.turnstile?.site_key) {
        Store.turnstile = {
          enabled: true,
          siteKey: String(cached.turnstile.site_key || '').trim(),
          entryGate: Boolean(cached.turnstile.entry_gate)
        };
        if (Store.turnstile.entryGate) initCloudflareEntryGate();
      }
      if (cached?.google_auth?.enabled && cached?.google_auth?.client_id) {
        Store.googleAuth = {
          enabled: true,
          clientId: String(cached.google_auth.client_id || '').trim()
        };
      }
    }
  } catch (e) { }
  initCurrencySelector();
  initMobileNav();
  initInstantNavigationPrefetch();
  init3DTilt();
  await Promise.all([checkAuth(), loadRatesAndSettings()]);
  initWhatsAppWidget();
});

/* ==============================================================
   DAY / NIGHT THEME TOGGLE (3D SUN / MOON WITH HIGH-CONTRAST)
   ============================================================== */
function initThemeToggle() {
  document.documentElement.setAttribute('data-theme', Store.theme);
  if (document.body) document.body.setAttribute('data-theme', Store.theme);

  // Hook up any existing theme toggle buttons
  document.querySelectorAll('.btn-theme-toggle').forEach(btn => {
    updateThemeToggleUI(btn);
    if (!btn._hasThemeClick) {
      btn._hasThemeClick = true;
      btn.addEventListener('click', toggleTheme);
    }
  });

  // Also hook up drawer theme buttons
  document.querySelectorAll('.drawer-theme-btn').forEach(btn => {
    const t = btn.getAttribute('data-theme-val');
    btn.classList.toggle('active', t === Store.theme);
  });
}

function setThemeMode(newTheme) {
  if (newTheme !== 'dark' && newTheme !== 'light') return;
  Store.theme = newTheme;
  localStorage.setItem('wx_theme', Store.theme);
  document.documentElement.setAttribute('data-theme', Store.theme);
  if (document.body) document.body.setAttribute('data-theme', Store.theme);

  document.querySelectorAll('.btn-theme-toggle').forEach(btn => updateThemeToggleUI(btn));
  document.querySelectorAll('.drawer-theme-btn').forEach(btn => {
    const t = btn.getAttribute('data-theme-val');
    btn.classList.toggle('active', t === Store.theme);
  });

  window.dispatchEvent(new CustomEvent('themeChanged', { detail: { theme: Store.theme } }));
}

function toggleTheme() {
  const next = Store.theme === 'dark' ? 'light' : 'dark';
  setThemeMode(next);
}

function getThemeIconSvg(theme) {
  if (theme === 'light') {
    return `<svg class="theme-icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;
  }
  return `<svg class="theme-icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>`;
}

function updateThemeToggleUI(btn) {
  if (!btn) return;
  if (Store.theme === 'light') {
    btn.innerHTML = getThemeIconSvg('light');
    btn.title = 'Switch to Dark Mode';
    btn.setAttribute('aria-label', 'Switch to Dark Mode');
  } else {
    btn.innerHTML = getThemeIconSvg('dark');
    btn.title = 'Switch to Light Mode';
    btn.setAttribute('aria-label', 'Switch to Light Mode');
  }
}

window.toggleTheme = toggleTheme;
window.setThemeMode = setThemeMode;

/* ==============================================================
   INTRO SCREEN (ULTRA-FAST & SOFT NON-BLOCKING FADE)
   ============================================================== */
function initIntroScreen() {
  const intro = document.getElementById('intro-screen');
  if (intro) intro.style.display = 'none';
  try { sessionStorage.setItem('wx_intro_seen', 'true'); } catch (e) { }
}

/* ==============================================================
   CURRENCY SWITCHER & CONVERSION
   ============================================================== */
function getCurrencySymbol(curr = Store.currency) {
  if (curr === 'USD') return '$';
  if (curr === 'INR') return '₹';
  if (curr === 'BDT') return '৳';
  return 'Rs.';
}

function initCurrencySelector() {
  const buttons = document.querySelectorAll('.currency-btn, .drawer-cur-btn, .cur-tab-btn');
  buttons.forEach(btn => {
    const cur = btn.getAttribute('data-currency') || btn.getAttribute('data-cur');
    btn.classList.toggle('active', cur === Store.currency);

    btn.addEventListener('click', () => {
      if (cur) setCurrency(cur);
    });
  });
}

function setCurrency(newCurrency) {
  Store.currency = newCurrency;
  localStorage.setItem('wx_currency', newCurrency);

  // Update UI buttons
  document.querySelectorAll('.currency-btn, .drawer-cur-btn, .cur-tab-btn').forEach(btn => {
    const cur = btn.getAttribute('data-currency') || btn.getAttribute('data-cur');
    btn.classList.toggle('active', cur === newCurrency);
  });

  // Update Header & Drawer Currency Pills
  updateCurrencyPillUI();

  // Re-render prices dynamically
  updateAllPricesOnPage();

  // Dispatch event for page-specific listeners
  window.dispatchEvent(new CustomEvent('currencyChanged', { detail: { currency: newCurrency } }));
}

function formatWalletBalance(balanceNpr, currency = Store.currency) {
  const npr = parseFloat(balanceNpr) || 0;
  const nprRate = Store.rates.NPR || 155.00;
  const usd = npr / nprRate;

  if (currency === 'NPR') {
    return `NPR ${Math.round(npr).toLocaleString()}`;
  } else if (currency === 'INR') {
    const nprInrRate = parseFloat(Store.rates.NPR_INR || 0);
    const inr = nprInrRate > 0 ? (npr / nprInrRate) : (usd * (Store.rates.INR || 100.00));
    return `₹${Math.round(inr).toLocaleString()}`;
  } else if (currency === 'PKR') {
    const pkr = usd * (Store.rates.PKR || 278.00);
    return `Rs. ${Math.round(pkr).toLocaleString()}`;
  } else if (currency === 'BDT') {
    const bdt = usd * (Store.rates.BDT || 119.50);
    return `৳${Math.round(bdt).toLocaleString()}`;
  } else {
    return `$${usd.toFixed(2)}`;
  }
}

function updateCurrencyPillUI() {
  document.querySelectorAll('.cur-tab-btn, .drawer-cur-btn').forEach(btn => {
    const cur = btn.getAttribute('data-cur');
    btn.classList.toggle('active', cur === Store.currency);
  });

  const trigger = document.getElementById('currency-pill-trigger-text');
  if (trigger) {
    const symbol = getCurrencySymbol(Store.currency);
    trigger.textContent = `${symbol} ${Store.currency}`;
  }
  document.querySelectorAll('.currency-pill-opt').forEach(opt => {
    opt.classList.toggle('active', opt.getAttribute('data-cur') === Store.currency);
  });

  if (Store.user) {
    const formatted = formatWalletBalance(Store.user.wallet_balance, Store.currency);
    const balEl = document.getElementById('hdr-wallet-bal');
    if (balEl) balEl.textContent = formatted;

    const drawerBal = document.getElementById('drawer-wallet-val');
    if (drawerBal) drawerBal.textContent = formatted;

    const statBal = document.getElementById('stat-row-balance');
    if (statBal) statBal.textContent = formatted;

    const dashBal = document.getElementById('dash-wallet-bal');
    if (dashBal) dashBal.textContent = formatted;

    const overBal = document.getElementById('overview-wallet-bal');
    if (overBal) overBal.textContent = formatted;
  }
}

function formatPrice(usdAmount, currency = Store.currency) {
  const num = parseFloat(usdAmount) || 0;
  const rate = Store.rates[currency] || 1;
  const converted = num * rate;

  if (currency === 'NPR') {
    return `NPR ${Math.round(converted).toLocaleString()}`;
  } else if (currency === 'INR') {
    return `₹${Math.round(converted).toLocaleString()}`;
  } else if (currency === 'PKR') {
    return `Rs. ${Math.round(converted).toLocaleString()}`;
  } else if (currency === 'BDT') {
    return `৳${Math.round(converted).toLocaleString()}`;
  } else {
    return `$${converted.toFixed(2)}`;
  }
}

function updateAllPricesOnPage() {
  document.querySelectorAll('[data-usd-price]').forEach(el => {
    const usd = el.getAttribute('data-usd-price');
    el.textContent = formatPrice(usd);
  });
  if (Store.user) {
    const formatted = formatWalletBalance(Store.user.wallet_balance, Store.currency);
    const balEl = document.getElementById('hdr-wallet-bal');
    if (balEl) balEl.textContent = formatted;
    const drawerBal = document.getElementById('drawer-wallet-val');
    if (drawerBal) drawerBal.textContent = formatted;
    const statBal = document.getElementById('stat-row-balance');
    if (statBal) statBal.textContent = formatted;
  }
}

/* ==============================================================
   SETTINGS & RATES LOADER (REAL-TIME SYNC)
   ============================================================== */
function applySettingsPayload(data) {
  if (!data) return;
  if (data.rates) {
    Store.rates = { ...Store.rates, ...data.rates };
    updateAllPricesOnPage();
  }
  if (data.settings && data.settings.min_topup_npr) {
    Store.siteSettings.min_topup_npr = parseFloat(data.settings.min_topup_npr) || 200;
  }
  if (data.show_currency_rates_card !== undefined) {
    Store.siteSettings.show_currency_rates_card = Boolean(data.show_currency_rates_card);
  } else if (data.settings && data.settings.show_currency_rates_card !== undefined) {
    Store.siteSettings.show_currency_rates_card = data.settings.show_currency_rates_card !== 'false';
  }
  if (data.whatsapp_number) {
    Store.siteSettings.whatsapp_number = data.whatsapp_number;
    updateWhatsAppLinks(data.whatsapp_number);
  }
  if (data.site_notice) {
    Store.siteSettings.site_notice = data.site_notice;
    const noticeEl = document.getElementById('site-banner-notice');
    if (noticeEl) {
      noticeEl.textContent = data.site_notice;
      noticeEl.style.display = 'block';
    }
  } else if (data.site_notice === '') {
    const noticeEl = document.getElementById('site-banner-notice');
    if (noticeEl) noticeEl.style.display = 'none';
  }
  if (data.hero_banners) {
    window.currentHeroBannersConfig = data.hero_banners;
    if (typeof renderHeroSlider === 'function') {
      renderHeroSlider();
    }
  }
  if (data.social_links && Array.isArray(data.social_links)) {
    Store.socialLinks = data.social_links;
    const footerUl = document.getElementById('footer-social-links');
    if (footerUl && data.social_links.length > 0) {
      footerUl.innerHTML = data.social_links.map(l => `
        <li>
          <a href="${escapeHtml(l.url)}" target="_blank" rel="noopener noreferrer">
            ${escapeHtml(l.title)}
          </a>
        </li>
      `).join('') + `<li><a href="/dashboard.html">My License Keys</a></li>`;
    }
  }
  if (data.maintenance) {
    handleMaintenanceMode(data.maintenance);
  }
  if (data.turnstile) {
    const prevKey = Store.turnstile.siteKey;
    const prevEnabled = Store.turnstile.enabled;
    Store.turnstile = {
      enabled: Boolean(data.turnstile.enabled && data.turnstile.site_key),
      siteKey: String(data.turnstile.site_key || '').trim(),
      entryGate: Boolean(data.turnstile.entry_gate && data.turnstile.site_key)
    };
    if (Store.turnstile.entryGate && typeof initCloudflareEntryGate === 'function') {
      initCloudflareEntryGate();
    }
    if ((Store.turnstile.enabled !== prevEnabled || Store.turnstile.siteKey !== prevKey) && window._wxCaptchaRegistry) {
      const desiredProvider = Store.turnstile.enabled ? 'turnstile' : 'wxsec';
      Object.entries(window._wxCaptchaRegistry).forEach(([cid, meta]) => {
        const el = document.getElementById(cid);
        if (el && el.getAttribute('data-wx-provider') !== desiredProvider && !(desiredProvider === 'wxsec' && Store.isCaptchaPassed)) {
          setupCaptcha(cid, meta && meta.onSuccess);
        }
      });
    }
  }
  if (data.google_auth) {
    Store.googleAuth = {
      enabled: Boolean(data.google_auth.enabled && data.google_auth.client_id),
      clientId: String(data.google_auth.client_id || '').trim()
    };
    if (window._wxGoogleAuthRegistry) {
      Object.entries(window._wxGoogleAuthRegistry).forEach(([cid, opts]) => {
        setupGoogleAuth(cid, opts);
      });
    }
  }
  if (data.announcement_popup) {
    Store.announcementPopup = data.announcement_popup;
    if (typeof maybeShowAnnouncementPopup === 'function') {
      maybeShowAnnouncementPopup(data.announcement_popup);
    }
  }
  window.dispatchEvent(new CustomEvent('settingsLoaded', { detail: data }));
}

async function loadRatesAndSettings() {
  try {
    const cachedRaw = localStorage.getItem('wx_cache_settings_v1');
    if (cachedRaw) {
      const cached = JSON.parse(cachedRaw);
      if (cached && cached.success) applySettingsPayload(cached);
    }
  } catch (e) { }

  try {
    const res = window._earlySettingsPromise
      ? await window._earlySettingsPromise
      : await fetch('/api/settings');
    window._earlySettingsPromise = null;
    if (res && res.ok) {
      const data = await res.json();
      applySettingsPayload(data);
      try { localStorage.setItem('wx_cache_settings_v1', JSON.stringify(data)); } catch (e) { }
    }
  } catch (err) {
    console.warn('Could not fetch settings:', err);
  }
}

function getCachedProductsList() {
  if (window._wxProductsCache && Array.isArray(window._wxProductsCache.products)) {
    return window._wxProductsCache;
  }
  try {
    const raw = localStorage.getItem('wx_cache_products_v1');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.products)) {
        window._wxProductsCache = parsed;
        return parsed;
      }
    }
  } catch (e) { }
  return null;
}

async function fetchProductsListCached({ forceRefresh = false } = {}) {
  if (!forceRefresh) {
    const mem = getCachedProductsList();
    if (mem && Date.now() - (mem._ts || 0) < 30000) {
      return mem;
    }
  }
  if (window._wxProductsInFlight) {
    return window._wxProductsInFlight;
  }
  window._wxProductsInFlight = (async () => {
    try {
      const res = await fetch('/api/products/list', { credentials: 'include' });
      if (!res.ok) throw new Error(`Server returned status ${res.status}`);
      const data = await res.json();
      if (data && data.success && Array.isArray(data.products)) {
        if (data.rates) {
          Store.rates = { ...Store.rates, ...data.rates };
        }
        const payload = { ...data, _ts: Date.now() };
        window._wxProductsCache = payload;
        try { localStorage.setItem('wx_cache_products_v1', JSON.stringify(payload)); } catch (e) { }
        try {
          data.products.forEach((p) => {
            if (p && p.id && Array.isArray(p.plans)) {
              sessionStorage.setItem(`wx_cache_prod_${p.id}`, JSON.stringify({
                success: true,
                product: p,
                plans: p.plans,
                available_stock: p.available_keys_count || 0,
                rates: data.rates
              }));
            }
          });
        } catch (e) { }
        return payload;
      }
      throw new Error(data?.message || 'Invalid products response');
    } finally {
      window._wxProductsInFlight = null;
    }
  })();
  return window._wxProductsInFlight;
}
window.getCachedProductsList = getCachedProductsList;
window.fetchProductsListCached = fetchProductsListCached;

/* ==============================================================
   CYBER HUD MAINTENANCE SCREEN HANDLER (WITH LIVE COUNTDOWN)
   ============================================================== */
let maintenanceTimerInterval = null;

function startMaintenanceCountdown(targetDateStr) {
  if (maintenanceTimerInterval) {
    clearInterval(maintenanceTimerInterval);
    maintenanceTimerInterval = null;
  }

  const container = document.getElementById('white-x-maintenance-countdown-wrap');
  if (!container) return;

  const targetTime = new Date(targetDateStr).getTime();
  if (isNaN(targetTime)) {
    container.style.display = 'none';
    return;
  }

  container.style.display = 'block';

  function update() {
    const now = Date.now();
    const diff = targetTime - now;

    if (diff <= 0) {
      if (maintenanceTimerInterval) {
        clearInterval(maintenanceTimerInterval);
        maintenanceTimerInterval = null;
      }
      container.innerHTML = `
        <div class="countdown-finished-badge">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
          <span>UPGRADES COMPLETE — REOPENING MOMENTARILY...</span>
        </div>
      `;
      setTimeout(() => loadRatesAndSettings(), 5000);
      return;
    }

    const totalSeconds = Math.floor(diff / 1000);
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    const pad = (n) => String(n).padStart(2, '0');

    container.innerHTML = `
      <div class="cyber-countdown-box">
        ${days > 0 ? `
          <div class="countdown-segment">
            <span class="countdown-num">${pad(days)}</span>
            <span class="countdown-label">DAYS</span>
          </div>
          <span class="countdown-colon">:</span>
        ` : ''}
        <div class="countdown-segment">
          <span class="countdown-num">${pad(hours)}</span>
          <span class="countdown-label">HOURS</span>
        </div>
        <span class="countdown-colon">:</span>
        <div class="countdown-segment">
          <span class="countdown-num">${pad(minutes)}</span>
          <span class="countdown-label">MINS</span>
        </div>
        <span class="countdown-colon">:</span>
        <div class="countdown-segment">
          <span class="countdown-num">${pad(seconds)}</span>
          <span class="countdown-label">SECS</span>
        </div>
      </div>
    `;
  }

  update();
  maintenanceTimerInterval = setInterval(update, 1000);
}

function resolveMaintenanceTarget(maint) {
  if (!maint) return null;
  if (maint.until) {
    const t = new Date(maint.until).getTime();
    if (!isNaN(t)) return maint.until;
  }
  if (maint.eta) {
    const minMatch = String(maint.eta).match(/(\d+)\s*(m|min|minute)/i);
    const hrMatch = String(maint.eta).match(/(\d+)\s*(h|hr|hour)/i);
    if (minMatch) {
      const minutes = parseInt(minMatch[1], 10);
      const sessionKey = 'wx_maint_timer_min_' + minutes;
      let stored = sessionStorage.getItem(sessionKey);
      if (!stored || isNaN(new Date(stored).getTime())) {
        stored = new Date(Date.now() + minutes * 60 * 1000).toISOString();
        sessionStorage.setItem(sessionKey, stored);
      }
      return stored;
    }
    if (hrMatch) {
      const hours = parseInt(hrMatch[1], 10);
      const sessionKey = 'wx_maint_timer_hr_' + hours;
      let stored = sessionStorage.getItem(sessionKey);
      if (!stored || isNaN(new Date(stored).getTime())) {
        stored = new Date(Date.now() + hours * 3600 * 1000).toISOString();
        sessionStorage.setItem(sessionKey, stored);
      }
      return stored;
    }
  }
  return null;
}

function handleMaintenanceMode(maint) {
  // Do not block admin dashboard or admin pages
  if (window.location.pathname.includes('admin')) {
    return;
  }

  const existingOverlay = document.getElementById('white-x-maintenance-overlay');

  if (!maint || !maint.enabled) {
    if (existingOverlay) {
      existingOverlay.remove();
      document.body.classList.remove('maintenance-active-lock');
      if (maintenanceTimerInterval) {
        clearInterval(maintenanceTimerInterval);
        maintenanceTimerInterval = null;
      }
    }
    return;
  }

  const targetDate = resolveMaintenanceTarget(maint);

  // If already rendered, update in place
  if (existingOverlay) {
    const titleEl = existingOverlay.querySelector('.maint-title');
    const msgEl = existingOverlay.querySelector('.maint-message');
    const etaEl = existingOverlay.querySelector('.maint-eta-tag');
    if (titleEl) titleEl.textContent = maint.title || 'White X Store — Scheduled Maintenance';
    if (msgEl) msgEl.textContent = maint.message || 'We are currently performing scheduled maintenance to upgrade security and server performance.';
    if (etaEl && maint.eta) etaEl.innerHTML = `<span class="maint-eta-icon"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg></span> <span>Estimated Return: <strong>${escapeHtml(maint.eta)}</strong></span>`;
    if (targetDate) startMaintenanceCountdown(targetDate);
    return;
  }

  // Create Cyber HUD overlay
  document.body.classList.add('maintenance-active-lock');
  const overlay = document.createElement('div');
  overlay.id = 'white-x-maintenance-overlay';
  overlay.className = 'cyber-maintenance-screen';
  overlay.innerHTML = `
    <div class="cyber-maint-container">
      <div class="cyber-maint-rings-wrapper">
        <div class="maint-ring-pulse"></div>
        <div class="maint-ring-orbit"></div>
        <div class="maint-icon-badge"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="var(--primary)" stroke-width="2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg></div>
      </div>
      
      <div class="maint-status-pill">
        <span class="maint-pulse-dot"></span>
        <span>MAINTENANCE MODE ACTIVE</span>
      </div>

      <h1 class="maint-title">${escapeHtml(maint.title || 'White X Store — Scheduled Maintenance')}</h1>
      
      <p class="maint-message">
        ${escapeHtml(maint.message || 'We are currently performing scheduled maintenance to upgrade security and server performance. Store orders and instant key deliveries will resume shortly.')}
      </p>

      <div id="white-x-maintenance-countdown-wrap"></div>

      ${maint.eta ? `<div class="maint-eta-tag"><span class="maint-eta-icon"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg></span> <span>Target Window: <strong>${escapeHtml(maint.eta)}</strong></span></div>` : ''}

      <div class="maint-actions">
        ${maint.discord_url ? `
          <a href="${escapeHtml(maint.discord_url)}" target="_blank" rel="noopener noreferrer" class="maint-btn maint-btn-discord">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994.021-.041.001-.09-.041-.106a13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.929 1.793 8.18 1.793 12.061 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.894.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"/></svg>
            Join Discord Updates
          </a>
        ` : ''}
        ${maint.whatsapp ? `
          <a href="https://wa.me/${maint.whatsapp.replace(/[^0-9]/g, '')}" target="_blank" rel="noopener noreferrer" class="maint-btn maint-btn-wa">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>
            <span>WhatsApp Support</span>
          </a>
        ` : ''}
      </div>

      <div class="maint-admin-shortcut">
        <a href="/white">Staff & Admin Login →</a>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  if (targetDate) {
    startMaintenanceCountdown(targetDate);
  }
}

async function loadHeroBanners() {
  try {
    const res = await fetch('/api/banners');
    if (res.ok) {
      const data = await res.json();
      if (data.success && data.banners) {
        window.currentHeroBannersConfig = data.banners;
        if (typeof renderHeroSlider === 'function') {
          renderHeroSlider();
        }
      }
    }
  } catch (err) {
    console.warn('Could not fetch banners:', err);
  }
}
window.loadHeroBanners = loadHeroBanners;

/* ==============================================================
   AUTHENTICATION STATE
   ============================================================== */
async function checkAuth() {
  try {
    const userToken = localStorage.getItem('wx_token');
    const headers = {};
    if (userToken) {
      headers['Authorization'] = 'Bearer ' + userToken;
    }

    const res = await fetch('/api/auth/me', {
      credentials: 'include',
      headers
    });

    if (res.ok) {
      const data = await res.json();
      if (data.authenticated && data.user) {
        Store.user = data.user;
        try {
          sessionStorage.setItem('wx_cache_user_v1', JSON.stringify({
            id: data.user.id,
            name: data.user.name,
            email: data.user.email,
            wallet_balance: data.user.wallet_balance,
            user_type: data.user.user_type,
            reseller_discount: data.user.reseller_discount
          }));
        } catch (e) { }
        document.body.classList.add('user-authenticated');
        document.body.classList.add('auth-checked');
        renderLoggedInNav(data.user);
        window.dispatchEvent(new CustomEvent('userLoaded', { detail: { user: data.user } }));
        return;
      }
    }

    // Only clear token if server explicitly responded with 401
    if (res.status === 401) {
      localStorage.removeItem('wx_token');
    }
    try { sessionStorage.removeItem('wx_cache_user_v1'); } catch (e) { }

    Store.user = null;
    document.body.classList.remove('user-authenticated');
    document.body.classList.add('auth-checked');
    renderGuestNav();
  } catch (err) {
    Store.user = null;
    document.body.classList.remove('user-authenticated');
    document.body.classList.add('auth-checked');
    renderGuestNav();
  }
}

function getUserInitials(name) {
  if (!name) return 'WX';
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return name.trim().substring(0, 2).toUpperCase();
}

function setupCurrencyPillEvents() {
  const trigger = document.getElementById('currency-pill-trigger-btn');
  const menu = document.getElementById('currency-pill-menu');
  if (!trigger || !menu) return;

  if (trigger._hasPillListener) return;
  trigger._hasPillListener = true;

  trigger.addEventListener('click', (e) => {
    e.stopPropagation();
    menu.classList.toggle('show');
  });

  menu.querySelectorAll('.currency-pill-opt').forEach(opt => {
    opt.addEventListener('click', (e) => {
      e.stopPropagation();
      const cur = opt.getAttribute('data-cur');
      if (cur) {
        setCurrency(cur);
        menu.classList.remove('show');
      }
    });
  });

  document.addEventListener('click', (e) => {
    if (!menu.contains(e.target) && !trigger.contains(e.target)) {
      menu.classList.remove('show');
    }
  });
}

function renderLoggedInNav(user) {
  const container = document.getElementById('nav-auth-container');
  if (!container) return;

  const initials = getUserInitials(user.name);
  const walletFormatted = formatWalletBalance(user.wallet_balance, Store.currency);

  container.innerHTML = `
    <div class="nav-pill-group">
      <div class="nav-simple-cur-toggle" id="nav-simple-cur-toggle" role="group" aria-label="Select Currency">
        <button type="button" class="cur-tab-btn ${Store.currency === 'NPR' ? 'active' : ''}" data-cur="NPR" onclick="setCurrency('NPR')">NPR</button>
        <button type="button" class="cur-tab-btn ${Store.currency === 'INR' ? 'active' : ''}" data-cur="INR" onclick="setCurrency('INR')">INR</button>
        <button type="button" class="cur-tab-btn ${Store.currency === 'USD' ? 'active' : ''}" data-cur="USD" onclick="setCurrency('USD')">USD</button>
      </div>

      <button type="button" class="btn-theme-toggle" id="theme-toggle-btn" onclick="toggleTheme()" title="${Store.theme === 'light' ? 'Switch to Dark Mode' : 'Switch to Light Mode'}" aria-label="Toggle Theme">
        ${getThemeIconSvg(Store.theme)}
      </button>

      <a href="/wallet.html" class="wallet-pill-btn" id="nav-wallet-pill" title="Add Balance / View Wallet">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>
        <span id="hdr-wallet-bal">${walletFormatted}</span>
      </a>

      <a href="${location.pathname.includes('dashboard') ? 'javascript:void(0)' : '/dashboard.html'}" onclick="${location.pathname.includes('dashboard') ? "switchDashTab('profile')" : ''}" class="nav-user-profile-badge" id="nav-avatar-btn" title="Dashboard & Profile: ${escapeHtml(user.name)}">
        <div class="nav-user-avatar-ring">
          <span>${escapeHtml(initials)}</span>
          <span class="user-avatar-online-dot"></span>
        </div>
        <span class="nav-user-name-text">${escapeHtml(user.name)}</span>
      </a>
    </div>
  `;

  updateDrawerWithUser(user);
}

function renderGuestNav() {
  const container = document.getElementById('nav-auth-container');
  if (!container) return;

  container.innerHTML = `
    <div class="nav-pill-group">
      <div class="nav-simple-cur-toggle" id="nav-simple-cur-toggle" role="group" aria-label="Select Currency">
        <button type="button" class="cur-tab-btn ${Store.currency === 'NPR' ? 'active' : ''}" data-cur="NPR" onclick="setCurrency('NPR')">NPR</button>
        <button type="button" class="cur-tab-btn ${Store.currency === 'INR' ? 'active' : ''}" data-cur="INR" onclick="setCurrency('INR')">INR</button>
        <button type="button" class="cur-tab-btn ${Store.currency === 'USD' ? 'active' : ''}" data-cur="USD" onclick="setCurrency('USD')">USD</button>
      </div>

      <button type="button" class="btn-theme-toggle" id="theme-toggle-btn" onclick="toggleTheme()" title="${Store.theme === 'light' ? 'Switch to Dark Mode' : 'Switch to Light Mode'}" aria-label="Toggle Theme">
        ${getThemeIconSvg(Store.theme)}
      </button>

      <div style="display: flex; align-items: center; gap: 0.45rem;">
        <a href="/login.html" class="btn btn-outline btn-sm">Sign In</a>
        <a href="/register.html" class="btn btn-primary btn-sm">Register</a>
      </div>
    </div>
  `;

  updateDrawerWithUser(null);
}

async function handleLogout() {
  try {
    localStorage.removeItem('wx_token');
    try { sessionStorage.removeItem('wx_cache_user_v1'); } catch (e) { }
    Store.user = null;
    document.body.classList.remove('user-authenticated');
    await fetch('/api/auth/logout', { method: 'POST' });
    showToast('Logged out successfully', 'info');
    setTimeout(() => {
      window.location.href = '/login.html';
    }, 500);
  } catch (err) {
    window.location.reload();
  }
}

/* ==============================================================
   TOAST NOTIFICATIONS
   ============================================================== */
function showToast(message, type = 'info') {
  let container = document.getElementById('toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toast-container';
    container.className = 'toast-container';
    document.body.appendChild(container);
  }

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;

  const icons = {
    success: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--success)" stroke-width="2.4"><polyline points="20 6 9 17 4 12"/></svg>',
    error: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--danger)" stroke-width="2.4"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
    warning: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--warning)" stroke-width="2.2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
    info: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--info)" stroke-width="2.2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>'
  };

  toast.innerHTML = `
    <span class="toast-icon" style="display:inline-flex;align-items:center;margin-top:2px;">${icons[type] || icons.info}</span>
    <div class="toast-msg">${escapeHtml(message)}</div>
  `;

  container.appendChild(toast);

  setTimeout(() => {
    toast.classList.add('hide');
    setTimeout(() => {
      toast.remove();
    }, 300);
  }, 4000);
}

/* ==============================================================
   WHITE X SECURITY — 1-CLICK VERIFICATION COMPONENT
   Replaces legacy math captcha with a sleek shield-click widget.
   Sets Store.isCaptchaPassed = true and generates a verification
   token (Store.wxVerifyToken) for server-side validation.
   ============================================================== */
let _wxVerifyCounter = 0;

function ensureWxSecurityStyles() {
  if (document.getElementById('wx-security-styles')) return;
  const style = document.createElement('style');
  style.id = 'wx-security-styles';
  style.textContent = `
    @keyframes wxScanLine {
      0% { transform: translateX(-100%); }
      100% { transform: translateX(200%); }
    }
    @keyframes wxShieldPulse {
      0%, 100% { box-shadow: 0 0 0 0 rgba(16,185,129,0.3); }
      50% { box-shadow: 0 0 12px 4px rgba(16,185,129,0.16); }
    }
    @keyframes wxCheckDraw {
      0% { stroke-dashoffset: 24; }
      100% { stroke-dashoffset: 0; }
    }
    @keyframes wxSpinner {
      to { transform: rotate(360deg); }
    }
    .wx-verify-widget {
      display: flex;
      align-items: center;
      gap: 0.85rem;
      background: linear-gradient(135deg, rgba(15,23,42,0.85), rgba(30,41,59,0.75));
      border: 1px solid rgba(56,189,248,0.22);
      padding: 0.7rem 1rem;
      border-radius: 12px;
      margin-bottom: 1rem;
      cursor: pointer;
      user-select: none;
      transition: border-color 0.25s ease, transform 0.2s ease, box-shadow 0.25s ease, background 0.25s ease;
      position: relative;
      overflow: hidden;
      text-align: left;
    }
    .wx-verify-widget:hover:not(.wx-verified) {
      border-color: rgba(56,189,248,0.45);
      background: linear-gradient(135deg, rgba(15,23,42,0.95), rgba(30,41,59,0.88));
      transform: translateY(-1px);
      box-shadow: 0 4px 16px rgba(56,189,248,0.12);
    }
    .wx-verify-widget.wx-verified {
      border-color: rgba(16,185,129,0.4);
      background: linear-gradient(135deg, rgba(5,46,22,0.52), rgba(15,23,42,0.88));
      cursor: default;
    }
    .wx-verify-title {
      font-size: 0.84rem;
      font-weight: 700;
      color: #e2e8f0;
      letter-spacing: 0.3px;
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .wx-verify-sub {
      font-size: 0.68rem;
      color: #64748b;
      font-weight: 600;
      margin-top: 1px;
      letter-spacing: 0.35px;
    }
    [data-theme="light"] .wx-verify-widget {
      background: linear-gradient(135deg, rgba(248,250,252,0.96), rgba(241,245,249,0.92));
      border-color: rgba(14,165,233,0.28);
    }
    [data-theme="light"] .wx-verify-widget:hover:not(.wx-verified) {
      background: linear-gradient(135deg, #ffffff, #f0f9ff);
      border-color: rgba(14,165,233,0.5);
    }
    [data-theme="light"] .wx-verify-widget.wx-verified {
      background: linear-gradient(135deg, rgba(236,253,245,0.95), rgba(240,253,250,0.95));
      border-color: rgba(16,185,129,0.45);
    }
    [data-theme="light"] .wx-verify-title {
      color: #0f172a;
    }
  `;
  document.head.appendChild(style);
}

let _cfTurnstileScriptPromise = null;
function loadCloudflareTurnstileScript() {
  if (window.turnstile && typeof window.turnstile.render === 'function') {
    return Promise.resolve(window.turnstile);
  }
  if (_cfTurnstileScriptPromise) return _cfTurnstileScriptPromise;
  _cfTurnstileScriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-wx-turnstile="1"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(window.turnstile));
      existing.addEventListener('error', () => reject(new Error('Cloudflare Turnstile script failed to load')));
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.setAttribute('data-wx-turnstile', '1');
    script.onload = () => resolve(window.turnstile);
    script.onerror = () => {
      _cfTurnstileScriptPromise = null;
      reject(new Error('Cloudflare Turnstile script blocked or unreachable'));
    };
    document.head.appendChild(script);
  });
  return _cfTurnstileScriptPromise;
}

function setupCaptcha(containerId, onSuccess) {
  const container = document.getElementById(containerId);
  if (!container) return;

  window._wxCaptchaRegistry = window._wxCaptchaRegistry || {};
  window._wxCaptchaRegistry[containerId] = { onSuccess };

  // Avoid tearing down an active/rendering Turnstile widget unnecessarily
  if (container.getAttribute('data-cf-rendering') === '1') return;

  // Reset verification state whenever widget is (re)initialized
  Store.isCaptchaPassed = false;
  Store.wxVerifyToken = null;
  Store.wxSessionToken = null;

  ensureWxSecurityStyles();

  // Clean up any prior Turnstile widget instance in this container
  const prevWidgetId = container.getAttribute('data-cf-widget-id');
  if (prevWidgetId && window.turnstile && typeof window.turnstile.remove === 'function') {
    try { window.turnstile.remove(prevWidgetId); } catch (e) { }
    container.removeAttribute('data-cf-widget-id');
  }

  _wxVerifyCounter++;
  const uid = 'wxv-' + _wxVerifyCounter;

  // Render official Cloudflare Turnstile when enabled & configured
  if (Store.turnstile && Store.turnstile.enabled && Store.turnstile.siteKey) {
    container.setAttribute('data-wx-provider', 'turnstile');
    container.setAttribute('data-cf-rendering', '1');
    const hostLabel = window.location.hostname || 'whitexmods.shop';
    container.innerHTML = `
      <div id="${uid}" class="wx-verify-widget" style="flex-direction:column; align-items:stretch; gap:0.55rem; cursor:default; padding:0.85rem 1rem; background:linear-gradient(145deg, rgba(13,18,34,0.92), rgba(7,10,20,0.94)); border:1px solid rgba(56,189,248,0.28); box-shadow:0 8px 24px rgba(2,6,23,0.45);">
        <div style="display:flex; align-items:center; justify-content:space-between; gap:0.5rem;">
          <div style="display:flex; align-items:center; gap:0.45rem;">
            <img src="/assets/images/white-x-logo.png" alt="White X" style="width:18px; height:18px; border-radius:4px; object-fit:cover;">
            <span style="font-size:0.74rem; font-weight:800; color:#e2e8f0; letter-spacing:0.35px;">${hostLabel} <span style="color:#38bdf8;">· Security</span></span>
          </div>
          <span id="${uid}-cf-badge" style="font-size:0.66rem; font-weight:700; color:#38bdf8; background:rgba(56,189,248,0.12); padding:2px 8px; border-radius:999px;">Checking...</span>
        </div>
        <div id="${uid}-cf-mount" style="min-height:65px; display:flex; align-items:center; justify-content:center;"></div>
      </div>
    `;
    const badgeEl = document.getElementById(uid + '-cf-badge');
    const mountEl = document.getElementById(uid + '-cf-mount');
    const widgetBox = document.getElementById(uid);

    loadCloudflareTurnstileScript()
      .then((ts) => {
        container.removeAttribute('data-cf-rendering');
        const currentMount = document.getElementById(uid + '-cf-mount');
        if (!ts || typeof ts.render !== 'function' || !currentMount) return;
        currentMount.innerHTML = '';
        const cfId = ts.render(currentMount, {
          sitekey: Store.turnstile.siteKey,
          theme: Store.theme === 'light' ? 'light' : 'dark',
          callback: async (cfToken) => {
            Store.wxVerifyToken = cfToken;
            if (badgeEl) {
              badgeEl.textContent = 'Verifying...';
              badgeEl.style.color = '#38bdf8';
            }
            try {
              const r = await fetch('/api/security/verify', {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ cf_turnstile_token: cfToken })
              });
              const srvData = await r.json();
              if (r.ok && srvData?.success && srvData?.session_token) {
                Store.wxSessionToken = srvData.session_token;
                Store.isCaptchaPassed = true;
                if (widgetBox) widgetBox.classList.add('wx-verified');
                if (badgeEl) {
                  badgeEl.textContent = 'VERIFIED';
                  badgeEl.style.color = '#10b981';
                }
                if (typeof onSuccess === 'function') onSuccess();
              } else {
                Store.isCaptchaPassed = false;
                Store.wxSessionToken = null;
                if (badgeEl) {
                  badgeEl.textContent = 'Retry Needed';
                  badgeEl.style.color = '#f43f5e';
                }
                showToast(srvData?.error || 'Cloudflare verification failed. Please retry.', 'error');
                try { ts.reset(cfId); } catch (e) { }
              }
            } catch (err) {
              Store.isCaptchaPassed = false;
              if (badgeEl) {
                badgeEl.textContent = 'Network Error';
                badgeEl.style.color = '#f43f5e';
              }
            }
          },
          'expired-callback': () => {
            Store.isCaptchaPassed = false;
            Store.wxVerifyToken = null;
            Store.wxSessionToken = null;
            if (widgetBox) widgetBox.classList.remove('wx-verified');
            if (badgeEl) {
              badgeEl.textContent = 'Expired — Verify Again';
              badgeEl.style.color = '#fbbf24';
            }
          },
          'error-callback': (errCode) => {
            Store.isCaptchaPassed = false;
            if (badgeEl) {
              const label = errCode ? `Error ${errCode} — Retry` : 'Verification Error — Retry';
              badgeEl.textContent = label;
              badgeEl.style.color = '#f43f5e';
              badgeEl.style.cursor = 'pointer';
              badgeEl.onclick = () => {
                badgeEl.textContent = 'Retrying...';
                badgeEl.style.color = '#38bdf8';
                try { ts.reset(cfId); } catch (e) { }
              };
            }
          }
        });
        container.setAttribute('data-cf-widget-id', String(cfId));
        if (badgeEl) badgeEl.textContent = 'Required';
      })
      .catch(() => {
        container.removeAttribute('data-cf-rendering');
        if (badgeEl) {
          badgeEl.textContent = 'Cloudflare Blocked';
          badgeEl.style.color = '#f43f5e';
        }
      });
    return;
  }

  container.setAttribute('data-wx-provider', 'wxsec');

  container.innerHTML = `
    <div id="${uid}" class="wx-verify-widget" role="button" tabindex="0" aria-label="Verify with White X Security">
      <!-- Animated scanner line -->
      <div class="wx-scanner-line" style="
        position:absolute; top:0; left:0; width:100%; height:100%;
        background:linear-gradient(90deg, transparent, rgba(56,189,248,0.08), transparent);
        animation: wxScanLine 3s linear infinite;
        pointer-events:none; will-change: transform;
      "></div>

      <!-- Shield icon -->
      <div id="${uid}-shield" style="
        width:38px; height:38px; min-width:38px;
        border-radius:10px;
        background:linear-gradient(135deg, rgba(56,189,248,0.12), rgba(99,102,241,0.12));
        border:1.5px solid rgba(56,189,248,0.28);
        display:flex; align-items:center; justify-content:center;
        transition:all 0.35s cubic-bezier(0.34,1.56,0.64,1);
        position:relative; z-index:1;
      ">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
        </svg>
      </div>

      <!-- Text content -->
      <div style="flex:1; position:relative; z-index:1;">
        <div id="${uid}-label" class="wx-verify-title">
          <span>Click to verify</span>
        </div>
        <div class="wx-verify-sub">
          WHITE X SECURITY
        </div>
      </div>

      <!-- Status icon area -->
      <div id="${uid}-status" style="position:relative; z-index:1; min-width:22px; display:flex; align-items:center; justify-content:center;">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#64748b" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <polyline points="9 18 15 12 9 6"/>
        </svg>
      </div>
    </div>
  `;

  const widget = document.getElementById(uid);
  const shield = document.getElementById(uid + '-shield');
  const label = document.getElementById(uid + '-label');
  const status = document.getElementById(uid + '-status');

  async function wxVerifyClick() {
    if (widget.classList.contains('wx-verified') || widget.classList.contains('wx-verifying')) return;
    widget.classList.add('wx-verifying');

    // Phase 1: Show scanning spinner
    shield.style.borderColor = 'rgba(56,189,248,0.6)';
    shield.innerHTML = '<div style="width:18px;height:18px;border:2px solid rgba(56,189,248,0.3);border-top-color:#38bdf8;border-radius:50%;animation:wxSpinner 0.6s linear infinite;"></div>';
    label.innerHTML = '<span style="color:#94a3b8;">Verifying...</span>';
    status.innerHTML = '';

    // Generate client verification token immediately and run server handshake in parallel with visual scan
    const ts = Date.now();
    const rnd = Math.random().toString(36).substring(2, 10);
    const token = btoa(ts + ':wxsec:' + rnd).replace(/=/g, '');
    Store.wxVerifyToken = token;

    const minScanDelay = new Promise(resolve => setTimeout(resolve, 480 + Math.random() * 240));
    const serverExchange = fetch('/api/security/verify', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token })
    })
      .then(async (r) => {
        const srvData = await r.json().catch(() => ({}));
        return { ok: r.ok, data: srvData };
      })
      .catch(e => {
        console.warn('[WX Security] Server token exchange note:', e.message);
        return { ok: true, data: null };
      });

    const [, srvResult] = await Promise.all([minScanDelay, serverExchange]);

    if (srvResult && srvResult.ok === false) {
      Store.isCaptchaPassed = false;
      Store.wxSessionToken = null;
      widget.classList.remove('wx-verifying');
      shield.style.borderColor = 'rgba(244,63,94,0.6)';
      shield.innerHTML = '';
      label.innerHTML = '<span style="color:#f43f5e;">Verification Retry Needed</span>';
      if (Store.turnstile && Store.turnstile.enabled && Store.turnstile.siteKey) {
        setupCaptcha(containerId, onSuccess);
      } else {
        showToast(srvResult.data?.error || 'Security verification required. Please retry.', 'warning');
      }
      return;
    }

    if (srvResult?.data?.success && srvResult?.data?.session_token) {
      Store.wxSessionToken = srvResult.data.session_token;
    }

    Store.isCaptchaPassed = true;

    // Phase 2: Update shield to emerald checkmark
    shield.style.background = 'linear-gradient(135deg, rgba(16,185,129,0.2), rgba(5,150,105,0.15))';
    shield.style.borderColor = 'rgba(16,185,129,0.5)';
    shield.style.animation = 'wxShieldPulse 2s ease-in-out infinite';
    shield.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
      <polyline points="20 6 9 17 4 12" style="stroke-dasharray:24;stroke-dashoffset:24;animation:wxCheckDraw 0.35s ease forwards;"/>
    </svg>`;

    label.innerHTML = '<span style="color:#10b981; font-weight:700;">Verified</span>';
    status.innerHTML = `<div style="
      background:rgba(16,185,129,0.14); border:1px solid rgba(16,185,129,0.35);
      border-radius:20px; padding:2px 10px; font-size:0.65rem; font-weight:700;
      color:#10b981; letter-spacing:0.5px; white-space:nowrap;
    ">SECURE</div>`;

    widget.classList.remove('wx-verifying');
    widget.classList.add('wx-verified');
    widget.setAttribute('aria-checked', 'true');

    const scanner = widget.querySelector('.wx-scanner-line');
    if (scanner) scanner.style.display = 'none';

    if (typeof onSuccess === 'function') onSuccess();
  }

  widget.addEventListener('click', wxVerifyClick);
  widget.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      wxVerifyClick();
    }
  });
}

/* ==============================================================
   FULL-PAGE CLOUDFLARE SECURITY VERIFICATION GATE (WITH WHITE X LOGO)
   Only shown on storefront entry (Home / Panels / Product) for smooth UX
   ============================================================== */
function initCloudflareEntryGate() {
  const path = (window.location.pathname || '/').toLowerCase();
  const isEntryPage =
    path === '/' ||
    path === '/index' ||
    path === '/index.html' ||
    path === '/products' ||
    path === '/products.html' ||
    path === '/product' ||
    path === '/product.html';
  if (!isEntryPage) return;
  if (!Store.turnstile || !Store.turnstile.enabled || !Store.turnstile.entryGate || !Store.turnstile.siteKey) return;

  try {
    const passedAt = parseInt(sessionStorage.getItem('wx_cf_gate_verified_ts') || '0', 10);
    if (passedAt && Date.now() - passedAt < 30 * 60 * 1000) return;
  } catch (e) { }

  if (document.getElementById('wx-cf-entry-gate')) return;

  // Preload storefront catalog while Cloudflare check runs so Home renders instantaneously
  if (typeof fetchProductsListCached === 'function') {
    setTimeout(() => { fetchProductsListCached().catch(() => null); }, 0);
  }

  const isLight = Store.theme === 'light';
  const hostName = window.location.hostname || 'whitexmods.shop';
  const rayId = Array.from({ length: 16 }, () => Math.floor(Math.random() * 16).toString(16)).join('');

  const gate = document.createElement('div');
  gate.id = 'wx-cf-entry-gate';
  gate.style.cssText = `
    position: fixed; inset: 0; z-index: 99999;
    background: ${isLight
      ? 'radial-gradient(circle at 20% 20%, rgba(56,189,248,0.14), transparent 45%), radial-gradient(circle at 80% 80%, rgba(244,63,94,0.10), transparent 45%), #f8fafc'
      : 'radial-gradient(circle at 20% 20%, rgba(56,189,248,0.14), transparent 45%), radial-gradient(circle at 80% 80%, rgba(244,63,94,0.12), transparent 45%), #060913'};
    color: ${isLight ? '#0f172a' : '#f1f5f9'};
    display: flex; flex-direction: column; justify-content: center; align-items: center;
    padding: 1.5rem 1.15rem;
    font-family: Inter, system-ui, -apple-system, sans-serif;
    transition: opacity 0.18s ease, transform 0.18s ease;
    overflow-y: auto;
  `;

  gate.innerHTML = `
    <div style="width:100%; max-width:460px; background:${isLight ? 'rgba(255,255,255,0.9)' : 'rgba(13,18,34,0.88)'}; backdrop-filter:blur(16px); border:1px solid ${isLight ? 'rgba(15,23,42,0.08)' : 'rgba(56,189,248,0.22)'}; border-radius:20px; padding:1.6rem 1.5rem; box-shadow:0 24px 60px rgba(2,6,23,0.45);">
      <div style="display:flex; align-items:center; justify-content:space-between; padding-bottom:0.95rem; margin-bottom:1.15rem; border-bottom:1px solid ${isLight ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.08)'};">
        <div style="display:flex; align-items:center; gap:0.6rem;">
          <img src="/assets/images/white-x-logo.png" alt="White X Logo" style="width:34px; height:34px; border-radius:9px; object-fit:cover; box-shadow:0 0 18px rgba(56,189,248,0.3);">
          <div style="font-weight:800; font-size:0.98rem; letter-spacing:0.05em;">WHITE <span style="color:#f43f5e;">X</span> STORE</div>
        </div>
        <span style="font-size:0.68rem; font-weight:700; color:#38bdf8; background:rgba(56,189,248,0.12); border:1px solid rgba(56,189,248,0.28); padding:0.22rem 0.55rem; border-radius:999px;">CLOUDFLARE</span>
      </div>

      <div style="display:flex; align-items:center; gap:0.75rem; margin-bottom:0.75rem;">
        <div style="width:42px; height:42px; border-radius:12px; background:linear-gradient(135deg, rgba(244,63,94,0.18), rgba(56,189,248,0.18)); border:1px solid rgba(56,189,248,0.28); display:flex; align-items:center; justify-content:center; flex-shrink:0;">
          <img src="/assets/images/white-x-logo.png" alt="White X" style="width:28px; height:28px; border-radius:7px; object-fit:cover;">
        </div>
        <div>
          <h1 style="margin:0; font-size:1.3rem; font-weight:800; letter-spacing:-0.02em;">${hostName}</h1>
          <div style="font-size:0.86rem; font-weight:600; color:${isLight ? '#334155' : '#cbd5e1'}; margin-top:0.1rem;">Performing security verification</div>
        </div>
      </div>

      <p style="margin:0.4rem 0 1.05rem; font-size:0.82rem; line-height:1.5; color:${isLight ? '#475569' : '#94a3b8'};">
        Checking your connection automatically so you get fast, protected access to White X Store.
      </p>

      <div id="wx-entry-cf-mount" style="min-height:66px; display:flex; align-items:center; justify-content:center; background:${isLight ? 'rgba(241,245,249,0.85)' : 'rgba(6,10,22,0.7)'}; border:1px solid ${isLight ? 'rgba(15,23,42,0.06)' : 'rgba(255,255,255,0.06)'}; border-radius:12px; padding:0.45rem;"></div>

      <div id="wx-entry-cf-status" style="margin-top:0.8rem; font-size:0.8rem; font-weight:600; color:${isLight ? '#64748b' : '#94a3b8'}; display:flex; align-items:center; justify-content:center; gap:0.5rem;">
        <span>Verifying browser security...</span>
      </div>

      <div style="margin-top:1.1rem; padding-top:0.75rem; border-top:1px solid ${isLight ? 'rgba(15,23,42,0.08)' : 'rgba(255,255,255,0.08)'}; display:flex; flex-wrap:wrap; justify-content:space-between; gap:0.5rem; font-size:0.7rem; color:#64748b;">
        <span>Ray ID: <code style="font-family:monospace;">${rayId}</code></span>
        <span>Protected by Cloudflare</span>
      </div>
    </div>
  `;

  document.body.appendChild(gate);
  const mountEl = document.getElementById('wx-entry-cf-mount');
  const statusEl = document.getElementById('wx-entry-cf-status');

  loadCloudflareTurnstileScript()
    .then((ts) => {
      if (!ts || typeof ts.render !== 'function' || !mountEl) return;
      mountEl.innerHTML = '';
      const cfId = ts.render(mountEl, {
        sitekey: Store.turnstile.siteKey,
        theme: isLight ? 'light' : 'dark',
        callback: async (cfToken) => {
          if (statusEl) statusEl.innerHTML = '<span style="color:#38bdf8;">Confirming token...</span>';
          try {
            const r = await fetch('/api/security/verify', {
              method: 'POST',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ cf_turnstile_token: cfToken })
            });
            const data = await r.json();
            if (r.ok && data?.success) {
              try {
                sessionStorage.setItem('wx_cf_gate_verified_ts', String(Date.now()));
                if (data.session_token) {
                  Store.wxSessionToken = data.session_token;
                  sessionStorage.setItem('wx_cf_session_token', data.session_token);
                  sessionStorage.setItem('wx_cf_session_ts', String(Date.now()));
                }
              } catch (e) { }
              if (statusEl) statusEl.innerHTML = '<span style="color:#10b981;">Verified! Entering whitexmods.shop...</span>';
              gate.style.opacity = '0';
              gate.style.transform = 'scale(0.985)';
              setTimeout(() => gate.remove(), 180);
            } else {
              if (statusEl) statusEl.innerHTML = '<span style="color:#f43f5e;">Verification failed. Retrying...</span>';
              try { ts.reset(cfId); } catch (e) { }
            }
          } catch (err) {
            if (statusEl) statusEl.innerHTML = '<span style="color:#f43f5e;">Network error verifying token.</span>';
          }
        },
        'error-callback': (errCode) => {
          if (statusEl) {
            statusEl.innerHTML = `
              <span style="color:#f43f5e;">Check error (${errCode || 'retry'})</span>
              <button type="button" id="wx-entry-retry-btn" style="padding:0.25rem 0.65rem; border-radius:6px; border:1px solid rgba(56,189,248,0.4); background:rgba(56,189,248,0.14); color:#38bdf8; cursor:pointer; font-size:0.75rem; font-weight:700;">Retry</button>
            `;
            const btn = document.getElementById('wx-entry-retry-btn');
            if (btn) btn.onclick = () => {
              statusEl.innerHTML = '<span style="color:#38bdf8;">Retrying verification...</span>';
              try { ts.reset(cfId); } catch (e) { }
            };
          }
        }
      });
    })
    .catch(() => {
      if (statusEl) {
        statusEl.innerHTML = '<span style="color:#fbbf24;">Could not reach Cloudflare Turnstile. Please disable ad-blocker or refresh.</span>';
      }
    });
}
window.initCloudflareEntryGate = initCloudflareEntryGate;

/* ==============================================================
   ZERO-DELAY HOVER/TOUCH PREFETCHING FOR INSTANT PAGE TRANSITIONS
   ============================================================== */
function initInstantNavigationPrefetch() {
  if (window._wxPrefetchBound) return;
  window._wxPrefetchBound = true;
  const prefetchedUrls = new Set();

  function warmUrl(href) {
    if (!href || typeof href !== 'string') return;
    if (href.startsWith('#') || href.startsWith('javascript:') || href.startsWith('mailto:') || href.startsWith('http')) return;
    const pathOnly = href.split('#')[0];
    if (!pathOnly || prefetchedUrls.has(pathOnly)) return;
    prefetchedUrls.add(pathOnly);

    const link = document.createElement('link');
    link.rel = 'prefetch';
    link.href = pathOnly;
    document.head.appendChild(link);

    const prodMatch = pathOnly.match(/\/product(?:\.html)?\?id=(\d+)/i);
    if (prodMatch && prodMatch[1]) {
      const pid = prodMatch[1];
      const cacheKey = `wx_cache_prod_${pid}`;
      if (!sessionStorage.getItem(cacheKey)) {
        fetch(`/api/products/${pid}`, { credentials: 'include' })
          .then(r => r.ok ? r.json() : null)
          .then(d => {
            if (d && d.success) {
              try { sessionStorage.setItem(cacheKey, JSON.stringify(d)); } catch (e) { }
            }
          })
          .catch(() => { });
      }
    }
  }

  const onHint = (e) => {
    const anchor = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!anchor) return;
    const href = anchor.getAttribute('href');
    warmUrl(href);
  };

  document.addEventListener('pointerenter', onHint, { capture: true, passive: true });
  document.addEventListener('touchstart', onHint, { capture: true, passive: true });
}

/* ==============================================================
   WHATSAPP FLOATING BUTTON (REAL-TIME SYNCED)
   ============================================================== */
function initWhatsAppWidget() {
  if (window.location.pathname.includes('admin')) return;
  const phone = Store.siteSettings.whatsapp_number || '+9779800000000';
  updateWhatsAppLinks(phone);

  if (document.getElementById('whatsapp-widget')) return;

  const cleanNumber = phone.replace(/[^0-9]/g, '');
  const message = encodeURIComponent('Hello White X Store, I need assistance with an order/key.');

  const widget = document.createElement('a');
  widget.id = 'whatsapp-widget';
  widget.href = `https://wa.me/${cleanNumber}?text=${message}`;
  widget.target = '_blank';
  widget.rel = 'noopener noreferrer';
  widget.className = 'whatsapp-float';
  widget.innerHTML = `
    <span class="whatsapp-tooltip">Chat with 24/7 Support</span>
    <div class="whatsapp-circle">
      <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor">
        <path d="M12.031 6.172c-3.181 0-5.767 2.586-5.768 5.766-.001 1.298.38 2.27 1.019 3.287l-.582 2.128 2.182-.573c.978.58 1.911.928 3.145.929 3.178 0 5.767-2.587 5.768-5.766.001-3.187-2.575-5.77-5.764-5.771zm3.392 8.244c-.144.405-.837.774-1.17.824-.312.045-.698.074-2.127-.518-1.745-.722-2.883-2.484-2.971-2.599-.087-.117-.714-.949-.714-1.81 0-.86.449-1.285.609-1.458.159-.174.347-.217.463-.217.116 0 .232.001.332.006.107.005.25-.041.391.297.144.348.491 1.199.534 1.286.044.087.073.189.015.305-.058.117-.087.189-.173.29-.087.102-.183.228-.261.306-.087.087-.179.182-.077.357.101.174.449.741.964 1.201.662.591 1.221.774 1.394.86.174.088.275.073.377-.044.101-.116.435-.508.55-.682.117-.174.233-.145.391-.087.159.058 1.014.478 1.187.565.174.088.29.131.334.203.044.072.044.419-.1 1.024z"/>
      </svg>
    </div>
  `;

  document.body.appendChild(widget);
}

function updateWhatsAppLinks(phoneNumber) {
  if (!phoneNumber) return;
  const cleanNumber = phoneNumber.replace(/[^0-9]/g, '');
  const message = encodeURIComponent('Hello White X Store, I need assistance with an order/key.');
  const waUrl = `https://wa.me/${cleanNumber}?text=${message}`;

  // Update floating widget
  const widget = document.getElementById('whatsapp-widget');
  if (widget) {
    widget.href = waUrl;
  }

  // Update all in-page links (footer, support cards, modals)
  document.querySelectorAll('.whatsapp-link, a[href*="wa.me"]').forEach(link => {
    link.href = waUrl;
    if (link.classList.contains('whatsapp-text-display')) {
      link.textContent = phoneNumber;
    }
  });
}

/* ==============================================================
   3D CARD TILT EFFECT (60FPS SMOOTH PARALLAX)
   ============================================================== */
function init3DTilt() {
  // Intentionally light-weight CSS hover transitions are used for crisp text rendering
}

function handleCardTilt(e) {
  const card = e.currentTarget;
  const rect = card.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;
  const centerX = rect.width / 2;
  const centerY = rect.height / 2;

  const rotateX = ((y - centerY) / centerY) * -7;
  const rotateY = ((x - centerX) / centerX) * 7;

  card.style.transform = `perspective(1000px) rotateX(${rotateX.toFixed(2)}deg) rotateY(${rotateY.toFixed(2)}deg) translateY(-4px)`;
  card.style.transition = 'transform 0.1s ease-out';
}

function resetCardTilt(e) {
  const card = e.currentTarget;
  card.style.transform = 'perspective(1000px) rotateX(0deg) rotateY(0deg) translateY(0px)';
  card.style.transition = 'transform 0.4s ease-out';
}

/* ==============================================================
   7S CYBERPUNK RESPONSIVE NAVIGATION SYSTEM (FIGURES 1, 2, 3)
   Drawer Sidebar, Fixed Bottom Bar, Profile Editor & Real-Time Sync
   ============================================================== */

function initMobileNav() {
  // 1. Mount Drawer, Bottom Bar & Profile Modal in DOM
  mountDrawerAndBars();

  // 2. Inject Cyber Hamburger Button on left of navbar
  const navbarContainer = document.querySelector('.navbar .container');
  const brandLogo = document.querySelector('.navbar .nav-brand');
  if (navbarContainer && brandLogo && !document.getElementById('drawer-hamburger-btn')) {
    const hamburger = document.createElement('button');
    hamburger.type = 'button';
    hamburger.id = 'drawer-hamburger-btn';
    hamburger.className = 'drawer-hamburger-btn';
    hamburger.setAttribute('aria-label', 'Open Navigation Drawer');
    hamburger.title = 'Open Menu Navigation';
    hamburger.innerHTML = '<span></span><span></span><span></span>';
    navbarContainer.insertBefore(hamburger, brandLogo);

    hamburger.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleDrawer();
    });
  }

  // 3. Highlight currently active tab on bottom bar
  highlightActiveBottomNavItem();
}

function mountDrawerAndBars() {
  if (document.getElementById('wx-drawer-sidebar')) return;

  // --- A. DRAWER OVERLAY & SIDEBAR (FIGURE 1) ---
  const overlay = document.createElement('div');
  overlay.id = 'wx-drawer-overlay';
  overlay.className = 'drawer-overlay';

  const sidebar = document.createElement('aside');
  sidebar.id = 'wx-drawer-sidebar';
  sidebar.className = 'drawer-sidebar';
  sidebar.setAttribute('aria-label', 'Navigation Sidebar');

  sidebar.innerHTML = `
    <div class="drawer-header">
      <div style="display: flex; align-items: center; gap: 0.6rem;">
        <button type="button" class="drawer-close-btn" id="drawer-close-top-btn" title="Close Drawer" aria-label="Close Drawer" style="background:transparent; border:none; color:var(--text-main); cursor:pointer; padding:4px 6px; display:inline-flex; align-items:center;"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
        <a href="/index.html" class="drawer-brand" onclick="closeDrawer()" style="display:flex; align-items:center; gap:0.45rem; text-decoration:none;">
          <img src="/assets/images/white-x-logo.png" alt="White X Logo" class="drawer-brand-img" style="width:26px; height:26px; object-fit:contain;">
          <span class="drawer-brand-name" style="font-family:var(--font-heading); font-weight:700; font-size:1rem; letter-spacing:0.04em;">WHITE <span style="color:var(--primary);">X</span> STORE</span>
        </a>
      </div>
      <div style="display: flex; align-items: center; gap: 0.4rem;">
        <a href="/wallet.html" class="wallet-pill-btn drawer-hdr-wallet" id="drawer-hdr-wallet-bal" onclick="closeDrawer()" title="Wallet Balance" style="height:30px; padding:0 0.6rem; font-size:0.74rem;">
          <span id="drawer-wallet-val">NPR 0</span>
        </a>
        <div class="user-avatar-badge-btn drawer-hdr-avatar" id="drawer-hdr-avatar-initials" onclick="openProfileModal()" title="Profile">
          <span>WX</span>
          <span class="user-avatar-online-dot"></span>
        </div>
      </div>
    </div>

    <div class="drawer-content">
      <div class="drawer-profile-card drawer-ring-design" id="drawer-profile-card">
        <div class="drawer-ring-assembly">
          <div class="drawer-avatar-ring">
            <span id="drawer-user-initials">WX</span>
            <span class="drawer-avatar-online"></span>
          </div>
        </div>
        <div class="drawer-user-name-row">
          <span class="drawer-user-name" id="drawer-user-name">Guest Player</span>
          <span class="drawer-verified-badge" id="drawer-user-badge">UNVERIFIED</span>
        </div>
        <div class="drawer-user-email" id="drawer-user-email">Login to view license keys</div>
        <div class="drawer-level-wrap">
          <div class="drawer-level-header">
            <span class="drawer-level-badge">VIP STATUS</span>
            <span class="drawer-xp-text" id="drawer-xp-text">ACTIVE</span>
          </div>
        </div>
      </div>

      <ul class="drawer-nav-list">
        <li class="drawer-nav-item">
          <a href="/dashboard.html" class="drawer-nav-link" id="drawer-link-dash" onclick="closeDrawer()">
            <span class="drawer-nav-left">Dashboard</span>
          </a>
        </li>
        <li class="drawer-nav-item">
          <a href="/products.html" class="drawer-nav-link" onclick="closeDrawer()">
            <span class="drawer-nav-left">Panels</span>
          </a>
        </li>
        <li class="drawer-nav-item">
          <a href="/wallet.html" class="drawer-nav-link" onclick="closeDrawer()">
            <span class="drawer-nav-left">Add Funds</span>
          </a>
        </li>
        <li class="drawer-nav-item">
          <a href="/dashboard.html#keys" class="drawer-nav-link" id="drawer-link-licenses" onclick="closeDrawer()">
            <span class="drawer-nav-left">My Keys &amp; Files</span>
            <span class="drawer-nav-badge" id="drawer-count-licenses">0</span>
          </a>
        </li>
        <li class="drawer-nav-item">
          <button type="button" onclick="openProfileModal()" class="drawer-nav-link">
            <span class="drawer-nav-left">Profile Settings</span>
          </button>
        </li>
        <li class="drawer-nav-item">
          <button type="button" class="drawer-nav-link" id="drawer-history-accordion-btn">
            <span class="drawer-nav-left">Subscriptions &amp; History</span>
            <div style="display:flex; align-items:center; gap:6px;">
              <span class="drawer-nav-badge" id="drawer-count-history">0</span>
              <span id="drawer-history-caret" style="font-size:0.75rem; transition:transform 0.25s;">▾</span>
            </div>
          </button>
          <div class="drawer-accordion-content" id="drawer-history-accordion-content">
            <a href="/wallet.html" class="drawer-sub-link" onclick="closeDrawer()">
              <span>Payment History</span>
              <span class="drawer-nav-badge" id="drawer-count-pay-history">0</span>
            </a>
            <a href="/dashboard.html#history" class="drawer-sub-link" onclick="closeDrawer()">
              <span>Purchase History</span>
              <span class="drawer-nav-badge" id="drawer-count-purchase-history">0</span>
            </a>
          </div>
        </li>
        <li class="drawer-nav-item">
          <a href="/dashboard.html#referrals" class="drawer-nav-link" id="drawer-link-refer" onclick="closeDrawer()">
            <span class="drawer-nav-left">Refer &amp; Earn</span>
            <span class="drawer-nav-badge free" style="background:var(--success-soft); border-color:rgba(16,185,129,0.35); color:var(--accent-emerald);">BONUS</span>
          </a>
        </li>
        <li class="drawer-nav-item">
          <a href="https://wa.me/9779800000000" target="_blank" rel="noopener noreferrer" class="drawer-nav-link whatsapp-link">
            <span class="drawer-nav-left">Customer Support</span>
          </a>
        </li>
        <li class="drawer-nav-item">
          <button type="button" onclick="openNotificationsModal()" class="drawer-nav-link">
            <span class="drawer-nav-left" style="position:relative;">Notifications</span>
            <span class="drawer-nav-badge" style="background:var(--primary-soft); border-color:rgba(244,63,94,0.35); color:var(--primary-bright);">ALERTS</span>
          </button>
        </li>
      </ul>

      <div class="drawer-currency-row">
        <span class="drawer-row-lbl">Currency</span>
        <div style="display:flex; gap:4px; flex-wrap:wrap;">
          <button type="button" class="drawer-cur-btn ${Store.currency === 'NPR' ? 'active' : ''}" data-cur="NPR" onclick="setCurrency('NPR')">NPR</button>
          <button type="button" class="drawer-cur-btn ${Store.currency === 'INR' ? 'active' : ''}" data-cur="INR" onclick="setCurrency('INR')">INR</button>
          <button type="button" class="drawer-cur-btn ${Store.currency === 'USD' ? 'active' : ''}" data-cur="USD" onclick="setCurrency('USD')">USD</button>
        </div>
      </div>

      <div class="drawer-theme-row">
        <span class="drawer-row-lbl">Theme</span>
        <div style="display:flex; gap:4px;">
          <button type="button" class="drawer-theme-btn ${Store.theme === 'light' ? 'active' : ''}" data-theme-val="light" onclick="setThemeMode('light')">Light</button>
          <button type="button" class="drawer-theme-btn ${Store.theme === 'dark' ? 'active' : ''}" data-theme-val="dark" onclick="setThemeMode('dark')">Dark</button>
        </div>
      </div>

      <button type="button" class="drawer-logout-btn" id="drawer-logout-btn" onclick="handleLogout()">
        <span>Sign Out</span>
      </button>

      <div class="drawer-social-strip">
        <a href="https://chat.whatsapp.com" target="_blank" rel="noopener noreferrer" class="drawer-social-link" id="drawer-social-wa">
          <span class="drawer-social-left">WhatsApp Group</span>
          <span style="color:var(--accent-emerald);">&rarr;</span>
        </a>
        <a href="https://discord.gg" target="_blank" rel="noopener noreferrer" class="drawer-social-link" id="drawer-social-dc">
          <span class="drawer-social-left">Discord Server</span>
          <span style="color:var(--accent-cyan);">&rarr;</span>
        </a>
        <a href="https://t.me" target="_blank" rel="noopener noreferrer" class="drawer-social-link" id="drawer-social-tg">
          <span class="drawer-social-left">Telegram Channel</span>
          <span style="color:var(--info);">&rarr;</span>
        </a>
      </div>

      <button type="button" class="drawer-bottom-hide-btn" id="drawer-bottom-hide-btn" title="Hide Sidebar">
        Close Menu
      </button>
    </div>
  `;

  document.body.appendChild(overlay);
  document.body.appendChild(sidebar);

  const bottomNav = document.createElement('nav');
  bottomNav.id = 'wx-bottom-bar';
  bottomNav.className = 'bottom-nav-bar';
  bottomNav.setAttribute('aria-label', 'Mobile Quick Navigation');

  bottomNav.innerHTML = `
    <a href="/products.html" class="bottom-nav-item" id="bnav-store">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>
      <span>Store</span>
    </a>
    <a href="/wallet.html#add-credit" class="bottom-nav-item" id="bnav-add-credit">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>
      <span>Add Balance</span>
    </a>
    <a href="/dashboard.html#keys" class="bottom-nav-item" id="bnav-licenses">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/></svg>
      <span>My Keys</span>
    </a>
    <a href="/wallet.html" class="bottom-nav-item" id="bnav-deposit">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="5" width="20" height="14" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>
      <span>Wallet</span>
    </a>
    <button type="button" class="bottom-nav-item" id="bnav-profile" onclick="openProfileModal()">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
      <span>Profile</span>
    </button>
  `;

  if (!window.location.pathname.includes('admin')) {
    document.body.appendChild(bottomNav);
  }

  const profileModal = document.createElement('div');
  profileModal.id = 'wx-profile-modal';
  profileModal.className = 'wx-modal-backdrop';
  profileModal.setAttribute('aria-hidden', 'true');

  profileModal.innerHTML = `
    <div class="wx-modal-box">
      <div class="wx-modal-header">
        <div class="wx-modal-title">Edit Account Profile</div>
        <button type="button" class="wx-modal-close" onclick="closeProfileModal()" title="Close" aria-label="Close"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
      </div>
      <form id="wx-profile-form" onsubmit="handleProfileSubmit(event)">
        <div class="form-group">
          <label class="form-label">Account Status</label>
          <div id="modal-user-role-badge" class="badge badge-undetected">Standard Customer</div>
        </div>
        <div class="form-group">
          <label class="form-label">Full Name / Alias</label>
          <input type="text" id="modal-user-name-input" class="form-input" required minlength="2" placeholder="Your Name">
        </div>
        <div class="form-group">
          <label class="form-label">Phone / WhatsApp Contact</label>
          <input type="text" id="modal-user-phone-input" class="form-input" placeholder="+977 98XXXXXXXX">
        </div>
        <div class="form-group">
          <label class="form-label">Registered Email</label>
          <input type="email" id="modal-user-email-input" class="form-input" readonly disabled style="opacity:0.65; cursor:not-allowed;">
        </div>

        <div class="card-inner-box" style="border-radius:var(--radius-md); padding:1.1rem; margin-bottom:1.35rem;">
          <div style="font-family:var(--font-heading); font-size:0.9rem; font-weight:700; color:var(--accent-cyan); margin-bottom:0.75rem;">
            Change Password (Optional)
          </div>
          <div class="form-group">
            <label class="form-label">Current Password</label>
            <input type="password" id="modal-current-pass-input" class="form-input" placeholder="Enter current password">
          </div>
          <div class="form-group">
            <label class="form-label">New Password</label>
            <input type="password" id="modal-new-pass-input" class="form-input" placeholder="At least 6 characters" minlength="6">
          </div>
          <div class="form-group" style="margin-bottom:0;">
            <label class="form-label">Confirm New Password</label>
            <input type="password" id="modal-confirm-pass-input" class="form-input" placeholder="Re-type new password" minlength="6">
          </div>
        </div>

        <div style="display:flex; justify-content:flex-end; gap:0.75rem;">
          <button type="button" class="btn btn-outline btn-sm" onclick="closeProfileModal()">Cancel</button>
          <button type="submit" id="modal-profile-submit-btn" class="btn btn-primary btn-sm btn-glow">Save Changes</button>
        </div>
      </form>
    </div>
  `;

  document.body.appendChild(profileModal);

  const notifModal = document.createElement('div');
  notifModal.id = 'wx-notifications-modal';
  notifModal.className = 'wx-modal-backdrop';
  notifModal.setAttribute('aria-hidden', 'true');

  notifModal.innerHTML = `
    <div class="wx-modal-box" style="max-width: 440px;">
      <div class="wx-modal-header">
        <div class="wx-modal-title">Live Alerts &amp; Updates</div>
        <button type="button" class="wx-modal-close" onclick="closeNotificationsModal()" title="Close" aria-label="Close"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg></button>
      </div>
      <div class="notifications-list" style="display:flex; flex-direction:column; gap:0.85rem;">
        <div class="card-inner-box" style="border-radius:var(--radius-md); padding:0.95rem;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.35rem;">
            <span class="badge badge-undetected" style="font-size:0.68rem;">UNDETECTED</span>
            <span style="font-size:0.72rem; color:var(--text-dim);">Live Status</span>
          </div>
          <div style="font-size:0.88rem; font-weight:700; color:var(--text-main); margin-bottom:0.25rem;">Kernel Bypasses Active</div>
          <div style="font-size:0.78rem; color:var(--text-muted); line-height:1.4;">All desktop loaders &amp; mobile panels are updated for current patches.</div>
        </div>

        <div class="card-inner-box" style="border-radius:var(--radius-md); padding:0.95rem;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.35rem;">
            <span class="badge badge-undetected" style="font-size:0.68rem;">REFERRAL BONUS</span>
            <span style="font-size:0.72rem; color:var(--text-dim);">Active</span>
          </div>
          <div style="font-size:0.88rem; font-weight:700; color:var(--text-main); margin-bottom:0.25rem;">Double Referral Rewards</div>
          <div style="font-size:0.78rem; color:var(--text-muted); line-height:1.4;">Invite friends with your referral link. Both accounts earn instant wallet bonus on their first purchase.</div>
          <a href="/dashboard.html#referrals" onclick="closeNotificationsModal()" style="display:inline-block; font-size:0.75rem; color:var(--accent-emerald); font-weight:700; margin-top:0.4rem;">View Referral Offer &rarr;</a>
        </div>

        <div class="card-inner-box" style="border-radius:var(--radius-md); padding:0.95rem;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:0.35rem;">
            <span class="badge" style="color:var(--primary); border-color:rgba(244,63,94,0.35); font-size:0.68rem;">LOADER v4.8.2</span>
            <span style="font-size:0.72rem; color:var(--text-dim);">Release</span>
          </div>
          <div style="font-size:0.88rem; font-weight:700; color:var(--text-main); margin-bottom:0.25rem;">Universal Bypass Loader Live</div>
          <div style="font-size:0.78rem; color:var(--text-muted); line-height:1.4;">Automated HWID spoofing and one-click key activation ready in your Keys &amp; Files tab.</div>
          <a href="/dashboard.html#keys" onclick="closeNotificationsModal()" style="display:inline-block; font-size:0.75rem; color:var(--primary); font-weight:700; margin-top:0.4rem;">Open Keys &amp; Files &rarr;</a>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(notifModal);

  // --- E. WIRE EVENT LISTENERS ---
  const closeTopBtn = document.getElementById('drawer-close-top-btn');
  const closeCardBtn = document.getElementById('drawer-profile-card-close');
  const closeBottomBtn = document.getElementById('drawer-bottom-hide-btn');

  if (closeTopBtn) closeTopBtn.addEventListener('click', closeDrawer);
  if (closeCardBtn) closeCardBtn.addEventListener('click', closeDrawer);
  if (closeBottomBtn) closeBottomBtn.addEventListener('click', closeDrawer);
  overlay.addEventListener('click', closeDrawer);

  // History Accordion
  const histBtn = document.getElementById('drawer-history-accordion-btn');
  const histContent = document.getElementById('drawer-history-accordion-content');
  const histCaret = document.getElementById('drawer-history-caret');
  if (histBtn && histContent) {
    histBtn.addEventListener('click', () => {
      const isExpanded = histContent.classList.toggle('show');
      if (histCaret) {
        histCaret.style.transform = isExpanded ? 'rotate(180deg)' : 'rotate(0deg)';
      }
    });
  }

  // Close modals/drawer with Escape key
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeDrawer();
      closeProfileModal();
      closeNotificationsModal();
    }
  });

  // Modal Backdrop Click
  profileModal.addEventListener('click', (e) => {
    if (e.target === profileModal) {
      closeProfileModal();
    }
  });

  notifModal.addEventListener('click', (e) => {
    if (e.target === notifModal) {
      closeNotificationsModal();
    }
  });

  // If user data already exists, populate drawer
  if (Store.user) {
    updateDrawerWithUser(Store.user);
  }
}

function toggleDrawer(force) {
  const sidebar = document.getElementById('wx-drawer-sidebar');
  const overlay = document.getElementById('wx-drawer-overlay');
  const btn = document.getElementById('drawer-hamburger-btn');
  if (!sidebar || !overlay) return;

  const isOpen = force !== undefined ? !force : sidebar.classList.contains('show');
  if (isOpen) {
    closeDrawer();
  } else {
    openDrawer();
  }
}

function openDrawer() {
  const sidebar = document.getElementById('wx-drawer-sidebar');
  const overlay = document.getElementById('wx-drawer-overlay');
  const btn = document.getElementById('drawer-hamburger-btn');
  if (!sidebar || !overlay) return;

  sidebar.classList.add('show');
  overlay.classList.add('show');
  if (btn) btn.classList.add('active');
  document.body.style.overflow = 'hidden';

  // Refresh counts
  updateDrawerBadgeCounts();
}

function closeDrawer() {
  const sidebar = document.getElementById('wx-drawer-sidebar');
  const overlay = document.getElementById('wx-drawer-overlay');
  const btn = document.getElementById('drawer-hamburger-btn');
  if (sidebar) sidebar.classList.remove('show');
  if (overlay) overlay.classList.remove('show');
  if (btn) btn.classList.remove('active');
  document.body.style.overflow = '';
}

function highlightActiveBottomNavItem() {
  const path = window.location.pathname.toLowerCase();
  const search = window.location.search.toUpperCase();
  const hash = window.location.hash.toLowerCase();

  document.querySelectorAll('.bottom-nav-item').forEach(el => el.classList.remove('active'));

  if (path.includes('dashboard')) {
    if (hash.includes('keys') || hash.includes('licenses')) {
      const el = document.getElementById('bnav-licenses');
      if (el) el.classList.add('active');
    } else if (hash.includes('deposit') || hash.includes('wallet')) {
      const el = document.getElementById('bnav-deposit');
      if (el) el.classList.add('active');
    } else if (hash.includes('profile') || hash.includes('settings')) {
      const el = document.getElementById('bnav-profile');
      if (el) el.classList.add('active');
    } else {
      const el = document.getElementById('bnav-store');
      if (el) el.classList.add('active');
    }
  } else if (path.includes('product')) {
    const el = document.getElementById('bnav-store');
    if (el) el.classList.add('active');
  } else if (path.includes('wallet')) {
    if (hash.includes('add-credit')) {
      const el = document.getElementById('bnav-add-credit');
      if (el) el.classList.add('active');
    } else {
      const el = document.getElementById('bnav-deposit');
      if (el) el.classList.add('active');
    }
  } else if (path === '/' || path.includes('index')) {
    const el = document.getElementById('bnav-store');
    if (el) el.classList.add('active');
  }
}

window.addEventListener('hashchange', highlightActiveBottomNavItem);

function updateDrawerWithUser(user) {
  const card = document.getElementById('drawer-profile-card');
  const initialsEl = document.getElementById('drawer-user-initials');
  const nameEl = document.getElementById('drawer-user-name');
  const badgeEl = document.getElementById('drawer-user-badge');
  const emailEl = document.getElementById('drawer-user-email');
  const logoutBtn = document.getElementById('drawer-logout-btn');
  const levelBadge = document.querySelector('.drawer-level-badge');
  const xpText = document.getElementById('drawer-xp-text');

  if (!card) return;

  if (user) {
    const userInitials = getUserInitials(user.name);
    if (initialsEl) initialsEl.textContent = userInitials;
    if (nameEl) nameEl.textContent = user.name;
    if (badgeEl) {
      if (user.user_type === 'reseller') {
        badgeEl.textContent = 'VERIFIED RESELLER';
        badgeEl.style.borderColor = '#fbbf24';
        badgeEl.style.color = '#fbbf24';
        badgeEl.style.background = 'rgba(251, 191, 36, 0.14)';
        badgeEl.style.boxShadow = 'none';
      } else {
        badgeEl.textContent = 'VERIFIED CLIENT';
        badgeEl.style.borderColor = 'var(--accent-cyan)';
        badgeEl.style.color = 'var(--accent-cyan)';
        badgeEl.style.background = 'var(--accent-cyan-soft)';
        badgeEl.style.boxShadow = 'none';
      }
    }
    if (emailEl) emailEl.textContent = user.email;
    if (logoutBtn) logoutBtn.style.display = 'flex';

    if (levelBadge) {
      levelBadge.textContent = user.user_type === 'reseller' ? 'RESELLER PRO' : 'CLIENT ACCOUNT';
    }
    if (xpText) {
      xpText.textContent = user.user_type === 'reseller' ? `${user.reseller_discount || 15}% VIP DISCOUNT` : 'VIP ACTIVE';
    }

    const drwBal = document.getElementById('drawer-wallet-val');
    if (drwBal) drwBal.textContent = formatWalletBalance(user.wallet_balance, Store.currency);
    const drwAvatar = document.querySelector('#drawer-hdr-avatar-initials span');
    if (drwAvatar) drwAvatar.textContent = userInitials;
  } else {
    if (initialsEl) initialsEl.textContent = 'WX';
    if (nameEl) nameEl.textContent = 'Guest Player';
    if (badgeEl) {
      badgeEl.textContent = 'UNVERIFIED';
      badgeEl.style.borderColor = '#94a3b8';
      badgeEl.style.color = '#94a3b8';
      badgeEl.style.background = 'transparent';
      badgeEl.style.boxShadow = 'none';
    }
    if (emailEl) emailEl.textContent = 'Login to view license keys';
    if (logoutBtn) logoutBtn.style.display = 'none';

    if (levelBadge) levelBadge.textContent = 'VIP STATUS';
    if (xpText) xpText.textContent = 'ACTIVE';

    const drwBal = document.getElementById('drawer-wallet-val');
    if (drwBal) drwBal.textContent = formatWalletBalance(0, Store.currency);
    const drwAvatar = document.querySelector('#drawer-hdr-avatar-initials span');
    if (drwAvatar) drwAvatar.textContent = 'WX';
  }

  updateDrawerBadgeCounts();
}

async function updateDrawerBadgeCounts() {
  if (window._wxDrawerCountsRunning) return;
  window._wxDrawerCountsRunning = true;
  try {
    // 1. Store Product Count (reuses cached / in-flight products list)
    const storeCountEl = document.getElementById('drawer-count-store');
    if (storeCountEl) {
      const cached = getCachedProductsList();
      if (cached && Array.isArray(cached.products)) {
        storeCountEl.textContent = cached.products.length;
      }
      const d = await fetchProductsListCached();
      const count = Array.isArray(d?.products) ? d.products.length : 0;
      storeCountEl.textContent = count;
    }

    // 2. Licenses & Orders count (if user logged in)
    if (Store.user) {
      const ordRes = await fetch('/api/orders/my-orders');
      if (ordRes.ok) {
        const ordData = await ordRes.json();
        const orders = ordData.orders || [];
        const delivered = orders.filter(o => o.license_keys && o.license_keys.length > 0);

        const licEl = document.getElementById('drawer-count-licenses');
        if (licEl) licEl.textContent = delivered.length;

        const purchEl = document.getElementById('drawer-count-purchase-history');
        if (purchEl) purchEl.textContent = orders.length;

        const totalHistEl = document.getElementById('drawer-count-history');
        if (totalHistEl) totalHistEl.textContent = orders.length;
      }

      // 3. Payment History count
      const wallRes = await fetch('/api/wallet/history');
      if (wallRes.ok) {
        const wallData = await wallRes.json();
        const txs = wallData.transactions || [];
        const payEl = document.getElementById('drawer-count-pay-history');
        if (payEl) payEl.textContent = txs.length;
      }
    }
  } catch (err) {
    // Graceful fallback
  } finally {
    window._wxDrawerCountsRunning = false;
  }
}

function openProfileModal() {
  closeDrawer();
  const modal = document.getElementById('wx-profile-modal');
  if (!modal) return;

  if (!Store.user) {
    window.location.href = '/login.html?redirect=' + encodeURIComponent(window.location.pathname);
    return;
  }

  const roleBadge = document.getElementById('modal-user-role-badge');
  const nameInput = document.getElementById('modal-user-name-input');
  const phoneInput = document.getElementById('modal-user-phone-input');
  const emailInput = document.getElementById('modal-user-email-input');
  const currPass = document.getElementById('modal-current-pass-input');
  const newPass = document.getElementById('modal-new-pass-input');
  const confPass = document.getElementById('modal-confirm-pass-input');

  if (roleBadge) {
    if (Store.user.user_type === 'reseller') {
      roleBadge.className = 'badge badge-reseller';
      roleBadge.textContent = `RESELLER (${Store.user.reseller_discount || 0}% WHOLESALE DISCOUNT)`;
    } else {
      roleBadge.className = 'badge badge-undetected';
      roleBadge.textContent = 'STANDARD CUSTOMER';
    }
  }

  if (nameInput) nameInput.value = Store.user.name || '';
  if (phoneInput) phoneInput.value = Store.user.phone || '';
  if (emailInput) emailInput.value = Store.user.email || '';
  if (currPass) currPass.value = '';
  if (newPass) newPass.value = '';
  if (confPass) confPass.value = '';

  modal.classList.add('show');
  modal.setAttribute('aria-hidden', 'false');
  if (nameInput) nameInput.focus();
}

function closeProfileModal() {
  const modal = document.getElementById('wx-profile-modal');
  if (modal) {
    modal.classList.remove('show');
    modal.setAttribute('aria-hidden', 'true');
  }
}

function openNotificationsModal() {
  closeDrawer();
  const modal = document.getElementById('wx-notifications-modal');
  if (modal) {
    modal.classList.add('show');
    modal.setAttribute('aria-hidden', 'false');
  }
}

function closeNotificationsModal() {
  const modal = document.getElementById('wx-notifications-modal');
  if (modal) {
    modal.classList.remove('show');
    modal.setAttribute('aria-hidden', 'true');
  }
}

async function handleProfileSubmit(e) {
  e.preventDefault();
  const nameInput = document.getElementById('modal-user-name-input');
  const phoneInput = document.getElementById('modal-user-phone-input');
  const currPass = document.getElementById('modal-current-pass-input');
  const newPass = document.getElementById('modal-new-pass-input');
  const confPass = document.getElementById('modal-confirm-pass-input');
  const submitBtn = document.getElementById('modal-profile-submit-btn');

  const nameVal = nameInput ? nameInput.value.trim() : '';
  const phoneVal = phoneInput ? phoneInput.value.trim() : '';
  const currPassVal = currPass ? currPass.value : '';
  const newPassVal = newPass ? newPass.value : '';
  const confPassVal = confPass ? confPass.value : '';

  if (nameVal.length < 2) {
    showToast('Name must be at least 2 characters.', 'error');
    return;
  }

  if (newPassVal) {
    if (!currPassVal) {
      showToast('Please enter your current password to change password.', 'warning');
      return;
    }
    if (newPassVal.length < 6) {
      showToast('New password must be at least 6 characters.', 'error');
      return;
    }
    if (newPassVal !== confPassVal) {
      showToast('New passwords do not match!', 'error');
      return;
    }
  }

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Saving Changes...';
  }

  try {
    const payload = {
      name: nameVal,
      phone: phoneVal
    };
    if (newPassVal) {
      payload.current_password = currPassVal;
      payload.new_password = newPassVal;
    }

    const res = await fetch('/api/auth/update-profile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    const data = await res.json();

    if (res.ok && data.success) {
      if (data.user) {
        Store.user.name = data.user.name;
        Store.user.phone = data.user.phone;
      }
      showToast('Profile updated successfully!', 'success');
      closeProfileModal();

      // Update UI components across the page
      renderLoggedInNav(Store.user);
      updateDrawerWithUser(Store.user);

      // If on dashboard, update dashboard elements
      const dashName = document.getElementById('dash-user-name');
      const dashPhone = document.getElementById('dash-user-phone');
      if (dashName) dashName.textContent = Store.user.name;
      if (dashPhone) dashPhone.textContent = Store.user.phone || 'N/A';
    } else {
      showToast(data.message || 'Failed to update profile', 'error');
    }
  } catch (err) {
    showToast('Network error while updating profile', 'error');
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Save Changes';
    }
  }
}

function triggerLoaderDownload() {
  closeDrawer();
  showToast('Initiating official White X Loader download...', 'info');
  window.open('https://github.com', '_blank');
}

function openRedeemDialog() {
  closeDrawer();
  const code = prompt('Enter White X Store Gift/Promo Code:');
  if (code && code.trim()) {
    validateAndApplyRedeemCode(code.trim());
  }
}

async function validateAndApplyRedeemCode(code) {
  try {
    const res = await fetch('/api/redeem/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code })
    });
    const d = await res.json();
    if (res.ok && d.success) {
      showToast(d.message || 'Code redeemed successfully!', 'success');
      if (Store.user) {
        checkAuth();
      }
    } else {
      showToast(d.message || 'Invalid or expired code', 'error');
    }
  } catch (e) {
    showToast('Failed to validate code', 'error');
  }
}

/* ==============================================================
   HELPER UTILITIES
   ============================================================== */
function copyToClipboard(text, customMessage = 'Copied to clipboard!') {
  if (navigator.clipboard) {
    navigator.clipboard.writeText(text).then(() => {
      showToast(customMessage, 'success');
    }).catch(() => {
      fallbackCopy(text, customMessage);
    });
  } else {
    fallbackCopy(text, customMessage);
  }
}

function fallbackCopy(text, customMessage) {
  const ta = document.createElement('textarea');
  ta.value = text;
  document.body.appendChild(ta);
  ta.select();
  document.execCommand('copy');
  ta.remove();
  showToast(customMessage, 'success');
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

window.Store = Store;
window.setCurrency = setCurrency;
window.formatPrice = formatPrice;
window.showToast = showToast;
window.setupCaptcha = setupCaptcha;
window.copyToClipboard = copyToClipboard;
window.handleLogout = handleLogout;
window.escapeHtml = escapeHtml;
window.toggleTheme = toggleTheme;
window.updateWhatsAppLinks = updateWhatsAppLinks;
window.init3DTilt = init3DTilt;

/* ==============================================================
   7S WORLD ADVERTISED BOARD (HERO BANNER SLIDER) & PRODUCT SYSTEM
   ============================================================== */
const DEFAULT_HERO_BANNERS_CONFIG = {
  enabled: true,
  height: 240,
  mobileHeight: 150,
  imageFit: 'cover',
  autoPlay: true,
  autoPlayInterval: 6000,
  slides: [
    {
      id: "slide_1",
      badge: "100% SAFE AIMBOT PANEL",
      title: "",
      description: "",
      bgImage: "/assets/images/store-hero-reference.png",
      showBuyBtn: false,
      buyUrl: "/products.html",
      active: true
    },
    {
      id: "slide_2",
      badge: "ZERO BAN MEMORY INJECTION",
      title: "BR MODS VIP BYPASS",
      highlight: "VIP BYPASS",
      description: "Dominate with precision aimbot, ESP radar, and high FPS optimization for all emulators.",
      bgImage: "/assets/images/store-hero-clean.png",
      showBuyBtn: true,
      buyBtnText: "ORDER VIP ACCESS",
      buyUrl: "/products.html",
      active: true
    },
    {
      id: "slide_3",
      badge: "INSTANT KEY DISPATCH",
      title: "WHITE X EXCLUSIVE ACCESS",
      highlight: "EXCLUSIVE ACCESS",
      description: "24/7 automated instant key activation with continuous anti-cheat kernel updates.",
      bgImage: "/assets/images/store-hero-exact.png",
      showBuyBtn: true,
      buyBtnText: "EXPLORE CHEATS",
      buyUrl: "/products.html",
      active: true
    }
  ]
};

window.DEFAULT_HERO_BANNERS_CONFIG = DEFAULT_HERO_BANNERS_CONFIG;
window.currentHeroBannersConfig = JSON.parse(JSON.stringify(DEFAULT_HERO_BANNERS_CONFIG));
window.currentHeroSlideIndex = 0;
window.heroSliderIntervalTimer = null;

function renderHeroSlider() {
  const container = document.getElementById("heroSliderWrap");
  const viewport = document.getElementById("heroSliderViewport");
  const dotsContainer = document.getElementById("heroSliderDots");
  const prevBtn = document.getElementById("heroSliderPrevBtn");
  const nextBtn = document.getElementById("heroSliderNextBtn");
  if (!container || !viewport) return;

  const cfg = window.currentHeroBannersConfig || DEFAULT_HERO_BANNERS_CONFIG;
  if (cfg.enabled === false) {
    container.style.display = "none";
    return;
  }
  container.style.display = "block";

  const heightVal = Math.min(500, Math.max(120, Number(cfg.height || 240)));
  const mobileHeightVal = Math.min(350, Math.max(80, Number(cfg.mobileHeight || 150)));
  container.style.setProperty('--hero-height', heightVal + 'px');
  container.style.setProperty('--hero-mobile-height', mobileHeightVal + 'px');
  viewport.style.minHeight = heightVal + 'px';
  viewport.style.height = heightVal + 'px';

  const globalFit = cfg.imageFit || 'cover';
  const globalSizeVal = (globalFit === 'contain') ? 'contain' : (globalFit === 'cover' ? 'cover' : '100% 100%');
  container.style.setProperty('--hero-bg-size', globalSizeVal);

  const activeSlides = (cfg.slides || []).filter(s => s && s.active !== false);
  if (activeSlides.length === 0) {
    container.style.display = "none";
    return;
  }

  if (window.currentHeroSlideIndex >= activeSlides.length) {
    window.currentHeroSlideIndex = 0;
  }

  viewport.innerHTML = activeSlides.map((slide, idx) => {
    const isActive = idx === window.currentHeroSlideIndex;
    let bg = slide.bgImage ? slide.bgImage.trim() : "/assets/images/store-hero-reference.png";

    const slideFitMode = (slide.imageFit && slide.imageFit !== 'inherit') ? slide.imageFit : globalFit;
    const slideFitCss = (slideFitMode === 'contain') ? 'contain' : (slideFitMode === 'cover' ? 'cover' : '100% 100%');

    const buyBtnHtml = (slide.showBuyBtn !== false && slide.buyBtnText) ? `
      <a href="${escapeHtml(slide.buyUrl || '/products.html')}" class="hero-btn hero-btn-buy" title="Order Now">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
        <span>${escapeHtml(slide.buyBtnText || "BUY NOW")}</span>
      </a>
    ` : "";

    const hasTitle = Boolean(slide.title && slide.title.trim());
    const hasDesc = Boolean(slide.description && slide.description.trim());
    const hasActions = Boolean(buyBtnHtml);
    const isCleanGraphic = !hasTitle && !hasDesc && !hasActions;

    let titleHtml = "";
    if (hasTitle) {
      titleHtml = escapeHtml(slide.title.trim());
      const hl = (slide.highlight || "").trim();
      if (hl && slide.title && slide.title.toLowerCase().includes(hl.toLowerCase())) {
        const regex = new RegExp(`(${hl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "gi");
        titleHtml = escapeHtml(slide.title).replace(regex, `<b class="glow-highlight">$1</b>`);
      }
    }

    return `
      <div class="hero-slide ${isActive ? "active" : ""}" data-slide-index="${idx}">
        <div class="hero-slide-bg-ambient" style="background-image: url('${bg}');"></div>
        <div class="hero-slide-bg" style="background-image: url('${bg}'); --slide-fit: ${slideFitCss};"></div>
        <div class="hero-slide-overlay ${isCleanGraphic ? 'transparent-overlay' : ''}"></div>
        
        ${slide.badge && !isCleanGraphic ? `
          <div class="hero-slide-top-badge-bar">
            <span class="hero-slide-badge"><span style="color:#ff2a85;font-size:9px">●</span> ${escapeHtml(slide.badge)}</span>
          </div>
        ` : ""}

        ${(hasTitle || hasDesc || hasActions) ? `
          <div class="hero-slide-inner">
            ${hasTitle ? `<h2 class="hero-slide-title">${titleHtml}</h2>` : ""}
            ${hasDesc ? `<p class="hero-slide-desc">${escapeHtml(slide.description)}</p>` : ""}
            ${hasActions ? `
              <div class="hero-slide-actions">
                ${buyBtnHtml}
              </div>
            ` : ""}
          </div>
        ` : ""}
      </div>
    `;
  }).join("");

  const showControls = activeSlides.length > 1;
  if (prevBtn) prevBtn.style.display = showControls ? "flex" : "none";
  if (nextBtn) nextBtn.style.display = showControls ? "flex" : "none";

  if (dotsContainer) {
    if (showControls) {
      dotsContainer.style.display = "flex";
      dotsContainer.innerHTML = activeSlides.map((_, idx) => `
        <button type="button" class="hero-dot ${idx === window.currentHeroSlideIndex ? "active" : ""}" onclick="heroSliderGoTo(${idx})" title="Go to slide ${idx + 1}" aria-label="Slide ${idx + 1}"></button>
      `).join("");
    } else {
      dotsContainer.style.display = "none";
    }
  }

  setupHeroSliderAutoPlay();
  attachHeroSliderHoverEvents();
}

function updateHeroSliderActiveSlide() {
  const viewport = document.getElementById("heroSliderViewport");
  const dotsContainer = document.getElementById("heroSliderDots");
  if (!viewport) return;

  const slideEls = viewport.querySelectorAll(".hero-slide");
  slideEls.forEach((el, idx) => {
    el.classList.toggle("active", idx === window.currentHeroSlideIndex);
  });

  if (dotsContainer) {
    const dots = dotsContainer.querySelectorAll(".hero-dot");
    dots.forEach((dot, idx) => {
      dot.classList.toggle("active", idx === window.currentHeroSlideIndex);
    });
  }
}

function setupHeroSliderAutoPlay() {
  if (window.heroSliderIntervalTimer) {
    clearInterval(window.heroSliderIntervalTimer);
    window.heroSliderIntervalTimer = null;
  }
  const cfg = window.currentHeroBannersConfig || DEFAULT_HERO_BANNERS_CONFIG;
  const activeSlides = (cfg.slides || []).filter(s => s && s.active !== false);
  if (activeSlides.length <= 1 || cfg.autoPlay === false) return;

  const interval = Math.max(3000, Number(cfg.autoPlayInterval || 6000));
  window.heroSliderIntervalTimer = setInterval(() => {
    heroSliderNext();
  }, interval);
}

function heroSliderNext() {
  const cfg = window.currentHeroBannersConfig || DEFAULT_HERO_BANNERS_CONFIG;
  const activeSlides = (cfg.slides || []).filter(s => s && s.active !== false);
  if (activeSlides.length <= 1) return;
  window.currentHeroSlideIndex = (window.currentHeroSlideIndex + 1) % activeSlides.length;
  updateHeroSliderActiveSlide();
}

function heroSliderPrev() {
  const cfg = window.currentHeroBannersConfig || DEFAULT_HERO_BANNERS_CONFIG;
  const activeSlides = (cfg.slides || []).filter(s => s && s.active !== false);
  if (activeSlides.length <= 1) return;
  window.currentHeroSlideIndex = (window.currentHeroSlideIndex - 1 + activeSlides.length) % activeSlides.length;
  updateHeroSliderActiveSlide();
}

function heroSliderGoTo(idx) {
  window.currentHeroSlideIndex = idx;
  updateHeroSliderActiveSlide();
  setupHeroSliderAutoPlay();
}

function attachHeroSliderHoverEvents() {
  const container = document.getElementById("heroSliderWrap");
  if (!container || container._hasHoverEvents) return;
  container._hasHoverEvents = true;

  container.addEventListener("mouseenter", () => {
    if (window.heroSliderIntervalTimer) {
      clearInterval(window.heroSliderIntervalTimer);
      window.heroSliderIntervalTimer = null;
    }
  });

  container.addEventListener("mouseleave", () => {
    setupHeroSliderAutoPlay();
  });

  let touchStartX = 0;
  let touchStartY = 0;
  let touchEndX = 0;
  let touchEndY = 0;

  container.addEventListener("touchstart", (e) => {
    if (e.changedTouches && e.changedTouches[0]) {
      touchStartX = e.changedTouches[0].screenX;
      touchStartY = e.changedTouches[0].screenY;
    }
  }, { passive: true });

  container.addEventListener("touchend", (e) => {
    if (e.changedTouches && e.changedTouches[0]) {
      touchEndX = e.changedTouches[0].screenX;
      touchEndY = e.changedTouches[0].screenY;
      const diffX = touchStartX - touchEndX;
      const diffY = touchStartY - touchEndY;
      // Only swipe slides if horizontal swipe is clearly intentional
      if (Math.abs(diffX) > Math.abs(diffY) && Math.abs(diffX) > 35) {
        if (diffX > 0) {
          heroSliderNext();
        } else {
          heroSliderPrev();
        }
      }
    }
  }, { passive: true });
}

function getCategoryIcon(cat) {
  const c = String(cat || '').toUpperCase();
  if (c.includes('IOS') || c.includes('APPLE')) return 'iOS';
  if (c.includes('ANDROID') || c.includes('MOBILE') || c.includes('APK')) return 'APK';
  if (c.includes('VIP') || c.includes('EXCLUSIVE')) return 'VIP';
  if (c.includes('BYPASS')) return 'SEC';
  return 'PRO';
}

function getCategorySvg(cat) {
  const c = String(cat || '').toUpperCase();
  if (c.includes('IOS') || c.includes('APPLE')) {
    return '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="5" y="2" width="14" height="20" rx="2" ry="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>';
  }
  if (c.includes('ANDROID') || c.includes('MOBILE') || c.includes('APK')) {
    return '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><rect x="5" y="2" width="14" height="20" rx="2" ry="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>';
  }
  if (c.includes('BYPASS')) {
    return '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>';
  }
  return '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>';
}
window.getCategorySvg = getCategorySvg;

function formatCompactNumber(num) {
  const n = Number(num) || 0;
  if (n >= 1000000) return (n / 1000000).toFixed(1) + 'M';
  if (n >= 1000) return (n / 1000).toFixed(1) + 'k';
  return String(n);
}

function getProductSocialProof(productOrId) {
  let id = typeof productOrId === 'object' && productOrId !== null
    ? (productOrId.id || productOrId.name || '1')
    : (productOrId || '1');

  let hash = 0;
  const str = String(id);
  for (let i = 0; i < str.length; i++) {
    hash = Math.imul(hash ^ str.charCodeAt(i), 2654435761);
  }
  const seed = Math.abs(hash);

  const ratingPresets = ['4.9', '4.8', '5.0', '4.9', '4.8', '5.0', '4.7', '4.9', '4.8', '5.0', '4.8', '4.9'];
  const purchaseBases = [15840, 12410, 21350, 9640, 14910, 8320, 18240, 11750, 23100, 7890, 16450, 13200, 19800, 10560, 24800, 17300];

  const rating = (typeof productOrId === 'object' && productOrId?.rating) || ratingPresets[seed % ratingPresets.length];
  const purchasesBase = purchaseBases[seed % purchaseBases.length];
  const purchases = (typeof productOrId === 'object' && productOrId?.purchases_count)
    || (purchasesBase + ((seed % 34) * 10) + (seed % 9));

  const reviewRatio = 0.88 + ((seed % 8) * 0.012);
  const reviews = (typeof productOrId === 'object' && productOrId?.reviews_count)
    || Math.round(purchases * reviewRatio);

  return {
    rating: String(rating),
    reviews: Number(reviews),
    purchases: Number(purchases),
    reviewsFormatted: `(${Number(reviews).toLocaleString()} reviews)`,
    purchasesFormatted: `${Number(purchases).toLocaleString()} purchases`,
    reviewsCompact: formatCompactNumber(reviews),
    purchasesCompact: formatCompactNumber(purchases)
  };
}

function renderSkeletonCardsHtml(count = 4) {
  let html = '';
  for (let i = 0; i < count; i++) {
    html += `
      <div class="wx-skeleton-card" aria-hidden="true">
        <div class="wx-skeleton-thumb"></div>
        <div class="wx-skeleton-line" style="width:68%;"></div>
        <div class="wx-skeleton-line" style="width:42%; height:10px; opacity:0.65;"></div>
      </div>
    `;
  }
  return html;
}
window.renderSkeletonCardsHtml = renderSkeletonCardsHtml;

function pickTop3CardPlans(p) {
  const rawPlans = Array.isArray(p?.plans) ? p.plans : [];
  if (rawPlans.length === 0) {
    return [
      { label: '1 Day', usd: p?.lowest_price_usd || null },
      { label: '7 Days', usd: null },
      { label: '30 Days', usd: null }
    ];
  }

  const isHourPlan = (pl) => {
    const dt = String(pl.duration_type || '').toLowerCase();
    const nm = String(pl.plan_name || '').toLowerCase();
    return dt.includes('hour') || /\b\d*\s*(hour|hr|hrs)\b/i.test(nm);
  };
  const is1HourPlan = (pl) => {
    if (!isHourPlan(pl)) return false;
    const d = parseInt(pl.days, 10);
    return d === 1 || /\b1\s*(hour|hr)\b/i.test(String(pl.plan_name || ''));
  };
  const is1DayPlan = (pl) => {
    if (isHourPlan(pl)) return false;
    const d = parseInt(pl.days, 10);
    return d === 1 || /\b1\s*day\b/i.test(String(pl.plan_name || ''));
  };
  const is7DayPlan = (pl) => {
    if (isHourPlan(pl)) return false;
    const d = parseInt(pl.days, 10);
    return d === 7 || /\b7\s*days?\b/i.test(String(pl.plan_name || ''));
  };
  const is30DayPlan = (pl) => {
    if (isHourPlan(pl)) return false;
    const d = parseInt(pl.days, 10);
    return d === 30 || /\b30\s*days?\b/i.test(String(pl.plan_name || ''));
  };

  const chosen = [];
  const usedIds = new Set();
  const addSlot = (pl) => {
    if (!pl || usedIds.has(pl.id)) return false;
    usedIds.add(pl.id);
    chosen.push(pl);
    return true;
  };

  // Slot 1: 1 Hour (or any hour plan) -> fallback to 1 Day if no hour plan exists
  const slot1 = rawPlans.find(is1HourPlan) || rawPlans.find(isHourPlan) || rawPlans.find(is1DayPlan);
  addSlot(slot1);

  // Slot 2: 7 Days
  const slot2 = rawPlans.find(pl => !usedIds.has(pl.id) && is7DayPlan(pl));
  addSlot(slot2);

  // Slot 3: 30 Days
  const slot3 = rawPlans.find(pl => !usedIds.has(pl.id) && is30DayPlan(pl));
  addSlot(slot3);

  // Fill any missing slots up to 3 max in ascending price/days order
  if (chosen.length < 3) {
    const remaining = rawPlans.filter(pl => !usedIds.has(pl.id));
    for (const pl of remaining) {
      if (chosen.length >= 3) break;
      addSlot(pl);
    }
  }

  return chosen.slice(0, 3).map(pl => {
    const dCount = parseInt(pl.days, 10) || 1;
    let label = '';
    if (isHourPlan(pl)) {
      label = `${dCount} Hr${dCount === 1 ? '' : 's'}`;
    } else if (pl.plan_name) {
      label = String(pl.plan_name)
        .replace(/\bAccess\b/gi, '')
        .replace(/\bPass\b/gi, '')
        .replace(/\bKey\b/gi, '')
        .replace(/\bVIP\b/gi, '')
        .trim();
    } else {
      label = `${dCount} Day${dCount === 1 ? '' : 's'}`;
    }
    const priceUsd = pl.final_price_usd !== undefined ? parseFloat(pl.final_price_usd) : (pl.price_usd !== undefined ? parseFloat(pl.price_usd) : null);
    return {
      label: label || `${dCount}D`,
      usd: priceUsd !== null && !isNaN(priceUsd) ? priceUsd.toFixed(2) : null
    };
  });
}
window.pickTop3CardPlans = pickTop3CardPlans;

function render7SProductCardHtml(p, index = 0) {
  const pName = p.name || 'Game Software';
  const pCat = p.category || 'PC PANEL';
  const lowestPriceUsd = p.lowest_price_usd || '0.00';
  const origPriceUsd = p.original_lowest_price_usd || lowestPriceUsd;
  const maxDiscount = parseFloat(p.max_discount_percent || 0);
  const hasDiscount = maxDiscount > 0 && parseFloat(origPriceUsd) > parseFloat(lowestPriceUsd);
  const imgUrl = p.image || '/assets/images/store-hero-clean.png';
  const isMaintenance = p.is_maintenance === true || p.is_maintenance === 'true';
  const isOutOfStock = p.is_in_stock === false || (p.available_keys_count === 0 && (p.total_plans > 0) && p.is_in_stock !== true);
  const stockText = isMaintenance ? 'MAINTENANCE' : (isOutOfStock ? 'OUT OF STOCK' : 'IN STOCK');
  const proof = getProductSocialProof(p);
  const scorePct = Math.min(99, Math.max(92, Math.round((parseFloat(proof.rating) || 4.9) * 20)));
  const r = 14;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ - (scorePct / 100) * circ;

  const top3Plans = pickTop3CardPlans(p);
  const plansGridHtml = `
    <div class="wx-beam-plans-grid" onclick="window.location.href='/product.html?id=${p.id}'">
      ${top3Plans.map(pl => `
        <div class="wx-beam-plan-chip">
          <span class="wx-beam-plan-dur">${escapeHtml(pl.label)}</span>
          ${pl.usd !== null ? `<span class="wx-beam-plan-price" data-usd-price="${pl.usd}">${formatPrice(pl.usd)}</span>` : '<span class="wx-beam-plan-price">Instant</span>'}
        </div>
      `).join('')}
    </div>
  `;

  return `
    <article class="card product-card wx-prism-card wx-beam-card ${isMaintenance ? 'is-maintenance' : ''}" id="product-${p.id}">
      <div class="wx-beam-rotor" aria-hidden="true"></div>
      <div class="wx-beam-inner">
        <div class="card-cover-wrap" onclick="window.location.href='/product.html?id=${p.id}'" title="View ${escapeHtml(pName)}">
          <img src="${imgUrl}" alt="${escapeHtml(pName)}" class="card-cover-img" decoding="async" loading="${index < 4 ? 'eager' : 'lazy'}" fetchpriority="${index < 4 ? 'high' : 'low'}" onerror="this.onerror=null; this.src='/assets/images/store-hero-clean.png';">
          <div class="card-cover-scrim"></div>
          ${isMaintenance ? `
            <div class="wx-maint-overlay" aria-label="Product In Maintenance">
              <div class="wx-maint-pill">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>
                <span>IN MAINTENANCE</span>
              </div>
            </div>
          ` : ''}
          ${hasDiscount && !isMaintenance ? `<span class="card-discount-pill">-${Math.round(maxDiscount)}% OFF</span>` : ''}
          <span class="stock-pill ${isMaintenance ? 'in-maintenance' : (isOutOfStock ? 'out-of-stock' : '')}">
            <span class="stock-dot"></span>
            <span>${stockText}</span>
          </span>
          <div class="wx-score-ring" title="${proof.rating} / 5.0 · ${proof.purchasesCompact} orders">
            <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
              <circle cx="18" cy="18" r="${r}" fill="none" stroke="rgba(255,255,255,0.14)" stroke-width="2.8"/>
              <circle cx="18" cy="18" r="${r}" fill="none" stroke="#00f0ff" stroke-width="2.8" stroke-linecap="round" stroke-dasharray="${circ.toFixed(1)}" stroke-dashoffset="${dashOffset.toFixed(1)}"/>
            </svg>
            <span class="wx-score-ring-val">${scorePct}</span>
          </div>
        </div>

        <div class="card-body">
          <span class="wx-cat-neon-glow" title="${escapeHtml(pCat)}">${getCategorySvg(pCat)} <span>${escapeHtml(pCat)}</span></span>

          <div class="wx-beam-title-row">
            <h3 class="card-title" onclick="window.location.href='/product.html?id=${p.id}'" title="View ${escapeHtml(pName)}">${escapeHtml(pName)}</h3>
            <span class="card-sales-pill">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>
              <span>${proof.purchasesCompact}</span>
            </span>
          </div>

          ${plansGridHtml}

          <div class="card-dock">
            <div class="card-price-stack">
              <span class="price-box-label">STARTING AT</span>
              <div class="price-box-val">
                <span class="price-amount" data-usd-price="${lowestPriceUsd}">${formatPrice(lowestPriceUsd)}</span>
                ${hasDiscount ? `<span class="price-orig-amount" data-usd-price="${origPriceUsd}">${formatPrice(origPriceUsd)}</span>` : ''}
              </div>
            </div>

            <div class="card-actions-row">
              <a href="/product.html?id=${p.id}" class="card-details-btn" title="View Specifications" aria-label="View ${escapeHtml(pName)} details">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
              </a>
              <a href="/product.html?id=${p.id}" class="card-buy-btn ${isMaintenance ? 'is-maintenance-btn' : (isOutOfStock ? 'is-disabled' : '')}" title="${isMaintenance ? 'Currently In Maintenance' : (isOutOfStock ? 'Currently Out of Stock' : 'Buy Key')}">
                <span>${isMaintenance ? 'Maintenance' : (isOutOfStock ? 'Out of Stock' : 'Buy Key')}</span>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>
              </a>
            </div>
          </div>
        </div>
      </div>
    </article>
  `;
}

function togglePassVisibility(inputId, btnEl) {
  const input = document.getElementById(inputId);
  if (!input) return;
  if (input.type === 'password') {
    input.type = 'text';
    if (btnEl) btnEl.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';
  } else {
    input.type = 'password';
    if (btnEl) btnEl.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
  }
}

async function handleQuickPasswordUpdate(e) {
  if (e) e.preventDefault();
  const input = document.getElementById('dash-quick-new-pass');
  if (!input) return;
  const newPass = input.value;
  if (!newPass || newPass.length < 6) {
    showToast('New password must be at least 6 characters', 'error');
    return;
  }

  openProfileModal();
  const modalNew = document.getElementById('modal-new-pass-input');
  if (modalNew) modalNew.value = newPass;
  const modalCurr = document.getElementById('modal-current-pass-input');
  if (modalCurr) modalCurr.focus();
  showToast('Please enter your current password to confirm update', 'info');
}

function triggerLoaderDownloadOrKeys() {
  if (typeof switchDashTab === 'function') {
    switchDashTab('keys');
  }
  if (typeof triggerLoaderDownload === 'function') {
    triggerLoaderDownload();
  }
}

window.renderHeroSlider = renderHeroSlider;
window.heroSliderNext = heroSliderNext;
window.heroSliderPrev = heroSliderPrev;
window.heroSliderGoTo = heroSliderGoTo;
window.setupHeroSliderAutoPlay = setupHeroSliderAutoPlay;
window.render7SProductCardHtml = render7SProductCardHtml;
window.getCategoryIcon = getCategoryIcon;
window.getProductSocialProof = getProductSocialProof;
window.formatCompactNumber = formatCompactNumber;
window.toggleDrawer = toggleDrawer;
window.openDrawer = openDrawer;
window.closeDrawer = closeDrawer;
window.openProfileModal = openProfileModal;
window.closeProfileModal = closeProfileModal;
window.handleProfileSubmit = handleProfileSubmit;
window.triggerLoaderDownload = triggerLoaderDownload;
window.openRedeemDialog = openRedeemDialog;
window.formatWalletBalance = formatWalletBalance;
window.updateDrawerBadgeCounts = updateDrawerBadgeCounts;
window.openNotificationsModal = openNotificationsModal;
window.closeNotificationsModal = closeNotificationsModal;
window.togglePassVisibility = togglePassVisibility;
window.handleQuickPasswordUpdate = handleQuickPasswordUpdate;
window.triggerLoaderDownloadOrKeys = triggerLoaderDownloadOrKeys;

/* ==============================================================
   SHARED LICENSE KEY COUNTDOWN TIMER & EXPIRY ENGINE
   ============================================================== */
function computeClientKeyExpiryIso(startIso, days, durationType = 'days') {
  const d = parseFloat(days) || 0;
  if (d <= 0) return null;
  const baseMs = startIso ? new Date(startIso).getTime() : Date.now();
  if (isNaN(baseMs)) return null;
  const isHours = String(durationType || '').toLowerCase().startsWith('hour');
  const ms = isHours ? d * 3600 * 1000 : d * 86400 * 1000;
  return new Date(baseMs + ms).toISOString();
}

function formatRemainingDuration(msRemaining) {
  if (!Number.isFinite(msRemaining) || msRemaining <= 0) return '00h 00m 00s';
  const totalSec = Math.floor(msRemaining / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const p = (n) => String(n).padStart(2, '0');
  return days > 0
    ? `${days}d ${p(hours)}h ${p(mins)}m ${p(secs)}s`
    : `${p(hours)}h ${p(mins)}m ${p(secs)}s`;
}

function buildKeyTimerBoxHtml(startIso, expiresIso, productId = null) {
  if (!expiresIso) {
    return `
      <div class="wx-key-timer-box">
        <div class="wx-key-timer-top">
          <span class="wx-key-timer-lbl">LICENSE STATUS</span>
          <span class="badge badge-undetected" style="font-size:0.68rem;">LIFETIME / ACTIVE</span>
        </div>
      </div>
    `;
  }
  const now = Date.now();
  const startMs = startIso ? new Date(startIso).getTime() : now;
  const expMs = new Date(expiresIso).getTime();
  const remMs = expMs - now;
  const expired = remMs <= 0;
  const totalSpan = Math.max(1000, expMs - startMs);
  const pct = expired ? 0 : Math.max(2, Math.min(100, Math.round((remMs / totalSpan) * 100)));
  const renewUrl = productId ? `/product.html?id=${productId}` : '/products.html';

  return `
    <div class="wx-key-timer-box ${expired ? 'is-expired' : 'is-active'}"
         data-wx-key-timer="1"
         data-wx-key-start="${escapeHtml(startIso || new Date().toISOString())}"
         data-wx-key-expires="${escapeHtml(expiresIso)}"
         data-wx-expired-handled="${expired ? '1' : '0'}">
      <div class="wx-key-timer-top">
        <span class="wx-key-timer-lbl" data-wx-timer-lbl>${expired ? 'KEY EXPIRED' : 'LIVE TIME REMAINING'}</span>
        <span class="wx-key-timer-val" data-wx-timer-val>${expired ? 'EXPIRED' : formatRemainingDuration(remMs)}</span>
      </div>
      <div class="wx-key-timer-track">
        <div class="wx-key-timer-fill" data-wx-timer-fill style="width: ${pct}%;"></div>
      </div>
      <div class="wx-key-timer-meta">
        <span>Created: ${new Date(startMs).toLocaleString()}</span>
        <span>${expired ? `Expired: ${new Date(expMs).toLocaleString()}` : `Expires: ${new Date(expMs).toLocaleString()}`}</span>
      </div>
      <div class="wx-key-expired-notice" data-wx-expired-notice style="display:${expired ? 'flex' : 'none'};">
        <span>This key duration has ended (Expire Key).</span>
        <a href="${renewUrl}" class="btn btn-outline btn-xs" style="border-color:rgba(244,63,94,0.45); color:#fb7185; padding:2px 8px; font-size:0.7rem;">Buy Again</a>
      </div>
    </div>
  `;
}

function startLiveKeyTimers(onExpireCallback) {
  if (window._wxKeyTimerInterval) {
    clearInterval(window._wxKeyTimerInterval);
    window._wxKeyTimerInterval = null;
  }

  const tick = () => {
    const boxes = document.querySelectorAll('[data-wx-key-timer="1"]');
    if (!boxes.length) return;
    const now = Date.now();
    boxes.forEach((box) => {
      const expStr = box.getAttribute('data-wx-key-expires');
      if (!expStr) return;
      const expMs = new Date(expStr).getTime();
      const startMs = new Date(box.getAttribute('data-wx-key-start') || expStr).getTime();
      const remMs = expMs - now;
      const lblEl = box.querySelector('[data-wx-timer-lbl]');
      const valEl = box.querySelector('[data-wx-timer-val]');
      const fillEl = box.querySelector('[data-wx-timer-fill]');
      const noticeEl = box.querySelector('[data-wx-expired-notice]');

      if (remMs <= 0) {
        box.classList.remove('is-active');
        box.classList.add('is-expired');
        if (lblEl) lblEl.textContent = 'KEY EXPIRED';
        if (valEl) valEl.textContent = 'EXPIRED';
        if (fillEl) fillEl.style.width = '0%';
        if (noticeEl) noticeEl.style.display = 'flex';
        const card = box.closest('[data-wx-key-card]');
        if (card) {
          card.classList.add('wx-key-card-expired');
          card.setAttribute('data-wx-key-status', 'expired');
          const statusBadge = card.querySelector('[data-wx-card-status-badge]');
          if (statusBadge) {
            statusBadge.className = 'badge badge-danger';
            statusBadge.textContent = 'EXPIRED KEY';
          }
        }
        if (box.getAttribute('data-wx-expired-handled') !== '1') {
          box.setAttribute('data-wx-expired-handled', '1');
          if (typeof onExpireCallback === 'function') onExpireCallback(box);
        }
      } else {
        const totalSpan = Math.max(1000, expMs - startMs);
        const pct = Math.max(2, Math.min(100, Math.round((remMs / totalSpan) * 100)));
        box.classList.add('is-active');
        box.classList.remove('is-expired');
        if (lblEl) lblEl.textContent = 'LIVE TIME REMAINING';
        if (valEl) valEl.textContent = formatRemainingDuration(remMs);
        if (fillEl) fillEl.style.width = `${pct}%`;
        if (noticeEl) noticeEl.style.display = 'none';
      }
    });
  };

  tick();
  window._wxKeyTimerInterval = setInterval(tick, 1000);
}

window.computeClientKeyExpiryIso = computeClientKeyExpiryIso;
window.formatRemainingDuration = formatRemainingDuration;
window.buildKeyTimerBoxHtml = buildKeyTimerBoxHtml;
window.startLiveKeyTimers = startLiveKeyTimers;

/* ==============================================================
   CONTINUE WITH GOOGLE (GOOGLE IDENTITY SERVICES)
   ============================================================== */
let _googleGisScriptPromise = null;
function loadGoogleGisScript() {
  if (window.google && window.google.accounts && window.google.accounts.id) {
    return Promise.resolve(window.google);
  }
  if (_googleGisScriptPromise) return _googleGisScriptPromise;
  _googleGisScriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-wx-gis="1"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(window.google));
      existing.addEventListener('error', () => reject(new Error('Google script failed to load')));
      return;
    }
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.defer = true;
    s.setAttribute('data-wx-gis', '1');
    s.onload = () => resolve(window.google);
    s.onerror = () => {
      _googleGisScriptPromise = null;
      reject(new Error('Google Sign-In script unreachable'));
    };
    document.head.appendChild(s);
  });
  return _googleGisScriptPromise;
}

function setupGoogleAuth(containerId, options = {}) {
  const container = document.getElementById(containerId);
  if (!container) return;

  window._wxGoogleAuthRegistry = window._wxGoogleAuthRegistry || {};
  window._wxGoogleAuthRegistry[containerId] = options;

  const googleSvg = `
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" style="flex-shrink:0;">
      <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"/>
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"/>
      <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"/>
      <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"/>
    </svg>
  `;

  const enabled = Boolean(Store.googleAuth && Store.googleAuth.enabled && Store.googleAuth.clientId);
  const currentRenderedClientId = container.getAttribute('data-google-cid') || '';
  if (enabled && currentRenderedClientId === Store.googleAuth.clientId && container.getAttribute('data-google-ready') === '1') {
    return;
  }

  const showDivider = !options.hideDivider;
  const isAnimated = Boolean(options.animated);
  if (isAnimated && !document.getElementById('wx-google-auth-styles')) {
    const st = document.createElement('style');
    st.id = 'wx-google-auth-styles';
    st.textContent = `
      @keyframes wxGoogleGlow {
        0% { background-position: 0% 50%; }
        50% { background-position: 100% 50%; }
        100% { background-position: 0% 50%; }
      }
      .wx-google-animated-shell {
        display: flex;
        justify-content: center;
        padding: 2px;
        border-radius: 8px;
        background: linear-gradient(120deg, #4285F4, #34A853, #FBBC05, #EA4335, #4285F4);
        background-size: 240% 240%;
        animation: wxGoogleGlow 6s ease infinite;
        box-shadow: 0 6px 20px rgba(2, 6, 23, 0.35);
        transition: transform 0.2s ease, box-shadow 0.2s ease;
      }
      .wx-google-animated-shell:hover {
        transform: translateY(-1px);
        box-shadow: 0 10px 26px rgba(66, 133, 244, 0.28);
      }
      .wx-google-animated-inner {
        width: 100%;
        border-radius: 6px;
        background: #ffffff;
        padding: 2px;
        display: flex;
        justify-content: center;
        align-items: center;
        overflow: hidden;
      }
    `;
    document.head.appendChild(st);
  }

  const buttonMarkup = `
    <div id="${containerId}-gis-target" style="display:${enabled ? 'flex' : 'none'}; justify-content:center; align-items:center; width:100%; min-height:40px;"></div>
    <button type="button" id="${containerId}-fallback-btn" class="btn" style="display:${enabled ? 'none' : 'flex'}; align-items:center; justify-content:center; gap:10px; width:100%; height:40px; min-height:40px; padding:0 16px; border:1px solid #dadce0; border-radius:4px; background:#ffffff; color:#3c4043; font-family:'Roboto','Inter',Arial,sans-serif; font-size:14px; font-weight:500; letter-spacing:0.25px; cursor:pointer;">
      ${googleSvg}
      <span>Continue with Google</span>
    </button>
  `;

  container.innerHTML = `
    ${showDivider ? `
    <div style="display:flex; align-items:center; gap:0.75rem; margin:1.15rem 0 0.95rem;">
      <div style="flex:1; height:1px; background:var(--bg-card-border);"></div>
      <span style="font-size:0.72rem; font-weight:700; color:var(--text-dim); letter-spacing:0.08em; text-transform:uppercase;">OR</span>
      <div style="flex:1; height:1px; background:var(--bg-card-border);"></div>
    </div>` : ''}
    ${isAnimated ? `
      <div class="wx-google-animated-shell">
        <div class="wx-google-animated-inner">
          ${buttonMarkup}
        </div>
      </div>
    ` : buttonMarkup}
  `;

  const fallbackBtn = document.getElementById(`${containerId}-fallback-btn`);
  if (!enabled) {
    container.removeAttribute('data-google-cid');
    container.removeAttribute('data-google-ready');
    if (fallbackBtn) {
      fallbackBtn.onclick = () => {
        if (options.requireConsentCheckboxId) {
          const cb = document.getElementById(options.requireConsentCheckboxId);
          if (cb && !cb.checked) {
            showToast('Please read and agree to the Privacy & Policy first.', 'warning');
            cb.focus();
            return;
          }
        }
        showToast('Continue with Google is not configured yet. Ask Admin to set Google Client ID in Settings.', 'warning');
      };
    }
    return;
  }

  container.setAttribute('data-google-cid', Store.googleAuth.clientId);
  const targetEl = document.getElementById(`${containerId}-gis-target`);

  loadGoogleGisScript()
    .then((g) => {
      if (!g?.accounts?.id || !targetEl) return;
      g.accounts.id.initialize({
        client_id: Store.googleAuth.clientId,
        callback: async (response) => {
          if (!response?.credential) return;
          if (options.requireConsentCheckboxId) {
            const cb = document.getElementById(options.requireConsentCheckboxId);
            if (cb && !cb.checked) {
              showToast('Please read and agree to the Privacy & Policy first.', 'warning');
              cb.focus();
              return;
            }
          }
          showToast('Verifying Google account...', 'info');
          try {
            const refInput = typeof options.getReferralCode === 'function' ? options.getReferralCode() : '';
            const res = await fetch('/api/auth/google', {
              method: 'POST',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                credential: response.credential,
                referral_code: refInput || undefined
              })
            });
            const data = await res.json();
            if (!res.ok || !data.success) {
              showToast(data.message || 'Google Sign-In failed.', 'error');
              return;
            }
            if (data.token) localStorage.setItem('wx_token', data.token);
            if (data.user) Store.user = data.user;
            showToast(data.message || 'Signed in with Google!', 'success');
            const urlParams = new URLSearchParams(window.location.search);
            const redirect = urlParams.get('redirect') || '/dashboard.html';
            setTimeout(() => { window.location.href = redirect; }, 450);
          } catch (err) {
            showToast('Network error signing in with Google.', 'error');
          }
        }
      });

      targetEl.innerHTML = '';
      const measured = Math.floor(targetEl.clientWidth || targetEl.parentElement?.clientWidth || 340);
      const widthPx = Math.min(360, Math.max(240, measured));
      g.accounts.id.renderButton(targetEl, {
        type: 'standard',
        theme: 'outline',
        size: 'large',
        text: 'continue_with',
        shape: 'rectangular',
        logo_alignment: 'center',
        width: widthPx
      });
      container.setAttribute('data-google-ready', '1');
    })
    .catch(() => {
      if (targetEl) targetEl.style.display = 'none';
      if (fallbackBtn) {
        fallbackBtn.style.display = 'flex';
        fallbackBtn.onclick = () => showToast('Could not load Google Sign-In script. Disable ad-blocker or refresh.', 'warning');
      }
    });
}
window.setupGoogleAuth = setupGoogleAuth;

/* ==============================================================
   ADMIN-CONTROLLED STOREFRONT ANNOUNCEMENT POPUP MODAL
   ============================================================== */
function maybeShowAnnouncementPopup(cfg) {
  const path = (window.location.pathname || '/').toLowerCase();
  if (path.includes('admin') || path.includes('/white') || path.includes('login') || path.includes('register')) {
    return;
  }

  const existing = document.getElementById('wx-announcement-popup-modal');
  if (!cfg || !cfg.enabled || (!cfg.title && !cfg.message)) {
    if (existing) existing.remove();
    return;
  }

  const dismissKey = `${cfg.title || ''}|${cfg.message || ''}|${cfg.btn_url || ''}`;
  try {
    if (sessionStorage.getItem('wx_ann_dismissed') === dismissKey) return;
  } catch (e) { }

  // Wait until Cloudflare Entry Gate closes so popups never overlap
  if (document.getElementById('wx-cf-entry-gate')) {
    if (!window._wxAnnWaitTimer) {
      window._wxAnnWaitTimer = setInterval(() => {
        if (!document.getElementById('wx-cf-entry-gate')) {
          clearInterval(window._wxAnnWaitTimer);
          window._wxAnnWaitTimer = null;
          maybeShowAnnouncementPopup(Store.announcementPopup);
        }
      }, 250);
    }
    return;
  }

  if (existing) return;

  const modal = document.createElement('div');
  modal.id = 'wx-announcement-popup-modal';
  modal.className = 'wx-modal-backdrop show';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.style.zIndex = '99990';

  const safeMsgHtml = escapeHtml(cfg.message || '').replace(/\n/g, '<br>');
  const hasCta = Boolean(cfg.btn_text && cfg.btn_url);

  modal.innerHTML = `
    <div class="wx-modal-box" style="max-width: 450px; width: 92%; border: 1px solid rgba(56,189,248,0.35); box-shadow: 0 24px 64px rgba(2,6,23,0.75), 0 0 36px rgba(244,63,94,0.22); overflow: hidden; padding: 0;">
      <div style="height: 3px; background: linear-gradient(90deg, #00f0ff, #f43f5e, #8b5cf6);"></div>
      <div style="padding: 1.35rem 1.4rem;">
        <div style="display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; margin-bottom: 0.85rem;">
          <div style="display: flex; align-items: center; gap: 0.55rem;">
            <img src="/assets/images/white-x-logo.png" alt="White X" style="width: 26px; height: 26px; border-radius: 7px; object-fit: cover;">
            <span class="badge badge-undetected" style="font-size: 0.68rem; font-weight: 800; letter-spacing: 0.06em;">${escapeHtml(cfg.badge || 'ANNOUNCEMENT')}</span>
          </div>
          <button type="button" id="wx-ann-close-x" class="wx-modal-close" aria-label="Close announcement">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
        ${cfg.title ? `<h3 style="margin: 0 0 0.55rem; font-size: 1.2rem; font-weight: 800; color: var(--text-main);">${escapeHtml(cfg.title)}</h3>` : ''}
        ${safeMsgHtml ? `<p style="margin: 0 0 1.2rem; font-size: 0.88rem; line-height: 1.58; color: var(--text-muted);">${safeMsgHtml}</p>` : ''}
        <div style="display: flex; align-items: center; justify-content: flex-end; gap: 0.6rem; flex-wrap: wrap;">
          ${hasCta ? `<a href="${escapeHtml(cfg.btn_url)}" target="_blank" rel="noopener noreferrer" class="btn btn-outline btn-sm" style="border-color: rgba(56,189,248,0.45); color: #38bdf8;">${escapeHtml(cfg.btn_text)}</a>` : ''}
          <button type="button" id="wx-ann-ok-btn" class="btn btn-primary btn-sm btn-glow">Got It</button>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(modal);

  const closePopup = () => {
    try { sessionStorage.setItem('wx_ann_dismissed', dismissKey); } catch (e) { }
    modal.remove();
  };

  document.getElementById('wx-ann-close-x')?.addEventListener('click', closePopup);
  document.getElementById('wx-ann-ok-btn')?.addEventListener('click', closePopup);
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closePopup();
  });
}
window.maybeShowAnnouncementPopup = maybeShowAnnouncementPopup;



