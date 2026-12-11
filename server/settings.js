import { query } from '../lib/db.js';

let _lastGoodSettingsPayload = null;
let _settingsCache = { payload: null, ts: 0 };
const SETTINGS_CACHE_TTL_MS = 20000;

export function invalidateSettingsCache() {
  _settingsCache = { payload: null, ts: 0 };
}

async function fetchSettingsAndSocialRows() {
  return Promise.all([
    query(
      "SELECT setting_key, setting_value FROM settings WHERE setting_key IN ('whatsapp_number', 'npr_usd_rate', 'inr_usd_rate', 'npr_inr_rate', 'show_currency_rates_card', 'min_topup_npr', 'site_notice', 'hero_banners_config', 'referral_reward_referrer_npr', 'referral_reward_referee_npr', 'referral_monthly_limit', 'referral_system_enabled', 'maintenance_mode', 'maintenance_title', 'maintenance_message', 'maintenance_eta', 'maintenance_discord', 'maintenance_until', 'turnstile_enabled', 'turnstile_site_key', 'turnstile_entry_gate', 'google_auth_enabled', 'google_client_id', 'announcement_popup_enabled', 'announcement_popup_badge', 'announcement_popup_title', 'announcement_popup_message', 'announcement_popup_btn_text', 'announcement_popup_btn_url')"
    ),
    query(
      `SELECT id, platform, title, url, icon, badge, sort_order
       FROM social_links
       WHERE is_active = true
       ORDER BY sort_order ASC, id ASC`
    ).catch(() => ({ rows: [] }))
  ]);
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  if (_settingsCache.payload && Date.now() - _settingsCache.ts < SETTINGS_CACHE_TTL_MS) {
    if (typeof res.setHeader === 'function') {
      res.setHeader('Cache-Control', 'public, max-age=15, s-maxage=120, stale-while-revalidate=600');
    }
    return res.status(200).json(_settingsCache.payload);
  }

  try {
    let [settingsRes, socialRes] = [[], { rows: [] }];
    try {
      [settingsRes, socialRes] = await fetchSettingsAndSocialRows();
    } catch (firstErr) {
      await new Promise(r => setTimeout(r, 150));
      [settingsRes, socialRes] = await fetchSettingsAndSocialRows();
    }

    const settings = {
      whatsapp_number: '+9779800000000',
      npr_usd_rate: '155.00',
      inr_usd_rate: '100.00',
      npr_inr_rate: '1.60',
      show_currency_rates_card: 'true',
      min_topup_npr: '200',
      site_notice: '',
      hero_banners_config: '',
      referral_reward_referrer_npr: '50',
      referral_reward_referee_npr: '50',
      referral_monthly_limit: '1',
      referral_system_enabled: 'true',
      maintenance_mode: 'false',
      maintenance_title: 'White X Store — Scheduled Maintenance',
      maintenance_message: 'We are currently performing scheduled maintenance to upgrade security and server performance. Store orders and instant key deliveries will resume shortly.',
      maintenance_eta: '30 Minutes',
      maintenance_discord: '',
      maintenance_until: '',
      turnstile_enabled: 'false',
      turnstile_site_key: '',
      turnstile_entry_gate: 'false',
      google_auth_enabled: 'false',
      google_client_id: '',
      announcement_popup_enabled: 'false',
      announcement_popup_badge: 'ANNOUNCEMENT',
      announcement_popup_title: '',
      announcement_popup_message: '',
      announcement_popup_btn_text: '',
      announcement_popup_btn_url: ''
    };

    settingsRes.rows.forEach(r => {
      settings[r.setting_key] = r.setting_value;
    });

    const rates = {
      USD: 1,
      NPR: parseFloat(settings.npr_usd_rate || '155.00'),
      INR: parseFloat(settings.inr_usd_rate || '100.00'),
      NPR_INR: parseFloat(settings.npr_inr_rate || '1.60')
    };

    let heroBanners = null;
    if (settings.hero_banners_config) {
      try {
        heroBanners = JSON.parse(settings.hero_banners_config);
        if (heroBanners && Array.isArray(heroBanners.slides)) {
          heroBanners.slides = heroBanners.slides.filter(s => s && s.active !== false);
        }
      } catch (e) {
        console.warn('Failed to parse hero_banners_config');
      }
    }

    const socialLinks = socialRes?.rows || [];

    const maintenance = {
      enabled: settings.maintenance_mode === 'true',
      title: settings.maintenance_title || 'White X Store — Scheduled Maintenance',
      message: settings.maintenance_message || 'We are currently performing scheduled maintenance to upgrade security and server performance. Store orders and instant key deliveries will resume shortly.',
      eta: settings.maintenance_eta || '30 Minutes',
      discord_url: settings.maintenance_discord || '',
      until: settings.maintenance_until || ''
    };

    const turnstileSiteKey = String(process.env.TURNSTILE_SITE_KEY || settings.turnstile_site_key || '').trim();
    const turnstileEnabled = Boolean(
      (settings.turnstile_enabled === 'true' || Boolean(process.env.TURNSTILE_SITE_KEY && process.env.TURNSTILE_SECRET_KEY)) &&
      turnstileSiteKey
    );

    const googleClientId = String(process.env.GOOGLE_CLIENT_ID || settings.google_client_id || '').trim();
    const googleAuthEnabled = Boolean(
      (settings.google_auth_enabled === 'true' || Boolean(process.env.GOOGLE_CLIENT_ID)) &&
      googleClientId
    );

    const announcement_popup = {
      enabled: settings.announcement_popup_enabled === 'true',
      badge: settings.announcement_popup_badge || 'ANNOUNCEMENT',
      title: settings.announcement_popup_title || '',
      message: settings.announcement_popup_message || '',
      btn_text: settings.announcement_popup_btn_text || '',
      btn_url: settings.announcement_popup_btn_url || ''
    };

    if (typeof res.setHeader === 'function') {
      res.setHeader('Cache-Control', 'public, max-age=15, s-maxage=120, stale-while-revalidate=600');
    }

    const payload = {
      success: true,
      settings,
      rates,
      show_currency_rates_card: settings.show_currency_rates_card !== 'false',
      turnstile: {
        enabled: turnstileEnabled,
        site_key: turnstileEnabled ? turnstileSiteKey : '',
        entry_gate: Boolean(turnstileEnabled && settings.turnstile_entry_gate === 'true')
      },
      google_auth: {
        enabled: googleAuthEnabled,
        client_id: googleAuthEnabled ? googleClientId : ''
      },
      announcement_popup,
      whatsapp_number: settings.whatsapp_number,
      site_notice: settings.site_notice,
      social_links: socialLinks,
      hero_banners: heroBanners,
      maintenance
    };
    _lastGoodSettingsPayload = payload;
    _settingsCache = { payload, ts: Date.now() };
    return res.status(200).json(payload);
  } catch (err) {
    console.error('Settings public fetch error:', err);
    if (typeof res.setHeader === 'function') {
      res.setHeader('Cache-Control', 'no-store');
    }
    if (_lastGoodSettingsPayload) {
      return res.status(200).json({ ..._lastGoodSettingsPayload, fallback: true });
    }
    const envSiteKey = String(process.env.TURNSTILE_SITE_KEY || '').trim();
    const envTurnstileOn = Boolean(envSiteKey && process.env.TURNSTILE_SECRET_KEY);
    return res.status(200).json({
      success: true,
      fallback: true,
      settings: {
        whatsapp_number: '+9779746672469',
        npr_usd_rate: '155.00',
        inr_usd_rate: '100.00',
        npr_inr_rate: '1.60',
        show_currency_rates_card: 'true',
        min_topup_npr: '200',
        site_notice: '⚡ Instant 24/7 Automated Key Delivery Active. 100% Undetected on Latest Game Patches.',
        hero_banners_config: '',
        referral_reward_referrer_npr: '30',
        referral_reward_referee_npr: '20',
        referral_monthly_limit: '50',
        referral_system_enabled: 'true'
      },
      rates: {
        USD: 1,
        NPR: 155,
        INR: 100,
        NPR_INR: 1.6
      },
      show_currency_rates_card: true,
      turnstile: {
        enabled: envTurnstileOn,
        site_key: envTurnstileOn ? envSiteKey : '',
        entry_gate: false
      },
      google_auth: {
        enabled: Boolean(process.env.GOOGLE_CLIENT_ID),
        client_id: String(process.env.GOOGLE_CLIENT_ID || '').trim()
      },
      announcement_popup: {
        enabled: false,
        badge: 'ANNOUNCEMENT',
        title: '',
        message: '',
        btn_text: '',
        btn_url: ''
      },
      whatsapp_number: '+9779746672469',
      site_notice: '⚡ Instant 24/7 Automated Key Delivery Active. 100% Undetected on Latest Game Patches.',
      social_links: [],
      hero_banners: null,
      maintenance: {
        enabled: false,
        title: '',
        message: '',
        eta: '',
        discord_url: '',
        until: ''
      }
    });
  }
}
