    // Console Security Tamper Warning
    try {
      console.log('%c STOP! ADMIN COMMAND CENTER ', 'color: #ff0055; font-size: 26px; font-weight: 900; text-shadow: 0 0 10px rgba(255,0,85,0.7);');
      console.log('%c RESTRICTED ADMINISTRATIVE ZONE. All sessions, actions, and client IPs are recorded and monitored. Automated credential stuffing and malicious scripts are automatically locked out.', 'color: #38bdf8; font-size: 13px; font-weight: bold;');
    } catch (e) { }

    // Inactivity Session Tracker (30-minute auto-logout)
    let adminInactivityTimer = null;
    const ADMIN_INACTIVITY_LIMIT_MS = 30 * 60 * 1000;

    function resetAdminInactivity() {
      if (!document.body.classList.contains('admin-authenticated')) return;
      if (adminInactivityTimer) clearTimeout(adminInactivityTimer);
      adminInactivityTimer = setTimeout(() => {
        handleAdminSessionTimeout();
      }, ADMIN_INACTIVITY_LIMIT_MS);
    }

    function startAdminInactivityTracker() {
      ['mousemove', 'keydown', 'click', 'scroll', 'touchstart'].forEach(evt => {
        window.addEventListener(evt, resetAdminInactivity, { passive: true });
      });
      resetAdminInactivity();
    }

    async function handleAdminSessionTimeout() {
      localStorage.removeItem('admin_token');
      document.body.classList.remove('admin-authenticated');
      document.getElementById('admin-login-overlay').style.display = 'flex';
      showToast('Admin session expired due to 30 minutes of inactivity. Please log in again.', 'warning');
      try {
        await fetch('/api/admin/logout', { method: 'POST', credentials: 'include' });
      } catch (err) { }
    }

    // Bulletproof fetch wrapper: passes credentials, Authorization Bearer, and handles session expiry
    const _originalFetch = window.fetch;
    window.fetch = async function (input, init) {
      init = init || {};
      init.credentials = init.credentials || 'include';
      const token = localStorage.getItem('admin_token');
      const urlStr = typeof input === 'string' ? input : (input && input.url ? input.url : '');

      if (token && urlStr.includes('/api/admin/')) {
        init.headers = init.headers || {};
        if (init.headers instanceof Headers) {
          if (!init.headers.has('Authorization')) init.headers.set('Authorization', 'Bearer ' + token);
        } else if (Array.isArray(init.headers)) {
          init.headers.push(['Authorization', 'Bearer ' + token]);
        } else {
          if (!init.headers['Authorization'] && !init.headers['authorization']) {
            init.headers['Authorization'] = 'Bearer ' + token;
          }
        }
      }

      const response = await _originalFetch.call(this, input, init);

      // Auto-intercept 401 Unauthorized on protected admin APIs (except initial /me or /login)
      if (response.status === 401 && urlStr.includes('/api/admin/') && !urlStr.includes('/login') && !urlStr.includes('/me')) {
        document.body.classList.remove('admin-authenticated');
        document.getElementById('admin-login-overlay').style.display = 'flex';
        localStorage.removeItem('admin_token');
        showToast('Admin session unauthorized or expired. Please re-authenticate.', 'error');
      }

      return response;
    };

    let globalProducts = [];
    let globalPlans = [];
    let adminFailedAttempts = 0;
    let adminLockoutTimer = null;
    let cloakEasterClicks = 0;
    let cloakEasterTimer = null;
    let cloakTriggersInitialized = false;

    // --- STEALTH GATE & CLOAK CONTROLLER ---
    function openCloakPromptModal() {
      const modal = document.getElementById('cloak-prompt-modal');
      const errEl = document.getElementById('cloak-prompt-error');
      const input = document.getElementById('cloak-prompt-key');
      if (modal) {
        modal.style.display = 'flex';
        if (errEl) errEl.style.display = 'none';
        if (input) {
          input.value = '';
          input.focus();
        }
      }
    }
    window.openCloakPromptModal = openCloakPromptModal;

    function closeCloakPromptModal() {
      const modal = document.getElementById('cloak-prompt-modal');
      if (modal) modal.style.display = 'none';
    }
    window.closeCloakPromptModal = closeCloakPromptModal;

    function liftCloak() {
      const cloak = document.getElementById('admin-404-screen');
      if (cloak) cloak.classList.add('hidden');
      document.title = 'Admin Command Center — White X Store';
    }

    function enableCloak() {
      const cloak = document.getElementById('admin-404-screen');
      if (cloak) cloak.classList.remove('hidden');
      document.title = '404 Not Found — White X Store';
      const loginOverlay = document.getElementById('admin-login-overlay');
      if (loginOverlay) loginOverlay.style.display = 'none';
    }

    function initCloakTriggers() {
      if (cloakTriggersInitialized) return;
      cloakTriggersInitialized = true;

      // 1. Five quick clicks/taps on the 404 code or card (ignoring links/buttons)
      const trigger = document.querySelector('#admin-404-screen .cloak-404-card') || document.getElementById('cloak-easter-trigger');
      if (trigger) {
        trigger.addEventListener('click', (e) => {
          if (e.target && e.target.closest('a, button')) return;
          cloakEasterClicks++;
          if (cloakEasterTimer) clearTimeout(cloakEasterTimer);
          cloakEasterTimer = setTimeout(() => { cloakEasterClicks = 0; }, 4000);
          if (cloakEasterClicks >= 5) {
            cloakEasterClicks = 0;
            openCloakPromptModal();
          }
        });
      }

      // 2. Secret keyboard shortcuts: Ctrl+Shift+A or Alt+X
      window.addEventListener('keydown', (e) => {
        if ((e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'a') || (e.altKey && e.key.toLowerCase() === 'x')) {
          e.preventDefault();
          openCloakPromptModal();
        }
      });

      // 3. Form submit to verify gate key
      const form = document.getElementById('cloak-prompt-form');
      if (form) {
        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const input = document.getElementById('cloak-prompt-key');
          const btn = document.getElementById('btn-cloak-prompt-submit');
          const errEl = document.getElementById('cloak-prompt-error');
          const submittedKey = input ? input.value.trim() : '';

          if (!submittedKey) return;

          btn.disabled = true;
          btn.textContent = 'Verifying Gate...';
          if (errEl) errEl.style.display = 'none';

          try {
            const res = await fetch('/api/admin/verify-gate', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ key: submittedKey })
            });

            const data = await res.json();
            if (!res.ok || !data.authorized) {
              btn.disabled = false;
              btn.textContent = 'Unlock Terminal ';
              if (errEl) {
                errEl.textContent = data.message || 'Access Denied. Invalid Passkey.';
                errEl.style.display = 'block';
              }
              return;
            }

            // Success: save gate authorization
            sessionStorage.setItem('wx_admin_gate_unlocked', 'true');
            closeCloakPromptModal();
            liftCloak();
            document.getElementById('admin-login-overlay').style.display = 'flex';
            showToast('Security gateway unlocked!', 'success');

          } catch (err) {
            btn.disabled = false;
            btn.textContent = 'Unlock Terminal ';
            if (errEl) {
              errEl.textContent = 'Verification error. Please retry.';
              errEl.style.display = 'block';
            }
          }
        });
      }
    }

    async function evaluateAdminCloak() {
      const urlParams = new URLSearchParams(window.location.search);
      const urlKey = urlParams.get('key') || urlParams.get('secret') || urlParams.get('pass');
      const gateUnlocked = sessionStorage.getItem('wx_admin_gate_unlocked') === 'true';

      // If active valid session in cookies / Authorization Bearer
      try {
        const meRes = await fetch('/api/admin/me', { credentials: 'include' });
        const meData = await meRes.json();
        if (meRes.ok && meData.authenticated && meData.admin) {
          liftCloak();
          return { authorized: true, meData };
        }
      } catch (e) { }

      // If URL has secret key, verify via API
      if (urlKey) {
        try {
          const vRes = await fetch('/api/admin/verify-gate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ key: urlKey })
          });
          const vData = await vRes.json();
          if (vRes.ok && vData.authorized) {
            sessionStorage.setItem('wx_admin_gate_unlocked', 'true');
            // Clean URL so key is not displayed in address bar
            const cleanUrl = window.location.pathname + (window.location.hash || '');
            window.history.replaceState({}, document.title, cleanUrl);
            liftCloak();
            return true;
          }
        } catch (e) { }
      }

      // If previously unlocked in this session
      if (gateUnlocked) {
        liftCloak();
        return true;
      }

      // Default: KEEP CLOAK LOCKED
      enableCloak();
      return false;
    }

    initCloakTriggers();

    document.addEventListener('DOMContentLoaded', async () => {
      initCloakTriggers();
      const isAuthorized = await evaluateAdminCloak();
      initAdminAuth(isAuthorized);
      initTabNavigation();
      initProductImagePreview();
    });

    function setLockoutNotice(message, isLocked = false) {
      const notice = document.getElementById('admin-lockout-notice');
      if (!notice) return;
      if (!message) {
        notice.style.display = 'none';
        notice.textContent = '';
        return;
      }
      notice.innerHTML = message;
      notice.style.display = 'block';
      if (isLocked) {
        notice.style.borderColor = '#ef4444';
        notice.style.color = '#fca5a5';
      }
    }

    function startClientLockout(seconds) {
      const btn = document.getElementById('btn-admin-login-submit');
      const userInput = document.getElementById('admin-user');
      const passInput = document.getElementById('admin-pass');

      if (adminLockoutTimer) clearInterval(adminLockoutTimer);
      let remaining = seconds;

      btn.disabled = true;
      userInput.disabled = true;
      passInput.disabled = true;

      const updateLockoutUI = () => {
        setLockoutNotice(`<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;flex-shrink:0;"><rect x='3' y='11' width='18' height='11' rx='2' ry='2'/><path d='M7 11V7a5 5 0 0 1 10 0v4'/></svg> <strong>Security Lockout:</strong> Too many failed attempts. Login is disabled for <strong>${remaining}s</strong> to protect the system.`, true);
        btn.textContent = `Locked (${remaining}s)`;
      };

      updateLockoutUI();
      adminLockoutTimer = setInterval(() => {
        remaining -= 1;
        if (remaining <= 0) {
          clearInterval(adminLockoutTimer);
          adminLockoutTimer = null;
          btn.disabled = false;
          userInput.disabled = false;
          passInput.disabled = false;
          btn.textContent = 'Access Admin Console ';
          setLockoutNotice('');
        } else {
          updateLockoutUI();
        }
      }, 1000);
    }

    async function initAdminAuth(authResult = false) {
      const gateAlreadyUnlocked = typeof authResult === 'object' ? authResult.authorized : Boolean(authResult);
      let data = typeof authResult === 'object' ? authResult.meData : null;

      try {
        if (!data) {
          const res = await fetch('/api/admin/me', { credentials: 'include' });
          data = await res.json();
        }

        if (data && data.authenticated && data.admin) {
          liftCloak();
          document.body.classList.add('admin-authenticated');
          document.getElementById('admin-login-overlay').style.display = 'none';
          document.getElementById('admin-name-display').textContent = data.admin.username;
          startAdminInactivityTracker();
          loadDashboardData();
          loadAdminSettings();
        } else {
          document.body.classList.remove('admin-authenticated');
          localStorage.removeItem('admin_token');
          if (gateAlreadyUnlocked || sessionStorage.getItem('wx_admin_gate_unlocked') === 'true') {
            liftCloak();
            document.getElementById('admin-login-overlay').style.display = 'flex';
          } else {
            enableCloak();
          }
        }
      } catch (err) {
        document.body.classList.remove('admin-authenticated');
        localStorage.removeItem('admin_token');
        if (gateAlreadyUnlocked || sessionStorage.getItem('wx_admin_gate_unlocked') === 'true') {
          liftCloak();
          document.getElementById('admin-login-overlay').style.display = 'flex';
        } else {
          enableCloak();
        }
      }

      setupCaptcha('admin-captcha-slot');

      document.getElementById('admin-login-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (adminLockoutTimer) return;

        if (!Store.isCaptchaPassed) {
          showToast('Please complete the White X Security verification.', 'warning');
          return;
        }

        const username = document.getElementById('admin-user').value.trim();
        const password = document.getElementById('admin-pass').value;
        const btn = document.getElementById('btn-admin-login-submit');

        btn.disabled = true;
        btn.textContent = 'Verifying...';

        try {
          const res = await fetch('/api/admin/login', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password })
          });

          const data = await res.json();

          if (res.status === 429) {
            const waitSec = data.retry_after_seconds || 60;
            startClientLockout(waitSec);
            showToast(data.message || 'Security lockout active. Please wait.', 'error');
            return;
          }

          if (!res.ok || !data.success) {
            adminFailedAttempts += 1;
            if (adminFailedAttempts >= 5) {
              startClientLockout(60);
              showToast('5 consecutive failed attempts. Locked for 60 seconds.', 'error');
              return;
            }
            const remainingAttempts = 5 - adminFailedAttempts;
            showToast(data.message || `Invalid admin credentials. (${remainingAttempts} attempts remaining before lockout)`, 'error');
            btn.disabled = false;
            btn.textContent = 'Access Admin Console ';
            return;
          }

          adminFailedAttempts = 0;
          setLockoutNotice('');

          if (data.token) {
            localStorage.setItem('admin_token', data.token);
          }

          showToast('Welcome, Administrator!', 'success');
          liftCloak();
          document.body.classList.add('admin-authenticated');
          document.getElementById('admin-login-overlay').style.display = 'none';
          document.getElementById('admin-name-display').textContent = data.admin.username;
          startAdminInactivityTracker();
          loadDashboardData();

        } catch (err) {
          showToast('Server connection failed.', 'error');
          btn.disabled = false;
          btn.textContent = 'Access Admin Console ';
        }
      });
    }

    async function handleAdminLogout() {
      sessionStorage.removeItem('wx_admin_gate_unlocked');
      localStorage.removeItem('admin_token');
      document.body.classList.remove('admin-authenticated');
      try {
        await fetch('/api/admin/logout', { method: 'POST', credentials: 'include' });
      } catch (e) { }
      enableCloak();
      window.location.href = '/index.html';
    }

    function triggerAdminTabLoader(tabId) {
      if (tabId === 'tab-dashboard') loadDashboardData();
      else if (tabId === 'tab-orders') loadAdminOrders();
      else if (tabId === 'tab-wallets') loadAdminWallets();
      else if (tabId === 'tab-payment-methods') loadAdminPaymentMethods();
      else if (tabId === 'tab-products') loadAdminProducts();
      else if (tabId === 'tab-plans') loadAdminPlans();
      else if (tabId === 'tab-keys') loadAdminKeys();
      else if (tabId === 'tab-supplier-apis') { loadAdminSupplierApis(); loadAdminSupplierMappings(); loadSvmDropdowns(); }
      else if (tabId === 'tab-supplier-settings') loadSupplierSettings();
      else if (tabId === 'tab-product-mappings') loadProductMappings();
      else if (tabId === 'tab-deliveries') loadDeliveries();
      else if (tabId === 'tab-hwid-reset') loadHwidLogs();
      else if (tabId === 'tab-users') loadAdminUsers();
      else if (tabId === 'tab-reseller-prices') loadAdminResellerPrices();
      else if (tabId === 'tab-reseller-api') loadAdminResellerApi();
      else if (tabId === 'tab-settings') loadAdminSettings();
      else if (tabId === 'tab-admin-account') loadAdminAccountDetails();
      else if (tabId === 'tab-social-links') loadAdminSocialLinks();
      else if (tabId === 'tab-redeem-codes') loadAdminRedeemCodes();
      else if (tabId === 'tab-referrals') loadAdminReferrals();
      else if (tabId === 'tab-resets') loadAdminResets();
      else if (tabId === 'tab-download-links') loadAdminDownloadLinks();
      else if (tabId === 'tab-hero-banners') loadHeroBannersAdmin();
    }
    window.triggerAdminTabLoader = triggerAdminTabLoader;

    function initTabNavigation() {
      const buttons = document.querySelectorAll('#admin-nav-tabs button');
      buttons.forEach(btn => {
        btn.addEventListener('click', () => {
          buttons.forEach(b => b.classList.remove('active'));
          btn.classList.add('active');

          const tabId = btn.getAttribute('data-tab');
          document.querySelectorAll('.admin-tab-content').forEach(c => c.classList.remove('active'));
          const targetContent = document.getElementById(tabId);
          if (targetContent) targetContent.classList.add('active');

          // Sync mobile drawer & bottom dock indicators
          if (typeof syncMobileTabIndicators === 'function') syncMobileTabIndicators(tabId);
          if (typeof closeAdminMobileDrawer === 'function') closeAdminMobileDrawer();

          // Trigger tab-specific loader
          triggerAdminTabLoader(tabId);
        });
      });

      // Filter events with optional chaining
      document.getElementById('orders-filter-status')?.addEventListener('change', loadAdminOrders);
      document.getElementById('orders-search-input')?.addEventListener('input', loadAdminOrders);
      document.getElementById('wallets-filter-status')?.addEventListener('change', loadAdminWallets);
      document.getElementById('keys-filter-product')?.addEventListener('change', loadAdminKeys);
      document.getElementById('keys-filter-status')?.addEventListener('change', loadAdminKeys);
      document.getElementById('keys-search-input')?.addEventListener('input', loadAdminKeys);
      document.getElementById('users-filter-type')?.addEventListener('change', loadAdminUsers);
      document.getElementById('users-search-input')?.addEventListener('input', loadAdminUsers);
      document.getElementById('adm-ref-search-input')?.addEventListener('input', filterAdminReferrals);

      // Forms with optional chaining
      document.getElementById('form-add-product')?.addEventListener('submit', handleAddProductSubmit);
      document.getElementById('form-add-plan')?.addEventListener('submit', handleAddPlanSubmit);
      document.getElementById('form-edit-plan')?.addEventListener('submit', handleEditPlanSubmit);
      document.getElementById('form-add-keys')?.addEventListener('submit', handleAddKeysSubmit);
      document.getElementById('form-payment-method')?.addEventListener('submit', handlePaymentMethodSubmit);
      document.getElementById('form-supplier-api')?.addEventListener('submit', handleSupplierApiSubmit);
      document.getElementById('form-sv-mapping')?.addEventListener('submit', handleSvmMappingSubmit);
      document.getElementById('form-modal-sv-mapping')?.addEventListener('submit', handleModalSvmMappingSubmit);
      document.getElementById('form-approve-order')?.addEventListener('submit', handleApproveOrderSubmit);
      document.getElementById('form-reject-order')?.addEventListener('submit', handleRejectOrderSubmit);
      document.getElementById('admin-settings-form')?.addEventListener('submit', handleSettingsSubmit);
      document.getElementById('form-adm-referral-settings')?.addEventListener('submit', handleAdminReferralSettingsSubmit);
      document.getElementById('form-admin-change-credentials')?.addEventListener('submit', handleAdminChangeCredentialsSubmit);
      document.getElementById('form-admin-stealth-key')?.addEventListener('submit', handleAdminStealthKeySubmit);
      document.getElementById('form-add-category')?.addEventListener('submit', handleAddCategorySubmit);
      document.getElementById('form-wallet-adjust')?.addEventListener('submit', handleWalletAdjustSubmit);
      document.getElementById('form-add-download-link')?.addEventListener('submit', handleAddDownloadLinkSubmit);
      document.getElementById('form-social-link')?.addEventListener('submit', handleSocialLinkSubmit);
      document.getElementById('form-redeem-code')?.addEventListener('submit', handleRedeemCodeSubmit);

      // Category dropdown - handle "Add New Category" option
      document.getElementById('prod-cat').addEventListener('change', function (e) {
        if (e.target.value === '__ADD_NEW__') {
          // Reset to default and open modal
          e.target.value = '';
          openAddCategoryModal();
        }
        // Clear error when user selects a valid option
        const errorEl = document.getElementById('prod-cat-error');
        const selectEl = document.getElementById('prod-cat');
        if (errorEl) errorEl.style.display = 'none';
        if (selectEl) selectEl.style.borderColor = '';
      });
    }

    /* ==============================================================
       1. DASHBOARD OVERVIEW
       ============================================================== */
    async function loadDashboardData() {
      try {
        const res = await fetch('/api/admin/stats', { credentials: "include" });
        const data = await res.json();

        if (data.success && data.stats) {
          const s = data.stats;
          document.getElementById('kpi-revenue').textContent = `$${s.total_revenue_usd}`;
          document.getElementById('kpi-pending-orders').textContent = s.pending_orders;
          document.getElementById('kpi-pending-wallets').textContent = s.pending_wallets;
          document.getElementById('kpi-users').textContent = s.total_users;
          document.getElementById('kpi-keys').textContent = s.available_keys;
          document.getElementById('kpi-products').textContent = s.active_products;
        }

        // Load small pending lists
        loadDashboardPendingLists();
      } catch (err) {
        console.error('Stats error:', err);
      }
    }

    async function loadDashboardPendingLists() {
      // Pending orders
      try {
        const oRes = await fetch('/api/admin/orders?status=pending', { credentials: "include" });
        const oData = await oRes.json();
        const oList = document.getElementById('dash-pending-orders-list');
        if (oData.orders && oData.orders.length > 0) {
          oList.innerHTML = oData.orders.slice(0, 5).map(o => `
            <div style="display: flex; justify-content: space-between; align-items: center; padding: 0.65rem 0; border-bottom: 1px solid var(--bg-card-border);">
              <div>
                <strong>#${escapeHtml(o.order_code)}</strong> (${escapeHtml(o.user_name)})
                <div style="font-size: 0.78rem; color: var(--text-dim);">${escapeHtml(o.product_name)} - ${escapeHtml(o.plan_name)}</div>
              </div>
              <button class="btn btn-primary btn-sm" onclick="promptApproveOrder(${o.id}, '${escapeHtml(o.order_code)}', '${escapeHtml(o.product_name)}')">Approve</button>
            </div>
          `).join('');
        } else {
          oList.innerHTML = `<p style="color:var(--text-dim)">No pending orders currently.</p>`;
        }
      } catch (e) { }

      // Pending wallets
      try {
        const wRes = await fetch('/api/admin/wallets?status=pending', { credentials: "include" });
        const wData = await wRes.json();
        const wList = document.getElementById('dash-pending-wallets-list');
        if (wData.transactions && wData.transactions.length > 0) {
          wList.innerHTML = wData.transactions.slice(0, 5).map(w => `
            <div style="display: flex; justify-content: space-between; align-items: center; padding: 0.65rem 0; border-bottom: 1px solid var(--bg-card-border);">
              <div>
                <strong>${parseFloat(w.amount).toLocaleString()} ${w.currency}</strong> (${escapeHtml(w.user_name)})
                <div style="font-size: 0.78rem; color: var(--text-dim);">${escapeHtml(w.description || '')}</div>
              </div>
              <button class="btn btn-success btn-sm" onclick="approveWallet(${w.id}, ${w.amount}, '${w.currency}')">Approve</button>
            </div>
          `).join('');
        } else {
          wList.innerHTML = `<p style="color:var(--text-dim)">No pending wallet deposits.</p>`;
        }
      } catch (e) { }
    }

    /* ==============================================================
       2. ORDERS
       ============================================================== */
    async function loadAdminOrders() {
      const status = document.getElementById('orders-filter-status').value;
      const search = document.getElementById('orders-search-input').value.trim();
      const tbody = document.getElementById('admin-orders-tbody');

      try {
        const res = await fetch(`/api/admin/orders?status=${status}&search=${encodeURIComponent(search)}`, { credentials: "include" });
        const data = await res.json();

        if (!data.orders || data.orders.length === 0) {
          tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding: 2rem; color: var(--text-dim);">No orders found.</td></tr>`;
          return;
        }

        tbody.innerHTML = data.orders.map(o => {
          let statusBadge = '<span class="badge badge-warning">Pending</span>';
          if (o.status === 'approved') statusBadge = '<span class="badge badge-undetected">Approved</span>';
          if (o.status === 'rejected') statusBadge = `<span class="badge badge-danger" title="${escapeHtml(o.reject_reason || '')}">Rejected</span>`;

          const keyDisp = o.key_code
            ? `<div class="license-key-pill" style="font-size: 0.75rem;">${escapeHtml(o.key_code)}</div>`
            : `<span style="color: var(--text-dim);">-</span>`;

          let actions = '-';
          if (o.status === 'pending') {
            actions = `
              <div style="display: flex; gap: 0.4rem;">
                <button class="btn btn-success btn-sm" onclick="promptApproveOrder(${o.id}, '${escapeHtml(o.order_code)}', '${escapeHtml(o.product_name)}')">Approve</button>
                <button class="btn btn-danger btn-sm" onclick="promptRejectOrder(${o.id})">Reject</button>
              </div>
            `;
          }

          const durCount = parseInt(o.days, 10) || 1;
          const isHours = (o.duration_type || '').toLowerCase() === 'hours' || (o.duration_type || '').toLowerCase() === 'hour';
          const durLabel = isHours ? `${durCount} Hour${durCount === 1 ? '' : 's'}` : `${durCount} Day${durCount === 1 ? '' : 's'}`;

          return `
            <tr>
              <td><strong>#${escapeHtml(o.order_code)}</strong></td>
              <td>${escapeHtml(o.user_name)}<br><small style="color:var(--text-dim)">${escapeHtml(o.user_email)}</small></td>
              <td>${escapeHtml(o.product_name)}<br><small style="color:var(--primary)">${escapeHtml(o.plan_name)} (${durLabel})</small></td>
              <td>$${parseFloat(o.amount_usd).toFixed(2)}</td>
              <td>${statusBadge}</td>
              <td>${keyDisp}</td>
              <td style="font-size: 0.8rem; color: var(--text-dim);">${new Date(o.created_at).toLocaleDateString()}</td>
              <td>${actions}</td>
            </tr>
          `;
        }).join('');
      } catch (err) {
        tbody.innerHTML = `<tr><td colspan="8" style="color:var(--danger); text-align:center;">Failed to load orders.</td></tr>`;
      }
    }

    function promptApproveOrder(id, code, product) {
      document.getElementById('approve-order-id').value = id;
      document.getElementById('approve-order-desc').textContent = `Order #${code} for ${product}. You can provide a custom license key or leave it empty to draw an available key from the stock.`;
      document.getElementById('approve-manual-key').value = '';
      openModal('modal-approve-order');
    }

    async function handleApproveOrderSubmit(e) {
      e.preventDefault();
      const order_id = parseInt(document.getElementById('approve-order-id').value, 10);
      const manual_key = document.getElementById('approve-manual-key').value.trim();

      try {
        const res = await fetch('/api/admin/approve-order', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ order_id, manual_key })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          showToast(data.message || 'Approval failed.', 'error');
          return;
        }
        showToast('Order approved and key assigned!', 'success');
        closeModal('modal-approve-order');
        loadAdminOrders();
        loadDashboardData();
      } catch (err) {
        showToast('Approval error.', 'error');
      }
    }

    function promptRejectOrder(id) {
      document.getElementById('reject-order-id').value = id;
      document.getElementById('reject-order-reason').value = '';
      openModal('modal-reject-order');
    }

    let isRejectingOrder = false;

    async function handleRejectOrderSubmit(e) {
      e.preventDefault();
      if (isRejectingOrder) return;

      const order_id = parseInt(document.getElementById('reject-order-id').value, 10);
      const reason = document.getElementById('reject-order-reason').value.trim();
      const submitBtn = e.target.querySelector('button[type="submit"]');

      isRejectingOrder = true;
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Processing Rejection...';
      }

      try {
        const res = await fetch('/api/admin/reject-order', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ order_id, reason })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          showToast(data.message || 'Rejection failed.', 'error');
          return;
        }
        showToast(data.message || 'Order rejected and refund credited!', 'info');
        closeModal('modal-reject-order');
        loadAdminOrders();
        loadDashboardData();
      } catch (err) {
        showToast('Rejection error: ' + err.message, 'error');
      } finally {
        isRejectingOrder = false;
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Reject & Refund ';
        }
      }
    }

    /* ==============================================================
       3. WALLETS & TOPUPS
       ============================================================== */
    async function loadAdminWallets() {
      const status = document.getElementById('wallets-filter-status').value;
      const tbody = document.getElementById('admin-wallets-tbody');

      try {
        const res = await fetch(`/api/admin/wallets?status=${status}`, { credentials: "include" });
        const data = await res.json();

        if (!data.transactions || data.transactions.length === 0) {
          tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding: 2rem; color: var(--text-dim);">No wallet deposits found.</td></tr>`;
          return;
        }

        tbody.innerHTML = data.transactions.map(t => {
          let statusBadge = '<span class="badge badge-warning">Pending</span>';
          if (t.status === 'approved') statusBadge = '<span class="badge badge-undetected">Approved</span>';
          if (t.status === 'rejected') statusBadge = `<span class="badge badge-danger" title="${escapeHtml(t.reject_reason || '')}">Rejected</span>`;

          const proof = t.screenshot
            ? `<button class="btn btn-outline btn-sm" onclick="viewProof('${t.screenshot}')">View Proof ↗</button>`
            : '<span style="color:var(--text-dim)">None</span>';

          let actions = '-';
          if (t.status === 'pending') {
            actions = `
              <div style="display: flex; gap: 0.4rem;">
                <button class="btn btn-success btn-sm" onclick="approveWallet(${t.id}, ${t.amount}, '${t.currency}')">Approve</button>
                <button class="btn btn-danger btn-sm" onclick="rejectWallet(${t.id})">Reject</button>
              </div>
            `;
          }

          return `
            <tr>
              <td>#${t.id}</td>
              <td>${escapeHtml(t.user_name)}<br><small style="color:var(--text-dim)">${escapeHtml(t.user_email)}</small></td>
              <td><strong style="color: #fff;">${parseFloat(t.amount).toLocaleString()} ${t.currency}</strong></td>
              <td>${escapeHtml(t.method_name || '')}<br><small style="color:var(--text-dim)">${escapeHtml(t.description || '')}</small></td>
              <td>${proof}</td>
              <td>${statusBadge}</td>
              <td style="font-size: 0.8rem; color: var(--text-dim);">${new Date(t.created_at).toLocaleDateString()}</td>
              <td>${actions}</td>
            </tr>
          `;
        }).join('');
      } catch (err) {
        tbody.innerHTML = `<tr><td colspan="8" style="color:var(--danger); text-align:center;">Failed to load wallet requests.</td></tr>`;
      }
    }

    function viewProof(url) {
      document.getElementById('proof-img-display').src = url;
      openModal('modal-view-proof');
    }

    async function approveWallet(id, amount, currency) {
      let customNpr = prompt(`Approve Deposit #${id} (${amount} ${currency})?\nEnter NPR amount to credit user wallet:`);
      if (customNpr === null) return;

      try {
        const res = await fetch('/api/admin/approve-wallet', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ transaction_id: id, custom_npr_amount: customNpr })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          showToast(data.message || 'Approval failed.', 'error');
          return;
        }
        showToast('Wallet deposit approved!', 'success');
        loadAdminWallets();
        loadDashboardData();
      } catch (err) {
        showToast('Approval error.', 'error');
      }
    }

    async function rejectWallet(id) {
      const reason = prompt('Reason for rejecting this deposit:');
      if (reason === null) return;

      try {
        const res = await fetch('/api/admin/reject-wallet', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ transaction_id: id, reason })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          showToast(data.message || 'Rejection failed.', 'error');
          return;
        }
        showToast('Deposit rejected.', 'info');
        loadAdminWallets();
        loadDashboardData();
      } catch (err) {
        showToast('Rejection error.', 'error');
      }
    }

    /* ==============================================================
       3.5. PAYMENT METHODS & GATEWAYS
       ============================================================== */
    let globalPaymentMethods = [];

    async function loadAdminPaymentMethods() {
      const tbody = document.getElementById('admin-payment-methods-tbody');
      if (!tbody) return;
      try {
        const res = await fetch('/api/admin/payment-methods', { credentials: "include" });
        const data = await res.json();
        globalPaymentMethods = data.methods || [];

        if (globalPaymentMethods.length === 0) {
          tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding: 2rem; color: var(--text-dim);">No payment methods configured.</td></tr>`;
          return;
        }

        tbody.innerHTML = globalPaymentMethods.map(pm => {
          const methodName = pm.method_name || pm.name || 'Unnamed Gateway';
          const identifier = pm.account_id || pm.identifier || '';
          const holder = pm.account_holder || '';
          const currency = pm.currency || 'NPR';
          const qrImg = pm.qr_image || pm.qr_code || null;
          const isVis = pm.checkout_visible !== false;
          const isAct = pm.status ? pm.status === 'active' : (pm.is_active !== false);
          const minAmt = parseFloat(pm.min_amount !== null && pm.min_amount !== undefined ? pm.min_amount : 100);

          let logoOrQr = '-';
          if (pm.logo_url) {
            logoOrQr = `<img src="${escapeHtml(pm.logo_url)}" alt="" style="width: 38px; height: 38px; border-radius: 4px; object-fit: contain; background: #fff; padding: 2px;">`;
          } else if (qrImg) {
            logoOrQr = `<button class="btn btn-outline btn-sm" onclick="viewProof('${escapeHtml(qrImg)}')">QR ↗</button>`;
          }

          return `
            <tr>
              <td>#${pm.id}</td>
              <td>${logoOrQr}</td>
              <td>
                <div style="display: flex; align-items: center; gap: 0.4rem; flex-wrap: wrap;">
                  <strong style="color: #fff;">${escapeHtml(methodName)}</strong>
                  <span class="badge badge-outline" style="font-size: 0.68rem; padding: 1px 6px;">${escapeHtml(currency)}</span>
                </div>
                <div style="font-size: 0.78rem; color: var(--text-dim); font-family: monospace;">${escapeHtml(identifier)}</div>
                ${holder ? `<div style="font-size: 0.72rem; color: var(--text-muted);">${escapeHtml(holder)}</div>` : ''}
              </td>
              <td><code>${escapeHtml(pm.api_key ? (pm.api_key.length > 10 ? pm.api_key.substring(0, 8) + '...' : pm.api_key) : '-')}</code></td>
              <td><strong style="color: var(--primary);">${escapeHtml(currency)} ${minAmt.toLocaleString()}</strong></td>
              <td>${pm.sort_order || 0}</td>
              <td>
                <span class="badge ${isVis ? 'badge-undetected' : 'badge-warning'}">
                  ${isVis ? 'Direct Checkout' : 'Wallet Only'}
                </span>
              </td>
              <td>
                <button class="btn btn-sm ${isAct ? 'btn-success' : 'btn-outline'}" onclick="togglePaymentMethod(${pm.id}, ${isAct})" style="min-width: 75px;">
                  ${isAct ? ' Active' : ' Disabled'}
                </button>
              </td>
              <td>
                <div style="display: flex; gap: 0.4rem;">
                  <button class="btn btn-outline btn-sm" onclick="editPaymentMethod(${pm.id})">Edit</button>
                  <button class="btn btn-outline btn-sm" onclick="deletePaymentMethod(${pm.id})" style="color:var(--danger)">Delete</button>
                </div>
              </td>
            </tr>
          `;
        }).join('');
      } catch (err) {
        tbody.innerHTML = `<tr><td colspan="9" style="color:var(--danger); text-align:center;">Failed to load payment methods.</td></tr>`;
      }
    }

    // Payment Gateway Configuration (mirrors lib/gateways.js)
    const PAYMENT_GATEWAYS = [
      { key: 'esewa', name: 'eSewa (Nepal)', country: 'Nepal', currency: 'NPR' },
      { key: 'khalti', name: 'Khalti (Nepal)', country: 'Nepal', currency: 'NPR' },
      { key: 'bank_transfer_np', name: 'Bank Transfer (Nepal)', country: 'Nepal', currency: 'NPR' },
      { key: 'upi', name: 'UPI / PhonePe / GPay (India)', country: 'India', currency: 'INR' },
      { key: 'crypto', name: 'Crypto / Binance Pay (USDT)', country: 'Global', currency: 'USD' },
    ];

    // Initialize payment method dropdown
    function initPaymentMethodDropdown() {
      const select = document.getElementById('pm-method-select');
      if (!select) return;

      select.innerHTML = '<option value="">-- Choose Gateway --</option>' +
        PAYMENT_GATEWAYS.map(g => `<option value="${g.key}" data-currency="${g.currency}">${g.name} (${g.currency})</option>`).join('') +
        '<option value="__CUSTOM__">Other / Custom Gateway...</option>';
    }

    function onPaymentMethodSelect() {
      const select = document.getElementById('pm-method-select');
      const customWrap = document.getElementById('pm-custom-method-wrap');
      const customMethod = document.getElementById('pm-custom-method');
      const customCurrency = document.getElementById('pm-custom-currency');
      const identifierInput = document.getElementById('pm-identifier');
      const holderInput = document.getElementById('pm-holder');
      const minLabel = document.getElementById('pm-min-label');

      if (!select) return;

      const value = select.value;
      const isCustom = value === '__CUSTOM__';

      if (customWrap) customWrap.style.display = isCustom ? 'block' : 'none';
      if (customMethod) customMethod.required = isCustom;
      if (customCurrency) customCurrency.required = isCustom;

      let curr = 'NPR';
      if (!isCustom && value) {
        const gateway = PAYMENT_GATEWAYS.find(g => g.key === value);
        if (gateway) {
          curr = gateway.currency || 'NPR';
          const placeholders = {
            'esewa': 'eSewa ID (e.g. 98XXXXXXXX)',
            'khalti': 'Khalti Wallet ID/Phone',
            'bank_transfer_np': 'Bank Account Number',
            'upi': 'UPI ID (e.g. merchant@upi)',
            'crypto': 'USDT Wallet Address (TRC20/BEP20)',
          };
          if (identifierInput) identifierInput.placeholder = placeholders[gateway.key] || 'Account ID / Number';

          const holderPlaceholders = {
            'esewa': 'White X Store Official',
            'khalti': 'White X Store Official',
            'bank_transfer_np': 'White X Store Pvt Ltd',
            'upi': 'White X Store India',
            'crypto': 'White X Crypto Pay',
          };
          if (holderInput) holderInput.placeholder = holderPlaceholders[gateway.key] || 'Account Holder Name';
        }
      } else if (isCustom) {
        curr = customCurrency?.value || 'NPR';
        if (identifierInput) identifierInput.placeholder = 'Account ID / Number / Address';
        if (holderInput) holderInput.placeholder = 'Account Holder Name';
      }

      if (minLabel) minLabel.textContent = `Minimum Deposit Amount (${curr})`;
    }

    function getSelectedGatewayKey() {
      const select = document.getElementById('pm-method-select');
      if (!select || select.value === '__CUSTOM__') return null;
      return select.value;
    }

    function getSelectedGatewayName() {
      const key = getSelectedGatewayKey();
      if (!key) {
        const custom = document.getElementById('pm-custom-method');
        return custom?.value?.trim() || '';
      }
      const gateway = PAYMENT_GATEWAYS.find(g => g.key === key);
      return gateway?.name || '';
    }

    function getSelectedGatewayCurrency() {
      const key = getSelectedGatewayKey();
      if (!key) {
        const custom = document.getElementById('pm-custom-currency');
        return custom?.value || 'NPR';
      }
      const gateway = PAYMENT_GATEWAYS.find(g => g.key === key);
      return gateway?.currency || 'NPR';
    }

    function openAddPaymentMethodModal() {
      initPaymentMethodDropdown();
      document.getElementById('pm-modal-title').textContent = '+ Add Payment Gateway';
      document.getElementById('form-payment-method').reset();
      document.getElementById('pm-id').value = '';
      document.getElementById('pm-checkout-visible').checked = true;
      document.getElementById('pm-is-active').checked = true;
      document.getElementById('pm-min').value = '100';
      document.getElementById('pm-sort').value = '0';

      // Reset file previews
      document.getElementById('pm-qr-preview').style.display = 'none';
      document.getElementById('pm-qr-upload-area').style.display = 'block';
      document.getElementById('pm-logo-preview').style.display = 'none';
      document.getElementById('pm-logo-upload-area').style.display = 'block';
      document.getElementById('pm-qr-url-fallback').style.display = 'none';
      document.getElementById('pm-logo-url-fallback').style.display = 'none';
      document.getElementById('pm-qr-use-url').checked = false;
      document.getElementById('pm-logo-use-url').checked = false;
      document.getElementById('pm-qrcode').disabled = true;
      document.getElementById('pm-logo').disabled = true;
      document.getElementById('pm-custom-method-wrap').style.display = 'none';

      // Clear file inputs
      document.getElementById('pm-qr-file').value = '';
      document.getElementById('pm-logo-file').value = '';
      document.getElementById('pm-qrcode').value = '';
      document.getElementById('pm-logo').value = '';

      // Clear description counter
      updateDescriptionCounter();

      onPaymentMethodSelect();
      openModal('modal-payment-method');
    }

    function editPaymentMethod(id) {
      const pm = globalPaymentMethods.find(p => p.id === id);
      if (!pm) return;

      initPaymentMethodDropdown();

      const mName = pm.method_name || pm.name || '';
      document.getElementById('pm-modal-title').textContent = `Edit Gateway: ${mName}`;
      document.getElementById('pm-id').value = pm.id;

      // Find matching gateway key
      const gateway = PAYMENT_GATEWAYS.find(g => g.name === mName || g.key === mName.toLowerCase());

      if (gateway) {
        document.getElementById('pm-method-select').value = gateway.key;
        document.getElementById('pm-custom-method-wrap').style.display = 'none';
      } else {
        // Custom gateway
        document.getElementById('pm-method-select').value = '__CUSTOM__';
        document.getElementById('pm-custom-method-wrap').style.display = 'block';
        document.getElementById('pm-custom-method').value = mName;
        document.getElementById('pm-custom-currency').value = pm.currency || 'NPR';
      }

      document.getElementById('pm-identifier').value = pm.account_id || pm.identifier || '';
      document.getElementById('pm-holder').value = pm.account_holder || '';
      document.getElementById('pm-description').value = pm.description || pm.instructions || '';
      document.getElementById('pm-apikey').value = pm.api_key || '';
      document.getElementById('pm-min').value = pm.min_amount !== undefined && pm.min_amount !== null ? pm.min_amount : 100;
      document.getElementById('pm-sort').value = pm.sort_order || 0;
      document.getElementById('pm-checkout-visible').checked = pm.checkout_visible !== false;
      document.getElementById('pm-is-active').checked = pm.status ? pm.status === 'active' : (pm.is_active !== false);

      // Handle QR image - show preview if exists
      const qrImg = pm.qr_image || pm.qr_code;
      if (qrImg) {
        document.getElementById('pm-qr-preview-img').src = qrImg;
        document.getElementById('pm-qr-preview-name').textContent = 'Current QR Code';
        document.getElementById('pm-qr-preview').style.display = 'flex';
        document.getElementById('pm-qr-upload-area').style.display = 'none';
      } else {
        document.getElementById('pm-qr-preview').style.display = 'none';
        document.getElementById('pm-qr-upload-area').style.display = 'block';
      }

      // Handle Logo image - show preview if exists
      if (pm.logo_url) {
        document.getElementById('pm-logo-preview-img').src = pm.logo_url;
        document.getElementById('pm-logo-preview-name').textContent = 'Current Logo';
        document.getElementById('pm-logo-preview').style.display = 'flex';
        document.getElementById('pm-logo-upload-area').style.display = 'none';
      } else {
        document.getElementById('pm-logo-preview').style.display = 'none';
        document.getElementById('pm-logo-upload-area').style.display = 'block';
      }

      // Clear file inputs
      document.getElementById('pm-qr-file').value = '';
      document.getElementById('pm-logo-file').value = '';
      document.getElementById('pm-qrcode').value = '';
      document.getElementById('pm-logo').value = '';
      document.getElementById('pm-qr-url-fallback').style.display = 'none';
      document.getElementById('pm-logo-url-fallback').style.display = 'none';
      document.getElementById('pm-qr-use-url').checked = false;
      document.getElementById('pm-logo-use-url').checked = false;

      updateDescriptionCounter();
      onPaymentMethodSelect();
      openModal('modal-payment-method');
    }

    async function togglePaymentMethod(id, isCurrentlyActive) {
      try {
        const newStatus = isCurrentlyActive ? 'inactive' : 'active';
        const res = await fetch('/api/admin/payment-methods', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ id, status: newStatus, is_active: !isCurrentlyActive })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          showToast(data.message || 'Status update failed', 'error');
          return;
        }
        showToast(`Payment method ${newStatus === 'active' ? 'enabled' : 'disabled'}!`, 'success');
        loadAdminPaymentMethods();
      } catch (err) {
        showToast('Status toggle failed', 'error');
      }
    }

    async function deletePaymentMethod(id) {
      if (!confirm('Are you sure you want to delete this payment method? Existing transaction records will be preserved.')) return;
      try {
        const res = await fetch(`/api/admin/payment-methods?id=${id}`, { method: 'DELETE', credentials: 'include' });
        const data = await res.json();
        if (!res.ok || !data.success) {
          showToast(data.message || 'Failed to delete payment method', 'error');
          return;
        }
        showToast(data.message || 'Payment method deleted successfully!', 'info');
        loadAdminPaymentMethods();
      } catch (err) {
        showToast('Failed to delete payment method', 'error');
      }
    }

    // Helper: read file as Base64 Data URI (fail-safe fallback)
    function readFileAsDataUri(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
    }

    // File upload handlers
    async function uploadGatewayImage(file, type, gatewayId) {
      try {
        const formData = new FormData();
        formData.append('file', file);
        formData.append('type', type);
        if (gatewayId) formData.append('gateway_id', gatewayId);

        const res = await fetch('/api/admin/upload/gateway-image', {
          method: 'POST',
          body: formData,
          credentials: 'include'
        });
        return await res.json();
      } catch (e) {
        return { success: false, message: e.message };
      }
    }

    function handleQRFileSelect(event) {
      const file = event.target.files[0];
      if (!file) return;

      if (file.size > 2 * 1024 * 1024) {
        showToast('QR image exceeds 2MB limit', 'error');
        event.target.value = '';
        return;
      }

      const allowedTypes = ['image/png', 'image/jpeg', 'image/webp'];
      if (!allowedTypes.includes(file.type)) {
        showToast('Invalid file type. Use PNG, JPG, or WEBP', 'error');
        event.target.value = '';
        return;
      }

      const reader = new FileReader();
      reader.onload = (e) => {
        document.getElementById('pm-qr-preview-img').src = e.target.result;
        document.getElementById('pm-qr-preview-name').textContent = file.name;
        document.getElementById('pm-qr-preview').style.display = 'flex';
        document.getElementById('pm-qr-upload-area').style.display = 'none';
      };
      reader.readAsDataURL(file);
    }

    function handleLogoFileSelect(event) {
      const file = event.target.files[0];
      if (!file) return;

      if (file.size > 2 * 1024 * 1024) {
        showToast('Logo image exceeds 2MB limit', 'error');
        event.target.value = '';
        return;
      }

      const allowedTypes = ['image/png', 'image/jpeg', 'image/webp'];
      if (!allowedTypes.includes(file.type)) {
        showToast('Invalid file type. Use PNG, JPG, or WEBP', 'error');
        event.target.value = '';
        return;
      }

      const reader = new FileReader();
      reader.onload = (e) => {
        document.getElementById('pm-logo-preview-img').src = e.target.result;
        document.getElementById('pm-logo-preview-name').textContent = file.name;
        document.getElementById('pm-logo-preview').style.display = 'flex';
        document.getElementById('pm-logo-upload-area').style.display = 'none';
      };
      reader.readAsDataURL(file);
    }

    function removeQRImage() {
      document.getElementById('pm-qr-preview').style.display = 'none';
      document.getElementById('pm-qr-upload-area').style.display = 'block';
      document.getElementById('pm-qr-file').value = '';
    }

    function removeLogoImage() {
      document.getElementById('pm-logo-preview').style.display = 'none';
      document.getElementById('pm-logo-upload-area').style.display = 'block';
      document.getElementById('pm-logo-file').value = '';
    }

    function toggleQRUrlFallback() {
      const useUrl = document.getElementById('pm-qr-use-url').checked;
      document.getElementById('pm-qr-url-fallback').style.display = useUrl ? 'block' : 'none';
      document.getElementById('pm-qrcode').disabled = !useUrl;
      if (useUrl) {
        document.getElementById('pm-qr-upload-area').style.display = 'none';
        document.getElementById('pm-qr-preview').style.display = 'none';
      } else {
        document.getElementById('pm-qr-upload-area').style.display = 'block';
      }
    }

    function toggleLogoUrlFallback() {
      const useUrl = document.getElementById('pm-logo-use-url').checked;
      document.getElementById('pm-logo-url-fallback').style.display = useUrl ? 'block' : 'none';
      document.getElementById('pm-logo').disabled = !useUrl;
      if (useUrl) {
        document.getElementById('pm-logo-upload-area').style.display = 'none';
        document.getElementById('pm-logo-preview').style.display = 'none';
      } else {
        document.getElementById('pm-logo-upload-area').style.display = 'block';
      }
    }

    function updateDescriptionCounter() {
      const textarea = document.getElementById('pm-description');
      const counter = document.getElementById('pm-desc-counter');
      if (textarea && counter) {
        counter.textContent = `(${textarea.value.length}/500)`;
        if (textarea.value.length > 500) {
          counter.style.color = 'var(--danger)';
        } else {
          counter.style.color = 'var(--text-dim)';
        }
      }
    }

    async function handlePaymentMethodSubmit(e) {
      e.preventDefault();

      const id = document.getElementById('pm-id').value;
      const methodKey = getSelectedGatewayKey();
      const isCustom = methodKey === null && document.getElementById('pm-method-select').value === '__CUSTOM__';

      if (!methodKey && !isCustom) {
        showToast('Please select a payment method', 'warning');
        return;
      }

      const methodName = isCustom
        ? document.getElementById('pm-custom-method').value.trim()
        : getSelectedGatewayName();
      const currency = isCustom
        ? document.getElementById('pm-custom-currency').value
        : getSelectedGatewayCurrency();

      if (!methodName) {
        showToast('Method name is required', 'warning');
        return;
      }

      const identifier = document.getElementById('pm-identifier').value.trim();
      if (!identifier) {
        showToast('Identifier / Account No is required', 'warning');
        return;
      }

      const holder = document.getElementById('pm-holder').value.trim();
      if (!holder) {
        showToast('Account Holder Name is required', 'warning');
        return;
      }

      const description = document.getElementById('pm-description').value.trim();
      if (description.length > 500) {
        showToast('Description cannot exceed 500 characters', 'warning');
        return;
      }

      const btn = document.querySelector('#form-payment-method button[type="submit"]');
      if (btn) { btn.disabled = true; btn.textContent = 'Saving Payment Gateway...'; }

      try {
        let qrUrl = null;
        let logoUrl = null;
        const gatewayId = id ? parseInt(id, 10) : null;
        const isNewGateway = !gatewayId;

        // Handle QR image
        const qrFile = document.getElementById('pm-qr-file').files[0];
        const useQrUrl = document.getElementById('pm-qr-use-url').checked;
        const hasExistingQr = document.getElementById('pm-qr-preview').style.display === 'flex';

        if (qrFile && qrFile.size > 0) {
          // Try upload endpoint, fallback to data URI if upload fails
          try {
            const uploadRes = await uploadGatewayImage(qrFile, 'qr', gatewayId);
            if (uploadRes && uploadRes.success && uploadRes.url) {
              qrUrl = uploadRes.url;
            } else {
              qrUrl = await readFileAsDataUri(qrFile);
            }
          } catch (upErr) {
            qrUrl = await readFileAsDataUri(qrFile);
          }
        } else if (useQrUrl) {
          const urlValue = document.getElementById('pm-qrcode').value.trim();
          if (urlValue) qrUrl = urlValue;
        } else if (hasExistingQr && !isNewGateway) {
          const pm = globalPaymentMethods.find(p => p.id === gatewayId);
          qrUrl = pm?.qr_image || pm?.qr_code || null;
        }

        // Handle Logo image
        const logoFile = document.getElementById('pm-logo-file').files[0];
        const useLogoUrl = document.getElementById('pm-logo-use-url').checked;
        const hasExistingLogo = document.getElementById('pm-logo-preview').style.display === 'flex';

        if (logoFile && logoFile.size > 0) {
          try {
            const uploadRes = await uploadGatewayImage(logoFile, 'logo', gatewayId);
            if (uploadRes && uploadRes.success && uploadRes.url) {
              logoUrl = uploadRes.url;
            } else {
              logoUrl = await readFileAsDataUri(logoFile);
            }
          } catch (upErr) {
            logoUrl = await readFileAsDataUri(logoFile);
          }
        } else if (useLogoUrl) {
          const urlValue = document.getElementById('pm-logo').value.trim();
          if (urlValue) logoUrl = urlValue;
        } else if (hasExistingLogo && !isNewGateway) {
          const pm = globalPaymentMethods.find(p => p.id === gatewayId);
          logoUrl = pm?.logo_url || null;
        }

        const minVal = parseFloat(document.getElementById('pm-min').value);
        const minAmount = !isNaN(minVal) && minVal >= 0 ? minVal : 100;

        const payload = {
          method_name: methodName,
          name: methodName,
          currency: currency,
          account_id: identifier,
          identifier: identifier,
          account_holder: holder,
          instructions: description,
          description: description,
          qr_image: qrUrl,
          logo_url: logoUrl,
          api_key: document.getElementById('pm-apikey').value.trim() || null,
          min_amount: minAmount,
          sort_order: parseInt(document.getElementById('pm-sort').value, 10) || 0,
          checkout_visible: document.getElementById('pm-checkout-visible').checked,
          status: document.getElementById('pm-is-active').checked ? 'active' : 'inactive',
          is_active: document.getElementById('pm-is-active').checked
        };

        if (id) payload.id = parseInt(id, 10);

        const res = await fetch('/api/admin/payment-methods', {
          method: id ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify(payload)
        });

        const data = await res.json();
        if (!res.ok || !data.success) {
          showToast(data.message || 'Error saving payment method', 'error');
          return;
        }

        showToast(data.message || 'Payment gateway saved successfully!', 'success');
        closeModal('modal-payment-method');
        loadAdminPaymentMethods();
      } catch (err) {
        console.error('Payment method save error:', err);
        showToast('Network error saving payment method: ' + err.message, 'error');
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = 'Save Payment Gateway '; }
      }
    }

    /* ==============================================================
       4. PRODUCTS
       ============================================================== */
    function compressImageFile(file, maxWidth = 800, maxHeight = 800, quality = 0.82) {
      return new Promise((resolve) => {
        if (!file || !file.type.startsWith('image/')) {
          return resolve('');
        }
        const reader = new FileReader();
        reader.onload = (e) => {
          const img = new Image();
          img.onload = () => {
            const canvas = document.createElement('canvas');
            let w = img.width;
            let h = img.height;
            if (w > maxWidth || h > maxHeight) {
              if (w > h) {
                h = Math.round((h * maxWidth) / w);
                w = maxWidth;
              } else {
                w = Math.round((w * maxHeight) / h);
                h = maxHeight;
              }
            }
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, w, h);
            resolve(canvas.toDataURL('image/jpeg', quality));
          };
          img.onerror = () => resolve(e.target.result);
          img.src = e.target.result;
        };
        reader.onerror = () => resolve('');
        reader.readAsDataURL(file);
      });
    }

    async function ensureProductsLoaded(force = false) {
      if (force || !globalProducts || globalProducts.length === 0) {
        try {
          const res = await fetch('/api/admin/products', { credentials: "include" });
          const data = await res.json();
          if (data && data.products) {
            globalProducts = data.products;
          } else {
            // Public products list fallback
            const pubRes = await fetch('/api/products/list', { credentials: "include" });
            const pubData = await pubRes.json();
            globalProducts = pubData.products || [];
          }
          updateProductDropdowns();
        } catch (e) {
          try {
            const pubRes = await fetch('/api/products/list', { credentials: "include" });
            const pubData = await pubRes.json();
            globalProducts = pubData.products || [];
            updateProductDropdowns();
          } catch (err) {
            console.warn('Could not load products:', err);
          }
        }
      }
    }

    async function ensurePlansLoaded(force = false) {
      if (force || !globalPlans || globalPlans.length === 0) {
        try {
          const res = await fetch('/api/admin/plans', { credentials: "include" });
          const data = await res.json();
          if (data && data.plans) {
            globalPlans = data.plans;
          }
        } catch (err) {
          console.warn('Could not load plans:', err);
        }
      }
    }

    async function loadAdminProducts() {
      const tbody = document.getElementById('admin-products-tbody');
      try {
        const res = await fetch('/api/admin/products', { credentials: "include" });
        const data = await res.json();
        globalProducts = data.products || [];

        // Update product selects across all modals
        updateProductDropdowns();

        if (globalProducts.length === 0) {
          tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding: 2rem;">No products configured. Click "+ Add New Cheat Software" above to add one.</td></tr>`;
          return;
        }

        tbody.innerHTML = globalProducts.map((p, idx) => {
          const orderVal = (p.sort_order != null && p.sort_order > 0) ? p.sort_order : (idx + 1);
          const isActive = p.status === 'active';
          const isFeatured = p.featured === true || p.featured === 'true';
          const isInStock = p.is_in_stock !== false;
          const isMaintenance = p.is_maintenance === true || p.is_maintenance === 'true';
          const fMode = String(p.fulfillment_mode || 'auto').toLowerCase();
          const availKeys = parseInt(p.available_keys || 0, 10);
          const mappedPlans = parseInt(p.mapped_plans || 0, 10);
          const totalPlans = parseInt(p.total_plans || 0, 10);
          const pillStyle = (mode) => {
            const active = fMode === mode;
            if (!active) return 'background:rgba(15,23,42,0.55); border:1px solid rgba(148,163,184,0.25); color:#94a3b8;';
            if (mode === 'bulk_keys') return 'background:rgba(16,185,129,0.22); border:1px solid rgba(16,185,129,0.7); color:#34d399; font-weight:700;';
            if (mode === 'api_key') return 'background:rgba(56,189,248,0.22); border:1px solid rgba(56,189,248,0.7); color:#38bdf8; font-weight:700;';
            return 'background:rgba(139,92,246,0.22); border:1px solid rgba(139,92,246,0.7); color:#c4b5fd; font-weight:700;';
          };
          return `
          <tr>
            <td>
              <input
                type="number"
                class="prod-order-input"
                value="${orderVal}"
                min="1"
                data-id="${p.id}"
                title="Edit order & press Enter or blur to save"
              >
            </td>
            <td style="text-align:center;">
              <button
                type="button"
                class="star-btn ${isFeatured ? 'featured' : ''}"
                onclick="toggleProductFeatured(${p.id}, ${isFeatured})"
                title="${isFeatured ? 'Featured – click to unfeature' : 'Not featured – click to feature'}"
              >${isFeatured ? '' : ''}</button>
            </td>
            <td>
              <img src="${escapeHtml(p.image || '')}" alt="" style="width:52px; height:32px; border-radius:4px; object-fit:cover; border:1px solid rgba(255,255,255,0.08); display:block;">
            </td>
            <td><strong style="color:#ffffff; font-weight:700; font-size:0.95rem; letter-spacing:0.3px;">${escapeHtml(p.name)}</strong></td>
            <td><span style="color:#94a3b8; font-size:0.85rem; font-weight:500; text-transform:uppercase; letter-spacing:0.5px;">${escapeHtml(p.category)}</span></td>
            <td style="text-align:center;">
              <div style="display:inline-flex; gap:3px; padding:3px; border-radius:7px; background:rgba(8,12,27,0.75); border:1px solid rgba(255,255,255,0.08); margin-bottom:4px;">
                <button type="button" onclick="setProductFulfillmentMode(${p.id}, 'auto')" title="Auto: Local Bulk Keys first, then Supplier API" style="${pillStyle('auto')} padding:3px 7px; border-radius:5px; font-size:0.7rem; cursor:pointer;">Auto</button>
                <button type="button" onclick="setProductFulfillmentMode(${p.id}, 'bulk_keys')" title="Bulk Keys Only: Strictly local stock" style="${pillStyle('bulk_keys')} padding:3px 7px; border-radius:5px; font-size:0.7rem; cursor:pointer;">Bulk</button>
                <button type="button" onclick="setProductFulfillmentMode(${p.id}, 'api_key')" title="API Key Only: Live Supplier API" style="${pillStyle('api_key')} padding:3px 7px; border-radius:5px; font-size:0.7rem; cursor:pointer;">API Key</button>
              </div>
              <div style="display:flex; justify-content:center; gap:6px; font-size:0.7rem; color:#94a3b8;">
                <a href="javascript:void(0)" onclick="openAddKeysModal(${p.id})" style="color:#34d399; text-decoration:none; font-weight:600;" title="Import bulk keys for this product">+Keys (${availKeys})</a>
                <span>·</span>
                <a href="javascript:void(0)" onclick="openApiMappingForProduct(${p.id})" style="color:#38bdf8; text-decoration:none; font-weight:600;" title="Configure API mapping for all plans">API (${mappedPlans}/${totalPlans})</a>
              </div>
            </td>
            <td style="text-align:center;">
              <button
                type="button"
                id="stock-btn-${p.id}"
                class="btn-stock-toggle ${isInStock ? 'in-stock' : 'out-of-stock'}"
                onclick="toggleProductStock(${p.id}, ${isInStock})"
                title="Click to toggle Stock Status (Currently ${isInStock ? 'In Stock' : 'Out of Stock'})"
              >
                ${isInStock ? ' IN STOCK' : ' OUT OF STOCK'}
              </button>
            </td>
            <td style="text-align:center;">
              <span
                class="prod-status-dot ${isActive ? 'active' : 'hidden'}"
                title="Status: ${isActive ? 'Active' : 'Hidden'} (Click Visibility to switch)"
              ></span>
            </td>
            <td>
              <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
                <button type="button" class="btn-action-edit" onclick="openEditProductModal(${p.id})">Edit</button>
                <button type="button" class="btn-action-toggle" onclick="toggleProductStock(${p.id}, ${isInStock})" title="Quick Toggle Stock" style="border-color: ${isInStock ? 'rgba(16, 185, 129, 0.4)' : 'rgba(239, 68, 68, 0.4)'}; color: ${isInStock ? '#34d399' : '#f87171'}; font-weight: 700;">
                  ${isInStock ? 'Stock: ON' : 'Stock: OFF'}
                </button>
                <button type="button" id="maint-btn-${p.id}" class="btn-action-toggle" onclick="toggleProductMaintenance(${p.id}, ${isMaintenance})" title="Toggle Per-Product Maintenance Mode" style="border-color: ${isMaintenance ? 'rgba(245, 158, 11, 0.65)' : 'rgba(148, 163, 184, 0.35)'}; background: ${isMaintenance ? 'rgba(245, 158, 11, 0.22)' : 'rgba(30, 58, 138, 0.16)'}; color: ${isMaintenance ? '#fbbf24' : '#94a3b8'}; font-weight: 700;">
                  ${isMaintenance ? 'Maintenance: ON' : 'Maintenance: OFF'}
                </button>
                <button type="button" class="btn-action-toggle" onclick="toggleProductStatus(${p.id}, '${p.status}')" title="Toggle Active/Hidden">
                  ${isActive ? 'Hide' : 'Show'}
                </button>
                <button type="button" class="btn-action-del" onclick="deleteProduct(${p.id})">Del</button>
              </div>
            </td>
          </tr>`;
        }).join('');

        // Bind order input events (Enter / blur)
        tbody.querySelectorAll('.prod-order-input').forEach(inp => {
          const save = () => saveProductOrder(inp.dataset.id, inp.value);
          inp.addEventListener('keydown', e => { if (e.key === 'Enter') { inp.blur(); } });
          inp.addEventListener('blur', save);
        });

      } catch (err) {
        tbody.innerHTML = `<tr><td colspan="9" style="color:var(--danger); text-align:center;">Failed to load products.</td></tr>`;
      }
    }

    async function saveProductOrder(productId, newOrder) {
      const val = parseInt(newOrder, 10);
      if (isNaN(val) || val < 1) return;
      try {
        const res = await fetch('/api/admin/products', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ id: productId, sort_order: val })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          showToast(data.message || 'Failed to save order', 'error');
        } else {
          showToast('Order saved', 'success');
          await loadAdminProducts();
        }
      } catch (err) {
        showToast('Error saving order', 'error');
      }
    }

    async function toggleProductFeatured(id, currentFeatured) {
      try {
        const res = await fetch('/api/admin/products', {
          method: 'PUT',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, featured: !currentFeatured })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          showToast(data.message || 'Failed to update featured', 'error');
        } else {
          showToast(currentFeatured ? 'Removed from featured' : 'Marked as featured', 'success');
          await loadAdminProducts();
        }
      } catch (err) {
        showToast('Error updating featured', 'error');
      }
    }

    function updateProductDropdowns() {
      const selects = [
        document.getElementById('plan-product-select'),
        document.getElementById('keys-import-product'),
        document.getElementById('keys-filter-product'),
        document.getElementById('svar-product-id')
      ];

      selects.forEach(sel => {
        if (!sel) return;
        const isFilter = sel.id === 'keys-filter-product';
        if (isFilter) {
          sel.innerHTML = '<option value="all">All Products</option>' +
            (globalProducts || []).map(p => `<option value="${p.id}">${escapeHtml(p.name)}</option>`).join('');
        } else {
          sel.innerHTML = (globalProducts && globalProducts.length > 0)
            ? '<option value="">-- Choose Product --</option>' + globalProducts.map(p => `<option value="${p.id}">${escapeHtml(p.name)} (${escapeHtml(p.category)})</option>`).join('')
            : '<option value="">No products available (Add Product first)</option>';
        }
      });
    }

    // Category dropdown handling
    let globalCategories = [];

    async function loadCategories() {
      try {
        const res = await fetch('/api/categories', { credentials: "include" });
        const data = await res.json();
        if (data.success && data.categories) {
          globalCategories = data.categories;
        }
      } catch (err) {
        console.error('Failed to load categories:', err);
      }
    }

    function populateCategoryDropdown(selectEl, selectedValue = '') {
      if (!selectEl) return;
      const defaultOptions = '<option value="">-- Select --</option>';
      const categoryOptions = globalCategories.map(c =>
        `<option value="${escapeHtml(c.name)}" ${c.name === selectedValue ? 'selected' : ''}>${escapeHtml(c.name)}</option>`
      ).join('');
      const addNewOption = '<option value="__ADD_NEW__" style="color: var(--primary); font-weight: 600;">+ Add New Category</option>';
      selectEl.innerHTML = defaultOptions + categoryOptions + addNewOption;
    }

    function openAddProductModal() {
      document.getElementById('form-add-product').reset();
      const editIdEl = document.getElementById('prod-edit-id');
      if (editIdEl) editIdEl.value = '';
      const titleEl = document.getElementById('modal-product-title');
      if (titleEl) titleEl.textContent = '+ Add Cheat Software';
      const btn = document.getElementById('btn-save-product');
      if (btn) btn.textContent = 'Create Product ';
      const previewBox = document.getElementById('prod-img-preview');
      if (previewBox) previewBox.style.display = 'none';
      const inStockEl = document.getElementById('prod-in-stock');
      if (inStockEl) inStockEl.checked = true;
      const maintEl = document.getElementById('prod-maintenance');
      if (maintEl) maintEl.checked = false;
      const fModeEl = document.getElementById('prod-fulfillment-mode');
      if (fModeEl) fModeEl.value = 'auto';

      // Show and reset auto-plans container for new product
      const autoPlansCont = document.getElementById('prod-auto-plans-container');
      if (autoPlansCont) autoPlansCont.style.display = 'block';
      const autoPlansCb = document.getElementById('prod-auto-plans');
      if (autoPlansCb) autoPlansCb.checked = true;
      const autoInputs = document.getElementById('prod-auto-plans-inputs');
      if (autoInputs) autoInputs.style.display = 'grid';
      if (document.getElementById('prod-plan-price-1d')) document.getElementById('prod-plan-price-1d').value = '2.00';
      if (document.getElementById('prod-plan-price-7d')) document.getElementById('prod-plan-price-7d').value = '7.00';
      if (document.getElementById('prod-plan-price-30d')) document.getElementById('prod-plan-price-30d').value = '20.00';

      // Load and populate categories
      loadCategories().then(() => {
        populateCategoryDropdown(document.getElementById('prod-cat'));
      });

      openModal('modal-add-product');
    }

    function openEditProductModal(id) {
      const p = (globalProducts || []).find(x => x.id === id);
      if (!p) {
        showToast('Product not found', 'error');
        return;
      }
      document.getElementById('form-add-product').reset();
      const editIdEl = document.getElementById('prod-edit-id');
      if (editIdEl) editIdEl.value = p.id;
      const titleEl = document.getElementById('modal-product-title');
      if (titleEl) titleEl.textContent = ' Edit Product';
      const btn = document.getElementById('btn-save-product');
      if (btn) btn.textContent = 'Save Changes ';

      // Hide auto-plans container when editing existing product
      const autoPlansCont = document.getElementById('prod-auto-plans-container');
      if (autoPlansCont) autoPlansCont.style.display = 'none';

      document.getElementById('prod-name').value = p.name || '';
      document.getElementById('prod-desc').value = p.description || '';
      document.getElementById('prod-features').value = p.features || '';
      document.getElementById('prod-featured').checked = (p.featured === true || p.featured === 'true');
      const inStockEl = document.getElementById('prod-in-stock');
      if (inStockEl) inStockEl.checked = (p.is_in_stock !== false);
      const maintEl = document.getElementById('prod-maintenance');
      if (maintEl) maintEl.checked = (p.is_maintenance === true || p.is_maintenance === 'true');
      const fModeEl = document.getElementById('prod-fulfillment-mode');
      if (fModeEl) fModeEl.value = p.fulfillment_mode || 'auto';
      document.getElementById('prod-img-url').value = p.image || '';

      const previewBox = document.getElementById('prod-img-preview');
      const previewEl = document.getElementById('prod-preview-el');
      if (p.image) {
        previewEl.src = p.image;
        previewBox.style.display = 'block';
      } else {
        previewBox.style.display = 'none';
      }

      // Load and populate categories with current category pre-selected
      loadCategories().then(() => {
        populateCategoryDropdown(document.getElementById('prod-cat'), p.category || '');
      });

      openModal('modal-add-product');
    }

    // Add New Category Modal Functions
    function openAddCategoryModal() {
      document.getElementById('form-add-category').reset();
      const errorEl = document.getElementById('new-cat-error');
      if (errorEl) errorEl.style.display = 'none';
      openModal('modal-add-category');
      // Focus the input after modal opens
      setTimeout(() => {
        const input = document.getElementById('new-cat-name');
        if (input) input.focus();
      }, 100);
    }

    function closeAddCategoryModal() {
      closeModal('modal-add-category');
      // Reset the category dropdown to "-- Select --"
      const selectEl = document.getElementById('prod-cat');
      if (selectEl) selectEl.value = '';
    }

    // Wallet Adjustment Modal Functions
    function openWalletAdjustModal(userId, username, currentBalance) {
      document.getElementById('form-wallet-adjust').reset();
      document.getElementById('wallet-adjust-userid').value = userId;
      document.getElementById('wallet-adjust-username').textContent = username;

      // Clear any previous errors
      document.getElementById('wallet-adjust-amount-error').style.display = 'none';
      document.getElementById('wallet-adjust-desc-error').style.display = 'none';

      openModal('modal-wallet-adjust');

      // Focus the action dropdown after modal opens
      setTimeout(() => {
        const select = document.getElementById('wallet-adjust-action');
        if (select) select.focus();
      }, 100);
    }

    async function handleWalletAdjustSubmit(e) {
      e.preventDefault();

      const userId = document.getElementById('wallet-adjust-userid').value;
      const action = document.getElementById('wallet-adjust-action').value;
      const amount = document.getElementById('wallet-adjust-amount').value;
      const description = document.getElementById('wallet-adjust-description').value.trim();

      const amountErrorEl = document.getElementById('wallet-adjust-amount-error');
      const descErrorEl = document.getElementById('wallet-adjust-desc-error');
      const btn = document.getElementById('btn-wallet-adjust-save');

      // Validate
      let hasError = false;

      if (!action) {
        hasError = true;
        // Action is a select, we can show a toast
        showToast('Please select an action', 'warning');
      }

      const numAmount = parseFloat(amount);
      if (!amount || isNaN(numAmount) || numAmount <= 0) {
        hasError = true;
        amountErrorEl.textContent = 'Please enter a valid positive amount';
        amountErrorEl.style.display = 'block';
      } else if (numAmount > 999999999) {
        hasError = true;
        amountErrorEl.textContent = 'Amount exceeds maximum allowed value';
        amountErrorEl.style.display = 'block';
      } else {
        amountErrorEl.style.display = 'none';
      }

      if (!description) {
        hasError = true;
        descErrorEl.textContent = 'Description is required';
        descErrorEl.style.display = 'block';
      } else if (description.length > 500) {
        hasError = true;
        descErrorEl.textContent = 'Description cannot exceed 500 characters';
        descErrorEl.style.display = 'block';
      } else {
        descErrorEl.style.display = 'none';
      }

      if (hasError) return;

      if (btn) { btn.disabled = true; btn.textContent = 'Saving...'; }

      try {
        const res = await fetch('/api/admin/wallet/adjust', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId, action, amount: numAmount, description })
        });
        const data = await res.json();

        if (!res.ok || !data.success) {
          showToast(data.message || 'Failed to adjust wallet', 'error');
          if (btn) { btn.disabled = false; btn.textContent = ' SAVE'; }
          return;
        }

        showToast(`Wallet ${action === 'credit' ? 'credited' : 'debited'} successfully! New balance: NPR ${data.balance.toLocaleString()}`, 'success');
        closeModal('modal-wallet-adjust');

        // Refresh the users table to show updated balance
        loadAdminUsers();

      } catch (err) {
        console.error('Wallet adjust error:', err);
        showToast('Error adjusting wallet: ' + err.message, 'error');
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = ' SAVE'; }
      }
    }

    async function handleAddCategorySubmit(e) {
      e.preventDefault();
      const nameInput = document.getElementById('new-cat-name');
      const errorEl = document.getElementById('new-cat-error');
      const btn = document.getElementById('btn-save-category');

      const rawName = nameInput ? nameInput.value.trim() : '';
      const trimmedName = rawName.toUpperCase();

      // Validate
      if (!trimmedName) {
        if (errorEl) {
          errorEl.textContent = 'Category name cannot be empty.';
          errorEl.style.display = 'block';
        }
        return;
      }

      if (trimmedName.length > 100) {
        if (errorEl) {
          errorEl.textContent = 'Category name cannot exceed 100 characters.';
          errorEl.style.display = 'block';
        }
        return;
      }

      // Check for duplicate (case-insensitive)
      const isDuplicate = globalCategories.some(c => c.name.toLowerCase() === trimmedName.toLowerCase());
      if (isDuplicate) {
        if (errorEl) {
          errorEl.textContent = 'Category already exists.';
          errorEl.style.display = 'block';
        }
        return;
      }

      if (btn) { btn.disabled = true; btn.textContent = 'Saving...'; }
      if (errorEl) errorEl.style.display = 'none';

      try {
        const res = await fetch('/api/categories', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ name: trimmedName })
        });
        const data = await res.json();

        if (!res.ok || !data.success) {
          if (errorEl) {
            errorEl.textContent = data.message || 'Failed to create category.';
            errorEl.style.display = 'block';
          }
          if (btn) { btn.disabled = false; btn.textContent = 'Save'; }
          return;
        }

        // Success - add to global categories and update dropdown
        globalCategories.push(data.category);
        globalCategories.sort((a, b) => a.name.localeCompare(b.name));

        populateCategoryDropdown(document.getElementById('prod-cat'), data.category.name);

        showToast('Category added successfully!', 'success');
        closeAddCategoryModal();

      } catch (err) {
        console.error('Add category error:', err);
        if (errorEl) {
          errorEl.textContent = 'Error creating category. Please try again.';
          errorEl.style.display = 'block';
        }
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = 'Save'; }
      }
    }

    // Attach live image preview listeners once
    function initProductImagePreview() {
      const fileInput = document.getElementById('prod-img-file');
      const urlInput = document.getElementById('prod-img-url');
      const previewBox = document.getElementById('prod-img-preview');
      const previewEl = document.getElementById('prod-preview-el');

      if (fileInput && previewBox && previewEl) {
        fileInput.addEventListener('change', async () => {
          if (fileInput.files && fileInput.files[0]) {
            const compressed = await compressImageFile(fileInput.files[0]);
            previewEl.src = compressed;
            previewBox.style.display = 'block';
          }
        });
      }

      if (urlInput && previewBox && previewEl) {
        urlInput.addEventListener('input', () => {
          const val = urlInput.value.trim();
          if (val.startsWith('http://') || val.startsWith('https://')) {
            previewEl.src = val;
            previewBox.style.display = 'block';
          }
        });
      }
    }

    async function handleAddProductSubmit(e) {
      e.preventDefault();
      const editIdEl = document.getElementById('prod-edit-id');
      const editId = editIdEl ? editIdEl.value.trim() : '';
      const btn = document.getElementById('btn-save-product');
      if (btn) { btn.disabled = true; btn.textContent = editId ? 'Saving Changes...' : 'Saving Cheat...'; }

      try {
        const name = document.getElementById('prod-name').value.trim();
        const category = document.getElementById('prod-cat').value.trim();
        const description = document.getElementById('prod-desc').value.trim();
        const features = document.getElementById('prod-features').value.trim();
        const featured = document.getElementById('prod-featured').checked;
        let imageUrl = document.getElementById('prod-img-url').value.trim();

        // Validate category selection
        if (!category || category === '__ADD_NEW__') {
          const errorEl = document.getElementById('prod-cat-error');
          const selectEl = document.getElementById('prod-cat');
          if (errorEl) errorEl.style.display = 'block';
          if (selectEl) selectEl.style.borderColor = 'var(--danger)';
          showToast('Please select a category', 'warning');
          if (btn) { btn.disabled = false; btn.textContent = editId ? 'Save Changes ' : 'Create Product '; }
          return;
        }

        // Clear any previous error
        const errorEl = document.getElementById('prod-cat-error');
        const selectEl = document.getElementById('prod-cat');
        if (errorEl) errorEl.style.display = 'none';
        if (selectEl) selectEl.style.borderColor = '';

        if (!name || !description) {
          showToast('Name and Description are required.', 'warning');
          if (btn) { btn.disabled = false; btn.textContent = editId ? 'Save Changes ' : 'Create Product '; }
          return;
        }

        const fileInput = document.getElementById('prod-img-file');
        if (fileInput && fileInput.files && fileInput.files[0]) {
          imageUrl = await compressImageFile(fileInput.files[0]);
        }

        const isInStock = document.getElementById('prod-in-stock') ? document.getElementById('prod-in-stock').checked : true;
        const isMaintenance = document.getElementById('prod-maintenance') ? document.getElementById('prod-maintenance').checked : false;
        const fulfillmentMode = document.getElementById('prod-fulfillment-mode') ? document.getElementById('prod-fulfillment-mode').value : 'auto';

        if (editId) {
          await sendUpdateProduct({
            id: parseInt(editId, 10),
            name,
            category,
            description,
            features,
            image: imageUrl || undefined,
            featured,
            is_in_stock: isInStock,
            is_maintenance: isMaintenance,
            fulfillment_mode: fulfillmentMode
          });
        } else {
          if (!imageUrl) {
            imageUrl = 'https://images.unsplash.com/photo-1542751371-adc38448a05e?w=800&q=80';
          }
          const autoPlans = document.getElementById('prod-auto-plans') ? document.getElementById('prod-auto-plans').checked : true;
          const price1d = parseFloat(document.getElementById('prod-plan-price-1d')?.value || '2.00');
          const price7d = parseFloat(document.getElementById('prod-plan-price-7d')?.value || '7.00');
          const price30d = parseFloat(document.getElementById('prod-plan-price-30d')?.value || '20.00');

          await sendAddProduct({
            name,
            category,
            description,
            features,
            image: imageUrl,
            featured,
            is_in_stock: isInStock,
            is_maintenance: isMaintenance,
            fulfillment_mode: fulfillmentMode,
            auto_generate_plans: autoPlans,
            price_1d: isNaN(price1d) ? 2.00 : price1d,
            price_7d: isNaN(price7d) ? 7.00 : price7d,
            price_30d: isNaN(price30d) ? 20.00 : price30d
          });
        }
      } catch (err) {
        console.error('Add/Edit product error:', err);
        showToast('Error saving product: ' + err.message, 'error');
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = editId ? 'Save Changes ' : 'Create Product '; }
      }
    }

    async function sendAddProduct(payload) {
      try {
        const res = await fetch('/api/admin/add-product', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          showToast(data.message || 'Failed to create product', 'error');
          return;
        }
        showToast(data.message || 'Product and API plans created successfully!', 'success');
        closeModal('modal-add-product');
        await ensureProductsLoaded(true);
        if (typeof loadAdminProducts === 'function') loadAdminProducts();
        if (typeof loadAdminPlans === 'function') loadAdminPlans();
        if (typeof loadAdminKeys === 'function') loadAdminKeys();
        if (typeof loadAdminSupplierMappings === 'function') loadAdminSupplierMappings();
        if (typeof loadAdminResellerPrices === 'function') loadAdminResellerPrices();
        if (typeof loadAdminResellerApi === 'function') loadAdminResellerApi();
        if (typeof loadDashboardData === 'function') loadDashboardData();
      } catch (err) {
        showToast('Error adding product', 'error');
      }
    }

    async function sendUpdateProduct(payload) {
      try {
        const res = await fetch('/api/admin/products', {
          method: 'PUT',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          showToast(data.message || 'Failed to update product', 'error');
          return;
        }
        showToast('Product updated successfully!', 'success');
        closeModal('modal-add-product');
        await ensureProductsLoaded(true);
        loadAdminProducts();
        loadDashboardData();
      } catch (err) {
        showToast('Error updating product', 'error');
      }
    }

    async function toggleProductStatus(id, currentStatus) {
      const newStatus = currentStatus === 'active' ? 'hidden' : 'active';
      try {
        const res = await fetch('/api/admin/products', {
          method: 'PUT',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, status: newStatus })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          showToast(data.message || 'Failed to update status', 'error');
          return;
        }
        showToast(`Product set to ${newStatus}`, 'success');
        await loadAdminProducts();
      } catch (err) {
        showToast('Error updating product status', 'error');
      }
    }

    async function toggleProductStock(id, currentInStock) {
      const newStock = !currentInStock;
      const btn = document.getElementById(`stock-btn-${id}`);
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Updating...';
      }
      try {
        const res = await fetch('/api/admin/products', {
          method: 'PUT',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, is_in_stock: newStock })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          showToast(data.message || 'Failed to update stock status', 'error');
          if (btn) btn.disabled = false;
          return;
        }
        showToast(`Product marked ${newStock ? 'IN STOCK ' : 'OUT OF STOCK '}`, 'success');
        await loadAdminProducts();
      } catch (err) {
        showToast('Error updating stock status', 'error');
        if (btn) btn.disabled = false;
      }
    }

    async function toggleProductMaintenance(id, currentMaintenance) {
      const nextMaint = !currentMaintenance;
      const btn = document.getElementById(`maint-btn-${id}`);
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Updating...';
      }
      try {
        const res = await fetch('/api/admin/products', {
          method: 'PUT',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, is_maintenance: nextMaint })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          showToast(data.message || 'Failed to update maintenance mode', 'error');
          if (btn) btn.disabled = false;
          return;
        }
        showToast(`Product Maintenance Mode turned ${nextMaint ? 'ON' : 'OFF'}`, 'success');
        await loadAdminProducts();
      } catch (err) {
        showToast('Error updating maintenance mode', 'error');
        if (btn) btn.disabled = false;
      }
    }

    async function setProductFulfillmentMode(id, mode) {
      const valid = ['auto', 'bulk_keys', 'api_key'];
      const targetMode = valid.includes(mode) ? mode : 'auto';
      const labelMap = {
        auto: 'Auto Hybrid (Bulk Keys -> API Fallback)',
        bulk_keys: 'Bulk Keys Only',
        api_key: 'API Key System Only'
      };
      try {
        const res = await fetch('/api/admin/products', {
          method: 'PUT',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, fulfillment_mode: targetMode })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          showToast(data.message || 'Failed to update key system mode', 'error');
          return;
        }
        const prod = (globalProducts || []).find(x => x.id === id);
        if (prod) prod.fulfillment_mode = targetMode;
        showToast(`Key System set to: ${labelMap[targetMode]}`, 'success');
        if (document.getElementById('tab-products')?.classList.contains('active')) {
          await loadAdminProducts();
        }
        if (document.getElementById('tab-keys')?.classList.contains('active')) {
          renderKeysQuickProductsBar();
        }
        if (document.getElementById('tab-supplier-apis')?.classList.contains('active') && typeof renderProductAllPlansMapper === 'function') {
          renderProductAllPlansMapper();
        }
      } catch (err) {
        showToast('Error updating key system mode', 'error');
      }
    }

    function openApiMappingForProduct(productId) {
      if (typeof switchAdminTab === 'function') {
        switchAdminTab('tab-supplier-apis');
      } else {
        document.querySelector('#admin-nav-tabs button[data-tab="tab-supplier-apis"]')?.click();
      }
      setTimeout(async () => {
        await ensureProductsLoaded(false);
        await ensurePlansLoaded(false);
        const mapperSel = document.getElementById('sv-quick-mapper-product');
        if (mapperSel) {
          mapperSel.value = String(productId);
          if (typeof renderProductAllPlansMapper === 'function') renderProductAllPlansMapper();
          mapperSel.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 150);
    }

    async function deleteProduct(id) {
      if (!confirm('Are you sure you want to delete this product? All attached plans and keys will be removed.')) return;
      try {
        const res = await fetch(`/api/admin/products?id=${id}`, { method: 'DELETE', credentials: 'include' });
        const data = await res.json();
        if (!res.ok || !data.success) {
          showToast(data.message || 'Failed to delete product', 'error');
          return;
        }
        showToast(data.message || 'Product deleted successfully', 'success');
        await ensureProductsLoaded(true);
        loadAdminProducts();
        if (typeof loadAdminPlans === 'function') loadAdminPlans();
        if (typeof updateProductDropdowns === 'function') updateProductDropdowns();
        loadDashboardData();
      } catch (err) {
        showToast('Error deleting product', 'error');
      }
    }

    /* ==============================================================
       5. PLANS
       ============================================================== */
    async function loadAdminPlans() {
      const tbody = document.getElementById('admin-plans-tbody');
      try {
        const res = await fetch('/api/admin/plans', { credentials: "include" });
        const data = await res.json();
        globalPlans = data.plans || [];

        if (globalPlans.length === 0) {
          tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding: 2rem;">No plans configured.</td></tr>`;
          return;
        }

        tbody.innerHTML = globalPlans.map(pl => `
          <tr>
            <td>#${pl.id}</td>
            <td><strong>${escapeHtml(pl.product_name)}</strong></td>
            <td>${escapeHtml(pl.plan_name)}</td>
            <td>${pl.days} ${pl.duration_type}</td>
            <td>$${parseFloat(pl.price_usd).toFixed(2)}</td>
            <td>${pl.discount_percent}%</td>
            <td><code>${pl.supplier_variant_id || '-'}</code></td>
            <td><span class="badge badge-undetected">${pl.available_keys || 0}</span></td>
            <td>
              <div style="display: flex; gap: 0.4rem; align-items: center; flex-wrap: wrap;">
                <button class="btn btn-primary btn-sm" onclick="openAddKeysModal(${pl.product_id}, ${pl.id})" style="padding: 4px 8px; font-size: 0.75rem;" title="Bulk import keys for this plan">+ Keys</button>
                <button class="btn btn-outline btn-sm" onclick="openEditPlanModal(${pl.id})" style="border-color: rgba(56, 189, 248, 0.4); color: #38bdf8; padding: 4px 10px; font-size: 0.78rem;">Edit</button>
                <button class="btn btn-outline btn-sm" onclick="deletePlan(${pl.id})" style="color:var(--danger); padding: 4px 10px; font-size: 0.78rem;">Delete</button>
              </div>
            </td>
          </tr>
        `).join('');
      } catch (err) {
        tbody.innerHTML = `<tr><td colspan="9" style="color:var(--danger); text-align:center;">Failed to load plans.</td></tr>`;
      }
    }

    async function openAddPlanModal() {
      document.getElementById('form-add-plan').reset();
      const planSelect = document.getElementById('plan-product-select');
      if (planSelect) planSelect.innerHTML = '<option value="">Loading products...</option>';
      await ensureProductsLoaded(true);
      updateProductDropdowns();
      openModal('modal-add-plan');
    }

    async function handleAddPlanSubmit(e) {
      e.preventDefault();
      const product_id = parseInt(document.getElementById('plan-product-select').value, 10);
      if (!product_id) {
        showToast('Please select a product first', 'warning');
        return;
      }
      const plan_name = document.getElementById('plan-name').value.trim();
      const duration_type = document.getElementById('plan-duration-type').value;
      const days = parseInt(document.getElementById('plan-days').value, 10);
      const price_usd = parseFloat(document.getElementById('plan-price').value);
      const discount_percent = parseFloat(document.getElementById('plan-discount').value || 0);
      const supplier_variant_id = document.getElementById('plan-supplier-variant').value.trim();

      try {
        const res = await fetch('/api/admin/add-plan', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            product_id,
            plan_name,
            duration_type,
            days,
            price_usd,
            discount_percent,
            supplier_variant_id
          })
        });

        const data = await res.json();
        if (!res.ok || !data.success) {
          showToast(data.message || 'Failed to add plan', 'error');
          return;
        }

        showToast('Plan added successfully!', 'success');
        closeModal('modal-add-plan');
        loadAdminPlans();
      } catch (err) {
        showToast('Error adding plan', 'error');
      }
    }

    async function deletePlan(id) {
      if (!confirm('Are you sure you want to delete this plan?')) return;
      await fetch(`/api/admin/plans?id=${id}`, { method: 'DELETE', credentials: 'include' });
      loadAdminPlans();
    }

    function openEditPlanModal(id) {
      const plan = globalPlans.find(p => p.id === id);
      if (!plan) {
        showToast('Plan not found', 'error');
        return;
      }
      document.getElementById('edit-plan-id').value = plan.id;
      document.getElementById('edit-plan-product-name').value = plan.product_name || `Product #${plan.product_id}`;
      document.getElementById('edit-plan-name').value = plan.plan_name || '';
      document.getElementById('edit-plan-duration-type').value = plan.duration_type || 'days';
      document.getElementById('edit-plan-days').value = plan.days || 1;
      document.getElementById('edit-plan-price').value = plan.price_usd || 0;
      document.getElementById('edit-plan-discount').value = plan.discount_percent || 0;
      document.getElementById('edit-plan-supplier-variant').value = plan.supplier_variant_id || '';
      openModal('modal-edit-plan');
    }

    async function handleEditPlanSubmit(e) {
      e.preventDefault();
      const id = parseInt(document.getElementById('edit-plan-id').value, 10);
      if (!id) return;

      const plan_name = document.getElementById('edit-plan-name').value.trim();
      const duration_type = document.getElementById('edit-plan-duration-type').value;
      const days = parseInt(document.getElementById('edit-plan-days').value, 10);
      const price_usd = parseFloat(document.getElementById('edit-plan-price').value);
      const discount_percent = parseFloat(document.getElementById('edit-plan-discount').value || 0);
      const supplier_variant_id = document.getElementById('edit-plan-supplier-variant').value.trim();

      const btn = document.getElementById('btn-update-plan');
      btn.disabled = true;
      btn.textContent = 'Saving...';

      try {
        const res = await fetch('/api/admin/plans', {
          method: 'PUT',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id,
            plan_name,
            duration_type,
            days,
            price_usd,
            discount_percent,
            supplier_variant_id
          })
        });

        const data = await res.json();
        if (!res.ok || !data.success) {
          showToast(data.message || 'Failed to update plan', 'error');
          return;
        }

        showToast('Plan updated successfully!', 'success');
        closeModal('modal-edit-plan');
        loadAdminPlans();
      } catch (err) {
        showToast('Error updating plan: ' + err.message, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Save Plan Changes ';
      }
    }

    /* ==============================================================
       6. LICENSE KEYS
       ============================================================== */
    function renderKeysQuickProductsBar() {
      const stripEl = document.getElementById('keys-quick-products');
      const barEl = document.getElementById('keys-active-product-bar');
      const filterEl = document.getElementById('keys-filter-product');
      if (!stripEl || !globalProducts) return;

      const selectedProd = filterEl ? String(filterEl.value || 'all') : 'all';

      stripEl.innerHTML = [
        `<button type="button" onclick="selectKeysProductFilter('all')" style="text-align:left; padding:0.65rem 0.85rem; border-radius:8px; cursor:pointer; background:${selectedProd === 'all' ? 'rgba(56,189,248,0.18)' : 'rgba(15,23,42,0.55)'}; border:1px solid ${selectedProd === 'all' ? 'rgba(56,189,248,0.7)' : 'rgba(255,255,255,0.08)'}; color:#fff;">
          <div style="font-size:0.82rem; font-weight:700;">All Products (${globalProducts.length})</div>
          <div style="font-size:0.72rem; color:#94a3b8; margin-top:2px;">Click a product card to manage its Bulk Keys</div>
        </button>`,
        ...globalProducts.map(p => {
          const isSel = selectedProd === String(p.id);
          const fMode = String(p.fulfillment_mode || 'auto').toLowerCase();
          const modeLabel = fMode === 'bulk_keys' ? 'BULK ONLY' : (fMode === 'api_key' ? 'API ONLY' : 'AUTO HYBRID');
          const modeColor = fMode === 'bulk_keys' ? '#34d399' : (fMode === 'api_key' ? '#38bdf8' : '#c4b5fd');
          const avail = parseInt(p.available_keys || 0, 10);
          return `<div onclick="selectKeysProductFilter('${p.id}')" style="text-align:left; padding:0.65rem 0.85rem; border-radius:8px; cursor:pointer; transition:all 0.15s; background:${isSel ? 'rgba(16,185,129,0.16)' : 'rgba(15,23,42,0.55)'}; border:1px solid ${isSel ? 'rgba(16,185,129,0.7)' : 'rgba(255,255,255,0.08)'};">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
              <strong style="color:#fff; font-size:0.82rem; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(p.name)}</strong>
              <span style="font-size:0.66rem; font-weight:800; color:${modeColor}; background:rgba(0,0,0,0.35); padding:2px 6px; border-radius:4px;">${modeLabel}</span>
            </div>
            <div style="display:flex; justify-content:space-between; align-items:center; margin-top:4px; font-size:0.72rem; color:#94a3b8;">
              <span>Stock: <strong style="color:${avail > 0 ? '#34d399' : '#fbbf24'};">${avail}</strong></span>
              <span onclick="event.stopPropagation(); openAddKeysModal(${p.id});" style="color:#38bdf8; font-weight:700; text-decoration:underline;">+ Import Keys</span>
            </div>
          </div>`;
        })
      ].join('');

      if (barEl) {
        if (selectedProd === 'all') {
          barEl.style.display = 'none';
        } else {
          const p = globalProducts.find(x => String(x.id) === selectedProd);
          if (!p) {
            barEl.style.display = 'none';
            return;
          }
          const fMode = String(p.fulfillment_mode || 'auto').toLowerCase();
          const btnStyle = (m) => fMode === m
            ? 'background:rgba(56,189,248,0.22); border:1px solid #38bdf8; color:#fff; font-weight:700;'
            : 'background:rgba(8,12,27,0.7); border:1px solid rgba(148,163,184,0.3); color:#94a3b8;';
          barEl.style.display = 'flex';
          barEl.innerHTML = `
            <div>
              <strong style="color:#fff; font-size:0.9rem;">${escapeHtml(p.name)}</strong>
              <span style="margin-left:0.5rem; font-size:0.76rem; color:#94a3b8;">Bulk Stock: <strong style="color:#34d399;">${p.available_keys || 0}</strong> · API Mapped Plans: <strong style="color:#38bdf8;">${p.mapped_plans || 0}/${p.total_plans || 0}</strong></span>
            </div>
            <div style="display:flex; gap:0.45rem; align-items:center; flex-wrap:wrap;">
              <span style="font-size:0.74rem; color:#94a3b8; margin-right:4px;">Delivery System:</span>
              <button type="button" onclick="setProductFulfillmentMode(${p.id}, 'auto')" style="${btnStyle('auto')} padding:4px 10px; border-radius:6px; font-size:0.74rem; cursor:pointer;">Auto Hybrid</button>
              <button type="button" onclick="setProductFulfillmentMode(${p.id}, 'bulk_keys')" style="${btnStyle('bulk_keys')} padding:4px 10px; border-radius:6px; font-size:0.74rem; cursor:pointer;">Bulk Keys Only</button>
              <button type="button" onclick="setProductFulfillmentMode(${p.id}, 'api_key')" style="${btnStyle('api_key')} padding:4px 10px; border-radius:6px; font-size:0.74rem; cursor:pointer;">API Key Only</button>
              <button type="button" class="btn btn-primary btn-sm" onclick="openAddKeysModal(${p.id})">+ Add Bulk Keys</button>
              <button type="button" class="btn btn-outline btn-sm" onclick="openApiMappingForProduct(${p.id})">Map API Plans</button>
            </div>
          `;
        }
      }
    }

    function selectKeysProductFilter(productId) {
      const sel = document.getElementById('keys-filter-product');
      if (sel) sel.value = String(productId);
      renderKeysQuickProductsBar();
      loadAdminKeys();
    }

    async function loadAdminKeys() {
      await ensureProductsLoaded(false);
      renderKeysQuickProductsBar();
      const product_id = document.getElementById('keys-filter-product').value;
      const status = document.getElementById('keys-filter-status').value;
      const search = document.getElementById('keys-search-input').value.trim();
      const tbody = document.getElementById('admin-keys-tbody');

      try {
        const res = await fetch(`/api/admin/keys?product_id=${product_id}&status=${status}&search=${encodeURIComponent(search)}`, { credentials: "include" });
        const data = await res.json();

        if (!data.keys || data.keys.length === 0) {
          tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding: 2rem; color: var(--text-dim);">No license keys found.</td></tr>`;
          return;
        }

        tbody.innerHTML = data.keys.map(k => {
          let statusBadge = '<span class="badge badge-undetected">Available</span>';
          if (k.status === 'sold') statusBadge = '<span class="badge" style="background: rgba(59, 130, 246, 0.2); color: #60a5fa;">Sold</span>';
          if (k.status === 'revoked') statusBadge = '<span class="badge badge-danger">Revoked</span>';

          const orderRef = k.order_code ? `#${escapeHtml(k.order_code)} (${escapeHtml(k.user_name || '')})` : '-';
          const planDisplay = k.plan_name
            ? `<div><strong style="color:#fff;">${escapeHtml(k.plan_name)}</strong> <small style="color:var(--text-dim); display:block;">${k.days} ${k.duration_type}</small></div>`
            : `${k.days} ${k.duration_type}`;

          return `
            <tr>
              <td>#${k.id}</td>
              <td>${escapeHtml(k.product_name)}</td>
              <td><div class="license-key-pill" style="font-size: 0.8rem;">${escapeHtml(k.key_code)}</div></td>
              <td>${planDisplay}</td>
              <td>${statusBadge}</td>
              <td>${orderRef}</td>
              <td>
                ${k.status === 'available' ? `<button class="btn btn-danger btn-sm" onclick="revokeKey(${k.id})">Revoke</button>` : ''}
              </td>
            </tr>
          `;
        }).join('');
      } catch (err) {
        tbody.innerHTML = `<tr><td colspan="7" style="color:var(--danger); text-align:center;">Failed to load keys.</td></tr>`;
      }
    }

    async function openAddKeysModal(preselectedProductId = null, preselectedPlanId = null) {
      document.getElementById('form-add-keys').reset();
      updateImportKeysCounter();

      const prodSelect = document.getElementById('keys-import-product');
      const planSelect = document.getElementById('keys-import-plan');
      const pillsEl = document.getElementById('keys-import-plan-pills');
      if (pillsEl) pillsEl.innerHTML = '';

      if (prodSelect) {
        prodSelect.innerHTML = '<option value="">Loading products...</option>';
        prodSelect.disabled = true;
      }
      if (planSelect) {
        planSelect.innerHTML = '<option value="">-- Choose Product First --</option>';
        planSelect.disabled = true;
      }

      openModal('modal-add-keys');

      // Make sure products and plans are guaranteed to be loaded
      await Promise.all([
        ensureProductsLoaded(true),
        ensurePlansLoaded(true)
      ]);

      if (prodSelect) {
        prodSelect.disabled = false;
        if (globalProducts && globalProducts.length > 0) {
          prodSelect.innerHTML = '<option value="">-- Choose Product --</option>' +
            globalProducts.map(p => {
              const modeTag = p.fulfillment_mode === 'bulk_keys' ? ' [Bulk]' : (p.fulfillment_mode === 'api_key' ? ' [API]' : ' [Auto]');
              return `<option value="${p.id}">${escapeHtml(p.name)} (${escapeHtml(p.category || 'General')})${modeTag}</option>`;
            }).join('');
        } else {
          prodSelect.innerHTML = '<option value="">No products available (Add Product first)</option>';
        }
      }

      if (preselectedProductId) {
        if (prodSelect) prodSelect.value = preselectedProductId;
        onKeysImportProductChange(preselectedPlanId);
      } else {
        onKeysImportProductChange();
      }
    }

    function updateImportKeysCounter() {
      const el = document.getElementById('keys-import-count');
      const txt = document.getElementById('keys-import-text')?.value || '';
      if (!el) return;
      const lines = txt.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      el.textContent = `${lines.length} valid key${lines.length === 1 ? '' : 's'} detected`;
    }

    function selectImportPlanPill(planId) {
      const planSelect = document.getElementById('keys-import-plan');
      if (!planSelect) return;
      planSelect.value = String(planId);
      onKeysImportPlanChange();
    }

    function renderKeysImportPlanPills(plans, selectedPlanId) {
      const pillsEl = document.getElementById('keys-import-plan-pills');
      if (!pillsEl) return;
      if (!plans || plans.length === 0) {
        pillsEl.innerHTML = '';
        return;
      }
      pillsEl.innerHTML = plans.map(pl => {
        const active = String(pl.id) === String(selectedPlanId);
        const price = parseFloat(pl.price_usd || 0).toFixed(2);
        const stock = parseInt(pl.available_keys || 0, 10);
        return `<button type="button" onclick="selectImportPlanPill(${pl.id})" style="text-align:left; padding:0.55rem 0.7rem; border-radius:8px; cursor:pointer; background:${active ? 'rgba(56,189,248,0.2)' : 'rgba(15,23,42,0.65)'}; border:1px solid ${active ? '#38bdf8' : 'rgba(255,255,255,0.1)'}; color:#fff;">
          <div style="font-size:0.8rem; font-weight:700; display:flex; justify-content:space-between; gap:4px;">
            <span>${escapeHtml(pl.plan_name)}</span>
            <span style="color:#38bdf8;">$${price}</span>
          </div>
          <div style="font-size:0.7rem; color:${stock > 0 ? '#34d399' : '#fbbf24'}; margin-top:2px; font-weight:600;">
            ${pl.days} ${pl.duration_type} · Stock: ${stock}
          </div>
        </button>`;
      }).join('');
    }

    function onKeysImportProductChange(preselectedPlanId = null) {
      const prodSelect = document.getElementById('keys-import-product');
      const planSelect = document.getElementById('keys-import-plan');
      const modeBadge = document.getElementById('keys-import-mode-badge');
      const switchBulkCb = document.getElementById('keys-import-switch-bulk');
      if (!planSelect) return;

      const productId = prodSelect ? parseInt(prodSelect.value, 10) : null;
      const prodObj = (globalProducts || []).find(p => p.id === productId);
      if (modeBadge) {
        if (!prodObj) {
          modeBadge.textContent = '';
        } else {
          const fm = prodObj.fulfillment_mode || 'auto';
          modeBadge.textContent = fm === 'bulk_keys' ? 'Mode: Bulk Keys Only' : (fm === 'api_key' ? 'Mode: API Key Only' : 'Mode: Auto Hybrid');
          modeBadge.style.color = fm === 'bulk_keys' ? '#34d399' : (fm === 'api_key' ? '#38bdf8' : '#c4b5fd');
        }
      }
      if (switchBulkCb && prodObj) {
        switchBulkCb.checked = (prodObj.fulfillment_mode === 'bulk_keys');
      }

      if (!productId) {
        planSelect.innerHTML = '<option value="">-- Choose Product First --</option>';
        planSelect.disabled = true;
        renderKeysImportPlanPills([], null);
        return;
      }

      planSelect.disabled = false;
      const plans = (globalPlans || []).filter(pl => pl.product_id === productId);

      if (plans.length === 0) {
        planSelect.innerHTML = '<option value="none">No plans configured for this product (Custom Duration)</option>';
        renderKeysImportPlanPills([], null);
      } else {
        let html = '<option value="">-- Choose Plan --</option>';
        html += plans.map(pl => {
          const price = parseFloat(pl.price_usd || 0).toFixed(2);
          return `<option value="${pl.id}" data-days="${pl.days}" data-duration-type="${pl.duration_type}">${escapeHtml(pl.plan_name)} (${pl.days} ${pl.duration_type} - $${price}) [Stock: ${pl.available_keys ?? 0}]</option>`;
        }).join('');
        html += '<option value="custom">-- Custom Duration (No specific plan) --</option>';
        planSelect.innerHTML = html;

        if (preselectedPlanId) {
          planSelect.value = preselectedPlanId;
          onKeysImportPlanChange();
        } else if (plans.length > 0) {
          planSelect.value = plans[0].id;
          onKeysImportPlanChange();
        } else {
          renderKeysImportPlanPills(plans, null);
        }
      }
    }

    function onKeysImportPlanChange() {
      const planSelect = document.getElementById('keys-import-plan');
      const durationTypeSelect = document.getElementById('keys-import-duration-type');
      const daysInput = document.getElementById('keys-import-days');
      const productId = parseInt(document.getElementById('keys-import-product')?.value || '', 10);
      if (!planSelect) return;

      const selectedOption = planSelect.options[planSelect.selectedIndex];
      if (!selectedOption) return;

      const planVal = planSelect.value;
      if (planVal && planVal !== 'custom' && planVal !== 'none') {
        const days = selectedOption.getAttribute('data-days');
        const durationType = selectedOption.getAttribute('data-duration-type');
        if (days && daysInput) daysInput.value = days;
        if (durationType && durationTypeSelect) durationTypeSelect.value = durationType;
      }
      if (productId) {
        const plans = (globalPlans || []).filter(pl => pl.product_id === productId);
        renderKeysImportPlanPills(plans, planVal);
      }
    }

    async function handleAddKeysSubmit(e) {
      e.preventDefault();
      const product_id = parseInt(document.getElementById('keys-import-product').value, 10);
      const plan_id = document.getElementById('keys-import-plan')?.value || null;
      const duration_type = document.getElementById('keys-import-duration-type')?.value || 'days';
      const days = parseInt(document.getElementById('keys-import-days').value, 10);
      const keys_text = document.getElementById('keys-import-text').value;
      const switch_to_bulk_mode = document.getElementById('keys-import-switch-bulk')?.checked || false;

      if (!product_id) {
        showToast('Please select a product first', 'warning');
        return;
      }

      const btn = document.getElementById('btn-import-keys');
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Importing Keys...';
      }

      try {
        const res = await fetch('/api/admin/add-keys', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ product_id, plan_id, duration_type, days, keys_text, switch_to_bulk_mode })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          showToast(data.message || 'Key import failed', 'error');
          return;
        }

        showToast(data.message, 'success');
        closeModal('modal-add-keys');
        await ensureProductsLoaded(true);
        await ensurePlansLoaded(true);
        loadAdminKeys();
        loadAdminPlans();
        if (document.getElementById('tab-products')?.classList.contains('active')) loadAdminProducts();
        loadDashboardData();
      } catch (err) {
        showToast('Error importing keys: ' + err.message, 'error');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = 'Import License Keys ';
        }
      }
    }

    async function revokeKey(id) {
      if (!confirm('Revoke this key?')) return;
      await fetch('/api/admin/keys', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, status: 'revoked' })
      });
      loadAdminKeys();
      loadDashboardData();
    }

    /* ==============================================================
       6.5. SUPPLIER APIS & VARIANT MAPPINGS
       ============================================================== */
    let globalSupplierApis = [];
    let globalSupplierVariants = [];

    async function ensureSupplierApisLoaded(force = false) {
      if (force || !globalSupplierApis || globalSupplierApis.length === 0) {
        try {
          const res = await fetch('/api/admin/supplier-apis', { credentials: "include" });
          const data = await res.json();
          globalSupplierApis = data.apis || data.supplier_apis || [];
        } catch (e) { }
      }
    }

    async function loadAdminSupplierApis() {
      const tbody = document.getElementById('admin-supplier-apis-tbody');
      try {
        const res = await fetch('/api/admin/supplier-apis', { credentials: "include" });
        const data = await res.json();
        globalSupplierApis = data.apis || [];

        if (globalSupplierApis.length === 0) {
          tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding: 2rem; color: var(--text-dim);">No supplier APIs configured. Click <strong>+ Add Supplier API</strong> above to create one.</td></tr>`;
          return;
        }

        tbody.innerHTML = globalSupplierApis.map(api => {
          const isAct = api.status === 'active';
          return `
          <tr>
            <td>#${api.id}</td>
            <td>
              <strong style="color: #fff; font-size: 0.95rem;">${escapeHtml(api.name)}</strong>
              ${api.notes ? `<div style="font-size: 0.75rem; color: var(--text-dim); margin-top: 0.15rem;">${escapeHtml(api.notes)}</div>` : ''}
            </td>
            <td><span style="font-family: monospace; font-size: 0.8rem; color: var(--text-dim); word-break: break-all;">${escapeHtml(api.api_url)}</span></td>
            <td><span class="badge" style="background: rgba(239, 68, 68, 0.15); color: var(--primary); text-transform: uppercase;">${escapeHtml(api.api_type || 'keylicense')}</span></td>
            <td><code>${escapeHtml(api.api_key ? (api.api_key.length > 14 ? api.api_key.substring(0, 10) + '...' : api.api_key) : '(None / Unset)')}</code></td>
            <td>
              <span class="badge ${isAct ? 'badge-undetected' : 'badge-danger'}">
                ${isAct ? 'ACTIVE' : 'INACTIVE'}
              </span>
            </td>
            <td>
              <div style="display: flex; gap: 0.35rem; flex-wrap: wrap;">
                <button type="button" class="btn btn-outline btn-xs" onclick="testSupplierFromApisTab(${api.id})" title="Test API Connection"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;flex-shrink:0;"><polygon points='13 2 3 14 12 14 11 22 21 10 12 10 13 2'/></svg> Test</button>
                <button type="button" class="btn btn-outline btn-xs" onclick="checkSupplierBalanceFromApisTab(${api.id})" title="Check Live Balance"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;flex-shrink:0;"><line x1='12' y1='1' x2='12' y2='23'/><path d='M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6'/></svg> Balance</button>
                <button type="button" class="btn btn-outline btn-xs" onclick="editSupplierApi(${api.id})">Edit</button>
                <button type="button" class="btn btn-outline btn-xs" onclick="deleteSupplierApi(${api.id})" style="color:var(--danger)">Delete</button>
              </div>
            </td>
          </tr>
        `;
        }).join('');
      } catch (err) {
        tbody.innerHTML = `<tr><td colspan="7" style="color:var(--danger); text-align:center;">Failed to load supplier APIs: ${escapeHtml(err.message)}</td></tr>`;
      }
    }

    function openAddSupplierApiModal() {
      document.getElementById('supplier-api-modal-title').textContent = '+ Add Supplier API';
      const form = document.getElementById('form-supplier-api');
      if (form) form.reset();
      document.getElementById('sapi-id').value = '';
      document.getElementById('sapi-status').value = 'active';
      openModal('modal-supplier-api');
    }

    function editSupplierApi(id) {
      const api = globalSupplierApis.find(a => a.id === id);
      if (!api) return;

      document.getElementById('supplier-api-modal-title').textContent = `Edit Supplier: ${api.name}`;
      document.getElementById('sapi-id').value = api.id;
      document.getElementById('sapi-name').value = api.name || '';
      let apiType = api.api_type || 'keylicense';
      const nameLower = (api.name || '').toLowerCase();
      const urlLower = (api.api_url || '').toLowerCase();
      const keyStr = api.api_key || '';
      if (api.api_type === 'authzen' || nameLower.includes('authzen') || urlLower.includes('authzen') || keyStr.startsWith('sk_')) {
        apiType = 'authzen';
      } else if (api.api_type === 'whitex' || urlLower.includes('whitex.alwaysdata.net')) {
        apiType = 'whitex';
      }
      document.getElementById('sapi-type').value = apiType;
      document.getElementById('sapi-url').value = api.api_url || '';
      document.getElementById('sapi-key').value = api.api_key || '';
      document.getElementById('sapi-notes').value = api.notes || '';
      document.getElementById('sapi-status').value = (api.status === 'inactive' || api.status === 'disabled') ? 'inactive' : 'active';

      openModal('modal-supplier-api');
    }

    async function deleteSupplierApi(id) {
      if (!confirm('Are you sure you want to delete this supplier API?')) return;
      try {
        const res = await fetch(`/api/admin/supplier-apis?id=${id}`, { method: 'DELETE', credentials: 'include' });
        const data = await res.json();
        if (data.success) {
          showToast(data.message || 'Supplier API deleted', 'info');
          await loadAdminSupplierApis();
          await loadSvmDropdowns();
        } else {
          showToast(data.message || 'Failed to delete supplier API', 'error');
        }
      } catch (err) {
        showToast('Failed to delete supplier API', 'error');
      }
    }

    async function handleSupplierApiSubmit(e) {
      e.preventDefault();
      const submitBtn = e.target.querySelector('button[type="submit"]');
      const originalText = submitBtn ? submitBtn.textContent : '';
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Saving... ';
      }

      const id = document.getElementById('sapi-id').value;
      let resolvedApiType = document.getElementById('sapi-type').value;
      const sUrl = document.getElementById('sapi-url').value.trim();
      const sKey = document.getElementById('sapi-key').value.trim();
      const sName = document.getElementById('sapi-name').value.trim();
      if (resolvedApiType === 'authzen' || sName.toLowerCase().includes('authzen') || sUrl.toLowerCase().includes('authzen') || sKey.startsWith('sk_')) {
        resolvedApiType = 'authzen';
      } else if (resolvedApiType === 'whitex' || sUrl.toLowerCase().includes('whitex.alwaysdata.net')) {
        resolvedApiType = 'whitex';
      }

      const rawStatus = document.getElementById('sapi-status').value;
      const status = (rawStatus === 'disabled' || rawStatus === 'inactive') ? 'inactive' : 'active';

      const payload = {
        name: sName,
        api_type: resolvedApiType,
        api_url: sUrl,
        api_key: sKey,
        notes: document.getElementById('sapi-notes').value.trim(),
        status: status
      };

      try {
        let res;
        if (id) {
          payload.id = parseInt(id, 10);
          res = await fetch('/api/admin/supplier-apis', {
            method: 'PUT',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          });
        } else {
          res = await fetch('/api/admin/supplier-apis', {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          });
        }

        const data = await res.json();
        if (!res.ok || !data.success) {
          showToast(data.message || 'Error saving supplier API', 'error');
          return;
        }

        showToast(data.message || 'Supplier API saved successfully!', 'success');
        closeModal('modal-supplier-api');
        const form = document.getElementById('form-supplier-api');
        if (form) form.reset();
        document.getElementById('sapi-id').value = '';

        // Refresh supplier API table and all dropdowns across admin panel
        await loadAdminSupplierApis();
        await loadSvmDropdowns();
      } catch (err) {
        showToast('Network error saving supplier API: ' + err.message, 'error');
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = originalText || 'Save Supplier API ';
        }
      }
    }

    /* Supplier Catalog (from supplier API) */
    let globalSupplierCatalog = [];
    let globalSavedMappings = [];

    function parseSupplierDuration(item) {
      if (!item) return null;
      const explicitType = String(item.duration_type || item.unit || '').trim().toLowerCase();
      const explicitVal = parseInt(item.duration_value || item.duration_hours || 0, 10);
      if (/^h(our|r)?s?$/.test(explicitType) && explicitVal > 0) {
        return { days: explicitVal, duration_type: 'hours', equivDays: explicitVal / 24 };
      }
      if (/^d(ay)?s?$/.test(explicitType) && explicitVal > 0) {
        return { days: explicitVal, duration_type: 'days', equivDays: explicitVal };
      }
      const rawDays = parseInt(item.days || item.duration_days || 0, 10);
      const label = String(item.label || '').toLowerCase();
      if (label) {
        const hrMatch = label.match(/(\d+)\s*(?:hours?|hrs?|h)\b/i);
        if (hrMatch) {
          const h = parseInt(hrMatch[1], 10);
          return { days: h, duration_type: 'hours', equivDays: h / 24 };
        }
        const dayMatch = label.match(/(\d+)\s*(?:days?|d)\b/i);
        if (dayMatch) {
          const d = parseInt(dayMatch[1], 10);
          return { days: d, duration_type: 'days', equivDays: d };
        }
        if (/lifetime|perm/i.test(label)) {
          return { days: 3650, duration_type: 'days', equivDays: 3650 };
        }
      }
      if (rawDays > 0) {
        return { days: rawDays, duration_type: 'days', equivDays: rawDays };
      }
      return null;
    }

    function selectQuickMapperProduct(productId) {
      const sel = document.getElementById('sv-quick-mapper-product');
      if (sel) sel.value = String(productId);
      renderProductAllPlansMapper();
    }

    function renderQuickMapperProductPills() {
      const stripEl = document.getElementById('sv-quick-product-pills');
      const selEl = document.getElementById('sv-quick-mapper-product');
      if (!stripEl || !globalProducts) return;
      const selectedId = selEl ? String(selEl.value || '') : '';

      stripEl.innerHTML = globalProducts.map(p => {
        const isSel = String(p.id) === selectedId;
        const plans = (globalPlans || []).filter(pl => pl.product_id === p.id);
        const mappedCount = plans.filter(pl => (globalSavedMappings || []).some(m => m.plan_id === pl.id && m.is_active !== false)).length;
        const fMode = String(p.fulfillment_mode || 'auto').toLowerCase();
        const modeTag = fMode === 'bulk_keys' ? 'BULK' : (fMode === 'api_key' ? 'API' : 'AUTO');
        const modeColor = fMode === 'bulk_keys' ? '#34d399' : (fMode === 'api_key' ? '#38bdf8' : '#c4b5fd');
        return `<button type="button" onclick="selectQuickMapperProduct(${p.id})" style="padding:0.4rem 0.7rem; border-radius:8px; cursor:pointer; font-size:0.78rem; display:inline-flex; align-items:center; gap:0.45rem; background:${isSel ? 'rgba(56,189,248,0.22)' : 'rgba(15,23,42,0.72)'}; border:1px solid ${isSel ? '#38bdf8' : 'rgba(255,255,255,0.1)'}; color:#fff;">
          <strong style="font-weight:700;">${escapeHtml(p.name)}</strong>
          <span style="font-size:0.65rem; font-weight:800; color:${modeColor};">[${modeTag}]</span>
          <span style="font-size:0.68rem; color:${mappedCount === plans.length && plans.length > 0 ? '#34d399' : '#94a3b8'};">${mappedCount}/${plans.length}</span>
        </button>`;
      }).join('');
    }

    function populateQuickSupplierProductDropdown() {
      const supProdSel = document.getElementById('sv-quick-supplier-product');
      const statusPill = document.getElementById('sv-catalog-status-pill');
      if (statusPill) {
        if (globalSupplierCatalog && globalSupplierCatalog.length > 0) {
          statusPill.textContent = `Catalog Ready: ${globalSupplierCatalog.length} Variants`;
          statusPill.style.color = '#34d399';
          statusPill.style.borderColor = 'rgba(16,185,129,0.4)';
          statusPill.style.background = 'rgba(16,185,129,0.12)';
        } else {
          statusPill.textContent = 'Catalog: Not Synced Yet';
          statusPill.style.color = '#fbbf24';
          statusPill.style.borderColor = 'rgba(245,158,11,0.35)';
          statusPill.style.background = 'rgba(245,158,11,0.12)';
        }
      }
      if (!supProdSel) return;

      const prevVal = supProdSel.value;
      const groups = new Map();
      (globalSupplierCatalog || []).forEach(item => {
        const key = `${item.supplier_id || ''}::${item.product_name || 'Unknown'}`;
        if (!groups.has(key)) {
          groups.set(key, {
            key,
            supplier_id: item.supplier_id || '',
            supplier_name: item.supplier_name || 'Supplier',
            product_name: item.product_name || 'Unknown',
            count: 0
          });
        }
        groups.get(key).count++;
      });

      if (groups.size === 0) {
        supProdSel.innerHTML = '<option value="">-- Sync Supplier Catalog Below First --</option>';
        return;
      }

      supProdSel.innerHTML = '<option value="">-- Pick Supplier Product to Auto-Match --</option>' +
        Array.from(groups.values()).map(g =>
          `<option value="${escapeHtml(g.key)}">[${escapeHtml(g.supplier_name)}] ${escapeHtml(g.product_name)} (${g.count} variants)</option>`
        ).join('');

      if (prevVal && groups.has(prevVal)) supProdSel.value = prevVal;
    }

    function renderProductAllPlansMapper() {
      renderQuickMapperProductPills();
      const prodSel = document.getElementById('sv-quick-mapper-product');
      const container = document.getElementById('sv-quick-mapper-plans-container');
      const modeBar = document.getElementById('sv-quick-mapper-mode-bar');
      if (!container) return;

      const productId = parseInt(prodSel?.value || '', 10);
      const product = (globalProducts || []).find(p => p.id === productId);
      if (!product) {
        if (modeBar) modeBar.innerHTML = '';
        container.innerHTML = '<div style="text-align:center; padding:1.5rem; color:var(--text-dim); border:1px dashed rgba(255,255,255,0.1); border-radius:8px;">Choose a Store Product above to view and map all of its plans at once.</div>';
        return;
      }

      const fMode = String(product.fulfillment_mode || 'auto').toLowerCase();
      if (modeBar) {
        const btnCls = (m) => fMode === m
          ? 'background:rgba(56,189,248,0.22); border:1px solid #38bdf8; color:#fff; font-weight:700;'
          : 'background:rgba(8,12,27,0.75); border:1px solid rgba(148,163,184,0.3); color:#94a3b8;';
        modeBar.innerHTML = `
          <span style="font-size:0.75rem; color:#94a3b8;">Mode:</span>
          <button type="button" onclick="setProductFulfillmentMode(${product.id}, 'auto')" style="${btnCls('auto')} padding:4px 9px; border-radius:6px; font-size:0.74rem; cursor:pointer;">Auto Hybrid</button>
          <button type="button" onclick="setProductFulfillmentMode(${product.id}, 'bulk_keys')" style="${btnCls('bulk_keys')} padding:4px 9px; border-radius:6px; font-size:0.74rem; cursor:pointer;">Bulk Keys (${product.available_keys || 0})</button>
          <button type="button" onclick="setProductFulfillmentMode(${product.id}, 'api_key')" style="${btnCls('api_key')} padding:4px 9px; border-radius:6px; font-size:0.74rem; cursor:pointer;">API Key Only</button>
        `;
      }

      const plans = (globalPlans || []).filter(pl => pl.product_id === productId);
      if (plans.length === 0) {
        container.innerHTML = `<div style="text-align:center; padding:1.25rem; color:#fbbf24; border:1px dashed rgba(245,158,11,0.35); border-radius:8px;">
          This product has no plans yet. Create plans in <strong>Plans &amp; Pricing</strong> first.
        </div>`;
        return;
      }

      const defaultSupId = document.getElementById('sv-catalog-supplier-select')?.value || (globalSupplierApis?.[0]?.id || '');
      const catalogOptsHtml = (globalSupplierCatalog || []).length > 0
        ? '<option value="">-- Pick from Synced Catalog --</option>' + (globalSupplierCatalog || []).map(c =>
          `<option value="${escapeHtml(String(c.supplier_id || ''))}::${escapeHtml(String(c.variant_id))}">#${escapeHtml(String(c.variant_id))} · ${escapeHtml(c.product_name)} (${escapeHtml(c.label)}) - ${escapeHtml(c.price_formatted || '')}</option>`
        ).join('')
        : '<option value="">Sync Catalog Below to Pick</option>';

      const rowsHtml = plans.map(pl => {
        const existingMap = (globalSavedMappings || []).find(m => m.plan_id === pl.id);
        const curVarId = existingMap?.supplier_variant_id || pl.supplier_variant_id || '';
        const curSupId = existingMap?.supplier_api_id || defaultSupId;
        const supOpts = (globalSupplierApis || []).map(a =>
          `<option value="${a.id}" ${String(a.id) === String(curSupId) ? 'selected' : ''}>${escapeHtml(a.name)}</option>`
        ).join('');
        const mapStatusBadge = existingMap
          ? `<span style="font-size:0.72rem; padding:2px 7px; border-radius:999px; background:rgba(16,185,129,0.16); border:1px solid rgba(16,185,129,0.4); color:#34d399; font-weight:700;">Mapped: ${escapeHtml(existingMap.supplier_name || 'API')} #${escapeHtml(existingMap.supplier_variant_id)}</span>`
          : `<span style="font-size:0.72rem; padding:2px 7px; border-radius:999px; background:rgba(245,158,11,0.12); border:1px solid rgba(245,158,11,0.35); color:#fbbf24; font-weight:600;">Not Mapped</span>`;

        return `<tr data-qm-plan-row="${pl.id}">
          <td>
            <strong style="color:#fff;">${escapeHtml(pl.plan_name)}</strong>
            <div style="font-size:0.74rem; color:#94a3b8;">${pl.days} ${escapeHtml(pl.duration_type || 'days')} · <span style="color:#38bdf8;">$${parseFloat(pl.price_usd || 0).toFixed(2)}</span> · Bulk Stock: <strong>${pl.available_keys ?? 0}</strong></div>
          </td>
          <td>${mapStatusBadge}</td>
          <td>
            <select id="qm-row-sup-${pl.id}" class="form-select" style="padding:0.35rem 0.55rem; font-size:0.8rem; min-width:140px;">
              ${supOpts || '<option value="">Default</option>'}
            </select>
          </td>
          <td>
            <div style="display:flex; gap:0.4rem; flex-wrap:wrap;">
              <input type="text" id="qm-row-var-${pl.id}" class="form-input" value="${escapeHtml(curVarId)}" placeholder="Variant ID" style="width:105px; padding:0.35rem 0.55rem; font-family:monospace; font-size:0.82rem;">
              <select class="form-select" onchange="if(this.value) pickCatalogVariantForPlanRow(${pl.id}, this.value)" style="flex:1; min-width:190px; padding:0.35rem 0.55rem; font-size:0.78rem;">
                ${catalogOptsHtml}
              </select>
            </div>
          </td>
          <td>
            <div style="display:flex; gap:0.35rem;">
              <button type="button" class="btn btn-primary btn-sm" onclick="saveSinglePlanMappingFromMatrix(${pl.id})" style="padding:0.3rem 0.65rem; font-size:0.74rem;">Save</button>
              ${existingMap ? `<button type="button" class="btn btn-outline btn-sm" onclick="unmapPlanFromMatrix(${existingMap.id}, ${pl.id})" style="padding:0.3rem 0.55rem; font-size:0.74rem; color:#f87171;">Clear</button>` : ''}
            </div>
          </td>
        </tr>`;
      }).join('');

      container.innerHTML = `
        <div class="table-responsive" style="margin-bottom:0.85rem;">
          <table class="table-custom">
            <thead>
              <tr>
                <th>STORE PLAN</th>
                <th>CURRENT STATUS</th>
                <th>SUPPLIER GATEWAY</th>
                <th>VARIANT ID / PICK FROM CATALOG</th>
                <th style="width:125px;">ACTION</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:0.75rem; padding:0.75rem 1rem; border-radius:8px; background:rgba(15,23,42,0.7); border:1px solid rgba(56,189,248,0.2);">
          <label style="display:flex; align-items:center; gap:0.5rem; font-size:0.84rem; color:#cbd5e1; cursor:pointer;">
            <input type="checkbox" id="sv-matrix-switch-api" ${fMode === 'api_key' ? 'checked' : ''}>
            <span>Switch <strong style="color:#fff;">${escapeHtml(product.name)}</strong> to <strong style="color:#38bdf8;">API Key Only</strong> mode on save</span>
          </label>
          <button type="button" id="btn-sv-matrix-save-all" class="btn btn-primary btn-glow" onclick="saveAllPlanMappingsFromMatrix()">
            Save All Mapped Plans for ${escapeHtml(product.name)}
          </button>
        </div>
      `;
    }

    function pickCatalogVariantForPlanRow(planId, packedVal) {
      const idx = packedVal.indexOf('::');
      if (idx === -1) return;
      const supId = packedVal.slice(0, idx);
      const varId = packedVal.slice(idx + 2);
      const varInput = document.getElementById(`qm-row-var-${planId}`);
      const supSelect = document.getElementById(`qm-row-sup-${planId}`);
      if (varInput) varInput.value = varId;
      if (supSelect && supId) supSelect.value = supId;
    }

    function autoMatchAllPlansFromSupplierProduct() {
      const prodSel = document.getElementById('sv-quick-mapper-product');
      const supProdSel = document.getElementById('sv-quick-supplier-product');
      const productId = parseInt(prodSel?.value || '', 10);
      if (!productId) {
        showToast('Pick a Store Product first.', 'warning');
        return;
      }
      const groupKey = supProdSel?.value || '';
      if (!groupKey || !groupKey.includes('::')) {
        showToast('Pick a Supplier Product from the synced catalog dropdown (click Sync from Supplier first if empty).', 'warning');
        return;
      }

      const sepIdx = groupKey.indexOf('::');
      const supId = groupKey.slice(0, sepIdx);
      const supProdName = groupKey.slice(sepIdx + 2);
      const variants = (globalSupplierCatalog || []).filter(item =>
        String(item.supplier_id || '') === supId && String(item.product_name || 'Unknown') === supProdName
      );
      if (variants.length === 0) {
        showToast('No variants found for selected supplier product.', 'error');
        return;
      }

      const plans = (globalPlans || []).filter(pl => pl.product_id === productId);
      let matchedCount = 0;

      plans.forEach(pl => {
        const plType = String(pl.duration_type || 'days').toLowerCase();
        const plDays = parseInt(pl.days || 0, 10);
        const plEquivDays = plType === 'hours' ? plDays / 24 : plDays;

        let best = variants.find(v => {
          const parsed = parseSupplierDuration(v);
          return parsed && parsed.duration_type === plType && parsed.days === plDays;
        });
        if (!best) {
          best = variants.find(v => {
            const parsed = parseSupplierDuration(v);
            return parsed && Math.abs(parsed.equivDays - plEquivDays) < 0.01;
          });
        }
        if (best) {
          const varInp = document.getElementById(`qm-row-var-${pl.id}`);
          const supSel = document.getElementById(`qm-row-sup-${pl.id}`);
          if (varInp) varInp.value = best.variant_id;
          if (supSel && (best.supplier_id || supId)) supSel.value = best.supplier_id || supId;
          matchedCount++;
        }
      });

      if (matchedCount > 0) {
        showToast(`Auto-matched ${matchedCount} of ${plans.length} plan(s)! Click "Save All" below to apply.`, 'success');
      } else {
        showToast('Could not match durations automatically — pick variants per row from the dropdown.', 'warning');
      }
    }

    async function saveSinglePlanMappingFromMatrix(planId) {
      const storeProductId = parseInt(document.getElementById('sv-quick-mapper-product')?.value || '', 10);
      const variantId = document.getElementById(`qm-row-var-${planId}`)?.value?.trim();
      const supplierApiId = parseInt(document.getElementById(`qm-row-sup-${planId}`)?.value || '', 10) || null;
      const switchMode = document.getElementById('sv-matrix-switch-api')?.checked || false;

      if (!storeProductId || !variantId) {
        showToast('Enter or pick a Variant ID for this plan first.', 'warning');
        return;
      }

      try {
        const res = await fetch('/api/admin/supplier-variants', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            store_product_id: storeProductId,
            store_plan_id: planId,
            supplier_variant_id: variantId,
            supplier_api_id: supplierApiId,
            switch_to_api_mode: switchMode
          })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          showToast(data.message || 'Failed to save mapping', 'error');
          return;
        }
        showToast(data.message || 'Plan mapping saved!', 'success');
        await Promise.all([loadAdminSupplierMappings(), ensureProductsLoaded(true), ensurePlansLoaded(true)]);
        renderProductAllPlansMapper();
        renderSupplierCatalog();
      } catch (err) {
        showToast('Error saving mapping: ' + err.message, 'error');
      }
    }

    async function saveAllPlanMappingsFromMatrix() {
      const storeProductId = parseInt(document.getElementById('sv-quick-mapper-product')?.value || '', 10);
      const switchMode = document.getElementById('sv-matrix-switch-api')?.checked || false;
      const btn = document.getElementById('btn-sv-matrix-save-all');
      if (!storeProductId) return;

      const plans = (globalPlans || []).filter(pl => pl.product_id === storeProductId);
      const mappings = [];
      plans.forEach(pl => {
        const varId = document.getElementById(`qm-row-var-${pl.id}`)?.value?.trim();
        const supId = parseInt(document.getElementById(`qm-row-sup-${pl.id}`)?.value || '', 10) || null;
        if (varId) {
          mappings.push({
            store_product_id: storeProductId,
            store_plan_id: pl.id,
            supplier_variant_id: varId,
            supplier_api_id: supId
          });
        }
      });

      if (mappings.length === 0) {
        showToast('Fill at least one plan Variant ID (or click Auto-Match Durations first).', 'warning');
        return;
      }

      const prevLabel = btn ? btn.textContent : '';
      if (btn) { btn.disabled = true; btn.textContent = `Saving ${mappings.length} mapping(s)...`; }
      try {
        const res = await fetch('/api/admin/supplier-variants', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            store_product_id: storeProductId,
            switch_to_api_mode: switchMode,
            mappings
          })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          showToast(data.message || 'Batch mapping save failed', 'error');
          return;
        }
        showToast(data.message || 'All plan mappings saved!', 'success');
        await Promise.all([loadAdminSupplierMappings(), ensureProductsLoaded(true), ensurePlansLoaded(true)]);
        renderProductAllPlansMapper();
        renderSupplierCatalog();
      } catch (err) {
        showToast('Error saving mappings: ' + err.message, 'error');
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = prevLabel; }
      }
    }

    async function unmapPlanFromMatrix(mappingId, planId) {
      if (!confirm('Remove API variant mapping from this plan?')) return;
      try {
        await fetch(`/api/admin/supplier-variants?id=${mappingId}`, { method: 'DELETE', credentials: 'include' });
        const varInp = document.getElementById(`qm-row-var-${planId}`);
        if (varInp) varInp.value = '';
        showToast('Plan mapping removed', 'info');
        await Promise.all([loadAdminSupplierMappings(), ensureProductsLoaded(true), ensurePlansLoaded(true)]);
        renderProductAllPlansMapper();
        renderSupplierCatalog();
      } catch (err) {
        showToast('Failed to remove mapping', 'error');
      }
    }

    async function loadSupplierCatalog(silent = false) {
      const tbody = document.getElementById('sv-catalog-tbody');
      const btn = document.querySelector('button[onclick="loadSupplierCatalog()"]');
      const searchInput = document.getElementById('sv-catalog-search');
      const supplierSelect = document.getElementById('sv-catalog-supplier-select');
      const supplierId = supplierSelect?.value || '';

      if (btn && !silent) { btn.disabled = true; btn.textContent = ' Syncing...'; }

      try {
        const queryParam = supplierId ? `&supplier_id=${encodeURIComponent(supplierId)}` : '';
        const res = await fetch(`/api/admin/supplier-variants?catalog=1${queryParam}`, { credentials: "include" });
        const data = await res.json();

        if (!data.success && (!data.catalog || data.catalog.length === 0)) {
          if (!silent) showToast(data.message || 'Failed to load supplier catalog', 'error');
          if (tbody) tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding: 2rem; color: var(--danger);">${escapeHtml(data.message)}</td></tr>`;
          populateQuickSupplierProductDropdown();
          return;
        }

        globalSupplierCatalog = data.catalog || [];
        populateQuickSupplierProductDropdown();
        renderProductAllPlansMapper();

        if (globalSupplierCatalog.length === 0) {
          if (tbody) tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding: 2rem; color: var(--text-dim);">No variants found for this supplier.</td></tr>`;
          return;
        }

        renderSupplierCatalog();
        if (!silent) showToast(`Loaded ${globalSupplierCatalog.length} variants from ${data.supplier?.name || 'supplier'}.`, 'success');
      } catch (err) {
        if (tbody) tbody.innerHTML = `<tr><td colspan="8" style="color:var(--danger); text-align:center;">Failed to load supplier catalog: ${escapeHtml(err.message)}</td></tr>`;
        if (!silent) showToast('Error: ' + err.message, 'error');
      } finally {
        if (btn && !silent) { btn.disabled = false; btn.textContent = ' Sync from Supplier'; }
      }
    }

    function renderSupplierCatalog() {
      const tbody = document.getElementById('sv-catalog-tbody');
      if (!tbody) return;
      const searchTerm = document.getElementById('sv-catalog-search')?.value.toLowerCase().trim() || '';

      let catalog = globalSupplierCatalog;
      if (searchTerm) {
        catalog = catalog.filter(item =>
          (item.product_name && item.product_name.toLowerCase().includes(searchTerm)) ||
          (item.variant_id && item.variant_id.toLowerCase().includes(searchTerm)) ||
          (item.supplier_name && item.supplier_name.toLowerCase().includes(searchTerm))
        );
      }

      if (catalog.length === 0) {
        window._renderedSupplierCatalog = [];
        tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding: 2rem; color: var(--text-dim);">No matching variants found.</td></tr>`;
        return;
      }

      window._renderedSupplierCatalog = catalog;
      tbody.innerHTML = catalog.map((item, idx) => {
        const linkedMappings = (globalSavedMappings || []).filter(m => String(m.supplier_variant_id) === String(item.variant_id));
        const mappedPill = linkedMappings.length > 0
          ? `<div style="font-size:0.68rem; color:#34d399; font-weight:700; margin-top:3px;">Mapped: ${escapeHtml(linkedMappings.map(m => `${m.product_name} (${m.plan_name})`).join(', '))}</div>`
          : '';
        return `
        <tr>
          <td style="color: #94a3b8;">${idx + 1}</td>
          <td>
            <div style="display: flex; align-items: center; gap: 0.5rem;">
              <code style="font-family: monospace; font-size: 0.85rem; background: #0d0d15; padding: 0.2rem 0.4rem; border-radius: 4px; border: 1px solid var(--bg-card-border);">${escapeHtml(item.variant_id)}</code>
              <button class="btn btn-outline btn-sm" onclick="quickCopyCatalogVariant(${idx})" style="padding: 0.2rem 0.5rem; font-size: 0.7rem;" title="Copy Variant ID"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;flex-shrink:0;"><rect x='9' y='9' width='13' height='13' rx='2' ry='2'/><path d='M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1'/></svg></button>
            </div>
          </td>
          <td>
            <span class="badge" style="background: rgba(99,102,241,0.15); color: #818cf8; border: 1px solid rgba(99,102,241,0.3); font-size: 0.72rem;">${escapeHtml(item.supplier_name || 'KeyLicense')}</span>
          </td>
          <td>
            <strong style="color: #fff;">${escapeHtml(item.product_name)}</strong>
            <div style="font-size: 0.7rem; color: var(--text-dim);">${escapeHtml(item.source_type)} | ${escapeHtml(item.code_prefix)}</div>
            ${mappedPill}
          </td>
          <td>${escapeHtml(item.label)}</td>
          <td>
            ${(String(item.duration_type || '').toLowerCase() === 'hours' || /hour/i.test(item.label || ''))
            ? `<span class="badge" style="background: rgba(245, 158, 11, 0.16); border: 1px solid rgba(245, 158, 11, 0.45); color: #fbbf24; font-weight: 700; font-size: 0.74rem;">${escapeHtml(item.label)}</span>`
            : escapeHtml(item.label)}
          </td>
          <td style="color: #34d399; font-weight: 600;">${item.price_formatted}</td>
          <td style="color: var(--text-dim);">${item.stock}</td>
          <td style="text-align: center;">
            <button class="btn btn-primary btn-sm" style="padding: 0.28rem 0.65rem; font-size: 0.75rem;" onclick="quickMapCatalogIndex(${idx})">${linkedMappings.length > 0 ? 'Re-Map' : '+ Map'}</button>
          </td>
        </tr>`;
      }).join('');
    }

    function quickCopyCatalogVariant(idx) {
      const item = (window._renderedSupplierCatalog || [])[idx];
      if (item && item.variant_id) copyToClipboard(String(item.variant_id));
    }

    function quickMapCatalogIndex(idx) {
      const item = (window._renderedSupplierCatalog || [])[idx];
      if (!item) return;
      quickMapVariant(item.variant_id, item.supplier_id || '', item.product_name || '', item.label || '');
    }

    async function quickMapVariant(variantId, supplierId, prodName, durLabel = '') {
      // Also pre-fill legacy manual form for completeness
      const varInput = document.getElementById('svm-variant-id');
      const supSelect = document.getElementById('svm-supplier');
      if (varInput) varInput.value = variantId;
      if (supSelect && supplierId) supSelect.value = supplierId;

      await Promise.all([ensureProductsLoaded(false), ensurePlansLoaded(false)]);

      document.getElementById('qm-variant-id').value = variantId;
      document.getElementById('qm-supplier-id').value = supplierId || '';
      document.getElementById('qm-supplier-prod-name').value = prodName || '';
      document.getElementById('qm-duration-label').value = durLabel || '';

      const supName = (globalSupplierApis || []).find(a => String(a.id) === String(supplierId))?.name || 'Supplier';
      const summaryEl = document.getElementById('qm-variant-summary');
      if (summaryEl) {
        summaryEl.innerHTML = `<strong>${escapeHtml(supName)}</strong> · ${escapeHtml(prodName)} · <strong>${escapeHtml(durLabel || 'Variant')}</strong> <code style="margin-left:6px; background:#0d0d15; padding:2px 6px; border-radius:4px;">#${escapeHtml(variantId)}</code>`;
      }

      const prodSel = document.getElementById('qm-store-product');
      const activeMatrixProdId = document.getElementById('sv-quick-mapper-product')?.value || '';
      if (prodSel) {
        // Smart default: match product name or keep current matrix product selected
        const normName = String(prodName || '').toLowerCase().trim();
        const nameMatch = (globalProducts || []).find(p => normName && p.name.toLowerCase().includes(normName.split(/\s+/)[0]));
        const defaultProdId = activeMatrixProdId || (nameMatch ? String(nameMatch.id) : (globalProducts?.[0]?.id ? String(globalProducts[0].id) : ''));

        prodSel.innerHTML = '<option value="">-- Select Store Product --</option>' +
          (globalProducts || []).map(p => `<option value="${p.id}" ${String(p.id) === defaultProdId ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join('');
      }

      renderQuickMapModalPlans();
      openModal('modal-quick-map-picker');
    }

    function renderQuickMapModalPlans() {
      const prodSel = document.getElementById('qm-store-product');
      const plansBox = document.getElementById('qm-plan-buttons');
      const switchCb = document.getElementById('qm-switch-api-mode');
      if (!plansBox) return;

      const productId = parseInt(prodSel?.value || '', 10);
      const product = (globalProducts || []).find(p => p.id === productId);
      if (switchCb && product) {
        switchCb.checked = product.fulfillment_mode === 'api_key';
      }

      if (!productId) {
        plansBox.innerHTML = '<div style="grid-column:1/-1; color:var(--text-dim); font-size:0.8rem;">Choose a store product above.</div>';
        return;
      }

      const plans = (globalPlans || []).filter(pl => pl.product_id === productId);
      if (plans.length === 0) {
        plansBox.innerHTML = '<div style="grid-column:1/-1; color:#fbbf24; font-size:0.8rem;">No plans found for this product.</div>';
        return;
      }

      const targetParsed = parseSupplierDuration({ label: document.getElementById('qm-duration-label')?.value || '' });
      plansBox.innerHTML = plans.map(pl => {
        const plType = String(pl.duration_type || 'days').toLowerCase();
        const plDays = parseInt(pl.days || 0, 10);
        const plEquiv = plType === 'hours' ? plDays / 24 : plDays;
        const isMatch = targetParsed && ((targetParsed.duration_type === plType && targetParsed.days === plDays) || Math.abs(targetParsed.equivDays - plEquiv) < 0.01);
        const existingMap = (globalSavedMappings || []).find(m => m.plan_id === pl.id);

        return `<button type="button" onclick="assignVariantFromQuickModal(${pl.id})" style="text-align:left; padding:0.65rem 0.75rem; border-radius:8px; cursor:pointer; background:${isMatch ? 'rgba(16,185,129,0.2)' : 'rgba(15,23,42,0.75)'}; border:1px solid ${isMatch ? '#10b981' : 'rgba(255,255,255,0.12)'}; color:#fff;">
          <div style="font-size:0.84rem; font-weight:700; display:flex; justify-content:space-between; gap:4px;">
            <span>${escapeHtml(pl.plan_name)}</span>
            ${isMatch ? '<span style="font-size:0.66rem; color:#34d399;">MATCH</span>' : ''}
          </div>
          <div style="font-size:0.72rem; color:#94a3b8; margin-top:2px;">${pl.days} ${pl.duration_type} · $${parseFloat(pl.price_usd || 0).toFixed(2)}</div>
          <div style="font-size:0.68rem; color:${existingMap ? '#38bdf8' : '#64748b'}; margin-top:3px;">${existingMap ? `Currently #${escapeHtml(existingMap.supplier_variant_id)}` : 'Click to map now'}</div>
        </button>`;
      }).join('');
    }

    async function assignVariantFromQuickModal(planId) {
      const storeProductId = parseInt(document.getElementById('qm-store-product')?.value || '', 10);
      const variantId = document.getElementById('qm-variant-id')?.value?.trim();
      const supplierId = parseInt(document.getElementById('qm-supplier-id')?.value || '', 10) || null;
      const switchMode = document.getElementById('qm-switch-api-mode')?.checked || false;

      if (!storeProductId || !planId || !variantId) return;

      try {
        const res = await fetch('/api/admin/supplier-variants', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            store_product_id: storeProductId,
            store_plan_id: planId,
            supplier_variant_id: variantId,
            supplier_api_id: supplierId,
            switch_to_api_mode: switchMode
          })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          showToast(data.message || 'Mapping failed', 'error');
          return;
        }
        showToast(data.message || 'Mapped successfully!', 'success');
        closeModal('modal-quick-map-picker');

        // Keep matrix synced to this product
        const matrixProd = document.getElementById('sv-quick-mapper-product');
        if (matrixProd) matrixProd.value = String(storeProductId);

        await Promise.all([loadAdminSupplierMappings(), ensureProductsLoaded(true), ensurePlansLoaded(true)]);
        renderProductAllPlansMapper();
        renderSupplierCatalog();
      } catch (err) {
        showToast('Error mapping variant: ' + err.message, 'error');
      }
    }

    async function autoMapPairFromQuickModal() {
      const storeProductId = parseInt(document.getElementById('qm-store-product')?.value || '', 10);
      const supId = document.getElementById('qm-supplier-id')?.value || '';
      const supProdName = document.getElementById('qm-supplier-prod-name')?.value || '';
      const switchMode = document.getElementById('qm-switch-api-mode')?.checked || false;
      const btn = document.getElementById('btn-qm-map-all');

      if (!storeProductId || !supProdName) {
        showToast('Select a Store Product first.', 'warning');
        return;
      }

      const variants = (globalSupplierCatalog || []).filter(item =>
        String(item.supplier_id || '') === String(supId) && String(item.product_name || '') === String(supProdName)
      );
      const plans = (globalPlans || []).filter(pl => pl.product_id === storeProductId);
      const mappings = [];

      plans.forEach(pl => {
        const plType = String(pl.duration_type || 'days').toLowerCase();
        const plDays = parseInt(pl.days || 0, 10);
        const plEquiv = plType === 'hours' ? plDays / 24 : plDays;
        let best = variants.find(v => {
          const p = parseSupplierDuration(v);
          return p && p.duration_type === plType && p.days === plDays;
        });
        if (!best) {
          best = variants.find(v => {
            const p = parseSupplierDuration(v);
            return p && Math.abs(p.equivDays - plEquiv) < 0.01;
          });
        }
        if (best) {
          mappings.push({
            store_product_id: storeProductId,
            store_plan_id: pl.id,
            supplier_variant_id: best.variant_id,
            supplier_api_id: supId ? parseInt(supId, 10) : null
          });
        }
      });

      if (mappings.length === 0) {
        showToast('No matching plan durations found automatically. Click individual plan card above instead.', 'warning');
        return;
      }

      if (btn) { btn.disabled = true; btn.textContent = `Mapping ${mappings.length} plans...`; }
      try {
        const res = await fetch('/api/admin/supplier-variants', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            store_product_id: storeProductId,
            switch_to_api_mode: switchMode,
            mappings
          })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          showToast(data.message || 'Auto-map failed', 'error');
          return;
        }
        showToast(data.message || 'All matching plans mapped!', 'success');
        closeModal('modal-quick-map-picker');
        const matrixProd = document.getElementById('sv-quick-mapper-product');
        if (matrixProd) matrixProd.value = String(storeProductId);
        await Promise.all([loadAdminSupplierMappings(), ensureProductsLoaded(true), ensurePlansLoaded(true)]);
        renderProductAllPlansMapper();
        renderSupplierCatalog();
      } catch (err) {
        showToast('Error: ' + err.message, 'error');
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = 'Auto-Map ALL Durations of This Supplier Product -> Selected Store Product'; }
      }
    }

    document.getElementById('sv-catalog-search')?.addEventListener('input', renderSupplierCatalog);

    /* Saved Mappings List */
    async function loadAdminSupplierMappings() {
      const tbody = document.getElementById('sv-mappings-tbody');
      try {
        console.log('[SVC] Loading mappings...');
        const res = await fetch('/api/admin/supplier-variants', { credentials: "include" });
        const data = await res.json();
        globalSavedMappings = data.mappings || [];
        renderAdminSupplierMappings();
        renderQuickMapperProductPills();
      } catch (err) {
        console.error('[SVC] Error loading mappings:', err);
        tbody.innerHTML = `<tr><td colspan="8" style="color:var(--danger); text-align:center;">Failed to load mappings: ${err.message}</td></tr>`;
      }
    }

    function filterAdminSupplierMappings() {
      renderAdminSupplierMappings();
    }

    function renderAdminSupplierMappings() {
      const tbody = document.getElementById('sv-mappings-tbody');
      if (!tbody) return;

      const filterVal = document.getElementById('sv-mappings-filter-supplier')?.value || 'all';
      const searchQ = document.getElementById('sv-mappings-search')?.value.toLowerCase().trim() || '';
      let mappings = globalSavedMappings;

      if (filterVal !== 'all') {
        mappings = mappings.filter(m => String(m.supplier_api_id) === filterVal || String(m.supplier_name) === filterVal);
      }
      if (searchQ) {
        mappings = mappings.filter(m =>
          String(m.product_name || '').toLowerCase().includes(searchQ) ||
          String(m.plan_name || '').toLowerCase().includes(searchQ) ||
          String(m.supplier_variant_id || '').toLowerCase().includes(searchQ) ||
          String(m.supplier_product_name || '').toLowerCase().includes(searchQ)
        );
      }

      if (mappings.length === 0) {
        tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding: 2rem; color: var(--text-dim);">No mappings found for current filter.</td></tr>`;
        return;
      }

      tbody.innerHTML = mappings.map(m => {
        const pm = String(m.product_fulfillment_mode || 'auto').toLowerCase();
        const pmBadge = pm === 'bulk_keys'
          ? '<span style="font-size:0.65rem; color:#34d399; border:1px solid rgba(16,185,129,0.35); padding:1px 5px; border-radius:4px; margin-left:6px;">BULK ONLY</span>'
          : (pm === 'api_key'
            ? '<span style="font-size:0.65rem; color:#38bdf8; border:1px solid rgba(56,189,248,0.35); padding:1px 5px; border-radius:4px; margin-left:6px;">API ONLY</span>'
            : '<span style="font-size:0.65rem; color:#c4b5fd; border:1px solid rgba(139,92,246,0.35); padding:1px 5px; border-radius:4px; margin-left:6px;">AUTO</span>');
        return `
        <tr>
          <td>
            <strong style="color: #fff;">${escapeHtml(m.product_name || 'Unknown Product')}</strong>${pmBadge}
            <div style="font-size: 0.78rem; color: var(--primary);">${escapeHtml(m.plan_name || 'Unknown Plan')} (${m.days || m.supplier_plan_days || '?'} ${m.duration_type || 'days'})</div>
          </td>
          <td>
            <span class="badge" style="background: rgba(99,102,241,0.18); color: #818cf8; border: 1px solid rgba(99,102,241,0.3); font-size: 0.72rem;">${escapeHtml(m.supplier_name || 'KeyLicense')}</span>
          </td>
          <td><code>${escapeHtml(m.supplier_variant_id || '-')}</code></td>
          <td>${escapeHtml(m.supplier_product_name || '<em style="color:var(--text-dim)">Not synced</em>')}</td>
          <td>${escapeHtml(m.supplier_plan_label || (m.supplier_plan_days ? m.supplier_plan_days + ' Days' : '-'))}</td>
          <td>${(() => {
            const dVal = parseInt(m.supplier_plan_days || m.days || 0, 10);
            const dUnit = String(m.duration_type || 'days').toLowerCase() === 'hours'
              ? (dVal === 1 ? 'Hour' : 'Hours')
              : (dVal === 1 ? 'Day' : 'Days');
            const label = m.supplier_plan_label || (dVal ? `${dVal} ${dUnit}` : '-');
            return /hour/i.test(label)
              ? `<span class="badge" style="background: rgba(245, 158, 11, 0.16); border: 1px solid rgba(245, 158, 11, 0.45); color: #fbbf24; font-weight: 700; font-size: 0.74rem;">${escapeHtml(label)}</span>`
              : escapeHtml(label);
          })()}</td>
          <td style="text-align: center;">
            <label style="display: flex; align-items: center; justify-content: center; gap: 0.5rem; cursor: pointer;">
              <input type="checkbox" ${m.auto_delivery ? 'checked' : ''} onchange="toggleAutoDelivery(${m.id}, this.checked)">
            </label>
          </td>
          <td style="text-align: center;">
            <span class="badge ${m.is_active ? 'badge-undetected' : 'badge-danger'}">
              ${m.is_active ? 'Active' : 'Inactive'}
            </span>
          </td>
          <td>
            <div style="display: flex; gap: 0.4rem;">
              <button class="btn btn-outline btn-sm" onclick="editSvmMapping(${m.id})">Edit</button>
              <button class="btn btn-outline btn-sm" style="color: var(--danger)" onclick="deleteSvmMapping(${m.id})">Delete</button>
            </div>
          </td>
        </tr>`;
      }).join('');
    }

    async function loadSvmDropdowns() {
      console.log('[SVC] Loading dropdown data...');
      await ensureProductsLoaded(true);
      await loadAdminPlans();
      await ensureSupplierApisLoaded(true);
      console.log('[SVC] Products loaded:', globalProducts?.length, 'Plans loaded:', globalPlans?.length, 'APIs:', globalSupplierApis?.length);

      // Populate Supplier dropdowns
      const catSupplierSelect = document.getElementById('sv-catalog-supplier-select');
      const formSupplierSelect = document.getElementById('svm-supplier');
      const filterSupplierSelect = document.getElementById('sv-mappings-filter-supplier');

      if (catSupplierSelect) {
        if (globalSupplierApis && globalSupplierApis.length > 0) {
          const prevCat = catSupplierSelect.value;
          catSupplierSelect.innerHTML = globalSupplierApis.map((a, idx) =>
            `<option value="${a.id}" ${(prevCat && String(a.id) === String(prevCat)) || (!prevCat && (idx === 0 || a.is_active)) ? 'selected' : ''}>${escapeHtml(a.name)} (${escapeHtml(a.api_type)})</option>`
          ).join('');
        } else {
          catSupplierSelect.innerHTML = '<option value="">-- No Suppliers Configured --</option>';
        }
      }

      if (formSupplierSelect) {
        if (globalSupplierApis && globalSupplierApis.length > 0) {
          formSupplierSelect.innerHTML = '<option value="">-- Select Supplier Gateway --</option>' +
            globalSupplierApis.map(a => `<option value="${a.id}">${escapeHtml(a.name)} (${escapeHtml(a.api_type)})</option>`).join('');
          if (globalSupplierApis[0]) formSupplierSelect.value = globalSupplierApis[0].id;
        } else {
          formSupplierSelect.innerHTML = '<option value="">-- No Suppliers Configured --</option>';
        }
      }

      if (filterSupplierSelect) {
        if (globalSupplierApis && globalSupplierApis.length > 0) {
          filterSupplierSelect.innerHTML = '<option value="all">All Suppliers</option>' +
            globalSupplierApis.map(a => `<option value="${a.id}">${escapeHtml(a.name)}</option>`).join('');
        } else {
          filterSupplierSelect.innerHTML = '<option value="all">All Suppliers</option>';
        }
      }

      // Populate product dropdown (both manual form & fast all-plans matrix)
      const productSelect = document.getElementById('svm-store-product');
      if (productSelect) {
        productSelect.innerHTML = '<option value="">-- Select Store Product --</option>' +
          (globalProducts || []).map(p => `<option value="${p.id}">${escapeHtml(p.name)}</option>`).join('');
        if (globalProducts.length === 0) {
          productSelect.innerHTML += '<option value="" disabled style="color: var(--danger);">No products found - check Admin > Products</option>';
        }
      }

      const quickMapperSel = document.getElementById('sv-quick-mapper-product');
      if (quickMapperSel) {
        const prevQProd = quickMapperSel.value;
        quickMapperSel.innerHTML = '<option value="">-- Select Store Product --</option>' +
          (globalProducts || []).map(p => `<option value="${p.id}">${escapeHtml(p.name)} (${escapeHtml(p.category || 'General')})</option>`).join('');
        if (prevQProd && (globalProducts || []).some(p => String(p.id) === String(prevQProd))) {
          quickMapperSel.value = prevQProd;
        } else if (globalProducts && globalProducts.length > 0) {
          quickMapperSel.value = String(globalProducts[0].id);
        }
      }
      renderProductAllPlansMapper();

      // Reset plan dropdown
      const planSelect = document.getElementById('svm-store-plan');
      if (planSelect) {
        planSelect.innerHTML = '<option value="">-- Select Store Product First --</option>';
        planSelect.disabled = true;
      }

      // Auto-sync catalog silently on first visit so 1-click Auto-Match is ready right away
      if (globalSupplierCatalog.length === 0 && catSupplierSelect?.value) {
        loadSupplierCatalog(true);
      } else {
        populateQuickSupplierProductDropdown();
      }
    }

    function populateSvmPlans(selectedPlanId = null) {
      console.log('[SVC] populateSvmPlans called, selectedPlanId:', selectedPlanId);
      const prodEl = document.getElementById('svm-store-product');
      const planSelect = document.getElementById('svm-store-plan');
      const planError = document.getElementById('svm-plan-error');
      if (!prodEl || !planSelect) return;

      const productId = parseInt(prodEl.value, 10);
      console.log('[SVC] productId:', productId, 'globalPlans:', globalPlans?.length);

      if (!productId) {
        planSelect.innerHTML = '<option value="">-- Select Store Product First --</option>';
        planSelect.disabled = true;
        if (planError) { planError.style.display = 'none'; }
        return;
      }

      planSelect.disabled = false;
      const filteredPlans = (globalPlans || []).filter(p => p.product_id === productId);
      console.log('[SVC] Filtered plans:', filteredPlans.length, 'for product', productId);

      if (filteredPlans.length === 0) {
        planSelect.innerHTML = '<option value="">No plans for selected product</option>';
        if (planError) {
          planError.textContent = 'No plans found for this product. Check Admin > Plans & Pricing.';
          planError.style.display = 'block';
        }
        return;
      }

      if (planError) { planError.style.display = 'none'; }

      planSelect.innerHTML = '<option value="">-- Select Store Plan --</option>' +
        filteredPlans.map(p => `<option value="${p.id}">${escapeHtml(p.plan_name)} (${p.days} ${p.duration_type} - $${p.price_usd})</option>`).join('');

      if (selectedPlanId) {
        planSelect.value = selectedPlanId;
      }
    }

    async function handleSvmMappingSubmit(e) {
      if (e) {
        e.preventDefault();
        e.stopPropagation();
      }

      const storeProductEl = document.getElementById('svm-store-product');
      const storePlanEl = document.getElementById('svm-store-plan');
      const variantIdEl = document.getElementById('svm-variant-id');
      const supplierSelectEl = document.getElementById('svm-supplier');
      const btn = document.getElementById('btn-svm-save') || e?.target?.querySelector('button[type="submit"]');

      const storeProductId = parseInt(storeProductEl?.value, 10);
      const storePlanId = parseInt(storePlanEl?.value, 10);
      const variantId = variantIdEl?.value?.trim();
      const supplierApiId = parseInt(supplierSelectEl?.value, 10) || null;

      if (!storeProductId || !storePlanId || !variantId) {
        showToast('Please select a Product, a Plan, and enter a Variant ID.', 'error');
        return false;
      }

      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Saving Mapping... ';
      }

      try {
        const payload = {
          store_product_id: storeProductId,
          store_plan_id: storePlanId,
          supplier_variant_id: variantId,
          supplier_api_id: supplierApiId
        };

        console.log('[SVC] Saving mapping:', payload);
        const res = await fetch('/api/admin/supplier-variants', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });

        let data;
        try {
          data = await res.json();
        } catch (jsonErr) {
          data = { success: false, message: `Server error (${res.status})` };
        }
        console.log('[SVC] Save response:', data);
        if (!res.ok || !data.success) {
          showToast(data.message || 'Error saving mapping', 'error');
          return false;
        }

        showToast(data.message || 'Mapping saved successfully! ', 'success');

        // Reset variant input so another can be added quickly
        if (variantIdEl) variantIdEl.value = '';

        // Refresh mappings, matrix, and catalog view cleanly without wiping search
        await Promise.all([loadAdminSupplierMappings(), ensurePlansLoaded(true)]);
        renderProductAllPlansMapper();
        renderSupplierCatalog();
      } catch (err) {
        console.error('[SVC] Save error:', err);
        showToast('Error: ' + err.message, 'error');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = 'Save Mapping ';
        }
      }
      return false;
    }

    async function openSvmMappingModal(mapping) {
      if (!mapping) return;
      const durVal = parseInt(mapping.days || mapping.supplier_plan_days || 1, 10);
      const durUnit = String(mapping.duration_type || 'days').toLowerCase() === 'hours'
        ? (durVal === 1 ? 'Hour' : 'Hours')
        : (durVal === 1 ? 'Day' : 'Days');
      document.getElementById('svm-modal-edit-id').value = mapping.id;
      document.getElementById('svm-modal-product-display').value = `${mapping.product_name} (ID: ${mapping.product_id})`;
      document.getElementById('svm-modal-plan-display').value = `${mapping.plan_name} (${mapping.days || mapping.supplier_plan_days} Days - $${mapping.price_usd || mapping.supplier_plan_price})`;
      document.getElementById('svm-modal-plan-display').value = `${mapping.plan_name} (${durVal} ${durUnit} - $${mapping.price_usd || mapping.supplier_plan_price})`;
      document.getElementById('svm-modal-variant-id').value = mapping.supplier_variant_id;
      openModal('modal-sv-mapping');
    }

    async function handleModalSvmMappingSubmit(e) {
      if (e) {
        e.preventDefault();
        e.stopPropagation();
      }

      const editId = document.getElementById('svm-modal-edit-id')?.value;
      const variantId = document.getElementById('svm-modal-variant-id')?.value?.trim();
      const btn = document.getElementById('btn-svm-modal-save');

      if (!editId || !variantId) {
        showToast('Variant ID is required.', 'error');
        return false;
      }

      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Updating... ';
      }

      try {
        const res = await fetch('/api/admin/supplier-variants', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            id: editId,
            supplier_variant_id: variantId
          })
        });

        let data;
        try {
          data = await res.json();
        } catch (jsonErr) {
          data = { success: false, message: `Server error (${res.status})` };
        }
        if (!res.ok || !data.success) {
          showToast(data.message || 'Error updating mapping', 'error');
          return false;
        }

        showToast(data.message || 'Mapping updated successfully! ', 'success');
        closeModal('modal-sv-mapping');
        await Promise.all([loadAdminSupplierMappings(), ensurePlansLoaded(true)]);
        renderProductAllPlansMapper();
        renderSupplierCatalog();
      } catch (err) {
        showToast('Error: ' + err.message, 'error');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = 'Update Mapping ';
        }
      }
      return false;
    }

    async function editSvmMapping(id) {
      try {
        const res = await fetch('/api/admin/supplier-variants', { credentials: "include" });
        const data = await res.json();
        const mapping = (data.mappings || []).find(m => m.id == id);
        if (mapping) openSvmMappingModal(mapping);
      } catch (err) {
        showToast('Failed to load mapping', 'error');
      }
    }

    async function deleteSvmMapping(id) {
      if (!confirm('Delete this mapping?')) return;
      try {
        await fetch(`/api/admin/supplier-variants?id=${id}`, { method: 'DELETE', credentials: 'include' });
        showToast('Mapping deleted', 'info');
        await Promise.all([loadAdminSupplierMappings(), ensurePlansLoaded(true)]);
        renderProductAllPlansMapper();
        renderSupplierCatalog();
      } catch (err) {
        showToast('Failed to delete mapping', 'error');
      }
    }

    function toggleAutoDelivery(id, enabled) {
      fetch('/api/admin/supplier-variants', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, auto_delivery: enabled })
      }).then(() => loadAdminSupplierMappings());
    }

    /* ==============================================================
       7. USERS & RESELLERS
       ============================================================== */
    async function loadAdminUsers() {
      const type = document.getElementById('users-filter-type').value;
      const search = document.getElementById('users-search-input').value.trim();
      const tbody = document.getElementById('admin-users-tbody');

      try {
        const res = await fetch(`/api/admin/users?user_type=${type}&search=${encodeURIComponent(search)}`, { credentials: "include" });
        const data = await res.json();

        if (!data.users || data.users.length === 0) {
          tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding: 2rem;">No users found.</td></tr>`;
          return;
        }

        tbody.innerHTML = data.users.map((u, idx) => {
          const userSeq = u.user_seq || (data.users.length - idx);
          const isReseller = u.user_type === 'reseller';
          const isActive = u.status === 'active';

          const isApiOn = u.api_access_enabled !== false;
          const typeBadge = isReseller
            ? `<div style="display: flex; flex-direction: column; gap: 4px; align-items: center;">
                 <span class="user-type-badge-reseller"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;flex-shrink:0;"><path d='M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'/></svg> RESELLER</span>
                 ${isApiOn
              ? '<span class="badge" style="background: rgba(52, 211, 153, 0.15); border: 1px solid #34d399; color: #34d399; font-size: 0.68rem; padding: 2px 6px; font-weight: 800;"><svg width=\"14\" height=\"14\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" style=\"display:inline-block;vertical-align:-2px;flex-shrink:0;\"><polygon points=\'13 2 3 14 12 14 11 22 21 10 12 10 13 2\'/></svg> API: ON <span style=\"display:inline-block;width:8px;height:8px;border-radius:50%;background:#10b981;vertical-align:middle;flex-shrink:0;\"></span></span>'
              : '<span class="badge" style="background: rgba(239, 68, 68, 0.15); border: 1px solid #f87171; color: #f87171; font-size: 0.68rem; padding: 2px 6px; font-weight: 800;"><svg width=\"14\" height=\"14\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" style=\"display:inline-block;vertical-align:-2px;flex-shrink:0;\"><polygon points=\'13 2 3 14 12 14 11 22 21 10 12 10 13 2\'/></svg> API: OFF <span style=\"display:inline-block;width:8px;height:8px;border-radius:50%;background:#ef4444;vertical-align:middle;flex-shrink:0;\"></span></span>'}
               </div>`
            : '<span class="user-type-badge-customer"><svg width=\"14\" height=\"14\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" style=\"display:inline-block;vertical-align:-2px;flex-shrink:0;\"><path d=\'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2\'/><circle cx=\'12\' cy=\'7\' r=\'4\'/></svg> CUSTOMER</span>';

          const apiToggleBtn = isReseller
            ? `<button type="button" class="btn btn-outline btn-sm" onclick="toggleUserResellerApi('${u.id}', ${isApiOn})" style="font-size: 0.72rem; padding: 2px 6px; border-color: ${isApiOn ? '#f87171' : '#34d399'}; color: ${isApiOn ? '#f87171' : '#34d399'}; white-space: nowrap;" title="${isApiOn ? 'Turn API OFF for this client' : 'Turn API ON for this client'}">
                 ${isApiOn ? ' API Off ' : ' API On '}
               </button>`
            : '';

          const tierActionBtn = isReseller
            ? `<button type="button" class="btn-action-reseller" onclick="editUserTier('${u.id}', '${u.user_type}', ${u.reseller_discount || 0})"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;flex-shrink:0;"><path d='M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7'/><path d='M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z'/></svg> Edit Tier</button>`
            : `<button type="button" class="btn-action-reseller" onclick="promoteToReseller('${u.id}', '${escapeHtml(u.name)}')"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;flex-shrink:0;"><path d='M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'/></svg> Make Reseller</button>`;

          const statusBtn = isActive
            ? `<button type="button" class="btn-action-block" onclick="setUserStatus('${u.id}', 'blocked')">Block</button>`
            : `<button type="button" class="btn-action-unblock" onclick="setUserStatus('${u.id}', 'active')">Unblock</button>`;

          return `
            <tr>
              <td style="color: #94a3b8; font-weight: 600;">#${userSeq}</td>
              <td><strong style="color: #ffffff; font-weight: 700; font-size: 0.95rem;">${escapeHtml(u.name)}</strong></td>
              <td style="color: #cbd5e1; font-size: 0.88rem;">${escapeHtml(u.email)}</td>
              <td style="color: #cbd5e1; font-size: 0.88rem;">${escapeHtml(u.phone || '-')}</td>
              <td style="text-align: center;">${typeBadge}</td>
              <td style="color: #ef4444; font-weight: 700; font-size: 0.95rem;">Rs ${parseFloat(u.wallet_balance || 0).toLocaleString()}</td>
              <td>
                <span style="display: inline-flex; align-items: center; gap: 8px; font-size: 0.88rem; color: #f8fafc;">
                  <span class="prod-status-dot ${isActive ? 'active' : 'hidden'}"></span>
                  ${isActive ? 'Active' : 'Blocked'}
                </span>
              </td>
              <td>
                <div style="display: flex; flex-direction: column; gap: 6px;">
                  <div style="display: flex; gap: 6px; align-items: center; flex-wrap: wrap;">
                    ${tierActionBtn}
                    ${apiToggleBtn}
                    ${statusBtn}
                  </div>
                  <div>
                    <button type="button" class="btn-action-wallet" onclick="openWalletAdjustModal('${u.id}', '${escapeHtml(u.name)}', ${parseFloat(u.wallet_balance || 0)})"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;flex-shrink:0;"><line x1='12' y1='1' x2='12' y2='23'/><path d='M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6'/></svg> Wallet</button>
                  </div>
                </div>
              </td>
            </tr>
          `;
        }).join('');
      } catch (err) {
        tbody.innerHTML = `<tr><td colspan="8" style="color:var(--danger); text-align:center;">Failed to load users.</td></tr>`;
      }
    }

    async function setUserStatus(id, status) {
      const actionText = status === 'blocked' ? 'block' : 'unblock';
      if (!confirm(`Are you sure you want to ${actionText} this user?`)) return;
      try {
        const res = await fetch('/api/admin/users', {
          method: 'PUT',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, status })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          showToast(data.message || 'Failed to update user status', 'error');
          return;
        }
        showToast(`User ${status === 'blocked' ? 'blocked' : 'unblocked'} successfully!`, 'success');
        loadAdminUsers();
      } catch (err) {
        showToast('Error updating user status', 'error');
      }
    }

    async function promoteToReseller(id, name) {
      const disc = prompt(`Enter reseller discount percentage for ${name} (e.g. 10):`, '10');
      if (disc === null) return;
      const numDisc = parseFloat(disc);
      if (isNaN(numDisc) || numDisc < 0 || numDisc > 100) {
        showToast('Please enter a valid percentage between 0 and 100', 'warning');
        return;
      }
      try {
        const res = await fetch('/api/admin/users', {
          method: 'PUT',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, user_type: 'reseller', reseller_discount: numDisc, api_access_enabled: true })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          showToast(data.message || 'Failed to update user tier', 'error');
          return;
        }
        showToast(`${name} upgraded to Reseller (${numDisc}% off) & API access turned ON! `, 'success');
        loadAdminUsers();
        if (typeof loadAdminResellerApi === 'function') loadAdminResellerApi();
      } catch (err) {
        showToast('Error upgrading user tier', 'error');
      }
    }

    async function editUserTier(id, currentType, currentDisc) {
      const newType = prompt('Enter user tier (customer or reseller):', currentType);
      if (!newType) return;
      const newDisc = prompt('Enter reseller discount percentage (0 to 100):', currentDisc);
      if (newDisc === null) return;

      try {
        const res = await fetch('/api/admin/users', {
          method: 'PUT',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, user_type: newType.trim().toLowerCase(), reseller_discount: parseFloat(newDisc) || 0 })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          showToast(data.message || 'Failed to update user tier', 'error');
          return;
        }
        showToast('User tier updated successfully!', 'success');
        loadAdminUsers();
      } catch (err) {
        showToast('Error updating user tier', 'error');
      }
    }

    /* ==============================================================
       8. RESELLER PRICES & PLAN MATRIX ENGINE
       ============================================================== */
    let allResellersList = [];
    let allPlansCatalog = [];
    let currentSelectedResellerId = null;
    let currentMatrixPlans = [];
    let allActiveOverridesList = [];

    async function loadAdminResellerPrices() {
      const tbody = document.getElementById('admin-reseller-prices-tbody');
      try {
        const res = await fetch('/api/admin/reseller-prices', { credentials: "include" });
        const data = await res.json();

        allResellersList = data.resellers || [];
        allPlansCatalog = data.plans || [];
        allActiveOverridesList = data.reseller_prices || [];

        // 1. Render Reseller Dropdown in Step 1
        renderResellerDropdown(currentSelectedResellerId);

        // 2. Render Modal Reseller & Product Dropdowns
        populateModalResellersAndProducts();

        // 3. Render Overview Table
        renderResellerOverridesOverview(allActiveOverridesList);

        // 4. Update Overview Badge
        const badge = document.getElementById('rp-overview-count-badge');
        if (badge) {
          badge.textContent = `${allActiveOverridesList.length} Active Override${allActiveOverridesList.length === 1 ? '' : 's'}`;
        }

        // 5. If a reseller is currently selected, refresh their matrix silently
        if (currentSelectedResellerId) {
          onResellerSelect(currentSelectedResellerId, true);
        }
      } catch (err) {
        console.error('loadAdminResellerPrices error:', err);
        if (tbody) {
          tbody.innerHTML = `<tr><td colspan="7" style="color:var(--danger); text-align:center; padding: 2rem;">Failed to load reseller pricing data.</td></tr>`;
        }
      }
    }

    function renderResellerDropdown(selectedId = null, filterText = '') {
      const select = document.getElementById('rp-reseller-select');
      if (!select) return;

      const normFilter = (filterText || '').toLowerCase().trim();
      let filtered = allResellersList;
      if (normFilter) {
        filtered = allResellersList.filter(r =>
          (r.name && r.name.toLowerCase().includes(normFilter)) ||
          (r.email && r.email.toLowerCase().includes(normFilter))
        );
      }

      const resellers = filtered.filter(u => u.user_type === 'reseller');
      const others = filtered.filter(u => u.user_type !== 'reseller');

      // Count overrides per user
      const overrideCounts = {};
      allActiveOverridesList.forEach(rp => {
        overrideCounts[rp.user_id] = (overrideCounts[rp.user_id] || 0) + 1;
      });

      let html = `<option value="">-- Choose a Reseller to View & Customize Pricing --</option>`;

      if (resellers.length > 0) {
        html += `<optgroup label="<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;flex-shrink:0;"><polygon points='12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2'/></svg> Resellers (${resellers.length})">`;
        resellers.forEach(r => {
          const count = overrideCounts[r.id] || 0;
          const overrideTag = count > 0 ? ` [${count} Overrides Active]` : '';
          const isSelected = selectedId && String(r.id) === String(selectedId) ? 'selected' : '';
          html += `<option value="${r.id}" ${isSelected}>${escapeHtml(r.name)} (${escapeHtml(r.email)}) - Balance: $${parseFloat(r.wallet_balance || 0).toFixed(2)}${overrideTag}</option>`;
        });
        html += `</optgroup>`;
      }

      if (others.length > 0) {
        html += `<optgroup label="<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;flex-shrink:0;"><path d='M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2'/><circle cx='9' cy='7' r='4'/><path d='M23 21v-2a4 4 0 0 0-3-3.87'/><path d='M16 3.13a4 4 0 0 1 0 7.75'/></svg> Other Accounts (${others.length})">`;
        others.forEach(r => {
          const count = overrideCounts[r.id] || 0;
          const overrideTag = count > 0 ? ` [${count} Overrides Active]` : '';
          const isSelected = selectedId && String(r.id) === String(selectedId) ? 'selected' : '';
          html += `<option value="${r.id}" ${isSelected}>${escapeHtml(r.name)} (${escapeHtml(r.email)}) - Balance: $${parseFloat(r.wallet_balance || 0).toFixed(2)}${overrideTag}</option>`;
        });
        html += `</optgroup>`;
      }

      select.innerHTML = html;
      if (selectedId) select.value = selectedId;
    }

    function filterResellerOptions(filterText) {
      renderResellerDropdown(currentSelectedResellerId, filterText);
    }

    async function onResellerSelect(userId, isSilentRefresh = false) {
      currentSelectedResellerId = userId ? String(userId) : null;
      const banner = document.getElementById('rp-reseller-info-banner');
      const matrixSec = document.getElementById('rp-matrix-section');
      const tbody = document.getElementById('rp-matrix-tbody');

      if (!currentSelectedResellerId) {
        if (banner) banner.style.display = 'none';
        if (matrixSec) matrixSec.style.display = 'none';
        return;
      }

      if (banner) banner.style.display = 'flex';
      if (matrixSec) matrixSec.style.display = 'block';

      if (!isSilentRefresh && tbody) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; padding: 2rem;"><span class="spinner-border spinner-border-sm"></span> Loading plan matrix for reseller...</td></tr>`;
      }

      try {
        const res = await fetch(`/api/admin/reseller-prices?user_id=${encodeURIComponent(currentSelectedResellerId)}`, { credentials: "include" });
        const data = await res.json();

        if (!data.success) {
          showToast(data.message || 'Failed to load reseller plans', 'error');
          return;
        }

        const user = data.user || {};
        currentMatrixPlans = data.plans || [];

        // Update Banner Details
        const nameEl = document.getElementById('rp-banner-name');
        const emailEl = document.getElementById('rp-banner-email');
        const avatarEl = document.getElementById('rp-banner-avatar');
        const typeBadge = document.getElementById('rp-banner-type-badge');
        const apiBadge = document.getElementById('rp-banner-api-badge');
        const walletEl = document.getElementById('rp-banner-wallet');
        const discountEl = document.getElementById('rp-banner-discount');
        const countEl = document.getElementById('rp-banner-override-count');
        const headingEl = document.getElementById('rp-matrix-user-heading');

        if (nameEl) nameEl.textContent = user.name || 'Reseller';
        if (headingEl) headingEl.textContent = (user.name || 'Reseller').toUpperCase();
        if (emailEl) emailEl.textContent = user.email || '';
        if (avatarEl) avatarEl.textContent = (user.name || 'R').charAt(0).toUpperCase();

        if (typeBadge) {
          typeBadge.textContent = user.user_type === 'reseller' ? ' Reseller Tier' : ' Customer';
          typeBadge.style.background = user.user_type === 'reseller' ? 'rgba(56, 189, 248, 0.2)' : 'rgba(255, 255, 255, 0.1)';
        }

        if (apiBadge) {
          const apiOn = user.api_access_enabled !== false;
          apiBadge.textContent = apiOn ? ' API Enabled ' : ' API Disabled ';
          apiBadge.style.color = apiOn ? '#34d399' : '#f87171';
          apiBadge.style.borderColor = apiOn ? '#34d399' : '#f87171';
          apiBadge.style.background = apiOn ? 'rgba(52, 211, 153, 0.15)' : 'rgba(239, 68, 68, 0.15)';
        }

        if (walletEl) walletEl.textContent = `$${parseFloat(user.wallet_balance || 0).toFixed(2)}`;
        if (discountEl) discountEl.textContent = `${user.reseller_discount || 0}%`;

        const customCount = currentMatrixPlans.filter(p => p.custom_price_usd !== null && p.custom_price_usd !== undefined && p.custom_price_usd !== '').length;
        if (countEl) {
          countEl.textContent = `${customCount} Custom Override${customCount === 1 ? '' : 's'}`;
          countEl.style.background = customCount > 0 ? 'rgba(52, 211, 153, 0.15)' : 'rgba(255, 255, 255, 0.08)';
          countEl.style.borderColor = customCount > 0 ? '#34d399' : 'rgba(255, 255, 255, 0.2)';
          countEl.style.color = customCount > 0 ? '#34d399' : 'var(--text-dim)';
        }

        // Populate Product Filter Dropdown
        const prodFilter = document.getElementById('rp-matrix-product-filter');
        if (prodFilter) {
          const currentVal = prodFilter.value;
          const uniqueProducts = [];
          const seen = new Set();
          currentMatrixPlans.forEach(p => {
            if (!seen.has(p.product_id)) {
              seen.add(p.product_id);
              uniqueProducts.push({ id: p.product_id, name: p.product_name });
            }
          });

          let optHtml = `<option value="all"> All Products / Games (${uniqueProducts.length})</option>`;
          uniqueProducts.forEach(pr => {
            optHtml += `<option value="${pr.id}">${escapeHtml(pr.name)}</option>`;
          });
          prodFilter.innerHTML = optHtml;
          if (seen.has(parseInt(currentVal, 10))) {
            prodFilter.value = currentVal;
          }
        }

        // Render Matrix Table
        renderMatrixRows();

        if (!isSilentRefresh) {
          matrixSec.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
      } catch (err) {
        console.error('onResellerSelect error:', err);
        if (tbody) {
          tbody.innerHTML = `<tr><td colspan="7" style="color:var(--danger); text-align: center; padding: 2rem;">Error loading pricing matrix for this reseller.</td></tr>`;
        }
      }
    }

    function renderMatrixRows() {
      const tbody = document.getElementById('rp-matrix-tbody');
      const counterEl = document.getElementById('rp-matrix-counter');
      if (!tbody) return;

      const prodFilterVal = document.getElementById('rp-matrix-product-filter')?.value || 'all';
      const searchVal = (document.getElementById('rp-matrix-search')?.value || '').toLowerCase().trim();

      const filtered = currentMatrixPlans.filter(p => {
        if (prodFilterVal !== 'all' && String(p.product_id) !== String(prodFilterVal)) return false;
        if (searchVal) {
          const matchName = (p.product_name || '').toLowerCase().includes(searchVal);
          const matchPlan = (p.plan_name || '').toLowerCase().includes(searchVal);
          const matchCat = (p.product_category || '').toLowerCase().includes(searchVal);
          if (!matchName && !matchPlan && !matchCat) return false;
        }
        return true;
      });

      if (counterEl) {
        counterEl.textContent = `Showing ${filtered.length} of ${currentMatrixPlans.length} plans`;
      }

      if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; padding: 2rem; color: var(--text-dim);">No plans match your current filter.</td></tr>`;
        return;
      }

      tbody.innerHTML = filtered.map(p => {
        const hasCustom = p.custom_price_usd !== null && p.custom_price_usd !== undefined && p.custom_price_usd !== '';
        const normalVal = parseFloat(p.normal_price_usd || 0);
        const customVal = hasCustom ? parseFloat(p.custom_price_usd) : null;
        const valStr = customVal !== null ? customVal.toFixed(2) : '';

        const badgeHtml = getPriceDiffBadgeHtml(normalVal, customVal);
        const statusBadge = hasCustom
          ? `<span class="badge" style="background: rgba(52, 211, 153, 0.15); border: 1px solid #34d399; color: #34d399; font-weight: 700; font-size: 0.72rem;">Custom <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;flex-shrink:0;"><path d='M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z'/><line x1='7' y1='7' x2='7.01' y2='7'/></svg></span>`
          : `<span class="badge" style="background: rgba(255, 255, 255, 0.05); color: var(--text-dim); font-size: 0.72rem;">Default <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#94a3b8;vertical-align:middle;flex-shrink:0;"></span></span>`;

        return `
          <tr id="rp-row-${p.plan_id}">
            <td>
              <div style="font-weight: 700; color: #fff; font-size: 0.95rem;">${escapeHtml(p.product_name)}</div>
              <div style="font-size: 0.75rem; color: #38bdf8; text-transform: uppercase; letter-spacing: 0.5px;">${escapeHtml(p.product_category || 'Game Cheat')}</div>
            </td>
            <td>
              <div style="font-weight: 600; color: #e2e8f0;">${escapeHtml(p.plan_name)}</div>
              <div style="font-size: 0.75rem; color: var(--text-dim);">${p.days ? `${p.days} Day${p.days === 1 ? '' : 's'}` : (p.duration_type || 'Access')}</div>
            </td>
            <td style="text-align: right; font-weight: 700; color: #94a3b8; font-size: 0.95rem;">
              $${normalVal.toFixed(2)}
            </td>
            <td>
              <div style="display: flex; align-items: center; gap: 0.4rem;">
                <span style="font-weight: 700; color: #38bdf8; font-size: 1rem;">$</span>
                <input 
                  type="number" 
                  step="0.01" 
                  min="0" 
                  id="rp-input-${p.plan_id}" 
                  class="form-input rp-matrix-input" 
                  data-plan-id="${p.plan_id}" 
                  data-normal-price="${normalVal}" 
                  value="${valStr}" 
                  placeholder="${normalVal.toFixed(2)}" 
                  oninput="onMatrixInputPriceChange(this)"
                  style="width: 110px; font-weight: 700; color: #38bdf8; text-align: right; padding: 0.45rem 0.6rem; font-size: 0.95rem;"
                >
              </div>
            </td>
            <td style="text-align: center;" id="rp-badge-cell-${p.plan_id}">
              ${badgeHtml}
            </td>
            <td style="text-align: center;" id="rp-status-cell-${p.plan_id}">
              ${statusBadge}
            </td>
            <td style="text-align: center;">
              <div style="display: flex; gap: 0.4rem; justify-content: center; align-items: center;">
                <button type="button" class="btn btn-primary btn-xs" onclick="saveSingleResellerPrice(${p.plan_id})" style="padding: 4px 10px; font-weight: 700;" title="Save price for this plan">
                   Save
                </button>
                <button type="button" class="btn btn-outline btn-xs" onclick="resetSingleResellerPrice(${p.plan_id})" style="padding: 4px 8px; color: var(--danger); border-color: rgba(239,68,68,0.35);" title="Remove override and reset to default store price">
                  ↺ Reset
                </button>
              </div>
            </td>
          </tr>
        `;
      }).join('');
    }

    function filterMatrixRows() {
      renderMatrixRows();
    }

    function onMatrixInputPriceChange(inputEl) {
      const planId = inputEl.dataset.planId;
      const normalPrice = parseFloat(inputEl.dataset.normalPrice || 0);
      const valStr = inputEl.value.trim();
      const customPrice = valStr !== '' && !isNaN(parseFloat(valStr)) ? parseFloat(valStr) : null;

      const badgeCell = document.getElementById(`rp-badge-cell-${planId}`);
      if (badgeCell) {
        badgeCell.innerHTML = getPriceDiffBadgeHtml(normalPrice, customPrice);
      }

      const statusCell = document.getElementById(`rp-status-cell-${planId}`);
      if (statusCell) {
        if (customPrice !== null) {
          statusCell.innerHTML = `<span class="badge" style="background: rgba(56, 189, 248, 0.2); border: 1px solid #38bdf8; color: #38bdf8; font-weight: 700; font-size: 0.72rem;">Pending Save <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;flex-shrink:0;"><polygon points='13 2 3 14 12 14 11 22 21 10 12 10 13 2'/></svg></span>`;
        } else {
          statusCell.innerHTML = `<span class="badge" style="background: rgba(255, 255, 255, 0.05); color: var(--text-dim); font-size: 0.72rem;">Default <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#94a3b8;vertical-align:middle;flex-shrink:0;"></span></span>`;
        }
      }
    }

    function getPriceDiffBadgeHtml(normalPrice, customPrice) {
      if (customPrice === null || customPrice === undefined || isNaN(customPrice)) {
        return `<span class="badge" style="background: rgba(255,255,255,0.06); color: var(--text-dim); font-size: 0.74rem;">Store Default</span>`;
      }

      if (customPrice < normalPrice) {
        const diff = normalPrice - customPrice;
        const pct = normalPrice > 0 ? ((diff / normalPrice) * 100).toFixed(1) : '0';
        return `<span class="badge" style="background: rgba(52, 211, 153, 0.15); border: 1px solid #34d399; color: #34d399; font-weight: 800; font-size: 0.75rem;">-${pct}% (-$${diff.toFixed(2)})</span>`;
      }

      if (customPrice > normalPrice) {
        const diff = customPrice - normalPrice;
        return `<span class="badge" style="background: rgba(251, 191, 36, 0.15); border: 1px solid #fbbf24; color: #fbbf24; font-weight: 800; font-size: 0.75rem;">+$${diff.toFixed(2)} (Markup)</span>`;
      }

      return `<span class="badge" style="background: rgba(255,255,255,0.1); color: #fff; font-size: 0.74rem;">= Same as Store</span>`;
    }

    async function saveSingleResellerPrice(planId) {
      if (!currentSelectedResellerId) {
        showToast('Please select a reseller first.', 'error');
        return;
      }

      const input = document.getElementById(`rp-input-${planId}`);
      if (!input) return;

      const valStr = input.value.trim();
      const customPrice = valStr !== '' ? parseFloat(valStr) : null;

      try {
        const res = await fetch('/api/admin/reseller-prices', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            user_id: currentSelectedResellerId,
            plan_id: parseInt(planId, 10),
            custom_price_usd: customPrice
          })
        });

        const data = await res.json();
        if (data.success) {
          showToast(customPrice !== null ? 'Custom plan price saved successfully! ' : 'Price override removed (store default restored)', 'success');
          loadAdminResellerPrices();
        } else {
          showToast(data.message || 'Failed to save price', 'error');
        }
      } catch (err) {
        showToast('Error connecting to server', 'error');
      }
    }

    async function resetSingleResellerPrice(planId) {
      if (!currentSelectedResellerId) return;
      const input = document.getElementById(`rp-input-${planId}`);
      if (input) input.value = '';

      try {
        const res = await fetch(`/api/admin/reseller-prices?user_id=${encodeURIComponent(currentSelectedResellerId)}&plan_id=${parseInt(planId, 10)}`, {
          method: 'DELETE',
          credentials: 'include'
        });
        const data = await res.json();
        if (data.success) {
          showToast('Override removed! Reverted to store default price.', 'info');
          loadAdminResellerPrices();
        } else {
          showToast(data.message || 'Failed to reset price', 'error');
        }
      } catch (err) {
        showToast('Error resetting price', 'error');
      }
    }

    async function saveAllResellerPrices() {
      if (!currentSelectedResellerId) {
        showToast('Please select a reseller first.', 'error');
        return;
      }

      const inputs = document.querySelectorAll('.rp-matrix-input');
      if (!inputs || inputs.length === 0) {
        showToast('No plans available to save.', 'warning');
        return;
      }

      const batch = [];
      inputs.forEach(inp => {
        const planId = parseInt(inp.dataset.planId, 10);
        const valStr = inp.value.trim();
        const customPrice = valStr !== '' && !isNaN(parseFloat(valStr)) ? parseFloat(valStr) : null;
        batch.push({ plan_id: planId, custom_price_usd: customPrice });
      });

      try {
        const res = await fetch('/api/admin/reseller-prices', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            user_id: currentSelectedResellerId,
            batch
          })
        });

        const data = await res.json();
        if (data.success) {
          showToast(`All plan prices updated successfully for reseller!  (${batch.length} plans)`, 'success');
          loadAdminResellerPrices();
        } else {
          showToast(data.message || 'Failed to save batch pricing', 'error');
        }
      } catch (err) {
        showToast('Network error while saving batch pricing', 'error');
      }
    }

    function applyBulkDiscount() {
      const discInput = document.getElementById('rp-bulk-discount-input');
      const pct = parseFloat(discInput?.value || 0);
      if (isNaN(pct) || pct <= 0 || pct >= 100) {
        showToast('Please enter a valid discount percentage between 1% and 99%.', 'warning');
        return;
      }
      setAndApplyBulkDiscount(pct);
    }

    function setAndApplyBulkDiscount(pct) {
      const discInput = document.getElementById('rp-bulk-discount-input');
      if (discInput) discInput.value = pct;

      const inputs = document.querySelectorAll('.rp-matrix-input');
      if (!inputs || inputs.length === 0) {
        showToast('No plans to apply discount to.', 'warning');
        return;
      }

      inputs.forEach(inp => {
        const normalPrice = parseFloat(inp.dataset.normalPrice || 0);
        const newPrice = Math.max(0, parseFloat((normalPrice * (1 - pct / 100)).toFixed(2)));
        inp.value = newPrice.toFixed(2);
        onMatrixInputPriceChange(inp);
      });

      showToast(`Applied ${pct}% discount to all plan inputs. Click "SAVE ALL PLAN PRICING" to commit! `, 'info');
    }

    function resetMatrixToStorePrices() {
      const inputs = document.querySelectorAll('.rp-matrix-input');
      if (!inputs || inputs.length === 0) return;

      inputs.forEach(inp => {
        inp.value = '';
        onMatrixInputPriceChange(inp);
      });

      showToast('Cleared all inputs. Click "SAVE ALL PLAN PRICING" to remove all overrides and revert to store defaults.', 'warning');
    }

    async function clearAllResellerOverrides() {
      if (!currentSelectedResellerId) return;

      if (!confirm('Are you sure you want to remove ALL custom prices for this reseller and revert every single plan to standard store pricing?')) {
        return;
      }

      try {
        const res = await fetch(`/api/admin/reseller-prices?user_id=${encodeURIComponent(currentSelectedResellerId)}&all=true`, {
          method: 'DELETE',
          credentials: 'include'
        });
        const data = await res.json();
        if (data.success) {
          showToast('All custom overrides removed for this reseller.', 'success');
          loadAdminResellerPrices();
        } else {
          showToast(data.message || 'Failed to remove overrides', 'error');
        }
      } catch (err) {
        showToast('Error removing overrides', 'error');
      }
    }

    function renderResellerOverridesOverview(overrides) {
      const tbody = document.getElementById('admin-reseller-prices-tbody');
      if (!tbody) return;

      if (!overrides || overrides.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding: 2.5rem; color: var(--text-dim);">No custom override prices set storewide. Select a reseller above to customize plan pricing.</td></tr>`;
        return;
      }

      tbody.innerHTML = overrides.map(rp => {
        const normalVal = parseFloat(rp.normal_price_usd || 0);
        const customVal = parseFloat(rp.custom_price_usd || 0);
        const badgeHtml = getPriceDiffBadgeHtml(normalVal, customVal);

        return `
          <tr>
            <td>
              <div style="font-weight: 700; color: #fff;">${escapeHtml(rp.user_name || 'Reseller')}</div>
              <div style="font-size: 0.78rem; color: #38bdf8;">${escapeHtml(rp.user_email || '')}</div>
            </td>
            <td>
              <strong style="color: #fff;">${escapeHtml(rp.product_name || '-')}</strong>
              <div style="font-size: 0.72rem; color: var(--text-dim);">${escapeHtml(rp.product_category || '')}</div>
            </td>
            <td style="color: #cbd5e1;">${escapeHtml(rp.plan_name || '-')}</td>
            <td style="text-align: right; color: #94a3b8; font-weight: 600;">$${normalVal.toFixed(2)}</td>
            <td style="text-align: right;"><strong style="color: #38bdf8; font-size: 1rem;">$${customVal.toFixed(2)}</strong></td>
            <td style="text-align: center;">${badgeHtml}</td>
            <td style="text-align: center;">
              <div style="display: flex; gap: 0.4rem; justify-content: center; align-items: center;">
                <button class="btn btn-outline btn-xs" onclick="selectResellerFromOverview('${rp.user_id}')" style="color: #38bdf8; border-color: rgba(56, 189, 248, 0.4);" title="Open matrix for this reseller">
                   Edit Matrix
                </button>
                <button class="btn btn-outline btn-xs" onclick="deleteResellerPrice(${rp.id})" style="color: var(--danger); border-color: rgba(239, 68, 68, 0.35);" title="Delete override">
                   Remove
                </button>
              </div>
            </td>
          </tr>
        `;
      }).join('');
    }

    function selectResellerFromOverview(userId) {
      const select = document.getElementById('rp-reseller-select');
      if (select) {
        select.value = userId;
      }
      onResellerSelect(userId);
    }

    function filterOverviewTable(query) {
      const q = (query || '').toLowerCase().trim();
      if (!q) {
        renderResellerOverridesOverview(allActiveOverridesList);
        return;
      }

      const filtered = allActiveOverridesList.filter(rp =>
        (rp.user_name && rp.user_name.toLowerCase().includes(q)) ||
        (rp.user_email && rp.user_email.toLowerCase().includes(q)) ||
        (rp.product_name && rp.product_name.toLowerCase().includes(q)) ||
        (rp.plan_name && rp.plan_name.toLowerCase().includes(q))
      );
      renderResellerOverridesOverview(filtered);
    }

    async function deleteResellerPrice(id) {
      if (!confirm('Remove this custom price override and restore the standard store price?')) return;
      try {
        const res = await fetch(`/api/admin/reseller-prices?id=${id}`, { method: 'DELETE', credentials: 'include' });
        const data = await res.json();
        if (data.success) {
          showToast('Custom price override removed!', 'info');
          loadAdminResellerPrices();
        } else {
          showToast(data.message || 'Failed to delete override', 'error');
        }
      } catch (err) {
        showToast('Error removing override', 'error');
      }
    }

    /* Modal Add Reseller Price Helpers */
    function populateModalResellersAndProducts() {
      const rSelect = document.getElementById('arp-reseller-select');
      const pSelect = document.getElementById('arp-product-select');

      if (rSelect) {
        let rHtml = `<option value="">-- Choose Reseller --</option>`;
        const resellers = allResellersList.filter(u => u.user_type === 'reseller');
        const others = allResellersList.filter(u => u.user_type !== 'reseller');

        if (resellers.length > 0) {
          rHtml += `<optgroup label="<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;flex-shrink:0;"><polygon points='12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2'/></svg> Resellers (${resellers.length})">`;
          resellers.forEach(r => {
            rHtml += `<option value="${r.id}">${escapeHtml(r.name)} (${escapeHtml(r.email)})</option>`;
          });
          rHtml += `</optgroup>`;
        }
        if (others.length > 0) {
          rHtml += `<optgroup label="<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;flex-shrink:0;"><path d='M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2'/><circle cx='9' cy='7' r='4'/><path d='M23 21v-2a4 4 0 0 0-3-3.87'/><path d='M16 3.13a4 4 0 0 1 0 7.75'/></svg> Other Accounts (${others.length})">`;
          others.forEach(r => {
            rHtml += `<option value="${r.id}">${escapeHtml(r.name)} (${escapeHtml(r.email)})</option>`;
          });
          rHtml += `</optgroup>`;
        }
        rSelect.innerHTML = rHtml;
      }

      if (pSelect) {
        const uniqueProducts = [];
        const seen = new Set();
        allPlansCatalog.forEach(p => {
          if (!seen.has(p.product_id)) {
            seen.add(p.product_id);
            uniqueProducts.push({ id: p.product_id, name: p.product_name, category: p.product_category });
          }
        });

        let pHtml = `<option value="">-- Choose Product / Game --</option>`;
        uniqueProducts.forEach(pr => {
          pHtml += `<option value="${pr.id}">${escapeHtml(pr.name)} (${escapeHtml(pr.category || 'Cheat')})</option>`;
        });
        pSelect.innerHTML = pHtml;
      }
    }

    function openAddResellerPriceModal(presetUserId = null) {
      populateModalResellersAndProducts();

      const rSelect = document.getElementById('arp-reseller-select');
      const targetId = presetUserId || currentSelectedResellerId;
      if (rSelect && targetId) {
        rSelect.value = targetId;
      }

      const pSelect = document.getElementById('arp-product-select');
      if (pSelect) pSelect.value = '';

      const planSelect = document.getElementById('arp-plan-select');
      if (planSelect) planSelect.innerHTML = `<option value="">-- Choose Product First --</option>`;

      const priceDisplay = document.getElementById('arp-normal-price-display');
      if (priceDisplay) priceDisplay.textContent = '$0.00';

      const customInput = document.getElementById('arp-custom-price');
      if (customInput) customInput.value = '';

      const impactPreview = document.getElementById('arp-impact-preview');
      if (impactPreview) impactPreview.style.display = 'none';

      openModal('modal-add-reseller-price');
    }

    function onModalResellerChange() {
      // noop
    }

    function onModalProductChange() {
      const pSelect = document.getElementById('arp-product-select');
      const planSelect = document.getElementById('arp-plan-select');
      if (!pSelect || !planSelect) return;

      const pId = parseInt(pSelect.value, 10);
      if (!pId) {
        planSelect.innerHTML = `<option value="">-- Choose Product First --</option>`;
        return;
      }

      const matchingPlans = allPlansCatalog.filter(p => p.product_id === pId);
      if (matchingPlans.length === 0) {
        planSelect.innerHTML = `<option value="">No plans found for this product</option>`;
        return;
      }

      let plHtml = `<option value="">-- Choose Plan --</option>`;
      matchingPlans.forEach(pl => {
        plHtml += `<option value="${pl.plan_id}" data-normal-price="${pl.normal_price_usd}">${escapeHtml(pl.plan_name)} (${pl.days ? `${pl.days} Days` : 'Access'}) - $${parseFloat(pl.normal_price_usd).toFixed(2)}</option>`;
      });
      planSelect.innerHTML = plHtml;
      onModalPlanChange();
    }

    function onModalPlanChange() {
      const planSelect = document.getElementById('arp-plan-select');
      const priceDisplay = document.getElementById('arp-normal-price-display');
      if (!planSelect || !priceDisplay) return;

      const selectedOpt = planSelect.options[planSelect.selectedIndex];
      const normalPrice = selectedOpt ? parseFloat(selectedOpt.dataset.normalPrice || 0) : 0;
      priceDisplay.textContent = `$${normalPrice.toFixed(2)}`;

      updateModalDiscountPreview();
    }

    function setModalPricePercent(pct) {
      const planSelect = document.getElementById('arp-plan-select');
      const customInput = document.getElementById('arp-custom-price');
      if (!planSelect || !customInput) return;

      const selectedOpt = planSelect.options[planSelect.selectedIndex];
      const normalPrice = selectedOpt ? parseFloat(selectedOpt.dataset.normalPrice || 0) : 0;
      if (normalPrice <= 0) {
        showToast('Please select a product plan first.', 'warning');
        return;
      }

      const discounted = Math.max(0, parseFloat((normalPrice * (1 - pct / 100)).toFixed(2)));
      customInput.value = discounted.toFixed(2);
      updateModalDiscountPreview();
    }

    function updateModalDiscountPreview() {
      const planSelect = document.getElementById('arp-plan-select');
      const customInput = document.getElementById('arp-custom-price');
      const previewEl = document.getElementById('arp-impact-preview');
      if (!planSelect || !customInput || !previewEl) return;

      const selectedOpt = planSelect.options[planSelect.selectedIndex];
      const normalPrice = selectedOpt ? parseFloat(selectedOpt.dataset.normalPrice || 0) : 0;
      const customPriceStr = customInput.value.trim();

      if (!customPriceStr || isNaN(parseFloat(customPriceStr))) {
        previewEl.style.display = 'none';
        return;
      }

      const customPrice = parseFloat(customPriceStr);
      previewEl.style.display = 'block';

      if (customPrice < normalPrice) {
        const diff = normalPrice - customPrice;
        const pct = normalPrice > 0 ? ((diff / normalPrice) * 100).toFixed(1) : 0;
        previewEl.style.background = 'rgba(52, 211, 153, 0.15)';
        previewEl.style.border = '1px solid #34d399';
        previewEl.style.color = '#34d399';
        previewEl.innerHTML = `<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#10b981;vertical-align:middle;flex-shrink:0;"></span> Reseller Discount: <strong>${pct}% OFF</strong> (Reseller saves $${diff.toFixed(2)} per key)`;
      } else if (customPrice > normalPrice) {
        const diff = customPrice - normalPrice;
        previewEl.style.background = 'rgba(251, 191, 36, 0.15)';
        previewEl.style.border = '1px solid #fbbf24';
        previewEl.style.color = '#fbbf24';
        previewEl.innerHTML = `<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#f59e0b;vertical-align:middle;flex-shrink:0;"></span> Markup Price: <strong>+$${diff.toFixed(2)} higher</strong> than standard store price`;
      } else {
        previewEl.style.background = 'rgba(255, 255, 255, 0.08)';
        previewEl.style.border = '1px solid rgba(255, 255, 255, 0.2)';
        previewEl.style.color = '#fff';
        previewEl.innerHTML = ` Equal to standard store price ($${normalPrice.toFixed(2)})`;
      }
    }

    async function submitAddResellerPriceModal(event) {
      if (event) event.preventDefault();

      const userId = document.getElementById('arp-reseller-select')?.value;
      const planId = document.getElementById('arp-plan-select')?.value;
      const customPrice = document.getElementById('arp-custom-price')?.value;

      if (!userId) {
        showToast('Please select a reseller account.', 'error');
        return;
      }
      if (!planId) {
        showToast('Please select a product plan.', 'error');
        return;
      }
      if (customPrice === '' || isNaN(parseFloat(customPrice)) || parseFloat(customPrice) < 0) {
        showToast('Please enter a valid price amount.', 'error');
        return;
      }

      const btn = document.getElementById('btn-save-arp');
      if (btn) btn.disabled = true;

      try {
        const res = await fetch('/api/admin/reseller-prices', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            user_id: userId,
            plan_id: parseInt(planId, 10),
            custom_price_usd: parseFloat(customPrice)
          })
        });

        const data = await res.json();
        if (data.success) {
          showToast('Custom reseller price saved successfully! ', 'success');
          closeModal('modal-add-reseller-price');
          currentSelectedResellerId = userId;
          loadAdminResellerPrices();
        } else {
          showToast(data.message || 'Failed to save custom price', 'error');
        }
      } catch (err) {
        showToast('Error saving custom price', 'error');
      } finally {
        if (btn) btn.disabled = false;
      }
    }

    /* ==============================================================
       9. SETTINGS & TEST DISCORD
       ============================================================== */
    async function loadAdminSettings() {
      try {
        const res = await fetch('/api/admin/settings', { credentials: "include" });
        const data = await res.json();
        if (data.settings) {
          const s = data.settings;
          document.getElementById('setting-discord-webhook').value = s.discord_webhook || '';
          document.getElementById('setting-discord-notify-topup').checked = s.discord_notify_topup !== 'false'; // default true
          document.getElementById('setting-kl-token').value = s.kl_api_token || '';
          document.getElementById('setting-npr-rate').value = s.npr_usd_rate || '155.00';
          document.getElementById('setting-inr-rate').value = s.inr_usd_rate || '100.00';
          const nprInrEl = document.getElementById('setting-npr-inr-rate');
          if (nprInrEl) nprInrEl.value = s.npr_inr_rate || '1.60';
          const showRatesEl = document.getElementById('setting-show-currency-rates');
          if (showRatesEl) showRatesEl.checked = s.show_currency_rates_card !== 'false';
          updateAdminCurrencyPreview();
          document.getElementById('setting-min-topup').value = s.min_topup_npr || '200';
          document.getElementById('setting-whatsapp').value = s.whatsapp_number || '+9779800000000';
          document.getElementById('setting-notice').value = s.site_notice || '';

          const tsEnabled = document.getElementById('setting-turnstile-enabled');
          if (tsEnabled) tsEnabled.checked = s.turnstile_enabled === 'true';
          const tsEntryGate = document.getElementById('setting-turnstile-entry-gate');
          if (tsEntryGate) tsEntryGate.checked = s.turnstile_entry_gate === 'true';
          const tsSiteKey = document.getElementById('setting-turnstile-site-key');
          if (tsSiteKey) tsSiteKey.value = s.turnstile_site_key || '';
          const tsSecretKey = document.getElementById('setting-turnstile-secret-key');
          if (tsSecretKey) tsSecretKey.value = s.turnstile_secret_key || '';

          const gEnabled = document.getElementById('setting-google-auth-enabled');
          if (gEnabled) gEnabled.checked = s.google_auth_enabled === 'true';
          const gClientId = document.getElementById('setting-google-client-id');
          if (gClientId) gClientId.value = s.google_client_id || '';

          const annEnabled = document.getElementById('setting-ann-popup-enabled');
          if (annEnabled) annEnabled.checked = s.announcement_popup_enabled === 'true';
          const annBadge = document.getElementById('setting-ann-popup-badge');
          if (annBadge) annBadge.value = s.announcement_popup_badge || 'ANNOUNCEMENT';
          const annTitle = document.getElementById('setting-ann-popup-title');
          if (annTitle) annTitle.value = s.announcement_popup_title || '';
          const annMsg = document.getElementById('setting-ann-popup-message');
          if (annMsg) annMsg.value = s.announcement_popup_message || '';
          const annBtnTxt = document.getElementById('setting-ann-popup-btn-text');
          if (annBtnTxt) annBtnTxt.value = s.announcement_popup_btn_text || '';
          const annBtnUrl = document.getElementById('setting-ann-popup-btn-url');
          if (annBtnUrl) annBtnUrl.value = s.announcement_popup_btn_url || '';

          const refRef = document.getElementById('setting-ref-referrer');
          if (refRef) refRef.value = s.referral_reward_referrer_npr || '50';
          const refFee = document.getElementById('setting-ref-referee');
          if (refFee) refFee.value = s.referral_reward_referee_npr || '50';
          const refLim = document.getElementById('setting-ref-limit');
          if (refLim) refLim.value = s.referral_monthly_limit || '1';
          const refEn = document.getElementById('setting-ref-enabled');
          if (refEn) refEn.checked = s.referral_system_enabled !== 'false';

          // Maintenance Mode Controls
          const isMaint = s.maintenance_mode === 'true';
          const maintToggle = document.getElementById('setting-maintenance-toggle');
          if (maintToggle) maintToggle.checked = isMaint;
          const maintTitle = document.getElementById('setting-maintenance-title');
          if (maintTitle) maintTitle.value = s.maintenance_title || 'White X Store — Scheduled Maintenance';
          const maintEta = document.getElementById('setting-maintenance-eta');
          if (maintEta) maintEta.value = s.maintenance_eta || '30 Minutes';
          const maintMsg = document.getElementById('setting-maintenance-message');
          if (maintMsg) maintMsg.value = s.maintenance_message || 'We are currently performing scheduled maintenance to upgrade security and server performance. Store orders and instant key deliveries will resume shortly.';
          const maintDiscord = document.getElementById('setting-maintenance-discord');
          if (maintDiscord) maintDiscord.value = s.maintenance_discord || '';
          const maintUntil = document.getElementById('setting-maintenance-until');
          if (maintUntil) {
            maintUntil.value = s.maintenance_until || '';
            updateAdminCountdownPreview();
            maintUntil.oninput = updateAdminCountdownPreview;
          }

          updateAdminMaintenanceUI(isMaint);
        }
      } catch (err) { }
    }

    function updateAdminCurrencyPreview() {
      const el = document.getElementById('admin-inr-100-preview');
      const inp = document.getElementById('setting-npr-inr-rate');
      if (!el || !inp) return;
      let val = parseFloat(inp.value || '1.60') || 1.60;
      el.textContent = `(100 INR = ${Math.round(val * 100)} NPR)`;
    }
    window.updateAdminCurrencyPreview = updateAdminCurrencyPreview;

    function setCountdownPreset(mins) {
      const now = new Date();
      now.setMinutes(now.getMinutes() + mins);
      const year = now.getFullYear();
      const month = String(now.getMonth() + 1).padStart(2, '0');
      const day = String(now.getDate()).padStart(2, '0');
      const hours = String(now.getHours()).padStart(2, '0');
      const minutes = String(now.getMinutes()).padStart(2, '0');
      const formatted = `${year}-${month}-${day}T${hours}:${minutes}`;
      const input = document.getElementById('setting-maintenance-until');
      if (input) {
        input.value = formatted;
        updateAdminCountdownPreview();
      }
      const etaInput = document.getElementById('setting-maintenance-eta');
      if (etaInput) {
        etaInput.value = mins >= 60 ? `${Math.round(mins / 60)} Hour(s)` : `${mins} Minutes`;
      }
    }
    window.setCountdownPreset = setCountdownPreset;

    function clearCountdownPreset() {
      const input = document.getElementById('setting-maintenance-until');
      if (input) {
        input.value = '';
        updateAdminCountdownPreview();
      }
    }
    window.clearCountdownPreset = clearCountdownPreset;

    let adminCountdownTimer = null;
    function updateAdminCountdownPreview() {
      const input = document.getElementById('setting-maintenance-until');
      const previewWrap = document.getElementById('admin-maint-countdown-preview');
      const previewText = document.getElementById('admin-maint-countdown-preview-text');
      if (!input || !previewWrap || !previewText) return;

      if (!input.value) {
        previewWrap.style.display = 'none';
        if (adminCountdownTimer) clearInterval(adminCountdownTimer);
        return;
      }

      previewWrap.style.display = 'block';

      function tick() {
        const target = new Date(input.value).getTime();
        const diff = target - Date.now();
        if (diff <= 0) {
          previewText.textContent = '00:00:00 (TIMER ENDED)';
          previewText.style.color = '#10b981';
          return;
        }
        previewText.style.color = '#00f0ff';
        const totalSecs = Math.floor(diff / 1000);
        const d = Math.floor(totalSecs / 86400);
        const h = Math.floor((totalSecs % 86400) / 3600);
        const m = Math.floor((totalSecs % 3600) / 60);
        const s = totalSecs % 60;
        const pad = (n) => String(n).padStart(2, '0');
        previewText.textContent = `${d > 0 ? d + 'd ' : ''}${pad(h)}h ${pad(m)}m ${pad(s)}s remaining`;
      }

      tick();
      if (adminCountdownTimer) clearInterval(adminCountdownTimer);
      adminCountdownTimer = setInterval(tick, 1000);
    }
    window.updateAdminCountdownPreview = updateAdminCountdownPreview;

    function updateAdminMaintenanceUI(isMaint) {
      // Topbar Badge
      const topBadge = document.getElementById('admin-topbar-maint-badge');
      const topDot = document.getElementById('admin-topbar-maint-dot');
      const topText = document.getElementById('admin-topbar-maint-text');
      if (topBadge && topDot && topText) {
        if (isMaint) {
          topBadge.style.background = 'rgba(255, 0, 85, 0.18)';
          topBadge.style.borderColor = 'rgba(255, 0, 85, 0.55)';
          topBadge.style.color = '#ff3377';
          topDot.style.background = '#ff0055';
          topDot.style.boxShadow = '0 0 8px #ff0055';
          topText.textContent = 'Maintenance Active';
        } else {
          topBadge.style.background = 'rgba(16, 185, 129, 0.12)';
          topBadge.style.borderColor = 'rgba(16, 185, 129, 0.4)';
          topBadge.style.color = '#10b981';
          topDot.style.background = '#10b981';
          topDot.style.boxShadow = '0 0 6px #10b981';
          topText.textContent = 'Store Online';
        }
      }

      // Settings Card Pill & Toggle Label
      const panelPill = document.getElementById('maint-panel-status-pill');
      const panelDot = document.getElementById('maint-panel-status-dot');
      const panelText = document.getElementById('maint-panel-status-text');
      const toggleLabel = document.getElementById('maint-toggle-label');
      const toggle = document.getElementById('setting-maintenance-toggle');
      if (toggle) toggle.checked = isMaint;

      if (panelPill && panelDot && panelText) {
        if (isMaint) {
          panelPill.style.background = 'rgba(255, 0, 85, 0.2)';
          panelPill.style.borderColor = 'rgba(255, 0, 85, 0.6)';
          panelPill.style.color = '#ff3377';
          panelDot.style.background = '#ff0055';
          panelDot.style.boxShadow = '0 0 8px #ff0055';
          panelText.textContent = 'MAINTENANCE ACTIVE';
        } else {
          panelPill.style.background = 'rgba(16, 185, 129, 0.15)';
          panelPill.style.borderColor = 'rgba(16, 185, 129, 0.4)';
          panelPill.style.color = '#10b981';
          panelDot.style.background = '#10b981';
          panelDot.style.boxShadow = '0 0 6px #10b981';
          panelText.textContent = 'STORE ONLINE';
        }
      }

      if (toggleLabel) {
        toggleLabel.textContent = isMaint ? 'Lockdown Active ' : 'Activate Lockdown';
        toggleLabel.style.color = isMaint ? '#ff0055' : '#fff';
      }
    }

    async function saveMaintenanceSettings(forceState) {
      const toggle = document.getElementById('setting-maintenance-toggle');
      const isEnabled = forceState !== undefined ? forceState : (toggle ? toggle.checked : false);
      if (toggle) toggle.checked = isEnabled;

      const title = document.getElementById('setting-maintenance-title')?.value.trim() || 'White X Store — Scheduled Maintenance';
      const eta = document.getElementById('setting-maintenance-eta')?.value.trim() || '30 Minutes';
      const message = document.getElementById('setting-maintenance-message')?.value.trim() || 'We are currently performing scheduled maintenance to upgrade security and server performance. Store orders and instant key deliveries will resume shortly.';
      const discord = document.getElementById('setting-maintenance-discord')?.value.trim() || '';
      const until = document.getElementById('setting-maintenance-until')?.value || '';

      const payload = {
        maintenance_mode: isEnabled ? 'true' : 'false',
        maintenance_title: title,
        maintenance_eta: eta,
        maintenance_message: message,
        maintenance_discord: discord,
        maintenance_until: until
      };

      try {
        const res = await fetch('/api/admin/settings', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (data.success) {
          updateAdminMaintenanceUI(isEnabled);
          showToast(isEnabled ? ' Maintenance Mode ACTIVATED! Public storefront is locked with live countdown.' : ' Store REOPENED! Maintenance Mode is OFF.', 'success');
        } else {
          showToast(data.message || 'Failed to update maintenance mode', 'error');
        }
      } catch (err) {
        showToast('Error updating maintenance mode: ' + err.message, 'error');
      }
    }
    window.saveMaintenanceSettings = saveMaintenanceSettings;
    window.updateAdminMaintenanceUI = updateAdminMaintenanceUI;

    async function handleSettingsSubmit(e) {
      e.preventDefault();
      const payload = {
        discord_webhook: document.getElementById('setting-discord-webhook').value.trim(),
        discord_notify_topup: document.getElementById('setting-discord-notify-topup').checked,
        kl_api_token: document.getElementById('setting-kl-token').value.trim(),
        npr_usd_rate: document.getElementById('setting-npr-rate').value.trim(),
        inr_usd_rate: document.getElementById('setting-inr-rate').value.trim(),
        npr_inr_rate: document.getElementById('setting-npr-inr-rate') ? document.getElementById('setting-npr-inr-rate').value.trim() : '1.60',
        show_currency_rates_card: document.getElementById('setting-show-currency-rates') && document.getElementById('setting-show-currency-rates').checked ? 'true' : 'false',
        min_topup_npr: document.getElementById('setting-min-topup').value.trim(),
        whatsapp_number: document.getElementById('setting-whatsapp').value.trim(),
        site_notice: document.getElementById('setting-notice').value.trim(),
        turnstile_enabled: document.getElementById('setting-turnstile-enabled') && document.getElementById('setting-turnstile-enabled').checked ? 'true' : 'false',
        turnstile_entry_gate: document.getElementById('setting-turnstile-entry-gate') && document.getElementById('setting-turnstile-entry-gate').checked ? 'true' : 'false',
        turnstile_site_key: document.getElementById('setting-turnstile-site-key') ? document.getElementById('setting-turnstile-site-key').value.trim() : '',
        turnstile_secret_key: document.getElementById('setting-turnstile-secret-key') ? document.getElementById('setting-turnstile-secret-key').value.trim() : '',
        google_auth_enabled: document.getElementById('setting-google-auth-enabled') && document.getElementById('setting-google-auth-enabled').checked ? 'true' : 'false',
        google_client_id: document.getElementById('setting-google-client-id') ? document.getElementById('setting-google-client-id').value.trim() : '',
        announcement_popup_enabled: document.getElementById('setting-ann-popup-enabled') && document.getElementById('setting-ann-popup-enabled').checked ? 'true' : 'false',
        announcement_popup_badge: document.getElementById('setting-ann-popup-badge') ? document.getElementById('setting-ann-popup-badge').value.trim() : 'ANNOUNCEMENT',
        announcement_popup_title: document.getElementById('setting-ann-popup-title') ? document.getElementById('setting-ann-popup-title').value.trim() : '',
        announcement_popup_message: document.getElementById('setting-ann-popup-message') ? document.getElementById('setting-ann-popup-message').value.trim() : '',
        announcement_popup_btn_text: document.getElementById('setting-ann-popup-btn-text') ? document.getElementById('setting-ann-popup-btn-text').value.trim() : '',
        announcement_popup_btn_url: document.getElementById('setting-ann-popup-btn-url') ? document.getElementById('setting-ann-popup-btn-url').value.trim() : '',
        referral_reward_referrer_npr: document.getElementById('setting-ref-referrer') ? document.getElementById('setting-ref-referrer').value.trim() : '50',
        referral_reward_referee_npr: document.getElementById('setting-ref-referee') ? document.getElementById('setting-ref-referee').value.trim() : '50',
        referral_monthly_limit: document.getElementById('setting-ref-limit') ? document.getElementById('setting-ref-limit').value.trim() : '1',
        referral_system_enabled: document.getElementById('setting-ref-enabled') ? document.getElementById('setting-ref-enabled').checked : true,
        maintenance_mode: document.getElementById('setting-maintenance-toggle') && document.getElementById('setting-maintenance-toggle').checked ? 'true' : 'false',
        maintenance_title: document.getElementById('setting-maintenance-title') ? document.getElementById('setting-maintenance-title').value.trim() : 'White X Store — Scheduled Maintenance',
        maintenance_eta: document.getElementById('setting-maintenance-eta') ? document.getElementById('setting-maintenance-eta').value.trim() : '30 Minutes',
        maintenance_message: document.getElementById('setting-maintenance-message') ? document.getElementById('setting-maintenance-message').value.trim() : '',
        maintenance_discord: document.getElementById('setting-maintenance-discord') ? document.getElementById('setting-maintenance-discord').value.trim() : '',
        maintenance_until: document.getElementById('setting-maintenance-until') ? document.getElementById('setting-maintenance-until').value : ''
      };

      try {
        const res = await fetch('/api/admin/settings', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (data.success) {
          try { localStorage.removeItem('wx_cache_settings_v1'); } catch (e) {}
          showToast('Settings saved successfully!', 'success');
          if (payload.maintenance_mode) {
            updateAdminMaintenanceUI(payload.maintenance_mode === 'true');
          }
        } else {
          showToast('Failed to save settings', 'error');
        }
      } catch (err) {
        showToast('Error saving settings', 'error');
      }
    }

    /* ==============================================================
       ADMIN ACCOUNT CREDENTIALS (CHANGE USERNAME & PASSWORD)
       ============================================================== */
    function switchAdminTab(targetTabId) {
      const btn = document.querySelector(`#admin-nav-tabs button[data-tab="${targetTabId}"]`);
      if (btn) {
        btn.click();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        document.querySelectorAll('#admin-nav-tabs button').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.admin-tab-content').forEach(c => c.classList.remove('active'));
        const content = document.getElementById(targetTabId);
        if (content) content.classList.add('active');
        if (typeof triggerAdminTabLoader === 'function') {
          triggerAdminTabLoader(targetTabId);
        }
      }
    }
    window.switchAdminTab = switchAdminTab;

    async function loadAdminAccountDetails() {
      try {
        const res = await fetch('/api/admin/me', { credentials: 'include' });
        const data = await res.json();
        if (data.authenticated && data.admin) {
          const username = data.admin.username || 'admin';
          const userDisplay = document.getElementById('account-current-username');
          if (userDisplay) userDisplay.textContent = username;
          const displayEl = document.getElementById('admin-name-display');
          if (displayEl) displayEl.textContent = username;
          const newUserInput = document.getElementById('acc-new-username');
          if (newUserInput && !newUserInput.value) {
            newUserInput.placeholder = `Current: ${username} (type new username to change)`;
          }
        }
      } catch (err) {
        console.error('Error loading admin details:', err);
      }

      // Load master stealth passkey from settings
      try {
        const sRes = await fetch('/api/admin/settings', { credentials: 'include' });
        const sData = await sRes.json();
        if (sData.settings) {
          const key = sData.settings.admin_secret_key || 'whitex777';
          const keyInput = document.getElementById('setting-stealth-key');
          if (keyInput) keyInput.value = key;
          updateSecretAdminLinkPreview(key);
        }
      } catch (err) { }
    }

    function updateSecretAdminLinkPreview(key) {
      const preview = document.getElementById('secret-admin-link-preview');
      if (preview) {
        const origin = window.location.origin;
        preview.textContent = `${origin}/white?key=${encodeURIComponent(key)}`;
      }
    }
    window.updateSecretAdminLinkPreview = updateSecretAdminLinkPreview;

    function copySecretAdminLink() {
      const keyInput = document.getElementById('setting-stealth-key');
      const keyVal = keyInput ? keyInput.value.trim() : 'whitex777';
      const fullUrl = `${window.location.origin}/white?key=${encodeURIComponent(keyVal)}`;
      if (navigator.clipboard) {
        navigator.clipboard.writeText(fullUrl).then(() => {
          showToast('Secret Admin Link copied to clipboard! ', 'success');
        }).catch(() => {
          prompt('Copy your private admin link:', fullUrl);
        });
      } else {
        prompt('Copy your private admin link:', fullUrl);
      }
    }
    window.copySecretAdminLink = copySecretAdminLink;

    async function handleAdminStealthKeySubmit(e) {
      e.preventDefault();
      const input = document.getElementById('setting-stealth-key');
      const btn = document.getElementById('btn-save-stealth-key');
      const keyVal = input ? input.value.trim() : '';

      if (!keyVal) {
        showToast('Secret passkey cannot be empty.', 'warning');
        return;
      }

      btn.disabled = true;
      btn.textContent = 'Saving Passkey...';

      try {
        const res = await fetch('/api/admin/settings', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ admin_secret_key: keyVal })
        });

        const data = await res.json();
        if (data.success) {
          showToast('Master secret passkey saved! Only you can access this portal now. ', 'success');
          updateSecretAdminLinkPreview(keyVal);
        } else {
          showToast(data.message || 'Failed to update passkey.', 'error');
        }
      } catch (err) {
        showToast('Network error saving passkey.', 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Save Secret Passkey ';
      }
    }

    function togglePasswordVisibility(inputId, btnEl) {
      const input = document.getElementById(inputId);
      if (!input) return;
      if (input.type === 'password') {
        input.type = 'text';
        btnEl.textContent = '';
        btnEl.title = 'Hide password';
      } else {
        input.type = 'password';
        btnEl.textContent = '';
        btnEl.title = 'Show password';
      }
    }
    window.togglePasswordVisibility = togglePasswordVisibility;

    function resetAdminAccountForm() {
      document.getElementById('acc-curr-pass').value = '';
      document.getElementById('acc-new-username').value = '';
      document.getElementById('acc-new-pass').value = '';
      document.getElementById('acc-confirm-pass').value = '';
      loadAdminAccountDetails();
    }
    window.resetAdminAccountForm = resetAdminAccountForm;

    async function handleAdminChangeCredentialsSubmit(e) {
      e.preventDefault();
      const currPass = document.getElementById('acc-curr-pass').value;
      const newUsername = document.getElementById('acc-new-username').value.trim();
      const newPass = document.getElementById('acc-new-pass').value;
      const confirmPass = document.getElementById('acc-confirm-pass').value;
      const btn = document.getElementById('btn-save-credentials');

      if (!currPass) {
        showToast('Please enter your current password.', 'warning');
        document.getElementById('acc-curr-pass').focus();
        return;
      }

      if (!newUsername && !newPass) {
        showToast('Please provide a new username or new password to update.', 'warning');
        return;
      }

      if (newPass) {
        if (newPass.length < 6) {
          showToast('New password must be at least 6 characters.', 'error');
          document.getElementById('acc-new-pass').focus();
          return;
        }
        if (newPass !== confirmPass) {
          showToast('New password and confirmation password do not match.', 'error');
          document.getElementById('acc-confirm-pass').focus();
          return;
        }
      }

      if (newUsername && newUsername.length < 3) {
        showToast('Username must be at least 3 characters.', 'error');
        document.getElementById('acc-new-username').focus();
        return;
      }

      btn.disabled = true;
      btn.textContent = 'Updating Credentials... ';

      try {
        const payload = {
          current_password: currPass,
          new_username: newUsername || undefined,
          new_password: newPass || undefined,
          confirm_password: confirmPass || undefined
        };

        const res = await fetch('/api/admin/change-credentials', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });

        const data = await res.json();
        if (!res.ok || !data.success) {
          showToast(data.message || 'Failed to update credentials.', 'error');
          return;
        }

        if (data.token) {
          localStorage.setItem('admin_token', data.token);
        }

        showToast(data.message || 'Admin credentials updated successfully! ', 'success');

        // Update username display across navbar and form
        if (data.admin && data.admin.username) {
          const uname = data.admin.username;
          const displayEl = document.getElementById('admin-name-display');
          if (displayEl) displayEl.textContent = uname;
          const curUserEl = document.getElementById('account-current-username');
          if (curUserEl) curUserEl.textContent = uname;
          const newUserInput = document.getElementById('acc-new-username');
          if (newUserInput) {
            newUserInput.value = '';
            newUserInput.placeholder = `Current: ${uname} (type new username to change)`;
          }
        }

        // Reset password fields
        document.getElementById('acc-curr-pass').value = '';
        document.getElementById('acc-new-pass').value = '';
        document.getElementById('acc-confirm-pass').value = '';

      } catch (err) {
        showToast('Network error updating credentials: ' + err.message, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Save & Update Credentials ';
      }
    }

    /* ==============================================================
       SOCIAL MEDIA & COMMUNITY CHANNELS MANAGEMENT
       ============================================================== */
    let globalSocialLinks = [];

    const SOCIAL_PLATFORMS = {
      discord: {
        name: 'Discord',
        color: '#5865F2',
        badgeBg: 'rgba(88, 101, 242, 0.16)',
        badgeBorder: 'rgba(88, 101, 242, 0.45)',
        badgeColor: '#818cf8',
        defaultTitle: 'Official Discord Server',
        defaultBadge: 'Join 2,500+ Members',
        placeholder: 'https://discord.gg/whitexstore',
        ctaText: 'Join Discord Server ',
        iconSvg: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994.021-.041.001-.09-.041-.106a13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.929 1.793 8.18 1.793 12.061 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.893.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"/></svg>'
      },
      telegram: {
        name: 'Telegram',
        color: '#229ED9',
        badgeBg: 'rgba(34, 158, 217, 0.16)',
        badgeBorder: 'rgba(34, 158, 217, 0.45)',
        badgeColor: '#38bdf8',
        defaultTitle: 'Telegram VIP Channel',
        defaultBadge: 'Instant Patch Updates',
        placeholder: 'https://t.me/whitexstore',
        ctaText: 'Join Telegram Channel ↗',
        iconSvg: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z"/></svg>'
      },
      whatsapp: {
        name: 'WhatsApp',
        color: '#25D366',
        badgeBg: 'rgba(37, 211, 102, 0.16)',
        badgeBorder: 'rgba(37, 211, 102, 0.45)',
        badgeColor: '#4ade80',
        defaultTitle: 'WhatsApp Direct Support',
        defaultBadge: '24/7 Priority Chat',
        placeholder: 'https://wa.me/9779800000000',
        ctaText: 'Chat on WhatsApp ',
        iconSvg: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M17.472 14.382c-.301-.15-1.78-.878-2.056-.978-.275-.1-.476-.15-.676.15-.2.301-.776.978-.952 1.179-.175.2-.351.226-.652.075-.301-.15-1.27-.468-2.42-1.493-.894-.798-1.498-1.784-1.674-2.085-.175-.301-.019-.464.132-.614.136-.135.301-.351.451-.526.151-.176.201-.301.302-.502.1-.2.05-.376-.025-.526-.075-.15-.677-1.631-.927-2.233-.244-.587-.492-.507-.677-.517l-.577-.01c-.2 0-.527.075-.802.376-.276.301-1.053 1.029-1.053 2.509 0 1.48 1.079 2.909 1.229 3.11.151.2 2.124 3.243 5.145 4.548.719.311 1.28.497 1.718.636.722.23 1.378.197 1.898.12.579-.087 1.78-.727 2.03-1.43.251-.702.251-1.304.176-1.43-.076-.126-.276-.201-.577-.351zm-5.466 7.618a9.92 9.92 0 0 1-5.06-1.387l-.363-.215-3.761.986 1.004-3.667-.236-.375a9.927 9.927 0 0 1-1.52-5.342c0-5.485 4.464-9.948 9.949-9.948 2.658 0 5.158 1.036 7.037 2.915 1.879 1.878 2.914 4.378 2.913 7.036 0 5.487-4.463 9.952-9.963 9.952zm8.455-18.407A11.89 11.89 0 0 0 12.006 0C5.385 0 .002 5.383 0 12.004c0 2.112.551 4.174 1.597 5.99L0 24l6.177-1.62a11.97 11.97 0 0 0 5.829 1.503h.005c6.621 0 12.004-5.383 12.006-12.005 0-3.207-1.249-6.223-3.551-8.528z"/></svg>'
      },
      youtube: {
        name: 'YouTube',
        color: '#FF0000',
        badgeBg: 'rgba(239, 68, 68, 0.16)',
        badgeBorder: 'rgba(239, 68, 68, 0.45)',
        badgeColor: '#f87171',
        defaultTitle: 'YouTube Official',
        defaultBadge: 'Gameplay & Proofs',
        placeholder: 'https://youtube.com/@whitexstore',
        ctaText: 'Watch Showcase ▶',
        iconSvg: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/></svg>'
      },
      instagram: {
        name: 'Instagram',
        color: '#E1306C',
        badgeBg: 'rgba(225, 48, 108, 0.16)',
        badgeBorder: 'rgba(225, 48, 108, 0.45)',
        badgeColor: '#f472b6',
        defaultTitle: 'Instagram Official',
        defaultBadge: 'Clips & Highlights',
        placeholder: 'https://instagram.com/whitexstore',
        ctaText: 'Follow on Instagram ',
        iconSvg: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z"/></svg>'
      },
      twitter: {
        name: 'X / Twitter',
        color: '#1DA1F2',
        badgeBg: 'rgba(29, 161, 242, 0.16)',
        badgeBorder: 'rgba(29, 161, 242, 0.45)',
        badgeColor: '#38bdf8',
        defaultTitle: 'Official X Profile',
        defaultBadge: 'News & Announcements',
        placeholder: 'https://x.com/whitexstore',
        ctaText: 'Follow on X 𝕏',
        iconSvg: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>'
      },
      tiktok: {
        name: 'TikTok',
        color: '#00f2fe',
        badgeBg: 'rgba(0, 242, 254, 0.16)',
        badgeBorder: 'rgba(0, 242, 254, 0.45)',
        badgeColor: '#67e8f9',
        defaultTitle: 'TikTok Gaming',
        defaultBadge: 'Gameplay Clips & Viral Shorts',
        placeholder: 'https://tiktok.com/@whitexstore',
        ctaText: 'Watch on TikTok ',
        iconSvg: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.99v9.19c.02 1.94-.7 3.91-2.07 5.27-1.37 1.37-3.33 2.11-5.27 2.05-1.95-.03-3.89-.83-5.21-2.26-1.34-1.43-1.99-3.47-1.78-5.43.2-1.93 1.25-3.75 2.87-4.83 1.63-1.08 3.73-1.35 5.59-.72v4.06c-.84-.33-1.81-.33-2.63.02-.82.35-1.46 1.07-1.69 1.94-.23.87-.04 1.83.5 2.51.54.69 1.4 1.09 2.28 1.06.87-.02 1.7-.44 2.22-1.15.52-.71.74-1.62.69-2.51V.02z"/></svg>'
      },
      facebook: {
        name: 'Facebook',
        color: '#1877F2',
        badgeBg: 'rgba(24, 119, 242, 0.16)',
        badgeBorder: 'rgba(24, 119, 242, 0.45)',
        badgeColor: '#60a5fa',
        defaultTitle: 'Facebook Official',
        defaultBadge: 'Community & Customer Support',
        placeholder: 'https://facebook.com/whitexstore',
        ctaText: 'Visit Facebook ',
        iconSvg: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/></svg>'
      },
      twitch: {
        name: 'Twitch',
        color: '#9146FF',
        badgeBg: 'rgba(145, 70, 255, 0.16)',
        badgeBorder: 'rgba(145, 70, 255, 0.45)',
        badgeColor: '#c084fc',
        defaultTitle: 'Twitch Official',
        defaultBadge: 'Live Streaming Gameplay',
        placeholder: 'https://twitch.tv/whitexstore',
        ctaText: 'Watch on Twitch ',
        iconSvg: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M2.149 0l-1.61 4.148v16.554h5.277v3.298h3.315l3.3-3.298h4.526L23.46 14.2V0H2.15zm19.14 13.064l-3.3 3.298H12.44l-3.3 3.298v-3.298H4.628V2.149h16.66v10.915zm-4.148-6.191h-2.15v6.192h2.15V6.873zm-6.192 0h-2.15v6.192h2.15V6.873z"/></svg>'
      },
      custom: {
        name: 'Custom Channel',
        color: '#f59e0b',
        badgeBg: 'rgba(245, 158, 11, 0.16)',
        badgeBorder: 'rgba(245, 158, 11, 0.45)',
        badgeColor: '#fbbf24',
        defaultTitle: 'Community Link',
        defaultBadge: 'Official Link',
        placeholder: 'https://...',
        ctaText: 'Open Link ↗',
        iconSvg: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M12 0C5.373 0 0 5.373 0 12s5.373 12 12 12 12-5.373 12-12S18.627 0 12 0zm1 17.93c-3.95-.49-7-3.85-7-7.93 0-.62.08-1.21.21-1.79L9 15v1c0 1.1.9 2 2 2v-.07zm6.9-2.54c-.26-.81-1-1.39-1.9-1.39h-1v-3c0-.55-.45-1-1-1H8v-2h2c.55 0 1-.45 1-1V5h2c1.1 0 2-.9 2-2v-.41c2.93 1.19 5 4.06 5 7.41 0 2.08-.8 3.97-2.1 5.39z"/></svg>'
      }
    };

    function getSocialPlatformMeta(platform, icon) {
      const key = (platform || 'custom').toLowerCase();
      const meta = SOCIAL_PLATFORMS[key] || SOCIAL_PLATFORMS.custom;
      return meta;
    }

    async function loadAdminSocialLinks() {
      const tbody = document.getElementById('admin-social-links-tbody');
      if (tbody) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:2rem; color:var(--text-dim);">Loading social accounts...</td></tr>`;
      }

      try {
        const res = await fetch('/api/admin/social-links', { credentials: 'include' });
        const data = await res.json();

        if (data.success && Array.isArray(data.social_links)) {
          globalSocialLinks = data.social_links;
          updateSocialStats();
          filterSocialLinks();
          renderAdminSocialLivePreview(globalSocialLinks);
        } else {
          showToast(data.message || 'Failed to load social accounts', 'error');
        }
      } catch (err) {
        console.error('[Admin Social Links] Load error:', err);
        showToast('Error loading social accounts', 'error');
      }
    }

    function updateSocialStats() {
      const total = globalSocialLinks.length;
      const active = globalSocialLinks.filter(l => l.is_active).length;
      const inactive = total - active;

      const totalEl = document.getElementById('soc-stat-total');
      const activeEl = document.getElementById('soc-stat-active');
      const inactiveEl = document.getElementById('soc-stat-inactive');

      if (totalEl) totalEl.textContent = total;
      if (activeEl) activeEl.textContent = active;
      if (inactiveEl) inactiveEl.textContent = inactive;
    }

    function filterSocialLinks() {
      const search = (document.getElementById('soc-search-input')?.value || '').toLowerCase().trim();
      const platformFilter = document.getElementById('soc-filter-platform')?.value || 'all';
      const statusFilter = document.getElementById('soc-filter-status')?.value || 'all';

      let filtered = [...globalSocialLinks];

      if (platformFilter !== 'all') {
        filtered = filtered.filter(l => (l.platform || '').toLowerCase() === platformFilter);
      }

      if (statusFilter === 'active') {
        filtered = filtered.filter(l => l.is_active);
      } else if (statusFilter === 'inactive') {
        filtered = filtered.filter(l => !l.is_active);
      }

      if (search) {
        filtered = filtered.filter(l =>
          (l.title || '').toLowerCase().includes(search) ||
          (l.url || '').toLowerCase().includes(search) ||
          (l.platform || '').toLowerCase().includes(search) ||
          (l.badge || '').toLowerCase().includes(search)
        );
      }

      renderSocialLinksTable(filtered);
    }

    function renderSocialLinksTable(links) {
      const tbody = document.getElementById('admin-social-links-tbody');
      if (!tbody) return;

      if (!links || links.length === 0) {
        tbody.innerHTML = `
          <tr>
            <td colspan="6" style="text-align: center; padding: 2.5rem; color: var(--text-dim);">
              No social media accounts found. Click <strong>+ Add Social Account</strong> above to add your Discord, Telegram, or WhatsApp!
            </td>
          </tr>
        `;
        return;
      }

      tbody.innerHTML = links.map(link => {
        const meta = getSocialPlatformMeta(link.platform, link.icon);
        const isActive = link.is_active !== false && link.is_active !== 'false';

        return `
          <tr id="soc-row-${link.id}">
            <td style="font-weight: 700; color: #fff; font-size: 0.95rem; text-align: center;">
              #${link.sort_order || 0}
            </td>
            <td>
              <div style="display: flex; align-items: center; gap: 0.65rem;">
                <div style="width: 34px; height: 34px; border-radius: 8px; background: ${meta.badgeBg}; border: 1px solid ${meta.badgeBorder}; color: ${meta.color}; display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
                  ${meta.iconSvg}
                </div>
                <div>
                  <strong style="color: #fff; font-size: 0.92rem; text-transform: capitalize;">${escapeHtml(meta.name)}</strong>
                  <div style="font-size: 0.72rem; color: var(--text-dim); text-transform: uppercase;">Key: ${escapeHtml(link.platform)}</div>
                </div>
              </div>
            </td>
            <td>
              <div style="font-weight: 600; color: #fff; font-size: 0.92rem;">${escapeHtml(link.title)}</div>
              ${link.badge ? `
                <div style="display: inline-block; margin-top: 3px; font-size: 0.72rem; padding: 2px 8px; border-radius: 12px; background: ${meta.badgeBg}; color: ${meta.badgeColor}; border: 1px solid ${meta.badgeBorder}; font-weight: 600;">
                  ${escapeHtml(link.badge)}
                </div>
              ` : ''}
            </td>
            <td>
              <div style="display: flex; align-items: center; gap: 0.5rem; max-width: 320px;">
                <a href="${escapeHtml(link.url)}" target="_blank" rel="noopener noreferrer" style="color: var(--primary); text-decoration: none; font-size: 0.85rem; word-break: break-all;" title="Open URL in new tab">
                  ${escapeHtml(link.url)} ↗
                </a>
                <button type="button" class="btn btn-outline btn-sm" onclick="copySocialUrl('${escapeHtml(link.url)}')" style="padding: 2px 6px; font-size: 0.72rem;" title="Copy URL">
                  
                </button>
              </div>
            </td>
            <td style="text-align: center;">
              <button type="button" 
                      class="btn-action-toggle" 
                      onclick="toggleSocialLinkActive(${link.id}, ${!isActive})"
                      style="${isActive ? 'background: rgba(16, 185, 129, 0.15); border-color: #10b981; color: #34d399;' : 'background: rgba(100, 116, 139, 0.15); border-color: #64748b; color: #94a3b8;'}"
                      title="Click to ${isActive ? 'hide from' : 'show on'} live store">
                ${isActive ? ' Active (Live)' : ' Hidden (Off)'}
              </button>
            </td>
            <td style="text-align: right; white-space: nowrap;">
              <div style="display: inline-flex; gap: 0.4rem;">
                <button type="button" class="btn-action-edit" onclick="editSocialLink(${link.id})" title="Edit Channel">
                   Edit
                </button>
                <a href="${escapeHtml(link.url)}" target="_blank" rel="noopener noreferrer" class="btn-action-edit" style="text-decoration: none;" title="Open link">
                  ↗ Test
                </a>
                <button type="button" class="btn-action-del" onclick="deleteSocialLink(${link.id})" title="Delete Channel">
                  
                </button>
              </div>
            </td>
          </tr>
        `;
      }).join('');
    }

    function renderAdminSocialLivePreview(links) {
      const container = document.getElementById('soc-admin-live-preview');
      if (!container) return;

      const activeLinks = (links || []).filter(l => l.is_active);

      if (activeLinks.length === 0) {
        container.innerHTML = `
          <div style="grid-column: 1/-1; text-align: center; padding: 2rem; color: var(--text-dim); background: rgba(0,0,0,0.25); border-radius: 8px; border: 1px dashed rgba(255,255,255,0.1);">
            No active social accounts currently visible on the homepage. Activate or add accounts above to display them.
          </div>
        `;
        return;
      }

      container.innerHTML = activeLinks.map(l => {
        const meta = getSocialPlatformMeta(l.platform, l.icon);
        return `
          <div style="background: var(--bg-card); border: 1px solid ${meta.badgeBorder}; border-radius: 12px; padding: 1.25rem; display: flex; flex-direction: column; justify-content: space-between; position: relative; overflow: hidden; box-shadow: 0 4px 18px rgba(0,0,0,0.35);">
            <div style="position: absolute; top: -20px; right: -20px; width: 80px; height: 80px; background: ${meta.badgeBg}; border-radius: 50%; filter: blur(25px); pointer-events: none;"></div>
            
            <div>
              <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.75rem;">
                <div style="width: 40px; height: 40px; border-radius: 10px; background: ${meta.badgeBg}; border: 1px solid ${meta.badgeBorder}; color: ${meta.color}; display: flex; align-items: center; justify-content: center;">
                  ${meta.iconSvg}
                </div>
                <span style="font-size: 0.72rem; padding: 3px 8px; border-radius: 20px; background: rgba(16, 185, 129, 0.15); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.3); font-weight: 700; display: inline-flex; align-items: center; gap: 4px;">
                  <span style="width: 6px; height: 6px; border-radius: 50%; background: #34d399; box-shadow: 0 0 6px #34d399;"></span> LIVE
                </span>
              </div>
              <h4 style="color: #fff; margin: 0 0 0.3rem 0; font-size: 1.05rem;">${escapeHtml(l.title)}</h4>
              <p style="color: var(--text-dim); font-size: 0.82rem; margin: 0 0 1rem 0;">${escapeHtml(l.badge || meta.defaultBadge)}</p>
            </div>

            <a href="${escapeHtml(l.url)}" target="_blank" rel="noopener noreferrer" style="background: ${meta.badgeBg}; border: 1px solid ${meta.badgeBorder}; color: ${meta.color}; font-weight: 700; font-size: 0.85rem; border-radius: 8px; padding: 8px 14px; text-align: center; text-decoration: none; display: block; transition: all 0.2s ease;">
              ${escapeHtml(meta.ctaText)}
            </a>
          </div>
        `;
      }).join('');
    }

    function openAddSocialLinkModal() {
      document.getElementById('social-modal-title').textContent = '+ Add Social Media Channel';
      document.getElementById('form-social-link').reset();
      document.getElementById('soc-id').value = '';
      document.getElementById('soc-platform').value = 'discord';
      document.getElementById('soc-order').value = String(globalSocialLinks.length + 1);
      document.getElementById('soc-is-active').checked = true;

      onSocialPlatformSelect();
      openModal('modal-social-link');
    }

    function editSocialLink(id) {
      const link = globalSocialLinks.find(l => l.id === id);
      if (!link) return;

      document.getElementById('social-modal-title').textContent = `Edit Channel: ${link.title}`;
      document.getElementById('soc-id').value = link.id;
      document.getElementById('soc-platform').value = link.platform || 'discord';
      document.getElementById('soc-title').value = link.title || '';
      document.getElementById('soc-url').value = link.url || '';
      document.getElementById('soc-badge').value = link.badge || '';
      document.getElementById('soc-icon').value = link.icon || '';
      document.getElementById('soc-order').value = link.sort_order || 0;
      document.getElementById('soc-is-active').checked = link.is_active !== false && link.is_active !== 'false';

      updateSocialModalPreview();
      openModal('modal-social-link');
    }

    function onSocialPlatformSelect() {
      const platform = document.getElementById('soc-platform').value;
      const meta = SOCIAL_PLATFORMS[platform] || SOCIAL_PLATFORMS.custom;

      const titleInput = document.getElementById('soc-title');
      const urlInput = document.getElementById('soc-url');
      const badgeInput = document.getElementById('soc-badge');
      const iconInput = document.getElementById('soc-icon');

      urlInput.placeholder = meta.placeholder;
      if (!iconInput.value || iconInput.value in SOCIAL_PLATFORMS) {
        iconInput.value = platform;
      }

      // If user hasn't typed custom title yet, provide suggestion
      if (!titleInput.value || Object.values(SOCIAL_PLATFORMS).some(p => p.defaultTitle === titleInput.value)) {
        titleInput.value = meta.defaultTitle;
      }
      if (!badgeInput.value || Object.values(SOCIAL_PLATFORMS).some(p => p.defaultBadge === badgeInput.value)) {
        badgeInput.value = meta.defaultBadge;
      }

      updateSocialModalPreview();
    }

    function updateSocialModalPreview() {
      const container = document.getElementById('soc-modal-card-preview');
      if (!container) return;

      const platform = document.getElementById('soc-platform')?.value || 'discord';
      const title = document.getElementById('soc-title')?.value || 'Official Community Server';
      const url = document.getElementById('soc-url')?.value || '#';
      const badge = document.getElementById('soc-badge')?.value || 'Join 2,500+ Members';
      const meta = getSocialPlatformMeta(platform);

      container.innerHTML = `
        <div style="background: #0f1220; border: 1px solid ${meta.badgeBorder}; border-radius: 10px; padding: 1rem; display: flex; align-items: center; justify-content: space-between; gap: 1rem; flex-wrap: wrap;">
          <div style="display: flex; align-items: center; gap: 0.75rem;">
            <div style="width: 38px; height: 38px; border-radius: 8px; background: ${meta.badgeBg}; border: 1px solid ${meta.badgeBorder}; color: ${meta.color}; display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
              ${meta.iconSvg}
            </div>
            <div>
              <div style="font-weight: 700; color: #fff; font-size: 0.95rem;">${escapeHtml(title)}</div>
              <div style="font-size: 0.78rem; color: ${meta.badgeColor}; font-weight: 600;">${escapeHtml(badge)}</div>
            </div>
          </div>
          <span style="background: ${meta.badgeBg}; color: ${meta.color}; border: 1px solid ${meta.badgeBorder}; font-size: 0.8rem; font-weight: 700; padding: 6px 12px; border-radius: 6px;">
            ${escapeHtml(meta.ctaText)}
          </span>
        </div>
      `;
    }

    async function toggleSocialLinkActive(id, newStatus) {
      try {
        const res = await fetch('/api/admin/social-links', {
          method: 'PATCH',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, is_active: newStatus })
        });
        const data = await res.json();
        if (data.success) {
          showToast(`Channel ${newStatus ? 'activated on live store' : 'hidden from live store'}!`, 'success');
          loadAdminSocialLinks();
        } else {
          showToast(data.message || 'Failed to toggle status', 'error');
        }
      } catch (err) {
        showToast('Network error toggling channel status', 'error');
      }
    }

    async function deleteSocialLink(id) {
      const link = globalSocialLinks.find(l => l.id === id);
      const name = link ? link.title : 'this channel';

      if (!confirm(`Are you sure you want to delete "${name}" from your social media channels?`)) {
        return;
      }

      try {
        const res = await fetch(`/api/admin/social-links?id=${id}`, {
          method: 'DELETE',
          credentials: 'include'
        });
        const data = await res.json();
        if (data.success) {
          showToast('Social media channel deleted successfully!', 'success');
          loadAdminSocialLinks();
        } else {
          showToast(data.message || 'Failed to delete channel', 'error');
        }
      } catch (err) {
        showToast('Network error deleting channel: ' + err.message, 'error');
      }
    }

    async function handleSocialLinkSubmit(e) {
      e.preventDefault();
      const btn = document.getElementById('btn-save-social-link');
      const id = document.getElementById('soc-id').value.trim();

      const payload = {
        platform: document.getElementById('soc-platform').value.trim(),
        title: document.getElementById('soc-title').value.trim(),
        url: document.getElementById('soc-url').value.trim(),
        badge: document.getElementById('soc-badge').value.trim(),
        icon: document.getElementById('soc-icon').value.trim(),
        sort_order: parseInt(document.getElementById('soc-order').value, 10) || 0,
        is_active: document.getElementById('soc-is-active').checked
      };

      if (!payload.title) {
        showToast('Please enter a display title', 'error');
        return;
      }
      if (!payload.url) {
        showToast('Please enter a target URL', 'error');
        return;
      }

      btn.disabled = true;
      btn.textContent = 'Saving Channel... ';

      try {
        const isEdit = Boolean(id);
        if (isEdit) payload.id = parseInt(id, 10);

        const res = await fetch('/api/admin/social-links', {
          method: isEdit ? 'PUT' : 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });

        const data = await res.json();
        if (!res.ok || !data.success) {
          showToast(data.message || 'Failed to save social channel', 'error');
          return;
        }

        showToast(data.message || 'Social channel saved successfully! ', 'success');
        closeModal('modal-social-link');
        loadAdminSocialLinks();
      } catch (err) {
        showToast('Error saving social channel: ' + err.message, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Save Social Channel ';
      }
    }

    function copySocialUrl(url) {
      if (navigator.clipboard) {
        navigator.clipboard.writeText(url).then(() => {
          showToast('URL copied to clipboard! ', 'success');
        }).catch(() => {
          showToast('Could not copy URL', 'info');
        });
      } else {
        showToast('Copied: ' + url, 'info');
      }
    }

    /* ==============================================================
       REDEEM CODES & DISCOUNT VOUCHERS
       ============================================================== */
    let globalRedeemCodes = [];

    async function loadAdminRedeemCodes() {
      const tbody = document.getElementById('admin-redeem-codes-tbody');
      if (!tbody) return;

      tbody.innerHTML = `<tr><td colspan="8" style="text-align: center; padding: 2rem; color: var(--text-dim);">Loading redeem codes...</td></tr>`;

      try {
        const res = await fetch('/api/admin/redeem-codes', { credentials: 'include' });
        const data = await res.json();

        if (!data.success) {
          tbody.innerHTML = `<tr><td colspan="8" style="text-align: center; padding: 2rem; color: var(--danger);">Failed to load redeem codes: ${escapeHtml(data.message || '')}</td></tr>`;
          return;
        }

        globalRedeemCodes = data.redeem_codes || [];

        // Update Stats Badges
        if (data.stats) {
          document.getElementById('rc-stat-total').textContent = data.stats.total || 0;
          document.getElementById('rc-stat-active').textContent = data.stats.active || 0;
          document.getElementById('rc-stat-expired').textContent = data.stats.expired || 0;
          document.getElementById('rc-stat-used').textContent = data.stats.total_redemptions || 0;
        }

        renderAdminRedeemCodes(globalRedeemCodes);
      } catch (err) {
        console.error('Error loading redeem codes:', err);
        tbody.innerHTML = `<tr><td colspan="8" style="text-align: center; padding: 2rem; color: var(--danger);">Network error loading redeem codes.</td></tr>`;
      }
    }

    function renderAdminRedeemCodes(codes) {
      const tbody = document.getElementById('admin-redeem-codes-tbody');
      if (!tbody) return;

      if (!codes || codes.length === 0) {
        tbody.innerHTML = `
          <tr>
            <td colspan="8" style="text-align: center; padding: 3rem; color: var(--text-dim);">
              <div style="font-size: 2rem; margin-bottom: 0.5rem;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;flex-shrink:0;"><polyline points='20 12 20 22 4 22 4 12'/><rect x='2' y='7' width='20' height='5'/><line x1='12' y1='22' x2='12' y2='7'/></svg></div>
              <div>No redeem codes created yet.</div>
              <button class="btn btn-primary btn-sm btn-glow" style="margin-top: 1rem;" onclick="openAddRedeemCodeModal()">
                + Generate First Code
              </button>
            </td>
          </tr>
        `;
        return;
      }

      const now = new Date();

      tbody.innerHTML = codes.map(rc => {
        const expiryDate = new Date(rc.valid_until);
        const isExpired = expiryDate < now;
        const isExhausted = rc.max_uses > 0 && rc.used_count >= rc.max_uses;

        // Badge color and label
        let badgeHtml = '';
        if (rc.status === 'inactive') {
          badgeHtml = '<span class="badge" style="background: rgba(100, 116, 139, 0.2); color: #94a3b8; border: 1px solid rgba(100, 116, 139, 0.4);">Disabled</span>';
        } else if (isExpired) {
          badgeHtml = '<span class="badge badge-danger">Expired</span>';
        } else if (isExhausted) {
          badgeHtml = '<span class="badge badge-warning">Limit Reached</span>';
        } else {
          badgeHtml = '<span class="badge badge-undetected">Active <svg width=\"14\" height=\"14\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" style=\"display:inline-block;vertical-align:-2px;flex-shrink:0;\"><polyline points=\'20 6 9 17 4 12\'/></svg></span>';
        }

        const isFreePlan = rc.reward_mode === 'free_plan';
        const targetMeta = rc.product_name
          ? `<div style="font-size: 0.74rem; color: #cbd5e1; margin-top: 4px; font-weight: 600;">${escapeHtml(rc.product_name)}${rc.plan_name ? ' · ' + escapeHtml(rc.plan_name) : ' · Any Plan'}</div>`
          : `<div style="font-size: 0.72rem; color: var(--text-dim); margin-top: 3px;">All Products</div>`;

        const discountBadge = isFreePlan
          ? `<span style="background: rgba(16, 185, 129, 0.16); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.38); font-weight: 800; padding: 3px 8px; border-radius: 6px; font-size: 0.8rem;">FREE KEY (100%)</span>${targetMeta}`
          : (rc.discount_type === 'percent'
            ? `<span style="background: rgba(56, 189, 248, 0.15); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.3); font-weight: 800; padding: 3px 8px; border-radius: 6px; font-size: 0.85rem;">${rc.discount_value}% OFF</span>${targetMeta}`
            : `<span style="background: rgba(52, 211, 153, 0.15); color: #34d399; border: 1px solid rgba(52, 211, 153, 0.3); font-weight: 800; padding: 3px 8px; border-radius: 6px; font-size: 0.85rem;">$${parseFloat(rc.discount_value).toFixed(2)} OFF</span>${targetMeta}`);

        const usageText = rc.max_uses > 0
          ? `<strong>${rc.used_count}</strong> / ${rc.max_uses}`
          : `<strong>${rc.used_count}</strong> / <span style="color:var(--text-dim)">∞ Unlimited</span>`;

        const formattedExpiry = expiryDate.toLocaleString('en-US', {
          year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
        });

        // Time remaining or time expired
        const diffMs = expiryDate - now;
        let diffLabel = '';
        if (diffMs > 0) {
          const daysLeft = Math.floor(diffMs / (1000 * 60 * 60 * 24));
          const hoursLeft = Math.floor((diffMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
          if (daysLeft > 0) {
            diffLabel = `<small style="color: #34d399; display: block;">Expires in ${daysLeft}d ${hoursLeft}h</small>`;
          } else {
            diffLabel = `<small style="color: #fbbf24; display: block;">Expires in ${hoursLeft} hours</small>`;
          }
        } else {
          diffLabel = `<small style="color: #f87171; display: block;">Expired on ${formattedExpiry}</small>`;
        }

        const isCurrentlyActive = rc.status === 'active';
        const toggleBtnText = isCurrentlyActive ? 'Disable' : 'Enable';
        const toggleBtnClass = isCurrentlyActive ? 'btn-outline' : 'btn-success';

        return `
          <tr>
            <td>
              <div style="display: flex; align-items: center; gap: 0.5rem;">
                <span class="license-key-pill" style="font-family: monospace; font-size: 0.95rem; font-weight: 800; color: #fff;">${escapeHtml(rc.code)}</span>
                <button type="button" class="btn btn-outline btn-sm" onclick="copyRedeemCode('${escapeHtml(rc.code)}')" title="Copy Code" style="padding: 2px 7px; font-size: 0.72rem;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;flex-shrink:0;"><rect x='9' y='9' width='13' height='13' rx='2' ry='2'/><path d='M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1'/></svg></button>
              </div>
            </td>
            <td>${discountBadge}</td>
            <td>
              <div style="font-size: 0.86rem; color: #fff;">${formattedExpiry}</div>
              ${diffLabel}
            </td>
            <td style="font-size: 0.88rem;">${usageText}</td>
            <td>${badgeHtml}</td>
            <td style="max-width: 180px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.8rem; color: var(--text-dim);" title="${escapeHtml(rc.notes || '')}">
              ${escapeHtml(rc.notes || '-')}
            </td>
            <td style="font-size: 0.8rem; color: var(--text-dim);">${new Date(rc.created_at).toLocaleDateString()}</td>
            <td>
              <div style="display: flex; gap: 0.4rem; align-items: center;">
                <button type="button" class="btn ${toggleBtnClass} btn-sm" onclick="toggleRedeemCodeStatus(${rc.id}, '${rc.status}')" style="padding: 4px 10px; font-size: 0.78rem;">
                  ${toggleBtnText}
                </button>
                <button type="button" class="btn btn-outline btn-sm" onclick="deleteRedeemCode(${rc.id}, '${escapeHtml(rc.code)}')" style="color: #ef4444; border-color: rgba(239, 68, 68, 0.35); padding: 4px 10px; font-size: 0.78rem;">
                  Del
                </button>
              </div>
            </td>
          </tr>
        `;
      }).join('');
    }

    function filterAdminRedeemCodes() {
      const search = (document.getElementById('rc-search-input')?.value || '').toLowerCase().trim();
      const typeFilter = document.getElementById('rc-filter-type')?.value || 'all';
      const statusFilter = document.getElementById('rc-filter-status')?.value || 'all';
      const now = new Date();

      const filtered = globalRedeemCodes.filter(rc => {
        // Search
        if (search) {
          const codeMatch = rc.code.toLowerCase().includes(search);
          const notesMatch = (rc.notes || '').toLowerCase().includes(search);
          const prodMatch = (rc.product_name || '').toLowerCase().includes(search);
          const planMatch = (rc.plan_name || '').toLowerCase().includes(search);
          if (!codeMatch && !notesMatch && !prodMatch && !planMatch) return false;
        }

        // Type
        if (typeFilter === 'free_plan') {
          if (rc.reward_mode !== 'free_plan') return false;
        } else if (typeFilter !== 'all' && rc.discount_type !== typeFilter) {
          return false;
        }

        // Status
        if (statusFilter !== 'all') {
          const isExpired = new Date(rc.valid_until) < now;
          const isExhausted = rc.max_uses > 0 && rc.used_count >= rc.max_uses;

          if (statusFilter === 'active') {
            if (rc.status !== 'active' || isExpired || isExhausted) return false;
          } else if (statusFilter === 'expired') {
            if (!isExpired) return false;
          } else if (statusFilter === 'exhausted') {
            if (!isExhausted) return false;
          } else if (statusFilter === 'inactive') {
            if (rc.status !== 'inactive') return false;
          }
        }

        return true;
      });

      renderAdminRedeemCodes(filtered);
    }

    async function openAddRedeemCodeModal() {
      const form = document.getElementById('form-redeem-code');
      if (form) form.reset();

      const modeSel = document.getElementById('rc-reward-mode');
      if (modeSel) modeSel.value = 'free_plan';

      setRedeemQuickExpiry(168);
      updateDiscountLabel();
      openModal('modal-redeem-code');

      await Promise.all([ensureProductsLoaded(), ensurePlansLoaded()]);
      populateRedeemProductDropdown();
      onRedeemModeChange();
    }

    function populateRedeemProductDropdown() {
      const prodSel = document.getElementById('rc-product-id');
      if (!prodSel) return;
      const mode = document.getElementById('rc-reward-mode')?.value || 'free_plan';
      const firstLabel = mode === 'free_plan' ? '-- Select Target Product --' : 'All Store Products (Global)';
      prodSel.innerHTML = `<option value="">${firstLabel}</option>` +
        (globalProducts || []).map(p => `<option value="${p.id}">${escapeHtml(p.name)} (${escapeHtml(p.category || 'Panel')})</option>`).join('');
      onRedeemProductChange();
    }

    function onRedeemModeChange() {
      const mode = document.getElementById('rc-reward-mode')?.value || 'free_plan';
      const discWrap = document.getElementById('rc-discount-fields-wrap');
      const valInput = document.getElementById('rc-value');
      const prodSel = document.getElementById('rc-product-id');
      const prodLabel = document.getElementById('rc-product-label');
      const maxUsesInp = document.getElementById('rc-max-uses');

      const isFree = mode === 'free_plan';
      if (discWrap) discWrap.style.display = isFree ? 'none' : 'grid';
      if (valInput) valInput.required = !isFree;
      if (prodLabel) prodLabel.textContent = isFree ? 'Target Product *' : 'Restrict to Product (Optional)';
      if (prodSel && prodSel.options.length > 0 && prodSel.options[0].value === '') {
        prodSel.options[0].textContent = isFree ? '-- Select Target Product --' : 'All Store Products (Global)';
      }
      if (maxUsesInp && isFree && (!maxUsesInp.value || maxUsesInp.value === '0')) {
        maxUsesInp.value = '1';
      }
    }

    function onRedeemProductChange() {
      const prodId = parseInt(document.getElementById('rc-product-id')?.value || '0', 10);
      const planSel = document.getElementById('rc-plan-id');
      if (!planSel) return;

      if (!prodId) {
        planSel.innerHTML = '<option value="">Any Plan Selected by Client</option>';
        return;
      }

      const matchingPlans = (globalPlans || []).filter(pl => parseInt(pl.product_id, 10) === prodId);
      planSel.innerHTML = '<option value="">Any Plan Selected by Client</option>' +
        matchingPlans.map(pl => {
          const price = parseFloat(pl.price_usd || 0).toFixed(2);
          return `<option value="${pl.id}">${escapeHtml(pl.plan_name)} (${pl.days || 1} ${escapeHtml(pl.duration_type || 'Days')} — $${price})</option>`;
        }).join('');
    }

    function randomizeRedeemCode() {
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      let rand = '';
      for (let i = 0; i < 6; i++) {
        rand += chars.charAt(Math.floor(Math.random() * chars.length));
      }
      const code = 'WX-' + rand;
      document.getElementById('rc-code').value = code;
    }

    function setRedeemQuickExpiry(hours) {
      const target = new Date(Date.now() + hours * 60 * 60 * 1000);
      // Format as YYYY-MM-DDTHH:mm for datetime-local
      const year = target.getFullYear();
      const month = String(target.getMonth() + 1).padStart(2, '0');
      const day = String(target.getDate()).padStart(2, '0');
      const hr = String(target.getHours()).padStart(2, '0');
      const min = String(target.getMinutes()).padStart(2, '0');
      const formatted = `${year}-${month}-${day}T${hr}:${min}`;
      const input = document.getElementById('rc-valid-until');
      if (input) input.value = formatted;
    }

    function updateDiscountLabel() {
      const type = document.getElementById('rc-type')?.value;
      const label = document.getElementById('rc-value-label');
      const input = document.getElementById('rc-value');
      if (!label || !input) return;

      if (type === 'percent') {
        label.textContent = 'Discount Percentage (%) *';
        input.placeholder = 'e.g. 20 (for 20% off)';
        input.max = 100;
      } else {
        label.textContent = 'Discount Amount ($ USD) *';
        input.placeholder = 'e.g. 5.00 (for $5 flat off)';
        input.removeAttribute('max');
      }
    }

    async function handleRedeemCodeSubmit(e) {
      e.preventDefault();
      const btn = document.getElementById('btn-save-redeem-code');
      const code = document.getElementById('rc-code').value.trim().toUpperCase();
      const rewardMode = document.getElementById('rc-reward-mode')?.value || 'discount';
      const productIdVal = document.getElementById('rc-product-id')?.value || '';
      const planIdVal = document.getElementById('rc-plan-id')?.value || '';
      const type = document.getElementById('rc-type').value;
      const val = parseFloat(document.getElementById('rc-value').value);
      const validUntil = document.getElementById('rc-valid-until').value;
      const maxUses = parseInt(document.getElementById('rc-max-uses').value, 10) || 0;
      const status = document.getElementById('rc-status').value;
      const notes = document.getElementById('rc-notes').value.trim();

      if (!code) {
        showToast('Redeem code is required', 'warning');
        return;
      }
      if (rewardMode === 'free_plan' && !productIdVal) {
        showToast('Please select a Product for this Free Plan redeem code', 'warning');
        return;
      }
      if (rewardMode !== 'free_plan') {
        if (isNaN(val) || val <= 0) {
          showToast('Discount value must be greater than 0', 'warning');
          return;
        }
        if (type === 'percent' && val > 100) {
          showToast('Percentage discount cannot exceed 100%', 'warning');
          return;
        }
      }
      if (!validUntil) {
        showToast('Valid until expiration date is required', 'warning');
        return;
      }

      const expiryDate = new Date(validUntil);
      if (expiryDate <= new Date()) {
        showToast('Expiration date must be in the future', 'warning');
        return;
      }

      btn.disabled = true;
      btn.textContent = 'Generating... ';

      try {
        const res = await fetch('/api/admin/redeem-codes', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code,
            reward_mode: rewardMode,
            product_id: productIdVal ? parseInt(productIdVal, 10) : null,
            plan_id: planIdVal ? parseInt(planIdVal, 10) : null,
            discount_type: rewardMode === 'free_plan' ? 'percent' : type,
            discount_value: rewardMode === 'free_plan' ? 100 : val,
            valid_until: expiryDate.toISOString(),
            max_uses: maxUses,
            status,
            notes
          })
        });

        const data = await res.json();
        if (!res.ok || !data.success) {
          showToast(data.message || 'Failed to create redeem code', 'error');
          return;
        }

        showToast(`Redeem code "${code}" generated successfully! `, 'success');
        closeModal('modal-redeem-code');
        loadAdminRedeemCodes();
      } catch (err) {
        showToast('Network error generating redeem code: ' + err.message, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Generate Redeem Code ';
      }
    }

    async function toggleRedeemCodeStatus(id, currentStatus) {
      const newStatus = currentStatus === 'active' ? 'inactive' : 'active';
      try {
        const res = await fetch('/api/admin/redeem-codes', {
          method: 'PATCH',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, status: newStatus })
        });
        const data = await res.json();
        if (data.success) {
          showToast(`Code status changed to ${newStatus}.`, 'success');
          loadAdminRedeemCodes();
        } else {
          showToast(data.message || 'Failed to update status', 'error');
        }
      } catch (err) {
        showToast('Error toggling code status', 'error');
      }
    }

    async function deleteRedeemCode(id, code) {
      if (!confirm(`Are you sure you want to permanently delete redeem code "${code}"?`)) {
        return;
      }

      try {
        const res = await fetch(`/api/admin/redeem-codes?id=${id}`, {
          method: 'DELETE',
          credentials: 'include'
        });
        const data = await res.json();
        if (data.success) {
          showToast(`Redeem code "${code}" deleted.`, 'success');
          loadAdminRedeemCodes();
        } else {
          showToast(data.message || 'Failed to delete redeem code', 'error');
        }
      } catch (err) {
        showToast('Error deleting redeem code: ' + err.message, 'error');
      }
    }

    function copyRedeemCode(code) {
      if (navigator.clipboard) {
        navigator.clipboard.writeText(code).then(() => {
          showToast(`Code "${code}" copied to clipboard! `, 'success');
        }).catch(() => {
          showToast('Copied: ' + code, 'info');
        });
      } else {
        showToast('Copied: ' + code, 'info');
      }
    }

    /* ==============================================================
       REFERRAL PROGRAM & PRIZE CONTROLLER
       ============================================================== */
    let globalAdminReferrals = [];

    async function loadAdminReferrals() {
      const tbody = document.getElementById('admin-referrals-tbody');
      if (tbody) {
        tbody.innerHTML = `<tr><td colspan="9" style="text-align: center; padding: 2.5rem; color: var(--text-dim);">Loading referral records...</td></tr>`;
      }

      try {
        const res = await fetch('/api/admin/referrals', { credentials: 'include' });
        const data = await res.json();
        if (!data.success) {
          showToast(data.message || 'Failed to load referrals', 'error');
          return;
        }

        const settings = data.settings || {};
        const refRewardInput = document.getElementById('tab-ref-referrer-reward');
        const refNewInput = document.getElementById('tab-ref-referee-reward');
        const refLimitInput = document.getElementById('tab-ref-monthly-limit');
        const refEnabledCheck = document.getElementById('tab-ref-enabled');

        if (refRewardInput) refRewardInput.value = settings.reward_referrer_npr != null ? settings.reward_referrer_npr : 50;
        if (refNewInput) refNewInput.value = settings.reward_referee_npr != null ? settings.reward_referee_npr : 50;
        if (refLimitInput) refLimitInput.value = settings.monthly_limit || 1;
        if (refEnabledCheck) refEnabledCheck.checked = settings.enabled !== false;

        // Stats
        const stats = data.stats || {};
        const statTotal = document.getElementById('adm-stat-ref-total');
        const statPaid = document.getElementById('adm-stat-ref-paid');
        const statUsers = document.getElementById('adm-stat-ref-users');

        if (statTotal) {
          statTotal.innerHTML = `${stats.total_referrals || 0} <span style="font-size: 0.85rem; font-weight: 500; color: #34d399;">(${stats.completed_referrals || 0} Paid / ${stats.pending_referrals || 0} Awaiting 1st Buy)</span>`;
        }
        if (statPaid) statPaid.textContent = `NPR ${parseFloat(stats.total_rewards_paid_npr || 0).toLocaleString()}`;
        if (statUsers) statUsers.textContent = stats.active_referrers_count || 0;

        globalAdminReferrals = data.referrals || [];
        renderAdminReferrals(globalAdminReferrals);

      } catch (err) {
        console.error('Error loading referrals:', err);
        if (tbody) {
          tbody.innerHTML = `<tr><td colspan="9" style="text-align: center; padding: 2rem; color: #f87171;">Failed to load referrals: ${escapeHtml(err.message)}</td></tr>`;
        }
      }
    }

    function renderAdminReferrals(list) {
      const tbody = document.getElementById('admin-referrals-tbody');
      if (!tbody) return;

      if (!list || list.length === 0) {
        tbody.innerHTML = `
          <tr>
            <td colspan="9" style="text-align: center; padding: 2.5rem; color: var(--text-dim);">
              <div style="font-size: 1.5rem; margin-bottom: 0.5rem;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;flex-shrink:0;"><path d='M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2'/><circle cx='9' cy='7' r='4'/></svg></div>
              <div>No referral signups found. When clients invite friends with their unique code or link, records will appear here.</div>
            </td>
          </tr>`;
        return;
      }

      tbody.innerHTML = list.map((r, idx) => {
        const refName = r.referrer_name ? escapeHtml(r.referrer_name) : 'Unknown User';
        const refEmail = r.referrer_email ? escapeHtml(r.referrer_email) : 'N/A';
        const code = r.referral_code ? escapeHtml(r.referral_code) : '-';
        const newName = r.referee_name ? escapeHtml(r.referee_name) : 'New Gamer';
        const newEmail = r.referee_email ? escapeHtml(r.referee_email) : 'N/A';
        const referrerReward = parseFloat(r.reward_referrer_npr || 0);
        const refereeReward = parseFloat(r.reward_referee_npr || 0);
        const totalPaid = (referrerReward + refereeReward);
        const isCompleted = (r.status === 'completed');
        const dateStr = formatDate(r.rewarded_at || r.created_at);

        const statusBadge = isCompleted
          ? `<span class="badge badge-undetected" style="font-size: 0.72rem; padding: 2px 7px;">AWARDED ON BUY <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#10b981;vertical-align:middle;flex-shrink:0;"></span></span>${r.order_code ? `<div style="font-size: 0.7rem; color: #34d399; font-family: monospace; margin-top: 2px;">Order: ${escapeHtml(r.order_code)}</div>` : ''}`
          : `<span class="badge" style="background: rgba(234, 179, 8, 0.15); border: 1px solid rgba(234, 179, 8, 0.4); color: #facc15; font-size: 0.72rem; padding: 2px 7px;">AWAITING 1ST BUY <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;flex-shrink:0;"><circle cx='12' cy='12' r='10'/><polyline points='12 6 12 12 16 14'/></svg></span>`;

        const totalCell = isCompleted
          ? `<strong style="color: #34d399; font-family: var(--font-heading);">NPR ${totalPaid.toFixed(2)}</strong>`
          : `<span style="color: var(--text-dim); font-size: 0.78rem;">Pending Buy (NPR ${totalPaid.toFixed(2)})</span>`;

        return `
          <tr>
            <td style="color: var(--text-dim); font-size: 0.82rem;">${idx + 1}</td>
            <td>
              <div style="font-weight: 700; color: #fff;">${refName}</div>
              <div style="font-size: 0.76rem; color: var(--text-dim);">${refEmail}</div>
            </td>
            <td>
              <span class="license-key-pill" style="font-family: monospace; font-size: 0.85rem; font-weight: 700; color: #34d399; letter-spacing: 1px;">
                ${code}
              </span>
            </td>
            <td>
              <div style="font-weight: 700; color: #38bdf8;">${newName}</div>
              <div style="font-size: 0.76rem; color: var(--text-dim);">${newEmail}</div>
            </td>
            <td><strong style="color: #34d399;">NPR ${referrerReward.toFixed(2)}</strong></td>
            <td><strong style="color: #38bdf8;">NPR ${refereeReward.toFixed(2)}</strong></td>
            <td>${totalCell}</td>
            <td style="font-size: 0.82rem; color: var(--text-dim);">${dateStr}</td>
            <td>
              ${statusBadge}
            </td>
          </tr>
        `;
      }).join('');
    }

    function filterAdminReferrals() {
      const q = (document.getElementById('adm-ref-search-input')?.value || '').toLowerCase().trim();
      if (!q) {
        renderAdminReferrals(globalAdminReferrals);
        return;
      }
      const filtered = globalAdminReferrals.filter(r => {
        const refName = (r.referrer_name || '').toLowerCase();
        const refEmail = (r.referrer_email || '').toLowerCase();
        const code = (r.referral_code || '').toLowerCase();
        const newName = (r.referee_name || '').toLowerCase();
        const newEmail = (r.referee_email || '').toLowerCase();
        return refName.includes(q) || refEmail.includes(q) || code.includes(q) || newName.includes(q) || newEmail.includes(q);
      });
      renderAdminReferrals(filtered);
    }

    async function handleAdminReferralSettingsSubmit(e) {
      e.preventDefault();
      const btn = document.getElementById('btn-save-ref-prizes');
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Saving Rules...';
      }

      const referrerReward = parseFloat(document.getElementById('tab-ref-referrer-reward').value) || 0;
      const refereeReward = parseFloat(document.getElementById('tab-ref-referee-reward').value) || 0;
      const monthlyLimit = parseInt(document.getElementById('tab-ref-monthly-limit').value, 10) || 1;
      const isEnabled = document.getElementById('tab-ref-enabled').checked;

      try {
        const res = await fetch('/api/admin/referrals/settings', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            referral_reward_referrer_npr: referrerReward,
            referral_reward_referee_npr: refereeReward,
            referral_monthly_limit: monthlyLimit,
            referral_system_enabled: isEnabled
          })
        });

        const data = await res.json();
        if (!res.ok || !data.success) {
          showToast(data.message || 'Failed to update referral prizes', 'error');
          return;
        }

        showToast('Referral program prizes & monthly limits updated successfully! ', 'success');
        loadAdminReferrals();

        // Also sync fields in tab-settings if present
        const sRef = document.getElementById('setting-ref-referrer');
        const sFee = document.getElementById('setting-ref-referee');
        const sLim = document.getElementById('setting-ref-limit');
        const sEn = document.getElementById('setting-ref-enabled');
        if (sRef) sRef.value = referrerReward;
        if (sFee) sFee.value = refereeReward;
        if (sLim) sLim.value = monthlyLimit;
        if (sEn) sEn.checked = isEnabled;

      } catch (err) {
        showToast('Network error saving referral settings: ' + err.message, 'error');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = 'Save Referral Prizes & Rules ';
        }
      }
    }

    /* ==============================================================
       RESELLER API SYSTEM & PROGRAMMATIC AUTOMATION CONTROLLER
       ============================================================== */
    let globalAdminResellersList = [];
    let globalAdminResellerApiEnabled = true;

    async function loadAdminResellerApi() {
      try {
        const res = await fetch('/api/admin/reseller-api/overview', { credentials: 'include' });
        const data = await res.json();
        if (!data.success) {
          showToast(data.message || 'Failed to load Reseller API data', 'error');
          return;
        }

        globalAdminResellerApiEnabled = data.global_api_enabled !== false;
        globalAdminResellersList = data.resellers || [];

        // 1. Update Master Global Switch Banner
        const globalPill = document.getElementById('adm-res-global-pill');
        const toggleBtn = document.getElementById('btn-toggle-global-api');
        const statGlobal = document.getElementById('adm-res-stat-global');
        const statGlobalSub = document.getElementById('adm-res-stat-global-sub');

        if (globalAdminResellerApiEnabled) {
          if (globalPill) {
            globalPill.className = 'badge';
            globalPill.style.background = 'rgba(52, 211, 153, 0.2)';
            globalPill.style.border = '1px solid #34d399';
            globalPill.style.color = '#34d399';
            globalPill.textContent = 'ONLINE / ACTIVE ';
          }
          if (toggleBtn) {
            toggleBtn.className = 'btn btn-outline btn-lg';
            toggleBtn.style.borderColor = '#f87171';
            toggleBtn.style.color = '#f87171';
            toggleBtn.style.background = 'rgba(239, 68, 68, 0.12)';
            toggleBtn.innerHTML = ' TURN API OFF (DISABLE)';
          }
          if (statGlobal) {
            statGlobal.style.color = '#34d399';
            statGlobal.textContent = 'ONLINE ';
          }
          if (statGlobalSub) {
            statGlobalSub.textContent = 'Accepting key creations';
          }
        } else {
          if (globalPill) {
            globalPill.className = 'badge';
            globalPill.style.background = 'rgba(239, 68, 68, 0.2)';
            globalPill.style.border = '1px solid #f87171';
            globalPill.style.color = '#f87171';
            globalPill.textContent = 'PAUSED / DISABLED ';
          }
          if (toggleBtn) {
            toggleBtn.className = 'btn btn-primary btn-lg btn-glow';
            toggleBtn.style.borderColor = '';
            toggleBtn.style.color = '';
            toggleBtn.style.background = '';
            toggleBtn.innerHTML = ' TURN API ON (ENABLE) ';
          }
          if (statGlobal) {
            statGlobal.style.color = '#f87171';
            statGlobal.textContent = 'OFFLINE ';
          }
          if (statGlobalSub) {
            statGlobalSub.textContent = 'All API calls paused (403)';
          }
        }

        // 2. Update Stats
        const stats = data.stats || {};
        const statResellers = document.getElementById('adm-res-stat-resellers');
        const statKeys = document.getElementById('adm-res-stat-keys');
        const statVolume = document.getElementById('adm-res-stat-volume');
        const statVolumeUsd = document.getElementById('adm-res-stat-volume-usd');

        if (statResellers) {
          statResellers.textContent = `${stats.active_api_resellers || 0} / ${stats.total_resellers || 0}`;
        }
        if (statKeys) {
          statKeys.textContent = `${(stats.total_keys_created || 0).toLocaleString()} Keys`;
        }
        if (statVolume) {
          statVolume.textContent = `NPR ${parseFloat(stats.total_volume_npr || 0).toLocaleString()}`;
        }
        if (statVolumeUsd) {
          statVolumeUsd.textContent = `$${parseFloat(stats.total_volume_usd || 0).toFixed(2)} USD`;
        }

        window.globalAdminEligibleUsers = data.eligible_users || [];

        // 3. Render Resellers Table
        renderAdminResellerApiTable(globalAdminResellersList);

        // 4. Render Logs Table
        renderAdminResellerApiLogs(data.logs || []);

      } catch (err) {
        console.error('Error loading Reseller API data:', err);
        showToast('Error loading Reseller API: ' + err.message, 'error');
      }
    }

    function renderAdminResellerApiTable(list) {
      const tbody = document.getElementById('adm-reseller-api-tbody');
      if (!tbody) return;

      if (!list || list.length === 0) {
        tbody.innerHTML = `
          <tr>
            <td colspan="9" style="text-align: center; padding: 2.5rem; color: var(--text-dim);">
              <div style="font-size: 1.5rem; margin-bottom: 0.5rem;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;flex-shrink:0;"><path d='M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2'/><circle cx='9' cy='7' r='4'/><path d='M23 21v-2a4 4 0 0 0-3-3.87'/><path d='M16 3.13a4 4 0 0 1 0 7.75'/></svg></div>
              <div>No reseller accounts found. Click '+ Grant API to Client' above to create one.</div>
            </td>
          </tr>`;
        return;
      }

      tbody.innerHTML = list.map((r, idx) => {
        const isApiOn = r.api_access_enabled !== false;
        const bal = parseFloat(r.wallet_balance || 0);
        const disc = parseFloat(r.reseller_discount || 0);
        const apiKey = r.api_key || 'No key generated';
        const maskedKey = apiKey.length > 12 ? apiKey.slice(0, 10) + '••••••••' + apiKey.slice(-4) : apiKey;
        const lastCall = r.last_api_call ? formatDate(r.last_api_call) : 'Never';

        const toggleBtnHtml = isApiOn
          ? `<div style="display: flex; flex-direction: column; gap: 4px; align-items: flex-start;">
               <span class="badge" style="background: rgba(52, 211, 153, 0.15); border: 1px solid #34d399; color: #34d399; font-weight: 800; font-size: 0.72rem; padding: 2px 7px;">ACTIVE <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#10b981;vertical-align:middle;flex-shrink:0;"></span></span>
               <button type="button" class="btn btn-outline btn-sm" onclick="toggleUserResellerApi('${r.id}', true)" style="border-color: #f87171; color: #f87171; font-size: 0.72rem; padding: 2px 8px; white-space: nowrap;">
                 Turn OFF 
               </button>
             </div>`
          : `<div style="display: flex; flex-direction: column; gap: 4px; align-items: flex-start;">
               <span class="badge" style="background: rgba(239, 68, 68, 0.15); border: 1px solid #f87171; color: #f87171; font-weight: 800; font-size: 0.72rem; padding: 2px 7px;">DISABLED <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#ef4444;vertical-align:middle;flex-shrink:0;"></span></span>
               <button type="button" class="btn btn-primary btn-sm btn-glow" onclick="toggleUserResellerApi('${r.id}', false)" style="font-size: 0.72rem; padding: 2px 8px; white-space: nowrap;">
                 Turn ON 
               </button>
             </div>`;

        return `
          <tr>
            <td style="color: var(--text-dim); font-size: 0.8rem;">${idx + 1}</td>
            <td>
              <div style="font-weight: 700; color: #fff;">${escapeHtml(r.name)}</div>
              <div style="font-size: 0.76rem; color: var(--text-dim);">${escapeHtml(r.email)}</div>
              <div style="font-size: 0.72rem; color: #38bdf8;">${escapeHtml(r.phone || '')}</div>
            </td>
            <td>
              <strong style="color: #34d399; font-family: var(--font-heading);">NPR ${bal.toLocaleString()}</strong>
            </td>
            <td>
              <span class="badge badge-reseller" style="font-size: 0.72rem;">${disc}% OFF</span>
            </td>
            <td>
              <div style="display: flex; align-items: center; gap: 0.4rem;">
                <code id="api-key-text-${r.id}" style="font-size: 0.76rem; background: #000; padding: 3px 6px; border-radius: 4px; color: #38bdf8; font-family: var(--font-mono); letter-spacing: 0.5px;">${maskedKey}</code>
                <button type="button" class="btn btn-outline btn-sm" onclick="copyAdminApiKey('${apiKey}')" title="Copy API Key" style="padding: 2px 6px; font-size: 0.72rem;">
                  
                </button>
              </div>
            </td>
            <td>
              ${toggleBtnHtml}
            </td>
            <td>
              <div style="font-weight: 700; color: #fff;">${r.total_api_keys || 0} Keys</div>
              <div style="font-size: 0.72rem; color: var(--text-dim);">${r.total_api_orders || 0} orders</div>
            </td>
            <td style="font-size: 0.78rem; color: var(--text-dim);">${lastCall}</td>
            <td>
              <button type="button" class="btn btn-outline btn-sm" onclick="regenerateResellerApiKey('${r.id}', '${escapeHtml(r.name)}')" style="font-size: 0.72rem; padding: 3px 8px; white-space: nowrap;">
                 New Key
              </button>
            </td>
          </tr>
        `;
      }).join('');
    }

    function renderAdminResellerApiLogs(logs) {
      const tbody = document.getElementById('adm-reseller-logs-tbody');
      if (!tbody) return;

      if (!logs || logs.length === 0) {
        tbody.innerHTML = `
          <tr>
            <td colspan="9" style="text-align: center; padding: 2rem; color: var(--text-dim);">
              No API key generation logs yet. When resellers call the API, live requests will appear here.
            </td>
          </tr>`;
        return;
      }

      tbody.innerHTML = logs.map(l => {
        const isSuccess = l.status === 'success';
        const badge = isSuccess
          ? `<span class="badge badge-undetected" style="font-size: 0.72rem;">SUCCESS <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#10b981;vertical-align:middle;flex-shrink:0;"></span></span>`
          : `<span class="badge" style="background: rgba(239, 68, 68, 0.15); border: 1px solid #f87171; color: #f87171; font-size: 0.72rem;">FAILED <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:#ef4444;vertical-align:middle;flex-shrink:0;"></span></span>`;

        const keyDisplay = (l.keys && l.keys.length > 0)
          ? `<div style="font-family: monospace; font-size: 0.76rem; color: #34d399;">${escapeHtml(l.keys[0])}${l.keys.length > 1 ? ` <span style="color: var(--text-dim);">(+${l.keys.length - 1} more)</span>` : ''}</div>`
          : (l.error_message ? `<div style="font-size: 0.72rem; color: #f87171;">${escapeHtml(l.error_message)}</div>` : '-');

        return `
          <tr>
            <td style="font-family: monospace; font-size: 0.78rem; color: #fff; font-weight: 700;">${escapeHtml(l.order_code || '-')}</td>
            <td>
              <div style="font-weight: 700; color: #38bdf8; font-size: 0.82rem;">${escapeHtml(l.reseller_name || 'Reseller')}</div>
              <div style="font-size: 0.72rem; color: var(--text-dim);">${escapeHtml(l.reseller_email || '')}</div>
            </td>
            <td>
              <div style="font-weight: 600; color: #fff; font-size: 0.82rem;">${escapeHtml(l.product_name || 'Product')}</div>
              <div style="font-size: 0.72rem; color: var(--text-dim);">${escapeHtml(l.plan_name || '')} (${l.days || 0}d)</div>
            </td>
            <td>${keyDisplay}</td>
            <td><strong style="color: #34d399;">NPR ${parseFloat(l.amount_npr || 0).toFixed(2)}</strong></td>
            <td style="color: var(--text-dim); font-size: 0.82rem;">$${parseFloat(l.amount_usd || 0).toFixed(2)}</td>
            <td>${badge}</td>
            <td style="font-size: 0.74rem; color: var(--text-dim); font-family: monospace;">${escapeHtml(l.ip_address || '-')}</td>
            <td style="font-size: 0.78rem; color: var(--text-dim);">${formatDate(l.created_at)}</td>
          </tr>
        `;
      }).join('');
    }

    async function toggleGlobalResellerApiFromBtn() {
      const targetState = !globalAdminResellerApiEnabled;
      const confirmMsg = targetState
        ? 'Enable the Reseller API system globally? Authorized resellers will be able to create keys programmatically.'
        : 'Disable the Reseller API system globally? ALL incoming reseller API calls will immediately be blocked with 403 Forbidden.';

      if (!confirm(confirmMsg)) return;

      try {
        const res = await fetch('/api/admin/reseller-api/toggle-global', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled: targetState })
        });
        const data = await res.json();
        if (data.success) {
          showToast(data.message, targetState ? 'success' : 'warning');
          loadAdminResellerApi();
        } else {
          showToast(data.message || 'Failed to toggle global API', 'error');
        }
      } catch (err) {
        showToast('Network error: ' + err.message, 'error');
      }
    }

    async function toggleUserResellerApi(userId, currentEnabled) {
      const targetState = !currentEnabled;
      try {
        const res = await fetch('/api/admin/reseller-api/toggle-user', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ user_id: userId, enabled: targetState })
        });
        const data = await res.json();
        if (data.success) {
          showToast(data.message, targetState ? 'success' : 'warning');
          loadAdminResellerApi();
          if (typeof loadAdminUsers === 'function') loadAdminUsers();
        } else {
          showToast(data.message || 'Failed to toggle reseller API', 'error');
        }
      } catch (err) {
        showToast('Network error: ' + err.message, 'error');
      }
    }

    function openGrantResellerApiModal() {
      const select = document.getElementById('grant-reseller-user-select');
      if (select) {
        if (!window.globalAdminEligibleUsers || window.globalAdminEligibleUsers.length === 0) {
          select.innerHTML = '<option value="">No customer accounts found or all are resellers</option>';
        } else {
          select.innerHTML = '<option value="">-- Choose Registered Customer --</option>' +
            window.globalAdminEligibleUsers.map(u =>
              `<option value="${u.id}">${escapeHtml(u.name)} (${escapeHtml(u.email)}) — Balance: NPR ${parseFloat(u.wallet_balance || 0).toLocaleString()}</option>`
            ).join('');
        }
      }
      openModal('modal-grant-reseller-api');
    }

    async function handleGrantResellerApiSubmit(e) {
      if (e) e.preventDefault();
      const userId = document.getElementById('grant-reseller-user-select')?.value;
      const discount = parseFloat(document.getElementById('grant-reseller-discount')?.value || '10');
      const apiAccess = document.getElementById('grant-reseller-api-enabled')?.value === 'true';

      if (!userId) {
        showToast('Please select a customer to grant reseller API access', 'warning');
        return;
      }

      try {
        const res = await fetch('/api/admin/reseller-api', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'grant-user',
            user_id: userId,
            reseller_discount: discount,
            api_access_enabled: apiAccess
          })
        });
        const data = await res.json();
        if (data.success) {
          showToast(data.message, 'success');
          closeModal('modal-grant-reseller-api');
          loadAdminResellerApi();
          if (typeof loadAdminUsers === 'function') loadAdminUsers();
        } else {
          showToast(data.message || 'Failed to grant reseller API', 'error');
        }
      } catch (err) {
        showToast('Error granting reseller API: ' + err.message, 'error');
      }
    }

    async function regenerateResellerApiKey(userId, userName) {
      if (!confirm(`Are you sure you want to regenerate the API key for ${userName}? Their old key will immediately stop working.`)) {
        return;
      }

      try {
        const res = await fetch('/api/admin/reseller-api/regenerate-key', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ user_id: userId })
        });
        const data = await res.json();
        if (data.success) {
          showToast(data.message, 'success');
          loadAdminResellerApi();
        } else {
          showToast(data.message || 'Failed to regenerate key', 'error');
        }
      } catch (err) {
        showToast('Network error: ' + err.message, 'error');
      }
    }

    function filterAdminResellerApiTable() {
      const q = (document.getElementById('adm-reseller-search-input')?.value || '').toLowerCase().trim();
      if (!q) {
        renderAdminResellerApiTable(globalAdminResellersList);
        return;
      }
      const filtered = globalAdminResellersList.filter(r => {
        const name = (r.name || '').toLowerCase();
        const email = (r.email || '').toLowerCase();
        const key = (r.api_key || '').toLowerCase();
        const phone = (r.phone || '').toLowerCase();
        return name.includes(q) || email.includes(q) || key.includes(q) || phone.includes(q);
      });
      renderAdminResellerApiTable(filtered);
    }

    function copyAdminApiKey(key) {
      if (!key) return;
      navigator.clipboard.writeText(key).then(() => {
        showToast('API Key copied to clipboard!  Keep it secret.', 'success');
      }).catch(() => {
        prompt('Copy API Key:', key);
      });
    }

    /* ==============================================================
       HERO BANNER BOARD & ADVERTISED SLIDER MANAGEMENT
       ============================================================== */
    let adminHeroConfig = {
      enabled: true,
      height: 240,
      mobile_height: 150,
      fit: 'cover',
      autoplay: true,
      interval: 6000,
      slides: []
    };
    let adminSiteNotice = '';
    let adminBannerPreviewTimer = null;
    let adminBannerPreviewIndex = 0;

    async function loadHeroBannersAdmin() {
      const tbody = document.getElementById('admin-banners-tbody');
      if (tbody) {
        tbody.innerHTML = '<tr><td colspan="7" style="text-align: center; padding: 2.5rem; color: var(--text-dim);">Loading banner board & slides...</td></tr>';
      }

      try {
        const res = await fetch('/api/admin/banners', { credentials: 'include' });
        const data = await res.json();

        if (!data.success) {
          if (tbody) tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; padding: 2.5rem; color: var(--danger);">Failed to load banners: ${escapeHtml(data.message || '')}</td></tr>`;
          return;
        }

        adminHeroConfig = data.banners || {
          enabled: true,
          height: 240,
          mobile_height: 150,
          fit: 'cover',
          autoplay: true,
          interval: 6000,
          slides: []
        };
        adminSiteNotice = data.site_notice || '';

        // Hydrate global settings form
        const chkEnabled = document.getElementById('banner-cfg-enabled');
        if (chkEnabled) chkEnabled.checked = adminHeroConfig.enabled !== false;

        const numHeight = document.getElementById('banner-cfg-height');
        if (numHeight) numHeight.value = adminHeroConfig.height || 240;

        const numMobileHeight = document.getElementById('banner-cfg-mobile-height');
        if (numMobileHeight) numMobileHeight.value = adminHeroConfig.mobile_height || 150;

        const selFit = document.getElementById('banner-cfg-fit');
        if (selFit) selFit.value = adminHeroConfig.fit || 'cover';

        const chkAutoplay = document.getElementById('banner-cfg-autoplay');
        if (chkAutoplay) chkAutoplay.checked = adminHeroConfig.autoplay !== false;

        const numInterval = document.getElementById('banner-cfg-interval');
        if (numInterval) numInterval.value = adminHeroConfig.interval || 6000;

        const txtNotice = document.getElementById('banner-cfg-site-notice');
        if (txtNotice) txtNotice.value = adminSiteNotice || '';

        renderAdminSlidesTable();
        renderAdminLivePreview();
      } catch (err) {
        console.error('Error loading banners admin:', err);
        if (tbody) tbody.innerHTML = '<tr><td colspan="7" style="text-align: center; padding: 2.5rem; color: var(--danger);">Network error loading banners.</td></tr>';
      }
    }

    function renderAdminSlidesTable() {
      const tbody = document.getElementById('admin-banners-tbody');
      const countEl = document.getElementById('admin-slides-count');
      if (!tbody) return;

      const slides = adminHeroConfig.slides || [];
      if (countEl) countEl.textContent = slides.length;

      if (slides.length === 0) {
        tbody.innerHTML = `
          <tr>
            <td colspan="7" style="text-align: center; padding: 3rem; color: var(--text-dim);">
              <div style="font-size: 2.2rem; margin-bottom: 0.5rem;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;flex-shrink:0;"><rect x='3' y='3' width='18' height='18' rx='2' ry='2'/><circle cx='8.5' cy='8.5' r='1.5'/><polyline points='21 15 16 10 5 21'/></svg></div>
              <div style="font-size: 1.05rem; font-weight: 700; color: #fff; margin-bottom: 0.35rem;">No Banner Slides Configured</div>
              <div style="margin-bottom: 1.25rem;">Add custom advertised slides or load the pre-configured high-converting 7S presets.</div>
              <div style="display: flex; gap: 0.75rem; justify-content: center;">
                <button type="button" class="btn btn-outline btn-sm" onclick="load7SPresets()"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;flex-shrink:0;"><polygon points='13 2 3 14 12 14 11 22 21 10 12 10 13 2'/></svg> Load 7S Default Presets</button>
                <button type="button" class="btn btn-primary btn-sm btn-glow" onclick="openSlideModal('')">+ Add New Slide</button>
              </div>
            </td>
          </tr>
        `;
        return;
      }

      tbody.innerHTML = slides.map((slide, idx) => {
        const isFirst = idx === 0;
        const isLast = idx === slides.length - 1;
        const isActive = slide.active !== false;
        const fitMode = slide.image_fit || adminHeroConfig.fit || 'cover';

        return `
          <tr style="border-bottom: 1px solid rgba(255, 255, 255, 0.05); ${isActive ? '' : 'opacity: 0.6;'}">
            <!-- ORDER / REORDER -->
            <td style="text-align: center;">
              <div style="display: flex; flex-direction: column; align-items: center; gap: 3px;">
                <button type="button" class="btn btn-outline btn-sm" style="padding: 2px 7px; font-size: 0.72rem;" onclick="moveSlide(${idx}, -1)" ${isFirst ? 'disabled style="opacity:0.3; cursor:not-allowed;"' : ''} title="Move Up">▲</button>
                <span style="font-weight: 800; color: var(--primary); font-size: 0.95rem;">${idx + 1}</span>
                <button type="button" class="btn btn-outline btn-sm" style="padding: 2px 7px; font-size: 0.72rem;" onclick="moveSlide(${idx}, 1)" ${isLast ? 'disabled style="opacity:0.3; cursor:not-allowed;"' : ''} title="Move Down">▼</button>
              </div>
            </td>

            <!-- THUMBNAIL -->
            <td>
              <div style="width: 125px; height: 56px; border-radius: 8px; overflow: hidden; background: #070b12; border: 1.5px solid var(--bg-card-border); display: flex; align-items: center; justify-content: center;">
                <img src="${escapeHtml(slide.bg_image || '/assets/images/store-hero-clean.png')}" alt="Slide ${idx + 1}" style="width: 100%; height: 100%; object-fit: ${fitMode};">
              </div>
            </td>

            <!-- BADGE & TITLE -->
            <td>
              ${slide.badge ? `<div style="margin-bottom: 0.35rem;"><span class="badge" style="background: rgba(255, 42, 133, 0.15); color: #ff2a85; border: 1px solid rgba(255, 42, 133, 0.35); font-size: 0.68rem; letter-spacing: 0.5px;">${escapeHtml(slide.badge)}</span></div>` : ''}
              <div style="font-weight: 800; font-size: 0.98rem; color: #ffffff;">
                ${escapeHtml(slide.title || 'Untitled Graphic Banner')}
              </div>
              ${slide.highlight ? `<div style="font-size: 0.75rem; color: var(--primary); font-weight: 700; margin-top: 2px;">Glow: ${escapeHtml(slide.highlight)}</div>` : ''}
            </td>

            <!-- DESCRIPTION -->
            <td style="max-width: 240px; font-size: 0.82rem; color: var(--text-dim); line-height: 1.4;">
              ${slide.desc ? escapeHtml(slide.desc) : '<span style="opacity: 0.4;">—</span>'}
            </td>

            <!-- CTA BUTTON -->
            <td>
              ${slide.show_buy !== false ? `
                <div style="display: flex; flex-direction: column; gap: 3px;">
                  <span class="badge badge-primary" style="font-size: 0.72rem; width: fit-content;">${escapeHtml(slide.buy_text || 'ORDER')}</span>
                  <span style="font-size: 0.72rem; color: var(--text-dim); word-break: break-all;">${escapeHtml(slide.buy_url || '/products.html')}</span>
                </div>
              ` : `
                <span class="badge" style="background: rgba(100, 116, 139, 0.15); color: #94a3b8; border: 1px solid rgba(100, 116, 139, 0.3);">No Button</span>
              `}
            </td>

            <!-- STATUS -->
            <td>
              <button type="button" class="btn btn-sm ${isActive ? 'btn-action-unblock' : 'btn-action-del'}" style="font-size: 0.78rem; padding: 4px 10px;" onclick="toggleSlideActive(${idx})">
                ${isActive ? 'Active ' : 'Hidden '}
              </button>
            </td>

            <!-- ACTIONS -->
            <td>
              <div style="display: flex; gap: 0.4rem; flex-wrap: wrap;">
                <button type="button" class="btn-action-edit" onclick="openSlideModal('${slide.id || ('slide_' + idx)}')">
                  Edit 
                </button>
                <button type="button" class="btn-action-del" onclick="deleteSlide('${slide.id || ('slide_' + idx)}')">
                  Delete 
                </button>
              </div>
            </td>
          </tr>
        `;
      }).join('');
    }

    function renderAdminLivePreview() {
      const viewport = document.getElementById('admin-banner-preview-viewport');
      if (!viewport) return;

      if (adminBannerPreviewTimer) {
        clearInterval(adminBannerPreviewTimer);
        adminBannerPreviewTimer = null;
      }

      const isEnabled = adminHeroConfig.enabled !== false;
      const height = adminHeroConfig.height || 240;
      viewport.style.height = height + 'px';

      const activeSlides = (adminHeroConfig.slides || []).filter(s => s.active !== false);

      if (!isEnabled) {
        viewport.innerHTML = `
          <div style="width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,0.6); color: var(--warning); font-size: 0.95rem; font-weight: 700; border: 1px dashed var(--warning); border-radius: 8px;">
             Banner Board is currently DISABLED. (It will not render on the client storefront).
          </div>
        `;
        return;
      }

      if (activeSlides.length === 0) {
        viewport.innerHTML = `
          <div style="width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,0.6); color: var(--text-dim); font-size: 0.9rem;">
            No active slides to display in preview.
          </div>
        `;
        return;
      }

      function buildSlideHtml(slide, isVisible) {
        const bgImg = slide.bg_image || '/assets/images/store-hero-clean.png';
        const fitMode = slide.image_fit || adminHeroConfig.fit || 'cover';
        let titleHtml = escapeHtml(slide.title || '');
        if (slide.highlight && titleHtml.includes(escapeHtml(slide.highlight))) {
          const escHighlight = escapeHtml(slide.highlight);
          titleHtml = titleHtml.replace(
            escHighlight,
            `<span class="hero-hl-redpink" style="color: #ff2a85; text-shadow: 0 0 16px rgba(255,42,133,0.85);">${escHighlight}</span>`
          );
        }

        return `
          <div class="hero-slide-item" style="position: absolute; inset: 0; opacity: ${isVisible ? '1' : '0'}; visibility: ${isVisible ? 'visible' : 'hidden'}; transition: opacity 0.5s ease; background-image: url('${escapeHtml(bgImg)}'); background-size: ${fitMode}; background-position: center; background-repeat: no-repeat; border-radius: 8px; overflow: hidden; display: flex; align-items: flex-end;">
            <div style="position: absolute; inset: 0; background: linear-gradient(90deg, rgba(8,12,22,0.92) 0%, rgba(8,12,22,0.65) 45%, rgba(8,12,22,0.15) 100%);"></div>
            <div style="position: relative; z-index: 2; padding: 1.25rem 1.5rem; max-width: 580px;">
              ${slide.badge ? `<div style="margin-bottom: 0.4rem;"><span class="badge" style="background: rgba(255, 42, 133, 0.2); color: #ff2a85; border: 1px solid rgba(255, 42, 133, 0.4); font-size: 0.72rem; letter-spacing: 0.8px;">${escapeHtml(slide.badge)}</span></div>` : ''}
              ${titleHtml ? `<h2 style="color: #fff; font-size: 1.4rem; font-weight: 800; line-height: 1.2; margin: 0 0 0.4rem 0;">${titleHtml}</h2>` : ''}
              ${slide.desc ? `<p style="color: rgba(255,255,255,0.75); font-size: 0.82rem; margin: 0 0 0.75rem 0; line-height: 1.35;">${escapeHtml(slide.desc)}</p>` : ''}
              ${slide.show_buy !== false ? `<button type="button" class="btn btn-primary btn-sm btn-glow" style="pointer-events: none; font-size: 0.78rem;">${escapeHtml(slide.buy_text || 'ORDER VIP ACCESS')}</button>` : ''}
            </div>
          </div>
        `;
      }

      adminBannerPreviewIndex = 0;
      viewport.innerHTML = activeSlides.map((s, i) => buildSlideHtml(s, i === 0)).join('');

      // Add navigation dots
      if (activeSlides.length > 1) {
        const dotsWrap = document.createElement('div');
        dotsWrap.style.cssText = 'position: absolute; bottom: 8px; right: 14px; z-index: 5; display: flex; gap: 6px;';
        dotsWrap.innerHTML = activeSlides.map((_, i) => `
          <span class="preview-dot" data-idx="${i}" style="width: 8px; height: 8px; border-radius: 50%; background: ${i === 0 ? 'var(--primary)' : 'rgba(255,255,255,0.35)'}; display: inline-block; cursor: pointer;"></span>
        `).join('');
        viewport.appendChild(dotsWrap);

        if (adminHeroConfig.autoplay !== false) {
          const speed = Math.max(adminHeroConfig.interval || 6000, 2000);
          adminBannerPreviewTimer = setInterval(() => {
            const slideItems = viewport.querySelectorAll('.hero-slide-item');
            const dots = viewport.querySelectorAll('.preview-dot');
            if (!slideItems.length) return;

            slideItems[adminBannerPreviewIndex].style.opacity = '0';
            slideItems[adminBannerPreviewIndex].style.visibility = 'hidden';
            if (dots[adminBannerPreviewIndex]) dots[adminBannerPreviewIndex].style.background = 'rgba(255,255,255,0.35)';

            adminBannerPreviewIndex = (adminBannerPreviewIndex + 1) % activeSlides.length;

            slideItems[adminBannerPreviewIndex].style.opacity = '1';
            slideItems[adminBannerPreviewIndex].style.visibility = 'visible';
            if (dots[adminBannerPreviewIndex]) dots[adminBannerPreviewIndex].style.background = 'var(--primary)';
          }, speed);
        }
      }
    }

    function openSlideModal(slideId) {
      const editIdInput = document.getElementById('slide-edit-id');
      const headingText = document.getElementById('modal-slide-heading-text');
      const titleInput = document.getElementById('slide-title');
      const hlInput = document.getElementById('slide-highlight');
      const badgeInput = document.getElementById('slide-badge');
      const fitSelect = document.getElementById('slide-image-fit');
      const descInput = document.getElementById('slide-desc');
      const bgInput = document.getElementById('slide-bg-image');
      const showBuyCheck = document.getElementById('slide-show-buy');
      const buyTextInput = document.getElementById('slide-buy-text');
      const buyUrlInput = document.getElementById('slide-buy-url');
      const activeCheck = document.getElementById('slide-active');

      if (!editIdInput) return;

      if (slideId) {
        // Edit existing slide
        const slide = (adminHeroConfig.slides || []).find(s => s.id === slideId || String(s.id) === String(slideId));
        if (!slide) {
          showToast('Slide not found for editing', 'error');
          return;
        }

        editIdInput.value = slide.id;
        headingText.textContent = 'Edit Banner Slide';
        titleInput.value = slide.title || '';
        hlInput.value = slide.highlight || '';
        badgeInput.value = slide.badge || '';
        fitSelect.value = slide.image_fit || adminHeroConfig.fit || 'cover';
        descInput.value = slide.desc || '';
        bgInput.value = slide.bg_image || '/assets/images/store-hero-clean.png';
        showBuyCheck.checked = slide.show_buy !== false;
        buyTextInput.value = slide.buy_text || 'ORDER VIP ACCESS';
        buyUrlInput.value = slide.buy_url || '/products.html';
        activeCheck.checked = slide.active !== false;
      } else {
        // Add new slide
        editIdInput.value = '';
        headingText.textContent = 'Add Banner Slide';
        titleInput.value = 'PREMIUM VIP CHEATS & BYPASS';
        hlInput.value = 'VIP CHEATS';
        badgeInput.value = ' 100% UNDETECTED & SAFE';
        fitSelect.value = adminHeroConfig.fit || 'cover';
        descInput.value = 'Dominate with precision aimbot, ESP radar, and high FPS optimization. 24/7 automated instant key dispatch.';
        bgInput.value = '/assets/images/store-hero-clean.png';
        showBuyCheck.checked = true;
        buyTextInput.value = 'ORDER VIP ACCESS';
        buyUrlInput.value = '/products.html';
        activeCheck.checked = true;
      }

      toggleSlideBuyFields();
      updateSlideModalPreview();
      openModal('modal-banner-slide');
    }

    function toggleSlideBuyFields() {
      const show = document.getElementById('slide-show-buy')?.checked;
      const wrap = document.getElementById('slide-buy-fields-wrap');
      if (wrap) wrap.style.display = show ? 'grid' : 'none';
    }

    function setSlidePresetImage(url) {
      const bgInput = document.getElementById('slide-bg-image');
      if (bgInput) {
        bgInput.value = url;
        updateSlideModalPreview();
      }
    }

    function updateSlideModalPreview() {
      const bgInput = document.getElementById('slide-bg-image');
      const previewImg = document.getElementById('slide-modal-preview-img');
      const fitSelect = document.getElementById('slide-image-fit');
      if (previewImg && bgInput) {
        previewImg.src = bgInput.value || '/assets/images/store-hero-clean.png';
        if (fitSelect) previewImg.style.objectFit = fitSelect.value || 'contain';
      }
    }

    function compressDataUrl(dataUrl, maxWidth = 1400, maxHeight = 500, quality = 0.82) {
      return new Promise((resolve) => {
        if (!dataUrl || !dataUrl.startsWith('data:image/') || dataUrl.length < 200000) {
          return resolve(dataUrl);
        }
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          let w = img.width;
          let h = img.height;
          if (w > maxWidth || h > maxHeight) {
            if (w > h) {
              h = Math.round((h * maxWidth) / w);
              w = maxWidth;
            } else {
              w = Math.round((w * maxHeight) / h);
              h = maxHeight;
            }
          }
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.onerror = () => resolve(dataUrl);
        img.src = dataUrl;
      });
    }

    async function handleSlideFilePick(event) {
      const file = event.target.files && event.target.files[0];
      if (!file) return;

      try {
        showToast('Compressing image for lightning-fast loading...', 'info');
        const compressed = await compressImageFile(file, 1400, 500, 0.82);
        const bgInput = document.getElementById('slide-bg-image');
        if (bgInput) {
          bgInput.value = compressed || '';
          updateSlideModalPreview();
          const approxKb = Math.round(((compressed || '').length * 3) / 4 / 1024);
          showToast(`Image loaded & compressed (~${approxKb} KB)! `, 'success');
        }
      } catch (err) {
        console.warn('File pick compression fallback:', err);
        const reader = new FileReader();
        reader.onload = function (e) {
          const bgInput = document.getElementById('slide-bg-image');
          if (bgInput) {
            bgInput.value = e.target.result;
            updateSlideModalPreview();
            showToast('Image loaded into banner slide preview!', 'success');
          }
        };
        reader.readAsDataURL(file);
      }
    }

    async function handleSaveSlideModal(e) {
      if (e) e.preventDefault();
      const editId = document.getElementById('slide-edit-id')?.value;
      const title = document.getElementById('slide-title')?.value.trim() || '';
      const highlight = document.getElementById('slide-highlight')?.value.trim() || '';
      const badge = document.getElementById('slide-badge')?.value.trim() || '';
      const image_fit = document.getElementById('slide-image-fit')?.value || 'cover';
      const desc = document.getElementById('slide-desc')?.value.trim() || '';
      let bg_image = document.getElementById('slide-bg-image')?.value.trim() || '/assets/images/store-hero-clean.png';
      const show_buy = document.getElementById('slide-show-buy')?.checked !== false;
      const buy_text = document.getElementById('slide-buy-text')?.value.trim() || 'ORDER VIP ACCESS';
      const buy_url = document.getElementById('slide-buy-url')?.value.trim() || '/products.html';
      const active = document.getElementById('slide-active')?.checked !== false;

      // Auto-compress if base64 image exceeds 200KB
      if (bg_image.startsWith('data:image/') && bg_image.length > 200000) {
        try {
          showToast('Optimizing slide artwork before saving...', 'info');
          bg_image = await compressDataUrl(bg_image, 1400, 500, 0.82);
        } catch (compErr) {
          console.warn('Canvas compression fallback:', compErr);
        }
      }

      const slideObj = {
        id: editId || ('slide_' + Date.now()),
        title,
        highlight,
        badge,
        image_fit,
        desc,
        bg_image,
        show_buy,
        buy_text,
        buy_url,
        active
      };

      try {
        // Send atomic single-slide save request (~80KB or less)
        const res = await fetch('/api/admin/banners', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'save_slide', slide: slideObj })
        });

        const text = await res.text();
        let data;
        try {
          data = JSON.parse(text);
        } catch (pErr) {
          if (res.status === 413 || text.includes('Request Entity Too Large')) {
            throw new Error('Image size exceeds server limits. Please use a compressed image or image URL.');
          }
          throw new Error(text.slice(0, 100) || `Server returned HTTP ${res.status}`);
        }

        if (!res.ok || !data.success) {
          showToast(data.message || 'Failed to save banner slide', 'error');
          return;
        }

        // Update local state
        if (!adminHeroConfig.slides) adminHeroConfig.slides = [];
        if (data.banners && Array.isArray(data.banners.slides)) {
          adminHeroConfig.slides = data.banners.slides;
        } else {
          const idx = adminHeroConfig.slides.findIndex(s => s.id === slideObj.id || String(s.id) === String(slideObj.id));
          if (idx !== -1) {
            adminHeroConfig.slides[idx] = slideObj;
          } else {
            adminHeroConfig.slides.push(slideObj);
          }
        }

        closeModal('modal-banner-slide');
        showToast(data.message || `Slide "${title || 'Graphic Slide'}" saved successfully! `, 'success');
        renderAdminSlidesTable();
        renderAdminLivePreview();
      } catch (err) {
        console.error('Error saving slide:', err);
        showToast('Error saving slide: ' + err.message, 'error');
      }
    }

    async function handleSaveGlobalBanners(e) {
      if (e) e.preventDefault();

      const enabled = document.getElementById('banner-cfg-enabled')?.checked !== false;
      const height = parseInt(document.getElementById('banner-cfg-height')?.value, 10) || 240;
      const mobile_height = parseInt(document.getElementById('banner-cfg-mobile-height')?.value, 10) || 150;
      const fit = document.getElementById('banner-cfg-fit')?.value || 'cover';
      const autoplay = document.getElementById('banner-cfg-autoplay')?.checked !== false;
      const interval = parseInt(document.getElementById('banner-cfg-interval')?.value, 10) || 6000;
      const site_notice = document.getElementById('banner-cfg-site-notice')?.value.trim() || '';

      adminHeroConfig.enabled = enabled;
      adminHeroConfig.height = height;
      adminHeroConfig.mobile_height = mobile_height;
      adminHeroConfig.fit = fit;
      adminHeroConfig.autoplay = autoplay;
      adminHeroConfig.interval = interval;
      adminSiteNotice = site_notice;

      try {
        // Send lightweight settings-only payload (~200 bytes)
        const res = await fetch('/api/admin/banners', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'settings',
            settings: {
              enabled,
              height,
              mobile_height,
              fit,
              autoplay,
              interval
            },
            site_notice
          })
        });

        const text = await res.text();
        let data;
        try { data = JSON.parse(text); } catch (e) { throw new Error(text.slice(0, 100)); }

        if (!res.ok || !data.success) {
          showToast(data.message || 'Failed to save global banner settings', 'error');
          return;
        }

        showToast('Global banner board settings saved & synced! ', 'success');
        renderAdminSlidesTable();
        renderAdminLivePreview();
      } catch (err) {
        console.error('Error saving banner settings:', err);
        showToast('Error saving banner settings: ' + err.message, 'error');
      }
    }

    async function saveHeroBannersToServer(customSuccessMsg) {
      try {
        // Automatically compress any oversized base64 slides before sending full payload
        if (adminHeroConfig && Array.isArray(adminHeroConfig.slides)) {
          for (const s of adminHeroConfig.slides) {
            if (s.bg_image && s.bg_image.startsWith('data:image/') && s.bg_image.length > 200000) {
              try {
                s.bg_image = await compressDataUrl(s.bg_image, 1400, 500, 0.82);
              } catch (e) { }
            }
          }
        }

        const res = await fetch('/api/admin/banners', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            banners: adminHeroConfig,
            site_notice: adminSiteNotice
          })
        });

        const text = await res.text();
        let data;
        try {
          data = JSON.parse(text);
        } catch (e) {
          if (res.status === 413 || text.includes('Request Entity Too Large')) {
            throw new Error('Image files are too large for server. Please use compressed images or URLs.');
          }
          throw new Error(text.slice(0, 100) || `Server returned HTTP ${res.status}`);
        }

        if (!res.ok || !data.success) {
          showToast(data.message || 'Failed to save hero banners configuration', 'error');
          return;
        }

        if (data.banners && Array.isArray(data.banners.slides)) {
          adminHeroConfig.slides = data.banners.slides;
        }

        showToast(customSuccessMsg || 'Banner changes saved successfully! ', 'success');
        renderAdminSlidesTable();
        renderAdminLivePreview();
      } catch (err) {
        console.error('Error saving banners:', err);
        showToast('Network error saving hero banners: ' + err.message, 'error');
      }
    }

    async function toggleSlideActive(idx) {
      if (!adminHeroConfig.slides || !adminHeroConfig.slides[idx]) return;
      const slide = adminHeroConfig.slides[idx];
      const targetState = slide.active === false ? true : false;

      try {
        // Send lightweight toggle request (~35 bytes payload)
        const res = await fetch('/api/admin/banners', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'toggle', id: slide.id })
        });

        const text = await res.text();
        let data;
        try { data = JSON.parse(text); } catch (e) { throw new Error(text.slice(0, 100)); }

        if (!res.ok || !data.success) {
          showToast(data.message || 'Failed to update slide status', 'error');
          return;
        }

        slide.active = targetState;
        if (data.banners && Array.isArray(data.banners.slides)) {
          adminHeroConfig.slides = data.banners.slides;
        }

        showToast(`Slide status updated to ${slide.active ? 'Active ' : 'Hidden '}.`, 'success');
        renderAdminSlidesTable();
        renderAdminLivePreview();
      } catch (err) {
        console.error('Error toggling slide:', err);
        showToast('Error toggling slide: ' + err.message, 'error');
      }
    }

    async function moveSlide(idx, delta) {
      const slides = adminHeroConfig.slides || [];
      const newIdx = idx + delta;
      if (newIdx < 0 || newIdx >= slides.length) return;

      const temp = slides[idx];
      slides[idx] = slides[newIdx];
      slides[newIdx] = temp;

      try {
        // Send lightweight reorder request (~60 bytes payload)
        const res = await fetch('/api/admin/banners', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'reorder', ids: slides.map(s => s.id) })
        });

        const text = await res.text();
        let data;
        try { data = JSON.parse(text); } catch (e) { throw new Error(text.slice(0, 100)); }

        if (!res.ok || !data.success) {
          showToast(data.message || 'Failed to save slide order', 'error');
          return;
        }

        showToast('Slide order updated & saved.', 'success');
        renderAdminSlidesTable();
        renderAdminLivePreview();
      } catch (err) {
        console.error('Error reordering slides:', err);
        showToast('Error reordering slides: ' + err.message, 'error');
      }
    }

    async function deleteSlide(slideId) {
      const slide = (adminHeroConfig.slides || []).find(s => s.id === slideId || String(s.id) === String(slideId));
      const title = slide ? (slide.title || 'this slide') : 'this slide';

      if (!confirm(`Are you sure you want to delete banner slide "${title}"?`)) {
        return;
      }

      try {
        // Send lightweight atomic delete request (~35 bytes payload)
        const res = await fetch('/api/admin/banners', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'delete', id: slideId })
        });

        const text = await res.text();
        let data;
        try {
          data = JSON.parse(text);
        } catch (e) {
          throw new Error(text.slice(0, 100) || `Server returned status ${res.status}`);
        }

        if (!res.ok || !data.success) {
          showToast(data.message || 'Failed to delete banner slide', 'error');
          return;
        }

        // Update local state
        adminHeroConfig.slides = (adminHeroConfig.slides || []).filter(s => s.id !== slideId && String(s.id) !== String(slideId));
        if (data.banners && Array.isArray(data.banners.slides)) {
          adminHeroConfig.slides = data.banners.slides;
        }

        showToast('Banner slide deleted successfully! ', 'success');
        renderAdminSlidesTable();
        renderAdminLivePreview();
      } catch (err) {
        console.error('Error deleting slide:', err);
        showToast('Error deleting banner slide: ' + err.message, 'error');
      }
    }

    async function load7SPresets() {
      if (!confirm('Load the default 7S World high-converting gaming banner slides? (This will reset current slides to recommended artwork).')) {
        return;
      }

      adminHeroConfig.enabled = true;
      adminHeroConfig.height = 240;
      adminHeroConfig.mobile_height = 150;
      adminHeroConfig.fit = 'cover';
      adminHeroConfig.autoplay = true;
      adminHeroConfig.interval = 6000;
      adminHeroConfig.slides = [
        {
          id: 'slide_vip_exact',
          title: 'BR MODS VIP BYPASS',
          highlight: 'VIP BYPASS',
          badge: ' ZERO BAN MEMORY INJECTION',
          desc: 'High tick-rate internal aimbot, precision bones tracker, stream-proof glow visual radar.',
          bg_image: '/assets/images/store-hero-clean.png',
          image_fit: 'cover',
          show_buy: true,
          buy_text: 'BUY VIP ACCESS',
          buy_url: '/products.html',
          active: true
        },
        {
          id: 'slide_apex_hero',
          title: 'ZERO RECOIL PREDICTION',
          highlight: 'ZERO RECOIL',
          badge: ' SERVER-SIDE PROTECTION',
          desc: 'Automated recoil compensation engine with micro-drift bullet prediction on all rifles.',
          bg_image: '/assets/images/store-hero-exact.png',
          image_fit: 'cover',
          show_buy: true,
          buy_text: 'VIEW PRODUCTS',
          buy_url: '/products.html',
          active: true
        },
        {
          id: 'slide_ref_showcase',
          title: 'WHITE X EXCLUSIVE SOFTWARE',
          highlight: 'WHITE X EXCLUSIVE',
          badge: ' 24/7 INSTANT DISPATCH',
          desc: 'Automated instant key generation after verified payment. Undetected ring-0 hypervisor builds.',
          bg_image: '/assets/images/store-hero-reference.png',
          image_fit: 'cover',
          show_buy: true,
          buy_text: 'DISCORD SUPPORT',
          buy_url: 'https://discord.gg/whitex',
          active: true
        }
      ];

      // Update inputs
      const chkEnabled = document.getElementById('banner-cfg-enabled');
      if (chkEnabled) chkEnabled.checked = true;
      const numHeight = document.getElementById('banner-cfg-height');
      if (numHeight) numHeight.value = 240;
      const numMobileHeight = document.getElementById('banner-cfg-mobile-height');
      if (numMobileHeight) numMobileHeight.value = 150;
      const selFit = document.getElementById('banner-cfg-fit');
      if (selFit) selFit.value = 'cover';

      await saveHeroBannersToServer('Default 7S banner presets restored & saved! ');
    }

    // Expose banner functions globally for inline onclick / onchange handlers
    window.loadHeroBannersAdmin = loadHeroBannersAdmin;
    window.renderAdminSlidesTable = renderAdminSlidesTable;
    window.renderAdminLivePreview = renderAdminLivePreview;
    window.openSlideModal = openSlideModal;
    window.toggleSlideBuyFields = toggleSlideBuyFields;
    window.setSlidePresetImage = setSlidePresetImage;
    window.updateSlideModalPreview = updateSlideModalPreview;
    window.handleSlideFilePick = handleSlideFilePick;
    window.handleSaveSlideModal = handleSaveSlideModal;
    window.handleSaveGlobalBanners = handleSaveGlobalBanners;
    window.saveHeroBannersToServer = saveHeroBannersToServer;
    window.toggleSlideActive = toggleSlideActive;
    window.moveSlide = moveSlide;
    window.deleteSlide = deleteSlide;
    window.load7SPresets = load7SPresets;

    async function testDiscordWebhook() {
      showToast('Sending test notification to Discord...', 'info');
      try {
        const res = await fetch('/api/notify', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: 'Test Notification',
            description: 'White X Store Discord integration is fully functional and responsive! ',
            color: 'success'
          })
        });
        const data = await res.json();
        if (data.delivered) {
          showToast('Test notification delivered to Discord!', 'success');
        } else {
          showToast('Webhook dispatch failed. Check your webhook URL.', 'warning');
        }
      } catch (err) {
        showToast('Failed to dispatch webhook', 'error');
      }
    }

    async function testDiscordWalletTopup() {
      showToast('Sending test wallet top-up notification to Discord...', 'info');
      try {
        const res = await fetch('/api/notify', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: ' New Wallet Top-up Request (Pending Approval) [TEST]',
            description: 'A new wallet top-up request has been submitted and requires admin verification. (This is a test notification)',
            color: 0xe67e22,
            fields: [
              { name: ' Client Name / Username', value: 'TestUser123', inline: true },
              { name: ' Client Email', value: 'test@example.com', inline: true },
              { name: '🆔 Client ID', value: 'a0000000-0000-0000-0000-000000000001', inline: true },
              { name: ' Payment Method', value: 'eSewa (Nepal)', inline: true },
              { name: ' Amount Sent', value: '**1,000 NPR**', inline: true },
              { name: '🆔 Transaction ID / Reference', value: '\`TXN123456789\`', inline: true },
              { name: '🆔 Deposit Request ID', value: '#12345', inline: true },
              { name: ' Submitted At (NPT UTC+5:45)', value: new Date().toLocaleString('en-US', { timeZone: 'Asia/Kathmandu' }), inline: false },
              { name: ' Admin Approval Page', value: '[Open in Admin](https://whitexstore.com/white?tab=wallets&txId=12345)', inline: false }
            ]
          })
        });
        const data = await res.json();
        if (data.delivered) {
          showToast('Test wallet top-up notification delivered to Discord!', 'success');
        } else {
          showToast('Webhook dispatch failed. Check your webhook URL.', 'warning');
        }
      } catch (err) {
        showToast('Failed to dispatch webhook', 'error');
      }
    }

    async function testKeyLicenseApi() {
      const box = document.getElementById('kl-test-result');
      box.style.display = 'block';
      box.innerHTML = 'Connecting to KeyLicense API...';

      try {
        const res = await fetch('/api/admin/keylicense-check', { credentials: "include" });
        const data = await res.json();

        box.innerHTML = `
          <strong>KeyLicense Balance Response:</strong>
          <pre style="margin-top: 4px; overflow-x: auto;">${JSON.stringify(data.balance_check, null, 2)}</pre>
          <strong style="margin-top: 6px; display: block;">Products Response:</strong>
          <pre style="margin-top: 4px; overflow-x: auto;">${JSON.stringify(data.products_check, null, 2)}</pre>
        `;
      } catch (err) {
        box.innerHTML = `<span style="color:var(--danger)">Error: ${err.message}</span>`;
      }
    }

    /* ==============================================================
       10. PASSWORD RESETS
       ============================================================== */
    async function loadAdminResets() {
      const tbody = document.getElementById('admin-resets-tbody');
      try {
        const res = await fetch('/api/admin/resets', { credentials: "include" });
        const data = await res.json();

        if (!data.resets || data.resets.length === 0) {
          tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding: 2rem;">No password resets requested.</td></tr>`;
          return;
        }

        tbody.innerHTML = data.resets.map(r => `
          <tr>
            <td>#${r.id}</td>
            <td><strong>${escapeHtml(r.email)}</strong></td>
            <td>${escapeHtml(r.user_name || 'Unregistered')}</td>
            <td><div class="license-key-pill">${escapeHtml(r.token)}</div></td>
            <td><span class="badge ${r.status === 'pending' ? 'badge-warning' : 'badge-undetected'}">${r.status}</span></td>
            <td>${new Date(r.expires_at).toLocaleString()}</td>
            <td>${new Date(r.created_at).toLocaleString()}</td>
          </tr>
        `).join('');
      } catch (err) {
        tbody.innerHTML = `<tr><td colspan="7" style="color:var(--danger); text-align:center;">Failed to load resets.</td></tr>`;
      }
    }

    /* ==============================================================
       11. DOWNLOAD LINKS / FILES
       ============================================================== */
    let globalDownloadLinks = [];

    async function loadAdminDownloadLinks() {
      const tbody = document.getElementById('admin-download-links-tbody');
      try {
        const res = await fetch('/api/admin/download-links', { credentials: "include" });
        const data = await res.json();

        if (!data.success) {
          tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding: 2rem; color: var(--danger);">Failed to load download links.</td></tr>`;
          return;
        }

        globalDownloadLinks = data.download_links || [];

        if (globalDownloadLinks.length === 0) {
          tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding: 2rem; color: var(--text-dim);">No download links configured. Click "+ Add Download Link" to add one.</td></tr>`;
          return;
        }

        tbody.innerHTML = globalDownloadLinks.map(dl => {
          const statusBadge = dl.is_active
            ? '<span class="badge badge-undetected">Active</span>'
            : '<span class="badge badge-warning">Inactive</span>';
          const productDisplay = dl.product_name
            ? `${escapeHtml(dl.product_name)}`
            : '<span style="color: var(--text-dim);">All products in category</span>';
          const linkDisplay = dl.link.length > 50
            ? `<a href="${escapeHtml(dl.link)}" target="_blank" style="color: var(--primary); text-decoration: none;">${escapeHtml(dl.link.substring(0, 50))}...</a>`
            : `<a href="${escapeHtml(dl.link)}" target="_blank" style="color: var(--primary); text-decoration: none;">${escapeHtml(dl.link)}</a>`;

          return `
            <tr>
              <td>#${dl.id}</td>
              <td><span style="color:#94a3b8; font-size:0.85rem; font-weight:500; text-transform:uppercase; letter-spacing:0.5px;">${escapeHtml(dl.category_name)}</span></td>
              <td>${productDisplay}</td>
              <td><strong style="color:#ffffff;">${escapeHtml(dl.name)}</strong></td>
              <td style="max-width: 250px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${linkDisplay}</td>
              <td>${statusBadge}</td>
              <td>
                <div style="display: flex; gap: 0.4rem;">
                  <button class="btn btn-outline btn-sm" onclick="editDownloadLink(${dl.id})">Edit</button>
                  <button class="btn btn-outline btn-sm" onclick="deleteDownloadLink(${dl.id})" style="color:var(--danger)">Del</button>
                </div>
              </td>
            </tr>
          `;
        }).join('');
      } catch (err) {
        tbody.innerHTML = `<tr><td colspan="7" style="color:var(--danger); text-align:center;">Failed to load download links.</td></tr>`;
      }
    }

    async function loadCategoriesForDL() {
      try {
        const res = await fetch('/api/categories', { credentials: "include" });
        const data = await res.json();
        if (data.success && data.categories) {
          const select = document.getElementById('dl-category');
          if (select) {
            select.innerHTML = '<option value="">-- Choose Category --</option>' +
              data.categories.map(c => `<option value="${escapeHtml(c.name)}">${escapeHtml(c.name)}</option>`).join('');
          }
        }
      } catch (err) {
        console.error('Failed to load categories for DL:', err);
      }
    }

    async function loadProductsForDLCategory() {
      const category = document.getElementById('dl-category').value;
      const productSelect = document.getElementById('dl-product');
      if (!productSelect) return;

      if (!category) {
        productSelect.innerHTML = '<option value="">-- Choose Product --</option>';
        productSelect.disabled = true;
        return;
      }

      try {
        const res = await fetch(`/api/admin/products?category=${encodeURIComponent(category)}`, { credentials: "include" });
        const data = await res.json();
        const products = data.products || [];

        productSelect.innerHTML = '<option value="">-- Choose Product --</option>' +
          '<option value="__ALL__">All products in this category</option>' +
          products.map(p => `<option value="${p.id}">${escapeHtml(p.name)}</option>`).join('');
        productSelect.disabled = false;
      } catch (err) {
        productSelect.innerHTML = '<option value="">-- Choose Product --</option>';
        productSelect.disabled = true;
      }
    }

    function onDLCategoryChange() {
      loadProductsForDLCategory();
    }

    function openAddDownloadLinkModal() {
      document.getElementById('form-add-download-link').reset();
      document.getElementById('dl-edit-id').value = '';
      document.getElementById('dl-active').checked = true;

      // Reset product dropdown
      document.getElementById('dl-product').innerHTML = '<option value="">-- Choose Product --</option>';
      document.getElementById('dl-product').disabled = true;

      // Load categories
      loadCategoriesForDL().then(() => {
        // If editing, pre-select category and product
      });

      document.getElementById('dl-modal-title').textContent = '+ Add Download Link';
      document.getElementById('btn-save-dl').textContent = 'Add Download Link ';
      openModal('modal-add-download-link');
    }

    function editDownloadLink(id) {
      const dl = globalDownloadLinks.find(x => x.id === id);
      if (!dl) {
        showToast('Download link not found', 'error');
        return;
      }

      document.getElementById('form-add-download-link').reset();
      document.getElementById('dl-edit-id').value = dl.id;
      document.getElementById('dl-modal-title').textContent = ' Edit Download Link';
      document.getElementById('btn-save-dl').textContent = 'Save Changes ';

      // Load categories and pre-select
      loadCategoriesForDL().then(() => {
        document.getElementById('dl-category').value = dl.category_name;
        loadProductsForDLCategory().then(() => {
          document.getElementById('dl-product').value = dl.product_id || '__ALL__';
        });
      });

      document.getElementById('dl-name').value = dl.name || '';
      document.getElementById('dl-link').value = dl.link || '';
      document.getElementById('dl-active').checked = dl.is_active;

      openModal('modal-add-download-link');
    }

    async function deleteDownloadLink(id) {
      if (!confirm('Are you sure you want to delete this download link?')) return;
      try {
        const res = await fetch(`/api/admin/download-links?id=${id}`, { method: 'DELETE', credentials: 'include' });
        const data = await res.json();
        if (!res.ok || !data.success) {
          showToast(data.message || 'Failed to delete download link', 'error');
          return;
        }
        showToast('Download link deleted', 'success');
        loadAdminDownloadLinks();
      } catch (err) {
        showToast('Failed to delete download link', 'error');
      }
    }

    async function handleAddDownloadLinkSubmit(e) {
      e.preventDefault();

      const editId = document.getElementById('dl-edit-id').value;
      const category = document.getElementById('dl-category').value;
      const product = document.getElementById('dl-product').value;
      const name = document.getElementById('dl-name').value.trim();
      const link = document.getElementById('dl-link').value.trim();
      const isActive = document.getElementById('dl-active').checked;

      if (!category || !name || !link) {
        showToast('Category, Name, and Link are required.', 'warning');
        return;
      }

      // Validate URL
      try {
        new URL(link);
      } catch (e) {
        showToast('Please enter a valid URL (including http:// or https://)', 'warning');
        return;
      }

      const productId = product === '__ALL__' || !product ? null : parseInt(product, 10);

      const btn = document.getElementById('btn-save-dl');
      if (btn) { btn.disabled = true; btn.textContent = editId ? 'Saving...' : 'Saving...'; }

      try {
        const payload = {
          category_name: category,
          product_id: productId,
          name,
          link,
          is_active: isActive
        };

        if (editId) {
          payload.id = parseInt(editId, 10);
        }

        const res = await fetch('/api/admin/download-links', {
          method: editId ? 'PUT' : 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });

        const data = await res.json();

        if (!res.ok || !data.success) {
          showToast(data.message || 'Failed to save download link', 'error');
          return;
        }

        showToast(editId ? 'Download link updated!' : 'Download link added!', 'success');
        closeModal('modal-add-download-link');
        loadAdminDownloadLinks();
      } catch (err) {
        console.error('Download link save error:', err);
        showToast('Network error saving download link', 'error');
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = editId ? 'Save Changes ' : 'Add Download Link '; }
      }
    }

    /* ==============================================================
       SUPPLIER SETTINGS & MULTI-API BALANCE & TEST SYSTEM
       ============================================================== */
    let cachedSupplierList = [];
    let cachedSupplierSettings = { low_balance_threshold: 10.00, auto_delivery_enabled: true };

    async function loadSupplierSettings() {
      const tbody = document.getElementById('supplier-balance-list-tbody');
      if (tbody && cachedSupplierList.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; padding: 2.5rem; color: var(--text-dim);"><div class="spinner" style="display:inline-block; margin-right:8px;"></div> Loading supplier systems & balances...</td></tr>`;
      }

      try {
        const res = await fetch('/api/admin/supplier-settings', { credentials: 'include' });
        const data = await res.json();

        if (data.success) {
          if (data.settings) {
            cachedSupplierSettings = data.settings;
            const s = data.settings;
            const autoDeliveryCheck = document.getElementById('supplier-auto-delivery');
            if (autoDeliveryCheck) autoDeliveryCheck.checked = Boolean(s.auto_delivery_enabled);

            const lowBalInput = document.getElementById('supplier-low-balance');
            if (lowBalInput) lowBalInput.value = parseFloat(s.low_balance_threshold || 10).toFixed(2);

            const threshDisplay = document.getElementById('supplier-threshold-display');
            if (threshDisplay) threshDisplay.textContent = `$${parseFloat(s.low_balance_threshold || 10).toFixed(2)}`;

            const autoPill = document.getElementById('supplier-autodelivery-pill');
            if (autoPill) {
              if (s.auto_delivery_enabled) {
                autoPill.textContent = 'ACTIVE ';
                autoPill.style.background = 'rgba(52, 211, 153, 0.15)';
                autoPill.style.borderColor = '#34d399';
                autoPill.style.color = '#34d399';
              } else {
                autoPill.textContent = 'PAUSED ';
                autoPill.style.background = 'rgba(239, 68, 68, 0.15)';
                autoPill.style.borderColor = '#ef4444';
                autoPill.style.color = '#f87171';
              }
            }

            if (s.last_balance_check) {
              const lastCheckEl = document.getElementById('supplier-last-check');
              if (lastCheckEl) lastCheckEl.textContent = new Date(s.last_balance_check).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
            }
          }

          // KeyLicense Token Status Pill
          const klPill = document.getElementById('kl-token-status-pill');
          if (klPill) {
            if (data.kl_token_configured) {
              klPill.textContent = 'Configured ';
              klPill.style.background = 'rgba(52, 211, 153, 0.15)';
              klPill.style.color = '#34d399';
              klPill.style.border = '1px solid rgba(52, 211, 153, 0.3)';
            } else {
              klPill.textContent = 'Not Configured ';
              klPill.style.background = 'rgba(255, 255, 255, 0.08)';
              klPill.style.color = 'var(--text-dim)';
              klPill.style.border = 'none';
            }
          }

          cachedSupplierList = data.suppliers || [];
          renderSupplierBalanceList();
          updateSupplierSummaryMetrics();
        } else {
          if (tbody) tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; color: var(--danger); padding: 2rem;">Error: ${escapeHtml(data.message || 'Failed to load supplier settings')}</td></tr>`;
        }
      } catch (err) {
        console.error('loadSupplierSettings error:', err);
        if (tbody) tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; color: var(--danger); padding: 2rem;">Failed to connect to supplier settings server.</td></tr>`;
      }
    }

    function updateSupplierSummaryMetrics() {
      let totalBal = 0;
      let activeCount = cachedSupplierList.length;
      let totalLatency = 0;
      let latencyCount = 0;
      let hasFailed = false;

      cachedSupplierList.forEach(s => {
        const bal = parseFloat(s.last_known_balance);
        if (!isNaN(bal)) totalBal += bal;
        if (s.latency_ms) {
          totalLatency += s.latency_ms;
          latencyCount++;
        }
        if (s.last_test_status === 'failed') hasFailed = true;
      });

      // Update Combined Balance Display
      const balDisplay = document.getElementById('supplier-balance-display');
      const warnPill = document.getElementById('supplier-balance-warning-pill');
      const threshold = parseFloat(cachedSupplierSettings.low_balance_threshold) || 10.0;

      if (balDisplay) {
        balDisplay.textContent = `$${totalBal.toFixed(2)}`;
        if (totalBal <= threshold) {
          balDisplay.style.color = '#ef4444';
          if (warnPill) warnPill.style.display = 'inline-block';
        } else {
          balDisplay.style.color = '#34d399';
          if (warnPill) warnPill.style.display = 'none';
        }
      }

      const countEl = document.getElementById('supplier-active-count');
      if (countEl) countEl.textContent = activeCount;

      const healthEl = document.getElementById('supplier-health-status');
      if (healthEl) {
        if (hasFailed) {
          healthEl.textContent = 'Degraded ';
          healthEl.style.color = '#fbbf24';
        } else if (activeCount > 0) {
          healthEl.textContent = 'Active & Healthy ';
          healthEl.style.color = '#38bdf8';
        } else {
          healthEl.textContent = 'No Gateways ';
          healthEl.style.color = 'var(--text-dim)';
        }
      }

      const pingEl = document.getElementById('supplier-avg-ping');
      if (pingEl) {
        if (latencyCount > 0) {
          pingEl.textContent = `~${Math.round(totalLatency / latencyCount)}ms`;
        } else {
          pingEl.textContent = '~120ms (Est)';
        }
      }
    }

    function filterSupplierList(term) {
      renderSupplierBalanceList(term);
    }

    function renderSupplierBalanceList(searchTerm = '') {
      const tbody = document.getElementById('supplier-balance-list-tbody');
      if (!tbody) return;

      const term = String(searchTerm || (document.getElementById('supplier-list-search')?.value || '')).trim().toLowerCase();
      const filtered = cachedSupplierList.filter(s => {
        if (!term) return true;
        return (s.name && s.name.toLowerCase().includes(term)) ||
          (s.api_type && s.api_type.toLowerCase().includes(term)) ||
          (s.api_url && s.api_url.toLowerCase().includes(term));
      });

      if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; padding: 2.5rem; color: var(--text-dim);">${term ? 'No suppliers matching filter.' : 'No supplier gateways configured.'}</td></tr>`;
        return;
      }

      const threshold = parseFloat(cachedSupplierSettings.low_balance_threshold) || 10.0;

      tbody.innerHTML = filtered.map(s => {
        // System Badge Style
        let typeBadge = `<span class="badge" style="background: rgba(255,255,255,0.08); color: #fff;">${escapeHtml(s.api_type || 'rest')}</span>`;
        const typeLower = (s.api_type || '').toLowerCase();
        if (typeLower === 'authzen') {
          typeBadge = `<span class="badge" style="background: linear-gradient(135deg, rgba(239, 68, 68, 0.2), rgba(168, 85, 247, 0.2)); color: #f472b6; border: 1px solid rgba(244, 114, 182, 0.4); font-weight: 700;">AuthZen API</span>`;
        } else if (typeLower === 'keylicense') {
          typeBadge = `<span class="badge" style="background: linear-gradient(135deg, rgba(56, 189, 248, 0.2), rgba(59, 130, 246, 0.2)); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.4); font-weight: 700;">KeyLicense API</span>`;
        } else if (typeLower === 'whitex') {
          typeBadge = `<span class="badge" style="background: linear-gradient(135deg, rgba(6, 182, 212, 0.2), rgba(220, 38, 38, 0.2)); color: #22d3ee; border: 1px solid rgba(6, 182, 212, 0.45); font-weight: 700;">WhiteX API</span>`;
        }

        // Connection status badge
        let statusBadge = `<span class="badge" style="background: rgba(255,255,255,0.08); color: var(--text-dim);">Ready to Test</span>`;
        if (s.last_test_status === 'testing') {
          statusBadge = `<span class="badge" style="background: rgba(56,189,248,0.15); color: #38bdf8; border: 1px solid #38bdf8;"><div class="spinner" style="width:10px;height:10px;display:inline-block;margin-right:4px;"></div> Pinging...</span>`;
        } else if (s.last_test_status === 'connected') {
          statusBadge = `<span class="badge" style="background: rgba(52,211,153,0.15); color: #34d399; border: 1px solid #34d399;">Connected (200 OK) · ${s.latency_ms || 120}ms</span>`;
        } else if (s.last_test_status === 'failed') {
          statusBadge = `<span class="badge" style="background: rgba(239,68,68,0.15); color: #ef4444; border: 1px solid #ef4444;" title="${escapeHtml(s.last_error || 'Error')}">Failed · ${escapeHtml((s.last_error || 'Error').substring(0, 18))}</span>`;
        } else if (s.last_test_status === 'unconfigured') {
          statusBadge = `<span class="badge" style="background: rgba(251,191,36,0.15); color: #fbbf24; border: 1px solid #fbbf24;">No Token</span>`;
        }

        // Balance display
        const balVal = s.last_known_balance !== null && s.last_known_balance !== undefined ? parseFloat(s.last_known_balance) : null;
        let balDisplay = `<span style="color: var(--text-dim);">-</span>`;
        if (balVal !== null) {
          const isLow = balVal <= threshold;
          balDisplay = `
            <div style="font-weight: 800; font-family: monospace; font-size: 1.05rem; color: ${isLow ? '#ef4444' : '#34d399'};">
              $${balVal.toFixed(2)}
              ${isLow ? '<span title="Low balance warning!" style="font-size:0.75rem; vertical-align:middle;"><svg width=\"14\" height=\"14\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" style=\"display:inline-block;vertical-align:-2px;flex-shrink:0;\"><path d=\'M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z\'/><line x1=\'12\' y1=\'9\' x2=\'12\' y2=\'13\'/><line x1=\'12\' y1=\'17\' x2=\'12.01\' y2=\'17\'/></svg></span>' : ''}
            </div>
          `;
        }

        // Last checked
        let lastChecked = 'Never';
        if (s.last_checked_at) {
          try {
            lastChecked = new Date(s.last_checked_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          } catch (e) {
            lastChecked = 'Recent';
          }
        }

        return `
          <tr id="supplier-row-${s.id}">
            <td>
              <div style="font-weight: 700; color: #fff; font-size: 0.95rem;">${escapeHtml(s.name)}</div>
              <div style="font-size: 0.75rem; color: var(--text-dim); margin-top: 2px;">
                ID: #${s.id} ${s.status === 'active' ? '<span style="color:#34d399;">● Active</span>' : '<span style="color:#ef4444;">● Inactive</span>'}
              </div>
            </td>
            <td>${typeBadge}</td>
            <td>
              <div style="font-family: monospace; font-size: 0.78rem; color: #cbd5e1; word-break: break-all; max-width: 260px;">
                ${escapeHtml(s.api_url)}
              </div>
              <div style="font-family: monospace; font-size: 0.72rem; color: var(--text-dim); margin-top: 2px;">
                Key: <code>${escapeHtml(s.api_key_masked || (s.api_key ? s.api_key.substring(0, 8) + '...' : 'none'))}</code>
              </div>
            </td>
            <td style="text-align: center;">${statusBadge}</td>
            <td style="text-align: right;">${balDisplay}</td>
            <td style="text-align: center; font-size: 0.8rem; color: var(--text-muted);">${lastChecked}</td>
            <td style="text-align: center;">
              <div style="display: flex; gap: 0.4rem; justify-content: center; flex-wrap: wrap;">
                <button type="button" class="btn btn-outline btn-xs" id="btn-test-s-${s.id}" onclick="testSpecificSupplier(${s.id})" title="Send live API handshake">
                   Test
                </button>
                <button type="button" class="btn btn-outline btn-xs" id="btn-bal-s-${s.id}" onclick="checkSpecificSupplierBalance(${s.id})" title="Query live wallet balance">
                   Balance
                </button>
                <button type="button" class="btn btn-outline btn-xs" onclick="viewSupplierDiagnostics(${s.id})" title="View diagnostics log">
                   Log
                </button>
              </div>
            </td>
          </tr>
        `;
      }).join('');
    }

    // Diagnostics Console Helpers
    function appendSupplierConsoleLog(html) {
      const consoleEl = document.getElementById('supplier-connection-result');
      if (!consoleEl) return;
      const timestamp = new Date().toLocaleTimeString();
      const entry = document.createElement('div');
      entry.style.marginTop = '0.75rem';
      entry.style.paddingTop = '0.75rem';
      entry.style.borderTop = '1px solid rgba(255,255,255,0.08)';
      entry.innerHTML = `<span style="color: var(--text-dim); font-size: 0.75rem;">[${timestamp}]</span> ${html}`;
      consoleEl.appendChild(entry);
      consoleEl.scrollTop = consoleEl.scrollHeight;
    }

    function clearSupplierDiagnostics() {
      const consoleEl = document.getElementById('supplier-connection-result');
      if (consoleEl) {
        consoleEl.innerHTML = `<div style="color: var(--text-dim);">Console cleared. Click <strong>"<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;flex-shrink:0;"><polygon points='13 2 3 14 12 14 11 22 21 10 12 10 13 2'/></svg> Test All Connections"</strong> or <strong>"<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;flex-shrink:0;"><path d='M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71'/><path d='M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71'/></svg> Test"</strong> on any supplier above to inspect live latency, account handshake, and permitted products catalog.</div>`;
      }
    }

    // Test ALL Suppliers in Parallel
    async function testAllSuppliersConnection() {
      const btn = document.getElementById('btn-test-all-suppliers');
      if (btn) {
        btn.disabled = true;
        btn.innerHTML = ' Testing All...';
      }

      cachedSupplierList.forEach(s => { s.last_test_status = 'testing'; });
      renderSupplierBalanceList();

      appendSupplierConsoleLog(`<span style="color: #38bdf8;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;flex-shrink:0;"><polyline points='23 4 23 10 17 10'/><polyline points='1 20 1 14 7 14'/><path d='M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15'/></svg> Initiating parallel test connection & handshake for ${cachedSupplierList.length} suppliers...</span>`);

      try {
        const res = await fetch('/api/admin/supplier-settings', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'test_connection', supplier_id: 'all' })
        });

        const data = await res.json();
        if (data.success && Array.isArray(data.results)) {
          let successCount = 0;
          let summaryDetails = [];

          data.results.forEach(r => {
            const found = cachedSupplierList.find(s => s.id === r.id);
            if (found) {
              found.last_test_status = r.ok ? 'connected' : (r.status === 'unconfigured' ? 'unconfigured' : 'failed');
              found.latency_ms = r.latency_ms;
              if (r.balance !== null && r.balance !== undefined) found.last_known_balance = r.balance;
              found.last_checked_at = r.tested_at || new Date().toISOString();
              found.last_error = r.error;
              found.diagnostic_data = r;
            }

            if (r.ok) {
              successCount++;
              summaryDetails.push(`
                <div style="margin-top: 0.4rem; padding: 0.5rem; background: rgba(52,211,153,0.06); border-radius: 4px; border-left: 3px solid #34d399;">
                  <strong style="color:#34d399;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;flex-shrink:0;"><polyline points='20 6 9 17 4 12'/></svg> ${escapeHtml(r.name)}</strong> (${r.api_type})
                  <div style="font-size:0.75rem; color:#cbd5e1; margin-top:2px;">
                    HTTP Status: <span style="color:#34d399;">${r.http_status || 200} OK</span> | Latency: <strong>${r.latency_ms}ms</strong> | Balance: <strong style="color:#34d399;">$${parseFloat(r.balance || 0).toFixed(2)}</strong>
                    ${r.username ? ` | User: <code>${escapeHtml(r.username)}</code> (ID: ${r.account_id})` : ''}
                    ${r.products_count ? ` | Products: <strong>${r.products_count} catalog items</strong>` : ''}
                  </div>
                </div>
              `);
            } else {
              summaryDetails.push(`
                <div style="margin-top: 0.4rem; padding: 0.5rem; background: rgba(239,68,68,0.06); border-radius: 4px; border-left: 3px solid #ef4444;">
                  <strong style="color:#ef4444;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;flex-shrink:0;"><circle cx='12' cy='12' r='10'/><line x1='15' y1='9' x2='9' y2='15'/><line x1='9' y1='9' x2='15' y2='15'/></svg> ${escapeHtml(r.name)}</strong> (${r.api_type})
                  <div style="font-size:0.75rem; color:#fca5a5; margin-top:2px;">
                    Error: ${escapeHtml(r.error || 'Connection handshake failed')} | Latency: ${r.latency_ms}ms
                  </div>
                </div>
              `);
            }
          });

          renderSupplierBalanceList();
          updateSupplierSummaryMetrics();

          const totalTested = data.results.length;
          appendSupplierConsoleLog(`
            <div>
              <strong style="color: ${successCount === totalTested ? '#34d399' : '#fbbf24'}; font-size: 0.95rem;">
                Batch Test Completed: ${successCount}/${totalTested} Gateways Connected
              </strong>
              ${summaryDetails.join('')}
            </div>
          `);

          showToast(`Tested ${totalTested} suppliers: ${successCount} connected`, successCount === totalTested ? 'success' : 'info');
        } else {
          appendSupplierConsoleLog(`<span style="color: #ef4444;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;flex-shrink:0;"><circle cx='12' cy='12' r='10'/><line x1='15' y1='9' x2='9' y2='15'/><line x1='9' y1='9' x2='15' y2='15'/></svg> Batch test error: ${escapeHtml(data.message || 'Unknown server response')}</span>`);
          showToast(data.message || 'Failed to complete test', 'error');
        }
      } catch (err) {
        appendSupplierConsoleLog(`<span style="color: #ef4444;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;flex-shrink:0;"><circle cx='12' cy='12' r='10'/><line x1='15' y1='9' x2='9' y2='15'/><line x1='9' y1='9' x2='15' y2='15'/></svg> Network exception: ${escapeHtml(err.message)}</span>`);
        showToast('Error during connection test: ' + err.message, 'error');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.innerHTML = ' Test All Connections';
        }
      }
    }

    // Test a SINGLE Supplier
    async function testSpecificSupplier(supplierId) {
      const btn = document.getElementById(`btn-test-s-${supplierId}`);
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Pinging...';
      }

      const target = cachedSupplierList.find(s => s.id === supplierId);
      if (target) {
        target.last_test_status = 'testing';
        renderSupplierBalanceList();
      }

      appendSupplierConsoleLog(`<span style="color: #38bdf8;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;flex-shrink:0;"><path d='M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71'/><path d='M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71'/></svg> Sending handshake request to Supplier #${supplierId} (${target ? target.name : ''})...</span>`);

      try {
        const res = await fetch('/api/admin/supplier-settings', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'test_connection', supplier_id: supplierId })
        });

        const data = await res.json();
        const r = data.result || {};

        if (data.success && r.ok) {
          if (target) {
            target.last_test_status = 'connected';
            target.latency_ms = r.latency_ms;
            if (r.balance !== null && r.balance !== undefined) target.last_known_balance = r.balance;
            target.last_checked_at = r.tested_at || new Date().toISOString();
            target.diagnostic_data = r;
          }

          appendSupplierConsoleLog(`
            <div style="color: #34d399; font-weight: 700;">
               ${escapeHtml(r.name || 'Supplier')} — Connection & Authentication OK (HTTP ${r.http_status || 200})
            </div>
            <div style="margin-top: 0.35rem; font-size: 0.78rem; color: #cbd5e1; background: rgba(0,0,0,0.3); padding: 0.5rem; border-radius: 4px;">
              <div>• Gateway URL: <code>${escapeHtml(r.api_url)}</code></div>
              <div>• Latency: <strong>${r.latency_ms}ms</strong></div>
              <div>• Wallet Balance: <strong style="color:#34d399;">$${parseFloat(r.balance || 0).toFixed(2)} USD</strong></div>
              ${r.username ? `<div>• Account: <strong>${escapeHtml(r.username)}</strong> (ID: ${r.account_id})</div>` : ''}
              ${r.products_count ? `<div>• Permitted Products: <strong>${r.products_count} available items</strong></div>` : ''}
            </div>
            ${Array.isArray(r.products_sample) && r.products_sample.length > 0 ? `
              <details style="margin-top: 0.4rem;">
                <summary style="cursor: pointer; color: #38bdf8; font-size: 0.75rem;">View Sample Catalog (${r.products_sample.length} items)</summary>
                <pre style="margin-top: 0.3rem; font-size: 0.7rem; background: #000; padding: 0.5rem; border-radius: 4px; overflow: auto; max-height: 150px;">${escapeHtml(JSON.stringify(r.products_sample, null, 2))}</pre>
              </details>
            ` : ''}
          `);

          showToast(`Connected to ${r.name}: Balance $${parseFloat(r.balance || 0).toFixed(2)}`, 'success');
        } else {
          if (target) {
            target.last_test_status = r.status === 'unconfigured' ? 'unconfigured' : 'failed';
            target.last_error = r.error || data.message || 'Connection failed';
            target.latency_ms = r.latency_ms || 0;
            target.diagnostic_data = r;
          }

          appendSupplierConsoleLog(`
            <div style="color: #ef4444; font-weight: 700;">
               ${escapeHtml(target ? target.name : 'Supplier')} — Handshake Failed
            </div>
            <div style="margin-top: 0.35rem; font-size: 0.78rem; color: #fca5a5; background: rgba(239,68,68,0.08); padding: 0.5rem; border-radius: 4px;">
              <div>• Error: ${escapeHtml(r.error || data.message || 'Connection failed')}</div>
              <div>• Latency: ${r.latency_ms || 0}ms</div>
              <div>• Recommended Action: Verify API Key/Token and Endpoint in Supplier APIs tab.</div>
            </div>
          `);

          showToast(`Connection failed: ${r.error || data.message || 'Unknown error'}`, 'error');
        }

        renderSupplierBalanceList();
        updateSupplierSummaryMetrics();
      } catch (err) {
        if (target) {
          target.last_test_status = 'failed';
          target.last_error = err.message;
        }
        renderSupplierBalanceList();
        appendSupplierConsoleLog(`<span style="color: #ef4444;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;flex-shrink:0;"><circle cx='12' cy='12' r='10'/><line x1='15' y1='9' x2='9' y2='15'/><line x1='9' y1='9' x2='15' y2='15'/></svg> Exception testing supplier #${supplierId}: ${escapeHtml(err.message)}</span>`);
        showToast('Error testing supplier: ' + err.message, 'error');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = ' Test';
        }
      }
    }

    // Refresh ALL Balances
    async function refreshAllSupplierBalances() {
      const btn = document.getElementById('btn-refresh-all-balances');
      if (btn) {
        btn.disabled = true;
        btn.textContent = ' Refreshing...';
      }

      appendSupplierConsoleLog(`<span style="color: #fbbf24;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;flex-shrink:0;"><line x1='12' y1='1' x2='12' y2='23'/><path d='M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6'/></svg> Querying live balances across all supplier accounts...</span>`);

      try {
        const res = await fetch('/api/admin/supplier-settings', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'refresh_balance', supplier_id: 'all' })
        });

        const data = await res.json();
        if (data.success) {
          if (Array.isArray(data.suppliers)) {
            data.suppliers.forEach(r => {
              const target = cachedSupplierList.find(s => s.id === r.id);
              if (target) {
                if (r.balance !== null && r.balance !== undefined) target.last_known_balance = r.balance;
                target.last_checked_at = r.tested_at || new Date().toISOString();
              }
            });
          }

          renderSupplierBalanceList();
          updateSupplierSummaryMetrics();

          const lastCheckEl = document.getElementById('supplier-last-check');
          if (lastCheckEl) lastCheckEl.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

          appendSupplierConsoleLog(`<span style="color: #34d399;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;flex-shrink:0;"><polyline points='20 6 9 17 4 12'/></svg> All balances refreshed! Total combined balance: <strong>$${parseFloat(data.total_balance || 0).toFixed(2)} USD</strong></span>`);
          showToast(`Balances refreshed! Total: $${parseFloat(data.total_balance || 0).toFixed(2)}`, 'success');
        } else {
          showToast(data.message || 'Failed to refresh balances', 'error');
        }
      } catch (err) {
        showToast('Error refreshing balances: ' + err.message, 'error');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = ' Refresh All Balances';
        }
      }
    }

    // Check Balance for a SINGLE Supplier
    async function checkSpecificSupplierBalance(supplierId) {
      const btn = document.getElementById(`btn-bal-s-${supplierId}`);
      if (btn) {
        btn.disabled = true;
        btn.textContent = '...';
      }

      const target = cachedSupplierList.find(s => s.id === supplierId);
      appendSupplierConsoleLog(`<span style="color: #fbbf24;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;flex-shrink:0;"><line x1='12' y1='1' x2='12' y2='23'/><path d='M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6'/></svg> Checking balance for ${target ? target.name : `Supplier #${supplierId}`}...</span>`);

      try {
        const res = await fetch('/api/admin/supplier-settings', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'refresh_balance', supplier_id: supplierId })
        });

        const data = await res.json();
        if (data.success && data.result) {
          const r = data.result;
          if (target) {
            if (r.balance !== null && r.balance !== undefined) target.last_known_balance = r.balance;
            target.last_checked_at = r.tested_at || new Date().toISOString();
            if (r.ok) target.last_test_status = 'connected';
          }

          renderSupplierBalanceList();
          updateSupplierSummaryMetrics();

          appendSupplierConsoleLog(`<span style="color: #34d399;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block;vertical-align:-2px;flex-shrink:0;"><polyline points='20 6 9 17 4 12'/></svg> ${escapeHtml(r.name)} balance is <strong>$${parseFloat(r.balance || 0).toFixed(2)} USD</strong> (${r.latency_ms}ms)</span>`);
          showToast(`${r.name} balance: $${parseFloat(r.balance || 0).toFixed(2)}`, 'success');
        } else {
          showToast(data.message || 'Failed to query balance', 'error');
        }
      } catch (err) {
        showToast('Error querying balance: ' + err.message, 'error');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = ' Balance';
        }
      }
    }

    // View Detailed Diagnostics Log for a Supplier
    function viewSupplierDiagnostics(supplierId) {
      const target = cachedSupplierList.find(s => s.id === supplierId);
      if (!target) return;

      appendSupplierConsoleLog(`
        <div style="color: #38bdf8; font-weight: 700;">
           DIAGNOSTICS INSPECTION: ${escapeHtml(target.name)} [ID #${target.id}]
        </div>
        <pre style="margin-top: 0.35rem; font-size: 0.72rem; background: #000; padding: 0.75rem; border-radius: 6px; border: 1px solid rgba(255,255,255,0.1); overflow-x: auto; max-height: 250px;">${escapeHtml(JSON.stringify(target.diagnostic_data || target, null, 2))}</pre>
      `);

      const consoleEl = document.getElementById('supplier-connection-result');
      if (consoleEl) {
        consoleEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }

    // Save Low Balance Threshold
    async function saveSupplierThreshold() {
      const input = document.getElementById('supplier-low-balance');
      const val = parseFloat(input?.value);
      if (isNaN(val) || val < 0) {
        showToast('Please enter a valid positive threshold amount', 'error');
        return;
      }

      await saveSupplierSetting('low_balance_threshold', val);
      const threshDisplay = document.getElementById('supplier-threshold-display');
      if (threshDisplay) threshDisplay.textContent = `$${val.toFixed(2)}`;
      cachedSupplierSettings.low_balance_threshold = val;
      updateSupplierSummaryMetrics();
      renderSupplierBalanceList();
    }

    // Direct KeyLicense API Token management
    function toggleKlTokenVisibility() {
      const input = document.getElementById('supplier-kl-token');
      const btn = document.getElementById('btn-toggle-kl-token');
      if (!input || !btn) return;
      if (input.type === 'password') {
        input.type = 'text';
        btn.textContent = ' Hide';
      } else {
        input.type = 'password';
        btn.textContent = ' Show';
      }
    }

    async function saveSupplierKlToken() {
      const input = document.getElementById('supplier-kl-token');
      const token = (input?.value || '').trim();
      if (!token) {
        showToast('Please enter a KeyLicense token before saving', 'error');
        return;
      }

      try {
        const res = await fetch('/api/admin/supplier-settings', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'save_kl_token', kl_token: token })
        });
        const data = await res.json();
        if (data.success) {
          showToast('KeyLicense API Token saved successfully!', 'success');
          input.value = '';
          const klPill = document.getElementById('kl-token-status-pill');
          if (klPill) {
            klPill.textContent = 'Configured ';
            klPill.style.background = 'rgba(52, 211, 153, 0.15)';
            klPill.style.color = '#34d399';
            klPill.style.border = '1px solid rgba(52, 211, 153, 0.3)';
          }
          await loadSupplierSettings();
        } else {
          showToast(data.message || 'Failed to save KL token', 'error');
        }
      } catch (err) {
        showToast('Error saving KL token: ' + err.message, 'error');
      }
    }

    async function testKeyLicenseDirect() {
      const klSupplier = cachedSupplierList.find(s => (s.api_type || '').toLowerCase() === 'keylicense');
      if (klSupplier) {
        await testSpecificSupplier(klSupplier.id);
      } else {
        showToast('No KeyLicense supplier gateway found in database. Add one in Supplier APIs.', 'info');
      }
    }

    // Save individual boolean or threshold settings
    async function saveSupplierSetting(key, value) {
      try {
        const res = await fetch('/api/admin/supplier-settings', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ [key]: value })
        });
        const data = await res.json();
        if (data.success) {
          showToast(`Supplier setting updated`, 'success');
        } else {
          showToast(data.message || 'Failed to update setting', 'error');
        }
      } catch (err) {
        showToast('Error: ' + err.message, 'error');
      }
    }

    // Auto-delivery switch event listener
    document.getElementById('supplier-auto-delivery')?.addEventListener('change', async (e) => {
      await saveSupplierSetting('auto_delivery_enabled', e.target.checked);
      const autoPill = document.getElementById('supplier-autodelivery-pill');
      if (autoPill) {
        if (e.target.checked) {
          autoPill.textContent = 'ACTIVE ';
          autoPill.style.background = 'rgba(52, 211, 153, 0.15)';
          autoPill.style.borderColor = '#34d399';
          autoPill.style.color = '#34d399';
        } else {
          autoPill.textContent = 'PAUSED ';
          autoPill.style.background = 'rgba(239, 68, 68, 0.15)';
          autoPill.style.borderColor = '#ef4444';
          autoPill.style.color = '#f87171';
        }
      }
    });

    // Bridge functions from "Supplier APIs" tab to easily test/balance check from either tab
    async function testSupplierFromApisTab(supplierId) {
      showToast(`Testing supplier #${supplierId}...`, 'info');
      try {
        const res = await fetch('/api/admin/supplier-settings', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'test_connection', supplier_id: supplierId })
        });
        const data = await res.json();
        if (data.success && data.result?.ok) {
          showToast(`Connected! Latency: ${data.result.latency_ms}ms · Balance: $${parseFloat(data.result.balance || 0).toFixed(2)}`, 'success');
        } else {
          showToast(`Failed: ${data.result?.error || data.message || 'Error'}`, 'error');
        }
      } catch (err) {
        showToast(`Error: ${err.message}`, 'error');
      }
    }

    async function checkSupplierBalanceFromApisTab(supplierId) {
      showToast(`Checking balance for supplier #${supplierId}...`, 'info');
      try {
        const res = await fetch('/api/admin/supplier-settings', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'refresh_balance', supplier_id: supplierId })
        });
        const data = await res.json();
        if (data.success && data.result) {
          showToast(`Balance: $${parseFloat(data.result.balance || 0).toFixed(2)} USD`, 'success');
        } else {
          showToast(`Failed: ${data.message || 'Error'}`, 'error');
        }
      } catch (err) {
        showToast(`Error: ${err.message}`, 'error');
      }
    }

    /* ==============================================================
       PRODUCT MAPPINGS
       ============================================================== */
    async function loadProductMappings() {
      const tbody = document.getElementById('admin-mappings-tbody');
      try {
        const res = await fetch('/api/admin/product-mappings', { credentials: "include" });
        const data = await res.json();

        if (!data.success) {
          tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding: 2rem; color: var(--danger);">Failed to load mappings.</td></tr>`;
          return;
        }

        const mappings = data.mappings || [];

        if (mappings.length === 0) {
          tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding: 2rem; color: var(--text-dim);">No product mappings configured. Click "+ Add Mapping" or "Sync from Supplier".</td></tr>`;
          return;
        }

        tbody.innerHTML = mappings.map(m => `
          <tr>
            <td>#${m.id}</td>
            <td>
              <strong style="color: #fff;">${escapeHtml(m.product_name)}</strong><br>
              <span style="color: var(--text-muted); font-size: 0.8rem;">${escapeHtml(m.plan_name)} (${m.plan_days}d)</span>
            </td>
            <td>${escapeHtml(m.supplier_product_name)}</td>
            <td>${m.supplier_plan_days} days</td>
            <td>${m.supplier_plan_count}</td>
            <td style="text-align: center;">
              <label style="display: flex; align-items: center; justify-content: center; gap: 0.5rem; cursor: pointer;">
                <input type="checkbox" ${m.auto_delivery ? 'checked' : ''} onchange="updateMapping(${m.id}, 'auto_delivery', this.checked)">
              </label>
            </td>
            <td style="text-align: center;">
              <label style="display: flex; align-items: center; justify-content: center; gap: 0.5rem; cursor: pointer;">
                <input type="checkbox" ${m.is_active ? 'checked' : ''} onchange="updateMapping(${m.id}, 'is_active', this.checked)">
              </label>
            </td>
            <td>
              <select class="form-select" style="width: 100%;" onchange="updateMapping(${m.id}, 'supplier_status', this.value)">
                <option value="active" ${m.supplier_status === 'active' ? 'selected' : ''}>Active</option>
                <option value="upcoming" ${m.supplier_status === 'upcoming' ? 'selected' : ''}>Upcoming</option>
                <option value="disabled" ${m.supplier_status === 'disabled' ? 'selected' : ''}>Disabled</option>
              </select>
            </td>
            <td>
              <button class="btn btn-outline btn-sm" onclick="editMapping(${m.id})">Edit</button>
              <button class="btn btn-outline btn-sm" style="color: var(--danger);" onclick="deleteMapping(${m.id})">Del</button>
            </td>
          </tr>
        `).join('');
      } catch (err) {
        tbody.innerHTML = `<tr><td colspan="9" style="color:var(--danger); text-align:center;">Failed to load mappings.</td></tr>`;
      }
    }

    async function syncProductsFromSupplier() {
      const btn = event.target;
      btn.disabled = true;
      btn.textContent = 'Syncing...';

      try {
        const res = await fetch('/api/admin/sync-products', { method: 'POST', credentials: 'include' });
        const data = await res.json();

        if (data.success) {
          const total = data.totalReceived || (data.created + data.updated + data.skipped);
          const msg = `Sync complete: ${data.created} created, ${data.updated} updated, ${data.skipped} skipped (${total} from supplier)`;
          showToast(msg, data.created + data.updated > 0 ? 'success' : 'warning');
          loadProductMappings();
        } else {
          showToast(data.message || 'Sync failed', 'error');
        }
      } catch (err) {
        showToast('Sync error: ' + err.message, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = ' Sync from Supplier';
      }
    }

    async function updateMapping(id, field, value) {
      try {
        const res = await fetch('/api/admin/product-mappings', {
          method: 'PUT',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, [field]: value })
        });
        const data = await res.json();
        if (!data.success) {
          showToast(data.message || 'Failed to update', 'error');
          loadProductMappings(); // Reset
        } else {
          showToast('Updated', 'success');
        }
      } catch (err) {
        showToast('Error: ' + err.message, 'error');
        loadProductMappings();
      }
    }

    async function deleteMapping(id) {
      if (!confirm('Delete this mapping?')) return;
      try {
        const res = await fetch('/api/admin/product-mappings?id=' + id, { method: 'DELETE', credentials: 'include' });
        const data = await res.json();
        if (data.success) {
          showToast('Mapping deleted', 'success');
          loadProductMappings();
        } else {
          showToast(data.message || 'Failed to delete', 'error');
        }
      } catch (err) {
        showToast('Error: ' + err.message, 'error');
      }
    }

    async function openAddMappingModal() {
      // Simple prompt-based add for now
      const productId = prompt('Store Product ID:');
      if (!productId) return;
      const planId = prompt('Store Plan ID:');
      if (!planId) return;
      const supplierProductId = prompt('Supplier Product ID (e.g., 53):');
      if (!supplierProductId) return;
      const supplierProductName = prompt('Supplier Product Name (e.g., EMOTE PANEL PC):');
      if (!supplierProductName) return;
      const supplierPlanDays = prompt('Days (e.g., 30):', '30');
      if (!supplierPlanDays) return;

      try {
        const res = await fetch('/api/admin/product-mappings', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            product_id: parseInt(productId),
            plan_id: parseInt(planId),
            supplier_product_id: parseInt(supplierProductId),
            supplier_product_name: supplierProductName,
            supplier_plan_days: parseInt(supplierPlanDays),
            supplier_plan_count: 1,
            auto_delivery: true,
            is_active: true,
            supplier_status: 'active'
          })
        });
        const data = await res.json();
        if (data.success) {
          showToast('Mapping created', 'success');
          loadProductMappings();
        } else {
          showToast(data.message || 'Failed to create', 'error');
        }
      } catch (err) {
        showToast('Error: ' + err.message, 'error');
      }
    }

    /* ==============================================================
       DELIVERIES
       ============================================================== */
    let deliveriesFilterStatus = 'all';
    let deliveriesSearch = '';
    let deliveriesSearchTimer = null;

    function maskKey(key) {
      if (!key || typeof key !== 'string') return '****';
      const clean = key.trim();
      if (clean.length <= 8) return clean.slice(0, 2) + '****' + clean.slice(-2);
      return clean.slice(0, 4) + '••••' + clean.slice(-4);
    }

    async function loadDeliveries() {
      const tbody = document.getElementById('admin-deliveries-tbody');
      if (!tbody) return;
      const status = deliveriesFilterStatus;
      const search = deliveriesSearch;

      let url = '/api/admin/deliveries?limit=50';
      if (status !== 'all') url += '&status=' + encodeURIComponent(status);
      if (search) url += '&search=' + encodeURIComponent(search);

      try {
        const res = await fetch(url, { credentials: "include" });
        const data = await res.json();

        if (!res.ok || !data.success) {
          tbody.innerHTML = `<tr><td colspan="12" style="text-align:center; padding: 2rem; color: var(--danger);">${escapeHtml(data?.message || 'Failed to load deliveries.')}</td></tr>`;
          return;
        }

        const deliveries = data.deliveries || [];

        if (deliveries.length === 0) {
          tbody.innerHTML = `<tr><td colspan="12" style="text-align:center; padding: 2rem; color: var(--text-dim);">No deliveries found.</td></tr>`;
          return;
        }

        tbody.innerHTML = deliveries.map(d => {
          const maskedArr = Array.isArray(d.keys) && d.keys.length > 0 ? d.keys : [];
          const rawArr = Array.isArray(d.keys_raw) && d.keys_raw.length > 0 ? d.keys_raw : [];
          const keysMasked = maskedArr.length > 0 ? maskedArr.map(k => escapeHtml(maskKey(k))).join('<br>') : '-';
          const keysRaw = rawArr.length > 0 ? rawArr.map(k => escapeHtml(k)).join('<br>') : '-';
          const statusBadge = getDeliveryStatusBadge(d.status);
          const profit = d.profit !== null && d.profit !== undefined ? `$${d.profit}` : 'N/A';
          const supplierCost = d.total_cost !== null && d.total_cost !== undefined ? `$${parseFloat(d.total_cost).toFixed(2)}` : 'N/A';
          const salePrice = d.amount_usd !== null && d.amount_usd !== undefined ? `$${parseFloat(d.amount_usd).toFixed(2)}` : 'N/A';
          const durCount = parseInt(d.days, 10) || 0;
          const isHours = String(d.duration_type || '').toLowerCase().startsWith('hour');
          const durStr = durCount > 0 ? `${durCount} ${isHours ? 'hr' : 'd'}` : 'Lifetime';
          const qtyStr = (d.quantity && d.quantity > 1) ? ` <span class="badge" style="font-size:0.65rem;">x${d.quantity}</span>` : '';

          return `
            <tr>
              <td><strong>#${escapeHtml(d.order_code)}</strong>${qtyStr}</td>
              <td>
                ${escapeHtml(d.customer_name || 'User')}<br>
                <span style="font-size: 0.75rem; color: var(--text-muted);">${escapeHtml(d.customer_email || '')}</span>
              </td>
              <td>
                <strong style="color: #fff;">${escapeHtml(d.product_name)}</strong><br>
                <span style="color: var(--text-muted); font-size: 0.8rem;">${escapeHtml(d.plan_name)}</span>
              </td>
              <td>${durStr}</td>
              <td>
                ${rawArr.length > 0 ? `
                  <details>
                    <summary style="cursor: pointer; color: var(--primary); font-family: monospace; font-size: 0.85rem;">
                      ${keysMasked} (reveal)
                    </summary>
                    <div style="margin-top: 0.5rem; font-family: monospace; font-size: 0.8rem; word-break: break-all;">${keysRaw}</div>
                  </details>
                ` : '<span style="color: var(--text-dim);">-</span>'}
              </td>
              <td>${supplierCost}</td>
              <td>${salePrice}</td>
              <td>${profit}</td>
              <td>${statusBadge}</td>
              <td style="max-width: 200px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--danger); font-size: 0.75rem;" title="${escapeHtml(d.last_error || '')}">
                ${escapeHtml(d.last_error || '-')}
              </td>
              <td>${d.attempts || 0}/${d.max_attempts || 5}</td>
              <td>
                ${d.status === 'failed' || d.status === 'flagged' || d.status === 'pending' ? `
                  <div style="display:flex; gap:0.35rem; flex-wrap:wrap;">
                    <button type="button" class="btn btn-outline btn-sm" onclick="retryDelivery(${d.id})">Retry</button>
                    <button type="button" class="btn btn-outline btn-sm" style="color: var(--primary);" onclick="refundDelivery(${d.id})">Refund</button>
                  </div>
                ` : `
                  <span style="color: var(--text-dim); font-size: 0.8rem;">Done</span>
                `}
              </td>
            </tr>
          `;
        }).join('');
      } catch (err) {
        console.error('loadDeliveries error:', err);
        tbody.innerHTML = `<tr><td colspan="12" style="color:var(--danger); text-align:center;">Failed to load deliveries: ${escapeHtml(err.message)}</td></tr>`;
      }
    }

    function getDeliveryStatusBadge(status) {
      switch (status) {
        case 'delivered': return '<span class="badge badge-undetected"><svg width=\"14\" height=\"14\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" style=\"display:inline-block;vertical-align:-2px;flex-shrink:0;\"><polyline points=\'20 6 9 17 4 12\'/></svg> Delivered</span>';
        case 'pending': return '<span class="badge badge-warning"><svg width=\"14\" height=\"14\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" style=\"display:inline-block;vertical-align:-2px;flex-shrink:0;\"><circle cx=\'12\' cy=\'12\' r=\'10\'/><polyline points=\'12 6 12 12 16 14\'/></svg> Pending</span>';
        case 'failed': return '<span class="badge badge-danger"><svg width=\"14\" height=\"14\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" style=\"display:inline-block;vertical-align:-2px;flex-shrink:0;\"><circle cx=\'12\' cy=\'12\' r=\'10\'/><line x1=\'15\' y1=\'9\' x2=\'9\' y2=\'15\'/><line x1=\'9\' y1=\'9\' x2=\'15\' y2=\'15\'/></svg> Failed</span>';
        case 'flagged': return '<span class="badge badge-danger"><span style=\"display:inline-block;width:8px;height:8px;border-radius:50%;background:#ef4444;vertical-align:middle;flex-shrink:0;\"></span> Flagged</span>';
        default: return `<span class="badge badge-warning">${escapeHtml(String(status || 'unknown'))}</span>`;
      }
    }

    document.getElementById('deliveries-filter-status')?.addEventListener('change', (e) => {
      deliveriesFilterStatus = e.target.value;
      loadDeliveries();
    });

    document.getElementById('deliveries-search-input')?.addEventListener('input', (e) => {
      deliveriesSearch = e.target.value;
      if (deliveriesSearchTimer) clearTimeout(deliveriesSearchTimer);
      deliveriesSearchTimer = setTimeout(loadDeliveries, 250);
    });

    async function retryDelivery(id) {
      try {
        const res = await fetch('/api/admin/deliveries', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'retry', delivery_id: id })
        });
        const data = await res.json();
        if (data.success) {
          showToast(data.message || 'Delivery retry triggered', data.delivered ? 'success' : 'info');
          loadDeliveries();
        } else {
          showToast(data.message || 'Failed to retry', 'error');
        }
      } catch (err) {
        showToast('Error: ' + err.message, 'error');
      }
    }

    async function refundDelivery(id) {
      if (!confirm('Refund wallet for this failed delivery? This will mark the order as rejected.')) return;

      try {
        const res = await fetch('/api/admin/deliveries', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'refund', delivery_id: id })
        });
        const data = await res.json();
        if (data.success) {
          showToast(`Refunded ${data.refunded_npr} NPR to wallet`, 'success');
          loadDeliveries();
        } else {
          showToast(data.message || 'Failed to refund', 'error');
        }
      } catch (err) {
        showToast('Error: ' + err.message, 'error');
      }
    }

    window.loadDeliveries = loadDeliveries;
    window.retryDelivery = retryDelivery;
    window.refundDelivery = refundDelivery;

    /* ==============================================================
       HWID RESET
       ============================================================== */
    async function loadHwidLogs() {
      const tbody = document.getElementById('admin-hwid-logs-tbody');
      try {
        const res = await fetch('/api/admin/hwid-reset?limit=50', { credentials: "include" });
        const data = await res.json();

        if (!data.success) {
          tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding: 2rem; color: var(--danger);">Failed to load logs.</td></tr>`;
          return;
        }

        const logs = data.logs || [];

        if (logs.length === 0) {
          tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding: 2rem; color: var(--text-dim);">No HWID reset logs.</td></tr>`;
          return;
        }

        tbody.innerHTML = logs.map(l => `
          <tr>
            <td>#${l.id}</td>
            <td><span class="license-key-pill">${escapeHtml(l.key_code)}</span></td>
            <td>
              ${escapeHtml(l.requested_by_name || 'Customer')}<br>
              <span style="font-size: 0.75rem; color: var(--text-muted);">${escapeHtml(l.requested_by_email || '')}</span>
            </td>
            <td>${escapeHtml(l.requested_by_admin_name || '-')}</td>
            <td style="font-family: monospace; font-size: 0.8rem;">${escapeHtml(l.ip_address || '-')}</td>
            <td><span class="badge ${l.result === 'success' ? 'badge-undetected' : l.result === 'failed' ? 'badge-danger' : 'badge-warning'}">${l.result}</span></td>
            <td style="max-width: 200px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--danger); font-size: 0.75rem;">
              ${escapeHtml(l.error_message || '-')}
            </td>
            <td>${new Date(l.created_at).toLocaleString()}</td>
          </tr>
        `).join('');
      } catch (err) {
        tbody.innerHTML = `<tr><td colspan="8" style="color:var(--danger); text-align:center;">Failed to load logs.</td></tr>`;
      }
    }

    document.getElementById('form-hwid-reset')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const key = document.getElementById('hwid-key-input').value.trim();
      const resultDiv = document.getElementById('hwid-result');

      if (!key) return;

      const btn = e.target.querySelector('button[type="submit"]');
      btn.disabled = true;
      btn.textContent = 'Resetting...';
      resultDiv.style.display = 'none';

      try {
        const res = await fetch('/api/admin/hwid-reset', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ key })
        });

        const data = await res.json();

        if (data.success) {
          resultDiv.style.display = 'block';
          resultDiv.style.color = '#34d399';
          resultDiv.textContent = ' HWID Reset Successful!\n' + JSON.stringify(data.result, null, 2);
          loadHwidLogs();
        } else {
          resultDiv.style.display = 'block';
          resultDiv.style.color = '#ef4444';
          resultDiv.textContent = ' Failed: ' + data.message;
        }
      } catch (err) {
        resultDiv.style.display = 'block';
        resultDiv.style.color = '#ef4444';
        resultDiv.textContent = ' Error: ' + err.message;
      } finally {
        btn.disabled = false;
        btn.textContent = 'Reset HWID ';
      }
    });

    /* ==============================================================
       MODAL CONTROLLERS
       ============================================================== */
    function openModal(id) {
      const m = document.getElementById(id);
      if (m) m.classList.add('show');
    }

    function closeModal(id) {
      const m = document.getElementById(id);
      if (m) m.classList.remove('show');
    }

    /* ==============================================================
       MOBILE DRAWER & NAVIGATION CONTROLLERS
       ============================================================== */
    function toggleAdminMobileDrawer() {
      const sidebar = document.getElementById('admin-sidebar');
      const backdrop = document.getElementById('admin-drawer-backdrop');
      if (!sidebar) return;
      const isOpen = sidebar.classList.toggle('drawer-open');
      if (backdrop) {
        if (isOpen) backdrop.classList.add('show');
        else backdrop.classList.remove('show');
      }
      if (isOpen) {
        const searchInput = document.getElementById('admin-tab-search-input');
        if (searchInput) setTimeout(() => searchInput.focus(), 150);
      }
    }

    function closeAdminMobileDrawer() {
      const sidebar = document.getElementById('admin-sidebar');
      const backdrop = document.getElementById('admin-drawer-backdrop');
      if (sidebar) sidebar.classList.remove('drawer-open');
      if (backdrop) backdrop.classList.remove('show');
    }

    function filterAdminTabs(val) {
      const q = (val || '').toLowerCase().trim();
      const items = document.querySelectorAll('#admin-nav-tabs .admin-nav-item');
      items.forEach(item => {
        const txt = item.textContent.toLowerCase();
        if (!q || txt.includes(q)) {
          item.style.display = '';
        } else {
          item.style.display = 'none';
        }
      });
    }

    function syncMobileTabIndicators(tabId) {
      // Sync quick strip pills
      document.querySelectorAll('.m-quick-tab').forEach(b => {
        if (b.getAttribute('data-quick-tab') === tabId) {
          b.classList.add('active');
          try {
            b.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
          } catch (e) { }
        } else {
          b.classList.remove('active');
        }
      });

      // Sync floating bottom bar buttons
      document.querySelectorAll('.mobile-bar-btn').forEach(b => {
        if (b.getAttribute('data-bottom-tab') === tabId) {
          b.classList.add('active');
        } else {
          b.classList.remove('active');
        }
      });
    }

    window.toggleAdminMobileDrawer = toggleAdminMobileDrawer;
    window.closeAdminMobileDrawer = closeAdminMobileDrawer;
    window.filterAdminTabs = filterAdminTabs;
    window.syncMobileTabIndicators = syncMobileTabIndicators;
  