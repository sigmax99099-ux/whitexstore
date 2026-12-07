import { query } from '../lib/db.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  try {
    const [settingsRes, socialRes] = await Promise.all([
      query(
        "SELECT setting_key, setting_value FROM settings WHERE setting_key IN ('whatsapp_number', 'npr_usd_rate', 'inr_usd_rate', 'npr_inr_rate', 'show_currency_rates_card', 'min_topup_npr', 'site_notice', 'hero_banners_config', 'referral_reward_referrer_npr', 'referral_reward_referee_npr', 'referral_monthly_limit', 'referral_system_enabled', 'maintenance_mode', 'maintenance_title', 'maintenance_message', 'maintenance_eta', 'maintenance_discord', 'maintenance_until', 'turnstile_enabled', 'turnstile_site_key', 'turnstile_entry_gate')"
      ),
      query(
        `SELECT id, platform, title, url, icon, badge, sort_order
         FROM social_links
         WHERE is_active = true
         ORDER BY sort_order ASC, id ASC`
      ).catch(() => ({ rows: [] }))
    ]);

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
      turnstile_entry_gate: 'false'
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

    if (typeof res.setHeader === 'function') {
      res.setHeader('Cache-Control', 'public, max-age=15, stale-while-revalidate=60');
    }

    return res.status(200).json({
      success: true,
      settings,
      rates,
      show_currency_rates_card: settings.show_currency_rates_card !== 'false',
      turnstile: {
        enabled: turnstileEnabled,
        site_key: turnstileEnabled ? turnstileSiteKey : '',
        entry_gate: Boolean(turnstileEnabled && settings.turnstile_entry_gate === 'true')
      },
      whatsapp_number: settings.whatsapp_number,
      site_notice: settings.site_notice,
      social_links: socialLinks,
      hero_banners: heroBanners,
      maintenance
    });
  } catch (err) {
    console.error('Settings public fetch error:', err);
    return res.status(200).json({
      success: true,
      settings: {
        whatsapp_number: '+9779800000000',
        npr_usd_rate: '134.50',
        inr_usd_rate: '84.00',
        min_topup_npr: '200',
        site_notice: '⚡ Instant 24/7 Auto Delivery Active. Fully undetected on all current game patches!',
        hero_banners_config: '',
        referral_reward_referrer_npr: '50',
        referral_reward_referee_npr: '50',
        referral_monthly_limit: '1',
        referral_system_enabled: 'true'
      },
      rates: {
        USD: 1,
        NPR: 134.50,
        INR: 84.00
      },
      whatsapp_number: '+9779800000000',
      site_notice: '⚡ Instant 24/7 Auto Delivery Active. Fully undetected on all current game patches!',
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
